/* Optional ODB++ review controls. Build lists and highlights only on demand. */
((root)=>{
 'use strict';
 const make=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;};
 const button=(title,run)=>{const b=make('button',title);b.type='button';b.onclick=run;return b;};
 const modules=new Map();
 function tool(name){
  if(!modules.has(name))modules.set(name,new Promise((resolve,reject)=>{
   const script=make('script');script.src=name;
   script.onload=resolve;
   script.onerror=()=>{modules.delete(name);reject(Error('Could not load '+name));};
   document.head.append(script);
  }));
  return modules.get(name);
 }
 async function baseline(file){
  if(/\.kicad_pcb$/i.test(file.name)){
   if(file.size>16*1024*1024)throw Error('PCB comparison limit is 16 MiB.');
   await tool('design-diff.js');
   return file.text();
  }
  const steps=await KiCadODB.jobs(await KiCadODB.archive(file));
  if(steps.length!==1)throw Error('Choose a single-step baseline archive.');
  const step=steps[0],meta=await KiCadODB.prepare(step),layers=[];
  let bytes=0,ops=0,points=0;
  for(const s of step.sources){
   if((bytes+=s.size)>24*1024*1024||s.size>8*1024*1024)throw Error('Baseline exceeds file limits.');
   const model=KiCadODB.build(await s.read(),s.path,s.odb);
   if((ops+=model.primitives.length)>100000||(points+=model.vertices)>500000)throw Error('Baseline exceeds comparison limits.');
   layers.push({path:s.path,model});
  }
  return {layers,notes:step.notes,...await KiCadODB.inspectStep(step,meta,layers)};
 }
 function open({host,layers,info,notes,draw,focus,say,report}){
  const {components,nets,issues}=info;
  let active=true,selected=null,highlight=[],diff=null,mode='',epoch=0;
  const all=()=>layers.filter(l=>l.model.kind==='odb');
  const summary=make('small',components.length+' parts · '+nets.length+' nets · '+info.pinCount+' pins');
  summary.title=info.source;
  const tools=make('div'),body=make('div'),choice=make('div');
  const file=make('input');file.type='file';file.hidden=true;file.accept='.tgz,.tar.gz,.tar,.zip,.kicad_pcb';
  const clear=()=>{selected=null;highlight=[];choice.replaceChildren();draw();};
  const netIndex=new Map(nets.map(n=>[n.name,n]));
  function select(item){
   selected=item;
   highlight=[];
   if(item.name)for(const layer of all()){
    const primitives=layer.model.primitives.filter(p=>p.netName===item.name&&p.polarity!=='clear');
    if(primitives.length)highlight.push({layer,primitives});
   }
   const label=make('strong',item.ref||item.name||item.label);
   choice.replaceChildren(label,button('Clear',clear));
   if(item.ref){
    choice.append(make('small',item.side+' · '+item.rotation+'° · '+item.part));
    const netNames=new Set(item.pins.map(p=>p.net).filter(Boolean));
    for(const n of [...netNames].slice(0,16))choice.append(button(n,()=>select(netIndex.get(n))));
   }else if(item.name){
    choice.append(make('small',item.features+' linked features · '+item.pins.length+' pins'));
    const refs=new Set(item.pins.map(p=>p.ref));
    for(const ref of [...refs].slice(0,12)){
     const part=components.find(c=>c.ref===ref);
     if(part)choice.append(button(ref,()=>select(part)));
    }
   }
   if(Number.isFinite(item.x))focus(item);
   else if(!highlight.length&&!item.pins?.length)say('No mapped geometry for this record.',true);
   draw();
  }
  function list(items,describe){
   const search=make('input'),rows=make('div');
   search.type='search';search.placeholder='Find '+mode.toLowerCase()+'…';search.setAttribute('aria-label',search.placeholder);
   rows.className='odb-list';
   function filter(){
    const q=search.value.trim().toLowerCase();
    rows.replaceChildren();let n=0;
    for(const item of items){
     const text=describe(item);
     if(q&&!text.toLowerCase().includes(q))continue;
     if(++n>60){rows.append(make('small','Refine search to see more.'));break;}
     rows.append(button(text,()=>select(item)));
    }
    if(!n)rows.append(make('small','No matching records.'));
   }
   search.oninput=filter;body.append(search,rows);filter();
  }
  function comparison(){
   body.append(button('Choose base PCB or ODB++ archive',()=>file.click()));
   if(!diff)return;
   body.append(make('small',diff.summary));
   const details=make('details');details.append(make('summary','Comparison scope'),make('small',diff.notes.join(' ')));body.append(details);
   if(diff.markers.length)list(diff.markers,m=>m.kind+' · '+m.label);
  }
  file.onchange=async()=>{
   const input=file.files[0];file.value='';if(!input)return;
   const request=++epoch;clear();diff=null;body.replaceChildren(make('small','Comparing saved geometry…'));
   try{
    await tool('odb-compare.js');
    const base=await baseline(input);
    if(!active||request!==epoch)return;
    diff=KiCadODBCompare.compare(base,{layers:all(),components,notes});
   }catch(e){if(active&&request===epoch)say(e.message,true);}
   if(active&&request===epoch){body.replaceChildren();comparison();draw();}
  };
  function checks(){
   const {criteria}=report();
   const candidates=[];
   let narrow=0,small=0;
   for(const l of all())for(const p of l.model.primitives){
    const drill=p.kind==='drill',diameter=p.routeCircle?p.width:p.r*2||p.width;
    const copper=['signal','mixed','power_ground'].includes(l.model.odbRole);
    if(drill&&diameter<criteria.minDrill)small++;
    else if(copper&&!p.guide&&!p.fill&&p.width<criteria.minTrack)narrow++;
    else continue;
    const pos=p.points?.[0]||p.start||p;
    if(candidates.length<500)candidates.push({x:pos.x,y:pos.y,label:l.path+' · '+Number((drill?diameter:p.width).toFixed(4))+' mm'});
   }
   body.append(make('strong','Fast DFM'),make('small',narrow+' strokes < '+criteria.minTrack+' mm · '+small+' drills < '+criteria.minDrill+' mm'),
    make('strong','Fast DFA'),make('small',components.length?issues.length+' shared origins or duplicate references · '+components.filter(c=>c.side==='bottom').length+' bottom parts':'Placement data unavailable'),
    make('small','Adjust limits in Analysis. Geometry screening only. Up to 500 DFM locations.'));
   if(issues.length||candidates.length)list([...issues,...candidates],item=>item.label);
  }
  function switchTo(name){
   epoch++;clear();body.replaceChildren();mode=mode===name?'':name;
   for(const b of tools.children)b.setAttribute('aria-pressed',String(b.textContent===mode));
   if(mode==='Parts')list(components,c=>c.ref+' · '+c.side+' · '+c.part);
   if(mode==='Nets')list(nets,n=>n.name+' · '+n.pins.length+' pins · '+n.features+' features');
   if(mode==='Diff')comparison();
   if(mode==='Checks')checks();
  }
  for(const name of ['Parts','Nets','Checks','Diff'])tools.append(button(name,()=>switchTo(name)));
  tools.append(button('3D',async()=>{try{await tool('odb-stack.js');if(active)KiCadODBStack.open({layers:all(),components});}catch(e){say(e.message,true);}}));
  tools.className='odb-tools';choice.className='odb-choice';
  host.replaceChildren(summary,tools,choice,body,file);host.hidden=false;
  function paint(ctx,screen,zoom){
   ctx.save();
   for(const {layer,primitives} of highlight)if(layer.visible&&layers.includes(layer))
    KiCadGerberRenderer.paint(ctx,{world_to_screen:screen,zoom},primitives,'#ffdc59');
   function dot(pt,color,r){
    const q=screen(pt);ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x,q.y,r,0,Math.PI*2);ctx.stroke();
   }
   if(mode==='Diff')for(const m of diff?.markers||[]){
    dot(m,({added:'#4dde99',removed:'#ff7777',modified:'#ffd466'})[m.kind],4);
    if(m.from){const a=screen(m.from),b=screen(m);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
   }
   if(selected){
    if(Number.isFinite(selected.x))dot(selected,'#ffdc59',10);
    for(const p of selected.pins||[])dot(p,'#ffdc59',4);
   }
   ctx.restore();
  }
  function pick(at,scale){
   let best=9/scale,hit=null;
   for(const c of components){
    const distance=Math.hypot(at.x-c.x,at.y-c.y);
    if(distance<best){best=distance;hit=c;}
    for(const p of c.pins){
     const d=Math.hypot(at.x-p.x,at.y-p.y);
     if(d<best){best=d;hit=netIndex.get(p.net)||c;}
    }
   }
   if(!hit)for(const l of all())if(l.visible)for(const p of l.model.primitives){
    if(!p.netName||p.polarity==='clear')continue;
    let d=Infinity;
    if(p.type==='circle')d=Math.hypot(p.x-at.x,p.y-at.y);
    if(p.type==='line'&&p.points.length===2){
     const [a,b]=p.points,x=b.x-a.x,y=b.y-a.y;
     const t=Math.max(0,Math.min(1,((at.x-a.x)*x+(at.y-a.y)*y)/(x*x+y*y||1)));
     d=Math.hypot(at.x-a.x-t*x,at.y-a.y-t*y);
    }
    if(d<best){hit=netIndex.get(p.netName);best=d;}
   }
   if(hit)select(hit);else clear();
  }
  return {paint,pick,dispose(){active=false;host.hidden=true;host.replaceChildren();},remove(){diff=null;switchTo(mode);}};
 }
 root.KiCadODBInspector={open,async panel(step){
  await tool('odb-panel.js');
  return root.KiCadODBPanel.expand(step);
 }};
})(globalThis);
