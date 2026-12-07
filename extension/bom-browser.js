/* Filename discovery only: selected contents are validated by the BoM importer. */
((root)=>{'use strict';
 const safe=p=>typeof p==='string'&&p.length<=1024&&!/[\\:?#\u0000-\u001f]/.test(p)&&!p.startsWith('/')&&p.split('/').every(s=>s&&s!=='.'&&s!=='..');
 const naturalOrder=new Intl.Collator(undefined,{numeric:true});
 const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 const fields=root.KiCadBomFieldTable||(typeof module==='object'&&module.exports?require('./bom-field-table.js'):null);
 const analytics=root.KiCadBomAnalytics||(typeof module==='object'&&module.exports?require('./bom-analytics.js'):null);
 function distance(a,b){if(Math.abs(a.length-b.length)>2)return 3;let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length];}
 function rank(files,current=''){
  const folder=current.slice(0,current.lastIndexOf('/')+1),stem=normalize(current.split('/').pop().replace(/\.[^.]+$/,'')),seen=new Set(),out=[];
  for(const entry of (Array.isArray(files)?files:[]).slice(0,20000)){
   const path=typeof entry==='string'?entry:entry?.path;if(!safe(path)||!/\.(csv|tsv)$/i.test(path)||seen.has(path))continue;seen.add(path);
   const name=path.split('/').pop().replace(/\.[^.]+$/,''),key=normalize(name).slice(0,160),tokens=name.toLowerCase().split(/[^a-z0-9]+/),same=path.slice(0,path.lastIndexOf('/')+1)===folder;
   let score=0,reason='CSV / TSV file';
   if(stem&&key===stem){score=90;reason='Matches drawing name';}
   if(/bom|billofmaterials/.test(key)){score=stem&&key.includes(stem)?100:80;reason='BoM filename';}
   else if(tokens.some(t=>['parts','partlist','partslist'].includes(t))){score=65;reason='Parts list filename';}
   else if(stem.length>=4&&key.length>=4&&distance(key,stem)<=2){score=60;reason='Similar drawing name';}
   else if(key.length<=5&&distance(key,'bom')<=1){score=55;reason='Similar BoM filename';}
   if(score&&same)score+=15;out.push({path,score,reason});
  }
  return out.sort((a,b)=>b.score-a.score||a.path.localeCompare(b.path));
 }
 function resolveDrawing(objects,files,{rootFile,sheets=[],snapshot,views=[]}={}){
  const compatibility=root.KiCadFileCompatibility||(typeof module==='object'&&module.exports?require('./file-compatibility.js'):null),diff=root.KiCadDesignDiff||(typeof module==='object'&&module.exports?require('./design-diff.js'):null),resolvers=new Map(),warnings=[];
  const warn=text=>{if(warnings.length<1000&&!warnings.includes(text))warnings.push(text);};
  const resolver=path=>{if(resolvers.has(path))return resolvers.get(path);const source=files.find(file=>file.path===path);let ast=[];try{if(source)ast=snapshot?diff.preparedFile(snapshot,path):diff.parse(source.content,{libraries:source.legacyLibraries});else warn(path+': saved variable context is unavailable.');}catch(error){warn(path+': variable context could not be read: '+error.message);}const result=compatibility?.textResolver(ast,{textVariables:source?.textVariables,path,sheetNumber:sheets.findIndex(sheet=>sheet.path===path)+1,sheetCount:sheets.length,sheetName:path===rootFile?'/':'/'+path.split('/').at(-1).replace(/\.(?:kicad_sch|sch)$/i,'')+'/',...(compatibility?.textContext?.(files,path,{rootFile,parse:(content,file)=>snapshot?diff.preparedFile(snapshot,file.path):diff.parse(content,{libraries:file.legacyLibraries})})||{})},text=>warn(path+': '+text));resolvers.set(path,result);return result;};
  const expressions=[...new Set(views.flatMap(view=>view.columns.map(field=>field.key)))].filter(name=>name.startsWith('${'));
  const partCount=objects.filter(object=>object.kind==='symbol'||object.kind==='footprint').length;
  const maxExpressions=Math.floor(1000000/Math.max(1,partCount));
  if(expressions.length>maxExpressions){expressions.length=maxExpressions;warn('Some KiCad BoM expression columns exceed the project evaluation budget.');}
  return {objects:objects.map(object=>{if(!['symbol','footprint'].includes(object.kind))return object;
   const saved=expressions.length?{...object.properties}:object.properties;
   for(const name of expressions)if(!Object.hasOwn(saved,name)&&!['${QUANTITY}','${ITEM_NUMBER}','${DNP}','${EXCLUDE_FROM_BOM}','${EXCLUDE_FROM_BOARD}','${EXCLUDE_FROM_SIM}','${EXCLUDE_FROM_POS_FILES}'].includes(name))saved[name]=name;
   if(!Object.values(saved||{}).some(value=>typeof value==='string'&&(value.includes('${')||value.includes('@{'))))return object;
   const resolved=resolver(object.path)?.properties(saved);if(!resolved){if(Object.values(object.properties||{}).some(value=>String(value).includes('${')))warn(object.path+': text variable resolver is unavailable.');return object;}return{...object,properties:resolved.values,variableProvenance:resolved.provenance};}),warnings};
 }
 function changedPartIds(saved,variant){
  const originals=new Map(saved.filter(part=>part.kind==='symbol'||part.kind==='footprint').map(part=>[part.id,part]));
  const changed=new Set();
  for(const part of variant){
   const original=originals.get(part.id);
   if(!original)continue;
   if(part.populated!==original.populated||part.excludeFromBom!==original.excludeFromBom||Boolean(part.excludeFromBoard)!==Boolean(original.excludeFromBoard)||
      Boolean(part.bomExclusions?.simulation)!==Boolean(original.bomExclusions?.simulation)||
      Boolean(part.bomExclusions?.position)!==Boolean(original.bomExclusions?.position)||
      Object.keys(part.properties).some(key=>part.properties[key]!==original.properties[key]))changed.add(part.id);
  }
  return changed;
 }
 function mount({document,holder,scope,inventory,url,onDrawing,loadDrawing,companion,onSelect,onHover,onFrame,onVariantChange}){
  const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const bar=make('div'),saved=make('div'),actions=make('div'),notice=make('p'),stage=make('div');
  const label=make('label','Saved BoM'),select=make('select'),all=make('input'),allLabel=make('label');
  const open=make('button','Open'),native=make('button','Drawing parts');
  const addIcon=(node,name)=>{if(root.KiCadUIIcons)node.prepend(root.KiCadUIIcons.icon(name));};
  bar.className='bom-browser-tools';
  saved.className='bom-saved-controls';
  saved.setAttribute('role','group');
  saved.setAttribute('aria-label','Saved BoM source');
  actions.className='bom-source-actions';
  actions.setAttribute('role','group');
  actions.setAttribute('aria-label','Other BoM sources');
  label.className='bom-source-picker';
  allLabel.className='bom-source-option';
  stage.className='bom-browser-stage';
  notice.setAttribute('role','status');
  select.setAttribute('aria-label','Saved BoM file');
  select.append(option('','Finding saved BoM files…'));
  all.type='checkbox';
  select.disabled=all.disabled=open.disabled=true;
  allLabel.append(all,make('span','All CSV / TSV'));
  allLabel.title='Include CSV and TSV files without a BoM filename';
  label.append(select);
  open.type=native.type='button';
  open.setAttribute('aria-label','Open saved BoM');
  addIcon(open,'folder');
  addIcon(native,'parts');
  native.addEventListener('click',loadDrawing?()=>showNative():onDrawing);
  saved.append(label,open,allLabel);
  actions.append(native);
  bar.append(saved,actions);
  holder.replaceChildren(bar,notice,stage);
  holder.classList.add('bom-browser');
  let entries=[],loaded=false,promise=null,dead=false,nativeLoaded=false,parts=[],selected=null,viewTicket=0,frame=null,showingNative=!!loadDrawing,partRows=new Map(),partSignature='',variantLabel='Saved design';
  const tableHost=make('div'),companionPane=make('div'),drawingHost=make('div'),viewTools=make('div'),viewModes=make('div'),drawingChoice=make('select'),viewButtons=new Map();
  tableHost.className='bom-browser-parts';companionPane.className='bom-browser-companion';
  drawingHost.className='bom-browser-viewport';drawingHost.hidden=true;
  viewTools.className='bom-browser-views';viewTools.setAttribute('role','group');viewTools.setAttribute('aria-label','BoM companion view');
  viewModes.className='bom-view-modes';
  viewModes.setAttribute('role','group');
  viewModes.setAttribute('aria-label','Drawing view');
  drawingChoice.setAttribute('aria-label','Companion drawing');drawingChoice.hidden=true;
  if(loadDrawing){const importButton=make('button','Import CSV / iBOM');importButton.type='button';addIcon(importButton,'import');importButton.addEventListener('click',()=>{const frame=make('iframe');frame.title='Import CSV or iBOM';frame.src=url('bom-viewer.html')+'?embeddedBom=1';showingNative=false;viewTicket++;stage.replaceChildren(frame);onFrame?.(null);notice.textContent='Imported files are separate from the saved drawing parts.';});actions.append(importButton);for(const [mode,title,icon]of [['none','Parts only','menu'],['schematic','Schematic','sheet'],['layout','Layout','board'],['3d','3D','cube']]){
   const button=make('button',title);
   button.type='button';
   button.setAttribute('aria-pressed',String(mode==='none'));
   addIcon(button,icon);
   button.addEventListener('click',()=>openCompanion(mode));
   viewButtons.set(mode,button);
   viewModes.append(button);
  }
  viewTools.append(viewModes,drawingChoice);companionPane.append(viewTools,drawingHost);stage.append(tableHost,companionPane);}
  const variantLabelControl=make('label','Variant'),variantSelect=make('select'),changesLabel=make('label','Show only variant changes'),changesOnly=make('input');
  variantLabelControl.className='bom-variant-selector';
  variantSelect.setAttribute('aria-label','Assembly variant');
  variantLabelControl.append(variantSelect);
  changesOnly.type='checkbox';
  changesOnly.setAttribute('aria-label','Show only variant changes');
  changesOnly.title='Show parts whose fields or assembly status differ from the saved design';
  changesLabel.className='bom-variant-filter';
  changesLabel.append(changesOnly);
  variantSelect.disabled=changesOnly.disabled=true;
  if(onVariantChange)viewTools.append(variantLabelControl,changesLabel);
  variantSelect.addEventListener('change',()=>onVariantChange?.(variantSelect.value));
  changesOnly.addEventListener('change',renderParts);
  const partKey=part=>JSON.stringify([part.path,part.kind,part.reference]);
  let changedPartKeys=new Set();
  let hovered=[],hoverFromTable=false;
  function markHover(entries){
   for(const {row,pick}of hovered){row.removeAttribute('data-hovered');pick?.removeAttribute('data-hovered');}
   hovered=entries;
   for(const {row,pick}of hovered){row.setAttribute('data-hovered','true');pick?.setAttribute('data-hovered','true');}
  }
  function tableHover(entries){
   if(hoverFromTable&&entries.length===hovered.length&&entries.every((entry,index)=>entry===hovered[index]))return;
   hoverFromTable=entries.length>0;markHover(entries);
   const items=entries.map(entry=>entry.part);
   onHover?.(items.length>1?{kind:'group',items:items.slice(0,200)}:items[0]||null);
  }
  function drawingHover(selection){
   if(hoverFromTable&&!selection)return;
   hoverFromTable=false;
   const api=root.KiCadPairedReview;
   const exact=selection&&parts.find(part=>part.path===selection.path&&part.reference===selection.reference&&(!selection.uuid||part.uuid===selection.uuid));
   const part=exact||selection&&api?.relatedPart?.(parts,selection)?.object;
   const entry=part&&partRows.get(partKey(part));
   markHover(entry?[entry]:[]);
   entry?.row.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  const reportedWarnings=new Set();function reportWarnings(warnings){for(const warning of warnings||[])if(!reportedWarnings.has(warning)){reportedWarnings.add(warning);root.console?.warn?.('KiCad Online BoM:',warning);}}
  const grouped=make('input'),groupLabel=make('label','Grouped view ');grouped.type='checkbox';grouped.setAttribute('aria-label','Group parts by value, footprint and population');groupLabel.className='bom-group-toggle';groupLabel.append(grouped);grouped.addEventListener('change',()=>{partSignature='';renderParts();});
  const nativeToolbar=make('div'),viewLabel=make('label','KiCad view '),viewSelect=make('select'),fieldPanel=make('details'),fieldList=make('div'),analysisPanel=make('details'),analysisContent=make('div');
  nativeToolbar.className='bom-native-toolbar';fieldPanel.className='bom-native-fields';analysisPanel.className='bom-native-analytics';
  viewSelect.setAttribute('aria-label','Saved KiCad BoM view');viewLabel.append(viewSelect);nativeToolbar.append(viewLabel,groupLabel);
  const fieldSummary=make('summary','Fields & visibility'),analysisSummary=make('summary','BoM analytics');
  addIcon(fieldSummary,'eye');addIcon(analysisSummary,'analytics');
  fieldList.className='bom-fields-scroll';
  fieldPanel.append(fieldSummary,fieldList);
  analysisPanel.append(analysisSummary,analysisContent);
  nativeToolbar.append(fieldPanel,analysisPanel);
  const totalField=make('select'),metricMode=make('select'),metricTools=make('div');
  const analyticsOverview=make('div'),analyticsGrid=make('div'),totalsPanel=make('section'),rankingPanel=make('section');
  const totalsResults=make('div'),rankingResults=make('div');
  analyticsGrid.className='bom-analytics-grid';
  totalField.setAttribute('aria-label','Field to total');metricMode.setAttribute('aria-label','Total format');metricTools.className='bom-metric-tools';
  function option(value,label){const item=make('option',label);item.value=value;return item;}
  for(const [value,label] of [['number','Number'],['currency','Cost by currency'],['power','Power in watts']])metricMode.append(option(value,label));
  const totalLabel=make('label','Sum field '),modeLabel=make('label','Interpret as ');totalLabel.append(totalField);modeLabel.append(metricMode);
  metricTools.append(totalLabel,modeLabel);
  totalsPanel.append(make('h3','Field totals'),metricTools,totalsResults);
  rankingPanel.append(make('h3','Most used fitted parts'),rankingResults);
  rankingPanel.hidden=true;
  analyticsGrid.append(totalsPanel,rankingPanel);
  analysisContent.append(analyticsOverview,analyticsGrid);
  let selectedReferences=[],views=[],view=null,descriptors=[],displayedParts=[];
  const formatTotal=new Intl.NumberFormat(undefined,{maximumFractionDigits:9});
  function refreshFields(){
   descriptors=fields.nativeFields(parts,view);
   const list=make('table'),head=make('thead'),header=make('tr'),body=make('tbody');
   list.setAttribute('aria-label','Saved KiCad field visibility');
   for(const name of ['KiCad field','BoM column','Drawing visibility']){
    const cell=make('th',name);cell.scope='col';header.append(cell);
   }
   head.append(header);list.append(head,body);
   for(const field of descriptors){
    const row=make('tr'),states=field.canvas;
    const visibility=states&&(states.visible||states.hidden)?[states.visible?states.visible+' visible':'',states.hidden?states.hidden+' hidden':''].filter(Boolean).join(' · '):'—';
    const name=make('td',field.key),state=make('td'),badge=make('span',field.show?'Shown':'Hidden');
    if(field.label!==field.key){const caption=make('small',field.label);caption.className='bom-field-caption';name.append(caption);}
    badge.className='bom-field-state';
    badge.setAttribute('data-visible',String(field.show));
    state.append(badge);
    if(field.groupBy){const grouping=make('span','Group by');grouping.className='bom-field-state';state.append(grouping);}
    row.append(name,state,make('td',visibility));body.append(row);
   }
   fieldList.replaceChildren(list);
   const selection=totalField.value,options=descriptors.filter(field=>!field.key.startsWith('${')&&field.key!=='Reference');
   totalField.replaceChildren(option('','Select a saved field'),...options.map(field=>option(field.key,field.label)));
   totalField.value=options.some(field=>field.key===selection)?selection:'';
  }
  function updateAnalytics(){
   if(!analysisPanel.open)return;
   const summary=analytics.bom(displayedParts),stats=make('dl');stats.className='bom-native-stats';
   for(const [label,count] of [['Parts',summary.total],['Fitted',summary.eligible-summary.groups.reduce((total,group)=>total+(group.populated?0:group.parts.length),0)],['DNP',summary.dnp],['Excluded',summary.excluded],['BoM groups',summary.groups.length]]){
    const card=make('div');card.append(make('dt',label),make('dd',String(count)));stats.append(card);
   }
   analyticsOverview.replaceChildren(stats);
   totalsResults.replaceChildren();
   if(displayedParts.some(part=>part.association?.rootUuid&&part.association.instances.filter(instance=>instance.prefix.startsWith('/'+part.association.rootUuid+'/')).length>1)){
    analyticsOverview.append(make('p','Counts and totals use saved sheet-file references. Reused sheet instances are not counted separately.'));
   }
   if(totalField.value){
    const currency=descriptors.find(field=>/^currency(?: code)?$/i.test(field.key))?.key;
    const result=analytics.fieldMetric(displayedParts,totalField.value,metricMode.value,currency);
    const totals=make('dl');totals.className='bom-field-totals';
    for(const {amount,unit} of result.totals){const metric=make('div');metric.append(make('dt',unit||'Total'),make('dd',formatTotal.format(amount)));totals.append(metric);}
    if(result.used)totalsResults.append(totals);
    totalsResults.append(make('p',result.used+' of '+result.eligible+' fitted BoM parts totaled · '+result.missing+' blank · '+result.invalid+' invalid or incompatible'));
   }
   const mostUsed=[...summary.groups].filter(group=>group.populated).sort((a,b)=>b.parts.length-a.parts.length).slice(0,5);
   rankingPanel.hidden=!mostUsed.length;
   rankingResults.replaceChildren();
   if(mostUsed.length){
    const list=make('ul');list.className='bom-metric-ranking';
    for(const group of mostUsed){const row=make('li');row.append(make('span',[group.value,group.footprint].filter(Boolean).join(' · ')||'Unnamed group'),make('strong',String(group.parts.length)));list.append(row);}
    rankingResults.append(list);
   }
  }
  totalField.addEventListener('change',()=>{
   const name=totalField.value;
   metricMode.value=/price|cost|rate|currency/i.test(name)?'currency':/power|dissipat|\b(?:m|u|µ|k)?watts?\b/i.test(name)?'power':'number';
   updateAnalytics();
  });
  metricMode.addEventListener('change',updateAnalytics);analysisPanel.addEventListener('toggle',updateAnalytics);
  function selectView(){view=views.find(item=>item.id===viewSelect.value)||null;grouped.checked=view?.grouped??false;refreshFields();renderParts();}
  viewSelect.addEventListener('change',selectView);
  function markSelected(locate=false){let selectedRow=null;for(const entry of partRows.values())entry.row.setAttribute('data-selected','false');for(const entry of partRows.values()){const on=selectedReferences.length?selectedReferences.some(p=>partKey(p)===partKey(entry.part)):!!selected&&partKey(entry.part)===partKey(selected);if(on){entry.row.setAttribute('data-selected','true');selectedRow=entry.row;}entry.pick?.setAttribute('aria-pressed',String(on));}if(locate)selectedRow?.scrollIntoView?.({block:'nearest',inline:'nearest'});}
  function renderParts(){
   const scroll=tableHost.scrollTop||0,active=document.activeElement,toolbarFocus=nativeToolbar.contains?.(active)?active:null;
   const focus=[...partRows].find(([,entry])=>entry.pick===active)?.[0],groups=new Map();
   const columns=descriptors.filter(field=>field.show),grouping=descriptors.filter(field=>field.groupBy&&!['${QUANTITY}','${ITEM_NUMBER}'].includes(field.key)).map(field=>field.key);
   const onlyChanges=changesOnly.checked&&!changesOnly.disabled;
   displayedParts=onlyChanges?parts.filter(part=>changedPartKeys.has(partKey(part))):
    parts.filter(part=>(!view?.excludeDnp||part.populated!==false)&&(view?.includeExcluded!==false||!part.excludeFromBom));
   if(view?.sortField){
    const direction=view.sortAscending?1:-1;
    displayedParts.sort((a,b)=>direction*naturalOrder.compare(fields.nativeValue(a,view.sortField),fields.nativeValue(b,view.sortField)));
   }
   for(const part of displayedParts){
    const key=grouped.checked?JSON.stringify([part.populated!==false,!!part.excludeFromBom,...grouping.map(field=>fields.nativeValue(part,field))]):partKey(part);
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(part);
   }
   const signature=JSON.stringify([columns.map(({key,label})=>[key,label]),[...groups.values()].map(group=>group.map(partKey)),groups.size===0&&onlyChanges]);
   if(signature!==partSignature||!tableHost.children.length){
    if(hoverFromTable)tableHover([]);else markHover([]);
    partSignature=signature;partRows.clear();tableHost.replaceChildren();
    const title=make('h2','Parts from saved drawing'),table=make('table'),head=make('tr');
    for(const {key,label} of columns){const th=make('th',label);th.scope='col';th.setAttribute('data-field',key);head.append(th);}table.append(head);
    const refIndex=columns.findIndex(column=>column.key==='Reference');
    for(const group of groups.values()){
     const row=make('tr'),cells=columns.map(({key})=>{const cell=make('td');cell.setAttribute('data-field',key);return cell;});
     row.setAttribute('data-group',String(group.length>1));
     for(const part of group){
      const pick=refIndex>=0?make('button',part.reference||'Unnamed part'):null,entry={row,pick,cells,part};partRows.set(partKey(part),entry);
      if(!pick)continue;
      pick.type='button';pick.addEventListener('click',event=>{event?.stopPropagation?.();selectedReferences=[];selected=entry.part;markSelected();onSelect?.(entry.part);});cells[refIndex].append(pick);
     }
     if(row.style)row.style.cursor='pointer';
     row.addEventListener('click',event=>{
      if(event.target?.closest?.('button,.bom-field-pick,a,input,select'))return;
      const current=group.map(item=>partRows.get(partKey(item))?.part||item);
      selected=current[0];selectedReferences=current.length>1?current:[];markSelected();
      onSelect?.(current.length>1?{kind:'group',items:current}:current[0]);
     });
     row.addEventListener('pointerover',event=>{
      if(event.pointerType==='touch')return;
      const entries=group.map(part=>partRows.get(partKey(part))),target=event.target.closest?.('button'),clicked=target&&entries.find(entry=>entry.pick===target);
      tableHover(clicked?[clicked]:entries);
     });
     row.addEventListener('pointerleave',()=>{if(hoverFromTable)tableHover([]);});
     row.append(...cells);table.append(row);
    }
    table.setAttribute('aria-label','Saved schematic or layout parts');
    tableHost.append(title,nativeToolbar);
    if(columns.length&&displayedParts.length)tableHost.append(table);
    else tableHost.append(make('p',!columns.length?'This KiCad view has no visible columns.':
     onlyChanges?'No parts differ from the saved design.':'No saved parts match this KiCad view.'));
   }
   let rowIndex=0;
   for(const group of groups.values()){
    const part=group[0],entry=partRows.get(partKey(part));
    for(const item of group)partRows.get(partKey(item)).part=item;
    rowIndex++;
    columns.forEach(({key,label},index)=>{
     if(key==='Reference')return;
     const cell=entry.cells[index],saved=fields.nativeValue(part,key,{quantity:group.length,index:rowIndex});
     const computed=['${QUANTITY}','${ITEM_NUMBER}'].includes(key);
     const text=computed||group.every(item=>fields.nativeValue(item,key)===saved)?saved:'<mixed>';
     const details=group.map(item=>item.variableProvenance?.[key]||(key==='Footprint'?item.variableProvenance?.['Library ID']:null)).filter(Boolean),detail=details[0];
     const signature=JSON.stringify([text,details]);if(cell.bomValueSignature===signature)return;
     cell.bomValueSignature=signature;
     const value=make('span',text);value.className='bom-field-pick';value.setAttribute('role','button');value.setAttribute('tabindex','0');value.setAttribute('aria-label','Select '+part.reference+' '+label);
     const pickPart=()=>{const current=group.map(item=>partRows.get(partKey(item))?.part||item);selected=current[0];selectedReferences=current.length>1?current:[];markSelected();onSelect?.(current.length>1?{kind:'group',items:current}:current[0]);};
     value.addEventListener('click',pickPart);value.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault?.();pickPart();}});cell.replaceChildren(value);
     if(detail){const badge=make('small',details.some(d=>d.status==='unresolved')?(detail.fromExpression?'Unresolved expression':'Unresolved variable'):detail.fromExpression?'Text expression':'Variable');badge.className='bom-variable-source';badge.title=[...new Set(details.map(d=>'Saved expression: '+d.raw+'\n'+d.variables.map(item=>item.name+' - '+item.source).join('\n')))].join('\n');cell.append(badge);}
    });
   }
   tableHost.children[0].textContent=(onlyChanges?displayedParts.length+' of '+parts.length+' parts changed':parts.length+' parts')+' · '+variantLabel;
   markSelected();
   const restoreFocus=toolbarFocus||(focus?partRows.get(focus)?.pick:null);
   if(restoreFocus&&restoreFocus!==document.activeElement)restoreFocus.focus?.({preventScroll:true});
   tableHost.scrollTop=scroll;
   updateAnalytics();
  }
  function installDrawing(result){
   const objects=result.objects||[],kind=objects.some(o=>o.kind==='symbol')?'symbol':'footprint',seen=new Set(),selectedKey=selected&&partKey(selected);
   parts=objects.filter(o=>{if(o.kind!==kind||!o.reference||o.reference.startsWith('#'))return false;const key=partKey(o);if(seen.has(key))return false;seen.add(key);return true;}).sort((a,b)=>naturalOrder.compare(a.reference,b.reference));
   selected=parts.find(p=>partKey(p)===selectedKey)||null;variantLabel=result.variantName||'Saved design';
   changedPartKeys=new Set(objects.filter(part=>result.changedPartIds?.has(part.id)).map(partKey));
   const variants=result.variants||[{id:'default',name:'Saved design'}];
   variantSelect.replaceChildren(...variants.map(item=>option(item.id,item.name)));
   variantSelect.value=result.variant||'default';
   variantSelect.disabled=variants.length<2;
   changesOnly.disabled=variantSelect.value==='default';
   if(changesOnly.disabled)changesOnly.checked=false;
   const previous=view?.id,initial=!nativeLoaded;views=result.views||[];
   view=views.find(item=>item.id===(previous||'active'))||null;
   viewSelect.replaceChildren(...(views.some(item=>item.id==='active')?[]:[option('','All saved KiCad fields')]),...views.map(item=>option(item.id,item.name)));
   viewSelect.value=view?.id||'';if(initial)grouped.checked=view?.grouped??false;
   refreshFields();nativeLoaded=true;reportWarnings(result.warnings);
   if(showingNative){notice.textContent='';renderParts();}
  }
  let drawingRequest=null;
  async function showNative(){
   if(!loadDrawing)return onDrawing?.();
   showingNative=true;
   if(stage.children[0]!==tableHost){stage.replaceChildren(tableHost,companionPane);onFrame?.(drawingHost.children[0]||null);}
   if(nativeLoaded){notice.textContent='';renderParts();return;}
   if(!drawingRequest){
    notice.textContent='Reading saved drawing parts…';
    drawingRequest=Promise.resolve().then(loadDrawing).then(result=>{
     if(!dead&&!nativeLoaded)installDrawing(result);
    }).catch(error=>{
     if(!dead&&showingNative)notice.textContent='Drawing parts could not be loaded: '+error.message;
    }).finally(()=>{drawingRequest=null;});
   }
   return drawingRequest;
  }
  async function openCompanion(mode){const ticket=++viewTicket;drawingChoice.hidden=true;for(const [name,button]of viewButtons)button.setAttribute('aria-pressed',String(name===mode));if(mode==='none'){drawingHost.hidden=true;stage.classList.remove?.('with-companion');onFrame?.(null);frame=null;drawingHost.replaceChildren();return;}try{if(!showingNative||!nativeLoaded)await showNative();if(dead||ticket!==viewTicket||!nativeLoaded)return;const result=await companion?.(mode);if(dead||ticket!==viewTicket)return;if(!result?.url){notice.textContent=result?.message||'Choose a saved companion drawing.';if(result?.choices?.length){drawingChoice.replaceChildren(make('option','Choose drawing'));drawingChoice.children[0].value='';for(const file of result.choices){const option=make('option',file);option.value=file;drawingChoice.append(option);}drawingChoice.hidden=false;drawingChoice.onchange=()=>{if(drawingChoice.value)openCompanionFile(mode,drawingChoice.value,ticket);};}return;}mountCompanion(result,mode);}catch(error){if(ticket===viewTicket)notice.textContent='Companion unavailable: '+error.message;}}
  async function openCompanionFile(mode,file,ticket){try{const result=await companion(mode,file);if(!dead&&ticket===viewTicket&&result?.url){drawingChoice.hidden=true;mountCompanion(result,mode);}}catch(error){if(ticket===viewTicket)notice.textContent=error.message;}}
  function mountCompanion(result,mode){frame=make('iframe');frame.title=mode+' · '+result.file;frame.src=result.url;drawingHost.replaceChildren(frame);drawingHost.hidden=false;stage.classList.add('with-companion');onFrame?.(frame);}
  function render(){
   const previous=select.value,shown=entries.filter(entry=>all.checked||entry.score);
   select.replaceChildren(
    option('',shown.length?'Choose a BoM file':'No saved BoM files'),
    ...shown.map(entry=>option(entry.path,entry.path+' · '+entry.reason))
   );
   select.value=shown.some(entry=>entry.path===previous)?previous:'';
   select.disabled=shown.length===0;
   all.disabled=!entries.some(entry=>!entry.score);
   open.disabled=!select.value;
  }
  function openFile(){const item=entries.find(e=>e.path===select.value);if(!item)return;const frame=make('iframe');frame.title='BoM: '+item.path;frame.src=url('bom-viewer.html')+'?'+new URLSearchParams({...scope,file:item.path,embeddedBom:'1'});showingNative=false;viewTicket++;stage.replaceChildren(frame);onFrame?.(null);notice.textContent='Saved file: '+item.path;}
  select.addEventListener('change',()=>{open.disabled=!select.value;});all.addEventListener('change',render);open.addEventListener('click',openFile);
  async function show(){if(loaded||promise)return promise;promise=(async()=>{try{const initialView=viewTicket;
    const drawing=loadDrawing?showNative().then(()=>{
     if(!dead&&showingNative&&nativeLoaded&&companion&&initialView===viewTicket)return openCompanion('schematic');
    }):null;
    const result=await inventory();
    if(loadDrawing)reportWarnings(result.warnings);if(dead)return;entries=rank(result.files,scope.file);loaded=true;render();if(loadDrawing){await drawing;return;}const matches=entries.filter(e=>e.score);notice.textContent=(matches.length?'Choose a saved BoM file.':'No likely BoM filename found. Show all CSV files, import a file below, or use BoM from drawing.');reportWarnings(result.warnings);if(matches.length===1){select.value=matches[0].path;open.disabled=false;openFile();}else if(!matches.length){const frame=make('iframe');frame.title='Import BoM';frame.src=url('bom-viewer.html')+'?embeddedBom=1';stage.replaceChildren(frame);}}catch(error){if(!dead){select.replaceChildren(option('','Unable to list saved BoMs'));select.title='BoM discovery failed: '+error.message;const retry=make('button','Retry BoM discovery');retry.addEventListener('click',()=>{retry.remove?.();void show();});saved.append(retry);}}finally{promise=null;}})();return promise;}
  return {show,hover:drawingHover,refreshDrawing(result){if(dead)return;installDrawing(result);},select(selection){if(selection?.kind==='group'){selectedReferences=parts.filter(part=>(selection.items||[]).some(item=>item.reference===part.reference&&(item.path===part.path||parts.filter(p=>p.reference===item.reference).length===1)));if(!selectedReferences.length)return false;selected=selectedReferences[0];markSelected(true);return true;}selectedReferences=[];const matching=parts.filter(part=>part.reference===selection?.reference&&(part.path===selection.path||parts.filter(p=>p.reference===selection.reference).length===1));if(matching.length!==1)return false;selected=matching[0];markSelected(true);return true;},destroy(){dead=true;viewTicket++;onFrame?.(null);holder.replaceChildren();}};
 }
 root.KiCadBomBrowser={rank,mount,resolveDrawing,changedPartIds};if(typeof module==='object'&&module.exports)module.exports=root.KiCadBomBrowser;
})(globalThis);
