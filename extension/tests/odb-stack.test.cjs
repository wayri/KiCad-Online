const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path'),fs=require('node:fs');
function harness(){
 const surfaces=[],draws=[],dots=[],transforms=[];let frame;
 class Element{
  constructor(tag){this.children=[];this.style={};this.clientWidth=960;this.clientHeight=640;if(tag==='canvas')surfaces.push(this);}
  append(...nodes){this.children.push(...nodes);}
  remove(){this.removed=true;}
  showModal(){this.open=true;}
  close(){this.open=false;this.onclose();}
  setAttribute(key,value){this[key]=value;}
  addEventListener(key,fn){this[key]=fn;}
  setPointerCapture(){}
  getContext(){return {setTransform(...args){transforms.push(args);},clearRect(){},beginPath(){},arc(x,y){dots.push([x,y]);},fill(){},drawImage(image){draws.push(image);}};}
 }
 const context={document:{body:new Element(),createElement:tag=>new Element(tag)},requestAnimationFrame:fn=>{frame=fn;return 1;},cancelAnimationFrame:()=>{frame=null;},ResizeObserver:class{observe(){}disconnect(){}},
  KiCadGerberCamera:require('../gerber-camera.js'),KiCadGerberAnalysis:require('../gerber-analysis.js'),
  KiCadGerberRenderer:{paint(ctx,camera,primitives,color){ctx.color=color;assert.ok(camera.zoom>0);}}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../odb-stack.js'),'utf8'),context);
 return {open:context.KiCadODBStack.open,surfaces,draws,dots,transforms,render:()=>frame()};
}
const film=(path,visible=true)=>({path,visible,color:'#cccccc',opacity:.8,model:{kind:'odb',units:'mm',odbRole:'signal',primitives:[{type:'circle',x:1,y:2,r:1,fill:true}]}});
test('exploded preview filters invisible films, retains order and projects placement sides',()=>{
 const app=harness(),dialog=app.open({layers:[film('top'),film('hidden',false),film('bottom')],components:[{ref:'U1',side:'top',x:1,y:2,rotation:90},{ref:'U2',side:'bottom',x:1,y:2}]});
 const [header,legend,note,canvas]=dialog.children[0].children;
 assert.deepEqual(legend.children.map(key=>key.textContent),['Top placements','top','bottom','Bottom placements']);
 app.render();assert.deepEqual(app.draws,[app.surfaces[2],app.surfaces[1]]);
 assert.ok(app.dots[0][1]>app.dots[1][1]);assert.equal(app.dots[0][0],480);
 canvas.onpointermove({offsetX:480,offsetY:app.dots[1][1]});assert.match(canvas.title,/U1.*90/);
 const control=name=>header.children.find(el=>el['aria-label']===name);
 const ranges=header.children.flatMap(el=>el.children).filter(el=>el.type==='range');
 assert.equal(ranges.length,1);const separation=ranges[0];assert.equal(separation['aria-label'],'Expand');
 assert.ok(legend.hidden&&note.hidden);control('Layer colours').onclick();assert.equal(legend.hidden,false);
 separation.value=0;separation.oninput();app.render();
 assert.deepEqual(app.dots[2],app.dots[3]);assert.equal(app.surfaces.length,3);
 canvas.onpointerdown({button:0,pointerId:1,clientX:10,clientY:10});
 canvas.onpointermove({pointerId:1,clientX:100,clientY:90});app.render();
 assert.equal(control('View').value,'Free orbit');
 canvas.onlostpointercapture();
 const rotated=app.transforms.at(-2);
 canvas.onpointerdown({button:2,pointerId:2,clientX:10,clientY:10});
 canvas.onpointermove({pointerId:2,clientX:30,clientY:50});app.render();
 assert.equal(app.dots.at(-1)[0],500);assert.equal(app.dots.at(-1)[1],360);
 canvas.onlostpointercapture();
 canvas.wheel({preventDefault(){},deltaY:-120,offsetX:500,offsetY:360});app.render();
 assert.deepEqual(app.dots.at(-1),[500,360]);
 assert.ok(app.transforms.at(-2)[0]>rotated[0]);
 control('Fit').onclick();app.render();assert.deepEqual(app.transforms.at(-2),rotated);
 assert.equal(+separation.value,0);
 control('Reset view').onclick();app.render();assert.equal(+separation.value,80);
 control('Close').onclick();assert.ok(dialog.removed);assert.ok(app.surfaces.every(c=>!c.width&&!c.height));
});
test('empty geometry is rejected and large stacks share a fixed raster budget',()=>{
 const app=harness();assert.throws(()=>app.open({layers:[film('off',false)]}),/Show an ODB/);
 const dialog=app.open({layers:Array.from({length:64},(_,i)=>film('film'+i))});app.render();
 assert.ok(app.surfaces.slice(1).reduce((sum,c)=>sum+c.width*c.height,0)<=8000000);
 assert.ok(app.transforms.flat().every(Number.isFinite));
 app.open({layers:[film('new')]});assert.ok(dialog.removed);
});
