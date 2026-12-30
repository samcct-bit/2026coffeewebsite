import {defaults,colors,valid,position,warning} from './chart_reader.js';
import {machineKey,machines} from './machines.js';
export function settings(machine){
    const key=machineKey(machine);
    try{
        const saved=JSON.parse(localStorage.getItem('coffee.axes.'+key));
        if(saved&&valid(saved))return saved;
    }catch{}
    return {...defaults};
}
export function panel(host,source,machine,p,onApply){
    const id=machineKey(machine);
    host.innerHTML=`<details class="my-2" data-options><summary class="cursor-pointer">核對圖框、刻度與線色</summary>
        <p>請正面橫拍完整格線圖。時間從左側 0 分開始，風火從底部 0 起算。依原圖填寫，無對應線請選略過。手寫數字與獨立風火表不支援。</p>
        <div class="grid grid-cols-2 gap-2 my-2"></div>
        <button type="button" class="border rounded p-2">套用通用讀圖並記住此機設定</button>
        <p role="alert"></p></details>
        <label><input type="checkbox" checked data-toggle> 原圖疊圖</label>
        <span class="text-sm">　青線 ROR · 紅線火力 · 藍線風門 · 黃點待核對</span>`;
    const fields={};
    for(const [key,label] of Object.entries({minutes:'時間軸最右（分）',min:'ROR 最低',max:'ROR 最高',power:'風火滿刻度',ror:'ROR 線',fire:'火力線',fan:'風門線'})){
        const l=document.createElement('label'),number=typeof defaults[key]==='number';
        l.textContent=label;l.className='min-w-0 text-sm';
        const f=document.createElement(number?'input':'select');
        if(number){f.type='number';f.step='any';}
        else for(const [v,t] of Object.entries(colors))f.add(new Option(t,v));
        f.className='border block w-full min-w-0 p-2 rounded bg-white text-black';
        f.value=p[key];fields[key]=f;
        f.setAttribute('aria-label',label);
        l.append(f);host.querySelector('div').append(l);
    }
    const notice=host.querySelector('[role=alert]');
    host.querySelector('div').oninput=()=>{
        host.dataset.changed='yes';
        notice.textContent='設定尚未套用，請按下方按鈕重新估讀。';
    };
    host.querySelector('button').onclick=()=>{
        const next=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.type==='number'?f.valueAsNumber:f.value]));
        if(!valid(next)){notice.textContent='時間軸須為 1～60 整分，請核對上下限、風火滿刻度（1～100）及不重複的線色。';return;}
        if(!onApply(next))return;
        delete host.dataset.changed;
        try{
            if(machines[id])localStorage.setItem('coffee.axes.'+id,JSON.stringify(next));
            notice.textContent=machines[id]?'已在本機記住此機型刻度。':'已套用本次設定。';
        }catch{notice.textContent='已套用，無法記住設定。';}
    };
    const wrap=host.parentElement.querySelector('[data-photo]');
    const canvas=wrap.querySelector('canvas'),ctx=canvas.getContext('2d');
    canvas.width=source.width;canvas.height=source.height;
    const toggle=host.querySelector('[data-toggle]');
    toggle.onchange=()=>canvas.hidden=!toggle.checked;
    return (corners,scale,points,rows,drop,nativeProject)=>{
        ctx.clearRect(0,0,canvas.width,canvas.height);
        if(!corners?.length)return;
        const size=Math.max(2,canvas.width/425);
        ctx.lineJoin='round';ctx.lineWidth=size;ctx.shadowColor='black';ctx.shadowBlur=size;
        function path(coords,color){
            ctx.beginPath();ctx.strokeStyle=color;
            coords.forEach(({x,y},i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
            ctx.stroke();
        }
        path([...corners,corners[0]],'#ffffff');
        const at=(s,v)=>position(corners,s/(scale.minutes*60),1-v);
        let last;
        points.forEach((pt,i)=>{
            if(!Number.isFinite(pt.ror)){last=null;return;}
            const v=(pt.ror-scale.min)/(scale.max-scale.min);
            if(v<0||v>1){last=null;return;}
            const pos=at(pt.timeS,v);
            if(last)path([last,pos],'#00f5ed');
            const weak=warning(pt,points[i-1],points[i+1]);
            ctx.fillStyle=weak?'#ffd43b':'#00f5ed';
            ctx.beginPath();ctx.arc(pos.x,pos.y,size*(weak?2:1.2),0,2*Math.PI);ctx.fill();
            last=pos;
        });
        const steps=Array.from(Array.isArray(rows)?rows:rows.children,row=>{
            const [time,...controls]=Array.isArray(rows)?[row.time||'',String(row.burner??''),String(row.damper??'')]:
                Array.from(row.querySelectorAll('input'),f=>f.value);
            const [m,s]=time.split(':').map(Number);
            return [m*60+s,...controls.map(x=>parseFloat(x.replace(/^約/,'')))];
        });
        for(const c of [1,2]){
            let prev;
            steps.forEach(([t,...values],i)=>{
                const v=values[c-1]/scale.power,end=steps[i+1]?.[0]??drop;
                if(!(v>=0&&v<=1&&t>=0&&end>t&&end<=scale.minutes*60)){prev=null;return;}
                // RUBASSE uses only the lower third for its 0–100% control traces.
                const control=s=>nativeProject?nativeProject(s*1024/900,600-v*200):at(s,v);
                const next=control(end);
                path([...(prev?[prev]:[]),control(t),next],c===1?'#ff5454':'#589bff');
                prev=next;
            });
        }
    };
}
