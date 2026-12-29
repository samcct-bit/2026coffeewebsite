import {numberOf} from './day_plan.js';
import {validDate} from './cupping_model.js';
import {slotKey,machineKey,maxFor} from './machines.js';

export const highest=slots=>Object.values(slots||{}).reduce((max,n)=>Math.max(max,numberOf({batchNumber:n})),0);

// Each date is a single transaction boundary, including moves between dates.
export function batchSync(db,api){
    const ref=day=>api.doc(db,'coffee_batch_days',day);
    async function seed(day){
        const rows=await api.getDocs(api.query(api.collection(db,'coffee_roast_drafts'),api.where('payload.roastDate','==',day)));
        const slots={};
        for(const row of rows.docs){
            const n=numberOf(row.data().payload);
            if(n)slots[slotKey(row.data().payload.machine,row.id)]=n;
        }
        return slots;
    }
    async function slotsFor(snapshot,day){
        const slots=snapshot.data()?.slots;
        if(!slots||Object.keys(slots).some(k=>k.startsWith('r_')))return seed(day);
        return slots;
    }
    function watchDay(day,notify,machine){
        if(!validDate(day))return ()=>{};
        let active=true,revision=0;
        const stop=api.onSnapshot(ref(day),{includeMetadataChanges:true},async snapshot=>{
            const current=++revision;
            try{
                const slots=await slotsFor(snapshot,day);
                if(active&&current===revision)notify(machine?maxFor(slots,machine):highest(slots),!snapshot.metadata.fromCache,slots);
            }catch{if(active&&current===revision)notify(0,false);}
        },()=>{if(active)notify(0,false);});
        return ()=>{active=false;stop();};
    }
    async function reserve(tx,id,before,after,automatic=false){
        const from=numberOf(before||{})&&before.roastDate;
        const to=numberOf(after||{})&&after.roastDate;
        if(!from&&!to)return;
        const dates=[...new Set([from,to].filter(Boolean))];
        const changes=[];
        for(const date of dates){
            if(!validDate(date))throw Error('請確認烘焙日期');
            const snapshot=await tx.get(ref(date));
            const slots=await slotsFor(snapshot,date);
            if(from===date)delete slots[slotKey(before.machine,id)];
            if(to===date){
                const requested=numberOf(after);
                const machine=machineKey(after.machine);
                const n=automatic?Math.max(requested,maxFor(slots,after.machine)+1):requested;
                if(n>9999)throw Error('今日鍋次已達上限');
                if(Object.entries(slots).some(([key,v])=>key.startsWith(machine+':r_')&&v===n)&&
                    !(from===to&&machineKey(before.machine)===machine&&numberOf(before)===n))
                    throw Error('第 '+n+' 鍋已使用，請調整鍋次或改用自動編號');
                slots[slotKey(after.machine,id)]=n;
                after.batchNumber=n;
            }
            changes.push([ref(date),{slots,updatedAt:api.serverTimestamp()}]);
        }
        for(const [target,data] of changes)tx.set(target,data);
    }
    return {watchDay,reserve};
}
