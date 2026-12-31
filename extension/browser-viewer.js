"use strict";
 const runtimeSend=message=>globalThis.KiCadChunkedReplies?globalThis.KiCadChunkedReplies.send(chrome.runtime,message):chrome.runtime.sendMessage(message);
(() => {
  const params = new URLSearchParams(location.search);
  const viewSession=/^[a-zA-Z0-9_-]{32,128}$/.test(params.get('viewSession')||'')?params.get('viewSession'):globalThis.crypto?.randomUUID?.()||null;
  if(/\.pdf$/i.test(params.get('file')||'')){const removed=params.get('status')==='removed';params.set('ref',params.get('ref')||(removed?params.get('base'):params.get('head'))||'');if(!removed&&params.get('headRepository'))params.set('repository',params.get('headRepository'));location.replace(chrome.runtime.getURL('pdf-viewer.html')+'?'+params);return;}
  const request = {
    repository: params.get("repository"), headRepository: params.get("headRepository") || params.get("repository"),
    file: params.get("file"), oldFile: params.get("oldFile") || params.get("file"),
    head: params.get("head") || params.get("ref"), base: params.get("base"), status: params.get("status") || "modified", pullNumber: Number(params.get("pullNumber")) || null, pullRepository: params.get("pullRepository") || params.get("repository")
  };
  const reviewNumber=Number(params.get('reviewNumber')),reviewRepository=params.get('reviewRepository');
  const hostedReview=!globalThis.KiCadLocalRuntime&&!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime;
  const namedBranch=globalThis.KiCadProjectLaunch?.branchName(params.get('historyBranch')||request.head)||'';
  const provider=params.get('provider')||'github',providerContext=provider==='gitlab'?{provider,host:params.get('host')||'https://gitlab.com'}:{};if(!['github','gitlab'].includes(provider))throw new Error('Unsupported Git host.');request.provider=provider;request.host=providerContext.host;
  const send=message=>runtimeSend({...message,...providerContext}).then(reply=>{if(reply?.accessIssue)globalThis.KiCadStartupHealth?.showAccessIssue(reply.accessIssue);return reply;});
  const data = globalThis.KiCadBrowserData;
  const $ = (id) => document.getElementById(id);
  const toolbar = $("toolbar"), comparison = $("comparison");
  const initialComparison=params.get('comparisonView');
  let comparisonMode='head',activeChange=null,variantChanges=[];
  let reviewPanesSuppressed=false;
  const frames = new Map(), views = new Map();
  const postToWindow=(target,message)=>data.postViewerMessage(target,message,origin());
  const postToFrame=(frame,message)=>postToWindow(frame?.contentWindow,message);
  let workspaceTheme=null,themeControl=null;
  const validScale=v=>['0.9','1','1.1','1.25'].includes(String(v??''))?String(v):'1';
  let workspaceScale='1';
  function applyUiScale(value){
    workspaceScale=validScale(value);
    document.documentElement?.style?.setProperty?.('--ui-scale',workspaceScale);
    document.body?.style?.setProperty?.('--ui-scale',workspaceScale);
  }
  function applyWorkspaceTheme(value,broadcast=true,persist=true){
    if(value?.uiScale!==undefined)applyUiScale(value.uiScale);
    if(!value||!['light','dark'].includes(value.uiTheme)||!['light','dark'].includes(value.drawingTheme))return;
    workspaceTheme={uiTheme:value.uiTheme,drawingTheme:value.drawingTheme,uiScale:workspaceScale};if(document.body?.dataset){document.body.dataset.uiTheme=value.uiTheme;document.body.dataset.drawingTheme=value.drawingTheme;}
    $('historyWorkspace')?.querySelector?.('.history-workspace-dialog')?.setAttribute('data-theme',value.uiTheme);themeControl?.setAttribute('aria-pressed',String(value.drawingTheme==='dark'));
    if(persist)try{globalThis.localStorage?.setItem('kicad:workspace-theme:v1',JSON.stringify(workspaceTheme));}catch{}
    if(broadcast)for(const [side,frame]of frames)postToFrame(frame,{type:'kicad-review:command',command:'set-theme',theme:value.drawingTheme,...workspaceTheme,syncDetached:side==='head'});
  }
  try{const saved=JSON.parse(globalThis.localStorage?.getItem('kicad:workspace-theme:v1')||'null');if(saved?.uiScale)applyUiScale(saved.uiScale);if(saved)applyWorkspaceTheme(saved,false);}catch{}
  const initialTheme=params.get('uiTheme');
  if(initialTheme==='light'||initialTheme==='dark')applyWorkspaceTheme({uiTheme:initialTheme,drawingTheme:workspaceTheme?.drawingTheme||initialTheme},false,false);
  const pendingSelections=new Map(),pendingCommentRefresh=new WeakSet();
  const refreshCommentsCommand={type:'kicad-review:command',command:'refresh-comments'};
  let workspaceSelection=null;
  const outerLoads=new Map(),loadRows=new Map();
  let recoveryTray;
  function loadOperation(key,label,work,retry){
    const previous=outerLoads.get(key);if(previous)previous.stop('Loading replaced.');
    let row=loadRows.get(key);if(!row){row=element('span');row.className='outer-load-controls';row.setAttribute('role','status');row.setAttribute('aria-live','polite');row.setAttribute('style','order:-1;flex:0 0 auto');loadRows.set(key,row);$('projectTools').append(row);}if(recoveryTray&&row.parentNode===recoveryTray)$('projectTools').append(row);
    row.replaceChildren();row.hidden=false;
    const text=element('span',label+'… '),stop=element('button','Stop loading'),connectSession=element('button','Reconnect repository'),again=element('button','Retry');
    stop.type=connectSession.type=again.type='button';stop.id='outerLoadStop-'+key;connectSession.id='outerLoadConnect-'+key;again.id='outerLoadRetry-'+key;connectSession.hidden=again.hidden=true;
    connectSession.addEventListener('click',async()=>{
      connectSession.disabled=true;
      try{
        const targetOrigin=provider==='gitlab'?(request.host||'https://gitlab.com'):'https://github.com';
        if(typeof chrome?.permissions?.request==='function')await chrome.permissions.request({origins:[targetOrigin+'/*']}).catch(()=>{});
        const res=await runtimeSend({type:'connect-repository-session',provider,host:targetOrigin,repository:request.headRepository||request.repository,openTab:true});
        if(!res?.ok)throw Error(res?.error||'Could not connect repository session.');
        row.hidden=true;retry();
      }catch(err){text.textContent=err?.message||String(err);connectSession.disabled=false;}
    });
    again.addEventListener('click',()=>{row.hidden=true;retry();});row.append(text,stop,connectSession,again);
    const login=element('button','Sign in via Settings');
    login.type='button';login.hidden=true;login.addEventListener('click',()=>chrome.runtime.openOptionsPage());row.append(login);
    let cancelled=false,rejectStop;const ids=new Set(),stopped=new Promise((resolve,reject)=>{rejectStop=reject;});
    const state={stop(message='Loading stopped.'){
      if(cancelled)return;cancelled=true;clearTimeout(timer);
      for(const loadId of ids)send({type:'load-cancel',loadId}).catch(()=>{});
      text.textContent=message;stop.hidden=true;
      if(!recoveryTray){
        recoveryTray=element('div');recoveryTray.className='workspace-recovery-tray';
        (document.body||$('projectTools')).append(recoveryTray);
      }
      const dismiss=element('button','Dismiss');dismiss.type='button';
      dismiss.addEventListener('click',()=>{row.hidden=true;});
      row.append(dismiss);recoveryTray.append(row);
      connectSession.hidden=!/website session|Keep this repository open|signed-in tab|Open the matching repository/i.test(message);
      login.hidden=!hostedReview||!globalThis.chrome?.runtime?.openOptionsPage||!globalThis.KiCadProjectLaunch?.accessDenied?.(message);
      connectSession.disabled=false;
      again.hidden=false;rejectStop(Error(message));
    }};
    const timer=setTimeout(()=>state.stop('Loading timed out after 2 minutes.'),120000);timer?.unref?.();
    outerLoads.set(key,state);stop.addEventListener('click',()=>state.stop());
    const check=()=>{if(cancelled)throw Error('Loading stopped.');};
    async function read(message){
      check();const loadId=crypto.randomUUID().replaceAll('-','');ids.add(loadId);
      try{const reply=await Promise.race([send({...message,loadId}),stopped]);check();return reply;}
      finally{ids.delete(loadId);}
    }
    let operation;try{operation=work(read,check);}catch(error){operation=Promise.reject(error);}
    return Promise.race([operation,stopped]).then(result=>{check();row.hidden=true;return result;},error=>{if(!cancelled)state.stop(error.message||String(error));throw error;}).finally(()=>{clearTimeout(timer);if(outerLoads.get(key)===state)outerLoads.delete(key);});
  }
  addEventListener('pagehide',()=>{for(const state of outerLoads.values())state.stop('Loading stopped.');});

  let linked = Boolean(request.base && !["added", "removed"].includes(request.status));
  let changes = null, loading = null;
  let pairedFile=null,crossLinked=true,pairEpoch=0;
  function crossSelectionState(enabled){crossLinked=enabled;$('crossSelectToggle')?.setAttribute('aria-pressed',String(enabled));if(!enabled){pendingSelections.clear();workspaceSelection=null;}}
  const entryFile=request.file;
  const projectName=String(entryFile||request.repository?.split('/').at(-1)||'Project').split('/').at(-1).replace(/\.(?:kicad_(?:pro|sch|pcb)|prjpcb|opj|schdoc|dsn|edf|pcbdoc|alg|mcm|pro|sch|brd)$/i,'').replace(/[\x00-\x1f\x7f]/g,'').slice(0,200)||'Project';
  const projectHeading=$('workspaceProjectName');
  let inventoryFormat=params.get('projectFormat')==='mixed'?'mixed':null;
  let formatProbe=null;
  function cancelFormatProbe(){
    if(!formatProbe)return;
    const {loadId}=formatProbe;formatProbe=null;
    void send({type:'load-cancel',loadId}).catch(()=>{});
  }
  addEventListener('pagehide',cancelFormatProbe);
  let altiumBadge=null;
  function syncAltiumBadge(file){
    if(!projectHeading?.parentElement)return;
    const format=data.projectFormat([entryFile,file,pairedFile],inventoryFormat);
    if((format==='altium'||format==='mixed')&&!altiumBadge){
      altiumBadge=element('span');altiumBadge.className='altium-experimental-badge';
      projectHeading.parentElement.insertBefore(altiumBadge,projectHeading);
    }
    data.updateAltiumBadge(altiumBadge,format);
  }
  function activeWorkspaceFile(){
    if(activeWorkspace==='schematic'&&data.validPath(latestHierarchy?.hierarchy?.active))return latestHierarchy.hierarchy.active;
    if(activeWorkspace==='layout'||drawingMode==='3d')return isBoard(request.file)?request.file:(pairedFile||request.file);
    return request.file||entryFile||'';
  }
  function updateProjectIdentity(explicitFile){
    if(!projectHeading)return;
    const file=String(explicitFile||(typeof activeWorkspace==='string'?activeWorkspaceFile():entryFile)||'').replace(/[\x00-\x1f\x7f]/g,'');
    const baseName=file.split('/').at(-1)||'';
    projectHeading.textContent=projectName;
    if(projectHeading.dataset){
      if(baseName)projectHeading.dataset.activeFile=baseName;
      else delete projectHeading.dataset.activeFile;
    }
    const refShort=request.head&&/^[a-f0-9]{12,40}$/i.test(request.head)?request.head.slice(0,12):(request.head||'');
    const repos=[request.repository,request.headRepository&&request.headRepository!==request.repository?request.headRepository:''].filter(Boolean).join(' ← ');
    projectHeading.title=[projectName,file,repos,refShort].filter(Boolean).join(' · ');
    syncAltiumBadge(file);
  }
  if(projectHeading){projectHeading.textContent=projectName;const initialBase=String(entryFile||'').split('/').at(-1)||'';if(initialBase&&projectHeading.dataset)projectHeading.dataset.activeFile=initialBase;projectHeading.title=projectName+' · '+(request.repository||'');syncAltiumBadge(entryFile);}
  function workspaceTitle(mode){const labels={project:'Project',schematic:'Schematic',layout:'Layout','3d':'3D',bom:'BoM',simulation:'Simulation',draftsman:'PrintView',split:'Split view'};document.title=projectName+' · '+(labels[mode]||'Review')+' — KiCad Online';}

  const isDrawing=path=>data.validPath(path),isBoard=path=>/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(path||'');
  const validEntry=path=>isDrawing(path)||Boolean(globalThis.KiCadGitHub?.filePath(path));
  let activeWorkspace=isDrawing(entryFile)?(isBoard(entryFile)?'layout':'schematic'):'project',inventoryPromise=null,tabEpoch=0,pickerMounted=false,revisionPicker=null,chooserMode='split',latestHierarchy=null,latestHierarchySide=null;
  let workspaceHelpers=null;const tabs=new Map();let bomBrowser=null,bomReturnWorkspace=null,bomModelPromise=null,bomMode='schematic',bomSelection=null,bomAssembly=null,bomAssemblyEpoch=0;
  async function loadBomDrawing(){
    const read=(type,file)=>runtimeSend({type,repository:request.headRepository,ref:request.head,file,...providerContext});
    if(!bomModelPromise)bomModelPromise=(async()=>{
      let file=isDrawing(request.file)?request.file:null;
      const linked=params.get('variantProject');
      const projectFile=[linked,entryFile].find(path=>data.validKiCadProjectPath(path));
      if(!file){
        const result=await inventory(),drawings=result.files.map(f=>f.path).filter(isDrawing),stem=entryFile.replace(/\.[^.]+$/,'');
        const matching=drawings.filter(path=>path.replace(/\.kicad_[^.]+$/i,'')===stem);
        file=matching.find(path=>!isBoard(path))||matching[0]||(drawings.length===1?drawings[0]:null);
      }
      if(!file)throw Error('Open the schematic or PCB for this project before choosing BoM.');
      const settingsReads=new Map();
      const readSettings=path=>{
        if(!settingsReads.has(path))settingsReads.set(path,read('project-file',path).catch(()=>null));
        return settingsReads.get(path);
      };
      const nearbyProject=projectFile||(/\.kicad_(?:sch|pcb)$/i.test(file)?file.replace(/\.kicad_(?:sch|pcb)$/i,'.kicad_pro'):null);
      if(nearbyProject)void readSettings(nearbyProject);
      let reply;
      if(/\.kicad_pcb$/i.test(file)){
        const schematic=(projectFile||file).replace(/\.kicad_(?:pro|pcb)$/i,'.kicad_sch');
        reply=await read('project',schematic).catch(()=>null);
        if(reply?.ok&&Array.isArray(reply.result)&&reply.result.some(entry=>entry.path===schematic))file=schematic;
        else reply=null;
      }
      reply||=await send({type:'project',repository:request.headRepository,ref:request.head,file});
      if(!reply?.ok)throw Error(reply?.error||'Could not read drawing parts.');
      const files=reply.result;if(!Array.isArray(files)||files.length>128)throw Error('Invalid drawing project.');
      const rootFile=/\.(?:kicad_sch|sch)$/i.test(file)?data.rootSheetPath(files,file)||file:file;
      const exactProject=projectFile||(/\.kicad_(?:sch|pcb)$/i.test(rootFile)?rootFile.replace(/\.kicad_(?:sch|pcb)$/i,'.kicad_pro'):null);
      const snapshot=KiCadDesignDiff.prepareProject(files,{forBom:true});
      const model=KiCadDesignModel.buildProject(files,null,snapshot);
      const settings=exactProject?await readSettings(exactProject):null;
      const content=settings?.ok?settings.result?.content:null;
      const views=KiCadBomFieldTable.nativeViews(content),variantNames=KiCadDesignModel.projectVariantNames(content);
      KiCadDesignModel.declareNativeVariants(model,variantNames);
      return {files,snapshot,model,rootFile,views,variantNames,warnings:files.map(f=>f.discoveryWarning).filter(Boolean)};
    })().catch(error=>{bomModelPromise=null;throw error;});
    const saved=await bomModelPromise,config=bomAssembly?.config;
    const model=config?.variants.length?KiCadDesignModel.buildProject(saved.files,config,saved.snapshot):saved.model;
    if(model!==saved.model)KiCadDesignModel.declareNativeVariants(model,saved.variantNames);
    const selected=bomAssembly?.variant||'default';
    if(KiCadDesignModel.isNativeVariantId(selected))KiCadDesignModel.declareNativeVariants(model,[selected.slice('native:'.length)]);
    const variant=model.variants.some(item=>item.id===selected)?selected:'default';
    const applied=KiCadDesignModel.applyVariant(model,variant);
    const changedPartIds=variant==='default'?new Set():KiCadBomBrowser.changedPartIds(model.objects,applied);
    const resolved=KiCadBomBrowser.resolveDrawing?.(applied,saved.files,{rootFile:saved.rootFile,sheets:model.sheets.filter(sheet=>sheet.kind==='schematic'),snapshot:saved.snapshot,views:saved.views})||{objects:applied,warnings:[]};
    return {objects:resolved.objects,views:saved.views,variant,variants:model.variants,changedPartIds,variantName:model.variants.find(item=>item.id===variant)?.name||'Saved design',warnings:[...saved.warnings,...model.warnings,...resolved.warnings]};
  }
  function setBomVariant(variant,config,source){
    const next={variant,config};
    if(JSON.stringify(next)===JSON.stringify(bomAssembly))return;
    bomAssembly=next;
    for(const [target,frame]of frames)if(target!==source&&target!=='base'&&views.has(target)){
      postToFrame(frame,{type:'kicad-review:command',command:'assembly-variant',repository:request.headRepository,ref:request.head,file:new URL(frame.src).searchParams.get('file'),...next});
    }
    const epoch=++bomAssemblyEpoch;
    if(bomBrowser)loadBomDrawing().then(result=>{if(epoch===bomAssemblyEpoch)bomBrowser?.refreshDrawing?.(result);})
      .catch(error=>{if(epoch===bomAssemblyEpoch)status('BoM variant could not be applied: '+error.message,true);});
  }
  async function bomCompanion(mode,chosen){const board=mode!=='schematic',result=await inventory(),choices=result.files.map(f=>f.path).filter(file=>isDrawing(file)&&isBoard(file)===board),stem=entryFile.replace(/\.kicad_[^.]+$/i,''),matching=choices.filter(file=>file.replace(/\.kicad_[^.]+$/i,'')===stem),file=chosen&&choices.includes(chosen)?chosen:isBoard(entryFile)===board&&isDrawing(entryFile)?entryFile:matching.length===1?matching[0]:choices.length===1?choices[0]:null;if(!file)return{choices,message:choices.length?'Choose the companion drawing for this project.':'No matching saved drawing was found.'};bomMode=mode;return{file,url:chrome.runtime.getURL(board?'pcb-viewer.html':'schematic-viewer.html')+'?'+new URLSearchParams({repository:request.headRepository,ref:request.head,file,workspace:'1',headerViews:'1',headerSearch:'1',bomCompanion:'1',viewSession,...(data.validKiCadProjectPath(params.get('variantProject'))?{variantProject:params.get('variantProject')}:{}),...providerContext})};}
  function bomPartSelection(part){
    const api=globalThis.KiCadPairedReview;
    const selection=part?.kind==='group'?{kind:'group',items:part.items.map(item=>api?.partSelection(item)).filter(Boolean).slice(0,200)}:api?.partSelection(part);
    return api?.validSelection(selection)?selection:null;
  }
  function selectBomPart(part){
    const selection=bomPartSelection(part);if(!selection)return;
    bomSelection=selection;
    workspaceSelection={frame:null,selection};
    for(const [side,frame]of frames){
      if(side==='base')continue;
      if(side==='bom'||views.has(side)){
        if(!postToFrame(frame,{type:'kicad-review:command',command:'highlight-related',selection}))pendingSelections.set(side,selection);
      }else{
        pendingSelections.set(side,selection);
      }
    }
  }
  function hoverBomPart(part){
    if(activeWorkspace!=='bom')return;
    postToFrame(frames.get('bom'),{type:'kicad-review:command',command:'hover-bom-part',selection:bomPartSelection(part)});
  }
  const drawingSources=new Map(),drawingMembers=new Map();
  function readDrawing(file){
    if(!drawingSources.has(file)){
      const pending=send({type:'project',repository:request.headRepository,ref:request.head,file}).then(reply=>{
        if(!reply?.ok||!Array.isArray(reply.result)||!reply.result.some(source=>source.path===file))throw Error(reply?.error||'Saved project drawing unavailable.');
        drawingMembers.set(file,new Set(reply.result.map(source=>source.path)));
        return reply.result;
      }).catch(error=>{if(drawingSources.get(file)===pending)drawingSources.delete(file);throw error;});
      while(drawingSources.size>=4){const oldest=drawingSources.keys().next().value;drawingSources.delete(oldest);drawingMembers.delete(oldest);}
      drawingSources.set(file,pending);
    }
    return drawingSources.get(file);
  }
  const exportFrame=(child,repository,ref)=>repository===request.headRepository&&ref===request.head&&
    ['head','pair','bom'].some(side=>{
      const frame=frames.get(side);
      if(frame?.contentWindow!==child)return false;
      const source=new URL(frame.src).searchParams;
      return source.get('repository')===repository&&source.get('ref')===ref;
    });
  globalThis.KiCadWorkspaceExportCache=(child,repository,ref,file)=>{
    if(!exportFrame(child,repository,ref))return null;
    const loaded=[...drawingSources].filter(([path])=>drawingMembers.has(path)).map(([,pending])=>pending);
    return {
      files:Promise.all(loaded).then(results=>results.flat()),
      inventory:entryFile.split('/').slice(0,-1).join('/')===file.split('/').slice(0,-1).join('/')?inventoryPromise:null
    };
  };
  globalThis.KiCadWorkspaceDrawingSource=(child,repository,ref,file)=>{
    if(repository!==request.headRepository||ref!==request.head||
        !['head','pair','bom'].some(side=>{
          const frame=frames.get(side);
          return frame?.contentWindow===child&&new URL(frame.src).searchParams.get('file')===file;
        }))return null;
    return readDrawing(file);
  };
  let drawingMode=null,pendingViewAction=params.get('view')==='3d'?'3d':null,workspaceSearch=null,pendingSearchResult=null;
  function dispatchWorkspaceView(){
    if(!pendingViewAction)return;
    if(pendingViewAction==='analytics'){
      const side=$('headPanel').hidden&&!$('pairPanel').hidden?'pair':'head';
      const frame=frames.get(side);
      if(!frame||!views.has(side))return;
      if(postToFrame(frame,{type:'kicad-review:command',command:'workspace-view',mode:'analytics'}))pendingViewAction=null;
      return;
    }
    const board=(pendingViewAction==='bom'&&isBoard(request.file))||['layout','3d'].includes(pendingViewAction)||(pendingViewAction==='simulation'&&activeWorkspace==='layout');
    const side=[...frames.keys()].find(side=>side!=='base'&&views.has(side)&&isBoard(views.get(side).file)===board);
    if(!side)return;const mode=pendingViewAction;
    const frame=frames.get(side);
    const selection=crossLinked&&['schematic','layout','3d'].includes(mode)?(pendingSelections.get(side)||(workspaceSelection?.frame!==frame?workspaceSelection?.selection:undefined)):undefined;
    if(!postToFrame(frame,{type:'kicad-review:command',command:'workspace-view',mode,...(selection?{selection}:{})}))return;
    pendingViewAction=null;drawingMode=mode;
    if(selection)pendingSelections.delete(side);
    for(const [key,button]of tabs){button.classList.toggle('active',key===mode);button.setAttribute('aria-pressed',String(key===mode));}
    updateProjectIdentity();
  }
  async function openWorkspaceView(name){pendingSimulationProbe=null;if(name==='bom'){tabEpoch++;pairEpoch++;pendingViewAction=null;if(activeWorkspace!=='bom')bomReturnWorkspace=activeWorkspace;markWorkspace('bom');$('changesPanel').hidden=true;if(!bomBrowser&&globalThis.KiCadBomBrowser)bomBrowser=KiCadBomBrowser.mount({document,holder:$('bomWorkspace'),scope:{repository:request.headRepository,ref:request.head,file:entryFile,...providerContext},inventory:()=>inventory(()=>bomBrowser.show()),url:page=>chrome.runtime.getURL(page),loadDrawing:loadBomDrawing,companion:bomCompanion,onVariantChange:variant=>setBomVariant(variant,bomAssembly?.config??{schemaVersion:1,variants:[]}),onSelect:selectBomPart,onHover:hoverBomPart,onFrame:frame=>{frames.delete('bom');views.delete('bom');if(frame)frames.set('bom',frame);},onDrawing:async()=>{const mode=isBoard(request.file)?'layout':'schematic';await openWorkspaceView(mode);pendingViewAction='bom';dispatchWorkspaceView();}});await bomBrowser?.show();return;}if(name==='history'){
    mountPicker();
    if(revisionPicker?.openGraph){
      if(!$('historyWorkspace').hidden){revisionPicker.closeGraph();return;}
      return revisionPicker.openGraph();
    }
    status('Open a repository drawing to browse history.');return;
  }if(name==='simulation'){
    tabEpoch++;pairEpoch++;pendingViewAction=null;
    if(!$('historyWorkspace').hidden)simulationReturnWorkspace='history';
    else if(activeWorkspace&&activeWorkspace!=='simulation')simulationReturnWorkspace=activeWorkspace==='layout'&&drawingMode==='3d'?'3d':activeWorkspace;
    const drawingFile=activeWorkspaceFile();
    markWorkspace('simulation');
    $('changesPanel').hidden=true;
    const holder=$('simulationWorkspace');
    if(!holder.firstElementChild){
      const frame=element('iframe');frame.title='Simulation results';
      const query=new URLSearchParams({repository:request.headRepository,ref:request.head,file:entryFile,library:'1',workspaceProbe:'1',...providerContext});
      if(isDrawing(drawingFile))query.set('drawingFile',drawingFile);
      frame.src=chrome.runtime.getURL('analysis-viewer.html')+'?'+query;
      holder.append(frame);
    }
    holder.hidden=false;return;
  }if(name==='analytics'){
    pendingViewAction='analytics';
    if(!['schematic','layout','split'].includes(activeWorkspace))await chooseWorkspace(isBoard(request.file)?'layout':'schematic');
    dispatchWorkspaceView();
    return;
  }if(name==='project'&&params.get('projectShell')==='1'&&parent!==globalThis){postToWindow(parent,{type:'kicad-review:show-project-settings'});return;}pendingViewAction=name==='project'?null:name;await chooseWorkspace(name==='3d'?'layout':name);dispatchWorkspaceView();}
  function dispatchSearchResult(){
    if(!pendingSearchResult)return;
    const {side,result}=pendingSearchResult;
    if(!views.has(side)||!frames.has(side))return;
    if(postToFrame(frames.get(side),{type:'kicad-review:command',command:'search-result',result}))pendingSearchResult=null;
  }
  let pendingCommentLocation=null,pendingSimulationProbe=null,simulationReturnFrame=null,simulationReturnWorkspace=null;
  function dispatchSimulationProbe(){
    const pending=pendingSimulationProbe;
    if(!pending||activeWorkspace!=='schematic')return;
    const side=['head','pair'].find(key=>frameFile(key)&&!isBoard(frameFile(key)));
    if(!side||!views.has(side))return;
    const current=views.get(side);
    const {file,path,snapshot,probe,focusNet}=pending;
    if(current.ref&&/^[a-f0-9]{40}$/i.test(snapshot)&&current.ref!==snapshot){
      pendingSimulationProbe=null;status('The waveform and schematic are from different revisions.',true);return;
    }
    const sheet=file&&(file===current.file||file===frameFile(side)||hasLoadedSheet(side,file))?file:null;
    if(postToFrame(frames.get(side),{type:'kicad-review:command',command:'simulation-probe',path,snapshot,probe,focusNet,sheet})){
      pendingSimulationProbe=null;
    }
  }
  async function openSimulationProbe(pending,source){
    pendingSimulationProbe=pending;
    simulationReturnFrame=source;
    if(pending.file&&(!isDrawing(request.file)||isBoard(request.file))){
      tabEpoch++;pairEpoch++;
      displayDrawing(pending.file);
    }else await chooseWorkspace('schematic');
    if(pendingSimulationProbe===pending)dispatchSimulationProbe();
  }
  function dispatchCommentLocation(){
    if(!pendingCommentLocation)return;
    const {side,target}=pendingCommentLocation;
    if(!views.has(side)||!frames.has(side))return;
    if(postToFrame(frames.get(side),{type:'kicad-review:command',command:'locate-comment',target}))
      pendingCommentLocation=null;
  }
  function openCommentLocation(target){
    const anchor=target?.anchor;
    if(!anchor||!data.validPath(anchor.file)||!isDrawing(anchor.file)||anchor.repository!==request.headRepository||
       (anchor.commit||anchor.ref)!==request.head||(anchor.provider||'github')!==provider||
       (anchor.host||'https://github.com')!==(providerContext.host||'https://github.com'))return;
    const board=isBoard(anchor.file),mode=board?(anchor.view==='3d'?'3d':'layout'):'schematic';
    tabEpoch++;pairEpoch++;pendingViewAction=null;pendingCommentLocation=null;
    let side=['head','pair'].find(key=>frameFile(key)===anchor.file||!board&&hasLoadedSheet(key,anchor.file));
    if(!side){
      if(!companionValid(anchor.file)){
        const query=new URLSearchParams({repository:request.headRepository,head:request.head,file:anchor.file,viewSession,...providerContext});
        if(mode==='3d')query.set('view','3d');
        const area=anchor.area,point=area?{x:area.x+area.width/2,y:area.y+area.height/2}:anchor.position;
        if(point&&Number.isFinite(point.x)&&Number.isFinite(point.y)){query.set('focusX',point.x);query.set('focusY',point.y);}
        if(area&&Number.isFinite(area.width)&&Number.isFinite(area.height)){query.set('focusW',area.width);query.set('focusH',area.height);}
        if(typeof anchor.uuid==='string')query.set('focusUuid',anchor.uuid);
        if(typeof anchor.netName==='string')query.set('focusNet',anchor.netName);
        location.assign(chrome.runtime.getURL('browser-viewer.html')+'?'+query);
        return;
      }
      openPair(anchor.file);
      side='pair';
    }
    markWorkspace(mode==='3d'?'layout':mode);
    if(pairedFile)pairView(side==='head'?'main':'companion');else setMode('head');
    status('');
    drawingMode=mode;
    for(const [key,button]of tabs){button.classList.toggle('active',key===mode);button.setAttribute('aria-pressed',String(key===mode));}
    updateProjectIdentity(anchor.file);
    pendingCommentLocation={side,target:{...target,mode}};
    dispatchCommentLocation();
  }
  function hasLoadedSheet(side,path){
    return (side===latestHierarchySide&&latestHierarchy?.ref===request.head&&
      latestHierarchy.hierarchy?.sheets?.some(sheet=>sheet.path===path))||
      drawingMembers.get(frameFile(side))?.has(path);
  }
  function frameFile(side){const frame=frames.get(side);return frame?new URL(frame.src).searchParams.get('file'):null;}
  async function openSearchResult(result){
    if(result?.kind==='command'&&result.action==='sheet-tree'){
      await openWorkspaceView('schematic');
      const side=['head','pair'].find(side=>frameFile(side)&&!isBoard(frameFile(side)));
      if(side){pendingSearchResult={side,result};dispatchSearchResult();}
      return;
    }
    if(!globalThis.KiCadGitHub.filePath(result.path))throw Error('Invalid search result path.');
    if(result.kind==='draft'){
      const file=result.sourceFile||(isDrawing(result.path)?result.path:null);if(!file||!data.validPath(file))throw Error('Open the exact source PCB for this PrintView document first.');
      markWorkspace('draftsman');comparison.hidden=true;$('projectWorkspace').hidden=true;
      const frame=element('iframe');frame.title='PrintView source '+file;frame.src=chrome.runtime.getURL(isBoard(file)?'pcb-viewer.html':'schematic-viewer.html')+'?'+new URLSearchParams({repository:request.headRepository,ref:request.head,file,workspace:'1',headerViews:'1',headerSearch:'1',...providerContext});
      $('searchWorkspace').replaceChildren(frame);$('searchWorkspace').hidden=false;frames.set('search',frame);pendingSearchResult={side:'search',result:{...result,path:file}};return;
    }
    if(isDrawing(result.path)){
      tabEpoch++;pairEpoch++;pendingViewAction=null;
      const board=isBoard(result.path),mode=board?'layout':'schematic';
      let side=['head','pair'].find(side=>frameFile(side)===result.path||!board&&hasLoadedSheet(side,result.path));
      if(!side){
        let entry=result.path;
        if(!board){
          for(const [file,members]of drawingMembers)if(!isBoard(file)&&members.has(result.path)){entry=file;break;}
        }
        const sameType=isDrawing(request.file)&&isBoard(request.file)===board;
        if(sameType)throw Error('This sheet is unavailable in the open schematic.');
        displayDrawing(entry);
        side=entry===request.file?'head':'pair';
      }else if(activeWorkspace!==mode){
        markWorkspace(mode);
        if(pairedFile)pairView(side==='head'?'main':'companion');else setMode('head');
        toolbar.hidden=true;
      }
      if(result.view==='3d'||board&&drawingMode==='3d'){
        drawingMode='3d';
        for(const [key,button]of tabs){button.classList.toggle('active',key==='3d');button.setAttribute('aria-pressed',String(key==='3d'));}
      }else drawingMode=mode;
      pendingSearchResult={side,result};
      dispatchSearchResult();
      return;
    }
    const page=/\.pdf$/i.test(result.path)?'pdf-viewer.html':result.kind==='report'&&!/\.kicad_pro$/i.test(result.path)?'analysis-viewer.html':'project-viewer.html';
    markWorkspace(result.kind==='report'&&!/\.kicad_pro$/i.test(result.path)?'simulation':'project');comparison.hidden=true;$('projectWorkspace').hidden=true;$('simulationWorkspace').hidden=true;
    const frame=element('iframe');frame.title=result.label||result.path;frame.src=chrome.runtime.getURL(page)+'?'+new URLSearchParams({repository:request.headRepository,ref:request.head,file:result.path,projectOnly:'1',...(page==='analysis-viewer.html'?{workspaceProbe:'1'}:{}),...providerContext});
    $('searchWorkspace').replaceChildren(frame);$('searchWorkspace').hidden=false;
  }
  function mountWorkspaceSearch(){
    if(workspaceSearch||!globalThis.KiCadWorkspaceSearch)return;
    const scope={repository:request.headRepository,ref:request.head,file:entryFile,provider,host:providerContext.host||'https://github.com'};
    workspaceSearch=KiCadWorkspaceSearch.mount({document,host:globalThis,holder:$('workspaceSearchHost'),scope,
      project:{loadDrawing:readDrawing,loadInventory:()=>searchInventory(),openDrawings:[pairedFile||params.get('pairedFile')].filter(isDrawing)},
      activePath:()=>activeWorkspace==='schematic'?latestHierarchy?.hierarchy?.active:activeWorkspace==='layout'?(isBoard(request.file)?request.file:pairedFile):entryFile,request:async(type,extra)=>{const reply=await send({type,...scope,...extra});if(!reply?.ok)throw Error(reply?.error||'Project search unavailable.');return reply.result;},open:openSearchResult});
    addEventListener('pagehide',()=>workspaceSearch?.destroy(),{once:true});
  }
  async function searchInventory(){
    cancelFormatProbe();
    // Share the metadata read without showing a second loading dialog over the drawing.
    if(!inventoryPromise)inventoryPromise=send({type:'project-inventory',repository:request.headRepository,ref:request.head,file:entryFile}).then(reply=>{
      if(!reply?.ok||!Array.isArray(reply.result?.files)||reply.result.files.length>20000)throw Error(reply?.error||'Related file listing unavailable.');
      return rememberInventoryFormat(reply.result);
    }).catch(error=>{inventoryPromise=null;throw error;});
    return inventoryPromise;
  }
  function rememberInventoryFormat(result){
    inventoryFormat=data.projectFormat(result.files,result.format==='mixed'?'mixed':inventoryFormat);
    syncAltiumBadge(request.file);
    if(inventoryFormat==='mixed')for(const [side,frame]of frames){
      if(side!=='base')postToFrame(frame,{type:'kicad-review:command',command:'project-format',format:'mixed'});
    }
    return result;
  }
  globalThis.KiCadWorkspaceProjectFormat=(repository,ref)=>{
    if(repository!==request.headRepository||ref!==request.head)return null;
    if(inventoryFormat==='mixed')return 'mixed';
    if(inventoryPromise)return inventoryPromise.then(()=>inventoryFormat);
    if(!formatProbe){
      const loadId=crypto.randomUUID().replaceAll('-','');
      const pending=send({type:'project-inventory',repository,ref,file:entryFile,loadId,formatOnly:true}).then(reply=>{
        if(formatProbe?.loadId!==loadId||!reply?.ok||reply.result?.snapshotRef!==ref)return null;
        if(reply.result?.format==='mixed')rememberInventoryFormat(reply.result);
        return inventoryFormat;
      }).finally(()=>{if(formatProbe?.loadId===loadId)formatProbe=null;});
      formatProbe={loadId,pending};
    }
    return formatProbe.pending;
  };
  function sourceFor(file){if(!validEntry(file))return;const removed=request.status==='removed'&&file===request.file;const repo=removed?request.repository:request.headRepository,ref=removed?request.base:request.head;$('sourceLink').href=`${provider==='gitlab'?providerContext.host:'https://github.com'}/${repo}/${provider==='gitlab'?'-/blob':'blob'}/${encodeURIComponent(ref)}/${file.split('/').map(encodeURIComponent).join('/')}`;}
  function markWorkspace(name){pendingCommentLocation=null;if(!$('historyWorkspace').hidden)revisionPicker?.closeGraph?.({restoreFocus:false});activeWorkspace=name;if(name!=='layout'&&name!=='3d')drawingMode=name;workspaceTitle(name);const split=$('splitView');if(split){split.setAttribute('aria-pressed',String(name==='split'));split.title=name==='split'?'Return to one drawing':'Split schematic and layout';split.setAttribute('aria-label',name==='split'?'Unsplit':'Split view');} for(const [key,button]of tabs){button.classList.toggle('active',key===name);button.setAttribute('aria-pressed',String(key===name));}if($('searchWorkspace'))$('searchWorkspace').hidden=true;frames.delete('search');views.delete('search');if($('simulationWorkspace'))$('simulationWorkspace').hidden=name!=='simulation';comparison.hidden=['project','bom','simulation'].includes(name);if($('bomWorkspace'))$('bomWorkspace').hidden=name!=='bom';$('projectWorkspace').hidden=name!=='project';toolbar.hidden=true;revealWorkspaceTab();const activeFile=name==='project'?entryFile:name==='schematic'&&data.validPath(latestHierarchy?.hierarchy?.active)?latestHierarchy.hierarchy.active:name==='layout'?(isBoard(request.file)?request.file:pairedFile):request.file;sourceFor(activeFile);updateProjectIdentity(activeFile);}
  function setHistoryOpen(open){
    $('historyWorkspace').hidden=!open;
    const trigger=tabs.get('history');
    trigger?.setAttribute('aria-expanded',String(open));
    trigger?.setAttribute('aria-pressed',String(open));
    trigger?.classList.toggle('active',open);
  }
  function mountPicker(){if(pickerMounted||!isDrawing(request.file)||!globalThis.KiCadRevisionPicker)return;pickerMounted=true;revisionPicker=globalThis.KiCadRevisionPicker.mount({reviewRefs:hostedReview,reviewRepository,holder:$('projectTools'),workspaceHolder:$('historyWorkspace'),preloadHistory:!(hostedReview&&Number.isSafeInteger(reviewNumber)&&reviewNumber>0&&!request.base),trackBranchTip:true,branch:namedBranch,graphTrigger:()=>tabs.get('history'),onOpenGraph:()=>setHistoryOpen(true),onCloseGraph:()=>setHistoryOpen(false),request:{...request,pullNumber:undefined},openRevision:source=>location.assign(chrome.runtime.getURL('project-launcher.html')+'?'+new URLSearchParams({source})),getCurrentRef:()=>views.get('head')?.ref||request.head,send:message=>send(message),navigateComparison:query=>location.assign(`${chrome.runtime.getURL('browser-viewer.html')}?${query}`),navigate:query=>location.assign(`${chrome.runtime.getURL('browser-viewer.html')}?${query}`)});}
  function projectWorkspace(){
    if(!$('projectWorkspace').children.length){const frame=element('iframe');frame.title='Project settings and constraints';frame.src=chrome.runtime.getURL('project-viewer.html')+'?'+new URLSearchParams({repository:request.headRepository,ref:request.head,file:entryFile,projectOnly:'1',...providerContext});$('projectWorkspace').append(frame);frames.set('project',frame);frame.addEventListener('load',()=>{if(workspaceTheme)postToFrame(frame,{type:'kicad-review:command',command:'set-theme',...workspaceTheme});});}
    markWorkspace('project');$('changesPanel').hidden=true;
  }
  async function inventory(retry){cancelFormatProbe();if(!inventoryPromise)inventoryPromise=loadOperation('inventory','Finding project drawings',read=>read({type:'project-inventory',repository:request.headRepository,ref:request.head,file:entryFile}),retry).then(reply=>{if(!reply?.ok)throw Error(reply?.error||'Could not discover project drawings.');if(!Array.isArray(reply.result?.files)||reply.result.files.length>20000)throw Error('Invalid project inventory.');return rememberInventoryFormat(reply.result);}).catch(error=>{inventoryPromise=null;throw error;});return inventoryPromise;}
  function flushCrossSelection(side){
    if(!crossLinked||!['head','pair'].includes(side)||!views.has(side))return;
    const frame=frames.get(side);if(!frame)return;
    const hidden=side==='pair'?Boolean($('pairPanel')?.hidden):Boolean($('headPanel')?.hidden);
    if(hidden)return;
    const selection=pendingSelections.get(side)||(workspaceSelection&&workspaceSelection.frame!==frame?workspaceSelection.selection:null);
    if(!selection)return;
    if(postToFrame(frame,{type:'kicad-review:command',command:'highlight-related',selection}))pendingSelections.delete(side);
  }
  function displayDrawing(path){
    if(isDrawing(request.file)&&path!==request.file&&isBoard(path)===isBoard(request.file)){
      location.assign(chrome.runtime.getURL('browser-viewer.html')+'?'+new URLSearchParams({repository:request.headRepository,head:request.head,file:path,viewSession,...providerContext}));return;
    }
    if(!isDrawing(request.file)){request.file=path;request.oldFile=path;showProject('head',request.headRepository,request.head,path);mountPicker();}
    if(path===request.file){markWorkspace(isBoard(path)?'layout':'schematic');if(pairedFile)pairView('main');else setMode('head');flushCrossSelection('head');}
    else{if(path!==pairedFile)openPair(path);markWorkspace(isBoard(path)?'layout':'schematic');pairView('companion');flushCrossSelection('pair');}
    toolbar.hidden=true;status('');dispatchWorkspaceView();dispatchSimulationProbe();
  }
  async function chooseWorkspace(name){
    const epoch=++tabEpoch;pairEpoch++;if(name==='project'){projectWorkspace();return;}
    const wantsBoard=name==='layout';
    if(isDrawing(request.file)&&isBoard(request.file)===wantsBoard){displayDrawing(request.file);return;}
    if(pairedFile&&isBoard(pairedFile)===wantsBoard){displayDrawing(pairedFile);return;}
    status('Finding '+(wantsBoard?'PCB layouts':'schematic root sheets')+'…');
    try{const result=await inventory(()=>chooseWorkspace(name));if(epoch!==tabEpoch)return;
      const choices=result.files.map(file=>file.path).filter(path=>isDrawing(path)&&isBoard(path)===wantsBoard);
      const current=isDrawing(request.file)?data.matchingDrawingPath(choices,request.file):null;
      const path=current||data.matchingDrawingPath(choices,entryFile)||(choices.length===1?choices[0]:null);
      if(path){displayDrawing(path);return;}
      chooserMode='single';const select=$('companionSelect');select.replaceChildren(element('option','Choose '+(wantsBoard?'PCB layout':'schematic')));select.children[0].value='';for(const path of choices){const option=element('option',path);option.value=path;select.append(option);}$('pairChooser').hidden=false;
      status(choices.length?'Choose a drawing; multiple project files are available.':'No matching drawing found. Enter its repository-relative path.',!choices.length);
    }catch(error){if(epoch===tabEpoch)status(error.message,true);}
  }
  function revealWorkspaceTab(){tabs.get(activeWorkspace)?.scrollIntoView?.({block:'nearest',inline:'nearest'});}
  addEventListener('resize',revealWorkspaceTab);
  addEventListener('keydown',event=>{
    if(event.key.toLowerCase()!=='m'||event.shiftKey||event.ctrlKey||event.altKey||event.metaKey||event.defaultPrevented||event.repeat||event.isComposing)return;
    if(!['schematic','layout','3d','split'].includes(activeWorkspace)||!$('historyWorkspace').hidden)return;
    if(event.composedPath().some(node=>node?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName||'')))return;
    const side=['head','pair'].find(side=>views.has(side)&&frameFile(side)&&!isBoard(frameFile(side)))||['head','pair'].find(side=>views.has(side)&&frameFile(side));
    if(!side)return;
    event.preventDefault();
    postToFrame(frames.get(side),{type:'kicad-review:command',command:'sheet-map-shortcut'});
  });
  function headerIcon(node,name,label){
    node.title=label;node.setAttribute('aria-label',label);node.classList.add('workspace-header-icon');
    if(globalThis.KiCadUIIcons?.icon)node.replaceChildren(KiCadUIIcons.icon(name));
  }
  async function closeComparison(button){
    if(button.disabled)return;
    button.disabled=true;
    const file=views.get('head')?.file||frameFile('head')||entryFile;
    let ref=request.head,tipUnavailable=false;
    if(!request.pullNumber&&!globalThis.KiCadLocalRuntime&&!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime){
      status('Opening the latest design…');
      try{
        const reply=await send({type:'revision-resolve',repository:request.headRepository,ref:namedBranch||'HEAD',file});
        if(!reply?.ok||!/^[a-f0-9]{40}$/i.test(reply.result?.sha||''))throw Error('Branch tip is unavailable.');
        ref=reply.result.sha;
      }catch{tipUnavailable=true;}
    }
    const query=new URLSearchParams({repository:request.headRepository,head:ref,file,...providerContext});
    if(namedBranch)query.set('historyBranch',namedBranch);
    if(params.get('projectShell')==='1')query.set('projectShell','1');
    if(data.validKiCadProjectPath(params.get('variantProject')))query.set('variantProject',params.get('variantProject'));
    if(drawingMode==='3d'&&isBoard(file))query.set('view','3d');
    if(tipUnavailable)query.set('comparisonReturn','head');
    location.replace(chrome.runtime.getURL('browser-viewer.html')+'?'+query);
  }
  function mountProjectBranch(){
    if(globalThis.KiCadLocalRuntime||globalThis.KiCadVSCodeContext||globalThis.KiCadAndroidRuntime)return;
    const branchRequest=async(type,ref)=>{
      const response=await send({type,repository:request.headRepository,ref,file:entryFile});
      if(!response?.ok)throw Error(response?.error||'The repository could not be read.');
      return response.result;
    };
    globalThis.KiCadProjectLaunch?.mountBranchPicker($('workspaceBranchHost'),{
      current:namedBranch,defaultBranch:params.get('defaultBranch')==='1',ref:request.head,load:()=>branchRequest('revision-branches',request.head),
      resolve:name=>branchRequest('revision-resolve',name),
      onCompare:async(name,sha)=>{
        const file=activeWorkspaceFile()||entryFile,base=views.get('head')?.ref||request.head;
        if(!isDrawing(file))throw Error('Open a drawing before comparing branches.');
        if(base===sha)throw Error('Both branches point to the same commit.');
        const query=globalThis.KiCadRevisionPicker.comparisonQuery({...request,repository:request.headRepository,file,oldFile:file,pullNumber:null},base,sha);
        query.set('historyBranch',name);query.set('comparisonView','diff');
        location.assign(chrome.runtime.getURL('browser-viewer.html')+'?'+query);
      },
      navigate(name,sha){
        const common={repository:request.headRepository,ref:sha,head:sha,historyBranch:name,...providerContext};
        if(params.get('projectShell')==='1'&&parent!==globalThis){
          try{
            const outer=new URL(parent.location.href);
            const projectPage=new URL(chrome.runtime.getURL('project-viewer.html'));
            if(outer.protocol===projectPage.protocol&&outer.host===projectPage.host&&outer.pathname===projectPage.pathname&&
               outer.searchParams.get('repository')===request.headRepository&&globalThis.KiCadGitHub.filePath(outer.searchParams.get('file'))){
              const query=new URLSearchParams({...common,file:outer.searchParams.get('file'),drawing:activeWorkspaceFile()||entryFile});
              parent.location.assign(projectPage.href+'?'+query);
              return;
            }
          }catch{}
        }
        const query=new URLSearchParams({...common,file:entryFile});
        if(data.validKiCadProjectPath(params.get('variantProject')))query.set('variantProject',params.get('variantProject'));
        if(drawingMode==='3d'&&isBoard(entryFile))query.set('view','3d');
        location.assign(chrome.runtime.getURL('browser-viewer.html')+'?'+query);
      },
    });
  }
  function workspaceTabs(){const menu=element('details'),summary=element('summary','More'),panel=element('div');headerIcon(summary,'more','More workspace tools');menu.id='workspaceHelpers';summary.setAttribute('aria-label','More workspace tools');menu.append(summary,panel);workspaceHelpers=panel;$('projectTools').append(menu);menu.addEventListener('toggle',()=>{if(!menu.open)for(const sub of panel.querySelectorAll('details[open]'))sub.open=false;});panel.addEventListener('toggle',event=>{if(event.target?.tagName==='DETAILS'&&event.target.open)for(const sub of panel.querySelectorAll('details[open]'))if(sub!==event.target)sub.open=false;},true);addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains?.(event.target))menu.open=false;},true);addEventListener('kicad:outside-dismiss',()=>{menu.open=false;if(!$('pairChooser')?.hidden){tabEpoch++;pairEpoch++;$('pairChooser').hidden=true;if($('splitView'))$('splitView').disabled=false;}workspaceSearch?.dismiss?.();});addEventListener('keydown',event=>{if(event.key==='Escape'&&menu.open){const sub=panel.querySelector('details[open]');if(sub){sub.open=false;return;}menu.open=false;summary.focus?.();}});if(globalThis.KiCadReviewWorkspace?.mountNavigationHelp){const content=element('details');content.id='shortcutHelp';globalThis.KiCadReviewWorkspace.mountNavigationHelp(document,$('projectTools'),content);}if(!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime&&['chrome-extension:','moz-extension:'].includes(location.protocol)){const home=element('button');home.type='button';home.id='openProjectDashboard';home.title='Projects in this repository';home.setAttribute('aria-label','Projects in this repository');if(globalThis.KiCadUIIcons)home.append(KiCadUIIcons.icon('dashboard'));home.append(element('span','Projects'));home.addEventListener('click',()=>{
    const url=globalThis.KiCadProjectLaunch?.repositoryProjectsURL({repository:request.headRepository,ref:views.get('head')?.ref||request.head,file:entryFile,branch:namedBranch,...providerContext},p=>chrome.runtime.getURL(p));
    globalThis.open(url||chrome.runtime.getURL('dashboard.html'),'_blank','noopener');
  });$('workspaceTabs').append(home);}for(const [name,label,icon]of [['project','Project','folder'],['schematic','Schematic','sheet'],['layout','Layout','board'],['3d','3D','cube'],['bom','BoM','assembly'],['simulation','Simulation','analytics'],['analytics','Analytics','analytics'],['history','History','repository']]){const button=element('button');button.type='button';button.title=label;button.setAttribute('aria-label',label+' view');if(name==='history'){button.setAttribute('aria-expanded','false');button.setAttribute('aria-controls','historyWorkspace');button.setAttribute('aria-haspopup','dialog');}if(globalThis.KiCadUIIcons)button.append(KiCadUIIcons.icon(icon));button.append(element('span',label));button.addEventListener('click',()=>{menu.open=false;openWorkspaceView(name);});tabs.set(name,button);if(name==='project'){panel.append(button);}else $('workspaceTabs').append(button);}markWorkspace(activeWorkspace);}
  function projectControl(text,handler){const button=element('button',text);button.type='button';button.addEventListener('click',event=>{if($('workspaceHelpers'))$('workspaceHelpers').open=false;handler(event);});if(workspaceHelpers&&!['Split view','Theme'].includes(text)){workspaceHelpers.append(button);}else $('projectTools').append(button);return button;}
  function companionValid(path){return data.validPath(path)&&isBoard(path)!==isBoard(request.file);}
  function syncDrawingReviewPanes(suppressed=reviewPanesSuppressed){
    reviewPanesSuppressed=suppressed;
    for(const side of ['base','head','pair']){
      const frame=frames.get(side);
      if(!frame||!views.has(side)||(frame.dataset.reviewPanesSuppressed==='true')===suppressed)continue;
      if(postToFrame(frame,{type:'kicad-review:command',command:'review-pane-visibility',suppressed})){
        frame.dataset.reviewPanesSuppressed=String(suppressed);
      }
    }
  }
  function pairView(mode='both'){
    syncDrawingReviewPanes(activeWorkspace==='split');
    toolbar.hidden=Boolean(pairedFile);comparison.classList.toggle('single',!pairedFile);comparison.classList.toggle('paired',Boolean(pairedFile));comparison.classList.toggle('focus-pane',Boolean(pairedFile)&&mode!=='both');
    $('headKind').textContent=isBoard(request.file)?'PCB LAYOUT':'SCHEMATIC';$('basePanel').hidden=true;$('headPanel').hidden=mode==='companion';$('pairPanel').hidden=!pairedFile||mode==='main';$('changesPanel').hidden=true;
    if(mode==='both'){flushCrossSelection('head');flushCrossSelection('pair');}
  }
  function openPair(path,includeInSearch=false){
    if(!companionValid(path)){status('Choose a schematic and a PCB from the same repository revision.',true);return;}
    if(includeInSearch)workspaceSearch?.setCompanion?.(path);
    pairEpoch++;pairedFile=path;linked=false;
    markWorkspace('split');syncDrawingReviewPanes(true);
    showProject('pair',request.headRepository,request.head,path);
    if(crossLinked&&workspaceSelection?.selection)pendingSelections.set('pair',workspaceSelection.selection);
    $('pairRef').textContent=request.head.slice(0,12);$('pairKind').textContent=isBoard(path)?'PCB LAYOUT':'SCHEMATIC';pairView();$('pairControls').hidden=false;$('splitOptions').hidden=false;$('pairChooser').hidden=true;syncAltiumBadge(path);status('Cross-highlight uses saved symbol identities, unique references and unambiguous saved sheet-qualified net names. Cameras remain independent.');
  }
  function pairTools(){
    const split=projectControl('Split view',async()=>{tabEpoch++;if(activeWorkspace==='split'){closeSplit();return;}
      if(pairedFile){markWorkspace('split');pairView();return;}
      chooserMode='split';const epoch=++pairEpoch;$('pairChooser').hidden=false;split.disabled=true;
      try{const reply=await send({type:'drawing-files',repository:request.headRepository,ref:request.head,file:request.file});if(epoch!==pairEpoch)return;if(!reply?.ok)throw new Error(reply?.error||'Could not discover companion drawings.');
        const files=reply.result?.files;if(!Array.isArray(files)||files.length>1000)throw new Error('Invalid companion file listing.');const choices=files.filter(companionValid);$('companionSelect').replaceChildren(element('option','Choose companion drawing'));for(const path of choices){const option=element('option',path);option.value=path;$('companionSelect').append(option);}
        $('companionSelect').children[0].value='';if(choices.length===1){$('companionSelect').value=choices[0];openPair(choices[0]);}else status(choices.length?'Choose the paired schematic or PCB.':'No companion in this directory. Enter a repository-relative drawing path.');
      }catch(error){if(epoch===pairEpoch)status(error.message+' Enter a repository-relative companion path.',true);}finally{split.disabled=false;}
    });
    split.id='splitView';headerIcon(split,'split-view','Split view');split.title='Split schematic and layout';split.setAttribute('aria-pressed','false');
    const chooser=element('span');chooser.id='pairChooser';chooser.hidden=true;const select=element('select');select.id='companionSelect';select.setAttribute('aria-label','Companion drawing');select.addEventListener('change',()=>{if(select.value){tabEpoch++;pairEpoch++;if(chooserMode==='single')displayDrawing(select.value);else openPair(select.value,true);$('pairChooser').hidden=true;}});const path=element('input');path.id='companionPath';path.placeholder='Repository-relative companion path';path.setAttribute('aria-label','Companion path');const open=element('button','Open pair');open.addEventListener('click',()=>{tabEpoch++;pairEpoch++;const file=path.value.trim()||select.value;if(chooserMode==='single'){if(isDrawing(file)){displayDrawing(file);$('pairChooser').hidden=true;}else status('Enter a valid repository-relative drawing path.',true);}else openPair(file,true);});const close=element('button','×');close.type='button';close.id='closePairChooser';close.title='Close drawing chooser';close.setAttribute('aria-label','Close drawing chooser');const dismissChooser=()=>{tabEpoch++;pairEpoch++;chooser.hidden=true;split.disabled=false;split.focus?.();};close.addEventListener('click',dismissChooser);chooser.append(select,path,open,close);$('projectTools').append(chooser);
    addEventListener('pointerdown',event=>{if(!chooser.hidden&&!chooser.contains?.(event.target)&&!event.composedPath?.().includes(chooser)&&event.target!==split){tabEpoch++;pairEpoch++;chooser.hidden=true;split.disabled=false;}},true);
    addEventListener('keydown',event=>{if(event.key==='Escape'&&!chooser.hidden){event.preventDefault?.();dismissChooser();}});
    const detail=element('details'),splitSummary=element('summary');detail.className='split-options';detail.id='splitOptions';detail.hidden=true;if(globalThis.KiCadUIIcons)splitSummary.append(globalThis.KiCadUIIcons.icon('compare'));splitSummary.append(element('span','Split options'));detail.append(splitSummary);const controls=element('span');controls.id='pairControls';controls.hidden=true;detail.append(controls);
    const add=(text,handler)=>{const node=element('button',text);node.type='button';node.addEventListener('click',()=>{if($('workspaceHelpers'))$('workspaceHelpers').open=false;handler();});controls.append(node);return node;};
    const sync=projectControl('Cross-select',()=>{crossSelectionState(!crossLinked);sendCommand('detach-sync',{enabled:crossLinked});});sync.id='crossSelectToggle';sync.setAttribute('aria-pressed','true');sync.title='Toggle cross-selection across schematic, layout and detached views';sync.setAttribute('data-icon','link');
    add('Both panes',()=>pairView());add(isBoard(request.file)?'PCB only':'Schematic only',()=>pairView('main'));add(isBoard(request.file)?'Schematic only':'PCB only',()=>pairView('companion'));const stack=add('Stack panes',()=>{comparison.classList.toggle('vertical');});
    function closeSplit(){
      tabEpoch++;pairEpoch++;
      markWorkspace(isBoard(request.file)?'layout':'schematic');
      pairView('main');status('');
    }(workspaceHelpers||$('projectTools')).append(detail);
    const theme=projectControl('Theme',()=>{const next=(workspaceTheme?.drawingTheme||document.body?.dataset?.drawingTheme||'dark')==='dark'?'light':'dark';applyWorkspaceTheme({uiTheme:next,drawingTheme:next});});themeControl=theme;theme.id='workspaceTheme';headerIcon(theme,'theme','Toggle light / dark in all open panes');theme.setAttribute('aria-pressed',String((workspaceTheme?.drawingTheme||'dark')==='dark'));
    if(!request.base){
      const fitPanes=projectControl('Fit panes',()=>sendCommand('fit-drawing'));
      fitPanes.setAttribute('data-icon','fit');
    }
    if(workspaceHelpers)globalThis.KiCadUIIcons?.decorate?.(workspaceHelpers);
    const initial=params.get('pairedFile');if(initial){if(companionValid(initial))openPair(initial);else status('Invalid companion drawing path.',true);}
  }
  addEventListener('message',event=>{if(event.origin===origin()&&event.source===$('bomWorkspace')?.querySelector?.('iframe')?.contentWindow&&event.data?.type==='kicad-bom:back'){openWorkspaceView(bomReturnWorkspace&&bomReturnWorkspace!=='bom'?bomReturnWorkspace:(isBoard(request.file)?'layout':'schematic'));return;}if(event.origin===origin()&&[...frames.values()].some(frame=>frame.contentWindow===event.source)&&event.data?.type==='kicad-review:detach-state'&&typeof event.data.enabled==='boolean'){crossSelectionState(event.data.enabled);dispatchEvent(new CustomEvent('kicad-review:detach-state',{detail:{enabled:event.data.enabled}}));}});
  addEventListener('kicad-review:detach-sync',event=>{if(typeof event.detail?.enabled==='boolean'){crossSelectionState(event.detail.enabled);for(const frame of frames.values())postToFrame(frame,{type:'kicad-review:command',command:'detach-sync',enabled:event.detail.enabled});}});
  addEventListener('kicad-review:detach-view',async event=>{const mode=event.detail?.mode;
   if(mode==='workspace'){
    try{
     const reply=await send({type:'open-viewer-window',repository:request.headRepository,ref:request.head,file:request.file,...(pairedFile?{pairedFile}:{})});
     if(!reply?.ok)throw Error(reply?.error||'Could not open workspace window.');
    }catch(error){status(error.message,true);}
    return;
   }
   if(mode==='simulation'){
    try{
     if(globalThis.KiCadVSCodeContext||globalThis.KiCadAndroidRuntime||globalThis.KiCadLocalRuntime&&!globalThis.KiCadLocalWorkspace?.openDetached)
      throw Error('Independent Simulation windows are unavailable in this host.');
     const search=$('searchWorkspace');
     const frame=(activeWorkspace==='simulation'&&!search.hidden?search.children[0]:null)||$('simulationWorkspace').children[0];
     const source=frame?.src?new URL(frame.src):null;
     const analysisPage=new URL(chrome.runtime.getURL('analysis-viewer.html'));
     const hasAnalysis=source?.protocol===analysisPage.protocol&&source?.host===analysisPage.host&&source.pathname===analysisPage.pathname;
     if(hasAnalysis){
      const detach=frame.contentWindow?.KiCadDetachSimulation;
      if(detach){detach();return;}
     }
     const projectContext={repository:request.headRepository,ref:request.head,...providerContext};
     const savedReport=hasAnalysis&&source.searchParams.get('library')!=='1';
     globalThis.KiCadDetachedView?.openSimulation({...projectContext,base:location.href,
      file:savedReport?source.searchParams.get('file'):entryFile,
      drawingFile:source?.searchParams.get('drawingFile')||activeWorkspaceFile(),
      resultView:savedReport?source.searchParams.get('resultView'):undefined,library:!savedReport,
      uiTheme:workspaceTheme?.uiTheme,allowLocal:Boolean(globalThis.KiCadLocalRuntime)});
    }catch(error){status(error.message,true);}
    return;
   }
   if(!['schematic','layout','3d'].includes(mode))return;globalThis.KiCadDetachedView?.chooser({mode,current:request.file,unavailable:Boolean(globalThis.KiCadVSCodeContext||globalThis.KiCadLocalRuntime&&!globalThis.KiCadLocalWorkspace?.openDetached||globalThis.KiCadAndroidRuntime),getEntries:async()=>(await inventory()).files,buildURL:file=>KiCadDetachedView.url({base:location.href,mode,file,repository:request.headRepository,ref:request.head,provider,host:providerContext.host,session:viewSession,allowLocal:Boolean(globalThis.KiCadLocalRuntime&&globalThis.KiCadLocalWorkspace?.openDetached)}),onError:message=>status(message,true)});});
  function status(message, error = false) {
    if(request.pullNumber&&!request.base&&!reviewNumber)message="PR head loaded; merge-base comparison unavailable. "+message;
    $("status").textContent = message; $("status").classList.toggle("error", error);
    $("status").hidden=Boolean(pairedFile)&&!error;
    $("projectTools").title=pairedFile&&!error?message:"";
  }
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function control(label, icon, handler, mode) {
    const button = element("button", label);
    button.type = "button";
    button.classList.add("comparison-control");
    button.setAttribute("aria-label", label);
    button.title = label;
    if (globalThis.KiCadUIIcons) {
      button.replaceChildren(KiCadUIIcons.icon(icon), element("span", label));
    }
    if (mode) button.dataset.mode = mode;
    button.addEventListener("click", handler);
    toolbar.append(button);
    return button;
  }

  const comparisonViewportObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(alignComparisonViewport)
    : null;

  function comparisonViewport(frame) {
    return frame?.contentDocument?.getElementById("drawingHost");
  }

  function alignComparisonViewport() {
    if (comparisonMode !== "slider") return;
    const base = frames.get("base"), head = frames.get("head");
    const baseDrawing = comparisonViewport(base), headDrawing = comparisonViewport(head);
    if (!baseDrawing || !headDrawing) {
      comparison.dataset.wipeAligned = "false";
      return;
    }
    // Both frames share one grid cell. Intersect their drawing bands so the
    // head ribbon remains intact and the wipe only crosses drawn content.
    const before = baseDrawing.getBoundingClientRect();
    const after = headDrawing.getBoundingClientRect();
    const top = Math.max(0, before.top, after.top);
    const bottom = Math.min(base.clientHeight, head.clientHeight, before.bottom, after.bottom);
    comparison.dataset.wipeAligned = String(bottom > top);
    if (bottom <= top) return;
    comparison.style.setProperty("--wipe-top", top + "px");
    comparison.style.setProperty("--wipe-bottom", Math.max(0, head.clientHeight - bottom) + "px");
  }
  function setMode(mode) {
    if(pairedFile){pairView(mode==='base'?'companion':mode==='head'?'main':'both');return;}
    comparisonMode=mode;
    comparison.dataset.mode=mode;
    const slider=mode==='slider',diffMode=mode==='diff';
    syncDrawingReviewPanes(slider||diffMode);
    comparison.classList.toggle("single", mode !== "compare");
    $('comparisonDivider').hidden=$('comparisonWipe').hidden=!slider;
    if($('comparisonDiffBar'))$('comparisonDiffBar').hidden=!diffMode;
    if(slider||diffMode){linked=true;relayView('head','base');}
    if(diffMode){
      if(!changes)loadChanges();
      sendComparisonHighlights('base');sendComparisonHighlights('head');
    }
    const link=$('linkComparisonViews');
    if(link){
      link.hidden=!["compare","diff"].includes(mode);
      link.setAttribute('aria-pressed',String(linked));
      link.classList.toggle('active',linked);
    }
    if(activeChange)showProperties(activeChange);
    $("basePanel").hidden = !request.base || mode === "head";
    $("headPanel").hidden = mode === "base";
    alignComparisonViewport();
    toolbar.querySelectorAll("[data-mode]").forEach((button) => {
      button.classList.toggle("active", button.dataset.mode === mode);
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    });
  }
  function origin() {
    const own = new URL(chrome.runtime.getURL("browser-viewer.html"));
    return `${own.protocol}//${own.host}`;
  }
  function sendCommand(command, extra = {}) {
    for (const frame of frames.values()) postToFrame(frame,{ type: "kicad-review:command", command, ...extra });
  }
  function showProject(side, repository, ref, file, position = null) {
    const holder = $(side + "Drawing");
    const previous = frames.get(side);
    if (request.base && previous && side !== "pair") {
      comparisonViewportObserver?.unobserve(previous);
      const oldDrawing = comparisonViewport(previous);
      if (oldDrawing) comparisonViewportObserver?.unobserve(oldDrawing);
    }
    holder.replaceChildren(); frames.delete(side); views.delete(side);pendingSelections.delete(side);
    if (!repository || !ref || !file) {
      holder.className = "placeholder";
      holder.textContent = "This design is absent in this revision.";
      return;
    }
    holder.className = "drawing";
    const viewer = element("iframe");viewer.allow="camera";
    viewer.title = `${file} at ${ref.slice(0, 12)}`;
    const query = new URLSearchParams({ repository, ref, file, workspace: '1', headerViews:'1',...(globalThis.KiCadWorkspaceSearch?{headerSearch:'1'}:{}),viewSession, ...providerContext });
    if(reviewPanesSuppressed){
      query.set('reviewPanes','hidden');
      viewer.dataset.reviewPanesSuppressed='true';
    }
    const variantProject=params.get('variantProject');
    if(data.validKiCadProjectPath(variantProject))query.set('variantProject',variantProject);
    if(file===entryFile&&params.get('focusNet')&&params.get('focusNet').length<=500)query.set('focusNet',params.get('focusNet'));
    const probeResult=params.get('probeResult');
    if(side==='head'&&file===entryFile&&data.validSimulationProbePath(probeResult)){
      query.set('probeResult',probeResult);
      for(const [key,value]of Object.entries(data.simulationProbeOptions(params)))query.set(key,value);
    }
    if (request.pullNumber) { query.set("pullNumber", request.pullNumber); query.set("pullRepository", request.pullRepository); }
    if(!position&&file===entryFile&&params.has('focusX')&&params.has('focusY')&&[params.get('focusX'),params.get('focusY')].every(n=>Number.isFinite(Number(n))&&Math.abs(Number(n))<=1e6))position={x:Number(params.get('focusX')),y:Number(params.get('focusY')),uuid:params.get('focusUuid')};
    const focusUuid=position?.uuid||(file===entryFile?params.get('focusUuid'):null);
    if(typeof focusUuid==='string'&&focusUuid.length<=200)query.set('focusUuid',focusUuid);
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      query.set("focusX", position.x); query.set("focusY", position.y);
    }
    if(position&&file===entryFile)for(const key of ['focusW','focusH']){
      const size=Number(params.get(key));if(Number.isFinite(size)&&size>0&&size<=1e6)query.set(key,size);
    }
    viewer.src = `${chrome.runtime.getURL(isBoard(file) ? "pcb-viewer.html" : "schematic-viewer.html")}?${query}`;
    holder.append(viewer); frames.set(side, viewer);
    if (request.base && side !== "pair") {
      comparisonViewportObserver?.observe(viewer);
      viewer.addEventListener("load", () => {
        if (frames.get(side) !== viewer) return;
        const drawing = comparisonViewport(viewer);
        if (drawing) comparisonViewportObserver?.observe(drawing);
        alignComparisonViewport();
      });
      alignComparisonViewport();
    }
  }
  addEventListener('message',event=>{if(event.source===parent&&event.origin===origin()&&event.data?.type==='kicad-review:open-sheet'&&data.validPath(event.data.file)&&/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(event.data.file))postToFrame(frames.get('head'),{type:'kicad-review:command',command:'open-sheet',file:event.data.file});});
  addEventListener('message',event=>{
    if(event.origin!==origin()||event.source!==$('projectWorkspace').children[0]?.contentWindow)return;
    if(event.data?.type==='kicad-review:project-ready'){if(event.data.format==='mixed'){inventoryFormat='mixed';syncAltiumBadge(request.file);}if(latestHierarchy)postToWindow(event.source,latestHierarchy);return;}
    if(!isDrawing(event.data?.file))return;
    if(event.data.type==='kicad-review:project-sheet'&&!isBoard(event.data.file)){
      const side=!isBoard(request.file)?'head':'pair';if(!frames.has(side))return;
      postToFrame(frames.get(side),{type:'kicad-review:command',command:'open-sheet',file:event.data.file});markWorkspace('schematic');if(pairedFile)pairView(side==='head'?'main':'companion');else setMode('head');toolbar.hidden=true;return;
    }
    if(event.data.type==='kicad-review:project-drawing'){tabEpoch++;displayDrawing(event.data.file);}
  });
  addEventListener('message',event=>{
    if(event.origin!==origin())return;
    if(event.data?.type==='kicad-review:probe-simulation'&&activeWorkspace==='simulation'){
      const source=[$('simulationWorkspace'),$('searchWorkspace')].filter(holder=>!holder.hidden)
        .map(holder=>holder.firstElementChild).find(frame=>frame?.contentWindow===event.source);
      if(!source)return;
      const url=new URL(source.src);
      if(url.href.split('?')[0]!==chrome.runtime.getURL('analysis-viewer.html')||
         url.searchParams.get('repository')!==request.headRepository||url.searchParams.get('ref')!==request.head)return;
      const pending=data.simulationProbeRequest(event.data,request.head);
      if(pending)void openSimulationProbe(pending,source);
      else status('The saved waveform could not be linked to this revision.',true);
    }
    if(event.data?.type==='kicad-review:close-simulation'&&activeWorkspace==='simulation'){
      const target=simulationReturnWorkspace&&simulationReturnWorkspace!=='simulation'?simulationReturnWorkspace:(isBoard(request.file)?'layout':'schematic');
      if(target==='split'&&pairedFile){markWorkspace('split');pairView();return;}
      if(target==='history'){void openWorkspaceView(isBoard(request.file)?'layout':'schematic').then(()=>openWorkspaceView('history'));return;}
      void openWorkspaceView(target);
      return;
    }
    if(event.data?.type==='kicad-review:return-simulation'&&activeWorkspace==='schematic'&&
       ['head','pair'].some(side=>frames.get(side)?.contentWindow===event.source)){
      pendingSimulationProbe=null;
      const search=$('searchWorkspace');
      if(simulationReturnFrame&&search.firstElementChild===simulationReturnFrame){
        markWorkspace('simulation');$('simulationWorkspace').hidden=true;search.hidden=false;
      }else void openWorkspaceView('simulation');
    }
  });
  function normalizedFile(side, file) {
    return side === "base" && file === request.oldFile ? request.file : file;
  }
  function relayView(from, to) {
    const source = views.get(from), target = views.get(to);
    if (!linked || !source || !target || normalizedFile(from, source.file) !== normalizedFile(to, target.file)) return;
    postToFrame(frames.get(to),{ type: "kicad-review:command", command: "set-view",
      file: target.file, view: source.view });
  }
  addEventListener("message", (event) => {
    if (event.origin !== origin() || event.data?.type !== "kicad-review:view" ||
        !["ready", "change"].includes(event.data.phase) || !data.validPath(event.data.file) ||
        !globalThis.KiCadViewState.valid(event.data.view)) return;
    const side = [...frames].find(([, frame]) => frame.contentWindow === event.source)?.[0];
    if (!side) return;
    views.set(side, { file: event.data.file, view: event.data.view,ref:/^[a-f0-9]{40}$/i.test(event.data.ref||'')?event.data.ref:views.get(side)?.ref });
    if(event.data.phase==='ready'&&!workspaceTheme&&side==='head'&&['light','dark'].includes(event.data.uiTheme)&&['light','dark'].includes(event.data.drawingTheme))applyWorkspaceTheme({uiTheme:event.data.uiTheme,drawingTheme:event.data.drawingTheme,uiScale:workspaceScale!=='1'?workspaceScale:event.data.uiScale},false);
    if(event.data.phase==='ready'&&workspaceTheme)postToWindow(event.source,{type:'kicad-review:command',command:'set-theme',theme:workspaceTheme.drawingTheme,...workspaceTheme});
    else if(event.data.phase==='ready'&&workspaceScale!=='1')postToWindow(event.source,{type:'kicad-review:command',command:'set-theme',theme:event.data.drawingTheme||'dark',uiTheme:event.data.uiTheme||'dark',drawingTheme:event.data.drawingTheme||'dark',uiScale:workspaceScale});
    if(event.data.phase==='ready'){syncDrawingReviewPanes();dispatchWorkspaceView();dispatchSearchResult();dispatchCommentLocation();dispatchSimulationProbe();if(side!=='base'&&bomAssembly)postToWindow(event.source,{type:'kicad-review:command',command:'assembly-variant',repository:request.headRepository,ref:request.head,file:new URL(frames.get(side).src).searchParams.get('file'),...bomAssembly});if(side==='bom'){if(bomMode==='3d')postToWindow(event.source,{type:'kicad-review:command',command:'workspace-view',mode:'3d',...(bomSelection?{selection:bomSelection}:{})});else if(bomSelection)postToWindow(event.source,{type:'kicad-review:command',command:'highlight-related',selection:bomSelection});}}
    if(event.data.phase==='ready'){
      const selection=pendingSelections.get(side)||(crossLinked&&['head','pair'].includes(side)&&workspaceSelection&&workspaceSelection.frame!==frames.get(side)?workspaceSelection.selection:null);
      if(selection){
        if(!pairedFile||!crossLinked||postToFrame(frames.get(side),{type:'kicad-review:command',command:'highlight-related',selection}))pendingSelections.delete(side);
      }
    }
    const frame=frames.get(side);
    if(pendingCommentRefresh.has(frame)&&postToFrame(frame,refreshCommentsCommand))pendingCommentRefresh.delete(frame);
    if(changes&&['base','head'].includes(side))sendComparisonHighlights(side);
    if (event.data.phase === "ready") {
      relayView("head", "base");
      if ((side === "head" || (side === "base" && request.status === "removed")) && !request.pullNumber) globalThis.KiCadUITour?.autoStart?.({ document });
    }
    else relayView(side, side === "base" ? "head" : "base");
  });
  addEventListener('message',(event)=>{
    if(event.origin!==origin())return;const side=[...frames].find(([,frame])=>frame.contentWindow===event.source)?.[0];if(!side)return;
    if(event.data?.type==='kicad-review:theme'){
      const message=event.data,source=new URL(frames.get(side).src);if(message.repository!==source.searchParams.get('repository')||message.ref!==source.searchParams.get('ref')&&message.ref!==views.get(side)?.ref||message.file!==source.searchParams.get('file')||!['light','dark'].includes(message.uiTheme)||!['light','dark'].includes(message.drawingTheme))return;
      if(workspaceTheme&&!views.has(side)&&side!=='project'||!workspaceTheme&&side!=='head'&&side!=='project')return;
      const nextScale=message.uiScale!==undefined?validScale(message.uiScale):workspaceScale;
      if(workspaceTheme?.uiTheme===message.uiTheme&&workspaceTheme?.drawingTheme===message.drawingTheme&&workspaceScale===nextScale)return;applyWorkspaceTheme({...message,uiScale:nextScale});return;
    }
    if(event.data?.type==='kicad-review:open-comment-view'){
      if(['head','pair','bom'].includes(side))openCommentLocation(event.data.target);
      return;
    }
    if(event.data?.type==='kicad-review:bom-hover'){
      const selection=event.data.selection;
      if(side==='bom'&&activeWorkspace==='bom'&&(selection===null||selection?.kind==='part'&&globalThis.KiCadPairedReview?.validSelection(selection)))bomBrowser?.hover(selection);
      return;
    }
    if(event.data?.type==='kicad-review:selection'&&globalThis.KiCadPairedReview?.validSelection(event.data.selection)&&activeWorkspace==='bom'){bomSelection=event.data.selection;bomBrowser?.select(event.data.selection);if(crossLinked)for(const [target,frame]of frames)if(target!==side&&target!=='base')postToFrame(frame,{type:'kicad-review:command',command:'highlight-related',selection:event.data.selection});return;}
    if(event.data?.type==='kicad-review:assembly-variant'){
      const message=event.data,frameSource=new URL(frames.get(side).src);if(!['head','pair','bom'].includes(side)||message.repository!==request.headRepository||message.ref!==request.head||message.file!==frameSource.searchParams.get('file')||!isDrawing(message.rootFile)||typeof message.variant!=='string'||(message.variant.length>64&&!KiCadDesignModel.isNativeVariantId(message.variant)))return;
      try{const raw=JSON.stringify(message.config??{schemaVersion:1,variants:[]});if(raw.length>1024*1024)return;const config=KiCadDesignModel.parseVariantConfig(raw,'variants.json');if(message.variant!=='default'&&!KiCadDesignModel.isNativeVariantId(message.variant)&&!config.variants.some(v=>v.id===message.variant))return;if(!views.has(side)&&bomAssembly)return;setBomVariant(message.variant,config,side);}catch{}return;
    }
    if(event.data?.type==='kicad-review:focus-project-search'){workspaceSearch?.input.focus();workspaceSearch?.input.select?.();return;}
    if(event.data?.type==='kicad-review:hierarchy'&&['head','pair'].includes(side)&&!isBoard(new URL(frames.get(side).src).searchParams.get('file'))){latestHierarchySide=side;latestHierarchy={...event.data,repository:request.headRepository,ref:request.head};if(activeWorkspace==='schematic'){sourceFor(latestHierarchy.hierarchy?.active);updateProjectIdentity(latestHierarchy.hierarchy?.active);}postToWindow(parent,latestHierarchy);postToFrame($('projectWorkspace').children[0],latestHierarchy);return;}
    if(event.data?.type==='kicad-review:comments-changed'){
      for(const [name,frame] of frames){
        if(name===side||!['head','pair','bom','base'].includes(name))continue;
        if(!views.has(name)||!postToFrame(frame,refreshCommentsCommand))pendingCommentRefresh.add(frame);
        else pendingCommentRefresh.delete(frame);
      }
      return;
    }
    if(!crossLinked||!['head','pair'].includes(side)||event.data?.type!=='kicad-review:selection'||!globalThis.KiCadPairedReview?.validSelection(event.data.selection))return;
    workspaceSelection={frame:frames.get(side),selection:event.data.selection};
    if(!pairedFile)return;
    const target=side==='head'?'pair':'head';
    const targetHidden=target==='pair'?Boolean($('pairPanel')?.hidden):Boolean($('headPanel')?.hidden);
    if(targetHidden||!views.has(target)||!postToFrame(frames.get(target),{type:'kicad-review:command',command:'highlight-related',selection:event.data.selection})){
      pendingSelections.set(target,event.data.selection);
    }
  });
  document.addEventListener?.('visibilitychange',()=>{
    if(document.hidden||!crossLinked)return;
    flushCrossSelection('head');flushCrossSelection('pair');
  });
  function updateDiffLegend(){
    if(!$('diffAddedCount')||!changes)return;
    let added=0,removed=0,modified=0;
    for(const c of changes.changes){if(c.status==='added')added++;else if(c.status==='removed')removed++;else if(c.status==='modified')modified++;}
    $('diffAddedCount').textContent=`+${added} Added`;
    $('diffRemovedCount').textContent=`−${removed} Removed`;
    $('diffModifiedCount').textContent=`~${modified} Modified`;
  }
  function sendComparisonHighlights(side){
    if(!changes||!['slider','compare','diff','base','head'].includes(comparisonMode))return;
    updateDiffLegend();
    const frame=frames.get(side),view=views.get(side);
    if(!frame||!view)return;
    const file=normalizedFile(side,view.file),key=side==='base'?'before':'after';
    const changeKind=side==='base'?'removed':'added';
    const ids=new Set(),modIds=new Set();
    for(const change of changes.changes){
      if(change.path!==file||!change[key]?.uuid||change[key].uuid.length>128)continue;
      if(change.status===changeKind&&ids.size<200)ids.add(change[key].uuid);
      else if(change.status==='modified'&&modIds.size<200)modIds.add(change[key].uuid);
    }
    const variantLabels=variantChanges.filter(change=>change[key]).map(change=>[change.label,change.status]);
    const moves=KiCadDesignDiff.movementArrows(changes.changes.filter(c=>c.path===file),modIds);
    const colorDiffMode=comparisonMode==='diff';
    const signature=JSON.stringify([view.file,changeKind,[...ids],[...modIds],variantLabels,colorDiffMode,moves]);
    if(frame.dataset.comparisonHighlights===signature)return;
    if(postToFrame(frame,{type:'kicad-review:command',command:'comparison-highlight',file:view.file,uuids:[...ids],modifiedUuids:[...modIds],comparisonColor:true,colorDiffMode,moves,changeKind,variantLabels}))frame.dataset.comparisonHighlights=signature;
  }
  function focusChange(change) {
    if (comparisonMode!=='slider'&&change.before && !change.after) setMode("base");
    else if (comparisonMode!=='slider'&&change.after && !change.before) setMode("head");
    for (const side of ["base", "head"]) {
      if(change.kind==='variant')break;
      const object = side === "base" ? change.before : change.after;
      const frame = frames.get(side);
      if (!object || !frame) continue;
      const file = side === "base" && change.path === request.file ? request.oldFile : change.path;
      const position = linked && change.before && change.after ? change.after.position || object.position : object.position;
      const current = new URL(frame.src);
      if ((views.get(side)?.file || current.searchParams.get("file")) !== file) {
        showProject(side, side === "base" ? request.repository : request.headRepository,
          side === "base" ? request.base : request.head, file, position);
      } else if (position && !postToFrame(frame,{type:"kicad-review:command",command:"focus",position})) {
        showProject(side,side==="base"?request.repository:request.headRepository,
          side==="base"?request.base:request.head,file,position);
      }
    }
    showProperties(change);
  }
  function showProperties(change) {
    activeChange=change;
    const inline=comparisonMode==='slider';
    const panel = $("changeProperties"); panel.replaceChildren();
    for(const row of $("changeList").children){
      if(row.dataset.changeId)row.setAttribute("aria-pressed",String(row.dataset.changeId===change.id));
    }
    panel.append(element("h3", change.label), element("p", `${change.kind} · ${change.path} · ${change.status}`));
    const saved = (object) => {
      const properties = { ...object?.properties };
      delete properties["Source fingerprint"];
      return { ...properties,
        ...(object?.position ? { "X (mm)": object.position.x, "Y (mm)": object.position.y } : {}) };
    };
    const before = saved(change.before), after = saved(change.after);
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    const table = element("table"); table.append(element("caption", "Saved properties: base → head"));
    const header = element("tr");
    for (const text of inline?["Property","Base → Head"]:["Property","Base","Head"]) header.append(element("th", text));
    table.append(header);
    for (const key of keys) {
      const row = element("tr");
      const hadValue=before[key]!==undefined, hasValue=after[key]!==undefined;
      const left=hadValue?String(before[key]):"—", right=hasValue?String(after[key]):"—";
      const changed=hadValue!==hasValue||left!==right;
      if(changed)row.className=hadValue&&hasValue?'changed-property':hadValue?'removed-property':'added-property';
      row.append(element("th",key));
      if(inline){
        const cell=element("td",changed?undefined:right);
        if(changed){
          if(hadValue)cell.append(element(hasValue?"span":"del",left));
          if(hadValue&&hasValue)cell.append(element("span"," → "));
          if(hasValue)cell.append(element("ins",right));
        }
        row.append(cell);
      }else{
        const previous=element("td",left),next=element("td",right);
        if(hadValue&&!hasValue)previous.className="previous-value";
        if(changed&&hasValue)next.className="new-value";
        row.append(previous,next);
      }
      table.append(row);
    }
    panel.append(table);
    if (change.status === "modified" && keys.every((key) => before[key] === after[key])) {
      panel.append(element("p", "Other saved drawing data changed. Compare the drawings or open GitHub source for details."));
    }
  }
  function renderChanges() {
    const list = $("changeList"); list.replaceChildren();
    if (!changes) return;
    const query = $("changeSearch").value.trim().toLowerCase(), filter = $("changeFilter").value;
    const domain=$('changeDomain').value;
    const visible = [...changes.changes,...variantChanges].filter(item=>{
      if(filter!=='all'&&item.status!==filter)return false;
      if(domain==='bom'&&!['symbol','footprint'].includes(item.kind))return false;
      if(domain==='variant'&&item.kind!=='variant'&&![...Object.keys(item.before?.properties||{}),...Object.keys(item.after?.properties||{})].some(key=>key.startsWith('Variant · ')&&item.before?.properties?.[key]!==item.after?.properties?.[key]))return false;
      return !query||[item.label,item.kind,item.path,...Object.entries(item.before?.properties||{}).flat(),...Object.entries(item.after?.properties||{}).flat()].join(' ').toLowerCase().includes(query);
    });
    $("changeCount").textContent = `${changes.counts.added} added · ${changes.counts.removed} removed · ${changes.counts.modified} modified`;
    for (const change of visible) {
      const button = element("button"); button.type = "button"; button.className = "change-row " + change.status;
      button.dataset.changeId=change.id;
      button.setAttribute("aria-pressed",String(activeChange?.id===change.id));
      button.title=change.label+" · "+change.path;
      const summary=element("div");summary.className="change-summary";
      const title=element("strong",change.label);
      const source=element("small",`${change.kind} · ${change.path.split("/").at(-1)}`);
      const badge=element("span",change.status);badge.className="change-badge";
      summary.append(title,source);
      button.append(summary,badge);
      button.addEventListener("click", () => focusChange(change)); list.append(button);
    }
    if (!visible.length) list.append(element("p", changes.changes.length ? "No changes match this filter." : "No saved drawing objects changed."));
  }
  async function project(repository, ref, file, absent,read=send) {
    if (absent) return [];
    const reply = await read({ type: "project", repository, ref, file });
    if (!reply?.ok) throw new Error(reply?.error || "Could not load saved KiCad objects.");
    return reply.result;
  }
  function loadChanges() {
    if (loading) return loading;
    $("changeCount").textContent = "Comparing saved KiCad objects…";
    loading = loadOperation('changes','Comparing saved objects',async(read,check) => {
      const [base, head] = await Promise.all([
        project(request.repository, request.base, request.oldFile, request.status === "added",read),
        project(request.headRepository, request.head, request.file, request.status === "removed",read)
      ]);
      check();const normalized = base.map((file) => ({ ...file, path: file.path === request.oldFile ? request.file : file.path }));
      changes = globalThis.KiCadDesignDiff.compareProjects(normalized, head);
      renderChanges();
      sendComparisonHighlights('base');sendComparisonHighlights('head');
      if(initialComparison&&changes.changes.length&&!activeChange)showProperties(changes.changes[0]);
      if(initialComparison)void compareVariantNames(base,head);
    },()=>loadChanges()).catch((error) => {
      $("changeCount").textContent = error.message || String(error);
      loading = null;
    });
    return loading;
  }
  async function compareVariantNames(base,head){
    const names=globalThis.KiCadDesignModel?.projectVariantNames;
    if(!names)return;
    const read=async(side,files)=>{
      const entry=side==='base'?request.oldFile:request.file;
      const rootFile=(!isBoard(entry)&&data.rootSheetPath(files,entry))||entry;
      const linked=params.get('variantProject');
      const path=data.validKiCadProjectPath(linked)?linked:rootFile.replace(/\.kicad_(sch|pcb)$/i,'.kicad_pro');
      if(!data.validKiCadProjectPath(path)||!files.length)return null;
      const response=await send({type:'project-file',repository:side==='base'?request.repository:request.headRepository,ref:request[side],file:path});
      if(!response?.ok||typeof response.result?.content!=='string')return null;
      try{JSON.parse(response.result.content);}catch{return null;}
      return {path,names:new Set(names(response.result.content))};
    };
    try{
      const [old,current]=await Promise.all([read('base',base),read('head',head)]);
      if(!old||!current)return;
      variantChanges=[...new Set([...old.names,...current.names])].filter(name=>old.names.has(name)!==current.names.has(name)).map(name=>({
        kind:'variant',path:current.path,label:name,status:current.names.has(name)?'added':'removed',
        before:old.names.has(name)?{properties:{Variant:name}}:null,
        after:current.names.has(name)?{properties:{Variant:name}}:null
      }));
      renderChanges();
      sendComparisonHighlights('base');sendComparisonHighlights('head');
    }catch{ /* Drawing changes are still available when a project settings file cannot be read. */ }
  }
  async function start() {
    if (!request.repository && !request.file) {
      status("Open a public GitHub .kicad_sch or .kicad_pcb file to view it inline, or open a pull request's Files changed tab to compare designs.");
      $("comparison").hidden = true; $("sourceLink").hidden = true;
      return;
    }
    if (!data.validRepository(request.repository,provider) || !data.validRepository(request.headRepository,provider) ||
        !validEntry(request.file) || !validEntry(request.oldFile) || (request.base && (!isDrawing(request.file)||!isDrawing(request.oldFile))) || !data.validRef(request.head) ||
        (request.base && !data.validRef(request.base)) || !["added", "removed", "modified", "renamed", "changed", "copied", "unchanged"].includes(request.status)) {
      status("The Git host file location is invalid or incomplete."); return;
    }
    // Establish the correct surface before a session/ref read can fail.
    $("filename").textContent=request.file;
    $("reviewHeader").dataset.compact=String(!request.base);
    comparison.dataset.blob=String(!request.base);
    $("reviewFooter").hidden=!request.base;
    if(!request.base){$("basePanel").hidden=true;$("headPanel").hidden=false;}
    if(provider==='gitlab'||(!globalThis.KiCadVSCodeContext&&[request.head,request.base].some(ref=>ref&&!/^[a-f0-9]{40}$/i.test(ref)))){
      await loadOperation('start',data.projectFormat([entryFile],inventoryFormat)==='kicad'?'Resolving Git revision':data.projectLoadingTitle(data.projectFormat([entryFile],inventoryFormat)).replace(/…$/,''),async(read,check)=>{
      for(const side of ['head',...(request.base?['base']:[])]){
        if(provider!=='gitlab'&&/^[a-f0-9]{40}$/i.test(request[side]))continue;
        const reply=await read({type:'revision-resolve',repository:side==='base'?request.repository:request.headRepository,ref:request[side],file:side==='base'?request.oldFile:request.file});
        if(!reply?.ok||!/^[a-f0-9]{40}$/i.test(reply.result?.sha||''))throw new Error(reply?.error||'Git revision could not be resolved.');check();request[side]=reply.result.sha;
      }
      },()=>start().catch(error=>status(error.message,true)));
    }
    $("filename").textContent = request.file;
    updateProjectIdentity(request.file);
    $("reviewHeader").dataset.compact=String(!request.base);comparison.dataset.blob=String(!request.base);$("reviewFooter").hidden=!request.base;
    $("baseRef").textContent = request.base?.slice(0, 12) || "—";
    $("headRef").textContent = request.head.slice(0, 12);
    $("sourceLink").textContent = provider==='gitlab'?'GitLab source':'GitHub source';
    $("sourceLink").href = `${provider==='gitlab'?providerContext.host:'https://github.com'}/${request.status === "removed" ? request.repository : request.headRepository}/${provider==='gitlab'?'-/blob':'blob'}/${encodeURIComponent(request.status === "removed" ? request.base : request.head)}/${(request.status === "removed" ? request.oldFile : request.file).split("/").map(encodeURIComponent).join("/")}`;
    if (request.base) {
      const modes=[
        ["Side by side","split-view","compare"],
        ["Old","revision-datum","base"],
        ["New","revision-review","head"]
      ];
      if(!["added","removed"].includes(request.status))modes.splice(1,0,["Slider","compare","slider"],["Color diff","design-delta","diff"]);
      for (const [label, icon, mode] of modes) {
        control(label, icon, () => setMode(mode), mode);
      }
      if (!["added", "removed"].includes(request.status)) {
        const link = control("Link views", "link", () => {
          linked = !linked;
          link.setAttribute("aria-pressed", String(linked));
          link.classList.toggle("active", linked);
          if (linked) { relayView("head", "base"); sendCommand("report-view"); }
        });
        link.setAttribute("aria-pressed", String(linked));
        link.classList.toggle("active", linked);
        link.id='linkComparisonViews';
        link.title = "Keep matching sheets at the same world position and zoom; 2D views only";
      }
      const button = control("Changes", "design-delta", () => {
        const open = $("changesPanel").hidden;
        $("changesPanel").hidden = !open;
        button.setAttribute("aria-expanded", String(open));
        if (open) loadChanges();
      });
      button.id='toggleComparisonChanges';
      button.setAttribute("aria-expanded", "false"); button.setAttribute("aria-controls", "changesPanel");
      setMode(request.status==='removed'?'base':request.status==='added'?'head':initialComparison==='slider'?'slider':initialComparison==='diff'?'diff':'compare');
      const diffOpacity=$('diffOpacity');
      if(diffOpacity){
        const setDiffLayer=layer=>{
          comparison.dataset.diffLayer=layer;
          for(const [id,val]of [['diffShowBoth','both'],['diffShowBase','base'],['diffShowHead','head']]){
            const b=$(id);if(b){b.classList.toggle('active',layer===val);b.setAttribute('aria-pressed',String(layer===val));}
          }
        };
        diffOpacity.addEventListener('input',()=>{
          comparison.style.setProperty('--diff-head-opacity',String(Number(diffOpacity.value)/100));
          setDiffLayer('both');
        });
        $('diffShowBoth')?.addEventListener('click',()=>setDiffLayer('both'));
        $('diffShowBase')?.addEventListener('click',()=>setDiffLayer('base'));
        $('diffShowHead')?.addEventListener('click',()=>setDiffLayer('head'));
      }
      const position=$('comparisonPosition'),grip=$('comparisonGrip');
      const setPosition=percent=>{
        position.value=String(percent);
        comparison.style.setProperty('--base-share',percent+'%');
        comparison.dataset.wipeEdge=percent===0?'new':percent===100?'old':'';
        position.setAttribute('aria-valuetext',percent+'% Old, '+(100-percent)+'% New');
      };
      position.addEventListener('input',()=>setPosition(Number(position.value)));
      grip.addEventListener('pointerdown',event=>{
        if(event.button!==0)return;
        grip.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      grip.addEventListener('pointermove',event=>{
        if(!grip.hasPointerCapture(event.pointerId))return;
        const {left,width}=comparison.getBoundingClientRect();
        if(width>0)setPosition(Math.min(100,Math.max(0,Math.round((event.clientX-left)/width*100))));
      });
    } else setMode("head");
    if(request.base)control("Fit drawings", "fit", () => sendCommand("fit-drawing"));
    $("changeSearch").addEventListener("input", renderChanges);
    $("changeFilter").addEventListener("change", renderChanges);
    $("changeDomain").addEventListener("change", renderChanges);
    mountWorkspaceSearch();mountProjectBranch();
    if (request.base) showProject("base", request.status === "added" ? "" : request.repository, request.base, request.oldFile);
    if(isDrawing(request.file))showProject("head", request.status === "removed" ? "" : request.headRepository, request.head, request.file);
    status(params.get('comparisonReturn')==='head'?'Could not verify the branch tip. Showing the newer revision from the comparison.':'');workspaceTabs();pairTools();if(!isDrawing(entryFile))projectWorkspace();
    mountPicker();
    if(hostedReview&&Number.isSafeInteger(reviewNumber)&&reviewNumber>0&&data.validRepository(reviewRepository,provider)&&!request.base)
      void revisionPicker?.openGraph?.(reviewNumber);
    if(request.base&&!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime){
      const unified=projectControl("Unified compare",()=>{
        const query=new URLSearchParams({repository:request.repository,headRepository:request.headRepository,provider,host:providerContext.host||'https://github.com',head:request.head,file:request.file,...(request.base?{base:request.base,auto:'1'}:{}),...(request.oldFile?{oldFile:request.oldFile}:{})});
        globalThis.open(chrome.runtime.getURL('comparison-viewer.html')+'?'+query,'_blank','noopener,noreferrer');
      });
      unified.setAttribute('data-icon','detach');
      globalThis.KiCadUIIcons?.decorate?.(unified);
    }
    if(request.base){
      const compare=projectControl(request.pullNumber?'Compare commits':'Comparison controls',()=>{
        comparison.hidden=false;$('projectWorkspace').hidden=true;toolbar.hidden=!toolbar.hidden;
        compare.setAttribute('aria-expanded',String(!toolbar.hidden));
      });
      compare.setAttribute('data-icon','compare');
      globalThis.KiCadUIIcons?.decorate?.(compare);
      compare.setAttribute('aria-controls','toolbar');
      toolbar.hidden=false;compare.setAttribute('aria-expanded','true');
      const close=control("Close comparison", "close", ()=>closeComparison(close));
      close.id='closeComparisonControls';
      close.title='Close comparison and return to latest design';
      close.setAttribute('aria-label',close.title);
      if(initialComparison){
        $('changesPanel').hidden=false;
        $('toggleComparisonChanges').setAttribute('aria-expanded','true');
        void loadChanges();
      }
    }
  }
  start().catch(error=>{
    status(error.message,true);
    for(const side of request.base?['base','head']:['head']){
      const drawing=$(side+'Drawing');
      if(drawing&&!frames.has(side))drawing.textContent='Drawing could not be loaded. Retry after restoring repository website access.';
    }
  });
})();
