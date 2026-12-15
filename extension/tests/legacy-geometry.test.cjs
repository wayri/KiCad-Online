const test=require('node:test'),assert=require('node:assert/strict');
const diff=require('../design-diff.js'),sch=require('../schematic-renderer.js');
const parse=body=>diff.parse('EESchema Schematic File Version 2\n'+body+'\n$EndSCHEMATC\n');

// Landmarks checked against KiCad CLI 10.0.6 SVG for Ttl/vna 7f11b07 and Ttl/vna2 2cf0efb.
test('legacy sheet name and filename occupy opposite edges and retain the path',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures/legacy-vna2/vna2.sch'),'utf8');
 const fields=sch.build(diff.parse(source)).primitives.filter(p=>p.kind==='sheet-property'&&p.uuid==='562E7B12');
 assert.deepEqual(fields.map(p=>[p.text,p.x,p.y,p.align,p.baseline]),[
  ['transmitter',39.37,20.32,'left','bottom'],['transmitter.sch',39.37,53.34,'left','top']
 ]);
});

test('legacy connectors and local labels use their own spin conventions',()=>{
 const drawing=sch.build(parse(`Text HLabel 3850 3200 0 60 Input ~ 0
CLK
Text HLabel 9200 1850 2 60 Output ~ 0
RF_OUT_P
Text HLabel 5500 1450 1 60 Input ~ 0
3V3
Text GLabel 6100 3750 0 60 Input ~ 0
3V3A_RX
Text GLabel 9300 3550 2 60 Output ~ 0
3V3A_RX
Text Label 6450 3850 0 60 ~ 0
RF_OUT_P
Text Label 8850 1850 2 60 ~ 0
RF_OUT_P`));
 const texts=kind=>drawing.primitives.filter(p=>p.kind===kind&&p.type==='text');
 const [clk,rf,power]=texts('hierarchical_label');
 assert.ok(Math.abs(clk.x-96.0374)<0.05&&clk.align==='right');
 assert.ok(Math.abs(rf.x-235.4326)<0.05&&rf.align==='left');
 assert.ok(power.y<power.connectPoint.y&&power.angle===-90);
 const [input,output]=texts('global_label');
 assert.ok(input.x<input.connectPoint.x&&output.x>output.connectPoint.x);
 assert.deepEqual(texts('label').map(p=>[p.align,p.baseline]),[['left','bottom'],['right','bottom']]);
});

test('legacy bus entries retain signed endpoints and graphical notes stay out of wires',()=>{
 const ast=parse(`Entry Wire Line
 5650 5700 5750 5600
Wire Notes Line
 5650 5700 5650 5800
Wire Bus Line
 5650 5600 5650 5800`);
 assert.deepEqual(ast.filter(n=>Array.isArray(n)&&['bus_entry','polyline','wire','bus'].includes(n[0])).map(n=>n[0]),['bus_entry','polyline','bus']);
 const entry=sch.build(ast).primitives.find(p=>p.kind==='bus_entry');
 assert.deepEqual(entry.points.map(p=>[+p.x.toFixed(4),+p.y.toFixed(4)]),[[143.51,144.78],[146.05,142.24]]);
 assert.throws(()=>parse('Entry Wire Line\n 0 0 bad 1'),/coordinate/);
});

// KiCad 5.1.12 demos/ecc83/ecc83-pp.sch and its cache, e4df76d.
test('a hidden legacy library value does not hide the connector body or pin',()=>{
 const source=`EESchema Schematic File Version 4
$Comp
L ecc83_schlib:CONN_1 P5
U 1 1 54A5890A
P 6250 7000
F 0 "P5" H 6330 7000 40 0000 L CNN
F 1 "CONN_1" H 6250 7055 30 0001 C CNN
1 0 0 -1
$EndComp
$EndSCHEMATC`;
 const cache=`EESchema-LIBRARY Version 2.4
DEF ~ecc83_schlib:CONN_1 P 0 30 N N 1 F N
DRAW
C 0 0 31 0 1 0 N
X 1 1 -150 0 100 R 60 60 1 1 P
ENDDRAW
ENDDEF`;
 const {primitives,warnings}=sch.build(diff.parse(source,{libraries:[cache]}));
 assert.ok(!warnings.some(w=>w.includes('CONN_1')));
 assert.ok(primitives.some(p=>p.type==='circle'&&p.reference==='P5'));
 const pin=primitives.find(p=>p.kind==='pin'&&p.reference==='P5');
 assert.ok(Math.abs(pin.connectPoint.x-154.94)<1e-8&&Math.abs(pin.connectPoint.y-177.8)<1e-8);
 assert.ok(!primitives.some(p=>p.text==='CONN_1'));
});
