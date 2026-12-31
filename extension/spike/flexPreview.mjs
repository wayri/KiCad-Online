import {constrainBends} from './flexFinish.mjs';
import {midRadius,arcLength,availableSpan,maxInnerRadius,bendPlan,bendRenderer,bendTransform} from './bendSurface.mjs';
import {screenBend,sampleBend,stiffenerRegions} from './flexMaterials.mjs';
// User.1 has no native bend semantics. Only accept straight board-level
// strokes spanning a single unambiguous chord of the exterior outline.
const eps=1e-6;
const dot=(p,n)=>p[0]*n[0]+p[1]*n[1];
const side=(l,p)=>dot(p,l.n)-l.offset;
export function bendLines(ast,outline,world=p=>p){
  const lines=[];
  let budget=4000000;
  for(const row of ast){
    if(!Array.isArray(row)||row[0]!=='gr_line')continue;
    const field=key=>row.find(x=>Array.isArray(x)&&x[0]===key);
    const layer=field('layer')?.[1];
    if((layer?.quoted??layer)!=='User.1')continue;
    const a=field('start'),b=field('end');
    if(!a||!b||![a[1],a[2],b[1],b[2]].every(x=>x!==''&&Number.isFinite(+x)))continue;
    const p=world([+a[1],+a[2]]),q=world([+b[1],+b[2]]);
    const len=Math.hypot(q[0]-p[0],q[1]-p[1]);
    if(len<eps)continue;
    const d=[(q[0]-p[0])/len,(q[1]-p[1])/len],n=[-d[1],d[0]];
    const line={n,d,offset:dot(p,n),angle:0};
    if((budget-=outline.length)<0||lines.length>=128)break;
    const hits=[];
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<outline.length;i++){
      const u=outline[i],v=outline[(i+1)%outline.length];
      const x=side(line,u),y=side(line,v);
      lo=Math.min(lo,x);hi=Math.max(hi,x);
      if(Math.abs(x)<eps)hits.push(dot(u,d)-dot(p,d));
      else if(x*y<0&&Math.abs(y)>=eps)hits.push(dot(u,d)+(dot(v,d)-dot(u,d))*x/(x-y)-dot(p,d));
    }
    if(lo>=-eps||hi<=eps)continue;
    const ts=hits.sort((x,y)=>x-y).filter((x,i,h)=>!i||x-h[i-1]>eps);
    if(ts.length!==2||ts[0]<-.05||ts[1]>len+.05)continue;
    const [start,end]=ts.map(t=>[p[0]+d[0]*t,p[1]+d[1]*t]);
    if(lines.some(l=>Math.abs(side(l,start))<eps&&Math.abs(side(l,end))<eps))continue;
    lines.push({...line,start,end,mid:start.map((x,i)=>(x+end[i])/2)});
  }
  return lines;
}

export function mountFlex(T,{ast,outline,world,half,host,toolbar,invalidate,enter,context}){
  const lines=bendLines(ast,outline,world);
  if(!lines.length)return null;
  constrainBends(lines,context.flexRegions||[]);
  let enabled=false,selected=null,dragging=false,plan=[];
  const surface=bendRenderer(T,context.parts);
  const minRadius=0.01;
  for(const line of lines){
    line.halfThickness=half;
    line.radius=Math.max(minRadius,Math.min(5,Math.floor((availableSpan(line,outline,lines)/Math.PI-half)*100)/100));
  }
  const make=(parent,tag,cls,text='')=>{
    const el=document.createElement(tag);el.className=cls;el.textContent=text;
    if(tag==='button')el.type='button';
    parent.append(el);return el;
  };
  const toggle=make(toolbar,'button','flex-toggle','Flex');
  toggle.title='Bend along User.1. Draw two parallel User.2 lines across Edge.Cuts to mark each amber flex region.';
  toggle.setAttribute('aria-pressed','false');
  const layer=make(host,'div','fold-layer');layer.hidden=true;
  const style=make(layer,'style','');
  style.textContent=`
    .fold-layer{position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden}
    .fold-layer [hidden]{display:none}
    .fold-guide{position:absolute;transform-origin:left center;pointer-events:auto;height:22px;min-height:0;border:none;padding:0;background:transparent;cursor:pointer}
    .fold-guide:before{content:'';display:block;border-top:2px dashed var(--accent);filter:drop-shadow(0 1px 2px #000)}
    .fold-guide[aria-pressed=true]:before{border-color:#ffb84f}
    .fold-tools,.fold-card{position:absolute;display:flex;align-items:center;gap:6px;border:1px solid var(--border);border-radius:9px;background:var(--menu);padding:5px;box-shadow:0 3px 12px #0003;pointer-events:auto;font:12px system-ui}
    .fold-tools{bottom:10px;left:10px;padding-left:10px}
    .fold-card{flex-direction:column;min-width:74px}
    .fold-card input{width:150px;margin:0;cursor:pointer;touch-action:none}
    .fold-card input[type=number]{width:62px;height:22px;background:var(--button);color:var(--ink);border:1px solid var(--border);border-radius:4px;cursor:text}
    .fold-card.vertical input[type=range]{writing-mode:vertical-lr;direction:rtl;width:26px;height:136px}
    .fold-card output{font-variant-numeric:tabular-nums;font-weight:600}
  `;
  const guides=lines.map((l,i)=>{
    const btn=make(layer,'button','fold-guide');
    btn.setAttribute('aria-label','Bend '+(i+1));
    btn.onpointerenter=()=>{if(!dragging)select(l);};
    btn.onclick=()=>select(l);btn.onfocus=()=>select(l);
    return btn;
  });
  const tools=make(layer,'div','fold-tools','User.1 · Bend preview');
  const reset=make(tools,'button','','Flatten');
  const done=make(tools,'button','','Exit');
  const card=make(layer,'div','fold-card');card.hidden=true;
  const label=make(card,'output','');
  const slider=make(card,'input','');
  slider.type='range';slider.min='-180';slider.max='180';slider.step='1';
  slider.onpointerdown=e=>{dragging=true;e.currentTarget.setPointerCapture(e.pointerId);};
  slider.onlostpointercapture=()=>{dragging=false;report();invalidate();};
  const zero=make(card,'button','','Zero');
  const regions=stiffenerRegions(ast,world);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  layer.prepend(svg);
  const outlines=regions.map(()=>{
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('stroke','var(--accent)');path.setAttribute('fill','none');
    path.setAttribute('stroke-dasharray','3 3');svg.append(path);return path;
  });
  const row=make(card,'label','','Inner R ');
  row.title='Virtual cylinder radius. Smaller gives a tighter bend, larger gives a wider arc.';
  const readout=make(row,'input','');
  readout.type='number';readout.step='0.01';readout.min=String(minRadius);
  readout.setAttribute('aria-label','Inner cylinder radius (mm)');row.append(' mm');
  const radius=make(card,'input','radius');
  radius.type='range';radius.min=String(minRadius);radius.step='0.01';
  radius.setAttribute('aria-label','Inner cylinder radius in millimetres');
  radius.onpointerdown=slider.onpointerdown;radius.onlostpointercapture=slider.onlostpointercapture;
  const warning=make(card,'small','');
  warning.setAttribute('role','status');card.append(zero);
  style.textContent+='.fold-card.vertical input.radius[type=range]{writing-mode:horizontal-tb;direction:ltr;width:114px;height:20px}.fold-card small{max-width:125px;color:var(--muted)}.fold-card small:empty{display:none}';
  const check=make(tools,'button','','Bend check');
  const analysis=make(layer,'div','fold-analysis');analysis.hidden=true;
  style.textContent+=`
    .fold-tools{max-width:calc(100% - 34px);flex-wrap:wrap}
    .fold-analysis{pointer-events:auto;position:absolute;left:10px;bottom:60px;max-height:calc(100% - 98px);width:min(275px,calc(100% - 50px));overflow:auto;background:var(--menu);border:1px solid var(--border);padding:12px;border-radius:10px;box-shadow:0 4px 18px #0004;font:12px/1.5 system-ui}
    .fold-analysis label,.fold-row{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:4px 0}
    .fold-analysis input[type=number]{background:var(--button);border:1px solid var(--border);color:var(--ink);border-radius:4px;width:74px;padding:4px}
    .fold-analysis summary{cursor:pointer;color:var(--accent)}
    .fold-analysis details{color:var(--muted);font-size:11px}
    .fold-analysis progress{width:82px;accent-color:var(--accent)}
    .fold-flag{border-left:2px solid #de964a;padding-left:7px;margin:6px 0}
  `;
  const option=(text,on)=>{
    const label=make(analysis,'label','',text),input=make(label,'input','');
    input.type='checkbox';input.checked=on;input.onchange=invalidate;return input;
  };
  const plates=option('Stiffeners · '+regions.length,true);plates.disabled=!regions.length;
  const input=(text,value)=>{
    const label=make(analysis,'label','',text),el=make(label,'input','');
    el.type='number';el.min='0.001';el.step='any';el.value=value;el.oninput=report;return el;
  };

  const limit=input('Cu strain limit (%)','');limit.placeholder='Optional';
  const out=make(analysis,'div','');
  const more=make(analysis,'details','');
  make(more,'summary','','Model and inputs');
  const modulus=input('Film modulus (GPa)','2.76');
  more.append(modulus.parentNode);
  const cu=input('Copper modulus (GPa)','117');
  more.append(cu.parentNode);
  make(more,'p','','Elastic estimate using the board stack as a uniform film with copper inlays. Samples 65 sections across the developed bend or a 2 mm inspection band when flat. Strain assumes constant curvature. Pad shapes approximated. Unfilled zones, artwork, cutouts, adhesive layers, stiffener stiffness and local stack transitions excluded. Inner R is the cylinder radius. The mid-plane radius adds half the board thickness. The maximum inner radius fits the free strip at this angle. Its strain check samples the entire free strip, conservatively including any rounding margin. The minimum uses the current band. Recheck after changing radius. No fatigue, yield or clearance qualification.');
  make(more,'p','','Two parallel User.2 lines across the outline mark the flex limits. Draw a parallel User.1 bend between them. User.2 rectangles and polygons mark stiffeners. Keep plates, pads and vias outside bend zones.');
  const cache=new Map();
  function report(){
    if(analysis.hidden||!selected)return;
    const width=arcLength(selected)||2;
    if(cache.get(selected)?.width!==width){
      if(cache.size>=8)cache.delete(cache.keys().next().value);
      cache.set(selected,{...cache.get(selected),width,...sampleBend(selected,width,{...context,world,regions})});
    }
    const {layers,span,stiff,vias,pads}=cache.get(selected);
    const r=midRadius(selected);
    const result=screenBend(layers,2*half,r,span,modulus.valueAsNumber*1000,cu.valueAsNumber*1000);
    out.replaceChildren();
    const metric=(name,value)=>{
      const row=make(out,'div','fold-row',name);make(row,'strong','',value);return row;
    };
    const warn=text=>make(out,'div','fold-flag',text);
    metric('Bend '+(lines.indexOf(selected)+1)+' · '+selected.angle+'°',layers.length+' Cu layers');
    const space=availableSpan(selected,outline,lines);
    const maxR=maxInnerRadius(space,selected.angle,half);
    metric('Max inner R by span',maxR!==null?maxR.toFixed(2)+' mm':selected.angle?'No fit':'Set angle');
    const stack=context.board.stackup||[];
    const assumed=!stack.length||layers.some(l=>!stack.some(s=>s.name===l.name&&s.thickness>0))||
      context.plan.warnings.some(w=>/depths|thickness/.test(w));
    if(assumed)warn('Stack depths unavailable · stiffness and strain withheld');
    else metric('Stack thickness',(2*half).toFixed(3)+' mm');
    if(stiff)warn('Stiffener in bend band');
    if(vias||pads)warn(vias+' vias · '+pads+' pads near hinge');
    const stats=context.zones.stats();
    if(stats.unfilled||stats.invalid||stats.omitted)warn('Zone fill data incomplete');
    if(maxR!==null&&!assumed){
      // Reuse the full strip across radius edits. Coverage outside the
      // current arc can change the neutral axis at the widest fold.
      const entry=cache.get(selected);
      if(entry.freeWidth!==space){
        entry.free=space===width?{layers,span,stiff,vias,pads}:sampleBend(selected,space,{...context,world,regions});
        entry.freeWidth=space;
      }
      const band=entry.free;
      const wide=screenBend(band.layers,2*half,maxR+half,band.span,modulus.valueAsNumber*1000,cu.valueAsNumber*1000);
      if(band.stiff&&!stiff)warn('Stiffener at maximum radius');
      if((band.vias||band.pads)&&!(vias||pads))warn('Pads or vias at maximum radius');
      if(wide?.peak){
        metric('Cu strain at max R',wide.strain.toPrecision(3)+'%');
        if(limit.valueAsNumber>0){
          if(wide.strain>limit.valueAsNumber)warn('Max radius exceeds Cu strain limit');
          else if(!band.stiff&&!band.vias&&!band.pads&&!stats.unfilled&&!stats.invalid&&!stats.omitted)
            metric('Max R within Cu limit',maxR.toFixed(2)+' mm');
        }
      }else warn('Cu check unavailable at maximum radius');
    }
    if(result&&!assumed){
      const arc=arcLength(selected);
      metric('Arc length',arc.toFixed(2)+' mm');
      metric('Effective EI',result.EI.toPrecision(4)+' N·mm²');
      metric('Rigidity / width',(result.min.toPrecision(3))+' – '+result.max.toPrecision(3)+' N·mm');
      metric('Arc compliance',arc?(arc/result.EI).toPrecision(3)+' rad/(N·mm)':'Flat');
      if(result.peak){
        metric('Peak Cu strain at R',result.strain.toPrecision(3)+'%');
        const allowable=limit.valueAsNumber;
        if(allowable>0){
          metric('Min inner R at limit',(Math.ceil(Math.max(0,100*result.peak/allowable-half)*100)/100).toFixed(2)+' mm');
          if(result.strain>allowable)warn('Above entered strain limit');
          else metric('Strain check','Within entered limit');
        }
      }else warn('No copper sampled');
    }else if(!assumed)warn('Check stack depths, positive moduli and bend radius.');
    make(out,'small','','Local copper coverage · '+width.toFixed(2)+' mm band');
    for(const l of layers){
      const fraction=l.fill.reduce((a,b)=>a+b,0)/l.fill.length;
      const row=metric(l.name+' · '+(1000*l.thickness).toFixed(0)+' µm',(100*fraction).toFixed(1)+'%');
      const bar=document.createElement('progress');bar.value=fraction;row.insertBefore(bar,row.lastChild);
    }
  }
  tools.append(done);
  check.onclick=()=>{
    analysis.hidden=!analysis.hidden;
    check.setAttribute('aria-pressed',String(!analysis.hidden));
    if(!selected)select(lines[0]);else report();invalidate();
  };
  function select(l){
    selected=l;card.hidden=false;
    if(!dragging)report();
    const index=lines.indexOf(l)+1;
    const space=availableSpan(l,outline,lines);
    slider.disabled=(!l.angle&&plan.length>=8)||space<(minRadius+half)*Math.PI/180;
    label.textContent='Bend '+index+' · '+l.angle+'°';
    radius.max=String(Math.max(minRadius,maxInnerRadius(space,l.angle||45,half)??0,l.radius));
    radius.value=String(l.radius);radius.disabled=slider.disabled;
    readout.value=l.radius.toFixed(2);readout.max=radius.max;readout.disabled=radius.disabled;
    warning.textContent=slider.disabled?(plan.length>=8?'8 bends active':l.flexSpan===0?'Place User.1 between parallel User.2 lines':'No free bend span'):'';
    slider.setAttribute('aria-label','Bend '+index+' angle in degrees');
    slider.value=String(l.angle);
    guides.forEach((b,i)=>b.setAttribute('aria-pressed',String(lines[i]===l)));
    invalidate();
  }
  function update(){
    plan=bendPlan(lines);
    if(selected)select(selected);
    invalidate();
  }
  slider.oninput=()=>{
    const request=Number(slider.value);
    const max=Math.floor(availableSpan(selected,outline,lines)*180/(Math.PI*midRadius(selected))+eps);
    selected.angle=Math.sign(request)*Math.min(max,Math.abs(request));update();
    if(selected.angle!==request)warning.textContent='Space limit · reduce radius';
  };
  radius.oninput=()=>{selected.radius=radius.valueAsNumber;update();};
  readout.onchange=()=>{
    const value=readout.valueAsNumber;
    if(!Number.isFinite(value)){select(selected);return;}
    if(!selected.angle&&value>Number(radius.max))radius.max=String(value);
    radius.value=String(value);radius.oninput();
    if(Math.abs(selected.radius-value)>.005)warning.textContent='Radius limited by minimum or free span';
  };
  slider.onchange=radius.onchange=()=>report();
  zero.onclick=()=>{selected.angle=0;update();};
  reset.onclick=()=>{lines.forEach(l=>l.angle=0);update();};
  function show(value){
    enabled=value;layer.hidden=!enabled;
    toggle.setAttribute('aria-pressed',String(enabled));
    if(enabled)enter();else surface.clear();
    invalidate();
  }
  toggle.onclick=()=>show(!enabled);done.onclick=()=>show(false);
  function project(camera){
    const w=host.clientWidth,h=host.clientHeight;
    svg.style.display=plates.checked?'':'none';
    if(plates.checked)regions.forEach(({pts},i)=>{
      outlines[i].setAttribute('d',pts.map((p,j)=>{
        const v=new T.Vector3(...p,0);
        v.applyMatrix4(bendTransform(T,plan,v)).project(camera);
        return (j?'L':'M')+((1+v.x)*w/2)+' '+((1-v.y)*h/2);
      }).join(' ')+'Z');
    });
    // Prefer free space immediately beyond the projected panel edge.
    let edge=0;
    if(selected&&!dragging){
      const v=new T.Vector3();
      for(let j=0;j<outline.length;j+=Math.ceil(outline.length/128)){
        v.set(...outline[j],0);
        v.applyMatrix4(bendTransform(T,plan,v)).project(camera);
        if(Math.abs(v.z)<=1)edge=Math.max(edge,(1+v.x)*w/2);
      }
    }
    for(const [i,l] of lines.entries()){
      const points=[l.start,l.end].map(pt=>{
        const v=new T.Vector3(...pt,0);
        v.applyMatrix4(bendTransform(T,plan,v)).project(camera);
        return [(1+v.x)*w/2,(1-v.y)*h/2,v.z];
      });
      const [[x,y],[u,v]]=points,dx=u-x,dy=v-y;
      const btn=guides[i];btn.hidden=points.every(p=>p[2]>1||p[2]<-1);
      Object.assign(btn.style,{left:x+'px',top:y-11+'px',width:Math.max(16,Math.hypot(dx,dy))+'px',transform:'rotate('+Math.atan2(dy,dx)+'rad)'});
      if(l!==selected||dragging)continue;
      const vertical=Math.abs(dx)>=Math.abs(dy);
      card.classList.toggle('vertical',vertical);
      slider.setAttribute('aria-orientation',vertical?'vertical':'horizontal');
      const cw=card.offsetWidth,ch=card.offsetHeight,my=(y+v)/2;
      const right=Math.max(x,u)+18;
      const outside=Math.max(edge+12,right);
      const left=outside+cw<w&&outside-right<220?outside:right+cw<w?right:Math.min(x,u)-cw-18;
      const top=my-ch/2;
      card.style.left=Math.max(4,Math.min(w-cw-4,left))+'px';
      card.style.top=Math.max(4,Math.min(h-ch-58,top))+'px';
    }
  }
  return {dispose(){surface.clear();cache.clear();},get enabled(){return enabled;},close:()=>show(false),render(renderer,scene,camera){
    surface.render(renderer,scene,camera,plan);
    project(camera);
  }};
}
