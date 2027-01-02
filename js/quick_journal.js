import {scales,descriptors,concerns,validate,differences,nextStep,tastingReport,roastAge} from './tasting_model.js';
import {tastingTimeline} from './tasting_timeline.js';
import {taipeiDate,roastFingerprint} from './cupping_model.js';
const node=(tag,text='')=>Object.assign(document.createElement(tag),{textContent:text});
export function quickJournal(root,store){
    let dirty=false,epoch=0;
    const seen=new Set();
    let markSeen=()=>{};
    const switchTo=batch=>{
        const version=++epoch;
        dirty=false;root.replaceChildren();root.hidden=!batch;markSeen=()=>{};
        if(!batch)return;
        const heading=node('summary','單杯快記 · 先品飲，再看預測');
        const intro=node('p','單人一杯，不需焙色儀。強度 1 最弱，5 最強，與品質分數無關。快記不會完成正式杯測或更改豆單。');
        intro.className='hint';
        const form=node('form'),fields={},history=node('div'),message=node('p');
        message.setAttribute('role','status');
        function field(k,name,type='text'){
            const label=node('label',name);
            const input=node('input');input.type=type;input.name=k;
            if(type==='text'){input.maxLength=100;input.placeholder='用頓號分隔，未辨識可直接註明';}
            fields[k]=input;label.append(input);form.append(label);return input;
        }
        const date=field('date','品飲日期','date');date.value=date.max=taipeiDate();date.min=batch.roastDate;
        const age=node('small');
        function updateAge(){
            const days=roastAge(batch.roastDate,date.value);
            age.textContent=days===null?'請確認品飲日期':'烘焙後第 '+days+' 天 · 烘焙當天為第 0 天';
        }
        form.append(age);date.oninput=updateAge;updateAge();
        const group=node('div');group.className='rounds';
        for(const [k,title] of Object.entries(scales)){
            const label=node('label',title+'強度'),select=node('select');
            select.name=k;select.add(new Option('選擇強度',''));
            for(let i=1;i<=5;i++)select.add(new Option(String(i),String(i)));
            fields[k]=select;label.append(select);group.append(label);
        }
        form.append(group);
        for(const [k,label] of Object.entries(descriptors))field(k,label);
        const concern=node('select'),label=node('label','異常感受');
        concern.name='concern';concern.add(new Option('請選擇',''));
        for(const c of concerns)concern.add(new Option(c,c));
        label.append(concern);form.append(label);
        field('blind',' 本場品飲前未查看風味或 AI 提示　','checkbox');
        const submit=node('button','儲存快記並對照');submit.type='submit';form.append(submit);
        const reveal=node('button','查看養豆趨勢與既有快記（會揭露提示）');reveal.type='button';
        const actions=node('div');actions.className='actions';actions.append(reveal);
        root.append(heading,intro,form,message,actions,history);
        let exposed=false,requestId=crypto.randomUUID();
        function display(row,current){
            const box=node('article');box.className='notice';box.style.marginTop='12px';box.style.overflowWrap='anywhere';
            const n=row.note,d=differences(row);
            box.append(node('h3',n.date+' · '+(n.blind?'未先看提示':'曾看提示或未確認')+(current?'':' · 烘焙資料已變更')),
                node('p','酸 '+n.acid+'　甜 '+n.sweet+'　苦 '+n.bitter+' · '+n.concern),
                node('p','風味 '+n.flavor+' ｜ 口感 '+n.mouthfeel+' ｜ 餘韻 '+n.aftertaste),
                node('p',(row.reference.source==='ai'?'當時 AI 草稿':'當時原描述（來源未確認）')+' ｜ '+(row.reference.words||'未提供')));
            if(row.reference.words)box.append(node('p','相同用詞 ｜ '+(d.shared.join('、')||'無')),
                node('p','本次未記下 ｜ '+(d.missing.join('、')||'無')),node('p','新增觀察 ｜ '+(d.added.join('、')||'無')),
                node('small','僅逐詞比對，近義詞可能不同，不代表準確率。'));
            if(current)box.append(node('p',nextStep(n)));
            history.append(box);
        }
        function expose(){
            seen.add(batch.id);exposed=true;fields.blind.checked=false;
            fields.blind.parentElement.style.display='none';
            intro.textContent='本頁已顯示同批提示，後續快記不列為盲測。強度 1 最弱、5 最強。';
        }
        markSeen=expose;
        if(seen.has(batch.id))expose();
        form.oninput=()=>{dirty=true;history.replaceChildren();if(exposed)fields.blind.checked=false;};
        async function run(fn){
            root.inert=true;message.textContent='處理中…';
            try{await fn();}catch(e){message.textContent=e.message;}
            finally{root.inert=false;}
        }
        reveal.onclick=()=>run(async()=>{
            const records=await store.listQuick(batch.id),signature=await roastFingerprint(batch);
            const report=await tastingReport(batch,records);
            if(version!==epoch)return;
            history.replaceChildren();if(records.length)expose();
            if(records.length)history.append(tastingTimeline(report));
            for(const r of records)display(r,r.signature===signature);
            message.textContent=records.length?'已顯示提示。本次頁面後續快記不列為盲測。':'尚無快記。';
        });
        form.onsubmit=e=>{
            e.preventDefault();
            run(async()=>{
                const note={date:date.value,concern:concern.value,blind:fields.blind.checked&&!exposed};
                for(const k of Object.keys(scales))note[k]=Number(fields[k].value);
                for(const k of Object.keys(descriptors))note[k]=fields[k].value.trim();
                validate(note,batch.roastDate);
                if(!confirm('確認鎖定本次單杯快記？儲存後不可覆寫，可另記新的一杯。')){message.textContent='已取消，保留輸入。';return;}
                const saved=await store.saveQuick(batch,note,requestId);
                if(version!==epoch)return;
                requestId=crypto.randomUUID();
                dirty=false;form.reset();date.value=taipeiDate();updateAge();expose();
                message.textContent='快記已鎖定。這是單杯觀察，建議異日複測。';
                history.replaceChildren();display(saved,true);
                try{
                    const report=await tastingReport(batch,await store.listQuick(batch.id));
                    if(version===epoch)history.prepend(tastingTimeline(report));
                }catch{
                    if(version===epoch)message.textContent='快記已鎖定。趨勢讀取失敗，請稍後點選查看養豆趨勢，無需重存。';
                }
            });
        };
    };
    return {switchTo,dirty:()=>dirty,markSeen:()=>markSeen()};
}
