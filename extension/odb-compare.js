/* Compare saved preview geometry in board coordinates. No alignment or refill. */
((root)=>{
 'use strict';
 const MAX_FEATURES=100000,MAX_POINTS=500000,MAX_MARKERS=500;
 const value=v=>v?.quoted??v;
 const child=(a,name)=>a.find(item=>Array.isArray(item)&&item[0]===name);
 const copper=name=>/^(?:f|b|in\d+)\.cu$/.test(name);
 const layerName=l=>l.path.split('/').pop().toLowerCase();
 function pcb(source){
  if(source.length>32*1024*1024||!/^\s*\(kicad_pcb\b/.test(source))throw Error('Select a KiCad PCB up to 32 MiB.');
  const parser=root.KiCadDesignDiff||(typeof module==='object'&&module.exports?require('./design-diff.js'):null);
  if(!parser)throw Error('KiCad PCB parser unavailable.');
  if(parser.sourceByteLength(source)>32*1024*1024)throw Error('Select a KiCad PCB up to 32 MiB.');
  const layers=new Map(),components=[];
  let count=0;
  for(const form of parser.parse(source,{compactCopper:true})){
   if(!Array.isArray(form))continue;
   if(form[0]==='layers'){
    for(const row of form){
     if(!Array.isArray(row))continue;
     const name=String(value(row[1])).toLowerCase();
     if(copper(name)&&!layers.has(name))layers.set(name,{path:name,model:{primitives:[]}});
    }
    continue;
   }
   if(!['footprint','module','segment'].includes(form[0]))continue;
   if(++count>MAX_FEATURES)throw Error('Too many KiCad tracks or placements to compare.');
   const layer=String(value(child(form,'layer')?.[1])).toLowerCase();
   if(form[0]==='segment'){
    if(!copper(layer))continue;
    if(!layers.has(layer))layers.set(layer,{path:layer,model:{primitives:[]}});
    const points=['start','end'].map(key=>{
     const p=child(form,key);
     return {x:p?.[1],y:p?.[2]};
    });
    layers.get(layer).model.primitives.push({type:'line',points,width:child(form,'width')?.[1]});
   }else{
    const ref=form.find(f=>Array.isArray(f)&&((f[0]==='property'&&value(f[1])==='Reference')||
     (f[0]==='fp_text'&&value(f[1])==='reference')));
    const at=child(form,'at');
    if(ref&&at)components.push({ref:value(ref[2]),x:at[1],y:at[2],side:layer==='b.cu'?'bottom':'top',rotation:-(at[3]??0)});
   }
  }
  return {layers:[...layers.values()],components};
 }
 function quantize(n,scale=10000){
  if(!Number.isFinite(n)||Math.abs(n)>1000000)throw Error('Invalid comparison coordinate or dimension.');
  return Math.round(n*scale);
 }
 const angle=a=>(quantize(a??0,1000)%360000+360000)%360000;
 // KiCad exports can round exact half-grid coordinates in either direction.
 function ticks(n,coarse,alternate){
  const q=quantize(n,coarse?100:10000);
  if(coarse&&alternate&&Math.abs(Math.abs(n*100-q)-0.5)<1e-7)return [q,q+Math.sign(n*100-q)];
  return [q];
 }
 function compare(base,head){
  const mixed=typeof base==='string';
  if(mixed)base=pcb(base);
  const notes=[
   'Uses saved mm coordinates without alignment. Check origins and layer names. This is not an electrical or manufacturing equivalence check.',
   mixed?'Only unique component placements and positive straight strokes on shared KiCad-named copper layers. Coordinates on a 0.01 mm grid, widths on a 0.0001 mm grid. Pads, drills, arcs and fills excluded.':
    'Loaded features by layer name on a 0.0001 mm grid and unique component placements. Contour order and segmentation can cause differences. Drawing order, nets and metadata ignored.'
  ];
  const markers=[],counts={added:0,removed:0,modified:0};
  let matched=0,features=0,points=0;
  function mark(kind,p,label,from){
   counts[kind]++;
   if(markers.length>=MAX_MARKERS)return;
   const marker={x:p.x,y:p.y,label:label.slice(0,160),kind};
   if(from)marker.from={x:from.x,y:from.y};
   markers.push(marker);
  }
  function placements(job){
   const refs=new Map();
   for(const c of job.components||[]){
    if(++features>MAX_FEATURES*2)throw Error('Too many placements to compare.');
    quantize(c.x);quantize(c.y);
    if(c.ref)refs.set(c.ref,refs.has(c.ref)?null:c);
   }
   return refs;
  }
  const a=placements(base),b=placements(head);
  let ambiguous=0;
  if(a.size&&b.size){
   for(const ref of new Set([...a.keys(),...b.keys()])){
    const old=a.get(ref),now=b.get(ref);
    if(old===null||now===null){ambiguous++;continue;}
    if(!old)mark('added',now,ref);
    else if(!now)mark('removed',old,ref);
    else{
     const moved=['x','y'].some(k=>!ticks(old[k],mixed,true).includes(ticks(now[k],mixed)[0]));
     const changes=[moved&&'position',old.side!==now.side&&'side',angle(old.rotation)!==angle(now.rotation)&&'rotation'].filter(Boolean);
     if(changes.length)mark('modified',now,ref+' · '+changes.join(', '),moved?old:null);
     else matched++;
    }
   }
   if(ambiguous)notes.push(ambiguous+' duplicate component references skipped.');
  }else notes.push('Placement comparison skipped because one or both inputs lack component records.');
  const shared=new Set(head.layers.map(layerName).filter(copper));
  if(mixed){
   const names=new Set(base.layers.map(layerName));
   for(const name of shared)if(!names.has(name))shared.delete(name);
   notes.push('Compared copper layers: '+([...shared].join(', ')||'none')+'.');
  }
  const pending=new Map();
  function visit(job,isBase){
   for(const layer of job.layers){
    const name=layerName(layer),model=layer.model;
    if(mixed&&!shared.has(name))continue;
    for(const p of model.primitives){
     if(mixed&&(p.type!=='line'||p.polarity==='clear'))continue;
     if(++features>MAX_FEATURES*2)throw Error('Comparison exceeds 200,000 features including placements.');
     const prefix=JSON.stringify([name,p.type,p.polarity||'dark',quantize(p.width??0),!!p.fill]);
     const label=name+' · '+p.type;
     let anchor,keys;
     if(p.type==='circle'){
      anchor=p;
      keys=[prefix+JSON.stringify([quantize(p.x),quantize(p.y),quantize(p.r)])];
     }else{
      const contours=p.contours||[p.type==='arc'?[p.start,p.mid,p.end]:p.points];
      for(const path of contours){
       points+=path.length;
       if(points>MAX_POINTS)throw Error('Comparison exceeds 500,000 points.');
      }
      const path=contours[0];
      anchor=path[0];
      if(p.type==='line'&&path.length===2){
       const [s,t]=path;
       anchor={x:(s.x+t.x)/2,y:(s.y+t.y)/2};
       const options=v=>ticks(v,mixed,isBase);
       keys=[];
       for(const x of options(s.x))for(const y of options(s.y))
        for(const u of options(t.x))for(const v of options(t.y))
         keys.push(prefix+[[x,y],[u,v]].sort().join('|'));
      }else{
       const coords=contours.map(c=>c.map(pt=>[quantize(pt.x),quantize(pt.y)]));
       if(p.type==='arc'&&String(coords[0][0])>String(coords[0][2]))coords[0].reverse();
       keys=[prefix+JSON.stringify(coords)];
       if(p.type==='arc')anchor=p.mid;
      }
     }
     if(!isBase){
      const entry=pending.get(keys[0]);
      if(entry)entry.count++;
      else pending.set(keys[0],{anchor,label,count:1});
     }else{
      const key=keys.find(k=>pending.has(k));
      if(!key)mark('removed',anchor,label);
      else{
       matched++;
       if(!--pending.get(key).count)pending.delete(key);
      }
     }
    }
   }
  }
  visit(head,false);visit(base,true);
  for(const {count,anchor,label} of pending.values())for(let i=0;i<count;i++)mark('added',anchor,label);
  if([base,head].some(job=>job.notes?.length||job.layers.some(l=>l.model.warnings?.length)))
   notes.push('Input notes or preview warnings present. Omitted geometry cannot be compared.');
  const total=counts.added+counts.removed+counts.modified;
  if(total>markers.length)notes.push('Showing the first '+markers.length+' of '+total+' changes.');
  const summary=total||matched?matched+' matched · '+counts.added+' added · '+counts.removed+' removed · '+counts.modified+' modified':'No comparable geometry or placements';
  return {summary,notes,markers};
 }
 root.KiCadODBCompare={compare};
 if(typeof module==='object'&&module.exports)module.exports=root.KiCadODBCompare;
})(globalThis);
