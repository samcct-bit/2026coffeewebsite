import {taipeiDay} from './roast_grid.js';
import {planFields,readPlan,batchLabel,numberOf} from './day_plan.js';

import {machineOptions,machines,machineKey} from './machines.js';

export const pendingItems=()=>queue('getAll');
async function queue(method, value) {
    const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('coffee-quick',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('pending',{keyPath:'id'});
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
    });
    try {
        return await new Promise((resolve,reject)=>{
            const tx=db.transaction('pending',method==='getAll'?'readonly':'readwrite');
            const store=tx.objectStore('pending');
            const req=method==='getAll'?store.getAll():store[method](value);
            tx.oncomplete=()=>resolve(req.result);
            tx.onabort=()=>reject(tx.error || Error('本機空間不足'));
        });
    } finally { db.close(); }
}

export async function photoEvidence(file, preview=false) {
    if(!file) return null;
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>20000000)throw Error('請選 20 MB 內的 JPEG、PNG 或 WebP');
    const image=await createImageBitmap(file);
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,1600/Math.max(image.width,image.height));
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    image.close();
    for(const quality of [0.88,0.75,0.6,0.45]) {
        const dataUrl=canvas.toDataURL('image/jpeg',quality);
        if(dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length<420000){
            const photo={dataUrl,kind:'compressed-photo',pointDataAvailable:false};
            if(!preview)return photo;
            return {photo,source:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)};
        }
    }
    throw Error('照片過大，請裁切曲線區域後再試');
}

export async function syncOne(store,item) {
    const read=()=>store.readConfirmed?store.readConfirmed(item.id):store.read(item.id);
    let result=await read();
    if(!result){
        await store.save(item.id,item,store.newContext(),'roast');
        result=await read();
    }
    const matches=Object.entries(item).every(([key,value])=>key==='batchNumber'&&item.autoBatch===true
        ? numberOf(result||{})>=value : key==='rorPhotoEvidence'
        ? Object.entries(value).every(([field,v])=>result?.[key]?.[field]===v)
        : result?.[key]===value);
    if(!result || !matches || result._workspace?.hasDraft===false)
        throw Error('雲端資料不同，保留本機副本，請核對批次');
    if(item.autoBatch)item.batchNumber=result.batchNumber;
    return result.id;
}

export function mountQuick(store) {
    const root=document.getElementById('quick');
    if(root.childElementCount){root.resumeDay?.();return;}
    if(new URLSearchParams(location.search).has('id') || new URLSearchParams(location.search).has('editId'))return;
    root.innerHTML=`<details class="glass-panel rounded-2xl p-5" open>
      <summary class="font-bold cursor-pointer">快速記一鍋 · 上傳照片核對曲線</summary>
      <p class="text-sm my-2">請在個人裝置使用。本機待送資料會在登出後保留，清除網站資料會遺失。同步僅存私有草稿，照片會壓縮，請另留原圖。</p>
      <form class="grid gap-3 md:grid-cols-3">
        <label>豆名<input required maxlength="240" name="bean" class="border rounded p-2 block w-full" placeholder="可沿用上鍋豆名"></label>
        <label>烘焙日期<input required type="date" name="day" class="border rounded p-2 block w-full"></label>
        <button type="button" id="quick-now" class="border rounded-xl">填入現在日期與時間</button>
        <div id="quick-plan" class="grid grid-cols-3 gap-2 md:col-span-3"></div>
        <small class="md:col-span-3"><strong id="batch-sync"></strong> 自動鍋次以同步結果為準，手動輸入可指定鍋次。養豆預設 7 天，清空可關閉提醒。</small>
        <label>烘豆機（各自編號）<select required name="machine" class="border rounded p-2 block w-full text-base min-h-11"></select></label>
        <label>生豆 lot（選填）<input maxlength="100" name="greenLot" class="border rounded p-2 block w-full" placeholder="生豆批號，供後續杯測對照"></label>
        <label>曲線照片（選填）<input name="image" class="block w-full" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <section hidden class="md:col-span-3 min-w-0" id="quick-review"></section>
        <button type="submit" class="rounded-xl bg-[#275449] p-3 text-white font-bold">儲存並同步到烘焙資料庫</button>
        <button type="button" class="border rounded-xl p-3" id="send-quick">同步全部待送草稿</button>
        <button type="button" hidden id="clear-quick-image" class="underline">移除照片並清除估讀</button>
      </form>
      <p role="status" class="my-2"></p><div id="quick-list"></div></details>`;
    const form=root.querySelector('form'),fields=form.elements, list=root.querySelector('#quick-list');
    const status=root.querySelector('[role=status]');
    const params=new URLSearchParams(location.search),plan=root.querySelector('#quick-plan');
    planFields(plan,{},true);
    machineOptions(fields.machine);
    let preferred=params.get('machine');
    try{preferred||=localStorage.getItem('coffee.machine');}catch{}
    if(Object.values(machines).includes(preferred))fields.machine.value=preferred;
    fields.day.value=params.get('day')||taipeiDay();
    if(!fields.day.value)fields.day.value=taipeiDay();
    let remote=0,manual=false,stop;
    const sync=root.querySelector('#batch-sync');
    fields.batchNumber.oninput=()=>{manual=true;};
    const key=()=>'coffee.next.'+fields.day.value+'.'+machineKey(fields.machine.value);
    function last(){
        let local=0;
        try{local=numberOf({batchNumber:localStorage.getItem(key())});}catch{}
        const cloud=params.get('day')===fields.day.value&&params.get('machine')===fields.machine.value?numberOf({batchNumber:params.get('batch')})-1:0;
        return Math.max(local,cloud,remote);
    }
    function suggest(){
        manual=false;
        fields.batchNumber.value=numberOf({batchNumber:last()+1})||'';
        fields.roastTime.value='';
    }
    function connect(){
        stop?.();remote=0;
        sync.textContent='本機暫編中。';
        stop=store.watchDay?.(fields.day.value,(n,live)=>{
            remote=n;
            sync.textContent=live?'雲端已同步，本機型當日最高鍋次 '+n+'。':'目前使用本機暫編。';
            if(!manual&&!fields.batchNumber.matches(':focus'))fields.batchNumber.value=numberOf({batchNumber:last()+1})||'';
        },fields.machine.value);
    }
    fields.machine.onchange=()=>{
        try{localStorage.setItem('coffee.machine',fields.machine.value);}catch{}
        connect();manual=false;
        fields.batchNumber.value=numberOf({batchNumber:last()+1})||'';
    };
    root.resumeDay=()=>{connect();if(!busy)run(async()=>{});};
    window.addEventListener('coffee-logout',()=>{stop?.();remote=0;sync.textContent='';});
    fields.day.onchange=()=>{connect();suggest();};
    fields.day.onchange();
    root.querySelector('#quick-now').onclick=()=>{
        const now=new Date();
        if(fields.day.value!==taipeiDay(now)){fields.day.value=taipeiDay(now);fields.day.onchange();}
        fields.roastTime.value=now.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Taipei',hourCycle:'h23'});
    };
    if(location.hash==='#quick')root.scrollIntoView();
    const render=async()=>{
        const items=await queue('getAll');
        list.replaceChildren();
        for(const item of items){
            const line=document.createElement('div'),remove=document.createElement('button');
            line.className='py-2 border-t';
            line.textContent='本機待確認 ｜ '+item.machine+' · '+batchLabel(item)+' · '+item.beanName+(item.rorPhotoEvidence?' · 有照片':'')+'　';
            if(item.rorPhotoEvidence?.dataUrl?.startsWith('data:image/jpeg;base64,')){
                const download=document.createElement('a');
                download.href=item.rorPhotoEvidence.dataUrl;
                download.download='ROR-'+item.roastDate+'-'+item.id.slice(-6)+'.jpg';
                download.textContent='下載保留照片';
                download.className='underline mr-3';
                line.append(download);
            }
            remove.textContent='移除本機副本';
            remove.onclick=()=>run(async()=>{
                if(confirm('確定移除這筆本機待送紀錄？未同步的資料無法復原。'))await queue('delete',item.id);
            });
            const retry=document.createElement('button');
            retry.textContent='重試此筆';
            retry.className='border rounded p-2 mr-3';
            retry.onclick=()=>run(()=>send([item]));
            line.append(retry,remove);
            if(!item.autoBatch&&item.batchNumber){
                const auto=document.createElement('button');
                auto.textContent='改用自動鍋次';
                auto.className='border rounded p-2 ml-2';
                auto.onclick=()=>run(async()=>{
                    if(await store.read(item.id))throw Error('此筆已同步，請到後台核對');
                    await queue('put',{...item,autoBatch:true});
                    status.textContent='已改為自動鍋次，請重新同步。';
                });
                line.append(auto);
            }
            list.append(line);
        }
        root.querySelector('#send-quick').textContent='同步全部待送草稿（'+items.length+'）';
    };
    let busy=false;
    async function run(action){
        if(busy)return;
        busy=true;
        root.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
        try { await action();await render(); }
        catch(err){status.textContent='未完成，請核對待送清單。'+err.message;}
        finally {busy=false;root.querySelectorAll('button,input,select').forEach(el=>el.disabled=false);}
    }
    const host=root.querySelector('#quick-review'),submit=form.querySelector('[type=submit]');
    const clear=root.querySelector('#clear-quick-image');
    let review,photo;
    function resetPreview(){
        review=photo=null;
        clear.hidden=true;
        submit.formNoValidate=false;
        host.hidden=true;
        host.oninput=null;
        host.replaceChildren();
        submit.textContent='儲存並同步到烘焙資料庫';
    }
    clear.onclick=()=>{
        fields.image.value='';
        resetPreview();
        status.textContent='已移除照片，可直接儲存豆名與日期。';
    };
    fields.image.onchange=()=>run(async()=>{
        resetPreview();
        const file=fields.image.files[0];
        if(!file){status.textContent='';return;}
        clear.hidden=false;
        status.textContent='正在辨識照片…';
        const [preview,{reviewPhoto}]=await Promise.all([photoEvidence(file,true),import('./quick_review.js')]);
        photo=preview.photo;
        review=await reviewPhoto(host,preview.source,photo);
        host.hidden=false;
        submit.textContent='確認並同步到烘焙資料庫';
        status.textContent='請核對照片與資料，尚未儲存。';
    });
    form.addEventListener('change',()=>{submit.formNoValidate=!!fields.photoOnly?.checked;});
    form.onsubmit=e=>{
        e.preventDefault();
        run(async()=>{
            const beanName=fields.bean.value.trim();
            if(!beanName)throw Error('請填豆名');
            if(!fields.day.value)throw Error('請填烘焙日期');
            if(fields.image.files.length && !review)throw Error('照片尚未就緒，請重新選取或清除。');
            const reviewed=review?.();
            if(review && !confirm(fields.photoOnly.checked
                ? '確認只儲存基本資料與照片，不帶入事件、曲線或風火？'
                : '已核對照片、事件、ROR 與風火，確認儲存並同步到烘焙資料庫？'))return;
            const values=readPlan(plan);
            const autoBatch=!manual&&!!values.batchNumber;
            if(!autoBatch&&values.batchNumber && values.batchNumber<=last()&&!confirm('這個鍋次可能已用過，仍要另存一筆嗎？')){
                status.textContent='已取消，請核對鍋次。';
                return;
            }
            status.textContent='正在儲存…';
            const id='roast_quick_'+crypto.randomUUID();
            const item={id,quickToken:crypto.randomUUID(),createdLocal:Date.now(),beanName,...values,autoBatch,
                roastDate:fields.day.value,origin:'',process:'',machine:fields.machine.value.trim()||'未提供',roastLevel:'未提供',
                greenLotId:fields.greenLot.value.trim(),
                ...(photo?{rorPhotoEvidence:photo}:{}),rorDatapointsJson:'[]',timelineActionsJson:'[]',...reviewed};
            await queue('add',item);
            resetPreview();
            fields.image.value='';
            try{localStorage.setItem(key(),String(Math.max(last(),values.batchNumber||0)));}catch{}
            suggest();
            await send([item]);
        });
    };
    root.querySelector('#send-quick').onclick=()=>run(async()=>send(await queue('getAll')));
    async function send(items){
        let sent=0,failed=0,message='';
        const confirmed=[];
        status.textContent='已存本機，正在同步，尚未確認雲端資料…';
        for(const item of items.sort((a,b)=>a.createdLocal-b.createdLocal)){
            try {
                if(!navigator.onLine)throw Error('目前離線，連線後請按重試。');
                let timer;
                try{
                    await Promise.race([syncOne(store,item),new Promise((_,reject)=>{
                        timer=setTimeout(()=>reject(Error('同步逾時，請按重試核對同一筆。')),30000);
                    })]);
                }finally{clearTimeout(timer);}
                await queue('delete',item.id);sent++;confirmed.push(item);
            }
            catch(err){failed++;message=err.message;}
        }
        status.textContent='烘焙資料庫已回讀確認 '+sent+' 鍋，待重試 '+failed+' 鍋。'+(failed?'已保留本機副本，請勿重建。'+message:'');
        for(const item of confirmed){
            const link=document.createElement('a');
            link.href='./roast_live.html?id='+encodeURIComponent(item.id);
            link.className='block underline py-2';
            link.textContent=batchLabel(item)+' · '+item.machine+' · '+item.beanName+' · '+item.id.slice(-6)+(item.rorPhotoEvidence?' · 照片已同步，查看紀錄':' · 補登資料');
            const db=document.createElement('a');
            db.href='./roast_db.html?id='+encodeURIComponent(item.id);
            db.className='block underline mb-3';db.textContent='在資料庫查看此鍋';
            status.append(db,link);
        }
    }
    window.addEventListener('pageshow',event=>{
        if(event.persisted&&!document.getElementById('password-overlay')?.offsetHeight)root.resumeDay();
    });
    run(async()=>{});
}
