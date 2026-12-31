/* Read-only local workspace; files enter only through selection or the loopback session. */
(()=>{
'use strict';const $=id=>document.getElementById(id),base=new URL('.',location.href),session=new URLSearchParams(location.search).get('session');
const PAGES=new Set(['pcb-viewer.html','schematic-viewer.html','revision-viewer.html','project-viewer.html','pdf-viewer.html','gerber-viewer.html','bom-viewer.html','calculator-viewer.html','analysis-viewer.html']);
let active=null,parallel=false,epoch=0,busy=false,lastSelection=null,currentMode='schematic',pendingMode=null,simulationReturnMode=null;
const storage=localStorage,folderState=new Map();let focused=false;
const isSchPath=p=>/(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i.test(p||'');
const isPcbPath=p=>/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(p||'');

// Sync light / dark theme & UI scale across host header and child viewer iframes
let hostTheme={uiTheme:'dark',drawingTheme:'dark',uiScale:'1'},hasSavedHostTheme=false;
function applyHostTheme(next,broadcast=false,persist=false){
 if(!next)return;
 const ui=['light','dark'].includes(next.uiTheme)?next.uiTheme:hostTheme.uiTheme;
 const drw=['light','dark'].includes(next.drawingTheme)?next.drawingTheme:ui;
 const scl=['0.9','1','1.1','1.25'].includes(String(next.uiScale??''))?String(next.uiScale):hostTheme.uiScale;
 hostTheme={uiTheme:ui,drawingTheme:drw,uiScale:scl};
 if(document.body){
  if(document.body.dataset){document.body.dataset.uiTheme=ui;document.body.dataset.drawingTheme=drw;}
  document.body.setAttribute?.('data-ui-theme',ui);
  document.body.style?.setProperty?.('--ui-scale',scl);
 }
 document.documentElement?.style?.setProperty?.('--ui-scale',scl);
 $('localTheme')?.setAttribute('aria-pressed',String(ui==='dark'));
 if(persist){hasSavedHostTheme=true;try{storage.setItem('kicad:workspace-theme:v1',JSON.stringify(hostTheme));}catch{}}
 if(broadcast){
  for(const id of ['primaryViewer','secondaryViewer']){
   $(id)?.contentWindow?.postMessage({type:'kicad-review:command',command:'set-theme',theme:drw,...hostTheme,syncDetached:id==='primaryViewer'},location.origin);
  }
 }
}
try{const saved=JSON.parse(storage.getItem('kicad:workspace-theme:v1')||'null');if(saved&&['light','dark'].includes(saved.uiTheme)){hasSavedHostTheme=true;applyHostTheme(saved,false,false);}}catch{}

function focusWorkspace(value){focused=Boolean(value)&&Boolean(active);document.body.classList.toggle('workspace-focused',focused);$('focusWorkspace').setAttribute('aria-pressed',String(focused));$('restoreWorkspace').hidden=!focused;}
const status=(text,error=false)=>{$('localStatus').textContent=text;$('localStatus').title=text;$('localStatus').classList.toggle('error',error);};
KiCadLocalLayout.install($('localPanes'),$('paneDivider'),storage);
function assetURL(name){if(typeof name!=='string'||name.startsWith('/')||name.split('/').some(p=>!p||p==='.'||p==='..')||/[\\:?#\x00-\x1f]/.test(name))throw Error('Invalid bundled asset.');return new URL(name,base).href;}
function pageFor(file){if(/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(file))return'pcb-viewer.html';if(/(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i.test(file))return'schematic-viewer.html';if(/\.pdf$/i.test(file))return'pdf-viewer.html';if(KiCadLocalProject.fabricationFile(file))return'gerber-viewer.html';if(/(?:\.kicad_pro|\.pro|\.prjpcb|\.opj)$/i.test(file))return'project-viewer.html';return'analysis-viewer.html';}
function url(page,file,extra={}){
 if(!active||!PAGES.has(page))throw Error('Open a project before opening this view.');
 if(file&&!active.paths.has(file))throw Error('File is not in the imported project.');
 const isDrawingPage=page==='pcb-viewer.html'||page==='schematic-viewer.html'||page==='revision-viewer.html';
 return assetURL(page)+'?'+new URLSearchParams({
  repository:active.transport.scope,
  ref:active.ref,
  ...(file?{file}:{}),
  ...(page==='project-viewer.html'?{projectOnly:'1'}:{}),
  ...(isDrawingPage?{headerViews:'1'}:{}),
  ...(active.format==='mixed'?{projectFormat:'mixed'}:{}),
  workspace:'1',
  ...extra
 });
}

function findProjectDrawing(wantBoard){
 if(!active)return null;
 const cur=$('primaryFile').value;
 if(cur&&active.paths.has(cur)&&(wantBoard?isPcbPath(cur):isSchPath(cur)))return cur;
 if(wantBoard)return [...active.paths].find(isPcbPath)||null;
 const schEntry=active.project.files.find(f=>isSchPath(f.path))?.path;
 let rootSheet=null;try{rootSheet=KiCadBrowserData.rootSheetPath(active.project.files,schEntry);}catch{}
 return rootSheet||schEntry||[...active.paths].find(isSchPath)||null;
}

function updateHeaderState(activeFile){
 const projEl=$('localProjectName'),altiumEl=$('localAltiumBadge'),tabsEl=$('localViewTabs'),detachEl=$('localDetachMenu');
 if(!active){
  document.body.classList?.remove?.('has-active-project');
  if(projEl)projEl.hidden=true;
  if(altiumEl)altiumEl.hidden=true;
  if(tabsEl)tabsEl.hidden=true;
  if(detachEl)detachEl.hidden=true;
  return;
 }
 document.body.classList?.add?.('has-active-project');
 const rawName=active.project.name&&active.project.name!=='Local project'
  ?active.project.name
  :(activeFile||[...active.paths][0]||'Project').split('/').at(-1).replace(/\.(?:kicad_(?:pcb|sch|pro)|prjpcb|schdoc|pcbdoc|opj|dsn|edf|alg|mcm|brd|pro|sch)$/i,'');
 const cleanName=String(rawName||'Project').replace(/\s*\(Experimental\s*[·-]\s*(?:Altium|OrCAD(?:\s*\/\s*Allegro)?)\)\s*/i,'').trim()||'Project';
 if(projEl){
  const baseFile=(activeFile||'').split('/').at(-1)||'';
  projEl._marqueeName=cleanName;
  projEl._marqueeFile=baseFile;
  delete projEl.dataset?.marqueeActive;
  projEl.textContent=cleanName;
  if(projEl.dataset){
   if(baseFile)projEl.dataset.activeFile=baseFile;
   else delete projEl.dataset.activeFile;
  }
  projEl.title=`${cleanName}${activeFile?' · '+activeFile:''} (${active.paths.size} imported files)`;
  projEl.hidden=false;
  if(!projEl._marqueeBound){
   projEl._marqueeBound=true;
   projEl.addEventListener?.('pointerenter',()=>{
    if(projEl.scrollWidth<=projEl.clientWidth+2)return;
    const nm=projEl._marqueeName||'',fl=projEl._marqueeFile||'';
    const mk=(clone)=>{
     const s=document.createElement('span');
     s.className='marquee-copy';
     if(clone)s.setAttribute('aria-hidden','true');
     s.append(document.createTextNode(nm));
     if(fl){const sub=document.createElement('span');sub.className='marquee-copy-file';sub.textContent=' · '+fl;s.append(sub);}
     return s;
    };
    const track=document.createElement('span');
    track.className='marquee-track';
    track.append(mk(false),mk(true));
    const sec=Math.max(4.5,Math.min(24,(projEl.scrollWidth+36)/45));
    projEl.style.setProperty('--marquee-duration',sec.toFixed(2)+'s');
    projEl.dataset.marqueeActive='true';
    projEl.replaceChildren(track);
   });
   projEl.addEventListener?.('pointerleave',()=>{
    if(projEl.dataset?.marqueeActive!=='true')return;
    delete projEl.dataset.marqueeActive;
    projEl.textContent=projEl._marqueeName||'';
   });
  }
 }
 KiCadBrowserData.updateAltiumBadge(altiumEl,active.format);
 if(tabsEl){
  tabsEl.hidden=false;
  const hasSch=Boolean(findProjectDrawing(false));
  const hasPcb=Boolean(findProjectDrawing(true));
  const setTab=(id,mode,enabled)=>{
   const btn=$(id);if(!btn)return;
   btn.disabled=!enabled;
   const pressed=!parallel&&currentMode===mode&&enabled;
   btn.setAttribute('aria-pressed',String(pressed));
   btn.classList?.toggle?.('active',pressed);
  };
  setTab('localTabSchematic','schematic',hasSch);
  setTab('localTabLayout','layout',hasPcb);
  setTab('localTab3d','3d',hasPcb);
  setTab('localTabBom','bom',hasSch||hasPcb);
  setTab('localTabSimulation','simulation',hasSch||hasPcb);
  if($('localTabAnalytics'))$('localTabAnalytics').disabled=!(hasSch||hasPcb);
 }
 if(detachEl)detachEl.hidden=false;
}

function openDrawing(file,focus){
 if(!active?.paths.has(file))throw Error('File is not imported: '+file);
 $('primaryFile').value=file;
 if(!hasSavedHostTheme){
  const defaultTheme=isPcbPath(file)?'dark':'light';
  applyHostTheme({uiTheme:defaultTheme,drawingTheme:defaultTheme},false,false);
 }
 const page=pageFor(file);
 currentMode=focus?.view==='3d'&&isPcbPath(file)?'3d':isPcbPath(file)?'layout':isSchPath(file)?'schematic':'project';
 let target=url(page,file);
 if(focus){
  const q=new URL(target);
  if(typeof focus.uuid==='string'&&focus.uuid.length<=200&&!/[\x00-\x1f\x7f]/.test(focus.uuid))q.searchParams.set('focusUuid',focus.uuid);
  if(typeof focus.netName==='string'&&focus.netName.length<=500&&!/[\x00-\x1f\x7f]/.test(focus.netName))q.searchParams.set('focusNet',focus.netName);
  if([focus.position?.x,focus.position?.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)){q.searchParams.set('focusX',focus.position.x);q.searchParams.set('focusY',focus.position.y);}
  if(focus.view==='3d'&&isPcbPath(file))q.searchParams.set('view','3d');
  if(active.paths.has(focus.probeResult)&&KiCadBrowserData.validSimulationProbePath(focus.probeResult)){
   q.searchParams.set('probeResult',focus.probeResult);
   const probe=KiCadBrowserData.simulationProbeOptions(new URLSearchParams(focus));
   for(const [key,value]of Object.entries(probe))q.searchParams.set(key,value);
  }
  target=q.href;
 }
 if($('simulationViewer'))$('simulationViewer').hidden=true;
 $('primaryViewer').hidden=false;
 $('primaryViewer').src=target;$('welcome').hidden=true;$('localPanes').hidden=false;
 updateHeaderState(file);list();
}

function showSimulationFrame(show){
 const sim=$('simulationViewer');
 if(!sim)return;
 sim.hidden=!show;
 $('primaryViewer').hidden=show;
}

function switchLocalView(mode){
 if(!active)return;
 if(parallel&&['schematic','layout','3d','bom','simulation'].includes(mode))setParallel(false);
 const curFile=$('primaryFile').value||'';
 const curSrc=$('primaryViewer').src||'';
 const onPcbFrame=curSrc.includes('pcb-viewer.html')&&isPcbPath(curFile);
 const onSchFrame=curSrc.includes('schematic-viewer.html')&&isSchPath(curFile);
 if(mode!=='simulation')showSimulationFrame(false);
 if(mode==='schematic'){
  const sch=findProjectDrawing(false);if(!sch)return;
  currentMode='schematic';pendingMode=null;
  if(onSchFrame){$('primaryViewer').contentWindow?.postMessage({type:'kicad-review:command',command:'workspace-view',mode:'schematic'},location.origin);updateHeaderState(curFile);}
  else openDrawing(sch);
  return;
 }
 if(mode==='layout'||mode==='3d'){
  const pcb=findProjectDrawing(true);if(!pcb)return;
  currentMode=mode;pendingMode=null;
  if(onPcbFrame){$('primaryViewer').contentWindow?.postMessage({type:'kicad-review:command',command:'workspace-view',mode},location.origin);updateHeaderState(curFile);}
  else openDrawing(pcb,mode==='3d'?{view:'3d'}:undefined);
  return;
 }
 if(mode==='bom'){
  const target=findProjectDrawing(false)||findProjectDrawing(true);if(!target)return;
  currentMode='bom';
  if(onPcbFrame||onSchFrame){$('primaryViewer').contentWindow?.postMessage({type:'kicad-review:command',command:'workspace-view',mode:'bom'},location.origin);updateHeaderState(curFile);}
  else{pendingMode='bom';openDrawing(target);}
  return;
 }
 if(mode==='analytics'){
  if(onSchFrame||onPcbFrame){$('primaryViewer').contentWindow?.postMessage({type:'kicad-review:command',command:'workspace-view',mode},location.origin);return;}
  const target=findProjectDrawing(false)||findProjectDrawing(true);
  if(target){pendingMode=mode;openDrawing(target);}
  return;
 }
 if(mode==='simulation'){
  const target=curFile&&(isPcbPath(curFile)||isSchPath(curFile))?curFile:(findProjectDrawing(false)||findProjectDrawing(true));
  if(!target)return;
  if(currentMode&&currentMode!=='simulation')simulationReturnMode=currentMode;
  currentMode='simulation';
  pendingMode=null;
  const sim=$('simulationViewer');
  if(sim){
   const desired=url('analysis-viewer.html',target,{library:'1',drawingFile:target,workspaceProbe:'1'});
   if(!sim.src||sim.src==='about:blank'||!sim.src.includes('analysis-viewer.html')||sim.dataset.projectRef!==active.ref){
    sim.dataset.projectRef=active.ref;
    sim.src=desired;
   }
   showSimulationFrame(true);
  }else{
   $('primaryViewer').src=url('analysis-viewer.html',target,{library:'1',drawingFile:target});
  }
  updateHeaderState(target);
 }
}

function openProject(){if(!active)return;currentMode='project';const file=$('primaryFile').value||active.project.files[0]?.path;$('primaryViewer').src=url('project-viewer.html',file);updateHeaderState(file);}
function openURL(value){const u=new URL(value,base),page=u.pathname.slice(base.pathname.length);if(u.origin!==base.origin||!u.pathname.startsWith(base.pathname)||!PAGES.has(page))throw Error('Only bundled local viewers can open here.');const file=u.searchParams.get('file')||undefined;$('primaryViewer').src=url(page==='revision-viewer.html'?pageFor(file||''):page,file);if(file){$('primaryFile').value=file;updateHeaderState(file);}}
const detachedGrants=new Set();
function acceptDetached(value){try{const u=new URL(value,base);return Boolean(active)&&detachedGrants.has(u.href);}catch{return false;}}
function openDetached(value){
 const u=new URL(value,base),query=u.searchParams;
 if(!active||u.origin!==base.origin||!active.paths.has(query.get('file'))||query.get('repository')!==active.transport.scope||query.get('ref')!==active.ref)
  throw Error('Invalid detached local project view.');
 const drawingFile=query.get('drawingFile');
 const analysis=u.pathname===new URL('analysis-viewer.html',base).pathname&&(!drawingFile||active.paths.has(drawingFile)&&(isPcbPath(drawingFile)||isSchPath(drawingFile)));
 const drawing=u.pathname===new URL('revision-viewer.html',base).pathname&&['schematic','layout','3d'].includes(query.get('initialView'))&&/^[-\w]{32,128}$/.test(query.get('viewSession')||'');
 if(!analysis&&!drawing)throw Error('Invalid detached local project view.');
 if(detachedGrants.size>=32)throw Error('Close this local project and reopen it before creating more detached views.');
 u.searchParams.set('detached','1');detachedGrants.add(u.href);const popup=window.open(u.href,'_blank','popup,width=1200,height=800');if(!popup){detachedGrants.delete(u.href);throw Error('The browser blocked the detached window. Allow popups for this viewer.');}return popup;
}
function triggerDetachMode(mode){
 if(!active)return;
 if(mode==='simulation'){
  try{
   const detach=currentMode==='simulation'&&($('simulationViewer')?.contentWindow?.KiCadDetachSimulation||$('primaryViewer').contentWindow?.KiCadDetachSimulation);
   if(detach){detach();return;}
   const drawingFile=findProjectDrawing(false)||findProjectDrawing(true);
   const file=drawingFile||$('primaryFile').value||active.project.files[0]?.path;
   openDetached(url('analysis-viewer.html',file,{library:'1',...(drawingFile?{drawingFile}:{})}));
  }catch(error){status(error.message,true);}
  return;
 }
 if(!['schematic','layout','3d'].includes(mode))return;
 const file=mode==='schematic'?findProjectDrawing(false):findProjectDrawing(true);
 if(!file){status(`No ${mode==='schematic'?'schematic':'PCB layout'} file is imported in this project.`,true);return;}
 const sid=(globalThis.crypto?.randomUUID?.()||('local-session-'+Date.now()+'-'+Math.random().toString(36).slice(2))).replace(/[^-\w]/g,'').padEnd(36,'0').slice(0,64);
 const detachHref=assetURL('revision-viewer.html')+'?'+new URLSearchParams({repository:active.transport.scope,ref:active.ref,file,initialView:mode,viewSession:sid,workspace:'1'});
 try{openDetached(detachHref);}catch(err){status(err.message,true);}
}
function setParallel(value){parallel=value;$('secondaryPane').hidden=$('paneDivider').hidden=!parallel;$('localPanes').classList.toggle('split',parallel);$('splitView').setAttribute('aria-pressed',String(parallel));if(parallel){let file=$('secondaryFile').value;if(file===$('primaryFile').value){file=[...active.paths].find(p=>(isSchPath(p)||isPcbPath(p))&&isPcbPath(p)!==isPcbPath($('primaryFile').value))||file;$('secondaryFile').value=file;}$('secondaryViewer').src=url(pageFor(file),file);}else $('secondaryViewer').src='about:blank';updateHeaderState($('primaryFile').value);}
function list(){
 if(!active)return;
 const q=$('fileFilter').value.trim().toLowerCase(),paths=[...(active.treePaths||active.paths)].filter(p=>p.toLowerCase().includes(q)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})),limit=active.fileLimit||200,tree={folders:new Map(),files:[]};
 $('fileList').replaceChildren();$('fileList').setAttribute('aria-label','Project folders and all files');
 for(const path of paths.slice(0,limit)){const parts=path.split('/'),name=parts.pop();let folder=tree;for(const part of parts){if(!folder.folders.has(part))folder.folders.set(part,{folders:new Map(),files:[]});folder=folder.folders.get(part);}folder.files.push({path,name});}
 const render=(branch,holder,prefix='')=>{
  for(const [name,child]of branch.folders){const details=document.createElement('details'),summary=document.createElement('summary'),body=document.createElement('div'),key=prefix+name+'/';summary.textContent=name;summary.title=key;summary.setAttribute('aria-label','Folder '+key);details.open=Boolean(q)||(folderState.has(key)?folderState.get(key):$('primaryFile').value.startsWith(key));details.ontoggle=()=>{if(!q)folderState.set(key,details.open);};details.append(summary,body);render(child,body,key);holder.append(details);}
  for(const entry of branch.files){const b=document.createElement('button');b.type='button';b.textContent=entry.name;b.setAttribute('aria-label',entry.name);b.title=entry.path;b.dataset.kind=/(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i.test(entry.path)?'schematic':/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(entry.path)?'board':/(?:\.kicad_pro|\.pro|\.prjpcb|\.opj)$/i.test(entry.path)?'project':/\.(step|stp|wrl|vrml|glb)$/i.test(entry.path)?'model':'document';b.setAttribute('aria-current',$('primaryFile').value===entry.path?'page':'false');const listedOnly=!active.paths.has(entry.path);b.disabled=listedOnly||b.dataset.kind==='model';b.dataset.availability=listedOnly?'listed':'loaded';if(listedOnly)b.title+=' · Listed only: no preview available; file contents were not imported';else if(b.disabled)b.title+=' · model asset used by the board 3D view';b.onclick=()=>{if(!b.disabled)openDrawing(entry.path);};holder.append(b);}
 };render(tree,$('fileList'));
 if(!paths.length){const p=document.createElement('p');p.textContent='No project file matches this filter.';$('fileList').append(p);}
 else if(paths.length>limit){const more=document.createElement('button');more.type='button';more.className='file-tree-more';more.textContent='Show more · '+(paths.length-limit)+' remaining';more.onclick=()=>{active.fileLimit=limit+200;list();};$('fileList').append(more);}
 if(active.project?.repositoryTree?.truncated){const note=document.createElement('p');note.textContent='Project listing is partial. Open a smaller folder to see the remaining files.';$('fileList').append(note);}
}
function setFolders(open){if(!active)return;for(const path of active.treePaths||active.paths){const parts=path.split('/');parts.pop();let key='';for(const part of parts){key+=part+'/';folderState.set(key,open);}}list();}
async function install(value,rootFile,ignored=0,ticket=++epoch){
 const previous=$('primaryFile').value;const identified=await KiCadLocalImport.identify(value);if(ticket!==epoch)return;
 const project=identified.project,transport=KiCadLocalProject.transport(project,storage,{local:true,ref:identified.ref}),paths=new Set([...project.files,...project.assets].map(f=>f.path));
 $('primaryViewer').src=$('secondaryViewer').src='about:blank';lastSelection=null;folderState.clear();active={...identified,transport,paths,treePaths:new Set([...paths,...(project.repositoryTree?.entries||[]).filter(entry=>entry.type!=='tree').map(entry=>entry.path)]),fileLimit:200};
 active.format=KiCadBrowserData.projectFormat([...project.files,...(project.repositoryTree?.entries||[]).filter(entry=>entry.type!=='tree')]);
 window.KiCadLocalWorkspace={transport,storage,assetURL,openDrawing,openProject,openURL,openDetached,acceptDetached,importDrop};
 for(const id of ['primaryFile','secondaryFile']){$(id).replaceChildren();for(const path of paths){const o=document.createElement('option');o.value=path;o.textContent=path;$(id).append(o);}}
 const entry=project.files.find(f=>isSchPath(f.path))?.path;let rootSheet=null;try{rootSheet=KiCadBrowserData.rootSheetPath(project.files,entry);}catch{}
 const first=paths.has(rootFile)?rootFile:paths.has(previous)?previous:rootSheet||project.files.find(f=>KiCadLocalProject.drawing(f.path))?.path||[...paths][0];
 const companion=[...paths].find(p=>(isSchPath(p)||isPcbPath(p))&&isPcbPath(p)!==isPcbPath(first))||[...paths].find(p=>p!==first)||first;
 $('secondaryFile').value=companion;$('welcome').hidden=true;$('localPanes').hidden=false;$('localTree').hidden=true;for(const id of ['projectView','splitView','closeProject'])$(id).disabled=false;
 $('focusWorkspace').disabled=false;focusWorkspace(false);$('toggleFiles').hidden=true;$('toggleFiles').disabled=true;$('toggleFiles').setAttribute('aria-pressed','false');$('toggleFiles').setAttribute('aria-label','Show project files');openDrawing(first);setParallel(parallel);try{const name=project.name&&project.name!=='Local project'?project.name:first.split('/').at(-1).replace(/\.(?:kicad_(?:pcb|sch|pro)|prjpcb|schdoc|pcbdoc|pro|sch)$/i,'');globalThis.chrome?.runtime?.sendMessage?.({type:'project-recents-record-local',name,localId:identified.ref})?.catch?.(()=>{});}catch{}status(`${project.name} · ${paths.size} imported files${ignored?' · '+ignored+' other files listed without preview':''}. Saved sources only. Notes stay in this browser.`);
}
async function operation(load,format){if(busy){status('An import is already running.');return;}busy=true;const ticket=++epoch;status(format?KiCadBrowserData.projectLoadingTitle(format):'Reading selected saved sources…');try{const result=await load();await install(result.project,result.rootFile,result.ignored,ticket);}catch(e){if(ticket===epoch)status(e.message,true);}finally{busy=false;}}
async function importDrop(data){await operation(()=>KiCadLocalImport.dropped(data));}
async function hostProject(){await operation(async()=>{const response=await fetch(new URL('api/project',base),{headers:{'X-KiView-Session':session},credentials:'omit',cache:'no-store'});if(!response.ok)throw Error('Host project could not be read ('+response.status+'). Restart the local launcher if its session expired.');const text=await response.text();if(new TextEncoder().encode(text).length>140*1024*1024)throw Error('Host project response exceeds its size limit.');const value=JSON.parse(text);return{project:KiCadLocalProject.validate(value),rootFile:value.rootFile};});}
for(const [button,input,folder]of [['chooseFiles','fileInput',false],['chooseFolder','folderInput',true]]){$(button).onclick=()=>{if(window.KiViewIOS){(folder?window.KiViewIOS.openFolder:window.KiViewIOS.openFiles)();return;}$(input).click();};$(input).onchange=async()=>{const files=[...$(input).files];$(input).value='';if(files.length)await operation(()=>KiCadLocalImport.readFiles(files,{stripFolder:folder}),KiCadBrowserData.projectFormat(files));};}
$('fileFilter').oninput=()=>{if(active){active.fileLimit=200;list();}};$('expandFolders').onclick=()=>setFolders(true);$('collapseFolders').onclick=()=>setFolders(false);$('primaryFile').onchange=()=>openDrawing($('primaryFile').value);$('secondaryFile').onchange=()=>{if(parallel)$('secondaryViewer').src=url(pageFor($('secondaryFile').value),$('secondaryFile').value);};$('projectView').onclick=openProject;$('splitView').onclick=()=>setParallel(!parallel);$('reloadHost').onclick=hostProject;

for(const [id,mode,icon,text]of [
 ['localTabSchematic','schematic','sheet','Schematic'],
 ['localTabLayout','layout','board','Layout'],
 ['localTab3d','3d','cube','3D'],
 ['localTabBom','bom','assembly','BoM'],
 ['localTabSimulation','simulation','analytics','Simulation'],
 ['localTabAnalytics','analytics','analytics','Analytics']
]){
 const btn=$(id);if(!btn)continue;
 btn.onclick=()=>switchLocalView(mode);
 if(window.KiCadUIIcons){const sp=document.createElement('span');sp.textContent=text;btn.replaceChildren(KiCadUIIcons.icon(icon),sp);}
}
if(window.KiCadUIIcons&&$('splitView')){
 const sp=document.createElement('span');sp.textContent='Split view';
 $('splitView').replaceChildren(KiCadUIIcons.icon('compare'),sp);
}
if($('openLocalDashboard')){
 if(!['chrome-extension:','moz-extension:'].includes(location.protocol))$('openLocalDashboard').hidden=true;
 else{
  if(window.KiCadUIIcons){const sp=document.createElement('span');sp.textContent='Projects';$('openLocalDashboard').replaceChildren(KiCadUIIcons.icon('dashboard'),sp);}
  $('openLocalDashboard').onclick=()=>{location.assign(new URL('dashboard.html',base).href);};
 }
}
if($('localTheme')){
 $('localTheme').onclick=()=>{
  const next=hostTheme.uiTheme==='dark'?'light':'dark';
  applyHostTheme({uiTheme:next,drawingTheme:next},true,true);
 };
}
for(const btn of $('localDetachMenu')?.querySelectorAll?.('button[data-detach]')||[]){
 btn.onclick=()=>{$('localDetachMenu').open=false;triggerDetachMode(btn.getAttribute('data-detach'));};
}

$('toggleFiles').onclick=()=>{const tree=$('localTree');tree.hidden=!tree.hidden;try{storage.setItem('kiview:local-files-visible',String(!tree.hidden));}catch{}$('toggleFiles').setAttribute('aria-pressed',String(!tree.hidden));$('toggleFiles').setAttribute('aria-label',tree.hidden?'Show project files':'Hide project files');};
const restore=document.createElement('button');restore.id='restoreWorkspace';restore.type='button';restore.textContent='Restore controls';restore.hidden=true;restore.title='Restore workspace controls (Escape)';restore.onclick=()=>{focusWorkspace(false);for(const frame of [$('primaryViewer'),$('secondaryViewer')])frame.contentWindow?.postMessage({type:'kicad-review:command',command:'restore-controls'},location.origin);};document.body.append(restore);
$('focusWorkspace').onclick=()=>focusWorkspace(!focused);document.addEventListener('keydown',event=>{if(event.key==='Escape'&&focused){restore.click();return;}if(active&&event.key?.toLowerCase?.()==='m'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.defaultPrevented&&!event.repeat&&!event.isComposing&&!event.composedPath?.().some?.(n=>n?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(n?.tagName||''))){event.preventDefault();$('primaryViewer')?.contentWindow?.postMessage({type:'kicad-review:command',command:'sheet-map-shortcut'},location.origin);}});
for(const [id,icon,label]of [['chooseFiles','sheet','Open files'],['chooseFolder','folder','Open folder'],['projectView','settings','Project settings & stackup'],['localTheme','theme','Toggle light / dark theme'],['closeProject','close','Close project'],['focusWorkspace','fit','Maximize workspace']]){const node=$(id);if(!node)continue;node.title=label;node.setAttribute('aria-label',label);if(window.KiCadUIIcons){node.replaceChildren(KiCadUIIcons.icon(icon));node.classList.add('host-icon-button');}}
$('closeProject').onclick=()=>{focusWorkspace(false);$('focusWorkspace').disabled=true;++epoch;active=null;lastSelection=null;simulationReturnMode=null;detachedGrants.clear();delete window.KiCadLocalWorkspace;$('primaryViewer').src=$('secondaryViewer').src='about:blank';if($('simulationViewer')){$('simulationViewer').src='about:blank';$('simulationViewer').hidden=true;$('primaryViewer').hidden=false;}$('localPanes').hidden=$('localTree').hidden=true;$('welcome').hidden=false;for(const id of ['projectView','splitView','closeProject','toggleFiles'])$(id).disabled=true;updateHeaderState();status('Project closed. Local notes are retained; no design was modified.');};
document.addEventListener('dragover',e=>{if([...e.dataTransfer?.types||[]].includes('Files')){e.preventDefault();document.body.classList.add('dropping');}});document.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body.classList.remove('dropping');});document.addEventListener('drop',e=>{if([...e.dataTransfer?.types||[]].includes('Files')){e.preventDefault();document.body.classList.remove('dropping');importDrop(e.dataTransfer);}});
window.addEventListener('message',e=>{if(e.origin!==location.origin)return;const primary=$('primaryViewer').contentWindow,secondary=$('secondaryViewer').contentWindow,simWin=$('simulationViewer')?.contentWindow;
 if(simWin&&e.source===simWin){
  const m=e.data;
  if(m?.type==='kicad-review:close-simulation'){showSimulationFrame(false);const f=$('primaryFile').value||'';const target=simulationReturnMode&&simulationReturnMode!=='simulation'?simulationReturnMode:(isPcbPath(f)?'layout':'schematic');if(target==='project'){openProject();return;}if(target==='split'){currentMode='split';updateHeaderState(f);return;}switchLocalView(target);return;}
  if(m?.type==='kicad-review:probe-simulation'&&active){
   showSimulationFrame(false);
   const target=m.file&&active.paths.has(m.file)?m.file:findProjectDrawing(false)||findProjectDrawing(true);
   if(target)openDrawing(target,{probeResult:m.path,...(m.probe||{}),...(m.focusNet?{netName:m.focusNet}:{})});
   return;
  }
  return;
 }
 if(e.source!==primary&&e.source!==secondary)return;const m=e.data;
 if(m?.type==='kicad-review:focus'&&active)focusWorkspace(m.focused===true);
 if(m?.type==='kicad-review:project-drawing'&&active?.paths.has(m.file))openDrawing(m.file);
 if(m?.type==='kicad-review:theme'&&['light','dark'].includes(m.uiTheme)){
  applyHostTheme({uiTheme:m.uiTheme,drawingTheme:m.drawingTheme||m.uiTheme,uiScale:m.uiScale},false,true);
  if(parallel)(e.source===primary?secondary:primary)?.postMessage({type:'kicad-review:command',command:'set-theme',theme:hostTheme.drawingTheme,...hostTheme},location.origin);
 }
 if(m?.type==='kicad-review:view'){
  if(e.source===primary&&['light','dark'].includes(m.uiTheme))applyHostTheme({uiTheme:m.uiTheme,drawingTheme:m.drawingTheme||m.uiTheme,uiScale:m.uiScale},false,false);
  if(e.source===primary&&m.file){
   if(m.phase==='ready'&&pendingMode){
    const pm=pendingMode;pendingMode=null;
    primary?.postMessage({type:'kicad-review:command',command:'workspace-view',mode:pm},location.origin);
   }
   updateHeaderState(m.file);
   if(m.phase==='ready')globalThis.KiCadUITour?.autoStart?.({document});
  }
  if(m.phase==='ready'&&lastSelection&&KiCadPairedReview.validSelection(lastSelection.selection)){
   const targetBoard=isPcbPath(m.file||''),sourceBoard=isPcbPath(lastSelection.selection.path||'');
   if(targetBoard!==sourceBoard)e.source.postMessage({type:'kicad-review:command',command:'highlight-related',selection:lastSelection.selection},location.origin);
  }
 }
 if(m?.type==='kicad-review:selection'&&KiCadPairedReview.validSelection(m.selection)){
  lastSelection={source:e.source===primary?'primary':'secondary',selection:m.selection};
  if(parallel)(e.source===primary?secondary:primary)?.postMessage({type:'kicad-review:command',command:'highlight-related',selection:m.selection},location.origin);
 }
 if(parallel&&m?.type==='kicad-review:comments-changed')(e.source===primary?secondary:primary).postMessage({type:'kicad-review:command',command:'refresh-comments'},location.origin);
});
const handoffToken=new URLSearchParams(location.search).get('handoff');
if(typeof document.querySelector==='function'&&globalThis.KiCadReviewWorkspace?.mountNavigationHelp){
 const actionsCluster=document.querySelector('.host-actions-cluster');
 if(actionsCluster){
  const helpContent=document.createElement('details');helpContent.id='shortcutHelp';
  globalThis.KiCadReviewWorkspace.mountNavigationHelp(document,actionsCluster,helpContent,[['About KiCad Online',()=>globalThis.KiCadProductInfo?.showAbout?.()]]);
 }
}
if($('openCloudUrl'))$('openCloudUrl').onclick=async()=>{
 const raw=prompt('Paste a public Google Drive, Dropbox, GitHub raw/blob, or HTTPS file/ZIP URL (KiCad, Altium, OrCAD/Allegro, PSpice):');
 if(!raw||!raw.trim())return;
 void operation(async()=>{
  const cloud=globalThis.KiCadCloudImport;
  if(!cloud)throw Error('Cloud URL importer is unavailable. Reload the extension.');
  status('Downloading from cloud link…');
  const {entries,stripFolder}=await cloud.fetchCloudEntries(raw.trim(),{
   requestPermission:async origins=>{
    if(typeof chrome?.permissions?.request==='function'){
     try{await chrome.permissions.request({origins});}catch{}
    }
   }
  });
  return KiCadLocalImport.readFiles(entries,{stripFolder});
 });
};
if(handoffToken){
 $('welcome').hidden=true;
 try{history.replaceState?.(null,'',location.pathname);}catch{}
 void operation(async()=>{
  const payload=await globalThis.KiCadLocalHandoff?.take?.(handoffToken);
  if(!payload?.project){$('welcome').hidden=false;throw Error('Selected local files expired. Choose Open files or Open folder above.');}
  return payload;
 });
}
if(session){if(!/^https?:$/.test(location.protocol)||!['127.0.0.1','localhost','[::1]'].includes(location.hostname)||! /^[A-Za-z0-9_-]{20,100}$/.test(session))status('Host sessions are accepted only on the local loopback launcher.',true);else {window.KiCadLocalNative={reload:()=>{$('reloadHost').hidden=false;return hostProject();}};if(new URLSearchParams(location.search).get('native')==='ios'&&window.KiViewIOS?.ready){$('reloadHost').textContent='Reopen imported copy';$('welcome').querySelector('h1').textContent='KiCad Online for iPhone and iPad';const intro=$('welcome').querySelectorAll('p');intro[0].textContent='Open saved schematics, PCBs or project folders from Files. Local viewing needs no KiCad installation or internet connection.';intro[1].textContent='Measure, inspect components and nets, and review assembly progress. Choose the folder again after changing its sources; imported copies stay on this device.';window.KiViewIOS.ready();}else {$('reloadHost').hidden=false;hostProject();}}}
})();
