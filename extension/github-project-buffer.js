/* Bounded, memory-only GitHub website snapshot transport. No API or credentials. */
(function(root){'use strict';
 const SHA=/^[a-f0-9]{40}$/i,MAX_BYTES=128*1024*1024,MAX_ENTRIES=256,MUTABLE_TTL=30000,IMMUTABLE_TTL=1800000,READ_TIMEOUT=30000;
 const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
 const cancelled=()=>Object.assign(new Error('Project loading cancelled.'),{name:'AbortError'});
 function scope(repository,ref){if(typeof repository!=='string'||repository.length>201||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)||repository.split('/').some(p=>p==='.'||p==='..')||typeof ref!=='string'||!ref||ref.length>200||ref.split('/').some(p=>!p||p==='.'||p==='..')||/[\\:\x00-\x1f\x7f?#%]/.test(ref))throw Error('Invalid GitHub snapshot scope.');}
 // Paths are decoded repository names, not URLs. A literal # is valid in
 // component-model filenames; every transport URL encodes each path segment.
 function pathCheck(path,empty=false){if(typeof path!=='string'||path.length>500||!(empty&&path===''||path&&path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:\x00-\x1f\x7f?%]/.test(p))))throw Error('Unsafe GitHub snapshot path: '+(typeof path==='string'?JSON.stringify(path.slice(0,500)):'missing path')+'.');}
 const clone=value=>JSON.parse(JSON.stringify(value));
 function normalizeInventory(value,sha,entryLimit=1000){
  if(!value||!SHA.test(sha||'')||!SHA.test(value.snapshotRef||'')||value.snapshotRef.toLowerCase()!==sha.toLowerCase()||value.sha!==undefined&&(!SHA.test(value.sha)||value.sha.toLowerCase()!==sha.toLowerCase()))throw Error('Conflicting or invalid GitHub inventory revision.');
  if(!Array.isArray(value.files)||value.files.length>entryLimit*2||value.entries!==undefined&&(!Array.isArray(value.entries)||value.entries.length>entryLimit*2))throw Error('Invalid GitHub inventory entries.');
  const files=new Map(),entries=new Map();let duplicates=0;
  const add=(map,item,type)=>{pathCheck(item?.path);if(item.snapshotRef!==undefined&&String(item.snapshotRef).toLowerCase()!==sha.toLowerCase())throw Error('Conflicting GitHub inventory entry revision.');if(!['file','directory','symlink','submodule'].includes(type))throw Error('Invalid GitHub inventory entry type.');
   const prior=map.get(item.path);if(prior){if(prior.type!==type)throw Error('Conflicting GitHub inventory entry types: '+item.path);duplicates++;return;}
   map.set(item.path,{path:item.path,type,...(type==='directory'&&item.hasSimplifiedPath===true?{hasSimplifiedPath:true}:{}),...(Number.isFinite(item.size)&&item.size>=0?{size:item.size}:{})});};
  for(const item of value.entries||[])add(entries,item,item.type);
  for(const item of value.files)add(files,item,'file');
  for(const item of files.values()){const entry=entries.get(item.path);if(entry&&entry.type!=='file')throw Error('Conflicting GitHub inventory entry types: '+item.path);if(!entry)entries.set(item.path,item);}
  if(entries.size>entryLimit)throw Error('GitHub inventory exceeds its unique entry limit.');
  const warnings=Array.isArray(value.warnings)?value.warnings.map(String):[];
  if(duplicates)warnings.push('Repeated cached inventory paths were normalized; inventory is incomplete until discovery is refreshed.');
  return {...value,snapshotRef:sha.toLowerCase(),files:[...entries.values()].filter(item=>item.type==='file').map(item=>({path:item.path,size:files.get(item.path)?.size??item.size??0})).sort((a,b)=>a.path.localeCompare(b.path)),entries:[...entries.values()].map(({path,type,hasSimplifiedPath})=>({path,type,...(hasSimplifiedPath?{hasSimplifiedPath:true}:{})})),warnings:[...new Set(warnings)]};
 }
 function create({readSession,fetch:fetcher=root.fetch,foregroundOnly=false,assertNetwork=()=>{},now=()=>Date.now(),setTimer=root.setTimeout.bind(root),clearTimer=root.clearTimeout.bind(root)}={}){
  if(typeof readSession!=='function'||!foregroundOnly&&typeof fetcher!=='function'||typeof foregroundOnly!=='boolean')throw Error('GitHub snapshot readers are required.');
  const sessionRequired=()=>{const message='Keep this repository open in the same signed-in browser profile and click the extension icon on its page again. Project files are read only through that website session; no background repository access is used.';return Object.assign(Error(message),{code:'GITHUB_WEBSITE_SESSION_REQUIRED',source:'github-website',status:0,accessIssue:{kind:'website-session-missing',confirmed:false,title:'Repository website session required',message,action:'Open the repository in this browser profile, complete sign-in or SSO, then click the extension icon.'}});};
  const cache=new Map(),flights=new Map(),signalGeneration=new WeakMap(),queue=[];let cacheBytes=0,generation=0,disposed=false,expiryTimer=null,activeDownloads=0,reservedBytes=0;
  function remove(key){const entry=cache.get(key);if(entry){cacheBytes-=entry.size;cache.delete(key);}}
  function purge(){for(const [key,entry]of cache)if(entry.expires<=now())remove(key);}
  function scheduleExpiry(){if(expiryTimer!==null)clearTimer(expiryTimer);expiryTimer=null;if(!cache.size||disposed)return;let earliest=Infinity;for(const entry of cache.values())earliest=Math.min(earliest,entry.expires);expiryTimer=setTimer(()=>{expiryTimer=null;purge();scheduleExpiry();},Math.max(1,earliest-now()));expiryTimer?.unref?.();}
  function get(key){const entry=cache.get(key);if(!entry)return null;if(entry.expires<=now()){remove(key);scheduleExpiry();return null;}cache.delete(key);cache.set(key,entry);return entry.value;}
  function put(key,value,size,ttl,signal){if(disposed||signal?.aborted||signal&&signalGeneration.get(signal)!==generation||size>MAX_BYTES)return;purge();remove(key);while(cache.size>=MAX_ENTRIES||cacheBytes+size>MAX_BYTES)remove(cache.keys().next().value);cache.set(key,{value,size,expires:now()+ttl});cacheBytes+=size;scheduleExpiry();}
  function metadata(key,value,ttl,signal){const safe=clone(value);put(key,safe,encoder.encode(JSON.stringify(safe)).length,ttl,signal);return safe;}
  function abortPromise(signal){return new Promise((resolve,reject)=>{if(signal.aborted){reject(cancelled());return;}signal.addEventListener('abort',()=>reject(cancelled()),{once:true});});}
  function pump(){
   while(queue.length){
    const item=queue[0];
    if(item.signal.aborted){queue.shift();item.reject(cancelled());continue;}
    if(activeDownloads>=3||(reservedBytes+item.size>MAX_BYTES&&!(activeDownloads===0&&item.size<=256*1024*1024)))return;
    queue.shift();item.signal.removeEventListener('abort',item.abort);activeDownloads++;reservedBytes+=item.size;
    // Queue waiting is bounded by count and cancellation, not a running read timer.
    // Each active transport gets its own deadline and abort signal.
    const controller=new AbortController(),abort=()=>controller.abort();
    item.signal.addEventListener('abort',abort,{once:true});
    let timer;const timeout=new Promise((resolve,reject)=>{timer=setTimer(()=>{reject(Error('GitHub snapshot read timed out.'));controller.abort();},item.size>64*1024*1024?180000:READ_TIMEOUT);timer?.unref?.();});
    Promise.race([Promise.resolve().then(async()=>{if(item.signal.aborted)throw cancelled();await assertNetwork();if(controller.signal.aborted)throw cancelled();return item.work(controller.signal);}),timeout,abortPromise(controller.signal)])
     .then(item.resolve,item.reject).finally(()=>{clearTimer(timer);item.signal.removeEventListener('abort',abort);activeDownloads--;reservedBytes-=item.size;pump();});
   }
  }
  function download(size,signal,work){if(signal.aborted)return Promise.reject(cancelled());if(queue.length>=32)return Promise.reject(Error('GitHub download queue is full. Retry after active reads finish.'));return new Promise((resolve,reject)=>{const item={size,signal,work,resolve,reject};item.abort=()=>{const index=queue.indexOf(item);if(index>=0){queue.splice(index,1);reject(cancelled());pump();}};signal.addEventListener('abort',item.abort,{once:true});queue.push(item);pump();});}
  function shared(key,work,signal){if(disposed)return Promise.reject(Error('GitHub snapshot buffer is disposed.'));if(signal?.aborted)return Promise.reject(cancelled());let record=flights.get(key);if(!record){if(flights.size>=64)return Promise.reject(Error('GitHub snapshot read limit reached. Retry after active reads finish.'));const controller=new AbortController();signalGeneration.set(controller.signal,generation);record={controller,subscribers:0,settled:false};record.promise=Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted)throw cancelled();return work(controller.signal);}),abortPromise(controller.signal)]).finally(()=>{record.settled=true;if(flights.get(key)===record)flights.delete(key);});flights.set(key,record);}
   record.subscribers++;return new Promise((resolve,reject)=>{let finished=false;const finish=(callback,value)=>{if(finished)return;finished=true;signal?.removeEventListener('abort',abort);record.subscribers--;if(!record.subscribers&&!record.settled)record.controller.abort();callback(value);};const abort=()=>finish(reject,cancelled());signal?.addEventListener('abort',abort,{once:true});record.promise.then(value=>finish(resolve,value),error=>finish(reject,error));});
  }
  function clear(){generation++;cache.clear();cacheBytes=0;if(expiryTimer!==null)clearTimer(expiryTimer);expiryTimer=null;for(const record of [...flights.values()])record.controller.abort();flights.clear();for(const item of [...queue])item.abort();}
  function tree(value,ref,directory){if(!value||!SHA.test(value.sha||'')||SHA.test(ref)&&value.sha.toLowerCase()!==ref.toLowerCase()||!Array.isArray(value.items)||value.items.length>2000)throw Error('Invalid GitHub website snapshot.');const seen=new Map();for(const item of value.items){pathCheck(item?.path);const direct=item.path.split('/').slice(0,-1).join('/')===directory,prefix=directory?directory+'/':'',simplified=!direct&&item.type==='directory'&&item.hasSimplifiedPath===true&&item.path.startsWith(prefix)&&item.path.slice(prefix.length).includes('/');if((!direct&&!simplified)||!['file','directory','symlink','submodule'].includes(item.type))throw Error('Unsafe GitHub website tree.');if(seen.has(item.path)&&seen.get(item.path).type!==item.type)throw Error('Conflicting GitHub website entry types: '+item.path);seen.set(item.path,{path:item.path,type:item.type,...(simplified?{hasSimplifiedPath:true}:{})});}if(seen.size>1000)throw Error('GitHub website directory exceeds its entry limit.');return {sha:value.sha.toLowerCase(),items:[...seen.values()],...(ref==='HEAD'&&typeof value.branch==='string'&&value.branch.length<=200?{branch:value.branch}:{})};}
  const reader=()=>root.KiCadGitHubSessionReader||(typeof require==='function'?require('./github-session-reader.js'):null);
  async function websitePage(url,signal){
   let response;try{response=await fetcher(url,{credentials:'omit',redirect:'error',cache:'no-store',signal});}catch(error){if(signal.aborted)throw cancelled();throw reader().websiteError(0,error.message);}
   const content=decoder.decode(await bytes(response,8*1024*1024,signal));
   if(!response.ok)throw reader().websiteError(response.status,content);
   if(response.url&&response.url!==url)throw Error('GitHub website returned a different repository location. Open its canonical repository URL, then retry.');
   return content;
  }
  async function readTree(repository,ref,action,path,signal){
   // An explicit session denial must remain authoritative: anonymous retry
   // would replace a useful sign-in/SSO/policy failure with a misleading 404.
   const value=await readSession(repository,ref,action,path,8*1024*1024,signal);
   if(value)return tree(value,ref,path);
   if(foregroundOnly)throw sessionRequired();
   const url=ref==='HEAD'&&path===''?'https://github.com/'+repository:'https://github.com/'+repository+'/tree/'+encodeURIComponent(ref)+(path?'/'+path.split('/').map(encodeURIComponent).join('/'):'');
   let html;try{html=await websitePage(url,signal);}catch(error){
    if(error.status===404){const message=error.message+' For private projects, open the repository in the same browser profile and click the extension icon again. GitHub also uses HTTP 404 when website sign-in or organization access is missing.';throw Object.assign(Error(message),{source:error.source,status:error.status,accessIssue:{...error.accessIssue,message}});}
    throw error;
   }
   try{return tree(reader().treeData(reader().htmlObjects(html),ref,path),ref,path);}catch(error){if(/different revision|unsafe|incomplete/i.test(error.message))throw error;throw reader().websiteError(0,html);}
  }
  function safeContextTail(tail,ref){return !tail||tail===ref||tail.startsWith(ref+'/');}
  async function context(source,signal){
   let url;try{url=new URL(source);}catch{throw Error('Invalid repository URL.');}
   const paths=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null),route=paths.repositoryRoute(source);
   if(url.origin!=='https://github.com'||!route||url.search||url.hash)throw Error('Open an exact GitHub repository or folder URL.');scope(route.repository,'HEAD');await assertNetwork();if(signal?.aborted)throw cancelled();
   const key=JSON.stringify(['context',route.repository,url.pathname]),cached=get(key);if(cached)return clone(cached);
   return clone(await shared(key,async own=>{
    const sessionPath=url.pathname.split('/').slice(3).map(segment=>decodeURIComponent(segment)).join('/'),session=await download(8*1024*1024,own,active=>readSession(route.repository,'HEAD','context',sessionPath,8*1024*1024,active));
    if(session){scope(route.repository,session.ref);const tail=route.tail?.join('/'),expected=tail?tail.slice(session.ref.length).replace(/^\//,''):'';if(typeof session.repository!=='string'||session.repository.toLowerCase()!==route.repository.toLowerCase()||!SHA.test(session.sha||'')||!safeContextTail(tail,session.ref)||session.directory!==expected)throw Error('Invalid or mismatched GitHub session context.');pathCheck(session.directory,true);tree(session,session.sha,session.directory);return{repository:route.repository,ref:session.ref,directory:session.directory,sha:session.sha.toLowerCase()};}
    if(foregroundOnly)throw sessionRequired();
    const html=await download(8*1024*1024,own,active=>websitePage(url.href,active)),objects=reader().htmlObjects(html),ref=paths.repositoryRef(route,objects.map(value=>JSON.stringify(value)));
    if(!ref)throw reader().websiteError(0,html);
    const directory=route.tail?route.tail.join('/').slice(ref.length).replace(/^\//,''):'',snapshot=reader().treeData(objects,ref,directory);
    if(directory)metadata(JSON.stringify(['directory',route.repository,snapshot.sha,directory]),snapshot,IMMUTABLE_TTL,own);
    else {metadata(JSON.stringify(['resolve',route.repository,ref]),snapshot,SHA.test(ref)?IMMUTABLE_TTL:MUTABLE_TTL,own);metadata(JSON.stringify(['resolve',route.repository,snapshot.sha]),snapshot,IMMUTABLE_TTL,own);}
    return metadata(key,{repository:route.repository,ref,directory,sha:snapshot.sha},MUTABLE_TTL,own);
   },signal));
  }
  async function resolve(repository,ref='HEAD',signal){scope(repository,ref);await assertNetwork();if(signal?.aborted)throw cancelled();const key=JSON.stringify(['resolve',repository,ref]);const cached=get(key);if(cached){if(SHA.test(ref)&&cached.sha?.toLowerCase()!==ref.toLowerCase())throw Error('Conflicting cached GitHub revision.');try{return clone(tree(cached,ref,''));}catch{remove(key);}}const result=await shared(key,async own=>{const value=await download(8*1024*1024,own,active=>readTree(repository,ref,'resolve','',active));if(!SHA.test(ref))metadata(JSON.stringify(['resolve',repository,value.sha]),value,IMMUTABLE_TTL,own);return metadata(key,value,SHA.test(ref)?IMMUTABLE_TTL:MUTABLE_TTL,own);},signal);return clone(result);}
  async function directory(repository,sha,path,signal){pathCheck(path,true);const key=JSON.stringify(['directory',repository,sha,path]),cached=get(key);if(cached)return clone(cached);return clone(await shared(key,async own=>metadata(key,await download(8*1024*1024,own,active=>readTree(repository,sha,'directory',path,active)),IMMUTABLE_TTL,own),signal));}
  // Reserve a bounded breadth-first wave, then consume results in source order.
  // Transport still owns its global three-read and reserved-byte limits.
  async function directoryWave(pending,seen,budget,read){
   const paths=[];while(pending.length&&paths.length<Math.min(3,budget)){const path=pending.shift();if(seen.has(path))continue;seen.add(path);paths.push(path);}
   const results=await Promise.allSettled(paths.map(read));return results.map((value,index)=>({path:paths[index],...(value.status==='fulfilled'?{result:value.value}:{error:value.reason})}));
  }
  async function inventory(repository,ref='HEAD',signal,{directory:preferredDirectory='',refresh=false,scoped=false,catalogue=false,analysisOnly=false,sourceFile=''}={}){
   scope(repository,ref);
   const data=root.KiCadBrowserData,directoryLimit=catalogue?192:64,entryLimit=catalogue?8000:1000;
   pathCheck(preferredDirectory,true);
   if(analysisOnly)pathCheck(sourceFile);
   await assertNetwork();
   const pinned=SHA.test(ref)&&!scoped?get(JSON.stringify(['resolve',repository,ref.toLowerCase()])):null;
   const snapshot=SHA.test(ref)?pinned?tree(pinned,ref,''):{sha:ref.toLowerCase()}:await resolve(repository,ref,signal);
   const key=JSON.stringify(['inventory',repository,snapshot.sha,...(catalogue?['catalogue']:[]),...(analysisOnly?['analysis',sourceFile]:[]),...(scoped?['scope',preferredDirectory]:[])]);
   if(refresh)remove(key);
   const cached=get(key);
   if(cached)return normalizeInventory(clone(cached),snapshot.sha,entryLimit);
   return clone(await shared(key,async own=>{
    const pending=scoped?[preferredDirectory]:['',...(preferredDirectory?[preferredDirectory]:[])];
    if(analysisOnly&&preferredDirectory)pending.reverse();
    const seen=new Set(),files=[],treeEntries=[],warnings=[];
    const started=now();
    let directories=0,entries=0,readableDirectories=0,firstDirectoryError=null;
    const designDirectory=item=>item.type==='directory'&&/^(?:design|hardware|hw|kicad|pcb|boards?|schematics?|electronics?|ecad|projects?)(?:$|[-_.])/i.test(item.path.split('/').pop());
    const lowPriorityDirectory=item=>item.type==='directory'&&/(?:\.pretty|\.3dshapes)$|^(?:3d[-_ ]?models?|footprints?|symbols?|node_modules|\.git|\.github|build|dist|datasheets?|docs?|images?|assets?|firmware|software|mech|mechanical|step|stl)$/i.test(item.path.split('/').pop());
    const deferredPending=[];
    while((pending.length||deferredPending.length)&&directories<directoryLimit&&(analysisOnly||entries<entryLimit)){
     if(!pending.length&&deferredPending.length)pending.push(...deferredPending.splice(0,deferredPending.length));
     if(directories>1&&now()-started>15000){warnings.push('Repository website discovery reached its time budget; inventory is incomplete.');break;}
     const wave=await directoryWave(pending,seen,directoryLimit-directories,path=>path===''&&snapshot.items?snapshot:directory(repository,snapshot.sha,path,own));
     directories+=wave.length;
     for(const {path,result,error}of wave){
      if(error){
       if(own.aborted||/invalid|unsafe|different revision|mismatch/i.test(error.message))throw error;
       firstDirectoryError||=error;
       warnings.push('Repository directory '+path+' could not be read; inventory is incomplete ('+error.message+').');
       continue;
      }
      readableDirectories++;
      const items=[...result.items].sort((a,b)=>(Number(designDirectory(b))-Number(designDirectory(a)))||(Number(lowPriorityDirectory(a))-Number(lowPriorityDirectory(b))));
      const priorityDirectories=[];
      for(const item of items){
       const skipLibFile=catalogue&&item.type==='file'&&/(?:\.pretty|\.3dshapes)\//i.test(item.path)&&!/\.(?:kicad_(?:pro|sch|pcb)|pro|sch|brd|prjpcb|schdoc|dsn|edf|pcbdoc|alg|mcm)$/i.test(item.path);
       if(!analysisOnly&&!skipLibFile){
        if(entries++>=entryLimit)break;
        treeEntries.push({...item});
       }
       if(item.type==='directory'){
        if(!catalogue&&item.path.split('/').length>9)warnings.push('Repository directory depth limit reached; inventory is incomplete.');
        else if(analysisOnly&&data.analysisDirectory(item.path))priorityDirectories.push(item.path);
        else if(catalogue&&lowPriorityDirectory(item))deferredPending.push(item.path);
        else pending.push(item.path);
       }else if(item.type==='file'&&!skipLibFile&&(!analysisOnly||data.analysisPath(item.path)))files.push({path:item.path,size:0});
      }
      pending.unshift(...priorityDirectories);
     }
    }
    if(!readableDirectories&&firstDirectoryError)throw firstDirectoryError;
    if(pending.length||deferredPending.length||entries>entryLimit){
     warnings.push(analysisOnly?'Saved analysis discovery reached its directory limit; inventory is incomplete.':
      'Repository discovery is limited to '+directoryLimit+' directories and '+entryLimit+' entries; inventory is incomplete.');
    }
    if(analysisOnly&&files.length>entryLimit)warnings.push('Saved analysis discovery reached 1000 candidate files; inventory is incomplete.');
    warnings.push('Read through the GitHub website. Saved file sizes and API history are unavailable.');
    const selected=analysisOnly?data.sortAnalysisFiles(files,sourceFile).slice(0,entryLimit):files;
    const result=normalizeInventory({files:selected,entries:treeEntries,snapshotRef:snapshot.sha,warnings:[...new Set(warnings)]},snapshot.sha,entryLimit);
    return metadata(key,result,result.warnings.some(warning=>/incomplete|limited|limit reached/i.test(warning))?MUTABLE_TTL:IMMUTABLE_TTL,own);
   },signal));
  }
  // Model lookup belongs to the opened board folder, not every historical
  // hardware revision in a large repository. Explicit saved paths outside this
  // discovery scope remain available through the separately validated asset read.
  async function modelInventory(repository,sha,boardPath,signal){
   scope(repository,sha);pathCheck(boardPath);if(!SHA.test(sha)||! /\.kicad_pcb$/i.test(boardPath))throw Error('Model discovery requires a pinned PCB source.');await assertNetwork();if(signal?.aborted)throw cancelled();
   const scopeDirectory=boardPath.split('/').slice(0,-1).join('/'),key=JSON.stringify(['model-inventory',repository,sha.toLowerCase(),scopeDirectory]),cached=get(key);if(cached)return normalizeInventory(clone(cached),sha);
   return clone(await shared(key,async own=>{const ancestors=scopeDirectory?scopeDirectory.split('/').map((_,index,array)=>array.slice(0,array.length-index-1).join('/')):[],pending=[scopeDirectory,...ancestors],sharedRoots=new Set(),seen=new Set(),files=[],entries=[],warnings=[];let count=0;const started=now(),within=(path,base)=>!base||path===base||path.startsWith(base+'/'),asset=path=>/\.(?:step|stp|wrl|vrml|glb)$/i.test(path),shared=path=>/^(?:models?|3d|3dmodels?|packages3d|shapes3d|step|[^/]+\.3dshapes)$/i.test(path.split('/').at(-1));
    while(pending.length&&seen.size<64&&count<1000){if(seen.size>1&&now()-started>15000){warnings.push('Board model discovery reached its time budget; inventory is incomplete.');break;}const wave=await directoryWave(pending,seen,64-seen.size,path=>directory(repository,sha,path,own));for(const {path,result,error}of wave){if(error){if(own.aborted||/invalid|unsafe|different revision|mismatch/i.test(error.message))throw error;warnings.push('Board model directory '+path+' could not be read; inventory is incomplete ('+error.message+').');continue;}
     for(const item of result.items){const full=Boolean(scopeDirectory)&&within(path,scopeDirectory)||[...sharedRoots].some(base=>within(path,base));if(!full){if(item.type==='directory'&&shared(item.path))sharedRoots.add(item.path);else if(!(item.type==='file'&&asset(item.path)))continue;}if(count++>=1000)break;entries.push({...item});if(item.type==='directory'){if(item.path.split('/').length<=scopeDirectory.split('/').filter(Boolean).length+9)pending.push(item.path);else warnings.push('Board model directory depth limit reached; inventory is incomplete.');}else if(item.type==='file')files.push({path:item.path,size:0});}}
    }
    if(pending.length||count>=1000)warnings.push('Board model discovery is limited to 64 directories and 1000 entries; inventory is incomplete.');warnings.push('Model discovery covers the selected board folder and adjacent shared model folders. Explicit saved relative paths outside it remain readable.');
    const result=normalizeInventory({files,entries,snapshotRef:sha,warnings,scopeDirectory},sha);return metadata(key,result,result.warnings.some(warning=>/incomplete|limited|limit reached/i.test(warning))?MUTABLE_TTL:IMMUTABLE_TTL,own);
   },signal));
  }
  function fileScope(repository,sha,path,limit){scope(repository,sha);if(!SHA.test(sha))throw Error('GitHub downloads require an immutable commit.');pathCheck(path);if(!Number.isInteger(limit)||limit<1||limit>256*1024*1024)throw Error('Invalid GitHub file byte limit.');}
  async function bytes(response,limit,signal){if(Number(response.headers?.get('content-length'))>limit){await response.body?.cancel();throw Error('GitHub file exceeds its byte limit.');}const reader=response.body?.getReader();if(!reader)throw Error('GitHub file stream is unavailable.');const chunks=[];let length=0;const abort=()=>reader.cancel().catch(()=>{});signal.addEventListener('abort',abort,{once:true});try{while(true){if(signal.aborted)throw cancelled();const result=await reader.read();if(result.done)break;length+=result.value.byteLength;if(length>limit)throw Error('GitHub file exceeds its byte limit.');chunks.push(result.value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{signal.removeEventListener('abort',abort);reader.releaseLock();}if(signal.aborted)throw cancelled();const result=new Uint8Array(length);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;}
  async function publicBytes(repository,sha,path,limit,signal){const url='https://raw.githubusercontent.com/'+repository+'/'+sha+'/'+path.split('/').map(encodeURIComponent).join('/');let response;try{response=await fetcher(url,{credentials:'omit',redirect:'error',cache:'no-store',signal});}catch(error){if(signal.aborted)throw cancelled();return null;}
   if([401,403,404].includes(response.status)){await response.body?.cancel();return null;}if(!response.ok){await response.body?.cancel();if(response.status===429)throw reader().websiteError(response.status);throw Error('GitHub raw source HTTP '+response.status);}if(response.url&&response.url!==url){await response.body?.cancel();throw Error('GitHub public file returned a different source.');}if(/html/i.test(response.headers?.get('content-type')||'')){await response.body?.cancel();throw Error('GitHub returned a webpage instead of source bytes.');}return bytes(response,limit,signal);}
  async function sessionFile(repository,sha,path,limit,signal,binary){
   const full=Math.min(limit,(binary?32:256)*1024*1024);
   const attempt=budget=>download(budget,signal,active=>readSession(repository,sha,binary?'asset':'file',path,budget,active));
   if(!binary&&limit>64*1024*1024){
    // Most hierarchy sheets are small. Only an explicit source-size rejection
    // warrants a larger reservation; headerless sources may reread the first 8 MiB.
    try{return await attempt(8*1024*1024);}catch(error){if(signal.aborted||error?.code!=='GITHUB_SOURCE_TOO_LARGE')throw error;}
   }
   return attempt(full);
  }
  async function read(repository,sha,path,limit,signal,binary){fileScope(repository,sha,path,limit);await assertNetwork();if(signal?.aborted)throw cancelled();const key=JSON.stringify(['public-file',repository,sha.toLowerCase(),path]),cached=get(key);if(cached){if(cached.byteLength>limit)throw Error('GitHub file exceeds its byte limit.');return binary?cached.slice():reader().rawText(decoder.decode(cached),path);}
   return shared(JSON.stringify(['file-read',key,limit,binary]),async own=>{const data=foregroundOnly?null:await shared(JSON.stringify(['public-read',key,limit]),rawSignal=>download(limit,rawSignal,active=>publicBytes(repository,sha.toLowerCase(),path,limit,active)),own);if(data){const result=binary?data:reader().rawText(decoder.decode(data),path);put(key,data,data.byteLength,IMMUTABLE_TTL,own);return binary?data.slice():result;}
    const result=await sessionFile(repository,sha,path,limit,own,binary);if(binary){if(result===null)return null;if(result?.sha?.toLowerCase()!==sha.toLowerCase()||typeof result.base64!=='string'||result.base64.length>Math.ceil(limit/3)*4||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(result.base64))throw Error('Invalid GitHub private asset response.');const decoded=root.atob?Uint8Array.from(root.atob(result.base64),c=>c.charCodeAt(0)):new Uint8Array(Buffer.from(result.base64,'base64'));if(decoded.byteLength>limit)throw Error('GitHub file exceeds its byte limit.');if(foregroundOnly)put(key,decoded,decoded.byteLength,IMMUTABLE_TTL,own);return decoded;}if(result===null)return null;if(result?.sha?.toLowerCase()!==sha.toLowerCase()||typeof result?.content!=='string'||encoder.encode(result.content).length>limit)throw Error('Invalid GitHub private file response.');const text=reader().rawText(result.content,path);if(foregroundOnly){const bytes=encoder.encode(text);put(key,bytes,bytes.byteLength,IMMUTABLE_TTL,own);}return text;
   },signal);
  }
  const historyParser=()=>root.KiCadGitHubWebsiteHistory||(typeof require==='function'?require('./github-website-history.js'):null);
  async function branches(repository,ref='HEAD',signal){
   scope(repository,ref);await assertNetwork();if(signal?.aborted)throw cancelled();const key=JSON.stringify(['branches',repository]),cached=get(key);if(cached)return clone(cached);
   return clone(await shared(key,async own=>{const value=await download(8*1024*1024,own,active=>readSession(repository,ref,'branches','',8*1024*1024,active));if(!value)throw sessionRequired();return metadata(key,historyParser().validateBranches(value,repository),MUTABLE_TTL,own);},signal));
  }
  async function commitParents(repository,sha,signal){
   const key=JSON.stringify(['commit-parents',repository,sha]),cached=get(key);if(cached)return clone(cached);
   return shared(key,async own=>{const value=await download(8*1024*1024,own,active=>readSession(repository,sha,'commit','',8*1024*1024,active));if(!value)throw sessionRequired();return metadata(key,historyParser().validateCommit(value,repository,sha),IMMUTABLE_TTL,own);},signal);
  }
  async function history(repository,ref='HEAD',signal){
   scope(repository,ref);await assertNetwork();if(signal?.aborted)throw cancelled();
   const key=JSON.stringify(['history',repository,ref]),cached=get(key);if(cached)return clone(cached);
   return clone(await shared(key,async own=>{
    const parser=historyParser();if(!parser)throw Error('Reload the extension to enable website commit history.');
    const result=await download(parser.MAX_BYTES,own,active=>readSession(repository,ref,'history','',parser.MAX_BYTES,active));if(!result)throw sessionRequired();if(result.ref!==ref)throw Error('Invalid GitHub website history response.');
    const history=typeof result.content==='string'?parser.parseAtom(result.content,{repository,ref}):parser.validateHistoryPage(result,{repository,ref});
    const started=now();let cursor=0;
    // Never infer edges from feed order. Three workers share the transport's
    // queue and abort signal; only thirty immutable commit pages can be read.
    await Promise.all(Array.from({length:Math.min(3,history.commits.length)},async()=>{
     while(cursor<history.commits.length&&now()-started<15000){if(own.aborted)throw cancelled();const commit=history.commits[cursor++];commit.parentsKnown=false;
      try{const detail=await commitParents(repository,commit.sha,own);commit.parents=detail.parents;commit.parentsKnown=true;}catch(error){if(own.aborted||/different|mismatch|Invalid|Conflicting/i.test(error.message))throw error;}
     }
    }));
    for(const commit of history.commits)if(commit.parentsKnown!==true)commit.parentsKnown=false;
    const unknown=history.commits.filter(commit=>!commit.parentsKnown).length;if(unknown)history.warnings.push('Parent links are unavailable for '+unknown+' commit(s); disconnected rows do not imply root commits.');
    return metadata(key,history,unknown?MUTABLE_TTL:SHA.test(ref)?IMMUTABLE_TTL:MUTABLE_TTL,own);
   },signal));
  }
  function base64(data){let result='';for(let i=0;i<data.length;i+=32768)result+=String.fromCharCode(...data.subarray(i,i+32768));return root.btoa?root.btoa(result):Buffer.from(data).toString('base64');}
  return {context,resolve,directory,inventory,modelInventory,history,branches,file:(repository,sha,path,limit=8*1024*1024,signal)=>read(repository,sha,path,limit,signal,false),asset:async(repository,sha,path,limit=32*1024*1024,signal)=>{const data=await read(repository,sha,path,limit,signal,true);return data===null?null:{base64:base64(data)};},clear,dispose(){clear();disposed=true;},stats(){return {entries:cache.size,bytes:cacheBytes,inFlight:flights.size,activeDownloads,reservedBytes,queued:queue.length};}};
 }
 root.KiCadGitHubProjectBuffer={create,normalizeInventory};if(typeof module==='object'&&module.exports)module.exports=root.KiCadGitHubProjectBuffer;
})(globalThis);
