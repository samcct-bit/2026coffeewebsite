import {validDate} from './cupping_model.js';
import {machineKey} from './machines.js';

export function numberOf(r) {
    const n=Number(r.batchNumber ?? r.importSource?.row?.batch_sequence ?? r.batchSequence ?? r.sourceImport?.batchSequence);
    return Number.isInteger(n)&&n>0&&n<=9999?n:0;
}
const clock=r=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(r.roastTime)?r.roastTime:'';
export const batchLabel=r=>[r.roastDate,clock(r),numberOf(r)?'第 '+numberOf(r)+' 鍋':''].filter(Boolean).join(' · ');
export function newest(a,b) {
    return String(b.roastDate||'').localeCompare(String(a.roastDate||'')) ||
        clock(b).localeCompare(clock(a)) || numberOf(b)-numberOf(a) || String(b.id).localeCompare(String(a.id));
}
export function earlierSameDay(a,b) {
    if(!validDate(a.roastDate)||a.roastDate!==b.roastDate)return false;
    const time=clock(a)&&clock(b)?clock(a).localeCompare(clock(b)):0;
    const sequence=machineKey(a.machine)===machineKey(b.machine)&&numberOf(a)&&numberOf(b)?numberOf(a)-numberOf(b):0;
    return time<=0 && sequence<=0 && (time<0||sequence<0);
}
export function schedule(r,today,completed=false) {
    const days=r.restDays;
    if(completed)return {state:'done',label:'已杯測'};
    if(!validDate(r.roastDate)||!Number.isInteger(days)||days<0||days>90)return {state:'off',label:'未排程'};
    const due=Date.parse(r.roastDate)+days*86400000;
    const left=(due-Date.parse(today))/86400000;
    const date=new Date(due).toISOString().slice(0,10);
    return {date,left,state:left>0?'rest':'due',label:date+' · '+(left>0?'還有 '+left+' 天':left===0?'今日杯測':'已到期 '+(-left)+' 天')};
}
export function planFields(host,r={},fresh=false){
    host.innerHTML=`<label>入豆時間（台灣）<input name="roastTime" type="time"></label>
        <label>當日鍋次<input name="batchNumber" type="number" inputmode="numeric" min="1" max="9999" placeholder="選填"></label>
        <label>養豆天數<input name="restDays" type="number" inputmode="numeric" min="0" max="90" placeholder="留空不提醒"></label>`;
    for(const input of host.querySelectorAll('input')){
        input.className='block w-full min-w-0 rounded-lg border border-gray-400 bg-white text-gray-900 p-2 text-base';
        input.value=({roastTime:clock(r),batchNumber:numberOf(r)||'',restDays:fresh?7:r.restDays})[input.name]??'';
    }
}
export function readPlan(host){
    const value=name=>host.querySelector('[name='+name+']').value;
    const plan={roastTime:value('roastTime'),batchNumber:value('batchNumber')||'',restDays:value('restDays')};
    if(plan.batchNumber)plan.batchNumber=Number(plan.batchNumber);
    if(plan.restDays!=='')plan.restDays=Number(plan.restDays);
    if(plan.roastTime!==clock(plan)||plan.batchNumber&&!numberOf(plan)||plan.restDays!==''&&
        (!Number.isInteger(plan.restDays)||plan.restDays<0||plan.restDays>90))throw Error('請核對入豆時間、鍋次與養豆天數（0～90）');
    return plan;
}
