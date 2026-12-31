const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const field={type:"mesh-field",points:[[0,0],[1,0],[0,1]],triangles:[[0,1,2]],values:[1],nodal:false};
function harness(request){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,value:id==='resultView'?'map':'75',addEventListener(){}});return nodes.get(id);};let builds=0;
 const context={document:{getElementById:node,body:{classList:{contains:()=>false}}},TextEncoder,crypto:crypto.webcrypto,KiCadAnalysisSpatial:require('../analysis-spatial.js'),KiCadAnalysisData:require('../analysis-data.js'),KiCadPCBRenderer:{build(){builds++;return{primitives:[]};}},KiCadDesignDiff:{parse:s=>s}};
 const scene={dispose(){},setOpacity(){},setProbes(){},setTheme(){}};
 context.SpikeBoard3D={mountResultScene:()=>scene,mountBoard3D:()=>({...scene,setAnalysisOverlay:()=>({placed:true})})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../analysis-overlay.js'),'utf8'),context);
 const controller=context.KiCadAnalysisOverlay.mount({request});
 return{controller,node,builds:()=>builds,overlay(){node("resultView").value="3d";controller.update(field);}};
}
const content='exact PCB bytes',sha=crypto.createHash('sha256').update(content).digest('hex'),report={request:{board_path:'board.kicad_pcb'},source_sha256:sha};
test('PCB background requires exact saved source bytes, not merely matching filename',async()=>{
 for(const [actual,expected]of [[content,1],[content+'\n',0]]){
  let calls=0;
  const h=harness(async (type,args)=>{calls++;if(type==='repo-model-index')assert.equal(args.file,'board.kicad_pcb');return type==='project-inventory'?{files:[{path:'board.kicad_pcb'}]}:type==='project-file'?{content:actual}:{paths:[]};});
  h.controller.setReport(report);h.controller.update(field);assert.equal(calls,0);
  h.overlay();
  for(let i=0;i<30&&!/verified|matched/.test(h.node("overlayStatus").textContent);i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(h.builds(),expected);assert.match(h.node('overlayStatus').textContent,expected?/verified by SHA-256/:/could not be matched/);h.controller.dispose();
 }
});
test('stale report responses cannot attach geometry after file changes or disposal',async()=>{
 let finish;const h=harness(()=>new Promise(resolve=>{finish=resolve;}));
 h.controller.setReport(report);h.overlay();h.controller.setReport({});finish({files:[{path:'board.kicad_pcb'}]});await new Promise(setImmediate);
 assert.equal(h.builds(),0);assert.match(h.node('overlayStatus').textContent,/no source PCB attached/);
 h.controller.setReport(report);h.overlay();h.controller.dispose();finish({files:[{path:'board.kicad_pcb'}]});await new Promise(setImmediate);assert.equal(h.builds(),0);
});
test('missing source binding never fetches or attaches an unrelated PCB',async()=>{
 let calls=0;const h=harness(async()=>{calls++;throw Error('unexpected');});await h.controller.setReport({model_sha256:sha,board_path:'board.kicad_pcb'});assert.equal(calls,0);assert.equal(h.builds(),0);
});

test('switching from a spatial result to a workbook or waveform hides spatial controls',()=>{
 const h=harness(async()=>{throw Error('No source fetch expected.');});
 const field={type:'mesh-field',points:[[0,0],[1,0],[0,1]],triangles:[[0,1,2]],values:[1],nodal:false};
 h.controller.update(field);assert.equal(h.node('overlayControls').hidden,false);
 h.controller.update(null);assert.equal(h.node('overlayControls').hidden,true);assert.equal(h.node('overlay2d').hidden,true);assert.equal(h.node('overlay3d').hidden,true);
 h.controller.update({title:'Voltage',xLabel:'Time',series:[{name:'V(OUT)',points:[{x:0,y:1}]}]});assert.equal(h.node('overlayControls').hidden,true);assert.equal(h.node('chart').hidden,false);h.controller.dispose();
});
