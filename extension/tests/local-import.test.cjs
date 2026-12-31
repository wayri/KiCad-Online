const test=require('node:test'),assert=require('node:assert/strict'),api=require('../local-import.js'),local=require('../local-project.js');
const file=(name,text)=>({name,size:Buffer.byteLength(text),arrayBuffer:async()=>Uint8Array.from(Buffer.from(text)).buffer});
test('selected folder keeps hierarchy/model paths and imports only supported inert files',async()=>{
 const result=await api.readFiles([{path:'project/root.kicad_sch',file:file('root.kicad_sch','(kicad_sch)')},{path:'project/child/power.kicad_sch',file:file('power.kicad_sch','(kicad_sch)')},{path:'project/models/part.wrl',file:file('part.wrl','#VRML')},{path:'project/readme.md',file:file('readme.md','ignore')}],{stripFolder:true});
 assert.deepEqual(result.project.files.map(f=>f.path),['root.kicad_sch','child/power.kicad_sch']);assert.equal(result.project.assets[0].path,'models/part.wrl');assert.equal(Buffer.from(result.project.assets[0].base64,'base64').toString(),'#VRML');assert.equal(result.ignored,1);
});
test('local import rejects unsafe paths, collisions, oversized and non-UTF8 sources before install',async()=>{
 for(const path of ['../root.kicad_sch','/root.kicad_sch','C:/root.kicad_sch'])await assert.rejects(api.readFiles([{path,file:file('x','(kicad_sch)')}]),/Invalid local path/);
 await assert.rejects(api.readFiles([file('root.kicad_sch','a'),file('root.kicad_sch','b')]),/Duplicate/);
 let read=false;await assert.rejects(api.readFiles([{name:'board.kicad_pcb',size:256*1024*1024+1,arrayBuffer:async()=>{read=true;}}]),/256 MiB/);assert.equal(read,false);
 await assert.rejects(api.readFiles([{name:'root.kicad_sch',size:1,arrayBuffer:async()=>Uint8Array.of(255).buffer}]),/UTF-8/);
 await assert.rejects(api.readFiles([{name:'root.kicad_sch',size:3,arrayBuffer:async()=>Uint8Array.of(1).buffer}]),/changed/);
 await assert.rejects(api.readFiles([file('README.md','not a design')]),/Choose a KiCad/);
});
test('source scope fingerprints are stable for file ordering and change with saved contents',async()=>{
 const {project}=await api.readFiles([file('root.kicad_sch','(kicad_sch)'),file('board.kicad_pcb','(kicad_pcb)')]);const a=await api.identify(project),b=await api.identify({...project,files:[...project.files].reverse()});assert.equal(a.ref,b.ref);
 const c=await api.identify({...project,files:project.files.map(f=>({...f,content:f.content+' '}))});assert.notEqual(a.ref,c.ref);
 const storage={getItem:()=>null,setItem(){}};const transport=local.transport(a.project,storage,{local:true,ref:a.ref});assert.equal(transport.scope,'local/'+a.project.id);assert.equal(transport.ref,a.ref);
 assert.equal((await transport.send({type:'project-file',repository:transport.scope,ref:c.ref,file:'root.kicad_sch'})).ok,false);
 assert.equal((await transport.send({type:'github-publish-comment',repository:transport.scope,ref:a.ref})).ok,false);
});
test('shared comment file does not affect the imported design or its revision',async()=>{
 const drawing=file('root.kicad_sch','(kicad_sch)');
 const a=await api.identify((await api.readFiles([drawing])).project);
 const b=await api.identify((await api.readFiles([drawing,file('.kicad-review.json','new comments')])).project);
 const c=await api.identify({...a.project,files:[...a.project.files,{path:'.kicad-review.json',content:'different comments'}]});
 assert.deepEqual([b.ref,c.ref],[a.ref,a.ref]);
 assert.deepEqual(c.project.files,a.project.files);
});
test('folder drop consumes paginated directory entries and normalizes a single folder root',async()=>{
 const leaf=(name,text)=>({name,isFile:true,file:ok=>ok(file(name,text))});let reads=0;const directory={name:'project',isDirectory:true,createReader:()=>({readEntries:ok=>ok(++reads===1?[leaf('root.kicad_sch','(kicad_sch)')]:reads===2?[leaf('board.kicad_pcb','(kicad_pcb)')]:[])})};
 const result=await api.dropped({items:[{kind:'file',webkitGetAsEntry:()=>directory}]});assert.equal(reads,3);assert.deepEqual(result.project.files.map(f=>f.path),['root.kicad_sch','board.kicad_pcb']);
 const plain=await api.dropped({files:[file('root.kicad_sch','(kicad_sch)')]});assert.equal(plain.project.files[0].path,'root.kicad_sch');
});

test('other file inventory preserves nested paths without reading unsupported bytes',async()=>{
 let reads=0;const metadata={name:'firmware.bin',size:500000000,arrayBuffer:async()=>{reads++;throw Error('must not read');}};
 const result=await api.readFiles([{path:'demo/board.kicad_pcb',file:file('board.kicad_pcb','(kicad_pcb)')},{path:'demo/docs/README.md',file:file('README.md','inert')},{path:'demo/firmware/firmware.bin',file:metadata}],{stripFolder:true});
 assert.equal(reads,0);assert.deepEqual(result.project.repositoryTree.entries.map(e=>e.path),['board.kicad_pcb','docs/README.md','firmware/firmware.bin']);assert.equal(result.project.files.length,1);
 const transport=local.transport(result.project,{getItem:()=>null,setItem(){}},{local:true});assert.equal((await transport.send({type:'project-file',file:'firmware/firmware.bin'})).ok,false);
 await assert.rejects(api.readFiles([{path:'x.md',file:metadata},{path:'x.md',file:metadata}]),/Duplicate/);
});

test('real file selection imports a PCB above32MiB using its format budget and legacy sources',async()=>{
 const content='(kicad_pcb)'+ ' '.repeat(33*1024*1024),result=await api.readFiles([file('large.kicad_pcb',content),file('root.sch','EESchema Schematic File Version 2\n$EndSCHEMATC'),file('root.pro','[general]'),file('root-cache.lib','EESchema-LIBRARY Version 2.4')]);
 assert.equal(result.project.files[0].content,content);assert.equal(result.project.files.length,4);assert.equal(result.ignored,0);
 for(const [name,size]of [['small.sch',64*1024*1024+1]]){let read=false;await assert.rejects(api.readFiles([{name,size,arrayBuffer:async()=>{read=true;}}]),/MiB/);assert.equal(read,false);}
 // Oversized optional assets (STEP/PDF) are skipped gracefully instead of aborting the whole project
 const oversizedAssets=[['giant.step',200*1024*1024],['giant.pdf',32*1024*1024+1]].map(([name,size])=>({
  name,size,arrayBuffer:async()=>{throw Error('should skip oversized optional asset');}
 }));
 const withBigAssets=await api.readFiles([file('board.kicad_pcb','(kicad_pcb)'),...oversizedAssets]);
 assert.equal(withBigAssets.project.files.length,1);assert.equal(withBigAssets.ignored,2);
});

test('folder opening excludes Git internals without reading or counting them against the project', async()=>{
 const board=file('root.kicad_sch','(kicad_sch)');
 const internals=Array.from({length:2100},(_,index)=>({path:'clone/.git/objects/'+index,file:{arrayBuffer(){throw Error('must not read Git metadata');}}}));
 const result=await api.readFiles([...internals,{path:'clone/root.kicad_sch',file:board}],{stripFolder:true});
 assert.deepEqual(result.project.repositoryTree.entries,[{path:'root.kicad_sch',type:'blob'}]);
 let page=0;
 const directory={name:'clone',isDirectory:true,createReader:()=>({readEntries:ok=>ok(page++?[]:[
  {name:'.git',isDirectory:true,createReader(){throw Error('must not traverse Git metadata');}},
  {name:'root.kicad_sch',isFile:true,file:ok=>ok(board)}
 ])})};
 const drop=await api.dropped({items:[{kind:'file',webkitGetAsEntry:()=>directory}]});
 assert.equal(drop.project.files[0].path,'root.kicad_sch');
});

test('local EAGLE import creates a PCB preview with net-linked pads, routed arcs and omitted-pour notice',async()=>{
 const {parse}=require('../design-diff.js'),{build}=require('../pcb-renderer.js');
 const eagle=require('../eagle-import.js');
 const xml='<?xml version="1.0" encoding="utf-8"?><!DOCTYPE eagle SYSTEM "eagle.dtd"><eagle version="7.7"/>';
 const node=(localName,attrs={},children=[])=>({localName,children,getAttribute:key=>Object.hasOwn(attrs,key)?String(attrs[key]):null});
 const pkg=node('package',{name:'P'},[node('smd',{name:'1',x:2,y:1,dx:1,dy:0.5,layer:1,rot:'R0'})]);
 const libs=node('libraries',{},[node('library',{name:'Lib'},[node('packages',{},[pkg])])]);
 const elements=node('elements',{},[
  node('element',{name:'U1',library:'Lib',package:'P',x:10,y:20,rot:'R90',value:'& "test"'}),
  node('element',{name:'U2',library:'Lib',package:'P',x:30,y:40,rot:'MR90',value:'Back'})
 ]);
 const plain=node('plain',{},[node('wire',{x1:0,y1:0,x2:20,y2:0,width:0,layer:20})]);
 const signal=node('signal',{name:'SENSE'},[node('contactref',{element:'U1',pad:'1'}),
  node('wire',{x1:9,y1:22,x2:12,y2:22,width:0.3,layer:1,curve:90}),node('polygon')]);
 const documentElement=node('eagle',{version:'7.7'},[node('drawing',{},[node('board',{},[libs,elements,plain,node('signals',{},[signal])])])]);
 const parseXml=source=>{
  assert.doesNotMatch(source,/DOCTYPE/);
  return {documentElement};
 };
 const converted=eagle.convertBoard(xml,'hardware/Board.brd',parseXml);
 assert.equal(converted.path,'hardware/Board.eagle.kicad_pcb');
 const design=build(parse(converted.content),converted.path);
 const pad=design.primitives.find(item=>item.kind==='pad'&&item.layer==='F.Cu');
 assert.deepEqual(pad.padCenter,{x:9,y:-22});
 assert.equal(pad.netName,'SENSE');
 assert.deepEqual(design.primitives.find(item=>item.kind==='pad'&&item.layer==='B.Cu').padCenter,{x:31,y:-42});
 assert.ok(design.primitives.some(item=>item.layer==='Edge.Cuts'));
 assert.match(converted.content,/\(arc \(start 9 -22\)\(mid 10.5 -21.37867966\)\(end 12 -22\)/);
 assert.match(design.page.comments[0],/Omitted copper pours/);
 assert.throws(()=>eagle.convertBoard('<?xml version="1.0"?><!DOCTYPE eagle [<!ENTITY file SYSTEM "file:///etc/passwd">]><eagle/>','unsafe.brd',()=>assert.fail('must reject before parsing')),/entity declaration/);
 const previous=globalThis.DOMParser;
 globalThis.DOMParser=class { parseFromString(source,mime){assert.equal(mime,'application/xml');return parseXml(source);} };
 try{
  const result=await api.readFiles([file('Board.brd',xml),file('Board.sch',xml)]);
  assert.equal(result.ignored,1);assert.deepEqual(result.project.files.map(item=>item.path),['Board.eagle.kicad_pcb']);
  assert.equal(result.project.repositoryTree.entries[0].path,'Board.eagle.kicad_pcb');
  await assert.rejects(api.readFiles([file('Board.brd',xml),file('Board.eagle.kicad_pcb','(kicad_pcb)')]),/conflicts/);
  await assert.rejects(api.readFiles([file('Board.sch',xml)]),/schematic preview is unavailable/);
 }finally{if(previous)globalThis.DOMParser=previous;else delete globalThis.DOMParser;}
});

test('a local project transports original binary waveform bytes through the Simulation inventory',async()=>{
 require('../browser-data.js');
 const data=require('../analysis-data.js');
 const bytes=Buffer.concat([Buffer.from('Title: saved\nPlotname: Transient Analysis\nFlags: real\nNo. Variables: 2\nNo. Points: 1\nVariables:\n0 time time\n1 v(OUT) voltage\nBinary:\n'),Buffer.alloc(16)]);
 bytes.writeDoubleLE(3.3,bytes.length-8);
 const {project}=await api.readFiles([file('root.kicad_sch','(kicad_sch)'),file('waveform.qraw',bytes)]);
 const transport=local.transport(project,{getItem:()=>null,setItem(){}},{local:true});
 const scope={repository:transport.scope,ref:transport.ref};
 const inventory=await transport.send({...scope,type:'project-inventory',file:'root.kicad_sch',analysisOnly:true});
 assert.ok(inventory.result.files.some(item=>item.path==='waveform.qraw'));
 const read=await transport.send({...scope,type:'project-file',file:'waveform.qraw',analysisBytes:true});
 assert.equal(read.ok,true);
 const original=data.projectContent(read.result);
 assert.deepEqual(Buffer.from(original),bytes);
 assert.equal(data.parse('waveform.qraw',original).plots[0].series[0].points[0].y,3.3);
 const model=await transport.send({...scope,type:'repo-asset',file:'waveform.qraw'});
 assert.equal(model.ok,false);
});

test('legacy non-UTF8 CAD text files decode Windows-1251, Windows-1252 and UTF-16LE while binary garbage still fails',async()=>{
 const cp1252=Uint8Array.from([...Buffer.from('(kicad_sch (title_block (comment 1 "10'),'µ'.charCodeAt(0),...Buffer.from('F '),'±'.charCodeAt(0),...Buffer.from('5%")))')]);
 const cp1251=Uint8Array.from([...Buffer.from('(kicad_pcb (comment "'),0xca,0xee,0xed,0xe4,0xe5,0xed,0xf1,0xe0,0xf2,0xee,0xf0,...Buffer.from('"))')]);
 const utf16Csv=Uint8Array.from([0xff,0xfe,...Buffer.from('Ref,Value\r\nC1,10µF\r\n','utf16le')]);
 const imported=await api.readFiles([
  {name:'legacy_west.kicad_sch',size:cp1252.byteLength,arrayBuffer:async()=>cp1252.buffer},
  {name:'legacy_ru.kicad_pcb',size:cp1251.byteLength,arrayBuffer:async()=>cp1251.buffer},
  {name:'bom_excel.csv',size:utf16Csv.byteLength,arrayBuffer:async()=>utf16Csv.buffer}
 ]);
 assert.match(imported.project.files[0].content,/10µF ±5%/);
 assert.match(imported.project.files[1].content,/Конденсатор/);
 assert.match(imported.project.files[2].content,/10µF/);
 const binaryWithNul=Uint8Array.from([0x28,0x6b,0x69,0x00,0xff,0xfe]);
 await assert.rejects(api.readFiles([{name:'corrupt.kicad_sch',size:binaryWithNul.byteLength,arrayBuffer:async()=>binaryWithNul.buffer}]),/UTF-8/);
});
