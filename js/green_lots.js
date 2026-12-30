import {machines,machineKey} from './machines.js';
import {numberOf,newest} from './day_plan.js';
import {groupId} from './catalogue.js';
import {validDate} from './cupping_model.js';

export function codeOf(value){
    return String(value??'').normalize('NFKC').trim().toLowerCase();
}
export const lotId=code=>'lot-'+encodeURIComponent(codeOf(code));
export function lotData(input){
    const result={};
    for(const [key,max] of Object.entries({code:100,bean:240,supplier:100,received:10,note:500})){
        const text=String(input[key]??'').trim();
        if(text.length>max||/[\x00-\x09\x0b-\x1f]/.test(text))throw Error('欄位過長或含無效字元');
        result[key]=text;
    }
    if(!result.bean||!result.code||['-','未知','未提供','無','n/a','未記錄'].includes(codeOf(result.code)))throw Error('請填寫有效的 Lot 與豆名');
    if(result.received&&!validDate(result.received))throw Error('請確認到貨日期');
    return {...result,archived:input.archived===true};
}
export function lotStore({db,api,authenticate}){
    return {
        async list(){
            await authenticate();
            const rows=await api.getDocs(api.collection(db,'coffee_green_lots'));
            return rows.docs.map(d=>d.data()).sort((a,b)=>a.code.localeCompare(b.code,'zh-TW',{numeric:true}));
        },
        async save(input,version=0){
            await authenticate();
            const lot=lotData(input);
            const ref=api.doc(db,'coffee_green_lots',lotId(lot.code));
            await api.runTransaction(db,async tx=>{
                const before=(await tx.get(ref)).data();
                if((before?.version??0)!==version||before&&before.code!==lot.code)
                    throw Error('Lot 已存在或已被修改，請重新載入');
                tx.set(ref,{...lot,version:version+1,updatedAt:api.serverTimestamp()});
            });
        }
    };
}
export function category(row){
    return machines[machineKey(row.machine)]||'待歸類';
}
export function related(a,b){
    if(a.id===b.id)return '';
    const sameBean=a.beanName&&b.beanName&&groupId(a)===groupId(b);
    const lot=codeOf(a.greenLotId);
    if(lot&&lot===codeOf(b.greenLotId))return sameBean?'同 Lot':'同 Lot · 豆名不同';
    return sameBean?'同款 · '+(lot&&codeOf(b.greenLotId)?'不同 Lot':'Lot 未齊'):'';
}
export function planChanges(rows,selected,options){
    const changes=[],occupied=new Map();
    if(!selected.length)throw Error('請先勾選烘焙紀錄');
    if(selected.length>30)throw Error('每次最多 30 鍋');
    const slot=r=>JSON.stringify([r.roastDate,machineKey(r.machine),numberOf(r)]);
    for(const r of rows)if(numberOf(r))occupied.set(slot(r),r.id);
    for(const {row:r,time,batch} of selected){
        const patch={};
        if(r.inboxPending)throw Error('請先完成照片核對');
        if(options.lot){
            if(options.lot.archived)throw Error('此 Lot 已封存');
            if(groupId(r)!==groupId({beanName:options.lot.bean})&&!options.allowOther)
                throw Error('豆名與 Lot 不同，請核對來源後再允許跨名稱指定');
            patch.greenLotId=options.lot.code;
        }
        if(options.clearLot)patch.greenLotId='';
        if(options.machine){
            if(!Object.hasOwn(machines,options.machine))throw Error('設備無效');
            patch.machine=machines[options.machine];
        }
        if(options.normalize&&category(r)!=='待歸類')patch.machine=category(r);
        if(time){
            if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('請核對入豆時間');
            patch.roastTime=time;
        }
        if(batch){
            if(!/^\d{1,4}$/.test(batch)||!Number(batch))throw Error('鍋次須為 1 至 9999');
            patch.batchNumber=Number(batch);
        }
        if(options.rest!=null&&options.rest!==''){
            if(!/^\d{1,2}$/.test(options.rest)||Number(options.rest)>90)throw Error('養豆天數須為 0 至 90');
            patch.restDays=Number(options.rest);
        }
        for(const key of Object.keys(patch))if(patch[key]===r[key])delete patch[key];
        if(!Object.keys(patch).length)continue;
        const updated={...r,...patch};
        if(numberOf(updated)&&slot(updated)!==slot(r)){
            if(occupied.has(slot(updated)))throw Error(r.roastDate+' '+updated.machine+' 第 '+numberOf(updated)+' 鍋已占用');
            occupied.set(slot(updated),r.id);
        }
        if(patch.machine&&!r.originalMachine)updated.originalMachine=r.machine||'未提供';
        changes.push({row:r,patch,updated,lotVersion:options.lot?.version});
    }
    if(!changes.length)throw Error('沒有變動，請選擇補登內容');
    return changes;
}
export function peers(row,rows){
    return rows.filter(r=>related(row,r)).sort((a,b)=>Number(related(row,b).startsWith('同 Lot'))-
        Number(related(row,a).startsWith('同 Lot'))||newest(a,b));
}
