const test=require('node:test'),assert=require('node:assert/strict');
const data=require('../analysis-data.js');

test('CSV rejects oversized rows during tokenization, including blank delimiter floods',()=>{
 assert.throws(()=>data.delimited(','.repeat(258),','),/columns/);
 assert.throws(()=>data.delimited('header\n'+Array(257).fill('value').join(','),','),/columns/);
 assert.throws(()=>data.delimited('x\n'.repeat(200000)+'x',','),/rows/);
});

test('sparse JSON tables cannot expand tiny records beyond the aggregate cell budget',()=>{
 const columns=Object.fromEntries(Array.from({length:128},(_,i)=>['c'+i,i]));
 const sparse=[columns,...Array.from({length:32000},()=>({}))];
 assert.throws(()=>data.parse('sparse.json',JSON.stringify(sparse)),/cells/);
 const half=[columns,...Array.from({length:16000},()=>({}))];
 assert.throws(()=>data.parse('aggregate.json',JSON.stringify({first:half,second:half})),/cells/);
});
test('KiCad exported semicolon CSV retains trace names, units, and event timestamps',()=>{
 const r=data.parse('transient.csv','time;V(out);\r\n0;0;\r\n1e-6;0.25;\r\n1e-6;0.5;\r\n');
 assert.deepEqual(r.tables[0].columns,['time','V(out)']);assert.deepEqual(r.plots[0].series[0].points.map(p=>p.x),[0,1e-6,1e-6]);
});
test('CSV quoted text stays inert, malformed rows are rejected',()=>{
 const r=data.parse('mechanical.csv','id,summary,severity\n1,"<script>x()</script>, quoted",warning\n');assert.equal(r.tables[0].rows[0][1],'<script>x()</script>, quoted');assert.equal(r.plots.length,0);
 assert.throws(()=>data.parse('bad.csv','x,y\n1,2,3'),/column counts/);assert.throws(()=>data.parse('bad.csv','x,y\n"1,2'),/quoted/);
});
test('JSON workbook accepts comments and preserves tabs but never invents samples',()=>{
 const r=data.parse('test.wbk','{ "version":7, // saved settings\n "tabs":[{"commands":[".tran 1n 1u"],"traces":[{"signal":"V(out)","color":"#aabbcc"}]}]}');
 assert.equal(r.plots.length,0);assert.ok(r.fields.some(f=>f.value==='.tran 1n 1u'));assert.match(r.warnings.join(),/not waveform samples/);
});
test('legacy workbook displays commands and signals and rejects truncation',()=>{
 const r=data.parse('old.wbk','version 5\n1\n9\n.tran 1n 1u\n1\n1\nV(out)\nrgb(0,0,255)\n1\nMAX V(out)\n%.2f\n0\n.tran 1n 1u\n');
 assert.ok(r.fields.some(f=>f.value==='V(out)'));assert.equal(r.plots.length,0);assert.throws(()=>data.parse('broken.wbk','version 5\n1\n9'),/Incomplete/);
});
test('ASCII SPICE parses samples and requires original bytes for binary',()=>{
 const head='Title: Test\nFlags: real\nNo. Variables: 2\nNo. Points: 2\nVariables:\n0 time time\n1 v(out) voltage\nValues:\n';
 const r=data.parse('wave.raw',head+'0 0\n0.5\n1 1e-6\n1\n');assert.equal(r.plots[0].series[0].points[1].y,1);
 const complex=data.parse('ac.raw',head.replace('real','complex')+'0 1,0\n2,3\n1 10,0\n4,5\n');assert.equal(complex.plots[0].series.length,2);
 assert.throws(()=>data.parse('bad.raw',head.replace('Values:','Binary:')+'junk'),/Binary/);assert.throws(()=>data.parse('bad.raw',head+'0 0\n.5'),/Incomplete/);
});
test('WayriCAD PI fields validate saved mesh indices and retain disconnected gaps',()=>{
 const value={mesh:{points_mm:[[0,0,0],[1,0,0],[0,1,0]],triangles:[[0,1,2]]},result:{potential_V:[1,null,2],cell_power_W:[.1],cell_J_A_mm2:[[3,4]]}};
 const r=data.parse('pi-report.json',JSON.stringify(value));assert.equal(r.plots.filter(p=>p.type==='mesh-field').length,3);assert.deepEqual(r.plots[0].values,[1,null,2]);assert.equal(r.plots[2].values[0],5);
 value.mesh.triangles=[[0,1,30]];assert.equal(data.parse('pi.json',JSON.stringify(value)).plots.length,0);
});
test('WayriCAD thermal distinguishes illustrative and physical field with null cells',()=>{
 const field={x_centers_mm:[0,1],y_centers_mm:[0],values_c:[[25,null]]};const r=data.parse('thermal-report.json',JSON.stringify({board_thermal_view:{field},thermal_network:{board_field:field}}));
 assert.equal(r.plots.length,2);assert.match(r.plots[0].title,/Illustrative/);assert.equal(r.plots[1].values[0][1],null);assert.equal(r.plots[1].unit,'°C');
});
test('QuickSI eye, PI and thermal transient preserve units and missing samples',()=>{
 const r=data.parse('sim-report.json',JSON.stringify({eye:{schema:'wayricad.illustrative-eye/v1',time_ui:[0,1],traces_v:[[0,.5]]},transient:{times_s:[0,1,1],source_voltage_V:[1,null,2],components:[{reference:'U1',temperature_c:[25,30,35]}]}}));
 assert.ok(r.plots.some(p=>p.title==='Illustrative eye diagram'));assert.ok(r.plots.some(p=>p.xLabel==='Time (s)'&&p.series[0].points.some(p=>Number.isNaN(p.y))));assert.ok(r.plots.some(p=>p.title.includes('U1')));
});
test('mechanical meshes remain in saved scene coordinates with bounded valid faces',()=>{
 const r=data.parse('mechanical-report.json',JSON.stringify({bodies:[{name:'Case',mesh:{vertices:[[0,0,0],[1,0,0],[0,1,0]],faces:[[0,1,2]]}}],findings:[{severity:'warning',summary:'Gap'}],source_sha256:'hash'}));assert.equal(r.plots[0].type,'mechanical');assert.ok(r.tables.some(t=>t.title==='findings'));assert.ok(r.fields.some(f=>f.path==='source_sha256'));
});
test('HTML is kept as inert source, arbitrary report schemas retain searchable metadata',()=>{
 const r=data.parse('thermal.html','<script>fetch("https://evil.invalid")</script><table><tr><td>25°C</td></tr></table>');assert.ok(r.html.includes('<script>'));assert.equal(r.plots.length,0);assert.match(r.warnings[0],/never executed/);
 const report=data.parse('heater.json','{"schema":"unknown/v1","assumptions":{"airflow":"still"},"temperature_max_c":80}');assert.ok(report.fields.some(f=>f.path==='assumptions.airflow'&&f.value==='still'));assert.equal(report.plots.length,0);
});
test('analysis adapters preserve SI bases, complete eye contexts and malformed metadata',()=>{
 assert.equal(data.numeric('1e309'),null);
 const traces=Array.from({length:127},(_,i)=>[i,i+1]);
 const r=data.parse('report.json',JSON.stringify({path:{segments:[null,{length_mm:2,impedance_ohm:45},{length_mm:3,screening_z0_ohm:60}]},eye:{time_ui:[0,1],traces_v:traces},samples:[null,{frequency_Hz:1,v:2}],bodies:[null],status:'saved'}));
 assert.equal(r.plots.find(p=>p.title==='Illustrative eye diagram').series.length,127);
 const route=r.plots.find(p=>p.title==='Saved route impedance');assert.equal(route.series.length,2);assert.equal(route.series[0].points[1].y,45);assert.ok(Number.isNaN(route.series[0].points[2].y));assert.equal(route.series[1].points[2].y,60);
 assert.ok(r.fields.some(f=>f.path==='status'));
 const field=data.parse('thermal.json',JSON.stringify({x_centers_mm:['1'],y_centers_mm:['2'],values_c:[['25']]})).plots[0];assert.deepEqual(field.x,[1]);assert.deepEqual(field.y,[2]);assert.deepEqual(field.values,[[25]]);
});


test('saved HTML extracts text and table data without a DOM or executable resource sink',()=>{
 const r=data.parse('report.html','<h1>Thermal &amp; PI</h1><script>fetch("https://evil.invalid")</script><iframe><table><tr><td>evil</td></tr></table></iframe><table><caption>Results</caption><tr><th>Net</th><th>T (&deg;C)</th></tr><tr><td onclick="evil()">&lt;img src=x&gt;</td><td>25&#xB0;</td></tr></table>');
 assert.equal(r.fields[0].value,'Thermal & PI Results Net T (°C) <img src=x> 25°');
 assert.deepEqual(r.tables,[{title:'Results',columns:['Net','T (°C)'],rows:[['<img src=x>','25°']]}]);
 assert.equal(r.fields[0].value.includes('fetch'),false);assert.equal(r.fields[0].value.includes('evil'),false);
 const malformed=data.htmlReport('<table><tr><th>A<th>B<tr><td>1<td>2');
 assert.deepEqual(malformed.tables[0],{title:'Report table 1',columns:['A','B'],rows:[['1','2']]});
 assert.equal(data.htmlReport('<'+'a-'.repeat(64000)).text.length,100000);
 assert.throws(()=>data.htmlReport('<'+'a-'.repeat(64000)+'>'),/tag is too long/);
 assert.throws(()=>data.htmlReport('<br>'.repeat(250001)),/complex/);
 assert.throws(()=>data.htmlReport('<table>'.repeat(129)),/nesting/);
 const text=data.htmlReport('&#0; &#xD800; &#x110000; &unknown;');assert.equal(text.text,'\ufffd \ufffd \ufffd &unknown;');
});

function binaryRaw(flags, samples, ltspice=false){
 const complex=flags.includes('complex'),fast=flags.includes('fastaccess');
 const header=['Title: RC test','Plotname: '+(complex?'AC Analysis':'Transient Analysis'),'Flags: '+flags,'No. Variables: 2',
  'No. Points: '+samples.length,...(ltspice?['Command: Linear Technology Corporation LTspice']:[]),'Variables:',
  complex?'0 frequency frequency':'0 time time','1 V(OUT) voltage','Binary:',''].join('\r\n');
 const width=complex?16:ltspice?4:8,xWidth=complex?16:8,bytes=Buffer.alloc((xWidth+width)*samples.length);
 samples.forEach(([x,y,imaginary=0],i)=>{
  const xOffset=fast?i*xWidth:i*(xWidth+width),yOffset=fast?xWidth*samples.length+i*width:xOffset+xWidth;
  bytes.writeDoubleLE(x,xOffset);
  if(width===4)bytes.writeFloatLE(y,yOffset);else bytes.writeDoubleLE(y,yOffset);
  if(complex)bytes.writeDoubleLE(imaginary,yOffset+8);
 });
 return Buffer.concat([Buffer.from(header,ltspice?'utf16le':'utf8'),bytes]);
}
test('LTspice UTF-16 binary and Fast Access read identical saved samples',()=>{
 const read=flags=>data.parse('RC.raw',binaryRaw(flags,[[0,0],[-1e-6,.5],[2e-6,1]],true));
 const ordinary=read('real forward'),fast=read('real forward fastaccess');
 assert.equal(ordinary.family,'spice');
 assert.deepEqual(ordinary.tables[0].rows,[[0,0],[1e-6,.5],[2e-6,1]]);
 assert.deepEqual(fast.tables,ordinary.tables);
});
test('SPICE binary supports real doubles and saved AC components, and rejects truncation',()=>{
 const bytes=binaryRaw('real',[[0,.25],[1,.75]]);
 assert.deepEqual(data.parse('ngspice.raw',bytes).tables[0].rows,[[0,.25],[1,.75]]);
 assert.throws(()=>data.parse('truncated.raw',bytes.subarray(0,-8)),/Incomplete binary SPICE payload/);
 const ac=data.parse('ltspice.raw',binaryRaw('complex forward log',[[10,1,-.5],[100,.5,-1]],true));
 assert.deepEqual(ac.plots[0].series.map(s=>[s.signal.component,s.points[1].y]),[['real',.5],['imaginary',-1]]);
});
test('circuit source stays inert and Xyce print data uses the physical axis',()=>{
 const sch=data.parse('RC.asc',Buffer.from('Version 4\nSHEET 1 880 680\nTEXT 100 50 Left 2 !.tran 1m\n','utf16le'));
 assert.equal(sch.fields[0].value,'.tran 1m');
 assert.equal(sch.plots.length,0);
 const net=data.parse('RC.cir','RC test\n.include model.lib\n.tran 1m\n.end\n');
 assert.deepEqual(net.fields.map(f=>f.value),['.include model.lib','.tran 1m']);
 assert.equal(net.plots.length,0);
 const print=data.parse('RC.prn','Index TIME V(OUT)\n0 0 .25\n1 .001 .75\nEnd of Xyce(TM) Simulation\n');
 assert.deepEqual(print.plots[0].series[0].points,[{x:0,y:.25},{x:.001,y:.75}]);
});
