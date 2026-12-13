const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let model;
before(async () => { model = await import('../js/cupping_model.js'); });

test('未鎖定時不揭露原文或重現詞', () => {
    assert.equal(model.compareReference(null), null);
    assert.equal(model.compareReference({ status: 'draft', referenceSnapshot: { flavorTop: '花香' } }), null);
});

test('跨段只比較完整用詞，實測分類由各杯紀錄決定', () => {
    const form = model.blankForm();
    form.cups[0].rounds.forEach(round => Object.assign(round, {
        flavor: '檸檬、花香', mouthfeel: '滑順', aftertaste: '未辨識'
    }));
    Object.assign(form.cups[1].rounds[2], { flavor: '花 香、檸檬茶', mouthfeel: '滑順', aftertaste: '檸檬' });
    form.cups[2].rounds[1].flavor = '檸檬茶';
    const referenceSnapshot = { flavorTop: '滑順', flavorMid: '花香，檸檬', flavorBase: '花香' };
    assert.deepEqual(model.compareReference({ status: 'locked', form, referenceSnapshot }), {
        original: ['滑順', '花香，檸檬', '花香'],
        observed: { flavor: ['花香', '檸檬茶'], mouthfeel: ['滑順'], aftertaste: [] },
        shared: ['滑順', '花香'], referenceOnly: ['檸檬'], observedOnly: ['檸檬茶']
    });
});

test('缺少快照時保留實測，不借用目前批次文案', () => {
    const form = model.blankForm();
    form.cups.forEach(cup => { cup.rounds[0].aftertaste = '回甘'; });
    const result = model.compareReference({ status: 'locked', form, flavorBase: '回甘' });
    assert.deepEqual(result.original, ['', '', '']);
    assert.deepEqual(result.shared, []);
    assert.deepEqual(result.observed.aftertaste, ['回甘']);
});
