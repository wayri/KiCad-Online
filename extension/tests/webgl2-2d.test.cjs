const test = require('node:test');
const assert = require('node:assert/strict');
require('../owned-canvas.js');

const { WebGL2Scene, parseRGBA } = globalThis.KiCadWebGL2;

function createMockWebGL2() {
  const texSub = [];
  const gl = {
    VERTEX_SHADER: 1, FRAGMENT_SHADER: 2, COMPILE_STATUS: 3, LINK_STATUS: 4,
    ARRAY_BUFFER: 5, STATIC_DRAW: 6, DYNAMIC_DRAW: 7, FLOAT: 8,
    UNSIGNED_BYTE: 9, UNSIGNED_SHORT: 10, TEXTURE_2D: 11, TEXTURE0: 12,
    TEXTURE_MIN_FILTER: 13, TEXTURE_MAG_FILTER: 14, TEXTURE_WRAP_S: 15, TEXTURE_WRAP_T: 16,
    NEAREST: 17, CLAMP_TO_EDGE: 18, UNPACK_ALIGNMENT: 19, R8: 20, RED: 21,
    COLOR_BUFFER_BIT: 22, STENCIL_BUFFER_BIT: 23, STENCIL_TEST: 24, BLEND: 25,
    SRC_ALPHA: 26, ONE_MINUS_SRC_ALPHA: 27, ONE: 1, FRONT: 28, BACK: 29,
    ALWAYS: 30, NOTEQUAL: 31, KEEP: 32, ZERO: 0, INCR_WRAP: 33, DECR_WRAP: 34,
    TRIANGLE_STRIP: 35, TRIANGLES: 36,
    createShader: () => ({}), shaderSource() {}, compileShader() {},
    getShaderParameter: () => true, getShaderInfoLog: () => '', deleteShader() {},
    createProgram: () => ({}), attachShader() {}, linkProgram() {},
    getProgramParameter: () => true, getProgramInfoLog: () => '', deleteProgram() {},
    getUniformLocation: (_p, name) => ({ name }), getParameter: () => 8192,
    createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, deleteBuffer() {},
    createVertexArray: () => ({}), bindVertexArray() {}, deleteVertexArray() {},
    enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribIPointer() {}, vertexAttribDivisor() {},
    createTexture: () => ({}), bindTexture() {}, texParameteri() {}, activeTexture() {}, pixelStorei() {}, texImage2D() {},
    texSubImage2D: (_t, _l, _x, y, w, h, _f, _ty, src, offset) => texSub.push({ y, w, h, bytes: Array.from(src.slice(offset, offset + 6)) }),
    deleteTexture() {}, isContextLost: () => false,
    viewport() {}, disable() {}, enable() {}, colorMask() {}, clearColor() {}, clearStencil() {}, clear() {},
    blendFuncSeparate() {}, useProgram() {}, uniform4f() {}, uniform3f() {}, uniform2f() {}, uniform1f() {},
    uniform1i() {}, uniform1ui() {}, uniform4fv() {}, stencilFunc() {}, stencilOpSeparate() {}, stencilOp() {},
    drawArraysInstanced() {}, drawArrays() {},
  };
  return { gl, texSub };
}

test('WebGL rebuilds schematic symbol ink when DNP population changes',()=>{
  const {gl}=createMockWebGL2();
  const scene=Object.create(WebGL2Scene.prototype);
  Object.assign(scene,{gl,segBuf:{},shapeBuf:{},drillBuf:{},selTex:{}});
  let segmentBytes;
  let bound;
  gl.bindBuffer=(_target,buffer)=>{bound=buffer;};
  gl.bufferData=(_target,data)=>{if(bound===scene.segBuf)segmentBytes=new Uint8Array(data);};
  const symbol={type:'line',kind:'symbol',uuid:'R1',points:[{x:0,y:0},{x:2,y:0}],color:'#840000'};
  const viewport={primitives:[symbol],pcb:false,dnpSymbolColor:'#73538b'};
  const helpers={points:p=>p.points,schematicColor:color=>color,objectCategory:()=>null};
  const ink=()=>[...segmentBytes.slice(20,24)];
  scene.compile(viewport,helpers);
  assert.deepEqual(ink(),[132,0,0,255]);
  viewport.dnpSymbolIds=new Set(['R1']);
  scene.compile(viewport,helpers);
  assert.deepEqual(ink(),[115,83,139,255]);
  assert.ok(new Uint16Array(segmentBytes.buffer)[13]&2048);
  viewport.dnpSymbolIds=undefined;
  scene.compile(viewport,helpers);
  assert.deepEqual(ink(),[132,0,0,255]);
});

test('WebGL compile uploads geometry without populating the Canvas2D point cache or hydrating packed zones',()=>{
  const {gl}=createMockWebGL2();
  const scene=Object.create(WebGL2Scene.prototype);
  Object.assign(scene,{gl,segBuf:{},shapeBuf:{},drillBuf:{},polyBuf:{},polyIndexBuf:{},selTex:{}});
  let bound;
  const uploads=new Map();
  gl.bindBuffer=(_target,buffer)=>{bound=buffer;};
  gl.bufferData=(_target,data)=>{uploads.set(bound,data.slice());};
  const track={type:'line',kind:'track',points:[{x:1,y:2},{x:3,y:4}]};
  const zone={type:'polygon',kind:'zone',fill:true,stroke:false,
    zoneCoordinates:new Float64Array([1,2,3,2,3,4]),get points(){throw Error('Packed zone was expanded');}};
  const viewport={primitives:[track,zone],pcb:true,primitivePoints(){throw Error('Canvas2D cache was used');}};
  scene.compile(viewport,{points:p=>p.points,objectCategory:()=>null});
  assert.equal(scene.segCount,1);
  assert.deepEqual([...new Float32Array(uploads.get(scene.segBuf).buffer).slice(0,4)],[1,2,3,4]);
  assert.equal(scene.bgPolys.length,1);
  assert.deepEqual([...uploads.get(scene.polyBuf).slice(0,6)],[1,2,3,2,3,4]);
  assert.deepEqual([...uploads.get(scene.polyIndexBuf)],[0,1,2]);
});

test('KiCadWebGL2 compiles instanced SDF geometry and updates selection masks in O(K)', () => {
  assert.deepEqual(parseRGBA('#2563eb', 1), [37, 99, 235, 255]);
  const { gl, texSub } = createMockWebGL2();
  const canvas = {
    style: {}, width: 0, height: 0, setAttribute() {}, addEventListener() {}, removeEventListener() {},
    getContext: type => (type === 'webgl2' ? gl : null), remove() {},
  };
  const children = [];
  const surface = { style: {}, append: child => children.push(child), remove() {} };
  const host = { firstChild: null, style: {}, ownerDocument: { createElement: tag => tag === 'div' ? surface : canvas }, insertBefore() {}, append() {} };
  const scene = new WebGL2Scene(host, () => {});
  assert.deepEqual(children, [canvas]);
  const seg = { type: 'line', kind: 'track', layer: 'F.Cu', points: [{ x: 0, y: 0 }, { x: 8, y: 0 }], width: 0.2, color: '#c83434' };
  const pad = { type: 'pad', kind: 'pad', layer: 'F.Cu', padCenter: { x: 8, y: 0 }, padWidth: 1.2, padHeight: 1.2, padShape: 'oval', padAngle: 0, fill: true };
  const hole = { type: 'circle', kind: 'drill', layer: 'F.Cu', x: 8, y: 0, r: 0.3, fill: true, hole: true };
  const vp = {
    pcb: true, dark: true, paperVisible: false, showPinOneMarkers: true,
    primitives: [seg, pad, hole],
    visibleLayers: new Set(['F.Cu']),
    netPrimitives: new Set([seg, pad]),
    netHighlight: { primitives: [seg, pad] },
    highlightMode: 'dim',
    selectionColor: 'accent',
    background: () => '#0d1117', paperColor: () => '#131720',
    viewport: { camera: { center: { x: 4, y: 0 }, zoom: 12, width: 800, height: 600, flipped: false, rotationCos: 1, rotationSin: 0, bbox: { x: -20, y: -20, w: 50, h: 50 } } },
  };
  assert.equal(scene.render(vp, { layerColors: null, pinOneColor: '#c477ff', schematicColor: c => c, objectCategory: () => 'tracks', points: p => p.points || [] }, false, 1), true);
  assert.equal(scene.segCount, 1);
  assert.equal(scene.shapeCount, 1);
  assert.equal(scene.drillCount, 1);
  assert.equal(texSub.length, 1);
  assert.deepEqual(texSub[0].bytes.slice(0, 3), [255, 255, 0]);
  scene.dispose();
});
