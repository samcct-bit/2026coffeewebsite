const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let model,cups;
before(async()=>{model=await import('../js/roast_comparison.js'); cups=await import('../js/cupping_model.js');});
const row={id:'now',beanName:'花園',machine:'A',greenLotId:'lot7',chargeMassG:1000,roastDate:'2026-10-01',
    fcTime:'07:30',dropTime:'09:00',rorDatapoints:[[ '08:00',190,5],['07:30',185,7],['08:30',195,0],['09:00',200,null]]};
const old={...row,id:'before',fcTime:'07:00',dropTime:'08:10',roastDate:'2026-09-01',
    rorDatapoints:[{timeS:420,ror:6},{timeS:450,ror:4},{timeS:480,ror:-1}]};
test('ROR compares only overlapping timestamps, preserves zero, rejects duplicate times',()=>{
    const c=model.compare(row,old,true);
    assert.equal(c.n,3);assert.equal(c.devDelta,20);assert.equal(c.mean,1);
    assert.equal(c.lines[0][2][1],0);assert.equal(c.lines[0][3][1],null);
    assert.equal(model.evidence(c).history.mean,1);
    assert.equal(model.evidence(model.compare(row,old)).history,undefined);
    assert.equal(model.curve({...row,rorDatapoints:[...row.rorDatapoints,{timeS:450,ror:9}]}).valid,2);
    assert.throws(()=>model.compare({...row,fcTime:'00:00'},old,true));
    assert.equal(model.curve({...row,dropTime:'07:10'}).dev,null);
});
test('same lot ranked first, uncertain comparators excluded from AI',()=>{
    const second={...old,id:'other',machine:'B'};
    assert.deepEqual(model.candidates(row,[row,second,old]).map(x=>x.b.id),['before','other']);
    for(const change of [{machine:'未提供'},{greenLotId:'lot8'},{chargeMassG:650},{roastDate:'2026-11-01'},
        {rorDatapoints:old.rorDatapoints.map(x=>({...x,estimated:true}))}]) {
        assert.equal(model.evidence(model.compare(row,{...old,...change},true)).history,undefined);
    }
});
test('calibration requires compatible locked blind sessions; never sends raw observations',async()=>{
    const form=cups.blankForm('2026-10-04');
    Object.assign(form,{greenLot:'lot7',grinder:'磨豆機',grindSetting:'3',waterSource:'水',referenceHidden:true,conditionsConfirmed:true});
    for(const cup of form.cups)for(const round of cup.rounds)Object.assign(round,{flavor:'花香、柑橘',mouthfeel:'柔滑',aftertaste:'回甘'});
    const session={id:'s1',batchId:row.id,status:'locked',form,roastFingerprint:await cups.roastFingerprint(row),
        referenceSnapshot:{flavorTop:'花香、桃子'}};
    const other=structuredClone(session);
    other.id='s2'; other.form.date='2026-10-05';
    for(const cup of other.form.cups)for(const round of cup.rounds)round.flavor='花香';
    const data=await model.calibration(row,[session,other]);
    assert.equal(data.count,2);assert.deepEqual(data.words.flavor,['花香']);
    assert.deepEqual(data.unconfirmed,['桃子']);
    assert.deepEqual(model.evidence(null,data),{cup:{count:2,shared:1,added:2,unconfirmed:1}});
    other.form.waterSource='不同';
    assert.equal((await model.calibration(row,[session,other])).count,1);
    for(const change of [{status:'draft'},{batchId:'other'},{roastFingerprint:'stale'},
        {form:{...form,greenLot:'another'}},{form:{...form,referenceHidden:false}}]) {
        assert.equal((await model.calibration(row,[{...session,...change}])).count,0);
    }
    session.form.cups[1].concern='有異味';
    assert.equal((await model.calibration(row,[session])).count,0);
});
