import { classicBeansDatabase } from '../js/classic_beans.js';
import { groupId, eligible, combineCatalogue } from '../js/catalogue.js';

export const home = 'https://2026coffeewebsite.vercel.app/';
export const link = id => home + 'bean.html?id=' + encodeURIComponent(id);
const base = 'https://firestore.googleapis.com/v1/projects/my-teaching-tools-01/databases/(default)/documents/';
export const valid = id => typeof id === 'string' && id.length > 0 && id.length <= 500
    && !/[\/\\\x00-\x1f]/.test(id) && !/^\.{1,2}$/.test(id);
function decode(v) {
    if (v.mapValue) return fields(v.mapValue.fields);
    if (v.arrayValue) return (v.arrayValue.values || []).map(decode);
    if (v.integerValue != null) return Number(v.integerValue);
    return v.stringValue ?? v.doubleValue ?? v.booleanValue ?? null;
}
const fields = obj => Object.fromEntries(Object.entries(obj || {}).map(([k,v])=>[k,decode(v)]));
async function read(path, single=false) {
    const response = await fetch(base + path, {signal:AbortSignal.timeout(5500)});
    if (single && response.status===404) return null;
    if (!response.ok) throw Error('Public catalogue unavailable');
    const body = await response.json();
    if (single && !body.name) throw Error('Invalid document');
    return single ? fields(body.fields) : body;
}
export async function lookup(id) {
    if (!valid(id)) return null;
    const data = await read('coffee_roasts/'+encodeURIComponent(id),true);
    const bean = data ? {...data,id} : classicBeansDatabase.find(r=>r.id===id && !id.startsWith('roast_'));
    if (!bean || !eligible(bean)) return null;
    const config = await read('coffee_catalogue/'+encodeURIComponent(groupId(bean)),true);
    return !config || config.listed===true ? bean : null;
}
async function list(name, keys) {
    const query = new URLSearchParams({pageSize:'300'});
    for (const key of keys) query.append('mask.fieldPaths',key);
    const rows = [];
    do {
        const page = await read(name+'?'+query);
        for (const doc of page.documents || []) rows.push({...fields(doc.fields),id:doc.name.split('/').pop()});
        if (!page.nextPageToken) return rows;
        query.set('pageToken',page.nextPageToken);
    } while (true);
}
export async function sitemap() {
    const [records, settings] = await Promise.all([
        list('coffee_roasts',['beanName','status']), list('coffee_catalogue',['listed'])
    ]);
    const hidden = new Set(settings.filter(r=>r.listed!==true).map(r=>r.id));
    const urls = combineCatalogue(records,classicBeansDatabase)
        .filter(r=>valid(r.id) && eligible(r) && !hidden.has(groupId(r))).map(r=>link(r.id));
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + [home,...urls].map(url=>'<url><loc>'+url+'</loc></url>').join('\n')+'\n</urlset>';
}
