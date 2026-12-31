// Cylindrical bends in flat material coordinates. The mid-plane is the
// inextensible reference surface. All distances, including radius, are mm.
// The inner face touches the virtual cylinder for either sign of turn.
export const midRadius=l=>l.radius+(l.halfThickness??0);
export const arcLength=l=>midRadius(l)*Math.abs(l.angle)*Math.PI/180;
const dot=(p,n)=>p[0]*n[0]+p[1]*n[1];
const dist=(l,p)=>dot(p,l.n)-l.offset;
const eps=1e-7;

// Bound the bend by the outline along its centre normal and by the nearest
// other active strip. Never enlarge the PCB to accommodate a requested arc.
export function availableSpan(line,outline,lines){
  let space=(line.flexSpan??Infinity)/2;
  for(let i=0;i<outline.length;i++){
    const a=outline[i],b=outline[(i+1)%outline.length];
    const x=dot(a,line.d)-dot(line.mid,line.d),y=dot(b,line.d)-dot(line.mid,line.d);
    if(Math.abs(x)<eps)space=Math.min(space,Math.abs(dist(line,a)));
    if(x*y<0)space=Math.min(space,Math.abs((x*dist(line,b)-y*dist(line,a))/(x-y)));
  }
  for(const other of lines){
    if(other===line||!other.angle)continue;
    const a=dist(line,other.start),b=dist(line,other.end);
    if(a*b<=0)return 0;
    space=Math.min(space,Math.min(Math.abs(a),Math.abs(b))-arcLength(other)/2);
  }
  return Number.isFinite(space)?Math.max(0,2*space):0;
}

// Round down to the same 0.01 mm steps as the cylinder control.
export function maxInnerRadius(space,angle,half){
  if(![space,angle,half].every(Number.isFinite)||space<=0||half<0||!angle||Math.abs(angle)>180)return null;
  const steps=Math.floor((space/(Math.abs(angle)*Math.PI/180)-half)*100+eps);
  return steps>=1?steps/100:null;
}

export function bendPlan(lines){
  const first=lines[0],origin=first.mid.map((x,i)=>x-eps*first.n[i]);
  return lines.filter(l=>l.angle).map(l=>{
    const orientation=dist(l,origin)>0?-1:1;
    const span=arcLength(l),steps=Math.ceil(Math.abs(l.angle)/4);
    const start=l.offset*orientation-span/2;
    return {nx:l.n[0]*orientation,ny:l.n[1]*orientation,start,span,
      radius:midRadius(l)*Math.sign(l.angle),order:Math.abs(dist(l,origin)),
      cuts:Array.from({length:steps+1},(_,i)=>start+span*i/steps)};
  }).sort((a,b)=>b.order-a.order);
}

// A moving panel follows its end tangent. Evaluate every station against
// the original point so parent bends also carry the downstream bends.
export function bendTransform(T,plan,point,matrix=new T.Matrix4(),rotation=new T.Matrix4()){
  matrix.identity();
  for(const b of plan){
    const {nx,ny,start,span,radius:r}=b;
    const u=point.x*nx+point.y*ny-start;
    if(u<=0)continue;
    const s=Math.min(span,u),angle=s/r,c=Math.cos(angle),sn=Math.sin(angle);
    const delta=r*sn-c*(start+s)+start;
    const dz=r*(1-c)-sn*(start+s);
    matrix.premultiply(rotation.set(
      1+(c-1)*nx*nx,(c-1)*nx*ny,-sn*nx,nx*delta,
      (c-1)*nx*ny,1+(c-1)*ny*ny,-sn*ny,ny*delta,
      sn*nx,sn*ny,c,dz,0,0,0,1));
  }
  return matrix;
}

// Split existing triangles/lines at bend stations, interpolating the saved
// texture coordinates and normals. This only retessellates the source surface.
function slices(polygon,b,linear){
  const at=v=>v[0]*b.nx+v[1]*b.ny;
  let lo=Infinity,hi=-Infinity;
  for(const p of polygon){const u=at(p);lo=Math.min(lo,u);hi=Math.max(hi,u);}
  if(hi<=b.start||lo>=b.start+b.span)return [polygon];
  const pieces=[];
  let rest=polygon;
  for(const cut of b.cuts){
    if(cut<=lo+eps)continue;
    if(cut>=hi-eps)break;
    const left=[],right=[];
    for(let i=0;i<rest.length;i++){
      const p=rest[i],q=rest[(i+1)%rest.length],a=at(p)-cut,bv=at(q)-cut;
      if(a<=eps)left.push(p);
      if(a>=-eps)right.push(p);
      if(linear&&i===1)break;
      if((a< -eps&&bv>eps)||(a>eps&&bv< -eps)){
        const mid=p.map((x,j)=>x+(q[j]-x)*a/(a-bv));
        left.push(mid);right.push(mid);
      }
    }
    pieces.push(left);rest=right;
  }
  pieces.push(rest);
  return pieces;
}

export function curvedGeometry(T,geo,world,plan,linear=false){
  const result=new T.BufferGeometry(),step=linear?2:3;
  const attrs=['position','normal','uv','color','uv1','flexXY'].filter(k=>geo.attributes[k]);
  const data=attrs.map(()=>[]),v=new T.Vector3(),normalMatrix=new T.Matrix3().getNormalMatrix(world);
  const vertex=index=>{
    const id=geo.index?geo.index.getX(index):index;
    const row=[];
    for(const key of attrs){
      const attr=geo.attributes[key];
      if(key==='position')row.push(...v.fromBufferAttribute(attr,id).applyMatrix4(world).toArray());
      else if(key==='normal')row.push(...v.fromBufferAttribute(attr,id).applyNormalMatrix(normalMatrix).toArray());
      else for(let j=0;j<attr.itemSize;j++)row.push(attr.getComponent(id,j));
    }
    return row;
  };
  const transform=new T.Matrix4(),rotation=new T.Matrix4();
  const flat=geo.attributes.flatX?[]:null;
  function emit(row){
    flat?.push(row[0],row[1]);
    bendTransform(T,plan,v.fromArray(row),transform,rotation);
    let offset=0;
    for(let i=0;i<attrs.length;i++){
      const k=attrs[i],n=geo.attributes[k].itemSize;
      if(k==='position')data[i].push(...v.fromArray(row).applyMatrix4(transform).toArray());
      else if(k==='normal')data[i].push(...v.fromArray(row,offset).transformDirection(transform).toArray());
      else for(let j=0;j<n;j++)data[i].push(row[offset+j]);
      offset+=n;
    }
  }
  const count=geo.index?.count??geo.attributes.position.count;
  for(const group of geo.groups.length?geo.groups:[{start:0,count}]){
    const start=data[0].length/3;
    const end=Math.min(count,group.start+group.count,geo.drawRange.start+geo.drawRange.count);
    for(let i=Math.max(group.start,geo.drawRange.start);i+step<=end;i+=step){
      let polys=[linear?[vertex(i),vertex(i+1)]:[vertex(i),vertex(i+1),vertex(i+2)]];
      for(const b of plan)polys=polys.flatMap(p=>slices(p,b,linear));
      for(const poly of polys){
        if(linear){emit(poly[0]);emit(poly[1]);}
        else for(let j=2;j<poly.length;j++){emit(poly[0]);emit(poly[j-1]);emit(poly[j]);}
      }
    }
    if(geo.groups.length)result.addGroup(start,data[0].length/3-start,group.materialIndex);
  }
  attrs.forEach((k,i)=>result.setAttribute(k,new T.Float32BufferAttribute(data[i],geo.attributes[k].itemSize)));
  if(flat){
    // Coordinates are baked for curved instances, including coloured pads.
    result.setAttribute('flexXY',new T.Float32BufferAttribute(flat,2));
    for(const key of ['flatX','flatY'])result.setAttribute(key,new T.InstancedBufferAttribute(new Float32Array(4),4));
  }
  return result;
}

// Cache only the preview, sharing the board's materials and rigid geometry.
// Camera motion never rebuilds the surface. Source instance buffers stay intact.
export function bendRenderer(T,parts){
  const cache=new Map(),box=new T.Box3(),center=new T.Vector3(),size=new T.Vector3();
  let current=null;
  function drop(entry){
    for(const obj of entry.objects){
      obj.removeFromParent();
      if(obj.geometry!==entry.geo)obj.geometry.dispose();
      if(obj.isInstancedMesh)obj.dispose();
    }
  }
  function clear(){for(const entry of cache.values())drop(entry);cache.clear();}
  function create(source,plan,anchor){
    const geo=source.geometry,objects=[],matrix=source.matrixWorld.clone();
    const entry={geo,matrix,objects,version:source.instanceMatrix?.version,color:source.instanceColor?.version,count:source.count};
    if(!geo.boundingBox)geo.computeBoundingBox();
    function place(obj,pose){
      obj.matrixAutoUpdate=false;obj.matrix.copy(pose);obj.matrixWorldNeedsUpdate=true;
      obj.renderOrder=source.renderOrder;obj.layers.mask=source.layers.mask;
      obj.castShadow=source.castShadow;obj.receiveShadow=source.receiveShadow;
      objects.push(obj);
    }
    const instances=source.isInstancedMesh;
    const batch=instances?new T.InstancedMesh(geo,source.material,source.count):null;
    const m=new T.Matrix4(),color=new T.Color();
    let used=0;
    for(let i=0;i<(instances?source.count:1);i++){
      if(instances){source.getMatrixAt(i,m);m.premultiply(matrix);}
      else m.copy(matrix);
      box.copy(geo.boundingBox).applyMatrix4(m).getCenter(center);box.getSize(size);
      const crosses=!anchor&&plan.some(b=>{
        const u=center.x*b.nx+center.y*b.ny-b.start;
        const extent=(size.x*Math.abs(b.nx)+size.y*Math.abs(b.ny))/2;
        return u+extent>0&&u-extent<b.span;
      });
      if(crosses){
        const curved=curvedGeometry(T,geo,m,plan,source.isLineSegments);
        let obj;
        if(instances&&source.instanceColor){
          obj=new T.InstancedMesh(curved,source.material,1);
          source.getColorAt(i,color);obj.setColorAt(0,color);
        }else obj=source.isLineSegments?new T.LineSegments(curved,source.material):new T.Mesh(curved,source.material);
        place(obj,new T.Matrix4());
      }else{
        // Models remain rigid about their footprint anchor.
        m.premultiply(bendTransform(T,plan,anchor===true?center:anchor||center));
        if(instances){
          if(used!==i&&geo.attributes.flatX){
            if(batch.geometry===geo)batch.geometry=geo.clone();
            for(const key of ['flatX','flatY'])batch.geometry.attributes[key].copyAt(used,geo.attributes[key],i);
          }
          batch.setMatrixAt(used,m);
          if(source.instanceColor){source.getColorAt(i,color);batch.setColorAt(used,color);}
          used++;
        }else place(source.isLineSegments?new T.LineSegments(geo,source.material):new T.Mesh(geo,source.material),m);
      }
    }
    if(batch&&used){batch.count=used;place(batch,new T.Matrix4());}
    return entry;
  }
  function render(renderer,scene,camera,plan){
    if(current!==plan){clear();current=plan;}
    if(!plan.length)return renderer.render(scene,camera);
    scene.updateMatrixWorld(true);
    const active=[],preview=new T.Group();
    scene.traverseVisible(obj=>{
      if((!obj.isMesh&&!obj.isLineSegments)||!obj.geometry?.attributes.position||obj.isSkinnedMesh)return;
      let anchor=null;
      for(let node=obj;node;node=node.parent){
        if(parts&&node.parent===parts){
          anchor=node===obj?true:new T.Vector3().setFromMatrixPosition((node.children[0]||node).matrixWorld);
          break;
        }
      }
      let entry=cache.get(obj);
      if(!entry||entry.geo!==obj.geometry||!entry.matrix.equals(obj.matrixWorld)||
        entry.version!==obj.instanceMatrix?.version||entry.color!==obj.instanceColor?.version||entry.count!==obj.count){
        if(entry)drop(entry);
        entry=create(obj,plan,anchor);cache.set(obj,entry);
      }
      active.push(obj);
      for(const item of entry.objects){item.material=obj.material;preview.add(item);}
    });
    for(const [obj,entry] of cache)if(!obj.parent){drop(entry);cache.delete(obj);}
    try{
      for(const obj of active)obj.visible=false;
      scene.add(preview);renderer.render(scene,camera);
    }finally{
      preview.removeFromParent();preview.clear();
      for(const obj of active)obj.visible=true;
    }
  }
  return {render,clear};
}
