const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');

const orcad = require('../orcad-allegro-importer.js');
const cloud = require('../cloud-import.js');
const analysis = require('../analysis-data.js');
const diff = require('../design-diff.js');
const model = require('../design-model.js');
const schRenderer = require('../schematic-renderer.js');
const pcbRenderer = require('../pcb-renderer.js');
const netModel = require('../net-model.js');
const localImport = require('../local-import.js');

test('OrCAD .OPJ project parser extracts schematics, Allegro boards, and PSpice profiles', () => {
  const opj = `
[Design Resources]
".\\main_power.dsn"
[Allegro Netlists]
Board=".\\layout\\main_power.brd"
AsciiExport=".\\layout\\main_power.alg"
[PSpice Resources]
".\\sim\\buck_tran.sim"
".\\sim\\buck_tran.csd"
".\\models\\mosfet.lib"
`;
  const parsed = orcad.parseOpj(opj, 'proj/power.opj');
  assert.equal(parsed.name, 'power');
  assert.deepEqual(parsed.schematics, ['proj/main_power.dsn']);
  assert.deepEqual(parsed.boards, ['proj/layout/main_power.brd', 'proj/layout/main_power.alg']);
  assert.ok(parsed.pspiceFiles.includes('proj/sim/buck_tran.sim'));
  assert.ok(parsed.pspiceFiles.includes('proj/sim/buck_tran.csd'));
  assert.ok(parsed.libraries.includes('proj/models/mosfet.lib'));
});

test('OrCAD EDIF (.edf) schematic converts to KiCad 8 and passes schematic renderer, BoM model, and netlist', () => {
  const edif = `(edif DEMO
    (library MAIN
      (cell RES (cellType GENERIC)
        (view SCH (viewType SCHEMATIC)
          (interface (port P1 (direction INOUT)) (port P2 (direction INOUT)))
        )
      )
    )
    (design TOP
      (cellRef TOP (libraryRef MAIN))
      (contents
        (instance R1
          (viewRef SCH (cellRef RES))
          (transform (origin (pt 200 150)))
          (property Reference (string "R1"))
          (property Value (string "10k"))
          (property "PCB Footprint" (string "R_0603"))
          (property MPN (string "RC0603FR-0710KL"))
        )
        (net VCC (joined (portRef P1 (instanceRef R1)))
          (figure WIRE (path (pointList (pt 180 150) (pt 120 150))))
        )
      )
    )
  )`;
  const conv = orcad.convertDsn(Buffer.from(edif, 'utf8'), 'demo.edf');
  assert.equal(conv.path, 'demo.kicad_sch');
  assert.equal(conv.stats.symbols, 1);
  assert.equal(conv.stats.wires, 1);
  const ast = diff.parse(conv.content);
  const design = schRenderer.build(ast, conv.path);
  assert.ok(design.primitives.length > 0, 'Converted OrCAD schematic renders primitives');
  const proj = model.buildProject([{ path: conv.path, content: conv.content }]);
  const r1 = proj.objects.find((o) => o.kind === 'symbol' && o.reference === 'R1');
  assert.ok(r1, 'BoM / design model sees R1 from OrCAD schematic');
  assert.equal(r1.properties.Value, '10k');
  assert.equal(r1.properties.Footprint, 'R_0603');
  const nets = netModel.build([{ path: conv.path, content: conv.content }], new Map([[conv.path, design]]));
  assert.ok(nets.nets.some((n) => n.name === 'VCC'), 'Net model extracts VCC from OrCAD schematic');
});

test('Allegro ASCII (.alg) board converts to KiCad 8 and passes PCB renderer, 3D stackup, BoM, and netlist', () => {
  const alg = [
    'J!allegro_board!2026!1!MILS!',
    'S!REFDES!SYM_NAME!SYM_X!SYM_Y!SYM_ROTATE!SYM_MIRROR!COMP_VALUE!',
    'S!R1!R_0603!1000!1000!0!NO!10k!',
    'S!U1!QFN16!2000!1000!0!NO!TPS62130!',
    'S!REFDES!PIN_NUMBER!PIN_X!PIN_Y!PAD_WIDTH!PAD_HEIGHT!DRILL_SIZE!PAD_SHAPE!NET_NAME!SYM_MIRROR!',
    'S!R1!1!970!1000!35!35!0!RECT!VBUS!NO!',
    'S!R1!2!1030!1000!35!35!0!RECT!SW_OUT!NO!',
    'S!U1!1!1960!1000!30!30!0!RECT!SW_OUT!NO!',
    'S!SEG_START_X!SEG_START_Y!SEG_END_X!SEG_END_Y!LINE_WIDTH!CLASS!SUBCLASS!NET_NAME!',
    'S!1030!1000!1960!1000!10!ETCH!TOP!SW_OUT!',
    'S!0!0!3000!0!6!BOARD GEOMETRY!OUTLINE!!',
    'S!3000!0!3000!2000!6!BOARD GEOMETRY!OUTLINE!!',
    'S!3000!2000!0!2000!6!BOARD GEOMETRY!OUTLINE!!',
    'S!0!2000!0!0!6!BOARD GEOMETRY!OUTLINE!!',
    'S!VIA_X!VIA_Y!VIA_SIZE!DRILL_SIZE!NET_NAME!',
    'S!1500!1000!24!12!SW_OUT!',
    'S!SUBCLASS!NET_NAME!SHAPE_PTS!',
    'S!BOTTOM!GND!100 100 2900 100 2900 1900 100 1900!'
  ].join('\n');

  const conv = orcad.convertAllegroBoard(Buffer.from(alg, 'utf8'), 'buck.alg');
  assert.equal(conv.path, 'buck.kicad_pcb');
  assert.equal(conv.stats.footprints, 2);
  assert.equal(conv.stats.segments, 1);
  assert.equal(conv.stats.vias, 1);
  assert.equal(conv.stats.zones, 1);

  const ast = diff.parse(conv.content);
  const pcb = pcbRenderer.build(ast, conv.path);
  assert.ok(pcb.primitives.some((p) => p.kind === 'track'), 'PCB renderer produces tracks');
  assert.ok(pcb.primitives.some((p) => p.kind === 'via'), 'PCB renderer produces vias');
  assert.ok(pcb.primitives.some((p) => p.kind === 'zone'), 'PCB renderer produces copper zones');
  assert.ok(pcb.primitives.some((p) => p.layer === 'Edge.Cuts'), 'PCB renderer produces board outline for 3D');

  const proj = model.buildProject([{ path: conv.path, content: conv.content }]);
  assert.ok(proj.objects.some((o) => o.kind === 'footprint' && o.reference === 'U1'), 'BoM model extracts Allegro footprints');
  const nets = netModel.build([{ path: conv.path, content: conv.content }], new Map([[conv.path, pcb]]));
  assert.ok(nets.nets.some((n) => n.name === 'SW_OUT'), 'Net model extracts Allegro nets for cross-probing');
});

test('Allegro binary .BRD detection distinguishes Cadence Allegro from EAGLE XML .BRD', () => {
  const eagleXml = Buffer.from('<?xml version="1.0"?><eagle version="9.6"><drawing><board></board></drawing></eagle>', 'utf8');
  assert.equal(orcad.isAllegroBoard('legacy.brd', eagleXml), false);

  const allegroBin = new Uint8Array(1024);
  const dv = new DataView(allegroBin.buffer);
  dv.setUint32(0, 0x00140900, true); // Allegro 17.4 magic
  const label = Buffer.from('Allegro 17.4\x00TOP\x00BOTTOM\x00GND\x00VBUS\x00R1\x00R_0603\x00U1\x00QFN16\x00');
  allegroBin.set(label, 64);
  assert.equal(orcad.isAllegroBoard('power.brd', allegroBin), true);
  assert.throws(() => orcad.convertAllegroBoard(allegroBin, 'power.brd'), /incomplete Allegro/);
});

test('Allegro placement, rotated pin, net and route follow linked records exactly once', () => {
  const board = Buffer.alloc(0x1800);
  const words = (offset, ...values) => values.forEach((v, i) => board.writeUInt32LE(v >>> 0, offset + i * 4));
  words(0, 0x140900, 0, 1);
  words(0x180, 3);
  words(0x26c, 10000);
  words(0x194, 4);
  let cursor = 0x1200;
  ['J1', 'SCL', '1', 'FPC'].forEach((name, i) => {
    words(cursor, 101 + i);
    board.write(name, cursor + 4);
    cursor = (cursor + 8 + name.length) & ~3;
  });
  words(0x1300, 0x2d,10,0,60,0,0,0,90000,200000,75000,11,0,12);
  words(0x1380, 7,11,0,0,0,0,10,101);
  words(0x1400, 0xc0032,12,0,31,0,0,10,10,0,13,0,0,0,0,0,0,0,195000,85000,205000,95000);
  words(0x1480, 13,13,103,60,0,0,0,0);
  words(0x1500, 43,60,104);
  words(0x1580, 27,30,0,102);
  words(0x1600, 4,31,0,30,12);
  words(0x1680, 0x060005,32,0,31,0,0,0,0,0,0,0,0,0,0,33);
  words(0x1700, 0x215,33,33,32,0,0,1500,200000,90000,300000,90000); // cyclic next link
  words(0x1780, 0xea010024,40,0,0,0,0,0,0,400000,200000);
  const conv = orcad.convertAllegroBoard(board, 'power.brd');
  assert.equal(conv.sourceFormat, 'allegro-brd');
  assert.equal(conv.stats.footprints, 1);
  assert.ok(conv.content.includes('(at 20 -7.5 90)'));
  assert.ok(conv.content.includes('(pad "1" smd rect (at 1.5 0)'));
  assert.ok(conv.content.includes('(net 1 "SCL")'));
  assert.ok(conv.content.includes('(segment (start 20 -9) (end 30 -9) (width 0.15)'));
  assert.equal(conv.content.split('(segment ').length, 2);
  const drawing = pcbRenderer.build(diff.parse(conv.content), conv.path);
  assert.equal(drawing.primitives.filter(p => p.layer === 'Edge.Cuts').length, 4);
  words(0x170c, 999);
  assert.ok(!orcad.convertAllegroBoard(board, 'power.brd').content.includes('(segment '));
});

test('PSpice CSDF (.csd), simulation output (.out), and profile (.sim) parse into waveforms and tables', () => {
  const csd = `#H
SOURCE='PSpice' VERSION='17.4'
TITLE='Buck Transient' ANALYSIS='Transient Analysis'
SWEEPVAR='Time' SWEEPMODE='VAR_STEP'
#N
'V(OUT)' 'I(L1)'
#C 0.00000e+00 2
0.00000e+00:1 0.00000e+00:2
#C 1.00000e-06 2
3.30000e+00:1 1.25000e+00:2
#C 2.00000e-06 2
3.31000e+00:1 1.20000e+00:2
#;`;
  const parsedCsd = analysis.parse('sim/buck.csd', csd);
  assert.equal(parsedCsd.kind, 'PSpice CSDF waveform');
  assert.equal(parsedCsd.family, 'spice');
  assert.equal(parsedCsd.plots.length, 1);
  assert.equal(parsedCsd.plots[0].series.length, 2);
  assert.equal(parsedCsd.plots[0].series[0].points.length, 3);
  assert.equal(parsedCsd.plots[0].series[0].points[1].y, 3.3);

  const out = `
**** BUCK CONVERTER PSPICE OUTPUT ****
SMALL SIGNAL BIAS SOLUTION       TEMPERATURE =   27.000 DEG C
NODE   VOLTAGE     NODE   VOLTAGE
(  IN) 12.0000     ( OUT)  3.3012

TRANSIENT ANALYSIS
TIME        V(OUT)      I(L1)
0.000E+00   0.000E+00   0.000E+00
1.000E-06   3.300E+00   1.250E+00
2.000E-06   3.305E+00   1.220E+00

VOUT_AVG = 3.302V
JOB CONCLUDED
`;
  const parsedOut = analysis.parse('sim/buck.out', out);
  assert.equal(parsedOut.kind, 'PSpice simulation output');
  assert.equal(parsedOut.tables.length, 2);
  assert.equal(parsedOut.tables[0].rows.length, 2);
  assert.equal(parsedOut.plots.length, 1);
  assert.ok(parsedOut.fields.some((f) => f.path.includes('VOUT_AVG')));

  const sim = `
[Profile]
Analysis=Transient
.TRAN 10n 50u
.LIB "mosfet.lib"
`;
  const parsedSim = analysis.parse('sim/buck.sim', sim);
  assert.equal(parsedSim.kind, 'PSpice simulation profile');
  assert.ok(parsedSim.fields.some((f) => f.value.includes('.TRAN')));
});

test('Cloud / Google Drive URL resolution & ZIP extraction feed directly into localImport', async () => {
  const gd1 = cloud.resolveCloudUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing');
  assert.equal(gd1.provider, 'gdrive');
  assert.match(gd1.fetchUrl, /drive\.usercontent\.google\.com\/download\?id=1AbCdEfGhIjKlMnOpQrStUvWxYz/);

  const dbx = cloud.resolveCloudUrl('https://www.dropbox.com/s/abc123/board.alg?dl=0');
  assert.equal(dbx.provider, 'dropbox');
  assert.match(dbx.fetchUrl, /dl=1/);

  const gh = cloud.resolveCloudUrl('https://github.com/org/repo/blob/main/hw/board.alg');
  assert.equal(gh.provider, 'github-raw');
  assert.equal(gh.fetchUrl, 'https://raw.githubusercontent.com/org/repo/main/hw/board.alg');

  assert.throws(() => cloud.resolveCloudUrl('http://insecure.example.com/a.alg'), /https/i);

  // Build a minimal stored ZIP containing an Allegro .alg + PSpice .csd and test extractZipEntries -> localImport
  function makeStoredZip(files) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const [name, content] of files) {
      const nameB = Buffer.from(name, 'utf8'), dataB = Buffer.from(content, 'utf8');
      const local = Buffer.alloc(30 + nameB.length + dataB.length);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0, 8); // stored
      local.writeUInt32LE(dataB.length, 18);
      local.writeUInt32LE(dataB.length, 22);
      local.writeUInt16LE(nameB.length, 26);
      nameB.copy(local, 30);
      dataB.copy(local, 30 + nameB.length);
      locals.push(local);

      const central = Buffer.alloc(46 + nameB.length);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt32LE(dataB.length, 20);
      central.writeUInt32LE(dataB.length, 24);
      central.writeUInt16LE(nameB.length, 28);
      central.writeUInt32LE(offset, 42);
      nameB.copy(central, 46);
      centrals.push(central);
      offset += local.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...locals, ...centrals, eocd]));
  }

  const zipBytes = makeStoredZip([
    ['proj/board.alg', 'J!b!2026!1!MILS!\nS!SEG_START_X!SEG_START_Y!SEG_END_X!SEG_END_Y!LINE_WIDTH!CLASS!SUBCLASS!NET_NAME!\nS!0!0!1000!0!10!ETCH!TOP!VCC!\n'],
    ['proj/sim.csd', "#H\nTITLE='Test' SWEEPVAR='Time'\n#N\n'V(VCC)'\n#C 0 1\n3.3:1\n#;"]
  ]);
  const extracted = await cloud.extractZipEntries(zipBytes);
  assert.equal(extracted.length, 2);
  const { project } = await localImport.readFiles(extracted, { stripFolder: true });
  assert.ok(project.files.some((f) => f.path === 'board.alg' && f.content.includes('(kicad_pcb')));
  assert.ok(project.files.some((f) => f.path === 'sim.csd'));
});
