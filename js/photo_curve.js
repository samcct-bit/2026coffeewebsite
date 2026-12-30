// RUBASSE 15 分鐘座標格。綠線讀右軸，紅藍階梯只作候選。
export function samplePhoto({data,width,height},corners,drop) {
    if(corners.length!==4 || !Number.isFinite(drop) || drop<=0 || drop>900)throw Error('請核對四角和下豆時間（限 15 分鐘內）');
    const [tl,tr,br,bl]=corners;
    if(tr.x-tl.x<width/5 || br.x-bl.x<width/5 || bl.y-tl.y<height/5 || br.y-tr.y<height/5)
        throw Error('請按左上、右上、右下、左下順序重選圖框');
    const mix=(a,b,t)=>a+(b-a)*t;
    const at=(k,t,v)=>Math.round(mix(mix(tl[k],tr[k],t),mix(bl[k],br[k],t),v));
    const points=[],events=[];
    const time=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
    for(let s=0;s<drop-5;s+=5){
        if(s%15 && s%10)continue;
        const hits=[[],[],[]];
        for(let j=0;j<=600;j++){
            const y=at('y',s/900,j/600), x=at('x',s/900,j/600);
            for(let dx=-1;dx<=1;dx++){
                const i=4*(y*width+x+dx),r=data[i],g=data[i+1],b=data[i+2],axis=300-j/2;
                if(g>r+40 && g>b+22 && g<160 && axis<250)hits[0].push(axis);
                if(axis<=100 && r>g+23 && r>b+10 && g<125)hits[1].push(axis);
                if(axis<=100 && b>r+32 && b>g+18 && g<105)hits[2].push(axis);
            }
        }
        const [green,fire,fan]=hits.map((a,index)=>{
            if(index) return a.length>=3 && a[0]-a.at(-1)<10?a[Math.floor(a.length/2)]:null;
            const groups=[];
            for(const value of a){
                if(!groups.length || groups.at(-1).at(-1)-value>3.25)groups.push([]);
                groups.at(-1).push(value);
            }
            groups.sort((a,b)=>b.length-a.length);
            const best=groups[0];
            if(!best || best.length<4 || (groups[1]?.length||0)>best.length/2 || best[0]-best.at(-1)>20)return null;
            return best[Math.floor(best.length/2)];
        });
        if(s%15===0) points.push({timeS:s,timeStr:time(s),beanTemp:null,
            ror:green===null?null:Math.round((green-50)*0.4)/2,estimated:true,
            rorBasis:green===null?'unreadable':'photo-estimate',temperatureBasis:'missing',note:''});
        if(s%10===0 && fire!==null && fan!==null){
            const burner='約'+5*Math.round(fire/5)+'%',damper='約'+5*Math.round(fan/5)+'%';
            if(events.at(-1)?.burner!==burner || events.at(-1)?.damper!==damper)
                events.push({time:time(s),temp:'未辨識',burner,damper,estimated:true,settingEstimated:true,note:'照片估讀，首次觀察到此配置，非精確調整時刻'});
        }
    }
    return {points,events};
}

export function attachPhoto(data,save){
    const url=data.rorPhotoEvidence?.dataUrl;
    if(typeof url!=='string'||!/^data:image\/jpeg;base64,/.test(url))return;
    const host=document.createElement('details');
    host.open=true;
    document.getElementById('form-container').prepend(host);
    host.innerHTML='<summary class="cursor-pointer font-bold">私有曲線照片</summary>';
    const image=new Image();
    image.alt='本鍋烘焙機畫面';
    image.className='w-full';
    host.append(image);
    if(data.rorDatapoints?.length || data.timelineActions?.length){
        const tip=document.createElement('p');
        tip.textContent='本鍋已有紀錄，照片僅供比對。';
        host.prepend(tip);
        if(data.photoReadout)image.onload=async()=>{
            try{
                const {scale,corners,mode}=JSON.parse(data.photoReadout);
                if(!Array.isArray(corners)||corners.length!==4)return;
                const [{panel},{valid},{project}]=await Promise.all([import('./photo_overlay.js'),import('./chart_reader.js'),import('./auto_curve.js')]);
                if(!valid(scale))return;
                const wrap=document.createElement('div'),tools=document.createElement('div');
                wrap.dataset.photo='';wrap.style.position='relative';
                const canvas=document.createElement('canvas');
                canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
                image.style.cssText='display:block;width:100%';
                wrap.append(image,canvas);host.append(tools,wrap);
                const width=image.naturalWidth,height=image.naturalHeight;
                const box=corners.map(({x,y})=>({x:x*width,y:y*height}));
                const paint=panel(tools,{width,height},data.machine,scale,()=>false);
                tools.querySelector('details').remove();
                const [min,sec]=String(data.dropTime||'').split(':').map(Number);
                paint(box,scale,data.rorDatapoints||[],data.timelineActions||[],min*60+sec,
                    mode==='rubasse'?project(box):null);
            }catch{tip.textContent='無法還原疊圖，請使用原圖比對。';}
        };
        image.src=url;
        return;
    }
    const form=document.createElement('form'),review=document.createElement('section'),status=document.createElement('p');
    status.textContent='正在辨識照片…';
    form.append(review,status);
    host.append(form);
    image.onerror=()=>{status.textContent='無法開啟照片，請核對檔案。'};
    image.onload=async()=>{
        try{
            const canvas=document.createElement('canvas');
            canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(image,0,0);
            const {reviewPhoto}=await import('./quick_review.js');
            const read=await reviewPhoto(review,ctx.getImageData(0,0,canvas.width,canvas.height),data.rorPhotoEvidence,data);
            image.remove();
            form.elements.photoOnly.closest('label').hidden=true;
            const btn=document.createElement('button');
            btn.type='submit';btn.className='rounded p-3 bg-[#275449] text-white my-2';
            btn.textContent='核對後儲存照片辨識結果';
            status.textContent='保留原有事件值，僅補空白欄位。其他表單修改請另外儲存。';
            form.append(btn);
            form.onsubmit=async e=>{
                e.preventDefault();
                if(btn.disabled)return;
                try{
                    const fields=read();
                    if(!confirm('確認將核對過的事件、ROR 和風火補入私有草稿？不包含下方其他表單的修改。'))return;
                    btn.disabled=true;
                    await save(fields);
                    location.href='./roast_db.html?id='+encodeURIComponent(data.id);
                }catch(err){btn.disabled=false;status.textContent='未確認儲存成功。'+err.message;}
            };
        }catch{status.textContent='無法辨識，請使用下方表單手動補登。';}
    };
    image.src=url;
}
