const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');

const threePath = [
  '../node_modules/three/build/three.cjs',
  '../../.vizdiff/build-deps/node_modules/three/build/three.cjs'
].map(file => path.resolve(__dirname, file)).find(existsSync);
const THREE = threePath && require(threePath);
const helpers = import('../spike/selectionAppearance.mjs');

function compile(material) {
  const {vertexShader, fragmentShader} = THREE.ShaderLib.standard;
  const shader = {vertexShader, fragmentShader};
  material.onBeforeCompile(shader, {});
  return shader;
}

test('net context preserves matching via gold and fades only the other instances in a shared draw', {skip: !THREE}, async () => {
  const {createSelectionAppearance} = await helpers;
  const material = new THREE.MeshStandardMaterial({color: 0xc5aa6c});
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 2);
  mesh.userData.records = [{id:'a',net:'GND'}, {id:'b',net:'VCC'}];
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  mesh.setColorAt(1, new THREE.Color(0, .25, 1));
  const colors = mesh.instanceColor, original = [...colors.array], matrices = mesh.instanceMatrix;
  const depth = new THREE.MeshDepthMaterial();
  mesh.customDepthMaterial = depth;
  const hook = function(shader) {
    assert.notEqual(this, material);
    shader.fragmentShader += '\n// saved copper depth hook';
  };
  material.onBeforeCompile = hook;
  material.customProgramCacheKey = () => 'copper-depth';
  const appearance = createSelectionAppearance(THREE, () => [mesh]);
  appearance.update(record => record?.net === 'GND', true, {netContext:true});
  const displayed = mesh.material, indices = mesh.instanceColor;
  assert.equal(displayed.color.getHex(), 0xc5aa6c);
  assert.equal(displayed.transparent, true);
  assert.equal(displayed.depthWrite, false);
  assert.deepEqual([...indices.array], [1,1,1, -1,.25,1]);
  assert.notEqual(indices, colors);
  assert.match(displayed.customProgramCacheKey(), /copper-depth/);
  const shader = compile(displayed);
  assert.match(shader.fragmentShader, /saved copper depth hook/);
  assert.match(shader.vertexShader, /vNetContext = instanceColor\.r < 0\.0/);
  assert.match(shader.fragmentShader, /if \(vNetContext > 0\.5\) \{\s*float ctxLuma = min\(dot\(outgoingLight,[^;]+;\s*outgoingLight = vec3\(ctxLuma\);\s*diffuseColor\.a \*= 0\.16;\s*\}/);
  appearance.update(record => record?.net === 'VCC', true, {netContext:true});
  assert.equal(mesh.instanceColor, indices);
  assert.deepEqual([...indices.array], [-2,1,1, 0,.25,1]);
  let disposed = 0;
  displayed.addEventListener('dispose', () => disposed++);
  appearance.update(() => false, true, {translucent:true});
  assert.equal(disposed, 1);
  assert.equal(mesh.instanceColor, colors);
  assert.equal(mesh.material.opacity, .12);
  appearance.restore();
  assert.equal(mesh.material, material);
  assert.equal(mesh.customDepthMaterial, depth);
  assert.equal(mesh.instanceMatrix, matrices);
  assert.equal(material.onBeforeCompile, hook);
  assert.deepEqual([...colors.array], original);
});

test('a connected textured model and board structures remain gray context while the selected pad retains its material', {skip: !THREE}, async () => {
  const {createSelectionAppearance} = await helpers;
  const texture = new THREE.Texture(), source = new THREE.MeshStandardMaterial({color:0x55aa22,map:texture});
  const geometry = new THREE.BoxGeometry();
  const model = new THREE.Mesh(geometry,[source,source]);
  model.userData.record = {type:'Component',ref:'U1'};
  const pad = new THREE.Mesh(geometry,source);
  pad.userData.record = {type:'Pad',ref:'U1',net:'GND'};
  const substrate = new THREE.Mesh(geometry,source);
  substrate.userData.record = {type:'Board'};
  substrate.visible = false;
  const original = model.material;
  const appearance = createSelectionAppearance(THREE, () => [model,pad,substrate]);
  appearance.update(record => record?.ref === 'U1', true, {netContext:true});
  assert.equal(pad.material, source);
  for (const material of [...model.material, substrate.material]) {
    assert.notEqual(material, source);
    assert.equal(material.map, texture);
    assert.equal(material.transparent, true);
    assert.equal(material.opacity, .18);
    assert.equal(material.depthWrite, false);
    const {fragmentShader} = compile(material);
    assert.ok(fragmentShader.indexOf('#include <map_fragment>') < fragmentShader.indexOf('dot(outgoingLight'));
    assert.match(fragmentShader, /dot\(outgoingLight/);
  }
  assert.equal(substrate.visible, false);
  appearance.update(record => record?.ref === 'U1', true);
  assert.equal(model.material, original);
  appearance.dispose();
  assert.equal(substrate.material, source);
  assert.equal(source.opacity, 1);
  assert.equal(source.depthWrite, true);
});

test('ordinary dimmed meshes share one clone and restore without disposing the source', {skip: !THREE}, async () => {
  const {createSelectionAppearance} = await helpers;
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry();
  const objects = Array.from({length: 128}, () => new THREE.Mesh(geometry, material));
  const appearance = createSelectionAppearance(THREE, () => objects);
  try {
    appearance.update(() => false, true, {netContext:true});
    assert.notEqual(objects[0].material, material);
    assert.equal(new Set(objects.map(object => object.material)).size, 1);
    assert.equal(appearance.stats().sharedDimMaterials, 1);
    let disposed = 0;
    objects[0].material.addEventListener('dispose', () => disposed++);
    appearance.restore();
    appearance.restore();
    assert.equal(disposed, 1);
    assert.ok(objects.every(object => object.material === material));
  } finally {
    appearance.dispose();
    geometry.dispose();
    material.dispose();
  }
});

test('footprint focus keeps context opaque and attenuates only unrelated shaded colors', {skip: !THREE}, async () => {
  const {createSelectionAppearance} = await helpers;
  const {selectionMatcher} = await import('../spike/selectionState.mjs');
  const texture = new THREE.Texture();
  const source = new THREE.MeshStandardMaterial({color:0x55aa22,map:texture});
  const geometry = new THREE.BoxGeometry();
  const model = new THREE.Mesh(geometry,source);
  model.userData.record = {type:'Component',ref:'U1'};
  const substrate = new THREE.Mesh(geometry,source);
  const pads = new THREE.InstancedMesh(geometry,source,2);
  pads.userData.records = [{type:'Pad',ref:'U1',net:'GND'},{type:'Pad',ref:'U2',net:'GND'}];
  pads.setColorAt(0,new THREE.Color(.8,.1,.2));
  pads.setColorAt(1,new THREE.Color(.1,.8,.2));
  const colors = pads.instanceColor;
  const originalColors = [...colors.array];
  const appearance = createSelectionAppearance(THREE, () => [model,substrate,pads]);
  try {
    appearance.update(selectionMatcher({references:['U1']}),true,{partFocus:true});
    assert.equal(model.material,source);
    assert.deepEqual([...pads.instanceColor.array.slice(0,3)],originalColors.slice(0,3));
    assert.ok(pads.instanceColor.array[3]<0);
    for (const material of [substrate.material,pads.material]) {
      assert.equal(material.transparent,false);
      assert.equal(material.opacity,1);
      assert.equal(material.depthWrite,true);
      assert.equal(material.map,texture);
      const {fragmentShader} = compile(material);
      assert.match(fragmentShader,/outgoingLight \*= 0\.68/);
      assert.doesNotMatch(fragmentShader,/dot\(outgoingLight|diffuseColor\.a \*=/);
    }
    assert.match(compile(pads.material).fragmentShader,/if \(vNetContext > 0\.5\) \{\s*outgoingLight \*=/);

    appearance.update(selectionMatcher({references:['U1']}),true,{partFocus:true,footprintFocus:true});
    assert.equal(model.material,source);
    for(const material of [substrate.material,pads.material]){
      assert.match(compile(material).fragmentShader,/outgoingLight, 0\.8\) \* 0\.48/);
      assert.equal(material.depthWrite,true);
      assert.equal(material.transparent,false);
    }
    appearance.update(() => false,true,{translucent:true});
    assert.equal(substrate.material.transparent,true);
    assert.equal(substrate.material.opacity,.12);
    appearance.update(selectionMatcher({references:['U2']}),true,{partFocus:true});
    assert.equal(model.material.transparent,false);
    assert.ok(pads.instanceColor.array[0]<0);
    assert.deepEqual([...pads.instanceColor.array.slice(3)],originalColors.slice(3));
  } finally {
    appearance.dispose();
    geometry.dispose();
    source.dispose();
    texture.dispose();
    pads.dispose();
  }
  assert.equal(substrate.material,source);
  assert.equal(model.material,source);
  assert.equal(pads.instanceColor,colors);
  assert.deepEqual([...colors.array],originalColors);
});

test('saved footprint contours prefer the matching courtyard and fall back to fabrication',async()=>{
  const {footprintArtwork}=await import('../spike/footprintFocus.mjs');
  const frontCourtyard=[[0,0],[2,0],[2,2],[0,0]],frontFab=[[0,0],[1,0]];
  const backFab=[[3,0],[3,2],[4,2],[3,0]],backSilk=[[3,1],[4,1]];
  const drawings=[
    {layer:'F.CrtYd',points:frontCourtyard},{layer:'F.Fab',points:frontFab},
    {layer:'B.Fab',points:backFab},{layer:'B.SilkS',points:backSilk},
    {layer:'B.CrtYd',points:[[NaN,0],[0,1]]},
  ];
  assert.deepEqual(footprintArtwork(drawings,'F'),{outline:[frontCourtyard],details:[frontFab]});
  assert.deepEqual(footprintArtwork(drawings,'B'),{outline:[backFab],details:[backSilk]});
  assert.deepEqual(footprintArtwork([],'F'),{outline:[],details:[]});
});

test('outline uses saved points, follows expansion and disposes on selection changes',{skip:!THREE},async()=>{
  const {createFootprintFocus}=await import('../spike/footprintFocus.mjs');
  class LineMaterial extends THREE.MeshBasicMaterial {
    constructor({linewidth,...input}){super(input);this.linewidth=linewidth;}
  }
  class LineSegmentsGeometry extends THREE.BufferGeometry {
    setPositions(positions){this.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));return this;}
  }
  const scene=new THREE.Scene();
  const board={components:[{ref:'U1',layer:'B.Cu'},{ref:'U2',layer:'F.Cu'}],drawings:[
    {ref:'U1',layer:'B.CrtYd',points:[[1,2],[3,2],[4,3],[1,2]]},
    {ref:'U2',layer:'F.CrtYd',points:[[7,1],[8,1]]},
  ]};
  let expand=0;
  const focus=createFootprintFocus(THREE,{scene,board,dark:true,world:([x,y])=>[x,-y],surfaceZ:side=>side==='B'?-1-expand:1+expand,
    LineSegments2:THREE.LineSegments,LineSegmentsGeometry,LineMaterial});
  assert.equal(focus.update(part=>part.ref==='U1',()=>true),1);
  const [artwork]=scene.children,[selected]=artwork.children;
  assert.equal(selected.children.length,2);
  const outline=selected.children.at(-1);
  assert.deepEqual([...outline.geometry.attributes.position.array.slice(0,6)],[1,-2,0,3,-2,0]);
  assert.equal(selected.position.z,-1);
  expand=4;focus.refreshTransforms();
  assert.equal(selected.position.z,-5);
  let disposed=false;outline.geometry.addEventListener('dispose',()=>disposed=true);
  assert.equal(focus.update(part=>part.ref==='U2',()=>true),1);
  assert.equal(disposed,true);
  assert.equal(artwork.children[0].children.length,1,'an open stroke must have no fill');
  assert.equal(focus.update(()=>true,()=>false),0);
  focus.dispose();
  assert.equal(scene.children.length,0);
});
