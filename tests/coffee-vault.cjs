// Only ciphertext is staged for the sync client. The recovery key never leaves the private folder.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const z=require('node:zlib');
const folder=path.join(process.env.USERPROFILE,'CoffeeBackups');
const keyFile=path.join(folder,'coffee-recovery-v1.key');
const marker=path.join(folder,'enable-onedrive');
const google=path.join(folder,'google-drive.json');
const magic=Buffer.from('COFFEE01');
const local=path.join(folder,'Encrypted');
const namePattern=/^coffee-\d{14,24}\.json$/;

function keyFrom(file){
    const key=fs.readFileSync(file);
    if(key.length!==32)throw Error('Invalid recovery key');
    return key;
}
function seal(bytes,key){
    const nonce=crypto.randomBytes(12);
    const cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);
    cipher.setAAD(magic);
    const body=Buffer.concat([cipher.update(z.gzipSync(bytes)),cipher.final()]);
    return Buffer.concat([magic,nonce,cipher.getAuthTag(),body]);
}
function open(bytes,key){
    if(bytes.length<37||!bytes.subarray(0,8).equals(magic))throw Error('Invalid archive');
    const cipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(8,20));
    cipher.setAAD(magic);
    cipher.setAuthTag(bytes.subarray(20,36));
    return z.gunzipSync(Buffer.concat([cipher.update(bytes.subarray(36)),cipher.final()]),{maxOutputLength:512*1024*1024});
}
function writeChecked(file,bytes,key){
    if(!fs.existsSync(file)){
        const tmp=file+'.'+crypto.randomUUID()+'.partial';
        fs.writeFileSync(tmp,seal(bytes,key),{flag:'wx',mode:0o600});
        if(!open(fs.readFileSync(tmp),key).equals(bytes))throw Error('Verification failed');
        fs.renameSync(tmp,file);
    }
    if(!open(fs.readFileSync(file),key).equals(bytes))throw Error('Archive content mismatch');
}
function syncFolder(){
    const drive=process.env.OneDrive;
    if(!drive||!path.isAbsolute(drive)||!fs.statSync(drive).isDirectory())throw Error('OneDrive unavailable');
    const dir=path.join(drive,'CoffeeBackups-Encrypted');
    if(!fs.existsSync(dir))fs.mkdirSync(dir);
    if(fs.lstatSync(dir).isSymbolicLink())throw Error('Unexpected sync folder link');
    return dir;
}
function googleFolder(dir){
    if(!path.isAbsolute(dir)||path.basename(dir)!=='CoffeeBackups-Encrypted'||
       !fs.existsSync(dir)||!fs.lstatSync(dir).isDirectory()||
       fs.realpathSync(dir)===fs.realpathSync(folder))throw Error('Google Drive unavailable');
    return dir;
}
function protect(file){
    const name=path.basename(file);
    if(path.dirname(file)!==folder||!namePattern.test(name))throw Error('Invalid source');
    const {read,hash}=require('./coffee-backup.cjs');
    read(file);
    const bytes=fs.readFileSync(file);
    if(hash(bytes)!==fs.readFileSync(file+'.sha256','utf8').trim())throw Error('Checksum mismatch');
    const key=keyFrom(keyFile);
    if(!fs.existsSync(local))fs.mkdirSync(local,{mode:0o700});
    const target=path.join(local,name+'.enc');
    writeChecked(target,bytes,key);
    if(fs.existsSync(google)){
        const dir=googleFolder(JSON.parse(fs.readFileSync(google,'utf8')).dir);
        const remote=path.join(dir,name+'.enc');
        if(!fs.existsSync(remote))fs.copyFileSync(target,remote,fs.constants.COPYFILE_EXCL);
        if(!fs.readFileSync(remote).equals(fs.readFileSync(target)))throw Error('Google Drive archive mismatch');
        return 'GOOGLE_DRIVE_STAGED';
    }
    if(fs.existsSync(marker)){
        const remote=path.join(syncFolder(),name+'.enc');
        writeChecked(remote,bytes,key);
        return 'ONEDRIVE_STAGED';
    }
    return 'LOCAL_ENCRYPTED';
}
function recover(file,keyPath=keyFile){
    const bytes=open(fs.readFileSync(file),keyFrom(keyPath));
    const data=JSON.parse(bytes);
    const {roots,base}=require('./coffee-backup.cjs');
    if(data.project!=='my-teaching-tools-01'||!data.docs?.length||
        data.docs.some(d=>!roots.some(r=>d.name.startsWith(base+'/'+r+'/'))))throw Error('Unexpected dataset');
    return data;
}
function report(error){
    const reason=error.code==='ENOSPC'?'磁碟空間不足':/HTTP 40[13]|login required/.test(error.message)?'請檢查 Firebase 登入':
        /OneDrive|Google Drive/.test(error.message)?'請檢查雲端硬碟連線及資料夾':'請檢查網路、儲存空間、復原金鑰及 daily.log';
    console.error('Coffee backup failed',reason);
    if(process.platform==='win32'){
        // The message contains fixed strings only. No sync path, private data or access token.
        const script="(New-Object -ComObject WScript.Shell).Popup('咖啡網站備份未完成。"+reason+"。',60,'Coffee Backup',48)";
        const child=require('node:child_process').spawn('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',
            Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,detached:true,stdio:'ignore'});
        child.on('error',()=>console.error('Notification unavailable'));child.unref();
    }
}
module.exports={seal,open,writeChecked,protect,recover,report};
if(require.main===module){
    const [cmd,file,key]=process.argv.slice(2);
    if(cmd==='init'){
        if(fs.existsSync(local)||fs.existsSync(marker)||fs.existsSync(google))throw Error('Existing installation. Restore original key.');
        fs.writeFileSync(keyFile,crypto.randomBytes(32),{flag:'wx',mode:0o600});
        console.log('Recovery key created in private backup folder. Keep a separate offline copy.');
    }else if(cmd==='enable-google-drive'){
        if(fs.existsSync(marker))throw Error('OneDrive already configured');
        keyFrom(keyFile);
        fs.writeFileSync(google,JSON.stringify({dir:googleFolder(file)}),{flag:'wx',mode:0o600});
    }else if(cmd==='enable-onedrive'){
        if(fs.existsSync(google))throw Error('Google Drive already configured');
        keyFrom(keyFile);syncFolder();
        fs.writeFileSync(marker,'ciphertext only',{flag:'wx'});
    }else if(cmd==='protect')console.log(protect(path.resolve(file)));
    else if(cmd==='verify')console.log('Verified documents:',recover(file,key).docs.length);
    else throw Error('Expected init, enable-google-drive, enable-onedrive, protect or verify');
}
