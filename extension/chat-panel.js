/* Provider chat UI. Host callbacks own authorization, confirmation and source access. */
((root)=>{'use strict';
 const contentApi=typeof module==='object'&&module.exports?require('./chat-content.js'):root.KiCadChatContent;
 const composeApi=typeof module==='object'&&module.exports?require('./comment-compose.js'):root.KiCadCommentCompose;
 // The website transport appends this receipt marker. Hide only its canonical
 // trailing UUID form, never a literal code example or the stored provider body.
 function displayBody(body){
  const text=String(body||''),marker=/(?:^|\r?\n\r?\n)<!-- pocket-kiview-session:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12} -->\s*$/.exec(text);
  if(!marker)return text;let fence=null;
  for(const line of text.slice(0,marker.index).split(/\r?\n/)){const found=/^ {0,3}(`{3,}|~{3,})([^`~]*)$/.exec(line);if(!found)continue;if(!fence)fence={mark:found[1][0],length:found[1].length};else if(found[1][0]===fence.mark&&found[1].length>=fence.length&&!found[2].trim())fence=null;}
  return fence?text:text.slice(0,marker.index);
 }
 function mount(options){
  const d=options.document||root.document,h=options.host||root,container=options.container,comments=options.comments||root.KiCadReviewComments;
  if(!d||!container||typeof options.request!=='function')throw Error('Chat host is unavailable.');
  const make=(tag,className,text)=>{const n=d.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;};
  const button=(label,action,className)=>{const n=make('button',className,label);n.type='button';n.onclick=action;return n;};
  const append=(parent,...children)=>{parent.append(...children);return parent;};
  const shell=make('section','chat-panel'),header=make('header','chat-header'),heading=make('div','chat-heading'),title=make('h2','','Conversation'),meta=make('p','chat-thread-meta');
  const back=button('‹',()=>options.onBack?.(),'chat-back'),refresh=button('Refresh',()=>readCurrent(),'chat-refresh'),account=button('Account',()=>{closeOptions();options.onAccount?.();},'chat-account');back.hidden=!options.onBack;
  const searchToggle=button('⌕',()=>toggleSearch(),'chat-search-toggle'),optionsToggle=button('⋯',()=>setOptions(optionsMenu.hidden),'chat-options-toggle'),close=button('×',()=>options.onClose?.(),'chat-close');close.hidden=!options.onClose;
  for(const [node,label]of [[back,'Conversations'],[searchToggle,'Search messages'],[optionsToggle,'Conversation options'],[close,'Close conversation pane']]){node.title=label;node.setAttribute('aria-label',label);}
  const optionsMenu=make('section','chat-options-menu');optionsMenu.id='chatConversationOptions';optionsMenu.hidden=true;optionsMenu.setAttribute('role','region');optionsMenu.setAttribute('aria-label','Conversation options');optionsToggle.setAttribute('aria-controls',optionsMenu.id);optionsToggle.setAttribute('aria-expanded','false');
  const threadBadge=make('span','review-state-badge chat-thread-badge');
  const threadState=button('Close issue',()=>changeThreadState(),'chat-thread-state');threadState.hidden=true;
  const settings=button('Filters & dates',()=>{closeOptions();options.onSettings?.();},'chat-settings');settings.hidden=!options.onSettings;
  const browseIssues=button('Browse issues',()=>{closeOptions();return options.onBrowseIssues?.();},'chat-browse-issues');
  const useReviewIssue=button('Use as review issue',()=>{closeOptions();return options.onUseReviewIssue?.(thread);},'chat-use-review-issue');
  browseIssues.hidden=useReviewIssue.hidden=true;
  const pin=button('Pin pane',()=>{if(pin.hidden)return;options.onPin();syncPin();closeOptions();},'chat-pin');pin.hidden=typeof options.onPin!=='function'||typeof options.isPinned!=='function';
  function setActionLabel(control,label){
   const copy=control.querySelector?.('.button-label');
   if(copy)copy.textContent=label;else control.textContent=label;
   control.setAttribute('aria-label',label);
  }
  function syncPin(){if(!pin.hidden){const pinned=!!options.isPinned();setActionLabel(pin,pinned?'Unpin pane':'Pin pane');pin.setAttribute('aria-pressed',String(pinned));}}
  append(heading,title);append(header,back,heading,threadBadge,optionsToggle,close);
  const find=make('input','chat-search');find.id='chatMessageSearch';find.type='search';find.placeholder='Search messages';find.hidden=true;find.setAttribute('aria-label','Search conversation messages');searchToggle.setAttribute('aria-controls',find.id);searchToggle.setAttribute('aria-expanded','false');
  const messageFilter=make('select','chat-message-filter');messageFilter.value='all';
  messageFilter.setAttribute('aria-label','Filter message review state');
  for(const [value,label] of [['all','All states'],['open','Open'],['closed','Closed'],['skipped','Skipped']]){
   const option=make('option','',label);option.value=value;messageFilter.append(option);
  }
  for(const [value,label] of [['resolved','Resolved'],['wont-fix','Won’t fix']]){
   const option=make('option','',label);option.value=value;option.hidden=true;messageFilter.append(option);
  }
  const messageToolsBar=append(make('div','chat-message-tools-bar'),messageFilter,find);
  const autoLabel=make('label','chat-auto-refresh'),autoRefresh=make('input');autoRefresh.id='chatAutoRefresh';autoRefresh.type='checkbox';autoRefresh.checked=options.autoRefresh!==false;append(autoLabel,make('span','','Auto-sync'),autoRefresh);
  const autoIntervalMs=Number.isFinite(options.autoRefreshMs)&&options.autoRefreshMs>=1000?Math.round(options.autoRefreshMs):3000,autoSecLabel=Math.round(autoIntervalMs/1000)+' s';
  const participants=make('div','chat-participants'),syncStatus=make('small','chat-sync-status','Auto sync · '+autoSecLabel),providerLink=make('a','chat-provider-link',options.provider==='gitlab'?'Open in GitLab':'Open in GitHub');providerLink.target='_blank';providerLink.rel='noopener noreferrer';providerLink.hidden=true;participants.setAttribute('aria-label','Conversation participants, not online presence');
  function syncFeedback(detail){syncStatus.textContent=autoRefresh.checked?'Auto sync · '+autoSecLabel:'Sync paused';syncStatus.title=detail;syncStatus.setAttribute('aria-label',detail);}
  syncFeedback('Auto refresh · every '+Math.round(autoIntervalMs/1000)+' seconds while visible');
  account.textContent='Account settings';account.title='Account and connection settings';
  const scopeHint=make('p','chat-marker-scope','Comments at this marker');scopeHint.hidden=true;
  const showAll=button('See all comments',()=>{
   messageFilter.value='all';
   find.value='';
   options.onShowAll?.();
   list.focus?.({preventScroll:true});
  },'chat-show-all');
  showAll.hidden=true;
  const markerScope=append(make('div','chat-marker-scope-bar'),scopeHint,showAll);
  markerScope.hidden=true;
  const list=make('div','chat-messages');list.tabIndex=0;list.setAttribute('role','log');list.setAttribute('aria-label','Conversation messages');list.setAttribute('aria-live','polite');
  const jump=button('Jump to latest',()=>{list.scrollTop=list.scrollHeight;newCount=0;updateJump();},'chat-jump-latest');jump.hidden=true;
  const composer=make('section','chat-composer'),target=make('div','chat-compose-target'),targetCopy=make('span'),cancelTarget=button('Cancel',()=>resetTarget(),'chat-cancel-target');target.hidden=true;append(target,targetCopy,cancelTarget);
  const input=make('textarea');input.id='chatMessageText';input.rows=2;input.maxLength=60000;input.placeholder='Write a reply…';input.setAttribute('aria-label','Message');
  const mentionList=make('div','chat-mention-suggestions');mentionList.id='chatMentionSuggestions';mentionList.hidden=true;mentionList.setAttribute('role','listbox');input.setAttribute('aria-controls',mentionList.id);input.setAttribute('aria-expanded','false');
  const mentionSource=make('select','chat-mention-source');mentionSource.setAttribute('aria-label','Mention suggestions from');
  const mentionOptions=make('details','chat-mention-options'),mentionToggle=make('summary','','@');
  mentionToggle.title='Mention settings';mentionToggle.setAttribute('aria-label','Mention settings');
  append(mentionOptions,mentionToggle,mentionSource);
  let browserSessionMode=options.browserSession===true,threadStateHandler=options.onThreadState;
  function rebuildMentionSources(){
   const prev=mentionSource.value||'repository';mentionSource.replaceChildren();
   const choices=options.provider==='gitlab'?[['repository','Project members'],['users','All users']]:browserSessionMode?[['repository','Repository people'],['organization','Organization members']]:[['repository','Project contributors'],['organization','Organization members'],['users','All users']];
   for(const [value,label]of choices){const n=make('option','',label);n.value=value;mentionSource.append(n);}
   mentionSource.value=choices.some(([v])=>v===prev)?prev:'repository';
   mentionSource.hidden=false;
  }
  rebuildMentionSources();
  const contextRow=make('div','chat-context-tools'),attach=button('Attach drawing context',()=>attachContext(),'chat-attach-context'),remove=button('Remove context',()=>{const state=currentDraft();state.annotation=null;state.includeSelection=false;releaseCapturePreview(state);state.capture=null;state.capturePending=false;state.captureTicket=(state.captureTicket||0)+1;changed();syncComposer();},'chat-remove-context');
  const severity=make('select','chat-severity'),stateSelect=make('select','chat-annotation-state');severity.id='chatSeverity';severity.title='Comment severity';severity.setAttribute('aria-label',severity.title);stateSelect.setAttribute('aria-label','Annotation state');
  for(const level of comments.severityOptions.filter(item=>item.value!=='level-1')){const n=make('option','',level.label);n.value=level.value;severity.append(n);}for(const item of comments.stateOptions){const n=make('option','',item.label);n.value=item.value;stateSelect.append(n);}
  severity.value='info';stateSelect.value='open';
  const contextHint=make('p','chat-context-summary'),captureHint=make('p','chat-capture-summary');
  const metadata=make('details','comment-metadata-preview'),metadataCode=make('code');
  metadata.hidden=true;append(metadata,make('summary','','Drawing metadata'),metadataCode);
  function refreshMetadata(){
   const state=currentDraft(),anchor=state&&messageAnchor(state);
   metadata.hidden=!anchor;
   if(!metadata.open||!anchor){metadataCode.textContent='';return;}
   try{metadataCode.textContent=comments.metadataFooter(messageAnnotation(state,anchor,input.value.trim()||'Drawing context',thread.kind,state.mutation||state.previewId||(state.previewId=mutationId())));}
   catch(error){metadataCode.textContent=error.message;}
  }
  metadata.ontoggle=refreshMetadata;
  const capturePreview=make('img','chat-capture-preview');capturePreview.id='chatCapturePreview';capturePreview.alt='Attached screenshot preview';capturePreview.hidden=true;
  composeApi.bindImageViewer(d,capturePreview);
  const removeCapture=button('×',()=>{const state=currentDraft();releaseCapturePreview(state);state.capture=null;state.capturePending=false;state.captureTicket=(state.captureTicket||0)+1;changed();syncComposer();input.focus();},'chat-remove-capture comment-attachment-remove');removeCapture.hidden=true;
  removeCapture.title='Remove attached image';removeCapture.setAttribute('aria-label',removeCapture.title);
  append(contextRow,attach,remove);const annotationLevels=make('div','chat-annotation-level');append(annotationLevels,stateSelect,severity);
  const actions=make('div','chat-compose-actions'),sendControl=make('div','comment-send-control'),sendOptions=make('details','comment-send-options'),sendSummary=make('summary'),sendMenu=make('div','comment-send-menu');
  const save=button('Save local draft',()=>{sendOptions.open=false;return saveDraft();},'chat-save-draft');
  const webOpen=button('Open web composer',()=>{sendOptions.open=false;return openOnWeb();},'chat-web-open');
  const send=button('Send',()=>{sendOptions.open=false;return sendMessage();},'chat-send'),status=make('p','chat-status');status.setAttribute('role','status');
  webOpen.hidden=typeof options.onOpenWebComposer!=='function';webOpen.title='Copy Markdown and open the conversation in your browser';
  sendSummary.title='Send options';sendSummary.setAttribute('aria-label','Send options');sendSummary.setAttribute('data-icon','chevron-down');
  for(const [node,icon]of [[send,'send'],[save,'save'],[webOpen,'detach']]){node.setAttribute('data-icon',icon);node.setAttribute('aria-label',node.textContent);}
  send.className+=' icon-only';
  append(sendMenu,save,webOpen);append(sendOptions,sendSummary,sendMenu);append(sendControl,send,sendOptions);append(actions,sendControl);
  h.KiCadUIIcons?.decorate?.(sendControl);
  send.oncontextmenu=event=>{event.preventDefault();sendOptions.open=!sendOptions.open;if(sendOptions.open)save.focus?.();};
  const formatToggle=button('Aa',()=>{formatTools.hidden=!formatTools.hidden;formatToggle.setAttribute('aria-expanded',String(!formatTools.hidden));closeMenus();input.focus();},'chat-format-toggle');formatToggle.title='Formatting';formatToggle.setAttribute('aria-label','Formatting');formatToggle.setAttribute('aria-expanded','false');formatToggle.setAttribute('aria-controls','chatFormatting');
  const formatTools=make('div','chat-format-tools');formatTools.id='chatFormatting';formatTools.hidden=true;formatTools.setAttribute('role','toolbar');formatTools.setAttribute('aria-label','Message formatting');
  composeApi.addMarkdownActions(formatTools,input,(label,action)=>button(label,action,'chat-format-tool'),changed);
  const markdownEditor=composeApi.addWritePreview(d,input,button,text=>contentApi.render(d,text,{
   provider:options.provider,host:options.getScope().host,repository:options.repository,comments,onOpenIssue:options.onOpenIssue
  }));
  for(const [index,control] of [...markdownEditor.tabs.children].entries()){
   control.title=control.textContent;
   control.setAttribute('data-icon',index?'eye':'text');
   h.KiCadUIIcons?.decorate?.(control);
  }
  const imageInput=make('input','chat-image-input');imageInput.id='chatImageInput';imageInput.type='file';imageInput.accept='image/png,image/jpeg,image/webp';imageInput.hidden=true;imageInput.setAttribute('aria-label','Choose image to attach');
  let imagePickerTarget=null;
  const attachImageButton=button('Attach image',()=>{const state=currentDraft();if(disposed||attachImageButton.disabled||!state)return;imageInput.value='';imagePickerTarget={key,state,scope:JSON.stringify(options.getScope())};imageInput.click();},'chat-attach-image');
  const composeTools=make('div','chat-compose-tools');composeTools.setAttribute('role','toolbar');composeTools.setAttribute('aria-label','Message tools');const formatAnchor=make('div','comment-format-anchor');formatAnchor.append(formatToggle,formatTools);
  append(composeTools,markdownEditor.tabs,formatAnchor,attachImageButton,contextRow,mentionOptions,annotationLevels,imageInput);
  for(const [control,icon]of [[attachImageButton,'camera'],[attach,'pin'],[remove,'close']]){
   control.className+=' composer-tool icon-only';control.setAttribute('data-icon',icon);control.title=control.textContent;control.setAttribute('aria-label',control.textContent);h.KiCadUIIcons?.decorate?.(control);
  }
  const captureThumb=make('div','comment-attachment-thumbnail');append(captureThumb,capturePreview,removeCapture);
  const captureStrip=make('div','chat-capture-strip');append(captureStrip,captureThumb,captureHint);captureStrip.hidden=true;
  const addToProjectButton=button('Add to project',()=>{closeOptions();options.onAddToProject?.(thread);},'chat-add-project');addToProjectButton.hidden=true;addToProjectButton.title='Add this issue to a GitHub Project board';
  const peopleBar=make('div','chat-people-bar');peopleBar.hidden=true;peopleBar.setAttribute('aria-label','Quick participant filter');
  const messageTools=append(make('div','chat-options-group'),searchToggle,refresh,autoLabel);
  const conversationTools=append(make('div','chat-options-group'),threadState,addToProjectButton,pin);
  const preferences=append(make('div','chat-options-group'),settings,browseIssues,useReviewIssue,account);
  searchToggle.textContent='Search messages';
  for(const [control,icon] of [[searchToggle,'search'],[refresh,'refresh'],[threadState,'revision-review'],[addToProjectButton,'dashboard'],[pin,'pin'],[settings,'settings'],[browseIssues,'comment'],[useReviewIssue,'pin'],[account,'gear'],[providerLink,'detach']]){
   control.setAttribute('data-icon',icon);
  }
  const outboxView=make('details','chat-outbox'),outboxStatus=make('span'),outboxRows=make('ul');
  outboxView.hidden=true;outboxStatus.setAttribute('role','status');
  const outboxSummary=make('summary');outboxSummary.append(outboxStatus);outboxView.append(outboxSummary,outboxRows);
  append(optionsMenu,meta,messageTools,conversationTools,preferences);const composerBody=make('div','chat-composer-body');append(composerBody,target,contextHint,composeTools,input,markdownEditor.preview,mentionList,metadata,captureStrip);append(composer,composerBody,actions,status);append(shell,header,peopleBar,messageToolsBar,optionsMenu,markerScope,list,jump,outboxView,composer);container.replaceChildren(shell);
  const participantSummary=make('small','chat-participant-summary'),threadIdentifier=make('span','chat-thread-identifier'),headerDetail=make('div','chat-header-detail');participantSummary.onclick=()=>{if(peopleBar.children.length)peopleBar.hidden=!peopleBar.hidden;};append(headerDetail,threadIdentifier,participantSummary,syncStatus);heading.append(headerDetail);
  optionsMenu.append(append(make('div','chat-options-group chat-options-footer'),participants,providerLink));
  h.KiCadUIIcons?.decorate?.(optionsMenu);
  const keyboardHint=make('small','chat-keyboard-hint',options.enterToSend===true?'Enter to send · Shift+Enter for a new line':'Ctrl+Enter to send · Enter for a new line');keyboardHint.id='chatKeyboardHint';input.setAttribute('aria-describedby',keyboardHint.id);input.setAttribute('aria-autocomplete','list');composer.append(keyboardHint);
  const drafts=new Map(),seen=new Map(),acceptedRows=new Map(),messageMenus=new Set(),outbox=new Map();
  const outboxLimit=12;
  let outboxStorageKey=null,outboxRestored=false,draining=false,refreshingPosts=false,refreshTarget=null;
  let thread=null,key=null,filters={},disposed=false,sending=false,saving=false,stateChanging=false,readTicket=0,readPromise=null,readScopeKey=null,autoTimer=null,autoFailures=0,autoEpoch=0,mentionTicket=0,mentionTimer=null,mentionRows=[],mentionActive=-1,newCount=0,highlightAuthors=new Set();
  const timer=(fn,ms)=>(h.setTimeout||setTimeout)(fn,ms),cancelTimer=id=>(h.clearTimeout||clearTimeout)(id);
  function scopeIdentity(value=options.getScope()){
   // A verified VS Code workspace keeps local anchors free of provider metadata.
   if(options.workspaceProvider&&value.repository==='local/workspace'&&value.provider===undefined&&value.host===undefined)value={...value,...options.workspaceProvider};
   const scope=comments.normalizeScope(value);return JSON.stringify([scope.provider||'github',scope.host||value.host||'https://github.com',scope.repository,scope.ref,scope.file]);
  }
  function conversationIdentity(value=thread,scope=options.getScope()){return scopeIdentity(scope)+':'+value.kind+':'+value.number;}
  function mergeAccepted(value){const identity=conversationIdentity(value),rows=[...(value.comments||[])],time=Date.now();for(const [id,record]of acceptedRows){if(time-record.at>300000){acceptedRows.delete(id);continue;}if(record.identity!==identity)continue;const at=rows.findIndex(row=>row.id===record.row.id);if(at>=0&&!rows[at].awaitingReadback&&Date.parse(rows[at].updatedAt)>=Date.parse(record.row.updatedAt)){acceptedRows.delete(id);continue;}if(at>=0)rows[at]=record.row;else rows.push(record.row);}return {...value,comments:rows};}
  function acceptMessage(receipt,payload){
   if(!receipt||typeof receipt.messageId!=='string'||!/^\d{1,20}$/.test(receipt.messageId)||typeof receipt.updatedAt!=='string'||receipt.updatedAt.length>40||!Number.isFinite(Date.parse(receipt.updatedAt)))return;
   const identity=conversationIdentity(payload.thread,payload),old=conversationIdentity()===identity?thread.comments?.find(row=>row.id===receipt.messageId):null,body=payload.annotation?comments.toMarkdown(payload.annotation):payload.body;
   const row={...old,id:receipt.messageId,author:typeof receipt.author==='string'?receipt.author.slice(0,255):old?.author||null,body,url:receipt.url,createdAt:old?.createdAt||receipt.createdAt||receipt.updatedAt,updatedAt:receipt.updatedAt,replyTo:receipt.replyTo||null,canReply:false,canEdit:false,awaitingReadback:true};
   acceptedRows.set(identity+':'+row.id,{identity,row,at:Date.now()});if(acceptedRows.size>50)acceptedRows.delete(acceptedRows.keys().next().value);
   if(conversationIdentity()===identity){thread=mergeAccepted(thread);drawMessages();}
  }
  function currentDraft(){return drafts.get(key);}
  function blank(scope=options.getScope(),target=thread){return{text:'',action:'create',reply:null,severity:'info',reviewState:'open',includeSelection:true,previewId:null,markerCreatedAt:null,editHasAnnotation:false,annotation:null,capture:null,mutation:null,fingerprint:null,scopeSnapshot:{...scope},threadSnapshot:target?{kind:target.kind,number:target.number}:null};}
  const dirty=state=>!!state&&(!!state.text.trim()||!!state.capture||!!state.capturePending||!!state.annotation);
  function releaseCapturePreview(state){if(state?.capturePreviewUrl){try{(h.URL||root.URL)?.revokeObjectURL?.(state.capturePreviewUrl);}catch{}delete state.capturePreviewUrl;}}
  function startCapturePreview(state,blob){releaseCapturePreview(state);if(!['image/png','image/jpeg','image/webp'].includes(blob.type)||blob.size>8*1024*1024)return;try{state.capturePreviewUrl=(h.URL||root.URL)?.createObjectURL?.(blob);}catch{}}
  function message(text,error=false,issueUrl=''){
   status.textContent=String(text||'').slice(0,1000);
   status.className='chat-status'+(error?' error':'');
   if(issueUrl){
    const link=make('a','','Open issue on '+(options.provider==='gitlab'?'GitLab':'GitHub'));link.href=issueUrl;link.target='_blank';link.rel='noopener noreferrer';status.append(' ',link);
   }
  }
  function placeMenu(menu,anchor){
   if(!menu.parentElement||menu.parentElement!==d.body)d.body.append(menu);menu.classList?.add('chat-portal-menu');menu.style.position='fixed';menu.style.right=menu.style.bottom='auto';
   const rect=anchor.getBoundingClientRect?.()||{left:8,right:36,top:8,bottom:36};
   const width=h.visualViewport?.width||h.innerWidth||800,height=h.visualViewport?.height||h.innerHeight||600;
   menu.style.maxHeight=Math.max(0,height-16)+'px';
   const box=menu.getBoundingClientRect?.()||{width:240,height:220};
   const anchorBottom=rect.bottom??rect.top;
   const below=height-anchorBottom-12,above=rect.top-12;
   const openBelow=box.height<=below||below>=above;
   const available=Math.max(0,openBelow?below:above);
   menu.style.maxHeight=available+'px';
   menu.style.left=Math.max(8,Math.min((rect.right??rect.left)-box.width,width-box.width-8))+'px';
   menu.style.top=Math.max(8,openBelow?anchorBottom+4:rect.top-4-Math.min(box.height,available))+'px';
  }
  function repositionMenus(){if(!optionsMenu.hidden)placeMenu(optionsMenu,optionsToggle);}
  h.addEventListener?.('resize',repositionMenus);h.visualViewport?.addEventListener?.('resize',repositionMenus);
  function setOptions(open){optionsMenu.hidden=!open;optionsToggle.setAttribute('aria-expanded',String(!!open));if(open){placeMenu(optionsMenu,optionsToggle);syncPin();closeMessageMenus();}}
  function closeOptions(){setOptions(false);}
  function closeMessageMenus(except){let closed=false;for(const menu of messageMenus)if(menu!==except&&menu.open){closed=true;menu.open=false;menu.children[0].setAttribute('aria-expanded','false');}return closed;}
  function closeMenus(){const open=!optionsMenu.hidden,hadMessages=closeMessageMenus(),hadMentions=mentionOptions.open;mentionOptions.open=false;closeOptions();return open||hadMessages||hadMentions;}
  function toggleSearch(){find.hidden=!find.hidden;searchToggle.setAttribute('aria-expanded',String(!find.hidden));if(!find.hidden){closeMenus();find.focus();}else{find.value='';drawMessages();}}
  function changed(){const state=currentDraft();if(!state)return;state.text=input.value;state.mutation=state.fingerprint=null;closeMentions();message('');refreshMetadata();}
  function syncThreadState(){const state=thread?.state==='unknown'?{label:'State unavailable',color:'#9099a6',value:'unknown'}:comments.stateInfo(comments.issueState(thread?.state)||'open');threadBadge.textContent=state.label;threadBadge.style.borderColor=state.color;threadBadge.style.backgroundColor=state.color+'20';threadBadge.setAttribute('data-state',state.value);threadBadge.title='Last fetched provider conversation state';const closed=thread?.state==='closed',permission=closed?'canReopen':'canClose';threadState.hidden=browserSessionMode||typeof threadStateHandler!=='function'||thread?.capabilities?.[permission]!==true;setActionLabel(threadState,(closed?'Reopen ':'Close ')+(thread?.kind==='discussion'?'discussion':'issue'));threadState.disabled=sending||saving||stateChanging||postingToThread();addToProjectButton.hidden=typeof options.onAddToProject!=='function'||options.provider==='gitlab'||thread?.kind!=='issue'||!Number.isSafeInteger(thread?.number);}
  function postingToThread(){
   if(!thread)return false;
   return [...outbox.values()].some(({payload,phase})=>phase!=='failed'&&payload.thread.kind===thread.kind&&payload.thread.number===thread.number);
  }
  async function changeThreadState(){
   if(stateChanging||sending||saving||threadState.hidden||postingToThread())return;
   const captured=thread,capturedKey=key,scope=JSON.stringify(options.getScope()),state=thread.state==='closed'?'open':'closed',expectedUpdatedAt=thread.updatedAt;
   if(typeof expectedUpdatedAt!=='string')return;
   const target={kind:thread.kind,number:thread.number,title:thread.title};stateChanging=true;syncComposer();closeOptions();let changed=false;
   try{
    const confirmed=typeof options.confirmThreadState==='function'?await options.confirmThreadState({thread:target,state}):h.confirm?.((state==='closed'?'Close':'Reopen')+' '+target.kind+' #'+target.number+' on '+(options.provider==='gitlab'?'GitLab':'GitHub')+'?');
    if(confirmed!==true||disposed||key!==capturedKey||thread!==captured||JSON.stringify(options.getScope())!==scope)return;
    await threadStateHandler({thread:target,state,expectedUpdatedAt,confirmed:true});changed=true;
    if(!disposed&&key===capturedKey){if(!await readCurrent(true))throw Error('Refresh failed.');message(state==='closed'?'Conversation closed.':'Conversation reopened.');}
   }catch(error){if(!disposed&&key===capturedKey)message(changed?'State changed, but refresh failed. Refresh this conversation before continuing.':error.message||'State change failed. Refresh before retrying.',true);}
   finally{stateChanging=false;if(!disposed)syncComposer();}
  }
  function syncComposer(){syncThreadState();const state=currentDraft();if(!state)return;
   const anchor=messageAnchor(state);
   if(input.value!==state.text){input.value=state.text;markdownEditor.reset();}refreshMetadata();input.maxLength=anchor?4000:60000;severity.value=state.severity==='level-1'?'info':state.severity;stateSelect.value=state.reviewState;
   target.hidden=state.action==='create';targetCopy.textContent=state.reply?(state.action==='edit'?'Editing your message':(thread?.capabilities?.replyMode==='quoted'?'Quoting @':'Replying to @')+(state.reply.author||'deleted user'))+' · '+state.reply.body.replace(/\s+/g,' ').slice(0,120):'';
   remove.hidden=!state.annotation&&(!anchor||anchor.kind==='drawing'||anchor===filters.anchor);stateSelect.hidden=!anchor;severity.style.borderInlineStartColor=comments.severityInfo(state.severity).color;stateSelect.style.borderInlineStartColor=comments.stateInfo(stateSelect.value).color;
   contextHint.hidden=!anchor||anchor.kind==='drawing'&&!state.annotation;contextHint.textContent=contextHint.hidden?'':'Drawing context: '+(anchor.reference||anchor.netName||anchor.kind||'drawing')+' · '+anchor.file;
   const preview=state.capturePreviewUrl||state.capture?.dataUrl;captureStrip.hidden=captureHint.hidden=!preview;captureHint.textContent=state.capturePending?'Preparing screenshot…':state.capture?'Screenshot · '+state.capture.width+' × '+state.capture.height:'';
   capturePreview.hidden=removeCapture.hidden=!preview;if(preview){capturePreview.src=preview;}else capturePreview.removeAttribute('src');
   send.title=(state.action==='edit'?'Save edit':'Send message')+(options.enterToSend===true?' (Enter)':' (Ctrl+Enter)');send.setAttribute('aria-label',state.action==='edit'?'Save edit':'Send message');const allowed=state.action==='create'?thread?.capabilities?.create:state.action==='reply'?thread?.capabilities?.reply:thread?.capabilities?.edit;
   input.disabled=!allowed||sending||saving||stateChanging;send.disabled=input.disabled||!!state.capturePending;webOpen.hidden=typeof options.onOpenWebComposer!=='function';webOpen.disabled=sending||saving||stateChanging||!thread;attach.disabled=state.action==='edit'||sending||saving||stateChanging||!allowed;attachImageButton.disabled=imageInput.disabled=attach.disabled||!!state.capturePending;save.disabled=sending||saving||stateChanging||!!state.capturePending;account.hidden=!options.onAccount;
   for(const node of [cancelTarget,remove,removeCapture,severity,stateSelect,mentionSource,formatToggle,...formatTools.children])node.disabled=sending||saving||stateChanging||node===formatToggle&&!allowed;
   severity.disabled||=!allowed||state.action==='edit'&&state.editHasAnnotation;
   if(!allowed)message(typeof options.onOpenWebComposer==='function'?'Conversation is read-only until your account and repository permissions are verified · or click Open on '+(options.provider==='gitlab'?'GitLab':'GitHub')+' ↗.':'Conversation is read-only until your account and repository permissions are verified.');
  }
  async function openOnWeb(){
   if(typeof options.onOpenWebComposer!=='function'||!thread||sending||saving||stateChanging)return;
   const state=currentDraft();if(state)state.text=input.value;
   let body=state?.text?.trim()||'';
   try{
    if(body||state?.capture){
     const payload=prepared(state);
     if(payload.annotation){const {capture,...metadata}=payload.annotation;body=comments.toMarkdown(metadata);}
     else body=payload.body;
    }
    if(state?.action==='reply'&&state.reply?.url&&body)body='> Reply to ['+(state.reply.author||'message')+']('+state.reply.url+')\n\n'+body;
    await options.onOpenWebComposer({thread:{kind:thread.kind,number:thread.number,url:thread.url},body});
    message(body?'Markdown copied · opened '+(options.provider==='gitlab'?'GitLab':'GitHub')+' conversation in a new tab.':'Opened '+(options.provider==='gitlab'?'GitLab':'GitHub')+' conversation in a new tab.');
   }catch(error){message(error.message||'Could not open website conversation.',true);}
  }
  function resetTarget(){const state=currentDraft();if(!state)return;if(state.action==='edit'){const prior=state.priorDraft||{text:'',annotation:null,capture:null};Object.assign(state,prior);input.value=state.text;}state.action='create';state.reply=null;state.priorDraft=null;state.editHasAnnotation=false;changed();syncComposer();input.focus();}
  function closeMentions(){mentionTicket++;if(mentionTimer)cancelTimer(mentionTimer);mentionTimer=null;mentionList.hidden=true;mentionRows=[];mentionActive=-1;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');}
  function selectMention(index){const row=mentionRows[index];if(!row)return;const result=row.kind==='tag'?composeApi.insertTag(input.value,input.selectionStart,row.name):composeApi.insertMention(input.value,input.selectionStart,row.login);input.value=result.text;input.setSelectionRange?.(result.cursor,result.cursor);changed();input.focus();}
  function showSuggestions(rows,kind){const selected=mentionRows[mentionActive],identity=row=>row&&(row.kind==='tag'?'#'+row.name:'@'+row.login);mentionList.replaceChildren();mentionRows=rows.slice(0,12);mentionActive=selected?mentionRows.findIndex(row=>identity(row)===identity(selected)):-1;input.removeAttribute('aria-activedescendant');mentionList.setAttribute('aria-label',kind==='tag'?'Tag suggestions':'People suggestions');
   mentionRows.forEach((user,index)=>{const row=button(kind==='tag'?'#'+user.name:'@'+user.login+(user.name?' · '+String(user.name).slice(0,80):''),()=>selectMention(index));row.id='chatSuggestion'+index;row.setAttribute('role','option');row.setAttribute('aria-selected',String(index===mentionActive));row.tabIndex=-1;row.onpointerdown=event=>event.preventDefault();mentionList.append(row);if(index===mentionActive)input.setAttribute('aria-activedescendant',row.id);});mentionList.hidden=!mentionRows.length;input.setAttribute('aria-expanded',String(!!mentionRows.length));
  }
  function suggest(){closeMentions();const token=(composeApi.autocompleteAt||composeApi.mentionAt)(input.value,input.selectionStart),ticket=mentionTicket,scopeKey=key,text=input.value,cursor=input.selectionStart,source=mentionSource.value,identity=scopeIdentity();
   if(!token)return;
   const current=()=>!disposed&&key===scopeKey&&ticket===mentionTicket&&input.value===text&&input.selectionStart===cursor&&scopeIdentity()===identity;
   if(token.kind==='tag'){
    if(typeof options.onTags!=='function')return;
    mentionTimer=timer(async()=>{mentionTimer=null;try{const result=await options.onTags({query:token.query,thread:{kind:thread.kind,number:thread.number}});if(!current())return;
     const tags=[...new Map((Array.isArray(result)?result:[]).slice(0,200).map(value=>typeof value==='string'?{name:value}:value).filter(value=>typeof value?.name==='string').map(value=>[value.name.toLowerCase(),{name:value.name,kind:'tag'}])).values()];
     showSuggestions(composeApi.rankSuggestions(tags,token.query,'tag'),'tag');
    }catch{if(current())message('Tag suggestions unavailable; enter a tag manually.');}},160);return;
   }
   const valid=options.provider==='gitlab'?/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,254}$/:/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
   const observed=[thread,...(thread?.comments||[])].map(row=>({login:row?.author})).filter(row=>typeof row.login==='string'&&valid.test(row.login)&&row.login.toLowerCase().includes(token.query.toLowerCase())&&!options.isBlocked?.(row.login));
   const show=users=>{const rows=[...new Map([...observed,...users.slice(0,200)].filter(item=>typeof item?.login==='string'&&valid.test(item.login)&&!options.isBlocked?.(item.login)).map(item=>[item.login.toLowerCase(),item])).values()];showSuggestions(composeApi.rankSuggestions?composeApi.rankSuggestions(rows,token.query,'mention'):rows,'mention');};
   show([]);if(source==='users'&&token.query.length<2)return;
   mentionTimer=timer(async()=>{mentionTimer=null;try{
    const result=await options.request('comment-mention-users',{...options.getScope(),provider:options.provider||'github',repository:options.repository,query:token.query.slice(0,64),source});
    if(disposed||key!==scopeKey||ticket!==mentionTicket||input.value!==text||input.selectionStart!==cursor||scopeIdentity()!==identity)return;show(Array.isArray(result?.users)?result.users:[]);
   }catch(error){if(!disposed&&key===scopeKey&&ticket===mentionTicket&&scopeIdentity()===identity&&!mentionRows.length)message(error.message||'Suggestions unavailable; enter @usernames manually.',false);}},160);
  }
  async function attachContext(){const state=currentDraft(),scopeKey=key;if(!state||state.action==='edit'||!options.createAnnotation)return;
   state.text=input.value;try{const note=await options.createAnnotation(state.text.trim()||'Drawing context',{id:mutationId(),severity:state.severity,state:state.reviewState});if(disposed||drafts.get(scopeKey)!==state)return;state.annotation=comments.validateComment({...note,severity:state.severity});state.scopeSnapshot={...state.scopeSnapshot,...comments.normalizeScope(state.annotation.anchor)};state.mutation=state.fingerprint=null;if(key===scopeKey){syncComposer();message('Drawing context attached.');}}catch(error){if(key===scopeKey)message(error.message,true);}
  }
  async function attachImage(blob){const state=currentDraft(),scopeKey=key;if(disposed||input.disabled||!state||state.action==='edit'){message('Screenshots can be attached to a writable new message or reply.',true);return;}if(!blob)return;
   state.text=input.value;const ticket=(state.captureTicket||0)+1;state.captureTicket=ticket;state.capturePending=true;startCapturePreview(state,blob);syncComposer();message('Preparing screenshot…');
   try{if(!state.annotation){const note=await options.createAnnotation(state.text.trim()||'Drawing context',{id:mutationId(),severity:state.severity,state:state.reviewState});if(disposed||drafts.get(scopeKey)!==state||ticket!==state.captureTicket||state.action==='edit')return;state.annotation=comments.validateComment({...note,severity:state.severity});state.scopeSnapshot={...state.scopeSnapshot,...comments.normalizeScope(state.annotation.anchor)};}
    const capture=await (h.KiCadCommentCompose||composeApi).normalizeCapture(blob);if(disposed||drafts.get(scopeKey)!==state||ticket!==state.captureTicket||state.action==='edit')return;state.capture=comments.validateComment({...state.annotation,capture}).capture;state.mutation=state.fingerprint=null;if(key===scopeKey)message('Screenshot attached. Review its destination before sending.');
   }catch(error){if(!disposed&&key===scopeKey)message(error.message||'Screenshot could not be attached.',true);}
   finally{if(ticket===state.captureTicket){state.capturePending=false;releaseCapturePreview(state);}if(!disposed&&key===scopeKey)syncComposer();}
  }
  async function paste(event){
   const clipboard=event.clipboardData, image=composeApi.clipboardImage(clipboard);
   if(!image)return;
   const state=currentDraft();
   if(disposed||input.disabled||!state||state.action==='edit'){
    message('Screenshots can be attached to a writable new message or reply.',true);
    return;
   }
   event.preventDefault();
   if(composeApi.insertClipboardText(input,clipboard))changed();
   return attachImage(image);
  }
  imageInput.onchange=async()=>{const selected=imageInput.files?.[0],target=imagePickerTarget;imagePickerTarget=null;imageInput.value='';if(!selected||disposed||!target||target.key!==key||target.state!==currentDraft()||target.scope!==JSON.stringify(options.getScope())||attachImageButton.disabled)return;return attachImage(selected);};
  function mutationId(){return h.crypto?.randomUUID?.()||root.crypto?.randomUUID?.()||('chat_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,18));}
  function messageAnchor(state,markerAnchor=filters.anchor){
   if(state.action==='edit')return null;
   return state.annotation?.anchor||markerAnchor||options.defaultDrawingAnchor?.(state.includeSelection)||null;
  }
  function messageAnnotation(state,anchor,text,kind,id){
   return comments.validateComment({...state.annotation,createdAt:state.annotation?.createdAt||(state.markerCreatedAt||=new Date().toISOString()),
    severity:state.severity,state:state.reviewState,anchor,id,text,mentions:composeApi.extractMentions(text,options.provider||'github'),
    threadType:kind,...(state.capture?{capture:state.capture}:{})});
  }
  function plainMessageWithSeverity(text,level,commit){const visible=displayBody(text);return contentApi.withMessageSeverity(visible,level,commit,Boolean(options.defaultDrawingAnchor))+text.slice(visible.length);}
  function prepared(state,targetThread=thread,scope=options.getScope(),markerAnchor=filters.anchor,anchor=messageAnchor(state,markerAnchor)){if(state.capturePending)throw Error('Wait for the screenshot to finish preparing.');const text=state.text.trim()||(state.capture?'Screenshot':'');if(!text)throw Error('Write a message before sending.');const body=anchor||state.action==='edit'&&state.editHasAnnotation?text:plainMessageWithSeverity(text,state.severity,state.action==='edit'?state.editCommit:comments.commitSHA(scope.commit));if(new TextEncoder().encode(body).length>60000)throw Error('Message exceeds 60,000 UTF-8 bytes.');
   const fingerprint=JSON.stringify([state.action,body,state.reply?.id,state.reply?.updatedAt,anchor,state.severity,state.reviewState,state.capture,scope.ref,scope.file]);
   if(state.fingerprint!==fingerprint||!state.mutation){state.mutation=mutationId();state.fingerprint=fingerprint;}
   let annotation;if(anchor){if(scopeIdentity(anchor)!==scopeIdentity(scope))throw Error('Source changed. Return to the attached drawing and revision before sending, or remove its context.');annotation=messageAnnotation(state,anchor,text,targetThread.kind,state.mutation);comments.toMarkdown(annotation,{pendingUpload:true});}
   return{...scope,thread:{kind:targetThread.kind,number:targetThread.number},action:state.action,body,clientMutationId:state.mutation,...(annotation?{annotation}:{}),...(state.action==='edit'?{messageId:state.reply.id,expectedUpdatedAt:state.reply.updatedAt}:state.action==='reply'?{replyTo:state.reply.id}:{})};
  }
  function workspaceIdentity(scope){return JSON.stringify(JSON.parse(scopeIdentity(scope)).slice(0,4));}
  function persistOutbox(){
   if(!outboxStorageKey)return;
   try{
    if(!outbox.size){h.sessionStorage.removeItem(outboxStorageKey);return;}
    const pending=[...outbox.values()].map(({payload,title,error})=>({payload,title,error}));
    h.sessionStorage.setItem(outboxStorageKey,JSON.stringify(pending));
   }catch{/* The active viewer retains its bounded queue if session storage is unavailable. */}
  }
  function restoreOutbox(){
   if(outboxRestored)return;
   outboxRestored=true;
   try{
    if(!h.sessionStorage)return;
    const workspace=workspaceIdentity(options.getScope());
    const locationQuery=new URLSearchParams(h.location?.search||'');locationQuery.delete('viewSession');
    outboxStorageKey='kicad:comment-outbox:v1:'+JSON.stringify([workspace,h.location?.pathname,locationQuery.toString()]);
    const raw=h.sessionStorage.getItem(outboxStorageKey);
    if(!raw||raw.length>4*1024*1024)return;
    const entries=JSON.parse(raw);
    if(!Array.isArray(entries))return;
    for(const entry of entries.slice(0,outboxLimit)){
     const {payload,title,error}=entry||{};
     if(!payload||typeof payload.body!=='string'||!['create','reply','edit'].includes(payload.action)||
      !['issue','discussion'].includes(payload.thread?.kind)||!Number.isSafeInteger(payload.thread.number)||payload.thread.number<1||
      !/^[A-Za-z0-9_-]{16,100}$/.test(payload.clientMutationId||'')||workspaceIdentity(payload)!==workspace)continue;
     outbox.set(payload.clientMutationId,{payload,title,phase:'failed',error:error||'Sending was interrupted. Retry with the original message ID.'});
    }
    if(outbox.size){outboxView.open=true;renderOutbox();}
   }catch{/* Restore only complete, valid entries for this viewer scope. */}
  }
  function renderOutbox(){
   if(disposed)return;
   const entries=[...outbox.values()],failed=entries.filter(item=>item.phase==='failed').length;
   outboxView.hidden=!entries.length;
   outboxView.setAttribute('data-failed',String(failed>0));
   options.onOutboxFailureCount?.(failed);
   const pending=entries.length-failed;
   outboxStatus.textContent=[pending?pending+(h.navigator?.onLine===false?' queued offline':' sending or queued'):'',failed?failed+(failed===1?' needs attention':' need attention'):''].filter(Boolean).join(' · ');
   const focused=d.activeElement,activeAction=focused?.outboxAction;
   const rows=entries.map(item=>{
    const {payload,phase,error}=item,summary=make('div','chat-outbox-row'),entry=make('li','chat-outbox-entry');
    entry.setAttribute('data-phase',phase);
    const destination=(payload.thread.kind==='issue'?'Issue':'Discussion')+' #'+payload.thread.number+' · '+payload.file;
    const excerpt=make('div','chat-outbox-preview');
    excerpt.textContent=payload.annotation?.text||contentApi.splitMessageSeverity(payload.body).text;
    summary.append(make('strong','',phase==='failed'?'Send needs attention':phase==='sending'?'Sending…':'Queued'),make('small','',destination));
    entry.append(summary,excerpt);
    if(phase==='failed'){
     const controls=make('div','chat-outbox-actions');
     const retry=button('Retry',()=>retryOutbox(item),'chat-outbox-retry');
     const discard=button('Discard',()=>{if(item.phase!=='failed'||!outbox.delete(payload.clientMutationId))return;persistOutbox();renderOutbox();},'chat-outbox-discard');
     retry.outboxAction=payload.clientMutationId+':retry';discard.outboxAction=payload.clientMutationId+':discard';
     retry.disabled=Boolean(item.confirming);
     if(activeAction===retry.outboxAction)item.restoreFocus=retry;
     if(activeAction===discard.outboxAction)item.restoreFocus=discard;
     controls.append(retry,discard);
     entry.append(make('p','chat-outbox-error',error),controls);
    }
    return entry;
   });
   outboxRows.replaceChildren(...rows);
   syncThreadState();
   for(const item of entries){item.restoreFocus?.focus?.({preventScroll:true});delete item.restoreFocus;}
  }
  function approval(item){
   const {payload,title,replyTo}=item;
   if(typeof options.confirmSend!=='function')throw Error('Posting confirmation is unavailable. Nothing was sent.');
   return options.confirmSend({thread:{...payload.thread,title},action:payload.action,replyTo,
    hasContext:!!payload.annotation,hasCapture:!!payload.annotation?.capture});
  }
  function refreshAfterPosts(identity){
   if(disposed||conversationIdentity()!==identity||!conversationVisible())return;
   refreshTarget=identity;
   if(refreshingPosts)return;
   refreshingPosts=true;
   void (async()=>{
    try{
     while(refreshTarget&&!disposed){
      const target=refreshTarget;refreshTarget=null;
      if(readPromise)await readPromise;
      if(disposed||conversationIdentity()!==target||!conversationVisible())continue;
      if(!await readCurrent(true)&&!disposed&&conversationIdentity()===target&&!input.value){
       message('Message sent. Use Refresh to update the conversation.');
      }
     }
    }finally{refreshingPosts=false;}
   })();
  }
  async function drainOutbox(){
   if(draining||disposed||h.navigator?.onLine===false)return;
   draining=true;
   let accepted=null;
   try{
    for(let item;!disposed&&h.navigator?.onLine!==false&&(item=[...outbox.values()].find(row=>row.phase==='queued'));){
     item.phase='sending';renderOutbox();
     const {payload}=item;
     let receipt;
     try{
      if(workspaceIdentity(payload)!==workspaceIdentity(options.getScope()))throw Error('Return to the original project revision to retry.');
      receipt=await options.request('chat-message-write',{...payload,confirmedSend:true});
     }
     catch(error){
      item.phase='failed';item.error=String(error.message||'Sending failed.').slice(0,1000);
      persistOutbox();outboxView.open=true;renderOutbox();item.done?.();delete item.done;continue;
     }
     outbox.delete(payload.clientMutationId);persistOutbox();renderOutbox();
     if(!disposed){
      const identity=conversationIdentity(payload.thread,payload);
      try{acceptMessage(receipt,payload);}catch{/* A confirmed send still gets read back if its local preview cannot be built. */}
      if(conversationIdentity()===identity){
       accepted=identity;
       if(!input.value)message(receipt?.receiptWarning||'Message sent.');
      }
     }
     item.done?.();
    }
   }finally{
    draining=false;
    if(accepted)refreshAfterPosts(accepted);
   }
  }
  async function retryOutbox(item){
   if(disposed||item.phase!=='failed'||item.confirming)return;
   item.confirming=true;renderOutbox();
   try{
    if(workspaceIdentity(item.payload)!==workspaceIdentity(options.getScope()))throw Error('Return to the original project revision to retry.');
    if(!await approval(item)||disposed||!outbox.has(item.payload.clientMutationId))return;
    if(workspaceIdentity(item.payload)!==workspaceIdentity(options.getScope()))throw Error('The displayed project changed during confirmation.');
    item.phase='queued';item.error=null;
    outbox.delete(item.payload.clientMutationId);outbox.set(item.payload.clientMutationId,item);persistOutbox();
   }catch(error){item.error=String(error.message||'Could not retry the message.').slice(0,1000);persistOutbox();}
   finally{item.confirming=false;renderOutbox();}
   void drainOutbox();
  }
  async function sendMessage(){
   if(sending||saving||stateChanging||!thread||disposed)return;
   if(outbox.size>=outboxLimit){message('The send queue is full. Retry or discard a failed message, or wait for a queued message to send.',true);return;}
   const state=currentDraft(),scopeKey=key;state.text=input.value;
   let payload;
   try{
    if(!thread.capabilities?.[state.action==='create'?'create':state.action==='reply'?'reply':'edit'])throw Error('Your account is not permitted to post this message.');
    if(state.action==='edit'){
     const loaded=thread.comments?.find(row=>row.id===state.reply?.id);
     if(!loaded?.canEdit||loaded.updatedAt!==state.reply.updatedAt)throw Error('The message changed or editing permission was lost. Your draft was kept; refresh and reopen Edit.');
    }
    payload=prepared(state);
    const transport=options.getSendTransport?.();if(transport)payload.reviewTransport=transport;
   }catch(error){message(error.message,true);return;}
   const item={payload,title:thread.title,replyTo:state.reply,phase:'queued'},body=state.text,markerAnchor=filters.anchor;
   let delivery;
   sending=true;
   try{
    // Only the confirmation boundary owns the active draft. Delivery owns a separate payload.
    const approved=await approval(item);
    if(!approved||disposed||key!==scopeKey||state.text!==body||state.mutation!==payload.clientMutationId||markerAnchor!==filters.anchor)return;
    if(scopeIdentity()!==scopeIdentity(payload))throw Error('Source changed during confirmation. Review the destination again before sending.');
    delivery=new Promise(resolve=>{item.done=resolve;});
    outbox.set(payload.clientMutationId,item);
    persistOutbox();releaseCapturePreview(state);Object.assign(state,blank());
    message('');renderOutbox();
   }catch(error){if(!disposed&&key===scopeKey)message(error.message,true);}
   finally{sending=false;if(!disposed)syncComposer();}
   if(delivery)void drainOutbox();
   return delivery;
  }
  async function saveDraft(all=false){if(saving||sending||stateChanging)return false;const state=currentDraft();if(!state)return false;state.text=input.value;const states=all?[...drafts.values()].filter(dirty):[state];saving=true;syncComposer();
   try{for(const pending of states){if(!dirty(pending))continue;if(pending.annotation){if(typeof options.onSaveDraft!=='function')throw Error('Local draft storage is unavailable. Your draft was kept.');const payload=prepared(pending,pending.threadSnapshot,pending.scopeSnapshot,null);await options.onSaveDraft(payload.annotation);}
     else{if(typeof options.onSaveTextDraft!=='function')throw Error('Local draft storage is unavailable. Your draft was kept.');const text=pending.text.trim();if(!text)continue;pending.mutation ||= mutationId();await options.onSaveTextDraft({text,severity:pending.severity,state:pending.reviewState,thread:pending.threadSnapshot,...(pending.reply?{replyTo:pending.reply.id}:{}),id:pending.mutation,scope:pending.scopeSnapshot});}
     releaseCapturePreview(pending);Object.assign(pending,blank(pending.scopeSnapshot,pending.threadSnapshot));
    }message('Local draft saved. Nothing was posted.');return true;
   }catch(error){message(error.message,true);return false;}finally{saving=false;if(!disposed)syncComposer();}
  }
  function conversationVisible(){if(disposed||d.hidden)return false;for(let node=container;node;node=node.parentElement)if(node.hidden||node.inert||node.getAttribute?.('aria-hidden')==='true')return false;try{if(container.checkVisibility&&!container.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}))return false;}catch{}return true;}
  function readCurrent(quiet=false,background=false){if(!thread||disposed)return Promise.resolve(false);if(readPromise){const pending=readScopeKey===key?readPromise:Promise.resolve(false);if(quiet)return pending;const capturedKey=key,capturedScope=scopeIdentity();return pending.then(ok=>{if(!disposed&&key===capturedKey&&scopeIdentity()===capturedScope)message(ok?'Conversation refreshed.':'Conversation could not be refreshed. Check your connection and account access.',!ok);return ok;});}
   const ticket=++readTicket,scopeKey=key,source=scopeIdentity(),targetThread={kind:thread.kind,number:thread.number};readScopeKey=scopeKey;refresh.disabled=true;if(!quiet)message('Refreshing conversation…');
   readPromise=Promise.resolve().then(async()=>{try{if(typeof options.onRead!=='function')throw Error('Conversation refresh is unavailable.');const result=await options.onRead(targetThread.kind,targetThread.number,{refresh:true,...(background?{background:true}:{})});if(disposed||key!==scopeKey||ticket!==readTicket||scopeIdentity()!==source)return false;if(result===false)throw Error('Conversation could not be refreshed. Check your connection and account access.');if(!disposed&&key===scopeKey&&ticket===readTicket&&!quiet)message('Conversation refreshed.');return true;
    }catch(error){if(!quiet&&!disposed&&key===scopeKey&&ticket===readTicket)message(error.message||'Conversation refresh failed.',true);return false;
    }finally{readPromise=null;readScopeKey=null;if(!disposed&&ticket===readTicket)refresh.disabled=false;}});return readPromise;
  }
  function stopAuto(){if(autoTimer!==null)cancelTimer(autoTimer);autoTimer=null;}
  function scheduleAuto(delay=autoIntervalMs){stopAuto();if(disposed||!autoRefresh.checked||!thread||d.hidden)return;const epoch=autoEpoch;
   autoTimer=timer(async()=>{autoTimer=null;if(disposed||!autoRefresh.checked||epoch!==autoEpoch)return;if(!conversationVisible()||readPromise||sending||saving||stateChanging){scheduleAuto();return;}if(h.navigator?.onLine===false){syncFeedback('Offline · waiting for connection');syncStatus.textContent='Sync offline';scheduleAuto(30000);return;}
    syncFeedback('Syncing comments…');const scopeKey=key,ok=await readCurrent(true,true);if(disposed||!autoRefresh.checked||epoch!==autoEpoch)return;if(key!==scopeKey){autoFailures=0;scheduleAuto();return;}
    autoFailures=ok?0:Math.min(autoFailures+1,7);syncFeedback(ok?'Synced · auto refresh every '+Math.round(autoIntervalMs/1000)+' seconds':'Sync interrupted · retrying automatically');if(!ok)syncStatus.textContent='Sync retrying';scheduleAuto(Math.min(300000,autoIntervalMs*2**autoFailures));
   },delay);
  }
  autoRefresh.onchange=()=>{autoEpoch++;autoFailures=0;syncFeedback(autoRefresh.checked?'Auto refresh · every '+Math.round(autoIntervalMs/1000)+' seconds while visible':'Automatic refresh paused');if(autoRefresh.checked)scheduleAuto();else stopAuto();};
  const visibilityChanged=()=>{if(d.hidden)stopAuto();else scheduleAuto(1000);};d.addEventListener('visibilitychange',visibilityChanged);const online=()=>{if(disposed)return;renderOutbox();void drainOutbox();if(autoRefresh.checked){autoFailures=0;scheduleAuto(0);}};h.addEventListener?.('online',online);
  function updateJump(){jump.hidden=!newCount;jump.textContent=(newCount?newCount+' new message'+(newCount===1?'':'s')+' · ':'')+'Jump to latest';}
  const date=value=>typeof value==='string'?Date.parse(value):Number(value);
  function messageMenu(author,url,actions=[]){const safety=options.safetyActions?.(author,url),source=contentApi.safeUrl(url);if(!safety&&!source&&!actions.length)return null;const menu=make('details','chat-message-more'),summary=make('summary','','⋯'),body=make('div','chat-message-menu');menu.open=false;summary.title='Message options';summary.setAttribute('aria-label','Message options');summary.setAttribute('aria-expanded','false');summary.onclick=event=>{event.preventDefault();const open=!menu.open;closeMenus();menu.open=open;summary.setAttribute('aria-expanded',String(open));if(open)body.scrollIntoView?.({block:'nearest'});};body.append(...actions);if(source){const link=make('a','chat-message-source','Open source');link.href=source;link.target='_blank';link.rel='noopener noreferrer';link.setAttribute('data-icon','detach');body.append(link);}if(safety){safety.classList?.add('chat-menu-safety');body.append(safety);}
   const actionIcons={'Reply':'comment','Edit':'text','Delete':'trash','Report content':'rules','Report user':'rules'};
   for(const control of [...actions,...(safety?.querySelectorAll?.('button')||[])]){
    const icon=actionIcons[control.textContent]||(control.textContent.startsWith('Block @')?'rules':'');
    if(icon)control.setAttribute('data-icon',icon);
    if(control.textContent==='Delete')control.classList?.add('chat-menu-destructive');
   }
   h.KiCadUIIcons?.decorate?.(body);
   body.onclick=event=>{if(event.target.closest?.('button,a'))closeMessageMenus();};append(menu,summary,body);messageMenus.add(menu);return menu;}
  function annotationState(note){const linked={...note,github:{provider:options.provider||'github',state:thread?.state,url:thread?.url,number:thread?.number,source:thread?.kind}};return options.reviewState?.(linked)||comments.effectiveState(linked);}
  function parsedMessage(row){return contentApi.content(displayBody(row.body),{comments});}
  function getMessageReview(row,annotations){
   const saved=row.root?null:options.getMessageState?.(row,thread);
   if(saved)return [saved];
   if(annotations.length)return annotations.map(annotationState);
   return [row.root||!options.getMessageState?comments.issueState(thread?.state)||'open':'open'];
  }
  function messageMatches(row,annotations){
   const filter=messageFilter.value;
   if(filter==='all')return true;
   if(row.root&&options.onMessageState&&!annotations.length)return false;
   return getMessageReview(row,annotations).some((state,index)=>comments.stateMatches(filter,state,annotations[index]?.state));
  }
  function messageReviewControl(row,annotations){
   const state=getMessageReview(row,annotations)[0],states=['open','resolved','skipped'],labels=['Open','Done','Skipped'];
   const current=state==='skipped'?2:comments.stateMatches('closed',state)?1:0;
   const next=(current+1)%states.length;
   const control=button('',()=>{
    try{
     options.onMessageState(row,thread,states[next]);
     drawMessages();
     const message=[...list.children].find(item=>item.messageKey==='message:'+row.id);
     (message?.querySelector?.('.chat-message-state-control')||messageFilter).focus({preventScroll:true});
    }catch(error){message(error.message||'Could not save the message state.',true);}
   },'chat-message-state-control');
   control.append(make('span','chat-message-state-label',labels[current]));
   control.setAttribute('data-state',states[current]);
   control.setAttribute('aria-label','Review state: '+labels[current]+'. Set '+labels[next].toLowerCase());
   control.title=control.getAttribute('aria-label');
   control.style.borderColor=comments.stateInfo(states[current]).color;
   return control;
  }
  let lastMessageRender=null,visibleLimit=100;
  const older=button('Show earlier messages',()=>{visibleLimit+=100;lastMessageRender=null;drawMessages();older.focus?.();},'chat-show-earlier');
  function drawMessages(){if(!thread)return;const markerNumbers=options.getMarkerNumbers?.();const recordsForState=[thread,...(thread.comments||[])],signature=JSON.stringify([key,scopeIdentity(),thread.state,thread.capabilities?.reply,thread.capabilities?.edit,thread.capabilities?.replyMode,recordsForState.map(row=>[row.id,row.author,row.body,row.url,row.createdAt,row.updatedAt,row.replyTo,row.canReply,row.canEdit,row.awaitingReadback]),filters,messageFilter.value,find.value,[...highlightAuthors],recordsForState.map(row=>!!options.isBlocked?.(row.author)),recordsForState.map((row,index)=>getMessageReview(index===0?{...row,root:true}:row,parsedMessage(row).annotations)),typeof options.onHighlightChange==='function',markerNumbers?[...markerNumbers]:null]);if(signature===lastMessageRender)return;lastMessageRender=signature;
   const expanded=new Set(),focused=new Map();for(const menu of messageMenus){if(menu.open)expanded.add(menu.messageKey);if(menu.contains(d.activeElement))focused.set(menu.messageKey,d.activeElement.className||'');}
   const focusedPerson=participants.contains(d.activeElement)?d.activeElement.textContent:null;
   const scroll=list.scrollTop||0,nearBottom=(list.scrollHeight||0)-scroll-(list.clientHeight||0)<80,listTop=list.getBoundingClientRect?.().top;
   const anchor=!nearBottom&&Number.isFinite(listTop)?[...list.children].find(node=>node.messageKey&&node.getBoundingClientRect?.().bottom>listTop):null,anchorOffset=anchor?anchor.getBoundingClientRect().top-listTop:0;
   messageMenus.clear();list.replaceChildren();
   const records=[{...thread,root:true},...(thread.comments||[]).slice(-comments.threadCommentLimit)].map((row,index)=>({...row,index})).sort((a,b)=>(date(a.createdAt)||0)-(date(b.createdAt)||0)||a.index-b.index);
   const recordById=new Map(records.filter(r=>!r.root&&r.id!=null).map(r=>[String(r.id),r]));
   const earlierByUrl=new Map();
   for(const row of records){
    if(row.root)continue;
    const reference=/^> Reply to \[[^\]\r\n]+\]\((https:\/\/[^\s)]+)\)\r?\n\r?\n/.exec(row.body||'')?.[1];
    const parent=earlierByUrl.get(reference);
    // Require a fetched, earlier message URL from this conversation.
    if(parent)row.replyTo=String(parent.id);
    if(typeof row.url==='string')earlierByUrl.set(row.url,row);
   }
   const ids=new Set(records.map(row=>(row.root?'root:':'message:')+row.id)),old=seen.get(key),freshIds=old?new Set([...ids].filter(id=>!old.has(id))):null;if(old&&!nearBottom)newCount+=freshIds.size;seen.set(key,ids);
   let from=date(filters.from),until=date(filters.until);if(typeof filters.until==='string'&&/^\d{4}-\d\d-\d\d$/.test(filters.until))until+=86400000;
   const selected=filters.anchor;
   const messageContent=new Map(records.map(row=>[row,parsedMessage(row)]));
   const scoped=comments.markerMessages(records,filters,row=>messageContent.get(row).annotations);
   const query=find.value.trim().toLowerCase();
   const matches=scoped.filter(row=>messageMatches(row,messageContent.get(row).annotations)&&
     (!Number.isFinite(from)||date(row.createdAt)>=from)&&(!Number.isFinite(until)||date(row.createdAt)<until)&&
     (!query||(row.author+' '+messageContent.get(row).text).toLowerCase().includes(query)));
   const filtered=matches.slice(-visibleLimit);
   if(filtered.length<matches.length)list.append(older);
   const visibleIds=new Set(filtered.filter(r=>!r.root&&r.id!=null).map(r=>String(r.id))),childrenByParent=new Map();
   for(const row of filtered){if(!row.root&&row.replyTo&&visibleIds.has(String(row.replyTo))&&String(row.replyTo)!==String(row.id)){const pid=String(row.replyTo);if(!childrenByParent.has(pid))childrenByParent.set(pid,[]);childrenByParent.get(pid).push(row);}}
   const visible=[],visitedRows=new Set();
   const pushThread=(row,depth=0)=>{if(visitedRows.has(row))return;visitedRows.add(row);row._threadDepth=Math.min(depth,3);visible.push(row);if(!row.root&&row.id!=null)for(const child of childrenByParent.get(String(row.id))||[])pushThread(child,depth+1);};
   for(const row of filtered)if(row.root||!row.replyTo||!visibleIds.has(String(row.replyTo))||String(row.replyTo)===String(row.id))pushThread(row,row.replyTo?1:0);
   for(const row of filtered)pushThread(row,row.replyTo?1:0);
   const people=[...new Set(records.map(row=>row.author).filter(author=>typeof author==='string'&&author&&!options.isBlocked?.(author)))];
   if(typeof options.onPeople==='function'&&people.length)options.onPeople(people.map(login=>({login,role:'Thread participant'})));
   participantSummary.textContent=people.length+' participant'+(people.length===1?'':'s');participantSummary.title='Click to filter or highlight participants';participants.replaceChildren();peopleBar.replaceChildren();
   for(const login of people.slice(0,20)){
    const toggleAuthor=()=>{highlightAuthors.has(login)?highlightAuthors.delete(login):highlightAuthors.add(login);lastMessageRender=null;drawMessages();};
    const person=button('@'+login,toggleAuthor,'chat-participant');person.setAttribute('aria-pressed',String(highlightAuthors.has(login)));person.title='Highlight messages by @'+login;participants.append(person);if(person.textContent===focusedPerson)person.focus({preventScroll:true});
    const quickChip=button('@'+login,toggleAuthor,'chat-person-chip');quickChip.setAttribute('aria-pressed',String(highlightAuthors.has(login)));quickChip.title='Highlight messages by @'+login;peopleBar.append(quickChip);
   }
   if(!people.length)peopleBar.hidden=true;
   let lastDay=null,unreadDividerShown=false;
   for(const row of visible){const rowIdentity=(row.root?'root:':'message:')+row.id,isFresh=Boolean(freshIds?.has(rowIdentity));const parsed=date(row.createdAt),stamp=Number.isFinite(parsed)?new Date(parsed):null,day=stamp?.toLocaleDateString();if(day&&day!==lastDay){const divider=make('div','chat-date-divider',stamp.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}));list.append(divider);lastDay=day;}if(isFresh&&!unreadDividerShown&&!nearBottom){unreadDividerShown=true;list.append(make('div','chat-unread-divider','New messages'));}const depthClass=row._threadDepth>1?' chat-reply-deep':'';const article=make('article','chat-message'+(row.root?' chat-root-message':'')+(row.replyTo?' chat-reply'+depthClass:'')+(isFresh?' chat-message-unread':'')+(highlightAuthors.has(row.author)?' chat-author-highlight':'')),avatar=make('span','chat-avatar',(row.author||'?').slice(0,2).toUpperCase()),body=make('div','chat-message-content'),byline=make('div','chat-byline'),author=make('strong','chat-author',row.author||'Deleted user'),time=make('time','chat-time',stamp?stamp.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'');author.title=author.textContent;time.dateTime=row.createdAt||'';time.title=stamp?stamp.toLocaleString():'';time.setAttribute('aria-label',time.title);avatar.setAttribute('aria-hidden','true');let hue=0;for(const char of row.author||'')hue=(hue*31+char.charCodeAt(0))%360;avatar.style.backgroundColor='hsl('+hue+' 45% 35%)';avatar.style.color='#fff';append(byline,author);if(row.root)byline.append(make('span','chat-role-badge',thread.kind==='discussion'?'Discussion OP':'Issue OP'));append(byline,time);if(row.awaitingReadback)byline.append(make('span','chat-readback-pending','Sent · awaiting readback'));if(row.updatedAt&&row.updatedAt!==row.createdAt)byline.append(make('span','chat-edited','edited'));if(row.replyTo){const parentRow=recordById.get(String(row.replyTo)),replyLabel='↳ '+(parentRow?.author?'@'+parentRow.author:'reply'),replyChip=make('span','chat-reply-reference',replyLabel);if(parentRow?.body)replyChip.title='Replying to: '+displayBody(parentRow.body).replace(/\s+/g,' ').slice(0,96);replyChip.onclick=ev=>{ev.stopPropagation?.();const targetNode=[...list.children].find(n=>n.messageKey==='message:'+String(row.replyTo));targetNode?.scrollIntoView?.({block:'center',behavior:'smooth'});};byline.append(replyChip);}
    body.append(byline);if(options.isBlocked?.(row.author)){body.append(make('p','chat-blocked-message','Message hidden for a blocked author.'));const menu=messageMenu(row.author,row.url);if(menu)byline.append(menu);}else{
     body.append(contentApi.render(d,displayBody(row.body),{provider:options.provider,host:typeof options.host==='string'?options.host:options.getScope().host,repository:options.repository,comments,onOpenIssue:options.onOpenIssue}));const extracted=messageContent.get(row);for(const value of extracted.severities){const level=comments.severityInfo(value),badge=make('span','chat-review-severity',level.symbol+' '+level.label);badge.title=level.label;badge.style.borderColor=level.color;byline.append(badge);}
     if(!row.root&&options.onMessageState){
      byline.append(messageReviewControl(row,extracted.annotations));
     }else for(const value of new Set(extracted.annotations.map(annotationState))){const info=comments.stateInfo(value),badge=make('span','review-state-badge chat-review-state',info.label);badge.setAttribute('data-state',value);badge.style.borderColor=info.color;badge.style.backgroundColor=info.color+'20';byline.append(badge);}
     const sourceActions=[],locateNote=note=>{
      const report=result=>{
       if(result===false)message('This comment location belongs to another drawing or revision, or is unavailable.',true);
      };
      try {
       const result=options.onLocate?.(note.anchor,note.text.split(/\r?\n/)[0],note.id,row.url);
       if(result?.then)result.then(report,error=>message(error.message,true));
       else report(result);
      }catch(error){message(error.message,true);}
     };
     for(const note of extracted.annotations){
      const anchor=note.anchor,active=options.getScope();
      const number=active.file===anchor.file&&(comments.commentCommit(anchor)||anchor.ref)===(comments.commentCommit(active)||active.ref)?markerNumbers?.get(note.id):null;
      const kind=anchor.area?'Area':anchor.position||anchor.uuid||anchor.reference||anchor.netName?'Pin':'Drawing';
      const label='Go to '+(number?kind.toLowerCase()+' '+number:anchor.reference||anchor.netName||kind)+' · '+anchor.file;
      if(typeof options.onLocate==='function'){
       const destination={schematic:'Schematic',layout:'Layout','3d':'3D'}[comments.anchorView(anchor)];
       const activeView=options.getView?.()||comments.anchorView(active);
       const crossView=comments.anchorView(anchor)!==activeView||anchor.file!==active.file;
       const locate=button(number?'#'+number:crossView&&destination?destination:kind,()=>locateNote(note),'chat-locate chat-message-goto chat-marker-link');
       locate.title=destination?label+' · '+destination:label;locate.setAttribute('aria-label',locate.title);
       locate.setAttribute('data-icon',number?(kind==='Area'?'area':kind==='Pin'?'pin':'locate'):'locate');
       h.KiCadUIIcons?.decorate?.(locate);byline.append(locate);
      }
      const commit=comments.commentCommit(anchor);
      if(commit&&typeof options.onCompareRevision==='function'){
       const compare=button('Compare revisions',()=>{try{options.onCompareRevision(note);}catch(error){message(error.message,true);}},'chat-compare-revision icon-only');
       compare.title='Compare comment commit '+commit.slice(0,8)+' with displayed revision';
       compare.setAttribute('aria-label',compare.title);compare.setAttribute('data-icon','compare');
       h.KiCadUIIcons?.decorate?.(compare);byline.append(compare);
      }
      const context=make('div','review-anchor-context',comments.anchorContext(anchor));
      context.title=commit?anchor.file+' · '+commit:anchor.file;body.append(context);
      try{const source=comments.normalizeScope(anchor),path=source.file.split('/').map(encodeURIComponent).join('/'),ref=(commit||source.ref).split('/').map(encodeURIComponent).join('/'),url=source.provider==='gitlab'?source.host+'/'+source.repository+'/-/blob/'+ref+'/'+path:'https://github.com/'+source.repository+'/blob/'+ref+'/'+path,link=make('a','chat-source-link','Saved source · '+anchor.file);link.href=url;link.target='_blank';link.rel='noopener noreferrer';sourceActions.push(link);}catch{}
     }
     if(extracted.commit&&!extracted.annotations.length){
      const revision=make('span','chat-message-commit',extracted.commit.slice(0,8));revision.title='Saved commit '+extracted.commit;byline.append(revision);
     }
     if(typeof options.onHighlightChange==='function'){
      const scopeNow=options.getScope?.()||{};
      for(const note of extracted.annotations){
       const stateValue=options.getMessageState?.(row,thread)||annotationState(note);
       if(['resolved','closed'].includes(stateValue)||(note.anchor?.ref&&scopeNow.ref&&note.anchor.ref!==scopeNow.ref)){
        const highlight=button('Highlight change',ev=>{ev?.stopPropagation?.();try{Promise.resolve(options.onHighlightChange({...note,effectiveState:stateValue})).catch(err=>message(err?.message||'Could not highlight change.',true));}catch(err){message(err?.message||'Could not highlight change.',true);}},'chat-highlight-change');
        highlight.title='Highlight changes in drawing since this comment';
        highlight.setAttribute('aria-label','Highlight change for '+(note.anchor?.reference||note.anchor?.netName||note.anchor?.kind||'drawing context'));
        if(options.onMessageState)sourceActions.push(highlight);
        else byline.append(highlight);
       }
      }
     }
     if(extracted.annotations.length&&typeof options.onLocate==='function'){
      article.className+=' chat-message-anchored';article.onclick=event=>{
       if(event.defaultPrevented||event.button!==undefined&&event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
       const selection=d.getSelection?.()||h.getSelection?.();if(selection&&selection.isCollapsed===false)return;
       for(let target=event.target;target&&target!==article;target=target.parentElement)if(['A','BUTTON','INPUT','TEXTAREA','SELECT','OPTION','LABEL','SUMMARY','DETAILS','AUDIO','VIDEO'].includes(target.tagName)||target.isContentEditable||['button','link','textbox','checkbox','menuitem','slider'].includes(target.getAttribute?.('role')))return;
       locateNote(extracted.annotations[0]);
      };
     }
     const thumbnails=make('div','comment-attachment-thumbnails');
     for(const attachment of extracted.attachments){
      const url=contentApi.safeUrl(attachment.url);if(!url)continue;
      const link=make('a','chat-attachment-link comment-attachment-thumbnail');
      const label='Open screenshot · '+attachment.width+' × '+attachment.height;
      link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.title=label;link.setAttribute('aria-label',label);
      const image=make('img');image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';
      const fallback=make('span','comment-attachment-fallback','Open screenshot');fallback.hidden=true;
      image.onerror=()=>{image.hidden=true;fallback.hidden=false;};
      composeApi.bindImageViewer(d,image,link);
      image.src=url;append(link,image,fallback);thumbnails.append(link);
     }
     if(thumbnails.children.length)body.append(thumbnails);
     const actions=[...sourceActions];
     if(!row.root&&row.canReply&&thread.capabilities?.reply)actions.push(button(thread.capabilities?.replyMode==='quoted'?'Quote reply':'Reply',()=>{closeMessageMenus();if(sending||saving||stateChanging)return;const state=currentDraft();state.text=input.value;state.action='reply';state.reply=row;state.mutation=state.fingerprint=null;syncComposer();input.focus();},'chat-reply-action'));
     if(!row.root&&row.canEdit&&thread.capabilities?.edit)actions.push(button('Edit',()=>{closeMessageMenus();if(sending||saving||stateChanging)return;const state=currentDraft();state.text=input.value;if(state.text.trim()&&!h.confirm?.('Replace the current draft with this message for editing?'))return;state.priorDraft={text:state.text,annotation:state.annotation,capture:state.capture,scopeSnapshot:state.scopeSnapshot,severity:state.severity,reviewState:state.reviewState,includeSelection:state.includeSelection};const original=contentApi.splitMessageSeverity(displayBody(row.body));state.text=original.text+row.body.slice(displayBody(row.body).length);const parsed=contentApi.content(row.body,{comments});state.editHasAnnotation=parsed.annotations.length>0;state.editCommit=original.commit;state.severity=parsed.severities[0]||original.severity;state.action='edit';state.reply=row;state.annotation=state.capture=null;state.mutation=state.fingerprint=null;syncComposer();input.focus();},'chat-edit-action'));
     const menu=messageMenu(row.author,row.url,actions);if(menu)byline.append(menu);
    }
   for(const menu of messageMenus)if(!menu.messageKey){menu.messageKey=(row.root?'root:':'message:')+row.id+':'+(row.updatedAt||row.createdAt||'');if(expanded.has(menu.messageKey)){menu.open=true;menu.children[0].setAttribute('aria-expanded','true');}}
    article.messageKey=(row.root?'root:':'message:')+row.id;article.messageUrl=contentApi.safeUrl(row.url);append(article,avatar,body);list.append(article);
   }
   scopeHint.textContent=thread.warnings?.some(warning=>/truncat|pagination|incomplete|omitted|missing|not included/i.test(warning))?'Comments at this marker · provider history is incomplete':'Comments at this marker';
   if(!visible.length)list.append(make('p','chat-empty',selected?'No comments are linked to this marker.':'No messages match these filters.'));for(const menu of messageMenus)if(focused.has(menu.messageKey)){const nodes=[menu.children[0],...menu.children[1].children],active=nodes.find(node=>node.className===focused.get(menu.messageKey));(active||menu.children[0]).focus({preventScroll:true});}
   if((nearBottom||!old)&&!query){list.scrollTop=list.scrollHeight;newCount=0;}else{list.scrollTop=scroll;const retained=anchor&&[...list.children].find(node=>node.messageKey===anchor.messageKey);if(retained&&!query)list.scrollTop+=retained.getBoundingClientRect().top-list.getBoundingClientRect().top-anchorOffset;}updateJump();
  }
  function render(value,nextFilters={}){if(disposed||!value||!['issue','discussion'].includes(value.kind)||!Number.isSafeInteger(value.number)||value.number<1)return;
   if(key&&currentDraft())currentDraft().text=input.value;const nextKey=value.kind+':'+value.number,switching=nextKey!==key;
   if(!drafts.has(nextKey)&&drafts.size>=10){const victim=[...drafts.keys()].find(id=>!dirty(drafts.get(id)));if(victim){drafts.delete(victim);seen.delete(victim);}else{message('Ten conversations have unsaved drafts. Save or discard one before opening another conversation.',true);return false;}}
   if(switching){closeMentions();closeMenus();readTicket++;refresh.disabled=false;newCount=0;autoFailures=0;highlightAuthors=new Set();message('');}
   const previousCapabilities=thread?.capabilities;
   if(switching||JSON.stringify(filters.anchor)!==JSON.stringify(nextFilters.anchor))visibleLimit=100;
   if(switching||filters.state!==nextFilters.state)messageFilter.value=nextFilters.state||'all';
   const fixedIssue=options.isFixedIssue?.()===true;
   back.hidden=fixedIssue||!options.onBack;
   browseIssues.hidden=!fixedIssue||typeof options.onBrowseIssues!=='function';
   useReviewIssue.hidden=fixedIssue||value.kind!=='issue'||Boolean(value.isPullRequest)||typeof options.onUseReviewIssue!=='function';
   key=nextKey;thread=mergeAccepted(value);filters=nextFilters;restoreOutbox();markerScope.hidden=scopeHint.hidden=!filters.anchor;showAll.hidden=typeof options.onShowAll!=='function';if(!drafts.has(key))drafts.set(key,blank());
   try{const url=new URL(value.url),scope=options.getScope(),origin=options.provider==='gitlab'?scope.host:'https://github.com';providerLink.hidden=url.origin!==origin||url.protocol!=='https:'||!!url.username||!!url.password;if(!providerLink.hidden)providerLink.href=url.href;}catch{providerLink.hidden=true;providerLink.removeAttribute('href');}
   title.textContent=String(thread.title||'Conversation').slice(0,1024);title.title=title.textContent;threadIdentifier.textContent=(thread.kind==='discussion'?'Discussion':'Issue')+' #'+thread.number;meta.textContent=(options.provider==='gitlab'?'GitLab':'GitHub')+' · '+(thread.kind==='discussion'?'Discussion':'Issue')+' #'+thread.number+' · '+(thread.state||'open');drawMessages();
   if(switching||options.defaultDrawingAnchor||['create','reply','edit','replyMode'].some(name=>previousCapabilities?.[name]!==thread.capabilities?.[name]))syncComposer();else syncThreadState();
   if(switching)scheduleAuto();return true;
  }
  input.oninput=()=>{changed();suggest();};input.onpaste=paste;mentionSource.onchange=()=>{mentionOptions.open=false;input.focus();suggest();};
  input.onkeydown=event=>{
   if(event.isComposing||event.keyCode===229)return;
   if(event.key==='Escape'){if(!mentionList.hidden){closeMentions();event.preventDefault();event.stopPropagation?.();}return;}
   if(!mentionList.hidden&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&['ArrowDown','ArrowUp','Enter','Tab'].includes(event.key)){
    if(event.key==='Tab'&&mentionActive<0)return;event.preventDefault();
    if(event.key==='Enter'||event.key==='Tab'){selectMention(Math.max(0,mentionActive));return;}
    mentionActive=mentionActive<0?(event.key==='ArrowUp'?mentionRows.length-1:0):(mentionActive+(event.key==='ArrowDown'?1:-1)+mentionRows.length)%mentionRows.length;
    [...mentionList.children].forEach((row,index)=>row.setAttribute('aria-selected',String(index===mentionActive)));const active=mentionList.children[mentionActive];input.setAttribute('aria-activedescendant',active.id);active.scrollIntoView?.({block:'nearest'});return;
   }
   if(event.key==='Enter'&&!event.shiftKey&&!event.altKey&&(event.ctrlKey||event.metaKey||options.enterToSend===true)){event.preventDefault();sendOptions.open=false;sendMessage();}
  };
  severity.onchange=()=>{const state=currentDraft();if(!state)return;state.severity=severity.value;if(state.annotation)state.annotation={...state.annotation,severity:state.severity};changed();syncComposer();};
  stateSelect.onchange=()=>{const state=currentDraft();if(!state)return;state.reviewState=stateSelect.value;changed();syncComposer();};
  messageFilter.onchange=drawMessages;find.oninput=drawMessages;list.onscroll=()=>{if(list.scrollHeight-list.scrollTop-list.clientHeight<80){newCount=0;updateJump();}};
  const outside=event=>{if(!sendControl.contains(event.target))sendOptions.open=false;if(!mentionOptions.contains(event.target))mentionOptions.open=false;if(!mentionList.contains(event.target)&&event.target!==input&&!mentionSource.contains(event.target))closeMentions();if(!optionsMenu.contains(event.target)&&!optionsToggle.contains(event.target))closeOptions();for(const menu of messageMenus)if(!menu.contains(event.target)){menu.open=false;menu.children[0].setAttribute('aria-expanded','false');}};d.addEventListener('pointerdown',outside);
  const escape=event=>{if(event.key!=='Escape')return;if(sendOptions.open){sendOptions.open=false;sendSummary.focus?.();event.preventDefault();event.stopPropagation?.();return;}if(!mentionList.hidden){closeMentions();event.preventDefault();event.stopPropagation?.();return;}if(mentionOptions.open){mentionOptions.open=false;mentionToggle.focus?.();event.preventDefault();event.stopPropagation?.();return;}const hadMenu=closeMenus(),hadSearch=!find.hidden,hadFormat=!formatTools.hidden;if(hadFormat){formatTools.hidden=true;formatToggle.setAttribute('aria-expanded','false');}if(hadSearch){find.hidden=true;find.value='';searchToggle.setAttribute('aria-expanded','false');drawMessages();}if(hadMenu||hadSearch||hadFormat){event.preventDefault();event.stopPropagation?.();input.focus();}};d.addEventListener('keydown',escape,true);
  function replyToAnnotation(note){
   const source=note.github, state=currentDraft();
   if(disposed||!state||sending||saving||stateChanging)throw Error('The reply composer is unavailable.');
   const invalidLocalAnchor=options.workspaceProvider&&note.anchor.repository==='local/workspace'&&(note.anchor.provider!==undefined||note.anchor.host!==undefined);
   if(options.provider!=='gitlab'||invalidLocalAnchor||thread.kind!=='issue'||source?.number!==thread.number||scopeIdentity(note.anchor)!==scopeIdentity())throw Error('The drawing or issue changed. Open the annotation again.');
   const row=thread.comments.find(item=>item.url===source.url&&item.url===thread.url+'#note_'+item.id);
   if(!row||!row.canReply||options.isBlocked?.(row.author))throw Error('The selected GitLab note is unavailable in this issue.');
   if(!thread.capabilities?.reply)throw Error('Connect a GitLab review account with permission to reply.');
   state.text=input.value;
   if(dirty(state)||state.action!=='create')throw Error('Save or discard the current chat draft before replying to this annotation.');
   const annotation=comments.validateComment({id:mutationId(),createdAt:new Date().toISOString(),text:'Drawing context',threadType:'issue',anchor:note.anchor});
   Object.assign(state,blank(),{action:'reply',reply:row,annotation,severity:annotation.severity});
   syncComposer();input.focus();
  }
  function attachAnchor(anchor){
   const state=currentDraft();
   if(disposed||!thread||!state||sending||saving||stateChanging||!anchor)return false;
   const annotation=comments.validateComment({id:mutationId(),createdAt:new Date().toISOString(),text:'Drawing context',threadType:thread.kind||'issue',anchor});
   state.annotation=annotation;
   state.severity=state.severity||annotation.severity||'info';
   syncComposer();input.focus();
   return true;
  }
  function focusMessage(url){if(disposed)return false;const target=contentApi.safeUrl(url);if(!target)return false;const matches=[...list.children].filter(node=>node.messageUrl===target);if(matches.length!==1)return false;const card=matches[0];card.tabIndex=-1;card.scrollIntoView?.({block:'center'});card.focus({preventScroll:true});return true;}
  return{render,closeMenus,focusMessage,replyToAnnotation,attachAnchor,setBrowserSession(next,nextStateHandler){browserSessionMode=Boolean(next);if(arguments.length>1)threadStateHandler=nextStateHandler;rebuildMentionSources();if(thread)syncComposer();},setHighlightedAuthor(login){highlightAuthors.clear();if(login)highlightAuthors.add(login);lastMessageRender=null;if(thread)drawMessages();},hasDraft(){if(key&&currentDraft())currentDraft().text=input.value;return[...drafts.values()].some(dirty);},draft(){const state=currentDraft();if(!state)return null;state.text=input.value;return{text:state.text,action:state.action,replyTo:state.reply?.id,annotation:state.annotation,capture:state.capture,thread:thread?{kind:thread.kind,number:thread.number}:null};},saveDraft,focus(){input.focus();},discard(all=false){if(all){for(const value of drafts.values())releaseCapturePreview(value);drafts.clear();}else releaseCapturePreview(currentDraft());if(key)drafts.set(key,blank());closeMentions();syncComposer();message('Draft discarded.');},dispose(){disposed=true;for(const item of outbox.values())item.done?.();optionsMenu.remove();h.removeEventListener?.("resize",repositionMenus);h.visualViewport?.removeEventListener?.("resize",repositionMenus);readTicket++;stopAuto();closeMentions();d.removeEventListener('pointerdown',outside);d.removeEventListener('visibilitychange',visibilityChanged);h.removeEventListener?.('online',online);d.removeEventListener('keydown',escape,true);for(const value of drafts.values())releaseCapturePreview(value);drafts.clear();seen.clear();acceptedRows.clear();shell.remove();}};
 }
 const api={mount};root.KiCadChatPanel=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
