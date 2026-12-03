const test=require('node:test'),assert=require('node:assert/strict');
const {install,selector,closeToolTab}=require('../section-pages.js');
test('engineering tools close their own extension tab without navigating history',async()=>{
 const calls=[];
 await closeToolTab({chrome:{tabs:{
  getCurrent:async()=>({id:42}),
  remove:async id=>calls.push(id)
 }}});
 assert.deepEqual(calls,[42]);
});

test('engineering tools retain Android routing and close directly outside an extension tab',async()=>{
 const calls=[];
 await closeToolTab({top:{KiCadAndroid:{closeTools:()=>calls.push('tools')}}});
 await closeToolTab({top:{KiCadAndroid:{showHome:()=>calls.push('home')}}});
 await closeToolTab({close:()=>calls.push('close')});
 assert.deepEqual(calls,['tools','home','close']);
});

function fixture(){
 const microtasks=[],listeners={},pages=[];
 const host={MutationObserver:class{observe(){}},setTimeout:fn=>microtasks.push(fn)};
 function page(tag='DIALOG'){
  const events={},classes=new Set(),buttonEvents={};
  const button={textContent:'Close',getAttribute:()=>null,classList:{add(){}},setAttribute(){},replaceChildren(){},addEventListener:(type,fn)=>buttonEvents[type]=fn,focus(){}};
  const header={classList:{add(){}},querySelectorAll:()=>[button],append(node){this.lastChild=node;}};
  const p={tagName:tag,hidden:tag!=='DIALOG',isConnected:true,open:false,field:{value:'unchanged'},classList:{add:v=>classes.add(v)},setAttribute(){},removeAttribute(){},querySelector:s=>s==='.section-page-back'?button:header,
   addEventListener:(type,fn)=>events[type]=fn,show(){this.open=true;},showModal(){this.open=true;this.modal=true;},close(){this.open=false;events.close?.();},classes,closeAtEnd:()=>header.lastChild===button,backButton:()=>buttonEvents.click({preventDefault(){},stopImmediatePropagation(){}})};
  pages.push(p);return p;
 }
 const doc={body:{},querySelectorAll:()=>pages,querySelector:()=>null,createTextNode:s=>s,addEventListener:(type,fn)=>listeners[type]=fn};
 return{doc,host,page,flush:()=>{while(microtasks.length)microtasks.shift()();},click:()=>listeners.click()};
}
test('sections use nonmodal pages and Back restores the parent and field state',()=>{
 const f=fixture(),menu=f.page(),settings=f.page();install(f.doc,f.host);
 menu.showModal();menu.field.value='retained';f.click();menu.close();settings.showModal();f.flush();
 assert.equal(settings.open,true);assert.equal(settings.closeAtEnd(),true);assert.equal(settings.modal,undefined);assert.equal(menu.open,false);
 settings.backButton();assert.equal(menu.open,true);assert.equal(settings.open,false);assert.equal(menu.field.value,'retained');
 f.click();menu.close();settings.showModal();f.flush();settings.backButton();menu.backButton();assert.equal(menu.open,false);assert.equal(settings.open,false);
});
test('hidden settings sections occupy a page and Back hides them',()=>{
 const f=fixture(),settings=f.page('SECTION'),api=install(f.doc,f.host);settings.hidden=false;api.scan();assert.equal(settings.classes.has('section-page'),true);assert.equal(api.back(),true);assert.equal(settings.hidden,true);
});
test('confirmation and file-picker dialogs are not included in page routing',()=>{
 assert.doesNotMatch(selector,/library-confirm|androidQuickStart|exitDraft|dialog:not|dialog\s*$/);
 const f=fixture();const confirmation={open:false,showModal(){this.open=true;this.modal=true;}};install(f.doc,f.host);confirmation.showModal();assert.equal(confirmation.modal,true);
});

test('linked BoM panels are excluded from full-page isolation',()=>{assert.ok(selector.includes('dialog.bom-manager:not([data-cross-select-panel])'));});

test('viewerSettings slide-over drawer leaves desktop canvas interactive while keeping narrow viewports isolated',()=>{
 const sibling={inert:false,contains:()=>false};
 const f=fixture();f.host.innerWidth=1200;
 const settings=f.page('SECTION');settings.id='viewerSettings';settings.contains=()=>false;
 f.doc.body={children:[sibling,settings],classList:{contains:()=>false}};
 const api=install(f.doc,f.host);
 settings.hidden=false;api.scan();
 assert.equal(sibling.inert,false,'desktop viewerSettings drawer must not inert the workspace');
 api.back();
 f.host.innerWidth=500;settings.hidden=false;api.scan();
 assert.equal(sibling.inert,true,'narrow viewport keeps viewerSettings isolated');
});
