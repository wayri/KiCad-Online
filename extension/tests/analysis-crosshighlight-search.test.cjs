const test = require("node:test");
const assert = require("node:assert/strict");
const { parse } = require("../design-diff.js");
const ti = require("../trace-impedance.js");
const paired = require("../paired-review.js");
const wsSearch = require("../workspace-search.js");

test("single-chain multi-layer diff pair with 1 attached pad + 1 via computes delay, resistance, via length, and time skew", () => {
  const ast = parse(`(kicad_pcb (version 20240108)
    (setup (stackup
      (layer "F.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 1" (type "core") (thickness 0.18) (epsilon_r 4.2))
      (layer "In1.Cu" (type "copper") (thickness 0.035))
      (layer "dielectric 2" (type "core") (thickness 1.2) (epsilon_r 4.2))
      (layer "B.Cu" (type "copper") (thickness 0.035))
    ))
    (layers (0 "F.Cu" signal) (1 "In1.Cu" power) (31 "B.Cu" signal))
    (net 0 "")
    (net 1 "/Interface Nodes/IN1_2_OBC1_TX_P")
    (net 2 "/Interface Nodes/IN1_2_OBC1_TX_N")
    (footprint "U1" (at 0 0)
      (pad "1" smd rect (at 0 0) (size 0.5 0.5) (layers "F.Cu") (net 1 "/Interface Nodes/IN1_2_OBC1_TX_P"))
      (pad "2" smd rect (at 0 0.4) (size 0.5 0.5) (layers "F.Cu") (net 2 "/Interface Nodes/IN1_2_OBC1_TX_N")))
    (segment (start 0 0) (end 10 0) (width 0.127) (layer "F.Cu") (net 1))
    (via (at 10 0) (size 0.5) (drill 0.25) (layers "F.Cu" "B.Cu") (net 1))
    (segment (start 10 0) (end 20 0) (width 0.127) (layer "B.Cu") (net 1))
    (segment (start 0 0.4) (end 10 0.4) (width 0.127) (layer "F.Cu") (net 2))
    (via (at 10 0.4) (size 0.5) (drill 0.25) (layers "F.Cu" "B.Cu") (net 2))
    (segment (start 10 0.4) (end 21 0.4) (width 0.127) (layer "B.Cu") (net 2))
  )`);
  const res = ti.analyze(ast, {
    net: "/Interface Nodes/IN1_2_OBC1_TX_P",
    pairNet: "/Interface Nodes/IN1_2_OBC1_TX_N",
    referenceLayers: { "F.Cu": ["In1.Cu"], "B.Cu": ["In1.Cu"] },
    viaPlatingMm: 0.025
  });
  assert.ok(res.primary.delayPs > 0, "expected computed delayPs");
  assert.ok(res.primary.resistanceOhm > 0, "expected computed DC route resistance");
  assert.ok(res.primary.traceResistanceOhm > 0, "expected computed trace resistance");
  assert.ok(res.primary.viaResistanceOhm > 0, "expected computed via resistance");
  assert.ok(res.primary.viaLengthMm > 0, "expected computed via length");
  assert.ok(res.pair && Number.isFinite(res.pair.skewPs) && Math.abs(res.pair.skewPs) > 0, "expected computed lane time skew");
});

test("paired-review cross-highlights global PCB hierarchical nets back to schematic global labels", () => {
  const objects = [];
  const nets = [
    { kind: "schematic", id: "sch:1", path: "sub.kicad_sch", name: "OBC1_PCIE0_TX0_P", globalNames: ["OBC1_PCIE0_TX0_P"], members: [] },
    { kind: "pcb", id: "pcb:1", path: "board.kicad_pcb", name: "/Sub/OBC1_PCIE0_TX0_P", members: [] }
  ];
  const sel = { kind: "net", path: "board.kicad_pcb", netName: "/Sub/OBC1_PCIE0_TX0_P" };
  const match = paired.relatedNet(nets, objects, sel, "sub.kicad_sch");
  assert.equal(match.net?.id, "sch:1");
});

test("workspace-search ranks current view first and sequences Parts before Nets before Files", () => {
  const index = wsSearch.buildRecords({
    files: [
      {
        path: "board.kicad_pcb",
        content: `(kicad_pcb (version 20240108)
          (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
          (net 0 "")
          (net 1 "PCIE0_TX0")
          (footprint "R1" (at 5 5) (property "Reference" "PCIE0_TX0_R1") (property "Value" "0R")
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "PCIE0_TX0")))
          (segment (start 5 5) (end 10 5) (width 0.2) (layer "F.Cu") (net 1))
        )`
      },
      {
        path: "sheet.kicad_sch",
        content: `(kicad_sch (version 20240108)
          (global_label "PCIE0_TX0" (at 0 0) (uuid "lbl-1"))
          (wire (pts (xy 0 0) (xy 10 0)) (uuid "w-1"))
        )`
      }
    ],
    inventory: [{ path: "board.kicad_pcb" }, { path: "sheet.kicad_sch" }, { path: "PCIE0_TX0_notes.pdf" }],
    scope: { file: "board.kicad_pcb", ref: "HEAD" },
    snapshotRef: "HEAD"
  });
  const res = wsSearch.searchRecords(index, "PCIE0_TX0", { preferredPath: "board.kicad_pcb" });
  const kinds = res.results.map(r => `${r.path}:${r.objectKind || r.kind}`);
  const pcbPartIdx = kinds.findIndex(k => k.startsWith("board.kicad_pcb:footprint"));
  const pcbCopperIdx = kinds.findIndex(k => k === "board.kicad_pcb:pad" || k === "board.kicad_pcb:segment");
  const schIdx = kinds.findIndex(k => k.startsWith("sheet.kicad_sch:"));
  const fileIdx = kinds.findIndex(k => k.endsWith(":file"));
  assert.ok(pcbPartIdx >= 0 && pcbCopperIdx >= 0 && schIdx >= 0 && fileIdx >= 0, `expected pcb part, pcb copper, sch, file in ${kinds.join(", ")}`);
  assert.ok(pcbPartIdx < pcbCopperIdx, `expected PCB part before PCB pad/segment (${kinds.join(", ")})`);
  assert.ok(pcbCopperIdx < schIdx, `expected PCB matches before schematic match when in Layout (${kinds.join(", ")})`);
  assert.ok(schIdx < fileIdx, `expected drawing matches before file match (${kinds.join(", ")})`);
});
