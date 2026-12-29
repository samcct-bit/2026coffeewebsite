import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import worker from '../src/index.js';
import {manage,daily} from '../src/push.js';
import {reminders} from '../src/reminders.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('push requires admin, rejects non-provider URLs',async()=>{
    const r=await worker.fetch(new Request('https://example.org/push',{method:'POST',headers:{Origin:'https://2026coffeewebsite.vercel.app'}}),{});
    assert.equal(r.status,401);
    await assert.rejects(manage({},{action:'enable',subscription:{endpoint:'https://example.org/hello',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}}}),{status:400});
});
test('tomorrow, due, overdue, locked, unscheduled, adopted',async()=>{
    const r={signature:'a',roastDate:'2026-12-25',restDays:1};
    const result=await reminders({},'2026-12-26',async()=>[r,{...r,restDays:0},{...r,restDays:2},{...r,locked:'a'},{...r,adopted:'yes'},{...r,restDays:''}]);
    assert.deepEqual(result,{due:2,tomorrow:1});
});
test('encrypted opt-in, device deduplication, expiry and disable',async t=>{
    const store=new Map(), kv={
        put:(k,v)=>store.set(k,v),get:(k,type)=>type==='json'?JSON.parse(store.get(k)):store.get(k),
        delete:k=>store.delete(k),list:({prefix})=>({keys:[...store.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})
    };
    const pair=createECDH('prime256v1'),publicKey=pair.generateKeys('base64url');
    const privateKey=Buffer.from(pair.getPrivateKey().toString('hex').padStart(64,'0'),'hex').toString('base64url');
    const env={COFFEE_PUSH:kv,REMINDER_AUTH_KEY:'test',PUSH_KEYS:JSON.stringify({publicKey,privateKey})};
    assert.deepEqual(await manage({},{action:'ready'}),{ready:false});
    const subscription={endpoint:'https://web.push.apple.com/example',keys:{p256dh:createECDH('prime256v1').generateKeys('base64url'),auth:randomBytes(16).toString('base64url')}};
    const original=global.fetch;t.after(()=>global.fetch=original);
    global.fetch=async(url,options)=>{
        assert.equal(url,subscription.endpoint);
        assert.equal(options.headers['content-encoding'],'aes128gcm');
        assert.equal(options.redirect,'error');
        assert.equal(options.body.byteLength,4096);
        return new Response(null,{status:201});
    };
    assert.deepEqual(await manage(env,{action:'key'}),{publicKey});
    await manage(env,{action:'enable',subscription});
    assert.equal((await manage(env,{action:'status',subscription})).enabled,true);
    let sent=0;
    const run=(day,code)=>daily(env,Date.parse(day),async()=>({due:1,tomorrow:2}),async()=>{sent++;return code;});
    await run('2027-01-01',201);await run('2027-01-01',201);
    assert.equal(sent,1);
    await run('2027-01-02',410);
    assert.equal((await manage(env,{action:'status',subscription})).enabled,false);
    await manage(env,{action:'enable',subscription});
    await manage(env,{action:'disable',subscription});
    assert.equal((await manage(env,{action:'status',subscription})).enabled,false);
});
test('phone notification shows only counts and opens the correct list',()=>{
    const handlers={};let note,url;
    const self={addEventListener:(k,fn)=>handlers[k]=fn,registration:{showNotification:(_,opts)=>note=opts},clients:{openWindow:link=>url=link}};
    vm.runInNewContext(readFileSync(new URL('../../coffee-sw.js',import.meta.url),'utf8'),{self});
    for(const due of [0,2]){
        handlers.push({data:{json:()=>({due,tomorrow:1,secret:'private'})},waitUntil(){}});
        assert.doesNotMatch(note.body,/private/);
        handlers.notificationclick({notification:{...note,close(){}},waitUntil(){}});
        assert.equal(url,'/roast_db.html#'+(due?'due':'rest'));
    }
});
