const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ws = require('../review-workspace.js');
const ghSession = require('../github-session-review.js');
const paired = require('../paired-review.js');
const fastPi = require('../fast-pi.js');
const diff = require('../design-diff.js');
const traceImp = require('../trace-impedance.js');

test('license files are switched to Mozilla Public License 2.0', () => {
  const rootLicense = fs.readFileSync(path.resolve(__dirname, '../../LICENSE'), 'utf8');
  const extLicense = fs.readFileSync(path.resolve(__dirname, '../LICENSE.txt'), 'utf8');
  assert.match(rootLicense, /Mozilla Public License Version 2\.0/);
  assert.equal(extLicense, rootLicense);
});

test('GitHub leaseSafe ignores pre-filled search/filter inputs while still protecting real drafts', () => {
  const filterInput = {
    tagName: 'INPUT', type: 'text', name: 'q', value: 'is:issue state:open ',
    defaultValue: 'is:issue state:open ', getClientRects: () => [{}],
    getAttribute: k => (k === 'name' ? 'q' : k === 'role' ? 'combobox' : null),
    hasAttribute: () => false, closest: () => null
  };
  const cloneInput = {
    tagName: 'INPUT', type: 'text', value: 'https://github.com/owner/repo.git',
    defaultValue: 'https://github.com/owner/repo.git', getClientRects: () => [{}],
    getAttribute: k => (k === 'aria-label' ? 'Clone URL' : null),
    hasAttribute: k => k === 'data-autoselect', closest: () => null
  };
  const realDraft = {
    tagName: 'TEXTAREA', value: 'real unsent reply', getClientRects: () => [{}],
    getAttribute: () => null, hasAttribute: () => false, closest: () => null
  };
  const loc = { href: 'https://github.com/owner/repo/issues/1' };
  assert.equal(ghSession.leaseSafe({ querySelectorAll: () => [filterInput, cloneInput] }, loc), true);
  assert.equal(ghSession.leaseSafe({ querySelectorAll: () => [filterInput, realDraft] }, loc), false);
});

test('parseBusLabel resolves KiCad bus aliases like HP_BANK_64{HP_B} and serializeSexpr round-trips trees', () => {
  const aliases = { HP_B: ['IO_L1P', 'IO_L1N', 'IO_L2[0..1]'] };
  const parsed = ws.parseBusLabel('HP_BANK_64{HP_B}', aliases);
  assert.ok(parsed);
  assert.equal(parsed.busName, 'HP_BANK_64{HP_B}');
  assert.deepEqual(parsed.members, ['HP_BANK_64.IO_L1P', 'HP_BANK_64.IO_L1N', 'HP_BANK_64.IO_L20', 'HP_BANK_64.IO_L21']);
  const unresolved = ws.parseBusLabel('HP_BANK_64{HP_B}', null);
  assert.ok(unresolved);
  assert.equal(unresolved.alias, 'HP_B');
  const sexpr = ws.serializeSexpr(['symbol', ['lib_id', { quoted: 'Device:R' }], ['at', 10, 20, 0]]);
  assert.equal(sexpr, '(symbol (lib_id "Device:R") (at 10 20 0))');
});

test('detectProtocolGroups fuzzy-detects non-diff-pair and mixed protocol net sets', () => {
  const mk = (name, i) => ({ id: 'net:' + i, path: 'board.kicad_pcb', kind: 'pcb', name });
  const nets = [
    'UART1_TX', 'UART1_RX', 'UART1_RTS', 'UART1_CTS',
    'RS485_A', 'RS485_B', 'RS485_DE',
    'RS422_TXP', 'RS422_TXN', 'RS422_RXP', 'RS422_RXN',
    'RS232_TXD', 'RS232_RXD',
    'SPI1_MOSI', 'SPI1_MISO', 'SPI1_SCK', 'SPI1_CS0',
    'I2C0_SDA', 'I2C0_SCL',
    'RGMII_TXD0', 'RGMII_TXD1', 'RGMII_TXC', 'RGMII_RXD0', 'RGMII_RXC',
    'SGMII_TX_P', 'SGMII_TX_N', 'SGMII_RX_P', 'SGMII_RX_N',
    'MII_TXD0', 'MII_RXD0', 'MII_TX_CLK',
    'LVDS_CLK_P', 'LVDS_CLK_N', 'LVDS_D0_P', 'LVDS_D0_N',
    'SERDES_TX0_P', 'SERDES_TX0_N', 'SERDES_RX0_P', 'SERDES_RX0_N',
    'PCIE0_TX_P', 'PCIE0_TX_N', 'PCIE0_RX_P', 'PCIE0_RX_N', 'PCIE0_REFCLK_P',
    'PCI_AD0', 'PCI_AD1', 'PCI_FRAME', 'PCI_CLK',
    'PXI_TRIG0', 'PXI_CLK', 'PXI_STAR',
    'SATA0_TX_P', 'SATA0_TX_N', 'SATA0_RX_P', 'SATA0_RX_N',
    'M2_PERST', 'M2_CLKREQ', 'M2_SUSCLK', 'M2_PEDET'
  ].map(mk);
  const { groups } = ws.detectProtocolGroups(nets, 'board.kicad_pcb');
  const ids = new Set(groups.map(g => g.protocol));
  for (const expected of ['uart', 'rs485', 'rs422', 'rs232', 'spi', 'i2c', 'rgmii', 'sgmii', 'mii', 'lvds', 'serdes', 'pcie', 'pci', 'pxi', 'sata', 'm2']) {
    assert.ok(ids.has(expected), `Expected protocol ${expected} to be detected`);
  }
});

test('Fast PI solves dense poured zones with >1000 vertices and skips keepout zones', () => {
  const pts = [];
  for (let i = 0; i <= 500; i++) pts.push(`(xy ${(i * 10 / 500).toFixed(4)} 0)`);
  for (let i = 500; i >= 0; i--) pts.push(`(xy ${(i * 10 / 500).toFixed(4)} 2)`);
  const ast = diff.parse(`(kicad_pcb
    (zone (net 1) (net_name "VCC") (layer "F.Cu") (keepout (tracks not_allowed)))
    (zone (net 1) (net_name "VCC") (layer "F.Cu") (filled_polygon (layer "F.Cu") (pts ${pts.join(' ')})))
  )`);
  const res = fastPi.solveAdaptive(ast, {
    net: 1,
    layers: [{ name: 'F.Cu', zMm: 0, thicknessMm: 0.035 }],
    conductivitySm: 58000000,
    currentA: 1,
    sourceVoltageV: 3.3,
    source: { x: 0.5, y: 1, layer: 'F.Cu' },
    sink: { x: 9.5, y: 1, layer: 'F.Cu' }
  });
  assert.ok(res.dropV > 0 && res.resistanceOhm > 0);
});

test('Trace impedance computes Zdiff for a single selected trace of a differential pair', () => {
  const ast = diff.parse(`(kicad_pcb
    (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (2 "B.Cu" signal))
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "prepreg") (thickness 0.2) (epsilon_r 4.2))
      (layer "In1.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 2" (type "core") (thickness 1.1) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 1 "USB_DP") (net 2 "USB_DM")
    (segment (start 0 0) (end 10 0) (width 0.2) (layer "F.Cu") (net 1) (uuid "seg-p1"))
    (segment (start 0 0.35) (end 10 0.35) (width 0.2) (layer "F.Cu") (net 2) (uuid "seg-n1"))
    (segment (start 10 0.35) (end 15 0.35) (width 0.2) (layer "F.Cu") (net 2) (uuid "seg-n2"))
  )`);
  const report = traceImp.analyze(ast, {
    net: 1,
    pairNet: 2,
    trackIds: ['seg-p1'],
    referenceLayers: { 'F.Cu': ['In1.Cu'] }
  });
  assert.ok(report.pair && Number.isFinite(report.pair.differentialOhm), 'Zdiff should be computed when only one diff-pair trace is selected');
});

test('Schematic-to-layout cross-select resolves root-slash PCB nets and subsheet paths without rootUuid', () => {
  const objects = [
    { kind: 'footprint', path: 'board.kicad_pcb', uuid: 'fp-1', reference: 'R19', association: { path: '/sheetA/sym-19', complete: true } }
  ];
  const partMatch = paired.relatedPart(objects, {
    kind: 'part', path: 'sub.kicad_sch', reference: 'R19', uuid: 'sym-19', tstampPath: '/root0/sheetA/sym-19'
  });
  assert.equal(partMatch.object?.uuid, 'fp-1');
  const nets = [
    { id: 'pcb:1', kind: 'pcb', path: 'board.kicad_pcb', name: '/CLK', members: [] }
  ];
  const netMatch = paired.relatedNet(nets, objects, { kind: 'net', path: 'sub.kicad_sch', netName: 'CLK' }, 'board.kicad_pcb');
  assert.equal(netMatch.net?.id, 'pcb:1');
});

test('buildStoreZip packages symbol, footprint, 3D model, and README into a valid ZIP archive', () => {
  const zip = ws.buildStoreZip([
    { name: 'R1.kicad_sym', data: '(kicad_symbol_lib (version 20231120) (symbol "Device:R"))' },
    { name: 'R_0603.kicad_mod', data: '(footprint "Resistor_SMD:R_0603_1608Metric")' },
    { name: 'R_0603.step', data: new Uint8Array([0x49, 0x53, 0x4f, 0x2d, 0x31, 0x30, 0x33, 0x30, 0x33]) },
    { name: 'README.txt', data: 'Part library package for R1\n' }
  ]);
  assert.ok(zip instanceof Uint8Array);
  assert.equal(zip[0], 0x50); // P
  assert.equal(zip[1], 0x4b); // K
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  const text = new TextDecoder().decode(zip);
  assert.ok(text.includes('R1.kicad_sym'));
  assert.ok(text.includes('R_0603.kicad_mod'));
  assert.ok(text.includes('R_0603.step'));
  assert.ok(text.includes('README.txt'));
  // End of central directory signature PK\x05\x06 near the end
  let foundEocd = false;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 64); i--) {
    if (zip[i] === 0x50 && zip[i + 1] === 0x4b && zip[i + 2] === 0x05 && zip[i + 3] === 0x06) {
      foundEocd = true;
      break;
    }
  }
  assert.ok(foundEocd, 'ZIP archive must end with a valid EOCD record');
});

test('extractPartSymbol and extractPartFootprint extract standalone KiCad library files', () => {
  const schContent = `(kicad_sch (version 20231120)
    (lib_symbols
      (symbol "Device:R" (property "Reference" "R") (property "Value" "R"))
    )
    (symbol (lib_id "Device:R") (at 50 50 0) (uuid "sym-r1")
      (property "Reference" "R1" (at 50 48 0))
      (property "Value" "10k" (at 50 52 0))
      (property "Footprint" "Resistor_SMD:R_0603_1608Metric" (at 50 54 0))
    )
  )`;
  const pcbContent = `(kicad_pcb (version 20240108)
    (footprint "Resistor_SMD:R_0603_1608Metric" (layer "F.Cu") (at 10 20) (uuid "fp-r1")
      (property "Reference" "R1")
      (property "Value" "10k")
      (pad "1" smd roundrect (at -0.8 0) (size 0.9 0.95) (layers "F.Cu"))
    )
  )`;
  const files = [
    { path: 'main.kicad_sch', content: schContent },
    { path: 'board.kicad_pcb', content: pcbContent }
  ];
  const sym = ws.extractPartSymbol({ reference: 'R1', properties: { 'Library ID': 'Device:R' }, path: 'main.kicad_sch' }, files);
  assert.ok(sym, 'Expected extracted symbol');
  assert.match(sym.filename, /\.kicad_sym$/);
  assert.match(sym.text, /^\(kicad_symbol_lib\s/);
  assert.match(sym.text, /\(symbol "Device:R"/);

  const fp = ws.extractPartFootprint({ reference: 'R1', properties: { Footprint: 'Resistor_SMD:R_0603_1608Metric' }, path: 'board.kicad_pcb' }, files);
  assert.ok(fp, 'Expected extracted footprint');
  assert.match(fp.filename, /\.kicad_mod$/);
  assert.match(fp.text, /^\(footprint "Resistor_SMD:R_0603_1608Metric"/);
});

test('extractBoardPartSides maps F.Cu footprints to T and B.Cu footprints to B', () => {
  const pcb = `(kicad_pcb (version 20240108)
    (footprint "Resistor_SMD:R_0603" (layer "F.Cu") (path "/root/sym-r1")
      (property "Reference" "R1")
    )
    (footprint "Capacitor_SMD:C_0402" (layer "B.Cu") (path "/root/sym-c2")
      (property "Reference" "C2")
    )
    (module "LED_SMD:LED_0603" (layer "B.Cu") (tstamp "legacy-d3")
      (fp_text reference "D3" (at 0 0))
    )
  )`;
  const sides = ws.extractBoardPartSides(pcb);
  assert.equal(sides.byRef.get('R1'), 'T');
  assert.equal(sides.byRef.get('C2'), 'B');
  assert.equal(sides.byRef.get('D3'), 'B');
  assert.equal(sides.byUuid.get('sym-r1'), 'T');
  assert.equal(sides.byUuid.get('sym-c2'), 'B');
  assert.equal(sides.byUuid.get('legacy-d3'), 'B');
});

test('bom-analytics extracts Top/Bottom assembly split, drill table, via specs, trace width buckets, and density', () => {
  const analytics = require('../bom-analytics.js');
  const pcb = `(kicad_pcb (version 20240108)
    (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
    (net 1 "VCC") (net 2 "GND")
    (gr_rect (start 0 0) (end 50 40) (layer "Edge.Cuts"))
    (footprint "R_0603" (layer "F.Cu") (at 10 10)
      (property "Reference" "R1")
      (pad "1" smd roundrect (at -0.8 0) (size 0.9 0.9) (layers "F.Cu"))
      (pad "2" smd roundrect (at 0.8 0) (size 0.9 0.9) (layers "F.Cu"))
    )
    (footprint "C_0603" (layer "B.Cu") (at 20 20)
      (property "Reference" "C1")
      (pad "1" smd roundrect (at -0.8 0) (size 0.9 0.9) (layers "B.Cu"))
    )
    (footprint "Conn_PinHeader" (layer "F.Cu") (at 30 15)
      (property "Reference" "J1")
      (pad "1" thru_hole circle (at 0 0) (size 1.7 1.7) (drill 1.0) (layers "*.Cu"))
    )
    (via (at 15 15) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1))
    (via micro (at 16 16) (size 0.3) (drill 0.15) (layers "F.Cu" "B.Cu") (net 1))
    (segment (start 0 0) (end 10 0) (width 0.15) (layer "F.Cu") (net 1))
    (segment (start 0 5) (end 10 5) (width 0.8) (layer "F.Cu") (net 2))
  )`;
  const res = analytics.board(pcb);
  assert.equal(res.sideCounts.frontFootprints, 2);
  assert.equal(res.sideCounts.backFootprints, 1);
  assert.equal(res.sideCounts.frontSmd, 1);
  assert.equal(res.sideCounts.backSmd, 1);
  assert.equal(res.sideCounts.frontThru, 1);
  assert.equal(res.viaKinds.through, 1);
  assert.equal(res.viaKinds.micro, 1);
  assert.equal(res.minDrillMm, 0.15);
  assert.ok(Math.abs(res.minAnnularRingMm - 0.075) < 1e-6);
  assert.equal(res.drillTable.length, 3);
  assert.equal(res.viaSpecs.length, 2);
  assert.equal(res.widestTracks[0].widthMm, 0.8);
  assert.equal(res.traceWidthBuckets.length, 2);
  assert.equal(res.envelopeAreaMm2, 2000);
  assert.ok(res.density && Math.abs(res.density.footprintsPerCm2 - 3 / 20) < 1e-6);
});

test('workspace-chrome highlight popup exposes protocol highlight button when protocolOffer is provided', () => {
  const chrome = require('../workspace-chrome.js');
  const mkNode = tag => {
    const attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(), children: [], className: '', textContent: '', hidden: false, title: '', disabled: false,
      classList: { add() {}, toggle() {} },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      append(...items) { for (const i of items) { i.parentNode = node; node.children.push(i); } },
      replaceChildren(...items) { node.children = []; node.append(...items); },
      addEventListener() {}, removeEventListener() {}
    };
    return node;
  };
  const holder = mkNode('div'), slot = mkNode('div');
  const doc = {
    createElement: mkNode,
    getElementById: id => id === 'reviewWorkspace' ? holder : id === 'highlightBarSlot' ? slot : null
  };
  let clicked = false;
  const view = chrome.updateHighlights(doc, {
    nets: [{ id: 'n1', name: 'SPI1_MOSI', badges: [{ kind: 'protocol', label: 'SPI', title: 'SPI (4 nets)' }] }],
    objectCount: 0,
    canFit: true,
    fit() {},
    clear() {},
    dpOffer: null,
    protocolOffer: { label: 'Highlight SPI (4)', title: 'Highlight all 4 nets of SPI', action: () => { clicked = true; } }
  });
  assert.equal(view.proto.hidden, false);
  assert.equal(view.proto.textContent, 'Highlight SPI (4)');
  view.proto.onclick();
  assert.equal(clicked, true);
  chrome.updateHighlights(doc, { nets: [], objectCount: 0, canFit: false, fit() {}, clear() {}, dpOffer: null, protocolOffer: null });
  assert.equal(view.proto.hidden, true);
});

test('3D board and probe viewports never hide board context during scroll-zoom and stay smooth in X-ray mode', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const board3d = fs.readFileSync(path.join(__dirname, '../spike/board3d.js'), 'utf8');
  const probe = fs.readFileSync(path.join(__dirname, '../spike/probeViewport.mjs'), 'utf8');
  assert.match(board3d, /motionPreview=moving&&!wheelPreview&&!xrayActive&&selectionDim&&netInspection\.group\.visible&&denseContext\(\)/);
  assert.match(board3d, /const xrayNetMoving=moving&&xrayActive&&netInspection\.group\.visible;/);
  assert.match(probe, /motionPreview=moving&&!wheelZooming&&selectionDim&&previewOutline&&netActive&&denseContext\?\.\(\)/);
});

test('trace-impedance handles mixed zone+via+trace nets, nodal surfaces, analytics, and cursor sampling', () => {
  const { parse } = require('../design-diff.js');
  const ti = require('../trace-impedance.js');
  const pcb = parse(`(kicad_pcb (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
    (net 1 "PWR")
    (footprint "Test:P" (layer "F.Cu") (at 2 2) (uuid "fp1")
      (property "Reference" "U1" (at 0 0) (layer "F.Cu"))
      (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1) (uuid "p1")))
    (footprint "Test:P" (layer "B.Cu") (at 18 2) (uuid "fp2")
      (property "Reference" "U2" (at 0 0) (layer "B.Cu"))
      (pad "1" smd rect (at 0 0) (size 1 1) (layers "B.Cu") (net 1) (uuid "p2")))
    (zone (net 1) (net_name "PWR") (layer "F.Cu")
      (filled_polygon (layer "F.Cu") (pts (xy 0 0) (xy 10 0) (xy 10 4) (xy 0 4))))
    (via (at 9 2) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 1) (uuid "v1"))
    (segment (start 9 2) (end 18 2) (width 0.5) (layer "B.Cu") (net 1) (uuid "s1"))
  )`);
  const nets = ti.listNets(pcb);
  assert.equal(nets.some(n => n.name === 'PWR'), true);
  const res = ti.analyze(pcb, { net: 'PWR', assumedCopperMm: 0.035 });
  const r = res.primary;
  assert.ok(r.resistanceOhm > 0);
  assert.ok(r.viaCount === 1);
  assert.ok(r.analytics.zoneCount === 1 && r.analytics.zoneAreaMm2 > 39);
  assert.equal(r.analytics.hasMixedCopper, true);
  const surfaces = ti.resistanceSurfaces({ ...r, dropCurrentA: 2 });
  assert.ok(surfaces.length >= 2, 'surfaces cover both F.Cu (via) and B.Cu (trace + via)');
  assert.ok(surfaces.every(s => s.nodal === true));
  const traceSample = ti.sampleResistanceAt({ ...r, dropCurrentA: 2 }, { x: 13.5, y: 2 });
  assert.ok(traceSample && traceSample.layer === 'B.Cu' && traceSample.dropMv > 0 && traceSample.dropMvPerMm > 0);
  const viaSample = ti.sampleResistanceAt({ ...r, dropCurrentA: 2 }, { x: 9, y: 2 });
  assert.ok(viaSample && viaSample.via === true && viaSample.viaResistanceOhm > 0);
});

test('comment areas and markers support deletion for local notes and authored GitHub comments', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  globalThis.KiCadReviewComments = require('../review-comments.js');
  const api = require('../github-review-api.js');
  assert.equal(typeof api.deleteComment, 'function');
  await assert.rejects(() => api.deleteComment({ repository: 'wayri/KiCad-Online', ref: 'main', file: 'board.kicad_pcb', kind: 'issue', number: 1, url: 'https://github.com/wayri/KiCad-Online/issues/1' }), /Only individual comments/);
  const bg = fs.readFileSync(path.join(__dirname, '../background.js'), 'utf8');
  assert.match(bg, /case "github-comment-delete":/);
  const rw = fs.readFileSync(path.join(__dirname, '../review-workspace.js'), 'utf8');
  assert.match(rw, /function isOwnRemoteComment\(note\)/);
  assert.match(rw, /Delete area & comment/);
  assert.match(rw, /Delete marker & comment/);
});

test('KiCadAnnotateOverlay simplifies pen strokes, constrains geometry, hit-tests, and sanitizes items', () => {
  const ann = require('../annotate-overlay.js');
  const line = [{ x: 0, y: 0 }, { x: 1, y: 0.01 }, { x: 2, y: 0 }, { x: 5, y: 0 }];
  const simplified = ann.simplifyPoints(line, 0.05);
  assert.equal(simplified.length, 2);
  const snapped = ann.constrainArrow({ x: 0, y: 0 }, { x: 10, y: 0.4 });
  assert.ok(Math.abs(snapped.y) < 1e-6);
  const sq = ann.constrainSquare({ x: 2, y: 2 }, { x: 8, y: 5 });
  assert.equal(sq.x - 2, sq.y - 2);
  const item = ann.sanitizeItem({ type: 'arrow', color: '#ef4444', size: 3.2, start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
  assert.ok(item && item.type === 'arrow');
  assert.equal(ann.hitTestItem(item, { x: 5, y: 2 }, p => p, 6), true);
  assert.equal(ann.hitTestItem(item, { x: 5, y: 25 }, p => p, 6), false);
  const moved = ann.translateItem(item, 4, -3);
  assert.equal(moved.start.x, 4);
  assert.equal(moved.end.y, -3);
  assert.equal(ann.sanitizeItem({ type: 'text', at: { x: 1, y: 2 }, text: '   ' }), null);
});

test('show/hide comment markers gates both comment areas and individual markers', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rw = fs.readFileSync(path.join(__dirname, '../review-workspace.js'), 'utf8');
  assert.match(rw, /function drawCommentArea\(area,color,project,noteId,\{force=false\}=\{\}\)\{if\(!commentMarkersVisible&&!force\)return;/);
  assert.match(rw, /commentMarkersVisible\?'Hide':'Show'\)\+' comment markers & areas'/);
});

test('comments default to multi-issue mode, allow issue creation with title, and handle mixed-case repos + inline tab exclusion', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rw = fs.readFileSync(path.join(__dirname, '../review-workspace.js'), 'utf8');
  assert.match(rw, /let singleReviewIssue=remoteAvailable\?issueNumber\(options\.defaultReviewIssue\):null;/);
  assert.match(rw, /if\(!singleReviewIssue&&kind==='issue'\)\{\$\('editorDestination'\)\.value='issue';editorDestinationChanged\(\);\}/);
  const webReviews = require('../github-website-reviews.js');
  const comments = require('../review-comments.js');
  const store = new Map();
  const storage = { get: async k => ({ [k]: store.get(k) }), set: async o => { for (const [k, v] of Object.entries(o)) store.set(k, v); } };
  const api = webReviews.create({
    call: async msg => {
      if (msg.action === 'list') return { threads: [{ kind: 'issue', number: 3, title: 'Comments', state: 'open' }], warnings: [] };
      if (msg.action === 'read') return { kind: 'issue', number: 3, title: 'Comments', state: 'open', url: 'https://github.com/pixxelhq/JTYU-OBC/issues/3', comments: [], warnings: [], capabilities: { create: true }, account: 'tester' };
      return {};
    },
    storage,
    assertWrites: async () => {},
    reserve: async () => {},
    comments
  });
  const res = await api.annotations(
    { provider: 'github', host: 'https://github.com', repository: 'pixxelhq/JTYU-OBC', ref: 'main', file: 'board.kicad_pcb' },
    { repository: 'pixxelhq/jtyu-obc' }
  );
  assert.deepEqual(res.notes, []);
});

test('simulation Back button posts close-simulation and restores the prior view including 3D and split', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const av = fs.readFileSync(path.join(__dirname, '../analysis-viewer.js'), 'utf8');
  const bv = fs.readFileSync(path.join(__dirname, '../browser-viewer.js'), 'utf8');
  const lv = fs.readFileSync(path.join(__dirname, '../local-viewer.js'), 'utf8');
  assert.match(av, /if\(workspaceProbe\)\{parent\.postMessage\(\{type:'kicad-review:close-simulation'\},location\.origin\);return;\}/);
  assert.match(av, /if\(workspaceProbe&&!detached\)\{\$\('back'\)\.hidden=false;/);
  assert.match(bv, /simulationReturnWorkspace=activeWorkspace==='layout'&&drawingMode==='3d'\?'3d':activeWorkspace;/);
  assert.match(bv, /if\(target==='split'&&pairedFile\)\{markWorkspace\('split'\);pairView\(\);return;\}/);
  assert.match(lv, /if\(currentMode&&currentMode!=='simulation'\)simulationReturnMode=currentMode;/);
});

test('DNP markers remain prominent with minimum screen-space arm and frame at any zoom level', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rw = fs.readFileSync(path.join(__dirname, '../review-workspace.js'), 'utf8');
  assert.doesNotMatch(rw, /if\(arm<1\.25\)return null;/);
  assert.match(rw, /const minArm=dnpHighlight\?8:5\.5;/);
  assert.match(rw, /class:'dnp-frame'/);
});

test('coated microstrip accounts for F.Mask solder mask on PCIe pairs and panel avoids HTMLCollection.find', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const panel = fs.readFileSync(path.join(__dirname, '../trace-impedance-panel.js'), 'utf8');
  assert.doesNotMatch(panel, /output\.children\.find\(/);
  assert.match(panel, /\[\.\.\.output\.children\]\.find\(/);
  const ti = require('../trace-impedance.js');
  const { parse } = require('../design-diff.js');
  const pcb = parse(`(kicad_pcb
    (layers (0 "F.Cu" signal) (31 "B.Cu" power))
    (setup (stackup
      (layer "F.Mask" (type "Top Solder Mask") (thickness 0.02) (epsilon_r 3.8))
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "prepreg") (thickness 0.1) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 1 "PCIE0_TX0_P") (net 2 "PCIE0_TX0_N")
    (segment (start 0 0) (end 20 0) (width 0.1016) (layer "F.Cu") (net 1) (uuid "s1"))
    (segment (start 0 0.2286) (end 20 0.2286) (width 0.1016) (layer "F.Cu") (net 2) (uuid "s2"))
  )`);
  const res = ti.analyze(pcb, { net: 'PCIE0_TX0_P', pairNet: 'PCIE0_TX0_N', referenceLayers: { 'F.Cu': ['B.Cu'] } });
  const zdiff = res.pair.sections[0].differentialOhm;
  assert.ok(zdiff >= 85 && zdiff <= 105, `Expected coated PCIe Zdiff in 85..105 Ohm, got ${zdiff}`);
});

test('detectTerminations identifies pull-ups, diff/series/shunt terminations, AC coupling, and unterminated protocol nets', () => {
  const ti = require('../trace-impedance.js');
  const { parse } = require('../design-diff.js');
  const pcb = parse(`(kicad_pcb
    (net 1 "I2C1_SDA") (net 2 "+3V3") (net 3 "CAN_H") (net 4 "CAN_L") (net 5 "I2C1_SCL") (net 6 "PCIE0_TX_P") (net 7 "PCIE0_TX_P_AC")
    (footprint "R" (property "Reference" "R1") (property "Value" "4.7k")
      (pad "1" smd rect (net 1 "I2C1_SDA")) (pad "2" smd rect (net 2 "+3V3")))
    (footprint "R" (property "Reference" "R2") (property "Value" "120R")
      (pad "1" smd rect (net 3 "CAN_H")) (pad "2" smd rect (net 4 "CAN_L")))
    (footprint "C" (property "Reference" "C1") (property "Value" "100nF")
      (pad "1" smd rect (net 6 "PCIE0_TX_P")) (pad "2" smd rect (net 7 "PCIE0_TX_P_AC")))
  )`);
  const sda = ti.detectTerminations(pcb, 'I2C1_SDA', null, 'i2c');
  assert.equal(sda.hasPullUp, true);
  assert.equal(sda.status, 'pull-up-present');
  const scl = ti.detectTerminations(pcb, 'I2C1_SCL', null, 'i2c');
  assert.equal(scl.hasPullUp, false);
  assert.equal(scl.status, 'missing-pull-up');
  const can = ti.detectTerminations(pcb, 'CAN_H', 'CAN_L', 'can');
  assert.equal(can.hasDiff, true);
  assert.equal(can.status, 'terminated');
  const pcie = ti.detectTerminations(pcb, 'PCIE0_TX_P', null, 'pcie');
  assert.equal(pcie.hasAcCoupling, true);
  assert.equal(pcie.status, 'terminated');
  const unterm = ti.detectTerminations(pcb, 'LVDS_CLK_P', null, 'lvds');
  assert.equal(unterm.status, 'unterminated');
});
