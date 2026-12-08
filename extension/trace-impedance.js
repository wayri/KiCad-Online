/* Saved-board quasi-static trace screening. Geometry is in mm. */
((root) => {
  "use strict";

  const c = 299792458;
  const copperResistivityOhmMm = 1.724e-5; // WayriCAD Quick RLC nominal copper at 20 C.
  const eta = 376.73031366857;
  const maxObjects = 1000000;
  const maxTracks = 50000;
  const value = atom => atom && typeof atom === "object" ? atom.quoted : atom;
  const tag = node => Array.isArray(node) ? value(node[0]) : null;
  const child = (node, name) => node?.find?.(item => tag(item) === name);
  const field = (node, name, index = 1) => value(child(node, name)?.[index]);
  const positive = number => Number.isFinite(number) && number > 0;
  const copper = name => typeof name === "string" && name.endsWith(".Cu");

  function checkBoard(ast) {
    if (tag(ast) !== "kicad_pcb") throw new Error("A parsed KiCad PCB is required.");
    if (ast.length > maxObjects) throw new Error("Board object budget exceeded.");
  }

  function listNets(ast) {
    checkBoard(ast);
    const names = new Map();
    const routed = new Set();
    for (const node of ast) {
      const kind = tag(node);
      if (kind === "net" && Number.isInteger(value(node[1])) && typeof value(node[2]) === "string") {
        names.set(value(node[1]), value(node[2]));
      }
      if (kind === "segment" || kind === "arc" || (kind === "zone" && !child(node, "keepout") && node.some(item => tag(item) === "filled_polygon"))) {
        const id = field(node, "net");
        if ((Number.isInteger(id) && id > 0) || (typeof id === "string" && id !== "")) routed.add(id);
      }
    }
    return [...routed].map(id => ({ id, name: names.get(id) || String(id) }));
  }

  // Keep declared copper and any saved per-layer thickness even without a
  // complete physical stackup. An empty gap means its geometry is unknown.
  function readStackup(ast) {
    checkBoard(ast);
    const declared = (child(ast, "layers") || []).filter(row => Array.isArray(row) && copper(value(row[1])));
    const names = declared.map(row => value(row[1]));
    const boardThickness = field(child(ast, "general"), "thickness");
    const boardThicknessMm = positive(boardThickness) ? boardThickness : null;
    const layers = [];
    const gaps = [];
    let sublayers = [];
    let topMask = null, bottomMask = null;
    for (const node of child(child(ast, "setup"), "stackup") || []) {
      if (tag(node) !== "layer") continue;
      const name = value(node[1]);
      const layerType = String(field(node, "type") || "");
      if (name === "F.Mask" || /top\s+solder\s+mask/i.test(layerType)) {
        const thicknessMm = Number(field(node, "thickness")), er = Number(field(node, "epsilon_r"));
        if (positive(thicknessMm)) topMask = { thicknessMm, er: Number.isFinite(er) && er >= 1 ? er : 3.5 };
      } else if (name === "B.Mask" || /bottom\s+solder\s+mask/i.test(layerType)) {
        const thicknessMm = Number(field(node, "thickness")), er = Number(field(node, "epsilon_r"));
        if (positive(thicknessMm)) bottomMask = { thicknessMm, er: Number.isFinite(er) && er >= 1 ? er : 3.5 };
      } else if (copper(name)) {
        if (layers.length) gaps.push(sublayers);
        layers.push({ name, thicknessMm: Number(field(node, "thickness")) });
        sublayers = [];
      } else if (layers.length && (String(name).startsWith("dielectric ") || ["core", "prepreg"].includes(field(node, "type")))) {
        let part = {};
        for (const entry of node) {
          if (tag(entry) === "add_sublayer" || value(entry) === "add_sublayer") {
            sublayers.push(part);
            part = {};
          }
          if (tag(entry) === "thickness") part.thicknessMm = Number(value(entry[1]));
          if (tag(entry) === "epsilon_r") part.er = Number(value(entry[1]));
        }
        sublayers.push(part);
      }
    }
    if (names.length > 64 || new Set(names).size !== names.length) return { layers: [], gaps: [], boardThicknessMm };
    const types = new Map(declared.map(row => [value(row[1]), value(row[2])]));
    const savedRows = new Map(layers.map(row => [row.name, row]));
    const ordered = layers.length === names.length && layers.every(({name}, i) => name === names[i]);
    return {
      layers: names.map(name => ({ name, thicknessMm: savedRows.get(name)?.thicknessMm ?? null, type: types.get(name) })),
      gaps: ordered ? gaps : [],
      boardThicknessMm,
      topMask,
      bottomMask
    };
  }

  const point = (node, name) => [Number(field(node, name)), Number(field(node, name, 2))];
  const angle = (x, y) => Math.atan2(y, x);
  const fullTurn = 2 * Math.PI;
  const positiveTurn = radians => (radians + fullTurn) % fullTurn;

  function trackLength(node, start, end) {
    if (![...start, ...end].every(Number.isFinite)) return NaN;
    if(tag(node)==='segment')return Math.hypot(end[0]-start[0],end[1]-start[1]);
    const arc=trackArc(node,start,end);
    return arc?arc.radius*Math.abs(arc.sweep):NaN;
  }

  function trackArc(node,start,end){
    const x=end[0]-start[0],y=end[1]-start[1],mid=point(node,'mid');
    if(!mid.every(Number.isFinite))return null;
    const u = mid[0] - start[0];
    const v = mid[1] - start[1];
    const cross = 2 * (u * y - v * x);
    if (Math.abs(cross) <= Number.EPSILON * Math.hypot(u, v) * Math.hypot(x, y)) return null;
    const centerX = ((u * u + v * v) * y - (x * x + y * y) * v) / cross;
    const centerY = (u * (x * x + y * y) - x * (u * u + v * v)) / cross;
    const first = angle(-centerX, -centerY);
    const through = positiveTurn(angle(u - centerX, v - centerY) - first);
    const last = positiveTurn(angle(x - centerX, y - centerY) - first);
    return {x:start[0]+centerX,y:start[1]+centerY,radius:Math.hypot(centerX,centerY),first,sweep:through<=last?last:last-fullTurn};
  }

  function dielectricGap(parts) {
    if (!parts?.length || parts.some(part => !positive(part.thicknessMm) || !Number.isFinite(part.er) || part.er < 1)) {
      return null;
    }
    const er = parts[0].er;
    if (parts.some(part => part.er !== er)) return null;
    return { er, heightMm: parts.reduce((sum, part) => sum + part.thicknessMm, 0) };
  }

  function crossSection(stack, layer, referenceLayers, assumedCopperMm, assumedEr) {
    const index = stack.layers.findIndex(row => row.name === layer);
    const signal = stack.layers[index];
    const thickness = positive(signal?.thicknessMm) ? signal.thicknessMm : assumedCopperMm;
    if(index<0||stack.layers.length<2||!positive(thickness))return null;
    const outer=index===0||index===stack.layers.length-1;
    const supplied=referenceLayers&&Object.hasOwn(referenceLayers,layer)?referenceLayers[layer]:null;
    if(!Array.isArray(supplied)||supplied.length!==(outer?1:2))return null;
    const refs=supplied.map(name=>stack.layers.findIndex(row=>row.name===name)).sort((a,b)=>a-b);
    if(refs.some(ref=>ref<0||ref===index)||!outer&&!(refs[0]<index&&refs[1]>index))return null;
    const names=refs.map(i=>stack.layers[i].name);
    const parts=stack.gaps[Math.min(index,refs[0])];
    let dielectric=refs.map(ref=>{
      const from=Math.min(index,ref),to=Math.max(index,ref);
      if(to-from===1)return dielectricGap(stack.gaps[from]);
      const intervening=stack.layers.slice(from+1,to);
      if(intervening.some(row=>row.type==='power'||!positive(row.thicknessMm)))return null;
      const gaps=stack.gaps.slice(from,to);
      if(gaps.length!==to-from||gaps.some(gap=>!gap.length))return null;
      const result=dielectricGap(gaps.flat());
      if(result)result.heightMm+=intervening.reduce((sum,row)=>sum+row.thicknessMm,0);
      return result;
    });
    let dielectricSource = "saved stackup";
    if (dielectric[0] === null && stack.layers.length === 2 &&
        (!parts?.length || parts.length === 1)) {
      const reference = stack.layers[refs[0]];
      const referenceThickness = positive(reference.thicknessMm) ? reference.thicknessMm : assumedCopperMm;
      const savedPart = parts?.[0];
      const heightMm = positive(savedPart?.thicknessMm) ? savedPart.thicknessMm :
        positive(stack.boardThicknessMm) && positive(referenceThickness) ? stack.boardThicknessMm - thickness - referenceThickness : null;
      const er = savedPart?.er ?? assumedEr;
      if (positive(heightMm) && Number.isFinite(er) && er >= 1) {
        dielectric = [{ heightMm, er }];
        dielectricSource = "estimated two-layer stackup";
      }
    }
    if (dielectric.some(gap => !gap)) return null;
    const [{ heightMm, er }, lower] = dielectric;
    if (lower && (Math.abs(lower.heightMm - heightMm) >= 0.01 * heightMm || lower.er !== er)) return null;
    const mask = index === 0 ? stack.topMask || null : index === stack.layers.length - 1 ? stack.bottomMask || null : null;
    return {
      topology: outer ? "microstrip" : "symmetric-stripline",
      referenceLayers: names,
      nonAdjacentReference:refs.some(ref=>Math.abs(ref-index)>1),
      er,
      heightMm: outer ? heightMm : heightMm + lower.heightMm + thickness,
      copperMm: thickness,
      mask,
      dielectricSource,
      heightSource: dielectricSource === "saved stackup" || positive(parts?.[0]?.thicknessMm) ? "saved stackup" : "saved board thickness",
      erSource: dielectricSource === "saved stackup" || parts?.[0]?.er === er ? "saved stackup" : "assumed permittivity",
      copperSource: positive(signal.thicknessMm) ? "saved stackup" : "assumed copper thickness"
    };
  }

  // Closed-form finite-thickness line equations also used by WayriCAD Trace
  // Impedance / EMerge cross-section calculator (wayri/EMerge 50283a2).
  function airImpedance(ratio) {
    if (ratio <= 1) return 60 * Math.log(8 / ratio + ratio / 4);
    return 120 * Math.PI / (ratio + 1.393 + 0.667 * Math.log(ratio + 1.444));
  }

  function singleEnded(width, geometry) {
    if (!geometry) return null;
    const { heightMm: height, copperMm: thickness, er, topology } = geometry;
    const ratio = width / height;
    const normalizedThickness = thickness / height;
    if (ratio > 10 || normalizedThickness >= 1) return null;
    if (topology === "symmetric-stripline") {
      const exponent = 2 / (1 + 2 * normalizedThickness * (1 - normalizedThickness) / 3);
      const correction = (normalizedThickness / (2 - normalizedThickness)) ** 2 +
        (0.0796 * normalizedThickness / (ratio + 1.1 * normalizedThickness)) ** exponent;
      const edge = normalizedThickness * (1 - Math.log(correction) / 2) / (Math.PI * (1 - normalizedThickness));
      const factor = 4 / (Math.PI * (width / (height - thickness) + edge));
      const impedanceOhm = 30 * Math.log1p(factor * (2 * factor + Math.hypot(2 * factor, Math.sqrt(6.27)))) / Math.sqrt(er);
      return positive(impedanceOhm) ? { impedanceOhm, effectivePermittivity: er } : null;
    }
    if (ratio < 0.1) return null;
    const tanh = Math.tanh(Math.sqrt(6.517 * ratio));
    const airWidth = normalizedThickness * Math.log1p(4 * Math.E * tanh ** 2 / normalizedThickness) / Math.PI;
    const adjustedWidth = ratio + airWidth * (1 + 1 / Math.cosh(Math.sqrt(er - 1))) / 2;
    const airOhm = airImpedance(adjustedWidth);
    const narrowCorrection = 0.02 * Math.max(0, 1 - adjustedWidth) ** 2;
    let effectivePermittivity = ((er + 1) / 2 + (er - 1) *
      (1 / (2 * Math.sqrt(1 + 12 / adjustedWidth)) + narrowCorrection)) *
      (airImpedance(ratio + airWidth) / airOhm) ** 2;
    if (geometry.mask && positive(geometry.mask.thicknessMm) && geometry.mask.er > 1) {
      // Coated microstrip (solder mask over outer copper increases effective permittivity).
      const maskFill = 1 - Math.exp(-1.55 * (geometry.mask.thicknessMm + thickness) / height);
      const airShare = er > 1 ? Math.max(0, (er - effectivePermittivity) / (er - 1)) : 0;
      effectivePermittivity = Math.min(er, effectivePermittivity + (geometry.mask.er - 1) * maskFill * airShare);
    }
    return effectivePermittivity >= 1 && effectivePermittivity <= er * (1 + 1e-12)
      ? { impedanceOhm: airOhm / Math.sqrt(effectivePermittivity), effectivePermittivity } : null;
  }

  function ellipticMean(k) {
    let a = 1;
    let b = k;
    for (let i = 0; i < 48 && Math.abs(a - b) > 1e-15 * a; i++) {
      [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    }
    return a;
  }

  function differentialPair(width, gap, geometry) {
    if (!positive(gap) || !geometry) return null;
    const { heightMm, er, topology } = geometry;
    if (!positive(heightMm) || Math.max(width, gap) / heightMm > 10) return null;
    if (topology === "symmetric-stripline") {
      const scale = Math.PI / (2 * heightMm);
      const complementary = Math.tanh(scale * width) / Math.tanh(scale * (width + gap));
      if (!(complementary > 0 && complementary < 1)) return null;
      const modulus = Math.sqrt((1 - complementary) * (1 + complementary));
      const diff = eta * ellipticMean(modulus) / (2 * Math.sqrt(er) * ellipticMean(complementary));
      const se = singleEnded(width, geometry);
      if (!positive(diff)) return null;
      const oddModeOhm = diff / 2;
      const evenModeOhm = se ? (se.impedanceOhm * se.impedanceOhm) / oddModeOhm : null;
      const couplingFactor = evenModeOhm && evenModeOhm > oddModeOhm ? (evenModeOhm - oddModeOhm) / (evenModeOhm + oddModeOhm) : null;
      return { differentialOhm: diff, oddModeOhm, evenModeOhm, couplingFactor };
    }
    if (topology === "microstrip") {
      const se = singleEnded(width, geometry);
      if (!se || !positive(se.impedanceOhm)) return null;
      // IPC-2141 / Hammerstad-Jensen edge-coupled microstrip approximation,
      // with solder-mask gap coupling when F.Mask / B.Mask is saved in stackup.
      const maskGapFactor = geometry.mask && positive(geometry.mask.thicknessMm) && geometry.mask.er > 1
        ? 1 + 0.25 * ((geometry.mask.er - 1) / Math.max(1, geometry.er)) * (1 - Math.exp(-1.55 * (geometry.mask.thicknessMm + geometry.copperMm) / Math.max(gap, heightMm * 0.25)))
        : 1;
      const k = Math.min(0.75, 0.48 * Math.exp(-0.96 * (gap / heightMm)) * maskGapFactor);
      const diff = 2 * se.impedanceOhm * (1 - k);
      if (!positive(diff)) return null;
      const oddModeOhm = diff / 2;
      const evenModeOhm = (se.impedanceOhm * se.impedanceOhm) / oddModeOhm;
      const couplingFactor = evenModeOhm > oddModeOhm ? (evenModeOhm - oddModeOhm) / (evenModeOhm + oddModeOhm) : 0;
      return { differentialOhm: diff, oddModeOhm, evenModeOhm, couplingFactor };
    }
    return null;
  }

  function idealPair(width, gap, geometry) {
    return differentialPair(width, gap, geometry)?.differentialOhm ?? null;
  }

  const MU0 = 4e-7 * Math.PI;
  function skinDepthMm(frequencyHz) {
    if (!positive(frequencyHz)) return null;
    // copperResistivityOhmMm is Ohm*mm; convert to Ohm*m (1e-3), result in m -> mm (*1e3).
    const rhoOhmM = copperResistivityOhmMm * 1e-3;
    const deltaM = Math.sqrt(rhoOhmM / (Math.PI * MU0 * frequencyHz));
    return positive(deltaM) ? deltaM * 1e3 : null;
  }

  function ipc2221Ampacity(widthMm, thicknessMm, outerLayer, riseC) {
    if (!positive(widthMm) || !positive(thicknessMm) || !positive(riseC)) return null;
    const areaMil2 = (widthMm / 0.0254) * (thicknessMm / 0.0254);
    const k = outerLayer ? 0.048 : 0.024;
    const current = k * Math.pow(riseC, 0.44) * Math.pow(areaMil2, 0.725);
    return positive(current) ? current : null;
  }

  function phase(delayPs, frequencyHz) {
    if (delayPs === null || frequencyHz === null) return null;
    const degrees = 360 * (delayPs * 1e-12) * frequencyHz;
    return Number.isFinite(degrees) ? degrees : null;
  }
  const vertex = (layer, point) => JSON.stringify([layer, ...point.map(n=>Math.round(n*1e6))]);
  const savedId = node => field(node,"uuid") ?? field(node,"tstamp");
  const mmLength = x => Number.isFinite(x) && x >= 0;

  function viaSteps(stack, assumedCopperMm, assumedEr) {
    const half = row => (positive(row.thicknessMm) ? row.thicknessMm : assumedCopperMm) / 2;
    return stack.layers.slice(1).map((row,i) => {
      const gap=stack.gaps[i], copperMm=half(stack.layers[i])+half(row);
      if (gap?.length && gap.every(part=>positive(part.thicknessMm)) &&
        [stack.layers[i],row].every(layer=>positive(layer.thicknessMm)||positive(assumedCopperMm))) {
        const lengthMm=gap.reduce((sum,part)=>sum+part.thicknessMm,copperMm);
        const delayPs=gap.every(part=>Number.isFinite(part.er)&&part.er>=1)
          ? gap.reduce((sum,part)=>sum+part.thicknessMm*Math.sqrt(part.er),0) * lengthMm/(lengthMm-copperMm)*1e9/c
          : null;
        return {lengthMm,delayPs,spanSource:"saved copper-layer elevations"};
      }
      // Quick RLC uses the saved board thickness when its stackup is absent.
      // Across multiple inner layers that fallback cannot give the actual span.
      if (stack.layers.length===2 && positive(stack.boardThicknessMm)) {
        const er=gap?.[0]?.er ?? assumedEr;
        return {lengthMm:stack.boardThicknessMm,delayPs:er>=1?stack.boardThicknessMm*Math.sqrt(er)*1e9/c:null,spanSource:"saved board thickness"};
      }
      return {lengthMm:null,delayPs:null,spanSource:null};
    });
  }

  // A binary heap keeps route selection proportional to routed edges on the
  // chosen nets. Pads are terminal nodes and never act as intermediate vias.
  function shortestRoutes(graph,start,targets,budget) {
    const queue=[], distances=new Map([[start,0]]), parents=new Map(), remaining=new Set(targets);
    function push(item) {
      let i=queue.length;queue.push(item);
      while(i>0){
        const j=(i-1)>>1;
        if(queue[j][0]<=item[0])break;
        queue[i]=queue[j];i=j;
      }
      queue[i]=item;
    }
    function pop(){
      const first=queue[0], last=queue.pop();
      if(queue.length){
        let i=0;
        for(let child=1;child<queue.length;child=2*i+1){
          if(child+1<queue.length&&queue[child+1][0]<queue[child][0])child++;
          if(queue[child][0]>=last[0])break;
          queue[i]=queue[child];i=child;
        }
        queue[i]=last;
      }
      return first;
    }
    push([0,start]);
    while(queue.length&&remaining.size){
      const [cost,node]=pop();
      if(cost!==distances.get(node))continue;
      if(--budget.remaining<0)throw new Error("Too many candidate paths to recommend endpoints. Pick both pads.");
      remaining.delete(node);
      if(node!==start&&node.startsWith("pad:"))continue;
      for(const edge of graph.get(node)||[]){
        const candidate=cost+edge.cost;
        if(candidate >= (distances.get(edge.to)??Infinity))continue;
        distances.set(edge.to,candidate);parents.set(edge.to,{from:node,edge});
        push([candidate,edge.to]);
      }
    }
    return {distances,parents};
  }

  function createRouteIndex(ast,design) {
    checkBoard(ast);
    const nets=listNets(ast),stack=readStackup(ast), copperOrder=stack.layers.map(layer=>layer.name);
    const routes=new Map(nets.map(net=>[net.id,[]])), padShapes=new Map(), compiled=new Map();
    for(const node of ast) if(["segment","arc","via","zone"].includes(tag(node))){
      routes.get(field(node,"net"))?.push(node);
    }
    let havePads=Array.isArray(design?.primitives);
    const recordPads=()=>{
      if(!havePads){
        havePads=true;
        const renderer=root.KiCadPCBRenderer || (typeof require==="function"?require("./pcb-renderer.js"):null);
        design=renderer?.build(ast,"",{packedZones:true});
      }
      for(const p of design?.primitives||[]){
        if(p.type!=="pad" || p.kind!=="pad" || p.hole || p.padType==="np_thru_hole" ||
          !copper(p.layer) || !routes.has(p.netId) || !p.padCenter || p.pinNumber==null)continue;
        if(!padShapes.has(p.netId))padShapes.set(p.netId,[]);
        padShapes.get(p.netId).push(p);
      }
    };
    let indexedPads=false;
    function compile(id){
      if(compiled.has(id))return compiled.get(id);
      if(!indexedPads){recordPads();indexedPads=true;}
      const graph=new Map(), cells=new Map(), pads=new Map(), trackLocations=new Map(), trackLayers=new Set();
      const cellKey=(layer,x,y)=>JSON.stringify([layer,x,y]);
      const connect=(a,b,value,reverse=value)=>{
        if(!graph.has(a))graph.set(a,[]);
        if(!graph.has(b))graph.set(b,[]);
        graph.get(a).push({...value,to:b});graph.get(b).push({...reverse,to:a});
      };
      const at=(layer,point)=>{
        const key=vertex(layer,point);
        if(!trackLocations.has(key)){
          trackLocations.set(key,{layer,point});
          trackLayers.add(layer);
          const [x,y]=point,cell=cellKey(layer,Math.floor(x),Math.floor(y));
          if(!cells.has(cell))cells.set(cell,[]);
          cells.get(cell).push(key);
        }
        return key;
      };
      const objects=routes.get(id)||[];
      if(objects.length>maxTracks)throw new Error("Selected net routing graph exceeds the track budget.");
      for(const node of objects) if(["segment","arc"].includes(tag(node))){
        const start=point(node,"start"),end=point(node,"end"),layer=field(node,"layer");
        const length=trackLength(node,start,end);
        if(copper(layer)&&positive(length)){
          const edge={track:node,cost:length,forward:true};
          connect(at(layer,start),at(layer,end),edge,{...edge,forward:false});
        }
      }
      function zoneFillPolygons(zoneNode) {
        if (child(zoneNode, "keepout")) return [];
        const fills = zoneNode.filter(item => tag(item) === "filled_polygon");
        if (!fills.length) return [];
        const fallbackLayer = field(zoneNode, "layer") || (child(zoneNode, "layers") || []).slice(1).map(value).find(copper) || "";
        const out = [];
        for (const fill of fills) {
          const layer = field(fill, "layer") || fallbackLayer;
          if (!copper(layer)) continue;
          const ptsNode = child(fill, "pts");
          if (!Array.isArray(ptsNode)) continue;
          const pts = [];
          if (ptsNode[1] instanceof Float64Array) {
            const arr = ptsNode[1];
            for (let k = 0; k + 1 < arr.length; k += 2) pts.push([arr[k], arr[k + 1]]);
          } else {
            for (let k = 1; k < ptsNode.length; k++) {
              const item = ptsNode[k];
              if (tag(item) === "xy") pts.push([Number(value(item[1])), Number(value(item[2]))]);
            }
          }
          if (pts.length < 3) continue;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area2 = 0;
          for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
            const [x, y] = pts[k], [px, py] = pts[j];
            if (x < minX) minX = x; if (y < minY) minY = y;
            if (x > maxX) maxX = x; if (y > maxY) maxY = y;
            area2 += px * y - x * py;
          }
          const areaMm2 = Math.abs(area2) * 0.5;
          if (areaMm2 > 1e-6) out.push({ layer, points: pts, box: [minX, minY, maxX, maxY], areaMm2 });
        }
        return out;
      }
      function pointInZonePoly(pt, poly) {
        const [x, y] = pt, [minX, minY, maxX, maxY] = poly.box;
        if (x < minX - 1e-4 || x > maxX + 1e-4 || y < minY - 1e-4 || y > maxY + 1e-4) return false;
        const pts = poly.points;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[j];
          if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
        }
        return inside;
      }
      const zonePolys = [];
      for (const node of objects) if (tag(node) === "zone") {
        for (const poly of zoneFillPolygons(node)) {
          zonePolys.push(poly);
          trackLayers.add(poly.layer);
        }
      }
      const viaContacts=new Map(), vias=[];
      const exactViaContacts=new Set(), nearbyViaContacts=new Map();
      let remainingViaChecks=2_000_000;
      for(const [i,node] of objects.entries()) if(tag(node)==="via"){
        const position=point(node,"at"), declared=(child(node,"layers")||[]).slice(1).map(value);
        if(!position.every(Number.isFinite))continue;
        const positionKey=vertex("",position);
        if(!viaContacts.has(positionKey))viaContacts.set(positionKey,new Set());
        for(const layer of declared)if(copperOrder.includes(layer))viaContacts.get(positionKey).add(layer);
        const [from,to]=declared.map(layer=>copperOrder.indexOf(layer)).sort((a,b)=>a-b);
        if(declared.length!==2||from<0||from===to)continue;
        const sizeMm=Number(field(node,"size"));
        vias.push({position,positionKey,from,to,drillMm:Number(field(node,"drill")),sizeMm:positive(sizeMm)?sizeMm:null,viaId:savedId(node)||"via-"+i});
        const radius=Math.min(7,Number(field(node,"size"))/2), [x,y]=position;
        const firstCol=Math.floor(x-radius), firstRow=Math.floor(y-radius);
        const columns=Math.floor(x+radius)-firstCol+1, rows=Math.floor(y+radius)-firstRow+1;
        for(let n=from;n<=to;n++){
          const layer=copperOrder[n];
          if(!trackLayers.has(layer))continue;
          const viaKey=vertex(layer,position);
          if(trackLocations.has(viaKey))exactViaContacts.add(viaKey);
          if(!positive(radius))continue;
          // A dangling end can terminate inside the saved via land. Keep its
          // exact track length and admit the contact only on the barrel span.
          for(let col=0;col<columns;col++)for(let row=0;row<rows;row++){
            const candidates=cells.get(cellKey(layer,firstCol+col,firstRow+row))||[];
            remainingViaChecks-=1+candidates.length;
            if(remainingViaChecks<0)throw new Error("Selected net via contact search exceeds the geometry budget.");
            for(const key of candidates){
              if(key===viaKey||graph.get(key).length!==1)continue;
              const [trackX,trackY]=trackLocations.get(key).point;
              if(Math.hypot(x-trackX,y-trackY)>radius)continue;
              if(!nearbyViaContacts.has(key))nearbyViaContacts.set(key,viaKey);
              else if(nearbyViaContacts.get(key)!==viaKey)nearbyViaContacts.set(key,null);
            }
          }
        }
      }
      const attachedViaContacts=new Set();
      for(const [trackKey,viaKey] of nearbyViaContacts)if(viaKey&&!exactViaContacts.has(trackKey)){
        attachedViaContacts.add(viaKey);
        connect(viaKey,trackKey,{cost:1e-12});
      }
      // Vias connect only the layers used at this coordinate or their saved
      // ends, including stacked microvias. No charge is made for a dangling stub.
      const viaTrust=new Map();
      for(const {position,positionKey,from,to,drillMm,sizeMm,viaId} of vias){
        const contacts=[];
        for(let n=from;n<=to;n++){
          const layer=copperOrder[n], key=vertex(layer,position);
          const inZone=zonePolys.some(poly=>poly.layer===layer&&pointInZonePoly(position,poly));
          if(viaContacts.get(positionKey).has(layer)||trackLocations.has(key)||attachedViaContacts.has(key)||inZone)contacts.push(n);
        }
        for(let j=1;j<contacts.length;j++){
          const a=contacts[j-1],b=contacts[j],fromLayer=copperOrder[a],toLayer=copperOrder[b];
          const via={id:viaId,start:a,end:b,fromLayer,toLayer,drillMm,sizeMm,at:position};
          const edge={via,cost:0.001};
          const x=vertex(fromLayer,position),y=vertex(toLayer,position);
          const key=JSON.stringify([x,y]);
          const overlapping=viaTrust.get(key);
          if(overlapping)throw new Error("Overlapping saved via barrels make the routed path ambiguous.");
          viaTrust.set(key,viaId);
          connect(x,y,edge,{...edge,via:{...via,fromLayer:toLayer,toLayer:fromLayer}});
        }
      }
      // Connect filled zones to pads, vias, and track endpoints lying inside them
      // so zone-only and mixed trace+via+zone nets route and compute resistance seamlessly.
      const padZoneNodes = new Map();
      if (zonePolys.length) {
        const zoneContacts = zonePolys.map(() => []);
        for (const [key, info] of trackLocations) {
          for (let zi = 0; zi < zonePolys.length; zi++) {
            if (zonePolys[zi].layer === info.layer && pointInZonePoly(info.point, zonePolys[zi])) {
              zoneContacts[zi].push({ key, at: info.point, widthMm: 0.35 });
            }
          }
        }
        for (const { position, from, to, sizeMm } of vias) {
          for (let n = from; n <= to; n++) {
            const layer = copperOrder[n], vKey = vertex(layer, position);
            for (let zi = 0; zi < zonePolys.length; zi++) {
              if (zonePolys[zi].layer === layer && pointInZonePoly(position, zonePolys[zi])) {
                zoneContacts[zi].push({ key: vKey, at: position, widthMm: sizeMm || 0.6 });
              }
            }
          }
        }
        for (const p of padShapes.get(id) || []) {
          const { x, y } = p.padCenter;
          if (![x, y].every(Number.isFinite)) continue;
          const pt = [x, y];
          for (let zi = 0; zi < zonePolys.length; zi++) {
            if (zonePolys[zi].layer === p.layer && pointInZonePoly(pt, zonePolys[zi])) {
              const pVert = vertex(p.layer, pt);
              zoneContacts[zi].push({ key: pVert, at: pt, widthMm: Math.max(p.padWidth || 0.5, p.padHeight || 0.5) });
              if (!padZoneNodes.has(p)) padZoneNodes.set(p, []);
              padZoneNodes.get(p).push(pVert);
            }
          }
        }
        for (let zi = 0; zi < zonePolys.length; zi++) {
          const poly = zonePolys[zi], contacts = zoneContacts[zi];
          if (contacts.length < 2) continue;
          const unique = [];
          const seenKeys = new Set();
          for (const c of contacts) { if (!seenKeys.has(c.key)) { seenKeys.add(c.key); unique.push(c); } }
          if (unique.length < 2) continue;
          const limit = Math.min(unique.length, 48);
          for (let a = 0; a < limit; a++) {
            for (let b = a + 1; b < limit; b++) {
              const ca = unique[a], cb = unique[b];
              const dist = Math.hypot(cb.at[0] - ca.at[0], cb.at[1] - ca.at[1]);
              if (!(dist > 1e-4)) continue;
              const effWidth = Math.max(Math.min(ca.widthMm, cb.widthMm), Math.min(Math.sqrt(poly.areaMm2), poly.areaMm2 / Math.max(dist, 0.25)));
              const zoneEdge = { zone: { index: zi, layer: poly.layer, start: ca.at, end: cb.at, lengthMm: dist, widthMm: effWidth, areaMm2: poly.areaMm2, points: poly.points }, cost: dist * 0.5 };
              connect(ca.key, cb.key, zoneEdge, { ...zoneEdge, zone: { ...zoneEdge.zone, start: cb.at, end: ca.at } });
            }
          }
        }
      }
      const hit=root.KiCadOwnedCanvas?.hitPrimitive || (typeof require==="function"?require("./owned-canvas.js").hitPrimitive:null);
      for(const p of padShapes.get(id)||[]){
        const {x,y}=p.padCenter;
        if(![x,y].every(Number.isFinite))continue;
        const number=String(p.pinNumber), reference=p.reference||"", uuid=p.uuid||null, ownerUuid=p.ownerUuid||null;
        const padId=JSON.stringify([uuid,ownerUuid,reference,number,x,y]), padKey="pad:"+padId;
        const radius=Math.min(7,Math.hypot(p.padWidth||0,p.padHeight||0)/2+0.000002);
        const attached=new Set();
        const center=vertex(p.layer,[x,y]);
        if(graph.has(center))attached.add(center);
        for(const zk of padZoneNodes.get(p)||[])attached.add(zk);
        if(hit&&radius>0){
          const shape={...p,width:Number.MIN_VALUE};
          for(let col=Math.floor(x-radius);col<=Math.floor(x+radius);col++)for(let row=Math.floor(y-radius);row<=Math.floor(y+radius);row++){
            for(const key of cells.get(cellKey(p.layer,col,row))||[]){
              const [x,y]=trackLocations.get(key).point;
              if(hit(shape,{x,y},0.000002))attached.add(key);
            }
          }
        }
        if(!attached.size)continue;
        if(!pads.has(padId))pads.set(padId,{id:padId,uuid,ownerUuid,reference,number,label:reference?reference+"."+number:"Pad "+number,at:[x,y]});
        for(const key of attached)if(!graph.get(padKey)?.some(edge=>edge.to===key))connect(padKey,key,{cost:1e-12,contactLayer:p.layer});
      }
      const bound={graph,pads,latest:null};
      compiled.set(id,bound);return bound;
    }
    function route(id,endpoints,steps,preferredRefs){
      const {graph,pads}=compile(id);
      const {start,end}=endpoints||{};
      if(start&&!pads.has(start)||end&&!pads.has(end)) throw new Error("Pick a routed pad on the selected net.");
      if(start&&start===end)throw new Error("Start and end pads must differ.");
      if(pads.size<2){
        if(start||end)throw new Error("This net has fewer than two connected routed pads.");
        return null;
      }
      const compiledNet=compiled.get(id);
      const key=JSON.stringify([start,end,preferredRefs,steps.map(row=>row.lengthMm)]);
      if(compiledNet.latest?.key===key)return compiledNet.latest.route;
      // Different stackup options can change the physical length of via edges.
      for(const edges of graph.values())for(const edge of edges)if(edge.via){
        const span=steps.slice(edge.via.start,edge.via.end);
        edge.cost=span.every(row=>mmLength(row.lengthMm))?span.reduce((n,row)=>n+row.lengthMm,0):
          (stack.boardThicknessMm??1.6)*span.length/Math.max(1,stack.layers.length-1);
      }
      const ordered=[...pads.values()].sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true})||a.id.localeCompare(b.id));
      const atRef=ref=>ref?ordered.filter(pad=>pad.reference===ref):[];
      const [preferStart,preferEnd]=preferredRefs||[];
      const starts=start?[pads.get(start)]:atRef(preferStart);
      const ends=end?[pads.get(end)]:atRef(preferEnd);
      function longest(sources,sinks,reverse=false){
        if(!reverse && sinks.length<sources.length){
          const back=longest(sinks,sources,true);
          if(!back)return null;
          const edges=back.edges.slice().reverse().map(edge=>edge.via?{...edge,via:{...edge.via,
            fromLayer:edge.via.toLayer,toLayer:edge.via.fromLayer}}:edge.track?{...edge,forward:!edge.forward}:edge);
          return {...back,startPad:back.endPad,endPad:back.startPad,edges};
        }
        if(sources.length>128)throw new Error("This net has many terminals. Pick a source pad to recommend an endpoint.");
        const budget={remaining:2000000};
        let best=null;
        for(const a of sources){
          const from="pad:"+a.id;
          const candidates=sinks.filter(b=>b.id!==a.id);
          const {distances,parents}=shortestRoutes(graph,from,candidates.map(b=>"pad:"+b.id),budget);
          for(const b of candidates){
            let cursor="pad:"+b.id;
            const distance=distances.get(cursor);
            if(distance===undefined||best&&distance<=best.distance+1e-10)continue;
            const edges=[];
            while(cursor!==from){
              const step=parents.get(cursor);
              edges.push(step.edge);cursor=step.from;
            }
            if(!edges.some(edge=>edge.track||edge.zone))continue;
            edges.reverse();
            best={startPad:{...a,layer:edges[0]?.contactLayer},endPad:{...b,layer:edges.at(-1)?.contactLayer},
              edges,distance,routeSelection:start&&end?"picked":"recommended"};
          }
        }
        return best;
      }
      let result=longest(starts.length?starts:ordered,ends.length?ends:ordered);
      if(!result&&(preferStart||preferEnd)){
        result=longest(start?starts:ordered,end?ends:ordered);
      }
      if(!result&&(start||end))throw new Error("No routed trace path joins the selected pads.");
      compiledNet.latest={key,route:result};
      return result;
    }
    return {ast,nets,stack,pads:id=>[...compile(id).pads.values()],route,objects:id=>routes.get(id)||[]};
  }

  function selection(ids) {
    if (ids == null) return null;
    if (!Array.isArray(ids) && !(ids instanceof Set)) throw new Error("Track selection must contain saved UUIDs.");
    if ((ids.length ?? ids.size) > maxTracks) throw new Error("Track selection budget exceeded.");
    if (Array.from(ids).some(id => typeof id !== "string" || !id)) throw new Error("Track selection must contain saved UUIDs.");
    return ids.length === 0 || ids.size === 0 ? null : new Set(ids);
  }

  // WayriCAD Quick RLC uses the saved finished drill as the inner
  // diameter. The conductive cross-section is the full plated annulus.
  function viaSections(route,steps,platingMm) {
    const groups=new Map();
    for(const {via} of route?.edges||[]){
      if(!via)continue;
      const span=steps.slice(via.start,via.end);
      const lengthMm=span.every(row=>row.lengthMm!==null)?span.reduce((sum,row)=>sum+row.lengthMm,0):null;
      const delayPs=span.every(row=>row.delayPs!==null)?span.reduce((sum,row)=>sum+row.delayPs,0):null;
      const area=positive(via.drillMm)&&positive(platingMm)?Math.PI*platingMm*(via.drillMm+platingMm):null;
      const existing=groups.get(via.id);
      if(existing){
        existing.toLayer=via.toLayer;
        existing.lengthMm=existing.lengthMm===null||lengthMm===null?null:existing.lengthMm+lengthMm;
        existing.delayPs=existing.delayPs===null||delayPs===null?null:existing.delayPs+delayPs;
      }else{
        groups.set(via.id,{id:via.id,fromLayer:via.fromLayer,toLayer:via.toLayer,lengthMm,delayPs,
          drillMm:positive(via.drillMm)?via.drillMm:null,platingMm,crossSectionMm2:area,
          spanSource:lengthMm===null?null:span[0]?.spanSource});
      }
    }
    return [...groups.values()].map(via=>({...via,resistanceOhm:via.lengthMm!==null&&via.crossSectionMm2!==null?
      copperResistivityOhmMm*via.lengthMm/via.crossSectionMm2:null}));
  }
  function sumKnown(rows,property){
    return rows.every(row=>Number.isFinite(row[property]))?rows.reduce((sum,row)=>sum+row[property],0):null;
  }

  const maxProfileSteps=4096;
  function orderedTraceEdges(traces,start){
    const adjacency=new Map();
    for(const [track,{a,b}]of traces){
      if(!adjacency.has(a))adjacency.set(a,[]);
      if(!adjacency.has(b))adjacency.set(b,[]);
      adjacency.get(a).push({track,forward:true,next:b});
      adjacency.get(b).push({track,forward:false,next:a});
    }
    const output=[];let node=start,previous=null;
    while(output.length<traces.size){
      const next=adjacency.get(node)?.find(edge=>edge.track!==previous);
      if(!next)break;
      output.push(next);previous=next.track;node=next.next;
    }
    return output;
  }

  function resistanceProfile(edges,traces,sections,steps,platingMm,lengthMm,copperByLayer,assumedCopperMm){
    const copperCount=traces.size+(edges||[]).filter(e=>e.zone).length;
    if(!copperCount||copperCount>=maxProfileSteps)return {};
    const stepMm=Math.max(.02,lengthMm/(maxProfileSteps-copperCount));
    const samples=[],resistanceVias=[],zonePolygons=[];let cumulative=0;
    for(const edge of edges){
      if(edge.via){
        const viaR=viaSections({edges:[edge]},steps,platingMm)[0]?.resistanceOhm||0;
        const startOhm=cumulative;
        cumulative+=viaR;
        if(Array.isArray(edge.via.at)&&edge.via.at.every(Number.isFinite)){
          resistanceVias.push({
            at:edge.via.at,drillMm:edge.via.drillMm||0.3,sizeMm:edge.via.sizeMm||(edge.via.drillMm?edge.via.drillMm*2:0.6),
            fromLayer:edge.via.fromLayer,toLayer:edge.via.toLayer,
            cumulativeStartOhm:startOhm,cumulativeEndOhm:cumulative,resistanceOhm:viaR
          });
        }
        continue;
      }
      if(edge.zone){
        const z=edge.zone;
        const savedT=copperByLayer?.get(z.layer);
        const thicknessMm=positive(savedT)?savedT:assumedCopperMm;
        if(!positive(thicknessMm)||!positive(z.lengthMm)||!positive(z.widthMm))continue;
        const count=Math.max(1,Math.min(64,Math.ceil(z.lengthMm/Math.max(stepMm,0.15))));
        const stepResistanceOhm=copperResistivityOhmMm*z.lengthMm/(count*z.widthMm*thicknessMm);
        const startOhm=cumulative;
        let from=z.start;
        for(let step=1;step<=count;step++){
          const f=step/count;
          const to=[z.start[0]+(z.end[0]-z.start[0])*f,z.start[1]+(z.end[1]-z.start[1])*f];
          const cStart=cumulative;
          cumulative+=stepResistanceOhm;
          samples.push({start:from,end:to,layer:z.layer,widthMm:z.widthMm,stepResistanceOhm,cumulativeStartOhm:cStart,cumulativeOhm:cumulative,isZone:true});
          from=to;
        }
        zonePolygons.push({layer:z.layer,points:z.points,start:z.start,end:z.end,areaMm2:z.areaMm2,cumulativeStartOhm:startOhm,cumulativeEndOhm:cumulative});
        continue;
      }
      if(!edge.track)continue;
      const {start,end,length,widthMm,layer,sectionKey}=traces.get(edge.track);
      const section=sections.get(sectionKey);
      const count=Math.ceil(length/stepMm),width=widthMm*section.copperThicknessMm;
      const stepResistanceOhm=copperResistivityOhmMm*length/(count*width);
      const arc=tag(edge.track)==='arc'?trackArc(edge.track,start,end):null;
      const interpolate=f=>{
        if(!edge.forward)f=1-f;
        if(f===0)return start;
        if(f===1)return end;
        if(!arc)return start.map((value,i)=>value+(end[i]-value)*f);
        const at=arc.first+arc.sweep*f;
        return [arc.x+arc.radius*Math.cos(at),arc.y+arc.radius*Math.sin(at)];
      };
      let from=interpolate(0);
      for(let step=1;step<=count;step++){
        const to=interpolate(step/count);
        const cStart=cumulative;
        cumulative+=stepResistanceOhm;
        samples.push({start:from,end:to,layer,widthMm,stepResistanceOhm,cumulativeStartOhm:cStart,cumulativeOhm:cumulative});
        from=to;
      }
    }
    return samples.length&&samples.length<=maxProfileSteps
      ?{resistanceProfile:samples,resistanceProfileStepMm:stepMm,resistanceVias,zonePolygons}:{};
  }

  function measure(objects, net, geometryByLayer, copperByLayer, assumedCopperMm, frequencyHz, ids, routedPath, steps, platingMm) {
    const sections = new Map();
    const vertices = new Map();
    const seenIds = new Set();
    let viaCount = 0;
    let tracks = 0;
    let invalidTracks = 0;
    let lengthMm = 0;
    let routedZone = false;
    const straightSegments = [],traceGeometry=new Map();
    const pathTracks=routedPath?new Set(routedPath.edges.flatMap(edge=>edge.track?[edge.track]:[])):null;
    for (const node of pathTracks||objects) {
      const kind = tag(node);
      if (!["segment", "arc", "via", "zone"].includes(kind) || field(node, "net") !== net.id) continue;
      if (ids) {
        if (kind !== "segment" && kind !== "arc") continue;
        const id = field(node, "uuid") ?? field(node, "tstamp");
        if (!ids.has(id)) continue;
        if (seenIds.has(id)) throw new Error("Saved track UUID is ambiguous.");
        seenIds.add(id);
      }
      if (kind === "via") {
        viaCount++;
        continue;
      }
      if (kind === "zone") {
        routedZone = true;
        continue;
      }
      if (++tracks > maxTracks) throw new Error("Selected net track budget exceeded.");
      const start = point(node, "start");
      const end = point(node, "end");
      const layer = field(node, "layer");
      const savedWidth = Number(field(node, "width"));
      const widthMm = positive(savedWidth) ? savedWidth : null;
      const length = trackLength(node, start, end);
      if (!copper(layer) || !positive(length)) {
        invalidTracks++;
        continue;
      }
      if (kind === "segment") straightSegments.push({start,end,layer,widthMm,length});
      lengthMm += length;
      const a = vertex(layer, start);
      const b = vertex(layer, end);
      if (!vertices.has(a)) vertices.set(a, []);
      if (!vertices.has(b)) vertices.set(b, []);
      vertices.get(a).push(b);
      vertices.get(b).push(a);
      const key = JSON.stringify([layer, widthMm]);
      traceGeometry.set(node,{a,b,start,end,length,widthMm,layer,sectionKey:key});
      if (!sections.has(key)) {
        const geometry = geometryByLayer.get(layer);
        const impedance = widthMm === null ? null : singleEnded(widthMm, geometry);
        sections.set(key, {
          layer, widthMm, lengthMm: 0, tracks: 0, delayPs: null, resistanceOhm: null,
          impedanceOhm: impedance?.impedanceOhm ?? null,
          effectivePermittivity: impedance?.effectivePermittivity ?? null,
          geometry: geometry ?? null
        });
      }
      const section = sections.get(key);
      section.lengthMm += length;
      section.tracks++;
    }
    if (ids && seenIds.size !== ids.size) throw new Error("Selected track UUID is unavailable on the selected net.");
    const rows = [...sections.values()];
    for (const section of rows) {
      const savedThickness = copperByLayer.get(section.layer);
      const thicknessMm = positive(savedThickness) ? savedThickness : assumedCopperMm;
      section.copperThicknessMm = thicknessMm;
      section.copperThicknessSource = positive(savedThickness) ? "saved stackup" : thicknessMm !== null ? "user assumption" : null;
      const isOuter = section.layer === "F.Cu" || section.layer === "B.Cu";
      if (positive(section.widthMm) && positive(thicknessMm)) {
        const resistance = copperResistivityOhmMm * section.lengthMm / (section.widthMm * thicknessMm);
        if (positive(resistance)) section.resistanceOhm = resistance;
        section.maxCurrentA10C = ipc2221Ampacity(section.widthMm, thicknessMm, isOuter, 10);
        section.maxCurrentA20C = ipc2221Ampacity(section.widthMm, thicknessMm, isOuter, 20);
        section.maxCurrentA30C = ipc2221Ampacity(section.widthMm, thicknessMm, isOuter, 30);
      }
      if (section.effectivePermittivity !== null) {
        section.delayPs = section.lengthMm * 1e9 * Math.sqrt(section.effectivePermittivity) / c;
        section.velocityMmPerNs = (c * 1e-6) / Math.sqrt(section.effectivePermittivity);
        if (positive(section.impedanceOhm)) {
          // L' (nH/mm) = Z0 * sqrt(er_eff) / c * 1e6; C' (pF/mm) = sqrt(er_eff) / (Z0 * c) * 1e9
          const delayNsPerMm = Math.sqrt(section.effectivePermittivity) / (c * 1e-6);
          section.inductanceNhPerMm = section.impedanceOhm * delayNsPerMm;
          section.capacitancePfPerMm = (delayNsPerMm / section.impedanceOhm) * 1e3;
          section.inductanceNh = section.inductanceNhPerMm * section.lengthMm;
          section.capacitancePf = section.capacitancePfPerMm * section.lengthMm;
        }
      }
      if (positive(frequencyHz) && positive(section.widthMm) && positive(thicknessMm)) {
        const deltaMm = skinDepthMm(frequencyHz);
        if (positive(deltaMm)) {
          section.skinDepthUm = deltaMm * 1e3;
          // AC resistance with skin effect transition (quadrature blend of DC and high-frequency skin resistance).
          const rDc = section.resistanceOhm || 0;
          const perimeterMm = 2 * (section.widthMm + thicknessMm);
          const rSkin = copperResistivityOhmMm * section.lengthMm / (perimeterMm * deltaMm);
          section.acResistanceOhm = Math.hypot(rDc, rSkin);
          if (positive(section.impedanceOhm)) {
            const conductorLossDb = 8.685889638 * section.acResistanceOhm / (2 * section.impedanceOhm);
            const tanD = positive(section.geometry?.lossTangent) ? section.geometry.lossTangent : 0.02;
            const erEff = section.effectivePermittivity || section.geometry?.er || 1;
            const dielectricLossDb = 8.685889638 * (Math.PI * frequencyHz * Math.sqrt(erEff) / c) * tanD * (section.lengthMm * 1e-3);
            section.conductorLossDb = conductorLossDb;
            section.dielectricLossDb = dielectricLossDb;
            section.totalLossDb = conductorLossDb + dielectricLossDb;
          }
        }
      }
    }
    const endpoints = [...vertices].filter(([, edges]) => edges.length === 1);
    let simpleRoute = invalidTracks === 0 && viaCount === 0 && !routedZone &&
      endpoints.length === 2 && [...vertices.values()].every(edges => edges.length <= 2);
    if (simpleRoute) {
      const visited = new Set();
      let current = endpoints[0][0];
      while (current !== undefined) {
        visited.add(current);
        current = vertices.get(current).find(next => !visited.has(next));
      }
      simpleRoute = visited.size === vertices.size;
    }
    if (routedPath) simpleRoute=true;
    if (routedPath) routedZone=objects.some(node=>tag(node)==="zone");
    const routeZoneEdges=(routedPath?.edges||[]).filter(edge=>edge.zone).map(edge=>edge.zone);
    let zoneResistanceOhm=0, zoneLengthMm=0, zoneAreaMm2=0, zoneCount=0;
    const zoneLayers=new Set();
    for(const node of objects){
      if(tag(node)!=="zone"||child(node,"keepout"))continue;
      const fills=node.filter(item=>tag(item)==="filled_polygon");
      if(!fills.length)continue;
      zoneCount++;
      const fallbackLayer=field(node,"layer")||(child(node,"layers")||[]).slice(1).map(value).find(copper)||"";
      for(const fill of fills){
        const layer=field(fill,"layer")||fallbackLayer;
        if(copper(layer))zoneLayers.add(layer);
        const ptsNode=child(fill,"pts");
        if(!Array.isArray(ptsNode))continue;
        let area2=0;
        if(ptsNode[1] instanceof Float64Array){
          const arr=ptsNode[1], n=arr.length>>>1;
          for(let k=0,j=n-1;k<n;j=k++)area2+=arr[j*2]*arr[k*2+1]-arr[k*2]*arr[j*2+1];
        }else{
          const pts=[];
          for(let k=1;k<ptsNode.length;k++)if(tag(ptsNode[k])==="xy")pts.push([Number(value(ptsNode[k][1])),Number(value(ptsNode[k][2]))]);
          for(let k=0,j=pts.length-1;k<pts.length;j=k++)area2+=pts[j][0]*pts[k][1]-pts[k][0]*pts[j][1];
        }
        zoneAreaMm2+=Math.abs(area2)*0.5;
      }
    }
    for(const z of routeZoneEdges){
      const savedT=copperByLayer.get(z.layer);
      const thicknessMm=positive(savedT)?savedT:assumedCopperMm;
      if(positive(thicknessMm)&&positive(z.widthMm)&&positive(z.lengthMm)){
        zoneResistanceOhm+=copperResistivityOhmMm*z.lengthMm/(z.widthMm*thicknessMm);
        zoneLengthMm+=z.lengthMm;
      }
    }
    const vias=viaSections(routedPath,steps,platingMm);
    const viaLengthMm=routedPath?sumKnown(vias,"lengthMm"):null;
    const viaDelayPs=sumKnown(vias,"delayPs");
    const viaResistanceOhm=routedPath?sumKnown(vias,"resistanceOhm"):null;
    const trackDelayPs=simpleRoute?sumKnown(rows,"delayPs"):null;
    const traceResistanceOhm=simpleRoute?(rows.length?sumKnown(rows,"resistanceOhm"):0):null;
    const delayPs=trackDelayPs===null||viaDelayPs===null?null:trackDelayPs+viaDelayPs;
    const seriesResistance=traceResistanceOhm===null||routedPath&&viaResistanceOhm===null?null:traceResistanceOhm+(viaResistanceOhm??0)+zoneResistanceOhm;
    const totalPathLengthMm=lengthMm+zoneLengthMm;
    const profile=positive(seriesResistance)&&!invalidTracks
      ?resistanceProfile(routedPath?.edges||orderedTraceEdges(traceGeometry,endpoints[0]?.[0]),
        traceGeometry,sections,steps,platingMm,totalPathLengthMm,copperByLayer,assumedCopperMm):{};
    const totalInductanceNh = simpleRoute ? sumKnown(rows, "inductanceNh") : null;
    const totalCapacitancePf = simpleRoute ? sumKnown(rows, "capacitancePf") : null;
    const totalLossDb = simpleRoute ? sumKnown(rows, "totalLossDb") : null;
    const ampacities10 = rows.map(r => r.maxCurrentA10C).filter(positive);
    const bottleneckCurrentA10C = ampacities10.length ? Math.min(...ampacities10) : null;
    const widths = rows.map(r => r.widthMm).filter(positive);
    const allLayers = [...new Set([...rows.map(r => r.layer), ...vias.flatMap(v => [v.fromLayer, v.toLayer]), ...zoneLayers])].filter(Boolean);
    const analytics = {
      layers: allLayers,
      minWidthMm: widths.length ? Math.min(...widths) : null,
      maxWidthMm: widths.length ? Math.max(...widths) : null,
      avgOhmPerMm: positive(seriesResistance) && positive(totalPathLengthMm + (viaLengthMm ?? 0))
        ? seriesResistance / (totalPathLengthMm + (viaLengthMm ?? 0)) : null,
      traceCount: tracks,
      viaCount: routedPath ? vias.length : viaCount,
      zoneCount,
      zoneAreaMm2: zoneAreaMm2 > 0 ? zoneAreaMm2 : 0,
      zoneResistanceOhm: zoneResistanceOhm > 0 ? zoneResistanceOhm : null,
      hasMixedCopper: [tracks > 0, (routedPath ? vias.length : viaCount) > 0, zoneCount > 0].filter(Boolean).length > 1
    };
    const result = {
      ...profile,
      resistanceOhm: positive(seriesResistance) ? seriesResistance : null,
      traceResistanceOhm,viaResistanceOhm,zoneResistanceOhm:zoneResistanceOhm>0?zoneResistanceOhm:null,viaLengthMm,vias,
      totalInductanceNh, totalCapacitancePf, totalLossDb, bottleneckCurrentA10C, analytics,
      startPad:routedPath?.startPad??null,endPad:routedPath?.endPad??null,routeSelection:routedPath?.routeSelection??null,
      net: net.name, id: net.id, lengthMm: invalidTracks ? null : totalPathLengthMm+(viaLengthMm??0),
      traceLengthMm:invalidTracks?null:lengthMm,
      delayPs, phaseDeg: phase(delayPs, frequencyHz), tracks, invalidTracks,
      viaCount: routedPath?vias.length:viaCount, routedZone, simpleRoute, sections: rows,
      scope: routedPath?"pad-to-pad":ids?"selected tracks":"total routed copper"
    };
    return { result, straightSegments };
  }

  function parallelGap(first, second) {
    if (!first || !second) return null;
    const dx = (first.end[0] - first.start[0]) / first.length;
    const dy = (first.end[1] - first.start[1]) / first.length;
    const components = ([x, y]) => {
      const px = x - first.start[0];
      const py = y - first.start[1];
      return [px * dx + py * dy, py * dx - px * dy];
    };
    const [[left, leftOffset], [right, rightOffset]] = [second.start, second.end]
      .map(components).sort(([a], [b]) => a - b);
    const tolerance = 0.00001;
    if (Math.abs(left) > tolerance || Math.abs(right - first.length) > tolerance ||
        Math.abs(leftOffset - rightOffset) > tolerance) return null;
    const gap = Math.abs((leftOffset + rightOffset) / 2) - (first.widthMm + second.widthMm) / 2;
    return positive(gap) ? gap : null;
  }

  function routedGap(first,second,width,height) {
    const longest=segments=>segments.slice().sort((a,b)=>b.length-a.length).slice(0,160);
    const candidates=[],longestSecond=longest(second);
    for(const a of longest(first)){
      const dx=(a.end[0]-a.start[0])/a.length,dy=(a.end[1]-a.start[1])/a.length;
      let best=null;
      for(const b of longestSecond){
        const project=([x,y])=>[(x-a.start[0])*dx+(y-a.start[1])*dy,(y-a.start[1])*dx-(x-a.start[0])*dy];
        const [[left,s1],[right,s2]]=[project(b.start),project(b.end)].sort((a,b)=>a[0]-b[0]);
        const length=Math.min(right,a.length)-Math.max(left,0);
        const gap=Math.abs((s1+s2)/2)-width;
        if(length<Math.min(a.length,b.length)*0.4||Math.abs(s1-s2)>0.01||!positive(gap)||gap>Math.max(5*width,3*height))continue;
        if(!best||length>best.length)best={gap,length};
      }
      if(best)candidates.push(best);
    }
    if(!candidates.length)return null;
    candidates.sort((a,b)=>a.gap-b.gap);
    const midpoint=candidates.reduce((sum,item)=>sum+item.length,0)/2;
    let seen=0;
    for(const item of candidates)if((seen+=item.length)>=midpoint)return item.gap;
    return null;
  }

  function pairSections(first,second,pairGapMm,selected) {
    const a=first.result,b=second.result,sections=[];
    if(!selected&&(!a.simpleRoute||!b.simpleRoute))return sections;
    const corresponding=new Map(b.sections.map(row=>[JSON.stringify([row.layer,row.widthMm]),row]));
    for(const row of a.sections){
      const peer=corresponding.get(JSON.stringify([row.layer,row.widthMm]));
      const geometry=row.geometry;
      if(!peer||!geometry||!positive(row.impedanceOhm)||!positive(row.widthMm))continue;
      const local=route=>route.straightSegments.filter(item=>item.layer===row.layer&&item.widthMm===row.widthMm);
      const left=local(first),right=local(second);
      const exact=left.length===1&&right.length===1?parallelGap(left[0],right[0]):null;
      const sample=exact===null&&left.length&&right.length?routedGap(left,right,row.widthMm,geometry.heightMm):null;
      const gapMm=pairGapMm??exact??sample;
      if(gapMm===null)continue;
      const microstrip=geometry.topology==="microstrip";
      // TI LVDS Owner's Manual, SNLA187, edge-coupled microstrip (with solder-mask gap coupling when saved).
      const maskGapFactor=microstrip&&geometry.mask&&positive(geometry.mask.thicknessMm)&&geometry.mask.er>1
        ? 1+0.25*((geometry.mask.er-1)/Math.max(1,geometry.er))*(1-Math.exp(-1.55*(geometry.mask.thicknessMm+geometry.copperMm)/Math.max(gapMm,geometry.heightMm*0.25)))
        : 1;
      const differentialOhm=microstrip
        ? 2*row.impedanceOhm*(1-Math.min(0.75,0.48*Math.exp(-0.96*gapMm/geometry.heightMm)*maskGapFactor))
        : idealPair(row.widthMm,gapMm,geometry);
      if(!positive(differentialOhm))continue;
      sections.push({layer:row.layer,widthMm:row.widthMm,gapMm,differentialOhm,
        gapSource:pairGapMm!==null?"supplied":exact!==null?(selected?"selected parallel segments":"parallel routed segments"):"measured parallel sections",
        model:microstrip?"Edge-coupled microstrip approximation":"Ideal zero-thickness edge-coupled symmetric stripline"});
    }
    return sections;
  }

  function analyze(ast, {
    net, pairNet, frequencyHz = null, referenceLayers, pairGapMm = null, trackIds, pairTrackIds, assumedCopperMm = null, assumedEr = null,
    routeIndex, endpoints, pairEndpoints, viaPlatingMm = .025, netTotals = false
  } = {}) {
    if (frequencyHz !== null && !positive(frequencyHz)) throw new Error("Frequency must be positive and finite in Hz.");
    if (pairGapMm !== null && !positive(pairGapMm)) throw new Error("Pair edge gap must be positive and finite in mm.");
    if (assumedCopperMm !== null && !positive(assumedCopperMm)) throw new Error("Assumed copper thickness must be positive and finite.");
    if (assumedEr !== null && (!Number.isFinite(assumedEr) || assumedEr < 1)) throw new Error("Relative permittivity must be at least 1.");
    if (viaPlatingMm !== null && !positive(viaPlatingMm)) throw new Error("Via wall plating thickness must be positive.");
    routeIndex??=createRouteIndex(ast);
    if(routeIndex.ast!==ast)throw new Error("Routed pads belong to a different PCB revision.");
    const {nets,stack}=routeIndex;
    const resolve = selector => {
      const exact = nets.find(item => item.id === selector);
      if (exact) return exact;
      const matches = nets.filter(item => item.name === selector);
      if (matches.length !== 1) throw new Error("Select an unambiguous net with saved routed tracks.");
      return matches[0];
    };
    const first = resolve(net);
    const second = pairNet == null ? null : resolve(pairNet);
    if (second?.id === first.id) throw new Error("Select two distinct differential pair nets.");
    const geometryByLayer = new Map(stack.layers.map(({ name }) => [name, crossSection(stack, name, referenceLayers, assumedCopperMm, assumedEr)]));
    const copperByLayer = new Map(stack.layers.map(({ name, thicknessMm }) => [name, thicknessMm]));
    const steps=viaSteps(stack,assumedCopperMm,assumedEr);
    const firstIds=selection(trackIds),secondIds=selection(pairTrackIds);
    let firstPath=netTotals||firstIds?null:routeIndex.route(first.id,endpoints,steps);
    const refs=path=>path?[path.startPad.reference,path.endPad.reference]:null;
    const secondPath=second&&!netTotals&&!secondIds?routeIndex.route(second.id,pairEndpoints,steps,refs(firstPath)):null;
    if (secondPath && (pairEndpoints?.start||pairEndpoints?.end) && !firstIds && !(endpoints?.start&&endpoints?.end)){
      firstPath=routeIndex.route(first.id,endpoints,steps,refs(secondPath));
    }
    const report=(route,ids,path)=>measure(routeIndex.objects(route.id),route,geometryByLayer,copperByLayer,assumedCopperMm,frequencyHz,ids,path,steps,viaPlatingMm);
    const firstRoute=report(first,firstIds,firstPath),secondRoute=second?report(second,secondIds,secondPath):null;
    const primary = firstRoute.result;
    const secondary = secondRoute?.result ?? null;
    let pair = null;
    if (secondary) {
      const simple = primary.simpleRoute && secondary.simpleRoute;
      const fullLengths=simple&&[primary,secondary].every(path=>!path.viaCount||path.viaLengthMm!==null);
      const skewPs = primary.delayPs === null || secondary.delayPs === null ? null : primary.delayPs - secondary.delayPs;
      const sections=pairSections(firstRoute,secondRoute,pairGapMm,Boolean(firstIds||secondIds));
      const uniform=sections.length===1&&primary.sections.length===1&&secondary.sections.length===1?sections[0]:null;
      const originalEnds=refs(firstPath), otherEnds=refs(secondPath);
      const endpointMatch=originalEnds?.every(Boolean)&&otherEnds?.every(Boolean)?
        originalEnds.slice().sort().join("\0")===otherEnds.slice().sort().join("\0"):null;
      pair = {
        skewMm: simple ? (fullLengths?primary.lengthMm-secondary.lengthMm:primary.traceLengthMm-secondary.traceLengthMm) : null,
        lengthBasis:fullLengths?"full path":"planar trace length only",
        skewPs,phaseSkewDeg: phase(skewPs, frequencyHz),
        differentialOhm:uniform?.differentialOhm??null,gapMm:uniform?.gapMm??pairGapMm,
        gapSource:uniform?.gapSource??null,model:uniform?.model??null,sections,endpointMatch,
        meanLengthMm:fullLengths?(primary.lengthMm+secondary.lengthMm)/2:null,
        meanDelayPs:skewPs===null?null:(primary.delayPs+secondary.delayPs)/2
      };
    }
    return {
      frequencyHz, primary, secondary, pair,
      limitations: [
        "Pad-to-pad routing follows saved trace endpoints, arcs and via spans. The recommendation uses the longest of the shortest connected pad paths. A source label identifies measurement direction, not necessarily the circuit driver.",
        "Route resistance is a series estimate. Copper pours, alternate paths, package and pad contact resistance are outside this estimate.",
        "DC resistance uses nominal copper resistivity at 20 °C. Via resistance uses the full annular plating area and the traversed layer-to-layer span. Confirm assumed plating with the fabricator.",
        "Via delay estimates dielectric transit only. Antipads, stubs, return current and discontinuities are outside the signal model.",
        "Impedance assumes continuous selected reference planes and treats intervening non-plane copper layers as dielectric. Differential estimates apply to sections with equal trace widths and measured or supplied spacing.",
        "Skew compares the calculated lengths and uncoupled per-net delays. Confirm that both legs use corresponding endpoint components.",
        "Two-layer dielectric estimates show the assumed permittivity and the derived height. Confirm the fabrication stackup and reference plane."
      ]
    };
  }

  function resistanceSurfaces(route){
    const steps=route?.resistanceProfile;
    if(!Array.isArray(steps)||steps.length>maxProfileSteps||!positive(route.resistanceOhm))return [];
    const dropCurrentA=positive(route.dropCurrentA)?route.dropCurrentA:null;
    const scaleValue=dropCurrentA?dropCurrentA*1000:1;
    const maxVal=route.resistanceOhm*scaleValue;
    const layers=new Map(),range=[0,maxVal];
    // Smooth perceptual WayriCAD blue -> cyan -> green-yellow -> orange -> red ramp.
    const palette=[[30,74,196],[25,190,198],[142,216,112],[250,196,58],[227,42,46]];
    const color=f=>{
      const clamped=Math.max(0,Math.min(1,f));
      const pos=clamped*(palette.length-1),idx=Math.min(palette.length-2,Math.floor(pos)),frac=pos-idx;
      return palette[idx].map((v,i)=>Math.round(v+frac*(palette[idx+1][i]-v)));
    };
    const ensureLayer=layer=>{
      if(!layers.has(layer))layers.set(layer,{
        layer,range,points:[],triangles:[],values:[],colors:[],nodal:true,unit:dropCurrentA?'mV':'Ω'
      });
      return layers.get(layer);
    };
    const addDisk=(surface,cx,cy,radius,val,rgb,segs=10)=>{
      if(!positive(radius))return;
      const center=surface.points.length;
      surface.points.push([cx,cy,0]);surface.values.push(val);surface.colors.push(rgb);
      for(let s=0;s<segs;s++){
        const ang=2*Math.PI*s/segs;
        surface.points.push([cx+Math.cos(ang)*radius,cy+Math.sin(ang)*radius,0]);
        surface.values.push(val);surface.colors.push(rgb);
      }
      for(let s=0;s<segs;s++){
        surface.triangles.push([center,center+1+s,center+1+((s+1)%segs)]);
      }
    };
    const joined=new Set();
    for(const step of steps){
      if(step.isZone)continue;
      const [x,y]=step.start,[X,Y]=step.end,dx=X-x,dy=Y-y,length=Math.hypot(dx,dy);
      if(!positive(length))continue;
      const surface=ensureLayer(step.layer),index=surface.points.length;
      const halfW=step.widthMm/2,scale=halfW/length,nx=-dy*scale,ny=dx*scale;
      const startOhm=Number.isFinite(step.cumulativeStartOhm)?step.cumulativeStartOhm:Math.max(0,step.cumulativeOhm-step.stepResistanceOhm);
      const endOhm=step.cumulativeOhm;
      const v0=startOhm*scaleValue,v1=endOhm*scaleValue;
      const c0=color(startOhm/route.resistanceOhm),c1=color(endOhm/route.resistanceOhm);
      surface.points.push([x+nx,y+ny,0],[x-nx,y-ny,0],[X-nx,Y-ny,0],[X+nx,Y+ny,0]);
      surface.values.push(v0,v0,v1,v1);
      surface.colors.push(c0,c0,c1,c1);
      surface.triangles.push([index,index+1,index+2],[index,index+2,index+3]);
      // Round corner/endpoint joins eliminate V-notches on diagonal bends.
      const k0=`${step.layer}:${Math.round(x*1e3)}:${Math.round(y*1e3)}`;
      if(!joined.has(k0)){joined.add(k0);addDisk(surface,x,y,halfW,v0,c0,10);}
      const k1=`${step.layer}:${Math.round(X*1e3)}:${Math.round(Y*1e3)}`;
      if(!joined.has(k1)){joined.add(k1);addDisk(surface,X,Y,halfW,v1,c1,10);}
    }
    for(const via of route.resistanceVias||[]){
      const [vx,vy]=via.at||[];
      if(!Number.isFinite(vx)||!Number.isFinite(vy))continue;
      const radius=(via.sizeMm||via.drillMm*2||0.6)/2;
      for(const [layer,ohm] of [[via.fromLayer,via.cumulativeStartOhm],[via.toLayer,via.cumulativeEndOhm]]){
        if(!layer)continue;
        addDisk(ensureLayer(layer),vx,vy,radius,ohm*scaleValue,color(ohm/route.resistanceOhm),14);
      }
    }
    return [...layers.values()];
  }

  function sampleResistanceAt(route, pt, currentA = null) {
    if (!route || !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !positive(route.resistanceOhm)) return null;
    const amps = positive(currentA) ? currentA : positive(route.dropCurrentA) ? route.dropCurrentA : null;
    let best = null;
    for (const via of route.resistanceVias || []) {
      const [vx, vy] = via.at || [];
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
      const d = Math.hypot(pt.x - vx, pt.y - vy);
      const tol = Math.max((via.sizeMm || 0.6) * 0.75, 0.35);
      if (d <= tol && (!best || d < best.distanceMm)) {
        const cum = (via.cumulativeStartOhm + via.cumulativeEndOhm) * 0.5;
        best = {
          layer: `${via.fromLayer} → ${via.toLayer}`, cumulativeOhm: cum, ohmPerMm: null,
          viaResistanceOhm: via.resistanceOhm,
          dropMv: amps ? cum * amps * 1000 : null, dropMvPerMm: null,
          via: true, zone: false, distanceMm: d
        };
      }
    }
    for (const step of route.resistanceProfile || []) {
      const [ax, ay] = step.start, [bx, by] = step.end;
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      if (!(len2 > 1e-12)) continue;
      const t = Math.max(0, Math.min(1, ((pt.x - ax) * dx + (pt.y - ay) * dy) / len2));
      const d = Math.hypot(pt.x - (ax + t * dx), pt.y - (ay + t * dy));
      const tol = Math.max((step.widthMm || 0.25) * 0.75, 0.35);
      if (d <= tol && (!best || d < best.distanceMm)) {
        const len = Math.sqrt(len2);
        const startOhm = Number.isFinite(step.cumulativeStartOhm) ? step.cumulativeStartOhm : Math.max(0, step.cumulativeOhm - step.stepResistanceOhm);
        const cum = startOhm + t * (step.cumulativeOhm - startOhm);
        const ohmPerMm = step.stepResistanceOhm / len;
        best = {
          layer: step.layer, cumulativeOhm: cum, ohmPerMm,
          dropMv: amps ? cum * amps * 1000 : null,
          dropMvPerMm: amps ? ohmPerMm * amps * 1000 : null,
          via: false, zone: Boolean(step.isZone), distanceMm: d
        };
      }
    }
    if (!best && Array.isArray(route.zonePolygons)) {
      for (const zp of route.zonePolygons) {
        const pts = zp.points || [];
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[j];
          if ((ay > pt.y) !== (by > pt.y) && pt.x < (bx - ax) * (pt.y - ay) / (by - ay) + ax) inside = !inside;
        }
        if (!inside) continue;
        const dx = zp.end[0] - zp.start[0], dy = zp.end[1] - zp.start[1], len2 = dx * dx + dy * dy;
        const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((pt.x - zp.start[0]) * dx + (pt.y - zp.start[1]) * dy) / len2)) : 0.5;
        const cum = zp.cumulativeStartOhm + t * (zp.cumulativeEndOhm - zp.cumulativeStartOhm);
        const ohmPerMm = len2 > 1e-12 ? (zp.cumulativeEndOhm - zp.cumulativeStartOhm) / Math.sqrt(len2) : null;
        return {
          layer: zp.layer, cumulativeOhm: cum, ohmPerMm,
          dropMv: amps ? cum * amps * 1000 : null,
          dropMvPerMm: amps && ohmPerMm ? ohmPerMm * amps * 1000 : null,
          via: false, zone: true, distanceMm: 0
        };
      }
    }
    return best;
  }

  function parseResistanceOhm(raw) {
    const s = String(raw || "").trim().replace(/Ω|ohms?/gi, "").replace(/\s+/g, "");
    if (!s || /^dnp|dni|nf|nc|nm$/i.test(s)) return null;
    // Handle notation like 4k7, 4K7, 100R, 2R2, 1M5, 10k, 120, 49.9
    let m = s.match(/^(\d+(?:\.\d+)?)([rRkKmM])(\d+)?$/);
    if (m) {
      const unit = m[2].toLowerCase();
      const mult = unit === "r" ? 1 : unit === "k" ? 1e3 : 1e6;
      const num = m[3] ? Number(m[1] + "." + m[3]) : Number(m[1]);
      return Number.isFinite(num) && num > 0 ? num * mult : null;
    }
    m = s.match(/^(\d+(?:\.\d+)?)$/);
    if (m) {
      const num = Number(m[1]);
      return Number.isFinite(num) && num > 0 ? num : null;
    }
    return null;
  }

  const componentIndexCache = new WeakMap();
  function getComponentNetIndex(ast) {
    if (!ast || typeof ast !== "object") return { byNet: new Map() };
    let cached = componentIndexCache.get(ast);
    if (cached) return cached;
    const byNet = new Map();
    const push = (netName, entry) => {
      if (!netName) return;
      let list = byNet.get(netName);
      if (!list) { list = []; byNet.set(netName, list); }
      list.push(entry);
    };
    const netNames = new Map();
    for (const node of ast) {
      if (tag(node) === "net") {
        const id = Number(value(node[1])), name = value(node[2]);
        if (Number.isFinite(id) && typeof name === "string") netNames.set(id, name);
      }
    }
    for (const node of ast) {
      if (tag(node) !== "footprint" && tag(node) !== "module") continue;
      let ref = "", val = "";
      const padNets = [];
      for (const item of node) {
        const t = tag(item);
        if (t === "property") {
          const k = value(item[1]), v = value(item[2]);
          if (k === "Reference") ref = String(v || "");
          else if (k === "Value") val = String(v || "");
        } else if (t === "fp_text") {
          const k = value(item[1]), v = value(item[2]);
          if (k === "reference" && !ref) ref = String(v || "");
          else if (k === "value" && !val) val = String(v || "");
        } else if (t === "pad") {
          const netNode = child(item, "net");
          if (netNode) {
            const nName = typeof value(netNode[2]) === "string" ? value(netNode[2]) : netNames.get(Number(value(netNode[1]))) || "";
            if (nName && !padNets.includes(nName)) padNets.push(nName);
          }
        }
      }
      if (padNets.length < 2) continue;
      const isResistor = /^R[N]?\d/i.test(ref) || (/^\d+(?:\.\d+)?\s*(?:[rRkKmM]\d*|Ω|ohm)/i.test(val) && !/^C\d/i.test(ref));
      const isCapacitor = /^C\d/i.test(ref) || /\d\s*[pnuµμ]F\b/i.test(val);
      if (!isResistor && !isCapacitor) continue;
      const entry = {
        ref: ref || (isResistor ? "R?" : "C?"),
        value: val,
        kind: isResistor ? "resistor" : "capacitor",
        ohm: isResistor ? parseResistanceOhm(val) : null,
        nets: padNets
      };
      for (const n of padNets) push(n, entry);
    }
    cached = { byNet };
    componentIndexCache.set(ast, cached);
    return cached;
  }

  const isGndNet = name => /(?:^|\/|_)(?:A|D|P|CHASSIS_)?GND(?:$|_|\d)|(?:^|\/)VSS(?:$|_|\d)|(?:^|\/)0V(?:$|_)/i.test(String(name || ""));
  const isPwrNet = name => /(?:^|\/)(?:V(?:CC|DD|BUS|BAT|IN|OUT|TT|REF|IO|PWR|SYS)|[+-]?\d+(?:[._V]\d+)?V|\+?\dV\d)/i.test(String(name || ""));

  const protocolTermRequirement = {
    can: "termination", rs485: "termination", lvds: "termination",
    eth: "termination", rgmii: "termination", ddr: "termination",
    pcie: "termination", usb3: "termination", hdmi: "termination",
    dp: "termination", sata: "termination", csi: "termination",
    clk: "termination", rf: "termination",
    i2c: "pullup", sdio: "pullup"
  };

  function detectTerminations(ast, netName, pairNetName = null, protocolId = "") {
    const empty = {
      items: [], hasPullUp: false, hasPullDown: false, hasTermination: false,
      hasSeries: false, hasParallel: false, hasDiff: false, hasAcCoupling: false,
      requirement: protocolTermRequirement[protocolId] || "none",
      status: "not-required", label: ""
    };
    if (!ast || !netName) return empty;
    const { byNet } = getComponentNetIndex(ast);
    const seen = new Set();
    const items = [];
    const targetNets = [netName, ...(pairNetName && pairNetName !== netName ? [pairNetName] : [])];
    for (const currentNet of targetNets) {
      const comps = byNet.get(currentNet) || [];
      for (const comp of comps) {
        const key = comp.ref + "|" + comp.nets.join(",");
        if (seen.has(key)) continue;
        seen.add(key);
        const others = comp.nets.filter(n => n !== currentNet);
        if (!others.length) continue;
        if (comp.kind === "resistor" && comp.nets.length === 2) {
          const other = others[0];
          const ohm = comp.ohm;
          if (pairNetName && ((currentNet === netName && other === pairNetName) || (currentNet === pairNetName && other === netName))) {
            if (ohm === null || (ohm >= 40 && ohm <= 220)) {
              items.push({ kind: "diff-termination", ref: comp.ref, value: comp.value, ohm, net: netName, otherNet: pairNetName });
              continue;
            }
          }
          if (isPwrNet(other)) {
            const kind = ohm !== null && ohm < 300 ? "parallel-termination" : "pull-up";
            items.push({ kind, ref: comp.ref, value: comp.value, ohm, net: currentNet, otherNet: other });
          } else if (isGndNet(other)) {
            const kind = ohm !== null && ohm < 300 ? "parallel-termination" : "pull-down";
            items.push({ kind, ref: comp.ref, value: comp.value, ohm, net: currentNet, otherNet: other });
          } else if (ohm !== null && ohm >= 1 && ohm <= 220) {
            items.push({ kind: "series-termination", ref: comp.ref, value: comp.value, ohm, net: currentNet, otherNet: other });
          }
        } else if (comp.kind === "capacitor" && comp.nets.length === 2) {
          const other = others[0];
          if (!isGndNet(other) && !isPwrNet(other)) {
            items.push({ kind: "ac-coupling", ref: comp.ref, value: comp.value, ohm: null, net: currentNet, otherNet: other });
          }
        }
      }
    }
    const hasPullUp = items.some(i => i.kind === "pull-up");
    const hasPullDown = items.some(i => i.kind === "pull-down");
    const hasSeries = items.some(i => i.kind === "series-termination");
    const hasParallel = items.some(i => i.kind === "parallel-termination");
    const hasDiff = items.some(i => i.kind === "diff-termination");
    const hasAcCoupling = items.some(i => i.kind === "ac-coupling");
    const hasTermination = hasSeries || hasParallel || hasDiff || hasAcCoupling;
    const req = protocolTermRequirement[protocolId] || "none";
    let status = "not-required", label = "";
    if (req === "pullup") {
      if (hasPullUp) { status = "pull-up-present"; label = "Pull-up detected"; }
      else { status = "missing-pull-up"; label = "No pull-up detected"; }
    } else if (req === "termination") {
      if (hasTermination) { status = "terminated"; label = "Terminated"; }
      else { status = "unterminated"; label = "Unterminated"; }
    } else if (hasTermination) {
      status = "terminated"; label = "Terminated";
    } else if (hasPullUp || hasPullDown) {
      status = "pull-up-present"; label = hasPullUp ? "Pull-up detected" : "Pull-down detected";
    }
    return { items, hasPullUp, hasPullDown, hasTermination, hasSeries, hasParallel, hasDiff, hasAcCoupling, requirement: req, status, label };
  }

  const api = { analyze, listNets, readStackup, createRouteIndex, resistanceSurfaces, sampleResistanceAt, differentialPair, skinDepthMm, ipc2221Ampacity, detectTerminations, parseResistanceOhm };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.KiCadTraceImpedance = api;
})(globalThis);
