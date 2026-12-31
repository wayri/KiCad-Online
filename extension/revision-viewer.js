"use strict";
 const runtimeSend=message=>globalThis.KiCadChunkedReplies?globalThis.KiCadChunkedReplies.send(chrome.runtime,message):chrome.runtime.sendMessage(message);

/* Native extension entry point: no external 2D visualization engine. */

(() => {

  const params=new URLSearchParams(location.search),repository=params.get('repository'),requestedFile=params.get('file');let rootFile=requestedFile,ref=params.get('ref');

  const provider=params.get('provider')||'github',providerContext=provider==='gitlab'?{provider,host:params.get('host')||'https://gitlab.com'}:{};const send=message=>runtimeSend({...message,...providerContext}).then(reply=>{if(reply?.accessIssue)globalThis.KiCadStartupHealth?.showAccessIssue(reply.accessIssue);return reply;});
  if(params.get('workspace')==='1')document.body.dataset.workspace='true';
  const bomCompanion=params.get('bomCompanion')==='1';
  if(params.get('reviewPanes')==='hidden')document.body.setAttribute('data-review-panes-hidden','true');
  if(bomCompanion){document.body.dataset.bomCompanion='true';const style=document.createElement('link');style.rel='stylesheet';style.href=chrome.runtime.getURL('bom-browser.css');document.head.append(style);}
  const status=document.getElementById('status'),pcb=/\.(?:kicad_pcb|pcbdoc)$/i.test(rootFile||'');

  const loadController=typeof AbortController==='function'?new AbortController():null;
  const loadId=globalThis.crypto?.randomUUID?.()||('load-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  const remoteLoad=!globalThis.KiCadLocalRuntime&&(!globalThis.KiCadVSCodeContext||globalThis.KiCadAndroidRuntime);
  let loadFinished=false;
  const stopLoading=(message='Loading stopped.')=>{if(loadFinished||loadController?.signal.aborted)return;loadController?.abort(Object.assign(new Error(message),{name:'AbortError'}));};
  const loading=globalThis.KiCadLoading?.indicator(document.body,{fullscreen:true,onStop:()=>stopLoading()});
  let sourceFormat=KiCadBrowserData.projectFormat([rootFile],params.get('projectFormat')==='mixed'?'mixed':null);
  function setAltiumIdentity(moreFiles,hint=sourceFormat){
    sourceFormat=KiCadBrowserData.projectFormat(moreFiles,hint);
    const title=KiCadBrowserData.projectLoadingTitle(sourceFormat);
    loading?.setTitle?.(title);
    if(status&&!workspace)status.textContent=title;
    const toolbar=document.getElementById('frameControls');
    if(!toolbar)return;
    let badge=document.getElementById('altiumExperimentalBadge');
    if(!badge&&(sourceFormat==='altium'||sourceFormat==='mixed')){
      badge=document.createElement('span');badge.id='altiumExperimentalBadge';badge.className='altium-experimental-badge';
      (toolbar.querySelector?.('.drawing-title')||toolbar).append(badge);
      globalThis.KiCadWorkspaceChrome?.install?.(document,globalThis);
    }
    KiCadBrowserData.updateAltiumBadge(badge,sourceFormat);
  }
  function loadWait(promise){return new Promise((resolve,reject)=>{const signal=loadController?.signal,abort=()=>reject(signal?.reason||Object.assign(Error('Loading stopped.'),{name:'AbortError'}));if(signal?.aborted){abort();return;}signal?.addEventListener('abort',abort,{once:true});Promise.resolve(promise).then(value=>{signal?.removeEventListener('abort',abort);signal?.aborted?abort():resolve(value);},error=>{signal?.removeEventListener('abort',abort);reject(error);});});}
  const loadSend=message=>{const pending=send({...message,...(remoteLoad?{loadId}:{})});const signal=loadController?.signal,abort=()=>{if(remoteLoad)void send({type:'load-cancel',loadId}).catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});return loadWait(pending).finally(()=>signal?.removeEventListener('abort',abort));};
  let sheetOverview=null,windowLink=null,probeMaster=null,probeMasterHost=null,probeAssets=null;
  const viewSession=/^[a-zA-Z0-9_-]{32,128}$/.test(params.get('viewSession')||'')?params.get('viewSession'):globalThis.crypto?.randomUUID?.()||null;
  let dark=pcb,workspace=null,canvas=null,scene=null,modelAssetCache=null,disposed=false,applying=false,crossApplying=false,lastView='',lastFile='';

  const own=new URL(chrome.runtime.getURL('browser-viewer.html')),ownOrigin=`${own.protocol}//${own.host}`;
  const notifyParent=message=>parent!==globalThis&&KiCadBrowserData.postViewerMessage(parent,message,ownOrigin);

  const $=id=>document.getElementById(id);

  const label=(id,text)=>rootLabel($(id),text);

  function rootLabel(node,text){if(globalThis.KiCadUIIcons)KiCadUIIcons.label(node,text);else node.textContent=text;}

  function updateDiagnostics(){const count=[$('engineNotice'),$('reviewNotice')].filter(node=>node&&!node.hidden&&node.textContent).length;if($('diagnostics'))$('diagnostics').hidden=!count;if($('diagnosticCount'))$('diagnosticCount').textContent=count?`${count} rendering / review notes`:'Rendering notes';}

  async function start(){

    if(!KiCadBrowserData.validRepository(repository,provider)||!KiCadBrowserData.validRef(ref)||!KiCadBrowserData.validPath(rootFile))throw new Error('Invalid GitHub design location.');

    const kind=document.body.dataset.viewer;if(kind&&kind!=='auto'&&kind!==(pcb?'pcb':'schematic'))throw new Error('This file belongs in the other dedicated viewer.');

    setAltiumIdentity([rootFile]);
    loading?.show('Resolving drawing revision…');
    if(!globalThis.KiCadVSCodeContext&&!/^[a-f0-9]{40}$/i.test(ref)){const resolved=await loadSend({type:'revision-resolve',repository,ref,file:rootFile});if(!resolved?.ok||!/^[a-f0-9]{40}$/i.test(resolved.result?.sha||''))throw new Error(resolved?.error||'Git revision could not be resolved.');ref=resolved.result.sha;}
    loading?.show('Fetching drawing files and discovering sheets…');
    try{
      if(parent!==globalThis){
        const inventory=parent.KiCadWorkspaceProjectFormat?.(repository,ref);
        if(inventory)void Promise.resolve(inventory).then(format=>{
          if(!disposed&&!loadController?.signal.aborted&&format==='mixed')setAltiumIdentity([],'mixed');
        }).catch(()=>{});
      }
    }catch{/* This viewer can be embedded by a different origin. */}
    let sharedSource=null;
    try{if(parent!==globalThis)sharedSource=parent.KiCadWorkspaceDrawingSource?.(globalThis,repository,ref,rootFile);}catch{/* A site embedding this viewer has a different origin. */}
    const reply=sharedSource?null:await loadSend({type:'project',repository,ref,file:rootFile});
    if(!sharedSource&&!reply?.ok)throw new Error(reply?.error||'Could not retrieve the KiCad project.');
    const files=sharedSource?await loadWait(sharedSource):reply.result;if(!Array.isArray(files)||!files.some(file=>file.path===rootFile))throw new Error('No KiCad file at this revision.');

    setAltiumIdentity(files);
    if(!pcb){const resolvedRoot=KiCadBrowserData.rootSheetPath(files,requestedFile);if(resolvedRoot)rootFile=resolvedRoot;else if(files.length&&!files.some(file=>file.discoveryWarning))files[0].discoveryWarning='The saved schematic hierarchy has no unambiguous root. Choose a sheet in the navigator.';}
    const focusedEntry=params.has('focusX')&&params.has('focusY')&&['focusX','focusY'].every(key=>Number.isFinite(Number(params.get(key)))&&Math.abs(Number(params.get(key)))<=1e6);
    const sheetPreferenceKey=!pcb&&!bomCompanion&&!params.has('pullNumber')&&!params.has('detached')?
      JSON.stringify(['kicad-last-sheet',provider,providerContext.host||'',repository,ref,rootFile]):null;
    let savedSheet=null;
    if(sheetPreferenceKey&&!focusedEntry)try{
      const candidate=JSON.parse(globalThis.localStorage?.getItem(sheetPreferenceKey)||'null');
      if(candidate?.path===rootFile||(KiCadBrowserData.validPath(candidate?.path)&&KiCadBrowserData.rootSheetPath(files,candidate.path)===rootFile))savedSheet=candidate;
    }catch{/* Storage may be unavailable in embedded or managed contexts. */}
    const initialFile=focusedEntry?requestedFile:savedSheet?.path||rootFile;
    const importedEagle=files.some(file=>file.path===initialFile&&
      file.content?.slice(0,512).includes('(generator "kicad-online-eagle-experimental")'));
    if(importedEagle)loading?.setTitle?.('Loading an EAGLE board…');
    document.title=rootFile.split('/').at(-1).replace(/\.(?:kicad_(?:sch|pcb)|sch|brd|schdoc|pcbdoc)$/i,'')+' · '+(pcb?'Layout':'Schematic')+' — KiCad Online';

    const preferenceKey=JSON.stringify(['kicad-review-preferences',...(provider==='gitlab'?['gitlab',providerContext.host]:[]),repository,rootFile]);

    const validScale=v=>['0.9','1','1.1','1.25'].includes(String(v??''))?String(v):'1';
    let preferences={uiTheme:pcb?'dark':'light',drawingTheme:pcb?'dark':'light',rulerUnits:'mm',acceleration:'auto',uiScale:'1'};

    try{const stored=await loadWait(chrome.storage?.local?.get(preferenceKey)),value=stored?.[preferenceKey];if(value&&['dark','light'].includes(value.uiTheme)&&['dark','light'].includes(value.drawingTheme)&&['mm','mil'].includes(value.rulerUnits))preferences={...value,uiScale:validScale(value.uiScale)};try{const ws=JSON.parse(globalThis.localStorage?.getItem('kicad:workspace-theme:v1')||'null');if(ws){if(!value?.uiScale&&ws.uiScale)preferences.uiScale=validScale(ws.uiScale);if(!value&&['dark','light'].includes(ws.uiTheme)){preferences.uiTheme=ws.uiTheme;if(['dark','light'].includes(ws.drawingTheme))preferences.drawingTheme=ws.drawingTheme;}}}catch{}}catch{}

    if(loadController?.signal.aborted)throw loadController.signal.reason;
    dark=preferences.drawingTheme==='dark';document.body.dataset.uiTheme=preferences.uiTheme;document.documentElement?.style?.setProperty?.('--ui-scale',validScale(preferences.uiScale));document.body?.style?.setProperty?.('--ui-scale',validScale(preferences.uiScale));

    const host=$('drawingHost');
    const mountCanvas=()=>{
      const viewport=KiCadOwnedCanvas.mount(host,{dark,pcb,acceleration:preferences.acceleration,worksheet:preferences.worksheet!==false});
      viewport.showPinOneMarkers=preferences.showPinOneMarkers!==false;
      viewport.showTerminalNumbers=preferences.showTerminalNumbers!==false;
      viewport.showNetNames=preferences.showNetNames===true;
      return viewport;
    };
    const showBoard=pcb&&!bomCompanion&&params.get('view')!=='3d'?({design,projectFonts})=>{
      if(disposed||loadController?.signal.aborted)return;
      KiCadPCBRenderer.hydrateZonePoints?.(design);
      canvas=mountCanvas();
      status.hidden=true;
      canvas.setDocument(design,initialFile,projectFonts);
      loading?.compact();
      loading?.setTitle('Preparing review tools');
    }:undefined;

    loading?.show('Preparing saved objects and drawing geometry…');
    const prepare=()=>{
      const snapshot=KiCadDesignDiff.prepareProject(files,{forConnectivity:true,compactCopper:pcb}),model=KiCadDesignModel.buildProject(files,null,snapshot,{forConnectivity:true});
      const sheets=files.filter(file=>/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(file.path));
      const design=(pcb?KiCadPCBRenderer:KiCadSchematicRenderer).build(KiCadDesignDiff.preparedFile(snapshot,initialFile),initialFile,{packedZones:pcb,textVariables:files.find(f=>f.path===initialFile)?.textVariables,sheetNumber:sheets.findIndex(file=>file.path===initialFile)+1,sheetCount:sheets.length,sheetName:'/',...(globalThis.KiCadFileCompatibility?.textContext?.(files,initialFile,{rootFile:initialFile,parse:(content,file)=>KiCadDesignDiff.preparedFile(snapshot,file.path)})||{})});
      const nets=globalThis.KiCadNetModel?.build(files,new Map([[initialFile,design]]),snapshot);
      const rootAst=rootFile!==initialFile&&KiCadDesignDiff.preparedFile(snapshot,rootFile);
      const projectFonts=rootAst?globalThis.KiCadFileCompatibility?.embeddedFonts?.(rootAst):design.embeddedFonts;
      return {model,design,nets,projectFonts};
    };
    const prepared=globalThis.KiCadLoading?await KiCadLoading.run('drawing',{files,rootFile:initialFile,projectRootFile:rootFile,pcb},prepare,{signal:loadController?.signal,onStage:stage=>loading.show(stage),onDrawing:showBoard}):prepare();
    if(disposed)return;if(loadController?.signal.aborted)throw loadController.signal.reason;
    if(pcb&&!canvas)KiCadPCBRenderer.hydrateZonePoints?.(prepared.design);
    if(prepared.rules)Object.defineProperty(prepared.model,'_rules',{value:new Map(prepared.rules)});

    if($('refBadge')){$('refBadge').textContent=ref.length>20?ref.slice(0,17)+'…':ref;$('refBadge').title=ref;}

    const variableAsts=new Map();function parseVariableSource(content,file){const cached=variableAsts.get(file.path);if(cached?.content===content)return cached.ast;const ast=(KiCadDesignDiff.parseMetadata||KiCadDesignDiff.parse)(content,{libraries:file.legacyLibraries});if(variableAsts.size>=256)variableAsts.delete(variableAsts.keys().next().value);variableAsts.set(file.path,{content,ast});return ast;}
    const designs=new Map(prepared.design?[[initialFile,prepared.design]]:[]);globalThis.KiCadUIIcons?.decorate();$('frameControls').hidden=false;
    if(importedEagle){
      const badge=document.createElement('span');badge.className='mode-badge altium-experimental-badge';
      badge.textContent='EAGLE preview';badge.tabIndex=0;badge.title=prepared.design.page?.comments?.[0]||'Experimental EAGLE preview';
      $('frameControls').prepend(badge);
    }
    const sheetInstances=new Map(),designInstances=new Map(),sheetContexts=new Map();
    function sheetContext(path,instancePath){
      const key=JSON.stringify([path,instancePath]);if(sheetContexts.has(key))return sheetContexts.get(key);
      const context=globalThis.KiCadFileCompatibility?.textContext?.(files,path,{rootFile,instancePath,parse:parseVariableSource})||{};
      if(sheetContexts.size>=1024)sheetContexts.delete(sheetContexts.keys().next().value);sheetContexts.set(key,context);return context;
    }
    const savedInstance=typeof savedSheet?.instancePath==='string'
      ?(sheetContext(initialFile).instances||[]).find(instance=>instance.instancePath===savedSheet.instancePath)?.instancePath
      :undefined;
    const initialContext=pcb?{}:sheetContext(initialFile,savedInstance);
    if(initialContext.instancePath)sheetInstances.set(initialFile,initialContext.instancePath);
    designInstances.set(initialFile,initialContext.instancePath||'');
    const instanceControl=document.createElement('select');instanceControl.className='sheet-instance-select';instanceControl.hidden=true;
    instanceControl.setAttribute('aria-label','Sheet instance');instanceControl.title='Sheet instance for local variable values';
    if(!pcb)$('frameControls').append(instanceControl);
    function syncSheetInstance(path){
      if(pcb)return;const context=sheetContext(path),instances=context.instances||[];instanceControl.replaceChildren();instanceControl.hidden=instances.length<2;
      const add=(value,label)=>{const item=document.createElement('option');item.value=value;item.textContent=label;instanceControl.append(item);};
      if(!sheetInstances.has(path))add('','Choose sheet instance…');
      for(const item of instances)add(item.instancePath||'',item.sheetPath||item.sheetName||item.instancePath);
      instanceControl.value=sheetInstances.get(path)||'';
    }
    instanceControl.onchange=()=>{if(instanceControl.value)openSheet(currentFile(),null,{instancePath:instanceControl.value});};
    syncSheetInstance(initialFile);

    const previewCanvas=canvas;
    canvas??=mountCanvas();status.remove();

    const currentFile=()=>canvas.document?.filename||initialFile;

    const report=force=>{

      if(!workspace||applying||scene||disposed)return;

      const view=KiCadViewState.read(canvas.viewport.camera),file=currentFile();if(!view)return;

      const signature=JSON.stringify([file,view.x,view.y,view.zoom]);if(!force&&signature===lastView)return;

      const phase=lastFile===file?'change':'ready';
      if(notifyParent({type:'kicad-review:view',phase,file,view,ref,uiTheme:preferences.uiTheme,drawingTheme:preferences.drawingTheme})){
        lastView=signature;lastFile=file;
      }

    };

    const setStatusText=(id,value)=>{const node=$(id);if(node&&node.textContent!==value)node.textContent=value;};
    let syncFloatingLayers=()=>{};
    const afterFrame=()=>{syncFloatingLayers();workspace?.draw();if(!scene)setStatusText('renderMode',canvas.motionActive?'2D · WebGL':'2D');const backend=canvas.motionActive?'webgl-motion':'canvas2d';if(host.dataset.renderBackend!==backend)host.dataset.renderBackend=backend;setStatusText('accelerationStatus',canvas.motionFailed?'WebGL unavailable; using Canvas2D.':canvas.acceleration==='off'?'Canvas2D only.':'Gesture previews use a bounded drawing while moving and restore full detail when movement ends.');setStatusText('viewScale',Math.round(canvas.viewport.camera.zoom/4*100)+'%');setStatusText('drawingViewLabel',canvas.netHighlight?(canvas.highlightCount>1?`${canvas.highlightCount} highlight groups`:canvas.netHighlight.name?'Highlighted net · '+(globalThis.KiCadNetModel?.displayName?.(canvas.netHighlight)||canvas.netHighlight.displayName||canvas.netHighlight.name):'Highlighted components'):canvas.paperVisible?(pcb?'PCB worksheet':'Schematic sheet'):'Board view');report(false);};
    const drawingOverlays=[$('reviewOverlay'),$('commentPins')];
    const showOverlays=visible=>{
      for(const node of drawingOverlays)if(node&&node.style.visibility!==(visible?'':'hidden'))node.style.visibility=visible?'':'hidden';
    };
    let cachedCanvasRect=null;
    const originalDraw=canvas.draw.bind(canvas);
    canvas.draw=()=>{cachedCanvasRect=null;originalDraw();showOverlays(true);afterFrame();};
    canvas.addEventListener('kicad:viewframe',()=>{
      showOverlays(false);
      if(!scene&&workspace?.drawAnalysisFrame?.())drawingOverlays[0].style.visibility='';
      const backend=canvas.motionActive?'webgl-motion':'canvas2d';
      if(host.dataset.renderBackend!==backend)host.dataset.renderBackend=backend;
      if(!scene)setStatusText('renderMode',canvas.motionActive?'2D · WebGL':'2D');
      setStatusText('viewScale',Math.round(canvas.viewport.camera.zoom/4*100)+'%');
      report(false);
    });

    canvas.canvas.addEventListener?.('pointerenter',()=>{cachedCanvasRect=null;},{passive:true});
    addEventListener('resize',()=>{cachedCanvasRect=null;},{passive:true});
    canvas.canvas.addEventListener?.('pointermove',event=>{const rect=cachedCanvasRect||(cachedCanvasRect=canvas.canvas.getBoundingClientRect()),point=canvas.viewport.camera.screen_to_world({x:event.clientX-rect.left,y:event.clientY-rect.top});setStatusText('cursorCoords',`${point.x.toFixed(2)}, ${point.y.toFixed(2)} mm`);});

    const focus=position=>{

      if(!position||![position.x,position.y].every(Number.isFinite)||Math.abs(position.x)>1e6||Math.abs(position.y)>1e6||scene)return false;

      const c=canvas.viewport.camera,b=c.bbox;
      const dimension=(requested,current)=>Number.isFinite(requested)&&requested>0&&requested<=1e6?Math.max(12,requested*1.2):Math.max(12,Math.min(40,current));
      const w=dimension(position.w,b.w),h=dimension(position.h,b.h);
      const framed={x:position.x-w/2,y:position.y-h/2,w,h};
      if(canvas.fitBounds)canvas.fitBounds(framed);
      else{canvas.resize();c.bbox=framed;}
      canvas.draw();return true;

    };

    const layerList=$('layerList');
    // Hosts without the workspace dock still need a viewport layer picker.
    const dockedLayerBrowser=Boolean(document.body?.hasAttribute?.('data-workspace-chrome'));
    const floatingLayers=document.createElement('div'),floatingButtons=new Map(),floatingEyes=new Map();
    floatingLayers.id='floatingLayerSelector';floatingLayers.className='floating-layer-selector';
    floatingLayers.setAttribute('role','group');floatingLayers.setAttribute('aria-label','PCB layer selector');
    floatingLayers.title='Choose a layer to focus. Use its eye to show or hide it.';
    let layerWheel=0,lastLayerCycle=0;
    const stepCopper=step=>{if(scene&&!dockedLayerBrowser)return;const copper=(canvas.design?.layers||[]).filter(layer=>layer.endsWith('.Cu'));if(!copper.length)return;const index=copper.indexOf(canvas.focusedLayer),next=index<0?(step>0?0:copper.length-1):(index+step+copper.length)%copper.length;canvas.focusLayer(copper[next],$('layerFocusMode').value==='isolate'?'isolate':'dim');layers();if(!scene)canvas.draw();};
    floatingLayers.addEventListener('wheel',event=>{if(scene||event.ctrlKey||event.target.closest?.('.compact-layer-options'))return;event.preventDefault();event.stopPropagation();layerWheel+=(event.deltaY||event.deltaX||0)*(event.deltaMode===1?16:event.deltaMode===2?400:1);if(Math.abs(layerWheel)<30||Date.now()-lastLayerCycle<120)return;stepCopper(layerWheel>0?1:-1);layerWheel=0;lastLayerCycle=Date.now();},{passive:false});
    floatingLayers.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();stepCopper(['ArrowRight','ArrowDown'].includes(event.key)?1:-1);});
    floatingLayers.hidden=true;if(pcb&&!dockedLayerBrowser)host.append(floatingLayers);
    let floatingSignature='',floatingToggle=null,floatingFocusMode=null,floatingPinOne=null;
    const floatingMountingButtons=new Map();
    const compactLayerBar=!globalThis.KiCadAndroidUI;
    const placeFloatingLayers=()=>{
      if(!compactLayerBar)return;
      const rect=host.getBoundingClientRect?.();if(!rect)return;
      let left=10,right=10;
      for(const id of ['designNavigator','designInspector','commentsSidebar']){
        const panel=document.getElementById(id);if(!panel||panel.hidden||!panel.getClientRects?.().length)continue;
        const box=panel.getBoundingClientRect();if(box.bottom<=rect.top||box.top>=rect.bottom)continue;
        if(box.left<=rect.left+rect.width/2)left=Math.max(left,box.right-rect.left+8);
        else right=Math.max(right,rect.right-box.left+8);
      }
      if(rect.width-left-right<140){left=10;right=10;}
      floatingLayers.style.maxWidth=Math.max(120,rect.width-left-right)+'px';floatingLayers.style.right=right+'px';
    };
    const closeFloatingLayers=()=>{floatingLayers.classList.remove('layers-expanded');floatingToggle?.setAttribute('aria-expanded','false');floatingLayers.style.left='';floatingLayers.style.right='';};
    floatingLayers.addEventListener('focusout',event=>{if(event.relatedTarget&&!floatingLayers.contains(event.relatedTarget))closeFloatingLayers();});
    floatingLayers.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeFloatingLayers();floatingToggle?.focus?.();}});
    syncFloatingLayers=()=>{
      const savedLayers=canvas.design?.layers||[];
      const hidden=!pcb||dockedLayerBrowser||Boolean(scene)||!savedLayers.length;if(floatingLayers.hidden!==hidden)floatingLayers.hidden=hidden;if(hidden)return;
      const signature=JSON.stringify(savedLayers);
      if(signature!==floatingSignature){
        floatingSignature=signature;floatingLayers.replaceChildren();floatingButtons.clear();floatingEyes.clear();floatingMountingButtons.clear();
        const layerOptions=document.createElement('div'),layerRows=document.createElement('div'),layerPresets=document.createElement('div');
        layerRows.className='compact-layer-rows';layerPresets.className='compact-layer-presets';
        if(compactLayerBar){
          layerOptions.className='compact-layer-options';floatingToggle=document.createElement('button');floatingToggle.type='button';floatingToggle.className='compact-layer-toggle';floatingToggle.setAttribute('aria-label','Choose PCB layers');floatingToggle.setAttribute('aria-expanded','false');floatingToggle.textContent='Layers';floatingToggle.title='Layers (L) · Cycle copper with [ and ]';
          floatingToggle.onclick=()=>{const expanded=floatingToggle.getAttribute('aria-expanded')!=='true';floatingToggle.setAttribute('aria-expanded',String(expanded));floatingLayers.classList.toggle('layers-expanded',expanded);if(expanded)placeFloatingLayers();else{floatingLayers.style.left='';floatingLayers.style.right='';}};
          floatingLayers.classList.remove('layers-expanded');floatingLayers.append(floatingToggle,layerOptions);
        }
        const add=(name,title,action,color,targetNode)=>{
          const button=document.createElement('button');button.type='button';button.title=title;
          button.setAttribute('aria-label',title);button.dataset.layer=name;
          if(color){const swatch=document.createElement('span');swatch.className='layer-swatch';swatch.style.background=color;button.append(swatch);}
          const label=document.createElement('span');label.textContent=name;button.append(label);
          button.onclick=()=>{if(scene)return;action();layers();canvas.draw();};
          floatingButtons.set(name,button);(targetNode||(compactLayerBar?layerOptions:floatingLayers)).append(button);return button;
        };
        floatingFocusMode=document.createElement('select');floatingFocusMode.setAttribute('aria-label','Layer selection style');floatingFocusMode.title='Highlight keeps other visible layers as context; Isolate hides them';for(const [value,label]of [['dim','Highlight layer'],['isolate','Isolate layer']]){const option=document.createElement('option');option.value=value;option.textContent=label;floatingFocusMode.append(option);}floatingFocusMode.value=$('layerFocusMode').value==='isolate'?'isolate':'dim';floatingFocusMode.onchange=()=>{$('layerFocusMode').value=floatingFocusMode.value;if(canvas.focusedLayer)canvas.focusLayer(canvas.focusedLayer,floatingFocusMode.value);layers();canvas.draw();};(compactLayerBar?layerOptions:floatingLayers).append(floatingFocusMode);
        const pinOneLabel=document.createElement('label');
        pinOneLabel.className='pin-one-toggle';
        floatingPinOne=document.createElement('input');floatingPinOne.type='checkbox';
        floatingPinOne.checked=canvas.showPinOneMarkers;
        floatingPinOne.onchange=()=>setPinOnePreference(floatingPinOne.checked);
        pinOneLabel.title='Color the copper for pad 1, or ball A1 when there is no pad 1.';
        const pinOneCaption=document.createElement('span');pinOneCaption.textContent='Pin 1 markers';
        pinOneLabel.append(floatingPinOne,pinOneCaption);
        (compactLayerBar?layerOptions:floatingLayers).append(pinOneLabel);
        const mountingGroup=document.createElement('div');
        mountingGroup.className='layer-mounting-controls';
        mountingGroup.setAttribute('role','group');mountingGroup.setAttribute('aria-label','Component mounting');
        for(const [mounting,label]of [['smd','SMD'],['tht','THT']]){
          const filter=document.createElement('button');filter.type='button';filter.textContent=label;
          filter.onclick=()=>{workspace?.toggleMounting?.(mounting);syncFloatingLayers();};
          floatingMountingButtons.set(mounting,filter);mountingGroup.append(filter);
        }
        (compactLayerBar?layerOptions:floatingLayers).append(mountingGroup);
        if(compactLayerBar)layerOptions.append(layerRows,layerPresets);
        for(const layer of savedLayers){
          const item=document.createElement('div'),eye=document.createElement('button');
          item.className='compact-layer-item';eye.type='button';eye.className='compact-layer-eye';eye.dataset.layerVisibility=layer;
          add(layer,'Focus layer '+layer,()=>{canvas.focusLayer(layer,$('layerFocusMode').value==='isolate'?'isolate':'dim');},KiCadPCBRenderer.colorFor?.(layer)||'#8c9cab',item);
          eye.onclick=()=>{if(scene)return;canvas.layerPresetName=null;const visible=canvas.visibleLayers.has(layer);if(visible){canvas.visibleLayers.delete(layer);if(canvas.focusedLayer===layer)canvas.focusedLayer=null;}else canvas.visibleLayers.add(layer);layers();canvas.draw();};
          item.append(eye);(compactLayerBar?layerRows:floatingLayers).append(item);floatingEyes.set(layer,eye);
        }
        add('All','Show all saved board layers',()=>canvas.layerPreset('all'),null,compactLayerBar?layerPresets:null);
        add('Board','Show the bare board with copper, mask and silkscreen',()=>canvas.layerPreset('board'),null,compactLayerBar?layerPresets:null);
        add('Copper + Silk','Show all copper layers, both silkscreens and the board outline',()=>canvas.layerPreset('overview'),null,compactLayerBar?layerPresets:null);
        add('Filled copper','Toggle saved filled copper zones',()=>canvas.setZoneVisibility({filled:canvas.showFilledCopper===false}));
        add('Zone outlines','Toggle saved zone boundary outlines',()=>canvas.setZoneVisibility({outlines:canvas.showZoneOutlines===false}));
        add('Worksheet','Show or hide the saved KiCad page and title block',()=>{preferences.worksheet=!canvas.paperVisible;canvas.setWorksheetVisible(preferences.worksheet);savePreferences();});
        add('Numbers','Show saved pin and pad numbers, including BGA ball identifiers',()=>{preferences.showTerminalNumbers=canvas.showTerminalNumbers===false;applyTheme();savePreferences();});
        add('Net names','Show copper net names in 2D and 3D',()=>{preferences.showNetNames=!canvas.showNetNames;applyTheme();savePreferences();});
      }
      for(const [name,button] of floatingButtons){
        const selected=name==='Worksheet'?canvas.paperVisible:name==='Numbers'?canvas.showTerminalNumbers!==false:name==='Net names'?canvas.showNetNames===true:name==='Filled copper'?canvas.showFilledCopper!==false:name==='Zone outlines'?canvas.showZoneOutlines!==false:name==='All'?!['overview','board'].includes(canvas.layerPresetName)&&!canvas.focusedLayer&&(canvas.design.layers||[]).every(layer=>canvas.visibleLayers.has(layer)):name==='Board'?canvas.layerPresetName==='board':name==='Copper + Silk'?canvas.layerPresetName==='overview':canvas.focusedLayer===name;
        if(button.getAttribute('aria-pressed')!==String(selected))button.setAttribute('aria-pressed',String(selected));
      }
      for(const [layer,eye]of floatingEyes){const visible=canvas.visibleLayers.has(layer),label=(visible?'Hide ':'Show ')+layer,icon=visible?'eye':'eye-off';if(eye.getAttribute('aria-label')===label)continue;eye.setAttribute('aria-pressed',String(visible));eye.setAttribute('aria-label',label);eye.title=label;eye.setAttribute('data-icon',icon);if(globalThis.KiCadUIIcons)KiCadUIIcons.decorate(eye);else eye.textContent=visible?'Visible':'Hidden';}
      const mounting=workspace?.getMountingFilter?.()||'all';
      for(const [kind,control]of floatingMountingButtons){
        if(control.getAttribute('aria-pressed')!==String(mounting==='all'||kind===mounting))control.setAttribute('aria-pressed',String(mounting==='all'||kind===mounting));
      }
      if(floatingFocusMode)floatingFocusMode.value=$('layerFocusMode').value==='isolate'?'isolate':'dim';
      if(floatingToggle&&floatingToggle.textContent!==(canvas.focusedLayer||'Layers'))floatingToggle.textContent=canvas.focusedLayer||'Layers';
    };

    const designLayerColors=new WeakMap();
    function layerColorMap(design){
      if(!design)return new Map();
      let map=designLayerColors.get(design);
      if(!map){
        map=new Map();
        for(const p of design.primitives||[])if(p.layer&&p.color&&!map.has(p.layer))map.set(p.layer,p.color);
        designLayerColors.set(design,map);
      }
      return map;
    }

    function layers(keepFocus){
      workspace?.clearDrawingHover?.();
      syncFloatingLayers();if(!layerList)return;layerList.replaceChildren();$('layerPanel').hidden=!pcb;

      const sceneLayers=dockedLayerBrowser?scene?.layerViewCapabilities?.():null;
      if(sceneLayers)scene.setLayerView({visibleLayers:canvas.visibleLayers,focusedLayer:canvas.focusedLayer,preset:canvas.layerPresetName});
      $('layerPanel').dataset.layerView=scene?'3d':'layout';
      $('layerFocusMode').hidden=Boolean(scene);
      const query=($('layerSearch').value||'').trim().toLowerCase(),fallbackColors=layerColorMap(canvas.design);

      const saved=canvas.design.layers||[];
      const categories=[
        ['Copper stack',/\.Cu$/],['Silkscreen',/\.SilkS$/],['Solder mask',/\.Mask$/],
        ['Paste & adhesive',/\.(Paste|Adhes)$/],['Courtyards',/\.CrtYd$/],
        ['Fabrication',/\.Fab$/],['Board outline',/^(Edge\.Cuts|Margin)$/],
        ['Drawings & notes',/^(Dwgs|Cmts|Eco[12])\.User$/],['User layers',/^User\./],['Other',/.*/]
      ];
      for(const layer of saved){
        const group=categories.find(([,pattern])=>pattern.test(layer));
        if((group[0]+' '+layer).toLowerCase().includes(query))(group[2]??=[]).push(layer);
      }
      for(const [title,,entries=[]] of categories){
        if(!entries.length)continue;
        const group=document.createElement('section'),heading=document.createElement('h4');
        group.className='layer-group';heading.textContent=title;heading.dataset.count=String(entries.length);group.append(heading);layerList.append(group);
        for(const layer of entries){

          const row=document.createElement('div'),input=document.createElement('input'),button=document.createElement('button');
          const text=document.createElement('span'),swatch=document.createElement('span');
          const focused=canvas.focusedLayer===layer;
          row.className='layer-row';
          row.dataset.focused=String(focused);
          input.type='checkbox';
          input.checked=canvas.visibleLayers.has(layer);
          input.setAttribute('aria-label','Show layer '+layer);
          input.disabled=Boolean(scene&&!sceneLayers?.visibility.includes(layer));
          if(input.disabled)input.title='This layer has no independent 3D display';
          swatch.className='layer-swatch';
          swatch.setAttribute('aria-hidden','true');
          swatch.style.background=KiCadPCBRenderer.colorFor?.(layer)||fallbackColors.get(layer)||'#8c9cab';
          button.type='button';
          button.className='layer-row-name';
          button.setAttribute('aria-label','Focus layer '+layer);
          button.setAttribute('aria-pressed',String(focused));
          button.disabled=Boolean(scene&&!sceneLayers?.focus.includes(layer));
          text.textContent=layer;
          button.append(swatch,text);
          const refresh=control=>{
            const keepFocus=document.activeElement===control;
            layers(keepFocus?{layer,visibility:control===input}:null);
            if(!scene)canvas.draw();
          };
          input.onchange=()=>{
            canvas.layerPresetName=null;
            if(input.checked)canvas.visibleLayers.add(layer);
            else {
              canvas.visibleLayers.delete(layer);
              if(focused)canvas.focusedLayer=null;
            }
            refresh(input);
          };
          button.onclick=()=>{
            canvas.focusLayer(layer,$('layerFocusMode').value||'dim');
            refresh(button);
          };
          row.append(input,button);
          row.dataset.layer=layer;
          group.append(row);
          if(keepFocus?.layer===layer)(keepFocus.visibility?input:button).focus?.({preventScroll:true});
        }
      }
      if(query&&!categories.some(([,entries])=>entries.length)){
        const empty=document.createElement('p');empty.className='hint';empty.textContent='No layers match this search.';layerList.append(empty);
      }
      const available=sceneLayers?saved.filter(layer=>sceneLayers.visibility.includes(layer)):saved;
      const visible=available.filter(layer=>canvas.visibleLayers.has(layer)).length;
      $('layersAll').setAttribute('aria-pressed',String(!canvas.focusedLayer&&!['overview','board'].includes(canvas.layerPresetName)&&available.length>0&&visible===available.length));
      $('layersNone').setAttribute('aria-pressed',String(visible===0));
      $('layersBoard').setAttribute('aria-pressed',String(!canvas.focusedLayer&&canvas.layerPresetName==='board'));
      $('layersCopper').setAttribute('aria-pressed',String(!canvas.focusedLayer&&canvas.layerPresetName==='overview'));

      $('layerFocusStatus').textContent=canvas.focusedLayer?`${canvas.focusedLayer} · ${scene||canvas.layerFocusMode==='isolate'?'isolated':'other visible layers dimmed'}`:visible+' of '+available.length+' visible';

      $('fitLayer').disabled=!canvas.focusedLayer||Boolean(scene);$('clearLayerFocus').disabled=!canvas.focusedLayer||Boolean(scene&&!sceneLayers);$('layersRestore').disabled=!canvas.layerSnapshot||Boolean(scene&&!sceneLayers);

    }

    $('layerSearch').oninput=layers;

    $('layerFocusMode').onchange=()=>{if(canvas.focusedLayer)canvas.focusLayer(canvas.focusedLayer,$('layerFocusMode').value);layers();canvas.draw();};

    for(const [id,preset] of [['layersAll','all'],['layersNone','none'],['layersBoard','board'],['layersCopper','overview']])$(id).onclick=()=>{if(scene&&!dockedLayerBrowser)return;canvas.layerPreset(preset);layers();if(!scene)canvas.draw();};

    $('layersRestore').onclick=()=>{canvas.restoreLayers();layers();if(!scene)canvas.draw();};

    $('clearLayerFocus').onclick=()=>{canvas.focusedLayer=null;layers();if(!scene)canvas.draw();};

    $('fitLayer').onclick=()=>{if(!canvas.fitLayer())$('layerFocusStatus').textContent='No drawable geometry on the focused layer.';canvas.draw();};

    function buildSheet(path,instancePath=sheetInstances.get(path)){
      const context=pcb?{}:sheetContext(path,instancePath),identity=context.instancePath||'';
      if(context.instancePath)sheetInstances.set(path,context.instancePath);
      else if(instancePath)sheetInstances.delete(path);
      if(!designs.has(path)||designInstances.get(path)!==identity){
        const file=files.find(source=>source.path===path);
        if(!file)throw new Error('The referenced sheet is absent.');
        const sheets=files.filter(source=>/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(source.path));
        designs.set(path,(pcb?KiCadPCBRenderer:KiCadSchematicRenderer).build(KiCadDesignDiff.parse(file.content,{libraries:file.legacyLibraries}),path,{textVariables:file.textVariables,sheetNumber:sheets.findIndex(source=>source.path===path)+1,sheetCount:sheets.length,sheetName:path===rootFile?'/':'/'+path.split('/').at(-1).replace(/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i,'')+'/',...context}));
        designInstances.set(path,identity);
      }
      return designs.get(path);
    }
    function openSheet(path,position,context={}){
      sheetOverview?.close();

      if(scene)return;const file=files.find(source=>source.path===path);if(!file)throw new Error('The referenced sheet is absent.');

      if(/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(path)!==pcb)throw new Error('Cannot mix board and schematic drawings.');

      let instancePath=context.instancePath;
      if(!instancePath&&context.viaSheet?.uuid){const parent=sheetContext(context.viaSheet.path,sheetInstances.get(context.viaSheet.path));if(parent.instancePath)instancePath=parent.instancePath+'/'+context.viaSheet.uuid;}
      buildSheet(path,instancePath||sheetInstances.get(path));syncSheetInstance(path);

      workspace?.attachCanvas(canvas);
      if(!context.keepPreview||canvas.design!==designs.get(path))canvas.setDocument(designs.get(path),path,prepared.projectFonts);
      workspace?.refreshVariantInstance?.();layers();

      $('engineNotice').textContent=[...(canvas.design.warnings||[]),...(importedEagle?canvas.design.page?.comments||[]:[])].filter(Boolean).join(' ');$('engineNotice').hidden=!$('engineNotice').textContent;updateDiagnostics();

      if(position)focus(position);
      if(sheetPreferenceKey&&context.remember!==false)try{
        globalThis.localStorage?.setItem(sheetPreferenceKey,JSON.stringify({path,instancePath:sheetInstances.get(path)}));
      }catch{/* Sheet navigation still works without browser storage. */}
      sheetOverview?.refreshTree?.();

    }

    loading?.show('Displaying drawing…');
    await globalThis.KiCadLoading?.paint();
    if(disposed)return;if(loadController?.signal.aborted)throw loadController.signal.reason;
    // Probe sources are resolved once per immutable revision, never during pan/zoom.
    const probeProjects=new Map(),probeDesigns=new Map(),probeModels=new WeakMap(),probeNets=new WeakMap();let probeInventory=null,probeEngine=null,probeMasterPath=null,probeMasterLoading=false;
    async function probeFiles(kind){
      if(!probeProjects.has(kind))probeProjects.set(kind,(async()=>{
        const known=files.filter(f=>(/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(f.path)?'layout':/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path)?'schematic':null)===kind);
        if(known.length)return known;
        const projectRoot=KiCadBrowserData.rootSheetPath(files,rootFile)||rootFile;
        const response=await (probeInventory||=send({type:'drawing-files',repository,ref,file:projectRoot}));
        if(!response?.ok)throw Error(response?.error||'Project drawing inventory unavailable.');
        const paths=(response.result?.files||[]).map(f=>typeof f==='string'?f:f.path).filter(p=>kind==='layout'?/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(p):/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(p));
        const candidates=KiCadNetQuickView.probeFileCandidates(paths,{kind,rootFile,files,pairedFile:params.get('pairedFile')});
        if(!candidates.length)throw Error('No saved '+kind+' drawing in this project.');
        if(candidates.length>8)throw Error('More than eight possible '+kind+' drawings. Select a project or paired drawing to scope the probe.');
        const sources=new Map();let characters=0;
        for(const path of candidates){const reply=await send({type:'project',repository,ref,file:path});if(!reply?.ok||!Array.isArray(reply.result))throw Error(reply?.error||'Probe drawing sources unavailable: '+path);for(const file of reply.result){if(!sources.has(file.path)){characters+=typeof file.content==='string'?file.content.length:0;if(characters>32*1024*1024)throw Error('Project is too large for a popup. Select the paired drawing explicitly.');}sources.set(file.path,file);}}
        return [...sources.values()];
      })().catch(error=>{probeProjects.delete(kind);probeInventory=null;throw error;}));
      return probeProjects.get(kind);
    }
    function probeDesign(source,path,targetBoard){
      if(designs.has(path))return designs.get(path);
      if(!probeDesigns.has(path)){
        const file=source.find(f=>f.path===path);if(!file)throw Error('Saved probe source unavailable.');
        probeDesigns.set(path,(targetBoard?KiCadPCBRenderer:KiCadSchematicRenderer).build(KiCadDesignDiff.parse(file.content,{libraries:file.legacyLibraries}),path,{textVariables:file.textVariables}));
      }
      return probeDesigns.get(path);
    }
    const schematicProbeContexts=new WeakMap();
    async function getSchematicProbeRows(row,selection){
      const source=await probeFiles('schematic');if(disposed)throw Error('Workspace closed.');
        if(!schematicProbeContexts.has(source)){
          if(!probeModels.has(source))probeModels.set(source,KiCadDesignModel.buildProject(source));
          const model=probeModels.get(source),rendered=new Map(source.filter(f=>/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path)).map(f=>[f.path,probeDesign(source,f.path,false)]));
          const {nets,busNets=[]}=KiCadNetModel.build(source,rendered);
          const placements=KiCadReviewWorkspace.sheetOverviewEntries(model.sheets.filter(s=>s.kind==='schematic'),model.objects.filter(o=>o.kind==='sheet')).flatMap(e=>e.placements||[]);
          schematicProbeContexts.set(source,{model,rendered,nets,busNets,placements});
        }
        const {model,rendered,nets,busNets,placements}=schematicProbeContexts.get(source),canonical=selection?.canonical||row?.selection?.canonical||row?.group?.canonical;
        const valid=KiCadPairedReview.validSelection(canonical),matching=new Map();
        if(valid&&canonical.kind==='net'){
          const schematic=/\.(?:kicad_sch|schdoc|dsn|edf)$/i.test(canonical.path),bound=selection?.net||selection?.group||row?.group;let seeds=schematic?nets.filter(n=>n.path===canonical.path&&(n.name===canonical.netName||n.names?.includes(canonical.netName))):nets.filter(n=>n.globalNames?.includes(canonical.netName)||KiCadPairedReview.qualifiedNetName(n,model.objects)===canonical.netName);
        if(schematic&&bound?.path===canonical.path){const exact=nets.filter(n=>n.path===canonical.path&&n.id===bound.id);if(exact.length===1)seeds=exact;}
        if(!schematic&&!seeds.length){const combined=[...new Map([...model.objects,...(selection?.objects||row?.entry?.objects||[])].map(o=>[JSON.stringify([o.kind,o.path,o.uuid||o.id]),o])).values()],mapped=KiCadPairedReview.relatedNetByTerminals(nets,combined,canonical,bound,{instancePath:row?.entry?.nativePath});if(mapped.net)seeds=[mapped.net];}
        const selected=[];
        for(const net of seeds){const instances=placements.filter(p=>p.path===net.path),active=row?.entry?.path===net.path?row.entry.instanceId:null;if(active&&instances.some(p=>p.id===active))selected.push({netId:net.id,instanceId:active});else if(!schematic||instances.length===1)for(const p of instances)selected.push({netId:net.id,instanceId:p.id});}
        const graph=globalThis.KiCadOverviewConnectivity?.resolve(nets.concat(busNets),selected,placements);
        for(const hit of graph?.matches||[]){if(!matching.has(hit.instanceId))matching.set(hit.instanceId,[]);matching.get(hit.instanceId).push(hit.net);}
      }else if(valid){
        try{const resolved=await resolveProbeViews(row,selection,'schematic'),targets=placements.filter(p=>p.path===resolved.entry.path),identity=resolved.selection?.canonical;for(const p of targets)if(targets.length===1||identity?.tstampPath===p.nativePath+'/'+(identity.ownerUuid||identity.uuid))matching.set(p.id,[resolved.group]);}catch{ /* Manual sheet browsing remains available when a part has no safe mapping. */ }
      }
      const sheets=placements.map(p=>{
        const design=rendered.get(p.path),local=nets.filter(n=>n.path===p.path),groups=matching.get(p.id)||[],primitives=[...new Set(groups.flatMap(g=>g.primitives||[]))],name=canonical?.netName||canonical?.reference||row?.name||'Sheet',label=p.label||p.path;
        const picked={...(selection||{}),primitives,...(valid?{canonical}:{})},group={id:'probe-sheet:'+p.id,kind:canonical?.kind||'net',name,primitives,...(valid?{canonical}:{})};
        return {id:JSON.stringify([p.path,p.id]),name,label,group,selection:picked,entry:{path:p.path,kind:'schematic',label,instanceId:p.id,nativePath:p.nativePath,instanceLabel:label,design,groups:local,nets:local,objects:model.objects,model,sourceFiles:source}};
      }).filter(r=>r.entry.design);
      return {sheets,occurrences:sheets.filter(r=>r.group.primitives.length)};
    }
    async function resolveProbeViews(row,selection,mode){
      if(disposed)throw Error('Workspace closed.');
      const kind=mode==='3d'?'layout':mode,source=await probeFiles(kind);
      if(disposed)throw Error('Workspace closed.');
      if(!probeModels.has(source))probeModels.set(source,KiCadDesignModel.buildProject(source));
      const model=probeModels.get(source),canonical=selection?.canonical;
      if(!KiCadPairedReview.validSelection(canonical))throw Error('Select a saved part, net or pin before switching probe views.');
      const targetBoard=kind==='layout',sameKind=/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(canonical.path)===targetBoard;
      const getDesign=path=>probeDesign(source,path,targetBoard);
      const paths=source.filter(f=>targetBoard?/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(f.path):/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path)).map(f=>f.path);
      let object,group,path;
      if(canonical.kind==='part'||canonical.kind==='pin'){
        if(sameKind){const matches=model.objects.filter(o=>o.path===canonical.path&&o.kind===(targetBoard?'footprint':'symbol')&&(canonical.ownerUuid||canonical.uuid?o.uuid===(canonical.ownerUuid||canonical.uuid):o.reference===canonical.reference));if(matches.length===1)object=matches[0];}
        else {const part={kind:'part',reference:canonical.reference,path:canonical.path};for(const key of ['symbolUuid','tstampPath','rootUuid'])if(canonical[key])part[key]=canonical[key];if(canonical.ownerUuid||canonical.uuid)part.uuid=canonical.ownerUuid||canonical.uuid;const result=KiCadPairedReview.relatedPart(model.objects,part);object=result.object;if(!object)throw Error(result.error);}
        if(!object)throw Error('No unambiguous saved component for this probe.');path=object.path;
        const design=getDesign(path),primitives=design.primitives.filter(p=>!p.frame&&(p.ownerUuid===object.uuid||p.uuid===object.uuid||!p.ownerUuid&&p.reference===object.reference)&&
          (canonical.kind!=='pin'||String(p.pinNumber??p.name??'')===canonical.pinNumber&&['pad','pin','pin-marker','pin-number','pin-name'].includes(p.kind)));
        if(!primitives.length)throw Error('The saved terminal/component has no rendered geometry.');group={id:object.id,kind:canonical.kind,name:object.reference,primitives};
      }else{
        const netDesigns=new Map(paths.map(path=>[path,getDesign(path)])),nets=KiCadNetModel.build(source,netDesigns).nets;
        const bound=selection?.net||selection?.group||row?.group,byIdentity=sameKind&&bound?.path===canonical.path?nets.filter(n=>n.path===canonical.path&&n.id===bound.id):[];
        const direct=byIdentity.length?byIdentity:sameKind?nets.filter(n=>n.path===canonical.path&&(n.name===canonical.netName||n.names?.includes(canonical.netName))):[];
        let result=direct.length===1?{net:direct[0]}:KiCadPairedReview.relatedNet(nets,model.objects,canonical);
        if(!result.net){const sourceObjects=selection?.objects||row?.entry?.objects||[],combined=[...new Map([...model.objects,...sourceObjects].map(o=>[JSON.stringify([o.kind,o.path,o.uuid||o.id]),o])).values()];result=KiCadPairedReview.relatedNetByTerminals(nets,combined,canonical,selection?.net||selection?.group||row?.group,{instancePath:row?.entry?.nativePath});}
        if(!result.net)throw Error(result.error||'No unambiguous saved net.');group=result.net;path=group.path;
      }
      const design=getDesign(path);if(!probeNets.has(design))probeNets.set(design,KiCadNetModel.build(source.filter(f=>f.path===path),new Map([[path,design]])).nets);const nets=probeNets.get(design);
      let targetSelection;if(object){const nativeInstance=!targetBoard&&canonical.tstampPath?.split('/').length>2?canonical.tstampPath.split('/').slice(0,-1).join('/'):undefined,part=KiCadPairedReview.partSelection(object,{instancePath:nativeInstance});targetSelection={kind:canonical.kind,reference:object.reference,object,primitives:group.primitives,primitive:group.primitives[0],...(canonical.kind==='pin'?{pinNumber:canonical.pinNumber}:{}),canonical:canonical.kind==='pin'?{...part,kind:'pin',ownerUuid:object.uuid,pinNumber:canonical.pinNumber}:part};}
      else {const qualified=KiCadPairedReview.qualifiedNetName(group,model.objects);targetSelection={kind:'net',netName:group.name,group,primitives:group.primitives,canonical:{kind:'net',path,netName:group.name,...(qualified?{qualifiedNetName:qualified}:{})}};}
      return {id:JSON.stringify([path,group.id,mode]),name:group.name,label:path,group,selection:targetSelection,entry:{path,kind,design,groups:nets,nets,objects:model.objects,model,sourceFiles:source}};
    }
    const load3DEngine=()=>{
      if(globalThis.SpikeBoard3D?.mountBoard3D)return Promise.resolve(SpikeBoard3D);
      return probeEngine||=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='vendor/spike-board3d.bundle.js';
        script.onload=()=>{
          if(globalThis.SpikeBoard3D?.mountBoard3D)resolve(SpikeBoard3D);
          else{script.remove();reject(Error('SPIKE 3D did not initialize.'));}
        };
        script.onerror=()=>{script.remove();reject(Error('SPIKE 3D could not be loaded.'));};
        document.head.append(script);
      }).catch(error=>{probeEngine=null;throw error;});
    };
    async function mountProbe3D(holder,{entry,group,onSelect,onViewChange}){
      if(disposed)throw Error('Workspace closed.');
      let parentScene=scene&&entry.path===rootFile?scene:probeMaster;
      if(parentScene&&probeMasterPath&&probeMasterPath!==entry.path)throw Error('Close the current 3D probe before probing another board.');
      if(!parentScene){
        if(probeMasterLoading)throw Error('A 3D probe is already loading. Wait for it to finish.');probeMasterLoading=true;
        try{const engine=await load3DEngine(),file=(entry.sourceFiles||files).find(f=>f.path===entry.path);
        if(disposed)throw Error('Workspace closed.');if(!file)throw Error('3D board source unavailable.');
        probeMasterHost=document.createElement('div');Object.assign(probeMasterHost.style,{position:'fixed',left:'-400px',top:'0',width:'320px',height:'320px',visibility:'hidden'});document.body.append(probeMasterHost);
        const assets=probeAssets=KiCadBrowserData.createModelAssetCache(async path=>{const reply=await send({type:'repo-asset',repository,ref,file:path});if(!reply?.ok)throw Error(reply?.error||'Saved model unavailable.');return reply.result;});
        const inventory=await send({type:'repo-model-index',repository,ref,file:entry.path});if(disposed){assets.clear();probeMasterHost.remove();throw Error('Workspace closed.');}
        parentScene=probeMaster=engine.mountBoard3D(probeMasterHost,file.content,{dark,showPinOneMarkers:canvas.showPinOneMarkers,onPinOneMarkersChange:setPinOnePreference,boardPath:entry.path,assetPaths:inventory?.ok?inventory.result?.paths||[]:[],loadAsset:assets.load,externalInspector:true,selectionManagedExternally:true,onSelect:(record,gesture)=>workspace?.select3D(record,gesture),onInspect:record=>workspace?.inspect3D(record),onComment:bomCompanion||workspace?.commentingEnabled===false?undefined:record=>workspace?.comment3D(record),onContextMenu:(record,ev,helpers)=>workspace?.open3DContextMenu?.(record,ev,helpers),onViewChange:()=>workspace?.sceneViewChanged()});probeMasterPath=entry.path;
        }catch(error){if(!probeMaster){probeAssets?.clear();probeMasterHost?.remove();}throw error;}finally{probeMasterLoading=false;}
      }
      if(!parentScene.createProbeViewport)throw Error('Update the 3D renderer to enable interactive probes.');
      const appearance=value=>value?.kind==='net'?{netNames:[value.netName||value.group?.name]}:value?.kind==='part'?{references:[value.reference]}:{uuids:(value?.primitives||group.primitives||[]).map(p=>p.uuid).filter(Boolean)};
      const viewport=parentScene.createProbeViewport(holder,{selection:group.kind==='net'||group.code!==undefined?{netNames:[group.name]}:group.kind==='part'?{references:[group.name]}:{uuids:(group.primitives||[]).map(p=>p.uuid).filter(Boolean)},onSelect:(record,gesture)=>onSelect({...record,probeRecord:true},gesture),onViewChange,dark});
      const setSelection=viewport.setSelection?.bind(viewport);if(setSelection)viewport.setSelection=value=>setSelection(appearance(value));return viewport;
    }
    const variantProject=params.get('variantProject');
    const nativeVariantProjectFile=KiCadBrowserData.validKiCadProjectPath(variantProject)
      ? variantProject : /\.kicad_(sch|pcb)$/i.test(rootFile) ? rootFile.replace(/\.kicad_(sch|pcb)$/i,'.kicad_pro') : undefined;
    const sharedExportCache=file=>{
      try{if(parent!==globalThis)return parent.KiCadWorkspaceExportCache?.(globalThis,repository,ref,file);}
      catch{/* An unrelated host cannot provide revision-scoped sources. */}
      return null;
    };
    workspace=KiCadReviewWorkspace.mount({sharedExportCache,initialModel:prepared.model,initialDesign:prepared.design,initialNetModel:prepared.nets,files,repository,provider,host:providerContext.host,ref,rootFile,pcb,bomCompanion,nativeVariantProjectFile,pairedFile:params.get('pairedFile')||undefined,getCanvas:()=>canvas,currentFile,focus,openSheet,getRulerUnits:()=>preferences.rulerUnits,

      getDesigns:()=>designs,getSheetInstance:path=>sheetInstances.get(path),resolveProbeViews,getSchematicProbeRows,mountProbe3D,loadModelAsset:async path=>{if(modelAssetCache?.load){try{const cached=await modelAssetCache.load(path);if(cached)return cached;}catch{}}if(probeAssets?.load){try{const cached=await probeAssets.load(path);if(cached)return cached;}catch{}}if(repository){try{const reply=await send({type:'repo-asset',repository,ref,file:path});if(reply?.ok&&reply.result)return reply.result;}catch{}}return null;},updateDiagnostics,onOverviewHighlights:()=>sheetOverview?.refresh(),
      onHierarchy(hierarchy){if(!disposed)notifyParent({type:'kicad-review:hierarchy',repository,ref,hierarchy});},
      onAssemblyVariant({variant,config}){if(!disposed)notifyParent({type:'kicad-review:assembly-variant',repository,ref,file:requestedFile,rootFile,variant,config});},
      onBomHover:bomCompanion?selection=>{if(!disposed)notifyParent({type:'kicad-review:bom-hover',selection});}:undefined,
      onSelection(selection){if(crossApplying||!globalThis.KiCadPairedReview?.validSelection(selection))return;windowLink?.publish(selection);if(globalThis.KiCadVSCodeBridge?.selection)globalThis.KiCadVSCodeBridge.selection(selection);else notifyParent({type:'kicad-review:selection',selection});},
      setCommentView,
      onOpenCommentView:params.get('workspace')==='1'&&parent!==globalThis&&!globalThis.KiCadLocalRuntime?target=>notifyParent({type:'kicad-review:open-comment-view',target}):undefined,
      onCommentsChanged(){if(globalThis.KiCadVSCodeBridge?.onCommentsChanged)globalThis.KiCadVSCodeBridge.onCommentsChanged();else notifyParent({type:'kicad-review:comments-changed'});},pullNumber:Number(params.get('pullNumber'))||null,pullRepository:params.get('pullRepository')||repository});

    workspace.attachCanvas(canvas);openSheet(initialFile,undefined,{remember:!focusedEntry,keepPreview:!!previewCanvas});loading?.hide();
    if(!bomCompanion){
      let gallery=null,heading=null,title=null,back=null,unselect=null,clear=null,fitAll=null,hierarchyToggle=null,netLinksToggle=null,help=null,stacks=null,stackList=null,guide=null,connectedToggle=null,surface=null,toggle=null;
      let overviewView=null,opened=false,ticket=0,composition=null,hierarchyGraph=null,overviewFitted=true,connectedOnly=true,refitNext=true,stackSignature='';const stackButtons=[];const frontInstances=new Map(),frontSelections=new Map();let overviewPointer=null;
      let placeOverviewPopovers=()=>{},dismissOverviewPopovers=null,clearOverviewSelection=null,fitOverview=()=>{},overviewOrigin=()=>null,rebuild=async()=>{},open=()=>{},close=()=>{};

      if(!pcb){
        gallery=document.createElement('section');gallery.id='sheetOverview';gallery.hidden=true;gallery.setAttribute('aria-label','All schematic sheets');host.append(gallery);
        heading=document.createElement('header');title=document.createElement('strong');back=document.createElement('button');unselect=document.createElement('button');clear=document.createElement('button');fitAll=document.createElement('button');hierarchyToggle=document.createElement('button');netLinksToggle=document.createElement('button');help=document.createElement('small');
        title.textContent='All sheets';back.type=unselect.type=clear.type=fitAll.type=hierarchyToggle.type='button';back.textContent='Single sheet';unselect.textContent='Unselect';unselect.setAttribute('aria-label','Unselect');clear.textContent='Clear highlights';clear.setAttribute('aria-label','Clear highlights');fitAll.textContent='Fit all sheets';hierarchyToggle.textContent='Hierarchy links';hierarchyToggle.title='Show saved parent → child sheet placements';netLinksToggle.type='button';netLinksToggle.textContent='Net links';netLinksToggle.title='Show highlighted net relationships between pages';netLinksToggle.setAttribute('aria-pressed','true');hierarchyToggle.setAttribute('aria-pressed','true');unselect.onclick=()=>$('unselect').click();clear.onclick=()=>$('clearHighlights').click();heading.append(title,back,unselect,clear,fitAll,hierarchyToggle,netLinksToggle,help);gallery.append(heading);
        stacks=document.createElement('details');const stackTitle=document.createElement('summary');stackList=document.createElement('div');stacks.className='sheet-instance-stacks';stackTitle.textContent='Repeated sheets';stacks.append(stackTitle,stackList);guide=document.createElement('details');const guideTitle=document.createElement('summary');guide.className='sheet-overview-guide';guideTitle.textContent='Guide';guide.append(guideTitle,help);heading.append(guide);heading.insertBefore(stacks,guide);
        connectedToggle=document.createElement('button');connectedToggle.type='button';connectedToggle.textContent='Connected sheets only';connectedToggle.setAttribute('aria-pressed','true');heading.insertBefore(connectedToggle,guide);
        placeOverviewPopovers=()=>{const area=host.getBoundingClientRect?.();if(!area)return;const header=heading.getBoundingClientRect?.(),top=Math.max(area.top,header?.bottom||area.top),region={left:area.left,top,width:area.width,height:Math.max(1,area.top+area.height-top)};for(const [details,content]of [[guide,help],[stacks,stackList]])if(details.open){const anchor=details.getBoundingClientRect?.();if(!anchor)continue;content.style.position='fixed';content.style.maxWidth=Math.max(1,region.width-16)+'px';content.style.maxHeight=Math.max(1,region.height-16)+'px';content.style.overflowY='auto';const rect=content.getBoundingClientRect?.();if(!rect)continue;const box=globalThis.KiCadResponsiveControls?.fitBounds?.({left:anchor.left,top:Math.max(top,anchor.bottom),width:rect.width,height:rect.height},region);if(box){content.style.left=box.left+'px';content.style.top=box.top+'px';}}};
        for(const details of [guide,stacks])details.addEventListener('toggle',placeOverviewPopovers);
        dismissOverviewPopovers=event=>{for(const details of [guide,stacks])if(details.open&&!details.contains?.(event.target))details.open=false;};document.addEventListener?.('pointerdown',dismissOverviewPopovers,true);
        surface=document.createElement('div');surface.className='sheet-shared-canvas';gallery.append(surface);
        connectedToggle.onclick=()=>{connectedOnly=!connectedOnly;connectedToggle.setAttribute('aria-pressed',String(connectedOnly));refitNext=true;return rebuild();};
        hierarchyToggle.onclick=()=>{hierarchyToggle.setAttribute('aria-pressed',String(hierarchyToggle.getAttribute('aria-pressed')!=='true'));overviewView?.draw();};
        netLinksToggle.onclick=()=>{netLinksToggle.setAttribute('aria-pressed',String(netLinksToggle.getAttribute('aria-pressed')!=='true'));overviewView?.draw();};
        clearOverviewSelection=()=>{if(overviewView){overviewView.selected=null;overviewView.draw();}};
        $('unselect').addEventListener('click',clearOverviewSelection);$('clearHighlights').addEventListener('click',clearOverviewSelection);
        fitOverview=()=>{if(!overviewView||!composition)return;overviewFitted=true;overviewView.resize();overviewView.viewport.camera.bbox={x:-12,y:-4,w:composition.design.page.width+12,h:composition.design.page.height+4};overviewView.draw();};
      }

      const hasWorkspaceChrome=Boolean(document.body?.hasAttribute?.('data-workspace-chrome'));
      const leftDock=hasWorkspaceChrome?$('leftMinimapDock'):null;
      const leftRibbon=hasWorkspaceChrome?$('leftDrawingRibbon'):null;
      const openSheetsPanel=hasWorkspaceChrome?$('openSheetsPanel'):null;
      const miniature=document.createElement('section'),miniHeading=document.createElement('header'),miniTitle=document.createElement('strong'),miniMinimize=document.createElement('button'),miniFloat=document.createElement('button'),miniMaximize=document.createElement('button'),miniClose=document.createElement('button'),miniBody=document.createElement('div'),miniShow=document.createElement('button');
      miniature.id='blockMinimap';miniature.className='sheet-tree-miniature';miniature.hidden=pcb;miniature.setAttribute('aria-label','Sheet tree navigator');miniTitle.textContent='Block diagram';
      miniMinimize.type=miniFloat.type=miniMaximize.type=miniClose.type=miniShow.type='button';
      miniMinimize.textContent='−';miniMinimize.setAttribute('aria-label','Minimize sheet tree');miniMinimize.setAttribute('aria-expanded','true');
      miniFloat.id='floatSheetTree';miniFloat.textContent='⧉';miniFloat.setAttribute('aria-label','Float sheet tree');miniFloat.setAttribute('aria-pressed','true');
      miniClose.textContent='×';miniClose.setAttribute('aria-label','Close sheet tree');
      miniBody.className='sheet-tree-miniature-body';
      miniHeading.append(miniTitle,miniMinimize,miniFloat,miniMaximize,miniClose);miniature.append(miniHeading,miniBody);
      let reopenLeftBtn=null;
      host.append(miniature);
      if(leftRibbon){
        reopenLeftBtn=document.createElement('button');
        reopenLeftBtn.type='button';
        reopenLeftBtn.id='reopenLeftMinimap';
        reopenLeftBtn.className='icon-only left-minimap-reopen';
        reopenLeftBtn.textContent='▣';
        reopenLeftBtn.setAttribute('data-icon','sheet-map');
        reopenLeftBtn.setAttribute('aria-controls',miniature.id);
        leftRibbon.append(reopenLeftBtn);
        globalThis.KiCadUIIcons?.decorate?.(reopenLeftBtn);
      }
      miniFloat.hidden=!leftDock;
      const miniTools=document.createElement('footer'),miniZoomOut=document.createElement('button'),miniZoomIn=document.createElement('button'),miniFit=document.createElement('button'),miniScale=document.createElement('output'),miniFoldBar=document.createElement('div'),miniBulkBar=document.createElement('div'),miniBulkParts=document.createElement('button'),miniBulkNets=document.createElement('button');
      miniTools.className='sheet-tree-miniature-tools';miniFoldBar.className='sheet-tree-fold-bar';miniFoldBar.hidden=true;
      miniZoomOut.id='zoomSheetTreeOut';miniZoomIn.id='zoomSheetTreeIn';miniFit.id='fitSheetTree';
      for(const [button,text,label]of [[miniZoomOut,'−','Zoom sheet tree out'],[miniZoomIn,'+','Zoom sheet tree in'],[miniFit,'Fit','Fit sheet tree']]){button.type='button';button.textContent=text;button.setAttribute('aria-label',label);button.title=label;miniTools.append(button);}
      miniScale.setAttribute('aria-label','Sheet tree zoom');
      miniTools.append(miniScale,miniFoldBar);
      if(typeof workspace.selectBlockItems==='function'){
        miniBulkBar.className='sheet-tree-bulk-bar';
        miniBulkParts.type=miniBulkNets.type='button';
        miniBulkParts.id='miniBulkParts';miniBulkNets.id='miniBulkNets';
        miniBulkParts.className='sheet-tree-bulk-btn';miniBulkNets.className='sheet-tree-bulk-btn';
        miniBulkBar.append(miniBulkParts,miniBulkNets);
        miniTools.append(miniBulkBar);
      }
      miniature.append(miniTools);
      let miniMaximized=false,miniFloating=true,miniPosition=null,miniFitBox=null,miniView=null,miniSVG=null,miniGeometry='',miniPan=null,miniMove=null,miniSuppressClick=false,miniSourceKey='',selectedBlockPath=null,selectedBlockOccurrence=null;const miniNodes=new Map(),miniFoldedNodes=new Map(),expandedInstances=new Set(),foldedParents=new Set(),foldedLevels=new Set(),expandedSiblingGroups=new Set();let compactWideSiblings=false;
      const miniStateKey=params.has('viewSession')&&viewSession&&!params.has('detached')?'kivi:block-minimap:'+JSON.stringify([viewSession,provider,providerContext.host,repository,ref]):null;
      let sharedBlock=null,onMiniModeChange=null;
      function readMiniState(value){
        try{
          const state=JSON.parse(value);
          if(!state)return;
          const keys=values=>Array.isArray(values)?values.filter(value=>typeof value==='string'):[];
          for(const [set,values] of [[expandedInstances,keys(state.expandedInstances)],[foldedLevels,Array.isArray(state.foldedLevels)?state.foldedLevels.filter(Number.isInteger):[]],[expandedSiblingGroups,keys(state.expandedSiblingGroups)]]){
            set.clear();
            for(const item of values)set.add(item);
          }
          compactWideSiblings=state.compactWideSiblings===true;
          sharedBlock=typeof state.block?.path==='string'?state.block:null;
        }catch{}
      }
      function saveMiniState(){
        if(!miniStateKey)return;
        try{sessionStorage.setItem(miniStateKey,JSON.stringify({
          block:sharedBlock,
          expandedInstances:[...expandedInstances],
          foldedLevels:[...foldedLevels],
          expandedSiblingGroups:[...expandedSiblingGroups],
          compactWideSiblings
        }));}catch{}
      }
      function rememberBlock(path,occurrence){
        sharedBlock={path,occurrenceId:occurrence?.id||null,nativePath:occurrence?.nativePath||null};
        saveMiniState();
      }
      if(miniStateKey)try{readMiniState(sessionStorage.getItem(miniStateKey));}catch{}
      const miniClamp=(value,min,max)=>Math.max(min,Math.min(Math.max(min,max),value));
      function canDockLeft(){return Boolean(leftDock&&!$('designNavigator')?.hidden);}
      function syncMiniatureHost(){
        const expanded=!miniBody.hidden,maximized=miniMaximized&&expanded;
        const docked=!maximized&&!miniFloating&&canDockLeft();
        const targetParent=docked?leftDock:host;
        if(targetParent&&miniature.parentNode!==targetParent)targetParent.append(miniature);
        miniature.classList.toggle('is-docked',docked);
        miniature.classList.toggle('is-floating',!docked&&!maximized);
        if(leftDock){
          miniFloat.disabled=!docked&&!canDockLeft()&&(!openSheetsPanel||openSheetsPanel.hidden);
          miniFloat.setAttribute('aria-pressed',String(!docked));
          miniFloat.setAttribute('aria-label',docked?'Float sheet tree':'Dock sheet tree');
          miniFloat.title=docked?'Float block diagram over drawing (or drag header)':miniFloat.disabled?'The Sheets panel is unavailable':'Dock block diagram to Sheets panel';
          miniFloat.setAttribute('data-icon',docked?'detach':'pin');
          globalThis.KiCadUIIcons?.decorate?.(miniFloat);
        }
        if(reopenLeftBtn){
          const visible=!miniature.hidden&&expanded;
          const label=visible?'Hide minimap':'Open minimap';
          reopenLeftBtn.setAttribute('aria-expanded',String(visible));
          reopenLeftBtn.setAttribute('aria-label',label);
          reopenLeftBtn.title=label+' (M)';
        }
        return docked;
      }
      function positionMiniature(){
        const docked=syncMiniatureHost();
        if(docked){
          miniature.style.left=miniature.style.top=miniature.style.bottom=miniature.style.maxHeight='';
          return;
        }
        const area=host.getBoundingClientRect?.(),header=heading?.getBoundingClientRect?.(),reserved=opened&&area&&header?Math.max(4,header.bottom-area.top+4):4;
        if(miniMaximized&&!miniBody.hidden){miniature.style.left=miniature.style.bottom='';miniature.style.top=opened?reserved+'px':'';miniature.style.maxHeight='';return;}
        if(area)miniature.style.maxHeight=Math.max(1,area.height-reserved-16)+'px';
        if(!miniPosition){miniature.style.left=miniature.style.top=miniature.style.bottom='';return;}
        const box=miniature.getBoundingClientRect?.();if(!area||!box)return;
        miniPosition.x=miniClamp(miniPosition.x,4,area.width-box.width-4);
        miniature.style.left=miniPosition.x+'px';
        if(miniPosition.bottom!==undefined){
          miniPosition.bottom=miniClamp(miniPosition.bottom,4,area.height-box.height-reserved);
          miniature.style.top='auto';
          miniature.style.bottom=miniPosition.bottom+'px';
        }else{
          miniPosition.y=miniClamp(miniPosition.y,reserved,area.height-box.height-4);
          miniature.style.top=miniPosition.y+'px';
          miniature.style.bottom='auto';
        }
      }
      function syncMiniatureSize(){const expanded=!miniBody.hidden,maximized=miniMaximized&&expanded,changed=miniature.classList.contains('maximized')!==maximized;miniature.classList.toggle('maximized',maximized);miniTools.hidden=!expanded;miniMinimize.textContent=expanded?'−':'+';miniMinimize.setAttribute('aria-expanded',String(expanded));miniMinimize.setAttribute('aria-label',expanded?'Minimize sheet tree':'Expand sheet tree');miniMaximize.textContent=maximized?'Restore':'Maximize';miniMaximize.setAttribute('aria-label',maximized?'Restore sheet tree size':'Maximize sheet tree');miniMaximize.title=maximized?'Restore small sheet tree':'Enlarge sheet tree to the drawing pane';miniMaximize.setAttribute('aria-pressed',String(maximized));miniMaximize.setAttribute('data-icon',maximized?'restore':'maximize');globalThis.KiCadUIIcons?.decorate?.(miniMaximize);positionMiniature();if(changed)onMiniModeChange?.();}
      function paintMiniView(){if(!miniSVG||!miniView)return;miniSVG.setAttribute('viewBox',`${miniView.x} ${miniView.y} ${miniView.w} ${miniView.h}`);miniScale.textContent=Math.round(miniFitBox.w/miniView.w*100)+'%';}
      function zoomMini(factor,point){if(!miniView||!miniFitBox)return;const scale=miniClamp(miniFitBox.w/miniView.w*factor,.5,Math.max(12,miniFitBox.w/720*12)),w=miniFitBox.w/scale,h=miniView.h*w/miniView.w,at=point||{x:miniView.x+miniView.w/2,y:miniView.y+miniView.h/2};miniView={x:at.x-(at.x-miniView.x)/miniView.w*w,y:at.y-(at.y-miniView.y)/miniView.h*h,w,h};paintMiniView();}
      function miniPoint(event){const box=miniSVG?.getBoundingClientRect?.();if(!box||!miniView||!box.width||!box.height)return null;const scale=Math.min(box.width/miniView.w,box.height/miniView.h),left=box.left+(box.width-miniView.w*scale)/2,top=box.top+(box.height-miniView.h*scale)/2;return{x:miniView.x+(event.clientX-left)/scale,y:miniView.y+(event.clientY-top)/scale,scale};}
      miniZoomOut.className=miniZoomIn.className='icon-only';miniZoomOut.onclick=()=>zoomMini(1/1.25);miniZoomIn.onclick=()=>zoomMini(1.25);miniFit.onclick=()=>{if(miniFitBox){miniView={...miniFitBox};paintMiniView();}};
      miniHeading.tabIndex=0;miniHeading.setAttribute('aria-label','Sheet tree position; drag or use arrow keys to move');miniHeading.title='Drag to float / move · focus this header and use arrow keys';
      miniHeading.addEventListener?.('contextmenu',event=>event.preventDefault());
      miniHeading.addEventListener('pointerdown',event=>{if(miniMaximized||(event.button!==0&&event.button!==2)||event.target?.closest?.('button'))return;const area=host.getBoundingClientRect?.(),box=miniature.getBoundingClientRect?.();if(!area||!box)return;miniMove={id:event.pointerId,x:event.clientX,y:event.clientY,left:box.left-area.left,top:box.top-area.top,wasDocked:!miniFloating&&canDockLeft()};try{miniHeading.setPointerCapture?.(event.pointerId);}catch{}event.preventDefault();event.stopPropagation();});
      miniHeading.addEventListener('pointermove',event=>{if(!miniMove||event.pointerId!==miniMove.id)return;const dx=event.clientX-miniMove.x,dy=event.clientY-miniMove.y;if(miniMove.wasDocked){if(Math.hypot(dx,dy)<6)return;miniMove.wasDocked=false;miniFloating=true;const area=host.getBoundingClientRect?.();miniMove.left=Math.max(8,event.clientX-(area?.left||0)-120);miniMove.top=Math.max(8,event.clientY-(area?.top||0)-14);miniMove.x=event.clientX;miniMove.y=event.clientY;}miniPosition={x:miniMove.left+event.clientX-miniMove.x,y:miniMove.top+event.clientY-miniMove.y};positionMiniature();event.preventDefault();event.stopPropagation();});
      const endMiniMove=()=>{miniMove=null;};miniHeading.addEventListener('pointerup',endMiniMove);miniHeading.addEventListener('pointercancel',endMiniMove);
      miniHeading.addEventListener('keydown',event=>{if(event.target!==miniHeading||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)||miniMaximized)return;if(!miniFloating&&canDockLeft()){miniFloating=true;miniPosition={x:12,y:12};}const area=host.getBoundingClientRect?.(),box=miniature.getBoundingClientRect?.();if(!area||!box)return;const step=event.shiftKey?32:12;miniPosition={x:box.left-area.left+({'ArrowLeft':-step,'ArrowRight':step}[event.key]||0),y:box.top-area.top+({'ArrowUp':-step,'ArrowDown':step}[event.key]||0)};positionMiniature();event.preventDefault();event.stopPropagation();});
      let miniKeyTimer=null;
      function cancelMiniatureShortcut(){clearTimeout(miniKeyTimer);miniKeyTimer=null;}
      function miniatureShortcut(){
        if(miniKeyTimer!==null){
          cancelMiniatureShortcut();
          miniMaximized=miniature.hidden||miniBody.hidden||!miniMaximized;
          miniature.hidden=miniBody.hidden=false;
          syncMiniatureSize();
          return;
        }
        miniKeyTimer=setTimeout(()=>{
          miniKeyTimer=null;
          miniature.hidden=!miniature.hidden&&!miniBody.hidden&&!miniMaximized;
          miniBody.hidden=miniMaximized=false;
          syncMiniatureSize();
        },300);
      }
      miniMinimize.className=miniFloat.className=miniMaximize.className=miniClose.className='icon-only';
      miniFloat.onclick=()=>{
        cancelMiniatureShortcut();
        miniFloating=miniature.classList.contains('is-docked');
        if(!miniFloating){
          if(!canDockLeft())openSheetsPanel?.click();
          miniPosition=null;
        }
        miniMaximized=miniBody.hidden=false;
        syncMiniatureSize();
      };
      miniMaximize.id='maximizeSheetTree';miniMaximize.onclick=()=>{cancelMiniatureShortcut();miniMaximized=miniBody.hidden||!miniMaximized;miniBody.hidden=false;syncMiniatureSize();miniFit.onclick();};
      miniMinimize.onclick=()=>{
        cancelMiniatureShortcut();
        if(!miniBody.hidden&&miniPosition&&!miniMaximized&&!miniature.classList.contains("is-docked")){
          const area=host.getBoundingClientRect(),box=miniature.getBoundingClientRect();
          const isInBottomHalf=box.top+box.height/2>=area.top+area.height/2;
          miniPosition={x:box.left-area.left,...(isInBottomHalf?{bottom:area.bottom-box.bottom}:{y:box.top-area.top})};
        }
        miniBody.hidden=!miniBody.hidden;
        syncMiniatureSize();
      };
      miniClose.onclick=()=>{cancelMiniatureShortcut();miniature.hidden=true;syncMiniatureHost();};
      const showMinimap=()=>{cancelMiniatureShortcut();miniature.hidden=false;miniBody.hidden=false;syncMiniatureSize();};
      if(reopenLeftBtn)reopenLeftBtn.onclick=()=>{
        cancelMiniatureShortcut();
        const visible=!miniature.hidden&&!miniBody.hidden;
        miniature.hidden=visible;
        miniBody.hidden=miniMaximized=false;
        syncMiniatureSize();
      };
      miniShow.id='showSheetTree';miniShow.textContent='Show sheet tree';miniShow.title='M toggles the sheet tree. Press M twice quickly to maximize or restore it.';miniShow.onclick=()=>{showMinimap();if(!hasWorkspaceChrome)$('viewerSettings').hidden=true;};$('viewerSettings')?.append(miniShow);syncMiniatureSize();
      const miniMeasure=document.createElement('canvas').getContext?.('2d');if(miniMeasure)miniMeasure.font='750 18px system-ui, sans-serif';
      const miniTextWidth=(text,font='750 18px system-ui, sans-serif')=>{if(miniMeasure){miniMeasure.font=font;return miniMeasure.measureText(text).width;}const scale=font.includes('11px')?.62:font.includes('13px')?.72:font.includes('14.5px')?.82:font.includes('15px')?.85:1;return Array.from(text).reduce((width,char)=>width+(/[^\u0000-ÿ]/.test(char)?18:11)*scale,0);};
      function miniElide(text,width,font){const chars=Array.from(text);if(miniTextWidth(text,font)<=width)return text;const candidate=keep=>chars.slice(0,Math.ceil(keep/2)).join('')+'…'+(Math.floor(keep/2)?chars.slice(-Math.floor(keep/2)).join(''):'');let low=0,high=chars.length;while(low<high){const keep=Math.ceil((low+high)/2);if(miniTextWidth(candidate(keep),font)<=width)low=keep;else high=keep-1;}return candidate(low);}
      function miniLabelLines(page,padRight=28,font='750 18px system-ui, sans-serif'){const text=String(page.label||page.path).replace(/.(?:kicad_sch|sch|schdoc|kicad_pcb|pcbdoc)$/i,'').trim(),width=page.w-padRight;if(miniTextWidth(text,font)<=width)return [text];const chars=Array.from(text);let end=0;while(end<chars.length&&miniTextWidth(chars.slice(0,end+1).join(''),font)<=width)end++;end=Math.max(1,end);const prefix=chars.slice(0,end).join(''),breakAt=Math.max(prefix.lastIndexOf(' '),prefix.lastIndexOf('/'),prefix.lastIndexOf('_'),prefix.lastIndexOf('-'));if(breakAt>=end/2)end=breakAt+1;return [chars.slice(0,end).join('').trim(),miniElide(chars.slice(end).join('').trim(),width,font)];}

      function analyzeHierarchy(baseEntries){
        const inst=new Map(),dups=new Set();
        baseEntries.forEach((entry,index)=>{for(const p of entry.placements||[]){if(typeof p?.id!=='string')continue;if(inst.has(p.id))dups.add(p.id);else inst.set(p.id,{p,index});}});
        const parents=baseEntries.map(()=>new Set()),children=baseEntries.map(()=>new Set());
        for(const {p,index}of inst.values()){
          if(p.unresolved||dups.has(p.id)||p.parentId==null)continue;
          const seen=new Set([p.id]);let anc=p,ok=true;
          while(anc.parentId!=null){const par=inst.get(anc.parentId);if(!par||dups.has(anc.parentId)||par.p.unresolved||seen.has(anc.parentId)){ok=false;break;}seen.add(anc.parentId);anc=par.p;}
          const par=inst.get(p.parentId);
          if(ok&&par.index!==index){parents[index].add(par.index);children[par.index].add(index);}
        }
        const cmp=(a,b)=>String(baseEntries[a].path).localeCompare(String(baseEntries[b].path),'en');
        const pending=parents.map(s=>s.size),depth=baseEntries.map(()=>0),queue=baseEntries.map((_,i)=>i).filter(i=>!pending[i]).sort(cmp),order=[];
        for(let c=0;c<queue.length;c++){const idx=queue[c];order.push(idx);for(const ch of [...children[idx]].sort(cmp)){depth[ch]=Math.max(depth[ch],depth[idx]+1);if(!--pending[ch])queue.push(ch);}}
        const resolved=new Set(order),tree=baseEntries.map(()=>[]),primaryParent=baseEntries.map(()=>null);
        for(const idx of order){const cands=[...parents[idx]].filter(p=>resolved.has(p)).sort((a,b)=>depth[b]-depth[a]||cmp(a,b));if(cands.length){primaryParent[idx]=cands[0];tree[cands[0]].push(idx);}}
        baseEntries.forEach((_,idx)=>{if(!resolved.has(idx))depth[idx]=0;});
        const maxDepth=baseEntries.length?Math.max(0,...depth):0;
        const subtreeCounts=baseEntries.map(()=>0);
        for(const idx of [...order].reverse()){subtreeCounts[idx]=tree[idx].reduce((sum,ch)=>sum+1+subtreeCounts[ch],0);}
        const hasWideParent=tree.some(ch=>ch.length>2);
        return {depth,maxDepth,tree,primaryParent,subtreeCounts,hasWideParent};
      }

      function buildFoldedEntries(baseEntries,meta,activeFile){
        const {depth,tree,primaryParent}=meta;
        const activeIdx=baseEntries.findIndex(e=>e.path===activeFile);
        const activeBranch=new Set();
        for(let cur=activeIdx;cur!=null&&cur>=0;cur=primaryParent[cur])activeBranch.add(cur);
        const keepOnWide=activeBranch;
        const isFolded=new Array(baseEntries.length).fill(false);
        const foldCause=new Array(baseEntries.length).fill(null);
        const visit=(idx,inheritedCause)=>{
          let cause=inheritedCause;
          if(!cause&&depth[idx]>=1){
            const p=primaryParent[idx];
            if(foldedLevels.has(depth[idx])&&!activeBranch.has(idx))cause={kind:'level',level:depth[idx]};
            else if(p!=null&&foldedParents.has(baseEntries[p].path))cause={kind:'parent',parentIdx:p};
            else if(p!=null&&compactWideSiblings&&tree[p].length>2&&!expandedSiblingGroups.has(baseEntries[p].path)&&!keepOnWide.has(idx)){
              if(keepOnWide.size&&tree[p].some(sib=>keepOnWide.has(sib)))cause={kind:'wide',parentIdx:p};
              else if(tree[p].indexOf(idx)>=2)cause={kind:'wide',parentIdx:p};
            }
          }
          if(cause){isFolded[idx]=true;foldCause[idx]=cause;}
          for(const ch of tree[idx])visit(ch,cause);
        };
        baseEntries.forEach((_,idx)=>{if(primaryParent[idx]==null)visit(idx,null);});

        const out=[];
        const stubGroups=new Map();
        baseEntries.forEach((entry,idx)=>{
          if(!isFolded[idx]){
            out.push({...entry,hierarchyDepth:depth[idx]});
            return;
          }
          let anc=primaryParent[idx];
          while(anc!=null&&isFolded[anc])anc=primaryParent[anc];
          const ancKey=anc!=null?baseEntries[anc].path:'__root__';
          const key=JSON.stringify([ancKey,depth[idx]]);
          if(!stubGroups.has(key)){
            stubGroups.set(key,{ancIdx:anc,ancKey,levelDepth:depth[idx],items:[],cause:foldCause[idx],causes:new Map()});
          }
          const group=stubGroups.get(key),cause=foldCause[idx];
          group.items.push({entry,idx});
          group.causes.set(JSON.stringify(cause),cause);
        });

        const sortedStubs=[...stubGroups.values()].sort((a,b)=>a.levelDepth-b.levelDepth||a.ancKey.localeCompare(b.ancKey));
        const stubPlacementByGroup=new Map();
        for(const group of sortedStubs){
          const prevKey=JSON.stringify([group.ancKey,group.levelDepth-1]);
          const parentPlacementId=stubPlacementByGroup.get(prevKey)||(group.ancIdx!=null?baseEntries[group.ancIdx].placements?.[0]?.id:null)||null;
          const stubPath=`__folded__:${group.ancKey}:L${group.levelDepth+1}`;
          const stubPlacementId=`__folded_inst__:${group.ancKey}:L${group.levelDepth+1}`;
          stubPlacementByGroup.set(JSON.stringify([group.ancKey,group.levelDepth]),stubPlacementId);
          const count=group.items.length;
          const levelNum=group.levelDepth+1;
          const label=group.cause?.kind==='wide'?(`+${count} sheet${count===1?'':'s'} · L${levelNum}`):(`L${levelNum} · ${count} sheet${count===1?'':'s'}`);
          const foldedPaths=group.items.map(({entry})=>entry.label||entry.path);
          const preview=foldedPaths.slice(0,2).join(' · ')+(count>2?' …':'');
          const foldedMemberPaths=group.items.map(({entry})=>entry.path);
          out.push({
            path:stubPath,
            label,
            miniatureCard:true,
            isFoldedStub:true,
            stubLevel:levelNum,
            foldedCount:count,
            foldedPaths,
            foldedSheetPath:group.items[0].entry.path,
            preview,
            foldCauses:[...group.causes.values()],
            foldedMemberPaths,
            hierarchyDepth:group.levelDepth,
            instanceCount:1,
            placements:parentPlacementId?[{id:stubPlacementId,path:stubPath,parentId:parentPlacementId}]:[{id:stubPlacementId,path:stubPath,parentId:null}],
            design:{page:{width:192,height:64},primitives:[]},
            groups:[]
          });
        }
        return out;
      }

      const miniGradients=new WeakMap();
      let gradientIndex=0;
      function miniPathHighlighted(path){
        const s=workspace.overviewSelection?.(path);
        return Boolean(s?.netIds?.length||s?.uuids?.length||s?.partNames?.length);
      }
      function applyMiniNodeHighlight(node,paths,highlighted){
        if(!node?.style?.setProperty)return;
        const names=new Set(),palette=globalThis.KiCadSheetHierarchyLinks?.netColor;
        if(highlighted&&palette)for(const path of paths){
          const selection=workspace.overviewSelection?.(path);
          for(const name of selection?.netNames||[])names.add('net:'+name);
          for(const ref of selection?.partNames||[])names.add('part:'+ref);
        }
        const colors=Array.from(names,key=>palette(key.slice(key.indexOf(':')+1),preferences.uiTheme!=='light'));
        let gradient=miniGradients.get(node),paint=colors[0];
        if(colors.length>1){
          if(!gradient){
            gradient=document.createElementNS('http://www.w3.org/2000/svg','linearGradient');
            gradient.setAttribute('id','sheetHighlight'+(++gradientIndex));
            miniDefs.append(gradient);miniGradients.set(node,gradient);
          }
          // Paired stops give each selected item an equally wide, solid band.
          const stops=[];
          colors.forEach((color,index)=>{
            for(const offset of [index,index+1]){
              const stop=document.createElementNS('http://www.w3.org/2000/svg','stop');
              stop.setAttribute('offset',offset/colors.length);stop.setAttribute('stop-color',color);stops.push(stop);
            }
          });
          gradient.replaceChildren(...stops);
          paint='url(#'+gradient.getAttribute('id')+')';
        }else if(gradient){
          gradient.remove();miniGradients.delete(node);
        }
        if(paint){
          node.style.setProperty('--mini-net-border',paint);
          node.style.setProperty('--mini-net-fill',paint);
          node.style.setProperty('--mini-net-text','var(--text, #eaedf1)');
        }else{
          node.style.removeProperty?.('--mini-net-border');
          node.style.removeProperty?.('--mini-net-fill');
          node.style.removeProperty?.('--mini-net-text');
        }
      }
      let miniDefs;
      const renderMiniature=(opts={})=>{
        const focusAfterFold=path=>miniView&&miniFitBox&&miniView.w<miniFitBox.w
          ?{focusPath:path}
          :{fit:true};
        const activeFile=currentFile();
        const activeInstPath=sheetInstances.get(activeFile)||'';
        const hasBulkActions=typeof workspace.selectBlockItems==='function';
        const baseEntries=(workspace.overviewSheets?.()||[]).filter(entry=>entry.sheet).map(entry=>{
          const path=entry.sheet.path;
          const occurrences=entry.placements||[];
          const isExp=occurrences.length>1&&expandedInstances.has(path);
          const shownCount=isExp?Math.min(32,occurrences.length)+(occurrences.length>32?1:0):0;
          const cardW=isExp?236:192;
          const cardH=isExp?(64+10+shownCount*30+8):64;
          return {
            path,
            label:entry.sheet.label||path,
            miniatureCard:true,
            instanceCount:entry.instanceCount,
            placements:occurrences,
            isExpandedInstances:isExp,
            design:{page:{width:cardW,height:cardH},primitives:[]},
            groups:[]
          };
        });
        const sharedEntry=baseEntries.find(entry=>entry.path===sharedBlock?.path);
        const activeEntry=baseEntries.find(entry=>entry.path===activeFile);
        const blockEntry=sharedEntry||activeEntry||baseEntries[0];
        selectedBlockPath=blockEntry?.path||null;
        selectedBlockOccurrence=sharedEntry
          ?sharedEntry.placements.find(placement=>placement.id===sharedBlock.occurrenceId||Boolean(sharedBlock.nativePath&&placement.nativePath===sharedBlock.nativePath))||null
          :activeEntry?.placements.find(placement=>activeInstPath&&placement.nativePath===activeInstPath)||null;
        const syncBulkControls=()=>{
          if(!hasBulkActions)return;
          const targetEntry=baseEntries.find(e=>e.path===selectedBlockPath)||baseEntries[0];
          if(!targetEntry){miniBulkBar.hidden=true;return;}
          miniBulkBar.hidden=false;
          const occ=selectedBlockOccurrence&&targetEntry.placements?.some(p=>p.id===selectedBlockOccurrence.id)?selectedBlockOccurrence:null;
          const inv=workspace.getBlockInventory?.(targetEntry.path,occ,{recursive:pcb})||{partCount:0,netCount:0};
          const cleanName=String(occ?.label||targetEntry.label||targetEntry.path).replace(/^[^/]+\.(?:kicad_sch|sch|schdoc)\s*\/\s*/i,'').replace(/\.(?:kicad_sch|sch|schdoc|kicad_pcb|pcbdoc)$/i,'');
          miniBulkParts.textContent=`Parts · ${inv.partCount}`;
          miniBulkParts.disabled=!inv.partCount;
          miniBulkParts.title=`Select all ${inv.partCount} component${inv.partCount===1?'':'s'} in ${cleanName} (Shift+click to add)`;
          miniBulkParts.setAttribute('aria-label',miniBulkParts.title);
          miniBulkParts.onclick=ev=>{ev?.stopPropagation?.();workspace.selectBlockItems?.(targetEntry.path,{target:'parts',occurrence:occ,recursive:pcb,additive:Boolean(ev?.shiftKey||ev?.ctrlKey||ev?.metaKey)});renderMiniature();};
          miniBulkNets.textContent=`Nets · ${inv.netCount}`;
          miniBulkNets.disabled=!inv.netCount;
          miniBulkNets.title=`Select ${inv.netCount} signal net${inv.netCount===1?'':'s'} in ${cleanName} (Shift+click includes ground)`;
          miniBulkNets.setAttribute('aria-label',miniBulkNets.title);
          miniBulkNets.onclick=ev=>{ev?.stopPropagation?.();workspace.selectBlockItems?.(targetEntry.path,{target:'nets',occurrence:occ,recursive:pcb,additive:Boolean(ev?.ctrlKey||ev?.metaKey),includeGround:Boolean(ev?.shiftKey)});renderMiniature();};
        };
        syncBulkControls();
        const meta=analyzeHierarchy(baseEntries);
        const folding=compactWideSiblings||foldedLevels.size>0||foldedParents.size>0;
        const foldStateKey=JSON.stringify([[...foldedParents].sort(),[...foldedLevels].sort(),compactWideSiblings,[...expandedSiblingGroups].sort(),preferences.uiTheme]);
        const sourceKey=JSON.stringify([foldStateKey,folding?selectedBlockPath:null,baseEntries.map(entry=>[entry.path,entry.label,entry.design.page.width,entry.design.page.height,entry.placements.map(p=>[p.id,p.parentId,p.sheetPosition?.x,p.sheetPosition?.y])])]);
        if(miniSVG&&miniSourceKey===sourceKey&&!opts.force){
          if(opts.fit)miniFit.onclick();
          for(const [path,node]of miniNodes){
            const isCur=path===selectedBlockPath,isHi=miniPathHighlighted(path);
            node.classList.toggle('highlighted',isHi);
            applyMiniNodeHighlight(node,[path],isHi);
            node.classList.toggle('current',isCur);
            node.setAttribute('aria-current',isCur?'page':'false');
          }
          for(const [node,paths]of miniFoldedNodes){
            const isHi=paths.some(miniPathHighlighted);
            node.classList.toggle('highlighted',isHi);
            applyMiniNodeHighlight(node,paths,isHi);
          }
          for(const item of miniSVG.querySelectorAll?.('.sheet-tree-instance-item')||[]){
            const itemPath=item.getAttribute('data-sheet-path'),instId=item.getAttribute('data-instance-id');
            const isOccActive=itemPath===selectedBlockPath&&selectedBlockOccurrence?.id===instId;
            item.classList.toggle('active',isOccActive);
          }
          positionMiniature();
          return;
        }
        miniSourceKey=sourceKey;miniNodes.clear();miniFoldedNodes.clear();

        const canFold=meta.maxDepth>=1||meta.hasWideParent;
        const levelCounts=new Map();
        for(const d of meta.depth)levelCounts.set(d,(levelCounts.get(d)||0)+1);
        const activeDepth=meta.depth[baseEntries.findIndex(e=>e.path===selectedBlockPath)]??0;
        miniFoldBar.hidden=!canFold;
        if(canFold){
          const focused=[...miniFoldBar.children].find(button=>button===document.activeElement);
          const focusedLevel=focused?.getAttribute('data-level');
          miniFoldBar.replaceChildren();
          const rootPill=document.createElement('button');
          rootPill.type='button';
          rootPill.className='sheet-tree-level-pill sheet-tree-level-root'+(activeDepth===0?' is-active-level':'');
          rootPill.setAttribute('data-level','1');
          rootPill.textContent='L1'+(levelCounts.get(0)>1?` · ${levelCounts.get(0)}`:'');
          rootPill.setAttribute('aria-pressed','true');
          rootPill.setAttribute('aria-label','Root level 1 (click to fit root level, Shift+click to fold deeper levels)');
          rootPill.title='Level 1 (Root) · click to unfold all, Shift+click to fold deeper levels';
          rootPill.onclick=ev=>{
            if(ev?.shiftKey){for(let d=1;d<=meta.maxDepth;d++)foldedLevels.add(d);}
            else{foldedLevels.clear();foldedParents.clear();compactWideSiblings=false;}
            saveMiniState();renderMiniature({fit:true});
          };
          miniFoldBar.append(rootPill);
          for(let d=1;d<=Math.min(8,meta.maxDepth);d++){
            const pill=document.createElement('button');
            pill.type='button';
            const unfolded=!foldedLevels.has(d);
            const count=levelCounts.get(d)||0;
            pill.className='sheet-tree-level-pill'+(unfolded?'':' is-folded')+(activeDepth===d?' is-active-level':'');
            pill.setAttribute('data-level',String(d+1));
            pill.textContent=`L${d+1}${count?` · ${count}`:''}`;
            pill.setAttribute('aria-pressed',String(unfolded));
            pill.setAttribute('aria-label',(unfolded?'Fold':'Unfold')+' level '+(d+1)+' sheets ('+count+')');
            pill.title=(unfolded?'Fold':'Unfold')+' Level '+(d+1)+' ('+count+' sheet'+(count===1?'':'s')+') · Shift+click to show up to L'+(d+1);
            pill.onclick=ev=>{
              if(ev?.shiftKey){
                for(let k=1;k<=meta.maxDepth;k++){if(k>d)foldedLevels.add(k);else foldedLevels.delete(k);}
              }else{
                if(foldedLevels.has(d))foldedLevels.delete(d);else foldedLevels.add(d);
              }
              saveMiniState();renderMiniature(focusAfterFold(selectedBlockPath));
            };
            miniFoldBar.append(pill);
          }
          const anyFolded=foldedParents.size>0||foldedLevels.size>0||compactWideSiblings;
          const foldBtn=document.createElement('button');
          foldBtn.type='button';
          foldBtn.id='foldSheetTree';
          foldBtn.className='sheet-tree-fold-btn';
          foldBtn.textContent=anyFolded?'Unfold':'Fold';
          foldBtn.setAttribute('aria-pressed',String(anyFolded));
          foldBtn.setAttribute('aria-label',anyFolded?'Unfold all block diagram levels':'Fold large block diagram while keeping levels visible');
          foldBtn.title=anyFolded?'Unfold all branches and levels':'Fold deep levels and wide branches while keeping every level visible';
          foldBtn.onclick=()=>{
            if(anyFolded){
              foldedParents.clear();foldedLevels.clear();expandedSiblingGroups.clear();compactWideSiblings=false;
            }else{
              if(meta.maxDepth>=2){for(let d=2;d<=meta.maxDepth;d++)foldedLevels.add(d);}
              if(meta.hasWideParent)compactWideSiblings=true;
              else if(meta.maxDepth===1)foldedLevels.add(1);
            }
            saveMiniState();
            renderMiniature(focusAfterFold(selectedBlockPath));
          };
          miniFoldBar.append(foldBtn);
          if(focused){
            const next=focusedLevel?[...miniFoldBar.children].find(button=>button.getAttribute('data-level')===focusedLevel):foldBtn;
            next?.focus?.({preventScroll:true});
          }
        }

        const entries=folding?buildFoldedEntries(baseEntries,meta,selectedBlockPath):baseEntries.map((entry,index)=>({...entry,hierarchyDepth:meta.depth[index]}));
        const mini=KiCadReviewWorkspace.composeSheetOverview(entries,[],false),svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
        const hasLevelRail=meta.maxDepth>=1&&mini.pages.length>1;
        const leftPad=hasLevelRail?56:16;
        const width=Math.max(297,...mini.pages.map(page=>page.x+page.w)),height=Math.max(104,...mini.pages.map(page=>page.y+page.h));
        const geometry=JSON.stringify(mini.pages.map(page=>[page.path,page.x,page.y,page.w,page.h]));
        miniFitBox={x:-leftPad,y:-16,w:width+leftPad+16,h:height+32};
        if(opts.fit){
          miniView={...miniFitBox};
        }else if(opts.focusPath&&miniView){
          const targetPage=mini.pages.find(p=>p.path===opts.focusPath);
          if(targetPage){
            const aspect=miniFitBox.w/miniFitBox.h;
            const nw=Math.min(miniFitBox.w,Math.max(miniView.w,targetPage.w+64,(targetPage.h+64)*aspect)),nh=nw/aspect;
            miniView={x:miniClamp(targetPage.x+targetPage.w/2-nw/2,miniFitBox.x,miniFitBox.x+miniFitBox.w-nw),y:miniClamp(targetPage.y+targetPage.h/2-nh/2,miniFitBox.y,miniFitBox.y+miniFitBox.h-nh),w:nw,h:nh};
          }else miniView={...miniFitBox};
        }else if(!miniView||geometry!==miniGeometry){
          miniView={...miniFitBox};
        }
        miniGeometry=geometry;miniSVG=svg;miniPan=null;paintMiniView();svg.setAttribute('width','100%');svg.setAttribute('height','156');svg.setAttribute('aria-label','Project block diagram; drag to pan, wheel or plus/minus to zoom, Home to fit');svg.setAttribute('tabindex','0');
        svg.addEventListener('wheel',event=>{const point=miniPoint(event);if(!point)return;event.preventDefault();event.stopPropagation();const delta=(event.deltaY||0)*(event.deltaMode===1?16:event.deltaMode===2?160:1);zoomMini(Math.exp(-Math.max(-200,Math.min(200,delta))*.003),point);},{passive:false});
        svg.addEventListener?.('contextmenu',event=>event.preventDefault());
        svg.addEventListener('pointerdown',event=>{
          if(event.isPrimary===false||![0,1,2].includes(event.button))return;
          const at=miniPoint(event);
          miniSuppressClick=false;
          if(!at)return;
          miniPan={id:event.pointerId,x:event.clientX,y:event.clientY,view:{...miniView},scale:at.scale,moved:false};
          try{event.target.setPointerCapture?.(event.pointerId);}catch{}
          event.stopPropagation();
          if(event.button!==0)event.preventDefault();
        });
        svg.addEventListener('click',event=>{
          if(!miniSuppressClick)return;
          miniSuppressClick=false;
          event.preventDefault();
          event.stopPropagation();
        },true);
        svg.addEventListener('pointermove',event=>{if(!miniPan||event.pointerId!==miniPan.id)return;const dx=event.clientX-miniPan.x,dy=event.clientY-miniPan.y;if(!miniPan.moved&&Math.hypot(dx,dy)<4)return;miniPan.moved=true;miniSuppressClick=true;try{svg.setPointerCapture?.(event.pointerId);}catch{}miniView={...miniPan.view,x:miniPan.view.x-dx/miniPan.scale,y:miniPan.view.y-dy/miniPan.scale};paintMiniView();event.preventDefault();event.stopPropagation();});
        const endPan=event=>{if(miniPan?.id===event.pointerId)miniPan=null;};
        for(const type of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(type,endPan);
        svg.addEventListener('keydown',event=>{if(event.altKey||event.ctrlKey||event.metaKey||!['+','=','-','0','Home','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();event.stopPropagation();if(event.key==='Home'||event.key==='0')miniFit.onclick();else if(event.key==='+'||event.key==='=')zoomMini(1.25);else if(event.key==='-')zoomMini(1/1.25);else{miniView={...miniView,x:miniView.x+({'ArrowLeft':-.1,'ArrowRight':.1}[event.key]||0)*miniView.w,y:miniView.y+({'ArrowUp':-.1,'ArrowDown':.1}[event.key]||0)*miniView.h};paintMiniView();}});
        const graph=globalThis.KiCadSheetHierarchyLinks?.build(mini.pages,{headingGap:0});
        const defs=document.createElementNS('http://www.w3.org/2000/svg','defs'),arrow=document.createElementNS('http://www.w3.org/2000/svg','marker'),tip=document.createElementNS('http://www.w3.org/2000/svg','path');arrow.setAttribute('id','sheetTreeArrow');arrow.setAttribute('viewBox','0 0 6 6');arrow.setAttribute('refX','6');arrow.setAttribute('refY','3');arrow.setAttribute('markerUnits','userSpaceOnUse');arrow.setAttribute('markerWidth','14');arrow.setAttribute('markerHeight','14');arrow.setAttribute('orient','auto');tip.setAttribute('d','M 0 0 L 6 3 L 0 6 Z');tip.setAttribute('fill','#58a89f');arrow.append(tip);defs.append(arrow);svg.append(defs);miniDefs=defs;

        if(hasLevelRail){
          const levelSpans=new Map();
          mini.pages.forEach((p,idx)=>{
            const lvl=(entries[idx]?.hierarchyDepth||0)+1;
            const span=levelSpans.get(lvl);
            if(!span)levelSpans.set(lvl,{minY:p.y,maxY:p.y+p.h});
            else{span.minY=Math.min(span.minY,p.y);span.maxY=Math.max(span.maxY,p.y+p.h);}
          });
          const railGroup=document.createElementNS('http://www.w3.org/2000/svg','g');
          railGroup.setAttribute('class','sheet-tree-level-rail');
          const sortedLevels=[...levelSpans.entries()].sort((a,b)=>a[0]-b[0]);
          for(let li=0;li<sortedLevels.length;li++){
            const [lvl,span]=sortedLevels[li];
            const d=lvl-1,isFolded=foldedLevels.has(d),isActive=activeDepth===d,count=levelCounts.get(d)||0;
            const midY=(span.minY+span.maxY)/2;
            const band=document.createElementNS('http://www.w3.org/2000/svg','rect');
            band.setAttribute('class','sheet-tree-level-band'+(li%2?' is-alt':'')+(isActive?' is-active-level':''));
            band.setAttribute('x',String(-leftPad+2));band.setAttribute('y',String(span.minY-8));
            band.setAttribute('width',String(width+leftPad+12));band.setAttribute('height',String(span.maxY-span.minY+16));
            band.setAttribute('rx','6');
            railGroup.append(band);
            if(li>0){
              const prevSpan=sortedLevels[li-1][1];
              const divY=(prevSpan.maxY+span.minY)/2;
              const divider=document.createElementNS('http://www.w3.org/2000/svg','line');
              divider.setAttribute('class','sheet-tree-level-divider');
              divider.setAttribute('x1',String(-leftPad+6));divider.setAttribute('x2',String(width+8));
              divider.setAttribute('y1',String(divY));divider.setAttribute('y2',String(divY));
              railGroup.append(divider);
            }
            const badge=document.createElementNS('http://www.w3.org/2000/svg','g');
            badge.setAttribute('class','sheet-tree-level-badge'+(isFolded?' is-folded':'')+(isActive?' is-active-level':'')+(d>=1?' is-toggleable':''));
            const badgeRect=document.createElementNS('http://www.w3.org/2000/svg','rect');
            const badgeText=document.createElementNS('http://www.w3.org/2000/svg','text');
            badgeRect.setAttribute('x','-50');badgeRect.setAttribute('y',String(midY-15));
            badgeRect.setAttribute('width','40');badgeRect.setAttribute('height','30');badgeRect.setAttribute('rx','6');
            badgeText.setAttribute('x','-30');badgeText.setAttribute('y',String(midY-(count>0?2:0)));
            badgeText.textContent='L'+lvl;
            badge.append(badgeRect,badgeText);
            if(count>0){
              const subText=document.createElementNS('http://www.w3.org/2000/svg','text');
              subText.setAttribute('class','sheet-tree-level-count');
              subText.setAttribute('x','-30');subText.setAttribute('y',String(midY+10));
              subText.textContent=isFolded?`+${count}`:`${count}`;
              badge.append(subText);
            }
            if(d>=1){
              badge.style.cursor='pointer';
              badge.addEventListener('click',ev=>{ev.stopPropagation();if(foldedLevels.has(d))foldedLevels.delete(d);else foldedLevels.add(d);saveMiniState();renderMiniature(focusAfterFold(selectedBlockPath));});
            }
            railGroup.append(badge);
          }
          svg.append(railGroup);
        }

        const miniDark=preferences.uiTheme!=='light';
        const priorRoutes=[];
        for(const [index,link]of (graph?.links||[]).entries()){
          const line=document.createElementNS('http://www.w3.org/2000/svg','path'),casing=document.createElementNS('http://www.w3.org/2000/svg','path'),points=link.points||[link.from,{x:link.from.x,y:(link.from.y+link.to.y)/2},{x:link.to.x,y:(link.from.y+link.to.y)/2},link.to];
          const color=globalThis.KiCadSheetHierarchyLinks?.netColor(link.parentPath,miniDark)||(miniDark?'#58a89f':'#08794b');
          const crossings=priorRoutes.filter(route=>route.family!==link.parentPath).map(route=>route.points),d=globalThis.KiCadSheetHierarchyLinks?.crossingPath?.(points,crossings,7,link.tree?24:6)||globalThis.KiCadSheetHierarchyLinks?.pathData?.(points,24)||points.map((point,i)=>`${i?'L':'M'} ${point.x} ${point.y}`).join(' ');priorRoutes.push({family:link.parentPath,points});
          const marker=document.createElementNS('http://www.w3.org/2000/svg','marker'),tip=document.createElementNS('http://www.w3.org/2000/svg','path'),markerId='sheetTreeArrow'+index;for(const [key,value]of Object.entries({id:markerId,viewBox:'0 0 6 6',refX:6,refY:3,markerWidth:7,markerHeight:7,markerUnits:'userSpaceOnUse',orient:'auto'}))marker.setAttribute(key,value);tip.setAttribute('d','M 0 0 L 6 3 L 0 6 Z');tip.setAttribute('fill',color);marker.append(tip);defs.append(marker);
          casing.setAttribute('d',d);casing.setAttribute('class','sheet-tree-miniature-link-casing');line.setAttribute('d',d);line.setAttribute('class','sheet-tree-miniature-link');line.style.stroke=color;line.setAttribute('data-parent-path',link.parentPath);line.setAttribute('marker-end',`url(#${markerId})`);svg.append(casing,line);
        }

        const cardTitleFont='750 18px system-ui, sans-serif';
        const labels=mini.pages.map((page,idx)=>{
          const entry=entries[idx];
          if(entry?.isFoldedStub)return [entry.label];
          const count=entry?.placements?.length||0;
          const padRight=count>1?44:28;
          return miniLabelLines({...page,label:String(page.label||page.path).replace(/.(?:kicad_sch|sch|schdoc|kicad_pcb|pcbdoc)$/i,'')+(count>1?' ×'+count:'')},padRight,cardTitleFont);
        }),labelCounts=new Map();
        for(const [idx,lines]of labels.entries()){
          if(entries[idx]?.isFoldedStub)continue;
          const key=lines.join('\n');labelCounts.set(key,(labelCounts.get(key)||0)+1);
        }

        const triggerBlockSelect=(sheetPath,target,occurrence,ev)=>{
          ev?.stopPropagation?.();
          rememberBlock(sheetPath,occurrence);
          if(opened)close();
          workspace.selectBlockItems?.(sheetPath,{
            target,
            occurrence:occurrence||null,
            recursive:pcb,
            additive:Boolean(ev?.ctrlKey||ev?.metaKey||(target==='parts'&&ev?.shiftKey)),
            includeGround:Boolean(target==='nets'&&ev?.shiftKey)
          });
          renderMiniature();
        };

        for(const [index,page]of mini.pages.entries()){
          const entry=entries[index];
          if(entry?.isFoldedStub){
            for(const off of [6,3]){
              const back=document.createElementNS('http://www.w3.org/2000/svg','rect');
              back.setAttribute('class','sheet-tree-stack-layer');
              back.setAttribute('x',String(page.x+off));back.setAttribute('y',String(page.y+off));
              back.setAttribute('width',String(page.w));back.setAttribute('height',String(page.h));back.setAttribute('rx','7');
              svg.append(back);
            }
            const stub=document.createElementNS('http://www.w3.org/2000/svg','g');
            const rect=document.createElementNS('http://www.w3.org/2000/svg','rect');
            const text=document.createElementNS('http://www.w3.org/2000/svg','text');
            const preview=document.createElementNS('http://www.w3.org/2000/svg','text');
            const chev=document.createElementNS('http://www.w3.org/2000/svg','path');
            const titleEl=document.createElementNS('http://www.w3.org/2000/svg','title');
            const stubHi=entry.foldedMemberPaths.some(miniPathHighlighted);
            stub.setAttribute('class','sheet-tree-folded-level'+(stubHi?' highlighted':''));
            applyMiniNodeHighlight(stub,entry.foldedMemberPaths,stubHi);
            miniFoldedNodes.set(stub,entry.foldedMemberPaths);
            stub.setAttribute('tabindex','0');
            stub.setAttribute('data-folded-level',String(entry.stubLevel));
            stub.setAttribute('role','button');
            stub.setAttribute('aria-expanded','false');
            stub.setAttribute('aria-label',`Unfold ${entry.label}. ${entry.foldedPaths.slice(0,5).join(', ')}`);
            rect.setAttribute('x',String(page.x));rect.setAttribute('y',String(page.y));
            rect.setAttribute('width',String(page.w));rect.setAttribute('height',String(page.h));rect.setAttribute('rx','7');
            text.setAttribute('x',String(page.x+(page.w-18)/2));text.setAttribute('y',String(page.y+page.h/2-10));
            text.textContent=entry.label;
            preview.setAttribute('class','sheet-tree-fold-preview');
            preview.setAttribute('x',String(page.x+(page.w-18)/2));
            preview.setAttribute('y',String(page.y+page.h/2+10));
            preview.textContent=miniElide(entry.preview,page.w-42,'500 13px system-ui, sans-serif');
            const cx=page.x+page.w-18,cy=page.y+page.h/2;
            chev.setAttribute('d',`M ${cx-3} ${cy-5} L ${cx+3} ${cy} L ${cx-3} ${cy+5}`);
            titleEl.textContent=`${entry.label}\nClick to unfold:\n${entry.foldedPaths.slice(0,12).join('\n')}`+(entry.foldedPaths.length>12?`\n+${entry.foldedPaths.length-12} more`:'');
            const unfoldStub=()=>{
              for(const cause of entry.foldCauses){
                if(cause.kind==='level')foldedLevels.delete(cause.level);
                else if(cause.kind==='parent')foldedParents.delete(baseEntries[cause.parentIdx].path);
                else if(cause.kind==='wide')expandedSiblingGroups.add(baseEntries[cause.parentIdx].path);
              }
              saveMiniState();
              const firstSheet=entry.foldedSheetPath;
              renderMiniature(focusAfterFold(firstSheet));
              miniNodes.get(firstSheet)?.focus?.({preventScroll:true});
            };
            stub.onclick=unfoldStub;
            stub.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();unfoldStub();}});
            stub.append(rect,text,preview,chev,titleEl);
            svg.append(stub);
            continue;
          }

          const occurrences=entry?.placements||[];
          const isExp=Boolean(entry?.isExpandedInstances);
          if(occurrences.length>1&&!isExp){
            for(const off of [Math.min(2,occurrences.length-1)*4,4]){
              const back=document.createElementNS('http://www.w3.org/2000/svg','rect');
              back.setAttribute('class','sheet-tree-stack-layer');
              back.setAttribute('x',String(page.x+off));back.setAttribute('y',String(page.y+off));
              back.setAttribute('width',String(page.w));back.setAttribute('height',String(page.h));back.setAttribute('rx','7');
              svg.append(back);
            }
          }

          const node=document.createElementNS('http://www.w3.org/2000/svg','g'),rect=document.createElementNS('http://www.w3.org/2000/svg','rect'),label=document.createElementNS('http://www.w3.org/2000/svg','text'),tooltip=document.createElementNS('http://www.w3.org/2000/svg','title'),selection=workspace.overviewSelection?.(page.path);
          const isCardCurrent=page.path===selectedBlockPath;
          const isCardHighlighted=Boolean(selection?.netIds?.length||selection?.uuids?.length||selection?.partNames?.length);
          miniNodes.set(page.path,node);node.setAttribute('role','button');node.setAttribute('tabindex','0');
          node.setAttribute('aria-label',pcb?`Highlight components in ${page.label}`:occurrences.length>1?`${page.label}: ${occurrences.length} occurrences. ${isExp?'Collapse':'Expand'} listed sheets`:`Go to ${page.label}`);
          if(occurrences.length>1)node.setAttribute('aria-expanded',String(isExp));
          node.setAttribute('data-instance-count',String(occurrences.length));
          node.setAttribute('aria-description',page.path);
          node.setAttribute('aria-current',isCardCurrent?'page':'false');
          node.setAttribute('class','sheet-tree-miniature-node'+(isCardHighlighted?' highlighted':'')+(isCardCurrent?' current':'')+(isExp?' expanded':''));
          applyMiniNodeHighlight(node,[page.path],isCardHighlighted);
          rect.setAttribute('x',page.x);rect.setAttribute('y',page.y);rect.setAttribute('width',page.w);rect.setAttribute('height',page.h);rect.setAttribute('rx','7');
          const headerH=64;
          const padRight=occurrences.length>1?44:24;
          const clip=document.createElementNS('http://www.w3.org/2000/svg','clipPath'),clipRect=document.createElementNS('http://www.w3.org/2000/svg','rect'),clipId='sheetTreeLabel'+index,lines=labels[index];
          clip.setAttribute('id',clipId);
          for(const [key,value]of Object.entries({x:page.x+12,y:page.y+8,width:page.w-padRight,height:headerH-16}))clipRect.setAttribute(key,value);
          clip.append(clipRect);defs.append(clip);label.setAttribute('clip-path',`url(#${clipId})`);
          if(labelCounts.get(lines.join('\n'))>1){const suffix=' · '+(index+1);lines[lines.length-1]=miniElide(lines.at(-1),page.w-padRight-miniTextWidth(suffix,cardTitleFont),cardTitleFont)+suffix;}
          const centerX=occurrences.length>1?page.x+(page.w-24)/2:page.x+page.w/2;
          lines.forEach((text,lineIndex)=>{const span=document.createElementNS('http://www.w3.org/2000/svg','tspan');span.setAttribute('x',centerX);span.setAttribute('y',page.y+headerH/2+(lineIndex-(lines.length-1)/2)*22);span.textContent=text;label.append(span);});
          tooltip.textContent=(page.label===page.path?page.path:page.label+'\n'+page.path)+(occurrences.length>1?'\n'+occurrences.map(p=>p.label).join('\n'):'');

          const navigate=(occurrence,ev)=>{
            if((pcb||ev?.altKey)&&hasBulkActions){
              triggerBlockSelect(page.path,ev?.altKey&&ev?.shiftKey?'nets':'parts',occurrence,ev);
              return;
            }
            if(miniMaximized){miniMaximized=false;syncMiniatureSize();miniFit.onclick();}
            if(occurrence){if(opened)close();workspace.followSheet?.(page.path,undefined,{instancePath:occurrence.nativePath||undefined});return;}
            const target=opened&&composition?.pages.find(p=>p.path===page.path);
            if(target&&overviewView){rememberBlock(page.path,null);renderMiniature();overviewFitted=false;overviewView.viewport.camera.bbox={x:target.x-12,y:target.y-14,w:target.w+24,h:target.h+28};overviewView.draw();}
            else{if(opened)close();workspace.followSheet?.(page.path);}
          };
          const toggleExpandInstances=()=>{
            if(expandedInstances.has(page.path))expandedInstances.delete(page.path);
            else expandedInstances.add(page.path);
            saveMiniState();
            renderMiniature({fit:mini.pages.length<=12,focusPath:mini.pages.length>12?page.path:undefined});
          };
          const onPrimaryActivate=(ev)=>{
            if(pcb||occurrences.length<=1){navigate(null,ev);return;}
            toggleExpandInstances();
          };

          node.onclick=ev=>{if(miniSuppressClick){miniSuppressClick=false;return;}onPrimaryActivate(ev);};
          node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();onPrimaryActivate(event);}});
          node.append(rect,label,tooltip);
          svg.append(node);

          // Down/up expand arrow ONLY on multi-instance expandable blocks; no other blocks carry arrows.
          if(occurrences.length>1){
            const toggleBtn=document.createElementNS('http://www.w3.org/2000/svg','g');
            const toggleRect=document.createElementNS('http://www.w3.org/2000/svg','rect');
            const togglePath=document.createElementNS('http://www.w3.org/2000/svg','path');
            const toggleTitle=document.createElementNS('http://www.w3.org/2000/svg','title');
            const bx=page.x+page.w-30,by=page.y+21;
            toggleBtn.setAttribute('class','sheet-tree-instance-toggle');
            toggleBtn.setAttribute('tabindex','0');
            toggleBtn.setAttribute('data-toggle-instances',page.path);
            toggleBtn.setAttribute('aria-expanded',String(isExp));
            toggleBtn.setAttribute('aria-label',(isExp?'Hide ':'Show ')+occurrences.length+' listed sheets for '+page.label);
            toggleRect.setAttribute('x',String(bx));toggleRect.setAttribute('y',String(by));
            toggleRect.setAttribute('width','22');toggleRect.setAttribute('height','22');toggleRect.setAttribute('rx','5');
            togglePath.setAttribute('d',isExp
              ?`M ${bx+6} ${by+13.5} L ${bx+11} ${by+8.5} L ${bx+16} ${by+13.5}`
              :`M ${bx+6} ${by+8.5} L ${bx+11} ${by+13.5} L ${bx+16} ${by+8.5}`);
            toggleTitle.textContent=(isExp?'Hide listed sheets':'Expand listed sheets')+' ('+occurrences.length+')';
            toggleBtn.onclick=ev=>{ev?.stopPropagation?.();if(miniSuppressClick){miniSuppressClick=false;return;}toggleExpandInstances();};
            toggleBtn.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();toggleExpandInstances();}});
            toggleBtn.append(toggleRect,togglePath,toggleTitle);
            svg.append(toggleBtn);

            if(isExp){
              const divider=document.createElementNS('http://www.w3.org/2000/svg','path');
              divider.setAttribute('class','sheet-tree-instance-divider');
              divider.setAttribute('d',`M ${page.x+10} ${page.y+headerH} H ${page.x+page.w-10}`);
              svg.append(divider);
              const shown=occurrences.slice(0,32);
              shown.forEach((occurrence,occIndex)=>{
                const rowY=page.y+headerH+10+occIndex*30;
                const item=document.createElementNS('http://www.w3.org/2000/svg','g');
                const itemRect=document.createElementNS('http://www.w3.org/2000/svg','rect');
                const itemText=document.createElementNS('http://www.w3.org/2000/svg','text');
                const itemTitle=document.createElementNS('http://www.w3.org/2000/svg','title');
                const isActiveOcc=page.path===selectedBlockPath&&selectedBlockOccurrence?.id===occurrence.id;
                item.setAttribute('class','sheet-tree-instance-item'+(isActiveOcc?' active':''));
                item.setAttribute('tabindex','0');
                item.setAttribute('data-instance-id',occurrence.id);
                item.setAttribute('data-sheet-path',page.path);
                if(occurrence.nativePath)item.setAttribute('data-native-path',occurrence.nativePath);
                item.setAttribute('aria-label',occurrence.label);
                itemRect.setAttribute('x',String(page.x+8));itemRect.setAttribute('y',String(rowY));
                itemRect.setAttribute('width',String(page.w-16));itemRect.setAttribute('height','25');itemRect.setAttribute('rx','5');
                const cleanOcc=String(occurrence.label||occurrence.id||'').replace(/^[^/]+\.(?:kicad_sch|sch|schdoc)\s*\/\s*/i,'');
                const rawOccLabel=`${occIndex+1}. ${cleanOcc}`;
                itemText.setAttribute('x',String(page.x+15));itemText.setAttribute('y',String(rowY+13));
                itemText.textContent=miniElide(rawOccLabel,page.w-32,'550 13px system-ui, sans-serif');
                itemTitle.textContent=occurrence.label||occurrence.id;
                const pickOcc=ev=>{ev?.stopPropagation?.();navigate(occurrence,ev);};
                item.onclick=ev=>{if(miniSuppressClick){miniSuppressClick=false;return;}pickOcc(ev);};
                item.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();pickOcc(ev);}});
                item.append(itemRect,itemText,itemTitle);
                svg.append(item);
              });
              if(occurrences.length>shown.length){
                const moreY=page.y+headerH+10+shown.length*30;
                const moreText=document.createElementNS('http://www.w3.org/2000/svg','text');
                moreText.setAttribute('x',String(page.x+page.w/2));moreText.setAttribute('y',String(moreY+14));
                moreText.setAttribute('class','sheet-tree-level-rail');
                moreText.textContent=`+${occurrences.length-shown.length} more instances`;
                svg.append(moreText);
              }
            }
          }
        }
        miniBody.replaceChildren();miniBody.append(svg);
        positionMiniature();
      };
      const onMiniState=event=>{
        if(!event.newValue||event.key!==miniStateKey||event.storageArea!==sessionStorage)return;
        readMiniState(event.newValue);
        renderMiniature();
      };
      if(miniStateKey)addEventListener('storage',onMiniState);
      onMiniModeChange=()=>renderMiniature();
      renderMiniature();

      if(pcb&&typeof workspace.setCompanionSchematic==='function'){
        void (async()=>{
          try{
            const inlineSch=files.filter(f=>/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path));
            const schFiles=inlineSch.length?inlineSch:await probeFiles('schematic');
            if(disposed||!Array.isArray(schFiles)||!schFiles.length)return;
            const schSnap=KiCadDesignDiff.prepareProject(schFiles,{forConnectivity:true});
            const schModel=KiCadDesignModel.buildProject(schFiles,null,schSnap,{forConnectivity:true});
            const schNets=globalThis.KiCadNetModel?.build(schFiles,new Map(),schSnap)||{nets:[],warnings:[]};
            if(disposed)return;
            workspace.setCompanionSchematic({files:schFiles,model:schModel,netModel:schNets});
            renderMiniature({fit:true,force:true});
          }catch{}
        })();
      }

      if(!pcb){
        overviewOrigin=hit=>{
          const page=composition?.pages.find(page=>page.path===hit.sourcePath);
          if(!page||!overviewPointer)return null;
          const rect=overviewView.canvas.getBoundingClientRect();
          const at=overviewView.viewport.camera.screen_to_world({x:overviewPointer.x-rect.left,y:overviewPointer.y-rect.top});
          return at.x>=page.x&&at.x<=page.x+page.w&&at.y>=page.y&&at.y<=page.y+page.h?{x:at.x-page.x,y:at.y-page.y}:null;
        };
        rebuild=async()=>{
          const generation=++ticket,allEntries=workspace.overviewSheets(),entries=allEntries.filter(entry=>entry.sheet);
          for(const {sheet} of entries){
            if(!designs.has(sheet.path)){await new Promise(resolve=>setTimeout(resolve,0));if(!opened||generation!==ticket)return;}
            buildSheet(sheet.path);
          }
          const projectNets=workspace.overviewNetworks();
          const selections=new Map(entries.map(({sheet})=>[sheet.path,workspace.overviewSelection(sheet.path)]));
          const active=[...selections.values()].some(selection=>selection.netActive),focused=connectedOnly&&active;
          const limits=[...selections.values()].flatMap(selection=>selection.limits||[]);
          const links=workspace.overviewNetLinks?.()||[],linkedPlacements=new Map();
          if(focused)for(const {from,to} of links){
            if(!selections.has(from.path)||!selections.has(to.path))continue;
            for(const {path,instanceId} of [from,to]){
              if(!linkedPlacements.has(path))linkedPlacements.set(path,new Set());
              if(instanceId)linkedPlacements.get(path).add(instanceId);
            }
          }
          const shown=focused?entries.filter(({sheet})=>linkedPlacements.size?linkedPlacements.has(sheet.path):selections.get(sheet.path).netIds.length):entries,rendered=[];
          title.textContent=focused?'Highlighted net sheets':'All sheets';
          help.textContent=(focused?(linkedPlacements.size?'Connected sheets only · ':'No intersheet links for the highlighted nets · '):'All loaded sheets · ')+'Pan and zoom · select a net · double-click/tap a sheet to enter'+(shown.some(e=>e.instanceCount>1)?' · Choose a placement in Repeated sheets.':'')+(entries.some(e=>e.instanceTruncated)?' · Instance counts capped at 4,096 placements.':'')+(limits.length?' · '+[...new Set(limits)].join(' '):'');
          for(const entry of shown){
            if(!opened||generation!==ticket)return;
            const path=entry.sheet.path,design=designs.get(path),selection=selections.get(path);
            const nets=projectNets.filter(net=>net.path===path);
            const linked=linkedPlacements.get(path),connectedInstances=linked?.size?linked:new Set(selection.instanceIds||[]);
            const placements=(entry.placements||[]).filter(p=>!focused||!connectedInstances.size||connectedInstances.has(p.id));
            let front=placements.find(p=>p.id===frontInstances.get(path))||placements[0];const signature=JSON.stringify(selection.instanceIds||[]);if(active&&signature!==frontSelections.get(path)&&selection.instanceIds?.length&&!selection.instanceIds.includes(front?.id))front=placements.find(p=>selection.instanceIds.includes(p.id))||front;frontSelections.set(path,signature);if(front)frontInstances.set(path,front.id);
            rendered.push({path,hierarchyDepth:(entry.placements||[]).reduce((deepest,p)=>Math.max(deepest,p.depth||0),0),label:entry.instanceCount>1?path:(entry.sheet.label||path),instanceCount:placements.length||entry.instanceCount,totalInstanceCount:entry.instanceCount,instances:placements.map(p=>p.label),placements:front?[front,...placements.filter(p=>p!==front)]:placements,instanceId:front?.id,instanceLabel:entry.instanceCount>1?front?.label:null,design,groups:KiCadReviewWorkspace.sheetPageHighlights(nets,workspace.overviewSelection(path,front?.id),design,path)});
          }
          if(!opened||generation!==ticket)return;
          const repeated=rendered.filter(entry=>entry.totalInstanceCount>1);stacks.hidden=!repeated.length;
          const signature=JSON.stringify(repeated.map(entry=>[entry.path,entry.totalInstanceCount,entry.placements.map(p=>[p.id,p.label]).sort((a,b)=>a[0].localeCompare(b[0]))]));
          if(signature!==stackSignature){stackSignature=signature;stackList.replaceChildren();stackButtons.length=0;for(const entry of repeated){const group=document.createElement('section'),name=document.createElement('strong');name.textContent=`${entry.path} · ${entry.totalInstanceCount} instances`;group.append(name);const placements=[...entry.placements].sort((a,b)=>String(a.label||a.id).localeCompare(String(b.label||b.id)));for(const placement of placements.slice(0,256)){const choice=document.createElement('button');choice.type='button';choice.textContent=placement.label;choice.onclick=()=>{frontInstances.set(entry.path,placement.id);return rebuild();};group.append(choice);stackButtons.push({choice,path:entry.path,id:placement.id});}if(placements.length>256){const note=document.createElement('p');note.textContent='First 256 placements shown.';group.append(note);}stackList.append(group);}}
          for(const {choice,path,id}of stackButtons)choice.setAttribute('aria-pressed',String(frontInstances.get(path)===id));
          const previous=composition;
          if(previous&&(previous.pages.length!==rendered.length||previous.pages.some((page,i)=>page.path!==rendered[i].path)))refitNext=true;
          composition=KiCadReviewWorkspace.refreshSheetOverview(composition,rendered,links,dark);
          if(composition!==previous||!hierarchyGraph)hierarchyGraph=globalThis.KiCadSheetHierarchyLinks?.build(composition.pages,{headingGap:7})||null;
          renderMiniature();
          const missingTargets=allEntries.filter(entry=>entry.unavailable).length;
          help.textContent+=(hierarchyGraph?' · Arrows show sheet hierarchy.':' · Hierarchy links unavailable.')+' Coloured arrows show highlighted net flow.'+
            (hierarchyGraph&&!hierarchyGraph.links.length&&shown.length>1?' No resolved parent → child link among shown sheets.':'')+
            (missingTargets?` · ${missingTargets} unloaded child target${missingTargets===1?'':'s'} omitted.`:'')+
            (hierarchyGraph?.unresolved?` · ${hierarchyGraph.unresolved} unresolved placement${hierarchyGraph.unresolved===1?'':'s'} omitted.`:'')+
            (hierarchyGraph?.omitted?` · ${hierarchyGraph.omitted} hierarchy links omitted by routing/display limits.`:'')+(composition.routing?.omitted?` · ${composition.routing.omitted} net links omitted by routing limits.`:'')+(composition.routing?.unresolved?` · ${composition.routing.unresolved} net links lack a saved endpoint and are omitted.`:'');
          if(!overviewView){
            overviewView=KiCadOwnedCanvas.mount(surface,{dark,pcb:false,acceleration:'off',showTerminalNumbers:canvas.showTerminalNumbers});overviewView.canvas.addEventListener('wheel',()=>{overviewFitted=false;},{passive:true});overviewView.canvas.addEventListener('pointerdown',event=>{if(event.button===1||event.button===2)overviewFitted=false;});
            const baseDraw=overviewView.draw.bind(overviewView);overviewView.draw=()=>{
              baseDraw();if(!composition)return;const ctx=overviewView.ctx;if(!ctx)return;
              if(hierarchyToggle.getAttribute('aria-pressed')==='true')globalThis.KiCadSheetHierarchyLinks?.drawGuides(overviewView,hierarchyGraph,overviewView.dark,composition.airwires.length>0);
              if(netLinksToggle.getAttribute('aria-pressed')==='true'){if(globalThis.KiCadSheetHierarchyLinks)KiCadSheetHierarchyLinks.draw(overviewView,{links:composition.airwires},dark,{color:dark?'#edc14b':'#926900',kind:'net',opacity:.9});else for(const wire of composition.airwires)overviewView.paint(wire);}
            };
            overviewView.canvas.addEventListener('pointermove',event=>{overviewPointer={x:event.clientX,y:event.clientY};const rect=overviewView.canvas.getBoundingClientRect(),at=overviewView.viewport.camera.screen_to_world({x:event.clientX-rect.left,y:event.clientY-rect.top}),page=composition?.pages.find(page=>at.x>=page.x&&at.x<=page.x+page.w&&at.y>=page.y-32&&at.y<=page.y+page.h);overviewView.canvas.title=page?`${page.label}\n${page.path}${page.instanceCount>1?'\n'+page.instanceCount+' instances':''}`:'';});
            overviewView.canvas.addEventListener('click',event=>{overviewPointer={x:event.clientX,y:event.clientY};},true);
            overviewView.addEventListener('kicad:select',event=>{const hit=overviewView.selected;if(hit?.sourcePath&&hit.uuid){const netLike=['wire','junction','pin','label','global_label','hierarchical_label','sheet-pin'].includes(hit.kind),objectOnly=event.detail?.individual||['part','pin'].includes($('selectionMode').value);if(!objectOnly&&($('selectionMode').value==='net'||netLike)&&workspace.selectOverviewNet?.(hit.sourcePath,hit.uuid,hit.sourceInstanceId,event.detail?.multi||$('multiHighlight').checked,overviewOrigin(hit)))return;workspace.selectOverviewObject?.(hit.sourcePath,hit.uuid);}});
            overviewView.canvas.addEventListener('dblclick',event=>{
              const rect=overviewView.canvas.getBoundingClientRect(),at=overviewView.viewport.camera.screen_to_world({x:event.clientX-rect.left,y:event.clientY-rect.top});
              const page=composition.pages.find(p=>at.x>=p.x&&at.x<=p.x+p.w&&at.y>=p.y&&at.y<=p.y+page.h);
              if(page){
                const placement=page.placements.find(p=>p.id===page.instanceId);
                close();workspace.followSheet(page.path,undefined,placement?.nativePath?{instancePath:placement.nativePath}:undefined);
              }
            });
          }
          overviewView.dark=dark;overviewView.showTerminalNumbers=canvas.showTerminalNumbers;
          if(overviewView.design!==composition.design){const c=overviewView.viewport.camera,saved=previous&&!refitNext?{x:c.center.x,y:c.center.y,zoom:c.zoom,flipped:c.flipped,quarterTurns:c.quarterTurns}:null;overviewView.setDocument(composition.design,'all-sheets');if(saved){c.center.x=saved.x;c.center.y=saved.y;c.zoom=saved.zoom;c.flipped=saved.flipped;c.quarterTurns=saved.quarterTurns;}}
          overviewView.paperVisible=false;overviewView.setNetHighlights(composition.highlighted.length?[{primitives:composition.highlighted}]:[],{mode:'bright'});
          if(refitNext||!previous)fitOverview();else overviewView.draw();refitNext=false;workspace.syncHighlightFitAvailability?.(Boolean(composition.highlighted.length));
        };
        close=()=>{if(!opened)return;opened=false;ticket++;gallery.hidden=true;canvas.canvas.hidden=false;overviewView?.dispose();overviewView=null;composition=null;hierarchyGraph=null;toggle.setAttribute('aria-pressed','false');workspace.syncHighlightFitAvailability?.();positionMiniature();canvas.resize();canvas.draw();};
        open=()=>{if(opened)return;opened=true;refitNext=true;gallery.hidden=false;canvas.canvas.hidden=true;toggle.setAttribute('aria-pressed','true');positionMiniature();return rebuild();};
        toggle=document.createElement('button');toggle.id='allSheetPagesButton';toggle.type='button';toggle.textContent='All sheets';toggle.title='See every loaded schematic page on one canvas';toggle.setAttribute('aria-pressed','false');toggle.onclick=()=>opened?close():open();
        ($('sheetHome')?.parentElement||$('frameControls')).append(toggle);back.onclick=close;fitAll.onclick=fitOverview;
        addEventListener('keydown',event=>{if(event.key==='Escape'&&opened){event.preventDefault();if(guide.open||stacks.open){guide.open=stacks.open=false;return;}close();}});
      }

      const resizeOverview=()=>{positionMiniature();placeOverviewPopovers();if(opened&&overviewFitted)requestAnimationFrame(()=>{if(opened&&overviewFitted)fitOverview();});};globalThis.addEventListener?.('resize',resizeOverview);
      const miniResize=typeof ResizeObserver==='function'?new ResizeObserver(()=>positionMiniature()):null;miniResize?.observe(host);
      sheetOverview={
        miniatureShortcut,
        openNetMap(){if(pcb)return;if(!connectedOnly)refitNext=true;connectedOnly=true;connectedToggle.setAttribute('aria-pressed','true');netLinksToggle.setAttribute('aria-pressed','true');hierarchyToggle.setAttribute('aria-pressed','true');return opened?rebuild():open();},
        highlightPointerNet(multi=false){if(!overviewView)return false;let hit=overviewView.selected;if(overviewPointer){const rect=overviewView.canvas.getBoundingClientRect(),at=overviewView.viewport.camera.screen_to_world({x:overviewPointer.x-rect.left,y:overviewPointer.y-rect.top});hit=overviewView.query?.(at)?.[0]||hit;}return Boolean(hit?.sourcePath&&hit.uuid&&workspace.selectOverviewNet?.(hit.sourcePath,hit.uuid,hit.sourceInstanceId,multi,overviewOrigin(hit)));},
        fitHighlights(){if(!overviewView||!composition)return false;const box=globalThis.KiCadOwnedCanvas?.bounds?.(composition.highlighted);if(!box)return false;overviewFitted=false;const margin=Math.max(8,Math.max(box.w,box.h)*.08);overviewView.viewport.camera.bbox={x:box.x-margin,y:box.y-margin,w:Math.max(.01,box.w)+margin*2,h:Math.max(.01,box.h)+margin*2};overviewView.draw();return true;},
        setTheme(value){if(overviewView){overviewView.dark=Boolean(value);overviewView.draw();}renderMiniature({force:true});},
        setTerminalNumbers(visible){if(overviewView){overviewView.showTerminalNumbers=Boolean(visible);overviewView.draw();}},
        open:()=>pcb?undefined:open(),
        close,
        isOpen:()=>opened,
        toggle:()=>pcb?miniatureShortcut():(opened?close():open()),
        refreshTree(){
          if(!pcb){
            const path=currentFile(),nativePath=sheetInstances.get(path);
            const entry=workspace.overviewSheets?.().find(entry=>entry.sheet?.path===path);
            const occurrence=nativePath&&entry?.placements.find(placement=>placement.nativePath===nativePath);
            rememberBlock(path,occurrence);
          }
          renderMiniature();
        },
        refresh(){renderMiniature();if(opened)return rebuild();},
        dispose(){
          cancelMiniatureShortcut();miniResize?.disconnect();
          if(miniStateKey)removeEventListener('storage',onMiniState);
          if(dismissOverviewPopovers)document.removeEventListener?.('pointerdown',dismissOverviewPopovers,true);
          globalThis.removeEventListener?.('resize',resizeOverview);
          if(!pcb){
            close();
            if(clearOverviewSelection){$('unselect').removeEventListener('click',clearOverviewSelection);$('clearHighlights').removeEventListener('click',clearOverviewSelection);}
            gallery?.remove();toggle?.remove();
          }
          reopenLeftBtn?.remove();miniature.remove();miniShow.remove();
        }
      };
      globalThis.KiCadSheetOverview=sheetOverview;
    }

    $('frameControls').hidden=false;label('fitDrawing',pcb?'Fit board':'Fit drawing');

    const fit=kind=>{if(scene){scene.fit?.(kind==='page');return;}kind==='page'?canvas.zoom_to_page():canvas.zoom_to_board();canvas.draw();};

    const zoom=factor=>{if(scene){scene.zoom?.(factor);return;}const c=canvas.viewport.camera;c.zoom=Math.max(.001,Math.min(10000,c.zoom*factor));canvas.draw();};

    $('fitDrawing').onclick=()=>fit('drawing');$('fitPage').onclick=()=>fit('page');$('zoomIn').onclick=()=>zoom(1.25);$('zoomOut').onclick=()=>zoom(1/1.25);

    $('themeButton').title='Toggle interface and drawing theme; T toggles the drawing only';$('themeButton').setAttribute('aria-pressed',String(dark));

    const savePreferences=()=>{try{const prev=JSON.parse(globalThis.localStorage?.getItem('kicad:workspace-theme:v1')||'null')||{};globalThis.localStorage?.setItem('kicad:workspace-theme:v1',JSON.stringify({...prev,uiTheme:preferences.uiTheme,drawingTheme:preferences.drawingTheme,uiScale:validScale(preferences.uiScale)}));}catch{}return chrome.storage?.local?.set({[preferenceKey]:preferences}).catch(error=>{$('pageSetupStatus').textContent=error.message;});};

    const terminalNumberButton=document.createElement('button');terminalNumberButton.id='terminalNumbersButton';terminalNumberButton.type='button';terminalNumberButton.className='icon-only';terminalNumberButton.setAttribute('data-icon','pin');terminalNumberButton.setAttribute('aria-label','Pin / pad numbers');terminalNumberButton.textContent='Numbers';terminalNumberButton.title=pcb?'Toggle pad numbers / BGA ball identifiers; 3D labels are annotations visible through component bodies. Zoom in for readable labels.':'Toggle saved visible schematic pin numbers';$('frameControls').append(terminalNumberButton);globalThis.KiCadUIIcons?.decorate?.(terminalNumberButton);
    const toggleNumbers=()=>{preferences.showTerminalNumbers=canvas.showTerminalNumbers===false;applyTheme();savePreferences();};terminalNumberButton.onclick=toggleNumbers;
    $('showTerminalNumbers').onchange=()=>{preferences.showTerminalNumbers=$('showTerminalNumbers').checked;applyTheme();savePreferences();};
    $('netNamesSetting').hidden=!pcb;$('showNetNames').onchange=()=>{preferences.showNetNames=$('showNetNames').checked;applyTheme();savePreferences();};
    let lastThemeNotice=null;
    function publishThemeState(notify=true){const state={uiTheme:preferences.uiTheme,drawingTheme:preferences.drawingTheme,uiScale:validScale(preferences.uiScale)},signature=JSON.stringify(state);if(signature===lastThemeNotice)return;lastThemeNotice=signature;if(notify&&parent!==globalThis)notifyParent({type:'kicad-review:theme',repository,ref,file:requestedFile,...state});}
    function syncPinOnePreference(){
      canvas.showPinOneMarkers=preferences.showPinOneMarkers!==false;
      if(floatingPinOne)floatingPinOne.checked=canvas.showPinOneMarkers;
      scene?.setPinOneMarkers?.(canvas.showPinOneMarkers);
      if(probeMaster&&probeMaster!==scene)probeMaster.setPinOneMarkers?.(canvas.showPinOneMarkers);
    }
    function setPinOnePreference(visible){
      preferences.showPinOneMarkers=Boolean(visible);
      syncPinOnePreference();savePreferences();
      if(!scene)canvas.draw();
    }
    const applyTheme=(notify=true,redraw=true)=>{syncPinOnePreference();canvas.showTerminalNumbers=preferences.showTerminalNumbers!==false;$('showTerminalNumbers').checked=canvas.showTerminalNumbers;terminalNumberButton.setAttribute('aria-pressed',String(canvas.showTerminalNumbers));canvas.showNetNames=preferences.showNetNames===true;$('showNetNames').checked=canvas.showNetNames;dark=preferences.drawingTheme==='dark';canvas.dark=dark;canvas.acceleration=preferences.acceleration==='off'?'off':'auto';scene?.setTheme(dark);if(probeMaster&&probeMaster!==scene)probeMaster.setTheme?.(dark);sheetOverview?.setTheme?.(dark);scene?.setTerminalLabels?.(canvas.showNetNames);scene?.setTerminalNumbers?.(canvas.showTerminalNumbers);sheetOverview?.setTerminalNumbers?.(canvas.showTerminalNumbers);workspace?.syncTerminalVisibility?.();const scale=validScale(preferences.uiScale);preferences.uiScale=scale;document.documentElement?.style?.setProperty?.('--ui-scale',scale);document.body?.style?.setProperty?.('--ui-scale',scale);document.body.dataset.uiTheme=preferences.uiTheme;document.body.dataset.drawingTheme=preferences.drawingTheme;$('uiTheme').value=preferences.uiTheme;$('drawingTheme').value=preferences.drawingTheme;$('rulerUnits').value=preferences.rulerUnits;if($('uiScale'))$('uiScale').value=scale;if($('acceleration'))$('acceleration').value=canvas.acceleration;$('themeButton').setAttribute('aria-pressed',String(dark));if($('displayPreset'))$('displayPreset').value=preferences.uiTheme==='light'&&preferences.drawingTheme===(pcb?'dark':'light')?'kicad':preferences.uiTheme===preferences.drawingTheme?preferences.uiTheme:'custom';if(!scene&&redraw)canvas.draw();publishThemeState(notify);};

    $('themeButton').onclick=()=>{preferences.uiTheme=preferences.drawingTheme=dark?'light':'dark';applyTheme();savePreferences();windowLink?.publishTheme?.(preferences.drawingTheme);};

    for(const [id,key] of [['uiTheme','uiTheme'],['drawingTheme','drawingTheme'],['rulerUnits','rulerUnits'],['uiScale','uiScale']])if($(id))$(id).onchange=()=>{preferences[key]=$(id).value;applyTheme();savePreferences();};applyTheme(false,false);
    if($('acceleration'))$('acceleration').onchange=()=>{preferences.acceleration=$('acceleration').value;applyTheme();savePreferences();};

    if($('displayPreset'))$('displayPreset').onchange=()=>{const preset=$('displayPreset').value;if(preset==='custom')return;preferences.uiTheme=preset==='dark'?'dark':'light';preferences.drawingTheme=preset==='kicad'?(pcb?'dark':'light'):preset;applyTheme();savePreferences();};

    const savedPages=new Map();

    function populatePage(){const page=canvas.design.page,title=page.titleBlock||{};for(const id of ['pageWidth','pageHeight'])$(id).disabled=Boolean(KiCadReviewTools.papers[page.format]);$('pageFormat').value=KiCadReviewTools.papers[page.format]?page.format:'User';$('pageWidth').value=page.width;$('pageHeight').value=page.height;$('pagePortrait').checked=page.height>page.width;for(const key of ['Title','Company','Date','Rev'])$('page'+key).value=title[key.toLowerCase()]||'';for(let i=0;i<9;i++)$('pageComment'+i).value=title.comments?.[i]||'';$('pageSetupStatus').textContent='Display settings for '+currentFile();}

    const closeSettings=(restore=true)=>{if($('viewerSettings').hidden)return;$('viewerSettings').hidden=true;$('settingsButton').setAttribute('aria-expanded','false');if(restore)$('settingsButton').focus?.();};$('settingsButton').setAttribute('aria-controls','viewerSettings');$('settingsButton').setAttribute('aria-expanded','false');$('settingsButton').onclick=()=>{if(!$('viewerSettings').hidden){closeSettings(true);return;}populatePage();$('viewerSettings').hidden=false;$('settingsButton').setAttribute('aria-expanded','true');$('displayPreset')?.focus?.();};$('closeSettings').onclick=()=>closeSettings(true);
    document.addEventListener?.('pointerdown',event=>{if(!$('viewerSettings').hidden&&!$('viewerSettings').contains(event.target)&&!$('settingsButton').contains(event.target))closeSettings(false);},true);
    document.addEventListener?.('keydown',event=>{if(event.key==='Escape'&&!$('viewerSettings').hidden){event.preventDefault();closeSettings(true);}});
    addEventListener('kicad:outside-dismiss',()=>closeSettings(false));

    $('pageFormat').onchange=()=>{const size=KiCadReviewTools.papers[$('pageFormat').value];if(size){$('pageWidth').value=size[0];$('pageHeight').value=size[1];}for(const id of ['pageWidth','pageHeight'])$(id).disabled=Boolean(size);};

    const replacePage=page=>{const design=canvas.design;design.page=page;design.primitives=[...design.primitives.filter(p=>!p.frame),...KiCadWorksheet.build(page,currentFile(),{sheetNumber:files.findIndex(f=>f.path===currentFile())+1,sheetCount:files.length})];canvas.primitives=design.primitives;canvas.zoom_to_page();canvas.draw();};

    $('applyPage').onclick=()=>{try{const page=KiCadReviewTools.page({format:$('pageFormat').value,width:$('pageWidth').value,height:$('pageHeight').value,portrait:$('pagePortrait').checked,title:$('pageTitle').value,company:$('pageCompany').value,date:$('pageDate').value,rev:$('pageRev').value,comments:Array.from({length:9},(_,i)=>$('pageComment'+i).value)});if(!savedPages.has(currentFile()))savedPages.set(currentFile(),canvas.design.page);replacePage(page);$('pageSetupStatus').textContent='Review page applied; the source file is unchanged.';}catch(error){$('pageSetupStatus').textContent=error.message;}};

    $('resetPage').onclick=()=>{const saved=savedPages.get(currentFile());if(saved){replacePage(saved);savedPages.delete(currentFile());}populatePage();};

    $('gridButton').onclick=()=>{canvas.grid=!canvas.grid;$('gridButton').setAttribute('aria-pressed',String(canvas.grid));canvas.draw();};

    $('flipButton').hidden=false;$('flipButton').title=pcb?'Flip board (F)':'Flip view (F)';$('flipButton').setAttribute('aria-label',pcb?'Flip board':'Flip view');$('flipButton').onclick=()=>{canvas.viewport.camera.flipped=!canvas.viewport.camera.flipped;$('flipButton').setAttribute('aria-pressed',String(canvas.viewport.camera.flipped));if(scene){if(scene.flip)scene.flip();else scene.setView?.(canvas.viewport.camera.flipped?'bottom':'top');return;}canvas.draw();};

    if(pcb){

      modelAssetCache=KiCadBrowserData.createModelAssetCache(async path=>{const result=await send({type:'repo-asset',repository,ref,file:path});if(!result?.ok)throw new Error(result?.error||'Repository model unavailable.');return result.result;});

      const mode=$('mode3d'),pane=$('threePane');mode.hidden=false;let busy=false;
      let modelIndex=null,assetWarnings=[];
      const safeModelPath=path=>typeof path==='string'&&path.length<=500&&/\.(?:wrl|vrml|glb|step|stp)$/i.test(path)&&!/[\\:\x00-\x1f\x7f?%]/.test(path)&&path.split('/').every(part=>part&&part!=='.'&&part!=='..');
      const assetPaths=()=>modelIndex||=send({type:'repo-model-index',repository,ref,file:rootFile}).then(result=>{
        if(!result?.ok||!Array.isArray(result.result?.paths)){assetWarnings.splice(0,assetWarnings.length,'Project model inventory is unavailable; explicit relative model paths can still be loaded.');return [];}
        assetWarnings.splice(0,assetWarnings.length,...(Array.isArray(result.result.warnings)?result.result.warnings.filter(w=>typeof w==='string').slice(0,48).map(w=>w.slice(0,500)):[]));
        if(result.result.paths.length>2000)assetWarnings.push('Model inventory was limited to 2000 paths.');
        return result.result.paths.slice(0,2000).filter(safeModelPath);
      }).catch(()=>{assetWarnings.splice(0,assetWarnings.length,'Project model inventory could not be read; explicit relative model paths can still be loaded.');return [];});

      const lock=value=>{for(const id of ['gridButton','fitPage','applyPage','resetPage'])if($(id))$(id).disabled=value;};

      mode.onclick=async(event)=>{
        const fit=event?.fitSelection!==false;

        if(busy)return;if(scene){probeMaster=scene;probeMasterPath=rootFile;scene=null;pane.hidden=true;canvas.canvas.hidden=false;workspace.setScene(null);layers();$('drawingLegend').hidden=false;lock(false);mode.setAttribute('aria-pressed','false');if($('renderMode'))$('renderMode').textContent='2D';if(!fit||!workspace.fitSelection?.()){canvas.resize();canvas.draw();}return;}

        busy=true;mode.disabled=true;

        try{const engine=await load3DEngine(),modelPaths=assetPaths();if(disposed)return;pane.hidden=false;canvas.canvas.hidden=true;canvas.webgl?.hide?.();canvas.motion?.hide?.();if(canvas.hoverCanvas)canvas.hoverCanvas.hidden=true;

          if(probeMasterLoading)throw Error('Wait for the 3D probe to finish loading.');
          if(probeMaster&&probeMasterPath===rootFile){scene=probeMaster;probeMaster=null;if(probeMasterHost){Object.assign(probeMasterHost.style,{position:'absolute',left:'0',top:'0',width:'100%',height:'100%',visibility:'visible'});pane.append(probeMasterHost);}scene.fit?.();}
          else scene=engine.mountBoard3D(pane,files.find(file=>file.path===rootFile).content,{dark,showPinOneMarkers:canvas.showPinOneMarkers,onPinOneMarkersChange:setPinOnePreference,showNetNames:canvas.showNetNames,showTerminalNumbers:canvas.showTerminalNumbers,onTerminalNumbersChange:visible=>{preferences.showTerminalNumbers=visible;applyTheme();savePreferences();},onTerminalLabelsChange:visible=>{preferences.showNetNames=visible;applyTheme();savePreferences();},onMountingChange:dockedLayerBrowser?undefined:value=>workspace?.setMountingFilter?.(value),boardPath:rootFile,assetPathsPromise:modelPaths,assetWarnings,loadAsset:modelAssetCache.load,externalInspector:true,selectionManagedExternally:true,onViewChange:()=>workspace?.sceneViewChanged(),onAnchor:({point})=>workspace?.positionSimulation(point),onMeasurementMode:active=>{$("measureButton").setAttribute("aria-pressed",String(active));$("measurementStatus").textContent=active?"3D measurement: select two model surface points.":"";},onSelect:(record,gesture)=>workspace?.select3D(record,gesture),onInspect:record=>workspace?.inspect3D(record),onComment:bomCompanion||workspace?.commentingEnabled===false?undefined:record=>workspace?.comment3D(record),onContextMenu:(record,ev,helpers)=>workspace?.open3DContextMenu?.(record,ev,helpers)});

          canvas.releaseTransientGeometry?.();workspace.setScene(scene);layers();$('drawingLegend').hidden=true;lock(true);mode.setAttribute('aria-pressed','true');if($('renderMode'))$('renderMode').textContent='3D';if(fit)workspace.fitSelection?.();

        }catch(error){scene?.dispose();scene=null;pane.hidden=true;canvas.canvas.hidden=false;workspace.setScene(null);layers();$('engineNotice').textContent=error.message;$('engineNotice').hidden=false;updateDiagnostics();}

        finally{busy=false;mode.disabled=false;}

      };

    }

    const related=selection=>{if(!globalThis.KiCadPairedReview?.validSelection(selection))return;crossApplying=true;try{if(!scene)canvas?.resize?.();return workspace.highlightRelated?.(selection);}finally{crossApplying=false;}};
    if(globalThis.KiCadWindowLink&&viewSession&&(/^[a-f0-9]{40}$/i.test(ref)||globalThis.KiCadLocalRuntime&&globalThis.KiCadLocalWorkspace?.openDetached))try{windowLink=KiCadWindowLink.mount({session:viewSession,scope:JSON.stringify([provider,providerContext.host||'https://github.com',repository,ref]),onTheme:theme=>{if(preferences.uiTheme===theme&&preferences.drawingTheme===theme)return;preferences.uiTheme=preferences.drawingTheme=theme;applyTheme();savePreferences();},onSelection:selection=>{crossApplying=true;try{workspace.applyWindowSelection?.(selection);}finally{crossApplying=false;}},onEnabled:enabled=>{dispatchEvent(new CustomEvent('kicad-review:detach-state',{detail:{enabled}}));if(parent!==window)notifyParent({type:'kicad-review:detach-state',enabled});}});}catch(error){$('engineNotice').textContent=error.message;$('engineNotice').hidden=false;updateDiagnostics();}
    addEventListener('kicad-review:detach-sync',event=>{if(typeof event.detail?.enabled==='boolean')windowLink?.setEnabled(event.detail.enabled);});
    addEventListener('kicad-review:detach-view',event=>{const mode=event.detail?.mode;
      if(mode==='simulation'){
        try{
          if(globalThis.KiCadVSCodeContext||globalThis.KiCadAndroidRuntime||globalThis.KiCadLocalRuntime&&!globalThis.KiCadLocalWorkspace?.openDetached)
            throw Error('Independent Simulation windows are unavailable in this host.');
          KiCadDetachedView.openSimulation({base:location.href,repository,ref,provider,host:providerContext.host,
            file:rootFile,drawingFile:currentFile(),library:true,uiTheme:preferences.uiTheme,allowLocal:Boolean(globalThis.KiCadLocalRuntime)});
        }catch(error){$('engineNotice').textContent=error.message;$('engineNotice').hidden=false;updateDiagnostics();}
        return;
      }
      if(!['schematic','layout','3d'].includes(mode))return;globalThis.KiCadDetachedView?.chooser({mode,current:currentFile(),unavailable:Boolean(globalThis.KiCadVSCodeContext||globalThis.KiCadLocalRuntime&&!globalThis.KiCadLocalWorkspace?.openDetached||globalThis.KiCadAndroidRuntime),getEntries:async()=>{const reply=await send({type:'project-inventory',repository,ref,file:rootFile});if(!reply?.ok)throw Error(reply?.error||'Project inventory unavailable.');return reply.result.files;},buildURL:file=>KiCadDetachedView.url({base:location.href,mode,file,repository,ref,provider,host:providerContext.host,session:viewSession,allowLocal:Boolean(globalThis.KiCadLocalRuntime&&globalThis.KiCadLocalWorkspace?.openDetached)}),onError:message=>{$('engineNotice').textContent=message;$('engineNotice').hidden=false;updateDiagnostics();}});});
    async function setCommentView(mode){
      const wants3D=mode==='3d';
      if(pcb&&wants3D!==Boolean(scene)){
        const toggle=$('mode3d');
        if(!toggle||toggle.disabled)return false;
        await toggle.onclick?.({fitSelection:false});
      }
      return wants3D===Boolean(scene);
    }
    if(params.get('initialView')==='3d'&&pcb)$('mode3d').click();
    addEventListener('kicad-review:related',event=>{if(globalThis.KiCadVSCodeContext)related(event.detail);});
    addEventListener('kicad-review:comments-refresh',()=>{if(globalThis.KiCadVSCodeContext)workspace.refreshComments?.();});
    addEventListener('message',event=>{

      if(event.source!==parent||event.origin!==ownOrigin||event.data?.type!=='kicad-review:command')return;
      if(event.data.command==='project-format'&&event.data.format==='mixed'){setAltiumIdentity([],'mixed');return;}

      const msg=event.data;
      if(msg.command==='set-theme'){
        const uiTheme=msg.uiTheme??msg.theme,drawingTheme=msg.drawingTheme??msg.theme;if(!['light','dark'].includes(uiTheme)||!['light','dark'].includes(drawingTheme))return;
        const nextScale=msg.uiScale!==undefined?validScale(msg.uiScale):preferences.uiScale;
        // Parent state is an assignment, never a new theme intent. Echoing it
        // through both parent messages and detached links makes opposite startup
        // preferences chase one another indefinitely.
        if(preferences.uiTheme!==uiTheme||preferences.drawingTheme!==drawingTheme||preferences.uiScale!==nextScale){preferences.uiTheme=uiTheme;preferences.drawingTheme=drawingTheme;preferences.uiScale=nextScale;applyTheme(false);savePreferences();}
        if(msg.syncDetached===true&&uiTheme===drawingTheme)windowLink?.publishTheme?.(drawingTheme);return;
      }
      if(msg.command==='assembly-variant'){if(msg.repository!==repository||msg.ref!==ref||msg.file!==requestedFile)return;try{workspace.applyAssemblyVariant?.({variant:msg.variant,config:msg.config});}catch(error){label('reviewNotice',error.message);$('reviewNotice').hidden=false;}return;}
      if(msg.command==='search-result'){const value=msg.result;if(value&&(value.kind==='command'&&value.action==='sheet-tree'||globalThis.KiCadWorkspaceSearch?.safePath(value.path))&&(['object','file','report','draft'].includes(value.kind)||value.kind==='command'&&value.action==='sheet-tree'))workspace.openWorkspaceSearchResult?.(value).catch(error=>{label('reviewNotice',error.message);$('reviewNotice').hidden=false;});return;}
      if(msg.command==='detach-sync'&&typeof msg.enabled==='boolean'){windowLink?.setEnabled(msg.enabled);return;}
      if(msg.command==='review-pane-visibility'&&typeof msg.suppressed==='boolean'){
        if(msg.suppressed)document.body.setAttribute('data-review-panes-hidden','true');
        else document.body.removeAttribute('data-review-panes-hidden');
        globalThis.KiCadWorkspaceChrome?.install?.(document,globalThis)?.syncReviewPanes?.();
        return;
      }
      if(msg.command==='locate-comment'){
        const target=msg.target;
        let anchor;
        try{anchor=KiCadReviewComments.normalizeAnchor(target?.anchor);}catch{return;}
        const mode=KiCadReviewComments.anchorView(anchor);
        if(!mode||pcb===(mode==='schematic'))return;
        void (async()=>{
          if(await setCommentView(mode)&&await workspace.revealProjectComment({...target,anchor}))return;
          label('reviewNotice','This comment location is unavailable in the selected view.');
          $('reviewNotice').hidden=false;
        })().catch(error=>{label('reviewNotice',error.message);$('reviewNotice').hidden=false;});
        return;
      }
      if(msg.command==='workspace-view'){
        if(!['schematic','layout','3d','draftsman','simulation','bom','analytics'].includes(msg.mode))return;
        if(['schematic','layout','3d'].includes(msg.mode)){
          const transferred=globalThis.KiCadPairedReview?.validSelection(msg.selection);
          const switching=(msg.mode==='3d'&&pcb&&!scene)||(msg.mode!=='3d'&&Boolean(scene));
          const fit=()=>{
            if(transferred){if(related(msg.selection)&&(scene||msg.selection.kind==='object'||msg.selection.kind==='group'&&msg.selection.items.length))workspace.fitSelection?.();}
            else if(!switching)workspace.fitSelection?.();
          };
          if(switching)void Promise.resolve($('mode3d').onclick?.({fitSelection:!transferred})).then(fit);
          else fit();
          return;
        }
        if(msg.mode==='analytics'){$('openProjectAnalytics')?.click();return;}
        if(scene)$('mode3d').click();
        if(msg.mode==='bom')$('openBomManager')?.click();
        if(msg.mode==='simulation'){if(globalThis.KiCadWorkspaceChrome)dispatchEvent(new Event('kicad-review:simulation-view'));else $('openSavedReports')?.click();}
        return;
      }
      if(msg.command==='restore-controls'){workspace.restoreFocusView?.();return;}
      if(msg.command==='sheet-map-shortcut'){sheetOverview?.miniatureShortcut();return;}
      if(msg.command==='open-sheet'){workspace.followSheet?.(msg.file);return;}
      if(msg.command==='simulation-probe'&&!pcb&&!bomCompanion){
        const pending=KiCadBrowserData.simulationProbeRequest({...msg,file:msg.sheet},ref);
        if(!pending)return;
        if(pending.file&&pending.file!==currentFile())workspace.followSheet?.(pending.file);
        workspace.enableSimulationProbes?.(pending.path,pending.probe,{snapshot:pending.snapshot,focusNet:pending.focusNet,workspace:true});
        return;
      }
      if(msg.command==='refresh-comments'){workspace.refreshComments?.();return;}
      if(msg.command==='hover-bom-part'&&bomCompanion){workspace.hoverBomPart?.(msg.selection);return;}
      if(msg.command==='highlight-related'){related(msg.selection);return;}
      if(msg.command==='comparison-highlight'){if(msg.file===currentFile()&&Array.isArray(msg.uuids)&&msg.uuids.length<=200&&msg.uuids.every(v=>typeof v==='string'&&v.length<=128)&&(!msg.focusUuid||typeof msg.focusUuid==='string'&&msg.focusUuid.length<=128)){const modUuids=Array.isArray(msg.modifiedUuids)&&msg.modifiedUuids.length<=200&&msg.modifiedUuids.every(v=>typeof v==='string'&&v.length<=128)?msg.modifiedUuids:[];workspace.highlightComparison?.(msg.file,msg.uuids,msg.focusUuid,msg.comparisonColor===true,Array.isArray(msg.variantLabels)?msg.variantLabels.slice(0,200):[],msg.changeKind==='added'?'added':'removed',modUuids,msg.colorDiffMode===true,Array.isArray(msg.moves)?msg.moves.slice(0,200):[]);}return;}
      if(msg.command==='fit-drawing'&&scene){scene.fit?.();return;}
      if(scene)return;

      if(msg.command==='fit-drawing')fit('drawing');else if(msg.command==='fit-page')fit('page');else if(msg.command==='focus')focus(msg.position);else if(msg.command==='report-view')report(true);

      else if(msg.command==='set-view'&&msg.file===currentFile()){applying=true;try{if(KiCadViewState.apply(canvas.viewport.camera,msg.view))canvas.draw();}finally{applying=false;}}

    });

    addEventListener('keydown',event=>{

      if(event.defaultPrevented||event.repeat||event.isComposing||event.composedPath().some(node=>node?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName||''))||event.ctrlKey||event.altKey||event.metaKey)return;
      if(event.key.toLowerCase()==='m'&&!event.shiftKey&&sheetOverview){event.preventDefault();sheetOverview.miniatureShortcut();return;}
      if(scene&&dockedLayerBrowser){
        if(event.key.toLowerCase()==='l'&&!event.shiftKey){event.preventDefault();workspace?.openRightTab?.('layers');$('layerSearch')?.focus?.();return;}
        if(['[',']'].includes(event.key)){event.preventDefault();stepCopper(event.key===']'?1:-1);return;}
      }
      if(scene){if(event.key.toLowerCase()==='f'||event.key==='Home'){event.preventDefault();scene.fit?.(event.key==='Home');}else if(['+','='].includes(event.key)){event.preventDefault();scene.zoom?.(1.25);}else if(['-','_'].includes(event.key)){event.preventDefault();scene.zoom?.(.8);}return;}

      if(event.key==='Escape'&&!$('viewerSettings').hidden){event.preventDefault();closeSettings();return;}
      if(pcb&&event.key.toLowerCase()==='l'){
        event.preventDefault();
        if(event.shiftKey){
          const mode=$('layerFocusMode');mode.value=mode.value==='isolate'?'dim':'isolate';mode.onchange();
        }else if(dockedLayerBrowser&&workspace?.openRightTab){
          workspace.openRightTab('layers');
          $('layerSearch')?.focus?.();
        }else if(floatingToggle)floatingToggle.click();
        else $('mainLayerBrowser')?.click();
        return;
      }
      if(event.key==='Escape'&&floatingToggle?.getAttribute('aria-expanded')==='true'){event.preventDefault();closeFloatingLayers();return;}
      if(event.key==='Escape'&&canvas.focusedLayer){event.preventDefault();canvas.restoreLayers();layers();canvas.draw();}else if(['[',']'].includes(event.key)&&pcb){event.preventDefault();stepCopper(event.key===']'?1:-1);}else if(event.shiftKey&&event.key.toLowerCase()==='f'&&canvas.focusedLayer){event.preventDefault();$('fitLayer').click();}else if(['+','='].includes(event.key)){event.preventDefault();zoom(1.25);}else if(['-','_'].includes(event.key)){event.preventDefault();zoom(1/1.25);}else if(event.key.toLowerCase()==='f'){event.preventDefault();fit('drawing');}else if(event.key==='Home'){event.preventDefault();fit('page');}else if(event.key.toLowerCase()==='t'){event.preventDefault();preferences.drawingTheme=dark?'light':'dark';applyTheme();savePreferences();}

    });

    if(params.get('probeResult')&&!bomCompanion)workspace?.enableSimulationProbes?.(params.get('probeResult'),KiCadBrowserData.simulationProbeOptions(params));
    if(params.get('focusNet'))workspace?.focusSignalNet(params.get('focusNet'));
    if(params.get('focusUuid'))workspace?.focusSaved(requestedFile,params.get('focusUuid'));
    addEventListener('kicad-review:search-result',event=>{if(globalThis.KiCadVSCodeContext&&event.detail)workspace.openWorkspaceSearchResult?.(event.detail).catch(error=>{label('reviewNotice',error.message);$('reviewNotice').hidden=false;});});
    globalThis.KiCadVSCodeBridge?.workspaceReady?.();
    report(false);
    document.addEventListener?.('visibilitychange',()=>{if(!document.hidden&&!disposed&&canvas&&parent!==window)try{report(false);}catch{}});
    notifyParent({type:'kicad-review:comparison-ready',file:currentFile(),ref});
    if(params.has('focusX')&&params.has('focusY'))focus({x:Number(params.get('focusX')),y:Number(params.get('focusY')),w:Number(params.get('focusW')),h:Number(params.get('focusH'))});
    if(params.get('view')==='3d'&&pcb&&!$('mode3d').disabled)$('mode3d').click();
    if(!bomCompanion&&(Boolean(globalThis.KiCadVSCodeContext)||parent===globalThis))globalThis.KiCadUITour?.autoStart?.({document});

  }

  addEventListener('pagehide',event=>{if(event?.persisted)return;windowLink?.dispose();disposed=true;loadController?.abort();loading?.dispose();modelAssetCache?.clear();sheetOverview?.dispose();workspace?.dispose();probeMaster?.dispose();probeMasterHost?.remove();probeAssets?.clear();scene?.dispose();canvas?.dispose();});

  const deadline=setTimeout(()=>stopLoading('Loading stopped after 5 minutes. Retry or open a smaller project.'),300000);
  start().catch(error=>{loading?.hide();if(disposed)return;workspace?.dispose();canvas?.dispose();$('frameControls').hidden=true;status.hidden=false;const errMsg=loadController?.signal.aborted?(loadController.signal.reason?.message||'Loading stopped.'):error.message;status.textContent=errMsg+' ';if(error.name!=='AbortError')status.classList.add('error');if(remoteLoad&&repository&&/signed-in|website session|HTTP 404|HTTP 401|HTTP 403/i.test(errMsg)&&typeof chrome?.runtime?.sendMessage==='function'){const connect=document.createElement('button');connect.type='button';connect.textContent='Open & connect repo tab';connect.onclick=async()=>{connect.disabled=true;try{const origin=provider==='gitlab'?(providerContext.host||'https://gitlab.com'):'https://github.com';if(typeof chrome?.permissions?.request==='function')await chrome.permissions.request({origins:[origin+'/*']}).catch(()=>{});const res=await runtimeSend({type:'connect-repository-session',provider,host:origin,repository,openTab:true});if(!res?.ok)throw Error(res?.error||'Could not connect repository session.');location.reload();}catch(e){status.firstChild.textContent=(e?.message||String(e))+' ';connect.disabled=false;}};status.append(connect,' ');}const retry=document.createElement('button');retry.type='button';retry.textContent='Retry loading';retry.onclick=()=>location.reload();status.append(retry);if(!status.isConnected)$('drawingHost').append(status);}).finally(()=>{loadFinished=true;clearTimeout(deadline);});

})();
