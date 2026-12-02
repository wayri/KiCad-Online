/* GitLab website review transport. Runs only in the user-invoked repository tab.
 * Website cookies and CSRF fields never leave this isolated script. */
((root)=>{'use strict';
 const REPO=/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/,LOGIN=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
 const integer=n=>Number.isSafeInteger(n)&&n>0,pending=new Map();
 const problem=message=>Object.assign(Error(message),{code:'WEBSITE_REVIEW_UNAVAILABLE'});
 function validateHost(value){
  let u;try{u=new URL(value);}catch{throw problem('Invalid GitLab host.');}
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.pathname!=='/'||u.origin!==value)throw problem('Invalid GitLab host.');
  return u.origin;
 }
 function scope(host,repository,location){
  host=validateHost(host);
  if(typeof repository!=='string'||repository.length>300||!REPO.test(repository)||repository.split('/').some(p=>p==='.'||p==='..'))throw problem('Invalid GitLab review repository.');
  const here=new URL(location.href),path=here.pathname.replace(/\/+$/,'').toLowerCase(),target='/'+repository.toLowerCase();
  if(here.origin!==host||here.username||here.password||!(path===target||path.startsWith(target+'/-/' )||path.startsWith(target+'/')))throw problem('Keep the matching GitLab project tab open.');
  return host;
 }
 function editorPage(location,host,repository,number,newIssue=false){
  try{
   const url=new URL(location.href),path=url.pathname.replace(/\/+$/,'').toLowerCase(),base='/'+repository.toLowerCase();
   if(url.origin!==host||url.username||url.password||url.search)return false;
   return newIssue?(path===base+'/-/issues/new'||path===base+'/-/work_items/new'):(path===base+'/-/issues/'+number||path===base+'/-/work_items/'+number);
  }catch{return false;}
 }
 function setNativeValue(element,value){
  const proto=typeof HTMLTextAreaElement==='function'&&element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:typeof HTMLInputElement==='function'&&element instanceof HTMLInputElement?HTMLInputElement.prototype:null;
  const setter=proto&&Object.getOwnPropertyDescriptor(proto,'value')?.set;
  if(setter)setter.call(element,value);else element.value=value;
  const EventCtor=root.Event||Event;
  element.dispatchEvent?.(new EventCtor('input',{bubbles:true}));
  element.dispatchEvent?.(new EventCtor('change',{bubbles:true}));
 }
 function visible(node){
  return node&&node.isConnected!==false&&!node.hidden&&!node.closest?.('[hidden],[aria-hidden="true"]')&&node.getClientRects?.().length>0;
 }
 async function switchToPlainMarkdown(doc,delay){
  const toggles=[...(doc.querySelectorAll?.('button')||[])].filter(btn=>visible(btn)&&!btn.disabled&&/switch to plain text/i.test((btn.textContent||'')+' '+(btn.getAttribute?.('aria-label')||'')+' '+(btn.getAttribute?.('title')||'')));
  if(toggles.length){toggles[0].click?.();await delay(120);}
 }
 function leaseSafe(doc,location){
  const path=new URL(location.href).pathname;
  if(/\/(?:-\/)?(?:edit|new|ide|upload|settings)(?:\/|$)/i.test(path))return false;
  return ![...(doc.querySelectorAll?.('textarea,input,[contenteditable="true"]')||[])].some(n=>{
   if(!visible(n)||n.disabled||n.readOnly||['hidden','search','checkbox','radio','submit','button','file'].includes(String(n.type||'').toLowerCase()))return false;
   return String(n.isContentEditable?n.textContent:n.value||'').trim().length>0;
  });
 }
 function composer(doc,initialPrepare=false){
  const candidates=[...(doc.querySelectorAll?.('textarea[name="note[note]"], #note-body, textarea[data-testid="comment-field"], textarea[data-testid="markdown-editor-form-field"], textarea.js-note-text, main textarea')||[])].filter(n=>{
   if(n.closest?.('.md,.note-text'))return false;
   const name=n.getAttribute?.('name')||'',id=n.id||'',placeholder=String(n.getAttribute?.('placeholder')||'').trim(),label=String(n.getAttribute?.('aria-label')||'').trim();
   return name==='note[note]'||id==='note-body'||n.getAttribute?.('data-testid')==='comment-field'||/^(?:Write a comment|Add a comment|Comment|Reply)/i.test(placeholder)||/^(?:Comment|Write a comment|Add a comment|Description)/i.test(label);
  });
  const boxes=candidates.filter(n=>!n.disabled&&!n.readOnly&&visible(n));
  if(!candidates.length&&initialPrepare)throw Object.assign(Error('The GitLab comment composer is unavailable. Open the issue on GitLab to post. No comment was sent.'),{code:'WEBSITE_ISSUE_COMPOSER_MISSING'});
  if(boxes.length!==1)throw problem('Open the issue on GitLab to use its comment composer.');
  const box=boxes[0];
  for(let parent=box.parentElement;parent&&parent!==doc.body;parent=parent.parentElement){
   const buttons=[...(parent.querySelectorAll?.('button,input[type="submit"]')||[])].filter(n=>{
    if(!visible(n))return false;
    const text=String(n.textContent||n.value||'').replace(/[\u200b-\u200d]/g,'').trim();
    if(/close|reopen|cancel/i.test(text))return false;
    return /^(?:Comment|Add comment|Save comment)$/i.test(text)||n.getAttribute?.('data-testid')==='comment-button';
   });
   if(buttons.length===1&&parent.querySelectorAll('textarea').length===1)return {box,button:buttons[0]};
  }
  throw problem('GitLab comment controls changed. Use its website composer; no comment was sent.');
 }
 function newIssueComposer(doc){
  const titles=[...(doc.querySelectorAll?.('input[name="issue[title]"], #issue_title, [data-testid="issue-title-input"] input, input[data-testid="issue-title-input"], [data-testid="work-item-title-input"] input, input[data-testid="work-item-title-input"], main input[placeholder*="Title" i], main input[aria-label*="Title" i]')||[])].filter(n=>visible(n)&&!n.disabled&&!n.readOnly);
  const bodies=[...(doc.querySelectorAll?.('textarea[name="issue[description]"], #issue_description, textarea[data-testid="markdown-editor-form-field"], textarea.js-gfm-input, main textarea[placeholder*="description" i], main textarea[aria-label*="Description" i]')||[])].filter(n=>visible(n)&&!n.disabled&&!n.readOnly);
  const buttons=[...(doc.querySelectorAll?.('main button, main input[type="submit"], form button, form input[type="submit"]')||[])].filter(n=>{
   if(!visible(n))return false;
   const text=String(n.textContent||n.value||'').replace(/[\u200b-\u200d]/g,'').trim();
   return /^(?:Create issue|Create work item|Submit issue)$/i.test(text)||n.getAttribute?.('data-testid')==='issuable-create-button';
  });
  if(titles.length!==1||bodies.length!==1||buttons.length!==1)throw problem('GitLab new-Issue controls changed. Use Open GitLab composer; no issue was created.');
  return {title:titles[0],box:bodies[0],button:buttons[0]};
 }
 function create({fetch:fetcher=root.fetch,document=root.document,location=root.location,crypto=root.crypto,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),now=()=>Date.now()}={}){
  async function apiGet(host,repository,path){
   scope(host,repository,location);
   const url=host+path,parsed=new URL(url);
   if(parsed.origin!==host||parsed.username||parsed.password||parsed.hash)throw problem('Invalid GitLab website API URL.');
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   try{
    const response=await fetcher(url,{method:'GET',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});
    if(response.status===401||response.status===403)throw problem('Sign in to this GitLab project (and complete any group SAML SSO) before commenting.');
    if(response.status===404)return null;
    if(!response.ok||!/json/i.test(response.headers.get('content-type')||''))throw problem('GitLab website review access is unavailable. Check sign-in or SSO in the project tab.');
    const text=await response.text();
    if(text.length>2*1024*1024)throw problem('GitLab review response exceeds its size budget.');
    return JSON.parse(text);
   }finally{clearTimeout(timer);}
  }
  async function currentAccount(host,repository){
   const user=await apiGet(host,repository,'/api/v4/user');
   if(!user||!integer(user.id)||!LOGIN.test(user.username||''))throw problem('Sign in to GitLab in the matching project tab before commenting.');
   return user.username;
  }
  function purgeExpired(){for(const [k,v]of pending)if(v.expires<now())pending.delete(k);}
  async function dispatch(message){
   purgeExpired();
   const host=scope(message?.host||'https://gitlab.com',message?.repository,location),repository=message.repository;
   if(message.action==='lease-inspect')return {safeToNavigate:leaseSafe(document,location)};
   if(message.action==='mentions'){
    const q=String(message.query||'').trim().replace(/^@/,'');
    if(q.length>64||/[\x00-\x1f\x7f]/.test(q))throw problem('Invalid mention query.');
    const rows=await apiGet(host,repository,`/api/v4/projects/${encodeURIComponent(repository)}/members/all?per_page=30${q?'&query='+encodeURIComponent(q):''}`);
    if(!Array.isArray(rows))return {users:[],warnings:['GitLab member suggestions are unavailable for this project.']};
    const users=[];const seen=new Set();
    for(const row of rows.slice(0,50)){
     const login=row?.username;if(!LOGIN.test(login||'')||seen.has(login.toLowerCase()))continue;
     seen.add(login.toLowerCase());users.push({login,name:typeof row.name==='string'?row.name.slice(0,120):'',roles:['Member'],url:host+'/'+login});
    }
    return {users,warnings:[]};
   }
   if(message.action==='prepare'){
    const number=message.number,body=message.body;
    if(!integer(number)||typeof body!=='string'||!body.trim()||new TextEncoder().encode(body).length>60000)throw problem('Invalid GitLab comment draft.');
    if(!editorPage(location,host,repository,number,false))throw problem('GitLab helper is not on the target issue page. Nothing was sent.');
    const account=await currentAccount(host,repository);
    await switchToPlainMarkdown(document,delay);
    const fields=composer(document,true);
    setNativeValue(fields.box,body);
    await delay(50);
    if(fields.box.value!==body)throw problem('GitLab composer did not accept the draft text. Nothing was sent.');
    const ticket=crypto.randomUUID();
    pending.set(ticket,{kind:'comment',host,repository,number,body,account,fields,expires:now()+30000,verifiedAt:0});
    return {ticket,account,host,repository,number,body};
   }
   if(message.action==='verify'){
    const entry=pending.get(message.ticket);
    if(!entry||entry.kind!=='comment'||entry.repository.toLowerCase()!==repository.toLowerCase()||entry.number!==message.number||!editorPage(location,host,repository,entry.number,false))throw problem('GitLab comment draft expired. Nothing was sent.');
    const account=await currentAccount(host,repository);
    if(account.toLowerCase()!==entry.account.toLowerCase()){pending.delete(message.ticket);throw problem('GitLab website account changed. Nothing was sent.');}
    const fields=composer(document,false);
    if(fields.box!==entry.fields.box||fields.box.value!==entry.body||fields.button.disabled){pending.delete(message.ticket);throw problem('GitLab comment draft changed before sending. Nothing was sent.');}
    entry.verifiedAt=now();entry.expires=now()+20000;
    return {verified:true,account:entry.account};
   }
   if(message.action==='commit'){
    const entry=pending.get(message.ticket);pending.delete(message.ticket);
    if(!entry||entry.kind!=='comment'||!entry.verifiedAt||now()-entry.verifiedAt>15000||!editorPage(location,host,repository,entry.number,false))throw problem('GitLab comment verification expired before sending. Nothing was sent.');
    if(entry.fields.box.value!==entry.body||entry.fields.button.disabled)throw problem('GitLab comment controls changed before sending. Nothing was sent.');
    entry.fields.button.click();
    for(let i=0;i<40;i++){
     await delay(300);
     const groups=await apiGet(host,repository,`/api/v4/projects/${encodeURIComponent(repository)}/issues/${entry.number}/discussions?per_page=100&page=1`).catch(()=>null);
     if(!Array.isArray(groups))continue;
     for(const g of groups)for(const note of g?.notes||[]){
      if(note?.system===true||!integer(note?.id))continue;
      if(String(note.author?.username||'').toLowerCase()===entry.account.toLowerCase()&&note.body===entry.body){
       return {provider:'gitlab',host,kind:'issue',number:entry.number,author:note.author.username,messageId:String(note.id),url:`${host}/${repository}/-/issues/${entry.number}#note_${note.id}`,createdAt:note.created_at,updatedAt:note.updated_at||note.created_at,transport:'website-session'};
      }
     }
    }
    throw Object.assign(Error('GitLab comment submission was attempted, but readback has not confirmed it yet. Inspect the issue before retrying.'),{code:'WEBSITE_REVIEW_UNCERTAIN'});
   }
   if(message.action==='prepare-create'){
    const title=message.title,body=message.body;
    if(typeof title!=='string'||!title.trim()||title.length>255||typeof body!=='string'||!body.trim()||new TextEncoder().encode(body).length>60000)throw problem('Invalid GitLab new-issue draft.');
    if(!editorPage(location,host,repository,null,true))throw problem('GitLab helper is not on the new-issue page. Nothing was created.');
    const account=await currentAccount(host,repository);
    await switchToPlainMarkdown(document,delay);
    const fields=newIssueComposer(document);
    setNativeValue(fields.title,title);setNativeValue(fields.box,body);
    await delay(50);
    if(fields.title.value!==title||fields.box.value!==body)throw problem('GitLab new-Issue controls did not accept the draft. No issue was created.');
    const ticket=crypto.randomUUID();
    pending.set(ticket,{kind:'create',host,repository,title,body,account,fields,expires:now()+30000,verifiedAt:0});
    return {ticket,account,host,repository,title,body};
   }
   if(message.action==='verify-create'){
    const entry=pending.get(message.ticket);
    if(!entry||entry.kind!=='create'||entry.repository.toLowerCase()!==repository.toLowerCase()||!editorPage(location,host,repository,null,true))throw problem('GitLab new-issue draft expired. Nothing was created.');
    const account=await currentAccount(host,repository);
    if(account.toLowerCase()!==entry.account.toLowerCase()){pending.delete(message.ticket);throw problem('GitLab website account changed. Nothing was created.');}
    const fields=newIssueComposer(document);
    const checks=[];if(fields.title!==entry.fields.title)checks.push('title-element');if(fields.title.value!==entry.title)checks.push('title-value');if(fields.box!==entry.fields.box)checks.push('body-element');if(fields.box.value!==entry.body)checks.push('body-value');if(fields.button.disabled)checks.push('button-disabled');
    if(checks.length){pending.delete(message.ticket);throw problem('GitLab new-Issue draft changed before creating. Checks: '+checks.join(', ')+'.');}
    entry.verifiedAt=now();entry.expires=now()+20000;
    return {verified:true,account:entry.account};
   }
   if(message.action==='commit-create'){
    const entry=pending.get(message.ticket);pending.delete(message.ticket);
    if(!entry||entry.kind!=='create'||!entry.verifiedAt||now()-entry.verifiedAt>15000||!editorPage(location,host,repository,null,true))throw problem('GitLab new-issue verification expired. Nothing was created.');
    if(entry.fields.title.value!==entry.title||entry.fields.box.value!==entry.body||entry.fields.button.disabled)throw problem('GitLab new-Issue controls changed before creating. Nothing was created.');
    entry.fields.button.click();
    return {attempted:true,account:entry.account};
   }
   throw problem('Unsupported GitLab website review action.');
  }
  return {dispatch};
 }
 root.KiCadGitLabSessionReview={create,scope,editorPage,leaseSafe,composer,newIssueComposer};
 if(typeof module==='object'&&module.exports)module.exports=root.KiCadGitLabSessionReview;
})(typeof globalThis==='object'?globalThis:this);
