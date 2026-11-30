const test=require('node:test'),assert=require('node:assert/strict');
const {install,controlContext,syncContextControls}=require('../workspace-chrome.js');
function fixture(){
 const nodes=new Map(),body={attributes:{},classList:{contains:()=>false},setAttribute(key,value){this.attributes[key]=value;}};
 for(const id of ['frameControls','drawingTools','selectionMode','projectButton','openBomManager','openDraftsman','openSavedReports','viewOppositeDrawing','navigationHelpButton','themeButton','measureButton','downloadDrawing','commentsButton','reviewToolsButton','mode3d','fitDrawing','zoomIn'])nodes.set(id,{dataset:{},hidden:false,onclick:()=>id,setAttribute(){}});
 return {nodes,body,doc:{body,getElementById:id=>nodes.get(id)||null,createElement(){assert.fail('companion should not construct workspace menus');}}};
}
test('embedded panes suppress only host-owned actions while retaining source-bound local tools',()=>{
 const {doc,nodes}=fixture(),context=controlContext({location:{search:'?headerViews=1'}});assert.equal(context,'pane');
 const action=nodes.get('openBomManager').onclick;syncContextControls(doc,context);
 for(const id of ['projectButton','openBomManager','openDraftsman','openSavedReports','viewOppositeDrawing','navigationHelpButton','themeButton'])assert.equal(nodes.get(id).dataset.contextHidden,'true',id);
 for(const id of ['measureButton','downloadDrawing','commentsButton','reviewToolsButton','mode3d','fitDrawing','zoomIn','selectionMode'])assert.equal(nodes.get(id).dataset.contextHidden,undefined,id);
 assert.equal(nodes.get('openBomManager').onclick,action,'the host can still invoke the existing controller');
 const added={dataset:{}};nodes.set('openSavedReports',added);syncContextControls(doc,context);assert.equal(added.dataset.contextHidden,'true','late tools follow the same context');
 syncContextControls(doc,'standalone');assert.equal(nodes.get('openBomManager').dataset.contextHidden,'false');assert.equal(nodes.get('openBomManager').hidden,false);
});
test('BoM context takes precedence over embedded headers and skips unrelated chrome construction',()=>{
 const {doc,body}=fixture(),host={location:{search:'?bomCompanion=1&headerViews=1'}};
 assert.equal(controlContext(host),'bom-companion');assert.equal(install(doc,host),null);assert.equal(body.attributes['data-workspace-context'],'bom-companion');
 assert.equal(controlContext({location:{search:''}}),'standalone');
 assert.equal(controlContext({KiCadVSCodeContext:{search:'?headerViews=1'}}),'pane');
});
test('light and VS Code workspace chrome preserve readable selected ink and header surface',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const chromeCss=fs.readFileSync(path.join(__dirname,'..','workspace-chrome.css'),'utf8');
 assert.match(chromeCss,/body\[data-workspace-chrome\]\[data-ui-theme=light\]\{[^}]*--selected-ink:#163a31/);
 assert.match(chromeCss,/body\[data-workspace-chrome\]:is\(\[data-ui-theme=light\],\[data-editor-host=vscode\]\)\s+#frameControls\{background:var\(--panel\)\}/);
 const printViewCss=fs.readFileSync(path.join(__dirname,'..','draftsman-workspace.css'),'utf8');
 assert.match(printViewCss,/body\[data-ui-theme=light\]\s+\.draftsman/);
});
