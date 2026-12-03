const test=require('node:test'),assert=require('node:assert/strict'),{build}=require('../ratsnest.js');
const pad=(x,y,layer='F.Cu',extra={})=>({kind:'pad',type:'pad',x,y,r:1,layer,padType:'smd',...extra});
const track=(a,b,layer='F.Cu')=>({kind:'track',type:'line',points:[a,b],layer,width:.25});
const net=primitives=>({id:'net:1',name:'SIGNAL',path:'board.kicad_pcb',kind:'pcb',primitives});
test('unconnected pad islands form bounded candidate spanning connections',()=>{const result=build([net([pad(0,0),pad(10,0),pad(10,10)])]);assert.equal(result.lines.length,2);assert.equal(result.status,'candidate-connections');assert.equal(result.stats.islands,3);assert.match(result.warnings[0],/not KiCad unrouted/);assert.equal(result.lines.reduce((s,l)=>s+l.lengthMm,0),20);});
test('saved continuous copper suppresses proven pad connections',()=>{const result=build([net([pad(0,0),pad(10,0),track({x:0,y:0},{x:5,y:0}),track({x:5,y:0},{x:10,y:0})])]);assert.equal(result.lines.length,0);assert.equal(result.stats.islands,1);});
test('separate layer copper does not imply connection without a plated object',()=>{const primitives=[pad(0,0),pad(10,0,'B.Cu'),track({x:0,y:0},{x:10,y:0})];assert.equal(build([net(primitives)]).lines.length,1);primitives.push(pad(10,0,'F.Cu',{uuid:'through',ownerUuid:'fp',name:'1',padType:'thru_hole'}),pad(10,0,'B.Cu',{uuid:'through',ownerUuid:'fp',name:'1',padType:'thru_hole'}));assert.equal(build([net(primitives)]).lines.length,0);});
test('via joins its saved layer span but different vias and pads remain separate',()=>{const primitives=[pad(0,0),pad(10,0,'B.Cu'),track({x:0,y:0},{x:5,y:0}),track({x:5,y:0},{x:10,y:0},'B.Cu'),{kind:'via',type:'circle',uuid:'v1',x:5,y:0,r:.4,layer:'F.Cu'},{kind:'via',type:'circle',uuid:'v1',x:5,y:0,r:.4,layer:'B.Cu'}];assert.equal(build([net(primitives)]).lines.length,0);primitives.at(-1).uuid='v2';assert.equal(build([net(primitives)]).lines.length,1);});
test('unfilled zone outlines cannot bridge pads and missing routes do not create guessed airwires',()=>{
 const outline={kind:'zone-outline',layer:'F.Cu',points:[{x:-2,y:-2},{x:12,y:-2},{x:12,y:2},{x:-2,y:2}]};
 assert.equal(build([net([outline,pad(0,0),pad(10,0)])]).lines.length,1);
 const result=build([{...net([outline,pad(0,0),pad(10,0)]),stats:{pads:2,tracks:1}}]);
 assert.equal(result.lines.length,0);
 assert.ok(result.warnings.some(s=>/incomplete/.test(s)));
});
test('polygon pad contact and crossing tracks form same-layer islands',()=>{const primitives=[{kind:'pad',padType:'smd',layer:'F.Cu',points:[{x:-1,y:-1},{x:1,y:-1},{x:1,y:1},{x:-1,y:1}]},pad(5,5),track({x:0,y:0},{x:10,y:0}),track({x:5,y:-5},{x:5,y:5})];assert.equal(build([net(primitives)]).lines.length,0);});
test('work and output caps prevent quadratic large-net growth',()=>{const primitives=Array.from({length:5000},(_,i)=>pad(i*3,0));const result=build([net(primitives)],{maxPrimitives:100,maxChecks:80,maxIslands:10,maxLines:5});assert.ok(result.stats.primitives<=100);assert.ok(result.stats.checks<=80);assert.equal(result.lines.length,0);assert.equal(result.stats.truncated,true);assert.ok(result.warnings.some(s=>/omitted/.test(s)));});
test('net partition and schematic exclusion preserve saved input',()=>{const a=pad(0,0),b=pad(10,0),sources=[net([a]),{...net([b]),id:'net:2'},{...net([a,b]),kind:'schematic'}],before=JSON.stringify(sources);assert.equal(build(sources).lines.length,0);assert.equal(JSON.stringify(sources),before);});

test('repeated pad numbers at different positions do not bridge layers',()=>{const p=[pad(0,0,'F.Cu',{uuid:'fp',ownerUuid:'fp',name:'1',padType:'thru_hole'}),pad(10,0,'B.Cu',{uuid:'fp',ownerUuid:'fp',name:'1',padType:'thru_hole'})];assert.equal(build([net(p)]).lines.length,1);});

test('Kicad packed zone fill suppresses plane airwires but leaves pads inside cutouts disconnected',()=>{
 const zone={kind:'zone',layer:'F.Cu',zoneCoordinates:new Float64Array([
  -3,-3,14,-3,14,8,-3,8,-3,-3, 4,-2,4,4,9,4,9,-2,4,-2,-3,-3
 ])};
 const result=build([net([pad(0,0),pad(12,0),pad(6,1),zone])]);
 assert.equal(result.lines.length,1);
 assert.equal(result.stats.islands,2);
 assert.ok(result.lines.some(({a,b})=>a.x===6||b.x===6));
});
test('routed arcs and full trace widths join pads without requiring centerline contact',()=>{
 const arc={kind:'arc',type:'arc',layer:'F.Cu',start:{x:0,y:0},mid:{x:5,y:5},end:{x:10,y:0},savedTrackWidthMm:.6};
 assert.equal(build([net([pad(0,0),pad(10,.38,'F.Cu',{r:.1}),arc])]).lines.length,0);
 const route=track({x:0,y:0},{x:10,y:0});
 assert.equal(build([net([pad(0,0),pad(10,.21,'F.Cu',{r:.1}),route])]).lines.length,0);
});
test('only the island lacking a route gets a wire even with UUID-free copper and dangling stubs',()=>{
 const code='name:Signal',route={...track({x:0,y:0},{x:10,y:0}),netCode:code};
 const stub={...track({x:0,y:3},{x:10,y:3}),netCode:code};
 const board={...net([pad(0,0),pad(10,0),pad(20,0)]),code};
 const {lines}=build([board],{primitives:[route,stub]});
 assert.equal(lines.length,1);
 assert.ok(lines[0].a.x===20||lines[0].b.x===20);
});
