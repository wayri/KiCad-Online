/* Local-only startup diagnostics. Never capture design URLs, credentials or source. */
((root)=>{'use strict';
 const records=[],seen=new Set();let panel=null,queued=false,accessBadge=null,accessPanel=null,errorBadge=null,dismissed=false,hasStartupFailure=false;
 const accessCopy={
  'script-access':['Viewer script could not load','A required viewer script is missing or blocked. Reload or update the extension and check its site access. If the browser is managed, ask your administrator to check its policy. The browser has not confirmed an organization block.'],
  'organization-block':['Blocked by browser policy','The browser explicitly reported an administrator or organization policy block. Ask your browser administrator to allow the extension and required repository hosts.'],
  'client-block':['Blocked by this browser','The browser reported a client-side block. Check site access, browser protection settings and installed extensions. An organization policy is not confirmed.'],
  connection:['Repository connection failed','The browser did not identify the cause. Check your network and run Check viewer connection in extension settings. Network, proxy, firewall or browser policy may be responsible.'],
  'site-access':['Required site access is disabled','Allow the required repository site access in extension settings. If your organization has locked it, contact your browser administrator.'],
  forbidden:['Repository access denied','The repository service returned HTTP 403. Check account permissions and rate limits. This response alone does not establish an organization policy block.'],
  authentication:['Repository sign-in required','The repository service rejected the current credentials (HTTP 401). Reconnect your account in extension settings.'],
  'rate-limit':['Repository request limit reached','Wait for the repository service limit to reset or connect your account in extension settings.']
 };
 function alertHeading(doc,title,close,label){
  const heading=doc.createElement('header');
  Object.assign(heading.style,{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:'8px'});
  close.textContent='×';close.title=label;close.setAttribute('aria-label',label);
  Object.assign(close.style,{flex:'none',marginRight:'0',minWidth:'30px',minHeight:'30px',padding:'0'});
  heading.append(title,close);return heading;
 }
 function showAccessIssue(issue){
  const copy=accessCopy[issue?.kind];if(!copy)return;
  const d=root.document;if(!d)return;
  if(!d.body){d.addEventListener('DOMContentLoaded',()=>showAccessIssue(issue),{once:true});return;}
  if(!accessBadge){
   accessBadge=d.createElement('button');accessBadge.id='viewerAccessWarning';accessBadge.type='button';accessBadge.textContent='!';
   accessBadge.setAttribute('aria-controls','viewerAccessDetails');accessBadge.setAttribute('aria-expanded','true');
   Object.assign(accessBadge.style,{position:'fixed',top:'6px',right:'8px',zIndex:'2147483647',width:'28px',height:'28px',minHeight:'28px',padding:'0',border:'1px solid #fca5a5',borderRadius:'50%',background:'#b91c1c',color:'#fff',font:'bold 19px/1 system-ui',cursor:'pointer',boxShadow:'0 2px 8px #0004'});
   accessPanel=d.createElement('section');accessPanel.id='viewerAccessDetails';accessPanel.setAttribute('role','alert');
   Object.assign(accessPanel.style,{position:'fixed',top:'42px',right:'8px',zIndex:'2147483646',width:'min(390px,calc(100vw - 16px))',maxHeight:'min(340px,55vh)',overflow:'auto',boxSizing:'border-box',padding:'14px',border:'1px solid #e17c87',borderRadius:'9px',background:'#fff3f4',color:'#661521',font:'13px/1.5 system-ui',boxShadow:'0 8px 24px #0004'});
   const title=d.createElement('strong');title.id='viewerAccessTitle';const help=d.createElement('p');help.id='viewerAccessHelp';help.style.margin='8px 0 12px';
   const settings=d.createElement('button');settings.type='button';settings.textContent='Extension settings';settings.hidden=!root.chrome?.runtime?.openOptionsPage;settings.onclick=()=>root.chrome.runtime.openOptionsPage();
   const dismiss=d.createElement('button');dismiss.type='button';dismiss.textContent='Dismiss';dismiss.onclick=()=>{accessPanel.hidden=true;accessBadge.setAttribute('aria-expanded','false');accessBadge.focus?.();};
   for(const button of [settings,dismiss])Object.assign(button.style,{minHeight:'32px',padding:'5px 9px',marginRight:'6px',border:'1px solid #d6a3ab',borderRadius:'5px',background:'#fff',color:'#661521',font:'inherit',cursor:'pointer'});
   accessPanel.append(alertHeading(d,title,dismiss,'Dismiss repository access warning'),help,settings);d.body.append(accessBadge,accessPanel);
   accessBadge.onclick=()=>{accessPanel.hidden=!accessPanel.hidden;accessBadge.setAttribute('aria-expanded',String(!accessPanel.hidden));};
   root.addEventListener('keydown',event=>{if(event.key==='Escape'&&!accessPanel.hidden){event.preventDefault();accessPanel.hidden=true;accessBadge.setAttribute('aria-expanded','false');accessBadge.focus?.();}});
   root.addEventListener('pointerdown',event=>{if(!accessPanel.hidden&&!accessPanel.contains(event.target)&&!accessBadge.contains(event.target)){accessPanel.hidden=true;accessBadge.setAttribute('aria-expanded','false');}});
  }
  accessBadge.hidden=false;accessBadge.title=copy[0];accessBadge.setAttribute('aria-label',copy[0]);accessBadge.setAttribute('aria-expanded','true');
  accessPanel.hidden=false;accessPanel.querySelector('#viewerAccessTitle').textContent=copy[0];accessPanel.querySelector('#viewerAccessHelp').textContent=copy[1];
 }
 function clearAccessIssue(){if(accessBadge)accessBadge.hidden=true;if(accessPanel)accessPanel.hidden=true;}
 function filename(value){
  if(!value)return 'viewer script';
  try{
   const page=new URL(root.location?.href),src=new URL(value,page),name=src.pathname.split('/').pop();
   if(src.protocol!==page.protocol||src.host!==page.host||src.username||src.password)return 'viewer script';
   return /^[a-z0-9_.-]{1,90}\.js$/i.test(name)?name:'viewer script';
  }catch{return 'viewer script';}
 }
 function sourceFrame(error){
  if(typeof error?.stack!=='string')return {};
  for(const frame of error.stack.slice(0,16000).split('\n').slice(0,30)){
   const match=/^\s*(?:at\s+.*?|[^@]*@)((?:https?|chrome-extension|moz-extension|file|vscode-webview):\/\/[^\s)]+):(\d+):(\d+)\)?\s*$/.exec(frame);
   if(match&&filename(match[1])!=='viewer script')return {file:match[1],line:Number(match[2]),column:Number(match[3])};
  }
  return {};
 }
 function report(kind,file,line=0,name='Error',column=0){
  const record={kind,file:filename(file),line:Number.isSafeInteger(line)&&line>0?line:0,column:Number.isSafeInteger(column)&&column>0?column:0,name:/^[A-Za-z]+Error$/.test(name)?name:'Error'};
  const fatal=kind==='Missing or blocked script',key=JSON.stringify(record);
  if(seen.has(key))return;
  if(records.length<6){seen.add(key);records.push(record);}
  else if(!fatal||hasStartupFailure)return;
  else{records[records.length-1]=record;seen.add(key);}
  if(fatal){hasStartupFailure=true;dismissed=false;}
  render();
 }
 function reportError(kind,error){
  if(error?.name==='AbortError')return;
  const frame=sourceFrame(error);
  const label=typeof kind==='string'&&kind.trim()?kind.trim():'Runtime error';
  report(label,frame.file,frame.line,error?.name||'Error',frame.column);
  try{root.console?.warn?.('[KiCad Online]',label,error);}catch{}
 }
 function guard(kind,fn,fallback=undefined){
  try{
   const result=fn();
   if(result&&typeof result.then==='function'){
    return result.catch(err=>{reportError(kind,err);return fallback;});
   }
   return result;
  }catch(err){
   reportError(kind,err);
   return fallback;
  }
 }
 function safe(kind,fn,fallback=undefined){
  if(typeof fn!=='function')return ()=>fallback;
  return function(...args){return guard(kind,()=>fn.apply(this,args),fallback);};
 }
 function clearErrors(){
  records.length=0;seen.clear();hasStartupFailure=false;dismissed=true;
  if(panel)panel.hidden=true;
  if(errorBadge){errorBadge.hidden=true;errorBadge.style.display='none';}
 }
 function diagnostics(){let version='development';try{version=root.chrome?.runtime?.getManifest?.().version||root.KiCadVSCodeContext?.version||version;}catch{}
  return ['KiCad Online diagnostics','Version: '+version,...records.map(r=>r.kind+': '+r.file+(r.line?':'+r.line+(r.column?':'+r.column:''):'')+' ('+r.name+')')].join('\n');
 }
 function render(){
  const d=root.document;if(!d)return;
  if(!d.body){if(!queued){queued=true;d.addEventListener('DOMContentLoaded',()=>{queued=false;render();},{once:true});}return;}
  if(!panel){
   panel=d.createElement('section');panel.id='viewerStartupError';panel.setAttribute('role','status');
   Object.assign(panel.style,{position:'fixed',right:'8px',bottom:'8px',width:'min(390px,calc(100vw - 16px))',boxSizing:'border-box',zIndex:'2147483647',padding:'12px',border:'1px solid var(--line,#b55035)',borderRadius:'10px',background:'var(--panel,#202428)',color:'var(--text,#eef0f3)',font:'13px/1.45 system-ui',maxHeight:'45vh',overflow:'auto',boxShadow:'0 3px 18px #0006'});
   const title=d.createElement('strong');title.id='viewerErrorTitle';
   const help=d.createElement('p');help.id='viewerErrorHelp';help.style.margin='4px 0 8px';
   const detailGroup=d.createElement('details'),summary=d.createElement('summary');summary.textContent='Diagnostics';
   const details=d.createElement('pre');details.id='viewerStartupDetails';details.style.whiteSpace='pre-wrap';
   detailGroup.append(summary,details);
   const reload=d.createElement('button');reload.id='viewerErrorReload';reload.type='button';reload.textContent='Reload viewer';reload.onclick=()=>root.location.reload();
   const copy=d.createElement('button');copy.type='button';copy.textContent='Copy diagnostics';copy.onclick=async()=>{try{await root.navigator.clipboard.writeText(diagnostics());copy.textContent='Copied';}catch{detailGroup.open=true;}};
   const clearBtn=d.createElement('button');clearBtn.id='viewerErrorClear';clearBtn.type='button';clearBtn.textContent='Clear';clearBtn.onclick=()=>clearErrors();
   const close=d.createElement('button');close.type='button';close.onclick=()=>{dismissed=true;render();errorBadge.focus?.();};
   errorBadge=d.createElement('button');errorBadge.id='viewerErrorBadge';errorBadge.type='button';errorBadge.textContent='⚠';errorBadge.title='Viewer errors — click to view diagnostics';errorBadge.setAttribute('aria-label','Viewer errors');errorBadge.setAttribute('aria-controls',panel.id);
   Object.assign(errorBadge.style,{position:'fixed',right:'8px',bottom:'8px',zIndex:'2147483647',width:'32px',height:'32px',minWidth:'32px',minHeight:'32px',padding:'0',display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:'14px',lineHeight:'1',cursor:'pointer'});
   errorBadge.onclick=()=>{dismissed=false;render();close.focus?.();};
   for(const button of [reload,copy,clearBtn,close])Object.assign(button.style,{minHeight:'30px',border:'1px solid var(--line,#6d747a)',borderRadius:'6px',color:'inherit',background:'var(--raised,#282e34)'});
   Object.assign(errorBadge.style,{border:'1px solid var(--danger,#d9534f)',borderRadius:'7px',color:'#ff8a8a',background:'var(--raised,#282e34)'});
   close.style.color='#f08ba1';copy.style.marginRight='8px';clearBtn.style.marginRight='8px';
   panel.append(alertHeading(d,title,close,'Dismiss viewer error'),help,copy,clearBtn,reload,detailGroup);d.body.append(panel,errorBadge);
  }
  const railSlot=d.querySelector?.('.workspace-panel-rail-right .workspace-rail-actions')||d.querySelector?.('.workspace-panel-rail-right');
  if(railSlot){
   if(errorBadge.parentNode!==railSlot)railSlot.append(errorBadge);
   Object.assign(errorBadge.style,{position:'static',right:'',bottom:'',zIndex:'',marginTop:'2px'});
   panel.style.right='52px';
  }
  panel.hidden=dismissed;errorBadge.hidden=!dismissed;errorBadge.style.display=dismissed?'inline-flex':'none';errorBadge.setAttribute('aria-expanded',String(!dismissed));
  panel.querySelector('#viewerErrorTitle').textContent=hasStartupFailure?'Viewer script could not load':'Viewer operation failed';
  panel.querySelector('#viewerErrorHelp').textContent=hasStartupFailure?'Reload the viewer. If this persists, check extension site access or share the diagnostics.':'You can continue reviewing. Copy the diagnostics if the problem returns.';
  panel.querySelector('#viewerErrorReload').hidden=!hasStartupFailure;
  panel.querySelector('#viewerStartupDetails').textContent=diagnostics();
  if(hasStartupFailure)for(const loader of d.querySelectorAll('.loading-surface')){try{loader.hidePopover?.();}catch{}loader.hidden=true;}
 }
 const api={report,reportError,guard,safe,clearErrors,diagnostics,filename,showAccessIssue,clearAccessIssue};root.KiCadStartupHealth=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(!root.document)return;
 root.addEventListener('error',event=>{
  if(event.target?.tagName==='SCRIPT'){report('Missing or blocked script',event.target.src);showAccessIssue({kind:'script-access'});if(accessPanel){accessPanel.hidden=true;accessBadge.setAttribute('aria-expanded','false');}return;}
  if(event.error||event.filename){const frame=sourceFrame(event.error);report('Runtime error',event.filename||frame.file,event.lineno||frame.line,event.error?.name,event.colno||frame.column);}
 },true);
 root.addEventListener('unhandledrejection',event=>{const reason=event.reason;if(reason?.name==='AbortError')return;const frame=sourceFrame(reason);report('Unhandled operation',frame.file,frame.line,reason?.name,frame.column);});
})(globalThis);
