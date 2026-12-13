export function taipeiDay(now = new Date()) {
    return new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Taipei' }).format(now);
}
export function pointView(raw) {
    const p = Array.isArray(raw) ? {timeStr:raw[0],beanTemp:raw[1],ror:raw[2],note:raw[3]} : raw || {};
    const sec = Number(p.timeS);
    const timeStr = p.timeStr || p.time || (Number.isFinite(sec) ? String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0') : '');
    return {timeStr, beanTemp:p.beanTemp ?? p.bt ?? null, note:p.note ?? '',ror:p.ror ?? null};
}
export function readGrid(rows, strict=false) {
    const points=[], saved=[];
    let last;
    for(const row of rows) {
        const original=row.original, before=pointView(original);
        const timeStr=row.time.trim(), note=row.note, beanTemp=row.temp===''?null:Number(row.temp);
        if(!original && beanTemp===null && !note.trim() && !row.manualRor) {row.display?.(null);continue;}
        const [m,s]=timeStr.split(':').map(Number), timeS=m*60+s;
        if(!/^\d{1,3}:[0-5]\d$/.test(timeStr) || (last && last.timeS>=timeS) || (beanTemp!==null && !Number.isFinite(beanTemp))) {
            if(strict) throw Error('請確認時間為分:秒、依序遞增且不重複，並檢查豆溫。');
            continue;
        }
        const same=original && timeStr===before.timeStr && String(beanTemp??'')===String(before.beanTemp??'');
        const canCalculate=beanTemp!==null && last?.beanTemp!=null;
        const override=row.manualRor!==undefined;
        const keep=original && timeStr===before.timeStr && (original.estimated || original.rorBasis==='manual' ||
            (same && !(original.rorBasis==='calculated' && last?.btChanged)));
        const ror=override ? (row.manualRor===''?null:Number(row.manualRor)) :
            keep ? before.ror : canCalculate ? Number(((beanTemp-last.beanTemp)*60/(timeS-last.timeS)).toFixed(1)) : null;
        const point={...(Array.isArray(original)?{}:original),timeS,timeStr,beanTemp,ror,note};
        if(!same) point.temperatureBasis=beanTemp===null?'missing':'manual';
        if(override) point.rorBasis=ror===null?'missing':'manual';
        else if(!keep) point.rorBasis=canCalculate?'calculated':'missing';
        points.push(point);
        saved.push(keep && same && !override && note===before.note ? original : point);
        row.display?.(ror);
        last={timeS,beanTemp,btChanged:!same};
    }
    return {points,saved};
}
export function editEvents(container,events) {
    container.replaceChildren();
    const fields=['time','temp','burner','damper','note'];
    for(const event of events){
        const line=document.createElement('div');
        line.className='grid grid-cols-2 gap-2 mb-3';
        line.original=event;
        fields.forEach((field,i)=>{
            const input=document.createElement('input');
            input.className='border rounded p-2 min-w-0 '+(i===4?'col-span-2':'');
            input.placeholder=['分:秒','豆溫','火力','風門','事件備註'][i];
            input.setAttribute('aria-label',input.placeholder);
            input.defaultValue=String((Array.isArray(event)?event[i]:event[field])??'');
            line.append(input);
        });
        container.append(line);
    }
    return ()=>{
        return Array.from(container.children,line=>{
            const raw=line.original, copy=Array.isArray(raw)?[...raw]:{...raw};
            Array.from(line.children).forEach((input,i)=>{
                if(input.defaultValue===input.value)return;
                if(i===0 && !/^\d{1,3}:[0-5]\d$/.test(input.value))throw Error('請確認風火事件時間為分:秒');
                copy[Array.isArray(raw)?i:fields[i]]=input.value;
            });
            return copy;
        });
    };
}
