const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { parse } = require("../design-diff.js");
const { analyze, listNets, readStackup } = require("../trace-impedance.js");

const copper = name => `(layer "${name}" (type "copper") (thickness .035))`;
const dielectric = (index, thickness) => `(layer "dielectric ${index}" (type "core") (thickness ${thickness}) (epsilon_r 4.2))`;
const stack = [copper("F.Cu"), dielectric(1, .18), copper("In1.Cu"), dielectric(2, .2),
  copper("In2.Cu"), dielectric(3, .2), copper("B.Cu")].join(" ");
const board = (routes, stackup = stack) => parse(`(kicad_pcb
  (layers (0 "F.Cu" signal) (4 "In1.Cu" power) (6 "In2.Cu" signal) (2 "B.Cu" power))
  (setup (stackup ${stackup}))
  (net 3 "legacy")
  ${routes})`);
const track = (id, net, layer, width, start, end) =>
  `(segment (start ${start}) (end ${end}) (width ${width}) (layer "${layer}") (net ${net}) (uuid "${id}"))`;
const arc = (start, mid, end) =>
  `(arc (start ${start}) (mid ${mid}) (end ${end}) (layer "F.Cu") (width .32) (net 3))`;
const outer = { "F.Cu": ["In1.Cu"] };
const inner = { "In2.Cu": ["In1.Cu", "B.Cu"] };
function close(actual, expected, tolerance = 1e-9) {
  assert.equal(typeof actual, "number");
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

test("legacy and modern routed nets stay typed and stackup keeps physical order", () => {
  const ast = board(track("a", 3, "F.Cu", .32, "0 0", "1 0") +
    track("b", '"3"', "F.Cu", .32, "0 1", "2 1"));
  assert.deepEqual(listNets(ast), [{ id: 3, name: "legacy" }, { id: "3", name: "3" }]);
  assert.deepEqual(readStackup(ast).layers.map(layer => layer.name), ["F.Cu", "In1.Cu", "In2.Cu", "B.Cu"]);
  assert.equal(analyze(ast, { net: 3 }).primary.lengthMm, 1);
  assert.equal(analyze(ast, { net: "3" }).primary.lengthMm, 2);
});

test("finite-thickness microstrip matches the WayriCAD EMerge reference input", () => {
  const ast = board(track("a", 3, "F.Cu", .32, "0 0", "10 0"));
  const { primary } = analyze(ast, { net: "legacy", frequencyHz: 1e9, referenceLayers: outer });
  close(primary.sections[0].impedanceOhm, 52.03423575997775);
  close(primary.sections[0].effectivePermittivity, 3.0476264573048075);
  close(primary.delayPs, 10e9 * Math.sqrt(3.0476264573048075) / 299792458);
  close(primary.phaseDeg, 0.36 * primary.delayPs);
  assert.equal(primary.scope, "total routed copper");
  assert.equal(analyze(ast, { net: 3, referenceLayers: outer, frequencyHz: undefined }).primary.phaseDeg, null);
});

test("DC trace resistance uses each saved section and needs no reference plane", () => {
  const route = track("a", 3, "F.Cu", .25, "0 0", "10 0") +
    track("b", 3, "F.Cu", .5, "10 0", "30 0");
  const { primary } = analyze(board(route), { net: 3 });
  const section = 1.72e-8 * .01 / (.00025 * 35e-6);
  close(primary.sections[0].resistanceOhm, section);
  close(primary.sections[1].resistanceOhm, section);
  close(primary.resistanceOhm, 2 * section);
  assert.equal(primary.sections[0].impedanceOhm, null);
  const selected = analyze(board(route), { net: 3, trackIds: ["b"] });
  close(selected.primary.resistanceOhm, section);
  const missing = analyze(board(route, stack.replace(copper("F.Cu"), '(layer "F.Cu" (type "copper"))')), { net: 3 });
  assert.equal(missing.primary.resistanceOhm, null);
  assert.equal(missing.primary.sections[0].resistanceOhm, null);
  const assumed=analyze(board(route, ""), { net: 3, assumedCopperMm: .035 });
  close(assumed.primary.resistanceOhm, 2 * section);
  assert.equal(assumed.primary.sections[0].copperThicknessSource, "user assumption");
  assert.equal(assumed.primary.sections[0].impedanceOhm, null);
  const saved=analyze(board(route), { net: 3, assumedCopperMm: .018 });
  close(saved.primary.resistanceOhm, 2 * section);
  assert.equal(saved.primary.sections[0].copperThicknessSource, "saved stackup");
  assert.throws(() => analyze(board(route), { net: 3, assumedCopperMm: 0 }), /thickness/i);
});

test("major and minor routed arcs use the saved middle point", () => {
  const major = analyze(board(arc("1 0", "-1 0", "0 1")), { net: 3 });
  close(major.primary.lengthMm, 1.5 * Math.PI);
  close(major.primary.resistanceOhm, 1.72e-8 * (1.5 * Math.PI / 1000) / (.00032 * 35e-6));
  const minor = analyze(board(arc("0 1", ".7071067811865476 .7071067811865476", "1 0")), { net: 3 });
  close(minor.primary.lengthMm, Math.PI / 2);
  const invalid = analyze(board(arc("0 0", "1 0", "2 0")), { net: 3 });
  assert.equal(invalid.primary.lengthMm, null);
  assert.equal(invalid.primary.invalidTracks, 1);
});

test("missing stackup, reference layers or dielectric evidence preserves only geometry", () => {
  const route = track("a", 3, "F.Cu", .32, "0 0", "10 0");
  for (const [stackup, referenceLayers] of [["", outer], [stack, {}],
    [stack, { "F.Cu": ["B.Cu"] }], [stack.replace("(epsilon_r 4.2)", ""), outer],
    [stack.replace("(thickness 0.18) (epsilon_r 4.2)", "(thickness .09) (epsilon_r 4.2) (add_sublayer) (thickness .09) (epsilon_r 3.8)"), outer]]) {
    const { primary } = analyze(board(route, stackup), { net: 3, referenceLayers });
    assert.equal(primary.lengthMm, 10);
    assert.equal(primary.delayPs, null);
    assert.equal(primary.sections[0].impedanceOhm, null);
  }
  const composite = stack.replace("(thickness 0.18)", "(thickness .09) (epsilon_r 4.2) (add_sublayer) (thickness .09)");
  close(analyze(board(route, composite), { net: 3, referenceLayers: outer }).primary.sections[0].impedanceOhm, 52.03423575997775);
  const missingWidth = analyze(board(route.replace("(width 0.32)", "")), { net: 3, referenceLayers: outer });
  assert.equal(missingWidth.primary.lengthMm, 10);
  assert.equal(missingWidth.primary.delayPs, null);
});

test("UUID selection limits measured copper, derives parallel pair gap and retains exact scope", () => {
  const routes = track("a", 3, "In2.Cu", .22, "0 0", "10 0") +
    track("branch", 3, "In2.Cu", .22, "0 0", "0 5") +
    track("b", '"minus"', "In2.Cu", .22, "10 .45", "0 .45");
  const ast = board(routes);
  const result = analyze(ast, { net: "legacy", pairNet: "minus", referenceLayers: inner,
    trackIds: ["a"], pairTrackIds: new Set(["b"]), frequencyHz: 1e9 });
  assert.equal(result.primary.lengthMm, 10);
  assert.equal(result.primary.scope, "selected tracks");
  close(result.primary.sections[0].impedanceOhm, 41.55824635493882);
  close(result.pair.gapMm, .23);
  assert.equal(result.pair.gapSource, "selected parallel segments");
  close(result.pair.differentialOhm, 91.06581397777629);
  close(result.pair.phaseSkewDeg, 0);
  assert.throws(() => analyze(ast, { net: 3, trackIds: ["b"] }), /UUID is unavailable/);
});

test("routed branch, disconnected segments and vias cannot produce end-to-end delay", () => {
  const stem = track("a", 3, "F.Cu", .32, "0 0", "10 0");
  const extras = [
    track("b", 3, "F.Cu", .32, "10 0", "11 0") + track("c", 3, "F.Cu", .32, "10 0", "10 1"),
    track("b", 3, "F.Cu", .32, "20 0", "21 0"),
    '(via (at 10 0) (layers "F.Cu" "B.Cu") (net 3))',
    '(zone (net 3) (layer "F.Cu"))'
  ];
  for (const extra of extras) {
    const { primary } = analyze(board(stem + extra), { net: 3, referenceLayers: outer });
    assert.equal(primary.simpleRoute, false);
    assert.equal(primary.resistanceOhm, null);
    assert.ok(primary.sections.every(section => section.resistanceOhm > 0));
    assert.equal(primary.delayPs, null);
    assert.ok(primary.lengthMm >= 10);
  }
});

test("outer pair reports skew and rejects invented differential impedance", () => {
  const ast = board(track("a", 3, "F.Cu", .32, "0 0", "10 0") +
    track("b", '"minus"', "F.Cu", .32, "0 .5", "8 .5"));
  const { pair } = analyze(ast, { net: 3, pairNet: "minus", referenceLayers: outer,
    frequencyHz: 2e9, pairGapMm: .18 });
  close(pair.skewMm, 2);
  close(pair.skewPs, 2e9 * Math.sqrt(3.0476264573048075) / 299792458);
  close(pair.phaseSkewDeg, 0.72 * pair.skewPs);
  assert.equal(pair.differentialOhm, null);
  assert.throws(() => analyze(ast, { net: 3, pairNet: "legacy" }), /distinct/);
  assert.throws(() => analyze(ast, { net: 3, frequencyHz: Infinity }), /frequency/i);
});

test("standalone script exposes the same browser-safe API", () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance.js"), "utf8"), context);
  assert.deepEqual(Object.keys(context.KiCadTraceImpedance), ["analyze", "listNets", "readStackup"]);
});

test("two-layer defaults use saved thickness and require a chosen reference for signal estimates", () => {
  const route=track("a",3,"F.Cu",.32,"0 0","10 0");
  const ast=parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) '+route+')');
  const options={net:3,assumedCopperMm:.035,assumedEr:4.2};
  const res=analyze(ast,options).primary;
  close(res.resistanceOhm,1.72e-5*10/(.32*.035));
  assert.equal(res.sections[0].geometry,null);
  const estimated=analyze(ast,{...options,referenceLayers:{"F.Cu":["B.Cu"]}}).primary;
  const row=estimated.sections[0];
  assert.ok(row.impedanceOhm>0);
  assert.ok(estimated.delayPs>0);
  close(row.geometry.heightMm,1.53);
  assert.equal(row.geometry.er,4.2);
  assert.equal(row.geometry.heightSource,"saved board thickness");
  assert.equal(row.geometry.erSource,"assumed permittivity");
});

test("docked calculator follows board selections, preloads resistance and leaves unrelated nets unpaired", async () => {
  class Element {
    constructor(tag) { this.tag=tag;this.children=[];this.value=""; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children=[...items]; }
    setAttribute() {}
    find(match) { return match(this) ? this : this.children.map(child=>child.find(match)).find(Boolean); }
    text() { return [this.textContent,...this.children.map(child=>child.text())].filter(Boolean).join(" "); }
  }
  const context=vm.createContext({KiCadTraceImpedance:require("../trace-impedance.js"),setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance-panel.js"),"utf8"),context);
  const ast=board(track("a",3,"F.Cu",.32,"0 0","10 0")+track("b",'"unrelated"',"B.Cu",.25,"0 1","5 1"),"");
  const host=new Element("aside");
  const view=context.KiCadTraceImpedancePanel.open({createElement:tag=>new Element(tag)},{ast,host});
  assert.match(host.text(),/Select a trace/);
  view.followSelection("legacy",[{uuid:"a",netName:"legacy"}]);
  await new Promise(resolve=>setTimeout(resolve,175));
  let output=host.find(node=>node.className==="trace-impedance-output").text();
  assert.match(output,/Picked traces/);
  assert.match(output,/35 µm assumed/);
  assert.ok(output.includes("15.357 mΩ"));
  assert.doesNotMatch(output,/Differential pair|unrelated/);
  view.followSelection("unrelated",[]);
  await new Promise(resolve=>setTimeout(resolve,175));
  output=host.find(node=>node.className==="trace-impedance-output").text();
  assert.match(output,/unrelated Entire net/);
  assert.doesNotMatch(output,/legacy|Picked traces/);
});
