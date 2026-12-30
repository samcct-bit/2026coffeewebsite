import {machineOptions,machineKey,slotKey,maxFor} from './machines.js';
import {taipeiDay} from './roast_grid.js';
import {batchLabel,numberOf,schedule} from './day_plan.js';
import {roastFingerprint} from './cupping_model.js';

const node=(tag,text,classes='')=>{
    const el=document.createElement(tag);
    el.textContent=text;
    el.className=classes;
    return el;
};
const control='inline-flex items-center justify-center min-h-11 border border-white/20 px-3 rounded-xl text-sm';
export function dayBoard(root,view,edit,listSessions,reconcile,watchDay,reload){
    let stop,watched,remote,filter='';
    const currentTab=()=>['photo','due','rest'].includes(location.hash.slice(1))?location.hash.slice(1):'day';
    function subscribe(){
        if(!watchDay||watched===day)return;
        stop?.();watched=day;remote=null;
        stop=watchDay(day,(max,live,slots)=>{
            if(root.hidden)return;
            remote=live?{max,slots}:null;
            draw();
        });
    }
    let rows=[],day=taipeiDay(),today=day,tab=currentTab(),version=0;
    const checks=new Map();
    function draw(){
        subscribe();
        const items=rows.filter(r=>!filter||machineKey(r.machine)===machineKey(filter)).map(r=>{
            const status=checks.get(r.id);
            const plan=schedule(r,today,status==='已鎖定'||['single','repeated'].includes(r.sensoryProfile?.status));
            return {r,...plan,status};
        });
        const daily=items.filter(i=>i.r.roastDate===day);
        const photos=items.filter(i=>i.r.rorPhotoEvidence&&i.r._workspace?.hasDraft);
        const selected=tab==='day'?daily:tab==='photo'?photos:items.filter(i=>i.state===tab);
        if(tab==='rest'||tab==='due')selected.sort((a,b)=>a.left-b.left);
        root.replaceChildren();
        const header=node('div','','flex flex-wrap items-center gap-2');
        const date=node('input','','min-h-11 bg-black/50 rounded-lg px-2 text-white');
        date.type='date';date.value=day;date.setAttribute('aria-label','管理烘焙日期');
        function pick(d){day=d||today;tab='day';draw();}
        date.onchange=()=>pick(date.value);
        const now=node('button','今天',control);
        now.onclick=()=>pick(taipeiDay());
        const machine=node('select','','min-h-11 max-w-full bg-black rounded-xl px-2 text-sm');
        machine.setAttribute('aria-label','篩選烘豆機');
        machineOptions(machine,true);
        const seen=new Set([...machine.options].map(o=>machineKey(o.value)));
        for(const r of rows)if(r.machine&&!seen.has(machineKey(r.machine))){
            machine.add(new Option('歷史・'+r.machine,r.machine));seen.add(machineKey(r.machine));
        }
        machine.value=filter;
        machine.onchange=()=>{filter=machine.value;draw();};
        const max=filter&&remote?maxFor(remote.slots,filter):daily.reduce((n,i)=>Math.max(n,numberOf(i.r)),0);
        const quick=node('a','＋ 快速記一鍋',control+' bg-brass-gold text-black font-bold');
        quick.href='./roast_live.html?day='+day+(filter?'&machine='+encodeURIComponent(filter):'')+'&batch='+(max+1)+'#quick';
        header.append(node('h2','烘焙日程','font-serif text-xl mr-auto'),machine,date,now,quick);
        if(remote){
            const numbered=rows.filter(r=>r.roastDate===day&&numberOf(r));
            if(numbered.length!==Object.keys(remote.slots).length||
                numbered.some(r=>remote.slots[slotKey(r.machine,r.id)]!==numberOf(r))){
                const update=node('button','雲端鍋次已變動，重新載入',control+' text-amber-200');
                update.onclick=()=>reload();
                header.append(update);
            }
        }
        const tabs=node('div','','flex flex-wrap gap-2 my-3');
        for(const [key,title] of Object.entries({day:'當日鍋次',photo:'照片草稿',rest:'養豆中',due:'待杯測',done:'已杯測',off:'未排程'})){
            const total=key==='day'?daily.length:key==='photo'?photos.length:items.filter(i=>i.state===key).length;
            const button=node('button',title+' '+total,control+(key===tab?' bg-white/10 text-brass-gold':''));
            button.setAttribute('aria-pressed',String(tab===key));
            button.onclick=()=>{tab=key;draw();};
            tabs.append(button);
        }
        const list=node('div','','max-h-72 overflow-y-auto');
        list.id='day-list';
        if(!selected.length)list.append(node('p',tab==='day'?'這天尚無同步紀錄。':'目前沒有符合的批次。','py-3 text-sm'));
        const counts=new Map();
        const bucket=r=>machineKey(r.machine)+'/'+numberOf(r);
        for(const {r} of daily)counts.set(bucket(r),(counts.get(bucket(r))||0)+1);
        for(const {r,label,status} of selected){
            const line=node('div','','flex flex-wrap items-center gap-2 border-t border-white/10 py-2');
            const title=node('button',r.beanName,'flex-1 text-left min-h-11 break-all font-bold');
            title.style.minWidth='min(100%, 13rem)';
            title.onclick=()=>view(r.id);
            const duplicate=tab==='day'&&numberOf(r)&&counts.get(bucket(r))>1;
            title.append(node('span',[r.machine,batchLabel(r),tab==='photo'?'批次末碼 '+r.id.slice(-6):'',duplicate?'鍋次重複':'',label,status].filter(Boolean).join(' ｜ '),'block text-xs text-gray-300 font-normal mt-1'));
            if(r.rorPhotoEvidence)title.append(node('span',r._workspace?.hasDraft?
                (r.rorDatapoints?.length?'雲端草稿 · 已有曲線':'雲端草稿 · 待核對照片'):'已發布','block text-sm text-brass-gold'));
            const modify=node('button','調整',control);modify.onclick=()=>edit(r.id);
            const cup=node('a','杯測',control+' text-brass-gold');
            cup.href='./cupping.html?id='+encodeURIComponent(r.id);
            line.append(title,modify,cup);
            list.append(line);
        }
        root.append(header,tabs,node('p','每台烘豆機獨立編號。當日依入豆時間由晚到早，未填時間排在後面。其餘分頁涵蓋所有日期，依台灣日期提醒。調整養豆天數即可排程，留空取消。','text-xs text-gray-400 mb-2'),list);
    }
    async function check(){
        const token=++version;
        const pending=rows.filter(r=>schedule(r,today).state!=='off'&&!['single','repeated'].includes(r.sensoryProfile?.status));
        for(const r of pending)checks.set(r.id,'核對中');
        draw();
        async function worker(){
            while(token===version&&pending.length){
                const r=pending.shift();
                let status='';
                try{
                    const sessions=await listSessions(r.id);
                    if(sessions.length){
                        const signature=await roastFingerprint(r);
                        const matching=sessions.filter(s=>s.batchId===r.id&&s.roastFingerprint===signature);
                        status=matching.some(s=>s.status==='locked')?'已鎖定':matching.length?'杯測草稿':'烘焙資料已變更';
                    }
                    if(token===version&&reconcile){
                        try{await reconcile(r,status==='已鎖定');}
                        catch{status+=' 提醒同步失敗，請重新整理';}
                    }
                }catch{status='杯測狀態未確認';}
                if(token===version)checks.set(r.id,status);
            }
        }
        if(pending.length){
            await Promise.all([worker(),worker(),worker()]);
            if(token===version)draw();
        }
    }
    function rollover(){
        const next=taipeiDay();
        if(today!==next&&rows.length){
            if(day===today)day=next;
            today=next;draw();
        }
    }
    window.addEventListener('hashchange',()=>{if(!root.hidden){tab=currentTab();filter='';draw();}});
    setInterval(rollover,60000);
    window.addEventListener('pageshow',event=>{if(event.persisted&&rows.length){rollover();check();}});
    return data=>{
        version++;checks.clear();rows=data||[];
        root.hidden=!data;
        root.replaceChildren();
        if(data){rollover();check();}
        else{filter='';stop?.();watched=null;remote=null;tab=currentTab();day=today=taipeiDay();}
    };
}
