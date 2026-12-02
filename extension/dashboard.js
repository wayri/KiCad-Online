/* Dashboard transport is limited to local metadata and explicit project opens. */
 (()=>{'use strict';
  const $=id=>document.getElementById(id),node=(tag,text)=>{const value=document.createElement(tag);if(text!==undefined)value.textContent=text;return value;};let entries=[],networkEnabled=true,loading=0;
  const themeKey='kiview:dashboard-theme:v1',scaleKey='kicad:workspace-theme:v1';let currentTheme='dark';
  function applyUiScale(value){
   const scale=['0.9','1','1.1','1.25'].includes(String(value??''))?String(value):'1';
   document.documentElement?.style?.setProperty?.('--ui-scale',scale);
   document.body?.style?.setProperty?.('--ui-scale',scale);
  }
  try{const ws=typeof localStorage!=='undefined'?JSON.parse(localStorage.getItem(scaleKey)||'null'):null;if(ws?.uiScale)applyUiScale(ws.uiScale);}catch{}
  function applyTheme(theme){
   const light=theme==='light';currentTheme=light?'light':'dark';
   if(document.body?.dataset)document.body.dataset.uiTheme=currentTheme;
   const toggle=$('dashboardTheme');
   if(toggle){toggle.setAttribute('aria-pressed',String(light));toggle.textContent=light?'Dark theme':'Light theme';}
  }
  try{const saved=typeof localStorage!=='undefined'?localStorage.getItem(themeKey):null;if(saved==='light'||saved==='dark')applyTheme(saved);}catch{}
  const themeToggle=$('dashboardTheme');
  if(themeToggle)themeToggle.onclick=()=>{const next=currentTheme==='light'?'dark':'light';applyTheme(next);try{if(typeof localStorage!=='undefined')localStorage.setItem(themeKey,next);}catch{}};
  const syncFilterPills=()=>{const value=$('projectFilter').value||'all';for(const btn of $('projectFilterPills')?.children||[])btn.setAttribute?.('aria-pressed',String(btn.dataset?.source===value));};
  const status=(message,error=false)=>{$('dashboardStatus').textContent=message;$('dashboardStatus').classList.toggle('error',error);};
  async function request(type,fields={}){const response=await chrome.runtime.sendMessage({type,...fields});if(!response?.ok)throw Error(response?.error||'The dashboard could not complete this request.');return response.result;}
  async function ensureHostAccess(hostOrUrl){
   if(typeof chrome?.permissions?.request!=='function')return;
   try{
    const origin=new URL(hostOrUrl).origin;
    if(origin.startsWith('https://'))await chrome.permissions.request({origins:[origin+'/*']});
   }catch{}
  }
  async function importAndOpenLocal(load){
   if(!globalThis.KiCadLocalImport||!globalThis.KiCadLocalHandoff){
    if(typeof location!=='undefined'&&location.assign)location.assign('local-viewer.html');
    return;
   }
   status('Opening selected files…');
   try{
    const result=await load();
    const token=await KiCadLocalHandoff.save(result);
    const target='local-viewer.html?handoff='+encodeURIComponent(token);
    if(typeof location!=='undefined'&&typeof location.assign==='function')location.assign(target);
    else if(chrome?.tabs?.create)await chrome.tabs.create({url:chrome.runtime?.getURL?chrome.runtime.getURL(target):target});
   }catch(error){status(error?.message||String(error),true);}
  }
  function wireLocalPickers(){
   const openFiles=$('dashboardOpenFiles'),openFolder=$('dashboardOpenFolder'),fileInput=$('dashboardFileInput'),folderInput=$('dashboardFolderInput');
   if(openFiles&&fileInput)openFiles.onclick=()=>fileInput.click?.();
   if(openFolder&&folderInput)openFolder.onclick=()=>folderInput.click?.();
   if(fileInput)fileInput.onchange=async()=>{const files=[...(fileInput.files||[])];fileInput.value='';if(files.length)await importAndOpenLocal(()=>KiCadLocalImport.readFiles(files,{stripFolder:false}));};
   if(folderInput)folderInput.onchange=async()=>{const files=[...(folderInput.files||[])];folderInput.value='';if(files.length)await importAndOpenLocal(()=>KiCadLocalImport.readFiles(files,{stripFolder:true}));};
   document.addEventListener?.('dragover',event=>{if([...(event.dataTransfer?.types||[])].includes('Files')){event.preventDefault();document.body?.classList?.add?.('dropping');}});
   document.addEventListener?.('dragleave',event=>{if(!event.relatedTarget)document.body?.classList?.remove?.('dropping');});
   document.addEventListener?.('drop',event=>{if([...(event.dataTransfer?.types||[])].includes('Files')){event.preventDefault();document.body?.classList?.remove?.('dropping');void importAndOpenLocal(()=>KiCadLocalImport.dropped(event.dataTransfer));}});
  }
  wireLocalPickers();
  const dateLabel=value=>new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  function render(){
   syncFilterPills();
   const search=$('searchProjects').value.trim().toLocaleLowerCase(),filter=$('projectFilter').value,matching=entries.filter(entry=>(filter==='all'||entry.kind===filter||entry.provider===filter)&&(!search||[entry.name,entry.repository,entry.host,entry.provider,entry.file].filter(Boolean).join(' ').toLocaleLowerCase().includes(search))),container=$('recentProjects');container.replaceChildren();$('recentCount').textContent=entries.length?String(entries.length):'';$('clearHistory').disabled=!entries.length;$('emptyProjects').hidden=entries.length>0;
  for(const entry of matching){
   const isAltium=/\.(?:prjpcb|schdoc|pcbdoc)$/i.test(entry.file||'');
   const card=node('article');card.className='project-card';const top=node('div');top.className='card-top';const badge=node('span',(entry.kind==='local'?'Local files':entry.provider==='github'?'GitHub':'GitLab')+(isAltium?' · Altium (Experimental)':''));badge.className='source-badge '+(entry.kind==='local'?'local':entry.provider);const remove=node('button','×');remove.type='button';remove.className='remove-project';remove.setAttribute('aria-label','Remove '+entry.name+' from recent projects');remove.title='Remove from local history';remove.onclick=async()=>{remove.disabled=true;try{await request('project-recents-remove',{id:entry.id});await refresh();}catch(error){status(error.message,true);remove.disabled=false;}};top.append(badge,remove);card.append(top,node('h3',entry.name));
   const location=node('p',entry.kind==='local'?'Requires files · select files directly to reopen':entry.repository);location.className='project-repository';card.append(location);
   const detail=node('p',entry.kind==='local'?'Source files are not cached by this history.':new URL(entry.host).host+' · '+entry.file+' · '+entry.ref.slice(0,12));detail.className='project-detail';card.append(detail);const bottom=node('div');bottom.className='card-bottom';const time=node('time','Opened '+dateLabel(entry.lastOpened));time.className='last-opened';time.dateTime=new Date(entry.lastOpened).toISOString();time.title=new Date(entry.lastOpened).toLocaleString();const open=node('button',entry.kind==='local'?'Select files':'Open project');open.type='button';open.className='open-project';open.disabled=entry.kind==='remote'&&!networkEnabled;open.onclick=async()=>{if(entry.kind==='local'&&$('dashboardFileInput')?.click){$('dashboardFileInput').click();return;}open.disabled=true;try{if(entry.kind==='remote')await ensureHostAccess(entry.host||'https://github.com');await request('dashboard-open-recent',{id:entry.id,...(entry.kind==='remote'&&typeof chrome?.permissions?.request==='function'?{ensureSession:true}:{})});open.disabled=false;}catch(error){status(error.message,true);open.disabled=false;}};bottom.append(time,open);card.append(bottom);container.append(card);
  }
  if(entries.length&&!matching.length){const empty=node('p','No projects match these filters.');empty.className='status';container.append(empty);}
 }
 async function refresh(){const ticket=++loading;try{const result=await request('project-recents-list');if(ticket!==loading)return;entries=result.entries;networkEnabled=result.networkEnabled===true;$('openOnline').disabled=!networkEnabled;$('projectUrl').disabled=!networkEnabled;status(!networkEnabled?'Online projects are disabled by administrator policy. Local files and history controls remain available.':'');render();}catch(error){if(ticket===loading){status(error.message,true);$('clearHistory').disabled=false;}}}
 $('searchProjects').oninput=render;$('projectFilter').onchange=render;
 for(const btn of $('projectFilterPills')?.children||[])btn.onclick=()=>{$('projectFilter').value=btn.dataset?.source||'all';render();};
 $('openProject').onsubmit=async event=>{event.preventDefault();const button=$('openOnline'),rawUrl=$('projectUrl').value.trim();button.disabled=true;status('Opening repository…');try{await ensureHostAccess(rawUrl);await request('dashboard-open-project',{url:rawUrl,...(typeof chrome?.permissions?.request==='function'?{ensureSession:true}:{})});status('Project workspace opened in a new tab.');}catch(error){status(error.message,true);}finally{button.disabled=!networkEnabled;}};
 $('clearHistory').onclick=()=>{$('clearDialog').showModal();$('cancelClear').focus();};$('cancelClear').onclick=()=>$('clearDialog').close();$('confirmClear').onclick=async()=>{const button=$('confirmClear');button.disabled=true;try{await request('project-recents-clear',{confirmed:true});$('clearDialog').close();await refresh();status('Recent project history cleared from this browser.');}catch(error){status(error.message,true);}finally{button.disabled=false;}};
 chrome.storage?.onChanged?.addListener((changes,area)=>{if(area==='local'&&Object.hasOwn(changes,KiCadProjectRecents.KEY))void refresh();});void refresh();
})();
