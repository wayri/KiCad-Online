const test = require("node:test");
const assert = require("node:assert/strict");

const KiCadPowerTree = require("../power-tree.js");
const KiCadDesignDiff = require("../design-diff.js");
const KiCadDesignModel = require("../design-model.js");
const KiCadSchematicRenderer = require("../schematic-renderer.js");
const KiCadPCBRenderer = require("../pcb-renderer.js");
const KiCadNetModel = require("../net-model.js");

function createMockDom() {
  let innerHtmlUsed = false;
  let unsafeUrlStyleUsed = false;

  class MockElement {
    constructor(tagName, namespaceURI = null, ownerDocument = null) {
      this.tagName = String(tagName).toUpperCase();
      this.nodeName = this.tagName;
      this.namespaceURI = namespaceURI;
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.className = "";
      this._textContent = "";
      this.value = "";
      this.type = "";
      this.placeholder = "";
      this.title = "";
      this._boundingRect = { left: 0, top: 0, width: 600, height: 240 };

      const styleTarget = {};
      this.style = new Proxy(styleTarget, {
        set(target, prop, val) {
          const str = String(val ?? "");
          if (/url\s*\(\s*['"]?data:/i.test(str)) unsafeUrlStyleUsed = true;
          target[prop] = str;
          return true;
        },
        get(target, prop) {
          if (prop === "setProperty") {
            return (k, v) => {
              if (/url\s*\(\s*['"]?data:/i.test(String(v ?? ""))) unsafeUrlStyleUsed = true;
              target[k] = String(v ?? "");
            };
          }
          return target[prop];
        }
      });
    }

    set innerHTML(_val) {
      innerHtmlUsed = true;
      throw new Error("CSP violation: innerHTML is forbidden");
    }

    get innerHTML() {
      return "";
    }

    get firstChild() {
      return this.children[0] || null;
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join("");
    }

    set textContent(val) {
      this.children = [];
      this._textContent = String(val ?? "");
    }

    setAttribute(name, val) {
      const s = String(val ?? "");
      if (name === "style" && /url\s*\(\s*['"]?data:/i.test(s)) unsafeUrlStyleUsed = true;
      this.attributes.set(name, s);
    }

    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }

    appendChild(child) {
      if (child && typeof child === "object") {
        child.parentNode = this;
        this.children.push(child);
      }
      return child;
    }

    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === "string") {
          const span = new MockElement("#text", null, this.ownerDocument);
          span._textContent = n;
          this.appendChild(span);
        } else if (n) {
          this.appendChild(n);
        }
      }
    }

    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      return child;
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._textContent = "";
      this.append(...nodes);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    dispatchEvent(type, init = {}) {
      let stopped = false;
      let defaultPrevented = false;
      const ev = {
        type,
        target: this,
        ...init,
        stopPropagation() { stopped = true; },
        preventDefault() { defaultPrevented = true; }
      };
      for (const fn of this.listeners.get(type) || []) {
        fn(ev);
        if (stopped) break;
      }
      return { stopped, defaultPrevented };
    }

    getBoundingClientRect() {
      return this._boundingRect;
    }

    queryAll(predicate, out = []) {
      if (predicate(this)) out.push(this);
      for (const c of this.children) {
        if (typeof c.queryAll === "function") c.queryAll(predicate, out);
      }
      return out;
    }
  }

  const doc = {
    createElement(tag) {
      return new MockElement(tag, null, doc);
    },
    createElementNS(ns, tag) {
      return new MockElement(tag, ns, doc);
    }
  };

  return {
    doc,
    holder: doc.createElement("div"),
    wasInnerHtmlUsed: () => innerHtmlUsed,
    wasUnsafeUrlStyleUsed: () => unsafeUrlStyleUsed
  };
}

test("ground net, power rail name, and nominal voltage parsers match electrical conventions", () => {
  for (const gnd of ["GND", "AGND", "DGND", "PGND", "SGND", "CHASSIS", "EARTH", "VSS", "VSSA", "0V", "COM", "/Power/AGND", "GND_DIGITAL", "ANALOG_GND"]) {
    assert.equal(KiCadPowerTree.isGroundNet(gnd), true, `Expected ${gnd} to be Ground`);
    assert.equal(KiCadPowerTree.isPowerRailName(gnd), false, `Ground ${gnd} must not be classified as a rail`);
  }
  assert.equal(KiCadPowerTree.isGroundNet("PGND_EN"), false);

  const cases = [
    ["+3V3", 3.3, null],
    ["3.3V", 3.3, null],
    ["VDD_3V3", 3.3, null],
    ["+5V", 5.0, null],
    ["VBUS", 5.0, "USB"],
    ["5V0", 5.0, null],
    ["1V8", 1.8, null],
    ["1V2", 1.2, null],
    ["2V5", 2.5, null],
    ["+12V", 12, null],
    ["-5V", -5, null],
    ["VBAT", null, "Battery"]
  ];
  for (const [name, expectedV, expectedTag] of cases) {
    assert.equal(KiCadPowerTree.isPowerRailName(name), true, `Expected ${name} to be recognized as a power rail`);
    const parsed = KiCadPowerTree.parseRailVoltage(name);
    assert.equal(parsed.voltageV, expectedV, `Voltage mismatch for ${name}`);
    if (expectedTag) assert.equal(parsed.tag, expectedTag, `Tag mismatch for ${name}`);
  }
});

test("extracts multi-stage buck + LDO + ferrite + battery tree, collapsing SW inductor chain and deduplicating schematic/PCB parts", () => {
  // Build a realistic schematic + PCB project with:
  // - J1 (USB_C) + +12V barrel rail -> U1 (TPS5430 Buck) -> SW_NODE -> L1 (4.7uH) -> +5V
  // - +5V -> U2 (AMS1117-3.3 LDO) -> +3V3 (with 6 decoupling caps: 4x100nF, 2x10uF, powering U3 STM32G431 & Y1 25MHz)
  // - +3V3 -> FB1 (600R@100MHz) -> +3V3_ADC (filtered analog rail)
  // - BT1 (CR2032) -> VBAT powering U4 (TLV9044 quad op-amp)
  const objects = [
    // Schematic symbols
    {
      kind: "symbol",
      reference: "J1",
      properties: { Reference: "J1", Value: "Barrel_Jack_12V", Footprint: "Connector:BarrelJack", Description: "DC Power Input" },
      pins: [{ number: "1", name: "PWR", net: "+12V" }, { number: "2", name: "GND", net: "GND" }]
    },
    {
      kind: "symbol",
      reference: "U1",
      properties: { Reference: "U1", Value: "TPS5430", Footprint: "Package_SO:SOIC-8", "Library ID": "Regulator_Switching:TPS5430", Datasheet: "https://ti.com/tps5430" },
      pins: [
        { number: "7", name: "VIN", type: "power_in", net: "+12V" },
        { number: "8", name: "PH", type: "output", net: "Net-(L1-Pad1)" },
        { number: "4", name: "VSENSE", type: "input", net: "+5V" },
        { number: "6", name: "GND", type: "power_in", net: "PGND" }
      ]
    },
    // Duplicate PCB footprint for U1 to verify schematic-preferred property deduplication + extra pad net merge
    {
      kind: "footprint",
      reference: "U1",
      properties: { Reference: "U1", Value: "SOIC-8-RAW", Footprint: "Package_SO:SOIC-8" },
      pins: [{ number: "7", net: "+12V" }, { number: "8", net: "Net-(L1-Pad1)" }]
    },
    {
      kind: "symbol",
      reference: "L1",
      properties: { Reference: "L1", Value: "4.7uH" },
      pins: [{ number: "1", name: "1", net: "Net-(L1-Pad1)" }, { number: "2", name: "2", net: "+5V" }]
    },
    {
      kind: "symbol",
      reference: "U2",
      properties: { Reference: "U2", Value: "AMS1117-3.3", "Library ID": "Regulator_Linear:AMS1117-3.3" },
      pins: [
        { number: "3", name: "VI", type: "power_in", net: "+5V" },
        { number: "2", name: "VO", type: "power_out", net: "+3V3" },
        { number: "1", name: "GND", type: "power_in", net: "GND" }
      ]
    },
    {
      kind: "symbol",
      reference: "FB1",
      properties: { Reference: "FB1", Value: "600R" },
      pins: [{ number: "1", net: "+3V3" }, { number: "2", net: "+3V3_ADC" }]
    },
    {
      kind: "symbol",
      reference: "R1",
      properties: { Reference: "R1", Value: "10mOhm" },
      pins: [{ number: "1", net: "+5V" }, { number: "2", net: "+5V_SENSE" }]
    },
    {
      kind: "symbol",
      reference: "R99",
      properties: { Reference: "R99", Value: "10k" },
      pins: [{ number: "1", net: "+3V3" }, { number: "2", net: "I2C_SDA" }]
    },
    // 6 decoupling caps on +3V3: 4 x 100nF, 2 x 10uF
    ...[1, 2, 3, 4].map((n) => ({
      kind: "symbol",
      reference: `C${n}`,
      properties: { Reference: `C${n}`, Value: "100nF" },
      pins: [{ number: "1", net: "+3V3" }, { number: "2", net: "GND" }]
    })),
    ...[5, 6].map((n) => ({
      kind: "symbol",
      reference: `C${n}`,
      properties: { Reference: `C${n}`, Value: "10uF" },
      pins: [{ number: "1", net: "+3V3" }, { number: "2", net: "GND" }]
    })),
    // Active loads on +3V3
    {
      kind: "symbol",
      reference: "U3",
      properties: { Reference: "U3", Value: "STM32G431" },
      pins: [
        { number: "1", name: "VDD", type: "power_in", net: "+3V3" },
        { number: "2", name: "VDDA", type: "power_in", net: "+3V3_ADC" },
        { number: "3", name: "VSS", type: "power_in", net: "GND" }
      ]
    },
    {
      kind: "symbol",
      reference: "Y1",
      properties: { Reference: "Y1", Value: "25MHz_XO" },
      pins: [{ number: "4", name: "VCC", net: "+3V3" }, { number: "2", name: "GND", net: "GND" }]
    },
    // Battery rail VBAT + TLV9044 op-amp load
    {
      kind: "symbol",
      reference: "BT1",
      properties: { Reference: "BT1", Value: "CR2032" },
      pins: [{ number: "1", name: "+", net: "VBAT" }, { number: "2", name: "-", net: "GND" }]
    },
    {
      kind: "symbol",
      reference: "U4",
      properties: { Reference: "U4", Value: "TLV9044", Description: "Quad RRIO Op-Amp" },
      pins: [
        { number: "4", name: "V+", type: "power_in", net: "VBAT" },
        { number: "11", name: "V-", type: "power_in", net: "GND" },
        { number: "1", name: "OUT1", type: "output", net: "AMP_OUT" }
      ]
    }
  ];

  const tree = KiCadPowerTree.extract({ objects, nets: [], files: [] });

  assert.equal(tree.summary.railCount, 6); // +12V, +5V, +5V_SENSE, +3V3, +3V3_ADC, VBAT
  assert.equal(tree.summary.converterCount, 4); // U1+L1 buck, U2 LDO, FB1 ferrite, R1 10mOhm shunt
  assert.equal(tree.summary.loadCount, 3); // U3 (STM32G431), Y1 (25MHz_XO), U4 (TLV9044)
  assert.deepEqual(tree.grounds.map((g) => g.name), ["GND", "PGND"]);

  // Root rails should be +12V and VBAT
  assert.deepEqual(tree.roots.map((r) => r.name), ["+12V", "VBAT"]);

  // Buck converter U1 + L1 collapsed cleanly from +12V -> +5V
  const buckEdge = tree.edges.find((e) => e.reference === "U1");
  assert.ok(buckEdge, "Expected U1 buck converter stage");
  assert.equal(buckEdge.inRail, "+12V");
  assert.equal(buckEdge.outRail, "+5V");
  assert.equal(buckEdge.inductor, "L1");
  assert.equal(buckEdge.value, "TPS5430"); // Schematic Value preferred over PCB footprint Value!
  assert.equal(tree.edges.some((e) => e.reference === "L1"), false, "L1 must be collapsed into U1 buck stage, not duplicated");

  // LDO stage +5V -> +3V3
  const ldoEdge = tree.edges.find((e) => e.reference === "U2");
  assert.equal(ldoEdge.inRail, "+5V");
  assert.equal(ldoEdge.outRail, "+3V3");

  // Ferrite bead +3V3 -> +3V3_ADC
  const fbEdge = tree.edges.find((e) => e.reference === "FB1");
  assert.equal(fbEdge.inRail, "+3V3");
  assert.equal(fbEdge.outRail, "+3V3_ADC");

  // Decoupling summary on +3V3
  const rail3v3 = tree.rails.find((r) => r.name === "+3V3");
  assert.equal(rail3v3.decoupling.count, 6);
  assert.equal(rail3v3.decoupling.summary, "6 caps (4\u00d7100nF, 2\u00d710\u00b5F)");
  assert.deepEqual(rail3v3.loads.map((l) => l.reference), ["U3", "Y1"]);

  // VBAT battery tag & TLV9044 op-amp load
  const railVbat = tree.rails.find((r) => r.name === "VBAT");
  assert.equal(railVbat.voltageV, null);
  assert.equal(railVbat.tag, "Battery");
  assert.deepEqual(railVbat.sources.map((s) => s.reference), ["BT1"]);
  assert.deepEqual(railVbat.loads.map((l) => `${l.reference}:${l.value}`), ["U4:TLV9044"]);
});

test("breaks cycles deterministically into a finite DAG", () => {
  const objects = [
    {
      kind: "symbol",
      reference: "U1",
      properties: { Reference: "U1", Value: "LDO_A" },
      pins: [{ number: "1", name: "VIN", net: "VCC_A" }, { number: "2", name: "VOUT", net: "VCC_B" }]
    },
    {
      kind: "symbol",
      reference: "U2",
      properties: { Reference: "U2", Value: "LDO_B" },
      pins: [{ number: "1", name: "VIN", net: "VCC_B" }, { number: "2", name: "VOUT", net: "VCC_C" }]
    },
    {
      kind: "symbol",
      reference: "FB1",
      properties: { Reference: "FB1", Value: "120R" },
      pins: [{ number: "1", net: "VCC_C" }, { number: "2", net: "VCC_A" }]
    }
  ];
  const tree = KiCadPowerTree.extract({ objects });
  assert.equal(tree.rails.length, 3);
  assert.equal(tree.edges.length, 2, "Cycle-closing 3rd edge must be omitted");
  assert.ok(tree.roots.length >= 1, "DAG must retain at least one root");
  assert.doesNotThrow(() => JSON.stringify(tree));
});

test("extracts directly from real KiCad schematic S-expression via KiCadDesignModel and KiCadNetModel", () => {
  const kicadSch = `(kicad_sch
    (version 20231120)
    (generator "eeschema")
    (uuid "11111111-2222-4333-8444-555555555555")
    (paper "A4")
    (lib_symbols
      (symbol "power:VBUS" (power) (pin_numbers hide) (pin_names hide)
        (symbol "VBUS_1_1" (pin power_in line (at 0 0 90) (length 0) (name "VBUS" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))))
      (symbol "power:+3V3" (power) (pin_numbers hide) (pin_names hide)
        (symbol "+3V3_1_1" (pin power_in line (at 0 0 90) (length 0) (name "+3V3" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))))
      (symbol "power:GND" (power) (pin_numbers hide) (pin_names hide)
        (symbol "GND_1_1" (pin power_in line (at 0 0 270) (length 0) (name "GND" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))))
      (symbol "Regulator_Linear:AP2112K-3.3"
        (symbol "AP2112K-3.3_1_1"
          (pin power_in line (at -7.62 2.54 0) (length 2.54) (name "VIN" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
          (pin power_in line (at 0 -7.62 90) (length 2.54) (name "GND" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))
          (pin power_out line (at 7.62 2.54 180) (length 2.54) (name "VOUT" (effects (font (size 1.27 1.27)))) (number "5" (effects (font (size 1.27 1.27)))))))
      (symbol "Device:C"
        (symbol "C_1_1"
          (pin passive line (at 0 3.81 270) (length 2.54) (name "~" (effects (font (size 1.27 1.27)))) (number "1" (effects (font (size 1.27 1.27)))))
          (pin passive line (at 0 -3.81 90) (length 2.54) (name "~" (effects (font (size 1.27 1.27)))) (number "2" (effects (font (size 1.27 1.27)))))))
    )
    (symbol (lib_id "Regulator_Linear:AP2112K-3.3") (at 100 100 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000001")
      (property "Reference" "U1" (at 100 95 0) (effects (font (size 1.27 1.27))))
      (property "Value" "AP2112K-3.3" (at 100 105 0) (effects (font (size 1.27 1.27)))))
    (symbol (lib_id "power:VBUS") (at 92.38 97.46 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000002")
      (property "Reference" "#PWR01" (at 92.38 97.46 0) (effects (font (size 1.27 1.27)) hide))
      (property "Value" "VBUS" (at 92.38 95 0) (effects (font (size 1.27 1.27)))))
    (symbol (lib_id "power:+3V3") (at 107.62 97.46 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000003")
      (property "Reference" "#PWR02" (at 107.62 97.46 0) (effects (font (size 1.27 1.27)) hide))
      (property "Value" "+3V3" (at 107.62 95 0) (effects (font (size 1.27 1.27)))))
    (symbol (lib_id "power:GND") (at 100 107.62 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000004")
      (property "Reference" "#PWR03" (at 100 107.62 0) (effects (font (size 1.27 1.27)) hide))
      (property "Value" "GND" (at 100 110 0) (effects (font (size 1.27 1.27)))))
    (symbol (lib_id "Device:C") (at 120 101.27 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000005")
      (property "Reference" "C1" (at 122 100 0) (effects (font (size 1.27 1.27))))
      (property "Value" "100nF" (at 122 103 0) (effects (font (size 1.27 1.27)))))
    (symbol (lib_id "power:GND") (at 120 105.08 0) (unit 1) (uuid "aaaa1111-0000-4000-8000-000000000006")
      (property "Reference" "#PWR04" (at 120 105.08 0) (effects (font (size 1.27 1.27)) hide))
      (property "Value" "GND" (at 120 108 0) (effects (font (size 1.27 1.27)))))
    (wire (pts (xy 107.62 97.46) (xy 120 97.46)) (stroke (width 0) (type default)) (uuid "bbbb1111-0000-4000-8000-000000000001"))
  )`;

  const files = [{ path: "power.kicad_sch", content: kicadSch }];
  const model = KiCadDesignModel.buildProject(files);
  const ast = KiCadDesignDiff.parse(kicadSch);
  const rendered = KiCadSchematicRenderer.build(ast, "power.kicad_sch");
  const netResult = KiCadNetModel.build(files, new Map([["power.kicad_sch", rendered]]));

  const tree = KiCadPowerTree.extract({ objects: model.objects, nets: netResult.nets, files });
  assert.equal(tree.summary.railCount, 2);
  assert.equal(tree.summary.converterCount, 1);
  assert.equal(tree.roots[0].name, "VBUS");
  assert.equal(tree.edges[0].inRail, "VBUS");
  assert.equal(tree.edges[0].outRail, "+3V3");
  assert.equal(tree.edges[0].reference, "U1");
  const r33 = tree.rails.find((r) => r.name === "+3V3");
  assert.equal(r33.decoupling.summary, "1 cap (1\u00d7100nF)");
});

test("renderPanel creates CSP-safe interactive SVG, filterable rail cards, pan/zoom, and graceful empty state", () => {
  const { holder, wasInnerHtmlUsed, wasUnsafeUrlStyleUsed } = createMockDom();

  // 1. Empty state check
  const emptyTree = KiCadPowerTree.extract({ objects: [], nets: [], files: [] });
  KiCadPowerTree.renderPanel(holder, emptyTree);
  assert.equal(holder.textContent, "No explicit power rails detected on loaded drawings.");

  // 2. Populated interactive tree check
  const tree = KiCadPowerTree.extract({
    objects: [
      {
        kind: "symbol",
        reference: "J1",
        properties: { Reference: "J1", Value: "USB-C" },
        pins: [{ number: "1", net: "VBUS" }, { number: "2", net: "GND" }]
      },
      {
        kind: "symbol",
        reference: "U2",
        properties: { Reference: "U2", Value: "AMS1117-3.3" },
        pins: [{ number: "3", name: "VIN", net: "VBUS" }, { number: "2", name: "VOUT", net: "+3V3" }, { number: "1", name: "GND", net: "GND" }]
      },
      {
        kind: "symbol",
        reference: "U1",
        properties: { Reference: "U1", Value: "RP2040" },
        pins: [{ number: "1", name: "IOVDD", net: "+3V3" }, { number: "2", name: "GND", net: "GND" }]
      },
      {
        kind: "symbol",
        reference: "C1",
        properties: { Reference: "C1", Value: "100nF" },
        pins: [{ number: "1", net: "+3V3" }, { number: "2", net: "GND" }]
      }
    ]
  });

  const selectedRails = [];
  const selectedParts = [];
  KiCadPowerTree.renderPanel(holder, tree, {
    selectedNetName: "+3V3",
    onSelectRail: (name) => selectedRails.push(name),
    onSelectPart: (ref) => selectedParts.push(ref)
  });

  assert.equal(wasInnerHtmlUsed(), false, "innerHTML must never be touched");
  assert.equal(wasUnsafeUrlStyleUsed(), false, "data: URL styles must never be emitted");

  // Summary header check
  const summaryEl = holder.queryAll((n) => n.className === "power-tree-summary")[0];
  assert.equal(summaryEl.textContent, "2 rails \u00b7 1 stage \u00b7 1 active load");

  // Selected rail button state & click callback
  const railButtons = holder.queryAll((n) => n.className === "power-tree-rail-button");
  assert.equal(railButtons.length, 2);
  const btn3v3 = railButtons.find((b) => b.textContent === "+3V3");
  assert.equal(btn3v3.getAttribute("aria-pressed"), "true");
  btn3v3.dispatchEvent("click");
  assert.deepEqual(selectedRails, ["+3V3"]);

  // Stage pill click callback -> U2
  const stagePill = holder.queryAll((n) => n.className === "power-tree-stage-pill")[0];
  assert.ok(stagePill.textContent.includes("U2 AMS1117-3.3"));
  stagePill.dispatchEvent("click");

  // Load chip click callback -> U1
  const loadChip = holder.queryAll((n) => n.className === "power-tree-load-chip")[0];
  assert.equal(loadChip.textContent, "U1 RP2040");
  loadChip.dispatchEvent("click");
  assert.deepEqual(selectedParts, ["U2", "U1"]);

  // SVG Pan (right-click drag) & Wheel Zoom check
  const svg = holder.queryAll((n) => n.tagName === "SVG")[0];
  assert.ok(svg, "SVG diagram must be rendered");
  const initialVb = svg.getAttribute("viewBox");
  svg.dispatchEvent("mousedown", { button: 2, clientX: 100, clientY: 80 });
  svg.dispatchEvent("mousemove", { clientX: 60, clientY: 50 });
  svg.dispatchEvent("mouseup", {});
  const pannedVb = svg.getAttribute("viewBox");
  assert.notEqual(pannedVb, initialVb, "Right-click drag must pan SVG viewBox");

  svg.dispatchEvent("wheel", { deltaY: -120, clientX: 200, clientY: 100 });
  const zoomedVb = svg.getAttribute("viewBox");
  assert.notEqual(zoomedVb, pannedVb, "Wheel must zoom SVG viewBox");

  // Search filter check
  const filterInput = holder.queryAll((n) => n.className === "power-tree-filter")[0];
  filterInput.value = "rp2040";
  filterInput.dispatchEvent("input");
  const cards = holder.queryAll((n) => n.className === "power-tree-rail-card");
  assert.equal(cards.find((c) => c.getAttribute("data-rail") === "VBUS").style.display, "none");
  assert.equal(cards.find((c) => c.getAttribute("data-rail") === "+3V3").style.display, "flex");
});

test("supports Schottky diode OR-ing, boost converters, fuse bridges, and resistor-fed LEDs", () => {
  const tree = KiCadPowerTree.extract({
    objects: [
      {
        kind: "symbol",
        reference: "D1",
        properties: { Reference: "D1", Value: "BAT54C" },
        pins: [{ number: "1", name: "A", net: "VBUS" }, { number: "2", name: "K", net: "VSYS" }]
      },
      {
        kind: "symbol",
        reference: "D2",
        properties: { Reference: "D2", Value: "BAT54C" },
        pins: [{ number: "1", name: "A", net: "VBAT" }, { number: "2", name: "K", net: "VSYS" }]
      },
      {
        kind: "symbol",
        reference: "F1",
        properties: { Reference: "F1", Value: "500mA_PTC" },
        pins: [{ number: "1", net: "VSYS" }, { number: "2", net: "VSYS_FUSED" }]
      },
      {
        kind: "symbol",
        reference: "L2",
        properties: { Reference: "L2", Value: "2.2uH" },
        pins: [{ number: "1", net: "VSYS_FUSED" }, { number: "2", net: "Net-(U5-SW)" }]
      },
      {
        kind: "symbol",
        reference: "U5",
        properties: { Reference: "U5", Value: "TPS61023_BOOST" },
        pins: [
          { number: "1", name: "VIN", net: "VSYS_FUSED" },
          { number: "2", name: "SW", net: "Net-(U5-SW)" },
          { number: "3", name: "VOUT", net: "+12V" },
          { number: "4", name: "GND", net: "GND" }
        ]
      },
      {
        kind: "symbol",
        reference: "R10",
        properties: { Reference: "R10", Value: "1k" },
        pins: [{ number: "1", net: "+12V" }, { number: "2", net: "Net-(D3-A)" }]
      },
      {
        kind: "symbol",
        reference: "D3",
        properties: { Reference: "D3", Value: "LED_GREEN" },
        pins: [{ number: "1", net: "Net-(D3-A)" }, { number: "2", net: "GND" }]
      }
    ]
  });

  assert.deepEqual(tree.roots.map((r) => r.name), ["VBUS", "VBAT"]);
  const boostEdge = tree.edges.find((e) => e.reference === "U5");
  assert.ok(boostEdge);
  assert.equal(boostEdge.inRail, "VSYS_FUSED");
  assert.equal(boostEdge.outRail, "+12V");
  assert.equal(boostEdge.inductor, "L2");
  assert.equal(boostEdge.stageType, "Boost Converter");

  const rail12 = tree.rails.find((r) => r.name === "+12V");
  assert.deepEqual(rail12.loads.map((l) => l.reference), ["D3"]);
});

