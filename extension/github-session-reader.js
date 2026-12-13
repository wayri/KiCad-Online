"use strict";
(function(root) {
  const SHA=/^[a-f0-9]{40}$/i, REPO=/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
  const POLICY_ROW_ISSUES=['header','no-name-link','link-origin','link-query-hash','link-repository','link-route','link-ref','link-path','link-nesting','link-label','link-format','row-footer-marker','row-no-footer-marker','row-last','row-not-last','row-single-cell','row-multiple-cells','row-empty-first-cell','row-text-first-cell','row-later-file-link','row-button-none','row-button-one','row-button-many','footer-no-mobile','footer-multiple-markers','footer-bad-colspan','footer-button-not-link','footer-bad-label','footer-bad-wrapper','footer-extra-elements','footer-extra-controls','footer-no-files'];
  function policyRowIssues(value){return Array.isArray(value)&&value.length<=POLICY_ROW_ISSUES.length?[...new Set(value.filter(item=>typeof item==='string'&&POLICY_ROW_ISSUES.includes(item)))]:[];}
  function safePath(path, empty=false) {
    return typeof path==='string' && path.length<=500 && (empty&&path==='' || path!==''&&path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\:\x00-\x1f\x7f]/.test(p)));
  }
  function scope(repository,ref) {
    if(!REPO.test(repository||'')||repository.split('/').some(p=>p==='.'||p==='..')||typeof ref!=='string'||!ref||ref.length>200||ref.split('/').some(p=>!p||p==='.'||p==='..')||/[\\:\x00-\x1f\x7f?#]/.test(ref))throw Error('Invalid GitHub session location.');
  }
  function normDir(value){return String(value||'').replace(/^\/+|\/+$/g,'');}
  function sameRepo(a,b){return typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();}
  function sameRepoUrl(actualUrl,repository){
    try{const u=new URL(actualUrl);return u.origin==='https://github.com'&&!u.username&&!u.password&&u.pathname.split('/').slice(1,3).join('/').toLowerCase()===String(repository||'').toLowerCase();}catch{return false;}
  }
  function sameGitHubPageUrl(actualUrl,expectedUrl,repository){
    if(!actualUrl||actualUrl===expectedUrl)return true;
    try{const a=new URL(actualUrl),e=new URL(expectedUrl);return a.origin==='https://github.com'&&e.origin==='https://github.com'&&!a.username&&!a.password&&a.search===e.search&&a.hash===e.hash&&sameRepoUrl(actualUrl,repository)&&a.pathname.toLowerCase()===e.pathname.toLowerCase();}catch{return false;}
  }
  function treeData(objects, ref, directory, policyRequired=false) {
    if(!Array.isArray(objects))throw Error('Invalid GitHub website payload.');
    const wantDir=normDir(directory);
    const routes=[...new Set(objects.flatMap(v=>[v?.payload?.codeViewTreeRoute,v?.payload?.codeViewRepoRoute,
      v?.payload?.tree&&v?.payload?.refInfo?v.payload:null]))].filter(v=>v && v.tree!==undefined && normDir(v.path??'/')===wantDir);
    if(!routes.length)throw Error('The GitHub website did not expose a readable repository tree. Check repository website access, then retry.');
    const items=new Map(),headBranches=new Set();let sha=null;
    for(const route of routes){
      const oid=route.refInfo?.currentOid,tree=route.tree;
      if(policyRequired&&tree?.policyTableComplete===false)throw Object.assign(Error('Repository policy root has unverified file rows; publishing is blocked.'),{code:'GITHUB_POLICY_ROWS',policyRowIssues:policyRowIssues(tree.policyRowIssues)});
      if(!SHA.test(oid||'')||(SHA.test(ref)?oid.toLowerCase()!==ref.toLowerCase():ref!=='HEAD'&&route.refInfo?.name&&route.refInfo.name!==ref&&decodeURIComponent(route.refInfo.name)!==ref))throw Error('GitHub session returned a different revision.');
      if(ref==='HEAD'&&route.refInfo?.refType==='branch'&&typeof route.refInfo.name==='string'&&route.refInfo.name!=='HEAD')
        headBranches.add(route.refInfo.name);
      if(sha&&sha!==oid.toLowerCase())throw Error('GitHub website returned conflicting directory revisions.');sha=oid.toLowerCase();
      if(!Array.isArray(tree?.items)||tree.items.length>2000||tree.truncated)throw Error('GitHub website directory is incomplete. Open a smaller project folder; additional saved files may exist.');
      const own=new Map();for(const item of tree.items){
        if(!safePath(item?.path)||!['file','directory','symlink','submodule'].includes(item.contentType))throw Error('GitHub session directory contains an unsafe entry.');
        const direct=item.path.split('/').slice(0,-1).join('/')===directory;
        const simplified=!direct&&item.contentType==='directory'&&item.hasSimplifiedPath===true&&safePath(item.name)&&item.name.includes('/')&&item.path===(directory?directory+'/':'')+item.name;
        if(!direct&&!simplified)throw Error('GitHub session directory contains an unsafe entry.');
        for(const previous of [own.get(item.path),items.get(item.path)])if(previous&&previous.type!==item.contentType)throw Error('Conflicting GitHub website entry types: '+item.path);
        const value={path:item.path,type:item.contentType,...(simplified?{hasSimplifiedPath:true}:{})};own.set(item.path,value);items.set(item.path,value);
      }
      if(own.size>1000||(tree.totalCount!==undefined&&tree.totalCount!==own.size))throw Error('GitHub website directory is incomplete. Open a smaller project folder; additional saved files may exist.');
    }
    return {sha,items:[...items.values()],...(headBranches.size===1?{branch:[...headBranches][0]}:{})};
  }
  function contextData(objects,repository,path=''){
    if(!safePath(path,true)||path&&(!path.startsWith('tree/')||path.split('/').length<2)||/[?#%]/.test(path))throw Error('Invalid GitHub session context path.');
    const parser=root.KiCadGitHub||(typeof require==='function'?require('./parsing.js'):null),source='https://github.com/'+repository+(path?'/'+path.split('/').map(encodeURIComponent).join('/'):''),route=parser?.repositoryRoute(source),ref=route&&parser.repositoryRef(route,objects.map(value=>JSON.stringify(value)));
    if(!route||!sameRepo(route.repository,repository)||!ref)throw Error('GitHub website context is unavailable. Open this repository on GitHub and complete website sign-in or organization access.');scope(repository,ref);
    const tail=route.tail?.join('/');if(tail&&tail!==ref&&!tail.startsWith(ref+'/'))throw Error('GitHub session context returned a different branch.');const directory=tail?tail.slice(ref.length).replace(/^\//,''):'';if(!safePath(directory,true))throw Error('Invalid GitHub session context directory.');
    return {repository,ref,directory,...treeData(objects,ref,directory)};
  }
  // Service workers have no DOMParser. Read inert JSON script payloads only.
  function sizeError(code,limit){return Object.assign(Error('GitHub session response exceeds its size limit.'),{code,limit});}
  function htmlObjects(html){
    if(typeof html!=='string'||new TextEncoder().encode(html).length>8*1024*1024)throw sizeError('GITHUB_PAGE_TOO_LARGE',8*1024*1024);
    const objects=[];for(const match of html.matchAll(/<script\b([^>]*?)>([\s\S]*?)<\/script\s*>/gi)){
      if(!/\btype\s*=\s*(?:"application\/json"|'application\/json'|application\/json)(?=\s|$)/i.test(match[1]))continue;
      if(objects.length>=100)throw Object.assign(Error('GitHub website contains too many JSON payloads.'),{code:'GITHUB_JSON_PAYLOAD_LIMIT'});
      try{objects.push(JSON.parse(match[2]));}catch{}
    }
    return objects;
  }
  // Some signed-in GitHub pages expose a server-rendered file table without
  // hydration JSON. Read only that named table and its exact repository links.
  function documentObjects(doc,href){
    const objects=[...(doc?.querySelectorAll('script[type="application/json"]')||[])].map(n=>{try{return JSON.parse(n.textContent);}catch{return null;}});
    let account=doc?.querySelector('meta[name="user-login"]')?.getAttribute?.('content');
    if(!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(account||'')){
      const embedded=[...new Set(objects.flatMap(v=>[v?.payload?.current_user?.login,v?.appPayload?.current_user?.login,v?.currentUser?.login]).filter(v=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(v||'')))];
      if(embedded.length===1)account=embedded[0];
    }
    if(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(account||''))objects.push({githubWebsiteAccount:account});
    // A route shell without a tree is not directory data. GitHub can retain
    // these shells beside a fully server-rendered file table.
    if(objects.some(v=>v?.payload?.codeViewTreeRoute?.tree!==undefined||v?.payload?.codeViewRepoRoute?.tree!==undefined||v?.payload?.tree&&v?.payload?.refInfo))return objects;
    const page=new URL(href),parts=page.pathname.split('/').filter(Boolean).map(decodeURIComponent),repository=parts.slice(0,2).join('/');
    if(page.origin!=='https://github.com'||parts.length<2||parts.length>2&&parts[2]!=='tree')return objects;
    const table=doc?.querySelector('table[aria-labelledby="folders-and-files"]')||doc?.querySelector('table[aria-labelledby~="folders-and-files"]'),selector=doc?.querySelector('[id="ref-picker-repos-header-ref-selector"]')||doc?.querySelector('[id="ref-picker-repos-header-ref-selector-wide"]');
    if(!table||!selector)return objects;
    const ref=SHA.test(parts[3]||'')?parts[3]:selector.textContent.trim();scope(repository,ref);
    const tail=parts.slice(3).join('/');if(tail&&tail!==ref&&!tail.startsWith(ref+'/'))throw Error('GitHub file table returned a different branch.');
    const directory=tail?tail.slice(ref.length).replace(/^\//,''):'';if(!safePath(directory,true))throw Error('Invalid GitHub file table directory.');
    let sha=SHA.test(ref)?ref.toLowerCase():null;
    if(!sha){
      // A nested folder's last change is not necessarily the branch HEAD.
      // Only the repository root's latest commit is authoritative here.
      if(directory){objects.push({githubFileTableContext:{repository,ref,directory}});return objects;}
      const commitPrefix='/'+repository.toLowerCase()+'/commit/';
      const commit=[...(doc.querySelectorAll('[data-testid="latest-commit"] a[href], [data-testid="latest-commit-details"] a[href], [data-testid="latest-commit-html"] a[href]')||[])].map(a=>new URL(a.getAttribute('href'),page)).find(u=>u.origin===page.origin&&u.pathname.toLowerCase().startsWith(commitPrefix)&&SHA.test(u.pathname.slice(commitPrefix.length)));
      if(!commit){objects.push({githubFileTableContext:{repository,ref,directory}});return objects;}sha=commit.pathname.split('/').at(-1).toLowerCase();
    }
    const items=new Map(),rows=[...table.querySelectorAll('tr')],rowIssues=new Set();let policyTableComplete=rows.length>0;if(rows.length>1001||/truncat|too many files|unable to (?:load|display)/i.test(table.textContent||''))throw Error('GitHub website directory is incomplete.');
    const rejectRow=issue=>{policyTableComplete=false;rowIssues.add(issue);return true;};
    const mobileControls=rows.filter(row=>row.getAttribute?.('data-testid')==='view-all-files-row');
    for(const row of rows){const candidates=[...row.querySelectorAll('a[href]')].map(a=>new URL(a.getAttribute('href'),page)).filter(u=>u.origin===page.origin&&!u.search&&!u.hash);
      // GitHub appends this responsive disclosure control after the actual
      // file rows. Recognize its complete observed shape, never arbitrary rows
      // without filename links: those must still prevent policy-absence proof.
      // Its presentational mobile class is absent on an observed private page.
      const cells=[...row.querySelectorAll('td')],controls=[...row.querySelectorAll('button')],wrapper=cells[0]?.children?.[0];
      if(row===rows.at(-1)&&items.size>0&&mobileControls.length===1&&mobileControls[0]===row&&row.children?.length===1&&row.children[0]===cells[0]&&cells.length===1&&cells[0].getAttribute?.('colspan')==='3'&&cells[0].children?.length===1&&wrapper?.tagName==='DIV'&&wrapper.children?.length===1&&wrapper.children[0]===controls[0]&&!row.querySelectorAll('th').length&&!row.querySelectorAll('a[href],input,select,textarea').length&&controls.length===1&&controls[0].getAttribute?.('data-component')==='Link'&&controls[0].textContent.trim()==='View all files'&&row.textContent.trim()==='View all files')continue;
      const cell=row.querySelector?.('td'),nameLinks=[...(cell?.querySelectorAll('a[href]')||[])];
      if(!cell){const headers=[...row.querySelectorAll('th')];if(headers.length<2||String(headers[0].textContent||'').trim()!=='Name'||row.querySelectorAll('td').length)rejectRow('header');}
      else if(!nameLinks.length){
        rejectRow('no-name-link');const footer=row.getAttribute?.('data-testid')==='view-all-files-row';
        rowIssues.add(footer?'row-footer-marker':'row-no-footer-marker');rowIssues.add(row===rows.at(-1)?'row-last':'row-not-last');rowIssues.add(cells.length===1?'row-single-cell':'row-multiple-cells');rowIssues.add(String(cell.textContent||'').trim()?'row-text-first-cell':'row-empty-first-cell');rowIssues.add(controls.length===0?'row-button-none':controls.length===1?'row-button-one':'row-button-many');
        if(cells.slice(1).some(later=>[...(later.querySelectorAll?.('a[href]')||[])].some(link=>{try{const u=new URL(link.getAttribute('href'),page),segments=u.pathname.split('/').filter(Boolean).map(decodeURIComponent),suffix=segments.slice(3).join('/'),path=suffix.slice(ref.length+1);return u.origin===page.origin&&!u.search&&!u.hash&&sameRepo(segments.slice(0,2).join('/'),repository)&&['tree','blob'].includes(segments[2])&&suffix.startsWith(ref+'/')&&safePath(path)&&path.split('/').slice(0,-1).join('/')===directory;}catch{return false;}})))rowIssues.add('row-later-file-link');
        if(footer){
          if(mobileControls.length!==1)rowIssues.add('footer-multiple-markers');if(cells[0]?.getAttribute?.('colspan')!=='3')rowIssues.add('footer-bad-colspan');if(!items.size)rowIssues.add('footer-no-files');
          if(controls.length===1&&controls[0].getAttribute?.('data-component')!=='Link')rowIssues.add('footer-button-not-link');if(controls.length===1&&(String(controls[0].textContent||'').trim()!=='View all files'||String(row.textContent||'').trim()!=='View all files'))rowIssues.add('footer-bad-label');
          if(cells[0]?.children?.length!==1||wrapper?.tagName!=='DIV'||wrapper.children?.length!==1||wrapper.children[0]!==controls[0])rowIssues.add('footer-bad-wrapper');if(row.children?.length!==1||row.children[0]!==cells[0]||row.querySelectorAll('th').length)rowIssues.add('footer-extra-elements');if(row.querySelectorAll('a[href],input,select,textarea').length)rowIssues.add('footer-extra-controls');
        }
      }
      else nameLinks.some(link=>{try{const u=new URL(link.getAttribute('href'),page),segments=u.pathname.split('/').filter(Boolean).map(decodeURIComponent),suffix=segments.slice(3).join('/'),path=suffix.slice(ref.length+1);
        if(u.origin!==page.origin)return rejectRow('link-origin');if(u.search||u.hash)return rejectRow('link-query-hash');if(!sameRepo(segments.slice(0,2).join('/'),repository))return rejectRow('link-repository');if(!['tree','blob'].includes(segments[2]))return rejectRow('link-route');if(!suffix.startsWith(ref+'/'))return rejectRow('link-ref');if(!safePath(path))return rejectRow('link-path');const label=String(link.textContent||'').trim();
        if(path.split('/').slice(0,-1).join('/')!==directory){
          // The filename cell can link to a compact single-child folder chain.
          // Its complete relative label and tree route identify the directory.
          if(segments[2]!=='tree'||!safePath(label)||!label.includes('/')||path!==(directory?directory+'/':'')+label)return rejectRow('link-nesting');
          if(items.has(path)&&items.get(path).contentType!=='directory')throw Error('Conflicting GitHub file table entry types.');
          items.set(path,{path,contentType:'directory',name:label,hasSimplifiedPath:true});
        }else if(label!==path.split('/').at(-1))return rejectRow('link-label');
        return false;
      }catch{return rejectRow('link-format');}});
      for(const u of candidates){const segments=u.pathname.split('/').filter(Boolean).map(decodeURIComponent);if(!sameRepo(segments.slice(0,2).join('/'),repository)||!['tree','blob'].includes(segments[2]))continue;
        const suffix=segments.slice(3).join('/');if(!suffix.startsWith(ref+'/'))continue;const path=suffix.slice(ref.length+1);if(!safePath(path))throw Error('Unsafe GitHub file table entry.');
        if(path.split('/').slice(0,-1).join('/')!==directory)continue;
        const contentType=segments[2]==='tree'?'directory':'file',prior=items.get(path);if(prior&&prior.contentType!==contentType)throw Error('Conflicting GitHub file table entry types.');items.set(path,{path,contentType});
      }
    }
    if(!items.size)return objects;
    objects.push({payload:{codeViewTreeRoute:{path:directory||'/',refInfo:{name:ref,currentOid:sha},tree:{items:[...items.values()],totalCount:items.size,truncated:false,policyTableComplete,policyRowIssues:[...rowIssues]}}}});return objects;
  }
  function websiteError(status,html=''){
    const text=String(html).slice(0,1024*1024),failure=message=>Object.assign(Error(message),{code:status===429?'GITHUB_WEBSITE_RATE_LIMIT':status===404?'GITHUB_WEBSITE_NOT_FOUND':status===401||status===403?'GITHUB_WEBSITE_DENIED':'GITHUB_WEBSITE_UNREADABLE',source:'github-website',status,accessIssue:{kind:status===429?'website-rate-limit':'website-access',confirmed:status===429,title:status===429?'GitHub website temporarily limited':'GitHub website access unavailable',message,action:'Check this repository directly on GitHub and retry. Project discovery reads the website, not the GitHub API.'}});
    if(status===429||/too many requests|secondary rate limit/i.test(text))return failure('GitHub website requests are temporarily limited. Retry shortly. This project read does not use the GitHub API.');
    if(/ERR_BLOCKED_BY_ADMINISTRATOR|blocked by (?:your )?(?:organization|administrator)|organization policy|administrator policy/i.test(text))return failure('Browser or organization policy blocked the GitHub website request. Allow this repository website in the browser policy, then retry.');
    if(status===401||status===403||/SAML|single sign.on|access denied/i.test(text))return failure('GitHub website access was denied'+(status?' (HTTP '+status+')':'')+'. Open this repository on GitHub and complete its sign-in or organization access requirement, then retry.');
    if(status===404)return failure('The GitHub repository, branch or folder was not found (website HTTP 404). Check the saved repository URL and revision.');
    return failure('GitHub did not provide a readable repository page'+(status?' (website HTTP '+status+')':'')+'. Open the repository on GitHub to check access, then retry.');
  }
  function rawText(content,path){
    if(/\.(?:kicad_(?:sch|pcb|pro|mod|sym|dru)|sch|pro|brd|lib)$/i.test(path)&&/^\s*(?:<!doctype\s+html\b|<html\b|<head\b|<body\b|<title\b|<form\b)/i.test(content))throw Error('GitHub returned an HTML website page instead of saved KiCad source. Check repository website access; no source was cached.');
    return content;
  }
  async function bounded(response,limit,signal,binary=false,sizeCode='GITHUB_PAGE_TOO_LARGE') {
    if(Number(response.headers.get('content-length'))>limit){try{await response.body?.cancel();}catch{}throw sizeError(sizeCode,limit);}
    const reader=response.body.getReader(), chunks=[];let size=0;
    const cancel=()=>reader.cancel().catch(()=>{});signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>limit)throw sizeError(sizeCode,limit);chunks.push(value);}}catch(error){try{await reader.cancel();}catch{}throw error;}finally{signal?.removeEventListener('abort',cancel);reader.releaseLock();}
    if(signal?.aborted)throw Error('Project loading cancelled.');
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return binary?bytes:new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  }
  async function responseError(response,signal){
    let text='';
    if([401,403,404,429].includes(response.status)){try{await response.body?.cancel();}catch{}}
    else try{text=await bounded(response,1024*1024,signal);}catch(error){if(error?.code!=='GITHUB_PAGE_TOO_LARGE')throw error;}
    if(signal?.aborted)throw Error('Project loading cancelled.');
    return websiteError(response.status,text);
  }
  function create({fetch:fetcher=root.fetch,location=root.location,signal,parseDocument=()=>documentObjects(root.document,location.href),parseHTML=(html,url)=>documentObjects(new DOMParser().parseFromString(html,'text/html'),url),parsePullHTML=(html)=>new DOMParser().parseFromString(html,'text/html')}={}) {
    async function treeWithFeed(objects,repository,ref,directory,readSignal,policyRequired=false) {
      try{return treeData(objects,ref,directory,policyRequired);}catch(error){if(!/readable repository tree/.test(error.message))throw error;}
      const hints=objects.filter(value=>value?.githubFileTableContext).map(value=>value.githubFileTableContext);
      if(hints.length!==1)throw Error('GitHub website did not expose a readable repository tree.');
      const hint=hints[0];scope(repository,hint.ref);
      if(directory!==''||hint.directory!==''||!sameRepo(hint.repository,repository)||SHA.test(ref)||ref!=='HEAD'&&hint.ref!==ref)throw Error('GitHub file table returned a different branch or directory.');
      // A route shell can advertise the exact head before its file tree is
      // hydrated. Use that explicit same-root branch identity, never an
      // arbitrary commit link or the displayed historical page.
      const shells=objects.flatMap(value=>[value?.payload?.codeViewTreeRoute,value?.payload?.codeViewRepoRoute]).filter(route=>route&&(route.path??'/')==='/'&&route.refInfo?.currentOid!==undefined);
      let sha=null;
      for(const route of shells){
        if(route.refInfo.name!==hint.ref||!SHA.test(route.refInfo.currentOid||''))throw Error('GitHub session returned a different revision.');
        const oid=route.refInfo.currentOid.toLowerCase();
        if(sha&&sha!==oid)throw Error('GitHub website returned conflicting directory revisions.');sha=oid;
      }
      if(!sha){
        const parser=root.KiCadGitHubWebsiteHistory||(typeof require==='function'?require('./github-website-history.js'):null);
        if(!parser)throw Error('Reload the repository session to enable branch metadata.');
        const feedURL='https://github.com/'+repository+'/commits/'+encodeURIComponent(hint.ref)+'.atom';
        const response=await fetcher(feedURL,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:readSignal});
        if(response.status===404){
          // Private Atom feeds can be unavailable to an otherwise signed-in
          // website session. Only this feed-specific 404 permits the observed
          // unfiltered HTML route, whose explicit branch head is verified.
          try{await response.body?.cancel();}catch{}
          if(readSignal?.aborted)throw Error('Project loading cancelled.');
          const headURL='https://github.com/'+repository+'/commits/'+encodeURIComponent(hint.ref)+'/',head=await fetcher(headURL,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:readSignal});
          if(!head.ok)throw await responseError(head,readSignal);
          if(head.url&&head.url!==headURL||!/text\/html/i.test(head.headers.get('content-type')||''))throw Error('GitHub returned a different branch history location or format.');
          if(typeof parser.parseBranchHead!=='function')throw Error('Reload the repository session to enable private branch metadata.');
          sha=parser.parseBranchHead(htmlObjects(await bounded(head,8*1024*1024,readSignal)),{repository,ref:hint.ref}).sha;
        }else{
          if(!response.ok)throw await responseError(response,readSignal);
          if(response.url&&response.url!==feedURL||!/atom|xml/i.test(response.headers.get('content-type')||''))throw Error('GitHub returned a different branch feed location or format.');
          const feed=parser.parseAtom(await bounded(response,4*1024*1024,readSignal,false,'GITHUB_HISTORY_TOO_LARGE'),{repository,ref:hint.ref});sha=feed.commits[0]?.sha;
        }
        if(!SHA.test(sha||''))throw Error('GitHub branch HEAD metadata is unavailable.');
      }
      const pinnedURL='https://github.com/'+repository+'/tree/'+sha,pinned=await fetcher(pinnedURL,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:readSignal});
      if(!pinned.ok)throw await responseError(pinned,readSignal);
      if(!sameGitHubPageUrl(pinned.url,pinnedURL,repository)||!/text\/html/i.test(pinned.headers.get('content-type')||''))throw Error('GitHub returned a different pinned tree location or format.');
      const snapshot=treeData(parseHTML(await bounded(pinned,8*1024*1024,readSignal),pinnedURL),sha,'',policyRequired);
      return ref==='HEAD'?{...snapshot,branch:hint.ref}:snapshot;
    }
    async function read(message) {
      const {repository,ref,action,path='',limit=8*1024*1024}=message;scope(repository,ref);
      const here=new URL(location.href);
      if(here.origin!=='https://github.com'||here.pathname.split('/').slice(1,3).join('/').toLowerCase()!==repository.toLowerCase())throw Error('A signed-in tab for this repository must remain open.');
      if(!['resolve','directory','file','asset','history','branches','commit','context','pull','pulls','policy'].includes(action)||!safePath(path,true))throw Error('Unsupported GitHub session read.');
      if(!['resolve','history','branches','context','commit','pull','pulls','policy'].includes(action)&&!SHA.test(ref))throw Error('GitHub session reads require a pinned commit.');
      if(action==='policy'&&(ref!=='HEAD'||path!==''))throw Error('Comment policy must use the current default branch.');
      if(action==='commit'&&!/^[a-f0-9]{7,40}$/i.test(ref))throw Error('Invalid GitHub commit ID.');
      if(action==='pulls'&&(ref!=='HEAD'||path!==''))throw Error('Invalid GitHub PR list request.');
      if(action==='pull'&&(ref!=='HEAD'||! /^[1-9][0-9]{0,9}$/.test(path)||!Number.isSafeInteger(Number(path))))throw Error('Invalid GitHub PR number.');
      if(['history','branches','commit'].includes(action)&&path!=='')throw Error('Invalid GitHub history path.');
      if(signal?.aborted)throw Error('Project loading cancelled.');
      const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(()=>controller.abort(),action==='file'&&limit>64*1024*1024?180000:30000);
      signal?.addEventListener('abort',abort,{once:true});
      try {
        if(action==='policy'){
          // Enforcement must never reuse the currently displayed (possibly old,
          // fork or historical) page or a project-buffer cache. Only a fresh,
          // complete default-branch root proves that a policy is absent.
          const url='https://github.com/'+repository,response=await fetcher(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
          if(!response.ok)throw await responseError(response,controller.signal);
          if(!sameGitHubPageUrl(response.url,url,repository)||!/text\/html/i.test(response.headers.get('content-type')||''))throw Object.assign(Error('Repository policy root location or format changed.'),{code:'GITHUB_POLICY_LOCATION'});
          const objects=parseHTML(await bounded(response,8*1024*1024,controller.signal),url),accounts=[...new Set(objects.filter(item=>typeof item?.githubWebsiteAccount==='string').map(item=>item.githubWebsiteAccount))];
          if(accounts.length!==1)throw Object.assign(Error('The website account for repository policy could not be verified.'),{code:'GITHUB_POLICY_ACCOUNT'});
          const snapshot=await treeWithFeed(objects,repository,'HEAD','',controller.signal,true),account=accounts[0];
          const entry=snapshot.items.find(item=>item.path.split('/')[0]==='.kicad-review-policy.json');
          if(!entry)return {sha:snapshot.sha,source:'default',account};
          if(entry.type!=='file')throw Error('Repository comment policy must be a regular saved file.');
          const saved=await read({repository,ref:snapshot.sha,action:'file',path:entry.path,limit:128*1024}).catch(error=>{if(error?.code==='GITHUB_SOURCE_TOO_LARGE')error.code='GITHUB_POLICY_TOO_LARGE';throw error;});
          if(!saved)throw Error('Repository comment policy was listed but could not be read.');
          return {sha:snapshot.sha,source:'repository',content:saved.content,account};
        }
        if(action==='context'){
          if(ref!=='HEAD'||!safePath(path,true)||path&&(!path.startsWith('tree/')||path.split('/').length<2)||/[?#%]/.test(path))throw Error('Invalid GitHub session context.');
          const url='https://github.com/'+repository+(path?'/'+path.split('/').map(encodeURIComponent).join('/'):''),current=here.origin+here.pathname.replace(/\/$/,'');
          const pageObjects=async target=>{if(controller.signal.aborted)throw Error('Project loading cancelled.');const response=await fetcher(target,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
            if(!response.ok)throw await responseError(response,controller.signal);if(!sameGitHubPageUrl(response.url,target,repository))throw Error('GitHub session context returned a different repository location.');
            return parseHTML(await bounded(response,8*1024*1024,controller.signal),target);};
          const resolveContext=async objects=>{try{return contextData(objects,repository,path);}catch(error){if(/unsafe|different|incomplete|conflicting|Invalid/.test(error.message))throw error;}
            // A classic nested table identifies a branch and folder, but its
            // last-change commit does not identify branch HEAD. Resolve the
            // branch root first, then re-read this directory at that exact SHA.
            const hints=objects.filter(value=>value?.githubFileTableContext).map(value=>value.githubFileTableContext);if(!hints.length)return null;
            if(hints.length!==1)throw Error('Conflicting GitHub file table contexts.');const hint=hints[0];scope(repository,hint.ref);
            if(!sameRepo(hint.repository,repository)||!safePath(hint.directory,true)||SHA.test(hint.ref)||(hint.directory?path!=='tree/'+hint.ref+'/'+hint.directory:path!==''&&path!=='tree/'+hint.ref))throw Error('Invalid GitHub file table context.');
            const branchURL='https://github.com/'+repository+'/tree/'+encodeURIComponent(hint.ref),branchObjects=hint.directory?await pageObjects(branchURL):objects;let snapshot;
            try{snapshot=await treeWithFeed(branchObjects,repository,hint.ref,'',controller.signal);}catch(error){if(/readable repository tree/.test(error.message))throw Object.assign(Error('GitHub branch HEAD metadata is unavailable.'),{code:'GITHUB_BRANCH_HEAD_UNAVAILABLE'});throw error;}
            if(!hint.directory)return {repository,ref:hint.ref,directory:'',...snapshot};
            const pinnedURL='https://github.com/'+repository+'/tree/'+snapshot.sha+'/'+hint.directory.split('/').map(encodeURIComponent).join('/'),folderObjects=await pageObjects(pinnedURL);let result;
            try{result=treeData(folderObjects,snapshot.sha,hint.directory);}catch(error){if(/readable repository tree/.test(error.message))throw Object.assign(Error('GitHub pinned folder metadata is unavailable.'),{code:'GITHUB_PINNED_TREE_UNAVAILABLE'});throw error;}
            if(controller.signal.aborted)throw Error('Project loading cancelled.');return {repository,ref:hint.ref,directory:hint.directory,...result};};
          if(sameGitHubPageUrl(current,url,repository)&&!here.search){const result=await resolveContext(parseDocument());if(result)return result;}
          const objects=await pageObjects(url),result=await resolveContext(objects);return result||contextData(objects,repository,path);
        }
        if(action==='pull'||action==='pulls'){
          const parser=root.KiCadGitHubWebsitePulls||(typeof require==='function'?require('./github-website-pulls.js'):null),url='https://github.com/'+repository+(action==='pull'?'/pull/'+path:'/pulls');
          if(!parser)throw Error('Reload the repository session to enable PR discovery.');
          const response=await fetcher(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
          if(!response.ok)throw await responseError(response,controller.signal);
          if(!sameGitHubPageUrl(response.url,url,repository)||!/text\/html/i.test(response.headers.get('content-type')||''))throw Error('GitHub returned a different PR location or format.');
          const doc=parsePullHTML(await bounded(response,8*1024*1024,controller.signal));
          if(action==='pulls')return parser.listFromDocument(doc,{repository});
          const scope={repository,number:Number(path),url};
          let overview;
          try{overview=parser.fromDocument(doc,scope);}
          catch(error){if(!/readable PR head/.test(error.message))throw error;}
          if(overview&&!overview.headSha)return overview;
          try{
            const filesUrl=url+'/files';
            const files=await fetcher(filesUrl,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
            if(!files.ok||!sameGitHubPageUrl(files.url,filesUrl,repository)||!/text\/html/i.test(files.headers.get('content-type')||''))throw Error('GitHub files view unavailable.');
            const detail=parser.fromDocument(parsePullHTML(await bounded(files,8*1024*1024,controller.signal)),scope);
            if(overview&&(detail.headRepository!==overview.headRepository||detail.headRef!==overview.headRef||detail.comparison?.head!==overview.headSha))return overview;
            return detail;
          }catch(error){
            if(!overview||controller.signal.aborted)throw error;
            return overview;
          }
        }
        if(action==='branches'||action==='commit'){
          const parser=root.KiCadGitHubWebsiteHistory||(typeof require==='function'?require('./github-website-history.js'):null);if(!parser)throw Error('Reload the repository session to enable branch history.');
          const url=`https://github.com/${repository}/${action==='branches'?'branches/all':'commit/'+ref}`,response=await fetcher(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
          if(!response.ok)throw await responseError(response,controller.signal);
          if(!sameGitHubPageUrl(response.url,url,repository)||!/text\/html/i.test(response.headers.get('content-type')||''))throw Error('GitHub website returned a different metadata location or format.');
          const objects=htmlObjects(await bounded(response,8*1024*1024,controller.signal));
          return action==='branches'?parser.parseBranches(objects,{repository}):parser.parseCommit(objects,{repository,ref});
        }
        if(action==='history'){
          const parser=root.KiCadGitHubWebsiteHistory||(typeof require==='function'?require('./github-website-history.js'):null);
          if(!parser)throw Error('Reload the repository session to enable website history.');
          const prefix='https://github.com/'+repository+'/commits/'+encodeURIComponent(ref);
          const options={credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal};
          try{
            const url=prefix+'.atom',response=await fetcher(url,options);
            if(!response.ok)throw await responseError(response,controller.signal);
            if(!sameGitHubPageUrl(response.url,url,repository)||!/atom|xml/i.test(response.headers.get('content-type')||''))throw Error('GitHub did not return the commit feed.');
            const content=await bounded(response,parser.MAX_BYTES,controller.signal,false,'GITHUB_HISTORY_TOO_LARGE');
            parser.parseAtom(content,{repository,ref});
            return {ref,content};
          }catch(error){
            if(controller.signal.aborted||!SHA.test(ref)||['GITHUB_HISTORY_TOO_LARGE','GITHUB_HISTORY_REVISION_MISMATCH'].includes(error?.code))throw error;
          }
          const url=prefix+'/',response=await fetcher(url,options);
          if(!response.ok)throw await responseError(response,controller.signal);
          if(!sameGitHubPageUrl(response.url,url,repository)||!/text\/html/i.test(response.headers.get('content-type')||''))throw Object.assign(Error('GitHub did not return the pinned history page.'),{code:'GITHUB_HISTORY_UNAVAILABLE'});
          const objects=htmlObjects(await bounded(response,parser.MAX_BYTES,controller.signal,false,'GITHUB_HISTORY_TOO_LARGE'));
          try{return {ref,commits:parser.parseHistoryPage(objects,{repository,ref}).commits};}
          catch(error){if(error?.code==='GITHUB_HISTORY_REVISION_MISMATCH')throw error;throw Object.assign(Error('GitHub did not provide readable history for this revision.'),{code:'GITHUB_HISTORY_UNAVAILABLE'});}
        }
        if(action==='file'||action==='asset') {
          if(!safePath(path)||!Number.isInteger(limit)||limit<1||limit>(action==='asset'?32:256)*1024*1024)throw Error('Invalid GitHub session file.');
          const encodedPath=path.split('/').map(encodeURIComponent).join('/');
          const suffix=`/${repository}/${ref}/${encodedPath}`.toLowerCase();
          let response=null;
          try{
            response=await fetcher(`https://github.com/${repository}/raw/${ref}/${encodedPath}`,{credentials:'same-origin',redirect:'follow',cache:'no-store',signal:controller.signal});
          }catch{response=null;}
          if(response&&response.status===404)return null;
          let validRaw=false;
          if(response&&response.ok){
            try{
              const final=new URL(response.url);
              const lfsAsset=action==='asset'&&final.origin==='https://media.githubusercontent.com'&&final.pathname.toLowerCase()==='/media'+suffix;
              validRaw=!final.username&&!final.password&&!final.hash&&(final.origin==='https://raw.githubusercontent.com'&&final.pathname.toLowerCase()===suffix||final.origin==='https://github.com'&&final.pathname.toLowerCase()===`/${repository}/raw/${ref}/${encodedPath}`.toLowerCase()||lfsAsset)&&!/html/i.test(response.headers.get('content-type')||'');
            }catch{validRaw=false;}
          }
          if(!validRaw&&action==='file'){
            try{await response?.body?.cancel?.();}catch{}
            // Same-origin JSON blob fallback for private & SAML/SSO organization repositories where cross-origin raw.githubusercontent.com is blocked or returns SSO HTML/403
            const blobUrl=`https://github.com/${repository}/blob/${ref}/${encodedPath}`;
            const blobRes=await fetcher(blobUrl,{headers:{Accept:'application/json','X-Requested-With':'XMLHttpRequest'},credentials:'same-origin',redirect:'follow',cache:'no-store',signal:controller.signal}).catch(()=>null);
            if(blobRes?.status===404)return null;
            if(blobRes?.ok&&sameRepoUrl(blobRes.url,repository)&&/json/i.test(blobRes.headers.get('content-type')||'')){
              const payloadText=await bounded(blobRes,Math.min(limit*2+1024*1024,256*1024*1024),controller.signal,false,'GITHUB_SOURCE_TOO_LARGE');
              const parsed=JSON.parse(payloadText),blob=parsed?.payload?.blob||parsed?.blob;
              const joined=blob?.truncated===true?null:Array.isArray(blob?.rawLines)?blob.rawLines.join('\n'):typeof blob?.rawText==='string'?blob.rawText:null;
              if(typeof joined==='string'&&new TextEncoder().encode(joined).byteLength<=limit){
                return {content:rawText(joined,path),sha:ref.toLowerCase()};
              }
            }
          }
          if(!validRaw)throw Error('GitHub session could not download this file. Open this repository on GitHub and complete website sign-in or organization access.');
          if(action==='asset') {
            const bytes=await bounded(response,limit,controller.signal,true,'GITHUB_ASSET_TOO_LARGE'),pieces=[];
            for(let i=0;i<bytes.length;i+=8192)pieces.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
            return {base64:btoa(pieces.join('')),sha:ref.toLowerCase()};
          }
          return {content:rawText(await bounded(response,limit,controller.signal,false,'GITHUB_SOURCE_TOO_LARGE'),path),sha:ref.toLowerCase()};
        }
        const directory=action==='resolve'?'':path;
        const rootPage=here.pathname.replace(/\/$/,'').toLowerCase()===`/${repository}`.toLowerCase()&&!here.search;
        if(ref!=='HEAD'||rootPage){try{return treeData(parseDocument(),ref,directory);}catch{}}
        const url=ref==='HEAD'?`https://github.com/${repository}`:`https://github.com/${repository}/tree/${encodeURIComponent(ref)}${directory?'/'+directory.split('/').map(encodeURIComponent).join('/'):''}`;
        const response=await fetcher(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
        if(!response.ok)throw await responseError(response,controller.signal);
        if(response.url&&response.url!==url&&!sameRepoUrl(response.url,repository))throw Error('GitHub session returned a different repository location.');
        if(response.url&&new URL(response.url).pathname.toLowerCase()!==new URL(url).pathname.toLowerCase())throw Error('GitHub session returned a different repository location.');
        return await treeWithFeed(parseHTML(await bounded(response,8*1024*1024,controller.signal),url),repository,ref,directory,controller.signal);
      } catch(error) {
        // Only fixed diagnostic codes cross the session bridge. Raw HTML,
        // private paths, signed URLs and arbitrary provider text stay here.
        if(typeof error?.code!=='string'){
          let code;
          if(controller.signal.aborted)code=signal?.aborted?'GITHUB_READ_CANCELLED':'GITHUB_READ_TIMEOUT';
          else if(error instanceof TypeError)code=/fetch|network|load failed/i.test(error.message)?'GITHUB_WEBSITE_NETWORK':'GITHUB_READ_FORMAT';
          else if(/context is unavailable|readable repository tree/.test(error?.message))code='GITHUB_TREE_UNAVAILABLE';
          else if(/different revision|different branch|different repository location|conflicting directory revisions/.test(error?.message))code='GITHUB_REVISION_MISMATCH';
          else if(/incomplete/.test(error?.message))code='GITHUB_TREE_INCOMPLETE';
          else if(/size limit|too many JSON/.test(error?.message))code='GITHUB_READ_TOO_LARGE';
          if(code)error=Object.assign(Error(error?.message||'GitHub website read failed.'),{code});
        }
        throw error;
      } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
    }
    return {read};
  }
  root.KiCadGitHubSessionReader={create,treeData,contextData,documentObjects,safePath,htmlObjects,websiteError,rawText};
  if(typeof module==='object'&&module.exports)module.exports=root.KiCadGitHubSessionReader;
})(typeof globalThis==='object'?globalThis:this);
