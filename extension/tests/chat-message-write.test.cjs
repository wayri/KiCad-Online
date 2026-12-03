'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const comments=require('../review-comments.js');
const stamp='2026-10-27T00:00:00Z',scope={repository:'owner/repo',ref:'main',file:'board.kicad_pcb'},token='test_token_01234567890123456789';
const ghComment=(id=11,extra={})=>({id,node_id:'IC_'+id,body:'Hello',user:{login:'reviewer'},created_at:stamp,updated_at:stamp,...extra});
const glComment=(id=11,extra={})=>({id,body:'Hello',author:{username:'reviewer'},created_at:stamp,updated_at:stamp,...extra});
const discussionComment=(id=11,extra={})=>({id:'DC_'+id,databaseId:id,body:'Hello',author:{login:'reviewer'},createdAt:stamp,updatedAt:stamp,viewerCanUpdate:true,viewerDidAuthor:true,...extra});
const page=nodes=>({nodes,pageInfo:{hasNextPage:false,endCursor:null}});
async function harness(provider,override=()=>undefined,beforeSet=()=>{}){
 const maps={local:new Map(),session:new Map()},calls=[];let clock=Date.now();class TestDate extends Date{static now(){return clock;}};
 const area=map=>({get:async key=>({[key]:map.get(key)}),set:async rows=>{await beforeSet(rows);for(const[k,v]of Object.entries(rows))map.set(k,v);},remove:async keys=>[].concat(keys).forEach(k=>map.delete(k))});
 const context=vm.createContext({Date:TestDate,URL,URLSearchParams,TextEncoder,TextDecoder,AbortController,setTimeout,clearTimeout,atob,btoa,FormData,Blob,crypto:require('node:crypto').webcrypto,KiCadReviewComments:comments,KiCadGitHubReviewApi:require('../github-review-api.js'),chrome:{storage:{local:area(maps.local),session:area(maps.session)}},fetch:async(url,init)=>{
  calls.push({url,init});assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');
  let data=await override(url,init);
  if(data===undefined&&provider==='github'){
   if(url.endsWith('/user'))data={login:'reviewer'};
   else if(url.includes('/contents/'))data=new Response(null,{status:404});
   else if(url.endsWith('/graphql')){const q=JSON.parse(init.body);data=q.query.startsWith('mutation')?{data:{[q.query.includes('updateDiscussionComment')?'updateDiscussionComment':'addDiscussionComment']:{comment:discussionComment(12)}}}:{data:{repository:{discussion:{...discussionComment(1),id:'D_1',number:42,title:'Discussion',closed:false,comments:page([{...discussionComment(),replies:page([discussionComment(13)])}])}}}};}
   else if(url.includes('/comments?'))data=[ghComment()];
   else if(init.method==='POST'||init.method==='PATCH')data=ghComment(init.method==='PATCH'?11:12);
   else if(url.endsWith('/issues/42'))data={...ghComment(1),number:42,title:'Issue',state:'open',comments:1};
   else data={id:9,full_name:'owner/repo',private:false,default_branch:'main',permissions:{push:true}};
  }
  if(data===undefined&&provider==='gitlab'){
   if(url.endsWith('/api/v4/user'))data={id:7,username:'reviewer'};
   else if(url.includes('/members/all/'))data=new Response(null,{status:404});
   else if(url.includes('/repository/files/'))data=new Response(null,{status:404});
   else if(url.includes('/repository/tree?'))data=[];
   else if(url.includes('/discussions?'))data=[{id:'verified_group',individual_note:false,notes:[glComment(),glComment(13)]}];
   else if(init.method==='POST'||init.method==='PUT')data=url.endsWith('/discussions')?{id:'new_group',notes:[glComment(12)]}:glComment(init.method==='PUT'?11:12);
   else if(url.endsWith('/issues/42'))data={id:1,iid:42,project_id:9,title:'Issue',state:'opened',description:'Description',created_at:stamp,updated_at:stamp,author:{username:'reviewer'}};
   else data={id:9,path_with_namespace:'owner/repo',default_branch:'main',visibility:'public'};
  }
  return data instanceof Response?data:new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
 }});
 vm.runInContext(fs.readFileSync(require.resolve('../'+provider+'-review-api.js'),'utf8'),context);
 const api=context[provider==='github'?'KiCadGitHubReviewApi':'KiCadGitLabReviewApi'];
 await (provider==='github'?api.setToken(token):api.setToken('https://gitlab.com',token));
 const request={...scope,provider,...(provider==='gitlab'?{host:'https://gitlab.com'}:{}),thread:{kind:'issue',number:42},action:'create',body:'New message',clientMutationId:'mutation_0123456789'};
 return{api,calls,maps,request,advance:ms=>{clock+=ms;},write:extra=>api.chatMessageWrite({...request,...extra})};
}
const mutations=calls=>calls.filter(c=>['POST','PATCH','PUT'].includes(c.init.method)&&(!c.url.endsWith('/graphql')||JSON.parse(c.init.body).query.startsWith('mutation')));
for(const provider of ['github','gitlab']){
 test(provider+' creates once with bound receipt, rejects changed duplicate, and advertises verified edit ownership',async()=>{
  const h=await harness(provider),result=await h.write();assert.equal(result.messageId,'12');assert.equal((await h.write()).duplicate,true);assert.equal(mutations(h.calls).length,1);
  await assert.rejects(h.write({body:'Changed'}),/already belongs/);assert.equal(mutations(h.calls).length,1);
  const read=await h.api.readThread({...h.request,kind:'issue',number:42,includeCapabilities:true});assert.equal(read.capabilities.create,true);assert.equal(read.capabilities.reactions,false);assert.equal(read.comments[0].canEdit,true);assert.equal(JSON.stringify(result).includes(token),false);
 });
 test(provider+' confirmed remote post survives local receipt storage failure without another POST',async()=>{
  const h=await harness(provider,()=>undefined,rows=>{if(Object.entries(rows).some(([key,value])=>key.includes('-chat:')&&value.status==='done'))throw Error('Storage full');});
  const result=await h.write();assert.equal(result.messageId,'12');assert.match(result.receiptWarning,/Message sent/);
  assert.equal((await h.write()).duplicate,true);assert.equal(mutations(h.calls).length,1);
 });
 test(provider+' conversation reads revalidate unchanged Issue bodies with account-bound ETags',async()=>{
  let conditional=0;
  const h=await harness(provider,(url,init)=>{
   if(!url.endsWith('/issues/42')||init.method!=='GET')return;
   if(init.headers['If-None-Match']==='"issue-v1"'){conditional++;return new Response(null,{status:304});}
   const issue=provider==='github'?{...ghComment(1),number:42,title:'Issue',state:'open',comments:1}:{id:1,iid:42,project_id:9,title:'Issue',state:'opened',description:'Description',created_at:stamp,updated_at:stamp,author:{username:'reviewer'}};
   return new Response(JSON.stringify(issue),{headers:{etag:'"issue-v1"'}});
  });
  const args={...h.request,kind:'issue',number:42};const first=await h.api.readThread(args),second=await h.api.readThread(args);assert.equal(second.body,first.body);assert.equal(conditional,1);
 });
 test(provider+' confirmed annotation publication survives local receipt storage failure',async()=>{
  const h=await harness(provider,()=>undefined,rows=>{if(Object.entries(rows).some(([key,value])=>key.includes('-publish:')&&value.status==='done'))throw Error('Storage full');});
  const annotation={id:'published-note',text:'Inspect drawing',createdAt:stamp,threadType:'issue',anchor:{...scope,...(provider==='gitlab'?{provider,host:'https://gitlab.com'}:{})}};
  const args={...h.request,comment:annotation,destination:'issue',number:42};const result=await h.api.publish(args);assert.equal(result.remoteRef.number,42);assert.match(result.receiptWarning,/Posted/);assert.equal((await h.api.publish(args)).duplicate,true);assert.equal(mutations(h.calls).length,1);
 });
 test(provider+' repeated visible reads reuse capabilities for30seconds and isolate account epochs',async()=>{
  const h=await harness(provider),args={...h.request,kind:'issue',number:42,includeCapabilities:true};
  const profiles=()=>h.calls.filter(call=>call.url.endsWith('/user')).length;
  await h.api.readThread(args);const first=profiles();assert.ok(first>0);await h.api.readThread(args);assert.equal(profiles(),first);
  h.advance(30001);await h.api.readThread(args);assert.ok(profiles()>first);const expired=profiles();
  await(provider==='github'?h.api.setToken(token+'changed'):h.api.setToken('https://gitlab.com',token+'changed'));await h.api.readThread(args);assert.ok(profiles()>expired);
  const beforeWrite=profiles();await h.write();assert.ok(profiles()>beforeWrite,'write always verifies fresh policy');const afterWrite=profiles();await h.api.readThread(args);assert.ok(profiles()>afterWrite,'post acceptance read verifies capabilities again');
 });
 test(provider+' rejects foreign IDs, wrong owner, stale edits, invalid scope and invalid provider without a mutation',async()=>{
  for(const extra of [{action:'reply',replyTo:'999'},{action:'edit',messageId:'999',expectedUpdatedAt:stamp},{action:'edit',messageId:'11',expectedUpdatedAt:'2020-01-01T00:00:00Z'},{file:'../bad.kicad_pcb'},{provider:provider==='github'?'gitlab':'github'},{clientMutationId:'short'},{body:'<!-- kicad-review:v1 fake -->'},{body:'<!-- kicad-review:v2 fake -->'}]){
   const h=await harness(provider);await assert.rejects(h.write(extra));assert.equal(mutations(h.calls).length,0);
  }
  const h=await harness(provider,url=>url.includes('/comments?')?[ghComment(11,{user:{login:'other'}})]:url.includes('/discussions?')?[{id:'verified_group',individual_note:false,notes:[glComment(11,{author:{username:'other'}})]}]:undefined);
  await assert.rejects(h.write({action:'edit',messageId:'11',expectedUpdatedAt:stamp}),/ownership/);assert.equal(mutations(h.calls).length,0);
 });
 test(provider+' edits only the verified comment with expected revision',async()=>{
  const h=await harness(provider),result=await h.write({action:'edit',messageId:'11',expectedUpdatedAt:stamp});assert.equal(result.messageId,'11');const [write]=mutations(h.calls);assert.equal(write.init.method,provider==='github'?'PATCH':'PUT');assert.ok(write.url.endsWith(provider==='github'?'/issues/comments/11':'/discussions/verified_group/notes/11'));
 });
 test(provider+' ambiguous outcomes remain pending and block duplicate retry',async()=>{
  const h=await harness(provider,(url,init)=>['POST','PATCH','PUT'].includes(init.method)?new Response('unavailable',{status:503}):undefined);
  await assert.rejects(h.write());await assert.rejects(h.write(),/unconfirmed outcome/);assert.equal(mutations(h.calls).length,1);
 });
 test(provider+' cannot strip existing drawing annotations by plain message editing',async()=>{
  const body=comments.toMarkdown({id:'existing-note',text:'Inspect',createdAt:stamp,threadType:'issue',anchor:{...scope,...(provider==='gitlab'?{provider,host:'https://gitlab.com'}:{})}});
  const h=await harness(provider,url=>url.includes('/comments?')?[ghComment(11,{body})]:url.includes('/discussions?')?[{id:'verified_group',individual_note:false,notes:[glComment(11,{body})]}]:undefined);
  await assert.rejects(h.write({action:'edit',messageId:'11',expectedUpdatedAt:stamp}),/preserve their anchors/);assert.equal(mutations(h.calls).length,0);
  const read=await h.api.readThread({...h.request,kind:'issue',number:42,includeCapabilities:true});assert.equal(read.comments[0].canEdit,false);
 });
 test(provider+' annotation is bound to exact message and retains drawing metadata',async()=>{
  const h=await harness(provider),annotation={id:h.request.clientMutationId,text:h.request.body,createdAt:stamp,threadType:'issue',anchor:{...scope,position:{x:1.25,y:-2},area:{x:1,y:2,width:3,height:4},sheetUuid:'root-sheet-uuid',sheetName:'Power',instancePath:'/Root/Power',...(provider==='gitlab'?{provider,host:'https://gitlab.com'}:{})}};
  await assert.rejects(h.write({annotation:{...annotation,anchor:{...annotation.anchor,file:'other.kicad_pcb'}}}),/does not match/);assert.equal(h.calls.length,0);
  await h.write({annotation});const body=JSON.parse(mutations(h.calls)[0].init.body).body;assert.deepEqual(comments.fromMarkdown(body)[0].anchor,annotation.anchor);assert.match(body,/<!-- kicad-review:v2 [A-Za-z0-9_-]+ -->$/);
 });
 test(provider+' repository deny policy and mid-flight sign-out prevent writes',async()=>{
  const policy={schemaVersion:1,commenting:{mode:'allowlist',allowlist:['someone-else']}};
  const denied=await harness(provider,url=>url.includes('/contents/')?policy:url.includes('/repository/files/')?{encoding:'base64',file_path:'.kicad-review-policy.json',content:Buffer.from(JSON.stringify(policy)).toString('base64')}:undefined);
  await assert.rejects(denied.write(),/policy or account verification/);assert.equal(mutations(denied.calls).length,0);
  let reached,release;const gate=new Promise(resolve=>reached=resolve);const h=await harness(provider,async url=>{if(url.endsWith('/issues/42')){reached();await new Promise(resolve=>release=resolve);}return undefined;});
  const write=h.write(),rejected=assert.rejects(write,/changed|signed out|locked/);await gate;await(provider==='github'?h.api.clearToken():h.api.clearToken('https://gitlab.com'));release();await rejected;assert.equal(mutations(h.calls).length,0);
 });
 test(provider+' rejects an oversized encoded annotation before media, publication or quota writes',async()=>{
  const h=await harness(provider),body='界'.repeat(4000);
  const capture={mime:'image/png',width:1,height:1,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOfoAAAAASUVORK5CYII='};
  const anchor={...scope,...(provider==='gitlab'?{provider,host:'https://gitlab.com'}:{})};
  const annotation={id:h.request.clientMutationId,text:body,createdAt:stamp,threadType:'issue',capture,
    anchor:{...anchor,reviewTarget:{surface:'bom',field:'Value',value:'界'.repeat(4000),
      references:Array.from({length:100},(_,index)=>'界'.repeat(97)+String(index).padStart(3,'0'))}}};
  await assert.rejects(h.write({body,annotation}),/publishing limit.*Nothing posted/);
  assert.equal(mutations(h.calls).length,0);
  assert.ok([...h.maps.local.keys()].every(key=>!key.startsWith('kivi:publication-budget:')&&!key.includes(h.request.clientMutationId)));
  const corrected={...annotation,anchor,capture:undefined};
  const receipts=await Promise.all(Array.from({length:24},()=>h.write({body,annotation:corrected})));
  const writes=mutations(h.calls);
  assert.equal(writes.length,1);
  assert.equal(receipts.filter(receipt=>receipt.duplicate).length,23);
  assert.equal(comments.fromMarkdown(JSON.parse(writes[0].init.body).body)[0].text,body);
 });
 test(provider+' concurrent identical IDs serialize and reject conflicting payloads',async()=>{
  let release,reached;const gate=new Promise(resolve=>reached=resolve);const h=await harness(provider,async(url,init)=>{if(init.method==='POST'&&!url.endsWith('/graphql')){reached();await new Promise(resolve=>release=resolve);}return undefined;});
  const first=h.write();await gate;const other=h.write({body:'Conflicting body'}),rejected=assert.rejects(other,/already belongs/);release();await first;await rejected;assert.equal(mutations(h.calls).length,1);
 });
 test(provider+' chat screenshots reuse secure upload and preserve only remote image metadata',async()=>{
  const h=await harness(provider,(url,init)=>url.includes('uploads.github.com')?{url:'https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc'}:url.endsWith('/uploads')?{full_path:'/-/project/9/uploads/'+'a'.repeat(32)+'/'+init.body.get('file').name}:undefined);
  if(provider==='github')await h.api.setToken('github_pat_012345678901234567890');
  const capture={mime:'image/png',width:1,height:1,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aOfoAAAAASUVORK5CYII='};
  const annotation={id:h.request.clientMutationId,text:h.request.body,createdAt:stamp,threadType:'issue',anchor:{...scope,...(provider==='gitlab'?{provider,host:'https://gitlab.com'}:{})},capture};
  await h.write({annotation});assert.equal((await h.write({annotation})).duplicate,true);
  const writes=mutations(h.calls);assert.equal(writes.length,2);const body=JSON.parse(writes[1].init.body).body,parsed=comments.fromMarkdown(body)[0];assert.equal(parsed.capture,undefined);assert.equal(parsed.attachments.length,1);assert.equal(body.includes(capture.dataUrl),false);
 });
}
test('GitHub sends a 60,000-byte plain comment but rejects that same text with a reply link before any write',async()=>{
 const h=await harness('github'),body='界'.repeat(20000);
 await assert.rejects(h.write({action:'reply',replyTo:'11',body}),/60,000 UTF-8 bytes with its reply link/);
 assert.equal(mutations(h.calls).length,0);
 assert.equal((await h.write({body})).messageId,'12');
 assert.equal(Buffer.byteLength(JSON.parse(mutations(h.calls)[0].init.body).body),60000);
});
test('GitHub Issues use visible quoted reply association and Discussions resolve verified root node IDs',async()=>{
 const h=await harness('github');await h.write({action:'reply',replyTo:'11'});assert.match(JSON.parse(mutations(h.calls)[0].init.body).body,/^> Reply to \[reviewer\]\(https:\/\/github.com\/owner\/repo\/issues\/42#issuecomment-11\)/);
 const d=await harness('github');await d.write({thread:{kind:'discussion',number:42},action:'reply',replyTo:'13'});const input=JSON.parse(mutations(d.calls)[0].init.body).variables.input;assert.equal(input.replyToId,'DC_11');assert.equal(input.discussionId,'D_1');
});
test('GitLab uses verified Discussion ID and can convert individual notes into reply threads',async()=>{
 const h=await harness('gitlab');await h.write({action:'reply',replyTo:'13'});assert.ok(mutations(h.calls)[0].url.endsWith('/discussions/verified_group/notes'));
 const single=await harness('gitlab',url=>url.includes('/discussions?')?[{id:'individual',individual_note:true,notes:[glComment()]}]:undefined);await single.write({action:'reply',replyTo:'11'});assert.ok(mutations(single.calls)[0].url.endsWith('/discussions/individual/notes'));
});

for(const provider of ['github','gitlab']){
 function stateFixture(extra={}){return (url,init)=>{
  const kind=extra.kind||'issue',closed=extra.closed===true;
  if(provider==='github'&&url.endsWith('/graphql')){
   const query=JSON.parse(init.body).query,mutation=query.startsWith('mutation'),operation=(closed?'reopen':'close')+(kind==='issue'?'Issue':'Discussion');
   const value={id:'I_verified',number:42,closed:mutation?!closed:closed,updatedAt:stamp,viewerCanClose:extra.allowed!==false,viewerCanReopen:extra.allowed!==false};
   if(extra.foreign)value.number=99;if(extra.stale&&!mutation)value.updatedAt='2026-10-26T00:00:00Z';
   if(mutation&&extra.uncertain)return new Response('unavailable',{status:503});
   return mutation?{data:{[operation]:{[kind]:value}}}:{data:{repository:{nameWithOwner:'owner/repo',[kind]:value}}};
  }
  if(provider==='gitlab'&&url.endsWith('/issues/42')){
   const mutation=init.method==='PUT';if(mutation&&extra.uncertain)return new Response('unavailable',{status:503});
   return {id:1,iid:extra.foreign?99:42,project_id:9,title:'Issue',description:'Root',created_at:stamp,updated_at:extra.stale&&!mutation?'2026-10-26T00:00:00Z':stamp,state:(mutation?!closed:closed)?'closed':'opened',author:{id:extra.allowed===false?99:7,username:'reviewer'}};
  }
 };}
 test(provider+' explicit state changes require confirmation, verified permission and exact thread revision',async()=>{
  for(const extra of [{confirmed:false},{state:'deleted'},{expectedUpdatedAt:'invalid'},{file:'../foreign.kicad_pcb'},{provider:'other'}]){
   const h=await harness(provider,stateFixture());await assert.rejects(h.api.chatThreadState({...h.request,state:'closed',expectedUpdatedAt:stamp,confirmed:true,...extra}));assert.equal(mutations(h.calls).length,0);
  }
  for(const fixture of [{allowed:false},{stale:true},{foreign:true}]){
   const h=await harness(provider,stateFixture(fixture));await assert.rejects(h.api.chatThreadState({...h.request,state:'closed',expectedUpdatedAt:stamp,confirmed:true}));assert.equal(mutations(h.calls).length,0);
  }
 });
 test(provider+' close/reopen use provider-bound IDs, preserve content and deduplicate confirmed writes',async()=>{
  for(const closed of [false,true])for(const kind of provider==='github'?['issue','discussion']:['issue']){
   const h=await harness(provider,stateFixture({closed,kind})),input={...h.request,thread:{kind,number:42},state:closed?'open':'closed',expectedUpdatedAt:stamp,confirmed:true};
   const result=await h.api.chatThreadState(input);assert.equal(result.state,input.state);assert.equal(result.number,42);assert.equal((await h.api.chatThreadState(input)).duplicate,true);assert.equal(mutations(h.calls).length,1);
   const sent=JSON.parse(mutations(h.calls)[0].init.body);assert.equal(sent.body,undefined);if(provider==='gitlab')assert.deepEqual(sent,{state_event:closed?'reopen':'close'});else assert.equal(sent.variables.input[kind+'Id'],'I_verified');
  }
 });
 test(provider+' ambiguous state changes are journaled and cannot silently retry',async()=>{
  const h=await harness(provider,stateFixture({uncertain:true})),input={...h.request,state:'closed',expectedUpdatedAt:stamp,confirmed:true};await assert.rejects(h.api.chatThreadState(input));await assert.rejects(h.api.chatThreadState(input),/unconfirmed outcome/);assert.equal(mutations(h.calls).length,1);
 });
}
