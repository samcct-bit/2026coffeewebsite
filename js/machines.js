export const machines=Object.freeze({
    rubasse:'盧貝斯 1.2kg 近紅外線',
    yang:'楊家0.5kg半熱風',
    tank:'Tank200電熱',
    black:'黑武士0.5kg V3版電熱'
});
export function machineKey(value){
    const s=String(value||'').normalize('NFKC').toLowerCase().replace(/[\s_-]/g,'').replaceAll('公斤','kg');
    if(/^盧貝[斯思]1\.2kg近紅外線$/.test(s))return 'rubasse';
    if(/^楊家(半熱風0\.5kg|0\.5kg半熱風)$/.test(s))return 'yang';
    if(/^tank200(電熱)?$/.test(s))return 'tank';
    if(/^黑武士0\.5kgv3版?電熱$/.test(s))return 'black';
    return 'legacy'+encodeURIComponent(s||'未提供');
}
export const slotKey=(machine,id)=>machineKey(machine)+':r_'+id;
export const maxFor=(slots,machine)=>Object.entries(slots).reduce((n,[key,v])=>
    key.startsWith(machineKey(machine)+':r_')&&Number.isInteger(v)?Math.max(n,v):n,0);
export function machineOptions(select,all=false){
    select.replaceChildren();
    if(all)select.add(new Option('全部烘豆機',''));
    for(const name of Object.values(machines))select.add(new Option(name,name));
}
