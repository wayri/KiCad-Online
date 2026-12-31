/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,existsSync,statSync} from 'node:fs';
import {readFile,mkdtemp,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(process.env.KICAD_ONLINE_BENCH_SOURCE);
const dependencies=resolve(process.env.KICAD_ONLINE_BENCH_ADAPTERS);
const boardFile=resolve(process.env.KICAD_ONLINE_BENCH_BOARD);
const webviewFile=resolve(process.env.KICAD_ONLINE_BENCH_WEBVIEW);
const scratch=resolve(process.env.KICAD_ONLINE_BENCH_STAGE);
const [fixture='kero',engines='online,candidate,kicanvas,huaqiu,prism',widthArg='1280',repeatArg='1']=process.argv.slice(2);
const width=Number(widthArg),repeat=Number(repeatArg),height=760,mobile=width<500;
const profiles=engines.split(',');
if(!['kero','marble','cm5','olimex','icepi','jumperless'].includes(fixture)||!Number.isInteger(width)||width<320||width>1600||
   !Number.isInteger(repeat)||repeat<1||repeat>5||
   profiles.some(name=>!['online','candidate','kicanvas','huaqiu','prism'].includes(name)))
 throw Error('Use kero|cm5|olimex|icepi|jumperless|marble, comma-separated viewer profiles, width 320..1600, and 1..5 repeats.');
const chromium=process.env.KICAD_ONLINE_BENCH_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe';
assert.ok(existsSync(boardFile),'Pinned PCB file is unavailable');
const onlineScripts=['load-worker','legacy-kicad','design-diff','design-model','file-compatibility','worksheet','schematic-renderer','layer-colors','pcb-renderer','net-model','project-settings','project-search','draftsman-model','workspace-search','pad-labels','motion-webgl','owned-canvas'];
const assets=new Map([
 ['/candidate.js',webviewFile],
 ...['kicanvas.js','prism.js','huaqiu.js','huaqiu-parser.js','parser.worker.js','ecad-renderer.js','prism-kicad-analytic.wasm'].map(name=>['/'+name,join(dependencies,name)]),
 ...onlineScripts.map(name=>['/online/'+name+'.js',join(root,'extension',name+'.js')]),
 ['/benchmark.kicad_pcb',boardFile]
]);

const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{height:100%;margin:0;overflow:hidden;background:#181a1d}#host,kicanvas-embed,ecad-viewer{display:block;width:100%;height:100%;position:relative}</style>
<div id="host"></div>
<script type="module">
const query=new URLSearchParams(location.search), engine=query.get('engine'),board=query.get('board');
const host=document.querySelector('#host'),started=performance.now(), stats={phase:'loading',wheel:[],draws:0,lastDraw:null};
window.bench=stats;
addEventListener('unhandledrejection',e=>{stats.phase='error';stats.error=String(e.reason?.stack||e.reason);});
let drawQueued=false;
const reportDraw=function(){
 if(drawQueued)return;
 const canvas=this.canvas;
 if(!canvas?.isConnected||canvas.width<=150||canvas.height<=150)return;
 stats.draws++;stats.lastDraw=performance.now();drawQueued=true;
 requestAnimationFrame(()=>{drawQueued=false;});
};
for(const [ctx,names] of [[globalThis.WebGLRenderingContext,['drawArrays','drawElements']],
 [globalThis.WebGL2RenderingContext,['drawArrays','drawElements','drawElementsInstanced','drawArraysInstanced']],
 [globalThis.CanvasRenderingContext2D,['drawImage','clearRect','fillRect']]])for(const name of names){
 const prior=ctx?.prototype[name];
 if(typeof prior==='function')ctx.prototype[name]=function(...args){const r=prior.apply(this,args);reportDraw.call(this);return r;};
}
addEventListener('wheel',event=>{
 if(!event.isTrusted)return;
 const start=event.timeStamp;
 stats.lastWheel=start;
 requestAnimationFrame(()=>stats.wheel.push(performance.now()-start));
},{capture:true,passive:true});
try{
 const file='/benchmark.kicad_pcb';
 if(engine==='online'){
  for(const name of ['design-diff','legacy-kicad','worksheet','file-compatibility','layer-colors','pad-labels','pcb-renderer','schematic-renderer','motion-webgl','owned-canvas']){
   await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/online/'+name+'.js';script.onload=resolve;script.onerror=()=>reject(Error('Could not load '+name));document.head.append(script);});
  }
  const response=await fetch(file);
  if(!response.ok)throw Error('Drawing file did not load');
  const path='benchmark.kicad_pcb',content=await response.text(),worker=new Worker('/online/load-worker.js');
  try{
   const design=await new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>{if(data.ok)resolve(data.result.design);else if(data.error)reject(Error(data.error));};
    worker.onerror=error=>reject(Error(error.message));
    worker.postMessage({job:'drawing',payload:{files:[{path,content}],rootFile:path,pcb:true}});
   });
   KiCadPCBRenderer.hydrateZonePoints(design);
   const viewer=KiCadOwnedCanvas.mount(host,{dark:true,pcb:true,worksheet:true});
   viewer.setDocument(design,path);
   stats.backend=host.dataset.renderer==='webgl2'?'WebGL2 viewport':'Canvas2D';
   if(stats.backend!=='WebGL2 viewport')throw Error('The KiCad Online viewport did not initialize WebGL2');
  }finally{worker.terminate();}
 }else if(engine==='candidate'){
  const {Viewer}=await import('/candidate.js');
  const viewer=new Viewer(host,{theme:'dark',inspectOnSelect:false});
  if(!await viewer.load(file,{view:'pcb'}))throw Error('Drawing failed to mount');
  stats.view=viewer.view;stats.backend=viewer.renderer?.webgl?'WebGL2':'Canvas2D';
 }else if(engine==='huaqiu'){
  const [{renderPcb},{BoardParser},raw]=await Promise.all([
   import('/huaqiu.js'),import('/huaqiu-parser.js'),fetch(file).then(response=>response.text())]);
  const canvas=document.createElement('canvas');
  canvas.width=host.clientWidth;canvas.height=host.clientHeight;
  canvas.style.cssText='display:block;width:100%;height:100%';
  host.append(canvas);
  await renderPcb(new BoardParser().parse(raw),{canvas,container:host,interactive:true});
 }else{
  await import('/'+engine+'.js');
  const embed=document.createElement(engine==='kicanvas'?'kicanvas-embed':'ecad-viewer');
  embed.setAttribute('controls','basic');
  embed.setAttribute('controlslist','nooverlay nodownload');
  if(engine==='kicanvas'){embed.setAttribute('src',file);embed.src=file;}
  else {const child=document.createElement('ecad-source');child.src=file;child.setAttribute('src',file);embed.append(child);}
  host.append(embed);
  while((!embed.loaded||!stats.draws)&&stats.phase==='loading')await new Promise(resolve=>setTimeout(resolve,20));
 }
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 if(!stats.draws)throw Error('No drawing calls observed'); stats.readyMs=performance.now()-started; const gpu=document.createElement('canvas').getContext('webgl2'); const debug=gpu?.getExtension('WEBGL_debug_renderer_info'); stats.gpu=debug?gpu.getParameter(debug.UNMASKED_RENDERER_WEBGL):null; gpu?.getExtension('WEBGL_lose_context')?.loseContext();
 stats.phase='ready';
}catch(error){stats.phase='error';stats.error=String(error?.stack||error);}
</script>`;

const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}
 const local=assets.get(path);
 if(!local||!existsSync(local)){res.writeHead(404).end();return;}
 res.setHeader('Content-Length',statSync(local).size);
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.wasm')?'application/wasm':'text/plain');
 createReadStream(local).on('error',()=>res.destroy()).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let chrome,ws;
try{
 const profile=await mkdtemp(join(scratch,'chrome-cdp-'));
 chrome=spawn(chromium,[
  '--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--enable-precise-memory-info','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--disable-component-update','--disable-extensions','--enable-gpu','--use-angle=d3d11','--remote-debugging-port=0',
  '--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,
  '--disk-cache-dir='+join(scratch,'chrome-cache'),'about:blank'],{windowsHide:true,stdio:'ignore',env:{...process.env,TMP:scratch,TEMP:scratch}});
 let port=0;
 for(let i=0;!port&&i<100;i++){
   try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);}
   catch{await pause(150);}
 }
 assert.ok(port,'Chrome debugging port did not open');
 const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(5000)})).json();
 ws=new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
 let sequence=0;
 const requests=new Map();
 ws.onmessage=event=>{
  const data=JSON.parse(event.data),job=requests.get(data.id);
  if(!job)return;
  requests.delete(data.id);
  clearTimeout(job.timer);
  data.error?job.reject(Error(JSON.stringify(data.error))):job.resolve(data.result);
 };
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++sequence,timer=setTimeout(()=>{requests.delete(id);reject(Error('Timed out: '+method));},22000);
  requests.set(id,{resolve,reject,timer});
  ws.send(JSON.stringify({id,method,params}));
 });

 const evaluate=async expression=>{
  const reply=await call('Runtime.evaluate',{expression,returnByValue:true});
  return reply.result.value;
 };
 const percentile=(values,fraction)=>{
  if(!values.length)return null;
  const sorted=values.slice().sort((a,b)=>a-b);
  return +sorted[Math.ceil(sorted.length*fraction)-1].toFixed(2);
 };
 const browserInfo=await call('Browser.getVersion');
 await call('Network.enable');
 await call('Network.setCacheDisabled',{cacheDisabled:true});
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
 for(let trial=0;trial<repeat;trial++)for(const name of [...profiles.slice(trial),...profiles.slice(0,trial)]){
  const tag=`${name}-${fixture}-${width}-${trial}`;
  try{
  await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?board='+fixture+'&engine='+name+'&key='+tag});
  let ready;
  for(let i=0;i<(fixture==='marble'||fixture==='jumperless'?300:120);i++){
   ready=await evaluate(`location.search.endsWith('key=${tag}')&&window.bench`);
   if(ready?.phase==='ready'||ready?.phase==='error')break;
   await pause(150);
  }
  if(ready?.phase!=='ready'){
   console.log(JSON.stringify({name,fixture,width,trial,status:ready?.error||'Load event timed out'}));continue;
  }
  const x=Math.round(width*.53),y=Math.round(height*.56);
  const baseline=ready.draws;
  for(let i=0;i<12;i++){
   await call('Input.dispatchMouseEvent',{type:'mouseWheel',x,y,deltaX:0,deltaY:i<8?-32:32});
   await pause(28);
  }
  await pause(650);
  const result=await evaluate('({...window.bench,heap:performance.memory?.usedJSHeapSize})');
  const draws=result.draws-baseline;
  if(name==='online'&&trial===0&&draws){
   const capture=await call('Page.captureScreenshot',{format:'png'});
   await writeFile(join(scratch,'layout-'+fixture+'.png'),Buffer.from(capture.data,'base64'));
  }
  console.log(JSON.stringify({name,fixture,width,trial,readyMs:Math.round(ready.readyMs),browser:browserInfo.product,gpu:ready.gpu,backend:ready.backend,wheelEvents:result.wheel.length,
   nextFrameMedianMs:percentile(result.wheel,.5),nextFrameP95Ms:percentile(result.wheel,.95),framesWithDrawCalls:draws,
   lastObservableDrawAfterWheelMs:draws&&result.lastDraw>=result.lastWheel?Math.round(result.lastDraw-result.lastWheel):null,
   jsHeapMiB:+(result.heap/2**20).toFixed(1)}));
  }catch(error){console.log(JSON.stringify({name,fixture,width,trial,status:error.message}));}
 }
} finally {ws?.close();chrome?.kill();server.close();}
