/* Bounded imported-source transport; no credentials, remote requests or source writes. */
((root)=>{
'use strict';
const pathOK=p=>typeof p==='string'&&p.length<=500&&!/[\\:\x00-\x1f]/.test(p)&&p.split('/').every(x=>x&&x!=='.'&&x!=='..');
const drawing=p=>/(?:\.kicad_(sch|pcb)|\.(?:sch|schdoc|pcbdoc|dsn|edf|alg|mcm|brd))$/i.test(p),textFile=p=>/\.(kicad_(sch|pcb|pro|prl|dru|wks)|prjpcb|schdoc|pcbdoc|opj|dsn|edf|alg|mcm|brd|sch|pro|lib|mod|sub|sim|prb|csd|dat|out|json|gbr|ger|gerber|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm\d+|g\d+|drl|xln|csv|tsv|txt|wbk|raw|fft|prn|asc|cir|net|sp|spi|spice|ckt|scs|plt|egres|s[1-9][0-9]?p|html|htm)$/i.test(p)||/(^|\/)(sym-lib-table|fp-lib-table)$/i.test(p);
// Candidate reports are opened as inert saved data, including unfamiliar JSON schemas.
const fabricationFile=p=>typeof p==='string'&&/\.(gbr|ger|gerber|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm\d+|g\d+|drl|xln)$/i.test(p);
const analysisFile=p=>typeof p==='string'&&/\.(wbk|raw|qraw|fft|prn|csd|dat|out|sim|prb|mod|sub|asc|qsch|cir|net|sp|spi|spice|ckt|scs|plt|csv|tsv|html|htm|json|txt|egres|s[1-9][0-9]?p)$/i.test(p);
const binaryAnalysisFile=p=>typeof p==='string'&&/\.(raw|qraw|fft|qsch|asc)$/i.test(p);
const modelFile=p=>typeof p==='string'&&/\.(step|stp|wrl|vrml|glb)$/i.test(p);
const projectAsset=p=>modelFile(p)||pdfFile(p)||binaryAnalysisFile(p);
const pdfFile=p=>typeof p==='string'&&/\.pdf$/i.test(p);
const PDF_BYTE_LIMIT=32*1024*1024,ASSET_BYTE_LIMIT=128*1024*1024,DISK_FILE_BYTE_LIMIT=256*1024*1024;
// Match drawing parser budgets in UTF-8 bytes; allow large KiCad, Altium & OrCAD/Allegro designs.
const textFileByteLimit=p=>(/\.(?:kicad_pcb|pcbdoc|brd|alg|mcm)$/i.test(p)?256:/\.(?:schdoc|dsn|edf|kicad_sch|sch|lib)$/i.test(p)?64:128)*1024*1024;
function validate(value){
 if(!value||!Array.isArray(value.files)||value.files.length>5000||!Array.isArray(value.assets||[])||(value.assets||[]).length>5000)throw Error('Invalid local project.');
 const disk=Boolean(value.diskBacked),temporary=Boolean(value.temporary);if(temporary&&(!disk||!Number.isSafeInteger(value.expiresAt)||value.expiresAt<=Date.now()))throw Error('Temporary project expired. Download it again.');const diskEntry=f=>pathOK(f.path)&&new RegExp('^/assets/viewer/'+(temporary?'temporary-downloads':'downloaded')+'/[a-f0-9]{32}/[0-9]{1,4}$').test(f.diskPath)&&Number.isSafeInteger(f.size)&&f.size>=0&&f.size<=DISK_FILE_BYTE_LIMIT;
 const names=new Set();let total=0;
 const files=value.files.filter(f=>!/(?:^|\/)\.kicad-review\.json$/i.test(f.path)).map(f=>{if(disk){if(!diskEntry(f)||!textFile(f.path)||names.has(f.path))throw Error('Invalid disk project file.');names.add(f.path);total+=f.size;return{path:f.path,size:f.size,diskPath:f.diskPath};}if(!pathOK(f.path)||!textFile(f.path)||names.has(f.path)||typeof f.content!=='string')throw Error('Invalid or duplicate project file.');const limit=textFileByteLimit(f.path);if(f.content.length>limit)throw Error('Project file exceeds '+limit/(1024*1024)+' MiB: '+f.path);const bytes=new TextEncoder().encode(f.content).length;if(bytes>limit)throw Error('Project file exceeds '+limit/(1024*1024)+' MiB: '+f.path);names.add(f.path);total+=bytes;return{path:f.path,content:f.content};});
 const assets=(value.assets||[]).map(f=>{
  if(!pathOK(f.path)||!projectAsset(f.path)||names.has(f.path))throw Error(disk?'Invalid disk model.':'Invalid model asset.');
  const pdf=pdfFile(f.path);
  let size,asset;
  if(disk){
   if(!diskEntry(f))throw Error('Invalid disk model.');
   size=f.size;asset={path:f.path,size,diskPath:f.diskPath};
  }else{
   const {base64}=f,limit=pdf?PDF_BYTE_LIMIT:ASSET_BYTE_LIMIT;
   if(typeof base64!=='string')throw Error('Invalid model asset.');
   if(base64.length>4*Math.ceil(limit/3))throw Error(pdf?'PDF exceeds 32 MiB.':'Invalid model asset.');
   const padding=base64.endsWith('==')?2:base64.endsWith('=')?1:0;
   size=base64.length*3/4-padding;
   if(size>limit)throw Error(pdf?'PDF exceeds 32 MiB.':'Invalid model asset.');
   if(base64.length%4||/[^A-Za-z0-9+/]/.test(base64.slice(0,base64.length-padding)))throw Error('Invalid model asset.');
   asset={path:f.path,base64,...(pdf?{encoding:'base64'}:{})};
  }
  if(pdf&&size>PDF_BYTE_LIMIT)throw Error('PDF exceeds 32 MiB.');
  names.add(f.path);total+=size;
  return asset;
 });
 if(total>(disk?1024:512)*1024*1024||!(assets.some(f=>pdfFile(f.path)||binaryAnalysisFile(f.path))||files.some(f=>drawing(f.path)||/(?:\.kicad_pro|\.pro|\.prjpcb|\.opj)$/i.test(f.path)||analysisFile(f.path)||fabricationFile(f.path))))throw Error(disk?'Downloaded project exceeds 1 GiB or has no supported drawings or analysis reports.':'Choose a KiCad, Altium, OrCAD/Allegro, or PSpice project/drawing (maximum 512 MiB).');
 let repositoryTree;if(value.repositoryTree){const tree=value.repositoryTree;if(!Array.isArray(tree.entries)||tree.entries.length>10000)throw Error('Invalid repository tree.');const seen=new Set();repositoryTree={truncated:Boolean(tree.truncated),entries:tree.entries.map(entry=>{if(!pathOK(entry.path)||!['blob','tree','commit'].includes(entry.type)||seen.has(entry.path))throw Error('Invalid repository tree entry.');seen.add(entry.path);return{path:entry.path,type:entry.type};})};}
 let github;if(value.github){if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value.github.repository||'')||value.github.repository.split('/').some(p=>p==='.'||p==='..')||!/^[a-f0-9]{40}$/.test(value.github.sha||''))throw Error('Invalid GitHub project revision.');github={repository:value.github.repository,sha:value.github.sha,...(value.github.transport==='website-session'?{transport:'website-session'}:{})};}
 let remote;if(value.remote){remote=root.KiCadReviewComments.normalizeScope({...value.remote,ref:value.remote.sha,file:value.files.find(f=>drawing(f.path))?.path||'scope.kicad_pcb'});if(remote.provider!=='gitlab'||!/^[a-f0-9]{40}$/.test(value.remote.sha))throw Error('Invalid GitLab revision.');remote={provider:'gitlab',host:remote.host,repository:remote.repository,sha:value.remote.sha};}
 return{...(repositoryTree?{repositoryTree}:{}),...(value.name?{name:String(value.name).slice(0,200)}:{}),...(disk?{diskBacked:true}:{}),...(temporary?{temporary:true,expiresAt:value.expiresAt}:{}),...(value.offline?{offline:true,name:String(value.name||'Offline project').slice(0,200),...(/^[a-f0-9]{64}$/.test(value.libraryId||'')?{libraryId:value.libraryId}:{})}:{}),...(remote?{remote}:{}),...(github?{github}:{}),id:String(value.id||'project').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,64)||'project',files,assets};
}
function transport(project,storage,options={}){
 const source=new Map(project.files.map(f=>[f.path,f])),assets=new Map(project.assets.map(f=>[f.path,f])),scope=project.remote?.repository||project.github?.repository||(options.local?'local/':'android/')+project.id,ref=project.remote?.sha||project.github?.sha||options.ref||'a'.repeat(40);
 // Native imports are immutable snapshots. Reuse bounded decoded text, and
 // coalesce simultaneous reads (including files too large to retain).
 const reads=new Map();let readBytes=0;const maxReadBytes=32*1024*1024;
 const readSource=async path=>{const entry=read(path);if(!entry.diskPath)return{...entry};
  let cached=reads.get(path);if(cached){reads.delete(path);reads.set(path,cached);return{...await cached.promise};}
  const bytes=entry.size*2,retain=bytes<=maxReadBytes;
  if(retain)while(reads.size&&(readBytes+bytes>maxReadBytes||reads.size>=64)){
   const victim=[...reads].find(([,item])=>item.settled);if(!victim)break;
   reads.delete(victim[0]);readBytes-=victim[1].bytes;
  }
  const keep=retain&&readBytes+bytes<=maxReadBytes&&reads.size<64;
  cached={bytes:keep?bytes:0,settled:false,promise:null};readBytes+=cached.bytes;
  cached.promise=(async()=>{const response=await root.fetch(entry.diskPath);if(!response.ok)throw Error('Downloaded file unavailable.');const content=await response.text();if(content.length*2>cached.bytes&&reads.get(path)===cached){reads.delete(path);readBytes-=cached.bytes;}return{path:entry.path,content};})();
  reads.set(path,cached);
  try{return{...await cached.promise};}catch(error){if(reads.get(path)===cached){reads.delete(path);readBytes-=cached.bytes;}throw error;}
  finally{cached.settled=true;if(!keep&&reads.get(path)===cached)reads.delete(path);}
 };
 const read=path=>{if(!pathOK(path)||!source.has(path))throw Error('File not imported: '+path+'. Open its project folder to include sheets and models.');return source.get(path);};
 const previewSource=async path=>{
  const entry=read(path),limit=root.KiCadBrowserData.PREVIEW_BYTE_LIMIT;
  const tooLarge=()=>Error('Project preview exceeds 512 KiB.');
  if(!entry.diskPath){
   if(entry.content.length>limit||new TextEncoder().encode(entry.content).length>limit)throw tooLarge();
   return {path,content:entry.content,snapshotRef:ref};
  }
  if(entry.size>limit)throw tooLarge();
  const response=await root.fetch(entry.diskPath);
  if(!response.ok||Number(response.headers.get('content-length'))>limit){
   await response.body?.cancel();
   if(!response.ok)throw Error('Downloaded file unavailable.');
   throw tooLarge();
  }
  const reader=response.body?.getReader();
  if(!reader)throw Error('Bounded project preview is unavailable.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let bytes=0,content='';
  try{
   for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>limit)throw tooLarge();
    content+=decoder.decode(value,{stream:true});
   }
   content+=decoder.decode();
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
  return {path,content,snapshotRef:ref};
 };
 const notesKey=file=>(options.local?'local-notes:':'android-notes:')+project.id+':'+file;
 const getNotes=file=>JSON.parse(storage.getItem(notesKey(file))||'[]');
 const dispatch=async message=>{
  if(project.temporary&&project.expiresAt<=Date.now())throw Error('Temporary project expired. Download it again.');
  if(!message||typeof message.type!=='string')throw Error('Invalid local request.');
  if(message.provider&&message.provider!==(project.remote?.provider||'github')||message.host&&message.host!==(project.remote?.host||'https://github.com')||message.repository&&message.repository!==scope||message.ref&&message.ref!==ref)throw Error('Request belongs to another imported project.');
  switch(message.type){
   case 'repository-tree':{
    const entries=[...(project.repositoryTree?.entries||[]),...project.files.map(f=>({path:f.path,type:'blob'})),...project.assets.map(f=>({path:f.path,type:'blob'}))];
    const unique=[...new Map(entries.map(e=>[e.path,e])).values()];return{repository:scope,ref,sha:ref,imported:true,entries:unique,truncated:Boolean(project.repositoryTree?.truncated),hasMore:false,warnings:['Imported source files only; no Git working tree is connected.']};}
   case 'repository-history':return{commits:[],hasMore:false,warnings:['Commit history requires a connected GitHub/GitLab project or a local Git workspace in VS Code.']};
   case 'repository-branches':return{branches:[],warnings:[]};
   case 'revision-resolve':return{sha:ref};
   case 'project-inventory':{
    const data=root.KiCadBrowserData,analysisOnly=message.analysisOnly===true;
    const candidates=analysisOnly?data.sortAnalysisFiles([...project.files,...project.assets.filter(f=>binaryAnalysisFile(f.path))].filter(f=>data.analysisPath(f.path)),message.file):[...project.files,...(options.local?project.assets:[])];
    const capped=analysisOnly&&candidates.length>data.ANALYSIS_INVENTORY_LIMIT;
    const files=(analysisOnly?candidates.slice(0,data.ANALYSIS_INVENTORY_LIMIT):candidates).map(f=>({path:f.path,size:f.size??(typeof f.content==='string'?new TextEncoder().encode(f.content).length:Math.floor(f.base64.length*3/4))}));
    return {files,snapshotRef:ref,warnings:capped?['Saved analysis discovery reached 1000 candidate files; inventory is incomplete.']:[],...(analysisOnly?{truncated:capped||Boolean(project.repositoryTree?.truncated)}:{})};
   }
   case 'project-file':{
    const asset=assets.get(message.file);
    if(asset&&binaryAnalysisFile(asset.path)){
     const limit=message.previewOnly?root.KiCadBrowserData.PREVIEW_BYTE_LIMIT:32*1024*1024;
     if(!asset.diskPath){
      if(Math.floor(asset.base64.length*3/4)-(asset.base64.endsWith('==')?2:asset.base64.endsWith('=')?1:0)>limit)throw Error('Saved simulation file exceeds the read limit.');
      return {path:asset.path,base64:asset.base64,encoding:'base64'};
     }
     if(asset.size>limit)throw Error('Saved simulation file exceeds the read limit.');
     const response=await root.fetch(asset.diskPath);
     if(!response.ok)throw Error('Saved simulation file unavailable.');
     const bytes=new Uint8Array(await response.arrayBuffer());
     if(bytes.length!==asset.size)throw Error('Saved simulation file changed.');
     let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));
     return {path:asset.path,base64:root.btoa(text),encoding:'base64'};
    }
    return message.previewOnly===true?previewSource(message.file):readSource(message.file);
   }
   case 'project':return root.KiCadBrowserData.loadProject(scope,ref,message.file,async(_,__,file)=>source.has(file)?(await readSource(file)).content:null,async(_,__,dir)=>project.files.filter(f=>/(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i.test(f.path)&&f.path.split('/').slice(0,-1).join('/')===dir).map(f=>f.path),project.remote?.provider||'github',async()=>project.files.filter(f=>/(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i.test(f.path)).map(f=>f.path));
   case 'drawing-files':return{files:project.files.filter(f=>drawing(f.path)).map(f=>f.path),warnings:[]};
   case 'project-search-files':if(project.diskBacked&&project.files.reduce((n,f)=>n+f.size,0)>512*1024*1024)throw Error('Whole-project search exceeds the active 512 MiB memory budget. Search the current drawing instead.');return{files:await Promise.all(project.files.filter(f=>drawing(f.path)).map(f=>readSource(f.path))),settings:await Promise.all(project.files.filter(f=>/(?:\.kicad_pro|\.pro)$/i.test(f.path)).map(f=>readSource(f.path))),warnings:[],snapshotRef:ref,totalDrawings:project.files.filter(f=>drawing(f.path)).length};
   case 'pdf-file':case 'repo-asset':if(!pathOK(message.file)||!assets.has(message.file)||!(message.type==='pdf-file'?pdfFile(message.file):modelFile(message.file)))throw Error(message.type==='pdf-file'?'PDF is not in the imported folder.':'Model is not in the imported folder.');{const entry=assets.get(message.file);if(!entry.diskPath)return entry;if(pdfFile(entry.path)&&entry.size>PDF_BYTE_LIMIT)throw Error('PDF exceeds 32 MiB.');const response=await root.fetch(entry.diskPath);if(!response.ok)throw Error('Downloaded asset unavailable.');const bytes=new Uint8Array(await response.arrayBuffer());if(pdfFile(entry.path)&&bytes.length>PDF_BYTE_LIMIT)throw Error('PDF exceeds 32 MiB.');let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return{path:entry.path,base64:root.btoa(text),...(pdfFile(entry.path)?{encoding:'base64'}:{})};}
   case 'repo-model-index':return{paths:[...assets.keys()].filter(modelFile)};
   case 'rule-report':return readSource(message.reportPath);
   case 'github-auth-status':case 'github-device-status':return{configured:false,pending:false};
   case 'review-file-status':return{connected:false};
   case 'github-annotations':return{notes:[],warnings:[options.local?'Local review: notes stay in this browser.':'Android review: comments stay on this device.']};
   case 'comment-mention-users':return{users:[],warnings:[]};
   case 'comment-policy-status':return{allowed:false,reason:options.local?'Local browser: remote publication is unavailable.':'Android app: remote publication is unavailable.'};
   case 'comment-list':read(message.file);return getNotes(message.file);
   case 'comment-save':{
    const note=root.KiCadReviewComments.validateComment(message.comment);if((note.anchor.provider||'github')!==(project.remote?.provider||'github')||note.anchor.provider==='gitlab'&&note.anchor.host!==project.remote?.host||note.anchor.repository!==scope||note.anchor.ref!==ref)throw Error('Comment belongs to another project.');read(note.anchor.file);
    const notes=getNotes(note.anchor.file),index=notes.findIndex(n=>n.id===note.id);
    if(index>=0&&message.expectedUpdatedAt&&notes[index].updatedAt!==message.expectedUpdatedAt)throw Error('Comment changed; reopen before saving.');
    if(index<0){if(notes.length>=2000)throw Error('Local comment limit reached.');notes.push(note);}else notes[index]=note;
    storage.setItem(notesKey(note.anchor.file),JSON.stringify(notes));return note;
   }
   case 'comment-delete':read(message.file);storage.setItem(notesKey(message.file),JSON.stringify(getNotes(message.file).filter(n=>n.id!==message.id)));return{deleted:true};
   default:throw Error('This feature needs the browser extension’s online account integration. Android supports local and imported GitHub projects.');
  }
 };
 return{scope,ref,send:async m=>{try{return{ok:true,result:await dispatch(m)};}catch(e){return{ok:false,error:e.message};}}};
}
root.KiCadLocalProject=root.KiCadAndroidLocal={validate,transport,pathOK,analysisFile,binaryAnalysisFile,fabricationFile,pdfFile,textFile,drawing,textFileByteLimit,PDF_BYTE_LIMIT,ASSET_BYTE_LIMIT};if(typeof module==='object'&&module.exports)module.exports=root.KiCadAndroidLocal;
})(globalThis);
