const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('C:/Users/samcc/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root = process.cwd();
const fakeStore = [
    "import {workspaceRecord, preparePayload, buildPublicSnapshot} from '/js/publication_model.js';",
    "const id='publication-ui-test'; let pub={id,beanName:'測試莊園',origin:'哥倫比亞',roastLevel:'淺焙',machine:'盧貝斯1kg全熱風',roastDate:'2026-10-17',flavorTop:'原始花香',flavorMid:'原始蜂蜜',flavorBase:'原始回甘',storyCopy:'原本公開故事',process:'水洗',variety:'Java',rorDatapointsJson:JSON.stringify([{time:'00:00',bt:180,ror:8},{time:'01:00',bt:190,ror:6}]),timelineActionsJson:'[]'}; let draft=null, previous=null, seq=0;",
    "pub.fcTime='08:00';pub.dropTime='09:00';pub.tpTime='01:00';pub.chargeMassG=1000;pub.dropMassG=880;pub.rorDatapointsJson=JSON.stringify([{timeStr:'00:00',timeS:0,beanTemp:180,ror:8,note:''},{timeStr:'08:00',timeS:480,beanTemp:190,ror:6,note:''},{timeStr:'09:00',timeS:540,beanTemp:196,ror:6,note:''}]);",
    "const current=()=>({...workspaceRecord(id,pub,draft),greenLotId:window.missingLot?'':'test-lot',machine:'盧貝斯 1.2kg 近紅外線'});",
    "let lots=[];",
    "window.publicationTest={public:()=>JSON.parse(JSON.stringify(pub)),private:()=>draft,operations:[]};",
    "const check=ctx=>{if(ctx.version!==(draft?.draftVersion||null))throw Error('版本衝突');};",
    "export const publicationStore={newContext:()=>({version:null,publishedExists:false,publishedRevision:0}),list:async()=>[current(),{...current(),id:'prior',roastDate:'2026-10-01',restDays:'',batchNumber:'',roastTime:''}],read:async()=>current(),",
    "lots:{list:async()=>lots,save:async data=>{lots=[{...data,version:1}]}},",
    "shelf:{list:async()=>new Map(),save:async(g,changes)=>{window.shelfResult={key:g.key,...changes}}},",
    "historyIds:async()=>['deleted-id'],history:async()=>({items:[{version:'v1',archivedAt:new Date(),action:'remove',record:{beanName:'<b>已刪除</b>',roastDate:'2026-10-16'}}].map(x=>({...x,archivedAt:{toDate:()=>new Date()}}))}),",
    "restore:async(batch,kind,version)=>{window.recoveryArgs=[batch,kind,version];return current();},",
    "save:async(id,record,ctx,source)=>{check(ctx);draft={payload:preparePayload(record),publishedPayload:draft?.publishedPayload||preparePayload(pub),status:'draft',draftVersion:'test-version-'+(++seq),basePublishedRevision:pub.publicationRevision||0,source};window.publicationTest.operations.push('save');localStorage.setItem('lastDraftSave',JSON.stringify({payload:draft.payload,publicSnapshot:pub,source}));return current();},",
    "publish:async(id,ctx,review)=>{check(ctx);previous=pub;pub=buildPublicSnapshot(draft.payload,review,{id,publicationRevision:(pub.publicationRevision||0)+1,publishedAt:{seconds:1}});draft={...draft,status:'published',publishedPayload:draft.payload,draftVersion:'test-version-'+(++seq)};window.publicationTest.operations.push('publish');return current();},",
    "discard:async()=>{draft={...draft,status:'published',payload:draft.publishedPayload,draftVersion:'test-version-'+(++seq)};return current();},",
    "restorePrevious:async()=>{draft={...draft,status:'draft',payload:preparePayload(previous),draftVersion:'test-version-'+(++seq)};return current();}};"
].join('\n');
const auth = "export async function getAdminToken(){return 'fixture-only';} export async function mountAdminUI(callback){document.getElementById('password-overlay').style.display='none';if(callback)callback();}";
const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://localhost');
        if(url.pathname==='/js/cupping_store.js'){
            res.setHeader('Content-Type','text/javascript');
            return res.end('export const cuppingStore={list:async()=>[]};');
        }
        if (url.pathname === '/js/publication_store.js' || url.pathname === '/js/admin_auth.js') {
            res.setHeader('Content-Type', 'text/javascript');
            return res.end(url.pathname.includes('publication_store') ? fakeStore : auth);
        }
        const target = path.resolve(root, '.' + decodeURIComponent(url.pathname));
        if (!target.startsWith(root + path.sep) || url.pathname.includes('..') || /(?:^|\/)(?:scratch|node_modules|\.git|\.env)/.test(url.pathname)) {
            res.writeHead(403); return res.end();
        }
        res.setHeader('Content-Type', target.endsWith('.html') ? 'text/html' : target.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(await fs.readFile(target));
    } catch { res.writeHead(404); res.end(); }
});
(async () => {
    await new Promise(resolve => server.listen(5501, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' });
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
        const errors = [];
        await page.addInitScript(()=>{
            window.pushActions=[];
            let sub=null;
            Object.defineProperty(window,'PushManager',{value:class{}});
            Object.defineProperty(window,'Notification',{value:{requestPermission:async()=>'granted'}});
            Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>{},ready:Promise.resolve({pushManager:{
                getSubscription:async()=>sub,
                subscribe:async()=>sub={endpoint:'https://web.push.apple.com/fixture',unsubscribe:async()=>{sub=null;}}
            }})}});
            const original=window.fetch;
            window.fetch=async(url,opts)=>{
                if(!String(url).endsWith('/push'))return original(url,opts);
                const {action}=JSON.parse(opts.body);
                window.pushActions.push(action);
                return Response.json({ready:true,publicKey:'fixture',enabled:action==='enable'});
            };
        });
        page.on('pageerror', e => errors.push(e.message));
        page.on('dialog', dialog => dialog.accept());
        await page.goto('http://127.0.0.1:5501/roast_db.html?id=publication-ui-test', { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: '草稿審核與發布' }).waitFor();
        await page.click('#lot-center > summary');
        await page.getByText('歷史資料盤點 · 2 鍋').waitFor();
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page.setViewportSize({width:1280,height:900});
        await page.getByLabel('依資料缺口篩選').selectOption('Lot 未建檔');
        await page.getByText('帶入勾選鍋的候選 Lot').click();
        await page.getByText(/請只勾選有相同單一候選/).waitFor();
        await page.getByLabel('依資料缺口篩選').selectOption('');
        await page.click('#lot-center details summary');
        await page.fill('#lot-center [aria-label="生豆批號"]','test-lot');
        await page.fill('#lot-center [aria-label="生豆名稱"]','測試莊園');
        await page.fill('#lot-center [aria-label="私人備註"]','<b>私人資料</b>');
        await page.getByText('儲存 Lot',{exact:true}).click();
        await page.getByText(/1 個使用中 Lot/).waitFor();
        await page.evaluate(()=>{window.missingLot=true;return window.refreshCoffeeWorkspace()});
        await page.getByLabel('依資料缺口篩選').selectOption('有單一候選');
        await page.getByText('勾選篩選結果',{exact:true}).click();
        await page.getByText('帶入勾選鍋的候選 Lot').click();
        await page.getByText('預覽變更',{exact:true}).click();
        await page.getByText(/確認儲存 2 鍋草稿/).waitFor();
        await page.getByText('勾選篩選結果',{exact:true}).click();
        assert.equal(await page.getByLabel('指定 Lot').inputValue(),'');
        assert.equal(await page.getByText(/確認儲存 2 鍋草稿/).count(),0);
        await page.evaluate(()=>{window.missingLot=false;return window.refreshCoffeeWorkspace()});
        await page.selectOption('#lot-center [aria-label="依 Lot 篩選"]','lot:test-lot');
        await page.getByText('比較同款',{exact:true}).first().click();
        await page.getByText('疊圖比較',{exact:true}).first().click();
        await page.waitForSelector('#comparison-output canvas');
        await page.click('#comparison-panel summary');
        await page.fill('#lot-center [aria-label="搜尋豆名、批號、設備或日期"]','2026-10-17');
        await page.fill('#lot-center [aria-label="補登入豆時間"]','09:21');
        await page.getByText('預覽變更',{exact:true}).click();
        await page.getByText(/確認儲存 1 鍋草稿/).waitFor();
        assert.match(await page.innerText('#lot-center'),/09:21/);
        assert.deepEqual(await page.evaluate(()=>window.publicationTest.operations),[]);
        await page.click('#lot-center > summary');
        await page.click('#phone-reminders button:first-of-type');
        await page.locator('#phone-reminders').getByText(/測試通知已送交/).waitFor();
        await page.click('#phone-reminders button:last-of-type');
        await page.locator('#phone-reminders').getByText('已關閉本機推播。').waitFor();
        assert.deepEqual(await page.evaluate(()=>window.pushActions),['check','key','enable','disable']);
        await page.fill('#day-board input','2026-10-17');
        assert.match(await page.innerText('#day-list'),/測試莊園/);
        assert.match(await page.getAttribute('#day-board a','href'),/day=2026-10-17&batch=1#quick/);
        await page.click('#day-board button:has-text("未排程")');
        assert.equal(await page.locator('#day-list a').count(),2);
        assert.equal(await page.getAttribute('#day-list a','href'),'./cupping.html?id=publication-ui-test');
        await page.evaluate(async()=>{
            const {dayBoard}=await import('./js/day_board.js');
            const {roastFingerprint}=await import('./js/cupping_model.js');
            const root=document.createElement('div');
            root.id='test-board';
            document.body.append(root);
            const rows=['locked','draft','stale','error'].map(id=>({id,beanName:id,roastDate:'2020-01-01',restDays:3,batchNumber:1}));
            const update=dayBoard(root,()=>{},()=>{},async id=>{
                if(id==='error')throw Error('offline');
                return [{batchId:id,status:id==='draft'?'draft':'locked',roastFingerprint:id==='stale'?'old':await roastFingerprint(rows.find(r=>r.id===id))}];
            });
            update(rows);
            window.clearTestBoard=()=>{update(null);root.remove();};
        });
        await page.click('#test-board button:has-text("待杯測 3")');
        const remaining=await page.innerText('#test-board #day-list');
        assert.match(remaining,/杯測草稿/);
        assert.match(remaining,/烘焙資料已變更/);
        assert.match(remaining,/杯測狀態未確認/);
        await page.click('#test-board button:has-text("已杯測 1")');
        assert.match(await page.innerText('#test-board #day-list'),/已鎖定/);
        await page.fill('#test-board input','2020-01-01');
        assert.match(await page.innerText('#test-board #day-list'),/鍋次重複/);
        await page.evaluate(()=>window.clearTestBoard());
        await page.click('#open-shelf');
        await page.fill('#shelf input','測試莊園');
        await page.click('#shelf details:visible summary');
        await page.selectOption('#shelf details:visible select[aria-label=上架狀態]','no');
        await page.selectOption('#shelf details:visible select[aria-label=精選順位]','2');
        await page.selectOption('#shelf details:visible select[aria-label=代表批次]','publication-ui-test');
        await page.click('#shelf details:visible button');
        assert.deepEqual(await page.evaluate(()=>window.shelfResult),{key:'g-測試莊園',listed:false,rank:2,representative:'publication-ui-test'});
        await page.click('#shelf > button');
        await page.click('#open-recovery');
        await page.selectOption('#recovery select[aria-label=備份批次]','deleted-id');
        await page.getByText('私有草稿歷史',{exact:true}).click();
        await page.locator('#recovery strong').waitFor();
        assert.equal(await page.locator('#recovery strong b').count(),0);
        await page.getByText('復原為私有草稿',{exact:true}).click();
        await page.locator('#recovery').waitFor({state:'hidden'});
        assert.deepEqual(await page.evaluate(()=>window.recoveryArgs),['deleted-id','draft','v1']);
        await page.click('#open-recovery');
        await page.evaluate(()=>window.dispatchEvent(new Event('coffee-logout')));
        assert.equal(await page.locator('#day-board').textContent(),'');
        assert.equal(await page.locator('#phone-reminders').textContent(),'');
        assert.equal(await page.locator('#recovery').isVisible(),false);
        assert.equal(await page.locator('#recovery').textContent(),'');
        await page.evaluate(()=>window.refreshCoffeeWorkspace());
        await page.click('#comparison-panel summary');
        await page.selectOption('#compare-roast','prior');
        const decision=page.locator('#roast-decision');
        await decision.getByText('將本鍋設為個人基準').click();
        await decision.getByText(/已選本鍋/).waitFor();
        await decision.getByText('比較四台設備與推薦基準').click();
        await decision.getByText(/已核對 1 鍋/).waitFor();
        assert.match(await decision.innerText(),/尚無跨日穩定/);
        await decision.getByText(/疊圖 2026-10-01/).click();
        assert.ok(await page.isChecked('#align-fc'));
        await page.check('#align-fc');
        await page.waitForSelector('#comparison-output canvas');
        assert.match(await page.innerText('#comparison-output'),/同時點 3 組/);
        await page.click('#load-calibration');
        await page.getByText(/目前無符合條件的鎖定場次/).waitFor();
        await page.setViewportSize({width:390,height:844});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        await page.setViewportSize({width:1280,height:900});
        await page.evaluate(() => {
            window.GansingKimAI.generateRORDiagnosis = async data => {
                window.receivedEvidence=data.calibration;
                return { suggestion: '測試假設' };
            };
            window.GansingKimAI.calculateRORQualityScore = () => 80;
            window.GansingKimAI.generateCoffeeFlavorAI = async () => ({
                topNote: 'AI柑橘', midNote: '蜂蜜、花香', baseNote: '可可、回甘',
                storyCopy: '<img src=x onerror="window.pwned=1">測試文案',
                generationStatus: 'ai', referenceConflicts: ['來源待核對']
            });
        });
        await page.locator('button[onclick="reanalyzeRecordAndUpdateHome()"]').click();
        await page.waitForFunction(() => window.publicationTest.operations.includes('save'));
        assert.equal(await page.evaluate(()=>window.receivedEvidence.history.n),3);
        await page.getByText('有待審核草稿。公開網站仍顯示上一個已發布版本。', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.publicationTest.public().flavorTop), '原始花香');
        assert.equal(await page.evaluate(() => window.pwned), undefined);
        assert.equal(await page.locator('#publication-panel img').count(), 0);
        await page.getByRole('button', { name: '編輯草稿', exact: true }).click();
        await page.locator('#edit-flavorTop').fill('人工修訂、可可');
        await page.fill('#edit-modal [name=batchNumber]','5');
        await page.fill('#edit-modal [name=roastTime]','09:10');
        await page.fill('#edit-modal [name=restDays]','7');
        await page.locator('#edit-modal button[type=submit]').click();
        await page.locator('#day-board button').filter({hasText:/待杯測 1|養豆中 1/}).first().waitFor();
        await page.fill('#day-board input','2026-10-17');
        assert.match(await page.innerText('#day-list'),/09:10 · 第 5 鍋/);
        assert.match(await page.getAttribute('#day-board a','href'),/batch=6#/);
        await page.getByRole('button', { name: '審核並發布', exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.publicationTest.public().flavorTop), '原始花香');
        await page.getByRole('button', { name: '審核並發布', exact: true }).click();
        await page.getByRole('status').filter({ hasText: '人工審核' }).waitFor();
        assert.equal(await page.evaluate(() => window.publicationTest.operations.includes('publish')), false);
        await page.setViewportSize({ width: 390, height: 844 });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 1, 'Mobile page overflow: ' + overflow);
        await page.screenshot({ path: 'scratch/publication-review-mobile.png', fullPage: true });
        for (const key of ['identityConfirmed', 'flavorReviewed', 'evidenceLimitationsAccepted']) {
            await page.locator('[data-review-field=' + key + ']').check();
        }
        await page.getByRole('button', { name: '審核並發布', exact: true }).click();
        await page.waitForFunction(() => window.publicationTest.operations.includes('publish'));
        assert.equal(await page.evaluate(() => window.publicationTest.public().flavorTop), '人工修訂、可可');
        await page.getByRole('button', { name: '還原上一版為草稿', exact: true }).click();
        await page.getByText('有待審核草稿。公開網站仍顯示上一個已發布版本。', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.publicationTest.public().flavorTop), '人工修訂、可可');
        await page.getByRole('button', { name: '捨棄草稿', exact: true }).click();
        await page.getByText('目前沒有待發布草稿。編輯或 AI 再分析後，會先另存草稿。', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.publicationTest.public().flavorTop), '人工修訂、可可');
        await page.getByRole('button', { name: '編輯草稿', exact: true }).click();
        await page.evaluate(() => { window.GansingKimAI.generateCoffeeFlavorAI = () => new Promise(resolve => { window.finishTestAI = resolve; }); });
        await page.locator('#edit-ai-btn').click();
        await page.waitForFunction(() => typeof window.finishTestAI === 'function');
        await page.locator('#edit-flavorTop').fill('保留人工內容');
        await page.evaluate(() => window.finishTestAI({ topNote: '過期AI結果', midNote: '蜂蜜', baseNote: '可可' }));
        await page.waitForFunction(() => !document.getElementById('edit-ai-btn').disabled);
        assert.equal(await page.locator('#edit-flavorTop').inputValue(), '保留人工內容');
        await page.evaluate(() => window.closeEditModal());
        await page.goto('http://127.0.0.1:5501/roast_live.html?id=publication-ui-test', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => document.getElementById('form-bean').value === '測試莊園');
        await page.locator('#form-flavor-top').fill('即時烘焙草稿');
        await page.locator('#submit-btn').click();
        await page.waitForURL('**/roast_db.html?id=publication-ui-test');
        const liveSave = await page.evaluate(() => JSON.parse(localStorage.getItem('lastDraftSave')));
        assert.equal(liveSave.payload.flavorTop, '即時烘焙草稿');
        assert.equal(liveSave.publicSnapshot.flavorTop, '原始花香');
        assert.equal(liveSave.source, 'roast');
        assert.deepEqual(errors, []);
        console.log('PASS browser: AI draft → manual edit → review gate → publish → restore draft → discard; late AI cannot overwrite edits; live roast saves draft; escaped content; mobile width; zero page errors.');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
