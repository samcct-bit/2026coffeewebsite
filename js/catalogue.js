// Public catalogue entries reference published records only. No draft content is copied.
export function displayName(name) {
    return String(name || '').normalize('NFC').replace(/#\d+|[A-Za-z]+-B\d+/g,'')
        .replace(/[（(][^()（）]*[)）]?/g,'').replace(/[_\s]+/g,' ').trim()
        .replace(/^哥斯大黎加 音樂家(?:系列 |・)(莫札特|蕭邦)$/,'哥斯大黎加 $1')
        .replace(/^(衣索比亞 布穀鳥|哥斯大黎加 木蘭花|哥倫比亞 珮瑪薇瑞莊園)2$/,'$1')
        .replace(/^肯亞 尼亞里 卡安尤古 AA1$/, '肯亞 尼亞里 卡安尤古 AA');
}
export function groupId(record) {
    const name = displayName(record.beanName);
    return 'g-' + (name || record.id).toLowerCase().replaceAll('%','%25').replaceAll('/','%2F');
}
export function eligible(r) {
    return !!displayName(r.beanName) && !/未命名|^精品熟豆$|失速|對比檔|Baked|Failed/i.test(r.beanName)
        && !/Failed/i.test(r.status || '');
}
export function groupRecords(records, settings, compare = compareRecords) {
    const scores=new WeakMap();
    const order=compare===compareRecords?(a,b)=>compareRecords(a,b,scores):compare;
    const groups = new Map();
    for (const record of records) {
        if (!eligible(record)) continue;
        const key = groupId(record);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(record);
    }
    return Array.from(groups, ([key, batches]) => {
        const name = displayName(batches[0].beanName);
        const config = settings.get(key);
        const defaults = ['衣索比亞 布穀鳥','Kenya AA Ndari Estate 72hr Washed','哥斯大黎加 木蘭花'];
        const rank = config?.rank ?? defaults.indexOf(name) + 1;
        const listed = config?.listed ?? true;
        const version = config?.version || 0;
        const preferred = config?.representative || '';
        const byDate = (a,b) => String(b.roastDate||'').localeCompare(String(a.roastDate||'')) || b.id.localeCompare(a.id);
        batches.sort(byDate);
        const automatic = [...batches].sort((a,b) => Number(!!a.classic)-Number(!!b.classic) || order(a,b))[0];
        const chosen = batches.find(b=>b.id===preferred);
        return {key,name,rank,listed,version,batches,automatic,representative:chosen?.id || '',best:chosen || automatic};
    });
}
export function compareRecords(a,b,scores=new WeakMap()) {
    const managed = r => Number.isInteger(r.publicationRevision) && r.publicationRevision>0;
    if(managed(a)!==managed(b)) return managed(a)?-1:1;
    if(managed(a)) return (b.publishedAt?.seconds||0)-(a.publishedAt?.seconds||0)
        || (b.publishedAt?.nanoseconds||0)-(a.publishedAt?.nanoseconds||0) || b.id.localeCompare(a.id);
    const score = r => {
        if(scores.has(r))return scores.get(r);
        let points = r.rorDatapoints;
        if(!Array.isArray(points)) {
            try { points=JSON.parse(r.rorDatapointsJson||'[]'); } catch { points=[]; }
        }
        const result=globalThis.window?.GansingKimAI?.calculateRORQualityScore({
            rorPoints:Array.isArray(points)?points:[], dtr:r.dtrRatio||'', lossRatio:r.lossRatio||''
        }) || 0;
        scores.set(r,result);
        return result;
    };
    const optimized = r => Number(/Optimized/.test(r.status) || r.beanName.includes('優化'));
    return score(b)-score(a) || optimized(b)-optimized(a) || (parseFloat(b.cuppingScore)||0)-(parseFloat(a.cuppingScore)||0)
        || String(b.roastDate||'').localeCompare(String(a.roastDate||'')) || b.id.localeCompare(a.id);
}
export function settingsMap(snapshot) {
    const map = new Map();
    snapshot.forEach(s=>map.set(s.id,s.data()));
    return map;
}
export function combineCatalogue(records, classics) {
    const ids = new Set(records.map(r=>r.id));
    return records.concat(classics.filter(r=>!r.id.startsWith('roast_') && !ids.has(r.id)).map(r=>({...r,classic:true})));
}
export function createShelfStore({db,api,authenticate}) {
    return {
        async list() {
            await authenticate();
            return settingsMap(await api.getDocs(api.collection(db,'coffee_catalogue')));
        },
        async save(group, changes) {
            await authenticate();
            const {rank,listed,representative} = changes;
            const ref = api.doc(db,'coffee_catalogue',group.key);
            const batch = group.batches.find(r=>r.id===representative);
            if(representative && !batch) throw Error('請選取同款的公開批次');
            await api.runTransaction(db,async tx=>{
                const current = await tx.get(ref);
                if((current.data()?.version||0)!==group.version) throw Error('設定已變更，請重新載入再操作');
                if(batch && !batch.classic) {
                    const live = await tx.get(api.doc(db,'coffee_roasts',batch.id));
                    if(!live.exists() || !eligible(live.data()) || groupId(live.data())!==group.key ||
                        live.data().publicationRevision!==batch.publicationRevision) throw Error('批次已變更，請重新載入');
                }
                tx.set(ref,{rank,listed,representative,version:group.version+1,updatedAt:api.serverTimestamp()});
            });
        }
    };
}
