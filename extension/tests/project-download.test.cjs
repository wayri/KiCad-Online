const test=require('node:test'),assert=require('node:assert/strict');
const api=require('../project-download.js');
test('inventory refuses partial or unpinned listings and unsafe paths',()=>{
 const result=api.inventory({files:[{path:'b.kicad_pcb'},'a.kicad_sch','a.kicad_sch'],snapshotRef:'abc',warnings:[]});
 assert.deepEqual(result,{paths:['a.kicad_sch','b.kicad_pcb'],ref:'abc'});
 for(const value of [null,{files:[]},{files:[],snapshotRef:'abc',warnings:['truncated']},...['../bad','/bad','x\\bad','C:/x','x//y'].map(path=>({files:[path],snapshotRef:'abc'}))])assert.throws(()=>api.inventory(value));
});
test('source fetching preserves exact text and fails closed on missing, oversized or cancelled data',async()=>{
 const calls=[],saved=await api.sources(['a','b'],async path=>{calls.push(path);return {content:path+' Ω\r\n'};});assert.deepEqual(calls,['a','b']);assert.equal(saved[1].content,'b Ω\r\n');
 await assert.rejects(api.sources([],()=>{}),/Select/);
 await assert.rejects(api.sources(['x'],async()=>({})),/unavailable/);
 await assert.rejects(api.sources(['x'],async()=>({content:'x'.repeat(8*1024*1024+1)})),/exceeds/);
 let read=false;await assert.rejects(api.sources(['x'],async()=>{read=true;},()=>false),/cancelled/);assert.equal(read,false);
});
function harness(read,options={}){
 const nodes=[],downloads=[],requests=[];
 class Node{
  constructor(tag,text){this.tag=tag;this.textContent=text||'';this.children=[];this.handlers={};this.isConnected=true;this.value='';}
  append(...nodes){for(const n of nodes){this.children.push(n);if(this.tag==='select'&&!this.value)this.value=n.value;}}
  setAttribute(k,v){this[k]=v;}addEventListener(k,fn){this.handlers[k]=fn;}
  showModal(){this.open=true;}close(){this.open=false;this.handlers.close?.();}remove(){this.isConnected=false;}
  replaceChildren(){this.children=[];}
  querySelectorAll(){return this.children.flatMap(n=>n.children).filter(n=>n.tag==='input'&&n.checked);}
  click(){if(this.tag==='a')downloads.push({href:this.href,download:this.download});else return this.onclick?.();}
 }
 const doc={createElement(tag){const n=new Node(tag);nodes.push(n);return n;},createTextNode:text=>new Node('#text',text),querySelector:()=>null,body:new Node('body')};
 global.document=doc;global.KiCadRevisionActions={archiveURL:(scope,sha)=>'https://example.test/'+sha+'.zip'};
 const dialog=api.open({scope:{repository:'a/b',ref:'main',file:'a.kicad_sch'},remote:true,request:async(type,args)=>{requests.push({type,args});if(type==='project-file')return {content:read?read(args.file):'(source)'};return {files:['a.kicad_sch','sub/b.kicad_sch','board.kicad_pcb'],snapshotRef:'f'.repeat(40),warnings:[]};},onBom(){},focus(){},...options});
 return {nodes,downloads,requests,dialog,format:nodes.find(n=>n['aria-label']==='Download format'),extent:nodes.find(n=>n['aria-label']==='PDF drawings'),go:nodes.find(n=>n.tag==='button'&&n.textContent==='Download')};
}
test('whole-project download pins the revision and never invokes a desktop launch',async()=>{
 const h=harness();assert.equal(h.dialog.className,'project-download');assert.equal(h.dialog.open,true);await h.go.click();assert.equal(h.downloads[0].href,'https://example.test/'+'f'.repeat(40)+'.zip');assert.deepEqual(h.requests.map(r=>r.type),['project-inventory']);assert.equal(h.extent.value,'project');
});
test('selected-file controls include nested sheets rather than only the current sheet',async()=>{
 const h=harness();h.format.value='files';await h.format.onchange();const inputs=h.nodes.filter(n=>n.tag==='input');assert.deepEqual(inputs.map(n=>n.value),['a.kicad_sch','board.kicad_pcb','sub/b.kicad_sch']);assert.ok(inputs.every(n=>n.checked));
});

test('PDF reuses same-commit sources and inventory, then requests only files it is missing',async()=>{
 const names=['KiCadInteractivePDF','KiCadDesignDiff','KiCadSchematicRenderer','KiCadPCBRenderer','KiCadDesignModel','KiCadNetModel','fetch','setTimeout'],before=new Map(names.map(k=>[k,global[k]]));let pages;
 try{
  global.KiCadDesignDiff={parse:text=>text};const renderer={build:()=>({page:{width:297,height:210},primitives:[],warnings:[]})};global.KiCadSchematicRenderer=global.KiCadPCBRenderer=renderer;
  global.KiCadDesignModel={buildProject:saved=>{assert.ok(saved.every(f=>/\.kicad_(sch|pcb)$/.test(f.path)));return {objects:[],warnings:[]};}};
  global.KiCadNetModel={build:()=>({nets:[],warnings:[]})};global.KiCadInteractivePDF={create:value=>{pages=value;return new Uint8Array([37,80,68,70]);}};
  global.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)});global.setTimeout=(fn,ms)=>{const timer=before.get('setTimeout')(fn,ms);timer.unref();return timer;};
  const ref='f'.repeat(40),scope={repository:'a/b',ref,file:'a.kicad_sch'},inventory={files:['a.kicad_sch','sub/b.kicad_sch','board.kicad_pcb'],snapshotRef:ref,warnings:['Read through the GitHub website. Saved file sizes and API history are unavailable.']},cached=[{path:'a.kicad_sch',content:'(cached sch)'},{path:'board.kicad_pcb',content:'(cached pcb)'}];
  const h=harness(null,{scope,cachedFiles:()=>cached,cachedInventory:()=>inventory});
  global.document.baseURI='https://example.test/';h.format.value='pdf';await h.format.onchange();await h.go.click();
  assert.deepEqual(pages.map(p=>p.path),['a.kicad_sch','board.kicad_pcb','sub/b.kicad_sch']);
  assert.deepEqual(h.requests,[{type:'project-file',args:{...scope,file:'sub/b.kicad_sch'}}]);
  assert.equal(h.nodes.find(n=>n.tag==='progress').value,100);
  assert.equal(h.downloads[0].download,'kicad-project.pdf');
  for(const [extent,paths] of [['current',['a.kicad_sch']],['loaded',['a.kicad_sch','board.kicad_pcb']]]){
    h.requests.length=0;h.extent.value=extent;await h.extent.onchange();await h.go.click();
    assert.deepEqual(h.requests,[]);assert.deepEqual(pages.map(p=>p.path),paths);
    assert.equal(h.nodes.find(n=>n.tag==='progress').value,100);
  }
 }finally{for(const [key,value]of before){if(value===undefined)delete global[key];else global[key]=value;}}
});

test('current viewport PNG uses the live capture and skips full drawing and repository reads',async()=>{
 const original=setTimeout;
 global.setTimeout=(fn,ms)=>{const timer=original(fn,ms);timer.unref();return timer;};
 try {
  let captured=0;
  const h=harness(null,{
   getCanvas(){assert.fail('PNG viewport should not enter the full drawing renderer');},
   captureViewport:async()=>{captured++;return {canvas:{toBlob(cb,type){assert.equal(type,'image/png');cb(new Blob(['png'],{type}));}}};},
  });
  h.format.value='png';
  await h.format.onchange();
  assert.equal(h.nodes.find(n=>n['aria-label']==='PNG drawing extent').value,'viewport');
  await h.go.click();
  assert.equal(captured,1);
  assert.equal(h.downloads[0].download,'drawing.png');
  assert.deepEqual(h.requests,[]);
 } finally {global.setTimeout=original;}
});

test('full project exports never combine sources across commits and offer an explicit loaded fallback',async()=>{
 const ref='a'.repeat(40),scope={repository:'a/b',ref,file:'a.kicad_sch'};
 const h=harness(null,{scope,cachedFiles:()=>[{path:scope.file,content:'(cached)'}]});
 h.format.value='pdf';await h.format.onchange();await h.go.click();
 assert.deepEqual(h.requests.map(r=>r.type),['project-inventory']);assert.deepEqual(h.downloads,[]);
 assert.match(h.nodes.find(n=>n.role==='status').textContent,/differs from the displayed drawing.*Loaded drawings/);
 assert.ok(h.nodes.find(n=>n.tag==='progress').value<100);
});

test('pinned whole-project archive skips project inventory and hands off to the browser',async()=>{
 const ref='a'.repeat(40),h=harness(null,{scope:{repository:'a/b',ref,file:'a.kicad_sch'}});
 await h.go.click();
 assert.deepEqual(h.requests,[]);assert.equal(h.downloads[0].href,'https://example.test/'+ref+'.zip');
 assert.match(h.nodes.find(n=>n.role==='status').textContent,/browser downloads for transfer progress/);
});
