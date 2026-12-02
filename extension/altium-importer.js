/* Experimental browser-side Altium Designer (.PrjPcb, .SchDoc, .PcbDoc) importer.
   Pure-JS OLE2 CFB reader and deterministic KiCad S-expression emitter. */
((root) => {
  "use strict";

  const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const MAXREGSECT = 0xfffffffa;
  const ENDOFCHAIN = 0xfffffffe;
  const NOSTREAM = 0xffffffff;

  // Altium SchDoc: 1 DXP unit = 10 mil = 0.254 mm
  const SCH_DXP_MM = 0.254;
  // Altium PcbDoc binary: 10,000 internal units = 1 mil = 0.0254 mm
  const PCB_INTERNAL_MM = 0.0254 / 10000;

  const PAPER_SIZES = [
    ["A4", 297, 210],
    ["A3", 420, 297],
    ["A2", 594, 420],
    ["A1", 841, 594],
    ["A0", 1189, 841]
  ];

  function isAltiumPath(path) {
    return typeof path === "string" && /\.(?:PrjPcb|SchDoc|PcbDoc)$/i.test(path.trim());
  }

  function isAltiumProject(path) {
    return typeof path === "string" && /\.PrjPcb$/i.test(path.trim());
  }

  function isAltiumSchematic(path) {
    return typeof path === "string" && /\.SchDoc$/i.test(path.trim());
  }

  function isAltiumBoard(path) {
    return typeof path === "string" && /\.PcbDoc$/i.test(path.trim());
  }

  function toUint8Array(input) {
    if (input instanceof Uint8Array) return input;
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (typeof input === "string") return new TextEncoder().encode(input);
    throw new TypeError("Expected Uint8Array, ArrayBuffer, or string input.");
  }

  function hasCfbMagic(u8) {
    if (!u8 || u8.length < 8) return false;
    for (let i = 0; i < 8; i++) {
      if (u8[i] !== CFB_MAGIC[i]) return false;
    }
    return true;
  }

  function normalizeStreamKey(key) {
    return String(key ?? "")
      .replace(/\\/g, "/")
      .replace(/^\/+|\/+$/g, "")
      .replace(/\/+/g, "/")
      .toLowerCase();
  }

  class CFBStreamMap extends Map {
    constructor() {
      super();
      this._byLower = new Map();
    }
    set(key, value) {
      const clean = String(key ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      this._byLower.set(normalizeStreamKey(clean), clean);
      return super.set(clean, value);
    }
    get(key) {
      if (super.has(key)) return super.get(key);
      const canonical = this._byLower.get(normalizeStreamKey(key));
      return canonical !== undefined ? super.get(canonical) : undefined;
    }
    has(key) {
      return super.has(key) || this._byLower.has(normalizeStreamKey(key));
    }
  }

  /* ------------------------------------------------------------------------
   * Pure-JS OLE2 Compound File Binary (CFB) Reader
   * ---------------------------------------------------------------------- */
  function readCFB(bytes) {
    const u8 = toUint8Array(bytes);
    if (u8.length < 512 || !hasCfbMagic(u8)) {
      throw new Error("Invalid OLE2 Compound File Binary header.");
    }
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

    const majorVersion = view.getUint16(26, true);
    const byteOrder = view.getUint16(28, true);
    if (byteOrder !== 0xfffe) {
      throw new Error(`Unsupported CFB byte order: 0x${byteOrder.toString(16)}`);
    }
    const sectorShift = view.getUint16(30, true);
    if (sectorShift !== 9 && sectorShift !== 12) {
      throw new Error(`Unsupported CFB sector shift: ${sectorShift}`);
    }
    const miniSectorShift = view.getUint16(32, true) || 6;
    const sectorSize = 1 << sectorShift;
    const miniSectorSize = 1 << miniSectorShift;

    const csectFat = view.getUint32(44, true);
    const sectDirStart = view.getUint32(48, true);
    const miniSectorCutoff = view.getUint32(56, true) || 4096;
    const sectMiniFatStart = view.getUint32(60, true);
    const csectMiniFat = view.getUint32(64, true);
    const sectDifStart = view.getUint32(68, true);
    const csectDif = view.getUint32(72, true);

    const maxSectorsInFile = Math.max(0, Math.floor((u8.length - sectorSize) / sectorSize) + 1);
    const sectorOffset = (sect) => (sect + 1) * sectorSize;

    // 1. Collect FAT sector indices from header DIFAT (109 entries) + DIFAT chain
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < csectFat; i++) {
      const s = view.getUint32(76 + i * 4, true);
      if (s <= MAXREGSECT) fatSectors.push(s);
    }

    let difSect = sectDifStart;
    const visitedDif = new Set();
    let difGuard = 0;
    const difEntriesPerSector = (sectorSize >>> 2) - 1;
    while (difSect <= MAXREGSECT && difGuard < Math.min(csectDif + 4, maxSectorsInFile + 1)) {
      if (visitedDif.has(difSect)) break;
      visitedDif.add(difSect);
      difGuard++;
      const base = sectorOffset(difSect);
      if (base < 0 || base + sectorSize > u8.length) break;
      for (let i = 0; i < difEntriesPerSector && fatSectors.length < csectFat; i++) {
        const s = view.getUint32(base + i * 4, true);
        if (s <= MAXREGSECT) fatSectors.push(s);
      }
      difSect = view.getUint32(base + difEntriesPerSector * 4, true);
    }

    // 2. Build FAT array
    const intsPerSector = sectorSize >>> 2;
    const fat = new Uint32Array(fatSectors.length * intsPerSector);
    fat.fill(ENDOFCHAIN);
    for (let i = 0; i < fatSectors.length; i++) {
      const off = sectorOffset(fatSectors[i]);
      if (off < 0 || off + 4 > u8.length) continue;
      const availBytes = Math.min(sectorSize, u8.length - off);
      const count = availBytes >>> 2;
      for (let j = 0; j < count; j++) {
        fat[i * intsPerSector + j] = view.getUint32(off + j * 4, true);
      }
    }

    // Helper: read a regular sector chain
    const readSectorChain = (startSect, byteLimit = null) => {
      if (startSect > MAXREGSECT) return new Uint8Array(0);
      if (byteLimit === 0) return new Uint8Array(0);
      const chunks = [];
      let total = 0;
      let sect = startSect;
      const visited = new Set();
      const maxSteps = maxSectorsInFile + 2;
      let steps = 0;
      while (sect <= MAXREGSECT && steps < maxSteps) {
        if (visited.has(sect)) break;
        visited.add(sect);
        steps++;
        const off = sectorOffset(sect);
        if (off < 0 || off >= u8.length) break;
        const sliceEnd = Math.min(u8.length, off + sectorSize);
        const chunk = u8.subarray(off, sliceEnd);
        chunks.push(chunk);
        total += chunk.length;
        if (byteLimit !== null && total >= byteLimit) break;
        sect = sect < fat.length ? fat[sect] : ENDOFCHAIN;
      }
      const targetLen = byteLimit !== null ? Math.min(total, byteLimit) : total;
      const out = new Uint8Array(targetLen);
      let pos = 0;
      for (const ch of chunks) {
        const take = Math.min(ch.length, targetLen - pos);
        if (take <= 0) break;
        out.set(ch.subarray(0, take), pos);
        pos += take;
      }
      return out;
    };

    // 3. Read Directory Entries
    const dirBytes = readSectorChain(sectDirStart);
    const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
    const entryCount = Math.floor(dirBytes.length / 128);
    if (entryCount === 0) {
      throw new Error("CFB directory stream is empty.");
    }

    const entries = [];
    for (let i = 0; i < entryCount; i++) {
      const base = i * 128;
      const cbName = Math.min(64, dirView.getUint16(base + 64, true));
      const mse = dirBytes[base + 66];
      let name = "";
      if (cbName >= 2) {
        const charCount = Math.floor(cbName / 2);
        const chars = [];
        for (let c = 0; c < charCount; c++) {
          const code = dirView.getUint16(base + c * 2, true);
          if (code === 0) break;
          chars.push(String.fromCharCode(code));
        }
        name = chars.join("");
      }
      const leftSib = dirView.getUint32(base + 68, true);
      const rightSib = dirView.getUint32(base + 72, true);
      const childId = dirView.getUint32(base + 76, true);
      const sectStart = dirView.getUint32(base + 116, true);
      const sizeLow = dirView.getUint32(base + 120, true);
      const sizeHigh = majorVersion >= 4 ? dirView.getUint32(base + 124, true) : 0;
      const size = sizeLow + sizeHigh * 0x100000000;
      entries.push({ id: i, name, mse, leftSib, rightSib, childId, sectStart, size });
    }

    // 4. Read MiniFAT & Root Storage MiniStream
    const rootEntry = entries[0];
    const miniStream = rootEntry && rootEntry.mse === 5 && rootEntry.sectStart <= MAXREGSECT
      ? readSectorChain(rootEntry.sectStart, rootEntry.size || null)
      : new Uint8Array(0);

    let miniFat = new Uint32Array(0);
    if (sectMiniFatStart <= MAXREGSECT && csectMiniFat > 0) {
      const mfBytes = readSectorChain(sectMiniFatStart, csectMiniFat * sectorSize);
      const mfView = new DataView(mfBytes.buffer, mfBytes.byteOffset, mfBytes.byteLength);
      miniFat = new Uint32Array(mfBytes.length >>> 2);
      for (let i = 0; i < miniFat.length; i++) {
        miniFat[i] = mfView.getUint32(i * 4, true);
      }
    }

    const readMiniChain = (startMiniSect, byteLen) => {
      if (byteLen === 0 || startMiniSect > MAXREGSECT) return new Uint8Array(0);
      const out = new Uint8Array(byteLen);
      let pos = 0;
      let sect = startMiniSect;
      const visited = new Set();
      const maxSteps = Math.floor(miniStream.length / miniSectorSize) + 4;
      let steps = 0;
      while (sect <= MAXREGSECT && pos < byteLen && steps < maxSteps) {
        if (visited.has(sect)) break;
        visited.add(sect);
        steps++;
        const off = sect * miniSectorSize;
        if (off < 0 || off >= miniStream.length) break;
        const take = Math.min(miniSectorSize, miniStream.length - off, byteLen - pos);
        out.set(miniStream.subarray(off, off + take), pos);
        pos += take;
        sect = sect < miniFat.length ? miniFat[sect] : ENDOFCHAIN;
      }
      return pos < byteLen ? out.subarray(0, pos) : out;
    };

    const readEntryData = (entry) => {
      if (!entry || entry.size <= 0) return new Uint8Array(0);
      if (entry.size > 256 * 1024 * 1024) {
        throw new Error(`CFB stream ${entry.name} exceeds 256 MiB browser safety limit.`);
      }
      if (entry.size < miniSectorCutoff && miniStream.length > 0) {
        return readMiniChain(entry.sectStart, entry.size);
      }
      return readSectorChain(entry.sectStart, entry.size);
    };

    // 5. Traverse Directory Hierarchy (Red-Black sibling tree per storage, with linear fallback)
    const streams = new CFBStreamMap();
    const visitedEntries = new Set([0]);

    const walkSiblings = (startId, prefix) => {
      if (startId === NOSTREAM || startId >= entries.length) return;
      const stack = [startId];
      while (stack.length) {
        const id = stack.pop();
        if (id === NOSTREAM || id >= entries.length || visitedEntries.has(id)) continue;
        visitedEntries.add(id);
        const e = entries[id];
        // In-order / pre-order push right then left so left processes first
        if (e.rightSib !== NOSTREAM && e.rightSib < entries.length) stack.push(e.rightSib);
        if (e.leftSib !== NOSTREAM && e.leftSib < entries.length) stack.push(e.leftSib);

        if (!e.name || e.mse === 0) continue;
        const fullPath = prefix ? `${prefix}/${e.name}` : e.name;
        if (e.mse === 1) {
          walkSiblings(e.childId, fullPath);
        } else if (e.mse === 2) {
          streams.set(fullPath, readEntryData(e));
        }
      }
    };

    if (rootEntry && rootEntry.childId !== NOSTREAM && rootEntry.childId < entries.length) {
      walkSiblings(rootEntry.childId, "");
    }

    // Fallback linear scan for unlinked directory entries in non-strict writers
    for (let i = 1; i < entries.length; i++) {
      if (visitedEntries.has(i)) continue;
      const e = entries[i];
      if (e.mse === 2 && e.name && !streams.has(e.name)) {
        streams.set(e.name, readEntryData(e));
      }
    }

    return streams;
  }

  /* ------------------------------------------------------------------------
   * Path Normalization & .PrjPcb Parser
   * ---------------------------------------------------------------------- */
  function normalizeRelativePath(rawPath, baseDir = "") {
    const cleaned = String(rawPath ?? "")
      .trim()
      .replace(/^["']|["']$/g, "")
      .replace(/\\/g, "/");
    if (!cleaned) return "";
    const combined = baseDir && !cleaned.startsWith("/") ? `${baseDir}/${cleaned}` : cleaned;
    const parts = [];
    for (const seg of combined.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (parts.length) parts.pop();
        continue;
      }
      parts.push(seg.replace(/[\x00-\x1f]/g, ""));
    }
    return parts.join("/");
  }

  function toVirtualKiCadPath(filePath, targetExt, fallbackName) {
    const norm = normalizeRelativePath(filePath || fallbackName);
    if (!norm) return `${fallbackName}${targetExt}`;
    const replaced = norm.replace(/\.(?:SchDoc|PcbDoc|kicad_sch|kicad_pcb)$/i, targetExt);
    return replaced.toLowerCase().endsWith(targetExt.toLowerCase()) ? replaced : `${replaced}${targetExt}`;
  }

  function parsePrjPcb(text, prjPath = "") {
    const source = typeof text === "string" ? text : new TextDecoder("utf-8").decode(toUint8Array(text));
    const normPrj = normalizeRelativePath(prjPath);
    const slashIdx = normPrj.lastIndexOf("/");
    const baseDir = slashIdx >= 0 ? normPrj.slice(0, slashIdx) : "";
    const baseFile = slashIdx >= 0 ? normPrj.slice(slashIdx + 1) : normPrj;
    const name = baseFile ? baseFile.replace(/\.PrjPcb$/i, "") : "Project";

    const documents = [];
    const seen = new Set();
    let section = "";

    for (const rawLine of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith(";") || line.startsWith("#")) continue;
      const secMatch = /^\[([^\]]+)\]$/.exec(line);
      if (secMatch) {
        section = secMatch[1].trim();
        continue;
      }
      if (/^Document\d+$/i.test(section)) {
        const eq = line.indexOf("=");
        if (eq < 0) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim();
        if (/^DocumentPath$/i.test(key) && val) {
          const resolved = normalizeRelativePath(val, baseDir);
          if (resolved && !seen.has(resolved)) {
            seen.add(resolved);
            documents.push(resolved);
          }
        }
      }
    }

    return {
      name,
      documents,
      schematics: documents.filter(isAltiumSchematic),
      boards: documents.filter(isAltiumBoard)
    };
  }

  /* ------------------------------------------------------------------------
   * Shared Decoding, Pipe-Record Parsing & Deterministic S-Expr Formatting
   * ---------------------------------------------------------------------- */
  const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
  const latin1Decoder = new TextDecoder("iso-8859-1");

  function decodeBytes(u8) {
    let end = u8.length;
    while (end > 0 && u8[end - 1] === 0) end--;
    const slice = u8.subarray(0, end);
    if (!slice.length) return "";
    try {
      return utf8Decoder.decode(slice);
    } catch {
      return latin1Decoder.decode(slice);
    }
  }

  function parsePipeRecord(line) {
    const props = Object.create(null);
    const utf8Overrides = Object.create(null);
    const trimmed = String(line || "").replace(/\0+$/g, "").trim();
    if (!trimmed) return null;
    const parts = trimmed.split("|");
    let count = 0;
    for (const seg of parts) {
      if (!seg) continue;
      const eq = seg.indexOf("=");
      if (eq <= 0) continue;
      const rawKey = seg.slice(0, eq).trim();
      const val = seg.slice(eq + 1);
      if (rawKey.toUpperCase().startsWith("%UTF8%")) {
        utf8Overrides[rawKey.slice(6).trim().toUpperCase()] = val;
      } else {
        props[rawKey.toUpperCase()] = val;
      }
      count++;
    }
    for (const [k, v] of Object.entries(utf8Overrides)) {
      props[k] = v;
    }
    return count > 0 ? props : null;
  }

  function parseLengthPrefixedPipeStream(u8, warnings, streamLabel) {
    const records = [];
    if (!u8 || !u8.length) return records;
    const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let offset = 0;
    let guard = 0;
    while (offset + 4 <= u8.length && guard++ < 500000) {
      const header = view.getUint32(offset, true);
      offset += 4;
      const len = header & 0x00ffffff;
      const flags = header >>> 24;
      if (len === 0) continue;
      if (offset + len > u8.length) {
        warnings.push(`${streamLabel}: truncated block at byte ${offset - 4} (expected ${len} bytes).`);
        break;
      }
      if (flags === 0) {
        const text = decodeBytes(u8.subarray(offset, offset + len));
        const rec = parsePipeRecord(text);
        if (rec) records.push(rec);
      }
      offset += len;
    }
    return records;
  }

  // Deterministic FNV-1a based 128-bit UUID generator so identical Altium files
  // emit identical UUIDs across runs and KiCadDesignDiff sees zero spurious diffs.
  function detUuid(seed) {
    const str = String(seed);
    const h = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      for (let k = 0; k < 4; k++) {
        h[k] = Math.imul(h[k] ^ (c + k * 31), 0x01000193) >>> 0;
      }
    }
    const hex = h.map((n) => n.toString(16).padStart(8, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }

  const fmtNum = (n) => {
    const r = Math.round(Number(n) * 1e6) / 1e6;
    return Object.is(r, -0) || !Number.isFinite(r) ? "0" : String(r);
  };

  const escStr = (s) => `"${String(s ?? "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, "\\n")}"`;

  function convertAltiumOverbar(name) {
    const raw = String(name ?? "");
    if (!raw.includes("\\")) return raw;
    // Altium places a trailing backslash after each overbarred character: R\S\T\ -> ~{RST}
    if (/^(?:[^\\]*?)(?:[A-Za-z0-9#+-]\\)+[^\\]*$/.test(raw)) {
      return raw.replace(/((?:[A-Za-z0-9#+-]\\)+)/g, (seq) => `~{${seq.replace(/\\/g, "")}}`);
    }
    return raw;
  }

  function sanitizeId(raw, fallback = "Part") {
    const clean = String(raw ?? "").trim().replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "");
    return clean || fallback;
  }

  /* ------------------------------------------------------------------------
   * .SchDoc Converter -> KiCad 8 (.kicad_sch) S-Expression
   * ---------------------------------------------------------------------- */
  function dxpCoordMm(rec, xKey, fracKey = `${xKey}_FRAC`) {
    const whole = Number(rec[xKey] || 0);
    const frac = Number(rec[fracKey] || 0);
    if (!Number.isFinite(whole)) return 0;
    return (whole + (Number.isFinite(frac) ? frac / 100000 : 0)) * SCH_DXP_MM;
  }

  function convertSchDoc(bytes, filePath = "schematic.SchDoc", options = {}) {
    const warnings = [];
    const preservePaths = Boolean(options?.preservePaths);
    const virtualPath = preservePaths
      ? String(filePath).replace(/\\/g, "/").replace(/^\/+/, "")
      : toVirtualKiCadPath(filePath, ".kicad_sch", "schematic");
    const u8 = toUint8Array(bytes);

    let allBlocks = [];
    if (hasCfbMagic(u8)) {
      const cfb = readCFB(u8);
      const fh = cfb.get("FileHeader");
      if (!fh) {
        throw new Error(`Altium schematic ${filePath} has no FileHeader stream.`);
      }
      allBlocks = parseLengthPrefixedPipeStream(fh, warnings, "FileHeader");
      const additional = cfb.get("Additional");
      if (additional && additional.length > 4) {
        const extra = parseLengthPrefixedPipeStream(additional, warnings, "Additional");
        // Additional stream records append after FileHeader records
        for (const r of extra) if (r.RECORD !== undefined) allBlocks.push(r);
      }
    } else {
      const text = typeof bytes === "string" ? bytes : decodeBytes(u8);
      for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
        const rec = parsePipeRecord(line);
        if (rec) allBlocks.push(rec);
      }
      if (!allBlocks.length) {
        throw new Error(`Unrecognized or empty Altium schematic: ${filePath}`);
      }
    }

    // Separate HEADER=... preamble from indexed RECORD=... entries so 0-based OWNERINDEX aligns
    const records = [];
    for (const blk of allBlocks) {
      if (blk.HEADER !== undefined && blk.RECORD === undefined) continue;
      if (blk.RECORD !== undefined) records.push(blk);
    }

    // Build parent -> children map via 0-based OWNERINDEX
    const childrenByOwner = new Map();
    records.forEach((rec, idx) => {
      rec._index = idx;
      if (rec.OWNERINDEX !== undefined && rec.OWNERINDEX !== "") {
        const ownerIdx = Number(rec.OWNERINDEX);
        if (Number.isInteger(ownerIdx) && ownerIdx >= 0 && ownerIdx < records.length) {
          if (!childrenByOwner.has(ownerIdx)) childrenByOwner.set(ownerIdx, []);
          childrenByOwner.get(ownerIdx).push(rec);
        }
      }
    });

    const getChildren = (rec) => childrenByOwner.get(rec._index) || [];

    // Compute raw Altium mm bounding box to select fitting standard sheet & Y inversion
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const includePt = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    };

    let sheetRec = null;
    for (const rec of records) {
      const rType = Number(rec.RECORD);
      if (rType === 31 && !sheetRec) {
        sheetRec = rec;
        if (rec.USECUSTOMSHEET === "T" && rec.CUSTOMX && rec.CUSTOMY) {
          includePt(0, 0);
          includePt(Number(rec.CUSTOMX) * SCH_DXP_MM, Number(rec.CUSTOMY) * SCH_DXP_MM);
        }
      } else if (rType === 1 || rType === 17 || rType === 25 || rType === 29 || rType === 22 || rType === 4) {
        includePt(dxpCoordMm(rec, "LOCATION.X"), dxpCoordMm(rec, "LOCATION.Y"));
      } else if (rType === 14 || rType === 37) {
        includePt(dxpCoordMm(rec, "LOCATION.X"), dxpCoordMm(rec, "LOCATION.Y"));
        includePt(dxpCoordMm(rec, "CORNER.X"), dxpCoordMm(rec, "CORNER.Y"));
      } else if (rType === 15) {
        const x = dxpCoordMm(rec, "LOCATION.X");
        const y = dxpCoordMm(rec, "LOCATION.Y");
        includePt(x, y);
        includePt(x + dxpCoordMm(rec, "XSIZE"), y - dxpCoordMm(rec, "YSIZE"));
      } else if (rType === 18) {
        const x = dxpCoordMm(rec, "LOCATION.X");
        const y = dxpCoordMm(rec, "LOCATION.Y");
        includePt(x, y);
        includePt(x + dxpCoordMm(rec, "WIDTH"), y);
      } else if (rType === 27 || rType === 26 || rType === 6) {
        const count = Math.min(10000, Number(rec.LOCATIONCOUNT || 0));
        for (let i = 1; i <= count; i++) {
          includePt(dxpCoordMm(rec, `X${i}`), dxpCoordMm(rec, `Y${i}`));
        }
      }
    }

    if (!Number.isFinite(minX)) {
      minX = 0; minY = 0; maxX = 250; maxY = 180;
    }

    // Shift X/Y by multiples of 2.54 mm grid only if coordinates go negative
    const gridSnap = (v) => Math.ceil(v / 2.54) * 2.54;
    const shiftX = minX < 10 ? gridSnap(15 - minX) : 0;
    const shiftY = minY < 10 ? gridSnap(15 - minY) : 0;
    const neededW = maxX + shiftX + 20;
    const neededH = maxY + shiftY + 20;

    let paperName = "A4";
    let pageW = 297;
    let pageH = 210;
    let matchedPaper = false;
    for (const [pName, w, h] of PAPER_SIZES) {
      if (neededW <= w && neededH <= h) {
        paperName = pName;
        pageW = w;
        pageH = h;
        matchedPaper = true;
        break;
      }
    }
    if (!matchedPaper) {
      paperName = "User";
      pageW = Math.ceil(neededW / 10) * 10;
      pageH = Math.ceil(neededH / 10) * 10;
    }

    const sx = (altMm) => Math.round((altMm + shiftX) * 1e6) / 1e6;
    const sy = (altMm) => Math.round((pageH - (altMm + shiftY)) * 1e6) / 1e6;

    // Pre-collect all wire endpoints & pin tips in Altium mm to snap Port/SheetEntry endpoints accurately
    const wireTouchPoints = new Set();
    const ptKey = (x, y) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    for (const rec of records) {
      const rType = Number(rec.RECORD);
      if (rType === 27) {
        const count = Math.min(10000, Number(rec.LOCATIONCOUNT || 0));
        for (let i = 1; i <= count; i++) {
          wireTouchPoints.add(ptKey(dxpCoordMm(rec, `X${i}`), dxpCoordMm(rec, `Y${i}`)));
        }
      } else if (rType === 2) {
        const px = dxpCoordMm(rec, "LOCATION.X");
        const py = dxpCoordMm(rec, "LOCATION.Y");
        const len = dxpCoordMm(rec, "PINLENGTH");
        const dir = Number(rec.PINCONGLOMERATE || 0) & 0x03;
        const dx = dir === 0 ? len : dir === 2 ? -len : 0;
        const dy = dir === 1 ? len : dir === 3 ? -len : 0;
        wireTouchPoints.add(ptKey(px + dx, py + dy));
      }
    }

    const libSymbols = new Map();
    const bodyForms = [];
    let pwrCounter = 1;

    const pinElecMap = {
      0: "input",
      1: "bidirectional",
      2: "output",
      3: "open_collector",
      4: "passive",
      5: "tri_state",
      6: "open_emitter",
      7: "power_in"
    };

    const ensurePowerLibSymbol = (netName, isGndStyle) => {
      const libId = `power:${netName}`;
      if (libSymbols.has(libId)) return libId;
      const symShort = netName;
      const graphicLines = isGndStyle
        ? [
            `      (polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27) (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27)) (stroke (width 0) (type default)) (fill (type none)))`
          ]
        : [
            `      (polyline (pts (xy -0.762 1.27) (xy 0 2.54) (xy 0.762 1.27)) (stroke (width 0) (type default)) (fill (type none)))`,
            `      (polyline (pts (xy 0 0) (xy 0 2.54)) (stroke (width 0) (type default)) (fill (type none)))`
          ];
      const pinAngle = isGndStyle ? 270 : 90;
      libSymbols.set(libId, [
        `    (symbol ${escStr(libId)}`,
        `      (power)`,
        `      (pin_numbers hide)`,
        `      (pin_names (offset 0) hide)`,
        `      (in_bom no)`,
        `      (on_board no)`,
        `      (symbol ${escStr(`${symShort}_0_1`)}`,
        ...graphicLines,
        `      )`,
        `      (symbol ${escStr(`${symShort}_1_1`)}`,
        `        (pin power_in line (at 0 0 ${pinAngle}) (length 0)`,
        `          (name ${escStr(netName)} (effects (font (size 1.27 1.27))))`,
        `          (number "1" (effects (font (size 1.27 1.27))))`,
        `        )`,
        `      )`,
        `    )`
      ].join("\n"));
      return libId;
    };

    for (const rec of records) {
      const rType = Number(rec.RECORD);

      if (rType === 1) {
        // Component
        const compX = dxpCoordMm(rec, "LOCATION.X");
        const compY = dxpCoordMm(rec, "LOCATION.Y");
        const currentPartId = Number(rec.CURRENTPARTID || 1);
        const displayMode = Number(rec.DISPLAYMODE || 0);
        const kids = getChildren(rec);

        const activeChild = (childRec) => {
          if (childRec.OWNERPARTID !== undefined && childRec.OWNERPARTID !== "") {
            const op = Number(childRec.OWNERPARTID);
            if (op > 0 && currentPartId > 0 && op !== currentPartId) return false;
          }
          if (childRec.OWNERPARTDISPLAYMODE !== undefined && childRec.OWNERPARTDISPLAYMODE !== "") {
            if (Number(childRec.OWNERPARTDISPLAYMODE) !== displayMode) return false;
          }
          return true;
        };

        let reference = "";
        let value = "";
        let comment = "";
        let footprint = "";
        let datasheet = "";
        let description = String(rec.COMPONENTDESCRIPTION || "").trim();
        const extraProps = [];

        const graphicItems = [];
        const pinItems = [];

        for (const ch of kids) {
          const ct = Number(ch.RECORD);
          if (ct === 34) {
            // Designator
            reference = String(ch.TEXT || "").trim();
          } else if (ct === 41) {
            // Parameter
            const pName = String(ch.NAME || "").trim();
            const pText = String(ch.TEXT || "").trim();
            if (!pName || /^comment$/i.test(pName)) {
              if (pText) comment = pText;
            } else if (/^value$/i.test(pName)) {
              if (pText) value = pText;
            } else if (/^(?:datasheet|componentlink\d*url)$/i.test(pName) && !datasheet && /^https?:\/\//i.test(pText)) {
              datasheet = pText;
            } else if (/^description$/i.test(pName) && pText && !description) {
              description = pText;
            } else if (pName && pText && extraProps.length < 32) {
              extraProps.push([pName, pText]);
            }
          } else if (ct === 45) {
            // Footprint / Model
            const mType = String(ch.MODELTYPE || "PCBLIB").toUpperCase();
            if ((mType === "PCBLIB" || !footprint) && ch.MODELNAME) {
              footprint = String(ch.MODELNAME).trim();
            }
          } else if (ct === 14 && activeChild(ch)) {
            // Body Rectangle (relative to component in Y-up library coordinates!)
            const x1 = Math.round((dxpCoordMm(ch, "LOCATION.X") - compX) * 1e6) / 1e6;
            const y1 = Math.round((dxpCoordMm(ch, "LOCATION.Y") - compY) * 1e6) / 1e6;
            const x2 = Math.round((dxpCoordMm(ch, "CORNER.X") - compX) * 1e6) / 1e6;
            const y2 = Math.round((dxpCoordMm(ch, "CORNER.Y") - compY) * 1e6) / 1e6;
            graphicItems.push(
              `        (rectangle (start ${fmtNum(x1)} ${fmtNum(y1)}) (end ${fmtNum(x2)} ${fmtNum(y2)}) (stroke (width 0.254) (type default)) (fill (type background)))`
            );
          } else if ((ct === 6 || ct === 7) && activeChild(ch)) {
            // Polyline / Polygon
            const cnt = Math.min(500, Number(ch.LOCATIONCOUNT || 0));
            if (cnt >= 2) {
              const pts = [];
              for (let i = 1; i <= cnt; i++) {
                const px = Math.round((dxpCoordMm(ch, `X${i}`) - compX) * 1e6) / 1e6;
                const py = Math.round((dxpCoordMm(ch, `Y${i}`) - compY) * 1e6) / 1e6;
                pts.push(`(xy ${fmtNum(px)} ${fmtNum(py)})`);
              }
              if (ct === 7 && pts.length >= 3) pts.push(pts[0]);
              graphicItems.push(
                `        (polyline (pts ${pts.join(" ")}) (stroke (width 0.2032) (type default)) (fill (type ${ct === 7 ? "background" : "none"})))`
              );
            }
          } else if (ct === 13 && activeChild(ch)) {
            // Single Line
            const x1 = Math.round((dxpCoordMm(ch, "LOCATION.X") - compX) * 1e6) / 1e6;
            const y1 = Math.round((dxpCoordMm(ch, "LOCATION.Y") - compY) * 1e6) / 1e6;
            const x2 = Math.round((dxpCoordMm(ch, "CORNER.X") - compX) * 1e6) / 1e6;
            const y2 = Math.round((dxpCoordMm(ch, "CORNER.Y") - compY) * 1e6) / 1e6;
            graphicItems.push(
              `        (polyline (pts (xy ${fmtNum(x1)} ${fmtNum(y1)}) (xy ${fmtNum(x2)} ${fmtNum(y2)})) (stroke (width 0.2032) (type default)) (fill (type none)))`
            );
          } else if ((ct === 12 || ct === 11) && activeChild(ch)) {
            // Arc / Circle
            const cx = Math.round((dxpCoordMm(ch, "LOCATION.X") - compX) * 1e6) / 1e6;
            const cy = Math.round((dxpCoordMm(ch, "LOCATION.Y") - compY) * 1e6) / 1e6;
            const r = Math.round(dxpCoordMm(ch, "RADIUS") * 1e6) / 1e6;
            if (r > 0) {
              if (ct === 11 || (ch.STARTANGLE === undefined && ch.ENDANGLE === undefined)) {
                graphicItems.push(
                  `        (circle (center ${fmtNum(cx)} ${fmtNum(cy)}) (radius ${fmtNum(r)}) (stroke (width 0.2032) (type default)) (fill (type none)))`
                );
              } else {
                const sa = Number(ch.STARTANGLE || 0) * Math.PI / 180;
                const ea = Number(ch.ENDANGLE || 360) * Math.PI / 180;
                let sweep = ea - sa;
                while (sweep <= 0) sweep += Math.PI * 2;
                if (sweep >= Math.PI * 2 - 1e-4) {
                  graphicItems.push(
                    `        (circle (center ${fmtNum(cx)} ${fmtNum(cy)}) (radius ${fmtNum(r)}) (stroke (width 0.2032) (type default)) (fill (type none)))`
                  );
                } else {
                  const ma = sa + sweep / 2;
                  graphicItems.push(
                    `        (arc (start ${fmtNum(cx + r * Math.cos(sa))} ${fmtNum(cy + r * Math.sin(sa))}) (mid ${fmtNum(cx + r * Math.cos(ma))} ${fmtNum(cy + r * Math.sin(ma))}) (end ${fmtNum(cx + r * Math.cos(ea))} ${fmtNum(cy + r * Math.sin(ea))}) (stroke (width 0.2032) (type default)) (fill (type none)))`
                  );
                }
              }
            }
          } else if (ct === 2 && activeChild(ch)) {
            // Pin
            const bodyX = dxpCoordMm(ch, "LOCATION.X") - compX;
            const bodyY = dxpCoordMm(ch, "LOCATION.Y") - compY;
            const rawLen = ch.PINLENGTH !== undefined ? dxpCoordMm(ch, "PINLENGTH") : 5.08;
            const pinLen = Math.max(0, Math.round(rawLen * 1e6) / 1e6);
            const conglom = Number(ch.PINCONGLOMERATE || 0);
            const dir = conglom & 0x03; // 0=0° right, 1=90° up, 2=180° left, 3=270° down
            const hidden = Boolean(conglom & 0x04);
            const outDx = dir === 0 ? pinLen : dir === 2 ? -pinLen : 0;
            const outDy = dir === 1 ? pinLen : dir === 3 ? -pinLen : 0;
            const tipX = Math.round((bodyX + outDx) * 1e6) / 1e6;
            const tipY = Math.round((bodyY + outDy) * 1e6) / 1e6;
            // KiCad pin angle points inward from wire tip toward component body
            const kicadAngle = [180, 270, 0, 90][dir];
            const elec = pinElecMap[Number(ch.ELECTRICAL)] || "passive";
            const pinName = convertAltiumOverbar(String(ch.NAME ?? "").trim()) || "~";
            const pinNum = String(ch.DESIGNATOR ?? "").trim() || String(pinItems.length + 1);
            const hideFlag = hidden ? " hide" : "";

            pinItems.push([
              `        (pin ${elec} line (at ${fmtNum(tipX)} ${fmtNum(tipY)} ${kicadAngle}) (length ${fmtNum(pinLen)})${hideFlag}`,
              `          (name ${escStr(pinName)} (effects (font (size 1.27 1.27))))`,
              `          (number ${escStr(pinNum)} (effects (font (size 1.27 1.27))))`,
              `        )`
            ].join("\n"));
          }
        }

        const libRefRaw = String(rec.LIBREFERENCE || rec.DESIGNITEMID || reference || `Part_${rec._index}`).trim();
        if (!reference) reference = `U?_${rec._index}`;
        const resolvedValue = value || comment || libRefRaw;

        if (!graphicItems.length && pinItems.length) {
          graphicItems.push(
            `        (rectangle (start -2.54 -2.54) (end 2.54 2.54) (stroke (width 0.254) (type default)) (fill (type background)))`
          );
        }

        // Each placed instance in Altium SchDoc carries pre-rotated/mirrored child coords,
        // so give unique geometry a distinct symbol definition ID while sharing identical shapes.
        const geomSig = detUuid(`${libRefRaw}|${graphicItems.join(";")}|${pinItems.join(";")}`).slice(0, 8);
        const symShort = `${sanitizeId(libRefRaw)}_${geomSig}`;
        const libId = `Altium:${symShort}`;
        if (!libSymbols.has(libId)) {
          libSymbols.set(libId, [
            `    (symbol ${escStr(libId)}`,
            `      (in_bom yes)`,
            `      (on_board yes)`,
            `      (symbol ${escStr(`${symShort}_0_1`)}`,
            ...graphicItems,
            `      )`,
            `      (symbol ${escStr(`${symShort}_1_1`)}`,
            ...pinItems,
            `      )`,
            `    )`
          ].join("\n"));
        }

        const placedX = sx(compX);
        const placedY = sy(compY);
        const symUuid = detUuid(`${virtualPath}:comp:${rec._index}:${rec.UNIQUEID || reference}`);

        const desRec = kids.find((k) => Number(k.RECORD) === 34);
        const refX = desRec && desRec["LOCATION.X"] !== undefined ? sx(dxpCoordMm(desRec, "LOCATION.X")) : placedX;
        const refY = desRec && desRec["LOCATION.Y"] !== undefined ? sy(dxpCoordMm(desRec, "LOCATION.Y")) : Math.round((placedY - 3.81) * 1e6) / 1e6;

        const valRec = kids.find((k) => Number(k.RECORD) === 41 && /^(?:value|comment)$/i.test(String(k.NAME || "")));
        const valX = valRec && valRec["LOCATION.X"] !== undefined ? sx(dxpCoordMm(valRec, "LOCATION.X")) : placedX;
        const valY = valRec && valRec["LOCATION.Y"] !== undefined ? sy(dxpCoordMm(valRec, "LOCATION.Y")) : Math.round((placedY + 3.81) * 1e6) / 1e6;

        const propLines = [
          `    (property "Reference" ${escStr(reference)} (at ${fmtNum(refX)} ${fmtNum(refY)} 0) (effects (font (size 1.27 1.27))))`,
          `    (property "Value" ${escStr(resolvedValue)} (at ${fmtNum(valX)} ${fmtNum(valY)} 0) (effects (font (size 1.27 1.27))))`,
          `    (property "Footprint" ${escStr(footprint)} (at ${fmtNum(placedX)} ${fmtNum(placedY)} 0) (effects (font (size 1.27 1.27)) hide))`,
          `    (property "Datasheet" ${escStr(datasheet || "~")} (at ${fmtNum(placedX)} ${fmtNum(placedY)} 0) (effects (font (size 1.27 1.27)) hide))`
        ];
        if (description) {
          propLines.push(`    (property "Description" ${escStr(description)} (at ${fmtNum(placedX)} ${fmtNum(placedY)} 0) (effects (font (size 1.27 1.27)) hide))`);
        }
        for (const [kName, kVal] of extraProps) {
          if (["Reference", "Value", "Footprint", "Datasheet", "Description"].some((r) => r.toLowerCase() === kName.toLowerCase())) continue;
          propLines.push(`    (property ${escStr(kName)} ${escStr(kVal)} (at ${fmtNum(placedX)} ${fmtNum(placedY)} 0) (effects (font (size 1.27 1.27)) hide))`);
        }

        bodyForms.push([
          `  (symbol (lib_id ${escStr(libId)}) (at ${fmtNum(placedX)} ${fmtNum(placedY)} 0) (unit 1)`,
          `    (in_bom yes) (on_board yes)`,
          `    (uuid ${escStr(symUuid)})`,
          ...propLines,
          `  )`
        ].join("\n"));
      } else if (rType === 27 || rType === 26) {
        // Wire (27) or Bus (26)
        const count = Math.min(10000, Number(rec.LOCATIONCOUNT || 0));
        if (count >= 2) {
          const pts = [];
          for (let i = 1; i <= count; i++) {
            pts.push(`(xy ${fmtNum(sx(dxpCoordMm(rec, `X${i}`)))} ${fmtNum(sy(dxpCoordMm(rec, `Y${i}`)))})`);
          }
          const tag = rType === 26 ? "bus" : "wire";
          const uid = detUuid(`${virtualPath}:${tag}:${rec._index}`);
          bodyForms.push(`  (${tag} (pts ${pts.join(" ")}) (stroke (width 0) (type default)) (uuid ${escStr(uid)}))`);
        }
      } else if (rType === 37) {
        // BusEntry
        const x1 = sx(dxpCoordMm(rec, "LOCATION.X"));
        const y1 = sy(dxpCoordMm(rec, "LOCATION.Y"));
        const x2 = sx(dxpCoordMm(rec, "CORNER.X"));
        const y2 = sy(dxpCoordMm(rec, "CORNER.Y"));
        const uid = detUuid(`${virtualPath}:bus_entry:${rec._index}`);
        bodyForms.push(`  (bus_entry (at ${fmtNum(x1)} ${fmtNum(y1)}) (size ${fmtNum(x2 - x1)} ${fmtNum(y2 - y1)}) (stroke (width 0) (type default)) (uuid ${escStr(uid)}))`);
      } else if (rType === 29) {
        // Junction
        const x = sx(dxpCoordMm(rec, "LOCATION.X"));
        const y = sy(dxpCoordMm(rec, "LOCATION.Y"));
        const uid = detUuid(`${virtualPath}:junction:${rec._index}`);
        bodyForms.push(`  (junction (at ${fmtNum(x)} ${fmtNum(y)}) (diameter 0) (color 0 0 0 0) (uuid ${escStr(uid)}))`);
      } else if (rType === 22) {
        // NoERC / NoConnect
        const x = sx(dxpCoordMm(rec, "LOCATION.X"));
        const y = sy(dxpCoordMm(rec, "LOCATION.Y"));
        const uid = detUuid(`${virtualPath}:nc:${rec._index}`);
        bodyForms.push(`  (no_connect (at ${fmtNum(x)} ${fmtNum(y)}) (uuid ${escStr(uid)}))`);
      } else if (rType === 25) {
        // NetLabel
        const netName = convertAltiumOverbar(String(rec.TEXT || "").trim());
        if (netName) {
          const x = sx(dxpCoordMm(rec, "LOCATION.X"));
          const y = sy(dxpCoordMm(rec, "LOCATION.Y"));
          const angle = [0, 90, 180, 270][Number(rec.ORIENTATION || 0) & 3];
          const uid = detUuid(`${virtualPath}:label:${rec._index}:${netName}`);
          bodyForms.push(`  (label ${escStr(netName)} (at ${fmtNum(x)} ${fmtNum(y)} ${angle}) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid ${escStr(uid)}))`);
        }
      } else if (rType === 17) {
        // PowerObject (GND, +3V3, VCC, VBUS, etc.)
        const style = Number(rec.STYLE || 0);
        const rawText = String(rec.TEXT || "").trim();
        const isGndStyle = style === 2 || style === 4 || /^(?:gnd|agnd|dgnd|pgnd|sgnd|vss|0v|com|earth|chassis)$/i.test(rawText);
        const netName = rawText || (isGndStyle ? "GND" : "VCC");
        const libId = ensurePowerLibSymbol(netName, isGndStyle);
        const x = sx(dxpCoordMm(rec, "LOCATION.X"));
        const y = sy(dxpCoordMm(rec, "LOCATION.Y"));
        const pwrRef = `#PWR${String(pwrCounter++).padStart(2, "0")}`;
        const uid = detUuid(`${virtualPath}:pwr:${rec._index}:${netName}`);
        const labelOffsetY = isGndStyle ? Math.round((y + 3.81) * 1e6) / 1e6 : Math.round((y - 3.81) * 1e6) / 1e6;
        bodyForms.push([
          `  (symbol (lib_id ${escStr(libId)}) (at ${fmtNum(x)} ${fmtNum(y)} 0) (unit 1)`,
          `    (in_bom no) (on_board no)`,
          `    (uuid ${escStr(uid)})`,
          `    (property "Reference" ${escStr(pwrRef)} (at ${fmtNum(x)} ${fmtNum(y)} 0) (effects (font (size 1.27 1.27)) hide))`,
          `    (property "Value" ${escStr(netName)} (at ${fmtNum(x)} ${fmtNum(labelOffsetY)} 0) (effects (font (size 1.27 1.27))))`,
          `    (property "Footprint" "" (at ${fmtNum(x)} ${fmtNum(y)} 0) (effects (font (size 1.27 1.27)) hide))`,
          `    (property "Datasheet" "" (at ${fmtNum(x)} ${fmtNum(y)} 0) (effects (font (size 1.27 1.27)) hide))`,
          `  )`
        ].join("\n"));
      } else if (rType === 18) {
        // Port -> hierarchical_label
        const portName = convertAltiumOverbar(String(rec.NAME || rec.TEXT || "").trim());
        if (portName) {
          const lx = dxpCoordMm(rec, "LOCATION.X");
          const ly = dxpCoordMm(rec, "LOCATION.Y");
          const widthMm = dxpCoordMm(rec, "WIDTH");
          const rx = lx + widthMm;
          const touchesRight = widthMm > 0 && wireTouchPoints.has(ptKey(rx, ly)) && !wireTouchPoints.has(ptKey(lx, ly));
          const anchorX = sx(touchesRight ? rx : lx);
          const anchorY = sy(ly);
          const angle = touchesRight ? 0 : 180;
          const ioMap = { 0: "passive", 1: "output", 2: "input", 3: "bidirectional" };
          const shape = ioMap[Number(rec.IOTYPE)] || "bidirectional";
          const uid = detUuid(`${virtualPath}:port:${rec._index}:${portName}`);
          bodyForms.push(`  (hierarchical_label ${escStr(portName)} (shape ${shape}) (at ${fmtNum(anchorX)} ${fmtNum(anchorY)} ${angle}) (effects (font (size 1.27 1.27))) (uuid ${escStr(uid)}))`);
        }
      } else if (rType === 15) {
        // SheetSymbol + child SheetName (32), SheetFileName (33), SheetEntry (16)
        const rawLeft = dxpCoordMm(rec, "LOCATION.X");
        const rawTop = dxpCoordMm(rec, "LOCATION.Y");
        const wMm = Math.max(5.08, dxpCoordMm(rec, "XSIZE") || 25.4);
        const hMm = Math.max(5.08, dxpCoordMm(rec, "YSIZE") || 20.32);
        const topX = sx(rawLeft);
        const topY = sy(rawTop);

        const kids = getChildren(rec);
        const nameRec = kids.find((k) => Number(k.RECORD) === 32);
        const fileRec = kids.find((k) => Number(k.RECORD) === 33);
        const sheetName = String(nameRec?.TEXT || rec.SHEETNAME || `Sheet_${rec._index}`).trim();
        const rawSheetFile = String(fileRec?.TEXT || rec.FILENAME || `${sheetName}.SchDoc`).trim();
        const targetKicadFile = preservePaths
          ? rawSheetFile.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "")
          : toVirtualKiCadPath(rawSheetFile, ".kicad_sch", sheetName);
        const sheetUuid = detUuid(`${virtualPath}:sheet:${rec._index}:${sheetName}`);

        const pinLines = [];
        for (const entry of kids.filter((k) => Number(k.RECORD) === 16)) {
          const eName = convertAltiumOverbar(String(entry.NAME || "").trim());
          if (!eName) continue;
          const side = Number(entry.SIDE || 0); // 0=Left, 1=Right, 2=Top, 3=Bottom
          const rawDist = Number(entry.DISTANCEFROMTOP || 0) + Number(entry.DISTANCEFROMTOP_FRAC1 || 0) / 100000;
          // Altium binary stores DISTANCEFROMTOP in 100-mil (2.54mm) increments; check wire touch for 0.254mm DXP fallback
          const dist254 = rawDist * 2.54;
          const dist0254 = rawDist * 0.254;
          const maxSpan = side <= 1 ? hMm : wMm;
          let distMm = dist254 <= maxSpan + 0.01 ? dist254 : dist0254;
          if (side === 0 && wireTouchPoints.has(ptKey(rawLeft, rawTop - dist0254)) && !wireTouchPoints.has(ptKey(rawLeft, rawTop - dist254))) {
            distMm = dist0254;
          } else if (side === 1 && wireTouchPoints.has(ptKey(rawLeft + wMm, rawTop - dist0254)) && !wireTouchPoints.has(ptKey(rawLeft + wMm, rawTop - dist254))) {
            distMm = dist0254;
          }
          let px = topX;
          let py = topY;
          let pAngle = 180;
          if (side === 0) { px = topX; py = topY + distMm; pAngle = 180; }
          else if (side === 1) { px = topX + wMm; py = topY + distMm; pAngle = 0; }
          else if (side === 2) { px = topX + distMm; py = topY; pAngle = 90; }
          else { px = topX + distMm; py = topY + hMm; pAngle = 270; }

          const ioMap = { 0: "passive", 1: "output", 2: "input", 3: "bidirectional" };
          const dirShape = ioMap[Number(entry.IOTYPE)] || "bidirectional";
          const pinUuid = detUuid(`${sheetUuid}:pin:${entry._index}:${eName}`);
          pinLines.push(`    (pin ${escStr(eName)} ${dirShape} (at ${fmtNum(px)} ${fmtNum(py)} ${pAngle}) (effects (font (size 1.27 1.27))) (uuid ${escStr(pinUuid)}))`);
        }

        bodyForms.push([
          `  (sheet (at ${fmtNum(topX)} ${fmtNum(topY)}) (size ${fmtNum(wMm)} ${fmtNum(hMm)})`,
          `    (stroke (width 0.1524) (type solid))`,
          `    (fill (color 0 0 0 0.0000))`,
          `    (uuid ${escStr(sheetUuid)})`,
          `    (property "Sheetname" ${escStr(sheetName)} (at ${fmtNum(topX)} ${fmtNum(topY - 1.27)} 0) (effects (font (size 1.27 1.27)) (justify left bottom)))`,
          `    (property "Sheetfile" ${escStr(targetKicadFile)} (at ${fmtNum(topX)} ${fmtNum(topY + hMm + 1.9)} 0) (effects (font (size 1.27 1.27)) (justify left top)))`,
          ...pinLines,
          `  )`
        ].join("\n"));
      } else if ((rType === 4 || rType === 28) && (!rec.OWNERINDEX || Number(rec.OWNERINDEX) === 0)) {
        // Sheet-level Text / Note
        const txt = String(rec.TEXT || "").trim();
        if (txt) {
          const x = sx(dxpCoordMm(rec, "LOCATION.X"));
          const y = sy(dxpCoordMm(rec, "LOCATION.Y"));
          const uid = detUuid(`${virtualPath}:text:${rec._index}`);
          bodyForms.push(`  (text ${escStr(txt)} (at ${fmtNum(x)} ${fmtNum(y)} 0) (effects (font (size 1.27 1.27)) (justify left bottom)) (uuid ${escStr(uid)}))`);
        }
      }
    }

    const rootUuid = detUuid(`altium-sch:${virtualPath}`);
    const paperExpr = paperName === "User"
      ? `(paper "User" ${fmtNum(pageW)} ${fmtNum(pageH)})`
      : `(paper ${escStr(paperName)})`;

    const title = String(sheetRec?.TITLE || virtualPath.split("/").pop().replace(/\.(?:kicad_sch|schdoc)$/i, "")).trim();
    const content = [
      `(kicad_sch`,
      `  (version 20231120)`,
      `  (generator "kicad-online-altium-experimental")`,
      `  (uuid ${escStr(rootUuid)})`,
      `  ${paperExpr}`,
      `  (title_block`,
      `    (title ${escStr(title)})`,
      `    (comment 1 "Experimental Altium .SchDoc browser conversion")`,
      `  )`,
      `  (lib_symbols`,
      ...[...libSymbols.values()],
      `  )`,
      ...bodyForms,
      `)`
    ].join("\n") + "\n";

    return {
      path: virtualPath,
      content,
      experimental: true,
      sourceFormat: "altium-schdoc",
      warnings
    };
  }

  /* ------------------------------------------------------------------------
   * .PcbDoc Converter -> KiCad 8 (.kicad_pcb) S-Expression
   * ---------------------------------------------------------------------- */
  function parsePcbCoordMm(raw) {
    if (typeof raw === "number") return raw * PCB_INTERNAL_MM;
    const s = String(raw ?? "").trim();
    if (!s) return 0;
    const m = /^([-+]?\d+(?:\.\d+)?)\s*(mil|mm|in|inch|deg)?$/i.exec(s);
    if (!m) return 0;
    const v = Number(m[1]);
    if (!Number.isFinite(v)) return 0;
    const unit = (m[2] || "").toLowerCase();
    if (unit === "mm") return v;
    if (unit === "mil") return v * 0.0254;
    if (unit === "in" || unit === "inch") return v * 25.4;
    if (unit === "deg") return v;
    return v * PCB_INTERNAL_MM;
  }

  function mapAltiumPcbLayer(layerIdOrName, isComponentOwned = false) {
    if (typeof layerIdOrName === "string" && !/^\d+$/.test(layerIdOrName.trim())) {
      const u = layerIdOrName.trim().toUpperCase().replace(/[\s_-]+/g, "");
      if (u === "TOP" || u === "TOPLAYER") return "F.Cu";
      if (u === "BOTTOM" || u === "BOTTOMLAYER") return "B.Cu";
      const midMatch = /^(?:MID|MIDLAYER|INTERNALPLANE|PLANE|SIGNAL)(\d+)$/.exec(u);
      if (midMatch) {
        const idx = Math.max(1, Math.min(30, Number(midMatch[1])));
        return `In${idx}.Cu`;
      }
      if (u === "TOPOVERLAY" || u === "TOPSILK") return "F.SilkS";
      if (u === "BOTTOMOVERLAY" || u === "BOTTOMSILK") return "B.SilkS";
      if (u === "TOPPASTE") return "F.Paste";
      if (u === "BOTTOMPASTE") return "B.Paste";
      if (u === "TOPSOLDER" || u === "TOPMASK") return "F.Mask";
      if (u === "BOTTOMSOLDER" || u === "BOTTOMMASK") return "B.Mask";
      if (u === "MULTILAYER") return "*.Cu";
      if (u === "KEEPOUT" || u === "KEEPOUTLAYER" || u === "MECHANICAL1") {
        return isComponentOwned ? "F.CrtYd" : "Edge.Cuts";
      }
      if (/^MECHANICAL\d+$/.test(u)) return isComponentOwned ? "F.Fab" : "Edge.Cuts";
      return "F.SilkS";
    }

    const id = Number(layerIdOrName);
    if (id === 1) return "F.Cu";
    if (id === 32) return "B.Cu";
    if (id >= 2 && id <= 31) return `In${id - 1}.Cu`;
    if (id >= 39 && id <= 54) return `In${Math.min(30, id - 38)}.Cu`; // Internal planes 1..16
    if (id === 33) return "F.SilkS";
    if (id === 34) return "B.SilkS";
    if (id === 35) return "F.Paste";
    if (id === 36) return "B.Paste";
    if (id === 37) return "F.Mask";
    if (id === 38) return "B.Mask";
    if (id === 56 || id === 57) return isComponentOwned ? "F.CrtYd" : "Edge.Cuts";
    if (id >= 58 && id <= 72) return isComponentOwned ? "F.Fab" : "F.CrtYd";
    if (id === 74) return "*.Cu";
    return "F.Cu";
  }

  function readCommonPcbHeader(view, base) {
    const layer = view.getUint8(base);
    const flags = view.getUint16(base + 1, true);
    const netIdx = view.getUint16(base + 3, true);
    const polyIdx = view.getUint16(base + 5, true);
    const compIdx = view.getUint16(base + 7, true);
    return { layer, flags, netIdx, polyIdx, compIdx };
  }

  function decodePascalOrCString(u8) {
    if (!u8 || !u8.length) return "";
    if (u8.length >= 2 && u8[0] === u8.length - 1) {
      return decodeBytes(u8.subarray(1));
    }
    if (u8[0] < u8.length && u8[0] > 0 && u8[1] >= 0x20 && u8[1] < 0x7f && u8[u8[0] + 1] === 0) {
      return decodeBytes(u8.subarray(1, 1 + u8[0]));
    }
    return decodeBytes(u8);
  }

  function convertPcbDoc(bytes, filePath = "board.PcbDoc", options = {}) {
    const warnings = [];
    const preservePaths = Boolean(options?.preservePaths);
    const virtualPath = preservePaths
      ? String(filePath).replace(/\\/g, "/").replace(/^\/+/, "")
      : toVirtualKiCadPath(filePath, ".kicad_pcb", "board");
    const u8 = toUint8Array(bytes);

    const nets = []; // index -> netName (KiCad code = index + 1)
    const netNameToCode = new Map();
    const ensureNet = (name) => {
      const clean = String(name ?? "").trim();
      if (!clean) return 0;
      if (netNameToCode.has(clean)) return netNameToCode.get(clean);
      nets.push(clean);
      const code = nets.length;
      netNameToCode.set(clean, code);
      return code;
    };

    const components = []; // 0-based compIdx -> { ref, value, pattern, xMm, yMm, rotDeg, bottom, pads: [], graphics: [] }
    const tracks = [];
    const arcs = [];
    const vias = [];
    const standalonePads = [];
    const texts = [];
    const fills = [];
    const zones = [];
    const boardOutlineSegments = [];
    const innerLayersUsed = new Set();

    const noteLayer = (layerName) => {
      const m = /^In(\d+)\.Cu$/.exec(layerName);
      if (m) innerLayersUsed.add(Number(m[1]));
    };

    if (hasCfbMagic(u8)) {
      const cfb = readCFB(u8);

      // 1. Nets6/Data
      const netsStream = cfb.get("Nets6/Data");
      if (netsStream) {
        const netRecs = parseLengthPrefixedPipeStream(netsStream, warnings, "Nets6/Data");
        for (const nr of netRecs) {
          const name = String(nr.NAME ?? "").trim();
          nets.push(name || `Net_${nets.length + 1}`);
          netNameToCode.set(nets[nets.length - 1], nets.length);
        }
      }

      // 2. Board6/Data (board outline vertices VX0/VY0..)
      const boardStream = cfb.get("Board6/Data");
      if (boardStream) {
        const boardRecs = parseLengthPrefixedPipeStream(boardStream, warnings, "Board6/Data");
        for (const br of boardRecs) {
          const verts = [];
          for (let i = 0; i < 4096; i++) {
            const vx = br[`VX${i}`] ?? br[`X${i}`];
            const vy = br[`VY${i}`] ?? br[`Y${i}`];
            if (vx === undefined || vy === undefined) break;
            verts.push({ x: parsePcbCoordMm(vx), y: parsePcbCoordMm(vy) });
          }
          if (verts.length >= 3) {
            for (let i = 0; i < verts.length; i++) {
              const a = verts[i];
              const b = verts[(i + 1) % verts.length];
              if (Math.hypot(b.x - a.x, b.y - a.y) > 1e-6) {
                boardOutlineSegments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
              }
            }
          }
        }
      }

      // 3. Components6/Data
      const compStream = cfb.get("Components6/Data");
      if (compStream) {
        const compRecs = parseLengthPrefixedPipeStream(compStream, warnings, "Components6/Data");
        compRecs.forEach((cr, idx) => {
          const layerStr = mapAltiumPcbLayer(cr.LAYER || "TOP", false);
          const bottom = layerStr === "B.Cu";
          components.push({
            index: idx,
            ref: String(cr.SOURCEDESIGNATOR || cr.DESIGNATOR || cr.NAME || `U${idx + 1}`).trim(),
            value: String(cr.COMMENT || cr.VALUE || cr.PATTERN || "").trim(),
            pattern: String(cr.PATTERN || "Footprint").trim(),
            description: String(cr.SOURCEDESCRIPTION || cr.DESCRIPTION || "").trim(),
            xMm: parsePcbCoordMm(cr.X || 0),
            yMm: parsePcbCoordMm(cr.Y || 0),
            rotDeg: Number(parsePcbCoordMm(cr.ROTATION || 0)) || 0,
            bottom,
            pads: [],
            graphics: []
          });
        });
      }

      // 4. Polygons6/Data
      const polyStream = cfb.get("Polygons6/Data");
      if (polyStream) {
        const polyRecs = parseLengthPrefixedPipeStream(polyStream, warnings, "Polygons6/Data");
        for (const pr of polyRecs) {
          const netIdx = pr.NET !== undefined ? Number(pr.NET) : -1;
          const netCode = netIdx >= 0 && netIdx < nets.length ? netIdx + 1 : 0;
          const layer = mapAltiumPcbLayer(pr.LAYER || "TOP", false);
          noteLayer(layer);
          const pts = [];
          for (let i = 0; i < 8192; i++) {
            const vx = pr[`VX${i}`];
            const vy = pr[`VY${i}`];
            if (vx === undefined || vy === undefined) break;
            pts.push({ x: parsePcbCoordMm(vx), y: parsePcbCoordMm(vy) });
          }
          if (pts.length >= 3 && layer.endsWith(".Cu")) {
            zones.push({ netCode, layer, pts });
          }
        }
      }

      // 5. Tracks6/Data
      const tracksStream = cfb.get("Tracks6/Data");
      if (tracksStream && tracksStream.length > 0) {
        const view = new DataView(tracksStream.buffer, tracksStream.byteOffset, tracksStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= tracksStream.length && guard++ < 1000000) {
          const recType = view.getUint8(off);
          const blockLen = view.getUint32(off + 1, true);
          off += 5;
          if (blockLen < 33 || off + blockLen > tracksStream.length) {
            warnings.push(`Tracks6/Data: skipped unrecognized or truncated record (type ${recType}, len ${blockLen}).`);
            if (off + blockLen <= tracksStream.length && blockLen > 0) { off += blockLen; continue; }
            break;
          }
          const hdr = readCommonPcbHeader(view, off);
          const x1 = view.getInt32(off + 13, true) * PCB_INTERNAL_MM;
          const y1 = view.getInt32(off + 17, true) * PCB_INTERNAL_MM;
          const x2 = view.getInt32(off + 21, true) * PCB_INTERNAL_MM;
          const y2 = view.getInt32(off + 25, true) * PCB_INTERNAL_MM;
          const width = Math.max(0.05, view.getInt32(off + 29, true) * PCB_INTERNAL_MM);
          const inComp = hdr.compIdx !== 0xffff && hdr.compIdx < components.length;
          const layer = mapAltiumPcbLayer(hdr.layer, inComp);
          noteLayer(layer);
          const netCode = hdr.netIdx !== 0xffff && hdr.netIdx < nets.length ? hdr.netIdx + 1 : 0;

          if (inComp && !layer.endsWith(".Cu")) {
            components[hdr.compIdx].graphics.push({ kind: "line", x1, y1, x2, y2, width, layer });
          } else {
            tracks.push({ x1, y1, x2, y2, width, layer, netCode });
          }
          off += blockLen;
        }
      }

      // 6. Arcs6/Data
      const arcsStream = cfb.get("Arcs6/Data");
      if (arcsStream && arcsStream.length > 0) {
        const view = new DataView(arcsStream.buffer, arcsStream.byteOffset, arcsStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= arcsStream.length && guard++ < 500000) {
          const recType = view.getUint8(off);
          const blockLen = view.getUint32(off + 1, true);
          off += 5;
          if (blockLen < 45 || off + blockLen > arcsStream.length) {
            warnings.push(`Arcs6/Data: skipped unrecognized or truncated record (type ${recType}, len ${blockLen}).`);
            if (off + blockLen <= arcsStream.length && blockLen > 0) { off += blockLen; continue; }
            break;
          }
          const hdr = readCommonPcbHeader(view, off);
          const cx = view.getInt32(off + 13, true) * PCB_INTERNAL_MM;
          const cy = view.getInt32(off + 17, true) * PCB_INTERNAL_MM;
          const radius = Math.abs(view.getInt32(off + 21, true) * PCB_INTERNAL_MM);
          const startDeg = view.getFloat64(off + 25, true);
          const endDeg = view.getFloat64(off + 33, true);
          const width = Math.max(0.05, view.getInt32(off + 41, true) * PCB_INTERNAL_MM);
          const inComp = hdr.compIdx !== 0xffff && hdr.compIdx < components.length;
          const layer = mapAltiumPcbLayer(hdr.layer, inComp);
          noteLayer(layer);
          const netCode = hdr.netIdx !== 0xffff && hdr.netIdx < nets.length ? hdr.netIdx + 1 : 0;

          if (radius > 1e-6 && Number.isFinite(startDeg) && Number.isFinite(endDeg)) {
            const item = { cx, cy, radius, startDeg, endDeg, width, layer, netCode };
            if (inComp && !layer.endsWith(".Cu")) components[hdr.compIdx].graphics.push({ kind: "arc", ...item });
            else arcs.push(item);
          }
          off += blockLen;
        }
      }

      // 7. Vias6/Data
      const viasStream = cfb.get("Vias6/Data");
      if (viasStream && viasStream.length > 0) {
        const view = new DataView(viasStream.buffer, viasStream.byteOffset, viasStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= viasStream.length && guard++ < 500000) {
          const recType = view.getUint8(off);
          const blockLen = view.getUint32(off + 1, true);
          off += 5;
          if (blockLen < 29 || off + blockLen > viasStream.length) {
            warnings.push(`Vias6/Data: skipped unrecognized or truncated record (type ${recType}, len ${blockLen}).`);
            if (off + blockLen <= viasStream.length && blockLen > 0) { off += blockLen; continue; }
            break;
          }
          const hdr = readCommonPcbHeader(view, off);
          const x = view.getInt32(off + 13, true) * PCB_INTERNAL_MM;
          const y = view.getInt32(off + 17, true) * PCB_INTERNAL_MM;
          const size = Math.max(0.15, view.getInt32(off + 21, true) * PCB_INTERNAL_MM);
          const drill = Math.max(0.05, view.getInt32(off + 25, true) * PCB_INTERNAL_MM);
          const fromLayer = blockLen >= 31 ? mapAltiumPcbLayer(view.getUint8(off + 29), false) : "F.Cu";
          const toLayer = blockLen >= 31 ? mapAltiumPcbLayer(view.getUint8(off + 30), false) : "B.Cu";
          noteLayer(fromLayer);
          noteLayer(toLayer);
          const netCode = hdr.netIdx !== 0xffff && hdr.netIdx < nets.length ? hdr.netIdx + 1 : 0;
          vias.push({
            x,
            y,
            size,
            drill: Math.min(drill, size * 0.9),
            fromLayer: fromLayer.endsWith(".Cu") ? fromLayer : "F.Cu",
            toLayer: toLayer.endsWith(".Cu") ? toLayer : "B.Cu",
            netCode
          });
          off += blockLen;
        }
      }

      // 8. Pads6/Data (supports both 4-subblock and 6-subblock Altium AD6+ binary layouts)
      const padsStream = cfb.get("Pads6/Data");
      if (padsStream && padsStream.length > 0) {
        const view = new DataView(padsStream.buffer, padsStream.byteOffset, padsStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= padsStream.length && guard++ < 500000) {
          const recType = view.getUint8(off);
          if (recType !== 2) {
            warnings.push(`Pads6/Data: unexpected record marker ${recType} at offset ${off}; stopping pad scan.`);
            break;
          }
          off += 1;
          const readSub = () => {
            if (off + 4 > padsStream.length) return null;
            const len = view.getUint32(off, true);
            if (len > 65536 || off + 4 + len > padsStream.length) return null;
            const sub = padsStream.subarray(off + 4, off + 4 + len);
            off += 4 + len;
            return sub;
          };

          const b0 = readSub(); // padName string
          const b1 = readSub(); // unknown 1
          const b2 = readSub(); // unknown 2
          const b3 = readSub(); // either main struct (4-subblock) or short tag (6-subblock AD6+)
          if (!b0 || !b1 || !b2 || !b3) {
            warnings.push(`Pads6/Data: truncated pad sub-blocks near offset ${off}.`);
            break;
          }

          let mainBuf = b3;
          if (b3.length < 60) {
            const b4 = readSub();
            const b5 = readSub();
            if (!b4 || b4.length < 60 || !b5) {
              warnings.push(`Pads6/Data: unsupported pad struct length (${b3.length}/${b4?.length ?? -1}).`);
              break;
            }
            mainBuf = b4;
          } else if (off + 4 <= padsStream.length && padsStream[off] !== 2) {
            // Optional trailing corner-radius / stack table sub-block when next byte isn't record marker 2
            const peekLen = view.getUint32(off, true);
            if ((peekLen === 0 || peekLen === 596 || peekLen === 628) && off + 4 + peekLen <= padsStream.length &&
                (off + 4 + peekLen === padsStream.length || padsStream[off + 4 + peekLen] === 2)) {
              off += 4 + peekLen;
            }
          }

          const mv = new DataView(mainBuf.buffer, mainBuf.byteOffset, mainBuf.byteLength);
          const hdr = readCommonPcbHeader(mv, 0);
          const x = mv.getInt32(13, true) * PCB_INTERNAL_MM;
          const y = mv.getInt32(17, true) * PCB_INTERNAL_MM;
          const sizeXTop = Math.abs(mv.getInt32(21, true) * PCB_INTERNAL_MM);
          const sizeYTop = Math.abs(mv.getInt32(25, true) * PCB_INTERNAL_MM);
          const sizeXBot = Math.abs(mv.getInt32(37, true) * PCB_INTERNAL_MM);
          const sizeYBot = Math.abs(mv.getInt32(41, true) * PCB_INTERNAL_MM);
          const holeSize = Math.max(0, mv.getInt32(45, true) * PCB_INTERNAL_MM);
          const shapeTop = mv.getUint8(49);
          const shapeBot = mv.getUint8(51);
          const rotation = mv.getFloat64(52, true);
          const isPlated = mainBuf.length >= 61 ? mv.getUint8(60) !== 0 : true;

          const padName = decodePascalOrCString(b0).trim() || "1";
          const layer = mapAltiumPcbLayer(hdr.layer, false);
          const isBottom = layer === "B.Cu";
          const sxMm = Math.max(0.08, (isBottom && sizeXBot > 0 ? sizeXBot : sizeXTop) || sizeXBot || 0.5);
          const syMm = Math.max(0.08, (isBottom && sizeYBot > 0 ? sizeYBot : sizeYTop) || sizeYBot || 0.5);
          const shapeCode = isBottom && shapeBot ? shapeBot : shapeTop;
          const shape = shapeCode === 1
            ? (Math.abs(sxMm - syMm) < 1e-4 ? "circle" : "oval")
            : shapeCode === 3 || shapeCode === 9
              ? "roundrect"
              : "rect";
          const padType = holeSize > 0 || layer === "*.Cu"
            ? (isPlated ? "thru_hole" : "np_thru_hole")
            : "smd";
          const netCode = hdr.netIdx !== 0xffff && hdr.netIdx < nets.length ? hdr.netIdx + 1 : 0;

          const padItem = {
            name: padName,
            padType,
            shape,
            x,
            y,
            sizeX: sxMm,
            sizeY: syMm,
            drill: holeSize,
            rotDeg: Number.isFinite(rotation) ? rotation : 0,
            layer,
            netCode
          };

          if (hdr.compIdx !== 0xffff && hdr.compIdx < components.length) {
            components[hdr.compIdx].pads.push(padItem);
          } else {
            standalonePads.push(padItem);
          }
        }
      }

      // 9. Fills6/Data
      const fillsStream = cfb.get("Fills6/Data");
      if (fillsStream && fillsStream.length > 0) {
        const view = new DataView(fillsStream.buffer, fillsStream.byteOffset, fillsStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= fillsStream.length && guard++ < 200000) {
          const recType = view.getUint8(off);
          const blockLen = view.getUint32(off + 1, true);
          off += 5;
          if (blockLen < 29 || off + blockLen > fillsStream.length) {
            warnings.push(`Fills6/Data: skipped unrecognized or truncated record (type ${recType}, len ${blockLen}).`);
            if (off + blockLen <= fillsStream.length && blockLen > 0) { off += blockLen; continue; }
            break;
          }
          const hdr = readCommonPcbHeader(view, off);
          const x1 = view.getInt32(off + 13, true) * PCB_INTERNAL_MM;
          const y1 = view.getInt32(off + 17, true) * PCB_INTERNAL_MM;
          const x2 = view.getInt32(off + 21, true) * PCB_INTERNAL_MM;
          const y2 = view.getInt32(off + 25, true) * PCB_INTERNAL_MM;
          const inComp = hdr.compIdx !== 0xffff && hdr.compIdx < components.length;
          const layer = mapAltiumPcbLayer(hdr.layer, inComp);
          noteLayer(layer);
          fills.push({ x1, y1, x2, y2, layer });
          off += blockLen;
        }
      }

      // 10. Texts6/Data
      const textsStream = cfb.get("Texts6/Data");
      if (textsStream && textsStream.length > 0) {
        const view = new DataView(textsStream.buffer, textsStream.byteOffset, textsStream.byteLength);
        let off = 0;
        let guard = 0;
        while (off + 5 <= textsStream.length && guard++ < 200000) {
          const recType = view.getUint8(off);
          const blockLen = view.getUint32(off + 1, true);
          off += 5;
          if (blockLen < 25 || off + blockLen > textsStream.length) {
            warnings.push(`Texts6/Data: skipped unrecognized or truncated record (type ${recType}, len ${blockLen}).`);
            break;
          }
          const hdr = readCommonPcbHeader(view, off);
          const x = view.getInt32(off + 13, true) * PCB_INTERNAL_MM;
          const y = view.getInt32(off + 17, true) * PCB_INTERNAL_MM;
          const height = Math.max(0.5, Math.abs(view.getInt32(off + 21, true) * PCB_INTERNAL_MM));
          const rot = blockLen >= 35 ? view.getFloat64(off + 27, true) : 0;
          off += blockLen;

          let textValue = "";
          if (off + 4 <= textsStream.length) {
            const strBlockLen = view.getUint32(off, true);
            if (strBlockLen <= 4096 && off + 4 + strBlockLen <= textsStream.length) {
              textValue = decodePascalOrCString(textsStream.subarray(off + 4, off + 4 + strBlockLen)).trim();
              off += 4 + strBlockLen;
            }
          }
          if (textValue && !/^\.Designator$|^\.Comment$/i.test(textValue)) {
            const layer = mapAltiumPcbLayer(hdr.layer, false);
            texts.push({ text: textValue, x, y, height, rotDeg: Number.isFinite(rot) ? rot : 0, layer });
          }
        }
      }
    } else {
      // Plain-text ASCII Protel / Altium .PcbDoc (|RECORD=Board|..., |RECORD=Track|..., etc.)
      const text = typeof bytes === "string" ? bytes : decodeBytes(u8);
      const recs = [];
      for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
        const rec = parsePipeRecord(line);
        if (rec && rec.RECORD) recs.push(rec);
      }
      if (!recs.length) {
        throw new Error(`Unrecognized or empty Altium PCB document: ${filePath}`);
      }

      for (const r of recs) {
        const kind = String(r.RECORD || "").trim().toUpperCase();
        if (kind === "NET") {
          ensureNet(r.NAME || r.ID);
        }
      }
      for (const r of recs) {
        const kind = String(r.RECORD || "").trim().toUpperCase();
        if (kind === "BOARD") {
          const verts = [];
          for (let i = 0; i < 4096; i++) {
            const vx = r[`VX${i}`] ?? r[`X${i}`];
            const vy = r[`VY${i}`] ?? r[`Y${i}`];
            if (vx === undefined || vy === undefined) break;
            verts.push({ x: parsePcbCoordMm(vx), y: parsePcbCoordMm(vy) });
          }
          if (verts.length >= 3) {
            for (let i = 0; i < verts.length; i++) {
              const a = verts[i], b = verts[(i + 1) % verts.length];
              boardOutlineSegments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
            }
          }
        } else if (kind === "COMPONENT") {
          const layer = mapAltiumPcbLayer(r.LAYER || "TOP", false);
          components.push({
            index: components.length,
            id: r.ID,
            ref: String(r.SOURCEDESIGNATOR || r.DESIGNATOR || r.NAME || `U${components.length + 1}`).trim(),
            value: String(r.COMMENT || r.VALUE || r.PATTERN || "").trim(),
            pattern: String(r.PATTERN || "Footprint").trim(),
            description: String(r.SOURCEDESCRIPTION || r.DESCRIPTION || "").trim(),
            xMm: parsePcbCoordMm(r.X || 0),
            yMm: parsePcbCoordMm(r.Y || 0),
            rotDeg: Number(parsePcbCoordMm(r.ROTATION || 0)) || 0,
            bottom: layer === "B.Cu",
            pads: [],
            graphics: []
          });
        }
      }

      for (const r of recs) {
        const kind = String(r.RECORD || "").trim().toUpperCase();
        const compIdx = r.COMPONENT !== undefined && r.COMPONENT !== "-1" ? Number(r.COMPONENT) : -1;
        const inComp = Number.isInteger(compIdx) && compIdx >= 0 && compIdx < components.length;
        const netCode = r.NET !== undefined ? (/^\d+$/.test(String(r.NET)) ? (Number(r.NET) < nets.length ? Number(r.NET) + 1 : 0) : ensureNet(r.NET)) : 0;

        if (kind === "TRACK") {
          const layer = mapAltiumPcbLayer(r.LAYER || "TOP", inComp);
          noteLayer(layer);
          const item = {
            x1: parsePcbCoordMm(r.X1),
            y1: parsePcbCoordMm(r.Y1),
            x2: parsePcbCoordMm(r.X2),
            y2: parsePcbCoordMm(r.Y2),
            width: Math.max(0.05, parsePcbCoordMm(r.WIDTH || "10mil")),
            layer,
            netCode
          };
          if (inComp && !layer.endsWith(".Cu")) components[compIdx].graphics.push({ kind: "line", ...item });
          else tracks.push(item);
        } else if (kind === "VIA") {
          const fromL = mapAltiumPcbLayer(r.STARTLAYER || "TOP", false);
          const toL = mapAltiumPcbLayer(r.ENDLAYER || "BOTTOM", false);
          noteLayer(fromL); noteLayer(toL);
          const size = Math.max(0.2, parsePcbCoordMm(r.DIAMETER || "24mil"));
          const drill = Math.max(0.1, parsePcbCoordMm(r.HOLESIZE || "12mil"));
          vias.push({
            x: parsePcbCoordMm(r.X),
            y: parsePcbCoordMm(r.Y),
            size,
            drill: Math.min(drill, size * 0.9),
            fromLayer: fromL.endsWith(".Cu") ? fromL : "F.Cu",
            toLayer: toL.endsWith(".Cu") ? toL : "B.Cu",
            netCode
          });
        } else if (kind === "PAD") {
          const layer = mapAltiumPcbLayer(r.LAYER || "MULTILAYER", false);
          const hole = Math.max(0, parsePcbCoordMm(r.HOLESIZE || 0));
          const sxMm = Math.max(0.1, parsePcbCoordMm(r.XSIZE || r.SIZEX || "40mil"));
          const syMm = Math.max(0.1, parsePcbCoordMm(r.YSIZE || r.SIZEY || "40mil"));
          const shRaw = String(r.SHAPE || "RECTANGULAR").toUpperCase();
          const shape = shRaw.startsWith("ROUND") && shRaw !== "ROUNDEDRECTANGLE"
            ? (Math.abs(sxMm - syMm) < 1e-4 ? "circle" : "oval")
            : shRaw === "ROUNDEDRECTANGLE" || shRaw === "OCTAGONAL"
              ? "roundrect"
              : "rect";
          const padItem = {
            name: String(r.NAME || "1").trim(),
            padType: hole > 0 || layer === "*.Cu" ? (r.PLATED === "FALSE" ? "np_thru_hole" : "thru_hole") : "smd",
            shape,
            x: parsePcbCoordMm(r.X),
            y: parsePcbCoordMm(r.Y),
            sizeX: sxMm,
            sizeY: syMm,
            drill: hole,
            rotDeg: Number(parsePcbCoordMm(r.ROTATION || 0)) || 0,
            layer,
            netCode
          };
          if (inComp) components[compIdx].pads.push(padItem);
          else standalonePads.push(padItem);
        } else if (kind === "ARC") {
          const layer = mapAltiumPcbLayer(r.LAYER || "TOP", inComp);
          noteLayer(layer);
          const radius = Math.abs(parsePcbCoordMm(r.RADIUS || "20mil"));
          if (radius > 1e-6) {
            const item = {
              cx: parsePcbCoordMm(r.LOCATION?.X ?? r.X),
              cy: parsePcbCoordMm(r.LOCATION?.Y ?? r.Y),
              radius,
              startDeg: Number(parsePcbCoordMm(r.STARTANGLE || 0)),
              endDeg: Number(parsePcbCoordMm(r.ENDANGLE || 180)),
              width: Math.max(0.05, parsePcbCoordMm(r.WIDTH || "8mil")),
              layer,
              netCode
            };
            if (inComp && !layer.endsWith(".Cu")) components[compIdx].graphics.push({ kind: "arc", ...item });
            else arcs.push(item);
          }
        } else if (kind === "TEXT") {
          const txt = String(r.TEXT || "").trim();
          if (txt && !/^\.Designator$|^\.Comment$/i.test(txt)) {
            texts.push({
              text: txt,
              x: parsePcbCoordMm(r.X),
              y: parsePcbCoordMm(r.Y),
              height: Math.max(0.6, parsePcbCoordMm(r.HEIGHT || "40mil")),
              rotDeg: Number(parsePcbCoordMm(r.ROTATION || 0)) || 0,
              layer: mapAltiumPcbLayer(r.LAYER || "TOPOVERLAY", false)
            });
          }
        }
      }
    }

    // Compute board bounding box in Altium mm to place cleanly & right-side-up on KiCad sheet
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const includeBBox = (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    };

    for (const s of boardOutlineSegments) { includeBBox(s.x1, s.y1); includeBBox(s.x2, s.y2); }
    for (const c of components) {
      includeBBox(c.xMm, c.yMm);
      for (const p of c.pads) includeBBox(p.x, p.y);
    }
    for (const p of standalonePads) includeBBox(p.x, p.y);
    for (const t of tracks) { includeBBox(t.x1, t.y1); includeBBox(t.x2, t.y2); }
    for (const v of vias) includeBBox(v.x, v.y);
    for (const a of arcs) { includeBBox(a.cx - a.radius, a.cy - a.radius); includeBBox(a.cx + a.radius, a.cy + a.radius); }
    for (const z of zones) for (const pt of z.pts) includeBBox(pt.x, pt.y);

    if (!Number.isFinite(minX)) {
      minX = 0; minY = 0; maxX = 100; maxY = 80;
    }

    const boardW = Math.max(10, maxX - minX);
    const boardH = Math.max(10, maxY - minY);
    let paperName = "A4";
    let pageW = 297, pageH = 210;
    let matched = false;
    for (const [pName, w, h] of PAPER_SIZES) {
      if (boardW + 40 <= w && boardH + 40 <= h) {
        paperName = pName;
        pageW = w;
        pageH = h;
        matched = true;
        break;
      }
    }
    if (!matched) {
      paperName = "User";
      pageW = Math.ceil((boardW + 40) / 10) * 10;
      pageH = Math.ceil((boardH + 40) / 10) * 10;
    }

    const marginX = Math.max(20, Math.round((pageW - boardW) / 2));
    const marginY = Math.max(20, Math.round((pageH - boardH) / 2));
    const bx = (altX) => Math.round((altX - minX + marginX) * 1e6) / 1e6;
    // Invert Y around maxY so board is right-side-up in KiCad's top-down Y coordinate system
    const by = (altY) => Math.round((maxY - altY + marginY) * 1e6) / 1e6;

    // Emit Layers Table
    const sortedInner = [...innerLayersUsed].sort((a, b) => a - b);
    const layerLines = [
      `  (layers`,
      `    (0 "F.Cu" signal)`,
      ...sortedInner.map((n) => `    (${n} "In${n}.Cu" signal)`),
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
      `    (49 "F.Fab" user)`,
      `  )`
    ];

    const netLines = [
      `  (net 0 "")`,
      ...nets.map((n, idx) => `  (net ${idx + 1} ${escStr(n)})`)
    ];

    const netDecl = (netCode) => (netCode > 0 && netCode <= nets.length ? ` (net ${netCode} ${escStr(nets[netCode - 1])})` : "");
    const pcbItems = [];

    const arcPoints = (a) => {
      const sa = a.startDeg * Math.PI / 180;
      const ea = a.endDeg * Math.PI / 180;
      let sweep = ea - sa;
      while (sweep <= 0) sweep += Math.PI * 2;
      const ma = sa + sweep / 2;
      return {
        start: { x: bx(a.cx + a.radius * Math.cos(sa)), y: by(a.cy + a.radius * Math.sin(sa)) },
        mid: { x: bx(a.cx + a.radius * Math.cos(ma)), y: by(a.cy + a.radius * Math.sin(ma)) },
        end: { x: bx(a.cx + a.radius * Math.cos(ea)), y: by(a.cy + a.radius * Math.sin(ea)) },
        fullCircle: sweep >= Math.PI * 2 - 1e-4
      };
    };

    const emitPadLine = (pad, toLocal, seedPrefix) => {
      const loc = toLocal(bx(pad.x), by(pad.y));
      // Altium CCW angle in Y-up corresponds to KiCad board pad angle directly
      const padRot = ((pad.rotDeg % 360) + 360) % 360;
      let layersExpr;
      if (pad.padType === "thru_hole" || pad.padType === "np_thru_hole" || pad.layer === "*.Cu") {
        layersExpr = `(layers "*.Cu" "*.Mask")`;
      } else if (pad.layer === "B.Cu") {
        layersExpr = `(layers "B.Cu" "B.Paste" "B.Mask")`;
      } else {
        layersExpr = `(layers "F.Cu" "F.Paste" "F.Mask")`;
      }
      const drillExpr = pad.drill > 0 ? ` (drill ${fmtNum(pad.drill)})` : "";
      const rrExpr = pad.shape === "roundrect" ? ` (roundrect_rratio 0.25)` : "";
      const pUuid = detUuid(`${seedPrefix}:pad:${pad.name}:${fmtNum(pad.x)},${fmtNum(pad.y)}`);
      return `    (pad ${escStr(pad.name)} ${pad.padType} ${pad.shape} (at ${fmtNum(loc.x)} ${fmtNum(loc.y)}${padRot ? ` ${fmtNum(padRot)}` : ""}) (size ${fmtNum(pad.sizeX)} ${fmtNum(pad.sizeY)})${drillExpr} ${layersExpr}${rrExpr}${netDecl(pad.netCode)} (uuid ${escStr(pUuid)}))`;
    };

    // Emit Footprints from Components6
    components.forEach((comp, idx) => {
      const fpX = bx(comp.xMm);
      const fpY = by(comp.yMm);
      const fpRot = ((comp.rotDeg % 360) + 360) % 360;
      const rad = fpRot * Math.PI / 180;
      const c = Math.cos(rad), s = Math.sin(rad);
      // Exact inverse of KiCadPCBRenderer.transformed(origin, fpRot):
      // boardX = origin.x + lx*c + ly*s, boardY = origin.y - lx*s + ly*c
      const toLocal = (worldX, worldY) => {
        const dx = worldX - fpX;
        const dy = worldY - fpY;
        return {
          x: Math.round((dx * c - dy * s) * 1e6) / 1e6,
          y: Math.round((dx * s + dy * c) * 1e6) / 1e6
        };
      };

      const fpLayer = comp.bottom ? "B.Cu" : "F.Cu";
      const silkLayer = comp.bottom ? "B.SilkS" : "F.SilkS";
      const fabLayer = comp.bottom ? "B.Fab" : "F.Fab";
      const fpLib = `Altium:${sanitizeId(comp.pattern, "Footprint")}`;
      const fpUuid = detUuid(`${virtualPath}:fp:${idx}:${comp.ref}`);

      const subLines = [
        `  (footprint ${escStr(fpLib)}`,
        `    (layer ${escStr(fpLayer)})`,
        `    (uuid ${escStr(fpUuid)})`,
        `    (at ${fmtNum(fpX)} ${fmtNum(fpY)}${fpRot ? ` ${fmtNum(fpRot)}` : ""})`,
        `    (property "Reference" ${escStr(comp.ref)} (at 0 -2 0) (layer ${escStr(silkLayer)}) (uuid ${escStr(detUuid(`${fpUuid}:ref`))}) (effects (font (size 1 1) (thickness 0.15))))`,
        `    (property "Value" ${escStr(comp.value || comp.pattern)} (at 0 2 0) (layer ${escStr(fabLayer)}) (uuid ${escStr(detUuid(`${fpUuid}:val`))}) (effects (font (size 1 1) (thickness 0.15))))`,
        `    (property "Footprint" ${escStr(fpLib)} (at 0 0 0) (layer ${escStr(fabLayer)}) (hide yes) (uuid ${escStr(detUuid(`${fpUuid}:fprop`))}) (effects (font (size 1 1) (thickness 0.15))))`
      ];
      if (comp.description) {
        subLines.push(`    (property "Description" ${escStr(comp.description)} (at 0 0 0) (layer ${escStr(fabLayer)}) (hide yes) (uuid ${escStr(detUuid(`${fpUuid}:desc`))}) (effects (font (size 1 1) (thickness 0.15))))`);
      }

      comp.graphics.forEach((g, gIdx) => {
        const gUuid = detUuid(`${fpUuid}:g:${gIdx}`);
        if (g.kind === "line") {
          const p1 = toLocal(bx(g.x1), by(g.y1));
          const p2 = toLocal(bx(g.x2), by(g.y2));
          subLines.push(`    (fp_line (start ${fmtNum(p1.x)} ${fmtNum(p1.y)}) (end ${fmtNum(p2.x)} ${fmtNum(p2.y)}) (stroke (width ${fmtNum(g.width)}) (type solid)) (layer ${escStr(g.layer)}) (uuid ${escStr(gUuid)}))`);
        } else if (g.kind === "arc") {
          const ap = arcPoints(g);
          if (ap.fullCircle) {
            const center = toLocal(bx(g.cx), by(g.cy));
            const edge = toLocal(bx(g.cx + g.radius), by(g.cy));
            subLines.push(`    (fp_circle (center ${fmtNum(center.x)} ${fmtNum(center.y)}) (end ${fmtNum(edge.x)} ${fmtNum(edge.y)}) (stroke (width ${fmtNum(g.width)}) (type solid)) (fill none) (layer ${escStr(g.layer)}) (uuid ${escStr(gUuid)}))`);
          } else {
            const sPt = toLocal(ap.start.x, ap.start.y);
            const mPt = toLocal(ap.mid.x, ap.mid.y);
            const ePt = toLocal(ap.end.x, ap.end.y);
            subLines.push(`    (fp_arc (start ${fmtNum(sPt.x)} ${fmtNum(sPt.y)}) (mid ${fmtNum(mPt.x)} ${fmtNum(mPt.y)}) (end ${fmtNum(ePt.x)} ${fmtNum(ePt.y)}) (stroke (width ${fmtNum(g.width)}) (type solid)) (layer ${escStr(g.layer)}) (uuid ${escStr(gUuid)}))`);
          }
        }
      });

      for (const pad of comp.pads) {
        subLines.push(emitPadLine(pad, toLocal, fpUuid));
      }

      subLines.push(`  )`);
      pcbItems.push(subLines.join("\n"));
    });

    // Emit Free / Mounting Pads as standalone footprints
    standalonePads.forEach((pad, idx) => {
      const px = bx(pad.x), py = by(pad.y);
      const fpUuid = detUuid(`${virtualPath}:freepad:${idx}`);
      const ref = `PAD${idx + 1}`;
      pcbItems.push([
        `  (footprint "Altium:FreePad"`,
        `    (layer ${escStr(pad.layer === "B.Cu" ? "B.Cu" : "F.Cu")})`,
        `    (uuid ${escStr(fpUuid)})`,
        `    (at ${fmtNum(px)} ${fmtNum(py)})`,
        `    (attr exclude_from_bom)`,
        `    (property "Reference" ${escStr(ref)} (at 0 0 0) (layer "F.Fab") (hide yes) (uuid ${escStr(detUuid(`${fpUuid}:ref`))}) (effects (font (size 1 1))))`,
        `    (property "Value" "Pad" (at 0 0 0) (layer "F.Fab") (hide yes) (uuid ${escStr(detUuid(`${fpUuid}:val`))}) (effects (font (size 1 1))))`,
        emitPadLine(pad, (wx, wy) => ({ x: wx - px, y: wy - py }), fpUuid),
        `  )`
      ].join("\n"));
    });

    // Emit Board Outline from Board6/Data (avoiding duplicate Edge.Cuts if tracks already define them)
    boardOutlineSegments.forEach((seg, idx) => {
      const uid = detUuid(`${virtualPath}:outline:${idx}`);
      pcbItems.push(`  (gr_line (start ${fmtNum(bx(seg.x1))} ${fmtNum(by(seg.y1))}) (end ${fmtNum(bx(seg.x2))} ${fmtNum(by(seg.y2))}) (stroke (width 0.15) (type solid)) (layer "Edge.Cuts") (uuid ${escStr(uid)}))`);
    });

    // Emit Copper Segments & Graphic Lines
    tracks.forEach((t, idx) => {
      const uid = detUuid(`${virtualPath}:trk:${idx}`);
      if (t.layer.endsWith(".Cu")) {
        pcbItems.push(`  (segment (start ${fmtNum(bx(t.x1))} ${fmtNum(by(t.y1))}) (end ${fmtNum(bx(t.x2))} ${fmtNum(by(t.y2))}) (width ${fmtNum(t.width)}) (layer ${escStr(t.layer)})${netDecl(t.netCode)} (uuid ${escStr(uid)}))`);
      } else {
        pcbItems.push(`  (gr_line (start ${fmtNum(bx(t.x1))} ${fmtNum(by(t.y1))}) (end ${fmtNum(bx(t.x2))} ${fmtNum(by(t.y2))}) (stroke (width ${fmtNum(t.width)}) (type solid)) (layer ${escStr(t.layer)}) (uuid ${escStr(uid)}))`);
      }
    });

    // Emit Copper Arcs & Graphic Arcs
    arcs.forEach((a, idx) => {
      const uid = detUuid(`${virtualPath}:arc:${idx}`);
      const ap = arcPoints(a);
      if (ap.fullCircle) {
        pcbItems.push(`  (gr_circle (center ${fmtNum(bx(a.cx))} ${fmtNum(by(a.cy))}) (end ${fmtNum(bx(a.cx + a.radius))} ${fmtNum(by(a.cy))}) (stroke (width ${fmtNum(a.width)}) (type solid)) (fill none) (layer ${escStr(a.layer)}) (uuid ${escStr(uid)}))`);
      } else if (a.layer.endsWith(".Cu") && a.netCode > 0) {
        pcbItems.push(`  (arc (start ${fmtNum(ap.start.x)} ${fmtNum(ap.start.y)}) (mid ${fmtNum(ap.mid.x)} ${fmtNum(ap.mid.y)}) (end ${fmtNum(ap.end.x)} ${fmtNum(ap.end.y)}) (width ${fmtNum(a.width)}) (layer ${escStr(a.layer)})${netDecl(a.netCode)} (uuid ${escStr(uid)}))`);
      } else {
        pcbItems.push(`  (gr_arc (start ${fmtNum(ap.start.x)} ${fmtNum(ap.start.y)}) (mid ${fmtNum(ap.mid.x)} ${fmtNum(ap.mid.y)}) (end ${fmtNum(ap.end.x)} ${fmtNum(ap.end.y)}) (stroke (width ${fmtNum(a.width)}) (type solid)) (layer ${escStr(a.layer)}) (uuid ${escStr(uid)}))`);
      }
    });

    // Emit Vias
    vias.forEach((v, idx) => {
      const uid = detUuid(`${virtualPath}:via:${idx}`);
      pcbItems.push(`  (via (at ${fmtNum(bx(v.x))} ${fmtNum(by(v.y))}) (size ${fmtNum(v.size)}) (drill ${fmtNum(v.drill)}) (layers ${escStr(v.fromLayer)} ${escStr(v.toLayer)})${netDecl(v.netCode)} (uuid ${escStr(uid)}))`);
    });

    // Emit Fills
    fills.forEach((f, idx) => {
      const uid = detUuid(`${virtualPath}:fill:${idx}`);
      pcbItems.push(`  (gr_rect (start ${fmtNum(bx(f.x1))} ${fmtNum(by(f.y1))}) (end ${fmtNum(bx(f.x2))} ${fmtNum(by(f.y2))}) (stroke (width 0.05) (type solid)) (fill solid) (layer ${escStr(f.layer)}) (uuid ${escStr(uid)}))`);
    });

    // Emit Texts
    texts.forEach((t, idx) => {
      const uid = detUuid(`${virtualPath}:txt:${idx}`);
      pcbItems.push(`  (gr_text ${escStr(t.text)} (at ${fmtNum(bx(t.x))} ${fmtNum(by(t.y))}${t.rotDeg ? ` ${fmtNum(t.rotDeg)}` : ""}) (layer ${escStr(t.layer)}) (uuid ${escStr(uid)}) (effects (font (size ${fmtNum(t.height)} ${fmtNum(t.height)}) (thickness ${fmtNum(Math.max(0.1, t.height * 0.15))}))))`);
    });

    // Emit Polygon Zones
    zones.forEach((z, idx) => {
      const uid = detUuid(`${virtualPath}:zone:${idx}`);
      const netName = z.netCode > 0 ? nets[z.netCode - 1] : "";
      const xyList = z.pts.map((pt) => `(xy ${fmtNum(bx(pt.x))} ${fmtNum(by(pt.y))})`).join(" ");
      pcbItems.push([
        `  (zone (net ${z.netCode}) (net_name ${escStr(netName)}) (layer ${escStr(z.layer)}) (uuid ${escStr(uid)})`,
        `    (polygon (pts ${xyList}))`,
        `    (filled_polygon (layer ${escStr(z.layer)}) (pts ${xyList}))`,
        `  )`
      ].join("\n"));
    });

    const paperExpr = paperName === "User"
      ? `(paper "User" ${fmtNum(pageW)} ${fmtNum(pageH)})`
      : `(paper ${escStr(paperName)})`;
    const title = virtualPath.split("/").pop().replace(/\.(?:kicad_pcb|pcbdoc)$/i, "");

    const content = [
      `(kicad_pcb`,
      `  (version 20240108)`,
      `  (generator "kicad-online-altium-experimental")`,
      `  (general (thickness 1.6))`,
      `  ${paperExpr}`,
      `  (title_block`,
      `    (title ${escStr(title)})`,
      `    (comment 1 "Experimental Altium .PcbDoc browser conversion")`,
      `  )`,
      ...layerLines,
      `  (setup (pad_to_mask_clearance 0))`,
      ...netLines,
      ...pcbItems,
      `)`
    ].join("\n") + "\n";

    return {
      path: virtualPath,
      content,
      experimental: true,
      sourceFormat: "altium-pcbdoc",
      warnings
    };
  }

  const api = {
    isAltiumPath,
    isAltiumProject,
    isAltiumSchematic,
    isAltiumBoard,
    readCFB,
    parsePrjPcb,
    convertSchDoc,
    convertPcbDoc
  };

  root.KiCadAltiumImporter = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis === "object" ? globalThis : this);
