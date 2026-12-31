/** Reversible selection display. Geometry, visibility and source materials are retained. */
export function createSelectionAppearance(THREE, objects) {
  const saved=new Map(),sharedDim=new Map(),sharedGhost=new Map(),sharedPartContext=new Map(),sharedState={owned:[]};let displayMode='';
  function partAttenuation(){
    return displayMode==='footprint'
      ?'outgoingLight = mix(vec3(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))), outgoingLight, 0.8) * 0.48;'
      :'outgoingLight *= 0.68;';
  }
  const list=value=>Array.isArray(value)?value:[value];
  function restore(){for(const [object,state]of saved){object.material=state.material;if(object.isInstancedMesh){if(object.instanceColor!==state.instanceColor)object.dispose?.();object.instanceColor=state.instanceColor;}for(const material of state.owned)material.dispose();}for(const material of sharedState.owned)material.dispose();sharedState.owned.length=0;sharedDim.clear();sharedGhost.clear();sharedPartContext.clear();saved.clear();}
  function capture(object){
    if(saved.has(object))return saved.get(object);
    const state={material:object.material,instanceColor:object.instanceColor,owned:[]};saved.set(object,state);return state;
  }
  function cloneMaterial(source,state){
    const material=source.clone();
    // Material.clone does not copy shader customizations, including copper depth.
    material.onBeforeCompile=source.onBeforeCompile;
    material.customProgramCacheKey=()=>source.customProgramCacheKey();
    state.owned.push(material);return material;
  }
  function dimMaterial(source,state,shared=null,cap=.18){
    if(shared?.has(source))return shared.get(source);
    const material=cloneMaterial(source,shared?sharedState:state);material.transparent=true;
    material.userData.selectionOpacityCap=cap;
    material.opacity=Math.min(Number.isFinite(source.opacity)?source.opacity:1,cap);
    material.depthWrite=false;
    // Suppress glossy specular/clearcoat/metallic reflections in X-ray & dimmed context
    // so selected nets and Fast PI / Fast SI results stand out with crisp contrast.
    if('roughness' in material)material.roughness=Math.max(Number.isFinite(material.roughness)?material.roughness:0.5,0.94);
    if('metalness' in material)material.metalness=Math.min(Number.isFinite(material.metalness)?material.metalness:0,0.03);
    if('clearcoat' in material)material.clearcoat=0;
    if('envMapIntensity' in material)material.envMapIntensity=0.06;
    if('emissiveIntensity' in material)material.emissiveIntensity=0;
    const sourceCompile=source.onBeforeCompile;
    material.onBeforeCompile=function(shader,renderer){
      sourceCompile?.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
        'float ctxLuma = min(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)) * 0.36, 0.24);\noutgoingLight = vec3(ctxLuma);\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+'|kicad-matte-gray-context-v2';
    shared?.set(source,material);
    return material;
  }
  function ghostMaterials(state,share){
    if(!state.ghost)state.ghost=list(state.material).map(source=>dimMaterial(source,state,share?sharedGhost:null,.12));
    return Array.isArray(state.material)?state.ghost:state.ghost[0];
  }
  function partContextMaterial(source){
    if(sharedPartContext.has(source))return sharedPartContext.get(source);
    const material=cloneMaterial(source,sharedState);
    const context=partAttenuation(),mode=displayMode;
    material.onBeforeCompile=function(shader,renderer){
      source.onBeforeCompile?.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
        context+'\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+'|kicad-'+mode+'-context-v1';
    sharedPartContext.set(source,material);
    return material;
  }
  function contextInstanceMaterial(source,state,partFocus){
    const material=cloneMaterial(source,state);
    if(!partFocus){material.transparent=true;material.depthWrite=false;}
    const mode=displayMode,context=partFocus?partAttenuation():`float ctxLuma = min(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)) * 0.36, 0.24);
  outgoingLight = vec3(ctxLuma);
  diffuseColor.a *= 0.16;`;
    material.onBeforeCompile=function(shader,renderer){
      source.onBeforeCompile?.call(this,shader,renderer);
      // Use an owned instance-color buffer for the flag, leaving the shared
      // geometry and matrices intact for picking, expansion and probe views.
      const vertexColor=THREE.ShaderChunk.color_vertex.replace(/\binstanceColor\b/g,'selectionColor');
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying float vNetContext;')
        .replace('#include <color_vertex>',`vNetContext = 0.0;
#ifdef USE_INSTANCING_COLOR
  vNetContext = instanceColor.r < 0.0 ? 1.0 : 0.0;
  vec3 selectionColor = vec3(vNetContext > 0.5 ? -instanceColor.r - 1.0 : instanceColor.r, instanceColor.gb);
#endif
`+vertexColor);
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vNetContext;')
        .replace('#include <opaque_fragment>',`if (vNetContext > 0.5) {
  ${context}
}
#include <opaque_fragment>`);
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+'|kicad-'+(partFocus?mode:'net')+'-context-instances-v1';
    return material;
  }
  function update(matches,enabled,{translucent=false,netContext=false,partFocus=false,footprintFocus=false}={}){
    if(!enabled){restore();displayMode='';return;}
    const mode=translucent?'overlay':netContext?'net':partFocus?(footprintFocus?'footprint':'part'):'selection';
    partFocus=mode==='part'||mode==='footprint';
    if(displayMode!==mode){restore();displayMode=mode;}
    const displayMatches=record=>netContext
      ? Boolean(record?.net)&&record.type!=='Component'&&typeof record.library!=='string'&&matches(record)
      : matches(record);
    for(const object of objects()){
      if(!object.material)continue;
      const state=capture(object),records=object.userData.records;
      if(translucent){object.material=ghostMaterials(state,!object.isInstancedMesh);if(object.isInstancedMesh&&object.instanceColor!==state.instanceColor){object.dispose?.();object.instanceColor=state.instanceColor;}continue;}
      if(object.isInstancedMesh&&records){
        if(netContext||partFocus||object.userData.footprintStandIns){
          // The context flag keeps the original shading on selected instances.
          if(!state.instances){state.instances=list(state.material).map(source=>contextInstanceMaterial(source,state,partFocus));object.instanceColor=state.instanceColor?.clone()||null;}
          object.material=Array.isArray(state.material)?state.instances:state.instances[0];
          const color=new THREE.Color();
          for(let index=0;index<object.count;index++){
            if(state.instanceColor)color.fromArray(state.instanceColor.array,index*3);else color.setRGB(1,1,1);
            if(!displayMatches(records[index]))color.r=-color.r-1;
            object.setColorAt(index,color);
          }
          if(object.instanceColor)object.instanceColor.needsUpdate=true;
          continue;
        }
        if(!state.white){state.white=list(state.material).map(source=>{const material=cloneMaterial(source,state);material.color?.setHex(0xffffff);return material;});object.instanceColor=state.instanceColor?.clone()||null;}
        object.material=Array.isArray(state.material)?state.white:state.white[0];
        const base=list(state.material)[0].color||new THREE.Color(0xffffff),color=new THREE.Color();
        for(let index=0;index<records.length;index++){
          if(state.instanceColor)color.fromArray(state.instanceColor.array,index*3).multiply(base);else color.copy(base);
          // Three.js has one opacity per instanced mesh; attenuate only the
          // unselected instance colors so selected instances stay fully vivid.
          if(!matches(records[index])){const grey=(color.r*.2126+color.g*.7152+color.b*.0722)*.24;color.setRGB(grey,grey,grey);}
          object.setColorAt(index,color);
        }
        if(object.instanceColor)object.instanceColor.needsUpdate=true;
      }else if(displayMatches(object.userData.record))object.material=state.material;
      else if(partFocus){if(!state.part)state.part=list(state.material).map(partContextMaterial);object.material=Array.isArray(state.material)?state.part:state.part[0];}
      else {if(!state.dim)state.dim=list(state.material).map(source=>dimMaterial(source,state,object.isInstancedMesh?null:sharedDim));object.material=Array.isArray(state.material)?state.dim:state.dim[0];}
    }
  }
  return {update,restore,dispose:restore,stats:()=>({capturedObjects:saved.size,sharedDimMaterials:sharedDim.size})};
}
