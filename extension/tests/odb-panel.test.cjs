const test=require('node:test'),assert=require('node:assert/strict');
const reader=require('../odb-reader.js'),panel=require('../odb-panel.js');
const file=(path,text)=>({path,size:text.length,read:async()=>text});
const repeat=(name='board',nx=2)=>'STEP-REPEAT {\nNAME='+name+'\nX=10\nY=5\nDX=20\nDY=11\nNX='+nx+'\nNY=2\nANGLE=0\nMIRROR=NO\n}';
async function job(header=repeat()){
 const [step]=await reader.jobs([
  file('matrix/matrix','STEP {\nNAME=panel\n}\nSTEP {\nNAME=board\n}\nLAYER {\nNAME=top\nTYPE=SIGNAL\n}\nLAYER {\nNAME=comp_top\nTYPE=COMPONENT\n}'),
  file('misc/info','UNITS=MM'),file('steps/panel/stephdr',header),
  file('steps/board/stephdr','X_DATUM=3\nY_DATUM=4'),
  file('steps/board/layers/top/features','$0 r1000\nP 3 4 0 P 0 0'),
  file('steps/board/eda/data','LYR top\nNET GND\nFID C 0 0\nPKG A 2 -1 -1 1 1\nRC -1 -1 2 2\nPIN 1 S 0 0 0 U U'),
  file('steps/board/layers/comp_top/components','@1 .comp_height\nCMP 0 3 4 0 N U1 A ;1=2\nTOP 0 3 4 0 N 0 0 1')
 ]);
 return panel.expand(step,reader);
}
test('panel reuses outlines, isolates references and nets and applies child datum',async()=>{
 const {sources,info,count}=await job();
 assert.equal(count,4);
 const pads=sources[0].model.primitives;
 assert.deepEqual(pads.map(p=>[p.x,p.y]),[[10,-5],[30,-5],[10,-16],[30,-16]]);
 assert.equal(new Set(pads.map(p=>p.uuid)).size,4);
 assert.equal(new Set(pads.map(p=>p.netName)).size,4);
 assert.equal(info.components[3].body.height,2);
 assert.equal(info.components[0].body.outline,info.components[3].body.outline);
 assert.equal(info.nets[3].pins[0].ref,info.components[3].ref);
 assert.equal(info.nets[3].pins[0].x,30);
});
test('array rotation, mirror, invalid repeats and cyclic jobs',async()=>{
 const t=panel.transform({ANGLE:90,MIRROR:'YES',X:0,Y:0,DX:2},1,{x:0,y:0},1,0);
 const p=t.point({x:0,y:1});
 assert.ok(Math.abs(p.x-1)<1e-8&&Math.abs(p.y-2)<1e-8);
 await assert.rejects(job(repeat('panel')),/Cyclic/);
 await assert.rejects(job(repeat('board',500)),/oversized/);
 await assert.rejects(job(repeat('missing')),/Missing nested/);
 await assert.rejects(job(repeat().replace('MIRROR','FLIP').replace('NO','YES')),/Flipped/);
});
test('legacy inch body uses the registered bottom transform, unresolved bodies remain dots',async()=>{
 const data='PKG A 1 0 0 1 1\nRC 0 0 1 1\nPIN 1 S 1 0 0 U U';
 const text='@0 .comp_height\nCMP 0 2 0 0 N R1 A ;0=0.1\nTOP 0 1 0 0 N 0 0 1\nCMP 0 2 2 0 N R2 A ;0=0.1\nTOP 0 4 2 0 N 0 0 1\nCMP 0 0 0 0 N R3 A ;0=0';
 const {components}=await reader.inspectStep({placements:[{side:'bottom',file:file('components',text)}]},{data,units:'INCH'},[]);
 assert.equal(components[0].body.height,2.54);
 assert.equal(components[0].bodyRotation,180);
 assert.equal(components[1].body,undefined);
 assert.equal(components[2].body,undefined);
});
