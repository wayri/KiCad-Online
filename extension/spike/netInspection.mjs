/** Selected-net copper can reveal hidden layers within the footprint filter.
 * Context stays in its original scene; this owned overlay is rebuilt only when
 * the selected net set or footprint filter changes. Saved XY coordinates are never altered.
 */
import {selectionNetNames} from './selectionState.mjs';
import {smoothPadOutline as nativePadOutline,copperStrokeBatches,smoothDrillOutline,drillWallGeometry,outerCopperPlacement} from './copperGeometry.mjs';
import {configureCopperDepth,copperDepthPolicy} from './copperDepth.mjs';

const padOnCopper=(pad,layer)=>Array.isArray(pad?.layers)&&pad.layers.length
 ?(pad.layers.includes(layer)||pad.layers.includes('*.Cu')||(pad.layers.includes('F&B.Cu')&&['F.Cu','B.Cu'].includes(layer)))
 :pad?.layer===layer;

export function createNetInspection(THREE,{board,plan,zones,pads,world,colorForLayer,sourceLimited=false,logarithmicDepth=false,boardDepth=null}) {
 const group=new THREE.Group();group.name='Selected net — all copper layers';group.visible=false;
 const emptyState=()=>({active:false,nets:[],tracks:0,pads:0,vias:0,platedPads:0,fills:0,boundaries:0,omitted:0,sourceLimited:false,warnings:[]});let signature='',state=emptyState();
 const resources=new Set(),materials=new Map(),budget=200000;let colorMode='layer';
 const color=layer=>colorMode==='layer'?colorForLayer(layer):0xffe18b;
 const tagMaterial=(m,layer,role='copper')=>{m.userData.netLayer=layer;m.userData.netRole=role;return m;};
 function setColorMode(value){const next=value==='accent'?'accent':'layer';if(next===colorMode)return; colorMode=next;for(const m of resources)if(m.isMaterial&&m.userData.netLayer&&m.userData.netRole!=='via'){const c=color(m.userData.netLayer);m.color.set(c);m.emissive?.set(c);}}
 const depthRoleFor={zone:'zone',barrel:'netBarrel',track:'netTrack',pad:'netPad',via:'netVia',copper:'netTrack'};
 const linearFactorFor={zone:1,barrel:-1,track:-1,pad:-2,via:-3,copper:-1};
 const material=(layer,kind='track')=>{
  const key=kind+':'+layer;if(materials.has(key))return materials.get(key);
  const netRole=(kind==='via'||kind==='barrel')?'via':kind,depthRole=depthRoleFor[kind]||'netTrack',c=netRole==='via'?0xc5aa6c:color(layer);
  const base=kind==='zone'
   ?new THREE.MeshBasicMaterial({color:c,side:THREE.DoubleSide,toneMapped:false})
   :new THREE.MeshStandardMaterial({color:c,emissive:c,emissiveIntensity:kind==='barrel'?.05:netRole==='via'?.22:.38,metalness:netRole==='via'?.42:.16,roughness:kind==='barrel'?.55:.44,side:THREE.DoubleSide});
  if(logarithmicDepth)configureCopperDepth(base,depthRole,'cap');
  else{const policy=copperDepthPolicy(depthRole,'cap');Object.assign(base,policy,{polygonOffsetFactor:linearFactorFor[kind]??0});}
  const m=tagMaterial(base,layer,netRole);resources.add(m);materials.set(key,m);return m;
 };
 const shapeFor=outline=>{const shape=new THREE.Shape(outline.outline.map(([x,y])=>new THREE.Vector2(x,-y)));if(outline.drill)shape.holes.push(new THREE.Path(outline.drill.map(([x,y])=>new THREE.Vector2(x,-y))));return shape;};
 function clear(){for(const resource of resources)resource.dispose();resources.clear();materials.clear();group.clear();group.visible=false;signature='';state=emptyState();}
 function instances(geometry,records,layer,place,role='track'){
  if(!records.length){geometry.dispose();return;}resources.add(geometry);const mesh=new THREE.InstancedMesh(geometry,material(layer,role),records.length),object=new THREE.Object3D();
  records.forEach((record,index)=>{object.position.set(0,0,0);object.rotation.set(0,0,0);object.scale.set(1,1,1);place(object,record,index);object.updateMatrix();mesh.setMatrixAt(index,object.matrix);});
  resources.add(mesh);mesh.userData.layer=layer;mesh.userData.records=records.map(record=>record.track||record);mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();group.add(mesh);return mesh;
 }
 function update(selection={},enabled=true,{mounting='all',padVisible=()=>true}={}){
  const nets=[...selectionNetNames(selection,board)].sort(),key=JSON.stringify([nets,mounting,zones.length]);
  if(!enabled||!nets.length){if(signature)clear();state=emptyState();return snapshot();}
  if(key===signature){group.visible=state.active;return snapshot();}
  clear();signature=key;state={active:false,nets,tracks:0,pads:0,vias:0,platedPads:0,fills:0,boundaries:0,omitted:0,sourceLimited,warnings:[...plan.warnings]};
  if(sourceLimited)state.warnings.push('Saved zone indexing omitted contours outside its input limits.');
  const wanted=new Set(nets);let used=0,geometryBatches=0;const shapeBudget=()=>{if(geometryBatches>=512){state.omitted++;return false;}geometryBatches++;return true;};const take=record=>{if(!wanted.has(record.net))return false;if(used++>=budget){state.omitted++;return false;}return true;};
  const tracksByLayer=new Map();
  for(const track of board.tracks){
   if(!wanted.has(track.net))continue;
   if(!plan.byLayer.has(track.layer)){state.omitted++;continue;}
   if(!tracksByLayer.has(track.layer))tracksByLayer.set(track.layer,[]);
   tracksByLayer.get(track.layer).push(track);
  }
  const connectedPads=pads.filter(pad=>wanted.has(pad.net)&&pad.nativeType!=='np_thru_hole');
  const visiblePads=mounting==='all'?connectedPads:connectedPads.filter(padVisible);
  const layerHoles=new Map(),pushHole=(layer,at,drill,outer)=>{if(!(drill>0&&outer>drill)||!Array.isArray(at))return;const[x,y]=world(at);if(!layerHoles.has(layer))layerHoles.set(layer,[]);if(layerHoles.get(layer).length<4096)layerHoles.get(layer).push({x,y,drillRadius:drill/2,outerRadius:outer/2});};
  for(const via of board.vias||[]){if(!wanted.has(via.net))continue;const span=plan.viaSpans.get(via.id);if(!span)continue;const i0=plan.layers.findIndex(l=>l.name===span.from),i1=plan.layers.findIndex(l=>l.name===span.to);if(i0>=0&&i1>=0){const lo=Math.min(i0,i1),hi=Math.max(i0,i1);for(let i=lo;i<=hi;i++)pushHole(plan.layers[i].name,via.at,via.drill,via.size);}}
  for(const pad of connectedPads){const d=pad.drillWidth||pad.drill;if(pad.nativeType==='thru_hole'&&d>0)for(const {name} of plan.layers)if(padOnCopper(pad,name))pushHole(name,pad.at,d,Math.min(pad.width||0,pad.height||0));}
  const useOuterOffset=Number.isFinite(boardDepth)&&boardDepth>0;
  const placementFor=layer=>{const thickness=Math.max(.001,layer.thickness);if(useOuterOffset&&['F.Cu','B.Cu'].includes(layer.name))return outerCopperPlacement(layer.name,boardDepth,thickness,layer.z);return{center:layer.z,base:layer.z-thickness/2,thickness};};
  const outlines=new Map();
  for(const layer of plan.layers){
   const placement=placementFor(layer),thickness=placement.thickness,z=placement.center;
   const tracks=(tracksByLayer.get(layer.name)||[]).filter(take),stroke=copperStrokeBatches(THREE,tracks,{world,z,thickness,holes:layerHoles.get(layer.name)});state.tracks+=stroke.tracks.length;state.omitted+=stroke.invalid;
   if(stroke.plan?.limited)state.warnings.push(`${layer.name}: track cap tessellation reached its 128-segment display limit.`);
   for(const batch of stroke.batches)instances(batch.geometry,batch.records,layer.name,batch.place,'track');
   const batches=new Map(),seen=new Set();
   for(const pad of visiblePads){
    if(!padOnCopper(pad,layer.name))continue;
    if(!take(pad))continue;
    const dedup=`${Math.round((pad.at?.[0]||0)*1e4)},${Math.round((pad.at?.[1]||0)*1e4)},${Math.round((pad.rotation||0)*100)},${pad.shape},${pad.width},${pad.height},${pad.drill||0}`;
    if(seen.has(dedup))continue;seen.add(dedup);
    if(!outlines.has(pad))outlines.set(pad,nativePadOutline(pad));const outline=outlines.get(pad);if(!outline){state.omitted++;continue;}
    const key=JSON.stringify(outline);if(!batches.has(key)){if(!shapeBudget())continue;batches.set(key,{outline,pads:[]});}batches.get(key).pads.push(pad);state.pads++;
   }
   for(const batch of batches.values())instances(new THREE.ExtrudeGeometry(shapeFor(batch.outline),{depth:thickness,bevelEnabled:false,curveSegments:8}),batch.pads,layer.name,(object,pad)=>{const[x,y]=world(pad.at);object.position.set(x,y,placement.base);object.rotation.z=(pad.rotation||0)*Math.PI/180;},'pad');
  }
  for(const {record,geometry,depth} of zones){
   if(!take(record))continue;
   if(!geometry||!plan.byLayer.has(record.layer)){state.omitted++;continue;}
   const layer=record.layer;
   const mat=record.filled?material(layer,'zone').clone():tagMaterial(new THREE.LineBasicMaterial({color:color(layer),toneMapped:false}),layer,'zone');
   if(record.filled){mat.onBeforeCompile=material(layer,'zone').onBeforeCompile;mat.customProgramCacheKey=material(layer,'zone').customProgramCacheKey;mat.transparent=true;mat.forceSinglePass=true;mat.opacity=.28;mat.depthWrite=false;}
   resources.add(mat);
   const object=record.filled?new THREE.Mesh(geometry,mat):new THREE.LineLoop(geometry,mat);
   object.userData.record=record;object.position.z=depth;group.add(object);
   if(record.filled)state.fills++;else state.boundaries++;
  }
  const barrels=new Map(),annuli=new Map(),viaOutlines=new Map();
  function barrel(record,span,pad=false){
   const width=pad?(record.drillWidth||record.drill):record.drill,height=pad?(record.drillHeight||record.drill):record.drill;
   if(!(width>0&&height>0)||!span||span.zMax<=span.zMin){state.omitted++;return;}
   // A zero-thickness wall follows the saved bore; plating thickness is unknown.
   const outline=smoothDrillOutline({drill:record.drill,drillWidth:width,drillHeight:height,drillShape:width===height?'circle':'oval'});
   if(!outline){state.omitted++;return;}const key=JSON.stringify([outline,span.zMin,span.zMax,span.from]);
   if(!barrels.has(key)){if(!shapeBudget())return;barrels.set(key,{outline,span,records:[]});}barrels.get(key).records.push(record);
  }
  for(const via of board.vias){if(!take(via))continue;const span=plan.viaSpans.get(via.id);if(!span){state.omitted++;continue;}barrel(via,span);state.vias++;
   const outlineKey=JSON.stringify([via.size,via.drill]);
   if(!viaOutlines.has(outlineKey))viaOutlines.set(outlineKey,nativePadOutline({shape:'circle',width:via.size,height:via.size,drill:via.drill,drillShape:'circle'}));
   const outline=viaOutlines.get(outlineKey);
   if(!outline)continue;
   for(const name of span.annulusLayers || [span.from,span.to]){const layer=plan.byLayer.get(name);if(!layer)continue;
    const key=JSON.stringify([name,outlineKey]);if(!annuli.has(key)){if(!shapeBudget())continue;annuli.set(key,{outline,layer,records:[]});}annuli.get(key).records.push(via);
   }
  }
  for(const pad of visiblePads){if(pad.nativeType!=='thru_hole'||!(pad.drill>0)||!take(pad))continue;const front=plan.byLayer.get('F.Cu'),back=plan.byLayer.get('B.Cu');if(!front||!back)continue;barrel(pad,{zMin:back.z,zMax:front.z,from:'F.Cu',to:'B.Cu'},true);state.platedPads++;}
  for(const batch of annuli.values()){const placement=placementFor(batch.layer);instances(new THREE.ExtrudeGeometry(shapeFor(batch.outline),{depth:placement.thickness,bevelEnabled:false,curveSegments:8}),batch.records,batch.layer.name,(object,record)=>{const[x,y]=world(record.at);object.position.set(x,y,placement.base);},'via');}
  for(const batch of barrels.values()){const mesh=instances(drillWallGeometry(THREE,batch.outline,batch.span.zMax-batch.span.zMin),batch.records,batch.span.from,(object,record)=>{const[x,y]=world(record.at);object.rotation.z=(record.rotation||0)*Math.PI/180;const[dx,dy]=record.drillOffset||[0,0],c=Math.cos(object.rotation.z),s=Math.sin(object.rotation.z);object.position.set(x+dx*c+dy*s,y+dx*s-dy*c,batch.span.zMin);},'barrel');if(mesh)mesh.userData.explodeSpan=batch.span;}
  state.active=state.tracks+state.pads+state.vias+state.platedPads+state.fills+state.boundaries>0;group.visible=state.active;
  if(state.boundaries)state.warnings.push('Unfilled saved zones are boundary-only; no copper fill is inferred.');
  if(state.vias||state.platedPads)state.warnings.push('Saved drill wall surfaces and layer spans are shown; plating thickness is not inferred.');
  if(state.omitted)state.warnings.push(`${state.omitted} selected primitives were omitted because saved geometry was unsupported or the display budget was reached.`);
  return snapshot();
 }
 function withMotionDetail(render){
  // Keep selected routes, vias, and filled zones visible during panning and orbiting.
  const boosted=[];
  for(const object of group.children){
   if(object.visible&&object.userData.record?.filled&&object.material&&Number.isFinite(object.material.opacity)&&object.material.opacity<.42){
    boosted.push([object.material,object.material.opacity]);
    object.material.opacity=.42;
   }
  }
  try{return render();}finally{for(const [mat,opacity] of boosted)mat.opacity=opacity;}
 }
 function snapshot(){return {...state,colorMode,nets:[...state.nets],warnings:[...state.warnings],layers:plan.layers.map(({name,z})=>({name,z})),meshes:group.children.length};}
 return {group,update,setColorMode,clear,dispose:clear,state:snapshot,withMotionDetail};
}
