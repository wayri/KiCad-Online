"use strict";

(() => {
  const parse = globalThis.KiCadGitHub;
  const CSS = `
    :host{all:initial;display:block;color-scheme:inherit;font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:#e8edf0}
    *{box-sizing:border-box}button{font:inherit;cursor:pointer}button:focus-visible{outline:2px solid #61d9a5;outline-offset:2px}
    .shell{background:#101820;border:1px solid #32424a;border-radius:8px;margin:12px 0 18px;overflow:hidden;min-width:0}
    .top{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:3px 8px;border-bottom:1px solid #32424a;flex-wrap:wrap;min-height:34px}
    .title{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.badge{font-size:11px;color:#a7bac1}.controls{display:flex;gap:4px;flex-wrap:wrap;align-items:center}
    .repository-bar{flex-wrap:nowrap}.repository-bar>.title{flex:0 0 auto}.repository-bar>.controls{flex:1;min-width:0;flex-wrap:nowrap}.repository-bar select{flex:1;min-width:80px;max-width:520px;width:0;text-overflow:ellipsis}.repository-bar button{white-space:nowrap}.repository-actions{display:flex;gap:4px;align-items:center}.shell.embedded-panel{margin:0;border:0;border-radius:0}.controls button,.controls select{min-height:28px;font-size:11px!important;padding:3px 7px!important}
    @media(max-width:760px){.repository-bar{overflow-x:auto}.repository-bar>.controls{flex:1 0 auto}.repository-bar select{width:150px;min-width:100px}.repository-bar>.title{display:none}}@media(pointer:coarse){.controls button,.controls select{min-height:40px}}
    .controls button,.controls select,.pages button,.action,.menu button{border:1px solid #3b505a;border-radius:6px;padding:5px 9px;background:#1d2b33;color:#e8edf0;font:inherit}
    .controls button:hover,.controls select:hover,.pages button:hover,.action:hover,.menu button:hover{border-color:#77d6ad}.controls button.active,.pages button.active{background:#246344;border-color:#72d9a3}
    .status{padding:9px 16px;color:#a8b9c0}.status.error{color:#ffb2b2}.status.error::before{content:'!';display:inline-grid;place-items:center;width:18px;height:18px;margin-right:7px;border-radius:50%;background:#c53040;color:#fff;font-weight:800}.status:empty{display:none}
    .body{display:grid;grid-template-columns:170px minmax(0,1fr);min-height:450px}.pages{border-right:1px solid #32424a;padding:10px;display:flex;flex-direction:column;gap:5px;max-height:70vh;overflow:auto}
    .pages button{text-align:left;overflow-wrap:anywhere}.main{min-width:0;padding:12px}.main>.controls{margin-bottom:10px}.viewport-row{display:flex;gap:8px}.viewport{position:relative;flex:1;min-width:0;height:70vh;min-height:450px;background:#fff;border:1px solid #475760;border-radius:7px;overflow:hidden;touch-action:none;cursor:grab}
    .viewport.pcb-dark{background:#121c27;border-color:#425567}.viewport:active{cursor:grabbing}.stage{position:absolute;transform-origin:0 0}.stage img,.stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block}.grid-overlay{position:absolute;inset:0;pointer-events:none;z-index:2}.crosshair{position:absolute;inset:0;pointer-events:none;z-index:4}.crosshair::before,.crosshair::after{content:"";position:absolute;background:rgba(0,135,102,.7)}.crosshair::before{left:0;right:0;top:var(--cursor-y);height:1px}.crosshair::after{top:0;bottom:0;left:var(--cursor-x);width:1px}.pcb-dark .crosshair::before,.pcb-dark .crosshair::after{background:rgba(130,235,191,.7)}.marker{position:absolute;width:11px;height:11px;transform:translate(-50%,-50%);border:1.5px solid #078453;border-radius:50%;background:#d8ffbe;box-shadow:0 0 0 2px #fff8;padding:0;z-index:3;opacity:.8}.marker.selected{background:#ffda68;border-color:#aa5700;opacity:1}.marker:hover{transform:translate(-50%,-50%) scale(1.35);opacity:1}
    .zoom-value,.coordinate-value{color:#b8c8d0;font-variant-numeric:tabular-nums}.zoom-value{min-width:48px;text-align:center}.coordinate-value{white-space:nowrap;min-width:145px}.control-divider{height:21px;border-left:1px solid #3b505a;margin:0 3px}.control-label{display:flex;align-items:center;gap:5px;color:#b8c8d0}.controls button:disabled{opacity:.45;cursor:default}
    .empty{position:absolute;inset:0;display:grid;place-items:center;color:#53626d}.footer{display:flex;justify-content:space-between;gap:8px;padding:9px 12px;color:#a7bac1;font-size:11px;flex-wrap:wrap}
    .details{border-top:1px solid #32424a;padding:11px 16px}.details h3{font-size:14px;margin:0 0 7px}.details dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px;margin:0;max-height:210px;overflow:auto}.details dt{color:#a7bac1}.details dd{margin:0;overflow-wrap:anywhere}
    .menu{position:fixed;z-index:2147483647;background:#18242c;border:1px solid #739487;padding:5px;box-shadow:0 8px 24px #0008;display:grid;min-width:150px;gap:4px}.menu button{text-align:left}
    .list{display:flex;flex-wrap:wrap;gap:6px;padding:12px}.hint{color:#b6c4c7;padding:0 12px 12px;margin:0}.action{margin:8px}.code-toggle{padding:4px 9px}
    .shell{background:light-dark(#fff,#1e2128);border-color:light-dark(#d9dee7,#343944);color:light-dark(#252c38,#e6e9ef)}.top{border-color:light-dark(#d9dee7,#343944)}.controls button,.controls select{background:light-dark(#f4f5f8,#292d36);border-color:light-dark(#d9dee7,#343944);color:inherit}.controls button.active{background:light-dark(#e6eefb,#293c59);border-color:light-dark(#b9cceb,#526c91);color:inherit}.controls button:hover,.controls select:hover{border-color:light-dark(#336ac2,#91b9ff)}.status:not(.error){color:light-dark(#616d80,#9ca5b5)}
    .controls button.project-detected{display:inline-flex;align-items:center;gap:6px;background:#176342;border-color:#56d99b;color:#fff;animation:kicad-project-found 1.2s ease-out 2}.project-detected::before{content:'▣';font-size:17px;line-height:1;color:#b9ffda}.controls button.project-detected:hover{background:#207b53;border-color:#adffd3}@keyframes kicad-project-found{50%{box-shadow:0 0 0 3px #56d99b55}}@media(prefers-reduced-motion:reduce){.controls button.project-detected{animation:none}}
    [hidden]{display:none!important}@media(max-width:760px){.body{grid-template-columns:1fr}.pages{flex-direction:row;border-right:0;border-bottom:1px solid #32424a;max-height:none}.pages button{white-space:nowrap}.viewport{height:55vh;min-height:280px}.viewport-row{flex-direction:column}}
  `;
  let currentUrl = "", mount = null, sequence = 0, checkTimer = null, focusPending = false, inlineRequestedUrl = null;
  let draftAttemptedUrl = "", draftClaiming = false;

  function request(type, extra = {}) {
    return chrome.runtime.sendMessage({ type, ...extra }).then((reply) => {
      if (!reply?.ok) throw Object.assign(new Error(reply?.accessIssue?[reply.accessIssue.title,reply.accessIssue.message,reply.accessIssue.action].join(' '):reply?.error || "The extension could not retrieve GitHub data."),{accessIssue:reply?.accessIssue});
      return reply.result;
    });
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, className, handler) {
    const node = element("button", className, text); node.type = "button"; node.addEventListener("click", handler); return node;
  }
  function shell() {
    const host = element("div"); host.dataset.kicadVisualReview = "";
    const shadow = host.attachShadow({ mode: "open" });
    const style = new CSSStyleSheet(); style.replaceSync(CSS); shadow.adoptedStyleSheets = [style];
    const box = element("section", "shell"); shadow.append(box);
    return { host, shadow, box };
  }
  function setStatus(node, message, error = false) { node.textContent = message; node.classList.toggle("error", error); }
  function embedded() {
    if (location.origin !== "https://github.com") {
      return parse.gitlabPageContext(parse.route(location.href,{gitlabHosts:[location.origin]}),document);
    }
    return parse.embeddedBlobData([...document.querySelectorAll('script[type="application/json"]')]
      .filter((script) => script.dataset.target?.includes("embeddedData") || script.closest("react-app"))
      .map((script) => script.textContent), parse.route(location.href,{gitlabHosts:location.origin!=="https://github.com"?[location.origin]:[]}));
  }
  function findBlobTarget() {
    if (location.origin !== "https://github.com") {
      return document.querySelector("#blob-content-holder,.blob-viewer");
    }
    return document.querySelector('.react-code-file-contents,[class*="CodeBlob-module__codeBlobInner"],'
      + '[data-testid="blob-viewer"],#blob-viewer,.blob-wrapper,[data-testid="code-viewer"],.js-code-view') ||
      document.querySelector("main table.highlight");
  }
  function locateFileCard(path) {
    for (const node of document.querySelectorAll("[data-path],[data-file-path]")) {
      if ((node.getAttribute("data-path") || node.getAttribute("data-file-path")) === path) {
        const card = node.closest(".file,.js-file,[data-testid='file-diff']");
        if (card?.isConnected) return card;
      }
    }
    return null;
  }
  function findDiffBody(card) {
    return card?.querySelector('.js-file-content,.file-content,[data-testid="diff-view"],'
      + '[data-testid="file-diff-content"],[data-testid="diff-container"],table.diff-table,.react-diff-viewer') || null;
  }
  function mountBefore(target, fallbackParent) {
    const view = shell();
    if (target?.parentNode) target.parentNode.insertBefore(view.host, target);
    else if (fallbackParent) fallbackParent.append(view.host);
    else (document.querySelector("main") || document.body).prepend(view.host);
    return view;
  }
  function disposePanel(view, owner = mount) {
    if (!view) return;
    if (view.hiddenTarget) view.hiddenTarget.hidden = view.originalHidden;
    view.externalControls?.remove();
    view.host.remove();
    const index = owner?.panels?.indexOf(view) ?? -1;
    if (index >= 0) owner.panels.splice(index, 1);
  }
  function clearMount() {
    sequence++;
    if (mount) {
      mount.observer?.disconnect();
      for (const item of [...mount.panels]) disposePanel(item, mount);
      mount.host?.remove();
      mount = null;
    }
  }
  function panelFor(requestBody, target, label, autoLoad = true, card = null, controlsHost = null) {
    const view = mountBefore(target, card);
    const pageUrl = location.href.split("#")[0];
    const top = element("div", "top"), title = element("div", "title", label), controls = element("div", "controls");
    const status = element("div", "status", "Ready to open in the browser viewer.");
    const content = element("div");
    const original = target && target !== document.querySelector("main") ? target : null;
    view.originalHidden = original?.hidden ?? false;
    let loaded = false, showingCode = false, runId = 0;
    const query = parse.viewerParams(requestBody);
    const viewerURL = `${chrome.runtime.getURL(/\.kicad_(sch|pcb|pro|prl)$/i.test(requestBody.file)?"browser-viewer.html":"project-viewer.html")}?${query}`;
    const showCode = button("Show source", "code-toggle", () => {
      showingCode = !showingCode;
      if (original) original.hidden = !showingCode && loaded;
      content.hidden = showingCode;
      showCode.textContent = showingCode ? "Show visual" : "Show source";
    });
    showCode.hidden = !original;
    if (!controlsHost) controls.append(button("Refresh", "", () => load()));
    controls.append(button("Open full viewer", "", () => window.open(viewerURL, "_blank", "noopener")), showCode);
    controls.append(button('Close preview','',()=>{runId++;loaded=false;showingCode=false;if(original)original.hidden=view.originalHidden;content.hidden=false;content.replaceChildren(button('Open visual preview','action',load));showCode.textContent='Show source';setStatus(status,'');}));
    if (controlsHost) {
      controls.className = 'controls repository-actions';
      controlsHost.append(controls); view.externalControls = controls;
      view.box.classList.add('embedded-panel'); view.box.append(status, content);
    } else { top.append(title, controls); view.box.append(top, status, content); }
    view.hiddenTarget = original;
    async function load() {
      const token = sequence, run = ++runId;
      setStatus(status, "Opening KiCad Online…");
      content.replaceChildren(); loaded = false;
      if (original) original.hidden = view.originalHidden;
      const frame = element("iframe");frame.allow="camera";
      frame.title = `KiCad visual review: ${requestBody.file}`;
      frame.style.cssText = "display:block;width:100%;height:max(790px,calc(100vh - 100px));border:0;background:#111a23";
      frame.src = viewerURL;
      frame.addEventListener("load", () => {
        if (token !== sequence || run !== runId || !view.host.isConnected ||
            location.href.split("#")[0] !== pageUrl) return;
        loaded = true;
        if (original && !showingCode) original.hidden = true;
        setStatus(status, "");
      });
      frame.addEventListener("error", () => {
        if (token === sequence && run === runId) setStatus(status, "Could not open the browser-side viewer.", true);
      });
      content.append(frame);
    }
    if (autoLoad) load();
    else content.append(button("Open visual preview", "action", load));
    return view;
  }

  async function activateBlob(route, token) {
    const info = parse.blobRequest(route, embedded());
    if (!info || token !== sequence) return;
    const target = findBlobTarget();
    if (!target) return;
    mount = { kind: "blob", info, panels: [] };
    mount.panels.push(panelFor(info, target, info.file));
    if (focusPending) {
      mount.panels[0].host.scrollIntoView({ block: "start" });
      focusPending = false;
    }
  }
  async function activateMerge(route,token){
    const pageUrl=location.href.split('#')[0],target=document.querySelector('main');if(!target)return;
    const top=mountBefore(target),owner={kind:'merge',host:top.host,panels:[]};mount=owner;
    const status=element('div','status','Loading KiCad merge-request revisions…'),list=element('div','list'),slot=element('div');
    const heading=element('div','top');heading.append(element('div','title','KiCad merge-request visual review'),button('Refresh revisions','action',()=>{
      if(mount!==owner||location.href.split('#')[0]!==pageUrl)return;
      clearMount();activateMerge(route,sequence);
    }));
    top.box.append(heading,status,list,slot);
    try{
      const comparison=await request('gitlab-merge-request',{provider:'gitlab',host:route.host,repository:route.repository,number:route.number});
      if(token!==sequence||mount!==owner||location.href.split('#')[0]!==pageUrl)return;
      if(!comparison.base||!comparison.head||!Array.isArray(comparison.files))throw new Error('Invalid GitLab merge-request comparison.');
      setStatus(status,`${comparison.files.length} changed KiCad drawings · ${comparison.base.slice(0,12)} → ${comparison.head.slice(0,12)}. ${(comparison.warnings||[]).join(' ')}`);
      for(const item of comparison.files){
        const path=parse.filePath(item.file),oldFile=parse.filePath(item.oldFile);if(!path||!oldFile)continue;
        list.append(button(path,'action',()=>{
          if(token!==sequence||mount!==owner||location.href.split('#')[0]!==pageUrl)return;
          for(const panel of [...owner.panels])disposePanel(panel,owner);
          owner.panels.push(panelFor({provider:'gitlab',host:route.host,repository:route.repository,
            headRepository:comparison.headRepository||route.repository,base:comparison.base,head:comparison.head,
            file:path,oldFile,status:item.status},null,path,true,slot));
        }));
      }
    }catch(error){if(token===sequence&&mount===owner)setStatus(status,error.message,true);}
  }
  async function activatePull(route, token) {
    const pageUrl = location.href.split("#")[0];
    const target = document.querySelector("main"); if (!target) return;
    const top = mountBefore(target);
    const pullMount = { kind: "pull", host: top.host, panels: [], entries: null };
    mount = pullMount;
    const title = element("div", "top"), status = element("div", "status", "Loading KiCad files in this pull request…"), list = element("div", "list");
    title.append(element("div", "title", "KiCad visual review")); top.box.append(title, status, list);
    try {
      const pull = await request("githubPull", { repository: route.repository, number: route.number });
      if (token !== sequence || mount !== pullMount || location.href.split("#")[0] !== pageUrl) return;
      if (!pull.base || !pull.head) throw new Error("GitHub did not provide both comparison revisions.");
      const files = await request("githubFiles", { repository: route.repository, number: route.number,
        expectedFiles: pull.changedFiles, expectedHead:pull.head, expectedBase:pull.baseTip });
      if (token !== sequence || mount !== pullMount || location.href.split("#")[0] !== pageUrl) return;
      if (!files.length) { setStatus(status, "No KiCad schematic or PCB files changed."); return; }
      setStatus(status, `${files.length} KiCad file${files.length === 1 ? "" : "s"} changed. Select a file to compare the browser-rendered revisions.`);
      const launchByCard = new WeakMap();
      const autoOpen = new IntersectionObserver((entries) => {
        if (mount !== pullMount || location.href.split("#")[0] !== pageUrl) return;
        for (const observed of entries) {
          if (!observed.isIntersecting) continue;
          autoOpen.unobserve(observed.target);
          const entry = launchByCard.get(observed.target);
          if (entry?.card === observed.target) entry.launch.click();
        }
      }, { rootMargin: "200px" });
      pullMount.observer = autoOpen;
      pullMount.launchByCard = launchByCard;
      pullMount.entries = [];
      for (const item of files) {
        const path = parse.filePath(item.file), oldFile = parse.filePath(item.oldFile);
        if (!path || !oldFile) continue;
        const requestBody = { repository: route.repository, headRepository: pull.headRepository || route.repository,
          file: path, oldFile, base: pull.base, head: pull.head, status: item.status,
          pullNumber: route.number, pullRepository: route.repository };
        const entry = { path, requestBody, card: null, panel: null, requested: false };
        const launch = button(path, "", () => {
          if (token !== sequence || mount !== pullMount || location.href.split("#")[0] !== pageUrl) return;
          entry.requested = true;
          if (entry.card) autoOpen.unobserve(entry.card);
          reconcilePullCards(pullMount);
          if (entry.panel?.host.isConnected) entry.panel.host.scrollIntoView({ block: "nearest" });
          else setStatus(status, `Waiting for GitHub to load ${path}…`);
        });
        entry.launch = launch;
        list.append(launch);
        pullMount.entries.push(entry);
      }
      reconcilePullCards(pullMount);
    } catch (error) {
      if (token === sequence && mount === pullMount && location.href.split("#")[0] === pageUrl) setStatus(status, error.message, true);
    }
  }
  function reconcilePullCards(pullMount) {
    if (mount !== pullMount || !pullMount.entries) return;
    for (const entry of pullMount.entries) {
      const card = locateFileCard(entry.path);
      const body = findDiffBody(card);
      if (entry.panel && (!entry.panel.host.isConnected || entry.card !== card || entry.panel.hiddenTarget !== body)) {
        disposePanel(entry.panel, pullMount);
        entry.panel = null;
      }
      if (entry.card !== card) {
        if (entry.card) pullMount.observer.unobserve(entry.card);
        entry.card = card;
        if (card) {
          pullMount.launchByCard.set(card, entry);
          if (!entry.requested) pullMount.observer.observe(card);
        }
      }
      if (card && entry.requested && !entry.panel) {
        entry.panel = panelFor(entry.requestBody, body, entry.path, true, card);
        pullMount.panels.push(entry.panel);
      }
    }
  }
  async function maybeClaimCommentDraft() {
    let page;
    try { page = new URL(location.href); } catch { return; }
    if (page.origin !== "https://github.com" || draftClaiming) return;
    const match = /^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(pull|issues|discussions)\/([1-9][0-9]*|new)(?:\/([^?#]*))?$/.exec(page.pathname);
    if (!match) return;
    if (match[3] && !(match[1] === "discussions" && match[2] === "new")) return;
    const discussion = match[1] === "discussions", creatingDiscussion = discussion && match[2] === "new";
    const textarea = document.querySelector(discussion
      ? 'textarea[name="discussion[body]"],textarea[name="comment[body]"],textarea[name="body"],textarea#discussion_body,textarea#new_comment_field'
      : 'textarea[name="comment[body]"],textarea#new_comment_field');
    const title = creatingDiscussion ? document.querySelector('input[name="discussion[title]"],input[name="title"],input#discussion_title') : null;
    if (!textarea?.isConnected || textarea.value || creatingDiscussion && (!title?.isConnected || title.value) ||
        draftAttemptedUrl === page.href) return;
    draftAttemptedUrl = page.href;
    draftClaiming = true;
    try {
      const reply = await chrome.runtime.sendMessage({ type: "claim-comment-draft" });
      const body = reply?.ok && reply.result?.body, heading = reply?.result?.title;
      if (typeof body !== "string" || !body || location.href !== page.href ||
          !textarea.isConnected || textarea.value ||
          creatingDiscussion && (typeof heading !== "string" || !heading || !title?.isConnected || title.value)) return;
      const fill = (node, value, constructor) => {
        const setter = constructor && Object.getOwnPropertyDescriptor(constructor.prototype, "value")?.set;
        if (setter) setter.call(node, value);
        else node.value = value;
        node.dispatchEvent(new Event("input", { bubbles: true }));
      };
      if (creatingDiscussion) fill(title, heading, globalThis.HTMLInputElement);
      fill(textarea, body, globalThis.HTMLTextAreaElement);
      await chrome.runtime.sendMessage({ type: "ack-comment-draft" });
    } catch { draftAttemptedUrl = ""; }
    finally { draftClaiming = false; }
  }
  function check() {
    maybeClaimCommentDraft();
    const url = location.href.split("#")[0];
    if(inlineRequestedUrl!==url){if(mount)clearMount();currentUrl=url;return;}
    const routeOptions={gitlabHosts:location.origin!=='https://github.com'?[location.origin||new URL(url).origin]:[]};
    const route = parse.route(url,routeOptions)||parse.repositoryRoute(url,routeOptions);
    if (url !== currentUrl) { clearMount(); currentUrl = url; if (route?.kind !== "blob") focusPending = false; }
    if (mount?.kind === "pull" && route?.kind === "pull") {
      if (!mount.host.isConnected) {
        const main = document.querySelector("main");
        if (main?.parentNode) main.parentNode.insertBefore(mount.host, main);
      }
      reconcilePullCards(mount);
      return;
    }
    if(mount?.kind==='merge'&&route?.kind==='merge'){
      if(!mount.host.isConnected){const main=document.querySelector('main');if(main?.parentNode)main.parentNode.insertBefore(mount.host,main);}
      return;
    }
    if (mount?.kind === "blob" && route?.kind === "blob") {
      const target = findBlobTarget();
      const panel = mount.panels[0];
      if (target && (panel?.hiddenTarget !== target || !panel.host.isConnected)) {
        disposePanel(panel, mount);
        mount.panels[0] = panelFor(mount.info, target, mount.info.file);
      }
      return;
    }
    if (!route || mount) return;
    const token = sequence;
    if (route.kind === "repository") return;
    else if (route.kind === "merge") activateMerge(route,token);
    else if (route.kind === "blob") activateBlob(route, token);
    else activatePull(route, token);
  }
  const observer = new MutationObserver(() => {
    if (checkTimer) return;
    checkTimer = setTimeout(() => { checkTimer = null; check(); }, 300);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("popstate", check);
  addEventListener("turbo:load", check);
  addEventListener("pjax:end", check);
  addEventListener("page:change", check);
  const repositorySessionLoads=new Map();
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !message || typeof message !== "object") return false;
    if(message.type==='repository-session-cancel'){
      if(sender.tab||typeof message.requestId!=='string')return false;
      const controller=repositorySessionLoads.get(message.requestId);controller?.abort();sendResponse({ok:true});return false;
    }
    function sessionRead(reader){
      const id=message.requestId;
      if(id!==undefined&&(typeof id!=='string'||!/^load-[a-f0-9]{32}$/.test(id)||repositorySessionLoads.has(id)||repositorySessionLoads.size>=32)){sendResponse({ok:false,error:'Invalid session read identifier.'});return true;}
      const controller=new AbortController();if(id)repositorySessionLoads.set(id,controller);
      reader.create({signal:controller.signal}).read(message).then(result=>sendResponse({ok:true,result}),error=>sendResponse({ok:false,error:error.message})).finally(()=>{if(id)repositorySessionLoads.delete(id);});return true;
    }
    if (message.type === 'github-session-read') {
      if(sender.tab || location.origin!=='https://github.com' || !globalThis.KiCadGitHubSessionReader)return false;
      return sessionRead(globalThis.KiCadGitHubSessionReader);
    }
    if (message.type === 'gitlab-session-read') {
      if(sender.tab || location.origin==='https://github.com' || !globalThis.KiCadGitLabSessionReader)return false;
      return sessionRead(globalThis.KiCadGitLabSessionReader);
    }
    if(message.type==='projectLaunchContext'){
      const options={gitlabHosts:location.origin!=='https://github.com'?[location.origin]:[]};
      const route=parse.route(location.href,options),repository=parse.repositoryRoute(location.href,options);
      if(route?.kind==='blob'){sendResponse(embedded());return false;}
      if(repository?.provider==='gitlab'){sendResponse(parse.gitlabPageContext(repository,document));return false;}
      const scripts=[...document.querySelectorAll('script[type="application/json"]')].map(node=>node.textContent);
      sendResponse(repository?{ref:parse.repositoryRef(repository,scripts)}:null);return false;
    }
    if (message.type === "viewerContext") {
      const route = parse.route(location.href,{gitlabHosts:location.origin!=="https://github.com"?[location.origin]:[]});
      const info = route?.kind === "blob" ? parse.blobRequest(route, embedded()) : null;
      sendResponse(info ? { kind: "blob", ...info, url: location.href } : null);
      return false;
    }
    if (message.type === "focusReview") {
      inlineRequestedUrl=location.href.split("#")[0];
      check();
      const focused = Boolean(mount?.host?.isConnected);
      if (focused) mount.host.scrollIntoView({ block: "start" });
      sendResponse({ focused });
      return false;
    }
    if (message.type === "focusInline") {
      const route = parse.route(location.href,{gitlabHosts:location.origin!=="https://github.com"?[location.origin]:[]});
      if (route?.kind !== "blob") { sendResponse({ focused: false }); return false; }
      inlineRequestedUrl=location.href.split("#")[0];
      focusPending = true;
      check();
      const panel = mount?.panels?.[0]?.host;
      const focused = Boolean(panel?.isConnected);
      if (focused) {
        panel.scrollIntoView({ block: "start" });
        focusPending = false;
      }
      sendResponse({ focused });
      return false;
    }
    return false;
  });
  setInterval(check, 1500);
  check();
})();
