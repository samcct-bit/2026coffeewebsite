// Windows maintenance CLI. Run with Node 24 and a signed-in Firebase CLI.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const project='my-teaching-tools-01';
const base='projects/'+project+'/databases/(default)/documents';
const roots=['coffee_roasts','coffee_roast_drafts','coffee_catalogue','coffee_publication_history','coffee_draft_history','coffee_legacy'];
const folder=path.join(process.env.USERPROFILE,'CoffeeBackups');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const canonical=v=>JSON.stringify(v,(_,o)=>o && typeof o==='object'&&!Array.isArray(o)?Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])):o);
async function client(){
    const auth=require(process.env.APPDATA+'/npm/node_modules/firebase-tools/lib/auth.js');
    const account=auth.getGlobalDefaultAccount();
    if(!account)throw Error('Firebase CLI login required');
    const token=(await auth.getAccessToken(account.tokens.refresh_token,['https://www.googleapis.com/auth/cloud-platform'])).access_token;
    return async (suffix='',body,service='https://firestore.googleapis.com/v1/'+base)=>{
        for(let i=0;i<5;i++){
            try {
                const r=await fetch(service+suffix,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
                    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
                if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.json()).error?.status);
                return await r.json();
            }catch(e){
                if(i===4||suffix===':commit'||/HTTP 40/.test(e.message))throw e;
                await new Promise(resolve=>setTimeout(resolve,500*(i+1)));
            }
        }
    };
}
async function rules(call){
    const url='https://firebaserules.googleapis.com/v1/';
    const release=await call('projects/'+project+'/releases/cloud.firestore',null,url);
    return (await call(release.rulesetName,null,url)).source.files;
}
async function snapshot(call){
    const anchor=await call(':batchGet',{documents:[base+'/coffee_roasts/roast_003']});
    const readTime=anchor[0].readTime;
    if(!readTime)throw Error('No snapshot time');
    const docs=[],counts={};
    const names=async parent=>{
        let pageToken,all=[];
        do {
            const page=await call(parent+':listCollectionIds',{readTime,pageSize:1000,pageToken});
            all.push(...(page.collectionIds||[]));pageToken=page.nextPageToken;
        }while(pageToken);
        return all;
    };
    const active=(await names('')).filter(k=>k.startsWith('coffee_'));
    if(active.some(k=>!roots.includes(k)))throw Error('Unrecognized coffee collection');
    const queue=roots.map(k=>'/'+k);
    const encode=p=>p.split('/').map(encodeURIComponent).join('/');
    async function scan(collection){
        let pageToken;
        do {
            const q=new URLSearchParams({pageSize:'250',showMissing:'true',readTime});
            if(pageToken)q.set('pageToken',pageToken);
            const result=await call(encode(collection)+'?'+q);
            for(const d of result.documents||[]){
                if(d.updateTime){
                    docs.push(d);
                    const key=d.name.split('/').at(-2);
                    counts[key]=(counts[key]||0)+1;
                }
                queue.push(d.name.slice(base.length));
            }
            pageToken=result.nextPageToken;
        }while(pageToken);
    }
    while(queue.length){
        const work=queue.splice(0,10);
        await Promise.all(work.map(async item=>{
            if(item.split('/').length%2===0)await scan(item);
            else for(const child of await names(encode(item)))queue.push(item+'/'+child);
        }));
    }
    if(!counts.coffee_roasts)throw Error('Expected public records');
    return {project,readTime,counts,docs,rules:await rules(call)};
}
function read(file){
    const bytes=fs.readFileSync(file);
    if(hash(bytes)!==fs.readFileSync(file+'.sha256','utf8').trim())throw Error('Checksum mismatch');
    const data=JSON.parse(bytes);
    if(data.project!==project||data.docs.some(d=>!roots.some(k=>d.name.startsWith(base+'/'+k+'/'))))throw Error('Invalid scope');
    return data;
}
async function backup(){
    const data=await snapshot(await client());
    const file=path.join(folder,'coffee-'+data.readTime.replace(/\D/g,'')+'.json');
    const bytes=JSON.stringify(data);
    fs.writeFileSync(file,bytes,{flag:'wx'});
    fs.writeFileSync(file+'.sha256',hash(bytes),{flag:'wx'});
    const copy=read(file);
    console.log(file,copy.counts,'rules identical',copy.rules[0].content.replaceAll('\r','').trim()===fs.readFileSync('firestore.rules','utf8').replaceAll('\r','').trim());
}
module.exports={client,read,base,canonical,hash,roots,rules};
if(require.main===module)backup().catch(e=>{console.error(e.message);process.exitCode=1});
