"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { parse } = require("../design-diff.js");
const ti = require("../trace-impedance.js");

function makeSgmii4LayerBoard() {
  const src = `(kicad_pcb (version 20240108) (generator "test")
    (general (thickness 1.6))
    (layers
      (0 "F.Cu" signal)
      (1 "In1.Cu" power)
      (2 "In2.Cu" signal)
      (31 "B.Cu" power)
    )
    (setup
      (stackup
        (layer "F.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 1" (type "prepreg") (thickness 0.15) (epsilon_r 4.2))
        (layer "In1.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 2" (type "core") (thickness 0.25) (epsilon_r 4.2))
        (layer "In2.Cu" (type "copper") (thickness 0.035))
        (layer "dielectric 3" (type "prepreg") (thickness 0.25) (epsilon_r 4.2))
        (layer "B.Cu" (type "copper") (thickness 0.035))
      )
    )
    (net 0 "")
    (net 1 "OBC1_SGMII_RX_P")
    (net 2 "OBC1_SGMII_RX_N")
    (footprint "Conn" (layer "F.Cu") (at 0 0)
      (property "Reference" "J1")
      (pad "1" thru_hole circle (at 0 0) (size 1.0 1.0) (drill 0.5) (layers "*.Cu" "*.Mask") (net 1 "OBC1_SGMII_RX_P") (uuid "p1"))
      (pad "2" thru_hole circle (at 0 0.4) (size 1.0 1.0) (drill 0.5) (layers "*.Cu" "*.Mask") (net 2 "OBC1_SGMII_RX_N") (uuid "p2"))
    )
    (footprint "IC" (layer "F.Cu") (at 40 0)
      (property "Reference" "U1")
      (pad "1" smd rect (at 0 0) (size 0.5 0.5) (layers "F.Cu") (net 1 "OBC1_SGMII_RX_P") (uuid "p3"))
      (pad "2" smd rect (at 0 0.4) (size 0.5 0.5) (layers "F.Cu") (net 2 "OBC1_SGMII_RX_N") (uuid "p4"))
    )
    (segment (start 0 0) (end 15 0) (width 0.18) (layer "F.Cu") (net 1) (uuid "s1"))
    (via (at 15 0) (size 0.45) (drill 0.2) (layers "F.Cu" "B.Cu") (net 1) (uuid "v1"))
    (segment (start 15 0) (end 30 0) (width 0.16) (layer "In2.Cu") (net 1) (uuid "s2"))
    (via (at 30 0) (size 0.45) (drill 0.2) (layers "F.Cu" "B.Cu") (net 1) (uuid "v2"))
    (segment (start 30 0) (end 40 0) (width 0.18) (layer "F.Cu") (net 1) (uuid "s3"))

    (segment (start 0 0.4) (end 15 0.4) (width 0.18) (layer "F.Cu") (net 2) (uuid "s4"))
    (via (at 15 0.4) (size 0.45) (drill 0.2) (layers "F.Cu" "B.Cu") (net 2) (uuid "v3"))
    (segment (start 15 0.4) (end 30 0.4) (width 0.16) (layer "In2.Cu") (net 2) (uuid "s5"))
    (via (at 30 0.4) (size 0.45) (drill 0.2) (layers "F.Cu" "B.Cu") (net 2) (uuid "v4"))
    (segment (start 30 0.4) (end 40 0.4) (width 0.18) (layer "F.Cu") (net 2) (uuid "s6"))
  )`;
  return parse(src);
}

test("multi-layer SGMII diff pair with through-hole connector pads computes Zdiff, delay, skew, and resistance", () => {
  const ast = makeSgmii4LayerBoard();
  const res = ti.analyze(ast, {
    net: "OBC1_SGMII_RX_P",
    pairNet: "OBC1_SGMII_RX_N",
    referenceLayers: { "F.Cu": ["In1.Cu"], "In2.Cu": ["In1.Cu", "B.Cu"] },
  });
  assert.equal(res.primary.simpleRoute, true);
  assert.equal(res.secondary.simpleRoute, true);
  assert.ok(Number.isFinite(res.primary.delayPs) && res.primary.delayPs > 0, "primary delayPs computed");
  assert.ok(Number.isFinite(res.primary.resistanceOhm) && res.primary.resistanceOhm > 0, "primary resistanceOhm computed");
  assert.ok(Number.isFinite(res.pair.differentialOhm) && res.pair.differentialOhm > 60 && res.pair.differentialOhm < 140,
    `Zdiff should be finite and realistic, got ${res.pair.differentialOhm}`);
  assert.ok(res.pair.sections.length === 2, "both F.Cu and In2.Cu coupled sections computed");
  assert.ok(Number.isFinite(res.pair.skewMm), "lane length skew computed");
  assert.ok(Number.isFinite(res.pair.skewPs), "lane time skew computed");
});

test("bottleneck mode computes higher local mΩ/mm & mV/mm on narrow trace necks than wide traces", () => {
  const src = `(kicad_pcb (version 20240108) (generator "test")
    (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (31 "B.Cu" power))
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "core") (thickness 1.5) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 0 "") (net 1 "PWR")
    (segment (start 0 0) (end 10 0) (width 1.0) (layer "F.Cu") (net 1) (uuid "w1"))
    (segment (start 10 0) (end 15 0) (width 0.12) (layer "F.Cu") (net 1) (uuid "n1"))
    (segment (start 15 0) (end 25 0) (width 1.0) (layer "F.Cu") (net 1) (uuid "w2"))
  )`;
  const ast = parse(src);
  const res = ti.analyze(ast, { net: "PWR", referenceLayers: { "F.Cu": ["B.Cu"] } });
  assert.equal(res.primary.simpleRoute, true);
  const surfaces = ti.resistanceSurfaces({ ...res.primary, fieldMode: "bottleneck", dropCurrentA: 2 });
  assert.equal(surfaces.length, 1);
  assert.equal(surfaces[0].unit, "mV/mm");
  const maxVal = surfaces[0].range[1];
  const minVal = Math.min(...surfaces[0].values);
  assert.ok(maxVal > minVal * 5, `narrow neck bottleneck (${maxVal}) should far exceed wide trace (${minVal})`);
});

test("free sphere dragging inside a dense copper zone with >70 vias always resolves a valid route", () => {
  const vias = [];
  for (let i = 0; i < 80; i++) {
    const x = 2 + (i % 10) * 1.5;
    const y = 2 + Math.floor(i / 10) * 1.5;
    vias.push(`(via (at ${x} ${y}) (size 0.5) (drill 0.25) (layers "F.Cu" "B.Cu") (net 1) (uuid "v${i}"))`);
  }
  const src = `(kicad_pcb (version 20240108) (generator "test")
    (general (thickness 1.6))
    (layers (0 "F.Cu" signal) (31 "B.Cu" power))
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "core") (thickness 1.5) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (net 0 "") (net 1 "GND")
    ${vias.join("\n")}
    (zone (net 1) (net_name "GND") (layer "F.Cu")
      (filled_polygon (layer "F.Cu") (pts (xy 0 0) (xy 20 0) (xy 20 20) (xy 0 20)))
    )
  )`;
  const ast = parse(src);
  const routed = ti.routeResistanceBetween(ast, "GND", { x: 1.0, y: 1.0 }, { x: 19.0, y: 19.0 }, { dropCurrentA: 1, fieldMode: "drop" });
  assert.ok(routed && routed.resistanceOhm > 0, "routeResistanceBetween succeeds even when zone has 80 vias");
  assert.ok(routed.zonePolygons.length >= 1, "zone polygon preserved for 2D/3D rendering");
});

test("review-workspace supports sheetPins in differential/protocol detection and subsheet highlighting on selectedNet", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "review-workspace.js"), "utf8");
  assert.match(src, /entry\?\.sheetPins\)\?entry\.sheetPins\.map\(p=>p\?\.name\):\[\]/, "differentialNames includes sheetPins for root sheet");
  assert.match(src, /for\(const pin of net\.sheetPins\|\|\[\]\)if\(pin\?\.name\)names\.add\(pin\.name\)/, "protocolNames includes sheetPins for root sheet");
  assert.match(src, /\(pinnedNets\.size\|\|selectedNet\?\.kind==='schematic'\)\?localSchematicNets\(\):\[\]/, "highlightedNets propagates selectedNet into subsheets");
});
