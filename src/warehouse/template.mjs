import {locationPlan,locationFormula} from './locations.mjs';
import {special} from './model.js';
import {headers,maxBytes} from './import.mjs';

// Use the bundled workbook's styles and theme. Only the app's own workbook is
// rewritten. Values from the catalog are literal cell text, never expressions.
const namespace='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xml=s=>String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const text=s=>xml(s).replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1));
function cell(address,value,style=2){
    const tag='<c r="'+address+'" s="'+style+'"';
    if(value==null||value==='')return tag+'/>';
    if(typeof value==='number')return tag+'><v>'+value+'</v></c>';
    return tag+' t="inlineStr"><is><t xml:space="preserve">'+text(value)+'</t></is></c>';
}
const row=(n,cells,height=18)=>'<row r="'+n+'" ht="'+height+'" customHeight="1">'+cells+'</row>';
const heading=(n,labels)=>row(n,labels.map((label,i)=>cell(String.fromCharCode(66+i)+n,label,
    !i?15:i===labels.length-1?17:16)).join(''),36);
function sheet(widths,title,tab,en,ar,data,validations=''){
    const cols=[2.83203125,...widths].map((width,i)=>
        '<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('');
    const headingCells=widths.map((_,i)=>cell(String.fromCharCode(66+i)+'2',i?'':title,i?5:4)).join('');
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="'+namespace+'">'+
        '<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'+
        '<sheetFormatPr defaultRowHeight="15"/><cols>'+cols+'</cols><sheetData>'+
        row(2,headingCells,25)+row(3,cell('B3',tab))+row(5,cell('B5',en,6)+cell('F5',ar,6),21)+
        data+'</sheetData>'+validations+
        '<pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0.3" footer="0.3"/><pageSetup orientation="landscape"/></worksheet>';
}
function inventory(){
    let rows=heading(6,headers);
    for(let n=7;n<=506;n++){
        const offset=n===7?0:n===506?2:1;
        rows+=row(n,[22,22,31,22,22,22,28,28,22].map((style,i)=>
            i===5?'<c r="G'+n+'" s="'+(style+offset)+'" t="str"><f>'+xml(locationFormula(n))+'</f><v/></c>':
                cell(String.fromCharCode(66+i)+n,null,style+offset)).join(''),14);
    }
    // Workbook names avoid Excel's inline list length limit and preserve commas in names.
    // The category list suggests saved values. A new name is reviewed before import.
    const validations='<dataValidations count="5">'+
        '<dataValidation type="custom" showErrorMessage="1" error="Leave SKU blank / اترك رمز الصنف فارغًا" sqref="B7:B506"><formula1>LEN(B7)=0</formula1></dataValidation>'+
        '<dataValidation type="list" showErrorMessage="1" sqref="E7:E506"><formula1>WH_Storage</formula1></dataValidation>'+
        '<dataValidation type="list" showErrorMessage="0" sqref="F7:F506"><formula1>INDIRECT("WH_Cat_"&amp;IF(LEN($E7)=1,$E7,"None"))</formula1></dataValidation>'+
        '<dataValidation type="whole" operator="between" showErrorMessage="1" sqref="H7:H506"><formula1>0</formula1><formula2>1000000</formula2></dataValidation>'+
        '<dataValidation type="whole" operator="between" allowBlank="1" showErrorMessage="1" sqref="I7:I506"><formula1>1</formula1><formula2>10000</formula2></dataValidation></dataValidations>';
    return sheet([19,29,29,14,31,21,14,22,34],'Warehouse inventory | مخزون المستودع','Inventory',
        'Leave SKU blank. Choose zone and category. You can replace the suggested location.',
        'اترك رمز الصنف فارغًا. اختر المنطقة والفئة. يمكنك تغيير الموقع المقترح.',rows,validations);
}
const wrapped=34;
function directory(zones,categories,items){
    const suggest=locationPlan(zones,categories,items);
    const active=zones.filter(z=>!z.deleted_at).sort((a,b)=>
        Number(special(a.code))-Number(special(b.code))||a.code.localeCompare(b.code));
    const storage=active.filter(z=>!special(z.code));
    const groups=new Map(active.map(z=>[z.id,[]]));
    for(const c of categories)if(!c.deleted_at)groups.get(c.zone_id)?.push(c.name);
    const names=[];
    function define(name,col,first,last=first,endCol=col){
        names.push('<x:definedName name="'+name+'">Zones!$'+col+'$'+first+':$'+endCol+'$'+last+'</x:definedName>');
    }
    define('WH_Cat_None','B',4);
    define('WH_Storage','B',storage.length?7:4,storage.length?6+storage.length:4);
    let data=heading(6,['Zone\nالمنطقة','English name\nالاسم بالإنجليزية','Arabic name\nالاسم بالعربية',
        'Use\nالاستخدام','Categories\nالفئات','Slots\nالسعة','Target (%)\nالحد (%)','Description\nالوصف بالإنجليزية','Arabic description\nالوصف بالعربية','Color\nاللون']);
    let n=7;
    for(const z of active){
        if(!/^(?:[A-Z]|QC-HOLD)$/.test(z.code))throw Error('Invalid zone code');
        const purpose=z.code==='A'?'Staging / تجهيز':z.code==='QC-HOLD'?'QC / صيانة':'Storage / تخزين';
        const values=[z.code,z.name_en,z.name_ar,purpose,groups.get(z.id).length,z.capacity_slots,z.max_capacity_percent,
            z.description_en,z.description_ar,z.color_hex];
        const lines=Math.max(1,...[z.name_en,z.name_ar,z.description_en,z.description_ar].map(v=>Math.ceil((v||'').length/28)));
        data+=row(n,values.map((v,i)=>cell(String.fromCharCode(66+i)+n,v,i===0?3:wrapped)).join(''),Math.min(400,18*lines));
        n++;
    }
    n++;
    data+=heading(n++,['Zone\nالمنطقة','Category\nالفئة','English name\nالاسم بالإنجليزية','Arabic name\nالاسم بالعربية','Location\nالموقع']);
    for(const z of active){
        const list=groups.get(z.id);
        const first=n;
        for(const category of list){
            const lines=Math.ceil(Math.max(category.length,z.name_en.length,z.name_ar.length)/25);
            data+=row(n,cell('B'+n,z.code,3)+cell('C'+n,category,wrapped)+cell('D'+n,z.name_en,wrapped)+cell('E'+n,z.name_ar,wrapped)+
                cell('F'+n,suggest(z.id,category)),18*lines);
            n++;
        }
        if(!special(z.code)){
            const start=list.length?first:4,end=list.length?n-1:4;
            define('WH_Cat_'+z.code,'C',start,end);
            define('WH_Map_'+z.code,'C',start,end,'F');
        }
    }
    return {names:names.join(''),body:sheet([14,40,40,38,17,14,16,48,48,16],'Zones and categories | المناطق والفئات','Zones',
        'Select a storage zone on Inventory. Its categories are listed below.',
        'اختر منطقة تخزين في ورقة المخزون. الفئات مدرجة أدناه.',data)};
}

export function warehouseTemplate(X,base64,zones,categories,items=[]){
    const {names,body}=directory(zones,categories,items);
    const zip=X.CFB.read(base64,{type:'base64'});
    const enc=new TextEncoder(),dec=new TextDecoder();
    const replace=(path,fn)=>{
        const part=X.CFB.find(zip,'/'+path);
        const original=dec.decode(part.content);
        const updated=fn(original);
        if(updated===original)throw Error('Unexpected workbook structure');
        part.content=enc.encode(updated);
        part.size=part.content.length;
    };
    replace('xl/styles.xml',s=>s.replace('<x:cellXfs count="34">','<x:cellXfs count="35">')
        .replace('</x:cellXfs>','<x:xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyAlignment="1">'+
            '<x:alignment wrapText="1" vertical="center"/></x:xf></x:cellXfs>'));
    replace('xl/worksheets/sheet1.xml',inventory);
    X.CFB.utils.cfb_add(zip,'xl/worksheets/sheet2.xml',enc.encode(body));
    replace('xl/workbook.xml',s=>s.replace('<x:calcPr ','<x:calcPr fullCalcOnLoad="1" ')
        .replace(/<x:definedName name="_xlnm.Print_Area"[^>]*>[^<]*<\/x:definedName>/,'')
        .replace('</x:sheets>',
        '<x:sheet xmlns:r="'+rel+'" name="Zones" sheetId="2" r:id="rWarehouseZones"/></x:sheets>')
        .replace('</x:definedNames>',()=>names+'</x:definedNames>'));
    replace('xl/_rels/workbook.xml.rels',s=>s.replace('</Relationships>',
        '<Relationship Id="rWarehouseZones" Type="'+rel+'/worksheet" Target="/xl/worksheets/sheet2.xml"/></Relationships>'));
    replace('[Content_Types].xml',s=>s.replace('</Types>',
        '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'));
    const bytes=new Uint8Array(X.CFB.write(zip,{fileType:'zip',type:'array',compression:true}));
    if(bytes.length>maxBytes)throw Error('Workbook too large');
    return bytes;
}
