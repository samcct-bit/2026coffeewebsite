import { readFileSync } from 'node:fs';
import { home, link, lookup } from '../lib/public.mjs';
import '../js/selection.js';

const template = readFileSync('bean-template.html','utf8')
    .replace(/\/\/ local-source-start[\s\S]*?\/\/ local-source-end/g,'');
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const json = obj => JSON.stringify(obj).replaceAll('<','\\u003c');
const keys = 'id beanName origin process variety altitude roastDate roastLevel machine dtrRatio lossRatio cuppingScore flavorTop flavorMid flavorBase brewTemp brewMethod brewGuideNote dashboardUrl storyCopy publicationRevision rorDatapoints rorDatapointsJson'.split(' ');
export function render(bean) {
    const record = Object.fromEntries(keys.map(key=>[key,bean?.[key]]));
    const sensory = bean?.sensoryProfile;
    const basis = bean?.publicationReview?.sensoryBasis;
    record.publicationReview = {sensoryBasis:basis};
    const solo = basis==='cupped' && sensory?.method==='solo' && ['single','repeated'].includes(sensory.status)
        && ['flavor','mouthfeel','aftertaste'].every(k=>typeof sensory[k]==='string' && sensory[k].trim() && [...sensory[k]].length<=13);
    if (solo) {
        const {method,status,dates,flavor,mouthfeel,aftertaste} = sensory;
        record.sensoryProfile = {method,status,dates,flavor,mouthfeel,aftertaste};
    }
    const flavors = solo ? [sensory.flavor,sensory.mouthfeel,sensory.aftertaste]
        : [record.flavorTop,record.flavorMid,record.flavorBase];
    const name = bean?.beanName || '豆款尚未發布或找不到';
    const {art,notes} = globalThis.CoffeeMenu.describe({name,flavors});
    const image = home+'share/'+(art==='seal'?'house':art)+'.jpg';
    const title = name+' | 金成淬職人精選';
    const url = bean && link(bean.id);
    const taste = flavors.filter(s=>s && s!=='未提供').join('・');
    const description = [name,record.roastLevel,record.process,record.roastDate,
        taste && (basis==='cupped'?'本批杯測':'風味參考')+'｜'+taste].filter(Boolean).join(' · ');
    const schema = {'@context':'https://schema.org','@type':'WebPage',name:title,description,url,image,inLanguage:'zh-TW',
        isPartOf:{'@type':'WebSite',name:'金成淬',url:home}};
    const tags = bean ? `<meta name="description" content="${escape(description)}">
    <link rel="canonical" href="${escape(url)}">
    <meta property="og:site_name" content="金成淬">
    <meta property="og:type" content="website">
    <meta property="og:locale" content="zh_TW">
    <meta property="og:url" content="${escape(url)}">
    <meta property="og:title" content="${escape(title)}">
    <meta property="og:description" content="${escape(description)}">
    <meta property="og:image" content="${image}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${escape(name)} · 金成淬咖啡">
    <meta name="twitter:card" content="summary_large_image">
    <script type="application/ld+json">${json(schema)}</script>` : '<meta name="robots" content="noindex">';
    // Apply data only after matching the trusted template. Never interpret replacement tokens in user text.
    return template.replace(/<title>.*?<\/title>\s*<meta name="description" [^>]*>|讀取豆款中…|<div id="specimen"|<div class="notes" id="tasting-notes">|\/\/ local-read-start[\s\S]*?\/\/ local-read-end/g, token=>{
        if (token.startsWith('<title>')) return '<title>'+escape(title)+'</title>\n    '+tags;
        if (token.startsWith('//')) return 'const record = '+(bean?'JSON.parse('+json(JSON.stringify(record))+')':'null')+';';
        if (token.startsWith('<div id=')) return token+' class="art '+art+'"';
        if (token.startsWith('<div')) return token+escape(notes);
        return escape(name);
    });
}
export default async function handler(req,res) {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Cache-Control','private, no-store');
    try {
        const bean = await lookup(req.query.id);
        res.status(bean ? 200 : 404).end(render(bean));
    } catch {
        res.setHeader('Retry-After','60');
        res.status(503).end('<!doctype html><html lang="zh-TW"><meta charset="utf-8"><title>暫時無法讀取豆款</title>暫時無法讀取豆款，請稍後重新整理。<a href="/">返回豆單</a></html>');
    }
}
