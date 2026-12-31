/* Orthographic preview of independent ODB++ films. Z is illustrative only. */
((root)=>{
 'use strict';
 const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
 const radians=n=>n*Math.PI/180;
 const make=(tag,text,css)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(css)node.style.cssText=css;
  return node;
 };
 let active=null;
 function open({layers,components=[]}){
  const films=layers.filter(l=>l.visible!==false&&!l.blocked&&l.model.kind==='odb');
  const report=root.KiCadGerberAnalysis.analyze(films);
  if(!report.bounds)throw Error('Show an ODB++ layer with geometry to inspect the stack.');
  const parts=components.filter(c=>Number.isFinite(c.x)&&Number.isFinite(c.y)&&['top','bottom'].includes(c.side));
  const sides=['top','bottom'].filter(side=>parts.some(p=>p.side===side));
  const planes=films.length+sides.length,first=Number(sides.includes('top'));
  const dialog=make('dialog',undefined,'width:min(1120px,96vw);height:92dvh;max-width:96vw;max-height:94dvh;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--text)');
  dialog.setAttribute('aria-label','ODB++ exploded view');
  dialog.className='odb-stack';
  const content=make('div'),header=make('div'),canvas=make('canvas');
  header.className='stack-bar';
  const title=make('strong','ODB++ · 3D');
  const count=parts.filter(p=>p.body).length;
  const hint='Drag to orbit · Right-drag or Shift-drag to pan · Scroll to zoom';
  canvas.tabIndex=0;canvas.setAttribute('aria-label',hint+'. Arrow keys rotate, Shift + arrows pan, + and − zoom, F fits.');
  let frame=0,drag=null,closed=false,orbit=-28,tilt=60,zoom=1,panX=0,panY=0;
  const retained=[],markers=[];
  function draw(){if(!closed&&!frame)frame=requestAnimationFrame(paint);}
  function action(label,icon,run){
   const b=make('button');b.title=label;b.setAttribute('aria-label',label);b.onclick=run;
   const svg=root.KiCadUIIcons?.icon(icon);
   if(svg)b.append(svg);
   if(!svg||label==='Fit')b.append(make('span',label));
   return b;
  }
  function select(label,choices){
   const el=make('select');el.setAttribute('aria-label',label);el.title=label;
   for(const name of choices){const opt=make('option',name);opt.value=name;el.append(opt);}
   el.value=choices[0];return el;
  }
  function fit(){panX=panY=0;zoom=1;draw();}
  const presets={Isometric:[-28,60],Top:[0,0],Front:[0,85],Right:[-90,85]};
  const view=select('View',[...Object.keys(presets),'Free orbit']);
  view.onchange=()=>{if(presets[view.value]){[orbit,tilt]=presets[view.value];fit();}};
  const style=select('Display style',count?['Shaded','Outline','Markers','Films only']:['Markers','Films only']);
  style.onchange=draw;
  const expand=make('label'),gap=make('input'),amount=make('output');
  gap.type='range';gap.min=0;gap.max=160;gap.value=80;gap.setAttribute('aria-label','Expand');
  gap.oninput=()=>{amount.textContent=gap.value+'%';gap.setAttribute('aria-valuetext',amount.textContent);draw();};
  amount.textContent='80%';expand.append(make('span','Expand'),gap,amount);
  const legend=make('div');legend.className='stack-legend';legend.hidden=true;
  function key(name,color){
   const item=make('span',name);item.style.borderLeft='8px solid '+color;legend.append(item);
  }
  if(first)key('Top placements','#ffd17a');
  for(const film of films)key(film.path,film.color);
  if(sides.includes('bottom'))key('Bottom placements','#88e4ff');
  const note=make('div',hint+'. Film spacing is illustrative. '+(parts.length?count+' of '+parts.length+' placements have exported outlines and heights. Dots mark other origins. ':'')+'Verify physical layer order in the source job.');
  note.className='stack-help';note.hidden=true;
  function disclosure(label,icon,panel){
   const b=action(label,icon,()=>{
    panel.hidden=!panel.hidden;b.setAttribute('aria-expanded',String(!panel.hidden));
   });
   b.setAttribute('aria-expanded','false');return b;
  }
  const reset=action('Reset view','refresh',()=>{view.value='Isometric';gap.value=80;gap.oninput();view.onchange();});
  const close=action('Close','close',()=>dialog.close());
  header.append(title,action('Fit','fit',fit),view);
  if(parts.length)header.append(style);
  header.append(expand,disclosure('Layer colours','layers',legend),reset,disclosure('View controls and limitations','info',note),close);
  if(report.coverage==='partial')title.textContent+=' · Partial';
  content.append(header,legend,note,canvas);dialog.append(content);
  // Shared projection and pixel budget keep the films registered even for long, narrow boards.
  const edge=Math.min(1536,Math.floor(Math.sqrt(8000000/films.length)));
  const camera=root.KiCadGerberCamera.fit(report.bounds,{width:edge,height:edge});
  const size={width:Math.max(1,Math.min(edge,Math.ceil(report.bounds.width*camera.scale+8))),height:Math.max(1,Math.min(edge,Math.ceil(report.bounds.height*camera.scale+8)))};
  const screen=p=>root.KiCadGerberCamera.screen(camera,p,size);
  function paint(){
   frame=0;
   const width=canvas.clientWidth,height=canvas.clientHeight;
   if(!width||!height)return;
   const ratio=Math.min(root.devicePixelRatio||1,2,Math.sqrt(4000000/(width*height)));
   const w=Math.floor(width*ratio),h=Math.floor(height*ratio);
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
   const ctx=canvas.getContext('2d');
   ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
   const angle=radians(orbit),s=Math.sin(angle),c=Math.cos(angle);
   const pitch=radians(tilt),squash=Math.cos(pitch);
   const spread=planes>1?edge*(+gap.value/100)*Math.sin(pitch):0;
   const showBodies=style.value==='Shaded'||style.value==='Outline';
   const extra={top:0,bottom:0};
   if(showBodies)for(const p of parts)if(p.body)extra[p.side]=Math.max(extra[p.side],p.body.height*camera.scale*Math.sin(pitch));
   const scale=.9*zoom*Math.min(width/(size.width*Math.abs(c)+size.height*Math.abs(s)),height/((size.width*Math.abs(s)+size.height*Math.abs(c))*squash+spread+extra.top+extra.bottom));
   const offset=i=>panY+height/2+(extra.top-extra.bottom)*scale/2+(i/Math.max(1,planes-1)-.5)*spread*scale;
   markers.length=0;
   function placements(side,index){
    if(style.value==="Films only")return;
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.globalAlpha=1;
    const top=side==='top',colour=top?'#ffd17a':'#88e4ff';
    const items=[];
    for(const part of parts)if(part.side===side){
     const point=screen(part),dx=point.x-size.width/2,dy=point.y-size.height/2;
     const x=panX+width/2+(dx*c-dy*s)*scale,y=offset(index)+(dx*s+dy*c)*scale*squash;
     markers.push({x,y,part});
     if(showBodies&&part.body)items.push({part,x,y});
     else{
      ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x,y,parts.length>1000?1.2:3,0,2*Math.PI);ctx.fill();
     }
    }
    const k=scale*camera.scale;
    function face(points,fill){
     ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);
     for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
     ctx.closePath();if(style.value==='Shaded'){ctx.fillStyle=fill;ctx.fill();}
     ctx.stroke();
    }
    ctx.lineWidth=style.value==='Outline'?1:.55;ctx.strokeStyle=style.value==='Outline'?colour:'#121e2a';
    for(const {part,x,y} of items.sort((a,b)=>a.y-b.y)){
     const {outline,height}=part.body;
     const a=angle+radians(part.bodyRotation??part.rotation),u=Math.cos(a)*k,v=Math.sin(a)*k;
     const dz=(top?-1:1)*height*k*Math.sin(pitch);
     const base=outline.map(p=>({x:x+p.x*u-p.y*v*part.mirror,y:y+(p.x*v+p.y*u*part.mirror)*squash}));
     const lid=base.map(p=>({x:p.x,y:p.y+dz}));
     const near=top?lid:base,far=top?base:lid;
     for(let i=0;i<base.length;i++){
      const j=(i+1)%base.length;
      face([far[i],far[j],near[j],near[i]],top?'#876333':'#2b687b');
     }
     face(near,colour);
     markers.push({x,y:y+dz,part});
    }
   }
   if(sides.includes('bottom'))placements('bottom',planes-1);
   for(let i=films.length-1;i>=0;i--){
    const k=ratio*scale;
    ctx.setTransform(c*k,s*squash*k,-s*k,c*squash*k,w/2+panX*ratio,offset(i+first)*ratio);
    ctx.globalAlpha=films[i].opacity??1;
    ctx.drawImage(retained[i],-size.width/2,-size.height/2);
   }
   if(first)placements('top',0);
  }
  function rotate(angle,pitch){
   orbit=((angle+180)%360+360)%360-180;tilt=clamp(pitch,0,85);view.value='Free orbit';draw();
  }
  function magnify(factor,x=canvas.clientWidth/2,y=canvas.clientHeight/2){
   const next=clamp(zoom*factor,.25,8),ratio=next/zoom;
   panX=panX*ratio+(x-canvas.clientWidth/2)*(1-ratio);
   panY=panY*ratio+(y-canvas.clientHeight/2)*(1-ratio);
   zoom=next;draw();
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
   if(drag||![0,1,2].includes(e.button))return;
   canvas.setPointerCapture(e.pointerId);canvas.style.cursor='grabbing';
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey,panX,panY,orbit,tilt};
  };
  canvas.onlostpointercapture=()=>{drag=null;canvas.style.cursor='grab';};
  canvas.onpointermove=e=>{
   if(!drag){
    const hit=markers.find(m=>(m.x-e.offsetX)**2+(m.y-e.offsetY)**2<49);
    canvas.title=hit?hit.part.ref+' · '+hit.part.side+(hit.part.body?' / '+Number(hit.part.body.height.toFixed(3))+' mm':'')+(Number.isFinite(hit.part.rotation)?' · '+hit.part.rotation+'°':''):hint;
    return;
   }
   if(e.pointerId!==drag.id)return;
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
   if(drag.pan){panX=drag.panX+dx;panY=drag.panY+dy;draw();}
   else rotate(drag.orbit+dx*.55,drag.tilt+dy*.4);
  };
  canvas.addEventListener('wheel',e=>{
   e.preventDefault();
   magnify(Math.exp(clamp(-e.deltaY*(e.deltaMode?16:1)*.002,-.3,.3)),e.offsetX,e.offsetY);
  },{passive:false});
  canvas.ondblclick=fit;
  canvas.onkeydown=e=>{
   const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
   const dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
   if(dx||dy){
    if(e.shiftKey){panX+=dx*24;panY+=dy*24;draw();}
    else rotate(orbit+dx*5,tilt+dy*5);
   }else if(e.key==='+'||e.key==='=')magnify(1.2);
   else if(e.key==='-')magnify(1/1.2);
   else if(e.key.toLowerCase()==='f')fit();
   else return;
   e.preventDefault();
  };
  const observer=new ResizeObserver(draw);
  function dispose(){
   if(closed)return;
   closed=true;cancelAnimationFrame(frame);observer.disconnect();
   for(const film of retained)film.width=film.height=0;
   canvas.width=canvas.height=0;dialog.remove();if(active===dispose)active=null;
  }
  dialog.onclose=dispose;
  active?.();
  try{
   for(const layer of films){
    const surface=make('canvas');retained.push(surface);
    surface.width=size.width;surface.height=size.height;
    const context=surface.getContext('2d');
    if(!context)throw Error('Unable to allocate ODB++ layer preview.');
    root.KiCadGerberRenderer.paint(context,{world_to_screen:screen,zoom:camera.scale,flipped:false},layer.model.primitives,layer.color);
   }
   document.body.append(dialog);dialog.showModal();active=dispose;
   observer.observe(canvas);draw();return dialog;
  }catch(error){dispose();throw error;}
 }
 root.KiCadODBStack={open};
})(globalThis);
