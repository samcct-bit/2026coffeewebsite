import {machines,machineKey} from './machines.js';
import {batchLabel,numberOf} from './day_plan.js';
import {category,codeOf,lotData,planChanges,peers,related,inventory} from './green_lots.js';
import {compare} from './roast_comparison.js';

const names={greenLotId:'Lot',machine:'設備',roastTime:'入豆',batchNumber:'鍋次',restDays:'養豆天數'};
function el(tag,text,cls){
    const n=document.createElement(tag);
    if(text!=null)n.textContent=text;
    if(cls)n.className=cls;
    return n;
}
const button=(text,fn)=>{
    const b=el('button',text,'border border-white/25 text-brass-gold rounded-lg px-3 py-2');
    b.type='button';b.onclick=fn;return b;
};
const card='border border-white/15 rounded-xl p-3 my-3 min-w-0';
const control='bg-black/70 text-white rounded-lg border border-white/20 px-2 py-2 min-w-0 w-full';
export function lotCenter(root,store,reload,showPair){
    const host=root.querySelector('div');
    let records=null,epoch=0;
    root.open=location.hash==='#lots';
    root.ontoggle=()=>{if(root.open&&records&&!host.childElementCount)render();};
    window.addEventListener('hashchange',()=>{if(location.hash==='#lots'){root.open=true;root.scrollIntoView();}});
    return rows=>{
        epoch++;records=rows;host.replaceChildren();root.hidden=!rows;
        if(rows&&root.open)render();
    };
    async function render(){
        const token=++epoch,rows=records;
        host.replaceChildren();
        host.style.overflowWrap='anywhere';
        const status=el('p','讀取私人 Lot 清單…','my-3 text-sm text-brass-gold');
        status.setAttribute('role','status');host.append(status);
        let lots;
        try{lots=await store.lots.list();}
        catch{
            if(token===epoch){status.textContent='讀取失敗，請確認登入與連線。';host.append(button('重新讀取',render));}
            return;
        }
        if(token!==epoch)return;
        const pending=rows.filter(r=>category(r)==='待歸類').length;
        status.textContent=lots.filter(l=>!l.archived).length+' 個使用中 Lot · '+rows.filter(r=>!codeOf(r.greenLotId)).length+' 鍋缺 Lot · '+pending+' 鍋設備待歸類';
        function input(box,label,type='text',options=[]){
            const wrap=el('label',label,'block min-w-0 text-sm');
            const f=el(type==='select'?'select':'input',null,control);
            if(type==='select')for(const [value,name] of options)f.add(new Option(name,value));
            else f.type=type;
            f.setAttribute('aria-label',label);wrap.append(f);box.append(wrap);return f;
        }
        const registry=el('details',null,card);
        registry.append(el('summary','Lot 建檔、編輯與封存（僅管理員）','cursor-pointer text-brass-gold'));
        const form=el('form',null,'grid gap-3 sm:grid-cols-2 lg:grid-cols-3 my-3');
        const choose=input(form,'管理 Lot','select',[['','新增 Lot'],...lots.map((l,i)=>[String(i),(l.archived?'已封存 · ':'')+l.code+' · '+l.bean])]);
        const inputs={};
        for(const [k,name,max] of [['code','生豆批號',100],['bean','生豆名稱',240],['supplier','供應商',100],['received','到貨日',10],['note','私人備註',500]]){
            inputs[k]=input(form,name,k==='received'?'date':'text');
            inputs[k].maxLength=max;
        }
        const archived=input(form,'Lot 狀態','select',[['active','使用中'],['closed','已封存']]);
        const submit=button('儲存 Lot');submit.type='submit';form.append(submit);
        const feedback=el('p');feedback.setAttribute('role','status');
        registry.append(form,feedback,el('p','批號建立後固定。封存會保留歷史關聯，快速記錄不再建議此批號。','text-sm text-gray-300'));
        host.append(registry);
        const selectedLot=()=>choose.value===''?null:lots[Number(choose.value)];
        choose.onchange=()=>{
            const lot=selectedLot();
            for(const [k,f] of Object.entries(inputs))f.value=lot?.[k]||'';
            inputs.code.readOnly=!!lot;archived.value=lot?.archived?'closed':'active';
            feedback.textContent=lot?'已關聯 '+rows.filter(r=>codeOf(r.greenLotId)===codeOf(lot.code)).length+' 鍋':'';
        };
        form.onsubmit=async e=>{
            e.preventDefault();
            if(host.dataset.saving)return;
            try{
                const input=Object.fromEntries(Object.entries(inputs).map(([k,f])=>[k,f.value]));
                const data=lotData({...input,archived:archived.value==='closed'});
                submit.disabled=true;host.dataset.saving='yes';
                await store.lots.save(data,selectedLot()?.version||0);
                if(token===epoch){await render();host.querySelector('details')?.setAttribute('open','');}
            }catch(e){feedback.textContent=e.message;}
            finally{submit.disabled=false;delete host.dataset.saving;}
        };
        const tools=el('div',null,'grid gap-2 md:grid-cols-3 my-3');
        const search=input(tools,'搜尋豆名、批號、設備或日期');
        const lotValues=new Map();
        for(const l of lots)lotValues.set(codeOf(l.code),l.code+' · '+l.bean+(l.archived?'（封存）':''));
        for(const r of rows)if(codeOf(r.greenLotId)&&!lotValues.has(codeOf(r.greenLotId)))lotValues.set(codeOf(r.greenLotId),r.greenLotId+'（未建檔）');
        const filter=input(tools,'依 Lot 篩選','select',[['','全部 Lot'],['missing','未填批號'],...Array.from(lotValues,([v,t])=>['lot:'+v,t])]);
        const raw=[...new Set(rows.filter(r=>category(r)==='待歸類').map(r=>r.machine||''))];
        const equipment=input(tools,'依設備篩選','select',[['','全部設備'],['pending','全部待歸類'],...Object.entries(machines),
            ...raw.map(m=>['raw:'+m,'待歸類 · '+(m||'未提供')])]);
        const count=el('p'),list=el('div',null,'max-h-96 overflow-auto');
        const audit=inventory(rows,lots);
        const tags=[...new Set(audit.flatMap(a=>a.issues))];
        const issue=input(tools,'依資料缺口篩選','select',[['','全部紀錄'],...tags.map(t=>[t,t+' · '+audit.filter(a=>a.issues.includes(t)).length+' 鍋'])]);
        const summary=el('div',null,card);summary.id='history-audit';
        summary.append(el('h3','歷史資料盤點 · '+rows.length+' 鍋','font-bold text-brass-gold'),
            el('p','符合個人基準資料條件 '+audit.filter(a=>a.ready).length+' 鍋。杯測與跨鍋可比性另行核對。'),
            el('p','依缺口篩選後再勾選。Lot 僅按豆名及到貨日提出候選，請對照進貨單或袋標。設備別名可在下方批次統一。','text-sm text-gray-300'));
        host.append(summary);
        const compareBox=el('div');compareBox.id='lot-comparison';
        host.append(tools,count,list,compareBox);
        const edit=el('div',null,card);
        edit.append(el('h3','批次補登 · 只修改勾選的私人工作紀錄','font-bold'));
        edit.append(el('p','各鍋可分別輸入入豆時間、鍋次。空白保留原值。變更設備或批號後，既有杯測須重新核對。','text-sm text-gray-300'));
        const fields=el('div',null,'grid gap-3 md:grid-cols-3 my-3');edit.append(fields);
        const lot=input(fields,'指定 Lot','select',[['','維持批號'],['clear','解除關聯'],...lots.flatMap((l,i)=>l.archived?[]:[[String(i),l.code+' · '+l.bean]])]);
        const machine=input(fields,'指定設備','select',[['','維持設備'],['normalize','只統一可辨識的別名'],...Object.entries(machines)]);
        const rest=input(fields,'養豆天數（0～90）','number');rest.min=0;rest.max=90;
        const allow=el('input');allow.type='checkbox';
        const consent=el('label',null,'block my-2 text-sm');consent.append(allow,' 已核對不同名稱確實屬同一 Lot');
        const preview=el('div');preview.setAttribute('aria-live','polite');
        const report=el('div');report.setAttribute('role','status');
        const entries=[];
        let suggested=false;
        function resetCandidate(){
            if(!suggested)return;
            suggested=false;lot.value='';preview.replaceChildren();
            count.textContent='勾選已變更，請重新帶入候選 Lot。';
        }
        lot.onchange=()=>{suggested=false;};
        function show(r){
            compareBox.replaceChildren(el('h3','比較基準 · '+r.beanName+' · '+batchLabel(r),'mt-4 text-brass-gold'));
            const matches=peers(r,rows);
            if(!matches.length)compareBox.append(el('p','無同款或同 Lot 的其他紀錄。'));
            const box=el('div',null,'max-h-72 overflow-auto');compareBox.append(box);
            for(const b of matches){
                const c=compare(r,b),line=el('div',null,card);
                line.append(el('strong',[related(r,b),b.beanName,batchLabel(b),b.machine].join(' · ')),
                    el('p','基準減此鍋 ｜ 發展 '+(c.devDelta??'—')+' 秒 · ROR 平均差 '+(c.mean??'—')+' °C/min · '+c.n+' 組同時點'));
                if(c.reasons.length)line.append(el('p','僅供對照 · '+c.reasons.join('、'),'text-sm text-amber-300'));
                if(c.left.valid>=2&&c.right.valid>=2)line.append(button('疊圖比較',()=>showPair(r.id,b.id)));
                box.append(line);
            }
            compareBox.scrollIntoView({block:'nearest'});
        }
        function draw(){
            resetCandidate();
            entries.length=0;list.replaceChildren();preview.replaceChildren();compareBox.replaceChildren();
            for(const {row:r,issues,options,same} of audit){
                if(issue.value&&!issues.includes(issue.value))continue;
                if(filter.value==='missing'&&codeOf(r.greenLotId)||filter.value.startsWith('lot:')&&filter.value.slice(4)!==codeOf(r.greenLotId))continue;
                const m=equipment.value;
                if(m&&(m==='pending'?category(r)!=='待歸類':m.startsWith('raw:')?m.slice(4)!==(r.machine||''):machineKey(r.machine)!==m))continue;
                if(!codeOf([r.beanName,r.roastDate,r.machine,r.greenLotId,r.id,r.originalMachine].join(' ')).includes(codeOf(search.value)))continue;
                const item=el('div',null,'border-t border-white/15 py-3');
                const cb=el('input');cb.type='checkbox';cb.disabled=!!r.inboxPending;
                const label=el('label',null,'block font-bold');label.append(cb,' '+r.beanName+' · '+batchLabel(r)+' · '+r.id.slice(-8));
                item.append(label,el('p',[(r.greenLotId||'缺 Lot'),r.machine||'未提供',category(r)===r.machine?'':'→ '+category(r),
                    r.originalMachine?'原設備 '+r.originalMachine:'',r.inboxPending?'收件匣待核對':''].filter(Boolean).join(' · '),'text-sm text-gray-300'));
                const actions=el('div',null,'grid grid-cols-2 md:grid-cols-4 gap-2 items-end mt-1');
                if(issues.length)item.append(el('p',issues.join(' · '),'text-xs text-amber-200'));
                if(!codeOf(r.greenLotId)&&same)item.append(el('p','另有 '+same+' 鍋同款，可按「比較同款」核對。','text-xs'));
                if(options.length)item.append(el('p','候選 Lot ｜ '+options.map(l=>l.code+' '+(l.received||'到貨日未填')).join('、'),'text-sm'));
                const time=input(actions,'補登入豆時間','time'),batch=input(actions,'補登鍋次','number');
                batch.min=1;batch.max=9999;batch.placeholder=String(numberOf(r)||'');
                time.disabled=batch.disabled=cb.disabled;
                time.oninput=batch.oninput=()=>{cb.checked=true;};
                const link=el('a','開啟紀錄','underline py-2 text-center');
                link.href='./roast_db.html?id='+encodeURIComponent(r.id);
                actions.append(button('比較同款',()=>show(r)),link);
                item.append(actions);list.append(item);entries.push({row:r,cb,time,batch,options});
            }
            count.textContent='符合 '+entries.length+' 鍋 · 切換篩選會清除勾選和未儲存的逐鍋輸入';
        }
        search.oninput=filter.onchange=equipment.onchange=issue.onchange=draw;
        list.oninput=edit.oninput=()=>preview.replaceChildren();
        list.onchange=resetCandidate;
        const selectAll=button('勾選篩選結果',()=>{
            resetCandidate();
            if(entries.length>30){count.textContent='請縮小範圍至 30 鍋內';return;}
            const all=entries.every(e=>e.cb.checked||e.cb.disabled);
            for(const e of entries)e.cb.checked=!all&&!e.cb.disabled;
            preview.replaceChildren();
        });
        const suggest=button('帶入勾選鍋的候選 Lot',()=>{
            preview.replaceChildren();report.replaceChildren();
            const picked=entries.filter(e=>e.cb.checked);
            const target=picked[0]?.options[0];
            lot.value='';allow.checked=false;
            if(!target||picked.some(e=>e.options.length!==1||e.options[0]!==target)){
                count.textContent='請只勾選有相同單一候選的鍋次，無法判斷時請手動指定。';return;
            }
            lot.value=String(lots.indexOf(target));suggested=true;
            count.textContent='已帶入 '+target.code+'，請核對下方「指定 Lot」與預覽變更，尚未儲存。';
        });
        count.after(selectAll,suggest);
        const prepare=button('預覽變更',()=>{
            preview.replaceChildren();report.replaceChildren();
            try{
                const changes=planChanges(rows,entries.filter(e=>e.cb.checked).map(e=>({row:e.row,time:e.time.value,batch:e.batch.value})),
                    {machine:machines[machine.value]?machine.value:'',normalize:machine.value==='normalize',rest:rest.value,
                     lot:lots[lot.value],clearLot:lot.value==='clear',allowOther:allow.checked});
                for(const {row,patch} of changes)preview.append(el('p',row.beanName+' · '+batchLabel(row)+' · '+row.id.slice(-8)+' ｜ '+
                    Object.entries(patch).map(([k,v])=>names[k]+' '+(row[k]??'—')+' → '+(v===''?'解除':v)).join('、'),'my-2'));
                preview.append(button('確認儲存 '+changes.length+' 鍋草稿',async()=>{
                    if(host.dataset.saving||token!==epoch)return;
                    host.dataset.saving='yes';host.inert=true;
                    let saved=0;
                    try{
                        for(const {row,patch,lotVersion} of changes){
                            if(token!==epoch)return;
                            report.textContent='儲存中 '+(saved+1)+' / '+changes.length;
                            await store.save(row.id,null,row._workspace,'manual',{patch,lotVersion});
                            saved++;
                        }
                        if(token===epoch){await reload();alert('已儲存 '+saved+' 鍋私人草稿，公開資料保持原狀。');}
                    }catch(e){
                        preview.replaceChildren();
                        report.textContent='已確認 '+saved+' 鍋，其餘已停止。'+e.message+' 請重新載入核對。';
                        report.append(button('重新載入',()=>reload()));
                    }finally{host.inert=false;delete host.dataset.saving;}
                }));
            }catch(e){report.textContent=e.message;}
        });
        edit.append(consent,prepare,preview,report);host.append(edit);draw();
    }
}
