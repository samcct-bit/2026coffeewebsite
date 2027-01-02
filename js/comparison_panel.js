import {tastingReport} from './tasting_model.js';
import {decisionPanel} from './decision_panel.js';
import {tastingTimeline} from './tasting_timeline.js';
import { candidates, compare, curve, calibration, evidence } from './roast_comparison.js';
import { CATEGORY_NAMES } from './cupping_model.js';
import {batchLabel} from './day_plan.js';

function el(tag,text='',cls='') {
    const node=document.createElement(tag);
    node.className=cls;
    node.textContent=text;
    return node;
}
const note = text=>el('p',text,'my-2 text-xs leading-6 text-gray-300');
const gold = text=>el('p',text,'text-sm font-semibold text-brass-gold my-2');
const format = (v,unit='')=>v==null?'未提供':v+unit;
const time = n=>(n<0?'−':'')+Math.floor(Math.abs(n)/60)+':'+String(Math.abs(n)%60).padStart(2,'0');
const list = terms=>terms.join('、') || '無';
const control='w-full rounded-lg bg-black/60 p-2 border border-white/15 text-sm text-white';
const summary=(r,c)=>[r.roastDate,r.machine,r.roastLevel,format(r.chargeMassG,' g'),
    '一爆 '+(r.fcTime||'—'),'下豆 '+(r.dropTime||'—'),'發展 '+format(c.dev,' 秒'),
    'DTR '+(r.dtrRatio||'—'),'失重 '+(r.lossRatio||'—'),c.valid+' 點有效',c.missing+' 點缺漏或排除',
    c.estimated?'照片估讀':''].filter(Boolean).join(' · ');

function plot(canvas,data) {
    return new Chart(canvas.getContext('2d'),{
        type:'line',
        data:{datasets:data.lines.map((line,i)=>({
            label:i?'歷史批次':'本批',borderColor:i?'#74d8cd':'#edbc79',
            borderDash:i?[6,4]:[],borderWidth:2,pointRadius:2,spanGaps:false,tension:0,
            data:line.map(([x,y])=>({x,y}))
        }))},
        options:{responsive:true,maintainAspectRatio:false,animation:false,
            plugins:{legend:{labels:{color:'#eee'}},tooltip:{callbacks:{
                title:items=>items.length?time(items[0].parsed.x):''
            }}},
            scales:{x:{type:'linear',ticks:{callback:time,color:'#ccc',maxTicksLimit:8},
                title:{display:true,text:data.align?'相對一爆時間（分:秒）':'入豆後時間（分:秒）',color:'#ccc'}},
                y:{ticks:{color:'#ccc'},title:{display:true,text:'ROR °C/min',color:'#ccc'}}}}
    });
}

export function comparisonPanel(root,record,rows,loadSessions,loadQuick) {
    root.replaceChildren();
    if (!record) return null;
    let chart,comparison,cup,quick,active=true;
    const summaryEvidence=()=>({...evidence(comparison,cup),...(quick?{quick}:{})});
    let choices;
    const details=el('details');
    details.style.overflowWrap='anywhere';
    const label=el('summary','歷史 ROR 比較與杯測校準','cursor-pointer font-serif text-brass-gold');
    const select=el('select','',control);
    select.id='compare-roast';
    select.style.maxWidth='100%';
    select.setAttribute('aria-label','歷史批次');
    select.add(new Option('選擇比較批次（可只查看本批杯測）',''));
    function loadChoices(){
        if(!details.open||choices)return;
        choices=candidates(record,rows);
        for (const {b,lot,bean,reasons} of choices) {
            const type=reasons.length?'僅供對照':lot?'同 lot':bean?'同款':'其他';
            select.add(new Option([type,batchLabel(b),b.beanName,b.greenLotId||'無 Lot',b.machine,b.id].join(' · '),b.id));
        }
    }
    details.addEventListener('toggle',loadChoices);
    const align=el('input');
    align.type='checkbox';
    align.id='align-fc';
    const toggle=el('label','','inline-flex items-center gap-2 my-3 text-sm');
    toggle.append(align,'以一爆對齊（預設從入豆起算）');
    const output=el('div');
    output.id='comparison-output';
    const review=el('div');
    review.id='calibration-output';
    review.setAttribute('aria-live','polite');
    const load=el('button','讀取已鎖定杯測與快記','text-sm rounded-lg border border-brass-gold/50 p-2 text-brass-gold');
    load.type='button';
    load.id='load-calibration';
    const link=el('a','開啟本批杯測 ↗','ml-3 text-sm underline');
    link.href='./cupping.html?id='+encodeURIComponent(record.id);
    const status=note('');
    function report() {
        const e=summaryEvidence();
        status.textContent='本次 AI 再分析將使用：'+['本批資料',e.history?'歷史數值差異':'',e.cup?'杯測比對統計':''].filter(Boolean).join('、')+
            (quick?'、跨日單杯強度':'')+'。不傳送逐杯筆記與歷史批次名稱。切換批次後需重新選取。';
    }
    function draw() {
        chart?.destroy();
        comparison=null;
        output.replaceChildren();
        const prior=choices.find(({b})=>b.id===select.value)?.b;
        if (prior) {
            try {
                const data=compare(record,prior,align.checked);
                output.append(note('歷史｜'+summary(prior,data.right)));
                if(data.left.valid>=2) {
                    const box=el('div');
                    box.style.cssText='position:relative;height:260px;min-width:0';
                    const canvas=el('canvas');
                    canvas.setAttribute('aria-label','本批與歷史批次 ROR 曲線');
                    box.append(canvas); output.append(box);
                    chart=plot(canvas,data);
                }
                output.append(gold('本批減歷史 · 發展 '+format(data.devDelta,' 秒')+' · 同時點 '+data.n+' 組 · 平均 ROR 差 '+format(data.mean,' °C/min')));
                if (!data.reasons.length && data.devDelta) output.append(note('本批發展時間較'+
                    (data.devDelta>0?'長':'短')+'。請先核對兩鍋杯測，再決定是否調整。'));
                output.append(note(data.reasons.length?'只供目視，不送 AI：'+data.reasons.join('、'):
                    (data.lot?'同生豆 lot':'同款，未確認同 lot')+'。只比較共同時間點，不插值。請同時核對投豆量、探針與焙度。'));
                comparison=data;
            } catch(error) { output.append(note(error.message)); }
        }
        report();
    }
    select.onchange=align.onchange=draw;
    load.onclick=async()=>{
        cup=quick=null; report(); load.disabled=true;
        review.replaceChildren(note('正在核對杯測批次與烘焙資料…'));
        try {
            const data=await calibration(record,await loadSessions(record.id));
            const notes=await loadQuick?.(record.id)||[];
            const summary=await tastingReport(record,notes);
            if(!active) return;
            quick=summary.stats;
            review.replaceChildren();
            if(notes.length)review.append(tastingTimeline(summary));
            if(data.count) {
                cup=data;
                review.append(gold((data.count===2?'不同日複測交集':'單場重複觀察')+' · '+data.dates.join('、')));
                for (const [k,v] of Object.entries(data.words)) review.append(note(CATEGORY_NAMES[k]+'｜'+list(v)));
                review.append(note('與最近合格場次的原描述逐詞比對，原描述可能由人工撰寫，未重現不等於錯誤。'),
                    note('一致｜'+list(data.shared)),note('未重現｜'+list(data.unconfirmed)),note('新增觀察｜'+list(data.added)));
                const check=[...data.unconfirmed,...data.added];
                if(check.length) review.append(note('下次先隱藏提示，固定用水與研磨，完成熱、溫、涼三輪後再核對：'+list(check)));
            } else review.append(note('目前無符合條件的鎖定場次。請完成三杯、三輪紀錄並確認未先查看提示。'));
            if(data.excluded.length) review.append(note('排除 '+data.excluded.length+' 場：'+list([...new Set(data.excluded)])));
            report();
        } catch { if(active) review.replaceChildren(note('無法讀取杯測，請確認登入狀態後再試。')); }
        finally { load.disabled=false; }
    };
    const decision=decisionPanel(record,rows,()=>{loadChoices();return choices;},loadSessions,loadQuick,id=>{
        select.value=id;align.checked=true;draw();output.scrollIntoView({block:'nearest'});
    });
    details.append(label,note('本批｜'+summary(record,curve(record))),decision,select,toggle,output,
        gold('杯測回饋'),note('取最近合格場次，每個詞須在至少兩杯出現。若有條件相符的異日複測，優先顯示兩場交集。'),load,link,review,status);
    root.append(details);
    report();
    return {id:record.id,context:record._workspace,
        showPair(id){
            details.open=true;loadChoices();
            select.value=id;
            if(!select.value)return false;
            draw();details.scrollIntoView({block:'start'});return true;
        },
        read:()=>active?summaryEvidence():{},
        destroy(){ active=false; chart?.destroy(); root.replaceChildren(); }};
}
