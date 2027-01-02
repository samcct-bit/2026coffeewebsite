import {compare,curve,match,seconds,calibration} from './roast_comparison.js';
import {machines,machineKey} from './machines.js';
import {groupId,eligible} from './catalogue.js';
import {validDate} from './cupping_model.js';
import {tastingReport} from './tasting_model.js';

export function loss(r){
    const input=Number(r.chargeMassG),out=Number(r.dropMassG);
    if(input>0&&out>0&&out<input)return (input-out)*100/input;
    if(out>0)return null;
    const v=String(r.lossRatio??'').trim().replace(/[%％]$/,'');
    return /^\d+(\.\d+)?$/.test(v)&&Number(v)>0&&Number(v)<100?Number(v):null;
}
export function blockers(r){
    const c=curve(r),issues=[];
    if(!eligible(r)||!validDate(r.roastDate))issues.push('豆款或日期無效');
    if(!machines[machineKey(r.machine)])issues.push('設備未歸類');
    if(!match(r,r).lot)issues.push('缺 Lot');
    if(typeof r.roastLevel!=='string'||!r.roastLevel.trim()||/未知|未提供|未記錄|^-$/u.test(r.roastLevel))issues.push('缺焙度');
    if(!(Number(r.chargeMassG)>0))issues.push('缺投豆量');
    if(!c.dev)issues.push('一爆或下豆時間有誤');
    if(c.valid<3||c.estimated)issues.push('ROR 不足或含估讀');
    return issues;
}
export function fleet(record,rows){
    return Object.entries(machines).map(([key,name])=>{
        const group=rows.filter(r=>machineKey(r.machine)===key&&groupId(r)===groupId(record)&&eligible(r));
        const median=values=>{
            const a=values.filter(Number.isFinite).sort((x,y)=>x-y),i=Math.floor(a.length/2);
            return a.length?((a[i]+a[a.length-1-i])/2).toFixed(1):'—';
        };
        return {name,count:group.length,dev:median(group.map(r=>curve(r).dev)),loss:median(group.map(loss))};
    });
}
export function pair(a,b){
    const data=compare(a,b,!!(curve(a).dev&&curve(b).dev));
    const reasons=[...new Set([...blockers(a),...blockers(b),...data.reasons])];
    if(a.roastLevel!==b.roastLevel)reasons.push('焙度不同');
    const previous=new Map(data.lines[1]);
    const deltas=data.lines[0].filter(([t,v])=>t>=-60&&t<=0&&v!=null&&previous.get(t)!=null)
        .map(([t,v])=>v-previous.get(t));
    return {data,reasons,windowN:deltas.length,delta:deltas.length>=3?deltas.reduce((a,b)=>a+b,0)/deltas.length:null};
}
export async function feedback(r,sessions,notes){
    const cup=await calibration(r,sessions),journal=await tastingReport(r,notes);
    const repeat=cup.count===2&&Object.values(cup.words).some(words=>words.length);
    const concern=journal.timeline.some(t=>t.note.concern!=='無明顯異常')||cup.excluded.includes('有逐杯異常，請查閱');
    const caution=concern||journal.unstable.length>0;
    const level=caution?0:repeat?3:journal.stats?2:cup.count?1:0;
    const description=caution?'異常或跨日波動，請先複測':[
        '缺少合格複測','單場杯測','跨日快記穩定','跨日杯測有重複描述'][level];
    return {level,caution,description};
}
export function advice(a,b,now,prior){
    const {data,reasons,delta,windowN}=pair(a,b);
    if(reasons.length)return ['僅供對照 ｜ '+reasons.join('、')];
    const weight=loss(a)!=null&&loss(b)!=null;
    const detail='本鍋減基準 ｜ 發展 '+data.devDelta+' 秒 · 失重 '+(weight?(loss(a)-loss(b)).toFixed(1)+' 個百分點':'資料不足')
        +' · 一爆前 60 秒至一爆 ROR '+(delta==null?'對齊點不足':delta.toFixed(1)+' °C/min（'+windowN+' 點）');
    const support=Math.min(now.level,prior.level);
    const confidence=support>=2&&weight&&delta!=null&&!data.left.missing&&!data.right.missing?'較充分':support?'有限':'不足';
    const result=[detail,'證據 '+confidence+' ｜ 本鍋 '+now.description+' · 基準 '+prior.description];
    if(!support)return [...result,'先固定研磨、用水和養豆日數，兩鍋分別盲測，再決定是否調整。'];
    if(delta==null||data.left.missing||data.right.missing)return [...result,'先補齊一爆附近的曲線與缺值，暫不建議改動風火。'];
    const last=(r,fc)=>(Array.isArray(r.timelineActions)?r.timelineActions:[]).filter(e=>e&&!e.estimated&&seconds(e.time)!=null&&seconds(e.time)<fc&&
        seconds(e.time)>=fc-90&&(e.burner||e.damper)).sort((x,y)=>seconds(y.time)-seconds(x.time))[0];
    const step=last(b,data.right.fc),current=last(a,data.left.fc);
    for(const [label,event] of [['本鍋',current],['基準',step]])if(event)result.push(label+'一爆前操作 '+event.time+' ｜ 火力 '+(event.burner||'未記')+' · 風門 '+(event.damper||'未記'));
    if(support<2)return [...result,'先完成異日複測，暫不調整風火。'];
    if(Math.abs(delta)>=1&&step?.burner&&current?.burner)result.push('若要靠近基準，固定投豆量與風門，只試一項：一爆前火力較本鍋小幅'+(delta>0?'下調':'上調')+'，再比對 ROR 與盲測。');
    else if(step?.damper&&current?.damper&&step.damper!==current.damper&&step.burner&&step.burner===current.burner)
        result.push('兩鍋記錄的火力相同。先確認風門刻度與操作時點可比，固定火力，只試讓風門靠近基準設定，再盲測。');
    else if(Math.abs(data.devDelta)>=5)result.push('固定投豆量與風火，只試'+(data.devDelta>0?'縮短':'延長')+'一爆後發展時間，向基準 '+data.right.dev+' 秒靠近，再盲測。');
    else result.push('先按原設定複烘，記下風門與火力調整時點，再以同條件盲測。');
    return result;
}
async function digest(value){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function pinKey(r){
    return 'coffee:preferred:'+await digest([machineKey(r.machine),groupId(r),r.greenLotId,r.roastLevel]);
}
export const pinValue=r=>digest([r.id,r.roastDate,r.chargeMassG,r.dropMassG,r.fcTime,r.dropTime,r.rorDatapoints,r.timelineActions,r.lossRatio,r.chargeTemp]);
