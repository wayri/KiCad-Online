const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url'),fs=require('node:fs');
const {parse}=require('../design-diff.js');
const three=['../node_modules','../../.vizdiff/build-deps/node_modules','../../../build-deps/node_modules']
  .map(dir=>path.resolve(__dirname,dir,'three/build/three.module.js')).find(p=>fs.existsSync(p));
const outline=[[0,0],[80,0],[80,35],[0,35]];
const line=(x,y=35,layer='User.1')=>'(gr_line (start '+x+' 0)(end '+x+' '+y+')(layer "'+layer+'"))';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('saved User.1 lines require a distinct complete interior chord',async()=>{
  const {bendLines}=await import('../spike/flexPreview.mjs');
  const ast=parse('(kicad_pcb '+line(20)+line(20)+line(50,40)+line(30,15)+line(0)+line(90)+line(35,35,'User.2')+')');
  assert.deepEqual(bendLines(ast,outline).map(l=>l.mid),[[20,17.5],[50,17.5]]);
});
test('maximum inner radius fits the free strip and checks copper beyond the current arc',async()=>{
  const {maxInnerRadius}=await import('../spike/bendSurface.mjs');
  const {screenBend}=await import('../spike/flexMaterials.mjs');
  const max=maxInnerRadius(18,90,.1);
  near(max,11.35);near(maxInnerRadius(18,-90,.1),max);
  assert.ok((max+.1)*Math.PI/2<=18&&(max+.11)*Math.PI/2>18);
  for(const angle of [-180,180])near(maxInnerRadius(18,angle,.1),5.62);
  for(const angle of [0,181,NaN])assert.equal(maxInnerRadius(18,angle,.1),null);
  assert.equal(maxInnerRadius(.2,180,.1),null);
  const layers=[{z:.09,thickness:.02,fill:[1,1]},{z:-.09,thickness:.02,fill:[0,1]}];
  const wide=screenBend(layers,.2,max+.1,10);
  near(wide.strain,10/(max+.1));
  assert.ok(wide.strain>screenBend(layers.map(l=>({...l,fill:l.fill.slice(0,1)})),.2,max+.1,10).strain);
});

test('only User.2 contributes stiffener outlines',async()=>{
  const {stiffenerRegions}=await import('../spike/flexMaterials.mjs');
  const ast=parse('(kicad_pcb(gr_rect(start 1 2)(end 4 5)(layer "User.2"))(gr_poly(pts(xy 0 0)(xy 1 1)(xy 2 0))(layer "User.3")))');
  const plates=stiffenerRegions(ast,p=>p);
  assert.deepEqual(plates.map(p=>p.pts.length),[4]);
});
test('signed arcs preserve developed length and constrain nearby bends',{skip:!three},async()=>{
  const T=await import(pathToFileURL(three).href);
  const {bendLines}=await import('../spike/flexPreview.mjs');
  const {arcLength,availableSpan,bendPlan,bendTransform}=await import('../spike/bendSurface.mjs');
  const lines=bendLines(parse('(kicad_pcb '+line(25)+line(55)+')'),outline);
  for(const l of lines)l.radius=5;
  near(availableSpan(lines[0],outline,lines),50);
  for(const angle of [90,-90,180,-180]){
    lines[0].angle=angle;
    const plan=bendPlan(lines),length=arcLength(lines[0]),start=25+length/2;
    near(length,Math.abs(angle)*Math.PI/36);
    let last,total=0;
    for(let i=0;i<=90;i++){
      const s=length*i/90,p=new T.Vector3(start-s,10,0);
      p.applyMatrix4(bendTransform(T,plan,p));
      near(p.x,start-5*Math.sin(s/5));near(p.y,10);
      near(p.z,Math.sign(angle)*5*(1-Math.cos(s/5)));
      if(last)total+=p.distanceTo(last);
      last=p;
    }
    assert.ok(Math.abs(total-length)<length*.0001);
  }
  near(availableSpan(lines[1],outline,lines),60-5*Math.PI);
  lines[1].angle=90;
  const p=new T.Vector3(70,10,0);
  p.applyMatrix4(bendTransform(T,bendPlan(lines),p));
  near(p.z,5+15-5*Math.PI/4);
});
test('inner face wraps a constant-radius cylinder in either direction',{skip:!three},async()=>{
  const T=await import(pathToFileURL(three).href);
  const {bendLines}=await import('../spike/flexPreview.mjs');
  const {arcLength,bendPlan,bendTransform}=await import('../spike/bendSurface.mjs');
  const [l]=bendLines(parse('(kicad_pcb '+line(25)+')'),outline);
  for(const radius of [.01,.5,5,10])for(const sign of [-1,1]){
    Object.assign(l,{angle:90*sign,radius,halfThickness:.1});
    const plan=bendPlan([l]),length=(radius+.1)*Math.PI/2,x0=25+length/2;
    near(arcLength(l),length);
    for(let i=0;i<=32;i++){
      const p=new T.Vector3(x0-length*i/32,10,sign*.1);
      p.applyMatrix4(bendTransform(T,plan,p));
      near(Math.hypot(p.x-x0,p.z-sign*(radius+.1)),radius);
    }
  }
});
test('curved preview preserves UVs, original materials and source geometry on render failure',{skip:!three},async()=>{
  const T=await import(pathToFileURL(three).href);
  const {bendLines}=await import('../spike/flexPreview.mjs');
  const {bendPlan,bendRenderer}=await import('../spike/bendSurface.mjs');
  const lines=bendLines(parse('(kicad_pcb '+line(25)+')'),outline);
  Object.assign(lines[0],{angle:90,radius:5});
  const geo=new T.PlaneGeometry(80,35).translate(40,17.5,0),material=new T.MeshBasicMaterial();
  const scene=new T.Scene(),source=new T.Mesh(geo,material),surface=bendRenderer(T,null);
  scene.add(source);
  let disposed=false;
  const renderer={render(){
    const item=scene.children[1].children[0];
    assert.equal(item.material,material);
    assert.ok(item.geometry.attributes.position.count>6);
    assert.equal(item.geometry.attributes.uv.count,item.geometry.attributes.position.count);
    item.geometry.addEventListener('dispose',()=>{disposed=true;});
    throw Error('interrupted');
  }};
  assert.throws(()=>surface.render(renderer,scene,{},bendPlan(lines)),/interrupted/);
  assert.equal(scene.children.length,1);assert.equal(source.visible,true);
  assert.equal(geo.attributes.position.count,4);assert.equal(geo.attributes.position.getZ(0),0);
  surface.clear();assert.ok(disposed);
});
test('uniform strip EI, copper contribution, strain and invalid layer depths',async()=>{
  const {screenBend}=await import('../spike/flexMaterials.mjs');
  const layer={z:0,thickness:.02,fill:[0,0]};
  const bare=screenBend([layer],.1,5,10);
  near(bare.EI,2760*10*.1**3/12);near(bare.strain,0);
  const full=screenBend([{...layer,fill:[1,1]}],.1,5,10);
  near(full.EI,bare.EI+(117000-2760)*10*.02**3/12);near(full.strain,.2);
  const varied=screenBend([{...layer,fill:[1,0]}],.1,5,10);
  near(varied.EI,2/(1/bare.EI+1/full.EI));
  assert.equal(screenBend([layer],.1,.02,10),null);
  assert.equal(screenBend([layer,layer],.1,5,10),null);
});

test('User.2 pairs follow position, ignore stiffeners and limit cylindrical bends',async()=>{
  const {flexRegions}=require('../pcb-renderer.js');
  const {bendLines}=await import('../spike/flexPreview.mjs');
  const {constrainBends}=await import('../spike/flexFinish.mjs');
  const {availableSpan}=await import('../spike/bendSurface.mjs');
  const cut=x=>line(x,35,'User.2');
  const guides='(gr_rect(start 1 1)(end 7 7)(layer "User.2"))'+line(8,35,'User.3');
  assert.deepEqual(flexRegions(parse('(kicad_pcb '+guides+cut(12)+')')),[]);
  const ast=parse('(kicad_pcb '+guides+cut(60)+cut(10)+cut(50)+
    '(gr_line(start 30 35)(end 30 0)(layer "User.2"))'+line(14)+line(40)+line(55)+')');
  const regions=flexRegions(ast);
  assert.deepEqual(regions.map(r=>r.center[0]).sort(),[20,55]);
  const lines=bendLines(ast,outline);
  constrainBends(lines,regions);
  assert.deepEqual(lines.map(l=>availableSpan(l,outline,lines)),[8,0,10]);
  const flipped=flexRegions(ast,([x,y])=>[x-40,35-y]);
  assert.deepEqual(flipped.map(r=>r.center[0]).sort(),[-20,15]);
});

test('covered traces retain their original placement after instance transforms change',{skip:!three},async()=>{
  const T=await import(pathToFileURL(three).href);
  const {saveFlatInstances}=await import('../spike/flexFinish.mjs');
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial(),1);
  mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(21,7,0));
  saveFlatInstances(T,mesh);
  mesh.setMatrixAt(0,new T.Matrix4());
  const {flatX,flatY}=mesh.geometry.attributes;
  near(flatX.getW(0),21);
  near(flatY.getW(0),7);
});
