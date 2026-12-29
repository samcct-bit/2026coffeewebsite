import {getAdminToken} from './admin_auth.js';

async function request(action,subscription){
    const res=await fetch('https://gsk-groq-proxy.gansingkim.workers.dev/push',{
        method:'POST',headers:{Authorization:'Bearer '+await getAdminToken(),'Content-Type':'application/json'},
        body:JSON.stringify({action,subscription}),signal:AbortSignal.timeout(20000)
    });
    if(!res.ok)throw Error('push '+res.status);
    return res.json();
}
export function mountPush(root){
    let active=false;
    return show=>{
        if(show===active)return;
        active=show;
        root.hidden=!show;
        root.replaceChildren();
        if(!show)return;
        root.innerHTML=`<h2 class="font-serif text-lg text-brass-gold">手機推播</h2>
            <p class="text-sm my-2 text-gray-300">每天上午 9 點（台灣）彙整明天養豆期滿及到期未杯測的鍋數。無待辦不通知，登出後仍會收到。每台裝置需各自開啟。iPhone 請用 Safari 加入主畫面，再從主畫面開啟。</p>
            <button class="rounded-xl bg-brass-gold text-black min-h-11 px-4 mr-2" disabled>開啟並測試推播</button>
            <button class="rounded-xl border border-white/30 min-h-11 px-4" disabled>關閉本機推播</button>
            <p class="mt-2 text-sm" aria-live="polite"></p>`;
        const [enable,disable]=root.querySelectorAll('button'),status=root.lastElementChild;
        if(!('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window&&isSecureContext)){
            status.textContent='目前環境不支援推播，仍可使用上方日程。';
            return;
        }
        let reg,sub,available=false;
        function busy(working){
            enable.disabled=working||!available;
            disable.disabled=working||!sub;
        }
        async function run(fn){
            busy(true);
            status.textContent='正在確認本機推播設定…';
            try{await fn();}
            catch{
                status.textContent=Notification.permission==='denied'?'通知權限已封鎖，請到裝置設定允許通知。':'未確認推播設定，請檢查網路與登入狀態後重試。';
            }finally{busy(false);}
        }
        async function init(){
            await navigator.serviceWorker.register('/coffee-sw.js');
            reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,15000))]);
            sub=await reg.pushManager.getSubscription();
        }
        enable.onclick=()=>run(async()=>{
            if(await Notification.requestPermission()!=='granted'){
                status.textContent='尚未允許通知，請在裝置設定中開啟。';return;
            }
            if(!reg)await init();
            const {publicKey}=await request('key');
            if(!enable.isConnected)return;
            sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
            await request('enable',sub);
            status.textContent='已開啟，測試通知已送交推播服務，請確認手機是否收到。';
        });
        disable.onclick=()=>run(async()=>{
            await request('disable',sub);
            await sub.unsubscribe();sub=null;
            status.textContent='已關閉本機推播。';
        });
        run(async()=>{
            await init();
            const check=await request('check');
            if(!check.ready){
                status.textContent='每日推播尚未啟用，請先使用上方日程。';
                return;
            }
            available=true;
            const enabled=sub&&(await request('status',sub)).enabled;
            const permission=Notification.permission;
            const state=permission==='denied'?'通知權限已封鎖，請到系統設定允許通知。':
                enabled&&permission==='granted'?'本機已訂閱，可再按一次測試收件。':
                sub?'本機與伺服器訂閱未確認，請重新開啟並測試。':'本機尚未開啟推播。';
            status.textContent='雲端提醒讀取正常。'+state;
        });
    };
}
