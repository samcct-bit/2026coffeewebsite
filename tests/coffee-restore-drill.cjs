// Restore only to an empty, isolated local emulator. This command has no production mode.
const {read,base,hash,canonical}=require('./coffee-backup.cjs');
const assert=require('node:assert/strict');
const root='projects/demo-coffee-security/databases/(default)/documents';
async function rest(method,body){
    const r=await fetch('http://127.0.0.1:8080/v1/'+root+':'+method,{
        method:'POST',redirect:'error',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
        body:JSON.stringify(body)
    });
    if(!r.ok)throw Error('Emulator '+r.status);
    return r.json();
}
async function drill(){
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
    const backup=process.argv[2].endsWith('.enc')?
        require('./coffee-vault.cjs').recover(process.argv[2],process.argv[3]):read(process.argv[2]);
    const expected=new Map(backup.docs.map(d=>[root+d.name.slice(base.length),d.fields]));
    assert.equal(expected.size,backup.docs.length);
    const names=[...expected.keys()];
    for(let i=0;i<names.length;i+=15){
        const page=names.slice(i,i+15);
        await rest('commit',{writes:page.map(name=>({update:{name,fields:expected.get(name)},currentDocument:{exists:false}}))});
        const results=await rest('batchGet',{documents:page});
        assert.equal(results.length,page.length);
        for(const {found} of results){
            assert.ok(found && expected.has(found.name));
            assert.equal(hash(canonical(found.fields)),hash(canonical(expected.get(found.name))));
            expected.delete(found.name);
        }
    }
    assert.equal(expected.size,0);
    console.log('Restored and verified',names.length,'documents in demo-coffee-security');
}
drill().catch(e=>{console.error(e.message);process.exitCode=1});
