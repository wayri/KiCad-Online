const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../design-diff.js");
const fastSI = require("../fast-si.js");
const fastPI = require("../fast-pi.js");
const ti = require("../trace-impedance.js");

function makeMixedBoard({ gapMm = 0.15, layer = "F.Cu" } = {}) {
  const w = 0.2;
  const yVic = w + gapMm; // edge-to-edge gap = gapMm
  const isInner = layer === "In1.Cu";
  const layersDecl = isInner
    ? `(layers (0 "F.Cu" signal) (1 "In1.Cu" signal) (2 "In2.Cu" power) (31 "B.Cu" signal))`
    : `(layers (0 "F.Cu" signal) (31 "B.Cu" signal))`;
  const stackupDecl = isInner
    ? `(stackup
        (layer "F.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 1" (type "prepreg") (thickness 0.18) (epsilon_r 4.2))
        (layer "In1.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 2" (type "core") (thickness 0.18) (epsilon_r 4.2))
        (layer "In2.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 3" (type "prepreg") (thickness 0.18) (epsilon_r 4.2))
        (layer "B.Cu" (type "copper") (thickness 0.035))
      )`
    : `(stackup
        (layer "F.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 1" (type "core") (thickness 0.18) (epsilon_r 4.2))
        (layer "B.Cu" (type "copper") (thickness 0.035))
      )`;
  return parse(`(kicad_pcb (version 20240108)
    (setup ${stackupDecl})
    ${layersDecl}
    (net 0 "")
    (net 1 "SIG_A")
    (net 2 "SIG_V")
    (net 3 "GND")
    (segment (start 0 0) (end 20 0) (width ${w}) (layer "${layer}") (net 1))
    (segment (start 0 ${yVic}) (end 20 ${yVic}) (width ${w}) (layer "${layer}") (net 2))
    (via (at 20 0) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1))
    (zone (net 1) (net_name "SIG_A") (layer "${layer}")
      (filled_polygon (layer "${layer}") (pts (xy 20 -1) (xy 24 -1) (xy 24 1) (xy 20 1))))
    (footprint "R1" (at 0 0)
      (pad "1" smd rect (at 0 0) (size 1.0 0.8) (layers "F.Cu") (net 1 "SIG_A")))
  )`);
}

test("Fast SI auto-applies 2W and 3W spacing rules and honors manual spacingRule selection", () => {
  // w = 0.2 mm: gap = 0.15 mm violates BOTH 2W (< 0.2 mm) and 3W (< 0.4 mm)
  const tightAst = makeMixedBoard({ gapMm: 0.15 });
  const autoRes = fastSI.analyze(tightAst, { net: "SIG_A" });
  assert.equal(autoRes.summary.spacingRule, "auto");
  assert.ok(autoRes.summary.rule2WViolations >= 1, "expected 2W violation for gap < 1W");
  assert.ok(autoRes.summary.rule3WViolations >= 1, "expected 3W violation for gap < 2W");
  assert.equal(autoRes.victims[0].pass2W, false);
  assert.equal(autoRes.victims[0].pass3W, false);

  // w = 0.2 mm: gap = 0.25 mm passes 2W (>= 0.2 mm) but violates 3W (< 0.4 mm)
  const midAst = makeMixedBoard({ gapMm: 0.25 });
  const res2W = fastSI.analyze(midAst, { net: "SIG_A", spacingRule: "2w" });
  const res3W = fastSI.analyze(midAst, { net: "SIG_A", spacingRule: "3w" });
  assert.equal(res2W.summary.rule2WViolations, 0);
  assert.equal(res2W.summary.activeSpacingViolations, 0);
  assert.equal(res2W.victims[0].pass2W, true);
  assert.equal(res2W.victims[0].spacingPass, true);
  assert.ok(res3W.summary.rule3WViolations >= 1);
  assert.ok(res3W.summary.activeSpacingViolations >= 1);
  assert.equal(res3W.victims[0].spacingPass, false);

  // Hotspots overlay includes active spacing violations
  const overlay = fastSI.buildOverlayRoute(res3W, "hotspots", false);
  assert.ok(overlay.resistanceProfile.some(p => p.siMeta?.pass3W === false));
});

test("Fast SI Kirschning-Jansen microstrip FEXT vs homogeneous stripline FEXT and full mixed-copper RLCG", () => {
  const micro = fastSI.solveCrossSectionMoM({
    w1Mm: 0.2, w2Mm: 0.2, gapMm: 0.2, heightMm: 0.18, copperMm: 0.035, er: 4.2, topology: "microstrip"
  });
  assert.ok(micro.erEffOdd < micro.erEffEven, "microstrip odd mode must see lower permittivity than even mode");
  assert.ok(Math.abs(micro.kf) > 0.005, "inhomogeneous microstrip must exhibit non-zero FEXT coupling factor");

  const strip = fastSI.solveCrossSectionMoM({
    w1Mm: 0.2, w2Mm: 0.2, gapMm: 0.2, heightMm: 0.395, lowerHeightMm: 0.18, upperHeightMm: 0.18, copperMm: 0.035, er: 4.2, topology: "symmetric-stripline"
  });
  assert.ok(Math.abs(strip.kf) < 1e-6, `homogeneous stripline must have near-zero FEXT (got ${strip.kf})`);
  assert.ok(strip.kb > 0.01, "stripline must still have positive NEXT coupling");

  // Full mixed-copper RLCG across traces + zones + vias + pads
  const ast = makeMixedBoard({ gapMm: 0.2 });
  const res = fastSI.analyze(ast, { net: "SIG_A", freqGHz: 1.0 });
  assert.ok(res.rlcg, "rlcg summary must be present");
  assert.ok(res.rlcg.totalRDcOhm > 0);
  assert.ok(res.rlcg.totalRAcOhm >= res.rlcg.totalRDcOhm);
  assert.ok(res.rlcg.totalLNh > 0);
  assert.ok(res.rlcg.totalCPf > 0);
  assert.ok(res.rlcg.totalGUs > 0);
  assert.equal(res.rlcg.breakdown.tracks.count, 1);
  assert.equal(res.rlcg.breakdown.zones.count, 1);
  assert.equal(res.rlcg.breakdown.vias.count, 1);
  assert.equal(res.rlcg.breakdown.pads.count, 1);
  assert.ok(res.rlcg.breakdown.pads.cPf > 0);
  assert.ok(res.rlcg.breakdown.zones.cPf > 0);
  assert.ok(res.rlcg.breakdown.vias.lNh > 0);

  // Refined field overlay enforces spatial separation between trace magnetic rings
  const fieldOv = fastSI.buildOverlayRoute(res, "field", false);
  const traceRings = fieldOv.siMagneticRings.filter(r => r.kind === "trace-ring");
  assert.ok(traceRings.length >= 1);
  for (let i = 0; i < traceRings.length; i++) {
    for (let j = i + 1; j < traceRings.length; j++) {
      const d = Math.hypot(traceRings[i].at[0] - traceRings[j].at[0], traceRings[i].at[1] - traceRings[j].at[1]);
      assert.ok(d >= 0.9, `trace rings should not overlap (dist=${d})`);
    }
  }
});

test("Fast DC Drop resolves string-named pad nets, custom/trapezoid pads, and merged pads+zones+traces", () => {
  const ast = parse(`(kicad_pcb (version 20240108)
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
    (net 0 "")
    (net 1 "PWR_3V3")
    (footprint "U1" (at 1 1)
      (pad "1" smd custom (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "PWR_3V3")
        (primitives (gr_rect (start 0 -0.5) (end 2.5 0.5)))))
    (zone (net 1) (net_name "PWR_3V3") (layer "F.Cu")
      (filled_polygon (layer "F.Cu") (pts (xy 3 0) (xy 8 0) (xy 8 2) (xy 3 2))))
    (segment (start 8 1) (end 12 1) (width 1.0) (layer "F.Cu") (net 1))
    (footprint "J1" (at 12.5 1)
      (pad "1" thru_hole rect (at 0 0) (size 1.6 1.6) (drill 0.4) (layers "*.Cu") (net 1 "PWR_3V3")))
  )`);
  const layers = [
    { name: "F.Cu", zMm: 0, thicknessMm: 0.035 },
    { name: "B.Cu", zMm: 1.6, thicknessMm: 0.035 }
  ];
  // 1. Full 2.5D Fast PI with string net name "PWR_3V3" (must resolve numeric-ID segments/zones AND custom/PTH pads!)
  const piRes = fastPI.solveAdaptive(ast, {
    net: "PWR_3V3",
    layers,
    conductivitySm: 58000000,
    sourceVoltageV: 3.3,
    currentA: 1.0,
    viaPlatingMm: 0.025,
    source: { x: 1, y: 1, layer: "F.Cu" },
    sink: { x: 12.5, y: 1, layer: "B.Cu" }
  });
  assert.ok(piRes.resistanceOhm > 0 && piRes.resistanceOhm < 0.2, `expected realistic DC resistance (got ${piRes.resistanceOhm})`);
  assert.ok(piRes.voltageV < 3.3 && piRes.voltageV > 3.0);

  // 2. Inline Fast DC Drop (trace-impedance.js) clamping & routing across merged pads + zone + trace + PTH pad
  const clampedStart = ti.clampPointToNet(ast, "PWR_3V3", { x: 1.05, y: 1.02, layer: "F.Cu" });
  const clampedEnd = ti.clampPointToNet(ast, "PWR_3V3", { x: 12.5, y: 1.0, layer: "B.Cu" });
  assert.equal(clampedStart.kind, "pad");
  assert.equal(clampedEnd.kind, "pad");
  const route = ti.routeResistanceBetween(ast, "PWR_3V3", clampedStart, clampedEnd);
  assert.ok(route, "inline Fast DC Drop must connect merged custom pad -> zone -> trace -> PTH pad on B.Cu");
  assert.ok(route.resistanceOhm > 0 && route.resistanceOhm < 0.2);
  assert.ok(route.viaCount >= 1, "PTH pad must register as vertical plated transition");
});
