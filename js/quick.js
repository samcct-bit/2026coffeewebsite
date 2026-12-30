import {taipeiDay} from './roast_grid.js';
import {planFields,readPlan,batchLabel,numberOf} from './day_plan.js';

import {machineOptions,machines,machineKey} from './machines.js';

export const pendingItems=()=>queue('getAll');
const waiting=item=>item._stage==='review';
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
            // A second tab must not replace a confirmed or removed photo.
            const guarded=method==='confirm'||method==='report';
            const req=method==='getAll'?store.getAll():guarded?store.get(value.id):store[method](value);
            if(guarded)req.onsuccess=()=>{
                if(!req.result||req.result.quickToken!==value.quickToken)tx.abort();
                else if(method==='report'){
                    if(!waiting(req.result))store.put({...req.result,_error:value._error});
                }
                else if(!waiting(req.result))tx.abort();
                else store.put(value);
            };
            tx.oncomplete=()=>resolve(req.result);
            tx.onabort=()=>reject(tx.error || Error('本機資料已變更，請重新整理核對'));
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
    if(waiting(item))throw Error('請先核對照片');
    const payload=Object.fromEntries(Object.entries(item).filter(([k])=>!k.startsWith('_')));
    const read=()=>store.readConfirmed?store.readConfirmed(item.id):store.read(item.id);
    let result=await read();
    if(!result){
        await store.save(item.id,payload,store.newContext(),'roast');
        result=await read();
    }else if(result.inboxPending===true && result.quickToken===item.quickToken &&
        result._workspace?.hasDraft && !result._workspace.publishedExists &&
        result.rorPhotoEvidence?.dataUrl===item.rorPhotoEvidence?.dataUrl &&
        result._workspace.version===(item._inboxVersion||item.quickToken) && item.quickToken){
        await store.save(item.id,payload,result._workspace,'roast');
        result=await read();
    }
    const matches=!result?.inboxPending && Object.entries(payload).every(([key,value])=>key==='batchNumber'&&item.autoBatch===true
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
    if(root.childElementCount){root.resumeDay?.();root.reloadLots?.();return;}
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
        <label>生豆 Lot（選填）<input maxlength="100" name="greenLot" list="lot-codes" class="border rounded p-2 block w-full" placeholder="選擇或輸入生豆批號"><datalist id="lot-codes"></datalist></label>
        <label class="md:col-span-3"><input type="checkbox" name="protect"> 選圖時先將壓縮照片、豆名、日期與機型存入私人雲端收件匣（先填豆名，不會發布）</label>
        <label>曲線照片（選填）<input name="image" class="block w-full" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <section hidden class="md:col-span-3 min-w-0" id="quick-review"></section>
        <button type="submit" class="rounded-xl bg-[#275449] p-3 text-white font-bold">儲存並同步到烘焙資料庫</button>
        <button type="button" class="border rounded-xl p-3" id="send-quick">同步全部待送草稿</button>
        <button type="button" hidden id="clear-quick-image" class="underline">移除照片並清除估讀</button>
      </form>
      <p role="status" class="my-2"></p>
      <section class="border-t mt-4 pt-3"><h3 class="font-bold">烘焙收件匣</h3>
      <p id="inbox-count" aria-live="polite"></p><p id="connection" role="alert"></p>
      <a href="./roast_db.html#photo" class="underline">查看雲端照片草稿</a>
      <p class="text-sm my-2">接續核對會從照片重新辨識，請在關頁前確認手動修改。清除本機副本不會刪除雲端草稿。</p>
      <div id="inbox-review"></div><div id="quick-list"></div></section></details>`;
    const form=root.querySelector('form'),fields=form.elements, list=root.querySelector('#quick-list');
    const status=root.querySelector('[role=status]');
    const codes=root.querySelector('#lot-codes');
    let lotVersion=0;
    root.reloadLots=async()=>{
        const version=++lotVersion;
        try{
            const lots=await store.lots?.list()||[];
            if(version!==lotVersion)return;
            codes.replaceChildren(...lots.filter(l=>!l.archived).map(l=>new Option(l.bean,l.code)));
        }catch{if(version===lotVersion)codes.replaceChildren();}
    };
    fields.greenLot.onchange=()=>{
        const opt=Array.from(codes.options).find(o=>o.value===fields.greenLot.value);
        if(opt&&!fields.bean.value.trim())fields.bean.value=opt.text;
    };
    window.addEventListener('coffee-logout',()=>{lotVersion++;codes.replaceChildren();});
    root.reloadLots();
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
        const update=()=>{
            try{localStorage.setItem('coffee.machine',fields.machine.value);}catch{}
            connect();manual=false;
            fields.batchNumber.value=numberOf({batchNumber:last()+1})||'';
        };
        if(active&&review&&host.switchMachine){
            const machine=fields.machine.value;
            const previous=active._form.machine;
            return run(async()=>{
                const next=await host.switchMachine(machine);
                if(!next){fields.machine.value=previous;return;}
                if(typeof next==='function')review=next;
                active._form.machine=machine;
                submit.formNoValidate=!!fields.photoOnly?.checked;
                update();
            });
        }
        update();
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
    const count=root.querySelector('#inbox-count'),tray=root.querySelector('#inbox-review');
    function connection(){
        root.querySelector('#connection').textContent=navigator.onLine?'':'目前離線，請保留本機資料，連線後再同步。';
    }
    window.addEventListener('offline',connection);
    window.addEventListener('online',()=>{connection();if(!busy)run(async()=>{});});
    connection();
    const downloadUrls=[];
    const render=async()=>{
        const items=await queue('getAll');
        for(const url of downloadUrls.splice(0))URL.revokeObjectURL(url);
        const total=items.filter(waiting).length;
        count.textContent='待核對照片 '+total+' 張 · 已確認待送 '+(items.length-total)+' 鍋';
        list.replaceChildren();tray.replaceChildren();
        for(const item of items){
            const line=document.createElement('div'),remove=document.createElement('button');
            line.className='py-2 border-t';
            line.textContent=(waiting(item)?(item._inboxVersion?'雲端已保留 · 待核對':'本機待核對'):'已確認待送')+' ｜ '+item.machine+' · '+batchLabel(item)+' · '+(item.beanName||'待填豆名')+'　';
            if(item._error)line.append(Object.assign(document.createElement('p'),{textContent:item._error}));
            if(item.rorPhotoEvidence?.dataUrl?.startsWith('data:image/jpeg;base64,')){
                const download=document.createElement('a');
                const original=item._file instanceof Blob;
                download.href=original?URL.createObjectURL(item._file):item.rorPhotoEvidence.dataUrl;
                if(original)downloadUrls.push(download.href);
                download.download=original?item._file.name:'ROR-'+item.roastDate+'-'+item.id.slice(-6)+'.jpg';
                download.textContent=original?'下載本機原圖':'下載保留照片';
                download.className='underline mr-3';
                line.append(download);
            }
            remove.textContent='移除本機副本';
            remove.onclick=()=>run(async()=>{
                if(!confirm('確定移除本機副本？未同步的資料無法復原。雲端草稿會保留。'))return;
                await queue('delete',item.id);
                if(active?.id===item.id){fields.image.value='';resetPreview();}
            });
            if(waiting(item)){
                const resume=document.createElement('button');
                resume.textContent='接續核對';
                resume.className='border rounded p-2 mr-3';
                resume.onclick=()=>run(async()=>{
                    if(active&&!confirm('切換照片將清除未儲存的手動修改，原照片仍留在收件匣。繼續嗎？'))return;
                    resetPreview();fields.image.value='';
                    for(const name of ['day','machine','bean','greenLot','roastTime','restDays','batchNumber'])
                        fields[name].value=item._form[name];
                    manual=item._manual;connect();
                    await openPhoto(item,(await photoEvidence(item._file,true)).source);
                    host.scrollIntoView();
                });
                line.append(resume,remove);tray.append(line);continue;
            }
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
        root.querySelector('#send-quick').textContent='同步已確認草稿（'+(items.length-total)+'）';
    };
    let busy=false;
    async function run(action){
        if(busy)return;
        busy=true;
        root.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
        try { await action(); }
        catch(err){status.textContent='未完成，請核對收件匣。'+err.message;}
        try{await render();}
        catch{count.textContent='無法讀取本機收件匣，請保留照片原檔並檢查儲存權限。';}
        finally {busy=false;root.querySelectorAll('button,input,select').forEach(el=>el.disabled=false);}
    }
    const host=root.querySelector('#quick-review'),submit=form.querySelector('[type=submit]');
    const clear=root.querySelector('#clear-quick-image');
    let review,photo,active;
    function resetPreview(){
        active=review=photo=null;
        clear.hidden=true;
        submit.formNoValidate=false;
        host.hidden=true;
        host.oninput=null;
        host.switchMachine=null;
        host.replaceChildren();
        submit.textContent='儲存並同步到烘焙資料庫';
    }
    clear.onclick=()=>{
        fields.image.value='';
        resetPreview();
        status.textContent='已從表單移除，原照片仍保留在收件匣。';
    };
    async function openPhoto(item,source){
        active=item;photo=item.rorPhotoEvidence;clear.hidden=false;
        status.textContent='本機已保留，正在辨識照片…';
        const {reviewPhoto}=await import('./quick_review.js');
        review=await reviewPhoto(host,source,photo,{machine:fields.machine.value});
        host.hidden=false;
        submit.textContent='確認並同步到烘焙資料庫';
        status.textContent=(item._inboxVersion?'雲端已保留照片。':'本機已保留照片。')+(item._error||'')+'請核對後儲存，手動修改尚未同步。';
    }
    fields.image.onchange=()=>run(async()=>{
        resetPreview();
        const file=fields.image.files[0];
        if(!file){status.textContent='';return;}
        clear.hidden=false;
        status.textContent='正在保留照片…';
        let preview;
        try{preview=await photoEvidence(file,true);}
        catch(err){throw Error('照片未保存，請保留原始檔。'+err.message);}
        const item={id:'roast_quick_'+crypto.randomUUID(),quickToken:crypto.randomUUID(),createdLocal:Date.now(),
            beanName:fields.bean.value.trim(),roastDate:fields.day.value,machine:fields.machine.value,
            rorPhotoEvidence:preview.photo,_file:file,_manual:manual,_stage:'review',
            _form:Object.fromEntries(['day','machine','bean','greenLot','roastTime','restDays','batchNumber'].map(k=>[k,fields[k].value]))};
        try{await queue('add',item);}
        catch{throw Error('本機無法保留照片，請保留原始檔並檢查可用空間。');}
        if(fields.protect.checked){
            status.textContent='本機已保留，正在確認私人雲端副本…';
            try{
                if(!item.beanName||!item.roastDate||!navigator.onLine)throw Error('請確認連線、日期與豆名');
                const stub={...Object.fromEntries(Object.entries(item).filter(([k])=>!k.startsWith('_'))),
                    inboxPending:true,rorDatapointsJson:'[]',timelineActionsJson:'[]'};
                const signal=AbortSignal.timeout(15000);
                const saved=await Promise.race([(async()=>{
                    await store.save(item.id,stub,store.newContext(),'roast');
                    return store.readConfirmed(item.id);
                })(),new Promise((_,reject)=>signal.onabort=()=>reject(Error('確認逾時')))]);
                if(!saved?.inboxPending||saved._workspace?.version!==item.quickToken||saved.quickToken!==item.quickToken||
                   saved.rorPhotoEvidence?.dataUrl!==preview.photo.dataUrl)throw Error('回讀不符');
                item._inboxVersion=saved._workspace.version;
            }catch{item._error='雲端保留未確認，請勿清除本機副本，請先核對雲端草稿。';}
            await queue('confirm',item);
        }
        await openPhoto(item,preview.source);
    });
    form.addEventListener('change',()=>{submit.formNoValidate=!!fields.photoOnly?.checked;});
    form.onsubmit=e=>{
        e.preventDefault();
        run(async()=>{
            const beanName=fields.bean.value.trim();
            if(!beanName)throw Error('請填豆名');
            if(!fields.day.value)throw Error('請填烘焙日期');
            if((active||fields.image.files.length) && !review)throw Error('照片尚未就緒，請重新選取或清除。');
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
            const id=active?.id||'roast_quick_'+crypto.randomUUID();
            const item={id,quickToken:active?.quickToken||crypto.randomUUID(),createdLocal:Date.now(),beanName,...values,autoBatch,
                ...(active?{_inboxVersion:active._inboxVersion}:{}),
                roastDate:fields.day.value,origin:'',process:'',machine:fields.machine.value.trim()||'未提供',roastLevel:'未提供',
                greenLotId:fields.greenLot.value.trim(),
                ...(photo?{rorPhotoEvidence:photo}:{}),rorDatapointsJson:'[]',timelineActionsJson:'[]',...reviewed};
            await queue(active?'confirm':'add',item);
            resetPreview();
            fields.image.value='';
            try{localStorage.setItem(key(),String(Math.max(last(),values.batchNumber||0)));}catch{}
            suggest();
            await send([item]);
        });
    };
    root.querySelector('#send-quick').onclick=()=>run(async()=>send((await queue('getAll')).filter(i=>!waiting(i))));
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
            catch(err){
                failed++;message=err.message;
                await queue('report',{...item,_error:'上次同步未完成 · '+message}).catch(()=>{});
            }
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
