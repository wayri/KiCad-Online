/* Experimental, explicit-input DC copper screening. Never edits source files. */
((root)=>{'use strict';
 const workerURL=root.document?.currentScript?.src?new URL('fast-pi-worker.js',root.document.currentScript.src).href:null;
 const value=x=>x&&typeof x==='object'&&!Array.isArray(x)?x.quoted:x;
 const kind=x=>Array.isArray(x)?String(value(x[0])):'';
 const child=(n,k)=>Array.isArray(n)?n.find(x=>kind(x)===k):undefined;
 let nextFieldMask=0;
 function boardInfo(ast){
  const nets=new Map(),remember=n=>{const raw=value(n[1]),legacy=n.length>2||typeof raw==='number',id=legacy?Number(raw):String(raw??'');if((legacy&&(!Number.isInteger(id)||id<=0))||id==='')return;const name=String(value(n[2])??raw);if(!nets.has(id)||n.length>2)nets.set(id,{id,name});};
  for(const n of ast){if(kind(n)==='net')remember(n);else if(Array.isArray(n)){const net=child(n,'net');if(net)remember(net);if(kind(n)==='footprint')for(const pad of n.filter(x=>kind(x)==='pad')){const net=child(pad,'net');if(net)remember(net);}}}
  return {nets:[...nets.values()],layers:(child(ast,'layers')||[]).filter(Array.isArray).map(x=>String(value(x[1]))).filter(x=>x.endsWith('.Cu'))};
 }
 const nominalCopperMm=0.035;
 const positiveThickness=form=>{
  const raw=value(form?.[1]),n=typeof raw==='number'?raw:NaN;
  return Number.isFinite(n)&&n>0?n:null;
 };
 const physicalLayers=ast=>(child(child(ast,'setup'),'stackup')||[]).filter(row=>kind(row)==='layer');
 function thicknessFor(row){
  const values=row.filter(form=>kind(form)==='thickness').map(positiveThickness);
  return values.length&&values.every(n=>n!==null)?values.reduce((sum,n)=>sum+n,0):null;
 }
 function savedStackup(ast,layers=boardInfo(ast).layers){
  let depth=0;const copper=[];
  for(const row of physicalLayers(ast)){
   const name=String(value(row[1]));
   if(!name.endsWith('.Cu')&&!name.startsWith('dielectric '))continue;
   const thickness=thicknessFor(row);
   if(!thickness||(name.endsWith('.Cu')&&row.filter(form=>kind(form)==='thickness').length!==1))return [];
   if(name.endsWith('.Cu'))copper.push({name,zMm:depth+thickness/2,thicknessMm:thickness});
   depth+=thickness;
  }
  if(copper.length!==layers.length||copper.some((row,i)=>row.name!==layers[i]))return [];
  const origin=copper[0]?.zMm||0;
  return copper.map(row=>({...row,zMm:row.zMm-origin}));
 }
 function stackupDefaults(ast,names=boardInfo(ast).layers,fallbackCopperMm=nominalCopperMm){
  const saved=savedStackup(ast,names),thickness=positiveThickness(child(child(ast,'general'),'thickness'));
  if(saved.length)return {layers:saved,source:'saved',thickness,assumedCopper:false};
  const explicit=new Map();
  for(const row of physicalLayers(ast)){
   const name=String(value(row[1])),values=row.filter(form=>kind(form)==='thickness');
   if(names.includes(name)&&values.length===1&&positiveThickness(values[0]))explicit.set(name,positiveThickness(values[0]));
  }
  const layers=names.map(name=>({name,zMm:null,thicknessMm:explicit.get(name)??fallbackCopperMm}));
  const assumedCopper=layers.some(layer=>!explicit.has(layer.name));
  if(layers.length===1){layers[0].zMm=0;return {layers,source:'estimated',thickness,assumedCopper};}
  if(layers.length>1&&thickness){
   const span=thickness-(layers[0].thicknessMm+layers.at(-1).thicknessMm)/2,spacing=span/(layers.length-1);
   if(layers.slice(1).every((layer,i)=>spacing>(layer.thicknessMm+layers[i].thicknessMm)/2)){
    layers.forEach((layer,i)=>{layer.zMm=Number((i*spacing).toFixed(7));});
    return {layers,source:'estimated',thickness,assumedCopper};
   }
  }
  return {layers,source:'manual',thickness,assumedCopper};
 }
 // Saved pad centers are deterministic contacts, not inferred pin roles. Keep
 // typed net IDs and the same clockwise footprint transform as the renderer.
 function contactCandidates(ast,net,layers){
  const items=[],allowed=new Set(layers);let truncated=false;
  for(const footprint of ast){if(!['footprint','module'].includes(kind(footprint)))continue;const at=child(footprint,'at'),x=Number(value(at?.[1])),y=Number(value(at?.[2])),angle=-Number(value(at?.[3])??0)*Math.PI/180;if(![x,y,angle].every(Number.isFinite))continue;
   const property=footprint.find(n=>kind(n)==='property'&&value(n[1])==='Reference'),legacy=footprint.find(n=>kind(n)==='fp_text'&&value(n[1])==='reference'),reference=String(value(property?.[2])??value(legacy?.[2])??'Unnamed part');
   for(const pad of footprint){if(kind(pad)!=='pad'||value(child(pad,'net')?.[1])!==net)continue;const local=child(pad,'at'),px=Number(value(local?.[1])),py=Number(value(local?.[2]));if(![px,py].every(Number.isFinite))continue;const raw=(child(pad,'layers')||[]).slice(1).map(value),span=raw.includes('*.Cu')?layers:raw.filter(name=>allowed.has(name));
    const point={x:x+px*Math.cos(angle)-py*Math.sin(angle),y:y+px*Math.sin(angle)+py*Math.cos(angle)},pin=String(value(pad[1])??'');
    for(const layer of span){if(items.length===20000){truncated=true;break;}items.push({...point,layer,reference,pin,label:reference+' · pad '+pin+' · '+layer});}
    if(truncated)break;
   }if(truncated)break;
  }
  items.sort((a,b)=>a.reference.localeCompare(b.reference,undefined,{numeric:true})||a.pin.localeCompare(b.pin,undefined,{numeric:true})||layers.indexOf(a.layer)-layers.indexOf(b.layer));return {items,truncated};
 }
 async function createWorker(host=root,signal){
  const trusted=host.KiCadVSCodeContext?.fastPIWorkerUrl;
  if(!trusted)return new host.Worker(workerURL||new URL('fast-pi-worker.js',host.document.baseURI));
  const response=await host.fetch(trusted,{credentials:'omit',redirect:'error',signal});
  if(!response.ok)throw Error('Bundled Fast DC drop worker could not be read.');
  const bytes=await response.arrayBuffer();if(!bytes.byteLength||bytes.byteLength>256*1024)throw Error('Bundled Fast DC drop worker size is invalid.');
  const blob=host.URL.createObjectURL(new host.Blob([bytes],{type:'text/javascript'}));
  try{return new host.Worker(blob);}finally{host.URL.revokeObjectURL(blob);}
 }
 // Build geometry once per solved result/metric/layer, not on every camera frame.
 // Color buckets keep a large mesh to at most 64 SVG paths with original cells.
 function overlayGeometry(result,layer,metric,paletteName='wayricad'){
  if(!['wayricad','viridis','inferno','grayscale'].includes(paletteName))throw Error('Unknown field display palette.');if(paletteName!=='wayricad'&&!root.KiCadFastPIField?.color)throw Error('Field palette module unavailable.');
  const voltage=metric==='voltage',edgeValue=e=>metric==='density'?Math.abs(e.currentDensityAm2)/1e6:metric==='loss'?e.lossW:Math.abs(e.currentA),maximum=voltage?result.dropV:result.edges.reduce((m,e)=>Math.max(m,edgeValue(e)),0),buckets=Array.from({length:64},()=>[]);
  const stride=Math.max(1,Math.ceil(result.edges.length/12000));
  for(let i=0;i<result.edges.length;i+=stride){const e=result.edges[i],a=result.nodes[e.a],b=result.nodes[e.b];if(a.layer!==layer||b.layer!==layer||!Number.isFinite(a.voltageV)||!Number.isFinite(b.voltageV))continue;const v=voltage?Math.abs(result.nodes[result.sourceIndex].voltageV-(a.voltageV+b.voltageV)/2):edgeValue(e),ratio=maximum>0?Math.max(0,Math.min(1,v/maximum)):0;buckets[Math.round(ratio*63)].push(`M ${a.x} ${a.y} L ${b.x} ${b.y}`);}
  return {maximum,paths:buckets.flatMap((segments,i)=>segments.length?[{d:segments.join(' '),color:root.KiCadFastPIField?.color?'rgb('+root.KiCadFastPIField.color(i/63,paletteName).join(' ')+')':`hsl(${220-220*i/63} 95% 60%)`}]:[])};
 }
 // Net isolation is an identity operation, never a spatial copper-overlap
 // inference. Renderer metadata also covers valid saved copper without UUIDs.
 function isolationPrimitives(view,nets,path,net){
  if(!view||!net)return [];const available=new Set(view.primitives||[]),selected=new Set(),code=typeof net.id==='string'?'name:'+net.id:String(net.id);
  for(const item of nets||[])if(item.path===path&&(item.name===net.name||item.code===code||item.netId===net.id))for(const primitive of item.primitives||[])if(available.has(primitive))selected.add(primitive);
  for(const primitive of available)if(primitive.netName===net.name||primitive.netId===net.id||view.netNames?.get(primitive)===net.name)selected.add(primitive);
  return [...selected];
 }
 // Read only hit-tested, visible saved copper. Net numbers and quoted names
 // retain their types; coincident copper on different nets is a user choice.
 function contactTargets(view,point,info,nets=[],path){
  if(typeof view?.query!=='function')return [];
  const hits=view.query(point,5).slice(0,64).filter(p=>!p.hidden&&!p.hole&&['pad','via','track','arc','zone'].includes(p.kind));
  const distances=hits.map(p=>typeof view.pickDistance==='function'?view.pickDistance(p,point):0),best=Math.min(...distances),targets=new Map();
  for(let i=0;i<hits.length;i++){const primitive=hits[i];if(distances[i]>Math.max(.75,best+.5))continue;
   const mapped=nets.filter(n=>n.path===path&&n.primitives?.includes(primitive));
   const matches=info.nets.map((net,index)=>({net,index})).filter(({net})=>primitive.netId!==undefined?primitive.netId===net.id:primitive.netName!==undefined?primitive.netName===net.name:view.netNames?.get(primitive)!==undefined?view.netNames.get(primitive)===net.name:mapped.some(n=>n.netId===net.id||n.name===net.name));
   if(matches.length!==1)continue;const {net,index}=matches[0],layer=primitive.layer;if(!info.layers.includes(layer))continue;
   const key=JSON.stringify([net.id,layer]);if(!targets.has(key))targets.set(key,{netIndex:index,netId:net.id,netName:net.name,layer,x:point.x,y:point.y,label:net.name+' · '+layer,primitive});
  }return [...targets.values()];
 }
 function mount({files,currentFile,getCanvas,getNets,getSelectedNet,getScene=()=>null,experimentalPI=false}){
  const doc=root.document,make=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  let panel=null,worker=null,result=null,ast=null,points=[],armed=false,overlay=null,canvas=null,dead=false,timer=null,sourcePath=null,sourceContent=null,isolation=null,loadingController=null,generation=0,contactValidator=null,meshCache=null,meshGroup=null,screenGroup=null,lastViewBox='';
  let touchContact=null,suppressClickUntil=0,picker=null,pickerReturn=null,pickTarget=0,contactInfo=null,contactWizard=false,quickPicking=false,showingResults=false,paletteName='wayricad';
  const candidateCache=new Map();
  let submitTrace,resetReturn;
  function runTrace({route,currentA,assumptions={},file,fileContent}){
   if(dead||!panel||panel.hidden)throw Error('Open Fast DC drop before sending a trace calculation.');
   if(file!==sourcePath||file!==currentFile()||fileContent!==sourceContent||
    files.find(entry=>entry.path===file)?.content!==sourceContent){
    throw Error('The PCB changed. Recalculate the trace on the current board.');
   }
   return submitTrace(route,currentA,assumptions);
  }
  function closeContactPicker(){if(!picker)return;picker.close?.();picker.remove();picker=null;pickerReturn?.focus?.();pickerReturn=null;}
  function cancelPick(){armed=false;dcViewport?.setProbeMode?.(false);touchContact=null;if(canvas)canvas.style.cursor='';panel?.classList.remove?.('picking');syncPickControls();}const listeners=[];
  function resultMode(show){showingResults=show;if(!panel)return;for(const selector of ['.fast-pi-inputs','.fast-pi-actions','.fast-pi-intro'])for(const node of panel.querySelectorAll(selector))node.hidden=show;for(const selector of ['.fast-pi-result-metric','.fast-pi-display-control','.fast-pi-isolate','.fast-pi-result-layer','.fast-pi-palette-control']){const node=panel.querySelector(selector);if(node)node.hidden=!show;}const edit=panel.querySelector('.fast-pi-edit-inputs');if(edit)edit.hidden=!show;const back=panel.querySelector('.fast-pi-back-results');if(back)back.hidden=show||!result;updateResultInfo();panel.scrollTop=0;}
  function stop(){generation++;loadingController?.abort();loadingController=null;worker?.terminate();worker=null;clearTimeout(timer);timer=null;}
  function restoreIsolation(){if(!isolation)return;const {view,active,saved}=isolation;isolation=null;if(view.netPrimitives!==active)return;Object.assign(view,saved);view.draw();}
  function invalidate(){release3D();restoreIsolation();const toggle=panel?.querySelector('[name=isolate]');if(toggle)toggle.checked=false;result=null;resultMode(false);stop();overlay?.replaceChildren();panel?.querySelector('.fast-pi-output')?.replaceChildren();const legend=panel?.querySelector('.fast-pi-legend');if(legend){legend.textContent='';legend.setAttribute('aria-label','No result colour scale');}const solve=panel?.querySelector('.fast-pi-solve');if(solve)solve.disabled=false;}
  function clear(){resetReturn?.();release3D();result=null;quickPicking=false;contactWizard=false;closeContactPicker();resultMode(false);restoreIsolation();const toggle=panel?.querySelector('[name=isolate]');if(toggle)toggle.checked=false;stop();result=null;points=[];pickTarget=0;cancelPick();overlay?.replaceChildren();panel?.querySelector('.fast-pi-output')?.replaceChildren();const legend=panel?.querySelector('.fast-pi-legend');if(legend){legend.textContent='';legend.setAttribute('aria-label','No result colour scale');}updateContacts();}
  function hidePanel(){if(!panel||panel.hidden)return;panel.hidden=true;release3D();const pending=Boolean(worker||loadingController||timer);closeContactPicker();cancelPick();stop();restoreIsolation();const toggle=panel?.querySelector('[name=isolate]');if(toggle)toggle.checked=false;if(overlay)overlay.style.display='none';const solve=panel?.querySelector('.fast-pi-solve');if(solve)solve.disabled=!contactInfo?.nets.length;if(pending)panel.querySelector('.fast-pi-status').textContent='Solve stopped. Contacts and inputs retained; Run to retry.';}
  function currentContacts(index=Number(panel?.querySelector('[name=net]')?.value)){const info=contactInfo,net=info?.nets[index];if(!net)throw Error('Choose a copper net first.');let saved=candidateCache.get(net.id);if(!saved){if(!root.KiCadFastPI?.createContactValidator)throw Error('Reload the viewer to enable copper contact picking.');saved={...contactCandidates(ast,net.id,info.layers),net,validator:root.KiCadFastPI.createContactValidator(ast,net.id,info.layers.map(name=>({name})))};if(candidateCache.size>=16)candidateCache.delete(candidateCache.keys().next().value);candidateCache.set(net.id,saved);}contactValidator=saved.validator;return saved;}
  function updateContacts(){if(!panel)return;const summary=panel.querySelector('.fast-pi-contact-summary');if(summary){summary.hidden=!points[0]&&!points[1];const net=contactInfo?.nets[Number(panel.querySelector('[name=net]')?.value)];summary.textContent=(points[0]?'A source':'A not set')+' → '+(points[1]?'B load':'B not set')+(net?' · '+net.name:'');summary.title=points.filter(Boolean).map((p,i)=>(i?'B':'A')+': '+p.x.toFixed(4)+', '+p.y.toFixed(4)+' mm · '+p.layer).join(' / ');}for(const [index,name]of [[0,'source'],[1,'load']]){const button=panel.querySelector('.fast-pi-'+name),point=points[index];if(button){button.textContent=(index?'Load':'Source')+(point?' · '+(point.label||point.layer):' · choose pad');button.title=point?`${point.x.toFixed(4)}, ${point.y.toFixed(4)} mm · ${point.layer}`:'Choose a saved pad or tap copper';}const clear=panel.querySelector('.fast-pi-clear-'+name);if(clear)clear.disabled=!point;}}
  function setContact(point,index){const other=points[1-index];if(other&&other.layer===point.layer&&Math.hypot(other.x-point.x,other.y-point.y)<1e-9)throw Error('Choose a different pad for the '+(index?'load':'source')+'.');const saved=currentContacts();if(!saved.validator(point))throw Error('This saved pad center is not supported copper on the selected net and layer. Choose another pad or tap its copper.');invalidate();points[index]={x:point.x,y:point.y,layer:point.layer,...(point.label?{label:point.label}:{})};panel.querySelector('[name=layer]').value=point.layer;closeContactPicker();pickTarget=points[0]?1:0;if(points[0]&&points[1])cancelPick();updateContacts();syncPickControls();panel.querySelector('.fast-pi-status').textContent=points[0]&&points[1]?'Contacts set. Solve to check connectivity and calculate voltage drop.':(index?'Load set. Choose a source pad.':'Source set. Choose a load pad or tap load copper.');draw();}
  function armContact(index){quickPicking=false;currentContacts();closeContactPicker();pickTarget=index;armed=true;attach();if(!canvas){cancelPick();throw Error('PCB canvas is unavailable. Open the PCB layout and retry.');}canvas.style.cursor='crosshair';panel.classList.add('picking');syncPickControls();panel.querySelector('.fast-pi-status').textContent='Tap '+(index?'load':'source')+' copper. Nearby pads will appear as suggestions.';}
  function syncPickControls(){if(!panel)return;const button=panel.querySelector('.fast-pi-quick-pick');if(button){button.textContent=armed?'Pause picking':points[0]&&!points[1]?'Resume B':points[0]&&points[1]?'Change A':'Pick A → B';button.setAttribute('aria-pressed',String(armed));}const solve=panel.querySelector('.fast-pi-solve');if(solve)solve.hidden=armed;const replace=panel.querySelector('.fast-pi-replace-b');if(replace){replace.disabled=!points[0];replace.hidden=armed||!points[0];}}
  function pausePicking(){closeContactPicker();cancelPick();resultMode(false);panel.querySelector('.fast-pi-status').textContent='Picking paused. Pan or zoom the board, then '+(points[0]&&!points[1]?'Resume B.':'resume picking.');}
  function startQuick(index=points[0]&&!points[1]?1:0){closeContactPicker();quickPicking=true;contactWizard=false;pickTarget=index;armed=true;attach();if(!canvas){cancelPick();throw Error('Open the PCB layout before picking points.');}canvas.style.cursor='crosshair';panel.classList.add('picking');syncPickControls();panel.querySelector('.fast-pi-status').textContent=index?'2 · Click point B on '+currentContacts().net.name+'. Pause picking to pan or zoom.':'1 · Click point A on source copper. Net/layer are detected. Pause picking to pan or zoom.';}
  function acceptQuick(target){
   if(currentFile()!==sourcePath)throw Error('The drawing changed. Reopen Fast DC drop.');
   const net=panel.querySelector('[name=net]'),previousNet=net.value,previousLoad=points[1];if(pickTarget===0)net.value=String(target.netIndex);
   else if(contactInfo.nets[Number(net.value)]?.id!==target.netId)throw Error('Point B must be on the same net as point A. Source A is retained.');
   const index=pickTarget;let contact=target;try{
   if(!currentContacts().validator(contact)){
    const p=target.primitive;let snap;
    if(['pad','via'].includes(p?.kind)){if(Number.isFinite(p.x)&&Number.isFinite(p.y))snap={x:p.x,y:p.y};else if(p.points?.length)snap={x:p.points.reduce((sum,q)=>sum+q.x,0)/p.points.length,y:p.points.reduce((sum,q)=>sum+q.y,0)/p.points.length};}
    else if(p?.kind==='track'&&p.points?.length>=2){const [a,b]=p.points,dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.y-a.y)*dy)/(dx*dx+dy*dy||1)));snap={x:a.x+t*dx,y:a.y+t*dy};}
    if(snap)contact={...target,...snap};
   }
   if(index===0&&net.value!==previousNet)delete points[1];setContact(contact,index);
   }catch(error){net.value=previousNet;if(previousLoad)points[1]=previousLoad;throw error;}
   syncPickControls();if(index===0&&points[1]){quickPicking=false;panel.querySelector('.fast-pi-status').textContent='Source A updated. Both contacts retained; Run when ready.';}else if(index===0){armed=true;canvas.style.cursor='crosshair';panel.classList.add('picking');syncPickControls();panel.querySelector('.fast-pi-status').textContent='2 · Click point B on '+target.netName+' for the load. Pause picking to pan or zoom.';}
   else{quickPicking=false;panel.querySelector('.fast-pi-status').textContent='3 · Enter starting voltage and load current or power, then Run.';panel.querySelector('[name=voltage]').focus?.();}
  }
  function chooseQuickPoint(targets){
   if(!targets.length)throw Error('No saved copper at that point. Click a pad, via or track; use Choose pads for saved-pad suggestions.');
   const expected=pickTarget===1?currentContacts().net.id:undefined,same=expected===undefined?targets:targets.filter(t=>t.netId===expected);
   if(!same.length)throw Error('Point B must be on the same net as point A. Source A is retained.');
   // A through-hole/via spans layers. Prefer the displayed layer only when
   // every hit belongs to one net; never resolve overlapping nets by accident.
   const names=new Set(same.map(t=>t.netId)),preferred=same.filter(t=>t.layer===panel.querySelector('[name=layer]').value);
   if(same.length===1||names.size===1&&preferred.length===1){acceptQuick(same.length===1?same[0]:preferred[0]);return;}
   closeContactPicker();const source=sourcePath,sourceAst=ast,index=pickTarget;picker=make('dialog');picker.className='fast-pi-contact-picker';picker.setAttribute('aria-label','Choose copper at point '+(index?'B':'A'));const heading=make('header'),close=make('button','×');close.setAttribute('aria-label','Close copper choices');close.onclick=closeContactPicker;heading.append(make('strong','Overlapping copper · choose net / layer'),close);picker.append(heading);
   for(const target of same.slice(0,32)){const row=make('button',target.label);row.className='fast-pi-contact-option';row.onclick=()=>{try{if(sourcePath!==source||ast!==sourceAst||pickTarget!==index)throw Error('Contact selection changed. Pick this point again.');acceptQuick(target);}catch(error){closeContactPicker();panel.querySelector('.fast-pi-status').textContent=error.message;}};picker.append(row);}doc.body.append(picker);picker.addEventListener('click',event=>{if(event.target===picker)closeContactPicker();});picker.addEventListener('cancel',event=>{event.preventDefault();closeContactPicker();});picker.showModal?.();close.focus?.();
  }
  function openContactPicker(index,near=null,netIndex=Number(panel.querySelector('[name=net]').value),chooseReturn=null){
   const title=(index?'Load':'Source')+(chooseReturn?' return':'');
   const saved=currentContacts(netIndex),capturedAst=ast,capturedPath=sourcePath,capturedNet=saved.net.id,capturedSelection=panel.querySelector('[name=net]').value;closeContactPicker();pickerReturn=doc.activeElement;picker=make('dialog');picker.className='fast-pi-contact-picker';picker.setAttribute('aria-label',title+' contact suggestions');
   const header=make('header'),close=make('button','×');close.setAttribute('aria-label','Close contact suggestions');close.onclick=()=>{contactWizard=false;closeContactPicker();};header.append(make('strong',title+' · '+saved.net.name),close);
   const filters=make('div'),search=make('input'),layer=make('select'),list=make('div'),status=make('p');filters.className='fast-pi-contact-filters';list.className='fast-pi-contact-list';status.className='fast-pi-contact-status';status.setAttribute('role','status');search.type='search';search.placeholder='Reference or pad number';search.setAttribute('aria-label','Search contact suggestions');layer.setAttribute('aria-label','Contact suggestion layer');
   for(const name of ['All layers',...contactInfo.layers]){const option=make('option',name);option.value=name==='All layers'?'':name;layer.append(option);}if(index===0&&!chooseReturn){const sourceNet=make('select');sourceNet.setAttribute('aria-label','Source contact net');sourceNet.name='contactNet';for(const [i,item]of contactInfo.nets.entries()){const option=make('option',item.name);option.value=i;sourceNet.append(option);}sourceNet.value=netIndex;sourceNet.onchange=()=>{try{openContactPicker(0,null,Number(sourceNet.value));}catch(error){sourceNet.value=netIndex;status.textContent=error.message;}};filters.append(sourceNet);}filters.append(search,layer);picker.append(header,make('small',near?'Choose a nearby saved pad, or search this net. No contact is selected automatically.':'Choose a saved pad on this net. Each row names its exact copper layer.'),filters,list,status);doc.body.append(picker);
   const distance=point=>{const p=getCanvas()?.viewport?.camera?.world_to_screen(point);return p?Math.hypot(p.x-near.x,p.y-near.y):Infinity;};const choices=near?saved.items.map(point=>({point,d:distance(point)})).sort((a,b)=>a.d-b.d).map(row=>row.point):saved.items;
   const render=()=>{const query=search.value.trim().toLowerCase(),matches=choices.filter(point=>(!layer.value||point.layer===layer.value)&&(!query||point.label.toLowerCase().includes(query)));list.replaceChildren();for(const point of matches.slice(0,60)){const row=make('button'),title=make('span',point.label),meta=make('small',point.x.toFixed(4)+', '+point.y.toFixed(4)+' mm');row.className='fast-pi-contact-option';row.dataset.reference=point.reference;row.dataset.pin=point.pin;row.dataset.layer=point.layer;row.append(title,meta);row.onclick=()=>{try{if(ast!==capturedAst||currentFile()!==capturedPath||panel.querySelector('[name=net]').value!==capturedSelection||currentContacts(netIndex).net.id!==capturedNet)throw Error('The source or selected net changed. Reopen contact suggestions.');if(chooseReturn){if(!saved.validator(point))throw Error('Unsupported return pad center. Choose another pad.');chooseReturn(point);closeContactPicker();return;}const select=panel.querySelector('[name=net]'),before=select.value,load=points[1];try{if(index===0){select.value=String(netIndex);if(select.value!==before)delete points[1];}setContact(point,index);}catch(error){select.value=before;if(load)points[1]=load;throw error;}if(contactWizard&&index===0&&!points[1])openContactPicker(1);else contactWizard=false;}catch(error){status.textContent=error.message;}};list.append(row);}status.textContent=matches.length?(Math.min(60,matches.length)+' of '+matches.length+' saved pad/layer contacts'+(saved.truncated?' · suggestion budget reached; some pads were omitted.':'.')):(chooseReturn?'No matching saved return pads. Check the net, layer and search.':'No matching saved pads. Change the layer/search or tap copper on the board.');};search.oninput=layer.onchange=render;render();
   const actions=make('footer'),repick=make('button','Pick on board');actions.className='fast-pi-contact-actions';repick.className='fast-pi-contact-repick';repick.onclick=()=>{try{armContact(index);}catch(error){status.textContent=error.message;}};if(!chooseReturn){actions.append(repick);picker.append(actions);}picker.addEventListener('click',event=>{if(event.target===picker)closeContactPicker();});picker.addEventListener('cancel',event=>{event.preventDefault();closeContactPicker();});picker.showModal?.();if(root.matchMedia?.('(pointer:coarse)')?.matches)close.focus?.();else search.focus?.();
  }
  let dcViewport=null,dcScene=null,dcCache=null;
  function release3D(){dcViewport?.setProbeMode?.(false);if(dcCache)dcScene?.setAnalysisOverlay?.(null);dcCache=null;}
  function attach(){const scene=getScene();if(scene!==dcScene){release3D();restoreIsolation();const toggle=panel?.querySelector('[name=isolate]');if(toggle)toggle.checked=false;dcScene=scene;dcViewport=scene?.getDCViewport?.()||null;}canvas=dcViewport?.canvas||getCanvas()?.canvas;dcViewport?.setProbeMode?.(armed&&!panel?.hidden);const isolate=panel?.querySelector('[name=isolate]'),display=panel?.querySelector('[name=display]');if(isolate){isolate.disabled=Boolean(dcViewport);isolate.title=dcViewport?'Use the 3D layer controls to inspect copper context.':'';}if(display){display.disabled=Boolean(dcViewport);display.title=dcViewport?'3D displays interpolated complete solved cells.':'';}}
  function setPalette(name){if(!['wayricad','viridis','inferno','grayscale'].includes(name))throw Error('Unknown field display palette.');if(dead)throw Error('Fast DC drop workspace is disposed.');if(name!=='wayricad'&&!root.KiCadFastPIField?.color)throw Error('Reload the viewer to enable field palettes.');paletteName=name;const input=panel?.querySelector('[name=palette]');if(input)input.value=name;draw();return name;}
  function updateResultInfo(){
   const notes=panel?.querySelector('.fast-pi-result-notes');
   const overlayNote=panel?.querySelector('.fast-pi-overlay-note');
   if(!notes||!overlayNote)return;
   notes.hidden=!result;
   if(!result){overlayNote.textContent='';notes.replaceChildren(overlayNote);return;}
   const mesh=result.iterations+' iterations · '+result.cellSizeMm.toPrecision(4)+' mm automatic mesh'+
     (result.meshAttempts>1?' · '+result.meshAttempts+' attempts':'')+' · residual '+result.residualA.toExponential(2)+' A';
   notes.replaceChildren(make('p',mesh),...(result.warnings||[]).map(warning=>make('p',warning)),overlayNote);
  }
  function showLegend(maximum,metric,description){
   const legend=panel.querySelector('.fast-pi-legend'),overlayNote=panel.querySelector('.fast-pi-overlay-note');
   if(!legend)return;
   if(overlayNote&&overlayNote.textContent!==description)overlayNote.textContent=description;
   const unit=({voltage:'V drop',current:'A per mesh edge',density:'A/mm²',loss:'W per mesh edge'})[metric];
   const range='0 to '+Number(maximum).toPrecision(4)+' '+unit;
   const name=({wayricad:'Blue / cyan / yellow / red',viridis:'Viridis',inferno:'Inferno',grayscale:'Grayscale'})[paletteName];
   const label=name+' · '+range;
   if(legend.getAttribute('aria-label')===label)return;
   legend.replaceChildren();legend.setAttribute('aria-label',label);
   const strip=make('span');strip.className='fast-pi-legend-strip';strip.setAttribute('aria-hidden','true');
   for(let i=0;i<16;i++){
    const stop=make('span');stop.style.cssText='flex:1;background:'+(root.KiCadFastPIField?.color?'rgb('+root.KiCadFastPIField.color(i/15,paletteName).join(' ')+')':`hsl(${220-220*i/15} 95% 60%)`);
    strip.append(stop);
   }
   const scaleRow=make('span');scaleRow.className='fast-pi-legend-scale';scaleRow.append(make('span','0'),make('span',range));
   legend.append(strip,scaleRow);
  }
  function draw(){if(!panel||panel.hidden||dead)return;attach();if(sourcePath!==currentFile()){clear();panel.hidden=true;return;}const view=getCanvas(),c=dcViewport?{world_to_screen:p=>dcViewport.project(p)}:view?.viewport?.camera;if(!c||!canvas)return;
   if(!overlay||overlay.parentElement!==canvas.parentElement){overlay?.remove();overlay=doc.createElementNS('http://www.w3.org/2000/svg','svg');overlay.classList.add('fast-pi-overlay');canvas.parentElement.append(overlay);lastViewBox='';}overlay.style.pointerEvents='none';overlay.style.zIndex='7';overlay.style.display='';Object.assign(overlay.style,{position:'absolute',inset:'0',width:'100%',height:'100%'});overlay.setAttribute('preserveAspectRatio','none');const nextVB=`0 0 ${canvas.clientWidth||1} ${canvas.clientHeight||1}`;if(nextVB!==lastViewBox){lastViewBox=nextVB;overlay.setAttribute('viewBox',nextVB);}
   const svg=(name,attrs)=>{const n=doc.createElementNS('http://www.w3.org/2000/svg',name);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,String(v));(screenGroup||overlay).append(n);return n;};
   const layer=panel.querySelector(showingResults?'[name=resultLayer]':'[name=layer]')?.value||panel.querySelector('[name=layer]').value;
   const metric=panel.querySelector('[name=metric]').value,display=panel.querySelector('[name=display]')?.value||'smooth';
   if(dcViewport){
    overlay.replaceChildren();meshGroup=screenGroup=null;meshCache=null;
    if(result&&(!dcCache||dcCache.result!==result||dcCache.layer!==layer||dcCache.metric!==metric||dcCache.palette!==paletteName)){
     dcScene.setAnalysisOverlay?.(null);
     try{const surface=root.KiCadFastPIField.surface(result,layer,metric,currentContacts().validator,view.primitives,currentContacts().net,paletteName,{autoContrast:true,clipBoundary:true});surface.boardLayer=true;const placed=dcScene.setAnalysisOverlay(surface);if(!placed?.placed)throw Error(placed?.reason||'3D overlay unavailable.');dcCache={result,layer,metric,palette:paletteName};showLegend(surface.maximum,metric,surface.description+(surface.gammaExp<0.99?' · perceptual contrast':''));}
     catch(error){dcCache={result,layer,metric,palette:paletteName};panel.querySelector('.fast-pi-overlay-note').textContent='';const legend=panel.querySelector('.fast-pi-legend');legend.textContent=error.message;legend.setAttribute('aria-label',error.message);}
    }else if(!result&&dcCache){dcScene.setAnalysisOverlay?.(null);dcCache=null;}
    points.forEach((p,i)=>{const q=c.world_to_screen(p);if(!q)return;svg('circle',{cx:q.x,cy:q.y,r:7,fill:i?'#f6a83d':'#4de3ac',stroke:'#15222e','stroke-width':2});const label=svg('text',{x:q.x+10,y:q.y-10,fill:'#fff','font-size':12});label.textContent=i?'B / Load':'A / Source';});return;
   }

   if(!meshCache||meshCache.result!==result||meshCache.layer!==layer||meshCache.metric!==metric||meshCache.display!==display||meshCache.palette!==paletteName||meshGroup?.parentElement!==overlay){
    overlay.replaceChildren();meshGroup=doc.createElementNS('http://www.w3.org/2000/svg','g');overlay.append(meshGroup);screenGroup=null;
    let geometry=null,field=null,mask=null,image=null,fieldWarning='';if(result&&display==='smooth'){try{if(!root.KiCadFastPIField)throw Error('Field display module unavailable');field=root.KiCadFastPIField.prepare(result,layer,metric,paletteName,{autoContrast:true});if(!field.support?.length||field.support.length>4000)throw Error('Solved-cell display support is unavailable.');mask=root.KiCadFastPIField.maskGeometry(view.primitives,currentContacts().net,layer,field.bounds);image=root.KiCadFastPIField.texture(field,doc,{smoothEdges:true});geometry={maximum:field.maximum,paths:[],description:field.description};}catch(error){fieldWarning=' · Mesh fallback: '+error.message;field=null;}}
    if(result&&!field)geometry=overlayGeometry(result,layer,metric,paletteName);meshCache={result,layer,metric,display,palette:paletteName,geometry,fieldWarning};
    if(field){const id='fast-pi-field-mask-'+(++nextFieldMask),defs=doc.createElementNS('http://www.w3.org/2000/svg','defs'),maskNode=doc.createElementNS('http://www.w3.org/2000/svg','mask'),b=field.bounds;for(const [k,v]of Object.entries({id,maskUnits:'userSpaceOnUse',maskContentUnits:'userSpaceOnUse',x:b.minX,y:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY}))maskNode.setAttribute(k,String(v));
     for(const [shapes,color]of [[mask.copper,'white'],[mask.holes,'black']])for(const shape of shapes){const path=doc.createElementNS('http://www.w3.org/2000/svg','path');for(const [k,v]of Object.entries({d:shape.d,fill:shape.stroke?'none':color,stroke:shape.stroke?color:'none','stroke-width':shape.width,'stroke-linecap':'round','stroke-linejoin':'round','fill-rule':'evenodd'}))path.setAttribute(k,String(v));maskNode.append(path);}defs.append(maskNode);
     const supportId=id+'-solved-support',clip=doc.createElementNS('http://www.w3.org/2000/svg','clipPath'),supportPath=doc.createElementNS('http://www.w3.org/2000/svg','path');clip.setAttribute('id',supportId);clip.setAttribute('clipPathUnits','userSpaceOnUse');const clipRects=field.edgeSupport||field.support;supportPath.setAttribute('d',clipRects.map(r=>`M ${r.x} ${r.y} h ${r.width} v ${r.height} h ${-r.width} Z`).join(' '));clip.append(supportPath);defs.append(clip);meshGroup.append(defs);const texture=doc.createElementNS('http://www.w3.org/2000/svg','image');for(const [k,v]of Object.entries({href:image,x:b.minX,y:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY,mask:'url(#'+id+')','clip-path':'url(#'+supportId+')',preserveAspectRatio:'none'}))texture.setAttribute(k,String(v));meshGroup.append(texture);
     // Equipotential / iso-metric contour lines (marching-squares at 5 levels) clipped to copper mask
     if(field.maximum>0&&typeof field.sample==='function'&&result?.nodes?.length&&result.nodes.length<=60000){
      const levels=[0.15,0.35,0.55,0.75,0.9].map(f=>f*field.maximum),segs=[];
      const nodeByKey=new Map();
      for(const n of result.nodes){if(n.layer===layer&&Number.isFinite(n.voltageV))nodeByKey.set(n.gx+':'+n.gy,n);}
      const cellStride=Math.max(1,Math.ceil(Math.sqrt(nodeByKey.size/3500)));
      for(const n of nodeByKey.values()){
       if((n.gx%cellStride)!==0||(n.gy%cellStride)!==0)continue;
       const n1=nodeByKey.get((n.gx+cellStride)+':'+n.gy),n2=nodeByKey.get((n.gx+cellStride)+':'+(n.gy+cellStride)),n3=nodeByKey.get(n.gx+':'+(n.gy+cellStride));
       if(!n1||!n2||!n3)continue;
       const pts=[n,n1,n2,n3],vals=pts.map(p=>field.sample(p.x,p.y));
       if(vals.some(v=>v===null||!Number.isFinite(v)))continue;
       for(const lv of levels){
        const hits=[];
        for(let e=0;e<4;e++){
         const a=e,b=(e+1)%4,va=vals[a],vb=vals[b];
         if((va<lv)!==(vb<lv)){const t=(lv-va)/(vb-va);hits.push([pts[a].x+(pts[b].x-pts[a].x)*t,pts[a].y+(pts[b].y-pts[a].y)*t]);}
        }
        if(hits.length===2)segs.push(`M ${hits[0][0].toFixed(3)} ${hits[0][1].toFixed(3)} L ${hits[1][0].toFixed(3)} ${hits[1][1].toFixed(3)}`);
        if(segs.length>=1600)break;
       }
       if(segs.length>=1600)break;
      }
      if(segs.length){
       const cp=doc.createElementNS('http://www.w3.org/2000/svg','path');
       for(const [k,v]of Object.entries({d:segs.join(' '),stroke:'rgba(255,255,255,0.48)','stroke-width':'1','vector-effect':'non-scaling-stroke',fill:'none',mask:'url(#'+id+')'}))cp.setAttribute(k,String(v));
       meshGroup.append(cp);
      }
     }
    }
    for(const path of geometry?.paths||[]){const n=doc.createElementNS('http://www.w3.org/2000/svg','path');for(const [k,v]of Object.entries({d:path.d,stroke:path.color,'stroke-width':3,'vector-effect':'non-scaling-stroke',opacity:.8,fill:'none'}))n.setAttribute(k,String(v));meshGroup.append(n);}
    // Build sparse direction arrows once in world coordinates so pan/zoom
    // moves the entire field + arrows in one matrix transform with zero lag.
    if(result){
     const arrowSegs=[],stride=Math.max(1,Math.ceil(result.edges.length/160)),sz=Math.max(result.cellSizeMm*.28,.04);
     for(let i=0;i<result.edges.length;i+=stride){const e=result.edges[i];let a=result.nodes[e.a],b=result.nodes[e.b];if(a.layer!==layer||b.layer!==layer||Math.abs(e.currentA)<1e-12)continue;if(e.currentA<0)[a,b]=[b,a];const dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);if(l<1e-6)continue;const x=(a.x+b.x)/2,y=(a.y+b.y)/2,ux=dx/l,uy=dy/l;arrowSegs.push(`M ${x-sz*ux+sz*.7*uy} ${y-sz*uy-sz*.7*ux} L ${x+sz*.7*ux} ${y+sz*.7*uy} L ${x-sz*ux-sz*.7*uy} ${y-sz*uy+sz*.7*ux}`);}
     if(arrowSegs.length){const ap=doc.createElementNS('http://www.w3.org/2000/svg','path');for(const [k,v]of Object.entries({d:arrowSegs.join(' '),stroke:'#fff','stroke-width':1.4,'vector-effect':'non-scaling-stroke',fill:'none',opacity:.9}))ap.setAttribute(k,String(v));meshGroup.append(ap);}
    }
    screenGroup=doc.createElementNS('http://www.w3.org/2000/svg','g');overlay.append(screenGroup);
   }
   screenGroup.replaceChildren();const origin=c.world_to_screen({x:0,y:0}),unitX=c.world_to_screen({x:1,y:0}),unitY=c.world_to_screen({x:0,y:1});meshGroup.setAttribute('transform',`matrix(${unitX.x-origin.x} ${unitX.y-origin.y} ${unitY.x-origin.x} ${unitY.y-origin.y} ${origin.x} ${origin.y})`);
   if(result){const maximum=meshCache.geometry.maximum;
    showLegend(maximum,metric,(meshCache.geometry.description||'Mesh diagnostic')+' · arrows: conventional current'+meshCache.fieldWarning);
   }
   points.forEach((p,i)=>{const q=c.world_to_screen(p);svg('circle',{cx:q.x,cy:q.y,r:7,fill:i?'#f6a83d':'#4de3ac',stroke:'#15222e','stroke-width':2});const label=svg('text',{x:q.x+10,y:q.y-10,fill:'#fff',stroke:'#15222e','stroke-width':3,'paint-order':'stroke','font-size':12});label.textContent=(i?'B · Load':'A · Source')+(p.layer!==layer?' · '+p.layer:'');});
  }
  function canvasEvent(event){return event.target===canvas||event.composedPath?.().includes(canvas);}
  function pick(event){attach();if(!armed||!panel||panel.hidden||!canvasEvent(event))return;event.preventDefault();event.stopImmediatePropagation();const view=getCanvas(),rect=canvas.getBoundingClientRect(),near={x:event.clientX-rect.left,y:event.clientY-rect.top};try{
   if(dcViewport){const targets=dcViewport.pick(event.clientX,event.clientY).flatMap(hit=>{const matches=contactInfo.nets.map((net,netIndex)=>({net,netIndex})).filter(({net})=>hit.netName===net.name);return matches.length===1&&contactInfo.layers.includes(hit.layer)?[{...hit,netIndex:matches[0].netIndex,netId:matches[0].net.id,netName:matches[0].net.name,label:matches[0].net.name+' / '+hit.layer}]:[];});chooseQuickPoint(targets);return;}
   const p=view.viewport.camera.screen_to_world(near),contact={...p,layer:panel.querySelector('[name=layer]').value};if(currentFile()!==sourcePath)throw Error('The drawing changed. Reopen Fast DC drop.');if(quickPicking){chooseQuickPoint(contactTargets(view,p,contactInfo,getNets?.(),sourcePath));return;}const saved=currentContacts(),nearby=saved.items.filter(point=>{if(point.layer!==contact.layer)return false;const q=view.viewport.camera.world_to_screen(point);return Math.hypot(q.x-near.x,q.y-near.y)<=18;});if(!saved.validator(contact)||nearby.length>1){panel.querySelector('.fast-pi-status').textContent=!saved.validator(contact)?'That point is not copper on the selected net and layer. Choose a saved pad from the suggestions.':'Several pads are close to that point. Choose the intended pad.';openContactPicker(pickTarget,near);return;}setContact(contact,pickTarget);}catch(error){panel.querySelector('.fast-pi-status').textContent=error.message;}}
  function open(host){if(dead)return;const file=files.find(f=>f.path===currentFile());if(!file||!/\.kicad_pcb$/i.test(file.path))throw Error('Open a PCB layout first.');if(panel&&sourcePath===file.path&&sourceContent===file.content){if(host&&panel.parentElement!==host){host.append(panel);panel.classList.add('fast-pi-docked');panel.querySelector('.fast-pi-heading-title')?.remove();panel.querySelector('.fast-pi-heading-close')?.remove();}panel.hidden=false;draw();return panel;}clear();sourceContent=file.content;ast=root.KiCadDesignDiff.parse(file.content);sourcePath=file.path;panel?.remove();panel=make('section');panel.className='fast-pi-panel';panel.setAttribute('aria-label','Fast DC drop experimental DC screening');
   const heading=make('header'),title=make('strong','Fast DC drop'),close=make('button','×');
   close.title='Close Fast DC drop';close.setAttribute('aria-label','Close Fast DC drop');close.onclick=hidePanel;
   title.className='fast-pi-heading-title';close.className='fast-pi-heading-close';
   if(host)panel.classList.add('fast-pi-docked');
   panel.append(heading);
   panel.append(make('p','Pick two contacts on one net. Enter source voltage and load current or power, then run.'));
   const info=boardInfo(ast),form=make('div');form.className='fast-pi-inputs';
   const field=(text,name,initial,step='any')=>{const label=make('label',text),input=make('input');input.type='number';input.name=name;input.step=step;if(name!=='voltage')input.min='0';input.value=initial;label.append(input);form.append(label);return input;};
   const select=(text,name,choices)=>{const label=make('label',text),input=make('select');input.name=name;for(const [v,t]of choices){const option=make('option',t);option.value=v;input.append(option);}label.append(input);form.append(label);return input;};
   const net=select('1 · Copper net','net',info.nets.map((n,i)=>[i,n.name])),layer=select('Pick / display layer','layer',info.layers.map(x=>[x,x]));field('Starting voltage · V','voltage','');const loadMode=select('Load type','loadMode',[['current','Current · A'],['power','Power · W']]),currentInput=field('Load current · A','current',''),powerInput=field('Load power · W','power','');powerInput.parentElement.hidden=true;loadMode.onchange=()=>{currentInput.parentElement.hidden=loadMode.value==='power';powerInput.parentElement.hidden=loadMode.value!=='power';invalidate();};const conductivity=field('Conductivity · S/m','conductivity','58000000'),copperPreset=make('button','Copper · 58 MS/m');copperPreset.type='button';copperPreset.className='fast-pi-material';copperPreset.title='Use nominal room-temperature copper conductivity; review for your material and temperature';form.append(copperPreset);copperPreset.onclick=()=>{conductivity.value='58000000';invalidate();status.textContent='Nominal room-temperature copper selected. Review source voltage, load current and saved stackup before solving.';};const meshDetails=make('details');meshDetails.append(make('summary','Advanced · material & plated holes'),make('small','Preset: nominal copper, 58 MS/m at room temperature. Adjust for your material and temperature.'),conductivity.parentElement,copperPreset);meshDetails.append(field('Via plating · mm','plating','0.025').parentElement);const thermalLabel=make('label'),thermalCheck=make('input');thermalCheck.type='checkbox';thermalCheck.name='thermalCoupling';thermalLabel.append(thermalCheck,doc.createTextNode(' Hot-copper ρ(T) thermal feedback'));meshDetails.append(thermalLabel);form.append(meshDetails);const stackup=stackupDefaults(ast,info.layers),materialNote=make('small');
   materialNote.className='fast-pi-material-note';
   const details=make('details'),summary=make('summary','Layer stackup'),table=make('div');
   function describeStackup(stackup,fallbackCopperMm){
    details.open=stackup.source==='manual';
    const assumed=stackup.assumedCopper?' Missing copper thickness uses '+Number((fallbackCopperMm*1000).toPrecision(10))+' µm.':'';
    if(stackup.source==='saved')materialNote.textContent='Saved copper stackup · automatic mesh.';
    else if(stackup.source==='estimated'){
     const spacing=info.layers.length>2?' Inner layers are evenly spaced.':'';
     materialNote.textContent=(stackup.thickness?'Estimated stackup from '+stackup.thickness+' mm saved board thickness.':'One copper layer.')+
      assumed+spacing+' Review before relying on the result.';
    }else materialNote.textContent='Enter copper center heights. Saved board thickness is missing or conflicts with the layer thicknesses.'+assumed;
   }
   describeStackup(stackup,nominalCopperMm);
   details.append(summary,make('small','Copper center Z increases from front to back. Heights and thicknesses are in mm.'));
   table.className='fast-pi-stack';
   for(const {name,zMm,thicknessMm} of stackup.layers){
    const row=make('label',name),z=make('input'),thickness=make('input');
    z.type=thickness.type='number';z.step=thickness.step='any';z.placeholder='Z · mm';thickness.placeholder='Thickness · mm';
    if(zMm!==null)z.value=zMm;
    thickness.value=thicknessMm;
    z.setAttribute('aria-label',name+' center Z mm');thickness.setAttribute('aria-label',name+' copper thickness mm');
    row.dataset.layer=name;row.append(z,thickness);table.append(row);
   }
   details.append(table);form.append(materialNote,details);const metric=select('Overlay','metric',[['voltage','Voltage drop · V'],['current','Edge current · A'],['density','Edge current density · A/mm²'],['loss','Edge copper loss · W']]);panel.append(form);
   let returnNet,returnOptions=()=>({});
   if(experimentalPI===true){
    const returnDetails=make('details'),returnTitle=make('summary'),returnNote=make('small');
    returnNet=select('Return net','returnNet',[['','None'],...info.nets.map((n,i)=>[i,n.name])]);
    const returnPads=[],returnButtons=['Source','Load'].map((name,index)=>{
     const button=make('button');
     button.type='button';button.className='fast-pi-return-'+name.toLowerCase();
     button.onclick=()=>{
      try{
       cancelPick();contactWizard=false;
       if(returnNet.value===net.value)throw Error('Choose a return net different from the supply net.');
       openContactPicker(index,null,Number(returnNet.value),point=>{
        const other=returnPads[1-index];
        if(other&&point.x===other.x&&point.y===other.y&&point.layer===other.layer)throw Error('Choose two distinct return pads.');
        invalidate();returnPads[index]=point;refreshReturn();
        status.textContent=returnPads[0]&&returnPads[1]?'Return pads set. Run to check the loop.':'Choose the other return pad.';
       });
      }catch(error){returnNote.textContent=error.message;}
     };
     return button;
    });
    function refreshReturn(){
     const selected=info.nets[returnNet.value];
     returnTitle.textContent=selected?'Return path · '+selected.name:'Return path · optional';
     returnNote.textContent=info.nets.length<2?'No second net is available on this board.':
      'For a current load, choose a separate net and its pads at the source and load. The overlay shows the supply only.';
     returnNet.disabled=info.nets.length<2;
     returnButtons.forEach((button,i)=>{
      button.hidden=!selected;
      button.textContent=(i?'Load':'Source')+' return · '+(returnPads[i]?.label||'choose pad');
     });
    }
    resetReturn=()=>{returnNet.value='';returnPads.length=0;refreshReturn();};
    returnNet.onchange=()=>{returnPads.length=0;refreshReturn();invalidate();};
    returnDetails.append(returnTitle,returnNote,returnNet.parentElement,...returnButtons);
    form.append(returnDetails);refreshReturn();
    returnOptions=()=>{
     if(!returnNet.value)return {};
     returnDetails.open=true;
     if(loadMode.value==='power')throw invalidInput(returnNet,'Choose a current load or set Return net to None.');
     if(returnNet.value===net.value)throw invalidInput(returnNet,'Choose a return net different from the supply net.');
     if(!returnPads[0]||!returnPads[1])throw Error('Choose both return pads or set Return net to None.');
     return {returnPath:{net:info.nets[Number(returnNet.value)].id,source:returnPads[0],sink:returnPads[1]}};
    };
   }
   const voltageInput=form.querySelector('[name=voltage]'),platingInput=form.querySelector('[name=plating]');
   const sourceReference=make('small','The trace calculation uses A (source) as the 0 V reference.');
   sourceReference.hidden=true;
   const disclosure=make('details'),infoIcon=make('summary','ⓘ'),infoPanel=make('div');
   disclosure.className='analysis-info';infoPanel.className='analysis-info-content';
   infoIcon.setAttribute('aria-label','Fast DC drop assumptions and warnings');infoIcon.title='Assumptions and warnings';
   const resultNotes=make('div'),overlayNote=make('p');
   resultNotes.className='fast-pi-result-notes';resultNotes.hidden=true;overlayNote.className='fast-pi-overlay-note';
   resultNotes.append(overlayNote);
   infoPanel.append(make('strong','Fast DC drop assumptions'),make('p',experimentalPI===true?'DC screening · ideal source · return path excluded unless selected.':'DC screening \u00b7 fixed temperature \u00b7 ideal source \u00b7 return path excluded.'),sourceReference,resultNotes);
   disclosure.append(infoIcon,infoPanel);
   voltageInput.addEventListener('input',()=>{sourceReference.hidden=true;});
   const actions=make('div'),pickButton=make('button','Pick source + load'),solve=make('button','Run'),cancel=make('button','Clear contacts / result'),isolate=make('label'),isolateBox=make('input');actions.className='fast-pi-actions';solve.className='fast-pi-solve';isolate.className='fast-pi-isolate';isolate.hidden=true;isolateBox.type='checkbox';isolateBox.name='isolate';isolate.append(isolateBox,doc.createTextNode(' Analyzed net only'));const quickButton=make('button','Pick A → B');quickButton.className='fast-pi-quick-pick';quickButton.onclick=()=>{try{if(armed)pausePicking();else startQuick();}catch(error){status.textContent=error.message;}};pickButton.hidden=true;actions.append(quickButton,pickButton,solve,cancel);panel.append(actions,isolate);const output=make('div'),status=make('p');output.className='fast-pi-output';status.className='fast-pi-status';status.setAttribute('role','status');status.id='fastPIStatus'+(++nextFieldMask);const legend=make('p');legend.className='fast-pi-legend';legend.setAttribute('role','img');legend.setAttribute('aria-label','No result colour scale');panel.append(status,legend,output);(host||doc.body).append(panel);if(!info.nets.length){quickButton.disabled=pickButton.disabled=solve.disabled=true;status.textContent='No named or numbered copper nets were found in the saved PCB.';}
   contactInfo=info;candidateCache.clear();const contactSummary=make('p');contactSummary.className='fast-pi-contact-summary';contactSummary.hidden=true;panel.append(contactSummary);const selectedNet=getSelectedNet?.();if(selectedNet?.path===currentFile()){const matches=info.nets.map((item,index)=>({item,index})).filter(({item})=>item.name===selectedNet.name);if(matches.length===1)net.value=String(matches[0].index);}layer.parentElement.classList.add('fast-pi-pick-layer');
   const resultLayerLabel=make('label','Copper layer '),resultLayer=make('select');resultLayerLabel.className='fast-pi-result-layer';resultLayerLabel.hidden=true;resultLayer.name='resultLayer';resultLayer.setAttribute('aria-label','Fast DC drop result copper layer');for(const name of info.layers){const option=make('option',name);option.value=name;resultLayer.append(option);}resultLayer.onchange=draw;resultLayerLabel.append(resultLayer);panel.append(resultLayerLabel);const displayControls=make('label','Result display '),displaySelect=make('select');displayControls.className='fast-pi-display-control';displaySelect.name='display';displaySelect.setAttribute('aria-label','Fast DC drop result display');for(const [value,text]of [['smooth','Smooth field'],['mesh','Mesh diagnostic']]){const option=make('option',text);option.value=value;displaySelect.append(option);}displayControls.append(displaySelect);panel.append(displayControls);displaySelect.onchange=draw;displayControls.hidden=true;const paletteLabel=make('label','Colour palette '),paletteSelect=make('select');paletteLabel.className='fast-pi-palette-control';paletteLabel.hidden=true;paletteSelect.name='palette';paletteSelect.setAttribute('aria-label','Fast DC drop result colour palette');for(const [value,text]of [['wayricad','Blue / cyan / yellow / red'],['viridis','Viridis'],['inferno','Inferno'],['grayscale','Grayscale']]){const option=make('option',text);option.value=value;paletteSelect.append(option);}paletteSelect.value=paletteName;paletteSelect.onchange=()=>setPalette(paletteSelect.value);paletteLabel.append(paletteSelect);panel.append(paletteLabel);metric.parentElement.className='fast-pi-result-metric';metric.parentElement.hidden=true;panel.append(metric.parentElement);
   const contacts=make('div');contacts.className='fast-pi-contacts';const choosePads=make('button','Choose source + load pads');choosePads.type='button';choosePads.className='fast-pi-choose-pads';choosePads.onclick=()=>{try{cancelPick();contactWizard=true;openContactPicker(points[0]?1:0);}catch(error){status.textContent=error.message;}};choosePads.textContent='Choose pads';actions.append(choosePads);const replaceB=make('button','Change B');replaceB.className='fast-pi-replace-b';replaceB.onclick=()=>{try{startQuick(1);}catch(error){status.textContent=error.message;}};actions.append(replaceB);for(const [index,name]of [[0,'source'],[1,'load']]){const button=make('button',(index?'Load':'Source')+' · choose pad'),clearContact=make('button','×');button.className='fast-pi-'+name;button.onclick=()=>{try{contactWizard=false;cancelPick();openContactPicker(index);}catch(error){status.textContent=error.message;}};clearContact.className='fast-pi-clear-'+name;clearContact.setAttribute('aria-label','Clear '+name+' contact');clearContact.disabled=true;clearContact.onclick=()=>{invalidate();delete points[index];cancelPick();pickTarget=points[0]?1:0;updateContacts();status.textContent=(index?'Load':'Source')+' contact cleared.';draw();};contacts.append(button,clearContact);}net.parentElement.after?.(contacts);if(!contacts.parentElement)form.append(contacts);
   for(const node of panel.children)if(node.tagName.toLowerCase()==='p'&&!node.className)node.classList.add('fast-pi-intro');
   const backResults=make('button','Back to results');backResults.className='fast-pi-back-results';backResults.hidden=true;backResults.onclick=()=>{if(result){closeContactPicker();cancelPick();resultMode(true);draw();}};const editInputs=make('button','Edit inputs');editInputs.className='fast-pi-edit-inputs';editInputs.hidden=true;editInputs.onclick=()=>resultMode(false);if(host)heading.append(editInputs,backResults);else heading.append(title,editInputs,backResults,close);heading.append(disclosure);
   const contactOptions=make('details');contactOptions.className='fast-pi-contact-options';contactOptions.append(make('summary','Contact options · pads, net & layer'),net.parentElement,layer.parentElement,contacts,pickButton);form.append(contactOptions);pickButton.hidden=false;cancel.onclick=()=>{clear();solve.disabled=!info.nets.length;status.textContent='Contacts and result cleared. Inputs retained.';output.replaceChildren();};pickButton.onclick=()=>{quickPicking=false;closeContactPicker();invalidate();points=[];pickTarget=0;updateContacts();try{currentContacts();}catch(error){cancelPick();status.textContent=error.message;return;}armed=true;attach();if(!canvas){cancelPick();status.textContent='PCB canvas is unavailable. Open the PCB layout and retry.';return;}canvas.style.cursor='crosshair';panel.classList.add('picking');status.textContent='Tap source copper, then load copper. Source / Load buttons offer saved pad suggestions. Cancel / clear stops picking.';};layer.onchange=metric.onchange=draw;
   isolateBox.onchange=()=>{const view=getCanvas(),selected=isolationPrimitives(view,getNets?.(),currentFile(),info.nets[Number(net.value)]);if(isolateBox.checked&&!selected.length){isolateBox.checked=false;status.textContent='This view has no net-name mapping for all copper; isolation is unavailable.';return;}if(!isolateBox.checked){restoreIsolation();draw();return;}restoreIsolation();const saved={};for(const key of ['netHighlight','highlightCount','netPrimitives','isolateNet','highlightMode','selectionColor'])saved[key]=view[key];view.setNetHighlights([{primitives:selected}],{mode:'isolate'});isolation={view,active:view.netPrimitives,saved};view.draw();draw();};
   function invalidInput(input,message){input.setAttribute('aria-invalid','true');input.setAttribute('aria-describedby',status.id);for(let parent=input.parentElement;parent&&parent!==panel;parent=parent.parentElement)if(parent.tagName.toLowerCase()==='details')parent.open=true;input.scrollIntoView?.({block:'nearest'});input.focus?.();return Error(message);}
   solve.onclick=async()=>{cancelPick();resultMode(false);stop();const ticket=generation;result=null;updateResultInfo();output.replaceChildren();draw();try{if(points.length!==2)throw Error('Pick both contacts first.');const number=name=>{const input=form.querySelector(`[name=${name}]`),raw=input.value;const labels={voltage:'source voltage (V)',current:'load current (A)',power:'load power (W)',conductivity:'copper conductivity (S/m)',plating:'plated-hole wall thickness (mm)'};if(!raw.trim())throw invalidInput(input,'Enter '+labels[name]+'.');const n=Number(raw);if(!Number.isFinite(n)||(name!=='voltage'&&n<=0))throw invalidInput(input,'Enter '+(name==='voltage'?'a finite ':'a positive ')+labels[name]+'.');return n;};const layers=[...table.children].map(row=>{const inputs=row.querySelectorAll('input');if(!inputs[0].value.trim()||!inputs[1].value.trim())throw invalidInput(!inputs[0].value.trim()?inputs[0]:inputs[1],'Complete '+row.dataset.layer+' stackup.');const z=Number(inputs[0].value),thickness=Number(inputs[1].value);if(!Number.isFinite(z))throw invalidInput(inputs[0],'Enter a finite copper center for '+row.dataset.layer+'.');if(!Number.isFinite(thickness)||thickness<=0)throw invalidInput(inputs[1],'Enter a positive copper thickness for '+row.dataset.layer+'.');return {name:row.dataset.layer,zMm:z,thicknessMm:thickness};});if(loadMode.value==='power'&&number('voltage')<=0)throw invalidInput(form.querySelector('[name=voltage]'),'Power loads need a positive starting voltage.');for(let i=1;i<layers.length;i++)if(layers[i].zMm<=layers[i-1].zMm)throw invalidInput(table.children[i].querySelectorAll('input')[0],'Copper centers must increase from top to bottom.');const options={net:info.nets[Number(net.value)]?.id,layers,conductivitySm:number('conductivity'),...(loadMode.value==='power'?{loadPowerW:number('power')}:{currentA:number('current')}),sourceVoltageV:number('voltage'),viaPlatingMm:form.querySelector('[name=plating]').value.trim()?number('plating'):undefined,thermalCoupling:Boolean(form.querySelector('[name=thermalCoupling]')?.checked),source:points[0],sink:points[1],...returnOptions()};solve.disabled=true;status.textContent='Preparing Fast DC drop worker…';loadingController=new AbortController();timer=setTimeout(()=>{stop();solve.disabled=false;status.textContent='Automatic mesh solve exceeded 30 seconds. Use the full PI workflow for this net.';},30000);const applySolved=data=>{if(ticket!==generation||dead)return;stop();solve.disabled=false;if(!data.ok){if(/plating/i.test(data.error))meshDetails.open=true;status.textContent=data.error;return;}result=data.result;resultLayer.value=points[1]?.layer||layer.value;status.textContent='Experimental result';
const fmtUnit=(v,unit,milli)=>{const a=Math.abs(v);return a>0&&a<0.1&&milli?Number(v*1000).toPrecision(4)+' '+milli:Number(v).toPrecision(5)+' '+unit;};
const fmtPct=p=>p<0.01&&p>0?'<0.01%':p.toFixed(2)+'%';
const srcV=options.sourceVoltageV,hasSrcV=Number.isFinite(srcV)&&Math.abs(srcV)>1e-9;
const dropPct=hasSrcV?(result.dropV/Math.abs(srcV))*100:null;
const loadVPct=hasSrcV?(Math.abs(result.voltageV)/Math.abs(srcV))*100:null;
const inputPowerW=hasSrcV?Math.abs(srcV*result.currentA):null;
const loadPowerW=result.loadMode==='power'?result.loadPowerW:(hasSrcV?Math.abs(result.voltageV*result.currentA):null);
const lossPct=inputPowerW>0?(result.lossW/inputPowerW)*100:null;
const efficiencyPct=lossPct!==null?Math.max(0,100-lossPct):null;
const peakDensity=result.edges.reduce((m,e)=>Math.max(m,Math.abs(e.currentDensityAm2)),0)/1e6;
const viaEdges=result.edges.filter(e=>e.kind==='via'&&Math.abs(e.currentA)>1e-12);
const peakViaCurrent=viaEdges.reduce((m,e)=>Math.max(m,Math.abs(e.currentA)),0);
const viaLossW=viaEdges.reduce((s,e)=>s+e.lossW,0);
const viaLossPct=result.lossW>0?(viaLossW/result.lossW)*100:0;
const activeLayerDef=options.layers.find(l=>l.name===resultLayer.value)||options.layers[0];
const sheetOhmSq=activeLayerDef?1000/(options.conductivitySm*activeLayerDef.thicknessMm*1e-3):null;
const densityLevel=peakDensity>80?'high':peakDensity>35?'elevated':'nominal';
const kpis=make('div');kpis.className='fast-pi-kpi-grid';
const addKpi=(label,val,sub,tone)=>{const card=make('div');card.className='fast-pi-kpi'+(tone?' tone-'+tone:'');card.append(make('span',label),make('strong',val));if(sub){const s=make('small',sub);s.className='fast-pi-kpi-sub';card.append(s);}kpis.append(card);};
addKpi('Voltage drop',fmtUnit(result.dropV,'V','mV'),dropPct!==null?`${fmtPct(dropPct)} of ${Number(srcV).toPrecision(4)} V`:'0 V reference',dropPct!==null&&dropPct>5?'high':dropPct!==null&&dropPct>2?'elevated':'');
addKpi('Copper loss',fmtUnit(result.lossW,'W','mW'),!result.loop&&lossPct!==null?`${fmtPct(lossPct)} loss · ${efficiencyPct.toFixed(2)}% eff.`:'I²R dissipation',lossPct!==null&&lossPct>5?'high':'');
addKpi('Resistance',fmtUnit(result.resistanceOhm,'Ω','mΩ'),result.resistanceOhm>0?`${Number(1/result.resistanceOhm).toPrecision(4)} S`:'');
addKpi('Peak edge current density',Number(peakDensity).toPrecision(4)+' A/mm²',densityLevel==='high'?'High density (>80 A/mm²)':densityLevel==='elevated'?'Elevated (35–80 A/mm²)':'Nominal (<35 A/mm²)',densityLevel);
const detailsCard=make('div');detailsCard.className='fast-pi-metrics-card';
const rows=[
 ...(hasSrcV?[['Source voltage',Number(srcV).toPrecision(5)+' V']]:[]),
 [result.loop?'Supply at load':'Load voltage',Number(result.voltageV).toPrecision(5)+' V'+(loadVPct!==null?` (${fmtPct(loadVPct)})`:'')],
 ['Load current',fmtUnit(result.currentA,'A','mA')],
 ...(inputPowerW!==null?[['Input power',fmtUnit(inputPowerW,'W','mW')]]:[]),
 ...(!result.loop&&loadPowerW!==null?[['Load power',fmtUnit(loadPowerW,'W','mW')+(efficiencyPct!==null?` (${fmtPct(efficiencyPct)})`:'')]]:[]),
 ...(dropPct!==null?[['Voltage drop (%)',fmtPct(dropPct)]]:[]),
 ...(!result.loop&&lossPct!==null?[['Power loss (%)',fmtPct(lossPct)+' · Eff. '+efficiencyPct.toFixed(2)+'%']]:[]),
 ...(viaEdges.length?[['Peak via current',fmtUnit(peakViaCurrent,'A','mA')+` (${viaEdges.length} via${viaEdges.length===1?'':'s'})`],['Via copper loss',fmtUnit(viaLossW,'W','mW')+` (${fmtPct(viaLossPct)} of loss)`]]:[]),
 ...(result.thermalCoupled&&Number.isFinite(result.peakTempC)?[['Peak copper temp (est.)',result.peakTempC.toFixed(1)+' °C']]:[]),
 ...(sheetOhmSq!==null?[['Sheet resistance ('+activeLayerDef.name+')',Number(sheetOhmSq).toPrecision(4)+' mΩ/□']]:[])
];
for(const [name,text]of rows){const row=make('p');row.append(make('span',name),make('strong',text));detailsCard.append(row);}
if(experimentalPI===true&&result.loop){
 const loop=result.loop,back=result.returnPath,card=make('div');
 card.className='fast-pi-metrics-card';
 output.append(make('strong','DC loop · '+info.nets[Number(net.value)].name+' / '+info.nets[Number(returnNet.value)].name));
 for(const [name,text] of [
  ['Supply drop',fmtUnit(result.dropV,'V','mV')],['Return rise',fmtUnit(back.dropV,'V','mV')],
  ['Loop drop',fmtUnit(loop.dropV,'V','mV')],['Voltage across load',fmtUnit(loop.voltageV,'V','mV')],
  ['Loop resistance',fmtUnit(loop.resistanceOhm,'Ω','mΩ')],['Loop loss',fmtUnit(loop.lossW,'W','mW')]
 ]){
  const row=make('p');row.append(make('span',name),make('strong',text));card.append(row);
 }
 output.append(card,make('small','Return mesh '+back.cellSizeMm.toPrecision(4)+' mm · residual '+back.residualA.toExponential(2)+' A'),
  make('strong','Supply only · overlay and details'));
}
output.append(kpis,detailsCard);
if(experimentalPI===true&&Number.isFinite(result.lossW)&&result.lossW>=0)output.append(thermalPanel(make,result.lossW));
if(Array.isArray(result.viaSummary)&&result.viaSummary.length){
 const viaDetails=make('details');viaDetails.className='fast-pi-via-ranking';
 viaDetails.append(make('summary',`Per-via current ranking (${result.viaSummary.length})`));
 for(const v of result.viaSummary.slice(0,12)){
  const row=make('p');
  row.append(
   make('span',`Via (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) · ⌀${v.drillMm.toFixed(2)} mm`),
   make('strong',`${fmtUnit(v.absCurrentA,'A','mA')} · ${v.utilizationPct.toFixed(0)}% IPC`)
  );
  viaDetails.append(row);
 }
 output.append(viaDetails);
}
resultMode(true);draw();};const runLocalSolve=()=>{if(!root.KiCadFastPI?.solveAdaptive)return false;status.textContent='Sizing the mesh and solving the DC copper network…';setTimeout(()=>{if(ticket!==generation||dead)return;try{applySolved({ok:true,result:root.KiCadFastPI.solveAdaptive(ast,options)});}catch(err){applySolved({ok:false,error:err.message});}},0);return true;};let prepared=null;try{prepared=await createWorker(root,loadingController.signal);}catch(workerError){if(ticket!==generation)return;if(!root.KiCadVSCodeContext?.fastPIWorkerUrl&&runLocalSolve())return;throw workerError;}if(ticket!==generation){prepared.terminate();return;}worker=prepared;loadingController=null;status.textContent='Sizing the mesh and solving the DC copper network…';worker.onmessage=e=>applySolved(e.data);worker.onerror=()=>{if(ticket!==generation||dead)return;worker?.terminate();worker=null;if(!root.KiCadVSCodeContext?.fastPIWorkerUrl&&runLocalSolve())return;stop();solve.disabled=false;status.textContent='Fast DC drop worker could not run in this host.';};worker.postMessage({ast,options});}catch(error){if(ticket!==generation)return;stop();solve.disabled=false;if(/plating/i.test(error.message))meshDetails.open=true;status.textContent=error.message;}};
   const solveContacts=solve.onclick;solve.onclick=()=>{if(!points[0]||!points[1]){status.textContent='Choose both Source and Load contacts first.';return;}return solveContacts();};
   submitTrace=(route,currentA,{assumedCopperMm,viaPlatingMm})=>{
    if(route?.scope!=='pad-to-pad'||!route.startPad||!route.endPad)throw Error('Choose a routed pad-to-pad trace first.');
    if(!Number.isFinite(currentA)||currentA<=0)throw Error('Choose a positive current on the trace chart.');
    const netIndex=info.nets.findIndex(item=>item.id===route.id&&item.name===route.net);
    if(netIndex<0)throw Error('The trace net is unavailable on the current PCB.');
    const copperMm=assumedCopperMm??nominalCopperMm;
    const platingMm=viaPlatingMm??0.025;
    if(![copperMm,platingMm].every(value=>Number.isFinite(value)&&value>0)){
     throw Error('Trace copper thickness and via plating must be positive.');
    }
    const design=getCanvas()?.design;
    const primitives=design?.path===sourcePath?design.primitives:root.KiCadPCBRenderer?.build(ast,sourcePath,{packedZones:true}).primitives;
    const {validator}=currentContacts(netIndex);
    const contacts=[route.startPad,route.endPad].map(pad=>{
     const [x,y]=pad.at||[];
     const point={x,y,layer:pad.layer,label:pad.label};
     const found=Number.isFinite(x)&&Number.isFinite(y)&&info.layers.includes(pad.layer)&&primitives?.some(p=>
      p.type==='pad'&&p.kind==='pad'&&!p.hole&&p.padType!=='np_thru_hole'&&p.layer===pad.layer&&p.netId===route.id&&
      (p.uuid||null)===(pad.uuid||null)&&(p.ownerUuid||null)===(pad.ownerUuid||null)&&
      (p.reference||'')===(pad.reference||'')&&p.pinNumber!=null&&String(p.pinNumber)===pad.number&&
      p.padCenter?.x===x&&p.padCenter?.y===y);
     if(!found||!validator(point))throw Error('The routed pad '+pad.label+' is unavailable for Fast DC drop on '+(pad.layer||'the selected copper layer')+'.');
     return point;
    });
    if(contacts[0].layer===contacts[1].layer&&Math.hypot(contacts[0].x-contacts[1].x,contacts[0].y-contacts[1].y)<1e-9){
     throw Error('The routed pads need distinct Fast DC drop contacts.');
    }
    const transferredStackup=stackupDefaults(ast,info.layers,copperMm);
    closeContactPicker();cancelPick();quickPicking=false;contactWizard=false;invalidate();
    resetReturn?.();net.value=String(netIndex);
    points=contacts;
    layer.value=contacts[1].layer;
    metric.value='voltage';
    loadMode.value='current';currentInput.parentElement.hidden=false;powerInput.parentElement.hidden=true;
    currentInput.value=currentA;voltageInput.value='0';conductivity.value='58000000';platingInput.value=platingMm;
    for(const [index,{zMm,thicknessMm}] of transferredStackup.layers.entries()){
     const [height,thickness]=table.children[index].querySelectorAll('input');
     if(zMm!==null)height.value=zMm;
     thickness.value=thicknessMm;
    }
    describeStackup(transferredStackup,copperMm);
    sourceReference.hidden=false;
    updateContacts();syncPickControls();
    return solve.onclick();
   };
   form.addEventListener('input',event=>{event.target.removeAttribute?.('aria-invalid');if(['layer','metric'].includes(event.target.name))return;if(event.target.name==='net'){clear();status.textContent='Net changed. Pick source and load on the new net.';}else{invalidate();status.textContent='Inputs changed. Contacts retained; solve again.';}solve.disabled=!info.nets.length;output.replaceChildren();});attach();draw();return panel;
  }
  // Capture tool taps before the canvas touch adapter can consume them as net
  // selection. A drag or second finger never places an electrical contact.
  const touchDown=event=>{if(event.pointerType!=='touch'||!armed||!canvasEvent(event))return;event.preventDefault();event.stopImmediatePropagation();if(touchContact){touchContact.cancelled=true;return;}touchContact={id:event.pointerId,x:event.clientX,y:event.clientY,cancelled:false};};
  const touchMove=event=>{if(!touchContact||event.pointerType!=='touch')return;event.preventDefault();event.stopImmediatePropagation();if(event.pointerId===touchContact.id&&Math.hypot(event.clientX-touchContact.x,event.clientY-touchContact.y)>8)touchContact.cancelled=true;};
  const touchUp=event=>{if(!touchContact||event.pointerType!=='touch')return;event.preventDefault();event.stopImmediatePropagation();if(event.pointerId!==touchContact.id){touchContact.cancelled=true;return;}const contact=touchContact;touchContact=null;suppressClickUntil=Date.now()+500;if(event.type!=='pointercancel'&&!contact.cancelled&&Math.hypot(event.clientX-contact.x,event.clientY-contact.y)<=8)pick(event);};
  let mouseContact=null;
  const mouseUp=event=>{if(event.pointerType==='touch'||!dcViewport||!mouseContact||mouseContact.moved||event.button>0||!canvasEvent(event))return;mouseContact=null;suppressClickUntil=Date.now()+500;const target=canvas,x=event.clientX,y=event.clientY;setTimeout(()=>pick({target,clientX:x,clientY:y,preventDefault(){},stopImmediatePropagation(){}}),0);};
  const mouseDown=event=>{if(event.pointerType==='touch'||!armed||!canvasEvent(event))return;mouseContact={x:event.clientX,y:event.clientY,moved:false};};
  const mouseMove=event=>{if(mouseContact&&Math.hypot(event.clientX-mouseContact.x,event.clientY-mouseContact.y)>8)mouseContact.moved=true;};
  const click=event=>{if(mouseContact?.moved){mouseContact=null;return;}mouseContact=null;if(picker){if(!picker.contains?.(event.target))closeContactPicker();return;}if(Date.now()>=suppressClickUntil)pick(event);};
  const keydown=event=>{if(event.key==='Escape'&&picker){event.preventDefault();event.stopPropagation();closeContactPicker();return;}if(event.key==='Escape'&&panel&&!panel.hidden&&armed){event.preventDefault();event.stopPropagation();pausePicking();draw();}};
  const events=[['click',click],['keydown',keydown],['pointerdown',event=>{mouseDown(event);touchDown(event);}],['pointermove',event=>{mouseMove(event);touchMove(event);}],['pointerup',event=>{mouseUp(event);touchUp(event);}],['pointercancel',touchUp]];
  for(const [name,handler]of events)doc.addEventListener(name,handler,true);
  return {open,runTrace,draw,setPalette,getPalette:()=>paletteName,viewportChanged(){attach();draw();},close:hidePanel,isPicking:()=>Boolean(armed&&panel&&!panel.hidden),dispose(){dead=true;clear();for(const [name,handler]of events)doc.removeEventListener(name,handler,true);panel?.remove();overlay?.remove();}};
 }
 // Lumped energy balance: C dT/dt = P - (T - ambient)/R.
 // The electrical solve supplies constant dissipated power during the pulse.
 function thermalPulse({lossW,ambientC,resistanceKW,capacityJK,onSeconds,offSeconds}){
  if(![lossW,ambientC,resistanceKW,capacityJK,onSeconds,offSeconds].every(Number.isFinite)||
   lossW<0||ambientC< -273.15||resistanceKW<=0||capacityJK<=0||onSeconds<=0||offSeconds<0)
   throw Error('Enter ambient temperature, positive R and C, and a positive heating time. Cooling time can be zero.');
  const tau=resistanceKW*capacityJK,rise=lossW*resistanceKW;
  if(!(tau>0)||![tau,rise,ambientC+rise,onSeconds+offSeconds].every(Number.isFinite))
   throw Error('Thermal inputs are outside the supported range.');
  const heat=t=>rise*(-Math.expm1(-t/tau)),peak=heat(onSeconds);
  const temperature=t=>ambientC+(t<=onSeconds?heat(t):peak*Math.exp(-(t-onSeconds)/tau));
  return {tau,peakC:ambientC+peak,steadyC:ambientC+rise,endC:temperature(onSeconds+offSeconds),temperature};
 }
 function thermalPanel(make,lossW){
  const panel=make('details'),form=make('div'),out=make('output'),fields={};
  panel.className='thermal-pulse';
  panel.append(make('summary','Thermal transient · Experimental'),make('small','Single thermal mass · '+(lossW>=1?Number(lossW.toPrecision(4))+' W':Number((lossW*1000).toPrecision(4))+' mW')+' copper loss. Enter effective values for the same region. This estimates average temperature, not local hot spots.'),form,out);
  for(const [key,title,value] of [['ambientC','Ambient (°C)',25],['resistanceKW','Thermal R (K/W)',''],['capacityJK','Heat capacity (J/K)',''],['onSeconds','Heating (s)',60],['offSeconds','Cooling (s)',60]]){
   const label=make('label',title),input=make('input');
   input.type='number';input.step='any';input.value=String(value);input.placeholder='Required';
   fields[key]=input;label.append(input);form.append(label);
  }
  function update(){
   out.replaceChildren();
   if(Object.values(fields).some(el=>!el.value.trim())){out.textContent='Complete the inputs to plot temperature.';return;}
   const options=Object.fromEntries(Object.entries(fields).map(([k,el])=>[k,Number(el.value)]));
   try{
    const r=thermalPulse({...options,lossW}),duration=options.onSeconds+options.offSeconds;
    const fmt=x=>x.toFixed(1)+' °C';
    const chart=make('canvas'),cursor=make('input'),readout=make('span');
    chart.width=560;chart.height=160;chart.setAttribute('aria-hidden','true');
    cursor.type='range';cursor.min='0';cursor.max='1000';cursor.value=String(Math.round(1000*options.onSeconds/duration));
    cursor.setAttribute('aria-label','Thermal plot time');
    const scale=make('small');scale.style.display='flex';scale.style.justifyContent='space-between';scale.append(make('span','0 s'),make('span',Number(duration.toPrecision(4))+' s'));
    out.append(make('strong','Peak '+fmt(r.peakC)+' · End '+fmt(r.endC)),make('small','Time constant '+Number(r.tau.toPrecision(4))+' s · Continuous '+fmt(r.steadyC)),chart,scale,cursor,readout);
    const ctx=chart.getContext('2d');
    const draw=()=>{
     const pos=Number(cursor.value)/1000,t=pos*duration;
     readout.textContent=Number(t.toPrecision(4))+' s · '+fmt(r.temperature(t));
     cursor.setAttribute('aria-valuetext',readout.textContent);
     if(!ctx)return;
     ctx.clearRect(0,0,560,160);ctx.lineWidth=3;
     const split=options.onSeconds/duration;
     for(const [start,end,color] of [[0,split,'#e68a32'],[split,1,'#4099d8']]){
      ctx.beginPath();ctx.strokeStyle=color;
      for(let i=0;i<=180;i++){
       const x=start+(end-start)*i/180;
       ctx.lineTo(x*560,150-140*(r.temperature(x*duration)-options.ambientC)/(r.peakC-options.ambientC||1));
      }
      ctx.stroke();
     }
     ctx.fillStyle=root.getComputedStyle(panel).color;ctx.fillRect(pos*556,0,3,160);
    };
    cursor.oninput=draw;chart.onpointermove=e=>{cursor.value=String(Math.round(1000*e.offsetX/(chart.clientWidth||1)));draw();};draw();
   }catch(e){out.textContent=e.message;}
  }
  form.oninput=update;panel.ontoggle=()=>{if(panel.open)update();};return panel;
 }
 const API={thermalPulse,boardInfo,savedStackup,stackupDefaults,contactCandidates,contactTargets,overlayGeometry,isolationPrimitives,createWorker,mount};root.KiCadFastPIWorkspace=API;if(typeof module==='object'&&module.exports)module.exports=API;
})(globalThis);
