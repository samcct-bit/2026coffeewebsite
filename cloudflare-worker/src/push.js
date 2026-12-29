import {buildPushPayload} from '@block65/webcrypto-web-push';
import {HttpError} from './security.js';
import {reminders} from './reminders.js';

const site='https://2026coffeewebsite.vercel.app';
const providers=new Set(['fcm.googleapis.com','web.push.apple.com','updates.push.services.mozilla.com','wns2-bl2p.notify.windows.com']);
function valid(sub){
    try{
        const u=new URL(sub.endpoint);
        return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&u.pathname.length>5&&
            (providers.has(u.hostname)||/^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname))&&
            /^[A-Za-z0-9_-]{87}$/.test(sub.keys.p256dh)&&/^[A-Za-z0-9_-]{22}$/.test(sub.keys.auth);
    }catch{return false;}
}
async function send(env,sub,data){
    if(!valid(sub))throw new HttpError(400,'Invalid subscription');
    const options=await buildPushPayload({data,options:{ttl:21600,topic:data.test?'coffee-test':'coffee-day'}},sub,
        {subject:site,...JSON.parse(env.PUSH_KEYS)});
    const response=await fetch(sub.endpoint,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
    return response.status;
}
async function keyFor(url){
    return 'device:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url))),x=>x.toString(16).padStart(2,'0')).join('');
}
export async function manage(env,{action,subscription}){
    if(action==='ready'||action==='check'){
        if(!env.REMINDER_AUTH_KEY||!env.PUSH_KEYS||!env.COFFEE_PUSH)return {ready:false};
        if(action==='check')await reminders(env,new Date(Date.now()+8*3600000).toISOString().slice(0,10));
        return {ready:true};
    }
    if(action==='key')return {publicKey:JSON.parse(env.PUSH_KEYS).publicKey};
    if(!valid(subscription))throw new HttpError(400,'Invalid subscription');
    const key=await keyFor(subscription.endpoint);
    const kv=env.COFFEE_PUSH;
    if(action==='disable'){await kv.delete(key);return {enabled:false};}
    if(action==='status')return {enabled:!!await kv.get(key)};
    if(action!=='enable')throw new HttpError(400,'Unknown action');
    if(!env.REMINDER_AUTH_KEY)throw new HttpError(503,'Reminders not configured');
    const status=await send(env,subscription,{test:true});
    if(status<200||status>=300)throw new HttpError(502,'Push service rejected');
    await kv.put(key,JSON.stringify({endpoint:subscription.endpoint,keys:subscription.keys}));
    return {enabled:true};
}
export async function daily(env,time,load=reminders,deliver=send){
    if(!env.REMINDER_AUTH_KEY)return;
    const today=new Date(time+8*3600000).toISOString().slice(0,10);
    const kv=env.COFFEE_PUSH;
    let cursor,counts,failed=0;
    do{
        const page=await kv.list({prefix:'device:',cursor});
        for(const {name} of page.keys){
            const sent='sent:'+today+':'+name;
            if(await kv.get(sent))continue;
            const sub=await kv.get(name,'json');
            if(!sub)continue;
            counts??=await load(env,today);
            if(!counts.due&&!counts.tomorrow)return;
            try{
                const status=await deliver(env,sub,counts);
                if(status===404||status===410)await kv.delete(name);
                else if(status>=200&&status<300)await kv.put(sent,'1',{expirationTtl:172800});
                else failed++;
            }catch{failed++;}
        }
        cursor=page.list_complete?null:page.cursor;
    }while(cursor);
    if(failed)throw Error('push delivery incomplete');
}
