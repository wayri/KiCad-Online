/* Experimental fixed-temperature 2.5D DC screening. Coordinates: mm; SI electrical outputs. */
((root)=>{'use strict';
const val=x=>x&&typeof x==='object'&&!Array.isArray(x)?x.quoted:x;
const tag=n=>Array.isArray(n)?String(val(n[0])):'';
const kids=(n,t)=>Array.isArray(n)?n.filter(x=>tag(x)===t):[];
const one=(n,t)=>kids(n,t)[0];
const num=(n,i=1)=>Number(val(n?.[i]));
const str=(n,i=1)=>String(val(n?.[i])??'');
const fail=message=>{throw new Error('Fast DC drop: '+message);};
function meshError(reason,message,suggestedStep){
 const error=new Error('Fast DC drop: '+message);
 error.meshReason=reason;
 error.suggestedStep=suggestedStep;
 throw error;
}
function positive(x,name){if(!Number.isFinite(x)||x<=0)fail(name+' must be explicitly supplied and positive');return x;}
function polygonContains(p,points){let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;}
function createPolygonTester(points,minY,maxY){
 if(points.length<=48||!(maxY>minY))return p=>polygonContains(p,points);
 const count=Math.min(128,Math.max(8,Math.ceil(points.length/12)));
 const span=maxY-minY,buckets=Array.from({length:count},()=>[]);
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const a=points[i],b=points[j];
  if(a.y===b.y)continue;
  const lo=Math.min(a.y,b.y),hi=Math.max(a.y,b.y);
  const b0=Math.max(0,Math.min(count-1,Math.floor((lo-minY)/span*count)));
  const b1=Math.max(0,Math.min(count-1,Math.floor((hi-minY)/span*count)));
  const edge=[a.x,a.y,b.x,b.y];
  for(let k=b0;k<=b1;k++)buckets[k].push(edge);
 }
 return p=>{
  const k=Math.max(0,Math.min(count-1,Math.floor((p.y-minY)/span*count)));
  const edges=buckets[k];let inside=false;
  for(let i=0;i<edges.length;i++){
   const e=edges[i],ay=e[1],by=e[3];
   if((ay>p.y)!==(by>p.y)&&p.x<(e[2]-e[0])*(p.y-ay)/(by-ay)+e[0])inside=!inside;
  }
  return inside;
 };
}
function extractPts(ptsNode,xy){
 if(!Array.isArray(ptsNode))return [];
 const out=[];
 for(let i=1;i<ptsNode.length;i++){
  const item=ptsNode[i],k=tag(item);
  if(k==='xy')out.push(xy(item));
  else if(k==='arc'){
   const s=one(item,'start'),m=one(item,'mid'),e=one(item,'end');
   if(s)out.push(xy(s));if(m)out.push(xy(m));if(e)out.push(xy(e));
  }
 }
 return out;
}
function distance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function routedArc(start,mid,end,halfWidth){
 if(![start,mid,end].every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))fail('Invalid routed arc coordinates');
 // Translate to the start before computing the circumcenter to retain
 // precision on arcs that are small relative to the board coordinates.
 const bx=mid.x-start.x,by=mid.y-start.y,cx=end.x-start.x,cy=end.y-start.y;
 const b2=bx*bx+by*by,c2=cx*cx+cy*cy,det=2*(bx*cy-by*cx);
 if(!Number.isFinite(det)||Math.abs(det)<=Number.EPSILON*Math.max(b2,c2)*8)fail('Degenerate routed arc');
 const ox=(b2*cy-c2*by)/det,oy=(bx*c2-cx*b2)/det,radius=Math.hypot(ox,oy);
 if(!Number.isFinite(radius)||radius<=0)fail('Invalid routed arc radius');
 const startAngle=Math.atan2(-oy,-ox),direction=Math.sign(det),turn=2*Math.PI;
 const sweepTo=(x,y)=>(direction*(Math.atan2(y,x)-startAngle)+turn)%turn;
 const sweep=sweepTo(cx-ox,cy-oy),onArc=(x,y)=>sweepTo(x,y)<=sweep;
 const center={x:start.x+ox,y:start.y+oy};
 const extrema=[start,mid,end];
 for(const [x,y] of [[1,0],[0,1],[-1,0],[0,-1]])if(onArc(x,y))extrema.push({x:center.x+x*radius,y:center.y+y*radius});
 const outer=radius+halfWidth,inner=Math.max(0,radius-halfWidth);
 const contains=p=>{
  const x=p.x-start.x-ox,y=p.y-start.y-oy,r2=x*x+y*y;
  if(r2>=inner*inner&&r2<=outer*outer&&(r2===0||onArc(x,y)))return true;
  return (p.x-start.x)**2+(p.y-start.y)**2<=halfWidth**2||(p.x-end.x)**2+(p.y-end.y)**2<=halfWidth**2;
 };
 const bounds=[Math.min(...extrema.map(p=>p.x))-halfWidth,Math.min(...extrema.map(p=>p.y))-halfWidth,
  Math.max(...extrema.map(p=>p.x))+halfWidth,Math.max(...extrema.map(p=>p.y))+halfWidth];
 return {contains,bounds};
}
const holeContains=(hole,p)=>hole.test?hole.test(p):Math.hypot(p.x-hole.p.x,p.y-hole.p.y)<hole.r;
function geometry(ast,net,layers){
 // Match the bounded design parser's one-million-node input ceiling. Mesh and
 // selected copper budgets below remain independent of unrelated board objects.
 if(ast.length>1000000)fail('Board object budget exceeded');let polygonPoints=0,zoneWork=0,featureMm=.2;
 const shapes=[],vias=[],unsupported=[];let holes=[];const names=layers.map(l=>l.name);
 const netIdsForName=new Set(),netNamesForId=new Set();
 for(const n of ast){if(tag(n)==='net'){const nid=val(n[1]),nname=String(val(n[2])??'');if(nname&&nname===net)netIdsForName.add(nid);if(nid===net&&nname)netNamesForId.add(nname);}}
 const selected=n=>{
  const nn=one(n,'net');
  if(nn){
   const nv=val(nn[1]),nv2=nn.length>2?val(nn[2]):undefined;
   if(nv===net||nv2===net)return true;
   if(netIdsForName.has(nv)||netNamesForId.has(nv)||(nv2!==undefined&&netNamesForId.has(nv2)))return true;
  }
  const zname=str(one(n,'net_name'));
  if(zname&&(zname===net||netNamesForId.has(zname)))return true;
  return false;
 };
 const xy=n=>({x:num(n),y:num(n,2)});
 const add=(layer,test,box,width)=>{if(!names.includes(layer))fail('Missing explicit copper-layer context for '+layer);if(!box.every(Number.isFinite))fail('Non-finite copper geometry');shapes.push({layer,test,box});if(width>0)featureMm=Math.min(featureMm,width);};
 const circle=(layer,p,r)=>add(layer,q=>Math.hypot(p.x-q.x,p.y-q.y)<=r,[p.x-r,p.y-r,p.x+r,p.y+r],2*r);
 for(const n of ast){const kind=tag(n);if(kind==='segment'&&selected(n)){const a=xy(one(n,'start')),b=xy(one(n,'end')),r=positive(num(one(n,'width')),'trace width')/2;add(str(one(n,'layer')),p=>distance(p,a,b)<=r,[Math.min(a.x,b.x)-r,Math.min(a.y,b.y)-r,Math.max(a.x,b.x)+r,Math.max(a.y,b.y)+r],2*r);}
 else if(kind==='arc'&&selected(n)){
  const width=positive(num(one(n,'width')),'routed arc width');
  const {contains,bounds}=routedArc(xy(one(n,'start')),xy(one(n,'mid')),xy(one(n,'end')),width/2);
  add(str(one(n,'layer')),contains,bounds,width);
 }
 else if(kind==='zone'&&selected(n)){if(one(n,'keepout'))continue;const fills=kids(n,'filled_polygon');if(!fills.length)fail('Selected net has an unfilled zone; refill and save in KiCad first');const fallbackLayer=str(one(n,'layer'))||(one(n,'layers')||[]).slice(1).map(val).find(l=>names.includes(l))||'';for(const fill of fills){const points=extractPts(one(fill,'pts'),xy);polygonPoints+=points.length;if(points.length<3||points.length>100000||polygonPoints>500000)fail('Invalid or excessive filled zone geometry');let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const pt of points){if(pt.x<minX)minX=pt.x;if(pt.y<minY)minY=pt.y;if(pt.x>maxX)maxX=pt.x;if(pt.y>maxY)maxY=pt.y;}zoneWork+=Math.min(points.length,32);add(str(one(fill,'layer'))||fallbackLayer,createPolygonTester(points,minY,maxY),[minX,minY,maxX,maxY]);}}
 else if(kind==='via'){const p=xy(one(n,'at')),r=num(one(n,'size'))/2,drill=positive(num(one(n,'drill')),'via drill'),ends=(one(n,'layers')||[]).slice(1).map(val),a=names.indexOf(ends[0]),b=names.indexOf(ends.at(-1));if(a<0||b<0)fail('Via layer span is unavailable in the supplied stackup');if(a===b)fail('Via needs a positive layer span');const span=names.slice(Math.min(a,b),Math.max(a,b)+1);if(!Number.isFinite(r)||r<=drill/2||!Number.isFinite(p.x)||!Number.isFinite(p.y))fail('Invalid via geometry');for(const layer of span)holes.push({layer,p,r:drill/2});if(selected(n)){positive(drill,'via drill');positive(r,'via radius');for(const layer of span)circle(layer,p,r);vias.push({p,drill,span,r});}}
 else if(kind==='footprint'){const at=one(n,'at'),origin=xy(at),angle=-(Number.isFinite(num(at,3))?num(at,3):0)*Math.PI/180;for(const pad of kids(n,'pad')){const position=xy(one(pad,'at')),p={x:origin.x+position.x*Math.cos(angle)-position.y*Math.sin(angle),y:origin.y+position.x*Math.sin(angle)+position.y*Math.cos(angle)},raw=(one(pad,'layers')||[]).slice(1).map(val),span=raw.includes('*.Cu')?names:raw.filter(l=>l.endsWith('.Cu')),padType=str(pad,2),drillNode=one(pad,'drill'),slotted=drillNode&&str(drillNode)==='oval',offset=one(drillNode,'offset'),pa=one(pad,'at'),theta=-(Number.isFinite(num(pa,3))?num(pa,3):0)*Math.PI/180,rawDrill=drillNode?num(drillNode,slotted?2:1):0,drillOnlyMeta=Boolean(drillNode&&!slotted&&drillNode.slice(1).every(Array.isArray)),hasDrill=Boolean(drillNode&&!drillOnlyMeta&&rawDrill!==0&&padType!=='smd'&&padType!=='connect'),drill=hasDrill?positive(rawDrill,'pad drill'):0;
  if(hasDrill){const width=drill,slotHeightMissing=drillNode[3]===undefined||Array.isArray(drillNode[3]),height=slotted&&!slotHeightMissing?positive(num(drillNode,3),'pad slot height'):drill,ox=offset?num(offset):0,oy=offset?num(offset,2):0;if(![p.x,p.y,ox,oy].every(Number.isFinite))fail('Non-finite pad drill geometry');const center={x:p.x+ox*Math.cos(theta)-oy*Math.sin(theta),y:p.y+ox*Math.sin(theta)+oy*Math.cos(theta)},extent=Math.max(width,height)/2;const test=q=>{const dx=q.x-center.x,dy=q.y-center.y,x=dx*Math.cos(theta)+dy*Math.sin(theta),y=-dx*Math.sin(theta)+dy*Math.cos(theta);return width>=height?distance({x,y},{x:-(width-height)/2,y:0},{x:(width-height)/2,y:0})<height/2:distance({x,y},{x:0,y:-(height-width)/2},{x:0,y:(height-width)/2})<width/2;};for(const layer of span)holes.push({layer,p:center,r:extent,test});}
  if(!selected(pad))continue;if(hasDrill&&slotted){unsupported.push('selected slotted drilled pads (plated slot barrel resistance is not modeled)');continue;}if(hasDrill&&offset){unsupported.push('selected offset drilled pads');continue;}
  const size=one(pad,'size'),w=positive(num(size),'pad width'),h=positive(num(size,2),'pad height'),shape=str(pad,3);
  if(!['rect','circle','oval','roundrect','trapezoid','custom'].includes(shape)){unsupported.push(shape+' pads');continue;}
  const primNode=shape==='custom'?one(pad,'primitives'):null;
  const customPrims=[];
  if(primNode){
   for(let pi=1;pi<primNode.length;pi++){
    const item=primNode[pi],pk=tag(item);
    if(pk==='gr_poly'){const pts=extractPts(one(item,'pts'),xy);if(pts.length>=3){let lx0=Infinity,ly0=Infinity,lx1=-Infinity,ly1=-Infinity;for(const pt of pts){if(pt.x<lx0)lx0=pt.x;if(pt.y<ly0)ly0=pt.y;if(pt.x>lx1)lx1=pt.x;if(pt.y>ly1)ly1=pt.y;}customPrims.push({kind:'poly',test:createPolygonTester(pts,ly0,ly1),ext:Math.max(Math.hypot(lx0,ly0),Math.hypot(lx1,ly0),Math.hypot(lx0,ly1),Math.hypot(lx1,ly1))});}}
    else if(pk==='gr_rect'){const a=xy(one(item,'start')),b=xy(one(item,'end'));const x0=Math.min(a.x,b.x),x1=Math.max(a.x,b.x),y0=Math.min(a.y,b.y),y1=Math.max(a.y,b.y);customPrims.push({kind:'rect',x0,y0,x1,y1,ext:Math.max(Math.hypot(x0,y0),Math.hypot(x1,y1))});}
    else if(pk==='gr_circle'){const c=xy(one(item,'center')),e=xy(one(item,'end')),cr=Math.hypot(e.x-c.x,e.y-c.y);customPrims.push({kind:'circle',c,cr,ext:Math.hypot(c.x,c.y)+cr});}
    else if(pk==='gr_line'){const a=xy(one(item,'start')),b=xy(one(item,'end')),lw=Math.max(0.05,num(one(item,'width'))||0.15)/2;customPrims.push({kind:'line',a,b,lw,ext:Math.max(Math.hypot(a.x,a.y),Math.hypot(b.x,b.y))+lw});}
   }
  }
  const trapDelta=shape==='trapezoid'?one(pad,'rect_delta'):null;
  const tdx=trapDelta?(num(trapDelta,1)||0):0,tdy=trapDelta?(num(trapDelta,2)||0):0;
  const primExtent=customPrims.reduce((m,pr)=>Math.max(m,pr.ext||0),0);
  const extent=Math.max(Math.hypot(w,h)/2,primExtent);
  for(const layer of span){add(layer,q=>{const dx=q.x-p.x,dy=q.y-p.y,x=dx*Math.cos(theta)+dy*Math.sin(theta),y=-dx*Math.sin(theta)+dy*Math.cos(theta);
   if(shape==='circle')return x*x+y*y<=(w/2)**2;
   if(shape==='rect')return Math.abs(x)<=w/2&&Math.abs(y)<=h/2;
   if(shape==='roundrect'){const rrNode=one(pad,'roundrect_rratio');const ratio=rrNode?num(rrNode):0.25;if(!Number.isFinite(ratio)||ratio<0||ratio>.5)fail('Invalid rounded pad corner ratio');const radius=Math.min(w,h)*ratio;return Math.hypot(Math.max(0,Math.abs(x)-(w/2-radius)),Math.max(0,Math.abs(y)-(h/2-radius)))<=radius;}
   if(shape==='trapezoid'){const halfW=Math.max(0.01,w/2+(tdx*(y/(h||1)))),halfH=Math.max(0.01,h/2+(tdy*(x/(w||1))));return Math.abs(x)<=halfW&&Math.abs(y)<=halfH;}
   if(shape==='custom'){
    if(Math.abs(x)<=w/2&&Math.abs(y)<=h/2)return true;
    const lp={x,y};
    for(const pr of customPrims){
     if(pr.kind==='poly'&&pr.test(lp))return true;
     if(pr.kind==='rect'&&x>=pr.x0&&x<=pr.x1&&y>=pr.y0&&y<=pr.y1)return true;
     if(pr.kind==='circle'&&Math.hypot(x-pr.c.x,y-pr.c.y)<=pr.cr)return true;
     if(pr.kind==='line'&&distance(lp,pr.a,pr.b)<=pr.lw)return true;
    }
    return false;
   }
   return w>=h?distance({x,y},{x:-(w-h)/2,y:0},{x:(w-h)/2,y:0})<=h/2:distance({x,y},{x:0,y:-(h-w)/2},{x:0,y:(h-w)/2})<=w/2;
  },[p.x-extent,p.y-extent,p.x+extent,p.y+extent],Math.min(w,h));}
  if(drill>0&&str(pad,2)==='thru_hole'&&span.length>=2)vias.push({p,drill,span,r:Math.max(Math.min(w,h)/2,Math.max(w,h)/2>drill/2?drill/2+0.05:Math.min(w,h)/2),isPad:true});}}
 }
 // Drill voids from every net matter physically, but only on a selected copper
 // layer and inside its bounds. A remote mounting hole must not exhaust a tiny
 // rail's geometry/mesh budget or be tested at every sampled point.
 const bounds=new Map();for(const shape of shapes){const box=bounds.get(shape.layer);if(box){box[0]=Math.min(box[0],shape.box[0]);box[1]=Math.min(box[1],shape.box[1]);box[2]=Math.max(box[2],shape.box[2]);box[3]=Math.max(box[3],shape.box[3]);}else bounds.set(shape.layer,shape.box.slice());}
 holes=holes.filter(h=>{const b=bounds.get(h.layer);return b&&h.p.x+h.r>=b[0]&&h.p.y+h.r>=b[1]&&h.p.x-h.r<=b[2]&&h.p.y-h.r<=b[3];});
 if(shapes.length+holes.length>10000||vias.length>1000)fail('Copper geometry budget exceeded');if(unsupported.length)fail('Unsupported selected-net geometry: '+[...new Set(unsupported)].join(', '));if(!shapes.length)fail('No supported copper on the selected net');
 const boxes=[...bounds.values()],box=[Math.min(...boxes.map(b=>b[0])),Math.min(...boxes.map(b=>b[1])),Math.max(...boxes.map(b=>b[2])),Math.max(...boxes.map(b=>b[3]))];
 return {shapes,vias,holes,polygonPoints,zoneWork,box,featureMm,activeLayers:bounds.size};
}
// Solve the two conductors independently. Only the supply field is retained
// for display, so a large return plane is never copied across the worker boundary.
function solveLoop(solve,ast,options){
 const {returnPath,...supply}=options;
 if(options.loadPowerW!==undefined||options.sinks?.length)fail('Return path requires one constant-current load.');
 if(!returnPath?.source||!returnPath.sink)fail('Choose both source-side and load-side return pads.');
 if(returnPath.net===supply.net)fail('Choose a return net different from the supply net.');
 let back;
 try{
  // Current flows from load back to source on the return conductor.
  const {dropV,resistanceOhm,lossW,cellSizeMm,residualA,meshAttempts}=solve(ast,{
   ...supply,net:returnPath.net,source:returnPath.sink,sink:returnPath.source,sourceVoltageV:0
  });
  back={net:returnPath.net,dropV,resistanceOhm,lossW,cellSizeMm,residualA,meshAttempts};
 }catch(error){fail('Return path unavailable. '+error.message);}
 const forward=solve(ast,supply);
 const loop={dropV:forward.dropV+back.dropV,resistanceOhm:forward.resistanceOhm+back.resistanceOhm,
  lossW:forward.lossW+back.lossW,voltageV:forward.voltageV-back.dropV};
 if(!Object.values(loop).every(Number.isFinite))fail('Loop results exceed numerical range.');
 return {...forward,returnPath:back,loop,warnings:forward.warnings.map(warning=>warning===singleNetWarning?
  'Loop totals include the selected return path. The field, via and thermal results describe the supply net only.':warning)};
}
const singleNetWarning='Single-net voltage is relative to the supplied ideal source; return-network impedance is not included.';
function solveBoard(ast,options){
 if(options?.returnPath!==undefined)return solveLoop(solveBoard,ast,options);
 if(options?.loadPowerW!==undefined)fail('Use solveAdaptive with loadPowerW and omit currentA for a constant-power load');
 const step=positive(options?.cellSizeMm,'cell size (mm)');
 return solveMesh(prepareBoard(ast,options),step);
}
function prepareBoard(ast,options){
 const {layers,source,sink,sinks}=options||{};if(!Array.isArray(ast)||tag(ast)!=='kicad_pcb')fail('A parsed KiCad PCB is required');if(!Array.isArray(layers)||!layers.length||layers.length>64)fail('Explicit ordered copper stackup required');
 const multiSinks=Array.isArray(sinks)&&sinks.length?sinks:null;
 const sigma=positive(options.conductivitySm,'conductivity (S/m)');
 const current=multiSinks?multiSinks.reduce((sum,item)=>sum+positive(item?.currentA,'sink current (A)'),0):positive(options.currentA,'sink current (A)');
 const voltage=options.sourceVoltageV;if(!Number.isFinite(voltage))fail('Explicit source voltage required');const net=options.net;if(net===undefined||net===null||net==='')fail('Explicit net ID required');
 const seen=new Set();for(let i=0;i<layers.length;i++){const l=layers[i];if(typeof l.name!=='string'||seen.has(l.name)||!Number.isFinite(l.zMm))fail('Unique copper layer names and finite elevations required');positive(l.thicknessMm,'copper thickness');if(i&&l.zMm<=layers[i-1].zMm)fail('Copper elevations must strictly increase');seen.add(l.name);}
 const g=geometry(ast,net,layers);
 const copperAt=(p,layer)=>g.shapes.some(s=>s.layer===layer&&p.x>=s.box[0]&&p.x<=s.box[2]&&p.y>=s.box[1]&&p.y<=s.box[3]&&s.test(p))&&!g.holes.some(h=>h.layer===layer&&holeContains(h,p));
 const viaAt=p=>g.vias.find(v=>v.span.includes(p.layer)&&Math.hypot(v.p.x-p.x,v.p.y-p.y)<=v.r);
 const sinkList=multiSinks?multiSinks.map((item,idx)=>({x:item.x,y:item.y,layer:item.layer,currentA:item.currentA,label:item.label||('Load '+(idx+1))})):[{...sink,currentA:current,label:sink?.label||'Load'}];
 for(const p of [source,...sinkList]){if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!seen.has(p.layer))fail('Source and sink need board coordinates and an explicit layer');if(!copperAt(p,p.layer)&&!viaAt(p))fail('Pick source and load on the selected net copper, pad or plated via.');}
 const plating=g.vias.length?positive(options.viaPlatingMm,'via plating thickness (mm)'):0;
 if(g.vias.some(v=>v.drill/2+plating>=v.r))fail('Via plating must fit inside the saved annulus');
 const thermalCoupling=Boolean(options.thermalCoupling),ambientTempC=Number.isFinite(options.ambientTempC)?options.ambientTempC:25;
 return {g,copperAt,viaAt,layers,source,sink:sinkList[0],sinkList,sigma,current,voltage,plating,thermalCoupling,ambientTempC};
}
function meshGrid(g,step){
 const [left,top,right,bottom]=g.box,minX=Math.floor(left/step)*step,minY=Math.floor(top/step)*step,nx=Math.ceil((right-minX)/step),ny=Math.ceil((bottom-minY)/step);
 const budgetRatio=Math.max(nx*ny*g.activeLayers/150000,nx*ny*(g.shapes.length+g.holes.length+(g.zoneWork??g.polygonPoints))/10000000);
 if(!Number.isFinite(budgetRatio)||budgetRatio>1)meshError('budget','Mesh budget exceeded at the tested resolution',step*Math.max(1.1,Math.sqrt(budgetRatio)*1.05));
 return {minX,minY,nx,ny};
}
function solveMesh(prepared,step){
 const {g,copperAt,viaAt,layers,source,sinkList,sigma,current,voltage,plating,thermalCoupling,ambientTempC}=prepared;
 const {minX,minY,nx,ny}=meshGrid(g,step);
 const nodes=[],index=new Map(),key=(l,x,y)=>l+':'+x+':'+y;
 for(let l=0;l<layers.length;l++){const shape=g.shapes.filter(s=>s.layer===layers[l].name);if(!shape.length)continue;const holes=g.holes.filter(h=>h.layer===layers[l].name);for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){const p={x:minX+(x+.5)*step,y:minY+(y+.5)*step};if(shape.some(s=>p.x>=s.box[0]&&p.x<=s.box[2]&&p.y>=s.box[1]&&p.y<=s.box[3]&&s.test(p))&&!holes.some(h=>holeContains(h,p))){index.set(key(l,x,y),nodes.length);nodes.push({...p,layer:layers[l].name,l,gx:x,gy:y});}}}
 if(nodes.length<2)meshError('resolution','Copper is unresolved at this cell size');
 const edges=[];for(let i=0;i<nodes.length;i++){const n=nodes[i],conductance=sigma*layers[n.l].thicknessMm*.001;for(const [dx,dy]of [[1,0],[0,1]]){const j=index.get(key(n.l,n.gx+dx,n.gy+dy));if(j!==undefined&&[.25,.5,.75].every(t=>copperAt({x:n.x+dx*step*t,y:n.y+dy*step*t},n.layer)))edges.push({a:i,b:j,g:conductance,baseG:conductance,areaM2:step*layers[n.l].thicknessMm*1e-6,kind:'sheet'});}}
 let searchCells=0;
 function nearest(p,layer,maxDistance,label){
  const l=layers.findIndex(item=>item.name===layer);
  const x0=Math.max(0,Math.floor((p.x-maxDistance-minX)/step-.5)),x1=Math.min(nx-1,Math.ceil((p.x+maxDistance-minX)/step-.5));
  const y0=Math.max(0,Math.floor((p.y-maxDistance-minY)/step-.5)),y1=Math.min(ny-1,Math.ceil((p.y+maxDistance-minY)/step-.5));
  searchCells+=Math.max(0,x1-x0+1)*Math.max(0,y1-y0+1);
  if(searchCells>10000000)meshError('budget','Via connection search budget exceeded at the tested resolution',step*1.5);
  let id=-1,d=Infinity;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
   const i=index.get(key(l,x,y));if(i===undefined)continue;
   const dd=Math.hypot(nodes[i].x-p.x,nodes[i].y-p.y);if(dd<d){d=dd;id=i;}
  }
  if(d>maxDistance)meshError('resolution',label+' is unresolved at '+p.x.toFixed(4)+', '+p.y.toFixed(4)+' mm on '+layer+' at this mesh size');
  return id;
 }
 for(let vi=0;vi<g.vias.length;vi++){const via=g.vias[vi],ids=via.span.map(l=>nearest(via.p,l,via.drill/2+step*1.5,'Via'));for(let k=1;k<ids.length;k++){const a=ids[k-1],b=ids[k],length=Math.abs(layers[nodes[b].l].zMm-layers[nodes[a].l].zMm)*.001,area=Math.PI*((via.drill/2+plating)**2-(via.drill/2)**2)*1e-6,gVia=sigma*area/length;edges.push({a,b,g:gVia,baseG:gVia,areaM2:area,kind:'via',viaIndex:vi});}}
 const terminal=(p,label)=>{const via=viaAt(p);return nearest(p,p.layer,via?Math.max(step,via.drill/2+step*1.5):step,label);};
 const s=terminal(source,'Source contact');
 const sinkIndices=sinkList.map((sk,idx)=>terminal(sk,sk.label||('Load contact '+(idx+1))));
 const t=sinkIndices[0];
 if(sinkIndices.some(ti=>ti===s))meshError('resolution','Terminals resolve to the same cell');
 const adjacency=nodes.map(()=>[]);for(const e of edges){adjacency[e.a].push(e.b);adjacency[e.b].push(e.a);}const connected=new Set([s]),queue=[s];for(let k=0;k<queue.length;k++)for(const j of adjacency[queue[k]])if(!connected.has(j)){connected.add(j);queue.push(j);}if(sinkIndices.some(ti=>!connected.has(ti)))meshError('resolution','Source and sink are disconnected at this mesh resolution');
 for(const e of edges)if(!Number.isFinite(e.g)||e.g<=0||!Number.isFinite(e.areaM2)||e.areaM2<=0)fail('Conductance is outside finite numerical range');if(!Number.isFinite(current*current)||current*current===0)fail('Current is outside numerical range');
 const active=queue.filter(i=>i!==s),remap=new Map(active.map((n,i)=>[n,i])),n=active.length,rhs=new Float64Array(n);
 for(let k=0;k<sinkList.length;k++)rhs[remap.get(sinkIndices[k])]-=sinkList[k].currentA;
 const runCG=()=>{
  const diagonal=new Float64Array(n),links=[];
  for(const e of edges)if(connected.has(e.a)&&connected.has(e.b)){const a=remap.get(e.a),b=remap.get(e.b);if(a!==undefined)diagonal[a]+=e.g;if(b!==undefined)diagonal[b]+=e.g;if(a!==undefined&&b!==undefined)links.push({a,b,g:e.g});}
  const multiply=(v,out)=>{for(let i=0;i<n;i++)out[i]=v[i]*diagonal[i];for(const e of links){out[e.a]-=e.g*v[e.b];out[e.b]-=e.g*v[e.a];}};
  const dot=(a,b)=>{let sum=0;for(let i=0;i<n;i++)sum+=a[i]*b[i];return sum;};
  const x=new Float64Array(n),ap=new Float64Array(n),r=rhs.slice(),z=Float64Array.from(r,(v,i)=>v/diagonal[i]),p=z.slice();
  let rz=dot(r,z),iterations=0,residual=Math.sqrt(dot(r,r));
  const iterationLimit=Math.min(4000,Math.floor(50000000/Math.max(1,n+links.length)));
  for(;iterations<iterationLimit&&residual>current*1e-8;iterations++){multiply(p,ap);const den=dot(p,ap);if(!(den>0))fail('Solver matrix breakdown');const alpha=rz/den;for(let i=0;i<n;i++){x[i]+=alpha*p[i];r[i]-=alpha*ap[i];z[i]=r[i]/diagonal[i];}const next=dot(r,z),beta=next/rz;for(let i=0;i<n;i++)p[i]=z[i]+beta*p[i];rz=next;residual=Math.sqrt(dot(r,r));}
  multiply(x,ap);residual=Math.sqrt(ap.reduce((sum,v,i)=>sum+(v-rhs[i])**2,0));
  if(!Number.isFinite(residual))fail('DC solver returned a non-finite residual; no result accepted');
  if(residual>current*1e-8)meshError('budget','DC solver did not converge within its work budget; no result accepted',step*1.5);
  return {x,iterations,residual};
 };
 let cg=runCG(),peakTempC=ambientTempC;
 if(thermalCoupling){
  // 2-step hot-copper Picard iteration: rho(T) = rho_0 * (1 + alpha_Cu * dT)
  const alphaCu=0.00393,cellAreaM2=Math.max(1e-8,step*step*1e-6),hConv=22; // W/(m^2*K) effective two-sided PCB cooling
  for(let pass=0;pass<2;pass++){
   const off=nodes.map((_,i)=>connected.has(i)?(i===s?0:cg.x[remap.get(i)]):0);
   peakTempC=ambientTempC;
   for(const e of edges){
    if(!connected.has(e.a)||!connected.has(e.b))continue;
    const drop=off[e.a]-off[e.b],P=drop*drop*e.g;
    const dT=Math.min(125,P/(hConv*(e.kind==='via'?e.areaM2*8:cellAreaM2*2)));
    const tempC=ambientTempC+dT;
    if(tempC>peakTempC)peakTempC=tempC;
    e.g=e.baseG/(1+alphaCu*Math.max(0,tempC-20));
   }
   cg=runCG();
  }
 }
 const {x,iterations,residual}=cg;
 const offsets=nodes.map((node,i)=>connected.has(i)?(i===s?0:x[remap.get(i)]):null);const solved=nodes.map((node,i)=>({...node,voltageV:connected.has(i)?voltage+offsets[i]:null}));let loss=0;const flows=edges.filter(e=>connected.has(e.a)&&connected.has(e.b)).map(e=>{const drop=offsets[e.a]-offsets[e.b],I=drop*e.g,P=drop*I;loss+=P;return {...e,currentA:I,currentDensityAm2:I/e.areaM2,lossW:P};});
 const sinkResults=sinkList.map((sk,k)=>{const si=sinkIndices[k],dV=-offsets[si];return {label:sk.label,x:sk.x,y:sk.y,layer:sk.layer,currentA:sk.currentA,voltageV:solved[si].voltageV,dropV:dV};});
 const totalDeliveredPowerLoss=sinkResults.reduce((sum,sr)=>sum+sr.dropV*sr.currentA,0);
 const drop=Math.max(...sinkResults.map(sr=>sr.dropV));
 if(!Number.isFinite(drop)||!Number.isFinite(loss)||solved.some(n=>n.voltageV!==null&&!Number.isFinite(n.voltageV))||flows.some(e=>![e.currentA,e.currentDensityAm2,e.lossW].every(Number.isFinite))||Math.abs(loss-totalDeliveredPowerLoss)>Math.max(loss,Math.abs(totalDeliveredPowerLoss))*1e-6)fail('Result failed finite-value or power-conservation checks; no result accepted');
 // Aggregate per-via current, density, and IPC-2152 10 C limit utilization
 const viaAgg=new Map();
 for(const e of flows){
  if(e.kind!=='via'||e.viaIndex===undefined)continue;
  const v=g.vias[e.viaIndex];if(!v)continue;
  const cur=viaAgg.get(e.viaIndex)||{x:v.p.x,y:v.p.y,drillMm:v.drill,span:v.span,currentA:0,currentDensityAm2:0,lossW:0,areaMm2:e.areaM2*1e6};
  if(Math.abs(e.currentA)>Math.abs(cur.currentA)){cur.currentA=e.currentA;cur.currentDensityAm2=e.currentDensityAm2;}
  cur.lossW+=e.lossW;
  viaAgg.set(e.viaIndex,cur);
 }
 const viaSummary=[...viaAgg.values()].map(v=>{
  const areaMils2=v.areaMm2*1550.0031;
  const ipc2152LimitA=0.048*Math.pow(10,0.44)*Math.pow(Math.max(0.1,areaMils2),0.725);
  const absI=Math.abs(v.currentA);
  const tempRiseC=10*Math.pow(absI/Math.max(1e-6,ipc2152LimitA),2);
  return {...v,absCurrentA:absI,ipc2152LimitA,utilizationPct:(absI/Math.max(1e-6,ipc2152LimitA))*100,tempRiseC};
 }).sort((a,b)=>b.absCurrentA-a.absCurrentA);
 return {experimental:true,method:thermalCoupling?'thermally-coupled 2.5D finite-volume DC':'fixed-temperature 2.5D finite-volume DC',nodes:solved,edges:flows,sourceIndex:s,sinkIndex:t,sinkResults,viaSummary,thermalCoupled:thermalCoupling,peakTempC,voltageV:solved[t].voltageV,dropV:drop,resistanceOhm:drop/current,currentA:current,lossW:loss,residualA:residual,iterations,cellSizeMm:step,unconnectedCells:nodes.length-connected.size,warnings:['Screening approximation: extrema depend on the mesh. Cell-center sampling can miss narrow gaps, thin traces and thermal-relief spokes. Verify critical results with the full PI workflow.',singleNetWarning,'Via barrels use lumped resistance attached to one nearby mesh cell; pad spreading is mesh dependent.',thermalCoupling?'Hot-copper resistivity feedback uses approximate convective cooling (22 W/m²·K); verify critical thermals with full 3D thermal FEA.':'No AC, temperature feedback, dielectric, or physical qualification is provided.']};
}
// A passive fixed-temperature network is linear. One unit-current solve supplies
// its Thevenin resistance and the complete field; no nonlinear mesh solves are
// needed. Select Vload = (Vs + sqrt(Vs^2 - 4RP))/2, using ratios to avoid Vs^2
// overflow and cancellation at small drops. The fold itself is not a stable
// high-voltage operating point, and is rejected with a small rounding margin.
function constantPowerResult(reference,sourceVoltageV,loadPowerW){
 const resistance=reference.resistanceOhm;
 if(!Number.isFinite(resistance)||resistance<=0)fail('Constant-power resistance is outside positive finite numerical range; no result accepted');
 const ratio=Math.sqrt(resistance)*Math.sqrt(loadPowerW)/sourceVoltageV,utilization=4*ratio*ratio;
 if(!Number.isFinite(utilization)||utilization>=1-1e-12)fail('Constant-power load reaches or exceeds the voltage-collapse limit (or is numerically too close); no high-voltage operating point accepted');
 const loadVoltage=sourceVoltageV*(.5+.5*Math.sqrt(1-utilization)),current=loadPowerW/loadVoltage;
 if(!Number.isFinite(current)||current<=0||!Number.isFinite(current*current)||current*current===0)fail('Constant-power current is outside numerical range; no result accepted');
 const nodes=reference.nodes.map(node=>({...node,voltageV:node.voltageV===null?null:sourceVoltageV+node.voltageV*current}));
 const edges=reference.edges.map(edge=>({...edge,currentA:edge.currentA*current,currentDensityAm2:edge.currentDensityAm2*current,lossW:edge.lossW*current*current}));
 const loss=edges.reduce((sum,edge)=>sum+edge.lossW,0),drop=reference.dropV*current,voltage=nodes[reference.sinkIndex].voltageV;
 const balance=new Float64Array(nodes.length);for(const edge of edges){balance[edge.a]+=edge.currentA;balance[edge.b]-=edge.currentA;}
 const residual=current*Math.sqrt(balance.reduce((sum,value,i)=>sum+(i===reference.sourceIndex||nodes[i].voltageV===null?0:(value/current+(i===reference.sinkIndex?1:0))**2),0));
 if(!Number.isFinite(loss)||!Number.isFinite(drop)||!Number.isFinite(residual)||residual>current*1e-8||voltage<=0||nodes.some(node=>node.voltageV!==null&&!Number.isFinite(node.voltageV))||edges.some(edge=>![edge.currentA,edge.currentDensityAm2,edge.lossW].every(Number.isFinite))||!Number.isFinite(sourceVoltageV*current)||Math.abs(voltage*current-loadPowerW)>loadPowerW*1e-6||Math.abs(loss-drop*current)>Math.max(loss,Math.abs(drop*current))*1e-6)fail('Constant-power result failed finite-value, residual or power-conservation checks; no result accepted');
 return {...reference,nodes,edges,currentA:current,voltageV:voltage,dropV:drop,lossW:loss,residualA:residual,loadMode:'power',loadPowerW,requestedLoadPowerW:loadPowerW,operatingPoint:'high-voltage',warnings:[...reference.warnings,'Constant-power load uses the high-voltage DC operating point; transient stability and regulator dynamics are not modeled.']};
}
// Keep the saved geometry and physical inputs fixed while adjusting the grid.
function solveAdaptive(ast,options){
 if(options?.returnPath!==undefined)return solveLoop(solveAdaptive,ast,options);
 const powerMode=options?.loadPowerW!==undefined;
 if(powerMode&&options.currentA!==undefined)fail('Supply either currentA or loadPowerW, not both');
 if(powerMode){positive(options.loadPowerW,'load power (W)');positive(options.sourceVoltageV,'constant-power source voltage (V)');}
 const requested=options?.cellSizeMm;
 if(requested!==undefined)positive(requested,'cell size (mm)');
 const prepared=prepareBoard(ast,{...options,...(powerMode?{currentA:1,sourceVoltageV:0}:{})});
 const {box,featureMm,activeLayers,shapes,holes,polygonPoints,zoneWork}=prepared.g;
 const initial=requested??featureMm/2;
 const area=(box[2]-box[0])*(box[3]-box[1]);
 // Aim well below the hard budgets initially so a dense plane can converge
 // within interactive time. Connectivity errors can still refine this size.
 const estimatedStep=Math.sqrt(area*Math.max(activeLayers/18000,(shapes.length+holes.length+(zoneWork??polygonPoints))/2500000));
 let step=requested??Math.max(initial,estimatedStep),last,tooFine=0,tooCoarse=Infinity,attempts=0;
 for(;attempts<8&&Number.isFinite(step)&&step>0;){
  attempts++;
  try{const linear=solveMesh(prepared,step),result=powerMode?constantPowerResult(linear,options.sourceVoltageV,options.loadPowerW):{...linear,loadMode:'current'};
   const adjustment=step<initial?'refinement':'coarsening';
   const warning=step!==initial?'Solver used automatic mesh '+adjustment+' from '+initial.toPrecision(4)+' to '+step.toPrecision(4)+' mm.':null;
   return {...result,meshAttempts:attempts,requestedCellSizeMm:requested,warnings:warning?[warning,...result.warnings]:result.warnings};
  }catch(error){
   if(!error.meshReason)throw error;
   last=error;
   if(error.meshReason==='budget'){
    tooFine=Math.max(tooFine,step);
    step=error.suggestedStep;
   }else{
    tooCoarse=Math.min(tooCoarse,step);
    step/=2;
   }
   if(tooFine>0&&Number.isFinite(tooCoarse)){
    if(tooCoarse/tooFine<1.02)break;
    if(!(step>tooFine&&step<tooCoarse))step=tooFine*Math.sqrt(tooCoarse/tooFine);
   }
  }
 }
 const combined=tooFine>0&&Number.isFinite(tooCoarse);
 const detail=combined?'Fast PI could not resolve a connected path within its compute budget. Check saved copper connectivity or use the full PI workflow for this net.':tooFine>0?'The selected net exceeds the Fast PI compute budget. Use the full PI workflow for this net.':(last?.message||'No usable mesh resolution was found')+'. Check the saved copper and selected contacts.';
 throw Error(detail+' Tried '+attempts+' automatic mesh '+(attempts===1?'resolution.':'resolutions.')+' No result accepted.');
}
function createContactValidator(ast,net,layers){
 const g=geometry(ast,net,layers);
 return p=>Boolean(p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&(g.vias.some(v=>v.span.includes(p.layer)&&Math.hypot(v.p.x-p.x,v.p.y-p.y)<=v.r)||(g.shapes.some(s=>s.layer===p.layer&&p.x>=s.box[0]&&p.x<=s.box[2]&&p.y>=s.box[1]&&p.y<=s.box[3]&&s.test(p))&&!g.holes.some(h=>h.layer===p.layer&&holeContains(h,p)))));
}
const api={solveBoard,solveAdaptive,createContactValidator};root.KiCadFastPI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
