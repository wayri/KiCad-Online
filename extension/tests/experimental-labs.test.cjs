const test=require('node:test'),assert=require('node:assert/strict');
const {thermalPulse}=require('../fast-pi-workspace.js');
const bom=require('../bom-manager.js'),{bomDownload}=require('../project-download.js');
const input={lossW:2,ambientC:25,resistanceKW:10,capacityJK:3,onSeconds:30,offSeconds:30};
test('a single thermal mass warms and cools exponentially at fixed loss',()=>{
 const result=thermalPulse(input);
 assert.equal(result.tau,30);
 assert.equal(result.temperature(0),25);
 assert.equal(result.steadyC,45);
 assert.ok(Math.abs(result.peakC-37.64241117657)<1e-9);
 assert.ok(Math.abs(result.endC-29.6508831587)<1e-9);
 assert.equal(result.temperature(30),result.peakC);
 assert.equal(thermalPulse({...input,offSeconds:0}).endC,result.peakC);
 assert.equal(thermalPulse({...input,lossW:0}).peakC,25);
 assert.equal(thermalPulse({...input,offSeconds:30000}).endC,25);
 for(const change of [{lossW:-1},{capacityJK:0},{resistanceKW:0},{onSeconds:NaN},{offSeconds:-1},{ambientC:-274},{capacityJK:Infinity}]){
  assert.throws(()=>thermalPulse({...input,...change}));
 }
});
function memory(){
 const map=new Map();
 return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
}
const part={path:'test.sch',reference:'R1',kind:'symbol',properties:{Manufacturer:'original',Value:'10k'}};
test('editing a draft preserves unrelated changes, detects conflicts, and exports safe CSV',()=>{
 const store=memory(),scope='project-1',other={...part,reference:'R2'};
 const update=(o,edits,expected='{}')=>bom.updatePartDraft(store,scope,o,edits,expected);
 update(other,{SKU:'second'});
 const saved=update(part,{Manufacturer:'edited',Notes:'=formula'});
 assert.equal(saved[bom.identity(other)].SKU,'second');
 assert.equal(part.properties.Manufacturer,'original');
 assert.equal(Object.keys(bom.draftParts(store,'other-variant')).length,0);
 const current=JSON.stringify(saved[bom.identity(part)]);
 assert.throws(()=>update(part,{Notes:'stale'}),/changed elsewhere/);
 assert.throws(()=>update(part,{Currency:'bad currency'},current),/currency/);
 const {text}=bomDownload({objects:[part],kind:'symbol',file:'test.sch',metadata:saved},bom);
 assert.match(text,/edited/);assert.match(text,/'=formula/);
 const reverted=update(part,{Manufacturer:null},current);
 assert.equal(bom.model([part],'symbol',reverted)[0].management.Manufacturer,'original');
});
test('inline editor does not access storage until enabled and saves only locally',t=>{
 const store=memory(),flag={enabled:false};
 let reads=0;
 const node=tag=>({tag,children:[],style:{},append(...kids){this.children.push(...kids);},replaceChildren(){this.children=[];},setAttribute(){}});
 global.document={createElement:node};
 global.localStorage={...store,getItem:k=>{reads++;return store.getItem(k);}};
 t.after(()=>{delete global.document;delete global.localStorage;});
 const panel=bom.inlineEditor(part,'a',flag,()=>false);
 panel.open=true;panel.ontoggle();
 const [,label,body,status]=panel.children,toggle=label.children[0];
 assert.equal(reads,0);assert.equal(body.children.length,0);
 toggle.checked=true;toggle.onchange();
 const input=body.children[1].children[0];
 assert.equal(input.value,'original');input.value='new';
 body.children.at(-2).onclick();
 assert.match(status.textContent,/Saved/);
 assert.equal(bom.draftParts(store,'a')[bom.identity(part)].Manufacturer,'new');
 toggle.checked=false;toggle.onchange();assert.equal(body.children.length,0);
});
