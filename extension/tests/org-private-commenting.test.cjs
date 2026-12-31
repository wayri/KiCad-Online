'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto').webcrypto;

test('right-dock Comments tab unhides commentsPane, wires quickCommentButton, and updates count badge', () => {
  const chromeMod = require('../workspace-chrome.js');
  const elements = new Map();
  const makeNode = (tag = 'div', id = '') => {
    const listeners = {};
    const attrs = new Map();
    const classes = new Set();
    const node = {
      tagName: tag.toUpperCase(),
      id,
      hidden: false,
      disabled: false,
      dataset: {},
      children: [],
      parentNode: null,
      get firstChild() { return this.children[0] || null; },
      get lastElementChild() { return this.children.at(-1) || null; },
      get nextSibling() {
        if (!this.parentNode) return null;
        const idx = this.parentNode.children.indexOf(this);
        return idx >= 0 ? this.parentNode.children[idx + 1] || null : null;
      },
      classList: {
        toggle: (c, force) => { if (force === undefined ? !classes.has(c) : force) classes.add(c); else classes.delete(c); },
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        contains: c => classes.has(c)
      },
      append: (...kids) => {
        for (const k of kids) {
          if (!k || typeof k !== 'object') continue;
          if (k.parentNode) k.parentNode.children = k.parentNode.children.filter(x => x !== k);
          k.parentNode = node;
          node.children.push(k);
          if (k.id) elements.set(k.id, k);
        }
      },
      insertBefore: (child, ref) => {
        if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(x => x !== child);
        child.parentNode = node;
        const idx = ref ? node.children.indexOf(ref) : -1;
        if (idx >= 0) node.children.splice(idx, 0, child);
        else node.children.push(child);
        if (child.id) elements.set(child.id, child);
      },
      after: sibling => {
        if (!node.parentNode) return;
        const idx = node.parentNode.children.indexOf(node);
        sibling.parentNode = node.parentNode;
        node.parentNode.children.splice(idx + 1, 0, sibling);
      },
      remove: () => { if (node.parentNode) node.parentNode.children = node.parentNode.children.filter(x => x !== node); node.parentNode = null; },
      removeAttribute: k => attrs.delete(k),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
      removeEventListener: () => {},
      click: () => { if (typeof node.onclick === 'function') node.onclick({ preventDefault() {}, currentTarget: node }); for (const fn of listeners.click || []) fn({ preventDefault() {}, currentTarget: node }); },
      querySelector: () => null,
      querySelectorAll: () => [],
      closest: () => null
    };
    if (id) elements.set(id, node);
    return node;
  };
  const body = makeNode('body');
  const root = makeNode('div', 'reviewWorkspace');
  const frameControls = makeNode('header', 'frameControls');
  const drawingTools = makeNode('aside', 'drawingTools');
  const selectionMode = makeNode('select', 'selectionMode');
  selectionMode.options = [{ textContent: 'All' }, { textContent: 'Parts' }, { textContent: 'Nets' }];
  const designNavigator = makeNode('aside', 'designNavigator');
  const designInspector = makeNode('aside', 'designInspector');
  const propertiesPane = makeNode('section', 'propertiesPane');
  const commentsSidebar = makeNode('aside', 'commentsSidebar');
  commentsSidebar.hidden = true;
  const commentsPane = makeNode('section', 'commentsPane');
  commentsPane.hidden = true;
  commentsSidebar.append(commentsPane);
  designInspector.append(propertiesPane);
  const drawingHost = makeNode('main', 'drawingHost');
  root.append(designNavigator, drawingHost, designInspector, commentsSidebar);
  body.append(frameControls, drawingTools, root);

  const doc = {
    body,
    readyState: 'complete',
    createElement: tag => makeNode(tag),
    createTextNode: text => ({ textContent: text }),
    getElementById: id => elements.get(id) || null,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  let activated = 0, deactivated = 0, quickAdded = 0, rightDockRef = null;
  const ui = chromeMod.install(doc, { location: { search: '' }, addEventListener() {}, removeEventListener() {} }, {
    pcb: true,
    hasSheets: () => true,
    setRightDock: api => { rightDockRef = api; },
    activateComments: () => { activated++; },
    deactivateComments: () => { deactivated++; },
    quickAddComment: () => { quickAdded++; }
  });
  assert.ok(ui);
  const tabComments = elements.get('rightTab-comments');
  const tabInspect = elements.get('rightTab-inspect');
  const quickBtn = elements.get('quickCommentButton');
  assert.ok(tabComments && tabInspect && quickBtn);

  tabComments.click();
  assert.equal(commentsSidebar.hidden, false);
  assert.equal(commentsPane.hidden, false);
  assert.equal(propertiesPane.hidden, true);
  assert.equal(activated, 1);

  rightDockRef.setCommentCount(5);
  assert.equal(tabComments.getAttribute('data-count'), '5');

  quickBtn.click();
  assert.equal(quickAdded, 1);

  tabInspect.click();
  assert.equal(commentsSidebar.hidden, true);
  assert.equal(commentsPane.hidden, true);
  assert.equal(propertiesPane.hidden, false);
  assert.equal(deactivated >= 1, true);
});

test('GitHub session reader handles mixed-case repositories (wayri/kero vs wayri/KERO) and private/SSO JSON blob fallback', async () => {
  const readerMod = require('../github-session-reader.js');
  const sha = 'c'.repeat(40);
  const reader = readerMod.create({
    location: { href: 'https://github.com/wayri/KERO' },
    parseHTML: () => [{
      githubWebsiteAccount: 'wayri',
      payload: {
        codeViewRepoRoute: {
          path: '/',
          refInfo: { name: 'main', currentOid: sha },
          tree: {
            items: [{ path: 'KERO.kicad_pro', contentType: 'file' }, { path: 'KERO.kicad_pcb', contentType: 'file' }],
            totalCount: 2,
            truncated: false,
            policyTableComplete: true
          }
        }
      }
    }],
    fetch: async (url, init) => {
      const u = new URL(url);
      if (u.pathname.toLowerCase() === '/wayri/kero') {
        const res = new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
        Object.defineProperty(res, 'url', { value: 'https://github.com/wayri/KERO' });
        return res;
      }
      if (u.pathname.toLowerCase().includes('/raw/')) {
        // Simulate SAML/SSO HTML interstitial or 403 from cross-origin raw.githubusercontent.com
        return new Response('<html>SSO required</html>', { status: 403, headers: { 'content-type': 'text/html' } });
      }
      if (u.pathname.toLowerCase().includes('/blob/') && init?.headers?.Accept === 'application/json') {
        const res = new Response(JSON.stringify({
          payload: { blob: { truncated: false, rawLines: ['(kicad_pcb', '  (version 20240108)', ')'] } }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
        Object.defineProperty(res, 'url', { value: `https://github.com/wayri/KERO/blob/${sha}/KERO.kicad_pcb` });
        return res;
      }
      throw new Error('Unexpected URL: ' + url);
    }
  });

  const policy = await reader.read({ repository: 'wayri/kero', ref: 'HEAD', action: 'policy' });
  assert.equal(policy.account, 'wayri');
  assert.equal(policy.sha, sha);
  assert.equal(policy.source, 'default');

  const file = await reader.read({ repository: 'wayri/kero', ref: sha, action: 'file', path: 'KERO.kicad_pcb', limit: 1024 * 1024 });
  assert.equal(file.sha, sha);
  assert.match(file.content, /^\(kicad_pcb/);
});

test('GitHub API detects Org OAuth restrictions, Fine-Grained PAT limits, [bot] authors, and mixed-case repos', async () => {
  const local = new Map(), session = new Map();
  const area = map => ({
    get: async k => typeof k === 'string' ? { [k]: map.get(k) } : Object.fromEntries([...map]),
    set: async items => { for (const [k, v] of Object.entries(items)) map.set(k, v); },
    remove: async keys => { for (const k of [].concat(keys)) map.delete(k); }
  });
  let responder = async () => new Response('{}', { status: 200 });
  const ctx = vm.createContext({
    chrome: { storage: { local: area(local), session: area(session) } },
    fetch: (url, init) => responder(String(url), init),
    Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, crypto, btoa, atob, setTimeout, clearTimeout
  });
  for (const file of ['managed-policy.js', 'review-comments.js', 'credential-vault.js', 'github-review-api.js']) {
    vm.runInContext(fs.readFileSync(require.resolve('../' + file), 'utf8'), ctx);
  }
  await ctx.KiCadGitHubReviewApi.setToken('gho_org_restricted_token_1234567890');

  // 1. Organization OAuth App Access Restriction
  responder = async () => new Response(JSON.stringify({
    message: 'Although you appear to have the correct authorization credentials, the `AcmeCorp` organization has enabled OAuth App access restrictions.'
  }), { status: 403, headers: { 'content-type': 'application/json' } });
  await assert.rejects(
    () => ctx.KiCadGitHubReviewApi.chatThreadList({ repository: 'AcmeCorp/PrivateBoard', ref: 'main', file: 'board.kicad_pcb', kind: 'issue' }),
    err => /restricts third-party OAuth Apps/i.test(err.message) && /Browser Session/i.test(err.message) && err.orgOAuthRestricted === true
  );

  // 2. Fine-Grained PAT missing Issues permission
  responder = async () => new Response(JSON.stringify({
    message: 'Resource not accessible by personal access token'
  }), { status: 403, headers: { 'content-type': 'application/json' } });
  await assert.rejects(
    () => ctx.KiCadGitHubReviewApi.chatThreadList({ repository: 'AcmeCorp/PrivateBoard', ref: 'main', file: 'board.kicad_pcb', kind: 'issue' }),
    /Fine-Grained PAT|Issues \(Read and write\)|Browser Session/i
  );

  // 3. [bot] authors + mixed-case repository in readThread & chatMessageWrite
  const sha = 'a'.repeat(40);
  responder = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === '/user') return new Response(JSON.stringify({ login: 'org-member' }));
    if (u.pathname === '/repos/acmecorp/privateboard' || u.pathname === '/repos/AcmeCorp/PrivateBoard') {
      return new Response(JSON.stringify({ private: true, full_name: 'AcmeCorp/PrivateBoard', default_branch: 'main', owner: { login: 'AcmeCorp', type: 'Organization' } }));
    }
    if (u.pathname.endsWith('/contents/.kicad-review-policy.json')) {
      return new Response(null, { status: 404 });
    }
    if (u.pathname.endsWith('/contents')) {
      return new Response(JSON.stringify([{ name: 'board.kicad_pcb', path: 'board.kicad_pcb', type: 'file' }]));
    }
    if (u.pathname.endsWith('/git/trees/main')) return new Response(JSON.stringify({ sha, truncated: false, tree: [] }));
    if (u.pathname.endsWith('/issues/12') && (!init?.method || init.method === 'GET')) {
      return new Response(JSON.stringify({
        number: 12, title: 'DRC bot report', state: 'open', locked: false, comments: 1,
        html_url: 'https://github.com/AcmeCorp/PrivateBoard/issues/12',
        user: { login: 'github-actions[bot]' }, body: 'Automated DRC check',
        created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z'
      }));
    }
    if (u.pathname.endsWith('/issues/12/comments') && (!init?.method || init.method === 'GET')) {
      return new Response(JSON.stringify([{
        id: 901, body: 'Bot follow-up', user: { login: 'copilot-swe-agent[bot]' },
        html_url: 'https://github.com/AcmeCorp/PrivateBoard/issues/12#issuecomment-901',
        created_at: '2026-11-01T01:00:00Z', updated_at: '2026-11-01T01:00:00Z'
      }]));
    }
    if (u.pathname.endsWith('/issues/12/comments') && init?.method === 'POST') {
      return new Response(JSON.stringify({
        id: 902, body: JSON.parse(init.body).body, user: { login: 'org-member' },
        html_url: 'https://github.com/AcmeCorp/PrivateBoard/issues/12#issuecomment-902',
        created_at: '2026-11-01T02:00:00Z', updated_at: '2026-11-01T02:00:00Z'
      }), { status: 201 });
    }
    throw new Error('Unexpected URL: ' + url);
  };

  const thread = await ctx.KiCadGitHubReviewApi.readThread({ repository: 'acmecorp/privateboard', ref: sha, file: 'board.kicad_pcb', kind: 'issue', number: 12 });
  assert.equal(thread.author, 'github-actions[bot]');
  assert.equal(thread.comments[0].author, 'copilot-swe-agent[bot]');

  const posted = await ctx.KiCadGitHubReviewApi.chatMessageWrite({
    repository: 'acmecorp/privateboard',
    ref: sha,
    file: 'board.kicad_pcb',
    thread: { kind: 'issue', number: 12 },
    action: 'create',
    body: 'Verified clearance on inner layer.',
    clientMutationId: 'mut_mixed_case_01'
  });
  assert.equal(posted.author, 'org-member');
  assert.equal(posted.number, 12);
});

test('GitHub Browser Session automatically bypasses /issues/new/choose template chooser in org repos', async () => {
  const reviewsMod = require('../github-website-reviews.js');
  const updatedUrls = [];
  let currentTab = { id: 15, status: 'complete', url: 'https://github.com/AcmeOrg/BoardRepo' };
  const sessions = {
    candidates: async () => [{ id: 15, bound: true, url: 'https://github.com/AcmeOrg/BoardRepo' }],
    remember: async () => {},
    recover: async () => true
  };
  const api = {
    runtime: { getManifest: () => ({}) },
    permissions: { contains: async () => true },
    scripting: { executeScript: async () => {} },
    tabs: {
      create: async () => assert.fail('Browser-session creation must use the connected tab'),
      get: async () => currentTab,
      update: async (id, opts) => {
        updatedUrls.push(opts.url);
        const url = opts.url.endsWith('/issues/new') ? opts.url + '/choose' : opts.url;
        currentTab = { id, status: 'complete', url };
        return currentTab;
      },
      remove: async () => {},
      sendMessage: async (_id, msg) => {
        if (msg.action === 'lease-inspect') return { ok: true, result: { safeToNavigate: true } };
        if (msg.action === 'prepare-create') {
          return { ok: true, result: { ticket: 't-1', account: 'alice', repository: 'AcmeOrg/BoardRepo', kind: 'issue', body: msg.body } };
        }
        return { ok: true, result: {} };
      }
    }
  };
  const transport = reviewsMod.createTabTransport({ api, sessions, delay: async () => {} });
  const prepared = await transport.invoke({
    repository: 'acmeorg/boardrepo',
    kind: 'issue',
    title: 'Power rail check',
    body: 'Check +3V3 ripple',
    action: 'prepare-create'
  });
  assert.equal(prepared.ticket, 't-1');
  assert.ok(updatedUrls.includes('https://github.com/acmeorg/boardrepo/issues/new?template=Blank+issue'));
});

test('GitLab zero-token Browser Session verifies policy across >100 root files, creates issues, posts notes, and blocks leaks', async () => {
  const ORIGIN = 'chrome-extension://test-ext/';
  const HOST = 'https://gitlab.corp.example';
  const SHA = 'b'.repeat(40);
  const REPO_CANONICAL = 'HardwareOrg/PowerGroup/ControllerBoard';
  const REPO_LOWER = 'hardwareorg/powergroup/controllerboard';

  const local = new Map(), session = new Map(), granted = new Set([HOST + '/*']);
  let listener;
  const area = map => ({
    get: async key => typeof key === 'string' ? { [key]: map.get(key) } : Object.fromEntries([...map]),
    set: async data => { for (const [k, v] of Object.entries(data)) map.set(k, v); },
    remove: async keys => { for (const k of [].concat(keys)) map.delete(k); },
    setAccessLevel: async () => {}
  });

  // Simulated GitLab DOM & session environment inside the user's open GitLab tab
  let helperTabUrl = `${HOST}/${REPO_CANONICAL}/-/blob/main/controller.kicad_pcb`;
  let createdIssueIid = 0;
  const postedIssueNotes = [];

  let hasCustomPolicyFile = false;
  const sessionReader = require('../gitlab-session-reader.js').create({
    location: { href: helperTabUrl },
    fetch: async (url, init) => {
      assert.equal(init.credentials, 'same-origin');
      assert.equal(init.headers, undefined, 'Zero-token session reads must never send Authorization headers');
      const u = new URL(url);
      if (u.pathname === '/api/v4/user') {
        return new Response(JSON.stringify({ id: 77, username: 'alice.eng' }));
      }
      if (u.pathname === `/api/v4/projects/${encodeURIComponent(REPO_LOWER)}` || u.pathname === `/api/v4/projects/${encodeURIComponent(REPO_CANONICAL)}`) {
        return new Response(JSON.stringify({
          id: 501,
          path_with_namespace: REPO_CANONICAL,
          default_branch: 'main',
          issues_access_level: 'enabled'
        }));
      }
      if (u.pathname.endsWith('/repository/commits/main')) {
        return new Response(JSON.stringify({ id: SHA }));
      }
      if (u.pathname.endsWith('/repository/tree')) {
        const page = u.searchParams.get('page') || '1';
        if (page === '1') {
          const entries = Array.from({ length: 100 }, (_, i) => ({ name: `part_${i}.kicad_sym`, path: `part_${i}.kicad_sym`, type: 'blob', mode: '100644' }));
          return new Response(JSON.stringify(entries), { headers: { 'x-next-page': '2' } });
        }
        return new Response(JSON.stringify([
          { name: 'controller.kicad_pcb', path: 'controller.kicad_pcb', type: 'blob', mode: '100644' }
        ]));
      }
      if (u.pathname.includes('/repository/files/.kicad-review-policy.json')) {
        if (!hasCustomPolicyFile) return new Response(null, { status: 404 });
        const policyContent = Buffer.from(JSON.stringify({
          schemaVersion: 1,
          commenting: { mode: 'allowlist', allowlist: ['alice.eng'] }
        })).toString('base64');
        return new Response(JSON.stringify({ file_path: '.kicad-review-policy.json', content: policyContent, encoding: 'base64' }));
      }
      if (u.pathname.endsWith('/issues') && (!init.method || init.method === 'GET')) {
        return new Response(JSON.stringify([{
          iid: 14, title: 'Org hardware review', state: 'opened', discussion_locked: false,
          author: { username: 'ci-bot' }, description: 'Initial check',
          web_url: `${HOST}/${REPO_CANONICAL}/-/issues/14`,
          created_at: '2026-11-05T10:00:00Z', updated_at: '2026-11-05T10:00:00Z'
        }]));
      }
      if (u.pathname.endsWith('/issues/14')) {
        return new Response(JSON.stringify({
          id: 1400, iid: 14, project_id: 501, title: 'Org hardware review', state: 'opened', discussion_locked: false,
          author: { username: 'ci-bot' }, description: 'Initial check',
          web_url: `${HOST}/${REPO_CANONICAL}/-/issues/14`,
          created_at: '2026-11-05T10:00:00Z', updated_at: '2026-11-05T10:00:00Z'
        }));
      }
      if (u.pathname.endsWith('/issues/14/discussions')) {
        return new Response(JSON.stringify(postedIssueNotes.map((n, idx) => ({
          id: 'disc_' + (idx + 1),
          individual_note: true,
          notes: [n]
        }))));
      }
      if (u.pathname.endsWith('/issues/14/notes')) {
        return new Response(JSON.stringify(postedIssueNotes));
      }
      if (u.pathname.endsWith('/members/all')) {
        return new Response(JSON.stringify([{ username: 'alice.eng', name: 'Alice Engineer' }, { username: 'bob.layout', name: 'Bob Layout' }]));
      }
      throw new Error('Unexpected GitLab session URL: ' + url);
    }
  });

  // Wire real gitlab-session-review.js against a lightweight DOM fixture for both New Issue & Issue Note
  function makeGitLabSessionReviewer(getHref, onSubmitCreate, onSubmitComment) {
    let titleVal = '', descVal = '', noteVal = '', switchedToPlainMarkdown = false;
    const rects = () => [{ width: 200, height: 32 }];
    const bodyEl = {};
    const titleInput = {
      value: '', disabled: false, readOnly: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, dispatchEvent() {},
      getAttribute: k => k === 'name' ? 'issue[title]' : null
    };
    const descArea = {
      value: '', disabled: false, readOnly: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, dispatchEvent() {},
      getAttribute: k => k === 'name' ? 'issue[description]' : null
    };
    const noteArea = {
      value: '', disabled: false, readOnly: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, dispatchEvent() {},
      getAttribute: k => k === 'name' ? 'note[note]' : null
    };
    const mdSwitchBtn = {
      tagName: 'BUTTON', textContent: 'Switch to plain text editing', disabled: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, getAttribute: () => null,
      click() { switchedToPlainMarkdown = true; }
    };
    const createBtn = {
      tagName: 'BUTTON', type: 'submit', textContent: 'Create issue', disabled: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, getAttribute: () => null,
      click() { titleVal = titleInput.value; descVal = descArea.value; onSubmitCreate(titleVal, descVal); }
    };
    const commentBtn = {
      tagName: 'BUTTON', type: 'submit', textContent: 'Comment', disabled: false, hidden: false, isConnected: true,
      getClientRects: rects, closest: () => null, getAttribute: () => null,
      click() { noteVal = noteArea.value; onSubmitComment(noteVal); }
    };
    const commentForm = {
      parentElement: bodyEl,
      querySelectorAll: sel => {
        if (sel === 'textarea') return [noteArea];
        if (sel.includes('button')) return [commentBtn];
        return [];
      }
    };
    noteArea.parentElement = commentForm;

    const doc = {
      body: bodyEl,
      documentElement: { dataset: {} },
      querySelector: sel => {
        if (sel.includes('meta[name="csrf-token"]')) return { content: 'SUPER_SECRET_GITLAB_CSRF_DO_NOT_LEAK' };
        return null;
      },
      querySelectorAll: sel => {
        const href = getHref();
        const isNew = /\/-\/(?:issues|work_items)\/new$/.test(href);
        const isIssue = /\/-\/(?:issues|work_items)\/\d+$/.test(href);
        if (sel === 'textarea,input,[contenteditable="true"]') return [];
        if (sel === 'button') return [mdSwitchBtn, ...(isNew ? [createBtn] : isIssue ? [commentBtn] : [])];
        if (isNew && sel.includes('issue[title]')) return [titleInput];
        if (isNew && sel.includes('issue[description]')) return [descArea];
        if (isNew && sel.includes('main button')) return [createBtn];
        if (isIssue && sel.includes('note[note]')) return [noteArea];
        return [];
      }
    };
    const jsonRes = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
    const reviewer = require('../gitlab-session-review.js').create({
      location: { get href() { return getHref(); } },
      document: doc,
      crypto,
      fetch: async url => {
        const u = new URL(url);
        if (u.pathname === '/api/v4/user') return jsonRes({ id: 77, username: 'alice.eng' });
        if (u.pathname.endsWith('/members/all')) return jsonRes([{ username: 'alice.eng', name: 'Alice Engineer' }]);
        if (u.pathname.endsWith('/issues/14/discussions')) {
          return jsonRes(postedIssueNotes.map((n, idx) => ({ id: 'disc_' + (idx + 1), individual_note: true, notes: [n] })));
        }
        throw new Error('Unexpected reviewer fetch: ' + url);
      },
      delay: async () => {}
    });
    return { reviewer, wasSwitchedToPlainMarkdown: () => switchedToPlainMarkdown };
  }

  const tabs = new Map([[71, { id: 71, status: 'complete', url: helperTabUrl }]]);
  let nextTabId = 80;
  const tabReviewers = new Map();
  const ensureReviewer = tabId => {
    if (!tabReviewers.has(tabId)) {
      tabReviewers.set(tabId, makeGitLabSessionReviewer(
        () => tabs.get(tabId)?.url || helperTabUrl,
        (title, desc) => {
          createdIssueIid = 25;
          tabs.set(tabId, { id: tabId, status: 'complete', url: `${HOST}/${REPO_CANONICAL}/-/issues/${createdIssueIid}` });
        },
        body => {
          postedIssueNotes.push({
            id: 400 + postedIssueNotes.length + 1,
            body,
            author: { username: 'alice.eng' },
            created_at: '2026-11-05T12:00:00Z',
            updated_at: '2026-11-05T12:00:00Z'
          });
        }
      ));
    }
    return tabReviewers.get(tabId);
  };

  const backgroundFetchUrls = [];
  const chrome = {
    runtime: { id: 'test-ext', getURL: p => ORIGIN + p, onMessage: { addListener: fn => { listener = fn; } }, openOptionsPage: async () => {}, getManifest: () => ({}) },
    action: { onClicked: { addListener() {} } },
    storage: { local: area(local), session: area(session) },
    permissions: { contains: async ({ origins }) => origins.every(o => granted.has(o)), remove: async () => {} },
    scripting: {
      executeScript: async () => {},
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {}
    },
    tabs: {
      query: async () => [...tabs.values()],
      get: async id => { const t = tabs.get(id); if (!t) throw new Error('No tab ' + id); return t; },
      create: async ({ url }) => { const id = ++nextTabId; const t = { id, status: 'complete', url }; tabs.set(id, t); return t; },
      update: async (id, opts) => { const cur = tabs.get(id) || { id, status: 'complete' }; const next = { ...cur, ...opts, status: 'complete' }; tabs.set(id, next); return next; },
      remove: async id => { tabs.delete(id); },
      sendMessage: async (id, msg, opts) => {
        assert.equal(opts.frameId, 0);
        const tab = tabs.get(id);
        assert.ok(tab, 'Target tab must exist');
        if (msg.type === 'gitlab-session-read') {
          const reader = require('../gitlab-session-reader.js').create({
            location: { href: tab.url },
            fetch: (u, init) => sessionReader.read({ ...msg, url: String(u) }).then(() => { throw new Error('unreachable'); })
          });
          void reader;
          return { ok: true, result: await sessionReader.read(msg) };
        }
        if (msg.type === 'gitlab-session-review') {
          const { reviewer } = ensureReviewer(id);
          try { return { ok: true, result: await reviewer.dispatch(msg) }; }
          catch (err) { return { ok: false, error: err.message, ...(err.code ? { code: err.code } : {}) }; }
        }
        throw new Error('Unexpected tab message type: ' + msg.type);
      }
    }
  };

  const ctx = vm.createContext({
    chrome, URL, URLSearchParams, TextEncoder, TextDecoder, crypto, AbortController,
    setTimeout, clearTimeout, btoa, atob, Response, Headers,
    fetch: async url => {
      const s = String(url);
      if (s.startsWith(ORIGIN)) return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
      backgroundFetchUrls.push(s);
      throw new Error('Unexpected background fetch in zero-token mode: ' + s);
    }
  });
  ctx.importScripts = (...names) => names.forEach(name => vm.runInContext(fs.readFileSync(require.resolve('../' + name), 'utf8'), ctx));
  vm.runInContext(fs.readFileSync(require.resolve('../background.js'), 'utf8'), ctx);

  const optionsSender = { id: 'test-ext', url: ORIGIN + 'options.html' };
  const viewerSender = { id: 'test-ext', url: `${ORIGIN}browser-viewer.html?provider=gitlab&host=${encodeURIComponent(HOST)}&repository=${encodeURIComponent(REPO_LOWER)}&head=${SHA}&file=controller.kicad_pcb` };
  const send = (msg, sender = viewerSender) => new Promise(resolve => { if (!listener(msg, sender, resolve)) resolve({ ignored: true }); });

  assert.equal((await send({ type: 'gitlab-host-add', provider: 'gitlab', host: HOST }, optionsSender)).ok, true);

  // 1a. Verify zero-token policy check paginates >100 root entries when .kicad-review-policy.json is absent
  const defaultPolicyRes = await send({
    type: 'comment-policy-status',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    reviewTransport: 'website-session'
  });
  assert.equal(defaultPolicyRes.ok, true, defaultPolicyRes.error);
  assert.equal(defaultPolicyRes.result.allowed, true);
  assert.equal(defaultPolicyRes.result.login, 'alice.eng');

  // 1b. Verify explicit .kicad-review-policy.json allowlist over zero-token Browser Session
  hasCustomPolicyFile = true;
  const policyRes = await send({
    type: 'comment-policy-status',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    reviewTransport: 'website-session'
  });
  assert.equal(policyRes.ok, true, policyRes.error);
  assert.equal(policyRes.result.allowed, true);
  assert.equal(policyRes.result.login, 'alice.eng');

  // 2. Verify zero-token readThread computes capabilities.create & capabilities.reply = true
  const threadRes = await send({
    type: 'github-thread-read',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    ref: SHA,
    file: 'controller.kicad_pcb',
    kind: 'issue',
    number: 14,
    includeCapabilities: true,
    reviewTransport: 'website-session'
  });
  assert.equal(threadRes.ok, true, threadRes.error);
  assert.equal(threadRes.result.capabilities.create, true);
  assert.equal(threadRes.result.capabilities.reply, true);

  // 3. Verify zero-token New Issue creation via GitLab Browser Session + idempotency receipt
  const note = {
    id: 'note-gl-session-1',
    text: 'Add Kelvin sense trace for U4 current shunt.',
    severity: 'major',
    state: 'open',
    createdAt: '2026-11-05T11:30:00Z',
    updatedAt: '2026-11-05T11:30:00Z',
    anchor: { provider: 'gitlab', host: HOST, repository: REPO_LOWER, ref: SHA, file: 'controller.kicad_pcb' }
  };
  const createRes = await send({
    type: 'comment-publish',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    destination: 'new-issue',
    title: 'U4 Kelvin sense routing',
    comment: note,
    confirmedSend: true,
    reviewTransport: 'website-session'
  });
  assert.equal(createRes.ok, true, createRes.error);
  assert.equal(createRes.result.remoteRef.number, 25);
  assert.match(createRes.result.remoteRef.url, /\/-\/issues\/25$/);

  // Duplicate retry with same ID must return idempotent receipt without creating a second issue
  const dupCreate = await send({
    type: 'comment-publish',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    destination: 'new-issue',
    title: 'U4 Kelvin sense routing',
    comment: note,
    confirmedSend: true,
    reviewTransport: 'website-session'
  });
  assert.equal(dupCreate.ok, true, dupCreate.error);
  assert.equal(dupCreate.result.duplicate, true);

  // 4. Verify zero-token comment write to existing issue #14 via chat-message-write
  for (const k of [...local.keys()]) if (k.startsWith('kivi:publication-budget:')) local.delete(k);
  const chatRes = await send({
    type: 'chat-message-write',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    ref: SHA,
    file: 'controller.kicad_pcb',
    thread: { kind: 'issue', number: 14 },
    action: 'create',
    body: 'Confirmed layout fix in rev B.',
    clientMutationId: 'gl_chat_mut_0001',
    confirmedSend: true,
    reviewTransport: 'website-session'
  });
  assert.equal(chatRes.ok, true, chatRes.error);
  assert.equal(chatRes.result.number, 14);
  assert.equal(postedIssueNotes.length, 1);
  assert.match(postedIssueNotes[0].body, /Confirmed layout fix in rev B\./);

  // 5. Verify open-comment-draft returns both work_items url and classicIssueUrl
  const handoff = await send({
    type: 'open-comment-draft',
    websiteHandoff: true,
    destination: 'issue',
    comment: note
  });
  assert.equal(handoff.ok, true, handoff.error);
  assert.match(handoff.result.url, /\/-\/work_items\/new\?/);
  assert.match(handoff.result.classicIssueUrl, /\/-\/issues\/new\?/);

  // 6. Security checks: cross-repo sender blocked, private media upload blocked, managed policy blocks writes, zero CSRF/cookie leakage
  const wrongViewer = { id: 'test-ext', url: `${ORIGIN}browser-viewer.html?provider=gitlab&host=${encodeURIComponent(HOST)}&repository=other/repo&head=${SHA}&file=controller.kicad_pcb` };
  const blockedCrossRepo = await send({
    type: 'chat-message-write',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    ref: SHA,
    file: 'controller.kicad_pcb',
    thread: { kind: 'issue', number: 14 },
    action: 'create',
    body: 'Cross-repo attempt',
    clientMutationId: 'gl_chat_mut_cross',
    confirmedSend: true,
    reviewTransport: 'website-session'
  }, wrongViewer);
  assert.equal(blockedCrossRepo.ok, false);

  const blockedCapture = await send({
    type: 'comment-publish',
    provider: 'gitlab',
    host: HOST,
    repository: REPO_LOWER,
    destination: 'issue',
    number: 14,
    comment: { ...note, id: 'note-with-cap', capture: { mime: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', width: 1, height: 1 } },
    confirmedSend: true,
    reviewTransport: 'website-session'
  });
  assert.equal(blockedCapture.ok, false);
  assert.match(blockedCapture.error, /Post without upload/i);

  assert.deepEqual(backgroundFetchUrls, [], 'Zero background network calls were made during Browser Session mode');
  const serializedStorage = JSON.stringify([...local, ...session]);
  assert.equal(serializedStorage.includes('SUPER_SECRET_GITLAB_CSRF_DO_NOT_LEAK'), false, 'CSRF token must never enter extension storage');
});
