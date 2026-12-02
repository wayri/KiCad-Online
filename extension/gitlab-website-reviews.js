/* Worker-side GitLab website reviews: bounded session reads, 2-phase DOM writes, durable receipts.
 * Transport only exchanges normalized review data; no website cookies or CSRF tokens enter the worker. */
((root)=>{'use strict';
 function createTabTransport({api,sessions,assertWrites=async()=>{},allowedHost=async h=>h==='https://gitlab.com',delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),now=()=>Date.now()}={}){
  const tickets=new Map(),helpers=new Set(),leased=new Set(),quarantined=new Map(),sendQueues=new Map();
  function matching(tab,host,repository,number,newIssue=false){
   try{
    const url=new URL(tab.url),path=url.pathname.replace(/\/+$/,'').toLowerCase(),base='/'+repository.toLowerCase();
    if(url.origin!==host||url.username||url.password||url.search)return false;
    return newIssue?(path===base+'/-/issues/new'||path===base+'/-/work_items/new'):(path===base+'/-/issues/'+number||path===base+'/-/work_items/'+number);
   }catch{return false;}
  }
  function sameRepoTab(tab,host,repository){
   try{
    const url=new URL(tab.url),path=url.pathname.replace(/\/+$/,'').toLowerCase(),base='/'+repository.toLowerCase();
    return url.origin===host&&!url.username&&!url.password&&(path===base||path.startsWith(base+'/-/')||path.startsWith(base+'/'));
   }catch{return false;}
  }
  async function liveBindings(host,repository){
   if(!await allowedHost(host))return [];
   const result=[];
   for(const candidate of (await sessions.candidates('gitlab',host,repository)).filter(n=>n.bound)){
    try{
     const tab=await api.tabs.get(candidate.id);
     if(quarantined.has(tab.id)&&quarantined.get(tab.id)!==tab.url)quarantined.delete(tab.id);
     if(sameRepoTab(tab,host,repository))result.push(tab);
    }catch{}
   }
   return result;
  }
  async function install(tabId){
   const firefox=api.runtime?.getManifest?.()?.browser_specific_settings?.gecko;
   await api.scripting.executeScript({target:{tabId,frameIds:[0]},files:[...(firefox?['firefox/browser-api.js']:[]),'chunked-replies.js','parsing.js','gitlab-session-reader.js','gitlab-session-review.js','repository-session-bridge.js']});
  }
  async function send(tabId,message){
   let queue=sendQueues.get(tabId);
   if(queue?.pending>=9)throw Object.assign(Error('The GitLab website review queue is full. Wait for the current requests and retry. Nothing was sent.'),{code:'WEBSITE_REVIEW_UNAVAILABLE'});
   if(!queue){queue={tail:Promise.resolve(),pending:0};sendQueues.set(tabId,queue);}
   queue.pending++;
   const task=queue.tail.then(async()=>{
    const host=message.host||'https://gitlab.com';
    const bound=await liveBindings(host,message.repository),tab=await api.tabs.get(tabId);
    if(!bound.length||!sameRepoTab(tab,host,message.repository))throw Object.assign(Error('The GitLab website session changed while waiting. Nothing sent.'),{code:'WEBSITE_REVIEW_UNAVAILABLE'});
    if(['prepare','prepare-create','verify','verify-create','commit','commit-create'].includes(message.action)){
     await assertWrites();
     const current=await api.tabs.get(tabId),prepared=['prepare','prepare-create'].includes(message.action),ticket=prepared?null:tickets.get(message.ticket);
     if(!prepared&&(!ticket||ticket.tabId!==tabId||ticket.host!==host||ticket.repository.toLowerCase()!==message.repository.toLowerCase()||ticket.number!==message.number||ticket.expires<now()))throw Error('GitLab website review send expired. Reload the conversation before sending.');
     if(ticket?.commitStarted)throw Error('The GitLab website review send was already attempted. Inspect its issue before retrying.');
     if(!matching(current,host,message.repository,message.number,prepared?message.action==='prepare-create':ticket.newIssue))throw Object.assign(Error('The GitLab review helper changed project or issue. Nothing sent.'),{code:'WEBSITE_REVIEW_UNAVAILABLE'});
     if(['commit','commit-create'].includes(message.action))ticket.commitStarted=true;
    }
    return api.tabs.sendMessage(tabId,{...message,host,type:'gitlab-session-review'},{frameId:0}).catch(()=>null);
   });
   queue.tail=task.catch(()=>{});
   try{return await task;}finally{queue.pending--;if(!queue.pending&&sendQueues.get(tabId)===queue)sendQueues.delete(tabId);}
  }
  async function finish(ticket,confirmed){
   if(ticket.owned){
    if(confirmed){try{const tab=await api.tabs.get(ticket.tabId);if(matching(tab,ticket.host,ticket.repository,ticket.number,ticket.newIssue))await api.tabs.remove(ticket.tabId);}catch{}helpers.delete(ticket.tabId);}
   }else{
    try{
     const tab=await api.tabs.get(ticket.tabId);
     if(confirmed&&ticket.originalUrl){
      if(matching(tab,ticket.host,ticket.repository,ticket.number,ticket.newIssue)&&tab.url!==ticket.originalUrl)await api.tabs.update(ticket.tabId,{url:ticket.originalUrl,active:false});
      quarantined.delete(ticket.tabId);
     }else if(tab.url!==ticket.originalUrl&&sameRepoTab(tab,ticket.host,ticket.repository))quarantined.set(ticket.tabId,tab.url);
    }catch{}finally{leased.delete(ticket.tabId);}
   }
  }
  async function invoke(message){
   const host=message.host||'https://gitlab.com',mutation=['prepare','verify','commit','prepare-create','verify-create','commit-create'].includes(message.action),newIssue=message.action.endsWith('-create');
   if(!await allowedHost(host))throw Error('Configure and grant access to this GitLab host first.');
   if(mutation)await assertWrites();
   for(const [k,v]of tickets)if(v.expires<now()){tickets.delete(k);await finish(v,false);}
   let bound=await liveBindings(host,message.repository);
   if(!bound.length){const ticket=tickets.get(message.ticket);if(ticket){tickets.delete(message.ticket);await finish(ticket,false);}throw Error('The GitLab website session is no longer connected. Open '+host+'/'+message.repository+' (complete SSO if prompted), then click Reconnect.');}
   if(!mutation){bound=bound.filter(tab=>!leased.has(tab.id)&&!helpers.has(tab.id));if(!bound.length)throw Error('A comment send is using the GitLab website session. Its readback will refresh when the send finishes.');}
   if(['verify','commit','verify-create','commit-create'].includes(message.action)){
    const ticket=tickets.get(message.ticket);
    if(!ticket||ticket.host!==host||ticket.repository.toLowerCase()!==message.repository.toLowerCase()||ticket.number!==message.number)throw Error('GitLab website review send expired. Reload before sending.');
    let creationAttempted=false;
    try{
     const tab=await api.tabs.get(ticket.tabId);
     if(!matching(tab,host,message.repository,message.number,ticket.newIssue)){tickets.delete(message.ticket);await finish(ticket,false);throw Error('The GitLab review helper changed project or issue. Nothing sent.');}
     const reply=await send(tab.id,message);
     if(['commit','commit-create'].includes(message.action))tickets.delete(message.ticket);
     if(reply?.ok===false&&reply.code==='WEBSITE_REVIEW_UNAVAILABLE')throw Object.assign(Error(reply.error),{code:reply.code});
     if(message.action==='commit-create'){
      creationAttempted=true;
      for(let i=0;i<80;i++){
       await delay(250);
       const current=await api.tabs.get(tab.id);
       let iid=null;
       try{const u=new URL(current.url),m=new RegExp('^/'+message.repository.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'/-/(?:issues|work_items)/([1-9][0-9]*)$','i').exec(u.pathname.replace(/\/+$/,''));if(m)iid=Number(m[1]);}catch{}
       if(Number.isSafeInteger(iid)&&iid>0&&current.status==='complete'){
        await finish({...ticket,number:iid,newIssue:false},true);
        const nowIso=new Date(now()).toISOString();
        return {provider:'gitlab',host,kind:'issue',number:iid,author:ticket.account,title:ticket.title,messageId:String(iid),url:`${host}/${message.repository}/-/issues/${iid}`,createdAt:nowIso,updatedAt:nowIso,transport:'website-session'};
       }
      }
      await finish(ticket,false);
      throw Error('GitLab issue creation was attempted but not confirmed. Inspect the GitLab helper tab before retrying; no automatic duplicate Create was sent.');
     }
     if(!reply?.ok){if(message.action==='commit')await finish(ticket,false);throw Error(reply?.error||'GitLab website did not confirm the review operation. Inspect its issue before retrying.');}
     if(message.action==='commit')await finish(ticket,true);
     return reply.result;
    }catch(error){
     tickets.delete(message.ticket);await finish(ticket,false);
     if(creationAttempted&&error?.code==='WEBSITE_REVIEW_UNAVAILABLE')throw Object.assign(Error('GitLab issue creation was attempted but readback is unavailable. Inspect GitLab before retrying.'),{code:'WEBSITE_REVIEW_UNCERTAIN'});
     throw error;
    }
   }
   if(['prepare','prepare-create'].includes(message.action)){
    if(tickets.size>=8)throw Error('Wait for the existing GitLab review sends before opening another.');
    for(const id of helpers)try{await api.tabs.get(id);}catch{helpers.delete(id);}
    if(helpers.size>=8)throw Error('Inspect or close the existing GitLab review helper tabs before sending again.');
    let tab,owned=false,originalUrl,context;
    try{
     const destination=`${host}/${message.repository}/-/issues/${newIssue?'new':message.number}`;
     const hostGranted=await api.permissions?.contains?.({origins:[host+'/*']}).catch(()=>false);
     if(hostGranted){
      owned=true;tab=await api.tabs.create({url:destination,active:false});helpers.add(tab.id);
      context={tabId:tab.id,owned,host,repository:message.repository,number:message.number,newIssue,title:message.title,body:message.body};
     }else{
      for(const candidate of bound){
       if(leased.has(candidate.id)||helpers.has(candidate.id)||quarantined.has(candidate.id))continue;
       leased.add(candidate.id);
       try{
        await install(candidate.id);
        const inspected=await send(candidate.id,{host,repository:message.repository,action:'lease-inspect'}),current=await api.tabs.get(candidate.id);
        if(inspected?.ok&&inspected.result?.safeToNavigate===true&&current.url===candidate.url){tab=current;break;}
       }catch{}
       leased.delete(candidate.id);
      }
      if(!tab)throw Error(bound.some(item=>leased.has(item.id))?'Wait for the existing comment send in this GitLab tab.':'Keep existing GitLab drafts open. Open a clean tab for this GitLab project and reconnect before sending.');
      originalUrl=tab.url;context={tabId:tab.id,owned,originalUrl,host,repository:message.repository,number:message.number,newIssue,title:message.title,body:message.body};
      tab=await api.tabs.update(tab.id,{url:destination,active:false});
     }
     for(let i=0;i<150;i++){
      const current=await api.tabs.get(tab.id);
      if(current.status==='complete'&&matching(current,host,message.repository,message.number,newIssue)){tab=current;break;}
      if(current.status==='complete'&&i>=30){tab=current;break;}
      await delay(100);
     }
     if(tab.status!=='complete'||!matching(tab,host,message.repository,message.number,newIssue)){leased.delete(tab.id);throw Error('GitLab requires sign-in, SSO or another action in the review helper. No comment was sent.');}
     await sessions.remember({...tab,url:`${host}/${message.repository}${new URL(tab.url).pathname.slice(message.repository.length+1)}`},{provider:'gitlab',host,repository:message.repository});
     await install(tab.id);await assertWrites();
     const reply=await send(tab.id,message);
     if(!reply?.ok){
      if(message.action==='prepare'&&reply?.code==='WEBSITE_ISSUE_COMPOSER_MISSING'){await finish(context,true);context=null;throw Object.assign(Error(reply.error),{code:reply.code});}
      throw Error(reply?.error||'GitLab did not prepare the review draft. Nothing sent.');
     }
     if(typeof reply.result?.ticket!=='string')throw Error('GitLab did not confirm the review draft. Nothing sent.');
     tickets.set(reply.result.ticket,{...context,body:reply.result.body||message.body,account:reply.result.account,expires:now()+30000});
     return reply.result;
    }catch(error){if(context)await finish(context,false);throw error;}
   }
   let failure;
   for(const tab of bound){
    let reply=await send(tab.id,message);
    if(!reply&&await sessions.recover(tab.id,'gitlab',host,message.repository))reply=await send(tab.id,message);
    if(reply?.ok)return reply.result;
    if(typeof reply?.error==='string')failure=reply.error.slice(0,500);
   }
   throw Error(failure||'Open '+host+'/'+message.repository+' and reconnect its GitLab website session.');
  }
  return {invoke};
 }
 function create({call,storage,assertWrites,assertPolicy=async()=>{},reserve,comments,crypto=root.crypto,now=()=>Date.now()}={}){
  const locks=new Map(),confirmed=new Map();
  async function commitFailure(error,operation,digest,message){
   if(error?.code==='WEBSITE_REVIEW_UNAVAILABLE'){
    try{await storage.set({[operation]:{status:'not-sent',digest}});}catch{throw Error(error.message+' The local receipt could not be updated; automatic retries remain blocked.');}
    throw error;
   }
   throw Error(message);
  }
  async function send({host='https://gitlab.com',repository,number,body,clientMutationId,confirmedSend}){
   if(confirmedSend!==true||!Number.isSafeInteger(number)||number<1||typeof clientMutationId!=='string'||!/^[A-Za-z0-9_-]{4,100}$/.test(clientMutationId)||typeof body!=='string'||!body.trim()||new TextEncoder().encode(body).length>59000)throw Error('Explicit Send and a valid GitLab review message are required.');
   const operation='website-gitlab-review:'+JSON.stringify([host,repository.toLowerCase(),number,clientMutationId]);
   if(locks.has(operation))throw Error('This message is already being sent.');
   const work=(async()=>{
    await assertWrites();
    const policy=await assertPolicy(host,repository);
    const account=policy.login;
    const fingerprint=JSON.stringify([host,repository.toLowerCase(),number,body,account.toLowerCase()]);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint))),n=>n.toString(16).padStart(2,'0')).join('');
    const record=confirmed.get(operation)||(await storage.get(operation))[operation];
    if(record&&record.status!=='not-sent'){
     if(record.digest!==digest)throw Error('This send ID belongs to a different message or GitLab account.');
     if(record.status==='done')return {...record.result,duplicate:true};
     throw Error('A previous GitLab Send has an unconfirmed outcome. Inspect GitLab before retrying; automatic resends are blocked.');
    }
    const marked=body.replace(/\r\n?/g,'\n')+'\n\n<!-- pocket-kiview-session:'+(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientMutationId)?clientMutationId:crypto.randomUUID())+' -->';
    await reserve(host);
    const prepared=await call({host,repository,number,action:'prepare',body:marked});
    if(prepared.account?.toLowerCase()!==account.toLowerCase()||prepared.repository?.toLowerCase()!==repository.toLowerCase()||prepared.number!==number||typeof prepared.ticket!=='string')throw Error('GitLab website account or draft changed. Nothing sent.');
    await assertPolicy(host,repository);
    const checked=await call({host,repository,number,action:'verify',ticket:prepared.ticket});
    if(checked?.verified!==true||checked.account?.toLowerCase()!==account.toLowerCase())throw Error('GitLab website account changed. Nothing sent.');
    await assertWrites();
    await storage.set({[operation]:{status:'pending',digest,account:prepared.account,body:marked,startedAt:new Date(now()).toISOString()}});
    await assertWrites();
    let result;
    try{result=await call({host,repository,number,action:'commit',ticket:prepared.ticket});}
    catch(error){await commitFailure(error,operation,digest,'GitLab comment was attempted but not confirmed. Inspect GitLab before retrying; this message will not be resent automatically.');}
    const target=new URL(result?.url||'about:blank');
    if(result?.author?.toLowerCase()!==account.toLowerCase()||result.number!==number||target.origin!==host||target.pathname.toLowerCase()!==`/${repository}/-/issues/${number}`.toLowerCase()||!/^#note_[0-9]+$/.test(target.hash))throw Error('GitLab did not confirm the matching comment. Inspect its issue before retrying.');
    const receipt={status:'done',digest,result};confirmed.set(operation,receipt);if(confirmed.size>64)confirmed.delete(confirmed.keys().next().value);
    try{await storage.set({[operation]:receipt});}catch{result={...result,receiptWarning:'Posted on GitLab; the local receipt could not be saved.'};}
    return result;
   })();
   locks.set(operation,work);try{return await work;}finally{locks.delete(operation);}
  }
  async function createIssue({host='https://gitlab.com',repository,title,body,clientMutationId,confirmedSend}){
   if(confirmedSend!==true||typeof title!=='string'||!title.trim()||title.length>255||typeof body!=='string'||!body.trim()||new TextEncoder().encode(body).length>59000||typeof clientMutationId!=='string'||!/^[A-Za-z0-9_-]{4,100}$/.test(clientMutationId))throw Error('Explicit Send, a title and a valid GitLab issue message are required.');
   const operation='website-gitlab-new-issue:'+JSON.stringify([host,repository.toLowerCase(),clientMutationId]);
   if(locks.has(operation))throw Error('This GitLab issue is already being created.');
   const work=(async()=>{
    await assertWrites();
    const policy=await assertPolicy(host,repository);
    const account=policy.login;
    const fingerprint=JSON.stringify([host,repository.toLowerCase(),title,body,account.toLowerCase()]);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint))),n=>n.toString(16).padStart(2,'0')).join('');
    const record=confirmed.get(operation)||(await storage.get(operation))[operation];
    if(record&&record.status!=='not-sent'){
     if(record.digest!==digest)throw Error('This GitLab issue send ID belongs to another draft or account.');
     if(record.status==='done')return {...record.result,duplicate:true};
     throw Error('A previous GitLab Create has an unconfirmed outcome. Inspect GitLab before retrying; no automatic duplicate issue will be created.');
    }
    const marked=body.replace(/\r\n?/g,'\n')+'\n\n<!-- pocket-kiview-session:'+(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientMutationId)?clientMutationId:crypto.randomUUID())+' -->';
    await reserve(host);
    const prepared=await call({host,repository,title,body:marked,action:'prepare-create'});
    if(prepared.account?.toLowerCase()!==account.toLowerCase()||prepared.repository?.toLowerCase()!==repository.toLowerCase()||typeof prepared.ticket!=='string')throw Error('GitLab website account or draft changed. Nothing created.');
    await assertPolicy(host,repository);
    const checked=await call({host,repository,ticket:prepared.ticket,action:'verify-create'});
    if(checked?.verified!==true||checked.account?.toLowerCase()!==account.toLowerCase())throw Error('GitLab website account changed. Nothing created.');
    await assertWrites();
    await storage.set({[operation]:{status:'pending',digest,account:prepared.account,title,body:marked,startedAt:new Date(now()).toISOString()}});
    await assertWrites();
    let result;
    try{result=await call({host,repository,ticket:prepared.ticket,action:'commit-create'});}
    catch(error){await commitFailure(error,operation,digest,'GitLab issue creation was attempted but not confirmed. Inspect GitLab before retrying.');}
    const url=new URL(result?.url||'about:blank');
    if(result?.author?.toLowerCase()!==account.toLowerCase()||!Number.isSafeInteger(result.number)||result.number<1||url.origin!==host||url.pathname.toLowerCase()!==`/${repository}/-/issues/${result.number}`.toLowerCase())throw Error('GitLab did not confirm the matching new issue. Inspect GitLab before retrying.');
    const receipt={status:'done',digest,result};confirmed.set(operation,receipt);if(confirmed.size>64)confirmed.delete(confirmed.keys().next().value);
    try{await storage.set({[operation]:receipt});}catch{result={...result,receiptWarning:'Created on GitLab; the local receipt could not be saved.'};}
    return result;
   })();
   locks.set(operation,work);try{return await work;}finally{locks.delete(operation);}
  }
  async function chat(message,{readThread}){
   const scope=comments.normalizeScope({...message,provider:'gitlab'}),{kind,number}=message.thread||{};
   if(!['issue','discussion'].includes(kind)||!Number.isSafeInteger(number)||number<1||!['create','reply'].includes(message.action))throw Error('Choose a valid GitLab Issue conversation.');
   let body=message.body;
   if(typeof body!=='string'||body.includes('<!-- kicad-review:')&&!message.annotation)throw Error('Use validated drawing context for review metadata.');
   if(message.annotation){
    const note=comments.validateComment(message.annotation);
    if(note.id!==message.clientMutationId||note.text!==body||note.anchor.provider!=='gitlab'||note.anchor.host!==scope.host||note.anchor.repository.toLowerCase()!==scope.repository.toLowerCase()||note.anchor.ref!==scope.ref||note.anchor.file!==scope.file)throw Error('Review context does not match this message.');
    if(note.capture)throw Error('GitLab Browser Session posts text & drawing anchors only. Remove the screenshot (or connect a GitLab token / attach on GitLab) before sending.');
    const {capture,...metadata}=note;body=comments.toMarkdown(metadata);
   }
   if(message.action==='reply'){
    const thread=await readThread({...scope,kind:'issue',number}),target=(thread.comments||[]).find(n=>n.id===message.replyTo);
    if(!target)throw Error('Reload the conversation before replying to this message.');
    body='> Reply to ['+(target.author||'message')+']('+target.url+')\n\n'+body;
   }
   return send({host:scope.host,repository:scope.repository,number,body,clientMutationId:message.clientMutationId,confirmedSend:message.confirmedSend});
  }
  async function publish(message){
   const note=comments.validateComment(message?.comment);
   if(note.anchor.provider!=='gitlab')throw Error('Invalid GitLab review note.');
   if(note.capture)throw Error('GitLab Browser Session posts text & drawing anchors without uploading private media. Click "Post without upload (keep PNG)", connect a GitLab token, or open the GitLab composer.');
   const host=note.anchor.host,repository=message.repository||note.anchor.repository,destination=message.destination;
   if(!['new-issue','issue','discussion'].includes(destination))throw Error('Choose a GitLab Issue destination.');
   const {capture,...metadata}=note,body=comments.toMarkdown(metadata);
   if(destination==='new-issue'){
    const title=(typeof message.title==='string'&&message.title.trim()?message.title.trim():`[${comments.severityInfo(note.severity).label}] KiCad review: ${note.anchor.file}`).slice(0,255);
    const created=await createIssue({host,repository,title,body,clientMutationId:note.id,confirmedSend:message.confirmedSend!==false});
    return {remoteRef:{provider:'gitlab',host,repository,kind:'issue',number:created.number,url:created.url,publishedAt:created.createdAt||new Date(now()).toISOString()},...(created.duplicate?{duplicate:true}:{}),...(created.receiptWarning?{receiptWarning:created.receiptWarning}:{})};
   }
   const number=message.number;
   if(!Number.isSafeInteger(number)||number<1)throw Error('Choose a valid GitLab issue number.');
   const posted=await send({host,repository,number,body,clientMutationId:note.id,confirmedSend:message.confirmedSend!==false});
   return {remoteRef:{provider:'gitlab',host,repository,kind:destination==='discussion'?'discussion':'issue',number,url:posted.url,publishedAt:posted.createdAt||new Date(now()).toISOString()},...(posted.duplicate?{duplicate:true}:{}),...(posted.receiptWarning?{receiptWarning:posted.receiptWarning}:{})};
  }
  return {send,createIssue,chat,publish};
 }
 root.KiCadGitLabWebsiteReviews={create,createTabTransport};
 if(typeof module==='object'&&module.exports)module.exports=root.KiCadGitLabWebsiteReviews;
})(typeof globalThis==='object'?globalThis:this);
