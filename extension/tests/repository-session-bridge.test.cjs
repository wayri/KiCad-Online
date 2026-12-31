const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const code=fs.readFileSync(path.join(__dirname,'../repository-session-bridge.js'),'utf8');
function harness(readOverride){let listener,registrations=0,calls=[];const context={AbortController,URL,console,location:{origin:'https://github.com',href:'https://github.com/owner/private'},document:{querySelectorAll:()=>[],querySelector:()=>null},chrome:{runtime:{id:'ours',onMessage:{addListener(fn){listener=fn;registrations++;}}}},KiCadGitHubSessionReader:{create:({signal})=>({read:async message=>{calls.push({message,signal});if(readOverride)return readOverride(message,signal);if(message.path==='denied')throw Error('SECRET PRIVATE PATH');return {sha:'a'.repeat(40),items:[]};}})}};vm.runInNewContext(code,context);return {context,calls,get registrations(){return registrations;},again:()=>vm.runInNewContext(code,context),send(message,sender={id:'ours'}){return new Promise(resolve=>{if(!listener(message,sender,resolve))resolve(null);});}};}
test('on-demand GitLab launch reads the exact slash branch and blob path from the host app',async()=>{
 const h=harness(),origin='https://gitlab.com',repository='group/team/board',ref='feature/power',file='hw/board.kicad_pcb';
 h.context.KiCadGitHub=require('../parsing.js');
 h.context.location={origin,href:origin+'/'+repository+'/-/blob/'+ref+'/'+file};
 h.context.document.querySelector=()=>({dataset:{projectPath:repository,blobPath:file,originalBranch:ref}});
 const hint=await h.send({type:'projectLaunchContext'});
 assert.equal(hint.head,ref);assert.equal(hint.file,file);assert.equal(hint.repository,repository);
 h.context.location.href=origin+'/'+repository+'/-/tree/'+ref+'/hw';
 assert.equal((await h.send({type:'projectLaunchContext'})).ref,ref);
});
test('GitHub launch preserves slash refs when the host only provides refInfo',async()=>{
 const h=harness(),ref='feature/pcb';
 h.context.KiCadGitHub=require('../parsing.js');
 h.context.document.querySelectorAll=()=>[{textContent:JSON.stringify({refInfo:{name:ref}})}];
 for(const file of ['README.md','board.kicad_pcb']){
  h.context.location.href='https://github.com/owner/private/blob/'+ref+'/hw/'+file;
  assert.equal((await h.send({type:'projectLaunchContext'})).ref,ref);
 }
});
test('on-demand bridge never accepts website/foreign senders and duplicate installation is inert',async()=>{const h=harness();h.again();assert.equal(h.registrations,1);for(const sender of [{id:'foreign'},{id:'ours',tab:{id:1}}])assert.equal(await h.send({type:'github-session-read'},sender),null);assert.equal(h.calls.length,0);});
test('bridge forwards source bytes only through isolated reader and keeps private errors opaque',async()=>{const h=harness();const reply=await h.send({type:'github-session-read',repository:'owner/private',ref:'a'.repeat(40),action:'file',path:'board.kicad_pcb'});assert.equal(reply.ok,true);assert.equal(h.calls.length,1);const denied=await h.send({type:'github-session-read',path:'denied'});assert.equal(denied.ok,false);assert.doesNotMatch(denied.error,/SECRET|PRIVATE PATH/);assert.match(denied.error,/SSO/);});
test('default installation has no permanent repository host grants or automatic scripts',()=>{const m=JSON.parse(fs.readFileSync(path.join(__dirname,'../manifest.json'),'utf8'));assert.deepEqual(m.host_permissions,[]);assert.deepEqual(m.content_scripts,[]);assert.deepEqual(m.web_accessible_resources.flatMap(r=>r.resources),['project-launcher.html','project-viewer.html','browser-viewer.html','gerber-viewer.html']);assert.ok(m.permissions.includes('activeTab'));assert.equal(m.permissions.includes('cookies'),false);});


test('bridge preserves only static known denial codes without leaking provider text',async()=>{const h=harness(async()=>{throw Object.assign(Error('SECRET SAML PAYLOAD'),{code:'GITLAB_SAML_REQUIRED'});});const reply=await h.send({type:'github-session-read'});assert.equal(reply.code,'GITLAB_SAML_REQUIRED');assert.match(reply.error,/SSO/);assert.doesNotMatch(reply.error,/SECRET/);});
test('policy row diagnostics display fixed structural labels without forwarding arbitrary details',async()=>{
 for(const details of [['header','link-label','SECRET URL',null,{}],['no-name-link','link-origin'],['__proto__','constructor'],'SECRET',Array(64).fill('header'),null]){
  const h=harness(async()=>{throw Object.assign(Error('SECRET raw HTML'),{code:'GITHUB_POLICY_ROWS',policyRowIssues:details});}),reply=await h.send({type:'github-session-read'});
  assert.equal(reply.code,'GITHUB_POLICY_ROWS');assert.doesNotMatch(reply.error,/SECRET|raw HTML|__proto__|constructor/);assert.equal(reply.policyRowIssues,undefined);
  if(Array.isArray(details)&&details[0]==='header'&&details.length<=11)assert.match(reply.error,/Row checks: unsupported header, filename label\./);
  else if(Array.isArray(details)&&details[0]==='no-name-link')assert.match(reply.error,/Row checks: missing filename link, link origin\./);
  else assert.doesNotMatch(reply.error,/Row checks:/);
 }
 const h=harness(async()=>{throw Object.assign(Error('SECRET'),{code:'GITHUB_WEBSITE_DENIED',policyRowIssues:['header']});});assert.doesNotMatch((await h.send({type:'github-session-read'})).error,/Row checks:/);
});
test('structural footer and later-cell diagnostics expose only fixed labels',async()=>{
 const h=harness(async()=>{throw Object.assign(Error('PRIVATE filename and URL'),{code:'GITHUB_POLICY_ROWS',policyRowIssues:['no-name-link','row-footer-marker','row-last','row-single-cell','row-button-one','footer-bad-wrapper','row-empty-first-cell','row-later-file-link','PRIVATE']});});
 const reply=await h.send({type:'github-session-read'});assert.match(reply.error,/known footer marker, last row, one cell, one button, footer wrapper differs, blank first cell, file link in later cell/);assert.doesNotMatch(reply.error,/PRIVATE|filename and URL/);assert.equal(reply.policyRowIssues,undefined);
});
test('GitHub diagnostics distinguish missing tree metadata, network failure, stale revisions and real denials without leaking private errors',async()=>{
 for(const [code,pattern]of [['GITHUB_TREE_UNAVAILABLE',/branch\/folder metadata/],['GITHUB_WEBSITE_NETWORK',/network layer/],['GITHUB_REVISION_MISMATCH',/different revision/],['GITHUB_WEBSITE_DENIED',/401\/403/],['GITHUB_WEBSITE_NOT_FOUND',/404/],['GITHUB_READ_TIMEOUT',/timed out/]]){
  const h=harness(async()=>{throw Object.assign(Error('SECRET signed-url=token'),{code});}),reply=await h.send({type:'github-session-read'});
  assert.equal(reply.code,code);assert.match(reply.error,pattern);assert.doesNotMatch(reply.error,/SECRET|signed-url|token/);
 }
});
test('bridge bounds concurrent bytes before starting readers and releases reservation after completion',async()=>{const finish=[];const h=harness(()=>new Promise(resolve=>finish.push(resolve))),request={type:'github-session-read',limit:64*1024*1024},a=h.send(request),b=h.send(request);await new Promise(setImmediate);const denied=await h.send(request);assert.equal(denied.ok,false);assert.equal(denied.code,'SESSION_BUSY');assert.match(denied.error,/budget/);assert.equal(h.calls.length,2);finish.splice(0).forEach(resolve=>resolve(null));await Promise.all([a,b]);await new Promise(setImmediate);const c=h.send(request);await new Promise(setImmediate);assert.equal(h.calls.length,3);finish[0](null);assert.equal((await c).ok,true);});

test('size diagnostics expose only fixed stage text and a validated effective byte limit',async()=>{
 for(const [code,cap,pattern]of [['GITHUB_PAGE_TOO_LARGE',8*1024*1024,/page metadata/],['GITHUB_SOURCE_TOO_LARGE',256*1024*1024,/source file/],['GITHUB_ASSET_TOO_LARGE',32*1024*1024,/binary asset/],['GITHUB_HISTORY_TOO_LARGE',4*1024*1024,/history feed/],['GITHUB_POLICY_TOO_LARGE',128*1024,/comment policy file/],['GITHUB_JSON_PAYLOAD_LIMIT',0,/too many JSON/]]){
  for(const limit of [1,cap,cap+1,0,-1,1.5,NaN,Infinity,'SECRET',undefined]){
   const h=harness(async()=>{throw Object.assign(Error('SECRET signed-url=token'),{code,limit});}),reply=await h.send({type:'github-session-read'});
   assert.equal(reply.code,code);assert.match(reply.error,pattern);assert.doesNotMatch(reply.error,/SECRET|signed-url|token/);
   assert.equal(reply.error.includes(' Limit: '),cap>0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=cap);
   if(cap>0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=cap)assert.ok(reply.error.endsWith(' Limit: '+limit+' bytes.'));
  }
 }
});
test('website review mutations accept only the background worker and sanitize unknown errors',async()=>{
 const h=harness();h.context.chrome.runtime.getURL=path=>'chrome-extension://ours/'+path;
 let calls=0;h.context.KiCadGitHubSessionReview={create:()=>({dispatch:async()=>{calls++;return {messageId:'123'};}})};
 for(const action of ['prepare','verify','commit']){
  for(const sender of [{id:'ours',url:'chrome-extension://ours/session-reviews.html'},{id:'ours',url:'chrome-extension://ours/background.js',tab:{id:1}},{id:'other',url:'chrome-extension://ours/background.js'}])assert.equal(await h.send({type:'github-session-review',action},sender),null);
  assert.equal((await h.send({type:'github-session-review',action},{id:'ours',url:'chrome-extension://ours/background.js'})).ok,true);
 }
 assert.equal(calls,3);
});
test('review bridge distinguishes known pre-click rejection from uncertainty and hides unknown codes',async()=>{
 for(const code of ['WEBSITE_REVIEW_UNAVAILABLE','WEBSITE_REVIEW_UNCERTAIN','SECRET_CODE']){
  const h=harness();h.context.chrome.runtime.getURL=path=>'chrome-extension://ours/'+path;
  h.context.KiCadGitHubSessionReview={create:()=>({dispatch:async()=>{throw Object.assign(Error(code==='SECRET_CODE'?'SECRET text':'Draft changed. Nothing sent.'),{code});}})};
  const result=await h.send({type:'github-session-review',action:'commit-create'},{id:'ours',url:'chrome-extension://ours/background.js'});
  assert.equal(result.ok,false);assert.equal(result.code,code==='SECRET_CODE'?undefined:code);assert.doesNotMatch(result.error,/SECRET/);
 }
});

test('modern GitLab revision picker disambiguates tree and blob launches without app data',async()=>{
 const h=harness(),origin='https://gitlab.com',repository='kicad/code/kicad',base=origin+'/'+repository+'/-/';
 h.context.KiCadGitHub=require('../parsing.js');
 const button=(innerText,visible=true,picker=true)=>({innerText,getClientRects:()=>visible?[{}]:[],closest:s=>s.includes('#js-repository-tree')&&picker?{}:null,querySelector:()=>null});
 let buttons=[];
 h.context.document.querySelectorAll=s=>s.includes('dropdown-toggle-btn-')?buttons:[];
 const hint=()=>h.send({type:'projectLaunchContext'});
 for(const ref of ['10.0','feature/video']){
  buttons=[button(ref),button('feature',false),button('feature',true,false)];
  h.context.location={origin,href:base+'tree/'+ref+'/demos/video?ref_type=heads'};
  assert.deepEqual(await hint(),{ref});
  h.context.location.href=base+'blob/'+ref+'/demos/video/video.kicad_sch';
  assert.deepEqual(await hint(),{head:ref,repository,file:'demos/video/video.kicad_sch'});
  buttons.push(button(ref+'/demos'));
  assert.equal(await hint(),null);
  buttons=[button(ref.slice(0,-1)),button('stale'),button(ref,false),button(ref,true,false)];
  assert.equal(await hint(),null);
 }
});
