const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {seal,open,writeChecked}=require('./coffee-vault.cjs');
for(const provider of ['google-drive','onedrive'])test(provider+' 同步目錄只含密文，重試不改寫，未掛載回報失敗',t=>{
    const {spawnSync}=require('node:child_process');
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),'coffee-sync-'));
    const local=path.join(temp,'CoffeeBackups'),drive=path.join(temp,'mock-drive');
    fs.mkdirSync(local);fs.mkdirSync(drive);
    const source=path.join(local,'coffee-20261229150732363857.json');
    const data=JSON.stringify({project:'my-teaching-tools-01',docs:[{name:'projects/my-teaching-tools-01/databases/(default)/documents/coffee_roasts/test'}]});
    fs.writeFileSync(source,data);
    fs.writeFileSync(source+'.sha256',require('node:crypto').createHash('sha256').update(data).digest('hex'));
    function run(...args){
        return spawnSync(process.execPath,[require.resolve('./coffee-vault.cjs'),...args],{
            env:{...process.env,USERPROFILE:temp,OneDrive:drive},encoding:'utf8'});
    }
    const target=path.join(drive,'CoffeeBackups-Encrypted'),name=path.basename(source)+'.enc';
    t.after(()=>{
        for(const file of [source,source+'.sha256',path.join(local,'coffee-recovery-v1.key'),path.join(local,'enable-onedrive'),path.join(local,'google-drive.json'),
            path.join(local,'Encrypted',name),path.join(target,name)])if(fs.existsSync(file))fs.unlinkSync(file);
        for(const dir of [target,drive,path.join(local,'Encrypted'),local,temp])if(fs.existsSync(dir))fs.rmdirSync(dir);
    });
    assert.equal(run('init').status,0);
    assert.equal(run('init').status,1);
    assert.equal(run('protect',source).status,0);
    assert.deepEqual(fs.readdirSync(drive),[]);
    if(provider==='google-drive'){
        assert.notEqual(run('enable-google-drive',target).status,0);
        fs.mkdirSync(target);
        assert.equal(run('enable-google-drive',target).status,0);
        assert.notEqual(run('enable-onedrive').status,0);
    }else assert.equal(run('enable-onedrive').status,0);
    assert.match(run('protect',source).stdout,provider==='google-drive'?/GOOGLE_DRIVE_STAGED/:/ONEDRIVE_STAGED/);
    const archive=path.join(target,name),bytes=fs.readFileSync(archive);
    assert.equal(run('protect',source).status,0);
    assert.deepEqual(fs.readdirSync(target),[name]);
    assert.deepEqual(fs.readFileSync(archive),bytes);
    if(provider==='google-drive')assert.deepEqual(bytes,fs.readFileSync(path.join(local,'Encrypted',name)));
    assert.match(run('verify',archive).stdout,/Verified documents: 1/);
    fs.unlinkSync(archive);fs.rmdirSync(target);fs.rmdirSync(drive);
    assert.notEqual(run('protect',source).status,0);
    assert.ok(fs.existsSync(path.join(local,'Encrypted',name)));
});
test('加密備份可復原，每次密文不同，拒絕錯誤金鑰、截斷與竄改',()=>{
    const key=randomBytes(32),source=Buffer.from('私人烘焙紀錄'.repeat(400));
    const blob=seal(source,key);
    assert.notDeepEqual(blob,seal(source,key));
    assert.deepEqual(open(blob,key),source);
    assert.throws(()=>open(blob,randomBytes(32)));
    assert.throws(()=>open(blob.subarray(0,-1),key));
    for(const pos of [0,8,20,36]){
        const changed=Buffer.from(blob);changed[pos]^=1;
        assert.throws(()=>open(changed,key));
    }
});
test('備份重試可驗證既有檔，不覆寫不同內容',t=>{
    const folder=fs.mkdtempSync(path.join(os.tmpdir(),'coffee-vault-'));
    const file=path.join(folder,'test.enc'),key=randomBytes(32),data=randomBytes(1000);
    t.after(()=>{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(folder);});
    writeChecked(file,data,key);
    writeChecked(file,data,key);
    assert.throws(()=>writeChecked(file,randomBytes(64),key));
    assert.deepEqual(open(fs.readFileSync(file),key),data);
});
