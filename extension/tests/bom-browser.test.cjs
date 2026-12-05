const test=require('node:test'),assert=require('node:assert/strict'),{rank,mount}=require('../bom-browser.js');
test('ranks drawing-local BoMs, exact board filenames, common names and spelling variants',()=>{const r=rank(['logs.csv','BoM.csv','encoder/Encoder.csv','encoder/Encoder_BOM.csv','encoder/parts-list.tsv','encoder/Encodre.csv','encoder/bom.csv'],'encoder/Encoder.kicad_pcb');assert.equal(r[0].path,'encoder/Encoder_BOM.csv');assert(r.find(x=>x.path==='encoder/Encodre.csv').score>0);assert.equal(r.find(x=>x.path==='logs.csv').score,0);assert(r.find(x=>x.path==='encoder/bom.csv').score>r.find(x=>x.path==='BoM.csv').score);});
test('rejects unsafe and non-CSV paths, deduplicates and bounds discovery',()=>{assert.deepEqual(rank(['../bom.csv','/bom.csv','C:/bom.csv','x\\bom.csv','bom.csv?x','bom.csv#x','bom.csv','bom.csv','bom.exe'],'Encoder.kicad_pcb').map(x=>x.path),['bom.csv']);assert.equal(rank(Array.from({length:20001},(_,i)=>i+'.csv')).length,20000);});
function harness(files,extra={}){let doc;class Node{constructor(tag){this.tagName=tag;this.children=[];this.value='';this.classList={add(){},remove(){}};this.listeners={};}append(...n){this.children.push(...n);}replaceChildren(...n){this.children=n;}setAttribute(k,v){this[k]=v;}removeAttribute(k){delete this[k];}addEventListener(k,v){this.listeners[k]=v;}focus(){doc.activeElement=this;}scrollIntoView(options){this.scrolled=options;}click(){return this.listeners.click?.();}}const holder=new Node('section'),api=mount({document:doc={createElement:t=>new Node(t)},holder,scope:{repository:'fork/board',ref:'a'.repeat(40),file:'board.kicad_pcb'},inventory:async()=>({files:files.map(path=>({path}))}),url:p=>'https://viewer.test/'+p,onDrawing(){},...extra});return {api,holder,doc};}
test('multiple plausible files require explicit choice; selection carries exact scope',async()=>{const {api,holder}=harness(['BoM.csv','board.csv']);await api.show();const bar=holder.children[0],select=walk(bar).find(node=>node['aria-label']==='Saved BoM file'),open=walk(bar).find(node=>node['aria-label']==='Open saved BoM'),stage=holder.children[2];assert.equal(stage.children.length,0);select.value='board.csv';select.listeners.change();open.click();const u=new URL(stage.children[0].src);assert.equal(u.searchParams.get('repository'),'fork/board');assert.equal(u.searchParams.get('ref'),'a'.repeat(40));assert.equal(u.searchParams.get('file'),'board.csv');});
test('one likely file opens automatically and keeps its frame on repeated tab visits',async()=>{const {api,holder}=harness(['BoM.csv','unrelated.csv']);await api.show();const frame=holder.children[2].children[0];assert(frame);await api.show();assert.equal(holder.children[2].children[0],frame);});

const walk=node=>[node,...node.children.flatMap(walk)];
test('the saved BoM picker stays readable while loading and resets when the current file is filtered out',async()=>{
 const {api,holder}=harness(['measurements.csv'],{loadDrawing:async()=>({objects:[]})});
 const saved=holder.children[0].children[0],select=walk(saved).find(node=>node.tagName==='select');
 const open=walk(saved).find(node=>node.tagName==='button'),all=walk(saved).find(node=>node.type==='checkbox');
 assert.match(select.children[0].textContent,/Finding saved BoM/);
 assert.equal(open.disabled,true);
 await api.show();
 assert.equal(select.children[0].textContent,'No saved BoM files');
 assert.equal(select.disabled,true);
 assert.equal(all.disabled,false);
 all.checked=true;all.listeners.change();
 assert.equal(select.disabled,false);
 select.value='measurements.csv';select.listeners.change();
 assert.equal(open.disabled,false);
 all.checked=false;all.listeners.change();
 assert.equal(select.value,'');
 assert.equal(open.disabled,true);
});

test('saved schematic parts are primary even when one CSV exists; explicit import stays separate',async()=>{
 const selected=[],u1={kind:'symbol',reference:'U1',path:'root.kicad_sch',properties:{Value:'Amplifier',Footprint:'SOIC-8'},populated:false},objects=[u1,{...u1,uuid:'second-unit'},{kind:'symbol',reference:'#PWR1',path:'root.kicad_sch'}, {kind:'symbol',reference:'R1',path:'child.kicad_sch',properties:{Value:'1k'},excludeFromBom:true}];
 const {api,holder}=harness(['BoM.csv'],{loadDrawing:async()=>({objects}),onSelect:part=>selected.push(part)});await api.show();
 const stage=holder.children[2],find=text=>walk(holder).find(n=>n.textContent===text);assert.equal(stage.children[0].className,'bom-browser-parts');assert.equal(walk(stage).filter(n=>n.tagName==='iframe').length,0);assert(find('Amplifier'));assert(find('DNP'));assert(find('Excluded from BOM'));assert.equal(walk(stage).filter(n=>n.tagName==='button'&&n.textContent==='U1').length,1);
 find('U1').click();assert.equal(selected[0],u1);assert.equal(api.select({reference:'R1',path:'child.kicad_sch'}),true);assert.equal(find('R1')['aria-pressed'],'true');
 find('Import CSV / iBOM').click();assert.equal(stage.children[0].title,'Import CSV or iBOM');assert.equal(stage.children[0].src,'https://viewer.test/bom-viewer.html?embeddedBom=1');
 find('Drawing parts').click();await new Promise(setImmediate);assert.equal(stage.children[0].className,'bom-browser-parts');
});
test('companion buttons open native schematic layout and 3D views without replacing the parts table',async()=>{
 const modes=[],frames=[],{api,holder}=harness([],{loadDrawing:async()=>({objects:[{kind:'footprint',reference:'R1',properties:{Value:'1k'}}]}),companion:async mode=>{modes.push(mode);return {file:'board.kicad_pcb',url:'https://viewer.test/pcb-viewer.html?mode='+mode};},onFrame:f=>frames.push(f)});await api.show();const stage=holder.children[2],table=stage.children[0],find=text=>walk(holder).find(n=>n.textContent===text);
 assert.deepEqual(modes,['schematic']);assert.equal(find('Schematic')['aria-pressed'],'true');assert.equal(frames.length,1);await api.show();assert.deepEqual(modes,['schematic']);
 find('3D').click();await new Promise(setImmediate);assert.deepEqual(modes,['schematic','3d']);assert.equal(stage.children[0],table);const [controls,viewport]=stage.children[1].children;assert.equal(controls['aria-label'],'BoM companion view');assert.equal(viewport.children[0].title,'3d \u00b7 board.kicad_pcb');assert.equal(frames.at(-1),viewport.children[0]);
 find('Parts only').click();assert.equal(viewport.hidden,true);assert.equal(controls.hidden,undefined);assert.equal(frames.at(-1),null);
});
test('variant updates retain the selected row, focused reference and table reading position',async()=>{
 const picks=[],part={kind:'symbol',reference:'R1',path:'root.kicad_sch',properties:{Value:'1k'},populated:true},h=harness([],{loadDrawing:async()=>({objects:[part]}),onSelect:value=>picks.push(value)});await h.api.show();const host=h.holder.children[2].children[0],pick=walk(host).find(n=>n.tagName==='button');host.scrollTop=375;pick.focus();pick.click();assert.equal(h.doc.activeElement,pick);assert.equal(host.scrollTop,375);
 const updated={...part,properties:{Value:'2k2'},populated:false};h.api.refreshDrawing({objects:[updated],variantName:'Prototype'});assert.equal(walk(host).find(n=>n.tagName==='button'),pick);assert.equal(h.doc.activeElement,pick);assert.equal(host.scrollTop,375);assert.equal(pick['aria-pressed'],'true');assert(walk(host).some(n=>n.textContent==='DNP'));assert(walk(host).some(n=>n.textContent==='2k2'));pick.click();assert.equal(picks.at(-1),updated);
});
test('drawing selection reveals its row and grouped rows keep each reference independently selectable',async()=>{
 const picks=[],part={kind:'symbol',reference:'R1',path:'root.kicad_sch',properties:{Value:'1k',Footprint:'0402'}},objects=[part,{...part,reference:'R2',path:'child.kicad_sch'},{...part,reference:'R3',populated:false},{...part,reference:'R4',excludeFromBom:true}],h=harness([],{loadDrawing:async()=>({objects}),onSelect:part=>picks.push(part)});await h.api.show();
 const group=walk(h.holder).find(n=>n['aria-label']==='Group parts by value, footprint and population');group.checked=true;group.listeners.change();
 const rows=walk(h.holder).filter(n=>n.tagName==='tr'&&n['data-group']!==undefined);assert.equal(rows.length,3);const combined=rows.find(n=>n['data-group']==='true');assert.equal(combined.children[1].children[0].textContent,'2');
 const r2=walk(combined).find(n=>n.textContent==='R2');r2.click();assert.equal(picks.at(-1).reference,'R2');assert.equal(picks.at(-1).path,'child.kicad_sch');assert.equal(combined['data-selected'],'true');
 assert.equal(h.api.select({reference:'R1',path:'root.kicad_sch'}),true);assert.deepEqual(combined.scrolled,{block:'nearest',inline:'nearest'});assert.equal(r2['aria-pressed'],'false');assert.equal(walk(combined).find(n=>n.textContent==='R1')['aria-pressed'],'true');
 group.checked=false;group.listeners.change();assert.equal(walk(h.holder).filter(n=>n.tagName==='tr'&&n['data-group']!==undefined).length,4);
});
test('ambiguous repeated references require their exact sheet before scrolling a row',async()=>{
 const part={kind:'symbol',reference:'R1',path:'first.kicad_sch',properties:{Value:'1k'}},h=harness([],{loadDrawing:async()=>({objects:[part,{...part,path:'second.kicad_sch'}]})});await h.api.show();assert.equal(h.api.select({reference:'R1',path:'board.kicad_pcb'}),false);assert.equal(h.api.select({reference:'R1',path:'second.kicad_sch'}),true);const rows=walk(h.holder).filter(n=>n.tagName==='tr');assert.equal(rows.filter(n=>n.scrolled).length,1);
});
test('drawing BoM resolves saved project and reference variables and preserves expression provenance',()=>{
 const {resolveDrawing}=require('../bom-browser.js'),file={path:'root.kicad_sch',content:'(kicad_sch (symbol (property "Reference" "U2") (property "Value" "OPA197")))',textVariables:{ENCODER_OPAMP_MPN:'${OPAMP}',OPAMP:'TLV9004',PACKAGE:'TSSOP-14'}},object={kind:'symbol',reference:'U1',path:file.path,properties:{Reference:'U1',Value:'${ENCODER_OPAMP_MPN}',Footprint:'${PACKAGE}',Description:'Alternative ${U2:Value}'}},result=resolveDrawing([object],[file],{rootFile:file.path,sheets:[{path:file.path}]});
 assert.equal(result.objects[0].properties.Value,'TLV9004');assert.equal(result.objects[0].properties.Footprint,'TSSOP-14');assert.equal(result.objects[0].properties.Description,'Alternative OPA197');assert.equal(result.objects[0].variableProvenance.Value.raw,'${ENCODER_OPAMP_MPN}');assert.equal(result.objects[0].variableProvenance.Value.variables[0].source,'Project');assert.equal(object.properties.Value,'${ENCODER_OPAMP_MPN}');assert.deepEqual(result.warnings,[]);
});
test('unresolved and recursive BoM variables stay explicit instead of inventing values',async()=>{
 const {resolveDrawing}=require('../bom-browser.js'),file={path:'root.kicad_sch',content:'(kicad_sch)',textVariables:{LOOP:'${LOOP}'}},object={kind:'symbol',reference:'R1',path:file.path,properties:{Value:'${MISSING}',Footprint:'${LOOP}'}},result=resolveDrawing([object],[file],{rootFile:file.path,sheets:[{path:file.path}]});assert.equal(result.objects[0].properties.Value,'${MISSING}');assert.equal(result.objects[0].variableProvenance.Value.status,'unresolved');assert.equal(result.objects[0].variableProvenance.Footprint.status,'unresolved');assert(result.warnings.some(w=>w.includes('Unresolved saved text variable')));assert(result.warnings.some(w=>w.includes('recursive')));
 const h=harness([],{loadDrawing:async()=>result});await h.api.show();const badges=walk(h.holder).filter(n=>n.className==='bom-variable-source');assert.equal(badges.length,2);assert.equal(badges[0].textContent,'Unresolved variable');assert.match(badges[0].title,/Saved expression: \$\{MISSING\}/);
});

test('value fields select their source part while parser diagnostics stay out of the status area',async()=>{const picks=[],part={kind:'symbol',reference:'R8',path:'root.kicad_sch',properties:{Value:'47k'}};const h=harness([],{loadDrawing:async()=>({objects:[part],warnings:['Missing sheet context, test diagnostic']}),onSelect:p=>picks.push(p)});await h.api.show();const field=walk(h.holder).find(n=>n.textContent==='47k');assert.equal(field.role,'button');field.click();assert.equal(picks[0],part);assert(!walk(h.holder).some(n=>(n.textContent||'').includes('Missing sheet context')));});

test('grouped field activation selects every source reference and accepts incoming multi-part highlights',async()=>{const selected=[],parts=['R1','R2'].map(reference=>({kind:'symbol',path:'root.kicad_sch',reference,properties:{Value:'10k'}})),h=harness([],{loadDrawing:async()=>({objects:parts}),onSelect:s=>selected.push(s)});await h.api.show();const group=walk(h.holder).find(n=>n['aria-label']==='Group parts by value, footprint and population');group.checked=true;group.listeners.change();walk(h.holder).find(n=>n.textContent==='10k').click();assert.equal(selected[0].kind,'group');assert.deepEqual(selected[0].items.map(p=>p.reference),['R1','R2']);assert.equal(h.api.select({kind:'group',items:parts}),true);for(const ref of ['R1','R2'])assert.equal(walk(h.holder).find(n=>n.tagName==='button'&&n.textContent===ref)['aria-pressed'],'true');});

test('BoM hover previews a grouped row or individual reference and receives drawing hover without selecting',async()=>{
 const previews=[],clicks=[];
 const parts=['R1','R2'].map(reference=>({
  kind:'symbol',path:'root.kicad_sch',uuid:reference,reference,properties:{Value:'10k'}
 }));
 const {api,holder}=harness([],{
  loadDrawing:async()=>({objects:parts}),
  onHover:part=>previews.push(part),onSelect:part=>clicks.push(part)
 });
 await api.show();
 const group=walk(holder).find(node=>node['aria-label']==='Group parts by value, footprint and population');
 group.checked=true;
 group.listeners.change();
 const find=ref=>walk(holder).find(node=>node.tagName==='button'&&node.textContent===ref);
 const r1=find('R1'),r2=find('R2'),row=walk(holder).find(node=>node.children.some(cell=>cell.children.includes(r2)));
 row.listeners.pointerover({pointerType:'mouse',target:{closest:()=>null}});
 assert.deepEqual(previews,[{kind:'group',items:parts}]);
 row.listeners.pointerover({pointerType:'mouse',target:{closest:()=>r2}});
 row.listeners.pointerover({pointerType:'mouse',target:{closest:()=>r2}});
 assert.deepEqual(previews,[{kind:'group',items:parts},parts[1]]);
 assert.equal(r1['data-hovered'],undefined);
 assert.equal(r2['data-hovered'],'true');
 row.listeners.pointerleave();
 assert.equal(previews.at(-1),null);
 assert.equal(row['data-hovered'],undefined);
 r1.click();
 api.hover({...parts[1],kind:'part'});
 assert.equal(r1['aria-pressed'],'true');
 assert.equal(r2['aria-pressed'],'false');
 assert.equal(r2['data-hovered'],'true');
 assert.deepEqual(row.scrolled,{block:'nearest',inline:'nearest'});
 api.hover(null);
 assert.equal(r2['data-hovered'],undefined);
 assert.deepEqual(clicks,[parts[0]]);
});

test('BoM displays the saved KiCad view, lists hidden fields and totals fitted entries',async()=>{
 const {nativeViews}=require('../bom-field-table.js'),columns=[
  {name:'Reference',show:true,label:'Designator'},{name:'Unit price',show:true,label:'Price each',group_by:true},
  {name:'Note',show:false,label:'Comment'},{name:'Angle',show:true,label:'Do not add viewer metadata'}
 ];
 const views=nativeViews(JSON.stringify({schematic:{bom_settings:{fields_ordered:columns,include_excluded_from_bom:true},bom_presets:[{name:'Review notes',fields_ordered:[{name:'Note',label:'Notes',show:true}]}]}}));
 const part={kind:'symbol',path:'root.kicad_sch',properties:{'Unit price':'2.50','Currency':'USD',Note:'Device note',Angle:'90'},saved:{properties:[{name:'Unit price',visible:false},{name:'Currency',visible:false},{name:'Note',visible:true}]}};
 const objects=[{...part,reference:'R1'},{...part,reference:'R2'},{...part,reference:'R3',populated:false}];
 const {api,holder}=harness([],{loadDrawing:async()=>({objects,views})});await api.show();
 const host=holder.children[2].children[0],saved=()=>walk(host).find(node=>node['aria-label']==='Saved schematic or layout parts');
 assert.deepEqual(saved().children[0].children.map(node=>node.textContent),['Designator','Price each']);
 assert.ok(walk(host).some(node=>node.className==='bom-field-caption'&&node.textContent==='Comment'));
 assert.ok(walk(host).some(node=>node.textContent==='1 hidden'||node.textContent==='3 hidden'));
 const analysis=walk(host).find(node=>node.className==='bom-native-analytics');analysis.open=true;
 const field=walk(analysis).find(node=>node['aria-label']==='Field to total');field.value='Unit price';field.listeners.change();
 assert.ok(walk(analysis).some(node=>node.textContent==='USD'));
 assert.ok(walk(analysis).some(node=>node.textContent==='5'));
 assert.ok(walk(analysis).some(node=>node.textContent?.startsWith('2 of 2 fitted BoM parts totaled')));
 const view=walk(host).find(node=>node['aria-label']==='Saved KiCad BoM view');view.value='preset-0';view.listeners.change();
 assert.deepEqual(saved().children[0].children.map(node=>node.textContent),['Notes']);
});

test('Parts only can filter assembly differences before grouping and show newly DNP or excluded parts',async()=>{
 const {changedPartIds}=require('../bom-browser.js');
 const variants=[{id:'default',name:'Saved design'},{id:'native:Bench',name:'Bench'},{id:'native:No change',name:'No change'}];
 const original=['R1','R2','R3','R4'].map(reference=>({id:reference,kind:'symbol',path:'root.kicad_sch',reference,properties:{Value:'1k',Footprint:'0402'},populated:true}));
 const modified=[{...original[0],properties:{...original[0].properties,Value:'2k2'}},{...original[1],populated:false},{...original[2],excludeFromBom:true},{...original[3],excludeFromBoard:false}];
 const views=[{id:'active',name:'Active',grouped:true,excludeDnp:true,includeExcluded:false,columns:[{key:'Reference',label:'Reference',show:true},{key:'Value',label:'Value',show:true,groupBy:true}]}];
 const result=id=>({objects:id==='native:Bench'?modified:original,variants,variant:id,variantName:variants.find(item=>item.id===id).name,views,
  changedPartIds:changedPartIds(original,id==='native:Bench'?modified:original)});
 const {api,holder}=harness([],{loadDrawing:async()=>result('default'),onVariantChange:id=>api.refreshDrawing(result(id))});
 await api.show();
 const control=label=>walk(holder).find(node=>node['aria-label']===label);
 const references=()=>walk(holder.children[2].children[0]).filter(node=>node.tagName==='button'&&/^R\d$/.test(node.textContent)).map(node=>node.textContent);
 const selector=control('Assembly variant'),filter=control('Show only variant changes');
 const choose=id=>{selector.value=id;selector.listeners.change();};
 assert.deepEqual(selector.children.map(node=>node.textContent),['Saved design','Bench','No change']);
 assert.equal(filter.disabled,true);
 choose('native:Bench');
 assert.equal(filter.disabled,false);
 assert.deepEqual(references(),['R1','R4']);
 filter.checked=true;filter.listeners.change();
 assert.deepEqual(references(),['R1','R2','R3']);
 assert.ok(walk(holder).some(node=>node.textContent==='2k2'));
 choose('native:No change');
 assert.deepEqual(references(),[]);
 assert.ok(walk(holder).some(node=>node.textContent==='No parts differ from the saved design.'));
 choose('default');
 assert.equal(filter.checked,false);
 assert.deepEqual(references(),['R1','R2','R3','R4']);
});

test('native parts load and stay usable while saved-file discovery is pending',async()=>{
 let completeInventory,completeDrawing,loads=0;
 const h=harness([],{
  inventory:()=>new Promise(resolve=>{completeInventory=resolve;}),
  loadDrawing:()=>{loads++;return new Promise(resolve=>{completeDrawing=resolve;});},
 });
 const ready=h.api.show();
 await new Promise(setImmediate);
 assert.equal(typeof completeInventory,'function');
 walk(h.holder).find(node=>node.textContent==='Drawing parts').click();
 completeDrawing({objects:[{kind:'footprint',path:'board.kicad_pcb',reference:'R1',properties:{Value:'10k'}}]});
 await new Promise(setImmediate);
 assert.equal(loads,1);
 assert.ok(walk(h.holder).some(node=>node.textContent==='10k'));
 completeInventory({files:[]});
 await ready;
});
