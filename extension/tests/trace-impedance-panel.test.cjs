
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { parse } = require("../design-diff.js");
const engine = require("../trace-impedance.js");

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
    this.value = "";
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  find(match) { return match(this) ? this : this.children.map(child => child.find(match)).find(Boolean); }
  text() { return [this.textContent, ...this.children.map(child => child.text())].filter(Boolean).join(" "); }
}

const pad = (ref, pin, net, layer, at) => '(footprint "Test:Pad" (layer "' + layer + '") (at ' + at +
  ') (uuid "' + ref + '-' + pin + '-owner") (property "Reference" "' + ref + '" (at 0 0) (layer "' + layer +
  '")) (pad "' + pin + '" smd rect (at 0 0) (size .6 .6) (layers "' + layer + '") (net ' + net +
  ') (uuid "' + ref + '-' + pin + '")))';
const track = (id, net, layer, start, end) => '(segment (start ' + start + ') (end ' + end + ') (width .25) (layer "' +
  layer + '") (net ' + net + ') (uuid "' + id + '"))';

test("docked trace report uses recommended endpoints, consumes pad picks and compares highlighted pairs", () => {
  const ast = parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) ' +
    '(net 1 "LANE0_P") (net 2 "LANE0_N") (net 3 "LANE1_P") (net 4 "LANE1_N") ' +
    [
      pad("U1", 1, 1, "F.Cu", "0 0"), pad("J1", 1, 1, "B.Cu", "10 0"), pad("TP1", 1, 1, "F.Cu", "4 2"),
      pad("U1", 2, 2, "F.Cu", "0 .5"), pad("J1", 2, 2, "F.Cu", "9 .5"),
      pad("U1", 3, 3, "F.Cu", "0 5"), pad("J1", 3, 3, "F.Cu", "12 5"),
      pad("U1", 4, 4, "F.Cu", "0 5.5"), pad("J1", 4, 4, "F.Cu", "11 5.5"),
      track("a", 1, "F.Cu", "0 0", "4 0"), track("b", 1, "F.Cu", "4 0", "6 0"),
      track("branch", 1, "F.Cu", "4 0", "4 2"), track("back", 1, "B.Cu", "6 0", "10 0"),
      '(via (at 6 0) (size .6) (drill .3) (layers "F.Cu" "B.Cu") (net 1) (uuid "route-via"))',
      track("other", 2, "F.Cu", "0 .5", "9 .5"), track("p1", 3, "F.Cu", "0 5", "12 5"),
      track("n1", 4, "F.Cu", "0 5.5", "11 5.5")
    ].join(" ") + ")");
  const host = new Element("aside"), modes = [];
  const context = vm.createContext({KiCadTraceImpedance:engine, setTimeout, clearTimeout});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance-panel.js"), "utf8"), context);
  const view = context.KiCadTraceImpedancePanel.open({createElement: tag => new Element(tag)}, {
    ast, host, netName:"LANE0_P", tracks:[{uuid:"a",netName:"LANE0_P"}],
    highlighted:["LANE1_P","LANE1_N"],
    findPartner: name => name.replace(/([PN])$/, (_, sign) => sign === "P" ? "N" : "P"),
    onPickMode: active => modes.push(active)
  });
  const output = () => host.find(node => node.className === "trace-impedance-output").text();
  assert.match(output(), /LANE0_P Recommended pad-to-pad route/);
  assert.match(output(), /Source J1\.1 Sink U1\.1 Trace resistance/);
  assert.match(host.text(), /Recommended · J1\.1/);
  assert.match(output(), /Via barrels · 1.*Assumed plating 25 µm/);
  assert.match(output(), /Pair-to-pair skew Mean length spread [0-9.]+ mm/);
  assert.match(output(), /Differential pair · LANE1_P \/ LANE1_N/);
  assert.equal(view.pickPad({uuid:"TP1-1"}), false);

  const arm = end => host.find(node => node.attributes["aria-label"] === "Pick " + end + " pad on the board").onclick();
  arm("source");
  assert.equal(view.isPicking(), true);
  assert.equal(view.pickPad({uuid:"J1-2"}), true);
  assert.equal(view.isPicking(), true);
  assert.equal(view.pickPad({uuid:"U1-1"}), true);
  assert.equal(view.isPicking(), false);
  arm("sink");
  assert.equal(view.pickPad({ownerUuid:"TP1-1-owner",pinNumber:"1"}), true);
  assert.match(output(), /LANE0_P Selected pad-to-pad route/);
  assert.match(output(), /Source U1\.1 Sink TP1\.1/);
  assert.doesNotMatch(output(), /Via barrels ·/);

  arm("sink");
  assert.equal(view.cancelPick(), true);
  assert.equal(view.isPicking(), false);
  assert.deepEqual(modes, [true,false,true,false,true,false]);
});
