const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../design-diff.js');
const fastSI = require('../fast-si.js');

test('2D MoM cross-section solver satisfies physical coupling, impedance, and stripline FEXT invariants', () => {
  const tight = fastSI.solveCrossSectionMoM({
    w1Mm: 0.15, w2Mm: 0.15, gapMm: 0.15, heightMm: 0.12, copperMm: 0.035, er: 4.2, topology: 'microstrip'
  });
  const loose = fastSI.solveCrossSectionMoM({
    w1Mm: 0.15, w2Mm: 0.15, gapMm: 0.60, heightMm: 0.12, copperMm: 0.035, er: 4.2, topology: 'microstrip'
  });
  assert.ok(tight && loose);
  assert.ok(tight.zOddOhm < tight.z0Ohm && tight.z0Ohm < tight.zEvenOhm);
  assert.ok(tight.zDiffOhm < 2 * tight.z0Ohm);
  assert.ok(tight.kb > loose.kb, 'Tighter gap must increase NEXT coupling Kb');
  assert.ok(tight.zDiffOhm < loose.zDiffOhm, 'Tighter gap must reduce differential impedance');
  assert.ok(Math.abs(tight.kf) > 0.001, 'Inhomogeneous microstrip must exhibit non-zero FEXT');

  const stripline = fastSI.solveCrossSectionMoM({
    w1Mm: 0.15, w2Mm: 0.15, gapMm: 0.15, heightMm: 0.355, upperHeightMm: 0.16, lowerHeightMm: 0.16,
    copperMm: 0.035, er: 4.2, topology: 'symmetric-stripline'
  });
  assert.ok(stripline);
  assert.ok(stripline.zOddOhm < stripline.z0Ohm && stripline.z0Ohm < stripline.zEvenOhm);
  assert.ok(Math.abs(stripline.kf) < 1e-6, 'Homogeneous stripline must have near-zero FEXT');
});

test('Fast SI scans coupled neighbors, ranks victims by NEXT/FEXT, checks 3W, and builds 2D/3D/field overlays', () => {
  const pcb = parse(`(kicad_pcb (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (31 "B.Cu" signal))
    (setup (stackup
      (layer "F.Mask" (type "Top Solder Mask") (thickness 0.02) (epsilon_r 3.8))
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "prepreg") (thickness 0.12) (epsilon_r 4.2))
      (layer "In1.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 2" (type "core") (thickness 1.2) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 1 "PCIE0_TX0_P") (net 2 "SPI_CLK") (net 3 "UART_RX") (net 4 "FAR_SIG")
    (segment (start 0 0) (end 40 0) (width 0.15) (layer "F.Cu") (net 1) (uuid "a1"))
    (segment (start 2 0.30) (end 38 0.30) (width 0.15) (layer "F.Cu") (net 2) (uuid "v1"))
    (segment (start 5 -0.75) (end 30 -0.75) (width 0.15) (layer "F.Cu") (net 3) (uuid "v2"))
    (segment (start 0 10.0) (end 40 10.0) (width 0.15) (layer "F.Cu") (net 4) (uuid "v3"))
  )`);

  const res = fastSI.analyze(pcb, { net: 'PCIE0_TX0_P' });
  assert.equal(res.preset.id, 'pcie');
  assert.equal(res.victims.length, 2);
  assert.equal(res.victims[0].net, 'SPI_CLK');
  assert.equal(res.victims[1].net, 'UART_RX');
  assert.ok(res.victims[0].totalMv > res.victims[1].totalMv);
  assert.equal(res.victims[0].pass3W, false);
  assert.equal(res.victims[1].pass3W, true);
  assert.ok(res.summary.s21Db < 0 && res.summary.s11Db < 0);

  const fieldRoute = fastSI.buildOverlayRoute(res, 'field', true);
  assert.equal(fieldRoute.siMode, 'field');
  assert.equal(fieldRoute.elevationPlot3D, true);
  assert.ok(fieldRoute.zonePolygons.length >= 2, 'Field view must emit E/H gap polygons');
  assert.ok(fieldRoute.resistanceProfile.some(s => s.siMeta?.victimNet === 'SPI_CLK'));

  const tdrRoute = fastSI.buildOverlayRoute(res, 'tdr', false);
  assert.equal(tdrRoute.siMode, 'tdr');
  assert.ok(tdrRoute.resistanceProfile.length >= 1);
});

test("0.60.8 Fast SI guard-trace shielding, via-to-via crosstalk, plane void detection, and time-domain waveforms", () => {
  const { parse } = require("../design-diff.js");
  const fastSI = require("../fast-si.js");

  // 1. 3-conductor MoM: grounded guard trace between aggressor & victim reduces Kb/NEXT
  const unshielded = fastSI.solveCrossSectionMoM({ w1Mm: 0.2, w2Mm: 0.2, gapMm: 0.8, heightMm: 0.18, er: 4.2, topology: "microstrip" });
  const shielded = fastSI.solveCrossSectionMoM({ w1Mm: 0.2, w2Mm: 0.2, gapMm: 0.8, heightMm: 0.18, er: 4.2, topology: "microstrip", shieldWidthMm: 0.2 });
  assert.ok(shielded.kb < unshielded.kb * 0.75, "grounded guard trace must attenuate NEXT coupling factor Kb");

  // 2. Full board analysis with guard trace, adjacent signal via pair, and waveform synthesis
  const pcb = `(kicad_pcb
    (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (31 "B.Cu" signal))
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "prepreg") (thickness 0.18) (epsilon_r 4.2))
      (layer "In1.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 2" (type "core") (thickness 1.31) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 1 "CLK_OUT") (net 2 "DATA_VIC") (net 3 "GND") (net 4 "VIA_VIC")
    (segment (start 0 0) (end 20 0) (width 0.2) (layer "F.Cu") (net 1))
    (segment (start 0 0.5) (end 20 0.5) (width 0.2) (layer "F.Cu") (net 3))
    (segment (start 0 1.0) (end 20 1.0) (width 0.2) (layer "F.Cu") (net 2))
    (via (at 20 0) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1))
    (via (at 20 0.8) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 4))
    (zone (net 3) (net_name "GND") (layer "In1.Cu")
      (filled_polygon (layer "In1.Cu") (pts (xy -2 -2) (xy 5 -2) (xy 5 4) (xy -2 4)))
    )
  )`;
  const res = fastSI.analyze(parse(pcb), { net: "CLK_OUT", searchRadiusMm: 1.5 });
  assert.ok(res.summary.shieldedCount >= 1, "GND guard trace between CLK_OUT and DATA_VIC must be detected");
  assert.ok(res.summary.planeVoidCount >= 1, "missing In1.Cu reference pour under midpoint (x=10) must flag planeVoid");
  assert.ok(res.summary.viaCrosstalkCount >= 1, "adjacent signal via pair must be detected in viaCrosstalk");
  const wf = fastSI.computeCrosstalkWaveform(res.windows[0], res.inputs, 48);
  assert.equal(wf.tPs.length, 48);
  assert.ok(Math.max(...wf.nextMv) > 0, "NEXT time-domain waveform must have positive pulse");
});

test("0.60.8 Fast PI multi-sink loads, per-via current ranking, and hot-copper thermal coupling", () => {
  const { parse } = require("../design-diff.js");
  const fastPI = require("../fast-pi.js");
  const pcb = `(kicad_pcb
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
    (net 1 "VCC")
    (segment (start 0 0) (end 10 0) (width 1.0) (layer "F.Cu") (net 1))
    (via (at 5 0) (size 0.8) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1))
    (segment (start 5 0) (end 10 0) (width 1.0) (layer "B.Cu") (net 1))
  )`;
  const ast = parse(pcb);
  const layers = [{ name: "F.Cu", zMm: 0, thicknessMm: 0.035 }, { name: "B.Cu", zMm: 1.6, thicknessMm: 0.035 }];
  const cold = fastPI.solveAdaptive(ast, {
    net: 1, layers, conductivitySm: 58e6, sourceVoltageV: 5.0, viaPlatingMm: 0.025,
    source: { x: 0.2, y: 0, layer: "F.Cu" },
    sinks: [
      { x: 9.8, y: 0, layer: "F.Cu", currentA: 1.5, label: "Load Top" },
      { x: 9.8, y: 0, layer: "B.Cu", currentA: 1.0, label: "Load Bot" }
    ]
  });
  assert.equal(cold.sinkResults.length, 2);
  assert.ok(Math.abs(cold.currentA - 2.5) < 1e-9, "total current must equal sum of multi-sink currents");
  assert.ok(cold.viaSummary.length === 1 && Math.abs(cold.viaSummary[0].absCurrentA - 1.0) < 0.05, "via must carry Load Bot current (~1 A)");

  const hot = fastPI.solveAdaptive(ast, {
    net: 1, layers, conductivitySm: 58e6, sourceVoltageV: 5.0, viaPlatingMm: 0.025, thermalCoupling: true,
    source: { x: 0.2, y: 0, layer: "F.Cu" },
    sinks: [
      { x: 9.8, y: 0, layer: "F.Cu", currentA: 1.5, label: "Load Top" },
      { x: 9.8, y: 0, layer: "B.Cu", currentA: 1.0, label: "Load Bot" }
    ]
  });
  assert.equal(hot.thermalCoupled, true);
  assert.ok(hot.peakTempC > 25, "hot-copper feedback must raise peak copper temperature above ambient");
  assert.ok(hot.dropV > cold.dropV, "hot-copper resistivity increase must raise voltage drop");
});

function coupledBoard({ fill = "", guard = "", copper = 0.035 } = {}) {
  return fastSI.analyze(parse(`(kicad_pcb
    (layers (0 "F.Cu" signal) (31 "B.Cu" power))
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness ${copper}))
      (layer "dielectric 1" (type "core") (thickness 0.18) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))))
    (net 1 "CLK") (net 2 "DATA") (net 3 "GND") (net 4 "VDD")
    (segment (start 0 0) (end 10 0) (width 0.2) (layer "F.Cu") (net 1))
    (segment (start 10 1) (end 0 1) (width 0.2) (layer "F.Cu") (net 2))
    ${guard}
    ${fill && `(zone (net 3) (layer "B.Cu") (filled_polygon (layer "B.Cu") (pts ${fill})))`}
  )`), { net: "CLK", searchRadiusMm: 1.5, riseTimePs: 200 });
}

test("Reference sampling distinguishes missing data, concave notches and covered aggressors", () => {
  const unknown = coupledBoard();
  assert.equal(unknown.summary.uncheckedReferenceCount, 1);
  assert.equal(unknown.summary.planeVoidCount, 0);
  const covered = coupledBoard({ fill: "(xy -1 -1) (xy 11 -1) (xy 11 0.2) (xy -1 0.2)" });
  assert.equal(covered.windows[0].missedSamples, 0);
  // A notch at x=1..3, beyond the 256-point display cap. The midpoint is covered.
  const edge = Array.from({ length: 260 }, (_, i) => `(xy ${-1 + i / 25} -1)`).join(" ");
  const notch = coupledBoard({ fill: `${edge} (xy 11 -1) (xy 11 2) (xy 4 2)
    (xy 4 -0.5) (xy 0 -0.5) (xy 0 2) (xy -1 2)` });
  assert.equal(notch.summary.planeVoidCount, 1);
  assert.equal(notch.windows[0].missedSamples, 2);
  assert.ok(Math.abs(notch.summary.peakNextMv / covered.summary.peakNextMv - 1.14) < 1e-9);
});

test("Only a spanning ground guard earns shielding credit, including reversed routes", () => {
  const unguarded = coupledBoard();
  const solve = (start, end, net = 3) => coupledBoard({
    guard: `(segment (start ${start}) (end ${end}) (width 0.2) (layer "F.Cu") (net ${net}))`
  });
  for (const result of [solve("4 0.5", "6 0.5"), solve("5 0.3", "5 0.7"), solve("0 0.5", "10 0.5", 4)]) {
    assert.equal(result.summary.shieldedCount, 0);
    assert.equal(result.summary.peakNextMv, unguarded.summary.peakNextMv);
  }
  const shielded = solve("10 0.5", "0 0.5");
  assert.equal(shielded.summary.shieldedCount, 1);
  assert.ok(shielded.summary.peakNextMv < unguarded.summary.peakNextMv);
});

test("Changing board copper thickness invalidates both coupled and isolated cross sections", () => {
  const thin = coupledBoard();
  const thick = coupledBoard({ copper: 0.07 });
  const expected = fastSI.solveCrossSectionMoM({
    w1Mm: 0.2, gapMm: 0.8, heightMm: 0.18, copperMm: 0.07, er: 4.2
  });
  assert.ok(Math.abs(thick.windows[0].z0Ohm - expected.z0Ohm) < 1e-8);
  assert.ok(thick.summary.avgZ0Ohm < thin.summary.avgZ0Ohm);
  assert.equal(coupledBoard().summary.avgZ0Ohm, thin.summary.avgZ0Ohm);
});

function usbPairBoard(mateY=0.32, width=0.15) {
  return parse(`(kicad_pcb (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
    (setup (stackup (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "core") (thickness 0.15) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))))
    (net 1 "/USB_DP") (net 2 "/USB_DM") (net 3 "CLK")
    (segment (start 0 0)(end 20 0)(width 0.15)(layer "F.Cu")(net 1))
    (segment (start 18 ${mateY})(end 2 ${mateY})(width ${width})(layer "F.Cu")(net 2))
    (segment (start 2 0.7)(end 18 0.7)(width 0.15)(layer "F.Cu")(net 3))
    (via (at 0 0)(layers "F.Cu" "B.Cu")(net 1))
    (via (at 0 0.4)(layers "F.Cu" "B.Cu")(net 2)))`);
}
test('Fast SI separates intended pair coupling from external trace and via noise on both legs',()=>{
  const board=usbPairBoard();
  const r=fastSI.analyze(board,{net:'/USB_DP',searchRadiusMm:0.4,targetZdiff:120,tolerancePct:1});
  assert.equal(r.pair.mate,'/USB_DM');
  assert.deepEqual(r.victims.map(v=>v.net),['CLK']);
  assert.equal(r.victims[0].peakWindow.aggressorNet,'/USB_DM');
  assert.equal(r.viaCrosstalk.length,0);
  assert.equal(r.summary.windowCount,1);
  assert.equal(r.pair.lengthSkewMm,4);
  assert.equal(r.impedance.checkedMm,16);
  assert.equal(r.impedance.outsideMm,16);
  assert.equal(r.impedance.worst.zDiffOhm,2*r.impedance.worst.oddOhm);
  assert.ok(Math.abs(r.impedance.worst.gapMm-.17)<1e-6);
  const reverse=fastSI.analyze(board,{net:'/USB_DM',searchRadiusMm:0.4});
  assert.equal(r.impedance.worst.zDiffOhm,reverse.impedance.worst.zDiffOhm);
  const route=fastSI.buildOverlayRoute(r,'tdr');
  assert.deepEqual(route.resistanceProfile.map(s=>s.siMeta.net),['/USB_DP','/USB_DM']);
  assert.equal(route.resistanceOhm,r.impedance.worst.mismatchOhm);
});
test('Fast SI impedance targets prefer overrides, then compatible tuning, guide and preset',()=>{
  const tuningProfile={kind:'differential',targetOhms:93,name:'USB pair',layers:new Map([['F.Cu',{widthMm:.15,gapMm:.25}]])};
  const options={net:'/USB_DP',tuningProfile,protocol:{label:'USB',zdiff:[81,99]}};
  const measured=fastSI.analyze(usbPairBoard(),options).impedance;
  assert.equal(measured.target.nominal,93);
  assert.equal(measured.geometryMismatchMm,16);
  assert.equal(measured.uncheckedMm,16);
  assert.equal(measured.assumed,false);
  assert.equal(fastSI.analyze(usbPairBoard(),{...options,targetZdiff:110}).impedance.target.nominal,110);
  assert.equal(fastSI.analyze(usbPairBoard(),{...options,tuningProfile:null}).impedance.target.nominal,90);
  const single=fastSI.analyze(usbPairBoard(),{net:'/USB_DP',pairNet:'',tuningProfile:{kind:'single-ended',targetOhms:48,name:'RF'}});
  assert.equal(single.inputs.targetZ0,48);
  assert.equal(single.impedance.checkedMm,20);
  assert.ok(single.victims.some(v=>v.net==='/USB_DM'));
  assert.equal(single.viaCrosstalk.length,1);
});
test('unsupported and ambiguous pairs do not fabricate impedance',()=>{
  for(const b of [usbPairBoard(5),usbPairBoard(.35,.25)]){
    const r=fastSI.analyze(b,{net:'/USB_DP'});
    assert.equal(r.impedance.worst,null);
    assert.equal(fastSI.buildOverlayRoute(r,'tdr').resistanceProfile.length,0);
  }
  assert.equal(fastSI.autoPartner(['USB_DP','USB_DM','USB_DN'],'USB_DP'),'');
  assert.throws(()=>fastSI.analyze(usbPairBoard(),{net:'CLK',pairNet:'CLK'}),/distinct/);
});

test('Fast EMI samples both legs, excludes zone proxies and checks stitching spans only on demand',()=>{
  const ast=parse('(kicad_pcb (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (31 "B.Cu" signal)) '+
    '(setup (stackup (layer "F.Cu" (type "copper")) (layer "In1.Cu" (type "copper")) (layer "B.Cu" (type "copper")))) '+
    '(net 1 "D_P") (net 2 "D_N") (net 3 "/IO/GND") '+
    '(segment (start -5 0) (end 5 0) (width 0.2) (layer "F.Cu") (net 1)) '+
    '(segment (start -5 1) (end 5 1) (width 0.2) (layer "F.Cu") (net 2)) '+
    '(via (at -5 0) (layers "F.Cu" "B.Cu") (net 1)) '+
    '(via (at -5 0.2) (layers "F.Cu" "In1.Cu") (net 3)) '+
    '(via (at -5 -1) (layers "B.Cu" "F.Cu") (net 3)) '+
    '(zone (net 3) (layer "In1.Cu") (filled_polygon (layer "In1.Cu") (pts (xy -6 -1) (xy 0 -1) (xy 0 2) (xy -6 2)))))');
  const result=fastSI.analyze(ast,{net:'D_P',pairNet:'D_N'});
  assert.equal(result.emi,undefined);
  const emi=fastSI.screenEMI(ast,result,0.5);
  assert.equal(emi.checkedMm,20);
  assert.equal(emi.exposedMm,10);
  assert.equal(emi.missingVias,1);
  assert.equal(emi.findings[0].x,2.5);
  assert.equal(fastSI.screenEMI(ast,result,1).missingVias,0);
  assert.throws(()=>fastSI.screenEMI(ast,result,0),/radius/);
  const missing=fastSI.screenEMI(ast.filter(n=>n[0]!=='zone'),result);
  assert.equal(missing.unknownMm,20);
  assert.equal(missing.checkedMm,0);
});

test('Fast Interference Check only mounts EMI controls with a development opt-in', () => {
  const panel = require('../fast-si-panel.js');
  class Element {
    children = [];
    get options() { return this.children; }
    setAttribute(key, value) { this[key] = value; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
  }
  for (const flags of [{}, {experimentalSI: true}]) {
    const host = new Element();
    panel.open({createElement: () => new Element()}, {host, ast: parse('(kicad_pcb)'), ...flags});
    const [surface] = host.children;
    assert.equal(surface['aria-label'], 'Fast Interference Check');
    assert.equal(surface.children.some(el => el.className === 'fast-si-sections'), flags.experimentalSI === true);
  }
});
