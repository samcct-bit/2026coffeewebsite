const test = require('node:test');
const assert = require('node:assert/strict');
const { initialId, previewImport, insertDrafts } = require('../js/import_guard.js');
const { createPublicationService } = require('../js/publication_service.js');
const { PUBLIC_FIELDS } = require('../js/publication_model.js');
const record = { id: 'first', beanName: '果丁丁', roastDate: '2026-10-30' };
const preview = rows => previewImport(JSON.stringify(rows), 'backup.json', new Set());
const row = {
    batch_sequence: 5, bean_name: '八月夜桂花', process: '厭氧日曬', weight_g: 500,
    tp_time: '01:22', tp_temp_c: 75.2, fc_time: '10:21', fc_temp_c: 207,
    drop_time: '11:14', drop_temp_c: 209.7, total_time_s: 674, development_time_s: 53,
    dtr_percent: 7.8, roast_strategy: '熱動能完美收復'
};

test('只有未指定 ID 才預選首筆', () => {
    assert.equal(initialId([record], null), 'first');
    for (const id of ['', 'missing']) assert.equal(initialId([record], id), id);
    assert.equal(initialId([], null), undefined);
});

test('拒絕格式錯誤、無效資料及重複 ID，整份不寫入', () => {
    assert.throws(() => preview({}));
    assert.throws(() => preview([]));
    for (const change of [{}, { id: '../x' }, { beanName: ' ' }, { roastDate: '2026-02-29' },
        { rorDatapointsJson: '{}' }, { timelineActions: [null] }, { machine: 3 }]) {
        const result = preview([{ ...record, ...change }, { ...record, id: 'other' }, ...(Object.keys(change).length ? [] : [record])]);
        assert.equal(result.invalid, 1);
        assert.equal(result.pending.length, 0);
    }
});

test('跳過已存在 ID、清除備份的版本資訊並保留曲線', () => {
    const next = { ...record, id: 'second', _workspace: {}, publicationRevision: 9, rorDatapoints: [{ timeS: 0 }] };
    const plan = previewImport(JSON.stringify([record, next]), 'backup.json', new Set(['first']));
    assert.equal(plan.skipped, 1);
    assert.equal(plan.pending.length, 1);
    const [result] = plan.pending;
    assert.equal(result._workspace, undefined);
    assert.equal(result.publicationRevision, undefined);
    assert.deepEqual(JSON.parse(result.rorDatapointsJson), next.rorDatapoints);
});

test('摘要 MD 與 JSON 使用相同 ID，私有來源保留 DTR 差異，無虛構曲線', () => {
    const parse = (text, ext) => previewImport(text, '20261030.' + ext, new Set(), record.roastDate);
    const text = JSON.stringify([row]);
    const [draft] = parse('```json\n' + text + '\n```', 'md').pending;
    assert.equal(draft.id, parse(text, 'json').pending[0].id);
    assert.equal(draft.dtrRatio, '7.8%');
    assert.deepEqual(draft.importSource, { file: '20261030.md', row, calculatedDtr: 7.9, delta: 0.1 });
    assert.equal(PUBLIC_FIELDS.includes('importSource'), false);
    assert.equal(draft.rorDatapointsJson, '[]');
    for (const change of [{ fc_time: '10:61' }, { development_time_s: 1 }, { weight_g: 0 }])
        assert.equal(parse(JSON.stringify([{ ...row, ...change }]), 'md').invalid, 1);
});

test('預覽後出現公開版或草稿時，實際服務交易拒絕覆寫', async () => {
    const writes = [];
    const api = {
        doc: (_, collection, id) => collection + '/' + id,
        serverTimestamp: () => 1,
        getDoc: () => ({ exists: () => false }),
        runTransaction: (_, run) => run({
            get: path => ({
                exists: () => ['coffee_roasts/pub', 'coffee_roast_drafts/draft'].includes(path),
                data: () => ({ draftVersion: 'another-version' })
            }),
            set: (path, data) => writes.push({ path, data })
        })
    };
    const store = createPublicationService({ api, authenticate: async () => 'test', uuid: () => 'v1' });
    const plan = preview(['pub', 'draft', 'new'].map(id => ({ ...record, id })));
    const failures = await insertDrafts(store, plan.pending);
    assert.equal(failures.length, 2);
    assert.deepEqual(writes.map(w => w.path), ['coffee_roast_drafts/new']);
    assert.equal(writes[0].data.status, 'draft');
    assert.equal(writes[0].data.source, 'import');
});
