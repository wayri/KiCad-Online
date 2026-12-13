// Linear elastic screening on transverse sections of the selected bend.
// Dimensions mm, Young's moduli N/mm². Copper replaces an equal area of film.
export function screenBend(layers,t,radius,span,filmE=2760,cuE=117000){
  if(![t,radius,span,filmE,cuE].every(v=>Number.isFinite(v)&&v>0)||!layers.length)return null;
  let min=Infinity,max=0,peak=0,compliance=0;
  const count=layers[0].fill.length;
  let prev=t/2;
  for(const l of layers){
    if(!(l.thickness>0)||!Number.isFinite(l.z)||l.z+l.thickness/2>prev+1e-6||
       l.z-l.thickness/2< -t/2-1e-6||l.fill.length!==count)return null;
    prev=l.z-l.thickness/2;
  }
  for(let i=0;i<count;i++){
    let axial=filmE*t,moment=0,second=filmE*t**3/12;
    for(const l of layers){
      if(!(l.fill[i]>=0&&l.fill[i]<=1))return null;
      const k=(cuE-filmE)*l.thickness*l.fill[i];
      axial+=k;moment+=k*l.z;second+=k*(l.z*l.z+l.thickness**2/12);
    }
    const neutral=moment/axial,rigidity=second-moment*neutral;
    if(radius<=t/2+Math.abs(neutral))return null;
    for(const l of layers)if(l.fill[i]>0)peak=Math.max(peak,Math.abs(l.z-neutral)+l.thickness/2);
    min=Math.min(min,rigidity);max=Math.max(max,rigidity);compliance+=1/rigidity;
  }
  if(!count)return null;
  const D=count/compliance;
  return {D,min,max,EI:D*span,strain:100*peak/radius,peak};
}

export function stiffenerRegions(ast,world){
  const result=[];
  for(const row of ast){
    if(!Array.isArray(row)||!['gr_rect','gr_poly'].includes(row[0]))continue;
    const field=k=>row.find(v=>Array.isArray(v)&&v[0]===k);
    const layer=field('layer')?.[1],name=layer?.quoted??layer;
    if(name!=='User.2')continue;
    let pts=[];
    if(row[0]==='gr_rect'){
      const [,x,y]=field('start')||[],[,u,v]=field('end')||[];
      pts=[[x,y],[u,y],[u,v],[x,v]];
    }else for(const node of field('pts')||[]){
      if(node instanceof Float64Array)for(let i=0;i<node.length;i+=2)pts.push([node[i],node[i+1]]);
      else if(node?.[0]==='xy')pts.push([node[1],node[2]]);
    }
    if(pts.length>=3&&pts.length<=4096&&pts.every(p=>p.every(Number.isFinite)))
      result.push({pts:pts.map(world)});
    if(result.length>=128)break;
  }
  return result;
}

// Rasterize the union once per layer in bend-local coordinates. Each row
// measures copper width along the hinge, preserving necks and gaps.
export function sampleBend(line,width,ctx){
  const {world,tracks,zones,board,padOnCopper,plan,regions}=ctx;
  const span=Math.hypot(line.end[0]-line.start[0],line.end[1]-line.start[1]);
  const canvas=document.createElement('canvas'),w=canvas.width=2048,h=canvas.height=65;
  const g=canvas.getContext('2d',{willReadFrequently:true});
  const [dx,dy]=line.d,[nx,ny]=line.n,[x,y]=line.start;
  const local=p=>[dx*(p[0]-x)+dy*(p[1]-y),nx*(p[0]-x)+ny*(p[1]-y)];
  const inBand=(p,r)=>p[0]>=-r&&p[0]<=span+r&&Math.abs(p[1])<=width/2+r;
  g.setTransform(dx*w/span,nx*h/width,dy*w/span,ny*h/width,-(dx*x+dy*y)*w/span,h/2-(nx*x+ny*y)*h/width);
  g.lineCap='round';
  const reset=()=>{g.save();g.resetTransform();g.clearRect(0,0,w,h);g.restore();};
  const polygon=points=>{g.beginPath();for(const p of points)g.lineTo(...p);g.closePath();g.fill('evenodd');};
  const rows=()=>{
    const pixels=g.getImageData(0,0,w,h).data,fill=new Float64Array(h);
    for(let i=0;i<h;i++)for(let j=0;j<w;j++)fill[i]+=pixels[(i*w+j)*4+3]/(255*w);
    return fill;
  };
  for(const r of regions)polygon(r.pts);
  const stiff=rows().some(v=>v>0);
  const pads=board.pads.filter(p=>p.at&&inBand(local(world(p.at)),Math.hypot(p.width,p.height)/2));
  const vias=board.vias.filter(v=>inBand(local(world(v.at)),v.size/2));
  const layers=plan.layers.map(layer=>{
    reset();
    for(const track of tracks){
      if(track.layer!==layer.name)continue;
      const a=world(track.start),b=world(track.end);
      g.beginPath();g.moveTo(...a);g.lineTo(...b);g.lineWidth=track.width;g.stroke();
    }
    for(const zone of zones.forLayer(layer.name)){
      if(!zone.filled)continue;
      g.beginPath();
      for(const p of zone.sourcePoints){
        if(p instanceof Float64Array)for(let i=0;i<p.length;i+=2)g.lineTo(...world([p[i],p[i+1]]));
        else if(p?.[0]==='xy')g.lineTo(...world([p[1],p[2]]));
      }
      g.closePath();g.fill('evenodd');
    }
    for(const p of pads)if(p.nativeType!=='np_thru_hole'&&padOnCopper(p,layer.name)){
      g.save();g.translate(...world(p.at));g.rotate((p.rotation||0)*Math.PI/180);
      if(p.shape==='circle'){g.beginPath();g.arc(0,0,p.width/2,0,2*Math.PI);g.fill();}
      else g.fillRect(-p.width/2,-p.height/2,p.width,p.height);
      g.restore();
    }
    const onLayer=vias.filter(v=>plan.viaSpans.get(v.id)?.annulusLayers?.includes(layer.name));
    for(const v of onLayer){g.beginPath();g.arc(...world(v.at),v.size/2,0,2*Math.PI);g.fill();}
    g.globalCompositeOperation='destination-out';
    for(const p of [...pads,...onLayer])if(p.drill>0){g.beginPath();g.arc(...world(p.at),p.drill/2,0,2*Math.PI);g.fill();}
    g.globalCompositeOperation='source-over';
    return {...layer,fill:rows()};
  });
  canvas.width=0;
  return {layers,span,stiff,vias:vias.length,pads:pads.length};
}
