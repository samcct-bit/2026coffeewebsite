import { preparePayload, buildPublicSnapshot, publishedRevision, workspaceRecord, publicationProblems } from './publication_model.js';
import { buildSensoryProfile,roastFingerprint } from './cupping_model.js';
import {newest} from './day_plan.js';
import {batchSync} from './batch_sync.js';
import {lotId} from './green_lots.js';
import {prediction} from './tasting_model.js';

// SDK dependencies are injected so emulator tests exercise the same transactions as the browser.
export function createPublicationService({ db, api, authenticate, uuid = () => crypto.randomUUID() }) {
    const { doc, collection, getDoc, getDocs, runTransaction, serverTimestamp, query, orderBy, limit } = api;
    const pubRef = id => doc(db, 'coffee_roasts', checkedId(id));
    const draftRef = id => doc(db, 'coffee_roast_drafts', checkedId(id));
    const {watchDay,reserve}=batchSync(db,api);
    const reminderRef=id=>doc(db,'coffee_reminders',checkedId(id));
    async function planReminder(tx,id,record,previous){
        if(!Number.isInteger(record?.restDays)){
            if(Number.isInteger(previous?.restDays))return ()=>tx.delete(reminderRef(id));
            return ()=>{};
        }
        const ref=reminderRef(id),current=await tx.get(ref);
        const signature=await roastFingerprint({...record,id});
        const value={roastDate:record.roastDate,restDays:record.restDays,signature,
            locked:current.data()?.locked||'',adopted:['single','repeated'].includes(record.sensoryProfile?.status)?'yes':'no'};
        return ()=>tx.set(ref,value);
    }
    async function reconcileReminder(record,locked){
        await authenticate();
        const ref=reminderRef(record.id),signature=await roastFingerprint(record);
        const aligned=s=>s.data()?.signature===signature&&s.data().restDays===record.restDays&&
            (!locked||s.data().locked===signature);
        if(aligned(await getDoc(ref)))return;
        await runTransaction(db,async tx=>{
            const draft=await tx.get(draftRef(record.id));
            if(!draft.exists()||record._workspace?.version!==draft.data().draftVersion)return;
            if(aligned(await tx.get(ref)))return;
            tx.set(ref,{roastDate:record.roastDate,restDays:record.restDays,signature,
                locked:locked?signature:'',adopted:'no'});
        });
    }
    const historyRef = (id, kind) => {
        if (!['public', 'draft'].includes(kind)) throw new Error('備份類型不正確');
        return doc(db, kind === 'draft' ? 'coffee_draft_history' : 'coffee_publication_history', checkedId(id));
    };
    function archive(tx, id, kind, value, actor, action) {
        if (!value) return;
        const marker = historyRef(id, kind);
        const version = uuid();
        tx.set(marker, { version });
        const record = kind === 'draft' ? value.payload : value;
        tx.set(doc(marker, 'versions', version), {
            record, action, archivedAt: serverTimestamp(), archivedBy: actor,
            publicationRevision: kind === 'draft' ? value.basePublishedRevision : publishedRevision(value)
        });
    }
    async function historyIds(withCategories = false) {
        await authenticate();
        const markers = await Promise.all(['coffee_publication_history','coffee_draft_history']
            .map(name => getDocs(collection(db, name))));
        const ids=[...new Set(markers.flatMap(s => s.docs.map(item => item.id)))].sort();
        if (!withCategories) return ids;
        const legacy=new Map(markers[0].docs.map(item=>[item.id,item.data()]));
        return ids.map(id=>({id,category:legacy.get(id)?.legacyCategory,date:legacy.get(id)?.roastDate}));
    }
    async function history(id, kind, cursor = null) {
        await authenticate();
        const versions = collection(historyRef(id, kind), 'versions');
        const page = await getDocs(query(versions, orderBy('archivedAt','desc'),
            ...(cursor ? [api.startAfter(cursor)] : []), limit(10)));
        return { items: page.docs.map(s => ({ ...s.data(), version: s.id })),
            next: page.size === 10 ? page.docs.at(-1) : null };
    }
    async function restore(id, kind, version, expected, suppliedName = '') {
        await authenticate();
        const snapshot = await getDoc(doc(historyRef(id, kind), 'versions', checkedId(version)));
        if (!snapshot.exists()) throw new Error('找不到指定備份');
        const record={ ...snapshot.data().record, id };
        if (!record.beanName?.trim()) {
            if(!suppliedName.trim() || suppliedName.trim().length>240) throw Error('請先補上 240 字以內的豆名');
            record.beanName=suppliedName.trim();
        }
        return save(id, record, expected, 'restore');
    }
    function checkedId(id) {
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,180}$/.test(id)) throw new Error('批次 ID 格式不正確');
        return id;
    }
    const data = snapshot => snapshot.exists() ? snapshot.data() : null;
    function checkVersion(published, draft, expected) {
        if (!expected || (draft?.draftVersion || null) !== expected.version ||
            !!published !== expected.publishedExists || publishedRevision(published) !== expected.publishedRevision) {
            throw new Error('資料已由其他分頁更新，請重新載入後再操作，避免覆寫新版本');
        }
    }
    async function readConfirmed(id){
        await authenticate();
        const [published,draft]=await Promise.all([api.getDocFromServer(pubRef(id)),api.getDocFromServer(draftRef(id))]);
        if(!published.exists()&&!draft.exists())return null;
        return workspaceRecord(id,data(published),data(draft));
    }
    async function read(id) {
        await authenticate();
        const [published, draft] = await Promise.all([getDoc(pubRef(id)), getDoc(draftRef(id))]);
        if (!published.exists() && !draft.exists()) return null;
        return workspaceRecord(id, data(published), data(draft));
    }
    async function list() {
        await authenticate();
        const [published, drafts] = await Promise.all([getDocs(collection(db, 'coffee_roasts')), getDocs(collection(db, 'coffee_roast_drafts'))]);
        const records = new Map();
        published.forEach(snapshot => records.set(snapshot.id, { published: snapshot.data() }));
        drafts.forEach(snapshot => records.set(snapshot.id, { ...records.get(snapshot.id), draft: snapshot.data() }));
        return Array.from(records, ([id, item]) => workspaceRecord(id, item.published, item.draft))
            .sort(newest);
    }
    async function save(id, record, expected, source = 'manual', correction=null) {
        const actor = await authenticate();
        await runTransaction(db, async tx => {
            const [publishedSnapshot, draftSnapshot] = await Promise.all([tx.get(pubRef(id)), tx.get(draftRef(id))]);
            const published = data(publishedSnapshot), draft = data(draftSnapshot);
            checkVersion(published, draft, expected);
            let payload;
            if(correction){
                const original=draft?.payload||published;
                if(!original||original.inboxPending)throw Error('此筆不可補登');
                const patch=correction.patch;
                if(Object.keys(patch).some(k=>!['greenLotId','machine','roastTime','batchNumber','restDays'].includes(k)))
                    throw Error('補登欄位無效');
                if(patch.greenLotId){
                    const lot=data(await tx.get(doc(db,'coffee_green_lots',lotId(patch.greenLotId))));
                    if(!lot||lot.archived||lot.code!==patch.greenLotId||lot.version!==correction.lotVersion)
                        throw Error('Lot 已變更或封存，請重新載入');
                }
                // Preserve exact historical JSON, photos and private fields rather than rebuilding from the view.
                payload={...(draft?original:preparePayload(original)),...patch};
                if(patch.machine&&!original.originalMachine)payload.originalMachine=original.machine||'未提供';
            }else payload=preparePayload(record);
            if (!payload.beanName || !payload.roastDate) throw new Error('草稿需要豆名與烘焙日期');
            if(source==='ai'&&record?._prediction){
                const words=prediction(record._prediction);
                payload.aiTastingReference=words?{words,signature:await roastFingerprint({...payload,id})}:null;
            }
            const reminder=await planReminder(tx,id,payload,draft?.payload);
            await reserve(tx,id,draft?.payload,payload,(!draft||draft.payload?.inboxPending===true)&&!published&&source==='roast'&&!!payload.quickToken&&payload.autoBatch===true);
            reminder();
            archive(tx, id, 'draft', draft, actor, source === 'restore' ? 'restore' : 'edit');
            tx.set(draftRef(id), {
                payload, publishedPayload: draft?.publishedPayload || (published ? preparePayload(published) : {}),
                // Persist the first version before network acknowledgement so interrupted uploads can resume.
                status: 'draft', source, draftVersion: !draft&&!published&&source==='roast'&&payload.inboxPending===true&&
                    /^[a-f0-9-]{36}$/.test(payload.quickToken)?payload.quickToken:uuid(),
                basePublishedRevision: draft?.status === 'draft' ? draft.basePublishedRevision : publishedRevision(published),
                updatedAt: serverTimestamp(), updatedBy: actor
            });
        });
        return read(id);
    }
    async function publish(id, expected, review) {
        const actor = await authenticate();
        await runTransaction(db, async tx => {
            const [publishedSnapshot, draftSnapshot] = await Promise.all([tx.get(pubRef(id)), tx.get(draftRef(id))]);
            const published = data(publishedSnapshot), draft = data(draftSnapshot);
            checkVersion(published, draft, expected);
            if (!draft || draft.status !== 'draft') throw new Error('沒有待發布草稿');
            if (draft.basePublishedRevision !== publishedRevision(published)) throw new Error('公開版本已變更，請重新載入並比對草稿');
            const problems = publicationProblems(draft.payload, review);
            if (problems.length) throw new Error(problems.join('；'));
            if (review?.sensoryBasis === 'cupped') {
                const ids = draft.payload.cuppingSessionIds;
                if (!Array.isArray(ids) || ids.length < 1 || ids.length > 2) throw new Error('缺少已鎖定杯測場次');
                const sessions = await Promise.all(ids.map(async sessionId => {
                    const snapshot = await tx.get(doc(db, 'coffee_roast_drafts', checkedId(id), 'cupping_sessions', checkedId(sessionId)));
                    if (!snapshot.exists()) throw new Error('杯測證據不存在'); return { ...snapshot.data(), id: sessionId };
                }));
                const profile = await buildSensoryProfile({ ...draft.payload, id }, sessions, draft.payload.sensoryProfile);
                if (['method', 'status', 'flavor', 'mouthfeel', 'aftertaste'].some(key => profile[key] !== draft.payload.sensoryProfile?.[key]) ||
                    JSON.stringify(profile.dates) !== JSON.stringify(draft.payload.sensoryProfile?.dates)) throw new Error('杯測摘要與實測證據不符，請重新採用');
            }
            const revision = publishedRevision(published) + 1;
            const snapshot = buildPublicSnapshot(draft.payload, review, {
                id, publicationRevision: revision, publishedAt: serverTimestamp(), publishedBy: actor, sourceDraftVersion: draft.draftVersion
            });
            archive(tx, id, 'public', published, actor, 'publish');
            tx.set(pubRef(id), snapshot);
            tx.set(draftRef(id), { ...draft, status: 'published', payload: draft.payload, publishedPayload: draft.payload,
                draftVersion: uuid(), basePublishedRevision: revision, lastPublishedVersion: draft.draftVersion,
                review: snapshot.publicationReview, updatedAt: serverTimestamp(), updatedBy: actor });
        });
        return read(id);
    }
    async function discard(id, expected) {
        const actor = await authenticate();
        await runTransaction(db, async tx => {
            const [publishedSnapshot, draftSnapshot] = await Promise.all([tx.get(pubRef(id)), tx.get(draftRef(id))]);
            const published = data(publishedSnapshot), draft = data(draftSnapshot);
            checkVersion(published, draft, expected);
            if (!draft || draft.status !== 'draft') throw new Error('沒有待捨棄的草稿');
            const reminder=await planReminder(tx,id,published?draft.publishedPayload:null,draft.payload);
            await reserve(tx,id,draft.payload,published?draft.publishedPayload:null);
            reminder();
            archive(tx, id, 'draft', draft, actor, 'discard');
            if (!published) tx.delete(draftRef(id));
            else tx.set(draftRef(id), { ...draft, status: 'published', payload: draft.publishedPayload || preparePayload(published),
                draftVersion: uuid(), basePublishedRevision: publishedRevision(published), updatedAt: serverTimestamp(), updatedBy: actor });
        });
        return read(id);
    }
    async function restorePrevious(id, expected) {
        await authenticate();
        const versions = await getDocs(query(collection(db, 'coffee_publication_history', checkedId(id), 'versions'), orderBy('archivedAt', 'desc'), limit(1)));
        if (versions.empty) throw new Error('還沒有可還原的上一版');
        return restore(id, 'public', versions.docs[0].id, expected);
    }
    async function remove(id, expected) {
        const actor = await authenticate();
        await runTransaction(db, async tx => {
            const [publishedSnapshot, draftSnapshot] = await Promise.all([tx.get(pubRef(id)), tx.get(draftRef(id))]);
            checkVersion(data(publishedSnapshot), data(draftSnapshot), expected);
            await reserve(tx,id,data(draftSnapshot)?.payload,null);
            tx.delete(reminderRef(id));
            if (publishedSnapshot.exists()) {
                archive(tx, id, 'public', publishedSnapshot.data(), actor, 'remove');
                tx.delete(pubRef(id));
            }
            if (draftSnapshot.exists()) {
                archive(tx, id, 'draft', draftSnapshot.data(), actor, 'remove');
                tx.delete(draftRef(id));
            }
        });
    }
    return { read,readConfirmed, list, save, publish, discard, restorePrevious, remove, historyIds, history, restore,watchDay,reconcileReminder,
        newContext: () => ({ version: null, publishedExists: false, publishedRevision: 0 }) };
}
