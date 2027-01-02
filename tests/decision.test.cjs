const {test,before}=require('node:test'),assert=require('node:assert/strict');
let d;
before(async()=>{d=await import('../js/decision.js')});
const a={id:'a',roastDate:'2026-10-02',beanName:'測試豆',machine:'Tank200',greenLotId:'lot',roastLevel:'淺焙',
    chargeMassG:150,dropMassG:132,fcTime:'07:00',dropTime:'08:00',
    rorDatapoints:[360,390,420].map(timeS=>({timeS,ror:8})),
    timelineActions:[{time:'06:30',burner:'5',damper:'3'}]};
const b={...a,id:'b',roastDate:'2026-10-01',dropTime:'08:10',rorDatapoints:a.rorDatapoints.map(p=>({...p,ror:6}))};
const yes={level:2,description:'跨日快記穩定'};
test('四台設備分流與本機偏好失效',async()=>{
 const other={...b,machine:'楊家0.5kg半熱風'};
 const fleet=d.fleet(a,[a,b,other]);
 assert.deepEqual(fleet.map(m=>m.count),[0,1,2,0]);
 assert.equal(fleet[2].dev,'65.0');
 assert.equal(d.loss(a),12);
 assert.equal(d.loss({lossRatio:'11.3%'}),11.3);
 assert.equal(d.loss({chargeMassG:90,dropMassG:105}),null);
 assert.notEqual(await d.pinKey(b),await d.pinKey(other));
 assert.notEqual(await d.pinValue(b),await d.pinValue({...b,fcTime:'07:03'}));
});
test('估讀、晚鍋、異機、不同焙度與缺漏均不給操作方向',()=>{
 for(const changes of [{machine:'黑武士0.5kg V3版電熱'},{greenLotId:''},{chargeMassG:100},{roastLevel:'中焙'},
   {roastDate:'2026-10-03'},{fcTime:''},{rorDatapoints:b.rorDatapoints.map(p=>({...p,estimated:true}))}]){
    assert.match(d.advice(a,{...b,...changes},yes,yes).join(''),/僅供對照/);
 }
 assert.match(d.advice(a,b,{level:0},yes).join(''),/先固定研磨/);
 assert.match(d.advice(a,b,{level:1},yes).join(''),/異日複測/);
});
test('每次僅提供一項方向，區分火力、風門、發展時間',()=>{
 assert.equal(d.pair(a,b).delta,2);
 const result=d.advice(a,b,yes,yes).join('');
 assert.match(result,/下調/);assert.doesNotMatch(result,/延長/);
 const close={...b,rorDatapoints:a.rorDatapoints};
 assert.match(d.advice(a,close,yes,yes).join(''),/延長/);
 assert.match(d.advice(a,{...close,timelineActions:[{...a.timelineActions[0],damper:'2'}]},yes,yes).join(''),/只試讓風門/);
});
test('有跨日快記才能升級，異常待複測',async()=>{
 const signature=await (await import('../js/cupping_model.js')).roastFingerprint(a);
 const rows=['2026-10-03','2026-10-04'].map(date=>({batchId:'a',signature,note:{date,blind:true,acid:3,sweet:3,bitter:3,concern:'無明顯異常',flavor:'花香',mouthfeel:'滑順',aftertaste:'回甘'}}));
 assert.equal((await d.feedback(a,[],rows)).level,2);
 rows[0].note.concern='焦苦';
 assert.equal((await d.feedback(a,[],rows)).level,0);
});
