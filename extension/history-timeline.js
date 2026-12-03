/* Read-only commit timeline. All connections come from validated parent IDs. */
((root) => {
  'use strict';
  const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
  const LIMIT = 200;
  const text = (value, length = 16000) => String(value ?? '').slice(0, length);
  const validSHA = value => typeof value === 'string' && SHA.test(value);
  function normalize(commits) {
    const seen = new Set(), result = [];
    for (const source of (Array.isArray(commits) ? commits : []).slice(0, LIMIT)) {
      if (!source || !validSHA(source.sha) || seen.has(source.sha.toLowerCase())) continue;
      const sha = source.sha.toLowerCase(); seen.add(sha);
      const supplied = Array.isArray(source.parents), parents = supplied ? source.parents : [];
      const incomplete = !supplied || source.parentsKnown === false || source.parentsTruncated === true || parents.length > 16 || parents.some(p => !validSHA(p));
      result.push({sha, message: text(source.message), author: text(source.author, 200), date: text(source.date, 100),
        parents: [...new Set(parents.slice(0, 16).filter(validSHA).map(p => p.toLowerCase()))], parentsKnown: !incomplete});
    }
    return result;
  }
  function mount(options) {
    const holder = options.holder, d = holder?.ownerDocument || root.document;
    if (!holder || !d) throw Error('A timeline holder is required.');
    const explorer = root.KiCadRepositoryExplorer || (typeof require === 'function' ? require('./repository-explorer.js') : null);
    if (!explorer?.graphRows) throw Error('Repository graph helper is unavailable.');
    let disposed = false, commits = [], branches = [], currentRef = '', base = '', head = '', rows = [], graph;
    const make = (tag, value, cls) => { const n = d.createElement(tag); if (value !== undefined) n.textContent = value; if (cls) n.className = cls; return n; };
    const svg = (tag, attrs) => { const n = d.createElementNS('http://www.w3.org/2000/svg', tag); for (const [key, value] of Object.entries(attrs)) n.setAttribute(key, String(value)); return n; };
    const invoke = (callback, ...args) => { if (disposed || typeof callback !== 'function') return; try { Promise.resolve(callback(...args)).catch(report); } catch (error) { report(error); } };
    function report(error) { if (!disposed) { status.textContent = error?.message || String(error); if (typeof options.onError === 'function') options.onError(error); } }
    const button = (value, action, cls) => { const n = make('button', value, cls); n.type = 'button'; n.onclick = () => { if (!disposed) action(); }; return n; };
    const labelButton = (control, label) => {control.title = label; control.setAttribute('aria-label', label);};
    function designButton(label, caption, icon, action, role) {
      const control = button(caption, action, 'history-design-action');
      labelButton(control, label);
      control.dataset.action = role;
      if (root.KiCadUIIcons) {
        control.classList.add('has-icon');
        control.replaceChildren(root.KiCadUIIcons.icon(icon), make('span', caption, 'history-action-caption'));
      }
      return control;
    }
    const drawingName = {pcb:'PCB layout', schematic:'schematic'}[options.drawingKind] || 'design';
    const drawingIcon = options.drawingKind === 'pcb' ? 'board' : 'design-sheet';
    const openLabel = 'Open ' + drawingName + ' at this revision';
    const changesLabel = 'Review changes from this revision to the open design';
    const baselineLabel = selected => selected ? 'Clear comparison baseline' : 'Use as comparison baseline';
    const reviewLabel = selected => selected ? 'Clear revision under review' : 'Use as revision under review';
    const page = make('section', undefined, 'history-timeline'); page.setAttribute('aria-label', 'Commit timeline');
    const search = make('input', undefined, 'history-timeline-search');
    search.type = 'search'; search.placeholder = options.onSearchSubmit ? 'Search commits or open a revision' : 'Search commits';
    search.maxLength = 2048;
    search.setAttribute('aria-label', 'Search by repository, message, author, branch or SHA');
    if(options.onSearchSubmit)search.title = 'Press Enter to open a repository URL, commit SHA, or #PR';
    search.setAttribute('aria-keyshortcuts', 'Shift+F10');
    (options.searchHolder || page).append(search);
    const status = make('p', '', 'history-timeline-status'); status.setAttribute('role', 'status'); page.append(status);
    const selectionStatus = make('p','','history-selection-status');
    selectionStatus.hidden = true; selectionStatus.setAttribute('role','status'); page.append(selectionStatus);
    const scroll = make('div', undefined, 'history-timeline-scroll'), list = make('div', undefined, 'history-timeline-list'); list.setAttribute('role', 'list'); list.setAttribute('aria-label', 'Loaded commit history');
    const drawing = svg('svg', {'aria-hidden': 'true', focusable: 'false'}); drawing.setAttribute('class', 'history-timeline-graph'); list.append(drawing); scroll.append(list); page.append(scroll);
    const menu = make('div', undefined, 'history-timeline-menu');
    menu.hidden = true; menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'History actions'); page.append(menu); holder.append(page);
    const reviewSelected = () => { if (base && head && base !== head) invoke(options.onCompare, base, head); };
    const compareSelected = designButton('Review design changes between the selected revisions', 'Review changes', 'design-delta', reviewSelected, 'compare-selected');
    (options.controlsHolder || page).append(compareSelected);
    const panelMenu = menuButton('History options');
    (options.controlsHolder || page).append(panelMenu);
    let menuTrigger = null;
    panelMenu.onclick = event => openMenu(event);
    function menuButton(label) {
      const control = button('⋯', () => {}, 'history-icon-button');
      control.title = label; control.setAttribute('aria-label', label); control.setAttribute('aria-expanded', 'false');
      return control;
    }
    function closeMenu(restoreFocus = false) {
      if (menu.hidden) return;
      menu.hidden = true;
      menu.replaceChildren();
      if (menuTrigger?.hasAttribute('aria-expanded')) menuTrigger.setAttribute('aria-expanded', 'false');
      if (restoreFocus) menuTrigger?.focus({preventScroll:true});
      menuTrigger = null;
    }
    function setBaseline(sha) {
      base = base === sha ? '' : sha;
      if (head === base) head = '';
      refreshSelection();
    }
    function setReviewRevision(sha) {
      head = head === sha ? '' : sha;
      if (base === head) base = '';
      refreshSelection();
    }
    function refreshSelection() {
      compareSelected.hidden = !base || !head;
      selectionStatus.hidden = !base && !head;
      selectionStatus.textContent = base&&head?'Baseline '+base.slice(0,8)+' · Review '+head.slice(0,8):base?'Baseline '+base.slice(0,8)+' selected · choose a review revision':head?'Review '+head.slice(0,8)+' selected · choose a baseline revision':'';
      if (base && head) labelButton(compareSelected, 'Review design changes from baseline ' + base.slice(0, 8) + ' to revision ' + head.slice(0, 8));
      for (const row of rows) {
        const isBaseline = row.commit.sha === base, isUnderReview = row.commit.sha === head;
        if (row.setBase) {
          row.setBase.setAttribute('aria-pressed', String(isBaseline));
          row.setHead.setAttribute('aria-pressed', String(isUnderReview));
          labelButton(row.setBase, baselineLabel(isBaseline));
          labelButton(row.setHead, reviewLabel(isUnderReview));
        }
        row.selection.replaceChildren();
        if (isBaseline) row.selection.append(make('span', 'Baseline', 'history-timeline-badge history-baseline-badge'));
        if (isUnderReview) row.selection.append(make('span', 'Under review', 'history-timeline-badge'));
      }
    }
    function openMenu(event, row) {
      if (event.type === 'keydown' && event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault(); event.stopPropagation();
      const trigger = event.type === 'click' ? event.currentTarget : row?.card || search;
      if (event.type === 'click' && menuTrigger === trigger) { closeMenu(true); return; }
      closeMenu();
      menuTrigger = trigger;
      menu.replaceChildren();
      const add = (control, label, icon) => {
        control.className = 'history-menu-action';
        if (root.KiCadUIIcons) control.append(root.KiCadUIIcons.icon(icon));
        control.append(make('span', label));
        menu.append(control);
      };
      const action = (label, icon, callback) => add(button('', () => {closeMenu(true); invoke(callback);}), label, icon);
      if (row) {
        action('Copy commit SHA', 'copy', async () => {
          const clipboard = (d.defaultView || root).navigator?.clipboard;
          if (!clipboard?.writeText) throw Error('Clipboard unavailable. The full commit SHA is on the row.');
          await clipboard.writeText(row.commit.sha);
          if (!disposed) status.textContent = 'Commit SHA copied.';
        });
        const url = options.commitLink?.(row.commit.sha);
        if (url) {
          const link = make('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.onclick = () => closeMenu(true);
          add(link, 'View on '+options.providerName, 'detach');
        }
      } else {
        for (const [label, callback, icon] of options.actions || []) action(label, icon, callback);
        if (base && head && base !== head) {
          if (menu.children.length) menu.append(make('hr'));
          action('Swap comparison revisions', 'compare', () => { [base, head] = [head, base]; refreshSelection(); });
        }
      }
      if (!menu.children.length) {menuTrigger = null; return;}
      menu.hidden = false;
      if (menuTrigger.hasAttribute('aria-expanded')) menuTrigger.setAttribute('aria-expanded', 'true');
      const frame = page.getBoundingClientRect(), anchor = menuTrigger.getBoundingClientRect();
      const pointer = event.type === 'contextmenu' && (event.clientX || event.clientY);
      const x = (pointer ? event.clientX : anchor.right - menu.offsetWidth) - frame.left;
      const below = (pointer ? event.clientY : anchor.bottom + 4) - frame.top;
      const above = anchor.top - frame.top - menu.offsetHeight - 4;
      const y = below + menu.offsetHeight <= frame.height || pointer || above < 0 ? below : above;
      menu.style.left = Math.max(0, Math.min(x, frame.width - menu.offsetWidth)) + 'px';
      menu.style.top = Math.max(0, Math.min(y, frame.height - menu.offsetHeight)) + 'px';
      menu.firstElementChild?.focus({preventScroll:true});
    }
    const outside = event => { if (!menu.contains(event.target) && event.target !== menuTrigger && !menuTrigger?.contains?.(event.target)) closeMenu(); };
    const escapeMenu = event => {
      if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); event.stopPropagation(); closeMenu(true); }
    };
    d.addEventListener('pointerdown', outside);
    page.onkeydown = escapeMenu;
    page.oncontextmenu = search.oncontextmenu = event => openMenu(event);
    search.onkeydown = event => {
      if (event.key !== 'Enter' || event.isComposing || !options.onSearchSubmit) return openMenu(event);
      event.preventDefault();
      const value = search.value.trim(); if (value) invoke(options.onSearchSubmit, value);
    };
    scroll.onscroll = () => closeMenu();
    function filter() {
      const query = search.value.trim().toLowerCase(); let count = 0;
      for (const row of rows) { const match = !query || row.search.includes(query); row.item.dataset.match = String(match); if (match) count++; }
      status.textContent = query && !count ? 'No matching commits.' : !commits.length && !options.loading ? 'No commits found.' : '';
    }
    function drawGraph() {
      if (disposed || !graph) return;
      drawing.replaceChildren();
      const width = Math.max(1, ...graph.rows.map(row => row.lanes)) * 16 + 17;
      list.style.setProperty('--history-graph-width', width + 'px');
      const listTop = list.getBoundingClientRect?.().top || 0;
      const positions = rows.map(row => {
        const rect = row.item.getBoundingClientRect();
        const subject = row.subject.getBoundingClientRect();
        return {top: rect.top - listTop, bottom: rect.bottom - listTop, node: subject.top - listTop + subject.height / 2};
      });
      const height = positions.at(-1)?.bottom || 1; drawing.setAttribute('width', width); drawing.setAttribute('height', height); drawing.setAttribute('viewBox', `0 0 ${width} ${height}`);
      const x = lane => 10 + lane * 16;
      const path = (value, color, extra = {}) => drawing.append(svg('path', {d: value, stroke: color, 'stroke-width': 2, fill: 'none', ...extra}));
      graph.rows.forEach((row, index) => {
        const p = positions[index], forward = row.commit.parents.filter(parent => !row.earlier.includes(parent)); let parentIndex = 0;
        for (const edge of row.segments) {
          const start = edge.through ? p.top : p.node, middle = (start + p.bottom) / 2;
          path(`M ${x(edge.from)} ${start} C ${x(edge.from)} ${middle}, ${x(edge.to)} ${middle}, ${x(edge.to)} ${p.bottom}`, edge.color, {'data-from': row.commit.sha, 'data-parent': edge.through ? '' : forward[parentIndex++]});
        }
        if (index && graph.rows[index - 1].segments.some(edge => edge.to === row.lane)) path(`M ${x(row.lane)} ${p.top} L ${x(row.lane)} ${p.node}`, row.color);
        for (const parent of row.earlier) { const parentIndex = commits.findIndex(c => c.sha === parent), target = positions[parentIndex], rail = width - 8; if (target) path(`M ${x(row.lane)} ${p.node} C ${rail} ${p.node}, ${rail} ${target.node}, ${x(graph.rows[parentIndex].lane)} ${target.node}`, row.color, {'stroke-dasharray': '4 3', 'data-parent': parent}); }
      });
      graph.rows.forEach((row, index) => {
        const p = positions[index];
        path(`M ${x(row.lane)} ${p.node} H ${width}`, row.color, {'data-commit-link': row.commit.sha, 'stroke-width': 1.5});
        drawing.append(svg('circle', {cx:x(row.lane), cy:p.node, r:4, fill:row.commit.parentsKnown && !row.commit.parents.length ? 'var(--ht-bg)' : row.color, stroke:row.color, 'stroke-width':2, 'data-sha':row.commit.sha}));
      });
    }
    function render() {
      closeMenu(); rows = []; list.replaceChildren(drawing); graph = explorer.graphRows(commits);
      const current = validSHA(currentRef) ? currentRef.toLowerCase() : branches.find(b => b.name === currentRef)?.sha;
      for (const commit of commits) {
        const item = make('article', undefined, 'history-timeline-row'); item.dataset.sha = commit.sha; item.setAttribute('role', 'listitem');
        const card = make('div', undefined, 'history-timeline-card');
        card.tabIndex = 0; card.setAttribute('aria-keyshortcuts', 'Shift+F10');
        if (!commit.parentsKnown) card.setAttribute('aria-description', 'Commit ancestry unavailable or incomplete');
        else if (!commit.parents.length) card.setAttribute('aria-description', 'Root commit');
        const content = make('div', undefined, 'history-timeline-message');
        const [title, ...lines] = commit.message.trim().split('\n');
        const body = lines.join('\n').trim();
        let subject;
        if (body) {
          const details = make('details'); subject = make('summary', title || 'Untitled commit', 'history-timeline-subject');
          details.append(subject, make('pre', body)); details.ontoggle = drawGraph; content.append(details);
        } else {
          subject = make('div', title || 'Untitled commit', 'history-timeline-subject'); content.append(subject);
        }
        const badges = make('div', undefined, 'history-timeline-badges');
        for (const branch of branches.filter(b => b.sha === commit.sha)) badges.append(make('span', branch.name, 'history-timeline-branch'));
        if (current === commit.sha) badges.append(make('span', 'Open in viewer', 'history-timeline-badge'));
        const selected = make('span', undefined, 'history-timeline-selected-badges'); badges.append(selected);
        card.append(content);
        const meta = make('div', undefined, 'history-timeline-meta'), sha = make('code', commit.sha.slice(0, 8)); sha.title = commit.sha;
        meta.append(make('span', commit.author || 'Unknown author'), sha);
        const date = make('time', Number.isFinite(Date.parse(commit.date)) ? new Date(commit.date).toLocaleString() : 'Date unavailable'); if (Number.isFinite(Date.parse(commit.date))) date.setAttribute('datetime', new Date(commit.date).toISOString()); meta.append(date); card.append(meta);
        meta.append(badges);
        if (commit.parents.length > 1) badges.append(make('span', 'Merge', 'history-timeline-branch'));
        const actions = make('div', undefined, 'history-timeline-actions');
        const setBase = options.onCompare && designButton(baselineLabel(false), 'Baseline', 'revision-datum', () => setBaseline(commit.sha), 'baseline');
        const setHead = options.onCompare && designButton(reviewLabel(false), 'Review rev.', 'revision-review', () => setReviewRevision(commit.sha), 'review-revision');
        if (setBase) {
          const roles = make('div', undefined, 'history-comparison-roles');
          roles.setAttribute('role', 'group'); roles.setAttribute('aria-label', 'Comparison roles');
          roles.append(setBase, setHead); actions.append(roles);
        }
        if (options.onOpen) actions.append(designButton(openLabel, 'Open', drawingIcon, () => invoke(options.onOpen, commit.sha), 'open-design'));
        if (options.onCompareCurrent) {
          const changes = designButton(changesLabel, 'Changes', 'design-delta', () => invoke(options.onCompareCurrent, commit.sha), 'review-current');
          if (current === commit.sha) {
            changes.disabled = true;
            labelButton(changes, 'This revision is already open in the viewer');
          }
          actions.append(changes);
        }
        const more = menuButton('Design revision options'); actions.append(more); card.append(actions);
        item.append(card); list.append(item);
        const row = {item, card, subject, commit, current:current===commit.sha, setBase, setHead, selection:selected, search:[options.repository, commit.message, commit.author, commit.sha, ...branches.filter(b => b.sha === commit.sha).map(b => b.name)].join(' ').toLowerCase()};
        more.onclick = event => openMenu(event, row);
        card.oncontextmenu = event => openMenu(event, row);
        card.onkeydown = event => openMenu(event, row);
        rows.push(row);
      }
      refreshSelection(); filter(); drawGraph();
    }
    search.oninput = () => {closeMenu(); filter();};
    const Resize = d.defaultView?.ResizeObserver || root.ResizeObserver;
    const observer = Resize ? new Resize(drawGraph) : null; observer?.observe(list);
    const view = d.defaultView || root; view.addEventListener?.('resize', drawGraph);
    function update(next = {}) {
      if (disposed) return;
      if ('commits' in next) commits = normalize(next.commits);
      if ('loading' in next) options.loading = next.loading;
      if ('branches' in next) branches = (Array.isArray(next.branches) ? next.branches : []).slice(0, LIMIT).filter(b => b && validSHA(b.sha) && typeof b.name === 'string').map(b => ({name: text(b.name, 200), sha: b.sha.toLowerCase()}));
      if ('currentRef' in next) currentRef = text(next.currentRef, 200);
      const loaded = new Set(commits.map(c => c.sha)); if (!loaded.has(base)) base = ''; if (!loaded.has(head)) head = ''; render();
    }
    update(options);
    return {update, closeMenu, dispose() {
      if (disposed) return;
      disposed = true; closeMenu(); observer?.disconnect();
      view.removeEventListener?.('resize', drawGraph); d.removeEventListener('pointerdown', outside);
      search.remove(); compareSelected.remove(); panelMenu.remove(); page.remove(); rows = [];
    }};
  }
  const API = {mount}; root.KiCadHistoryTimeline = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(globalThis);
