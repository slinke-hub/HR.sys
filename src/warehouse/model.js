export const tabs=['Overview','Inventory','Orders','Cycle counts','Labels'];
export const special=code=>code==='A'||code==='QC-HOLD';
export const remaining=l=>l.qty_scanned_out-l.qty_scanned_in-l.qty_missing;
export const versionOf=row=>row?.id?{id:row.id,version:row.version}:{};
export const sum=(rows,get)=>rows.reduce((a,row)=>a+get(row),0);
export const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
// Categories belong to the item's storage zone, even while its stock is staged or out.
function categoryTotals(categories,items){
    const key=(zone,name)=>zone+':'+name.trim().toLowerCase();
    const totals=new Map(categories.map(c=>[key(c.zone_id,c.name),{...c,itemCount:0,unitCount:0}]));
    for(const i of items){
        const category=totals.get(key(i.zone_id,i.category));
        if(category){
            category.itemCount++;
            category.unitCount+=i.quantity_total;
        }
    }
    return [...totals.values()];
}
export function model(data) {
    const zones=data.zones||[], orders=data.orders||[], people=data.people||[], counts=data.counts||[];
    const items=(data.items||[]).map(i=>({...i,staged:0,out:0,reserved:0}));
    const byId=new Map(items.map(i=>[i.id,i]));
    for(const order of orders) for(const l of order.lines) {
        const i=byId.get(l.equipment_id);
        if(!i) continue;
        if(order.status==='picking'){
            i.staged+=l.qty_scanned_out;
            i.reserved+=l.qty_requested-l.qty_scanned_out;
        } else i.out+=remaining(l);
    }
    for(const i of items) {
        i.free=i.quantity_available-i.reserved;
        i.zone=zones.find(z=>z.id===i.zone_id);
        i.states={ready:i.quantity_available,in_use:i.out+i.staged,damaged:i.damaged,under_repair:i.repairing,missing:i.missing};
    }
    const qty=(z,i)=>z.code==='A'?i.staged:z.code==='QC-HOLD'?i.damaged+i.repairing:z.id===i.zone_id?i.quantity_available:0;
    const inside=(z,i)=>z.id===i.zone_id||qty(z,i)>0;
    return {admin:data.admin===true,categories:categoryTotals(data.categories||[],items),zones,items,orders,counts,people,byId,manage:data.manage===true,inside,qty};
}
export function route(order,byId){
    const groups={};
    for(const line of order.lines){
        const item=byId.get(line.equipment_id);
        const code=item?.zone.code||'—';
        (groups[code]??=[]).push({...line,item});
    }
    return Object.keys(groups).sort().map(code=>[code,groups[code].sort((a,b)=>
        (a.item?.location_code||'').localeCompare(b.item?.location_code||'',undefined,{numeric:true}))]);
}
export function location(code,aisle,bay,level) {
    return [code,String(aisle).padStart(2,'0'),bay.toUpperCase(),level].join('-');
}
