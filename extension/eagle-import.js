/* A bounded, read-only EAGLE XML board preview. Source files are never rewritten. */
((root)=>{
'use strict';
const LAYERS=new Map([[1,'F.Cu'],[16,'B.Cu'],[20,'Edge.Cuts'],[21,'F.SilkS'],[22,'B.SilkS'],[51,'F.Fab'],[52,'B.Fab']]);
const COPPER=new Set(['F.Cu','B.Cu']);
const BACK=new Map([['F.Cu','B.Cu'],['B.Cu','F.Cu'],['F.SilkS','B.SilkS'],['B.SilkS','F.SilkS'],['F.Fab','B.Fab'],['B.Fab','F.Fab']]);
const MAX_BYTES=16*1024*1024, MAX_ITEMS=100000, MAX_OUTPUT=32*1024*1024;
const isXmlDrawing=text=>/^\s*(?:<\?xml\b[^?]*\?>\s*)?(?:<!--(?:(?!-->)[\s\S])*-->\s*)*(?:<!DOCTYPE\s+eagle\b|<eagle(?:\s|>))/i.test(String(text).slice(0,4096));
const attr=(node,key)=>node?.getAttribute(key);
const children=node=>Array.from(node?.children||[]);
const each=(node,tag)=>children(node).filter(item=>item.localName===tag);
const child=(node,tag)=>each(node,tag)[0];
const quote=value=>JSON.stringify(String(value??'').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,256));
const key=(a,b)=>JSON.stringify([a,b]);
const fmt=value=>String(Number(value.toFixed(8)));
const xy=(x,y)=>fmt(x)+' '+fmt(-y);
function number(node,key){
 const value=attr(node,key),n=Number(value);
 return value!==null&&value!==undefined&&value.trim()&&Number.isFinite(n)&&Math.abs(n)<=100000?n:null;
}
function rotation(node){
 const value=attr(node,'rot')||'R0',match=/^(S?)(M?)R(-?\d+(?:\.\d+)?)$/.exec(value);
 if(!match||!Number.isFinite(Number(match[3])))return null;
 return {mirror:!!match[2],angle:Number(match[3])%360};
}
function arcMid(x1,y1,x2,y2,curve){
 const factor=Math.tan(curve*Math.PI/720)/2;
 return [(x1+x2)/2+(y2-y1)*factor,(y1+y2)/2-(x2-x1)*factor];
}
function convertBoard(text,path,parse=source=>new root.DOMParser().parseFromString(source,'application/xml')){
 if(typeof text!=='string'||text.length>MAX_BYTES||!isXmlDrawing(text)||!/\.brd$/i.test(path))throw Error('Choose an EAGLE 6 or later XML board (.brd).');
 const xml=text.replace(/<!DOCTYPE\s+eagle\s+SYSTEM\s+(?:"eagle\.dtd"|'eagle\.dtd')\s*>/i,'');
 if(/<!\s*(?:DOCTYPE|ENTITY)/i.test(xml))throw Error('Unsupported document or entity declaration in EAGLE XML.');
 const doc=parse(xml),eagle=doc?.documentElement,drawing=child(eagle,'drawing'),board=child(drawing,'board');
 if(doc?.getElementsByTagName?.('parsererror')?.length||eagle?.localName!=='eagle'||!board||!(Number.parseInt(attr(eagle,'version'),10)>=6))throw Error('Invalid EAGLE XML board. Export the saved board as XML from EAGLE 6 or later.');
 const omitted=new Set(), nets=new Map(), contacts=new Map(), packages=new Map(), namesForNet=[''], output=[];
 let count=0, length=0;
 function add(value){
  if(++count>MAX_ITEMS||(length+=value.length)>MAX_OUTPUT)throw Error('EAGLE board exceeds the preview geometry limit.');
  output.push(value);
 }
 function skip(name){omitted.add(name);}
 function wire(node,net){
  const [x1,y1,x2,y2,width]=['x1','y1','x2','y2','width'].map(name=>number(node,name));
  const layer=LAYERS.get(number(node,'layer')),curve=number(node,'curve')??0;
  if(!layer||net&&!COPPER.has(layer)||[x1,y1,x2,y2,width].includes(null)||width<0||net&&width===0||Math.abs(curve)>=360){
   skip(net?'unsupported routed copper':'unsupported board graphics');return;
  }
  if(x1===x2&&y1===y2)return;
  const start='(start '+xy(x1,y1)+')',end='(end '+xy(x2,y2)+')';
  const mid=curve?'(mid '+xy(...arcMid(x1,y1,x2,y2,curve))+')':'';
  const layerField='(layer '+quote(layer)+')';
  if(net)add('('+(curve?'arc':'segment')+' '+start+mid+end+'(width '+fmt(width)+')'+layerField+'(net '+net+'))');
  else add('('+(curve?'gr_arc':'gr_line')+' '+start+mid+end+'(stroke (width '+fmt(width)+') (type default))'+layerField+')');
 }
 for(const library of each(child(board,'libraries'),'library')){
  for(const pkg of each(child(library,'packages'),'package')){
   const id=key(attr(library,'urn')||attr(library,'name'),attr(pkg,'name'));
   if(packages.has(id))throw Error('Ambiguous EAGLE library package.');
   packages.set(id,pkg);
  }
 }
 for(const signal of each(child(board,'signals'),'signal')){
  const name=attr(signal,'name');
  if(!name||nets.has(name))throw Error('Invalid or duplicate EAGLE signal name.');
  const net=nets.size+1;nets.set(name,net);namesForNet.push(name);add('(net '+net+' '+quote(name)+')');
  for(const ref of each(signal,'contactref')){
   const id=key(attr(ref,'element'),attr(ref,'pad'));
   if(contacts.has(id)&&contacts.get(id)!==net)throw Error('An EAGLE pad is assigned to multiple signals.');
   contacts.set(id,net);
  }
  for(const node of each(signal,'wire'))wire(node,net);
  for(const node of each(signal,'via')){
   const [x,y,drill,size]=['x','y','drill','diameter'].map(name=>number(node,name));
   if(attr(node,'extent')!=='1-16'||(attr(node,'shape')||'round')!=='round'||x===null||y===null||!(drill>0&&size>drill)){skip('vias without explicit through-hole geometry');continue;}
   add('(via (at '+xy(x,y)+')(size '+fmt(size)+')(drill '+fmt(drill)+')(layers "F.Cu" "B.Cu")(net '+net+'))');
  }
  if(each(signal,'polygon').length)skip('copper pours');
 }
 for(const item of children(child(board,'plain'))){
  if(item.localName==='wire')wire(item,0);
  else skip('unsupported board graphics');
 }
 for(const element of each(child(board,'elements'),'element')){
  const ref=attr(element,'name'),value=attr(element,'value'),pkgName=attr(element,'package');
  const pkg=packages.get(key(attr(element,'library_urn')||attr(element,'library'),pkgName));
  const x=number(element,'x'),y=number(element,'y'),placed=rotation(element);
  if(!pkg||!ref||!placed||x===null||y===null){skip('unresolved footprints');continue;}
  const boardSide=placed.mirror?'B':'F', angle=placed.mirror?-placed.angle:placed.angle, pads=[];
  for(const pad of children(pkg)){
   if(pad.localName!=='smd'&&pad.localName!=='pad'){skip('package graphics and mechanical details');continue;}
   const name=attr(pad,'name'),padX=number(pad,'x'),padY=number(pad,'y'),rot=rotation(pad),surface=pad.localName==='smd';
   const drill=surface?0:number(pad,'drill'),w=number(pad,surface?'dx':'diameter'),h=surface?number(pad,'dy'):w;
   const type=attr(pad,'shape')||'round',roundness=number(pad,'roundness')??0;
   let layer=surface?LAYERS.get(number(pad,'layer')):null;
   if(layer&&placed.mirror)layer=BACK.get(layer);
   if(!name||padX===null||padY===null||!rot||rot.mirror||!(w>0&&h>0)||
      (surface?!COPPER.has(layer):!(drill>0&&w>drill&&['square','round'].includes(type)))){
    skip('pads without supported explicit geometry');continue;
   }
   const shape=surface?(roundness>0?'roundrect':'rect'):type==='round'?'circle':'rect';
   const net=contacts.get(key(ref,name));
   const netName=net?namesForNet[net]:null;
   const orientation=angle+(placed.mirror?-rot.angle:rot.angle);
   const at=xy(placed.mirror?-padX:padX,padY)+' '+fmt(orientation);
   const layers=surface?[layer]:['*.Cu'];
   if(++count>MAX_ITEMS||pads.length>=4096)throw Error('EAGLE board exceeds the pad preview limit.');
   pads.push('(pad '+quote(name)+' '+(surface?'smd':'thru_hole')+' '+shape+' (at '+at+')(size '+fmt(w)+' '+fmt(h)+')'+
     (drill?'(drill '+fmt(drill)+')':'')+'(layers '+layers.map(quote).join(' ')+')'+
     (shape==='roundrect'?'(roundrect_rratio '+fmt(Math.min(50,roundness/2)/100)+')':'')+
     (net?'(net '+net+' '+quote(netName)+')':'')+')');
  }
  if(!pads.length){skip('footprints without renderable pads');continue;}
  const layer=quote(boardSide+'.Cu');
  add('(footprint '+quote('EAGLE:'+pkgName)+'(layer '+layer+')(at '+xy(x,y)+' '+fmt(angle)+')'+
    (attr(element,'populate')==='no'?'(attr dnp)':'')+
    '(fp_text reference '+quote(ref)+' (at 0 0)(layer '+quote(boardSide+'.Fab')+')(effects (font (size 1 1)(thickness 0.15))))'+
    '(fp_text value '+quote(value)+' (at 0 0)(layer '+quote(boardSide+'.Fab')+') hide (effects (font (size 1 1)(thickness 0.15))))'+pads.join('')+')');
 }
 if(!output.some(value=>!value.startsWith('(net ')))throw Error('This EAGLE board has no geometry supported by the preview.');
 const layers='(layers (0 "F.Cu" signal)(31 "B.Cu" signal)(36 "B.SilkS" user)(37 "F.SilkS" user)(44 "Edge.Cuts" user)(46 "B.Fab" user)(47 "F.Fab" user))';
 const warning='Experimental EAGLE board preview. Stackup, design rules, solder mask, paste, and 3D models are unavailable.'+
  (omitted.size?' Omitted '+[...omitted].join(', ')+'.':'');
 return {path:path.replace(/\.brd$/i,'.eagle.kicad_pcb'),content:'(kicad_pcb (version 20240108) (generator "kicad-online-eagle-experimental")'+
  '(title_block (comment 1 '+quote(warning)+'))'+layers+output.join('\n')+')'};
}
const api={isXmlDrawing,convertBoard};root.KiCadEagleImport=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
