const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),R=require('../project-recents.js');
const source=fs.readFileSync(path.join(__dirname,'../dashboard.js'),'utf8'),tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({networkEnabled=true,entries=[],failure=false,globals={}}={}){
 class Node{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.value='';this.hidden=false;this.classList={toggle(){}};}append(...nodes){this.children.push(...nodes);}replaceChildren(){this.children=[];}setAttribute(key,value){this.attributes[key]=value;}showModal(){this.open=true;}close(){this.open=false;}focus(){this.focused=true;}}
 const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,new Node('div'));return elements.get(id);},calls=[];get('projectFilter').value='all';let saved=entries;
 const context={document:{getElementById:get,createElement:tag=>new Node(tag)},URL,KiCadProjectRecents:R,chrome:{runtime:{sendMessage:async request=>{calls.push(request);if(failure)return{ok:false,error:'Storage is unavailable'};if(request.type==='project-recents-remove')saved=saved.filter(entry=>entry.id!==request.id);if(request.type==='project-recents-clear')saved=[];return{ok:true,result:request.type==='project-recents-list'?{entries:saved,networkEnabled}:{opened:true}};}},storage:{onChanged:{addListener(){}}}},...globals};vm.runInNewContext(source,context);return{get,calls};
}
const entry=value=>{const normalized=R.normalize(value);return{...normalized,id:R.identity(normalized),lastOpened:1770000000000};};
const remote=entry({kind:'remote',provider:'github',repository:'public/board',ref:'a'.repeat(40),file:'hardware/board.kicad_pcb'}),local=entry({kind:'local',name:'Local bench',localId:'b'.repeat(64)});
test('dashboard renders bounded metadata safely, filters locally and opens the stored recent identity',async()=>{
 const f=fixture({entries:[remote,local]});await tick();const cards=f.get('recentProjects').children;assert.equal(cards.length,2);assert.equal(cards[0].children[1].textContent,'board');assert.match(cards[1].children[2].textContent,/Requires files/);const open=cards[0].children.at(-1).children.at(-1);await open.onclick();assert.deepEqual(JSON.parse(JSON.stringify(f.calls.at(-1))),{type:'dashboard-open-recent',id:remote.id});
 const before=f.calls.length;f.get('searchProjects').value='bench';f.get('searchProjects').oninput();assert.equal(f.get('recentProjects').children.length,1);assert.equal(f.calls.length,before);f.get('projectFilter').value='github';f.get('projectFilter').onchange();assert.match(f.get('recentProjects').children[0].textContent,/No projects match/);
});
test('empty history states that recording starts with the feature and clear requires the explicit dialog action',async()=>{
 const f=fixture({entries:[remote]});await tick();f.get('clearHistory').onclick();assert.equal(f.get('clearDialog').open,true);assert.equal(f.get('cancelClear').focused,true);assert.equal(f.calls.some(call=>call.type==='project-recents-clear'),false);f.get('cancelClear').onclick();assert.equal(f.get('clearDialog').open,false);
 f.get('clearHistory').onclick();await f.get('confirmClear').onclick();assert.equal(f.calls.find(call=>call.type==='project-recents-clear').confirmed,true);assert.equal(f.get('emptyProjects').hidden,false);assert.equal(f.get('clearHistory').disabled,true);
 const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');assert.match(html,/Earlier browsing history is not imported/);assert.match(html,/Local files must be selected again/);assert.match(html,/connect-src 'none'/);assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html),false);
});
test('offline deployment leaves local reopening and history controls usable while disabling online projects',async()=>{
 const f=fixture({networkEnabled:false,entries:[remote,local]});await tick();const cards=f.get('recentProjects').children;assert.equal(cards[0].children.at(-1).children.at(-1).disabled,true);assert.equal(cards[1].children.at(-1).children.at(-1).disabled,false);assert.equal(f.get('openOnline').disabled,true);assert.equal(f.get('clearHistory').disabled,false);assert.match(f.get('dashboardStatus').textContent,/administrator policy/);
 const failed=fixture({failure:true});await tick();assert.match(failed.get('dashboardStatus').textContent,/Storage is unavailable/);assert.equal(failed.get('clearHistory').disabled,false,'explicit clear can recover invalid metadata');
});

test('landing page has direct local-file and folder pickers without an intermediate screen, plus passive capability/version badges',()=>{const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');assert.equal((html.match(/href="local-viewer.html"/g)||[]).length,0,'dashboard opens files directly without navigating to an empty local-viewer screen');assert.match(html,/id="dashboardOpenFiles"/);assert.match(html,/id="dashboardOpenFolder"/);assert.match(html,/id="dashboardFileInput"/);assert.match(html,/id="dashboardFolderInput"/);assert.match(html,/class="capability-badges"/);assert.match(html,/class="version-badge" data-product-version/);assert.match(html,/id="projectFilterPills"/);assert.match(html,/id="dashboardTheme"/);const css=fs.readFileSync(path.join(__dirname,'../dashboard.css'),'utf8');assert.equal(/url\(\s*['"]?data:/i.test(css),false,'dashboard.css must stay CSP-compliant without data: URLs');});

test('dashboard theme toggle updates body dataset and aria-pressed without localStorage errors',async()=>{
 const f=fixture({entries:[]});await tick();
 f.get('dashboardTheme').onclick();
 assert.equal(f.get('dashboardTheme').attributes['aria-pressed'],'true');
 assert.equal(f.get('dashboardTheme').textContent,'Dark theme');
 f.get('dashboardTheme').onclick();
 assert.equal(f.get('dashboardTheme').attributes['aria-pressed'],'false');
 assert.equal(f.get('dashboardTheme').textContent,'Light theme');
});

test('Dashboard opens standalone engineering tools and groups support links under Help',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
 assert.match(html,/<a [^>]*href="calculator-viewer\.html"[^>]*data-icon="calculator"[^>]*>/);
 assert.match(html,/<a [^>]*href="gerber-viewer\.html"[^>]*data-icon="layers"[^>]*>/);
 assert.match(html,/<details class="dashboard-help">.*?href="terms\.html".*?data-product-about.*?<\/details>/);
});

test('Drive and Bitbucket imports ask for exact API access and use the local snapshot handoff',async()=>{
 const parked=[],grants=[],messages=[],routes=[];
 const f=fixture({globals:{
  KiCadDriveSnapshot:require('../drive-snapshot.js'),KiCadGitSnapshot:require('../git-snapshot.js'),KiCadLocalImport:{},
  KiCadLocalHandoff:{save:async payload=>{parked.push(payload);return 'safe-token';}},
  KiCadChunkedReplies:{send:async(_runtime,request)=>{messages.push(request);return {ok:true,result:{project:{name:'snapshot'}}};}},
  location:{assign:url=>routes.push(url)},chrome:{runtime:{sendMessage:async()=>({ok:true,result:{networkEnabled:true,entries:[]}})},
   permissions:{request:async value=>{grants.push(value);return true;}}}
 }});
 await tick();
 f.get('projectUrl').value='https://drive.google.com/drive/folders/folder';
 f.get('projectUrl').oninput();
 assert.equal(f.get('driveSettings').hidden,false);
 f.get('driveApiKey').value='synthetic-drive-api-key';
 await f.get('openProject').onsubmit({preventDefault(){}});
 assert.equal(grants[0].origins[0],'https://www.googleapis.com/*');
 assert.equal(messages[0].sourceKind,'drive');
 assert.equal(messages[0].driveKey,'synthetic-drive-api-key');
 assert.equal(f.get('driveApiKey').value,'');
 assert.equal(JSON.stringify(parked).includes('synthetic-drive-api-key'),false);
 assert.equal(routes[0],'local-viewer.html?handoff=safe-token');
 f.get('projectUrl').value='https://bitbucket.org/example/board';
 f.get('projectUrl').oninput();
 assert.equal(f.get('driveSettings').hidden,true);
 await f.get('openProject').onsubmit({preventDefault(){}});
 assert.equal(grants[1].origins[0],'https://api.bitbucket.org/*');
 assert.equal(messages[1].sourceKind,'bitbucket');
 assert.equal('driveKey' in messages[1],false);
});
