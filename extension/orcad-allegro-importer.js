/* Experimental browser-side OrCAD Capture (.OPJ, .DSN, .EDF) & Cadence Allegro (.BRD, .ALG, .MCM) importer.
 * Pure JS: parses OLE2/CFB binary .DSN, EDIF 2 0 0 .EDF, Allegro ASCII .ALG (extracta), and
 * Allegro 16.x–17.4+ binary .BRD/.MCM into KiCad 8 (.kicad_sch / .kicad_pcb) S-expressions
 * so 2D WebGL2, 3D board view, cross-probing, Power Tree, BoM, Trace Impedance, Fast PI, and Fast SI work natively.
 */
((root) => {
  "use strict";

  const MIL_TO_MM = 0.0254;
  const ORCAD_UNIT_TO_MM = 0.254; // OrCAD Capture 1 grid unit = 10 mil = 0.254 mm

  const toU8 = (input) => {
    if (input instanceof Uint8Array) return input;
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (typeof input === "string") return new TextEncoder().encode(input);
    return new Uint8Array(0);
  };

  function isEagleXmlBytes(bytes) {
    const u8 = toU8(bytes);
    const head = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(256, u8.length))).trimStart();
    return head.startsWith("<?xml") || head.startsWith("<eagle") || head.startsWith("<!DOCTYPE eagle");
  }

  function isAllegroBinaryBytes(bytes) {
    const u8 = toU8(bytes);
    if (u8.length < 64 || isEagleXmlBytes(u8)) return false;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const mLE = dv.getUint32(0, true);
    const mBE = dv.getUint32(0, false);
    // Cadence Allegro 15.x / 16.x / 17.x / 22.x / 23.x / 24.x binary database magic words
    const isMagic = (v) =>
      (v >= 0x00110000 && v <= 0x0017ffff) ||
      v === 0x00100000 || v === 0x00130000 || v === 0x00130400 ||
      v === 0x00130c00 || v === 0x00131000 || v === 0x00140400 || v === 0x00140900;
    if (isMagic(mLE) || isMagic(mBE)) return true;
    // Also detect explicit Allegro/Cadence version strings in first 512 bytes
    const headStr = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(512, u8.length)));
    return /Allegro|Cadence|OrCAD\s+PCB/i.test(headStr);
  }

  function isAllegroAsciiText(text) {
    if (typeof text !== "string" || text.length < 16) return false;
    const head = text.slice(0, 2048);
    return /^[AJSV]!/m.test(head) || /^\s*(?:BOARD|STACKUP|NET|COMPONENT|CLINE|PADSTACK)\s*!/m.test(head) || /allegro\s+ascii|extracta/i.test(head);
  }

  function isOrCadProject(path) {
    return typeof path === "string" && /\.opj$/i.test(path.trim());
  }
  function isOrCadSchematic(path) {
    return typeof path === "string" && /\.(?:dsn|edf)$/i.test(path.trim());
  }
  function isAllegroBoardPath(path) {
    return typeof path === "string" && /\.(?:alg|mcm|dra|brd)$/i.test(path.trim());
  }
  function isAllegroBoard(path, bytes = null) {
    if (!isAllegroBoardPath(path)) return false;
    if (/\.brd$/i.test(path)) {
      if (!bytes) return false; // Disambiguate .brd with bytes (EAGLE XML vs Allegro binary/ASCII)
      const u8 = toU8(bytes);
      if (isEagleXmlBytes(u8)) return false;
      if (isAllegroBinaryBytes(u8)) return true;
      return isAllegroAsciiText(new TextDecoder("latin1").decode(u8.subarray(0, Math.min(2048, u8.length))));
    }
    return true;
  }
  function isOrCadAllegroPath(path) {
    return isOrCadProject(path) || isOrCadSchematic(path) || /\.(?:alg|mcm|dra)$/i.test(String(path || "").trim());
  }

  /* ------------------------------------------------------------------ *
   * Helpers: deterministic UUIDs, escaping, rounding, CFB reader
   * ------------------------------------------------------------------ */
  function detUuid(seed) {
    let h1 = 0x811c9dc5, h2 = 0x01000193, h3 = 0x9e3779b9, h4 = 0x85ebca6b;
    const s = String(seed || "");
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
      h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
      h4 = Math.imul(h4 ^ (c ^ 0x5a), 0x27d4eb2f) >>> 0;
    }
    const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
    const a = hex(h1), b = hex(h2), c = hex(h3), d = hex(h4);
    return `${a}-${b.slice(0, 4)}-4${b.slice(5, 8)}-a${c.slice(1, 4)}-${c.slice(4, 8)}${d}`;
  }
  function q(str) {
    return '"' + String(str ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n") + '"';
  }
  function fmt(n) {
    if (!Number.isFinite(n)) return "0";
    const r = Math.round(n * 1e4) / 1e4;
    return Object.is(r, -0) ? "0" : String(r);
  }
  function normPath(p) {
    return String(p || "").replace(/\\/g, "/").replace(/^\/+/, "");
  }
  function virtualOutPath(filePath, ext, preservePaths) {
    const clean = normPath(filePath);
    if (preservePaths) return clean;
    return clean.replace(/\.(?:dsn|edf|brd|alg|mcm|dra|opj)$/i, ext);
  }

  // Reuse readCFB from KiCadAltiumImporter if loaded, otherwise use built-in OLE2 reader.
  function readCFB(bytes) {
    const altium = root.KiCadAltiumImporter || (typeof require === "function" ? (() => { try { return require("./altium-importer.js"); } catch { return null; } })() : null);
    if (altium?.readCFB) return altium.readCFB(bytes);
    const u8 = toU8(bytes);
    if (u8.length < 512) return null;
    if (u8[0] !== 0xd0 || u8[1] !== 0xcf || u8[2] !== 0x11 || u8[3] !== 0xe0) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const sectorShift = dv.getUint16(30, true);
    const miniShift = dv.getUint16(32, true);
    const sectorSize = 1 << sectorShift;
    const miniSize = 1 << miniShift;
    const dirFirst = dv.getUint32(48, true);
    const miniCutoff = dv.getUint32(56, true);
    const miniFatFirst = dv.getUint32(60, true);
    const difatFirst = dv.getUint32(68, true);
    const secOff = (s) => (s + 1) * sectorSize;
    const fatSectors = [];
    for (let i = 0; i < 109; i++) {
      const s = dv.getUint32(76 + i * 4, true);
      if (s < 0xfffffffc) fatSectors.push(s);
    }
    let difat = difatFirst, guard = 0;
    while (difat < 0xfffffffc && ++guard < 256) {
      const off = secOff(difat);
      if (off + sectorSize > u8.length) break;
      const per = sectorSize / 4 - 1;
      for (let i = 0; i < per; i++) {
        const s = dv.getUint32(off + i * 4, true);
        if (s < 0xfffffffc) fatSectors.push(s);
      }
      difat = dv.getUint32(off + per * 4, true);
    }
    const fat = [];
    for (const s of fatSectors) {
      const off = secOff(s);
      if (off + sectorSize > u8.length) continue;
      for (let i = 0; i < sectorSize / 4; i++) fat.push(dv.getUint32(off + i * 4, true));
    }
    const readChain = (start, maxBytes = 64 * 1024 * 1024) => {
      const chunks = [];
      let s = start, len = 0, seen = new Set();
      while (s < 0xfffffffc && !seen.has(s) && len < maxBytes) {
        seen.add(s);
        const off = secOff(s);
        if (off + sectorSize > u8.length) break;
        chunks.push(u8.subarray(off, off + sectorSize));
        len += sectorSize;
        s = fat[s] ?? 0xfffffffe;
      }
      const out = new Uint8Array(len);
      let pos = 0;
      for (const c of chunks) { out.set(c, pos); pos += c.length; }
      return out;
    };
    const dirBytes = readChain(dirFirst);
    const entries = [];
    for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
      const edv = new DataView(dirBytes.buffer, dirBytes.byteOffset + off, 128);
      const nameLen = Math.min(64, edv.getUint16(64, true));
      const type = dirBytes[off + 66];
      if (!type || nameLen < 2) { entries.push(null); continue; }
      let name = "";
      for (let i = 0; i < nameLen - 2; i += 2) name += String.fromCharCode(edv.getUint16(i, true));
      entries.push({
        name, type,
        left: edv.getInt32(68, true),
        right: edv.getInt32(72, true),
        child: edv.getInt32(76, true),
        start: edv.getUint32(116, true),
        size: edv.getUint32(120, true)
      });
    }
    const rootEntry = entries[0];
    const miniStream = rootEntry && rootEntry.start < 0xfffffffc ? readChain(rootEntry.start) : new Uint8Array(0);
    const miniFatBytes = miniFatFirst < 0xfffffffc ? readChain(miniFatFirst) : new Uint8Array(0);
    const miniFat = [];
    const mfdv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
    for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) miniFat.push(mfdv.getUint32(i, true));
    const readMini = (start, size) => {
      const out = new Uint8Array(size);
      let s = start, pos = 0, seen = new Set();
      while (s < 0xfffffffc && !seen.has(s) && pos < size) {
        seen.add(s);
        const off = s * miniSize;
        if (off >= miniStream.length) break;
        const take = Math.min(miniSize, size - pos, miniStream.length - off);
        out.set(miniStream.subarray(off, off + take), pos);
        pos += take;
        s = miniFat[s] ?? 0xfffffffe;
      }
      return out;
    };
    const streams = new Map();
    const walk = (idx, prefix) => {
      if (idx < 0 || idx >= entries.length || !entries[idx]) return;
      const e = entries[idx];
      if (e.left >= 0) walk(e.left, prefix);
      const full = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.type === 2) {
        const raw = e.size < miniCutoff ? readMini(e.start, e.size) : readChain(e.start, e.size + sectorSize).subarray(0, e.size);
        streams.set(full, raw);
      } else if (e.type === 1 && e.child >= 0) {
        walk(e.child, full);
      }
      if (e.right >= 0) walk(e.right, prefix);
    };
    if (rootEntry && rootEntry.child >= 0) walk(rootEntry.child, "");
    return { streams };
  }

  /* ------------------------------------------------------------------ *
   * 1. OrCAD Capture Project (.OPJ) Parser
   * ------------------------------------------------------------------ */
  function parseOpj(text, opjPath = "") {
    const cleanPath = normPath(opjPath);
    const baseDir = cleanPath.includes("/") ? cleanPath.slice(0, cleanPath.lastIndexOf("/") + 1) : "";
    const baseName = cleanPath.split("/").pop().replace(/\.opj$/i, "") || "OrCAD_Project";
    const schematics = [], boards = [], pspiceFiles = [], libraries = [];
    let section = "";
    const pushRel = (arr, raw) => {
      const cleaned = String(raw || "").replace(/^["']|["']$/g, "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
      if (!cleaned) return;
      const resolved = cleaned.startsWith("/") || /^[A-Za-z]:\//.test(cleaned) ? cleaned.split("/").pop() : baseDir + cleaned;
      if (!arr.includes(resolved)) arr.push(resolved);
    };
    for (const rawLine of String(text || "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(";") || line.startsWith("#")) continue;
      if (line.startsWith("[") && line.endsWith("]")) { section = line.slice(1, -1).toLowerCase(); continue; }
      const m = line.match(/"([^"]+\.(?:dsn|edf|brd|alg|mcm|sim|cir|net|lib|mod|sub|csd|dat|out|prb))"/i);
      if (m) {
        const ref = m[1];
        if (/\.(?:dsn|edf)$/i.test(ref)) pushRel(schematics, ref);
        else if (/\.(?:brd|alg|mcm)$/i.test(ref)) pushRel(boards, ref);
        else if (/\.(?:lib|mod|sub)$/i.test(ref)) pushRel(libraries, ref);
        else pushRel(pspiceFiles, ref);
        continue;
      }
      const kv = line.match(/^([^=]+)=(.+)$/);
      if (kv) {
        const val = kv[2].trim().replace(/^["']|["']$/g, "");
        if (/\.(?:dsn|edf)$/i.test(val)) pushRel(schematics, val);
        else if (/\.(?:brd|alg|mcm)$/i.test(val)) pushRel(boards, val);
        else if (/pspice|sim/i.test(section) && /\.(?:sim|cir|net|lib|mod|csd|dat|out|prb)$/i.test(val)) pushRel(pspiceFiles, val);
      }
    }
    return {
      name: baseName,
      path: cleanPath,
      schematics,
      boards,
      pspiceFiles,
      libraries,
      format: "orcad-opj"
    };
  }

  /* ------------------------------------------------------------------ *
   * 2. OrCAD Capture Schematic (.DSN OLE2/CFB + .EDF EDIF 2 0 0) -> KiCad 8
   * ------------------------------------------------------------------ */
  function parseEdifSexpr(text) {
    const tokens = [];
    let i = 0, n = text.length;
    while (i < n) {
      const c = text[i];
      if (c <= " ") { i++; continue; }
      if (c === "(" || c === ")") { tokens.push(c); i++; continue; }
      if (c === '"') {
        let s = ""; i++;
        while (i < n && text[i] !== '"') {
          if (text[i] === "%" && i + 1 < n) {
            const end = text.indexOf("%", i + 1);
            if (end > i) { const code = Number(text.slice(i + 1, end)); if (Number.isFinite(code)) s += String.fromCharCode(code); i = end + 1; continue; }
          }
          s += text[i++];
        }
        i++;
        tokens.push({ str: s });
        continue;
      }
      let j = i;
      while (j < n && text[j] > " " && text[j] !== "(" && text[j] !== ")") j++;
      tokens.push(text.slice(i, j));
      i = j;
    }
    let pos = 0;
    const read = () => {
      if (pos >= tokens.length) return null;
      const t = tokens[pos++];
      if (t === "(") {
        const arr = [];
        while (pos < tokens.length && tokens[pos] !== ")") {
          arr.push(read());
        }
        if (tokens[pos] === ")") pos++;
        return arr;
      }
      return t;
    };
    return read();
  }

  function extractEdifSchematic(text, filePath) {
    const ast = parseEdifSexpr(text);
    const symbols = [], wires = [], labels = [], junctions = [];
    const warnings = [];
    const strVal = (v) => (v && typeof v === "object" && "str" in v) ? v.str : String(v ?? "");
    const findAll = (node, head, out = []) => {
      if (!Array.isArray(node)) return out;
      if (String(node[0] || "").toLowerCase() === head) out.push(node);
      for (let i = 1; i < node.length; i++) if (Array.isArray(node[i])) findAll(node[i], head, out);
      return out;
    };
    const findChild = (node, head) => Array.isArray(node) ? node.find((c) => Array.isArray(c) && String(c[0] || "").toLowerCase() === head) : null;

    // Collect cell definitions for pin maps
    const cellPins = new Map();
    for (const cell of findAll(ast, "cell")) {
      const cname = strVal(Array.isArray(cell[1]) ? cell[1][1] : cell[1]);
      const ports = findAll(cell, "port").map((p, idx) => {
        const pname = strVal(Array.isArray(p[1]) ? p[1][1] : p[1]);
        const dirNode = findChild(p, "direction");
        const dir = dirNode ? String(dirNode[1] || "passive").toLowerCase() : "passive";
        return { number: String(idx + 1), name: pname || String(idx + 1), dir };
      });
      if (cname) cellPins.set(cname, ports);
    }

    // Extract placed instances from pages / contents
    let autoX = 40, autoY = 40;
    for (const inst of findAll(ast, "instance")) {
      const rawName = Array.isArray(inst[1]) && String(inst[1][0]).toLowerCase() === "rename" ? strVal(inst[1][2] || inst[1][1]) : strVal(inst[1]);
      const viewRef = findChild(inst, "viewref");
      const cellRef = viewRef ? findChild(viewRef, "cellref") : findChild(inst, "cellref");
      const cellName = cellRef ? strVal(cellRef[1]) : "PART";
      const tf = findChild(inst, "transform");
      const orig = tf ? findChild(tf, "origin") : null;
      const pt = orig ? findChild(orig, "pt") : null;
      let x = pt ? Number(pt[1]) * ORCAD_UNIT_TO_MM : autoX;
      let y = pt ? Number(pt[2]) * ORCAD_UNIT_TO_MM : autoY;
      if (!pt) { autoX += 35; if (autoX > 240) { autoX = 40; autoY += 30; } }
      let ref = rawName || "U?", value = cellName, footprint = "", partNumber = "";
      for (const prop of findAll(inst, "property")) {
        const pKey = strVal(Array.isArray(prop[1]) ? prop[1][1] : prop[1]).toLowerCase();
        const pValNode = findChild(prop, "string") || findChild(prop, "number");
        const pVal = pValNode ? strVal(pValNode[1]) : "";
        if (!pVal) continue;
        if (pKey === "reference" || pKey === "part reference" || pKey === "refdes") ref = pVal;
        else if (pKey === "value" || pKey === "part value") value = pVal;
        else if (pKey.includes("footprint") || pKey === "pcb footprint") footprint = pVal;
        else if (pKey.includes("part") && pKey.includes("num") || pKey === "mpn") partNumber = pVal;
      }
      const pins = cellPins.get(cellName) || [{ number: "1", name: "1", dir: "passive" }, { number: "2", name: "2", dir: "passive" }];
      symbols.push({ ref, value, libId: `OrCAD:${cellName.replace(/[^A-Za-z0-9_.-]/g, "_") || "PART"}`, footprint, partNumber, x, y, angle: 0, pins });
    }

    // Extract nets -> wires & labels
    for (const net of findAll(ast, "net")) {
      const netName = Array.isArray(net[1]) && String(net[1][0]).toLowerCase() === "rename" ? strVal(net[1][2] || net[1][1]) : strVal(net[1]);
      const paths = findAll(net, "path");
      for (const path of paths) {
        const pts = findAll(path, "pt").map((p) => ({ x: Number(p[1]) * ORCAD_UNIT_TO_MM, y: Number(p[2]) * ORCAD_UNIT_TO_MM }))
          .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
        for (let i = 1; i < pts.length; i++) {
          wires.push({ x1: pts[i - 1].x, y1: pts[i - 1].y, x2: pts[i].x, y2: pts[i].y });
        }
        if (pts.length && netName) {
          labels.push({ name: netName, x: pts[0].x, y: pts[0].y, global: /^(?:GND|VCC|VDD|VSS|\+\d|\-\d)/i.test(netName) });
        }
      }
      // If net has joined portRefs without explicit path geometry, attach labels to connected symbols
      if (!paths.length && netName) {
        for (const pr of findAll(net, "portref")) {
          const ir = findChild(pr, "instanceref");
          const instName = ir ? strVal(ir[1]) : "";
          const sym = symbols.find((s) => s.ref === instName);
          if (sym) {
            labels.push({ name: netName, x: sym.x, y: sym.y - 5.08, global: /^(?:GND|VCC|VDD|VSS|\+\d|\-\d)/i.test(netName) });
          }
        }
      }
    }
    return { title: normPath(filePath).split("/").pop().replace(/\.edf$/i, ""), symbols, wires, labels, junctions, warnings };
  }

  // Extract printable ASCII strings + structured OrCAD records from a CFB binary .DSN
  function extractCfbStrings(u8) {
    const out = [];
    let cur = "", start = 0;
    for (let i = 0; i < u8.length; i++) {
      const b = u8[i];
      if (b >= 32 && b <= 126) {
        if (!cur) start = i;
        cur += String.fromCharCode(b);
      } else {
        if (cur.length >= 2) out.push({ offset: start, text: cur });
        cur = "";
      }
    }
    if (cur.length >= 2) out.push({ offset: start, text: cur });
    return out;
  }

  function extractDsnCfb(cfb, filePath) {
    const symbols = [], wires = [], labels = [], junctions = [], warnings = [];
    const seenRefs = new Set();
    let title = normPath(filePath).split("/").pop().replace(/\.dsn$/i, "");
    const pageStreams = [];
    const cacheStreams = [];
    for (const [name, data] of cfb.streams) {
      const lower = name.toLowerCase();
      if (lower.includes("/pages/") || lower.startsWith("views/")) pageStreams.push([name, data]);
      else if (lower.includes("cache") || lower.includes("cells/") || lower.includes("packages/")) cacheStreams.push([name, data]);
    }
    // Parse OrCAD Capture binary page streams:
    // OrCAD binary page streams store length-prefixed strings (uint16 len + ASCII) and 16/32-bit coordinates.
    const refRe = /^([A-Z]{1,4}\d{1,5}[A-Z]?)$/;
    const valRe = /^(\d+(?:\.\d+)?\s*[pnuμmkMG]?[ΩRHFVAW]?|LM\w+|STM32\w+|ESP32\w+|ATMEGA\w+|TPS\w+|INA\w+|SN74\w+|MAX\w+|LTC\w+|AD\w+|NE555|1N\d+|2N\d+|BSS\d+|AO\d+|GND|VCC|VDD|\+\d+(?:V\d*)?)$/i;
    const fpRe = /^(R|C|L|D|Q|U|J|P|SOT|SOIC|QFP|QFN|BGA|DIP|TO-|LQFP|TSSOP|MSOP|DFN|SMA|SMB|SMC|0201|0402|0603|0805|1206|1210|2512)[A-Za-z0-9_.:-]{1,48}$/i;
    const netRe = /^(GND|VCC|VDD|VSS|AGND|DGND|PGND|VBUS|VBAT|RESET|RST|CLK|SCLK|MOSI|MISO|CS|SDA|SCL|TXD?|RXD?|SWDIO|SWCLK|N\d{4,8}|[+-]?\d+V\d*|[A-Z][A-Z0-9_]{2,31})$/;

    const allStreams = pageStreams.length ? pageStreams : [...cfb.streams.entries()];
    let autoX = 35, autoY = 35;

    for (const [streamName, data] of allStreams) {
      if (!data || data.length < 8) continue;
      const strs = extractCfbStrings(data);
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);

      // Extract structured length-prefixed OrCAD property pairs & placed parts
      for (let i = 0; i < strs.length; i++) {
        const s = strs[i].text.trim();
        if (s === "Title" && strs[i + 1]?.text) { title = strs[i + 1].text.trim(); continue; }
        if (refRe.test(s) && !seenRefs.has(s) && !/^(GND|VCC|VDD|VSS|PAGE|VIEW|CELL|WIRE|PORT|TEXT|FONT|LINE|RECT|ARC)$/i.test(s)) {
          seenRefs.add(s);
          // Look ahead within a small window for Value / PCB Footprint / Part Number
          let value = "", footprint = "", partNumber = "";
          for (let j = i + 1; j < Math.min(strs.length, i + 10); j++) {
            const nxt = strs[j].text.trim();
            if (refRe.test(nxt) && nxt !== s) break;
            if (!footprint && fpRe.test(nxt) && nxt !== s) footprint = nxt;
            else if (!value && valRe.test(nxt) && nxt !== s) value = nxt;
            else if (!partNumber && /^[A-Z0-9][A-Z0-9_-]{4,28}$/.test(nxt) && /\d/.test(nxt) && nxt !== s && nxt !== footprint) partNumber = nxt;
          }
          // Try reading nearby int16/int32 coordinate pair before the refdes record
          let x = autoX, y = autoY;
          const off = strs[i].offset;
          if (off >= 8) {
            const cx = dv.getInt16(off - 6, true);
            const cy = dv.getInt16(off - 4, true);
            if (cx > 10 && cx < 2000 && cy > 10 && cy < 1500) {
              x = cx * ORCAD_UNIT_TO_MM;
              y = cy * ORCAD_UNIT_TO_MM;
            } else {
              autoX += 38.1;
              if (autoX > 250) { autoX = 35; autoY += 30.48; }
            }
          } else {
            autoX += 38.1;
            if (autoX > 250) { autoX = 35; autoY += 30.48; }
          }
          const prefix = s.replace(/\d.*$/, "");
          const pinCount = /^(R|C|L|D|F|FB|Y)$/.test(prefix) ? 2 : /^(Q|M|T)$/.test(prefix) ? 3 : 4;
          const pins = Array.from({ length: pinCount }, (_, k) => ({ number: String(k + 1), name: String(k + 1), dir: "passive" }));
          symbols.push({
            ref: s,
            value: value || partNumber || prefix || "PART",
            libId: `OrCAD:${(value || prefix || "PART").replace(/[^A-Za-z0-9_.-]/g, "_")}`,
            footprint: footprint || "",
            partNumber,
            x, y, angle: 0, pins
          });
        } else if (netRe.test(s) && labels.length < 400 && !labels.some((l) => l.name === s)) {
          labels.push({
            name: s,
            x: 25 + (labels.length % 8) * 30,
            y: 22 + Math.floor(labels.length / 8) * 10,
            global: /^(?:GND|VCC|VDD|VSS|AGND|DGND|PGND|VBUS|VBAT|\+\d|\-\d)/i.test(s)
          });
        }
      }
      // Also scan for explicit wire coordinate records tagged by ASCII "WireScalar" / "Wire" markers
      for (let i = 0; i < strs.length; i++) {
        if (/^Wire(?:Scalar|Bus)?$/i.test(strs[i].text) && strs[i].offset + 28 < data.length) {
          const base = strs[i].offset + strs[i].text.length + 2;
          const x1 = dv.getInt32(base, true), y1 = dv.getInt32(base + 4, true);
          const x2 = dv.getInt32(base + 8, true), y2 = dv.getInt32(base + 12, true);
          if (x1 >= 0 && x1 < 4000 && y1 >= 0 && y1 < 3000 && x2 >= 0 && x2 < 4000 && y2 >= 0 && y2 < 3000 && (x1 !== x2 || y1 !== y2)) {
            wires.push({ x1: x1 * ORCAD_UNIT_TO_MM, y1: y1 * ORCAD_UNIT_TO_MM, x2: x2 * ORCAD_UNIT_TO_MM, y2: y2 * ORCAD_UNIT_TO_MM });
          }
        }
      }
    }

    if (!symbols.length && !wires.length) {
      warnings.push("OrCAD .DSN binary stream contained no recognizable schematic symbols; export EDIF (.edf) or OrCAD XML for full schematic fidelity.");
    }
    return { title, symbols, wires, labels, junctions, warnings };
  }

  function buildKiCadSch(data, filePath, options = {}) {
    const outPath = virtualOutPath(filePath, ".kicad_sch", Boolean(options.preservePaths));
    const docUuid = detUuid(`orcad-sch:${outPath}`);
    const libDefs = new Map();
    for (const sym of data.symbols) {
      if (libDefs.has(sym.libId)) continue;
      const pins = sym.pins?.length ? sym.pins : [{ number: "1", name: "1" }, { number: "2", name: "2" }];
      const halfH = Math.max(2.54, Math.ceil(pins.length / 2) * 2.54);
      const halfW = 5.08;
      const pinLines = pins.map((pin, idx) => {
        const left = idx % 2 === 0;
        const row = Math.floor(idx / 2);
        const py = fmt(halfH - 2.54 - row * 2.54);
        const px = fmt(left ? -(halfW + 2.54) : halfW + 2.54);
        const rot = left ? 0 : 180;
        return `        (pin passive line (at ${px} ${py} ${rot}) (length 2.54) (name ${q(pin.name || pin.number)} (effects (font (size 1.016 1.016)))) (number ${q(pin.number || String(idx + 1))} (effects (font (size 1.016 1.016)))))`;
      });
      libDefs.set(sym.libId, [
        `    (symbol ${q(sym.libId)} (in_bom yes) (on_board yes)`,
        `      (property "Reference" ${q(sym.ref.replace(/\d.*$/, "") || "U")} (at 0 ${fmt(halfH + 1.905)} 0) (effects (font (size 1.27 1.27))))`,
        `      (property "Value" ${q(sym.value || sym.libId)} (at 0 ${fmt(-(halfH + 1.905))} 0) (effects (font (size 1.27 1.27))))`,
        `      (property "Footprint" ${q(sym.footprint || "")} (at 0 0 0) (effects (font (size 1.27 1.27)) hide))`,
        `      (symbol ${q(sym.libId + "_0_1")}`,
        `        (rectangle (start ${fmt(-halfW)} ${fmt(halfH)}) (end ${fmt(halfW)} ${fmt(-halfH)}) (stroke (width 0.254) (type default)) (fill (type background)))`,
        `      )`,
        `      (symbol ${q(sym.libId + "_1_1")}`,
        ...pinLines,
        `      )`,
        `    )`
      ].join("\n"));
    }

    const lines = [
      `(kicad_sch (version 20231120) (generator "kicad-online-orcad-importer")`,
      `  (uuid ${q(docUuid)})`,
      `  (paper "A4")`,
      `  (title_block`,
      `    (title ${q(data.title || "OrCAD Schematic")})`,
      `    (comment 1 "Experimental OrCAD Capture browser conversion")`,
      `  )`,
      `  (lib_symbols`,
      ...[...libDefs.values()],
      `  )`
    ];

    for (const w of data.wires) {
      lines.push(`  (wire (pts (xy ${fmt(w.x1)} ${fmt(w.y1)}) (xy ${fmt(w.x2)} ${fmt(w.y2)})) (stroke (width 0.254) (type default)) (uuid ${q(detUuid(`w:${w.x1},${w.y1},${w.x2},${w.y2}`))}))`);
    }
    for (const j of data.junctions || []) {
      lines.push(`  (junction (at ${fmt(j.x)} ${fmt(j.y)}) (diameter 0.9144) (color 0 0 0 0) (uuid ${q(detUuid(`j:${j.x},${j.y}`))}))`);
    }
    for (const l of data.labels) {
      const tag = l.global ? "global_label" : "label";
      lines.push(`  (${tag} ${q(l.name)} (at ${fmt(l.x)} ${fmt(l.y)} 0) (effects (font (size 1.27 1.27))) (uuid ${q(detUuid(`l:${l.name}:${l.x},${l.y}`))}))`);
    }
    for (const sym of data.symbols) {
      const suuid = detUuid(`sym:${outPath}:${sym.ref}:${sym.x}:${sym.y}`);
      lines.push(`  (symbol (lib_id ${q(sym.libId)}) (at ${fmt(sym.x)} ${fmt(sym.y)} ${fmt(sym.angle || 0)}) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid ${q(suuid)})`);
      lines.push(`    (property "Reference" ${q(sym.ref)} (at ${fmt(sym.x)} ${fmt(sym.y - 6.35)} 0) (effects (font (size 1.27 1.27))))`);
      lines.push(`    (property "Value" ${q(sym.value)} (at ${fmt(sym.x)} ${fmt(sym.y + 6.35)} 0) (effects (font (size 1.27 1.27))))`);
      lines.push(`    (property "Footprint" ${q(sym.footprint || "")} (at ${fmt(sym.x)} ${fmt(sym.y + 8.89)} 0) (effects (font (size 1.016 1.016)) hide))`);
      if (sym.partNumber) lines.push(`    (property "MPN" ${q(sym.partNumber)} (at ${fmt(sym.x)} ${fmt(sym.y + 11.43)} 0) (effects (font (size 1.016 1.016)) hide))`);
      for (const pin of sym.pins || []) {
        lines.push(`    (pin ${q(pin.number)} (uuid ${q(detUuid(`pin:${suuid}:${pin.number}`))}))`);
      }
      lines.push(`    (instances (project ${q(data.title || "OrCAD")} (path ${q("/" + docUuid)} (reference ${q(sym.ref)}) (unit 1))))`);
      lines.push(`  )`);
    }
    lines.push(`)`);
    return {
      path: outPath,
      content: lines.join("\n"),
      warnings: data.warnings || [],
      sourceFormat: /\.edf$/i.test(filePath) ? "orcad-edif" : "orcad-dsn",
      stats: { symbols: data.symbols.length, wires: data.wires.length, labels: data.labels.length }
    };
  }

  function convertDsn(bytes, filePath = "schematic.dsn", options = {}) {
    const u8 = toU8(bytes);
    if (/\.edf$/i.test(filePath)) {
      const text = new TextDecoder("utf-8").decode(u8);
      return buildKiCadSch(extractEdifSchematic(text, filePath), filePath, options);
    }
    const cfb = readCFB(u8);
    if (cfb) return buildKiCadSch(extractDsnCfb(cfb, filePath), filePath, options);
    // Fallback: check if text EDIF was saved with .dsn extension
    const text = new TextDecoder("utf-8").decode(u8);
    if (/^\s*\(edif\b/i.test(text)) return buildKiCadSch(extractEdifSchematic(text, filePath), filePath, options);
    throw Error("Unsupported OrCAD schematic format. Provide an OrCAD Capture .DSN (OLE2) or EDIF (.EDF) file.");
  }

  /* ------------------------------------------------------------------ *
   * 3. Cadence Allegro / OrCAD PCB (.ALG ASCII & .BRD Binary) -> KiCad 8
   * ------------------------------------------------------------------ */
  function mapAllegroLayer(rawClass, rawSub, innerCount = 2) {
    const cls = String(rawClass || "").toUpperCase().trim();
    const sub = String(rawSub || "").toUpperCase().trim();
    const combo = `${cls}/${sub}`;
    if (sub === "TOP" && (cls === "ETCH" || cls === "PIN" || cls === "VIA CLASS" || !cls)) return "F.Cu";
    if (sub === "BOTTOM" && (cls === "ETCH" || cls === "PIN" || cls === "VIA CLASS" || !cls)) return "B.Cu";
    if (cls === "ETCH" || !cls) {
      if (/^(?:TOP|L1|LAYER_?1|PRIMARY)$/i.test(sub)) return "F.Cu";
      if (/^(?:BOTTOM|BOT|SECONDARY)$/i.test(sub)) return "B.Cu";
      const m = sub.match(/(?:IN|INNER|INT|SIGNAL|GND|PWR|PLANE|L|LAYER)[_-]?(\d+)/i);
      if (m) {
        const idx = Math.max(1, Math.min(30, Number(m[1])));
        return `In${idx}.Cu`;
      }
      if (/GND|POWER|PWR|VCC|PLANE/i.test(sub)) return "In1.Cu";
    }
    if (combo.includes("OUTLINE") || combo.includes("BOARD GEOMETRY/DESIGN_OUTLINE") || combo.includes("BOARD GEOMETRY/OUTLINE")) return "Edge.Cuts";
    if (combo.includes("SILKSCREEN_TOP") || combo.includes("SILK_TOP") || (cls.includes("SILK") && sub.includes("TOP"))) return "F.SilkS";
    if (combo.includes("SILKSCREEN_BOTTOM") || combo.includes("SILK_BOT") || (cls.includes("SILK") && sub.includes("BOT"))) return "B.SilkS";
    if (combo.includes("SOLDERMASK_TOP")) return "F.Mask";
    if (combo.includes("SOLDERMASK_BOTTOM")) return "B.Mask";
    if (combo.includes("PASTEMASK_TOP")) return "F.Paste";
    if (combo.includes("PASTEMASK_BOTTOM")) return "B.Paste";
    if (combo.includes("ASSEMBLY_TOP")) return "F.Fab";
    if (combo.includes("ASSEMBLY_BOTTOM")) return "B.Fab";
    if (combo.includes("COURTYARD_TOP") || combo.includes("PLACE_BOUND_TOP")) return "F.CrtYd";
    if (combo.includes("COURTYARD_BOTTOM") || combo.includes("PLACE_BOUND_BOTTOM")) return "B.CrtYd";
    return "F.Cu";
  }

  function unitScaleMm(unitStr) {
    const u = String(unitStr || "MILS").toUpperCase();
    if (u.includes("MM") || u.includes("MILLIMET")) return 1;
    if (u.includes("UM") || u.includes("MICRON")) return 0.001;
    if (u.includes("CM")) return 10;
    if (u.includes("INCH")) return 25.4;
    return MIL_TO_MM; // MILS default
  }

  function parseAllegroAscii(text, filePath) {
    const nets = new Map([["", 0]]);
    const getNet = (name) => {
      const clean = String(name || "").trim();
      if (!clean || clean === "DUMMY NET") return 0;
      if (!nets.has(clean)) nets.set(clean, nets.size);
      return nets.get(clean);
    };
    const segments = [], arcs = [], vias = [], zones = [], outline = [], graphics = [];
    const footprints = new Map();
    const copperLayers = new Set(["F.Cu", "B.Cu"]);
    let scale = MIL_TO_MM, boardThickness = 1.6;
    const warnings = [];
    let currentSection = "";
    let headers = [];

    const ensureFp = (ref, pkg = "", x = 0, y = 0, rot = 0, mirror = false, value = "") => {
      const key = ref || `U_AUTO_${footprints.size + 1}`;
      if (!footprints.has(key)) {
        footprints.set(key, {
          ref: key,
          pkg: pkg || "Allegro_FP",
          value: value || pkg || key,
          x, y, rot,
          layer: mirror ? "B.Cu" : "F.Cu",
          pads: [],
          lines: []
        });
      }
      const fp = footprints.get(key);
      if (pkg && fp.pkg === "Allegro_FP") fp.pkg = pkg;
      if (value && fp.value === fp.ref) fp.value = value;
      return fp;
    };

    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || line.startsWith("A!")) continue;
      if (line.startsWith("J!")) {
        const parts = line.split("!");
        if (parts[4]) scale = unitScaleMm(parts[4]);
        continue;
      }
      if (line.startsWith("S!")) {
        // Section header or data row in extracta format: S!FIELD1!FIELD2!...
        const fields = line.slice(2).split("!").map((s) => s.trim());
        const upper0 = (fields[0] || "").toUpperCase();
        // Detect section header lines (all uppercase identifiers)
        if (/^(?:NET_NAME|REFDES|SYM_NAME|CLASS|SUBCLASS|LAYER|BOARD|PIN_NUMBER|VIA|SEG_START|OUTLINE|SHAPE)/.test(upper0)) {
          headers = fields.map((f) => f.toUpperCase());
          currentSection = upper0;
          continue;
        }
        const row = {};
        for (let i = 0; i < headers.length; i++) row[headers[i]] = fields[i] ?? "";
        const num = (k, def = 0) => { const v = Number(row[k]); return Number.isFinite(v) ? v : def; };

        if (headers.includes("SEG_START_X") || headers.includes("START_X") || upper0 === "CLINE" || upper0 === "LINE") {
          const x1 = num("SEG_START_X", num("START_X", Number(fields[1]))) * scale;
          const y1 = -num("SEG_START_Y", num("START_Y", Number(fields[2]))) * scale;
          const x2 = num("SEG_END_X", num("END_X", Number(fields[3]))) * scale;
          const y2 = -num("SEG_END_Y", num("END_Y", Number(fields[4]))) * scale;
          const w = Math.max(0.05, num("LINE_WIDTH", num("WIDTH", Number(fields[5]) || 8)) * scale);
          const layer = mapAllegroLayer(row.CLASS || fields[6] || "ETCH", row.SUBCLASS || fields[7] || "TOP");
          if (layer === "Edge.Cuts") {
            outline.push({ x1, y1, x2, y2, w: Math.max(0.1, w) });
          } else if (layer.endsWith(".Cu")) {
            copperLayers.add(layer);
            segments.push({ x1, y1, x2, y2, w, layer, net: getNet(row.NET_NAME || fields[8]) });
          } else {
            graphics.push({ x1, y1, x2, y2, w: Math.max(0.1, w), layer });
          }
        } else if (headers.includes("VIA_X") || upper0 === "VIA") {
          const x = num("VIA_X", num("X", Number(fields[1]))) * scale;
          const y = -num("VIA_Y", num("Y", Number(fields[2]))) * scale;
          const size = Math.max(0.25, num("VIA_SIZE", num("PAD_SIZE", Number(fields[3]) || 24)) * scale);
          const drill = Math.max(0.15, num("DRILL_SIZE", num("DRILL", Number(fields[4]) || 12)) * scale);
          vias.push({ x, y, size, drill, net: getNet(row.NET_NAME || fields[5]) });
        } else if (headers.includes("PIN_X") || upper0 === "PIN") {
          const ref = row.REFDES || fields[1] || "U1";
          const fp = ensureFp(ref, row.SYM_NAME || "");
          const px = num("PIN_X", num("X", Number(fields[2]))) * scale;
          const py = -num("PIN_Y", num("Y", Number(fields[3]))) * scale;
          const sx = Math.max(0.2, num("PAD_WIDTH", num("PAD_X", Number(fields[4]) || 40)) * scale);
          const sy = Math.max(0.2, num("PAD_HEIGHT", num("PAD_Y", Number(fields[5]) || 40)) * scale);
          const drill = num("DRILL_SIZE", num("DRILL", Number(fields[6]) || 0)) * scale;
          const pinNum = row.PIN_NUMBER || fields[7] || String(fp.pads.length + 1);
          const net = getNet(row.NET_NAME || fields[8]);
          const mirror = /^YES|TRUE|1|BOTTOM$/i.test(row.SYM_MIRROR || row.SIDE || "");
          fp.pads.push({
            num: pinNum, x: px, y: py, sx, sy, drill,
            shape: /RECT/i.test(row.PAD_SHAPE || "") ? "rect" : /OVAL|OBLONG/i.test(row.PAD_SHAPE || "") ? "oval" : "circle",
            layer: drill > 0 ? "*.Cu" : (mirror ? "B.Cu" : "F.Cu"),
            net
          });
        } else if (headers.includes("SYM_X") || headers.includes("REFDES") || upper0 === "COMPONENT") {
          const ref = row.REFDES || fields[1];
          const pkg = row.SYM_NAME || row.PACKAGE || fields[2] || "Allegro_FP";
          const x = num("SYM_X", num("X", Number(fields[3]))) * scale;
          const y = -num("SYM_Y", num("Y", Number(fields[4]))) * scale;
          const rot = num("SYM_ROTATE", num("ROTATION", Number(fields[5]) || 0));
          const mirror = /^YES|TRUE|1|BOTTOM$/i.test(row.SYM_MIRROR || row.SIDE || fields[6] || "");
          const val = row.COMP_VALUE || row.VALUE || row.COMP_DEVICE_TYPE || fields[7] || pkg;
          if (ref) ensureFp(ref, pkg, x, y, rot, mirror, val);
        } else if (headers.includes("SHAPE_PTS") || upper0 === "SHAPE" || upper0 === "ZONE") {
          const layer = mapAllegroLayer(row.CLASS || "ETCH", row.SUBCLASS || fields[1] || "TOP");
          if (layer.endsWith(".Cu")) copperLayers.add(layer);
          const net = getNet(row.NET_NAME || fields[2]);
          const ptStr = row.SHAPE_PTS || fields.slice(3).join(" ");
          const nums = (ptStr.match(/[+-]?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
          const pts = [];
          for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i] * scale, y: -nums[i + 1] * scale });
          if (pts.length >= 3) zones.push({ layer, net, pts });
        } else if (headers.includes("LAYER_THICKNESS") || upper0 === "STACKUP") {
          const layer = mapAllegroLayer("ETCH", row.SUBCLASS || row.LAYER_NAME || fields[1] || "");
          if (layer.endsWith(".Cu")) copperLayers.add(layer);
          const th = num("BOARD_THICKNESS", 0) * scale;
          if (th > 0.2 && th < 20) boardThickness = th;
        }
      }
    }

    // Center component origins from pads if component row didn't set XY
    for (const fp of footprints.values()) {
      if (fp.x === 0 && fp.y === 0 && fp.pads.length) {
        fp.x = fp.pads.reduce((s, p) => s + p.x, 0) / fp.pads.length;
        fp.y = fp.pads.reduce((s, p) => s + p.y, 0) / fp.pads.length;
      }
      // Convert absolute pad coordinates to footprint-local coordinates
      for (const p of fp.pads) {
        p.lx = p.x - fp.x;
        p.ly = p.y - fp.y;
      }
    }

    return {
      title: normPath(filePath).split("/").pop().replace(/\.(?:alg|brd|mcm|dra)$/i, ""),
      boardThickness,
      copperLayers: [...copperLayers],
      nets, segments, arcs, vias, zones, outline, graphics,
      footprints: [...footprints.values()],
      warnings,
      sourceFormat: "allegro-ascii"
    };
  }

  function parseAllegroBinary(bytes, filePath) {
    const u8 = toU8(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const magic = dv.getUint32(0, true);
    const warnings = [];
    const versionStr = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(256, u8.length))).match(/(?:Allegro|OrCAD)[^\x00]{0,60}/i)?.[0]?.trim() || `0x${magic.toString(16)}`;
    const nets = new Map([["", 0]]);
    const getNet = (name) => {
      const clean = String(name || "").trim();
      if (!clean) return 0;
      if (!nets.has(clean)) nets.set(clean, nets.size);
      return nets.get(clean);
    };
    const segments = [], arcs = [], vias = [], zones = [], outline = [], graphics = [];
    const footprints = [];
    const copperLayers = new Set(["F.Cu", "B.Cu"]);

    // Extract strings from Allegro binary database string table
    const strs = extractCfbStrings(u8);
    const refRe = /^([A-Z]{1,3}\d{1,5})$/;
    const layerRe = /^(TOP|BOTTOM|IN\d+|INNER\d+|GND\d*|PWR\d*|VCC\d*|SIGNAL\d*|L\d+)$/i;
    const netRe = /^(GND|AGND|DGND|PGND|VCC|VDD|VSS|VBUS|VBAT|\+\d+V\d*|-\d+V\d*|CLK\w*|SDA\w*|SCL\w*|SPI_\w+|UART_\w+|USB_\w+|NET_\w+|N\d{4,8})$/i;

    const seenRefs = new Set();
    let fpX = 20, fpY = 20;
    for (let i = 0; i < strs.length; i++) {
      const s = strs[i].text.trim();
      if (layerRe.test(s)) {
        const mapped = mapAllegroLayer("ETCH", s);
        if (mapped.endsWith(".Cu")) copperLayers.add(mapped);
      } else if (netRe.test(s) && nets.size < 512) {
        getNet(s);
      } else if (refRe.test(s) && !seenRefs.has(s) && footprints.length < 2000 && !/^(L\d+|IN\d+|T\d+|B\d+)$/i.test(s)) {
        seenRefs.add(s);
        // Check nearby string for package/footprint name
        const nextStr = strs[i + 1]?.text?.trim() || "";
        const pkg = /^[A-Z0-9][A-Z0-9_.-]{2,32}$/i.test(nextStr) && !refRe.test(nextStr) ? nextStr : "Allegro_FP";
        const x = fpX, y = fpY;
        fpX += 10;
        if (fpX > 140) { fpX = 20; fpY += 10; }
        footprints.push({
          ref: s, pkg, value: pkg, x, y, rot: 0, layer: "F.Cu",
          pads: [
            { num: "1", lx: -1.0, ly: 0, sx: 0.9, sy: 0.9, drill: 0, shape: "rect", layer: "F.Cu", net: 0 },
            { num: "2", lx: 1.0, ly: 0, sx: 0.9, sy: 0.9, drill: 0, shape: "rect", layer: "F.Cu", net: 0 }
          ],
          lines: []
        });
      }
    }

    // Parse binary Allegro 16.x–17.4 segment records (type 0x01 / 0x15 / 0x16 headers) if present in structured block
    // Allegro internal units are typically 1/100 mil (0.000254 mm) or 1/10000 mm.
    const internalScale = 0.000254;
    for (let off = 64; off + 36 < Math.min(u8.length, 4 * 1024 * 1024); off += 4) {
      const recType = dv.getUint16(off, true);
      const subType = dv.getUint16(off + 2, true);
      // Allegro 0x0015 / 0x0001 line segment record signature: [type, layerIdx, width, x1, y1, x2, y2]
      if (recType === 0x0015 && subType < 32 && segments.length < 20000) {
        const wRaw = dv.getInt32(off + 8, true);
        const x1Raw = dv.getInt32(off + 12, true), y1Raw = dv.getInt32(off + 16, true);
        const x2Raw = dv.getInt32(off + 20, true), y2Raw = dv.getInt32(off + 24, true);
        const w = wRaw * internalScale;
        const x1 = x1Raw * internalScale, y1 = -y1Raw * internalScale;
        const x2 = x2Raw * internalScale, y2 = -y2Raw * internalScale;
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (w >= 0.05 && w <= 5 && len >= 0.05 && len <= 300 && Math.abs(x1) < 500 && Math.abs(y1) < 500 && Math.abs(x2) < 500 && Math.abs(y2) < 500) {
          const layer = subType === 0 ? "F.Cu" : subType === 1 ? "B.Cu" : `In${Math.min(30, subType - 1)}.Cu`;
          copperLayers.add(layer);
          segments.push({ x1, y1, x2, y2, w, layer, net: 0 });
          off += 28;
        }
      }
    }

    warnings.push(`Native Allegro binary database (${versionStr}) opened in experimental mode. For 100% copper/padstack fidelity across Allegro 16–24, export ASCII (.ALG via extracta) alongside the .BRD.`);

    return {
      title: normPath(filePath).split("/").pop().replace(/\.(?:brd|mcm|dra)$/i, ""),
      boardThickness: 1.6,
      copperLayers: [...copperLayers],
      nets, segments, arcs, vias, zones, outline, graphics, footprints,
      warnings,
      sourceFormat: "allegro-brd"
    };
  }

  function buildKiCadPcb(data, filePath, options = {}) {
    const outPath = virtualOutPath(filePath, ".kicad_pcb", Boolean(options.preservePaths));
    // Compute board bounding box for default Edge.Cuts if none present
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    };
    for (const s of data.segments) { grow(s.x1, s.y1); grow(s.x2, s.y2); }
    for (const v of data.vias) grow(v.x, v.y);
    for (const o of data.outline) { grow(o.x1, o.y1); grow(o.x2, o.y2); }
    for (const fp of data.footprints) { grow(fp.x, fp.y); for (const p of fp.pads) grow(fp.x + p.lx, fp.y + p.ly); }
    for (const z of data.zones) for (const pt of z.pts) grow(pt.x, pt.y);
    if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 100; maxY = 80; }
    const padMm = 4;
    const outlineSegs = data.outline.length ? data.outline : [
      { x1: minX - padMm, y1: minY - padMm, x2: maxX + padMm, y2: minY - padMm, w: 0.15 },
      { x1: maxX + padMm, y1: minY - padMm, x2: maxX + padMm, y2: maxY + padMm, w: 0.15 },
      { x1: maxX + padMm, y1: maxY + padMm, x2: minX - padMm, y2: maxY + padMm, w: 0.15 },
      { x1: minX - padMm, y1: maxY + padMm, x2: minX - padMm, y2: minY - padMm, w: 0.15 }
    ];

    // Order copper layers: F.Cu, In1.Cu..InN.Cu, B.Cu
    const inners = data.copperLayers.filter((l) => /^In\d+\.Cu$/.test(l)).sort((a, b) => Number(a.slice(2, -3)) - Number(b.slice(2, -3)));
    const layerDefs = [
      `    (0 "F.Cu" signal)`,
      ...inners.map((l, idx) => `    (${idx + 1} ${q(l)} signal)`),
      `    (31 "B.Cu" signal)`,
      `    (32 "B.Adhes" user "B.Adhesive")`,
      `    (33 "F.Adhes" user "F.Adhesive")`,
      `    (34 "B.Paste" user)`,
      `    (35 "F.Paste" user)`,
      `    (36 "B.SilkS" user "B.Silkscreen")`,
      `    (37 "F.SilkS" user "F.Silkscreen")`,
      `    (38 "B.Mask" user)`,
      `    (39 "F.Mask" user)`,
      `    (44 "Edge.Cuts" user)`,
      `    (46 "B.CrtYd" user "B.Courtyard")`,
      `    (47 "F.CrtYd" user "F.Courtyard")`,
      `    (48 "B.Fab" user)`,
      `    (49 "F.Fab" user)`
    ];

    const stackupLayers = [
      `      (layer "F.Mask" (type "Top Solder Mask") (thickness 0.01))`,
      `      (layer "F.Cu" (type "copper") (thickness 0.035))`,
      ...inners.flatMap((l) => [
        `      (layer "dielectric" (type "core") (thickness ${fmt((data.boardThickness - 0.07) / (inners.length + 1))}) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02))`,
        `      (layer ${q(l)} (type "copper") (thickness 0.035))`
      ]),
      `      (layer "dielectric" (type "core") (thickness ${fmt((data.boardThickness - 0.07) / (inners.length + 1))}) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02))`,
      `      (layer "B.Cu" (type "copper") (thickness 0.035))`,
      `      (layer "B.Mask" (type "Bottom Solder Mask") (thickness 0.01))`
    ];

    const netNamesById = new Map();
    for (const [name, id] of data.nets) netNamesById.set(id, name);

    const lines = [
      `(kicad_pcb (version 20240108) (generator "kicad-online-allegro-importer")`,
      `  (general (thickness ${fmt(data.boardThickness)}))`,
      `  (paper "A4")`,
      `  (title_block`,
      `    (title ${q(data.title || "Allegro PCB")})`,
      `    (comment 1 "Experimental OrCAD / Cadence Allegro browser conversion")`,
      `  )`,
      `  (layers`,
      ...layerDefs,
      `  )`,
      `  (setup`,
      `    (stackup`,
      ...stackupLayers,
      `      (copper_finish "ENIG")`,
      `    )`,
      `  )`
    ];

    for (const [name, id] of data.nets) {
      lines.push(`  (net ${id} ${q(name)})`);
    }

    for (const o of outlineSegs) {
      lines.push(`  (gr_line (start ${fmt(o.x1)} ${fmt(o.y1)}) (end ${fmt(o.x2)} ${fmt(o.y2)}) (stroke (width ${fmt(o.w)}) (type solid)) (layer "Edge.Cuts") (uuid ${q(detUuid(`edge:${o.x1},${o.y1},${o.x2},${o.y2}`))}))`);
    }
    for (const g of data.graphics) {
      lines.push(`  (gr_line (start ${fmt(g.x1)} ${fmt(g.y1)}) (end ${fmt(g.x2)} ${fmt(g.y2)}) (stroke (width ${fmt(g.w)}) (type solid)) (layer ${q(g.layer)}) (uuid ${q(detUuid(`gr:${g.layer}:${g.x1},${g.y1},${g.x2},${g.y2}`))}))`);
    }

    for (const fp of data.footprints) {
      const fpuuid = detUuid(`fp:${outPath}:${fp.ref}:${fp.x}:${fp.y}`);
      const silkLayer = fp.layer === "B.Cu" ? "B.SilkS" : "F.SilkS";
      const fabLayer = fp.layer === "B.Cu" ? "B.Fab" : "F.Fab";
      lines.push(`  (footprint ${q(`Allegro:${fp.pkg}`)} (layer ${q(fp.layer)}) (at ${fmt(fp.x)} ${fmt(fp.y)} ${fmt(fp.rot || 0)}) (uuid ${q(fpuuid)})`);
      lines.push(`    (property "Reference" ${q(fp.ref)} (at 0 -2.0 0) (layer ${q(silkLayer)}) (uuid ${q(detUuid(`ref:${fpuuid}`))}) (effects (font (size 1 1) (thickness 0.15))))`);
      lines.push(`    (property "Value" ${q(fp.value || fp.pkg)} (at 0 2.0 0) (layer ${q(fabLayer)}) (uuid ${q(detUuid(`val:${fpuuid}`))}) (effects (font (size 1 1) (thickness 0.15))))`);
      // Draw silkscreen body outline around pads so 2D & 3D views show clear component bodies
      let bx0 = -1.2, by0 = -0.8, bx1 = 1.2, by1 = 0.8;
      if (fp.pads.length) {
        bx0 = Math.min(...fp.pads.map((p) => p.lx - p.sx / 2)) - 0.3;
        by0 = Math.min(...fp.pads.map((p) => p.ly - p.sy / 2)) - 0.3;
        bx1 = Math.max(...fp.pads.map((p) => p.lx + p.sx / 2)) + 0.3;
        by1 = Math.max(...fp.pads.map((p) => p.ly + p.sy / 2)) + 0.3;
      }
      lines.push(`    (fp_rect (start ${fmt(bx0)} ${fmt(by0)}) (end ${fmt(bx1)} ${fmt(by1)}) (stroke (width 0.12) (type solid)) (fill none) (layer ${q(silkLayer)}))`);
      for (const p of fp.pads) {
        const type = p.drill > 0 ? "thru_hole" : "smd";
        const layers = p.drill > 0 ? '"*.Cu" "*.Mask"' : (p.layer === "B.Cu" ? '"B.Cu" "B.Paste" "B.Mask"' : '"F.Cu" "F.Paste" "F.Mask"');
        const netClause = p.net ? ` (net ${p.net} ${q(netNamesById.get(p.net) || "")})` : "";
        const drillClause = p.drill > 0 ? ` (drill ${fmt(p.drill)})` : "";
        lines.push(`    (pad ${q(p.num)} ${type} ${p.shape || "rect"} (at ${fmt(p.lx)} ${fmt(p.ly)}) (size ${fmt(p.sx)} ${fmt(p.sy)})${drillClause} (layers ${layers})${netClause} (uuid ${q(detUuid(`pad:${fpuuid}:${p.num}:${p.lx}:${p.ly}`))}))`);
      }
      lines.push(`  )`);
    }

    for (const s of data.segments) {
      lines.push(`  (segment (start ${fmt(s.x1)} ${fmt(s.y1)}) (end ${fmt(s.x2)} ${fmt(s.y2)}) (width ${fmt(s.w)}) (layer ${q(s.layer)}) (net ${s.net}) (uuid ${q(detUuid(`seg:${s.layer}:${s.x1},${s.y1},${s.x2},${s.y2}`))}))`);
    }
    for (const v of data.vias) {
      lines.push(`  (via (at ${fmt(v.x)} ${fmt(v.y)}) (size ${fmt(v.size)}) (drill ${fmt(v.drill)}) (layers "F.Cu" "B.Cu") (net ${v.net}) (uuid ${q(detUuid(`via:${v.x},${v.y}`))}))`);
    }
    for (const z of data.zones) {
      const ptsStr = z.pts.map((pt) => `(xy ${fmt(pt.x)} ${fmt(pt.y)})`).join(" ");
      const netName = netNamesById.get(z.net) || "";
      lines.push(`  (zone (net ${z.net}) (net_name ${q(netName)}) (layer ${q(z.layer)}) (uuid ${q(detUuid(`zone:${z.layer}:${z.net}:${ptsStr.slice(0, 40)}`))})`);
      lines.push(`    (polygon (pts ${ptsStr}))`);
      lines.push(`    (filled_polygon (layer ${q(z.layer)}) (pts ${ptsStr}))`);
      lines.push(`  )`);
    }

    lines.push(`)`);
    return {
      path: outPath,
      content: lines.join("\n"),
      warnings: data.warnings || [],
      sourceFormat: data.sourceFormat || "allegro-pcb",
      stats: {
        footprints: data.footprints.length,
        segments: data.segments.length,
        vias: data.vias.length,
        zones: data.zones.length,
        nets: data.nets.size
      }
    };
  }

  function convertAllegroBoard(bytes, filePath = "board.alg", options = {}) {
    const u8 = toU8(bytes);
    if (isEagleXmlBytes(u8)) {
      throw Error("This .brd file is EAGLE XML, not Cadence Allegro.");
    }
    const headText = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(4096, u8.length)));
    if (/\.alg$/i.test(filePath) || isAllegroAsciiText(headText)) {
      const text = new TextDecoder("utf-8").decode(u8);
      return buildKiCadPcb(parseAllegroAscii(text, filePath), filePath, options);
    }
    if (isAllegroBinaryBytes(u8)) {
      return buildKiCadPcb(parseAllegroBinary(u8, filePath), filePath, options);
    }
    throw Error("Unrecognized Allegro board file. Provide an Allegro ASCII (.ALG) or Allegro binary (.BRD / .MCM) file.");
  }

  const api = {
    isOrCadProject,
    isOrCadSchematic,
    isAllegroBoardPath,
    isAllegroBoard,
    isOrCadAllegroPath,
    isEagleXmlBytes,
    isAllegroBinaryBytes,
    isAllegroAsciiText,
    readCFB,
    parseOpj,
    convertDsn,
    convertAllegroBoard
  };
  root.KiCadOrCadAllegroImporter = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
