const test=require('node:test'),assert=require('node:assert/strict');
const {create,treeData}=require('../github-session-reader.js');
const sha='a'.repeat(40),repo='owner/private';
const tree=(path='',items=[])=>[{payload:{codeViewTreeRoute:{path:path||'/',refInfo:{name:'feature/board',currentOid:sha},tree:{items,totalCount:items.length}}}}];
const response=(text,url,type='text/plain')=>{const r=new Response(text,{headers:{'content-type':type}});Object.defineProperty(r,'url',{value:url});return r;};
test('oversized GitHub error pages preserve HTTP access failures instead of reporting source or metadata size errors',async()=>{
 for(const action of ['commit','policy'])for(const [status,code]of [[401,'GITHUB_WEBSITE_DENIED'],[403,'GITHUB_WEBSITE_DENIED'],[404,'GITHUB_WEBSITE_NOT_FOUND'],[429,'GITHUB_WEBSITE_RATE_LIMIT'],[500,'GITHUB_WEBSITE_UNREADABLE']]){
  let cancelled=0,parsed=0;const reader=create({location:{href:'https://github.com/'+repo},parseHTML:()=>{parsed++;throw Error('An error page must not establish policy absence');},fetch:async()=>new Response(new ReadableStream({cancel(){cancelled++;}}),{status,headers:{'content-type':'text/html','content-length':String(2*1024*1024)}})});
  await assert.rejects(reader.read({repository:repo,ref:action==='policy'?'HEAD':sha,action}),error=>error.code===code);
  assert.equal(cancelled,1);assert.equal(parsed,0);
 }
});
test('failed-page classification preserves cancellation and body network failures',async()=>{
 const controller=new AbortController(),cancelled=create({location:{href:'https://github.com/'+repo},signal:controller.signal,fetch:async()=>new Response(new ReadableStream({cancel(){controller.abort();}}),{status:404})});
 await assert.rejects(cancelled.read({repository:repo,ref:sha,action:'commit'}),error=>error.code==='GITHUB_READ_CANCELLED');
 const network=create({location:{href:'https://github.com/'+repo},fetch:async()=>new Response(new ReadableStream({start(stream){stream.error(new TypeError('network failure'));}}),{status:500})});
 await assert.rejects(network.read({repository:repo,ref:sha,action:'commit'}),error=>error.code==='GITHUB_WEBSITE_NETWORK');
});
test('history feed stays on exact repository website with no API and supports explicit branch',async()=>{
 let called=0;const api=create({location:{href:'https://github.com/'+repo},fetch:async(url,options)=>{called++;assert.equal(url,'https://github.com/'+repo+'/commits/feature%2Fboard.atom');assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');return response('<feed xmlns="http://www.w3.org/2005/Atom"/>',url,'application/atom+xml');}});
 assert.deepEqual(await api.read({repository:repo,ref:'feature/board',action:'history'}),{ref:'feature/board',content:'<feed xmlns="http://www.w3.org/2005/Atom"/>'});assert.equal(called,1);
 await assert.rejects(api.read({repository:'foreign/repo',ref:sha,action:'history'}),/tab/);assert.equal(called,1);
});
test('pinned history falls back to the authenticated HTML list when its Atom response is unavailable',async()=>{
 const prefix='https://github.com/'+repo+'/commits/'+sha,urls=[],parent='b'.repeat(40);
 const payload={commitsRefRoute:{repo:{ownerLogin:'owner',name:'private'},refInfo:{name:sha,refType:'tree',currentOid:sha},currentCommit:{oid:sha},commitGroups:[{commits:[sha,parent].map(oid=>({oid,url:'/'+repo+'/commit/'+oid,shortMessage:'Saved revision',committedDate:'2026-11-09T10:03:00Z',authors:[{login:'owner',token:'never-forward'}]}))}]}};
 const make=(html=prefix+'/',status=200)=>create({location:{href:'https://github.com/'+repo+'/tree/main'},fetch:async(url,options)=>{
  urls.push(url);assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');
  if(url===prefix+'.atom')return new Response('Not found',{status:404});
  assert.equal(url,prefix+'/');
  if(status!==200)return new Response('',{status});
  return response('<script type="application/json">'+JSON.stringify({payload})+'</script>',html,'text/html');
 }});
 const data=await make().read({repository:repo,ref:sha,action:'history'});
 assert.deepEqual(data,{ref:sha,commits:[sha,parent].map(oid=>({sha:oid,message:'Saved revision',date:'2026-11-09T10:03:00Z',author:'owner'}))});
 assert.deepEqual(urls,[prefix+'.atom',prefix+'/']);
 await assert.rejects(make('https://github.com/login').read({repository:repo,ref:sha,action:'history'}),error=>error.code==='GITHUB_HISTORY_UNAVAILABLE');
 await assert.rejects(make(prefix+'/',403).read({repository:repo,ref:sha,action:'history'}),error=>error.code==='GITHUB_WEBSITE_DENIED');
 payload.commitsRefRoute.commitGroups[0].commits[0].url='/foreign/repo/commit/'+sha;
 await assert.rejects(make().read({repository:repo,ref:sha,action:'history'}),error=>error.code==='GITHUB_HISTORY_UNAVAILABLE');
});
test('branch and commit metadata use exact website URLs, strip session fields and forbid redirects',async()=>{
 const repository='wayri/KiCad-Online',branches=require('./fixtures/github-history/github-all-branches-observed.json'),commit=require('./fixtures/github-history/github-commit-observed.json'),ref=commit.payload.commitRoute.commit.oid,calls=[];
 const api=create({location:{href:'https://github.com/'+repository},fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');assert.equal(init.headers,undefined);const value=url.endsWith('/branches/all')?branches:commit;return response('<script type="application/json">'+JSON.stringify({...value,csrf_tokens:{secret:'must-not-leave-tab'},currentUser:{login:'private'}})+'</script>',url,'text/html');}});
 const listing=await api.read({repository,ref:'main',action:'branches'}),detail=await api.read({repository,ref,action:'commit'});assert.equal(listing.branches.length,20);assert.deepEqual(detail.parents,commit.payload.commitRoute.commit.parents);assert.equal(JSON.stringify([listing,detail]).includes('must-not-leave-tab'),false);assert.deepEqual(calls,['https://github.com/'+repository+'/branches/all','https://github.com/'+repository+'/commit/'+ref]);
 for(const message of [{repository:'foreign/repo',ref,action:'commit'},{repository,ref:'main',action:'commit'},{repository,ref,action:'commit',path:'other'}])await assert.rejects(api.read(message));assert.equal(calls.length,2);
 for(const target of ['https://github.com/login','https://github.com/foreign/repo/commit/'+ref]){const wrong=create({location:{href:'https://github.com/'+repository},fetch:async()=>response('html',target,'text/html')});await assert.rejects(wrong.read({repository,ref,action:'commit'}),/different/);}
});
test('commit metadata rejects oversized responses and Stop cancels a stalled body',async()=>{
 const make=fetch=>create({location:{href:'https://github.com/'+repo},fetch});
 const huge=make(async url=>{const value=response('',url,'text/html');value.headers.set('content-length',String(8*1024*1024+1));return value;});await assert.rejects(huge.read({repository:repo,ref:sha,action:'commit'}),/size limit/);
 const controller=new AbortController();let cancelled=0;const stalled=create({location:{href:'https://github.com/'+repo},signal:controller.signal,fetch:async url=>response(new ReadableStream({cancel(){cancelled++;}}),url,'text/html')});const pending=stalled.read({repository:repo,ref:sha,action:'commit'});await new Promise(resolve=>setImmediate(resolve));controller.abort();await assert.rejects(pending,/cancelled/);assert.equal(cancelled,1);
});

test('size diagnostics distinguish stages and cancel declared or streamed overflow without retaining stream locks',async()=>{
 const cases=[['commit','GITHUB_PAGE_TOO_LARGE',8*1024*1024],['file','GITHUB_SOURCE_TOO_LARGE',1024],['asset','GITHUB_ASSET_TOO_LARGE',1024],['history','GITHUB_HISTORY_TOO_LARGE',4*1024*1024],['policy','GITHUB_POLICY_TOO_LARGE',128*1024]];
 for(const [action,code,limit]of cases)for(const declared of [true,false]){
  let cancelled=0,pulls=0,overflowResponse;const chunk=new Uint8Array(1024),policyTree=tree('',[{path:'.kicad-review-policy.json',contentType:'file'}]);
  const api=create({location:{href:'https://github.com/'+repo},parseHTML:()=>[...policyTree,{githubWebsiteAccount:'reviewer'}],fetch:async url=>{
   if(action==='policy'&&url==='https://github.com/'+repo)return response('html',url,'text/html');
   const body=new ReadableStream({pull(controller){pulls++;if(!declared)controller.enqueue(chunk);},cancel(){cancelled++;}});
   overflowResponse=response(body,url,action==='history'?'application/atom+xml':action==='commit'?'text/html':'text/plain');
   overflowResponse.headers.set('content-length',String(declared?limit+1:1));return overflowResponse;
  }});
  await assert.rejects(api.read({repository:repo,ref:action==='policy'?'HEAD':sha,action,...(['file','asset'].includes(action)?{path:'board.kicad_pcb',limit}:{})}),error=>error.code===code&&error.limit===limit);
  assert.equal(cancelled,1,action+' cancellation');assert.equal(overflowResponse.body.locked,false,action+' released lock');
  if(!declared)assert.ok(pulls>1,'streamed bytes, not the small declared length, enforce the cap');
 }
});

test('source reads accept the exact byte limit and preserve overflow diagnostics when cancellation fails',async()=>{
 let fetched;const api=create({location:{href:'https://github.com/'+repo},fetch:async url=>{fetched=response('ok',url);return fetched;}});
 assert.equal((await api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:2})).content,'ok');assert.equal(fetched.body.locked,false);
 for(const declared of [true,false]){
  const failed=create({location:{href:'https://github.com/'+repo},fetch:async url=>{fetched=response(new ReadableStream({pull(controller){if(!declared)controller.enqueue(new Uint8Array(3));},cancel(){throw Error('PRIVATE cancellation payload');}}),url);if(declared)fetched.headers.set('content-length','3');return fetched;}});
  await assert.rejects(failed.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:2}),error=>error.code==='GITHUB_SOURCE_TOO_LARGE'&&error.limit===2&&!error.message.includes('PRIVATE'));assert.equal(fetched.body.locked,false);
 }
});

test('JSON payload-count exhaustion has its own code and keeps the existing count cap',async()=>{
 const {htmlObjects}=require('../github-session-reader.js'),script='<script type="application/json">{}</script>';
 assert.equal(htmlObjects(script.repeat(100)).length,100);
 const api=create({location:{href:'https://github.com/'+repo},fetch:async url=>response(script.repeat(101),url,'text/html')});
 await assert.rejects(api.read({repository:repo,ref:sha,action:'commit'}),error=>error.code==='GITHUB_JSON_PAYLOAD_LIMIT'&&error.limit===undefined);
});
test('session reads stay in the repository tab, pin branch revisions and strip page metadata',async()=>{
 const calls=[],api=create({location:{href:'https://github.com/owner/private/blob/feature/board/main.kicad_pcb'},parseHTML:()=>tree(),fetch:async(url,init)=>{calls.push({url,init});return response('html',url);}});
 const result=await api.read({repository:repo,ref:'feature/board',action:'resolve'});
 assert.deepEqual(result,{sha,items:[]});assert.match(calls[0].url,/tree\/feature%2Fboard$/);assert.equal(calls[0].init.credentials,'same-origin');assert.equal(calls[0].init.redirect,'error');assert.equal(calls[0].init.headers,undefined);
 await assert.rejects(api.read({repository:'someone/else',ref:sha,action:'resolve'}),/tab/);
 await assert.rejects(api.read({repository:repo,ref:'main',action:'file',path:'main.kicad_pcb'}),/pinned/);
});
test('directory parsing rejects stale commits, incomplete listings and traversal, preserving symlink identity for exclusion',()=>{
 assert.throws(()=>treeData(tree(),'b'.repeat(40),''),/different revision/);
 const incomplete=tree();incomplete[0].payload.codeViewTreeRoute.tree.totalCount=1;assert.throws(()=>treeData(incomplete,sha,''),/incomplete/);
 assert.throws(()=>treeData(tree('',[{path:'../secret',contentType:'file'}]),sha,''),/unsafe/);
 const result=treeData(tree('',[{path:'link',contentType:'symlink'}]),sha,'');assert.equal(result.items[0].type,'symlink');
});

test('HEAD discovery reuses embedded repository page data without any network request',async()=>{
 let calls=0;
 const api=create({location:{href:'https://github.com/owner/private'},parseDocument:()=>tree('',[{path:'design',contentType:'directory'}]),fetch:async()=>{calls++;throw Error('No fetch expected');}});
 assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'resolve'}),{sha,items:[{path:'design',type:'directory'}]});
 assert.equal(calls,0);
 const stale=create({location:{href:'https://github.com/owner/private'},parseDocument:()=>tree(),parseHTML:()=>tree(),fetch:async(url)=>{calls++;return response('html',url);}});
 await assert.rejects(stale.read({repository:repo,ref:'b'.repeat(40),action:'resolve'}),/different revision/);
 assert.equal(calls,1);
});

test('signed-in hash model filenames remain encoded path data, not URL fragments',async()=>{
 const path='models/IC#PBF.STEP',suffix='/'+repo+'/'+sha+'/models/IC%23PBF.STEP',calls=[];
 const api=create({location:{href:'https://github.com/'+repo},fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');return response(new Uint8Array([0,1,2]),'https://raw.githubusercontent.com'+suffix);}});
 assert.deepEqual(await api.read({repository:repo,ref:sha,action:'asset',path,limit:16}),{base64:'AAEC',sha});assert.deepEqual(calls,['https://github.com/'+repo+'/raw/'+sha+'/models/IC%23PBF.STEP']);
});
test('session binary assets preserve exact bytes and reject unrelated redirect destinations',async()=>{
 const bytes=new Uint8Array([0,255,128,10]);
 const api=create({location:{href:'https://github.com/owner/private'},fetch:async()=>response(bytes,'https://raw.githubusercontent.com/owner/private/'+sha+'/model.step')});
 assert.deepEqual(await api.read({repository:repo,ref:sha,action:'asset',path:'model.step',limit:16}),{base64:'AP+ACg==',sha});
 const wrong=create({location:{href:'https://github.com/owner/private'},fetch:async()=>response(bytes,'https://evil.example/model.step')});
 await assert.rejects(wrong.read({repository:repo,ref:sha,action:'asset',path:'model.step',limit:16}),/download/);
});

test('LFS media redirects are asset-only and bound to the exact immutable repository path',async()=>{
 const path='models/IC#PBF.STEP',suffix='/media/'+repo+'/'+sha+'/models/IC%23PBF.STEP',url='https://media.githubusercontent.com'+suffix+'?token=test-only';
 const bytes=new Uint8Array([0,1,2]),make=final=>create({location:{href:'https://github.com/'+repo},fetch:async()=>response(bytes,final)});
 assert.deepEqual(await make(url).read({repository:repo,ref:sha,action:'asset',path,limit:16}),{base64:'AAEC',sha});
 for(const final of [url.replace('/'+repo+'/', '/other/repo/'),url.replace(sha,'b'.repeat(40)),url.replace('IC%23PBF','different'),url.replace('media.githubusercontent.com','evil.example'),url.replace('media.githubusercontent.com','media.githubusercontent.com:444'),url.replace('https:','http:'),url.replace('/media/','/mediaevil/'),url.replace('/media/','/other/'),url+'#fragment',url.replace('https://','https://user:password@')])await assert.rejects(make(final).read({repository:repo,ref:sha,action:'asset',path,limit:16}),/download/);
 await assert.rejects(make(url).read({repository:repo,ref:sha,action:'file',path,limit:16}),/download/);
 await assert.rejects(make(url).read({repository:repo,ref:sha,action:'asset',path,limit:2}),/limit/);
});

test('HEAD never reuses a feature-branch tab as the default branch',async()=>{
 let calls=0;const feature=tree();feature[0].payload.codeViewTreeRoute.refInfo={name:'feature/board',currentOid:'b'.repeat(40)};
 const main=tree();main[0].payload.codeViewTreeRoute.refInfo={name:'main',currentOid:sha};
 const api=create({location:{href:'https://github.com/owner/private/tree/feature/board'},parseDocument:()=>feature,parseHTML:()=>main,fetch:async url=>{calls++;assert.equal(url,'https://github.com/owner/private');return response('html',url);}});
 assert.equal((await api.read({repository:repo,ref:'HEAD',action:'resolve'})).sha,sha);assert.equal(calls,1);
});

test('repository-root payload variants are read without treating root data as a subfolder',()=>{
 const route=tree()[0].payload.codeViewTreeRoute;
 for(const payload of [{codeViewRepoRoute:route},{refInfo:route.refInfo,tree:route.tree}]){
  assert.equal(treeData([{payload}],'HEAD','').sha,sha);
  assert.throws(()=>treeData([{payload}],sha,'design'),/readable/);
 }
});
test('raw download accepts only the exact pinned source and never returns signed URLs',async()=>{
 let init;
 const api=create({location:{href:'https://github.com/owner/private'},fetch:async(url,options)=>{init=options;return response('(kicad_pcb)','https://raw.githubusercontent.com/owner/private/'+sha+'/board.kicad_pcb?token=temporary');}});
 assert.deepEqual(await api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:1024}),{content:'(kicad_pcb)',sha});assert.equal(init.credentials,'same-origin');assert.equal(init.headers,undefined);
 for(const path of ['../secret','/secret','a\\secret'])await assert.rejects(api.read({repository:repo,ref:sha,action:'file',path}),/read|file/);
});
test('login pages, unrelated redirects, invalid UTF8 and oversized bodies fail visibly',async()=>{
 for(const [body,url,type] of [['login','https://github.com/login','text/html'],['wrong','https://evil.test/file','text/plain'],['large data','https://raw.githubusercontent.com/owner/private/'+sha+'/board.kicad_pcb','text/plain']]){
  const api=create({location:{href:'https://github.com/owner/private'},fetch:async()=>response(body,url,type)});
  await assert.rejects(api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:2}),/download|size/);
 }
 const api=create({location:{href:'https://github.com/owner/private'},fetch:async()=>response(new Uint8Array([255]),'https://raw.githubusercontent.com/owner/private/'+sha+'/board.kicad_pcb')});
 await assert.rejects(api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:1024}),/encoded data/);
});
test('session Stop aborts its raw fetch and cancels a stalled response body',async()=>{
 const controller=new AbortController();let cancelled=0,transportSignal;
 const api=create({location:{href:'https://github.com/owner/private'},signal:controller.signal,fetch:async(url,init)=>{transportSignal=init.signal;const r=new Response(new ReadableStream({start(){},cancel(){cancelled++;}}));Object.defineProperty(r,'url',{value:'https://raw.githubusercontent.com/owner/private/'+sha+'/board.kicad_pcb'});return r;}});
 const pending=api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:1024});await new Promise(r=>setImmediate(r));controller.abort();await assert.rejects(pending,/cancelled/);assert.equal(cancelled,1);assert.equal(transportSignal.aborted,true);
});


test('live Ttl/vna2 compact directory metadata retains explicit safe navigation identity',()=>{
 // Anonymous GitHub HTML metadata observed2026-11-01; noAPI or repository files.
 // https://github.com/Ttl/vna2/tree/2cf0efb22da56a168a7f07bf5e2c30631343997b/fpga/vna/vna.srcs
 const directory='fpga/vna/vna.srcs',items=[{name:'constrs_1/new',path:directory+'/constrs_1/new',contentType:'directory',hasSimplifiedPath:true},{name:'sim_1/new',path:directory+'/sim_1/new',contentType:'directory',hasSimplifiedPath:true},{name:'sources_1',path:directory+'/sources_1',contentType:'directory'}],result=treeData(tree(directory,items),sha,directory);
 assert.deepEqual(result.items,[{path:directory+'/constrs_1/new',type:'directory',hasSimplifiedPath:true},{path:directory+'/sim_1/new',type:'directory',hasSimplifiedPath:true},{path:directory+'/sources_1',type:'directory'}]);
 for(const patch of [{hasSimplifiedPath:false},{hasSimplifiedPath:1},{contentType:'file'},{name:'other/new'},{name:'../new'},{path:'elsewhere/constrs_1/new'},{path:directory+'/constrs_1/../new'},{name:'constrs_1\\new'}])assert.throws(()=>treeData(tree(directory,[{...items[0],...patch}]),sha,directory),/unsafe/);
 assert.deepEqual(treeData(tree('',[{name:'design/board',path:'design/board',contentType:'directory',hasSimplifiedPath:true}]),sha,'').items,[{path:'design/board',type:'directory',hasSimplifiedPath:true}]);
});


test('private folder context resolves slash branch and pinned identity from its signed-in page without fetch or tokens',async()=>{
 let fetched=0;const api=create({location:{href:'https://github.com/'+repo+'/tree/feature/board/hw'},parseDocument:()=>tree('hw',[{path:'hw/private.kicad_pcb',contentType:'file'}]),fetch:async()=>{fetched++;throw Error('Anonymous fetch must not run');}}),result=await api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/feature/board/hw'});
 assert.deepEqual(result,{repository:repo,ref:'feature/board',directory:'hw',sha,items:[{path:'hw/private.kicad_pcb',type:'file'}]});assert.equal(fetched,0);await assert.rejects(api.read({repository:'foreign/repo',ref:'HEAD',action:'context',path:'tree/main/hw'}),/tab/);assert.equal(fetched,0);
});

test('private context may fetch only the exact same repository website with browser session and rejects opaque denials',async()=>{
 let requested;const api=create({location:{href:'https://github.com/'+repo},parseDocument:()=>[],parseHTML:()=>tree('hw'),fetch:async(url,init)=>{requested={url,init};return response('private metadata',url,'text/html');}});assert.equal((await api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/feature/board/hw'})).sha,sha);assert.equal(requested.url,'https://github.com/'+repo+'/tree/feature/board/hw');assert.equal(requested.init.credentials,'same-origin');assert.equal(requested.init.redirect,'error');assert.equal(requested.init.headers,undefined);
 const denied=create({location:{href:'https://github.com/'+repo},parseDocument:()=>[],fetch:async url=>{const r=response('Access denied',url,'text/html');Object.defineProperty(r,'status',{value:403});Object.defineProperty(r,'ok',{value:false});return r;}});await assert.rejects(denied.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/hw'}),/website access was denied/);
 for(const path of ['blob/main/file','tree/../secret','tree/main/../../other','https://evil.test/tree/main'])await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context',path}),/Invalid|Unsupported/);
});

test('private source files permit64MiB reviewed limits while binary assets remain capped at32MiB',async()=>{
 let fetched=0;const api=create({location:{href:'https://github.com/'+repo},fetch:async url=>{fetched++;return response('(kicad_pcb)','https://raw.githubusercontent.com/'+repo+'/'+sha+'/board.kicad_pcb');}});assert.equal((await api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:64*1024*1024})).content,'(kicad_pcb)');assert.equal(fetched,1);await assert.rejects(api.read({repository:repo,ref:sha,action:'file',path:'board.kicad_pcb',limit:256*1024*1024+1}),/Invalid/);await assert.rejects(api.read({repository:repo,ref:sha,action:'asset',path:'model.wrl',limit:32*1024*1024+1}),/Invalid/);assert.equal(fetched,1);
});

test('private context cancellation aborts a signed-in website read before returning metadata',async()=>{
 const controller=new AbortController();let aborted=false;const api=create({location:{href:'https://github.com/'+repo},signal:controller.signal,parseDocument:()=>[],fetch:async(url,init)=>new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>{aborted=true;reject(Error('cancelled'));}))}),pending=api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/hw'});controller.abort();await assert.rejects(pending,/cancelled/);assert.equal(aborted,true);
});

test('signed-in server-rendered table supplies pinned metadata without hydration JSON',()=>{
 const {documentObjects,treeData,contextData}=require('../github-session-reader.js');
 const link=href=>({getAttribute:()=>href}),row=(...urls)=>({querySelectorAll:()=>urls.map(link)});
 const doc={querySelectorAll:selector=>selector.startsWith('script')?[]:[link('/'+repo+'/commit/'+sha)],querySelector:selector=>selector.startsWith('table')?{textContent:'Name Last commit',querySelectorAll:()=>[row('/'+repo+'/tree/main/models'),row('/'+repo+'/blob/main/board.kicad_pcb','/'+repo+'/blob/main/board.kicad_pcb'),row('/foreign/repo/blob/main/leak.step')]}:{textContent:'main'}};
 const values=documentObjects(doc,'https://github.com/'+repo);
 assert.equal(contextData(values,repo).sha,sha);assert.deepEqual(treeData(values,sha,'').items,[{path:'models',type:'directory'},{path:'board.kicad_pcb',type:'file'}]);
 // The current directory commit may predate HEAD; never infer a branch SHA there.
 assert.deepEqual(documentObjects(doc,'https://github.com/'+repo+'/tree/main/hw'),[{githubFileTableContext:{repository:repo,ref:'main',directory:'hw'}}]);
 const pinned={...doc,querySelector:selector=>selector.startsWith('table')?{textContent:'Name',querySelectorAll:()=>[row('/'+repo+'/blob/'+sha+'/models/body.step')]}:{textContent:sha.slice(0,7)}};
 assert.deepEqual(treeData(documentObjects(pinned,'https://github.com/'+repo+'/tree/'+sha+'/models'),sha,'models').items,[{path:'models/body.step',type:'file'}]);
 assert.deepEqual(documentObjects(doc,'https://elsewhere.test/'+repo),[]);
});


test('classic nested tables resolve branch root before reading a pinned folder, including slash branches',async()=>{
 const {documentObjects}=require('../github-session-reader.js');
 for(const ref of ['main','feature/board']){
  const calls=[],lastChange='b'.repeat(40),location={href:'https://github.com/'+repo+'/tree/'+ref+'/hw/sub'};
  const doc={querySelectorAll:selector=>selector.startsWith('script')?[]:[{getAttribute:()=>'/'+repo+'/commit/'+lastChange}],querySelector:selector=>selector.startsWith('table')?{querySelectorAll:()=>[],textContent:'Files'}:{textContent:ref}};
  const rootTree=tree();rootTree[0].payload.codeViewTreeRoute.refInfo.name=ref;
  const api=create({location,parseDocument:()=>documentObjects(doc,location.href),fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');assert.equal(init.headers,undefined);return response('metadata',url);},parseHTML:(_html,url)=>url.endsWith('/tree/'+encodeURIComponent(ref))?rootTree:tree('hw/sub',[{path:'hw/sub/board.kicad_pcb',contentType:'file'}])});
  assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/'+ref+'/hw/sub'}),{repository:repo,ref,directory:'hw/sub',sha,items:[{path:'hw/sub/board.kicad_pcb',type:'file'}]});
  assert.deepEqual(calls,['https://github.com/'+repo+'/tree/'+encodeURIComponent(ref),'https://github.com/'+repo+'/tree/'+sha+'/hw/sub']);assert.ok(calls.every(url=>!url.includes(lastChange)));
 }
});

test('classic context hints cannot escape the requested repository, branch or folder',async()=>{
 for(const patch of [{repository:'foreign/repo'},{ref:'other'},{directory:'elsewhere'},{directory:'../secret'},{ref:'main/../other'},{ref:sha}]){
  let calls=0;const api=create({location:{href:'https://github.com/'+repo+'/tree/main/hw'},parseDocument:()=>[{githubFileTableContext:{repository:repo,ref:'main',directory:'hw',...patch}}],fetch:async()=>{calls++;throw Error('No fetch expected');}});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/hw'}),/Invalid/);assert.equal(calls,0);
 }
});

test('classic nested context rejects stale branch identity, stale pinned folders and redirected pages',async()=>{
 for(const failure of ['branch','folder','redirect']){
  let calls=0;const branch=tree(),folder=tree('hw');branch[0].payload.codeViewTreeRoute.refInfo.name=failure==='branch'?'other':'main';if(failure==='folder')folder[0].payload.codeViewTreeRoute.refInfo.currentOid='b'.repeat(40);
  const api=create({location:{href:'https://github.com/'+repo+'/tree/main/hw'},parseDocument:()=>[{githubFileTableContext:{repository:repo,ref:'main',directory:'hw'}}],fetch:async url=>{calls++;return response('metadata',failure==='redirect'?'https://github.com/foreign/repo':url);},parseHTML:()=>calls===1?branch:folder});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/hw'}),/different/);assert.equal(calls,failure==='folder'?2:1);
 }
});

test('classic nested context cancellation stops between branch resolution and folder fetch',async()=>{
 const controller=new AbortController();let calls=0;const branch=tree();branch[0].payload.codeViewTreeRoute.refInfo.name='main';
 const api=create({location:{href:'https://github.com/'+repo+'/tree/main/hw'},signal:controller.signal,parseDocument:()=>[{githubFileTableContext:{repository:repo,ref:'main',directory:'hw'}}],fetch:async url=>{calls++;return response('metadata',url);},parseHTML:()=>{controller.abort();return branch;}});
 await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/hw'}),/cancelled/);assert.equal(calls,1);
});

test('nested HARDWARE folder uses its rendered file table when hydration contains only a route shell',async()=>{
 const {documentObjects}=require('../github-session-reader.js'),repository='wayri/testrepo1',directory='HARDWARE/ESP32-PoE-hardware-revision-M2',href='https://github.com/'+repository+'/tree/main/'+directory;
 const shell={payload:{codeViewTreeRoute:{path:directory,refInfo:{name:'main',currentOid:sha}}}};
 const link=href=>({getAttribute:()=>href}),row=href=>({querySelectorAll:()=>[link(href)]});
 function doc(pinned=false){return {querySelectorAll:s=>s.startsWith('script')?[{textContent:JSON.stringify(shell)}]:[],querySelector:s=>s.startsWith('table')?{textContent:'Files',querySelectorAll:()=>[row('/'+repository+'/blob/'+(pinned?sha:'main')+'/'+directory+'/ESP32-PoE_Rev_M2.kicad_pcb')]}:{textContent:'main'}};}
 const calls=[],branch=tree();branch[0].payload.codeViewTreeRoute.refInfo.name='main';
 const api=create({location:{href},parseDocument:()=>documentObjects(doc(),href),fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');return response('metadata',url);},parseHTML:(_html,url)=>url.endsWith('/tree/main')?branch:documentObjects(doc(true),url)});
 const result=await api.read({repository,ref:'HEAD',action:'context',path:'tree/main/'+directory});
 assert.equal(result.ref,'main');assert.equal(result.sha,sha);assert.equal(result.directory,directory);
 assert.deepEqual(result.items,[{path:directory+'/ESP32-PoE_Rev_M2.kicad_pcb',type:'file'}]);
 assert.deepEqual(calls,['https://github.com/'+repository+'/tree/main','https://github.com/'+repository+'/tree/'+sha+'/'+directory]);
});

test('reader exposes fixed error categories for browser network and missing metadata failures',async()=>{
 const request={repository:repo,ref:'HEAD',action:'context',path:'tree/main/HARDWARE'};
 const missing=create({location:{href:'https://github.com/'+repo},parseDocument:()=>[],parseHTML:()=>[],fetch:async url=>response('empty page',url)});
 await assert.rejects(missing.read(request),error=>error.code==='GITHUB_TREE_UNAVAILABLE');
 const network=create({location:{href:'https://github.com/'+repo},parseDocument:()=>[],fetch:async()=>{throw TypeError('Failed to fetch: PRIVATE URL must stay in reader');}});
 await assert.rejects(network.read(request),error=>error.code==='GITHUB_WEBSITE_NETWORK');
});

test('observed wide GitHub branch picker resolves the rendered HARDWARE folder context',()=>{
 const {documentObjects}=require('../github-session-reader.js'),repository='wayri/testrepo1',href='https://github.com/'+repository+'/tree/main/HARDWARE';
 // Branch selector ID observed in Chrome on the authorized repository page.
 // No private source bytes or session credentials are included in this fixture.
 for(const id of ['ref-picker-repos-header-ref-selector','ref-picker-repos-header-ref-selector-wide']){
  const doc={querySelectorAll:()=>[],querySelector:selector=>selector==='table[aria-labelledby="folders-and-files"]'?{textContent:'Files',querySelectorAll:()=>[]}:selector==='[id="'+id+'"]'?{textContent:'main'}:null};
  assert.deepEqual(documentObjects(doc,href),[{githubFileTableContext:{repository,ref:'main',directory:'HARDWARE'}}]);
 }
});

test('semantic main landmark can supply the root HEAD commit without a literal main tag',()=>{
 const {documentObjects,contextData}=require('../github-session-reader.js'),repository='owner/private';
 const doc={querySelectorAll:selector=>selector==='[data-testid="latest-commit"] a[href], [data-testid="latest-commit-details"] a[href], [data-testid="latest-commit-html"] a[href]'?[{getAttribute:()=>'/'+repository+'/commit/'+sha}]:[],querySelector:selector=>selector==='table[aria-labelledby="folders-and-files"]'?{textContent:'Files',querySelectorAll:()=>[{querySelectorAll:()=>[{getAttribute:()=>'/'+repository+'/tree/main/HARDWARE'}]}]}:selector==='[id="ref-picker-repos-header-ref-selector-wide"]'?{textContent:'main'}:null};
 assert.equal(contextData(documentObjects(doc,'https://github.com/'+repository+'/tree/main'),repository,'tree/main').sha,sha);
});

test('folders-and-files label remains valid when GitHub adds another accessible label',()=>{
 const {documentObjects}=require('../github-session-reader.js');
 const doc={querySelectorAll:()=>[],querySelector:selector=>selector==='table[aria-labelledby~="folders-and-files"]'?{textContent:'Files'}:selector==='[id="ref-picker-repos-header-ref-selector-wide"]'?{textContent:'main'}:null};
 assert.deepEqual(documentObjects(doc,'https://github.com/'+repo+'/tree/main/HARDWARE'),[{githubFileTableContext:{repository:repo,ref:'main',directory:'HARDWARE'}}]);
});

test('classic resolution identifies branch HEAD and pinned folder failures separately without suppressing access denials',async()=>{
 for(const stage of ['branch','folder','denied']){
  let calls=0;const branch=tree();branch[0].payload.codeViewTreeRoute.refInfo.name='main';
  const api=create({location:{href:'https://github.com/'+repo+'/tree/main/HARDWARE'},parseDocument:()=>[{githubFileTableContext:{repository:repo,ref:'main',directory:'HARDWARE'}}],fetch:async url=>{calls++;if(stage==='denied')return new Response('private denial',{status:403});return response('metadata',url);},parseHTML:()=>stage==='folder'&&calls===1?branch:[]});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context',path:'tree/main/HARDWARE'}),error=>error.code===(stage==='branch'?'GITHUB_BRANCH_HEAD_UNAVAILABLE':stage==='folder'?'GITHUB_PINNED_TREE_UNAVAILABLE':'GITHUB_WEBSITE_DENIED'));
  assert.equal(calls,stage==='folder'?2:1);
 }
});


const deferredRoot=[{githubFileTableContext:{repository:repo,ref:'main',directory:''}}];
const headFeed=(repository=repo)=>'<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>tag:github.com,2008:Grit::Commit/'+sha+'</id><link href="https://github.com/'+repository+'/commit/'+sha+'"/><title>Branch HEAD</title><author><name>owner</name></author><updated>2026-11-10T00:00:00Z</updated></entry></feed>';
test('deferred branch HEAD resolves from its website feed then loads only the immutable root tree',async()=>{
 const calls=[],pinned=tree('',[{path:'board.kicad_pcb',contentType:'file'}]);
 const api=create({location:{href:'https://github.com/'+repo+'/blob/main/board.kicad_pcb'},parseDocument:()=>[],parseHTML:text=>text==='classic'?deferredRoot:pinned,fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');assert.equal(init.redirect,'error');return response(url.endsWith('.atom')?headFeed():url.endsWith('/tree/main')?'classic':'pinned',url,url.endsWith('.atom')?'application/atom+xml':'text/html');}});
 assert.deepEqual(await api.read({repository:repo,ref:'main',action:'resolve'}),{sha,items:[{path:'board.kicad_pcb',type:'file'}]});
 assert.deepEqual(calls,['https://github.com/'+repo+'/tree/main','https://github.com/'+repo+'/commits/main.atom','https://github.com/'+repo+'/tree/'+sha]);
});
test('deferred default-branch context reuses the visible table and never infers HEAD from file history',async()=>{
 const calls=[],api=create({location:{href:'https://github.com/'+repo},parseDocument:()=>deferredRoot,parseHTML:()=>tree(),fetch:async(url)=>{calls.push(url);return response(url.endsWith('.atom')?headFeed():'pinned',url,url.endsWith('.atom')?'application/atom+xml':'text/html');}});
 const result=await api.read({repository:repo,ref:'HEAD',action:'context'});assert.equal(result.ref,'main');assert.equal(result.sha,sha);assert.equal(calls.length,2);assert.match(calls[0],/commits\/main.atom$/);
 const {documentObjects}=require('../github-session-reader.js');
 const doc={querySelectorAll:s=>s.startsWith('script')?[]:s.startsWith('main')?[{getAttribute:()=>'/'+repo+'/commit/'+'b'.repeat(40)}]:[],querySelector:s=>s.startsWith('table')?{textContent:'Files',querySelectorAll:()=>[]}:s.includes('ref-picker')?{textContent:'main'}:null};
 assert.deepEqual(documentObjects(doc,'https://github.com/'+repo),deferredRoot);
});
test('deferred HEAD fallback rejects foreign feeds, redirected responses, oversized feeds and stale pinned trees',async()=>{
 for(const mode of ['foreign','redirect','oversized','stale']){let pinnedReads=0;const api=create({location:{href:'https://github.com/'+repo},parseDocument:()=>deferredRoot,parseHTML:()=>[{payload:{codeViewTreeRoute:{path:'/',refInfo:{name:'main',currentOid:'b'.repeat(40)},tree:{items:[],totalCount:0}}}}],fetch:async url=>{if(!url.endsWith('.atom')){pinnedReads++;return response('pinned',url,'text/html');}const value=response(headFeed(mode==='foreign'?'other/repo':repo),mode==='redirect'?'https://github.com/login':url,'application/atom+xml');if(mode==='oversized')value.headers.set('content-length',String(4*1024*1024+1));return value;}});await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'context'}));assert.equal(pinnedReads,mode==='stale'?1:0);}
});

test('policy enforcement always fetches the fresh default root and pins its policy file',async()=>{
 const calls=[],policy=JSON.stringify({schemaVersion:1,commenting:{mode:'allowlist',allowlist:['reviewer']}}),fresh=tree('',[{path:'.kicad-review-policy.json',contentType:'file'}]);
 const api=create({location:{href:'https://github.com/'+repo+'/tree/old-branch'},parseDocument:()=>{throw Error('Must not use displayed or cached revision');},parseHTML:()=>[...fresh,{githubWebsiteAccount:'reviewer'}],fetch:async(url,init)=>{calls.push(url);assert.equal(init.cache,'no-store');return response(url.endsWith('.json')?policy:'html',url,url.endsWith('.json')?'text/plain':'text/html');}});
 assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'policy'}),{sha,source:'repository',content:policy,account:'reviewer'});
 assert.deepEqual(calls,['https://github.com/'+repo,'https://github.com/'+repo+'/raw/'+sha+'/.kicad-review-policy.json']);
 for(const ref of ['main',sha])await assert.rejects(api.read({repository:repo,ref,action:'policy'}),/current default/);
});

const branchHeadPage=(ref='main')=>'<script type="application/json">'+JSON.stringify({payload:{commitsRefRoute:{repo:{ownerLogin:'owner',name:'private'},refInfo:{name:ref,refType:'branch',currentOid:sha},currentCommit:{oid:sha},filters:{since:null,until:null,author:null,newPath:null,originalBranch:null,currentBlobPath:null,pagination:{startCursor:sha+' 0',endCursor:sha+' 34',hasNextPage:true,hasPreviousPage:false}}}}})+'</script>';

test('private Atom 404 resolves the explicit HTML branch head before complete pinned policy verification',async()=>{
 for(const ref of ['main','feature/board'])for(const present of [false,true]){
  const calls=[],fresh=[{githubFileTableContext:{repository:repo,ref,directory:''}},{githubWebsiteAccount:'reviewer'}],pinned=tree('',present?[{path:'.kicad-review-policy.json',contentType:'file'}]:[]);
  const api=create({location:{href:'https://github.com/'+repo+'/tree/old'},parseDocument:()=>{throw Error('Displayed history cannot authorize policy');},parseHTML:text=>text==='fresh'?fresh:pinned,fetch:async(url,init)=>{
   calls.push(url);assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');if(!url.endsWith('.json'))assert.equal(init.redirect,'error');
   if(url.endsWith('.atom'))return new Response('Not Found',{status:404});
   return response(url.includes('/commits/')?branchHeadPage(ref):url.endsWith('.json')?'{}':calls.length===1?'fresh':'pinned',url,url.endsWith('.json')?'text/plain':'text/html');
  }});
  assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'policy'}),present?{sha,source:'repository',content:'{}',account:'reviewer'}:{sha,source:'default',account:'reviewer'});
  assert.deepEqual(calls,['https://github.com/'+repo,'https://github.com/'+repo+'/commits/'+encodeURIComponent(ref)+'.atom','https://github.com/'+repo+'/commits/'+encodeURIComponent(ref)+'/','https://github.com/'+repo+'/tree/'+sha,...(present?['https://github.com/'+repo+'/raw/'+sha+'/.kicad-review-policy.json']:[])]);
 }
});

test('private branch-head HTML fallback preserves denials and rejects redirected, oversized or incomplete policy evidence',async()=>{
 for(const mode of ['denied','rate','head-denied','redirect','oversized','incomplete','wrong-sha','cancel']){
  const calls=[],controller=new AbortController(),pinned=tree('',[]);if(mode==='incomplete')pinned[0].payload.codeViewTreeRoute.tree.totalCount=1;if(mode==='wrong-sha')pinned[0].payload.codeViewTreeRoute.refInfo.currentOid='b'.repeat(40);
  const api=create({location:{href:'https://github.com/'+repo},signal:controller.signal,parseHTML:text=>text==='fresh'?[...deferredRoot,{githubWebsiteAccount:'reviewer'}]:pinned,fetch:async(url)=>{
   calls.push(url);
   if(url.endsWith('.atom')){if(mode==='cancel')controller.abort();return new Response('No access',{status:mode==='denied'?403:mode==='rate'?429:404});}
   if(url.includes('/commits/')){if(mode==='head-denied')return new Response('No access',{status:403});const value=response(branchHeadPage(),mode==='redirect'?'https://github.com/login':url,'text/html');if(mode==='oversized')value.headers.set('content-length',String(8*1024*1024+1));return value;}
   return response(calls.length===1?'fresh':'pinned',url,'text/html');
  }});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'policy'}));assert.equal(calls.length,['denied','rate','cancel'].includes(mode)?2:['incomplete','wrong-sha'].includes(mode)?4:3);
 }
});

test('fresh default-root route head can verify policy without a private Atom feed',async()=>{
 for(const present of [false,true]){
  const calls=[],shell={payload:{codeViewTreeRoute:{path:'/',refInfo:{name:'main',currentOid:sha}}}},pinned=tree('',present?[{path:'.kicad-review-policy.json',contentType:'file'}]:[]);
  const api=create({location:{href:'https://github.com/'+repo+'/tree/old'},parseDocument:()=>{throw Error('Historical DOM must not verify policy');},parseHTML:text=>text==='fresh'?[shell,...deferredRoot,{githubWebsiteAccount:'reviewer'}]:pinned,fetch:async(url,init)=>{calls.push(url);assert.equal(init.credentials,'same-origin');assert.equal(init.cache,'no-store');assert.equal(init.redirect,url.endsWith('.json')?'follow':'error');assert.ok(!url.endsWith('.atom'),'explicit root head avoids Atom');return response(url.endsWith('.json')?'{}':url==='https://github.com/'+repo?'fresh':'pinned',url,url.endsWith('.json')?'text/plain':'text/html');}});
  assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'policy'}),present?{sha,source:'repository',content:'{}',account:'reviewer'}:{sha,source:'default',account:'reviewer'});
  assert.deepEqual(calls,['https://github.com/'+repo,'https://github.com/'+repo+'/tree/'+sha,...(present?['https://github.com/'+repo+'/raw/'+sha+'/.kicad-review-policy.json']:[])]);
 }
});

test('root-head shell recovery rejects conflicting branches, malformed heads and incomplete pinned policy trees',async()=>{
 for(const mode of ['branch','invalid','conflict','incomplete','cancel']){
  const controller=new AbortController(),calls=[],shell={payload:{codeViewTreeRoute:{path:'/',refInfo:{name:mode==='branch'?'other':'main',currentOid:mode==='invalid'?'bad':sha}}}},pinned=tree('',[]);if(mode==='incomplete')pinned[0].payload.codeViewTreeRoute.tree.totalCount=1;
  const fresh=[shell,...deferredRoot,{githubWebsiteAccount:'reviewer'},...(mode==='conflict'?[{payload:{codeViewRepoRoute:{path:'/',refInfo:{name:'main',currentOid:'b'.repeat(40)}}}}]:[])];
  const api=create({location:{href:'https://github.com/'+repo},signal:controller.signal,parseHTML:text=>text==='fresh'?fresh:pinned,fetch:async(url)=>{calls.push(url);if(mode==='cancel'&&calls.length===2){controller.abort();throw Error('Project loading cancelled.');}return response(calls.length===1?'fresh':'pinned',url,'text/html');}});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'policy'}));assert.equal(calls.length,['incomplete','cancel'].includes(mode)?2:1);
 }
});
test('policy verification reports fixed diagnostic codes without exposing provider content',async()=>{
 for(const [mode,code]of [['account','GITHUB_POLICY_ACCOUNT'],['location','GITHUB_POLICY_LOCATION'],['rows','GITHUB_POLICY_ROWS']]){
  const objects=tree('',[]);if(mode==='rows')objects[0].payload.codeViewTreeRoute.tree.policyTableComplete=false;
  const api=create({location:{href:'https://github.com/'+repo},parseHTML:()=>[...objects,...(mode==='account'?[]:[{githubWebsiteAccount:'reviewer'}])],fetch:async url=>response('html',mode==='location'?url+'/login':url,'text/html')});
  await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'policy'}),error=>error.code===code);
 }
});
test('policy row diagnostics contain only bounded structural enums and preserve fail-closed enforcement',()=>{
 const allowed=['header','no-name-link','link-origin','link-query-hash','link-repository','link-route','link-ref','link-path','link-nesting','link-label','link-format'];
 for(const details of [allowed,['header','SECRET URL','link-label',null,{}],['header','header'],'SECRET',Array(64).fill('header'),null]){
  const objects=tree('',[]);Object.assign(objects[0].payload.codeViewTreeRoute.tree,{policyTableComplete:false,policyRowIssues:details});
  assert.throws(()=>treeData(objects,sha,'',true),error=>{assert.equal(error.code,'GITHUB_POLICY_ROWS');assert.ok(Array.isArray(error.policyRowIssues));assert.ok(error.policyRowIssues.length<=allowed.length);assert.ok(error.policyRowIssues.every(value=>allowed.includes(value)));assert.doesNotMatch(JSON.stringify(error),/SECRET/);if(details===allowed)assert.deepEqual(error.policyRowIssues,allowed);return true;});
  assert.deepEqual(treeData(objects,sha,'').items,[]);
 }
});
test('policy checks compact folder links only when the filename cell proves the full relative tree path',async()=>{
 const {documentObjects}=require('../github-session-reader.js'),policy='.kicad-review-policy.json',rootUrl='https://github.com/'+repo;
 for(const [route,path,label,expected] of [
  ['tree','design/boards','design/boards','default'],
  ['tree',policy+'/child',policy+'/child','regular saved file'],
  ['tree','design/boards','boards','GITHUB_POLICY_ROWS'],
  ['blob','design/boards','design/boards','GITHUB_POLICY_ROWS']
 ]){
  const link={textContent:label,getAttribute:()=>'/'+repo+'/'+route+'/'+sha+'/'+path};
  const row={querySelector:()=>({querySelectorAll:()=>[link]}),querySelectorAll:s=>s==='a[href]'?[link]:[]};
  const readme={textContent:'README.md',getAttribute:()=>'/'+repo+'/blob/'+sha+'/README.md'};
  const normal={querySelector:()=>({querySelectorAll:()=>[readme]}),querySelectorAll:s=>s==='a[href]'?[readme]:[]};
  const table={textContent:'Files',querySelectorAll:()=>[normal,row]};
  const doc={querySelectorAll:()=>[],querySelector:s=>s.startsWith('table[')?table:s.includes('ref-picker')?{textContent:'main'}:null};
  const api=create({location:{href:rootUrl},parseHTML:(_,url)=>url===rootUrl?[...deferredRoot,{githubWebsiteAccount:'reviewer'}]:documentObjects(doc,url),fetch:async url=>response(url.endsWith('.atom')?headFeed():'html',url,url.endsWith('.atom')?'application/atom+xml':'text/html')});
  const result=api.read({repository:repo,ref:'HEAD',action:'policy'});
  if(expected==='default')assert.deepEqual(await result,{sha,source:'default',account:'reviewer'});
  else await assert.rejects(result,error=>error.code===expected||error.message.includes(expected));
 }
});
test('native table policy diagnostics distinguish headers, filename cells and link identity without names',()=>{
 const {documentObjects}=require('../github-session-reader.js'),href='https://github.com/'+repo+'/tree/'+sha,source='/'+repo+'/blob/'+sha+'/README.md',link=(url,text='README.md')=>({textContent:text,getAttribute:()=>url});
 const row=links=>({querySelector:()=>({querySelectorAll:()=>links}),querySelectorAll:s=>s==='a[href]'?links:[]}),valid=row([link(source)]);
 const cases=[['header',{querySelector:()=>null,querySelectorAll:s=>s==='th'?[{textContent:'NameName'},{textContent:'PRIVATE HEADER'}]:[]}],['no-name-link',row([])],['link-origin',row([link('https://foreign.test'+source)])],['link-query-hash',row([link(source+'?private=SECRET')])],['link-repository',row([link(source.replace(repo,'foreign/repo'))])],['link-route',row([link(source.replace('/blob/','/issues/'))])],['link-ref',row([link(source.replace(sha,'b'.repeat(40)))])],['link-nesting',row([link(source.replace('/README.md','/sub/README.md'))])],['link-label',row([link(source,'SECRET filename')])]];
 for(const [issue,bad]of cases){const table={textContent:'Files',querySelectorAll:()=>[valid,bad]},doc={querySelectorAll:()=>[],querySelector:s=>s.startsWith('table[')?table:s.includes('ref-picker')?{textContent:'main'}:null};
  const objects=documentObjects(doc,href);assert.throws(()=>treeData(objects,sha,'',true),error=>{if(issue==='no-name-link')assert.ok(error.policyRowIssues.includes(issue));else assert.deepEqual(error.policyRowIssues,[issue]);assert.doesNotMatch(JSON.stringify(error),/SECRET|PRIVATE|README|foreign\.test/);return error.code==='GITHUB_POLICY_ROWS';});
 }
});
test('missing-name diagnostics distinguish a blank icon cell from a changed footer without private content',()=>{
 const {documentObjects}=require('../github-session-reader.js'),href='https://github.com/'+repo+'/tree/'+sha,link={textContent:'PRIVATE.kicad_pro',getAttribute:()=>'/'+repo+'/blob/'+sha+'/PRIVATE.kicad_pro'};
 const cell=(text,links=[])=>({textContent:text,querySelectorAll:()=>links}),validCell=cell('PRIVATE.kicad_pro',[link]),valid={querySelector:()=>validCell,querySelectorAll:s=>s==='td'?[validCell]:s==='a[href]'?[link]:[]};
 for(const footer of [false,true]){
  const button={textContent:'View all files',getAttribute:()=> 'Link'},wrapper={tagName:'SPAN',children:[button]},first=cell(footer?'View all files':''),second=cell('PRIVATE.kicad_pro',[link]);first.children=[wrapper];first.getAttribute=()=> '3';
  const cells=footer?[first]:[first,second],bad={children:cells,textContent:footer?'View all files':'PRIVATE.kicad_pro',classList:{contains:()=>true},getAttribute:()=>footer?'view-all-files-row':null,querySelector:()=>first,querySelectorAll:s=>s==='td'?cells:s==='button'&&footer?[button]:s==='a[href]'&&!footer?[link]:[]};
  const table={textContent:'Files',querySelectorAll:()=>[valid,bad]},doc={querySelectorAll:()=>[],querySelector:s=>s.startsWith('table[')?table:s.includes('ref-picker')?{textContent:'main'}:null};
  assert.throws(()=>treeData(documentObjects(doc,href),sha,'',true),error=>{assert.equal(error.code,'GITHUB_POLICY_ROWS');for(const issue of footer?['no-name-link','row-footer-marker','row-last','row-single-cell','row-button-one','footer-bad-wrapper']:['no-name-link','row-no-footer-marker','row-multiple-cells','row-empty-first-cell','row-later-file-link'])assert.ok(error.policyRowIssues.includes(issue),issue);assert.doesNotMatch(JSON.stringify(error),/PRIVATE|github\.com|kicad_pro/);return true;});
 }
});
test('only a complete fresh root proves a missing website policy; listed unreadable files and links fail closed',async()=>{
 for(const mode of ['absent','incomplete','symlink','missing','denied']){const rows=mode==='absent'?[]:[{path:'.kicad-review-policy.json',contentType:mode==='symlink'?'symlink':'file'}],objects=tree('',rows);if(mode==='incomplete')objects[0].payload.codeViewTreeRoute.tree.totalCount=2;
 const api=create({location:{href:'https://github.com/'+repo},parseDocument:()=>tree(),parseHTML:()=>[...objects,{githubWebsiteAccount:'reviewer'}],fetch:async url=>{if(mode==='denied'||url.endsWith('.json')){const r=response('Not Found',url,'text/html');Object.defineProperty(r,'status',{value:404});Object.defineProperty(r,'ok',{value:false});return r;}return response('html',url,'text/html');}});
 if(mode==='absent')assert.deepEqual(await api.read({repository:repo,ref:'HEAD',action:'policy'}),{sha,source:'default',account:'reviewer'});else await assert.rejects(api.read({repository:repo,ref:'HEAD',action:'policy'}));}
});

test('policy absence rejects unsupported native table rows even if unrelated files parse',()=>{
 const {documentObjects}=require('../github-session-reader.js'),href='https://github.com/'+repo+'/tree/'+sha;
 const link=(href,text)=>({textContent:text,getAttribute:()=>href}),ok=link('/'+repo+'/blob/'+sha+'/README.md','README.md'),bad=link('/foreign/module/tree/'+sha,'.kicad-review-policy.json');
 const header={querySelector:()=>null,querySelectorAll:s=>s==='th'?[{textContent:'Name'},{textContent:'Last commit message'}]:[]};
 const row=a=>({querySelector:s=>s==='td'?{querySelectorAll:()=>[a]}:null,querySelectorAll:s=>s==='a[href]'?[a]:[]});
 for(const malformed of [false,true]){const rows=[header,row(ok),...(malformed?[row(bad)]:[])],table={textContent:'Name README.md',querySelectorAll:()=>rows},doc={querySelectorAll:()=>[],querySelector:s=>s.startsWith('table[')?table:s.includes('ref-picker')?{textContent:'main'}:null};const data=documentObjects(doc,href);
 if(malformed)assert.throws(()=>treeData(data,sha,'',true),/unverified file rows/);else assert.equal(treeData(data,sha,'',true).items.length,1);}
});
test('policy completeness recognizes only the exact terminal disclosure with or without mobile CSS',async()=>{
 const {documentObjects}=require('../github-session-reader.js'),href='https://github.com/'+repo+'/tree/'+sha;
 const link={textContent:'README.md',getAttribute:()=>'/'+repo+'/blob/'+sha+'/README.md'};
 const file={querySelector:()=>({querySelectorAll:()=>[link]}),querySelectorAll:s=>s==='a[href]'?[link]:s==='td'?[{}]:[]};
 for(const mobile of [true,false])for(const mode of ['valid','valid-policy','unknown-before','unknown','hidden-policy','extra-cell','extra-button','wrong-label','wrong-colspan','wrong-wrapper','wrong-button-kind','extra-input','duplicate','nonterminal','no-files']){
  const label=mode==='wrong-label'?'Load more files':'View all files',control={textContent:label,getAttribute:()=>mode==='wrong-button-kind'?'Button':'Link'},wrapper={tagName:mode==='wrong-wrapper'?'SPAN':'DIV',children:[control]},cell={children:[wrapper],getAttribute:()=>mode==='wrong-colspan'?'4':'3'};
  const badLink={textContent:'.kicad-review-policy.json',getAttribute:()=>'/foreign/repo/blob/'+sha+'/.kicad-review-policy.json'};
  const disclosure={children:[cell],classList:{contains:()=>mobile},textContent:label,getAttribute:()=>mode==='unknown'?'unknown-row':'view-all-files-row',querySelector:()=>({querySelectorAll:()=>[]}),querySelectorAll:s=>s==='td'?(mode==='extra-cell'?[cell,cell]:[cell]):s==='button'?(mode==='extra-button'?[control,control]:[control]):s==='a[href]'&&mode==='hidden-policy'?[badLink]:s==='a[href],input,select,textarea'&&['hidden-policy','extra-input'].includes(mode)?[badLink]:[]};
  const policyLink={textContent:'.kicad-review-policy.json',getAttribute:()=>'/'+repo+'/blob/'+sha+'/.kicad-review-policy.json'},policyRow={hidden:true,querySelector:()=>({querySelectorAll:()=>[policyLink]}),querySelectorAll:s=>s==='a[href]'?[policyLink]:s==='td'?[{}]:[]},unknownRow={querySelector:()=>({querySelectorAll:()=>[]}),querySelectorAll:s=>s==='td'?[{}]:[]};
  const rows=mode==='duplicate'?[file,disclosure,disclosure]:mode==='nonterminal'?[disclosure,file]:mode==='no-files'?[disclosure]:mode==='valid-policy'?[file,policyRow,disclosure]:mode==='unknown-before'?[file,unknownRow,disclosure]:[file,disclosure];
  const table={textContent:'README.md '+label,querySelectorAll:()=>rows},doc={querySelectorAll:()=>[],querySelector:s=>s.startsWith('table[')?table:s.includes('ref-picker')?{textContent:'main'}:null};
  const data=documentObjects(doc,href);if(mode==='valid')assert.equal(treeData(data,sha,'',true).items.length,1);else if(mode==='valid-policy'){
   assert.ok(treeData(data,sha,'',true).items.some(item=>item.path==='.kicad-review-policy.json'));
   const calls=[],content=JSON.stringify({schemaVersion:1,commenting:{mode:'disabled'}}),api=create({location:{href:'https://github.com/'+repo},parseHTML:()=>[...data,{githubWebsiteAccount:'reviewer'}],fetch:async url=>{calls.push(url);return response(url.endsWith('.json')?content:'html',url,url.endsWith('.json')?'text/plain':'text/html');}});
   assert.equal((await api.read({repository:repo,ref:'HEAD',action:'policy'})).content,content);
   assert.deepEqual(calls,['https://github.com/'+repo,'https://github.com/'+repo+'/raw/'+sha+'/.kicad-review-policy.json']);
  }else assert.throws(()=>treeData(data,sha,'',true),mode==='no-files'?/readable repository tree/:/unverified file rows/);
 }
});
