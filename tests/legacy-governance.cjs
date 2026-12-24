// One-time migration of the audited legacy cohort. Default is emulator only.
const {read,base,client,hash,canonical,rules}=require('./coffee-backup.cjs');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const localBase='projects/demo-coffee-security/databases/(default)/documents';
const str=stringValue=>({stringValue});
const map=fields=>({mapValue:{fields}});
const create=(name,fields)=>({update:{name,fields},currentDocument:{exists:false}});
const byContent=v=>hash(canonical(v));
async function local(suffix,body){
    const r=await fetch('http://127.0.0.1:8080/v1/'+localBase+suffix,{method:'POST',
        headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok)throw Error('Emulator HTTP '+r.status);
    return r.json();
}
async function get(call,names){
    const results=new Map();
    for(let i=0;i<names.length;i+=40){
        for(const r of await call(':batchGet',{documents:names.slice(i,i+40)})){
            results.set(r.found?.name||r.missing,r.found||null);
        }
    }
    assert.equal(results.size,names.length);
    return results;
}
function verify(map,expected){
    for(const [name,fields] of expected){
        assert.ok(map.has(name));
        assert.equal(byContent(map.get(name)?.fields??null),byContent(fields),'Document content mismatch');
    }
}
async function run(){
    const [file,mode]=process.argv.slice(2);
    const backup=read(file), live=mode==='--apply', check=mode==='--verify';
    assert.ok(!mode || live || check);
    const limit=live||check?base:localBase;
    const call=live||check?await client():local;
    const original=backup.docs.map(d=>({...d,name:limit+d.name.slice(base.length)}));
    const before=new Map(original.map(d=>[d.name,d.fields]));
    const stamp=byContent({backup,script:fs.readFileSync(__filename,'utf8').replaceAll('\r','')});
    if(live){
        assert.equal(fs.readFileSync(file+'.verified','utf8'),stamp);
        assert.equal(byContent(await rules(call)),byContent(backup.rules));
    }
    if(!live&&!check){
        assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
        for(let i=0;i<original.length;i+=20){
            await local(':commit',{writes:original.slice(i,i+20).map(d=>create(d.name,d.fields))});
        }
    }
    const current=await get(call,[...before.keys()]);
    if(!check){
        verify(current,before);
        console.log('Backup round trip verified',original.length);
        if(live)for(const d of original)assert.equal(current.get(d.name).updateTime,d.updateTime);
    }
    const {PUBLIC_FIELDS}=await import('../js/publication_model.js');
    const {eligible}=await import('../js/catalogue.js');
    const after=new Map(before),groups=[],stats={published:0,missing:0,failed:0};
    const version='legacy-'+stamp.slice(0,22);
    for(const d of original.filter(d=>d.name.startsWith(limit+'/coffee_roasts/'))){
        const id=d.name.split('/').pop(),f=d.fields;
        assert.match(id,/^[a-zA-Z0-9_-]{1,180}$/);
        assert.equal(f.id.stringValue,id);
        assert.ok(!f.publicationRevision);
        const beanName=f.beanName.stringValue,status=f.status?.stringValue||'';
        const kind=!beanName.trim()?'missing':/Failed/i.test(status)?'failed':'published';
        assert.equal(eligible({beanName,status}),kind==='published');
        stats[kind]++;
        const marker=limit+'/coffee_publication_history/'+id;
        const archivedAt={timestampValue:backup.readTime};
        const revision={integerValue:'0'};
        const writes=[create(marker,{version:str(version),legacyCategory:str(kind),roastDate:f.roastDate}),
            create(marker+'/versions/'+version,{record:map(f),archivedAt,archivedBy:str('coffee-site-admin'),
                action:str('migration'),publicationRevision:revision})];
        const currentDocument={updateTime:current.get(d.name)?.updateTime};
        if(kind==='published'){
            const fields=Object.fromEntries(PUBLIC_FIELDS.filter(k=>f[k]).map(k=>[k,f[k]]));
            assert.ok(JSON.parse(fields.rorDatapointsJson.stringValue).length);
            writes.push(create(limit+'/coffee_roast_drafts/'+id,{
                status:str('published'),source:str('legacy'),draftVersion:str(version),basePublishedRevision:revision,
                payload:map(f),publishedPayload:map(f),updatedAt:archivedAt,updatedBy:str('coffee-site-admin')}));
            writes.push({update:{name:d.name,fields},currentDocument});
        }else writes.push({delete:d.name,currentDocument});
        for(const w of writes)after.set(w.delete||w.update.name,w.update?.fields??null);
        groups.push(writes);
    }
    assert.deepEqual(stats,{published:63,missing:382,failed:1});
    console.log(stats);
    if(!check){
        // Preflight collisions across all targets before the first commit.
        const added=[...after.keys()].filter(k=>!before.has(k));
        for(const existing of (await get(call,added)).values())assert.ok(!existing);
        for(let i=0;i<groups.length;i+=80){
            // Source update-time and create-only targets make each move atomic and conflict-safe.
            await call(':commit',{writes:groups.slice(i,i+80).flat()});
            console.log('Migrated',Math.min(i+80,groups.length));
        }
    }
    verify(await get(call,[...after.keys()]),after);
    console.log('Verified all active, archived and removed paths',after.size);
    if(!live&&!check)fs.writeFileSync(file+'.verified',stamp);
}
run().catch(e=>{console.error(e.message,e.stack?.split('\n').filter(l=>l.includes('at ')).slice(0,3));process.exitCode=1});
