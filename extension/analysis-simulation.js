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
  let best=null,low=Infinity,high=-Infinity,step=0,previous=null,direction=0;
  for(const point of series.points){
   if(!Number.isFinite(point.x)||!Number.isFinite(point.y))continue;
   if(previous!==null){
    const order=Math.sign(point.x-previous);
    if(!direction)direction=order;
    else if(order===-direction)step++;
   }
   previous=point.x;
   if(cursor.sweep!==null&&step!==cursor.sweep)continue;
   low=Math.min(low,point.x);high=Math.max(high,point.x);
   if(!best||Math.abs(point.x-cursor.x)<Math.abs(best.x-cursor.x))best=point;
  }
  if((cursor.sweep===null&&step>0)||cursor.x<low||cursor.x>high)return null;
  return best;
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
 function mount({container=root.document.body,onSelect,onOpen}={}){
  const document=container.ownerDocument,make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const panel=make('section'),heading=make('div'),title=make('strong','Saved simulation'),close=make('button','×'),select=make('select'),canvas=make('canvas'),cursor=make('input'),value=make('output'),source=make('small'),open=make('button','Open full graph');
  panel.className='simulation-result-popover';panel.hidden=true;panel.setAttribute('aria-label','Saved simulation at selected net');panel.setAttribute('role','region');heading.className='simulation-result-heading';close.type=open.type='button';close.setAttribute('aria-label','Close saved simulation');select.setAttribute('aria-label','Saved signal');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Saved signal plot');cursor.type='range';cursor.min='0';cursor.step='1';cursor.setAttribute('aria-label','Saved sample');value.setAttribute('aria-live','polite');heading.append(title,close);panel.append(heading,select,canvas,cursor,value,source);if(onOpen)panel.append(open);container.append(panel);
  let entries=[],active=null,index=0,anchor={x:0,y:0},disposed=false;
  function position(){const box=panel.getBoundingClientRect(),width=root.innerWidth||document.documentElement.clientWidth,height=root.innerHeight||document.documentElement.clientHeight;panel.style.left=Math.max(8,Math.min(anchor.x+12,width-box.width-8))+'px';panel.style.top=Math.max(8,Math.min(anchor.y+12,height-box.height-8))+'px';}
  function draw(){
   if(!active||disposed||panel.hidden)return;
   const points=active.series.points,rect=canvas.getBoundingClientRect(),w=Math.max(1,rect.width),h=130,dpr=Math.min(root.devicePixelRatio||1,2);canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
   let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
   for(const p of points)if(Number.isFinite(p.x)&&Number.isFinite(p.y)){xmin=Math.min(xmin,p.x);xmax=Math.max(xmax,p.x);ymin=Math.min(ymin,p.y);ymax=Math.max(ymax,p.y);}
   if(!Number.isFinite(xmin)){value.textContent='No finite saved samples.';return;}
   if(xmin===xmax){xmin-=.5;xmax+=.5;}if(ymin===ymax){ymin-=.5;ymax+=.5;}
   const sx=x=>8+(x-xmin)/(xmax-xmin)*(w-16),sy=y=>8+(ymax-y)/(ymax-ymin)*(h-28);
   ctx.strokeStyle='#229dc8';ctx.lineWidth=1.5;ctx.beginPath();let started=false;for(const p of points){if(!Number.isFinite(p.x)||!Number.isFinite(p.y)){started=false;continue;}if(started)ctx.lineTo(sx(p.x),sy(p.y));else{ctx.moveTo(sx(p.x),sy(p.y));started=true;}}ctx.stroke();
   const p=points[index];if(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)){ctx.fillStyle='#e17c38';ctx.beginPath();ctx.arc(sx(p.x),sy(p.y),3.5,0,Math.PI*2);ctx.fill();}
   ctx.fillStyle='#657b89';ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText(format(xmin),8,h-3);ctx.textAlign='right';ctx.fillText(format(xmax),w-8,h-3);
   value.textContent=p?active.plot.xLabel+': '+format(p.x)+' · '+format(p.y)+(active.series.signal.unit?' '+active.series.signal.unit:'')+' · sample '+(index+1)+'/'+points.length:'';
  }
  function choose(){active=entries[Number(select.value)]||null;if(!active)return;index=Math.max(0,active.series.points.indexOf(cursorSample(active)));cursor.max=String(active.series.points.length-1);cursor.value=String(index);title.textContent=active.familyLabel;source.textContent=active.resultPath+' · '+active.plot.title+' · saved data';draw();onSelect?.(active);position();}
  function hide(){panel.hidden=true;entries=[];active=null;}
  close.onclick=hide;select.onchange=choose;cursor.oninput=()=>{index=Number(cursor.value);draw();};open.onclick=()=>{if(active)onOpen(active);};
  canvas.addEventListener('pointerdown',event=>{if(!active)return;const points=active.series.points,rect=canvas.getBoundingClientRect();let min=Infinity,max=-Infinity;for(const p of points)if(Number.isFinite(p.x)){min=Math.min(min,p.x);max=Math.max(max,p.x);}const x=min+Math.max(0,Math.min(1,(event.clientX-rect.left-8)/(rect.width-16)))*(max-min);let distance=Infinity;for(let i=0;i<points.length;i++){const next=Math.abs(points[i].x-x);if(next<distance){distance=next;index=i;}}cursor.value=String(index);draw();});
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();hide();}});
  const resize=()=>{if(!panel.hidden){position();draw();}};root.addEventListener('resize',resize);
  return {move(point){if(disposed||panel.hidden||!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return;anchor=point;position();},show({report,selection,anchor:point}){if(disposed)return [];entries=match(report,selection);if(!entries.length){hide();return [];}anchor=point&&Number.isFinite(point.x)&&Number.isFinite(point.y)?point:{x:8,y:8};title.textContent=selection.qualifiedNetName||selection.netName;select.replaceChildren();entries.forEach((entry,i)=>{const option=make('option',entry.series.name+' · '+entry.plot.title);option.value=String(i);select.append(option);});panel.hidden=false;choose();return entries;},hide,dispose(){disposed=true;root.removeEventListener('resize',resize);panel.remove();entries=[];active=null;}};
 }

 function mountHover(container){
  const document=container.ownerDocument,panel=document.createElement('section'),title=document.createElement('strong'),canvas=document.createElement('canvas'),labels=document.createElement('small');
  panel.className='simulation-result-popover simulation-hover-probe';panel.hidden=true;panel.setAttribute('aria-hidden','true');
  canvas.width=240;canvas.height=76;panel.append(title,canvas,labels);container.append(panel);
  const ctx=canvas.getContext('2d'),cache=new WeakMap();
  let active=null;
  function samples(series){
   if(!cache.has(series)){
    const points=samplePreview(series.points);
    let last=series.points.length-1;
    while(last>=0&&!Number.isFinite(series.points[last].y))last--;
    cache.set(series,{points,last:series.points[last]});
   }
   return cache.get(series);
  }
  function show(entries,x,y){
   if(!entries.length){hide();return;}
   const shown=entries.slice(0,4);
   if(!active||shown.length!==active.length||shown.some((entry,i)=>active[i]!==entry)){
    active=shown;
    const single=shown.length===1;
    title.textContent=single?shown[0].series.name:shown.length+' saved traces';
    labels.textContent=shown.map(entry=>{
     const {series,cursor}=entry,unit=series.signal.unit,point=cursor?cursorSample(entry):samples(series).last;
     const caption=single?(cursor?'Cursor sample':'Last sample'):series.name;
     return caption+' '+(point?format(point.y)+(unit?' '+unit:''):'unavailable')+
      (point&&cursor?' at '+format(point.x)+' '+entry.plot.xLabel:'');
    }).join(' · ');
    canvas.hidden=!single;
    if(single&&ctx){
     const {points}=samples(shown[0].series);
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
