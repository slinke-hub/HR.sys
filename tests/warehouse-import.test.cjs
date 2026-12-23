const assert=require('node:assert/strict');
const X=require('xlsx');
const fs=require('node:fs');
const path=require('node:path');
const {readInventory}=require('../src/warehouse/import.mjs');
const template=fs.readFileSync(path.join(__dirname,'../src/warehouse/Warehouse-Inventory.xlsx'));
const row=['','Spotlight','كشاف','Light','c-٢-b-1','٣','',''];
function read(rows,mutate){
    const book=X.read(template),sheet=book.Sheets.Inventory;
    X.utils.sheet_add_aoa(sheet,rows,{origin:'B7'});
    mutate?.(sheet,book);
    return readInventory(X,X.write(book,{type:'buffer',bookType:'xlsx'}),[{id:'lamp',code:'C'},{id:'stage',code:'A'}]);
}
const result=read([row,[],['',...row.slice(1,5),0,5]]);
assert.deepEqual(result.errors,[]);
assert.deepEqual(result.rows[0],{number:7,item:{name_en:'Spotlight',name_ar:'كشاف',category:'Light',location_code:'C-02-B-1',quantity_total:3,slots_per_unit:1,zone_id:'lamp',notes:''}});
assert.equal(result.rows[1].item.quantity_total,0);
assert.equal(result.rows[1].number,9);
assert.equal(read([]).rows.length,0);
const mixed=read([[null,...row.slice(1)],row,['  ',...row.slice(1)]]);
assert.deepEqual(mixed.errors,[]);
assert.ok(mixed.rows.every(r=>!('sku_barcode' in r.item)));
for(const sku of ['0000123','WH-000123',123,0])assert.ok(read([[sku,...row.slice(1)]]).errors.some(e=>e.address==='B7'));
assert.ok(read([['',...row.slice(1)]],s=>{s.B7={t:'s',v:'',f:'""'}}).errors.some(x=>x.address==='B7'));
assert.ok(read([['bad sku',...row.slice(1)]]).errors.some(x=>x.address==='B7'));
assert.ok(read([row],(s,b)=>X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([['extra']]),'Other')).message);
assert.ok(read([row],s=>{s.B6.v='other'}).message);
assert.ok(read([row],s=>{s.G7.f='1+2'}).errors.some(x=>x.address==='G7'));
assert.deepEqual(read([row,row,['taken','','','','A-01-B-1',-1,0]]).errors.map(x=>x.address),['B9','C9','D9','E9','F9','G9','H9']);
assert.ok(read([['A','E','ع','C','C-02-B-1',1.2]]).errors.length);
const many=Array.from({length:501},()=>row);
assert.equal(read(many.slice(0,500)).rows.length,500);
assert.ok(read(many).message);
const {warehouseTemplate}=require('../src/warehouse/template.mjs');
const zone=(code,name_en)=>({code,id:code,name_en,name_ar:'منطقة '+code,capacity_slots:60,max_capacity_percent:75,color_hex:'#3399ff'});
const zones=[zone('A','Staging'),zone('C','Lights & sound'),zone('B','Frames'),zone('QC-HOLD','Repair'),
    {...zone('H','Removed'),deleted_at:'2030-01-01'}];
const categories=[{zone_id:'C',name:'مصابيح'},{zone_id:'C',name:'=Literal, <test>'},
    {zone_id:'B',name:'Old',deleted_at:'2030-01-01'},{zone_id:'H',name:'Orphan'}];
const generate=()=>warehouseTemplate(X,template.toString('base64'),zones,categories);
const bytes=generate(),book=X.read(bytes,{type:'array'});
const names=b=>Object.fromEntries(b.Workbook.Names.map(n=>[n.Name,n.Ref]));
assert.deepEqual(book.SheetNames,['Inventory','Zones']);
assert.equal(book.Sheets.Inventory.E6.v,'Zone\nالمنطقة');
assert.equal(book.Sheets.Zones.C8.v,'Lights & sound');
assert.equal(book.Sheets.Zones.K8.v,'#3399ff');
assert.equal(book.Sheets.Zones.F8.v,2);
assert.equal(book.Sheets.Zones.B9.v,'A');
assert.equal(book.Sheets.Zones.B10.v,'QC-HOLD');
assert.equal(book.Sheets.Zones.C13.v,'مصابيح');
assert.equal(book.Sheets.Zones.C14.v,'=Literal, <test>');
assert.equal(book.Sheets.Zones.C14.f,undefined);
assert.deepEqual(names(book),{WH_Storage:'Zones!$B$7:$B$8',WH_Cat_None:'Zones!$B$4:$B$4',
    WH_Cat_B:'Zones!$C$4:$C$4',WH_Cat_C:'Zones!$C$13:$C$14',
    WH_Map_B:'Zones!$C$4:$F$4',WH_Map_C:'Zones!$C$13:$F$14'});
const zip=X.CFB.read(bytes,{type:'array'});
const xml=new TextDecoder().decode(X.CFB.find(zip,'/xl/worksheets/sheet1.xml').content);
assert.ok(xml.includes('sqref="E7:E506"><formula1>WH_Storage</formula1>'));
assert.ok(xml.includes('sqref="F7:F506"><formula1>INDIRECT("WH_Cat_"&amp;IF(LEN($E7)=1,$E7,"None"))</formula1>'));
assert.equal(readInventory(X,bytes,zones).rows.length,0);
function importLive(patch={},mutate){
    const b=X.read(bytes,{type:'array'});
    const cells=['','Lamp','مصباح','C','مصابيح','٠٢-B-١',2,'','Note'];
    X.utils.sheet_add_aoa(b.Sheets.Inventory,[Object.assign(cells,patch)],{origin:'B7'});
    mutate?.(b);
    return readInventory(X,X.write(b,{type:'buffer',bookType:'xlsx'}),zones);
}
const imported=importLive();
assert.deepEqual(imported.errors,[]);
assert.equal(imported.rows[0].item.location_code,'C-02-B-1');
assert.equal(imported.rows[0].item.notes,'Note');
assert.deepEqual(importLive({5:'c-02-b-1'}).errors,[]);
assert.ok(importLive({5:'B-02-B-1'}).errors.some(e=>e.address==='G7'));
assert.ok(importLive({0:'Manual'}).errors.some(e=>e.address==='B7'));
for(const code of ['','A','QC-HOLD','H','Z']){
    assert.ok(importLive({3:code},b=>{b.Sheets.Zones.B7.v=code}).errors.some(e=>e.address==='E7'));
}
assert.ok(importLive({},b=>X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([['extra']]),'Other')).message);
const {locationPlan,locationFormula}=require('../src/warehouse/locations.mjs');
assert.equal(book.Sheets.Inventory.G7.f,locationFormula(7));
assert.equal(book.Sheets.Inventory.G506.f,locationFormula(506));
assert.equal(book.Sheets.Zones.F13.v,'C-01-A-1');
assert.equal(book.Sheets.Zones.F14.v,'C-01-B-1');
const gear=(category,location_code)=>({category,zone_id:'C',location_code});
const equipment=[gear('مصابيح','C-03-B-1'),gear('مصابيح','C-03-B-1'),gear('مصابيح','C-01-A-1'),
    {...gear('Removed','C-01-B-1'),deleted_at:'2030-01-01'}];
const plan=locationPlan(zones,categories,equipment);
assert.equal(plan('C','مصابيح'),'C-03-B-1');
assert.equal(plan('C','=literal, <TEST>'),'C-01-B-1');
assert.equal(plan('B','مصابيح'),'B-01-A-1');
assert.equal(plan('C',' New '),'C-01-C-1');
assert.equal(plan('C','new'),'C-01-C-1');
assert.equal(plan('C','Another'),'C-01-D-1');
assert.equal(plan('A','New'),'');
assert.equal(plan('QC-HOLD','New'),'');
assert.equal(plan('H','New'),'');
assert.equal(plan('C',''),'');
const next=locationPlan(zones,Array.from({length:26},(_,i)=>({zone_id:'C',name:String(i)})));
assert.equal(next('C','extra'),'C-02-A-1');
const anchored=warehouseTemplate(X,template.toString('base64'),zones,categories,equipment);
assert.equal(X.read(anchored,{type:'array'}).Sheets.Zones.F13.v,'C-03-B-1');
function filled(change){
    const wb=X.read(bytes,{type:'array'}),sheet=wb.Sheets.Inventory;
    X.utils.sheet_add_aoa(sheet,[['','Lamp','مصباح','C','مصابيح']],{origin:'B7'});
    sheet.H7={t:'n',v:1};
    change?.(sheet,wb);
    return readInventory(X,X.write(wb,{type:'buffer',bookType:'xlsx'}),zones,categories,equipment);
}
const automatic=filled((s,b)=>{s.G7.v='C-88-F-5';b.Sheets.Zones.F13.v='C-88-F-5'});
assert.deepEqual(automatic.errors,[]);
assert.equal(automatic.rows.length,1);
assert.equal(automatic.rows[0].item.location_code,'C-03-B-1');
assert.equal(filled(s=>{delete s.G7}).rows[0].item.location_code,'C-03-B-1');
assert.equal(filled(s=>{s.G7={t:'s',v:'C-77-F-1'}}).rows[0].item.location_code,'C-77-F-1');
assert.ok(filled(s=>{s.G7.f='1+2'}).errors.some(e=>e.address==='G7'));
assert.ok(filled(s=>{s.J7={t:'s',v:'',f:locationFormula(7)}}).errors.some(e=>e.address==='J7'));
zones.push(zone('G','New zone'));
zones[1].name_en='Updated';
categories.splice(0,1,{zone_id:'G',name:'New category'});
const refreshed=X.read(generate(),{type:'array'});
assert.equal(refreshed.Sheets.Zones.C8.v,'Updated');
assert.equal(refreshed.Sheets.Zones.C9.v,'New zone');
assert.equal(names(refreshed).WH_Cat_G,'Zones!$C$15:$C$15');
assert.ok(!Object.values(refreshed.Sheets.Zones).some(c=>['مصابيح','Old','Orphan'].includes(c.v)));
console.log('Passed Excel validation, live zone/category lists, legacy imports, locked codes, formulas, Arabic numerals and row limits');
