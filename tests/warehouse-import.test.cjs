const assert=require('node:assert/strict');
const X=require('xlsx');
const fs=require('node:fs');
const path=require('node:path');
const {readInventory}=require('../src/warehouse/import.mjs');
const template=fs.readFileSync(path.join(__dirname,'../src/warehouse/Warehouse-Inventory.xlsx'));
const row=['0000123','Spotlight','كشاف','Light','c-٢-b-1','٣','',''];
function read(rows,mutate){
    const book=X.read(template),sheet=book.Sheets.Inventory;
    X.utils.sheet_add_aoa(sheet,rows,{origin:'B7'});
    mutate?.(sheet,book);
    return readInventory(X,X.write(book,{type:'buffer',bookType:'xlsx'}),[{id:'lamp',code:'C'},{id:'stage',code:'A'}],[{sku_barcode:'TAKEN'}]);
}
const result=read([row,[],['FOO',...row.slice(1,5),0,5]]);
assert.deepEqual(result.errors,[]);
assert.deepEqual(result.rows[0],{number:7,item:{sku_barcode:'0000123',name_en:'Spotlight',name_ar:'كشاف',category:'Light',location_code:'C-02-B-1',quantity_total:3,slots_per_unit:1,zone_id:'lamp',notes:''}});
assert.equal(result.rows[1].item.quantity_total,0);
assert.equal(result.rows[1].number,9);
assert.equal(read([]).rows.length,0);
assert.ok(read([row],(s,b)=>X.utils.book_append_sheet(b,X.utils.aoa_to_sheet([['extra']]),'Other')).message);
assert.ok(read([row],s=>{s.B6.v='other'}).message);
assert.ok(read([row],s=>{s.G7.f='1+2'}).errors.some(x=>x.address==='G7'));
assert.deepEqual(read([row,row,['taken','','','','A-01-B-1',-1,0]]).errors.map(x=>x.address),['B8','B9','C9','D9','E9','F9','G9','H9']);
assert.ok(read([['A','E','ع','C','C-02-B-1',1.2]]).errors.length);
const many=Array.from({length:501},(_,k)=>['ITEM-'+k,...row.slice(1)]);
assert.equal(read(many.slice(0,500)).rows.length,500);
assert.ok(read(many).message);
console.log('Passed Excel validation, template, duplicates, formulas, Arabic numerals and row limits');
