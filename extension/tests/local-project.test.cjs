const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const local=require('../local-project.js'),MiB=1024*1024;
const project=files=>({files,assets:[]}),text=(name,content)=>({path:name,content}),store={getItem:()=>null,setItem(){}};

test('in-memory PCB accepts large sources and enforces its 256 MiB limit',()=>{
 const content='(kicad_pcb)'+ ' '.repeat(44059775-11),valid=local.validate(project([text('Marble.kicad_pcb',content)]));
 assert.equal(Buffer.byteLength(valid.files[0].content),44059775);
 assert.equal(local.textFileByteLimit('board.kicad_pcb'),256*MiB);
 assert.equal(local.validate(project([text('large.kicad_pcb',' '.repeat(65*MiB))])).files.length,1);
 assert.throws(()=>local.validate(project([text('too-large.kicad_pcb',' '.repeat(256*MiB+1))])),/256 MiB/);
});

test('format limits use UTF-8 bytes and enforce the 512 MiB in-memory project limit',()=>{
 assert.throws(()=>local.validate(project([text('root.sch','é'.repeat(32*MiB+1))])),/64 MiB/);
 assert.throws(()=>local.validate(project([text('root.kicad_sch',' '.repeat(64*MiB+1))])),/64 MiB/);
 assert.throws(()=>local.validate(project([text('root.lib',' '.repeat(64*MiB+1))])),/64 MiB/);
 assert.throws(()=>local.validate(project([text('report.txt',' '.repeat(128*MiB+1))])),/128 MiB/);
 const content=' '.repeat(128*MiB),reports=['a.txt','b.txt','c.txt','d.txt'].map(p=>text(p,content));
 assert.equal(local.validate(project(reports)).files.length,4);
 assert.throws(()=>local.validate(project([...reports,text('e.txt','é')])),/512 MiB/);
});

test('model and PDF byte limits and native disk project bounds are enforced',()=>{
 const diskFile=(name,size,index)=>({path:name,size,diskPath:'/assets/viewer/downloaded/'+'a'.repeat(32)+'/'+index}),base={diskBacked:true,assets:[]};
 assert.equal(local.validate({...base,files:[diskFile('board.kicad_pcb',256*MiB,0)]}).files[0].size,256*MiB);
 assert.throws(()=>local.validate({...base,files:[diskFile('board.kicad_pcb',256*MiB+1,0)]}),/disk project/);
 const files=Array.from({length:4},(_,i)=>diskFile(i+'.kicad_pcb',256*MiB,i));assert.equal(local.validate({...base,files}).files.length,4);
 assert.throws(()=>local.validate({...base,files:[...files,diskFile('extra.kicad_pcb',1,4)]}),/1 GiB/);
 assert.throws(()=>local.validate({...base,files:[],assets:[diskFile('manual.pdf',32*MiB+1,0)]}),/PDF exceeds 32 MiB/);
 const withAsset=(path,base64)=>local.validate({...project([text('board.kicad_pcb','(kicad_pcb)')]),assets:[{path,base64}]});
 const oversizedPdf='A'.repeat(4*Math.ceil(32*MiB/3));
 assert.throws(()=>withAsset('manual.pdf',oversizedPdf),/PDF exceeds 32 MiB/);
 assert.equal(withAsset('manual.pdf',oversizedPdf.slice(1)+'=').assets[0].encoding,'base64');
 const oversizedModel='A'.repeat(4*Math.ceil(128*MiB/3)+4);
 assert.throws(()=>withAsset('part.step',oversizedModel),/Invalid model asset/);
});

test('legacy production transport discovers sheets and binds saved cache library without network',async()=>{
 globalThis.KiCadBrowserData=require('../browser-data.js');
 const content=fs.readFileSync(path.join(__dirname,'fixtures/legacy-vna2/vna2.sch'),'utf8'),library=fs.readFileSync(path.join(__dirname,'fixtures/legacy-vna2/vna2-cache.lib'),'utf8'),value=local.validate(project([text('hw/vna2.sch',content),text('hw/vna2-cache.lib',library),text('hw/vna2.pro','[general]'),text('hw/transmitter.sch','EESchema Schematic File Version 2\n$EndSCHEMATC\n')])),transport=local.transport(value,store,{local:true});
 const reply=await transport.send({type:'project',file:'hw/vna2.sch'});assert.equal(reply.ok,true,reply.error);const root=reply.result.find(f=>f.path==='hw/vna2.sch');assert.equal(root.legacyLibraries[0].path,'hw/vna2-cache.lib');assert.equal(root.legacyLibraries[0].content,library);assert.ok(reply.result.some(f=>f.path==='hw/transmitter.sch'));
 const built=require('../design-diff.js').prepareProject(reply.result);assert.ok(require('../design-model.js').buildProject(reply.result,null,built).objects.length>47);
 const drawings=await transport.send({type:'drawing-files'});assert.deepEqual(drawings.result.files,['hw/vna2.sch','hw/transmitter.sch']);
 const search=await transport.send({type:'project-search-files'});assert.equal(search.result.settings[0].path,'hw/vna2.pro');assert.equal(search.result.totalDrawings,2);
 const inventory=await local.transport(local.validate(project([text('note.txt','é漢')])),store,{local:true}).send({type:'project-inventory'});assert.equal(inventory.result.files[0].size,5);
 assert.equal(local.drawing('hw/vna2-cache.lib'),false);assert.equal(local.drawing('hw/vna2.sch'),true);assert.equal(local.validate(project([text('only.pro','[general]')])).files.length,1);
});

test('local disk preview rejects mismatched metadata and cancels an oversized stream',async t=>{
 require('../browser-data.js');
 const file='sim/test.txt',entry={path:file,size:1,diskPath:'/assets/viewer/downloaded/'+'a'.repeat(32)+'/0'};
 const valid=local.validate({diskBacked:true,files:[entry]});
 const previous=global.fetch;
 t.after(()=>{global.fetch=previous;});
 let cancelled=false;
 global.fetch=async()=>new Response(new ReadableStream({
  start(stream){stream.enqueue(new Uint8Array(512*1024));stream.enqueue(new Uint8Array(1));},
  cancel(){cancelled=true;}
 }));
 const transport=local.transport(valid,store,{local:true});
 const failure=await transport.send({type:'project-file',file,previewOnly:true});
 assert.equal(failure.ok,false);
 assert.match(failure.error,/512 KiB/);
 assert.equal(cancelled,true);
 global.fetch=async()=>new Response('time voltage');
 const {result}=await transport.send({type:'project-file',file,previewOnly:true});
 assert.equal(result.content,'time voltage');
 assert.match(result.snapshotRef,/^[a-f0-9]{40}$/);
});

test('folder and Android snapshots preserve sheet identity when paths differ only by case',async()=>{
 globalThis.KiCadBrowserData=require('../browser-data.js');
 const root='board.kicad_sch';
 const link=path=>'(sheet (property "Sheetfile" "'+path+'"))';
 const files=[text(root,'(kicad_sch '+['PAGES/a.kicad_sch','pages/b.kicad_sch','PAGES/twin.kicad_sch'].map(link).join(' ')+')'),
  ...['Pages/a.kicad_sch','pages/b.kicad_sch','Pages/twin.kicad_sch','pages/twin.kicad_sch'].map(path=>text(path,'(kicad_sch)'))];
 const snapshot=local.validate(project(files));
 for(const options of [{local:true},{}]){
  const reply=await local.transport(snapshot,store,options).send({type:'project',file:root});
  assert.equal(reply.ok,true,reply.error);
  assert.deepEqual(reply.result.map(file=>file.path),[root,'Pages/a.kicad_sch','pages/b.kicad_sch']);
  assert.match(reply.result[0].discoveryWarning,/twin/);
 }
});
