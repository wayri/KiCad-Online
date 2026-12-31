/* Industry-grade, world-coordinate vector Annotate studio for Schematic & PCB Layout. */
((root) => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const STORAGE_PREFIX = "kicad-online:annotate:v1:";
  const MAX_ITEMS = 500;
  const MAX_HISTORY = 50;
  const COLORS = Object.freeze([
    { id: "red", hex: "#ef4444", label: "Red" },
    { id: "amber", hex: "#f59e0b", label: "Amber" },
    { id: "emerald", hex: "#10b981", label: "Green" },
    { id: "sky", hex: "#38bdf8", label: "Blue" },
    { id: "violet", hex: "#a855f7", label: "Purple" }
  ]);
  const SIZES = Object.freeze([
    { id: "sm", px: 2, label: "Thin" },
    { id: "md", px: 3.2, label: "Medium" },
    { id: "lg", px: 5, label: "Bold" }
  ]);
  const TOOLS = Object.freeze([
    { id: "select", key: "v", label: "Select / Move", icon: "M5 3l14 9-6.5 1.8L9 20z" },
    { id: "pen", key: "p", label: "Freehand Pen", icon: "M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z" },
    { id: "arrow", key: "a", label: "Arrow", icon: "M5 19L19 5M11 5h8v8" },
    { id: "rect", key: "r", label: "Box", icon: "M4 5h16v14H4z" },
    { id: "ellipse", key: "o", label: "Circle / Callout", icon: "M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16z" },
    { id: "text", key: "t", label: "Text Callout", icon: "M5 6h14M12 6v13" }
  ]);

  function simplifyPoints(pts, eps = 0.08) {
    if (!Array.isArray(pts) || pts.length <= 2) return pts || [];
    let maxDist = 0, index = 0;
    const first = pts[0], last = pts[pts.length - 1];
    const dx = last.x - first.x, dy = last.y - first.y, lenSq = dx * dx + dy * dy;
    for (let i = 1; i < pts.length - 1; i++) {
      let d;
      if (lenSq <= 1e-12) d = Math.hypot(pts[i].x - first.x, pts[i].y - first.y);
      else {
        const t = Math.max(0, Math.min(1, ((pts[i].x - first.x) * dx + (pts[i].y - first.y) * dy) / lenSq));
        d = Math.hypot(pts[i].x - (first.x + t * dx), pts[i].y - (first.y + t * dy));
      }
      if (d > maxDist) { maxDist = d; index = i; }
    }
    if (maxDist > eps) {
      const left = simplifyPoints(pts.slice(0, index + 1), eps);
      const right = simplifyPoints(pts.slice(index), eps);
      return left.slice(0, -1).concat(right);
    }
    return [first, last];
  }

  function constrainArrow(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
    if (!(dist > 1e-6)) return b;
    const snap = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
    return { x: a.x + Math.cos(snap) * dist, y: a.y + Math.sin(snap) * dist };
  }

  function constrainSquare(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, side = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: a.x + Math.sign(dx || 1) * side, y: a.y + Math.sign(dy || 1) * side };
  }

  function sanitizeItem(raw) {
    if (!raw || typeof raw !== "object") return null;
    const type = raw.type;
    if (!["pen", "arrow", "rect", "ellipse", "text"].includes(type)) return null;
    const id = typeof raw.id === "string" && raw.id.length <= 64 ? raw.id : "ann-" + Math.random().toString(36).slice(2, 10);
    const color = typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : COLORS[0].hex;
    const size = Number.isFinite(raw.size) && raw.size >= 1 && raw.size <= 10 ? raw.size : SIZES[1].px;
    const pt = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) } : null;
    if (type === "pen") {
      const points = Array.isArray(raw.points) ? raw.points.map(pt).filter(Boolean).slice(0, 600) : [];
      return points.length >= 2 ? { id, type, color, size, points } : null;
    }
    if (type === "text") {
      const at = pt(raw.at), text = typeof raw.text === "string" ? raw.text.trim().slice(0, 400) : "";
      return at && text ? { id, type, color, size, at, text } : null;
    }
    const start = pt(raw.start), end = pt(raw.end);
    return start && end ? { id, type, color, size, start, end } : null;
  }

  function hitTestItem(item, screenPt, toScreen, tolerance = 10) {
    if (!item || !screenPt) return false;
    const segDist = (p, a, b) => {
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
      if (l2 <= 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    };
    if (item.type === "pen") {
      const pts = item.points.map(toScreen).filter(Boolean);
      for (let i = 1; i < pts.length; i++) if (segDist(screenPt, pts[i - 1], pts[i]) <= tolerance) return true;
      return false;
    }
    if (item.type === "arrow") {
      const a = toScreen(item.start), b = toScreen(item.end);
      return Boolean(a && b && segDist(screenPt, a, b) <= tolerance);
    }
    if (item.type === "rect") {
      const a = toScreen(item.start), b = toScreen(item.end);
      if (!a || !b) return false;
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      return screenPt.x >= x0 - tolerance && screenPt.x <= x1 + tolerance && screenPt.y >= y0 - tolerance && screenPt.y <= y1 + tolerance;
    }
    if (item.type === "ellipse") {
      const a = toScreen(item.start), b = toScreen(item.end);
      if (!a || !b) return false;
      const cx = (a.x + b.x) * 0.5, cy = (a.y + b.y) * 0.5;
      const rx = Math.max(4, Math.abs(b.x - a.x) * 0.5) + tolerance;
      const ry = Math.max(4, Math.abs(b.y - a.y) * 0.5) + tolerance;
      return ((screenPt.x - cx) / rx) ** 2 + ((screenPt.y - cy) / ry) ** 2 <= 1;
    }
    if (item.type === "text") {
      const p = toScreen(item.at);
      if (!p) return false;
      const w = Math.max(48, Math.min(320, item.text.length * 7.5 + 18));
      return screenPt.x >= p.x - 6 && screenPt.x <= p.x + w && screenPt.y >= p.y - 16 && screenPt.y <= p.y + 16;
    }
    return false;
  }

  function translateItem(item, dx, dy) {
    if (item.type === "pen") return { ...item, points: item.points.map(p => ({ x: p.x + dx, y: p.y + dy })) };
    if (item.type === "text") return { ...item, at: { x: item.at.x + dx, y: item.at.y + dy } };
    return { ...item, start: { x: item.start.x + dx, y: item.start.y + dy }, end: { x: item.end.x + dx, y: item.end.y + dy } };
  }

  function mount({
    document, host, getFileKey, worldToScreen, screenToWorld,
    onChange, onCapture, onComment, onStatus, is3D = () => false
  }) {
    if (!document || !host) throw new Error("Annotate overlay requires a document and host element.");
    let active = false, visible = true, tool = "arrow", color = COLORS[0].hex, size = SIZES[1].px;
    let items = [], undoStack = [], redoStack = [], selectedId = null;
    let drawing = null, dragging = null, loadedKey = null, inlineInput = null, disposed = false;

    const svgEl = (tag, attrs = {}) => {
      const el = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };
    const mk = (tag, text, cls) => {
      const el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };

    const layer = svgEl("svg", { class: "kicad-annotate-layer", "aria-label": "Drawing annotations" });
    const stage = mk("div", undefined, "kicad-annotate-stage");
    stage.hidden = true;
    const pill = mk("div", undefined, "kicad-annotate-pill");
    pill.setAttribute("role", "toolbar");
    pill.setAttribute("aria-label", "Annotate tools");
    pill.hidden = true;

    const toolButtons = new Map();
    const colorButtons = new Map();
    const sizeButtons = new Map();

    const toolsGroup = mk("div", undefined, "ann-group");
    for (const def of TOOLS) {
      const btn = mk("button", undefined, "ann-tool-btn");
      btn.type = "button";
      btn.title = `${def.label} (${def.key.toUpperCase()})`;
      btn.setAttribute("aria-label", def.label);
      btn.setAttribute("aria-pressed", String(def.id === tool));
      const icon = svgEl("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
      icon.append(svgEl("path", { d: def.icon }));
      btn.append(icon);
      btn.onclick = () => setTool(def.id);
      toolButtons.set(def.id, btn);
      toolsGroup.append(btn);
    }

    const colorsGroup = mk("div", undefined, "ann-group ann-colors");
    for (const sw of COLORS) {
      const btn = mk("button", undefined, "ann-swatch");
      btn.type = "button";
      btn.title = sw.label;
      btn.setAttribute("aria-label", sw.label + " ink");
      btn.setAttribute("aria-pressed", String(sw.hex === color));
      btn.style.setProperty("--swatch", sw.hex);
      btn.onclick = () => setColor(sw.hex);
      colorButtons.set(sw.hex, btn);
      colorsGroup.append(btn);
    }

    const sizesGroup = mk("div", undefined, "ann-group ann-sizes");
    for (const sz of SIZES) {
      const btn = mk("button", undefined, "ann-size-btn");
      btn.type = "button";
      btn.title = sz.label + " stroke";
      btn.setAttribute("aria-label", sz.label + " stroke");
      btn.setAttribute("aria-pressed", String(sz.px === size));
      const dot = mk("span", undefined, "ann-size-dot");
      dot.style.width = dot.style.height = (sz.px + 3) + "px";
      btn.append(dot);
      btn.onclick = () => setSize(sz.px);
      sizeButtons.set(sz.px, btn);
      sizesGroup.append(btn);
    }

    const utilGroup = mk("div", undefined, "ann-group ann-utils");
    const undoBtn = mk("button", "↶", "ann-util-btn");
    undoBtn.type = "button"; undoBtn.title = "Undo (Ctrl+Z)"; undoBtn.setAttribute("aria-label", "Undo annotation");
    undoBtn.onclick = () => undo();
    const redoBtn = mk("button", "↷", "ann-util-btn");
    redoBtn.type = "button"; redoBtn.title = "Redo (Ctrl+Y)"; redoBtn.setAttribute("aria-label", "Redo annotation");
    redoBtn.onclick = () => redo();
    const deleteBtn = mk("button", "✕", "ann-util-btn ann-danger");
    deleteBtn.type = "button"; deleteBtn.title = "Delete selected (Del)"; deleteBtn.setAttribute("aria-label", "Delete selected annotation");
    deleteBtn.onclick = () => deleteSelected();
    const visBtn = mk("button", "Hide", "ann-util-btn ann-text-btn");
    visBtn.type = "button"; visBtn.title = "Show or hide annotations"; visBtn.setAttribute("aria-label", "Toggle annotations visibility");
    visBtn.onclick = () => setVisible(!visible);
    const clearBtn = mk("button", "Clear", "ann-util-btn ann-text-btn ann-danger");
    clearBtn.type = "button"; clearBtn.title = "Clear all annotations on this sheet"; clearBtn.setAttribute("aria-label", "Clear sheet annotations");
    clearBtn.onclick = () => clearAll();
    const snapBtn = mk("button", "PNG", "ann-util-btn ann-text-btn");
    snapBtn.type = "button"; snapBtn.title = "Download annotated PNG snapshot"; snapBtn.setAttribute("aria-label", "Download annotated PNG");
    snapBtn.onclick = () => exportPng();
    const doneBtn = mk("button", "Done", "ann-done-btn");
    doneBtn.type = "button"; doneBtn.title = "Exit Annotate mode (Esc)"; doneBtn.setAttribute("aria-label", "Exit Annotate mode");
    doneBtn.onclick = () => setActive(false);

    utilGroup.append(undoBtn, redoBtn, deleteBtn, visBtn, clearBtn, snapBtn);
    if (onComment) {
      const comment = mk("button", "Comment", "ann-util-btn ann-text-btn");
      comment.type = "button";
      comment.title = "Attach this annotated view to a comment";
      comment.onclick = async () => {
        if (comment.disabled || !active) return;
        closeInlineText(true);
        if (!visible) setVisible(true);
        selectedId = null;
        render();
        comment.disabled = true;
        try {
          if (await onComment(layer)) setActive(false);
        } catch (error) {
          onStatus?.(error?.message || "Could not attach annotated view.");
        } finally {
          comment.disabled = false;
        }
      };
      utilGroup.append(comment);
    }
    utilGroup.append(doneBtn);
    pill.append(toolsGroup, colorsGroup, sizesGroup, utilGroup);

    host.append(layer, stage, pill);

    function storageKey() {
      const key = getFileKey?.();
      return key ? STORAGE_PREFIX + key : null;
    }

    function save() {
      const key = storageKey();
      if (!key) return;
      try {
        if (!items.length) root.localStorage?.removeItem?.(key);
        else {
          const payload = JSON.stringify({ v: 1, items });
          if (payload.length <= 262144) root.localStorage?.setItem?.(key, payload);
        }
      } catch {}
    }

    function loadForCurrentFile() {
      const key = storageKey();
      if (key === loadedKey) return;
      loadedKey = key;
      items = []; undoStack = []; redoStack = []; selectedId = null;
      closeInlineText(false);
      if (key) {
        try {
          const raw = root.localStorage?.getItem?.(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed?.items)) items = parsed.items.map(sanitizeItem).filter(Boolean).slice(0, MAX_ITEMS);
          }
        } catch {}
      }
      render();
      syncControls();
    }

    function pushHistory() {
      undoStack.push(JSON.stringify(items));
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack.length = 0;
    }

    function commit(mutator) {
      pushHistory();
      mutator();
      if (items.length > MAX_ITEMS) items = items.slice(-MAX_ITEMS);
      save();
      render();
      syncControls();
      onChange?.({ count: items.length, active, visible });
    }

    function undo() {
      if (!undoStack.length) return false;
      redoStack.push(JSON.stringify(items));
      items = JSON.parse(undoStack.pop());
      selectedId = null;
      save(); render(); syncControls();
      onChange?.({ count: items.length, active, visible });
      return true;
    }

    function redo() {
      if (!redoStack.length) return false;
      undoStack.push(JSON.stringify(items));
      items = JSON.parse(redoStack.pop());
      selectedId = null;
      save(); render(); syncControls();
      onChange?.({ count: items.length, active, visible });
      return true;
    }

    function deleteSelected() {
      if (!selectedId) return false;
      commit(() => { items = items.filter(it => it.id !== selectedId); selectedId = null; });
      return true;
    }

    function clearAll() {
      if (!items.length) return false;
      if (typeof root.confirm === "function" && items.length > 2 && !root.confirm(`Clear all ${items.length} annotations on this sheet?`)) return false;
      commit(() => { items = []; selectedId = null; });
      onStatus?.("Cleared sheet annotations.");
      return true;
    }

    function setTool(next) {
      if (!toolButtons.has(next)) return;
      closeInlineText(true);
      tool = next;
      if (tool !== "select") selectedId = null;
      stage.dataset.tool = tool;
      for (const [id, btn] of toolButtons) btn.setAttribute("aria-pressed", String(id === tool));
      render();
      syncControls();
    }

    function setColor(hex) {
      color = hex;
      for (const [c, btn] of colorButtons) btn.setAttribute("aria-pressed", String(c === color));
      if (selectedId) {
        commit(() => { items = items.map(it => it.id === selectedId ? { ...it, color } : it); });
      }
    }

    function setSize(px) {
      size = px;
      for (const [s, btn] of sizeButtons) btn.setAttribute("aria-pressed", String(s === size));
      if (selectedId) {
        commit(() => { items = items.map(it => it.id === selectedId ? { ...it, size } : it); });
      }
    }

    function setVisible(next) {
      visible = Boolean(next);
      layer.style.display = visible ? "" : "none";
      visBtn.textContent = visible ? "Hide" : "Show";
      visBtn.setAttribute("aria-pressed", String(!visible));
      onChange?.({ count: items.length, active, visible });
    }

    function setActive(next) {
      const want = Boolean(next);
      if (want && is3D()) {
        onStatus?.("Annotate works on 2D Schematic and Layout views.");
        return false;
      }
      if (want === active) return active;
      active = want;
      closeInlineText(true);
      drawing = null; dragging = null;
      stage.hidden = !active;
      stage.dataset.tool = tool;
      pill.hidden = !active;
      if (active) {
        loadForCurrentFile();
        if (!visible) setVisible(true);
        onStatus?.("Annotate active · Draw arrows, boxes, circles, pen or text. Esc to exit.");
      }
      render();
      syncControls();
      onChange?.({ count: items.length, active, visible });
      return active;
    }

    function syncControls() {
      undoBtn.disabled = undoStack.length === 0;
      redoBtn.disabled = redoStack.length === 0;
      deleteBtn.disabled = !selectedId;
      clearBtn.disabled = items.length === 0;
      visBtn.textContent = visible ? "Hide" : "Show";
    }

    function hostPoint(event) {
      const rect = host.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    function closeInlineText(saveText = true) {
      if (!inlineInput) return;
      const { input, worldPt, editId } = inlineInput;
      inlineInput = null;
      const val = input.value.trim();
      input.remove();
      if (saveText && val) {
        if (editId) {
          commit(() => { items = items.map(it => it.id === editId ? { ...it, text: val.slice(0, 400) } : it); });
        } else {
          const item = sanitizeItem({ id: "ann-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: "text", color, size, at: worldPt, text: val });
          if (item) commit(() => { items.push(item); selectedId = item.id; });
        }
      }
    }

    function openInlineText(screenPt, worldPt, existing = null) {
      closeInlineText(true);
      const input = mk("input", undefined, "kicad-annotate-inline-input");
      input.type = "text";
      input.placeholder = "Type annotation… (Enter)";
      input.value = existing ? existing.text : "";
      input.style.left = Math.max(8, Math.min((host.clientWidth || 600) - 220, screenPt.x)) + "px";
      input.style.top = Math.max(8, Math.min((host.clientHeight || 400) - 40, screenPt.y - 16)) + "px";
      input.style.borderColor = existing ? existing.color : color;
      inlineInput = { input, worldPt, editId: existing?.id || null };
      input.addEventListener("keydown", e => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); closeInlineText(true); }
        else if (e.key === "Escape") { e.preventDefault(); closeInlineText(false); }
      });
      input.addEventListener("blur", () => closeInlineText(true));
      host.append(input);
      input.focus();
      if (existing) input.select?.();
    }

    function renderItem(item, isDraft = false) {
      const g = svgEl("g", {
        class: "ann-item" + (item.id === selectedId ? " ann-selected" : "") + (isDraft ? " ann-draft" : ""),
        "data-ann-id": item.id
      });
      const sw = item.size || 3.2;
      if (item.type === "pen") {
        const pts = item.points.map(worldToScreen).filter(Boolean);
        if (pts.length < 2) return null;
        const d = "M " + pts.map(p => p.x.toFixed(1) + " " + p.y.toFixed(1)).join(" L ");
        g.append(svgEl("path", { d, fill: "none", stroke: item.color, "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      } else if (item.type === "arrow") {
        const a = worldToScreen(item.start), b = worldToScreen(item.end);
        if (!a || !b) return null;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
        if (len < 1) return null;
        const head = Math.max(10, Math.min(22, sw * 4.2));
        const ang = Math.atan2(dy, dx), spread = 0.46;
        const p1 = { x: b.x - head * Math.cos(ang - spread), y: b.y - head * Math.sin(ang - spread) };
        const p2 = { x: b.x - head * Math.cos(ang + spread), y: b.y - head * Math.sin(ang + spread) };
        const shaftEnd = { x: b.x - Math.cos(ang) * (head * 0.65), y: b.y - Math.sin(ang) * (head * 0.65) };
        g.append(
          svgEl("line", { x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: shaftEnd.x.toFixed(1), y2: shaftEnd.y.toFixed(1), stroke: item.color, "stroke-width": sw, "stroke-linecap": "round" }),
          svgEl("polygon", { points: `${b.x.toFixed(1)},${b.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`, fill: item.color })
        );
      } else if (item.type === "rect") {
        const a = worldToScreen(item.start), b = worldToScreen(item.end);
        if (!a || !b) return null;
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        g.append(svgEl("rect", { x: x.toFixed(1), y: y.toFixed(1), width: w.toFixed(1), height: h.toFixed(1), rx: 4, fill: item.color, "fill-opacity": "0.14", stroke: item.color, "stroke-width": sw }));
      } else if (item.type === "ellipse") {
        const a = worldToScreen(item.start), b = worldToScreen(item.end);
        if (!a || !b) return null;
        const cx = (a.x + b.x) * 0.5, cy = (a.y + b.y) * 0.5, rx = Math.abs(b.x - a.x) * 0.5, ry = Math.abs(b.y - a.y) * 0.5;
        g.append(svgEl("ellipse", { cx: cx.toFixed(1), cy: cy.toFixed(1), rx: rx.toFixed(1), ry: ry.toFixed(1), fill: item.color, "fill-opacity": "0.12", stroke: item.color, "stroke-width": sw }));
      } else if (item.type === "text") {
        const p = worldToScreen(item.at);
        if (!p) return null;
        const fontSize = Math.round(11 + sw * 1.1);
        const padX = 7, padY = 4;
        const estW = Math.max(28, item.text.length * (fontSize * 0.58) + padX * 2);
        const estH = fontSize + padY * 2;
        g.append(
          svgEl("rect", { x: p.x.toFixed(1), y: (p.y - estH * 0.65).toFixed(1), width: estW.toFixed(1), height: estH.toFixed(1), rx: 5, fill: "#11161f", "fill-opacity": "0.88", stroke: item.color, "stroke-width": 1.5 }),
          (() => { const t = svgEl("text", { x: (p.x + padX).toFixed(1), y: (p.y + fontSize * 0.16).toFixed(1), fill: "#f4f7fb", "font-size": fontSize, "font-family": "system-ui, -apple-system, sans-serif", "font-weight": "600" }); t.textContent = item.text; return t; })()
        );
      }
      return g;
    }

    function render() {
      if (disposed) return;
      loadForCurrentFile();
      const w = host.clientWidth || 0, h = host.clientHeight || 0;
      if (w > 0 && h > 0) {
        layer.setAttribute("width", String(w));
        layer.setAttribute("height", String(h));
        layer.setAttribute("viewBox", `0 0 ${w} ${h}`);
      }
      layer.replaceChildren();
      if (!visible || is3D()) return;
      for (const item of items) {
        const node = renderItem(item, false);
        if (node) layer.append(node);
      }
      if (drawing) {
        const draftNode = renderItem(drawing, true);
        if (draftNode) layer.append(draftNode);
      }
    }

    async function exportPng() {
      if (snapBtn.disabled) return;
      try {
        closeInlineText(true);
        if (!visible) setVisible(true);
        selectedId = null;
        render();
        snapBtn.disabled = true;
        const blob = await onCapture?.(layer);
        if (!blob) {
          onStatus?.("Annotated PNG export requires an active 2D drawing canvas.");
          return;
        }
        const a = mk("a");
        const url = URL.createObjectURL(blob);
        a.href = url;
        root.setTimeout(() => URL.revokeObjectURL(url), 60000);
        a.download = "kicad-annotated-" + Date.now() + ".png";
        document.body.append(a);
        try { a.click(); } finally { a.remove(); }
        onStatus?.("Annotated PNG download requested.");
      } catch (err) {
        onStatus?.(err?.message || "Could not export annotated PNG.");
      } finally {
        snapBtn.disabled = false;
      }
    }

    const onDown = event => {
      if (!active || event.button !== 0 || is3D()) return;
      event.preventDefault();
      event.stopPropagation();
      const sp = hostPoint(event);
      const wp = screenToWorld(sp);
      if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.y)) return;
      if (tool === "text") {
        const existing = [...items].reverse().find(it => it.type === "text" && hitTestItem(it, sp, worldToScreen));
        openInlineText(sp, existing ? existing.at : wp, existing || null);
        return;
      }
      if (tool === "select") {
        const hit = [...items].reverse().find(it => hitTestItem(it, sp, worldToScreen));
        selectedId = hit ? hit.id : null;
        if (hit) {
          dragging = { id: hit.id, startWorld: wp, original: JSON.parse(JSON.stringify(hit)), moved: false };
          stage.setPointerCapture?.(event.pointerId);
        }
        render(); syncControls();
        return;
      }
      const id = "ann-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      drawing = tool === "pen"
        ? { id, type: "pen", color, size, points: [wp] }
        : { id, type: tool, color, size, start: wp, end: wp };
      stage.setPointerCapture?.(event.pointerId);
      render();
    };

    const onMove = event => {
      if (!active || (!drawing && !dragging)) return;
      event.preventDefault();
      const sp = hostPoint(event);
      const wp = screenToWorld(sp);
      if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.y)) return;
      if (dragging) {
        const dx = wp.x - dragging.startWorld.x, dy = wp.y - dragging.startWorld.y;
        if (Math.hypot(dx, dy) > 1e-4) dragging.moved = true;
        items = items.map(it => it.id === dragging.id ? translateItem(dragging.original, dx, dy) : it);
        render();
        return;
      }
      if (drawing.type === "pen") {
        const prev = drawing.points[drawing.points.length - 1];
        if (!prev || Math.hypot(wp.x - prev.x, wp.y - prev.y) > 0.02) drawing.points.push(wp);
      } else if (drawing.type === "arrow") {
        drawing.end = event.shiftKey ? constrainArrow(drawing.start, wp) : wp;
      } else {
        drawing.end = event.shiftKey ? constrainSquare(drawing.start, wp) : wp;
      }
      render();
    };

    const onUp = event => {
      if (dragging) {
        const state = dragging;
        dragging = null;
        stage.releasePointerCapture?.(event.pointerId);
        if (state.moved) {
          undoStack.push(JSON.stringify(items.map(it => it.id === state.id ? state.original : it)));
          if (undoStack.length > MAX_HISTORY) undoStack.shift();
          redoStack.length = 0;
          save(); syncControls();
        }
        return;
      }
      if (!drawing) return;
      const finished = drawing;
      drawing = null;
      stage.releasePointerCapture?.(event.pointerId);
      if (finished.type === "pen") {
        finished.points = simplifyPoints(finished.points, 0.08);
        if (finished.points.length < 2) { render(); return; }
      } else if (Math.hypot(finished.end.x - finished.start.x, finished.end.y - finished.start.y) < 0.05) {
        render(); return;
      }
      const clean = sanitizeItem(finished);
      if (clean) commit(() => { items.push(clean); });
      else render();
    };

    const onDblClick = event => {
      if (!active || tool !== "select") return;
      const sp = hostPoint(event);
      const hit = [...items].reverse().find(it => it.type === "text" && hitTestItem(it, sp, worldToScreen));
      if (hit) openInlineText(sp, hit.at, hit);
    };

    const onKeyDown = event => {
      if (!active || inlineInput) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName || "")) return;
      const mod = event.ctrlKey || event.metaKey, k = event.key.toLowerCase();
      if (k === "escape") { event.preventDefault(); event.stopPropagation(); setActive(false); return; }
      if (mod && k === "z" && !event.shiftKey) { event.preventDefault(); undo(); return; }
      if (mod && (k === "y" || (k === "z" && event.shiftKey))) { event.preventDefault(); redo(); return; }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedId) { event.preventDefault(); deleteSelected(); return; }
      if (!mod && !event.altKey) {
        const matched = TOOLS.find(t => t.key === k);
        if (matched) { event.preventDefault(); setTool(matched.id); }
      }
    };

    stage.addEventListener("pointerdown", onDown);
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
    stage.addEventListener("dblclick", onDblClick);
    document.addEventListener("keydown", onKeyDown, true);

    loadForCurrentFile();

    return {
      isActive: () => active,
      isVisible: () => visible,
      count: () => items.length,
      getItems: () => items.map(it => ({ ...it })),
      setActive,
      toggle: () => setActive(!active),
      setTool,
      setColor,
      setSize,
      setVisible,
      undo,
      redo,
      clearAll,
      render,
      dispose() {
        disposed = true;
        closeInlineText(false);
        stage.removeEventListener("pointerdown", onDown);
        stage.removeEventListener("pointermove", onMove);
        stage.removeEventListener("pointerup", onUp);
        stage.removeEventListener("pointercancel", onUp);
        stage.removeEventListener("dblclick", onDblClick);
        document.removeEventListener("keydown", onKeyDown, true);
        layer.remove();
        stage.remove();
        pill.remove();
      }
    };
  }

  const api = { mount, simplifyPoints, constrainArrow, constrainSquare, sanitizeItem, hitTestItem, translateItem, COLORS, SIZES, TOOLS };
  root.KiCadAnnotateOverlay = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
