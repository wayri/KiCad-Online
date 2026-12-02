const test = require("node:test");
const assert = require("node:assert/strict");

const Altium = require("../altium-importer.js");
const KiCadDesignDiff = require("../design-diff.js");
const KiCadDesignModel = require("../design-model.js");
const KiCadSchematicRenderer = require("../schematic-renderer.js");
const KiCadPCBRenderer = require("../pcb-renderer.js");
const KiCadNetModel = require("../net-model.js");
const KiCadPairedReview = require("../paired-review.js");
const KiCadPowerTree = require("../power-tree.js");

/* --------------------------------------------------------------------------
 * Pure-JS OLE2 CFB Test Fixture Builder (supports v3 512B & v4 4096B,
 * MiniStream < 4096B, Regular FAT >= 4096B, and 1-level Sub-Storages)
 * ------------------------------------------------------------------------ */
function buildTestCFB(streamEntries, { version = 3 } = {}) {
  const sectorShift = version === 4 ? 12 : 9;
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 64;
  const miniCutoff = 4096;
  const ENDOFCHAIN = 0xfffffffe;
  const FREESECT = 0xffffffff;
  const FATSECT = 0xfffffffd;

  // Group streams into root children and 1-level storages (e.g. "Board6/Data")
  const storages = new Map(); // storageName -> [{ name, data }]
  const rootStreams = [];
  for (const [rawPath, rawData] of Object.entries(streamEntries)) {
    const data = rawData instanceof Uint8Array ? rawData : new TextEncoder().encode(String(rawData));
    const parts = rawPath.split("/");
    if (parts.length === 2) {
      if (!storages.has(parts[0])) storages.set(parts[0], []);
      storages.get(parts[0]).push({ name: parts[1], data });
    } else {
      rootStreams.push({ name: parts[0], data });
    }
  }

  const sectors = [];
  const fat = [];
  const allocChain = (bytes) => {
    if (!bytes.length) return ENDOFCHAIN;
    const count = Math.ceil(bytes.length / sectorSize);
    const start = sectors.length;
    for (let i = 0; i < count; i++) {
      const buf = new Uint8Array(sectorSize);
      const slice = bytes.subarray(i * sectorSize, (i + 1) * sectorSize);
      buf.set(slice);
      sectors.push(buf);
      fat.push(i + 1 < count ? start + i + 1 : ENDOFCHAIN);
    }
    return start;
  };

  // Build MiniStream & MiniFAT for small streams (< 4096B), regular chains for >= 4096B
  const miniChunks = [];
  const miniFat = [];
  const placeStream = (data) => {
    if (data.length === 0) return { sectStart: ENDOFCHAIN, size: 0 };
    if (data.length < miniCutoff) {
      const mCount = Math.ceil(data.length / miniSectorSize);
      const mStart = miniFat.length;
      for (let i = 0; i < mCount; i++) {
        const mb = new Uint8Array(miniSectorSize);
        mb.set(data.subarray(i * miniSectorSize, (i + 1) * miniSectorSize));
        miniChunks.push(mb);
        miniFat.push(i + 1 < mCount ? mStart + i + 1 : ENDOFCHAIN);
      }
      return { sectStart: mStart, size: data.length };
    }
    return { sectStart: allocChain(data), size: data.length };
  };

  // Directory entries: 0 = Root Entry
  const dirEntries = [{ name: "Root Entry", mse: 5, left: FREESECT, right: FREESECT, child: FREESECT, sectStart: ENDOFCHAIN, size: 0 }];

  const buildBalancedSiblings = (items) => {
    if (!items.length) return FREESECT;
    const buildRange = (lo, hi) => {
      if (lo > hi) return FREESECT;
      const mid = (lo + hi) >>> 1;
      const node = items[mid];
      node.left = buildRange(lo, mid - 1);
      node.right = buildRange(mid + 1, hi);
      return node.dirIdx;
    };
    return buildRange(0, items.length - 1);
  };

  const topLevelNodes = [];
  for (const s of rootStreams) {
    const placed = placeStream(s.data);
    const dirIdx = dirEntries.length;
    const node = { name: s.name, mse: 2, left: FREESECT, right: FREESECT, child: FREESECT, ...placed, dirIdx };
    dirEntries.push(node);
    topLevelNodes.push(node);
  }
  for (const [storageName, children] of storages.entries()) {
    const storageIdx = dirEntries.length;
    const storageNode = { name: storageName, mse: 1, left: FREESECT, right: FREESECT, child: FREESECT, sectStart: 0, size: 0, dirIdx: storageIdx };
    dirEntries.push(storageNode);
    topLevelNodes.push(storageNode);

    const childNodes = [];
    for (const ch of children) {
      const placed = placeStream(ch.data);
      const cIdx = dirEntries.length;
      const cNode = { name: ch.name, mse: 2, left: FREESECT, right: FREESECT, child: FREESECT, ...placed, dirIdx: cIdx };
      dirEntries.push(cNode);
      childNodes.push(cNode);
    }
    storageNode.child = buildBalancedSiblings(childNodes);
  }
  dirEntries[0].child = buildBalancedSiblings(topLevelNodes);

  // Allocate MiniStream (Root Entry data) & MiniFAT
  const miniStreamBytes = new Uint8Array(miniChunks.length * miniSectorSize);
  miniChunks.forEach((ch, idx) => miniStreamBytes.set(ch, idx * miniSectorSize));
  dirEntries[0].sectStart = allocChain(miniStreamBytes);
  dirEntries[0].size = miniStreamBytes.length;

  let sectMiniFatStart = ENDOFCHAIN;
  let csectMiniFat = 0;
  if (miniFat.length > 0) {
    const mfBytes = new Uint8Array(miniFat.length * 4);
    const mfv = new DataView(mfBytes.buffer);
    miniFat.forEach((v, i) => mfv.setUint32(i * 4, v, true));
    sectMiniFatStart = allocChain(mfBytes);
    csectMiniFat = Math.ceil(mfBytes.length / sectorSize);
  }

  // Serialize Directory Stream
  const entriesPerDirSector = sectorSize / 128;
  const paddedDirCount = Math.ceil(dirEntries.length / entriesPerDirSector) * entriesPerDirSector;
  const dirBytes = new Uint8Array(paddedDirCount * 128);
  const dv = new DataView(dirBytes.buffer);
  for (let i = 0; i < paddedDirCount; i++) {
    const base = i * 128;
    dv.setUint32(base + 68, FREESECT, true);
    dv.setUint32(base + 72, FREESECT, true);
    dv.setUint32(base + 76, FREESECT, true);
    if (i >= dirEntries.length) continue;
    const e = dirEntries[i];
    for (let c = 0; c < e.name.length; c++) {
      dv.setUint16(base + c * 2, e.name.charCodeAt(c), true);
    }
    dv.setUint16(base + 64, (e.name.length + 1) * 2, true);
    dirBytes[base + 66] = e.mse;
    dirBytes[base + 67] = 1; // black
    dv.setUint32(base + 68, e.left, true);
    dv.setUint32(base + 72, e.right, true);
    dv.setUint32(base + 76, e.child, true);
    dv.setUint32(base + 116, e.sectStart, true);
    dv.setUint32(base + 120, e.size >>> 0, true);
  }
  const sectDirStart = allocChain(dirBytes);
  const csectDir = version === 4 ? Math.ceil(dirBytes.length / sectorSize) : 0;

  // Allocate FAT sectors
  const intsPerSector = sectorSize / 4;
  let csectFat = Math.ceil((fat.length + 4) / intsPerSector);
  while (Math.ceil((fat.length + csectFat) / intsPerSector) > csectFat) csectFat++;
  const fatSectorIndices = [];
  for (let i = 0; i < csectFat; i++) {
    const sIdx = sectors.length;
    fatSectorIndices.push(sIdx);
    sectors.push(new Uint8Array(sectorSize));
    fat.push(FATSECT);
  }
  for (let i = 0; i < csectFat; i++) {
    const fv = new DataView(sectors[fatSectorIndices[i]].buffer);
    for (let j = 0; j < intsPerSector; j++) {
      const idx = i * intsPerSector + j;
      fv.setUint32(j * 4, idx < fat.length ? fat[idx] : FREESECT, true);
    }
  }

  // Assemble Header (sectorSize bytes) + all sectors
  const out = new Uint8Array((sectors.length + 1) * sectorSize);
  out.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  const hv = new DataView(out.buffer);
  hv.setUint16(24, 0x003e, true);
  hv.setUint16(26, version, true);
  hv.setUint16(28, 0xfffe, true);
  hv.setUint16(30, sectorShift, true);
  hv.setUint16(32, 6, true);
  hv.setUint32(40, csectDir, true);
  hv.setUint32(44, csectFat, true);
  hv.setUint32(48, sectDirStart, true);
  hv.setUint32(56, miniCutoff, true);
  hv.setUint32(60, sectMiniFatStart, true);
  hv.setUint32(64, csectMiniFat, true);
  hv.setUint32(68, ENDOFCHAIN, true);
  hv.setUint32(72, 0, true);
  for (let i = 0; i < 109; i++) {
    hv.setUint32(76 + i * 4, i < fatSectorIndices.length ? fatSectorIndices[i] : FREESECT, true);
  }
  sectors.forEach((sec, idx) => out.set(sec, (idx + 1) * sectorSize));
  return out;
}

function encodePipeBlocks(lines) {
  const enc = new TextEncoder();
  const payloads = lines.map((l) => {
    const raw = enc.encode(l);
    const nul = new Uint8Array(raw.length + 1);
    nul.set(raw);
    return nul;
  });
  const total = payloads.reduce((s, p) => s + 4 + p.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let off = 0;
  for (const p of payloads) {
    view.setUint32(off, p.length & 0x00ffffff, true);
    out.set(p, off + 4);
    off += 4 + p.length;
  }
  return out;
}

function writeCommonHdr(view, off, { layer = 1, flags = 0, netIdx = 0xffff, polyIdx = 0xffff, compIdx = 0xffff } = {}) {
  view.setUint8(off, layer);
  view.setUint16(off + 1, flags, true);
  view.setUint16(off + 3, netIdx, true);
  view.setUint16(off + 5, polyIdx, true);
  view.setUint16(off + 7, compIdx, true);
  view.setUint32(off + 9, 0, true);
}

const mil = (m) => Math.round(m * 10000);

function buildTrackRecord({ layer = 1, netIdx = 0xffff, compIdx = 0xffff, x1, y1, x2, y2, width }) {
  const buf = new Uint8Array(5 + 36);
  const v = new DataView(buf.buffer);
  v.setUint8(0, 4);
  v.setUint32(1, 36, true);
  writeCommonHdr(v, 5, { layer, netIdx, compIdx });
  v.setInt32(5 + 13, x1, true);
  v.setInt32(5 + 17, y1, true);
  v.setInt32(5 + 21, x2, true);
  v.setInt32(5 + 25, y2, true);
  v.setInt32(5 + 29, width, true);
  return buf;
}

function buildViaRecord({ netIdx = 0xffff, x, y, diameter, holeSize, fromLayer = 1, toLayer = 32 }) {
  const buf = new Uint8Array(5 + 32);
  const v = new DataView(buf.buffer);
  v.setUint8(0, 3);
  v.setUint32(1, 32, true);
  writeCommonHdr(v, 5, { layer: 74, netIdx });
  v.setInt32(5 + 13, x, true);
  v.setInt32(5 + 17, y, true);
  v.setInt32(5 + 21, diameter, true);
  v.setInt32(5 + 25, holeSize, true);
  v.setUint8(5 + 29, fromLayer);
  v.setUint8(5 + 30, toLayer);
  return buf;
}

function buildArcRecord({ layer = 1, netIdx = 0xffff, compIdx = 0xffff, cx, cy, radius, startDeg, endDeg, width }) {
  const buf = new Uint8Array(5 + 45);
  const v = new DataView(buf.buffer);
  v.setUint8(0, 1);
  v.setUint32(1, 45, true);
  writeCommonHdr(v, 5, { layer, netIdx, compIdx });
  v.setInt32(5 + 13, cx, true);
  v.setInt32(5 + 17, cy, true);
  v.setInt32(5 + 21, radius, true);
  v.setFloat64(5 + 25, startDeg, true);
  v.setFloat64(5 + 33, endDeg, true);
  v.setInt32(5 + 41, width, true);
  return buf;
}

function buildPadRecord({ padName, layer = 1, netIdx = 0xffff, compIdx = 0xffff, x, y, sizeX, sizeY, holeSize = 0, shape = 2, rotation = 0 }) {
  const nameBytes = new TextEncoder().encode(padName);
  const b0 = new Uint8Array(1 + nameBytes.length);
  b0[0] = nameBytes.length;
  b0.set(nameBytes, 1);
  const b1 = new Uint8Array([0]);
  const b2 = new Uint8Array([0]);
  const main = new Uint8Array(64);
  const mv = new DataView(main.buffer);
  writeCommonHdr(mv, 0, { layer, netIdx, compIdx });
  mv.setInt32(13, x, true);
  mv.setInt32(17, y, true);
  mv.setInt32(21, sizeX, true);
  mv.setInt32(25, sizeY, true);
  mv.setInt32(29, sizeX, true);
  mv.setInt32(33, sizeY, true);
  mv.setInt32(37, sizeX, true);
  mv.setInt32(41, sizeY, true);
  mv.setInt32(45, holeSize, true);
  mv.setUint8(49, shape);
  mv.setUint8(50, shape);
  mv.setUint8(51, shape);
  mv.setFloat64(52, rotation, true);
  mv.setUint8(60, 1);

  const subs = [b0, b1, b2, main];
  const total = 1 + subs.reduce((s, b) => s + 4 + b.length, 0);
  const out = new Uint8Array(total);
  const ov = new DataView(out.buffer);
  out[0] = 2;
  let off = 1;
  for (const sub of subs) {
    ov.setUint32(off, sub.length, true);
    out.set(sub, off + 4);
    off += 4 + sub.length;
  }
  return out;
}

function concatU8(arrays) {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const a of arrays) { out.set(a, pos); pos += a.length; }
  return out;
}

test("Altium path helpers and .PrjPcb INI parser normalize Windows relative paths", () => {
  assert.equal(Altium.isAltiumPath("Hardware\\Power.SchDoc"), true);
  assert.equal(Altium.isAltiumPath("Main.PcbDoc"), true);
  assert.equal(Altium.isAltiumPath("Controller.PrjPcb"), true);
  assert.equal(Altium.isAltiumPath("board.kicad_pcb"), false);

  assert.equal(Altium.isAltiumProject("Controller.prjpCB"), true);
  assert.equal(Altium.isAltiumSchematic("Sheets/MCU.schdoc"), true);
  assert.equal(Altium.isAltiumBoard("Layout/Board.pcbdoc"), true);

  const prjText = [
    "[Design]",
    "Version=1.0",
    "[Document1]",
    "DocumentPath=Sheets\\Top.SchDoc",
    "[Document2]",
    "DocumentPath=..\\Shared\\Power.SchDoc",
    "[Document3]",
    "DocumentPath=.\\PCB\\Controller.PcbDoc",
    "[Document4]",
    "DocumentPath=Notes\\Readme.txt"
  ].join("\r\n");

  const parsed = Altium.parsePrjPcb(prjText, "hw/main/Controller.PrjPcb");
  assert.equal(parsed.name, "Controller");
  assert.deepEqual(parsed.schematics, ["hw/main/Sheets/Top.SchDoc", "hw/Shared/Power.SchDoc"]);
  assert.deepEqual(parsed.boards, ["hw/main/PCB/Controller.PcbDoc"]);
  assert.equal(parsed.documents.length, 4);
});

test("readCFB decodes v3 MiniStream, large regular FAT streams, v4 4096-byte sectors, and guards corrupt FAT cycles", () => {
  const smallPayload = new TextEncoder().encode("MiniStream Test Payload");
  const largePayload = new Uint8Array(9000);
  for (let i = 0; i < largePayload.length; i++) largePayload[i] = (i * 17) & 0xff;

  for (const version of [3, 4]) {
    const cfbBytes = buildTestCFB({
      FileHeader: smallPayload,
      Storage: largePayload,
      "Board6/Data": "BoardPayload"
    }, { version });

    const streams = Altium.readCFB(cfbBytes);
    assert.ok(streams instanceof Map);
    assert.deepEqual(streams.get("FileHeader"), smallPayload);
    assert.deepEqual(streams.get("fileheader"), smallPayload);
    assert.deepEqual(streams.get("STORAGE"), largePayload);
    assert.equal(new TextDecoder().decode(streams.get("Board6/Data")), "BoardPayload");
    assert.equal(new TextDecoder().decode(streams.get("board6\\data")), "BoardPayload");
  }

  assert.throws(() => Altium.readCFB(new Uint8Array(64)), /Invalid OLE2/);

  // Corrupt FAT loop guard: overwrite FAT entry 0 to point to itself (0 -> 0 cycle)
  const cyclic = buildTestCFB({ BigStream: largePayload }, { version: 3 });
  const dv = new DataView(cyclic.buffer);
  const fatSect = dv.getUint32(76, true);
  dv.setUint32((fatSect + 1) * 512, 0, true);
  const recovered = Altium.readCFB(cyclic);
  assert.ok(recovered.get("BigStream").length > 0);
});

test("convertSchDoc converts both binary CFB and ASCII .SchDoc and passes full KiCad engine + PowerTree", () => {
  // Schematic design:
  // - J1 (USB_C) pin 1 at tip (80, 500) -> VBUS PowerObject at (80, 520), pin 2 at tip (80, 480) -> GND at (80, 460)
  // - U1 (AMS1117-3.3) at (200, 500):
  //   - Pin 3 VIN: body (180, 500), len 20, dir=2 (180° left) -> tip (160, 500) wired to VBUS at (140, 500)
  //   - Pin 2 VOUT: body (220, 500), len 20, dir=0 (0° right) -> tip (240, 500) wired to +3V3 at (280, 500)
  //   - Pin 1 GND: body (200, 480), len 20, dir=3 (270° down) -> tip (200, 460) wired to GND at (200, 460)
  // - C1 (100nF) decoupling between +3V3 (260, 500) and GND (260, 440)
  // - U2 (STM32F4) load on +3V3 + Port "MCU_TX" + SheetSymbol "SubSheet" -> Sub.SchDoc
  const schLines = ["|HEADER=Protel for Windows - Schematic Capture Binary File Version 5.0|WEIGHT=25|"];
  let nextRecIdx = 0;
  const addRec = (line) => {
    schLines.push(line);
    return nextRecIdx++;
  };

  addRec("|RECORD=31|FONTIDCOUNT=1|SIZE1=10|FONTNAME1=Times New Roman|TITLE=Altium Power Sheet|");

  const j1Idx = addRec("|RECORD=1|LIBREFERENCE=USB_C|LOCATION.X=100|LOCATION.Y=490|CURRENTPARTID=1|");
  addRec(`|RECORD=34|OWNERINDEX=${j1Idx}|TEXT=J1|LOCATION.X=95|LOCATION.Y=510|`);
  addRec(`|RECORD=41|OWNERINDEX=${j1Idx}|NAME=Comment|TEXT=USB_C_Receptacle|LOCATION.X=95|LOCATION.Y=470|`);
  addRec(`|RECORD=45|OWNERINDEX=${j1Idx}|MODELNAME=USB_C_SMD|MODELTYPE=PCBLIB|`);
  addRec(`|RECORD=14|OWNERINDEX=${j1Idx}|LOCATION.X=90|LOCATION.Y=475|CORNER.X=110|CORNER.Y=505|`);
  addRec(`|RECORD=2|OWNERINDEX=${j1Idx}|NAME=VBUS|DESIGNATOR=1|ELECTRICAL=7|LOCATION.X=90|LOCATION.Y=500|PINLENGTH=10|PINCONGLOMERATE=2|`);
  addRec(`|RECORD=2|OWNERINDEX=${j1Idx}|NAME=GND|DESIGNATOR=2|ELECTRICAL=7|LOCATION.X=90|LOCATION.Y=480|PINLENGTH=10|PINCONGLOMERATE=2|`);

  addRec("|RECORD=27|LOCATIONCOUNT=2|X1=80|Y1=500|X2=80|Y2=520|");
  addRec("|RECORD=17|TEXT=VBUS|STYLE=1|LOCATION.X=80|LOCATION.Y=520|");
  addRec("|RECORD=27|LOCATIONCOUNT=2|X1=80|Y1=480|X2=80|Y2=460|");
  addRec("|RECORD=17|TEXT=GND|STYLE=4|LOCATION.X=80|LOCATION.Y=460|");

  const u1Idx = addRec("|RECORD=1|LIBREFERENCE=AMS1117-3.3|LOCATION.X=200|LOCATION.Y=500|CURRENTPARTID=1|");
  addRec(`|RECORD=34|OWNERINDEX=${u1Idx}|TEXT=U1|LOCATION.X=190|LOCATION.Y=520|`);
  addRec(`|RECORD=41|OWNERINDEX=${u1Idx}|NAME=Value|TEXT=AMS1117-3.3|LOCATION.X=190|LOCATION.Y=515|`);
  addRec(`|RECORD=45|OWNERINDEX=${u1Idx}|MODELNAME=SOT-223|MODELTYPE=PCBLIB|`);
  addRec(`|RECORD=14|OWNERINDEX=${u1Idx}|LOCATION.X=180|LOCATION.Y=480|CORNER.X=220|CORNER.Y=510|`);
  addRec(`|RECORD=2|OWNERINDEX=${u1Idx}|NAME=VIN|DESIGNATOR=3|ELECTRICAL=7|LOCATION.X=180|LOCATION.Y=500|PINLENGTH=20|PINCONGLOMERATE=2|`);
  addRec(`|RECORD=2|OWNERINDEX=${u1Idx}|NAME=VOUT|DESIGNATOR=2|ELECTRICAL=2|LOCATION.X=220|LOCATION.Y=500|PINLENGTH=20|PINCONGLOMERATE=0|`);
  addRec(`|RECORD=2|OWNERINDEX=${u1Idx}|NAME=GND|DESIGNATOR=1|ELECTRICAL=7|LOCATION.X=200|LOCATION.Y=480|PINLENGTH=20|PINCONGLOMERATE=3|`);
  // Inactive subpart pin (OWNERPARTID=2) must be ignored
  addRec(`|RECORD=2|OWNERINDEX=${u1Idx}|OWNERPARTID=2|NAME=NC_UNUSED|DESIGNATOR=99|LOCATION.X=200|LOCATION.Y=510|PINLENGTH=20|PINCONGLOMERATE=1|`);

  addRec("|RECORD=27|LOCATIONCOUNT=2|X1=140|Y1=500|X2=160|Y2=500|");
  addRec("|RECORD=17|TEXT=VBUS|STYLE=1|LOCATION.X=140|LOCATION.Y=500|");
  addRec("|RECORD=17|TEXT=GND|STYLE=4|LOCATION.X=200|LOCATION.Y=460|");
  addRec("|RECORD=27|LOCATIONCOUNT=2|X1=240|Y1=500|X2=300|Y2=500|");
  addRec("|RECORD=17|TEXT=+3V3|STYLE=1|LOCATION.X=280|LOCATION.Y=500|");
  addRec("|RECORD=29|LOCATION.X=260|LOCATION.Y=500|");

  const c1Idx = addRec("|RECORD=1|LIBREFERENCE=Cap|LOCATION.X=260|LOCATION.Y=470|CURRENTPARTID=1|");
  addRec(`|RECORD=34|OWNERINDEX=${c1Idx}|TEXT=C1|LOCATION.X=265|LOCATION.Y=475|`);
  addRec(`|RECORD=41|OWNERINDEX=${c1Idx}|NAME=Value|TEXT=100nF|LOCATION.X=265|LOCATION.Y=465|`);
  addRec(`|RECORD=2|OWNERINDEX=${c1Idx}|NAME=1|DESIGNATOR=1|ELECTRICAL=4|LOCATION.X=260|LOCATION.Y=480|PINLENGTH=20|PINCONGLOMERATE=1|`);
  addRec(`|RECORD=2|OWNERINDEX=${c1Idx}|NAME=2|DESIGNATOR=2|ELECTRICAL=4|LOCATION.X=260|LOCATION.Y=460|PINLENGTH=20|PINCONGLOMERATE=3|`);
  addRec("|RECORD=17|TEXT=GND|STYLE=4|LOCATION.X=260|LOCATION.Y=440|");

  const u2Idx = addRec("|RECORD=1|LIBREFERENCE=STM32G4|LOCATION.X=340|LOCATION.Y=490|CURRENTPARTID=1|");
  addRec(`|RECORD=34|OWNERINDEX=${u2Idx}|TEXT=U2|LOCATION.X=330|LOCATION.Y=515|`);
  addRec(`|RECORD=41|OWNERINDEX=${u2Idx}|NAME=Comment|TEXT=STM32G431CB|LOCATION.X=330|LOCATION.Y=510|`);
  addRec(`|RECORD=2|OWNERINDEX=${u2Idx}|NAME=VDD|DESIGNATOR=1|ELECTRICAL=7|LOCATION.X=320|LOCATION.Y=500|PINLENGTH=20|PINCONGLOMERATE=2|`);
  addRec(`|RECORD=2|OWNERINDEX=${u2Idx}|NAME=R\\S\\T\\|DESIGNATOR=2|ELECTRICAL=0|LOCATION.X=360|LOCATION.Y=490|PINLENGTH=20|PINCONGLOMERATE=0|`);
  addRec("|RECORD=27|LOCATIONCOUNT=2|X1=380|Y1=490|X2=410|Y2=490|");
  addRec("|RECORD=25|TEXT=NRST_NET|LOCATION.X=390|LOCATION.Y=490|");
  addRec("|RECORD=18|NAME=NRST_PORT|IOTYPE=1|LOCATION.X=410|LOCATION.Y=490|WIDTH=30|");
  addRec("|RECORD=26|LOCATIONCOUNT=2|X1=100|Y1=380|X2=160|Y2=380|");
  addRec("|RECORD=37|LOCATION.X=110|LOCATION.Y=390|CORNER.X=120|CORNER.Y=380|");

  const sheetSymIdx = addRec("|RECORD=15|LOCATION.X=450|LOCATION.Y=520|XSIZE=60|YSIZE=40|");
  addRec(`|RECORD=32|OWNERINDEX=${sheetSymIdx}|TEXT=Peripherals|`);
  addRec(`|RECORD=33|OWNERINDEX=${sheetSymIdx}|TEXT=Sub\\Peripherals.SchDoc|`);
  addRec(`|RECORD=16|OWNERINDEX=${sheetSymIdx}|NAME=NRST_PORT|SIDE=0|DISTANCEFROMTOP=2|IOTYPE=2|`);

  // 1. Convert from Binary CFB .SchDoc
  const cfbSchBytes = buildTestCFB({ FileHeader: encodePipeBlocks(schLines) });
  const convertedBin = Altium.convertSchDoc(cfbSchBytes, "hw\\PowerTop.SchDoc");
  assert.equal(convertedBin.path, "hw/PowerTop.kicad_sch");
  assert.equal(convertedBin.experimental, true);
  assert.equal(convertedBin.sourceFormat, "altium-schdoc");

  // 2. Convert from Plain-Text ASCII .SchDoc and verify identical deterministic output
  const asciiSchText = schLines.join("\r\n").replace("Binary File", "Ascii File");
  const convertedAscii = Altium.convertSchDoc(asciiSchText, "hw/PowerTop.SchDoc");
  assert.equal(convertedBin.content, convertedAscii.content, "CFB and ASCII SchDoc conversions must be deterministically identical");

  // Verify Sub-sheet path conversion & Altium overbar conversion
  assert.ok(convertedBin.content.includes('(property "Sheetfile" "Sub/Peripherals.kicad_sch"'));
  assert.ok(convertedBin.content.includes('~{RST}'));
  assert.ok(!convertedBin.content.includes("NC_UNUSED"), "Inactive OWNERPARTID=2 pin must not be emitted");

  // 3. Validate through full KiCad Online Engine!
  const schFile = { path: convertedBin.path, content: convertedBin.content };
  const ast = KiCadDesignDiff.parse(schFile.content);
  const rendered = KiCadSchematicRenderer.build(ast, schFile.path);
  assert.ok(rendered.primitives.length > 20, "Schematic renderer must emit primitives");

  const model = KiCadDesignModel.buildProject([schFile]);
  const refs = model.objects.filter((o) => o.kind === "symbol" && !o.excludeFromBom).map((o) => o.reference).sort();
  assert.deepEqual(refs, ["C1", "J1", "U1", "U2"]);

  const netBuild = KiCadNetModel.build([schFile], new Map([[schFile.path, rendered]]));
  const netNames = netBuild.nets.map((n) => n.name);
  assert.ok(netNames.includes("VBUS"), "VBUS global power net must be connected");
  assert.ok(netNames.includes("+3V3"), "+3V3 global power net must be connected");
  assert.ok(netNames.includes("GND"), "GND global power net must be connected");
  assert.ok(netNames.includes("NRST_NET"), "Wire + NetLabel + Port net must be connected");

  const tree = KiCadPowerTree.extract({ objects: model.objects, nets: netBuild.nets, files: [schFile] });
  assert.equal(tree.summary.railCount, 2);
  assert.equal(tree.summary.converterCount, 1);
  assert.equal(tree.edges[0].inRail, "VBUS");
  assert.equal(tree.edges[0].outRail, "+3V3");
  assert.equal(tree.edges[0].reference, "U1");
  const r33 = tree.rails.find((r) => r.name === "+3V3");
  assert.equal(r33.decoupling.summary, "1 cap (1\u00d7100nF)");
  assert.deepEqual(r33.loads.map((l) => l.reference), ["U2"]);
});

test("convertPcbDoc converts binary CFB and ASCII .PcbDoc and passes PCB renderer, NetModel, Diff, Cross-Probing, and PowerTree", () => {
  // Build a binary CFB .PcbDoc matching the schematic above (J1, U1 rotated 90 deg, U2, C1)
  // Nets: 0=GND, 1=VBUS, 2=+3V3
  const nets6 = encodePipeBlocks(["|NAME=GND|", "|NAME=VBUS|", "|NAME=+3V3|"]);
  const board6 = encodePipeBlocks(["|VX0=0mil|VY0=0mil|VX1=2000mil|VY1=0mil|VX2=2000mil|VY2=1500mil|VX3=0mil|VY3=1500mil|"]);
  const components6 = encodePipeBlocks([
    "|SOURCEDESIGNATOR=J1|COMMENT=USB_C_Receptacle|PATTERN=USB_C_SMD|X=200mil|Y=800mil|ROTATION=0|LAYER=TOP|",
    "|SOURCEDESIGNATOR=U1|COMMENT=AMS1117-3.3|PATTERN=SOT-223|X=800mil|Y=800mil|ROTATION=90|LAYER=TOP|",
    "|SOURCEDESIGNATOR=C1|COMMENT=100nF|PATTERN=C_0603|X=1200mil|Y=800mil|ROTATION=0|LAYER=TOP|",
    "|SOURCEDESIGNATOR=U2|COMMENT=STM32G431CB|PATTERN=LQFP-48|X=1600mil|Y=800mil|ROTATION=180|LAYER=BOTTOM|"
  ]);
  const polygons6 = encodePipeBlocks([
    "|NET=0|LAYER=BOTTOM|VX0=50mil|VY0=50mil|VX1=1950mil|VY1=50mil|VX2=1950mil|VY2=1450mil|VX3=50mil|VY3=1450mil|"
  ]);

  const pads6 = concatU8([
    // J1 pads (compIdx=0)
    buildPadRecord({ padName: "1", layer: 1, netIdx: 1, compIdx: 0, x: mil(200), y: mil(850), sizeX: mil(24), sizeY: mil(60), shape: 9 }),
    buildPadRecord({ padName: "2", layer: 74, netIdx: 0, compIdx: 0, x: mil(200), y: mil(750), sizeX: mil(50), sizeY: mil(50), holeSize: mil(28), shape: 1 }),
    // U1 pads (compIdx=1, rotated 90 deg!)
    buildPadRecord({ padName: "3", layer: 1, netIdx: 1, compIdx: 1, x: mil(750), y: mil(800), sizeX: mil(40), sizeY: mil(60), shape: 2, rotation: 90 }),
    buildPadRecord({ padName: "2", layer: 1, netIdx: 2, compIdx: 1, x: mil(850), y: mil(800), sizeX: mil(40), sizeY: mil(60), shape: 2, rotation: 90 }),
    buildPadRecord({ padName: "1", layer: 1, netIdx: 0, compIdx: 1, x: mil(800), y: mil(720), sizeX: mil(40), sizeY: mil(60), shape: 2, rotation: 90 }),
    // C1 pads (compIdx=2)
    buildPadRecord({ padName: "1", layer: 1, netIdx: 2, compIdx: 2, x: mil(1200), y: mil(830), sizeX: mil(32), sizeY: mil(36), shape: 2 }),
    buildPadRecord({ padName: "2", layer: 1, netIdx: 0, compIdx: 2, x: mil(1200), y: mil(770), sizeX: mil(32), sizeY: mil(36), shape: 2 }),
    // U2 pads on Bottom Layer (compIdx=3)
    buildPadRecord({ padName: "1", layer: 32, netIdx: 2, compIdx: 3, x: mil(1600), y: mil(840), sizeX: mil(20), sizeY: mil(50), shape: 2 }),
    buildPadRecord({ padName: "2", layer: 32, netIdx: 0, compIdx: 3, x: mil(1600), y: mil(760), sizeX: mil(20), sizeY: mil(50), shape: 2 })
  ]);

  // Include a short unknown-subversion trailing record in Tracks6 to verify graceful warning degradation
  const truncatedUnknownTrack = new Uint8Array([99, 8, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const tracks6 = concatU8([
    // Copper track VBUS from J1 pad 1 to U1 pad 3
    buildTrackRecord({ layer: 1, netIdx: 1, x1: mil(200), y1: mil(850), x2: mil(750), y2: mil(800), width: mil(16) }),
    // Copper track +3V3 from U1 pad 2 to C1 pad 1
    buildTrackRecord({ layer: 1, netIdx: 2, x1: mil(850), y1: mil(800), x2: mil(1200), y2: mil(830), width: mil(16) }),
    // Component silkscreen line on U1 (compIdx=1, layer=33 Top Overlay -> fp_line)
    buildTrackRecord({ layer: 33, compIdx: 1, x1: mil(720), y1: mil(700), x2: mil(880), y2: mil(700), width: mil(6) }),
    truncatedUnknownTrack
  ]);

  const vias6 = buildViaRecord({ netIdx: 2, x: mil(1400), y: mil(830), diameter: mil(24), holeSize: mil(12), fromLayer: 1, toLayer: 32 });
  const arcs6 = buildArcRecord({ layer: 33, cx: mil(200), cy: mil(800), radius: mil(80), startDeg: 0, endDeg: 90, width: mil(6) });

  const cfbPcbBytes = buildTestCFB({
    "Board6/Data": board6,
    "Nets6/Data": nets6,
    "Components6/Data": components6,
    "Polygons6/Data": polygons6,
    "Pads6/Data": pads6,
    "Tracks6/Data": tracks6,
    "Vias6/Data": vias6,
    "Arcs6/Data": arcs6
  });

  const pcbConverted = Altium.convertPcbDoc(cfbPcbBytes, "Layout\\Board.PcbDoc");
  assert.equal(pcbConverted.path, "Layout/Board.kicad_pcb");
  assert.equal(pcbConverted.experimental, true);
  assert.equal(pcbConverted.sourceFormat, "altium-pcbdoc");
  assert.ok(pcbConverted.warnings.some((w) => w.includes("Tracks6/Data")), "Unknown track sub-record should produce graceful warning");

  // Validate PCB AST through KiCadDesignDiff & KiCadPCBRenderer
  const pcbAst = KiCadDesignDiff.parse(pcbConverted.content);
  const pcbRendered = KiCadPCBRenderer.build(pcbAst, pcbConverted.path);
  assert.ok(pcbRendered.primitives.some((p) => p.kind === "pad" && p.reference === "U1"), "U1 pads must render");
  assert.ok(pcbRendered.primitives.some((p) => p.kind === "track" && p.netName === "VBUS"), "VBUS copper track must render");
  assert.ok(pcbRendered.primitives.some((p) => p.kind === "via" && p.netName === "+3V3"), "+3V3 via must render");
  assert.ok(pcbRendered.primitives.some((p) => p.kind === "zone"), "Bottom GND polygon pour must render");
  assert.ok(pcbRendered.primitives.some((p) => p.layer === "Edge.Cuts"), "Edge.Cuts outline must render");

  // Verify rotated footprint U1 pad 3 world center matches copper track endpoint (750mil, 800mil)!
  const u1Pad3 = pcbRendered.primitives.find((p) => p.kind === "pad" && p.reference === "U1" && p.pinNumber === "3" && p.layer === "F.Cu");
  const vbusTrack = pcbRendered.primitives.find((p) => p.kind === "track" && p.netName === "VBUS");
  assert.ok(u1Pad3 && vbusTrack);
  assert.ok(Math.hypot(u1Pad3.padCenter.x - vbusTrack.points[1].x, u1Pad3.padCenter.y - vbusTrack.points[1].y) < 1e-4,
    "Rotated footprint pad center must align identically with copper track endpoint");

  // Also convert a matching .SchDoc and verify cross-probing (KiCadPairedReview) + joint PowerTree!
  const schConverted = Altium.convertSchDoc([
    "|HEADER=Protel for Windows - Schematic Capture Ascii File Version 5.0|",
    "|RECORD=31|TITLE=Top|",
    "|RECORD=1|LIBREFERENCE=AMS1117-3.3|LOCATION.X=200|LOCATION.Y=200|",
    "|RECORD=34|OWNERINDEX=1|TEXT=U1|",
    "|RECORD=41|OWNERINDEX=1|NAME=Value|TEXT=AMS1117-3.3|",
    "|RECORD=2|OWNERINDEX=1|NAME=VIN|DESIGNATOR=3|ELECTRICAL=7|LOCATION.X=180|LOCATION.Y=200|PINLENGTH=20|PINCONGLOMERATE=2|",
    "|RECORD=2|OWNERINDEX=1|NAME=VOUT|DESIGNATOR=2|ELECTRICAL=2|LOCATION.X=220|LOCATION.Y=200|PINLENGTH=20|PINCONGLOMERATE=0|",
    "|RECORD=2|OWNERINDEX=1|NAME=GND|DESIGNATOR=1|ELECTRICAL=7|LOCATION.X=200|LOCATION.Y=180|PINLENGTH=20|PINCONGLOMERATE=3|",
    "|RECORD=17|TEXT=VBUS|STYLE=1|LOCATION.X=160|LOCATION.Y=200|",
    "|RECORD=17|TEXT=+3V3|STYLE=1|LOCATION.X=240|LOCATION.Y=200|",
    "|RECORD=17|TEXT=GND|STYLE=4|LOCATION.X=200|LOCATION.Y=160|"
  ].join("\n"), "Top.SchDoc");

  const projectFiles = [
    { path: schConverted.path, content: schConverted.content },
    { path: pcbConverted.path, content: pcbConverted.content }
  ];
  const schRendered = KiCadSchematicRenderer.build(KiCadDesignDiff.parse(schConverted.content), schConverted.path);
  const fullModel = KiCadDesignModel.buildProject(projectFiles);
  const fullNets = KiCadNetModel.build(projectFiles, new Map([
    [schConverted.path, schRendered],
    [pcbConverted.path, pcbRendered]
  ]));

  // Cross-probing between converted Altium schematic symbol U1 and converted Altium PCB footprint U1
  const symU1 = fullModel.objects.find((o) => o.kind === "symbol" && o.reference === "U1");
  const sel = KiCadPairedReview.partSelection(symU1, { objects: fullModel.objects });
  const crossMatch = KiCadPairedReview.relatedPart(fullModel.objects, sel);
  assert.ok(crossMatch.object, `Expected cross-probing match without conflict, got: ${JSON.stringify(crossMatch)}`);
  assert.equal(crossMatch.object.kind, "footprint");
  assert.equal(crossMatch.object.reference, "U1");

  // Full Power Tree extraction across the combined Altium SchDoc + PcbDoc project
  const powerTree = KiCadPowerTree.extract({ objects: fullModel.objects, nets: fullNets.nets, files: projectFiles });
  assert.equal(powerTree.summary.railCount, 2);
  assert.equal(powerTree.summary.converterCount, 1);
  assert.equal(powerTree.edges[0].reference, "U1");
  assert.equal(powerTree.rails.find((r) => r.name === "+3V3").loads[0].reference, "U2");

  // Also verify ASCII .PcbDoc support & zero-diff determinism
  const asciiPcb = [
    "|RECORD=Board|VX0=0mil|VY0=0mil|VX1=1000mil|VY1=0mil|VX2=1000mil|VY2=800mil|VX3=0mil|VY3=800mil|",
    "|RECORD=Net|ID=0|NAME=GND|",
    "|RECORD=Net|ID=1|NAME=+3V3|",
    "|RECORD=Component|ID=0|SOURCEDESIGNATOR=R1|COMMENT=10k|PATTERN=R_0603|X=500mil|Y=400mil|LAYER=TOP|",
    "|RECORD=Pad|COMPONENT=0|NAME=1|LAYER=TOP|X=470mil|Y=400mil|XSIZE=30mil|YSIZE=35mil|NET=1|SHAPE=RECTANGULAR|",
    "|RECORD=Pad|COMPONENT=0|NAME=2|LAYER=TOP|X=530mil|Y=400mil|XSIZE=30mil|YSIZE=35mil|NET=0|SHAPE=RECTANGULAR|",
    "|RECORD=Track|LAYER=TOP|NET=1|X1=200mil|Y1=400mil|X2=470mil|Y2=400mil|WIDTH=10mil|"
  ].join("\r\n");
  const asciiConverted1 = Altium.convertPcbDoc(asciiPcb, "Mini.PcbDoc");
  const asciiConverted2 = Altium.convertPcbDoc(asciiPcb, "Mini.PcbDoc");
  const diffRes = KiCadDesignDiff.compareProjects(
    [{ path: asciiConverted1.path, content: asciiConverted1.content }],
    [{ path: asciiConverted2.path, content: asciiConverted2.content }]
  );
  assert.deepEqual(diffRes.counts, { added: 0, removed: 0, modified: 0 });
});
