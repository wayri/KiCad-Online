/* Shared web/VS Code presentation. Existing controllers still own every action. */
((root)=>{'use strict';
 const installations=new WeakMap();
 const detachInstallations=new WeakMap();
 const detachableModes=Object.freeze([['schematic','Schematic'],['layout','Layout'],['3d','3D'],['simulation','Simulation']]);
 function outsideWindow(event,host){const x=event.screenX,y=event.screenY,left=host.screenX,top=host.screenY,w=host.outerWidth,h=host.outerHeight;return [x,y,left,top,w,h].every(Number.isFinite)&&w>0&&h>0&&(x!==0||y!==0)&&(x<left||x>left+w||y<top||y>top+h)&&event.dataTransfer?.dropEffect==='none';}
 function installDetach(doc,host=root,holder){
  holder=holder||doc.getElementById('workspaceTabs');if(!holder||detachInstallations.has(holder))return detachInstallations.get(holder)||null;
  const make=(tag,text)=>{const node=doc.createElement(tag);if(text)node.textContent=text;return node;},menu=make('details'),summary=make('summary'),panel=make('div');menu.className='workspace-detach-menu';summary.title='Open independent linked views';summary.setAttribute('aria-label','Detach schematic, layout, 3D or simulation view');if(host.KiCadUIIcons?.icon)summary.append(host.KiCadUIIcons.icon('detach'));summary.append(make('span','Detach'));menu.append(summary,panel);
  for(const [mode,label]of detachableModes){const action=make('button','Detach '+label);action.type='button';action.setAttribute('aria-label','Detach '+label+' view');action.onclick=()=>{menu.open=false;const parentMenu=menu.closest?.('#workspaceHelpers');if(parentMenu)parentMenu.open=false;host.dispatchEvent(new host.CustomEvent('kicad-review:detach-view',{detail:{mode}}));};panel.append(action);}
  const helperPanel=doc.getElementById('workspaceHelpers')?.lastElementChild;
  if(helperPanel){
   const workspace=make('button','Open workspace in another window');workspace.type='button';
   workspace.onclick=()=>{menu.open=false;menu.closest('#workspaceHelpers').open=false;host.dispatchEvent(new host.CustomEvent('kicad-review:detach-view',{detail:{mode:'workspace'}}));};
   panel.prepend(workspace);
  }
  const label=make('label'),sync=make('input');sync.type='checkbox';sync.checked=true;sync.setAttribute('aria-label','Cross-select detached views');sync.onchange=()=>host.dispatchEvent(new host.CustomEvent('kicad-review:detach-sync',{detail:{enabled:sync.checked}}));label.append(sync,doc.createTextNode(' Cross-select linked views'));if(!helperPanel)panel.append(label);
  const hint=make('small','Drag a drawing tab outside the window, or choose a view above.');if(!helperPanel)panel.append(hint);if(helperPanel)helperPanel.append(menu);else holder.after(menu);
  const bound=new WeakSet(),bindings=[];
  const bind=()=>{for(const tab of holder.querySelectorAll('button')){if(bound.has(tab))continue;const aria=tab.getAttribute('aria-label')||'',mode=detachableModes.find(([,name])=>aria===name+' view')?.[0];if(!mode)continue;bound.add(tab);const start=event=>{if(!event.dataTransfer)return;event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain','KiCad Online '+mode+' view');tab.classList.add('workspace-view-dragging');},end=event=>{tab.classList.remove('workspace-view-dragging');if(outsideWindow(event,host))host.dispatchEvent(new host.CustomEvent('kicad-review:detach-view',{detail:{mode}}));};tab.draggable=true;tab.addEventListener('dragstart',start);tab.addEventListener('dragend',end);bindings.push({tab,start,end});}};
  bind();const observer=host.MutationObserver?new host.MutationObserver(bind):null;observer?.observe(holder,{childList:true,subtree:true});
  const outside=event=>{if(!menu.contains(event.target))menu.open=false;},dismiss=()=>menu.open=false,key=event=>{if(event.key==='Escape')menu.open=false;},syncState=event=>{if(typeof event.detail?.enabled==='boolean')sync.checked=event.detail.enabled;};doc.addEventListener('pointerdown',outside,true);doc.addEventListener('keydown',key);host.addEventListener('kicad-review:detach-state',syncState);host.addEventListener?.('kicad:outside-dismiss',dismiss);
  const api={dispose(){observer?.disconnect();for(const {tab,start,end}of bindings){tab.draggable=false;tab.removeEventListener('dragstart',start);tab.removeEventListener('dragend',end);}doc.removeEventListener('pointerdown',outside,true);doc.removeEventListener('keydown',key);host.removeEventListener('kicad-review:detach-state',syncState);host.removeEventListener?.('kicad:outside-dismiss',dismiss);menu.remove();detachInstallations.delete(holder);}};detachInstallations.set(holder,api);return api;
 }

 function positionHighlightSlot(doc,host,drawing,slot){
  let observed=[],topInset,pending;
  const sizes=host.ResizeObserver?new host.ResizeObserver(update):null;
  const structure=host.MutationObserver?new host.MutationObserver(update):null;
  function update(){
   const three=doc.getElementById('threePane'),overview=doc.getElementById('sheetOverview');
   const in3d=Boolean(three&&!three.hidden);
   let viewer,toolbar3d;
   if(in3d){
    // A scene opened from a probe is mounted inside its original wrapper.
    const candidates=[...(three.children||[])];
    while(candidates.length){
     const element=candidates.pop();
     const toolbar=element.shadowRoot?.querySelector('[part~="drawing-toolbar"], .bar');
     if(toolbar){viewer=element;toolbar3d=toolbar;break;}
     candidates.push(...(element.children||[]));
    }
   }
   const stage=viewer?.shadowRoot.querySelector('.stage');
   const moreTools=toolbar3d?.querySelector?.('#more-3d-tools');
   const overviewToolbar=overview?.querySelector('header');
   const next=[three,overview,viewer,toolbar3d,stage,moreTools,overviewToolbar];
   if(next.some((element,index)=>element!==observed[index])){
    observed=next;
    structure?.disconnect();sizes?.disconnect();
    structure?.observe(drawing,{childList:true});sizes?.observe(drawing);
    if(three)structure?.observe(three,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    if(overview)structure?.observe(overview,{childList:true,attributes:true,attributeFilter:['hidden']});
    if(viewer)structure?.observe(viewer,{attributes:true,attributeFilter:['data-compact']});
    if(toolbar3d?.parentNode)structure?.observe(toolbar3d.parentNode,{childList:true});
    if(toolbar3d)structure?.observe(toolbar3d,{attributes:true,attributeFilter:['class','style']});
    if(moreTools)structure?.observe(moreTools,{attributes:true,attributeFilter:['hidden']});
    for(const element of [toolbar3d,stage,moreTools,overviewToolbar])if(element)sizes?.observe(element);
   }
   const bounds=drawing.getBoundingClientRect?.();
   if(!bounds)return;
   const origin=bounds.top+(drawing.clientTop||0);
   const toolbarBottom=toolbar3d?.getBoundingClientRect().bottom;
   const awaiting3D=in3d&&!(toolbarBottom>origin);
   if(pending!==awaiting3D){pending=awaiting3D;slot.toggleAttribute('data-awaiting-3d',pending);}
   const moreBottom=viewer?.dataset?.compact==='true'&&moreTools&&!moreTools.hidden
    ?moreTools.getBoundingClientRect().bottom:origin;
   const bottom=Math.max(
    toolbarBottom||origin,stage?.getBoundingClientRect().top||origin,moreBottom,
    overview&&!overview.hidden?(overviewToolbar?.getBoundingClientRect().bottom??origin):origin
   );
   const inset=Math.max(0,Math.ceil(bottom-origin));
   if(inset!==topInset){topInset=inset;slot.style.setProperty('--viewport-ribbon-inset',inset+'px');}
  }
  host.addEventListener?.('resize',update);
  update();
  return ()=>{host.removeEventListener?.('resize',update);sizes?.disconnect();structure?.disconnect();};
 }

 // A derived view of controller-owned highlights; never owns selection state.
 const highlightBars=new WeakMap();
 function updateHighlights(doc,state){
  const holder=doc.getElementById('reviewWorkspace');if(!holder)return null;
  let view=highlightBars.get(holder);
  if(!view){
   const make=(tag,text)=>{const node=doc.createElement(tag);if(text)node.textContent=text;return node;};
   const bar=make('section'),label=make('strong'),chips=make('div'),dp=make('button','Highlight DP'),proto=make('button','Highlight protocol'),clearResults=make('button','Clear results'),commentBtn=make('button','+ Comment'),fit=make('button','Fit highlights'),clear=make('button','Clear highlights');
   const multiControl=doc.getElementById('multiHighlight');
   const multi=make('button','Multi-highlight');
   const syncMulti=()=>{
    const enabled=Boolean(multiControl?.checked);
    multi.setAttribute('aria-pressed',String(enabled));
    multi.title=enabled?'Multi-highlight on':'Multi-highlight off';
   };
   multi.hidden=!multiControl;
   multi.onclick=()=>{multiControl?.click();syncMulti();};
   multiControl?.addEventListener('change',syncMulti);
   dp.className='workspace-highlight-dp';dp.hidden=true;
   proto.className='workspace-highlight-dp workspace-highlight-protocol';proto.hidden=true;
   clearResults.className='workspace-highlight-dp workspace-highlight-clear-results';clearResults.hidden=true;
   commentBtn.className='workspace-highlight-comment';
   bar.className='workspace-highlight-bar';bar.setAttribute('aria-label','Current highlights');chips.className='workspace-highlight-chips';
   for(const [node,icon,caption]of [[multi,'multi-highlight','Multi-highlight'],[commentBtn,'comment-add','Add comment'],[fit,'fit','Fit highlights'],[clear,'close','Clear highlights']]){
    node.classList?.add('icon-only');
    node.setAttribute('data-icon',icon);
    node.setAttribute('aria-label',caption);
   }
   for(const node of [dp,proto,clearResults,multi,commentBtn,fit,clear])node.type='button';
   syncMulti();
   commentBtn.title='Add review comment on highlighted selection';fit.title='Fit highlighted geometry';clear.title='Clear all highlights';
   commentBtn.onclick=()=>{
    const trigger=doc.getElementById('quickCommentButton')||doc.getElementById('commentSelected');
    trigger?.click();
   };
   const actions=make('div');actions.className='workspace-highlight-actions';
   actions.append(dp,proto,clearResults,multi,commentBtn,fit,clear);
   bar.append(label,chips,actions);
   const slot=doc.getElementById('highlightBarSlot')||doc.getElementById('frameControls')||holder;
   slot.append(bar);
   root.KiCadUIIcons?.decorate?.(bar);
   view={bar,label,chips,dp,proto,clearResults,multi,fit,clear,syncMulti,dispose:()=>multiControl?.removeEventListener('change',syncMulti),signature:null};
   highlightBars.set(holder,view);
  }else{
   const slot=doc.getElementById('highlightBarSlot');
   if(slot&&view.bar.parentNode!==slot)slot.append(view.bar);
  }
  const nets=state.nets||[],parts=[...new Set(state.parts||[])],count=Math.max(0,(state.objectCount||0)-(state.parts?.length||0)),results=state.resultsOffer||null;
  view.bar.hidden=!(nets.length||parts.length||count||results);
  view.label.textContent=nets.length>1?nets.length+' nets':(nets.length||parts.length||count)?'Highlights':'Results';
  view.syncMulti();
  const signature=JSON.stringify([nets.map(n=>[n.id,n.name,n.badges]),parts,count,results?.chip||null]);
  if(signature!==view.signature){
   view.signature=signature;view.chips.replaceChildren();
   for(const net of [...nets,...parts.slice(0,12).map(name=>({name}))]){const chip=doc.createElement('span');chip.className='workspace-highlight-chip';chip.textContent=net.name;chip.title=[net.name,...(net.badges||[]).map(badge=>badge.title)].join('\n');for(const badge of net.badges||[]){const marker=doc.createElement('span');marker.className='net-popup-badge net-popup-badge-'+badge.kind;marker.textContent=badge.label;marker.setAttribute('aria-label',badge.title);chip.append(marker);}const palette=root.KiCadSheetHierarchyLinks?.netColor;if(palette){chip.style?.setProperty('--highlight-chip-dark',palette(net.name,true));chip.style?.setProperty('--highlight-chip-light',palette(net.name,false));}view.chips.append(chip);}
   if(parts.length>12){
    const more=doc.createElement('span');more.className='workspace-highlight-chip';
    more.textContent='+'+(parts.length-12)+' parts';more.title=parts.slice(12).join(', ');view.chips.append(more);
   }
   if(count){const chip=doc.createElement('span');chip.className='workspace-highlight-chip';chip.textContent=count+' object'+(count===1?'':'s');view.chips.append(chip);}
   if(results?.chip){const chip=doc.createElement('span');chip.className='workspace-highlight-chip workspace-highlight-chip-result';chip.textContent=results.chip;chip.title=results.title||'Active analysis results overlay';view.chips.append(chip);}
  }
  if(state.dpOffer){
   view.dp.hidden=false;view.dp.textContent=state.dpOffer.label||'Highlight DP';view.dp.title=state.dpOffer.title||'Highlight differential pair';view.dp.onclick=state.dpOffer.action;
  }else{
   view.dp.hidden=true;view.dp.onclick=null;
  }
  if(state.protocolOffer){
   view.proto.hidden=false;view.proto.textContent=state.protocolOffer.label||'Highlight protocol';view.proto.title=state.protocolOffer.title||'Highlight all nets of this protocol';view.proto.onclick=state.protocolOffer.action;
  }else{
   view.proto.hidden=true;view.proto.onclick=null;
  }
  if(results){
   view.clearResults.hidden=false;view.clearResults.textContent=results.label||'Clear results';view.clearResults.title=results.title||'Clear displayed analysis results';view.clearResults.onclick=results.action;
  }else{
   view.clearResults.hidden=true;view.clearResults.onclick=null;
  }
  view.fit.disabled=!state.canFit;view.fit.onclick=state.fit;view.clear.onclick=nets.length||count?state.clear:(results?.action||state.clear);
  view.onUpdate?.();
  return view;
 }
 function setFitAvailability(doc,enabled){const holder=doc.getElementById('reviewWorkspace'),view=holder&&highlightBars.get(holder);if(view)view.fit.disabled=!enabled;}

 function mountHighlightSlot(doc,host){
  const drawing=doc.getElementById('drawingHost'),holder=doc.getElementById('reviewWorkspace');
  if(!drawing||!holder)return null;
  const slot=doc.createElement('div');
  slot.id='highlightBarSlot';slot.className='viewport-highlight-slot';
  drawing.append(slot);
  const cleanup=positionHighlightSlot(doc,host,drawing,slot);
  const existing=highlightBars.get(holder);
  if(existing)slot.append(existing.bar);
  return ()=>{
   cleanup();
   const view=highlightBars.get(holder);
   if(view){view.dispose();highlightBars.delete(holder);}
   slot.remove();
  };
 }

 // The host owns workspace navigation; a BoM companion only locates parts.
 const workspaceActions=new Set(['projectButton','openProjectDashboard','openBomManager','openSavedReports','openProjectAnalytics','viewOppositeDrawing','navigationHelpButton','themeButton']);
 function controlContext(host=root){const params=new URLSearchParams(host.KiCadVSCodeContext?.search||host.location?.search||'');return params.get('bomCompanion')==='1'?'bom-companion':params.get('headerViews')==='1'?'pane':'standalone';}
 function syncContextControls(doc,context){
  doc.body.setAttribute('data-workspace-context',context);
  for(const id of workspaceActions){const node=doc.getElementById(id);if(!node)continue;const hidden=context!=='standalone';if(node.dataset.contextHidden!==String(hidden))node.dataset.contextHidden=String(hidden);}
 }
 const secondary=['openTestpoints','filterTestpoints','highlightTestpoints','populationHighlight','toggleRuleMarkers','openRepositoryExplorer','openEngineeringTools','openReviewHandoff','settingsButton','themeButton','openSavedReports','openBomManager','viewRuleChecks'];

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
  if(context==='bom-companion'){
   const options=doc.getElementById('reviewToolsButton');
   if(options){options.title='Display and highlight options';options.setAttribute('aria-label','Display and highlight options');}
   const cleanup=mountHighlightSlot(doc,host);
   if(!cleanup)return null;
   const companion={dispose(){cleanup();installations.delete(toolbar);}};
   installations.set(toolbar,companion);
   return companion;
  }

  const create=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text)node.textContent=text;return node;};
  let activeController=controller;
  const fullWorkspace=Boolean(doc.getElementById('propertiesPane')&&doc.getElementById('designNavigator')&&doc.getElementById('designInspector'));

  const viewNavigation=create('nav','workspace-view-navigation');viewNavigation.setAttribute('aria-label','Drawing views');
  const viewButtons=new Map();
  const openSimulation=()=>doc.getElementById('openSavedReports')?.click();
  host.addEventListener('kicad-review:simulation-view',openSimulation);

  const embeddedHeader=context==='pane';
  for(const [key,label,icon]of [['schematic','Schematic','sheet'],['layout','Layout','board'],['3d','3D','cube'],['simulation','Simulation','analytics'],['analytics','Analytics','analytics']]){
   const node=create('button','',label);node.type='button';node.title=label+' view';node.setAttribute('aria-label',label+' view');node.setAttribute('data-icon',icon);viewButtons.set(key,node);viewNavigation.append(node);if(key==='analytics')node.setAttribute('aria-haspopup','dialog');
   node.onclick=()=>{const mode=doc.getElementById('mode3d'),board=Boolean(mode&&!mode.hidden),in3d=mode?.getAttribute('aria-pressed')==='true';
    if(key==='analytics'){doc.getElementById('openProjectAnalytics')?.click();return;}
    if(key==='3d'){if(board&&!in3d&&!mode.disabled)mode.click();return;}
    if((key==='layout'&&!board)||(key==='schematic'&&board)){doc.getElementById('viewOppositeDrawing')?.click();return;}
    if(in3d&&!mode.disabled)mode.click();
    if(key==='simulation')openSimulation();
   };
  }

  let standaloneTopBar=null,standaloneBrandCluster=null,standaloneNavCluster=null,standaloneActionCluster=null,standaloneProjectName=null,standaloneSearchSlot=null;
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
   standaloneNavCluster=create('div','standalone-nav-cluster');
   standaloneNavCluster.append(viewNavigation);
   standaloneSearchSlot=create('div','standalone-search-slot');
   standaloneActionCluster=create('div','standalone-action-cluster');
   standaloneTopBar.append(standaloneBrandCluster,standaloneNavCluster,standaloneSearchSlot,standaloneActionCluster);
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
   const stem=baseFile.replace(/\.(?:kicad_(?:pcb|sch|pro)|prjpcb|schdoc|pcbdoc|opj|dsn|edf|alg|mcm|pro|sch|brd)$/i,'')||'Project';
   standaloneProjectName._marqueeName=stem;
   standaloneProjectName._marqueeFile=baseFile&&baseFile!==stem?baseFile:'';
   if(standaloneProjectName.dataset?.marqueeActive!=='true'&&standaloneProjectName.textContent!==stem){
    standaloneProjectName.textContent=stem;
   }
   if(standaloneProjectName.dataset){
    if(baseFile&&baseFile!==stem)standaloneProjectName.dataset.activeFile=baseFile;
    else delete standaloneProjectName.dataset.activeFile;
   }
   standaloneProjectName.title=rawFile?`${stem} · ${rawFile}`:stem;
   if(!standaloneProjectName._marqueeBound){
    standaloneProjectName._marqueeBound=true;
    standaloneProjectName.addEventListener?.('pointerenter',()=>{
     if(standaloneProjectName.scrollWidth<=standaloneProjectName.clientWidth+2)return;
     const nm=standaloneProjectName._marqueeName||'',fl=standaloneProjectName._marqueeFile||'';
     const mk=(clone)=>{
      const s=doc.createElement('span');
      s.className='marquee-copy';
      if(clone)s.setAttribute('aria-hidden','true');
      s.append(doc.createTextNode(nm));
      if(fl){const sub=doc.createElement('span');sub.className='marquee-copy-file';sub.textContent=' · '+fl;s.append(sub);}
      return s;
     };
     const track=doc.createElement('span');
     track.className='marquee-track';
     track.append(mk(false),mk(true));
     const sec=Math.max(4.5,Math.min(24,(standaloneProjectName.scrollWidth+36)/45));
     standaloneProjectName.style?.setProperty?.('--marquee-duration',sec.toFixed(2)+'s');
     if(standaloneProjectName.dataset)standaloneProjectName.dataset.marqueeActive='true';
     standaloneProjectName.replaceChildren(track);
    });
    standaloneProjectName.addEventListener?.('pointerleave',()=>{
     if(standaloneProjectName.dataset?.marqueeActive!=='true')return;
     delete standaloneProjectName.dataset.marqueeActive;
     standaloneProjectName.textContent=standaloneProjectName._marqueeName||'';
    });
   }
  }

  function syncViewNavigation(){const mode=doc.getElementById('mode3d'),board=Boolean(mode&&!mode.hidden),three=mode?.getAttribute('aria-pressed')==='true';for(const [key,node]of viewButtons){const target=key==='3d'?mode:key==='simulation'?doc.getElementById('openSavedReports'):key==='analytics'?doc.getElementById('openProjectAnalytics'):null;node.disabled=key==='3d'?!board||Boolean(mode.disabled):key==='analytics'?!target||target.disabled:target?target.disabled:false;if(key==='analytics')continue;const active=key===(three?'3d':board?'layout':'schematic');if(node.getAttribute('aria-pressed')!==String(active))node.setAttribute('aria-pressed',String(active));}}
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

  let rightDock=null,leftMinimapDock=null,panelCleanup=null,highlightPlacementCleanup=null,topNetNamesBtn=null,quickCommentBtn=null,inspectGroup=null,commentGroup=null,contextGroup=null;
  if(fullWorkspace){
   doc.body.setAttribute('data-unified-dock','true');
   const navigatorEl=doc.getElementById('designNavigator');
   const inspectorEl=doc.getElementById('designInspector');
   const commentsSidebar=doc.getElementById('commentsSidebar');
   const workspace=doc.getElementById('reviewWorkspace');
   const drawingHost=doc.getElementById('drawingHost');
   const leftRail=create('nav','workspace-panel-rail workspace-panel-rail-left');
   const rightRail=create('nav','workspace-panel-rail workspace-panel-rail-right');
   leftRail.id='leftDrawingRibbon';
   leftRail.setAttribute('aria-label','Drawing panels');
   rightRail.setAttribute('aria-label','Review panels');
   workspace.insertBefore(leftRail,navigatorEl);
   workspace.append(rightRail);
   const panelKey='kicad:unified-dock:v1';
   let stored={};
   try{stored=JSON.parse(host.localStorage.getItem(panelKey)||'{}')||{};}catch{}
   let commentsWide=stored.commentsWide===true;
   const panelState={
    left:{element:navigatorEl,label:'Sheets',open:false,pinned:stored.leftPinned===true},
    right:{element:inspectorEl,label:'Review panels',open:false,pinned:stored.rightPinned===true}
   };
   const compactDock=host.matchMedia?.('(max-width: 700px)');
   let preferredPanel='right';
   const eligible=side=>panelState[side].open&&!panelState[side].unavailable;
   const panelShown=side=>eligible(side)&&(!compactDock?.matches||side===preferredPanel||!eligible(preferredPanel));
   const syncPanels=()=>{syncPanel('left');syncPanel('right');};
   const onDockSizeChange=()=>{
    const rightWasHidden=inspectorEl.hidden;
    syncPanels();
    if(!panelShown('right')){activeController?.cancelTracePick?.();activeController?.deactivateComments?.();panelState.right.pauseFastPI?.();}
    else if(rightWasHidden){panelState.right.resumeComments?.();panelState.right.resumeFastPI?.();}
   };
   compactDock?.addEventListener?.('change',onDockSizeChange);
   const savePanels=()=>{
    try{host.localStorage.setItem(panelKey,JSON.stringify({
     leftPinned:panelState.left.pinned,
     rightPinned:panelState.right.pinned,
     commentsWide
    }));}catch{}
   };
   function panelAction(icon,label,action){
    const btn=create('button','icon-only',label);
    btn.type='button';btn.title=label;
    btn.setAttribute('aria-label',label);btn.setAttribute('data-icon',icon);btn.onclick=action;
    return btn;
   }
   const commentWidthButton=panelAction('maximize','Widen Comments',()=>{
    commentsWide=!commentsWide;
    syncCommentWidth();
    savePanels();
   });
   commentWidthButton.id='commentPanelWidth';
   commentWidthButton.hidden=true;
   commentWidthButton.setAttribute('aria-controls','commentsSidebar');
   function syncCommentWidth(){
    inspectorEl.setAttribute('data-comments-wide',String(commentsWide));
    commentWidthButton.setAttribute('aria-pressed',String(commentsWide));
    const label=commentsWide?'Restore Comments width':'Widen Comments';
    commentWidthButton.title=label;
    commentWidthButton.setAttribute('aria-label',label);
   }
   syncCommentWidth();
   function syncPanel(side){
    const p=panelState[side],shown=panelShown(side);
    p.element.hidden=!shown;
    p.element.setAttribute('data-dock-floating',String(!p.pinned));
    if(p.openButton){
     p.openButton.hidden=Boolean(p.unavailable);
     p.openButton.setAttribute('aria-expanded',String(shown));
     p.openButton.setAttribute('aria-pressed',String(shown));
     const showLabel=(shown?'Collapse ':'Show ')+p.label;
     p.openButton.title=showLabel;p.openButton.setAttribute('aria-label',showLabel);
    }
    p.syncTabs?.();
    syncPinButton(p);
   }
   function syncPinButton(p){
    const label=p.pinLabel||p.label;
    const pinLabel=p.pinned?'Unpin '+label+' for auto-hide':'Pin '+label+' open';
    p.pinButton.title=pinLabel;p.pinButton.setAttribute('aria-label',pinLabel);
    p.pinButton.setAttribute('aria-pressed',String(p.pinned));
   }
   function togglePin(side){
    const p=panelState[side];
    p.pinned=!p.pinned;
    savePanels();
    setPanelOpen(side,true);
   }
   function setPanelOpen(side,open,{returnFocus=false}={}){
    const rightWasHidden=inspectorEl.hidden;
    const p=panelState[side];
    p.cancelHide?.();
    p.open=open;
    if(open)preferredPanel=side;
    syncPanels();
    if(!panelShown('right')){activeController?.cancelTracePick?.();activeController?.deactivateComments?.();panelState.right.pauseFastPI?.();}
    else if(side==='left'&&rightWasHidden){panelState.right.resumeComments?.();panelState.right.resumeFastPI?.();}
    if(returnFocus)(panelState[side].openButton||panelState[side].activeButton?.())?.focus?.();
   }
   for(const [side,p] of Object.entries(panelState)){
    const controls=create('div','unified-panel-actions');
    if(side==='right'){
     p.caption=create('h2','','Properties');
     controls.append(p.caption);
    }else{
     p.openButton=panelAction('sheets',p.label,()=>setPanelOpen(side,!panelShown(side)));
     p.openButton.id='openSheetsPanel';
     p.openButton.setAttribute('aria-controls',p.element.id);
     leftRail.append(p.openButton);
    }
    p.pinButton=panelAction('pin','Pin '+p.label,()=>togglePin(side));
    p.pinButton.id='workspacePin-'+side;
    p.pinButton.setAttribute('aria-controls',p.element.id);
    p.collapseButton=panelAction(side==='left'?'back':'forward','Collapse '+p.label,
     ()=>setPanelOpen(side,false,{returnFocus:true}));
    if(side==='left'&&navigatorEl.querySelector('.panel-heading')){
     navigatorEl.querySelector('.panel-heading').append(controls);
    }else p.element.insertBefore(controls,p.element.firstChild);
    if(side==='right')controls.append(commentWidthButton);
    controls.append(p.pinButton,p.collapseButton);
    p.controls=controls;
    let hideTimer;
    const cancelHide=()=>{clearTimeout(hideTimer);hideTimer=undefined;};
    const hideOnLeave=event=>{
     if(p.pinned||event.pointerType&&event.pointerType!=='mouse')return;
     cancelHide();
     hideTimer=setTimeout(()=>{
      if(!p.pinned&&panelShown(side)&&!p.element.contains(doc.activeElement)&&!isCommentSurface(side,doc.activeElement)&&!keepsDrawingInteraction(side)){
       setPanelOpen(side,false);
      }
     },350);
    };
    p.cancelHide=cancelHide;
    p.element.addEventListener('pointerenter',cancelHide);
    p.element.addEventListener('pointerleave',hideOnLeave);
    p.disposeHide=()=>{
     cancelHide();
     p.element.removeEventListener('pointerenter',cancelHide);
     p.element.removeEventListener('pointerleave',hideOnLeave);
    };
   }
   function isCommentSurface(side,target){
    return side==='right'&&activeTab==='comments'&&Boolean(target?.closest?.('dialog.comment-post-review[open],#reviewTermsDialog[open],.chat-portal-menu:not([hidden])'));
   }
   function keepsDrawingInteraction(side){
    if(side!=='right')return false;
    const tracePane=doc.getElementById('traceImpedancePane');
    return activeController?.isFastPIPicking?.()||(tracePane&&!tracePane.hidden);
   }
   const dismissFloating=event=>{
    for(const [side,p] of Object.entries(panelState)){
     if(!panelShown(side)||p.pinned||p.element.contains(event.target)||(side==='left'?leftRail:rightRail).contains(event.target))continue;
     if(isCommentSurface(side,event.target)){p.cancelHide?.();continue;}
     if(drawingHost?.contains(event.target)&&keepsDrawingInteraction(side))continue;
     setPanelOpen(side,false);
    }
   };
   doc.addEventListener?.('pointerdown',dismissFloating,true);
   panelCleanup=()=>{
    doc.removeEventListener?.('pointerdown',dismissFloating,true);
    compactDock?.removeEventListener?.('change',onDockSizeChange);
    leftRail.remove();rightRail.remove();
    for(const p of Object.values(panelState)){p.disposeHide();p.controls.remove();p.element.removeAttribute('data-dock-floating');}
    inspectorEl.removeAttribute('data-comments-wide');
   };
   host.KiCadUIIcons?.decorate?.(leftRail);
   for(const p of Object.values(panelState))host.KiCadUIIcons?.decorate?.(p.controls);

   // 1. Left Side Panel: Sheet Hierarchy Tree on top + Block-Diagram Minimap Dock on bottom
   leftMinimapDock=create('section','left-minimap-dock');
   leftMinimapDock.id='leftMinimapDock';
   leftMinimapDock.setAttribute('aria-label','Block diagram minimap');
   navigatorEl.append(leftMinimapDock);

   const boardMode=()=>Boolean(activeController?.pcb)||doc.body.getAttribute('data-viewer')==='pcb'||Boolean(doc.getElementById('mode3d')&&!doc.getElementById('mode3d').hidden);
   const syncLeftSidebar=()=>{
    const pcbActive=boardMode();
    const hasSheets=Boolean(activeController?.hasSheets?.())||!pcbActive;
    panelState.left.unavailable=!hasSheets;
    syncPanels();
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

   // 2. Unified review dock
   syncPanels();
   const dockTabs=create('div','right-dock-tabs');
   dockTabs.id='rightDockTabs';
   dockTabs.setAttribute('role','tablist');
   dockTabs.setAttribute('aria-label','Workspace panels');
   dockTabs.setAttribute('aria-orientation','vertical');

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

   const fastPIContainer=create('section','right-dock-section');fastPIContainer.id='fastPIContainer';fastPIContainer.hidden=true;
   const fastPILayoutNotice=create('section','right-dock-section fast-pi-layout-notice');fastPILayoutNotice.id='fastPILayoutNotice';fastPILayoutNotice.hidden=true;
   const openFastPILayout=create('button','','Open Layout');openFastPILayout.type='button';
   openFastPILayout.setAttribute('data-icon','board');
   openFastPILayout.onclick=()=>doc.getElementById('viewOppositeDrawing')?.click();
   fastPILayoutNotice.append(create('p','hint','Fast DC drop uses saved PCB copper. Open the Layout to pick source and load contacts.'),openFastPILayout);
   const fastSIContainer=create('section','right-dock-section');fastSIContainer.id='fastSIContainer';fastSIContainer.hidden=true;
   const fastSILayoutNotice=create('section','right-dock-section fast-pi-layout-notice');fastSILayoutNotice.id='fastSILayoutNotice';fastSILayoutNotice.hidden=true;
   const openFastSILayout=create('button','','Open Layout');openFastSILayout.type='button';
   openFastSILayout.setAttribute('data-icon','board');
   openFastSILayout.onclick=()=>doc.getElementById('viewOppositeDrawing')?.click();
   fastSILayoutNotice.append(create('p','hint','Fast Interference Check uses saved PCB copper. Open the Layout or 3D view to inspect coupled traces and hotspots.'),openFastSILayout);
   // Move Explorer sub-panes into Right Side Panel
   const explorerDefs=[
    ['parts','Parts','parts','partsPane'],
    ['nets','Nets','net','netsPane'],
    ['bom','BOM','assembly','bomPane'],
    ['search','Search','search','searchPane'],
    ['rules','Checks','rules','rulesPane'],
    ['files','Files','folder','filesPane'],
    ['power','Power tree','power','powerPane']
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
    if(sub==='power')activeController?.renderPowerTree?.();
   };
   for(const [id,label,icon,paneId]of explorerDefs){
    const btn=create('button','right-dock-subtab',label);
    btn.type='button';btn.id='explorerSub-'+id;btn.setAttribute('role','tab');btn.setAttribute('data-icon',icon);
    btn.setAttribute('aria-selected',String(id==='parts'));
    btn.onclick=()=>activateSubtab(id);
    explorerButtons.set(id,btn);
    explorerSubtabs.append(btn);
    const pane=doc.getElementById(paneId);
    if(pane&&id!=='power')move(pane,explorerContainer);
   }

   // Move Layers & Object visibility into Layers tab
   const layersPane=doc.getElementById('layersPane');
   if(layersPane)move(layersPane,layersContainer);
   const objFilter=doc.getElementById('objectVisibilityFilter');
   if(objFilter){objFilter.open=false;move(objFilter,layersContainer);}

   // Move Ruler into Ruler Dock Slot (no floating ruler bar)
   const rulerControls=doc.getElementById('rulerControls');
   if(rulerControls)move(rulerControls,rulerDockSlot);

   // Move Comments sidebar inside Right Side Panel (docked inline, never floating)
   if(commentsSidebar){
    commentsSidebar.classList.remove('floating-comments');
    move(commentsSidebar,inspectorEl);
   }

   const propertiesPane=doc.getElementById('propertiesPane');

   const tabGroups=[
    [['inspect','Inspect','inspect'],['explorer','Explorer','explorer'],['layers','Layers','layers']],
    [['impedance','Trace impedance','calculator']],
    [['comments','Comments','comment']],
    [['power','Fast DC drop','power'],['si','Fast Interference Check','fast-si']]
   ];
   const tabButtons=new Map();
   let activeTab='inspect';
   const restrictedReviewTab=tab=>doc.body.getAttribute('data-review-panes-hidden')==='true'&&['comments','explorer'].includes(tab);
   panelState.right.resumeComments=()=>{
    if(activeTab!=='comments'||restrictedReviewTab(activeTab))return;
    if(activeController?.activateComments)activeController.activateComments();
    else activeController?.renderComments?.();
   };
   const activate=(tab,sub,{reveal=true}={})=>{
    if(restrictedReviewTab(tab))return;
    if(tab==='layers'&&!boardMode())tab='inspect';
    const showFastPI=tab==='power'&&boardMode();
    const showFastSI=tab==='si'&&boardMode();
    if(!tabButtons.has(tab))tab='inspect';
    activeTab=tab;
    panelState.right.pinLabel=tab==='comments'?'Comments':null;
    if(reveal)setPanelOpen('right',true);
    else syncPinButton(panelState.right);
    panelState.right.caption.textContent=tab==='inspect'?'Properties':tabButtons.get(tab).title;
    for(const control of panelState.right.commentHeaderControls||[])control.hidden=tab!=='comments';
    commentWidthButton.hidden=tab!=='comments';
    panelState.right.syncTabs();
    if(propertiesPane)propertiesPane.hidden=tab!=='inspect';
    const impedancePane=doc.getElementById('traceImpedancePane');
    if(impedancePane)impedancePane.hidden=tab!=='impedance';
    if(tab!=='impedance')activeController?.cancelTracePick?.();
    explorerContainer.hidden=tab!=='explorer';
    layersContainer.hidden=tab!=='layers';
    if(layersPane)layersPane.hidden=tab!=='layers';
    const layerPanel=doc.getElementById('layerPanel');
    if(layerPanel&&boardMode())layerPanel.hidden=false;
    const powerTree=doc.getElementById('powerPane');
    if(powerTree)powerTree.hidden=tab!=='explorer'||(sub||currentSubtab)!=='power';
    if(commentsSidebar){
     commentsSidebar.classList.remove('floating-comments');
     commentsSidebar.hidden=tab!=='comments';
     const commentsPane=doc.getElementById('commentsPane');
     if(commentsPane)commentsPane.hidden=tab!=='comments';
    }
    if(tab==='explorer')activateSubtab(sub||currentSubtab);
    fastPIContainer.hidden=!showFastPI;
    fastPILayoutNotice.hidden=tab!=='power'||showFastPI;
    openFastPILayout.hidden=!doc.getElementById('viewOppositeDrawing');
    if(showFastPI&&panelShown('right'))activeController?.openFastPI?.(fastPIContainer);
    else activeController?.closeFastPI?.();
    fastSIContainer.hidden=!showFastSI;
    fastSILayoutNotice.hidden=tab!=='si'||showFastSI;
    openFastSILayout.hidden=!doc.getElementById('viewOppositeDrawing');
    if(showFastSI&&panelShown('right'))activeController?.openFastSI?.(fastSIContainer);
    else activeController?.closeFastSI?.();
    if(tab==='comments'&&panelShown('right'))panelState.right.resumeComments();
    else activeController?.deactivateComments?.();
   };

   for(const definitions of tabGroups){
    const group=create('div','right-dock-tab-group');
    group.setAttribute('role','presentation');
    for(const [id,label,icon] of definitions){
     const btn=create('button','right-dock-tab icon-only',label);
     btn.type='button';btn.id='rightTab-'+id;btn.setAttribute('role','tab');btn.setAttribute('data-icon',icon);
     btn.setAttribute('aria-controls',inspectorEl.id);
     btn.setAttribute('aria-label',id==='inspect'?'Properties':label);
     btn.title=id==='inspect'?'Properties':label;
     btn.onclick=()=>{
      if(panelShown('right')&&id===activeTab)setPanelOpen('right',false);
      else if(id==='impedance')doc.getElementById('openTraceImpedance')?.click();
      else activate(id);
     };
     btn.onkeydown=event=>{
      const visible=[...tabButtons.values()].filter(item=>!item.hidden);
      const index=visible.indexOf(btn);
      const next={ArrowUp:(index+visible.length-1)%visible.length,ArrowDown:(index+1)%visible.length,Home:0,End:visible.length-1}[event.key];
      if(next===undefined)return;
      event.preventDefault();
      const target=visible[next];
      if(target){btn.tabIndex=-1;target.tabIndex=0;target.focus();}
     };
     tabButtons.set(id,btn);
     group.append(btn);
    }
    dockTabs.append(group);
   }

   panelState.right.pauseFastPI=()=>{activeController?.closeFastPI?.();activeController?.closeFastSI?.();};
   panelState.right.resumeFastPI=()=>{if(activeTab==='power'&&boardMode())activeController?.openFastPI?.(fastPIContainer);if(activeTab==='si'&&boardMode())activeController?.openFastSI?.(fastSIContainer);};
   panelState.right.activeButton=()=>tabButtons.get(activeTab);
   panelState.right.syncTabs=()=>{
    for(const [id,btn]of tabButtons){
     const active=id===activeTab;
     btn.setAttribute('aria-selected',String(active&&panelShown('right')));
     btn.tabIndex=active?0:-1;
     if(id==='comments'||id==='explorer')btn.hidden=restrictedReviewTab(id);
     if(id==='layers')btn.hidden=!boardMode();
     if(id==='impedance')btn.hidden=!boardMode()||!doc.getElementById('openTraceImpedance');
    }
   };
   const firstInspectorChild=panelState.right.controls.nextSibling;
   const railActions=create('div','workspace-panel-rail-actions');
   rightRail.append(dockTabs,railActions);
   const existingErrorBadge=doc.getElementById?.('viewerErrorBadge');
   if(existingErrorBadge){
    railActions.append(existingErrorBadge);
    Object.assign(existingErrorBadge.style,{position:'static',right:'',bottom:'',zIndex:'',marginTop:'2px'});
    const existingErrorPanel=doc.getElementById?.('viewerStartupError');
    if(existingErrorPanel)existingErrorPanel.style.right='52px';
   }
   highlightPlacementCleanup=mountHighlightSlot(doc,host);
   inspectorEl.insertBefore(rulerDockSlot,firstInspectorChild);
   inspectorEl.append(explorerContainer,layersContainer,fastPIContainer,fastPILayoutNotice,fastSIContainer,fastSILayoutNotice);
   host.KiCadUIIcons?.decorate?.(fastPILayoutNotice);
   host.KiCadUIIcons?.decorate?.(fastSILayoutNotice);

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
   commentGroup=create('div','tool-group workspace-comment-group');
   commentGroup.setAttribute('role','group');
   commentGroup.setAttribute('aria-label','Drawing comments');
   contextGroup=create('div','tool-group workspace-context-group');
   const frameActions=toolbar.querySelector('.frame-actions')||toolbar;
   frameActions.append(inspectGroup,commentGroup,contextGroup);

   rightDock={
    activate,
    isOpen:()=>panelShown('right'),
    isPinned:side=>panelState[side].pinned,
    togglePin,
    allowsAutomaticInspection:()=>panelShown('right')&&(!panelState.right.pinned||activeTab==='inspect'),
    hide(tab){if(!tab||tab===activeTab)setPanelOpen('right',false);},
    syncNavigator(open){setPanelOpen('left',open);},
    syncLeftSidebar,
    leftMinimapDock,
    railActions,
    setCommentHeaderControls(...controls){
     const panel=panelState.right;
     panel.commentHeaderControls=controls;
     for(const control of controls){
      control.hidden=activeTab!=='comments';
      panel.controls.insertBefore(control,commentWidthButton);
     }
    },
    setCommentCount(count){
     const btn=tabButtons.get('comments');
     if(!btn)return;
     const n=Number.isFinite(count)&&count>0?Math.min(99,Math.floor(count)):0;
     if(n>0)btn.setAttribute('data-count',n>=99?'99+':String(n));
     else btn.removeAttribute('data-count');
    },
    syncReviewPanes(){
     commentGroup.hidden=restrictedReviewTab('comments');
     if(restrictedReviewTab(activeTab)){
      setPanelOpen('right',false);
      activate('inspect',undefined,{reveal:false});
     }else panelState.right.syncTabs();
    },
    syncVisibility(){
     this.syncReviewPanes();
     syncLeftSidebar();
     syncStandaloneIdentity();
     const pcbNow=boardMode();
     const in3d=doc.getElementById('mode3d')?.getAttribute('aria-pressed')==='true';
     const layersBtn=tabButtons.get('layers');
     if(layersBtn)layersBtn.hidden=!pcbNow;
     if(!pcbNow&&activeTab==='layers')activate('inspect',undefined,{reveal:false});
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
     const powerTree=doc.getElementById('powerPane');
     const powerTab=explorerButtons.get('power');
     powerTab.hidden=!pcbNow||!powerTree;
     if(powerTree){
      const parent=pcbNow?explorerContainer:inspectorEl;
      if(powerTree.parentNode!==parent)move(powerTree,parent);
     }
     if(activeTab==='power'&&fastPIContainer.hidden===pcbNow)activate('power',undefined,{reveal:false});
     if(activeTab==='si'&&fastSIContainer.hidden===pcbNow)activate('si',undefined,{reveal:false});
     if(!pcbNow&&currentSubtab==='power')activateSubtab('parts');
     panelState.right.syncTabs();
    }
   };
   activeController?.setRightDock?.(rightDock);
   syncLeftSidebar();
   activate('inspect',undefined,{reveal:false});
   rightDock.syncReviewPanes();
   host.KiCadUIIcons?.decorate?.(dockTabs);
   host.KiCadUIIcons?.decorate?.(explorerSubtabs);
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
      const projectSearch=toolbar.querySelector('.workspace-search-holder')||standaloneSearchSlot.querySelector('.workspace-search-holder');
      const drawingSearch=toolbar.querySelector('.universal-search');
      const search=projectSearch||drawingSearch;
      if(search&&search.parentNode!==standaloneSearchSlot)move(search,standaloneSearchSlot);
      const dashBtn=doc.getElementById('openProjectDashboard');
      if(dashBtn&&standaloneNavCluster&&dashBtn.parentNode!==standaloneNavCluster)move(dashBtn,standaloneNavCluster,viewNavigation);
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

     if(inspectGroup){
      const frameActions=inspectGroup.parentNode;
      const variants=toolbar.querySelector('.variant-ribbon');
      const sheetNavigation=doc.getElementById('topSheetNavigation');
      const sheetInstance=toolbar.querySelector('.sheet-instance-select');
      move(variants,frameActions,inspectGroup);
      move(sheetInstance,frameActions,variants||inspectGroup);
      move(sheetNavigation,frameActions,sheetInstance||variants||inspectGroup);

      // Smart selection and inspection tools follow sheet and assembly navigation.
      for(const id of ['selectionMode','measureButton','gridButton','populationHighlight','netQuickViews']){
       const ctrl=doc.getElementById(id);
       if(!ctrl)continue;
       if(id==='populationHighlight'||id==='netQuickViews')ctrl.classList?.add?.('icon-only');
       move(ctrl,inspectGroup);
      }
      move(topNetNamesBtn,inspectGroup);
      move(doc.getElementById('terminalNumbersButton'),inspectGroup);
      move(quickCommentBtn,commentGroup);
      const markerToggle=doc.getElementById('toggleCommentMarkers');
      markerToggle?.classList.add('icon-only');
      move(markerToggle,commentGroup);
      const annotateBtn=doc.getElementById('annotateButton');
      if(annotateBtn){
       if(!annotateBtn.getAttribute('data-icon'))annotateBtn.setAttribute('data-icon','annotate');
       annotateBtn.classList?.add?.('icon-only');
       if(!annotateBtn.title)annotateBtn.title='Annotate drawing';
       annotateBtn.setAttribute('aria-label',annotateBtn.title);
       root.KiCadUIIcons?.decorate?.(annotateBtn);
       move(annotateBtn,commentGroup);
      }
     }

     // The viewport bar presents the differential-pair and protocol actions in the unified workspace.
     const dpBtn=doc.getElementById('highlightDifferentialPair');
     if(dpBtn&&dpBtn.parentNode!==rail)move(dpBtn,rail);
     const protoBtn=doc.getElementById('highlightProtocolGroup');
     if(protoBtn&&protoBtn.parentNode!==rail)move(protoBtn,rail);

     // Keep top ribbon compact: all context controls rendered as crisp icons in contextGroup.
     const compactTopIcons=[
      ['allSheetPagesButton','all-sheets','All sheets'],
      ['schematicVariablesButton','variables','Schematic variables'],
      ['selectAreaButton','select-area','Area select'],
      ['copySchematicButton','copy-schematic','Copy schematic region'],
      ['ratsnestToggle','ratsnest','Toggle ratsnest']
     ];
     if(contextGroup){
      const boardSide=doc.getElementById('boardSideToggle');
      if(boardSide)move(boardSide,contextGroup);
      for(const [id,iconName,fallbackLabel] of compactTopIcons){
       const ctrl=doc.getElementById(id);
       if(!ctrl)continue;
       if(!ctrl.getAttribute('data-icon'))ctrl.setAttribute('data-icon',iconName);
       ctrl.classList?.add?.('icon-only');
       if(!ctrl.title)ctrl.title=ctrl.textContent?.trim()||fallbackLabel;
       ctrl.setAttribute('aria-label',ctrl.getAttribute('aria-label')||ctrl.title);
       root.KiCadUIIcons?.decorate?.(ctrl);
       move(ctrl,contextGroup);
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
     const download=doc.getElementById('downloadDrawing');
     if(download&&rightDock)move(download,rightDock.railActions);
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
   selection.setAttribute('aria-label','Selection mode');
   selection.options[0].textContent='Smart select';
   if(selection.options[1].textContent==='Part')selection.options[1].textContent='Parts';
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
   syncReviewPanes(){rightDock?.syncReviewPanes();},
   close(){},
   dispose(){
    observer?.disconnect();modeObserver?.disconnect();detachUI?.dispose();
    viewNavigation.remove();host.removeEventListener('kicad-review:simulation-view',openSimulation);
    panelCleanup?.();highlightPlacementCleanup?.();topNetNamesBtn?.remove();quickCommentBtn?.remove();inspectGroup?.remove();commentGroup?.remove();contextGroup?.remove();
    leftMinimapDock?.remove();standaloneTopBar?.remove();
    doc.getElementById('rightDockTabs')?.remove();
    const highlightHolder=doc.getElementById('reviewWorkspace');
    const highlightView=highlightHolder&&highlightBars.get(highlightHolder);
    if(highlightView){highlightView.dispose();highlightView.bar.remove();highlightBars.delete(highlightHolder);}
    doc.getElementById('rulerDockSlot')?.remove();
    for(const item of moved.reverse())if(item.parent)item.parent.insertBefore(item.node,item.next?.parentNode===item.parent?item.next:null);
    doc.getElementById('explorerContainer')?.remove();
    doc.getElementById('layersContainer')?.remove();
    doc.getElementById('fastPIContainer')?.remove();
    doc.getElementById('fastPILayoutNotice')?.remove();
    installations.delete(toolbar);
   }
  };
  installations.set(toolbar,instance);
  return instance;
 }
 if(typeof module==='object'&&module.exports){module.exports={install,controlContext,syncContextControls,secondary,installDetach,outsideWindow,detachableModes,updateHighlights,setFitAvailability,positionHighlightSlot};return;}
 root.KiCadWorkspaceChrome={install,updateHighlights,setFitAvailability};
 if(root.document){const start=()=>install(root.document,root);if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start,{once:true});else start();}
})(globalThis);
