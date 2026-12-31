/* Read-only project/fabrication workspace; all remote reads use the privileged host. */
(()=>{'use strict';
 const runtimeSend=(message,options)=>globalThis.KiCadChunkedReplies?globalThis.KiCadChunkedReplies.send(chrome.runtime,message,options):chrome.runtime.sendMessage(message);
 const params=new URLSearchParams(globalThis.KiCadVSCodeContext?.search??location.search),repository=params.get('repository'),rootFile=params.get('file');const provider=params.get('provider')||'github',providerContext=provider==='gitlab'?{provider,host:params.get('host')||'https://gitlab.com'}:{};const initialRef=params.get('ref')||params.get('head');let ref=initialRef,active=rootFile,inventory=[],settings=null,source='',tab='overview',canvas=null,epoch=0,disposed=false,totalGerberBytes=0,measure=false,start=null,end=null;
 const namedBranch=globalThis.KiCadProjectLaunch?.branchName(params.get('historyBranch')||initialRef)||'';
 const pullNumber=params.get('pullNumber'),pullRepository=params.get('pullRepository'),reviewContext=pullNumber?{headRepository:repository,pullNumber,pullRepository,...(params.get('base')?{base:params.get('base')}:{})}:{};
 if(params.get('reviewNumber')&&params.get('reviewRepository')){
  reviewContext.reviewNumber=params.get('reviewNumber');reviewContext.reviewRepository=params.get('reviewRepository');
 }
 const comparisonWarning=pullNumber&&!params.get('base')?'PR head loaded; merge-base comparison unavailable. ':'';
 const $=id=>document.getElementById(id),node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;},layers=new Map(),colors=['#e67c6b','#6199ef','#e4c066','#78cbb0','#d599de','#b4cf78'];
 const drawing=path=>/\.(kicad_(sch|pcb)|sch|brd|schdoc|dsn|edf|pcbdoc|alg|mcm)$/i.test(path),gerber=path=>KiCadGerberRenderer.isFabricationPath(path);
 const status=text=>$('projectStatus').textContent=text,warning=text=>$('projectWarnings').textContent=comparisonWarning+text;
 let inventoryFailure=null;
 let projectFormat=null;
 function syncProjectFormat(){
  const data=globalThis.KiCadBrowserData;
  if(!data)return;
  projectFormat=data.projectFormat([rootFile,...inventory],params.get('projectFormat')==='mixed'?'mixed':null);
  loading?.setTitle?.(data.projectLoadingTitle(projectFormat));
  data.updateAltiumBadge($('projectAltiumBadge'),projectFormat);
 }
 function clearRecovery(){
  const card=$('projectRecovery');
  card.hidden=true;
  card.replaceChildren();
  document.body.classList.remove('project-load-failed');
 }
 function showRecovery(path,error){
  const local=Boolean(globalThis.KiCadLocalRuntime||(globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidOnline));
  const providerName=provider==='gitlab'?'GitLab':'GitHub';
  const card=$('projectRecovery'),heading=node('h2','Couldn’t open this project file');
  heading.id='projectRecoveryHeading';
  const summary=node('p',inventoryFailure?'The file list and the requested file couldn’t be loaded.':'The requested file couldn’t be loaded. You can still choose another file from the project tree.');
  const locationLabel=node('p',path+(ref?' · '+ref:''));
  locationLabel.className='project-recovery-file';
  const actions=node('div');
  actions.className='project-recovery-actions';
  const retry=button(inventoryFailure?'Retry project':'Retry file',()=>retryLoad());
  retry.className='project-recovery-primary';
  actions.append(retry);
  const denied=!local&&globalThis.KiCadProjectLaunch?.accessDenied?.(inventoryFailure?.message||error.message);
  const link=(label,href)=>{
   const anchor=node('a',label);
   anchor.href=href;anchor.target='_blank';anchor.rel='noopener noreferrer';
   return anchor;
  };
  if(!local){
   const projectURL=globalThis.KiCadProjectLaunch?.repositoryProjectsURL({repository,ref,file:path,...providerContext},name=>chrome.runtime.getURL(name));
   const repositoryURL=projectURL&&new URL(projectURL,location.href).searchParams.get('source');
   if(repositoryURL)actions.append(link('Open on '+providerName,repositoryURL));
   actions.append(link('Open local workspace',chrome.runtime.getURL('local-viewer.html')));
  }
  const help=!local&&inventoryFailure?node('p','If your browser session expired, sign in on '+providerName+' in this profile, then retry. To work from a downloaded ZIP, extract it and open the folder in the local workspace.'):null;
  const details=node('details');
  details.append(node('summary','Error details'),node('p',error.accessIssue?.message||error.message));
  if(error.accessIssue?.action)details.append(node('p',error.accessIssue.action));
  if(inventoryFailure&&inventoryFailure.message!==error.message)details.append(node('p',inventoryFailure.accessIssue?.message||inventoryFailure.message));
  if(help)details.append(help);
  if(denied&&globalThis.chrome?.runtime?.openOptionsPage)details.append(button('Sign in via Settings',()=>chrome.runtime.openOptionsPage()));
  card.replaceChildren(heading,summary,locationLabel,actions,details);
  card.hidden=false;
  document.body.classList.add('project-load-failed');
  status('');
 }
 async function request(type,extra={},signal){
  const scoped=Boolean(signal&&['project-file','project-inventory'].includes(type)&&!globalThis.KiCadLocalRuntime&&(!globalThis.KiCadVSCodeContext||globalThis.KiCadAndroidRuntime)),loadId=globalThis.crypto?.randomUUID?.()||('project-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  if(signal?.aborted)throw signal.reason||Error('Loading stopped.');
  const pending=runtimeSend({type,repository,ref,...extra,...providerContext,...(scoped?{loadId}:{})},{signal});
  const result=signal?await new Promise((resolve,reject)=>{let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);error?reject(error):resolve(value);};const abort=()=>{if(scoped)void runtimeSend({type:'load-cancel',loadId,...providerContext}).catch(()=>{});finish(signal.reason||Object.assign(Error('Loading stopped.'),{name:'AbortError'}));};const timer=setTimeout(()=>{if(scoped)void runtimeSend({type:'load-cancel',loadId,...providerContext}).catch(()=>{});finish(Error('Loading stopped after 5 minutes. Retry this file.'));},300000);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();Promise.resolve(pending).then(value=>finish(null,value),error=>finish(error));}):await pending;
  if(!result?.ok){const error=Error(result?.error||'Project request failed.');error.accessIssue=result?.accessIssue;if(!['project-inventory','project-file'].includes(type)&&error.accessIssue)globalThis.KiCadStartupHealth?.showAccessIssue(error.accessIssue);throw error;}return result.result;
 }
 function button(label,fn){const n=node('button',label);n.type='button';n.onclick=fn;return n;}
 if(params.get('projectOnly')!=='1'&&!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime&&['chrome-extension:','moz-extension:'].includes(location.protocol)){
  const projects=button('Projects',()=>{
   const url=globalThis.KiCadProjectLaunch?.repositoryProjectsURL({repository,ref,file:rootFile,branch:namedBranch,...providerContext},p=>chrome.runtime.getURL(p));
   globalThis.open(url||chrome.runtime.getURL('dashboard.html'),'_blank','noopener');
  });
  projects.title='Projects in this repository';
  document.querySelector('.project-header')?.prepend(projects);
 }
 let setupReturnTab='overview',settingsPainted=null;
 function activate(name){if(settings&&['settings','constraints','stackup'].includes(name)&&settingsPainted!==settings){settingsPainted=settings;renderSettings();stackup();}document.body.classList.toggle('focus-drawing',name==='overview'&&Boolean(previewFrame)&&!homeVisible);if(name==='constraints'&&tab!=='constraints')setupReturnTab=tab;document.body.classList.toggle('board-setup-active',name==='constraints');tab=name;for(const id of ['overview','settings','constraints','stackup','gerber','analysis','html','source']){$(id+'Panel').hidden=id!==name;$(id+'Tab').setAttribute('aria-pressed',String(id===name));}if(name==='analysis')showAnalysis();if(name==='gerber'){ensureCanvas();canvas.resize();canvas.draw();}}
 const analysisFile=path=>/\.(json|csv|tsv|wbk|raw|fft|prn|asc|cir|net|sp|spi|spice|ckt|scs|plt|html?|egres|s[1-9][0-9]?p)$/i.test(path)||/\.txt$/i.test(path)&&/(report|analysis|sim|thermal|mechanic)/i.test(path);
 function showAnalysis(){
  const list=$('analysisReportList'),host=$('analysisPreviewHost');list.replaceChildren();for(const file of inventory.filter(f=>analysisFile(f.path)))list.append(button(file.path,()=>load(file.path)));
  if(globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime){const info=node('p','Saved analysis, simulation and KiCad Monkey reports open in their own Results tab.');host.replaceChildren(info);if(analysisFile(active))host.append(button('Open saved report',async()=>{try{await KiCadEngineeringLauncher.open('analysis-viewer.html',{repository,ref,file:active,...providerContext});}catch(error){info.textContent=error.message;}}));return;}
  if(!analysisFile(active)){host.replaceChildren(node('p','Select a saved analysis report above.'));return;}
  const url=chrome.runtime.getURL('analysis-viewer.html')+'?'+new URLSearchParams({repository,ref,file:active,...providerContext});if(host.children[0]?.src===url)return;
  const frame=node('iframe');frame.title='Read-only analysis: '+active;frame.src=url;host.replaceChildren(frame);
 }
 let loadController=null,retryLoad=()=>discover();
 const loading=globalThis.KiCadLoading?.indicator(document.body,{fullscreen:true,onStop:()=>{epoch++;loadController?.abort(Object.assign(Error('Loading stopped.'),{name:'AbortError'}));loading.hide();status('Loading stopped. ');$('projectStatus').append(button('Retry loading',()=>retryLoad()));}});
 const renderedSettings=new Map(),parsedSettings=new Map();let parsedBytes=0;
 const folderState=new Map(),collapsedSheets=new Set();let hierarchy=null,previewFrame=null,homeVisible=false;
 const schematicPath=path=>/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(path);
 function findSheetCandidates(targetPath){
  const schematics=inventory.filter(f=>schematicPath(f.path)).map(f=>f.path);
  if(!schematics.length)return [];
  const resolved=globalThis.KiCadBrowserData?.resolveSheetPath?.(active||rootFile||'',targetPath,schematics);
  if(resolved)return [resolved];
  const leaf=String(targetPath||'').replace(/\\/g,'/').split('/').at(-1).toLowerCase();
  const stem=leaf.replace(/\.(kicad_sch|sch|schdoc|dsn|edf)$/i,'');
  if(!stem)return [];
  return schematics.filter(p=>{const b=p.split('/').at(-1).toLowerCase();return b===leaf||b.includes(stem);}).slice(0,5);
 }
 function renderTree(){
  const query=$('fileSearch').value.toLowerCase(),hierarchyPaths=new Set(hierarchy?.sheets.map(s=>s.path)||[]),tree={folders:new Map(),files:[]};for(const entry of inventory.filter(e=>!hierarchyPaths.has(e.path)&&e.path.toLowerCase().includes(query))){const parts=entry.path.split('/'),name=parts.pop();let folder=tree;for(const part of parts){if(!folder.folders.has(part))folder.folders.set(part,{folders:new Map(),files:[]});folder=folder.folders.get(part);}folder.files.push({...entry,name});}
  const render=(value,holder,prefix='')=>{for(const [name,child]of [...value.folders].sort(([a],[b])=>a.localeCompare(b))){const details=node('details'),summary=node('summary',name),body=node('div');const folderPath=prefix+name+'/';details.open=Boolean(query)||(folderState.has(folderPath)?folderState.get(folderPath):active?.startsWith(folderPath));details.ontoggle=()=>{if(!query)folderState.set(folderPath,details.open);};details.append(summary,body);render(child,body,folderPath);holder.append(details);}for(const entry of value.files.sort((a,b)=>a.name.localeCompare(b.name))){const row=button(entry.name,()=>load(entry.path));row.className='project-file-row';row.dataset.kind=schematicPath(entry.path)?'schematic':/\.(kicad_pcb|brd|pcbdoc|alg|mcm)$/i.test(entry.path)?'board':/\.(kicad_pro|pro|prjpcb|opj)$/i.test(entry.path)?'project':gerber(entry.path)?'gerber':'settings';row.setAttribute('aria-pressed',String(active===entry.path));row.title=entry.path;holder.append(row);}};$('fileTree').replaceChildren();if(hierarchy){const title=node('h3','Schematic hierarchy'),rows=node('div');rows.className='sheet-tree';rows.setAttribute('aria-label','Schematic sheet hierarchy');$('fileTree').append(title,rows);for(const entry of KiCadReviewWorkspace.sheetEntries(hierarchy.sheets,hierarchy.links,query,collapsedSheets)){const row=node('div');row.className='sheet-row';row.style.paddingLeft=Math.min(entry.depth,12)*12+'px';if(entry.unavailable){row.className='sheet-row sheet-row-unavailable';const candidates=findSheetCandidates(entry.target);const labelSpan=node('span','! '+entry.target+' — unavailable');labelSpan.className='sheet-unavailable-label';labelSpan.title=entry.target;row.append(labelSpan);if(candidates.length===1){const openMatch=button('Open '+candidates[0].split('/').at(-1),()=>load(candidates[0]));openMatch.className='sheet-locate-btn';openMatch.title='Open matching schematic: '+candidates[0];row.append(openMatch);}else{const findBtn=button('Find',()=>{const stem=String(entry.target||'').replace(/\\/g,'/').split('/').at(-1).replace(/\.(kicad_sch|sch|schdoc|dsn|edf)$/i,'');const hasStemMatch=stem&&inventory.some(f=>schematicPath(f.path)&&f.path.toLowerCase().includes(stem.toLowerCase()));$('fileSearch').value=hasStemMatch?stem:'.kicad_sch';renderTree();$('fileSearch').focus?.();});findBtn.className='sheet-locate-btn';findBtn.title='Search repository schematics for '+entry.target;row.append(findBtn);}rows.append(row);continue;}const sheet=entry.sheet,toggle=button(entry.hasChildren?(collapsedSheets.has(sheet.path)&&!query?'▸':'▾'):'',()=>{if(collapsedSheets.has(sheet.path))collapsedSheets.delete(sheet.path);else collapsedSheets.add(sheet.path);renderTree();});toggle.className='sheet-toggle';toggle.disabled=!entry.hasChildren||Boolean(query);if(entry.hasChildren)toggle.setAttribute('aria-expanded',String(!collapsedSheets.has(sheet.path)||Boolean(query)));const open=button(sheet.label,()=>{if(params.get('projectOnly')==='1')parent.postMessage({type:'kicad-review:project-sheet',file:sheet.path},location.origin);else previewFrame?.contentWindow?.postMessage({type:'kicad-review:open-sheet',file:sheet.path},location.origin);});open.className='sheet-open'+(sheet.path===hierarchy.active?' selected':'')+(hierarchy.highlighted.includes(sheet.path)?' net-sheet-match':'');open.title=sheet.path;open.dataset.kind='schematic';if(hierarchy.highlighted.includes(sheet.path)){const badge=node('span','●');badge.className='sheet-net-badge';badge.title='Highlighted net present';open.append(badge);open.setAttribute('aria-label',sheet.label+' · highlighted net present');}row.append(toggle,open);rows.append(row);}if(hierarchy.highlighted.length)$('fileTree').append(node('p','● Highlighted net present; select a marked sheet to follow it.'));const unlinkedSchematics=inventory.filter(f=>schematicPath(f.path)&&!hierarchyPaths.has(f.path)&&(!query||f.path.toLowerCase().includes(query)));if(unlinkedSchematics.length){const extra=node('details');extra.className='unlinked-schematics';extra.open=Boolean(query);extra.append(node('summary','Other schematics ('+unlinkedSchematics.length+')'));const body=node('div');for(const file of unlinkedSchematics.sort((a,b)=>a.path.localeCompare(b.path))){const row=button(file.path,()=>load(file.path));row.className='project-file-row';row.dataset.kind='schematic';row.title=file.path;row.setAttribute('aria-pressed',String(active===file.path));body.append(row);}extra.append(body);$('fileTree').append(extra);}$('fileTree').append(node('h3','Other project files'));}render(tree,$('fileTree'));$('fileSearchStatus').hidden=!query;$('fileSearchStatus').textContent=inventory.filter(file=>file.path.toLowerCase().includes(query)).length+' matching file paths';
 }
 function overview(){
  document.body.classList.toggle('project-home',homeVisible||/\.(kicad_pro|pro|prjpcb|opj)$/i.test(active||''));const holder=$('overviewContent');holder.replaceChildren();if(drawing(active)&&params.get('projectOnly')!=='1'&&!homeVisible)return;
  const projectName=String(active||rootFile||'Project').split('/').at(-1).replace(/\.(kicad_pro|pro|prjpcb|opj|kicad_sch|sch|schdoc|dsn|edf|kicad_pcb|brd|pcbdoc|alg|mcm)$/i,'');
  const hero=node('div');hero.className='project-home-hero';
  const headingRow=node('div');headingRow.className='project-home-heading';
  const title=node('h2',projectName);
  headingRow.append(title);
  if(repository||ref){
   const meta=node('div');meta.className='project-home-context';
   if(repository)meta.append(node('span',repository));
   if(ref){const rev=node('code',/^[a-f0-9]{40}$/i.test(ref)?ref.slice(0,7):ref);rev.title=ref;meta.append(rev);}
   headingRow.append(meta);
  }
  hero.append(headingRow);
  const schematics=inventory.filter(f=>schematicPath(f.path)),boards=inventory.filter(f=>/\.(kicad_pcb|brd|pcbdoc|alg|mcm)$/i.test(f.path)),projects=inventory.filter(f=>/\.(kicad_pro|pro|prjpcb|opj)$/i.test(f.path));
  const stats=node('div');stats.className='project-home-stats';
  for(const [count,singular,plural]of [[projects.length,'project','projects'],[schematics.length,'schematic','schematics'],[boards.length,'layout','layouts'],[inventory.length,'file','files']]){
   if(!count)continue;
   const pill=node('span',count+' '+(count===1?singular:plural));pill.className='project-stat-pill';stats.append(pill);
  }
  if(stats.children.length)hero.append(stats);
  const tools=node('div');tools.className='project-home-tools';
  holder.append(hero,tools);
  const project=/\.(kicad_pro|pro|prjpcb|opj)$/i.test(active||'')?active:projects[0]?.path,stem=project?.replace(/\.(kicad_pro|pro|prjpcb|opj)$/i,'');
  for(const [label,pattern]of [['Schematic',/\.(kicad_sch|sch|schdoc|dsn|edf)$/i],['Layout',/\.(kicad_pcb|brd|pcbdoc|alg|mcm)$/i]]){const candidates=inventory.filter(f=>pattern.test(f.path)),same=candidates.filter(f=>f.path.replace(pattern,'').toLowerCase()===stem?.toLowerCase()),chosen=same.length===1?same[0]:candidates.length===1?candidates[0]:null;
    const action=button('Open '+label,()=>{if(chosen){if(chosen.path===active&&previewFrame){homeVisible=false;document.body.classList.remove('project-home');$('drawingPreview').hidden=false;activate('overview');}else load(chosen.path);}else status(candidates.length?'Choose a '+label.toLowerCase()+' file in the project tree.':'No '+label.toLowerCase()+' file found in this project.');});action.setAttribute('data-icon',label==='Schematic'?'sheet':'board');if(chosen)action.className='project-home-primary';tools.append(action);}
  const calcBtn=button('Calculator',()=>globalThis.KiCadEngineeringLauncher?.open('calculator-viewer.html',{repository,ref,...providerContext}));calcBtn.setAttribute('data-icon','calculator');
  const gerberBtn=button('Gerber viewer',()=>globalThis.KiCadEngineeringLauncher?.open('gerber-viewer.html',{repository,ref,...providerContext}));gerberBtn.setAttribute('data-icon','layers');
  tools.append(calcBtn,gerberBtn);
  const grid=node('div');grid.className='project-home-grid';
  const filesCard=node('section');filesCard.className='project-home-card';
  const filesHead=node('div');filesHead.className='project-home-card-head';filesHead.append(node('h3','Project files'));
  const list=node('div');list.className='project-home-files';const designFiles=inventory.filter(f=>/\.(kicad_pro|pro|prjpcb|opj|kicad_sch|sch|schdoc|dsn|edf|kicad_pcb|brd|pcbdoc|alg|mcm)$/i.test(f.path)).slice(0,256),mainFiles=designFiles.filter(f=>f.path.replace(/\.(kicad_pro|pro|prjpcb|opj|kicad_sch|sch|schdoc|dsn|edf|kicad_pcb|brd|pcbdoc|alg|mcm)$/i,'').toLowerCase()===String(active||rootFile).replace(/\.(kicad_pro|pro|prjpcb|opj|kicad_sch|sch|schdoc|dsn|edf|kicad_pcb|brd|pcbdoc|alg|mcm)$/i,'').toLowerCase());
  const primaryFiles=mainFiles.length?mainFiles:designFiles;
  filesHead.append(node('span',String(primaryFiles.length)));
  filesCard.append(filesHead);
  for(const file of primaryFiles){
   const name=file.path.split('/').at(-1),dir=file.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/')):'';
   const kind=schematicPath(file.path)?'schematic':/\.(kicad_pcb|brd|pcbdoc|alg|mcm)$/i.test(file.path)?'board':'project';
   const action=button(name,()=>load(file.path));action.title=file.path;action.dataset.kind=kind;
   if(dir){const pathTag=node('small',dir);pathTag.className='project-file-dir';action.append(pathTag);}
   list.append(action);
  }
  filesCard.append(list);grid.append(filesCard);
  if(schematics.length>1||(schematics.length===1&&!primaryFiles.some(f=>f.path===schematics[0].path))){
   const schCard=node('section');schCard.className='project-home-card project-home-schematics';
   const schHead=node('div');schHead.className='project-home-card-head';
   schHead.append(node('h3','Schematics & subsheets'),node('span',schematics.length+' found'));
   const schFilter=node('input');schFilter.type='search';schFilter.className='project-home-sheet-filter';schFilter.placeholder='Filter schematics & subsheets…';schFilter.setAttribute('aria-label','Filter schematics and subsheets');
   const schList=node('div');schList.className='project-home-files project-home-sheet-list';
   const renderSchematics=()=>{
    const q=schFilter.value.trim().toLowerCase();
    schList.replaceChildren();
    const filtered=schematics.filter(f=>!q||f.path.toLowerCase().includes(q)).sort((a,b)=>a.path.localeCompare(b.path));
    for(const file of filtered.slice(0,128)){
     const name=file.path.split('/').at(-1),dir=file.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/')):'Project root';
     const action=button(name,()=>load(file.path));action.title=file.path;action.dataset.kind='schematic';
     const pathTag=node('small',dir);pathTag.className='project-file-dir';action.append(pathTag);
     schList.append(action);
    }
    if(!filtered.length)schList.append(node('p','No schematics match "'+schFilter.value.trim()+'".'));
   };
   schFilter.oninput=renderSchematics;
   renderSchematics();
   schCard.append(schHead,schFilter,schList);grid.append(schCard);
  }
  holder.append(grid);
  const details=node('details');details.className='project-home-metadata';details.append(node('summary','Project information'),node('p',inventory.length+' repository files · '+(ref||'unpinned revision')));if(settings)details.append(node('p',settings.sections.length+' saved settings groups · '+settings.file));holder.append(details);globalThis.KiCadUIIcons?.decorate?.(tools);
 }
 function displayValue(value){return typeof value==='string'?value:JSON.stringify(value);}
 const selectedSettingsGroups=new Map();let settingControlId=0;
 function inspect(entry){$('settingValue').textContent=entry.path+'\n'+JSON.stringify(entry.value,null,2);if(tab==='constraints')activate('settings');$('settingSourceDetail').open=true;}
 function control(entry){
  const wrap=node('div');wrap.className='setting-control';const value=node('input');value.id='saved-setting-'+(++settingControlId);value.setAttribute('aria-label',KiCadProjectSettingsUI.label(entry.label));
  if(typeof entry.value==='boolean'){value.type='checkbox';value.checked=entry.value;value.disabled=true;wrap.append(value,node('span',entry.value?'Enabled':'Disabled'));}
  else{value.type='text';value.readOnly=true;value.value=displayValue(entry.value)??'null';value.setAttribute('aria-label',entry.label);wrap.append(value);const unit=KiCadProjectSettingsUI.unit(entry,settings?.file||'');if(unit)wrap.append(node('span',unit));}
  wrap.title=entry.path;const info=button('i',()=>inspect(entry));info.className='setting-info';info.setAttribute('aria-label','Inspect saved source for '+entry.label);wrap.append(info);return wrap;
 }
 function netClassTable(holder,query){
  const classes=KiCadProjectSettingsUI.netClasses(settings);if(!classes.length)return;const keys=['name','clearance','track_width','via_diameter','via_drill','microvia_diameter','microvia_drill','diff_pair_width','diff_pair_gap','diff_pair_via_gap'];
  const card=node('section');card.className='settings-card netclass-card';card.append(node('h3','Net classes'),node('p','Saved class dimensions in mm. Assignments and other class fields remain available below.'));
  const scroll=node('div');scroll.className='settings-table-scroll';const table=node('table'),head=node('tr');for(const key of keys)head.append(node('th',KiCadProjectSettingsUI.label(key)));table.append(head);
  classes.forEach(item=>{const index=settings.tree.net_settings.classes.indexOf(item);if(query&&!keys.some(key=>`${'/net_settings/classes/'+index+'/'+key} ${KiCadProjectSettingsUI.label(key)} ${displayValue(item[key])}`.toLowerCase().includes(query)))return;const row=node('tr');for(const key of keys){const cell=node('td');if(Object.hasOwn(item,key)){const entry={path:'/net_settings/classes/'+index+'/'+key,label:KiCadProjectSettingsUI.label(key),value:item[key]};const content=button(String(item[key]),()=>inspect(entry));content.className='netclass-value';content.title=entry.path;cell.append(content);}else cell.append(node('span','—'));row.append(cell);}table.append(row);});scroll.append(table);card.append(scroll);holder.append(card);
 }
 function sections(holder,groups,query='',withCategories=false){
  const signature=JSON.stringify([query,selectedSettingsGroups.get(holder)]),old=renderedSettings.get(holder);if(old?.settings===settings&&old.groups===groups&&old.signature===signature)return;
  holder.replaceChildren();const content=node('div');content.className='settings-content';let selected=groups||[],shown=0,total=0;
  if(withCategories){let selectedSettingsGroup=selectedSettingsGroups.get(holder);holder.className='settings-workspace';const categories=node('nav');categories.className='settings-categories';categories.setAttribute('aria-label','Saved setup categories');const available=selected.filter(g=>!query||g.entries.some(e=>`${e.path} ${e.label} ${displayValue(e.value)}`.toLowerCase().includes(query)));if(!available.some(g=>g.id===selectedSettingsGroup))selectedSettingsGroup=(available.find(g=>g.id==='board/design_settings')||available[0])?.id;
   for(const category of available){const choose=button(category.label,()=>{selectedSettingsGroups.set(holder,category.id);renderSettings();});choose.setAttribute('aria-pressed',String(category.id===selectedSettingsGroup));categories.append(choose);}holder.append(categories);selectedSettingsGroups.set(holder,selectedSettingsGroup);selected=available.filter(g=>g.id===selectedSettingsGroup);
  }
  for(const section of selected){const matches=query?section.entries.filter(e=>`${e.path} ${e.label} ${displayValue(e.value)}`.toLowerCase().includes(query)):section.entries;total+=matches.length;if(!matches.length||shown>=2000)continue;
   if(section.id==='net_settings')netClassTable(content,query);
   const card=node('section');card.className='settings-card';card.append(node('h3',section.label));const grouped=new Map();for(const entry of matches.slice(0,2000-shown)){shown++;if(section.id==='net_settings'&&/^\/net_settings\/classes\/\d+\/(name|clearance|track_width|via_diameter|via_drill|microvia_diameter|microvia_drill|diff_pair_width|diff_pair_gap|diff_pair_via_gap)$/.test(entry.path))continue;const key=KiCadProjectSettingsUI.group(entry);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(entry);}
   for(const [title,entries]of [...grouped].sort(([a],[b])=>Number(/rules|constraints/i.test(b))-Number(/rules|constraints/i.test(a)))){const fields=node('fieldset'),legend=node('legend',title);fields.append(legend);for(const entry of entries){const row=node('div');row.className='setting-field';const name=node('label',KiCadProjectSettingsUI.label(entry.label));name.title=entry.path;const fieldControl=control(entry);name.htmlFor=fieldControl.children[0].id;row.append(name,fieldControl);fields.append(row);}card.append(fields);}content.append(card);
  }
  if(!total)content.append(node('p','No matching saved settings.'));else if(total>shown)content.append(node('p',`First ${shown} of ${total} settings shown. Narrow the search to inspect more.`));holder.append(content);renderedSettings.set(holder,{settings,groups,signature:JSON.stringify([query,selectedSettingsGroups.get(holder)])});
 }
 let constraintCache=null;
 function renderSettings(){sections($('settingSections'),settings?.sections,$('settingSearch').value.toLowerCase(),true);const constraints=constraintCache?.settings===settings?constraintCache.groups:(settings?.sections||[]).filter(g=>/rule|constraint|net|erc|drc|design.settings|setup/i.test(g.id+' '+g.label));constraintCache={settings,groups:constraints};const rules=inventory.filter(item=>/\.kicad_dru$/i.test(item.path)),exact=rules.find(item=>item.path===active?.replace(/\.kicad_[^.]+$/i,'.kicad_dru')),rule=exact||(rules.length===1?rules[0]:null);KiCadBoardSetupUI.render($('constraintSections'),settings,{query:$('settingSearch').value.toLowerCase(),inspect,source,openStackup:()=>activate('stackup'),...(rule?{openRules:()=>load(rule.path,'constraints')}:{})});}
 function stackup(){
  const holder=$('stackupContent');holder.className='stackup-content';holder.replaceChildren();if(!settings?.stackup){
   if(settings?.kind==='board-settings'){
    holder.append(node('h2','Board layers'),node('p','Saved board thickness: '+(settings.boardThicknessMm===null?'not specified':settings.boardThicknessMm+' mm')),node('p','This file has no saved physical stackup. The layers below are saved board layers; material and dielectric thickness are unavailable.'));
    const table=node('table'),header=node('tr');for(const title of ['Layer','Type','User name'])header.append(node('th',title));table.append(header);
    for(const layer of settings.layers||[]){const row=node('tr');for(const value of [layer.name,layer.type,layer.userName])row.append(node('td',value??'—'));table.append(row);}holder.append(table);
    if(!settings.layers?.length)holder.append(node('p','No layer records are saved in this board.'));
   }else holder.append(node('p','Choose the associated PCB to inspect its saved layers and physical stackup.'));
   if($('boardSetup').value)holder.append(button('Open board drawing',()=>load($('boardSetup').value)));return;
  }
  holder.append(node('h2','Physical stackup'),node('p',settings.file+' · saved board thickness: '+(settings.boardThicknessMm===null?'not specified':settings.boardThicknessMm+' mm')));
  for(const layer of settings.stackup.layers){const strip=node('div');strip.className='stackup-strip'+(/dielectric|core|prepreg/i.test(layer.type||'')?' dielectric':'');strip.append(node('strong',layer.name),node('span',`${layer.type??'type unspecified'} · ${layer.thicknessMm===null?'thickness unspecified':layer.thicknessMm+' mm'}${layer.thicknessLocked?' · locked':''}`));holder.append(strip);}
  const table=node('table'),header=node('tr');for(const title of ['Layer','Material','Thickness (mm)','εr','Loss tangent','Source path'])header.append(node('th',title));table.append(header);
  for(const layer of settings.stackup.layers){const row=node('tr');for(const value of [layer.name,layer.material,layer.thicknessMm,layer.epsilonR,layer.lossTangent,layer.sourcePath])row.append(node('td',value??'—'));table.append(row);}holder.append(table);
  holder.append(node('p','Saved copper finish: '+(settings.stackup.copperFinish??'unspecified')+' · no impedance or effective-rule calculation is performed.'));
 }
 function associateBoard(path){const select=$('boardSetup');if(/\.kicad_(pro|pcb)$/i.test(path)){const candidate=path.replace(/\.kicad_pro$/i,'.kicad_pcb');select.value=inventory.some(f=>f.path===candidate)?candidate:'';$('loadBoardSetup').disabled=!select.value;}}
 async function load(path,preferredTab=null){
  clearRecovery();
  if(KiCadGerberRenderer.isJobPath(path)){active=path;activate('overview');$('overviewContent').replaceChildren();const fabrication=node('iframe');fabrication.title='Fabrication job: '+path;fabrication.src=chrome.runtime.getURL('gerber-viewer.html')+'?'+new URLSearchParams({repository,ref,file:path,...providerContext});fabrication.style.cssText='width:100%;height:75vh;border:0';$('drawingPreview').replaceChildren(fabrication);$('projectFile').textContent=path;renderTree();status('Viewing fabrication job · '+ref);return;}

  if(/\.pdf$/i.test(path)){active=path;activate('overview');$('overviewContent').replaceChildren();const pdf=node('iframe');pdf.title='PDF document: '+path;pdf.src=chrome.runtime.getURL('pdf-viewer.html')+'?'+new URLSearchParams({repository,ref,file:path,...providerContext});pdf.style.cssText='width:100%;height:75vh;border:0';$('drawingPreview').replaceChildren(pdf);$('projectFile').textContent=path;renderTree();status('Viewing PDF · '+ref);return;}
  document.body.classList.remove('has-drawing','focus-drawing');
  loadController?.abort();loadController=typeof AbortController==='function'?new AbortController():null;const controller=loadController;
  retryLoad=()=>load(path,preferredTab);const ticket=++epoch;loading?.show('Fetching '+path+'…');status('Loading '+path+'…');try{if(!KiCadGitHub.filePath(path))throw Error('Unsupported project file.');const result=await request('project-file',{file:path},controller?.signal);if(disposed||ticket!==epoch)return;
   hierarchy=null;previewFrame=null;active=path;source=result.content;settings=null;renderedSettings.clear();warning('');$('settingSections').replaceChildren();$('constraintSections').replaceChildren();$('stackupContent').replaceChildren();$('projectFile').textContent=path.split('/').at(-1);$('projectFile').title=path;$('projectBreadcrumb').textContent=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'Project root';selectedSettingsGroups.clear();associateBoard(path);$('openDesign').hidden=!drawing(path);$('projectSource').textContent=source.slice(0,1024*1024)+(source.length>1024*1024?'\nSource display truncated at 1 MiB.':'');$('drawingPreview').replaceChildren();$('htmlPreviewHost').replaceChildren();$('analysisPreviewHost').replaceChildren();$('settingValue').textContent='';
   if(gerber(path)){activate('gerber');addGerber(path,source);}
   else if(analysisFile(path)){activate('analysis');if(/\.html?$/i.test(path))warning('Analysis reads HTML tables as inert text. The separate HTML preview remains opt-in.');}
   else if(/\.(kicad_sch|sch|brd|schdoc|dsn|edf|alg|mcm)$/i.test(path)){activate('overview');if(/\.schdoc$/i.test(path))warning('Experimental Altium .SchDoc preview: symbols, wires, net labels, power ports and subsheet entries are converted in-browser.');previewDrawing(path);}
   else if(/\.pcbdoc$/i.test(path)){activate(preferredTab||'overview');warning('Experimental Altium .PcbDoc preview: footprints, pads, tracks, arcs, vias and copper zones are converted in-browser.');if(!preferredTab)previewDrawing(path);}
   else if(/\.opj$/i.test(path)){activate('overview');warning('OrCAD Capture project. Choose the saved DSN schematic or Allegro layout to inspect.');}
   else if(/\.prjpcb$/i.test(path)){activate('overview');warning('Experimental Altium project (.PrjPcb): choose a schematic (.SchDoc) or board (.PcbDoc) to inspect.');}
   else if(/\.pro$/i.test(path)){activate('overview');warning('Legacy project settings remain available in Saved source; this file is not a modern JSON project.');}
   else{loading?.show('Reading saved settings…');const cached=parsedSettings.get(path);if(cached?.ref===ref&&cached.source===source)settings=cached.settings;else{
     const content=source;settings=globalThis.KiCadLoading?await KiCadLoading.run('settings',{content,file:path},()=>KiCadProjectSettings.parse(content,{file:path}),{signal:controller?.signal,onStage:stage=>{if(ticket===epoch)loading.show(stage);}}):KiCadProjectSettings.parse(content,{file:path});
     if(disposed||ticket!==epoch)return;
     const bytes=content.length*2;if(bytes<=96*1024*1024){if(cached){parsedBytes-=cached.bytes;parsedSettings.delete(path);}while(parsedSettings.size&&(parsedBytes+bytes>96*1024*1024||parsedSettings.size>=3)){const [key,item]=parsedSettings.entries().next().value;parsedBytes-=item.bytes;parsedSettings.delete(key);}parsedSettings.set(path,{ref,source:content,settings,bytes});parsedBytes+=bytes;}
    }loading?.show('Displaying saved settings…');await globalThis.KiCadLoading?.paint();if(disposed||ticket!==epoch)return;warning(settings.warnings.filter(message=>!/^PCB geometry,|^This board has no saved physical stackup\./.test(message)).join('\n'));settingsPainted=null;if(/\.kicad_pcb$/i.test(path)){activate(preferredTab||'overview');if(!preferredTab)previewDrawing(path);}else activate(preferredTab||'overview');}
   overview();renderTree();status('Viewing saved source · '+ref);
  }catch(error){if(!disposed&&ticket===epoch){
    active=path;hierarchy=previewFrame=settings=null;source='';settingsPainted=null;
    $('openDesign').hidden=true;$('loadBoardSetup').disabled=true;
    for(const id of ['drawingPreview','overviewContent','analysisPreviewHost','htmlPreviewHost','projectSource','settingSections','constraintSections','stackupContent','settingValue'])$(id).replaceChildren();
    $('projectFile').textContent=path.split('/').at(-1);$('projectFile').title=path;
    $('projectBreadcrumb').textContent=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'Project root';
    warning('');activate('overview');renderTree();
    if(inventoryFailure)retryLoad=()=>discover();
    showRecovery(path,error);
   }}finally{if(ticket===epoch)loading?.hide();}
 }
 function showHome(){homeVisible=true;document.body.classList.add('project-home');$('drawingPreview').hidden=true;activate('overview');overview();}
 function previewDrawing(path){homeVisible=false;document.body.classList.remove('project-home');$('drawingPreview').hidden=false;if(params.get('projectOnly')==='1'){overview();return;}hierarchy=null;previewFrame=null;renderTree();$('drawingPreview').replaceChildren();if(globalThis.KiCadVSCodeContext){$('drawingPreview').append(button('Open '+path.split('/').at(-1)+' drawing',openDrawing));return;}const frame=node('iframe');previewFrame=frame;frame.title='Read-only '+path;frame.src=chrome.runtime.getURL('browser-viewer.html')+'?'+new URLSearchParams({repository:pullRepository||repository,head:ref,file:path,projectShell:'1',...(projectFormat==='mixed'?{projectFormat:'mixed'}:{}),...(namedBranch?{historyBranch:namedBranch}:params.get('defaultBranch')==='1'?{defaultBranch:'1'}:{}),...(/\.kicad_pro$/i.test(rootFile)?{variantProject:rootFile}:{}),...reviewContext,...providerContext});document.body.classList.add('has-drawing','focus-drawing');const controls=node('div');controls.className='preview-actions';const focusControl=button('Focus drawing',()=>{const focused=document.body.classList.toggle('focus-drawing');focusControl.textContent=focused?'Show project controls':'Focus drawing';focusControl.setAttribute('aria-pressed',String(focused));focusControl.title=focused?'Restore project files and setup controls without closing the drawing':'Hide project files and setup controls to maximize the drawing';});focusControl.textContent='Show project controls';focusControl.setAttribute('aria-pressed','true');focusControl.title='Hide project files and setup controls to maximize the drawing';const close=button('×',()=>{hierarchy=null;previewFrame=null;renderTree();$('drawingPreview').replaceChildren();document.body.classList.remove('has-drawing','focus-drawing');});close.className='preview-close';close.title='Close preview';close.setAttribute('aria-label',close.title);controls.append(focusControl,close);$('drawingPreview').append(controls,frame);}
 async function openDrawing(){try{if(!drawing(active))return;if(params.get('projectOnly')==='1'){parent.postMessage({type:'kicad-review:project-drawing',file:active},location.origin);return;}if(globalThis.KiCadVSCodeContext)await request('open-project-file',{file:active});else{activate('overview');previewDrawing(active);}}catch(error){status(error.message);}}
 function ensureCanvas(){if(canvas)return;canvas=KiCadOwnedCanvas.mount($('gerberHost'),{pcb:true,dark:(document.body.dataset.drawingTheme||document.body.dataset.uiTheme)!=='light'});canvas.paperVisible=false;canvas.renderPrimitives=(ctx,camera,view)=>{
   for(const layer of layers.values()){if(!layer.visible)continue;const film=layer.film||(layer.film=document.createElement('canvas'));if(film.width!==view.canvas.width)film.width=view.canvas.width;if(film.height!==view.canvas.height)film.height=view.canvas.height;const paint=film.getContext('2d'),dpr=globalThis.devicePixelRatio||1;paint.setTransform(1,0,0,1,0,0);paint.clearRect(0,0,film.width,film.height);paint.setTransform(dpr,0,0,dpr,0,0);KiCadGerberRenderer.paint(paint,camera,layer.design.primitives,layer.color);ctx.save();ctx.globalAlpha=layer.opacity;ctx.drawImage(film,0,0,film.width,film.height,0,0,camera.width,camera.height);ctx.restore();}drawRuler();
  };
  canvas.canvas.addEventListener('pointermove',event=>{const r=canvas.canvas.getBoundingClientRect(),at=canvas.viewport.camera.screen_to_world({x:event.clientX-r.left,y:event.clientY-r.top});$('gerberCoordinates').textContent=`${at.x.toFixed(3)}, ${(-at.y).toFixed(3)} mm`;if(measure&&start&&!end?.pinned){end=at;drawRuler();}});
  canvas.canvas.addEventListener('click',event=>{if(!measure)return;event.preventDefault();event.stopImmediatePropagation();const r=canvas.canvas.getBoundingClientRect(),at=canvas.viewport.camera.screen_to_world({x:event.clientX-r.left,y:event.clientY-r.top});if(!start||start&&end?.pinned){start=at;end=null;}else end={...at,pinned:true};drawRuler();},true);
  canvas.addEventListener('kicad:select',()=>{$('gerberProperties').textContent=canvas.selected?JSON.stringify(canvas.selected,null,2):'No saved operation selected.';});
 }
 function drawRuler(){const svg=$('gerberRuler');svg.replaceChildren();if(!start||!end||!canvas)return;const camera=canvas.viewport.camera,a=camera.world_to_screen(start),b=camera.world_to_screen(end);
  if(![a?.x,a?.y,b?.x,b?.y].every(Number.isFinite))return;
  const line=document.createElementNS('http://www.w3.org/2000/svg','line');for(const [key,value]of Object.entries({x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#79d7c0','stroke-width':2}))line.setAttribute(key,value);svg.append(line);$('gerberMeasurement').textContent=`${end.pinned?'Pinned':'Live'} · ${Math.hypot(end.x-start.x,end.y-start.y).toFixed(3)} mm · ΔX ${(end.x-start.x).toFixed(3)} · ΔY ${(start.y-end.y).toFixed(3)} mm`;}
 function syncGerbers(){ensureCanvas();const primitives=[...layers.values()].filter(l=>l.visible).flatMap(l=>l.design.primitives);canvas.design={kind:'gerber',primitives,layers:[...layers.keys()],warnings:[]};canvas.primitives=primitives;canvas.visibleLayers=new Set([...layers.values()].filter(l=>l.visible).map(l=>l.path));canvas.selected=null;$('gerberProperties').textContent='';canvas.draw();$('gerberLayers').replaceChildren();
  for(const layer of layers.values()){const row=node('div');row.className='gerber-layer';const label=node('label'),visible=node('input');visible.type='checkbox';visible.checked=layer.visible;visible.onchange=()=>{layer.visible=visible.checked;syncGerbers();};label.append(visible,node('span',layer.path));const color=node('input');color.type='color';color.value=layer.color;color.setAttribute('aria-label','Color for '+layer.path);color.oninput=()=>{layer.color=color.value;canvas.draw();};const opacity=node('input');opacity.type='range';opacity.min='0';opacity.max='1';opacity.step='.05';opacity.value=String(layer.opacity);opacity.setAttribute('aria-label','Opacity for '+layer.path);opacity.oninput=()=>{layer.opacity=Number(opacity.value);canvas.draw();};row.append(label,color,opacity,button('Focus',()=>{for(const l of layers.values())l.visible=l===layer;syncGerbers();canvas.zoom_to_board();canvas.draw();}),button('All',()=>{for(const l of layers.values())l.visible=true;syncGerbers();}),node('small',`${layer.design.primitives.length} saved operations`));$('gerberLayers').append(row);}
  warning([...layers.values()].flatMap(l=>l.design.warnings.map(w=>l.path+': '+w)).join('\n'));
 }
 function addGerber(path,text){if(layers.has(path)){if(layers.get(path).sourceText!==text)throw Error('This Gerber changed since it was loaded. Clear layers before loading the new source.');syncGerbers();return;}const bytes=new TextEncoder().encode(text).byteLength;if(layers.size>=16||totalGerberBytes+bytes>24*1024*1024)throw Error('Gerber review is limited to 16 layers / 24 MiB; clear layers first.');const design=KiCadGerberRenderer.build(text,path);if(design.primitives.length+[...layers.values()].reduce((sum,l)=>sum+l.design.primitives.length,0)>200000)throw Error('Gerber review reached its 200,000-operation limit; clear layers first.');for(const primitive of design.primitives)if(primitive.polarity==='clear'||primitive.contours?.length>1)primitive.pick=false;layers.set(path,{path,design,sourceText:text,color:colors[layers.size%colors.length],visible:true,opacity:1});totalGerberBytes+=bytes;syncGerbers();canvas.resize();canvas.zoom_to_board();canvas.draw();}
 // Automatic entry is limited to an unambiguous companion of the requested project.
 function initialDrawing(){
  if(params.get('projectOnly')==='1'||globalThis.KiCadVSCodeContext||!/\.(kicad_pro|pro|prjpcb|opj)$/i.test(rootFile||''))return null;
  const requested=params.get('drawing');
  if(drawing(requested)&&inventory.some(file=>file.path===requested))return requested;
  const stem=rootFile.replace(/\.(kicad_pro|pro|prjpcb|opj)$/i,''),name=stem.split('/').at(-1).toLowerCase(),directory=rootFile.slice(0,rootFile.lastIndexOf('/')+1),projects=inventory.filter(f=>/\.(kicad_pro|pro|prjpcb|opj)$/i.test(f.path));
  for(const pattern of [/\.(kicad_sch|sch|schdoc|dsn|edf)$/i,/\.(kicad_pcb|brd|pcbdoc|alg|mcm)$/i]){
   const candidates=inventory.filter(f=>pattern.test(f.path)),same=candidates.filter(f=>f.path.replace(pattern,'').toLowerCase()===stem.toLowerCase());
   if(same.length===1)return same[0].path;if(same.length>1)return null;
   const named=candidates.filter(f=>f.path.split('/').at(-1).replace(pattern,'').toLowerCase()===name);
   if(named.length===1)return named[0].path;
   const local=candidates.filter(f=>f.path.slice(0,f.path.lastIndexOf('/')+1)===directory);
   if(local.length===1)return local[0].path;if(local.length>1||named.length>1)return null;
   if(projects.length<=1&&candidates.length===1)return candidates[0].path;
  }
  return null;
 }
 async function discover(){clearRecovery();loadController?.abort();loadController=typeof AbortController==='function'?new AbortController():null;const controller=loadController;retryLoad=()=>discover();const ticket=++epoch;hierarchy=null;previewFrame=null;syncProjectFormat();loading?.show('Discovering saved project files…');status('Discovering saved project files…');try{const result=await request('project-inventory',{file:rootFile,ref:initialRef},controller?.signal);if(disposed||ticket!==epoch)return;inventoryFailure=null;inventory=result.files;syncProjectFormat();ref=result.snapshotRef||ref;$('projectRevision').textContent=ref;$('inventoryNote').textContent=comparisonWarning+result.warnings.join(' ');renderTree();const select=$('boardSetup');select.replaceChildren();const placeholder=node('option','Choose PCB file…');placeholder.value='';select.append(placeholder);select.value='';for(const file of inventory.filter(f=>/\.kicad_pcb$/i.test(f.path))){const option=node('option',file.path.split('/').at(-1));option.value=file.path;option.title=file.path;select.append(option);}$('loadBoardSetup').disabled=true;await load(active===rootFile?(initialDrawing()||active):active);if(params.get('projectOnly')==='1')parent.postMessage({type:'kicad-review:project-ready',...(projectFormat==='mixed'?{format:projectFormat}:{})},location.origin);}catch(error){if(disposed||ticket!==epoch)return;inventoryFailure=error;inventory=[{path:rootFile}];syncProjectFormat();ref=initialRef;$('projectRevision').textContent=ref||'';$('inventoryNote').replaceChildren(node('span','File list unavailable. Showing the requested file only.'+(/^[a-f0-9]{40}$/i.test(ref||'')?'':' Branch revision unverified.')),button('Retry file list',()=>discover()));renderTree();$('boardSetup').replaceChildren();$('loadBoardSetup').disabled=true;await load(rootFile);}}
 const advancedMenu=node('details');advancedMenu.className='project-details-menu';advancedMenu.append(node('summary','Project settings & details'));const tabs=document.querySelector('.project-tabs');if(tabs){tabs.parentElement.insertBefore(advancedMenu,tabs);advancedMenu.append(tabs);}const home=button('Home',showHome);home.setAttribute('data-icon','folder');document.querySelector('.project-header')?.append(home);
 for(const id of ['overview','settings','constraints','stackup','gerber','analysis','html','source'])$(id+'Tab').onclick=()=>activate(id);
 $('boardSetupBack').onclick=()=>activate(setupReturnTab);$('boardSetupSearch').oninput=()=>{$('settingSearch').value=$('boardSetupSearch').value;renderSettings();};
 $('previewHTML').onclick=async()=>{if(!/\.html?$/i.test(active)){status('Select an HTML file in the project tree first.');return;}try{if(globalThis.KiCadVSCodeContext){await request('preview-project-html',{file:active});status('Opened static isolated HTML preview. Scripts are disabled in VS Code.');return;}const frame=node('iframe');frame.title='Isolated HTML preview: '+active;frame.setAttribute('sandbox','allow-scripts');frame.src=chrome.runtime.getURL('html-sandbox.html');const content=source;frame.onload=()=>frame.contentWindow.postMessage({type:'kicad-html-preview',content},'*');$('htmlPreviewHost').replaceChildren(frame);}catch(error){status(error.message);}};
 $('projectSearch').oninput=()=>{const query=$('projectSearch').value;$('fileSearch').value=query;$('settingSearch').value=query;renderTree();renderSettings();if(settings&&query.trim()&&!['settings','constraints'].includes(tab))activate('settings');};
 $('stopHTML').onclick=()=>{$('htmlPreviewHost').replaceChildren();status('HTML preview stopped.');};
 $('collapseProjectTree').onclick=()=>{for(const sheet of hierarchy?.sheets||[])collapsedSheets.add(sheet.path);for(const file of inventory){const parts=file.path.split('/');parts.pop();for(let i=1;i<=parts.length;i++)folderState.set(parts.slice(0,i).join('/')+'/',false);}$('fileSearch').value='';renderTree();};$('expandProjectTree').onclick=()=>{collapsedSheets.clear();for(const file of inventory){const parts=file.path.split('/');parts.pop();for(let i=1;i<=parts.length;i++)folderState.set(parts.slice(0,i).join('/')+'/',true);}renderTree();};$('fileSearch').oninput=renderTree;$('settingSearch').oninput=renderSettings;$('refreshProject').onclick=discover;$('boardSetup').onchange=()=>{$('loadBoardSetup').disabled=!$('boardSetup').value;};$('loadBoardSetup').onclick=()=>{if($('boardSetup').value)return load($('boardSetup').value,'stackup');};$('openDesign').onclick=openDrawing;
 function applyTheme(uiTheme,drawingTheme,uiScale){if(uiScale!==undefined&&['0.9','1','1.1','1.25'].includes(String(uiScale))){document.documentElement?.style?.setProperty?.('--ui-scale',String(uiScale));document.body?.style?.setProperty?.('--ui-scale',String(uiScale));}if(!['light','dark'].includes(uiTheme)||!['light','dark'].includes(drawingTheme))return;document.body.dataset.uiTheme=uiTheme;document.body.dataset.drawingTheme=drawingTheme;document.documentElement.style.colorScheme=uiTheme;$('projectTheme').setAttribute('aria-pressed',String(drawingTheme==='dark'));if(canvas){canvas.dark=drawingTheme==='dark';canvas.draw();}}
 if(params.get('projectOnly')!=='1'&&!globalThis.KiCadLocalRuntime&&!globalThis.KiCadVSCodeContext&&!globalThis.KiCadAndroidRuntime){
  globalThis.KiCadProjectLaunch?.mountBranchPicker($('workspaceBranchHost'),{
   current:namedBranch,defaultBranch:params.get('defaultBranch')==='1',ref:initialRef,
   load:()=>request('revision-branches',{file:rootFile}),
   resolve:name=>request('revision-resolve',{ref:name,file:rootFile}),
   navigate:(name,sha)=>{
    const query=new URLSearchParams({repository,ref:sha,head:sha,file:rootFile,historyBranch:name,...providerContext});
    if(drawing(active))query.set('drawing',active);
    location.assign(chrome.runtime.getURL('project-viewer.html')+'?'+query);
   },
  });
 }
 $('projectTheme').onclick=()=>{const next=document.body.dataset.uiTheme==='light'?'dark':'light';applyTheme(next,next);if(params.get('projectOnly')==='1')parent.postMessage({type:'kicad-review:theme',repository,ref:initialRef,file:rootFile,uiTheme:next,drawingTheme:next},location.origin);};
 try{const ws=JSON.parse(globalThis.localStorage?.getItem('kicad:workspace-theme:v1')||'null');if(ws?.uiScale&&['0.9','1','1.1','1.25'].includes(String(ws.uiScale))){document.documentElement?.style?.setProperty?.('--ui-scale',String(ws.uiScale));document.body?.style?.setProperty?.('--ui-scale',String(ws.uiScale));}}catch{}
 const treeToggle=$('projectTreeToggle');treeToggle.onclick=()=>{const hidden=document.body.classList.toggle('tree-collapsed');treeToggle.textContent=hidden?'Show project files':'Hide project files';treeToggle.setAttribute('aria-expanded',String(!hidden));};treeToggle.setAttribute('aria-expanded','true');
 $('gerberFit').onclick=()=>{ensureCanvas();canvas.resize();canvas.zoom_to_board();canvas.draw();};$('gerberGrid').onclick=()=>{ensureCanvas();canvas.grid=!canvas.grid;canvas.draw();};$('gerberMeasure').onclick=()=>{measure=!measure;start=end=null;$('gerberMeasure').setAttribute('aria-pressed',String(measure));$('gerberMeasurement').textContent=measure?'Click two points to measure.':'';drawRuler();};$('gerberClear').onclick=()=>{layers.clear();totalGerberBytes=0;start=end=null;if(canvas)syncGerbers();};
 addEventListener('keydown',event=>{if(event.composedPath().some(n=>n?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(n?.tagName||''))||event.ctrlKey||event.metaKey||event.altKey)return;if(tab==='gerber'&&event.key.toLowerCase()==='f'){event.preventDefault();$('gerberFit').click();}if(tab==='gerber'&&event.key.toLowerCase()==='e'&&canvas?.selected){event.preventDefault();$('gerberProperties').textContent=JSON.stringify(canvas.selected,null,2);}if(event.key==='Escape'&&measure)$('gerberMeasure').click();});
 addEventListener('message',event=>{if(!disposed&&params.get('projectOnly')==='1'&&event.source===parent&&event.origin===location.origin&&event.data?.type==='kicad-review:command'&&event.data.command==='set-theme'){applyTheme(event.data.uiTheme??event.data.theme,event.data.drawingTheme??event.data.theme,event.data.uiScale);return;}if(!disposed&&event.origin===location.origin&&previewFrame?.contentWindow&&event.source===previewFrame.contentWindow&&event.data?.type==='kicad-review:show-project-settings'){showHome();return;}if(disposed||(params.get('projectOnly')==='1'?event.source!==parent:!previewFrame?.contentWindow||event.source!==previewFrame.contentWindow)||event.origin!==location.origin||event.data?.type!=='kicad-review:hierarchy'||event.data.repository!==repository||(event.data.ref!==ref&&(params.get('projectOnly')!=='1'||event.data.ref!==initialRef)))return;const value=event.data.hierarchy,paths=new Set(inventory.filter(f=>schematicPath(f.path)).map(f=>f.path)),label=v=>typeof v==='string'&&v.length<=500&&!/[\x00-\x1f\x7f]/.test(v);if(!value||!Array.isArray(value.sheets)||!value.sheets.length||value.sheets.length>128||!Array.isArray(value.links)||value.links.length>512||!Array.isArray(value.highlighted)||value.highlighted.length>128||!paths.has(value.active))return;if(value.sheets.some(s=>!s||!paths.has(s.path)||!label(s.label))||new Set(value.sheets.map(s=>s.path)).size!==value.sheets.length)return;const loaded=new Set(value.sheets.map(s=>s.path));if(!loaded.has(value.active)||value.links.some(l=>!l||!loaded.has(l.path)||!label(l.label)||!label(l.properties?.Sheetfile)||!KiCadReviewWorkspace.sheetTarget(l,loaded))||value.highlighted.some(p=>!loaded.has(p)))return;hierarchy=value;renderTree();});
 if(globalThis.KiCadEngineeringLauncher&&!globalThis.KiCadVSCodeContext){const tools=button('Engineering tools',()=>{try{KiCadEngineeringLauncher.openMenu({repository,ref,file:active,...providerContext});}catch(error){status(error.message);}});tools.id='projectEngineeringTools';document.querySelector('.project-header')?.append(tools);const analyzer=button('Open Gerber analyzer',()=>{try{KiCadEngineeringLauncher.open('gerber-viewer.html',{repository,ref,...providerContext,...(gerber(active)?{file:active}:{})});}catch(error){status(error.message);}});analyzer.id='openGerberAnalyzer';document.querySelector('.gerber-tools')?.append(analyzer);}
 if(globalThis.KiCadRepositoryExplorer){const explorer=button('Repository',()=>KiCadRepositoryExplorer.open({repository,ref,file:active||rootFile,provider,host:providerContext.host,local:Boolean(!globalThis.KiCadAndroidOnline&&(globalThis.KiCadVSCodeContext||globalThis.KiCadLocalRuntime)),canOpenHistorical:Boolean(globalThis.KiCadVSCodeContext?.canOpenHistorical),request,onOpenFile:async(path,sha)=>{if(globalThis.KiCadVSCodeContext?.canOpenHistorical&&sha){await request('repository-open-file',{file:rootFile,path,sha});return;}await request('open-project-file',{file:path});}}));explorer.id='projectRepositoryExplorer';explorer.setAttribute('data-icon','folder');explorer.title='Repository files, branches and commit history';document.querySelector('.project-header')?.append(explorer);}
 addEventListener('pagehide',()=>{disposed=true;epoch++;loadController?.abort();loading?.dispose();parsedSettings.clear();renderedSettings.clear();canvas?.dispose();});KiCadUIIcons?.decorate();
 if(!KiCadGitHub.filePath(rootFile))status('Invalid or unsupported project file.');else discover();
})();
