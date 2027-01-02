const {test,before}=require('node:test');
const assert=require('node:assert/strict');
let m,sig;
const record={id:'a',roastDate:'2026-10-01',beanName:'豆款',flavorTop:'人工描述'};
const note={date:'2026-10-10',acid:4,sweet:2,bitter:1,concern:'無明顯異常',flavor:'莓果、莓果',mouthfeel:'滑順',aftertaste:'未辨識',blind:true};
before(async()=>{
 m=await import('../js/tasting_model.js');
 sig=await (await import('../js/cupping_model.js')).roastFingerprint(record);
});
test('快記排除重複詞和未辨識，保留無來源參考文字',async()=>{
 assert.equal((await m.reference(record)).source,'reference');
 assert.equal((await m.reference({...record,aiTastingReference:{signature:'other',words:'不同鍋'}})).source,'reference');
 assert.equal(m.prediction({generationStatus:'fallback'}),null);
 assert.equal(m.prediction({generationStatus:'ai',mixedReference:true,topNote:'甲',midNote:'乙',baseNote:'丙'}),null);
 assert.deepEqual(m.differences({note,reference:{words:'莓果、可可'}}),{shared:['莓果'],missing:['可可'],added:['滑順']});
 assert.match(m.nextStep(note),/萃取不足/);
 assert.match(m.nextStep({...note,concern:'乾澀'}),/不判定/);
 for(const input of [{date:'2026-09-30'},{sweet:0},{acid:1.5},{mouthfeel:' '}])assert.throws(()=>m.validate({...note,...input},record.roastDate));
});
test('快記只彙整同鍋跨日穩定盲測，不傳送自由文字',async()=>{
 const first={batchId:'a',signature:sig,note};
 const second={...first,note:{...note,date:'2026-10-11',sweet:3}};
 assert.deepEqual(await m.quickSummary(record,[first,second]),{days:2,acid:4,sweet:2.5,bitter:1});
 for(const extra of [first,{...second,batchId:'b'},{...second,signature:'stale'},...[
    {blind:false},{concern:'焦苦'},{acid:1}].map(ch=>({...second,note:{...second.note,...ch}}))])
    assert.equal(await m.quickSummary(record,[first,extra]),null);
});
test('養豆日數以日曆換日，含跨年與閏年',()=>{
 assert.equal(m.roastAge('2024-02-28','2024-03-01'),2);
 assert.equal(m.roastAge('2025-12-31','2026-01-01'),1);
 assert.equal(m.roastAge(note.date,note.date),0);
 assert.equal(m.roastAge(note.date,record.roastDate),null);
 assert.equal(m.roastAge('2026-02-29',note.date),null);
});
test('養豆趨勢保留同日多杯，只用最新合格盲測計算重現天數',async()=>{
 const row=(ns,change)=>({batchId:'a',signature:sig,note:{...note,...change},createdAt:{seconds:1,nanoseconds:ns}});
 const rows=[row(1,{acid:1}),row(2,{}),row(3,{concern:'乾澀'}),row(4,{blind:false}),
    row(5,{date:'2026-10-03'}),{...row(6,{}),signature:'old'},row(7,{acid:0})];
 const report=await m.tastingReport(record,rows);
 assert.deepEqual(report.timeline.map(t=>t.age),[2,9,9,9,9]);
 assert.deepEqual(report.stats,{days:2,acid:4,sweet:2,bitter:1});
 assert.deepEqual(report.repeated,{flavor:[['莓果',2]],mouthfeel:[['滑順',2]],aftertaste:[]});
 assert.equal(Object.values(report.excluded).reduce((a,b)=>a+b),5);
 const inconsistent=await m.tastingReport(record,[...rows,row(8,{date:'2026-10-11',acid:2})]);
 assert.equal(inconsistent.stats,null);
 assert.deepEqual(inconsistent.unstable,['酸質']);
});
