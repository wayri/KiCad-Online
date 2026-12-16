const test=require('node:test');
const assert=require('node:assert/strict');
const odb=require('../odb-reader.js');
const {analyze}=require('../gerber-analysis.js');
const source=(path,text)=>({path,size:text.length,read:async()=>text});
const parse=(body,role='signal')=>odb.build('UNITS=MM\n'+body,'pcb/f.cu',{role});

test('ODB++ nested matrix keeps steps separate and excludes negative films',async()=>{
 const matrix='STEP {\n NAME=PCB\n}\nSTEP {\n NAME=OTHER\n}\nLAYER {\n NAME=F.CU\n TYPE=SIGNAL\n}\nLAYER {\n NAME=NEG\n TYPE=POWER_GROUND\n POLARITY=NEGATIVE\n}';
 const steps=await odb.jobs([source('job/matrix/matrix',matrix),source('job/steps/pcb/layers/f.cu/features','UNITS=MM'),source('job/steps/pcb/layers/neg/features','UNITS=MM')]);
 assert.equal(steps.length,2);
 assert.equal(steps[0].sources[0].path,'pcb/f.cu');
 assert.ok(steps[0].notes.includes('neg omitted'));
 assert.equal(steps[1].sources.length,0);
});
test('ODB++ lines, arcs, rotated pads, holes and clear polarity preserve source coordinates',()=>{
 const model=parse('$0 r200\n$1 rect2000x1000\nL 0 0 1 0 0 P 0\nA 1 0 0 -1 0 0 0 P 0 Y\nP 2 -3 1 N 0 8 90\nS P 0\nOB 0 0 I\nOS 2 0\nOS 2 2\nOE\nOB 1 1 H\nOS 1.5 1\nOS 1.5 1.25\nOE\nSE');
 const [line,arc,pad,surface]=model.primitives;
 assert.equal(line.width,0.2);
 assert.ok(Math.abs(arc.mid.y-Math.SQRT1_2)<1e-9);
 assert.equal(pad.polarity,'clear');
 assert.deepEqual(pad.points[0],{x:1.5,y:4});
 assert.equal(surface.contours.length,2);
 assert.equal(analyze([{path:model.path,model}],{}).totals.primitives,4);
});
test('ODB++ INCH symbol sizes are mils, profile guides do not inflate bounds or trace checks',()=>{
 const drill=odb.build('UNITS=INCH\n$0 r20\nP 1 -2 0 P 0 0','drills',{role:'drill'});
 assert.equal(drill.primitives[0].r,0.254);
 assert.equal(drill.primitives[0].y,50.8);
 const model=parse('S P 0\nOB 0 0 I\nOS 10 0\nOS 10 -5\nOE\nSE','profile');
 const report=analyze([{path:'profile',model},{path:'drills',model:drill}],{minTrack:0.15});
 assert.equal(report.layers[0].bounds.width,10);
 assert.equal(report.layers[0].minStroke,null);
 assert.equal(report.totals.drillHits,1);
});
test('ODB++ rejects ambiguous or malformed data and flags unsupported geometry',async()=>{
 await assert.rejects(odb.jobs([source('../matrix/matrix','')]),/Unsafe/);
 await assert.rejects(odb.jobs([source('A',''),source('a','')]),/Ambiguous/);
 await assert.rejects(odb.archive(new Blob(['PKbad'])),/ZIP/);
 assert.throws(()=>parse('S P 0\nOB 0 0 I'),/Incomplete/);
 assert.throws(()=>parse('$0 r100\nL 1 1 NaN 1 0 P 0'),/coordinate/);
 assert.match(parse('$0 custom\nP 1 2 0 P 0 0').warnings[0],/omitted/);
});

test('Altium legacy units, named layer spaces, FID identity, components and custom symbols',async()=>{
 const matrix='STEP {\nNAME=PCB\n}\nLAYER {\nNAME=Top\nTYPE=SIGNAL\n}\nLAYER {\nNAME=COMP_+_TOP\nTYPE=COMPONENT\n}\nLAYER {\nNAME=Assembly Text Top\nTYPE=DOCUMENT\n}';
 const [step]=await odb.jobs([
  source('matrix/matrix',matrix),
  source('steps/pcb/layers/top/features','$0 custom_45\n$1 r10\nP 1 1 0 P 0 0\nL 0 0 1 1 1 P 0'),
  source('symbols/custom_45/features','S P 0\nOB 0 0 I\nOS 0.01 0\nOS 0 0.01\nOE\nSE'),
  source('steps/pcb/eda/data','HDR Altium Designer file - Version 1\nLYR top\nNET $NONE$\nNET D+\nFID C 0 0\nFID C 0 1\nPKG foo'),
  source('steps/pcb/layers/comp_+_top/components','CMP 0 1 1 90 N R1 10k\nTOP 0 1 1 0 N 1 0 1')
 ]);
 const meta=await odb.prepare(step),[layer]=step.sources;
 const model=odb.build(await layer.read(),layer.path,layer.odb);
 const info=await odb.inspectStep(step,meta,[{model,path:layer.path}]);
 assert.equal(info.components[0].x,25.4);
 assert.equal(info.components[0].pins[0].net,'D+');
 assert.equal(info.nets[0].features,2);
 assert.equal(model.primitives[0].points[0].y,-25.4);
 assert.equal(model.primitives[1].width,0.254);
 assert.deepEqual(model.warnings,[]);
});

test('Allegro v7 U declaration and null symbols preserve source feature numbering',()=>{
 const model=odb.build('U INCH\n$0 r0\n$1 s0\n$2 r10\nP 1 1 0 P 0 0\nL 0 0 1 1 1 P 0\nP 0 0 2 P 0 0','outline',{role:'rout'});
 assert.deepEqual(model.primitives.map(p=>p.feature),[1,2]);
 assert.equal(model.primitives[0].guide,true);
 assert.equal(model.primitives[1].r,0.127);
 assert.equal(analyze([{path:model.path,model}],{}).layers[0].minStroke,null);
});

test('UNIX compress handles dictionary reuse, rejects malformed codes and caps width',()=>{
 const codes=[65,66,257,259];
 const b=new Uint8Array(3+Math.ceil(codes.length*9/8));b.set([31,157,144]);
 codes.forEach((code,i)=>{const j=3+Math.floor(i*9/8);b[j]|=code<<(i%8);b[j+1]|=code>>(8-i%8);});
 assert.equal(odb.textOf('data.z',b),'ABABABA');
 assert.throws(()=>odb.textOf('data.z',Uint8Array.from([31,157,144,255,1])),/dictionary/);
 assert.throws(()=>odb.textOf('data.z',Uint8Array.from([31,157,159])),/width/);
});

test('component origin checks are side specific and use declared units before fallback',async()=>{
 const file=source('components','UNITS=MM\nCMP 0 1 2 0 N R1 X\nCMP 0 1 2 0 N R2 Y');
 const info=await odb.inspectStep({placements:[{side:'top',file},{side:'bottom',file:source('b','UNITS=MM\nCMP 1 1 2 0 N R3 Z')}]},{data:'',units:'INCH'},[]);
 assert.equal(info.issues.length,1);
 assert.match(info.issues[0].label,/R2.*R1/);
 assert.equal(info.components[0].y,-2);
});

test('ambiguous feature links stay unassigned even after another duplicate',async()=>{
 const step={notes:[],placements:[]},primitives=[{feature:39},{feature:40}];
 const data='LYR top\nNET GND\nFID C 0 39\nFID C 0 40\nFID C 0 40\nNET SPK\nFID C 0 39\nFID C 0 39';
 const info=await odb.inspectStep(step,{data},[{path:'pcb/top',model:{primitives}}]);
 assert.equal(primitives[0].netName,undefined);
 assert.equal(primitives[1].netName,'GND');
 assert.deepEqual(info.nets.map(n=>n.features),[1,0]);
 assert.match(step.notes[0],/^1 conflicting/);
});
