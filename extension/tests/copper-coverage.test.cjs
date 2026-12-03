const test = require('node:test');
const assert = require('node:assert/strict');
const diff = require('../design-diff.js');
const pcb = require('../pcb-renderer.js');
require('../owned-canvas.js');
require('../copper-coverage.js');

const board = gap => '(kicad_pcb (version 20240108) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))'
  + '(gr_curve (pts (xy 0 0) (xy 5 -1) (xy 15 -1) (xy 20 0)) (layer "Edge.Cuts"))'
  + '(gr_line (start 20 0) (end 20 10) (layer "Edge.Cuts"))'
  + '(gr_line (start 20 10) (end 0 10) (layer "Edge.Cuts"))'
  + '(gr_line (start 0 10) (end 0 ' + gap + ') (layer "Edge.Cuts"))'
  + '(gr_circle (center 15 5) (end 16 5) (layer "Edge.Cuts"))'
  + '(gr_text "Outline reference" (at 6 6) (layer "Edge.Cuts") (effects (font (size 1 1))))'
  + '(gr_rect (start 0 1) (end 10 9) (fill solid) (layer "F.Cu")))';

test('coverage chains small gaps, measures curved outlines, and preserves copper area for open outlines', async () => {
  const masking = [];
  let curves = 0;
  global.Path2D = class {
    moveTo() {}
    lineTo() {}
    arc() {}
    closePath() {}
    bezierCurveTo() { curves++; }
  };
  global.document = {
    createElement() {
      let painted = false;
      const canvas = {getContext() {
        return {
          canvas, setTransform() {}, resetTransform() {}, clearRect() { painted=false; },
          fill(_path, rule) { painted=true; if (rule === 'evenodd') masking.push(rule); },
          stroke() {}, drawImage() { masking.push(this.globalCompositeOperation); },
          getImageData() { return {data:Uint8ClampedArray.of(0,0,0,painted?255:0)}; },
        };
      }};
      return canvas;
    },
  };
  try {
    const valid = pcb.build(diff.parse(board(0.004)));
    assert.equal(valid.primitives.find(primitive => primitive.kind === 'gr_curve').type,'bezier');
    const closed = await KiCadCopperCoverage.measure(valid);
    assert.ok(closed.boardAreaMm2 > 0);
    assert.equal(closed.message,null);
    assert.deepEqual(closed.layers.map(layer => layer.percent),[100,0]);
    assert.equal(curves,1);
    assert.deepEqual(masking,['evenodd','destination-in','destination-in']);

    masking.length=0;
    const open = await KiCadCopperCoverage.measure(pcb.build(diff.parse(board(0.25))));
    assert.equal(open.boardAreaMm2,null);
    assert.match(open.message,/closed contours/);
    assert.ok(open.layers[0].areaMm2 > 0);
    assert.deepEqual(open.layers.map(layer => layer.percent),[null,null]);
    assert.deepEqual(masking,[]);
  } finally {
    delete global.document;
    delete global.Path2D;
  }
});
