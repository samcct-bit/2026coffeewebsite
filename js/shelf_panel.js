import { classicBeansDatabase } from './classic_beans.js';
import { groupRecords,combineCatalogue } from './catalogue.js';

export function mountShelf(open, records, store) {
    const dialog = document.createElement('dialog');
    dialog.id = 'shelf';
    dialog.style.cssText = 'width:min(94vw,740px);max-height:90dvh;background:#191714;color:#fff3df;border:1px solid #a27d56;border-radius:14px;padding:20px;overflow:auto;overflow-wrap:anywhere';
    document.body.append(dialog);
    const node = (tag,text='') => {
        const e = document.createElement(tag);
        e.textContent = text;
        if (['button','select','input'].includes(tag)) e.style.cssText = 'background:#332b22;color:#ffdfb0;border:1px solid #765b41;border-radius:6px;padding:9px;margin:5px 4px 5px 0;max-width:100%';
        return e;
    };
    let session = 0;
    const clear = () => { session++; dialog.replaceChildren(); };
    dialog.onclose = clear;
    window.addEventListener('coffee-logout',()=>{ dialog.close(); clear(); });
    open.onclick = async () => {
        clear();
        const active = session;
        const close = node('button','關閉');
        close.onclick = () => dialog.close();
        const status = node('p','讀取豆單中…');
        status.setAttribute('role','status');
        const search = node('input');
        search.placeholder = '豆名或批次 ID';
        search.type = 'search';
        const filter = node('select');
        filter.setAttribute('aria-label','篩選上架狀態');
        for (const item of ['全部','上架中','精選','已下架']) filter.add(new Option(item,item));
        const list = node('div');
        dialog.append(close,node('h2','精選豆單與上下架'),
            node('p','只列公開批次與經典豆款。下架會隱藏整款與舊連結，保留原公開資料。機密內容請另存私有草稿。'),
            node('p','精選 1 優先，同順位依最新烘焙日期排列。每款分別儲存。'),search,filter,status,list);
        dialog.showModal();
        try {
            const settings = await store.list();
            if (session!==active) return;
            const published = records().filter(r=>r._workspace?.published)
                .map(r=>({...r._workspace.published,id:r.id,classic:false}));
            const groups = groupRecords(combineCatalogue(published,classicBeansDatabase), settings);
            const rows = [];
            function apply() {
                const term = search.value.trim().toLowerCase();
                let count=0;
                for(const {box,g} of rows) {
                    const match = [g.name,...g.batches.map(b=>b.id)].some(s=>s.toLowerCase().includes(term));
                    box.hidden = !match || ![true,g.listed,g.listed && g.rank>0,!g.listed][filter.selectedIndex];
                    if (!box.hidden) count++;
                }
                status.textContent = '顯示 '+count+' / '+groups.length+' 款';
            }
            search.oninput = filter.onchange = apply;
            groups.sort((a,b)=>(a.rank||9)-(b.rank||9)||a.name.localeCompare(b.name,'zh-TW'));
            for(const g of groups) {
                const box = node('details'), title=node('summary');
                box.style.cssText='border-top:1px solid #80674a;padding:12px 0';
                title.style.cursor='pointer';
                const update = () => {
                    title.textContent = (g.listed ? (g.rank?'★ 精選 '+g.rank:'上架中'):'已下架')+'　'+g.name+'（'+g.batches.length+' 批）';
                };
                update();
                const shelf=node('select'), rank=node('select'), choice=node('select');
                for(const [el,name] of [[shelf,'上架狀態'],[rank,'精選順位'],[choice,'代表批次']]) el.setAttribute('aria-label',name);
                shelf.add(new Option('上架','yes')); shelf.add(new Option('下架','no'));
                shelf.value=g.listed?'yes':'no';
                for(let i=0;i<=6;i++) rank.add(new Option(i?'精選 '+i:'一般豆款',String(i)));
                rank.value=String(g.rank);
                choice.style.width='100%';
                choice.add(new Option('自動選擇 · '+g.automatic.id,''));
                const info=node('p');
                for(const b of g.batches) choice.add(new Option([b.roastDate,b.roastLevel,b.id].join(' · '),b.id));
                choice.value=g.representative;
                const preview=()=>{
                    const b=g.batches.find(r=>r.id===choice.value)||g.automatic;
                    info.textContent=[b.beanName,b.roastDate,b.process,b.flavorTop,b.flavorMid,b.flavorBase].filter(Boolean).join(' · ');
                };
                choice.onchange=preview;
                preview();
                const save=node('button','儲存此豆款'), result=node('p');
                result.setAttribute('role','status');
                save.onclick=async()=>{
                    const changes={listed:shelf.value==='yes',rank:Number(rank.value),representative:choice.value};
                    if(!confirm(g.name+' · '+(changes.listed?'上架':'整款下架')+' · '+(changes.rank?'精選 '+changes.rank:'一般豆款')+' · '+(changes.representative||'自動選擇批次')+'，確定儲存？')) return;
                    const controls=[save,shelf,rank,choice];
                    controls.forEach(el=>el.disabled=true);
                    result.textContent='儲存中…';
                    try {
                        await store.save(g,changes);
                        if(active!==session) return;
                        Object.assign(g,changes); g.version++;
                        update(); apply();
                        status.textContent=g.name+' 已儲存。重新整理首頁即可查看。';
                        result.textContent='已儲存';
                    } catch(error) { result.textContent='未確認儲存，請重新載入。'+error.message; }
                    finally { controls.forEach(el=>el.disabled=false); }
                };
                box.append(title,shelf,rank,node('p','代表批次'),choice,info,save,result);
                rows.push({box,g}); list.append(box);
            }
            apply();
        } catch(error) { status.textContent='讀取失敗，請重新登入或重新整理。'+error.message; }
    };
}
