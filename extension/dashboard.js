/* Dashboard transport is limited to local metadata and explicit project opens. */
 (()=>{'use strict';
  const $=id=>document.getElementById(id),node=(tag,text)=>{const value=document.createElement(tag);if(text!==undefined)value.textContent=text;return value;};let entries=[],networkEnabled=false,loading=0;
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
   if(toggle){
    const label=light?'Dark theme':'Light theme';
    toggle.setAttribute('aria-pressed',String(light));
    toggle.setAttribute('aria-label',label);
    toggle.title=label;
    if(globalThis.KiCadUIIcons)KiCadUIIcons.label(toggle,label);
    else toggle.textContent=label;
   }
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
  const sourcePicker=$('onlineSource'),projectInput=$('searchProjects'),driveKeyInput=$('driveApiKey');
  const suggestions=$('projectSuggestions'),openLinkButton=$('openOnline');
  let suggestionsOpen=false,suggestionActions=[],activeSuggestion=-1,openingLink=false;
  function projectLink(){
   const raw=projectInput.value.trim();
   if(!/^https:\/\//i.test(raw))return null;
   try{const url=new URL(raw);return url.hostname&&!url.username&&!url.password?url:null;}catch{return null;}
  }
  function sourceKind(url){
   if(sourcePicker.value&&sourcePicker.value!=='auto')return sourcePicker.value;
   const h=url?.hostname?.toLowerCase()||'';
   if(h==='drive.google.com'||h==='drive.usercontent.google.com'||h==='docs.google.com'||h==='dropbox.com'||h==='www.dropbox.com')return 'drive';
   return h==='bitbucket.org'?'bitbucket':'repository';
  }
  function syncSource(link){
   const drive=Boolean(networkEnabled&&link&&sourceKind(link)==='drive');
   $('driveSettings').hidden=true; // Direct API-free Google Drive import is default
   sourcePicker.disabled=!networkEnabled;
   driveKeyInput.disabled=!drive;
   if(!drive)driveKeyInput.value='';
   openLinkButton.hidden=!link||!networkEnabled;
   openLinkButton.disabled=openLinkButton.hidden||openingLink;
  }
  function setActiveSuggestion(index){
   activeSuggestion=index;
   for(let i=0;i<suggestions.children.length;i++)suggestions.children[i].setAttribute('aria-selected',String(i===index));
   const current=suggestions.children[index];
   if(!current){projectInput.removeAttribute('aria-activedescendant');return;}
   projectInput.setAttribute('aria-activedescendant',current.id);
   current.scrollIntoView?.({block:'nearest'});
  }
  function closeSuggestions(){
   suggestionsOpen=false;suggestions.hidden=true;
   projectInput.setAttribute('aria-expanded','false');
   setActiveSuggestion(-1);
  }
  async function openRecent(entry,button){
   if(entry.kind==='local'&&$('dashboardFileInput')?.click){$('dashboardFileInput').click();return;}
   if(entry.kind==='remote'&&!networkEnabled)return;
   if(button)button.disabled=true;
   try{
    if(entry.kind==='remote')await ensureHostAccess(entry.host||'https://github.com');
    await request('dashboard-open-recent',{id:entry.id,...(entry.kind==='remote'&&typeof chrome?.permissions?.request==='function'?{ensureSession:true}:{})});
   }catch(error){status(error.message,true);}
   finally{if(button)button.disabled=false;}
  }
  function renderSuggestions(link,matching){
   const previous=activeSuggestion;
   suggestions.replaceChildren();suggestionActions=[];
   if(!suggestionsOpen||!projectInput.value.trim()){closeSuggestions();return;}
   const add=(title,detail,badge,action)=>{
    const row=node('li'),copy=node('div'),tag=node('span',badge);
    row.id='project-suggestion-'+suggestionActions.length;
    row.setAttribute('role','option');
    row.className=badge==='Link'?'link-suggestion':'recent-suggestion';
    tag.className='project-suggestion-badge';
    copy.append(node('strong',title),node('small',detail));
    row.append(copy,tag);
    suggestionActions.push(()=>{closeSuggestions();return action();});
    row.onmousedown=event=>event.preventDefault();
    row.onclick=suggestionActions.at(-1);
    suggestions.append(row);
   };
   if(link&&networkEnabled)add('Open link',link.href,'Link',openProjectLink);
   for(const entry of matching.filter(entry=>networkEnabled||entry.kind==='local').slice(0,6)){
    add(entry.name,entry.repository||'Select local files','Recent',()=>openRecent(entry));
   }
   suggestions.hidden=!suggestionActions.length;
   projectInput.setAttribute('aria-expanded',String(!suggestions.hidden));
   setActiveSuggestion(previous<suggestionActions.length?previous:-1);
  }
  sourcePicker.onchange=()=>render();
  async function importAndOpenLocal(load,progress='Opening selected files…'){
   if(!globalThis.KiCadLocalImport||!globalThis.KiCadLocalHandoff){
    if(typeof location!=='undefined'&&location.assign)location.assign('local-viewer.html');
    return;
   }
   status(progress);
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
  globalThis.KiCadUIIcons?.decorate(document);
  const help=document.querySelector?.('.dashboard-help');
  if(help){
   const trigger=help.querySelector('summary');
   document.addEventListener('pointerdown',event=>{
    if(help.open&&!help.contains(event.target))help.open=false;
   });
   help.addEventListener('focusout',event=>{
    if(help.open&&event.relatedTarget&&!help.contains(event.relatedTarget))help.open=false;
   });
   help.addEventListener('keydown',event=>{
    if(!help.open||event.key!=='Escape'||event.defaultPrevented)return;
    event.preventDefault();event.stopPropagation();help.open=false;trigger.focus();
   });
   for(const action of help.querySelectorAll('a,button')){
    action.addEventListener('click',()=>{help.open=false;trigger.focus();},{capture:true});
   }
  }
  const compatibility=globalThis.KiCadFileCompatibility;
  if(compatibility){
   const dialog=$('compatibilityDialog'),input=$('compatibilityInput'),source=$('compatibilitySource');
   const list=$('compatibilityFeatures'),warnings=$('compatibilityWarnings'),upgrade=$('compatibilityUpgrade');
   let latestCheck=0;
   function showFeatures(info){
    let needsUpgrade=false;
    const rows=compatibility.features.map(feature=>{
     const result=info?.majorVersion?compatibility.capability(info,feature.id):null;
     const row=node('li'),label=node('div'),badge=node('span',
      result?(result.available?'Supported':result.upgrade?'Newer KiCad required':'Unavailable'):'KiCad '+feature.since+'+');
     badge.className='compatibility-badge';
     badge.dataset.state=result?(result.available?'supported':'limited'):'reference';
     label.append(node('strong',feature.label));
     const detail=result&&!result.available?result.reason:feature.limitation;
     if(detail)label.append(node('p',detail));
     row.append(label,badge);
     needsUpgrade ||= Boolean(result?.upgrade);
     return row;
    });
    list.replaceChildren(...rows);
    warnings.replaceChildren(...(info?.warnings||[]).map(message=>node('li',message)));
    warnings.hidden=!info?.warnings.length;
    upgrade.hidden=!needsUpgrade;
   }
   $('dashboardCompatibility').onclick=()=>{
    const menu=document.querySelector?.('.dashboard-help');
    if(menu?.open){menu.open=false;menu.querySelector('summary')?.focus();}
    if(!list.children.length)showFeatures(null);
    if(!dialog.open)dialog.showModal();
   };
   $('compatibilityClose').onclick=()=>dialog.close();
   $('compatibilityPick').onclick=()=>input.click();
   input.onchange=async()=>{
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    const ticket=++latestCheck;
    source.textContent='Checking '+file.name+'…';
    showFeatures(null);
    try{
     if(!/\.(?:kicad_sch|kicad_pcb|sch|brd)$/i.test(file.name))throw Error('Choose a KiCad schematic or board.');
     if(file.size>KiCadDesignDiff.sourceByteLimit(file.name))throw Error('This drawing exceeds the supported file size.');
     const content=await file.text();
     if(ticket!==latestCheck)return;
     const info=compatibility.inspect(KiCadDesignDiff.parse(content,{compactCopper:true}));
     const version=info.generatorVersion?'KiCad '+info.generatorVersion:'KiCad version unavailable';
     source.textContent=[file.name,version,info.formatVersion&&'Format '+info.formatVersion].filter(Boolean).join(' · ');
     showFeatures(info);
    }catch(error){
     if(ticket===latestCheck)source.textContent=file.name+' · '+error.message;
    }
   };
  }
  const dateLabel=value=>new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
  function render(){
   syncFilterPills();
   const search=projectInput.value.trim().toLocaleLowerCase(),link=projectLink(),filter=$('projectFilter').value;
   const matching=entries.filter(entry=>{
    if(filter!=='all'&&entry.kind!==filter&&entry.provider!==filter)return false;
    const repository=entry.repository&&entry.host?entry.host.replace(/\/$/,'')+'/'+entry.repository:null;
    const values=[entry.name,entry.repository,entry.host,entry.provider,entry.file,repository];
    if(!search||values.some(value=>value?.toLocaleLowerCase().includes(search)))return true;
    if(!link||!repository)return false;
    const address=(link.origin+link.pathname).toLocaleLowerCase(),base=repository.toLocaleLowerCase();
    return address===base||address.startsWith(base+'/');
   });
   syncSource(link);
   renderSuggestions(link,matching);
   const container=$('recentProjects');
   container.replaceChildren();
   $('recentCount').textContent=entries.length?String(entries.length):'';
   $('clearHistory').disabled=!entries.length;
   $('emptyProjects').hidden=entries.length>0;
  for(const entry of matching){
   const isAltium=/\.(?:prjpcb|schdoc|pcbdoc)$/i.test(entry.file||'');
   const card=node('article');card.className='project-card';const top=node('div');top.className='card-top';const badge=node('span',(entry.kind==='local'?'Local files':entry.provider==='github'?'GitHub':'GitLab')+(isAltium?' · Altium (Experimental)':''));badge.className='source-badge '+(entry.kind==='local'?'local':entry.provider);const remove=node('button','×');remove.type='button';remove.className='remove-project';remove.setAttribute('aria-label','Remove '+entry.name+' from recent projects');remove.title='Remove from local history';remove.onclick=async()=>{remove.disabled=true;try{await request('project-recents-remove',{id:entry.id});await refresh();}catch(error){status(error.message,true);remove.disabled=false;}};top.append(badge,remove);card.append(top,node('h3',entry.name));
   const location=node('p',entry.kind==='local'?'Requires files · select files directly to reopen':entry.repository);location.className='project-repository';card.append(location);
   const detail=node('p',entry.kind==='local'?'Source files are not cached by this history.':new URL(entry.host).host+' · '+entry.file+' · '+entry.ref.slice(0,12));detail.className='project-detail';card.append(detail);const bottom=node('div');bottom.className='card-bottom';const time=node('time','Opened '+dateLabel(entry.lastOpened));time.className='last-opened';time.dateTime=new Date(entry.lastOpened).toISOString();time.title=new Date(entry.lastOpened).toLocaleString();const open=node('button',entry.kind==='local'?'Select files':'Open project');open.type='button';open.className='open-project';open.disabled=entry.kind==='remote'&&!networkEnabled;open.onclick=()=>openRecent(entry,open);bottom.append(time,open);card.append(bottom);container.append(card);
  }
  if(entries.length&&!matching.length){const empty=node('p','No projects match these filters.');empty.className='status';container.append(empty);}
 }
 async function refresh(){const ticket=++loading;try{const result=await request('project-recents-list');if(ticket!==loading)return;entries=result.entries;networkEnabled=result.networkEnabled===true;status(!networkEnabled?'Online projects are disabled by administrator policy. Local files and history controls remain available.':'');render();}catch(error){if(ticket===loading){status(error.message,true);$('clearHistory').disabled=false;}}}
 const revealSuggestions=()=>{suggestionsOpen=true;render();};
 projectInput.oninput=()=>{activeSuggestion=-1;revealSuggestions();};
 projectInput.onfocus=projectInput.onclick=revealSuggestions;
 projectInput.onblur=closeSuggestions;
 projectInput.onkeydown=event=>{
  if(event.isComposing)return;
  if(event.key==='Escape'&&!suggestions.hidden){event.preventDefault();closeSuggestions();return;}
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
   if(suggestions.hidden)revealSuggestions();
   const count=suggestionActions.length;
   if(!count)return;
   event.preventDefault();
   const step=event.key==='ArrowDown'?1:-1;
   setActiveSuggestion(activeSuggestion<0?(step>0?0:count-1):(activeSuggestion+step+count)%count);
  }else if(event.key==='Enter'&&!suggestions.hidden&&activeSuggestion>=0){
   event.preventDefault();void suggestionActions[activeSuggestion]();
  }
 };
 $('projectFilter').onchange=render;
 for(const btn of $('projectFilterPills')?.children||[])btn.onclick=()=>{$('projectFilter').value=btn.dataset?.source||'all';render();};
 $('openProject').onsubmit=event=>{event.preventDefault();return openProjectLink();};
 async function openProjectLink(){
  const link=projectLink();
  if(!networkEnabled||!link||openingLink)return;
  const rawUrl=projectInput.value.trim(),kind=sourceKind(link);
  closeSuggestions();openingLink=true;openLinkButton.disabled=true;
  try{
   if(kind==='repository'){
    status('Opening repository…');
    await ensureHostAccess(rawUrl);
    await request('dashboard-open-project',{url:rawUrl,...(typeof chrome?.permissions?.request==='function'?{ensureSession:true}:{})});
    status('Project workspace opened in a new tab.');
    return;
   }
   if(kind==='drive'){
    const driveKey=driveKeyInput.value.trim();
    if(driveKey&&/^[A-Za-z0-9_-]{20,128}$/.test(driveKey)){
     const adapter=globalThis.KiCadDriveSnapshot;
     const source=adapter?.parse(rawUrl,kind);
     if(!source)throw Error('Enter a public Google Drive file or folder link.');
     driveKeyInput.value='';
     const granted=await chrome.permissions?.request?.({origins:[source.origin+'/*']});
     if(!granted)throw Error('Allow read access to Google Drive to import this project.');
     await importAndOpenLocal(async()=>{
      const reply=await KiCadChunkedReplies.send(chrome.runtime,{type:'dashboard-import-snapshot',sourceKind:kind,url:rawUrl,driveKey});
      if(!reply?.ok)throw Error(reply?.error||'Could not import the project.');
      return reply.result;
     },'Importing a read-only Google Drive snapshot…');
     return;
    }
    // Direct API-key-free Google Drive import (public shared files, ZIPs, and folders)
    const cloud=globalThis.KiCadCloudImport;
    if(!cloud)throw Error('Direct Google Drive importer is unavailable. Reload the extension.');
    await importAndOpenLocal(async()=>{
     const {entries,stripFolder}=await cloud.fetchCloudEntries(rawUrl,{
      requestPermission:async origins=>{
       if(typeof chrome?.permissions?.request==='function'){
        const ok=await chrome.permissions.request({origins});
        if(!ok)throw Error('Allow read access to Google Drive to open this shared link.');
       }
      }
     });
     return KiCadLocalImport.readFiles(entries,{stripFolder});
    },'Downloading directly from Google Drive (no API key required)…');
    return;
   }
   const adapter=globalThis.KiCadGitSnapshot;
   const source=adapter?.parse(rawUrl,kind);
   if(!source)throw Error('Enter a public project link for the chosen source.');
   const granted=await chrome.permissions?.request?.({origins:[source.origin+'/*']});
   if(!granted)throw Error('Allow read access to the source host to import this project.');
   await importAndOpenLocal(async()=>{
    const reply=await KiCadChunkedReplies.send(chrome.runtime,{type:'dashboard-import-snapshot',sourceKind:kind,url:rawUrl});
    if(!reply?.ok)throw Error(reply?.error||'Could not import the project.');
    return reply.result;
   },'Importing a read-only project snapshot…');
  }catch(error){status(error.message,true);}
  finally{openingLink=false;syncSource(projectLink());}
 }
 $('clearHistory').onclick=()=>{$('clearDialog').showModal();$('cancelClear').focus();};$('cancelClear').onclick=()=>$('clearDialog').close();$('confirmClear').onclick=async()=>{const button=$('confirmClear');button.disabled=true;try{await request('project-recents-clear',{confirmed:true});$('clearDialog').close();await refresh();status('Recent project history cleared from this browser.');}catch(error){status(error.message,true);}finally{button.disabled=false;}};
 chrome.storage?.onChanged?.addListener((changes,area)=>{if(area==='local'&&Object.hasOwn(changes,KiCadProjectRecents.KEY))void refresh();});void refresh();
})();
