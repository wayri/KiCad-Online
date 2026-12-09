const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { parse } = require("../design-diff.js");
const { analyze, createRouteIndex, listNets, readStackup, resistanceSurfaces } = require("../trace-impedance.js");

const copper = name => `(layer "${name}" (type "copper") (thickness .035))`;
const dielectric = (index, thickness) => `(layer "dielectric ${index}" (type "core") (thickness ${thickness}) (epsilon_r 4.2))`;
const stack = [copper("F.Cu"), dielectric(1, .18), copper("In1.Cu"), dielectric(2, .2),
  copper("In2.Cu"), dielectric(3, .2), copper("B.Cu")].join(" ");
const board = (routes, stackup = stack) => parse(`(kicad_pcb (version 20260206)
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
  const section = 1.724e-8 * .01 / (.00025 * 35e-6);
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
  close(major.primary.resistanceOhm, 1.724e-8 * (1.5 * Math.PI / 1000) / (.00032 * 35e-6));
  const arcProfile = major.primary.resistanceProfile;
  assert.ok(arcProfile.some(sample => sample.end[0] < -.99));
  close(arcProfile.at(-1).cumulativeOhm, major.primary.resistanceOhm);
  const minor = analyze(board(arc("0 1", ".7071067811865476 .7071067811865476", "1 0")), { net: 3 });
  close(minor.primary.lengthMm, Math.PI / 2);
  const invalid = analyze(board(arc("0 0", "1 0", "2 0")), { net: 3 });
  assert.equal(invalid.primary.lengthMm, null);
  assert.equal(invalid.primary.invalidTracks, 1);
});

test("missing stackup, reference layers or dielectric evidence preserves only geometry", () => {
  const route = track("a", 3, "F.Cu", .32, "0 0", "10 0");
  for (const [stackup, referenceLayers] of [["", outer], [stack, {}],
    [stack, { "F.Cu": ["B.Cu"] }], [stack.replace("(epsilon_r 4.2)", ""), outer]]) {
    const { primary } = analyze(board(route, stackup), { net: 3, referenceLayers });
    assert.equal(primary.lengthMm, 10);
    assert.equal(primary.delayPs, null);
    assert.equal(primary.sections[0].impedanceOhm, null);
  }
  const mixedEr = stack.replace("(thickness 0.18) (epsilon_r 4.2)", "(thickness .09) (epsilon_r 4.2) (add_sublayer) (thickness .09) (epsilon_r 3.8)");
  const mixedRes = analyze(board(route, mixedEr), { net: 3, referenceLayers: outer }).primary.sections[0];
  close(mixedRes.geometry.er, 0.18 / (0.09 / 4.2 + 0.09 / 3.8), 1e-6);
  assert.ok(mixedRes.impedanceOhm > 52 && mixedRes.impedanceOhm < 55);
  const composite = stack.replace("(thickness 0.18)", "(thickness .09) (epsilon_r 4.2) (add_sublayer) (thickness .09)");
  close(analyze(board(route, composite), { net: 3, referenceLayers: outer }).primary.sections[0].impedanceOhm, 52.03423575997775);
  const missingWidth = analyze(board(route.replace("(width 0.32)", "")), { net: 3, referenceLayers: outer });
  assert.equal(missingWidth.primary.lengthMm, 10);
  assert.equal(missingWidth.primary.delayPs, null);
});

test("an explicit farther reference needs known uniform dielectric and no intervening plane", () => {
  const ast = board(track("a", 3, "F.Cu", .32, "0 0", "10 0"));
  const layers = ast.find(node => Array.isArray(node) && node[0] === "layers");
  const middlePlane = layers[2];
  const far = { "F.Cu": ["In2.Cu"] };
  const section = references => analyze(ast, { net: 3, referenceLayers: references }).primary.sections[0];
  const adjacent = section(outer);
  assert.equal(section(far).impedanceOhm, null);
  middlePlane[2] = "signal";
  const distant = section(far);
  close(distant.geometry.heightMm, .415);
  assert.equal(distant.geometry.nonAdjacentReference, true);
  assert.ok(distant.impedanceOhm > adjacent.impedanceOhm);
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
  close(result.pair.differentialOhm, 73.67317485502737);
  assert.ok(result.pair.differentialOhm < 2 * result.primary.sections[0].impedanceOhm);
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

test("outer pair reports skew and uses the coupled microstrip approximation", () => {
  const ast = board(track("a", 3, "F.Cu", .32, "0 0", "10 0") +
    track("b", '"minus"', "F.Cu", .32, "0 .5", "8 .5"));
  const { pair } = analyze(ast, { net: 3, pairNet: "minus", referenceLayers: outer,
    frequencyHz: 2e9, pairGapMm: .18 });
  close(pair.skewMm, 2);
  close(pair.skewPs, 2e9 * Math.sqrt(3.0476264573048075) / 299792458);
  close(pair.phaseSkewDeg, 0.72 * pair.skewPs);
  close(pair.differentialOhm,2*52.03423575997775*(1-0.48*Math.exp(-0.96)));
  assert.match(pair.model,/microstrip/);
  assert.throws(() => analyze(ast, { net: 3, pairNet: "legacy" }), /distinct/);
  assert.throws(() => analyze(ast, { net: 3, frequencyHz: Infinity }), /frequency/i);
});

test("standalone script exposes the same browser-safe API", () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance.js"), "utf8"), context);
  assert.deepEqual(Object.keys(context.KiCadTraceImpedance), ["analyze", "listNets", "readStackup", "createRouteIndex", "resistanceSurfaces", "sampleResistanceAt", "clampPointToNet", "routeResistanceBetween", "differentialPair", "skinDepthMm", "ipc2221Ampacity", "detectTerminations", "parseResistanceOhm"]);
});

test("two-layer defaults use saved thickness and require a chosen reference for signal estimates", () => {
  const route=track("a",3,"F.Cu",.32,"0 0","10 0");
  const ast=parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) '+route+')');
  const options={net:3,assumedCopperMm:.035,assumedEr:4.2};
  const res=analyze(ast,options).primary;
  close(res.resistanceOhm,1.724e-5*10/(.32*.035));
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
  assert.ok(output.includes("15.393 mΩ"));
  assert.doesNotMatch(output,/Differential pair|unrelated/);
  view.followSelection("unrelated",[]);
  await new Promise(resolve=>setTimeout(resolve,175));
  output=host.find(node=>node.className==="trace-impedance-output").text();
  assert.match(output,/unrelated Entire net/);
  assert.doesNotMatch(output,/legacy|Picked traces/);
});

const pad = (ref, pin, net, layer, position) => '(footprint "Test:Pad" (layer "'+layer+'") (at '+position+') (uuid "'+ref+'-owner-'+pin+'")'
  +' (property "Reference" "'+ref+'" (at 0 0) (layer "'+layer+'")) (pad "'+pin+'" smd rect (at 0 0) (size 0.6 0.6) (layers "'
  +layer+'") (net '+net+') (uuid "'+ref+'-'+pin+'")))';
const via = (id,net,position,from,to,extra='') => '(via '+extra+' (at '+position+') (size .55) (drill .3) (layers "'
  +from+'" "'+to+'") (net '+net+') (uuid "'+id+'"))';

test("recommendation picks the longest reachable pad route and charges only traversed barrel spans",()=>{
  const ast=board([
    pad('U1',1,3,'F.Cu','0 0'),pad('J1',1,3,'B.Cu','40 0'),pad('TP1',1,3,'F.Cu','5 4'),
    pad('J9',1,3,'F.Cu','100 0'),pad('J9',2,3,'F.Cu','101 0'),
    track('start',3,'F.Cu',.2,'0 0','5 0'),track('arm',3,'F.Cu',.2,'5 0','5 4'),
    track('front',3,'F.Cu',.2,'5 0','10 0'),via('through',3,'10 0','F.Cu','B.Cu'),
    track('inner',3,'In2.Cu',.2,'10 0','20 0'),via('buried',3,'20 0','In2.Cu','B.Cu','blind'),
    track('back',3,'B.Cu',.2,'20 0','40 0'),track('isolated',3,'F.Cu',.2,'100 0','101 0'),
  ].join(' '));
  const routeIndex=require("../trace-impedance.js").createRouteIndex(ast);
  const byLabel=new Map(routeIndex.pads(3).map(pad=>[pad.label,pad.id]));
  const run=options=>analyze(ast,{net:3,routeIndex,referenceLayers:{...outer,...inner,"B.Cu":["In2.Cu"]},...options}).primary;
  const recommended=run({});
  assert.deepEqual([recommended.startPad.label,recommended.endPad.label],['J1.1','U1.1']);
  assert.equal(recommended.routeSelection,'recommended');
  assert.equal(recommended.viaCount,2);
  assert.equal(recommended.traceLengthMm,40);
  assert.equal(recommended.tracks,4);
  const distance=.18+.2+.2+3*.035;
  const conductanceArea=Math.PI*((.15+.025)**2-(.15)**2);
  close(recommended.viaLengthMm,distance);
  close(recommended.viaResistanceOhm,1.724e-5*distance/conductanceArea);
  close(recommended.resistanceOhm,1.724e-5*40/(.2*.035)+1.724e-5*distance/conductanceArea);
  assert.deepEqual([recommended.startPad.layer,recommended.endPad.layer],['B.Cu','F.Cu']);
  const profile=recommended.resistanceProfile;
  assert.deepEqual(profile[0].start,[40,0]);
  assert.deepEqual(profile.at(-1).end,[0,0]);
  assert.ok(profile.every(({start,end})=>Math.hypot(end[0]-start[0],end[1]-start[1])<=.050000001));
  close(profile.at(-1).cumulativeOhm,recommended.resistanceOhm);
  const boundary=profile.findIndex(sample=>sample.layer==='In2.Cu');
  assert.ok(profile[boundary].cumulativeOhm-profile[boundary-1].cumulativeOhm>profile[boundary].stepResistanceOhm);
  const surfaces=resistanceSurfaces(recommended);
  assert.deepEqual(surfaces.map(surface=>surface.layer),['B.Cu','In2.Cu','F.Cu']);
  assert.ok(surfaces[0].colors[0][1]<surfaces.at(-1).colors.at(-1)[1]);
  assert.ok(recommended.delayPs>0);
  const through=recommended.vias.find(via=>via.id==='through');
  assert.deepEqual([through.fromLayer,through.toLayer],['In2.Cu','F.Cu']);
  close(through.lengthMm,.18+.2+2*.035);
  close(through.crossSectionMm2,conductanceArea);
  const picked=run({endpoints:{start:byLabel.get('U1.1'),end:byLabel.get('TP1.1')},viaPlatingMm:.02});
  assert.equal(picked.routeSelection,'picked');
  assert.equal(picked.viaCount,0);
  assert.equal(picked.lengthMm,9);
  assert.throws(()=>run({endpoints:{start:byLabel.get('U1.1'),end:byLabel.get('J9.1')}}),/no routed trace path/i);
  const thinner=run({viaPlatingMm:.015});
  assert.ok(thinner.viaResistanceOhm>recommended.viaResistanceOhm);
});

test("route attaches a laterally offset trace end inside a unique same-net via land", () => {
  const ast = board([
    pad("A", 1, 3, "F.Cu", "0 0"), pad("B", 1, 3, "B.Cu", "10 .0043"),
    track("front", 3, "F.Cu", .13, "0 0", "5 0"), via("through", 3, "5 0", "F.Cu", "B.Cu"),
    track("back", 3, "B.Cu", .13, "5 .0043", "10 .0043"),
    via("other-net", '"different"', "5 .0044", "F.Cu", "B.Cu"),
  ].join(" "));
  const { primary } = analyze(ast, { net: 3 });
  assert.equal(primary.scope, "pad-to-pad");
  assert.deepEqual([primary.startPad.label, primary.endPad.label], ["A.1", "B.1"]);
  assert.equal(primary.traceLengthMm, 10);
  assert.deepEqual(primary.vias.map(row => row.id), ["through"]);
  close(primary.lengthMm, 10 + .18 + .2 + .2 + 3 * .035);
});

test("route keeps ambiguous contacts disconnected and prefers an exact layer contact", () => {
  const analyzePicked = offset => {
    const ast = board([
      pad("A", 1, 3, "F.Cu", "0 0"), pad("B", 1, 3, "B.Cu", "10 " + offset),
      track("front", 3, "F.Cu", .13, "0 0", "5 0"), via("first", 3, "5 0", "F.Cu", "B.Cu"),
      via("second", 3, "5 .2", "F.Cu", "B.Cu"),
      track("back", 3, "B.Cu", .13, "5 " + offset, "10 " + offset),
    ].join(" "));
    const routeIndex = createRouteIndex(ast);
    const [start, end] = routeIndex.pads(3).sort((a, b) => a.label.localeCompare(b.label));
    return analyze(ast, { net: 3, routeIndex, endpoints: { start: start.id, end: end.id } }).primary;
  };
  assert.throws(() => analyzePicked(.1), /no routed trace path/i);
  assert.throws(() => analyzePicked(.5), /no routed trace path/i);
  assert.deepEqual(analyzePicked(0).vias.map(row => row.id), ["first"]);
});

test("routed pair uses parallel sections of each path and compares corresponding pad endpoints",()=>{
  const ast=board([
    pad('A',1,3,'F.Cu','0 0'),pad('B',1,3,'F.Cu','10 0'),
    pad('A',2,'"minus"','F.Cu','0 .5'),pad('B',2,'"minus"','F.Cu','10 .5'),
    track('a1',3,'F.Cu',.25,'0 0','6 0'),track('a2',3,'F.Cu',.25,'6 0','10 0'),
    track('b1','"minus"','F.Cu',.25,'0 .5','4 .5'),track('b2','"minus"','F.Cu',.25,'4 .5','10 .5'),
  ].join(' '));
  const {pair,primary,secondary}=analyze(ast,{net:3,pairNet:'minus',referenceLayers:outer,frequencyHz:1e9});
  assert.equal(primary.scope,'pad-to-pad');
  assert.deepEqual([primary.startPad.label,secondary.startPad.label],['A.1','A.2']);
  assert.equal(pair.endpointMatch,true);
  close(pair.meanLengthMm,10);
  close(pair.skewMm,0);
  close(pair.phaseSkewDeg,0);
  close(pair.gapMm,.25);
  assert.ok(pair.differentialOhm>0);
  assert.equal(pair.gapSource,'measured parallel sections');
});
