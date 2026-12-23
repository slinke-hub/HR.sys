import {locationPlan,locationFormula} from './locations.mjs';
import {location,special} from './model.js';

const legacyHeaders=[
    "SKU / barcode\nرمز الصنف",
    "English name\nالاسم بالإنجليزية",
    "Arabic name\nالاسم بالعربية",
    "Category\nالفئة",
    "Location code\nرمز الموقع",
    "Quantity\nالكمية",
    "Slots per unit\nأماكن التخزين لكل وحدة",
    "Notes (optional)\nملاحظات اختيارية"
];
export const headers=[...legacyHeaders.slice(0,3),'Zone\nالمنطقة',...legacyHeaders.slice(3)];
const normalize=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const digits=s=>s.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
const nonempty=c=>c&&(c.f!=null||c.F||c.t==='e'||String(c.v??'').trim()!=='');
const badType=c=>c&&(c.f!=null||c.F||!['s','n','str','z'].includes(c.t));
export const maxBytes=2*1024*1024;

// Enforce bounded workbook sizes before asking the shared Excel reader to expand the archive.
function boundedXlsx(bytes){
    if(bytes.byteLength>maxBytes||bytes.byteLength<22)return false;
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
    const end=bytes.length-22;
    if(u32(0)!==0x04034b50||u32(end)!==0x06054b50||u16(end+10)>256)return false;
    let pos=u32(end+16),size=0;
    for(let i=0;i<u16(end+10);i++){
        if(pos+46>end||u32(pos)!==0x02014b50)return false;
        size+=u32(pos+24);
        if(size>12*1024*1024)return false;
        pos+=46+u16(pos+28)+u16(pos+30)+u16(pos+32);
    }
    return pos===end;
}

export function readInventory(X,buffer,zones,categories=[],items=[]){
    const fail=message=>({message,rows:[],errors:[]});
    if(!X)return fail('Excel is unavailable. Reload and try again.');
    if(!boundedXlsx(new Uint8Array(buffer)))return fail('Use a standard .xlsx file up to 2 MB.');
    let book;
    try{
        book=X.read(buffer,{type:'array',sheets:0,cellDates:true,cellFormula:true,cellHTML:false,bookVBA:true});
    }catch{return fail('Could not read this workbook. Save a fresh .xlsx copy.')}
    // The reference sheet never supplies data or permissions to the importer.
    const paired=book.SheetNames.length===2&&book.SheetNames[0]==='Inventory'&&book.SheetNames[1]==='Zones';
    if((book.SheetNames.length!==1&&!paired)||book.vbaraw)return fail('Use Inventory and its Zones sheet, or a single worksheet without macros.');
    const sheet=book.Sheets[book.SheetNames[0]];
    if(!sheet||!sheet['!ref'])return fail('No equipment rows found.');
    const cell=(r,c)=>sheet[X.utils.encode_col(c)+r];
    const matches=(fields,r,c)=>fields.every((label,i)=>{
        const h=cell(r,c+i);
        return !badType(h)&&[label,...label.split('\n')].some(s=>normalize(s)===normalize(h?.v));
    });
    const fields=[headers,legacyHeaders].find(h=>matches(h,6,1)||matches(h,1,0));
    if(!fields)return fail('Keep the inventory headers in their original order.');
    const full=matches(fields,6,1),first=full?7:2,start=full?1:0;
    const hasZone=fields===headers;
    const automatic=(c,n)=>hasZone&&full&&n>=first&&!!c?.f&&c.f===locationFormula(n);
    const rowNumbers=new Set();
    for(const key of Object.keys(sheet)){
        if(key.startsWith('!')||!nonempty(sheet[key]))continue;
        const {r,c}=X.utils.decode_cell(key);
        if(r+1<first-1)continue;
        if(c===start+5&&automatic(sheet[key],r+1))continue;
        if(c<start||c>=start+fields.length)return fail('Remove data outside the inventory columns.');
        if(r+1>=first)rowNumbers.add(r+1);
    }
    if(rowNumbers.size>500)return fail('Import up to 500 items at a time.');
    if(!rowNumbers.size)return fail('No equipment rows found.');
    const homes=new Map(zones.filter(z=>!z.deleted_at&&!special(z.code)).map(z=>[z.code,z.id]));
    const suggest=locationPlan(zones,categories,items);
    const rows=[],errors=[];
    for(const number of [...rowNumbers].sort((a,b)=>a-b)){
        const issue=(i,message)=>errors.push({address:X.utils.encode_col(start+i)+number,message});
        const cells=fields.map((_,i)=>cell(number,start+i));
        const values=cells.map((c,i)=>{
            if(i===5&&automatic(c,number))return '';
            if(badType(c))issue(i,'Use plain values without formulas, dates or Excel errors.');
            return String(c?.v??'').trim();
        });
        const [raw,name_en,name_ar]=values;
        const categoryColumn=hasZone?4:3;
        const [category,place,quantity,slots,notes]=values.slice(categoryColumn);
        const zone=hasZone?values[3].toUpperCase():null;
        if(raw)issue(0,'Leave the SKU blank. A code is generated on save.');
        for(const i of [1,2,categoryColumn])if(!values[i]||values[i].length>80)issue(i,'Enter 1 to 80 characters.');
        if(notes.length>1000)issue(categoryColumn+4,'Notes can contain up to 1,000 characters.');
        if(hasZone&&!homes.has(zone))issue(3,'Choose an active storage zone.');
        const code=hasZone&&!place?suggest(homes.get(zone),category):digits(place.toUpperCase());
        const address=hasZone&&/^\d/.test(code)?zone+'-'+code:code;
        const match=/^([A-Z])-(\d{1,2})-([A-Z])-(\d{1,2})$/.exec(address);
        if(!match||!homes.has(match[1]))issue(categoryColumn+1,'Use an active storage location such as C-02-B-1.');
        else if(hasZone&&match[1]!==zone)issue(categoryColumn+1,'The location must match the selected zone.');
        const qty=digits(quantity),units=digits(slots||'1');
        if(!/^\d+$/.test(qty)||Number(qty)>1000000)issue(categoryColumn+2,'Enter a whole number from 0 to 1,000,000.');
        if(!/^\d+$/.test(units)||Number(units)<1||Number(units)>10000)issue(categoryColumn+3,'Enter a whole number from 1 to 10,000.');
        rows.push({number,item:{name_en,name_ar,category,zone_id:homes.get(match?.[1]),
            location_code:match?location(...match.slice(1)):place,quantity_total:Number(qty),slots_per_unit:Number(units),notes}});
    }
    return {rows,errors};
}
