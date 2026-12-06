const test = require('node:test');
const assert = require('node:assert/strict');
const diff = require('../design-diff.js');
const model = require('../design-model.js');
const analysisData = require('../analysis-data.js');
const workbook = require('../simulation-workbook.js');
const traceImpedance = require('../trace-impedance.js');
const calcTools = require('../calculator-tools.js');
const simulator = require('../circuit-simulator.js');

test('sheet-level DNP and exclusion flags propagate to subsheet symbols when all instances agree', () => {
  const rootSch = `(kicad_sch (version 20250114) (generator "eeschema") (uuid "root-uuid")
    (sheet (at 20 20) (size 40 30) (dnp yes) (in_bom no) (on_board no) (exclude_from_sim yes) (in_pos_files no) (uuid "sheet-1")
      (property "Sheetname" "Filter" (at 20 18 0))
      (property "Sheetfile" "filter.kicad_sch" (at 20 52 0)))
    (sheet (at 80 20) (size 40 30) (uuid "sheet-2")
      (property "Sheetname" "Active" (at 80 18 0))
      (property "Sheetfile" "active.kicad_sch" (at 80 52 0)))
  )`;
  const filterSch = `(kicad_sch (version 20250114) (generator "eeschema") (uuid "filter-uuid")
    (symbol (lib_id "Device:R") (at 50 50 0) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid "r-filt")
      (property "Reference" "R1" (at 50 48 0))
      (property "Value" "10k" (at 50 52 0)))
  )`;
  const activeSch = `(kicad_sch (version 20250114) (generator "eeschema") (uuid "active-uuid")
    (symbol (lib_id "Device:R") (at 50 50 0) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid "r-act")
      (property "Reference" "R2" (at 50 48 0))
      (property "Value" "1k" (at 50 52 0)))
  )`;
  const built = model.buildProject([
    { path: 'root.kicad_sch', content: rootSch },
    { path: 'filter.kicad_sch', content: filterSch },
    { path: 'active.kicad_sch', content: activeSch }
  ]);
  const sheet1 = built.objects.find(o => o.uuid === 'sheet-1');
  assert.equal(sheet1.populated, false);
  assert.equal(sheet1.excludeFromBom, true);
  assert.equal(sheet1.excludeFromBoard, true);
  assert.equal(sheet1.bomExclusions?.simulation, true);
  assert.equal(sheet1.bomExclusions?.position, true);

  const r1 = built.objects.find(o => o.uuid === 'r-filt');
  assert.equal(r1.populated, false);
  assert.equal(r1.populationReason, 'Sheet DNP');
  assert.equal(r1.excludeFromBom, true);
  assert.equal(r1.excludeFromBoard, true);
  assert.equal(r1.bomExclusions?.simulation, true);
  assert.equal(r1.bomExclusions?.position, true);
  assert.equal(r1.inheritedFromSheet, true);

  const r2 = built.objects.find(o => o.uuid === 'r-act');
  assert.equal(r2.populated, true);
  assert.equal(r2.excludeFromBom, false);
  assert.equal(r2.bomExclusions, undefined);
});

test('non-transient AC CSV with dB/phase headers and OP raw results bind cleanly in workbook', () => {
  assert.equal(workbook.kind('freq (Hz)'), 'AC');
  assert.equal(workbook.kind('.noise V(out) V1 dec 10 10 100k'), 'NOISE');
  assert.equal(workbook.kind('Operating Point'), 'OP');
  assert.equal(workbook.kind('.tf V(out) V1'), 'TF');

  const wbk = JSON.stringify({
    version: 8,
    tabs: [{ title: 'AC 1', command: '.ac dec 20 10 1meg', traces: [{ signal: 'V(/out)', trace_type: 517 }] }]
  });
  const acCsv = 'freq;V(/out) (dB);V(/out) (phase)\n10;0;-0.36\n1000;-3.01;-45\n100000;-40;-89.4\n';
  const session = workbook.createSession([
    { path: 'sim.wbk', content: wbk },
    { path: 'sim.csv', content: acCsv }
  ]);
  session.bindResult('tab-0', 'sim.csv', 0);
  const { traces } = session.active();
  assert.equal(traces.length, 2);
  assert.equal(traces[0].mode, 'db');
  assert.equal(traces[0].signal.net, '/out');
  assert.equal(traces[1].mode, 'phase');
  assert.equal(traces[1].axis, 'right');
  assert.equal(workbook.traceValue(traces[0], 1), -3.01);
  assert.equal(workbook.traceValue(traces[1], 1), -45);

  const opRaw = 'Title: OP\nPlotname: Operating Point\nFlags: real\nNo. Variables: 2\nNo. Points: 1\nVariables:\n0 v(out) voltage\n1 i(v1) current\nValues:\n0 2.5\n-0.0025\n';
  const opSession = workbook.createSession([{ path: 'op.raw', content: opRaw }]);
  assert.equal(opSession.tabs[0].analysis, 'OP');
  assert.equal(opSession.active().plot.operatingPoint, true);
});

test('upgraded trace-impedance and calculator-tools match physical reference formulas', () => {
  const delta = traceImpedance.skinDepthMm(1e9);
  assert.ok(delta > 0.002 && delta < 0.0022, '1 GHz copper skin depth ~2.09 um');

  const amp = traceImpedance.ipc2221Ampacity(1.0, 0.035, true, 10);
  assert.ok(amp > 1.5 && amp < 3.5);

  const pair = traceImpedance.differentialPair(0.15, 0.15, { topology: 'microstrip', heightMm: 0.12, copperMm: 0.035, er: 4.2 });
  assert.ok(pair && pair.differentialOhm > 60 && pair.differentialOhm < 120);
  assert.ok(pair.evenModeOhm > pair.oddModeOhm);

  const ms = calcTools.microstrip({ topology: 'microstrip', width: 0.2, height: 0.12, thickness: 35, er: 4.2, lossTangent: 0.02, frequency: 1e9, length: 50 });
  assert.ok(ms.impedance > 45 && ms.impedance < 65);
  assert.ok(ms.totalLossDb > 0);

  const pdn = calcTools.pdn({ voltage: 3.3, ripplePct: 3, stepCurrent: 2, capacitance: 100e-9, esl: 0.6, esr: 0.015, count: 4, frequency: 10e6 });
  assert.ok(Math.abs(pdn.zTarget - 0.0495) < 1e-6);
  assert.ok(Math.abs(pdn.srf - 20.546e6) < 2e5);

  const clr = calcTools.clearance({ layerClass: 'external_coated', voltage: 48 });
  assert.equal(clr.clearanceMm, 0.13);

  const th = calcTools.thermal({ power: 2.5, ambient: 40, rjc: 3, rcs: 0.5, rsa: 15, tjMax: 125 });
  assert.equal(th.tj, 40 + 2.5 * 18.5);
  assert.ok(th.margin > 35);
});

test('browser-native MNA SPICE simulator solves OP, DC, AC Bode, Transient, and all templates', () => {
  // 1. Voltage divider OP
  const op = simulator.simulate('* Divider\nV1 in 0 DC 10\nR1 in out 1k\nR2 out 0 1k\n.op\n.end');
  const vOutRow = op.tables[0].rows.find(r => r[0] === 'V(out)');
  assert.ok(Math.abs(vOutRow[2] - 5.0) < 1e-5);

  // 2. RC Low-Pass AC Bode: fc = 1/(2*pi*1k*100n) = 1591.55 Hz -> -3.01 dB, -45 deg
  const rc = simulator.simulate(simulator.TEMPLATES.rc_lowpass.netlist);
  assert.equal(rc.plots.length, 2);
  const cutoff = rc.metrics.ac['V(out)'].cutoffHighHz;
  assert.ok(Math.abs(cutoff - 1591.55) / 1591.55 < 0.03, `Expected ~1591.55 Hz, got ${cutoff}`);

  // 3. Transient step response at t = tau = 100us -> ~63.2% of 5V = 3.16V
  const tranOut = rc.plots[1].series.find(s => s.name === 'V(out)');
  const atTau = tranOut.points.find(p => p.x >= 100e-6);
  assert.ok(atTau && Math.abs(atTau.y - 3.16) < 0.15, `Expected ~3.16V at tau, got ${atTau?.y}`);

  // 4. All built-in templates simulate without error
  for (const [key, tpl] of Object.entries(simulator.TEMPLATES)) {
    const res = simulator.simulate(tpl.netlist, key + '.cir');
    assert.ok(res.plots.length > 0 || res.tables.length > 0, `Template ${key} produced output`);
  }
});
