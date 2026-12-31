const test=require('node:test');
const assert=require('node:assert/strict');
const {compare}=require('../odb-compare.js');
const odb=require('../odb-reader.js');
const job=(body,components=[],path='pcb/f.cu')=>({
 layers:[{path,model:odb.build('UNITS=MM\n$0 r300\n'+body,path,{role:'signal'})}],components
});
const line='L 1 -2 3 -4 0 P 0';
const component={ref:'R1',x:1,y:2,side:'top',rotation:90};

test('saved PCB and ODB++ use common board coordinates, opposite angles and export rounding ties',()=>{
 const board=`(kicad_pcb
  (footprint "R" (at 1 2 -90) (layer "F.Cu") (property "Reference" "R1"))
  (segment (start 90.615 85.09) (end 90.616 85.027999) (width 0.3) (layer "F.Cu")))`;
 const head=job('L 90.62 -85.03 90.61 -85.09 0 P 0\nP 2 -2 0 P 0 0',[component]);
 assert.match(compare(board,head).summary,/2 matched · 0 added · 0 removed/);
 const moved=compare(board,{...head,components:[{...component,x:9,side:'bottom'}]});
 assert.deepEqual(moved.markers,[{kind:'modified',x:9,y:2,from:{x:1,y:2},label:'R1 · position, side'}]);
 assert.throws(()=>compare('(kicad_sch)',head),/KiCad PCB/);
});

test('feature comparison respects multiplicity, polarity, layer and width, ignoring record order and direction',()=>{
 const a=job(line+'\n'+line+'\nP 4 -5 0 P 0 0');
 const b=job('P 4 -5 0 P 0 0\nL 3 -4 1 -2 0 P 0',[],'other/F.Cu');
 assert.deepEqual(compare(a,b).markers,[{kind:'removed',label:'f.cu · line',x:2,y:3}]);
 for(const other of [job(line.replace(' P ',' N ')),job(line,[],'pcb/b.cu'),job('$1 r350\nL 1 -2 3 -4 1 P 0')]){
  assert.match(compare(job(line),other).summary,/1 added · 1 removed/);
 }
});

test('changed holes in surfaces are detected and duplicate references are skipped',()=>{
 const body='S P 0\nOB 0 0 I\nOS 10 0\nOS 10 10\nOE\nOB 3 1 H\nOS 4 1\nOS 4 2\nOE\nSE';
 const diff=compare(job(body,[component,component]),job(body.replace('4 2','4 3'),[component]));
 assert.match(diff.summary,/1 added · 1 removed/);
 assert.ok(diff.notes.some(n=>n.includes('duplicate')));
});

test('unavailable records do not imply deleted components and marker limit preserves counts',()=>{
 const diff=compare(job('',[component]),job((line+'\n').repeat(601)));
 assert.equal(diff.markers.length,500);
 assert.match(diff.summary,/601 added · 0 removed/);
 assert.ok(diff.notes.some(n=>n.includes('500 of 601')));
 assert.match(compare('(kicad_pcb)',job('')).summary,/No comparable/);
});

test('first trace added to a declared but empty copper layer is visible',()=>{
 const board='(kicad_pcb (layers (0 "F.Cu" signal)))';
 assert.match(compare(board,job(line)).summary,/1 added/);
});
