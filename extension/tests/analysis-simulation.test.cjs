const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const data=require('../analysis-data.js'),simulation=require('../analysis-simulation.js');
const fixture=name=>fs.readFileSync(path.join(__dirname,'fixtures/simulation',name),'utf8');

test('saved complex traces preserve source, units and both numerical components',()=>{
 const report=data.parse('results/ac.raw',fixture('saved-ac.raw'));
 assert.equal(report.path,'results/ac.raw');assert.equal(report.plots[0].title,'AC Analysis');
 assert.equal(report.plots[0].series.length,4);
 const matches=simulation.match(report,{qualifiedNetName:'/filter/out'});assert.equal(matches.length,2);
 assert.deepEqual(matches.map(m=>m.series.signal.component),['real','imaginary']);
 assert.deepEqual(matches.map(m=>m.series.points[1].y),[.5,-.5]);
 assert.equal(matches[0].series.signal.unit,'V');assert.equal(report.plots[0].series[2].signal.unit,'A');
 assert.ok(report.fields.some(f=>f.path==='Date'&&f.value==='2026-10-28'));
 assert.ok(report.fields.some(f=>f.path==='Title'&&f.value.includes('not solver output')));
});

test('native CSV run suffix retains exact net identity and event timestamps',()=>{
 const report=data.parse('results/transient.csv',fixture('saved-transient.csv'));
 const matches=simulation.match(report,{qualifiedNetName:'/filter/out'});assert.equal(matches.length,1);
 assert.equal(matches[0].series.signal.run,'1');assert.equal(matches[0].series.signal.expression,'V(/filter/out)1');
 assert.deepEqual(matches[0].series.points.map(p=>p.x),[0,1e-6,1e-6,2e-6]);
 for(const selection of [{netName:'out'},{netName:'/filter/out',sourcePath:'filter.kicad_sch'},{qualifiedNetName:'/Filter/out'},{qualifiedNetName:'out'},{qualifiedNetName:'/unrelated/out'}])assert.deepEqual(simulation.match(report,selection),[]);
 assert.equal(simulation.catalogue(report).length,2); // Current through V1 is not a net voltage.
});

test('explicit source binding cannot cross into another sheet',()=>{
 const report=data.parse('x.csv','time;V(out)\n0;1');report.plots[0].series[0].signal.sourcePath='first.kicad_sch';
 assert.equal(simulation.match(report,{netName:'out',sourcePath:'first.kicad_sch'}).length,1);
 assert.deepEqual(simulation.match(report,{netName:'out',sourcePath:'second.kicad_sch',qualifiedNetName:'out'}),[]);
});

test('expressions, differential voltages and arbitrary labels are never single-net links',()=>{
 const report=data.parse('signals.csv','time;V(out,in);V(out)+V(in);output;I(V1);V(out) [dB]\n0;1;2;3;4;5');
 assert.equal(simulation.catalogue(report).length,0);
});

test('raw rejects ambiguous layouts and malformed indices without inventing samples',()=>{
 const raw=fixture('saved-ac.raw');
 for(const [from,to,pattern]of [
  ['1 v(/filter/out)','9 v(/filter/out)',/index/],
  ['2 i(v1) current','2 v(/filter/out) current',/duplicate/],
  ['Flags: complex','Flags: complex unpadded',/flags/],
  ['No. Points: 3','No. Points: 3junk',/dimensions/],
  ['No. Points: 3','No. Points: 200001',/dimensions/],
  ['No. Variables: 3','No. Variables: 256\nNo. Variables: 3',/duplicate/],
  ['0 10,0','0 10,2',/sweep axes/],
  ['1 v(/filter/out) voltage','1 v(/filter/out) voltage dims=2',/dimensions/],
  ['0.005,0.006','NaN,0.006',/sample value/],
  ['Values:','Binary:',/Binary/]
 ])assert.throws(()=>data.parse('bad.raw',raw.replace(from,to)),pattern);
 const multiple=data.parse('multiple.raw',raw+'\n'+raw.replace('AC Analysis','Second AC Analysis'));
 assert.deepEqual(multiple.plots.map(plot=>plot.title),['AC Analysis','Second AC Analysis']);
 assert.throws(()=>data.parse('multiple.raw',raw+'\n'+raw.replace('No. Points: 3','No. Points: 4')),/SPICE/);
 const budget=raw.replace('No. Variables: 3','No. Variables: 11').replace('No. Points: 3','No. Points: 200000');
 assert.throws(()=>data.parse('oversized.raw',budget),/dimensions/); // 4.4m real/imag cells, before allocating rows.
});

test('saved QSPICE binary AC uses a real frequency axis and preserves complex trace samples',()=>{
 const header='Title: QSPICE fixture\nCommand: QSPICE\nPlotname: AC Analysis\nFlags: complex\nNo. Variables: 2\nNo. Points: 2\nVariables:\n0 frequency frequency\n1 V(out) voltage\nBinary:\n';
 const samples=Buffer.alloc(48);
 [10,.25,.5,100,.5,-.75].forEach((value,index)=>samples.writeDoubleLE(value,index*8));
 const report=data.parse('test.qraw',Buffer.concat([Buffer.from(header),samples]));
 assert.equal(report.family,'spice');
 assert.deepEqual(report.plots[0].series.map(series=>series.points),[[{x:10,y:.25},{x:100,y:.5}],[{x:10,y:.5},{x:100,y:-.75}]]);
 assert.equal(data.parse('source.qsch',Buffer.from([255,216,255,219,171,...Buffer.from('schematic\n')])).kind,'QSPICE schematic source');
});

test('saved ngspice binary analyses retain each plot boundary',()=>{
 const block=(title,axis,x,y)=>{
  const header='Title: test\nPlotname: '+title+'\nFlags: real\nNo. Variables: 2\nNo. Points: 1\nVariables:\n0 '+axis+' '+axis+'\n1 v(out) voltage\nBinary:\n';
  const values=Buffer.alloc(16);values.writeDoubleLE(x);values.writeDoubleLE(y,8);
  return Buffer.concat([Buffer.from(header),values]);
 };
 const a=block('Transient Analysis','time',0,1),b=block('DC sweep','voltage',12,8);
 const report=data.parse('multiple.raw',Buffer.concat([a,b]));
 assert.deepEqual(report.plots.map(plot=>plot.series[0].points[0]),[{x:0,y:1},{x:12,y:8}]);
 assert.throws(()=>data.parse('multiple.raw',Buffer.concat([a,b.subarray(0,-1)])),/Incomplete/);
});

test('schematic hover reads the selected saved sweep and safely matches bare root signals',()=>{
 const report=data.parse('saved.csv','time,V(OUT)\n0,1\n1,2\n0,3\n1,4\n');
 report.probeCursor={x:1,sweep:1};
 const matches=simulation.match(report,{netName:'OUT',qualifiedNetName:'/OUT'});
 assert.equal(matches.length,1);
 assert.deepEqual(simulation.cursorSample(matches[0]),{x:1,y:4});
 assert.equal(simulation.cursorSample({...matches[0],cursor:{x:1,sweep:null}}),null);
 assert.deepEqual(simulation.match(report,{netName:'OUT',qualifiedNetName:'/child/OUT'}),[]);
});

test('all declared raw signals are visible beyond generic table preview limit',()=>{
 const count=70,raw='Title: many\nFlags: real\nNo. Variables: '+count+'\nNo. Points: 1\nVariables:\n'+Array.from({length:count},(_,i)=>i+' '+(i?'v(/n'+i+') voltage':'time time')).join('\n')+'\nValues:\n0 0\n'+'1\n'.repeat(count-1);
 const report=data.parse('many.raw',raw);assert.equal(report.plots[0].series.length,69);assert.equal(simulation.match(report,{qualifiedNetName:'/n69'}).length,1);
});

test('workbook cannot masquerade as numerical result through generic JSON axes',()=>{
 const report=data.parse('settings.wbk',JSON.stringify({version:6,tabs:[],x:[0,1],y:[2,3]}));assert.equal(report.plots.length,0);assert.match(report.warnings.join(),/not waveform samples/);
});

test('raw budgets bound header expansion and tolerate blank separators without row allocation',()=>{
 const raw=fixture('saved-ac.raw');assert.throws(()=>data.parse('huge-header.raw','Title: '+'x'.repeat(1024*1024)+'\n'+raw),/metadata budget/);
 const report=data.parse('blank-lines.raw',raw.replace('Values:\n','Values:\n'+'\n'.repeat(250000)));assert.equal(report.plots[0].series[0].points.length,3);
});

test('saved declared quantities take precedence over suggestive raw variable spelling',()=>{
 const report=data.parse('typed.raw',fixture('saved-ac.raw').replace('v(/filter/out) voltage','v(/filter/out) current'));
 assert.equal(simulation.catalogue(report).length,0);assert.equal(report.plots[0].series[0].signal.unit,'A');
});

test('CSV exports retain selectable signals beyond the first 64 columns',()=>{
 const names=Array.from({length:69},(_,i)=>'V(/n'+i+')'),report=data.parse('many.csv','time;'+names.join(';')+'\n0;'+'1;'.repeat(68)+'1');
 assert.equal(report.plots[0].series.length,69);assert.equal(simulation.match(report,{qualifiedNetName:'/n68'}).length,1);
});

function libraryDocument(){
 const all=(node,predicate)=>node.children.flatMap(child=>[...(predicate(child)?[child]:[]),...all(child,predicate)]);
 const createElement=tag=>({
  tag,children:[],attributes:{},value:'',className:'',textContent:'',
  append(...children){for(const child of children){child.parent=this;this.children.push(child);}},
  replaceChildren(){this.children=[];},
  setAttribute(name,value){this.attributes[name]=value;},
  remove(){this.parent.children=this.parent.children.filter(child=>child!==this);},
  getContext(){return {beginPath(){},moveTo(){},lineTo(){},stroke(){}};},
  focus(){this.focused=true;}
 });
 return {document:{createElement},all};
}

test('project simulation file listing includes QSPICE source and saved waveforms once',()=>{
 const files=['design.kicad_sch','sim/power.qsch','sim/power.qraw','sim/power.qraw','sim/metadata.json'];
 const entries=simulation.libraryEntries({files:files.map(path=>({path}))},data.family);
 assert.deepEqual(entries.map(({path,kind})=>[path,kind]),[
  ['sim/power.qraw','Waveform'],
  ['sim/power.qsch','SPICE source']
 ]);
});

test('inline library excludes metadata and separates report, overlay and hover actions',async()=>{
 const {document,all}=libraryDocument(),container=document.createElement('main');
 const files=['quickpi/package.json','reports/design.json','sim/metadata.json','sim/Encoder.wbk','sim/ac.raw','field.pocket-kivi.json','unclassified.csv'];
 const opened=[],linked=[],located=[];let local=0;
 const signal={series:{name:'V(out)'},plot:{title:'Transient'}};
 const library=simulation.openLibrary({document,container,loadInventory:async()=>({files:files.map(path=>({path})),snapshotRef:'revision'}),classify:data.family,
  openReport:(...args)=>opened.push(args),linkReport:(...args)=>{linked.push(args);return [signal];},locateSignal:value=>located.push(value),openLocal:()=>{local++;}
 });
 await new Promise(setImmediate);
 const titles=all(library,node=>node.className==='saved-report-open');
 assert.deepEqual(titles.map(node=>node.title),['sim/Encoder.wbk','sim/ac.raw','field.pocket-kivi.json','unclassified.csv']);
 assert.equal(titles[0].children[1].textContent,'Workbook');
 assert.equal(opened.length,0);
 await titles[0].onclick();
 assert.deepEqual(opened,[['sim/Encoder.wbk','revision',undefined]]);
 assert.equal(container.children.length,1);
 const overlay=all(library,node=>node.textContent==='Explore 3D overlay')[0];
 await overlay.onclick();
 assert.deepEqual(opened.at(-1),['field.pocket-kivi.json','revision','3d']);
 const trace=titles[1].parent;
 await all(trace,node=>node.textContent==='Link hover probes')[0].onclick();
 assert.deepEqual(linked,[['sim/ac.raw','revision']]);
 const select=all(library,node=>node.tag==='select')[0];select.value='0';select.onchange();
 assert.deepEqual(located,[signal]);
 all(library,node=>node.textContent==='Open local files')[0].onclick();
 assert.equal(local,1);
 library.close();
 assert.equal(container.children.length,0);
});

test('cards load real previews only for visible entries and cap concurrent and total requests',async t=>{
 const original=globalThis.IntersectionObserver;
 let observer;
 globalThis.IntersectionObserver=class{
  constructor(callback){this.callback=callback;this.observed=new Set();observer=this;}
  observe(node){this.observed.add(node);}
  unobserve(node){this.observed.delete(node);}
  disconnect(){this.observed.clear();}
  show(targets){this.callback(targets.map(target=>({target,isIntersecting:true})));}
 };
 t.after(()=>{if(original)globalThis.IntersectionObserver=original;else delete globalThis.IntersectionObserver;});
 const {document,all}=libraryDocument(),container=document.createElement('main');
 const paths=Array.from({length:30},(_,index)=>'sim/run'+String(index).padStart(2,'0')+'.raw');
 const requests=[],pending=[];
 const library=simulation.openLibrary({document,container,classify:data.family,openReport(){},
  loadInventory:()=>({files:paths.map(path=>({path})),snapshotRef:'commit'}),
  loadPreview:(...args)=>new Promise(resolve=>{requests.push(args);pending.push(resolve);})
 });
 await new Promise(setImmediate);
 assert.equal(requests.length,0);
 const cards=[...observer.observed];
 observer.show(cards.slice(1));
 await new Promise(setImmediate);
 assert.deepEqual(requests,[[paths[1],'commit'],[paths[2],'commit']]);
 pending.shift()({kind:'Transient',label:'V(out)',points:[{x:0,y:2},{x:1,y:3}]});
 await new Promise(setImmediate);
 assert.equal(cards[1].children[1].textContent,'Transient');
 assert.equal(all(cards[1],node=>node.tag==='canvas').length,1);
 assert.deepEqual(requests.at(-1),[paths[3],'commit']);
 while(pending.length){
  assert.ok(pending.length<=2);
  pending.splice(0).forEach(resolve=>resolve(null));
  await new Promise(setImmediate);
 }
 assert.equal(requests.length,24);
 assert.ok(requests.every(([path])=>path!==paths[0]));
 library.close();
 assert.equal(observer.observed.size,0);
});

test('saved branch currents probe only the exact scoped component',()=>{
 const report=data.parse('branch.csv','time,I(V1),I(/child/V2)\n0,1,3\n1,2,4');
 assert.equal(simulation.hasProbes(report),true);
 assert.equal(simulation.catalogue(report).length,0);
 assert.equal(simulation.matchDevice(report,{reference:'V1',qualifiedReference:'/V1'}).length,1);
 assert.equal(simulation.matchDevice(report,{reference:'V1',qualifiedReference:'/child/V1'}).length,0);
 const [branch]=simulation.matchDevice(report,{reference:'V2',qualifiedReference:'/child/V2'});
 assert.equal(branch.series.signal.unit,'A');
 assert.equal(branch.series.points.at(-1).y,4);
});

test('floating waveform keeps independent cursors and scales the axis beneath the wheel',()=>{
 const {document,all}=libraryDocument(),createElement=document.createElement,listeners=new Map(),labels=[];
 const ctx=new Proxy({clearRect(){labels.length=0;},fillText(text,x,y){labels.push({text,x,y});}},{
  get(target,key){return target[key]||(()=>{});}
 });
 document.defaultView={
  innerWidth:900,innerHeight:700,
  addEventListener(type,listener){listeners.set(type,listener);},
  removeEventListener(type){listeners.delete(type);}
 };
 document.createElement=tag=>{
  const node=createElement(tag),handlers=new Map();
  node.ownerDocument=document;node.style={};node.dataset={};
  node.addEventListener=(type,listener)=>handlers.set(type,listener);
  node.dispatch=(type,props={})=>{
   const event={target:node,button:0,pointerId:1,preventDefault(){this.prevented=true;},stopPropagation(){},...props};
   handlers.get(type)?.(event);
   return event;
  };
  node.getBoundingClientRect=()=>tag==='canvas'?{left:0,top:0,width:320,height:130}:{
   left:parseFloat(node.style.left)||0,top:parseFloat(node.style.top)||0,
   width:parseFloat(node.style.width)||355,height:parseFloat(node.style.height)||302
  };
  node.getContext=()=>ctx;
  return node;
 };
 const host=document.createElement('main'),opened=[];
 const inspector=simulation.mount({container:host,onOpen:entry=>opened.push(entry),openLabel:'Simulation view'});
 const report=data.parse('saved.csv','time,V(OUT)\n0,1\n1,4\n2,8\n3,2\n');
 const request={report,selection:{netName:'OUT',qualifiedNetName:'/OUT'},anchor:{x:20,y:30}};
 const [entry]=inspector.show(request),[panel]=host.children,[canvas]=all(panel,node=>node.tag==='canvas');
 const [a,b,delta]=all(panel,node=>node.tag==='output');
 const control=name=>all(panel,node=>node.attributes['aria-label']===name)[0];
 assert.equal(panel.hidden,false);
 assert.equal(a.textContent,'A  0 / 1 V');
 assert.equal(b.textContent,'B  3 / 2 V');
 control('Cursor A').onclick();
 canvas.dispatch('pointerdown',{clientX:216,clientY:20});
 canvas.dispatch('pointerup');
 assert.equal(a.textContent,'A  2 / 8 V');
 assert.equal(b.textContent,'B  3 / 2 V');
 assert.equal(delta.textContent,'Δ  1 / -6 V');
 control('Cursor B').onclick();
 canvas.dispatch('keydown',{key:'ArrowLeft'});
 assert.equal(a.textContent,'A  2 / 8 V');
 assert.equal(b.textContent,'B  2 / 8 V');
 const axisLabels=()=>[labels.filter(label=>label.y===115),labels.filter(label=>label.x===53)];
 const [x0,y0]=axisLabels();
 assert.ok(canvas.dispatch('wheel',{clientX:180,clientY:118,deltaY:-120}).prevented);
 const [x1,y1]=axisLabels();
 assert.notDeepEqual(x1,x0);
 assert.deepEqual(y1,y0);
 canvas.dispatch('wheel',{clientX:30,clientY:54,deltaY:-120});
 const [x2,y2]=axisLabels();
 assert.deepEqual(x2,x1);
 assert.notDeepEqual(y2,y1);
 control('Pan').onclick();
 canvas.dispatch('pointerdown',{clientX:112,clientY:58});
 canvas.dispatch('pointermove',{clientX:130,clientY:56});
 canvas.dispatch('pointerup');
 assert.notDeepEqual(axisLabels(),[x2,y2]);
 assert.equal(a.textContent,'A  2 / 8 V');
 const heading=control('Move waveform inspector. Use arrow keys to move.');
 heading.dispatch('pointerdown',{clientX:44,clientY:50});
 heading.dispatch('pointermove',{clientX:144,clientY:95});
 heading.dispatch('pointerup');
 assert.equal(panel.style.left,'132px');
 assert.equal(panel.style.top,'87px');
 inspector.move({x:5,y:5});
 assert.equal(panel.style.left,'132px');
 const resize=control('Resize waveform inspector. Use arrow keys to adjust size.');
 resize.dispatch('pointerdown',{clientX:460,clientY:372});
 resize.dispatch('pointermove',{clientX:540,clientY:402});
 resize.dispatch('pointerup');
 assert.equal(panel.style.width,'435px');
 assert.equal(panel.style.height,'332px');
 control('Simulation view').onclick();
 assert.deepEqual(opened,[entry]);
 inspector.show({entries:[entry],anchor:{x:50,y:65}});
 assert.equal(a.textContent,'A  2 / 8 V');

 const stepped=data.parse('sweep.csv','time,V(OUT)\n0,1\n1,2\n0,5\n1,7\n');
 stepped.probeCursor={sweep:1,x:null};
 inspector.show({...request,report:stepped});
 const sweep=control('Saved sweep');
 assert.equal(sweep.hidden,false);
 assert.equal(sweep.value,'1');
 assert.equal(a.textContent,'A  0 / 5 V');
 assert.equal(b.textContent,'B  1 / 7 V');
 sweep.value='0';sweep.onchange();
 assert.equal(a.textContent,'A  0 / 1 V');
 assert.equal(b.textContent,'B  1 / 2 V');
 panel.dispatch('keydown',{key:'Escape'});
 assert.equal(panel.hidden,true);
 inspector.dispose();
 assert.equal(host.children.length,0);
 assert.equal(listeners.has('resize'),false);
});
