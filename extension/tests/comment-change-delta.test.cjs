const test = require("node:test");
const assert = require("node:assert/strict");

const {
  canHighlightChange,
  computeScopedDelta,
  mountDeltaController
} = require("../comment-change-delta.js");
const { mount: mountChatPanel } = require("../chat-panel.js");
const comments = require("../review-comments.js");

const pcbDoc = (...forms) => `(kicad_pcb (version 20240108) (generator pcbnew)
  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (44 "Edge.Cuts" user)
  )
  (net 0 "")
  (net 1 "GND")
  (net 2 "+3V3")
  ${forms.join("\n  ")}
)`;

const schDoc = (...forms) => `(kicad_sch (version 20231120) (generator eeschema)
  (paper "A4")
  (lib_symbols
    (symbol "Device:R"
      (symbol "R_0_1"
        (rectangle (start -1 -2.5) (end 1 2.5) (stroke (width 0.15))))
      (symbol "R_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
        (pin passive line (at 0 -3.81 90) (length 1.27) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))
      )
    )
  )
  ${forms.join("\n  ")}
)`;

function makeDomHarness() {
  const docListeners = new Map();
  class MockNode {
    constructor(tag, text = "", ns = null) {
      this.tagName = ns ? tag : String(tag || "").toUpperCase();
      this.namespaceURI = ns;
      this.children = [];
      this.attributes = {};
      this.style = {};
      this._text = text;
      this.hidden = false;
      this.value = "";
      this.disabled = false;
      this.scrollTop = 0;
      this.scrollHeight = 1000;
      this.clientHeight = 200;
    }
    append(...items) {
      for (const item of items) {
        if (typeof item === "string") {
          this.children.push(new MockNode(undefined, item));
          continue;
        }
        item.remove?.();
        item.parentElement = this;
        this.children.push(item);
      }
    }
    replaceChildren(...items) {
      for (const item of this.children) item.parentElement = null;
      this.children = [];
      this._text = "";
      this.append(...items);
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
        this.parentElement = null;
      }
    }
    set textContent(text) {
      this._text = String(text);
      this.children = [];
    }
    get textContent() {
      return this._text + this.children.map((c) => c.textContent).join("");
    }
    setAttribute(name, val) {
      this.attributes[name] = String(val);
      if (name === "class") this.className = String(val);
    }
    getAttribute(name) {
      return this.attributes[name];
    }
    removeAttribute(name) {
      delete this.attributes[name];
    }
    contains(other) {
      return this === other || this.children.some((c) => c.contains(other));
    }
    focus() {
      doc.activeElement = this;
    }
    setSelectionRange(start, end) {
      this.selectionStart = start;
      this.selectionEnd = end;
    }
    click() {
      return this.onclick?.({ stopPropagation() {} });
    }
  }

  const timers = [];
  let timerSeq = 0;
  const fakeWin = {
    setTimeout(fn, delay) {
      const id = ++timerSeq;
      timers.push({ id, fn, delay, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const entry = timers.find((t) => t.id === id);
      if (entry) entry.cleared = true;
    },
    crypto: {
      randomUUID: () => `mut_${++timerSeq}`
    }
  };

  const doc = {
    body: new MockNode("body"),
    defaultView: fakeWin,
    createElement: (tag) => new MockNode(tag),
    createElementNS: (ns, tag) => new MockNode(tag, "", ns),
    createTextNode: (text) => new MockNode(undefined, text),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of [...(docListeners.get(ev.type) || [])]) fn(ev);
    }
  };

  const walk = (node) => [node, ...node.children.flatMap(walk)];
  const runNextTimer = () => {
    const entry = timers.find((t) => !t.cleared && !t.ran);
    if (!entry) return false;
    entry.ran = true;
    entry.fn();
    return true;
  };

  return { doc, timers, docListeners, MockNode, walk, runNextTimer };
}

test("canHighlightChange enforces file/ref and resolved, closed, merged, or ref-mismatch gating", () => {
  assert.equal(canHighlightChange(null), false);
  assert.equal(canHighlightChange({ anchor: { file: "board.kicad_pcb" } }), false);
  assert.equal(canHighlightChange({ anchor: { ref: "abc1234", file: "" } }), false);

  const openNote = { state: "open", anchor: { file: "board.kicad_pcb", ref: "rev1" } };
  assert.equal(canHighlightChange(openNote), false);
  assert.equal(canHighlightChange(openNote, { ref: "rev1" }), false);
  assert.equal(canHighlightChange(openNote, { ref: "rev2" }), true);

  assert.equal(canHighlightChange({ ...openNote, effectiveState: "resolved" }, { ref: "rev1" }), true);
  assert.equal(canHighlightChange({ ...openNote, state: "closed" }, { ref: "rev1" }), true);
  assert.equal(canHighlightChange({ ...openNote, github: { state: "closed" } }, { ref: "rev1" }), true);
  assert.equal(canHighlightChange({ ...openNote, github: { state: "merged" } }, { ref: "rev1" }), true);
});

test("computeScopedDelta returns unchanged descriptor when beforeSource === afterSource", () => {
  const source = pcbDoc(`(segment (start 0 0) (end 10 0) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-1"))`);
  const result = computeScopedDelta({
    note: { anchor: { file: "board.kicad_pcb", ref: "aaa1111", position: { x: 5, y: 0 } } },
    beforeSource: source,
    afterSource: source,
    filePath: "board.kicad_pcb"
  });
  assert.equal(result.unchanged, true);
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.beforePrimitives, []);
  assert.deepEqual(result.afterPrimitives, []);
  assert.equal(result.vector, null);
  assert.equal(result.targetBounds, null);
  assert.equal(result.summary, "No file changes between revisions");
});

test("computeScopedDelta scopes area anchors, cancels unchanged primitives, and supports x1/y1/x2/y2 and points", () => {
  const unchangedSeg = `(segment (start 10 10) (end 15 10) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-keep"))`;
  const removedSeg = `(segment (start 11 11) (end 14 11) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-old"))`;
  const addedSeg = `(segment (start 11 12) (end 14 12) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-new"))`;
  const addedSeg2 = `(segment (start 11 13) (end 14 13) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-new-2"))`;
  const farSeg = `(segment (start 90 90) (end 95 90) (width 0.25) (layer "F.Cu") (net 1) (uuid "seg-far"))`;

  const beforeSource = pcbDoc(unchangedSeg, removedSeg);
  const afterSource = pcbDoc(unchangedSeg, addedSeg, addedSeg2, farSeg);

  const areaVariants = [
    { x: 10, y: 10, width: 6, height: 5 },
    { x1: 10, y1: 10, x2: 16, y2: 15 },
    { points: [{ x: 10, y: 10 }, { x: 16, y: 10 }, { x: 16, y: 15 }, { x: 10, y: 15 }] }
  ];

  for (const area of areaVariants) {
    const delta = computeScopedDelta({
      note: { anchor: { file: "board.kicad_pcb", ref: "1234567890abcdef", area } },
      beforeSource,
      afterSource,
      filePath: "board.kicad_pcb"
    });
    assert.equal(delta.unchanged, false);
    assert.ok(delta.areaBox);
    assert.equal(delta.areaBox.x, 10);
    assert.equal(delta.areaBox.width, 6);

    const beforeUuids = delta.beforePrimitives.map((p) => p.uuid);
    const afterUuids = delta.afterPrimitives.map((p) => p.uuid);
    assert.ok(beforeUuids.includes("seg-old"));
    assert.ok(!beforeUuids.includes("seg-keep"), "unchanged primitive inside area must not be highlighted");
    assert.ok(!afterUuids.includes("seg-keep"), "unchanged primitive inside area must not be highlighted");
    assert.ok(afterUuids.includes("seg-new"));
    assert.ok(afterUuids.includes("seg-new-2"));
    assert.ok(!afterUuids.includes("seg-far"), "far primitive outside margin must be excluded");
    assert.ok(delta.changes.every((c) => c.after?.uuid !== "seg-far"));
    assert.match(delta.summary, /^Δ /);
    assert.ok(delta.focusBounds.w > 0 && delta.focusBounds.h > 0);
  }
});

test("computeScopedDelta computes component move/rotation vector and includes nearby connected vias within 2.0 mm", () => {
  const fp = (x, y, angle) => `(footprint "Package_SO:SOIC-8" (at ${x} ${y} ${angle}) (layer "F.Cu")
    (property "Reference" "U3")
    (uuid "fp-u3")
    (pad "1" smd rect (at -1 0) (size 0.8 0.8) (layers "F.Cu") (net 2 "+3V3") (uuid "u3-pad1"))
    (pad "2" smd rect (at 1 0) (size 0.8 0.8) (layers "F.Cu") (net 1 "GND") (uuid "u3-pad2"))
  )`;
  const viaNear1 = `(via (at 28.0 20.5) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 2) (uuid "via-1"))`;
  const viaNear2 = `(via (at 28.5 21.0) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 1) (uuid "via-2"))`;
  const viaFar = `(via (at 80 80) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 1) (uuid "via-far"))`;

  const beforeSource = pcbDoc(fp(30, 20, 0));
  const afterSource = pcbDoc(fp(27.6, 20, 90), viaNear1, viaNear2, viaFar);

  const delta = computeScopedDelta({
    note: { anchor: { file: "board.kicad_pcb", ref: "a1b2c3d4e5f6", uuid: "fp-u3", reference: "U3" } },
    beforeSource,
    afterSource,
    filePath: "board.kicad_pcb"
  });

  assert.equal(delta.unchanged, false);
  assert.ok(delta.vector);
  assert.deepEqual(delta.vector.from, { x: 30, y: 20 });
  assert.deepEqual(delta.vector.to, { x: 27.6, y: 20 });
  assert.equal(delta.vector.dx, -2.4);
  assert.equal(delta.vector.dy, 0);
  assert.equal(delta.vector.dAngle, 90);

  const afterUuids = new Set(delta.afterPrimitives.map((p) => p.uuid));
  assert.ok(afterUuids.has("via-1"));
  assert.ok(afterUuids.has("via-2"));
  assert.ok(!afterUuids.has("via-far"));
  assert.ok(delta.afterUuids.includes("fp-u3"));
  assert.ok(delta.afterReferences.includes("U3"));
  assert.match(delta.summary, /-2\.4 mm X/);
  assert.match(delta.summary, /\+90°/);
  assert.match(delta.summary, /\+2 vias/);
});

test("computeScopedDelta scopes net anchors (including unnamed schematic fallback) and point anchors", () => {
  const beforePcb = pcbDoc(
    `(segment (start 0 0) (end 10 0) (width 0.25) (layer "F.Cu") (net 2) (uuid "vcc-1"))`,
    `(segment (start 0 5) (end 10 5) (width 0.25) (layer "F.Cu") (net 1) (uuid "gnd-1"))`
  );
  const afterPcb = pcbDoc(
    `(segment (start 0 0) (end 15 0) (width 0.25) (layer "F.Cu") (net 2) (uuid "vcc-1"))`,
    `(segment (start 0 5) (end 25 5) (width 0.25) (layer "F.Cu") (net 1) (uuid "gnd-1"))`
  );

  const netDelta = computeScopedDelta({
    note: { anchor: { file: "board.kicad_pcb", ref: "r1", netName: "+3V3" } },
    beforeSource: beforePcb,
    afterSource: afterPcb,
    filePath: "board.kicad_pcb"
  });
  assert.equal(netDelta.unchanged, false);
  assert.deepEqual(netDelta.afterNetNames, ["+3V3"]);
  assert.ok(netDelta.afterPrimitives.every((p) => p.netName === "+3V3"));

  // Point fallback (4.0 mm radius around (10, 5) catches gnd-1 change, ignores distant vcc-1 if outside, or vice versa)
  const pointDelta = computeScopedDelta({
    note: { anchor: { file: "board.kicad_pcb", ref: "r1", position: { x: 22, y: 5 } } },
    beforeSource: beforePcb,
    afterSource: afterPcb,
    filePath: "board.kicad_pcb"
  });
  assert.equal(pointDelta.unchanged, false);
  assert.ok(pointDelta.afterPrimitives.some((p) => p.uuid === "gnd-1"));
  assert.ok(!pointDelta.afterPrimitives.some((p) => p.uuid === "vcc-1"));

  // Schematic unnamed net fallback within 2.0 mm of anchor.position
  const beforeSch = schDoc(`(wire (pts (xy 10 10) (xy 15 10)) (uuid "wire-1"))`);
  const afterSch = schDoc(`(wire (pts (xy 10 10) (xy 20 10)) (uuid "wire-1"))`);
  const schNetDelta = computeScopedDelta({
    note: { anchor: { file: "sheet.kicad_sch", ref: "r1", netName: "SDA", position: { x: 11, y: 10 } } },
    beforeSource: beforeSch,
    afterSource: afterSch,
    filePath: "sheet.kicad_sch"
  });
  assert.equal(schNetDelta.unchanged, false);
  assert.ok(schNetDelta.afterPrimitives.some((p) => p.uuid === "wire-1"));
});

test("computeScopedDelta caps beforePrimitives and afterPrimitives at 600 each", () => {
  const segs = [];
  for (let i = 0; i < 650; i++) {
    const y = (i % 65) * 0.1;
    segs.push(`(segment (start 10 ${y}) (end 12 ${y}) (width 0.1) (layer "F.Cu") (net 1) (uuid "s-${i}"))`);
  }
  const beforeSource = pcbDoc();
  const afterSource = pcbDoc(...segs);
  const delta = computeScopedDelta({
    note: { anchor: { file: "board.kicad_pcb", ref: "r1", area: { x: 9, y: -1, width: 10, height: 10 } } },
    beforeSource,
    afterSource,
    filePath: "board.kicad_pcb"
  });
  assert.equal(delta.afterPrimitives.length, 600);
});

test("mountDeltaController renders SVG overlay, banner countdown, Pin toggle, Esc clear, and dispose", () => {
  const h = makeDomHarness();
  const host = new h.MockNode("div");
  const overlay = new h.MockNode("svg", "", "http://www.w3.org/2000/svg");
  h.doc.body.append(host, overlay);

  const focused = [];
  const threeD = [];
  let redraws = 0;

  const ctrl = mountDeltaController({
    document: h.doc,
    host,
    overlay,
    getProjectPoint: (pt) => ({ x: pt.x * 10, y: pt.y * 10 }),
    onFocusBounds: (b) => focused.push(b),
    on3DDelta: (d) => threeD.push(d),
    onRedraw: () => {
      redraws++;
      ctrl.renderOverlay();
    },
    autoClearMs: 3000
  });

  const banner = h.walk(host).find((n) => n.id === "commentDeltaBanner");
  assert.ok(banner);
  assert.equal(banner.hidden, true);
  assert.equal(ctrl.isActive(), false);

  const sampleDelta = {
    anchorRef: "a1b2c3d4e5f67890",
    summary: "-2.4 mm X, +90°, +2 vias",
    areaBox: { x: 1, y: 1, width: 4, height: 4 },
    beforePrimitives: [{ type: "line", points: [{ x: 1, y: 1 }, { x: 2, y: 1 }] }],
    afterPrimitives: [{ type: "circle", x: 3, y: 3, r: 0.5 }],
    vector: { from: { x: 1, y: 1 }, to: { x: 3, y: 3 }, dx: 2, dy: 2, dAngle: 90 },
    focusBounds: { x: 1, y: 1, w: 4, h: 4 }
  };

  ctrl.show(sampleDelta, { currentRef: "main" });
  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.getActive(), sampleDelta);
  assert.equal(banner.hidden, false);
  assert.equal(focused.length, 1);
  assert.equal(threeD[0], sampleDelta);
  assert.equal(redraws, 1);

  const summarySpan = h.walk(banner).find((n) => n.className === "comment-delta-summary");
  assert.match(summarySpan.textContent, /Δ rev a1b2c3d → main/);
  assert.match(summarySpan.textContent, /\(3s\)/);

  const group = overlay.children.find((n) => n.getAttribute("class") === "comment-change-delta-group");
  assert.ok(group);
  assert.equal(group.getAttribute("pointer-events"), "none");
  assert.ok(group.children.some((n) => n.tagName === "polygon" && n.getAttribute("stroke") === "#38bdf8"));
  assert.ok(group.children.some((n) => n.tagName === "line" && n.getAttribute("stroke") === "#f87171"));
  assert.ok(group.children.some((n) => n.tagName === "circle" && n.getAttribute("stroke") === "#34d399"));
  assert.ok(group.children.some((n) => n.tagName === "line" && n.getAttribute("stroke") === "#fbbf24"));
  assert.ok(group.children.some((n) => n.tagName === "line" && n.getAttribute("class") === "comment-delta-vector-leader"));
  assert.ok(group.children.some((n) => n.tagName === "rect" && n.getAttribute("class") === "comment-delta-vector-pill"));
  assert.ok(group.children.some((n) => n.tagName === "text" && /Δ/.test(n.textContent)));

  // Tick 1s -> 2s remaining
  assert.equal(h.runNextTimer(), true);
  assert.match(summarySpan.textContent, /\(2s\)/);

  // Pin stops auto-clear
  const pinBtn = h.walk(banner).find((n) => n.className === "comment-delta-pin");
  pinBtn.click();
  assert.equal(pinBtn.getAttribute("aria-pressed"), "true");
  assert.match(summarySpan.textContent, /\(Pinned\)/);
  assert.equal(h.runNextTimer(), false);

  // Unpin restarts countdown and auto-clears after 3 ticks
  pinBtn.click();
  assert.equal(pinBtn.getAttribute("aria-pressed"), "false");
  assert.match(summarySpan.textContent, /\(3s\)/);
  assert.equal(h.runNextTimer(), true);
  assert.equal(h.runNextTimer(), true);
  assert.equal(h.runNextTimer(), true);
  assert.equal(ctrl.isActive(), false);
  assert.equal(banner.hidden, true);
  assert.equal(threeD.at(-1), null);

  // Show again and dismiss via Escape key
  ctrl.show(sampleDelta);
  assert.equal(ctrl.isActive(), true);
  h.doc.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(ctrl.isActive(), false);
  assert.equal(banner.hidden, true);

  // Show again and dismiss via Clear button, then dispose
  ctrl.show(sampleDelta);
  const clearBtn = h.walk(banner).find((n) => n.className === "comment-delta-clear");
  clearBtn.click();
  assert.equal(ctrl.isActive(), false);

  ctrl.dispose();
  assert.equal(h.walk(host).find((n) => n.id === "commentDeltaBanner"), undefined);
});

test("chat-panel renders Highlight change button for resolved/closed or cross-revision comments without triggering locate", async () => {
  const h = makeDomHarness();
  const container = new h.MockNode("main");
  h.doc.body.append(container);
  let scope = { repository: "owner/board", ref: "b".repeat(40), file: "board.kicad_pcb" };
  const located = [];
  const highlighted = [];

  const resolvedSameRef = comments.validateComment({
    id: "note-resolved",
    text: "Resolved fix on current ref",
    createdAt: "2026-10-27T04:00:00.000Z",
    state: "resolved",
    anchor: { repository: "owner/board", ref: "b".repeat(40), file: "board.kicad_pcb", reference: "U3" }
  });
  const openOldRef = comments.validateComment({
    id: "note-old-ref",
    text: "Open note from earlier ref",
    createdAt: "2026-10-27T04:05:00.000Z",
    state: "open",
    anchor: { repository: "owner/board", ref: "a".repeat(40), file: "board.kicad_pcb", reference: "R1" }
  });
  const openSameRef = comments.validateComment({
    id: "note-open-same",
    text: "Open note on same ref",
    createdAt: "2026-10-27T04:06:00.000Z",
    state: "open",
    anchor: { repository: "owner/board", ref: "b".repeat(40), file: "board.kicad_pcb", reference: "C1" }
  });

  const api = mountChatPanel({
    document: h.doc,
    host: h.doc.defaultView,
    container,
    provider: "github",
    repository: "owner/board",
    comments,
    getScope: () => scope,
    reviewState: (note) => note.state,
    request: async () => ({}),
    onLocate: (anchor) => located.push(anchor),
    onHighlightChange: async (note) => {
      highlighted.push(note);
    }
  });

  api.render({
    kind: "issue",
    number: 1,
    title: "Review changes",
    state: "open",
    id: "1",
    author: "owner",
    body: comments.toMarkdown(resolvedSameRef),
    createdAt: "2026-10-27T04:00:00.000Z",
    updatedAt: "2026-10-27T04:06:00.000Z",
    comments: [
      { id: "10", author: "rev", body: comments.toMarkdown(openOldRef), createdAt: "2026-10-27T04:05:00.000Z" },
      { id: "11", author: "rev", body: comments.toMarkdown(openSameRef), createdAt: "2026-10-27T04:06:00.000Z" }
    ],
    capabilities: { create: true, reply: true, edit: false }
  });

  const buttons = h.walk(container).filter((n) => n.className === "chat-highlight-change");
  assert.equal(buttons.length, 2, "only resolvedSameRef and openOldRef should show Highlight change");
  assert.equal(buttons[0].textContent, "Highlight change");

  let stopped = false;
  buttons[0].onclick({ stopPropagation() { stopped = true; } });
  await new Promise(setImmediate);
  assert.equal(stopped, true);
  assert.equal(located.length, 0);
  assert.equal(highlighted.length, 1);
  assert.equal(highlighted[0].id, "note-resolved");
  assert.equal(highlighted[0].effectiveState, "resolved");

  buttons[1].onclick({ stopPropagation() {} });
  await new Promise(setImmediate);
  assert.equal(highlighted.length, 2);
  assert.equal(highlighted[1].id, "note-old-ref");

  api.dispose();
});
