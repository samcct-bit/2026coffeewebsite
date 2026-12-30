import { groupId } from './catalogue.js';
import {machineKey} from './machines.js';
import { developmentSeconds, evidenceProblems, profileCandidates, compareReference } from './cupping_model.js';
import { earlierSameDay,newest } from './day_plan.js';

const text = v => String(v ?? '').normalize('NFC').trim().toLowerCase();
const known = v => !['','設備','未提供','未知','無','-','n/a','未記錄'].includes(text(v));
const numeric = v => (typeof v==='number' || (typeof v==='string' && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null;
export function seconds(v) {
    const m = /^(\d{1,3}):([0-5]\d)$/.exec(text(v));
    return m ? 60*Number(m[1])+Number(m[2]) : null;
}
export function curve(record) {
    const points = Array.isArray(record.rorDatapoints) ? record.rorDatapoints : [];
    const seen = new Map();
    let invalid=0, estimated=false;
    const drop=seconds(record.dropTime);
    for (const p of points) {
        if (p?.estimated || p?.rorBasis==='photo-estimate') estimated=true;
        const t=numeric(p?.timeS) ?? seconds(p?.timeStr || p?.time || p?.[0]);
        const y=numeric(Array.isArray(p)?p[2]:p?.ror);
        if (t===null || t<0 || (drop>0 && t>drop)) { invalid++; continue; }
        // Ambiguous samples break the line, just like unreadable points.
        seen.set(t,seen.has(t)?null:y);
    }
    const series=[...seen].sort((a,b)=>a[0]-b[0]);
    const valid=series.filter(([,y])=>y!==null);
    const dev=developmentSeconds(record);
    return {series,estimated,valid:valid.length,missing:points.length-valid.length,invalid,
        fc:seconds(record.fcTime),dev:dev>0?dev:null,drop};
}
export function match(a,b) {
    const same = k => known(a[k]) && text(a[k])===text(b[k]);
    const mismatch = k => known(a[k]) && known(b[k]) && !same(k);
    const lot=same('greenLotId');
    const bean=groupId(a)===groupId(b) && known(a.beanName);
    const reasons=[];
    if (!known(a.machine)||!known(b.machine)||machineKey(a.machine)!==machineKey(b.machine)) reasons.push('設備不同或未填');
    if (!bean) reasons.push('不同豆款');
    if (mismatch('greenLotId')) reasons.push('生豆 lot 不同');
    if (!known(a.greenLotId)||!known(b.greenLotId)) reasons.push('生豆 Lot 未齊');
    if (mismatch('process') || mismatch('variety') || mismatch('origin')) reasons.push('產地、品種或處理法不同');
    const mass=numeric(a.chargeMassG), prior=numeric(b.chargeMassG);
    if (!(mass>0 && prior>0)) reasons.push('投豆量未填');
    if (mass>0 && prior>0 && Math.abs(mass-prior)/prior>0.1) reasons.push('投豆量差逾 10%');
    if (!b.roastDate || !a.roastDate || b.roastDate>a.roastDate) reasons.push('日期缺漏或較晚');
    else if(b.roastDate===a.roastDate&&!earlierSameDay(b,a))reasons.push('同日批次無法確認較早烘焙');
    return {lot,bean,reasons,rank:(lot?8:0)+(bean?4:0)+(same('machine')?2:0)+(same('roastLevel')?1:0)};
}
export function candidates(a,rows) {
    return rows.filter(b=>b.id!==a.id && curve(b).valid>=2).map(b=>({b,...match(a,b)}))
        .sort((x,y)=>Number(!!x.reasons.length)-Number(!!y.reasons.length)||y.rank-x.rank||
            newest(x.b,y.b));
}
export function compare(a,b,align=false) {
    const left=curve(a), right=curve(b);
    const {reasons,lot}=match(a,b);
    if (left.estimated || right.estimated) reasons.push('含照片估讀');
    if (align && (!(left.fc>0) || !(right.fc>0) || left.fc>=left.drop || right.fc>=right.drop)) {
        throw Error('一爆或下豆時間缺漏或順序有誤');
    }
    const shift = c => c.series.map(([x,y])=>[x-(align?c.fc:0),y]);
    const lines=[shift(left),shift(right)];
    const reference=new Map(lines[1]);
    const pairs=lines[0].filter(([x,y])=>y!==null && reference.get(x)!=null);
    const delta=pairs.map(([x,y])=>y-reference.get(x));
    const devDelta=left.dev && right.dev ? left.dev-right.dev : null;
    const n=delta.length;
    if (n<3) reasons.push('相同時間有效點不足 3 筆');
    const mean=n?Number((delta.reduce((s,v)=>s+v,0)/n).toFixed(2)):null;
    return {lines,left,right,mean,n,devDelta,reasons,lot,align};
}

// Only use independently recorded observations, never an unverified draft or a different roast.
export async function calibration(record,sessions) {
    const accepted=[], excluded=[];
    for (const s of sessions) {
        if (s.status!=='locked') continue;
        const problems=await evidenceProblems(record,[s]);
        if (problems.length) excluded.push('資料變更或場次不完整');
        else if (!s.form.referenceHidden) excluded.push('曾查看提示');
        else if (s.form.cups.some(c=>c.concern.trim())) excluded.push('有逐杯異常，請查閱');
        else if (known(record.greenLotId) && text(record.greenLotId)!==text(s.form.greenLot)) excluded.push('lot 不一致');
        else accepted.push(s);
    }
    accepted.sort((a,b)=>b.form.date.localeCompare(a.form.date));
    const selected=accepted.slice(0,1);
    for (const s of accepted.slice(1)) {
        if (!(await evidenceProblems(record,[selected[0],s])).length) { selected.push(s); break; }
    }
    if (!selected.length) return {count:0,excluded};
    const words=profileCandidates(selected);
    const repeated=new Set(Object.values(words).flat());
    const original=compareReference(selected[0]);
    const reference=new Set([...original.shared,...original.referenceOnly]);
    return {count:selected.length,dates:selected.map(s=>s.form.date),excluded,words,
        shared:[...reference].filter(t=>repeated.has(t)),unconfirmed:[...reference].filter(t=>!repeated.has(t)),
        added:[...repeated].filter(t=>!reference.has(t))};
}

// No tasting text, identifiers, URLs or free-form notes leave the browser here.
export function evidence(comparison,cup) {
    const result={};
    if (comparison && !comparison.reasons.length) {
        const {mean,n,devDelta,align,lot}=comparison;
        result.history={mean,n,devDelta,align,lot};
    }
    if (cup?.count) result.cup={count:cup.count,shared:cup.shared.length,
        unconfirmed:cup.unconfirmed.length,added:cup.added.length};
    return result;
}
