const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),R=require('../project-recents.js');
const source=fs.readFileSync(path.join(__dirname,'../dashboard.js'),'utf8'),tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({networkEnabled=true,entries=[],failure=false,globals={},help}={}){
 const documentEvents=new Map();
 class Node{constructor(tag){this.tag=tag;this.children=[];this.textContent='';this.attributes={};this.dataset={};this.value='';this.hidden=false;this.classList={toggle(){}};}append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.children=nodes;}setAttribute(key,value){this.attributes[key]=value;}removeAttribute(key){delete this.attributes[key];}showModal(){this.open=true;}close(){this.open=false;}focus(){this.focused=true;}}
 const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,new Node('div'));return elements.get(id);},calls=[];get('projectFilter').value='all';let saved=entries;
 const context={document:{getElementById:get,createElement:tag=>new Node(tag),querySelector:()=>help,addEventListener:(type,listener)=>documentEvents.set(type,listener)},URL,KiCadProjectRecents:R,chrome:{runtime:{sendMessage:async request=>{calls.push(request);if(failure)return{ok:false,error:'Storage is unavailable'};if(request.type==='project-recents-remove')saved=saved.filter(entry=>entry.id!==request.id);if(request.type==='project-recents-clear')saved=[];return{ok:true,result:request.type==='project-recents-list'?{entries:saved,networkEnabled}:{opened:true}};}},storage:{onChanged:{addListener(){}}}},...globals};vm.runInNewContext(source,context);return{get,calls,documentEvents};
}
const entry=value=>{const normalized=R.normalize(value);return{...normalized,id:R.identity(normalized),lastOpened:1770000000000};};
const remote=entry({kind:'remote',provider:'github',repository:'public/board',ref:'a'.repeat(40),file:'hardware/board.kicad_pcb'}),local=entry({kind:'local',name:'Local bench',localId:'b'.repeat(64)});
test('dashboard renders bounded metadata safely, filters locally and opens the stored recent identity',async()=>{
 const f=fixture({entries:[remote,local]});await tick();const cards=f.get('recentProjects').children;assert.equal(cards.length,2);assert.equal(cards[0].children[1].textContent,'board');assert.match(cards[1].children[2].textContent,/Requires files/);const open=cards[0].children.at(-1).children.at(-1);await open.onclick();assert.deepEqual(JSON.parse(JSON.stringify(f.calls.at(-1))),{type:'dashboard-open-recent',id:remote.id});
 const before=f.calls.length;f.get('searchProjects').value='bench';f.get('searchProjects').oninput();assert.equal(f.get('recentProjects').children.length,1);assert.equal(f.calls.length,before);f.get('projectFilter').value='github';f.get('projectFilter').onchange();assert.match(f.get('recentProjects').children[0].textContent,/No projects match/);
});
test('one project input distinguishes a pasted link from matching recents and opens only the selected action',async()=>{
 const f=fixture({entries:[remote,local]});await tick();
 const input=f.get('searchProjects'),list=f.get('projectSuggestions'),submissions=()=>f.calls.filter(call=>call.type.startsWith('dashboard-open'));
 input.value='https://github.com/public/board/tree/work';
 input.oninput();
 assert.equal(input.attributes['aria-expanded'],'true');
 assert.deepEqual(list.children.map(row=>row.className),['link-suggestion','recent-suggestion']);
 assert.equal(f.get('openOnline').disabled,false);
 assert.equal(submissions().length,0);
 const press=key=>input.onkeydown({key,preventDefault(){}});
 press('ArrowDown');
 assert.equal(input.attributes['aria-activedescendant'],'project-suggestion-0');
 press('ArrowDown');
 assert.equal(list.children[1].attributes['aria-selected'],'true');
 press('Enter');await tick();
 assert.deepEqual(submissions().map(call=>call.type),['dashboard-open-recent']);
 assert.equal(list.hidden,true);
 input.onfocus();
 await list.children[0].onclick();
 assert.equal(submissions().at(-1).url,input.value);
 assert.equal(submissions().at(-1).type,'dashboard-open-project');
 input.value='bench';input.oninput();
 assert.deepEqual(list.children.map(row=>row.className),['recent-suggestion']);
 assert.equal(f.get('openOnline').hidden,true);
 press('Escape');
 assert.equal(list.hidden,true);
 input.value='https://user:secret@github.com/public/board';input.oninput();
 assert.ok(list.children.every(row=>row.className!=='link-suggestion'));
 assert.equal(submissions().length,2);
});

test('offline project search still shows local suggestions without offering link opens',async()=>{
 const f=fixture({networkEnabled:false,entries:[remote,local]});await tick();
 const input=f.get('searchProjects'),list=f.get('projectSuggestions');
 input.value='bench';input.oninput();
 assert.equal(list.children.length,1);
 assert.equal(list.children[0].className,'recent-suggestion');
 input.value='https://github.com/public/board';input.oninput();
 assert.equal(list.hidden,true);
 assert.equal(f.get('openOnline').disabled,true);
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

test('dashboard compatibility reports local file version, feature limits, and parser diagnostics',async()=>{
 const f=fixture({globals:{KiCadFileCompatibility:require('../file-compatibility.js'),KiCadDesignDiff:require('../design-diff.js')}});
 await tick();
 const before=f.calls.length;
 f.get('dashboardCompatibility').onclick();
 assert.equal(f.get('compatibilityDialog').open,true);
 const features=f.get('compatibilityFeatures'),warning=f.get('compatibilityWarnings'),upgrade=f.get('compatibilityUpgrade');
 const badges=()=>features.children.map(row=>row.children[1].textContent);
 assert.ok(badges().includes('KiCad 9+'));
 assert.equal(upgrade.hidden,true);
 const input=f.get('compatibilityInput');
 input.files=[{name:'power.kicad_sch',size:125,text:async()=>'(kicad_sch (version 20231120) (generator_version "8.0.9") (future_geometry))'}];
 await input.onchange();
 assert.equal(f.get('compatibilitySource').textContent,'power.kicad_sch · KiCad 8.0.9 · Format 20231120');
 assert.ok(badges().includes('Supported'));
 assert.ok(badges().includes('Newer KiCad required'));
 assert.match(warning.children[0].textContent,/future_geometry/);
 assert.equal(upgrade.hidden,false);
 input.files=[{name:'broken.kicad_pcb',size:20,text:async()=>'(kicad_pcb'}];
 await input.onchange();
 assert.match(f.get('compatibilitySource').textContent,/Incomplete KiCad/);
 assert.equal(upgrade.hidden,true);
 assert.equal(warning.hidden,true);
 assert.equal(f.calls.length,before);
 f.get('compatibilityClose').onclick();
 assert.equal(f.get('compatibilityDialog').open,false);
});

test('dashboard theme toggle updates body dataset and aria-pressed without localStorage errors',async()=>{
 const f=fixture({entries:[]});await tick();
 f.get('dashboardTheme').onclick();
 assert.equal(f.get('dashboardTheme').attributes['aria-pressed'],'true');
 assert.equal(f.get('dashboardTheme').textContent,'Dark theme');
 f.get('dashboardTheme').onclick();
 assert.equal(f.get('dashboardTheme').attributes['aria-pressed'],'false');
 assert.equal(f.get('dashboardTheme').textContent,'Light theme');
});

test('Dashboard header contains the engineering tools with shared controls and groups support links under Help',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../dashboard.html'),'utf8');
 const header=html.match(/<header class="topbar">[\s\S]*?<\/header>/)[0];
 assert.equal((header.match(/class="header-control(?: header-help-control)?"/g)||[]).length,5);
 assert.match(header,/<a [^>]*href="calculator-viewer\.html"[^>]*data-icon="calculator"[^>]*>/);
 assert.match(header,/<a [^>]*href="gerber-viewer\.html"[^>]*data-icon="layers"[^>]*>/);
 assert.match(html,/<details class="dashboard-help">[\s\S]*?href="terms\.html"[\s\S]*?data-product-about[\s\S]*?<\/details>/);
});

test('dashboard Help closes on Escape, outside clicks, and activation',async()=>{
 const helpEvents=new Map(),actionEvents=new Map(),trigger={focus(){this.focused=true;}};
 const action={addEventListener:(type,listener)=>actionEvents.set(type,listener)};
 const help={open:true,querySelector:()=>trigger,querySelectorAll:()=>[action],
  addEventListener:(type,listener)=>helpEvents.set(type,listener),contains:target=>[help,trigger,action].includes(target)};
 const f=fixture({help});await tick();
 f.documentEvents.get('pointerdown')({target:action});
 assert.equal(help.open,true);
 helpEvents.get('keydown')({key:'Escape',preventDefault(){this.prevented=true;},stopPropagation(){}});
 assert.equal(help.open,false);assert.equal(trigger.focused,true);
 help.open=true;f.documentEvents.get('pointerdown')({target:{}});
 assert.equal(help.open,false);
 help.open=true;actionEvents.get('click')();
 assert.equal(help.open,false);
 help.open=true;helpEvents.get('focusout')({relatedTarget:{}});
 assert.equal(help.open,false);
});

test('API-free Drive and public Bitbucket imports request exact origins and hand off snapshots',async()=>{
 const parked=[],grants=[],messages=[],routes=[],imports=[];
 const driveUrl='https://drive.google.com/drive/folders/folder';
 const cloud=require('../cloud-import.js'),driveEntries=[{path:'main.kicad_sch'}];
 const driveResult={project:{name:'Drive project'}},bitbucketResult={project:{name:'Bitbucket project'}};
 const f=fixture({globals:{
  KiCadGitSnapshot:require('../git-snapshot.js'),
  KiCadCloudImport:{fetchCloudEntries:async(url,{requestPermission})=>{
   assert.equal(url,driveUrl);
   await requestPermission([cloud.resolveCloudUrl(url).origin]);
   return {entries:driveEntries,stripFolder:false};
  }},
  KiCadLocalImport:{readFiles:async(entries,options)=>{imports.push([entries,options.stripFolder]);return driveResult;}},
  KiCadLocalHandoff:{save:async payload=>{parked.push(payload);return 'safe-token';}},
  KiCadChunkedReplies:{send:async(_runtime,request)=>{messages.push(request);return {ok:true,result:bitbucketResult};}},
  location:{assign:url=>routes.push(url)},chrome:{runtime:{sendMessage:async()=>({ok:true,result:{networkEnabled:true,entries:[]}})},
   permissions:{request:async value=>{grants.push([...value.origins]);return true;}}}
 }});
 await tick();
 f.get('searchProjects').value=driveUrl;
 f.get('searchProjects').oninput();
 assert.equal(f.get('driveSettings').hidden,true);
 await f.get('openProject').onsubmit({preventDefault(){}});
 assert.deepEqual(grants,[['https://drive.google.com/*']]);
 assert.deepEqual(imports,[[driveEntries,false]]);
 assert.deepEqual(messages,[]);
 assert.deepEqual(parked,[driveResult]);
 assert.equal(routes[0],'local-viewer.html?handoff=safe-token');

 const bitbucketUrl='https://bitbucket.org/example/board';
 f.get('searchProjects').value=bitbucketUrl;
 f.get('searchProjects').oninput();
 await f.get('openProject').onsubmit({preventDefault(){}});
 assert.deepEqual(grants[1],['https://api.bitbucket.org/*']);
 assert.equal(messages[0].sourceKind,'bitbucket');
 assert.equal(messages[0].url,bitbucketUrl);
 assert.equal('driveKey' in messages[0],false);
 assert.deepEqual(parked,[driveResult,bitbucketResult]);
 assert.equal(routes[1],'local-viewer.html?handoff=safe-token');
});
