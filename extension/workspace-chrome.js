/* Shared web/VS Code presentation. Existing controllers still own every action. */
((root)=>{'use strict';
 const installations=new WeakMap();
 const detachInstallations=new WeakMap();
 const detachableModes=Object.freeze([['schematic','Schematic'],['layout','Layout'],['3d','3D']]);
 function outsideWindow(event,host){const x=event.screenX,y=event.screenY,left=host.screenX,top=host.screenY,w=host.outerWidth,h=host.outerHeight;return [x,y,left,top,w,h].every(Number.isFinite)&&w>0&&h>0&&(x!==0||y!==0)&&(x<left||x>left+w||y<top||y>top+h)&&event.dataTransfer?.dropEffect==='none';}
 function installDetach(doc,host=root,holder){
  holder=holder||doc.getElementById('workspaceTabs');if(!holder||detachInstallations.has(holder))return detachInstallations.get(holder)||null;
  const make=(tag,text)=>{const node=doc.createElement(tag);if(text)node.textContent=text;return node;},menu=make('details'),summary=make('summary'),panel=make('div');menu.className='workspace-detach-menu';summary.title='Open independent linked views';summary.setAttribute('aria-label','Detach schematic, layout or 3D view');if(host.KiCadUIIcons?.icon)summary.append(host.KiCadUIIcons.icon('detach'));summary.append(make('span','Detach'));menu.append(summary,panel);
  for(const [mode,label]of detachableModes){const action=make('button','Detach '+label);action.type='button';action.setAttribute('aria-label','Detach '+label+' view');action.onclick=()=>{menu.open=false;const parentMenu=menu.closest?.('#workspaceHelpers');if(parentMenu)parentMenu.open=false;host.dispatchEvent(new host.CustomEvent('kicad-review:detach-view',{detail:{mode}}));};panel.append(action);}
  const helperPanel=doc.getElementById('workspaceHelpers')?.lastElementChild;
  const label=make('label'),sync=make('input');sync.type='checkbox';sync.checked=true;sync.setAttribute('aria-label','Cross-select detached views');sync.onchange=()=>host.dispatchEvent(new host.CustomEvent('kicad-review:detach-sync',{detail:{enabled:sync.checked}}));label.append(sync,doc.createTextNode(' Cross-select linked views'));if(!helperPanel)panel.append(label);
  const hint=make('small','Drag a drawing tab outside the window, or choose a view above.');if(!helperPanel)panel.append(hint);if(helperPanel)helperPanel.append(menu);else holder.after(menu);
  const bound=new WeakSet(),bindings=[];
  const bind=()=>{for(const tab of holder.querySelectorAll('button')){if(bound.has(tab))continue;const aria=tab.getAttribute('aria-label')||'',mode=detachableModes.find(([,name])=>aria===name+' view')?.[0];if(!mode)continue;bound.add(tab);const start=event=>{if(!event.dataTransfer)return;event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain','KiCad Online '+mode+' view');tab.classList.add('workspace-view-dragging');},end=event=>{tab.classList.remove('workspace-view-dragging');if(outsideWindow(event,host))host.dispatchEvent(new host.CustomEvent('kicad-review:detach-view',{detail:{mode}}));};tab.draggable=true;tab.addEventListener('dragstart',start);tab.addEventListener('dragend',end);bindings.push({tab,start,end});}};
  bind();const observer=host.MutationObserver?new host.MutationObserver(bind):null;observer?.observe(holder,{childList:true,subtree:true});
  const outside=event=>{if(!menu.contains(event.target))menu.open=false;},dismiss=()=>menu.open=false,key=event=>{if(event.key==='Escape')menu.open=false;},syncState=event=>{if(typeof event.detail?.enabled==='boolean')sync.checked=event.detail.enabled;};doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',key);host.addEventListener('kicad-review:detach-state',syncState);host.addEventListener?.('kicad:outside-dismiss',dismiss);
  const api={dispose(){observer?.disconnect();for(const {tab,start,end}of bindings){tab.draggable=false;tab.removeEventListener('dragstart',start);tab.removeEventListener('dragend',end);}doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',key);host.removeEventListener('kicad-review:detach-state',syncState);host.removeEventListener?.('kicad:outside-dismiss',dismiss);menu.remove();detachInstallations.delete(holder);}};detachInstallations.set(holder,api);return api;
 }

 // A derived view of controller-owned highlights; never owns selection state.
 const highlightBars=new WeakMap();
 function updateHighlights(doc,state){
  const holder=doc.getElementById('reviewWorkspace');if(!holder)return null;
  let view=highlightBars.get(holder);
  if(!view){
   const make=(tag,text)=>{const node=doc.createElement(tag);if(text)node.textContent=text;return node;};
   const bar=make('section'),label=make('strong'),chips=make('div'),dp=make('button','Highlight DP'),commentBtn=make('button','+ Comment'),fit=make('button','Fit highlights'),clear=make('button','Clear highlights'),settings=make('button','Display');
   dp.className='workspace-highlight-dp';dp.hidden=true;
   commentBtn.className='workspace-highlight-comment';
   settings.className='workspace-highlight-display';
   bar.className='workspace-highlight-bar';bar.setAttribute('aria-label','Current highlights');chips.className='workspace-highlight-chips';
   for(const node of [dp,commentBtn,fit,clear,settings])node.type='button';
   commentBtn.title='Add review comment on highlighted selection';fit.title='Fit highlighted geometry';clear.title='Clear all highlights';settings.title='Highlight and display options';
   commentBtn.onclick=()=>doc.getElementById('quickCommentButton')?.click()||doc.getElementById('commentSelected')?.click();
   bar.append(label,chips,dp,commentBtn,fit,clear,settings);
   const slot=doc.getElementById('highlightBarSlot')||doc.getElementById('frameControls')||holder;
   slot.append(bar);
   view={bar,label,chips,dp,fit,clear,settings,signature:null};highlightBars.set(holder,view);
  }else{
   const slot=doc.getElementById('highlightBarSlot');
   if(slot&&view.bar.parentNode!==slot)slot.append(view.bar);
  }
  const nets=state.nets||[],count=state.objectCount||0;
  view.bar.hidden=!(nets.length||count);
  view.label.textContent='Highlighted';
  const signature=JSON.stringify([nets.map(n=>[n.id,n.name]),count]);
  if(signature!==view.signature){
   view.signature=signature;view.chips.replaceChildren();
   for(const net of nets){const chip=doc.createElement('span');chip.className='workspace-highlight-chip';chip.textContent=net.name;chip.title=net.name;const palette=root.KiCadSheetHierarchyLinks?.netColor;if(palette){chip.style?.setProperty('--highlight-chip-dark',palette(net.name,true));chip.style?.setProperty('--highlight-chip-light',palette(net.name,false));}view.chips.append(chip);}
   if(count){const chip=doc.createElement('span');chip.className='workspace-highlight-chip';chip.textContent=count+' object'+(count===1?'':'s');view.chips.append(chip);}
  }
  if(state.dpOffer){
   view.dp.hidden=false;view.dp.textContent=state.dpOffer.label||'Highlight DP';view.dp.title=state.dpOffer.title||'Highlight differential pair';view.dp.onclick=state.dpOffer.action;
  }else{
   view.dp.hidden=true;view.dp.onclick=null;
  }
  view.fit.disabled=!state.canFit;view.fit.onclick=state.fit;view.clear.onclick=state.clear;
  view.settings.onclick=()=>{
   const dockSetup=doc.getElementById('rightTab-setup');
   if(dockSetup){dockSetup.click();return;}
   doc.getElementById('reviewToolsButton')?.click();
  };
  view.onUpdate?.();
  return view;
 }
 function setFitAvailability(doc,enabled){const holder=doc.getElementById('reviewWorkspace'),view=holder&&highlightBars.get(holder);if(view)view.fit.disabled=!enabled;}

 // The host owns workspace navigation; a BoM companion only locates parts.
 const workspaceActions=new Set(['projectButton','openProjectDashboard','openBomManager','openDraftsman','openSavedReports','viewOppositeDrawing','navigationHelpButton','themeButton']);
 function controlContext(host=root){const params=new URLSearchParams(host.KiCadVSCodeContext?.search||host.location?.search||'');return params.get('bomCompanion')==='1'?'bom-companion':params.get('headerViews')==='1'?'pane':'standalone';}
 function syncContextControls(doc,context){
  doc.body.setAttribute('data-workspace-context',context);
  for(const id of workspaceActions){const node=doc.getElementById(id);if(!node)continue;const hidden=context!=='standalone';if(node.dataset.contextHidden!==String(hidden))node.dataset.contextHidden=String(hidden);}
 }
 const secondary=['openTestpoints','filterTestpoints','highlightTestpoints','populationHighlight','toggleRuleMarkers','openBoardAnalytics','openRepositoryExplorer','openEngineeringTools','openReviewHandoff','settingsButton','themeButton','openSavedReports','openBomManager','viewRuleChecks'];

 function install(doc,host=root,controller=null){
  if(host.KiCadAndroidRuntime||doc.body.classList.contains('android-design'))return null;
  doc.body.setAttribute('data-workspace-chrome','');
  if(host.KiCadVSCodeContext)doc.body.setAttribute('data-editor-host','vscode');
  const toolbar=doc.getElementById('frameControls'),rail=doc.getElementById('drawingTools');
  if(!toolbar||!rail||!doc.getElementById('selectionMode'))return installDetach(doc,host);
  if(installations.has(toolbar)){
   const existing=installations.get(toolbar);
   if(controller)existing.bindController?.(controller);
   existing.reconcile?.();
   return existing;
  }
  const context=controlContext(host);syncContextControls(doc,context);
  // Companion controls are provided by its compact stylesheet; do not construct
  // workspace menus, simulation dialogs or detach actions in that drawing.
  if(context==='bom-companion'){const options=doc.getElementById('reviewToolsButton');if(options){options.title='Display and highlight options';options.setAttribute('aria-label','Display and highlight options');}return null;}

  const create=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;};
  let activeController=controller;
  const fullWorkspace=Boolean(doc.getElementById('propertiesPane')&&doc.getElementById('designNavigator')&&doc.getElementById('designInspector'));

  const viewNavigation=create('nav','workspace-view-navigation');viewNavigation.setAttribute('aria-label','Drawing views');
  const viewButtons=new Map();
  const openSimulation=()=>doc.getElementById('openSavedReports')?.click();
  host.addEventListener('kicad-review:simulation-view',openSimulation);

  const embeddedHeader=context==='pane';
  for(const [key,label,icon]of [['schematic','Schematic','sheet'],['layout','Layout','board'],['3d','3D','cube'],['draftsman','PrintView','draftsman'],['simulation','Simulation','analytics']]){
   const node=create('button','',label);node.type='button';node.title=label+' view';node.setAttribute('aria-label',label+' view');node.setAttribute('data-icon',icon);viewButtons.set(key,node);viewNavigation.append(node);
   node.onclick=()=>{const mode=doc.getElementById('mode3d'),board=Boolean(mode&&!mode.hidden),in3d=mode?.getAttribute('aria-pressed')==='true';
    if(key==='3d'){if(board&&!in3d&&!mode.disabled)mode.click();return;}
    if((key==='layout'&&!board)||(key==='schematic'&&board)){doc.getElementById('viewOppositeDrawing')?.click();return;}
    if(in3d&&!mode.disabled)mode.click();
    if(key==='draftsman')doc.getElementById('openDraftsman')?.click();
    if(key==='simulation')openSimulation();
   };
  }

  let standaloneTopBar=null,standaloneBrandCluster=null,standaloneActionCluster=null,standaloneProjectName=null;
  if(!embeddedHeader&&fullWorkspace){
   standaloneTopBar=create('header','standalone-top-bar');
   standaloneTopBar.id='standaloneTopBar';
   standaloneTopBar.setAttribute('aria-label','Project workspace');
   standaloneBrandCluster=create('div','standalone-brand-cluster');
   const brand=create('strong','standalone-brand','KiCad Online');
   standaloneProjectName=create('strong','workspace-project-name');
   standaloneProjectName.id='standaloneProjectName';
   standaloneProjectName.setAttribute('aria-label','Active project');
   standaloneBrandCluster.append(brand,standaloneProjectName);
   const standaloneNavCluster=create('div','standalone-nav-cluster');
   standaloneNavCluster.append(viewNavigation);
   standaloneActionCluster=create('div','standalone-action-cluster');
   standaloneTopBar.append(standaloneBrandCluster,standaloneNavCluster,standaloneActionCluster);
   toolbar.parentNode?.insertBefore?.(standaloneTopBar,toolbar);
  }else if(!embeddedHeader){
   toolbar.append(viewNavigation);
  }
  const detachUI=!embeddedHeader?installDetach(doc,host,viewNavigation):null;

  function syncStandaloneIdentity(){
   if(!standaloneProjectName)return;
   const activeSheet=doc.getElementById('activeSheet')?.textContent?.trim()||'';
   const params=new URLSearchParams(host.KiCadVSCodeContext?.search||host.location?.search||'');
   const rawFile=activeSheet||params.get('file')||'Project';
   const baseFile=rawFile.split('/').at(-1)||'';
   const stem=baseFile.replace(/\.(?:kicad_(?:pcb|sch|pro)|prjpcb|schdoc|pcbdoc|pro|sch|brd)$/i,'')||'Project';
   if(standaloneProjectName.textContent!==stem)standaloneProjectName.textContent=stem;
   if(standaloneProjectName.dataset){
    if(baseFile&&baseFile!==stem)standaloneProjectName.dataset.activeFile=baseFile;
    else delete standaloneProjectName.dataset.activeFile;
   }
   standaloneProjectName.title=rawFile?`${stem} · ${rawFile}`:stem;
  }

  function syncViewNavigation(){const mode=doc.getElementById('mode3d'),board=Boolean(mode&&!mode.hidden),three=mode?.getAttribute('aria-pressed')==='true';for(const [key,node]of viewButtons){const target=key==='3d'?mode:key==='draftsman'?doc.getElementById('openDraftsman'):key==='simulation'?doc.getElementById('openSavedReports'):null;node.disabled=key==='3d'?!board||Boolean(mode.disabled):target?target.disabled:false;const active=key===(three?'3d':board?'layout':'schematic');if(node.getAttribute('aria-pressed')!==String(active))node.setAttribute('aria-pressed',String(active));}}
  const modeObserver=host.MutationObserver?new host.MutationObserver(syncViewNavigation):null;
  const observedMode=doc.getElementById('mode3d');if(observedMode)modeObserver?.observe(observedMode,{attributes:true,attributeFilter:['hidden','disabled','aria-pressed']});

  const moved=[];
  function move(node,parent,before=null){
   if(!node||!parent)return;
   const ref=before&&before.parentNode===parent?before:null;
   if(node.parentNode===parent&&(ref?node.nextSibling===ref:node.nextSibling===null))return;
   if(!moved.some(m=>m.node===node))moved.push({node,parent:node.parentNode,next:node.nextSibling});
   parent.insertBefore(node,ref);
  }

  let rightDock=null,leftMinimapDock=null,topNetNamesBtn=null,quickCommentBtn=null,inspectGroup=null,contextGroup=null,setupToolsBox=null;
  if(fullWorkspace){
   doc.body.setAttribute('data-unified-dock','true');
   const navigatorEl=doc.getElementById('designNavigator');
   const inspectorEl=doc.getElementById('designInspector');
   const commentsSidebar=doc.getElementById('commentsSidebar');

   // 1. Left Side Panel: Sheet Hierarchy Tree on top + Block-Diagram Minimap Dock on bottom
   leftMinimapDock=create('section','left-minimap-dock');
   leftMinimapDock.id='leftMinimapDock';
   leftMinimapDock.setAttribute('aria-label','Block diagram minimap');
   navigatorEl.append(leftMinimapDock);

   const boardMode=()=>Boolean(activeController?.pcb)||doc.body.getAttribute('data-viewer')==='pcb'||Boolean(doc.getElementById('mode3d')&&!doc.getElementById('mode3d').hidden);
   const syncLeftSidebar=()=>{
    const pcbActive=boardMode();
    const hasSheets=Boolean(activeController?.hasSheets?.())||!pcbActive;
    navigatorEl.hidden=!hasSheets;
    if(hasSheets){
     const navHeading=doc.getElementById('navigatorHeading');
     if(navHeading)navHeading.textContent='Sheets';
     const sheetsPane=doc.getElementById('sheetsPane');
     if(sheetsPane){
      sheetsPane.hidden=false;
      const sheetList=doc.getElementById('sheetList');
      if(sheetList&&!sheetList.children.length)activeController?.renderSheets?.();
     }
    }
   };

   // 2. Right Side Panel: Always-visible unified tabbed dock
   inspectorEl.hidden=false;
   const dockTabs=create('div','right-dock-tabs');
   dockTabs.id='rightDockTabs';
   dockTabs.setAttribute('role','tablist');
   dockTabs.setAttribute('aria-label','Workspace panels');

   const highlightBarSlot=create('div','right-dock-highlight-slot');
   highlightBarSlot.id='highlightBarSlot';
   const rulerDockSlot=create('div','right-dock-ruler-slot');
   rulerDockSlot.id='rulerDockSlot';

   const explorerContainer=create('section','right-dock-section');
   explorerContainer.id='explorerContainer';
   explorerContainer.hidden=true;
   const explorerSubtabs=create('div','right-dock-subtabs');
   explorerSubtabs.setAttribute('role','tablist');
   explorerSubtabs.setAttribute('aria-label','Explorer views');
   explorerContainer.append(explorerSubtabs);

   const layersContainer=create('section','right-dock-section');
   layersContainer.id='layersContainer';
   layersContainer.hidden=true;

   const setupContainer=create('section','right-dock-section right-dock-setup');
   setupContainer.id='setupContainer';
   setupContainer.hidden=true;
   setupToolsBox=create('section','setup-bench-tools');
   const setupToolsHeading=create('h3','','Tools & export');
   const setupToolsGrid=create('div','setup-bench-grid');
   const aboutBtn=create('button','setup-about-btn','About KiCad Online');
   aboutBtn.type='button';aboutBtn.setAttribute('data-icon','info');
   aboutBtn.onclick=()=>host.KiCadProductInfo?.showAbout?.();
   setupToolsBox.append(setupToolsHeading,setupToolsGrid,aboutBtn);

   // Move Explorer sub-panes into Right Side Panel
   const explorerDefs=[
    ['parts','Parts','parts','partsPane'],
    ['nets','Nets','net','netsPane'],
    ['bom','BOM','assembly','bomPane'],
    ['search','Search','search','searchPane'],
    ['rules','Checks','rules','rulesPane'],
    ['files','Files','folder','filesPane']
   ];
   const explorerButtons=new Map();
   let currentSubtab='parts';
   const activateSubtab=sub=>{
    if(!explorerButtons.has(sub))sub='parts';
    currentSubtab=sub;
    for(const [id, , ,paneId]of explorerDefs){
     const btn=explorerButtons.get(id),pane=doc.getElementById(paneId);
     if(btn)btn.setAttribute('aria-selected',String(id===sub));
     if(pane)pane.hidden=id!==sub;
    }
    if(sub==='parts')activeController?.renderObjects?.();
    if(sub==='nets')activeController?.renderNets?.();
    if(sub==='bom')activeController?.renderBom?.();
    if(sub==='search')activeController?.renderSearch?.();
    if(sub==='rules')activeController?.renderRules?.();
    if(sub==='files')activeController?.loadProjectFiles?.();
   };
   for(const [id,label,icon,paneId]of explorerDefs){
    const btn=create('button','right-dock-subtab',label);
    btn.type='button';btn.id='explorerSub-'+id;btn.setAttribute('role','tab');btn.setAttribute('data-icon',icon);
    btn.setAttribute('aria-selected',String(id==='parts'));
    btn.onclick=()=>activateSubtab(id);
    explorerButtons.set(id,btn);
    explorerSubtabs.append(btn);
    const pane=doc.getElementById(paneId);
    if(pane)move(pane,explorerContainer);
   }

   // Move Layers & Object visibility into Layers tab
   const layersPane=doc.getElementById('layersPane');
   if(layersPane)move(layersPane,layersContainer);
   const objFilter=doc.getElementById('objectVisibilityFilter');
   if(objFilter){objFilter.open=false;move(objFilter,layersContainer);}

   // Move Ruler into Ruler Dock Slot (no floating ruler bar)
   const rulerControls=doc.getElementById('rulerControls');
   if(rulerControls)move(rulerControls,rulerDockSlot);

   // Move Setup / Highlight / Variant / Diagnostics into Setup tab
   const viewerSettings=doc.getElementById('viewerSettings');
   if(viewerSettings){
    viewerSettings.removeAttribute('role');
    viewerSettings.hidden=false;
    const presetSel=doc.getElementById('displayPreset');
    const syncPreset=()=>{if(presetSel)viewerSettings.setAttribute('data-display-preset',presetSel.value||'');};
    syncPreset();
    presetSel?.addEventListener?.('change',syncPreset);
    move(viewerSettings,setupContainer);
   }
   const highlightControls=doc.getElementById('highlightControls');
   if(highlightControls){highlightControls.hidden=false;move(highlightControls,setupContainer);}
   const variantBar=doc.getElementById('variantBar');
   if(variantBar){variantBar.hidden=false;move(variantBar,setupContainer);}
   const diagnostics=doc.getElementById('diagnostics');
   if(diagnostics)move(diagnostics,setupContainer);
   setupContainer.append(setupToolsBox);

   // Move Comments sidebar inside Right Side Panel (docked inline, never floating)
   if(commentsSidebar){
    commentsSidebar.classList.remove('floating-comments');
    move(commentsSidebar,inspectorEl);
   }

   const propertiesPane=doc.getElementById('propertiesPane');
   const powerPane=doc.getElementById('powerPane');

   const tabDefs=[
    ['inspect','Inspect','inspect'],
    ['explorer','Explorer','explorer'],
    ['layers','Layers','layers'],
    ['power','Power','power'],
    ['comments','Comments','comment'],
    ['setup','Setup','settings']
   ];
   const tabButtons=new Map();
   let activeTab='inspect';
   const activate=(tab,sub)=>{
    if(tab==='layers'&&!boardMode())tab='inspect';
    if(!tabButtons.has(tab))tab='inspect';
    activeTab=tab;
    inspectorEl.hidden=false;
    for(const [id,btn]of tabButtons){
     btn.setAttribute('aria-selected',String(id===tab));
     if(id==='layers')btn.hidden=!boardMode();
    }
    if(propertiesPane)propertiesPane.hidden=tab!=='inspect';
    explorerContainer.hidden=tab!=='explorer';
    layersContainer.hidden=tab!=='layers';
    if(layersPane)layersPane.hidden=tab!=='layers';
    const layerPanel=doc.getElementById('layerPanel');
    if(layerPanel&&boardMode())layerPanel.hidden=false;
    if(powerPane)powerPane.hidden=tab!=='power';
    if(commentsSidebar){
     commentsSidebar.classList.remove('floating-comments');
     commentsSidebar.hidden=tab!=='comments';
     const commentsPane=doc.getElementById('commentsPane');
     if(commentsPane)commentsPane.hidden=tab!=='comments';
    }
    setupContainer.hidden=tab!=='setup';
    if(tab==='explorer')activateSubtab(sub||currentSubtab);
    if(tab==='power')activeController?.renderPowerTree?.();
    if(tab==='comments'){
     if(activeController?.activateComments)activeController.activateComments();
     else activeController?.renderComments?.();
    }else activeController?.deactivateComments?.();
   };

   for(const [id,label,icon]of tabDefs){
    const btn=create('button','right-dock-tab',label);
    btn.type='button';btn.id='rightTab-'+id;btn.setAttribute('role','tab');btn.setAttribute('data-icon',icon);
    btn.setAttribute('aria-selected',String(id==='inspect'));
    btn.title=label;
    btn.onclick=()=>activate(id);
    tabButtons.set(id,btn);
    dockTabs.append(btn);
   }

   const firstInspectorChild=inspectorEl.firstChild;
   inspectorEl.insertBefore(dockTabs,firstInspectorChild);
   inspectorEl.insertBefore(highlightBarSlot,firstInspectorChild);
   inspectorEl.insertBefore(rulerDockSlot,firstInspectorChild);
   inspectorEl.append(explorerContainer,layersContainer,setupContainer);

   // Relocate any already-built highlight bar into the right dock slot
   const workspaceHolder=doc.getElementById('reviewWorkspace');
   const existingBar=workspaceHolder&&highlightBars.get(workspaceHolder);
   if(existingBar)highlightBarSlot.append(existingBar.bar);

   // Fixed-slot Top Net Names quick toggle synced with #showNetNames (disabled on Schematic so Row 2 never shifts)
   const netNamesCheck=doc.getElementById('showNetNames');
   if(netNamesCheck){
    topNetNamesBtn=create('button','icon-only','Net names');
    topNetNamesBtn.type='button';
    topNetNamesBtn.id='topNetNamesButton';
    topNetNamesBtn.setAttribute('data-icon','net-names');
    topNetNamesBtn.title='Toggle pad and track net names';
    topNetNamesBtn.setAttribute('aria-label','Toggle net names');
    const syncNetNames=()=>topNetNamesBtn.setAttribute('aria-pressed',String(Boolean(netNamesCheck.checked)));
    syncNetNames();
    topNetNamesBtn.onclick=()=>{if(topNetNamesBtn.disabled)return;netNamesCheck.checked=!netNamesCheck.checked;netNamesCheck.dispatchEvent?.(new host.Event('change',{bubbles:true}));netNamesCheck.onchange?.();syncNetNames();};
    netNamesCheck.addEventListener?.('change',syncNetNames);
   }

   quickCommentBtn=create('button','icon-only','Add comment');
   quickCommentBtn.type='button';
   quickCommentBtn.id='quickCommentButton';
   quickCommentBtn.setAttribute('data-icon','comment-add');
   quickCommentBtn.title='Add review comment on selection or sheet (C)';
   quickCommentBtn.setAttribute('aria-label','Add review comment');
   quickCommentBtn.onclick=()=>{
    if(activeController?.quickAddComment){activeController.quickAddComment();return;}
    doc.getElementById('rightTab-comments')?.click();
    doc.getElementById('commentSelected')?.click();
   };

   inspectGroup=create('div','tool-group workspace-inspect-group');
   contextGroup=create('div','tool-group workspace-context-group');
   const frameActions=toolbar.querySelector('.frame-actions')||toolbar;
   frameActions.append(inspectGroup,contextGroup);

   rightDock={
    activate,
    syncLeftSidebar,
    leftMinimapDock,
    setupToolsGrid,
    setCommentCount(count){
     const btn=tabButtons.get('comments');
     if(!btn)return;
     const n=Number.isFinite(count)&&count>0?Math.min(99,Math.floor(count)):0;
     if(n>0)btn.setAttribute('data-count',n>=99?'99+':String(n));
     else btn.removeAttribute('data-count');
    },
    syncVisibility(){
     syncLeftSidebar();
     syncStandaloneIdentity();
     const pcbNow=boardMode();
     const in3d=doc.getElementById('mode3d')?.getAttribute('aria-pressed')==='true';
     const layersBtn=tabButtons.get('layers');
     if(layersBtn)layersBtn.hidden=!pcbNow;
     if(!pcbNow&&activeTab==='layers')activate('inspect');
     if(topNetNamesBtn){
      topNetNamesBtn.hidden=false;
      topNetNamesBtn.disabled=!pcbNow;
      topNetNamesBtn.title=pcbNow?'Toggle pad and track net names (2D / 3D)':'Pad & track net names (available in Layout & 3D)';
     }
     const popBtn=doc.getElementById('populationHighlight');
     if(popBtn){
      popBtn.classList?.add?.('icon-only');
      popBtn.hidden=false;
      popBtn.disabled=!pcbNow||Boolean(in3d);
     }
     const flipBtn=doc.getElementById('flipButton');
     if(flipBtn){
      flipBtn.hidden=false;
     }
     const ratsBtn=doc.getElementById('ratsnestToggle');
     if(ratsBtn&&pcbNow){
      ratsBtn.hidden=false;
      ratsBtn.disabled=Boolean(in3d);
     }
     const fastPi=doc.getElementById('openFastPI');
     if(fastPi)fastPi.hidden=!pcbNow;
    }
   };
   activeController?.setRightDock?.(rightDock);
   syncLeftSidebar();
   activate('inspect');
   host.KiCadUIIcons?.decorate?.(dockTabs);
   host.KiCadUIIcons?.decorate?.(explorerSubtabs);
   host.KiCadUIIcons?.decorate?.(setupToolsBox);
   if(topNetNamesBtn)host.KiCadUIIcons?.decorate?.(topNetNamesBtn);
   if(quickCommentBtn)host.KiCadUIIcons?.decorate?.(quickCommentBtn);
  }

  let reconciling=false;
  function reconcile(){
   if(reconciling)return;
   reconciling=true;
   try{
    syncViewNavigation();syncContextControls(doc,context);syncStandaloneIdentity();
    const mode=doc.getElementById('mode3d');
    if(mode?.parentNode===rail&&!fullWorkspace){
     mode.classList.remove('icon-only');mode.classList.add('workspace-mode-switch');
     mode.title='Toggle 3D board view';mode.setAttribute('aria-label','3D board view');
     const navHelp=doc.getElementById('navigationHelpButton');
     move(mode,toolbar,navHelp?.parentNode===toolbar?navHelp:null);
    }
    if(fullWorkspace){
     // Keep standalone top-bar items in Row 1 (#standaloneTopBar), never shifting Row 2 (#frameControls)
     if(standaloneTopBar){
      const dashBtn=doc.getElementById('openProjectDashboard');
      if(dashBtn&&dashBtn.parentNode!==standaloneBrandCluster)move(dashBtn,standaloneBrandCluster,standaloneProjectName);
      const altBadge=doc.getElementById('altiumExperimentalBadge');
      if(altBadge&&altBadge.parentNode!==standaloneBrandCluster)move(altBadge,standaloneBrandCluster);
      const themeBtn=doc.getElementById('themeButton');
      if(themeBtn&&themeBtn.parentNode!==standaloneActionCluster)move(themeBtn,standaloneActionCluster);
      const navHelp=doc.getElementById('navigationHelpButton');
      if(navHelp&&navHelp.parentNode!==standaloneActionCluster)move(navHelp,standaloneActionCluster);
     }else{
      // In embedded pane mode, never allow #altiumExperimentalBadge or #openProjectDashboard into Row 2
      const altBadge=doc.getElementById('altiumExperimentalBadge');
      const titleBox=toolbar.querySelector?.('.drawing-title');
      if(altBadge&&titleBox&&altBadge.parentNode!==titleBox)move(altBadge,titleBox);
     }

     // Cluster 1 (Fixed Viewport & Orientation slots: Fit, Sheet, -, %, +, CCW, CW, Flip)
     const zoomGroup=doc.getElementById('fitDrawing')?.parentElement;
     if(zoomGroup){
      zoomGroup.classList?.add?.('workspace-viewport-group');
      for(const id of ['rotateViewCCW','rotateViewCW','flipButton']){
       const ctrl=doc.getElementById(id);
       if(ctrl)move(ctrl,zoomGroup);
      }
     }

     // Cluster 2 (Fixed Selection & Inspection slots: Smart select, Measure, Grid, Numbers, Net names, DNP, Comments, Probe)
     if(inspectGroup){
      for(const id of ['selectionMode','measureButton','gridButton','terminalNumbersButton']){
       const ctrl=doc.getElementById(id);
       if(ctrl)move(ctrl,inspectGroup);
      }
      if(topNetNamesBtn)move(topNetNamesBtn,inspectGroup);
      for(const id of ['populationHighlight','toggleCommentMarkers']){
       const ctrl=doc.getElementById(id);
       if(ctrl){
        ctrl.classList?.add?.('icon-only');
        move(ctrl,inspectGroup);
       }
      }
      if(quickCommentBtn)move(quickCommentBtn,inspectGroup);
      const probeBtn=doc.getElementById('netQuickViews');
      if(probeBtn){probeBtn.classList?.add?.('icon-only');move(probeBtn,inspectGroup);}
     }

     // Keep #highlightDifferentialPair out of Row 2 (it lives in #highlightBarSlot in the right dock)
     const dpBtn=doc.getElementById('highlightDifferentialPair');
     if(dpBtn&&dpBtn.parentNode!==rail)move(dpBtn,rail);

     // Cluster 3 (Context tools AFTER fixed Clusters 1 & 2 so Clusters 1 & 2 never shift)
     if(contextGroup){
      for(const id of ['allSheetPagesButton','schematicVariablesButton','ratsnestToggle']){
       const ctrl=doc.getElementById(id);
       if(ctrl)move(ctrl,contextGroup);
      }
     }

     // Relocate domain-specific actions to their Explorer panes instead of duplicating them in Setup
     const projBtn=doc.getElementById('projectButton');
     if(projBtn&&projBtn.parentNode!==rail)move(projBtn,rail);
     const toggleRule=doc.getElementById('toggleRuleMarkers');
     if(toggleRule&&toggleRule.parentNode!==rail)move(toggleRule,rail);
     const bomMgr=doc.getElementById('openBomManager'),bomPane=doc.getElementById('bomPane');
     if(bomMgr&&bomPane&&bomMgr.parentNode!==bomPane){bomMgr.classList?.remove?.('icon-only');move(bomMgr,bomPane,doc.getElementById('bomSummary'));}
     const partsPane=doc.getElementById('partsPane'),objFilterSel=doc.getElementById('objectFilter');
     for(const id of ['openTestpoints','highlightTestpoints']){
      const ctrl=doc.getElementById(id);
      if(ctrl&&partsPane&&ctrl.parentNode!==partsPane){ctrl.classList?.remove?.('icon-only');move(ctrl,partsPane,objFilterSel);}
     }
     const netColorsBtn=doc.getElementById('netClassColors'),netsPane=doc.getElementById('netsPane');
     if(netColorsBtn&&netsPane&&netColorsBtn.parentNode!==netsPane){netColorsBtn.classList?.remove?.('icon-only');move(netColorsBtn,netsPane,doc.getElementById('netClassStatus'));}
     const repoExp=doc.getElementById('openRepositoryExplorer'),filesPaneEl=doc.getElementById('filesPane');
     if(repoExp&&filesPaneEl&&repoExp.parentNode!==filesPaneEl){repoExp.classList?.remove?.('icon-only');move(repoExp,filesPaneEl,filesPaneEl.firstChild);}
     // Keep only non-redundant export & standalone engineering utilities in Setup -> Tools & export
     if(rightDock?.setupToolsGrid){
      for(const id of ['downloadDrawing','openEngineeringTools','openFastPI','openReviewHandoff']){
       const ctrl=doc.getElementById(id);
       if(ctrl&&ctrl.parentNode!==rightDock.setupToolsGrid){
        ctrl.classList?.remove?.('icon-only');
        move(ctrl,rightDock.setupToolsGrid);
       }
      }
      const compat=toolbar.querySelector?.('.compatibility-button');
      if(compat&&compat.parentNode!==rightDock.setupToolsGrid)move(compat,rightDock.setupToolsGrid);
     }
     // Hide floating popups / obsolete sidebar toggles
     rail.hidden=true;
     const extra=doc.getElementById('extraReviewControls');if(extra)extra.hidden=true;
     const ruleWin=doc.getElementById('ruleWindow');if(ruleWin)ruleWin.hidden=true;
     const rulesPane=doc.getElementById('rulesPane');
     const explorerEl=doc.getElementById('explorerContainer');
     if(rulesPane&&explorerEl&&rulesPane.parentNode!==explorerEl)move(rulesPane,explorerEl);
     rightDock?.syncVisibility?.();
    }
   }finally{
    reconciling=false;
   }
  }
  reconcile();
  const observer=host.MutationObserver?new host.MutationObserver(reconcile):null;
  observer?.observe(rail,{childList:true});observer?.observe(toolbar,{childList:true});
  const activeSheetEl=doc.getElementById('activeSheet');
  if(activeSheetEl&&standaloneTopBar)observer?.observe(activeSheetEl,{childList:true,characterData:true,subtree:true});

  const selection=doc.getElementById('selectionMode');
  if(selection&&selection.options?.length>=3){
   selection.setAttribute('aria-label','Select parts or nets');
   selection.options[0].textContent='Smart select';
   selection.options[1].textContent='Parts';
   selection.options[2].textContent='Nets';
   if(selection.options[3])selection.options[3].textContent='Pins / pads';
  }
  host.KiCadUIIcons?.decorate?.(viewNavigation);
  const instance={
   bindController(next){
    activeController=next;
    if(rightDock){
     activeController?.setRightDock?.(rightDock);
     rightDock.syncVisibility();
    }
   },
   reconcile,
   close(){},
   dispose(){
    observer?.disconnect();modeObserver?.disconnect();detachUI?.dispose();
    viewNavigation.remove();host.removeEventListener('kicad-review:simulation-view',openSimulation);
    topNetNamesBtn?.remove();quickCommentBtn?.remove();inspectGroup?.remove();contextGroup?.remove();setupToolsBox?.remove();
    leftMinimapDock?.remove();standaloneTopBar?.remove();
    doc.getElementById('rightDockTabs')?.remove();
    doc.getElementById('highlightBarSlot')?.remove();
    doc.getElementById('rulerDockSlot')?.remove();
    for(const item of moved.reverse())if(item.parent)item.parent.insertBefore(item.node,item.next?.parentNode===item.parent?item.next:null);
    doc.getElementById('explorerContainer')?.remove();
    doc.getElementById('layersContainer')?.remove();
    doc.getElementById('setupContainer')?.remove();
    installations.delete(toolbar);
   }
  };
  installations.set(toolbar,instance);
  return instance;
 }
 if(typeof module==='object'&&module.exports){module.exports={install,controlContext,syncContextControls,secondary,installDetach,outsideWindow,detachableModes,updateHighlights,setFitAvailability};return;}
 root.KiCadWorkspaceChrome={install,updateHighlights,setFitAvailability};
 if(root.document){const start=()=>install(root.document,root);if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start,{once:true});else start();}
})(globalThis);
