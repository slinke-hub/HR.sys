import {location,special} from './model.js';

const key=name=>name.trim().toLowerCase();

// Each call builds a plan for a single catalog snapshot. Existing items anchor
// the suggestions, but sharing a shelf or choosing another one remains valid.
export function locationPlan(zones,categories=[],items=[]){
    const plans=new Map(zones.filter(z=>!z.deleted_at&&!special(z.code)).map(z=>[z.id,{
        code:z.code,occupied:new Set(),counts:new Map(),suggestions:new Map(),next:0
    }]));
    for(const i of items){
        const p=plans.get(i.zone_id);
        if(!p||i.deleted_at||!i.location_code?.startsWith(p.code+'-'))continue;
        p.occupied.add(i.location_code);
        const name=key(i.category);
        if(!p.counts.has(name))p.counts.set(name,new Map());
        const counts=p.counts.get(name);
        counts.set(i.location_code,(counts.get(i.location_code)||0)+1);
    }
    for(const p of plans.values()){
        for(const [name,counts] of p.counts){
            const preferred=[...counts].sort(([a,x],[b,y])=>y-x||a.localeCompare(b,'en',{numeric:true}))[0];
            p.suggestions.set(name,preferred[0]);
        }
    }
    function suggest(zoneId,category,reserve=true){
        const p=plans.get(zoneId),name=key(category);
        if(!p||!name)return '';
        if(p.suggestions.has(name))return p.suggestions.get(name);
        // Fill bays A..Z in aisle 01, then 02, etc., before the next level.
        for(let i=p.next;i<99*26*99;i++){
            const code=location(p.code,1+Math.floor(i/26)%99,String.fromCharCode(65+i%26),1+Math.floor(i/(26*99)));
            if(p.occupied.has(code))continue;
            // A partially typed name in the form must not consume a shelf.
            if(reserve){
                p.suggestions.set(name,code);
                p.next=i+1;
            }
            return code;
        }
        return '';
    }
    // Reserve suggestions for all saved categories first, independent of input order.
    for(const c of categories)if(!c.deleted_at)suggest(c.zone_id,c.name);
    return suggest;
}

// Only this exact row-local formula is recognized at import. Neither the cached
// value nor a user-edited reference sheet is trusted for the actual location.
export function locationFormula(n){
    const literal='SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(F'+n+',"~","~~"),"*","~*"),"?","~?")';
    return 'IF(OR(LEN(E'+n+')<>1,F'+n+'=""),"",IFERROR(VLOOKUP('+literal+',INDIRECT("WH_Map_"&E'+n+'),4,FALSE),""))';
}
