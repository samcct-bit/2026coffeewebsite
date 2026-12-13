const test=require('node:test');
const assert=require('node:assert/strict');
const original={timeStr:'01:00',timeS:60,beanTemp:null,ror:13.5,estimated:true,note:'估讀'};
const row={time:'01:00',temp:'',note:'估讀',original};

test('編輯僅改指定點，保留缺測及估讀來源',async()=>{
 const {readGrid,taipeiDay}=await import('../js/roast_grid.js');
 assert.deepEqual(readGrid([row],true).saved,[original]);
 assert.equal(readGrid([{...row,temp:'120'}],true).saved[0].ror,13.5);
 const changed=readGrid([{...row,manualRor:'0'}],true).saved[0];
 assert.equal(changed.ror,0);
 assert.equal(changed.rorBasis,'manual');
 assert.equal(changed.estimated,true);
 assert.equal(readGrid([{...row,manualRor:''}],true).saved[0].ror,null);
 assert.throws(()=>readGrid([row,row],true));
 assert.equal(taipeiDay(new Date('2026-10-29T17:00Z')),'2026-10-30');
});
test('快記同步重試只建立一次，衝突不覆寫',async()=>{
 const {syncOne}=await import('../js/quick.js');
 let calls=0,cloud;
 const store={read:async()=>cloud,save:async(id,x)=>{cloud=x;calls++;throw Error('斷線')},newContext:()=>({})};
 const item={id:'abc',quickToken:'once',beanName:'花',roastDate:'2026-10-30'};
 await assert.rejects(syncOne(store,item));
 assert.equal(await syncOne(store,item),'abc');
 await assert.rejects(syncOne(store,{...item,quickToken:'other'}));
 assert.equal(calls,1);
});
test('照片曲線不評分、不付費診斷、不補豆溫',async()=>{
 const ctx=require('node:vm').createContext({window:{},document:{currentScript:{src:'https://test.invalid/js/ai_engine.js'}},URL});
 require('node:vm').runInContext(require('node:fs').readFileSync(require.resolve('../js/ai_engine.js'),'utf8'),ctx);
 const rorPoints=[original,{...original,timeStr:'02:00',ror:10}];
 assert.match(ctx._formatRorSummary(rorPoints),/照片估讀.*BT=缺值/);
 const res=await ctx.generateRORDiagnosis({rorPoints});
 assert.equal(res.overallScore,'資料不足');
 assert.equal(res.badge,'照片估讀');
});
