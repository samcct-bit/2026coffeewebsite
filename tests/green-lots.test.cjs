const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let model,pub,ror;
before(async()=>{
    model=await import('../js/green_lots.js');
    pub=await import('../js/publication_model.js');
    ror=await import('../js/roast_comparison.js');
});
const a={id:'a',beanName:'花園#2',roastDate:'2026-12-01',machine:'Tank-200',batchNumber:1,greenLotId:'L1',
    rorDatapoints:[[ '01:00',90,1],['01:30',100,2],['02:00',110,3]]};
const b={...a,id:'b',beanName:'花園#1',batchNumber:2};
test('同款跨鍋排序，Lot 缺漏不可供 AI 推論',()=>{
    const other={...b,id:'c',greenLotId:'L2'};
    assert.deepEqual(model.peers(a,[a,other,b]).map(x=>x.id),['b','c']);
    assert.match(model.related(a,other),/不同 Lot/);
    const c=ror.compare(a,{...b,greenLotId:''});
    assert.ok(c.reasons.includes('生豆 Lot 未齊'));
    assert.equal(ror.evidence(c).history,undefined);
});
test('補登保留原機名與曲線，未知設備不猜測，私有欄位不發布',()=>{
    const old={...b,machine:'盧貝斯 1kg 全熱風'};
    const [change]=model.planChanges([a,old],[{row:a,time:'09:20'},{row:old}],{normalize:true});
    assert.equal(change.updated.originalMachine,'Tank-200');
    assert.equal(change.updated.machine,'Tank200電熱');
    assert.equal(a.machine,'Tank-200');
    assert.deepEqual(change.updated.rorDatapoints,a.rorDatapoints);
    assert.equal(model.category(old),'待歸類');
    for(const field of ['originalMachine','greenLotId','roastTime','restDays','batchNumber'])
        assert.ok(!pub.PUBLIC_FIELDS.includes(field));
});
test('阻止衝突鍋次、無效值、未核對照片與跨名稱誤配',()=>{
    const plan=(item,opts={})=>model.planChanges([a,b],[{row:b,...item}],opts);
    assert.throws(()=>plan({batch:'1'}),/已占用/);
    assert.throws(()=>plan({time:'25:12'}),/入豆/);
    assert.throws(()=>plan({},{rest:'-1'}),/養豆/);
    assert.throws(()=>plan({row:{...a,inboxPending:true}}),/核對/);
    assert.throws(()=>plan({},{lot:{code:'L3',bean:'其他'}}),/豆名/);
    assert.throws(()=>plan({},{lot:{archived:true}}),/封存/);
    assert.equal(plan({},{rest:'0'})[0].updated.restDays,0);
    assert.equal(model.codeOf(' ＡＢＣ '),'abc');
    assert.throws(()=>model.lotData({code:'a',bean:'b',received:'2026-02-30'}));
});
test('盤點限制候選，排除封存、晚到、不同豆與已填批號',()=>{
    const row={...a,greenLotId:''};
    const lot={bean:'花園',code:'ABC',received:'2026-11-30'};
    const later={...lot,received:'2026-12-02'};
    const [first,second]=model.inventory([row,b],[lot,later,{...lot,archived:true},{...lot,bean:'不同'}]);
    assert.deepEqual(first.options,[lot]);assert.equal(first.same,1);
    assert.deepEqual(second.options,[]);
    assert.throws(()=>model.planChanges([row],[{row}],{lot:later}),/到貨日/);
    assert.ok(model.inventory([row],[lot,{...lot,code:'B'}])[0].issues.includes('多個候選'));
    assert.equal(model.inventory([{...row,inboxPending:true}],[lot])[0].options.length,0);
});
test('舊批次時間格式與來源序號可讀，不覆蓋手動鍋次',async()=>{
    const {numberOf}=await import('../js/day_plan.js');
    for(const [fcTime,dropTime] of [['11:30',' 12:08'],['9:30','10:8']])
        assert.equal(ror.curve({...a,fcTime,dropTime}).dev,38);
    assert.equal(ror.seconds('7:60'),null);
    assert.equal(numberOf({batchSequence:'3'}),3);
    assert.equal(numberOf({sourceImport:{batchSequence:4}}),4);
    assert.equal(numberOf({batchNumber:2,batchSequence:'3'}),2);
});
