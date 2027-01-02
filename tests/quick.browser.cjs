const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('C:/Users/samcc/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try{
 const p=await browser.newPage({viewport:{width:390,height:844}});
 p.setDefaultTimeout(6000);
 const errors=[];
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 let cancel=false,real=false;
 p.on('dialog',d=>cancel?d.dismiss():d.accept());
 const base='https://coffee.test';
 await p.route('**/*',route=>{
    const url=new URL(route.request().url());
    const js=body=>route.fulfill({contentType:'text/javascript',body});
    if(url.hostname==='cdn.tailwindcss.com')return js('window.tailwind={}');
    if(url.hostname==='cdn.jsdelivr.net')return js('window.Chart=class{destroy(){}}');
    if(url.pathname==='/js/admin_auth.js')return js("export function getAdminToken(){} export function mountAdminUI(fn){document.querySelector('#password-overlay').style.display='none';fn()}");
    if(!real && url.pathname==='/js/auto_curve.js')return js(`
      export function trace(image,corners,drop){
        window.traceSeconds=drop;
        return {points:[0,15,30].map(timeS=>({timeS,timeStr:'00:'+String(timeS).padStart(2,'0'),
          beanTemp:null,ror:timeS===15?null:8,estimated:true,rorBasis:'photo-estimate',note:''})),
          events:[{time:'00:00',burner:'約20%',damper:'約30%',estimated:true,settingEstimated:true}]};
      }
      export function recognize(image){
        window.sourceSize=[image.width,image.height,image.data[0]];
        if(window.unlocated)return {corners:null};
        return {corners:[{x:0,y:0},{x:900,y:0},{x:900,y:500},{x:0,y:500}],
          tpTime:'01:10',tpTemp:null,fcTime:'08:30',fcTemp:180,dropTime:'10:00',dropTemp:193,
          ...trace(image,[],600)};
      }`);
    if(url.pathname==='/js/publication_store.js')return js(`
      import {preparePayload,workspaceRecord} from './publication_model.js';
      export const publicationStore={
        lots:{list:async()=>[{code:'G-1',bean:'花園'},{code:'G-2',bean:'已封存',archived:true}]},
        watchDay:(date,notify)=>{window.notifyBatch=notify;return ()=>{};},
        list:async()=>Promise.all(Object.keys(localStorage).filter(k=>k.startsWith('roast_')).map(id=>publicationStore.read(id))),
        readConfirmed:id=>publicationStore.read(id),
        read:async id=>{if(window.offline)throw Error('連線失敗');return localStorage[id]?workspaceRecord(id,null,{draftVersion:JSON.parse(localStorage[id]).quickToken,status:'draft',payload:{...JSON.parse(localStorage[id]),...(window.mismatch?{fcTemp:123}:{})}}):null},
        save:async(id,item)=>{localStorage[id]=JSON.stringify(preparePayload(item));return item},newContext:()=>({})
      };`);
    if(url.origin===base&&/\.(html|js|css)$/.test(url.pathname))return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
    return route.abort();
 });
 await p.goto(base+'/roast_live.html');
 await p.waitForSelector('#lot-codes option',{state:'attached'});
 assert.equal(await p.locator('#lot-codes option').count(),1);
 await p.fill('#quick [name=greenLot]','G-1');
 await p.locator('#quick [name=greenLot]').blur();
 assert.equal(await p.inputValue('#quick [name=bean]'),'花園');
 await p.fill('#quick [name=bean]','測試咖啡');
 assert.equal(await p.inputValue('#quick [name=batchNumber]'),'1');
 await p.evaluate(()=>window.notifyBatch(6,true));
 assert.equal(await p.inputValue('#quick [name=batchNumber]'),'7');
 await p.fill('#quick [name=batchNumber]','3');
 await p.evaluate(()=>window.notifyBatch(7,true));
 assert.equal(await p.inputValue('#quick [name=batchNumber]'),'3');
 await p.reload();
 await p.fill('#quick [name=bean]','測試咖啡');
 assert.equal(await p.inputValue('#quick [name=restDays]'),'7');
 await p.click('#quick-now');
 assert.match(await p.inputValue('#quick [name=roastTime]'),/^\d\d:\d\d$/);
 await p.fill('#quick [name=roastTime]','08:15');
 await p.fill('#quick [name=restDays]','5');
 const fixture=process.argv[2];
 const file='#quick [type=file]',submit='#quick [type=submit]';
 const status=msg=>p.waitForFunction(s=>document.querySelector('#quick [role=status]').textContent.includes(s),msg);
 const image={name:'test.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(()=>{
    const c=document.createElement('canvas');
    c.width=2000;c.height=1000;
    const ctx=c.getContext('2d');
    ctx.fillStyle='rgb(77,100,125)';ctx.fillRect(0,0,2000,1000);
    return c.toDataURL().split(',')[1];
 }),'base64')};
 await p.setInputFiles(file,image);
 await p.waitForSelector('#quick-review canvas');
 assert.deepEqual(await p.evaluate(()=>window.sourceSize),[1600,800,77]);
 await p.reload();
 await p.getByRole('button',{name:'接續核對'}).waitFor();
 assert.equal(await p.locator('#inbox-review a[download]').getAttribute('download'),'test.png');
 await p.click('#send-quick');
 await status('已回讀確認 0');
 await p.getByRole('button',{name:'接續核對'}).click();
 await p.waitForSelector('#quick-review canvas');
 assert.equal(await p.inputValue('#quick [name=bean]'),'測試咖啡');
 assert.equal(await p.inputValue('#quick [name=roastTime]'),'08:15');
 assert.equal(await p.inputValue('#quick [name=tpTemp]'),'');
 assert.equal(await p.innerText('#quick-dtr'),'15.0%');
 await p.fill('#quick [name=tpTemp]','91.5');
 await p.fill('#quick [name=fcTime]','08:60');
 await p.click(submit);
 await status('一爆時間');
 await p.fill('#quick [name=fcTime]','8:24');
 await p.fill('#quick [name=dropTime]','10:30');
 await p.locator('#quick [name=dropTime]').blur();
 assert.equal(await p.evaluate(()=>window.traceSeconds),630);
 assert.equal(await p.innerText('#quick-dtr'),'20.0%');
 await p.locator('#quick-points input').nth(1).fill('0');
 await p.fill('#quick-events [aria-label=火力]','40%');
 await p.fill('#quick-events [aria-label=風門]','50%');
 cancel=true;
 await p.click(submit);
 await p.waitForSelector(submit+':enabled');
 assert.equal(await p.locator('#quick-list button').count(),0);
 assert.equal(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('roast_')).length),0);
 cancel=false;
 await p.evaluate(()=>window.offline=true);
 await p.click(submit);
 await status('待重試 1');
 await p.waitForSelector(submit+':enabled');
 assert.equal(await p.locator('#quick-list a[download]').count(),1);
 await p.goto(base+'/roast_db.html');
 await p.waitForSelector('#pending-notice a');
 assert.match(await p.innerText('#pending-notice'),/測試咖啡/);
 await p.click('#pending-notice a');
 await p.waitForSelector('#quick-list button');
 assert.match(await p.innerText('#quick-list'),/上次同步未完成/);
 await p.reload();
 await p.waitForSelector('#quick-list button');
 await p.evaluate(()=>window.offline=true);
 await p.click('#send-quick');
 await p.waitForFunction(()=>document.querySelector('#quick [role=status]').textContent.includes('待重試 1'));
 await p.evaluate(()=>{window.offline=false;window.mismatch=true;});
 await p.click('#send-quick');
 await status('雲端資料不同');
 await p.evaluate(()=>window.mismatch=false);
 await p.getByText('重試此筆').click();
 await p.waitForSelector('#quick a[href*="roast_db"]');
 await p.waitForSelector('#send-quick:enabled');
 assert.equal(await p.locator('#quick-list button').count(),0);
 const verified=await p.evaluate(()=>JSON.parse(localStorage[Object.keys(localStorage).find(k=>k.startsWith('roast_'))]));
 assert.equal(verified.batchNumber,1);
 assert.equal(verified.roastTime,'08:15');
 assert.equal(verified.restDays,5);
 assert.equal(await p.inputValue('#quick [name=batchNumber]'),'2');
 assert.equal(verified.tpTemp,91.5);
 assert.equal(verified.fcTime,'08:24');
 assert.equal(verified.dtrRatio,'20.0%');
 assert.equal(JSON.parse(verified.rorDatapointsJson)[1].ror,0);
 assert.deepEqual(JSON.parse(verified.timelineActionsJson).map(e=>[e.burner,e.damper]),[['40%','50%']]);
 await p.evaluate(()=>window.unlocated=true);
 await p.fill('#quick [name=bean]','只存照片');
 await p.setInputFiles(file,image);
 await p.waitForSelector('#quick [name=photoOnly]');
 await p.click(submit);
 await status('明確勾選');
 await p.check('#quick [name=photoOnly]');
 await p.click(submit);
 await status('已回讀確認 1');
 await p.waitForSelector('#quick-list button',{state:'detached'});
 if(fixture){
    real=true;
    await p.reload();
    await p.fill('#quick [name=bean]','測試咖啡');
    await p.setInputFiles(file,fixture);
    await p.waitForSelector('#quick-review img');
    const recognized=await p.locator('#quick-review').evaluate(host=>
      Object.fromEntries([...host.querySelectorAll('input[name$=Time],input[name$=Temp]')].map(el=>[el.name,el.value])));
    assert.deepEqual(recognized,{tpTime:'01:16',tpTemp:'75.9',fcTime:'10:37',fcTemp:'209.2',dropTime:'11:14',dropTemp:'213.6'});
    assert.equal(await p.innerText('#quick-dtr'),'5.5%');
    await p.waitForSelector('#quick-review canvas');
    assert.ok(await p.locator('#quick-points input').evaluateAll(nodes=>nodes.some(n=>n.value!=='')));
 }else await p.fill('#quick [name=bean]','測試咖啡');
 await p.selectOption('#quick [name=machine]','Tank200電熱');
 assert.equal(await p.inputValue('#quick [name=batchNumber]'),'1');
 await p.fill('#quick [name=greenLot]','lot-A');
 await p.click(submit);
 await p.waitForSelector('#quick a[href*="roast_live"]');
 const only=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('roast_')).map(k=>JSON.parse(localStorage[k])).find(x=>x.beanName==='只存照片'));
 assert.ok(only.rorPhotoEvidence);
 assert.equal(only.fcTime,undefined);
 assert.equal(only.rorDatapointsJson,'[]');
 await p.waitForSelector('#quick-list button',{state:'detached'});
 const editLink=await p.locator('#quick a[href*="roast_live"]').first().evaluate(a=>a.href);
 await p.click('#quick a[href*="roast_db"]');
 await p.waitForSelector('#private-photo a');
 await p.click('#day-board button:has-text("照片草稿")');
 assert.match(await p.innerText('#day-list'),/測試咖啡/);
 await p.selectOption('#day-board select','黑武士0.5kg V3版電熱');
 assert.equal(await p.locator('#day-list a').count(),0);
 await p.selectOption('#day-board select','Tank200電熱');
 assert.equal(await p.locator('#day-list a').count(),1);
 await p.goto(base+'/roast_db.html#photo');
 await p.waitForSelector('#day-list a');
 assert.match(await p.innerText('#day-board button[aria-pressed=true]'),/照片草稿/);
 await p.goto(editLink);
 await p.waitForFunction(()=>document.querySelector('#form-bean').value==='測試咖啡');
 await p.fill('#form-origin','衣索比亞');
 await p.fill('#form-process','日曬');
 await p.fill('#form-fc-time','10:37');
 await p.fill('#form-drop-time','11:14');
 if(fixture){
    assert.ok(await p.isVisible('#form-container details:first-child img'));
    await p.waitForSelector('#form-container [data-photo] canvas');
    await p.click('#form-container [data-toggle]');
    assert.ok(await p.isHidden('#form-container [data-photo] canvas'));
    assert.equal(await p.inputValue('#form-drop-time'),'11:14');
 }else{
    await p.locator('.grid-temp').first().fill('180');
 }
 await p.click('#submit-btn');
 await p.waitForURL('**/roast_db.html?id=*',{waitUntil:'commit'});
 const saved=await p.evaluate(()=>JSON.parse(localStorage[new URL(location).searchParams.get('id')]));
 const points=JSON.parse(saved.rorDatapointsJson);
 assert.equal(saved.machine,'Tank200電熱');
 assert.equal(saved.greenLotId,'lot-A');
 assert.ok(points.length>0);
 if(fixture){
    assert.ok(points.every(x=>x.estimated));
    assert.deepEqual(points.filter(x=>x.beanTemp!==null).map(p=>p.beanTemp),[75.9,209.2,213.6]);
    assert.equal(saved.developmentTimeS,37);
    assert.ok(JSON.parse(saved.timelineActionsJson).length>=3);
 }
 assert.equal(saved.dropMassG,null);
 await p.waitForSelector('#private-photo a');
 if(fixture){
    await p.waitForFunction(()=>document.querySelector('#private-photo img')?.naturalWidth>0);
    assert.match(await p.innerText('#private-photo'),/含照片估讀/);
    const input='#import-file';
    await p.setInputFiles(input,'20261030_sca_roasting_data_export.md');
    await p.waitForSelector('dialog[open]');
    assert.match(await p.innerText('dialog h3'),/新增 8/);
    await p.setInputFiles('dialog input[type=file]',fixture);
    await p.locator('dialog[open] label pre').filter({hasText:/1\.jpg → .*_sca_01/}).waitFor();
    assert.match(await p.innerText('dialog[open] label pre'),/1\.jpg → .*_sca_01/);
    await p.click('dialog [value=save]');
    await p.waitForFunction(()=>localStorage.roast_20261030_sca_08);
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage.roast_20261030_sca_01).rorPhotoEvidence.kind),'compressed-photo');
    await p.setInputFiles(input,'20261030_sca_roasting_data_export.md');
    await p.waitForSelector('dialog[open]');
    assert.match(await p.innerText('dialog h3'),/跳過既有 8/);
 }
 await p.goto(base+'/roast_live.html');
 await p.fill('#quick [name=bean]','收件匣測試');
 await p.check('#quick [name=protect]');
 await p.setInputFiles(file,image);
 await status('雲端已保留照片');
 const stub=await p.evaluate(()=>Object.keys(localStorage).find(k=>k.startsWith('roast_')&&JSON.parse(localStorage[k]).inboxPending));
 assert.ok(stub);
 await p.reload();
 await p.getByRole('button',{name:'接續核對'}).click();
 await p.check('#quick [name=photoOnly]');
 await p.click(submit);
 await status('已回讀確認 1');
 assert.equal(await p.evaluate(id=>JSON.parse(localStorage[id]).inboxPending,stub),undefined);
 assert.equal(await p.locator('#inbox-review button').count(),0);
 assert.deepEqual(errors,[]);
 console.log('quick browser OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
