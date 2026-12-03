/* User-selected local files only. No filesystem paths are fetched by the browser. */
((root)=>{
'use strict';
const local=root.KiCadLocalProject||(typeof require==='function'?require('./local-project.js'):null);
const getAltium=()=>root.KiCadAltiumImporter||(typeof require==='function'?require('./altium-importer.js'):null);
const getEagle=()=>root.KiCadEagleImport||(typeof require==='function'?require('./eagle-import.js'):null);
const MAX=96*1024*1024,COUNT=2000;
const gitMetadata=path=>typeof path==='string'&&/(?:^|\/)\.git(?:\/|$)/i.test(path);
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
 const altium=getAltium(),eagle=getEagle(),selectedPaths=new Set(items.map(item=>item.path));
 let eagleSchematics=0,unsupportedBoards=0;
 const files=[],assets=[],inventory=[],seen=new Set();let total=0,ignored=0,projectName='Local project';
 for(const {file,path}of items){
  if(!local.pathOK(path))throw Error('Invalid local path: '+String(path).slice(0,100));
  if(seen.has(path))throw Error('Duplicate selected path: '+path);seen.add(path);
  const entry={path,type:'blob'};inventory.push(entry);
  const isBoard=Boolean(eagle&&/\.brd$/i.test(path));
  const isAltium=Boolean(altium?.isAltiumPath?.(path));
  const binaryAnalysis=local.binaryAnalysisFile(path);
  // Keep every selected filename in the tree without reading unsupported bytes.
  if(!isBoard&&!isAltium&&!binaryAnalysis&&!local.textFile(path)&&! /\.(step|stp|wrl|vrml|glb|pdf)$/i.test(path)){ignored++;continue;}
  const perFileLimit=isBoard?16*1024*1024:isAltium?(altium.isAltiumBoard(path)?64*1024*1024:16*1024*1024):(local.textFile(path)?local.textFileByteLimit(path):32*1024*1024);
  if(!Number.isSafeInteger(file.size)||file.size<0||file.size>perFileLimit||(total+=file.size)>MAX)throw Error('Local imports allow 64 MiB per PCB, 8 MiB per schematic/library, 32 MiB per other file and 96 MiB per project.');
  const buffer=await file.arrayBuffer();if(buffer.byteLength!==file.size)throw Error('File changed while importing: '+path);
  const bytes=new Uint8Array(buffer);
  if(isBoard){
   const source=new TextDecoder().decode(bytes);
   if(!eagle.isXmlDrawing(source)){unsupportedBoards++;ignored++;continue;}
   let xml;try{xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Save the EAGLE board as UTF-8 XML before importing it.');}
   const converted=eagle.convertBoard(xml,path);
   if(selectedPaths.has(converted.path))throw Error('EAGLE preview path conflicts with a selected file: '+converted.path);
   entry.path=converted.path;
   files.push(converted);
  }else if(isAltium){
   if(altium.isAltiumSchematic(path)){const converted=altium.convertSchDoc(bytes,path,{preservePaths:true});files.push({path:converted.path,content:converted.content});}
   else if(altium.isAltiumBoard(path)){const converted=altium.convertPcbDoc(bytes,path,{preservePaths:true});files.push({path:converted.path,content:converted.content});}
   else{const content=new TextDecoder('utf-8').decode(bytes);const parsed=altium.parsePrjPcb(content,path);if(parsed?.name&&projectName==='Local project')projectName=parsed.name+' (Experimental · Altium)';files.push({path,content});}
  }else if(!binaryAnalysis&&local.textFile(path)){
   let content;try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw Error('Source is not UTF-8 text: '+path);}
   if(/\.sch$/i.test(path)&&eagle?.isXmlDrawing(content)){eagleSchematics++;ignored++;continue;}
   files.push({path,content});
  }else {let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));assets.push({path,base64:root.btoa(text)});}
 }
 if(projectName==='Local project'&&files.some(f=>/\.(?:prjpcb|schdoc|pcbdoc)$/i.test(f.path)))projectName='Altium project (Experimental)';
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
const api={readFiles,dropped,identify};root.KiCadLocalImport=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
