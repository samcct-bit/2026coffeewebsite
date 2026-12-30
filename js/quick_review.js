import {defaults,grid as findGrid,scan,warning} from './chart_reader.js';
import {settings,panel} from './photo_overlay.js';
import {machines,machineKey} from './machines.js';
const stages=[['tp','回溫'],['fc','一爆'],['drop','下豆']];
function seconds(value){
    const match=/^(\d{1,3}):([0-5]\d)$/.exec(value.trim());
    return match ? Number(match[1])*60+Number(match[2]) : NaN;
}
function stamp(s){
    return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
}
function ratio(fc,drop){
    return fc>0 && drop>fc ? ((drop-fc)*100/drop).toFixed(1)+'%' : '';
}

function draw(canvas,points,drop){
    const ctx=canvas.getContext('2d');
    const end=Math.max(1,drop||0,...points.map(p=>p.timeS));
    const values=points.map(p=>p.ror).filter(Number.isFinite);
    const low=Math.floor(Math.min(0,...values)/5)*5;
    const high=Math.ceil(Math.max(10,...values)/5)*5;
    ctx.clearRect(0,0,720,300);
    ctx.font='22px sans-serif';
    ctx.fillStyle='#514638';
    ctx.textAlign='right';
    for(let i=0;i<=4;i++){
        const y=24+i*56;
        ctx.fillText(String(high-(high-low)*i/4),88,y+7);
        ctx.fillRect(98,y,560,1);
        ctx.textAlign='center';
        ctx.fillText(stamp(Math.round(end*i/4)),98+i*140,285);
        ctx.textAlign='right';
    }
    ctx.lineWidth=4;
    ctx.strokeStyle=ctx.fillStyle='#14745a';
    let last;
    for(const p of points){
        if(!Number.isFinite(p.ror)){last=null;continue;}
        const x=98+560*p.timeS/end,y=24+224*(high-p.ror)/(high-low);
        if(last){
            ctx.beginPath();
            ctx.moveTo(last.x,last.y);
            ctx.lineTo(x,y);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(x,y,5,0,Math.PI*2);
        ctx.fill();
        last={x,y};
    }
}

export async function reviewPhoto(host,source,photo,existing={}){
    let result={},trace,project;
    try{
        const reader=await import('./auto_curve.js');
        trace=reader.trace;
        project=reader.project;
        result=reader.recognize(source) || {};
    }catch(error){console.warn('無法自動辨識曲線',error);}
    const key=machineKey(existing.machine);
    let corners=result.corners,scale=defaults;
    const native=Array.isArray(corners) && corners.length===4 &&
        corners.every(c=>Number.isFinite(c?.x)&&Number.isFinite(c?.y));
    let generic=!native,located=native;
    if(generic){
        scale=settings(existing.machine);
        corners=findGrid(source);
        located=!!corners;
        result={};
    }
    host.innerHTML=`
      <h3 class="font-bold">核對照片與估讀結果</h3>
      <p data-mode></p>
      <p>時間用分:秒。照片為估讀，短暫調整可能漏讀。請核對圖框、刻度、時間與風火。</p>
      <div data-calibration></div>
      <div class="grid md:grid-cols-2 gap-3">
        <div style="position:relative;align-self:start;min-width:0" data-photo>
          <img class="w-full" style="display:block;width:100%" alt="本鍋曲線照片">
          <canvas style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none" aria-label="照片曲線疊圖"></canvas>
        </div>
        <div>
          <div class="grid gap-2 items-center" style="grid-template-columns:auto 1fr 1fr">
            <span>事件</span><span>分:秒</span><span>豆溫 °C</span>
            ${stages.map(([key,label])=>`<strong>${label}</strong>
              <input class="border rounded p-2 min-w-0" name="${key}Time" aria-label="${label}時間" placeholder="00:00">
              <input class="border rounded p-2 min-w-0" name="${key}Temp" aria-label="${label}豆溫" type="number" step="any" min="0" max="300">`).join('')}
          </div>
          <p class="my-2 font-bold">發展時間比 DTR <output id="quick-dtr"></output></p>
          <p id="quick-hint" aria-live="polite"></p>
          <div data-chart>ROR（°C／分）<canvas width="720" height="300" class="w-full" aria-label="ROR 曲線"></canvas></div>
        </div>
      </div>
      <div class="grid md:grid-cols-2 gap-3">
        <details open><summary>校正 ROR（空白代表缺測）</summary><div id="quick-points" class="grid grid-cols-2 gap-2 max-h-56 overflow-auto"></div></details>
        <details open><summary>校正風火（時間、火力、風門）</summary><div id="quick-events" class="max-h-56 overflow-auto"></div>
        <button type="button" data-add class="border rounded p-2">新增風火紀錄</button></details>
      </div>
      <p data-quality aria-live="polite"></p>
      <label class="block py-2" data-check hidden><input type="checkbox"> 已核對通用讀圖的圖框、線色與刻度</label>
      <label class="block py-2"><input type="checkbox" name="photoOnly"> 只存照片與豆名、日期，略過事件、曲線及風火</label>`;
    const find=selector=>host.querySelector(selector);
    const fields=host.closest('form').elements;
    find('img').src=photo.dataUrl;
    for(const [key] of stages){
        for(const suffix of ['Time','Temp']){
            const name=key+suffix;
            const keep=existing[name]!=null && existing[name]!=='';
            fields[name].value=keep?existing[name]:result[name]??'';
            fields[name].readOnly=keep;
        }
    }
    const hint=find('#quick-hint'),chart=find('[data-chart]');
    const grid=find('#quick-points'),rows=find('#quick-events');
    const drop=()=>seconds(fields.dropTime.value);
    let points=[],tracedAt,dirty=false;
    const check=find('[data-check]'),ok=check.querySelector('input');
    function mode(){
        find('[data-mode]').textContent=(machines[key]||existing.machine||'其他機型')+' · '+(generic?
            '通用格線估讀（未經此畫面校準）。請填下豆時間並核對刻度。':'盧貝斯 15 分鐘版型 · 綠線 ROR、紅火藍風');
    }
    mode();
    const paint=panel(find('[data-calibration]'),source,existing.machine,settings(existing.machine),next=>{
        const box=findGrid(source);
        if(!box){hint.textContent='找不到完整格線，請重新拍攝或只存照片。';return false;}
        if(drop()>next.minutes*60){hint.textContent='下豆時間超過橫軸範圍。';return false;}
        if(dirty&&!confirm('重新估讀將清除手動修改，確定繼續？'))return false;
        generic=true;located=true;scale=next;corners=box;mode();
        populate(extract());
        return true;
    });
    find('[data-options]').open=generic;
    const extract=()=>generic?scan(source,corners,drop()||scale.minutes*60,scale):trace(source,corners,drop());
    function refresh(){
        find('output').value=ratio(seconds(fields.fcTime.value),drop())||'—';
        chart.hidden=!points.length;
        if(points.length)draw(chart.querySelector('canvas'),points,drop());
        let weak=0;
        points.forEach((pt,i)=>{
            const msg=warning(pt,points[i-1],points[i+1]);
            if(msg)weak++;
            const label=grid.children[i];
            label.firstChild.textContent=pt.timeStr+(msg?' ⚠ '+msg:'');
            label.style.borderLeft=msg?'4px solid #e5a221':'';
        });
        find('[data-quality]').textContent='低可信度或缺測 '+weak+' 點 · 風火估值請逐筆核對。';
        check.hidden=!generic||!(points.length||rows.childElementCount&&located);
        paint(corners,scale,points,rows,drop(),!generic&&project?.(corners));
    }
    function addEvent(event){
        const row=document.createElement('div');
        row.className='flex gap-1 py-1';
        row.original=event;
        for(const [key,label] of [['time','分:秒'],['burner','火力'],['damper','風門']]){
            const field=document.createElement('label'),input=document.createElement('input');
            field.className='min-w-0 text-xs';
            field.textContent=label+(event.estimated&&key!=='time'?' ⚠':'');
            input.className='block min-w-0 w-full border rounded p-2 text-sm';
            input.placeholder=label;
            input.setAttribute('aria-label',label);
            input.defaultValue=event[key]??'';
            field.append(input);
            row.append(field);
        }
        const remove=document.createElement('button');
        remove.type='button';
        remove.textContent='移除';
        remove.className='shrink-0';
        remove.onclick=()=>{dirty=true;row.remove();refresh();};
        row.append(remove);
        rows.append(row);
    }
    find('[data-add]').onclick=()=>{dirty=true;addEvent({temp:'未辨識',note:''});refresh();};
    rows.oninput=()=>{dirty=true;};
    function populate(data){
        ok.checked=false;
        tracedAt=drop();
        dirty=false;
        points=(data.points||[]).map(p=>({...p,ror:p.ror===''?null:p.ror??null}));
        grid.replaceChildren();
        rows.replaceChildren();
        for(const point of points){
            const label=document.createElement('label'),input=document.createElement('input');
            label.className='flex items-center gap-1';
            label.textContent=point.timeStr;
            input.className='border rounded p-2 min-w-0 w-full';
            input.type='number';
            input.step='any';
            input.value=point.ror??'';
            input.oninput=()=>{
                dirty=true;
                point.ror=input.value===''?null:input.valueAsNumber;
                point.rorBasis=point.ror===null?'missing':'manual';
            };
            label.append(input);
            grid.append(label);
        }
        for(const event of data.events||[])addEvent(event);
        hint.textContent=!located?'無法可靠辨識。請正面橫拍完整螢幕，或手填事件、勾選只存照片。':
            !(drop()>0)?'請填寫下豆時間。全軸預覽可能包含下豆後的資料，填入後將重新估讀。':
            'ROR 估讀 '+points.filter(p=>p.ror!=null).length+' 點，風火候選 '+rows.childElementCount+' 筆。無讀值時請核對線色或只存照片。';
        refresh();
    }
    function retrace(){
        if(!located || !(drop()>0) || tracedAt===drop())return;
        if(drop()>scale.minutes*60){
            hint.textContent='下豆時間超出圖框，請核對刻度或選擇只存照片。';
            return;
        }
        if(dirty && !confirm('重新估讀會取代目前的 ROR 與風火修改，確定繼續？')){
            fields.dropTime.value=Number.isFinite(tracedAt)?stamp(tracedAt):'';
            refresh();
            return;
        }
        try{populate(extract());}
        catch{
            fields.dropTime.value=Number.isFinite(tracedAt)?stamp(tracedAt):'';
            refresh();
            hint.textContent='無法重新估讀，已保留原資料。請核對下豆時間或只存照片。';
        }
    }
    if(generic&&located&&!drop()){
        populate(extract());
    }else if(located && existing.dropTime && result.dropTime!==existing.dropTime && drop()>0&&drop()<=scale.minutes*60){
        populate(extract());
    }else populate(located?result:{});
    if(!points.length && !rows.childElementCount && drop()>0){tracedAt=NaN;retrace();}
    host.oninput=refresh;
    fields.dropTime.onchange=retrace;
    host.switchMachine=async machine=>{
        if(!generic){
            find('[data-mode]').textContent=machine+' · 已偵測盧貝斯 15 分鐘版型，請確認機型。';
            return true;
        }
        if(!confirm('切換機型將用同一張照片重新估讀，未儲存的修正會清除。繼續嗎？'))return false;
        return reviewPhoto(host,source,photo,{...existing,machine});
    };
    return ()=>{
        if(fields.photoOnly.checked)return {};
        if(generic&&located&&(points.length||rows.childElementCount)&&!(drop()>0))throw Error('請填寫下豆時間後核對讀值。');
        if(find('[data-calibration]').dataset.changed)throw Error('請先套用變更後的讀圖設定。');
        if(generic&&fields.machine&&machineKey(fields.machine.value)!==key)
            throw Error('機型已變更，請改回原機型或重新選取照片。');
        if(located && drop()>scale.minutes*60)throw Error('下豆時間超過圖框，請核對或只存照片。');
        if(!check.hidden&&!ok.checked)throw Error('請核對通用讀圖的圖框、線色與刻度，再勾選確認。');
        if(located && drop()>0 && tracedAt!==drop()){
            retrace();
            throw Error('請核對重新估讀結果後再確認。');
        }
        const record={};
        let previous=0;
        for(const [key,label] of stages){
            const time=fields[key+'Time'].value.trim(),s=seconds(time);
            if(time && !(s>previous))throw Error(label+'時間須為分:秒，且回溫、一爆、下豆須依序遞增。');
            if(time)previous=s;
            record[key+'Time']=time?stamp(s):'';
            const temp=fields[key+'Temp'].value;
            record[key+'Temp']=temp===''?null:Number(temp);
        }
        record.dtrRatio=ratio(seconds(record.fcTime),drop());
        if(record.dropTime)record.totalTimeS=drop();
        if(record.fcTime && record.dropTime)record.developmentTimeS=drop()-seconds(record.fcTime);
        let last=-1;
        const events=Array.from(rows.children,row=>{
            const [time,fire,fan]=row.querySelectorAll('input');
            const s=seconds(time.value);
            if(!(s>last)||s>drop())throw Error('請按時間依序填寫風火，不能晚於下豆。');
            last=s;
            const burner=fire.value.trim(),damper=fan.value.trim();
            if(!burner && !damper)throw Error('請填寫風火或移除空白列。');
            const edited=row.original.time!==stamp(s)||row.original.burner!==burner||row.original.damper!==damper;
            return {...row.original,time:stamp(s),burner,damper,confidence:edited?'edited':'low'};
        });
        if(points.length && (!(drop()>0)||points.some(p=>p.timeS>drop())))throw Error('請核對下豆時間與曲線範圍。');
        if(!previous && !stages.some(([key])=>record[key+'Temp']!=null) && !events.length && !points.some(p=>p.ror!=null))
            throw Error('請補上資料或明確勾選只存照片。');
        const reviewed=points.map((p,i)=>({...p,confidence:p.rorBasis==='manual'?'manual':
            warning(p,points[i-1],points[i+1])?'low':'estimate'}));
        for(const [key,label] of stages){
            const timeStr=record[key+'Time'],beanTemp=record[key+'Temp'];
            if(!timeStr || beanTemp==null)continue;
            const timeS=seconds(timeStr);
            let point=reviewed.find(p=>p.timeS===timeS);
            if(!point){
                point={timeS,timeStr,estimated:true,ror:null,rorBasis:'missing'};
                reviewed.push(point);
            }
            Object.assign(point,{beanTemp,temperatureBasis:'reviewed-photo-event',note:label});
        }
        reviewed.sort((a,b)=>a.timeS-b.timeS);
        return {...record,photoReadout:JSON.stringify({mode:generic?'grid':'rubasse',scale,
            corners:corners?.map(({x,y})=>({x:x/source.width,y:y/source.height}))}),
            rorDatapointsJson:JSON.stringify(reviewed),timelineActionsJson:JSON.stringify(events)};
    };
}
