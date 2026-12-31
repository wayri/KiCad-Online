/* Read-only snapshots of public Google Drive project files. */
((root)=>{
 'use strict';
 const origin='https://www.googleapis.com',api=origin+'/drive/v3/files';
 const idPattern=/^[A-Za-z0-9_-]{1,200}$/;
 const folderMime='application/vnd.google-apps.folder';
 const maxItems=2000,maxFolders=250,maxPages=450,maxBytes=96*1024*1024;
 const metaLimit=2*1024*1024;
 const isKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{20,128}$/.test(value);
 const idValid=value=>typeof value==='string'&&idPattern.test(value);

 function parse(value){
  if(typeof value!=='string'||value.length>1000)return null;
  let url;try{url=new URL(value);}catch{return null;}
  if(url.origin!=='https://drive.google.com'||url.username||url.password)return null;
  const match=/^\/(?:drive\/(?:u\/\d+\/)?folders|file\/d)\/([A-Za-z0-9_-]+)(?:\/(?:view|edit|preview))?\/?$/.exec(url.pathname);
  const fileId=match?.[1]??(url.pathname==='/open'?url.searchParams.get('id'):null);
  const keys=url.searchParams.getAll('resourcekey');
  if(!idValid(fileId)||keys.length>1||keys.length===1&&!idValid(keys[0]))return null;
  return {origin,id:fileId,resourceKey:keys[0]||null};
 }

 async function readBytes(response,limit){
  if(!response.ok){
   await response.body?.cancel();
   throw Error([401,403,404].includes(response.status)
    ?'Drive could not read this item. Check public sharing, download access, and that your API key has the Drive API enabled.'
    :'Google Drive returned HTTP '+response.status+'.');
  }
  if(Number(response.headers.get('content-length'))>limit||!response.body?.getReader){
   await response.body?.cancel();
   throw Error('Google Drive response exceeds the project limit or cannot be streamed.');
  }
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{
   while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>limit)throw Error('Google Drive response exceeds the project limit.');
    chunks.push(value);
   }
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
  const out=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){out.set(chunk,offset);offset+=chunk.byteLength;}
  return out;
 }

 async function load(source,{key,fetch=root.fetch,importFiles=root.KiCadLocalImport?.readFiles}={}){
  if(!source||!idValid(source.id)||(source.resourceKey!=null&&!idValid(source.resourceKey)))throw Error('Use a public Google Drive file or folder link.');
  if(!isKey(key))throw Error('Enter an API key for a Google Cloud project with the Drive API enabled.');
  const local=root.KiCadLocalProject||(typeof require==='function'?require('./local-project.js'):null);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
  const fields='id,name,mimeType,size,resourceKey,sha256Checksum';
  let pages=0,total=0,visited=0;
  const entries=[],names=new Set(),items=new Set();
  const supported=path=>local.textFile(path)||local.binaryAnalysisFile(path)||/\.(step|stp|wrl|vrml|glb|pdf|brd|alg|mcm|dsn|edf|opj)$/i.test(path);
  async function bytes(path,params,item,limit){
   const url=new URL(api+path);url.search=new URLSearchParams(params);
   const headers={'X-Goog-Api-Key':key};
   if(item.resourceKey)headers['X-Goog-Drive-Resource-Keys']=item.id+'/'+item.resourceKey;
   let response;
   try{response=await fetch(url.href,{headers,credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal});}
   catch(error){if(error?.code==='MANAGED_POLICY')throw error;throw Error(controller.signal.aborted?'Google Drive import timed out. Try a smaller project folder.':'Could not reach the Google Drive API.');}
   return readBytes(response,limit);
  }
  async function json(path,params,item){
   try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bytes(path,params,item,metaLimit)));}
   catch(error){if(error instanceof SyntaxError||error.name==='TypeError')throw Error('Google Drive returned an invalid file listing.');throw error;}
  }
  function append(item,prefix){
   if(!idValid(item?.id)||typeof item.mimeType!=='string'||typeof item.name!=='string'||
      item.name.includes('/')||!local.pathOK(item.name)||!local.pathOK(prefix+item.name)||
      item.resourceKey!=null&&!idValid(item.resourceKey))throw Error('Google Drive returned an invalid project entry.');
   const path=prefix+item.name;
   if(names.has(path)||items.has(item.id))throw Error('Google Drive contains duplicate paths or items. Use a folder with unique names.');
   names.add(path);items.add(item.id);
   if(names.size>maxItems)throw Error('Google Drive import supports up to 2000 items. Choose a smaller project folder.');
   return {item,path};
  }
  async function inventory(item,initialFolder){
   const queue=[{item,prefix:''}];
   if(!initialFolder){entries.push(append(item,''));return;}
   items.add(item.id);
   for(let i=0;i<queue.length;i++){
    if(++visited>maxFolders)throw Error('Google Drive import supports up to 250 folders. Choose a smaller project folder.');
    const {item:parent,prefix}=queue[i],tokens=new Set();
    let token;
    do{
     if(++pages>maxPages)throw Error('Google Drive listing reached its page limit.');
     const result=await json('',{q:"'"+parent.id+"' in parents and trashed = false",fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:'100',
      supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(token?{pageToken:token}:{})},parent);
     if(!Array.isArray(result?.files)||result.incompleteSearch===true)throw Error('Google Drive returned an incomplete folder listing.');
     for(const child of result.files){
      const entry=append(child,prefix);
      if(child.mimeType===folderMime)queue.push({item:child,prefix:entry.path+'/'});
      else if(!child.mimeType.startsWith('application/vnd.google-apps.')&&supported(entry.path))entries.push(entry);
     }
     token=result.nextPageToken;
     if(token&&(typeof token!=='string'||token.length>2048||tokens.has(token)))throw Error('Google Drive returned invalid pagination.');
     if(token)tokens.add(token);
    }while(token);
   }
  }

  try{
   const metadata=await json('/'+source.id,{fields,supportsAllDrives:'true'},source);
   if(metadata?.id!==source.id)throw Error('Google Drive returned a different source.');
   const item={...metadata,resourceKey:metadata.resourceKey||source.resourceKey};
   if(item.resourceKey!=null&&!idValid(item.resourceKey))throw Error('Google Drive returned an invalid resource key.');
   const folder=item.mimeType===folderMime;
   await inventory(item,folder);
   const files=entries.filter(entry=>supported(entry.path)&&!entry.item.mimeType.startsWith('application/vnd.google-apps.'));
   if(!files.length)throw Error('The Google Drive link has no supported KiCad project files.');
   for(const entry of files){
    const limit=local.textFile(entry.path)?local.textFileByteLimit(entry.path):32*1024*1024;
    const size=typeof entry.item.size==='string'&&/^\d+$/.test(entry.item.size)?Number(entry.item.size):NaN;
    if(!Number.isSafeInteger(size)||size>limit||(total+=size)>maxBytes)throw Error('Google Drive project exceeds the import size limit, or a file has no saved size.');
    entry.size=size;
   }
   const result=await importFiles(files.map(({item,path,size})=>({path,file:{size,async arrayBuffer(){
    const data=await bytes('/'+item.id,{alt:'media',supportsAllDrives:'true'},item,size);
    if(typeof item.sha256Checksum==='string'&&/^[a-f0-9]{64}$/i.test(item.sha256Checksum)){
     const digest=await root.crypto.subtle.digest('SHA-256',data);
     const hex=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
     if(hex!==item.sha256Checksum.toLowerCase())throw Error('A Google Drive file changed during import. Open the folder again.');
    }
    return data.buffer;
   }}})));
   if(typeof item.name==='string'&&item.name)result.project.name=item.name.slice(0,200);
   return result;
  }finally{clearTimeout(timer);}
 }

 const apiModule={origin,parse,load};
 root.KiCadDriveSnapshot=apiModule;
 if(typeof module==='object'&&module.exports)module.exports=apiModule;
})(globalThis);
