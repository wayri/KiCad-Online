/* Normalize explicit pane dismissal controls without changing their handlers. */
((root)=>{'use strict';
 function decorate(scope){
  const buttons=[...(scope.matches?.('button')?[scope]:[]),...(scope.querySelectorAll?.('button')||[])];
  for(const button of buttons){const label=button.textContent?.trim();if(label!=='Close'||!button.closest?.('header,.sidebar-heading,.panel-heading,.section-page-header'))continue;
   if(button.closest?.('.chat-panel'))continue;
   button.classList.add('surface-dismiss');
   if(root.KiCadUIIcons?.decorateClose(button))continue;
   if(!button.getAttribute('aria-label'))button.setAttribute('aria-label','Close');
   if(!button.getAttribute('title'))button.setAttribute('title',button.getAttribute('aria-label'));
   button.textContent='×';
  }
 }
 function install(d,host){
  decorate(d);
  const observer=host.MutationObserver?new host.MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)decorate(node);}):null;
  if(d.body)observer?.observe(d.body,{childList:true,subtree:true});
  const dropdownSelector='#workspaceHelpers,.workspace-detach-menu,.revision-picker,.note-more-actions,.chat-options-menu,.chat-message-more,.sheet-instance-stacks,.sheet-overview-guide,.tool-overflow,.layers-menu,.viewer-layers,.viewer-more';
  function dismissLocal(target){
   const openMenus=d.querySelectorAll?.(dropdownSelector)||[];
   for(const menu of openMenus){if(menu.open&&(!target||!menu.contains?.(target)))menu.open=false;}
   if(!target){
    for(const dialog of d.querySelectorAll?.('dialog.navigation-help-dialog[open]')||[])dialog.close?.();
    host.dispatchEvent?.(new (host.CustomEvent||CustomEvent)('kicad:outside-dismiss'));
   }
  }
  const onPointerDown=event=>{
   const target=event.target;
   dismissLocal(target);
   if(target?.tagName==='DIALOG'&&target.open&&target.classList?.contains('navigation-help-dialog')){
    const r=target.getBoundingClientRect?.();
    if(r&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))target.close?.();
   }
   const origin=host.location?.origin;if(!origin||origin==='null')return;
   const payload={type:'kicad-ui:outside-pointer'};
   if(host.parent&&host.parent!==host){try{host.parent.postMessage(payload,origin);}catch{}}
   for(const frame of d.querySelectorAll?.('iframe')||[]){
    if(frame===target||frame.contains?.(target))continue;
    try{frame.contentWindow?.postMessage(payload,origin);}catch{}
   }
  };
  const onMessage=event=>{
   if(!host.location?.origin||event.origin!==host.location.origin||event.data?.type!=='kicad-ui:outside-pointer')return;
   dismissLocal(null);
   for(const frame of d.querySelectorAll?.('iframe')||[]){
    if(frame.contentWindow===event.source)continue;
    try{frame.contentWindow?.postMessage({type:'kicad-ui:outside-pointer'},host.location.origin);}catch{}
   }
  };
   const onKeyDown=event=>{
    if(event.key!=='Escape')return;
    let closed=false;
    for(const menu of d.querySelectorAll?.(dropdownSelector)||[]){if(menu.open){menu.open=false;closed=true;}}
    if(closed)event.stopPropagation?.();
   };
   d.addEventListener?.('pointerdown',onPointerDown,true);
   d.addEventListener?.('keydown',onKeyDown,true);
   host.addEventListener?.('message',onMessage);
   return()=>{observer?.disconnect();d.removeEventListener?.('pointerdown',onPointerDown,true);d.removeEventListener?.('keydown',onKeyDown,true);host.removeEventListener?.('message',onMessage);};
 }
 const api={decorate,install};if(typeof module==='object'&&module.exports)module.exports=api;root.KiCadCompactSurfaces=api;
 if(root.document){const start=()=>install(root.document,root);if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start,{once:true});else start();}
})(globalThis);
