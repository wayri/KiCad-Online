/* Discovery is restricted to this owned page; project files open without host chrome. */
(()=>{
 'use strict';
 const query=new URLSearchParams(location.search),status=document.getElementById('launchStatus'),title=document.getElementById('launchTitle'),details=document.getElementById('launchDetails'),projects=document.getElementById('launchProjects'),retry=document.getElementById('launchRetry');
 const repositoryProjects=query.get('projects')==='1',folderOnly=query.get('folder')==='1',current=query.get('current'),other=document.getElementById('launchOther');
 const browse=document.getElementById('launchBrowse'),filter=document.getElementById('launchFilter'),drawings=document.getElementById('launchDrawings'),
  folderRoot=document.getElementById('launchFolderRoot'),folderUp=document.getElementById('launchFolderUp'),folders=document.getElementById('launchFolders'),
  folderLinks=document.getElementById('launchFolderLinks'),moreFolders=document.getElementById('launchMoreFolders'),
  pages=document.getElementById('launchResultsPages'),previous=document.getElementById('launchPrevious'),next=document.getElementById('launchNext'),pageStatus=document.getElementById('launchPage');
 const pageSize=36;
 const getURL=path=>chrome.runtime.getURL(path);
 let busy=false,attempts=0;
 const loading=globalThis.KiCadLoading?.indicator(document.body,{fullscreen:true});
 const contextLine=document.getElementById('launchContext');
 function appearance(){
  const html=document.documentElement;
  if(!html)return;
  let saved,home;
  try{home=localStorage.getItem('kiview:dashboard-theme:v1');saved=JSON.parse(localStorage.getItem('kicad:workspace-theme:v1')||'null');}catch{}
  const theme=[query.get('uiTheme'),saved?.uiTheme,home].find(value=>['light','dark'].includes(value))||'dark';
  html.dataset.uiTheme=document.body.dataset.uiTheme=theme;
  html.style.setProperty('--ui-scale',['0.9','1','1.1','1.25'].includes(String(saved?.uiScale))?String(saved.uiScale):'1');
 }
 appearance();
 addEventListener('storage',appearance);
 function localAlternative(context,error){
  const denied=KiCadProjectLaunch.accessDenied(error);
  contextLine.hidden=!context?.repository;
  const review=context?.reviewNumber||context?.pullNumber;
  contextLine.textContent=(context?.repository||'')+(review?' · '+(context.provider==='gitlab'?'!':'#')+review:'');
  details.replaceChildren();
  const actions=document.createElement('div');actions.className='launch-actions';
  const info=document.createElement('details'),summary=document.createElement('summary'),reason=document.createElement('p');
  summary.textContent='Connection details';reason.textContent=error;
  info.append(summary);info.append(reason);
  details.append(actions);details.append(info);
  actions.append(retry);
  if(globalThis.KiCadUIIcons){
   retry.replaceChildren(KiCadUIIcons.icon('refresh'),document.createTextNode('Try again'));
  }
  if((denied||/website session|repository tab|signed-in tab|website read failed/i.test(error))&&context?.kind==='repository'&&typeof chrome?.runtime?.sendMessage==='function'){
   const connect=document.createElement('button');connect.type='button';connect.className='launch-connect-session';
   connect.textContent='Reconnect repository';
   connect.onclick=async()=>{
    connect.disabled=true;
    try{
     const origin=new URL(context.host||'https://github.com').origin;
     if(typeof chrome?.permissions?.request==='function')await chrome.permissions.request({origins:[origin+'/*']}).catch(()=>{});
     const res=await chrome.runtime.sendMessage({type:'connect-repository-session',provider:context.provider||'github',host:origin,repository:context.repository,openTab:true});
     if(!res?.ok)throw Error(res?.error||'Could not connect repository session.');
     await load();
    }catch(err){reason.textContent=err?.message||String(err);status.textContent='Couldn’t reconnect. Check the repository tab and try again.';connect.disabled=false;}
   };
   const signIn=document.createElement('button');signIn.type='button';signIn.className='launch-connect-session';
   signIn.textContent='Sign in via Settings';signIn.onclick=()=>chrome.runtime.openOptionsPage();
   actions.append(connect);if(denied)info.append(signIn);
  }
  const help=document.createElement('span');help.className='launch-access-help';help.textContent='Viewing does not require GitHub/GitLab app authorization. If your organization permits downloads but blocks extension page access, download ZIP from the repository website, extract it, then open that folder here. Files are rendered on this device.';
  const local=document.createElement('a');local.href=chrome.runtime.getURL('local-viewer.html');local.textContent='Open local folder';local.className='launch-local-alternative';info.append(help);actions.append(local);
 }
 function fabricationCard(info,count){
  const link=document.createElement('a');link.className='project-choice fabrication-choice';
  link.href=KiCadProjectLaunch.fabricationURL(info,p=>chrome.runtime.getURL(p));
  const badge=document.createElement('span');badge.className='project-type-badge fabrication-badge';badge.textContent='Fabrication';
  const name=document.createElement('h2');name.textContent='Gerbers';
  const description=document.createElement('p');description.textContent=count+' fabrication file'+(count===1?'':'s')+' · Gerber layers, drills and jobs';
  link.append(badge);link.append(name);link.append(description);
  return link;
 }
 function projectCard(info,file){
  const link=document.createElement('a');link.className='project-choice';
  const selected=repositoryProjects&&current&&(file===current||file.replace(/\.[^.]+$/,'')===current.replace(/\.[^.]+$/,''));
  if(selected){link.className+=' current-project';link.setAttribute('aria-current','true');}
  link.href=KiCadProjectLaunch.viewerURL(info,file,getURL);
  const altium=/\.(?:prjpcb|schdoc|pcbdoc)$/i.test(file);
  const orcad=/\.(?:opj|dsn|edf|alg|mcm)$/i.test(file);
  const badge=document.createElement('span');badge.className='project-type-badge'+(altium||orcad?' experimental-badge':'');
  badge.textContent=selected?'Current project':altium?'Experimental · Altium':orcad?'Experimental · OrCAD / Allegro':/\.kicad_pro$/i.test(file)?'KiCad project':/\.pro$/i.test(file)?'Legacy project':'Drawing';
  const name=document.createElement('h2');name.textContent=file.split('/').at(-1).replace(/\.(?:kicad_pro|pro|prjpcb|opj)$/i,'');
  const folder=document.createElement('p');folder.className='project-folder';folder.textContent=file.includes('/')?file.slice(0,file.lastIndexOf('/')):'Repository root';
  link.append(badge);link.append(name);link.append(folder);
  return link;
 }
 function populate(info,files,standalone,directories,gerbers,partial){
  let page=0,folderLimit=pageSize,showDrawings=false;
  filter.value='';drawings.hidden=!standalone.length;drawings.textContent=standalone.length?`Standalone drawings (${standalone.length})`:'Standalone drawings';drawings.setAttribute('aria-pressed','false');
  folders.open=folderOnly;
  browse.hidden=files.length<=1&&!standalone.length&&!directories.length&&!folderOnly&&!partial&&!repositoryProjects;
  folderRoot.hidden=folderOnly||!directories.length;folderRoot.href=KiCadProjectLaunch.folderURL(info,info.directory||'',getURL);
  folderUp.hidden=!folderOnly||!info.directory;
  if(!folderUp.hidden)folderUp.href=KiCadProjectLaunch.folderURL(info,info.directory.split('/').slice(0,-1).join('/'),getURL);
  function render(){
   const term=filter.value.trim().toLowerCase(),words=term.split(/\s+/).filter(Boolean),match=path=>{const normalized=path.toLowerCase();return words.every(word=>normalized.includes(word));};
   const matching=(showDrawings?standalone:term?[...files,...standalone]:files.length?files:standalone).filter(match);
   const matchedFolders=directories.filter(match),linkedFolders=term&&partial&&!matchedFolders.length?directories:matchedFolders;
   const pageCount=Math.ceil(matching.length/pageSize);
   projects.replaceChildren();
   if(!term&&!page&&!showDrawings&&gerbers)projects.append(gerbers);
   for(const file of matching.slice(page*pageSize,(page+1)*pageSize))projects.append(projectCard(info,file));
   if(term&&!matching.length&&!matchedFolders.length){const empty=document.createElement('p');empty.textContent=partial?'No matches in the scanned folders. Browse a folder to search its contents.':'No matching projects or drawings.';projects.append(empty);}
   pages.hidden=pageCount<=1;previous.disabled=page===0;next.disabled=page+1>=pageCount;
   pageStatus.textContent=pageCount?'Page '+(page+1)+' of '+pageCount:'';
   folders.hidden=!linkedFolders.length;if(term)folders.open=true;
   folderLinks.replaceChildren();moreFolders.hidden=linkedFolders.length<=folderLimit;
   for(const directory of linkedFolders.slice(0,folderLimit)){
    const link=document.createElement('a');link.href=KiCadProjectLaunch.folderURL(info,directory,getURL);
    link.textContent=directory;folderLinks.append(link);
   }
  }
  filter.oninput=()=>{page=0;folderLimit=pageSize;render();};
  drawings.onclick=()=>{showDrawings=!showDrawings;drawings.setAttribute('aria-pressed',String(showDrawings));page=0;render();};
  previous.onclick=()=>{if(page>0){page--;render();}};
  next.onclick=()=>{if(!next.disabled){page++;render();}};
  moreFolders.onclick=()=>{folderLimit+=pageSize;render();};
  render();
 }
 async function load(){
  if(busy)return;busy=true;retry.hidden=true;contextLine.hidden=true;
  if(details.contains?.(retry))document.querySelector('main').append(retry);
  details.replaceChildren();browse.hidden=pages.hidden=folders.hidden=true;projects.replaceChildren();other.replaceChildren();other.hidden=true;details.textContent='';status.className='';
  try{
   const source=query.get('source');
   if(!source){title.textContent='No KiCad project detected';status.textContent=query.get('error')||'Open a GitHub or approved GitLab repository, then click the extension icon. You can also open local files or recent projects above.';return;}
   loading?.show('Finding KiCad projects and Gerbers…');
   const context=KiCadProjectLaunch.context(source,{ref:query.get('ref'),allowUnresolved:true});
   if(context?.kind!=='repository')throw Error('Open a repository page, then click the extension icon again.');
   status.textContent='Checking '+context.repository+'…';details.textContent=context.source+' · '+(context.ref||'Resolving saved branch metadata');
   const message={type:'repository-detect',source:context.source,repository:context.repository,ref:context.ref,refresh:attempts++>0,...(!repositoryProjects&&current?{current}:{}),...(folderOnly?{folderOnly:true}:{}),...(context.provider?{provider:context.provider,host:context.host}:{})};
   const reply=await (globalThis.KiCadChunkedReplies?KiCadChunkedReplies.send(chrome.runtime,message):chrome.runtime.sendMessage(message));
   if(!reply?.ok)throw Error(reply?.accessIssue?[reply.accessIssue.title,reply.accessIssue.message,reply.accessIssue.action].join(' '):reply?.error||'Repository discovery failed. Reload the extension and try again.');
   const result=reply.result;
   if(!/^[a-f0-9]{40}$/i.test(result?.sha||'')||!Array.isArray(result.projects)||result.projects.length>24000||result.folders!==undefined&&(!Array.isArray(result.folders)||result.folders.length>24000))throw Error('Invalid repository discovery response.');
   if(result.headRepository!==undefined&&!(context.provider==='gitlab'?/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/:/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).test(result.headRepository)||result.headRepository?.split('/').some(part=>part==='.'||part==='..')||result.base!==undefined&&!/^[a-f0-9]{40}$/i.test(result.base))throw Error('Invalid pull request discovery response.');
   if(context.revisionKind==='commit'&&!result.sha.toLowerCase().startsWith(context.ref.toLowerCase()))throw Error('The discovered commit does not match the requested commit.');
   if(repositoryProjects&&/^[a-f0-9]{40}$/i.test(context.ref||'')&&result.sha.toLowerCase()!==context.ref.toLowerCase())throw Error('The repository listing does not match the open project revision.');
   if(context.revisionKind==='pull'&&(result.pullNumber!==context.pullNumber||result.pullRepository!==context.repository))throw Error('The discovered pull request does not match the requested pull request.');
   if(result.reviewNumber!==undefined&&result.reviewNumber!==(context.reviewNumber||context.pullNumber))throw Error('The discovered review does not match this page.');
   if(context.revisionKind==='merge'&&result.reviewNumber!==context.reviewNumber)throw Error('The discovered merge request does not match the requested merge request.');
   const info={...context,...(result.reviewNumber?{reviewNumber:result.reviewNumber}:{}),defaultBranch:context.ref==='HEAD',ref:result.ref||context.ref,branch:context.revisionKind?null:KiCadProjectLaunch.branchName(query.get('historyBranch'))||KiCadProjectLaunch.branchName(result.ref||context.ref),sha:result.sha,directory:result.directory||'',...(result.headRepository?{headRepository:result.headRepository}:{}),...(result.base?{base:result.base}:{}),...(result.pullNumber?{pullNumber:result.pullNumber,pullRepository:result.pullRepository}:{})};
   const warnings=Array.isArray(result.warnings)?result.warnings.slice(0,8).map(value=>String(value).slice(0,400)).join(' '):'';
   details.textContent=context.repository;
   // Successful fallback details belong in DevTools, outside Chrome's extension Errors list.
   if(warnings)console.debug('KiCad Online project discovery:',warnings);
   for(const file of result.projects)KiCadProjectLaunch.viewerURL(info,file,p=>chrome.runtime.getURL(p));
   if(result.reviewNumber){
    if(result.projects.length)location.replace(KiCadProjectLaunch.viewerURL(info,result.projects[0],getURL));
    else{title.textContent='No changed drawings to open';status.textContent='This review has no supported changed drawing at the head revision.';}
    return;
   }
   const files=result.projects.filter(file=>/\.(?:kicad_pro|pro|prjpcb|opj)$/i.test(file));
   const standalone=result.projects.filter(file=>!/\.(?:kicad_pro|pro|prjpcb|opj)$/i.test(file)),directories=result.folders||[];
   for(const directory of directories)KiCadProjectLaunch.folderURL(info,directory,getURL);
   const count=result.fabricationCount??0;
   if(!Number.isInteger(count)||count<0||count>1000)throw Error('Invalid fabrication discovery response.');
   const gerbers=count?fabricationCard({...info,directory:result.directory||''},count):null;
   if(!repositoryProjects&&current&&result.requestedFile===current){
    location.replace(KiCadProjectLaunch.viewerURL(info,current,getURL));return;
   }
   if(!repositoryProjects&&!current&&files.length===1&&!gerbers&&!result.truncated){location.replace(KiCadProjectLaunch.viewerURL(info,files[0],p=>chrome.runtime.getURL(p)));return;}
   title.textContent=repositoryProjects?'Repository projects':gerbers?'Open repository files':files.length?'Choose a KiCad project':result.truncated?'Project discovery incomplete':standalone.length?'Choose a KiCad drawing':'No KiCad project detected';
   status.textContent=gerbers&&(!repositoryProjects||!files.length)?(files.length?'Choose a KiCad project or view fabrication files.':'Fabrication files are ready to open.') :files.length?files.length+' KiCad project'+(files.length===1?'':'s')+' found.':standalone.length?standalone.length+' standalone drawing'+(standalone.length===1?'':'s')+' found.':result.truncated?'No KiCad project detected in the partial listing. Additional folders may contain projects.':'No KiCad project detected in this repository revision.';
   if(gerbers){
    if(repositoryProjects&&files.length){
     const link=document.createElement('a');link.href=gerbers.href;link.textContent='View Gerbers and drill files';other.append(link);other.hidden=false;
    }
   }
   if(current&&!repositoryProjects&&!result.requestedFile)status.textContent='The previously requested file was not found on the '+(context.ref==='HEAD'?'default branch':'selected revision')+'. '+status.textContent;
   if(result.truncated){retry.hidden=false;details.textContent+=' · Partial listing; additional projects may exist.';}
   if(info.directory)details.textContent+=' / '+info.directory;
   populate(info,files,standalone,directories,repositoryProjects&&files.length?null:gerbers,Boolean(result.truncated));
  }catch(error){let parsed=null;try{parsed=KiCadProjectLaunch.context(query.get('source')||'',{ref:query.get('ref'),allowUnresolved:true});}catch{}const denied=KiCadProjectLaunch.accessDenied(error.message);
   title.textContent=denied?'Check repository access':'Couldn’t open project';
   status.className='error';
   status.textContent=denied?'Keep the project open in a signed-in browser tab, then try again.':
    /timed? out|network layer/i.test(error.message)?'The repository didn’t respond. Check your connection and try again.':error.message;
   localAlternative(parsed,error.message);retry.hidden=false;
  }
  finally{busy=false;loading?.hide();}
 }
 addEventListener('pagehide',()=>loading?.dispose());
 retry.addEventListener('click',load);load();
})();
