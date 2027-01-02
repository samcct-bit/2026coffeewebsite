const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/ai_engine.js'), 'utf8');
function engine(fetch = async () => { throw new Error('offline'); }) {
    const ctx = vm.createContext({ window: {}, document: { currentScript: { src: 'https://example.test/js/ai_engine.js' } }, URL, console: { log() {}, warn() {}, error() {} }, fetch });
    vm.runInContext(source, ctx);
    // 此組驗證純 AI 邏輯，授權與 token 在 Worker/瀏覽器測試另行涵蓋。
    ctx.authenticatedFetch = fetch;
    return ctx;
}
test('long curve retains drop point, negative excursion and peak beyond first 30 samples', () => {
    const ctx = engine();
    const points = Array.from({ length: 120 }, (_, i) => ({ time: `${i}:00`, bt: 120 + i, ror: i === 82 ? -2 : i === 66 ? 23 : 6 }));
    const summary = ctx._formatRorSummary(points);
    assert.match(summary, /全程抽樣，非完整曲線.*30\/120/);
    for (const time of ['0:00', '66:00', '82:00', '119:00']) assert.ok(summary.includes(`${time}: BT=`));
    assert.equal((summary.match(/BT=/g) || []).length, 30);
});
test('short legacy array curve is not truncated and missing ROR is explicit', () => {
    const ctx = engine();
    const summary = ctx._formatRorSummary([['00:00', 180, 0], ['00:30', 150], ['08:00', 200, 4]]);
    assert.match(summary, /全部觀測點 3\/3/);
    assert.match(summary, /ROR=未計算/);
    assert.equal(ctx._formatRorSummary([]), '');
});
test('insufficient numeric ROR does not call paid API or report good quality', async () => {
    let calls = 0;
    const ctx = engine(async () => { calls++; throw new Error('should not call'); });
    for (const points of [[], [{ time: '08:00', bt: 200 }], [['08:00', 200, 4]]]) {
        const result = await ctx.generateRORDiagnosis({ rorPoints: points });
        assert.equal(result.overallScore, '資料不足');
    }
    assert.equal(calls, 0);
});
test('照片估讀只在本機摘要，保留實際零值，依時間找最末有效點', async () => {
    let calls = 0;
    const ctx = engine(async () => { calls++; throw new Error('unexpected fetch'); });
    const rorPoints = [
        { timeStr: '08:30', estimated: true, ror: null },
        { timeS: 495, estimated: true, ror: 0 },
        { timeStr: '08:00', estimated: true, ror: '  ' },
        { timeStr: '07:45', estimated: true, ror: -2 }
    ];
    const result = await ctx.generateRORDiagnosis({
        rorPoints, fcTime: '07:10', dropTime: '08:33', dtr: '16.2%', lossRatio: '12'
    });
    assert.equal(calls, 0);
    assert.equal(result.overallScore, '資料不足');
    assert.equal(result.badge, '照片估讀');
    assert.match(result.rorTrend, /有效 2 點，缺值 2 點，最末有效時間：8:15/);
    assert.match(result.dtrEval, /發展時間 83 秒.*16\.2%/);
    assert.match(result.lossEval, /12\.0%/);
    assert.match(result.suggestion.join(' '), /風火.*一爆.*缺值不補零.*末段/);
    assert.doesNotMatch(JSON.stringify(result), /瑕疵|焦灼|良好|需改善|熟度|風味/);
    assert.doesNotMatch(ctx._formatRorSummary(rorPoints), /BT=0|08:00: .*?ROR=0/);
});

test('照片缺測與無效事件時間不可補零或推算發展秒數', async () => {
    const ctx = engine();
    const rorPoints = [
        { timeS: null, rorBasis: 'photo-estimate', ror: 5 },
        { timeStr: '08:60', ror: 8 },
        { timeStr: '08:30', ror: Infinity }
    ];
    for (const fcTime of ['', '07:60', '09:00']) {
        const result = await ctx.generateRORDiagnosis({ rorPoints, fcTime, dropTime: '08:30' });
        assert.match(result.rorTrend, /有效 0 點，缺值 3 點，最末有效時間：無/);
        assert.match(result.dtrEval, /發展時間無法計算/);
        assert.doesNotMatch(result.dtrEval + result.lossEval, /0 秒|0%/);
    }
});

test('offline DTR explanation does not claim floral or rounded cup quality', () => {
    const ctx = engine();
    for (const dtr of ['8', '15', '25']) {
        const result = ctx._buildRorDiagnosisFallback({ dtr });
        assert.match(result.dtrEval, /杯測/);
        assert.doesNotMatch(result.dtrEval, /花香較通透|風味會更圓潤|平衡區間/);
    }
});
test('diagnosis receives variety and roast events', async () => {
    let payload;
    const ctx = engine(async (_, options) => {
        payload = JSON.parse(options.body);
        return { ok: true, json: async () => ({ choices: [{ message: { content: '{}' } }] }) };
    });
    await ctx.generateRORDiagnosis({ variety: 'SL28', fcTime: '07:10', dropTime: '08:20', rorPoints: [['07:10', 190, 6], ['08:20', 200, 4]] });
    assert.match(payload.messages[1].content, /SL28.*07:10.*08:20/);
    assert.equal(payload.temperature, 0.25);
});
test('calibration prompt respects event conflicts and numeric-only evidence',async()=>{
    let prompt;
    const ctx=engine(async(_,opts)=>{
        prompt=JSON.parse(opts.body).messages[1].content;
        return {ok:true,json:async()=>({choices:[{message:{content:'{"evidence":"bad","dtrEval":"正常"}'}}]})};
    });
    const result=await ctx.generateRORDiagnosis({fcTime:'07:00',dropTime:'08:00',dtr:22,
        rorPoints:[['09:00',201,77],['08:00',200,4],['07:00',193,6]],
        calibration:{history:{mean:-1,n:4,lot:true,align:true,devDelta:5},cup:{count:2,added:1,unconfirmed:2,shared:1,raw:'PRIVATE'}}});
    assert.match(prompt,/發展 60 秒.*12\.5%.*同 lot.*平均 ROR 差 -1.*2 場單人杯測/);
    assert.doesNotMatch(prompt,/PRIVATE|09:00/);
    assert.match(result.dtrEval,/核對/);
    assert.match(result.evidence,/未重現 2 詞/);
});
test('label flavor limit includes separators', () => {
    const ctx = engine();
    const note = ctx._fitFlavorNote('茉莉花、佛手柑、白桃、紅茶、蜂蜜');
    assert.ok(Array.from(note).length <= 13);
    assert.ok(!note.endsWith('、'));
});
test('跨日快記僅送出數字摘要並限制因果推測',()=>{
    const ctx=engine();
    const quick={days:2,acid:4,sweet:2.5,bitter:1,note:'秘密風味'};
    const prompt=ctx._eventEvidence({calibration:{quick}});
    assert.match(prompt,/跨日快記 2 天/);
    assert.doesNotMatch(prompt,/秘密風味/);
    assert.doesNotMatch(ctx._eventEvidence({calibration:{quick:{...quick,days:1}}}),/跨日快記/);
});
