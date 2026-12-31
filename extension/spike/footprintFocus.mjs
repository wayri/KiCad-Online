import {closedOutline} from './footprintProxies.mjs';

export function footprintArtwork(drawings,side){
  const paths=layer=>drawings.filter(drawing=>drawing.layer===side+layer)
    .map(drawing=>drawing.points)
    .filter(points=>points?.length>1&&points.every(point=>Number.isFinite(point?.[0])&&Number.isFinite(point?.[1])));
  const courtyard=paths('.CrtYd'),fabrication=paths('.Fab'),silk=paths('.SilkS');
  if(courtyard.length)return {outline:courtyard,details:fabrication.length?fabrication:silk};
  if(fabrication.length)return {outline:fabrication,details:silk};
  return {outline:silk,details:[]};
}

export function createFootprintFocus(THREE,{scene,board,world,surfaceZ,dark,LineSegments2,LineSegmentsGeometry,LineMaterial}){
  const group=new THREE.Group();group.name='Selected footprint artwork';scene.add(group);
  const materials={
    outline:new LineMaterial({linewidth:2.1,transparent:true,opacity:.96,depthWrite:false,toneMapped:false}),
    details:new LineMaterial({linewidth:1.15,transparent:true,opacity:.58,depthWrite:false,toneMapped:false}),
    tint:new THREE.MeshBasicMaterial({transparent:true,opacity:.15,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}),
  };
  let artworkByRef=null,active=[];
  function setTheme(value){
    const color=value?0x77e1dc:0x007a83;
    for(const material of Object.values(materials))material.color.setHex(color);
  }
  setTheme(dark);
  function clear(){
    for(const part of group.children)for(const object of part.children)object.geometry.dispose();
    group.clear();group.visible=false;active=[];
  }
  function strokes(paths,material,order){
    const vertices=[];
    for(const path of paths)for(let i=1;i<path.length;i++){
      const a=world(path[i-1]),b=world(path[i]);
      if(a[0]!==b[0]||a[1]!==b[1])vertices.push(...a,0,...b,0);
      if(vertices.length>=98304)return null;
    }
    if(!vertices.length)return null;
    const geometry=new LineSegmentsGeometry().setPositions(vertices);
    const lines=new LineSegments2(geometry,material);lines.renderOrder=112+order;
    return lines;
  }
  function update(matches,visible){
    const selection=[];
    for(let i=0;i<board.components.length&&selection.length<200;i++){
      if(matches(board.components[i])&&visible(i,board.components[i]))selection.push(i);
    }
    if(!artworkByRef&&selection.length){
      artworkByRef=new Map();
      const references=new Map();
      for(const part of board.components)references.set(part.ref,(references.get(part.ref)||0)+1);
      for(const drawing of board.drawings){
        if(!drawing.ref||references.get(drawing.ref)!==1||!/[.](?:CrtYd|Fab|SilkS)$/.test(drawing.layer))continue;
        if(!artworkByRef.has(drawing.ref))artworkByRef.set(drawing.ref,[]);
        artworkByRef.get(drawing.ref).push(drawing);
      }
    }
    if(selection.length===active.length&&selection.every((index,i)=>index===active[i])){
      refreshTransforms();return group.children.length;
    }
    clear();active=selection;
    for(const index of selection){
      const part=board.components[index],side=part.layer?.startsWith('B.')?'B':'F';
      const {outline,details}=footprintArtwork(artworkByRef.get(part.ref)||[],side);
      const boundary=strokes(outline,materials.outline,2);
      if(!boundary)continue;
      const partGroup=new THREE.Group();partGroup.userData.side=side;
      const loop=closedOutline(outline);
      // A translucent wash is safe only for a single saved closed perimeter.
      if(loop?.length>=3){
        const shape=new THREE.Shape(loop.map(point=>new THREE.Vector2(...world(point))));
        const fill=new THREE.Mesh(new THREE.ShapeGeometry(shape),materials.tint);fill.renderOrder=111;partGroup.add(fill);
      }
      const detail=strokes(details,materials.details,0);if(detail)partGroup.add(detail);
      partGroup.add(boundary);group.add(partGroup);
    }
    group.visible=Boolean(group.children.length);refreshTransforms();return group.children.length;
  }
  function refreshTransforms(){
    for(const part of group.children)part.position.z=surfaceZ(part.userData.side);
  }
  return {update,clear,refreshTransforms,setTheme,dispose(){
    clear();scene.remove(group);for(const material of Object.values(materials))material.dispose();
  }};
}
