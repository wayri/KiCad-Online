/* Independent, read-only KiCad PCB geometry extraction. All coordinates are mm. */
((root) => {
  "use strict";
  const Compatibility=root.KiCadFileCompatibility||(typeof module==="object"&&module.exports?require("./file-compatibility.js"):null);
  const Worksheet=root.KiCadWorksheet||(typeof module==="object"&&module.exports?require("./worksheet.js"):null);
  const MAX_PRIMITIVES = root.KiCadDesignDiff?.MAX_RENDER_PRIMITIVES || (typeof require==='function'?require('./design-diff.js').MAX_RENDER_PRIMITIVES:1500000);
  const value = (item) => item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item;
  const kind = (node) => {
    if (!Array.isArray(node)) return "";
    const head = node[0];
    return typeof head === "string" ? head : String(value(head));
  };
  const children = (node, name) => {
    if (!Array.isArray(node)) return [];
    const out = [];
    for (let i = 1; i < node.length; i++) {
      const part = node[i];
      if (Array.isArray(part)) {
        const head = part[0];
        if ((typeof head === "string" ? head : String(value(head))) === name) out.push(part);
      }
    }
    return out;
  };
  const child = (node, name) => {
    if (!Array.isArray(node)) return undefined;
    for (let i = 1; i < node.length; i++) {
      const part = node[i];
      if (Array.isArray(part)) {
        const head = part[0];
        if ((typeof head === "string" ? head : String(value(head))) === name) return part;
      }
    }
    return undefined;
  };
  const field = (node, name) => {
    const entry = child(node, name);
    return entry ? value(entry[1]) : undefined;
  };
  const num = (item, fallback = 0) => { const result = Number(value(item)); return Number.isFinite(result) ? result : fallback; };
  const point = (node, name) => {
    const entry = child(node, name);
    if (!entry || !Number.isFinite(Number(value(entry[1]))) || !Number.isFinite(Number(value(entry[2])))) return null;
    return { x: num(entry[1]), y: num(entry[2]) };
  };
  const savedTrackWidth = node => {
    const width = num(field(node, "width"));
    return width > 0 ? width : undefined;
  };
  function polygonArea(points, coordinates) {
    let twiceArea = 0;
    if (coordinates) {
      const originX = coordinates[0], originY = coordinates[1];
      for (let i = 2; i + 3 < coordinates.length; i += 2) {
        twiceArea += (coordinates[i] - originX) * (coordinates[i + 3] - originY)
          - (coordinates[i + 1] - originY) * (coordinates[i + 2] - originX);
      }
    } else {
      const origin = points[0];
      for (let i = 1; i + 1 < points.length; i++) {
        const a = points[i], b = points[i + 1];
        twiceArea += (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
      }
    }
    return Number.isFinite(twiceArea) ? Math.abs(twiceArea) / 2 : null;
  }
  function packedZone(coordinates) {
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let i=0;i<coordinates.length;i+=2){
      const x=coordinates[i],y=coordinates[i+1];
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    return {zoneCoordinates:coordinates,zoneBounds:{x:minX,y:minY,w:maxX-minX,h:maxY-minY}};
  }
  function unpackZone(coordinates) {
    const points=new Array(coordinates.length/2);
    for(let i=0;i<points.length;i++)points[i]={x:coordinates[i*2],y:coordinates[i*2+1]};
    return points;
  }
  function packPrimitivesForTransfer(design) {
    if (!design || !Array.isArray(design.primitives) || design.primitives.length < 2000 || design._packedPrims) return [];
    const prims = design.primitives;
    const n = prims.length;
    const strList = [''];
    const strMap = new Map([['', 0]]);
    const intern = s => {
      if (!s) return 0;
      let id = strMap.get(s);
      if (id === undefined) { id = strList.length; strMap.set(s, id); strList.push(s); }
      return id;
    };
    // Tag 1 = 2-pt line (x0,y0,x1,y1,width); Tag 2 = simple circle (x,y,r,width,0)
    const lineIdx = [], circIdx = [], rest = [], restIdx = [];
    for (let i = 0; i < n; i++) {
      const p = prims[i];
      if (!p || p.frame || p.hidden || p.lineStyle || p.fillColor || p.sourceColor || p.pinOne || p.connectPoint || p.padCenter || p.opacity !== undefined) {
        rest.push(p); restIdx.push(i); continue;
      }
      if (p.type === 'line' && !p.fill && !p.hole && Array.isArray(p.points) && p.points.length === 2 &&
          Number.isFinite(p.points[0]?.x) && Number.isFinite(p.points[0]?.y) &&
          Number.isFinite(p.points[1]?.x) && Number.isFinite(p.points[1]?.y)) {
        lineIdx.push(i);
      } else if (p.type === 'circle' && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.r)) {
        circIdx.push(i);
      } else {
        rest.push(p); restIdx.push(i);
      }
    }
    const lc = lineIdx.length, cc = circIdx.length;
    if (lc + cc < 1000) return [];
    const lineF = new Float32Array(lc * 5);
    const lineI = new Int32Array(lc * 11);
    for (let k = 0; k < lc; k++) {
      const orig = lineIdx[k], p = prims[orig];
      const fo = k * 5, io = k * 11;
      lineF[fo] = p.points[0].x; lineF[fo + 1] = p.points[0].y;
      lineF[fo + 2] = p.points[1].x; lineF[fo + 3] = p.points[1].y;
      lineF[fo + 4] = p.width || 0.15;
      lineI[io] = orig;
      lineI[io + 1] = intern(p.layer);
      lineI[io + 2] = intern(p.color);
      lineI[io + 3] = intern(p.kind);
      lineI[io + 4] = intern(p.uuid);
      lineI[io + 5] = intern(p.ownerUuid);
      lineI[io + 6] = intern(p.reference);
      lineI[io + 7] = intern(p.netName);
      lineI[io + 8] = intern(p.objectCategory);
      lineI[io + 9] = intern(p.footprintMounting);
      lineI[io + 10] = (p.stroke === false ? 1 : 0) | (Number.isInteger(p.netCode) ? ((p.netCode + 1) << 2) : 0);
    }
    const circF = new Float32Array(cc * 4);
    const circI = new Int32Array(cc * 11);
    for (let k = 0; k < cc; k++) {
      const orig = circIdx[k], p = prims[orig];
      const fo = k * 4, io = k * 11;
      circF[fo] = p.x; circF[fo + 1] = p.y; circF[fo + 2] = p.r; circF[fo + 3] = p.width || 0;
      circI[io] = orig;
      circI[io + 1] = intern(p.layer);
      circI[io + 2] = intern(p.color);
      circI[io + 3] = intern(p.kind);
      circI[io + 4] = intern(p.uuid);
      circI[io + 5] = intern(p.ownerUuid);
      circI[io + 6] = intern(p.reference);
      circI[io + 7] = intern(p.netName);
      circI[io + 8] = intern(p.objectCategory);
      circI[io + 9] = intern(p.footprintMounting);
      const bits = (p.fill ? 1 : 0) | (p.hole ? 2 : 0) | (p.stroke === false ? 4 : 0);
      circI[io + 10] = bits | (Number.isInteger(p.netCode) ? ((p.netCode + 1) << 4) : 0);
    }
    const restI = new Int32Array(restIdx);
    design._packedPrims = { total: n, strings: strList, lineF, lineI, circF, circI, restI };
    design.primitives = rest;
    return [lineF.buffer, lineI.buffer, circF.buffer, circI.buffer, restI.buffer];
  }
  function unpackPrimitivesFromTransfer(design) {
    const pk = design?._packedPrims;
    if (!pk) return;
    const { total, strings, lineF, lineI, circF, circI, restI } = pk;
    const rest = design.primitives;
    const out = new Array(total);
    for (let k = 0; k < rest.length; k++) out[restI[k]] = rest[k];
    const lc = lineF.length / 5;
    for (let k = 0; k < lc; k++) {
      const fo = k * 5, io = k * 11;
      const flags = lineI[io + 10];
      const nc = flags >> 2;
      out[lineI[io]] = {
        type: 'line',
        points: [{ x: lineF[fo], y: lineF[fo + 1] }, { x: lineF[fo + 2], y: lineF[fo + 3] }],
        width: lineF[fo + 4],
        layer: strings[lineI[io + 1]] || undefined,
        color: strings[lineI[io + 2]] || undefined,
        kind: strings[lineI[io + 3]] || undefined,
        uuid: strings[lineI[io + 4]] || undefined,
        ownerUuid: strings[lineI[io + 5]] || undefined,
        reference: strings[lineI[io + 6]] || undefined,
        netName: strings[lineI[io + 7]] || undefined,
        objectCategory: strings[lineI[io + 8]] || undefined,
        footprintMounting: strings[lineI[io + 9]] || undefined,
        stroke: (flags & 1) ? false : undefined,
        netCode: nc > 0 ? nc - 1 : undefined
      };
    }
    const cc = circF.length / 4;
    for (let k = 0; k < cc; k++) {
      const fo = k * 4, io = k * 11;
      const flags = circI[io + 10];
      const nc = flags >> 4;
      out[circI[io]] = {
        type: 'circle',
        x: circF[fo], y: circF[fo + 1], r: circF[fo + 2],
        width: circF[fo + 3] || undefined,
        layer: strings[circI[io + 1]] || undefined,
        color: strings[circI[io + 2]] || undefined,
        kind: strings[circI[io + 3]] || undefined,
        uuid: strings[circI[io + 4]] || undefined,
        ownerUuid: strings[circI[io + 5]] || undefined,
        reference: strings[circI[io + 6]] || undefined,
        netName: strings[circI[io + 7]] || undefined,
        objectCategory: strings[circI[io + 8]] || undefined,
        footprintMounting: strings[circI[io + 9]] || undefined,
        fill: (flags & 1) ? true : undefined,
        hole: (flags & 2) ? true : undefined,
        stroke: (flags & 4) ? false : undefined,
        netCode: nc > 0 ? nc - 1 : undefined
      };
    }
    design.primitives = out;
    delete design._packedPrims;
  }
  function hydrateZonePoints(design) {
    if(!design)return design;
    if(design._packedPrims)unpackPrimitivesFromTransfer(design);
    if(!design.packedZones||design.releaseZonePoints)return design;
    let cache=new WeakMap();
    for(const primitive of design.primitives)if(primitive.zoneCoordinates){
      Object.defineProperty(primitive,'points',{enumerable:true,get(){
        const coordinates=primitive.zoneCoordinates;
        let points=cache.get(coordinates);
        if(!points){points=unpackZone(coordinates);cache.set(coordinates,points);}
        return points;
      }});
    }
    Object.defineProperty(design,'releaseZonePoints',{value:()=>{cache=new WeakMap();}});
    return design;
  }
  const points = node => children(child(node, "pts"), "xy").map(xy => ({x:num(xy[1]),y:num(xy[2])}));
  const uuid = (node) => String(field(node, "uuid") || field(node, "tstamp") || "");
  const hasAtom = (node, atom) => Array.isArray(node) && node.some((part) => !Array.isArray(part) && value(part) === atom);
  const hasFlag = (node, name) => Array.isArray(node) && node.some((part) => {
    if (Array.isArray(part) && kind(part) === name) {
      const state = value(part[1]);
      return state === undefined || state === true || state === "yes" || state === "true" || state === 1;
    }
    return !Array.isArray(part) && !(part && typeof part === "object") && part === name;
  });
  const hidden = (node) => hasFlag(node, "hide") || hasFlag(child(node, "effects"), "hide") ||
    hasFlag(child(child(node, "effects"), "font"), "hide");
  const rotation = (node) => num(child(node, "at")?.[3]);
  const PI = Math.PI;
  const toRadians = (degrees) => degrees * PI / 180;
  const round = (n) => Math.round(n * 1e8) / 1e8;
  const Palette=root.KiCadLayerColors||(typeof module==='object'&&module.exports?require('./layer-colors.js'):null);
  const colorFor = layer => Palette.colorFor(layer);
  const paperSizes = { A0: [1189, 841], A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210], A5: [210, 148],
    A: [279.4, 215.9], B: [431.8, 279.4], C: [558.8, 431.8], D: [863.6, 558.8], E: [1117.6, 863.6],
    USLetter: [279.4, 215.9], USLegal: [355.6, 215.9], USLedger: [431.8, 279.4] };
  function pageOf(ast, warnings) {
    const paper = child(ast, "paper") || child(ast, "page");
    const name = String(value(paper?.[1]) || "A4");
    let size = paperSizes[name];
    if (name === "User") size = [num(paper?.[2]), num(paper?.[3])];
    if (!size || size.some((dimension) => dimension <= 0)) {
      warnings.push(`Unsupported PCB paper ${name}; using A4 page dimensions.`); size = paperSizes.A4;
    }
    const portrait = paper?.some((part) => value(part) === "portrait");
    const block = child(ast,"title_block");
    const comments = Array(9).fill("");
    for (const item of children(block,"comment")) { const index = num(item[1]); if (index >= 1 && index <= 9) comments[index-1] = String(value(item[2]) || ""); }
    return { width: portrait ? size[1] : size[0], height: portrait ? size[0] : size[1], name,
      title:String(field(block,"title") || ""), date:String(field(block,"date") || ""),
      revision:String(field(block,"rev") || ""), company:String(field(block,"company") || ""), comments,format:name,titleBlock:{title:String(field(block,"title")||""),date:String(field(block,"date")||""),rev:String(field(block,"rev")||""),company:String(field(block,"company")||""),comments} };
  }
  function transformed(origin, angle) {
    const c = Math.cos(toRadians(angle)), s = Math.sin(toRadians(angle));
    return (p) => ({ x: round(origin.x + p.x * c + p.y * s), y: round(origin.y - p.x * s + p.y * c) });
  }
  const identity = (p) => p;
  function roundedRect(width, height, radius) {
    const w = width / 2, h = height / 2, r = Math.max(0, Math.min(radius, w, h));
    if (r < 1e-6) return [{x:-w,y:-h},{x:w,y:-h},{x:w,y:h},{x:-w,y:h}];
    const result = [];
    for (const [cx, cy, start] of [[w-r,-h+r,-90],[w-r,h-r,0],[-w+r,h-r,90],[-w+r,-h+r,180]]) {
      for (let step = 0; step <= 6; step++) {
        const a = toRadians(start + step * 15);
        result.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    }
    return result;
  }
  function oval(width, height) {
    const radius = Math.min(width, height) / 2;
    if (Math.abs(width - height) < 1e-9) return null;
    if (width > height) {
      const half = width / 2 - radius, result = [];
      for (let i = 0; i <= 12; i++) { const a = toRadians(-90 + i * 15); result.push({x:half + radius*Math.cos(a),y:radius*Math.sin(a)}); }
      for (let i = 0; i <= 12; i++) { const a = toRadians(90 + i * 15); result.push({x:-half + radius*Math.cos(a),y:radius*Math.sin(a)}); }
      return result;
    }
    return oval(height, width).map((p) => ({x:p.y,y:p.x}));
  }
  const pinOneColor='#c477ff';
  function footprintMounting(footprint) {
    const attributes = child(footprint, "attr");
    const savedSmd = hasAtom(attributes, "smd"), savedTht = hasAtom(attributes, "through_hole");
    if (savedSmd || savedTht) return savedSmd && savedTht ? "mixed" : savedSmd ? "smd" : "tht";

    let hasSmd = false, hasTht = false;
    for (const pad of children(footprint, "pad")) {
      const type = value(pad[2]);
      if (type === "smd") hasSmd = true;
      else if (type === "thru_hole") hasTht = true;
    }
    if (hasSmd && hasTht) return "mixed";
    return hasSmd ? "smd" : hasTht ? "tht" : "unknown";
  }
  function firstCopperPadNumber(footprint){
    let ball=null;
    for(const pad of children(footprint,'pad')){
      if(value(pad[2])==='np_thru_hole'||!child(pad,'layers')?.slice(1).some(layer=>/^(?:F|B|F&B|In[0-9]+|\*)\.Cu$/.test(value(layer))))continue;
      const number=String(value(pad[1])??'');
      if(number==='1')return number;
      if(number==='A1')ball=number;
    }
    return ball;
  }

  function viaCopperLayers(ast, layers) {
    const order = layers.filter(layer => layer.endsWith('.Cu'));
    const flags = new Map([['remove_unused_layers','connected'],['keep_end_layers','connected-and-ends'],['start_end_only','ends']]);
    const vias = new Map(), contacts = new Map();
    const netAt = (node, at) => {
      const net = field(node,'net');
      return at && net && JSON.stringify([net, Math.round(at.x*1e6), Math.round(at.y*1e6)]);
    };
    for (const node of children(ast,'via')) {
      const endpoints = (child(node,'layers') || []).slice(1).map(value).filter(layer => typeof layer === 'string' && layer.endsWith('.Cu'));
      const first = order.indexOf(endpoints[0]), last = order.indexOf(endpoints.at(-1));
      const span = endpoints.length>=2 && first>=0 && last>=0
        ? order.slice(Math.min(first,last),Math.max(first,last)+1) : endpoints.length ? endpoints : ['F.Cu','B.Cu'];
      let mode = 'all';
      for (const entry of node) {
        const name = Array.isArray(entry)?kind(entry):value(entry);
        const enabled = !Array.isArray(entry) || entry.length===1 || ['yes','true'].includes(value(entry[1]));
        if (enabled && flags.has(name)) mode = flags.get(name);
      }
      const key = netAt(node, point(node,'at'));
      if (key && mode.startsWith('connected') && !contacts.has(key)) contacts.set(key,new Set());
      vias.set(node,{span,mode,key});
    }
    if (contacts.size) {
      for (const node of ast) {
        const type = kind(node);
        if (type==='segment' || type==='arc') {
          const layer = field(node,'layer');
          for (const end of ['start','end']) contacts.get(netAt(node,point(node,end)))?.add(layer);
        } else if (type==='footprint' || type==='module') {
          const origin = point(node,'at');
          if (!origin) continue;
          const transform = transformed(origin,rotation(node));
          for (const pad of children(node,'pad')) {
            if (value(pad[2])==='np_thru_hole' || !field(pad,'net')) continue;
            const at = point(pad,'at') || {x:0,y:0};
            const found = contacts.get(netAt(pad,transform(at)));
            if (!found) continue;
            for (const layer of (child(pad,'layers') || []).slice(1).map(value)) {
              if (layer==='*.Cu') for (const copper of order) found.add(copper);
              else if (layer==='F&B.Cu') {found.add('F.Cu');found.add('B.Cu');}
              else found.add(layer);
            }
          }
        }
      }
    }
    for (const [node, entry] of vias) {
      const {span,mode,key} = entry;
      const zoneLayers = new Set((child(node,'zone_layer_connections') || []).slice(1).map(value));
      const ends = layer => layer===span[0] || layer===span.at(-1);
      entry.annuli = mode==='all' ? span : span.filter(layer =>
        mode==='ends' ? ends(layer) : mode==='connected-and-ends' && ends(layer) || zoneLayers.has(layer) || contacts.get(key)?.has(layer));
    }
    return vias;
  }
  // Two parallel User.2 cuts define the ends of a flex section. The
  // saved board outline supplies the side walls. Never insert PCB objects.
  function flexRegions(ast, world = p => p) {
    const groups = [], result = [];
    let count = 0;
    for (const row of ast) {
      if (row?.[0] !== 'gr_line' || field(row, 'layer') !== 'User.2') continue;
      if (++count > 64) return [];
      const a = point(row, 'start'), b = point(row, 'end');
      if (!a || !b) continue;
      const p = world([a.x, a.y]), q = world([b.x, b.y]);
      const dx = q[0]-p[0], dy = q[1]-p[1], length = Math.hypot(dx,dy);
      if (!(length > 0.01)) continue;
      let group = groups.find(g => Math.abs(dx*g.n[0]+dy*g.n[1]) < 0.001);
      if (!group) {
        group = {d:[dx/length,dy/length],n:[-dy/length,dx/length],cuts:[]};
        groups.push(group);
      }
      const dot = (v,u) => v[0]*u[0]+v[1]*u[1];
      const x = dot(p,group.d), y = dot(q,group.d);
      group.cuts.push({offset:dot(p,group.n),lo:Math.min(x,y),hi:Math.max(x,y)});
    }
    for (const {d,n,cuts} of groups) {
      cuts.sort((a,b) => a.offset-b.offset);
      while (cuts.length > 1) {
        const a = cuts.shift();
        const j = cuts.findIndex(b => b.offset-a.offset > 0.01 && Math.min(a.hi,b.hi)-Math.max(a.lo,b.lo) > 0.01);
        if (j < 0) continue;
        const [b] = cuts.splice(j,1);
        const lo = Math.min(a.lo,b.lo), hi = Math.max(a.hi,b.hi);
        const mid = (a.offset+b.offset)/2, along = (lo+hi)/2;
        result.push({center:[n[0]*mid+d[0]*along,n[1]*mid+d[1]*along],
          normal:n, halfWidth:(b.offset-a.offset)/2, halfLength:(hi-lo)/2});
      }
    }
    return result;
  }

  function build(ast, path = "", options = {}) {
    const warnings = [], primitives = [];
    if (kind(ast) !== "kicad_pcb") throw new Error("Expected a KiCad PCB AST.");
    if (field(ast,"generator")==="kicad-online-allegro-binary")
      warnings.push("Partial Allegro preview. Pad shapes and via sizes use saved bounds. Pours, mask, text, stackup and unsupported records are omitted. Verify in the original design.");
    const compatibility=Compatibility?.inspect(ast);
    warnings.push(...(compatibility?.warnings||[]));
    const variableText=Compatibility?.textResolver(ast,{...options,path},message=>{if(!warnings.includes(message))warnings.push(message);}),variableFields=new Map();
    const page = pageOf(ast, warnings);
    const layerNames = (child(ast, "layers") || []).slice(1).filter(Array.isArray).map((part) => String(value(part[1])));
    const netNames=new Map(children(ast,'net').filter(n=>typeof value(n[1])==='number'&&typeof value(n[2])==='string').map(n=>[value(n[1]),value(n[2])])),modernNamedNets=Number(field(ast,'version'))>=20260206;
    // Format metadata belongs to the board, not each generated primitive. In
    // large boards most graphics have no net declaration at all.
    const viaLayers = options.silkscreenOnly ? new Map() : viaCopperLayers(ast,layerNames);
    function netMeta(node){const declaration=child(node,'net');if(!declaration)return{};const id=value(declaration[1]);if(typeof id==='number'&&Number.isSafeInteger(id)&&id>=0)return{netId:id,netCode:String(id),netName:String(value(declaration[2])??netNames.get(id)??'')};if(modernNamedNets&&declaration.length===2&&typeof id==='string'&&id)return{netId:id,netCode:'name:'+id,netName:id};return{};}
    const push = (primitive) => {
      if (primitives.length >= MAX_PRIMITIVES) throw new Error("PCB has too many render primitives.");
      primitives.push(primitive);
    };
    const warned = new Set();
    let unsupportedCoverageEdges = false;
    const warn = (label, node) => {
      if (field(node,"layer") === "Edge.Cuts" && /^(?:gr|fp)_(?!text|bitmap)/.test(kind(node))) unsupportedCoverageEdges = true;
      if (warned.has(label) || warnings.length >= 1000) return;
      warned.add(label);
      warnings.push(`${label}${uuid(node) ? ` (example ${uuid(node)})` : ""} is not drawn exactly.`);
    };
    if(!options.silkscreenOnly){
      if(Worksheet){for(const primitive of Worksheet.build(page,path))push({...primitive,layer:"Worksheet"});}
      else warnings.push("Default worksheet module is unavailable.");
    }
    warnings.push("Custom .kicad_wks templates are not resolved; the standard KiCad drawing sheet is shown.");
    function base(node, layer, owner = {}) {
      const lineStyle=field(child(node,"stroke"),"type");
      return { layer, color: colorFor(layer), ...(["dash","dot","dash_dot","dash_dot_dot"].includes(lineStyle)?{lineStyle}:{}), uuid: uuid(node) || owner.uuid || undefined,
        ownerUuid: owner.ownerUuid || owner.uuid || undefined,
        reference: owner.reference || undefined, kind: owner.kind || kind(node),...netMeta(node),
        ...(owner.footprintMounting ? { footprintMounting: owner.footprintMounting } : {}),
        ...(owner.kind==='pad'?{name:owner.name,pinNumber:owner.pinNumber,pinName:owner.pinName,netName:owner.netName,netId:owner.netId,netCode:owner.netCode,
          padCenter:owner.padCenter,padWidth:owner.padWidth,padHeight:owner.padHeight,padAngle:owner.padAngle,padShape:owner.padShape,...(owner.pinOne?{pinOne:true}:{})}:{}) };
    }
    function isFilled(node) {
      const fill = child(node,"fill");
      return ["yes","solid"].includes(value(fill?.[1])) || field(fill,"type") === "solid";
    }
    function strokeWidth(node) {
      const stroke = child(node, "stroke");
      return Math.max(0.01, num(child(stroke, "width")?.[1], num(field(node, "width"), .15)));
    }
    function drawShape(node, layer, transform = identity, owner = {}) {
      const type = kind(node), meta = base(node, layer, owner), width = strokeWidth(node);
      const withPoints = (typeName, pts, fill = false) => {
        if (pts.some((p) => !p)) { warn(type,node); return; }
        push({ type: typeName, points: pts.map(transform), width, fill, ...meta });
      };
      if (["gr_line", "fp_line"].includes(type)) withPoints("line", [point(node,"start"),point(node,"end")]);
      else if (["gr_arc", "fp_arc", "arc"].includes(type)) {
        let start = point(node,"start"), mid = point(node,"mid"), end = point(node,"end");
        if(start && end && !mid && child(node,"angle")){
          // KiCad 4/5 arcs store a centre and start point, with a signed sweep.
          const center=start,sweep=num(field(node,"angle"))*Math.PI/180,dx=end.x-center.x,dy=end.y-center.y;
          const at=theta=>({x:center.x+dx*Math.cos(theta)-dy*Math.sin(theta),y:center.y+dx*Math.sin(theta)+dy*Math.cos(theta)});
          start=end;mid=at(sweep/2);end=at(sweep);
        }
        if (start && mid && end) push({ type:"arc", start:transform(start), mid:transform(mid), end:transform(end), width, ...meta, ...(type==="arc"?{savedTrackWidthMm:savedTrackWidth(node)}:{}) });
        else warn(type, node);
      } else if (["gr_curve", "fp_curve"].includes(type)) {
        const controls=points(node);
        if (controls.length===4) withPoints("bezier",controls);
        else warn(type,node);
      } else if (["gr_rect", "fp_rect"].includes(type)) {
        const a = point(node,"start"), b = point(node,"end");
        if (a && b) withPoints("polygon", [{x:a.x,y:a.y},{x:b.x,y:a.y},{x:b.x,y:b.y},{x:a.x,y:b.y}], isFilled(node));
      } else if (["gr_circle", "fp_circle"].includes(type)) {
        const center = point(node,"center"), end = point(node,"end");
        if (center && end) {
          const c = transform(center), edge = transform(end);
          push({ type:"circle", x:c.x, y:c.y, r:Math.hypot(edge.x-c.x,edge.y-c.y), width,
            fill:isFilled(node), ...meta });
        }
      } else if (["gr_poly", "fp_poly"].includes(type)) {
        const pts = points(node);
        if (pts.length >= 3) withPoints("polygon", pts, isFilled(node));
      } else if (["gr_text", "fp_text", "property"].includes(type)) {
        if (hidden(node)) return;
        const at = point(node,"at");
        const content = type === "property" ? value(node[2]) : value(node[type === "fp_text" ? 2 : 1]);
        const effects = child(node,"effects"), font = child(effects,"font");
        const fontSize = child(font,"size"), justify = child(effects,"justify");
        const justification = justify?.slice(1).map((part) => String(value(part))) || [];
        if (at && content != null) push({ type:"text", text:variableText?.resolve(content,variableFields.get(owner.uuid)||{})??String(content), ...transform(at),
          size:num(fontSize?.[2],1), angle:-rotation(node), width:.15,
          property:type==="property"?String(value(node[1])):type==="fp_text"&&value(node[1])==="reference"?"Reference":type==="fp_text"&&value(node[1])==="value"?"Value":undefined,
          ...(justification.includes("mirror")?{mirror:true}:{}),
          fontFace:field(font,"face"),
          bold:hasAtom(font,"bold") || !!child(font,"bold"),
          italic:hasAtom(font,"italic") || !!child(font,"italic"),
          align:justification.includes("left") ? "left" : justification.includes("right") ? "right" : "center",
          baseline:justification.includes("top") ? "top" : justification.includes("bottom") ? "bottom" : "middle",
          ...meta });
      } else warn(type, node);
    }
    function pad(node, footprint, transform) {
      const at = point(node,"at") || {x:0,y:0}, center = transform(at), shape = String(value(node[3]) || "rect");
      const size = child(node,"size"), width = num(size?.[1]), height = num(size?.[2]);
      if (width <= 0 || height <= 0) { warn("Pad with invalid size",node); return; }
      const rawLayers = (child(node,"layers") || []).slice(1).map((part) => String(value(part)));
      const selected = [...new Set(rawLayers.flatMap((item) => item.startsWith("*.")
        ? layerNames.filter((layer) => layer.endsWith(item.slice(1))) : item==='F&B.Cu'?['F.Cu','B.Cu']:[item]))];
      if (!selected.length) { warn("Pad without renderable layers",node); return; }
      // KiCad serializes the pad angle in board coordinates, even though its
      // position is footprint-local. An omitted angle is therefore zero.
      const localAngle = rotation(node);
      const orient = transformed(center, localAngle);
      const padUUID = uuid(node) || footprint.uuid;
      const drillNode = child(node,"drill");
      const ovalDrill = value(drillNode?.[1]) === "oval";
      const drill = num(drillNode?.[ovalDrill ? 2 : 1]);
      const drillHeight = ovalDrill ? num(drillNode?.[3]) : drill;
      const offsetNode = child(drillNode,"offset");
      const drillOffset = offsetNode ? {x:num(offsetNode[1]),y:num(offsetNode[2])} : {x:0,y:0};
      const holeCenter = orient(drillOffset);
      for (const layer of selected) {
        const meta = { layer, color:colorFor(layer), uuid:padUUID, ownerUuid:footprint.uuid,
          reference:footprint.reference, footprintMounting:footprint.footprintMounting,
          kind:"pad", name:String(value(node[1]) || ""), pinNumber:String(value(node[1]) || ""),
          padCenter:{...center}, padWidth:width, padHeight:height, padAngle:-localAngle,padShape:shape,
          pinName:String(field(node,"pinfunction") || ""), ...netMeta(node), padType:String(value(node[2])||""), fill:true };
        if(meta.pinNumber===footprint.pinOneNumber&&meta.padType!=='np_thru_hole'&&layer.endsWith('.Cu'))meta.pinOne=true;
        if (shape === "circle") push({ type:"pad", x:center.x, y:center.y, r:width/2, ...meta });
        else if (shape === "custom") {
          const options = child(node,"options"), anchor = String(field(options,"anchor") || "");
          if (anchor === "rect") push({ type:"pad", points:roundedRect(width,height,0).map(orient), ...meta });
          else if (anchor === "circle") {
            if (Math.abs(width-height) > 1e-8) warn("Noncircular custom pad anchor",node);
            push({ type:"pad", x:center.x, y:center.y, r:Math.min(width,height)/2, ...meta });
          } else { warn(`Unsupported custom pad anchor ${anchor || "(missing)"}`,node); continue; }
          const shapes = child(node,"primitives");
          if (shapes) for (const primitive of shapes.slice(1)) {
            if (!Array.isArray(primitive)) continue;
            const primitiveKind = kind(primitive);
            if (!["gr_poly","gr_line","gr_arc","gr_circle","gr_rect"].includes(primitiveKind)) {
              warn(`Unsupported custom pad primitive ${primitiveKind}`,node); continue;
            }
            const explicitWidth = field(primitive,"width");
            if (["gr_line","gr_arc"].includes(primitiveKind) && explicitWidth !== undefined && num(explicitWidth) <= 0) {
              warn(`Zero-width custom pad ${primitiveKind}`,node); continue;
            }
            drawShape(primitive,layer,orient,meta);
          }
        }
        else {
          let outline;
          if (shape === "rect") outline = roundedRect(width,height,0);
          else if (shape === "roundrect") outline = roundedRect(width,height,Math.min(width,height)*num(field(node,"roundrect_rratio"),.25));
          else if (shape === "oval") outline = oval(width,height) || roundedRect(width,height,Math.min(width,height)/2);
          else { warn(`Unsupported ${shape} pad`,node); continue; }
          push({ type:"pad", points:outline.map(orient), ...meta });
        }
        if (drill > 0 && drillHeight > 0) {
          const holeMeta = { layer, color:"#111b25", fill:true, hole:true,
            uuid:padUUID, ownerUuid:footprint.uuid, reference:footprint.reference, kind:"drill",
            footprintMounting:footprint.footprintMounting, objectCategory:"pads",...netMeta(node) };
          if (ovalDrill && Math.abs(drill-drillHeight) > 1e-9) {
            const holeTransform = transformed(holeCenter,localAngle);
            push({ type:"polygon", points:oval(drill,drillHeight).map(holeTransform), ...holeMeta });
          } else push({ type:"circle", x:holeCenter.x, y:holeCenter.y, r:drill/2, ...holeMeta });
        }
      }
    }
    for (const node of ast.slice(1)) {
      if (!Array.isArray(node)) continue;
      const type = kind(node), layer = String(field(node,"layer") || "F.Cu");
      if(options.silkscreenOnly && !["footprint","module"].includes(type) && !["F.SilkS","B.SilkS"].includes(layer))continue;
      if (type === "segment") {
        const a = point(node,"start"), b = point(node,"end");
        if (a && b) push({ type:"line", points:[a,b], layer, color:colorFor(layer),
          width:num(field(node,"width"),.2), savedTrackWidthMm:savedTrackWidth(node), fill:false, uuid:uuid(node) || undefined, kind:"track",...netMeta(node) });
      } else if (type === "arc") {
        drawShape(node,layer);
      } else if (type === "via" && !options.silkscreenOnly) {
        const at = point(node,"at"), diameter = num(field(node,"size")), drill = num(field(node,"drill"));
        if (!at || diameter <= 0) { warn("Via with invalid dimensions",node); continue; }
        const {span,annuli} = viaLayers.get(node);
        const plated = new Set(annuli);
        for (const copper of span) {
          if (plated.has(copper)) push({ type:"circle", ...at, r:diameter/2, layer:copper, color:"#c5aa6c", fill:true,
            uuid:uuid(node) || undefined, kind:"via",...netMeta(node) });
          if (drill > 0) push({ type:"circle", ...at, r:drill/2, layer:copper, color:"#111b25", fill:true,
            hole:true, uuid:uuid(node) || undefined, kind:"drill", objectCategory:"vias",...netMeta(node) });
        }
      } else if (["footprint","module"].includes(type)) {
        const origin = point(node,"at");
        if (!origin) { warn("Footprint without placement",node); continue; }
        const angle = rotation(node);
        // Saved KiCad footprint-local coordinates already encode a back-side
        // flip. Applying another mirror places pads on the wrong side.
        const transform = transformed(origin,angle);
        const properties = children(node,"property");
        const local=variableText?.fields(node)||{};
        for(const sub of children(node,"fp_text")){const name=String(value(sub[1]));if(name==='reference')local.Reference=String(value(sub[2])??'');if(name==='value')local.Value=String(value(sub[2])??'');}
        if(local.Reference!==undefined)local.REFERENCE=local.Reference;if(local.Value!==undefined)local.VALUE=local.Value;
        if(uuid(node))variableFields.set(uuid(node),local);
        const reference = local.Reference||"";
        const owner = { uuid:uuid(node), reference, footprintMounting:footprintMounting(node),
          pinOneNumber:options.silkscreenOnly?null:firstCopperPadNumber(node) };
        const firstPrimitive = primitives.length;
        for (const sub of node.slice(1)) {
          if (!Array.isArray(sub)) continue;
          const subType = kind(sub), subLayer = String(field(sub,"layer") || layer);
          if(options.silkscreenOnly && !["F.SilkS","B.SilkS"].includes(subLayer))continue;
          if (subType === "pad") pad(sub,owner,transform);
          else if (["fp_line","fp_arc","fp_rect","fp_circle","fp_poly","fp_curve","fp_text"].includes(subType)) drawShape(sub,subLayer,transform,owner);
          else if (subType === "property") drawShape(sub,subLayer,transform,owner);
          else if (subLayer==="Edge.Cuts" && subType.startsWith("fp_")) warn(subType,sub);
        }
        const padPrimitives = primitives.slice(firstPrimitive).filter((part) => part.type === "pad");
        const coordinates = padPrimitives.flatMap((part) => part.points || (part.r ? [
          {x:part.x-part.r,y:part.y-part.r},{x:part.x+part.r,y:part.y+part.r}] : []));
        if (coordinates.length && owner.uuid && primitives.length < MAX_PRIMITIVES) {
          const xs = coordinates.map((p) => p.x), ys = coordinates.map((p) => p.y),
            minX = Math.min(...xs)-.3, maxX = Math.max(...xs)+.3,
            minY = Math.min(...ys)-.3, maxY = Math.max(...ys)+.3;
          primitives.splice(firstPrimitive,0,{ type:"polygon", points:[{x:minX,y:minY},{x:maxX,y:minY},
            {x:maxX,y:maxY},{x:minX,y:maxY}], layer, color:"#000000", fill:false, stroke:false,
            pick:true, uuid:owner.uuid, ownerUuid:owner.uuid, reference, kind:"footprint-hit",
            footprintMounting:owner.footprintMounting });
        }
      } else if (type === "zone") {
        const filled = children(node,"filled_polygon");
        const zoneName = String(field(node,"name") || "Zone");
        const fillByLayer = new Map(), fillPrimitives = [];
        if (filled.length) {
          for (const region of filled) {
            const regionLayer = String(field(region,"layer") || layer), coordinates=child(region,"pts")?.[1];
            const geometry=coordinates instanceof Float64Array
              ? options.packedZones?packedZone(coordinates):{points:unpackZone(coordinates)} : {points:points(region)};
            if (!geometry.zoneCoordinates && geometry.points.length < 3) continue;
            const area = polygonArea(geometry.points, geometry.zoneCoordinates);
            fillByLayer.set(regionLayer, area === null ? NaN : (fillByLayer.get(regionLayer) ?? 0) + area);
            // Doubled-back bridges across cut-outs cancel in the signed area.
            const primitive = {type:"polygon", ...geometry, layer:regionLayer, color:colorFor(regionLayer),
              fill:true, stroke:false, opacity:.22, uuid:uuid(node) || undefined, kind:"zone", zoneName, ...netMeta(node)};
            fillPrimitives.push(primitive);push(primitive);
          }
        } else {
          warn("Unfilled zone",node);
        }
        const outlineLayers=(child(node,'layers')||[]).slice(1).map(item=>String(value(item)));
        for (const primitive of fillPrimitives) {
          const area = fillByLayer.get(primitive.layer);
          if (Number.isFinite(area)) primitive.zoneFillAreaMm2 = area;
        }
        const outlines = children(node,'polygon').map(points).filter(pts => pts.length >= 3);
        const outlineAreas = outlines.map(pts => polygonArea(pts));
        const outlineArea = outlineAreas.every(Number.isFinite) ? outlineAreas.reduce((sum, area) => sum + area, 0) : undefined;
        for (const pts of outlines) {
          for (const outlineLayer of outlineLayers.length ? outlineLayers : [layer]) {
            push({type:'polygon',points:pts,layer:outlineLayer,color:colorFor(outlineLayer),fill:false,width:.15,
              uuid:uuid(node)||undefined,kind:'zone-outline',zoneName,zoneOutlineAreaMm2:outlineArea,...netMeta(node)});
          }
        }
      } else if (["gr_line","gr_arc","gr_rect","gr_circle","gr_poly","gr_curve","gr_text"].includes(type)) drawShape(node,layer);
      else if ((["gr_text_box","gr_bitmap","dimension","target"].includes(type)||layer==="Edge.Cuts"&&type.startsWith("gr_"))) warn(type,node);
    }
    const priority = (item) => item.frame ? -100 : item.kind === "footprint-hit" ? -20 :
      item.kind === "zone" ? -10 : item.kind === "zone-outline" ? -9 :
      item.kind === "track" ? 0 : item.kind === "via" ? 1 : item.kind === "pad" ? 2 :
      item.kind === "drill" ? 3 : 0;
    primitives.sort((a,b) => priority(a)-priority(b));
    const bands = options.silkscreenOnly ? [] : flexRegions(ast);
    return { primitives, page, warnings, compatibility, unsupportedCoverageEdges, ...(bands.length ? {flexRegions:bands} : {}), embeddedFonts:Compatibility?.embeddedFonts?.(ast), layers:layerNames.length ? layerNames : [...new Set(primitives.map((item) => item.layer))], path,
      ...(options.packedZones&&primitives.some(primitive=>primitive.zoneCoordinates)?{packedZones:true}:{}) };
  }
  root.KiCadPCBRenderer = { build, flexRegions, colorFor, firstCopperPadNumber, footprintMounting, pinOneColor, hydrateZonePoints, packPrimitivesForTransfer, viaCopperLayers };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadPCBRenderer;
})(typeof globalThis === "object" ? globalThis : this);
