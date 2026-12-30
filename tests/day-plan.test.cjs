const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let plan,model,grid;
before(async()=>{
    plan=await import('../js/day_plan.js');
    model=await import('../js/roast_comparison.js');
    grid=await import('../js/roast_grid.js');
});
const r={roastDate:'2028-02-27',machine:'A',beanName:'日曬',chargeMassG:800,greenLotId:'A-12'};
test('Taipei rollover, leap day and manual reminders',()=>{
    assert.equal(grid.taipeiDay(new Date('2028-02-28T16:00Z')),'2028-02-29');
    const check=(days,done)=>plan.schedule({...r,restDays:days},'2028-02-29',done);
    assert.equal(check(0).left,-2);
    assert.equal(check(2).state,'due');
    assert.equal(check(3).date,'2028-03-01');
    assert.equal(check(3).state,'rest');
    assert.equal(check(2,true).state,'done');
    for(const n of [undefined,'',-1,91,0.1])assert.equal(check(n).state,'off');
});
test('time, sequence, imported order and unknown time',()=>{
    const rows=[{}, {batchNumber:4},{roastTime:'07:12'},{roastTime:'09:30'}, {importSource:{row:{batch_sequence:5}}}];
    assert.deepEqual(rows.map((a,id)=>({...r,...a,id})).sort(plan.newest).map(x=>x.id),[3,2,4,1,0]);
});
test('same-day AI requires prior evidence and rejects conflicting order',()=>{
    const current={...r,roastTime:'09:30',batchNumber:3};
    for(const previous of [{roastTime:'08:00'},{batchNumber:2}])
        assert.deepEqual(model.match(current,{...r,...previous}).reasons,[]);
    for(const previous of [{},{batchNumber:3},{roastTime:'09:31'},{batchNumber:4,roastTime:'08:00'}])
        assert.match(model.match(current,{...r,...previous}).reasons.join(),/同日/);
});
test('legacy ROR scored once per batch per menu build',async()=>{
    const {groupRecords}=await import('../js/catalogue.js');
    let calls=0;
    global.window={GansingKimAI:{calculateRORQualityScore:({dtr})=>{calls++;return dtr;}}};
    try{
        const rows=[2,1,4,3].map(n=>({...r,id:String(n),dtrRatio:n}));
        assert.equal(groupRecords(rows,new Map())[0].best.id,'4');
        assert.equal(calls,4);
    }finally{delete global.window;}
});
