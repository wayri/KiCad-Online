const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const viewState=require('../view-state.js'),core=require('../owned-canvas.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve)),plain=value=>JSON.parse(JSON.stringify(value));
async function revision(query='',extraFiles=[],options={}){
 const captureFits=options.captureFits;
 const listeners=new Map(),canvasListeners=new Map(),controls=new Map(),reports=[],calls={board:0,page:0,draw:0,disposed:0,attach:0};
 class Element{constructor(){this.attributes={};this.children=[];this.listeners=new Map();this.hidden=false;this.dataset={viewer:'auto'};this.isConnected=true;const classes=new Set();this.classList={add:n=>classes.add(n),remove:n=>classes.delete(n),contains:n=>classes.has(n),toggle(n,on){const next=on??!classes.has(n);if(next)classes.add(n);else classes.delete(n);return next;}};this.style={setProperty(k,v){this[k]=v;},removeProperty(k){delete this[k];}};}setAttribute(k,v){this.attributes[k]=String(v);}getAttribute(k){return this.attributes[k]??null;}append(...children){this.children.push(...children);}contains(node){return node===this||this.children.some(child=>child===node||child.contains?.(node));}addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}remove(){}replaceChildren(...children){this.children=[...children];}click(){const result=this.onclick?.();for(const listener of this.listeners.get('click')||[])listener();return result;}}
 Element.prototype.insertBefore=function(child,before){const index=this.children.indexOf(before);if(index<0)this.children.push(child);else this.children.splice(index,0,child);};
 const get=id=>{if(!controls.has(id)){const element=new Element();if(id==='viewerSettings')element.hidden=true;controls.set(id,element);}return controls.get(id);};
 const camera=new core.Camera(800,600),parent={origin:options.parentOrigin??'chrome-extension://ours',postMessage:(data,origin)=>reports.push({data,origin})};
 const canvas={setNetHighlights(){},canvas:new Element(),viewport:{camera},document:null,visibleLayers:new Set(),addEventListener:(type,callback)=>canvasListeners.set(type,callback),resize(){},draw(){calls.draw++;},dispose(){calls.disposed++;},
  setDocument(design,file){this.design=design;this.document={filename:file};this.visibleLayers=new Set(design.layers);this.zoom_to_board();this.draw();},
  setWorksheetVisible(on){this.paperVisible=on;},zoom_to_board(){calls.board++;camera.bbox={x:92,y:192,w:16,h:16};},zoom_to_page(){calls.page++;camera.bbox={x:0,y:0,w:297,h:210};}};
 for(const name of ['focusLayer','restoreLayers','layerPreset'])canvas[name]=function(...args){if(name==='focusLayer'){if(!this.layerSnapshot)this.layerSnapshot=new Set(this.visibleLayers);this.focusedLayer=args[0];this.layerFocusMode=args[1];this.layerPresetName=null;this.visibleLayers.add(args[0]);}else if(name==='layerPreset'){if(!this.layerSnapshot)this.layerSnapshot=new Set(this.visibleLayers);this.focusedLayer=null;this.layerPresetName=args[0];this.visibleLayers=new Set(this.design.layers.filter(layer=>args[0]!=='overview'||(/\.Cu$|\.SilkS$/.test(layer)||layer==='Edge.Cuts')));}else{if(this.layerSnapshot)this.visibleLayers=new Set(this.layerSnapshot);this.layerSnapshot=null;this.focusedLayer=null;this.layerPresetName=null;}};
 const initialFile=options.file||(options.pcb?'board.kicad_pcb':'root.kicad_sch');
 const context={Map,localStorage:options.localStorage,AbortController,setTimeout:(fn,ms)=>{const timer=setTimeout(fn,ms);if(ms>100)timer.unref();return timer;},clearTimeout,URL,URLSearchParams,console,location:{search:'?repository=wayri/board&ref=main&file='+initialFile+query},parent,
  document:{getElementById:get,body:new Element(),createElement:()=>new Element(),createElementNS:()=>new Element(),head:new Element()},
  chrome:{runtime:{getURL:name=>'chrome-extension://ours/'+name,sendMessage:async message=>{(calls.requests||=[]).push(message);if(message.type==='project'&&options.projectReply)return options.projectReply(message);if(message.type==='revision-resolve')return{ok:true,result:{sha:'a'.repeat(40)}};if(message.type==='repo-model-index')return{ok:true,result:await options.modelIndex||{paths:[]}};if(message.type==='repo-asset'){(calls.assetRequests||=[]).push(message);return{ok:true,result:{base64:'AAAA'}};}return{ok:true,result:[{path:initialFile,content:options.pcb?'(kicad_pcb)':'(kicad_sch)'},...extraFiles]};}}},
  KiCadPairedReview:require('../paired-review.js'),KiCadOverviewConnectivity:require('../overview-connectivity.js'),KiCadReviewTools:require('../review-tools.js'),KiCadWorksheet:require('../worksheet.js'),KiCadBrowserData:require('../browser-data.js'),KiCadDesignModel:require('../design-model.js'),KiCadDesignDiff:require('../design-diff.js'),KiCadViewState:viewState,
  KiCadSchematicRenderer:{build:(_ast,file,metadata)=>{(calls.schematicBuilds||=[]).push({file,metadata});return {primitives:[],layers:[],page:{width:297,height:210},warnings:[]};}},
  KiCadPCBRenderer:{build:()=>({primitives:[],layers:options.layers||[],page:{width:297,height:210},warnings:[]})},
  SpikeBoard3D:{mountBoard3D(_pane,_source,config){calls.sceneMounts=(calls.sceneMounts||0)+1;calls.modelOptions=config;return{createProbeViewport(holder,config){calls.probeOptions=config;return{setSelection(){},dispose(){}};},getProbeCount(){return calls.activeProbes||0;},layerViewCapabilities(){const visibility=(options.layers||[]).filter(layer=>/\.(Cu|SilkS)$/.test(layer));return{visibility,focus:visibility.filter(layer=>layer.endsWith('.Cu'))};},setLayerView({visibleLayers,focusedLayer,preset}){calls.layerView={visibleLayers:[...visibleLayers],focusedLayer,preset};},dispose(){calls.sceneDisposed=(calls.sceneDisposed||0)+1;},setTheme(){},setTerminalLabels(visible){calls.terminalLabels=visible;}};}},
  KiCadOwnedCanvas:{bounds:core.bounds,mount:()=>canvas},KiCadReviewWorkspace:{sheetOverviewEntries:require('../review-workspace.js').sheetOverviewEntries,composeSheetOverview:require('../review-workspace.js').composeSheetOverview,refreshSheetOverview:require('../review-workspace.js').refreshSheetOverview,sheetPageHighlights:require('../review-workspace.js').sheetPageHighlights,mount:options=>{calls.workspaceOptions=options;return {openRightTab(tab){calls.openedRightTab=tab;},selectOverviewNet(...args){calls.overviewNetPick=args;return true;},selectOverviewObject(...args){calls.overviewObjectPick=args;return true;},drawAnalysisFrame(){calls.analysisFrames=(calls.analysisFrames||0)+1;return calls.analysisActive;},draw(){},setScene(){},fitSelection(){if(!captureFits)return false;(calls.fitModes||=[]).push(get('threePane').hidden?'layout':'3d');return true;},attachCanvas(){calls.attach++;},dispose(){calls.disposed++;},highlightRelated(selection){calls.related=selection;calls.relatedLayoutVisible=get('threePane').hidden&&!canvas.canvas.hidden;options.onSelection?.(selection);return true;},refreshComments(){calls.refreshed=(calls.refreshed||0)+1;},options};}},
  addEventListener:(type,callback)=>listeners.set(type,callback),removeEventListener:(type,callback)=>{if(listeners.get(type)===callback)listeners.delete(type);}};
 if(options.lazy3d){
   calls.engine=context.SpikeBoard3D;delete context.SpikeBoard3D;
   context.requestIdleCallback=callback=>callback();
 }
 if(options.leftRibbon)context.document.body.hasAttribute=name=>name==='data-workspace-chrome';
 if(options.windowLink)context.KiCadWindowLink={mount(config){calls.linkOptions=config;return{publishTheme(value){(calls.linkThemes||=[]).push(value);},dispose(){}};}};
 if(options.realRender){context.KiCadFileCompatibility=require('../file-compatibility.js');context.KiCadNetModel=require('../net-model.js');context.KiCadPCBRenderer=require('../pcb-renderer.js');context.KiCadSchematicRenderer=require('../schematic-renderer.js');}
 if(options.android){context.KiCadNetModel=require('../net-model.js');context.KiCadAndroidUI={};context.setTimeout=(fn,ms)=>{const timer=setTimeout(fn,ms);if(ms>100)timer.unref();return timer;};context.requestAnimationFrame=fn=>setTimeout(fn,0);context.cancelAnimationFrame=clearTimeout;context.IntersectionObserver=class{constructor(callback){this.callback=callback;calls.overviewObserver=this;this.observed=[];}observe(node){this.observed.push(node);}disconnect(){this.observed=[];}};const mount=context.KiCadReviewWorkspace.mount;context.KiCadReviewWorkspace.mount=opts=>({...mount(opts),overviewNetworks:()=>context.KiCadNetModel.build(opts.files,opts.getDesigns()).nets,overviewSheets:()=>[{sheet:{path:initialFile,label:'Root'},depth:0},...extraFiles.map(file=>({sheet:{path:file.path,label:'Power supply'},depth:1}))],overviewNetLinks:options.overviewNetLinks,overviewSelection:path=>options.overviewSelection?.(path)||({netIds:[],uuids:[],mode:'dim'})});}
 if(options.worker)context.KiCadLoading={indicator:(_host,config)=>{calls.stopLoading=config.onStop;return{show(){},hide(){},dispose(){}};},paint:async()=>{},run:async(_job,payload,prepare)=>{calls.workerPayload=payload;return {...prepare(),design:context.KiCadSchematicRenderer.build()};}};
 if(options.sessionStorage)context.sessionStorage=options.sessionStorage;
 if(options.miniEntries){const mount=context.KiCadReviewWorkspace.mount;context.KiCadReviewWorkspace.mount=opts=>({...mount(opts),overviewSheets:()=>options.miniEntries,...(options.blockActions?{selectBlockItems(sheet,selection){(calls.blocks||=[]).push({sheet,selection,mode:get('mode3d').getAttribute('aria-pressed')==='true'?'3d':'layout'});},getBlockInventory(){return{partCount:2,netCount:1};}}:{}),followSheet(path,netId,context){calls.followedSheet=path;calls.followedInstance=context?.instancePath;options.onFollowSheet?.(path,context);}});context.KiCadSheetHierarchyLinks=require('../sheet-hierarchy-links.js');}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../revision-viewer.js'),'utf8'),context);await tick();
 return{canvas,camera,calls,get,reports,parent,context,storage(event){listeners.get('storage')?.(event);},selectOverview(hit,detail={}){canvas.selected=hit;canvasListeners.get('kicad:select')({detail});},viewframe(){canvasListeners.get('kicad:viewframe')();},message(data,source=parent,origin='chrome-extension://ours'){listeners.get('message')({source,origin,data});},key(key,nodes=[],modifiers={}){let prevented=false;listeners.get('keydown')({key,composedPath:()=>nodes,preventDefault(){prevented=true;},...modifiers});return prevented;},hide(){listeners.get('pagehide')();}};
}

test('Layout loads the engine on the first 3D request and can retry a failed script',async()=>{
 const v=await revision('',[],{pcb:true,lazy3d:true}),head=v.context.document.head;
 const requests=()=>head.children.filter(node=>node.src?.includes('spike-board3d'));
 assert.equal(head.children.some(node=>node.rel==='preload'),false);
 assert.equal(requests().length,0);
 let opening=v.get('mode3d').onclick();assert.equal(requests().length,1);
 requests()[0].onerror();await opening;
 assert.match(v.get('engineNotice').textContent,/could not be loaded/);
 opening=v.get('mode3d').onclick();assert.equal(requests().length,2);
 v.context.SpikeBoard3D=v.calls.engine;requests().at(-1).onload();await opening;
 assert.equal(v.calls.sceneMounts,1);
 assert.equal(v.get('mode3d').getAttribute('aria-pressed'),'true');
 v.hide();
});

test('an opaque parent receives no viewer messages and a live parent receives ready state',async()=>{
 const v=await revision('',[],{parentOrigin:'null'});
 assert.equal(v.reports.length,0);
 v.parent.origin='chrome-extension://ours';
 v.canvas.draw();
 assert.ok(v.reports.some(({data})=>data.type==='kicad-review:view'&&data.phase==='ready'));
 v.hide();
});

test('PCB motion reprojects active analysis separately from pins and restores overlays at rest',async()=>{
 const v=await revision('',[],{pcb:true,layers:['F.Cu','B.Cu']});
 v.calls.analysisActive=true;
 for(const zoom of [2,4,1]){
  v.camera.zoom=zoom;v.viewframe();
  assert.equal(v.get('reviewOverlay').style.visibility,'');
  assert.equal(v.get('commentPins').style.visibility,'hidden');
 }
 assert.equal(v.calls.analysisFrames,3);
 v.calls.analysisActive=false;v.viewframe();
 assert.equal(v.get('reviewOverlay').style.visibility,'hidden');
 v.canvas.draw();
 assert.equal(v.get('commentPins').style.visibility,'');
 assert.equal(v.get('reviewOverlay').style.visibility,'');
});

test('GPU gesture frames update viewport status and camera reports; Canvas2D-only mode is selectable',async()=>{
 const v=await revision();v.canvas.motionActive=true;v.camera.center.x+=10;v.viewframe();assert.equal(v.get('drawingHost').dataset.renderBackend,'webgl-motion');assert.equal(v.get('renderMode').textContent,'2D \u00b7 WebGL');assert.equal(v.reports.at(-1).data.view.x,v.camera.center.x);
 v.get('acceleration').value='off';v.get('acceleration').onchange();assert.equal(v.canvas.acceleration,'off');
 v.canvas.motionActive=false;v.canvas.draw();assert.equal(v.get('drawingHost').dataset.renderBackend,'canvas2d');assert.equal(v.get('renderMode').textContent,'2D');
});

test('reused sheet navigation and instance choice render local values without sibling or global leakage',async()=>{
 const files=[{path:'root.kicad_sch',textVariables:{VALUE_T:'global',CONFIG:'project'},content:'(kicad_sch (uuid root) (sheet (uuid a) (property "Sheetname" "A") (property "Sheetfile" "child.kicad_sch") (property "VALUE_T" "${CONFIG}") (property "CONFIG" "A local")) (sheet (uuid b) (property "Sheetname" "B") (property "Sheetfile" "child.kicad_sch") (property "VALUE_T" "${CONFIG}") (property "CONFIG" "B local")))'},
 {path:'child.kicad_sch',textVariables:{VALUE_T:'global',CONFIG:'project'},content:'(kicad_sch (uuid child) (symbol (lib_id "Device:R") (uuid r2) (at 10 10) (property "Reference" "R2" (at 10 8)) (property "Value" "${VALUE_T}" (at 10 12)) (property "Description" "${CONFIG}")))'}];
 const v=await revision('',[],{realRender:true,projectReply:()=>({ok:true,result:files})});assert.ok(v.calls.workspaceOptions,v.get('status').textContent);const open=v.calls.workspaceOptions.openSheet;
 const value=()=>v.canvas.design.primitives.find(p=>p.property==='Value').text;
 open('child.kicad_sch',null,{viaSheet:{path:'root.kicad_sch',uuid:'a'}});assert.equal(value(),'A local');assert.equal(v.calls.workspaceOptions.getSheetInstance('child.kicad_sch'),'/root/a');
 const control=v.get('frameControls').children.find(node=>node.attributes['aria-label']==='Sheet instance');assert.equal(control.hidden,false);assert.deepEqual(control.children.map(node=>node.textContent),['/A/','/B/']);
 control.value='/root/b';control.onchange();assert.equal(value(),'B local');assert.equal(v.calls.workspaceOptions.getSheetInstance('child.kicad_sch'),'/root/b');
 open('root.kicad_sch');open('child.kicad_sch',null,{viaSheet:{path:'root.kicad_sch',uuid:'a'}});assert.equal(value(),'A local');
 assert.equal(files[1].content.includes('${VALUE_T}'),true);v.hide();
});
test('owned dedicated viewer mounts fetched designs and accepts only trusted parent commands',async()=>{
 const v=await revision();assert.equal(v.canvas.document.filename,'root.kicad_sch');assert.equal(v.calls.attach,2);
 v.message({type:'kicad-review:command',command:'fit-page'});assert.equal(v.calls.page,1);
 v.message({type:'kicad-review:command',command:'focus',position:{x:50,y:70}});assert.equal(v.camera.center.x,50);assert.equal(v.camera.center.y,70);
 const before=v.calls.draw;v.message({type:'kicad-review:command',command:'fit-page'},{},'chrome-extension://ours');v.message({type:'kicad-review:command',command:'fit-page'},v.parent,'https://github.com');assert.equal(v.calls.draw,before);
});
test('assembly variant reports retain the viewer repository revision and requested file',async()=>{
 const v=await revision(),config={schemaVersion:1,variants:[]};v.calls.workspaceOptions.onAssemblyVariant({variant:'default',config});const report=v.reports.findLast(item=>item.data.type==='kicad-review:assembly-variant');assert.equal(report.origin,'chrome-extension://ours');assert.equal(report.data.repository,'wayri/board');assert.equal(report.data.ref,'a'.repeat(40));assert.equal(report.data.file,'root.kicad_sch');assert.equal(report.data.rootFile,'root.kicad_sch');assert.deepEqual(plain(report.data.config),config);v.hide();
});
test('opening a child sheet initially prepares and displays its unambiguous scattered-folder root', async () => {
 const root={path:'design/main.kicad_sch',content:'(kicad_sch (sheet (property "Sheetfile" "../shared/child.kicad_sch")))'};
 const v=await revision('',[root],{file:'shared/child.kicad_sch',worker:true});
 assert.equal(v.canvas.document.filename,root.path);assert.equal(v.calls.workspaceOptions.rootFile,root.path);
 assert.equal(v.calls.workerPayload.rootFile,root.path);
 assert.equal(v.reports[0].data.file,root.path);
 v.calls.workspaceOptions.openSheet('shared/child.kicad_sch');assert.equal(v.canvas.document.filename,'shared/child.kicad_sch');
});
test('ambiguous schematic roots preserve the requested sheet with a visible diagnostic', async () => {
 const parents=['first/root.kicad_sch','second/root.kicad_sch'].map(path=>({path,content:'(kicad_sch (sheet (property "Sheetfile" "../shared/child.kicad_sch")))'}));
 const v=await revision('',parents,{file:'shared/child.kicad_sch'});
 assert.equal(v.canvas.document.filename,'shared/child.kicad_sch');
 assert.match(v.calls.workspaceOptions.files[0].discoveryWarning,/no unambiguous root/);
});
test('saved change focus opens the requested child while hierarchy home retains its actual root', async () => {
 const root={path:'design/main.kicad_sch',content:'(kicad_sch (sheet (property "Sheetfile" "../shared/child.kicad_sch")))'};
 const v=await revision('&focusX=250&focusY=300',[root],{file:'shared/child.kicad_sch',worker:true});
 assert.equal(v.canvas.document.filename,'shared/child.kicad_sch');assert.equal(v.calls.workspaceOptions.rootFile,root.path);
 assert.equal(v.calls.workerPayload.rootFile,'shared/child.kicad_sch');
 assert.equal(v.camera.center.x,250);assert.equal(v.camera.center.y,300);
 const invalid=await revision('&focusX=Infinity&focusY=300',[root],{file:'shared/child.kicad_sch'});
 assert.equal(invalid.canvas.document.filename,root.path);
});
test('focus rejects nonfinite, excessive and nonnumeric positions',async()=>{const v=await revision();const before=plain(v.camera.bbox);for(const position of [{x:NaN,y:2},{x:1000001,y:1},{x:'50',y:70},{x:1}])v.message({type:'kicad-review:command',command:'focus',position});assert.deepEqual(plain(v.camera.bbox),before);});
test('keyboard shortcuts ignore editable paths and modifiers',async()=>{const v=await revision();for(const key of ['f','Home','t','+']){assert.equal(v.key(key,[{tagName:'INPUT'}]),false);assert.equal(v.key(key,[{isContentEditable:true}]),false);assert.equal(v.key(key,[],{ctrlKey:true}),false);}assert.equal(v.key('Home'),true);assert.equal(v.calls.page,1);assert.equal(v.key('t'),true);assert.equal(v.canvas.dark,true);});
test('initial focus uses owned camera once project is available',async()=>{const v=await revision('&focusX=250&focusY=300');assert.equal(v.camera.center.x,250);assert.equal(v.camera.center.y,300);});
test('linked camera messages do not echo and cannot cross sheets',async()=>{
 const v=await revision();assert.equal(v.reports[0].data.phase,'ready');v.camera.center.set(150,180);v.camera.zoom=3.5;v.canvas.draw();assert.deepEqual(plain(v.reports.at(-1).data.view),{x:150,y:180,zoom:3.5,flipped:false,quarterTurns:0});
 const count=v.reports.length;v.canvas.draw();assert.equal(v.reports.length,count);
 v.message({type:'kicad-review:command',command:'set-view',file:'root.kicad_sch',view:{x:400,y:500,zoom:2}});assert.equal(v.camera.center.x,400);assert.equal(v.reports.length,count);
 v.message({type:'kicad-review:command',command:'set-view',file:'other.kicad_sch',view:{x:1,y:2,zoom:4}});assert.equal(v.camera.center.x,400);
 v.message({type:'kicad-review:command',command:'set-view',file:'root.kicad_sch',view:{x:1,y:2,zoom:Infinity}});assert.equal(v.camera.zoom,2);
});
test('active sheet identity is used in reports and received view filtering',async()=>{const v=await revision();v.canvas.document.filename='child.kicad_sch';v.key('f');assert.equal(v.reports.at(-1).data.file,'child.kicad_sch');assert.equal(v.reports.at(-1).data.phase,'ready');});
test('trusted workspace theme command sets both preferences and rejects malformed or foreign messages',async()=>{
 const v=await revision();v.message({type:'kicad-review:command',command:'set-theme',theme:'dark'});assert.equal(v.canvas.dark,true);assert.equal(v.context.document.body.dataset.uiTheme,'dark');
 for(const [theme,source,origin]of [['light',{},'chrome-extension://ours'],['light',v.parent,'https://github.com'],['system',v.parent,'chrome-extension://ours']])v.message({type:'kicad-review:command',command:'set-theme',theme},source,origin);
 assert.equal(v.canvas.dark,true);assert.equal(v.context.document.body.dataset.uiTheme,'dark');v.message({type:'kicad-review:command',command:'set-theme',theme:'light'});assert.equal(v.canvas.dark,false);assert.equal(v.context.document.body.dataset.uiTheme,'light');
});
test('zoom limits keep the camera finite and pagehide disposes owned UI resources',async()=>{const v=await revision();const center=plain(v.camera.center);v.get('zoomIn').click();assert.equal(v.camera.center.x,center.x);v.camera.zoom=9999;v.key('+');assert.equal(v.camera.zoom,10000);v.camera.zoom=.0011;v.key('-');assert.equal(v.camera.zoom,.001);v.hide();assert.equal(v.calls.disposed,2);});

 test('independent UI and drawing themes and ruler units persist through controls',async()=>{const v=await revision();v.get('uiTheme').value='dark';v.get('uiTheme').onchange();assert.equal(v.context.document.body.dataset.uiTheme,'dark');assert.equal(v.canvas.dark,false);v.get('drawingTheme').value='dark';v.get('drawingTheme').onchange();assert.equal(v.canvas.dark,true);v.get('rulerUnits').value='mil';v.get('rulerUnits').onchange();assert.equal(v.get('rulerUnits').value,'mil');});
 test('canvas theme shortcut preserves interface theme and explicit presets choose native canvas by drawing type',async()=>{const v=await revision();v.get('uiTheme').value='dark';v.get('uiTheme').onchange();v.key('t');assert.equal(v.context.document.body.dataset.uiTheme,'dark');assert.equal(v.canvas.dark,true);v.get('displayPreset').value='kicad';v.get('displayPreset').onchange();assert.equal(v.context.document.body.dataset.uiTheme,'light');assert.equal(v.canvas.dark,false);const board=await revision('',[],{pcb:true});board.get('displayPreset').value='kicad';board.get('displayPreset').onchange();assert.equal(board.context.document.body.dataset.uiTheme,'light');assert.equal(board.canvas.dark,true);});
 test('review page setup builds portrait worksheet and restores source page',async()=>{const v=await revision();v.get('settingsButton').click();v.get('pageFormat').value='A3';v.get('pagePortrait').checked=true;v.get('pageTitle').value='Review';v.get('applyPage').click();assert.equal(v.canvas.design.page.width,297);assert.equal(v.canvas.design.page.height,420);assert.equal(v.canvas.design.page.titleBlock.title,'Review');assert.ok(v.canvas.design.primitives.some(p=>p.frame));v.get('resetPage').click();assert.equal(v.canvas.design.page.height,210);});

test('paired selection relay validates parent and suppresses cross-highlight echoes',async()=>{
 const v=await revision(),selection={kind:'part',path:'board.kicad_pcb',reference:'R1'};
 v.calls.workspaceOptions.onSelection(selection);
 assert.equal(v.reports.at(-1).data.type,'kicad-review:selection');
 const count=v.reports.length;
 v.message({type:'kicad-review:command',command:'highlight-related',selection});
 assert.deepEqual(plain(v.calls.related),selection);assert.equal(v.reports.length,count);
 v.calls.related=null;
 v.message({type:'kicad-review:command',command:'highlight-related',selection},{},'chrome-extension://ours');
 v.message({type:'kicad-review:command',command:'highlight-related',selection:{...selection,reference:'R1\n'}});
 assert.equal(v.calls.related,null);
 v.message({type:'kicad-review:command',command:'refresh-comments'});assert.equal(v.calls.refreshed,1);
});
test('BoM companions use a compact surface and omit the 3D comment callback',async()=>{
 const v=await revision('&workspace=1&bomCompanion=1',[],{pcb:true});assert.equal(v.context.document.body.dataset.bomCompanion,'true');assert.equal(v.calls.workspaceOptions.bomCompanion,true);assert(v.context.document.head.children.some(n=>n.href==='chrome-extension://ours/bom-browser.css'));
 v.get('mode3d').click();await tick();assert.equal(v.calls.modelOptions.onComment,undefined);assert.equal(typeof v.calls.modelOptions.onSelect,'function');v.hide();
 const regular=await revision();assert.equal(regular.calls.workspaceOptions.bomCompanion,false);assert.equal(regular.context.document.body.dataset.bomCompanion,undefined);regular.hide();
});
test('3D opens the board before slow model inventory finishes and retains later diagnostics',async()=>{
 let release;const inventory=new Promise(resolve=>release=resolve),v=await revision('',[],{pcb:true,modelIndex:inventory});
 await v.get('mode3d').click();assert.equal(v.calls.sceneMounts,1);assert.equal(v.get('mode3d').attributes['aria-pressed'],'true');assert.ok(v.calls.modelOptions.assetPathsPromise);assert.deepEqual(plain(v.calls.modelOptions.assetWarnings),[]);
 release({paths:['models/part.wrl'],warnings:['Partial model inventory']});assert.deepEqual(plain(await v.calls.modelOptions.assetPathsPromise),['models/part.wrl']);assert.deepEqual(plain(v.calls.modelOptions.assetWarnings),['Partial model inventory']);v.hide();
});

test('3D inventory retains model paths, rejects unsafe paths, and passes diagnostics to the scene',async()=>{
 const v=await revision('',[],{pcb:true,modelIndex:{paths:['models/part.wrl','models/part.step','models/part.glb','board.kicad_pcb','../escape.wrl','/outside.wrl','models/../escape.wrl','https://elsewhere/part.wrl'],warnings:['Inventory truncated']}});
 await v.get('mode3d').click();
 assert.deepEqual(plain(await v.calls.modelOptions.assetPathsPromise),['models/part.wrl','models/part.step','models/part.glb']);
 assert.deepEqual(plain(v.calls.modelOptions.assetWarnings),['Inventory truncated']);
 assert.equal(v.calls.requests.find(m=>m.type==='repo-model-index').file,'board.kicad_pcb');
});

test('3D mode reuses successful model assets across toggles and clears them on pagehide',async()=>{
 const v=await revision('',[],{pcb:true});await v.get('mode3d').click();
 await v.calls.modelOptions.loadAsset('models/part.wrl');
 await v.get('mode3d').click();await v.get('mode3d').click();
 await v.calls.modelOptions.loadAsset('models/part.wrl');assert.equal(v.calls.assetRequests.length,1);assert.equal(v.calls.sceneMounts,1,'the camera and explode state stay in the same retained scene');assert.equal(v.calls.sceneDisposed||0,0);
 assert.equal(v.calls.assetRequests[0].repository,'wayri/board');assert.equal(v.calls.assetRequests[0].ref,'a'.repeat(40));assert.equal(v.calls.assetRequests[0].file,'models/part.wrl');
 v.hide();await v.calls.modelOptions.loadAsset('models/part.wrl');assert.equal(v.calls.assetRequests.length,2);
});

test('view settings exposes expanded state and Escape closes it without changing the drawing',async()=>{const v=await revision();v.get('settingsButton').click();assert.equal(v.get('viewerSettings').hidden,false);assert.equal(v.get('settingsButton').attributes['aria-expanded'],'true');assert.equal(v.key('Escape'),true);assert.equal(v.get('viewerSettings').hidden,true);assert.equal(v.get('settingsButton').attributes['aria-expanded'],'false');assert.equal(v.canvas.design.page.width,297);});

test('remote viewer pins branch before loading drawings and passes the same commit to review tools',async()=>{
 const v=await revision();assert.equal(v.calls.requests[0].type,'revision-resolve');assert.equal(v.calls.requests.find(m=>m.type==='project').ref,'a'.repeat(40));assert.equal(v.calls.workspaceOptions.ref,'a'.repeat(40));
});

test('floating layer selector highlights with visible context, optionally isolates and restores the previous view',async()=>{
 const v=await revision('',[],{pcb:true,layers:['F.Cu','In1.Cu','In2.Cu','B.Cu','Edge.Cuts']});
 const bar=v.get('drawingHost').children.find(child=>child.id==='floatingLayerSelector');
 assert.ok(bar);assert.equal(bar.hidden,false);const toggle=bar.children[0],mode=bar.children[1].children[0],options=bar.children[1],rows=options.children.find(node=>node.className==='compact-layer-rows'),presets=options.children.find(node=>node.className==='compact-layer-presets'),buttons=[...rows.children.map(row=>row.children[0]),...presets.children,...options.children.filter(node=>node.dataset.layer)];assert.equal(toggle.attributes['aria-expanded'],'false');toggle.click();assert.equal(toggle.attributes['aria-expanded'],'true');assert.deepEqual(buttons.map(button=>button.dataset.layer),['F.Cu','In1.Cu','In2.Cu','B.Cu','Edge.Cuts','All','Board','Copper + Silk','Filled copper','Zone outlines','Worksheet','Numbers','Net names']);
 v.canvas.visibleLayers=new Set(['F.Cu','Edge.Cuts']);
 buttons[1].click();assert.equal(toggle.attributes['aria-expanded'],'true');assert.equal(toggle.textContent,'In1.Cu');assert.equal(v.canvas.focusedLayer,'In1.Cu');assert.equal(v.canvas.layerFocusMode,'dim');assert.equal(buttons[1].attributes['aria-pressed'],'true');assert.ok(v.canvas.visibleLayers.has('F.Cu'));assert.equal(mode.value,'dim');mode.value='isolate';mode.onchange();assert.equal(v.canvas.layerFocusMode,'isolate');mode.value='dim';mode.onchange();assert.equal(v.canvas.layerFocusMode,'dim');
 buttons.find(button=>button.dataset.layer==='All').click();assert.deepEqual([...v.canvas.visibleLayers],v.canvas.design.layers);assert.equal(v.canvas.focusedLayer,null);
 buttons.find(button=>button.dataset.layer==='Copper + Silk').click();assert.deepEqual([...v.canvas.visibleLayers],['F.Cu','In1.Cu','In2.Cu','B.Cu','Edge.Cuts']);assert.equal(v.canvas.layerPresetName,'overview');assert.equal(buttons.find(button=>button.dataset.layer==='Copper + Silk').attributes['aria-pressed'],'true');assert.equal(buttons.find(button=>button.dataset.layer==='All').attributes['aria-pressed'],'false');
 const marker=bar.children[1].children.find(node=>node.className==='pin-one-toggle').children[0];
 assert.equal(marker.type,'checkbox');assert.equal(marker.checked,true);assert.equal(v.canvas.showPinOneMarkers,true);
 marker.checked=false;marker.onchange();assert.equal(v.canvas.showPinOneMarkers,false);
 marker.checked=true;marker.onchange();assert.equal(v.canvas.showPinOneMarkers,true);
 const sidebarEye=v.get('layerList').children[0].children[2].children[0];sidebarEye.checked=false;sidebarEye.onchange();assert.equal(v.canvas.visibleLayers.has('In1.Cu'),false);assert.equal(buttons.find(button=>button.dataset.layer==='Copper + Silk').attributes['aria-pressed'],'false');
 buttons.find(button=>button.dataset.layer==='Worksheet').click();assert.equal(v.canvas.paperVisible,true);buttons.find(button=>button.dataset.layer==='Worksheet').click();assert.equal(v.canvas.paperVisible,false);buttons.find(button=>button.dataset.layer==='Net names').click();assert.equal(v.canvas.showNetNames,true);assert.equal(v.get('showNetNames').checked,true);assert.equal(buttons.find(button=>button.dataset.layer==='Net names').attributes['aria-pressed'],'true');buttons.find(button=>button.dataset.layer==='Net names').click();assert.equal(v.canvas.showNetNames,false);
 await v.get('mode3d').click();assert.equal(bar.hidden,true);await v.get('mode3d').click();assert.equal(bar.hidden,false);
 const schematic=await revision();assert.equal(schematic.get('drawingHost').children.some(child=>child.id==='floatingLayerSelector'),false);
});


test('layer eyes toggle visibility independently and the picker stays open until dismissal',async()=>{
 const v=await revision('',[],{pcb:true,layers:['F.Cu','In1.Cu','B.Cu','Edge.Cuts','F.SilkS']});
 const bar=v.get('drawingHost').children.find(child=>child.id==='floatingLayerSelector'),toggle=bar.children[0],items=bar.children[1].children.find(node=>node.className==='compact-layer-rows').children;
 assert.deepEqual(items.map(item=>item.children[1].dataset.layerVisibility),v.canvas.design.layers);
 v.canvas.visibleLayers=new Set(v.canvas.design.layers);v.canvas.draw();toggle.click();const eye=items[1].children[1];eye.click();assert.equal(v.canvas.visibleLayers.has('In1.Cu'),false);assert.equal(eye.attributes['aria-label'],'Show In1.Cu');assert.equal(eye.attributes['aria-pressed'],'false');assert.equal(toggle.attributes['aria-expanded'],'true');
 eye.click();assert.equal(v.canvas.visibleLayers.has('In1.Cu'),true);assert.equal(eye.attributes['aria-label'],'Hide In1.Cu');assert.equal(toggle.attributes['aria-expanded'],'true');
 for(const listener of bar.listeners.get('focusout'))listener({relatedTarget:eye});assert.equal(toggle.attributes['aria-expanded'],'true');
 for(const listener of bar.listeners.get('focusout'))listener({relatedTarget:v.get('fitButton')});assert.equal(toggle.attributes['aria-expanded'],'false');
 toggle.click();for(const listener of bar.listeners.get('keydown'))listener({key:'Escape',preventDefault(){},stopPropagation(){}});assert.equal(toggle.attributes['aria-expanded'],'false');
});

test('docked Layout has no floating Layers button and the shortcut opens the layer sidebar',async()=>{
 const v=await revision('',[],{pcb:true,leftRibbon:true,layers:['F.Cu','In1.Cu','B.Cu']});
 assert.equal(v.get('drawingHost').children.some(node=>node.id==='floatingLayerSelector'),false);
 assert.equal(v.key('l'),true);
 assert.equal(v.calls.openedRightTab,'layers');
 assert.equal(v.key(']'),true);
 assert.equal(v.canvas.focusedLayer,'F.Cu');
 const row=()=>v.get('layerList').children[0].children[2];
 const [visibility,focus]=row().children;
 assert.equal(visibility.type,'checkbox');
 assert.equal(visibility.getAttribute('aria-label'),'Show layer In1.Cu');
 assert.equal(focus.getAttribute('aria-label'),'Focus layer In1.Cu');
 assert.equal(focus.children.at(-1).textContent,'In1.Cu');
 const visible=[...v.canvas.visibleLayers];
 focus.click();
 assert.equal(v.canvas.focusedLayer,'In1.Cu');
 assert.deepEqual([...v.canvas.visibleLayers],visible);
 assert.equal(row().children[1].getAttribute('aria-pressed'),'true');
 const other=v.get('layerList').children[0].children[3].children[0];
 other.checked=false;other.onchange();
 assert.equal(v.canvas.visibleLayers.has('B.Cu'),false);
 assert.equal(v.canvas.focusedLayer,'In1.Cu');
 v.hide();
});

test('3D uses the Layers sidebar state and retains it on return to Layout',async()=>{
 const v=await revision('',[],{pcb:true,leftRibbon:true,layers:['F.Cu','In1.Cu','B.Cu','F.SilkS','F.Mask']});
 await v.get('mode3d').click();
 assert.deepEqual(plain(v.calls.layerView.visibleLayers),v.canvas.design.layers);
 assert.equal(v.key('l'),true);assert.equal(v.calls.openedRightTab,'layers');
 const row=i=>v.get('layerList').children.flatMap(group=>group.children.slice(1))[i],silk=row(3).children[0];
 assert.equal(row(4).children[0].disabled,true);
 assert.equal(silk.disabled,false);silk.checked=false;silk.onchange();
 assert.equal(v.calls.layerView.visibleLayers.includes('F.SilkS'),false);
 row(1).children[1].click();assert.equal(v.calls.layerView.focusedLayer,'In1.Cu');
 v.get('layersRestore').click();assert.equal(v.calls.layerView.focusedLayer,null);
 assert.equal(v.calls.layerView.visibleLayers.includes('F.SilkS'),false);
 v.get('layersCopper').click();assert.equal(v.calls.layerView.preset,'overview');
 assert.deepEqual(plain(v.calls.layerView.visibleLayers),['F.Cu','In1.Cu','B.Cu','F.SilkS']);
 assert.equal(v.get('layersCopper').getAttribute('aria-pressed'),'true');
 v.get('layersAll').click();assert.equal(v.calls.layerView.visibleLayers.includes('F.SilkS'),true);
 await v.get('mode3d').click();assert.equal(row(4).children[0].disabled,false);
 assert.ok(v.canvas.visibleLayers.has('F.SilkS'));
 v.hide();
});

test('layer picker shortcuts open the controls, cycle copper and switch isolation',async()=>{
 const v=await revision('',[],{pcb:true,layers:['F.Cu','In1.Cu','B.Cu','Edge.Cuts']});
 const bar=v.get('drawingHost').children.find(child=>child.id==='floatingLayerSelector'),toggle=bar.children[0];
 assert.equal(toggle.attributes['aria-expanded'],'false');
 assert.equal(v.key('l'),true);assert.equal(toggle.attributes['aria-expanded'],'true');
 assert.equal(v.key(']'),true);assert.equal(v.canvas.focusedLayer,'F.Cu');
 assert.equal(v.key(']'),true);assert.equal(v.canvas.focusedLayer,'In1.Cu');
 assert.equal(v.key('['),true);assert.equal(v.canvas.focusedLayer,'F.Cu');
 assert.equal(v.key('L',[],{shiftKey:true}),true);assert.equal(v.canvas.layerFocusMode,'isolate');
 assert.equal(v.key('Escape'),true);assert.equal(toggle.attributes['aria-expanded'],'false');
 assert.equal(v.key('Escape'),true);assert.equal(v.canvas.focusedLayer,null);
});

test('schematic opens the root on first visit, then restores the last sheet and repeated instance',async()=>{
 const root={path:'root.kicad_sch',content:'(kicad_sch (uuid root) (sheet (uuid a) (property "Sheetname" "A") (property "Sheetfile" "child.kicad_sch")) (sheet (uuid b) (property "Sheetname" "B") (property "Sheetfile" "child.kicad_sch")))'};
 const child={path:'child.kicad_sch',content:'(kicad_sch (uuid child))'};
 const values=new Map(),localStorage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 const options={localStorage,realRender:true,projectReply:()=>({ok:true,result:[root,child]})};
 const first=await revision('',[],options);
 assert.equal(first.canvas.document.filename,root.path);
 first.calls.workspaceOptions.openSheet(child.path,null,{instancePath:'/root/b'});
 assert.equal(first.canvas.document.filename,child.path);
 first.hide();
 const reopened=await revision('',[],options);
 assert.equal(reopened.canvas.document.filename,child.path);
 assert.equal(reopened.calls.workspaceOptions.getSheetInstance(child.path),'/root/b');
 reopened.hide();
 const missing=await revision('',[],{...options,projectReply:()=>({ok:true,result:[root]})});
 assert.equal(missing.canvas.document.filename,root.path);
 missing.hide();
});

test('sheet tree floats below the drawing, minimizes, closes, reopens from settings and focuses a page',async()=>{
 const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'}],{android:true});
 const miniature=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),heading=miniature.children[0],body=miniature.children[1];
 assert.equal(miniature.hidden,false);assert.equal(heading.children[1].attributes['aria-expanded'],'true');
 heading.children[1].click();assert.equal(body.hidden,true);heading.children[1].click();assert.equal(body.hidden,false);
 heading.children.find(n=>n.attributes['aria-label']==='Close sheet tree').click();assert.equal(miniature.hidden,true);
 v.get('viewerSettings').children.find(node=>node.id==='showSheetTree').click();assert.equal(miniature.hidden,false);assert.equal(body.hidden,false);assert.equal(v.get('viewerSettings').hidden,true);
 await v.context.KiCadSheetOverview.open();
 const svg=body.children[0],node=svg.children.find(node=>node.attributes.role==='button'&&node.attributes['aria-label']==='Go to Power supply');
 assert.equal(svg.attributes.width,'100%');assert.ok(Number(svg.attributes.height)<=160);assert.ok(svg.children.some(child=>child.tagName==='defs'||child.children?.some(item=>item.attributes.id==='sheetTreeArrow')),'directional miniature arrow definition');
 assert.ok(node);const before={...v.camera.bbox};node.click();assert.notDeepEqual(v.camera.bbox,before);assert.equal(v.context.KiCadSheetOverview.isOpen(),true);
 v.context.KiCadSheetOverview.close();
});

test('KERO-sized miniature keeps five siblings in one compact rank despite mixed paper sizes',async()=>{
 const names=['power','bank3','bank1','decoder','bank2'];
 const files=[{path:'root.kicad_sch',content:'(kicad_sch (uuid root) (paper "A3") '+names.map((name,i)=>`(sheet (at ${i*30} 10) (uuid child${i}) (property "Sheetname" "${name}") (property "Sheetfile" "${name}.kicad_sch"))`).join(' ')+')'},...names.map((name,i)=>({path:name+'.kicad_sch',content:`(kicad_sch (uuid page${i}) (paper "${i%2?'A4':'A2'}"))`}))];
 const miniEntries=miniatureEntries(6).map((entry,i)=>({...entry,sheet:{path:files[i].path,label:i?names[i-1]:'Encoder'},placements:entry.placements.map(p=>({...p,path:files[i].path}))}));
 const v=await revision('',files.slice(1),{android:true,miniEntries});
 const miniature=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),svg=miniature.children[1].children[0];
 const cards=svg.children.filter(node=>node.attributes.role==='button'),rects=cards.map(node=>node.children.find(child=>child.attributes.width));
 assert.equal(cards.length,6);assert.ok(cards.every(node=>!node.children.some(child=>child.attributes.r)),'navigator cards omit decorative dots');assert.ok(rects.every(rect=>rect.attributes.width==='192'&&rect.attributes.height==='64'),'paper formats never turn navigator cards into page-sized boxes');
 const root=cards.find(node=>node.attributes['aria-label']==='Go to Encoder'),children=cards.filter(node=>node!==root);assert.ok(root);
 assert.equal(new Set(children.map(node=>node.children.find(child=>child.attributes.width).attributes.y)).size,1,'siblings must not wrap to a false lower level');
 const paths=svg.children.filter(node=>node.attributes['data-parent-path']);assert.equal(paths.length,5);assert.ok(paths.every(node=>node.attributes.d.startsWith('M ')));
 v.hide();
});
test('Android all-sheet overview composes every loaded page on a single canvas',async()=>{
 const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'}],{android:true});
 await v.context.KiCadSheetOverview.open();
 assert.equal(v.context.KiCadSheetOverview.isOpen(),true);
 assert.deepEqual(v.canvas.design.primitives.filter(p=>p.type==='text').map(p=>p.text),['Root','Power supply']);
 assert.equal(v.canvas.document.filename,'all-sheets');
 v.context.KiCadSheetOverview.close();assert.equal(v.context.KiCadSheetOverview.isOpen(),false);
 const desktop=await revision();assert.equal(typeof desktop.context.KiCadSheetOverview.open,'function');
});

test('maximized sheet tree zoom and drag pan preserve their view through highlight refresh and never navigate after dragging',async()=>{
 const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'}],{android:true});await v.context.KiCadSheetOverview.open();
 const mini=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),body=mini.children[1],tools=mini.children[2];
 mini.children[0].children.find(node=>node.id==='maximizeSheetTree').click();let svg=body.children[0];
 const box=()=>svg.attributes.viewBox.split(' ').map(Number),fire=(type,extra={})=>{for(const listener of svg.listeners.get(type)||[])listener({preventDefault(){},stopPropagation(){},...extra});};
 svg.getBoundingClientRect=()=>({left:10,top:50,width:280,height:160});const fit=box();tools.children[1].click();assert.ok(box()[2]<fit[2]);assert.equal(tools.children[3].textContent,'125%');
 fire('wheel',{deltaY:-100,clientX:150,clientY:130});assert.ok(box()[2]<fit[2]/1.25);const zoomed=box();
 fire('pointerdown',{button:0,pointerId:1,clientX:150,clientY:130});fire('pointermove',{pointerId:1,clientX:185,clientY:140});fire('pointerup',{pointerId:1});assert.ok(box()[0]<zoomed[0]);assert.ok(box()[1]<zoomed[1]);
 const before={...v.camera.bbox},sheet=svg.children.find(node=>node.attributes['aria-label']==='Go to Power supply');sheet.click();assert.deepEqual(v.camera.bbox,before,'panning a node does not navigate');
 const panned=box();v.context.KiCadSheetOverview.refreshTree();svg=body.children[0];assert.deepEqual(box(),panned,'highlight redraw preserves miniature camera');
 fire('keydown',{key:'ArrowRight'});assert.ok(box()[0]>panned[0]);fire('keydown',{key:'Home'});assert.deepEqual(box(),fit);
 tools.children[0].click();assert.ok(box()[2]>fit[2]);tools.children[2].click();assert.deepEqual(box(),fit);
 v.context.KiCadSheetOverview.dispose();
});

test('sheet tree header drag and keyboard move the box within its drawing pane and restore placement after maximizing',async()=>{
 const v=await revision('',[],{android:true}),host=v.get('drawingHost'),mini=host.children.find(node=>node.className==='sheet-tree-miniature'),header=mini.children[0];
 host.getBoundingClientRect=()=>({left:100,top:80,width:800,height:600});mini.getBoundingClientRect=()=>({left:100+(parseFloat(mini.style.left)||12),top:80+(parseFloat(mini.style.top)||368),width:280,height:220});
 const fire=(type,extra={})=>{for(const listener of header.listeners.get(type)||[])listener({target:header,preventDefault(){},stopPropagation(){},...extra});};
 fire('pointerdown',{pointerId:5,button:0,clientX:150,clientY:450});fire('pointermove',{pointerId:5,clientX:5000,clientY:5000});fire('pointerup',{pointerId:5});assert.equal(mini.style.left,'516px');assert.equal(mini.style.top,'376px');
 fire('keydown',{key:'ArrowLeft',shiftKey:true});assert.equal(mini.style.left,'484px');fire('keydown',{key:'ArrowUp'});assert.equal(mini.style.top,'364px');
 header.children.find(node=>node.id==='maximizeSheetTree').click();assert.equal(mini.style.left,'');header.children.find(node=>node.id==='maximizeSheetTree').click();assert.equal(mini.style.left,'484px');assert.equal(mini.style.top,'364px');
 fire('pointerdown',{pointerId:6,button:0,clientX:150,clientY:450});fire('pointermove',{pointerId:6,clientX:-5000,clientY:-5000});fire('pointercancel',{pointerId:6});assert.equal(mini.style.left,'4px');assert.equal(mini.style.top,'4px');
 v.context.KiCadSheetOverview.dispose();
});

test('shared overview filters highlighted sheets by default and restores all sheets when cleared',async()=>{
 let active=true;
 const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'},{path:'other.kicad_sch',content:'(kicad_sch)'}],{android:true,overviewSelection:path=>({netActive:active,netIds:active&&path!=='other.kicad_sch'?['VCC']:[],uuids:[],mode:'dim'})});
 await v.context.KiCadSheetOverview.open();
 assert.equal(v.canvas.design.primitives.filter(p=>p.type==='text').length,2);
 const minimap=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature').children[1].children[0];
 assert.equal(minimap.children.filter(node=>node.attributes.role==='button').length,3);
 const heading=v.get('drawingHost').children.find(node=>node.id==='sheetOverview').children[0],filter=heading.children.find(node=>node.textContent==='Connected sheets only');await filter.click();assert.equal(v.canvas.design.primitives.filter(p=>p.type==='text').length,3);await filter.click();
 active=false;await v.context.KiCadSheetOverview.refresh();
 assert.equal(v.canvas.design.primitives.filter(p=>p.type==='text').length,3);
 v.context.KiCadSheetOverview.close();
});

test('all-sheet highlight refresh retains geometry, camera and the miniature DOM',async()=>{
 let active=false;const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'}],{android:true,overviewSelection:()=>({netActive:active,netIds:active?['GND']:[],uuids:[],mode:'dim'})});
 await v.context.KiCadSheetOverview.open();const geometry=v.canvas.design,builds=v.calls.schematicBuilds.length,fits=v.calls.board,mini=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),svg=mini.children[1].children[0];
 v.camera.center.x=77;v.camera.center.y=88;v.camera.zoom=2.4;active=true;await v.context.KiCadSheetOverview.refresh();
 assert.equal(v.canvas.design,geometry);assert.equal(v.calls.schematicBuilds.length,builds);assert.equal(v.calls.board,fits);assert.deepEqual([v.camera.center.x,v.camera.center.y,v.camera.zoom],[77,88,2.4]);assert.equal(mini.children[1].children[0],svg);
 v.context.KiCadSheetOverview.close();
});

test('net-map shows saved link endpoints and omits isolated net matches',async()=>{
 const v=await revision('',[{path:'child.kicad_sch',content:'(kicad_sch)'},{path:'other.kicad_sch',content:'(kicad_sch)'}],{android:true,overviewSelection:()=>({netActive:true,netIds:['POWER'],uuids:[],mode:'dim'}),overviewNetLinks:()=>[{name:'POWER',from:{path:'root.kicad_sch',position:{x:10,y:10}},to:{path:'child.kicad_sch',position:{x:15,y:15}}}]});
 await v.context.KiCadSheetOverview.openNetMap();const heading=v.get('drawingHost').children.find(node=>node.id==='sheetOverview').children[0];
 assert.equal(v.context.KiCadSheetOverview.isOpen(),true);assert.deepEqual(Array.from(v.canvas.design.overviewPages,p=>p.path),['root.kicad_sch','child.kicad_sch']);
 for(const label of ['Connected sheets only','Net links','Hierarchy links'])assert.equal(heading.children.find(node=>node.textContent===label).getAttribute('aria-pressed'),'true');
 v.context.KiCadSheetOverview.close();
});

test('net-map picks respect Part mode and Shift individual picks while forwarding additive net selection',async()=>{
 const v=await revision('',[],{android:true});await v.context.KiCadSheetOverview.open();const hit={sourcePath:'root.kicad_sch',uuid:'wire',kind:'wire',sourceInstanceId:'instance'};
 v.get('selectionMode').value='part';v.selectOverview(hit);assert.deepEqual(v.calls.overviewObjectPick,['root.kicad_sch','wire']);assert.equal(v.calls.overviewNetPick,undefined);
 v.get('selectionMode').value='all';v.selectOverview(hit,{multi:true});assert.deepEqual(v.calls.overviewNetPick,['root.kicad_sch','wire','instance',true,null]);v.calls.overviewNetPick=null;
 v.selectOverview(hit,{individual:true,multi:true});assert.equal(v.calls.overviewNetPick,null);v.context.KiCadSheetOverview.close();
});

test('all-sheets Unselect and Clear highlights clear local picks and delegate to shared actions',async()=>{
 const v=await revision('',[],{android:true});await v.context.KiCadSheetOverview.open();
 const heading=v.get('drawingHost').children.find(node=>node.id==='sheetOverview').children[0];
 for(const [label,id]of [['Unselect','unselect'],['Clear highlights','clearHighlights']]){
  let invoked=0;v.get(id).onclick=()=>invoked++;v.canvas.selected={uuid:'wire'};
  const action=heading.children.find(node=>node.textContent===label);assert.ok(action);assert.equal(action.hidden,false);action.click();
  assert.equal(invoked,1);assert.equal(v.canvas.selected,null);
 }
 v.context.KiCadSheetOverview.dispose();
 assert.equal(v.get('unselect').listeners.get('click').size,0);assert.equal(v.get('clearHighlights').listeners.get('click').size,0);
});


test('the drawing footer uses the readable selection label for schematic nets',async()=>{
 const view=await revision('',[],{realRender:true});
 view.canvas.netHighlight={kind:'schematic',name:'Unnamed network (wire-a)',displayName:'EN / PGOOD'};
 view.canvas.highlightCount=1;
 view.canvas.draw();
 assert.equal(view.get('drawingViewLabel').textContent,'Highlighted net · EN / PGOOD');
 view.canvas.netHighlight={kind:'schematic',name:'Unnamed network (wire-a)'};
 view.canvas.draw();
 assert.equal(view.get('drawingViewLabel').textContent,'Highlighted net · Unnamed network');
 view.canvas.netHighlight={primitives:[]};
 view.canvas.draw();
 assert.equal(view.get('drawingViewLabel').textContent,'Highlighted components');
 view.hide();
});

test('unchanged drawing frames do not rewrite status labels or copper controls',async()=>{
 const v=await revision('',[],{pcb:true,layers:['F.Cu','B.Cu']});v.viewframe();
 let writes=0;for(const id of ['renderMode','accelerationStatus','viewScale','drawingViewLabel']){const node=v.get(id);let value=node.textContent;Object.defineProperty(node,'textContent',{get:()=>value,set:next=>{writes++;value=next;}});}
 for(let i=0;i<100;i++)v.viewframe();assert.equal(writes,0);
 v.camera.zoom*=2;v.viewframe();assert.equal(writes,1);assert.equal(v.get('viewScale').textContent,Math.round(v.camera.zoom/4*100)+'%');
});
test('Stop during drawing fetch sends scoped cancellation and blocks late viewer activation',async()=>{
 let complete;const view=await revision('',[],{worker:true,projectReply:()=>new Promise(resolve=>complete=resolve)});const initial=view.calls.requests.find(r=>r.type==='project');assert.ok(initial.loadId);view.calls.stopLoading();await tick();assert.match(view.get('status').textContent,/Loading stopped/);assert.equal(view.calls.attach,0);assert.equal(view.calls.requests.find(r=>r.type==='load-cancel').loadId,initial.loadId);
 complete({ok:true,result:[{path:'root.kicad_sch',content:'(kicad_sch)'}]});await tick();assert.equal(view.calls.attach,0);assert.equal(view.get('status').children.at(-1).textContent,'Retry loading');
});


test('handled PCB flip does not also fit and repeated or composing keys leave the camera alone',async()=>{
 const v=await revision('',[],{pcb:true}),before=v.calls.board;
 for(const extra of [{defaultPrevented:true},{repeat:true},{isComposing:true}])assert.equal(v.key('f',[],extra),false);
 assert.equal(v.calls.board,before);assert.equal(v.key('F',[],{shiftKey:true}),true);assert.equal(v.calls.board,before+1);
});


test('pad and net-name preference is shared across 2D and the mounted 3D scene',async()=>{
 const v=await revision('',[],{pcb:true});v.get('showNetNames').checked=true;v.get('showNetNames').onchange();await v.get('mode3d').click();
 assert.equal(v.calls.modelOptions.showNetNames,true);
 v.calls.modelOptions.onTerminalLabelsChange(false);assert.equal(v.canvas.showNetNames,false);assert.equal(v.get('showNetNames').checked,false);assert.equal(v.calls.terminalLabels,false);
 v.get('showNetNames').checked=true;v.get('showNetNames').onchange();assert.equal(v.calls.terminalLabels,true);
});

// Exercise actual saved geometry through the workspace callbacks, not a fake resolver.
test('probe switching resolves saved component and terminal identity with cached geometry',async()=>{
 const pcb='(kicad_pcb (version 20241229) (layers (0 "F.Cu" signal)) (footprint "R" (layer "F.Cu") (at 10 20) (uuid fp) (path "/root/sym") (property "Reference" "R9") (pad "1" smd rect (at 0 0) (size 2 1) (layers "F.Cu") (uuid pad1))))';
 const v=await revision('',[{path:'board.kicad_pcb',content:pcb}],{realRender:true});
 const resolve=v.calls.workspaceOptions.resolveProbeViews;
 const first=await resolve(null,{canonical:{kind:'part',path:'root.kicad_sch',reference:'R1',uuid:'sym'}},'layout');
 assert.equal(first.entry.path,'board.kicad_pcb');assert.equal(first.group.name,'R9');assert.ok(first.group.primitives.length);
 const pin=await resolve(null,{canonical:{kind:'pin',path:'root.kicad_sch',reference:'R1',ownerUuid:'sym',pinNumber:'1'}},'3d');
 assert.equal(pin.entry.design,first.entry.design);assert.ok(pin.group.primitives.every(p=>String(p.pinNumber??p.name)==='1'));
 assert.equal(v.calls.requests.filter(r=>r.type==='project').length,1);
 await assert.rejects(resolve(null,{canonical:{kind:'pin',path:'root.kicad_sch',reference:'R1',ownerUuid:'sym',pinNumber:'999'}},'layout'),/no rendered geometry/);
 await assert.rejects(resolve(null,null,'layout'),/Select a saved/);
 v.hide();await assert.rejects(resolve(null,{canonical:{kind:'part',path:'root.kicad_sch',reference:'R1',uuid:'sym'}},'layout'),/closed/);
});

test('switching the main view to2D retains its active3Dprobe parent until workspace close',async()=>{
 const v=await revision('',[],{pcb:true});await v.get('mode3d').click();const config=v.calls.modelOptions;v.calls.activeProbes=1;
 await v.get('mode3d').click();assert.equal(v.calls.sceneDisposed||0,0);assert.equal(v.get('threePane').hidden,true);
 await v.get('mode3d').click();assert.equal(v.calls.modelOptions,config);assert.equal(v.get('threePane').hidden,false);
 v.hide();assert.equal(v.calls.sceneDisposed,1);
});


test('pin and pad numbers toggle independently of net names and persist through the 3D API',async()=>{
 const v=await revision('',[],{pcb:true});assert.equal(v.canvas.showTerminalNumbers,true);assert.equal(v.canvas.showNetNames,false);
 v.get('showTerminalNumbers').checked=false;v.get('showTerminalNumbers').onchange();assert.equal(v.canvas.showTerminalNumbers,false);assert.equal(v.canvas.showNetNames,false);
 v.get('showNetNames').checked=true;v.get('showNetNames').onchange();await v.get('mode3d').click();assert.equal(v.calls.modelOptions.showTerminalNumbers,false);assert.equal(v.calls.modelOptions.showNetNames,true);
 v.calls.modelOptions.onTerminalNumbersChange(true);assert.equal(v.canvas.showTerminalNumbers,true);assert.equal(v.canvas.showNetNames,true);assert.equal(v.get('showTerminalNumbers').checked,true);
 v.get('frameControls').children.find(button=>button.id==='terminalNumbersButton').click();assert.equal(v.canvas.showTerminalNumbers,false);assert.equal(v.canvas.showNetNames,true);
 const schematic=await revision();assert.equal(schematic.canvas.showTerminalNumbers,true);schematic.get('frameControls').children.find(button=>button.id==='terminalNumbersButton').click();assert.equal(schematic.canvas.showTerminalNumbers,false);
});


test('all dedicated viewer templates expose independent number and net controls',()=>{
 for(const name of ['schematic-viewer.html','pcb-viewer.html','revision-viewer.html']){
  const html=fs.readFileSync(path.join(__dirname,'..',name),'utf8');assert.equal((html.match(/id="showTerminalNumbers"/g)||[]).length,1,name);assert.equal((html.match(/id="showNetNames"/g)||[]).length,1,name);
 }
});


test('3D probe camera changes reach the floating guide refresh callback',async()=>{
 const v=await revision('',[],{pcb:true});await v.get('mode3d').click();let refreshed=0;const onViewChange=()=>refreshed++;
 await v.calls.workspaceOptions.mountProbe3D({}, {entry:{path:'board.kicad_pcb'},group:{kind:'part',name:'R1',primitives:[]},onSelect(){},onViewChange});
 assert.equal(v.calls.probeOptions.onViewChange,onViewChange);v.calls.probeOptions.onViewChange();assert.equal(refreshed,1);v.hide();
});


test('legacy subsheet rendering retains sheet count, saved root and suffix-free sheet name',async()=>{
 const source='EESchema Schematic File Version 2\n$Sheet\nS 100 100 200 200\nU 1234ABCD\nF0 "Power" 60\nF1 "power.sch" 60\n$EndSheet\n$EndSCHEMATC\n',child={path:'hw/power.sch',content:'EESchema Schematic File Version 2\n$EndSCHEMATC\n'};
 const v=await revision('',[],{file:'hw/vna2.sch',projectReply:()=>({ok:true,result:[{path:'hw/vna2.sch',content:source},child]})});assert.equal(v.calls.workspaceOptions.rootFile,'hw/vna2.sch');v.calls.workspaceOptions.openSheet('hw/power.sch');assert.equal(v.canvas.document.filename,'hw/power.sch');const built=v.calls.schematicBuilds.find(call=>call.file==='hw/power.sch');assert.equal(built.metadata.sheetCount,2);assert.equal(built.metadata.sheetNumber,2);assert.equal(built.metadata.sheetName,'/power/');v.hide();
});


test('popup sheet navigation uses saved connectivity and repeated placements without changing the main drawing',async()=>{
 const root='(kicad_sch (uuid root) (global_label "VCC" (uuid supply-label) (at 10 10 0) (shape input) (effects (font (size 1 1)))) (sheet (at 30 30) (size 10 10) (uuid a) (property "Sheetname" "Channel A") (property "Sheetfile" "child.kicad_sch")) (sheet (at 50 30) (size 10 10) (uuid b) (property "Sheetname" "Channel B") (property "Sheetfile" "child.kicad_sch")) (sheet (at 70 30) (size 10 10) (uuid c) (property "Sheetname" "Unconnected") (property "Sheetfile" "other.kicad_sch")))';
 const files=[{path:'root.kicad_sch',content:root},{path:'child.kicad_sch',content:'(kicad_sch (uuid child) (global_label "VCC" (uuid supply-label) (at 10 10 0) (shape input) (effects (font (size 1 1)))))'},{path:'other.kicad_sch',content:'(kicad_sch (uuid other) (label "VCC" (uuid isolated-label) (at 10 10 0) (effects (font (size 1 1)))))'}];
 const v=await revision('',[],{realRender:true,projectReply:()=>({ok:true,result:files})}),before={camera:plain(v.camera.center),draw:v.calls.draw,requests:v.calls.requests.length},get=v.calls.workspaceOptions.getSchematicProbeRows;
 const result=await get({entry:{path:'root.kicad_sch'}},{canonical:{kind:'net',path:'root.kicad_sch',netName:'VCC'}});
 assert.equal(result.sheets.length,4);assert.equal(result.occurrences.length,3);assert.equal(new Set(result.occurrences.map(r=>r.id)).size,3);assert.ok(result.occurrences.some(r=>r.label.includes('Channel A')));assert.ok(result.occurrences.some(r=>r.label.includes('Channel B')));assert.equal(result.sheets.find(r=>r.entry.path==='other.kicad_sch').group.primitives.length,0);
 assert.deepEqual(plain(v.camera.center),before.camera);assert.equal(v.calls.draw,before.draw);assert.equal(v.calls.requests.length,before.requests);
 const repeat=await get(result.occurrences[0],result.occurrences[0].selection);assert.equal(repeat.sheets[0].entry.design,result.sheets[0].entry.design);assert.equal(v.calls.requests.length,before.requests);
 v.hide();await assert.rejects(get(null,{canonical:{kind:'net',path:'root.kicad_sch',netName:'VCC'}}),/closed/);
});

test('component popup occurrences retain the explicitly selected reused-sheet instance',async()=>{
 const files=[{path:'root.kicad_sch',content:'(kicad_sch (uuid root) (sheet (uuid a) (at 10 10) (size 5 5) (property "Sheetname" "A") (property "Sheetfile" "child.kicad_sch")) (sheet (uuid b) (at 20 10) (size 5 5) (property "Sheetname" "B") (property "Sheetfile" "child.kicad_sch")))'},
 {path:'child.kicad_sch',content:'(kicad_sch (uuid child) (lib_symbols (symbol "Device:R" (symbol "R_0_1" (rectangle (start -1 -2) (end 1 2) (stroke (width .2)) (fill (type none)))))) (symbol (lib_id "Device:R") (at 10 10) (uuid sym) (property "Reference" "R1") (instances (project "Demo" (path "/root/a" (reference "R1") (unit 1)) (path "/root/b" (reference "R1") (unit 1))))))'}];
 const v=await revision('',[],{realRender:true,projectReply:()=>({ok:true,result:files})}),selection={canonical:{kind:'part',path:'board.kicad_pcb',reference:'R1',symbolUuid:'sym',tstampPath:'/root/a/sym'}};
 const rows=await v.calls.workspaceOptions.getSchematicProbeRows(null,selection);assert.equal(rows.sheets.length,3);assert.equal(rows.occurrences.length,1);assert.ok(rows.occurrences[0].label.endsWith('A'));const resolved=await v.calls.workspaceOptions.resolveProbeViews(null,selection,'schematic');assert.equal(resolved.selection.canonical.tstampPath,'/root/a/sym');v.hide();
});

test('schematic-origin 3D probe requests the target board model inventory',async()=>{
 const v=await revision('',[{path:'hw/board.kicad_pcb',content:'(kicad_pcb)'}]);
 await v.calls.workspaceOptions.mountProbe3D({}, {entry:{path:'hw/board.kicad_pcb'},group:{kind:'part',name:'R1',primitives:[]},onSelect(){},onViewChange(){}});
 assert.equal(v.calls.requests.find(m=>m.type==='repo-model-index').file,'hw/board.kicad_pcb');v.hide();
});

test('a newly selected unnamed schematic net opens the correct layout/3D probe and maps back by saved terminals',async()=>{
 const schematic={path:'root.kicad_sch',content:fs.readFileSync(path.join(__dirname,'fixtures/kicad8/custom_fields.kicad_sch'),'utf8')},model=require('../design-model.js').buildProject([schematic]),resistor=model.objects.find(o=>o.reference==='R1'),connector=model.objects.find(o=>o.reference==='J1');
 const footprint=(o,x)=>`(footprint "test" (layer "F.Cu") (at ${x} 10) (uuid fp-${o.reference}) (path "/${o.uuid}") (property "Reference" "${o.reference}") (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (uuid pad-${o.reference}-1) (net 1 "NET_ONE")) (pad "2" smd rect (at 0 2) (size 1 1) (layers "F.Cu") (uuid pad-${o.reference}-2) (net 2 "NET_TWO")))`;
 const board={path:'board.kicad_pcb',content:`(kicad_pcb (version 20241229) (layers (0 "F.Cu" signal)) (net 1 "NET_ONE") (net 2 "NET_TWO") ${footprint(resistor,10)} ${footprint(connector,20)})`};
 const v=await revision('',[],{realRender:true,projectReply:()=>({ok:true,result:[schematic,board]})}),design=require('../schematic-renderer.js').build(require('../design-diff.js').parse(schematic.content),schematic.path),nets=require('../net-model.js').build([schematic],new Map([[schematic.path,design]])).nets,net=nets.find(n=>n.members.some(m=>m.reference==='R1'&&m.pin==='2'));
 const selection={kind:'net',net,group:net,primitives:net.primitives,canonical:{kind:'net',path:schematic.path,netName:net.name}},row={entry:{path:schematic.path,objects:model.objects},group:net};
 const layout=await v.calls.workspaceOptions.resolveProbeViews(row,selection,'layout');assert.equal(layout.group.name,'NET_TWO');
 const three=await v.calls.workspaceOptions.resolveProbeViews(row,selection,'3d');assert.equal(three.group.name,'NET_TWO');
 const occurrences=await v.calls.workspaceOptions.getSchematicProbeRows(layout,layout.selection);assert.equal(occurrences.occurrences.length,1);
 const back=await v.calls.workspaceOptions.resolveProbeViews(layout,layout.selection,'schematic');assert.ok(back.group.members.some(m=>m.reference==='R1'&&m.pin==='2'));assert.ok(!back.group.members.some(m=>m.reference==='R1'&&m.pin==='1'));
 const again=await v.calls.workspaceOptions.resolveProbeViews(back,back.selection,'schematic');assert.equal(again.group.id,back.group.id);v.hide();
});

function miniatureEntries(count=5){return Array.from({length:count},(_,index)=>{const path=index?'sheets/child-'+index+'.kicad_sch':'root.kicad_sch';return {sheet:{path,label:index<3?'Communication_controller_channel_shared_prefix_'+(index?'B':'A'):index<5?'Power conversion stage':'Temperature sensing 温度計測'},placements:[{id:'instance-'+index,path,parentId:index?'instance-0':null}]};});}

test('minimap gives popup net and part colors equal shares and updates retained blocks',async()=>{
 const miniEntries=miniatureEntries(1);
 let selection={netIds:['a','b'],netNames:['VBUS','D+'],partNames:['R17']};
 const v=await revision('',[],{android:true,miniEntries,overviewSelection:()=>selection});
 const svg=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature').children[1].children[0];
 const node=svg.children.find(child=>child.attributes.role==='button');
 const defs=svg.children.find(child=>child.children.some(c=>c.attributes.id==='sheetTreeArrow'));
 const gradient=defs.children.find(child=>child.attributes.id?.startsWith('sheetHighlight'));
 assert.equal(node.style['--mini-net-fill'],'url(#'+gradient.attributes.id+')');
 assert.deepEqual(gradient.children.map(stop=>Number(stop.attributes.offset)),[0,1/3,1/3,2/3,2/3,1]);
 const palette=v.context.KiCadSheetHierarchyLinks.netColor;
 const dark=gradient.children[0].attributes['stop-color']===palette('VBUS',true);
 assert.deepEqual(gradient.children.map(s=>s.attributes['stop-color']),['VBUS','D+','R17'].flatMap(name=>[palette(name,dark),palette(name,dark)]));
 selection={partNames:['C1']};v.context.KiCadSheetOverview.refreshTree();
 assert.equal(node.style['--mini-net-fill'],palette('C1',dark));
 selection={};v.context.KiCadSheetOverview.refreshTree();
 assert.equal(node.style['--mini-net-fill'],undefined);v.hide();
});

test('small sheet trees fit every card with bounded distinct two-line labels and curved separated branches',async()=>{
 const miniEntries=miniatureEntries(),v=await revision('',miniEntries.slice(1).map(entry=>({path:entry.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries}),mini=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),svg=mini.children[1].children[0],nodes=svg.children.filter(node=>node.attributes.role==='button'),[x,y,w,h]=svg.attributes.viewBox.split(' ').map(Number),defs=svg.children.find(node=>node.children.some(child=>child.attributes.id==='sheetTreeArrow'));
 assert.equal(nodes.length,5);assert.equal(mini.children[2].children[3].textContent,'100%');const labels=[];
 for(const [index,node]of nodes.entries()){
  const [rect,label,tooltip]=node.children,lines=label.children;assert.ok(lines.length>=1&&lines.length<=2);labels.push(lines.map(span=>span.textContent).join('\n'));assert.ok(tooltip.textContent.includes(miniEntries[index].sheet.path));assert.ok(tooltip.textContent.includes(miniEntries[index].sheet.label));
  const clipId=/url\(#([^)]*)\)/.exec(label.attributes['clip-path'])[1],clip=defs.children.find(child=>child.attributes.id===clipId).children[0];assert.ok(Number(clip.attributes.x)>Number(rect.attributes.x));assert.ok(Number(clip.attributes.width)<Number(rect.attributes.width));assert.ok(Number(clip.attributes.height)<Number(rect.attributes.height));
  assert.ok(Number(rect.attributes.x)>=x&&Number(rect.attributes.y)>=y);assert.ok(Number(rect.attributes.x)+Number(rect.attributes.width)<=x+w+.001);assert.ok(Number(rect.attributes.y)+Number(rect.attributes.height)<=y+h+.001);
 }
 assert.equal(new Set(labels).size,5,'abbreviated duplicate labels stay distinguishable');assert.ok(labels.some(label=>label.includes('\n')));assert.ok(labels.some(label=>label.includes('…')));
 const branches=svg.children.filter(node=>node.attributes.class==='sheet-tree-miniature-link');assert.equal(branches.length,4);assert.ok(branches.every(branch=>branch.attributes.d.includes('Q ')));assert.equal(svg.children.filter(node=>node.attributes.class==='sheet-tree-miniature-link-casing').length,4);
 const childRects=nodes.slice(1).map(node=>node.children[0].attributes).sort((a,b)=>Number(a.x)-Number(b.x));for(let i=1;i<childRects.length;i++)assert.ok(Number(childRects[i].y)!==Number(childRects[i-1].y)||Math.abs(Number(childRects[i].x)-Number(childRects[i-1].x))>=Number(childRects[i-1].width)+20);
 v.hide();
});

test('large compact minimaps fit every sheet and support zoom, pan and Fit',async()=>{
 const miniEntries=miniatureEntries(30),v=await revision('',miniEntries.slice(1).map(entry=>({path:entry.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries});
 const mini=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),body=mini.children[1],tools=mini.children[2],box=()=>body.children[0].attributes.viewBox.split(' ').map(Number);
 const initial=box(),[x,y,w,h]=initial,nodes=body.children[0].children.filter(node=>node.attributes.role==='button');
 assert.equal(nodes.length,30);
 for(const node of nodes){
  const r=node.children[0].attributes;
  assert.ok(Number(r.x)>=x&&Number(r.y)>=y&&Number(r.x)+Number(r.width)<=x+w&&Number(r.y)+Number(r.height)<=y+h);
 }
 const svg=body.children[0];
 svg.getBoundingClientRect=()=>({left:0,top:0,width:250,height:156});
 const fire=(type,extra)=>{for(const listener of svg.listeners.get(type)||[])listener({preventDefault(){},stopPropagation(){},...extra});};
 assert.equal(tools.hidden,false);
 for(const id of ['zoomSheetTreeOut','zoomSheetTreeIn','fitSheetTree'])assert.equal(tools.children.find(button=>button.id===id).hidden,false);
 fire('pointerdown',{button:1,pointerId:2,clientX:125,clientY:78});
 fire('pointermove',{pointerId:2,clientX:105,clientY:78});
 fire('pointerup',{pointerId:2});
 assert.ok(box()[0]>initial[0],'middle drag pans the compact map');
 fire('keydown',{key:'Home'});assert.deepEqual(box(),initial);
 fire('wheel',{deltaY:-100,clientX:125,clientY:78});assert.ok(box()[2]<initial[2]);
 const zoomedCompact=box();
 fire('pointerdown',{button:0,pointerId:1,clientX:125,clientY:78});
 fire('pointermove',{pointerId:1,clientX:145,clientY:78});
 fire('pointerup',{pointerId:1});assert.ok(box()[0]<zoomedCompact[0]);
 v.context.KiCadSheetOverview.refreshTree();assert.notDeepEqual(box(),initial);
 fire('keydown',{key:'Home'});assert.deepEqual(box(),initial);
 const maximize=mini.children[0].children.find(node=>node.id==='maximizeSheetTree');maximize.click();assert.deepEqual(box(),initial);
 tools.children[1].click();const zoomed=box();assert.ok(zoomed[2]<initial[2]);assert.ok(Math.abs(zoomed[2]/zoomed[3]-initial[2]/initial[3])<1e-10);
 maximize.click();assert.deepEqual(box(),initial);v.hide();
});

test('any miniature sheet selection restores compact size before navigation and fits the full map',async()=>{
 const miniEntries=miniatureEntries(2);let v;const observed=[];
 v=await revision('',[{path:miniEntries[1].sheet.path,content:'(kicad_sch)'}],{android:true,miniEntries,onFollowSheet:path=>observed.push([path,v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature').classList.contains('maximized')])});
 const mini=v.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature'),header=mini.children[0],svg=()=>mini.children[1].children[0],nodes=()=>svg().children.filter(node=>node.attributes.role==='button'),maximize=header.children.find(node=>node.id==='maximizeSheetTree');const camera=svg().attributes.viewBox;
 for(const [index]of miniEntries.entries()){maximize.click();const node=nodes()[index];mini.children[2].children[1].click();assert.notEqual(svg().attributes.viewBox,camera);assert.equal(mini.classList.contains('maximized'),true);if(index===0)node.click();else for(const listener of node.listeners.get('keydown'))listener({key:'Enter',preventDefault(){},stopPropagation(){}});assert.equal(mini.classList.contains('maximized'),false);assert.equal(maximize.attributes['aria-pressed'],'false');assert.equal(svg().attributes.viewBox,camera);}
 assert.deepEqual(observed,miniEntries.map(entry=>[entry.sheet.path,false]));assert.ok(header.children.slice(1).every(button=>button.className==='icon-only'));assert.equal(mini.children[2].children[0].className,'icon-only');assert.equal(mini.children[2].children[1].className,'icon-only');
 await v.context.KiCadSheetOverview.open();maximize.click();const before={...v.camera.bbox};nodes()[1].click();assert.equal(mini.classList.contains('maximized'),false);assert.equal(mini.style.top,'','restoring clears the maximized top inset');assert.equal(v.context.KiCadSheetOverview.isOpen(),true);assert.notDeepEqual(v.camera.bbox,before);assert.equal(svg().attributes.viewBox,camera);v.hide();
});

test('Layout and 3D start with the minimap hidden and can open it from the left ribbon',async()=>{
 for(const query of ['', '&initialView=3d']){
  const view=await revision(query,[],{pcb:true,leftRibbon:true});
  assert.equal(view.get('mode3d').getAttribute('aria-pressed')==='true',Boolean(query));
  const map=view.get('drawingHost').children.find(node=>node.id==='blockMinimap');
  const button=view.get('leftDrawingRibbon').children.find(node=>node.id==='reopenLeftMinimap');
  assert.equal(map.hidden,true);
  assert.equal(button.getAttribute('aria-expanded'),'false');
  button.click();
  assert.equal(map.hidden,false);
  assert.equal(button.getAttribute('aria-expanded'),'true');
  button.click();
  assert.equal(map.hidden,true);
  view.hide();
 }
});

test('the left ribbon toggles the compact map even when the Sheets panel is closed',async()=>{
 const v=await revision('',[],{android:true,leftRibbon:true});
 const ribbon=v.get('leftDrawingRibbon'),button=ribbon.children.at(-1);
 const map=v.get('drawingHost').children.find(node=>node.id==='blockMinimap');
 assert.ok(map);
 assert.equal(button.getAttribute('data-icon'),'sheet-map');
 assert.equal(button.getAttribute('aria-controls'),map.id);
 assert.equal(button.getAttribute('aria-expanded'),'true');
 const svg=map.children[1].children[0],tools=map.children[2],fit=svg.attributes.viewBox;
 tools.children[1].click();assert.notEqual(svg.attributes.viewBox,fit);
 tools.children[2].click();assert.equal(svg.attributes.viewBox,fit);
 button.click();
 assert.equal(map.hidden,true);
 assert.equal(button.getAttribute('aria-label'),'Open minimap');
 v.get('designNavigator').hidden=true;
 button.click();
 assert.equal(map.hidden,false);
 assert.equal(button.getAttribute('aria-expanded'),'true');
 assert.equal(map.classList.contains('maximized'),false);
 assert.ok(v.get('drawingHost').contains(map),'the minimap floats when the Sheets panel is closed');
 const dock=map.children[0].children.find(node=>node.id==='floatSheetTree');
 assert.equal(dock.hidden,false);
 v.get('openSheetsPanel').onclick=()=>{v.get('designNavigator').hidden=false;};
 dock.click();
 assert.ok(v.get('leftMinimapDock').contains(map));
 assert.equal(dock.getAttribute('aria-label'),'Float sheet tree');
 v.hide();
});

test('maximized sheet tree restores its size, survives minimize/reopen and retains the drawing camera',async()=>{
 const v=await revision('',[{path:'sub/power.kicad_sch',content:'(kicad_sch)'}],{android:true});
 const tree=v.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature'),[heading,body]=tree.children;
 const control=label=>heading.children.find(n=>n.attributes['aria-label']===label),svg=body.children[0],before={...v.camera.bbox},draws=v.calls.draw;
 control('Maximize sheet tree').click();assert.equal(tree.classList.contains('maximized'),true);assert.equal(body.hidden,false);assert.equal(control('Restore sheet tree size').attributes['aria-pressed'],'true');assert.equal(body.children[0].attributes.viewBox,svg.attributes.viewBox);assert.deepEqual(v.camera.bbox,before);assert.equal(v.calls.draw,draws);
 control('Minimize sheet tree').click();assert.equal(body.hidden,true);assert.equal(tree.classList.contains('maximized'),false);control('Maximize sheet tree').click();assert.equal(body.hidden,false);assert.equal(tree.classList.contains('maximized'),true);
 control('Restore sheet tree size').click();assert.equal(tree.classList.contains('maximized'),false);assert.equal(control('Maximize sheet tree').attributes['aria-pressed'],'false');
 control('Maximize sheet tree').click();control('Close sheet tree').click();assert.equal(tree.hidden,true);v.get('viewerSettings').children.find(n=>n.id==='showSheetTree').click();assert.equal(tree.hidden,false);assert.equal(tree.classList.contains('maximized'),true);
 const second=await revision();assert.equal(second.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature').classList.contains('maximized'),false);v.hide();second.hide();
});


test('theme button toggles both surfaces while drawing shortcut remains independent',async()=>{
 const v=await revision();v.get('themeButton').click();assert.equal(v.canvas.dark,true);assert.equal(v.context.document.body.dataset.uiTheme,'dark');assert.equal(v.context.document.body.dataset.drawingTheme,'dark');
 v.get('themeButton').click();assert.equal(v.canvas.dark,false);assert.equal(v.context.document.body.dataset.uiTheme,'light');
 const themeCount=v.reports.filter(r=>r.data.type==='kicad-review:theme').length;
 v.message({type:'kicad-review:command',command:'set-theme',uiTheme:'dark',drawingTheme:'light'});assert.equal(v.canvas.dark,false);assert.equal(v.context.document.body.dataset.uiTheme,'dark');
 assert.equal(v.reports.filter(r=>r.data.type==='kicad-review:theme').length,themeCount,'parent assignment is not a user intent');v.hide();
});


test('opposite startup themes settle without parent echoes or detached-link feedback',async()=>{
 const panes=await Promise.all([revision('&viewSession='+('s'.repeat(32)),[],{windowLink:true}),revision('&viewSession='+('s'.repeat(32)),[],{pcb:true,windowLink:true})]);
 assert.deepEqual(panes.map(v=>v.canvas.dark),[false,true]);
 for(const v of panes){
  assert.equal(v.reports.filter(r=>r.data.type==='kicad-review:theme').length,0,'initial state travels only in readiness reports');
  v.message({type:'kicad-review:command',command:'set-theme',theme:'dark'});
  const draws=v.calls.draw;
  for(let i=0;i<20;i++)v.message({type:'kicad-review:command',command:'set-theme',theme:'dark'});
  assert.equal(v.canvas.dark,true);assert.equal(v.calls.draw,draws,'identical assignments do not redraw');
  assert.equal(v.reports.filter(r=>r.data.type==='kicad-review:theme').length,0);
  assert.equal(v.calls.linkThemes,undefined,'ordinary assignments do not broadcast into other windows');
  v.calls.linkOptions.onTheme('dark');assert.equal(v.calls.draw,draws,'matching detached state is also idempotent');
 }
 const primary=panes[0];primary.message({type:'kicad-review:command',command:'set-theme',theme:'light',syncDetached:true});
 assert.deepEqual(primary.calls.linkThemes,['light']);assert.equal(primary.reports.filter(r=>r.data.type==='kicad-review:theme').length,0);
 primary.get('themeButton').click();assert.equal(primary.reports.filter(r=>r.data.type==='kicad-review:theme').length,1,'a new local choice still reports');
 for(const v of panes)v.hide();
});


test('BoM schematic companions retain the drawing without mounting an overlapping sheet-tree workspace',async()=>{
 const v=await revision('&workspace=1&bomCompanion=1',[{path:'child.kicad_sch',content:'(kicad_sch)'}]);
 assert.equal(v.canvas.document.filename,'root.kicad_sch');assert.equal(v.context.KiCadSheetOverview,undefined);
 assert.equal(v.get('drawingHost').children.some(n=>n.className==='sheet-tree-miniature'||n.id==='sheetOverview'),false);
 const fitted=v.calls.board;v.get('fitDrawing').click();assert.equal(v.calls.board,fitted+1);
 v.calls.workspaceOptions.openSheet('child.kicad_sch');assert.equal(v.canvas.document.filename,'child.kicad_sch');v.hide();
 const full=await revision();assert.ok(full.context.KiCadSheetOverview);full.hide();
});


test('miniature collates repeated sheets, expands inline with an expand/hide arrow, and navigates occurrences in place',async()=>{
 const miniEntries=miniatureEntries(3),shared=miniEntries[2];shared.sheet.label='SW8';shared.placements=[{id:'switch-main/sw8',nativePath:'/root/main/sw8',path:shared.sheet.path,parentId:'instance-0',label:'Switch Main / SW8'},{id:'switch-redundant/sw8',nativePath:'/root/redundant/sw8',path:shared.sheet.path,parentId:'instance-1',label:'Switch Redundant / SW8'}];shared.instanceCount=2;
 const v=await revision('',miniEntries.slice(1).map(e=>({path:e.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries}),mini=v.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature'),body=mini.children[1];
 let svg=body.children[0],nodes=svg.children.filter(n=>n.attributes.role==='button'),group=nodes.find(n=>n.attributes['data-instance-count']==='2');
 assert.ok(group);assert.match(group.children[1].children.map(n=>n.textContent).join(' '),/SW8 ×2/);assert.match(group.attributes['aria-label'],/2 occurrences/);
 const arrowCollapsed=svg.children.find(n=>n.attributes['data-toggle-instances']===shared.sheet.path);
 assert.ok(arrowCollapsed,'multi-instance block exposes inline expand/hide arrow');assert.equal(arrowCollapsed.attributes['aria-expanded'],'false');
 mini.children[0].children.find(n=>n.id==='maximizeSheetTree').click();
 arrowCollapsed.click();
 svg=body.children[0];
 assert.ok(svg.attributes.viewBox,'expanding keeps the SVG minimap rather than replacing it with a separate picker');
 assert.equal(mini.classList.contains('maximized'),true);assert.equal(v.calls.followedSheet,undefined);
 const expandedGroup=svg.children.find(n=>n.attributes.role==='button'&&n.attributes['data-instance-count']==='2');
 assert.ok(Number(expandedGroup.children[0].attributes.height)>64,'card grows inline to hold listed sheets');
 const arrowExpanded=svg.children.find(n=>n.attributes['data-toggle-instances']===shared.sheet.path);
 assert.equal(arrowExpanded.attributes['aria-expanded'],'true');
 const items=svg.children.filter(n=>n.attributes['data-instance-id']);
 assert.deepEqual(items.map(n=>n.attributes['aria-label']),['Switch Main / SW8','Switch Redundant / SW8']);
 items[1].click();
 assert.equal(v.calls.followedSheet,shared.sheet.path);assert.equal(v.calls.followedInstance,'/root/redundant/sw8');assert.equal(mini.classList.contains('maximized'),false);assert.ok(body.children[0].attributes.viewBox);
 // Clicking the arrow again collapses the listed sheets back to compact 64px height
 body.children[0].children.find(n=>n.attributes['data-toggle-instances']===shared.sheet.path).click();
 const collapsedAgain=body.children[0].children.find(n=>n.attributes.role==='button'&&n.attributes['data-instance-count']==='2');
 assert.equal(Number(collapsedAgain.children[0].attributes.height),64);
 v.hide();
});

test('large multi-level block diagrams fold levels and branches while keeping every deeper level visible',async()=>{
 const deepEntries=[
  {sheet:{path:'root.kicad_sch',label:'System Root'},placements:[{id:'i-root',path:'root.kicad_sch',parentId:null}]},
  {sheet:{path:'pwr.kicad_sch',label:'Power Sub'},placements:[{id:'i-pwr',path:'pwr.kicad_sch',parentId:'i-root'}]},
  {sheet:{path:'afe.kicad_sch',label:'Analog FE'},placements:[{id:'i-afe',path:'afe.kicad_sch',parentId:'i-root'}]},
  {sheet:{path:'dsp.kicad_sch',label:'Digital DSP'},placements:[{id:'i-dsp',path:'dsp.kicad_sch',parentId:'i-root'}]},
  {sheet:{path:'buck.kicad_sch',label:'Buck Stage'},placements:[{id:'i-buck',path:'buck.kicad_sch',parentId:'i-pwr'}]},
  {sheet:{path:'adc.kicad_sch',label:'ADC Core'},placements:[{id:'i-adc',path:'adc.kicad_sch',parentId:'i-afe'}]},
  {sheet:{path:'cal.kicad_sch',label:'Cal Trim'},placements:[{id:'i-cal',path:'cal.kicad_sch',parentId:'i-adc'}]}
 ];
 const v=await revision('',deepEntries.slice(1).map(e=>({path:e.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries:deepEntries});
 const mini=v.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature'),body=mini.children[1],foldBar=mini.children[2].children[4];
 assert.equal(foldBar.hidden,false);
 const maximize=mini.children[0].children.find(node=>node.id==='maximizeSheetTree');
 const foldBtn=foldBar.children.find(n=>n.id==='foldSheetTree');assert.equal(foldBtn.textContent,'Fold');
 foldBtn.click();
 let svg=body.children[0];
 const foldedStubs=svg.children.filter(n=>n.attributes['data-folded-level']);
 assert.ok(foldedStubs.some(stub=>stub.children.some(child=>child.getAttribute('class')==='sheet-tree-fold-preview'&&child.textContent.includes('Cal Trim'))));
 assert.ok(foldedStubs.every(stub=>stub.getAttribute('role')==='button'));
 assert.deepEqual([...new Set(foldedStubs.map(n=>n.attributes['data-folded-level']))].sort(),['2','3','4'],'folding keeps L2 sibling summary as well as L3 and L4 level stubs visible');
 // Maximize and restore without changing the folded hierarchy.
 maximize.click();
 assert.equal(foldBar.hidden,false);
 maximize.click();
 assert.equal(foldBar.hidden,false);
 const compactStubs=body.children[0].children.filter(n=>n.attributes['data-folded-level']);
 assert.deepEqual([...new Set(compactStubs.map(n=>n.attributes['data-folded-level']))].sort(),['2','3','4']);
 compactStubs.find(n=>n.attributes['data-folded-level']==='3').click();
 svg=body.children[0];
 assert.ok(svg.children.some(n=>n.attributes.role==='button'&&n.attributes['aria-description']==='adc.kicad_sch'));
 assert.ok(svg.children.some(n=>n.attributes['data-folded-level']==='4'));
 // Clicking Unfold restores all 7 sheets across all 4 levels
 foldBar.children.find(n=>n.id==='foldSheetTree').click();
 svg=body.children[0];
 assert.equal(svg.children.filter(n=>n.attributes.role==='button').length,7);
 const level3=foldBar.children.find(n=>n.attributes['data-level']==='3');
 assert.equal(level3.attributes['aria-pressed'],'true');
 level3.click();
 assert.ok(body.children[0].children.some(n=>n.attributes['data-folded-level']==='3'));
 foldBar.children.find(n=>n.id==='foldSheetTree').click();
 assert.equal(body.children[0].children.filter(n=>n.attributes.role==='button').length,7);
 v.hide();
});


test('minimap branch arrows retain their branch colour and expose parent identity',async()=>{
 const miniEntries=miniatureEntries(4),v=await revision('',miniEntries.slice(1).map(e=>({path:e.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries}),mini=v.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature'),svg=mini.children[1].children[0],links=svg.children.filter(n=>n.className==='sheet-tree-miniature-link'||n.attributes.class==='sheet-tree-miniature-link');
 assert.equal(links.length,3);for(const link of links){assert.equal(link.attributes['data-parent-path'],'root.kicad_sch');assert.match(link.style.stroke,/^#[0-9a-f]{6}$/i);const id=link.attributes['marker-end'].slice(5,-1),marker=svg.children[0].children.find(n=>n.attributes.id===id);assert.equal(marker.children[0].attributes.fill,link.style.stroke);assert.equal(marker.attributes.markerUnits,'userSpaceOnUse');assert.equal(marker.attributes.markerWidth,'7');}v.hide();
});


test('miniature preserves canvas hierarchy order with compact cards and faint unselected canvas guides',async()=>{
 const miniEntries=miniatureEntries(4),v=await revision('',miniEntries.slice(1).map(e=>({path:e.sheet.path,content:'(kicad_sch)'})),{android:true,miniEntries}),mini=v.get('drawingHost').children.find(n=>n.className==='sheet-tree-miniature'),svg=mini.children[1].children[0],rects=svg.children.filter(n=>n.attributes.role==='button').map(n=>n.children[0].attributes),styles=[];
 v.canvas.ctx={};v.context.KiCadSheetHierarchyLinks={...v.context.KiCadSheetHierarchyLinks,drawGuides:(_view,graph,_dark,hasNetLinks)=>styles.push({graph,hasNetLinks})};await v.context.KiCadSheetOverview.open();
 assert.equal(v.canvas.design.overviewPages.length,rects.length);const canvasOrder=[...v.canvas.design.overviewPages].sort((a,b)=>a.y-b.y||a.x-b.x).map(page=>page.path),miniOrder=miniEntries.map((entry,index)=>({path:entry.sheet.path,x:Number(rects[index].x),y:Number(rects[index].y)})).sort((a,b)=>a.y-b.y||a.x-b.x).map(page=>page.path);assert.deepEqual(canvasOrder,miniOrder,'saved ancestry and sibling order are shared, paper dimensions are not');assert.ok(rects.every(rect=>Number(rect.width)===192&&Number(rect.height)===64));
 assert.ok(styles.some(({graph,hasNetLinks})=>graph.links.length&&hasNetLinks===false));v.hide();
});

test('3D and Layout transitions fit the selection with the destination viewport active',async()=>{
 const v=await revision('',[],{pcb:true,captureFits:true});
 v.message({type:'kicad-review:command',command:'workspace-view',mode:'3d'});
 await tick();
 assert.equal(v.get('threePane').hidden,false);
 assert.deepEqual(v.calls.fitModes,['3d']);
 const selection={kind:'part',reference:'R1',uuid:'symbol',path:'root.kicad_sch'};
 v.message({type:'kicad-review:command',command:'workspace-view',mode:'layout',selection});
 await tick();
 assert.equal(v.get('threePane').hidden,true);
 assert.equal(v.calls.related,selection);
 assert.equal(v.calls.relatedLayoutVisible,true);
 v.hide();
});

test('M toggles the compact minimap and a quick second M toggles maximized mode',async()=>{
 const view=await revision('',[],{miniEntries:miniatureEntries(2)});
 const mini=view.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature');
 const [header,body]=mini.children;
 const close=header.children.find(node=>node.getAttribute('aria-label')==='Close sheet tree');
 const current=body.children[0].children.find(node=>node.getAttribute('aria-current')==='page');
 assert.ok(current);
 close.click();assert.equal(mini.hidden,true);
 const settle=()=>new Promise(resolve=>setTimeout(resolve,330));
 assert.equal(view.key('m',[{tagName:'INPUT'}]),false);
 assert.equal(view.key('m',[],{shiftKey:true}),false);
 assert.equal(view.key('m',[],{repeat:true}),false);
 await settle();assert.equal(mini.hidden,true);
 assert.equal(view.key('m'),true);await settle();
 assert.equal(mini.hidden,false);assert.equal(mini.classList.contains('maximized'),false);
 view.key('m');view.key('m');
 assert.equal(mini.classList.contains('maximized'),true);
 view.key('m');view.key('m');
 assert.equal(mini.classList.contains('maximized'),false);assert.equal(mini.hidden,false);
 view.key('m');await settle();assert.equal(mini.hidden,true);
 view.key('m');view.key('m');
 assert.equal(mini.hidden,false);assert.equal(mini.classList.contains('maximized'),true);
 view.key('m');view.hide();await settle();
 assert.equal(mini.classList.contains('maximized'),true);
});

test('UI scale control updates preference, reports theme state, and ignores redundant parent echoes',async()=>{
 const v=await revision();
 assert.equal(v.get('uiScale').value,'1');
 v.get('uiScale').value='1.25';
 v.get('uiScale').onchange();
 const last=v.reports.findLast(r=>r.data.type==='kicad-review:theme');
 assert.equal(last.data.uiScale,'1.25');
 const count=v.reports.filter(r=>r.data.type==='kicad-review:theme').length;
 v.message({type:'kicad-review:command',command:'set-theme',uiTheme:'light',drawingTheme:'light',uiScale:'0.9'});
 assert.equal(v.get('uiScale').value,'0.9');
 assert.equal(v.reports.filter(r=>r.data.type==='kicad-review:theme').length,count);
 v.hide();
});

test('Layout and 3D block activation uses recursive selection and shares minimap state with Schematic',async()=>{
 const entries=miniatureEntries(3),[root,child]=entries;
 const path=child.sheet.path,occurrences=[
  {id:'a',nativePath:'/root/a',parentId:root.placements[0].id,path,label:'A'},
  {id:'b',nativePath:'/root/b',parentId:root.placements[0].id,path,label:'B'}
 ];
 child.placements=occurrences;
 child.instanceCount=occurrences.length;
 const values=new Map(),sessionStorage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)};
 const query='&viewSession='+('a'.repeat(32)),options={miniEntries:entries,sessionStorage};
 const board=await revision(query,[],{...options,pcb:true,blockActions:true});
 const schematic=await revision(query,[],options);
 const tree=view=>view.get('drawingHost').children.find(node=>node.className==='sheet-tree-miniature');
 const controls=view=>tree(view).children[1].children[0].children;
 const card=(view,path)=>controls(view).find(node=>node.attributes['aria-description']===path);
 const occurrencesToggle=view=>controls(view).find(node=>node.attributes['data-toggle-instances']===path);
 const occurrence=view=>controls(view).find(node=>node.attributes['data-instance-id']==='b');
 card(board,path).click();
 assert.equal(board.calls.blocks[0].mode,'layout');
 assert.equal(board.calls.blocks[0].sheet,path);
 assert.equal(board.calls.blocks[0].selection.recursive,true);
 assert.equal(board.calls.blocks[0].selection.occurrence,null);
 assert.equal(occurrencesToggle(board).getAttribute('aria-expanded'),'false');
 const boardTools=tree(board).children[2],boardBox=()=>tree(board).children[1].children[0].attributes.viewBox;
 const layoutFit=boardBox();boardTools.children[1].click();assert.notEqual(boardBox(),layoutFit);
 boardTools.children[2].click();assert.equal(boardBox(),layoutFit);
 occurrencesToggle(board).click();
 await board.get('mode3d').click();
 const threeDFit=boardBox();boardTools.children[1].click();assert.notEqual(boardBox(),threeDFit);
 boardTools.children[2].click();assert.equal(boardBox(),threeDFit);
 occurrence(board).click();
 assert.equal(board.calls.blocks[1].mode,'3d');
 assert.equal(board.calls.blocks[1].selection.occurrence.id,'b');
 assert.equal(board.calls.blocks[1].selection.recursive,true);
 assert.equal(board.canvas.document.filename,'board.kicad_pcb');
 assert.equal(board.calls.followedSheet,undefined);
 const [key,newValue]=[...values][0];
 schematic.storage({key,newValue,storageArea:sessionStorage});
 assert.equal(card(schematic,path).getAttribute('aria-current'),'page');
 assert.equal(occurrencesToggle(schematic).getAttribute('aria-expanded'),'true');
 assert.equal(schematic.canvas.document.filename,'root.kicad_sch');
 occurrence(schematic).click();
 assert.equal(schematic.calls.followedSheet,path);
 assert.equal(schematic.calls.followedInstance,'/root/b');
 const bulk=boardTools.children.find(node=>node.className==='sheet-tree-bulk-bar');
 assert.equal(bulk.hidden,false);
 for(const [button,target] of bulk.children.map((button,index)=>[button,index?'nets':'parts'])){
  assert.equal(button.disabled,false);
  button.click();
  assert.equal(board.calls.blocks.at(-1).mode,'3d');
  assert.equal(board.calls.blocks.at(-1).selection.target,target);
 }
 const reopened=await revision(query,[],{...options,pcb:true,blockActions:true});
 assert.equal(card(reopened,path).getAttribute('aria-current'),'page');
 assert.equal(occurrencesToggle(reopened).getAttribute('aria-expanded'),'true');
 board.hide();schematic.hide();reopened.hide();
});
