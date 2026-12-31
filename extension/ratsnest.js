/* Read-only ratsnest between disconnected pad islands in saved PCB copper. */
((root)=>{
 'use strict';
 const EPS=1e-7,TAU=2*Math.PI;
 const copperKinds=new Set(['pad','via','track','arc','zone']);
 const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
 const padAnchor=p=>p.kind==='pad'&&(!p.type||p.type==='pad');
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const turn=(a,b,p)=>(b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x);
 const wrap=angle=>(angle%TAU+TAU)%TAU;

 function pointSegment(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/length)):0;
  return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
 }
 function segmentContact(a,b,c,d,r){
  if(Math.max(a.x,b.x)+r<Math.min(c.x,d.x)||Math.max(c.x,d.x)+r<Math.min(a.x,b.x)||
     Math.max(a.y,b.y)+r<Math.min(c.y,d.y)||Math.max(c.y,d.y)+r<Math.min(a.y,b.y))return false;
  if(turn(a,b,c)*turn(a,b,d)<0&&turn(c,d,a)*turn(c,d,b)<0)return true;
  return pointSegment(a,c,d)<=r||pointSegment(b,c,d)<=r||pointSegment(c,a,b)<=r||pointSegment(d,a,b)<=r;
 }

 function arcPoints(p){
  const {start:a,mid:b,end:c}=p;
  if(![a,b,c].every(point))return null;
  const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y;
  const det=2*(bx*cy-by*cx),b2=bx*bx+by*by,c2=cx*cx+cy*cy;
  if(Math.abs(det)<=Number.EPSILON*Math.max(b2,c2)*8)return null;
  const ox=(b2*cy-c2*by)/det,oy=(bx*c2-cx*b2)/det,r=Math.hypot(ox,oy);
  const start=Math.atan2(-oy,-ox),direction=Math.sign(det);
  const sweep=direction*wrap(direction*(Math.atan2(cy-oy,cx-ox)-start));
  // Keep the chord error below one micron; omit pathological arcs at the cap.
  const increment=2*Math.acos(Math.max(-1,1-.001/r));
  const count=Math.max(2,Math.ceil(Math.abs(sweep)/Math.min(increment,Math.PI/8)));
  if(!Number.isFinite(count)||count>256)return null;
  const points=[a];
  for(let i=1;i<count;i++){
   const angle=start+sweep*i/count;
   points.push({x:a.x+ox+r*Math.cos(angle),y:a.y+oy+r*Math.sin(angle)});
  }
  points.push(c);
  return points;
 }

 function zoneEdges(points){
  const edges=new Map();
  const key=({x,y})=>x+','+y;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
   const a=points[j],b=points[i],from=key(a),to=key(b);
   if(from===to)continue;
   // KiCad joins inner contours with doubled-back bridges in saved fills.
   const id=from<to?from+';'+to:to+';'+from;
   if(edges.has(id))edges.delete(id);else edges.set(id,[a,b]);
  }
  return [...edges.values()];
 }

 function shape(p){
  const {layer}=p;
  if(p.kind==='pad'&&p.fill===false&&['circle','polygon'].includes(p.type))return null;
  if(point(p)&&Number.isFinite(p.r)&&p.r>0)return {source:p,layer,center:{x:p.x,y:p.y},radius:p.r,circle:true,
   x0:p.x-p.r,x1:p.x+p.r,y0:p.y-p.r,y1:p.y+p.r};
  const stroke=p.type==='line'||p.type==='arc';
  const savedWidth=Object.hasOwn(p,'savedTrackWidthMm')?p.savedTrackWidthMm:p.width;
  if(stroke&&!(savedWidth>0))return null;
  const raw=p.zoneCoordinates,points=raw
   ?Array.from({length:raw.length/2},(_,i)=>({x:raw[i*2],y:raw[i*2+1]}))
   :p.type==='arc'?arcPoints(p):p.points;
  if(!points||points.length<(stroke?2:3)||!points.every(point))return null;
  const radius=stroke?savedWidth/2:0;
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const {x,y} of points){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
  const center=point(p.padCenter)?p.padCenter:{x:(x0+x1)/2,y:(y0+y1)/2};
  const edges=p.kind==='zone'?zoneEdges(points):points.slice(0,stroke?-1:points.length)
   .map((a,i)=>[a,points[(i+1)%points.length]]);
  if(!edges.length)return null;
  return {source:p,layer,center,radius,edges,polygon:!stroke,
   x0:x0-radius,x1:x1+radius,y0:y0-radius,y1:y1+radius};
 }

 function inside(s,p,step){
  if(!s.polygon)return false;
  let result=false;
  for(const [a,b] of s.edges){
   if(!step())return false;
   if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)result=!result;
  }
  return result;
 }
 function contact(a,b,step){
  const r=a.radius+b.radius+EPS;
  if(a.circle&&b.circle)return distance(a.center,b.center)<=r;
  if(a.circle||b.circle){
   const round=a.circle?a:b,other=a.circle?b:a;
   if(inside(other,round.center,step))return true;
   for(const [p,q] of other.edges){if(!step())return false;if(pointSegment(round.center,p,q)<=r)return true;}
   return false;
  }
  if(inside(a,b.edges[0][0],step)||inside(b,a.edges[0][0],step))return true;
  for(const [p,q] of a.edges)for(const [s,t] of b.edges){
   if(!step())return false;
   if(segmentContact(p,q,s,t,r))return true;
  }
  return false;
 }

 function build(nets,options={}){
  const limit=(name,fallback,max)=>Number.isSafeInteger(options[name])&&options[name]>0?Math.min(options[name],max):fallback;
  const maxPrimitives=limit('maxPrimitives',10000,60000),maxChecks=limit('maxChecks',350000,2000000);
  const maxIslands=limit('maxIslands',256,512),maxLines=limit('maxLines',2000,10000),maxNets=limit('maxNets',2000,10000);
  const maxVertices=240000,lines=[],warnings=new Set(['Routing gaps from saved copper; not KiCad unrouted counts or DRC. Unsaved zone fills are unavailable.']);
  const stats={nets:0,primitives:0,checks:0,islands:0,connections:0,truncated:false};
  const finish=()=>({lines,status:'candidate-connections',warnings:[...warnings],stats});
  const warn=text=>{if(warnings.size<29)warnings.add(text);};
  if(!Array.isArray(nets))return finish();

  // The rendered board carries net codes even when KiCad omitted object UUIDs.
  const renderedByNet=new Map();
  const codes=new Set(nets.filter(net=>net.kind==='pcb').map(net=>net.code));
  for(const p of options.primitives||[]){
   if(!codes.has(p.netCode)||!copperKinds.has(p.kind))continue;
   if(!renderedByNet.has(p.netCode))renderedByNet.set(p.netCode,[]);
   renderedByNet.get(p.netCode).push(p);
  }
  let vertices=0;
  for(const net of nets.slice(0,maxNets)){
   if(net.kind&&net.kind!=='pcb')continue;
   if(stats.primitives>=maxPrimitives||stats.checks>=maxChecks||lines.length>=maxLines){stats.truncated=true;break;}
   stats.nets++;
   if(net.stats&&net.stats.pads<2)continue;
   const label=String(net.name||net.id||'Net').slice(0,100),shapes=[];
   const raw=Array.isArray(net.primitives)?net.primitives:[];
   const all=new Set([...raw,...(renderedByNet.get(net.code)||[])]);
   let incomplete=false,budget=false;
   for(const p of all){
    if(!copperKinds.has(p.kind)||p.hole||p.padType==='np_thru_hole'||!String(p.layer||'').endsWith('.Cu'))continue;
    vertices+=p.zoneCoordinates?p.zoneCoordinates.length/2:p.points?.length||(p.type==='arc'?256:1);
    if(stats.primitives>=maxPrimitives||vertices>maxVertices){budget=true;break;}
    stats.primitives++;
    const converted=shape(p);
    if(converted)shapes.push(converted);else incomplete=true;
   }
   if(budget){stats.truncated=true;continue;}
   const pads=shapes.filter(s=>padAnchor(s.source));
   const trackCount=shapes.filter(s=>s.source.kind==='track'||s.source.kind==='arc').length;
   if(incomplete||pads.length<2&&net.stats?.pads>=2||net.stats?.tracks>trackCount){warn(label+': airwires hidden because saved copper geometry is incomplete.');continue;}
   if(pads.length<2)continue;

   const parents=shapes.map((_,i)=>i),plated=new Map(),byLayer=new Map();
   const find=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
   const join=(i,j)=>{parents[find(i)]=find(j);};
   shapes.forEach((s,i)=>{
    if(!byLayer.has(s.layer))byLayer.set(s.layer,[]);
    byLayer.get(s.layer).push({s,i});
    const p=s.source;
    if(p.kind!=='via'&&(p.kind!=='pad'||p.padType!=='thru_hole'))return;
    const key=JSON.stringify([p.kind,p.kind==='via'?p.uuid||'':p.ownerUuid||p.uuid||'',p.name||'',s.center.x,s.center.y]);
    if(plated.has(key))join(i,plated.get(key));else plated.set(key,i);
   });
   const step=()=>{
    if(stats.checks>=maxChecks){budget=true;return false;}
    stats.checks++;
    return true;
   };
   pairs:for(const layer of byLayer.values()){
    layer.sort((a,b)=>a.s.x0-b.s.x0);
    for(let i=0;i<layer.length;i++){
     const {s:a,i:ai}=layer[i];
     for(let j=i+1;j<layer.length;j++){
      const {s:b,i:bi}=layer[j];
      if(b.x0>a.x1+EPS)break;
      if(!step())break pairs;
      if(b.y0>a.y1+EPS||a.y0>b.y1+EPS||find(ai)===find(bi))continue;
      if(contact(a,b,step))join(ai,bi);
      if(budget)break pairs;
     }
    }
   }
   if(budget){stats.truncated=true;continue;}
   const islands=new Map();
   shapes.forEach((s,i)=>{if(padAnchor(s.source)&&!islands.has(find(i)))islands.set(find(i),s.center);});
   stats.islands+=islands.size;
   const points=[...islands.values()];
   if(points.length>maxIslands){stats.truncated=true;warn(label+': airwires hidden because this net exceeds the island limit.');continue;}
   if(points.length<2)continue;

   // Draw a spanning tree of pad islands. Copper stubs without pads cannot
   // create a second endpoint or an airwire of their own.
   const visited=new Set([0]),cost=points.map(p=>distance(points[0],p)),previous=points.map(()=>0),pending=[];
   while(visited.size<points.length&&lines.length+pending.length<maxLines){
    let chosen=-1;
    for(let i=0;i<points.length;i++)if(!visited.has(i)&&(chosen<0||cost[i]<cost[chosen]))chosen=i;
    pending.push({a:{...points[previous[chosen]]},b:{...points[chosen]},netId:net.id,netName:net.name,path:net.path,lengthMm:cost[chosen],kind:'candidate-connection'});
    visited.add(chosen);
    for(let i=0;i<points.length;i++)if(!visited.has(i)){
     if(!step())break;
     const d=distance(points[chosen],points[i]);
     if(d<cost[i]){cost[i]=d;previous[i]=chosen;}
    }
    if(budget)break;
   }
   if(budget){stats.truncated=true;continue;}
   lines.push(...pending);
   if(visited.size<points.length)stats.truncated=true;
  }
  if(nets.length>maxNets)stats.truncated=true;
  if(stats.truncated)warnings.add('Work limit reached; some nets are omitted.');
  stats.connections=lines.length;
  return finish();
 }
 root.KiCadRatsnest={build};if(typeof module==='object'&&module.exports)module.exports=root.KiCadRatsnest;
})(typeof globalThis==='object'?globalThis:this);
