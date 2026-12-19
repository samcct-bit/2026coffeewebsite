const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('C:/Users/samcc/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const records = [
    { id: 'a', beanName: '測試甲', roastDate: '2026-08-12', publicationRevision: 1,
        rorDatapointsJson: JSON.stringify([{ timeS: 0, beanTemp: 100, ror: -5 }, { timeStr: '1:30', beanTemp: 150, ror: 12 }]) },
    { id: 'b', beanName: '測試乙', rorDatapointsJson: '{', dashboardUrl: './roast_db.html' }
];
const mocks = {
    'firebase-app.js': 'export function initializeApp(){}',
    'firebase_config.js': 'export const db={};',
    'firebase-firestore.js': `
        const docs = ${JSON.stringify(records)}.map(r => ({id:r.id, data:()=>r, exists:()=>true}));
        export function getFirestore(){}
        export function collection(_,name){if(!['coffee_roasts','coffee_catalogue'].includes(name)) throw Error(name);return name}
        export function doc(db,name,id){collection(db,name);return id}
        export const getDocs=async name=>name==='coffee_catalogue'?{docs:[],forEach(){}}:{docs,forEach:fn=>docs.forEach(fn)};
        export const getDoc=async id=>docs.find(d=>d.id===id)||{exists:()=>false}, getDocFromServer=getDoc;`,
    'ai_engine.js': '',
    'admin_auth.js': `export function login(){} export async function getAdminToken(){}
        export async function mountAdminUI(init){document.getElementById('password-overlay').style.display='none';await init()}`,
    'publication_store.js': 'export const publicationStore={list:async()=>'+JSON.stringify(records)+'};',
    'cupping_store.js': `export const cuppingStore={list:async()=>[],newId:()=>'first',
        save:async(_,id,form,version,lock)=>window.saved={id,form:structuredClone(form),status:lock?'locked':'draft',referenceSnapshot:{flavorTop:'不可揭露'}}};`
};
(async () => {
    const browser = await chromium.launch({channel:'msedge',headless:true});
    try {
        const page = await browser.newPage();
        const errors = [];
        page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
        page.setDefaultTimeout(5000);
        const origin = 'https://coffee.test';
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            const file = path.basename(url.pathname);
            const js = body => route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
            if (file==='firebase-firestore-lite.js') return js(mocks['firebase-firestore.js']);
            if (Object.hasOwn(mocks,file)) return js(mocks[file]);
            if (url.hostname === 'cdn.tailwindcss.com') return js('window.tailwind={}');
            if (url.origin === origin && /\.(html|js|css)$/.test(file)) return route.fulfill({path:path.join(__dirname,'..',file==='bean.html'?'bean-template.html':url.pathname)});
            if (route.request().resourceType() === 'image') return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
            return route.abort();
        });
        const visit = (name,id='a') => page.goto(origin+'/'+name+'.html?id='+id);
        await visit('cupping');
        await page.waitForSelector('details.cup');
        await page.locator('details.cup').evaluateAll(nodes => nodes.forEach((n,i)=>n.open=i!==0));
        const field = page.locator('[data-cup="2"][data-round="0"][data-category="flavor"]');
        for (const value of ['柑橘','紅茶']) {
            await field.fill(value);
            const y = await page.evaluate(() => { document.getElementById('save-session').click(); return scrollY; });
            await page.waitForFunction(v=>window.saved?.form.cups[2].rounds[0].flavor===v,value);
            assert.equal(await page.evaluate(()=>scrollY),y);
            assert.deepEqual(await page.locator('details.cup').evaluateAll(ns=>ns.map(n=>n.open)),[false,true,true]);
            assert.equal(await page.textContent('#reference-text'),'');
            assert.equal(await page.isVisible('#reference-box'),false);
        }
        page.once('dialog',d=>d.accept());
        await page.click('#lock-session');
        await page.waitForSelector('#reference-box');
        assert.equal(await page.isDisabled('[data-form-field=date]'),true);
        assert.deepEqual(await page.locator('details.cup').evaluateAll(ns=>ns.map(n=>n.open)),[false,true,true]);
        await page.click('#reference-box summary');
        await page.click('#new-session');
        assert.equal(await page.textContent('#reference-text'),'');
        assert.equal(await page.isVisible('#reference-box'),false);
        await visit('label');
        await page.waitForFunction(()=>document.querySelector('#field-title')?.value==='測試甲');
        await page.fill('#field-title','編輯中');
        await page.fill('#batch-search','測試乙');
        assert.equal(await page.inputValue('#batch-select'),'a');
        page.once('dialog',d=>d.dismiss());
        await page.selectOption('#batch-select','b');
        assert.equal(await page.inputValue('#batch-select'),'a');
        assert.equal(await page.inputValue('#field-title'),'編輯中');
        page.once('dialog',d=>d.accept());
        await page.selectOption('#batch-select','b');
        await page.waitForFunction(()=>document.querySelector('#field-title').value==='測試乙');
        await page.getByText(/烘焙日期無效/).waitFor();
        assert.equal(await page.isDisabled('#print'),true);
        await visit('bean');
        assert.equal(await page.locator('#public-curve polyline').count(),2);
        assert.match(await page.textContent('#public-curve'),/1:30/);
        await visit('bean','b');
        assert.match(await page.textContent('#public-curve'),/尚無/);
        assert.equal(await page.locator('a[href*="roast_db"]').count(),0);
        await visit('index');
        await page.waitForSelector('#notice[hidden]',{state:'attached'});
        await page.fill('#q','測試');
        const card = name => page.locator('#coffee-grid .glass-card').filter({hasText:name}).textContent();
        assert.match(await card('測試甲'),/烘焙日期 · 2026-08-12/);
        assert.match(await card('測試乙'),/烘焙日期 · 未提供/);
        assert.deepEqual(errors,[]);
        console.log('杯測、標籤、公開曲線與烘焙日期通過離線測試');
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
