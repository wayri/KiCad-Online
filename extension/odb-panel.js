/* Bounded expansion of local ODB++ step instances. Coordinates are mm, Y down. */
((root)=>{
 'use strict';
 const check=(ok,msg)=>{if(!ok)throw Error(msg);};
 const attributes=text=>Object.fromEntries([...text.matchAll(/^[ \t]*(\w+)[ \t]*=([^\r\n]*)/gm)].map(m=>[m[1].toUpperCase(),m[2].trim()]));
 function number(value){
  const n=Number(value);check(value!==''&&Number.isFinite(n)&&Math.abs(n)<=100000,'Invalid panel coordinate.');return n;
 }
 function transform(r,unit,datum,i,j){
  const angle=number(r.ANGLE??0),a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  check(!r.FLIP||/^no$/i.test(r.FLIP),'Flipped layer stacks are unsupported. Open the board step.');
  check(!r.MIRROR||/^(yes|no)$/i.test(r.MIRROR),'Invalid mirror flag.');
  const mirror=/^yes$/i.test(r.MIRROR)?-1:1;
  const tx=number(r.X)*unit,ty=-number(r.Y)*unit;
  const dx=i*number(r.DX??0)*unit-datum.x,dy=-j*number(r.DY??0)*unit-datum.y;
  return {angle,mirror,point:({x,y})=>({
   x:number(tx+c*(x+dx)-s*mirror*(y+dy)),y:number(ty+s*(x+dx)+c*mirror*(y+dy))
  })};
 }
 function move(p,point){
  if(p.contours){
   const contours=p.contours.map(row=>row.map(point));return {contours,points:contours[0]};
  }
  if(p.points)return {points:p.points.map(point)};
  if(p.start)return {start:point(p.start),mid:point(p.mid),end:point(p.end)};
  return point(p);
 }
 async function expand(step,reader=root.KiCadODB){
  const cache=new Map(),instances=[],notes=new Set(),films=new Map();
  let bytes=0,ops=0,points=0,pins=0,parts=0,netCount=0;
  async function read(job){
   if(cache.has(job))return cache.get(job);
   const local={...job,notes:[...job.notes],sources:job.sources.map(s=>({...s,odb:{...s.odb}}))},meta=await reader.prepare(local);
   bytes+=new TextEncoder().encode(meta.data).length;
   for(const entry of job.placements)bytes+=entry.file.size;
   check(bytes<=24*1024*1024,'Panel source exceeds 24 MiB.');
   const header=await reader.header(job),attrs=attributes(header.split(/STEP-REPEAT/i)[0]);
   let units=attrs.UNITS?.toUpperCase()||meta.units;
   // Older Altium panels carry the unit convention only in the board's EDA header.
   if(!units){
    const name=/STEP-REPEAT\s*\{([^{}]*)\}/i.exec(header)?.[1];
    const child=name&&job.lookup(attributes(name).NAME?.toLowerCase());
    if(child?.eda&&child.eda.size<=8*1024*1024&&/^HDR Altium Designer/im.test(await child.eda.read()))units='INCH';
   }
   check(['MM','INCH'].includes(units),'Panel units unavailable. Open the board step.');
   const unit=units==='MM'?1:25.4;
   const datum={x:number(attrs.X_DATUM??0)*unit,y:-number(attrs.Y_DATUM??0)*unit};
   const repeats=[...header.matchAll(/STEP-REPEAT\s*\{([^{}]*)\}/gi)].map(m=>attributes(m[1]));
   check(repeats.length===(header.match(/STEP-REPEAT/gi)||[]).length,'Malformed panel repeat.');
   const layers=[];
   for(const src of local.sources){
    check(src.size<=8*1024*1024,'Panel layer exceeds 8 MiB.');
    const text=await src.read();
    bytes+=new TextEncoder().encode(text).length;
    check(bytes<=24*1024*1024,'Panel source exceeds 24 MiB.');
    const model=reader.build(text,src.path,{...src.odb,units});
    layers.push({path:src.path,model,src});
   }
   const info=await reader.inspectStep(local,meta,layers);
   for(const src of local.sources)delete src.odb.symbols;
   for(const msg of local.notes)notes.add(job.path+' '+msg);
   const result={job,unit,datum,repeats,layers,info};cache.set(job,result);return result;
  }
  async function visit(job,parent,ancestors){
   check(!ancestors.includes(job)&&ancestors.length<8,'Cyclic or too deeply nested ODB++ panel.');
   check(instances.length<257,'Panel exceeds 256 nested instances.');
   const data=await read(job);
   instances.push({...parent,data});
   for(const {model} of data.layers){
    ops+=model.primitives.length;points+=model.vertices;
    check(ops<=200000&&points<=1000000,'Panel exceeds the geometry budget. Open the board step.');
   }
   pins+=data.info.pinCount;parts+=data.info.components.length;netCount+=data.info.nets.length;
   check(pins<=150000&&parts<=20000&&netCount<=60000,'Panel exceeds inspection limits.');
   for(const r of data.repeats){
    const child=job.lookup(r.NAME?.toLowerCase());
    check(child,'Missing nested ODB++ step.');
    const nx=number(r.NX),ny=number(r.NY);
    check(Number.isInteger(nx)&&Number.isInteger(ny)&&nx>0&&ny>0&&nx*ny<=256,'Invalid or oversized panel array.');
    const {datum}=await read(child);
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
     const t=transform(r,data.unit,datum,i,j);
     await visit(child,{prefix:child.path+'['+instances.length+']/',point:p=>parent.point(t.point(p)),
      angle:parent.angle+parent.mirror*t.angle,mirror:parent.mirror*t.mirror},[...ancestors,job]);
    }
   }
  }
  await visit(step,{prefix:'',point:p=>p,angle:0,mirror:1},[]);
  const components=[],nets=[],issues=[];
  for(const {data,prefix,point,angle,mirror} of instances){
   const byNet=new Map();
   for(const n of data.info.nets){
    const net={...n,name:prefix+n.name,pins:[]};nets.push(net);byNet.set(n.name,net);
   }
   for(const c of data.info.components){
    const ref=prefix+c.ref;
    const placed={...c,...point(c),ref,bodyRotation:angle+mirror*(c.bodyRotation??c.rotation),rotation:(angle+mirror*c.rotation)%360,mirror:mirror*(c.mirror||1),pins:[]};
    for(const pin of c.pins){
     const n=byNet.get(pin.net),p={...pin,...point(pin),ref,net:n?.name};
     placed.pins.push(p);if(n)n.pins.push(p);
    }
    components.push(placed);
   }
   for(const issue of data.info.issues)issues.push({...issue,...point(issue),label:prefix+issue.label});
   for(const {model,src} of data.layers){
    const name=src.path.split('/').pop(),path=step.path+'/'+name;
    if(!films.has(name))films.set(name,{path,odb:src.odb,model:{...model,path,primitives:[],vertices:0,warnings:[]}});
    const out=films.get(name).model;
    for(const w of model.warnings)if(!out.warnings.includes(w))out.warnings.push(w);
    out.vertices+=model.vertices;
    for(const p of model.primitives){
     const q={...p,...move(p,point),uuid:prefix+p.uuid};
     if(p.netName)q.netName=prefix+p.netName;
     out.primitives.push(q);
    }
   }
  }
  check(films.size<=32,'Too many panel layers.');
  const sources=[...films.values()].sort((a,b)=>a.odb.order-b.odb.order);
  return {sources,notes:[...notes],count:instances.length-1,info:{components,nets,issues,pinCount:pins}};
 }
 const api={expand,transform};root.KiCadODBPanel=api;
 if(typeof module==='object')module.exports=api;
})(globalThis);
