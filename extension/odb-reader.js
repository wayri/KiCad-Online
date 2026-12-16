/* Read-only ODB++ fabrication preview. All sizes and coordinates leave this module in mm. */
((root)=>{
 'use strict';
 const MiB=1024*1024, decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
 const check=(ok,message)=>{if(!ok)throw Error(message);};
 const archivePath=p=>/\.(?:zip|tgz|tar\.gz|tar)$/i.test(p);
 function key(path){
  const p=path.replace(/^(?:\.\/)+/,'').toLowerCase();
  check(p.length<=512&&!/[\\:\x00-\x1f]/.test(p)&&!p.startsWith('/')&&!p.split('/').includes('..'),'Unsafe ODB++ path.');
  return p;
 }
 async function expand(bytes,codec,limit){
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream(codec)).getReader();
  const chunks=[];let total=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   total+=value.length;
   if(total>limit){await reader.cancel();throw Error('ODB++ decompression limit exceeded.');}
   chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
 }
 const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
  return n;
 });
 function crc32(bytes){
  let crc=-1;
  for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255];
  return (crc^-1)>>>0;
 }
 // UNIX compress (.Z) uses little-endian LZW codes in groups of eight.
 function uncompress(raw){
  check(raw[0]===31&&raw[1]===157&&!(raw[2]&96),'Invalid .Z header.');
  const bits=raw[2]&31,block=raw[2]&128;
  check(bits>=9&&bits<=16,'Unsupported .Z code width.');
  const max=1<<bits,parent=new Uint16Array(max),tail=new Uint8Array(max),stack=new Uint8Array(max);
  let out=new Uint8Array(32768),used=0,pos=24,group=24,width=9,next=block?257:256,prev=-1,first=0;
  function put(byte){
   if(used===out.length){
    check(used<8*MiB,'ODB++ .Z file exceeds 8 MiB.');
    const larger=new Uint8Array(used*2);larger.set(out);out=larger;
   }
   out[used++]=byte;
  }
  function align(){
   pos=group+Math.ceil((pos-group)/(width*8))*width*8;
   group=pos;
  }
  while(pos+width<=raw.length*8){
   if(next===(1<<width)&&width<bits){align();width++;if(pos+width>raw.length*8)break;}
   const i=pos>>>3;
   const code=((raw[i]|raw[i+1]<<8|raw[i+2]<<16) >>> (pos&7))&((1<<width)-1);
   pos+=width;
   if(block&&code===256){align();next=257;width=9;prev=-1;continue;}
   check(code<=next&&(prev>=0||code<256),'Invalid .Z dictionary reference.');
   let cursor=code,n=0;
   if(code===next){stack[n++]=first;cursor=prev;}
   while(cursor>=256){stack[n++]=tail[cursor];cursor=parent[cursor];}
   put(first=cursor);
   while(n)put(stack[--n]);
   if(prev>=0&&next<max){parent[next]=prev;tail[next++]=first;}
   prev=code;
  }
  return out.subarray(0,used);
 }
 function textOf(path,bytes){
  if(path.endsWith('.z'))bytes=uncompress(bytes);
  try{return decode(bytes);}catch{return new TextDecoder('windows-1252').decode(bytes);}
 }
 function zip(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  let e=bytes.length-22;
  while(e>=Math.max(0,bytes.length-65557)&&u32(e)!==0x06054b50)e--;
  check(e>=Math.max(0,bytes.length-65557)&&e+22+u16(e+20)===bytes.length&&u32(e+4)===0,'Invalid or split ZIP.');
  const count=u16(e+10),entries=[];
  let i=u32(e+16);
  check(count<=4096&&i+u32(e+12)===e,'Unsupported ZIP directory.');
  for(let n=0;n<count;n++){
   check(i+46<=e&&u32(i)===0x02014b50,'Invalid ZIP entry.');
   const flags=u16(i+8),method=u16(i+10),crc=u32(i+16),length=u32(i+20),size=u32(i+24),nameLen=u16(i+28),offset=u32(i+42);
   const path=key(decode(bytes.subarray(i+46,i+46+nameLen)));
   i+=46+nameLen+u16(i+30)+u16(i+32);
   check(i<=e&&offset+30<=u32(e+16)&&u32(offset)===0x04034b50,'Invalid ZIP offsets.');
   if(path.endsWith('/'))continue;
   const start=offset+30+u16(offset+26)+u16(offset+28);
   check(start+length<=u32(e+16)&&!(flags&1)&&[0,8].includes(method),'Unsupported or damaged ZIP entry.');
   entries.push({path,size,read:async()=>{
    const raw=bytes.subarray(start,start+length);
    const data=method===8?await expand(raw,'deflate-raw',size):raw;
    check(data.length===size&&crc32(data)===crc,'ZIP checksum mismatch.');
    return textOf(path,data);
   }});
  }
  return entries;
 }
 function tar(bytes){
  const entries=[];
  for(let i=0,n=0;i+512<=bytes.length&&bytes[i];n++){
   check(n<4096,'Too many TAR entries.');
   const field=(at,len)=>decode(bytes.subarray(i+at,i+at+len)).split('\0')[0];
   const size=parseInt(field(124,12),8),prefix=field(345,155),type=bytes[i+156];
   const path=key((prefix?prefix+'/':'')+field(0,100));
   let sum=0;
   for(let j=0;j<512;j++)sum+=j>=148&&j<156?32:bytes[i+j];
   check(sum===parseInt(field(148,8),8)&&size>=0&&i+512+size<=bytes.length,'Invalid TAR header.');
   check([0,48,53,120,103].includes(type),'Unsupported TAR entry.');
   const data=bytes.subarray(i+512,i+512+size);
   if(!type||type===48)entries.push({path,size,read:async()=>textOf(path,data)});
   i+=512+Math.ceil(size/512)*512;
  }
  return entries;
 }
 async function archive(file){
  check(file.size<=32*MiB,'Maximum ODB++ archive size is 32 MiB.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes[0]===80&&bytes[1]===75)return zip(bytes);
  return tar(bytes[0]===31&&bytes[1]===139?await expand(bytes,'gzip',64*MiB):bytes);
 }
 async function jobs(entries){
  const files=new Map();
  for(const item of entries){
   const path=key(item.path).replace(/\.z$/,'');
   check(!files.has(path),'Ambiguous ODB++ paths.');
   files.set(path,item);
  }
  const matrices=[...files.keys()].filter(p=>/(^|\/)matrix\/matrix$/.test(p));
  check(matrices.length===1,'Select one ODB++ job with a matrix/matrix file.');
  const matrix=files.get(matrices[0]),base=matrices[0].slice(0,-13);
  check(matrix.size<=MiB,'ODB++ matrix too large.');
  const steps=[],layers=[];
  for(const match of (await matrix.read()).matchAll(/\b(STEP|LAYER)\s*\{([^{}]*)\}/gi)){
   const attrs=Object.fromEntries([...match[2].matchAll(/^[ \t]*(\w+)[ \t]*=([^\r\n]*)/gm)].map(m=>[m[1].toUpperCase(),m[2].trim().toLowerCase()]));
   check(attrs.NAME&&/^[\w. +()-]+$/.test(attrs.NAME)&&!['.','..'].includes(attrs.NAME),'Invalid matrix name.');
   (match[1].toUpperCase()==='STEP'?steps:layers).push(attrs);
  }
  check(steps.length&&steps.length<=32&&layers.length&&layers.length<=256,'Invalid or oversized ODB++ matrix.');
  check(new Set(steps.map(s=>s.NAME)).size===steps.length&&new Set(layers.map(l=>l.NAME)).size===layers.length,'Duplicate ODB++ matrix name.');
  const infoFile=files.get(base+'misc/info');
  const info=infoFile&&infoFile.size<65536?await infoFile.read():'';
  const defaultUnits=unitsOf(info)||(/^ODB_VERSION_MAJOR=[67]\s*$/m.test(info)?'INCH':null);
  const jobs=steps.map(step=>{
   const prefix=base+'steps/'+step.NAME+'/',sources=[],notes=[];
   const eda=files.get(prefix+'eda/data');
   const placements=layers.filter(l=>l.TYPE==='component').map(l=>({
    side:/bot/i.test(l.NAME)?'bottom':'top',file:files.get(prefix+'layers/'+l.NAME+'/components')
   })).filter(c=>c.file?.size);
   const customs=new Map();
   for(const [path,file] of files)if(path.startsWith(base+'symbols/')&&path.endsWith('/features'))customs.set(path.slice(base.length+8,-9),file);
   function add(file,name,role,visible){
    sources.push({...file,path:step.NAME+'/'+name,odb:{role,visible,units:defaultUnits,order:role==='profile'?999:layers.findIndex(l=>l.NAME===name)}});
   }
   const profile=files.get(prefix+'profile');
   if(profile)add(profile,'profile','profile',true);
   else notes.push('Board profile unavailable');
   for(const l of layers){
    if(!['signal','power_ground','mixed','solder_mask','solder_paste','silk_screen','drill','rout'].includes(l.TYPE))continue;
    const file=files.get(prefix+'layers/'+l.NAME+'/features');
    if(!file||l.POLARITY&&l.POLARITY!=='positive'){notes.push(l.NAME+' omitted');continue;}
    if(!file.size)continue;
    add(file,l.NAME,l.TYPE,['signal','mixed','power_ground','drill','rout'].includes(l.TYPE));
   }
   if(profile)sources.push(sources.shift());
   check(new Set(sources.map(s=>s.path)).size===sources.length,'Conflicting ODB++ layer paths.');
   check(sources.length<=32,'ODB++ preview supports up to 32 fabrication layers including profile.');
   return {path:step.NAME,sources,notes,eda,placements,customs,units:defaultUnits,
    headerFile:files.get(prefix+'stephdr'),lookup:name=>jobs.find(j=>j.path===name)};

  });
  return jobs;
 }
 async function header(job){
  if(!job.headerFile)return '';
  check(job.headerFile.size<=256*1024,'Step header too large.');
  return job.headerFile.read();
 }

 function unitsOf(text){
  return /^(?:UNITS\s*=\s*|U\s+)(MM|INCH)\s*$/im.exec(text)?.[1].toUpperCase();
 }
 async function prepare(step){
  const {eda,notes}=step;
  let data='';
  if(eda?.size&&eda.size<=8*MiB){
   try{data=await eda.read();}catch{notes.push('Could not read EDA metadata');}
  }else if(eda?.size)notes.push('EDA data over 8 MiB omitted');
  const source=/^HDR\s+([^\r\n]{1,120})/m.exec(data)?.[1]||'';
  const units=unitsOf(data)||step.units||(/^(Altium Designer|Cadence Allegro|Allegro)/i.test(source)?'INCH':null);
  const symbols=new Map();
  let bytes=0,symbolPoints=0;
  for(const [name,file] of step.customs){
   if((bytes+=file.size)>2*MiB||symbols.size>=256)break;
   try{
    const model=build(await file.read(),name,{role:'symbol',units});
    if((symbolPoints+=model.vertices)>100000)break;
    if(!model.warnings.length&&model.primitives.length===1&&model.primitives[0].type==='polygon'&&model.primitives[0].polarity==='dark')symbols.set(name,model.primitives[0]);
   }catch{/* Unsupported symbol references are reported by their layer. */}
  }
  const copper=step.sources.filter(e=>['signal','mixed','power_ground'].includes(e.odb.role));
  for(const [i,entry] of copper.entries()){
   const name=entry.path.split('/').pop();
   const inner=/^(?:in(?:ner)?|mid-layer_?)(\d+)/.exec(name);
   entry.odb.side=inner?'Inner copper '+Number(inner[1]):
    /(?:^|_)(?:bot(?:tom)?|b\.cu)/.test(name)?'Bottom copper':
    /(?:^|_)(?:top|f\.cu)/.test(name)?'Top copper':
    i===0?'Top copper':i===copper.length-1?'Bottom copper':'Inner copper '+i;
  }
  for(const entry of step.sources)Object.assign(entry.odb,{units,symbols});
  return {source,units,data};
 }
 function build(text,path,{role,units:fallback,symbols:customs,side}){
  check(text.length<=8*MiB,'ODB++ layer too large.');
  const units=unitsOf(text)||fallback;
  check(units,'ODB++ feature units missing or unsupported.');
  const scale=units==='MM'?1:25.4,primitives=[],symbols=new Map(),warnings=[];
  const warn=s=>{if(!warnings.includes(s)&&warnings.length<50)warnings.push(s);};
  const number=x=>{const n=Number(x)*scale;check(Number.isFinite(n)&&Math.abs(n)<=100000,'Invalid ODB++ coordinate.');return n;};
  const point=(a,i)=>({x:number(a[i]),y:-number(a[i+1])});
  let surface=null,contour=null,count=0,vertices=0,feature=-1;
  function emit(p,pol,id){
   check(primitives.length<100000&&['P','N'].includes(pol),'Invalid polarity or too many features.');
   vertices+=p.contours?p.contours.reduce((sum,row)=>sum+row.length,0):p.points?.length||1;
   check(vertices<=500000,'Too many ODB++ points.');
   const drill=role==='drill'&&p.type!=='polygon'&&pol==='P';
   if(role==='drill'&&!drill)warn('Non-round drill operations omitted from tool counts.');
   primitives.push({...p,guide:p.guide||p.width===0&&!p.fill,feature,kind:drill?'drill':'odb',reference:id==null?'':(drill?'T':'D')+id,
    polarity:pol==='N'?'clear':'dark',uuid:path+':'+primitives.length});
  }
  function curve(start,end,center,dir){
   const angle=p=>Math.atan2(p.y-center.y,p.x-center.x);
   const r=Math.hypot(start.x-center.x,start.y-center.y);
   check(r>0&&Math.abs(r-Math.hypot(end.x-center.x,end.y-center.y))<0.05&&['Y','N'].includes(dir),'Invalid ODB++ arc.');
   const a=angle(start),sign=dir==='Y'?1:-1,tau=2*Math.PI;
   const sweep=sign*(((angle(end)-a)*sign+tau)%tau||tau);
   return {r,at:t=>({x:center.x+r*Math.cos(a+t*sweep),y:center.y+r*Math.sin(a+t*sweep)}),sweep};
  }
  for(const line of text.split(/\r?\n/)){
   check(++count<250000&&line.length<65536,'ODB++ feature limits exceeded.');
   const body=line.split(';',1)[0].trim();
   if(!body||/^(?:[#@&]|UNITS=|U |F |ID=)/.test(body))continue;
   const a=body.split(/\s+/),op=a[0];
   if(['S','A','L','P','T','B'].includes(op))feature++;
   if(op.startsWith('$')){
    const m=/^(r|s|rect|oval|donut_r)([\d.]+)(?:x([\d.]+))?(?:xr([\d.]+))?$/i.exec(a[1]);
    if(!m){
     const custom=customs?.get(a[1]?.toLowerCase());
     if(custom)symbols.set(op.slice(1),{shape:'custom',custom});
     continue;
    }
    const dim=x=>number(x)/1000,w=dim(m[2]),h=dim(m[3]||m[2]),shape=m[1].toLowerCase();
    const radius=shape==='oval'?Math.min(w,h)/2:dim(m[4]||0);
    if(!w&&!h&&(shape==='r'||shape==='s')){symbols.set(op.slice(1),{shape:'r',w,h});continue;}
    check(w>0&&h>0&&radius>=0&&radius<=Math.min(w,h)/2&&symbols.size<4096,'Invalid ODB++ symbol.');
    symbols.set(op.slice(1),{shape,w,h,radius});
   }else if(op==='S'){
    check(!surface,'Nested ODB++ surface.');
    surface={pol:a[1],contours:[]};
   }else if(op==='OB'){
    check(surface&&!contour,'Unexpected contour.');
    contour=[point(a,1)];
   }else if(op==='OS'||op==='OC'){
    check(contour,'Missing contour start.');
    const end=point(a,1);
    if(op==='OC'){
     const c=curve(contour.at(-1),end,point(a,3),a[5]);
     const steps=Math.ceil(Math.abs(c.sweep)*12);
     for(let i=1;i<steps;i++)contour.push(c.at(i/steps));
     vertices+=steps;
    }
    check(++vertices<=500000,'Too many contour points.');
    contour.push(end);
   }else if(op==='OE'){
    check(contour?.length>=3,'Invalid contour.');
    surface.contours.push(contour);contour=null;
   }else if(op==='SE'){
    check(surface?.contours.length&&!contour,'Incomplete surface.');
    if(role==='profile'){
     for(const points of surface.contours)emit({type:'line',points:[...points,points[0]],width:0.08,guide:true},surface.pol);
    }else emit({type:'polygon',points:surface.contours[0],contours:surface.contours,fill:true,width:0},surface.pol);
    surface=null;
   }else if(['L','P','A'].includes(op)){
    const i=op==='P'?3:op==='L'?5:7,id=a[i],pol=a[i+1],s=symbols.get(id);
    if(!s||s.shape==='donut_r'&&s.w<=s.h||op!=='P'&&s.shape!=='r'){warn('Unsupported symbol or stroke omitted.');continue;}
    const start=point(a,1),{w,h,radius,shape}=s;
    if(w===0&&op==='P')continue; // zero-area flash
    if(op==='L')emit({type:'line',points:[start,point(a,3)],width:w},pol,id);
    else if(op==='A'){
     const end=point(a,3),center=point(a,5),c=curve(start,end,center,a[10]);
     if(start.x===end.x&&start.y===end.y)emit({type:'circle',...center,r:c.r,width:w,routeCircle:true},pol,id);
     else emit({type:'arc',start,mid:c.at(0.5),end,width:w},pol,id);
    }else if(shape==='r')emit({type:'circle',...start,r:w/2,width:0,fill:true},pol,id);
    else if(shape==='donut_r'&&w>h)emit({type:'circle',...start,r:(w+h)/4,width:(w-h)/2},pol,id);
    else{
     const orient=Number(a[6]);
     check(Number.isInteger(orient)&&orient>=0&&orient<=9,'Invalid pad orientation.');
     const theta=(orient>=8?Number(a[7]):orient%4*90)*Math.PI/180;
     check(Number.isFinite(theta),'Invalid pad angle.');
     if(shape==='custom'){
      const contours=s.custom.contours||[s.custom.points];
      const mirror=orient>=4&&orient!==8?-1:1;
      const total=contours.reduce((n,c)=>n+c.length,0);
      check(vertices+total<=500000,'Custom symbol point limit exceeded.');
      const mapped=contours.map(c=>c.map(({x,y})=>({
       x:start.x+mirror*x*Math.cos(theta)-y*Math.sin(theta),
       y:start.y+mirror*x*Math.sin(theta)+y*Math.cos(theta)
      })));
      vertices+=total-mapped[0].length;
      emit({type:'polygon',points:mapped[0],contours:mapped,fill:true,width:0},pol,id);
      continue;
     }
     const points=[],steps=radius?6:0;
     for(let j=0;j<4;j++)for(let k=0;k<=steps;k++){
      const ang=(j+k/(steps||1))*Math.PI/2;
      const x=(j===0||j===3?1:-1)*(w/2-radius)+radius*Math.cos(ang);
      const y=(j<2?1:-1)*(h/2-radius)+radius*Math.sin(ang);
      points.push({x:start.x+x*Math.cos(theta)-y*Math.sin(theta),y:start.y+x*Math.sin(theta)+y*Math.cos(theta)});
     }
     emit({type:'polygon',points,fill:true,width:0},pol,id);
    }
   }else warn('Unsupported ODB++ records omitted.');
  }
  check(!surface&&!contour,'Incomplete ODB++ geometry.');
  return {kind:'odb',vertices,format:'odb++',path,primitives,warnings,units:'mm',readOnly:true,odbRole:role,odbSide:side};
 }
 // Keep one local outline per package. Never infer a body from a pad or pin box.
 function outlines(data,units){
  const result=[],pins=[],scale=units==='INCH'?25.4:1;
  let active=false,vertices=0;
  for(const line of data.split(/\r?\n/)){
   if(line.startsWith('PKG ')){
    check(result.length<60000,'Package limit exceeded.');
    result.push(null);pins.push([]);active=true;continue;
   }
   if(line.startsWith('PIN ')&&pins.length){
    const fields=line.trim().split(/\s+/),row=pins[pins.length-1];
    if(row.length<32)row.push({x:+fields[3]*scale,y:-fields[4]*scale});
   }
   if(!active)continue;
   const [op,...values]=line.split(';',1)[0].trim().split(/\s+/);
   const [x,y,w,h]=values.map(v=>Number(v)*scale);
   const slot=result.length-1;
   if(op==='PIN'||op==='OC'||op==='CE'||op==='OE'){
    if(op==='OC'||result[slot]?.length<3)result[slot]=null;
    active=false;continue;
   }
   if(!['RC','CR','OB','OS'].includes(op))continue;
   if(!Number.isFinite(x+y)||Math.max(Math.abs(x),Math.abs(y))>1000){result[slot]=null;active=false;continue;}
   if(op==='RC'&&w>0&&h>0&&w<=1000&&h<=1000){
    result[slot]=[{x,y:-y},{x:x+w,y:-y},{x:x+w,y:-y-h},{x,y:-y-h}];active=false;vertices+=4;
   }else if(op==='CR'&&w>0&&w<=500){
    result[slot]=Array.from({length:20},(_,i)=>({x:x+w*Math.cos(i*Math.PI/10),y:-y+w*Math.sin(i*Math.PI/10)}));active=false;vertices+=20;
   }else if(op==='OB'){result[slot]=[{x,y:-y}];vertices++;}
   else if(op==='OS'&&result[slot]){
    if(result[slot].length>=128){result[slot]=null;active=false;}
    else{result[slot].push({x,y:-y});vertices++;}
   }
   if(vertices>100000)break;
  }
  return {result,pins};
 }
 // Bottom-side conventions differ across exporters. Resolve the local transform
 // against absolute TOP pin coordinates, leaving the reported CMP angle intact.
 function registerBody(part,pins){
  if(!part.body||!pins?.length)return;
  const r=part.rotation,m=part.mirror;
  const candidates=[[r,m],[180-r,-m],[-r,-m],[r+180,-m]];
  const samples=part.pins.filter(p=>pins[p.index]);
  if(!samples.length)return;
  for(const [angle,mirror] of candidates){
   const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
   if(samples.every(p=>{
    const {x,y}=pins[p.index];
    return Math.hypot(part.x+x*c-y*mirror*s-p.x,part.y+x*s+y*mirror*c-p.y)<=.005;
   })){
    part.bodyRotation=angle;part.mirror=mirror;return;
   }
  }
  delete part.body;
 }
 async function inspectStep(step,meta,layers){
  const components=[],nets=[],links=new Map(),issues=[];
  let order=[],net=null,count=0,conflicts=0;
  for(const line of meta.data.split(/\r?\n/)){
   if(line.startsWith('PKG '))break;
   if(line.startsWith('LYR '))order=line.trim().toLowerCase().split(/\s+/).slice(1);
   if(line.startsWith('NET ')){
    check(nets.length<60000,'Net limit exceeded.');
    const name=line.slice(4).split(';',1)[0].trim().slice(0,240);
    net=name&&name!=='$NONE$'?{name,pins:[],features:0}:null;
    nets.push(net);
   }else if(net&&line.startsWith('FID ')){
    const [,kind,layer,id]=line.trim().split(/\s+/);
    if(!order[layer]||!/^\d+$/.test(id)||!['C','H','L'].includes(kind))continue;
    if(++count>300000)throw Error('Too many ODB++ net links.');
    if(!links.has(order[layer]))links.set(order[layer],new Map());
    const ids=links.get(order[layer]),prior=ids.get(+id);
    // Some exporters repeat the same feature ID under different named nets.
    // Keep the geometry visible but never resolve conflicts by file order.
    if(prior===undefined)ids.set(+id,net);
    else if(prior&&prior!==net){ids.set(+id,null);conflicts++;}
   }
  }
  for(const l of layers){
   const ids=links.get(l.path.split('/').pop());
   if(!ids)continue;
   for(const p of l.model.primitives){
    const n=ids.get(p.feature);
    if(n){p.netName=n.name;n.features++;}
   }
  }
  if(conflicts)step.notes.push(conflicts+' conflicting feature links excluded from net highlighting');
  const packages=meta.units?outlines(meta.data,meta.units):{result:[],pins:[]};
  let pinCount=0,bytes=0;
  for(const {side,file} of step.placements){
   if((bytes+=file.size)>8*MiB){step.notes.push('Large placement records omitted');break;}
   const text=await file.read(),unit=unitsOf(text)||meta.units;
   if(!unit){step.notes.push('Missing placement units');continue;}
   const scale=unit==='INCH'?25.4:1;
   const attr=/^@(\d+)\s+\.comp_height\s*$/im.exec(text)?.[1];
   let part=null;
   for(const line of text.split(/\r?\n/)){
    if(!/^(CMP|TOP)\s/.test(line))continue;
    const a=line.split(';',1)[0].trim().split(/\s+/);
    const x=Number(a[2])*scale,y=-Number(a[3])*scale;
    if(a[0]==='CMP')part=null;
    if(!Number.isFinite(x+y)||Math.max(Math.abs(x),Math.abs(y))>100000)continue;
    if(a[0]==='CMP'&&a[6]&&Number.isFinite(+a[4])){
     check(components.length<20000,'Too many ODB++ placements.');
     part={ref:a[6].slice(0,128),side,x,y,rotation:+a[4],part:a.slice(7).join(' ').slice(0,128),pins:[]};
     part.mirror=a[5]==='M'?-1:1;
     const outline=packages.result[a[1]];
     if(attr&&outline?.length>=3){
      const field=line.split(';')[1]?.split(',').find(v=>v.trim().startsWith(attr+'='));
      const height=Number(field?.split('=')[1])*scale;
      if(height>0&&height<=500)part.body={outline,height,packageIndex:a[1]};
     }
     components.push(part);
    }else if(part&&a[0]==='TOP'){
     check(++pinCount<=150000,'Too many ODB++ pins.');
     const n=nets[a[6]],pin={x,y,index:+a[1],ref:part.ref,id:a[8]||a[1],net:n?.name};
     part.pins.push(pin);if(n)n.pins.push(pin);
    }
   }
  }
  // Screening prompts, never tolerance or polarity checks.
  const byRef=new Map(),byPoint=new Map();
  for(const part of components){
   if(part.body)registerBody(part,packages.pins[part.body.packageIndex]);
   if(byRef.has(part.ref))issues.push({label:'Repeated reference '+part.ref,...part});
   byRef.set(part.ref,true);
   const key=[part.side,part.x,part.y].join('/');
   if(byPoint.has(key))issues.push({label:'Shared origin '+part.ref+' / '+byPoint.get(key),...part});
   byPoint.set(key,part.ref);
  }
  return {components,nets:nets.filter(Boolean),source:meta.source,issues,pinCount};
 }
 const api={header,inspectStep,archivePath,archive,jobs,prepare,build,textOf};
 root.KiCadODB=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
