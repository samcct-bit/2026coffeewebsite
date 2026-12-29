import {SignJWT} from 'jose';
import {firebaseSigningKey} from './security.js';
import {schedule} from '../../js/day_plan.js';

async function reader(env){
    const now=Math.floor(Date.now()/1000);
    // Leave clock skew margin inside the rules' five-minute maximum.
    const token=await new SignJWT({uid:'coffee-reminder-reader',claims:{coffeeReminderUntil:now+240}})
        .setProtectedHeader({alg:'RS256',typ:'JWT'}).setIssuer(env.FIREBASE_CLIENT_EMAIL).setSubject(env.FIREBASE_CLIENT_EMAIL)
        .setAudience('https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit')
        .setIssuedAt(now).setExpirationTime(now+300).sign(await firebaseSigningKey(env));
    const auth=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key='+env.REMINDER_AUTH_KEY,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,returnSecureToken:true})});
    if(!auth.ok)throw Error('reminder authentication '+auth.status);
    const {idToken}=await auth.json();
    return async (path,fields)=>{
        const url=new URL('https://firestore.googleapis.com/v1/projects/'+env.FIREBASE_PROJECT_ID+'/databases/(default)/documents/'+path);
        for(const key of fields)url.searchParams.append('mask.fieldPaths',key);
        url.searchParams.set('pageSize','300');
        const rows=[];
        for(;;){
            const res=await fetch(url,{headers:{Authorization:'Bearer '+idToken}});
            if(!res.ok)throw Error('reminder read '+res.status);
            const page=await res.json();
            for(const doc of page.documents||[])rows.push({...decode(doc.fields),id:doc.name.split('/').pop()});
            if(!page.nextPageToken)return rows;
            url.searchParams.set('pageToken',page.nextPageToken);
        }
    };
}
function decode(fields={}){
    return Object.fromEntries(Object.entries(fields).map(([key,v])=>[key,
        v.integerValue!==undefined?Number(v.integerValue):v.stringValue??null]));
}
export async function reminders(env,today,read){
    read??=await reader(env);
    const records=await read('coffee_reminders',['roastDate','restDays','signature','locked','adopted']);
    const counts={tomorrow:0,due:0};
    for(const r of records){
        if(!r.signature||r.signature===r.locked||r.adopted==='yes'||r.roastDate>today)continue;
        const {left}=schedule(r,today);
        if(left===1)counts.tomorrow++;
        if(left<=0)counts.due++;
    }
    return counts;
}
