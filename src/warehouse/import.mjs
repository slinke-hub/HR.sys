import {location,special} from './model.js';

const headers=[
    "SKU / barcode\nرمز الصنف",
    "English name\nالاسم بالإنجليزية",
    "Arabic name\nالاسم بالعربية",
    "Category\nالفئة",
    "Location code\nرمز الموقع",
    "Quantity\nالكمية",
    "Slots per unit\nأماكن التخزين لكل وحدة",
    "Notes (optional)\nملاحظات اختيارية"
];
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

export function readInventory(X,buffer,zones,items){
    const fail=message=>({message,rows:[],errors:[]});
    if(!X)return fail('Excel is unavailable. Reload and try again.');
    if(!boundedXlsx(new Uint8Array(buffer)))return fail('Use a standard .xlsx file up to 2 MB.');
    let book;
    try{
        book=X.read(buffer,{type:'array',sheets:0,cellDates:true,cellFormula:true,cellHTML:false,bookVBA:true});
    }catch{return fail('Could not read this workbook. Save a fresh .xlsx copy.')}
    if(book.SheetNames.length!==1||book.vbaraw)return fail('Use one worksheet without macros.');
    const sheet=book.Sheets[book.SheetNames[0]];
    if(!sheet||!sheet['!ref'])return fail('No equipment rows found.');
    const cell=(r,c)=>sheet[X.utils.encode_col(c)+r];
    const matches=(r,c)=>headers.every((label,i)=>{
        const h=cell(r,c+i);
        return !badType(h)&&[label,...label.split('\n')].some(s=>normalize(s)===normalize(h?.v));
    });
    // Accept the bilingual download or a plain export with the same columns in row 1.
    const full=matches(6,1),first=full?7:2,start=full?1:0;
    if(!full&&!matches(1,0))return fail('Keep all eight template headers in their original order.');
    const rowNumbers=new Set();
    for(const key of Object.keys(sheet)){
        if(key.startsWith('!')||!nonempty(sheet[key]))continue;
        const {r,c}=X.utils.decode_cell(key);
        if(r+1<first-1)continue;
        if(c<start||c>=start+headers.length)return fail('Remove data outside the eight inventory columns.');
        if(r+1>=first)rowNumbers.add(r+1);
    }
    if(rowNumbers.size>500)return fail('Import up to 500 items at a time.');
    if(!rowNumbers.size)return fail('No equipment rows found.');
    const existing=new Set(items.map(i=>i.sku_barcode)),seen=new Map();
    const homes=new Map(zones.filter(z=>!special(z.code)).map(z=>[z.code,z.id]));
    const rows=[],errors=[];
    for(const number of [...rowNumbers].sort((a,b)=>a-b)){
        const issue=(i,message)=>errors.push({address:X.utils.encode_col(start+i)+number,message});
        const cells=headers.map((_,i)=>cell(number,start+i));
        const values=cells.map((c,i)=>{
            if(badType(c))issue(i,'Use plain values without formulas, dates or Excel errors.');
            return String(c?.v??'').trim();
        });
        const [raw,name_en,name_ar,category,place,quantity,slots,notes]=values;
        const sku_barcode=raw.toUpperCase();
        if(cells[0]?.t==='n'&&(!Number.isSafeInteger(cells[0].v)||raw.length>15||cells[0].w!==raw))
            issue(0,'Format the barcode as text and enter it again.');
        else if(sku_barcode&&!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(sku_barcode))issue(0,'Use a valid SKU of 1 to 40 characters.');
        else if(existing.has(sku_barcode))issue(0,'SKU already in inventory.');
        else if(seen.has(sku_barcode))issue(0,'Duplicate SKU in this file.');
        if(sku_barcode)seen.set(sku_barcode,number);
        for(const i of [1,2,3])if(!values[i]||values[i].length>80)issue(i,'Enter 1 to 80 characters.');
        if(notes.length>1000)issue(7,'Notes can contain up to 1,000 characters.');
        const match=/^([A-Z])-(\d{1,2})-([A-Z])-(\d{1,2})$/.exec(digits(place.toUpperCase()));
        if(!match||!homes.has(match[1]))issue(4,'Use an active storage location such as C-02-B-1.');
        const qty=digits(quantity),units=digits(slots||'1');
        if(!/^\d+$/.test(qty)||Number(qty)>1000000)issue(5,'Enter a whole number from 0 to 1,000,000.');
        if(!/^\d+$/.test(units)||Number(units)<1||Number(units)>10000)issue(6,'Enter a whole number from 1 to 10,000.');
        rows.push({number,item:{sku_barcode,name_en,name_ar,category,zone_id:homes.get(match?.[1]),
            location_code:match?location(...match.slice(1)):place,quantity_total:Number(qty),slots_per_unit:Number(units),notes}});
    }
    return {rows,errors};
}
