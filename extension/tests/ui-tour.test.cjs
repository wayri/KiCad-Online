'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const KiCadUITour = require('../ui-tour.js');
const { mountNavigationHelp } = require('../review-workspace.js');

class MockElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.className = '';
    this.id = '';
    this.textContent = '';
    this.hidden = false;
    this.open = false;
    this.disabled = false;
    this._rect = { left: 20, top: 20, width: 120, height: 32, right: 140, bottom: 52 };
    this.classList = {
      _set: new Set(),
      add: (...names) => names.forEach(n => this.classList._set.add(n)),
      remove: (...names) => names.forEach(n => this.classList._set.delete(n)),
      contains: n => this.classList._set.has(n),
      toggle: (n, v) => {
        const on = v === undefined ? !this.classList._set.has(n) : Boolean(v);
        if (on) this.classList._set.add(n); else this.classList._set.delete(n);
        return on;
      }
    };
  }
  append(...nodes) {
    for (const node of nodes) {
      if (!node) continue;
      node.remove?.();
      node.parent = this;
      node.parentElement = this;
      this.children.push(node);
    }
  }
  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter(c => c !== this);
      this.parent = null;
      this.parentElement = null;
    }
  }
  replaceChildren(...nodes) {
    for (const c of [...this.children]) c.remove();
    this.append(...nodes);
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) {
    if (!this.listeners[type]) return;
    this.listeners[type] = fn ? this.listeners[type].filter(f => f !== fn) : [];
  }
  focus() { this.ownerDocument.activeElement = this; }
  showModal() { this.open = true; this.modal = true; }
  close() { this.open = false; for (const fn of this.listeners.close || []) fn({}); }
  getBoundingClientRect() { return this._rect; }
  matches(selector) {
    const sel = selector.trim();
    if (sel === 'dialog[open]') return this.tagName === 'DIALOG' && this.open;
    if (sel.startsWith('#') && !/[\s>.]/.test(sel)) return this.id === sel.slice(1);
    if (sel.startsWith('.') && !/[\s>#]/.test(sel)) {
      const cls = sel.slice(1);
      return this.className.split(/\s+/).includes(cls) || this.classList.contains(cls);
    }
    if (sel === 'summary') return this.tagName === 'SUMMARY';
    return false;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const groups = selector.split(',').map(s => s.trim()).filter(Boolean);
    const out = [];
    const visit = node => {
      for (const child of node.children) {
        if (groups.some(g => matchPath(child, g))) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
}

function matchPath(node, selector) {
  const parts = selector.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return node.matches(parts[0]);
  if (!node.matches(parts.at(-1))) return false;
  let cur = node.parent;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (cur && !cur.matches(parts[i])) cur = cur.parent;
    if (!cur) return false;
    cur = cur.parent;
  }
  return true;
}

function createEnvironment(extraHost = {}) {
  const store = new Map();
  const docListeners = {};
  const doc = {
    activeElement: null,
    documentElement: { clientWidth: 1280, clientHeight: 800 },
    createElement(tag) { return new MockElement(tag, this); },
    addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      if (!docListeners[type]) return;
      docListeners[type] = fn ? docListeners[type].filter(f => f !== fn) : [];
    },
    getElementById(id) { return this.body.querySelector('#' + id); },
    querySelector(sel) { return this.body.querySelector(sel); },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    dispatchKey(key) {
      let prevented = false;
      for (const fn of [...(docListeners.keydown || [])]) {
        fn({ key, preventDefault() { prevented = true; }, stopPropagation() {} });
      }
      return prevented;
    }
  };
  doc.body = doc.createElement('body');
  const host = {
    innerWidth: 1280,
    innerHeight: 800,
    document: doc,
    navigator: { webdriver: false },
    localStorage: {
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    addEventListener() {},
    removeEventListener() {},
    ...extraHost
  };
  host.parent = extraHost.parent || host;
  return { doc, host, store };
}

function populateWorkspaceControls(doc, { includeHierarchy = true } = {}) {
  const topBar = doc.createElement('header'); topBar.id = 'standaloneTopBar';
  const views = doc.createElement('nav'); views.className = 'workspace-view-navigation';
  views._rect = { left: 120, top: 8, width: 280, height: 30, right: 400, bottom: 38 };
  const search = doc.createElement('input'); search.id = 'universalSearch';
  search._rect = { left: 460, top: 8, width: 320, height: 30, right: 780, bottom: 38 };
  topBar.append(views, search);

  const frame = doc.createElement('header'); frame.id = 'frameControls';
  frame._rect = { left: 0, top: 42, width: 1280, height: 34, right: 1280, bottom: 76 };

  const sheets = doc.createElement('button'); sheets.id = 'openSheetsPanel';
  sheets.hidden = !includeHierarchy;
  sheets._rect = { left: 6, top: 90, width: 32, height: 32, right: 38, bottom: 122 };

  const rightDock = doc.createElement('div'); rightDock.id = 'rightDockTabs';
  rightDock._rect = { left: 1240, top: 90, width: 36, height: 240, right: 1276, bottom: 330 };

  const helpHolder = doc.createElement('div');
  const helpContent = doc.createElement('details');
  helpContent.append(doc.createElement('summary'));
  doc.body.append(topBar, frame, sheets, rightDock, helpHolder, helpContent);
  const help = mountNavigationHelp(doc, helpHolder, helpContent);
  const helpBtn = doc.getElementById('navigationHelpButton');
  helpBtn._rect = { left: 1236, top: 8, width: 32, height: 30, right: 1268, bottom: 38 };
  return { help, helpBtn };
}

test('first-open autoStart opens tour, steps through visible controls, and persists completion', () => {
  const { doc, host } = createEnvironment();
  populateWorkspaceControls(doc, { includeHierarchy: false });
  assert.equal(KiCadUITour.hasCompleted(host), false);

  const scheduled = KiCadUITour.autoStart({ document: doc, host, delayMs: 0 });
  assert.equal(scheduled, true);
  assert.equal(KiCadUITour.isOpen(), true);

  const tour = KiCadUITour.current();
  // Hierarchy step is automatically omitted when #openSheetsPanel is hidden (e.g. single-file PCB)
  assert.deepEqual(tour.steps.map(s => s.id), ['views', 'search', 'canvas', 'dock', 'help']);
  assert.equal(doc.getElementById('kicadUiTourStepCount').textContent, '1 / 5');
  assert.equal(doc.getElementById('kicadUiTourBack').disabled, true);
  assert.equal(doc.getElementById('kicadUiTourNext').textContent, 'Next');

  doc.dispatchKey('ArrowRight');
  assert.equal(tour.index, 1);
  assert.equal(doc.getElementById('kicadUiTourBack').disabled, false);

  for (let i = tour.index; i < tour.steps.length - 1; i++) {
    doc.getElementById('kicadUiTourNext').onclick();
  }
  assert.equal(doc.getElementById('kicadUiTourNext').textContent, 'Done');
  doc.getElementById('kicadUiTourNext').onclick();

  assert.equal(KiCadUITour.isOpen(), false);
  assert.equal(doc.getElementById('kicadUiTour'), null);
  assert.equal(KiCadUITour.hasCompleted(host), true);
  assert.equal(KiCadUITour.autoStart({ document: doc, host, delayMs: 0 }), false);
});

test('Skip button and Escape key dismiss immediately and prevent future auto-open', () => {
  for (const method of ['button', 'escape']) {
    const { doc, host, store } = createEnvironment();
    populateWorkspaceControls(doc);
    KiCadUITour.autoStart({ document: doc, host, delayMs: 0 });
    assert.equal(KiCadUITour.isOpen(), true);
    if (method === 'button') doc.getElementById('kicadUiTourSkip').onclick();
    else assert.equal(doc.dispatchKey('Escape'), true);

    assert.equal(KiCadUITour.isOpen(), false);
    assert.equal(KiCadUITour.hasCompleted(host), true);
    assert.equal(JSON.parse(store.get(KiCadUITour.STORAGE_KEY)).status, 'skipped');
    assert.equal(KiCadUITour.autoStart({ document: doc, host, delayMs: 0 }), false);
  }
});

test('Show Help "?" dialog includes Start UI tour trigger and replays tour even after skip', () => {
  const { doc, host } = createEnvironment();
  const { help, helpBtn } = populateWorkspaceControls(doc);
  KiCadUITour.markCompleted('skipped', host);
  assert.equal(KiCadUITour.hasCompleted(host), true);

  helpBtn.onclick();
  assert.equal(help.isOpen(), true);
  const startTourBtn = doc.getElementById('startUiTourButton');
  assert.ok(startTourBtn, 'Help "?" dialog exposes #startUiTourButton');
  startTourBtn.onclick();

  assert.equal(help.isOpen(), false, 'Help dialog closes before launching tour');
  assert.equal(KiCadUITour.isOpen(), true, 'Tour replays on demand from Help dialog');
  assert.equal(KiCadUITour.current().index, 0);
  KiCadUITour.current().close({ persist: true });
});

test('autoStart skips embedded companion panes and WebDriver automation, while allowing VS Code webviews and same-origin iframe targets', () => {
  // 1. Companion pane suppressed
  const companion = createEnvironment();
  populateWorkspaceControls(companion.doc);
  companion.doc.body.dataset.bomCompanion = 'true';
  assert.equal(KiCadUITour.autoStart({ document: companion.doc, host: companion.host, delayMs: 0 }), false);

  // 2. WebDriver suppressed unless explicitly enabled
  const webdriverEnv = createEnvironment({ navigator: { webdriver: true } });
  populateWorkspaceControls(webdriverEnv.doc);
  assert.equal(KiCadUITour.autoStart({ document: webdriverEnv.doc, host: webdriverEnv.host, delayMs: 0 }), false);

  // 3. VS Code webview (where window.parent !== window, but KiCadVSCodeContext is set) auto-starts properly
  const vscodeEnv = createEnvironment({ parent: {}, KiCadVSCodeContext: { token: 'a'.repeat(48) } });
  populateWorkspaceControls(vscodeEnv.doc);
  assert.equal(KiCadUITour.autoStart({ document: vscodeEnv.doc, host: vscodeEnv.host, delayMs: 0 }), true);
  KiCadUITour.current().close();

  // 4. Same-origin inner viewer frame skips duplicate autoStart, while cross-origin inline GitHub/GitLab embed auto-starts
  const sameOriginChild = createEnvironment({
    location: { origin: 'chrome-extension://ext-id' },
    parent: { location: { origin: 'chrome-extension://ext-id' } }
  });
  populateWorkspaceControls(sameOriginChild.doc);
  assert.equal(KiCadUITour.autoStart({ document: sameOriginChild.doc, host: sameOriginChild.host, delayMs: 0 }), false);

  const crossOriginParent = {};
  Object.defineProperty(crossOriginParent, 'location', {
    get() { throw new Error('SecurityError: Blocked a frame from accessing a cross-origin frame.'); }
  });
  const githubInlineEnv = createEnvironment({
    location: { origin: 'chrome-extension://ext-id' },
    parent: crossOriginParent
  });
  populateWorkspaceControls(githubInlineEnv.doc);
  assert.equal(KiCadUITour.autoStart({ document: githubInlineEnv.doc, host: githubInlineEnv.host, delayMs: 0 }), true);
  KiCadUITour.current().close();

  // 5. Outer host resolves spotlight targets inside same-origin #primaryViewer iframe
  const outer = createEnvironment();
  const inner = createEnvironment();
  const innerRightDock = inner.doc.createElement('div');
  innerRightDock.id = 'rightDockTabs';
  innerRightDock._rect = { left: 940, top: 50, width: 34, height: 220, right: 974, bottom: 270 };
  inner.doc.body.append(innerRightDock);

  const iframe = outer.doc.createElement('iframe');
  iframe.id = 'primaryViewer';
  iframe.clientLeft = 0;
  iframe.clientTop = 0;
  iframe._rect = { left: 200, top: 44, width: 1000, height: 700, right: 1200, bottom: 744 };
  iframe.contentDocument = inner.doc;
  iframe.contentWindow = inner.host;
  outer.doc.body.append(iframe);

  const resolved = KiCadUITour.resolveTarget(outer.doc, ['#rightDockTabs'], outer.host);
  assert.ok(resolved);
  assert.equal(resolved.rect.left, 1140);
  assert.equal(resolved.rect.top, 94);
});
