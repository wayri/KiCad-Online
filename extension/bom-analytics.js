/* Source-bound, read-only BOM and PCB statistics. No copper union or refill. */
((root)=>{
'use strict';
const diff=root.KiCadDesignDiff||(typeof require==='function'?require('./design-diff.js'):null);
const value=x=>x&&typeof x==='object'&&!Array.isArray(x)?x.quoted:x;
const kind=x=>Array.isArray(x)?String(value(x[0])):'';
const children=(x,k)=>Array.isArray(x)?x.filter(n=>kind(n)===k):[];
const child=(x,k)=>Array.isArray(x)?x.find(n=>kind(n)===k):undefined;
const field=(x,k)=>value(child(x,k)?.[1]);
function bom(objects,path){
 if(!Array.isArray(objects)||objects.length>100000)throw new Error('BOM object limit exceeded.');
 const parts=objects.filter(o=>(!path||o.path===path)&&['symbol','footprint'].includes(o.kind));
 // Multi-unit symbols count once per saved file/reference. Different files retain identity.
 const unique=new Map();for(const o of parts){const key=JSON.stringify([o.path,o.kind==='footprint'?(o.uuid||o.id):(o.reference||o.uuid||o.id)]);if(!unique.has(key))unique.set(key,o);}
 const physical=[...unique.values()],eligible=physical.filter(o=>!o.excludeFromBom),groups=new Map();
 for(const o of eligible){const p=o.properties||{},key=JSON.stringify([p.Value||'',p.Footprint||p['Library ID']||'',o.populated!==false]);if(!groups.has(key))groups.set(key,{value:p.Value||'',footprint:p.Footprint||p['Library ID']||'',populated:o.populated!==false,parts:[]});groups.get(key).parts.push(o);}
 return {parts:physical,groups:[...groups.values()].sort((a,b)=>a.value.localeCompare(b.value)),total:physical.length,fitted:physical.filter(o=>o.populated!==false).length,dnp:physical.filter(o=>o.populated===false).length,excluded:physical.length-eligible.length,eligible:eligible.length};
}
function csv(result){
 const cell=x=>{let s=String(x??'');if(/^[\s]*[=+@-]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
 const rows=[['Reference','Value','Footprint','Population','File']];for(const group of result.groups)for(const o of group.parts)rows.push([o.reference||'',group.value,group.footprint,group.populated?'Fitted':'DNP',o.path]);return rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}
const METRIC_NUMBER='[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+|(?=\\.))(?:\\.\\d+)?';
const MONEY_UNIT='[A-Za-z]{3}|US\\$|CA\\$|AU\\$|HK\\$|NZ\\$|[\\$€£¥₹]';
const moneyPattern=new RegExp('^\\s*(?:('+MONEY_UNIT+')\\s*)?('+METRIC_NUMBER+')(?:\\s*('+MONEY_UNIT+'))?\\s*$');
const powerPattern=new RegExp('^\\s*('+METRIC_NUMBER+')\\s*(W|mW|[uµμ]W|nW|kW)?\\s*$','i');
const numberPattern=new RegExp('^'+METRIC_NUMBER+'$');
const currencyCode=Object.freeze({'€':'EUR','£':'GBP','₹':'INR','US$':'USD','CA$':'CAD','AU$':'AUD','HK$':'HKD','NZ$':'NZD'});
const powerScale={w:1,mw:1e-3,uw:1e-6,'µw':1e-6,'μw':1e-6,nw:1e-9,kw:1000};
const currencyPattern=new RegExp('^(?:'+MONEY_UNIT+')$');
const symbolCurrencies={'$':new Set(['USD','CAD','AUD','NZD','HKD','SGD','TWD','MXN','ARS','CLP','COP','BMD','BSD','XCD','FJD','BBD','BZD','JMD','SBD','SRD','GYD']), '¥':new Set(['JPY','CNY'])};
const toCurrency=value=>{const key=String(value||'').trim().toUpperCase();return Object.hasOwn(currencyCode,key)?currencyCode[key]:currencyPattern.test(key)?key:'';};
function fieldMetric(parts,field,mode,currencyField='Currency'){
 const totals=new Map();let missing=0,invalid=0,used=0,eligible=0;
 const headerUnit=field.match(/[([]([^()[\]]+)[)\]]\s*$/)?.[1];
 for(const part of parts){
  if(part.populated===false||part.excludeFromBom)continue;
  eligible++;
  const props=part.properties,raw=Object.hasOwn(props||{},field)?String(props[field]??'').trim():'';
  if(!raw){missing++;continue;}
  let parsed=null,unit='';
  if(mode==='currency'){
   const match=moneyPattern.exec(raw),declared=toCurrency(props&&Object.hasOwn(props,currencyField)?props[currencyField]:'')||toCurrency(headerUnit);
   if(match){
    const prefix=toCurrency(match[1]),suffix=toCurrency(match[3]);
    const labeled=[prefix,suffix,declared].filter(code=>code&&code!=='$'&&code!=='¥');
    const symbols=[prefix,suffix,declared].filter(code=>Object.hasOwn(symbolCurrencies,code));
    if(new Set(labeled).size<=1&&new Set(symbols).size<=1&&(!labeled.length||symbols.every(symbol=>symbolCurrencies[symbol].has(labeled[0])))){
     parsed=match[2];unit=labeled[0]||symbols[0]||'Unspecified currency';
    }
   }
  }else if(mode==='power'){
   const match=powerPattern.exec(raw);
   if(match){const symbol=match[2]||headerUnit||'W',scale=symbol==='MW'?1e6:powerScale[symbol.toLowerCase()];if(scale)parsed=Number(match[1].replace(/,/g,''))*scale;unit='W';}
  }else if(numberPattern.test(raw))parsed=raw;
  const amount=parsed===null?NaN:Number(typeof parsed==='string'?parsed.replace(/,/g,''):parsed);
  if(!Number.isFinite(amount)||Math.abs(amount)>1e12){invalid++;continue;}
  totals.set(unit,(totals.get(unit)||0)+amount);used++;
 }
 return {totals:[...totals].map(([unit,amount])=>({unit,amount})),eligible,used,missing,invalid};
}
function polygonArea(points){if(!Array.isArray(points)||points.length<3)return null;let area=0;for(let i=0;i<points.length;i++){const a=points[i],b=points[(i+1)%points.length];if(![a.x,a.y,b.x,b.y].every(Number.isFinite)||[a.x,a.y,b.x,b.y].some(v=>Math.abs(v)>100000))return null;area+=a.x*b.y-b.x*a.y;}return Math.abs(area)/2;}
const xy=(node,k)=>{const n=child(node,k);return{x:Number(value(n?.[1])),y:Number(value(n?.[2]))};};
const point=p=>p&&[p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=100000);
// Translate to the start before computing the circumcentre to avoid large-origin cancellation.
function arcLength(a,m,b){
 if(![a,m,b].every(point))return null;
 const ux=m.x-a.x,uy=m.y-a.y,vx=b.x-a.x,vy=b.y-a.y,d=2*(ux*vy-uy*vx);
 if(Math.abs(d)<=1e-12*Math.max(1,Math.hypot(ux,uy)*Math.hypot(vx,vy)))return null;
 const u2=ux*ux+uy*uy,v2=vx*vx+vy*vy,cx=(u2*vy-v2*uy)/d,cy=(ux*v2-vx*u2)/d,r=Math.hypot(cx,cy);
 const tau=2*Math.PI,positive=x=>(x%tau+tau)%tau,start=Math.atan2(-cy,-cx),mid=Math.atan2(uy-cy,ux-cx),end=Math.atan2(vy-cy,vx-cx);
 const sweep=positive(end-start),length=r*(positive(mid-start)<=sweep?sweep:tau-sweep);
 return Number.isFinite(length)?length:null;
}
function savedPolygonArea(poly){
 const pts=child(poly,'pts'),packed=pts?.[1];
 if(!(packed instanceof Float64Array))return polygonArea(children(pts,'xy').map(p=>({x:Number(value(p[1])),y:Number(value(p[2]))})));
 if(packed.length<6||packed.length%2)return null;
 let sum=0,px=packed[packed.length-2],py=packed[packed.length-1];
 for(let i=0;i<packed.length;i+=2){
  const x=packed[i],y=packed[i+1];
  if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>100000||Math.abs(y)>100000)return null;
  sum+=px*y-x*py;px=x;py=y;
 }
 return Math.abs(sum)/2;
}
function board(content){return boardTree(diff.parse(content,{compactCopper:true}));}
function boardTree(ast){
 if(kind(ast)!=='kicad_pcb')throw new Error('Board analytics requires a saved PCB.');
 const count=k=>children(ast,k).length,footprints=children(ast,'footprint');let pads=0,holes=0,smd=0,thru=0,length=0;
 const sideCounts={frontFootprints:0,backFootprints:0,frontSmd:0,backSmd:0,frontThru:0,backThru:0,smdFootprints:0,throughHoleFootprints:0};
 const drillMap=new Map(),viaSpecMap=new Map(),viaKinds={through:0,blind:0,micro:0};
 let minDrillMm=null,minAnnularRingMm=null;
 const addDrill=(dia,plated,source)=>{
  if(!Number.isFinite(dia)||dia<=0)return;
  if(minDrillMm===null||dia<minDrillMm)minDrillMm=dia;
  const rounded=Number(dia.toFixed(4)),key=`${rounded}|${plated?'PTH':'NPTH'}|${source}`;
  const entry=drillMap.get(key)||{diameterMm:rounded,plated:Boolean(plated),source,count:0};
  entry.count++;drillMap.set(key,entry);
 };
 for(const fp of footprints){
  const fpLayer=String(field(fp,'layer')||'');
  const isBack=/^B\./i.test(fpLayer),isFront=!isBack&&/^F\./i.test(fpLayer);
  if(isBack)sideCounts.backFootprints++;else if(isFront)sideCounts.frontFootprints++;
  let hasSmd=false,hasThru=false;
  for(const pad of children(fp,'pad')){
   pads++;
   const type=String(value(pad[2]));
   if(type==='smd'){smd++;hasSmd=true;}
   if(type==='thru_hole'||type==='np_thru_hole'){thru++;hasThru=true;}
   const drillNode=child(pad,'drill');
   if(drillNode){
    holes++;
    const raw=drillNode.slice(1).map(value).find(v=>Number.isFinite(Number(v))&&Number(v)>0);
    if(raw!==undefined)addDrill(Number(raw),type!=='np_thru_hole','Pad');
   }
  }
  if(hasThru){sideCounts.throughHoleFootprints++;if(isBack)sideCounts.backThru++;else if(isFront)sideCounts.frontThru++;}
  else if(hasSmd){sideCounts.smdFootprints++;if(isBack)sideCounts.backSmd++;else if(isFront)sideCounts.frontSmd++;}
 }
 for(const via of children(ast,'via')){
  const size=Number(field(via,'size')),drill=Number(field(via,'drill'));
  const tokens=via.slice(1).map(v=>typeof v==='string'?v:'').filter(Boolean);
  const vKind=tokens.includes('micro')?'micro':tokens.includes('blind')?'blind':'through';
  viaKinds[vKind]++;
  if(Number.isFinite(drill)&&drill>0)addDrill(drill,true,'Via');
  const ring=Number.isFinite(size)&&Number.isFinite(drill)&&size>drill?(size-drill)/2:null;
  if(ring!==null&&(minAnnularRingMm===null||ring<minAnnularRingMm))minAnnularRingMm=ring;
  if(Number.isFinite(size)&&Number.isFinite(drill)){
   const sR=Number(size.toFixed(4)),dR=Number(drill.toFixed(4)),key=`${sR}|${dR}|${vKind}`;
   const spec=viaSpecMap.get(key)||{sizeMm:sR,drillMm:dR,annularRingMm:ring!==null?Number(ring.toFixed(4)):null,kind:vKind,count:0};
   spec.count++;viaSpecMap.set(key,spec);
  }
 }
 const warnings=[],layers=new Map(),zones=[],version=Number(field(ast,'version'));
 const netNames=new Map(children(ast,'net').map(n=>[String(value(n[1])),String(value(n[2])||'')])),netTracks=new Map(),layerTracks=new Map(),trackArea=new Map(),narrowestTracks=new Map(),widestTracks=new Map();
 const traceWidthBuckets=[
  {label:'< 0.127 mm (< 5 mil)',min:0,max:0.127,count:0,lengthMm:0},
  {label:'0.127 – 0.20 mm (5–8 mil)',min:0.127,max:0.2,count:0,lengthMm:0},
  {label:'0.20 – 0.30 mm (8–12 mil)',min:0.2,max:0.3,count:0,lengthMm:0},
  {label:'0.30 – 0.50 mm (12–20 mil)',min:0.3,max:0.5,count:0,lengthMm:0},
  {label:'0.50 – 1.00 mm (20–40 mil)',min:0.5,max:1.0,count:0,lengthMm:0},
  {label:'> 1.00 mm (> 40 mil)',min:1.0,max:Infinity,count:0,lengthMm:0}
 ];
 let curvedLength=0,omittedTracks=0;
 for(const type of ['segment','arc'])for(const track of children(ast,type)){
  const a=xy(track,'start'),b=xy(track,'end'),n=type==='arc'?arcLength(a,xy(track,'mid'),b):point(a)&&point(b)?Math.hypot(b.x-a.x,b.y-a.y):null;
  if(n===null){omittedTracks++;continue;}if(type==='arc')curvedLength+=n;else length+=n;
  const declaration=child(track,'net'),rawNet=value(declaration?.[1]),named=version>=20260206&&typeof rawNet==='string'&&declaration?.length===2,code=named?`name:${rawNet}`:String(rawNet??'0'),layer=String(field(track,'layer')||'Unspecified');
  if(!netTracks.has(code))netTracks.set(code,{code,name:named?(rawNet||'Unassigned'):netNames.get(code)|| (code==='0'?'Unassigned':`Net ${code}`),lengthMm:0,segments:0,arcs:0});
  const net=netTracks.get(code);net.lengthMm+=n;net[type==='arc'?'arcs':'segments']++;
  layerTracks.set(layer,(layerTracks.get(layer)||0)+n);
  const width=Number(field(track,'width'));
  if(width>0&&Number.isFinite(width)){
   trackArea.set(layer,(trackArea.get(layer)||0)+n*width);
   if(!narrowestTracks.has(layer)||width<narrowestTracks.get(layer).widthMm)narrowestTracks.set(layer,{layer,widthMm:width,net:net.name});
   if(!widestTracks.has(layer)||width>widestTracks.get(layer).widthMm)widestTracks.set(layer,{layer,widthMm:width,net:net.name});
   const bucket=traceWidthBuckets.find(bk=>width>=bk.min&&width<bk.max)||traceWidthBuckets.at(-1);
   if(bucket){bucket.count++;bucket.lengthMm+=n;}
  }
 }
 if(omittedTracks)warnings.push(`${omittedTracks} malformed or unsupported tracks omitted from lengths.`);
 // Only a supported straight-edge envelope is used. It is not an outline union or inside-board test.
 const edgePoints=[];let unsupportedEdges=false;
 for(const shape of ast.filter(n=>kind(n).startsWith('gr_')&&field(n,'layer')==='Edge.Cuts')){
  let pts=[];if(['gr_line','gr_rect'].includes(kind(shape)))pts=[xy(shape,'start'),xy(shape,'end')];
  else if(kind(shape)==='gr_poly')pts=children(child(shape,'pts'),'xy').map(n=>({x:Number(value(n[1])),y:Number(value(n[2]))}));
  else unsupportedEdges=true;
  if(!pts.length||!pts.every(point))unsupportedEdges=true;else edgePoints.push(...pts);
 }
 let edgeBounds=null;if(edgePoints.length&&!unsupportedEdges){edgeBounds={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity};for(const p of edgePoints){edgeBounds.minX=Math.min(edgeBounds.minX,p.x);edgeBounds.maxX=Math.max(edgeBounds.maxX,p.x);edgeBounds.minY=Math.min(edgeBounds.minY,p.y);edgeBounds.maxY=Math.max(edgeBounds.maxY,p.y);}}
 const placementCandidates=[];
 for(const fp of footprints){const at=xy(fp,'at'),reasons=[];if(!point(at))reasons.push('No valid saved position');else {if(at.x===0&&at.y===0)reasons.push('Footprint origin at (0, 0)');if(edgeBounds&&(at.x<edgeBounds.minX||at.x>edgeBounds.maxX||at.y<edgeBounds.minY||at.y>edgeBounds.maxY))reasons.push('Footprint origin outside Edge.Cuts envelope');}
  if(reasons.length)placementCandidates.push({uuid:field(fp,'uuid')||field(fp,'tstamp')||null,reference:String(value(children(fp,'property').find(n=>value(n[1])==='Reference')?.[2])||value(children(fp,'fp_text').find(n=>value(n[1])==='reference')?.[2])||''),position:point(at)?at:null,reasons});
 }
 if(unsupportedEdges)warnings.push('Edge.Cuts envelope unavailable: curved or unsupported edge geometry.');
 for(const [index,zone] of children(ast,'zone').entries()){
  const record={index,uuid:field(zone,'uuid')||field(zone,'tstamp')||null,name:String(field(zone,'name')||field(zone,'net_name')||`Zone ${index+1}`),layers:[],outlineAreaMm2:0,fillAreaMm2:0,valid:true};
  for(const [type,total] of [['polygon','outlineAreaMm2'],['filled_polygon','fillAreaMm2']])for(const poly of children(zone,type)){
   const area=savedPolygonArea(poly);if(area===null){record.valid=false;warnings.push(`Zone ${index+1}: invalid polygon omitted.`);continue;}record[total]+=area;
   if(type==='filled_polygon'){const layer=String(field(poly,'layer')||field(zone,'layer')||'Unspecified');if(!record.layers.includes(layer))record.layers.push(layer);layers.set(layer,(layers.get(layer)||0)+area);}
  }
  record.missingSavedFill=!child(zone,'keepout')&&!child(zone,'rule_area')&&!children(zone,'filled_polygon').length;
  if(record.missingSavedFill)warnings.push(`Zone ${index+1}: no saved filled polygons.`);
  zones.push(record);
 }
 const envelopeAreaMm2=edgeBounds?(edgeBounds.maxX-edgeBounds.minX)*(edgeBounds.maxY-edgeBounds.minY):null;
 const areaCm2=envelopeAreaMm2&&envelopeAreaMm2>0?envelopeAreaMm2/100:null;
 const density=areaCm2?{footprintsPerCm2:footprints.length/areaCm2,padsPerCm2:pads/areaCm2,viasPerCm2:count('via')/areaCm2}:null;
 const drillTable=[...drillMap.values()].sort((a,b)=>a.diameterMm-b.diameterMm||b.count-a.count);
 const viaSpecs=[...viaSpecMap.values()].sort((a,b)=>b.count-a.count||a.drillMm-b.drillMm);
 return {copperLayers:(child(ast,'layers')||[]).slice(1).map(n=>String(value(n?.[1])||'')).filter(layer=>layer.endsWith('.Cu')),footprints:footprints.length,pads,drilledPads:holes,smdPads:smd,throughHolePads:thru,sideCounts,segments:count('segment'),arcs:count('arc'),vias:count('via'),viaKinds,viaSpecs,drillTable,minDrillMm,minAnnularRingMm,zones,straightTrackLengthMm:length,arcTrackLengthMm:curvedLength,totalTrackLengthMm:length+curvedLength,omittedTracks,netTracks:[...netTracks.values()].sort((a,b)=>b.lengthMm-a.lengthMm),layerTracks:[...layerTracks].map(([layer,lengthMm])=>({layer,lengthMm})),edgeBounds,envelopeAreaMm2,density,placementCandidates,narrowestTracks:[...narrowestTracks.values()],widestTracks:[...widestTracks.values()],traceWidthBuckets:traceWidthBuckets.filter(bk=>bk.count>0).map(({label,count:c,lengthMm})=>({label,count:c,lengthMm})),trackArea:[...trackArea].map(([layer,areaMm2])=>({layer,areaMm2})),boardThicknessMm:Number(field(child(ast,'general'),'thickness'))||null,layerFill:[...layers].map(([layer,areaMm2])=>({layer,areaMm2})),warnings,limits:'Areas are sums of absolute shoelace areas of saved straight-edge polygons; overlaps are counted repeatedly and hole contours are not subtracted. They are not copper union, material mass, clearance checks or a fresh zone fill. Track lengths are saved segment and circular-arc centreline sums, not point-to-point electrical lengths; vias add no length. Placement candidates require review, not confirmed unplaced components; coordinates and envelope do not prove placement intent or containment. BOM counts saved file/reference identities; reused sheet instances are not expanded.'};
}
root.KiCadBomAnalytics={bom,board,boardTree,polygonArea,arcLength,csv,fieldMetric};if(typeof module==='object'&&module.exports)module.exports=root.KiCadBomAnalytics;
})(typeof globalThis!=='undefined'?globalThis:this);
