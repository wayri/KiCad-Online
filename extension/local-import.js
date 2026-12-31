/* User-selected local files only. No filesystem paths are fetched by the browser. */
((root)=>{
'use strict';
const local=root.KiCadLocalProject||(typeof require==='function'?require('./local-project.js'):null);
const getAltium=()=>root.KiCadAltiumImporter||(typeof require==='function'?require('./altium-importer.js'):null);
const getOrCad=()=>root.KiCadOrCadAllegroImporter||(typeof require==='function'?require('./orcad-allegro-importer.js'):null);
const getEagle=()=>root.KiCadEagleImport||(typeof require==='function'?require('./eagle-import.js'):null);
const getCloud=()=>root.KiCadCloudImport||(typeof require==='function'?require('./cloud-import.js'):null);
const MAX=512*1024*1024,COUNT=5000;
const gitMetadata=path=>typeof path==='string'&&/(?:^|\/)\.git(?:\/|$)/i.test(path);
function decodeCadText(bytes,path=''){
 try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{}
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<4)throw Error('Source is not UTF-8 text: '+path);
 if(bytes.byteLength%2===0&&((bytes[0]===0xff&&bytes[1]===0xfe)||(bytes[0]===0xfe&&bytes[1]===0xff))&&/\.(?:csv|tsv|txt)$/i.test(path)){
  return new TextDecoder(bytes[0]===0xff?'utf-16le':'utf-16be',{fatal:true}).decode(bytes.subarray(2));
 }
 let ascii=0,cyrillic=0,high=0;
 for(let i=0;i<bytes.byteLength;i++){
  const b=bytes[i];
  if(b===0||(b<32&&b!==9&&b!==10&&b!==13))throw Error('Source is not UTF-8 text: '+path);
  if(b<128)ascii++;else{high++;if(b>=0xc0)cyrillic++;}
 }
 if(ascii/bytes.byteLength<0.5)throw Error('Source is not UTF-8 text: '+path);
 const head=new TextDecoder('latin1').decode(bytes.subarray(0,Math.min(256,bytes.byteLength)));
 if(/\.kicad_(?:sch|pcb|wks|dru)$/i.test(path)&&!/^\s*\((?:kicad_(?:sch|pcb|wks)|version\b|module\b)/i.test(head))throw Error('Source is not UTF-8 text: '+path);
 if(/\.(?:sch|lib|dcm)$/i.test(path)&&!/^(?:EESchema|PCBNEW|#)/i.test(head.trimStart()))throw Error('Source is not UTF-8 text: '+path);
 if(cyrillic>=2&&cyrillic/high>=0.75){try{return new TextDecoder('windows-1251').decode(bytes);}catch{}}
 if(high>=2&&!bytes.some(b=>b===0xb0||b===0xb1||b===0xb5||b===0xd8||b===0xf8)){
  for(const enc of ['gb18030','shift_jis']){
   try{const text=new TextDecoder(enc,{fatal:true}).decode(bytes);if(!text.includes('\uFFFD'))return text;}catch{}
  }
 }
 return new TextDecoder('windows-1252').decode(bytes);
}
async function readFiles(entries,{stripFolder=false}={}){
 if(!Array.isArray(entries))throw Error('Choose 1–2000 files.');
 let items=[];
 for(const item of entries){
  const path=item.path||item.webkitRelativePath||item.name;
  if(gitMetadata(path)||/(?:^|\/)\.kicad-review\.json$/i.test(path))continue;
  if(items.length===COUNT)throw Error('Choose 1–2000 files.');
  items.push({file:item.file||item,path});
 }
 if(!items.length)throw Error('Choose 1–2000 files.');
 if(stripFolder&&items.every(i=>typeof i.path==='string'&&i.path.includes('/')&&i.path.split('/')[0]===items[0].path.split('/')[0]))items=items.map(i=>({...i,path:i.path.split('/').slice(1).join('/')}));
 const altium=getAltium(),orcad=getOrCad(),eagle=getEagle(),selectedPaths=new Set(items.map(item=>item.path));
 let eagleSchematics=0,unsupportedBoards=0;
 const files=[],assets=[],inventory=[],seen=new Set();let total=0,ignored=0,projectName='Local project';
 for(const {file,path}of items){
  if(!local.pathOK(path))throw Error('Invalid local path: '+String(path).slice(0,100));
  if(seen.has(path))throw Error('Duplicate selected path: '+path);seen.add(path);
  const entry={path,type:'blob'};inventory.push(entry);
  const isZip=/\.zip$/i.test(path);
  if(isZip){
   const cloud=getCloud();
   if(cloud&&file.size<=MAX){
    const zbuf=await file.arrayBuffer();
    const zu8=new Uint8Array(zbuf);
    if(cloud.isZipBytes(zu8)){
     const extracted=await cloud.extractZipEntries(zu8);
     for(const ex of extracted){if(items.length<COUNT)items.push(ex);}
     continue;
    }
   }
   ignored++;continue;
  }
  const isBrd=/\.brd$/i.test(path);
  const isBoard=Boolean((eagle||orcad)&&isBrd);
  const isAltium=Boolean(altium?.isAltiumPath?.(path));
  const isOrCad=Boolean(orcad?.isOrCadAllegroPath?.(path));
  const binaryAnalysis=local.binaryAnalysisFile(path);
  const isOptionalAsset=/\.(step|stp|wrl|vrml|glb|pdf)$/i.test(path);
  // Keep every selected filename in the tree without reading unsupported bytes.
  if(!isBoard&&!isAltium&&!isOrCad&&!binaryAnalysis&&!local.textFile(path)&&!isOptionalAsset){ignored++;continue;}
  const perFileLimit=local.pdfFile(path)?local.PDF_BYTE_LIMIT:isBoard?256*1024*1024:isAltium?(altium.isAltiumBoard(path)?256*1024*1024:64*1024*1024):isOrCad?(orcad.isAllegroBoardPath(path)?256*1024*1024:64*1024*1024):(local.textFile(path)?local.textFileByteLimit(path):local.ASSET_BYTE_LIMIT);
  if(!Number.isSafeInteger(file.size)||file.size<0)throw Error('Invalid file size: '+path);
  if(file.size>perFileLimit||total+file.size>MAX){
   // Never abort an entire KiCad/Altium/Allegro folder because of a giant optional STEP/PDF asset.
   if(isOptionalAsset){ignored++;continue;}
   throw Error('Local imports allow 256 MiB per PCB, 64 MiB per schematic/library, 128 MiB per other file and 512 MiB per project.');
  }
  total+=file.size;
  const buffer=await file.arrayBuffer();if(buffer.byteLength!==file.size)throw Error('File changed while importing: '+path);
  const bytes=new Uint8Array(buffer);
  if(isBoard){
   if(orcad?.isAllegroBoard?.(path,bytes)){
    const converted=orcad.convertAllegroBoard(bytes,path,{preservePaths:true});
    entry.path=converted.path;
    if(projectName==='Local project')projectName='OrCAD / Allegro project (Experimental)';
    files.push({path:converted.path,content:converted.content});
   }else{
    const source=new TextDecoder().decode(bytes);
    if(!eagle?.isXmlDrawing(source)){unsupportedBoards++;ignored++;continue;}
    let xml;try{xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Save the EAGLE board as UTF-8 XML before importing it.');}
    const converted=eagle.convertBoard(xml,path);
    if(selectedPaths.has(converted.path))throw Error('EAGLE preview path conflicts with a selected file: '+converted.path);
    entry.path=converted.path;
    files.push(converted);
   }
  }else if(isAltium){
   if(altium.isAltiumSchematic(path)){const converted=altium.convertSchDoc(bytes,path,{preservePaths:true});files.push({path:converted.path,content:converted.content});}
   else if(altium.isAltiumBoard(path)){const converted=altium.convertPcbDoc(bytes,path,{preservePaths:true});files.push({path:converted.path,content:converted.content});}
   else{const content=new TextDecoder('utf-8').decode(bytes);const parsed=altium.parsePrjPcb(content,path);if(parsed?.name&&projectName==='Local project')projectName=parsed.name+' (Experimental · Altium)';files.push({path,content});}
  }else if(isOrCad){
   if(orcad.isOrCadSchematic(path)){const converted=orcad.convertDsn(bytes,path,{preservePaths:true});entry.path=converted.path;files.push({path:converted.path,content:converted.content});if(Array.isArray(converted.extraFiles))for(const ef of converted.extraFiles){if(!seen.has(ef.path)){seen.add(ef.path);files.push({path:ef.path,content:ef.content});inventory.push({path:ef.path,type:'blob'});}}}
   else if(orcad.isAllegroBoardPath(path)){const converted=orcad.convertAllegroBoard(bytes,path,{preservePaths:true});entry.path=converted.path;files.push({path:converted.path,content:converted.content});}
   else{const content=new TextDecoder('utf-8').decode(bytes);const parsed=orcad.parseOpj(content,path);if(parsed?.name&&projectName==='Local project')projectName=parsed.name+' (Experimental · OrCAD)';files.push({path,content});}
  }else if(!binaryAnalysis&&local.textFile(path)){
   const content=decodeCadText(bytes,path);
   if(/\.sch$/i.test(path)&&eagle?.isXmlDrawing(content)){eagleSchematics++;ignored++;continue;}
   files.push({path,content});
  }else {let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));assets.push({path,base64:root.btoa(text)});}
 }
 if(projectName==='Local project'&&files.some(f=>/\.(?:prjpcb|schdoc|pcbdoc)$/i.test(f.path)))projectName='Altium project (Experimental)';
 if(projectName==='Local project'&&files.some(f=>/\.(?:opj|dsn|edf|alg|mcm)$/i.test(f.path)))projectName='OrCAD / Allegro project (Experimental)';
 if(!files.length&&!assets.length){
  if(eagleSchematics)throw Error('EAGLE schematic preview is unavailable. Import the XML board or open a KiCad conversion of the schematic.');
  if(unsupportedBoards)throw Error('Choose an EAGLE 6 or later XML board (.brd).');
  if(items.some(item=>/\.(?:lpp|lppz)$/i.test(item.path)))throw Error('Open Gerber and Excellon files or a PDF exported from LibrePCB.');
  if(items.some(item=>/\.(?:dxf|dwg)$/i.test(item.path)))throw Error('Open a PDF exported from LibreCAD to review this drawing.');
 }
 const project=local.validate({id:'imported',name:projectName,files,assets,repositoryTree:{entries:inventory,truncated:false}});return{project,ignored};
}
async function dropped(data){
 const entries=[...(data.items||[])].filter(i=>i.kind==='file').map(i=>i.webkitGetAsEntry?.()).filter(Boolean);
 if(!entries.length)return readFiles([...(data.files||[])],{stripFolder:true});
 const files=[];let visited=0;
 async function walk(entry,prefix=''){
  if(gitMetadata(entry.name))return;
  if(++visited>4000)throw Error('Dropped folder exceeds 4000 entries. Choose a smaller project.');
  const path=prefix+entry.name;if(!local.pathOK(path))throw Error('Invalid dropped path.');
  if(entry.isFile){const file=await new Promise((ok,no)=>entry.file(ok,no));files.push({path,file});if(files.length>COUNT)throw Error('Dropped project exceeds 2000 files.');}
  else if(entry.isDirectory){const reader=entry.createReader();for(;;){const batch=await new Promise((ok,no)=>reader.readEntries(ok,no));if(!batch.length)break;for(const child of batch)await walk(child,path+'/');}}
 }
 for(const entry of entries)await walk(entry);return readFiles(files,{stripFolder:entries.length===1&&entries[0].isDirectory});
}
async function identify(value){
 const project=local.validate(value),crypto=root.crypto||(typeof require==='function'?require('node:crypto').webcrypto:null);
 const material=JSON.stringify([...project.files.map(f=>[f.path,f.content]),...project.assets.map(f=>[f.path,f.base64])].sort((a,b)=>a[0].localeCompare(b[0])));
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(material)),hash=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
 return{project:{...project,id:hash.slice(0,32)},ref:hash.slice(0,40)};
}
const api={readFiles,dropped,identify,decodeCadText};root.KiCadLocalImport=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
