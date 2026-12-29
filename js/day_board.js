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
    let stop,watched,remote;
    function subscribe(){
        if(!watchDay||watched===day)return;
        stop?.();watched=day;remote=null;
        stop=watchDay(day,(max,live,slots)=>{
            if(root.hidden)return;
            remote=live?{max,slots}:null;
            draw();
        });
    }
    let rows=[],day=taipeiDay(),today=day,tab=location.hash==='#due'?'due':location.hash==='#rest'?'rest':'day',version=0;
    const checks=new Map();
    function draw(){
        subscribe();
        const items=rows.map(r=>{
            const status=checks.get(r.id);
            const plan=schedule(r,today,status==='已鎖定'||['single','repeated'].includes(r.sensoryProfile?.status));
            return {r,...plan,status};
        });
        const daily=items.filter(i=>i.r.roastDate===day);
        const selected=tab==='day'?daily:items.filter(i=>i.state===tab);
        if(tab==='rest'||tab==='due')selected.sort((a,b)=>a.left-b.left);
        root.replaceChildren();
        const header=node('div','','flex flex-wrap items-center gap-2');
        const date=node('input','','min-h-11 bg-black/50 rounded-lg px-2 text-white');
        date.type='date';date.value=day;date.setAttribute('aria-label','管理烘焙日期');
        function pick(d){day=d||today;tab='day';draw();}
        date.onchange=()=>pick(date.value);
        const now=node('button','今天',control);
        now.onclick=()=>pick(taipeiDay());
        const max=remote?.max??daily.reduce((n,i)=>Math.max(n,numberOf(i.r)),0);
        const quick=node('a','＋ 快速記一鍋',control+' bg-brass-gold text-black font-bold');
        quick.href='./roast_live.html?day='+day+'&batch='+(max+1)+'#quick';
        header.append(node('h2','烘焙日程','font-serif text-xl mr-auto'),date,now,quick);
        if(remote){
            const numbered=daily.filter(i=>numberOf(i.r));
            if(numbered.length!==Object.keys(remote.slots).length||
                numbered.some(i=>remote.slots['r_'+i.r.id]!==numberOf(i.r))){
                const update=node('button','雲端鍋次已變動，重新載入',control+' text-amber-200');
                update.onclick=()=>reload();
                header.append(update);
            }
        }
        const tabs=node('div','','flex flex-wrap gap-2 my-3');
        for(const [key,title] of Object.entries({day:'當日鍋次',rest:'養豆中',due:'待杯測',done:'已杯測',off:'未排程'})){
            const total=key==='day'?daily.length:items.filter(i=>i.state===key).length;
            const button=node('button',title+' '+total,control+(key===tab?' bg-white/10 text-brass-gold':''));
            button.setAttribute('aria-pressed',String(tab===key));
            button.onclick=()=>{tab=key;draw();};
            tabs.append(button);
        }
        const list=node('div','','max-h-72 overflow-y-auto');
        list.id='day-list';
        if(!selected.length)list.append(node('p',tab==='day'?'這天尚無同步紀錄。':'目前沒有符合的批次。','py-3 text-sm'));
        const counts=new Map();
        for(const {r} of daily)counts.set(numberOf(r),(counts.get(numberOf(r))||0)+1);
        for(const {r,label,status} of selected){
            const line=node('div','','flex flex-wrap items-center gap-2 border-t border-white/10 py-2');
            const title=node('button',r.beanName,'flex-1 text-left min-h-11 break-all font-bold');
            title.style.minWidth='min(100%, 13rem)';
            title.onclick=()=>view(r.id);
            const duplicate=tab==='day'&&numberOf(r)&&counts.get(numberOf(r))>1;
            title.append(node('span',[batchLabel(r),duplicate?'鍋次重複':'',label,status].filter(Boolean).join(' ｜ '),'block text-xs text-gray-300 font-normal mt-1'));
            const modify=node('button','調整',control);modify.onclick=()=>edit(r.id);
            const cup=node('a','杯測',control+' text-brass-gold');
            cup.href='./cupping.html?id='+encodeURIComponent(r.id);
            line.append(title,modify,cup);
            list.append(line);
        }
        root.append(header,tabs,node('p','當日依入豆時間由晚到早，未填時間排在後面。其餘分頁涵蓋所有日期，依台灣日期提醒。調整養豆天數即可排程，留空取消。','text-xs text-gray-400 mb-2'),list);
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
    setInterval(rollover,60000);
    window.addEventListener('pageshow',event=>{if(event.persisted&&rows.length){rollover();check();}});
    return data=>{
        version++;checks.clear();rows=data||[];
        root.hidden=!data;
        root.replaceChildren();
        if(data){rollover();check();}
        else{stop?.();watched=null;remote=null;tab=location.hash==='#due'?'due':location.hash==='#rest'?'rest':'day';day=today=taipeiDay();}
    };
}
