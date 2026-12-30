const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('../scratch/security-runtime/node_modules/@firebase/rules-unit-testing');
const api = require('../scratch/security-runtime/node_modules/firebase/firestore');
const { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, serverTimestamp } = api;
let env, service, publicDb, adminDb;
const now = Math.floor(Date.now() / 1000);
const claims = { coffeeAdmin: true, auth_time: now - 5, coffeeSessionExpiresAt: now + 3500 };
const review = { identityConfirmed: true, flavorReviewed: true, evidenceLimitationsAccepted: true, sensoryBasis: 'reference' };
const roast = { beanName: '測試莊園', roastDate: '2026-10-17', flavorTop: '茉莉、柑橘', flavorMid: '蜂蜜、莓果',
    flavorBase: '可可、回甘', storyCopy: '人工整理的已發布故事', cuppingScore: 86, supplierCuppingNotes: '私人筆記',
    aiRorDiagnosis: { notes: '內部 AI 推測' }, referenceConflicts: ['私人來源衝突'] };
before(async () => {
    env = await initializeTestEnvironment({ projectId: 'demo-coffee-security',
        firestore: { host: '127.0.0.1', port: 8080, rules: readFileSync('firestore.rules', 'utf8') } });
    adminDb = env.authenticatedContext('coffee-site-admin', claims).firestore();
    publicDb = env.unauthenticatedContext().firestore();
    const { createPublicationService } = await import(pathToFileURL(path.resolve('js/publication_service.js')).href);
    service = createPublicationService({ db: adminDb, api, authenticate: async () => 'coffee-site-admin' });
});
after(async () => { if (env) await env.cleanup(); });
test('Lot 管理限管理員、拒絕過期覆寫、封存後仍可查找',async()=>{
    const {lotStore}=await import('../js/green_lots.js');
    const lots=lotStore({db:adminDb,api,authenticate:async()=>true});
    const input={code:'Test-A/12',bean:'莊園',supplier:'供應商',received:'2026-12-30'};
    await lots.save(input);
    const key='coffee_green_lots/lot-test-a%2F12';
    await assertFails(getDoc(doc(publicDb,key)));
    await assertFails(getDocs(collection(publicDb,'coffee_green_lots')));
    await assertFails(setDoc(doc(publicDb,key),{}));
    await assertFails(deleteDoc(doc(adminDb,key)));
    await assertFails(updateDoc(doc(adminDb,key),{version:2,updatedAt:serverTimestamp(),code:'其他'}));
    await assertFails(updateDoc(doc(adminDb,key),{version:2,updatedAt:serverTimestamp(),rogue:true}));
    await assert.rejects(lots.save({...input,code:'test-a/12'}),/已存在/);
    await lots.save({...input,archived:true},1);
    await assert.rejects(lots.save(input,1),/已存在/);
    assert.equal((await lots.list()).find(x=>x.code===input.code).archived,true);
});

test('歷史補登保留私有原始曲線、公開版本及舊機名，拒絕封存批號與過期草稿',async()=>{
    const {lotStore}=await import('../js/green_lots.js');
    const lots=lotStore({db:adminDb,api,authenticate:async()=>true});
    const lot={code:'L-2026',bean:roast.beanName};
    await lots.save(lot);
    const id='lot-correction',original=await service.save(id,{...roast,machine:'Tank-200',
        rorDatapointsJson:'[  ]'},service.newContext());
    const change={patch:{greenLotId:lot.code,machine:'Tank200電熱',batchNumber:4,roastTime:'11:55',restDays:3},lotVersion:1};
    const updated=await service.save(id,null,original._workspace,'manual',change);
    assert.equal(updated.originalMachine,'Tank-200');
    assert.equal(updated.rorDatapointsJson,'[  ]');
    assert.equal(updated.greenLotId,lot.code);
    assert.equal((await getDoc(doc(publicDb,'coffee_roasts',id))).exists(),false);
    assert.equal((await service.history(id,'draft')).items.length,1);
    await assert.rejects(service.save(id,null,original._workspace,'manual',change),/其他分頁/);
    await lots.save({...lot,archived:true},1);
    await assert.rejects(service.save(id,null,updated._workspace,'manual',change),/封存/);
    await assert.rejects(service.save(id,null,updated._workspace,'manual',{patch:{beanName:'錯誤'}}),/欄位無效/);
});
test('私人照片預存不占鍋次，核對後同筆編號、拒絕舊版重送',async()=>{
    const {syncOne}=await import('../js/quick.js');
    const id='roast_quick_inbox',roastDate='2027-01-25',machine='Tank200電熱';
    const item={id,quickToken:crypto.randomUUID(),beanName:'照片測試',roastDate,machine,rorDatapointsJson:'[]',timelineActionsJson:'[]',
        rorPhotoEvidence:{kind:'compressed-photo',dataUrl:'data:image/jpeg;base64,AAAA',pointDataAvailable:false}};
    const stub=await service.save(id,{...item,inboxPending:true},service.newContext(),'roast');
    assert.equal((await getDoc(doc(adminDb,'coffee_batch_days',roastDate))).exists(),false);
    await service.save('other-roast',{...roast,roastDate,machine,batchNumber:1},service.newContext(),'roast');
    const ready={...item,batchNumber:1,autoBatch:true,_inboxVersion:stub._workspace.version};
    await assert.rejects(syncOne(service,{...ready,_inboxVersion:'outdated'}),/雲端資料不同/);
    assert.equal(stub._workspace.version,item.quickToken);
    delete ready._inboxVersion; // Tab closed before the server acknowledgement arrived.
    await syncOne(service,ready);
    assert.equal(ready.batchNumber,2);
    await syncOne(service,ready);
    assert.equal((await service.readConfirmed(id)).inboxPending,undefined);
});

test('跨裝置同鍋次並行，手動衝突不覆寫，跨日移動與刪除釋放鍋次',async()=>{
    const {createPublicationService}=await import('../js/publication_service.js');
    const second=createPublicationService({db:env.authenticatedContext('coffee-site-admin',claims).firestore(),api,authenticate:async()=>'coffee-site-admin'});
    const day='2027-01-20', ref=doc(adminDb,'coffee_batch_days',day);
    const create=(s,id,autoBatch=true)=>s.save(id,{...roast,roastDate:day,batchNumber:1,autoBatch,quickToken:id},s.newContext(),'roast');
    const rows=await Promise.all([create(service,'mobile-a'),create(second,'mobile-b')]);
    assert.deepEqual(rows.map(r=>r.batchNumber).sort(),[1,2]);
    await assert.rejects(create(second,'mobile-c',false),/已使用/);
    assert.equal(await second.read('mobile-c'),null);
    const next=await new Promise(resolve=>{
        const stop=service.watchDay(day,(n,live)=>{if(live){stop();resolve(n);}});
    });
    assert.equal(next,2);
    await service.save('mobile-a',{...rows[0],roastDate:'2027-01-21'},rows[0]._workspace);
    await second.remove('mobile-b',rows[1]._workspace);
    assert.deepEqual((await getDoc(ref)).data().slots,{});
    await assertFails(getDoc(doc(publicDb,ref.path)));
    await assertFails(setDoc(doc(publicDb,ref.path),{slots:{},updatedAt:serverTimestamp()}));
    await assertFails(setDoc(ref,{slots:{},updatedAt:serverTimestamp(),notes:'private'}));
    await assertFails(deleteDoc(ref));
});
test('四台烘豆機各自編號，別名沿用，跨機調整保護與快速草稿伺服器確認',async()=>{
    const {machines}=await import('../js/machines.js');
    const {syncOne}=await import('../js/quick.js');
    const day='2027-02-10';
    const items=Object.values(machines).map((machine,i)=>({id:'photo-test-'+i,beanName:'測試',machine,roastDate:day,
        batchNumber:1,quickToken:'token-'+i,autoBatch:true,restDays:7,rorDatapointsJson:'[{"timeS":30,"ror":7}]',
        timelineActionsJson:'[{"burner":"40%"}]',rorPhotoEvidence:{dataUrl:'data:image/jpeg;base64,AA=='}}));
    for(const item of items){await syncOne(service,item);assert.equal(item.batchNumber,1);}
    await syncOne(service,items[0]);
    const duplicate={...items[2],machine:'Tank-200',id:'photo-retry',quickToken:'next'};
    await syncOne(service,duplicate);
    assert.equal(duplicate.batchNumber,2);
    const black=await service.readConfirmed(items[3].id);
    await assert.rejects(service.save(black.id,{...black,machine:machines.tank},black._workspace),/已使用/);
    const rows=await service.list();
    assert.equal(rows.filter(r=>r.roastDate===day&&r.rorPhotoEvidence).length,5);
    const ref=doc(adminDb,'coffee_batch_days',day);
    await setDoc(ref,{slots:{r_old:1},updatedAt:serverTimestamp()});
    const updated={...items[0],id:'migrated',quickToken:'migrated'};
    await syncOne(service,updated);
    assert.equal(updated.batchNumber,2);
    assert.equal(Object.keys((await getDoc(ref)).data().slots).length,6);
});
async function seed(id) {
    await env.withSecurityRulesDisabled(ctx => setDoc(doc(ctx.firestore(), 'coffee_roasts', id), roast));
    return service.read(id);
}
test('AI 草稿不改公開版，只有管理員能讀取草稿', async () => {
    const old = await seed('flow-ai');
    const draft = await service.save(old.id, { ...old, roastTime:'08:10',batchNumber:3,restDays:7, flavorTop: '新 AI 草稿', storyCopy: '未審核內容' }, old._workspace, 'ai');
    assert.equal(draft._workspace.hasDraft, true);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', old.id))).data().flavorTop, roast.flavorTop);
    await assertFails(getDoc(doc(publicDb, 'coffee_roast_drafts', old.id)));
    await assertFails(getDocs(collection(publicDb, 'coffee_roast_drafts')));
    const ordinary = env.authenticatedContext('ordinary-user', claims).firestore();
    await assertFails(getDoc(doc(ordinary, 'coffee_roast_drafts', old.id)));
});
test('新烘焙只存私有草稿，不會因知道 ID 而公開', async () => {
    const draft = await service.save('flow-new', roast, service.newContext(), 'roast');
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', 'flow-new'))).exists(), false);
    assert.equal(draft.flavorMid, roast.flavorMid);
});
test('缺少審核或超過含頓號 13 字時不能發布', async () => {
    const draft = await service.read('flow-new');
    await assert.rejects(service.publish(draft.id, draft._workspace, { ...review, flavorReviewed: false }), /人工審核/);
    const long = await service.save(draft.id, { ...draft, flavorTop: '一二三四五六七八九十十一二三四' }, draft._workspace, 'manual');
    await assert.rejects(service.publish(long.id, long._workspace, review), /13 字/);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', draft.id))).exists(), false);
});
test('審核發布是交易，公開快照移除內部資料並保留上一版', async () => {
    const draft = await service.read('flow-ai');
    const published = await service.publish(draft.id, draft._workspace, review);
    assert.equal(published._workspace.hasDraft, false);
    const snapshot = (await getDoc(doc(publicDb, 'coffee_roasts', draft.id))).data();
    assert.equal(snapshot.publicationRevision, 1);
    assert.deepEqual([published.roastTime,published.batchNumber,published.restDays],['08:10',3,7]);
    for(const key of ['roastTime','batchNumber','restDays'])assert.equal(Object.hasOwn(snapshot,key),false);
    assert.equal(snapshot.flavorTop, '新AI草稿');
    assert.equal(snapshot.cuppingScore, 0);
    assert.equal(snapshot.supplierCuppingNotes, undefined);
    assert.equal(snapshot.aiRorDiagnosis, undefined);
    assert.equal(snapshot.referenceConflicts, undefined);
    const history = await getDocs(collection(adminDb, 'coffee_publication_history', draft.id, 'versions'));
    assert.equal(history.size, 1);
    assert.equal(history.docs[0].data().record.flavorTop, roast.flavorTop);
    await assertFails(getDoc(doc(publicDb, history.docs[0].ref.path)));
    await assertFails(updateDoc(history.docs[0].ref, { publicationRevision: 99 }));
});
test('過期分頁不能覆寫草稿、發布或捨棄新版本', async () => {
    const a = await service.read('flow-ai');
    const b = await service.read('flow-ai');
    const fresh = await service.save(a.id, { ...a, flavorMid: '人工修訂' }, a._workspace, 'manual');
    await assert.rejects(service.save(b.id, { ...b, flavorMid: '過期內容' }, b._workspace, 'ai'), /其他分頁/);
    await assert.rejects(service.publish(b.id, b._workspace, review), /其他分頁/);
    await assert.rejects(service.discard(b.id, b._workspace), /其他分頁/);
    assert.equal((await service.read(a.id)).flavorMid, fresh.flavorMid);
});
test('發表後還原上一版只產生草稿，捨棄不影響公開版', async () => {
    let current = await service.read('flow-ai');
    current = await service.publish(current.id, current._workspace, review);
    assert.equal(current._workspace.publishedRevision, 2);
    const restored = await service.restorePrevious(current.id, current._workspace);
    assert.equal(restored._workspace.hasDraft, true);
    assert.equal(restored.flavorMid, roast.flavorMid);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', current.id))).data().flavorMid, '人工修訂');
    const discarded = await service.discard(restored.id, restored._workspace);
    assert.equal(discarded._workspace.hasDraft, false);
    assert.equal(discarded.flavorMid, '人工修訂');
});
test('繞過發布交易直接修改公開文件會被規則拒絕', async () => {
    const ref = doc(adminDb, 'coffee_roasts', 'flow-ai');
    const current = (await getDoc(ref)).data();
    await assertFails(updateDoc(ref, { flavorTop: '直接覆寫' }));
    await assertFails(setDoc(ref, { ...current, publicationRevision: 3, publishedAt: serverTimestamp() }));
    const expired = env.authenticatedContext('coffee-site-admin', { ...claims, coffeeSessionExpiresAt: now - 1 }).firestore();
    await assertFails(getDoc(doc(expired, 'coffee_roast_drafts', 'flow-ai')));
});
test('未發布草稿可捨棄，不殘留公開紀錄', async () => {
    const draft = await service.save('flow-discard', roast, service.newContext(), 'manual');
    assert.equal(await service.discard(draft.id, draft._workspace), null);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', draft.id))).exists(), false);
});
test('只填日期不能冒充新杯測依據，管理員可清理未發布草稿', async () => {
    let draft = await service.save('flow-cupped', roast, service.newContext(), 'manual');
    await assert.rejects(service.publish(draft.id, draft._workspace, { ...review, sensoryBasis: 'cupped' }), /杯測日期/);
    await assert.rejects(service.publish(draft.id, draft._workspace, { ...review, sensoryBasis: 'cupped', cuppingDate: '2026-10-17' }), /杯測工具/);
    // A date alone is no longer sufficient evidence; full solo evidence is covered in cupping-workflow.integration.cjs.
    await service.remove(draft.id, draft._workspace);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', draft.id))).exists(), false);
});
test('13 字包含全型頓號可發布，第 14 字不能發布', async () => {
    const exact = '一二三四五六、七八九十甲乙';
    assert.equal(Array.from(exact).length, 13);
    let draft = await service.save('flow-limit', { ...roast, flavorTop: exact }, service.newContext(), 'manual');
    draft = await service.publish(draft.id, draft._workspace, review);
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', draft.id))).data().flavorTop, exact);
    draft = await service.save(draft.id, { ...draft, flavorTop: exact + '丙' }, draft._workspace, 'manual');
    await assert.rejects(service.publish(draft.id, draft._workspace, review), /13 字/);
});

test('手動發布交易不得增刪或替換草稿的公開欄位', async () => {
    const id = 'flow-forged';
    const payload = { ...roast, origin: '台灣', chargeTemp: 190 };
    const draft = await service.save(id, payload, service.newContext());
    const { buildPublicSnapshot } = await import(pathToFileURL(path.resolve('js/publication_model.js')).href);
    const snapshot = buildPublicSnapshot(payload, review, { id, publicationRevision: 1, publishedAt: serverTimestamp(),
        publishedBy: 'coffee-site-admin', sourceDraftVersion: draft._workspace.version });
    function commit(candidate) {
        const batch = api.writeBatch(adminDb);
        batch.set(doc(adminDb, 'coffee_roasts', id), candidate);
        batch.update(doc(adminDb, 'coffee_roast_drafts', id), {
            status: 'published', lastPublishedVersion: draft._workspace.version, basePublishedRevision: 1,
            review: snapshot.publicationReview, updatedAt: serverTimestamp(), updatedBy: 'coffee-site-admin'
        });
        return batch.commit();
    }
    const { origin, ...missing } = snapshot;
    await assertFails(commit(missing));
    for (const change of [{ flavorTop: '替換' }, { chargeTemp: 200 }, { imageUrl: '新增' }, { cuppingScore: 86 }]) {
        await assertFails(commit({ ...snapshot, ...change }));
    }
    assert.equal((await getDoc(doc(publicDb, 'coffee_roasts', id))).exists(), false);
    assert.equal((await service.read(id))._workspace.hasDraft, true);
    await assertSucceeds(commit(snapshot));
    const current = await service.read(id);
    const revised = await service.save(id,{...current,flavorMid:'花蜜'},current._workspace);
    const next = api.writeBatch(adminDb);
    next.set(doc(adminDb,'coffee_roasts',id),{...snapshot,publicationRevision:2,
        sourceDraftVersion:revised._workspace.version,flavorMid:'花蜜'});
    next.update(doc(adminDb,'coffee_roast_drafts',id),{
        status:'published',lastPublishedVersion:revised._workspace.version,basePublishedRevision:2,
        review:snapshot.publicationReview,updatedAt:serverTimestamp(),updatedBy:'coffee-site-admin'
    });
    await assertFails(next.commit());
    assert.equal((await service.read(id))._workspace.publishedRevision,1);
    await service.publish(id,revised._workspace,review);
});

test('公開刪除必須同步建立正確封存，不能重用舊版本', async () => {
    const id = 'flow-delete';
    const current = await seed(id);
    const ref = doc(adminDb, 'coffee_roasts', id);
    const marker = doc(adminDb, 'coffee_publication_history', id);
    const versions = collection(marker, 'versions');
    const archive = { record: roast, publicationRevision: 0, archivedAt: serverTimestamp(), archivedBy: 'coffee-site-admin' };
    await setDoc(doc(versions, 'old'), archive);
    for (const version of ['old', 'missing', 'invalid']) {
        const batch = api.writeBatch(adminDb);
        batch.set(marker, { version });
        if (version === 'invalid') batch.set(doc(versions, version), { ...archive, record: { ...roast, beanName: '錯誤' } });
        batch.delete(ref);
        await assertFails(batch.commit());
    }
    await service.remove(id, current._workspace);
    assert.equal((await getDoc(ref)).exists(), false);
    const history = await getDocs(versions);
    assert.equal(history.size, 2);
    assert.deepEqual(history.docs.find(item => item.id !== 'old').data().record, roast);
    await seed(id);
    await assertFails(deleteDoc(ref));
});

test('舊版待補名封存僅管理員可讀，復原須補名且不改原始內容', async()=>{
    const id='legacy-blank', kind='public', version='legacy-20261219';
    const marker='coffee_publication_history/'+id, path=marker+'/versions/'+version;
    const record={id,beanName:'',roastDate:'2026-10-30',tagsJson:'["old"]',imagesJson:'["image"]'};
    await env.withSecurityRulesDisabled(async ctx=>{
        const db=ctx.firestore();
        await setDoc(doc(db,marker),{version,legacyCategory:'missing',roastDate:record.roastDate});
        await setDoc(doc(db,path),{record,action:'migration',archivedAt:serverTimestamp(),publicationRevision:0});
    });
    await assertFails(getDoc(doc(publicDb,marker)));
    await assertFails(getDoc(doc(publicDb,path)));
    assert.equal((await service.historyIds(true)).find(row=>row.id===id).category,'missing');
    await assert.rejects(service.restore(id,kind,version,service.newContext()),/補上/);
    const restored=await service.restore(id,kind,version,service.newContext(),'補登豆款');
    assert.equal(restored.beanName,'補登豆款');
    assert.equal(restored.imagesJson,record.imagesJson);
    assert.equal(restored._workspace.hasDraft,true);
    assert.equal((await getDoc(doc(publicDb,'coffee_roasts',id))).exists(),false);
    assert.deepEqual((await getDoc(doc(adminDb,path))).data().record,record);
});
test('已移除批次可分別復原公開版和含照片的私有草稿，版本競爭會停止', async () => {
    const id = 'removed-batch';
    const old = await seed(id);
    const photo = {dataUrl:'data:image/jpeg;base64,AA=='};
    const draft = await service.save(id, {...old, flavorTop:'草稿花香', rorPhotoEvidence:photo,
        rorDatapoints:[{timeS:15,ror:5}], timelineActions:[{timeS:15,fire:4}]},old._workspace);
    await service.remove(id,draft._workspace);
    assert.equal(await service.read(id),null);
    assert.ok((await service.historyIds()).includes(id));
    const pub = (await service.history(id,'public')).items[0];
    const backup = (await service.history(id,'draft')).items[0];
    assert.equal(backup.action,'remove');
    const recovered = await service.restore(id,'draft',backup.version,service.newContext());
    assert.deepEqual(recovered.rorPhotoEvidence,photo);
    assert.equal(recovered.rorDatapoints[0].ror,5);
    assert.equal(recovered.timelineActions[0].fire,4);
    assert.equal(recovered._workspace.hasDraft,true);
    await assert.rejects(service.restore(id,'public',pub.version,service.newContext()),/其他分頁/);
    const older = await service.restore(id,'public',pub.version,recovered._workspace);
    assert.equal(older.flavorTop,roast.flavorTop);
    assert.equal((await getDoc(doc(publicDb,'coffee_roasts',id))).exists(),false);
    assert.equal((await service.history(id,'draft')).items[0].action,'restore');
    await assert.rejects(service.restore(id,'draft','missing',older._workspace),/找不到/);
    await service.publish(id,older._workspace,review);
    assert.equal((await getDoc(doc(publicDb,'coffee_roasts',id))).data().flavorTop,roast.flavorTop);
});

test('私有備份不可竄改或重用，缺少備份的直接刪改一律失敗', async () => {
    const id = 'backup-lock';
    const first = await service.save(id,roast,service.newContext());
    const ref = doc(adminDb,'coffee_roast_drafts',id);
    await assertFails(deleteDoc(ref));
    await assertFails(updateDoc(ref,{'payload.beanName':'無備份',draftVersion:crypto.randomUUID(),updatedAt:serverTimestamp()}));
    assert.equal((await service.read(id)).beanName,roast.beanName);
    await service.discard(id,first._workspace);
    const backup = (await service.history(id,'draft')).items[0];
    const path = 'coffee_draft_history/'+id+'/versions/'+backup.version;
    for (const db of [publicDb,env.authenticatedContext('other',claims).firestore(),
        env.authenticatedContext('coffee-site-admin',{...claims,coffeeSessionExpiresAt:now-1}).firestore()]) {
        await assertFails(getDoc(doc(db,path)));
        await assertFails(getDocs(collection(db,'coffee_draft_history')));
        await assertFails(getDocs(collection(db,'coffee_publication_history')));
    }
    await assertFails(deleteDoc(doc(adminDb,path)));
    await assertFails(updateDoc(doc(adminDb,path),{action:'remove'}));
    const active = await service.restore(id,'draft',backup.version,service.newContext());
    await assertFails(deleteDoc(ref));
    const forged = api.writeBatch(adminDb);
    forged.set(doc(adminDb,'coffee_draft_history',id),{version:'forged'});
    forged.set(doc(adminDb,'coffee_draft_history',id,'versions','forged'),{
        record:{...roast,beanName:'錯誤備份'},publicationRevision:0,action:'remove',
        archivedAt:serverTimestamp(),archivedBy:'coffee-site-admin'
    });
    forged.delete(ref);
    await assertFails(forged.commit());
    assert.equal((await service.read(id)).beanName,roast.beanName);
    for(let i=0,row=active;i<10;i++) row=await service.save(id,{...row,beanName:'版本'+i},row._workspace);
    const page=await service.history(id,'draft');
    assert.equal(page.items.length,10);
    assert.equal((await service.history(id,'draft',page.next)).items[0].version,backup.version);
});

test('豆單只有管理員可調整，不接受私有批次、不合法設定及過期分頁',async()=>{
    const {createShelfStore,groupRecords}=await import('../js/catalogue.js');
    const store=createShelfStore({db:adminDb,api,authenticate:async()=>true});
    const batch=await seed('shelf-public');
    const [g]=groupRecords([batch],await store.list());
    const ref=doc(adminDb,'coffee_catalogue',g.key);
    const value={listed:false,representative:batch.id,rank:1};
    await store.save(g,value);
    await assert.rejects(store.save(g,value),/已變更/);
    await assert.rejects(store.save(g,{...value,representative:'other'}),/同款/);
    const saved=(await getDoc(doc(publicDb,ref.path))).data();
    assert.equal(saved.listed,false);
    assert.equal((await getDoc(doc(publicDb,'coffee_roasts',batch.id))).data().beanName,roast.beanName);
    const next={...value,version:2,updatedAt:serverTimestamp()};
    for(const db of [publicDb,env.authenticatedContext('other',claims).firestore(),
        env.authenticatedContext('coffee-site-admin',{...claims,coffeeSessionExpiresAt:now-1}).firestore()])
        await assertFails(setDoc(doc(db,ref.path),next));
    for(const bad of [{version:1},{rank:-1},{rank:7},{rank:1.5},{listed:1},{representative:'unknown'},{privateNotes:'不公開'}])
        await assertFails(setDoc(ref,{...next,...bad}));
    await assertFails(deleteDoc(ref));
    const [again]=groupRecords([batch],await store.list());
    await store.save(again,{listed:true,representative:'',rank:0});
    assert.equal((await getDoc(ref)).data().version,2);
});
