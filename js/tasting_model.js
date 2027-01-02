import {validDate,taipeiDate,roastFingerprint} from './cupping_model.js';
export const scales={acid:'酸質',sweet:'甜感',bitter:'苦感'};
export const descriptors={flavor:'風味',mouthfeel:'口感',aftertaste:'餘韻'};
export const concerns=['無明顯異常','草青','焦苦','乾澀','木質','其他','不確定'];
export function validate(note,roastDate){
    if(!validDate(note.date)||!validDate(roastDate)||note.date<roastDate||note.date>taipeiDate())throw Error('品飲日期須介於烘焙日與今天');
    for(const key of Object.keys(scales))if(!Number.isInteger(note[key])||note[key]<1||note[key]>5)throw Error('請選擇酸、甜、苦強度');
    for(const key of Object.keys(descriptors)){
        if(typeof note[key]!=='string'||!note[key].trim()||note[key].length>100)throw Error('請填寫風味、口感與餘韻，不確定可填未辨識');
    }
    if(!concerns.includes(note.concern)||typeof note.blind!=='boolean')throw Error('請確認異常狀況');
}
export function prediction(result){
    if(result?.generationStatus!=='ai'||result.mixedReference)return null;
    const terms=[result.topNote,result.midNote,result.baseNote];
    return terms.every(t=>typeof t==='string'&&t.trim())?terms.map(t=>t.trim()).join('、'):null;
}
export async function reference(record){
    const signature=await roastFingerprint(record);
    const ai=record.aiTastingReference;
    if(ai?.signature===signature&&typeof ai.words==='string'&&ai.words)return {source:'ai',words:ai.words};
    return {source:'reference',words:[record.flavorTop,record.flavorMid,record.flavorBase].filter(Boolean).join('、').slice(0,500)};
}
function terms(text){
    return new Set(text.split(/[、,，;；\n]/).map(t=>t.normalize('NFC').trim()).filter(t=>t&&!['無','未辨識','不確定','待確認'].includes(t)));
}
export function differences(row){
    const baseline=terms(row.reference.words),actual=terms(Object.keys(descriptors).map(k=>row.note[k]).join('、'));
    return {shared:[...baseline].filter(w=>actual.has(w)),missing:[...baseline].filter(w=>!actual.has(w)),
        added:[...actual].filter(w=>!baseline.has(w))};
}
export function nextStep(n){
    if(n.concern!=='無明顯異常')return '先用相同水質與研磨重測，排除沖煮偏差。若異常重現，再比對同 Lot 的風火與一爆前後 ROR，先不判定烘焙瑕疵。';
    if(n.bitter>=4&&n.sweet<=2)return '先排除過度萃取。若複測仍苦且甜感弱，下一鍋固定設備與投豆量，只試縮短一爆後發展時間，再盲測。';
    if(n.acid>=4&&n.sweet<=2)return '先排除萃取不足。若複測仍酸強甜弱，下一鍋只試延長一爆後發展時間，記錄實際秒數再盲測。';
    return '保留本鍋作基準，固定養豆天數與沖煮條件，換日盲測確認風味能否重現。';
}
export function roastAge(roastDate,date=taipeiDate()){
    if(!validDate(roastDate)||!validDate(date)||date<roastDate)return null;
    return (Date.parse(date)-Date.parse(roastDate))/86400000;
}
export async function tastingReport(batch,rows){
    const signature=await roastFingerprint(batch),byDay=new Map(),excluded={},timeline=[];
    const skip=reason=>{excluded[reason]=(excluded[reason]||0)+1;};
    const newest=(a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)
        ||(b.createdAt?.nanoseconds||0)-(a.createdAt?.nanoseconds||0);
    for(const r of [...rows].sort(newest)){
        if(r.batchId!==batch.id||r.signature!==signature){skip('不同批次或舊版資料');continue;}
        const n=r.note;
        try{validate(n,batch.roastDate);}catch{skip('紀錄不完整');continue;}
        let reason='';
        if(n.concern!=='無明顯異常')reason=n.concern+'待複測';
        else if(!n.blind)reason='未確認盲測';
        else if(byDay.has(n.date))reason='同日已有較新合格紀錄';
        if(reason)skip(reason);
        else byDay.set(n.date,n);
        timeline.push({age:roastAge(batch.roastDate,n.date),note:n,reason});
    }
    timeline.sort((a,b)=>a.age-b.age);
    const notes=[...byDay.values()],stats={days:notes.length},unstable=[],repeated={};
    for(const key of Object.keys(descriptors)){
        const counts=new Map();
        for(const n of notes)for(const w of terms(n[key]))counts.set(w,(counts.get(w)||0)+1);
        repeated[key]=[...counts].filter(([,count])=>count>=2).sort((a,b)=>b[1]-a[1]);
    }
    for(const k of Object.keys(scales)){
        if(!notes.length)break;
        const v=notes.map(n=>n[k]);
        if(Math.max(...v)-Math.min(...v)>1)unstable.push(scales[k]);
        stats[k]=Math.round(10*v.reduce((a,b)=>a+b,0)/v.length)/10;
    }
    return {timeline,excluded,days:notes.length,repeated,unstable,stats:notes.length>=2&&!unstable.length?stats:null};
}
export async function quickSummary(batch,rows){
    return (await tastingReport(batch,rows)).stats;
}
