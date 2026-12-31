/* First-open interactive UI tour overlay with skip persistence and "?" Help replay. */
((root) => {
  'use strict';

  const STORAGE_KEY = 'kicad:ui-tour:v1';
  const TOUR_VERSION = 1;

  const STEPS = Object.freeze([
    {
      id: 'views',
      badge: 'Workspace views',
      title: 'Switch Schematic, Layout, 3D & Reports',
      description: 'Move seamlessly between multi-sheet schematics, 2D PCB copper layout, interactive 3D board assembly, Bill of Materials, PrintView sheets, and saved simulation or DRC/ERC reports.',
      shortcuts: ['Schematic', 'Layout', '3D'],
      selectors: ['#standaloneTopBar .workspace-view-navigation', '#workspaceTabs', '#localViewTabs', '.workspace-view-navigation']
    },
    {
      id: 'search',
      badge: 'Universal search',
      title: 'Find parts, nets, buses & properties',
      description: 'Jump directly to components (U1, R12), power or signal nets, bus members (DATA[0..7]), ${VAR} text variables, footprints, and field values across the project.',
      shortcuts: ['/', 'Ctrl+K'],
      selectors: ['#workspaceSearchHost', '.workspace-search-holder', '#universalSearch', '.universal-search', '#fileFilter']
    },
    {
      id: 'canvas',
      badge: 'Canvas & inspection',
      title: 'Zoom, smart-select, measure & net labels',
      description: 'Right-drag to pan and scroll to zoom. Use Smart Select for parts, nets, or pins/pads, measure clearances with the snapping ruler, flip the board, or toggle pad and track net names.',
      shortcuts: ['Shift+F Fit', 'M Measure', 'F Flip', 'H Highlight net'],
      selectors: ['#frameControls .frame-actions', '#frameControls', '#toolbar']
    },
    {
      id: 'hierarchy',
      badge: 'Hierarchy & minimap',
      title: 'Navigate subsheets & block diagrams',
      description: 'Open the Sheets panel and block-diagram minimap to step through hierarchical subsheets or highlight entire functional blocks across Schematic, Layout, and 3D.',
      shortcuts: ['Double-click Open sheet', 'Alt+Up Parent'],
      selectors: ['#openSheetsPanel', '#leftDrawingRibbon', '#toggleFiles']
    },
    {
      id: 'dock',
      badge: 'Inspect & review dock',
      title: 'Properties, copper layers, power & comments',
      description: 'Use the right dock to inspect electrical and footprint metadata, isolate PCB copper layers, trace power trees or DC drop, and pin review comments with Highlight Change deltas.',
      shortcuts: ['E Inspect', 'L Layers', 'C Add comment'],
      selectors: ['#rightDockTabs', '#designInspector', '#toggleComparisonChanges']
    },
    {
      id: 'help',
      badge: 'Shortcuts & tour',
      title: 'Need a refresher? Click "?" anytime',
      description: 'Open Keyboard & Navigation Help (?) whenever you need the full shortcut reference—or click "Start UI tour" inside that menu to replay this guide.',
      shortcuts: ['? Help', 'Esc Exit tools'],
      selectors: ['#navigationHelpButton']
    }
  ]);

  let activeInstance = null;
  let pendingAutoTimer = null;

  function hasCompleted(host = root) {
    try {
      const raw = host?.localStorage?.getItem?.(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.version === TOUR_VERSION && (parsed.status === 'completed' || parsed.status === 'skipped'));
    } catch {
      return false;
    }
  }

  function markCompleted(status = 'completed', host = root) {
    const normalized = status === 'skipped' ? 'skipped' : 'completed';
    const payload = { version: TOUR_VERSION, status: normalized, updatedAt: new Date().toISOString() };
    try {
      host?.localStorage?.setItem?.(STORAGE_KEY, JSON.stringify(payload));
    } catch {}
    if (!host?.KiCadVSCodeContext && typeof host?.chrome?.storage?.local?.set === 'function') {
      try {
        Promise.resolve(host.chrome.storage.local.set({ [STORAGE_KEY]: payload })).catch(() => {});
      } catch {}
    }
    return payload;
  }

  function reset(host = root) {
    try {
      host?.localStorage?.removeItem?.(STORAGE_KEY);
    } catch {}
    if (!host?.KiCadVSCodeContext && typeof host?.chrome?.storage?.local?.remove === 'function') {
      try {
        Promise.resolve(host.chrome.storage.local.remove(STORAGE_KEY)).catch(() => {});
      } catch {}
    }
  }

  function visibleRect(element, win) {
    if (!element || element.hidden) return null;
    if (typeof element.getAttribute === 'function' && element.getAttribute('hidden') !== null) return null;
    if (element.dataset?.contextHidden === 'true') return null;
    if (typeof win?.getComputedStyle === 'function') {
      try {
        const style = win.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
      } catch {}
    }
    const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
    if (!rect || !(rect.width >= 4 && rect.height >= 4)) return null;
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      right: rect.right ?? (rect.left + rect.width),
      bottom: rect.bottom ?? (rect.top + rect.height)
    };
  }

  function resolveTarget(doc, selectors, host = root) {
    if (!doc || !Array.isArray(selectors)) return null;
    for (const selector of selectors) {
      let direct = null;
      try { direct = doc.querySelector?.(selector) || null; } catch {}
      const rect = direct && visibleRect(direct, host);
      if (rect) return { element: direct, rect };
    }
    let frames = [];
    try {
      frames = [...(doc.querySelectorAll?.('#primaryViewer, #headDrawing iframe, .drawing iframe, #comparison iframe') || [])];
    } catch {}
    for (const frame of frames) {
      const frameRect = visibleRect(frame, host);
      if (!frameRect) continue;
      let innerDoc = null, innerWin = null;
      try {
        innerDoc = frame.contentDocument;
        innerWin = frame.contentWindow;
      } catch {
        continue;
      }
      if (!innerDoc) continue;
      for (const selector of selectors) {
        let candidate = null;
        try { candidate = innerDoc.querySelector?.(selector) || null; } catch {}
        const inner = candidate && visibleRect(candidate, innerWin);
        if (!inner) continue;
        const offsetX = frameRect.left + (frame.clientLeft || 0);
        const offsetY = frameRect.top + (frame.clientTop || 0);
        const left = Math.max(frameRect.left, offsetX + inner.left);
        const top = Math.max(frameRect.top, offsetY + inner.top);
        const right = Math.min(frameRect.right, offsetX + inner.right);
        const bottom = Math.min(frameRect.bottom, offsetY + inner.bottom);
        if (right - left >= 4 && bottom - top >= 4) {
          return {
            element: candidate,
            frame,
            rect: { left, top, width: right - left, height: bottom - top, right, bottom }
          };
        }
      }
    }
    return null;
  }

  function viewportSize(doc, host = root) {
    const width = Number(host?.innerWidth) || Number(doc?.documentElement?.clientWidth) || 1280;
    const height = Number(host?.innerHeight) || Number(doc?.documentElement?.clientHeight) || 800;
    return { width: Math.max(320, width), height: Math.max(240, height) };
  }

  function computeCardPlacement(spotRect, cardWidth, cardHeight, viewport) {
    const margin = 12, gap = 14;
    if (!spotRect) {
      return {
        left: Math.max(margin, Math.round((viewport.width - cardWidth) / 2)),
        top: Math.max(margin, Math.round((viewport.height - cardHeight) / 2))
      };
    }
    const clampX = x => Math.max(margin, Math.min(viewport.width - cardWidth - margin, Math.round(x)));
    const clampY = y => Math.max(margin, Math.min(viewport.height - cardHeight - margin, Math.round(y)));
    const spaceBelow = viewport.height - spotRect.bottom - margin;
    const spaceAbove = spotRect.top - margin;
    const spaceLeft = spotRect.left - margin;
    const spaceRight = viewport.width - spotRect.right - margin;

    if (spaceBelow >= cardHeight + gap) {
      return { left: clampX(spotRect.left), top: clampY(spotRect.bottom + gap) };
    }
    if (spaceAbove >= cardHeight + gap) {
      return { left: clampX(spotRect.left), top: clampY(spotRect.top - cardHeight - gap) };
    }
    if (spaceLeft >= cardWidth + gap) {
      return { left: clampX(spotRect.left - cardWidth - gap), top: clampY(spotRect.top) };
    }
    if (spaceRight >= cardWidth + gap) {
      return { left: clampX(spotRect.right + gap), top: clampY(spotRect.top) };
    }
    return {
      left: clampX(spotRect.left),
      top: spaceBelow >= spaceAbove ? clampY(spotRect.bottom + gap) : clampY(spotRect.top - cardHeight - gap)
    };
  }

  function shouldSkipAutoContext(doc, host = root) {
    if (!doc?.body) return true;
    if (host?.KiCadAndroidRuntime || doc.body.classList?.contains?.('android-design')) return true;
    if (doc.body.dataset?.bomCompanion === 'true') return true;
    const context = doc.body.getAttribute?.('data-workspace-context') || '';
    if (context === 'bom-companion' || context === 'pane') return true;
    if (host?.parent && host.parent !== host && !host?.KiCadVSCodeContext) {
      let sameOriginParent = true;
      try {
        const ownOrigin = host?.location?.origin;
        const parentOrigin = host.parent?.location?.origin;
        if (ownOrigin && parentOrigin) sameOriginParent = ownOrigin === parentOrigin;
      } catch {
        // Cross-origin host page (e.g. inline preview iframe on github.com / gitlab.com)
        sameOriginParent = false;
      }
      if (sameOriginParent) return true;
    }
    if (host?.navigator?.webdriver === true && doc.body.dataset?.enableTour !== 'true') return true;
    return false;
  }

  function start(options = {}) {
    const host = options.host || root;
    const doc = options.document || host?.document;
    const force = options.force === true;
    if (!doc?.body) return null;
    if (!force && hasCompleted(host)) return null;

    if (pendingAutoTimer) {
      clearTimeout(pendingAutoTimer);
      pendingAutoTimer = null;
    }
    if (activeInstance) {
      activeInstance.close({ persist: false, restoreFocus: false });
    }

    const availableSteps = STEPS.filter(step => Boolean(resolveTarget(doc, step.selectors, host)));
    const steps = availableSteps.length ? availableSteps : [STEPS[0], STEPS[STEPS.length - 1]];
    const previousFocus = doc.activeElement;
    const make = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    const overlay = make('div', 'ui-tour-root');
    overlay.id = 'kicadUiTour';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'false');
    overlay.setAttribute('aria-labelledby', 'kicadUiTourTitle');
    overlay.setAttribute('aria-describedby', 'kicadUiTourDesc');

    const backdrop = make('div', 'ui-tour-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');
    const spotlight = make('div', 'ui-tour-spotlight');
    spotlight.id = 'kicadUiTourSpotlight';
    spotlight.setAttribute('aria-hidden', 'true');

    const card = make('section', 'ui-tour-card');
    card.id = 'kicadUiTourCard';
    const header = make('div', 'ui-tour-header');
    const badge = make('span', 'ui-tour-badge');
    badge.id = 'kicadUiTourBadge';
    const stepCount = make('span', 'ui-tour-count');
    stepCount.id = 'kicadUiTourStepCount';
    const closeBtn = make('button', 'ui-tour-close', '×');
    closeBtn.id = 'kicadUiTourClose';
    closeBtn.type = 'button';
    closeBtn.title = 'Skip tour (Esc)';
    closeBtn.setAttribute('aria-label', 'Skip tour');
    header.append(badge, stepCount, closeBtn);

    const title = make('h2', 'ui-tour-title');
    title.id = 'kicadUiTourTitle';
    const desc = make('p', 'ui-tour-desc');
    desc.id = 'kicadUiTourDesc';
    const shortcuts = make('div', 'ui-tour-shortcuts');
    shortcuts.id = 'kicadUiTourShortcuts';

    const footer = make('div', 'ui-tour-footer');
    const skipBtn = make('button', 'ui-tour-skip', 'Skip tour');
    skipBtn.id = 'kicadUiTourSkip';
    skipBtn.type = 'button';
    const dots = make('div', 'ui-tour-dots');
    dots.id = 'kicadUiTourDots';
    dots.setAttribute('role', 'tablist');
    dots.setAttribute('aria-label', 'Tour steps');
    const nav = make('div', 'ui-tour-nav');
    const backBtn = make('button', 'ui-tour-back', 'Back');
    backBtn.id = 'kicadUiTourBack';
    backBtn.type = 'button';
    const nextBtn = make('button', 'ui-tour-next', 'Next');
    nextBtn.id = 'kicadUiTourNext';
    nextBtn.type = 'button';
    nav.append(backBtn, nextBtn);
    footer.append(skipBtn, dots, nav);

    card.append(header, title, desc, shortcuts, footer);
    overlay.append(backdrop, spotlight, card);
    doc.body.append(overlay);

    let index = 0;
    let closed = false;
    const dotButtons = steps.map((step, i) => {
      const dot = make('button', 'ui-tour-dot');
      dot.type = 'button';
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `Step ${i + 1}: ${step.badge}`);
      dot.title = `${i + 1}. ${step.badge}`;
      dot.onclick = () => goTo(i);
      dots.append(dot);
      return dot;
    });

    function positionCurrent() {
      if (closed) return;
      const step = steps[index];
      const resolved = resolveTarget(doc, step.selectors, host);
      const vp = viewportSize(doc, host);
      let spot = null;
      if (resolved?.rect) {
        const pad = 5;
        const left = Math.max(4, Math.round(resolved.rect.left - pad));
        const top = Math.max(4, Math.round(resolved.rect.top - pad));
        const right = Math.min(vp.width - 4, Math.round(resolved.rect.right + pad));
        const bottom = Math.min(vp.height - 4, Math.round(resolved.rect.bottom + pad));
        if (right > left && bottom > top) {
          spot = { left, top, width: right - left, height: bottom - top, right, bottom };
        }
      }
      if (spot) {
        backdrop.hidden = true;
        spotlight.hidden = false;
        if (spotlight.style) {
          spotlight.style.left = spot.left + 'px';
          spotlight.style.top = spot.top + 'px';
          spotlight.style.width = spot.width + 'px';
          spotlight.style.height = spot.height + 'px';
        }
      } else {
        spotlight.hidden = true;
        backdrop.hidden = false;
      }
      const cardRect = typeof card.getBoundingClientRect === 'function' ? card.getBoundingClientRect() : null;
      const cardWidth = Math.min(384, vp.width - 24, Number(cardRect?.width) > 40 ? cardRect.width : 384);
      const cardHeight = Number(cardRect?.height) > 40 ? cardRect.height : 228;
      const placed = computeCardPlacement(spot, cardWidth, cardHeight, vp);
      if (card.style) {
        card.style.left = placed.left + 'px';
        card.style.top = placed.top + 'px';
      }
    }

    function render() {
      const step = steps[index];
      badge.textContent = step.badge;
      stepCount.textContent = `${index + 1} / ${steps.length}`;
      title.textContent = step.title;
      desc.textContent = step.description;
      shortcuts.replaceChildren();
      if (Array.isArray(step.shortcuts) && step.shortcuts.length) {
        shortcuts.hidden = false;
        for (const label of step.shortcuts) {
          shortcuts.append(make('kbd', '', label));
        }
      } else {
        shortcuts.hidden = true;
      }
      backBtn.disabled = index === 0;
      const isLast = index === steps.length - 1;
      nextBtn.textContent = isLast ? 'Done' : 'Next';
      nextBtn.setAttribute('aria-label', isLast ? 'Finish tour' : 'Next step');
      dotButtons.forEach((dot, i) => dot.setAttribute('aria-selected', String(i === index)));
      overlay.setAttribute('data-step', step.id);
      positionCurrent();
    }

    function goTo(targetIndex) {
      if (closed) return;
      index = Math.max(0, Math.min(steps.length - 1, targetIndex));
      render();
    }

    function close({ persist = true, status = 'completed', restoreFocus = true } = {}) {
      if (closed) return;
      closed = true;
      doc.removeEventListener?.('keydown', onKeyDown, true);
      host?.removeEventListener?.('resize', positionCurrent);
      host?.removeEventListener?.('scroll', positionCurrent, true);
      for (const cleanup of frameCleanups) cleanup();
      overlay.remove();
      if (activeInstance === api) activeInstance = null;
      if (persist) markCompleted(status, host);
      if (restoreFocus && typeof previousFocus?.focus === 'function') {
        try { previousFocus.focus(); } catch {}
      }
      options.onFinish?.({ status, step: steps[index]?.id || null });
    }

    function next() {
      if (index >= steps.length - 1) close({ persist: true, status: 'completed' });
      else goTo(index + 1);
    }

    function prev() {
      if (index > 0) goTo(index - 1);
    }

    function skip() {
      close({ persist: true, status: 'skipped' });
    }

    function onKeyDown(event) {
      if (closed) return;
      if (event.key === 'Escape') {
        event.preventDefault?.();
        event.stopPropagation?.();
        skip();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault?.();
        next();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault?.();
        prev();
      }
    }

    closeBtn.onclick = skip;
    skipBtn.onclick = skip;
    backBtn.onclick = prev;
    nextBtn.onclick = next;

    doc.addEventListener?.('keydown', onKeyDown, true);
    host?.addEventListener?.('resize', positionCurrent);
    host?.addEventListener?.('scroll', positionCurrent, true);

    const frameCleanups = [];
    try {
      for (const frame of doc.querySelectorAll?.('#primaryViewer, #headDrawing iframe, .drawing iframe, #comparison iframe') || []) {
        const innerDoc = frame.contentDocument;
        if (innerDoc?.addEventListener) {
          innerDoc.addEventListener('keydown', onKeyDown, true);
          frameCleanups.push(() => {
            try { innerDoc.removeEventListener('keydown', onKeyDown, true); } catch {}
          });
        }
      }
    } catch {}

    const api = {
      next,
      prev,
      skip,
      goTo,
      close,
      reposition: positionCurrent,
      get index() { return index; },
      get steps() { return steps; },
      get isOpen() { return !closed; }
    };
    activeInstance = api;
    render();
    nextBtn.focus?.();
    return api;
  }

  function autoStart(options = {}) {
    const host = options.host || root;
    const doc = options.document || host?.document;
    const delayMs = Number.isFinite(options.delayMs) ? Math.max(0, options.delayMs) : 420;
    if (!doc || activeInstance || hasCompleted(host) || shouldSkipAutoContext(doc, host)) return false;
    if (pendingAutoTimer) clearTimeout(pendingAutoTimer);
    let attempts = 0;
    const tryOpen = () => {
      pendingAutoTimer = null;
      if (activeInstance || hasCompleted(host) || shouldSkipAutoContext(doc, host)) return;
      let blockingDialog = false;
      try { blockingDialog = Boolean(doc.querySelector?.('dialog[open]')); } catch {}
      if (blockingDialog) {
        if (++attempts <= 6) pendingAutoTimer = setTimeout(tryOpen, 600);
        return;
      }
      start({ ...options, document: doc, host, force: false });
    };
    if (delayMs === 0) tryOpen();
    else pendingAutoTimer = setTimeout(tryOpen, delayMs);
    return true;
  }

  const exported = {
    STORAGE_KEY,
    STEPS,
    start,
    autoStart,
    hasCompleted,
    markCompleted,
    reset,
    resolveTarget,
    computeCardPlacement,
    isOpen: () => Boolean(activeInstance?.isOpen),
    current: () => activeInstance
  };

  root.KiCadUITour = exported;
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis === 'object' ? globalThis : this);
