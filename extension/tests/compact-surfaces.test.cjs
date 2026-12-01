const test=require('node:test'),assert=require('node:assert/strict');
const {decorate,install}=require('../compact-surfaces.js');
function button(text,header=true){const attrs={},classes=new Set();let clicks=0;return{textContent:text,onclick:()=>clicks++,get clicks(){return clicks;},classes,matches:s=>s==='button',closest:s=>s==='.chat-panel'?null:header?{}:null,getAttribute:k=>attrs[k]||null,setAttribute:(k,v)=>attrs[k]=v,classList:{add:v=>classes.add(v)},querySelectorAll:()=>[]};}
test('compact dismissal preserves callbacks and existing accessible names',()=>{const close=button('Close');close.setAttribute('aria-label','Collapse properties sidebar');const handler=close.onclick;decorate(close);assert.equal(close.textContent,'×');assert.equal(close.getAttribute('aria-label'),'Collapse properties sidebar');assert.equal(close.getAttribute('title'),'Collapse properties sidebar');assert.ok(close.classes.has('surface-dismiss'));assert.equal(close.onclick,handler);close.onclick();assert.equal(close.clicks,1);decorate(close);assert.equal(close.onclick,handler);});
test('compact dismissal leaves content actions and Cancel explicit',()=>{for(const control of [button('Cancel'),button('Close document'),button('Close',false)]){const text=control.textContent;decorate(control);assert.equal(control.textContent,text);assert.equal(control.classes.size,0);}});
test('new pane subtrees receive compact dismissal without rewriting their other buttons',()=>{const close=button('Close'),save=button('Save');decorate({querySelectorAll:()=>[close,save]});assert.equal(close.textContent,'×');assert.equal(close.getAttribute('aria-label'),'Close');assert.equal(save.textContent,'Save');});
test('outside pointerdown, Escape, and cross-frame relay close open dropdown menus',()=>{
 const docListeners=new Map(),winListeners=new Map(),posted=[];
 const more={open:true,contains:n=>n===more},detach={open:true,contains:n=>n===detach},canvas={},childWin={postMessage:(p,o)=>posted.push({p,o})};
 const iframe={contentWindow:childWin,contains:()=>false};
 let outsideEvents=0;
 const doc={querySelectorAll:sel=>sel.includes('#workspaceHelpers')?[more,detach]:sel==='iframe'?[iframe]:[],addEventListener:(t,fn)=>docListeners.set(t,fn),removeEventListener:t=>docListeners.delete(t)};
 const host={location:{origin:'chrome-extension://test'},CustomEvent:class{constructor(t){this.type=t;}},addEventListener:(t,fn)=>winListeners.set(t,fn),removeEventListener:t=>winListeners.delete(t),dispatchEvent:e=>{if(e.type==='kicad:outside-dismiss')outsideEvents++;}};
 const dispose=install(doc,host);
 docListeners.get('pointerdown')({target:more});
 assert.equal(more.open,true,'clicking inside More keeps More open');
 assert.equal(detach.open,false,'clicking outside Detach closes Detach');
 assert.equal(posted.length,1,'pointerdown relays outside-pointer to child frame');
 detach.open=true;
 docListeners.get('keydown')({key:'Escape',stopPropagation(){}});
 assert.equal(more.open,false);assert.equal(detach.open,false);
 more.open=true;
 winListeners.get('message')({origin:'chrome-extension://test',source:childWin,data:{type:'kicad-ui:outside-pointer'}});
 assert.equal(more.open,false,'child-frame click closes parent More menu');
 assert.equal(outsideEvents,1,'child-frame click dispatches kicad:outside-dismiss');
 dispose();
});
