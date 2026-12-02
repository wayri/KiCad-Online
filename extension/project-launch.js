/* Toolbar launch context and standalone viewer URLs; no provider I/O here. */
((root)=>{
 'use strict';
 function fabrication(path){const api=root.KiCadGerberRenderer||(typeof require==='function'?require('./gerber-renderer.js'):null);return Boolean(api?.isFabricationPath(path));}
 function context(value,hint){
  const parse=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null);
  let url;try{url=new URL(value);}catch{return null;}
  if(url.protocol!=='https:'||url.username||url.password)return null;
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
    const file=blob.tail.join('/').slice(hint.ref.length+1),head=hint.head||hint.sha||hint.ref;
    if(parse.filePath(file)&&(!hint.file||hint.file===file))embedded={...hint,file,head};
   }
   const info=parse.blobRequest(blob,embedded);
   if(info&&(/(?:\.kicad_(?:pro|sch|pcb)|\.(?:prjpcb|schdoc|pcbdoc|sch|brd|pro))$/i.test(info.file)||fabrication(info.file)))return{kind:'drawing',...info};
  }
  if(repo){
   const ref=repo.tail?hint?.ref||parse.repositoryRef(repo):'HEAD';
   if((!ref||repo.tail&&!(repo.tail.join('/')===ref||repo.tail.join('/').startsWith(ref+'/')))&&!(hint?.allowUnresolved===true&&!repo.provider&&!ref))throw Error('The branch is ambiguous. Open the repository root or a KiCad file, then click the extension again.');
   if(repo.tail?.some(part=>!part||part==='.'||part==='..'||/[\\:\x00-\x1f\x7f]/.test(part)))throw Error('Invalid repository directory.');
   return{kind:'repository',source:url.origin+url.pathname,repository:repo.repository,ref,...(repo.tail&&ref?{directory:repo.tail.join('/').slice(ref.length).replace(/^\//,'')}:{}),...(repo.provider?{provider:repo.provider,host:repo.host}:{})};
  }
  // Issue, pull-request and unsupported file pages still belong to a repository.
  const parts=url.pathname.split('/').filter(Boolean),split=url.origin==='https://github.com'?2:parts.indexOf('-');
  const names=split>=2?parts.slice(0,split):url.origin==='https://gitlab.com'?parts:[];
  if(names.length<2||!names.every(p=>/^[A-Za-z0-9_.-]+$/.test(p)))return null;
  const repository=names.join('/');return{kind:'repository',source:url.origin+'/'+repository,repository,ref:'HEAD',...(url.origin!=='https://github.com'?{provider:'gitlab',host:url.origin}:{})};
 }
 function viewerURL(info,file,getURL){
  if(typeof file!=='string'||!root.KiCadGitHub?.filePath(file)||!(/(?:\.kicad_(?:pro|sch|pcb)|\.(?:prjpcb|schdoc|pcbdoc|sch|brd|pro))$/i.test(file)||fabrication(file)))throw Error('Invalid KiCad project path.');
  const project=/(?:\.kicad_pro|\.pro|\.prjpcb)$/i.test(file),head=info.sha||info.head,params=new URLSearchParams({repository:project?info.headRepository||info.repository:info.repository,ref:head,head,file});
  if(info.pullNumber!==undefined){
   const parse=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null),review=parse.viewerParams({repository:info.repository,headRepository:info.headRepository,file,head,base:info.base,pullNumber:info.pullNumber,pullRepository:info.pullRepository||info.repository});
   for(const key of ['headRepository','base','pullNumber','pullRepository'])if(review.has(key))params.set(key,review.get(key));
  }
  if(info.provider==='gitlab'){params.set('provider','gitlab');params.set('host',info.host||'https://gitlab.com');}
  return getURL(fabrication(file)?'gerber-viewer.html':/(?:\.kicad_pro|\.pro|\.prjpcb)$/i.test(file)?'project-viewer.html':'browser-viewer.html')+'?'+params;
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
 function repositoryProjectsURL({repository,ref,file,provider,host},getURL){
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
  return getURL('project-launcher.html')+'?'+params;
 }
 function folderURL(info,directory,getURL){
  const sha=info.sha,repository=info.headRepository||info.repository,gitlab=info.provider==='gitlab';
  if(!/^[a-f0-9]{40}$/i.test(sha||'')||directory&&!root.KiCadGitHub.filePath(directory+'/folder.kicad_pro'))throw Error('Invalid repository folder.');
  const base=repositoryProjectsURL({repository,ref:sha,provider:info.provider,host:info.host},getURL);
  if(!base)throw Error('Invalid repository folder.');
  const url=new URL(base),source=url.searchParams.get('source'),segments=directory?directory.split('/').map(encodeURIComponent):[];
  if(segments.length)url.searchParams.set('source',source+'/'+segments.join('/'));
  url.searchParams.set('folder','1');
  return url.href;
 }
 const api={context,viewerURL,fabricationURL,repositoryProjectsURL,folderURL};root.KiCadProjectLaunch=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
