/* Automatic Power Tree extraction and CSP-safe interactive SVG/card UI renderer. */
((root) => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  const GROUND_EXACT = new Set([
    "gnd", "agnd", "dgnd", "pgnd", "sgnd", "cgnd", "hgnd", "gnda", "gndd", "gndp",
    "chassis", "chassis_gnd", "earth", "pe", "vss", "vssa", "vssd", "0v", "com"
  ]);

  const CONTROL_SUFFIX_RE = /(?:^|[_/-])(?:en|enable|shdn|shutdown|stby|standby|pg|pgood|pok|pwr_ok|ok|flt|fault|err|rst|reset|nrst|por|fb|vfb|feedback|adj|comp|ss|softstart|boot|bst|cs|isense|vsense|ovp|uvlo|ocp|ilim|clk|sck|sda|scl|mosi|miso|tx|rx|cts|rts|int|irq|alert|pwm|sync|mode|trim|ntc|ts)$/i;

  const POWER_RAIL_RE = /^\/?(?:\+\d+(?:[._vV]\d+)?V?|\-\d+(?:[._vV]\d+)?V?|V(?:CC|DD|EE|SS|BAT|BATT|BUS|IN|OUT|SYS|CORE|IO|DDA|DDD|REF|USB|AUX|SUP|MAIN|RAIL|DC|AC)|AVDD|DVDD|PVDD|CVDD|IOVDD|AVCC|DVCC|DC_IN|3V3|5V0?|1V8|1V2|2V5|3V0|1V5|0V9|12V|24V|48V|PWR|BATT)(?:$|\b|_)/i;

  const EXTRA_RAIL_RE = /^\/?(?:[+-]?\d{1,3}(?:[._]\d{1,3})?[vV]|[+-]?\d{1,2}[vV]\d{1,2}|(?:VCC|VDD|VEE|VBAT|VBUS|VIN|VOUT|VSYS|VCORE|VIO|VDDA|VDDD|VREF|VUSB|VAUX|VSUP|VMAIN|VRAIL|AVDD|DVDD|PVDD|IOVDD|DC_IN|PWR|BATT)[_-][A-Za-z0-9_+-]+)$/i;

  const REGULATOR_HINT_RE = /(?:^|\b|[_-])(?:LDO|BUCK|BOOST|STEP[-_\s]?DOWN|STEP[-_\s]?UP|REG|REGULATOR|CONVERTER|DCDC|DC-DC|PMIC|SMPS|SWITCHER|CHARGE[-_\s]?PUMP|LOAD[-_\s]?SW(?:ITCH)?|IDEAL[-_\s]?DIODE|EFUSE|HOTSWAP|OR-?ING)(?:$|\b|[_-])/i;

  const REGULATOR_PART_RE = /(?:^|[^A-Z0-9])(?:TLV7\d*|TPS\d+|LM1117|AMS1117|LD1117|NCP1117|AZ1117|AP2112|AP2114|AP22\d+|AP73\d+|AP6\d+|MCP17\d*|MCP18\d*|MCP16\d*|MP14\d*|MP15\d*|MP21\d*|MP23\d*|MP24\d*|MP45\d*|LP29\d*|LP38\d*|LP59\d*|XC62\d*|XC92\d*|SY8\d*|RT\d{3,4}|LT\d{3,4}|LTC\d{3,4}|LTM\d{3,4}|ADP\d{3,4}|MAX1[56789]\d+|MAX77\d+|MAX8\d+|MIC5\d+|MIC2\d+|SPX\d+|HT7\d+|ME62\d*|TMI\d+|ETA\d+|LM25\d+|LM26\d+|LM317|LM337|LM78\d+|LM79\d+|L78\d+|L79\d+|BQ2\d+|ST1S\d+|LMR\d+|AOZ\d+|PAM2\d+|SGM2\d+|SGM6\d+|MT3608)/i;

  const BOOST_HINT_RE = /(?:^|\b|[_-])(?:BOOST|STEP[-_\s]?UP)(?:$|\b|[_-])|(?:^|[^A-Z0-9])(?:TPS61\d+|MT3608|MCP164\d*|MAX17\d+|LT130\d*|LT1930|LTC342\d*|MP34\d*|SY7\d*|AP301\d*|LM273\d*)/i;

  const LDO_HINT_RE = /(?:^|\b|[_-])LDO(?:$|\b|[_-])|(?:^|[^A-Z0-9])(?:TLV7\d*|TPS7\d+|LM1117|AMS1117|LD1117|NCP1117|AZ1117|AP2112|AP2114|AP73\d+|MCP17\d*|MCP18\d*|LP29\d*|LP38\d*|LP59\d*|XC62\d*|MIC5\d+|HT7\d+|ME62\d*|LM317|LM78\d+|L78\d+|SGM2\d+)/i;

  const BUCK_HINT_RE = /(?:^|\b|[_-])(?:BUCK|STEP[-_\s]?DOWN)(?:$|\b|[_-])|(?:^|[^A-Z0-9])(?:TPS5\d+|TPS62\d+|MP14\d*|MP15\d*|MP21\d*|MP23\d*|MP24\d*|SY8\d*|LM25\d+|LMR\d+|AOZ\d+|ST1S\d+|AP6\d+)/i;

  const LOW_OHM_RE = /^(?:0|0[rR]\d*|\d+(?:\.\d+)?\s*m(?:[rR]|ohm|\u03a9|\u2126)?|\d*\.?\d+\s*m?ohm|0\.\d+\s*(?:[rR]|\u03a9|\u2126)?)$/i;

  const PIN_IN_RE = /^(?:V?IN\d*|VI|PVIN\d*|AVIN|SVIN|VBUS|SUP|VSUP|VCC_?IN|VBAT|BATT)$/i;
  const PIN_OUT_RE = /^(?:V?OUT\d*|VO\d*|VREG\d*|LDO\d*|SYS|VSYS)$/i;
  const PIN_SW_RE = /^(?:SW\d*|LX\d*|PH\d*|PHASE\d*|VSW\d*|BUCK\d*)$/i;
  const PIN_FB_RE = /^(?:FB\d*|VFB\d*|ADJ|SENSE|VSENSE)$/i;
  const PIN_GND_RE = /^(?:GND\d*|PGND\d*|AGND\d*|SGND\d*|DGND\d*|VSS\d*|VEE|COM|0V)$/i;

  const SOURCE_RAIL_RE = /^\/?(?:VBUS|VIN|VBAT|BATT|DC_IN|PWR_IN|VAC|\+12V|12V|\+24V|24V|\+48V|48V|\+5V|5V|5V0)(?:$|\b|[_-])/i;
  const CONNECTOR_SOURCE_VALUE_RE = /(?:^|\b|[_-])(?:USB|VBUS|BARREL|DC[-_\s]?JACK|POWER|PWR|BATT|BATTERY|XT30|XT60|JST|AC[-_\s]?IN|SOLAR)(?:$|\b|[_-])/i;

  const sVal = (item) => (item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item);
  const sKind = (node) => (Array.isArray(node) ? String(sVal(node[0]) ?? "") : "");
  const sChildren = (node, name) => (Array.isArray(node) ? node.filter((c) => Array.isArray(c) && sKind(c) === name) : []);
  const sChild = (node, name) => (Array.isArray(node) ? node.find((c) => Array.isArray(c) && sKind(c) === name) : undefined);
  const sField = (node, name) => sVal(sChild(node, name)?.[1]);

  function leafNetName(name) {
    const raw = String(name || "").trim();
    if (!raw) return "";
    const stripped = raw.replace(/^\/+/, "");
    const idx = stripped.lastIndexOf("/");
    return idx >= 0 ? stripped.slice(idx + 1) : stripped;
  }

  function isUnnamedNet(name) {
    const s = String(name || "").trim();
    return !s || /^Unnamed network\b/i.test(s) || /^Net-\(/i.test(s) || /^Net \d+ \(name unavailable\)/i.test(s);
  }

  function isGroundNet(name) {
    const raw = String(name || "").trim();
    if (!raw || isUnnamedNet(raw)) return false;
    const leaf = leafNetName(raw);
    if (!leaf || CONTROL_SUFFIX_RE.test(leaf)) return false;
    const lower = leaf.toLowerCase();
    if (GROUND_EXACT.has(lower)) return true;
    if (/^gnd\b|\bgnd$/i.test(leaf) || /(?:^|[_-])gnd(?:$|[_-])/i.test(leaf)) return true;
    if (/^(?:[a-z]{0,4}gnd(?:\d+|_[a-z0-9]+)?|vss[ad]?)$/i.test(leaf)) return true;
    return false;
  }

  function isPowerRailName(name) {
    const raw = String(name || "").trim();
    if (!raw || isUnnamedNet(raw) || isGroundNet(raw)) return false;
    const leaf = leafNetName(raw);
    if (!leaf || CONTROL_SUFFIX_RE.test(leaf)) return false;
    if (/^(?:SW\d*|LX\d*|PH\d*|Net-.*)$/i.test(leaf)) return false;
    const withSlash = raw.startsWith("/") ? "/" + leaf : leaf;
    return POWER_RAIL_RE.test(raw) || POWER_RAIL_RE.test(withSlash) || EXTRA_RAIL_RE.test(leaf);
  }

  function parseRailVoltage(name) {
    const raw = String(name || "").trim();
    const leaf = leafNetName(raw);
    const tags = [];
    if (/\b(?:VBAT|VBATT|BATT|BATTERY|CELL|LIPO)\b/i.test(leaf) || /^(?:VBAT|VBATT|BATT)/i.test(leaf)) {
      tags.push("Battery");
    }
    if (/^(?:VBUS|VUSB|USB_5V|USB_VBUS)\b/i.test(leaf)) {
      tags.push("USB");
    }

    let voltageV = null;

    // 1. Negative XvY notation, e.g. -3V3, VEE_-5V0
    let m = /(?:^|[_/-])-(\d{1,3})[vV](\d{1,3})(?=$|[_a-zA-Z/-])/.exec(leaf);
    if (m) {
      voltageV = -Number(`${m[1]}.${m[2]}`);
    }

    // 2. Negative decimal/integer voltage, e.g. -5V, -12V, -3.3V, -3_3V
    if (voltageV === null) {
      m = /(?:^|[_/-])-(\d{1,3}(?:[._]\d{1,3})?)[vV](?=$|[_a-zA-Z/-])/.exec(leaf) ||
          /^-(\d{1,3}(?:\.\d{1,3})?)$/.exec(leaf);
      if (m) voltageV = -Number(m[1].replace("_", "."));
    }

    // 3. Positive XvY notation anywhere in token, e.g. +3V3, 3V3, VDD_3V3, 1V8, 1V2, 2V5, 5V0
    if (voltageV === null) {
      m = /(?:^|[+/_-])(\d{1,3})[vV](\d{1,3})(?=$|[_a-zA-Z/-])/.exec(leaf);
      if (m) voltageV = Number(`${m[1]}.${m[2]}`);
    }

    // 4. Positive decimal/integer with V, e.g. +3.3V, 3.3V, +5V, +12V, 24V, VDD_5V
    if (voltageV === null) {
      m = /(?:^|[+/_-])(\d{1,3}(?:[._]\d{1,3})?)[vV](?=$|[_a-zA-Z/-])/.exec(leaf) ||
          /^\+(\d{1,3}(?:\.\d{1,3})?)$/.exec(leaf);
      if (m) voltageV = Number(m[1].replace("_", "."));
    }

    // 5. VBUS / USB 5V standard nominal fallback
    if (voltageV === null && /^(?:VBUS|VUSB)\b/i.test(leaf)) {
      voltageV = 5.0;
    }

    if (voltageV !== null && (!Number.isFinite(voltageV) || voltageV === 0 || Math.abs(voltageV) > 1000)) {
      voltageV = null;
    }

    return {
      voltageV,
      tag: tags[0] || null,
      tags
    };
  }

  function formatVoltage(voltageV, tag) {
    if (typeof voltageV === "number" && Number.isFinite(voltageV)) {
      const sign = voltageV < 0 ? "-" : "";
      const abs = Math.abs(voltageV);
      const text = Number.isInteger(abs) ? abs.toFixed(1).replace(/\.0$/, abs < 10 ? ".0" : "") : String(Math.round(abs * 100) / 100);
      return `${sign}${text}V`;
    }
    if (tag) return tag;
    return "Rail";
  }

  function normalizeCapValue(raw) {
    const s = String(raw || "").trim();
    if (!s || /^c(?:ap(?:acitor)?)?$/i.test(s)) return "Cap";
    // Take primary capacitance token before voltage/dielectric ratings like "100nF 16V X7R"
    const token = s.split(/[\s,/]+/)[0] || s;
    const m = /^(\d+(?:\.\d+)?|\.\d+)\s*([pnu\u00b5\u03bcμm])([fF])?$/i.exec(token) ||
              /^(\d+)([pnu\u00b5\u03bcμ])(\d+)$/i.exec(token);
    if (m) {
      if (m[3] && /^\d+$/.test(m[3])) {
        const unit = m[2].toLowerCase() === "u" || m[2] === "\u03bc" || m[2] === "\u00b5" ? "\u00b5F" : `${m[2].toLowerCase()}F`;
        return `${m[1]}.${m[3]}${unit}`;
      }
      const prefixRaw = m[2];
      const prefix = /^[u\u00b5\u03bcμ]$/i.test(prefixRaw)
        ? "\u00b5"
        : prefixRaw.toLowerCase();
      return `${Number(m[1])}${prefix}F`;
    }
    return token.replace(/(\d)\s*uF\b/gi, "$1\u00b5F");
  }

  function summarizeDecoupling(caps) {
    const count = caps.length;
    if (!count) {
      return { count: 0, capacitors: [], byValue: [], summary: "0 caps" };
    }
    const map = new Map();
    for (const cap of caps) {
      const label = normalizeCapValue(cap.value);
      map.set(label, (map.get(label) || 0) + 1);
    }
    const byValue = [...map.entries()]
      .map(([value, c]) => ({ value, count: c }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    const top = byValue.slice(0, 4).map((g) => `${g.count}\u00d7${g.value}`).join(", ");
    const extra = byValue.length > 4 ? ", \u2026" : "";
    const noun = count === 1 ? "cap" : "caps";
    return {
      count,
      capacitors: caps,
      byValue,
      summary: `${count} ${noun} (${top}${extra})`
    };
  }

  function naturalRefCompare(a, b) {
    const ra = String(a || ""), rb = String(b || "");
    const ma = /^([A-Za-z_]+)(\d+)(.*)$/.exec(ra);
    const mb = /^([A-Za-z_]+)(\d+)(.*)$/.exec(rb);
    if (ma && mb) {
      const p = ma[1].localeCompare(mb[1]);
      if (p !== 0) return p;
      const n = Number(ma[2]) - Number(mb[2]);
      if (n !== 0) return n;
      return ma[3].localeCompare(mb[3]);
    }
    return ra.localeCompare(rb);
  }

  function extractLibraryPinsFromTree(libTree, unitNumber) {
    const pins = new Map();
    if (!Array.isArray(libTree)) return pins;
    const isPowerSym = Boolean(sChild(libTree, "power"));
    const visitBody = (body) => {
      for (const pin of sChildren(body, "pin")) {
        const pinType = String(sVal(pin[1]) ?? "");
        const name = String(sField(pin, "name") ?? "");
        const number = String(sField(pin, "number") ?? "");
        if (number) pins.set(number, { number, name: name === "~" ? "" : name, type: pinType });
      }
    };
    const subSymbols = sChildren(libTree, "symbol");
    if (subSymbols.length) {
      for (const sub of subSymbols) {
        const subName = String(sVal(sub[1]) ?? "");
        const m = /_(\d+)_(\d+)$/.exec(subName);
        if (m) {
          const u = Number(m[1]);
          if (u === 0 || !unitNumber || u === Number(unitNumber)) visitBody(sub);
        } else {
          visitBody(sub);
        }
      }
    }
    visitBody(libTree);
    return { pins, isPowerSym };
  }

  function autoHydrateFromFiles(files) {
    const Diff = root.KiCadDesignDiff || (typeof require === "function" ? require("./design-diff.js") : null);
    const Model = root.KiCadDesignModel || (typeof require === "function" ? require("./design-model.js") : null);
    const Sch = root.KiCadSchematicRenderer || (typeof require === "function" ? require("./schematic-renderer.js") : null);
    const Pcb = root.KiCadPCBRenderer || (typeof require === "function" ? require("./pcb-renderer.js") : null);
    const Net = root.KiCadNetModel || (typeof require === "function" ? require("./net-model.js") : null);
    if (!Diff || !Net) return { objects: [], nets: [] };

    let objects = [];
    try {
      if (Model?.buildProject) {
        objects = Model.buildProject(files).objects;
      } else {
        objects = Diff.projectObjects(files);
      }
    } catch {
      objects = Diff.projectObjects(files);
    }

    const designs = new Map();
    for (const file of files) {
      if (!file || typeof file.content !== "string") continue;
      try {
        const ast = Diff.parse(file.content);
        if (sKind(ast) === "kicad_pcb" && Pcb?.build) {
          designs.set(file.path, Pcb.build(ast, file.path));
        } else if (sKind(ast) === "kicad_sch" && Sch?.build) {
          designs.set(file.path, Sch.build(ast, file.path));
        }
      } catch {
        // Ignore individual render failures; net model degrades gracefully.
      }
    }
    let nets = [];
    try {
      nets = Net.build(files, designs).nets;
    } catch {
      nets = [];
    }
    return { objects, nets };
  }

  function collectFileLibDefinitions(files) {
    const byFile = new Map();
    if (!Array.isArray(files) || !files.length) return byFile;
    const Diff = root.KiCadDesignDiff || (typeof require === "function" ? require("./design-diff.js") : null);
    if (!Diff?.parse) return byFile;
    for (const file of files) {
      if (!file || typeof file.path !== "string" || typeof file.content !== "string") continue;
      if (!/\.(?:kicad_sch|sch)$/i.test(file.path)) continue;
      try {
        const ast = Diff.parse(file.content);
        const lib = sChild(ast, "lib_symbols");
        if (!lib) continue;
        const defs = new Map();
        for (const sym of sChildren(lib, "symbol")) {
          const id = sVal(sym[1]);
          if (typeof id === "string") defs.set(id, sym);
        }
        byFile.set(file.path, defs);
      } catch {
        // Ignore unparseable supplemental file entries.
      }
    }
    return byFile;
  }

  function extract(input = {}) {
    let { objects = [], nets = [], files = [] } = input || {};
    if (!Array.isArray(objects)) objects = [];
    if (!Array.isArray(nets)) nets = [];
    if (!Array.isArray(files)) files = [];

    if (objects.length === 0 && nets.length === 0 && files.length > 0 && typeof files[0]?.content === "string") {
      const hydrated = autoHydrateFromFiles(files);
      objects = hydrated.objects;
      nets = hydrated.nets;
    }

    const fileLibDefs = collectFileLibDefinitions(files);
    const parts = new Map();
    const powerSymbolRefs = new Set();
    const padObjects = [];

    const ensurePart = (ref) => {
      let part = parts.get(ref);
      if (!part) {
        part = {
          reference: ref,
          value: "",
          footprint: "",
          libId: "",
          datasheet: "",
          description: "",
          hasSchematic: false,
          hasPcb: false,
          terminals: new Map()
        };
        parts.set(ref, part);
      }
      return part;
    };

    const ensureTerminal = (part, number) => {
      const key = String(number ?? "");
      let term = part.terminals.get(key);
      if (!term) {
        term = { number: key, name: "", types: new Set(), nets: new Set() };
        part.terminals.set(key, term);
      }
      return term;
    };

    for (const obj of objects) {
      if (!obj || typeof obj !== "object") continue;
      const kind = obj.kind || "";
      const props = obj.properties || obj.metadata?.properties || {};
      if (kind === "pad") {
        padObjects.push(obj);
        continue;
      }
      if (kind !== "symbol" && kind !== "footprint" && kind !== "module") continue;

      const ref = String(obj.reference || props.Reference || "").trim();
      if (!ref) continue;

      // Check if schematic power/flag pseudo-symbol
      const libTree = obj.saved?.library?.tree ||
        fileLibDefs.get(obj.path)?.get(String(props["Library ID"] || props.lib_id || sField(obj.form, "lib_id") || ""));
      if (ref.startsWith("#") || /^PWR_FLAG$/i.test(ref) || /^PWR_FLAG$/i.test(String(props.Value || "")) ||
          (Array.isArray(libTree) && Boolean(sChild(libTree, "power")))) {
        powerSymbolRefs.add(ref);
        continue;
      }

      // Skip explicitly unpopulated (DNP/DNI) components
      if (obj.populated === false || String(props.DNP || "").toLowerCase() === "yes") {
        continue;
      }

      const part = ensurePart(ref);
      const isSch = kind === "symbol";
      const val = String(props.Value ?? obj.value ?? "").trim();
      const fp = String(props.Footprint ?? obj.footprint ?? "").trim();
      const libId = String(props["Library ID"] ?? props.lib_id ?? obj.libId ?? (isSch ? sField(obj.form, "lib_id") || "" : sVal(obj.form?.[1]) || "")).trim();
      const ds = String(props.Datasheet ?? obj.datasheet ?? "").trim();
      const desc = String(props.Description ?? obj.description ?? "").trim();

      if (isSch) {
        part.hasSchematic = true;
        if (val) part.value = val;
        if (fp) part.footprint = fp;
        if (libId) part.libId = libId;
        if (ds && ds !== "~") part.datasheet = ds;
        if (desc) part.description = desc;
      } else {
        part.hasPcb = true;
        if (val && !part.value) part.value = val;
        if ((fp || libId) && !part.footprint) part.footprint = fp || libId;
        if (libId && !part.libId) part.libId = libId;
        if (ds && ds !== "~" && !part.datasheet) part.datasheet = ds;
        if (desc && !part.description) part.description = desc;
      }

      const unit = props.Unit || sField(obj.form, "unit") || 1;
      if (libTree) {
        const { pins } = extractLibraryPinsFromTree(libTree, unit);
        for (const [num, info] of pins) {
          const term = ensureTerminal(part, num);
          if (info.name && !term.name) term.name = info.name;
          if (info.type) term.types.add(info.type);
        }
      }

      // Support PCB footprint inline pads if raw form is present
      if (!isSch && Array.isArray(obj.form)) {
        for (const padForm of sChildren(obj.form, "pad")) {
          const padNum = String(sVal(padForm[1]) ?? "");
          if (!padNum) continue;
          const term = ensureTerminal(part, padNum);
          const pinFn = String(sField(padForm, "pinfunction") ?? "");
          if (pinFn && !term.name) term.name = pinFn;
          const netDecl = sChild(padForm, "net");
          const netName = String(sVal(netDecl?.[2]) ?? "").trim();
          if (netName) term.nets.add(netName);
        }
      }

      // Support synthetic unit-test pin maps/arrays if provided directly on object
      if (Array.isArray(obj.pins)) {
        for (const p of obj.pins) {
          if (!p) continue;
          const num = String(p.number ?? p.pin ?? p.pad ?? "");
          const term = ensureTerminal(part, num || String(part.terminals.size + 1));
          if (p.name && !term.name) term.name = String(p.name);
          if (p.type) term.types.add(String(p.type));
          if (p.net) term.nets.add(String(p.net));
        }
      } else if (obj.pins && typeof obj.pins === "object") {
        for (const [num, info] of Object.entries(obj.pins)) {
          const term = ensureTerminal(part, num);
          if (typeof info === "string") {
            term.name = term.name || info;
          } else if (info && typeof info === "object") {
            if (info.name && !term.name) term.name = String(info.name);
            if (info.type) term.types.add(String(info.type));
            if (info.net) term.nets.add(String(info.net));
          }
        }
      }
    }

    // Attach separate pad records from KiCadDesignModel / KiCadDesignDiff
    for (const padObj of padObjects) {
      if (padObj.populated === false) continue;
      const ref = String(padObj.reference || padObj.metadata?.properties?.Reference || "").trim();
      if (!ref || powerSymbolRefs.has(ref) || ref.startsWith("#")) continue;
      const part = parts.get(ref);
      if (!part) continue;
      const tree = padObj.saved?.tree || padObj.form;
      const padNum = String(sVal(tree?.[1]) ?? padObj.properties?.Pad ?? padObj.label ?? "").trim();
      if (!padNum) continue;
      const term = ensureTerminal(part, padNum);
      const pinFn = String(sField(tree, "pinfunction") ?? padObj.properties?.PinFunction ?? "").trim();
      if (pinFn && !term.name) term.name = pinFn;
      const netDecl = sChild(tree, "net");
      const netName = String(sVal(netDecl?.[2]) ?? "").trim();
      if (netName) term.nets.add(netName);
    }

    // Build unified net table across schematic and PCB nets
    // Prefer clean global/power name when PCB prefixes hierarchical root "/" (e.g. "/+3V3" vs "+3V3")
    const canonicalByRaw = new Map();
    const rawNamesSeen = new Set();
    for (const n of nets) {
      if (!n || typeof n !== "object") continue;
      if (typeof n.name === "string" && n.name) rawNamesSeen.add(n.name);
      if (Array.isArray(n.globalNames)) for (const g of n.globalNames) if (g) rawNamesSeen.add(g);
    }
    const resolveCanonicalNet = (rawName, fileScope = "") => {
      const trimmed = String(rawName || "").trim();
      if (!trimmed) return "";
      if (isUnnamedNet(trimmed)) return fileScope ? `${fileScope}::${trimmed}` : trimmed;
      if (canonicalByRaw.has(trimmed)) return canonicalByRaw.get(trimmed);
      let canonical = trimmed;
      if (trimmed.startsWith("/") && !trimmed.slice(1).includes("/")) {
        const bare = trimmed.slice(1);
        if (rawNamesSeen.has(bare) || isGroundNet(bare) || isPowerRailName(bare)) {
          canonical = bare;
        }
      }
      canonicalByRaw.set(trimmed, canonical);
      return canonical;
    };

    const netTable = new Map();
    const ensureNetEntry = (canonicalName) => {
      let entry = netTable.get(canonicalName);
      if (!entry) {
        entry = {
          name: canonicalName,
          rawNames: new Set([canonicalName]),
          hasPowerSymbol: false,
          hasPowerClass: false,
          isGlobal: false,
          unnamed: false,
          members: [],
          refs: new Set()
        };
        netTable.set(canonicalName, entry);
      }
      return entry;
    };

    for (const net of nets) {
      if (!net || typeof net !== "object") continue;
      const primaryRaw = String(net.globalNames?.[0] || net.name || "").trim();
      if (!primaryRaw) continue;
      const unnamed = isUnnamedNet(primaryRaw);
      const canonical = resolveCanonicalNet(primaryRaw, unnamed ? (net.path || net.id || "") : "");
      const entry = ensureNetEntry(canonical);
      entry.unnamed = entry.unnamed || unnamed;
      if (net.name) entry.rawNames.add(String(net.name));
      if (Array.isArray(net.names)) for (const nm of net.names) if (nm) entry.rawNames.add(String(nm));
      if (Array.isArray(net.globalNames) && net.globalNames.length) {
        entry.isGlobal = true;
        for (const gn of net.globalNames) if (gn) entry.rawNames.add(String(gn));
      }
      if (Array.isArray(net.classAssignments)) {
        if (net.classAssignments.some((c) => /power|^pwr$/i.test(String(c?.name || "")))) {
          entry.hasPowerClass = true;
        }
      }
      for (const m of net.members || []) {
        if (!m || typeof m !== "object") continue;
        const ref = String(m.reference || "").trim();
        if (ref && (ref.startsWith("#PWR") || powerSymbolRefs.has(ref))) {
          entry.hasPowerSymbol = true;
          continue;
        }
        if (!ref || ref.startsWith("#")) continue;
        const part = ensurePart(ref);
        const termNum = String(m.pad || m.pin || "").trim();
        const term = ensureTerminal(part, termNum || "?");
        if (m.direction) term.types.add(String(m.direction));
        if (m.pinName && !term.name) term.name = String(m.pinName);
        term.nets.add(canonical);
        entry.refs.add(ref);
        entry.members.push({
          reference: ref,
          terminal: term.number,
          direction: m.direction || ""
        });
      }
    }

    // Also populate netTable from any terminal.nets discovered directly on pads/synthetic objects
    for (const part of parts.values()) {
      for (const term of part.terminals.values()) {
        const normalizedTermNets = new Set();
        for (const rawNet of term.nets) {
          const canonical = resolveCanonicalNet(rawNet, "");
          if (!canonical) continue;
          normalizedTermNets.add(canonical);
          const entry = ensureNetEntry(canonical);
          entry.rawNames.add(rawNet);
          entry.unnamed = entry.unnamed || isUnnamedNet(rawNet);
          entry.refs.add(part.reference);
          entry.members.push({ reference: part.reference, terminal: term.number, direction: "" });
        }
        term.nets = normalizedTermNets;
      }
    }

    // Identify Ground nets first
    const groundNames = new Set();
    const grounds = [];
    for (const entry of netTable.values()) {
      if (!entry.unnamed && isGroundNet(entry.name)) {
        groundNames.add(entry.name);
        grounds.push({
          name: entry.name,
          netNames: [...entry.rawNames],
          memberCount: entry.refs.size
        });
      }
    }
    grounds.sort((a, b) => a.name.localeCompare(b.name));

    // Helper: inspect component identity & regulator traits
    const partText = (part) => `${part.value} ${part.libId} ${part.description}`;
    const isRegulatorCandidate = (part) => {
      const ref = part.reference;
      if (!/^(?:U|IC|VR|REG|PS|MOD|Q)\d+/i.test(ref)) return false;
      const text = partText(part);
      if (/^(?:VR|REG|PS)\d+/i.test(ref)) return true;
      if (REGULATOR_HINT_RE.test(text) || REGULATOR_PART_RE.test(text)) return true;
      let hasIn = false, hasOutOrSw = false;
      for (const term of part.terminals.values()) {
        if (!term.nets.size) continue;
        const pName = term.name.trim();
        if (PIN_IN_RE.test(pName) || (/^(?:VDD|VCC)$/i.test(pName) && !/^Q\d+/i.test(ref))) hasIn = true;
        if (PIN_OUT_RE.test(pName) || PIN_SW_RE.test(pName) || term.types.has("power_out")) hasOutOrSw = true;
      }
      return hasIn && hasOutOrSw;
    };

    // Detect switching nodes (SW / LX) bridging a regulator IC and an inductor L*
    // so switching nodes are collapsed rather than treated as standalone power rails!
    const switchingNets = new Set();
    for (const entry of netTable.values()) {
      if (groundNames.has(entry.name)) continue;
      const touchedRefs = [...entry.refs];
      const hasInductor = touchedRefs.some((r) => /^L\d+/i.test(r));
      if (!hasInductor) continue;
      let hasSwPinFromReg = false;
      let nonConverterLoad = false;
      for (const r of touchedRefs) {
        const p = parts.get(r);
        if (!p) continue;
        if (/^L\d+/i.test(r) || /^C\d+/i.test(r) || /^D\d+/i.test(r) || /^R\d+/i.test(r)) continue;
        if (isRegulatorCandidate(p)) {
          for (const t of p.terminals.values()) {
            if (!t.nets.has(entry.name)) continue;
            if (PIN_SW_RE.test(t.name) || entry.unnamed || /^(?:SW|LX|PH|VSW)/i.test(leafNetName(entry.name))) {
              hasSwPinFromReg = true;
            }
          }
        } else {
          nonConverterLoad = true;
        }
      }
      if (hasSwPinFromReg && !nonConverterLoad) {
        switchingNets.add(entry.name);
      }
    }

    // Identify Power Rails
    const railMap = new Map();
    for (const entry of netTable.values()) {
      if (entry.unnamed || groundNames.has(entry.name) || switchingNets.has(entry.name)) continue;
      const explicitName = isPowerRailName(entry.name);
      const powerSymOrClass = (entry.hasPowerSymbol || entry.hasPowerClass) && !CONTROL_SUFFIX_RE.test(leafNetName(entry.name));
      if (!explicitName && !powerSymOrClass) continue;

      const { voltageV, tag, tags } = parseRailVoltage(entry.name);
      railMap.set(entry.name, {
        id: entry.name,
        name: entry.name,
        netNames: [...entry.rawNames],
        voltageV,
        tag,
        tags,
        sources: [],
        stages: [],
        parentNames: [],
        childNames: [],
        isRoot: false,
        depth: 0,
        decoupling: { count: 0, capacitors: [], byValue: [], summary: "0 caps" },
        loads: []
      });
    }

    // Identify external Power Sources (Batteries BT*, Connectors J*/P*/USB*/CN*/X* on source rails)
    const sourcePartRefsOnRail = new Map();
    for (const rail of railMap.values()) {
      sourcePartRefsOnRail.set(rail.name, new Set());
      const entry = netTable.get(rail.name);
      if (!entry) continue;
      for (const ref of entry.refs) {
        const part = parts.get(ref);
        if (!part) continue;
        if (/^(?:BT|BAT|BATT)\d+/i.test(ref)) {
          rail.sources.push({ reference: ref, value: part.value || "Battery", kind: "battery" });
          sourcePartRefsOnRail.get(rail.name).add(ref);
          if (!rail.tags.includes("Battery")) {
            rail.tags.push("Battery");
            if (!rail.tag) rail.tag = "Battery";
          }
        } else if (/^(?:J|P|USB|CN|X|CON)\d+/i.test(ref)) {
          const text = partText(part);
          if (SOURCE_RAIL_RE.test(rail.name) || CONNECTOR_SOURCE_VALUE_RE.test(text)) {
            rail.sources.push({ reference: ref, value: part.value || part.libId || "Connector", kind: "connector" });
            sourcePartRefsOnRail.get(rail.name).add(ref);
          }
        }
      }
      rail.sources.sort((a, b) => naturalRefCompare(a.reference, b.reference));
    }

    // Helper: get all distinct power rails & non-ground nets touched by a part
    const getPartNets = (part) => {
      const rails = new Map(); // railName -> { pinNames: Set, pinTypes: Set, terminals: Set }
      const otherNets = new Map(); // netName -> { pinNames: Set, pinTypes: Set }
      let touchesGround = false;
      for (const term of part.terminals.values()) {
        for (const netName of term.nets) {
          if (groundNames.has(netName)) {
            touchesGround = true;
            continue;
          }
          const target = railMap.has(netName) ? rails : otherNets;
          let info = target.get(netName);
          if (!info) {
            info = { pinNames: new Set(), pinTypes: new Set(), terminals: new Set() };
            target.set(netName, info);
          }
          if (term.name) info.pinNames.add(term.name.trim());
          for (const t of term.types) info.pinTypes.add(t);
          info.terminals.add(term.number);
        }
      }
      return { rails, otherNets, touchesGround };
    };

    const candidateEdges = [];
    const consumedPassives = new Set();
    const activeStageParts = new Set();

    const upstreamPriority = (railName) => {
      const r = railMap.get(railName);
      if (!r) return 0;
      let score = 0;
      if (r.sources.length > 0) score += 20;
      if (SOURCE_RAIL_RE.test(railName)) score += 10;
      return score;
    };

    const orientRails = (railA, railB, { aIsIn = false, bIsIn = false, aIsOut = false, bIsOut = false, isBoost = false } = {}) => {
      // (a) Explicit VIN -> VOUT (or Anode -> Cathode) pin roles
      const aPinScore = (aIsIn ? 2 : 0) + (bIsOut ? 2 : 0) - (bIsIn ? 2 : 0) - (aIsOut ? 2 : 0);
      if (aPinScore > 0) return [railA, railB];
      if (aPinScore < 0) return [railB, railA];

      // (b) Higher |voltageV| -> lower |voltageV| (inverted for Boost)
      const va = railMap.get(railA)?.voltageV;
      const vb = railMap.get(railB)?.voltageV;
      if (typeof va === "number" && typeof vb === "number" && Math.abs(va) !== Math.abs(vb)) {
        const aHigher = Math.abs(va) > Math.abs(vb);
        if (isBoost) return aHigher ? [railB, railA] : [railA, railB];
        return aHigher ? [railA, railB] : [railB, railA];
      }

      // (c) Source connector/battery presence (VBUS / VIN / VBAT is upstream)
      const sa = upstreamPriority(railA);
      const sb = upstreamPriority(railB);
      if (sa !== sb) return sa > sb ? [railA, railB] : [railB, railA];

      // Base rail name (e.g. +3V3) upstream of derived rail name (e.g. +3V3_ADC / AVDD)
      if (railB.startsWith(railA) && railB.length > railA.length) return [railA, railB];
      if (railA.startsWith(railB) && railA.length > railB.length) return [railB, railA];

      return railA.localeCompare(railB) <= 0 ? [railA, railB] : [railB, railA];
    };

    // Pass 1: Active Regulators, Buck/Boost Converters, and Load Switches
    for (const part of parts.values()) {
      if (!isRegulatorCandidate(part)) continue;
      const { rails, otherNets } = getPartNets(part);
      const text = partText(part);
      const isBoost = BOOST_HINT_RE.test(text);
      const isLdo = LDO_HINT_RE.test(text);
      const isBuckHint = BUCK_HINT_RE.test(text);

      // Classify rails directly touching the IC into inputs vs outputs vs feedback-only
      const inRails = [];
      const outRails = [];
      const neutralRails = [];

      for (const [rName, info] of rails) {
        const names = [...info.pinNames];
        const hasIn = names.some((n) => PIN_IN_RE.test(n)) ||
          (/^Q\d+/i.test(part.reference) && names.some((n) => /^(?:D|DRAIN)$/i.test(n)));
        const hasOut = names.some((n) => PIN_OUT_RE.test(n) || PIN_SW_RE.test(n)) ||
          info.pinTypes.has("power_out") ||
          (/^Q\d+/i.test(part.reference) && names.some((n) => /^(?:S|SOURCE)$/i.test(n)));
        const onlyFb = names.length > 0 && names.every((n) => PIN_FB_RE.test(n));

        if (onlyFb) continue;
        if (hasIn && !hasOut) inRails.push(rName);
        else if (hasOut && !hasIn) outRails.push(rName);
        else neutralRails.push(rName);
      }

      // Check for switching-node inductor chains: U -> swNet -> L* -> outRail (Buck)
      // or inRail -> L* -> swNet -> U (-> D*) -> outRail (Boost)
      const buckBoostPairs = [];
      for (const [swNet, swInfo] of otherNets) {
        const swEntry = netTable.get(swNet);
        if (!swEntry) continue;
        const isSwPin = [...swInfo.pinNames].some((n) => PIN_SW_RE.test(n) || PIN_OUT_RE.test(n)) ||
          swInfo.pinNames.size === 0 || isBuckHint || isBoost || REGULATOR_PART_RE.test(text);
        if (!isSwPin) continue;

        const inductors = [...swEntry.refs]
          .filter((r) => /^L\d+/i.test(r) && parts.has(r))
          .map((r) => parts.get(r));

        for (const ind of inductors) {
          const indNets = getPartNets(ind);
          for (const [indRail] of indNets.rails) {
            // Case A1: Synchronous Boost converter: inRail (indRail) -> L -> swNet -> U -> outRail
            if (isBoost && outRails.some((o) => o !== indRail)) {
              for (const boostOut of outRails) {
                if (boostOut === indRail) continue;
                buckBoostPairs.push({
                  inRail: indRail,
                  outRail: boostOut,
                  inductor: ind,
                  diode: null,
                  mode: "boost"
                });
              }
              continue;
            }

            // Case A2: Buck converter: inRail (on U) -> swNet -> L -> indRail (outRail)
            const candidateInputs = inRails.length ? inRails : neutralRails.filter((r) => r !== indRail);
            for (const candIn of candidateInputs) {
              if (candIn === indRail) continue;
              buckBoostPairs.push({
                inRail: candIn,
                outRail: indRail,
                inductor: ind,
                diode: null,
                mode: "buck"
              });
            }

            // Case B: Non-synchronous Boost: indRail -> L -> swNet (U.SW) -> D_catch -> outRail
            if (buckBoostPairs.length === 0) {
              const diodes = [...swEntry.refs]
                .filter((r) => /^D\d+/i.test(r) && parts.has(r))
                .map((r) => parts.get(r));
              for (const d of diodes) {
                const dNets = getPartNets(d);
                for (const [dRail] of dNets.rails) {
                  if (dRail === indRail) continue;
                  buckBoostPairs.push({
                    inRail: indRail,
                    outRail: dRail,
                    inductor: ind,
                    diode: d,
                    mode: "boost"
                  });
                }
              }
            }
          }
        }
      }

      const bridgedOutRails = new Set();
      for (const bb of buckBoostPairs) {
        consumedPassives.add(bb.inductor.reference);
        if (bb.diode) consumedPassives.add(bb.diode.reference);
        activeStageParts.add(part.reference);
        bridgedOutRails.add(bb.outRail);
        const comps = [part.reference, bb.inductor.reference, ...(bb.diode ? [bb.diode.reference] : [])];
        const stageType = bb.mode === "boost" ? "Boost Converter" : "Buck Converter";
        const indLabel = bb.inductor.value ? `${bb.inductor.reference} ${bb.inductor.value}` : bb.inductor.reference;
        const mainLabel = part.value ? `${part.reference} ${part.value}` : part.reference;
        candidateEdges.push({
          inRail: bb.inRail,
          outRail: bb.outRail,
          reference: part.reference,
          inductor: bb.inductor.reference,
          inductorValue: bb.inductor.value || "",
          components: comps,
          value: part.value || part.libId || "",
          kind: bb.mode,
          stageType,
          label: `${mainLabel} + ${indLabel}`,
          confidence: 100
        });
      }

      // Direct regulator rails (LDOs, integrated converters, load switches, PMIC LDO channels)
      if (inRails.length && outRails.length) {
        for (const inR of inRails) {
          for (const outR of outRails) {
            if (inR === outR || bridgedOutRails.has(outR)) continue;
            activeStageParts.add(part.reference);
            const stageKind = /^Q\d+/i.test(part.reference) ? "switch" : isBoost ? "boost" : isLdo ? "ldo" : isBuckHint ? "buck" : "regulator";
            const stageType = stageKind === "switch" ? "Load Switch" : stageKind === "ldo" ? "LDO Regulator" : stageKind === "boost" ? "Boost Converter" : stageKind === "buck" ? "Buck Converter" : "Regulator";
            candidateEdges.push({
              inRail: inR,
              outRail: outR,
              reference: part.reference,
              inductor: null,
              components: [part.reference],
              value: part.value || part.libId || "",
              kind: stageKind,
              stageType,
              label: part.value ? `${part.reference} ${part.value}` : part.reference,
              confidence: 95
            });
          }
        }
      } else {
        // Fallback when pin names are generic (e.g. PCB-only pads 1/2/3 or VDD/OUT)
        const allDirect = [...new Set([...inRails, ...outRails, ...neutralRails])];
        if (allDirect.length >= 2) {
          // Pick best upstream rail and connect to remaining non-bridged rails
          const sorted = [...allDirect].sort((a, b) => {
            const [first] = orientRails(a, b, {
              aIsIn: inRails.includes(a),
              bIsIn: inRails.includes(b),
              aIsOut: outRails.includes(a),
              bIsOut: outRails.includes(b),
              isBoost
            });
            return first === a ? -1 : 1;
          });
          const primaryIn = sorted[0];
          for (let i = 1; i < sorted.length; i++) {
            const outR = sorted[i];
            if (outR === primaryIn || bridgedOutRails.has(outR)) continue;
            activeStageParts.add(part.reference);
            const stageKind = /^Q\d+/i.test(part.reference) ? "switch" : isBoost ? "boost" : isLdo ? "ldo" : isBuckHint ? "buck" : "regulator";
            const stageType = stageKind === "switch" ? "Load Switch" : stageKind === "ldo" ? "LDO Regulator" : stageKind === "boost" ? "Boost Converter" : stageKind === "buck" ? "Buck Converter" : "Regulator";
            candidateEdges.push({
              inRail: primaryIn,
              outRail: outR,
              reference: part.reference,
              inductor: null,
              components: [part.reference],
              value: part.value || part.libId || "",
              kind: stageKind,
              stageType,
              label: part.value ? `${part.reference} ${part.value}` : part.reference,
              confidence: 85
            });
          }
        }
      }
    }

    // Track which rails already have an active regulator output or external source
    // so passive bridges orient naturally from powered rail -> filtered/derived rail!
    const activelyPoweredRails = new Set();
    for (const r of railMap.values()) if (r.sources.length) activelyPoweredRails.add(r.name);
    for (const e of candidateEdges) activelyPoweredRails.add(e.outRail);

    // Pass 2: Passive Rail Bridges (FB*, F*, L*, D*, low-ohm R*)
    for (const part of parts.values()) {
      const ref = part.reference;
      if (consumedPassives.has(ref) || activeStageParts.has(ref)) continue;

      let passiveKind = null;
      let stageType = null;
      if (/^FB\d+/i.test(ref)) {
        passiveKind = "ferrite";
        stageType = "Ferrite Bead";
      } else if (/^(?:F|PTC)\d+/i.test(ref)) {
        passiveKind = "fuse";
        stageType = "Fuse";
      } else if (/^L\d+/i.test(ref)) {
        passiveKind = "inductor";
        stageType = "Filter Inductor";
      } else if (/^D\d+/i.test(ref)) {
        passiveKind = "diode";
        stageType = "Diode";
      } else if (/^R\d+/i.test(ref) && LOW_OHM_RE.test(part.value.trim())) {
        passiveKind = "shunt";
        stageType = "Sense / Jump Resistor";
      }
      if (!passiveKind) continue;

      const { rails, otherNets, touchesGround } = getPartNets(part);
      if (touchesGround || otherNets.size > 0 || rails.size !== 2) continue;

      const [railA, railB] = [...rails.keys()];
      const infoA = rails.get(railA);
      const infoB = rails.get(railB);

      let aIsIn = false, bIsIn = false, aIsOut = false, bIsOut = false;
      if (passiveKind === "diode") {
        // Current flows Anode (A) -> Cathode (K / C)
        if ([...infoA.pinNames].some((n) => /^(?:A|ANODE)$/i.test(n))) aIsIn = true;
        if ([...infoB.pinNames].some((n) => /^(?:A|ANODE)$/i.test(n))) bIsIn = true;
        if ([...infoA.pinNames].some((n) => /^(?:K|C|CATHODE)$/i.test(n))) aIsOut = true;
        if ([...infoB.pinNames].some((n) => /^(?:K|C|CATHODE)$/i.test(n))) bIsOut = true;
      }

      if (!aIsIn && !bIsIn && !aIsOut && !bIsOut) {
        const aPowered = activelyPoweredRails.has(railA);
        const bPowered = activelyPoweredRails.has(railB);
        if (aPowered && !bPowered) aIsIn = true;
        else if (bPowered && !aPowered) bIsIn = true;
      }

      const [inRail, outRail] = orientRails(railA, railB, { aIsIn, bIsIn, aIsOut, bIsOut, isBoost: false });
      consumedPassives.add(ref);
      candidateEdges.push({
        inRail,
        outRail,
        reference: ref,
        inductor: null,
        components: [ref],
        value: part.value || "",
        kind: passiveKind,
        stageType,
        label: part.value ? `${ref} ${part.value}` : ref,
        confidence: passiveKind === "diode" || passiveKind === "fuse" ? 70 : 60
      });
    }

    // Deduplicate identical (inRail, outRail, reference) edges & break cycles into a clean DAG
    candidateEdges.sort((a, b) =>
      b.confidence - a.confidence ||
      naturalRefCompare(a.reference, b.reference) ||
      a.inRail.localeCompare(b.inRail) ||
      a.outRail.localeCompare(b.outRail)
    );

    const edges = [];
    const seenEdgeKey = new Set();
    const adj = new Map();
    for (const rName of railMap.keys()) adj.set(rName, new Set());

    const canReach = (start, goal) => {
      if (start === goal) return true;
      const queue = [start];
      const visited = new Set([start]);
      while (queue.length) {
        const cur = queue.shift();
        for (const nxt of adj.get(cur) || []) {
          if (nxt === goal) return true;
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      return false;
    };

    for (const cand of candidateEdges) {
      if (!railMap.has(cand.inRail) || !railMap.has(cand.outRail) || cand.inRail === cand.outRail) continue;
      const key = `${cand.inRail}\0${cand.outRail}\0${cand.reference}`;
      if (seenEdgeKey.has(key)) continue;
      // Cycle check: reject cand.inRail -> cand.outRail if cand.inRail is already reachable from cand.outRail
      if (canReach(cand.outRail, cand.inRail)) continue;

      seenEdgeKey.add(key);
      adj.get(cand.inRail).add(cand.outRail);

      const edge = {
        id: `${cand.inRail}->${cand.outRail}:${cand.reference}`,
        from: cand.inRail,
        to: cand.outRail,
        inRail: cand.inRail,
        outRail: cand.outRail,
        reference: cand.reference,
        inductor: cand.inductor,
        ...(cand.inductorValue ? { inductorValue: cand.inductorValue } : {}),
        components: cand.components,
        value: cand.value,
        kind: cand.kind,
        stageType: cand.stageType,
        label: cand.label
      };
      edges.push(edge);
      railMap.get(cand.outRail).stages.push(edge);
      if (!railMap.get(cand.outRail).parentNames.includes(cand.inRail)) {
        railMap.get(cand.outRail).parentNames.push(cand.inRail);
      }
      if (!railMap.get(cand.inRail).childNames.includes(cand.outRail)) {
        railMap.get(cand.inRail).childNames.push(cand.outRail);
      }
    }

    // Compute roots and topological depth across the DAG
    const rails = [...railMap.values()];
    for (const rail of rails) {
      rail.isRoot = rail.parentNames.length === 0;
    }

    const depthMemo = new Map();
    const computeDepth = (name, stack = new Set()) => {
      if (depthMemo.has(name)) return depthMemo.get(name);
      if (stack.has(name)) return 0;
      const rail = railMap.get(name);
      if (!rail || rail.parentNames.length === 0) {
        depthMemo.set(name, 0);
        return 0;
      }
      stack.add(name);
      let d = 0;
      for (const p of rail.parentNames) {
        d = Math.max(d, computeDepth(p, stack) + 1);
      }
      stack.delete(name);
      depthMemo.set(name, d);
      return d;
    };
    for (const rail of rails) {
      rail.depth = computeDepth(rail.name);
    }

    // Summarize Decoupling Capacitors & Active/Functional Loads per Rail
    const distinctLoadRefs = new Set();

    // Pre-find 1-hop resistor-fed LEDs (Rail -> R* -> net -> D_LED -> GND/signal)
    const indirectLedsByRail = new Map();
    for (const part of parts.values()) {
      if (!/^(?:D|LED)\d+/i.test(part.reference) || consumedPassives.has(part.reference)) continue;
      const text = partText(part);
      const isLed = /^LED\d+/i.test(part.reference) || /(?:^|\b|[_-])(?:LED|RGB|WS2812|SK6812|APA102|GREEN|RED|BLUE|AMBER|YELLOW|WHITE)(?:$|\b|[_-])/i.test(text);
      if (!isLed) continue;
      const { rails: dRails, otherNets } = getPartNets(part);
      if (dRails.size > 0) continue; // Direct rail connection handled in main loop
      for (const [midNet] of otherNets) {
        const midEntry = netTable.get(midNet);
        if (!midEntry || midEntry.refs.size > 4) continue;
        for (const rRef of midEntry.refs) {
          if (!/^R\d+/i.test(rRef) || consumedPassives.has(rRef)) continue;
          const rPart = parts.get(rRef);
          if (!rPart) continue;
          const rNets = getPartNets(rPart);
          for (const [rRail] of rNets.rails) {
            if (!indirectLedsByRail.has(rRail)) indirectLedsByRail.set(rRail, []);
            indirectLedsByRail.get(rRail).push(part);
          }
        }
      }
    }

    for (const rail of rails) {
      const entry = netTable.get(rail.name);
      const caps = [];
      const loads = [];
      const seenLoads = new Set();
      const sourceRefs = sourcePartRefsOnRail.get(rail.name) || new Set();

      // Stage parts directly regulating to/from this rail
      const railStageRefs = new Set();
      for (const e of edges) {
        if (e.inRail === rail.name || e.outRail === rail.name) {
          for (const c of e.components) railStageRefs.add(c);
        }
      }

      if (entry) {
        for (const ref of entry.refs) {
          const part = parts.get(ref);
          if (!part) continue;
          if (railStageRefs.has(ref) || consumedPassives.has(ref) || sourceRefs.has(ref)) continue;

          // Decoupling/bulk capacitors bridging this rail to a Ground net
          if (/^(?:C|CP|VC)\d+/i.test(ref)) {
            const pNets = getPartNets(part);
            if (pNets.touchesGround && pNets.rails.size === 1 && pNets.otherNets.size === 0) {
              caps.push({ reference: ref, value: part.value || "Cap" });
            }
            continue;
          }

          // Skip standard pull-up / feedback resistors and non-bridge inductors
          if (/^(?:R|RN|RP|L|FB|F|TP|MH|H|FID|SW)\d+/i.test(ref)) continue;

          // Diodes: include LEDs / smart LEDs; skip simple rail clamp TVS/Zener to GND unless LED
          if (/^(?:D|LED)\d+/i.test(ref)) {
            const text = partText(part);
            const pNets = getPartNets(part);
            const isLed = /^LED\d+/i.test(ref) ||
              /(?:^|\b|[_-])(?:LED|RGB|WS2812|SK6812|APA102|GREEN|RED|BLUE|AMBER|YELLOW|WHITE|OPTO)(?:$|\b|[_-])/i.test(text) ||
              (!pNets.touchesGround && pNets.otherNets.size > 0);
            if (!isLed) continue;
            seenLoads.add(ref);
            distinctLoadRefs.add(ref);
            loads.push({
              reference: ref,
              value: part.value || "LED",
              kind: "led",
              footprint: part.footprint,
              description: part.description
            });
            continue;
          }

          // Active ICs (U*, IC*, op-amps like TLV9044, MCUs, sensors), oscillators (Y*/OSC*), connectors (J*/P*), etc.
          const loadKind = /^(?:Y|XTAL|OSC)\d+/i.test(ref)
            ? "oscillator"
            : /^(?:J|P|CN|CON|X|USB)\d+/i.test(ref)
              ? "connector"
              : /^(?:U|IC|MOD|PS|A|SENS|MK|MIC)\d+/i.test(ref)
                ? "ic"
                : "load";
          seenLoads.add(ref);
          distinctLoadRefs.add(ref);
          loads.push({
            reference: ref,
            value: part.value || part.libId || "",
            kind: loadKind,
            footprint: part.footprint,
            description: part.description
          });
        }
      }

      for (const ledPart of indirectLedsByRail.get(rail.name) || []) {
        if (seenLoads.has(ledPart.reference)) continue;
        seenLoads.add(ledPart.reference);
        distinctLoadRefs.add(ledPart.reference);
        loads.push({
          reference: ledPart.reference,
          value: ledPart.value || "LED",
          kind: "led",
          footprint: ledPart.footprint,
          description: ledPart.description
        });
      }

      caps.sort((a, b) => naturalRefCompare(a.reference, b.reference));
      loads.sort((a, b) => naturalRefCompare(a.reference, b.reference));
      rail.decoupling = summarizeDecoupling(caps);
      rail.loads = loads;
    }

    // Order rails cleanly: roots first (by source priority, higher |V|, name), then topological order
    const railSort = (a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      const sa = upstreamPriority(a.name);
      const sb = upstreamPriority(b.name);
      if (sa !== sb) return sb - sa;
      const va = typeof a.voltageV === "number" ? Math.abs(a.voltageV) : -1;
      const vb = typeof b.voltageV === "number" ? Math.abs(b.voltageV) : -1;
      if (va !== vb) return vb - va;
      return a.name.localeCompare(b.name);
    };

    rails.sort(railSort);
    for (const r of rails) {
      r.childNames.sort((ca, cb) => railSort(railMap.get(ca), railMap.get(cb)));
    }
    const roots = rails.filter((r) => r.isRoot);

    return {
      roots,
      rails,
      nodes: rails,
      edges,
      grounds,
      summary: {
        railCount: rails.length,
        converterCount: edges.length,
        loadCount: distinctLoadRefs.size
      }
    };
  }

  /* ------------------------------------------------------------------------
   * Interactive CSP-safe Power Tree Panel Renderer (SVG + Indented Rail Cards)
   * ---------------------------------------------------------------------- */
  function buildTreeHierarchyRows(tree) {
    const railByName = new Map((tree?.rails || []).map((r) => [r.name, r]));
    const rows = [];
    const visited = new Set();

    const visit = (rail, indent, incomingEdge) => {
      if (!rail) return;
      const firstVisit = !visited.has(rail.name);
      visited.add(rail.name);
      rows.push({ rail, indent, incomingEdge, sharedRepeat: !firstVisit });
      if (!firstVisit) return;
      for (const childName of rail.childNames || []) {
        const child = railByName.get(childName);
        if (!child) continue;
        const edge = (tree.edges || []).find((e) => e.inRail === rail.name && e.outRail === child.name) || null;
        visit(child, indent + 1, edge);
      }
    };

    const roots = tree?.roots?.length ? tree.roots : (tree?.rails || []).filter((r) => r.isRoot);
    for (const rootRail of roots) visit(rootRail, 0, null);
    for (const rail of tree?.rails || []) if (!visited.has(rail.name)) visit(rail, 0, null);
    return rows;
  }

  function railMatchesQuery(rail, incomingEdge, q) {
    if (!q) return true;
    const hay = [
      rail.name,
      ...(rail.netNames || []),
      formatVoltage(rail.voltageV, rail.tag),
      ...(rail.tags || []),
      rail.decoupling?.summary || "",
      ...(rail.sources || []).map((s) => `${s.reference} ${s.value}`),
      ...(rail.stages || []).map((s) => `${s.reference} ${s.inductor || ""} ${s.value} ${s.stageType} ${s.label}`),
      incomingEdge ? `${incomingEdge.reference} ${incomingEdge.value} ${incomingEdge.stageType}` : "",
      ...(rail.loads || []).map((l) => `${l.reference} ${l.value} ${l.description || ""}`)
    ].join(" ").toLowerCase();
    return hay.includes(q);
  }

  function isSelectedRail(rail, selectedNetName) {
    if (!selectedNetName || !rail) return false;
    if (rail.name === selectedNetName) return true;
    if (Array.isArray(rail.netNames) && rail.netNames.includes(selectedNetName)) return true;
    return leafNetName(rail.name) === leafNetName(selectedNetName) && isPowerRailName(selectedNetName);
  }

  function renderSvgDiagram(doc, tree, { onSelectRail, onSelectPart, selectedNetName, getQuery }) {
    const svgWrap = doc.createElement("div");
    svgWrap.className = "power-tree-diagram-wrap";
    Object.assign(svgWrap.style, {
      position: "relative",
      background: "var(--surface, var(--panel, #181a1d))",
      border: "1px solid var(--line, #363b42)",
      borderRadius: "8px",
      overflow: "hidden",
      minHeight: "170px",
      maxHeight: "320px",
      userSelect: "none",
      touchAction: "none"
    });

    const svgEl = (name, attrs = {}) => {
      const n = doc.createElementNS(SVG_NS, name);
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) n.setAttribute(k, String(v));
      }
      return n;
    };

    const railByName = new Map((tree.rails || []).map((r) => [r.name, r]));
    // Group rails by depth column for a crisp left-to-right flow layout
    const columns = new Map();
    let maxDepth = 0;
    for (const r of tree.rails || []) {
      const d = Number.isFinite(r.depth) ? r.depth : 0;
      maxDepth = Math.max(maxDepth, d);
      if (!columns.has(d)) columns.set(d, []);
      columns.get(d).push(r);
    }

    const BOX_W = 166;
    const BOX_H = 54;
    const COL_GAP = 164;
    const ROW_GAP = 22;
    const PAD_X = 24;
    const PAD_Y = 24;

    let maxRows = 1;
    for (const col of columns.values()) maxRows = Math.max(maxRows, col.length);

    const worldW = Math.max(380, PAD_X * 2 + (maxDepth + 1) * BOX_W + maxDepth * COL_GAP);
    const worldH = Math.max(150, PAD_Y * 2 + maxRows * BOX_H + Math.max(0, maxRows - 1) * ROW_GAP);

    const positions = new Map();
    for (let d = 0; d <= maxDepth; d++) {
      const col = columns.get(d) || [];
      const colHeight = col.length * BOX_H + Math.max(0, col.length - 1) * ROW_GAP;
      const startY = Math.max(PAD_Y, (worldH - colHeight) / 2);
      const x = PAD_X + d * (BOX_W + COL_GAP);
      col.forEach((rail, idx) => {
        positions.set(rail.name, {
          x,
          y: startY + idx * (BOX_H + ROW_GAP),
          w: BOX_W,
          h: BOX_H
        });
      });
    }

    const svg = svgEl("svg", {
      viewBox: `0 0 ${worldW} ${worldH}`,
      width: "100%",
      height: String(Math.min(300, Math.max(170, worldH))),
      role: "img",
      "aria-label": "Interactive Power Tree diagram"
    });
    Object.assign(svg.style, { display: "block", cursor: "grab" });

    const edgeGroup = svgEl("g", { class: "power-tree-svg-edges" });
    const badgeGroup = svgEl("g", { class: "power-tree-svg-stages" });
    const nodeGroup = svgEl("g", { class: "power-tree-svg-nodes" });

    const updaters = [];

    // Draw edges + converter/pass stage badges
    for (const edge of tree.edges || []) {
      const fromPos = positions.get(edge.inRail);
      const toPos = positions.get(edge.outRail);
      if (!fromPos || !toPos) continue;

      const x1 = fromPos.x + fromPos.w;
      const y1 = fromPos.y + fromPos.h / 2;
      const x2 = toPos.x;
      const y2 = toPos.y + toPos.h / 2;
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;

      const path = svgEl("path", {
        d: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`,
        fill: "none",
        stroke: "var(--line, #4a525d)",
        "stroke-width": "2"
      });
      edgeGroup.append(path);

      // Arrowhead near target rail
      const arrow = svgEl("polygon", {
        points: `${x2},${y2} ${x2 - 7},${y2 - 4} ${x2 - 7},${y2 + 4}`,
        fill: "var(--muted, #9da5b0)"
      });
      edgeGroup.append(arrow);

      // Stage pill badge on curve midpoint
      const stageShort = edge.inductor
        ? `${edge.reference}+${edge.inductor}`
        : edge.reference;
      const badgeW = Math.min(132, Math.max(66, stageShort.length * 7 + 22));
      const badgeH = 22;
      const g = svgEl("g", {
        class: "power-tree-svg-stage-badge",
        tabindex: "0",
        role: "button",
        "aria-label": `Select stage ${edge.label}`
      });
      Object.assign(g.style, { cursor: "pointer" });

      const rect = svgEl("rect", {
        x: midX - badgeW / 2,
        y: midY - badgeH / 2,
        width: badgeW,
        height: badgeH,
        rx: "11",
        fill: "var(--raised, #282c31)",
        stroke: "var(--accent, #79d7c0)",
        "stroke-width": "1.2"
      });
      const label = svgEl("text", {
        x: midX,
        y: midY + 4,
        "text-anchor": "middle",
        fill: "var(--text, #eaedf1)",
        "font-size": "11",
        "font-weight": "600"
      });
      label.textContent = stageShort;
      const title = svgEl("title");
      title.textContent = `${edge.stageType}: ${edge.label} (${edge.inRail} \u2192 ${edge.outRail})`;
      g.append(title, rect, label);

      const activateStage = (ev) => {
        ev?.stopPropagation?.();
        if (typeof onSelectPart === "function") onSelectPart(edge.reference);
      };
      g.addEventListener("click", activateStage);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          activateStage(ev);
        }
      });
      badgeGroup.append(g);

      const targetRail = railByName.get(edge.outRail);
      updaters.push((q) => {
        const match = !q || railMatchesQuery(targetRail, edge, q);
        const opacity = match ? "1" : "0.25";
        path.setAttribute("opacity", opacity);
        arrow.setAttribute("opacity", opacity);
        g.setAttribute("opacity", opacity);
      });
    }

    // Draw Rail Boxes
    for (const rail of tree.rails || []) {
      const pos = positions.get(rail.name);
      if (!pos) continue;
      const selected = isSelectedRail(rail, selectedNetName);
      const g = svgEl("g", {
        class: "power-tree-svg-rail",
        "data-rail": rail.name,
        tabindex: "0",
        role: "button",
        "aria-label": `Select power rail ${rail.name}`
      });
      Object.assign(g.style, { cursor: "pointer" });

      const rect = svgEl("rect", {
        x: pos.x,
        y: pos.y,
        width: pos.w,
        height: pos.h,
        rx: "8",
        fill: selected ? "var(--selected, #283634)" : "var(--panel, #202327)",
        stroke: selected ? "var(--accent, #79d7c0)" : "var(--line, #363b42)",
        "stroke-width": selected ? "2.2" : "1.3"
      });

      const titleText = svgEl("text", {
        x: pos.x + 10,
        y: pos.y + 21,
        fill: "var(--text, #eaedf1)",
        "font-size": "12.5",
        "font-weight": "700"
      });
      titleText.textContent = rail.name.length > 16 ? `${rail.name.slice(0, 15)}\u2026` : rail.name;

      const vText = formatVoltage(rail.voltageV, rail.tag);
      const vBadge = svgEl("text", {
        x: pos.x + pos.w - 10,
        y: pos.y + 21,
        "text-anchor": "end",
        fill: "var(--accent, #79d7c0)",
        "font-size": "11",
        "font-weight": "600"
      });
      vBadge.textContent = vText;

      const subParts = [];
      if (rail.sources?.length) subParts.push(`Src: ${rail.sources[0].reference}`);
      subParts.push(`${rail.loads.length} ${rail.loads.length === 1 ? "load" : "loads"}`);
      if (rail.decoupling?.count) subParts.push(`${rail.decoupling.count} ${rail.decoupling.count === 1 ? "cap" : "caps"}`);
      const subText = svgEl("text", {
        x: pos.x + 10,
        y: pos.y + 40,
        fill: "var(--muted, #9da5b0)",
        "font-size": "10.5"
      });
      subText.textContent = subParts.join(" \u00b7 ");

      const tooltip = svgEl("title");
      tooltip.textContent = `${rail.name} (${vText}) \u2014 ${rail.loads.length} active loads, ${rail.decoupling.summary}`;
      g.append(tooltip, rect, titleText, vBadge, subText);

      const activateRail = (ev) => {
        ev?.stopPropagation?.();
        if (typeof onSelectRail === "function") onSelectRail(rail.name);
      };
      g.addEventListener("click", activateRail);
      g.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          activateRail(ev);
        }
      });
      nodeGroup.append(g);

      updaters.push((q) => {
        const match = !q || railMatchesQuery(rail, rail.stages?.[0] || null, q);
        g.setAttribute("opacity", match ? "1" : "0.25");
      });
    }

    svg.append(edgeGroup, badgeGroup, nodeGroup);
    svgWrap.append(svg);

    // Interactive left-click & right-click drag pan + wheel zoom via SVG viewBox
    let vbX = 0;
    let vbY = 0;
    let vbW = worldW;
    let vbH = worldH;
    let dragging = false;
    let moved = false;
    let startClientX = 0;
    let startClientY = 0;
    let startVbX = 0;
    let startVbY = 0;

    const syncViewBox = () => {
      svg.setAttribute("viewBox", `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
    };

    svg.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
    });

    svg.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0 && ev.button !== 2) return;
      dragging = true;
      moved = false;
      startClientX = ev.clientX || 0;
      startClientY = ev.clientY || 0;
      startVbX = vbX;
      startVbY = vbY;
      svg.style.cursor = "grabbing";
    });

    svg.addEventListener("mousemove", (ev) => {
      if (!dragging) return;
      const dxPx = (ev.clientX || 0) - startClientX;
      const dyPx = (ev.clientY || 0) - startClientY;
      if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) moved = true;
      const rect = typeof svg.getBoundingClientRect === "function" ? svg.getBoundingClientRect() : null;
      const scaleX = rect && rect.width > 0 ? vbW / rect.width : 1;
      const scaleY = rect && rect.height > 0 ? vbH / rect.height : 1;
      vbX = startVbX - dxPx * scaleX;
      vbY = startVbY - dyPx * scaleY;
      syncViewBox();
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      svg.style.cursor = "grab";
    };
    svg.addEventListener("mouseup", endDrag);
    svg.addEventListener("mouseleave", endDrag);

    svg.addEventListener("click", (ev) => {
      if (moved) {
        ev.stopPropagation();
        moved = false;
      }
    }, true);

    svg.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const factor = (ev.deltaY || 0) > 0 ? 1.12 : 1 / 1.12;
      const nextW = Math.min(worldW * 3, Math.max(140, vbW * factor));
      const nextH = Math.min(worldH * 3, Math.max(70, vbH * factor));
      const rect = typeof svg.getBoundingClientRect === "function" ? svg.getBoundingClientRect() : null;
      const rx = rect && rect.width > 0 ? ((ev.clientX || 0) - rect.left) / rect.width : 0.5;
      const ry = rect && rect.height > 0 ? ((ev.clientY || 0) - rect.top) / rect.height : 0.5;
      vbX += (vbW - nextW) * rx;
      vbY += (vbH - nextH) * ry;
      vbW = nextW;
      vbH = nextH;
      syncViewBox();
    }, { passive: false });

    const applyFilter = () => {
      const q = getQuery();
      for (const fn of updaters) fn(q);
    };

    return { element: svgWrap, svg, applyFilter, getViewBox: () => ({ x: vbX, y: vbY, w: vbW, h: vbH }) };
  }

  function renderPanel(holder, tree, { onSelectRail, onSelectPart, selectedNetName = null } = {}) {
    if (!holder) throw new TypeError("Power Tree panel requires a target DOM holder element.");
    const doc = holder.ownerDocument || root.document;
    if (!doc) throw new Error("DOM document is unavailable for Power Tree rendering.");

    const el = (tag, text, className = "") => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined && text !== null) node.textContent = String(text);
      return node;
    };

    if (typeof holder.replaceChildren === "function") holder.replaceChildren();
    else while (holder.firstChild) holder.removeChild(holder.firstChild);

    holder.className = [holder.className, "power-tree-panel"].filter(Boolean).join(" ").trim();
    Object.assign(holder.style, {
      display: "flex",
      flexDirection: "column",
      gap: "10px",
      padding: "10px",
      background: "var(--panel, #202327)",
      color: "var(--text, #eaedf1)",
      boxSizing: "border-box"
    });

    const rails = Array.isArray(tree?.rails) ? tree.rails : [];
    const edges = Array.isArray(tree?.edges) ? tree.edges : [];
    const summary = tree?.summary || { railCount: rails.length, converterCount: edges.length, loadCount: 0 };

    if (!rails.length) {
      const empty = el("p", "No explicit power rails detected on loaded drawings.", "power-tree-empty");
      Object.assign(empty.style, {
        margin: "0",
        padding: "16px 12px",
        borderRadius: "8px",
        border: "1px dashed var(--line, #363b42)",
        background: "var(--raised, #282c31)",
        color: "var(--muted, #9da5b0)",
        textAlign: "center"
      });
      holder.append(empty);
      return holder;
    }

    // 1. Summary Header Bar + Filter Search Input
    const header = el("div", null, "power-tree-header");
    Object.assign(header.style, {
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "8px"
    });

    const summaryText = `${summary.railCount} ${summary.railCount === 1 ? "rail" : "rails"} \u00b7 ${summary.converterCount} ${summary.converterCount === 1 ? "stage" : "stages"} \u00b7 ${summary.loadCount} active ${summary.loadCount === 1 ? "load" : "loads"}`;
    const summaryBadge = el("div", summaryText, "power-tree-summary");
    Object.assign(summaryBadge.style, {
      fontWeight: "600",
      fontSize: "13px",
      color: "var(--text, #eaedf1)"
    });

    const filterInput = el("input", null, "power-tree-filter");
    filterInput.type = "search";
    filterInput.placeholder = "Filter rails, regulators or loads\u2026";
    filterInput.setAttribute("aria-label", "Filter rails, regulators or loads");
    Object.assign(filterInput.style, {
      flex: "1 1 200px",
      maxWidth: "300px",
      padding: "6px 10px",
      borderRadius: "6px",
      border: "1px solid var(--line, #363b42)",
      background: "var(--control, var(--raised, #17191c))",
      color: "var(--text, #eaedf1)"
    });

    header.append(summaryBadge, filterInput);
    holder.append(header);

    let currentQuery = "";
    const getQuery = () => currentQuery;

    // 2. Interactive SVG Power Tree Diagram
    const diagram = renderSvgDiagram(doc, tree, { onSelectRail, onSelectPart, selectedNetName, getQuery });
    holder.append(diagram.element);

    // 3. Indented Rail Hierarchy Cards
    const listWrap = el("div", null, "power-tree-rail-list");
    Object.assign(listWrap.style, {
      display: "flex",
      flexDirection: "column",
      gap: "8px"
    });

    const noMatchMsg = el("p", "No power rails match the current filter.", "power-tree-no-match");
    Object.assign(noMatchMsg.style, {
      display: "none",
      margin: "0",
      padding: "10px",
      color: "var(--muted, #9da5b0)",
      textAlign: "center"
    });

    const hierarchyRows = buildTreeHierarchyRows(tree);
    const cardUpdaters = [];

    for (const row of hierarchyRows) {
      const { rail, indent, incomingEdge } = row;
      const selected = isSelectedRail(rail, selectedNetName);

      const card = el("article", null, "power-tree-rail-card");
      card.setAttribute("data-rail", rail.name);
      card.setAttribute("data-depth", String(indent));
      Object.assign(card.style, {
        marginLeft: `${Math.min(indent, 5) * 18}px`,
        padding: "8px 10px",
        borderRadius: "8px",
        border: selected ? "1.5px solid var(--accent, #79d7c0)" : "1px solid var(--line, #363b42)",
        background: selected ? "var(--selected, #283634)" : "var(--raised, #282c31)",
        display: "flex",
        flexDirection: "column",
        gap: "6px"
      });

      const topRow = el("div", null, "power-tree-card-top");
      Object.assign(topRow.style, {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "6px"
      });

      // Voltage badge
      const vBadge = el("span", formatVoltage(rail.voltageV, rail.tag), "power-tree-voltage-badge");
      Object.assign(vBadge.style, {
        padding: "2px 7px",
        borderRadius: "999px",
        fontSize: "11.5px",
        fontWeight: "700",
        background: "var(--panel, #202327)",
        border: "1px solid var(--accent, #79d7c0)",
        color: "var(--accent, #79d7c0)"
      });
      topRow.append(vBadge);

      // Rail name button
      const railBtn = el("button", rail.name, "power-tree-rail-button");
      railBtn.type = "button";
      railBtn.setAttribute("aria-pressed", selected ? "true" : "false");
      Object.assign(railBtn.style, {
        padding: "3px 9px",
        borderRadius: "6px",
        fontWeight: "700",
        fontSize: "13px",
        cursor: "pointer",
        border: "1px solid var(--line, #363b42)",
        background: "var(--panel, #202327)",
        color: "var(--text, #eaedf1)"
      });
      railBtn.addEventListener("click", () => {
        if (typeof onSelectRail === "function") onSelectRail(rail.name);
      });
      topRow.append(railBtn);

      // Source pills on root/source-fed rails
      for (const src of rail.sources || []) {
        const srcBtn = el("button", src.value ? `${src.reference} ${src.value}` : src.reference, "power-tree-source-pill");
        srcBtn.type = "button";
        srcBtn.title = `Power source ${src.reference}`;
        Object.assign(srcBtn.style, {
          padding: "2px 7px",
          borderRadius: "999px",
          fontSize: "11.5px",
          cursor: "pointer",
          border: "1px solid var(--line, #363b42)",
          background: "var(--panel, #202327)",
          color: "var(--muted, #9da5b0)"
        });
        srcBtn.addEventListener("click", () => {
          if (typeof onSelectPart === "function") onSelectPart(src.reference);
        });
        topRow.append(srcBtn);
      }

      // Converter / pass stage pills feeding this rail
      const stagesToRender = incomingEdge ? [incomingEdge] : rail.stages || [];
      for (const stage of stagesToRender) {
        const stageBtn = el("button", `via ${stage.label}`, "power-tree-stage-pill");
        stageBtn.type = "button";
        stageBtn.title = `${stage.stageType} (${stage.inRail} \u2192 ${stage.outRail})`;
        Object.assign(stageBtn.style, {
          padding: "2px 8px",
          borderRadius: "999px",
          fontSize: "11.5px",
          fontWeight: "600",
          cursor: "pointer",
          border: "1px solid var(--accent, #79d7c0)",
          background: "var(--panel, #202327)",
          color: "var(--text, #eaedf1)"
        });
        stageBtn.addEventListener("click", () => {
          if (typeof onSelectPart === "function") onSelectPart(stage.reference);
        });
        topRow.append(stageBtn);
      }

      card.append(topRow);

      // Bottom metadata row: Decoupling summary + Active Load chips
      const metaRow = el("div", null, "power-tree-card-meta");
      Object.assign(metaRow.style, {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "6px",
        fontSize: "12px",
        color: "var(--muted, #9da5b0)"
      });

      const decoupSpan = el("span", rail.decoupling?.summary || "0 caps", "power-tree-decoupling");
      metaRow.append(decoupSpan);

      if (rail.loads?.length) {
        const sep = el("span", "\u00b7");
        metaRow.append(sep);
        const loadsWrap = el("div", null, "power-tree-loads");
        Object.assign(loadsWrap.style, {
          display: "inline-flex",
          flexWrap: "wrap",
          gap: "4px"
        });
        for (const load of rail.loads) {
          const chipLabel = load.value ? `${load.reference} ${load.value}` : load.reference;
          const chip = el("button", chipLabel, "power-tree-load-chip");
          chip.type = "button";
          chip.setAttribute("data-part", load.reference);
          Object.assign(chip.style, {
            padding: "1px 6px",
            borderRadius: "5px",
            fontSize: "11.5px",
            cursor: "pointer",
            border: "1px solid var(--line, #363b42)",
            background: "var(--panel, #202327)",
            color: "var(--text, #eaedf1)"
          });
          chip.addEventListener("click", () => {
            if (typeof onSelectPart === "function") onSelectPart(load.reference);
          });
          loadsWrap.append(chip);
        }
        metaRow.append(loadsWrap);
      }

      card.append(metaRow);
      listWrap.append(card);

      cardUpdaters.push((q) => {
        const visible = !q || railMatchesQuery(rail, incomingEdge, q);
        card.style.display = visible ? "flex" : "none";
        return visible;
      });
    }

    // Ground nets footer note when grounds exist
    if (tree.grounds?.length) {
      const gndNote = el(
        "small",
        `Ground return${tree.grounds.length === 1 ? "" : "s"}: ${tree.grounds.map((g) => g.name).join(", ")}`,
        "power-tree-grounds"
      );
      Object.assign(gndNote.style, { color: "var(--muted, #9da5b0)", fontSize: "11.5px" });
      holder.append(listWrap, noMatchMsg, gndNote);
    } else {
      holder.append(listWrap, noMatchMsg);
    }

    filterInput.addEventListener("input", () => {
      currentQuery = String(filterInput.value || "").trim().toLowerCase();
      let shown = 0;
      for (const updateCard of cardUpdaters) {
        if (updateCard(currentQuery)) shown++;
      }
      noMatchMsg.style.display = shown === 0 ? "block" : "none";
      diagram.applyFilter();
    });

    return holder;
  }

  const api = {
    extract,
    renderPanel,
    isGroundNet,
    isPowerRailName,
    parseRailVoltage
  };

  root.KiCadPowerTree = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis === "object" ? globalThis : this);
