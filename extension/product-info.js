/* Local product identity and explicit checks for public release metadata. */
((root)=>{'use strict';
 const valid=value=>typeof value==='string'&&/^\d+(?:\.\d+){1,3}$/.test(value);
 function info(){
  const saved=root.KiCadProductVersion||{};let manifest={};try{manifest=root.chrome?.runtime?.getManifest?.()||{};}catch{}
  const release=valid(manifest.version)?manifest.version:valid(saved.release)?saved.release:valid(root.KiCadVSCodeContext?.version)?root.KiCadVSCodeContext.version:null;
  const appVersion=valid(manifest.version)?manifest.version:valid(saved.appVersion)?saved.appVersion:release;
  const label=typeof manifest.version_name==='string'?manifest.version_name.slice(0,160):'';
  const development=Boolean(manifest.manifest_version&&saved.release==='__RELEASE_VERSION__');
  return {release,appVersion,platform:saved.platform&&!saved.platform.startsWith('__')?saved.platform:manifest.manifest_version?'Browser extension':'Development checkout',label,development,extensionId:typeof root.chrome?.runtime?.id==='string'?root.chrome.runtime.id.slice(0,100):null};
 }
 function caption(value=info()){return value.release?(value.development?'Development build · base ':'Version ')+value.appVersion+(value.appVersion!==value.release?' · viewer release '+value.release:'')+(value.label?' · '+value.label:''):'Development checkout · not a packaged release';}
 const stores={chrome:'https://chromewebstore.google.com/detail/klfdjlbngpoopegjmbajaidgodpmjaoc',firefox:'https://addons.mozilla.org/firefox/addon/pocket-kiview-kicad-review/'};
 const author='Yawar B (wayri)',repository='https://github.com/wayri/KiCad-Online';
 const releases=repository+'/releases';
 function newer(candidate,current){
  if(!valid(candidate)||!valid(current))return false;
  const a=candidate.split('.').map(Number),b=current.split('.').map(Number);
  for(let i=0;i<4;i++){const difference=(a[i]||0)-(b[i]||0);if(difference)return difference>0;}
  return false;
 }
 async function checkRelease(current){
  if(!current||!root.fetch||!root.AbortController)return null;
  const controller=new root.AbortController();
  const timeout=root.setTimeout(()=>controller.abort(),4500);
  try{
   const response=await root.fetch('https://api.github.com/repos/wayri/KiCad-Online/releases?per_page=5',{
    credentials:'omit',redirect:'error',signal:controller.signal
   });
   if(!response.ok)return null;
   const entries=await response.json();
   if(!Array.isArray(entries))return null;
   let version=current;
   for(const release of entries.slice(0,5)){
    if(release?.draft!==false||typeof release.tag_name!=='string'||!release.tag_name.startsWith('v'))continue;
    const candidate=release.tag_name.slice(1);
    if(newer(candidate,version))version=candidate;
   }
   return newer(version,current)?{status:'release_available',version}:null;
  }catch{return null;}finally{root.clearTimeout(timeout);}
 }
 let updateCheck=null;
 let availableUpdate=null;
 let listeningForUpdates=false;
 const updateRuntime=()=>root.browser?.runtime||root.chrome?.runtime;
 function announceUpdate(version){
  if(info().development||!valid(version)||version===info().release||version===availableUpdate?.version)return;
  availableUpdate={status:'update_available',version};
  const document=root.document;
  for(const status of document?.querySelectorAll('[data-product-update-status]')||[]){
   status.textContent=updateMessage(availableUpdate);
  }
  for(const button of document?.querySelectorAll('[data-product-about]')||[]){
   if(button.hasAttribute('data-product-update-alert'))continue;
   button.setAttribute('data-product-update-alert','');
   const alert=document.createElement('span');
   alert.textContent=' · Update available';
   button.append(alert);
  }
 }
 function listenForUpdates(){
  if(listeningForUpdates||info().development)return;
  const event=updateRuntime()?.onUpdateAvailable;
  if(typeof event?.addListener!=='function')return;
  event.addListener(details=>announceUpdate(details?.version));
  listeningForUpdates=true;
 }
 async function checkStore(runtime){
  if(!runtime?.requestUpdateCheck)return {status:'unsupported'};
  let timer;
  try{
   const request=root.browser?.runtime===runtime?runtime.requestUpdateCheck():new Promise((resolve,reject)=>{
    runtime.requestUpdateCheck((status,details)=>{if(runtime.lastError)reject(new Error('Update check failed'));else resolve(typeof status==='object'?status:{status,version:details?.version});});
   });
   const result=root.setTimeout?await Promise.race([request,new Promise(resolve=>{timer=root.setTimeout(()=>resolve({status:'error'}),4500);})]):await request;
   if(!['no_update','throttled','update_available'].includes(result?.status))return {status:'error'};
   if(result.status==='update_available'&&!valid(result.version))return {status:'error'};
   if(result.status==='update_available')announceUpdate(result.version);
   return {status:result.status,version:result.version};
  }catch{return {status:'error'};}finally{if(timer)root.clearTimeout(timer);}
 }
 async function checkUpdates(){
  if(updateCheck)return updateCheck;
  const installed=info();
  updateCheck=(async()=>{
   const published=checkRelease(installed.release);
   const store=installed.development?{status:'development'}:await checkStore(updateRuntime());
   if(store.status==='update_available')return store;
   return await published||store;
  })();
  try{return await updateCheck;}finally{updateCheck=null;}
 }
 function updateMessage(result){
  switch(result.status){
   case 'release_available':return 'Version '+result.version+' is on GitHub. Store copies update when the browser offers it. Unpacked copies can be updated from Downloads.';
   case 'development':return 'Local development copy. Store updates do not replace this installation; update its source folder and reload it, or install the store edition.';
   case 'unsupported':return 'Use your browser’s extension manager to check for updates. Store-installed copies follow the browser’s update settings.';
   case 'no_update':return 'No update is available for this installation. Store review, rollout and organization policies can delay availability.';
   case 'throttled':return 'The browser checked recently. Try again later; automatic updates remain managed by your browser.';
   case 'update_available':return 'Version '+result.version+' is ready. Save drafts, then close KiCad Online tabs or restart the browser to let it update.';
   default:return 'Could not check for updates. Try again later or use your browser’s extension manager.';
  }
 }
 function updateControls(host){
  const d=root.document;if(!d||!host||host.hasAttribute('data-update-controls'))return;
  host.setAttribute('data-update-controls','');
  const button=d.createElement('button');button.type='button';button.textContent='Check for updates';
  const status=d.createElement('p');status.setAttribute('role','status');status.setAttribute('data-product-update-status','');status.style.cssText='font-size:13px;overflow-wrap:anywhere';
  const initial=availableUpdate||(info().development?{status:'development'}:
   !updateRuntime()?.requestUpdateCheck?{status:'unsupported'}:null);
  status.textContent=initial?updateMessage(initial):'Store updates are managed automatically by your browser.';
  const download=d.createElement('a');download.textContent='GitHub downloads';download.href=releases;download.target='_blank';download.rel='noopener noreferrer';
  button.onclick=async()=>{
   button.disabled=true;status.textContent='Checking for updates…';
   try{
    const result=await checkUpdates();
    const current=availableUpdate||result;
    status.textContent=updateMessage(current);
    download.href=current.status==='release_available'?releases+'/tag/v'+current.version:releases;
   }finally{button.disabled=false;}
  };
  const links=d.createElement('p');links.style.cssText='display:flex;gap:12px;flex-wrap:wrap;font-size:13px';
  for(const [key,label] of [['chrome','Chrome Web Store'],['firefox','Firefox Add-ons']]){const a=d.createElement('a');a.href=stores[key];a.textContent=label;a.target='_blank';a.rel='noopener noreferrer';links.append(a);}
  links.append(download);
  host.append(button,status,links);
  if(host.id==='check-for-updates'&&root.location?.hash==='#check-for-updates'){
   host.scrollIntoView?.({block:'center'});
   button.focus?.({preventScroll:true});
   void button.onclick();
  }
 }
 function showAbout(){
  const d=root.document;if(!d)return;const existing=d.getElementById('pocketKiViewAbout');if(existing){existing.focus();return existing;}
  const value=info(),dialog=d.createElement('dialog');dialog.id='pocketKiViewAbout';dialog.setAttribute('aria-labelledby','kiCadAboutTitle');
  dialog.style.cssText='width:min(34rem,calc(100vw - 32px));max-width:none;box-sizing:border-box;padding:20px;border:1px solid #8886;border-radius:12px;color:inherit;background:Canvas;overflow:auto;max-height:85dvh';
  const title=d.createElement('h2');title.id='kiCadAboutTitle';title.textContent='About KiCad Online';title.style.cssText='font-size:18px;margin:0 0 8px';
  const version=d.createElement('p');version.textContent=caption(value);version.setAttribute('data-product-version','');version.style.margin='0 0 4px';
  const platform=d.createElement('small');platform.textContent=value.platform+(value.extensionId?' · Installation '+value.extensionId:'');platform.style.cssText='display:block;overflow-wrap:anywhere';
  const credits=d.createElement('p');
  const source=d.createElement('a');source.textContent='wayri/KiCad-Online';source.href=repository;source.target='_blank';source.rel='noopener noreferrer';
  credits.append('Author: '+author+' · Repository: ',source);
  const description=d.createElement('p');description.textContent='An independent hardware design viewer for KiCad projects. Open a saved design to inspect it, trace connections, and review changes between revisions.';
  const features=d.createElement('dl');
  features.style.cssText='display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 12px;margin:14px 0;align-items:baseline';
  for(const [heading,body]of [
   ['Inspect','View schematics, PCB layouts, and 3D assemblies. Cross-highlight components and nets.'],
   ['Analyze','Use the bill of materials, review Gerber fabrication files, and plot saved KiCad or SPICE simulation data.'],
   ['Review','Compare design revisions and attach comments to a part, net, or drawing location.']
  ]){
   const label=d.createElement('dt');label.textContent=heading;label.style.fontWeight='650';
   const detail=d.createElement('dd');detail.textContent=body;detail.style.margin='0';
   features.append(label,detail);
  }
  const handling=d.createElement('p');handling.textContent='Review local files offline or open projects from GitHub and GitLab. Send review comments to the selected repository, or save a local draft.';
  const links=d.createElement('p');if(value.release){const release=d.createElement('a');release.textContent=(value.development?'Base release notes · v':'Release notes · v')+value.release;release.href=releases+'/tag/v'+value.release;release.target='_blank';release.rel='noopener noreferrer';links.append(release);}
  const heading=d.createElement('header');heading.style.cssText='display:flex;align-items:flex-start;justify-content:space-between;gap:12px';
  const close=d.createElement('button');close.type='button';close.textContent='×';close.title='Close About';close.setAttribute('aria-label',close.title);close.style.cssText='font:inherit;flex:none;min-width:28px;min-height:28px;padding:0';close.onclick=()=>dialog.close();
  heading.append(title,close);
  root.KiCadUIIcons?.decorateClose(close);
  const updates=d.createElement('div');updateControls(updates);
  dialog.append(heading,version,platform,credits,description,features,handling,links,updates);listenForUpdates();dialog.addEventListener('close',()=>dialog.remove());dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
  d.body.append(dialog);dialog.showModal();close.focus();return dialog;
 }
 function decorate(){for(const node of root.document?.querySelectorAll('[data-product-version]')||[])node.textContent=caption();for(const node of root.document?.querySelectorAll('[data-product-about]')||[])node.addEventListener('click',showAbout);for(const node of root.document?.querySelectorAll('[data-product-updates]')||[])updateControls(node);if(root.document?.querySelector?.('[data-product-about],[data-product-updates]'))listenForUpdates();}
 const api={info,caption,showAbout,decorate,checkUpdates,updateMessage};if(typeof module==='object'&&module.exports)module.exports=api;else{root.KiCadProductInfo=api;if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',decorate,{once:true});else decorate();}
})(globalThis);
