/* Pure saved-part field grid shared by the BoM and assembly viewers. */
((root) => {
'use strict';
const MAX_PARTS = 100000;
const PRESETS=[{id:'value-footprint',label:'Value + footprint',keys:['Value','Footprint']},{id:'value',label:'Value',keys:['Value']},{id:'footprint',label:'Footprint',keys:['Footprint']},{id:'assembly',label:'Assembly status',keys:['Assembly']},{id:'procurement',label:'Procurement status',keys:['status']},{id:'rate',label:'Rate (unit price)',keys:['Unit price','Currency']},{id:'custom',label:'Custom fields',keys:null}];
function preset(descriptors,id){const selected=PRESETS.find(p=>p.id===id);if(!selected)throw Error('Unknown BoM grouping preset.');return descriptors.map(f=>selected.keys?{...f,groupBy:selected.keys.includes(f.key),show:f.show||selected.keys.includes(f.key)}:{...f});}
const DEFAULTS = ['Reference','Value','Footprint','Qty','DNP','Exclude from BoM','Assembly'];
const MANAGEMENT = ['Manufacturer','MPN','Supplier','SKU','Notes','status','Unit price','Currency','Assembly'];
const text = v => String(v ?? '');
const normalize = key => text(key).trim().toLocaleLowerCase();
const aliases = new Map([
 ['reference','Reference'],['references','Reference'],['ref','Reference'],['designator','Reference'],
 ['value','Value'],['footprint','Footprint'],['library id','Footprint'],
 ['qty','Qty'],['quantity','Qty'],['dnp','DNP'],['dni','DNP'],
 ['exclude from bom','Exclude from BoM'],['excluded from bom','Exclude from BoM'],['assembly','Assembly']
]);
function check(parts) {
 if (!Array.isArray(parts) || parts.length > MAX_PARTS) throw Error('BoM field table part limit exceeded.');
}
function lookup(record, key) {
 if (!record || typeof record !== 'object') return undefined;
 if (Object.prototype.hasOwnProperty.call(record,key)) return record[key];
 const match = Object.keys(record).find(k => normalize(k) === normalize(key));
 return match === undefined ? undefined : record[match];
}
function value(part, key) {
 if (!part) return '';
 switch (aliases.get(normalize(key)) || key) {
  case 'Reference': return text(part.reference);
  case 'Value': return text(part.value ?? lookup(part.properties,'Value'));
  case 'Footprint': return text(part.footprint ?? lookup(part.properties,'Footprint') ?? lookup(part.properties,'Library ID'));
  case 'Qty': return '1';
  case 'DNP': return part.populated === false ? 'Yes' : 'No';
  case 'Exclude from BoM': return part.excluded ? 'Yes' : 'No';
  case 'Assembly': return text(lookup(part.management,'Assembly') ?? lookup(part.properties,'Assembly'));
  default: return text(lookup(part.management,key) ?? lookup(part.properties,key));
 }
}
function fields(parts) {
 check(parts);
 const result = DEFAULTS.map(key => ({key,label:key,show:true,groupBy:key==='Value'||key==='Footprint'}));
 const seen = new Set(DEFAULTS.map(normalize));
 const add = key => {
  key = text(key).trim(); if (!key) return;
  const canonical = aliases.get(normalize(key)) || key;
  if (seen.has(normalize(canonical))) return;
  seen.add(normalize(canonical)); result.push({key:canonical,label:canonical,show:false,groupBy:false});
 };
 MANAGEMENT.forEach(add);
 const discovered = new Set();
 for (const part of parts) for (const record of [part?.properties,part?.management]) {
  if (record && typeof record==='object') Object.keys(record).forEach(key=>discovered.add(key));
 }
 [...discovered].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).forEach(add);
 return result;
}
function rows(parts, descriptors, groupEnabled=false) {
 check(parts);
 if (!Array.isArray(descriptors)) throw Error('BoM field descriptors must be an array.');
 const keys = [...new Set(descriptors.map(f=>f.key))];
 const grouping = descriptors.filter(f=>f.groupBy && !['Reference','Qty'].includes(aliases.get(normalize(f.key))||f.key)).map(f=>f.key);
 // Reference can be explicitly selected as a grouping field; quantity is computed.
 if (descriptors.some(f=>f.groupBy&&(aliases.get(normalize(f.key))||f.key)==='Reference')) grouping.push('Reference');
 if(grouping.includes('Unit price')&&!grouping.includes('Currency'))grouping.push('Currency');
 const groupValue=(part,key)=>{const saved=value(part,key);if(key==='Unit price'&&saved.trim()!==''&&Number.isFinite(Number(saved))&&Number(saved)>=0)return ['price',Number(saved)];return ['saved',saved];};
 const buckets = new Map();
 for (let index=0;index<parts.length;index++) {
  const part = parts[index];
  const key = groupEnabled ? JSON.stringify([text(part.path),text(part.object?.kind??part.kind),part.populated!==false,!!part.excluded,...grouping.map(k=>groupValue(part,k))]) : index;
  let bucket = buckets.get(key); if (!bucket) {bucket=[];buckets.set(key,bucket);} bucket.push(part);
 }
 return [...buckets.values()].map(members=> {
  const reference = members.map(p=>value(p,'Reference')).join(', ');
  const values = Object.create(null);
  for (const key of keys) {
   const canonical=aliases.get(normalize(key))||key;
   if (canonical==='Qty') values[key]=text(members.length);
   else if (canonical==='Reference') values[key]=reference;
   else { const first=value(members[0],key); values[key]=members.every(p=>value(p,key)===first||(key==='Unit price'&&JSON.stringify(groupValue(p,key))===JSON.stringify(groupValue(members[0],key))))?first:'<mixed>'; }
  }
  return {parts:members,quantity:members.length,reference,values};
 });
}
// KiCad's symbol fields table stores its active view and project presets in .kicad_pro.
const NATIVE_BUILTINS = new Map([
 ['Reference','Reference'],['Value','Value'],['Footprint','Footprint'],['Datasheet','Datasheet'],['Description','Description'],
 ['${QUANTITY}','Qty'],['${ITEM_NUMBER}','Item number'],['${DNP}','DNP'],
 ['${EXCLUDE_FROM_BOM}','Exclude from BOM'],['${EXCLUDE_FROM_BOARD}','Exclude from Board'],
 ['${EXCLUDE_FROM_SIM}','Exclude from Simulation'],['${EXCLUDE_FROM_POS_FILES}','Exclude from Position Files']
]);
const DEFAULT_NATIVE_ORDER=['Reference','${QUANTITY}','Value','Footprint','Datasheet','${DNP}','${EXCLUDE_FROM_BOM}','${EXCLUDE_FROM_BOARD}','${EXCLUDE_FROM_SIM}','${EXCLUDE_FROM_POS_FILES}'];
const INTERNAL_FIELDS=new Set(['lib_id','layer','width','drill','size','unit','Layers','Net','Angle','Library ID','DNP','Exclude from BOM','Exclude from board']);
const has=(record,key)=>record!=null&&Object.hasOwn(record,key);
const safeField=name=>typeof name==='string'&&name.length>0&&name.length<=256&&!/[\x00-\x1f\x7f]/.test(name);
function nativeViews(content){
 if(typeof content!=='string'||content.length>4*1024*1024)return [];
 let schematic;
 try{schematic=JSON.parse(content)?.schematic;}catch{return [];}
 const parse=(view,id)=>{
  if(!Array.isArray(view?.fields_ordered)||view.fields_ordered.length>1024)return null;
  const columns=new Map();
  for(const field of view.fields_ordered){
   if(!safeField(field?.name)||typeof field.show!=='boolean'||columns.has(field.name))continue;
   columns.set(field.name,{key:field.name,label:safeField(field.label)?field.label:field.name,show:field.show,groupBy:field.group_by===true});
  }
  if(!columns.size)return null;
  return {id,name:id==='active'?'Saved KiCad view':safeField(view.name)?view.name:'KiCad preset',columns:[...columns.values()],grouped:view.group_symbols===true,excludeDnp:view.exclude_dnp===true,includeExcluded:view.include_excluded_from_bom===true,sortField:view.sort_field,sortAscending:view.sort_asc!==false};
 };
 return [parse(schematic?.bom_settings,'active'),...(Array.isArray(schematic?.bom_presets)?schematic.bom_presets.slice(0,64).map((view,index)=>parse(view,'preset-'+index)):[])].filter(Boolean);
}
function nativeFields(parts,view){
 check(parts);
 const saved=new Map();
 for(const part of parts){
  const names=part.saved?.properties??Object.keys(part.properties||{}).filter(key=>!INTERNAL_FIELDS.has(key)).map(name=>({name}));
  for(const {name,visible} of names){
   if(!safeField(name))continue;
   if(!saved.has(name))saved.set(name,{visible:0,hidden:0});
   if(typeof visible==='boolean')saved.get(name)[visible?'visible':'hidden']++;
  }
  for(const name of part.nativeVariantFields||[])if(safeField(name)&&!saved.has(name))saved.set(name,{visible:0,hidden:0});
 }
 const configured=view?.columns.filter(field=>saved.has(field.key)||NATIVE_BUILTINS.has(field.key)||field.key.startsWith('${'));
 const defaults=DEFAULT_NATIVE_ORDER.map(key=>({key,label:NATIVE_BUILTINS.get(key),show:true,groupBy:key==='Value'||key==='Footprint'}));
 const columns=new Map((configured||defaults).map(field=>[field.key,field]));
 for(const key of [...NATIVE_BUILTINS.keys(),...saved.keys()]){
  if(!columns.has(key))columns.set(key,{key,label:NATIVE_BUILTINS.get(key)||key,show:!view&&saved.has(key),groupBy:false});
 }
 return [...columns.values()].map(field=>({...field,canvas:saved.get(field.key)||null}));
}
function nativeValue(part,key,{quantity=1,index=1}={}){
 const props=part.properties;
 switch(key){
  case 'Reference':return text(part.reference);
  case 'Footprint':return text(props?.Footprint||props?.['Library ID']);
  case '${QUANTITY}':return String(quantity);
  case '${ITEM_NUMBER}':return String(index);
  case '${DNP}':return part.populated===false?'DNP':'';
  case '${EXCLUDE_FROM_BOM}':return part.excludeFromBom?'Excluded from BOM':'';
  case '${EXCLUDE_FROM_BOARD}':return props?.['Exclude from board']==='Yes'?'Excluded from board':'';
  case '${EXCLUDE_FROM_SIM}':return part.bomExclusions?.simulation?'Excluded from simulation':'';
  case '${EXCLUDE_FROM_POS_FILES}':return part.bomExclusions?.position?'Excluded from position files':'';
  default:return has(props,key)?text(props[key]):'';
 }
}
const api={fields,value,rows,preset,nativeViews,nativeFields,nativeValue,PRESETS,MAX_PARTS};
root.KiCadBomFieldTable=api;
if (typeof module==='object'&&module.exports) module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
