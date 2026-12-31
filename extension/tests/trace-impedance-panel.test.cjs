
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
    this.style = {setProperty: (key, value) => { this.style[key] = value; }};
    this.value = "";
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
  remove() { this.removed = true; }
  getBoundingClientRect() { return {left: 0, width: 100}; }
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
  const reset = host.find(node => node.tag === "button" && node.textContent === "Use recommended endpoints");
  assert.equal(reset.hidden, false);
  reset.onclick();
  assert.equal(reset.hidden, true);
  assert.match(output(), /LANE0_P Recommended pad-to-pad route/);

});


test("an unreachable picked endpoint keeps the working companion and other highlighted net reports", () => {
  const ast = parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) ' +
    '(net 1 "D_P") (net 2 "D_N") (net 3 "RESET") ' + [
      pad("U1",1,1,"F.Cu","0 0"),pad("J1",1,1,"F.Cu","10 0"),
      pad("U2",1,1,"F.Cu","0 2"),pad("J2",1,1,"F.Cu","10 2"),
      pad("U1",2,2,"F.Cu","0 .5"),pad("J1",2,2,"F.Cu","10 .5"),
      pad("U1",3,3,"F.Cu","0 5"),pad("J1",3,3,"F.Cu","10 5"),
      track("a",1,"F.Cu","0 0","10 0"),track("other-branch",1,"F.Cu","0 2","10 2"),
      track("b",2,"F.Cu","0 .5","10 .5"),track("reset",3,"F.Cu","0 5","10 5")
    ].join(" ") + ")");
  const host = new Element("aside");
  const context = vm.createContext({KiCadTraceImpedance:engine,setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance-panel.js"),"utf8"),context);
  const view = context.KiCadTraceImpedancePanel.open({createElement: tag => new Element(tag)},{
    ast,host,netName:"D_P",highlighted:["D_P","D_N","RESET"],onPickMode:()=>true,
    findPartner:name=>name==="D_P"?"D_N":name==="D_N"?"D_P":null
  });
  const output = () => host.find(node=>node.className==="trace-impedance-output").text();
  const arm = end => host.find(node=>node.attributes["aria-label"]==="Pick "+end+" pad on the board").onclick();
  assert.match(output(),/Differential pair · D_P \/ D_N/);
  assert.match(output(),/RESET Recommended pad-to-pad route/);
  arm("source");
  assert.match(output(),/D_N Recommended pad-to-pad route/);
  assert.equal(view.pickPad({uuid:"U1-1"}),true);
  arm("sink");
  assert.equal(view.pickPad({uuid:"J2-1"}),true);
  const info = host.find(node=>node.className==="analysis-info");
  assert.ok(!info.open);
  assert.match(info.text(),/No routed trace path joins the selected pads\. Showing automatic results for this net/);
  assert.match(host.find(node=>node.className==="trace-impedance-status").text(),/Some routes could not be analyzed/);
  assert.match(output(),/D_N Recommended pad-to-pad route/);
  assert.match(output(),/RESET Recommended pad-to-pad route/);
  assert.match(info.text(),/Pair comparison unavailable/);
  assert.equal(view.isPicking(),false);
  assert.equal(host.find(node=>node.textContent==="Export JSON").disabled,false);
  view.dispose();
});


test("protocol bounds classify route sections and pair impedance after reference selection", () => {
  const ast = parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) ' +
    '(net 1 "USB_DP") (net 2 "USB_DM") ' +
    track("a", 1, "F.Cu", "0 0", "10 0") + track("b", 2, "F.Cu", "0 .5", "10 .5") + ')');
  const host = new Element("aside");
  const context = vm.createContext({KiCadTraceImpedance:engine, setTimeout, clearTimeout});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance-panel.js"), "utf8"), context);
  context.KiCadTraceImpedancePanel.open({createElement: tag => new Element(tag)}, {
    ast, host, netName:"USB_DP", pairName:"USB_DM"
  });
  const byLabel = label => host.find(node => node.tag === "label" && node.textContent === label).children[0];
  const protocol = byLabel("Protocol");
  assert.equal(protocol.children[0].textContent, "Auto · USB 2.0 high-speed");
  assert.match(host.text(), /Z₀ 40.5–49.5 Ω · Zdiff 81–99 Ω/);
  const references = host.find(node => node.className === "trace-impedance-references");
  assert.equal(references.open, false);
  assert.equal(references.hidden, false);
  assert.equal(references.find(node => node.attributes["aria-label"] === "Reference below F.Cu").value, "B.Cu");
  const confirm = references.find(node => node.attributes["aria-label"] === "Confirm reference layers for F.Cu");
  assert.equal(confirm.checked, true);
  assert.match(host.text(), /Zdiff [\d.]+ Ω Outside range/);
  assert.match(host.text(), /Reference B.Cu/);
  assert.ok(host.find(node => node.className === "trace-impedance-outside"));

  protocol.value = "manual";
  protocol.onchange();
  assert.match(host.text(), /No impedance bounds set/);
  assert.equal(host.find(node => node.className === "trace-impedance-outside"), undefined);
  byLabel("Z₀ min (Ω)").value = "1";
  byLabel("Z₀ max (Ω)").value = "1000";
  byLabel("Z₀ max (Ω)").oninput();
  assert.equal(host.find(node => node.className === "trace-impedance-within")?.children[0].textContent, "In range");
  byLabel("Zdiff min (Ω)").value = "1000";
  byLabel("Zdiff max (Ω)").value = "1";
  byLabel("Zdiff max (Ω)").oninput();
  assert.match(host.text(), /Enter positive bounds with min ≤ max/);
  assert.equal(host.find(node => node.className === "trace-impedance-outside"), undefined);
  byLabel("Zdiff min (Ω)").value = "1";
  byLabel("Zdiff max (Ω)").value = "1000";
  byLabel("Zdiff max (Ω)").oninput();
  assert.match(host.text(), /Zdiff [\d.]+ Ω In range/);
  assert.equal(host.find(node => node.className === "trace-impedance-drop"), undefined);
});

test("pad-to-pad voltage drop stays interactive and hands Fast PI the selected load", async () => {
  const ast = parse('(kicad_pcb (general (thickness 1.6)) (layers (0 "F.Cu" signal) (2 "B.Cu" signal)) ' +
    '(net 1 "VCC") ' + pad("U1", 1, 1, "F.Cu", "0 0") + pad("J1", 1, 1, "F.Cu", "10 0") +
    track("a", 1, "F.Cu", "0 0", "10 0") + ')');
  const host = new Element("aside"), handedOff = [], overlays = [];
  const context = vm.createContext({KiCadTraceImpedance:engine, setTimeout, clearTimeout});
  vm.runInContext(fs.readFileSync(require.resolve("../trace-impedance-panel.js"), "utf8"), context);
  const view = context.KiCadTraceImpedancePanel.open({createElement: tag => new Element(tag)}, {
    ast, host, netName:"VCC", onFastPI: options => handedOff.push(options),
    onResistanceProfile: route => overlays.push(route)
  });
  const plot = host.find(node => node.className === "trace-impedance-drop");
  const chart = plot.find(node => node.className === "trace-impedance-drop-chart");
  const slider = plot.find(node => node.type === "range");
  const max = plot.find(node => node.type === "number");
  assert.equal(slider.value, "10");
  max.value = "2";
  max.oninput();
  chart.onpointermove({clientX: 50, pointerType: "mouse"});
  assert.equal(slider.value, "50");
  assert.equal(chart.children[0].style["--cursor-position"], "50%");
  const readout = plot.find(node => node.tag === "output");
  assert.match(readout.textContent, /^1 A · [\d.]+ mV · [\d.]+ mW copper loss$/);
  assert.equal(slider.attributes["aria-valuetext"], readout.textContent);
  chart.onwheel({deltaY: -10, preventDefault() {}});
  chart.onkeydown({key: "ArrowRight", preventDefault() {}});
  assert.equal(slider.value, "56");
  await chart.onclick({clientX: 50, detail: 1});
  assert.equal(overlays.at(-1).dropCurrentA, 1.12);
  const inlineCurrent = plot.find(node => node.attributes["aria-label"] === "Analysis current (A)");
  assert.ok(inlineCurrent);
  assert.equal(Number(inlineCurrent.value), 1.12);
  const fastPiBtn = plot.find(node => node.textContent === "Open Fast DC drop");
  await fastPiBtn.onclick();
  assert.equal(handedOff[0].currentA, 1.12);
  chart.onkeydown({key: "Home", preventDefault() {}});
  assert.equal(fastPiBtn.disabled, true);
  await fastPiBtn.onclick();
  assert.equal(handedOff.length, 1);
  chart.onpointerdown({clientX: 100, pointerType: "touch"});
  await fastPiBtn.onclick();
  assert.equal(handedOff[1].currentA, 2);
  assert.equal(handedOff[0].route.net, "VCC");
  const expectedDrop = 2000 * handedOff[0].route.resistanceOhm;
  assert.ok(Math.abs(parseFloat(readout.textContent.split(" · ")[1]) - expectedDrop) < 0.001);
  assert.equal(handedOff[0].assumptions.assumedCopperMm, 0.035);
  assert.equal(handedOff[0].assumptions.viaPlatingMm, 0.025);

  const beforeToggle = overlays.length;
  const button = host.find(node => node.title === "Toggle route resistance overlay");
  button.onclick();
  assert.equal(button.attributes["aria-pressed"], "true");
  assert.equal(overlays[beforeToggle], handedOff[0].route);
  assert.match(host.text(), /Cumulative resistance · blue 0 → red/);
  button.onclick();
  assert.equal(button.attributes["aria-pressed"], "false");
  assert.equal(overlays[beforeToggle + 1], null);
  button.onclick();
  view.dispose();
  assert.equal(overlays.at(-1), null);
});
