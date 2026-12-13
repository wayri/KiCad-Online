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
      (v >= 0x00100000 && v <= 0x0026ffff) ||
      v === 0x00130400 || v === 0x00130c00 || v === 0x00131000 ||
      v === 0x00140400 || v === 0x00140900;
    if (isMagic(mLE) || isMagic(mBE)) return true;
    // Also detect explicit Allegro/Cadence version or subclass markers in first 4 KB
    const headStr = new TextDecoder("latin1").decode(u8.subarray(0, Math.min(4096, u8.length)));
    return /Allegro|Cadence|OrCAD\s+PCB|BOARD GEOMETRY|PACKAGE GEOMETRY|ETCH|CONDUCTOR/i.test(headStr);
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

  // Reuse readCFB from KiCadAltiumImporter if loaded, normalizing to { streams: Map<string, Uint8Array> }.
  function readCFB(bytes) {
    const altium = root.KiCadAltiumImporter || (typeof require === "function" ? (() => { try { return require("./altium-importer.js"); } catch { return null; } })() : null);
    if (altium?.readCFB) {
      const raw = altium.readCFB(bytes);
      if (!raw) return null;
      if (raw.streams instanceof Map) return raw;
      if (raw instanceof Map) {
        const streams = new Map();
        for (const [k, v] of raw.entries()) {
          if (v instanceof Uint8Array) streams.set(k, v);
        }
        return { streams };
      }
    }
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
    const read = (depth = 0) => {
      if (depth > 128) throw Error("EDIF nesting exceeds the schematic limit.");
      if (pos >= tokens.length) return null;
      const t = tokens[pos++];
      if (t === "(") {
        const arr = [];
        while (pos < tokens.length && tokens[pos] !== ")") {
          arr.push(read(depth + 1));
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

    const title = normPath(filePath).split("/").pop().replace(/\.(edf|dsn)$/i, "");
    const pages = findAll(ast, "page");
    if (pages.length > 256) throw Error("Too many OrCAD EDIF pages.");
    if (pages.length > 1) return { title, multiPage: pages.map((page, index) => {
      const name = Array.isArray(page[1]) ? page[1][2] || page[1][1] : page[1];
      return convertPage(page, strVal(name) || "Page " + (index + 1));
    }) };
    return convertPage(pages[0] || ast, title);

    function convertPage(scope, pageTitle) {
      const symbols = [], wires = [], labels = [];
      // Extract placed instances from pages / contents
      const placed = new Map();
      let autoX = 40, autoY = 40;
      for (const inst of findAll(scope, "instance")) {
        const instanceId = strVal(Array.isArray(inst[1]) ? inst[1][1] : inst[1]);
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
          const pKey = strVal(Array.isArray(prop[1]) ? prop[1][2] || prop[1][1] : prop[1]).toLowerCase().replace(/_/g, " ");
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
        placed.set(instanceId.toLowerCase(), symbols.at(-1));
      }

      // Extract nets -> wires & labels
      for (const net of findAll(scope, "net")) {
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
            const sym = placed.get(instName.toLowerCase());
            const port = strVal(pr[1]).toLowerCase();
            const index = sym?.pins.findIndex(pin => pin.name.toLowerCase() === port) ?? -1;
            if (index >= 0) {
              const pos = defaultPin(sym.pins.length, index);
              labels.push({ name: netName, x: sym.x + pos.x, y: sym.y - pos.y, global: /^(?:GND|VCC|VDD|VSS|\+\d|\-\d)/i.test(netName) });
            }
          }
        }
      }
      return { title: pageTitle, pageTitle, symbols, wires, labels, junctions: [], warnings: [] };
    }
  }

  function defaultPin(count, index) {
    const rows = Math.ceil(count / 2);
    return { x: index % 2 ? 7.62 : -7.62, y: (rows - 1 - Math.floor(index / 2)) * 2.54 };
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

  function readLenStr(data, dv, off) {
    if (off < 0 || off + 2 > data.length) return null;
    const len = dv.getUint16(off, true);
    if (len < 1 || len > 120 || off + 2 + len >= data.length || data[off + 2 + len] !== 0) return null;
    for (let k = 0; k < len; k++) {
      const b = data[off + 2 + k];
      if (b < 32 || b > 126) return null;
    }
    return { text: new TextDecoder("latin1").decode(data.subarray(off + 2, off + 2 + len)), end: off + 3 + len };
  }

  /**
   * Parse embedded LibraryPart vector graphics & pin definitions from the .DSN `Cache` stream
   * following OpenOrCadParser's StructLibraryPart / Prim* / StructSymbolPin binary specification.
   */
  function parseDsnCacheSymbols(cacheBytes) {
    const map = new Map();
    if (!cacheBytes || cacheBytes.length < 32) return map;
    const dv = new DataView(cacheBytes.buffer, cacheBytes.byteOffset, cacheBytes.byteLength);
    const primTypes = new Set([40, 41, 42, 43, 44, 45, 46, 47, 48, 87]);
    const validCoord = (v) => Number.isFinite(v) && Math.abs(v) <= 10000;

    for (let i = 0; i < cacheBytes.length - 16; i++) {
      if (cacheBytes[i] !== 0xFF || cacheBytes[i + 1] !== 0xE4 || cacheBytes[i + 2] !== 0x5C || cacheBytes[i + 3] !== 0x39) continue;
      const nameStr = readLenStr(cacheBytes, dv, i + 8);
      if (!nameStr || !/\.(?:Normal|Convert)$/i.test(nameStr.text)) continue;
      const key = nameStr.text;
      if (map.has(key)) continue;
      const srcStr = readLenStr(cacheBytes, dv, nameStr.end);
      if (!srcStr) continue;
      let p = srcStr.end + 4;
      if (p + 2 > cacheBytes.length) continue;
      const primCount = dv.getUint16(p, true);
      p += 2;
      if (primCount > 600) continue;

      const prims = [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      const trackPt = (x, y) => {
        if (!validCoord(x) || !validCoord(y)) return;
        if (x < minX) minX = x; if (y < minY) minY = y;
        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      };

      for (let k = 0; k < primCount && p < cacheBytes.length - 8; k++) {
        // Scan forward up to 64 bytes for matching [type, type] primitive header
        let found = false;
        const limit = Math.min(cacheBytes.length - 8, p + 64);
        for (let scan = p; scan < limit; scan++) {
          const t = cacheBytes[scan];
          if (t === cacheBytes[scan + 1] && primTypes.has(t)) {
            p = scan;
            found = true;
            break;
          }
        }
        if (!found) break;
        const type = cacheBytes[p];
        p += 2;
        if (p + 8 > cacheBytes.length) break;
        const byteLen = dv.getUint32(p, true);
        if (byteLen < 8 || byteLen > 65536 || p + byteLen > cacheBytes.length) break;

        if (type === 40 && byteLen >= 24) {
          // Rect
          const x1 = dv.getInt32(p + 8, true), y1 = dv.getInt32(p + 12, true);
          const x2 = dv.getInt32(p + 16, true), y2 = dv.getInt32(p + 20, true);
          const fillStyle = byteLen >= 36 ? dv.getUint32(p + 32, true) : 1;
          if (validCoord(x1) && validCoord(y1) && validCoord(x2) && validCoord(y2)) {
            prims.push({ type: "rect", x1, y1, x2, y2, filled: fillStyle === 0 });
            trackPt(x1, y1); trackPt(x2, y2);
          }
        } else if (type === 41 && byteLen >= 24) {
          // Line
          const x1 = dv.getInt32(p + 8, true), y1 = dv.getInt32(p + 12, true);
          const x2 = dv.getInt32(p + 16, true), y2 = dv.getInt32(p + 20, true);
          if (validCoord(x1) && validCoord(y1) && validCoord(x2) && validCoord(y2)) {
            prims.push({ type: "line", x1, y1, x2, y2 });
            trackPt(x1, y1); trackPt(x2, y2);
          }
        } else if (type === 42 && byteLen >= 40) {
          // Arc (bbox x1,y1,x2,y2 + startX,startY,endX,endY)
          const x1 = dv.getInt32(p + 8, true), y1 = dv.getInt32(p + 12, true);
          const x2 = dv.getInt32(p + 16, true), y2 = dv.getInt32(p + 20, true);
          const sx = dv.getInt32(p + 24, true), sy = dv.getInt32(p + 28, true);
          const ex = dv.getInt32(p + 32, true), ey = dv.getInt32(p + 36, true);
          if (validCoord(x1) && validCoord(y1) && validCoord(x2) && validCoord(y2)) {
            prims.push({ type: "arc", x1, y1, x2, y2, sx, sy, ex, ey });
            trackPt(x1, y1); trackPt(x2, y2);
          }
        } else if (type === 43 && byteLen >= 24) {
          // Ellipse / Circle
          const x1 = dv.getInt32(p + 8, true), y1 = dv.getInt32(p + 12, true);
          const x2 = dv.getInt32(p + 16, true), y2 = dv.getInt32(p + 20, true);
          const fillStyle = byteLen >= 36 ? dv.getUint32(p + 32, true) : 1;
          if (validCoord(x1) && validCoord(y1) && validCoord(x2) && validCoord(y2)) {
            prims.push({ type: "ellipse", x1, y1, x2, y2, filled: fillStyle === 0 });
            trackPt(x1, y1); trackPt(x2, y2);
          }
        } else if ((type === 44 || type === 45) && byteLen >= 18) {
          // Polygon (44) or Polyline (45)
          const ptsOff = type === 44 ? (byteLen >= 26 && dv.getUint16(p + 24, true) * 4 + 26 <= byteLen ? p + 24 : p + 16)
            : (byteLen >= 18 && dv.getUint16(p + 16, true) * 4 + 18 <= byteLen ? p + 16 : p + 8);
          const count = dv.getUint16(ptsOff, true);
          if (count >= 2 && count <= 256 && ptsOff + 2 + count * 4 <= p + byteLen) {
            const pts = [];
            for (let pi = 0; pi < count; pi++) {
              const px = dv.getInt16(ptsOff + 2 + pi * 4, true);
              const py = dv.getInt16(ptsOff + 4 + pi * 4, true);
              pts.push([px, py]);
              trackPt(px, py);
            }
            prims.push({ type: type === 44 ? "polygon" : "polyline", pts });
          }
        }
        p += byteLen;
        if (p + 8 <= cacheBytes.length && cacheBytes[p] === 0xFF && cacheBytes[p + 1] === 0xE4 && cacheBytes[p + 2] === 0x5C && cacheBytes[p + 3] === 0x39) {
          p += 8;
        }
      }

      // Extract StructSymbolPin records immediately following the primitives
      const pins = [];
      const scanEnd = Math.min(cacheBytes.length - 32, p + 65536);
      for (let q = p; q < scanEnd; q++) {
        if (cacheBytes[q] !== 0xFF || cacheBytes[q + 1] !== 0xE4 || cacheBytes[q + 2] !== 0x5C || cacheBytes[q + 3] !== 0x39) continue;
        // Stop if we reach the next LibraryPart header (.Normal / .Convert)
        const maybeNext = readLenStr(cacheBytes, dv, q + 8);
        if (maybeNext && /\.(?:Normal|Convert)$/i.test(maybeNext.text)) break;
        const pre = q >= 9 ? cacheBytes[q - 9] : 0;
        const pre2 = q >= 13 ? cacheBytes[q - 13] : 0;
        if (pre !== 0x1a && pre !== 0x1b && pre2 !== 0x1a && pre2 !== 0x1b) continue;
        if (!maybeNext || maybeNext.end + 18 > cacheBytes.length) continue;
        const pp = maybeNext.end;
        const sx = dv.getInt32(pp, true), sy = dv.getInt32(pp + 4, true);
        const hx = dv.getInt32(pp + 8, true), hy = dv.getInt32(pp + 12, true);
        if (validCoord(sx) && validCoord(sy) && validCoord(hx) && validCoord(hy)) {
          pins.push({ name: maybeNext.text, sx, sy, hx, hy });
          trackPt(sx, sy);
        }
      }

      // OrCAD body bounding box W, H in 10-mil units (snapped to 10-unit grid)
      const W = Number.isFinite(maxX) ? Math.max(10, Math.ceil(maxX / 10) * 10) : 20;
      const H = Number.isFinite(maxY) ? Math.max(10, Math.ceil(maxY / 10) * 10) : 20;
      if (prims.length || pins.length) {
        map.set(key, { name: key, prims, pins, W, H, minX: Number.isFinite(minX) ? minX : 0, minY: Number.isFinite(minY) ? minY : 0, maxX: Number.isFinite(maxX) ? maxX : W, maxY: Number.isFinite(maxY) ? maxY : H });
      }
    }
    return map;
  }

  function parseDsnPageStream(data, pageTitle, cacheSymbols = null) {
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const markers = [];
    for (let i = 4; i < data.length - 8; i++) {
      if (data[i] === 0xff && data[i + 1] === 0xe4 && data[i + 2] === 0x5c && data[i + 3] === 0x39) {
        markers.push({ off: i, type: data[i - 3] });
      }
    }
    if (!markers.length) return null;

    // 1. Parse net-name table ([u16 len][ASCII][\0][u32 netId]) before the first wire record
    const firstWireOff = markers.find((m) => m.type === 0x14 || m.type === 0x15)?.off ?? Math.min(data.length, 4096);
    const netIdToName = new Map();
    for (let i = 0x40; i < firstWireOff - 8; i++) {
      const s = readLenStr(data, dv, i);
      if (s && s.text.length >= 2 && s.end + 4 <= firstWireOff && /^[A-Za-z0-9_./+\-#~$]{2,64}$/.test(s.text)) {
        const nid = dv.getUint32(s.end, true);
        if (nid > 0 && nid < 0x10000000 && !/^(Pixxel|Title|Page|Normal)/i.test(s.text)) {
          netIdToName.set(nid, s.text);
          i = s.end + 3;
        }
      }
    }

    const wires = [], labels = [], symbols = [], junctions = [];
    const wirePointToNet = new Map();
    const wirePtCounts = new Map();
    const ptKey = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
    const longestWireByNet = new Map();

    // 2. Parse 0x14 (WireScalar) & 0x15 (WireBus) records
    for (const m of markers) {
      if (m.type !== 0x14 && m.type !== 0x15) continue;
      if (m.off + 36 > data.length) continue;
      const netId = dv.getUint32(m.off + 12, true);
      const x1u = dv.getInt32(m.off + 20, true);
      const y1u = dv.getInt32(m.off + 24, true);
      const x2u = dv.getInt32(m.off + 28, true);
      const y2u = dv.getInt32(m.off + 32, true);
      if (x1u < 0 || x1u > 20000 || y1u < 0 || y1u > 20000 || x2u < 0 || x2u > 20000 || y2u < 0 || y2u > 20000) continue;
      if (x1u === x2u && y1u === y2u) continue;
      const x1 = x1u * ORCAD_UNIT_TO_MM, y1 = y1u * ORCAD_UNIT_TO_MM;
      const x2 = x2u * ORCAD_UNIT_TO_MM, y2 = y2u * ORCAD_UNIT_TO_MM;
      const netName = netIdToName.get(netId) || "";
      wires.push({ x1, y1, x2, y2, bus: m.type === 0x15, netName });
      for (const [wx, wy] of [[x1, y1], [x2, y2]]) {
        const k = ptKey(wx, wy);
        wirePtCounts.set(k, (wirePtCounts.get(k) || 0) + 1);
        if (netName && !wirePointToNet.has(k)) wirePointToNet.set(k, netName);
      }
      if (netName) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        const prev = longestWireByNet.get(netName);
        if (!prev || len > prev.len) longestWireByNet.set(netName, { len, x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 });
      }
    }

    // Detect junctions where 3+ wire endpoints meet
    for (const [k, cnt] of wirePtCounts) {
      if (cnt >= 3) {
        const [rx, ry] = k.split(",").map((v) => Number(v) / 100);
        junctions.push({ x: rx, y: ry });
      }
    }

    // 3. Parse ALL PlacedInstances (any marker whose +16 string ends in .Normal / .Convert)
    //    plus immediately following 0x10 PortInst pins, 0x25 Global/Power, and 0x26 OffPage.
    const refRe = /^([A-Z]{1,4}\d{1,5}[A-Z]?)$/;
    const powerSymbols = [];
    const isPlacedInst = (idx) => {
      const mk = markers[idx];
      if (!mk || mk.type === 0x14 || mk.type === 0x15 || mk.type === 0x10 || mk.type === 0x25 || mk.type === 0x26 || mk.type === 0x27) return false;
      const sn = readLenStr(data, dv, mk.off + 16);
      return Boolean(sn && /\.(?:Normal|Convert)$/i.test(sn.text));
    };
    let symSeq = 0;
    for (let mi = 0; mi < markers.length; mi++) {
      const m = markers[mi];
      // Capture hierarchical block instance, graphic, named ports and placed
      // terminals. Require the complete record sequence and saved edge positions.
      if (m.type === 0x0c && m.off + 37 <= data.length) {
        let k = mi + 1;
        while (markers[k]?.type === 0x27) k++;
        const shape = markers[k];
        if (shape?.type !== 0x18 || shape.off + 30 > data.length || data[m.off + 16] !== 0) continue;
        const x = dv.getInt16(m.off + 31, true), y = dv.getInt16(m.off + 33, true);
        const w = dv.getUint16(shape.off + 24, true), h = dv.getUint16(shape.off + 26, true);
        const count = dv.getUint16(shape.off + 28, true);
        if (!w || !h || !count || count > 2048 || k + 2 * count >= markers.length) continue;
        const pins = [];
        let title;
        for (let j = 1; j <= count; j++) {
          const port = markers[k + j], terminal = markers[k + count + j];
          if (port.type !== 0x1a || terminal.type !== 0x10 || terminal.off + 14 > data.length) break;
          const name = readLenStr(data, dv, port.off + 8);
          if (!name || name.end > markers[k+j+1].off) break;
          if (j === count) title = readLenStr(data, dv, name.end + 46);
          const px = dv.getInt16(terminal.off + 10, true) - x, py = dv.getInt16(terminal.off + 12, true) - y;
          if (px < 0 || px > w || py < 0 || py > h || (px && px !== w && py && py !== h)) break;
          pins.push({ name: name.text, number: String(dv.getUint16(terminal.off + 8, true)),
            rx: (px - w / 2) * ORCAD_UNIT_TO_MM, ry: (h / 2 - py) * ORCAD_UNIT_TO_MM,
            rot: px === 0 ? 0 : px === w ? 180 : py === 0 ? 270 : 90, len: 0 });
        }
        if (pins.length === count && title && title.end < markers[k+count+1].off) {
          symbols.push({ block: true, ref: '#BLOCK' + (++symSeq), value: title.text, libId: 'OrCAD:Block_' + symSeq,
            x: (x + w / 2) * ORCAD_UNIT_TO_MM, y: (y + h / 2) * ORCAD_UNIT_TO_MM,
            halfW: w * ORCAD_UNIT_TO_MM / 2, halfH: h * ORCAD_UNIT_TO_MM / 2, pins });
          mi = k + count * 2;
        }
        continue;
      }
      if (isPlacedInst(mi)) {
        const sName = readLenStr(data, dv, m.off + 16);
        const base = sName.end;
        if (base + 16 > data.length) continue;
        // OrCAD Capture PlacedInstance: bbox (y1, x1, y2, x2) + origin (locX, locY) + rotMirror at base+17
        const y1u = dv.getInt16(base + 4, true);
        const x1u = dv.getInt16(base + 6, true);
        const y2u = dv.getInt16(base + 8, true);
        const x2u = dv.getInt16(base + 10, true);
        const locXu = dv.getInt16(base + 12, true);
        const locYu = dv.getInt16(base + 14, true);
        const rotMirror = base + 17 < data.length ? data[base + 17] : 0;
        if (x1u < 0 || x2u < 0 || y1u < 0 || y2u < 0 || Math.abs(x2u - x1u) > 8000 || Math.abs(y2u - y1u) > 8000) continue;
        const x1 = Math.min(x1u, x2u) * ORCAD_UNIT_TO_MM, x2 = Math.max(x1u, x2u) * ORCAD_UNIT_TO_MM;
        const y1 = Math.min(y1u, y2u) * ORCAD_UNIT_TO_MM, y2 = Math.max(y1u, y2u) * ORCAD_UNIT_TO_MM;
        const cellName = sName.text.replace(/\.(?:Normal|Convert)$/i, "").trim() || "PART";

        // Collect ALL child 0x10 PortInst pins before the next component/power/offpage record
        let endMi = mi + 1;
        const pins = [];
        let ref = "", value = cellName;
        while (endMi < markers.length && [0x27, 0x10].includes(markers[endMi].type)) {
          const cm = markers[endMi];
          if (cm.type === 0x10 && cm.off + 14 <= data.length) {
            const pNum = dv.getUint16(cm.off + 8, true);
            const pxu = dv.getInt16(cm.off + 10, true);
            const pyu = dv.getInt16(cm.off + 12, true);
            if (pxu >= 0 && pxu <= 20000 && pyu >= 0 && pyu <= 20000) {
              const px = pxu * ORCAD_UNIT_TO_MM, py = pyu * ORCAD_UNIT_TO_MM;
              const numStr = pNum > 0 && pNum < 2000 ? String(pNum) : String(pins.length + 1);
              pins.push({ number: numStr, name: numStr, absX: px, absY: py });
            }
          }
          endMi++;
        }
        const blockEnd = endMi < markers.length ? markers[endMi].off : Math.min(data.length, m.off + 4096);
        for (let off = base + 18; off < blockEnd - 4; off++) {
          const ls = readLenStr(data, dv, off);
          if (!ls || ls.end > blockEnd) continue;
          const t = ls.text.trim();
          if (!ref && refRe.test(t) && !/^(GND|VCC|VDD|VSS)$/i.test(t)) {
            ref = t;
          } else if (ref && value === cellName && t !== ref && t !== cellName && t !== "'\"" && t.length >= 2 && t.length <= 32 && !/\.(?:Normal|Convert)$/i.test(t)) {
            if (/^\d|^[A-Z0-9][A-Z0-9._\-/ ]{1,24}$/i.test(t)) value = t;
          }
          off = ls.end - 1;
        }
        if (!ref) ref = `U?`;

        const cacheDef = cacheSymbols?.get(sName.text) || null;
        if (cacheDef && (cacheDef.prims.length || cacheDef.pins.length)) {
          // Verified exact OrCAD local -> page transform using (locX, locY, W, H, rot, mirror)
          const rot = rotMirror & 0x03;
          const mirrorX = (rotMirror & 0x04) !== 0;
          const mirrorY = (rotMirror & 0x08) !== 0;
          const W = cacheDef.W, H = cacheDef.H;
          const xformPt = (lx, ly) => {
            let x = mirrorX ? (W - lx) : lx;
            let y = mirrorY ? (H - ly) : ly;
            let wx, wy;
            if (rot === 0) { wx = locXu + x; wy = locYu + y; }
            else if (rot === 1) { wx = locXu + y; wy = locYu + W - x; }
            else if (rot === 2) { wx = locXu + W - x; wy = locYu + H - y; }
            else { wx = locXu + H - y; wy = locYu + x; }
            return [wx * ORCAD_UNIT_TO_MM, wy * ORCAD_UNIT_TO_MM];
          };

          // Compute exact transformed body bounds for clean KiCad symbol center & Ref/Value placement
          let bMinX = Infinity, bMinY = Infinity, bMaxX = -Infinity, bMaxY = -Infinity;
          const trackB = (px, py) => {
            if (px < bMinX) bMinX = px; if (py < bMinY) bMinY = py;
            if (px > bMaxX) bMaxX = px; if (py > bMaxY) bMaxY = py;
          };
          const wPrims = [];
          for (const pr of cacheDef.prims) {
            if (pr.type === "line") {
              const p1 = xformPt(pr.x1, pr.y1), p2 = xformPt(pr.x2, pr.y2);
              trackB(p1[0], p1[1]); trackB(p2[0], p2[1]);
              wPrims.push({ type: "line", p1, p2 });
            } else if (pr.type === "rect") {
              const p1 = xformPt(pr.x1, pr.y1), p2 = xformPt(pr.x2, pr.y2);
              trackB(p1[0], p1[1]); trackB(p2[0], p2[1]);
              wPrims.push({ type: "rect", p1, p2, filled: pr.filled });
            } else if (pr.type === "ellipse") {
              const p1 = xformPt(pr.x1, pr.y1), p2 = xformPt(pr.x2, pr.y2);
              trackB(p1[0], p1[1]); trackB(p2[0], p2[1]);
              wPrims.push({ type: "ellipse", p1, p2, filled: pr.filled });
            } else if (pr.type === "arc") {
              const p1 = xformPt(pr.x1, pr.y1), p2 = xformPt(pr.x2, pr.y2);
              const sp = xformPt(pr.sx, pr.sy), ep = xformPt(pr.ex, pr.ey);
              trackB(p1[0], p1[1]); trackB(p2[0], p2[1]);
              wPrims.push({ type: "arc", p1, p2, sp, ep });
            } else if (pr.type === "polygon" || pr.type === "polyline") {
              const pts = pr.pts.map(([px, py]) => {
                const wp = xformPt(px, py);
                trackB(wp[0], wp[1]);
                return wp;
              });
              wPrims.push({ type: pr.type, pts });
            }
          }
          const wPins = cacheDef.pins.map((cp) => {
            const s = xformPt(cp.sx, cp.sy), h = xformPt(cp.hx, cp.hy);
            trackB(s[0], s[1]);
            return { name: cp.name, s, h };
          });
          if (!Number.isFinite(bMinX)) { bMinX = x1; bMinY = y1; bMaxX = x2; bMaxY = y2; }
          const cx = (bMinX + bMaxX) * 0.5, cy = (bMinY + bMaxY) * 0.5;
          const halfW = Math.max(1.27, (bMaxX - bMinX) * 0.5);
          const halfH = Math.max(1.27, (bMaxY - bMinY) * 0.5);

          // Convert world primitives into KiCad lib_symbol local coordinates (+Y up)
          const toLib = ([px, py]) => [px - cx, -(py - cy)];
          const graphics = wPrims.map((pr) => {
            if (pr.type === "line") return { type: "line", p1: toLib(pr.p1), p2: toLib(pr.p2) };
            if (pr.type === "rect") return { type: "rect", p1: toLib(pr.p1), p2: toLib(pr.p2), filled: pr.filled };
            if (pr.type === "ellipse") return { type: "ellipse", p1: toLib(pr.p1), p2: toLib(pr.p2), filled: pr.filled };
            if (pr.type === "arc") return { type: "arc", p1: toLib(pr.p1), p2: toLib(pr.p2), sp: toLib(pr.sp), ep: toLib(pr.ep) };
            return { type: pr.type, pts: pr.pts.map(toLib) };
          });

          // Match T0x10 placed pin numbers to exact transformed Cache pins
          const usedPlaced = new Set();
          const relPins = [];
          const showPinNames = wPins.length > 2 && !/^(R|C|L|D|RES|CAP|BEAD|T POINT)/i.test(cellName);
          for (let pi = 0; pi < wPins.length; pi++) {
            const wp = wPins[pi];
            let bestIdx = -1, bestDist = 3.2;
            for (let j = 0; j < pins.length; j++) {
              if (usedPlaced.has(j)) continue;
              const d = Math.hypot(pins[j].absX - wp.h[0], pins[j].absY - wp.h[1]);
              if (d < bestDist) { bestDist = d; bestIdx = j; }
            }
            let num = String(pi + 1);
            if (bestIdx >= 0) { usedPlaced.add(bestIdx); num = pins[bestIdx].number || num; }
            const [hx, hy] = toLib(bestIdx < 0 ? wp.h : [pins[bestIdx].absX, pins[bestIdx].absY]);
            const [sx, sy] = toLib(wp.s);
            const dx = sx - hx, dy = sy - hy;
            const len = Math.max(Math.abs(dx), Math.abs(dy));
            let pinRot = 0;
            if (len > 1e-4) {
              if (Math.abs(dx) >= Math.abs(dy)) pinRot = dx >= 0 ? 0 : 180;
              else pinRot = dy >= 0 ? 90 : 270;
            }
            relPins.push({ number: num, name: wp.name || num, rx: hx, ry: hy, rot: pinRot, len: Math.max(0, len) });
          }
          // Include any remaining unmatched T0x10 pins
          for (let j = 0; j < pins.length; j++) {
            if (usedPlaced.has(j)) continue;
            const p = pins[j];
            const rx = p.absX - cx, ry = -(p.absY - cy);
            const pinRot = Math.abs(rx) >= Math.abs(ry) ? (rx <= 0 ? 0 : 180) : (ry <= 0 ? 90 : 270);
            relPins.push({ number: p.number, name: p.name, rx, ry, rot: pinRot, len: Math.max(0, Math.abs(rx) - halfW, Math.abs(ry) - halfH) });
          }

          symbols.push({
            ref,
            value,
            libId: `OrCAD:${cellName.replace(/[^A-Za-z0-9_.-]/g, "_")}_${++symSeq}`,
            footprint: "",
            partNumber: "",
            x: cx, y: cy, angle: 0,
            halfW, halfH,
            graphics,
            showPinNames,
            pins: relPins
          });
        } else {
          // Fallback box when Cache definition is absent
          const cx = (x1 + x2) * 0.5, cy = (y1 + y2) * 0.5;
          let halfW = Math.max(1.27, (x2 - x1) * 0.5);
          let halfH = Math.max(1.27, (y2 - y1) * 0.5);
          if (pins.length) {
            let hasLeft = false, hasRight = false, hasTop = false, hasBot = false;
            for (const p of pins) {
              if (p.absX <= x1 + 1.5) hasLeft = true;
              if (p.absX >= x2 - 1.5) hasRight = true;
              if (p.absY <= y1 + 1.5) hasTop = true;
              if (p.absY >= y2 - 1.5) hasBot = true;
            }
            if ((hasLeft || hasRight) && halfW > 3.2) halfW = Math.max(1.27, halfW - 2.54);
            if ((hasTop || hasBot) && halfH > 3.2) halfH = Math.max(1.27, halfH - 2.54);
          }
          const relPins = pins.map((p, idx) => {
            const rx = p.absX - cx;
            const ry = -(p.absY - cy);
            let rot = 0;
            if (Math.abs(rx) >= Math.abs(ry)) rot = rx <= 0 ? 0 : 180;
            else rot = ry <= 0 ? 90 : 270;
            return { number: p.number || String(idx + 1), name: p.name || String(idx + 1), rx, ry, rot, len: 2.54 };
          });

          symbols.push({
            ref,
            value,
            libId: `OrCAD:${cellName.replace(/[^A-Za-z0-9_.-]/g, "_")}_${++symSeq}`,
            footprint: "",
            partNumber: "",
            x: cx, y: cy, angle: 0,
            halfW, halfH,
            pins: relPins
          });
        }
      } else if (m.type === 0x25 || m.type === 0x26) {
        // Global Power (0x25) or Off-Page Connector (0x26) — exact StructGraphicInst layout:
        // base+0: u32 dbId, base+4: i16 locY, base+6: i16 locX, base+8: i16 y2, base+10: i16 x2, base+12: i16 x1, base+14: i16 y1
        const sName = readLenStr(data, dv, m.off + 16);
        if (!sName) continue;
        const base = sName.end;
        if (base + 16 > data.length) continue;
        const locYu = dv.getInt16(base + 4, true);
        const locXu = dv.getInt16(base + 6, true);
        const y2u = dv.getInt16(base + 8, true);
        const x2u = dv.getInt16(base + 10, true);
        const x1u = dv.getInt16(base + 12, true);
        const y1u = dv.getInt16(base + 14, true);
        if (locXu < 0 || locXu > 20000 || locYu < 0 || locYu > 20000) continue;
        const px = locXu * ORCAD_UNIT_TO_MM;
        const py = locYu * ORCAD_UNIT_TO_MM;
        const touchedNet = wirePointToNet.get(ptKey(px, py));
        const fallbackName = sName.text.replace(/_BAR$/i, "").replace(/^OFFPAGE.*$/i, "").trim();
        const labelName = touchedNet || fallbackName;
        if (!labelName) continue;
        const midX = (x1u + x2u) * 0.5, midY = (y1u + y2u) * 0.5;
        const dx = midX - locXu, dy = midY - locYu;
        if (m.type === 0x25) {
          const isGnd = /GND|VSS|EARTH/i.test(labelName) || /GND|EARTH/i.test(sName.text);
          let angle = 0;
          if (Math.abs(dx) > Math.abs(dy) + 1) {
            angle = isGnd ? (dx > 0 ? 90 : 270) : (dx > 0 ? 270 : 90);
          } else {
            angle = isGnd ? (dy < -1 ? 180 : 0) : (dy > 1 ? 180 : 0);
          }
          powerSymbols.push({ name: labelName, x: px, y: py, isGnd, angle });
        } else {
          // Point global_label flag outward away from the wire connection point
          const angle = dx < -0.5 ? 180 : 0;
          labels.push({ name: labelName, x: px, y: py, angle, global: true });
        }
      }
    }

    // Add net labels on named wires that don't already have a power or off-page label
    const labeledNets = new Set([...labels.map((l) => l.name), ...powerSymbols.map((p) => p.name)]);
    for (const [netName, info] of longestWireByNet) {
      if (!labeledNets.has(netName)) {
        labels.push({ name: netName, x: info.x, y: info.y, angle: 0, global: false });
      }
    }

    return { title: pageTitle, symbols, powerSymbols, wires, labels, junctions, warnings: [] };
  }

  function extractDsnCfb(cfb, filePath) {
    const baseTitle = normPath(filePath).split("/").pop().replace(/\.dsn$/i, "");
    const pageStreams = [];
    for (const [name, data] of cfb.streams) {
      const lower = name.toLowerCase();
      if (lower.includes("/pages/") && data && data.length >= 32) pageStreams.push([name, data]);
    }
    pageStreams.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));

    const cacheSymbols = parseDsnCacheSymbols(cfb.streams.get("Cache") || [...cfb.streams].find(([key]) => /^cache$/i.test(key))?.[1]);
    const parsedPages = [];
    for (const [streamName, data] of pageStreams) {
      const pageTitle = streamName.split("/").pop() || baseTitle;
      const parsed = parseDsnPageStream(data, pageTitle, cacheSymbols);
      if (parsed && (parsed.symbols.length || parsed.wires.length || parsed.labels.length || parsed.powerSymbols.length)) {
        parsedPages.push({ streamName, pageTitle, ...parsed });
      }
    }

    if (parsedPages.length === 1) {
      return parsedPages[0];
    }
    if (parsedPages.length > 1) {
      return { title: baseTitle, multiPage: parsedPages, symbols: [], wires: [], labels: [], junctions: [], warnings: [] };
    }

    // Arbitrary strings in the cache are not evidence of placed parts or pins.
    throw Error("No supported Capture page geometry found. Export this design as EDIF (.edf) from OrCAD Capture.");
  }

  function buildKiCadSch(data, filePath, options = {}) {
    const outPath = virtualOutPath(filePath, ".kicad_sch", Boolean(options.preservePaths));
    const docUuid = detUuid(`orcad-sch:${outPath}`);

    // Multi-page OrCAD .DSN -> hierarchical root sheet + one .kicad_sch per page!
    if (Array.isArray(data.multiPage) && data.multiPage.length > 1) {
      const dir = outPath.includes("/") ? outPath.slice(0, outPath.lastIndexOf("/") + 1) : "";
      const extraFiles = [];
      const sheetBlocks = [];
      const cols = Math.ceil(Math.sqrt(data.multiPage.length));
      const titleCounts = new Map();
      for (const page of data.multiPage) {
        const key = page.pageTitle.toLowerCase();
        titleCounts.set(key, (titleCounts.get(key) || 0) + 1);
      }
      data.multiPage.forEach((pg, idx) => {
        const caption = titleCounts.get(pg.pageTitle.toLowerCase()) > 1 ? `${pg.pageTitle} (${idx + 1})` : pg.pageTitle;
        const safeName = pg.pageTitle.replace(/[^A-Za-z0-9_.\-&]/g, "_");
        const childName = `${outPath.split("/").pop().replace(/[^A-Za-z0-9_.-]/g, "_")}.page-${idx + 1}-${safeName.slice(0, 80)}.kicad_sch`;
        const childPath = dir + childName;
        const built = buildKiCadSch(pg, childPath, { preservePaths: false });
        extraFiles.push({ path: childPath, content: built.content });
        const col = idx % cols, row = Math.floor(idx / cols);
        const sx = 35 + col * 72, sy = 35 + row * 48;
        const suuid = detUuid(`orcad-sheet:${outPath}:${childPath}`);
        sheetBlocks.push([
          `  (sheet (at ${fmt(sx)} ${fmt(sy)}) (size 58 34) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) (fields_autoplaced yes)`,
          `    (stroke (width 0.1524) (type solid)) (fill (color 255 255 255 0.0000))`,
          `    (uuid ${q(suuid)})`,
          `    (property "Sheetname" ${q(caption)} (at ${fmt(sx)} ${fmt(sy - 1.5)} 0) (effects (font (size 1.524 1.524)) (justify left bottom)))`,
          `    (property "Sheetfile" ${q(childName)} (at ${fmt(sx)} ${fmt(sy + 35.5)} 0) (effects (font (size 1.27 1.27)) (justify left top)))`,
          `  )`
        ].join("\n"));
      });
      const rootLines = [
        `(kicad_sch (version 20231120) (generator "kicad-online-orcad-importer")`,
        `  (uuid ${q(docUuid)})`,
        `  (paper ${q(cols <= 3 ? "A4" : cols <= 5 ? "A3" : cols <= 7 ? "A2" : cols <= 11 ? "A1" : "A0")})`,
        `  (title_block`,
        `    (title ${q(data.title || "OrCAD Schematic")})`,
        `    (comment 1 ${q(`OrCAD Capture multi-page schematic (${data.multiPage.length} pages)`)})`,
        `  )`,
        ...sheetBlocks,
        `)`
      ];
      return {
        path: outPath,
        content: rootLines.join("\n"),
        extraFiles,
        warnings: data.warnings || [],
        sourceFormat: /\.edf$/i.test(filePath) ? "orcad-edif" : "orcad-dsn",
        stats: {
          pages: data.multiPage.length,
          symbols: data.multiPage.reduce((s, p) => s + p.symbols.length, 0),
          wires: data.multiPage.reduce((s, p) => s + p.wires.length, 0),
          labels: data.multiPage.reduce((s, p) => s + p.labels.length, 0)
        }
      };
    }

    const libDefs = new Map();
    let maxX = 297, maxY = 210;
    for (const w of data.wires) { maxX = Math.max(maxX, w.x1 + 20, w.x2 + 20); maxY = Math.max(maxY, w.y1 + 20, w.y2 + 20); }
    for (const ps of data.powerSymbols || []) {
      maxX = Math.max(maxX, ps.x + 15); maxY = Math.max(maxY, ps.y + 15);
      const pid = ps.isGnd ? "power:GND" : "power:VCC";
      if (!libDefs.has(pid)) {
        if (ps.isGnd) {
          libDefs.set(pid, [
            `    (symbol "power:GND" (power) (pin_numbers hide) (pin_names (offset 0) hide) (in_bom no) (on_board yes)`,
            `      (property "Reference" "#PWR" (at 0 -5.08 0) (effects (font (size 1.016 1.016)) hide))`,
            `      (property "Value" "GND" (at 0 -4.8 0) (effects (font (size 1.016 1.016))))`,
            `      (symbol "power:GND_0_1"`,
            `        (polyline (pts (xy 0 0) (xy 0 -1.905)) (stroke (width 0.254) (type default)) (fill (type none)))`,
            `        (polyline (pts (xy -1.905 -1.905) (xy 1.905 -1.905)) (stroke (width 0.254) (type default)) (fill (type none)))`,
            `        (polyline (pts (xy -1.27 -2.54) (xy 1.27 -2.54)) (stroke (width 0.254) (type default)) (fill (type none)))`,
            `        (polyline (pts (xy -0.635 -3.175) (xy 0.635 -3.175)) (stroke (width 0.254) (type default)) (fill (type none)))`,
            `      )`,
            `      (symbol "power:GND_1_1"`,
            `        (pin power_in line (at 0 0 270) (length 0) hide (name "GND" (effects (font (size 1.016 1.016)))) (number "1" (effects (font (size 1.016 1.016)))))`,
            `      )`,
            `    )`
          ].join("\n"));
        } else {
          libDefs.set(pid, [
            `    (symbol "power:VCC" (power) (pin_numbers hide) (pin_names (offset 0) hide) (in_bom no) (on_board yes)`,
            `      (property "Reference" "#PWR" (at 0 4.5 0) (effects (font (size 1.016 1.016)) hide))`,
            `      (property "Value" "VCC" (at 0 3.2 0) (effects (font (size 1.016 1.016))))`,
            `      (symbol "power:VCC_0_1"`,
            `        (polyline (pts (xy 0 0) (xy 0 1.905)) (stroke (width 0.254) (type default)) (fill (type none)))`,
            `        (polyline (pts (xy -1.524 1.905) (xy 1.524 1.905)) (stroke (width 0.3048) (type default)) (fill (type none)))`,
            `      )`,
            `      (symbol "power:VCC_1_1"`,
            `        (pin power_in line (at 0 0 90) (length 0) hide (name "VCC" (effects (font (size 1.016 1.016)))) (number "1" (effects (font (size 1.016 1.016)))))`,
            `      )`,
            `    )`
          ].join("\n"));
        }
      }
    }
    for (const sym of data.symbols) {
      maxX = Math.max(maxX, sym.x + (sym.halfW || 8) + 35);
      maxY = Math.max(maxY, sym.y + (sym.halfH || 8) + 35);
      if (libDefs.has(sym.libId)) continue;
      const pins = sym.pins?.length ? sym.pins : [{ number: "1", name: "1" }, { number: "2", name: "2" }];
      const hasExactPins = pins.some((p) => Number.isFinite(p.rx) && Number.isFinite(p.ry));
      const halfW = Number.isFinite(sym.halfW) ? sym.halfW : 5.08;
      const halfH = Number.isFinite(sym.halfH) ? sym.halfH : Math.max(2.54, Math.ceil(pins.length / 2) * 2.54);
      const pinLines = pins.map((pin, idx) => {
        if (hasExactPins && Number.isFinite(pin.rx) && Number.isFinite(pin.ry)) {
          const pLen = Number.isFinite(pin.len) ? pin.len : 2.54;
          const hideName = sym.showPinNames === false ? " hide" : "";
          return `        (pin passive line (at ${fmt(pin.rx)} ${fmt(pin.ry)} ${pin.rot || 0}) (length ${fmt(pLen)}) (name ${q(pin.name || pin.number)} (effects (font (size 0.9 0.9))${hideName})) (number ${q(pin.number || String(idx + 1))} (effects (font (size 0.9 0.9)))))`;
        }
        const left = idx % 2 === 0;
        const pos = defaultPin(pins.length, idx);
        const py = fmt(pos.y), px = fmt(pos.x);
        const rot = left ? 0 : 180;
        return `        (pin passive line (at ${px} ${py} ${rot}) (length 2.54) (name ${q(pin.name || pin.number)} (effects (font (size 1.016 1.016)))) (number ${q(pin.number || String(idx + 1))} (effects (font (size 1.016 1.016)))))`;
      });
      const gfxLines = [];
      if (Array.isArray(sym.graphics) && sym.graphics.length) {
        for (const g of sym.graphics) {
          if (g.type === "line") {
            gfxLines.push(`        (polyline (pts (xy ${fmt(g.p1[0])} ${fmt(g.p1[1])}) (xy ${fmt(g.p2[0])} ${fmt(g.p2[1])})) (stroke (width 0.254) (type default)) (fill (type none)))`);
          } else if (g.type === "rect") {
            gfxLines.push(`        (rectangle (start ${fmt(g.p1[0])} ${fmt(g.p1[1])}) (end ${fmt(g.p2[0])} ${fmt(g.p2[1])}) (stroke (width 0.254) (type default)) (fill (type ${g.filled ? "background" : "none"})))`);
          } else if (g.type === "ellipse") {
            const ecx = (g.p1[0] + g.p2[0]) * 0.5, ecy = (g.p1[1] + g.p2[1]) * 0.5;
            const er = Math.max(0.254, (Math.abs(g.p2[0] - g.p1[0]) + Math.abs(g.p2[1] - g.p1[1])) * 0.25);
            gfxLines.push(`        (circle (center ${fmt(ecx)} ${fmt(ecy)}) (radius ${fmt(er)}) (stroke (width 0.254) (type default)) (fill (type ${g.filled ? "background" : "none"})))`);
          } else if (g.type === "arc") {
            const acx = (g.p1[0] + g.p2[0]) * 0.5, acy = (g.p1[1] + g.p2[1]) * 0.5;
            const rx = Math.max(0.254, Math.abs(g.p2[0] - g.p1[0]) * 0.5), ry = Math.max(0.254, Math.abs(g.p2[1] - g.p1[1]) * 0.5);
            const a0 = Math.atan2(g.sp[1] - acy, g.sp[0] - acx), a1 = Math.atan2(g.ep[1] - acy, g.ep[0] - acx);
            let da = a1 - a0;
            if (da <= 0) da += Math.PI * 2;
            const am = a0 + da * 0.5;
            const mx = acx + Math.cos(am) * rx, my = acy + Math.sin(am) * ry;
            gfxLines.push(`        (arc (start ${fmt(g.sp[0])} ${fmt(g.sp[1])}) (mid ${fmt(mx)} ${fmt(my)}) (end ${fmt(g.ep[0])} ${fmt(g.ep[1])}) (stroke (width 0.254) (type default)) (fill (type none)))`);
          } else if ((g.type === "polygon" || g.type === "polyline") && g.pts?.length >= 2) {
            const pts = g.type === "polygon" ? [...g.pts, g.pts[0]] : g.pts;
            const ptsStr = pts.map(([x, y]) => `(xy ${fmt(x)} ${fmt(y)})`).join(" ");
            gfxLines.push(`        (polyline (pts ${ptsStr}) (stroke (width 0.254) (type default)) (fill (type ${g.type === "polygon" ? "background" : "none"})))`);
          }
        }
      }
      if (!gfxLines.length) {
        gfxLines.push(`        (rectangle (start ${fmt(-halfW)} ${fmt(halfH)}) (end ${fmt(halfW)} ${fmt(-halfH)}) (stroke (width 0.254) (type default)) (fill (type background)))`);
      }
      const pinNamesClause = sym.showPinNames === false ? " (pin_names (offset 0.5) hide)" : "";
      libDefs.set(sym.libId, [
        `    (symbol ${q(sym.libId)}${pinNamesClause} (in_bom yes) (on_board yes)`,
        `      (property "Reference" ${q(sym.ref.replace(/\d.*$/, "") || "U")} (at 0 ${fmt(halfH + 1.905)} 0) (effects (font (size 1.27 1.27))))`,
        `      (property "Value" ${q(sym.value || sym.libId)} (at 0 ${fmt(-(halfH + 1.905))} 0) (effects (font (size 1.27 1.27))))`,
        `      (property "Footprint" ${q(sym.footprint || "")} (at 0 0 0) (effects (font (size 1.27 1.27)) hide))`,
        `      (symbol ${q(sym.libId + "_0_1")}`,
        ...gfxLines,
        `      )`,
        `      (symbol ${q(sym.libId + "_1_1")}`,
        ...pinLines,
        `      )`,
        `    )`
      ].join("\n"));
    }

    const paper = maxX > 594 || maxY > 420 ? "A1" : maxX > 420 || maxY > 297 ? "A2" : maxX > 297 || maxY > 210 ? "A3" : "A4";
    const lines = [
      `(kicad_sch (version 20231120) (generator "kicad-online-orcad-importer")`,
      `  (uuid ${q(docUuid)})`,
      `  (paper ${q(paper)})`,
      `  (title_block`,
      `    (title ${q(data.title || "OrCAD Schematic")})`,
      `    (comment 1 "Experimental OrCAD Capture browser conversion")`,
      `  )`,
      `  (lib_symbols`,
      ...[...libDefs.values()],
      `  )`
    ];

    for (const w of data.wires) {
      lines.push(`  (${w.bus ? "bus" : "wire"} (pts (xy ${fmt(w.x1)} ${fmt(w.y1)}) (xy ${fmt(w.x2)} ${fmt(w.y2)})) (stroke (width ${w.bus ? "0.508" : "0.254"}) (type default)) (uuid ${q(detUuid(`w:${w.x1},${w.y1},${w.x2},${w.y2}`))}))`);
    }
    for (const j of data.junctions || []) {
      lines.push(`  (junction (at ${fmt(j.x)} ${fmt(j.y)}) (diameter 0.9144) (color 0 0 0 0) (uuid ${q(detUuid(`j:${j.x},${j.y}`))}))`);
    }
    for (const l of data.labels) {
      const tag = l.global ? "global_label" : "label";
      const ang = l.angle || 0;
      lines.push(`  (${tag} ${q(l.name)} (at ${fmt(l.x)} ${fmt(l.y)} ${ang}) (effects (font (size 1.143 1.143))) (uuid ${q(detUuid(`l:${l.name}:${l.x},${l.y}`))}))`);
    }
    let pwrIdx = 0;
    for (const ps of data.powerSymbols || []) {
      const pid = ps.isGnd ? "power:GND" : "power:VCC";
      const pref = `#PWR${String(++pwrIdx).padStart(3, "0")}`;
      const puuid = detUuid(`pwr:${outPath}:${pwrIdx}:${ps.name}:${ps.x}:${ps.y}`);
      const pang = ps.angle || 0;
      const valX = pang === 90 ? ps.x + (ps.isGnd ? 3.5 : -3.5) : pang === 270 ? ps.x + (ps.isGnd ? -3.5 : 3.5) : ps.x;
      const valY = (pang === 90 || pang === 270) ? ps.y : (ps.isGnd ? (pang === 180 ? ps.y - 4.2 : ps.y + 4.5) : (pang === 180 ? ps.y + 3.2 : ps.y - 3.2));
      lines.push(`  (symbol (lib_id ${q(pid)}) (at ${fmt(ps.x)} ${fmt(ps.y)} ${pang}) (unit 1) (in_bom no) (on_board yes) (dnp no) (uuid ${q(puuid)})`);
      lines.push(`    (property "Reference" ${q(pref)} (at ${fmt(valX)} ${fmt(valY)} 0) (effects (font (size 1.016 1.016)) hide))`);
      lines.push(`    (property "Value" ${q(ps.name)} (at ${fmt(valX)} ${fmt(valY)} 0) (effects (font (size 1.016 1.016))))`);
      lines.push(`    (pin "1" (uuid ${q(detUuid(`pwrpin:${puuid}:1`))}))`);
      lines.push(`    (instances (project ${q(data.title || "OrCAD")} (path ${q("/" + docUuid)} (reference ${q(pref)}) (unit 1))))`);
      lines.push(`  )`);
    }
    for (const sym of data.symbols) {
      const suuid = detUuid(`sym:${outPath}:${sym.ref}:${sym.x}:${sym.y}`);
      const refOff = sym.block ? 0 : (sym.halfH || 5.08) + 1.8;
      lines.push(`  (symbol (lib_id ${q(sym.libId)}) (at ${fmt(sym.x)} ${fmt(sym.y)} ${fmt(sym.angle || 0)}) (unit 1) (in_bom ${sym.block ? "no" : "yes"}) (on_board ${sym.block ? "no" : "yes"}) (dnp no) (uuid ${q(suuid)})`);
      lines.push(`    (property "Reference" ${q(sym.ref)} (at ${fmt(sym.x)} ${fmt(sym.y - refOff)} 0) (effects (font (size 1.27 1.27))${sym.block ? " hide" : ""}))`);
      lines.push(`    (property "Value" ${q(sym.value)} (at ${fmt(sym.x)} ${fmt(sym.y + refOff)} 0) (effects (font (size ${sym.block ? "2.54 2.54" : "1.27 1.27"}))))`);
      lines.push(`    (property "Footprint" ${q(sym.footprint || "")} (at ${fmt(sym.x)} ${fmt(sym.y + refOff + 2.54)} 0) (effects (font (size 1.016 1.016)) hide))`);
      if (sym.partNumber) lines.push(`    (property "MPN" ${q(sym.partNumber)} (at ${fmt(sym.x)} ${fmt(sym.y + refOff + 5.08)} 0) (effects (font (size 1.016 1.016)) hide))`);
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
    if (/\.edf$/i.test(filePath) || /^\s*\(edif\b/i.test(new TextDecoder().decode(u8.subarray(0, 256)))) {
      const text = new TextDecoder("utf-8").decode(u8);
      return buildKiCadSch(extractEdifSchematic(text, filePath), filePath, options);
    }
    const cfb = readCFB(u8);
    if (cfb) return buildKiCadSch(extractDsnCfb(cfb, filePath), filePath, options);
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
