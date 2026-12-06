const test = require('node:test');
const assert = require('node:assert/strict');
const simModels = require('../sim-models.js');
const extractor = require('../kicad-circuit-extractor.js');
const simulator = require('../circuit-simulator.js');
const siEngine = require('../si-engine.js');

test('sim-models parses KiCad shorthand values and resolves internal device models', () => {
  assert.equal(simModels.parseKiCadValue('4k7'), 4700);
  assert.ok(Math.abs(simModels.parseKiCadValue('100nF') - 1e-7) < 1e-18);
  assert.ok(Math.abs(simModels.parseKiCadValue('2u2') - 2.2e-6) < 1e-18);
  assert.equal(simModels.parseKiCadValue('1M5'), 1.5e6);
  assert.equal(simModels.parseKiCadValue('3V3'), 3.3);
  assert.equal(simModels.parseKiCadValue('10R'), 10);

  assert.equal(simModels.resolveModel('MMBT3904').name, '2N3904');
  assert.equal(simModels.resolveModel('LM358DR').name, 'LM358');
  assert.equal(simModels.resolveModel('1N4148W').name, '1N4148');
  assert.equal(simModels.resolveModel('2N7002K').name, '2N7002');
});

test('kicad-circuit-extractor inherits a KiCad schematic, honors DNP/exclude_from_sim, and simulates end-to-end', () => {
  const sch = `(kicad_sch (version 20250114) (generator "eeschema") (uuid "root-1")
    (lib_symbols
      (symbol "Device:R" (symbol "Device:R_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1"))
        (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))))
      (symbol "Device:C" (symbol "Device:C_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1"))
        (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2"))))
    )
    (symbol (lib_id "Device:R") (at 50 50 90) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid "r1")
      (property "Reference" "R1" (at 50 47 0))
      (property "Value" "1k" (at 50 53 0)))
    (symbol (lib_id "Device:C") (at 70 60 0) (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid "c1")
      (property "Reference" "C1" (at 73 58 0))
      (property "Value" "100nF" (at 73 62 0)))
    (symbol (lib_id "Device:R") (at 90 60 0) (unit 1) (in_bom yes) (on_board yes) (dnp yes) (uuid "r-dnp")
      (property "Reference" "R2" (at 93 58 0))
      (property "Value" "100" (at 93 62 0)))
    (symbol (lib_id "Device:C") (at 110 60 0) (unit 1) (in_bom yes) (on_board yes) (exclude_from_sim yes) (uuid "c-nosim")
      (property "Reference" "C2" (at 113 58 0))
      (property "Value" "10uF" (at 113 62 0)))
    (wire (pts (xy 46.19 50) (xy 30 50)) (uuid "w-in"))
    (label "IN" (at 30 50 0) (uuid "l-in"))
    (wire (pts (xy 53.81 50) (xy 70 50) (xy 70 56.19)) (uuid "w-out"))
    (label "OUT" (at 70 50 0) (uuid "l-out"))
    (wire (pts (xy 70 63.81) (xy 70 75)) (uuid "w-gnd"))
    (label "GND" (at 70 75 0) (uuid "l-gnd"))
  )`;

  const inherited = extractor.extractFromProject([{ path: 'filter.kicad_sch', content: sch }]);
  assert.equal(inherited.components.length, 2);
  assert.deepEqual(inherited.components.map(c => c.reference).sort(), ['C1', 'R1']);
  assert.equal(inherited.excluded.length, 2);
  assert.ok(inherited.excluded.some(e => e.reference === 'R2' && e.reason === 'DNP'));
  assert.ok(inherited.excluded.some(e => e.reference === 'C2' && /simulation/i.test(e.reason)));

  const netlist = inherited.composeNetlist({
    stimuli: [{ node: 'IN', dc: 0, acMag: 1 }],
    analyses: ['.ac dec 40 10 1meg']
  });
  const simRes = simulator.simulate(netlist, 'filter-inherited.cir');
  const fc = simRes.metrics.ac['V(OUT)'].cutoffHighHz;
  assert.ok(Math.abs(fc - 1591.55) / 1591.55 < 0.03, `Expected ~1591.55 Hz from inherited KiCad filter, got ${fc}`);
});

test('nonlinear MNA solver handles diodes, Zeners, BJTs (OP + AC), MOSFETs (DC), Op-Amps, and all templates', () => {
  // 1N4148 forward drop
  const dRes = simulator.simulate('* Diode\nV1 in 0 DC 5\nR1 in a 1k\nD1 a 0 1N4148\n.op\n.end');
  const va = dRes.tables[0].rows.find(r => r[0] === 'V(a)')[2];
  assert.ok(va > 0.55 && va < 0.85, `Expected 1N4148 Vf ~0.68V, got ${va}`);

  // BZX84C5V1 Zener regulation
  const zRes = simulator.simulate('* Zener\nV1 in 0 DC 12\nR1 in out 1k\nD1 0 out BZX84C5V1\n.op\n.end');
  const vz = zRes.tables[0].rows.find(r => r[0] === 'V(out)')[2];
  assert.ok(vz > 4.9 && vz < 5.3, `Expected 5.1V Zener regulation, got ${vz}`);

  // 2N3904 CE Amplifier OP + Small-Signal AC gain
  const bjt = simulator.simulate(simulator.TEMPLATES.bjt_ce_amp.netlist);
  assert.equal(bjt.tables.length, 1);
  assert.equal(bjt.plots.length, 1);
  const colPeakDb = bjt.metrics.ac['V(col)'].peakGainDb;
  // Input is 1mV (-60 dBV), so > -25 dBV means > 35 dB voltage gain!
  assert.ok(colPeakDb > -30, `Expected strong CE amplifier AC gain, got ${colPeakDb} dBV`);

  // 2N7002 NMOS DC sweep
  const mos = simulator.simulate(simulator.TEMPLATES.mosfet_switch.netlist);
  const drain = mos.plots[0].series.find(s => s.name === 'V(drain)').points;
  assert.ok(drain[0].y > 4.9 && drain.at(-1).y < 0.5, 'NMOS inverter should switch from ~5V to <0.5V');

  // All 8 built-in templates run cleanly
  for (const [key, tpl] of Object.entries(simulator.TEMPLATES)) {
    const out = simulator.simulate(tpl.netlist, key + '.cir');
    assert.ok(out.plots.length > 0 || out.tables.length > 0, `Template ${key} failed to produce output`);
  }
});

test('si-engine extracts RLGC parasitics, simulates TDR, Eye Diagram, and multi-net wavefront timeline', () => {
  const sections = [
    { layer: 'F.Cu', lengthMm: 40, z0: 50, delayPs: 256, rOhm: 1.6, lNh: 12.8, cPf: 5.12 },
    { layer: 'F.Cu→In2.Cu', lengthMm: 1.2, z0: 40, delayPs: 18, rOhm: 0.01, lNh: 0.72, cPf: 0.45, isVia: true },
    { layer: 'In2.Cu', lengthMm: 40, z0: 52, delayPs: 260, rOhm: 1.8, lNh: 13.5, cPf: 5.0 }
  ];

  const extracted = siEngine.extractRouteParasitics(sections, { riseTimePs: 80 });
  assert.ok(extracted.segmentCount >= 4);
  assert.ok(extracted.subcktLines.length > 10);

  const tdr = siEngine.simulateTDR(sections, { riseTimePs: 50, rLoad: 50, zRef: 50 });
  assert.ok(tdr.roundTripPs > 1000);
  assert.ok(tdr.minZ < 48 && tdr.maxZ >= 50);

  const eye = siEngine.simulateEyeDiagram(sections, { dataRateGbps: 2.0, riseTimePs: 80, rDriver: 50, rTerm: 50, cLoadPf: 1.0 });
  assert.ok(eye.tracesV.length > 50);
  assert.ok(eye.eyeHeightV > 0.25, `Expected open eye height > 0.25V, got ${eye.eyeHeightV}`);
  assert.ok(eye.eyeWidthUi > 0.5, `Expected open eye width > 0.5 UI, got ${eye.eyeWidthUi}`);
  assert.equal(eye.maskPass, true);

  const timeline = siEngine.createWavefrontTimeline([
    { net: 'CLK_P', segments: [{ start: [0, 0], end: [50, 0], layer: 'F.Cu', lengthMm: 50, delayPs: 320 }] },
    { net: 'DATA_0', segments: [{ start: [0, 10], end: [60, 10], layer: 'In2.Cu', lengthMm: 60, delayPs: 400 }] }
  ]);
  assert.equal(timeline.skewPs, 80);
  const mid = timeline.sampleAt(320);
  assert.equal(mid[0].arrived, true);
  assert.equal(mid[1].arrived, false);
  assert.ok(Math.abs(mid[1].x - 48) < 1e-6);
});
