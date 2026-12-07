/* Source-bound project search and imported KiCad rule-check navigation. */
((root)=>{
  'use strict';
  function arrowGeometry(start,end){
    const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);if(!Number.isFinite(length)||length<1)return null;
    const ux=dx/length,uy=dy/length,size=Math.min(9,length/2),wing=size*.55,bx=end.x-ux*size,by=end.y-uy*size;
    return {shaft:{x1:start.x,y1:start.y,x2:end.x,y2:end.y},head:`M ${bx-uy*wing} ${by+ux*wing} L ${end.x} ${end.y} L ${bx+uy*wing} ${by-ux*wing}`};
  }
  function notePlacement(point,width,height,obstacles){
    if(![point?.x,point?.y,width,height].every(Number.isFinite)||width<100||height<100)return null;
    const w=Math.min(260,width-24),h=Math.min(144,(height-48)/2),clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
    const rightX=clamp(point.x+28,12,width-w-12),leftX=clamp(point.x-w-28,12,width-w-12);
    const aboveY=clamp(point.y-h-24,12,height-h-12),belowY=clamp(point.y+24,12,height-h-12);
    const prefRight=point.x<width/2,prefAbove=point.y>=h+24;
    const xs=prefRight?[rightX,leftX]:[leftX,rightX],ys=prefAbove?[aboveY,belowY]:[belowY,aboveY];
    if(!Array.isArray(obstacles)||!obstacles.length)return {x:xs[0],y:ys[0],width:w,maxHeight:h};
    let best=null,bestHits=Infinity;
    for(const y of ys)for(const x of xs){
      let hits=0;
      for(const o of obstacles){
        if(o.x>=x-16&&o.x<=x+w+16&&o.y>=y-16&&o.y<=y+h+16)hits++;
      }
      if(hits<bestHits){bestHits=hits;best={x,y,width:w,maxHeight:h};if(hits===0)return best;}
    }
    return best||{x:xs[0],y:ys[0],width:w,maxHeight:h};
  }
  function severityRank(severity){
    return severity==='error'?3:severity==='warning'?2:severity==='info'?1:0;
  }
  function severityColor(severity,excluded){
    if(excluded)return '#8796a6';
    if(severity==='error')return '#ee5959';
    if(severity==='info')return '#4c9be8';
    return '#d78a16';
  }
  function mount(options){
    const $=id=>document.getElementById(id),make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
    const button=(text,fn)=>{const n=make('button',text);n.type='button';n.onclick=fn;return n;};
    const searchHelp=$('projectSearch')?.parentElement?.querySelector?.('.search-help');
    if(searchHelp){const hint=make('p','Patterns: ref:glob:R* or ref:regex:^R[0-9]+$ . Glob * matches any sequence, ? one character, over the whole field. Regex supports literals, character classes, . , ^ $ and single-atom * + ?; use query OR for alternatives. Matching ignores case. Pattern limits produce an explicit error.');hint.className='hint';searchHelp.append(hint);}
    let noteDismissed=false;let index=null,indexObjects=null,indexNets=null,queryResults=[],reports=[],selectedFinding=null,selectedItem=0,disposed=false,reportEpoch=0,identityObjects=null,classSettings=null,identities=new Map();
    let reportsVersion=0,cachedFindingsKey='',cachedFindings=[],cachedMarkersKey='',cachedMarkers=[];
    const status=(text)=>{$('projectSearchStatus').textContent=text;};
    const currentObjects=()=>options.getObjects();
    function buildIndex(objects,nets,classes=null,sheets=[]){
      const networkObjects=nets.map(net=>{
        const label=root.KiCadNetModel?.displayName?.(net)||net.displayName||net.name;
        return {id:net.id,path:net.path,kind:'net',label,position:net.members.find(m=>m.position)?.position,properties:{Net:label},netName:net.name};
      });
      const indexNets=nets.map(net=>({...net,objectIds:[...(net.objectIds||[]),net.id]}));
      const busObjects=KiCadProjectSearch.extractBuses?KiCadProjectSearch.extractBuses(objects,nets):[];
      const varObjects=KiCadProjectSearch.extractTextVariables?KiCadProjectSearch.extractTextVariables(objects):[];
      const classObjects=[];
      if(classes){const groups=new Map();for(const net of nets)for(const name of KiCadProjectSearch.netClasses(net.name,classes)){const key=JSON.stringify([net.path,name]);if(!groups.has(key))groups.set(key,{path:net.path,name,nets:[]});groups.get(key).nets.push(net);}for(const group of groups.values()){const id=`${group.path}/class:${group.name}`;classObjects.push({id,path:group.path,kind:'netclass',label:group.name,className:group.name,properties:{Class:group.name,Net:group.nets.map(n=>n.name).join(' ')}});for(const net of indexNets)if(group.nets.some(n=>n.id===net.id))net.objectIds.push(id);}}
      return KiCadProjectSearch.createIndex([...objects,...networkObjects,...busObjects,...varObjects,...classObjects],{nets:indexNets,netClasses:classes,sheets});
    }
    function renderSearch(){
      const objects=currentObjects(),nets=options.getNets();
      if(!index||indexObjects!==objects||indexNets!==nets){index=buildIndex(objects,nets,classSettings);indexObjects=objects;indexNets=nets;}
      const result=KiCadProjectSearch.search(index,$('projectSearch').value,{limit:200});queryResults=result.results;
      const frag=document.createDocumentFragment?document.createDocumentFragment():null;
      $('projectResults').replaceChildren();$('projectSearchCount').textContent=result.error?result.error:`${result.total} matches${result.truncated?' (first 200 shown)':''}`;
      for(const match of queryResults){const object=match.object,row=button('',event=>options.selectSearchObject(object,Boolean($('multiHighlight').checked),event));row.className='object-row search-result';
        row.setAttribute('aria-pressed',String(options.isHighlighted?.(object)||false));
        const head=make('span');head.className='search-result-head';
        const title=make('strong',object.label||object.reference||object.kind);
        const badge=make('span',object.kind);badge.className='search-kind-pill';badge.setAttribute('data-kind',object.kind);
        head.append(title,badge);
        const pathNote=make('small',`${object.kind} · ${object.path}`);pathNote.className='search-result-path';
        const snippetText=(match.snippets||[]).map(s=>typeof s==='string'?s:`${s.field}: ${s.text}`).join(' · ').slice(0,240);
        row.append(head,pathNote);
        if(snippetText){const snip=make('small',snippetText);snip.className='search-result-snippet';row.append(snip);}
        (frag||$('projectResults')).append(row);
      }
      if(frag)$('projectResults').append(frag);
      $('projectIndexWarnings').textContent=(result.warnings||[]).join(' ');
      options.onSearchResults?.(result,$('projectSearch').value);return result;
    }
    function identityIndex(){const current=currentObjects();if(identityObjects===current)return identities;identityObjects=current;identities=new Map();for(const object of current){if(!object.uuid)continue;let entries=identities.get(object.uuid);if(!entries){entries=new Map();identities.set(object.uuid,entries);}const key=JSON.stringify([object.path,object.id]);if(!entries.has(key))entries.set(key,object);}return identities;}
    function resolveItem(finding,item){
      // Report UUIDs are file scoped; repeated matches never select a guessed sheet.
      if(item.uuid){const entries=identityIndex().get(item.uuid);if(entries?.size>1)return {file:null,position:item.position};if(entries?.size===1){const object=entries.values().next().value;return {file:object.path,position:item.position||object.position,object};}}
      return {file:item.file||finding.file,position:item.position};
    }
    const showSeverity={error:true,warning:true,info:true};
    const severityPills=new Map();
    function invalidateMarkerCache(){cachedFindingsKey='';cachedMarkersKey='';}
    function visibleFindings(){
      const query=$('ruleSearch').value.toLowerCase(),severity=$('ruleSeverity').value,excluded=Boolean($('showExcludedRules').checked);
      const key=JSON.stringify([reportsVersion,query,severity,excluded,showSeverity.error,showSeverity.warning,showSeverity.info]);
      if(key===cachedFindingsKey)return cachedFindings;
      cachedFindingsKey=key;
      cachedFindings=reports.flatMap(r=>r.findings).filter(f=>showSeverity[f.severity]!==false&&(severity==='all'||f.severity===severity)&&(excluded||!f.excluded)&&(!query||`${f.description} ${f.type} ${f.sheetPath||''}`.toLowerCase().includes(query)));
      return cachedFindings;
    }
    function resolvedMarkersForFile(file){
      const objects=currentObjects();
      const findings=visibleFindings();
      const key=cachedFindingsKey+'|'+file+'|'+(objects?.length||0);
      if(key===cachedMarkersKey)return cachedMarkers;
      cachedMarkersKey=key;
      const list=[];
      for(const finding of findings){
        const items=finding.items||[];
        const limit=Math.min(items.length,20);
        for(let i=0;i<limit;i++){
          const item=items[i],target=resolveItem(finding,item);
          if(target.file!==file||!target.position)continue;
          list.push({finding,item,itemIndex:i,position:target.position,severity:finding.severity,excluded:Boolean(finding.excluded),rank:severityRank(finding.severity)});
          if(list.length>=1200)break;
        }
        if(list.length>=1200)break;
      }
      cachedMarkers=list;
      return cachedMarkers;
    }
    function updateSeverityPills(){
      const all=reports.flatMap(r=>r.findings).filter(f=>$('showExcludedRules').checked||!f.excluded);
      const counts={all:all.length,error:0,warning:0,info:0};
      for(const f of all){if(f.severity==='error')counts.error++;else if(f.severity==='warning')counts.warning++;else if(f.severity==='info')counts.info++;}
      const current=$('ruleSeverity').value;
      for(const [sev,btn]of severityPills){
        const label=sev==='all'?'All':sev==='error'?'Errors':sev==='warning'?'Warnings':'Info';
        btn.textContent=counts[sev]?`${label} (${counts[sev]})`:label;
        const pressed=sev==='all'?(current==='all'&&showSeverity.error&&showSeverity.warning&&showSeverity.info):(current===sev);
        btn.setAttribute('aria-pressed',String(pressed));
        btn.hidden=sev==='info'&&counts.info===0&&current!=='info';
      }
    }
    function locateFinding(finding,itemIndex=0){
      selectedFinding=finding;selectedItem=itemIndex;noteDismissed=false;const item=finding.items[itemIndex],target=item&&resolveItem(finding,item);
      if(!target?.file||!target.position){$('ruleStatus').textContent='This item has no resolved drawing location. Associate the report sheet with an open drawing to resolve its saved UUID.';options.redraw();renderRules();return;}
      if(options.locateRule(target)===false){$('ruleStatus').textContent='Cannot jump: open the matching loaded drawing in 2D.';options.redraw();renderRules();return;}$('ruleStatus').textContent=`${finding.type} · ${target.file} · ${target.position.x.toFixed(3)}, ${target.position.y.toFixed(3)} mm`;renderRules();options.redraw();
    }
    function renderRules(){
      updateSeverityPills();
      const list=$('ruleResults');list.replaceChildren();const findings=visibleFindings();$('ruleCount').textContent=`${findings.length} saved findings${findings.length>200?' · first 200 listed':''}`;
      const frag=document.createDocumentFragment?document.createDocumentFragment():null;
      options.onRuleSummaryChange?.({reportCount:reports.length,visibleCount:findings.length,totalCount:reports.reduce((n,r)=>n+r.findings.length,0)});
      for(const finding of findings.slice(0,200)){
        const isSelected=selectedFinding===finding;
        const section=make('section');section.className='rule-finding'+(isSelected?' selected':'');section.setAttribute('data-severity',finding.severity);
        const row=button(`${finding.severity.toUpperCase()} · ${finding.type}`,()=>locateFinding(finding));row.className='rule-title';
        const desc=make('p',finding.description);desc.className='rule-desc';
        const meta=make('small',`${finding.kind.toUpperCase()} · ${finding.file||finding.sheetPath||'unassociated sheet'}${finding.excluded?' · excluded':''}${finding.items.length>1?` · ${finding.items.length} items`:''}`);meta.className='rule-meta';
        section.append(row,desc,meta);
        if(finding.comment){const noteP=make('p','Note: '+finding.comment);noteP.className='rule-comment';section.append(noteP);}
        const itemsToShow=isSelected?finding.items.slice(0,20):finding.items.slice(0,2);
        for(const [i,item]of itemsToShow.entries()){const target=resolveItem(finding,item),action=button(`${i+1}. ${item.description||'Affected item'}${target.file&&target.position?'':' · location unresolved'}`,()=>locateFinding(finding,i));action.className='rule-item'+(isSelected&&selectedItem===i?' active-item':'');section.append(action);}
        if(finding.items.length>itemsToShow.length){
          const more=button(`Show all ${finding.items.length} affected items`,()=>locateFinding(finding,0));more.className='rule-more-items';section.append(more);
        }
        (frag||list).append(section);
      }
      if(frag)list.append(frag);
    }
    function renderSheetMappings(){
      $('reportSheetMappings').replaceChildren();
      for(const report of reports)for(const sheet of report.sheets||[]){const label=make('label',`Associate ERC ${sheet.path} (${report.metadata.reportPath})`),select=make('select');select.setAttribute('aria-label',`Drawing for ERC sheet ${sheet.path}`);const empty=make('option','Unassociated');empty.value='';select.append(empty);
        for(const file of options.getFiles().filter(f=>/\.kicad_sch$/i.test(f.path))){const option=make('option',file.path);option.value=file.path;select.append(option);}select.value=sheet.file||'';
        select.onchange=()=>{sheet.file=select.value||null;for(const finding of report.findings.filter(f=>f.sheetUuidPath===sheet.uuidPath)){finding.file=sheet.file;for(const item of finding.items)item.file=sheet.file;}reportsVersion++;invalidateMarkerCache();renderRules();options.redraw();};label.append(select);$('reportSheetMappings').append(label);
      }
    }
    function updateAssociations(){const value=$('ruleDrawing').value;$('ruleDrawing').replaceChildren();for(const file of options.getFiles()){const n=make('option',file.path);n.value=file.path;$('ruleDrawing').append(n);}if(options.getFiles().some(f=>f.path===value))$('ruleDrawing').value=value;else $('ruleDrawing').value=options.currentFile();renderSheetMappings();}
    $('projectSearch').oninput=renderSearch;
    $('highlightSearchResults').onclick=()=>{options.highlightSearchObjects(queryResults.map(r=>r.object),$('multiHighlight').checked);renderSearch();};
    $('multiHighlight').onchange=()=>options.setMultiHighlight?.($('multiHighlight').checked);
    $('importNetClasses').onclick=()=>$('netClassFile').click();
    $('netClassFile').onchange=async()=>{const file=$('netClassFile').files?.[0];if(!file)return;try{if(file.size>1024*1024)throw new Error('Project settings exceed 1 MiB.');const classes=KiCadProjectSearch.parseNetClasses(await file.text());classSettings=classes;index=null;options.setNetClasses?.(classes);status(`Imported net classes from ${file.name}`);renderSearch();}catch(error){status(error.message);}finally{$('netClassFile').value='';}};
    $('importRuleReport').onclick=()=>$('ruleReportFile').click();
    function addReport(text,name,{file,automatic=false,revision=options.ref}={}){
      if(reports.length>=4)throw new Error('At most four reports per review session; clear reports first.');
      const report=KiCadRuleReports.parse(text,{file:file===undefined?$('ruleDrawing').value:file,reportPath:name,revision});if(automatic&&reports.some(r=>r.metadata.reportPath===name))return false;reports.push(report);reportsVersion++;invalidateMarkerCache();selectedFinding=null;
      $('ruleProvenance').textContent=reports.map(r=>`${r.metadata.source} · ${r.metadata.date||'date unknown'} · KiCad ${r.metadata.kicadVersion||'unknown'} · imported ${r.metadata.reportPath}`).join(' | ')+'. Report revision is unverified; no ERC/DRC is run in the browser.';
      const sourcesBox=$('ruleReportSources');if(sourcesBox&&sourcesBox.open)sourcesBox.open=false;
      $('ruleStatus').textContent=report.warnings.join(' ');renderSheetMappings();renderRules();options.onRuleReportLoaded?.({automatic,report});options.redraw();return true;
    }
    let discovery=null,discoveryDone=false;
    const discover=button('Find saved ERC/DRC reports',()=>discoverReports({force:true}));discover.id='discoverRuleReports';discover.setAttribute('aria-label','Find saved ERC and DRC reports');$('loadRepoReport').parentElement?.append(discover);
    async function discoverReports({force=false}={}){
      if(disposed)return {loaded:0};if(discovery)return discovery;if(discoveryDone&&!force)return {loaded:0,cached:true};
      const ticket=reportEpoch;discover.disabled=true;
      discovery=(async()=>{let loaded=0,checked=0;const warnings=[];
       try{
        const inventory=await options.request('project-inventory',{repository:options.repository,ref:options.ref,file:options.rootFile});if(disposed||ticket!==reportEpoch)return {loaded:0};
        const entries=inventory?.files;if(!Array.isArray(entries))throw Error('The project inventory did not provide saved report paths.');
        const complete=entries.length<=20000&&inventory.truncated!==true&&!(inventory.warnings||[]).some(w=>/truncat|incomplete|first \d+/i.test(String(w)));if(!complete)warnings.push('Project inventory is incomplete; filename-only and absolute-path source associations are disabled.');
        const kind=/\.kicad_pcb$/i.test(options.rootFile)?'drc':'erc',paths=KiCadRuleReports.reportCandidates(entries,{kind}),revision=inventory.snapshotRef||options.ref;
        const pendingPaths=paths.filter(p=>!reports.some(r=>r.metadata.reportPath===p));
        let cursor=0;
        while(cursor<pendingPaths.length&&!disposed&&ticket===reportEpoch&&reports.length<4){
         const remaining=4-reports.length;
         const batch=pendingPaths.slice(cursor,cursor+Math.min(4,remaining));
         cursor+=batch.length;
         const results=await Promise.all(batch.map(async path=>{
          try{return {path,result:await options.request('rule-report',{repository:options.repository,ref:revision,file:options.rootFile,reportPath:path})};}
          catch(error){return {path,error};}
         }));
         for(const entry of results){
          if(disposed||ticket!==reportEpoch||reports.length>=4)break;
          checked++;
          if(entry.error){warnings.push(entry.path+': '+entry.error.message);continue;}
          try{
           if(entry.result?.path!==entry.path)throw Error('Report transport returned another source path.');
           const parsed=KiCadRuleReports.parse(entry.result.content,{kind,reportPath:entry.path,revision}),file=KiCadRuleReports.associateSource(parsed,entries,{complete});
           if(!file)throw Error('Source drawing is missing, unrelated or ambiguous.');
           if(addReport(entry.result.content,entry.path,{file,automatic:true,revision}))loaded++;
          }catch(error){warnings.push(entry.path+': '+error.message);}
         }
        }
        if(disposed||ticket!==reportEpoch)return {loaded,cancelled:true};
        discoveryDone=true;$('ruleStatus').textContent=`Loaded ${loaded} saved ${kind.toUpperCase()} report(s); inspected ${checked} candidate(s). `+warnings.slice(0,4).join(' ')+(warnings.length>4?' More candidates were rejected.':'')+(paths.length===12?' Discovery is limited to 12 candidates.':'');
        return {loaded,checked,warnings};
       }catch(error){if(!disposed)$('ruleStatus').textContent='Saved report discovery unavailable: '+error.message;return {loaded,checked,warnings:[error.message]};}
      })().finally(()=>{discovery=null;if(!disposed)discover.disabled=false;});return discovery;
    }
    $('ruleReportFile').onchange=async()=>{const file=$('ruleReportFile').files?.[0];if(!file)return;const ticket=reportEpoch;try{if(file.size>KiCadRuleReports.MAX_BYTES)throw new Error('Rule report exceeds 5 MiB.');const text=await file.text();if(!disposed&&ticket===reportEpoch)addReport(text,file.name);}catch(error){if(!disposed&&ticket===reportEpoch)$('ruleStatus').textContent=error.message;}finally{if(!disposed)$('ruleReportFile').value='';}};
    $('loadRepoReport').onclick=async()=>{const ticket=++reportEpoch,path=$('repoReportPath').value.trim();$('loadRepoReport').disabled=true;$('ruleStatus').textContent='Loading saved repository report…';try{const result=await options.request('rule-report',{repository:options.repository,ref:options.ref,file:options.rootFile,reportPath:path});if(disposed||ticket!==reportEpoch)return;if(result?.path!==path)throw Error('Report transport returned another source path.');addReport(result.content,path);}catch(error){if(!disposed&&ticket===reportEpoch)$('ruleStatus').textContent=error.message;}finally{if(!disposed)$('loadRepoReport').disabled=false;}};
    for(const id of ['ruleSearch','ruleSeverity','showExcludedRules'])$(id).oninput=()=>{invalidateMarkerCache();renderRules();options.redraw();};
    // Add compact Comments-style severity filter pills above the findings list
    const ruleFiltersHost=$('showRuleMarkers')?.parentElement?.parentElement;
    if(ruleFiltersHost){
      const pillBar=make('div');pillBar.className='rule-severity-pills';pillBar.setAttribute('role','group');pillBar.setAttribute('aria-label','Filter by severity');
      const infoOption=$('ruleSeverity')?.querySelector?.('option[value="info"]');
      if($('ruleSeverity')&&!infoOption){const opt=make('option','Info');opt.value='info';$('ruleSeverity').append(opt);}
      for(const sev of ['all','error','warning','info']){
        const pill=button(sev==='all'?'All':sev[0].toUpperCase()+sev.slice(1),()=>{
          $('ruleSeverity').value=sev;
          showSeverity.error=true;showSeverity.warning=true;showSeverity.info=true;
          if($('showRuleErrors'))$('showRuleErrors').checked=true;
          if($('showRuleWarnings'))$('showRuleWarnings').checked=true;
          invalidateMarkerCache();renderRules();options.redraw();
        });
        pill.className='rule-sev-pill';pill.setAttribute('data-severity',sev);pill.setAttribute('aria-pressed',String(sev==='all'));
        severityPills.set(sev,pill);pillBar.append(pill);
      }
      ruleFiltersHost.prepend?.(pillBar);
    }
    const noteLabel=make('label'),noteToggle=make('input');noteLabel.className='check rule-chip-toggle';noteToggle.id='showRuleNotes';noteToggle.type='checkbox';noteToggle.checked=true;noteLabel.append(noteToggle,make('span','Show selected finding note'));ruleFiltersHost?.append(noteLabel);
    noteToggle.onchange=()=>{noteDismissed=false;options.redraw();};
    for(const severity of ['error','warning']){const label=make('label'),toggle=make('input');label.className='check rule-chip-toggle';toggle.type='checkbox';toggle.checked=true;toggle.id='showRule'+(severity==='error'?'Errors':'Warnings');toggle.setAttribute('aria-label','Show saved '+severity+' findings');toggle.onchange=()=>{showSeverity[severity]=toggle.checked;invalidateMarkerCache();renderRules();options.redraw();};label.append(toggle,make('span',severity==='error'?'Errors':'Warnings'));ruleFiltersHost?.append(label);}
    $('showRuleMarkers').onchange=()=>options.redraw();
    for(const [id,step]of [['previousRule',-1],['nextRule',1]])$(id).onclick=()=>{const list=visibleFindings();if(!list.length)return;const at=list.indexOf(selectedFinding),next=at<0?(step>0?0:list.length-1):(at+step+list.length)%list.length;locateFinding(list[next]);};
    for(const [id,step]of [['previousRuleItem',-1],['nextRuleItem',1]])$(id).onclick=()=>{if(!selectedFinding?.items.length)return;locateFinding(selectedFinding,(selectedItem+step+selectedFinding.items.length)%selectedFinding.items.length);};
    $('clearRuleReports').onclick=()=>{reportEpoch++;reportsVersion++;invalidateMarkerCache();discoveryDone=true;reports=[];selectedFinding=null;renderSheetMappings();$('ruleStatus').textContent='Reports cleared.';$('ruleProvenance').textContent='Import a saved KiCad JSON ERC or DRC report. Reports may be stale; source files remain unchanged.';const sourcesBox=$('ruleReportSources');if(sourcesBox)sourcesBox.open=true;renderRules();options.redraw();};
    function draw(overlay,pins,screen,svg){
      if(!$('showRuleMarkers').checked||options.is3D())return;
      const host=$('drawingHost').getBoundingClientRect();
      if(!host.width||!host.height)return;
      const file=options.currentFile();
      const markers=resolvedMarkersForFile(file);
      if(!markers.length)return;
      const pad=18,shouldCluster=markers.length>24,cellSize=20;
      const cells=new Map();
      let activeEntry=null,seq=0;
      const activeBeyondCap=Boolean(selectedFinding&&selectedItem>=20);
      for(const entry of markers){
        const isActive=selectedFinding===entry.finding&&selectedItem===entry.itemIndex;
        if(!isActive&&activeBeyondCap&&entry.finding===selectedFinding&&entry.itemIndex>=19)continue;
        const point=screen(entry.position);
        if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))continue;
        if(isActive){activeEntry={...entry,point};continue;}
        // Viewport culling: do not pile off-screen markers along viewport edges!
        if(point.x<-pad||point.x>host.width+pad||point.y<-pad||point.y>host.height+pad)continue;
        const cellKey=shouldCluster?(Math.floor(point.x/cellSize)+','+Math.floor(point.y/cellSize)):String(seq++);
        let cluster=cells.get(cellKey);
        if(!cluster){
          if(cells.size>=180)continue;
          cluster={x:point.x,y:point.y,entries:[entry],top:entry};
          cells.set(cellKey,cluster);
        }else{
          cluster.entries.push(entry);
          if(entry.rank>cluster.top.rank)cluster.top=entry;
        }
      }
      if(!activeEntry&&selectedFinding&&visibleFindings().includes(selectedFinding)){
        const item=selectedFinding.items?.[selectedItem],target=item&&resolveItem(selectedFinding,item);
        if(target?.file===file&&target.position){
          const point=screen(target.position);
          if(point&&Number.isFinite(point.x)&&Number.isFinite(point.y))activeEntry={finding:selectedFinding,item,itemIndex:selectedItem,position:target.position,severity:selectedFinding.severity,excluded:Boolean(selectedFinding.excluded),rank:severityRank(selectedFinding.severity),point};
        }
      }
      const pinFrag=document.createDocumentFragment?document.createDocumentFragment():null;
      const overlayFrag=document.createDocumentFragment?document.createDocumentFragment():null;
      let activeLayout=null,activePos=null;
      if(activeEntry){
        activePos={x:Math.max(14,Math.min(host.width-14,activeEntry.point.x)),y:Math.max(14,Math.min(host.height-14,activeEntry.point.y))};
        if(noteToggle.checked&&!noteDismissed){
          const obstacles=[];
          for(const c of cells.values())obstacles.push({x:c.x,y:c.y});
          activeLayout=notePlacement(activePos,host.width,host.height,obstacles);
        }
      }
      for(const cluster of cells.values()){
        if(activeLayout&&cluster.x>=activeLayout.x-16&&cluster.x<=activeLayout.x+activeLayout.width+16&&cluster.y>=activeLayout.y-16&&cluster.y<=activeLayout.y+activeLayout.maxHeight+16)continue;
        const top=cluster.top,count=cluster.entries.length;
        const color=severityColor(top.severity,top.excluded);
        const labelText=count>1?String(count>99?'99+':count):(top.severity==='info'?'i':'!');
        const marker=button(labelText,()=>{options.showRules();locateFinding(top.finding,top.itemIndex);});
        marker.className='pin rule-marker'+(count>1?' rule-cluster':'');
        marker.setAttribute('data-severity',top.severity);
        marker.style.left=cluster.x+'px';marker.style.top=cluster.y+'px';marker.style.background=color;
        marker.setAttribute('aria-label',count>1?`${count} ${top.finding.kind.toUpperCase()} findings here; top: ${top.finding.description}`:`${top.finding.kind.toUpperCase()} ${top.severity}: ${top.finding.description}; ${top.item.description}`);
        marker.title=count>1?`${count} findings here · ${top.finding.description}`:top.finding.description;
        (pinFrag||pins).append(marker);
      }
      if(activeEntry){
        const {finding,item,itemIndex,point}=activeEntry;
        const color=severityColor(finding.severity,finding.excluded);
        const {x,y}=activePos;
        let start={x:Math.max(16,Math.min(host.width-16,x+55)),y:Math.max(16,y-45)};
        if(activeLayout){
          const layout=activeLayout;
          const note=make('section');note.className='rule-location-note';note.setAttribute('aria-label','Selected '+finding.kind.toUpperCase()+' finding');note.style.left=layout.x+'px';note.style.top=layout.y+'px';note.style.width=layout.width+'px';note.style.maxHeight=layout.maxHeight+'px';note.style.borderColor=color;
          const header=make('header'),title=make('strong',`${finding.kind.toUpperCase()} · ${finding.severity}${finding.excluded?' · excluded':''}`),close=button('×',()=>{noteDismissed=true;options.redraw();});close.title='Hide finding note';close.setAttribute('aria-label',close.title);header.append(title,close);
          note.append(header,make('p',finding.description),make('small',item.description));if(finding.comment)note.append(make('small','Note: '+finding.comment));
          note.append(make('small',x!==point.x||y!==point.y?'Location outside view · select marker to locate':'Saved report · revision unverified'),button('Details',()=>options.showRules()));
          (pinFrag||pins).append(note);
          start={x:Math.max(layout.x,Math.min(layout.x+layout.width,x)),y:Math.max(layout.y,Math.min(layout.y+layout.maxHeight,y))};
        }
        const arrow=arrowGeometry(start,{x,y});
        if(arrow)(overlayFrag||overlay).append(svg('line',{...arrow.shaft,stroke:color,'stroke-width':2}),svg('path',{d:arrow.head,fill:'none',stroke:color,'stroke-width':2}));
        const marker=button('➤',()=>{options.showRules();locateFinding(finding,itemIndex);});
        marker.className='pin rule-marker active';marker.setAttribute('data-severity',finding.severity);
        marker.style.left=x+'px';marker.style.top=y+'px';marker.style.background=color;
        marker.setAttribute('aria-label',`${finding.kind.toUpperCase()} ${finding.severity}: ${finding.description}; ${item.description}`);
        marker.title=`${finding.description}${x!==point.x||y!==point.y?' · offscreen: click to locate':''}`;
        (pinFrag||pins).append(marker);
      }
      if(overlayFrag)overlay.append(overlayFrag);
      if(pinFrag)pins.append(pinFrag);
    }
    function routingReports(path){return reports.filter(r=>r.kind==='drc'&&r.metadata.associatedFile===path).map(r=>({metadata:{...r.metadata},unconnectedFindings:r.findings.filter(f=>f.category==='unconnected_items'&&!f.excluded).length,excludedUnconnectedFindings:r.findings.filter(f=>f.category==='unconnected_items'&&f.excluded).length,warnings:[...r.warnings]}));}
    updateAssociations();renderRules();
    return {discoverReports,routingReports,setClasses(classes){classSettings=classes;index=null;options.setNetClasses?.(classes);},query(value){$('projectSearch').value=value;return renderSearch();},renderSearch,renderRules,updateAssociations,draw,dispose(){disposed=true;reportEpoch++;}};
  }
  root.KiCadReviewNavigation={mount,arrowGeometry,notePlacement};
  if(typeof module==='object'&&module.exports)module.exports=root.KiCadReviewNavigation;
})(globalThis);
