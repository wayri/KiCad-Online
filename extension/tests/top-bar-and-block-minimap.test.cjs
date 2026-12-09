const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function runLocalViewerHost(projectOverride, search = '') {
  const nodes = new Map();
  const events = {};
  const storage = new Map();
  const classes = new Set();
  const posted = [];
  class Node {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.value = '';
      this.hidden = false;
      this.disabled = false;
      this.attributes = {};
      this.dataset = {};
      this.files = [];
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.classList = {
        toggle: (n, v) => {
          const on = v === undefined ? !classes.has(n) : Boolean(v);
          if (on) classes.add(n); else classes.delete(n);
          return on;
        },
        add: n => classes.add(n),
        remove: n => classes.delete(n),
        contains: n => classes.has(n)
      };
      this.contentWindow = {
        postMessage: (msg, origin) => posted.push({ id: this._id, msg, origin })
      };
    }
    set id(v) { this._id = v; nodes.set(v, this); }
    get id() { return this._id; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k] ?? null; }
    click() { return this.onclick?.(); }
  }
  const get = id => {
    if (!nodes.has(id)) { const node = new Node(); node.id = id; }
    return nodes.get(id);
  };
  const body = new Node('body');
  const docEl = new Node('html');
  const project = projectOverride || {
    name: 'USB_DAQ_Controller',
    files: [
      { path: 'USB_DAQ_Controller.kicad_sch', content: '(kicad_sch)' },
      { path: 'USB_DAQ_Controller.kicad_pcb', content: '(kicad_pcb)' }
    ],
    assets: []
  };
  const context = {
    URL, URLSearchParams, Set, Map, console,
    history: { replaceState() {} },
    location: new URL('http://localhost/extension/local-viewer.html' + search),
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
    document: {
      getElementById: get,
      createElement: t => new Node(t),
      body,
      documentElement: docEl,
      addEventListener: (t, f) => { events['doc:' + t] = f; }
    },
    addEventListener: (t, f) => { events[t] = f; },
    matchMedia: () => ({ matches: false }),
    KiCadLocalLayout: { install() {} },
    KiCadLocalHandoff: { take: async () => null },
    KiCadLocalImport: {
      readFiles: async () => ({ project }),
      identify: async () => ({ project, ref: 'b'.repeat(40) })
    },
    KiCadLocalProject: { transport: () => ({ scope: 'local/daq' }), drawing: () => true, fabricationFile: () => false },
    KiCadBrowserData: { ...require('../browser-data.js'), rootSheetPath: files => files.find(f => f.path.endsWith('.kicad_sch') || f.path.endsWith('.SchDoc'))?.path || null }
  };
  context.window = context;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../local-viewer.js'), 'utf8'), context);
  return {
    get, events, storage, classes, body, posted,
    async load() {
      get('fileInput').files = [{}];
      await get('fileInput').onchange();
    }
  };
}

test('local-viewer Row 1 hosts project name, Altium badge, view tabs, and bi-directional light/dark theme sync', async () => {
  const host = runLocalViewerHost();
  await host.load();

  assert.equal(host.get('localProjectName').hidden, false);
  assert.equal(host.get('localProjectName').textContent, 'USB_DAQ_Controller');
  assert.equal(host.get('localAltiumBadge').hidden, true, 'Native KiCad project hides Altium badge');
  assert.equal(host.get('localViewTabs').hidden, false);
  assert.equal(host.get('localTabSchematic').getAttribute('aria-pressed'), 'true');
  assert.equal(host.get('localTabLayout').disabled, false);
  assert.equal(host.get('localTab3d').disabled, false);
  assert.match(host.get('primaryViewer').src, /schematic-viewer\.html\?.*headerViews=1/);
  assert.equal(host.body.dataset.uiTheme, 'light', 'Schematic defaults to crisp light UI theme before user override');

  // Switch to Layout and 3D via Row 1 view tabs
  host.get('localTabLayout').click();
  assert.equal(host.get('localTabLayout').getAttribute('aria-pressed'), 'true');
  assert.match(host.get('primaryViewer').src, /pcb-viewer\.html\?.*headerViews=1/);
  assert.equal(host.body.dataset.uiTheme, 'dark', 'PCB layout defaults to dark UI theme before user override');

  host.get('localTab3d').click();
  assert.equal(host.get('localTab3d').getAttribute('aria-pressed'), 'true');
  assert.equal(host.posted.at(-1)?.msg?.command, 'workspace-view');
  assert.equal(host.posted.at(-1)?.msg?.mode, '3d');

  // Toggle theme from Row 1 button -> persists to localStorage and broadcasts to child viewers
  host.get('localTheme').click();
  assert.equal(host.body.dataset.uiTheme, 'light');
  const saved = JSON.parse(host.storage.get('kicad:workspace-theme:v1'));
  assert.equal(saved.uiTheme, 'light');
  assert.ok(host.posted.some(entry => entry.msg?.command === 'set-theme' && entry.msg?.uiTheme === 'light'));

  // Child viewer reporting theme change updates Row 1 theme cleanly
  host.events.message({
    origin: 'http://localhost',
    source: host.get('primaryViewer').contentWindow,
    data: { type: 'kicad-review:theme', uiTheme: 'dark', drawingTheme: 'dark', uiScale: '1.1' }
  });
  assert.equal(host.body.dataset.uiTheme, 'dark');
  assert.equal(host.body.style['--ui-scale'], '1.1');

  // Altium project strips redundant suffix from project title and displays #localAltiumBadge in Row 1
  const altiumHost = runLocalViewerHost({
    name: 'Demo (Experimental · Altium)',
    files: [
      { path: 'Demo.PrjPcb', content: '' },
      { path: 'Main.SchDoc', content: '(kicad_sch)' },
      { path: 'Board.PcbDoc', content: '(kicad_pcb)' }
    ],
    assets: []
  });
  await altiumHost.load();
  assert.equal(altiumHost.get('localProjectName').textContent, 'Demo');
  assert.equal(altiumHost.get('localAltiumBadge').hidden, false);
  assert.equal(altiumHost.get('localAltiumBadge').textContent, 'A!');
});

test('workspace-chrome mounts standalone Row 1 top bar, keeps Row 2 slots fixed across 2D/PCB/3D, and docks left minimap', () => {
  const elements = new Map();
  class Element {
    constructor(tag = 'div') {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.text = '';
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.parentElement = null;
      this.parentNode = null;
      this.classes = new Set();
      this.classList = {
        add: (...ns) => ns.forEach(n => n && this.classes.add(n)),
        remove: (...ns) => ns.forEach(n => this.classes.delete(n)),
        contains: n => this.classes.has(n),
        toggle: (n, on) => {
          const v = on === undefined ? !this.classes.has(n) : Boolean(on);
          if (v) this.classes.add(n); else this.classes.delete(n);
          return v;
        }
      };
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    set id(v) { this.attributes.id = v; elements.set(v, this); }
    get id() { return this.attributes.id || ''; }
    get className() { return [...this.classes].join(' '); }
    set className(v) { this.attributes.class = v; this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
    get textContent() { return this.text + this.children.map(c => c.textContent).join(''); }
    set textContent(v) { this.text = String(v ?? ''); this.children = []; }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.remove?.();
        n.parentElement = this;
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      this.text = '';
      this.append(...nodes);
    }
    remove() {
      const parent = this.parentNode || this.parentElement;
      if (parent) {
        parent.children = parent.children.filter(c => c !== this);
        this.parentElement = null;
        this.parentNode = null;
      }
    }
    insertBefore(node, ref) {
      node.remove?.();
      node.parentElement = this;
      node.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx < 0) this.children.push(node);
      else this.children.splice(idx, 0, node);
      return node;
    }
    after(...nodes) {
      const parent = this.parentNode || this.parentElement;
      if (!parent) return;
      let cursor = parent.children.indexOf(this) + 1;
      for (const n of nodes) {
        if (!n) continue;
        n.remove?.();
        n.parentElement = parent;
        n.parentNode = parent;
        parent.children.splice(cursor++, 0, n);
      }
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
      if (k === 'id') elements.set(String(v), this);
      if (k === 'class') this.className = String(v);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = String(v);
      }
    }
    getAttribute(k) { return this.attributes[k] ?? null; }
    removeAttribute(k) { delete this.attributes[k]; }
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); }
    addEventListener() {}
    click() { if(!this.disabled)return this.onclick?.(); }
    querySelector(sel) {
      for (const c of this.children) {
        if ((sel.startsWith('#') && c.id === sel.slice(1)) || (sel.startsWith('.') && c.classes.has(sel.slice(1))) || c.tagName.toLowerCase() === sel) return c;
        const hit = c.querySelector(sel);
        if (hit) return hit;
      }
      return null;
    }
    querySelectorAll() { return []; }
    contains(target) { return this === target || this.children.some(c => c.contains(target)); }
  }

  const body = new Element('body');
  const stack = [body];
  const html = fs.readFileSync(path.join(__dirname, '../revision-viewer.html'), 'utf8');
  for (const token of html.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (token.startsWith('<!')) continue;
    if (token.startsWith('<')) {
      const tag = token.match(/^<([\w-]+)/)?.[1];
      if (!tag) continue;
      const node = new Element(tag);
      for (const m of token.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(m[1], m[2]);
      node.hidden = /\shidden(?:\s|>)/.test(token);
      stack.at(-1).append(node);
      if (!['input', 'img', 'meta', 'link', 'br', 'hr'].includes(tag)) stack.push(node);
    } else if (token.trim()) {
      stack.at(-1).text += token.trim();
    }
  }
  const altiumBadge = new Element('span');
  altiumBadge.id = 'altiumExperimentalBadge';
  altiumBadge.textContent = 'Experimental · Altium';
  elements.get('frameControls').append(altiumBadge);
  const frameActions = elements.get('frameControls').querySelector('.frame-actions');
  const searchHolder=new Element('div');searchHolder.classList.add('workspace-search-holder');
  const projectSearch=new Element('input');projectSearch.value='ST01_OUT';searchHolder.append(projectSearch);
  const selMode = new Element('select');
  selMode.id = 'selectionMode';
  const dpBtn = new Element('button');
  dpBtn.id = 'highlightDifferentialPair';
  const rotateCCW = new Element('button');
  rotateCCW.id = 'rotateViewCCW';
  const rotateCW = new Element('button');
  rotateCW.id = 'rotateViewCW';
  const terminalNumbers=new Element('button');terminalNumbers.id='terminalNumbersButton';
  const commentMarkers=new Element('button');commentMarkers.id='toggleCommentMarkers';
  frameActions.append(selMode, dpBtn, rotateCCW, rotateCW,terminalNumbers,commentMarkers);
  const download = new Element('button');download.id='downloadDrawing';elements.get('drawingTools').append(download);
  const variantRibbon = new Element('div');variantRibbon.className='variant-ribbon';variantRibbon.classList.add('variant-ribbon');
  const variantSelect=new Element('select');variantSelect.id='variantSelect';variantRibbon.append(variantSelect);
  const sheetNavigation=new Element('nav');sheetNavigation.id='topSheetNavigation';
  const sheetInstance=new Element('select');sheetInstance.classList.add('sheet-instance-select');
  const allSheets=new Element('button');allSheets.id='allSheetPagesButton';
  const variables=new Element('button');variables.id='schematicVariablesButton';
  elements.get('frameControls').append(sheetNavigation,sheetInstance,variantRibbon,allSheets,variables);

  const pointerHandlers = new Map();
  const doc = {
    body,
    getElementById: id => elements.get(id) || null,
    createElement: tag => new Element(tag),
    createTextNode: text => { const t = new Element('#text'); t.text = String(text ?? ''); return t; },
    querySelector: sel => body.querySelector(sel),
    addEventListener: (type, handler) => pointerHandlers.set(type, handler)
  };
  elements.get('mode3d').hidden = true;
  elements.get('mode3d').setAttribute('aria-pressed', 'false');
  const powerTree=new Element('section');powerTree.id='powerPane';powerTree.hidden=true;elements.get('designInspector').append(powerTree);
  let fastPIHolder,powerRenders=0,impedanceRuns=0;
  const impedancePane=new Element('section');impedancePane.id='traceImpedancePane';elements.get('designInspector').append(impedancePane);
  const impedance=new Element('button');impedance.id='openTraceImpedance';impedance.onclick=()=>{impedanceRuns++;controller.rightDock.activate('impedance');};elements.get('frameControls').append(impedance);
  const fastPI=new Element('button');fastPI.id='openFastPI';elements.get('drawingTools').append(fastPI);
  const controller = {
    pcb: false,
    hasSheets: () => true,
    renderPowerTree(){ powerRenders++; },
    openFastPI(holder){ fastPIHolder=holder; },
    closeFastPI(){ fastPIHolder=null; },
    setRightDock(d) { this.rightDock = d; }
  };
  let onDockChange, storedPanels=JSON.stringify({leftOpen:true,leftPinned:true,rightOpen:true,rightPinned:true});
  const compact = { matches:false, addEventListener(_type, handler){ onDockChange=handler; } };
  const host = {
    location: { search: '?file=Flight_Computer.kicad_sch' },
    matchMedia: () => compact,
    localStorage:{ getItem:()=>storedPanels, setItem:(_key,value)=>{storedPanels=value;} },
    addEventListener() {},
    KiCadUIIcons: require('../ui-icons.js')
  };
  const { install } = require('../workspace-chrome.js');
  const chromeApi = install(doc, host, controller);

  // Row 1 standalone top bar owns project name, Altium badge, and view navigation (not #frameControls)
  const topBar = elements.get('standaloneTopBar');
  elements.get('frameControls').append(searchHolder);
  chromeApi.reconcile();
  assert.ok(topBar.contains(projectSearch));
  assert.equal(elements.get('frameControls').contains(projectSearch),false);
  const toolbar = elements.get('frameControls');
  assert.ok(topBar, 'Standalone viewer mounts #standaloneTopBar');
  assert.equal(toolbar.parentNode.children.indexOf(topBar) < toolbar.parentNode.children.indexOf(toolbar), true, '#standaloneTopBar sits above #frameControls');
  assert.equal(elements.get('standaloneProjectName').textContent, 'Flight_Computer');
  assert.equal(topBar.contains(altiumBadge), true, 'Altium badge lives in Row 1 top bar');
  assert.equal(toolbar.contains(altiumBadge), false, 'Altium badge never shifts Row 2');
  assert.ok(topBar.querySelector('.workspace-view-navigation'), 'View tabs live in Row 1 top bar');
  assert.equal(toolbar.querySelector('.workspace-view-navigation'), null, 'View tabs removed from Row 2');

  // Row 2 fixed slots on Schematic: PCB-only buttons stay visible (hidden=false) and disabled in-place
  assert.equal(elements.get('topNetNamesButton').hidden, false);
  assert.equal(elements.get('topNetNamesButton').disabled, true);
  assert.equal(elements.get('populationHighlight').hidden, false);
  assert.equal(elements.get('populationHighlight').disabled, true);
  assert.equal(toolbar.contains(elements.get('highlightDifferentialPair')), false, 'Highlight DP stays out of Row 2');
  assert.equal(elements.get('drawingTools').hidden, true);

  const tabs = elements.get('rightDockTabs');
  const inspect = elements.get('rightTab-inspect');
  const inspector = elements.get('designInspector');
  assert.equal(tabs.parentNode.parentNode, elements.get('reviewWorkspace'));
  assert.equal(inspector.contains(tabs), false);
  assert.deepEqual(tabs.children.map(group=>group.children.map(tab=>tab.id)),[
    ['rightTab-inspect','rightTab-explorer','rightTab-layers'],
    ['rightTab-impedance'],
    ['rightTab-comments'],
    ['rightTab-power','rightTab-si']
  ]);
  const powerTab=elements.get('rightTab-power');
  let focusedTab;
  powerTab.focus=()=>{focusedTab=powerTab;};
  const commentsTab=elements.get('rightTab-comments');
  commentsTab.focus=()=>{focusedTab=commentsTab;};
  elements.get('rightTab-explorer').onkeydown({key:'ArrowDown',preventDefault(){}});
  assert.equal(focusedTab,commentsTab,'keyboard navigation skips hidden Layers and impedance');
  commentsTab.onkeydown({key:'ArrowDown',preventDefault(){}});
  assert.equal(focusedTab,powerTab);
  assert.equal(powerTab.tabIndex,0,'Fast DC drop is the final panel tab');
  assert.equal(download.parentNode.parentNode, tabs.parentNode);
  assert.equal(tabs.parentNode.children.at(-1).children.at(-1),download);
  assert.equal(variantRibbon.contains(variantSelect),true);
  assert.equal(variantRibbon.parentNode,frameActions);
  const inspectTools=selMode.parentNode;
  const drawingComments=frameActions.querySelector('.workspace-comment-group');
  assert.deepEqual(inspectTools.children.slice(-2).map(node=>node.id),['topNetNamesButton','terminalNumbersButton']);
  assert.deepEqual(drawingComments.children.map(node=>node.id),['quickCommentButton','toggleCommentMarkers']);
  assert.equal(inspectTools.nextSibling,drawingComments);
  const sheetTools=allSheets.parentNode;
  assert.deepEqual(frameActions.children.filter(node=>[elements.get('fitDrawing').parentNode,sheetNavigation,sheetInstance,variantRibbon,inspectTools,sheetTools].includes(node)),[
    elements.get('fitDrawing').parentNode,sheetNavigation,sheetInstance,variantRibbon,inspectTools,sheetTools
  ]);
  assert.equal(sheetTools.children.indexOf(allSheets)+1,sheetTools.children.indexOf(variables));
  assert.equal(elements.has('rightTab-setup'),false);
  assert.equal(elements.has('setupContainer'),false);
  assert.equal(elements.get('viewerSettings').hidden,true);

  assert.equal(elements.get('designNavigator').hidden, true, 'Previously pinned Sheets starts closed');
  assert.equal(inspector.hidden, true, 'Previously pinned Properties starts closed');
  assert.equal(tabs.hidden, false);
  assert.equal(inspect.getAttribute('aria-selected'), 'false');
  inspect.onclick();
  assert.equal(inspector.hidden, false);
  assert.equal(inspect.getAttribute('aria-selected'), 'true');
  assert.equal(elements.get('highlightBarSlot').parentNode, elements.get('drawingHost'));

  // Left minimap dock lives inside #designNavigator and stays visible across Schematic, PCB, and 3D
  const nav = elements.get('designNavigator');
  const leftMinimapDock = elements.get('leftMinimapDock');
  assert.ok(leftMinimapDock && nav.contains(leftMinimapDock), '#leftMinimapDock is mounted inside left-most #designNavigator');
  const leftPin=elements.get('workspacePin-left'),rightPin=elements.get('workspacePin-right');
  const outside={target:elements.get('drawingHost')};
  for(const [pin,panel,reopen] of [
    [rightPin,inspector,inspect],
    [leftPin,nav,body.querySelector('.workspace-panel-rail-left').children[0]]
  ]){
    assert.equal(pin.getAttribute('aria-pressed'),'true');
    pin.onclick();
    assert.equal(pin.getAttribute('aria-pressed'),'false');
    assert.equal(panel.getAttribute('data-dock-floating'),'true');
    pointerHandlers.get('pointerdown')({target:pin});
    assert.equal(panel.hidden,false);
    pointerHandlers.get('pointerdown')(outside);
    assert.equal(panel.hidden,true);
    reopen.onclick();
    pin.onclick();
    assert.equal(panel.getAttribute('data-dock-floating'),'false');
    pointerHandlers.get('pointerdown')(outside);
    assert.equal(panel.hidden,false);
  }
  assert.equal(JSON.parse(storedPanels).leftPinned,true);
  assert.equal(JSON.parse(storedPanels).rightPinned,true);
  compact.matches=true;onDockChange();
  assert.equal(nav.hidden,false);
  assert.equal(inspector.hidden,true);
  inspect.onclick();
  assert.equal(nav.hidden,true);
  assert.equal(inspector.hidden,false);
  compact.matches=false;onDockChange();
  assert.equal(nav.hidden,false);
  assert.equal(inspector.hidden,false);
  assert.equal(nav.hidden, false);

  const comments=elements.get('rightTab-comments');
  comments.onclick();
  assert.equal(comments.getAttribute('aria-selected'),'true');
  assert.equal(controller.rightDock.allowsAutomaticInspection(),false);
  pointerHandlers.get('pointerdown')(outside);
  assert.equal(inspector.hidden,false);
  assert.equal(comments.getAttribute('aria-selected'),'true');
  rightPin.onclick();
  assert.equal(controller.rightDock.allowsAutomaticInspection(),true);
  const confirmationButton=new Element('button');
  confirmationButton.closest=selector=>selector.includes('dialog.comment-post-review[open]')?confirmationButton:null;
  pointerHandlers.get('pointerdown')({target:confirmationButton});
  assert.equal(inspector.hidden,false,'Terms confirmation keeps the unpinned Comments panel open');
  rightPin.onclick();
  controller.rightDock.activate('inspect');
  assert.equal(controller.rightDock.allowsAutomaticInspection(),true);

  const explorer=elements.get('rightTab-explorer');
  controller.rightDock.activate('explorer','files');
  doc.body.setAttribute('data-review-panes-hidden','true');
  controller.rightDock.syncReviewPanes();
  assert.equal(explorer.hidden,true);
  assert.equal(comments.hidden,true);
  assert.equal(inspector.hidden,true);
  controller.rightDock.activate('comments');
  controller.rightDock.activate('explorer','files');
  assert.equal(inspector.hidden,true,'hidden panels cannot reopen programmatically');
  doc.body.removeAttribute('data-review-panes-hidden');
  controller.rightDock.syncReviewPanes();
  assert.equal(explorer.hidden,false);
  assert.equal(comments.hidden,false);
  controller.rightDock.activate('inspect');

  const power=elements.get('rightTab-power'),traceTab=elements.get('rightTab-impedance');
  assert.equal(traceTab.hidden,true);
  power.click();
  assert.equal(power.getAttribute('aria-label'),'Fast DC drop');
  assert.equal(powerTree.hidden,true);
  assert.equal(powerRenders,0);
  assert.equal(inspector.querySelector('.fast-pi-layout-notice').hidden,false);
  assert.equal(fastPIHolder,null);
  inspect.click();

  // Transition to PCB Layout -> same buttons stay visible, now enabled
  controller.pcb = true;
  elements.get('mode3d').hidden = false;
  elements.get('mode3d').setAttribute('aria-pressed', 'false');
  chromeApi.reconcile();
  assert.equal(elements.get('topNetNamesButton').hidden, false);
  assert.equal(elements.get('topNetNamesButton').disabled, false);
  assert.equal(elements.get('populationHighlight').hidden, false);
  assert.equal(elements.get('populationHighlight').disabled, false);
  assert.equal(nav.hidden, false, '#designNavigator remains visible on PCB Layout when project has sheets');

  power.click();
  assert.equal(fastPIHolder,elements.get('fastPIContainer'));
  assert.equal(fastPIHolder.parentElement,elements.get('designInspector'));
  assert.equal(fastPIHolder.hidden,false);
  assert.equal(inspector.querySelector('.fast-pi-layout-notice').hidden,true);
  assert.equal(power.getAttribute('aria-selected'),'true');
  assert.equal(power.getAttribute('aria-label'),'Fast DC drop');
  assert.equal(powerTree.hidden,true);
  elements.get('rightTab-explorer').click();
  assert.equal(fastPIHolder,null);
  assert.equal(elements.get('fastPIContainer').hidden,true);
  elements.get('explorerSub-power').click();
  assert.equal(powerTree.hidden,false);
  assert.equal(powerRenders,1);

  // Transition to 3D -> Cluster 1 zoom/rotate/flip group stays visible (no Row 2 jumping) and left panel stays visible
  elements.get('mode3d').setAttribute('aria-pressed', 'true');
  chromeApi.reconcile();
  assert.ok(topBar.contains(projectSearch));
  assert.equal(projectSearch.value,'ST01_OUT');
  const zoomGroup = elements.get('fitDrawing').parentElement;
  assert.equal(zoomGroup.hidden, false, 'Cluster 1 viewport controls remain visible in 3D so Row 2 never shifts');
  assert.equal(nav.hidden, false, '#designNavigator remains visible in 3D when project has sheets');
  power.click();
  assert.equal(fastPIHolder,elements.get('fastPIContainer'));
  assert.equal(traceTab.hidden,false);
  traceTab.click();
  assert.equal(impedanceRuns,1);
  assert.equal(impedancePane.hidden,false);
  assert.equal(traceTab.getAttribute('aria-selected'),'true');
  traceTab.click();
  assert.equal(inspector.hidden,true);
  assert.equal(impedanceRuns,1);
});

test('PCB and 3D workspace share companion schematic block hierarchy and bulk-select block/instance parts and nets', () => {
  const rootSch = `(kicad_sch (version 20250114) (uuid "00000000-0000-0000-0000-000000000001")
    (symbol (lib_id "Device:U") (at 20 20 0) (unit 1) (uuid "sym-u1")
      (property "Reference" "U1") (property "Value" "MCU")
      (instances (project "daq" (path "/00000000-0000-0000-0000-000000000001" (reference "U1") (unit 1)))))
    (sheet (at 60 20) (size 20 15) (uuid "sheet-cha")
      (property "Sheetname" "Channel_A") (property "Sheetfile" "channel.kicad_sch"))
    (sheet (at 60 50) (size 20 15) (uuid "sheet-chb")
      (property "Sheetname" "Channel_B") (property "Sheetfile" "channel.kicad_sch"))
  )`;
  const channelSch = `(kicad_sch (version 20250114) (uuid "00000000-0000-0000-0000-000000000002")
    (lib_symbols (symbol "Device:R" (symbol "R_1_1"
      (pin passive line (at 0 0 0) (length 2.54) (name "1") (number "1"))
      (pin passive line (at 10 0 180) (length 2.54) (name "2") (number "2")))))
    (symbol (lib_id "Device:R") (at 30 30 0) (unit 1) (uuid "sym-r")
      (property "Reference" "R101") (property "Value" "100R")
      (instances (project "daq"
        (path "/00000000-0000-0000-0000-000000000001/sheet-cha" (reference "R101") (unit 1))
        (path "/00000000-0000-0000-0000-000000000001/sheet-chb" (reference "R201") (unit 1)))))
  )`;
  const boardPcb = `(kicad_pcb (version 20240108)
    (net 1 "/Channel_A/SIG")
    (net 2 "/Channel_B/SIG")
    (net 3 "GND")
    (net 4 "VCC_3V3")
    (footprint "Package:QFP" (layer "F.Cu") (at 10 10) (uuid "fp-u1") (path "/sym-u1")
      (property "Reference" "U1") (property "Value" "MCU") (property "Sheetfile" "root.kicad_sch")
      (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 4 "VCC_3V3") (uuid "pad-u1-1")))
    (footprint "Resistor:R_0402" (layer "F.Cu") (at 30 20) (uuid "fp-r101") (path "/sheet-cha/sym-r")
      (property "Reference" "R101") (property "Value" "100R") (property "Sheetfile" "channel.kicad_sch") (property "Sheetname" "/Channel_A/")
      (pad "1" smd rect (at -0.5 0) (size 0.6 0.6) (layers "F.Cu") (net 1 "/Channel_A/SIG") (uuid "pad-r101-1"))
      (pad "2" smd rect (at 0.5 0) (size 0.6 0.6) (layers "F.Cu") (net 3 "GND") (uuid "pad-r101-2")))
    (footprint "Resistor:R_0402" (layer "F.Cu") (at 30 45) (uuid "fp-r201") (path "/sheet-chb/sym-r")
      (property "Reference" "R201") (property "Value" "100R") (property "Sheetfile" "channel.kicad_sch") (property "Sheetname" "/Channel_B/")
      (pad "1" smd rect (at -0.5 0) (size 0.6 0.6) (layers "F.Cu") (net 2 "/Channel_B/SIG") (uuid "pad-r201-1"))
      (pad "2" smd rect (at 0.5 0) (size 0.6 0.6) (layers "F.Cu") (net 3 "GND") (uuid "pad-r201-2")))
    (segment (start 30 20) (end 40 20) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-a"))
    (segment (start 30 45) (end 40 45) (width 0.25) (layer "F.Cu") (net 2) (uuid "seg-b"))
  )`;

  const elements = new Map();
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super();
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attributes = {};
      this.dataset = {};
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.text = '';
      this.parentElement = null;
      this.classes = new Set();
      this.classList = {
        toggle: (n, on) => { const v = on ?? !this.classes.has(n); if (v) this.classes.add(n); else this.classes.delete(n); return v; },
        contains: n => this.classes.has(n),
        add: n => this.classes.add(n),
        remove: n => this.classes.delete(n)
      };
    }
    set id(v) { this.attributes.id = v; elements.set(v, this); }
    get id() { return this.attributes.id; }
    get className() { return this.attributes.class || ''; }
    set className(v) { this.attributes.class = v; this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
    set textContent(v) { this.text = String(v); this.children = []; }
    get textContent() { return this.text + this.children.map(c => c.textContent).join(' '); }
    append(...children) { for (const c of children) { c.remove?.(); c.parentElement = this; this.children.push(c); } }
    replaceChildren(...children) { for (const c of this.children) c.parentElement = null; this.text = ''; this.children = []; this.append(...children); }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this); this.parentElement = null; }
    insertBefore(c, r) { c.remove?.(); c.parentElement = this; const i = r ? this.children.indexOf(r) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); }
    getAttribute(k) { return this.attributes[k] ?? null; }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'id') this.id = v; if (k === 'class') this.className = v; }
    matches(sel) { return sel.startsWith('.') ? this.classes.has(sel.slice(1)) : sel.startsWith('#') ? this.id === sel.slice(1) : this.tagName.toLowerCase() === sel; }
    closest(sel) { for (let n = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null; }
    querySelector(sel) { for (const c of this.children) { if (c.matches(sel)) return c; const q = c.querySelector(sel); if (q) return q; } return null; }
    contains(n) { return n === this || this.children.some(c => c.contains(n)); }
    focus() {}
    click() { return this.onclick?.(); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 1200, height: 800 }; }
  }
  const get = id => { if (!elements.has(id)) { const e = new Element(); e.id = id; } return elements.get(id); };
  const body = new Element('body'), stack = [body];
  const html = fs.readFileSync(path.join(__dirname, '../revision-viewer.html'), 'utf8');
  for (const token of html.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (token.startsWith('<!')) continue;
    if (token.startsWith('<')) {
      const tag = token.match(/^<([\w-]+)/)?.[1]; if (!tag) continue;
      const node = new Element(tag);
      for (const m of token.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(m[1], m[2]);
      node.hidden = /\shidden(?:\s|>)/.test(token);
      stack.at(-1).append(node);
      if (!['input', 'img', 'meta', 'link', 'br', 'hr'].includes(tag)) stack.push(node);
    } else if (token.trim()) stack.at(-1).text += token.trim();
  }
  get('objectFilter').value = 'parts';
  get('severityFilter').value = 'all';
  get('stateFilter').value = 'all';
  get('readFilter').value = 'all';
  get('commentSort').value = 'severity';

  const diff = require('../design-diff.js');
  const designModel = require('../design-model.js');
  const netModelBuilder = require('../net-model.js');
  const pcbRenderer = require('../pcb-renderer.js');
  const schRenderer = require('../schematic-renderer.js');

  const pcbFile = { path: 'board.kicad_pcb', content: boardPcb };
  const schFiles = [
    { path: 'root.kicad_sch', content: rootSch },
    { path: 'channel.kicad_sch', content: channelSch }
  ];
  const pcbDesign = pcbRenderer.build(diff.parse(boardPcb), pcbFile.path);
  const designs = new Map([[pcbFile.path, pcbDesign]]);
  const canvas = new EventTarget();
  canvas.canvas = new Element();
  canvas.visibleLayers = new Set(['F.Cu']);
  canvas.viewport = { camera: new (require('../owned-canvas.js').Camera)(1200, 800) };
  canvas.resize = () => {};
  canvas.draw = () => workspace.draw();
  canvas.setNetHighlight = net => { canvas.netHighlight = net; };
  canvas.setNetHighlights = (nets, opts) => { canvas.highlightNets = nets; canvas.highlightOptions = opts; };
  canvas.layers = { query_point: () => [] };

  const receipts = new Map([['kivi:content-rules', '2026-10-10-terms-1']]);
  const context = {
    URL, URLSearchParams, innerWidth: 1200, innerHeight: 800, EventTarget, CustomEvent, TextEncoder, Map, Set, console,
    crypto: require('node:crypto').webcrypto,
    localStorage: { getItem: k => receipts.get(k) || null, setItem: (k, v) => receipts.set(k, v), removeItem: k => receipts.delete(k) },
    document: {
      hidden: false, body, addEventListener() {}, removeEventListener() {},
      querySelectorAll: () => [],
      querySelector: s => body.querySelector(s),
      getElementById: id => { const n = elements.get(id); return n && body.contains(n) ? n : null; },
      createElement: t => new Element(t),
      createElementNS: (_, t) => new Element(t)
    },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: true }),
    KiCadFileCompatibility: require('../file-compatibility.js'),
    KiCadDesignDiff: diff,
    KiCadCommentFocus: require('../comment-focus.js'),
    KiCadCommentChangeDelta: require('../comment-change-delta.js'),
    KiCadPCBRenderer: pcbRenderer,
    KiCadSchematicRenderer: schRenderer,
    KiCadAnalysisData: require('../analysis-data.js'),
    KiCadSimulationResults: { mount: () => null, openLibrary: require('../analysis-simulation.js').openLibrary },
    KiCadViewState: require('../view-state.js'),
    KiCadBomManager: require('../bom-manager.js'),
    KiCadCommentCompose: require('../comment-compose.js'),
    KiCadReviewTools: require('../review-tools.js'),
    KiCadDesignModel: designModel,
    KiCadNetModel: netModelBuilder,
    KiCadReviewComments: require('../review-comments.js'),
    KiCadBrowserData: require('../browser-data.js'),
    KiCadOwnedCanvas: require('../owned-canvas.js'),
    KiCadRevisionActions: require('../revision-actions.js'),
    KiCadRatsnest: require('../ratsnest.js'),
    KiCadPairedReview: require('../paired-review.js'),
    KiCadBomAnalytics: require('../bom-analytics.js'),
    KiCadOverviewConnectivity: require('../overview-connectivity.js'),
    top: {},
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } }, runtime: { sendMessage: async () => ({ ok: true, result: [] }) } },
    setTimeout, clearTimeout, Blob
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../project-download.js'), 'utf8'), context);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../review-workspace.js'), 'utf8'), context);

  let overviewHighlightEvents = 0;
  const workspace = context.KiCadReviewWorkspace.mount({
    files: [pcbFile],
    repository: 'wayri/daq',
    ref: 'main',
    rootFile: pcbFile.path,
    pcb: true,
    getCanvas: () => canvas,
    currentFile: () => pcbFile.path,
    focus() {},
    openSheet() {},
    getDesigns: () => designs,
    onOverviewHighlights: () => { overviewHighlightEvents++; }
  });
  workspace.attachCanvas(canvas);
  canvas.design = pcbDesign;
  canvas.primitives = pcbDesign.primitives;
  workspace.draw();

  // Before companion schematic arrives, board fallback already derives root.kicad_sch + channel.kicad_sch from footprints
  const fallbackSheets = workspace.overviewSheets();
  assert.equal(fallbackSheets.some(e => e.sheet.path === 'channel.kicad_sch'), true);

  // Feed companion schematic model so PCB and 3D render the exact same multi-sheet / multi-instance block hierarchy
  const snapshot = diff.prepareProject(schFiles, { forConnectivity: true });
  const schModel = designModel.buildProject(schFiles, null, snapshot, { forConnectivity: true });
  const schDesigns = new Map(schFiles.map(f => [f.path, schRenderer.build(diff.preparedFile(snapshot, f.path), f.path)]));
  const schNetModel = netModelBuilder.build(schFiles, schDesigns, snapshot);
  workspace.setCompanionSchematic({ files: schFiles, model: schModel, netModel: schNetModel });

  const entries = Array.from(workspace.overviewSheets());
  assert.deepEqual(entries.map(e => e.sheet.path), ['root.kicad_sch', 'channel.kicad_sch']);
  const channelEntry = entries.find(e => e.sheet.path === 'channel.kicad_sch');
  assert.equal(channelEntry.placements.length, 2, 'Repeated subsheet preserves both Channel_A and Channel_B occurrences on PCB/3D');

  // Whole-block inventory & bulk component selection on PCB
  const wholeInv = workspace.getBlockInventory('channel.kicad_sch');
  assert.equal(wholeInv.partCount, 2);
  assert.deepEqual(Array.from(wholeInv.parts, p => p.reference).sort(), ['R101', 'R201']);
  assert.equal(wholeInv.netCount, 2, 'GND is excluded from default signal net bulk count');
  assert.deepEqual(Array.from(wholeInv.signalNets, n => n.name).sort(), ['/Channel_A/SIG', '/Channel_B/SIG']);

  assert.equal(workspace.selectBlockItems('channel.kicad_sch', { target: 'parts' }), true);
  assert.match(get('selectionStatus').textContent, /2 components highlighted/);
  assert.deepEqual(Array.from(workspace.overviewSelection('channel.kicad_sch').uuids).sort(), ['fp-r101', 'fp-r201']);

  // Single-instance occurrence bulk component selection isolates R201 on Channel_B
  const occB = Array.from(channelEntry.placements).find(p => p.sheetId === 'sheet-chb');
  assert.ok(occB);
  const occInvB = workspace.getBlockInventory('channel.kicad_sch', occB);
  assert.deepEqual(Array.from(occInvB.parts, p => p.reference), ['R201']);
  assert.deepEqual(Array.from(occInvB.signalNets, n => n.name), ['/Channel_B/SIG']);
  assert.equal(workspace.selectBlockItems('channel.kicad_sch', { target: 'parts', occurrence: occB }), true);
  assert.match(get('selectionStatus').textContent, /1 component highlighted/);
  assert.deepEqual(Array.from(workspace.overviewSelection('channel.kicad_sch').uuids), ['fp-r201']);

  // Whole-block bulk net selection highlights non-ground block nets on PCB
  assert.equal(workspace.selectBlockItems('channel.kicad_sch', { target: 'nets' }), true);
  assert.match(get('selectionStatus').textContent, /2 nets highlighted/);
  assert.deepEqual(Array.from(canvas.highlightNets, n => n.name).sort(), ['/Channel_A/SIG', '/Channel_B/SIG']);

  // 3D scene forwarding: bulk selection works identically when 3D scene is active
  let sceneSelection = null;
  const mockScene = {
    setPopulation() {},
    setSelection: sel => { sceneSelection = sel; },
    setSelectionPresentation: sel => { sceneSelection = sel; },
    focusPoint: () => true,
    focusBounds: () => true
  };
  workspace.setScene(mockScene);
  assert.equal(workspace.selectBlockItems('channel.kicad_sch', { target: 'parts' }), true);
  assert.deepEqual(Array.from(sceneSelection.references).sort(), ['R101', 'R201'], '3D scene receives bulk block component references');
  assert.equal(workspace.selectBlockItems('channel.kicad_sch', { target: 'nets' }), true);
  assert.deepEqual(Array.from(sceneSelection.netNames).sort(), ['/Channel_A/SIG', '/Channel_B/SIG'], '3D scene receives bulk block copper net names');
  assert.ok(overviewHighlightEvents > 0);

  workspace.dispose();
});

test('minimap retains classic block-card style and color-coded interblock lines, puts expand arrow ONLY on multi-instance blocks, and sizes Fit uniformly', () => {
  const viewerJs = fs.readFileSync(path.join(__dirname, '../revision-viewer.js'), 'utf8');
  const viewerCss = fs.readFileSync(path.join(__dirname, '../revision-viewer.css'), 'utf8');

  assert.equal(viewerJs.includes('sheet-tree-fold-toggle'), false, 'Non-expandable parent blocks never render a bottom-border fold down-arrow');
  assert.equal(viewerJs.includes('sheet-tree-instance-toggle'), true, 'Multi-instance blocks retain inline expand/collapse arrow');
  assert.equal(viewerJs.includes('sheet-tree-miniature-link'), true, 'Color-coded interblock hierarchy lines are retained');
  assert.equal(viewerJs.includes("miniFit.id='fitSheetTree'"), true, 'Minimap Fit button has stable #fitSheetTree identity');
  assert.equal(viewerJs.includes("miniBulkParts.id='miniBulkParts'"), true, 'Minimap footer exposes bulk Parts action');
  assert.equal(viewerJs.includes("miniBulkNets.id='miniBulkNets'"), true, 'Minimap footer exposes bulk Nets action');
  assert.match(viewerJs, /miniTools\.append\(miniBulkBar\)/, 'Bulk actions share the footer with zoom and folding');
  assert.match(viewerCss, /\.sheet-tree-miniature-tools\s*\{[^}]*flex-wrap:nowrap;[^}]*overflow-x:auto/, 'The footer scrolls horizontally when controls exceed one row');
  assert.match(viewerCss, /--sheet-mini-control-size:calc\(26px \* var\(--ui-scale,1\)\)/, 'Minimap toolbar controls share uniform 26px height');
  assert.match(viewerCss, /\.sheet-tree-miniature-tools button\{height:var\(--sheet-mini-control-size\)!important;min-height:var\(--sheet-mini-control-size\)!important;min-width:calc\(38px/, 'Fit button has proper 26px height and >=38px width matching zoom buttons');
});

