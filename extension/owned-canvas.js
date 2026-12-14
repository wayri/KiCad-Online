((root) => {
  "use strict";

const CAT_IDS = Object.freeze({
  arcs: 0, pads: 1, vias: 2, tracks: 3, texts: 4, fills: 5,
  polygons: 6, regions: 7, graphics: 8, bodies: 9, dimensions: 10, rooms: 11,
});

const MOUNTING_BITS = Object.freeze({__proto__:null, smd:1, tht:2, mixed:3, unknown:4});
const MOUNTING_SHIFT = 12;
const ALL_MOUNTING_BITS = 7;
const mountingMask = mode => mode === 'none' ? 0 : mode === 'smd' ? 1 : mode === 'tht' ? 2 : ALL_MOUNTING_BITS;
const mountingVisible = (primitive, mode) => (
  !primitive.footprintMounting || Boolean((MOUNTING_BITS[primitive.footprintMounting] || MOUNTING_BITS.unknown) & mountingMask(mode))
);

const partContextAlpha = 0.72;
const colorCache = new Map();
function parseRGBA(str, alphaMul = 1) {
  const key = str + '|' + alphaMul;
  const hit = colorCache.get(key);
  if (hit) return hit;
  let r = 129, g = 155, b = 170, a = 1;
  const s = String(str || '').trim();
  if (s.startsWith('#')) {
    if (s.length === 4 || s.length === 5) {
      r = parseInt(s[1] + s[1], 16);
      g = parseInt(s[2] + s[2], 16);
      b = parseInt(s[3] + s[3], 16);
      if (s.length === 5) a = parseInt(s[4] + s[4], 16) / 255;
    } else if (s.length === 7 || s.length === 9) {
      r = parseInt(s.slice(1, 3), 16);
      g = parseInt(s.slice(3, 5), 16);
      b = parseInt(s.slice(5, 7), 16);
      if (s.length === 9) a = parseInt(s.slice(7, 9), 16) / 255;
    }
  } else if (s.startsWith('rgb')) {
    const m = s.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g);
    if (m && m.length >= 3) {
      r = Number(m[0]); g = Number(m[1]); b = Number(m[2]);
      if (m.length >= 4) a = Number(m[3]);
    }
  }
  const out = [
    Math.max(0, Math.min(255, Math.round(r))),
    Math.max(0, Math.min(255, Math.round(g))),
    Math.max(0, Math.min(255, Math.round(b))),
    Math.max(0, Math.min(255, Math.round(a * alphaMul * 255))),
  ];
  if (colorCache.size >= 4096) colorCache.clear();
  colorCache.set(key, out);
  return out;
}

const COMMON_GLSL = `
uniform vec4 u_cam;
uniform vec2 u_rot;
uniform vec2 u_view;
uniform vec4 u_layerAlpha[32];
uniform uint u_catMask;
uniform uint u_sideMask;
uniform uint u_mountingMask;
uniform uint u_zoneMask;
uniform int u_pass;
uniform int u_highlightState;
uniform float u_dimAlpha;
uniform vec3 u_baseGray;
uniform vec4 u_accentColor;
uniform vec4 u_holeColor;
uniform highp sampler2D u_selTex;

vec4 screenToClip(vec2 w) {
  vec2 d = (w - u_cam.xy) * u_cam.z;
  d.x *= u_cam.w;
  vec2 r = vec2(d.x * u_rot.x - d.y * u_rot.y, d.x * u_rot.y + d.y * u_rot.x);
  vec2 s = u_view * 0.5 + r;
  vec2 ndc = (s / u_view) * 2.0 - 1.0;
  return vec4(ndc.x, -ndc.y, 0.0, 1.0);
}

bool resolveStyle(uvec4 meta, vec4 baseColor, out vec4 outColor, out bool matched) {
  uint layerId = min(meta.x, 127u);
  uint flags = meta.y;
  uint catIdx = flags & 15u;
  uint sideBits = (flags >> 4u) & 3u;
  uint mountingBits = (flags >> ${MOUNTING_SHIFT}u) & ${ALL_MOUNTING_BITS}u;
  bool isEdge = (flags & 64u) != 0u;
  bool isHole = (flags & 128u) != 0u;
  bool isZone = (flags & 256u) != 0u;
  bool isZoneOutline = (flags & 512u) != 0u;
  bool isFrame = (flags & 1024u) != 0u;
  bool isDnp = (flags & 2048u) != 0u;

  if (isFrame) {
    if ((u_zoneMask & 4u) == 0u || u_pass != 0) return false;
    outColor = baseColor;
    matched = false;
    return true;
  }
  if (catIdx < 15u && (u_catMask & (1u << catIdx)) == 0u) return false;
  if (sideBits != 0u && (u_sideMask & sideBits) == 0u) return false;
  if (mountingBits != 0u && (u_mountingMask & mountingBits) == 0u) return false;
  if (isZone && (u_zoneMask & 1u) == 0u) return false;
  if (isZoneOutline && (u_zoneMask & 2u) == 0u) return false;

  float lAlpha = u_layerAlpha[layerId >> 2u][layerId & 3u];
  if (lAlpha <= 0.0) return false;

  if (u_pass == 2) {
    if (!isHole) return false;
    outColor = u_holeColor;
    matched = false;
    return true;
  }
  if (isHole) return false;

  matched = false;
  float sel = 0.0;
  if (u_highlightState >= 0) {
    uint primIdx = uint(meta.z) | (uint(meta.w) << 16u);
    sel = texelFetch(u_selTex, ivec2(int(primIdx & 1023u), int(primIdx >> 10u)), 0).r;
    matched = sel > 0.25;
  }

  if (u_pass == 1) {
    if (!matched) return false;
    vec3 rgb = sel > 0.75 ? u_accentColor.rgb : baseColor.rgb;
    outColor = vec4(rgb, 1.0);
    return true;
  }

  if (matched) {
    if (u_highlightState >= 1) return false;
    vec3 rgb = sel > 0.75 ? u_accentColor.rgb : baseColor.rgb;
    outColor = vec4(rgb, 1.0);
    return true;
  }

  if (u_highlightState == 3 && !isEdge) return false;
  if (u_highlightState == 4 && !isEdge) {
    outColor = vec4(baseColor.rgb, min(u_dimAlpha, lAlpha) * baseColor.a);
    return true;
  }
  if (u_highlightState == 2) {
    vec3 ctxRgb = isEdge || isDnp ? baseColor.rgb : mix(u_baseGray, baseColor.rgb, 0.08);
    float dimAlpha = isDnp ? 0.65 : u_dimAlpha;
    float a = isEdge ? min(1.0, lAlpha) : min(dimAlpha, lAlpha) * baseColor.a;
    outColor = vec4(ctxRgb, a);
    return true;
  }
  outColor = vec4(baseColor.rgb, baseColor.a * lAlpha);
  return true;
}
`;

const SEG_VERT = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_quad;
layout(location = 1) in vec4 a_seg;
layout(location = 2) in float a_halfW;
layout(location = 3) in vec4 a_color;
layout(location = 4) in uvec4 a_meta;
${COMMON_GLSL}
out vec4 v_seg;
out vec4 v_color;
out float v_aa;
void main() {
  vec4 col;
  bool matched;
  if (!resolveStyle(a_meta, a_color, col, matched)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float extraPx = (u_pass == 1 && matched) ? 0.75 / u_cam.z : 0.0;
  float hw = max(a_halfW, 0.325 / u_cam.z) + extraPx;
  float aa = 0.8 / u_cam.z;
  float pad = hw + aa;
  vec2 d = a_seg.zw - a_seg.xy;
  float len = length(d);
  vec2 dir = len > 1e-6 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float lx = a_quad.x < 0.0 ? -pad : len + pad;
  float ly = a_quad.y * pad;
  vec2 worldPos = a_seg.xy + dir * lx + nrm * ly;
  gl_Position = screenToClip(worldPos);
  v_seg = vec4(lx, ly, len, hw);
  v_color = col;
  v_aa = aa;
}`;

const SEG_FRAG = `#version 300 es
precision highp float;
in vec4 v_seg;
in vec4 v_color;
in float v_aa;
out vec4 fragColor;
void main() {
  float cx = clamp(v_seg.x, 0.0, v_seg.z);
  float dist = length(vec2(v_seg.x - cx, v_seg.y)) - v_seg.w;
  float cov = 1.0 - smoothstep(-v_aa, v_aa, dist);
  if (cov <= 0.004) discard;
  fragColor = vec4(v_color.rgb, v_color.a * cov);
}`;

const SHAPE_VERT = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_quad;
layout(location = 1) in vec4 a_box;
layout(location = 2) in vec3 a_shape;
layout(location = 3) in vec4 a_color;
layout(location = 4) in uvec4 a_meta;
${COMMON_GLSL}
out vec2 v_local;
out vec2 v_half;
out vec3 v_params;
out vec4 v_color;
void main() {
  float maxPx = max(a_box.z, a_box.w) * u_cam.z;
  bool isHole = (a_meta.y & 128u) != 0u;
  if (u_pass != 1 && maxPx < (isHole ? 0.42 : 0.28)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 col;
  bool matched;
  if (!resolveStyle(a_meta, a_color, col, matched)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float strokeHalf = a_shape.z >= 0.0 ? max(a_shape.z, 0.325 / u_cam.z) + (u_pass == 1 ? 0.75 / u_cam.z : 0.0) : -1.0;
  float aa = 0.8 / u_cam.z;
  float inflate = (strokeHalf > 0.0 ? strokeHalf : 0.0) + aa;
  vec2 ext = a_box.zw + vec2(inflate);
  vec2 local = a_quad * ext;
  float ca = cos(a_shape.y), sa = sin(a_shape.y);
  vec2 worldPos = a_box.xy + vec2(local.x * ca - local.y * sa, local.x * sa + local.y * ca);
  gl_Position = screenToClip(worldPos);
  v_local = local;
  v_half = a_box.zw;
  v_params = vec3(min(a_shape.x, min(a_box.z, a_box.w)), strokeHalf, aa);
  v_color = col;
}`;

const SHAPE_FRAG = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_half;
in vec3 v_params;
in vec4 v_color;
out vec4 fragColor;
void main() {
  vec2 q = abs(v_local) - (v_half - v_params.x);
  float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - v_params.x;
  if (v_params.y >= 0.0) dist = abs(dist) - v_params.y;
  float cov = 1.0 - smoothstep(-v_params.z, v_params.z, dist);
  if (cov <= 0.004) discard;
  fragColor = vec4(v_color.rgb, v_color.a * cov);
}`;

const POLY_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
uniform vec4 u_cam;
uniform vec2 u_rot;
uniform vec2 u_view;
void main() {
  vec2 d = (a_pos - u_cam.xy) * u_cam.z;
  d.x *= u_cam.w;
  vec2 r = vec2(d.x * u_rot.x - d.y * u_rot.y, d.x * u_rot.y + d.y * u_rot.x);
  vec2 s = u_view * 0.5 + r;
  vec2 ndc = (s / u_view) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const POLY_FRAG = `#version 300 es
precision highp float;
uniform vec4 u_polyColor;
out vec4 fragColor;
void main() {
  fragColor = u_polyColor;
}`;

const ZONE_QUAD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_quad;
uniform vec4 u_cam;
uniform vec2 u_rot;
uniform vec2 u_view;
uniform vec4 u_bounds;
out vec2 v_uv;
void main() {
  vec2 uv = a_quad * 0.5 + 0.5;
  vec2 worldPos = mix(u_bounds.xy, u_bounds.zw, uv);
  vec2 d = (worldPos - u_cam.xy) * u_cam.z;
  d.x *= u_cam.w;
  vec2 r = vec2(d.x * u_rot.x - d.y * u_rot.y, d.x * u_rot.y + d.y * u_rot.x);
  vec2 s = u_view * 0.5 + r;
  vec2 ndc = (s / u_view) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_uv = vec2(uv.x, 1.0 - uv.y);
}`;

const ZONE_QUAD_FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 fragColor;
void main() {
  vec4 c = texture(u_tex, v_uv);
  if (c.a <= 0.002) discard;
  fragColor = c;
}`;

function compileProgram(gl, vsSrc, fsSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(vs);
    gl.deleteShader(vs);
    throw new Error('WebGL2 VS compile failed: ' + info);
  }
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(fs);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL2 FS compile failed: ' + info);
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error('WebGL2 link failed: ' + info);
  }
  return prog;
}

function getUniforms(gl, prog, names) {
  const out = {};
  for (const name of names) out[name] = gl.getUniformLocation(prog, name);
  return out;
}

const INST_UNIFORMS = [
  'u_cam', 'u_rot', 'u_view', 'u_layerAlpha', 'u_catMask', 'u_sideMask', 'u_mountingMask',
  'u_zoneMask', 'u_pass', 'u_highlightState', 'u_dimAlpha', 'u_baseGray',
  'u_accentColor', 'u_holeColor', 'u_selTex',
];

function selectionAccent(viewport){
  if(viewport.selectionColor==='comparison')return viewport.dark?'#ff7788':'#ba1739';
  if(viewport.selectionColor==='comparison-addition')return viewport.dark?'#80dda9':'#137047';
  return viewport.pcb?'#ffe18b':viewport.dark?'#78d5ff':'#006ca8';
}
class WebGL2Scene {
  constructor(host, onLost) {
    this.host = host;
    this.onLost = onLost;
    this.failed = false;
    this.surface = host.ownerDocument.createElement('div');
    this.surface.className = 'owned-webgl2';
    Object.assign(this.surface.style, {position:'absolute',inset:'0',overflow:'hidden',pointerEvents:'none'});
    this.canvas = host.ownerDocument.createElement('canvas');
    this.surface.append(this.canvas);
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'absolute', inset: '0', maxWidth: 'none', maxHeight: 'none', transformOrigin: 'top left', pointerEvents: 'none', zIndex: '0', display: 'none',
    });
    const gl = this.canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: true,
      preserveDrawingBuffer: false, powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is unavailable.');
    this.gl = gl;
    try {
      this.maxRasterSide = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
      this.segProg = compileProgram(gl, SEG_VERT, SEG_FRAG);
      this.shapeProg = compileProgram(gl, SHAPE_VERT, SHAPE_FRAG);
      this.polyProg = compileProgram(gl, POLY_VERT, POLY_FRAG);
      this.zoneQuadProg = compileProgram(gl, ZONE_QUAD_VERT, ZONE_QUAD_FRAG);
      this.segU = getUniforms(gl, this.segProg, INST_UNIFORMS);
      this.shapeU = getUniforms(gl, this.shapeProg, INST_UNIFORMS);
      this.polyU = getUniforms(gl, this.polyProg, ['u_cam', 'u_rot', 'u_view', 'u_polyColor']);
      this.zoneQuadU = getUniforms(gl, this.zoneQuadProg, ['u_cam', 'u_rot', 'u_view', 'u_bounds', 'u_tex']);

      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      this.zoneQuadVAO = gl.createVertexArray();
      gl.bindVertexArray(this.zoneQuadVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      this.zoneFbo = null;
      this.zoneTex = null;
      this.zoneStencil = null;
      this.zoneCacheKey = null;
      this.zoneCacheMeta = null;

      this.segBuf = gl.createBuffer();
      this.shapeBuf = gl.createBuffer();
      this.drillBuf = gl.createBuffer();
      this.paperBuf = gl.createBuffer();
      this.polyBuf = gl.createBuffer();
      this.polyIndexBuf = gl.createBuffer();

      this.segVAO = this._createSegVAO(this.segBuf);
      this.shapeVAO = this._createShapeVAO(this.shapeBuf);
      this.drillVAO = this._createShapeVAO(this.drillBuf);
      this.paperVAO = this._createShapeVAO(this.paperBuf);

      this.polyVAO = gl.createVertexArray();
      gl.bindVertexArray(this.polyVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.polyBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.polyIndexBuf);
      gl.bindVertexArray(null);

      this.selTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.selTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      this.layerAlphaVec = new Float32Array(128);
      this.compiledKey = null;
      this.selBytes = null;
      this.selRows = 0;
      this.activeSelIndices = [];
      this.selectionUpload = null;
      this.primIndex = new WeakMap();

      this.lostHandler = e => {
        e.preventDefault();
        this.failed = true;
        this.hide();
        this.onLost?.();
      };
      this.canvas.addEventListener('webglcontextlost', this.lostHandler);
      if (host.firstChild) host.insertBefore(this.surface, host.firstChild);
      else host.append(this.surface);
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  _createSegVAO(instBuf) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 32, 20);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_SHORT, 32, 24);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  _createShapeVAO(instBuf) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, 40, 28);
    gl.vertexAttribDivisor(3, 1);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_SHORT, 40, 32);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
    return vao;
  }

  compile(viewport, helpers) {
    const primitives = viewport.primitives || [];
    const netColorRef = viewport.netClassColors || null;
    const dnpSymbols = viewport.dnpSymbolIds;
    const key = {
      primitives,
      length: primitives.length,
      dark: Boolean(viewport.dark),
      pcb: Boolean(viewport.pcb),
      pinOne: Boolean(viewport.showPinOneMarkers),
      netColorRef,
      dnpSymbols,
    };
    if (
      this.compiledKey &&
      this.compiledKey.primitives === key.primitives &&
      this.compiledKey.length === key.length &&
      this.compiledKey.dark === key.dark &&
      this.compiledKey.pcb === key.pcb &&
      this.compiledKey.pinOne === key.pinOne &&
      this.compiledKey.netColorRef === key.netColorRef &&
      this.compiledKey.dnpSymbols === key.dnpSymbols
    ) {
      return;
    }
    this.compiledKey = key;

    const layerMap = new Map();
    const getLayerId = layer => {
      const k = layer || '';
      let id = layerMap.get(k);
      if (id === undefined) {
        id = Math.min(127, layerMap.size);
        layerMap.set(k, id);
      }
      return id;
    };
    this.layerMap = layerMap;

    const segChunks = [];
    let segCap = Math.min(Math.max(256, primitives.length), 65536), segCount = 0;
    let segAB = new ArrayBuffer(segCap * 32), segF32 = new Float32Array(segAB), segU8 = new Uint8Array(segAB), segU16 = new Uint16Array(segAB), segLocal = 0;
    const pushSeg = (x0, y0, x1, y1, hw, rgba, layerId, flags, primIdx) => {
      if (segLocal === segCap) {
        segChunks.push(new Uint8Array(segAB));
        segCap = Math.min(segCap * 2, 131072);
        segAB = new ArrayBuffer(segCap * 32);
        segF32 = new Float32Array(segAB); segU8 = new Uint8Array(segAB); segU16 = new Uint16Array(segAB);
        segLocal = 0;
      }
      const f = segLocal * 8, b = segLocal * 32, u = segLocal * 16;
      segF32[f] = x0; segF32[f + 1] = y0; segF32[f + 2] = x1; segF32[f + 3] = y1; segF32[f + 4] = hw;
      segU8[b + 20] = rgba[0]; segU8[b + 21] = rgba[1]; segU8[b + 22] = rgba[2]; segU8[b + 23] = rgba[3];
      segU16[u + 12] = layerId; segU16[u + 13] = flags; segU16[u + 14] = primIdx & 0xffff; segU16[u + 15] = (primIdx >>> 16) & 0xffff;
      segLocal++; segCount++;
    };

    const makeShapeAccumulator = initCap => {
      const chunks = [];
      let cap = initCap, count = 0, local = 0;
      let ab = new ArrayBuffer(cap * 40), f32 = new Float32Array(ab), u8 = new Uint8Array(ab), u16 = new Uint16Array(ab);
      return {
        push(cx, cy, hw, hh, cr, ang, sw, rgba, layerId, flags, primIdx) {
          if (local === cap) {
            chunks.push(new Uint8Array(ab));
            cap = Math.min(cap * 2, 131072);
            ab = new ArrayBuffer(cap * 40);
            f32 = new Float32Array(ab); u8 = new Uint8Array(ab); u16 = new Uint16Array(ab);
            local = 0;
          }
          const f = local * 10, b = local * 40, u = local * 20;
          f32[f] = cx; f32[f + 1] = cy; f32[f + 2] = hw; f32[f + 3] = hh;
          f32[f + 4] = cr; f32[f + 5] = ang; f32[f + 6] = sw;
          u8[b + 28] = rgba[0]; u8[b + 29] = rgba[1]; u8[b + 30] = rgba[2]; u8[b + 31] = rgba[3];
          u16[u + 16] = layerId; u16[u + 17] = flags; u16[u + 18] = primIdx & 0xffff; u16[u + 19] = (primIdx >>> 16) & 0xffff;
          local++; count++;
        },
        finish() {
          if (!chunks.length) return { bytes: new Uint8Array(ab, 0, local * 40), count };
          const out = new Uint8Array(count * 40);
          let off = 0;
          for (const c of chunks) { out.set(c, off); off += c.byteLength; }
          if (local) out.set(new Uint8Array(ab, 0, local * 40), off);
          return { bytes: out, count };
        },
      };
    };

    const shapesAcc = makeShapeAccumulator(Math.min(Math.max(256, primitives.length >>> 1), 65536));
    const drillsAcc = makeShapeAccumulator(1024);

    const bgPolys = [], fgPolys = [], drillPolys = [];
    const polyFloatChunks = [];
    const polyIndexChunks = [];
    let polyVertTotal = 0, polyIndexTotal = 0;
    const addPolyCoords = (coords, nPts, rgba, layerId, flags, primIdx, bucket) => {
      if (nPts < 3) return;
      // Share vertices between the signed winding triangles. The stencil fill
      // still uses the original contour, including concavities and cutouts.
      const vertices = new Float32Array((nPts + 6) * 2);
      vertices.set(coords);
      const indices = new Uint32Array((nPts - 2) * 3);
      let minX = coords[0], minY = coords[1], maxX = minX, maxY = minY;
      for (let i = 1; i < nPts; i++) {
        const x = coords[i * 2], y = coords[i * 2 + 1];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (i + 1 >= nPts) continue;
        const offset = (i - 1) * 3;
        indices[offset] = polyVertTotal;
        indices[offset + 1] = polyVertTotal + i;
        indices[offset + 2] = polyVertTotal + i + 1;
      }
      vertices.set([minX, minY, maxX, minY, maxX, maxY, minX, minY, maxX, maxY, minX, maxY], nPts * 2);
      bucket.push({
        fanOffset: polyIndexTotal * Uint32Array.BYTES_PER_ELEMENT, fanCount: indices.length,
        quadStart: polyVertTotal + nPts, minX, minY, maxX, maxY, rgba, layerId, flags, primIdx,
      });
      polyVertTotal += nPts + 6;
      polyIndexTotal += indices.length;
      polyFloatChunks.push(vertices);
      polyIndexChunks.push(indices);
    };
    const addPolyPoints = (pts, rgba, layerId, flags, primIdx, bucket) => {
      const n = pts.length;
      if (n < 3) return;
      const coords = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { coords[i * 2] = pts[i].x; coords[i * 2 + 1] = pts[i].y; }
      addPolyCoords(coords, n, rgba, layerId, flags, primIdx, bucket);
    };

    const overlays = [];
    const seenDrills = new Set();
    const primIndex = new WeakMap();
    const layerColors = helpers.layerColors;
    const reviewColors = new Map();
    const pinOneHex = helpers.pinOneColor || '#c477ff';
    const schemColor = helpers.schematicColor;
    const objectCat = helpers.objectCategory;
    // GPU uploads consume points once. Leave the Canvas2D cache to its own paints.
    const getPts = helpers.points;

    for (let i = 0; i < primitives.length; i++) {
      const p = primitives[i];
      if (!p || p.hidden || p.kind === 'footprint-hit') continue;
      primIndex.set(p, i);

      if (
        p.type === 'text' || p.type === 'image' || p.lineStyle ||
        p.kind === 'pin-number' ||
        (p.fill && ['hatch', 'reverse_hatch', 'cross_hatch'].includes(p.fill)) ||
        (p.type === 'bezier' && p.fill)
      ) {
        overlays.push(p);
        continue;
      }

      const layer = p.layer || '';
      const layerId = getLayerId(layer);
      const cat = p.frame ? null : objectCat(p);
      const catIdx = cat && CAT_IDS[cat] !== undefined ? CAT_IDS[cat] : 15;
      let flags = catIdx;
      if (layer.startsWith('F.')) flags |= 16;
      else if (layer.startsWith('B.')) flags |= 32;
      if (layer === 'Edge.Cuts') flags |= 64;
      if (p.hole) flags |= 128;
      if (p.kind === 'zone') flags |= 256;
      else if (p.kind === 'zone-outline') flags |= 512;
      if (p.frame) flags |= 1024;
      const dnp = !p.frame && dnpSymbols?.has(p.ownerUuid || p.uuid);
      if (dnp) flags |= 2048;
      if (p.footprintMounting) flags |= (MOUNTING_BITS[p.footprintMounting] || MOUNTING_BITS.unknown) << MOUNTING_SHIFT;

      const pinOne = viewport.pcb && viewport.showPinOneMarkers && p.pinOne && !p.hole ? pinOneHex : null;
      const netCol = netColorRef?.get(p) || null;
      let strokeStr;
      if (p.hole) strokeStr = '#000000';
      else if (p.kind === 'via') strokeStr = '#c5aa6c';
      else if (dnp) strokeStr = viewport.dnpSymbolColor;
      else if (pinOne || netCol) strokeStr = pinOne || netCol;
      else if (p.sourceColor) strokeStr = p.sourceColor;
      else if (viewport.pcb) {
        if (!reviewColors.has(layer)) reviewColors.set(layer, layerColors?.reviewColorFor?.(layer, viewport.dark) || null);
        strokeStr = reviewColors.get(layer) || p.color || '#819baa';
      }
      else strokeStr = schemColor ? schemColor(p.color || '#819baa', viewport.dark) : (p.color || '#819baa');

      const op = Number.isFinite(p.opacity) ? p.opacity : 1;
      const strokeRGBA = parseRGBA(strokeStr, op);
      const fillStr = !pinOne && !netCol && p.fill === 'color' && p.fillColor ? p.fillColor
        : !pinOne && !netCol && p.fill === 'background' ? (viewport.dark ? '#32322a' : '#ffffc2')
        : strokeStr;
      const fillRGBA = fillStr === strokeStr ? strokeRGBA : parseRGBA(fillStr, op);

      if (p.hole) {
        if ((p.type === 'circle' || (p.type === 'pad' && p.r)) && p.r > 0) {
          if (viewport.pcb && p.kind === 'drill') {
            const dk = `${Math.round(p.x * 1e3)},${Math.round(p.y * 1e3)},${Math.round(p.r * 1e3)},${flags & 15}`;
            if (seenDrills.has(dk)) continue;
            seenDrills.add(dk);
            drillsAcc.push(p.x, p.y, p.r, p.r, p.r, 0, -1, strokeRGBA, 0, flags, i);
          } else {
            drillsAcc.push(p.x, p.y, p.r, p.r, p.r, 0, -1, strokeRGBA, layerId, flags, i);
          }
        } else {
          const pts = getPts(p);
          if (pts.length >= 3) addPolyPoints(pts, strokeRGBA, layerId, flags, i, drillPolys);
        }
        continue;
      }

      if ((p.type === 'circle' || (p.type === 'pad' && p.r)) && p.r > 0) {
        if (p.fill) {
          const extra = p.stroke !== false && p.width ? p.width * 0.5 : 0;
          const rad = p.r + extra;
          shapesAcc.push(p.x, p.y, rad, rad, rad, 0, -1, fillRGBA, layerId, flags, i);
          if (fillRGBA !== strokeRGBA && p.stroke !== false) {
            shapesAcc.push(p.x, p.y, p.r, p.r, p.r, 0, (p.width || 0.15) * 0.5, strokeRGBA, layerId, flags, i);
          }
        } else if (p.stroke !== false) {
          shapesAcc.push(p.x, p.y, p.r, p.r, p.r, 0, (p.width || 0.15) * 0.5, strokeRGBA, layerId, flags, i);
        }
        continue;
      }

      if (
        p.type === 'pad' && p.padCenter && p.padWidth > 0 && p.padHeight > 0 &&
        (p.padShape === 'rect' || p.padShape === 'roundrect' || p.padShape === 'oval')
      ) {
        const hw = p.padWidth * 0.5, hh = p.padHeight * 0.5;
        let cr = 0;
        if (p.padShape === 'oval') cr = Math.min(hw, hh);
        else if (p.padShape === 'roundrect') {
          if (Array.isArray(p.points) && p.points.length >= 4) {
            const dx = p.points[0].x - p.padCenter.x, dy = p.points[0].y - p.padCenter.y;
            cr = Math.max(0, Math.min(hw, hh, hw - Math.sqrt(Math.max(0, dx * dx + dy * dy - hh * hh))));
          } else cr = Math.min(hw, hh) * 0.5;
        }
        const ang = (p.padAngle || 0) * Math.PI / 180;
        shapesAcc.push(p.padCenter.x, p.padCenter.y, hw, hh, cr, ang, -1, fillRGBA, layerId, flags, i);
        continue;
      }

      if (p.zoneCoordinates && p.zoneCoordinates.length >= 6) {
        addPolyCoords(p.zoneCoordinates, p.zoneCoordinates.length >>> 1, fillRGBA, layerId, flags, i, bgPolys);
        continue;
      }

      // Saved straight lines (tracks, gr_line, fp_line) already have two validated coordinates.
      // Upload them directly without allocating a filtered points array per segment.
      if (p.type === 'line' && !p.fill && Array.isArray(p.points) && p.points.length === 2) {
        const [start, end] = p.points;
        if (p.stroke !== false && Number.isFinite(start?.x) && Number.isFinite(start?.y) &&
            Number.isFinite(end?.x) && Number.isFinite(end?.y)) {
          pushSeg(start.x, start.y, end.x, end.y, (p.width || 0.15) * 0.5, strokeRGBA, layerId, flags, i);
        }
        continue;
      }

      const pts = getPts(p);
      if (p.fill && pts.length >= 3) {
        addPolyPoints(pts, fillRGBA, layerId, flags, i, (p.kind === 'zone' || !viewport.pcb) ? bgPolys : fgPolys);
      }
      if (p.stroke !== false && pts.length >= 2) {
        const hw = (p.width || 0.15) * 0.5;
        for (let k = 1; k < pts.length; k++) {
          pushSeg(pts[k - 1].x, pts[k - 1].y, pts[k].x, pts[k].y, hw, strokeRGBA, layerId, flags, i);
        }
        if ((p.type === 'polygon' || p.type === 'pad') && pts.length > 2) {
          const last = pts[pts.length - 1];
          if (last.x !== pts[0].x || last.y !== pts[0].y) {
            pushSeg(last.x, last.y, pts[0].x, pts[0].y, hw, strokeRGBA, layerId, flags, i);
          }
        }
      }
    }

    // A stencil cover can be shared by consecutive fills of the same style
    // when their bounds are disjoint. This keeps per-fill alpha and winding
    // while reducing draw calls on boards with many saved copper islands.
    const bgPolyBatches = [];
    let batch = [];
    const flushBatch = () => {
      if (!batch.length) return;
      const first = batch[0];
      if (batch.length === 1) bgPolyBatches.push(first);
      else {
        const minX = Math.min(...batch.map(poly => poly.minX));
        const minY = Math.min(...batch.map(poly => poly.minY));
        const maxX = Math.max(...batch.map(poly => poly.maxX));
        const maxY = Math.max(...batch.map(poly => poly.maxY));
        const last = batch.at(-1);
        const fanCount = (last.fanOffset - first.fanOffset) / Uint32Array.BYTES_PER_ELEMENT + last.fanCount;
        bgPolyBatches.push({...first, fanCount, quadStart:polyVertTotal, minX, minY, maxX, maxY});
        polyFloatChunks.push(new Float32Array([minX,minY,maxX,minY,maxX,maxY,minX,minY,maxX,maxY,minX,maxY]));
        polyVertTotal += 6;
      }
      batch = [];
    };
    for (const poly of bgPolys) {
      const previous = batch.at(-1);
      if (previous && (batch.length >= 32 || previous.layerId !== poly.layerId ||
          previous.rgba !== poly.rgba || previous.flags !== poly.flags ||
          previous.fanOffset + previous.fanCount * Uint32Array.BYTES_PER_ELEMENT !== poly.fanOffset ||
          batch.some(other => other.minX <= poly.maxX && other.maxX >= poly.minX &&
            other.minY <= poly.maxY && other.maxY >= poly.minY))) flushBatch();
      batch.push(poly);
    }
    flushBatch();
    const gl = this.gl;
    let segBytes;
    if (!segChunks.length) segBytes = new Uint8Array(segAB, 0, segLocal * 32);
    else {
      segBytes = new Uint8Array(segCount * 32);
      let off = 0;
      for (const c of segChunks) { segBytes.set(c, off); off += c.byteLength; }
      if (segLocal) segBytes.set(new Uint8Array(segAB, 0, segLocal * 32), off);
    }
    const shapesDone = shapesAcc.finish();
    const drillsDone = drillsAcc.finish();

    gl.bindBuffer(gl.ARRAY_BUFFER, this.segBuf);
    gl.bufferData(gl.ARRAY_BUFFER, segBytes, gl.STATIC_DRAW);
    this.segCount = segCount;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, shapesDone.bytes, gl.STATIC_DRAW);
    this.shapeCount = shapesDone.count;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.drillBuf);
    gl.bufferData(gl.ARRAY_BUFFER, drillsDone.bytes, gl.STATIC_DRAW);
    this.drillCount = drillsDone.count;

    if (polyVertTotal > 0) {
      const polyData = new Float32Array(polyVertTotal * 2);
      let off = 0;
      for (const c of polyFloatChunks) { polyData.set(c, off); off += c.length; }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.polyBuf);
      gl.bufferData(gl.ARRAY_BUFFER, polyData, gl.STATIC_DRAW);
      const indexData = new Uint32Array(polyIndexTotal);
      off = 0;
      for (const chunk of polyIndexChunks) { indexData.set(chunk, off); off += chunk.length; }
      gl.bindVertexArray(this.polyVAO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.polyIndexBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexData, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
    }
    this.bgPolys = bgPolys;
    this.bgPolyBatches = bgPolyBatches;
    this.polyVertTotal = polyVertTotal;
    this.zoneCacheKey = null;
    this.bgPolyBounds = null;
    if (bgPolyBatches.length > 0) {
      let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
      const layerIds = new Set();
      for (let i = 0; i < bgPolyBatches.length; i++) {
        const b = bgPolyBatches[i];
        if (b.minX < bx0) bx0 = b.minX;
        if (b.minY < by0) by0 = b.minY;
        if (b.maxX > bx1) bx1 = b.maxX;
        if (b.maxY > by1) by1 = b.maxY;
        layerIds.add(b.layerId);
      }
      if (Number.isFinite(bx0) && bx1 > bx0 && by1 > by0) {
        this.bgPolyBounds = { minX: bx0, minY: by0, maxX: bx1, maxY: by1, layerIds: [...layerIds] };
      }
    }
    this.fgPolys = fgPolys;
    this.drillPolys = drillPolys;
    this.overlays = overlays;
    this.primIndex = primIndex;

    const rows = Math.max(1, Math.ceil(Math.max(1, primitives.length) / 1024));
    this.selRows = rows;
    this.selBytes = new Uint8Array(1024 * rows);
    this.activeSelIndices = [];
    this.selectionUpload = null;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.selTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1024, rows, 0, gl.RED, gl.UNSIGNED_BYTE, this.selBytes);
  }

  syncSelection(viewport) {
    if (!this.selBytes) return { hasSelected: false, highlightState: 0 };
    const hasNetH = Boolean(viewport.netHighlight);
    const mode = viewport.highlightMode || (viewport.isolateNet ? 'isolate' : 'dim');
    const highlightState = !hasNetH ? 0 : mode === 'bright' ? 1 : mode === 'isolate' ? 3 : mode === 'part-focus' ? 4 : 2;
    const previous = this.selectionUpload;
    const net = viewport.netPrimitives;
    const selected = viewport.selected;
    const color = viewport.selectionColor;
    if (previous && previous.net === net && previous.selected === selected &&
        previous.color === color && previous.hasNetH === hasNetH) {
      return { hasSelected: this.activeSelIndices.length > 0, highlightState };
    }
    this.selectionUpload = {net, selected, color, hasNetH};
    const picked = viewport.selected?.kind === 'footprint-hit'
      ? (viewport.ownedGeometry?.get(viewport.selected.ownerUuid || viewport.selected.uuid) || [])
      : viewport.selected ? [viewport.selected] : [];
    const selColor = viewport.selectionColor || 'accent';
    const useOwnColor = selColor === 'source' || (selColor === 'layer' && viewport.pcb);
    const defaultByte = useOwnColor ? 128 : 255;

    for (let i = 0; i < this.activeSelIndices.length; i++) {
      this.selBytes[this.activeSelIndices[i]] = 0;
    }
    let minRow = this.selRows, maxRow = -1;
    for (let i = 0; i < this.activeSelIndices.length; i++) {
      const r = this.activeSelIndices[i] >>> 10;
      if (r < minRow) minRow = r;
      if (r > maxRow) maxRow = r;
    }
    this.activeSelIndices.length = 0;

    const mark = p => {
      if (!p || p.hole || p.frame) return;
      const idx = this.primIndex.get(p);
      if (idx === undefined || this.selBytes[idx] !== 0) return;
      this.selBytes[idx] = p.kind === 'via' ? 128 : defaultByte;
      this.activeSelIndices.push(idx);
      const r = idx >>> 10;
      if (r < minRow) minRow = r;
      if (r > maxRow) maxRow = r;
    };

    if (viewport.netPrimitives?.size) {
      for (const p of viewport.netPrimitives) mark(p);
    }
    if (!hasNetH && picked.length) {
      for (const p of picked) mark(p);
    }

    if (maxRow >= minRow) {
      const gl = this.gl;
      const countRows = maxRow - minRow + 1;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.selTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(
        gl.TEXTURE_2D, 0, 0, minRow, 1024, countRows,
        gl.RED, gl.UNSIGNED_BYTE, this.selBytes, minRow * 1024
      );
    }

    return { hasSelected: this.activeSelIndices.length > 0, highlightState };
  }

  compileKeyIsCurrent(viewport) {
    const key = this.compiledKey;
    return key?.primitives === viewport.primitives && key.length === viewport.primitives.length;
  }

  renderMotion(viewport, helpers, dpr) {
    const camera = viewport.viewport.camera;
    const {width, height, zoom, flipped, quarterTurns} = camera;
    const {x, y} = camera.center;
    const saved = this.motionRaster;
    const frame = saved && saved.width === width && saved.height === height &&
      saved.flipped === flipped && saved.quarterTurns === quarterTurns &&
      saved.objectVisibility === viewport.objectVisibility &&
      saved.selection === viewport.netPrimitives && saved.selected === viewport.selected;
    if (frame) {
      const scale = zoom / saved.zoom;
      const shift = camera.worldDeltaToScreen({x:saved.x-x,y:saved.y-y});
      const left = (width - saved.rasterWidth * scale) / 2 + shift.x;
      const top = (height - saved.rasterHeight * scale) / 2 + shift.y;
      if (scale >= 0.35 && scale <= 4.0 && left <= 0.5 && top <= 0.5 &&
          left + saved.rasterWidth * scale >= width - 0.5 &&
          top + saved.rasterHeight * scale >= height - 0.5) {
        this.canvas.style.transform = 'translate('+left+'px,'+top+'px) scale('+scale+')';
        return true;
      }
    }
    return this.renderWithMargin(viewport, helpers, true, Math.min(dpr, 1) * 0.5, 0.3);
  }

  renderWithMargin(viewport, helpers, moving, dpr, marginRatio) {
    const camera = viewport.viewport.camera;
    const {width,height} = camera;
    const xMargin = Math.ceil(width * marginRatio * dpr) / dpr;
    const yMargin = Math.ceil(height * marginRatio * dpr) / dpr;
    const rasterWidth = width + 2 * xMargin, rasterHeight = height + 2 * yMargin;
    const pixelWidth = Math.round(rasterWidth * dpr), pixelHeight = Math.round(rasterHeight * dpr);
    if (pixelWidth > this.maxRasterSide || pixelHeight > this.maxRasterSide || pixelWidth * pixelHeight > 8e6) {
      return this.render(viewport, helpers, moving, dpr);
    }
    // The margin is clipped by the surface. Camera coordinates and picking
    // remain tied to the visible viewport, including at fractional DPR.
    const rasterCamera = Object.assign(Object.create(camera), {width:rasterWidth,height:rasterHeight});
    if (!this.render(viewport, helpers, moving, dpr, rasterCamera)) return false;
    this.canvas.style.transform = 'translate('+(-xMargin)+'px,'+(-yMargin)+'px)';
    this.motionRaster = this.cameraRaster(viewport, camera, rasterWidth, rasterHeight);
    return true;
  }

  cameraRaster(viewport, camera, rasterWidth, rasterHeight) {
    const {width,height,zoom,flipped,quarterTurns,center:{x,y}} = camera;
    return {x,y,width,height,zoom,flipped,quarterTurns,rasterWidth,rasterHeight,
      objectVisibility:viewport.objectVisibility,selection:viewport.netPrimitives,selected:viewport.selected};
  }

  render(viewport, helpers, moving = false, dpr = 1, cameraOverride) {
    if (this.failed) return false;
    const gl = this.gl;
    if (gl.isContextLost()) { this.failed = true; this.hide(); return false; }

    const c = cameraOverride || viewport.viewport.camera;
    if (!cameraOverride) {
      this.motionRaster = null;
      if (this.canvas.style.transform) this.canvas.style.transform = '';
    }
    const w = Math.max(1, Math.round(c.width * dpr));
    const h = Math.max(1, Math.round(c.height * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    const cssW = c.width + 'px', cssH = c.height + 'px';
    if (this.canvas.style.width !== cssW) this.canvas.style.width = cssW;
    if (this.canvas.style.height !== cssH) this.canvas.style.height = cssH;
    if (this.canvas.style.display !== 'block') this.canvas.style.display = 'block';

    this.compile(viewport, helpers);
    const { hasSelected, highlightState } = this.syncSelection(viewport);

    const alphaVec = this.layerAlphaVec;
    alphaVec.fill(0);
    const visLayers = viewport.visibleLayers;
    const focusLayer = viewport.focusedLayer;
    const focusIsolate = viewport.layerFocusMode === 'isolate';
    for (const [layer, id] of this.layerMap) {
      if (id >= 128) continue;
      if (!layer) { alphaVec[id] = 1; continue; }
      if (!visLayers.has(layer)) { alphaVec[id] = 0; continue; }
      if (focusLayer && layer !== focusLayer) {
        alphaVec[id] = layer === 'Edge.Cuts' ? 1 : focusIsolate ? 0 : 0.18;
      } else {
        alphaVec[id] = 1;
      }
    }

    let catMask = 0xffff;
    const hiddenTypes = viewport.objectVisibility?.hiddenTypes;
    if (hiddenTypes) {
      for (const [name, bit] of Object.entries(CAT_IDS)) {
        if (hiddenTypes.has?.(name) || (Array.isArray(hiddenTypes) && hiddenTypes.includes(name))) {
          catMask &= ~(1 << bit);
        }
      }
    }
    const side = viewport.objectVisibility?.side || 'all';
    const sideMask = side === 'top' ? 1 : side === 'bottom' ? 2 : 3;
    const footprintMask = mountingMask(viewport.objectVisibility?.mounting);
    const zoneMask = (viewport.showFilledCopper !== false ? 1 : 0) |
      (viewport.showZoneOutlines !== false ? 2 : 0) |
      (viewport.paperVisible && viewport.layerPresetName!=='board' ? 4 : 0);

    const bgRGBA = parseRGBA(viewport.background(), 1);
    const paperRGBA = parseRGBA(viewport.paperColor(), 1);
    const holeRGBA = viewport.paperVisible ? paperRGBA : bgRGBA;
    const accentHex = selectionAccent(viewport);
    const accentRGBA = parseRGBA(accentHex, 1);
    const baseGray = viewport.dark ? [135 / 255, 145 / 255, 155 / 255] : [115 / 255, 123 / 255, 131 / 255];
    const dimAlpha = highlightState === 4 ? partContextAlpha : viewport.pcb ? 0.045 : 0.38;

    gl.viewport(0, 0, w, h);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.clearColor(bgRGBA[0] / 255, bgRGBA[1] / 255, bgRGBA[2] / 255, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.selTex);

    const flipSign = c.flipped ? -1 : 1;
    const rotCos = c.rotationCos ?? 1, rotSin = c.rotationSin ?? 0;

    const gpuHighlightState = (!hasSelected && highlightState === 0) ? -1 : highlightState;
    const bindCommon = (prog, u, pass) => {
      gl.useProgram(prog);
      gl.uniform4f(u.u_cam, c.center.x, c.center.y, c.zoom, flipSign);
      gl.uniform2f(u.u_rot, rotCos, rotSin);
      gl.uniform2f(u.u_view, c.width, c.height);
      gl.uniform4fv(u.u_layerAlpha, alphaVec);
      gl.uniform1ui(u.u_catMask, catMask >>> 0);
      gl.uniform1ui(u.u_sideMask, sideMask >>> 0);
      gl.uniform1ui(u.u_mountingMask, footprintMask);
      gl.uniform1ui(u.u_zoneMask, zoneMask >>> 0);
      gl.uniform1i(u.u_pass, pass);
      gl.uniform1i(u.u_highlightState, gpuHighlightState);
      gl.uniform1f(u.u_dimAlpha, dimAlpha);
      gl.uniform3f(u.u_baseGray, baseGray[0], baseGray[1], baseGray[2]);
      gl.uniform4f(u.u_accentColor, accentRGBA[0] / 255, accentRGBA[1] / 255, accentRGBA[2] / 255, 1);
      gl.uniform4f(u.u_holeColor, holeRGBA[0] / 255, holeRGBA[1] / 255, holeRGBA[2] / 255, 1);
      gl.uniform1i(u.u_selTex, 0);
    };

    if (viewport.paperVisible && viewport.layerPresetName!=='board') {
      const page = viewport.design?.page || { width: 297, height: 210 };
      const pAB = new ArrayBuffer(40), pf = new Float32Array(pAB), pu8 = new Uint8Array(pAB), pu16 = new Uint16Array(pAB);
      pf[0] = page.width * 0.5; pf[1] = page.height * 0.5; pf[2] = page.width * 0.5; pf[3] = page.height * 0.5;
      pf[4] = 0; pf[5] = 0; pf[6] = -1;
      pu8[28] = paperRGBA[0]; pu8[29] = paperRGBA[1]; pu8[30] = paperRGBA[2]; pu8[31] = 255;
      pu16[16] = 0; pu16[17] = 1024; pu16[18] = 0; pu16[19] = 0;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.paperBuf);
      gl.bufferData(gl.ARRAY_BUFFER, pu8, gl.DYNAMIC_DRAW);
      bindCommon(this.shapeProg, this.shapeU, 0);
      gl.bindVertexArray(this.paperVAO);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1);
    }

    const viewBox = c.bbox;
    const margin = 3 / c.zoom;
    const vx0 = viewBox.x - margin, vy0 = viewBox.y - margin, vx1 = viewBox.x + viewBox.w + margin, vy1 = viewBox.y + viewBox.h + margin;

    const drawPolys = (list, pass) => {
      if (!list.length) return;
      let bound = false;
      for (let i = 0; i < list.length; i++) {
        const poly = list[i];
        if (poly.maxX < vx0 || poly.minX > vx1 || poly.maxY < vy0 || poly.minY > vy1) continue;
        const flags = poly.flags;
        const catIdx = flags & 15;
        if (catIdx < 15 && (catMask & (1 << catIdx)) === 0) continue;
        const sideBits = (flags >> 4) & 3;
        if (sideBits !== 0 && (sideMask & sideBits) === 0) continue;
        const mountingBits = (flags >> MOUNTING_SHIFT) & ALL_MOUNTING_BITS;
        if (mountingBits !== 0 && (footprintMask & mountingBits) === 0) continue;
        if ((flags & 256) !== 0 && (zoneMask & 1) === 0) continue;
        const lAlpha = alphaVec[poly.layerId];
        if (lAlpha <= 0) continue;

        let cr, cg, cb, ca;
        if (pass === 2) {
          cr = holeRGBA[0] / 255; cg = holeRGBA[1] / 255; cb = holeRGBA[2] / 255; ca = 1;
        } else {
          const selByte = this.selBytes[poly.primIdx];
          const matched = selByte > 64;
          if (pass === 1) {
            if (!matched) continue;
            if (selByte > 192) { cr = accentRGBA[0] / 255; cg = accentRGBA[1] / 255; cb = accentRGBA[2] / 255; }
            else { cr = poly.rgba[0] / 255; cg = poly.rgba[1] / 255; cb = poly.rgba[2] / 255; }
            ca = Math.max(poly.rgba[3] / 255, (flags & 256) ? 0.42 : 1);
          } else {
            if (matched && highlightState >= 1) continue;
            if (matched) {
              if (selByte > 192) { cr = accentRGBA[0] / 255; cg = accentRGBA[1] / 255; cb = accentRGBA[2] / 255; }
              else { cr = poly.rgba[0] / 255; cg = poly.rgba[1] / 255; cb = poly.rgba[2] / 255; }
              ca = Math.max(poly.rgba[3] / 255, 0.42);
            } else {
              const isEdge = (flags & 64) !== 0;
              if (highlightState === 3 && !isEdge) continue;
              if (highlightState === 2 && !isEdge && (flags & 2048) === 0) {
                cr = baseGray[0] * 0.92 + (poly.rgba[0] / 255) * 0.08;
                cg = baseGray[1] * 0.92 + (poly.rgba[1] / 255) * 0.08;
                cb = baseGray[2] * 0.92 + (poly.rgba[2] / 255) * 0.08;
                ca = Math.min(dimAlpha, lAlpha) * (poly.rgba[3] / 255);
              } else {
                cr = poly.rgba[0] / 255; cg = poly.rgba[1] / 255; cb = poly.rgba[2] / 255;
                const alpha = highlightState === 4 && !isEdge ? Math.min(dimAlpha, lAlpha)
                  : highlightState === 2 && (flags & 2048) !== 0 ? Math.min(0.65, lAlpha) : lAlpha;
                ca = (poly.rgba[3] / 255) * alpha;
              }
            }
          }
        }
        if (ca <= 0.002) continue;
        if (!bound) {
          bound = true;
          gl.useProgram(this.polyProg);
          gl.uniform4f(this.polyU.u_cam, c.center.x, c.center.y, c.zoom, flipSign);
          gl.uniform2f(this.polyU.u_rot, rotCos, rotSin);
          gl.uniform2f(this.polyU.u_view, c.width, c.height);
          gl.bindVertexArray(this.polyVAO);
          gl.enable(gl.STENCIL_TEST);
        }
        gl.colorMask(false, false, false, false);
        gl.stencilFunc(gl.ALWAYS, 0, 0xff);
        gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
        gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
        gl.drawElements(gl.TRIANGLES, poly.fanCount, gl.UNSIGNED_INT, poly.fanOffset);

        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
        gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
        gl.uniform4f(this.polyU.u_polyColor, cr, cg, cb, ca);
        gl.drawArrays(gl.TRIANGLES, poly.quadStart, 6);
      }
      if (bound) {
        gl.disable(gl.STENCIL_TEST);
        gl.colorMask(true, true, true, true);
      }
    };

    let usedZoneCache = false;
    if (!hasSelected && !highlightState && this.bgPolyBounds && this.polyVertTotal >= 20000) {
      const bb = this.bgPolyBounds;
      const bw = bb.maxX - bb.minX, bh = bb.maxY - bb.minY;
      const maxDim = Math.min(2048, this.maxRasterSide || 2048);
      const texW = bw >= bh ? maxDim : Math.max(64, Math.round(maxDim * (bw / bh)));
      const texH = bh > bw ? maxDim : Math.max(64, Math.round(maxDim * (bh / bw)));
      const cacheZoom = Math.min(texW / bw, texH / bh);
      if (c.zoom <= cacheZoom * 3.5) {
        let sig = `${catMask}|${sideMask}|${footprintMask}|${zoneMask}`;
        for (let i = 0; i < bb.layerIds.length; i++) sig += `|${bb.layerIds[i]}:${alphaVec[bb.layerIds[i]]}`;
        if (this.zoneCacheKey !== sig || !this.zoneFbo || this.zoneCacheMeta?.texW !== texW || this.zoneCacheMeta?.texH !== texH) {
          if (!this.zoneFbo) this.zoneFbo = gl.createFramebuffer();
          if (!this.zoneTex) {
            this.zoneTex = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, this.zoneTex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          }
          if (!this.zoneStencil) this.zoneStencil = gl.createRenderbuffer();
          gl.bindTexture(gl.TEXTURE_2D, this.zoneTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, texW, texH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
          gl.bindRenderbuffer(gl.RENDERBUFFER, this.zoneStencil);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.STENCIL_INDEX8, texW, texH);
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.zoneFbo);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.zoneTex, 0);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.zoneStencil);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
            gl.viewport(0, 0, texW, texH);
            gl.disable(gl.STENCIL_TEST);
            gl.colorMask(true, true, true, true);
            gl.clearColor(0, 0, 0, 0);
            gl.clearStencil(0);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            const fboCx = (bb.minX + bb.maxX) * 0.5, fboCy = (bb.minY + bb.maxY) * 0.5;
            gl.useProgram(this.polyProg);
            gl.uniform4f(this.polyU.u_cam, fboCx, fboCy, cacheZoom, 1);
            gl.uniform2f(this.polyU.u_rot, 1, 0);
            gl.uniform2f(this.polyU.u_view, texW, texH);
            gl.bindVertexArray(this.polyVAO);
            gl.enable(gl.STENCIL_TEST);
            for (let i = 0; i < this.bgPolyBatches.length; i++) {
              const poly = this.bgPolyBatches[i];
              const flags = poly.flags;
              const catIdx = flags & 15;
              if (catIdx < 15 && (catMask & (1 << catIdx)) === 0) continue;
              const sideBits = (flags >> 4) & 3;
              if (sideBits !== 0 && (sideMask & sideBits) === 0) continue;
              const mountingBits = (flags >> MOUNTING_SHIFT) & ALL_MOUNTING_BITS;
              if (mountingBits !== 0 && (footprintMask & mountingBits) === 0) continue;
              if ((flags & 256) !== 0 && (zoneMask & 1) === 0) continue;
              const lAlpha = alphaVec[poly.layerId];
              if (lAlpha <= 0) continue;
              const ca = (poly.rgba[3] / 255) * lAlpha;
              if (ca <= 0.002) continue;
              gl.colorMask(false, false, false, false);
              gl.stencilFunc(gl.ALWAYS, 0, 0xff);
              gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
              gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
              gl.drawElements(gl.TRIANGLES, poly.fanCount, gl.UNSIGNED_INT, poly.fanOffset);
              gl.colorMask(true, true, true, true);
              gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
              gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO);
              gl.uniform4f(this.polyU.u_polyColor, poly.rgba[0] / 255, poly.rgba[1] / 255, poly.rgba[2] / 255, ca);
              gl.drawArrays(gl.TRIANGLES, poly.quadStart, 6);
            }
            gl.disable(gl.STENCIL_TEST);
            gl.colorMask(true, true, true, true);
            this.zoneCacheKey = sig;
            this.zoneCacheMeta = {
              texW, texH,
              minX: fboCx - (texW * 0.5) / cacheZoom,
              minY: fboCy - (texH * 0.5) / cacheZoom,
              maxX: fboCx + (texW * 0.5) / cacheZoom,
              maxY: fboCy + (texH * 0.5) / cacheZoom,
            };
          } else {
            this.zoneCacheKey = null;
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, w, h);
        }
        if (this.zoneCacheKey === sig && this.zoneCacheMeta) {
          const m = this.zoneCacheMeta;
          gl.useProgram(this.zoneQuadProg);
          gl.uniform4f(this.zoneQuadU.u_cam, c.center.x, c.center.y, c.zoom, flipSign);
          gl.uniform2f(this.zoneQuadU.u_rot, rotCos, rotSin);
          gl.uniform2f(this.zoneQuadU.u_view, c.width, c.height);
          gl.uniform4f(this.zoneQuadU.u_bounds, m.minX, m.minY, m.maxX, m.maxY);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, this.zoneTex);
          gl.uniform1i(this.zoneQuadU.u_tex, 1);
          gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.bindVertexArray(this.zoneQuadVAO);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.selTex);
          usedZoneCache = true;
        }
      }
    }
    if (!usedZoneCache) drawPolys(hasSelected || highlightState ? this.bgPolys : this.bgPolyBatches, 0);
    if (this.segCount > 0) {
      bindCommon(this.segProg, this.segU, 0);
      gl.bindVertexArray(this.segVAO);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.segCount);
    }
    if (this.shapeCount > 0) {
      bindCommon(this.shapeProg, this.shapeU, 0);
      gl.bindVertexArray(this.shapeVAO);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.shapeCount);
    }
    drawPolys(this.fgPolys, 0);

    if (hasSelected && highlightState >= 1) {
      drawPolys(this.bgPolys, 1);
      if (this.segCount > 0) {
        bindCommon(this.segProg, this.segU, 1);
        gl.bindVertexArray(this.segVAO);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.segCount);
      }
      if (this.shapeCount > 0) {
        bindCommon(this.shapeProg, this.shapeU, 1);
        gl.bindVertexArray(this.shapeVAO);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.shapeCount);
      }
      drawPolys(this.fgPolys, 1);
    }

    if (this.drillCount > 0) {
      bindCommon(this.shapeProg, this.shapeU, 2);
      gl.bindVertexArray(this.drillVAO);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.drillCount);
    }
    drawPolys(this.drillPolys, 2);

    gl.bindVertexArray(null);
    if (!moving && viewport.pcb) this.motionRaster = this.cameraRaster(viewport, c, c.width, c.height);
    return true;
  }

  hide() {
    if (this.canvas && this.canvas.style.display !== 'none') this.canvas.style.display = 'none';
  }

  dispose() {
    this.hide();
    if (this.lostHandler && this.canvas) this.canvas.removeEventListener('webglcontextlost', this.lostHandler);
    const gl = this.gl;
    if (gl) {
      for (const b of [this.quadBuf, this.segBuf, this.shapeBuf, this.drillBuf, this.paperBuf, this.polyBuf, this.polyIndexBuf]) {
        if (b) gl.deleteBuffer(b);
      }
      for (const v of [this.segVAO, this.shapeVAO, this.drillVAO, this.paperVAO, this.polyVAO, this.zoneQuadVAO]) {
        if (v) gl.deleteVertexArray(v);
      }
      if (this.selTex) gl.deleteTexture(this.selTex);
      if (this.zoneTex) gl.deleteTexture(this.zoneTex);
      if (this.zoneStencil) gl.deleteRenderbuffer(this.zoneStencil);
      if (this.zoneFbo) gl.deleteFramebuffer(this.zoneFbo);
      for (const p of [this.segProg, this.shapeProg, this.polyProg, this.zoneQuadProg]) {
        if (p) gl.deleteProgram(p);
      }
    }
    this.surface?.remove();
    this.gl = null;
  }
}

const KiCadWebGL2 = Object.freeze({ WebGL2Scene, parseRGBA, selectionAccent, partContextAlpha, mountingVisible });
root.KiCadWebGL2 = KiCadWebGL2;
})(globalThis);
/* Owned browser Canvas2D engine. Geometry and source coordinates are in millimetres. */

((root) => {

  "use strict";

  const padLabels=root.KiCadPadLabels||(typeof require==='function'?require('./pad-labels.js'):null);
  const {mountingVisible} = root.KiCadWebGL2;
  const finitePoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
  const schematicPalettes=Object.freeze({
    dark:Object.freeze({'#000000':'#e8edf5','#840000':'#f2bb74','#a90000':'#ff8587','#008400':'#59dba8','#008484':'#65c6ed','#000080':'#71aaff','#a0a0a0':'#718298','#725600':'#8bbcff','#0000c2':'#71aaff'}),
    light:Object.freeze({})
  });
  function schematicColor(color,dark){return schematicPalettes[dark?'dark':'light'][String(color).toLowerCase()]||color;}

  function arcThrough(a,b,c) {

    if (![a,b,c].every(finitePoint)) return null;

    const d=2*(a.x*(b.y-c.y)+b.x*(c.y-a.y)+c.x*(a.y-b.y));

    if (Math.abs(d)<1e-10) return null;

    const aa=a.x*a.x+a.y*a.y,bb=b.x*b.x+b.y*b.y,cc=c.x*c.x+c.y*c.y;

    const x=(aa*(b.y-c.y)+bb*(c.y-a.y)+cc*(a.y-b.y))/d,y=(aa*(c.x-b.x)+bb*(a.x-c.x)+cc*(b.x-a.x))/d;

    const start=Math.atan2(a.y-y,a.x-x),mid=Math.atan2(b.y-y,b.x-x),end=Math.atan2(c.y-y,c.x-x);

    const turn=n=>(n+Math.PI*4)%(Math.PI*2);

    return {x,y,r:Math.hypot(a.x-x,a.y-y),start,end,ccw:turn(mid-start)>turn(end-start)};

  }

  function points(p) {

    if(p.type==='arc'){const a=arcThrough(p.start,p.mid,p.end);if(a){let delta=a.end-a.start;if(a.ccw){while(delta>0)delta-=Math.PI*2;}else{while(delta<0)delta+=Math.PI*2;}return Array.from({length:33},(_,i)=>({x:a.x+Math.cos(a.start+delta*i/32)*a.r,y:a.y+Math.sin(a.start+delta*i/32)*a.r}));}return [p.start,p.end].filter(finitePoint);}

    if(p.points)return p.points.filter(finitePoint);

    if(p.type==='circle'||p.type==='pad'&&p.r)return [{x:p.x-p.r,y:p.y-p.r},{x:p.x+p.r,y:p.y+p.r}];

    if(p.type==='text'){const size=p.fontHeight||p.size||1.27,lines=String(p.text||'').split('\n'),w=Math.max(...lines.map(line=>Array.from(line).length))*(p.fontWidth||size)*.65,h=size*1.4,span=(lines.length-1)*size*(p.lineSpacing||1.5)/2,angle=(p.angle||0)*Math.PI/180,left=p.align==='left'?0:p.align==='right'?-w:-w/2,top=(p.baseline==='top'?0:p.baseline==='bottom'?-h:-h/2)-span,bottom=top+h+span*2;return [{x:left,y:top},{x:left+w,y:top},{x:left+w,y:bottom},{x:left,y:bottom}].map(q=>({x:p.x+q.x*Math.cos(angle)-q.y*Math.sin(angle),y:p.y+q.x*Math.sin(angle)+q.y*Math.cos(angle)}));}

    return finitePoint(p)?[p]:[];

  }

  function bounds(primitives, includeFrame=false){

    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;

    for(const p of primitives){
      if(p.hidden||(p.frame&&!includeFrame))continue;
      const pad=(p.width||0)/2,zone=p.zoneBounds;
      if(zone){
        minX=Math.min(minX,zone.x-pad);minY=Math.min(minY,zone.y-pad);
        maxX=Math.max(maxX,zone.x+zone.w+pad);maxY=Math.max(maxY,zone.y+zone.h+pad);
        continue;
      }
      for(const q of points(p)){minX=Math.min(minX,q.x-pad);minY=Math.min(minY,q.y-pad);maxX=Math.max(maxX,q.x+pad);maxY=Math.max(maxY,q.y+pad);}
    }

    return minX===Infinity?null:{x:minX,y:minY,w:Math.max(.01,maxX-minX),h:Math.max(.01,maxY-minY)};

  }

  function distanceToSegment(x,y,ax,ay,bx,by){
    const dx=bx-ax,dy=by-ay,lengthSquared=dx*dx+dy*dy;
    const t=lengthSquared?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/lengthSquared)):0;
    return Math.hypot(x-ax-t*dx,y-ay-t*dy);
  }
  function segmentDistance(p,a,b){return distanceToSegment(p.x,p.y,a.x,a.y,b.x,b.y);}
  function bezierPoints(control,tolerance=.01){
    if(!Array.isArray(control)||control.length!==4||!control.every(finitePoint))return [];
    const out=[control[0]],mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2}),epsilon=Math.max(1e-6,Number.isFinite(tolerance)?tolerance:.01);
    const split=(a,b,c,d,depth)=>{if(depth>=10||Math.max(segmentDistance(b,a,d),segmentDistance(c,a,d))<=epsilon){out.push(d);return;}const ab=mid(a,b),bc=mid(b,c),cd=mid(c,d),abc=mid(ab,bc),bcd=mid(bc,cd),center=mid(abc,bcd);split(a,ab,abc,center,depth+1);split(center,bcd,cd,d,depth+1);};
    split(...control,0);return out;
  }

  function inside(p,poly){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;}

  function packedZoneDistance(coordinates,{x,y}){
    let hit=false;
    for(let i=0,j=coordinates.length-2;i<coordinates.length;j=i,i+=2){
      const ax=coordinates[i],ay=coordinates[i+1],bx=coordinates[j],by=coordinates[j+1];
      if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)hit=!hit;
    }
    if(hit)return null;

    let distance=Infinity;
    for(let i=2;i<coordinates.length;i+=2){
      distance=Math.min(distance,distanceToSegment(x,y,coordinates[i-2],coordinates[i-1],coordinates[i],coordinates[i+1]));
    }
    return Math.min(distance,distanceToSegment(x,y,coordinates.at(-2),coordinates.at(-1),coordinates[0],coordinates[1]));
  }

  function hitPrimitive(p,at,tolerance){

    if(p.hole||p.frame)return false;

    if(p.type==='circle'||p.type==='pad'&&p.r){const dist=Math.hypot(at.x-p.x,at.y-p.y);return p.fill?dist<=p.r+tolerance:Math.abs(dist-p.r)<=tolerance+(p.width||.1)/2;}

    if(p.type==='polygon'&&p.fill&&p.zoneCoordinates?.length>=6){
      const distance=packedZoneDistance(p.zoneCoordinates,at);
      return distance===null||distance<=tolerance+(p.width||.1)/2;
    }

    const poly=p.type==='bezier'?bezierPoints(p.points,Math.max(1e-6,tolerance/2)):points(p);

    // Outline graphics own their stroke, not the objects enclosed by it.
    if((p.type==='pad'||p.type==='text'||p.type==='image'||p.type==='bezier'&&p.fill||p.type==='polygon'&&(p.fill||['symbol','footprint','footprint-hit','sheet','global_label','hierarchical_label','sheet-pin'].includes(p.kind)))&&inside(at,poly))return true;

    const limit=tolerance+(p.width||.1)/2;

    for(let i=1;i<poly.length;i++)if(segmentDistance(at,poly[i-1],poly[i])<=limit)return true;

    return p.type==='polygon'&&poly.length>2&&segmentDistance(at,poly.at(-1),poly[0])<=limit;

  }
  function primitiveDistance(p,at,tolerance=.01){
    if(!p||p.frame||p.hole)return Infinity;
    if(p.type==='circle'||p.type==='pad'&&p.r){const distance=Math.hypot(at.x-p.x,at.y-p.y);return Math.max(0,(p.fill?distance-p.r:Math.abs(distance-p.r))-(p.width||.1)/2);}
    if(p.type==='polygon'&&p.fill&&p.zoneCoordinates?.length>=6){
      const distance=packedZoneDistance(p.zoneCoordinates,at);
      return distance===null?0:Math.max(0,distance-(p.width||.1)/2);
    }
    const path=p.type==='bezier'?bezierPoints(p.points,tolerance):points(p);let distance=Infinity;
    if((['pad','text','image'].includes(p.type)||p.type==='bezier'&&p.fill||p.type==='polygon'&&(p.fill||['symbol','footprint','footprint-hit','sheet','global_label','hierarchical_label','sheet-pin'].includes(p.kind)))&&inside(at,path))return 0;
    for(let i=1;i<path.length;i++)distance=Math.min(distance,segmentDistance(at,path[i-1],path[i]));
    if(['polygon','pad','image','text'].includes(p.type)&&path.length>2)distance=Math.min(distance,segmentDistance(at,path.at(-1),path[0]));
    return Math.max(0,distance-(p.width||.1)/2);
  }

  // Saved geometry is immutable between primitive-array replacements. Keep a
  // bounded grid, with large shapes in an overflow list rather than duplicating
  // them across thousands of cells. Text remains conservative for font metrics.
  function spatialBounds(p){
    if(!p||p.hidden||p.type==='text')return null;
    const pad=(p.width||.15)/2;
    if(p.zoneBounds){const b=p.zoneBounds;return{x:b.x-pad,y:b.y-pad,w:b.w+2*pad,h:b.h+2*pad};}
    if(p.type==='circle'||p.type==='pad'&&p.r){
      if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||!(p.r>=0))return null;
      const r=p.r+pad;return{x:p.x-r,y:p.y-r,w:Math.max(.01,2*r),h:Math.max(.01,2*r)};
    }
    if(p.type==='line'&&Array.isArray(p.points)&&p.points.length===2){
      const a=p.points[0],b=p.points[1];
      if(finitePoint(a)&&finitePoint(b)){
        const minX=Math.min(a.x,b.x)-pad,minY=Math.min(a.y,b.y)-pad;
        return{x:minX,y:minY,w:Math.max(.01,Math.max(a.x,b.x)+pad-minX),h:Math.max(.01,Math.max(a.y,b.y)+pad-minY)};
      }
    }
    if(p.type==='pad'&&finitePoint(p.padCenter)&&p.padWidth>0&&p.padHeight>0){
      const ang=(p.padAngle||0)*Math.PI/180,ca=Math.abs(Math.cos(ang)),sa=Math.abs(Math.sin(ang));
      const hw=(p.padWidth*ca+p.padHeight*sa)/2+pad,hh=(p.padWidth*sa+p.padHeight*ca)/2+pad;
      return{x:p.padCenter.x-hw,y:p.padCenter.y-hh,w:Math.max(.01,2*hw),h:Math.max(.01,2*hh)};
    }
    if(p.type==='arc'){const a=arcThrough(p.start,p.mid,p.end);if(a){const r=a.r+pad;return {x:a.x-r,y:a.y-r,w:2*r,h:2*r};}}
    const b=bounds([{...p,hidden:false,width:p.width||.15}],true);
    return b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)?b:null;
  }
  class SpatialIndex {
    constructor(primitives,geometryBounds){
      this.primitives=primitives;this.length=primitives.length;this.cells=new Map();this.overflow=[];
      const boxes=primitives.map(p=>{
        let box=geometryBounds.get(p);
        if(box===undefined){box=spatialBounds(p);geometryBounds.set(p,box);}
        return box;
      });
      let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
      for(const b of boxes)if(b){x=Math.min(x,b.x);y=Math.min(y,b.y);right=Math.max(right,b.x+b.w);bottom=Math.max(bottom,b.y+b.h);}
      this.box={x,y,w:Math.max(.01,right-x),h:Math.max(.01,bottom-y)};this.references=0;
      for(let i=0;i<boxes.length;i++){
        const b=boxes[i];if(!b){this.overflow.push(i);continue;}
        const range=this.range(b),count=(range.x1-range.x0+1)*(range.y1-range.y0+1);
        if(count>64||this.references+count>1000000){this.overflow.push(i);continue;}
        for(let cy=range.y0;cy<=range.y1;cy++)for(let cx=range.x0;cx<=range.x1;cx++){const key=cy*64+cx;if(!this.cells.has(key))this.cells.set(key,[]);this.cells.get(key).push(i);}
        this.references+=count;
      }
    }
    range(b){const grid=(value,origin,size)=>Math.max(0,Math.min(63,Math.floor((value-origin)/size*64)));return {x0:grid(b.x,this.box.x,this.box.w),x1:grid(b.x+b.w,this.box.x,this.box.w),y0:grid(b.y,this.box.y,this.box.h),y1:grid(b.y+b.h,this.box.y,this.box.h)};}
    query(b){
      const indices=new Set(this.overflow),range=this.range(b);
      if(range.x0===0&&range.y0===0&&range.x1===63&&range.y1===63)return this.primitives;
      if(b.x+b.w>=this.box.x&&b.x<=this.box.x+this.box.w&&b.y+b.h>=this.box.y&&b.y<=this.box.y+this.box.h)
        for(let y=range.y0;y<=range.y1;y++)for(let x=range.x0;x<=range.x1;x++)for(const i of this.cells.get(y*64+x)||[])indices.add(i);
      return [...indices].sort((a,b)=>a-b).map(i=>this.primitives[i]);
    }
  }

  // SPIKE-style copper labels: screen-sized, bounded, and derived only from saved nets.
  function netLabels(entries,camera,limit=1200,{showNumbers=true,showNetNames=true}={}){
    const output=[],boxes=new Map(),zoom=camera.zoom,view=camera.bbox;
    const cells=box=>{const result=[];for(let x=Math.floor(box.x/64);x<=Math.floor((box.x+box.w)/64);x++)for(let y=Math.floor(box.y/64);y<=Math.floor((box.y+box.h)/64);y++)result.push(x+":"+y);return result;};
    if(!(zoom>0)||!Number.isFinite(zoom))return output;
    const add=(p,name,x,y,angle,size)=>{
      if(output.length>=limit||!Number.isFinite(x+y+angle+size))return;
      const at=camera.world_to_screen({x,y}),r=angle*Math.PI/180,w=size*(Math.max(...name.split('\n').map(line=>line.length))*.65+1),h=size*1.2*name.split('\n').length;
      const bw=Math.abs(Math.cos(r))*w+Math.abs(Math.sin(r))*h,bh=Math.abs(Math.sin(r))*w+Math.abs(Math.cos(r))*h;
      const box={x:at.x-bw/2-3,y:at.y-bh/2-3,w:bw+6,h:bh+6};
      if(box.x<0||box.y<0||box.x+box.w>camera.width||box.y+box.h>camera.height||cells(box).some(key=>(boxes.get(key)||[]).some(b=>box.x<b.x+b.w&&box.x+box.w>b.x&&box.y<b.y+b.h&&box.y+box.h>b.y)))return;
      for(const key of cells(box)){if(!boxes.has(key))boxes.set(key,[]);boxes.get(key).push(box);}output.push({text:name,x:at.x,y:at.y,angle,size,primitive:p});
    };
    const labeledPads=new Set();
    // Pad identity takes collision priority over copper net labels. Defer only a
    // bounded number of trace/zone candidates; keep the pad stream lazy at cap.
    function* prioritized(){const copper=[];let scanned=0;for(const entry of entries){if(++scanned>12000)break;if(entry[0]?.kind==='pad')yield entry;else if(copper.length<Math.max(1,limit)*4)copper.push(entry);}yield* copper;}
    for(const [p,rawName] of prioritized()){
      if(output.length>=limit)break;
      let name=rawName;
      if(p.kind==='pad'&&!p.hole&&p.layer?.endsWith('.Cu')){
        // Most saved pads already carry exact dimensions. Reject unreadable
        // labels before allocating identity keys or walking polygon vertices.
        if(p.padWidth&&p.padHeight&&Math.min(p.padWidth,p.padHeight)*zoom<13)continue;
        const number=String(p.pinNumber??p.name??'');
        if(number.length>160||String(p.pinName||'').length>160||/[\x00-\x1f\x7f]/.test(number+String(p.pinName||'')))continue;
        const key=JSON.stringify([p.ownerUuid,p.uuid,number,p.padCenter]);
        if(labeledPads.has(key))continue;
        const b=p.padCenter&&p.padWidth&&p.padHeight?null:spatialBounds(p),center=p.padCenter||(b?{x:b.x+b.w/2,y:b.y+b.h/2}:null);
        if(!center)continue;
        const inset=p.padShape==='circle'?Math.SQRT1_2:1,width=(p.padWidth||b?.w||0)*zoom*inset,height=(p.padHeight||b?.h||0)*zoom*inset;
        if(Math.min(width,height)<13)continue;
        const layout=padLabels?.layout({number,pinName:p.pinName||'',net:typeof name==='string'?name:'',widthPx:width,heightPx:height,showNumbers,showNetNames});
        if(!layout)continue;
        const label=layout.text,size=layout.size;
        const start=output.length;let angle=p.padShape==='circle'?0:(p.padAngle||0)*(camera.flipped?-1:1)+(camera.quarterTurns||0)*90;angle=((angle+90)%180+180)%180-90;add(p,label,center.x,center.y,angle,size);
        if(output.length>start)labeledPads.add(key);
        continue;
      }
      if(!showNetNames||typeof name!=='string'||!name.trim()||name.length>160||p.hole||!p.layer?.endsWith('.Cu'))continue;
      if(p.kind==='track'&&p.type==='line'&&p.points?.length===2){
        const [a,b]=p.points,dx=b.x-a.x,dy=b.y-a.y,size=Math.min(11,p.width*zoom*.8);
        if(!(size>=7))continue;
        let lo=0,hi=1;
        for(const [d,q] of [[-dx,a.x-view.x],[dx,view.x+view.w-a.x],[-dy,a.y-view.y],[dy,view.y+view.h-a.y]]){
          if(d===0){if(q<0)hi=-1;}else if(d<0)lo=Math.max(lo,q/d);else hi=Math.min(hi,q/d);
        }
        if(hi<=lo||Math.hypot(dx,dy)*(hi-lo)*zoom<size*(name.length*.65+1))continue;
        const sa=camera.world_to_screen(a),sb=camera.world_to_screen(b);let angle=Math.atan2(sb.y-sa.y,sb.x-sa.x)*180/Math.PI;
        if(angle>90)angle-=180;if(angle< -90)angle+=180;
        const t=(lo+hi)/2;add(p,name,a.x+dx*t,a.y+dy*t,angle,size);
      }else if(p.kind==='zone'&&p.fill&&p.points?.length>=3){
        // Even/odd scanlines also avoid cut-outs represented by bridged polygon rings.
        const poly=p.points,size=11,needed=size*(name.length*.65+1)/zoom;
        let low=Infinity,high=-Infinity;for(const q of poly){low=Math.min(low,q.y);high=Math.max(high,q.y);}
        low=Math.max(low,view.y);high=Math.min(high,view.y+view.h);
        const intervals=y=>{const hits=[];for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i];if((a.y>y)!==(b.y>y))hits.push(a.x+(y-a.y)*(b.x-a.x)/(b.y-a.y));}hits.sort((a,b)=>a-b);const spans=[];for(let i=0;i+1<hits.length;i+=2)spans.push([Math.max(hits[i],view.x),Math.min(hits[i+1],view.x+view.w)]);return spans;};
        let best=null;
        for(const t of [.5,.25,.75]){const y=low+(high-low)*t;
          for(const [a,b] of intervals(y)){const x=(a+b)/2;
            if(b-a<needed||best&&b-a<=best.width)continue;
            if([-.8,0,.8].every(d=>intervals(y+d*size/zoom).some(([l,r])=>x-needed/2>=l&&x+needed/2<=r)))best={x,y,width:b-a};
          }
        }
        if(best){const angle=((camera.quarterTurns||0)*90+90)%180-90;add(p,name,best.x,best.y,angle,size);}
      }
    }
    return output;
  }

  function createWheelZoom(){
    let amount=0,cursor=null,frames=0,lastInput=null,lastFrame=null;
    // Leave room for a wheel burst to deliver its next input. A full GPU
    // redraw between notches is more expensive than transforming the preview.
    return {
      add(event,pageHeight,localCursor){
        if(!Number.isFinite(event.deltaY)||!event.deltaY)return false;
        const units=event.deltaMode===1?16:event.deltaMode===2?pageHeight:1;
        const pixels=Math.max(-120,Math.min(120,event.deltaY*units));
        amount=Math.max(-1.2,Math.min(1.2,amount-pixels*.0024));
        cursor=localCursor||{x:event.clientX,y:event.clientY};
        lastInput=Number.isFinite(event.timeStamp)?event.timeStamp:null;
        return true;
      },
      step(time,quietMs){
        if(!amount)return null;
        const animate=Number.isFinite(time);
        const elapsed=lastFrame===null?16:Math.max(1,Math.min(64,time-lastFrame));
        const easing=-Math.expm1(-elapsed/28);
        let fraction;
        if(quietMs===undefined){
          // The 3D orbit controller owns its own settling schedule.
          const aged=lastInput!==null&&time-lastInput>=180;
          fraction=!aged||(frames<3&&Math.abs(amount)>.025)?Math.min(frames<3?.65:1,easing):1;
        }else{
          const recent=lastInput===null||time-lastInput<quietMs;
          fraction=quietMs>=96&&recent?easing:frames===0?.65:1;
        }
        const remaining=amount*(1-fraction);
        const step=animate&&Math.abs(remaining)>.001?amount-remaining:amount;
        amount-=step;frames=amount?frames+1:0;
        lastFrame=animate&&amount?time:null;
        return {factor:Math.exp(step),cursor};
      },
      get pending(){return amount!==0;},
      idleFor(time){return lastInput===null||!Number.isFinite(time)?0:Math.max(0,time-lastInput);},
      moving(time,quietMs){
        return amount!==0 || (lastInput!==null && Number.isFinite(time) && time-lastInput<quietMs);
      },
      clear(){amount=0;cursor=null;frames=0;lastInput=null;lastFrame=null;}
    };
  }

  class Camera {
    constructor(width=800,height=600){this.width=width;this.height=height;this.zoom=4;this.center={x:0,y:0,set(x,y){this.x=x;this.y=y;}};this.flipped=false;this.quarterTurns=0;}
    get quarterTurns(){return this._quarterTurns;}
    set quarterTurns(value){this._quarterTurns=Number.isFinite(value)?Math.round(((value%4+4)%4)*90*1e9)/1e9/90%4:0;const angle=this._quarterTurns*Math.PI/2;this.rotationCos=Math.abs(Math.cos(angle))<1e-12?0:Math.cos(angle);this.rotationSin=Math.abs(Math.sin(angle))<1e-12?0:Math.sin(angle);}
    get bbox(){const co=Math.abs(this.rotationCos),si=Math.abs(this.rotationSin),w=(co*this.width+si*this.height)/this.zoom,h=(si*this.width+co*this.height)/this.zoom;return {x:this.center.x-w/2,y:this.center.y-h/2,w,h};}
    set bbox(b){if(!b||![b.x,b.y,b.w,b.h].every(Number.isFinite)||b.w<=0||b.h<=0)return;this.center.set(b.x+b.w/2,b.y+b.h/2);const co=Math.abs(this.rotationCos),si=Math.abs(this.rotationSin);this.zoom=Math.max(.001,Math.min(10000,Math.min(this.width/(co*b.w+si*b.h),this.height/(si*b.w+co*b.h))));}
    // Mirror saved world X, then rotate clockwise in screen coordinates.
    worldDeltaToScreen(p){const x=p.x*this.zoom*(this.flipped?-1:1),y=p.y*this.zoom;return{x:x*this.rotationCos-y*this.rotationSin,y:x*this.rotationSin+y*this.rotationCos};}
    screenDeltaToWorld(p){const x=p.x/this.zoom,y=p.y/this.zoom;return{x:(x*this.rotationCos+y*this.rotationSin)*(this.flipped?-1:1),y:-x*this.rotationSin+y*this.rotationCos};}
    screen_to_world(p){const d=this.screenDeltaToWorld({x:p.x-this.width/2,y:p.y-this.height/2});return{x:this.center.x+d.x,y:this.center.y+d.y};}
    world_to_screen(p){const d=this.worldDeltaToScreen({x:p.x-this.center.x,y:p.y-this.center.y});return{x:this.width/2+d.x,y:this.height/2+d.y};}

  }

  const objectTypes=Object.freeze([
    ['arcs','Arcs'],['pads','Pads'],['vias','Vias'],['tracks','Tracks'],['texts','Texts'],
    ['fills','Fills'],['polygons','Polygons'],['regions','Regions'],['graphics','Graphics'],
    ['bodies','3D bodies'],['dimensions','Dimensions'],['rooms','Rooms']
  ].map(([id,label])=>Object.freeze({id,label})));
  function objectCategory(p){
    if(!p||p.frame||p.kind==='footprint-hit')return null;
    if(p.objectCategory)return p.objectCategory;
    if(p.kind==='drill')return p.ownerUuid?'pads':'vias';
    if(p.kind==='pad')return 'pads';if(p.kind==='via')return 'vias';
    if(p.type==='text')return 'texts';if(p.type==='arc')return 'arcs';
    if(p.kind==='track'||p.kind==='segment')return 'tracks';
    if(p.kind==='zone')return 'fills';if(p.kind==='zone-outline')return 'polygons';
    if(['gr_poly','fp_poly'].includes(p.kind))return p.fill?'regions':'polygons';
    if(p.fill)return 'fills';return 'graphics';
  }
  function objectVisible(p,state={}){
    if(!p||p.frame)return true;
    if(state.mounting && state.mounting !== 'all' && !mountingVisible(p,state.mounting))return false;
    const category=objectCategory(p),hidden=state.hiddenTypes;
    if(category&&(hidden?.has?.(category)||Array.isArray(hidden)&&hidden.includes(category)))return false;
    const layer=p.layer||'';return !(state.side==='top'&&layer.startsWith('B.'))&&!(state.side==='bottom'&&layer.startsWith('F.'));
  }
  class Viewport extends EventTarget {

    constructor(host,options={}){

      super();this.host=host;this.geometryBounds=new WeakMap();this.frameRequest=null;this.canvas=document.createElement('canvas');this.canvas.className='owned-canvas';this.canvas.tabIndex=0;this.canvas.setAttribute('aria-label','Interactive KiCad drawing; click to select, right-drag to pan, wheel to zoom');host.append(this.canvas);

      this.ctx=this.canvas.getContext('2d');if(!this.ctx)throw new Error('Canvas2D rendering is unavailable.');this.viewport={camera:new Camera()};this.primitives=[];this.visibleLayers=new Set();this.dark=Boolean(options.dark);this.pcb=Boolean(options.pcb);this.showPinOneMarkers=options.showPinOneMarkers!==false;this.showTerminalNumbers=options.showTerminalNumbers!==false;this.netNames=new Map();this.grid=false;this.selected=null;this.drag=null;this.netHighlight=null;this.netPrimitives=new Set();this.isolateNet=false;this.paperVisible=options.worksheet!==false;this.worksheetVisible=options.worksheet!==false;this.activeLayer='F.Cu';this.focusedLayer=null;this.layerFocusMode='dim';this.layerSnapshot=null;this.layerPresetName=null;
      this.acceleration=options.acceleration==='off'?'off':'auto';this.motion=null;this.motionSnapshot=null;this.motionSnapshotState=null;this.motionActive=false;this.motionFailed=false;this.wheelSettleTimer=null;this.wheelMotion=false;this.wheelZoom=createWheelZoom();

      this.layers={query_point:at=>this.query(at).map(p=>({bbox:{context:{uuid:p.uuid,reference:p.reference,kind:p.kind,name:p.name,pinNumber:p.pinNumber,pinName:p.pinName,ownerUuid:p.ownerUuid,connectPoint:p.connectPoint,parent:p.ownerUuid?{uuid:p.ownerUuid}:null},primitive:p}}))};

      this.handlers=[];const listen=(name,fn,opts)=>{this.canvas.addEventListener(name,fn,opts);this.handlers.push(()=>this.canvas.removeEventListener(name,fn,opts));};

      listen('pointerdown',e=>{if(e.button===1||e.button===2){e.preventDefault();this.drag={x:e.clientX,y:e.clientY,id:e.pointerId,moved:false};this.canvas.setPointerCapture(e.pointerId);}});

      listen('pointermove',e=>{if(!this.drag||this.drag.id!==e.pointerId)return;const dx=e.clientX-this.drag.x,dy=e.clientY-this.drag.y;if(!dx&&!dy)return;this.drag.moved=true;const c=this.viewport.camera,d=c.screenDeltaToWorld({x:dx,y:dy});c.center.x-=d.x;c.center.y-=d.y;this.drag.x=e.clientX;this.drag.y=e.clientY;this.requestDraw();});

      const endDrag=e=>{if(!this.drag||this.drag.id!==e.pointerId)return;const moved=this.drag.moved;this.drag=null;if(moved)this.finishMotion();};
      listen('pointerup',e=>{endDrag(e);if(this.canvas.hasPointerCapture(e.pointerId))this.canvas.releasePointerCapture(e.pointerId);});
      listen('pointercancel',endDrag);listen('lostpointercapture',endDrag);

      listen('click',e=>{if(e.pointerType==='touch'&&this.touchNetPick?.(e))return;const r=this.canvas.getBoundingClientRect(),at=this.viewport.camera.screen_to_world({x:e.clientX-r.left,y:e.clientY-r.top});const hit=this.query(at)[0];this.select(hit?{primitive:hit,context:{uuid:hit.uuid,reference:hit.reference,kind:hit.kind,name:hit.name,pinNumber:hit.pinNumber,pinName:hit.pinName,ownerUuid:hit.ownerUuid,connectPoint:hit.connectPoint,parent:hit.ownerUuid?{uuid:hit.ownerUuid}:null}}:null,{multi:Boolean(e.ctrlKey||e.metaKey||e.shiftKey),individual:Boolean(e.shiftKey&&!e.ctrlKey&&!e.metaKey)});});

      listen('wheel',event=>{
        if(!Number.isFinite(event.deltaY)||!event.deltaY)return;
        const rect=(this.wheelMotion&&this._canvasRect)||this.canvas.getBoundingClientRect();
        this._canvasRect=rect;
        const cursor={x:event.clientX-rect.left,y:event.clientY-rect.top};
        this.wheelZoom.add(event,this.viewport.camera.height,cursor);
        event.preventDefault();
        if(typeof requestAnimationFrame!=='function'){this.applyWheelZoom();this.draw();return;}
        this.wheelMotion=true;
        this.stopWheelSettleTimer();
        this.requestDraw();
      },{passive:false});

      listen('contextmenu',e=>e.preventDefault());

      this.observer=new ResizeObserver(()=>{if(this.resize())this.draw();});this.observer.observe(host);this.resize();

    }

    resize(){const r=this.host.getBoundingClientRect(),c=this.viewport.camera;this._canvasRect=r;const previousWidth=c.width,previousHeight=c.height;c.width=Math.max(1,r.width);c.height=Math.max(1,r.height);const dpr=globalThis.devicePixelRatio||1;const width=Math.max(1,Math.round(c.width*dpr)),height=Math.max(1,Math.round(c.height*dpr));const changed=c.width!==previousWidth||c.height!==previousHeight||this.canvas.width!==width||this.canvas.height!==height;if(this.canvas.width!==width)this.canvas.width=width;if(this.canvas.height!==height)this.canvas.height=height;const cssWidth=c.width+'px',cssHeight=c.height+'px';if(this.canvas.style.width!==cssWidth)this.canvas.style.width=cssWidth;if(this.canvas.style.height!==cssHeight)this.canvas.style.height=cssHeight;if(this.pendingFit&&r.width>1&&r.height>1){const pending=this.pendingFit;this.pendingFit=null;if(pending==='page')this.zoom_to_page();else if(pending==='board')this.zoom_to_board();else c.bbox=pending;return true;}return changed;}

    fitBounds(box){
      if(!box||![box.x,box.y,box.w,box.h].every(Number.isFinite)||box.w<=0||box.h<=0)return false;
      this.pendingFit=null;
      this.resize();
      const camera=this.viewport.camera;
      // In a hidden companion iframe the observed surface can be 1 × 1.
      // Resolve the saved world bounds once the drawing has a real viewport.
      if(camera.width<=1||camera.height<=1)this.pendingFit={...box};
      else camera.bbox=box;
      return true;
    }

    cancelBoundsFit(){if(this.pendingFit&&typeof this.pendingFit==='object')this.pendingFit=null;}

    setDocument(design,path,inheritedFonts){
      this.pendingFit=null;this.resize();this.flexDocument=null;this.flexOutline=null;this.design=design;this.document={filename:path};this.primitives=design.primitives;this.visibleLayers=new Set(design.layers||[]);this.selected=null;this.focusedLayer=null;this.layerSnapshot=null;this.layerPresetName=null;this.setNetHighlight(null);
      const ownFonts=design.embeddedFonts;
      const assets=ownFonts||inheritedFonts,faces=new Set();
      if(assets?.length&&root.KiCadEmbeddedFonts){
        for(const p of design.primitives)if(typeof p.fontFace==='string')faces.add(p.fontFace.trim().toLowerCase());
      }
      if(this.embeddedFontSet&&this.fontSource===assets&&this.inheritedFonts===inheritedFonts&&faces.size&&
         [...faces].every(face=>this.fontFaces.has(face))){this.zoom_to_board();this.draw();return;}
      this.embeddedFontSet?.dispose();
      this.embeddedFontSet=null;
      this.fontSource=assets;
      this.inheritedFonts=inheritedFonts;
      this.fontFaces=faces;
      this.zoom_to_board();
      this.draw();
      if(!faces.size)return;
      const localNames=new Set(ownFonts?.map(asset=>asset.name));
      const candidates=ownFonts&&inheritedFonts&&ownFonts!==inheritedFonts
        ? [...ownFonts,...inheritedFonts.filter(asset=>!localNames.has(asset.name))]
        : assets;
      this.embeddedFontSet=root.KiCadEmbeddedFonts.mount(candidates,faces,()=>{
        this.geometryBounds=new WeakMap();
        this.textBoundsCache=new WeakMap();
        this.spatialIndex=null;
        this.releaseMotion();
        this.draw();
      },(name,error)=>{
        const message='Embedded font '+name+': '+error;
        if(design.warnings&&!design.warnings.includes(message))design.warnings.push(message);
      });
    }

    get dnpSymbolIds(){return this.pcb?null:this.dnpSymbolsByFile?.get(this.document?.filename);}
    get dnpSymbolColor(){return this.dark?'#c0a5dd':'#73538b';}
    get primitives(){return this._primitives;}
    set primitives(value){this.hoverNet=null;this.hoverParts=null;if(this.hoverCanvas)this.hoverCanvas.hidden=true;this.releaseImages();if(this._spatialWarmHandle!=null){root.cancelIdleCallback?.(this._spatialWarmHandle);this._spatialWarmHandle=null;}this._primitives=value;this.spatialIndex=null;this.boardBounds=null;this.geometryBounds=new WeakMap();this.textBoundsCache=new WeakMap();this.pointCache=new WeakMap();this.pathCache=new WeakMap();this.pathCachePoints=0;this.pathCacheCount=0;this.ownedGeometry=new Map();let maxPad=0,hasUnmeasuredPad=false;for(const p of value||[]){
      if(p.kind==='pad'&&!p.hole&&p.layer?.endsWith('.Cu')){
        if(p.padWidth>0&&p.padHeight>0){const m=Math.min(p.padWidth,p.padHeight);if(m>maxPad)maxPad=m;}
        else if(p.r>0){const m=p.r*Math.SQRT2;if(m>maxPad)maxPad=m;}
        else hasUnmeasuredPad=true;
      }
      const owner=p.ownerUuid||(p.kind==='symbol'&&p.reference?p.uuid:null);
      if(!owner||p.kind==='footprint-hit')continue;
      const list=this.ownedGeometry.get(owner)||[];
      list.push(p);this.ownedGeometry.set(owner,list);
    }this.maxPadExtent=hasUnmeasuredPad?Infinity:maxPad;}
    releaseImages(){for(const entry of this.images?.values()||[]){if(!entry.image)continue;entry.image.onload=entry.image.onerror=null;entry.image.src='';}this.images=new Map();this.imagePixels=0;}
    imageResource(p){
      if(this.images.has(p))return this.images.get(p);
      const invalid={ready:false};this.images.set(p,invalid);
      const width=p.pixelWidth,height=p.pixelHeight,pixels=width*height;
      if(typeof root.Image!=='function'||typeof p.dataUrl!=='string'||p.dataUrl.length>5600000||!/^data:image\/(?:png;base64,iVBORw0KGgo|bmp;base64,Qk[0123])[A-Za-z0-9+/]*={0,2}$/.test(p.dataUrl)||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||pixels>16777216||this.imagePixels+pixels>16777216||this.images.size>128)return invalid;
      this.imagePixels+=pixels;const image=new root.Image(),entry={image,ready:false};this.images.set(p,entry);image.decoding='async';
      image.onload=()=>{if(this.disposed||this.images.get(p)!==entry)return;entry.ready=image.naturalWidth===width&&image.naturalHeight===height;if(entry.ready)this.requestDraw();};
      image.onerror=()=>{entry.ready=false;};image.src=p.dataUrl;return entry;
    }
    candidates(box){
      if(this.primitives.length<512)return this.primitives;
      const bb=this.boardBounds;
      if(!this.spatialIndex&&bb&&box&&box.x<=bb.x&&box.y<=bb.y&&box.x+box.w>=bb.x+bb.w&&box.y+box.h>=bb.y+bb.h)return this.primitives;
      if(!this.spatialIndex||this.spatialIndex.length!==this.primitives.length)this.spatialIndex=new SpatialIndex(this.primitives,this.geometryBounds);
      return this.spatialIndex.query(box);
    }
    geometryVisible(p){if(this.layerPresetName==='board'&&(p.frame||p.property||p.kind==='pin-number'||p.kind==='zone-outline'))return false;if(p.kind==='pin-number'&&this.showTerminalNumbers===false)return false;if(p.hidden||!objectVisible(p,this.objectVisibility)||(p.kind==='zone'&&this.showFilledCopper===false)||(p.kind==='zone-outline'&&this.showZoneOutlines===false))return false;if(p.kind==='footprint-hit'){const children=this.ownedGeometry?.get(p.ownerUuid||p.uuid);if(children?.length)return children.some(child=>this.geometryVisible(child)&&(!child.layer||this.visibleLayers.has(child.layer)));}return true;}
    setObjectVisibility({hiddenTypes=[],side='all',mounting='all'}={}){
      this.objectVisibility={
        hiddenTypes:new Set(hiddenTypes.filter(id=>objectTypes.some(type=>type.id===id))),
        side:['all','top','bottom'].includes(side)?side:'all',
        mounting:['all','smd','tht','none'].includes(mounting)?mounting:'all'
      };
      if(this.selected&&!this.geometryVisible(this.selected))this.selected=null;
      if(this._primitives?.length)this.finishMotion();
    }
    setZoneVisibility({filled=this.showFilledCopper!==false,outlines=this.showZoneOutlines!==false}={}){this.showFilledCopper=Boolean(filled);this.showZoneOutlines=Boolean(outlines);this.finishMotion();}
    setNetNames(nets){this.netNames=new Map();for(const net of nets||[])for(const p of net.primitives||[])this.netNames.set(p,net.name);}
    drawNetNames(){
      if(this.layerPresetName==='board'||!this.pcb||(!this.showNetNames&&!this.showTerminalNumbers)||!this.netNames||this.objectVisibility?.hiddenTypes.has('texts'))return;
      if(!this.showNetNames&&this.maxPadExtent*this.viewport.camera.zoom<13)return;
      const viewport=this;
      // Consume in saved draw order, stopping visibility/name work at the cap.
      function* entries(){for(const p of viewport.candidates(viewport.viewport.camera.bbox))if((viewport.netNames.has(p)||p.kind==='pad')&&viewport.geometryVisible(p)&&viewport.visibleLayers.has(p.layer)&&(!viewport.focusedLayer||p.layer===viewport.focusedLayer)&&(!(viewport.netHighlight&&viewport.highlightMode!=='bright')||viewport.netPrimitives.has(p)))yield [p,viewport.netNames.get(p)||p.netName||''];}
      const labels=netLabels(entries(),this.viewport.camera,1200,{showNumbers:this.showTerminalNumbers!==false,showNetNames:this.showNetNames===true}),ctx=this.ctx;
      ctx.save();ctx.font='11px monospace';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';ctx.lineWidth=3;
      ctx.fillStyle=this.dark?'#f3f8fa':'#17212b';ctx.strokeStyle=this.dark?'#101820':'#ffffff';
      for(const label of labels){ctx.save();ctx.translate(label.x,label.y);ctx.rotate(label.angle*Math.PI/180);ctx.font=label.size+'px monospace';const lines=label.text.split('\n');lines.forEach((line,i)=>{const y=(i-(lines.length-1)/2)*label.size*1.2;ctx.strokeText(line,0,y);ctx.fillText(line,0,y);});ctx.restore();}ctx.restore();
    }
    setSelectionMode(mode){this.selectionMode=['all','part','net','pin'].includes(mode)?mode:'all';}
    pickDistance(p,at){
      if(!p||p.frame||p.hole)return Infinity;
      const c=this.viewport.camera;if(p.type==='text'){
        if(this.primitives.length>512&&Number.isFinite(p.x)&&Number.isFinite(p.y)){const s=this.textMaxSpan(p,c.zoom)+8/c.zoom;if(Math.abs(at.x-p.x)>s||Math.abs(at.y-p.y)>s)return Infinity;}
        this.textBounds(p);const rects=this.textBoundsCache.get(p)?.rects;
        if(rects){const origin=c.world_to_screen(p),point=c.world_to_screen(at),angle=((p.angle||0)*(c.flipped?-1:1)+c.quarterTurns*90)*Math.PI/180,dx=point.x-origin.x,dy=point.y-origin.y,x=dx*Math.cos(angle)+dy*Math.sin(angle),y=-dx*Math.sin(angle)+dy*Math.cos(angle);let distance=Infinity;
          for(const rect of rects)distance=Math.min(distance,Math.hypot(Math.max(rect.left-x,0,x-rect.right),Math.max(rect.top-y,0,y-rect.bottom)));return distance;
        }
      }
      return primitiveDistance(p,at,.25/c.zoom)*c.zoom;
    }
    pickVisible(p){
      return !p.frame&&!p.hole&&this.geometryVisible(p)&&(!p.layer||this.visibleLayers.has(p.layer))&&
        (!this.focusedLayer||this.layerFocusMode!=='isolate'||p.layer===this.focusedLayer||p.layer==='Edge.Cuts')&&
        (!this.isolateNet||this.netPrimitives.has(p)||p.layer==='Edge.Cuts');
    }
    query(at,pixels=5,accept,{ignoreSelectionMode=false}={}){
      const camera=this.viewport.camera,tolerance=pixels/camera.zoom,ranked=this.primitives.slice(0,0);
      for(const p of this.candidates({x:at.x-tolerance,y:at.y-tolerance,w:2*tolerance,h:2*tolerance})){
        if(p.pick===false||!(p.uuid||p.reference)||accept&&!accept(p)||!this.pickVisible(p))continue;
        if(!ignoreSelectionMode&&this.selectionMode==='pin'&&!['pad','pin','pin-marker','pin-name','pin-number'].includes(p.kind))continue;
        const distance=this.pickDistance(p,at);
        if(distance>pixels)continue;
        const kind=p.electricalKind||p.kind;
        const rank=['pad','pin','via'].includes(kind)?0:['wire','track','arc','junction','label','global_label','hierarchical_label','sheet-pin','pin-number','pin-name'].includes(kind)?1:['footprint','symbol','footprint-hit','sheet'].includes(kind)?2:p.type==='image'?12:3;
        const preferred=this.focusedLayer||(camera.flipped?'B.Cu':'F.Cu');
        const zone=p.kind==='zone'||p.kind==='zone-outline';
        ranked.push({p,score:distance+rank*.35+(this.pcb&&p.layer&&p.layer!==preferred ? .25 : 0)+(zone?pixels+1:0)});
      }
      return ranked.sort((a,b)=>a.score-b.score).slice(0,40).map(row=>row.p);
    }

    setHoverNet(net){
      if(this.hoverNet===net||!net&&!this.hoverNet)return;
      this.hoverNet=net;
      this.paintHover();
    }

    setHoverParts(parts){
      if(this.hoverParts===parts||!parts&&!this.hoverParts)return;
      this.hoverParts=parts;
      this.paintHover();
    }

    paintHover(){
      if(!this.hoverNet&&!this.hoverParts?.length){if(this.hoverCanvas)this.hoverCanvas.hidden=true;return;}
      if(!this.hoverCanvas){
        this.hoverCanvas=document.createElement('canvas');
        this.hoverCanvas.setAttribute('aria-hidden','true');
        Object.assign(this.hoverCanvas.style,{position:'absolute',inset:'0',pointerEvents:'none'});
        this.host.append(this.hoverCanvas);
      }
      const layer=this.hoverCanvas,c=this.viewport.camera;
      const width=Math.ceil(c.width),height=Math.ceil(c.height);
      if(layer.width!==width)layer.width=width;
      if(layer.height!==height)layer.height=height;
      layer.style.width=c.width+'px';layer.style.height=c.height+'px';
      const context=layer.getContext('2d');
      if(!context)return;
      context.clearRect(0,0,width,height);
      layer.hidden=false;
      const previous=this.ctx;
      this.ctx=context;
      try{
        const view=c.bbox;
        // Let PCB primitives use the same layer palette as the drawing.
        const color=this.pcb?undefined:(this.dark?'#82defa':'#00769f');
        let painted=0;
        for(const p of this.hoverNet?.primitives||[]){
          if(p.kind==='zone'||this.focusedLayer&&p.layer!==this.focusedLayer||this.netPrimitives.has(p)||!this.pickVisible(p)||!this.inView(p,view))continue;
          this.paint(p,{color,opacity:p.fill ? .66 : 1,hover:true});
          if(++painted===1800)break;
        }
        painted=0;
        for(const p of this.hoverParts||[]){
          if(!this.geometryVisible(p)||p.layer&&!this.visibleLayers.has(p.layer)||p.kind==='footprint-hit'||p.hole||!this.inView(p,view))continue;
          this.paint(p,{color:this.dark?'#ffbf52':'#a45600',opacity:p.fill ? .65 : 1,hover:true});
          if(++painted===1800)break;
        }
      }finally{this.ctx=previous;}
    }

    select(hit,options={}){this.selected=hit?.primitive||null;const unhandled=this.dispatchEvent(new CustomEvent('kicad:select',{cancelable:true,detail:{item:hit?.context||null,multi:Boolean(options.multi),...(options.individual?{individual:true}:{})}}));if(unhandled&&options.draw!==false)this.draw();}

    setNetHighlight(net,options={}){this.setNetHighlights(net?[net]:[],options);}
    setNetHighlights(nets,options={}){const list=Array.isArray(nets)?nets.slice(0,200):[];this.netHighlight=list.length?list[0]:null;this.highlightCount=list.length;
      // Rebuild from live arrays on every call; avoid a second, potentially
      // board-sized flatMap array without caching mutable selection inputs.
      const primitives=new Set();list.forEach(net=>{const members=net.primitives||[];if(Array.isArray(members))members.forEach(p=>primitives.add(p));else primitives.add(members);});this.netPrimitives=primitives;
      this.isolateNet=Boolean(options.isolate);this.highlightMode=['bright','dim','isolate','part-focus'].includes(options.mode)?options.mode:(this.isolateNet?'isolate':'dim');this.isolateNet=this.highlightMode==='isolate';this.selectionColor=['source','layer','comparison','comparison-addition'].includes(options.selectionColor)?options.selectionColor:'accent';}

    focusLayer(layer,mode='dim'){

      if(!(this.design?.layers||[]).includes(layer)||!['dim','isolate'].includes(mode))return false;

      if(!this.layerSnapshot)this.layerSnapshot=new Set(this.visibleLayers);

      this.focusedLayer=layer;this.layerPresetName=null;this.layerFocusMode=mode;this.activeLayer=layer;this.visibleLayers.add(layer);return true;

    }

    restoreLayers(){if(this.layerSnapshot)this.visibleLayers=new Set(this.layerSnapshot);this.layerSnapshot=null;this.focusedLayer=null;this.layerPresetName=null;}

    layerPreset(preset){

      const all=this.design?.layers||[];if(!['all','none','front','back','copper','overview','board'].includes(preset))return false;

      if(!this.layerSnapshot)this.layerSnapshot=new Set(this.visibleLayers);

      this.focusedLayer=null;this.layerPresetName=preset;this.visibleLayers=new Set(all.filter(layer=>preset==='all'||preset!=='none'&&(layer==='Edge.Cuts'||preset==='board'&&/\.(Cu|SilkS|Mask)$/.test(layer)||preset==='copper'&&layer.endsWith('.Cu')||preset==='front'&&layer.startsWith('F.')||preset==='back'&&layer.startsWith('B.')||preset==='overview'&&(layer.endsWith('.Cu')||layer.endsWith('.SilkS')))));return true;

    }

    fitLayer(){const primitives=this.primitives.filter(p=>this.geometryVisible(p)&&!p.frame&&p.layer===this.focusedLayer);const b=bounds(primitives);if(!b)return false;const margin=Math.max(1,Math.max(b.w,b.h)*.08);this.viewport.camera.bbox={x:b.x-margin,y:b.y-margin,w:b.w+2*margin,h:b.h+2*margin};this.paperVisible=this.worksheetVisible;return true;}

    setWorksheetVisible(visible){this.worksheetVisible=Boolean(visible);this.paperVisible=this.worksheetVisible;this.finishMotion();}

    zoom_to_board(){if(this.viewport.camera.width<=1||this.viewport.camera.height<=1){this.pendingFit='board';return;}this.pendingFit=null;this.paperVisible=this.worksheetVisible;const edges=this.pcb?this.primitives.filter(p=>p.layer==='Edge.Cuts'):[];let b=bounds(edges.length?edges:this.primitives);if(!this.pcb&&this.paperVisible&&this.design?.page){const p=this.design.page;b=b?{x:Math.min(0,b.x),y:Math.min(0,b.y),w:Math.max(p.width,b.x+b.w)-Math.min(0,b.x),h:Math.max(p.height,b.y+b.h)-Math.min(0,b.y)}:{x:0,y:0,w:p.width,h:p.height};}if(b){this.boardBounds=b;const margin=Math.max(!this.pcb?10:3,Math.max(b.w,b.h)*(!this.pcb?.045:.06));this.viewport.camera.bbox={x:b.x-margin,y:b.y-margin,w:b.w+2*margin,h:b.h+2*margin};}else this.zoom_to_page();}

    zoom_to_page(){if(this.viewport.camera.width<=1||this.viewport.camera.height<=1){this.pendingFit='page';return;}this.pendingFit=null;this.worksheetVisible=true;this.paperVisible=true;const p=this.design?.page||{width:297,height:210},m=Math.max(10,Math.max(p.width,p.height)*.045);this.viewport.camera.bbox={x:-m,y:-m,w:p.width+2*m,h:p.height+2*m};}

    background(){return this.dark?'#0d1117':'#e7ebf1';}

    paperColor(){return this.dark?'#131720':'#fdfdff';}

    rotateQuarterTurn(direction=1){return this.rotateDegrees(Number.isFinite(direction)?Math.trunc(direction)*90:0);}
    rotateDegrees(degrees=15){
      const c=this.viewport.camera;if(!Number.isFinite(degrees)||!degrees)return c.quarterTurns;
      c.quarterTurns+=degrees/90;this.drag=null;this.dispatchEvent(new CustomEvent('kicad:viewrotation',{detail:{quarterTurns:c.quarterTurns}}));if(this.motion)this.motion.saved=null;this.finishMotion();return c.quarterTurns;
    }
    cameraState(){const c=this.viewport.camera;return {x:c.center.x,y:c.center.y,zoom:c.zoom,width:c.width,height:c.height,flipped:c.flipped,quarterTurns:c.quarterTurns};}
    canUseMotionTexture(){
      return !this.disposed&&this.acceleration!=='off'&&!this.motionFailed&&this.primitives.length>=4096&&this.primitives.length<20000&&!this.renderPrimitives&&Boolean(root.KiCadMotionWebGL);
    }
    releaseMotion(){
      this.motion?.dispose();this.motion=null;this.motionSnapshot=null;this.motionSnapshotState=null;
      this.canvas.style.opacity='';this.motionActive=false;
    }
    releaseTransientGeometry(){
      this.design?.releaseZonePoints?.();
      this.pointCache=new WeakMap();this.pathCache=new WeakMap();this.pathCachePoints=0;this.pathCacheCount=0;
      this.releaseMotion();
    }
    captureMotionSnapshot(maxSize){
      const c=this.viewport.camera,w=c.width,h=c.height;
      if(!(w>0&&h>0))return false;
      const ratio=Math.min(globalThis.devicePixelRatio||1,Math.sqrt(4000000/(w*h*2.25)),maxSize/(w*1.5),maxSize/(h*1.5));
      const width=Math.max(1,Math.round(w*1.5*ratio)),height=Math.max(1,Math.round(h*1.5*ratio));
      const snapshot=this.motionSnapshot||=document.createElement('canvas');
      if(snapshot.width!==width)snapshot.width=width;
      if(snapshot.height!==height)snapshot.height=height;
      const context=snapshot.getContext('2d');
      if(!context)return false;
      const originalCanvas=this.canvas,originalContext=this.ctx;
      this.motionSnapshotState=null;
      try{
        this.canvas=snapshot;this.ctx=context;c.width=w*1.5;c.height=h*1.5;
        this.drawGeometry(!this.pcb,ratio);
        this.motionSnapshotState=this.cameraState();
      }finally{
        this.canvas=originalCanvas;this.ctx=originalContext;c.width=w;c.height=h;
      }
      return true;
    }
    prepareMotion(){
      // Dense scenes avoid GPU allocation/upload for gesture frames.
      if(!this.canUseMotionTexture())return false;
      try{
        if(!this.motion){this.motion=new root.KiCadMotionWebGL.Motion(this.host);this.motion.onLost=()=>{this.motionFailed=true;this.finishMotion();};}
        if(this.motion.saved)return true;
        if(!this.captureMotionSnapshot(this.motion.gl.getParameter(this.motion.gl.MAX_TEXTURE_SIZE)))return false;
        this.motion.upload(this.motionSnapshot,this.motionSnapshotState);
        return true;
      }catch{this.motionFailed=true;this.releaseMotion();return false;}
    }
    paintMotionSnapshot(){
      const transform=root.KiCadMotionWebGL?.transform;
      if(!this.pcb||this.disposed||this.renderPrimitives||this.primitives.length<4096||!transform)return false;
      const state=this.cameraState();
      let rect=this.motionSnapshotState&&transform(this.motionSnapshotState,state);
      if(!rect){
        if(!this.captureMotionSnapshot(4096))return false;
        rect=transform(this.motionSnapshotState,state);
      }
      if(!rect)return false;
      this.ctx.setTransform(this.canvas.width/state.width,0,0,this.canvas.height/state.height,0,0);
      this.ctx.drawImage(this.motionSnapshot,rect.x,rect.y,rect.width,rect.height);
      return true;
    }
    bitmapMotionFrame(requireCoverage=false){
      if(this.disposed||this.acceleration==='off'||this.renderPrimitives||this.primitives.length<256||typeof document==='undefined'||typeof this.ctx?.drawImage!=='function'||!(this.canvas.width>0&&this.canvas.height>0))return false;
      const state=this.cameraState(),dpr=globalThis.devicePixelRatio||1;
      const saved=this.bitmapSnapshot?.state||this.bitmapCamera||state;
      if(requireCoverage&&!this.bitmapCamera&&!this.bitmapSnapshot)return false;
      if(saved.flipped!==state.flipped||saved.quarterTurns!==state.quarterTurns)return false;
      const scale=state.zoom/saved.zoom;
      if(!(scale>0.18&&scale<5.5)){this.bitmapSnapshot=null;return false;}
      const delta=this.viewport.camera.worldDeltaToScreen({x:saved.x-state.x,y:saved.y-state.y});
      const cx=this.canvas.width/2,cy=this.canvas.height/2;
      const left=cx*(1-scale)+delta.x*dpr,top=cy*(1-scale)+delta.y*dpr;
      if(requireCoverage&&(left>1||top>1||left+this.canvas.width*scale<this.canvas.width-1||top+this.canvas.height*scale<this.canvas.height-1))return false;
      if(!this.bitmapSnapshot){
        try{
          if(!this._snapshotCanvas)this._snapshotCanvas=document.createElement('canvas');
          const snap=this._snapshotCanvas;
          if(snap.width!==this.canvas.width)snap.width=this.canvas.width;
          if(snap.height!==this.canvas.height)snap.height=this.canvas.height;
          const sctx=snap.getContext('2d');
          if(!sctx||typeof sctx.drawImage!=='function')return false;
          sctx.setTransform(1,0,0,1,0,0);sctx.drawImage(this.canvas,0,0);
          this.bitmapSnapshot={canvas:snap,state:saved};
        }catch{this.bitmapSnapshot=null;return false;}
      }
      const ctx=this.ctx;
      ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=this.background();ctx.fillRect(0,0,this.canvas.width,this.canvas.height);
      ctx.setTransform(scale,0,0,scale,left,top);
      ctx.drawImage(this.bitmapSnapshot.canvas,0,0);
      ctx.setTransform(1,0,0,1,0,0);
      return true;
    }
    motionFrame(){
      if(!this.isMoving())return false;
      if(!this.prepareMotion())return false;
      const state=this.cameraState(),dpr=globalThis.devicePixelRatio||1;
      if(!this.motion.show(state,dpr)){this.motion.saved=null;if(!this.prepareMotion()||!this.motion.show(state,dpr))return false;}
      this.canvas.style.opacity='0';this.motionActive=true;return true;
    }
    applyWheelZoom(time,quietMs){
      const step=this.wheelZoom.step(time,quietMs);
      if(!step)return false;
      // Keep the cursor anchored without forcing layout on each animation frame.
      const camera=this.viewport.camera,{cursor}=step;
      const before=camera.screen_to_world(cursor);
      camera.zoom=Math.max(.001,Math.min(10000,camera.zoom*step.factor));
      const after=camera.screen_to_world(cursor);
      camera.center.x+=before.x-after.x;camera.center.y+=before.y-after.y;
      return true;
    }
    stopWheelSettleTimer(){
      if(this.wheelSettleTimer!==null)clearTimeout(this.wheelSettleTimer);
      this.wheelSettleTimer=null;
    }
    finishMotion(){this.stopWheelSettleTimer();this.applyWheelZoom();this.bitmapSnapshot=null;if(this.frameRequest!==null&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(this.frameRequest);this.frameRequest=null;this.wheelMotion=false;if(!this.disposed)this.draw();}
    isMoving(){return Boolean(this.drag?.moved||this.wheelMotion||this.touchMotion);}
    canUseWebGL2(){
      return !this.disposed&&this.viewport.camera.width>1&&this.viewport.camera.height>1&&this.acceleration!=='off'&&!this.webglFailed&&!this.renderPrimitives&&this.paint===Viewport.prototype.paint&&Boolean(root.KiCadWebGL2?.WebGL2Scene);
    }
    drawWebGL(moving=false,allowRaster=true){
      if(!this.canUseWebGL2())return false;
      try{
        if(!this.webgl){
          // Preserve a host positioned by its stylesheet. Making an absolute
          // viewer relative can size it from its canvas and loop on resize.
          const hostStyle=root.getComputedStyle?.(this.host);
          if(this.host?.style&&(hostStyle?.position==='static'||(!hostStyle&&!this.host.style.position))){
            this.host.style.position='relative';
          }
          this.canvas.style.position='relative';this.canvas.style.zIndex='1';
          this.webgl=new root.KiCadWebGL2.WebGL2Scene(this.host,()=>{this.webglFailed=true;this.webgl=null;this.requestDraw();});
        }
        const started=root.performance?.now?.();
        const dpr=globalThis.devicePixelRatio||1;
        const helpers={layerColors:root.KiCadLayerColors,pinOneColor:root.KiCadPCBRenderer?.pinOneColor,schematicColor,objectCategory,points};
        const canReuse=allowRaster&&this.pcb&&this.primitives.length>=512&&!this.grid;
        const reuseRaster=canReuse&&moving&&this.webgl.compileKeyIsCurrent(this);
        if(reuseRaster){
          if(!this.webgl.renderMotion(this,helpers,dpr)&&!this.webgl.render(this,helpers,true,dpr))return false;
        }else if(canReuse&&!moving&&this._hasDrawnFrame){
          if(!this.webgl.renderWithMargin(this,helpers,false,dpr,0.18))return false;
        }else if(!this.webgl.render(this,helpers,moving,dpr))return false;
        const c=this.viewport.camera,ctx=this.ctx;
        const overlays=this.webgl.overlays||[],view=c.bbox,camZ=c.zoom;
        const skipOverlay=reuseRaster||(moving&&this.pcb&&overlays.length>500);
        if(!skipOverlay||!this.rasterOverlayCleared||this.design?.flexRegions){
          ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,this.canvas.width,this.canvas.height);ctx.setTransform(dpr,0,0,dpr,0,0);
        }
        this.rasterOverlayCleared=skipOverlay;
        if(!this.pcb)this.drawGrid();
        if(!skipOverlay&&overlays.length){
          const picked=new Set(this.selected?.kind==='footprint-hit'?(this.ownedGeometry.get(this.selected.ownerUuid||this.selected.uuid)||[]):this.selected?[this.selected]:[]);
          const dnpSymbols=this.dnpSymbolIds,partFocus=this.highlightMode==='part-focus';
          for(let i=0;i<overlays.length;i++){
            const p=overlays[i],matches=this.netPrimitives.has(p)||(!this.netHighlight&&picked.has(p));
            const minTextPx=this.pcb&&overlays.length>1500?4.2:this.pcb&&overlays.length>500?3.0:1.8;
            if(p.type==='text'&&!matches&&((p.fontHeight||p.size||1.27)*camZ<minTextPx||
                (moving&&this.pcb&&overlays.length>500)))continue;
            if((p.frame&&!this.paperVisible)||(!p.frame&&p.layer&&!this.visibleLayers.has(p.layer))||!this.geometryVisible(p))continue;
            const dim=this.netHighlight&&!p.frame&&!matches,layerDim=this.focusedLayer&&!matches&&!p.frame&&p.layer!==this.focusedLayer;
            if(layerDim&&this.layerFocusMode==='isolate'&&p.layer!=='Edge.Cuts')continue;
            if(dim&&this.isolateNet&&p.layer!=='Edge.Cuts')continue;
            if(p.type==='text'&&overlays.length>500&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&!Number.isFinite(p.maxTextWidth)){const s=this.textMaxSpan(p,camZ);if(p.x+s<view.x||p.x-s>view.x+view.w||p.y+s<view.y||p.y-s>view.y+view.h)continue;}
            if(!this.inView(p,view))continue;
            const netColor=this.netClassColors?.get(p)||null;
            const color=matches?(this.selectionColor==='layer'&&this.pcb&&p.layer?root.KiCadLayerColors?.reviewColorFor?.(p.layer,this.dark)||p.color:this.selectionColor!=='source'&&this.selectionColor!=='layer'?root.KiCadWebGL2.selectionAccent(this):netColor):netColor;
            const opacity=Math.min(dim&&this.highlightMode!=='bright'&&p.layer!=='Edge.Cuts'?(partFocus?root.KiCadWebGL2.partContextAlpha:this.pcb?.045:.38):1,layerDim?.18:1);
            const contextGray=dim&&!partFocus&&this.highlightMode!=='bright'&&!p.frame;
            const style={color:contextGray?(this.pcb&&p.layer?root.KiCadLayerColors?.contextColorFor?.(p.layer,this.dark)||(this.dark?'#87919b':'#737b83'):(this.dark?'#87919b':'#737b83')):color,opacity:matches?1:opacity};
            if(!p.frame&&dnpSymbols?.has(p.ownerUuid||p.uuid)&&(contextGray||!matches||this.selectionColor==='source')){
              style.color=this.dnpSymbolColor;if(contextGray)style.opacity=.65;
            }
            this.paint(p,style);
          }
        }
        if(this.pcb){this.drawFlexFinish();this.drawGrid();}
        if(!moving)this.drawNetNames();
        this._hasDrawnFrame=true;
        if(Number.isFinite(started)&&this.host.dataset){
          this.host.dataset.drawTimeMs=(root.performance.now()-started).toFixed(2);
          this.host.dataset.renderPrimitives=String(this.primitives.length);
          this.host.dataset.renderer='webgl2';
        }
        return true;
      }catch{this.webglFailed=true;this.webgl?.dispose();this.webgl=null;return false;}
    }
    requestDraw(){
      if(typeof requestAnimationFrame!=='function'){this.draw();return;}
      if(this.frameRequest!==null)return;
      this.frameRequest=requestAnimationFrame(time=>{
        this.frameRequest=null;
        if(this.disposed)return;
        if(this.canvas.hidden){this.stopWheelSettleTimer();this.wheelZoom.clear();this.wheelMotion=false;this.webgl?.hide();this.motion?.hide();if(this.hoverCanvas)this.hoverCanvas.hidden=true;return;}
        if(this.wheelMotion){
          const gpuReady=Boolean(this.webgl?.compileKeyIsCurrent?.(this));
          if(gpuReady&&this.pcb){
            // Direct 1-frame WebGL2 zoom: apply the accumulated wheel step
            // immediately. Coalesce the full text and overlay pass until idle.
            this.applyWheelZoom();
            this.wheelMotion=false;
            this.setHoverNet(null);
            if(this.hoverCanvas)this.hoverCanvas.hidden=true;
            // Text-heavy boards can be expensive even with few copper primitives.
            const fastWheel=this.primitives.length>=40000||this.webgl.overlays?.length>500;
            if(this.drawWebGL(fastWheel,false)){
              // A viewframe is a preview. Even a single wheel tick needs a
              // matching draw to restore pins, labels and other drawing aids.
              this.wheelSettleTimer=setTimeout(()=>this.finishMotion(),72);
              this.dispatchEvent(new CustomEvent('kicad:viewframe'));
              return;
            }
          }else{
            const count=this.pcb?this.primitives.length:0;
            if(count>=20000){
              this.applyWheelZoom(time);
              if(this.wheelZoom.pending)this.requestDraw();
              else{
                const remaining=140-this.wheelZoom.idleFor(time);
                if(remaining<=0){this.finishMotion();return;}
                if(this.wheelSettleTimer===null)this.wheelSettleTimer=setTimeout(()=>this.finishMotion(),remaining);
              }
            }else{
              const quietMs=count>=512?96:72;
              const changed=this.applyWheelZoom(time,quietMs);
              if(this.wheelZoom.moving(time,quietMs)){
                this.requestDraw();
                if(!changed&&!this.drag?.moved&&!this.touchMotion)return;
              }else this.wheelMotion=false;
            }
          }
        }
        if(!this.isMoving()){this.draw();return;}
        this.setHoverNet(null);
        if(this.hoverCanvas)this.hoverCanvas.hidden=true;
        if(this.drawWebGL(true)){this.dispatchEvent(new CustomEvent('kicad:viewframe'));return;}
        if(this.wheelMotion&&this.paint===Viewport.prototype.paint&&this.bitmapMotionFrame(true)){
          this.motion?.hide();this.canvas.style.opacity='';this.motionActive=false;
        }else if(!this.motionFrame()){
          this.motion?.hide();this.canvas.style.opacity='';this.motionActive=false;
          const useFastBitmap=this._hasDrawnFrame&&this.paint===Viewport.prototype.paint;
          if(useFastBitmap&&this.bitmapMotionFrame()){/* zero-stall viewport snapshot */}
          else if(!this.paintMotionSnapshot()&&!this.bitmapMotionFrame())this.drawGeometry(!this.pcb);
        }
        this.dispatchEvent(new CustomEvent('kicad:viewframe'));
      });
    }
    // Font metrics include alignment and baseline. Cache in world coordinates so
    // panning avoids both measuring and painting offscreen labels; zoom/flip
    // invalidate the entry, including minimum screen-size fonts. Without full
    // glyph metrics, retain the previous conservative always-visible behavior.
    drawingText(p){return this.variantFieldText?.get(p)??String(p.text||'');}
    displayTextLines(p){
      const text=this.drawingText(p),lines=text.split('\n');if(!Number.isFinite(p.maxTextWidth))return lines;
      const zoom=this.viewport.camera.zoom,cached=this.overviewTextCache?.get(p);if(cached?.zoom===zoom&&cached.text===text)return cached.lines;
      const height=p.fontHeight||p.size||1.27,scale=p.fontWidth&&height>0?p.fontWidth/height:1,width=p.maxTextWidth*zoom/scale;
      let result=[];
      if(p.maxTextWidth*zoom>=(p.minDisplayWidthPx||0)&&width>0){
        const ctx=this.ctx;ctx.save();ctx.font=this.textFont(p);
        result=lines.map(line=>{const measure=text=>ctx.measureText(text)?.width;if(measure(line)<=width)return line;if(!(measure('…')<=width))return '';
          const chars=Array.from(line);let low=0,high=chars.length;while(low<high){const mid=Math.ceil((low+high)/2);if(measure(chars.slice(0,mid).join('')+'…')<=width)low=mid;else high=mid-1;}return chars.slice(0,low).join('')+'…';});ctx.restore();
      }
      this.overviewTextCache||=new WeakMap();this.overviewTextCache.set(p,{zoom,text,lines:result});return result;
    }
    textBounds(p){
      const c=this.viewport.camera,cached=this.textBoundsCache.get(p),text=this.drawingText(p);
      if(cached&&cached.text===text&&cached.zoom===c.zoom&&cached.flipped===c.flipped&&cached.quarterTurns===c.quarterTurns)return cached.box;
      const ctx=this.ctx,height=p.fontHeight||p.size||1.27,scale=p.fontWidth&&height>0?p.fontWidth/height:1;
      let box=null,rects=[],minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      ctx.save();
      try{
        ctx.font=this.textFont(p);ctx.textAlign=p.align||'center';ctx.textBaseline=p.baseline||'middle';
        const lines=this.displayTextLines(p),angle=((p.angle||0)*(c.flipped?-1:1)+c.quarterTurns*90)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
        for(let i=0;i<lines.length;i++){
          const m=ctx.measureText(lines[i]);
          if(!m||![m.actualBoundingBoxLeft,m.actualBoundingBoxRight,m.actualBoundingBoxAscent,m.actualBoundingBoxDescent].every(Number.isFinite)){rects=null;return null;}
          const offset=(i-(lines.length-1)/2)*height*c.zoom*(p.lineSpacing||1.5);
          const mirror=p.mirror&&!c.flipped;
          const left=-(mirror?m.actualBoundingBoxRight:m.actualBoundingBoxLeft)*scale,right=(mirror?m.actualBoundingBoxLeft:m.actualBoundingBoxRight)*scale,top=offset-m.actualBoundingBoxAscent,bottom=offset+m.actualBoundingBoxDescent;
          rects.push({left,right,top,bottom});
          for(const [x,y] of [[left,top],[right,top],[right,bottom],[left,bottom]]){
            const d=c.screenDeltaToWorld({x:x*cos-y*sin,y:x*sin+y*cos}),wx=p.x+d.x,wy=p.y+d.y;
            minX=Math.min(minX,wx);maxX=Math.max(maxX,wx);minY=Math.min(minY,wy);maxY=Math.max(maxY,wy);
          }
        }
        if([minX,minY,maxX,maxY].every(Number.isFinite))box={x:minX,y:minY,w:maxX-minX,h:maxY-minY};
      }finally{ctx.restore();this.textBoundsCache.set(p,{zoom:c.zoom,flipped:c.flipped,quarterTurns:c.quarterTurns,text,box,rects});}
      return box;
    }
    selectionBounds(selected=this.selected){
      if(!selected)return null;
      // Body proxies carry only picking geometry. Enclose the visible owned
      // primitives, including measured glyphs, rather than the proxy rectangle.
      const members=selected.kind==='footprint-hit'?(this.ownedGeometry.get(selected.ownerUuid||selected.uuid)||[selected]):[selected];
      let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
      for(const p of members){
        if(!this.geometryVisible(p)||p.layer&&!this.visibleLayers.has(p.layer))continue;
        const b=p.type==='text'?(this.textBounds(p)||bounds([p],true)):bounds([p],true);
        if(!b)continue;left=Math.min(left,b.x);top=Math.min(top,b.y);right=Math.max(right,b.x+b.w);bottom=Math.max(bottom,b.y+b.h);
      }
      return Number.isFinite(left)?{x:left,y:top,w:right-left,h:bottom-top}:null;
    }
    textFont(p){
      const embedded=this.embeddedFontSet?.family(p.fontFace);
      const font=embedded?embedded+',sans-serif':p.fontFace?'sans-serif':'"Arial",sans-serif';
      return `${p.italic?'italic ':''}${p.bold?'bold ':''}${Math.max(1,p.minPixelSize||1,(p.fontHeight||p.size||1.27)*this.viewport.camera.zoom*4/3)}px ${font}`;
    }
    textMaxSpan(p,zoom){return (this.drawingText(p).length+3)*Math.max(p.fontHeight||p.size||1.27,p.fontWidth||0,(p.minPixelSize||1)/zoom)*1.6+4/zoom;}
    inView(p,view){const zoom=this.viewport.camera.zoom,margin=3/zoom;let box;if(p.type==='text'){if(Number.isFinite(p.x)&&Number.isFinite(p.y)&&!Number.isFinite(p.maxTextWidth)){const s=this.textMaxSpan(p,zoom);if(p.x-s>=view.x-margin&&p.x+s<=view.x+view.w+margin&&p.y-s>=view.y-margin&&p.y+s<=view.y+view.h+margin)return true;}box=this.textBounds(p);}else{box=this.geometryBounds.get(p);if(box===undefined){box=spatialBounds(p);this.geometryBounds.set(p,box||null);}}if(!box)return true;return box.x+box.w>=view.x-margin&&box.x<=view.x+view.w+margin&&box.y+box.h>=view.y-margin&&box.y<=view.y+view.h+margin;}
    viewportCaptureLayers(){
      const win=this.canvas.ownerDocument.defaultView;
      const shown=canvas=>canvas&&win.getComputedStyle(canvas).display!=='none'&&
        win.getComputedStyle(canvas).visibility==='visible'&&Number(win.getComputedStyle(canvas).opacity)>0;
      if(shown(this.webgl?.canvas)){
        if(!this.drawWebGL(this.isMoving(),false))throw Error('The active layout graphics could not be captured.');
      }else if(shown(this.motion?.canvas)&&!this.motionFrame()){
        throw Error('The moving viewport could not be captured. Try again once it settles.');
      }
      return [this.webgl?.canvas,this.motion?.canvas,this.canvas,this.hoverCanvas].filter(shown);
    }
    draw(){
      this.stopWheelSettleTimer();
      this.rasterOverlayCleared=false;
      this.setHoverNet(null);
      this.wheelZoom.clear();this.bitmapSnapshot=null;this.bitmapCamera=null;
      this.wheelMotion=false;
      this.motionSnapshotState=null;
      if(!this.canUseMotionTexture())this.releaseMotion();
      this.motion?.hide();if(this.motion)this.motion.saved=null;this.canvas.style.opacity='';this.motionActive=false;
      if(!this.canvas.hidden){
        if(!this.drawWebGL(false)){this.webgl?.hide();this.drawGeometry();this.bitmapCamera=this.cameraState();}
      }else{this.webgl?.hide();if(this.hoverCanvas)this.hoverCanvas.hidden=true;return;}
      if(this.hoverParts?.length)this.paintHover();
    }
    drawGrid(){
      if(!this.grid)return;
      const c=this.viewport.camera,ctx=this.ctx,zoom=c.zoom;
      if(!(zoom>0)||!Number.isFinite(zoom))return;
      let step=Number.isFinite(this.gridPitch)&&this.gridPitch>=.001&&this.gridPitch<=100?this.gridPitch:(zoom>12?1:5);
      const spacing=Math.max(10,Math.sqrt(c.width*c.height/10000));
      while(step*zoom<spacing)step*=2;
      const box=c.bbox;
      ctx.save();
      ctx.fillStyle=this.dark?'#a7bacb':'#536477';
      ctx.globalAlpha=this.pcb ? .7 : .6;
      let count=0;
      for(let x=Math.ceil(box.x/step)*step;x<box.x+box.w&&count<20000;x+=step){
        for(let y=Math.ceil(box.y/step)*step;y<box.y+box.h&&count<20000;y+=step){
          const point=c.world_to_screen({x,y});
          if(point.x<0||point.y<0||point.x>c.width||point.y>c.height)continue;
          ctx.fillRect(Math.round(point.x)-1,Math.round(point.y)-1,2,2);
          count++;
        }
      }
      ctx.restore();
    }

    drawFlexFinish(){
      const regions=this.design?.flexRegions;
      if(!regions?.length||this.design.unsupportedCoverageEdges||!root.KiCadCopperCoverage?.boardOutline)return;
      if(this.flexDocument!==this.design){
        this.flexDocument=this.design;
        this.flexOutline=root.KiCadCopperCoverage.boardOutline(this.primitives.filter(p=>
          p.layer==='Edge.Cuts'&&!['text','image'].includes(p.type)&&!['footprint-hit','zone-outline'].includes(p.kind)));
      }
      if(!this.flexOutline)return;
      const ctx=this.ctx,c=this.viewport.camera;
      const o=c.world_to_screen({x:0,y:0}),u=c.world_to_screen({x:1,y:0}),v=c.world_to_screen({x:0,y:1});
      ctx.save();
      ctx.transform(u.x-o.x,u.y-o.y,v.x-o.x,v.y-o.y,o.x,o.y);
      ctx.clip(this.flexOutline.path,'evenodd');
      ctx.fillStyle=this.dark?'#f9a526':'#e79514';
      ctx.globalAlpha=this.netHighlight ? 0.10 : 0.27;
      ctx.beginPath();
      for(const {center,normal,halfWidth:w,halfLength:h} of regions){
        ctx.save();
        ctx.transform(normal[0],normal[1],-normal[1],normal[0],center[0],center[1]);
        ctx.rect(-w,-h,w*2,h*2);
        ctx.restore();
      }
      ctx.fill();ctx.restore();
    }
    drawGeometry(preview=false,dpr=globalThis.devicePixelRatio||1){
      const started=root.performance?.now?.();
      const c=this.viewport.camera,ctx=this.ctx;ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=this.background();ctx.fillRect(0,0,this.canvas.width,this.canvas.height);ctx.setTransform(dpr,0,0,dpr,0,0);

      if(this.paperVisible&&this.layerPresetName!=='board'){const page=this.design?.page||{width:297,height:210},a=c.world_to_screen({x:0,y:0}),b=c.world_to_screen({x:page.width,y:page.height});ctx.save();ctx.shadowColor='#00000055';ctx.shadowBlur=18;ctx.shadowOffsetY=4;ctx.fillStyle=this.paperColor();if(Number.isInteger(c.quarterTurns))ctx.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));else{const corners=[{x:0,y:0},{x:page.width,y:0},{x:page.width,y:page.height},{x:0,y:page.height}].map(p=>c.world_to_screen(p));ctx.beginPath();ctx.moveTo(corners[0].x,corners[0].y);for(const p of corners.slice(1))ctx.lineTo(p.x,p.y);ctx.closePath();ctx.fill();}ctx.restore();}

      if(!this.pcb)this.drawGrid();
      const view=c.bbox;
      const margin=3/c.zoom;
      const fastProj=!c.quarterTurns&&!c.flipped,halfW=c.width/2,halfH=c.height/2,camX=c.center.x,camY=c.center.y,camZ=c.zoom;
      const isDefaultPaint=this.paint===Viewport.prototype.paint,dnpSymbols=this.dnpSymbolIds;
      let lineBatch=null,circleBatch=null,polyBatch=null,batched=0,batches=0;const selectedPaint=[],drillPaint=[];
      const flushLines=()=>{if(lineBatch){ctx.stroke();ctx.restore();lineBatch=null;batches++;}};
      const flushCircles=()=>{if(circleBatch){ctx.fill();ctx.restore();circleBatch=null;batches++;}};
      const flushPolys=()=>{if(polyBatch){ctx.fill();ctx.restore();polyBatch=null;batches++;}};
      const flushAll=()=>{flushLines();flushCircles();flushPolys();};
      const batchLine=(p,override,opacity)=>{flushCircles();flushPolys();const source=p.color||'#819baa',color=override||p.sourceColor||(this.pcb?(root.KiCadLayerColors?.reviewColorFor?.(p.layer,this.dark)||source):schematicColor(source,this.dark)),width=Math.max(.65,(p.width||.15)*camZ),ps=this.primitivePoints(p);if(!ps.length)return;
        if(lineBatch&&(lineBatch.color!==color||lineBatch.width!==width||lineBatch.opacity!==opacity||lineBatch.count>=512))flushLines();
        if(!lineBatch){ctx.save();ctx.strokeStyle=color;ctx.globalAlpha=opacity;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();lineBatch={color,width,opacity,count:0};}
        if(fastProj){ctx.moveTo(halfW+(ps[0].x-camX)*camZ,halfH+(ps[0].y-camY)*camZ);for(let i=1;i<ps.length;i++)ctx.lineTo(halfW+(ps[i].x-camX)*camZ,halfH+(ps[i].y-camY)*camZ);}
        else{let q=c.world_to_screen(ps[0]);ctx.moveTo(q.x,q.y);for(let i=1;i<ps.length;i++){q=c.world_to_screen(ps[i]);ctx.lineTo(q.x,q.y);}}
        lineBatch.count++;batched++;
      };
      const batchCircle=(p,override,opacity)=>{flushLines();flushPolys();const color=p.hole?(this.paperVisible?this.paperColor():this.background()):(override||p.sourceColor||(this.pcb?(root.KiCadLayerColors?.reviewColorFor?.(p.layer,this.dark)||p.color||'#819baa'):schematicColor(p.color||'#819baa',this.dark)));
        const r=p.r*camZ+(!p.hole&&p.stroke!==false?Math.max(.65,(p.width||.15)*camZ)*0.5:0);if(!(r>0))return;
        if(circleBatch&&(circleBatch.color!==color||circleBatch.opacity!==opacity||circleBatch.count>=1024))flushCircles();
        if(!circleBatch){ctx.save();ctx.fillStyle=color;ctx.globalAlpha=opacity;ctx.beginPath();circleBatch={color,opacity,count:0};}
        let sx,sy;if(fastProj){sx=halfW+(p.x-camX)*camZ;sy=halfH+(p.y-camY)*camZ;}else{const q=c.world_to_screen(p);sx=q.x;sy=q.y;}
        ctx.moveTo(sx+r,sy);ctx.arc(sx,sy,r,0,6.283185307179586);circleBatch.count++;batched++;
      };
      const batchPoly=(p,override,opacity)=>{flushLines();flushCircles();const ps=this.primitivePoints(p);if(ps.length<3)return;
        const color=override||p.sourceColor||(this.pcb?(root.KiCadLayerColors?.reviewColorFor?.(p.layer,this.dark)||p.color||'#819baa'):schematicColor(p.color||'#819baa',this.dark));
        if(polyBatch&&(polyBatch.color!==color||polyBatch.opacity!==opacity||polyBatch.count>=1024))flushPolys();
        if(!polyBatch){ctx.save();ctx.fillStyle=color;ctx.globalAlpha=opacity;ctx.beginPath();polyBatch={color,opacity,count:0};}
        if(fastProj){ctx.moveTo(halfW+(ps[0].x-camX)*camZ,halfH+(ps[0].y-camY)*camZ);for(let i=1;i<ps.length;i++)ctx.lineTo(halfW+(ps[i].x-camX)*camZ,halfH+(ps[i].y-camY)*camZ);}
        else{let q=c.world_to_screen(ps[0]);ctx.moveTo(q.x,q.y);for(let i=1;i<ps.length;i++){q=c.world_to_screen(ps[i]);ctx.lineTo(q.x,q.y);}}
        ctx.closePath();polyBatch.count++;batched++;
      };
      // Selection is painted on saved geometry, never on an enclosing box.
      const picked=new Set(this.selected?.kind==='footprint-hit'?(this.ownedGeometry.get(this.selected.ownerUuid||this.selected.uuid)||[]):this.selected?[this.selected]:[]);
      const candidates=this.renderPrimitives?[]:this.candidates({x:view.x-margin,y:view.y-margin,w:view.w+2*margin,h:view.h+2*margin});
      const denseView=candidates.length>15000&&isDefaultPaint,partFocus=this.highlightMode==='part-focus';
      const previewBudget=this.primitives.length>=20000?2800:8000;
      const simplify=preview&&candidates.length>previewBudget;
      const step=simplify?Math.ceil(candidates.length/previewBudget):1;
      if(this.renderPrimitives)this.renderPrimitives(ctx,c,this);else for(let i=0;i<candidates.length;i++){
        const p=candidates[i],matches=this.netPrimitives.has(p)||(!this.netHighlight&&picked.has(p));
        if(simplify&&!matches&&!p.frame&&p.layer!=='Edge.Cuts'){
          // Vary the sample within each group so interleaved layers still appear.
          if(i%step!==Math.floor(i/step)%step||p.type==='text'||p.type==='image'||p.kind==='zone'||p.hole)continue;
        }
        if(denseView&&!matches&&!p.frame&&p.layer!=='Edge.Cuts'){
          if(p.type==='text'&&(p.fontHeight||p.size||1.27)*camZ<1.8)continue;
          if(p.hole&&(p.r||0)*camZ<0.45)continue;
          if((p.type==='circle'||p.type==='pad'&&p.r)&&(p.r||0)*camZ<0.35)continue;
        }

        if(p.kind==='footprint-hit'||p.frame&&!this.paperVisible||!p.frame&&p.layer&&!this.visibleLayers.has(p.layer))continue;
        if(!this.geometryVisible(p))continue;

        const dim=this.netHighlight&&!p.frame&&!matches,layerDim=this.focusedLayer&&!matches&&!p.frame&&p.layer!==this.focusedLayer;

        if(layerDim&&this.layerFocusMode==='isolate'&&!p.hole&&p.layer!=='Edge.Cuts')continue;

        if(dim&&this.isolateNet&&!p.hole&&p.layer!=='Edge.Cuts')continue;

        if(!this.inView(p,view))continue;
        const pinOneColor=this.pcb&&this.showPinOneMarkers&&p.pinOne&&!p.hole?root.KiCadPCBRenderer?.pinOneColor:null;
        const netColor=this.netClassColors?.get(p)||null;
        const color=p.kind==='via'&&!(matches&&this.selectionColor?.startsWith('comparison'))?'#c5aa6c':matches&&!p.hole?(this.selectionColor==='layer'&&this.pcb&&p.layer?root.KiCadLayerColors?.reviewColorFor?.(p.layer,this.dark)||p.color:this.selectionColor!=='source'&&this.selectionColor!=='layer'?root.KiCadWebGL2.selectionAccent(this):pinOneColor||netColor):pinOneColor||netColor,opacity=Math.min(dim&&!p.hole&&this.highlightMode!=='bright'&&p.layer!=='Edge.Cuts'?(partFocus?root.KiCadWebGL2.partContextAlpha:this.pcb?.045:.38):1,layerDim&&!p.hole?.18:1);
        const contextGray=dim&&!partFocus&&this.highlightMode!=='bright'&&!p.hole&&!p.frame;
        const style={color:contextGray?(this.pcb&&p.layer?root.KiCadLayerColors?.contextColorFor?.(p.layer,this.dark)||(this.dark?'#87919b':'#737b83'):(this.dark?'#87919b':'#737b83')):color,opacity:matches&&!p.hole?1:opacity};
        if(!p.frame&&dnpSymbols?.has(p.ownerUuid||p.uuid)&&(contextGray||!matches||this.selectionColor==='source')){
          style.color=this.dnpSymbolColor;if(contextGray)style.opacity=.65;
          if(p.fill==='background')style.fillColor=this.dark?'#32322a':'#ffffc2';
        }
        if(isDefaultPaint&&!matches&&!p.frame&&(style.opacity===1||contextGray||partFocus)&&(p.opacity===undefined||p.opacity===1)&&!(this.pcb&&this.netHighlight&&this.highlightMode!=='bright'&&p.hole)){
          if(!p.hole&&p.type==='line'&&!p.fill&&!p.lineStyle&&p.stroke!==false){batchLine(p,style.color,style.opacity);continue;}
          if((p.type==='circle'||p.type==='pad'&&p.r)&&p.r&&(p.fill===true||p.hole)&&!p.lineStyle&&!p.fillColor){batchCircle(p,style.color,style.opacity);continue;}
          if(p.type==='pad'&&!p.r&&p.fill===true&&!p.lineStyle&&!p.fillColor){batchPoly(p,style.color,style.opacity);continue;}
        }
        flushAll();if(this.pcb&&this.netHighlight&&this.highlightMode!=='bright'){if(p.hole)drillPaint.push({p,style});else if(matches)selectedPaint.push({p,style});else this.paint(p,style);}else this.paint(p,style);

      }

      flushAll();
      if(this.pcb){this.drawFlexFinish();this.drawGrid();}
      // Selected saved copper stays above the faint context; physical drill cutouts stay open.
      for(const {p,style}of selectedPaint)this.paint(p,style);for(const {p,style}of drillPaint)this.paint(p,style);
      if(this.host.dataset){this.host.dataset.strokeBatches=String(batches);this.host.dataset.batchedPrimitives=String(batched);}
      if(!preview)this.drawNetNames();
      if(isDefaultPaint)this._hasDrawnFrame=true;


      if(Number.isFinite(started)&&this.host.dataset){this.host.dataset.drawTimeMs=(root.performance.now()-started).toFixed(2);this.host.dataset.renderPrimitives=String(this.primitives.length);this.host.dataset.retainedPaths=String(this.pathCacheCount);}
    }

    primitivePoints(p){if(this.pointCache.has(p))return this.pointCache.get(p);const saved=points(p);this.pointCache.set(p,saved);return saved;}
    retainedPath(p){
      if(typeof root.Path2D!=='function'||p.type==='text'||p.type==='arc'||p.type==='circle'||p.r)return null;
      if(this.pathCache.has(p))return this.pathCache.get(p);
      const ps=this.primitivePoints(p);let path=null;
      // Retain complex saved vectors; cap both object count and vertices. Camera,
      // layer, theme and highlight changes reuse geometry without caching pixels.
      if(ps.length>=8&&this.pathCacheCount<16000&&this.pathCachePoints+ps.length<=1500000){
        path=new root.Path2D();path.moveTo(ps[0].x,ps[0].y);for(let i=1;i<ps.length;i++)path.lineTo(ps[i].x,ps[i].y);if(p.type==='polygon'||p.type==='pad')path.closePath();this.pathCachePoints+=ps.length;this.pathCacheCount++;
      }
      this.pathCache.set(p,path);return path;
    }
    fillGraphic(p,path,worldSpace){
      const ctx=this.ctx;
      if(['hatch','reverse_hatch','cross_hatch'].includes(p.fill)){
        this.hatchPatterns||=new Map();const color=ctx.fillStyle,key=p.fill+'|'+color+'|'+(p.width||.15);let pattern=this.hatchPatterns.get(key);
        if(!pattern){const tile=document.createElement('canvas');tile.width=tile.height=16;const ink=tile.getContext('2d');ink.strokeStyle=color;ink.globalAlpha=.4;ink.lineWidth=Math.max(.025,(p.width||.15)/2)*16/(Math.SQRT2*4);ink.beginPath();
          if(p.fill!=='reverse_hatch')for(const x of [-16,0,16]){ink.moveTo(x,0);ink.lineTo(x+16,16);}
          if(p.fill!=='hatch')for(const x of [-16,0,16]){ink.moveTo(x,16);ink.lineTo(x+16,0);}
          ink.stroke();pattern=ctx.createPattern(tile,'repeat');if(this.hatchPatterns.size>=32)this.hatchPatterns.clear();if(pattern)this.hatchPatterns.set(key,pattern);
        }
        if(pattern){const period=Math.SQRT2*4,scale=worldSpace?period/16:Math.max(4,period*this.viewport.camera.zoom)/16;pattern.setTransform?.({a:scale,b:0,c:0,d:scale,e:0,f:0});ctx.fillStyle=pattern;}
      }
      if(path)ctx.fill(path);else ctx.fill();
    }
    paint(p,style={}){

      const ctx=this.ctx,c=this.viewport.camera;ctx.save();let color=style.color||p.color||'#819baa';if(p.hole)color=this.paperVisible?this.paperColor():this.background();else if(!style.color){if(!this.pcb&&!p.sourceColor)color=schematicColor(color,this.dark);else if(p.layer&&root.KiCadLayerColors?.reviewColorFor)color=root.KiCadLayerColors.reviewColorFor(p.layer,this.dark);}

      ctx.strokeStyle=color;ctx.fillStyle=style.fillColor||(style.color?color:['color','hatch','reverse_hatch','cross_hatch'].includes(p.fill)&&p.fillColor?p.fillColor:p.fill==='background'?(this.dark?'#32322a':'#ffffc2'):color);ctx.globalAlpha=Math.max(0,Math.min(1,(this.netPrimitives.has(p)&&!p.hole?1:Number.isFinite(p.opacity)?p.opacity:1)*(style.opacity??1)));ctx.lineWidth=Math.max(.65,(p.width||.15)*c.zoom);if(this.netPrimitives.has(p)&&!p.hole)ctx.lineWidth+=1.5;if(style.hover)ctx.lineWidth+=2;ctx.lineCap='round';ctx.lineJoin='round';const dashUnit=Math.max(1,ctx.lineWidth),dash={dash:[11,4],dot:[.2,4],dash_dot:[11,4,.2,4],dash_dot_dot:[11,4,.2,4,.2,4]}[p.lineStyle];ctx.setLineDash?.(dash?dash.map(n=>n*dashUnit):[]);

      if(p.type==='text'){const q=c.world_to_screen(p);ctx.translate(q.x,q.y);ctx.rotate(((p.angle||0)*(c.flipped?-1:1)+c.quarterTurns*90)*Math.PI/180);if(p.mirror&&!c.flipped)ctx.scale(-1,1);ctx.font=this.textFont(p);ctx.textAlign=p.align||'center';ctx.textBaseline=p.baseline||'middle';const height=p.fontHeight||p.size||1.27;if(p.fontWidth&&height>0)ctx.scale(p.fontWidth/height,1);const lines=this.displayTextLines(p);lines.forEach((text,i)=>ctx.fillText(text,0,(i-(lines.length-1)/2)*height*c.zoom*(p.lineSpacing||1.5)));ctx.restore();return;}
      if(p.type==='image'){const entry=this.imageResource(p);if(entry.ready&&p.points?.length===4){const [a,b,,d]=p.points.map(point=>c.world_to_screen(point));ctx.transform((b.x-a.x)/p.pixelWidth,(b.y-a.y)/p.pixelWidth,(d.x-a.x)/p.pixelHeight,(d.y-a.y)/p.pixelHeight,a.x,a.y);ctx.drawImage(entry.image,0,0);}ctx.restore();return;}

      const retained=this.retainedPath(p);
      if(retained){const width=ctx.lineWidth;ctx.translate(c.width/2,c.height/2);if(c.quarterTurns)ctx.rotate(c.quarterTurns*Math.PI/2);ctx.scale(c.flipped?-c.zoom:c.zoom,c.zoom);ctx.translate(-c.center.x,-c.center.y);ctx.lineWidth=width/c.zoom;ctx.setLineDash?.(dash?dash.map(n=>n*dashUnit/c.zoom):[]);if(p.fill)this.fillGraphic(p,retained,true);if(!p.hole&&p.stroke!==false)ctx.stroke(retained);ctx.restore();return;}
      ctx.beginPath();

      if(p.type==='bezier'&&p.points?.length===4){const ps=p.points.map(point=>c.world_to_screen(point));ctx.moveTo(ps[0].x,ps[0].y);ctx.bezierCurveTo(ps[1].x,ps[1].y,ps[2].x,ps[2].y,ps[3].x,ps[3].y);}
      else if(p.type==='arc'){const a=arcThrough(p.start,p.mid,p.end);if(a){const q=c.world_to_screen(a);const rotation=c.quarterTurns*Math.PI/2,start=(c.flipped?Math.PI-a.start:a.start)+rotation,end=(c.flipped?Math.PI-a.end:a.end)+rotation;ctx.arc(q.x,q.y,a.r*c.zoom,start,end,c.flipped?!a.ccw:a.ccw);}else{const ps=this.primitivePoints(p);if(ps.length){const q=c.world_to_screen(ps[0]);ctx.moveTo(q.x,q.y);for(const t of ps.slice(1)){const s=c.world_to_screen(t);ctx.lineTo(s.x,s.y);}}}}

      else if(p.type==='circle'||p.type==='pad'&&p.r){const q=c.world_to_screen(p);ctx.arc(q.x,q.y,p.r*c.zoom,0,2*Math.PI);}

      else{const ps=this.primitivePoints(p);if(ps.length){const q=c.world_to_screen(ps[0]);ctx.moveTo(q.x,q.y);for(const t of ps.slice(1)){const s=c.world_to_screen(t);ctx.lineTo(s.x,s.y);}if(p.type==='polygon'||p.type==='pad')ctx.closePath();}}

      if(p.fill)this.fillGraphic(p,null,false);if(!p.hole&&p.stroke!==false)ctx.stroke();ctx.restore();

    }

    dispose(){this.stopWheelSettleTimer();this.disposed=true;if(this._spatialWarmHandle!=null){root.cancelIdleCallback?.(this._spatialWarmHandle);this._spatialWarmHandle=null;}this.webgl?.dispose();this.webgl=null;this.embeddedFontSet?.dispose();this.embeddedFontSet=null;this.hoverCanvas?.remove();this.hoverCanvas=null;this.motionSnapshot=null;this.hatchPatterns?.clear();this.releaseImages();if(this.frameRequest!==null&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(this.frameRequest);this.frameRequest=null;this.releaseTransientGeometry();this.observer.disconnect();for(const stop of this.handlers)stop();this.canvas.remove();}

  }

  function paintBoardPrimitives(ctx,camera,primitives,color,crop=false){
    const painter=Object.create(Viewport.prototype);
    Object.assign(painter,{ctx,viewport:{camera},pcb:true,netPrimitives:new Set(),pointCache:new WeakMap(),pathCache:new WeakMap(),pathCacheCount:0,pathCachePoints:0,geometryBounds:new WeakMap(),textBoundsCache:new WeakMap()});
    const view=crop?camera.bbox:null;
    for(const primitive of primitives)if(!view||painter.inView(primitive,view))painter.paint(primitive,{color});
  }

  root.KiCadOwnedCanvas={paintBoardPrimitives,netLabels,Camera,createWheelZoom,arcThrough,bounds,hitPrimitive,primitiveDistance,schematicColor,objectTypes,objectCategory,objectVisible,mount:(host,options)=>new Viewport(host,options)};

  if(typeof module==='object'&&module.exports)module.exports=root.KiCadOwnedCanvas;

})(globalThis);
