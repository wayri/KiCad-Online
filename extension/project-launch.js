/* Toolbar launch context and standalone viewer URLs; no provider I/O here. */
((root)=>{
 'use strict';
 function fabrication(path){const api=root.KiCadGerberRenderer||(typeof require==='function'?require('./gerber-renderer.js'):null);return Boolean(api?.isFabricationPath(path));}
 function mergeRoute(value){
  let url;try{url=new URL(value);}catch{return null;}
  if(url.protocol!=='https:'||url.origin==='https://github.com'||url.username||url.password)return null;
  const match=url.pathname.match(/^\/([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+)\/-\/merge_requests\/([1-9][0-9]{0,8})(?:\/(?:diffs|commits|pipelines))?\/?$/);
  if(!match)return null;
  if(['diff_id','start_sha','end_sha','diff_head'].some(key=>url.searchParams.has(key)))throw Error('Open the latest merge request overview to compare its current revisions.');
  return {kind:'repository',repository:match[1],provider:'gitlab',host:url.origin,revisionKind:'merge',reviewNumber:Number(match[2]),ref:null,source:url.origin+url.pathname};
 }
 function context(value,hint){
  const parse=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null);
  let url;try{url=new URL(value);}catch{return null;}
  if(url.protocol!=='https:'||url.username||url.password)return null;
  const merge=mergeRoute(url.href);if(merge)return merge;
  const revision=parse.revisionRoute(url.href);
  if(revision){
   const source=url.origin+url.pathname.replace(/\/$/,'');
   return{kind:'repository',source,repository:revision.repository,ref:revision.kind==='commit'?revision.ref:null,revisionKind:revision.kind,...(revision.kind==='pull'?{pullNumber:revision.number}:revision.number?{revisionPullNumber:revision.number}:{})};
  }
  if(url.origin==='https://github.com'&&/^\/[^/]+\/[^/]+\/(?:commit|pull)(?:\/|$)/.test(url.pathname))throw Error('This commit or pull request URL cannot be resolved safely. Open its commit or pull request overview, then click the extension again.');
  const options={gitlabHosts:[url.origin]},repo=parse.repositoryRoute(url.href,options),blob=parse.route(url.href,options);
  if(blob?.kind==='blob'){
   // Reader adapters may supply authoritative ref/SHA independently of the
   // pathname. Preserve a slash-containing ref instead of interpreting its
   // second segment as a folder or falling back to the repository landing page.
   let embedded=hint;
   if(typeof hint?.ref==='string'&&blob.tail.join('/').startsWith(hint.ref+'/')){
    const file=blob.tail.join('/').slice(hint.ref.length+1),head=blob.provider==='gitlab'?hint.ref:hint.head||hint.sha||hint.ref;
    if(parse.filePath(file)&&(!hint.file||hint.file===file))embedded={repository:blob.repository,...hint,file,head};
   }
   const info=parse.blobRequest(blob,embedded);
   if(!info&&blob.provider==='gitlab'&&!hint?.preferDefault)throw Error('GitLab did not identify the file branch. Open its branch page and try again.');
   if(info&&(/(?:\.kicad_(?:pro|sch|pcb)|\.(?:prjpcb|opj|schdoc|dsn|edf|pcbdoc|alg|mcm|sch|brd|pro))$/i.test(info.file)||fabrication(info.file)))return{kind:'drawing',...info,...(hint?.preferDefault?{preferDefault:true}:{})};
  }
  if(repo){
   if(hint?.preferDefault===true){
    if(repo.tail?.some(part=>!part||part==='.'||part==='..'||/[\\:\x00-\x1f\x7f]/.test(part)))throw Error('Invalid repository directory.');
    return {kind:'repository',source:url.origin+'/'+repo.repository,repository:repo.repository,ref:'HEAD',...(repo.provider?{provider:repo.provider,host:repo.host}:{})};
   }
   const ref=repo.tail?hint?.ref||parse.repositoryRef(repo):'HEAD';
   if((!ref||repo.tail&&!(repo.tail.join('/')===ref||repo.tail.join('/').startsWith(ref+'/')))&&!(hint?.allowUnresolved===true&&!repo.provider&&!ref))throw Error('The branch is ambiguous. Open the repository root or a KiCad file, then click the extension again.');
   if(repo.tail?.some(part=>!part||part==='.'||part==='..'||/[\\:\x00-\x1f\x7f]/.test(part)))throw Error('Invalid repository directory.');
   return{kind:'repository',source:url.origin+url.pathname,repository:repo.repository,ref,...(repo.tail&&ref?{directory:repo.tail.join('/').slice(ref.length).replace(/^\//,'')}:{}),...(repo.provider?{provider:repo.provider,host:repo.host}:{})};
  }
  // A non-drawing file (such as README.md) can also be on a feature
  // branch. Retain a matching host ref but do not use the file as a folder.
  if(!hint?.preferDefault&&url.pathname.includes('/blob/')){
   const path=url.pathname.replace(url.origin==='https://github.com'?/^(\/[^/]+\/[^/]+)\/blob\//:/^(\/.+\/-)\/blob\//,'$1/tree/');
   const tree=parse.repositoryRoute(url.origin+path,options),ref=hint?.ref||hint?.head;
   if(tree?.tail&&(!hint?.repository||hint.repository===tree.repository)&&(branchName(ref)||shaPattern.test(ref))&&tree.tail.join('/').startsWith(ref+'/')){
    const base=tree.provider?'/-/tree/':'/tree/';
    return {kind:'repository',repository:tree.repository,ref,source:url.origin+'/'+tree.repository+base+ref.split('/').map(encodeURIComponent).join('/'),...(tree.provider?{provider:tree.provider,host:tree.host}:{})};
   }
  }
  // Issue and unsupported file pages still belong to a repository.
  const parts=url.pathname.split('/').filter(Boolean),split=url.origin==='https://github.com'?2:parts.indexOf('-');
  const names=split>=2?parts.slice(0,split):url.origin==='https://gitlab.com'?parts:[];
  if(names.length<2||!names.every(p=>/^[A-Za-z0-9_.-]+$/.test(p)))return null;
  const repository=names.join('/');return{kind:'repository',source:url.origin+'/'+repository,repository,ref:'HEAD',...(url.origin!=='https://github.com'?{provider:'gitlab',host:url.origin}:{})};
 }
 function viewableFile(file){
  return typeof file==='string'&&Boolean(root.KiCadGitHub?.filePath(file))&&(/(?:\.kicad_(?:pro|sch|pcb)|\.(?:prjpcb|opj|schdoc|dsn|edf|pcbdoc|alg|mcm|sch|brd|pro))$/i.test(file)||fabrication(file));
 }
 function firstOpenURL(info,getURL){
  const historicalDrawing=info.kind==='drawing'&&!info.branch&&shaPattern.test(info.head||'');
  if(historicalDrawing)return viewerURL(info,info.file,getURL);
  if(info.kind==='repository'&&info.source)return getURL('project-launcher.html')+'?'+new URLSearchParams({source:info.source,...(info.ref?{ref:info.ref}:{})});
  // Recent projects reopen on the default branch. Drawing launches follow
  // the host's branch until discovery pins the file to its resolved commit.
  const ref=info.kind==='drawing'&&!info.preferDefault?info.branch||info.head:'HEAD';
  const url=new URL(repositoryProjectsURL({...info,ref,file:null,branch:null},getURL));
  url.searchParams.delete('projects');
  if(viewableFile(info.file))url.searchParams.set('current',info.file);
  return url.href;
 }
 function viewerURL(info,file,getURL){
  if(!viewableFile(file))throw Error('Invalid KiCad project path.');
  const project=/(?:\.kicad_pro|\.pro|\.prjpcb|\.opj)$/i.test(file),head=info.sha||info.head,params=new URLSearchParams({repository:project?info.headRepository||info.repository:info.repository,ref:head,head,file});
  const branch=!info.revisionKind&&branchName(info.branch||info.ref||info.head);
  if(branch&&info.pullNumber===undefined)params.set('historyBranch',branch);
  else if(info.defaultBranch===true)params.set('defaultBranch','1');
  if(info.pullNumber!==undefined){
   const parse=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null),review=parse.viewerParams({repository:info.repository,headRepository:info.headRepository,file,head,base:info.base,pullNumber:info.pullNumber,pullRepository:info.pullRepository||info.repository});
   for(const key of ['headRepository','base','pullNumber','pullRepository'])if(review.has(key))params.set(key,review.get(key));
  }
  if(info.reviewNumber){
   params.set('reviewNumber',info.reviewNumber);params.set('reviewRepository',info.repository);
   if(info.provider==='gitlab'&&info.headRepository)params.set('repository',info.headRepository);
  }
  if(info.provider==='gitlab'){params.set('provider','gitlab');params.set('host',info.host||'https://gitlab.com');}
  return getURL(fabrication(file)?'gerber-viewer.html':/(?:\.kicad_pro|\.pro|\.prjpcb|\.opj)$/i.test(file)?'project-viewer.html':'browser-viewer.html')+'?'+params;
 }
 function fabricationURL(info,getURL){
  const ref=info.sha||info.head,repository=info.headRepository||info.repository;
  if(!/^[a-f0-9]{40}$/i.test(ref||''))throw Error('Fabrication discovery needs a saved revision.');
  const params=new URLSearchParams({repository,ref,scan:'1'});
  if(info.directory){
   const scope=info.directory+'/board.gbrjob';
   if(!root.KiCadGitHub.filePath(scope))throw Error('Invalid fabrication directory.');
   params.set('file',scope);
  }
  if(info.provider==='gitlab'){params.set('provider','gitlab');params.set('host',info.host||'https://gitlab.com');}
  return getURL('gerber-viewer.html')+'?'+params;
 }
 function repositoryProjectsURL({repository,ref,file,provider,host,branch:branchHint},getURL){
  const gitlab=provider==='gitlab',segments=String(repository||'').split('/');
  if(segments.length<2||(!gitlab&&segments.length!==2)||segments.some(part=>!(/^[A-Za-z0-9_.-]+$/).test(part)||part==='.'||part==='..'))return null;
  let origin='https://github.com';
  if(gitlab){
   try{const url=new URL(host||'https://gitlab.com');if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;origin=url.origin;}catch{return null;}
  }
  const revision=typeof ref==='string'&&ref!=='HEAD'?ref:null;
  if(revision&&revision.split('/').some(part=>!part||part==='.'||part==='..'||/[\s\\:#?]/.test(part)))return null;
  const branch=revision?(gitlab?'/-/tree/':'/tree/')+revision.split('/').map(encodeURIComponent).join('/'):'';
  const params=new URLSearchParams({source:origin+'/'+segments.join('/')+branch,ref:revision||'HEAD',projects:'1'});
  if(file)params.set('current',file);
  if(branchName(branchHint))params.set('historyBranch',branchHint);
  return getURL('project-launcher.html')+'?'+params;
 }
 function folderURL(info,directory,getURL){
  const sha=info.sha,repository=info.headRepository||info.repository,gitlab=info.provider==='gitlab';
  if(!/^[a-f0-9]{40}$/i.test(sha||'')||directory&&!root.KiCadGitHub.filePath(directory+'/folder.kicad_pro'))throw Error('Invalid repository folder.');
  const base=repositoryProjectsURL({repository,ref:sha,provider:info.provider,host:info.host,branch:info.branch||info.ref},getURL);
  if(!base)throw Error('Invalid repository folder.');
  const url=new URL(base),source=url.searchParams.get('source'),segments=directory?directory.split('/').map(encodeURIComponent):[];
  if(segments.length)url.searchParams.set('source',source+'/'+segments.join('/'));
  url.searchParams.set('folder','1');
  return url.href;
 }
 const shaPattern=/^[a-f0-9]{40}$/i;
 function branchName(value){
  if(typeof value!=='string'||!value||value==='HEAD'||shaPattern.test(value)||value.length>200)return '';
  if(/[\x00-\x20\x7f~^:?*\[\\]/.test(value)||value.includes('..')||value.includes('@{')||value==='@')return '';
  return value.split('/').every(part=>part&&!part.startsWith('.')&&!part.endsWith('.lock'))&&!value.endsWith('.')?value:'';
 }
 function mountBranchPicker(holder,{current,ref,defaultBranch=false,load,resolve,navigate,onCompare}){
  if(!holder)return;
  const doc=holder.ownerDocument||root.document;
  const make=(tag,text)=>{const node=doc.createElement(tag);if(text)node.textContent=text;return node;};
  const menu=make('details'), trigger=make('summary'), label=make('span',current||(defaultBranch?'Default branch':shaPattern.test(ref||'')?ref.slice(0,8):'Branch'));
  const panel=make('form'), choices=make('select'), manual=make('input'), open=make('button','Switch branch'), status=make('p');
  menu.className='project-branch-picker';label.className='project-branch-label';
  trigger.title='Switch branch · '+(current||(defaultBranch?'Default branch':ref));
  trigger.setAttribute('aria-label',trigger.title);
  if(root.KiCadUIIcons?.icon)trigger.append(root.KiCadUIIcons.icon('repository'));
  trigger.append(label);
  if(root.KiCadUIIcons?.icon)trigger.append(root.KiCadUIIcons.icon('chevron-down'));
  choices.setAttribute('aria-label','Repository branch');
  manual.placeholder='Enter exact branch name';manual.setAttribute('aria-label','Branch name');manual.maxLength=200;manual.hidden=true;
  open.type='submit';status.setAttribute('role','status');
  const signIn=make('button','Sign in via Settings'),compare=onCompare?make('button','Compare branches'):null;
  signIn.type='button';signIn.hidden=true;signIn.onclick=()=>root.chrome.runtime.openOptionsPage();
  if(compare){compare.type='button';compare.disabled=true;compare.onclick=()=>chooseBranch(onCompare);}
  panel.append(choices,manual,open,...(compare?[compare]:[]),status,signIn);menu.append(trigger,panel);holder.append(menu);
  const option=(value,text)=>{const node=make('option',text);node.value=value;return node;};
  const shown=current||(defaultBranch?'Default branch':shaPattern.test(ref||'')?'Commit '+ref.slice(0,10):'Default revision');
  function showBranches(branches){
   const names=[...new Set(branches.map(item=>branchName(item?.name)).filter(Boolean))];
   const defaults=branches.filter(item=>item?.isDefault&&branchName(item.name));
   if(defaultBranch&&!current&&defaults.length===1){
    current=defaults[0].name;label.textContent=current;trigger.title='Switch branch \u00b7 '+current;trigger.setAttribute('aria-label',trigger.title);
   }
   choices.replaceChildren(option('',(current||shown)+' (current)'),...names.filter(name=>name!==current).map(name=>option(name,name)),option(':manual','Enter branch name…'));
   choices.value='';manual.hidden=true;open.disabled=true;
  }
  showBranches([]);
  const request=async()=>{
   status.textContent='Loading branches…';
   try{
    const listing=await load();
    if(!Array.isArray(listing?.branches)||listing.branches.length>100)throw Error('Invalid branch listing.');
    signIn.hidden=true;
    if(choices.value!==':manual'&&!switching)showBranches(listing.branches);
    loaded=choices.value!==':manual';
    status.textContent=listing.truncated?'Enter a branch name if it is outside this list.':'';
   }catch(error){signIn.hidden=!accessDenied(error.message);status.textContent='Branch list unavailable. Enter an exact branch name to try opening it.';}
  };
  let loaded=false,loading=false,switching=false;
  menu.addEventListener('toggle',async()=>{
   if(!menu.open||loaded||loading)return;
   loading=true;
   try{await request();}finally{loading=false;}
  });
  const chosen=()=>branchName(choices.value===':manual'?manual.value.trim():choices.value);
  const updateButtons=()=>{open.disabled=!chosen()||chosen()===current;if(compare)compare.disabled=open.disabled;};
  choices.addEventListener('change',()=>{
   manual.hidden=choices.value!==':manual';if(!manual.hidden)manual.focus();
   updateButtons();
  });
  manual.addEventListener('input',updateButtons);
  panel.addEventListener('submit',event=>{event.preventDefault();chooseBranch(navigate);});
  async function chooseBranch(action){
   const name=chosen();if(!name||name===current||switching)return;
   switching=true;open.disabled=true;if(compare)compare.disabled=true;choices.disabled=manual.disabled=true;
   status.textContent='Opening '+name+'…';
   try{
    const result=await resolve(name);
    if(!shaPattern.test(result?.sha||''))throw Error('The branch did not resolve to a saved commit.');
    await action(name,result.sha.toLowerCase());
    if(action===onCompare){menu.open=false;status.textContent='';}
   }catch(error){
    status.textContent=error.message||'Could not open this branch.';
    signIn.hidden=false;
   }finally{
    switching=false;choices.disabled=manual.disabled=false;updateButtons();
   }
  }
  doc.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;},true);
  menu.addEventListener('keydown',event=>{if(menu.open&&event.key==='Escape'){event.preventDefault();menu.open=false;trigger.focus();}});
 }
 function accessDenied(message){
  return !/timed? out|rate limit|request budget|network layer|ambiguous|managed policy|too large|exceeds/i.test(message)&&
    /\b(?:401|403|404)\b|private repo|sign[ -]?in|credential|access (?:denied|unavailable|required|restricted)|permission (?:denied|required)|authentication required|repository not found|unauthorized|forbidden/i.test(message);
 }
 const api={accessDenied,context,mergeRoute,viewableFile,firstOpenURL,viewerURL,fabricationURL,repositoryProjectsURL,folderURL,branchName,mountBranchPicker};root.KiCadProjectLaunch=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
