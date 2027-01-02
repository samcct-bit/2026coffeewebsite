import {fleet,blockers,pair,feedback,advice,pinKey,pinValue} from './decision.js';
import {batchLabel} from './day_plan.js';
const node=(tag,text='',cls='')=>Object.assign(document.createElement(tag),{textContent:text,className:cls});
const line=text=>node('p',text,'my-2 text-xs leading-6 text-gray-300');
const title=text=>node('p',text,'mt-3 text-sm font-semibold text-brass-gold');
function button(label,click){
    const b=node('button',label,'my-2 mr-2 text-sm rounded-lg border border-brass-gold/50 p-2 text-brass-gold');
    b.type='button';b.onclick=click;return b;
}
export function decisionPanel(record,rows,getChoices,loadSessions,loadQuick,show){
    const root=node('div','','my-4 rounded-xl bg-black/30 p-3');
    root.id='roast-decision';
    const output=node('div'),message=line('');
    message.setAttribute('role','status');
    const pin=button('將本鍋設為個人基準',async()=>{
        try{
            const key=await pinKey(record),value=await pinValue(record);
            if(localStorage.getItem(key)&&!confirm('取代本瀏覽器同豆款、同 Lot、同機、同焙度的基準？'))return;
            localStorage.setItem(key,value);output.replaceChildren();
            message.textContent='已選本鍋。下次烘焙後，在新鍋讀取決策建議。';
        }catch{message.textContent='無法儲存，請檢查瀏覽器儲存權限。';}
    });
    const clear=button('清除這組基準',async()=>{
        try{
            if(!confirm('清除本瀏覽器這組基準？烘焙與杯測資料會保留。'))return;
            localStorage.removeItem(await pinKey(record));output.replaceChildren();message.textContent='已清除。';
        }catch{message.textContent='無法清除瀏覽器設定。';}
    });
    const read=button('比較四台設備與推薦基準',async()=>{
        root.inert=true;output.replaceChildren();message.textContent='正在核對歷史曲線與私人杯測…';
        try{
            output.append(title('同款生豆 · 含本鍋與不同 Lot，僅供概覽'));
            for(const m of fleet(record,rows))output.append(line(m.name+' ｜ '+m.count+' 鍋'+(m.count?' · 發展中位 '+m.dev+' 秒 · 失重中位 '+m.loss+'%':'')));
            if(issues.length){message.textContent='請先補齊本鍋資料。';return;}
            const matches=getChoices().filter(({b,reasons})=>!reasons.length&&!blockers(b).length&&!pair(record,b).reasons.length);
            let saved;
            try{saved=localStorage.getItem(await pinKey(record));}catch{output.append(line('無法讀取本機偏好。'));}
            const pinned=saved&&(await Promise.all(matches.map(async x=>await pinValue(x.b)===saved?x:null))).find(Boolean);
            if(saved&&!pinned)output.append(line(await pinValue(record)===saved?'本鍋為已選基準。':'原基準已變更或不符合本鍋條件，未套用。'));
            if(!matches.length){message.textContent='沒有符合條件的較早批次，可用下方選單手動對照。';return;}
            const pool=matches.slice(0,5);
            if(pinned&&!pool.includes(pinned))pool.push(pinned);
            const review=async r=>feedback(r,await loadSessions(r.id),await loadQuick(r.id)||[]);
            const now=await review(record),ranked=[];
            for(const x of pool){
                if(!root.isConnected)return;
                ranked.push({b:x.b,manual:x===pinned,f:await review(x.b)});
            }
            ranked.sort((a,b)=>Number(b.manual)-Number(a.manual)||b.f.level-a.f.level);
            message.textContent='符合 '+matches.length+' 鍋，已核對 '+ranked.length+' 鍋（優先同條件前五鍋與個人基準）。';
            output.append(title('下一鍋試烘 · 建議僅供單變因驗證'));
            const best=ranked[0];
            if(best.manual||best.f.level>=2){
                output.append(title((best.manual?'個人基準':'建議候選')+' ｜ '+batchLabel(best.b)+' · '+best.b.id));
                for(const text of advice(record,best.b,now,best.f))output.append(line(text));
            }else output.append(line('尚無跨日穩定的候選鍋。請先補做盲測，或開啟喜愛的歷史批次設為基準。'));
            for(const {b,f} of ranked){
                const item=node('div');
                item.append(button('疊圖 '+batchLabel(b),()=>show(b.id)),line(b.id+' · '+f.description));output.append(item);
            }
        }catch{message.textContent='無法完整核對資料，請確認管理員登入後再試。';}
        finally{root.inert=false;}
    });
    const issues=blockers(record);
    root.append(title('個人最佳曲線與下一鍋決策'),line('限同機、同豆款、同 Lot、同焙度、投豆量差 10% 內。以一爆對齊，優先採用個人基準，其次看跨日盲測。證據多寡不代表品質高低。'),
        line('偏好只存於本瀏覽器。讀取建議會顯示歷史杯測狀態，請先完成盲測。'),read);
    if(issues.length)root.append(line('本鍋無法設為基準 ｜ '+issues.join('、')));
    else root.append(pin,clear);
    root.append(message,output);
    return root;
}
