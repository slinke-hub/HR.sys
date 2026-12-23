import React,{useState as state,useRef,useEffect,createContext,useContext} from 'react';
import {createRoot} from 'react-dom/client';
import {readInventory,maxBytes} from './import.mjs';
import {locationPlan} from './locations.mjs';
import {warehouseTemplate} from './template.mjs';
import template from './Warehouse-Inventory.xlsx';
import {Download,Upload,Package,Boxes,Truck,Wrench,RefreshCw,Plus,Printer,Pencil,Trash2,ScanLine,X,ClipboardCheck,TriangleAlert,Clock} from 'lucide-react';
import {BrowserMultiFormatReader} from '@zxing/browser';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import {tabs,model,special,remaining,versionOf,sum,today,route} from './model.js';
import {translator} from './words.js';

const Context=createContext(null);
const useWH=()=>useContext(Context);
const val=e=>e.target.value;
const input=f=>Object.fromEntries(new FormData(f));
const field=(name,label,value='',type='text',extra={})=><Field key={name} {...{name,label,value,type,extra}}/>;
function Field({name,label,value,type,extra}){
    const {t}=useWH();
    return <label>{t(label)}<input type={type} name={name} defaultValue={value??''} required maxLength={80}
        {...(type==='number'?{min:0,max:1000000,step:1}:{})} {...extra}/></label>;
}
function Btn({icon:Icon,text,children,kind='',...props}){
    const {t}=useWH();
    return <button type="button" className={'wh-btn '+kind} {...props} aria-label={text?t(text):props['aria-label']}
        title={text?t(text):undefined}>{Icon&&<Icon size={17}/>}{children??(text&&!kind.includes('icon')?t(text):null)}</button>;
}
function Modal({title,children,onSave,submit='Save',danger=false,onBack}){
    const {t,close,busy,err}=useWH();
    const ref=useRef();
    useEffect(()=>{const node=ref.current;node.showModal();return ()=>node.close()},[]);
    return <dialog ref={ref} aria-label={t(title)} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
        <div className="wh-line"><h2>{t(title)}</h2><Btn text="Close" icon={X} kind="icon" disabled={busy} onClick={close}/></div>
        <form onSubmit={e=>{e.preventDefault();if(!busy)onSave?.(input(e.currentTarget))}}>
            <fieldset disabled={busy}>{children}</fieldset>
            {err&&<p role="alert">{err.row?t('Row')+' '+err.row+' · ':''}{t(err.key||err)}</p>}
            {onSave&&<footer><Btn text="Cancel" disabled={busy} onClick={onBack||close}/><Btn type="submit" disabled={busy} text={busy?'Saving…':submit} kind={danger?'danger':'primary'}/></footer>}
        </form>
    </dialog>;
}
function Tag({type,children}){
    const {t}=useWH();
    return <span className={'wh-tag '+type}>{children??t(type)}</span>;
}
function Empty({text='No matching equipment'}){const {t}=useWH();return <div className="wh-empty"><Package/>{t(text)}</div>}
function Item({i}){
    const {name,t,pics}=useWH();
    return <div className="wh-item"><span>{pics[i?.id]?<img alt="" src={pics[i.id]}/>:<Package/>}</span>
        <div><strong>{i?name(i):t('Archived equipment')}</strong><small dir="ltr">{i?.sku_barcode}</small></div></div>;
}
function Zone({zone}){return <b className="wh-zone" dir="ltr" style={{'--z':zone.color_hex}}>{zone.code}</b>}
function Actions({row,type,edit,children,remove=true}){
    const {manage,open}=useWH();
    if(!manage)return null;
    return <div className="wh-tools">{children}{edit&&<Btn icon={Pencil} text="Edit" kind="icon" onClick={edit}/>}
        {remove&&<Btn icon={Trash2} text="Delete" kind="icon red" onClick={()=>open({kind:'delete',type,row})}/>}</div>;
}
function App({client,lang,user,t}){
    const [data,set]=state(null),[tab,go]=state(0),[modal,openModal]=state(null),[err,error]=state(''),[busy,wait]=state(false);
    const [search,find]=state(''),[zone,filter]=state(''),[condition,limit]=state(''),[selected,select]=state([]),[pics,photos]=state({});
    const scratch=useRef(new Map());
    const [active,pickOrder]=state(null),[audit,pickCount]=state(null),[toast,notify]=state('');
    const lock=useRef(false),live=useRef(true),epoch=useRef(0);
    const name=i=>i?.[lang==='ar'?'name_ar':'name_en']||i?.name_en||i?.name_ar||'—';
    const open=m=>{error('');openModal(m)},close=()=>open(null);
    async function load(receipt){
        const key=++epoch.current;
        try{
            const {data:result,error:e}=await client.rpc('warehouse_snapshot');
            if(e||!result)throw e;
            if(!live.current||epoch.current!==key)return;
            const fresh=model(result);
            set(fresh);error('');photos({});
            if(receipt?.zoneId&&fresh.manage){
                const row=fresh.zones.find(z=>z.id===receipt.zoneId);
                if(row)open({kind:'categories',row});
            }else if(receipt&&fresh.manage&&fresh.byId.has(receipt.id))open({...receipt,kind:'detail',row:fresh.byId.get(receipt.id)});
            const files=(result.items||[]).filter(i=>i.image_url);
            if(files.length){
                const res=await client.storage.from('warehouse-photos').createSignedUrls(files.map(i=>i.image_url),1800);
                if(!live.current||epoch.current!==key)return;
                if(res.error||res.data?.some(v=>!v.signedUrl))notify('Some photos could not load');
                photos(Object.fromEntries((res.data||[]).map((v,k)=>[files[k].id,v.signedUrl])));
            }
        }catch(e){if(live.current&&epoch.current===key){set(null);openModal(null);photos({});error(e?.code==='42501'?'Access denied':'Could not load inventory. Retry.');}}
    }
    useEffect(()=>{load();return ()=>{live.current=false}},[]);
    useEffect(()=>{if(toast){const id=setTimeout(()=>notify(''),4000);return ()=>clearTimeout(id)}},[toast]);
    async function send(action,payload,after){
        if(lock.current||!live.current)return;
        lock.current=true;wait(true);error('');
        try{
            if(payload.photo?.size){
                const photo=payload.photo,ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[photo.type];
                if(!ext||photo.size>3145728)throw Error('photo');
                const path=user+'/'+crypto.randomUUID()+'.'+ext;
                const file=await client.storage.from('warehouse-photos').upload(path,photo,{upsert:false});
                if(file.error)throw Error('photo');
                payload.image_url=path;
            }
            delete payload.photo;
            if(!live.current)return;
            const importing=action==='import';
            const changingCategory=action==='rename_category'||action==='delete_category';
            const rpc=changingCategory?'warehouse_manage_category':
                ['category','change_sku'].includes(action)?'warehouse_catalog_command':'warehouse_command';
            const {data:id,error:e}=importing
                ?await client.rpc('warehouse_import',{p_items:payload.rows.map(r=>r.item)})
                :await client.rpc(rpc,{action,payload});
            if(importing&&['warehouse_duplicate','warehouse_invalid'].includes(e?.message)){
                const row=payload.rows[Number(e.details)-1];
                error({row:row?.number,key:e.message==='warehouse_duplicate'?'SKU in use or archived. No items imported.':'Check this row and refresh inventory. No items imported.'});
                return;
            }
            if(e||!id)throw e;
            if(!live.current)return;
            const created=action==='item'&&!payload.id;
            close();notify(importing?'Items imported':'Saved');after?.(id);
            await load(changingCategory?{zoneId:payload.zone_id}:created||action==='change_sku'?{id,created}:null);
        }catch(e){
            const messages={category_destination:'Choose a different category in this zone. Refresh if it has changed.',
                duplicate_category:'This category already exists in this zone.',reserved_sku:'This code is in use or retired.',
                automatic_sku:'Leave the SKU blank. A code is generated on save.',photo:'Use a JPG, PNG or WebP up to 3 MB. Check photo access.',invalid:'Check the entered values.',stale:'This record changed. Refresh and try again.',
                in_use:'Still in use. Finish pending work first.',reserved:'Stock is reserved for another order.',empty:'No equipment in this zone.',incomplete:'Complete all lines first.'};
            error(messages[e?.message]||({'23505':'Duplicate code or reference.','42501':'Access denied','23514':'Check quantities, dates and codes.','P0002':'This record changed. Refresh and try again.'})[e?.code]||'Could not save. Refresh before retrying.');
        }finally{lock.current=false;wait(false)}
    }
    async function currentCatalog(){
        const {data:catalog,error:e}=await client.rpc('warehouse_snapshot');
        if(e||!catalog)throw e||Error('catalog');
        if(!live.current||catalog.manage!==true)throw {code:'42501'};
        return {zones:catalog.zones||[],categories:catalog.categories||[],items:catalog.items||[]};
    }
    const ctx={...data,currentCatalog,scratch:scratch.current,lang,t,user,name,go,tab,open,close,send,busy,err,error,search,find,zone,filter,condition,limit,selected,select,active,pickOrder,audit,pickCount,pics,notify};
    const View=[Catalog,Catalog,Orders,Counts,Labels][tab];
    const allowed=data?.manage?tabs:tabs.slice(0,4);
    const Dialog=modal&&({categories:CategoryForm,categoryEdit:CategoryEdit,sku:SkuForm,excel:ExcelImport,zone:ZoneForm,item:ItemForm,condition:Condition,delete:Remove,order:OrderForm,scan:Scan,return:Return,
        start:StartCount,confirm:Confirm,detail:Detail})[modal.kind];
    return <Context.Provider value={ctx}><div className="wh" dir={lang==='ar'?'rtl':'ltr'} aria-busy={busy}>
        <div className="wh-line"><h1>{t('Warehouse & Equipment Inventory')}</h1><Btn text="Refresh" icon={RefreshCw} kind="icon" disabled={busy} onClick={()=>{set(null);load()}}/></div>
        {data&&<nav>{allowed.map((label,n)=><Btn key={label} text={label} aria-current={tab===n?'page':undefined} onClick={()=>go(n)}/>)}</nav>}
        {err&&!modal&&<p role="alert">{t(err)}</p>}
        {data?(tab===4&&!data.manage?<Empty text="Access denied"/>:<View key={tab}/>):!err&&<div className="wh-loading" role="status">{t('Loading…')}</div>}
        {Dialog&&<Dialog {...modal}/>}
        {toast&&<div className="wh-toast" role="status">{t(toast)}</div>}
    </div></Context.Provider>;
}
export function mount(host,client,lang,user,dictionary){
    const root=createRoot(host);
    root.render(<App {...{client,lang,user,t:translator(dictionary,lang)}}/>);
    return ()=>{root.unmount();delete window.warehouseReset};
}
function Overview(){
    const {t,name,lang,items,zones,categories,orders,filter,go,manage,open,find,limit,qty,inside}=useWH();
    const inspect=z=>{filter(z.id);find('');limit('');go(1)};
    return <>
        <div className="wh-grid">{[
            [Boxes,'Total SKUs',items.length,'#78a8ff'],[Truck,'On events',sum(items,i=>i.out),'#ad90ff'],
            [ClipboardCheck,'Active orders',orders.filter(o=>o.status!=='completed').length,'#4adeae'],
            [Wrench,'QC hold',sum(items,i=>i.damaged+i.repairing),'#fa81b4']
        ].map(([Icon,label,value,c])=><section key={label} className="wh-stat"><Icon size={27} color={c}/><div>{t(label)}<strong>{value}</strong></div></section>)}</div>
        <div className="wh-line"><h2>{t('Zone capacity')}</h2>{manage&&<Btn text="Add zone" icon={Plus} onClick={()=>open({kind:'zone'})}/>}</div>
        <div className="wh-grid">{zones.map(z=>{
            const used=sum(items,i=>qty(z,i)*i.slots_per_unit),pct=z.capacity_slots?100*used/z.capacity_slots:null;
            const cap=z.max_capacity_percent;
            return <section className="wh-cap" key={z.id} style={{'--z':z.color_hex}}>
                <button type="button" onClick={()=>inspect(z)} title={z['description_'+lang]||name(z)}>
                    <span className="wh-flex"><Zone zone={z}/><strong>{name(z)}</strong></span>
                    <span className="wh-line"><small>{used} / {z.capacity_slots||'—'} {t('slots')}</small>
                        <b>{pct>cap&&<TriangleAlert size={15} color="#fbbf24"/>} {pct===null?'—':Math.round(pct)+'%'}</b></span>
                    <span className="wh-meter"><i style={{width:Math.min(100,pct||0)+'%'}}/><b style={{insetInlineStart:cap+'%'}}/></span>
                    <small>{items.filter(i=>inside(z,i)).length} {t('SKUs')} · {t('Target')} {cap}%</small>
                </button>
                {manage&&<div className="wh-line">
                    <Btn kind="link wh-categories" onClick={()=>open({kind:'categories',row:z})}>
                        {t('Categories')} · {categories.filter(c=>c.zone_id===z.id).length}
                    </Btn>
                    <Btn kind="link wh-edit-zone" text="Edit zone" onClick={()=>open({kind:'zone',row:z})}/>
                    <Actions row={z} type="zone" remove={!special(z.code)}/></div>}
            </section>;
        })}
        <section className="wh-count"><ClipboardCheck size={30}/><h3>{t('Weekly count')}</h3><small>{t('15 minutes per zone')}</small><Btn kind="link" text="Start count" onClick={()=>open({kind:'start'})}/></section></div>
    </>;
}
function Catalog(){
    const {t,name,items,tab,manage,open,go,search,find,zones,zone,filter,condition,limit,inside,selected,select}=useWH();
    const [category,chooseCategory]=state(''),[page,setPage]=state(0),size=tab?12:5;
    const z=zones.find(z=>z.id===zone);
    const inZone=items.filter(i=>!z||inside(z,i));
    const counts=new Map();
    for(const i of inZone){
        const key=i.category.trim();
        counts.set(key,(counts.get(key)||0)+1);
    }
    const choices=[...counts.keys()].sort();
    const selectedCategory=choices.includes(category)?category:'';
    const rows=inZone.filter(i=>(!selectedCategory||selectedCategory===i.category.trim())&&(!condition||i.states[condition]>0)&&
        [i.name_en,i.name_ar,i.sku_barcode,i.location_code,i.category].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    const last=Math.max(0,Math.ceil(rows.length/size)-1),p=Math.min(last,page);
    const toggle=id=>select(selected.includes(id)?selected.filter(x=>x!==id):[...selected,id]);
    return <>
        {!tab&&<Overview/>}
        <div className="wh-line"><h2>{t(tab?'Equipment catalog':'Equipment')} <small>{rows.length}</small></h2>
            {manage&&<div className="wh-tools"><DownloadTemplate/><Btn icon={Upload} text="Import Excel" onClick={()=>open({kind:'excel'})}/><Btn icon={Printer} text="Print labels" onClick={()=>go(4)}/><Btn kind="primary" icon={Plus} text="Add item" onClick={()=>open({kind:'item'})}/></div>}</div>
        <div className="wh-filter" onChange={()=>setPage(0)}>
            <input type="search" aria-label={t('Search')} placeholder={t('Name, SKU or location')} value={search} onChange={e=>find(val(e))}/>
            <select aria-label={t('Zone')} value={z?.id||''} onChange={e=>{filter(val(e));chooseCategory('')}}><option value="">{t('All zones')}</option>
                {zones.map(z=><option key={z.id} value={z.id}>{z.code} · {name(z)}</option>)}</select>
            <select aria-label={t('Category')} value={selectedCategory} onChange={e=>chooseCategory(val(e))}>
                <option value="">{t('All categories')}</option>{choices.map(c=><option key={c} value={c}>{c} ({counts.get(c)})</option>)}
            </select>
            <select aria-label={t('Condition')} value={condition} onChange={e=>limit(val(e))}><option value="">{t('All conditions')}</option>
                {['ready','in_use','damaged','under_repair','missing'].map(s=><option key={s} value={s}>{t(s)}</option>)}</select>
            <Btn icon={ScanLine} text="Scan" onClick={()=>open({kind:'scan',match:sku=>{find(sku);filter('');limit('');chooseCategory('');setPage(0)}})}/>
        </div>
        <section className="wh-list">
            <div className="wh-record wh-head">{['Equipment','Location','Available','Condition','Actions'].map(k=><b key={k}>{t(k)}</b>)}</div>
            {!rows.length&&<Empty/>}
            {rows.slice(p*size,p*size+size).map(i=><div className="wh-record" key={i.id}>
                <div className="wh-flex">{manage&&<input type="checkbox" aria-label={i.sku_barcode} checked={selected.includes(i.id)} onChange={()=>toggle(i.id)}/>}
                    <button type="button" className="wh-bare" onClick={()=>open({kind:'detail',row:i})}><Item i={i}/></button></div>
                <div><span className="wh-flex"><Zone zone={i.zone}/><bdi>{i.location_code}</bdi></span>
                    {!!(i.damaged+i.repairing)&&<small>QC-HOLD · {i.damaged+i.repairing}</small>}{!!i.staged&&<small>{t('Staged')} · {i.staged}</small>}</div>
                <div><small className="wh-narrow">{t('Available')}</small><bdi dir="ltr">{i.free} / {i.quantity_total}</bdi>{!!i.reserved&&<small>{t('Reserved')} · {i.reserved}</small>}</div>
                <div>{Object.entries(i.states).map(([key,n])=>n>0&&<Tag type={key} key={key}>{t(key)} · {n}</Tag>)}{!i.quantity_total&&<small>{t('Out of stock')}</small>}</div>
                {manage?<Actions row={i} type="item" edit={()=>open({kind:'item',row:i})}>
                    <Btn text="Update condition" icon={Wrench} kind="icon" onClick={()=>open({kind:'condition',row:i})}/></Actions>
                    :<Btn text="Details" onClick={()=>open({kind:'detail',row:i})}/>}
            </div>)}
        </section>
        {last>0&&<footer><Btn disabled={!p} text="Previous" onClick={()=>setPage(p-1)}/><bdi>{p+1} / {last+1}</bdi><Btn disabled={p===last} text="Next" onClick={()=>setPage(p+1)}/></footer>}
    </>;
}
function CategorySummary({category:c}){
    const {t}=useWH();
    return <div className="wh-category-summary">
        <strong><bdi>{c.name}</bdi></strong>
        <small>{t('Items')} <b>{c.itemCount}</b> · {t('Total units')} <b>{c.unitCount}</b></small>
    </div>;
}
function CategoryForm({row:z}){
    const {t,name,categories,send,admin,open}=useWH();
    const list=categories.filter(c=>c.zone_id===z.id);
    return <Modal title="Categories" submit="Add category" onSave={d=>send('category',{zone_id:z.id,name:d.name.trim()})}>
        <div className="wh-flex"><Zone zone={z}/><strong>{name(z)}</strong></div>
        {list.length?<div className="wh-category-list">{list.map(c=>
            <div className="wh-category" key={c.id}>
                <CategorySummary category={c}/>
                {admin&&<div className="wh-tools">
                    <Btn icon={Pencil} kind="icon" aria-label={t('Edit category')+' '+c.name} title={t('Edit category')}
                        onClick={()=>open({kind:'categoryEdit',row:z,category:c})}/>
                    <Btn icon={Trash2} kind="icon red" aria-label={t('Delete category')+' '+c.name} title={t('Delete category')}
                        onClick={()=>open({kind:'categoryEdit',row:z,category:c,remove:true})}/>
                </div>}
            </div>
        )}</div>:<small>{t('No categories yet')}</small>}
        {field('name','New category','','text',{dir:'auto',pattern:'.*\\S.*'})}
    </Modal>;
}
function CategoryEdit({row:z,category:c,remove=false}){
    const {t,name,categories,admin,send,open}=useWH();
    if(!admin)return <Modal title="Access denied"/>;
    const destinations=categories.filter(other=>other.zone_id===z.id&&other.id!==c.id);
    const moving=remove&&c.itemCount>0;
    const blocked=moving&&!destinations.length;
    const back=()=>open({kind:'categories',row:z});
    function save(d){
        const payload={id:c.id,zone_id:z.id,previous:c.name,item_count:c.itemCount,total_units:c.unitCount};
        if(!remove)return send('rename_category',{...payload,name:d.name.trim()});
        if(moving){
            const to=destinations.find(other=>other.id===d.destination);
            if(!to)return;
            payload.destination_id=to.id;
            payload.destination_name=to.name;
        }
        return send('delete_category',payload);
    }
    return <Modal title={remove?'Delete category':'Edit category'} danger={remove} onBack={back}
        onSave={blocked?null:save} submit={moving?'Move items and delete category':remove?'Delete category':'Save'}>
        <div className="wh-flex"><Zone zone={z}/><strong>{name(z)}</strong></div>
        <CategorySummary category={c}/>
        {!remove?<>{field('name','Category name',c.name,'text',{dir:'auto',pattern:'.*\\S.*'})}
            <small>{t('Renaming updates all items in this category.')}</small></>:
        blocked?<><p>{t('Create another category in this zone before moving these items.')}</p>
            <Btn text="Back to categories" onClick={back}/></>:
        moving?<><p>{t('All items will move to the selected category. Only the original category will be deleted.')}</p>
            <label>{t('Move items to')}<select name="destination" required defaultValue="">
                <option value="" disabled>{t('Choose a category')}</option>
                {destinations.map(to=><option key={to.id} value={to.id}>{to.name}</option>)}
            </select></label></>:
        <p>{t('Delete this empty category?')}</p>}
    </Modal>;
}
function SkuForm({row:i}){
    const {t,send,admin}=useWH();
    if(!admin)return <Modal title="Access denied"/>;
    return <Modal title="Edit SKU" submit="Replace barcode" onSave={d=>send('change_sku',{...versionOf(i),sku_barcode:d.sku_barcode})}>
        <Item i={i}/>
        {field('sku_barcode','New SKU','','text',{pattern:'[A-Za-z0-9][A-Za-z0-9._\\/\\-]{0,39}',maxLength:40,dir:'ltr'})}
        <small>{t('Start with a letter or digit. Use A–Z, 0–9, dot, slash, dash or underscore.')}</small>
        <p>{t('The current code will be retired permanently. Replace the printed labels after saving.')}</p>
    </Modal>;
}
function Detail({row:i,created}){
    const {t,pics,name,lang,admin,manage,open,close}=useWH();
    return <Modal title={created?'Item added':'Equipment'}>
        {manage&&<SingleLabel item={i}/>}
        {created?<footer><Btn text="Done" onClick={close}/></footer>:<>
        {admin&&<Btn text="Edit SKU" icon={Pencil} onClick={()=>open({kind:'sku',row:i})}/>}
        <Item i={i}/>{pics[i.id]&&<img className="wh-image" alt="" src={pics[i.id]}/>}
        <strong>{i.category} · {name(i.zone)} · <bdi>{i.location_code}</bdi></strong>
        <small>{i.zone['description_'+lang]}</small>
        {Object.entries({Available:i.free,Reserved:i.reserved,Staged:i.staged,'On events':i.out,damaged:i.damaged,under_repair:i.repairing,missing:i.missing}).map(([k,n])=>
            <div className="wh-line" key={k}>{t(k)} <b>{n}</b></div>)}<p>{i.notes}</p></>}</Modal>;
}
function Remove({type,row}){
    const {send,t,name,select,selected}=useWH();
    return <Modal title="Delete" submit="Delete" danger onSave={()=>send('delete_'+type,versionOf(row),()=>{if(type==='item')select(selected.filter(id=>id!==row.id))})}>
        <strong>{row.order_ref||row.audit_date||name(row)}</strong>
        <p>{t('Remove this record? History will be retained.')}</p>
        {type==='order'&&row.status==='picking'&&<p>{t('Put staged equipment back on its shelves before removing this order.')}</p>}
    </Modal>;
}
function ZoneForm({row:z={}}){
    const {t,send}=useWH();
    return <Modal title={z.id?'Edit zone':'Add zone'} onSave={d=>send('zone',{...versionOf(z),...d,capacity_slots:d.capacity_slots||null})}>
        <div className="wh-pair">{field('code','Zone code',z.code,'text',{readOnly:!!z.id,pattern:'[A-Za-z]|QC-HOLD',maxLength:7})}
            {field('color_hex','Color',z.color_hex||'#3B82F6','color')}</div>
        {field('name_en','English name',z.name_en)}{field('name_ar','Arabic name',z.name_ar,'text',{dir:'rtl'})}
        <div className="wh-pair">{field('capacity_slots','Storage slots',z.capacity_slots,'number',{min:1,max:100000000,required:false})}
            {field('max_capacity_percent','Target (%)',z.max_capacity_percent??80,'number',{min:1,max:100})}</div>
        <small>{t('Use the same slot size for capacity and equipment. Leave capacity blank until measured.')}</small>
        {field('description_en','Description in English',z.description_en,'text',{required:false,maxLength:500})}
        {field('description_ar','Description in Arabic',z.description_ar,'text',{required:false,maxLength:500,dir:'rtl'})}
    </Modal>;
}
function ItemCategory({zone,original}){
    const {t,categories,zones,items}=useWH();
    const list=categories.filter(c=>c.zone_id===zone.id);
    const initial=original?.category||'';
    const [choice,choose]=state(list.find(c=>c.name.toLowerCase()===initial.trim().toLowerCase())?.id||'');
    const [typed,type]=state(choice?'':initial);
    const [override,change]=state(null);
    const current=list.find(c=>c.id===choice);
    const category=(current?.name??typed).trim();
    // Editing unrelated fields must never relocate existing equipment.
    const suggest=React.useMemo(()=>locationPlan(zones,categories,items),[zones,categories,items]);
    const suggested=suggest(zone.id,category,false);
    const saved=category.toLowerCase()===initial.trim().toLowerCase()?original?.location_code:null;
    const code=override??saved??suggested;
    return <>
        {!!list.length&&<label>{t('Category')}<select value={choice} onChange={e=>{choose(val(e));change(null)}}>
            <option value="">＋ {t('New category')}</option>
            {list.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>}
        {current?<input type="hidden" name="category" value={current.name}/>:
            field('category',list.length?'New category':'Category',typed,'text',{dir:'auto',pattern:'.*\\S.*',
                onChange:e=>{type(val(e));change(null)}})}
        <label>{t('Location code')}
            <input dir="ltr" name="location_code" required value={code} readOnly={!category}
                placeholder={t('Choose a category first')} maxLength={9}
                pattern={zone.code+'-[0-9]{2}-[A-Z]-[0-9]{1,2}'} title={zone.code+'-01-A-1'}
                onChange={e=>change(val(e).toUpperCase().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)))}/>
        </label>
        {category&&<div className="wh-line">
            <small>{t('You can edit the location to match the shelf.')}</small>
            {suggested&&code!==suggested&&<Btn kind="link" onClick={()=>change(suggested)}>
                {t('Use suggestion')} · <bdi>{suggested}</bdi>
            </Btn>}
        </div>}
    </>;
}
function ItemForm({row:i={}}){
    const {t,zones,send,name,pics,zone}=useWH(),homes=zones.filter(z=>!special(z.code));
    const [home,setHome]=state(i.zone_id||homes.find(z=>z.id===zone)?.id||homes[0]?.id||'');
    if(!homes.length)return <Modal title="Add item"><Empty text="Add a storage zone first"/></Modal>;
    return <Modal title={i.id?'Edit item':'Add item'} onSave={d=>send('item',{...versionOf(i),...d,
        image_url:d.removePhoto?null:i.image_url})}>
        {pics[i.id]&&<><img className="wh-image" src={pics[i.id]} alt=""/><label className="wh-check"><input name="removePhoto" type="checkbox"/>{t('Remove photo')}</label></>}
        <label>{t('Photo · JPG, PNG, WebP · 3 MB')}<input type="file" accept="image/jpeg,image/webp,image/png" name="photo"/></label>
        {field('sku_barcode','SKU / barcode',i.sku_barcode,'text',{readOnly:true,disabled:true,required:false,
            placeholder:t('Generated automatically on save'),dir:'ltr'})}
        {field('name_en','English name',i.name_en)}{field('name_ar','Arabic name',i.name_ar,'text',{dir:'rtl'})}
        <label>{t('Storage zone')}<select required name="zone_id" value={home} onChange={e=>setHome(val(e))}>{homes.map(z=><option value={z.id} key={z.id}>{z.code} · {name(z)}</option>)}</select></label>
        <ItemCategory key={home} zone={homes.find(z=>z.id===home)} original={home===i.zone_id?i:null}/>
        <div className="wh-pair">{field('quantity_total','Total quantity',i.quantity_total??1,'number')}
            {field('slots_per_unit','Slots per unit',i.slots_per_unit??1,'number',{min:1,max:10000})}</div>
        {field('notes','Notes',i.notes,'text',{required:false,maxLength:1000})}
    </Modal>;
}
function Condition({row:i}){
    const {send,t}=useWH();
    const options=Object.entries({damage:i.quantity_available,repair:i.damaged,release:i.damaged,fixed:i.repairing,found:i.missing}).filter(([,n])=>n>0);
    const [mode,setMode]=state(options[0]?.[0]);
    return <Modal title="Update condition" onSave={options.length?d=>send('condition',{...versionOf(i),...d}):null}>
        <Item i={i}/>{options.length?<><label>{t('Condition')}<select name="mode" value={mode} onChange={e=>setMode(val(e))}>{options.map(([k,n])=><option value={k} key={k}>{t(k)} ({n})</option>)}</select></label>
            {field('qty','Quantity',1,'number',{min:1,max:options.find(([k])=>k===mode)?.[1]})}
            {field('notes','Notes','','text',{required:false})}</>:<Empty text="No units to move"/>}
    </Modal>;
}

function Confirm({title,message,run}){
    return <Modal title={title} submit={title} onSave={run}><p>{message}</p></Modal>;
}
function Scan({match}){
    const {t,close}=useWH(),video=useRef(),[failed,fail]=state(false),done=useRef(false);
    function accept(s){
        if(!s.trim()||done.current)return;
        done.current=true;close();match(s.trim().toUpperCase());
    }
    useEffect(()=>{
        let controls,stream,stopped=false;
        const node=video.current;
        (async()=>{
            stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
            if(stopped){stream.getTracks().forEach(x=>x.stop());return}
            controls=await new BrowserMultiFormatReader().decodeFromStream(stream,node,result=>{
                if(result&&!stopped)accept(result.getText());
            });
            if(stopped)controls.stop();
        })().catch(()=>{stream?.getTracks().forEach(x=>x.stop());if(!stopped)fail(true)});
        return ()=>{stopped=true;controls?.stop();stream?.getTracks().forEach(x=>x.stop())};
    },[]);
    return <Modal title="Scan" submit="Use code" onSave={d=>accept(d.code)}>
        {failed?<small>{t('Camera unavailable. Enter the code below.')}</small>:<video muted playsInline ref={video}/>}
        {field('code','SKU / barcode','','text',{dir:'ltr',maxLength:40,autoFocus:true})}
    </Modal>;
}
function OrderForm({row:o={}}){
    const {t,items,name,people,send,pickOrder}=useWH();
    const editable=!o.id||o.status==='picking'&&!o.lines.some(l=>l.qty_scanned_out);
    const [lines,setLines]=state(o.lines||[{equipment_id:'',qty_requested:1}]);
    const patch=(k,key,v)=>setLines(lines.map((l,n)=>k===n?{...l,[key]:v}:l));
    const available=i=>i.free+(o.lines?.find(l=>l.equipment_id===i.id)?.qty_requested||0);
    return <Modal title={o.id?'Edit order':'New order'} onSave={d=>send('order',{...versionOf(o),...d,...(editable?{lines}:{} )},pickOrder)}>
        {field('order_ref','Order reference',o.order_ref,'text',{readOnly:!!o.id,maxLength:60})}
        {field('event_name','Event',o.event_name)}
        <label>{t('Assigned employee')}<select name="assigned_employee_id" required defaultValue={o.assigned_employee_id||''}>
            <option value="">—</option>{people.map(p=><option value={p.id} key={p.id}>{name(p)}</option>)}</select></label>
        <div className="wh-pair">{field('dispatch_date','Dispatch date',o.dispatch_date||today(),'date')}{field('return_due_date','Return due',o.return_due_date||today(),'date')}</div>
        {editable&&<><strong>{t('Pick list')}</strong>{lines.map((l,k)=><div className="wh-entry" key={k}>
            <select aria-label={t('Equipment')} required value={l.equipment_id} onChange={e=>patch(k,'equipment_id',val(e))}>
                <option value="">—</option>{items.filter(i=>available(i)>0).map(i=><option key={i.id} value={i.id}
                    disabled={lines.some((v,n)=>n!==k&&v.equipment_id===i.id)}>{i.sku_barcode} · {name(i)} ({available(i)})</option>)}</select>
            <input aria-label={t('Quantity')} type="number" required min="1" max={l.equipment_id?available(items.find(i=>i.id===l.equipment_id)):undefined} value={l.qty_requested} onChange={e=>patch(k,'qty_requested',val(e))}/>
            <Btn text="Remove" kind="icon red" icon={X} disabled={lines.length===1} onClick={()=>setLines(lines.filter((_,n)=>n!==k))}/>
        </div>)}
        <Btn text="Add line" icon={Plus} disabled={lines.length>=Math.min(500,items.length)} onClick={()=>setLines([...lines,{equipment_id:'',qty_requested:1}])}/></>}
    </Modal>;
}
function Return({order,line}){
    const {t,send,error}=useWH(),max=remaining(line);
    return <Modal title="Check in" submit="Check in" onSave={d=>{
        const n=Number(d.good)+Number(d.damaged)+Number(d.missing);
        if(!n||n>max)return error('Check the return quantity.');
        send('return',{...versionOf(order),equipment_id:line.equipment_id,...d});
    }}>
        <Item i={line.item}/><b>{t('Outstanding')} · {max}</b>
        <div className="wh-triple">{['good','damaged','missing'].map(k=>field(k,k,0,'number',{max}))}</div>
        <small>{t('Damaged units go to QC-HOLD. Missing units stay unavailable.')}</small>
        {field('notes','Return notes','','text',{required:false,maxLength:500})}
    </Modal>;
}
function Orders(){
    const {t,orders,open,manage,pickOrder,active,user,byId,people,name,send,busy,notify,items}=useWH();
    const o=orders.find(x=>x.id===active)||orders[0],picking=o?.status==='picking',done=o?.status==='completed';
    const writable=o&&(manage||o.assigned_employee_id===user)&&!done;
    const groups=o?route(o,byId):[],total=o?sum(o.lines,l=>l.qty_requested):0;
    const progress=o?sum(o.lines,l=>picking?l.qty_scanned_out:l.qty_scanned_in+l.qty_missing):0;
    const step=(l,qty)=>send('pick',{...versionOf(o),equipment_id:l.equipment_id,qty});
    const back=line=>open({kind:'return',order:o,line});
    function match(sku){
        const l=groups.flatMap(([,lines])=>lines).find(l=>l.item?.sku_barcode===sku);
        if(!l||!(picking?l.qty_requested-l.qty_scanned_out:remaining(l)))return notify('No outstanding line for this code');
        if(picking)step(l,1);else back(l);
    }
    return <>
        <div className="wh-line"><h2>{t('Picking & returns')}</h2>{manage&&<Btn icon={Plus} text="New order" kind="primary" disabled={!items.some(i=>i.free>0)} onClick={()=>open({kind:'order'})}/>}</div>
        {!o?<Empty text="No orders. Add available stock to start."/>:<div className="wh-split">
            <section className="wh-side">{orders.map(x=><button key={x.id} type="button" aria-pressed={x.id===o.id} onClick={()=>pickOrder(x.id)}>
                <small>{x.order_ref} · {x.dispatch_date}</small><strong>{x.event_name}</strong><Tag type={x.status}/></button>)}</section>
            <section className="wh-card">
                <div className="wh-line"><h2>{o.order_ref} · {o.event_name}</h2><Actions row={o} type="order" remove={picking||done} edit={()=>open({kind:'order',row:o})}/></div>
                <div className="wh-line"><span>{name(people.find(p=>p.id===o.assigned_employee_id))}</span><Tag type={o.status}/></div>
                <small>{t('Dispatch date')} · {o.dispatch_date}　{t('Return due')} · {o.return_due_date}</small>
                <div className="wh-line"><strong>{t(picking?'Stage in A':'Returns')} · <bdi>{progress} / {total}</bdi></strong>
                    {writable&&progress<total&&<Btn text="Scan" icon={ScanLine} kind="primary" disabled={busy} onClick={()=>open({kind:'scan',match})}/>}</div>
                <progress max={total} value={progress}/>
                {groups.map(([code,lines])=><div key={code}>
                    {lines[0].item&&<div className="wh-flex"><Zone zone={lines[0].item.zone}/><strong>{name(lines[0].item.zone)}</strong></div>}
                    {lines.map(l=><div key={l.id} className="wh-row">
                        <div><Item i={l.item}/><small dir="ltr">{l.item?.location_code}</small></div>
                        {picking?<div className="wh-tools">
                            {writable&&<Btn text="Undo one" disabled={busy||!l.qty_scanned_out} onClick={()=>step(l,-1)}>−</Btn>}
                            <bdi>{l.qty_scanned_out} / {l.qty_requested}</bdi>
                            {writable&&<Btn text="Stage one" disabled={busy||l.qty_scanned_out===l.qty_requested} onClick={()=>step(l,1)}>+</Btn>}</div>:
                            <div><small>{t('good')} · {l.qty_scanned_in-l.qty_damaged}　{t('damaged')} · {l.qty_damaged}　{t('missing')} · {l.qty_missing}</small>
                                <small>{l.damage_notes}</small>{!!remaining(l)&&<b>{t('Outstanding')} · {remaining(l)}</b>}</div>}
                        {writable&&!picking&&!!remaining(l)&&<Btn text="Check in" disabled={busy} onClick={()=>back(l)}/>}
                    </div>)}
                </div>)}
                {writable&&picking&&<footer><Btn icon={Truck} text="Dispatch" kind="primary" disabled={busy||progress!==total}
                    onClick={()=>open({kind:'confirm',title:'Dispatch',message:t('Send staged equipment to the event?'),run:()=>send('dispatch',versionOf(o))})}/></footer>}
            </section>
        </div>}
    </>;
}

function StartCount(){
    const {t,send,zones,name,pickCount,go}=useWH();
    return <Modal title="Start count" submit="Start count" onSave={d=>send('start_count',d,id=>{pickCount(id);go(3)})}>
        <label>{t('Zone')}<select required name="zone_id" defaultValue=""><option value="">—</option>
            {zones.map(z=><option key={z.id} value={z.id}>{z.code} · {name(z)}</option>)}</select></label>
        <small>{t('15 minutes per zone')}</small>
    </Modal>;
}
function Timer({from}){
    const [now,setNow]=state(Date.now());
    useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(id)},[]);
    const s=Math.max(0,Math.ceil((Date.parse(from)-now)/1000)+900);
    return <span className="wh-flex"><Clock size={16}/><bdi>{Math.floor(s/60)}:{String(s%60).padStart(2,'0')}</bdi></span>;
}
function Counts(){
    const {t,counts,open,pickCount,audit,zones,name,people}=useWH();
    const c=counts.find(x=>x.id===audit)||counts[0];
    const zoneOf=x=>zones.find(z=>z.id===x.zone_id);
    return <>
        <div className="wh-line"><h2>{t('Weekly counts')}</h2><Btn text="Start count" kind="primary" icon={Plus} onClick={()=>open({kind:'start'})}/></div>
        {!c?<Empty text="No counts yet"/>:<div className="wh-split">
            <section className="wh-side">{counts.map(x=><button type="button" key={x.id} aria-pressed={x.id===c.id} onClick={()=>pickCount(x.id)}>
                <small>{x.audit_date} · {name(people.find(p=>p.id===x.audited_by))}</small>
                <strong>{name(zoneOf(x))} · {x.items_checked}/{x.lines.length}</strong><Tag type={x.status}/></button>)}</section>
            <Audit key={c.version} c={c} zone={zoneOf(c)}/>
        </div>}
    </>;
}
function Audit({c,zone}){
    const {t,name,byId,manage,send,open,busy,scratch}=useWH();
    const local=scratch.get(c.version);
    const draft=c.status==='draft',[lines,update]=state(local?.lines||c.lines.map(({equipment_id,counted,notes,expected})=>({equipment_id,counted,notes,expected})));
    const patch=(id,key,v)=>{
        const next=lines.map(l=>l.equipment_id===id?{...l,[key]:v}:l);
        scratch.set(c.version,{...scratch.get(c.version),lines:next});
        update(next);
    };
    const checked=lines.filter(l=>l.counted!=null),diff=checked.filter(l=>l.counted!==l.expected);
    return <form className="wh-card" onSubmit={e=>{
        e.preventDefault();
        const action=e.nativeEvent.submitter?.value||'save_count';
        if(draft)send(action,{...versionOf(c),notes:input(e.currentTarget).notes,lines},()=>scratch.delete(c.version));
    }}>
        <div className="wh-line"><h2>{name(zone)}</h2><Actions row={c} type="count"/></div>
        <div className="wh-line"><strong>{t('Checked')} · {checked.length}/{lines.length}</strong><Tag type={diff.length?'damaged':'ready'}>{t('Differences')} · {diff.length}</Tag>
            {draft&&<Timer from={c.created_at}/>}</div>
        <progress max={lines.length} value={checked.length}/>
        {lines.map(l=>{
            const i=byId.get(l.equipment_id),delta=l.counted==null?0:l.counted-l.expected;
            return <div className="wh-row wh-audit" key={l.equipment_id}>
                <div><Item i={i}/><small>{i?.location_code} · {t('Expected')} {l.expected}</small></div>
                <label>{t('Counted')} {delta!==0&&<b>({delta>0?'+':''}{delta})</b>}
                    <input type="number" min="0" max="1000000" readOnly={!draft} value={l.counted??''}
                        onChange={e=>patch(l.equipment_id,'counted',val(e)===''?null:Number(val(e)))}/></label>
                <input placeholder={t('Notes')} aria-label={t('Notes')} readOnly={!draft} maxLength={300} value={l.notes??''} onChange={e=>patch(l.equipment_id,'notes',val(e))}/>
            </div>;
        })}
        {field('notes','Count notes',local?.notes??c.notes,'text',{readOnly:!draft,required:false,maxLength:500,onChange:e=>scratch.set(c.version,{lines,notes:val(e)})})}
        {draft&&<footer><Btn text="Save draft" type="submit" value="save_count" disabled={busy}/>
            <Btn text="Submit count" kind="primary" type="submit" value="submit_count" disabled={busy||checked.length!==lines.length}/></footer>}
        {manage&&c.status==='submitted'&&!!diff.length&&(zone&&!special(zone.code)?
            <footer><Btn text="Adjust stock" kind="primary" disabled={busy} onClick={()=>open({kind:'confirm',title:'Adjust stock',
                message:t('Apply counted differences to total and available quantities?'),run:()=>send('adjust',versionOf(c))})}/></footer>:
            <small>{t('Reconcile staging and QC differences through orders and condition updates.')}</small>)}
    </form>;
}
import {createPortal} from 'react-dom';
function barcode(code){
    const canvas=document.createElement('canvas');
    JsBarcode(canvas,code,{format:'CODE128',displayValue:false,width:3,height:150,margin:32});
    return canvas.toDataURL();
}
function EquipmentLabel({item,image,format}){
    const {name}=useWH();
    return <div className={'wh-label '+format}>
        <img alt={item.sku_barcode} src={image}/><div><strong>{name(item)}</strong>
            <b dir="ltr">{item.location_code}</b><span dir="ltr">{item.sku_barcode}</span></div>
    </div>;
}
function SingleLabel({item}){
    const {lang,t}=useWH();
    const [image]=state(()=>{try{return barcode(item.sku_barcode)}catch{return null}});
    if(!image)return <p role="alert">{t('Could not generate labels.')} <bdi>{item.sku_barcode}</bdi></p>;
    const sheet=<div className="wh-sheet" dir={lang==='ar'?'rtl':'ltr'}>
        <EquipmentLabel item={item} image={image} format="bar"/>
    </div>;
    return <div className="wh-single">
        {sheet}
        <Btn text="Print label" icon={Printer} kind="primary" onClick={()=>window.print()}/>
        {createPortal(<div id="wh-print">{sheet}</div>,document.body)}
    </div>;
}
function Labels(){
    const {items,t,selected,select,lang,name}=useWH();
    const [four,repeat]=state(false),[format,change]=state('qr'),[images,ready]=state(null),[failed,fail]=state(false);
    const list=items.filter(i=>selected.includes(i.id));
    useEffect(()=>{
        let stop=false;
        ready(null);fail(false);
        Promise.all(list.map(async i=>{
            const code=i.sku_barcode;
            if(format==='qr')return QRCode.toDataURL(code,{width:320,margin:4});
            return barcode(code);
        })).then(x=>{if(!stop)ready(x)}).catch(()=>{if(!stop)fail(true)});
        return ()=>{stop=true};
    },[items,selected,format]);
    const sheet=images&&list.length>0&&<div className="wh-sheet" dir={lang==='ar'?'rtl':'ltr'}>
        {list.flatMap((i,n)=>Array.from({length:four?4:1},(_,k)=>
            <EquipmentLabel item={i} image={images[n]} format={format} key={i.id+k}/>))}
    </div>;
    return <>
        <div className="wh-line"><h2>{t('Equipment labels')}</h2>
            <Btn text="Print" kind="primary" icon={Printer} disabled={!sheet} onClick={()=>window.print()}/></div>
        <section className="wh-card">
            <div className="wh-pair"><label>{t('Add equipment')}<select value="" onChange={e=>select([...selected,val(e)])}>
                <option value="" disabled>—</option>{items.filter(i=>!selected.includes(i.id)).map(i=><option key={i.id} value={i.id}>{i.sku_barcode} · {name(i)}</option>)}</select></label>
                <label>{t('Label type')}<select value={format} onChange={e=>change(val(e))}><option value="qr">{t('QR code')}</option><option value="bar">{t('Barcode (Code 128)')}</option></select></label>
            </div>
            <label className="wh-check"><input type="checkbox" checked={four} onChange={e=>repeat(e.target.checked)}/>{t('Flight case · four identical sides')}</label>
            <div className="wh-tools">{list.map(i=><Btn icon={X} key={i.id} aria-label={t('Remove')+' '+i.sku_barcode} onClick={()=>select(selected.filter(id=>id!==i.id))}>{i.sku_barcode}</Btn>)}</div>
        </section>
        {!list.length?<Empty text="Select equipment to preview labels"/>:failed?<p role="alert">{t('Could not generate labels.')}</p>:sheet||<small>{t('Loading…')}</small>}
        {sheet&&createPortal(<div id="wh-print">{sheet}</div>,document.body)}
    </>;
}

function DownloadTemplate(){
    const {t,busy,currentCatalog}=useWH();
    const [pending,setPending]=state(false),[problem,report]=state('');
    const alive=useRef(true);
    useEffect(()=>()=>{alive.current=false},[]);
    async function download(){
        if(pending||busy)return;
        setPending(true);report('');
        try{
            const {zones,categories,items}=await currentCatalog();
            if(!alive.current)return;
            if(!window.XLSX?.CFB){report('Excel is unavailable. Reload and try again.');return}
            const bytes=warehouseTemplate(window.XLSX,template,zones,categories,items);
            const file=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
            const link=document.createElement('a');
            link.download='Warehouse-Inventory.xlsx';
            link.href=URL.createObjectURL(file);
            document.body.appendChild(link);
            try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000)}
        }catch(e){
            if(alive.current)report(e?.code==='42501'?'Access denied':'Could not prepare the latest template. Try again.');
        }finally{if(alive.current)setPending(false)}
    }
    return <>
        <Btn icon={Download} kind="wh-template" text={pending?'Preparing template…':'Excel template'} disabled={pending||busy} onClick={download}/>
        {problem&&<small role="alert">{t(problem)}</small>}
    </>;
}

function ExcelImport(){
    const {t,name,currentCatalog,send,find,filter,limit,error,go}=useWH();
    const [result,setResult]=state(null),[reading,read]=state(false),[page,setPage]=state(0);
    const latest=useRef(0);
    useEffect(()=>()=>{latest.current++},[]);
    async function check(e){
        const file=e.target.files[0];
        if(!file)return;
        const token=++latest.current;
        e.target.value='';
        setResult(null);error('');read(true);setPage(0);
        try{
            if(!file.size||file.size>maxBytes||!file.name.toLowerCase().endsWith('.xlsx')){
                error('Use a standard .xlsx file up to 2 MB.');return;
            }
            const live=await currentCatalog().catch(e=>{
                if(token===latest.current)error(e?.code==='42501'?'Access denied':'Could not load inventory. Retry.');
            });
            if(!live||token!==latest.current)return;
            const report=readInventory(window.XLSX,await file.arrayBuffer(),live.zones,live.categories,live.items);
            if(token!==latest.current)return;
            if(report.message)error(report.message);
            else {
                const key=(zone,category)=>zone+':'+category.trim().toLowerCase();
                const saved=new Set(live.categories.map(c=>key(c.zone_id,c.name)));
                const additions=new Map();
                for(const {item} of report.rows){
                    const id=key(item.zone_id,item.category);
                    if(!saved.has(id))additions.set(id,item.location_code[0]+' · '+item.category);
                }
                setResult({...report,file:file.name,additions:[...additions.values()]});
            }
        }catch{if(token===latest.current)error('Could not read this workbook. Save a fresh .xlsx copy.')}
        finally{if(token===latest.current)read(false)}
    }
    const rows=result?.rows||[],issues=result?.errors||[];
    const count=issues.length||rows.length;
    function submit(){
        send('import',{rows},()=>{
            find('');filter('');limit('');go(1);
        });
    }
    return <Modal title="Import Excel" submit="Import items" onSave={rows.length&&!issues.length?submit:null}>
        <div className="wh-import">
            <small>{t('Add new SKUs only. Existing stock stays unchanged. All imported units start as available.')}</small>
            <small>{t('Use one row per SKU, up to 500 rows. Leave slots blank for 1 slot per unit.')}</small>
            <small>{t('Leave SKU cells blank for automatic codes. Importing those rows again creates new items.')}</small>
            <small>{t('Choose a zone first to see its categories. The Zones sheet is for reference only.')}</small>
            <small>{t('Locations are suggested again at import. Type a location over the formula to keep a specific shelf.')}</small>
            <div className="wh-tools"><DownloadTemplate/>
                <label className="wh-btn"><Upload size={17}/>{t('Choose Excel file')}
                    <input type="file" accept=".xlsx" disabled={reading} onChange={check}/>
                </label></div>
            {reading&&<p role="status">{t('Reading workbook…')}</p>}
            {result&&<>
                <small dir="auto">{result.file}</small>
                {issues.length?<><b role="alert">{t('Correct these cells and choose the file again.')} ({issues.length})</b>
                    {issues.slice(page*8,page*8+8).map(({address,message},k)=>
                        <div key={k}><bdi><strong>{address}</strong></bdi> · {t(message)}</div>)}</>:
                    <><strong>{t('New SKUs')} · {rows.length}　{t('Total quantity')} · {sum(rows,r=>r.item.quantity_total)}</strong>
                    <div className="wh-preview">{rows.slice(page*8,page*8+8).map(({number,item:i})=>
                        <div key={number} className="wh-row">
                            <div><strong>{name(i)}</strong><small><bdi>{t('Automatic SKU')}</bdi> · {i.category} · {t('Row')} {number}</small></div>
                            <bdi>{i.location_code}</bdi><span>{t('Quantity')} · {i.quantity_total}</span>
                            <small>{t('Slots per unit')} · {i.slots_per_unit}</small>
                        </div>)}</div>
                    {!!result.additions.length&&<div className="wh-new-categories">
                        <strong>{t('New categories')} ({result.additions.length})</strong>
                        <div className="wh-tools">{result.additions.map(label=><Tag key={label}><bdi>{label}</bdi></Tag>)}</div>
                        <label className="wh-check"><input type="checkbox" required/>{t('Create these categories during import')}</label>
                    </div>}
                    <small>{t('Confirm to import every row in this workbook.')}</small></>}
                {count>8&&<div className="wh-tools">
                    <Btn text="Previous" disabled={!page} onClick={()=>setPage(page-1)}/>
                    <bdi>{page+1} / {Math.ceil(count/8)}</bdi>
                    <Btn text="Next" disabled={(page+1)*8>=count} onClick={()=>setPage(page+1)}/>
                </div>}
            </>}
        </div>
    </Modal>;
}
