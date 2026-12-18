// 管理員按需讀取備份。版本資料只留在開啟中的對話框，登出或關閉即清除。
export function mountRecovery(open, store, records, changed) {
    const dialog = document.createElement('dialog');
    dialog.id = 'recovery';
    dialog.style.cssText = 'width:min(94vw,680px);max-height:85dvh;background:#191714;color:#fff3df;padding:22px;border:1px solid #a27d56;border-radius:14px;overflow:auto;overflow-wrap:anywhere';
    document.body.append(dialog);
    let generation = 0;
    const node = (tag, text) => {
        const el = document.createElement(tag);
        el.textContent = text;
        return el;
    };
    const button = (label, handler) => {
        const el = node('button', label);
        el.type = 'button';
        el.style.cssText = 'background:#e6c093;color:#191714;padding:8px 12px;margin:5px 5px 5px 0;border-radius:6px';
        el.onclick = handler;
        return el;
    };
    const clear = () => {
        generation++;
        dialog.replaceChildren();
    };
    dialog.addEventListener('close', clear);
    window.addEventListener('coffee-logout', () => { dialog.close(); clear(); });
    open.onclick = async () => {
        clear();
        const session = generation;
        const status = node('p', '讀取備份清單中…');
        const options = node('div','');
        const versions = node('div','');
        dialog.append(button('關閉', () => dialog.close()), node('h2','歷史備份與復原'),
            node('p','可找回已移除批次。復原只會存入私有草稿，公開豆單維持原狀。'), options, status, versions);
        dialog.showModal();
        try {
            const ids = await store.historyIds();
            if (session !== generation) return;
            const batches = new Map(records().map(row => [row.id, row.beanName]));
            const input = node('input','');
            input.placeholder = '輸入批次 ID';
            input.style.cssText = 'color:#111;width:100%;padding:8px;margin:8px 0';
            const select = node('select','');
            select.style.cssText = input.style.cssText;
            select.add(new Option('選取備份或現有批次',''));
            for (const id of new Set([...ids,...batches.keys()])) {
                select.add(new Option((batches.get(id) || '已移除') + ' · ' + id, id));
            }
            select.setAttribute('aria-label','備份批次');
            input.setAttribute('aria-label','批次 ID');
            let request = 0;
            function reset() { request++; versions.replaceChildren(); status.textContent = '請選擇要查看的版本類型。'; }
            select.onchange = () => { input.value = select.value; reset(); };
            input.oninput = () => { select.value = ''; reset(); };
            options.append(select,input,button('公開版歷史',()=>load('public')),button('私有草稿歷史',()=>load('draft')));
            reset();
            async function load(kind, cursor) {
                const id = input.value.trim();
                const current = cursor ? request : ++request;
                const valid = () => session === generation && current === request;
                if (!cursor) versions.replaceChildren();
                status.textContent = '讀取中…';
                try {
                    const [page, live] = await Promise.all([store.history(id,kind,cursor),store.read(id)]);
                    if (!valid()) return;
                    versions.querySelector('.older')?.remove();
                    const expected = live?._workspace || store.newContext();
                    status.textContent = (kind === 'draft' ? '私有草稿' : '公開版') +
                        (page.items.length || cursor ? ' · 由新到舊' : ' · 尚無備份');
                    for (const item of page.items) {
                        const r = item.record;
                        const date = item.archivedAt.toDate().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'});
                        const reason = {remove:'移除',edit:'編輯',publish:'發布',discard:'捨棄',restore:'復原'}[item.action] || '發布';
                        const card = node('div','');
                        card.style.cssText = 'padding:14px 0;border-top:1px solid #79644b';
                        const restore = button('復原為私有草稿', async () => {
                            if (!valid() || !confirm('將「'+r.beanName+'」'+date+' 的備份復原為私有草稿？'+
                                (expected.hasDraft ? '目前草稿會先備份再取代。' : '')+'不會自動發布。')) return;
                            restore.disabled = true;
                            dialog.querySelectorAll('button,select,input').forEach(el => el.disabled = true);
                            try {
                                const saved = await store.restore(id,kind,item.version,expected);
                                if (session !== generation) return;
                                dialog.close();
                                await changed(saved,'已復原為私有草稿，請先比對再發布。');
                            } catch (error) {
                                if (valid()) { status.textContent = '復原未確認，請重新讀取。'+error.message; dialog.scrollTop = 0; }
                            } finally {
                                if (valid()) dialog.querySelectorAll('button,select,input').forEach(el => el.disabled = false);
                            }
                        });
                        card.append(node('strong', r.roastDate+' · '+r.beanName),
                            node('p', date+' · '+reason+'前 · 公開版次 '+item.publicationRevision),
                            node('p',[r.flavorTop,r.flavorMid,r.flavorBase].filter(Boolean).join(' ／ ') || '尚無風味描述'),
                            node('p',[r.rorPhotoEvidence && '含照片', r.rorDatapointsJson && '含曲線欄位'].filter(Boolean).join(' · ')),restore);
                        versions.append(card);
                    }
                    if (page.next) {
                        const more = button('更早的版本',async()=>{ more.disabled=true; await load(kind,page.next); more.disabled=false; });
                        more.className = 'older';
                        versions.append(more);
                    }
                } catch (error) { if(valid()) status.textContent = '讀取失敗，'+error.message; }
            }
        } catch (error) { status.textContent = '請確認管理員登入狀態。'+error.message; }
    };
}
