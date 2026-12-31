/* Read-only fabrication workspace. Clear polarity is isolated to each layer film. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;},canvas=$('canvas'),ctx=canvas.getContext('2d'),scratch=make('canvas'),C=KiCadGerberCamera,layers=[],jobs=[],pointers=new Map(),mobile=matchMedia('(max-width:760px)');
 let inspector=null;
 let camera={scale:10,x:0,y:0},measurement=false,points=[],drag=null,pinchStart=null,generation=0,failed=[],loading=false,frame=0,analysisCache=null,setSources=null,setResolve=null;
 const query=new URLSearchParams(location.search),scope=Object.fromEntries(['repository','ref','provider','host'].filter(k=>query.has(k)).map(k=>[k,query.get(k)])),candidate=p=>KiCadGerberRenderer.isFabricationPath(p);
 const size=()=>({width:canvas.clientWidth,height:canvas.clientHeight}),world=p=>C.world(camera,p,size()),screen=p=>C.screen(camera,p,size()),say=(text,error=false)=>{$('status').textContent=text;$('status').dataset.error=String(error);};
 function draw(){if(!frame)frame=requestAnimationFrame(paint);}
 function paint(){frame=0;const s=size(),ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(8000000/Math.max(1,s.width*s.height))),w=Math.max(1,Math.round(s.width*ratio)),h=Math.max(1,Math.round(s.height*ratio));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
  // Draw silk above copper without changing the saved matrix order for the stack.
  const films=inspector?[...layers].sort((a,b)=>paintOrder(a)-paintOrder(b)):layers;
  for(const layer of films)if(layer.visible){const film=scratch;if(film.width!==w||film.height!==h){film.width=w;film.height=h;}const f=film.getContext('2d');f.setTransform(1,0,0,1,0,0);f.clearRect(0,0,w,h);f.setTransform(ratio,0,0,ratio,0,0);KiCadGerberRenderer.paint(f,{world_to_screen:screen,zoom:camera.scale,flipped:false},layer.model.primitives,layer.color);ctx.globalAlpha=layer.opacity;ctx.drawImage(film,0,0);}ctx.globalAlpha=1;ctx.setTransform(ratio,0,0,ratio,0,0);
  if(points.length){ctx.strokeStyle=ctx.fillStyle='#fff';ctx.lineWidth=2;ctx.beginPath();points.forEach((p,i)=>{const q=screen(p);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});ctx.stroke();for(const p of points){const q=screen(p);ctx.beginPath();ctx.arc(q.x,q.y,4,0,Math.PI*2);ctx.fill();}}
  inspector?.paint(ctx,screen,camera.scale);
  $('zoomLevel').value=camera.scale.toFixed(camera.scale<1?2:1)+' px/mm';$('emptyState').hidden=layers.length>0;
 }
 function panel(name,toggle=false){if(toggle&&mobile.matches&&document.body.dataset.panel===name)name='none';if(!mobile.matches&&name==='none')name='layers';document.body.dataset.panel=name;$('layersPane').hidden=name==='analysis';$('analysisPane').hidden=name!=='analysis';for(const [id,value]of [['layerPanel','layers'],['analysisPanel','analysis']]){const selected=name===value;$(id).setAttribute('aria-pressed',String(selected));$(id).setAttribute('aria-expanded',String(selected));}draw();}
 function paintOrder({model}){
  if(model.odbRole==='profile')return 6;
  if(model.odbRole==='drill')return 5;
  if(model.odbRole==='silk_screen')return 4;
  if(model.odbSide==='Top copper')return 2;
  return model.odbSide?1:3;
 }
 function controls(){const visible=layers.some(l=>l.visible);if(!visible&&measurement)measure();for(const id of ['fit','zoomIn','zoomOut','measure'])$(id).disabled=!visible;for(const id of ['analyze','export','showAll','hideAll','clear'])$(id).disabled=!layers.length&&!failed.length&&!jobs.length;$('repository').disabled=!scope.repository||loading;$('layerCount').textContent=layers.length;}
 function sameSources(){return analysisCache&&analysisCache.sources.length===layers.length&&layers.every((l,i)=>l.model===analysisCache.sources[i].model&&l.path===analysisCache.sources[i].path);}
 function cachedAnalysis(criteria){const key=JSON.stringify(criteria);if(!sameSources()||analysisCache.key!==key)analysisCache={key,sources:layers.map(l=>({path:l.path,model:l.model})),result:KiCadGerberAnalysis.analyze(layers,criteria)};return analysisCache.result;}
 function report(){const minTrack=Number($('track').value),minDrill=Number($('drill').value);if(!Number.isFinite(minTrack)||!Number.isFinite(minDrill)||minTrack<0||minDrill<0)throw Error('Criteria must be finite, nonnegative millimetres.');const result=cachedAnalysis({minTrack,minDrill});return {...result,...(failed.length?{coverage:'partial',failedFiles:failed.slice()}:{}),jobs:jobs.map(j=>({path:j.path,sha256:j.sha256,files:j.model.files,metadata:j.model.metadata,warnings:j.model.warnings}))};}
 function statisticsTable(rows,headings){const table=make('table');table.className='analysis-table';const head=make('tr');for(const label of headings)head.append(make('th',label));const thead=make('thead');thead.append(head);table.append(thead);const body=make('tbody');for(const cells of rows){const row=make('tr');for(const cell of cells)row.append(make('td',cell));body.append(row);}table.append(body);return table;}
 function metric(label,value){const n=make('div');n.className='metric';n.append(make('strong',value),make('small',label));return n;}
 function analyze(){try{const result=report(),host=$('analysis');host.replaceChildren();const metrics=make('div');metrics.className='analysis-metrics';metrics.append(metric('Layers',result.totals.layers),metric('Drill hits',result.totals.drillHits),metric('Operations',result.totals.primitives),metric('Findings',result.diagnostics.length+failed.length));host.append(metrics);const coverage=make('p',!layers.length?'Import files to inspect their geometry.':result.coverage==='partial'?'Partial coverage · review unsupported or failed files.':'Parsed geometry · source files retained');coverage.className='coverage'+(result.coverage==='partial'?' warning':'');host.append(coverage);if(result.bounds)host.append(make('p',`Source extents ${result.bounds.width.toFixed(3)} × ${result.bounds.height.toFixed(3)} mm`));
  for(const l of result.layers){
   const details=make('details');details.className='analysis-section';details.append(make('summary',l.role.name+' · '+l.path),make('p',`Role from ${l.role.source==='odb'?'ODB++ matrix':l.role.source==='x2'?'saved X2 attribute':l.role.source==='filename'?'filename inference':l.role.source==='job'?'Gerber job metadata':'unknown source'} · ${l.counts.primitives} operations${l.minStroke===null?'':` · minimum rendered stroke ${l.minStroke.toFixed(4)} mm`}`));
   const rows=[['Dark / clear operations',`${l.counts.dark} / ${l.counts.clear}`],['Lines / arcs',`${l.objects.line} / ${l.objects.arc}`],['Circles / polygons',`${l.objects.circle} / ${l.objects.polygon}`],['Used aperture / tool IDs',String(l.usedTools.length)],['Rendered path length (mm)',l.metrics.pathLength.toFixed(3)]];
   if(l.bounds){const b=l.bounds;rows.push(['Extents W × H (mm)',`${b.width.toFixed(3)} × ${b.height.toFixed(3)}`],['Source X range (mm)',`${b.minX.toFixed(3)} to ${b.maxX.toFixed(3)}`],['Source Y range (mm)',`${(-b.maxY).toFixed(3)} to ${(-b.minY).toFixed(3)}`],['Extent rectangle (mm²)',l.metrics.envelopeArea.toFixed(3)]);}
   if(l.metrics.computedAreaOperations)rows.push(['Dark operation areas (mm²)',l.metrics.darkOperationArea.toFixed(4)],['Clear operation areas (mm²)',l.metrics.clearOperationArea.toFixed(4)]);
   details.append(statisticsTable(rows,['Saved geometry','Value']));
   details.append(make('p',`Area computed for ${l.metrics.computedAreaOperations} operations; ${l.metrics.omittedAreaOperations} omitted. Sums count overlaps and repeated hits, before clear subtraction. Extent rectangle is not board area. Path length includes obround flash centre lines; it is not electrical routing length.`));
   if(l.drillDiameters.length){details.append(make('h3','Drill tool sizes'),statisticsTable(l.drillDiameters.slice(0,60).map(d=>[d.diameter.toFixed(4),String(d.count)]),['Diameter (mm)','Hits / slots']));if(l.drillDiameters.length>60)details.append(make('p','First 60 sizes shown; export JSON for the full inventory.'));}
   if(l.usedTools.length){details.append(make('h3','Used aperture / tool operations'),statisticsTable(l.usedTools.slice(0,60).map(t=>[t.reference,String(t.operations),`${t.dark} / ${t.clear}`]),['ID','Operations','Dark / clear']));if(l.usedTools.length>60)details.append(make('p','First 60 IDs shown; export JSON for the full inventory.'));details.append(make('p','Only IDs used by parsed geometry are counted. Unused declarations and omitted operations are not included.'));}
   if(Object.keys(l.fileAttributes).length||l.objectAttributeExamples.length){const attributes=make('details');attributes.append(make('summary','Saved X2 attributes'),make('pre',JSON.stringify({file:l.fileAttributes,objectExamples:l.objectAttributeExamples},null,2)));if(l.objectAttributeExamplesTruncated)attributes.append(make('small','First 64 unique object attribute sets shown; these are saved fabrication attributes, not reconstructed electrical connectivity.'));details.append(attributes);}
   host.append(details);
  }
  const grouped=new Map();for(const diagnostic of result.diagnostics){const key=JSON.stringify([diagnostic.path,diagnostic.code,diagnostic.message]),entry=grouped.get(key);if(entry)entry.count++;else grouped.set(key,{...diagnostic,count:1});}for(const diagnostic of grouped.values()){const n=make('div',diagnostic.message);n.className='finding';n.append(make('small',(diagnostic.path||'Imported set')+(diagnostic.count>1?` · ${diagnostic.count} occurrences`:'')));host.append(n);}for(const error of failed){const n=make('div',error);n.className='finding';host.append(n);}$('findingCount').textContent=result.diagnostics.length+failed.length;return result;
 }catch(e){say(e.message,true);}}
 function fit(){const result=sameSources()?analysisCache.result:cachedAnalysis({}),visible=new Set(layers.filter(l=>l.visible).map(l=>l.path)),all=result.layers.filter(l=>visible.has(l.path)&&l.bounds).map(l=>l.bounds),bounds=all.length?{minX:Math.min(...all.map(b=>b.minX)),minY:Math.min(...all.map(b=>b.minY)),maxX:Math.max(...all.map(b=>b.maxX)),maxY:Math.max(...all.map(b=>b.maxY))}:null;if(bounds){bounds.width=bounds.maxX-bounds.minX;bounds.height=bounds.maxY-bounds.minY;}const next=C.fit(bounds,size());if(next)camera=next;draw();}
 function remove(layer){layer.film?.getContext('2d')?.clearRect(0,0,layer.film.width,layer.film.height);if(layer.film)layer.film.width=layer.film.height=0;layers.splice(layers.indexOf(layer),1);inspector?.remove();rows();draw();analyze();}
 const collapsedGroups=new Set();
 function layerGroup(role){
  const type=role.name.split(',')[0].toLowerCase().replace(/[ _-]/g,'');
  if(type.includes('copper'))return 'Copper';
  if(type.includes('soldermask'))return 'Solder mask';
  if(/silkscreen|legend/.test(type))return 'Silkscreen';
  if(type.includes('paste'))return 'Paste';
  if(/drill|plated|^via/.test(type))return 'Drill';
  if(/profile|outline|rout/.test(type))return 'Outline & routing';
  if(type.includes('component'))return 'Components';
  return 'Other';
 }
 function appendLayerGroup(host,name,entries){
  const group=make('section'),header=make('div'),toggle=make('button'),all=make('input'),body=make('div'),checks=[];
  group.className='layer-group';group.setAttribute('aria-label',name);
  header.className='layer-group-header';toggle.type='button';toggle.append(make('span',name),make('small',entries.length));
  body.id='layers-'+name.toLowerCase().replace(/[^a-z]+/g,'-');toggle.setAttribute('aria-controls',body.id);
  function expand(open){body.hidden=!open;toggle.setAttribute('aria-expanded',String(open));}
  expand(!collapsedGroups.has(name));
  toggle.onclick=()=>{if(body.hidden)collapsedGroups.delete(name);else collapsedGroups.add(name);expand(body.hidden);};
  all.type='checkbox';all.setAttribute('aria-label','Show all '+name+' layers');
  function sync(){
   const available=checks.filter(c=>!c.disabled),visible=available.filter(c=>c.checked).length;
   all.disabled=!available.length;all.checked=visible>0&&visible===available.length;all.indeterminate=visible>0&&!all.checked;
  }
  all.onchange=()=>{entries.forEach(({layer},i)=>{layer.visible=checks[i].checked=all.checked&&!layer.blocked;});sync();controls();draw();};
  header.append(all,toggle);group.append(header,body);
  for(const {layer:l,role} of entries){
   const row=make('div'),head=make('div'),label=make('label'),check=make('input'),removeButton=make('button','×');
   row.className='layer';head.className='layer-header';check.type='checkbox';check.checked=l.visible;check.disabled=!!l.blocked;
   checks.push(check);check.onchange=()=>{l.visible=check.checked;sync();controls();draw();};
   label.title=l.path;label.append(check,make('bdi',role.source==='odb'?l.path.split('/').pop():l.path));
   removeButton.type='button';removeButton.title='Remove '+l.path;removeButton.setAttribute('aria-label',removeButton.title);removeButton.onclick=()=>remove(l);
   head.append(label,removeButton);
   const source=role.source==='odb'?'ODB++':role.source==='x2'?'X2':role.source==='job'?'job metadata':role.source==='filename'?'inferred':'unclassified';
   const meta=make('small',role.name+' · '+source+' · '+l.model.primitives.length+' operations');
   meta.className='layer-meta';meta.title=meta.textContent;
   if(role.source==='odb'){
    meta.textContent=l.model.primitives.length.toLocaleString()+' ops';
    if(l.model.odbSide)meta.textContent=l.model.odbSide+' · '+meta.textContent;
   }
   const tools=make('div'),color=make('input'),opacity=make('input'),amount=make('output');
   tools.className='layer-controls';color.type='color';color.value=l.color;color.setAttribute('aria-label',l.path+' color');
   color.oninput=()=>{l.color=color.value;draw();};
   opacity.type='range';opacity.min=0;opacity.max=1;opacity.step=.05;opacity.value=l.opacity;opacity.setAttribute('aria-label',l.path+' opacity');
   function updateAmount(){amount.value=Math.round(l.opacity*100)+'%';opacity.setAttribute('aria-valuetext',amount.value);}
   updateAmount();opacity.oninput=()=>{l.opacity=Number(opacity.value);updateAmount();draw();};
   tools.append(color,opacity,amount);row.append(head,meta,tools);body.append(row);
  }
  sync();host.append(group);
 }
 function rows(){
  const host=$('layers'),groups=new Map();host.replaceChildren();
  if(!layers.length){collapsedGroups.clear();host.append(make('p','No fabrication files loaded.'));}
  for(const layer of layers){
   const role=KiCadGerberAnalysis.role(layer.path,layer.model),name=layerGroup(role);
   if(!groups.has(name))groups.set(name,[]);
   groups.get(name).push({layer,role});
  }
  const order=['Copper','Drill','Silkscreen','Solder mask','Paste','Outline & routing','Other'];
  const groupsToShow=layers[0]?.model.kind==='odb'?[...groups].sort(([a],[b])=>order.indexOf(a)-order.indexOf(b)):groups;
  for(const [name,entries] of groupsToShow)appendLayerGroup(host,name,entries);
  for(const job of jobs){const item=make('details'),summary=make('summary',job.path+' · '+job.model.files.length+' declared files'),body=make('pre',JSON.stringify(job.model.metadata,null,2));item.className='layer fabrication-job';item.append(summary,make('small','Saved Gerber job metadata · SHA-256 '+job.sha256),body);for(const f of job.model.files)item.append(make('p',f.path+(f.fileFunction?' · '+f.fileFunction:'')));host.append(item);}controls();}
 function layerColor(path,model){const role=KiCadGerberAnalysis.role(path,model).name,layer=KiCadLayerColors.fabricationLayer(role);return layer?KiCadLayerColors.hexFor(layer):/drill|plated/i.test(role)?'#1ac4d2':'#c2c2c2';}
 async function load(entries,{resolve,notes=[]}={}){
  const token=++generation;loading=true;controls();say('Loading fabrication files…');let bytes=layers.reduce((n,l)=>n+l.bytes,0)+jobs.reduce((n,j)=>n+j.bytes,0),operations=layers.reduce((n,l)=>n+l.model.primitives.length,0),errors=[...notes];
  const pending=entries.filter(e=>e.odb||candidate(e.path)),visited=new Set();if(pending.length>128){loading=false;controls();say('Select a fabrication set with at most 128 candidate files.',true);return;}
  try{for(let index=0;index<pending.length;index++){
   const entry=pending[index];if(token!==generation)return;if(visited.has(entry.path)||jobs.some(j=>j.path===entry.path))continue;visited.add(entry.path);const existing=layers.find(l=>l.path===entry.path);
   if(entry.jobFile?.filePolarity==='Negative'){if(existing){existing.visible=false;existing.blocked=true;}errors.push(entry.path+': Negative job-file image polarity is unsupported; layer hidden/not rendered.');continue;}
   if(existing){if(entry.jobFile){existing.model.jobFile=entry.jobFile;analysisCache=null;}continue;}
   try{
    if(!KiCadGerberRenderer.isJobPath(entry.path)&&layers.length>=(entry.odb?32:16))throw Error(entry.odb?'Maximum 32 layers.':'Maximum 16 layers.');if(entry.size>8*1024*1024)throw Error('Maximum 8 MiB per file.');
    const text=await entry.read();if(token!==generation)return;const encoded=new TextEncoder().encode(text),size=encoded.length;if(size>8*1024*1024)throw Error('Maximum 8 MiB per file.');if(bytes+size>24*1024*1024)throw Error('Set exceeds 24 MiB.');
    const model=entry.odb?KiCadODB.build(text,entry.path,entry.odb):KiCadGerberRenderer.build(text,entry.path),digest=await crypto.subtle.digest('SHA-256',encoded),sha256=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');if(token!==generation)return;
    if(model.kind==='gerber-job'){
     if(jobs.length>=16)throw Error('Maximum 16 job manifests.');jobs.push({path:entry.path,model,bytes:size,sha256});bytes+=size;
     for(const file of model.files){const source=resolve?.(file.path);if(!source){errors.push(file.path+': referenced by '+entry.path+' but not selected. Import the job and its referenced files together (or their containing folder).');continue;}if(pending.length>=128)throw Error('Job expansion exceeds 128 files.');pending.push({...source,jobFile:{...file,jobPath:entry.path}});}continue;
    }
    if(entry.odb&&layers.reduce((sum,l)=>sum+(l.model.vertices||0),model.vertices)>1000000)throw Error('ODB++ preview exceeds one million points.');
    if(entry.odb&&model.warnings.length)errors.push(entry.path+': '+model.warnings.join(' '));
    if(entry.odb&&!model.primitives.length&&!model.warnings.length)continue;
    if(operations+model.primitives.length>200000)throw Error('Set exceeds 200,000 operations.');
    if(entry.jobFile){model.jobFile=entry.jobFile;if(entry.jobFile.filePolarity==='Negative')throw Error('Negative job-file image polarity is unsupported; layer not rendered.');if(entry.jobFile.fileFunction&&model.attributes?.FileFunction&&entry.jobFile.fileFunction!==model.attributes.FileFunction)model.warnings.push('Gerber job FileFunction differs from saved X2 FileFunction; X2 metadata is displayed.');}
    layers.push({path:entry.path,model,bytes:size,sha256,visible:entry.odb?.visible??true,color:layerColor(entry.path,model),opacity:entry.odb?.side?.startsWith('Inner') ? .35 : entry.odb?.side==='Bottom copper' ? .55 : .85});bytes+=size;operations+=model.primitives.length;
   }catch(e){errors.push(entry.path+': '+e.message);}
  }
  if(token!==generation)return;failed.push(...errors);failed=failed.slice(-100);rows();analyze();fit();if(entries[0]?.odb){
   say('ODB++ preview · '+layers.length+' layers · mm · Board step.'+(errors.length?' '+errors.join(' · '):''),!!errors.length);
  }else say(errors.length?errors.join('\n'):layers.length?`${layers.length} files loaded · all coordinates in mm${jobs.length?' · '+jobs.length+' job manifest(s)':''}`:jobs.length?'Job metadata loaded; no layer geometry was available.':'No supported fabrication files found.',!!errors.length);
  }finally{if(token===generation){loading=false;controls();}}
 }
 async function request(type,extra={}){const response=await (globalThis.KiCadChunkedReplies?KiCadChunkedReplies.send(chrome.runtime,{type,...scope,...extra}):chrome.runtime.sendMessage({type,...scope,...extra}));if(!response?.ok)throw Error(response?.error||'Project unavailable');return response.result;}
 function choose(entries,resolve,message){setSources=new Map(entries.map(e=>[e.path,e]));setResolve=resolve;const picker=$('projectSet');picker.replaceChildren();const placeholder=make('option','Choose a fabrication job or file…');placeholder.value='';picker.append(placeholder);for(const entry of entries){const option=make('option',entry.path);option.value=entry.path;picker.append(option);}picker.hidden=false;say(message);}
 async function openODB(entries,archiveFile){
  const token=++generation;
  loading=true;controls();say('Reading ODB++ matrix…');
  try{
   const steps=await KiCadODB.jobs(archiveFile?await KiCadODB.archive(archiveFile):entries);
   if(token!==generation)return;
   if(steps.length>1){
    choose(steps,null,'Choose a board or panel step.');
    $('projectSet').options[0].textContent='Choose ODB++ step…';
    return;
   }
   await showStep(steps[0]);
  }catch(error){if(token===generation)say(error.message,true);}
  finally{if(token===generation){loading=false;controls();}}
 }
 async function showStep(step){

  const token=++generation;loading=true;controls();
  try{
   const panel=/STEP-REPEAT/i.test(await KiCadODB.header(step))?await KiCadODBInspector.panel(step):null;
   if(!panel&&!step.sources.length)throw Error('No supported ODB++ features in this step.');
   const meta=panel?null:await KiCadODB.prepare(step);
   if(token!==generation)return;
   const choices=setSources;
   $('clear').onclick();
   if(choices?.get(step.path)===step){setSources=choices;$('projectSet').hidden=false;}
   if(panel){
    for(const {path,model,odb} of panel.sources){
     if(!model.primitives.length&&!model.warnings.length)continue;
     layers.push({path,model,bytes:0,sha256:null,visible:odb.visible,color:layerColor(path,model),opacity:odb.side==='Bottom copper' ? .55 : odb.side?.startsWith('Inner') ? .35 : .85});
     for(const w of model.warnings)failed.push(path+' '+w);
    }
    failed.push(...panel.notes);
    rows();analyze();fit();
    say('Panel · '+panel.count+(panel.count===1?' instance':' instances')+' · '+layers.length+' layers · mm '+failed.join(' · '),!!failed.length);
   }
   const pending=panel?null:load(step.sources,{notes:step.notes}),id=generation;
   await pending;
   if(id!==generation||!layers.length)return;
   try{
    const info=panel?.info||await KiCadODB.inspectStep(step,meta,layers);
    if(id!==generation)return;
    inspector=KiCadODBInspector.open({host:$('odb-inspect'),layers,info,notes:failed,draw,say,report,
     focus:p=>{camera={...camera,x:p.x,y:p.y};draw();}});
    draw();
    if(!panel&&step.notes.length>failed.length)say(step.notes.join(' · '),true);
   }catch(e){if(id===generation)say('ODB++ inspection unavailable. '+e.message,true);}
  }catch(e){if(token===generation)say(e.message,true);}
  finally{if(token===generation){loading=false;controls();}}
 }
 function localFiles(input){const sources=new Map();for(const f of input.files){if(sources.size>=4096){say('Folder has more than 4,096 files. Select a smaller fabrication folder.',true);return;}const path=f.webkitRelativePath||f.name;if(sources.has(path)){say('Duplicate local fabrication path: '+path,true);return;}sources.set(path,{path,size:f.size,read:async()=>/\.z$/i.test(path)?KiCadODB.textOf(path.toLowerCase(),new Uint8Array(await f.arrayBuffer())):f.text()});}const single=input.files.length===1?input.files[0]:null;input.value='';
 const entries=[...sources.values()];
 if(typeof KiCadODB!=='undefined'){
  if(single&&KiCadODB.archivePath(single.name))return openODB([],single);
  if(entries.some(e=>/(^|\/)matrix\/matrix$/i.test(e.path)))return openODB(entries);
 }
 const jobEntries=entries.filter(e=>KiCadGerberRenderer.isJobPath(e.path));if(jobEntries.length>1){choose(jobEntries,path=>sources.get(path),'Select one saved job to inspect its declared set.');return;}load(jobEntries.length?jobEntries:entries,{resolve:path=>sources.get(path)});}
 $('files').onchange=()=>localFiles($('files'));$('folder').onchange=()=>localFiles($('folder'));$('emptyImport').onclick=()=>$('files').click();
 const remoteEntry=path=>({path,read:async()=>{const file=await request('project-file',{file:path});if(typeof file?.content!=='string')throw Error('Fabrication file is unavailable at the requested revision.');return file.content;}});
 $('projectSet').onchange=()=>{const entry=setSources?.get($('projectSet').value);if(entry?.sources)showStep(entry);else if(entry)load([entry],{resolve:setResolve});};
 $('repository').onclick=async()=>{try{
  const selected=query.get('file');if(query.get('scan')!=='1'&&selected&&candidate(selected)){await load([remoteEntry(selected)],{resolve:remoteEntry});return;}
  const inventory=await request('project-inventory',{file:query.get('file')||'board.gbrjob'});if(/^[a-f0-9]{40}$/i.test(inventory.snapshotRef||'')){if((layers.length||jobs.length)&&scope.ref&&scope.ref!==inventory.snapshotRef)throw Error('Project revision changed. Clear the imported set before loading this revision.');scope.ref=inventory.snapshotRef;}const files=inventory.files.filter(f=>candidate(f.path)),jobFiles=files.filter(f=>KiCadGerberRenderer.isJobPath(f.path));
  if(jobFiles.length===1){await load([remoteEntry(jobFiles[0].path)],{resolve:remoteEntry});return;}
  if(jobFiles.length>1||files.length>16){choose((jobFiles.length?jobFiles:files).map(f=>remoteEntry(f.path)),remoteEntry,jobFiles.length?'Select one saved job to load its declared fabrication set.':'Select one file, or import a selected fabrication set of up to 16 layers.');return;}
  await load(files.map(f=>({...remoteEntry(f.path),size:f.size})),{resolve:remoteEntry});
 }catch(e){say(e.message,true);}};
 const zoom=factor=>{const s=size();camera=C.zoom(camera,factor,{x:s.width/2,y:s.height/2},s);draw();};
 function measure(){measurement=!measurement;points=[];$('measure').setAttribute('aria-pressed',String(measurement));canvas.dataset.measure=String(measurement);$('measurementStatus').value=measurement?'Select two points · unsnapped source coordinates':'Source coordinates · mm';draw();}
 $('fit').onclick=fit;$('zoomIn').onclick=()=>zoom(1.5);$('zoomOut').onclick=()=>zoom(1/1.5);$('measure').onclick=measure;$('layerPanel').onclick=()=>panel('layers',true);$('analysisPanel').onclick=()=>panel('analysis',true);$('closePanel').onclick=$('closeAnalysisPanel').onclick=()=>{panel('none');canvas.focus();};for(const [id,value]of [['showAll',true],['hideAll',false]])$(id).onclick=()=>{for(const l of layers)l.visible=value&&!l.blocked;rows();draw();};
 $('clear').onclick=()=>{inspector?.dispose();inspector=null;generation++;loading=false;for(const l of layers)if(l.film)l.film.width=l.film.height=0;layers.length=0;jobs.length=0;setSources=null;setResolve=null;$('projectSet').hidden=true;points=[];failed=[];if(measurement)measure();rows();draw();analyze();say('Imported set cleared. Source files were not changed.');};$('analyze').onclick=()=>{analyze();draw();};
 $('export').onclick=()=>{try{const data={schema:'pocket-kiview-fabrication-analysis/1',sourceRevision:scope.ref||null,sources:[...jobs,...layers].map(l=>({path:l.path,sha256:l.sha256})),analysis:report()},text=JSON.stringify(data,null,2);let native=null;try{native=window.top.AndroidKiCad||window.top.KiViewIOS;}catch{}if(native?.exportText){native.exportText('fabrication-analysis.json',text,'application/json');say('Analysis export requested.');return;}const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),a=make('a');a.href=url;a.download='fabrication-analysis.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){say(e.message,true);}};
 $('back').onclick=()=>KiCadSectionPages.closeToolTab();
 const local=e=>{const r=canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};};
 canvas.onpointerdown=e=>{canvas.focus();canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,local(e));if(pointers.size===1){drag={point:local(e),camera:{...camera},moved:false};pinchStart=null;}else if(pointers.size===2){pinchStart={points:[...pointers.values()],camera:{...camera}};if(drag)drag.moved=true;}};
 canvas.onpointermove=e=>{const p=local(e),w=world(p);$('position').value=`X ${w.x.toFixed(3)} · Y ${(-w.y).toFixed(3)} mm`;if(!pointers.has(e.pointerId))return;pointers.set(e.pointerId,p);if(pinchStart&&pointers.size===2)camera=C.pinch(pinchStart.camera,pinchStart.points,[...pointers.values()],size());else if(drag&&pointers.size===1){const dx=p.x-drag.point.x,dy=p.y-drag.point.y;if(Math.hypot(dx,dy)>3)drag.moved=true;camera={...drag.camera,x:drag.camera.x-dx/drag.camera.scale,y:drag.camera.y-dy/drag.camera.scale};}draw();};
 canvas.onpointerup=e=>{if(drag&&!drag.moved&&!measurement&&pointers.size===1)inspector?.pick(world(local(e)),camera.scale);if(drag&&!drag.moved&&measurement&&pointers.size===1){if(points.length===2)points=[];points.push(world(local(e)));$('measurementStatus').value=points.length===2?`${Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y).toFixed(4)} mm · unsnapped`:'Select second point';draw();}pointers.delete(e.pointerId);pinchStart=null;drag=pointers.size===1?{point:[...pointers.values()][0],camera:{...camera},moved:true}:null;};canvas.onpointercancel=()=>{pointers.clear();drag=pinchStart=null;};canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);canvas.ondblclick=()=>{if(!measurement)fit();};
 canvas.addEventListener('wheel',e=>{e.preventDefault();camera=C.zoom(camera,Math.exp(Math.max(-2,Math.min(2,-e.deltaY*.001))),local(e),size());draw();},{passive:false});canvas.onkeydown=e=>{if(e.key==='Escape'){points=[];if(measurement)measure();panel('none');draw();}else if(e.key.toLowerCase()==='f'||e.key==='0')fit();else if(e.key.toLowerCase()==='m'&&layers.some(l=>l.visible))measure();else if(e.key==='+'||e.key==='=')zoom(1.5);else if(e.key==='-')zoom(1/1.5);else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){camera.x+=e.key==='ArrowLeft'?-50/camera.scale:e.key==='ArrowRight'?50/camera.scale:0;camera.y+=e.key==='ArrowUp'?-50/camera.scale:e.key==='ArrowDown'?50/camera.scale:0;draw();}else return;e.preventDefault();};
 new ResizeObserver(draw).observe(canvas);mobile.addEventListener('change',()=>panel(mobile.matches?'none':document.body.dataset.panel));addEventListener('pagehide',()=>{generation++;cancelAnimationFrame(frame);scratch.width=scratch.height=0;for(const l of layers)if(l.film)l.film.width=l.film.height=0;});panel(mobile.matches?'none':'layers');rows();analyze();draw();if(scope.repository)$('repository').click();
})();