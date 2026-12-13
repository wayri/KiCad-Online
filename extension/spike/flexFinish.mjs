// The flat position travels through triangle subdivision along with the
// normals and UVs, so the finish cannot slide over the surface while bending.
export function saveFlatInstances(T,mesh){
  // Some pad batches share their extrusion with other mounting types.
  const geometry=mesh.geometry.attributes.flatX?mesh.geometry.clone():mesh.geometry;
  geometry.setAttribute('flexXY',new T.BufferAttribute(new Float32Array(geometry.attributes.position.count*2),2));
  ['flatX','flatY'].forEach((key,k)=>{
    const attr=new T.InstancedBufferAttribute(new Float32Array(mesh.count*4),4);
    const e=mesh.instanceMatrix.array;
    for(let i=0;i<mesh.count;i++){
      const j=16*i+k;
      attr.setXYZW(i,e[j],e[j+4],e[j+8],e[j+12]);
    }
    geometry.setAttribute(key,attr);
  });
  mesh.geometry=geometry;
}

export function applyFlexFinish(T,geometry,materials,regions,coating=null){
  if(!regions.length)return;
  if(geometry){
    const p=geometry.attributes.position;
    const xy=new Float32Array(2*p.count);
    for(let i=0;i<p.count;i++){xy[2*i]=p.getX(i);xy[2*i+1]=p.getY(i);}
    geometry.setAttribute('flexXY',new T.BufferAttribute(xy,2));
  }
  const axes=regions.map(r=>new T.Vector4(...r.center,...r.normal));
  const bounds=regions.map(r=>new T.Vector2(r.halfWidth,r.halfLength));
  for(const [index,material] of materials.entries()){
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>key+'|flex-film-'+regions.length+'-'+index+'-'+(coating??'base');
    material.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer);
      shader.uniforms.flexAxes={value:axes};
      shader.uniforms.flexBounds={value:bounds};
      shader.uniforms.flexAmber={value:new T.Color(coating!==null?0xb36616:index?0xa55012:0xe79a28)};
      if(coating!==null)shader.uniforms.flatCoating={value:new T.Color(coating)};
      shader.vertexShader=`varying vec2 sheetXY;
        #ifdef USE_INSTANCING
          attribute vec4 flatX,flatY;
        #endif
        attribute vec2 flexXY;
        `+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        #ifdef USE_INSTANCING
          sheetXY=flexXY+vec2(dot(flatX,vec4(position,1.)),dot(flatY,vec4(position,1.)));
        #else
          sheetXY=flexXY;
        #endif`);
      if(coating!==null)shader.fragmentShader='uniform vec3 flatCoating;\n'+shader.fragmentShader;
      shader.fragmentShader=`varying vec2 sheetXY;
        uniform vec4 flexAxes[${regions.length}];
        uniform vec2 flexBounds[${regions.length}];
        uniform vec3 flexAmber;
        `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        for(int i=0;i<${regions.length};i++){
          vec2 delta=sheetXY-flexAxes[i].xy, n=flexAxes[i].zw;
          vec2 local=abs(vec2(dot(delta,n),dot(delta,vec2(-n.y,n.x))));
          if(${coating!==null?'distance(diffuseColor.rgb,flatCoating)<0.001 && ':''}all(lessThanEqual(local,flexBounds[i])))diffuseColor.rgb=flexAmber;
        }`);
    };
  }
}

// Restrict a cylindrical bend to the material between the two transition lines.
export function constrainBends(lines,regions){
  if(!regions.length)return;
  for(const l of lines){
    l.flexSpan=0;
    for(const {normal:n,center,halfWidth,halfLength} of regions){
      if(Math.abs(n[0]*l.d[0]+n[1]*l.d[1])>1e-5)continue;
      const dx=l.mid[0]-center[0],dy=l.mid[1]-center[1];
      if(Math.abs(dx*n[1]-dy*n[0])>halfLength)continue;
      const space=halfWidth-Math.abs(dx*n[0]+dy*n[1]);
      l.flexSpan=Math.max(l.flexSpan,2*space);
    }
  }
}
