/* Saved waveform links. Never infer connectivity or run simulation commands. */
((root)=>{'use strict';
 const reportIndexes=new WeakMap();
 function catalogue(report){
  if(!report||typeof report!=='object')return [];
  if(reportIndexes.has(report))return reportIndexes.get(report).entries;
  const entries=[],byDevice=new Map();
  for(const [plotIndex,plot]of (report?.plots||[]).entries())for(const [seriesIndex,series]of (plot.series||[]).entries()){
   const signal=series.signal;
   if(signal?.quantity==='current'&&typeof signal.device==='string'&&signal.device&&series.points?.length){
    const device=signal.device.toLowerCase();
    if(!byDevice.has(device))byDevice.set(device,[]);
    byDevice.get(device).push({plot,series,plotIndex,seriesIndex,sourcePath:signal.sourcePath||null,resultPath:report.path,cursor:report.probeCursor});
   }
   if(signal?.quantity!=='voltage'||typeof signal.net!=='string'||!signal.net||!series.points?.length)continue;
   entries.push({plot,series,plotIndex,seriesIndex,net:signal.net,sourcePath:signal.sourcePath||null,resultPath:report.path,cursor:report.probeCursor,family:report.family||'other',familyLabel:report.familyLabel||'Saved waveform export'});
  }
  const byNet=new Map();
  for(const entry of entries){
   if(!byNet.has(entry.net))byNet.set(entry.net,[]);
   byNet.get(entry.net).push(entry);
  }
  reportIndexes.set(report,{entries,byNet,byDevice});return entries;
 }
 function match(report,selection){
  if(!selection)return [];
  catalogue(report);
  const entries=reportIndexes.get(report)?.byNet;
  if(!entries)return [];
  const direct=(entries.get(selection.netName)||[]).filter(entry=>entry.sourcePath&&entry.sourcePath===selection.sourcePath);
  const qualified=(entries.get(selection.qualifiedNetName)||[]).filter(entry=>!entry.sourcePath);
  // Unqualified external names are safe only on the schematic root.
  const unqualified=selection.qualifiedNetName==='/'+selection.netName
   ?(entries.get(selection.netName)||[]).filter(entry=>!entry.sourcePath):[];
  return [...direct,...qualified,...unqualified];
 }
 function hasProbes(report){return Boolean(catalogue(report).length||reportIndexes.get(report)?.byDevice.size);}
 function matchDevice(report,{reference,sourcePath,qualifiedReference}){
  if(!reference)return [];
  catalogue(report);
  const index=reportIndexes.get(report)?.byDevice;
  if(!index)return [];
  const local=index.get(reference.toLowerCase())||[];
  const qualified=qualifiedReference&&index.get(qualifiedReference.toLowerCase())||[];
  return [...local.filter(entry=>entry.sourcePath&&entry.sourcePath===sourcePath),
   ...qualified.filter(entry=>!entry.sourcePath),
   ...(qualifiedReference==='/'+reference?local.filter(entry=>!entry.sourcePath):[])];
 }
 function cursorSample(entry){
  const {cursor,series}=entry;
  if(!Number.isFinite(cursor?.x))return null;
  const points=series.points,ranges=sweepRanges(points);
  if(cursor.sweep==null&&ranges.length!==1)return null;
  const range=ranges[cursor.sweep??0];
  if(!range)return null;
  let best=null,low=Infinity,high=-Infinity;
  for(let i=range.start;i<range.end;i++){
   const point=points[i];
   if(!Number.isFinite(point.x)||!Number.isFinite(point.y))continue;
   low=Math.min(low,point.x);high=Math.max(high,point.x);
   if(!best||Math.abs(point.x-cursor.x)<Math.abs(best.x-cursor.x))best=point;
  }
  return cursor.x<low||cursor.x>high?null:best;
 }
 const sweepCache=new WeakMap();
 function sweepRanges(points){
  if(sweepCache.has(points))return sweepCache.get(points);
  const ranges=[];
  let start=0,previous=null,direction=0;
  for(let i=0;i<points.length;i++){
   const x=points[i]?.x;
   if(!Number.isFinite(x))continue;
   const order=previous===null?0:Math.sign(x-previous);
   if(!direction)direction=order;
   else if(order===-direction){ranges.push({start,end:i,direction});start=i;}
   previous=x;
  }
  ranges.push({start,end:points.length,direction:direction||1});
  sweepCache.set(points,ranges);
  return ranges;
 }
 function samplePreview(points){
  if(!points?.length)return [];
  const result=[],size=Math.max(1,Math.ceil(points.length/48));
  for(let i=0;i<points.length;i+=size){
   let min=null,max=null;
   for(let j=i;j<Math.min(i+size,points.length);j++){
    const point=points[j];
    if(!Number.isFinite(point.x)||!Number.isFinite(point.y))continue;
    if(min===null||point.y<points[min].y)min=j;
    if(max===null||point.y>points[max].y)max=j;
   }
   if(min!==null){result.push(points[Math.min(min,max)]);if(min!==max)result.push(points[Math.max(min,max)]);}
  }
  return result;
 }
 function preview(path,source){
  const bound=512*1024;
  const bytes=typeof source==='string'?(source.length>bound?Infinity:new TextEncoder().encode(source).byteLength):source?.byteLength;
  if(!bytes||bytes>bound)throw Error('Open the result to inspect files larger than 512 KiB.');
  const report=root.KiCadAnalysisData.parse(path,source);
  const plot=report.plots?.find(item=>item.series?.some(trace=>trace.points?.length));
  const series=plot?.series?.find(item=>item.points?.some(point=>Number.isFinite(point.x)&&Number.isFinite(point.y)));
  const kind=report.kind;
  const detail=series?plot.title+' · '+series.name+' · '+series.points.length.toLocaleString()+' saved samples'
   :report.plots?.length?report.plots[0].title+' · saved field'
   :report.tables?.length?report.tables[0].title+' · '+report.tables[0].rows.length.toLocaleString()+' rows'
   :/\.wbk$/i.test(path)?'Workbook controls and saved signal definitions':'Open to inspect this saved source';
  return {kind,label:report.familyLabel,detail,points:samplePreview(series?.points)};
 }
 const format=value=>Number.isFinite(value)?Number(value.toPrecision(5)).toString():'missing';
 function mount({container=root.document.body,onSelect,onOpen,openLabel='Open graph'}={}){
  const document=container.ownerDocument,win=document.defaultView||root;
  const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const button=(text,label,action)=>{
   const node=make('button',text);node.type='button';node.title=label;node.setAttribute('aria-label',label);node.onclick=action;return node;
  };
  const panel=make('section'),heading=make('div'),title=make('strong','Saved waveform'),select=make('select'),toolbar=make('div');
  const canvas=make('canvas'),readout=make('div'),source=make('small'),footer=make('div'),traceControls=make('div'),sweep=make('select');
  const close=button('×','Close waveform inspector',()=>hide());
  const fit=button('Fit','Fit waveform',()=>fitPlot());
  const zoomIn=button('+','Zoom in',()=>zoom(.7));
  const zoomOut=button('−','Zoom out',()=>zoom(1/.7));
  const resizeHandle=button('','Resize waveform inspector. Use arrow keys to adjust size.',()=>{});
  const modeButtons=Object.fromEntries([['pan','Pan'],['A','Cursor A'],['B','Cursor B']].map(([id,label])=>
   [id,button(id==='pan'?'Pan':id,label,()=>setMode(id))]));
  const readouts=Object.fromEntries(['A','B','Δ'].map(name=>{
   const output=make('output');output.dataset.cursor=name;output.setAttribute('aria-label',name==='Δ'?'Cursor difference':'Cursor '+name+' value');return [name,output];
  }));
  const cursorColors={A:'#0a9b9e',B:'#de872c'};
  panel.className='simulation-result-popover simulation-waveform-inspector';panel.hidden=true;
  panel.setAttribute('aria-label','Saved waveform inspector');panel.setAttribute('role','region');
  heading.className='simulation-result-heading';heading.title='Drag to move waveform inspector';heading.tabIndex=0;
  heading.setAttribute('aria-label','Move waveform inspector. Use arrow keys to move.');
  traceControls.className='simulation-waveform-traces';
  select.setAttribute('aria-label','Saved signal');sweep.setAttribute('aria-label','Saved sweep');sweep.hidden=true;
  traceControls.append(select,sweep);toolbar.className='simulation-waveform-controls';toolbar.setAttribute('role','group');
  toolbar.setAttribute('aria-label','Waveform tools');toolbar.append(...Object.values(modeButtons),zoomOut,zoomIn,fit);
  canvas.setAttribute('role','img');canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Saved waveform plot. Drag to pan. Scroll over an axis to scale it. Select A or B, then click to set a cursor.');
  canvas.title='Wheel over plot to zoom both axes. Wheel over the bottom or left axis to scale it independently.';
  readout.className='simulation-waveform-readout';readout.append(...Object.values(readouts));
  footer.className='simulation-waveform-footer';footer.append(source);
  if(onOpen)footer.append(button(openLabel,openLabel,()=>{if(active)onOpen(active);}));
  resizeHandle.className='simulation-waveform-resize';
  heading.append(title,close);panel.append(heading,traceControls,toolbar,canvas,readout,footer,resizeHandle);container.append(panel);
  let entries=[],active=null,samples=[],range=null,view=null,bounds=null,map=null,mode='pan',frame=null;
  let anchor={x:8,y:8},floating=null,disposed=false,panelGesture=null,plotGesture=null;
  let cursors={A:0,B:0};
  const colors=()=>{const style=win.getComputedStyle?.(panel);return {
   line:style?.getPropertyValue('--line').trim()||'#b5c3cc',
   text:style?.getPropertyValue('--muted').trim()||'#657b89',
   trace:style?.getPropertyValue('--accent').trim()||'#229dc8'
  };};
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const axisNumber=value=>value!==0&&(Math.abs(value)<.001||Math.abs(value)>=10000)?value.toExponential(2):format(value);
  const finite=point=>point&&Number.isFinite(point.x)&&Number.isFinite(point.y);
  const viewport=()=>({w:win.innerWidth||document.documentElement.clientWidth,h:win.innerHeight||document.documentElement.clientHeight});
  function position(){
   const box=panel.getBoundingClientRect(),screen=viewport(),point=floating||{x:anchor.x+12,y:anchor.y+12};
   const left=clamp(point.x,8,screen.w-box.width-8),top=clamp(point.y,8,screen.h-box.height-8);
   panel.style.left=left+'px';panel.style.top=top+'px';
   if(floating)floating={x:left,y:top};
  }
  function setSize(width,height){
   const screen=viewport();
   const size=(value,min,available)=>clamp(value,Math.min(min,available),available)+'px';
   panel.style.width=size(width,300,screen.w-floating.x-8);
   panel.style.height=size(height,264,screen.h-floating.y-8);
   position();schedule();
  }
  function setMode(next){
   mode=next;canvas.dataset.mode=mode;
   for(const [key,control] of Object.entries(modeButtons))control.setAttribute('aria-pressed',String(key===mode));
  }
  function queueFrame(callback){
   if(win.requestAnimationFrame)return win.requestAnimationFrame(callback);
   callback();return null;
  }
  function schedule(){if(frame===null)frame=queueFrame(()=>{frame=null;draw();});}
  function measurements(){
   const a=samples[cursors.A],b=samples[cursors.B],unit=active.series.signal?.unit;
   const at=(name,p)=>p?name+'  '+format(p.x)+' / '+format(p.y)+(unit?' '+unit:''):name+'  —';
   readouts.A.textContent=at('A',a);readouts.B.textContent=at('B',b);
   readouts['Δ'].textContent=a&&b?at('Δ',{x:b.x-a.x,y:b.y-a.y}):'No finite saved samples';
  }
  function draw(){
   if(disposed||panel.hidden||!view)return;
   const {width:w,height:h}=canvas.getBoundingClientRect(),dpr=Math.min(win.devicePixelRatio||1,2);
   if(w<1||h<1)return;
   const width=Math.round(w*dpr),height=Math.round(h*dpr);
   if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
   const ctx=canvas.getContext('2d');if(!ctx)return;
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
   const {xmin,xmax,ymin,ymax}=view;
   const area={left:58,top:9,right:w-18,bottom:h-27};
   area.w=area.right-area.left;area.h=area.bottom-area.top;
   if(area.w<=0||area.h<=0){map=null;return;}
   const sx=x=>area.left+(x-xmin)/(xmax-xmin)*area.w;
   const sy=y=>area.top+(ymax-y)/(ymax-ymin)*area.h;
   const palette=colors(),ticks=w<340?2:3;
   map={area,sx,sy};
   ctx.font='10px system-ui';ctx.strokeStyle=palette.line;ctx.fillStyle=palette.text;ctx.lineWidth=1;
   ctx.beginPath();
   for(let i=0;i<=ticks;i++){
    const f=i/ticks,x=area.left+area.w*f,y=area.top+area.h*f;
    ctx.moveTo(x,area.top);ctx.lineTo(x,area.bottom);ctx.moveTo(area.left,y);ctx.lineTo(area.right,y);
    ctx.textAlign=i===0?'left':i===ticks?'right':'center';
    ctx.fillText(axisNumber(xmin+(xmax-xmin)*f),x,area.bottom+12);
    ctx.textAlign='right';ctx.fillText(axisNumber(ymax-(ymax-ymin)*f),area.left-5,y+3,area.left-8);
   }
   ctx.stroke();ctx.textAlign='center';ctx.fillText(active.plot.xLabel||'x',(area.left+area.right)/2,h-2,area.w);
   ctx.save();ctx.beginPath();ctx.rect(area.left,area.top,area.w,area.h);ctx.clip();
   ctx.strokeStyle=palette.trace;ctx.lineWidth=1.5;ctx.beginPath();
   let previous=null,drawn=false,bucket=null;
   const flush=()=>{
    if(!bucket)return;
    const {first,last,low,high}=bucket;
    const kept=low.index<high.index?[first,low,high,last]:[first,high,low,last];
    for(const p of kept){
     if(drawn)ctx.lineTo(p.x,p.y);else{ctx.moveTo(p.x,p.y);drawn=true;}
    }
    bucket=null;
   };
   // Keep each visible pixel column's extrema and preserve missing-sample gaps.
   const points=active.series.points;
   for(let index=range.start;index<range.end;index++){
    const p=points[index];
    if(!finite(p)){flush();previous=null;drawn=false;continue;}
    if(previous&&((previous.x<xmin&&p.x<xmin)||(previous.x>xmax&&p.x>xmax))){
     flush();previous=p;drawn=false;continue;
    }
    if(!drawn&&!bucket&&previous){ctx.moveTo(sx(previous.x),sy(previous.y));drawn=true;}
    const next={x:sx(p.x),y:sy(p.y),index:0};
    if(bucket?.column!==Math.floor(next.x)){
     flush();bucket={column:Math.floor(next.x),first:next,last:next,low:next,high:next};
    }else{
     next.index=bucket.last.index+1;bucket.last=next;
     if(next.y<bucket.low.y)bucket.low=next;
     if(next.y>bucket.high.y)bucket.high=next;
    }
    previous=p;
   }
   flush();ctx.stroke();
   for(const [name,index] of Object.entries(cursors)){
    const p=samples[index];if(!p||p.x<xmin||p.x>xmax)continue;
    const x=sx(p.x),y=sy(p.y);
    ctx.strokeStyle=ctx.fillStyle=cursorColors[name];ctx.lineWidth=name===mode?1.5:1;
    ctx.beginPath();ctx.moveTo(x,area.top);ctx.lineTo(x,area.bottom);ctx.stroke();
    ctx.beginPath();ctx.arc(x,y,3,0,2*Math.PI);ctx.fill();
   }
   ctx.restore();
  }
  function fitPlot(){if(!bounds)return;view={...bounds};schedule();}
  function choose(){
   const next=entries[Number(select.value)]||null;if(!next)return;
   active=next;const ranges=sweepRanges(active.series.points);
   sweep.replaceChildren();
   sweep.hidden=ranges.length<2;
   // Bound the picker even for an export containing thousands of reset points.
   const initial=Math.min(Math.max(0,active.cursor?.sweep??0),ranges.length-1);
   for(const index of new Set([...Array(Math.min(ranges.length,1000)).keys(),initial])){
    const option=make('option','Sweep '+(index+1));option.value=String(index);sweep.append(option);
   }
   sweep.value=String(initial);chooseSweep();
  }
  function chooseSweep(){
   const points=active.series.points,sweepIndex=Number(sweep.value);
   range=sweepRanges(points)[sweepIndex];samples=[];plotGesture=null;
   let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
   for(let index=range.start;index<range.end;index++){
    const p=points[index];if(!finite(p))continue;samples.push(p);
    xmin=Math.min(xmin,p.x);xmax=Math.max(xmax,p.x);ymin=Math.min(ymin,p.y);ymax=Math.max(ymax,p.y);
   }
   const expand=(lo,hi)=>lo===hi?Math.max(Math.abs(lo)*.05,.5):(hi-lo)*.04;
   const dx=expand(xmin,xmax),dy=expand(ymin,ymax);
   bounds=samples.length?{xmin:xmin-dx,xmax:xmax+dx,ymin:ymin-dy,ymax:ymax+dy}:null;
   cursors={A:Math.max(0,samples.indexOf(cursorSample({...active,cursor:active.cursor?{...active.cursor,sweep:sweepIndex}:null}))),B:Math.max(0,samples.length-1)};
   source.textContent=[active.resultPath,active.plot.title].filter(Boolean).join(' · ');
   source.title=source.textContent;
   for(const control of [...Object.values(modeButtons),zoomIn,zoomOut,fit])control.disabled=!bounds;
   setMode('pan');measurements();view=null;map=null;
   if(!bounds){const ctx=canvas.getContext('2d');ctx?.clearRect(0,0,canvas.width,canvas.height);}
   position();fitPlot();onSelect?.(active);
  }
  function setView(next){
   for(const axis of ['x','y']){
    const span=next[axis+'max']-next[axis+'min'],base=bounds[axis+'max']-bounds[axis+'min'];
    if(!Number.isFinite(span)||span<base*1e-9||span>base*1e6){
     next[axis+'min']=view[axis+'min'];next[axis+'max']=view[axis+'max'];
    }
   }
   view=next;schedule();
  }
  function zoom(factor,point,axis){
   if(!view||!map)return;
   const {area}=map,next={...view};
   const fractions=point?{x:clamp((point.x-area.left)/area.w,0,1),y:clamp((area.bottom-point.y)/area.h,0,1)}:{x:.5,y:.5};
   for(const id of axis?[axis]:['x','y']){
    const low=id+'min',high=id+'max',centre=view[low]+(view[high]-view[low])*fractions[id];
    next[low]=centre+(view[low]-centre)*factor;next[high]=centre+(view[high]-centre)*factor;
   }
   setView(next);
  }
  function plotPoint(event){
   const rect=canvas.getBoundingClientRect();
   return {x:event.clientX-rect.left,y:event.clientY-rect.top};
  }
  function placeCursor(name,point){
   const {area,sx,sy}=map,x=clamp(point.x,area.left,area.right);
   let index=-1,xDistance=Infinity,yDistance=Infinity;
   for(let i=0;i<samples.length;i++){
    const p=samples[i],dx=Math.abs(sx(p.x)-x),dy=Math.abs(sy(p.y)-point.y);
    if(dx<xDistance||(dx===xDistance&&dy<yDistance)){index=i;xDistance=dx;yDistance=dy;}
   }
   if(index>=0&&index!==cursors[name]){cursors[name]=index;measurements();schedule();}
  }
  function bindDrag(node,start,update){
   let pointer=null;
   node.addEventListener('pointerdown',event=>{
    if(pointer!==null||event.button!==0||start(event)===false)return;
    pointer=event.pointerId;node.setPointerCapture?.(pointer);event.preventDefault();
   });
   node.addEventListener('pointermove',event=>{if(pointer!==null&&event.pointerId===pointer&&!panel.hidden)update(event);});
   for(const type of ['pointerup','pointercancel','lostpointercapture'])node.addEventListener(type,event=>{
    if(event.pointerId===pointer)pointer=null;
   });
  }
  function startPanel(event){
   const box=panel.getBoundingClientRect();
   floating={x:box.left,y:box.top};
   panelGesture={x:event.clientX,y:event.clientY,left:box.left,top:box.top,width:box.width,height:box.height};
  }
  bindDrag(heading,event=>{
   if(event.target===close)return false;
   heading.focus();startPanel(event);
  },event=>{
   if(!panelGesture)return;
   floating={x:panelGesture.left+event.clientX-panelGesture.x,y:panelGesture.top+event.clientY-panelGesture.y};position();
  });
  bindDrag(resizeHandle,event=>{resizeHandle.focus();startPanel(event);},event=>{
   if(panelGesture)setSize(panelGesture.width+event.clientX-panelGesture.x,panelGesture.height+event.clientY-panelGesture.y);
  });
  bindDrag(canvas,event=>{
   if(!map)return false;
   const p=plotPoint(event),{area}=map;
   if(p.x<area.left||p.x>area.right||p.y<area.top||p.y>area.bottom)return false;
   canvas.focus();let tool=mode;
   if(tool==='pan'){
    const nearby=Object.keys(cursors).find(name=>Math.abs(map.sx(samples[cursors[name]].x)-p.x)<6);
    tool=nearby||'pan';
   }
   plotGesture={tool,p,start:{...view}};
   if(tool!=='pan')placeCursor(tool,p);
  },event=>{
   if(!map||!plotGesture)return;
   const point=plotPoint(event),{tool,p,start}=plotGesture,{area}=map;
   if(tool!=='pan'){placeCursor(tool,point);return;}
   const dx=(point.x-p.x)/area.w*(start.xmax-start.xmin),dy=(point.y-p.y)/area.h*(start.ymax-start.ymin);
   setView({xmin:start.xmin-dx,xmax:start.xmax-dx,ymin:start.ymin+dy,ymax:start.ymax+dy});
  });
  canvas.addEventListener('wheel',event=>{
   if(!map)return;
   event.preventDefault();event.stopPropagation();
   const point=plotPoint(event),axis=event.shiftKey?'x':event.altKey?'y':point.y>map.area.bottom?'x':point.x<map.area.left?'y':null;
   const scale=event.deltaMode===1?16:event.deltaMode===2?120:1;
   zoom(Math.exp(clamp((event.deltaY||event.deltaX)*scale*.002,-.7,.7)),point,axis);
  },{passive:false});
  const arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  for(const node of [heading,resizeHandle])node.addEventListener('keydown',event=>{
   const step=arrow[event.key];if(event.target!==node||!step)return;
   event.preventDefault();event.stopPropagation();
   const box=panel.getBoundingClientRect(),[dx,dy]=step.map(value=>value*(event.shiftKey?24:8));
   floating={x:box.left,y:box.top};
   if(node===resizeHandle)setSize(box.width+dx,box.height+dy);
   else{floating.x+=dx;floating.y+=dy;position();}
  });
  canvas.addEventListener('keydown',event=>{
   if(!map||event.ctrlKey||event.metaKey||event.altKey)return;
   const key=event.key.toLowerCase();
   if(key==='a'||key==='b')setMode(key.toUpperCase());
   else if(key==='home')fitPlot();
   else if(key==='+'||key==='=')zoom(.7);
   else if(key==='-')zoom(1/.7);
   else if(arrow[event.key]){
    const [dx,dy]=arrow[event.key];
    if(mode!=='pan'&&dx){cursors[mode]=clamp(cursors[mode]+dx,0,samples.length-1);measurements();schedule();}
    else if(mode==='pan'){
     const x=dx*(view.xmax-view.xmin)*.1,y=-dy*(view.ymax-view.ymin)*.1;
     setView({xmin:view.xmin+x,xmax:view.xmax+x,ymin:view.ymin+y,ymax:view.ymax+y});
    }
   }else return;
   event.preventDefault();event.stopPropagation();
  });
  function hide(){
   panel.hidden=true;entries=[];active=null;samples=[];view=null;map=null;panelGesture=null;plotGesture=null;
  }
  select.onchange=choose;sweep.onchange=chooseSweep;
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();hide();}});
  const resize=()=>{if(!panel.hidden){position();schedule();}};
  const observer=typeof win.ResizeObserver==='function'?new win.ResizeObserver(schedule):null;
  observer?.observe(canvas);win.addEventListener?.('resize',resize);
  return {
   move(point){
    if(disposed||panel.hidden||floating||!finite(point))return;
    anchor=point;position();
   },
   show({report,selection,anchor:point,entries:matched}){
    if(disposed)return [];
    const next=matched||match(report,selection);
    if(!next.length){hide();return [];}
    anchor=finite(point)?point:{x:8,y:8};
    const label=selection?.qualifiedNetName||selection?.netName||selection?.reference||next[0].series.name;
    title.textContent=label;title.title=label;
    if(!panel.hidden&&next.length===entries.length&&next.every((entry,i)=>entry===entries[i])){position();return entries;}
    entries=next;select.replaceChildren();
    entries.forEach((entry,i)=>{
     const option=make('option',entry.series.name+' · '+entry.plot.title);option.value=String(i);select.append(option);
    });
    select.value='0';panel.hidden=false;choose();return entries;
   },
   hide,
   dispose(){
    disposed=true;observer?.disconnect();win.removeEventListener?.('resize',resize);
    if(frame!==null)win.cancelAnimationFrame?.(frame);
    hide();panel.remove();
   }
  };
 }

 function mountHover(container){
  const document=container.ownerDocument,panel=document.createElement('section'),title=document.createElement('strong'),canvas=document.createElement('canvas'),labels=document.createElement('small');
  panel.className='simulation-result-popover simulation-hover-probe';panel.hidden=true;panel.setAttribute('aria-hidden','true');
  canvas.width=240;canvas.height=76;panel.append(title,canvas,labels);container.append(panel);
  const ctx=canvas.getContext('2d'),cache=new WeakMap();
  let active=null;
  function samples(entry){
   if(!cache.has(entry)){
    const {series,cursor}=entry,range=sweepRanges(series.points)[cursor?.sweep];
    const source=range?series.points.slice(range.start,range.end):series.points;
    const points=samplePreview(source);
    let last=source.length-1;
    while(last>=0&&!Number.isFinite(source[last].y))last--;
    cache.set(entry,{points,last:source[last]});
   }
   return cache.get(entry);
  }
  function show(entries,x,y){
   if(!entries.length){hide();return;}
   const shown=entries.slice(0,4);
   if(!active||shown.length!==active.length||shown.some((entry,i)=>active[i]!==entry)){
    active=shown;
    const single=shown.length===1;
    title.textContent=single?shown[0].series.name:shown.length+' saved traces';
    labels.textContent=shown.map(entry=>{
     const {series,cursor}=entry,unit=series.signal.unit,atCursor=Number.isFinite(cursor?.x);
     const point=atCursor?cursorSample(entry):samples(entry).last;
     const caption=single?(atCursor?'Cursor sample':'Last sample'):series.name;
     return caption+' '+(point?format(point.y)+(unit?' '+unit:''):'unavailable')+
      (point&&atCursor?' at '+format(point.x)+' '+entry.plot.xLabel:'');
    }).join(' · ');
    canvas.hidden=!single;
    if(single&&ctx){
     const {points}=samples(shown[0]);
     ctx.clearRect(0,0,240,76);
     const xs=points.map(p=>p.x),ys=points.map(p=>p.y),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
     ctx.strokeStyle='#229dc8';ctx.lineWidth=1.6;ctx.beginPath();
     points.forEach((p,index)=>{
      const xx=6+228*(maxX===minX ? .5 : (p.x-minX)/(maxX-minX));
      const yy=4+68*(maxY===minY ? .5 : (maxY-p.y)/(maxY-minY));
      if(index)ctx.lineTo(xx,yy);else ctx.moveTo(xx,yy);
     });
     ctx.stroke();
    }
   }
   panel.hidden=false;
   const rect=panel.getBoundingClientRect();
   panel.style.left=Math.max(8,Math.min(x+14,(root.innerWidth||document.documentElement.clientWidth)-rect.width-8))+'px';
   panel.style.top=Math.max(8,Math.min(y+24,(root.innerHeight||document.documentElement.clientHeight)-rect.height-8))+'px';
  }
  function hide(){panel.hidden=true;active=null;}
  return {show,hide,dispose(){panel.remove();}};
 }

 const librarySources=[['kicad','KiCad internal'],['spice','SPICE'],['wayricad','WayriCAD'],['emerge','EMerge'],['other','Unknown exports']];
 function libraryEntry(path,classify){
  const name=path.split('/').at(-1),dot=name.lastIndexOf('.');
  if(dot<=0)return null;
  const extension=name.slice(dot+1).toLowerCase(),family=classify(path);
  if(/^(?:package(?:-lock)?|tsconfig(?:\..+)?|manifest|settings|metadata|project|config|composer|jsconfig)\.json$/i.test(name))return null;
  if(extension==='wbk')return {path,family,kind:'Workbook',priority:0};
  if(['raw','qraw','fft','prn','asc','qsch','cir','net','sp','spi','spice','ckt','scs','plt','egres'].includes(extension)||/^s[1-9][0-9]?p$/.test(extension)){
   const kind=/^s[1-9][0-9]?p$/.test(extension)?'Touchstone':extension==='egres'?'EMerge result':['raw','qraw','fft','prn','plt'].includes(extension)?'Waveform':'SPICE source';
   return {path,family,kind,priority:1};
  }
  if(['csv','tsv','json','html','htm','txt'].includes(extension)){
   if(family!=='other')return {path,family,kind:family==='emerge'?'EMerge result':family==='wayricad'?'WayriCAD result':'Saved result',priority:1};
   const hasResultName=/(?:^|[_. -])(?:waveforms?|transient|ac[_. -]?sweep|dc[_. -]?sweep|sim(?:ulation)?(?:[_. -]?(?:results?|report))?|thermal[_. -]?(?:results?|report)|mechanical[_. -]?(?:results?|report)|analysis[_. -]?(?:results?|report))(?:[_. -]|$)/i.test(name);
   const inResultFolder=/(?:^|\/)(?:sim(?:ulation)?s?|waveforms?|spice|ngspice)(?:\/|$)/i.test(path);
   if(['csv','tsv'].includes(extension)||hasResultName||inResultFolder&&/^(?:results?|report|output|export)\./i.test(name)){
    return {path,family,kind:['csv','tsv'].includes(extension)?'Delimited export':'Unknown export',priority:2};
   }
  }
  return null;
 }
 function libraryEntries(inventory,classify){
  const paths=[...new Set((inventory.files||[]).map(file=>file.path).filter(path=>typeof path==='string'))];
  return paths.map(path=>libraryEntry(path,classify)).filter(Boolean)
   .sort((a,b)=>a.priority-b.priority||a.path.localeCompare(b.path));
 }
 function openLibrary({document,storage,loadInventory,classify,openReport,linkReport,locateSignal,linkDrawing,openFastDrop,openLocal,loadPreview,container}){
  const make=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
  const button=(text,action)=>{const node=make('button',text);node.type='button';node.onclick=action;return node;};
  const dialog=make(container?'section':'dialog');dialog.className=container?'saved-reports-inline':'bom-manager saved-reports-dialog';
  dialog.setAttribute('aria-label','Simulation results');
  const heading=make('header');heading.className='bom-manager-heading';
  heading.append(make('h2','Simulation results'));
  if(openLocal)heading.append(button('Open local files',openLocal));
  if(!container)heading.append(button('Close',()=>dialog.close()));
  const body=make('section'),tools=make('div'),sources=make('nav'),layout=make('div');
  body.className='saved-reports-content';tools.className='saved-reports-tools';
  sources.className='saved-report-segments';sources.setAttribute('aria-label','Result source');
  layout.className='saved-report-segments';layout.setAttribute('role','group');layout.setAttribute('aria-label','Results layout');
  const search=make('input');search.type='search';search.placeholder='Find a workbook or result';search.setAttribute('aria-label','Find saved result');
  const status=make('p');status.className='saved-report-status';status.setAttribute('role','status');
  const list=make('div');list.className='saved-report-list';
  let source='all',view='cards',inventory=null,entries=[],disposed=false,opening=false,linkTicket=0,loadError='',linkedResult=null;
  const storageKey='kicad:simulation-results-layout';
  try{if(storage?.getItem(storageKey)==='list')view='list';}catch{}
  const sourceControls=new Map(),layoutControls=new Map();
  const previews=new Map(),previewTargets=new Map(),visiblePreviews=new Set();
  const previewLimit=24,previewConcurrency=2;
  let activePreviews=0;
  const observer=loadPreview&&typeof root.IntersectionObserver==='function' ? new root.IntersectionObserver(changes=>{
   for(const change of changes){
    if(change.isIntersecting&&previewTargets.has(change.target))visiblePreviews.add(change.target);
    else visiblePreviews.delete(change.target);
   }
   startPreviews();
  },{root:container?null:dialog}) : null;
  function drawPreview(target,preview){
   if(!preview)return;
   const {badge,samples}=target;
   if(typeof preview.kind==='string'&&preview.kind.trim())badge.textContent=preview.kind;
   if(!samples)return;
   const points=preview.points;
   if(Array.isArray(points)&&points.length>1){
    const bounded=points.filter(point=>Number.isFinite(point?.x)&&Number.isFinite(point?.y));
    if(bounded.length>1){
     const canvas=make('canvas');canvas.width=480;canvas.height=80;canvas.setAttribute('aria-hidden','true');
     const context=canvas.getContext?.('2d');
     if(context){
      const xValues=bounded.map(point=>point.x),yValues=bounded.map(point=>point.y);
      const xMin=Math.min(...xValues),xMax=Math.max(...xValues),yMin=Math.min(...yValues),yMax=Math.max(...yValues);
      context.strokeStyle=root.getComputedStyle?.(samples).color||'#28699b';context.lineWidth=2.5;context.beginPath();
      bounded.forEach(({x,y},index)=>{
       const px=xMax===xMin?240:5+470*(x-xMin)/(xMax-xMin);
       const py=yMax===yMin?40:75-70*(y-yMin)/(yMax-yMin);
       if(index)context.lineTo(px,py);else context.moveTo(px,py);
      });
      context.stroke();samples.append(canvas);
     }
    }
   }
   if(preview.label)samples.append(make('small',preview.label));
   if(preview.detail)samples.append(make('small',preview.detail));
  }
  function startPreviews(){
   for(const node of visiblePreviews){
    if(disposed||activePreviews>=previewConcurrency||previews.size>=previewLimit)break;
    visiblePreviews.delete(node);
    const target=previewTargets.get(node);
    if(!target)continue;
    observer.unobserve(node);
    const {entry}=target;
    if(previews.has(entry.path))continue;
    previews.set(entry.path,null);
    activePreviews++;
    Promise.resolve().then(()=>loadPreview(entry.path,inventory.snapshotRef)).then(preview=>{
     if(disposed)return;
     const result=preview?{...preview,points:Array.isArray(preview.points)&&preview.points.length>128
      ?Array.from({length:128},(_,index)=>preview.points[Math.round(index*(preview.points.length-1)/127)]) : preview.points}:null;
     previews.set(entry.path,result);
     for(const current of previewTargets.values())if(current.entry.path===entry.path)drawPreview(current,result);
    }).catch(()=>{}).finally(()=>{activePreviews--;startPreviews();});
   }
  }
  const visibleEntries=()=>{const query=search.value.trim().toLowerCase();return entries.filter(entry=>entry.path.toLowerCase().includes(query)||entry.kind.toLowerCase().includes(query));};
  async function open(entry,control,resultView){
   if(opening||disposed)return;
   opening=true;control.disabled=true;
   try{await openReport(entry.path,inventory.snapshotRef,resultView);if(!disposed&&!container)dialog.close();}
   catch(error){if(!disposed)status.textContent=error.message;}
   finally{opening=false;control.disabled=false;}
  }
  for(const [id,label]of [['all','All'],...librarySources]){
   const control=button(label,()=>{source=id;render();});
   sourceControls.set(id,control);sources.append(control);
  }
  for(const [id,label]of [['list','List'],['cards','Cards']]){
   const control=button(label,()=>{view=id;try{storage?.setItem(storageKey,id);}catch{}render();});
   layoutControls.set(id,control);layout.append(control);
  }
  tools.append(search,layout);
  if(openFastDrop)tools.append(button('Fast DC drop',()=>{if(!container)dialog.close();openFastDrop();}));
  body.append(sources,tools,status,list);dialog.append(heading,body);
  function row(entry,focusSignal){
   const result=make('article');result.className='saved-report-entry';
   const slash=entry.path.lastIndexOf('/'),name=entry.path.slice(slash+1),folder=entry.path.slice(0,Math.max(0,slash));
   const title=button('',()=>open(entry,title));title.className='saved-report-open';title.title=entry.path;
   const badge=make('span',entry.kind);badge.className='saved-report-kind';
   title.append(make('strong',name),badge);if(folder)title.append(make('small',folder));
   const samples=view==='cards'?make('span'):null;
   if(samples){samples.className='saved-report-preview';title.append(samples);}
   const target={entry,badge,samples};
   if(previews.has(entry.path))drawPreview(target,previews.get(entry.path));
   if(observer&&samples){
    previewTargets.set(title,target);
    if(!previews.has(entry.path)&&previews.size<previewLimit)observer.observe(title);
   }
   result.append(title);
   const actions=make('div');actions.className='saved-report-actions';
   if(entry.family==='wayricad'&&/\.json$/i.test(entry.path)){
    for(const mode of ['2d','3d']){
     const control=button('Explore '+mode.toUpperCase()+' overlay',()=>open(entry,control,mode));
     control.className='quiet-button';actions.append(control);
    }
   }
   const canLink=entry.family!=='emerge'&&/\.(csv|tsv|raw|qraw|fft|prn|txt|json)$/i.test(entry.path);
   if(linkDrawing&&canLink)actions.append(button('Probe in drawing',()=>{
    try{linkDrawing(entry.path,inventory.snapshotRef);}catch(error){status.textContent=error.message;}
   }));
   if(linkReport&&locateSignal&&canLink){
    const linked=make('div');linked.className='saved-report-link';
    const control=button('Link hover probes',async()=>{
     const ticket=++linkTicket;control.disabled=true;status.textContent='Loading saved samples…';
     try{
      const signals=await linkReport(entry.path,inventory.snapshotRef);
      if(disposed||ticket!==linkTicket||!signals)return;
      linkedResult={path:entry.path,signals};render(entry.path);
      status.textContent='Select a signal or hover its net on the drawing.';
     }catch(error){if(!disposed&&ticket===linkTicket)status.textContent=error.message;}
     finally{control.disabled=false;}
    });
    control.className='quiet-button';actions.append(control);result.append(actions,linked);
    if(linkedResult?.path===entry.path){
     const {signals}=linkedResult;
     const select=make('select');select.setAttribute('aria-label','Saved waveform signal');
     const prompt=make('option','Select a saved voltage signal…');prompt.value='';select.append(prompt);
     signals.slice(0,2000).forEach((signal,index)=>{const option=make('option',signal.series.name+' · '+signal.plot.title);option.value=String(index);select.append(option);});
     select.onchange=()=>{if(select.value!==''){locateSignal(signals[Number(select.value)]);if(!container)dialog.close();}};
     linked.append(select);
     if(focusSignal===entry.path)queueMicrotask(()=>select.focus());
    }
   }else if(actions.children.length)result.append(actions);
   return result;
  }
  function render(focusSignal){
   for(const [id,control]of sourceControls)control.setAttribute('aria-pressed',String(id===source));
   for(const [id,control]of layoutControls)control.setAttribute('aria-pressed',String(id===view));
   observer?.disconnect();visiblePreviews.clear();previewTargets.clear();
   list.setAttribute('data-layout',view);list.replaceChildren();
   if(!inventory){status.textContent=loadError||'Finding saved results…';return;}
   const matching=visibleEntries();
   let count=0;
   for(const [id,label]of librarySources){
    if(source!=='all'&&source!==id)continue;
    const items=matching.filter(entry=>entry.family===id);
    if(!items.length)continue;
    const section=make('section'),cards=make('div');cards.className='saved-report-items';
    section.append(make('h3',label),cards);list.append(section);
    for(const entry of items.slice(0,100))cards.append(row(entry,focusSignal));
    if(items.length>100)section.append(make('p','Showing 100 results. Search to narrow the list.'));
    count+=items.length;
   }
   status.textContent=count?count+' saved result'+(count===1?'':'s'):search.value.trim()?'No matching results.':'No saved results in this section.';
   if(inventory.truncated)status.textContent+=' · Partial project listing';
  }
  search.oninput=render;
  function dispose(){disposed=true;observer?.disconnect();visiblePreviews.clear();previewTargets.clear();dialog.remove();}
  if(container){
   dialog.close=dispose;
   container.append(dialog);
  }else{
   dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const box=dialog.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();
   });
   dialog.addEventListener('close',dispose,{once:true});
   document.body.append(dialog);dialog.showModal();
  }
  render();
  Promise.resolve().then(loadInventory).then(result=>{
   if(disposed)return;
   inventory=result;
   entries=libraryEntries(result,classify);
   render();
  }).catch(error=>{if(!disposed){loadError=error.message;render();}});
  return dialog;
 }
 const API={catalogue,match,matchDevice,hasProbes,cursorSample,mount,mountHover,preview,libraryEntries,openLibrary};root.KiCadSimulationResults=API;if(typeof module==='object'&&module.exports)module.exports=API;
})(globalThis);
