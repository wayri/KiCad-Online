const test=require('node:test'),assert=require('node:assert/strict');
const {updateHighlights,setFitAvailability,positionHighlightSlot}=require('../workspace-chrome.js');
function fixture(){
 class Node{constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.hidden=false;}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(key,value){this.attributes[key]=value;}click(){this.onclick?.();}}
 const holder=new Node('main'),doc={createElement:tag=>new Node(tag),getElementById:id=>id==='reviewWorkspace'?holder:null};return {doc,holder};
}
test('highlight bar retains part identities on same-count replacements and limits bulk selection',()=>{
 const {doc}=fixture(),view=updateHighlights(doc,{parts:['R1','R1','Q2'],objectCount:4});
 assert.deepEqual(view.chips.children.map(c=>c.textContent),['R1','Q2','1 object']);
 updateHighlights(doc,{parts:['C3','R4']});
 assert.deepEqual(view.chips.children.map(c=>c.textContent),['C3','R4']);
 updateHighlights(doc,{parts:Array.from({length:20},(_,i)=>'R'+i)});
 assert.equal(view.chips.children.at(-1).textContent,'+8 parts');
 assert.equal(view.bar.hidden,false);
});

test('highlight bar derives names, safely displays text, routes actions and hides after clear',()=>{
 const {doc,holder}=fixture();let fitted=0,cleared=0;
 const state={nets:[{id:'a',name:'<VBUS>'},{id:'b',name:'GND'}],objectCount:1,canFit:true,fit:()=>fitted++,clear:()=>cleared++};
 const view=updateHighlights(doc,state);assert.equal(holder.children.length,1);assert.equal(view.bar.hidden,false);assert.equal(view.chips.children[0].textContent,'<VBUS>');assert.equal(view.chips.children[2].textContent,'1 object');
 view.fit.click();view.clear.click();assert.deepEqual([fitted,cleared],[1,1]);
 assert.deepEqual(view.bar.children.at(-1).children.map(button=>button.textContent),
  ['Highlight DP','Highlight protocol','Clear results','Multi-highlight','+ Comment','Fit highlights','Clear highlights']);
 const chip=view.chips.children[0];assert.equal(updateHighlights(doc,{...state}),view);assert.equal(view.chips.children[0],chip,'unchanged refresh retains chip nodes');
 setFitAvailability(doc,false);assert.equal(view.fit.disabled,true);setFitAvailability(doc,true);assert.equal(view.fit.disabled,false);assert.equal(view.chips.children[0],chip);
 updateHighlights(doc,{nets:[],objectCount:0,canFit:false});assert.equal(view.bar.hidden,true);assert.equal(view.fit.disabled,true);assert.equal(holder.children.length,1);
});
test('updates replace obsolete names and action callbacks without creating duplicate bars',()=>{
 const {doc}=fixture();const view=updateHighlights(doc,{nets:[{id:1,name:'OLD'}],canFit:true});let count=0;
 updateHighlights(doc,{nets:[{id:2,name:'NEW'}],objectCount:2,canFit:true,fit:()=>count++});view.fit.click();assert.equal(count,1);assert.deepEqual(view.chips.children.map(n=>n.textContent),['NEW','2 objects']);
 assert.equal(updateHighlights({getElementById:()=>null},{}),null);
});

test('legacy hosts fall back to the toolbar when a drawing overlay slot is unavailable',()=>{
 const {doc,holder}=fixture(),toolbar={children:[],append(node){this.children.push(node);}},get=doc.getElementById;
 doc.getElementById=id=>id==='frameControls'?toolbar:get(id);
 const view=updateHighlights(doc,{nets:[{id:1,name:'ST09_OUT'}],canFit:true});assert.equal(toolbar.children[0],view.bar);assert.equal(holder.children.length,0);assert.equal(view.fit.textContent,'Fit highlights');assert.equal(view.clear.textContent,'Clear highlights');
});

test('viewport multinet toggle uses the existing checkbox and preserves the differential pair action',()=>{
 const {doc}=fixture(),get=doc.getElementById;
 const checkbox={checked:false,addEventListener(){},click(){this.checked=!this.checked;}};
 doc.getElementById=id=>id==='multiHighlight'?checkbox:get(id);
 let paired=0;
 const view=updateHighlights(doc,{nets:[{id:'a',name:'USB_DP'},{id:'b',name:'VBUS'}],
  dpOffer:{title:'Highlight USB_DP and USB_DM',action:()=>paired++}});
 assert.equal(view.label.textContent,'2 nets');
 assert.equal(view.multi.attributes['data-icon'],'multi-highlight');
 assert.equal(view.multi.attributes['aria-pressed'],'false');
 assert.equal(view.multi.title,'Multi-highlight off');
 view.multi.click();
 assert.equal(checkbox.checked,true);
 assert.equal(view.multi.attributes['aria-pressed'],'true');
 assert.equal(view.multi.title,'Multi-highlight on');
 view.multi.click();
 assert.equal(checkbox.checked,false);
 assert.equal(view.multi.attributes['aria-pressed'],'false');
 assert.equal(view.multi.title,'Multi-highlight off');
 view.dp.click();
 assert.equal(paired,1);
});


test('highlight placement clears the live 3D and all-sheet ribbons and returns to the drawing edge',()=>{
 const callbacks={},observed=new Set(),values=new Map();
 class ResizeObserver{
  constructor(callback){callbacks.resize=callback;}
  observe(element){observed.add(element);}
  disconnect(){observed.clear();}
 }
 class MutationObserver{
  constructor(callback){callbacks.mutation=callback;}
  observe(){}
  disconnect(){}
 }
 const drawing={getBoundingClientRect:()=>({top:40})};
 const slot={style:{setProperty:(key,value)=>values.set(key,value)},toggleAttribute:(key,on)=>values.set(key,on)};
 const more={hidden:true,getBoundingClientRect:()=>({bottom:180})};
 const toolbar={getBoundingClientRect:()=>({bottom:78.5}),querySelector:()=>more};
 const stage={getBoundingClientRect:()=>({top:79.5})};
 const overviewToolbar={getBoundingClientRect:()=>({bottom:115})};
 const renderer={dataset:{compact:'false'},shadowRoot:{querySelector:selector=>selector==='.stage'?stage:toolbar}};
 const three={hidden:true,children:[]};
 let overview=null;
 const doc={getElementById:id=>id==='threePane'?three:overview};
 const cleanup=positionHighlightSlot(doc,{ResizeObserver,MutationObserver},drawing,slot);
 const inset=()=>values.get('--viewport-ribbon-inset');
 assert.equal(inset(),'0px');
 three.hidden=false;callbacks.mutation();assert.equal(values.get('data-awaiting-3d'),true);
 // The standard scene mounts directly. A promoted probe uses an additional wrapper.
 three.children=[renderer];callbacks.mutation();assert.equal(inset(),'40px');
 assert.equal(values.get('data-awaiting-3d'),false);
 assert.ok(observed.has(toolbar));assert.ok(observed.has(stage));
 three.children=[{children:[renderer]}];callbacks.mutation();assert.equal(inset(),'40px');
 renderer.dataset.compact='true';more.hidden=false;callbacks.mutation();assert.equal(inset(),'140px');
 more.hidden=true;callbacks.mutation();assert.equal(inset(),'40px');
 toolbar.getBoundingClientRect=()=>({bottom:104});
 callbacks.resize();assert.equal(inset(),'64px');
 three.hidden=true;
 overview={hidden:false,querySelector:()=>overviewToolbar};
 callbacks.mutation();assert.equal(inset(),'75px');
 assert.ok(observed.has(overviewToolbar));
 overview.hidden=true;callbacks.mutation();assert.equal(inset(),'0px');
 cleanup();assert.equal(observed.size,0);
});
