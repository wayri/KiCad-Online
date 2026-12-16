const test=require('node:test'),assert=require('node:assert/strict');
const {screenProduction}=require('../project-analytics.js');
const {board}=require('../bom-analytics.js');
const stackup={layers:[{layer:'F.Cu'}]};
function saved(body){
  const pcb=board('(kicad_pcb (gr_rect(start 10 10)(end 40 30)(layer "Edge.Cuts")) '+body+')');
  return {...pcb,placementCount:pcb.placementCandidates.length,unfilledZoneCount:pcb.zones.filter(zone=>zone.missingSavedFill).length};
}
const labels=rows=>rows.map(row=>row[0]);

test('Fast DFM checks saved widths, via geometry and missing fill with report anchors',()=>{
  const pcb=saved('(via micro(size 0.31)(drill 0.15))(via(size 0.2)(drill 0.2))'+
    '(segment(start 0 0)(end 1 1)(width 0.09)(layer "F.Cu")(net "SDA"))'+
    '(zone(layer "F.Cu")(polygon(pts(xy 0 0)(xy 1 0)(xy 1 1))))');
  const {dfm}=screenProduction({board:pcb});
  assert.deepEqual(labels(dfm),['Small drill','Narrow via ring','Via dimensions','Special vias','Fine trace','Missing saved fill','Stackup unavailable']);
  assert.match(dfm.find(row=>row[0]==='Fine trace')[1],/F\.Cu.*SDA/);
  assert.equal(dfm.find(row=>row[0]==='Missing saved fill')[3],'#unfilled-zones');
});

test('Fast DFM uses strict thresholds and tolerates floating point ring subtraction',()=>{
  const pcb=saved('(via(size 0.5)(drill 0.3))(via(size 0.4)(drill 0.2))'+
    '(segment(start 0 0)(end 1 1)(width 0.1)(layer "F.Cu"))');
  assert.deepEqual(screenProduction({board:pcb,stackup}),{dfm:[],dfa:[]});
  assert.deepEqual(screenProduction({}),{dfm:[],dfa:[]});
});

test('Fast DFA flags both faces, plated holes and origins, ignoring NPTH for soldering',()=>{
  const parts='(footprint "a"(layer "F.Cu")(at 0 0)(property "Reference" "R1")(pad "1" smd rect))'+
    '(footprint "b"(layer "B.Cu")(at 20 20)(pad "1" smd rect))'+
    '(footprint "c"(layer "B.Cu")(at 25 25)(pad "1" thru_hole circle(drill 1)))';
  const {dfa}=screenProduction({board:saved(parts)});
  assert.deepEqual(labels(dfa),['Two-sided SMT','Mixed pad types','Footprint origins']);
  assert.match(dfa[2][1],/R1/);
  assert.equal(dfa[2][3],'#placement-candidates');
  assert.deepEqual(labels(screenProduction({board:saved(parts.replace('thru_hole','np_thru_hole'))}).dfa),['Two-sided SMT','Footprint origins']);
});

test('Fast DFA checks available variant groups without a board and skips DNP fields',()=>{
  const bom={dnp:1,excluded:2,groups:[{populated:false,value:'',footprint:''}]};
  assert.deepEqual(labels(screenProduction({bom}).dfa),['Population exceptions']);
  bom.groups.push({populated:true,value:'R',footprint:' '});
  assert.deepEqual(labels(screenProduction({bom}).dfa),['Population exceptions','Incomplete fitted groups']);
});
