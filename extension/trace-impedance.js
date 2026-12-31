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
          if (tag(entry) === "loss_tangent") part.lossTangent = Number(value(entry[1]));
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
    const heightMm = parts.reduce((sum, part) => sum + part.thicknessMm, 0);
    // Series-capacitor harmonic mean for stacked prepreg/core plies (exact when uniform).
    const invCap = parts.reduce((sum, part) => sum + part.thicknessMm / part.er, 0);
    const er = invCap > 0 ? heightMm / invCap : parts[0].er;
    let tanDNum = 0, tanDDen = 0;
    for (const part of parts) {
      if (positive(part.lossTangent) && part.lossTangent < 1) {
        tanDNum += part.thicknessMm * part.lossTangent;
        tanDDen += part.thicknessMm;
      }
    }
    const lossTangent = tanDDen > 0 ? tanDNum / tanDDen : null;
    return positive(heightMm) && Number.isFinite(er) && er >= 1 ? { er, heightMm, lossTangent } : null;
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
    const [{ heightMm, er: upperEr }, lower] = dielectric;
    const symmetric = !lower || Math.abs(lower.heightMm - heightMm) < 0.01 * heightMm;
    // Parallel-capacitor effective permittivity when upper prepreg and lower core differ.
    const er = lower
      ? (upperEr * lower.heightMm + lower.er * heightMm) / (heightMm + lower.heightMm)
      : upperEr;
    const upperTanD = dielectric[0]?.lossTangent;
    const lowerTanD = lower?.lossTangent;
    const lossTangent = lower
      ? (positive(upperTanD) && positive(lowerTanD)
        ? (upperTanD * lower.heightMm + lowerTanD * heightMm) / (heightMm + lower.heightMm)
        : (upperTanD ?? lowerTanD ?? null))
      : (upperTanD ?? null);
    const mask = index === 0 ? stack.topMask || null : index === stack.layers.length - 1 ? stack.bottomMask || null : null;
    return {
      topology: outer ? "microstrip" : symmetric ? "symmetric-stripline" : "asymmetric-stripline",
      referenceLayers: names,
      nonAdjacentReference:refs.some(ref=>Math.abs(ref-index)>1),
      er,
      lossTangent,
      heightMm: outer ? heightMm : heightMm + lower.heightMm + thickness,
      upperHeightMm: outer ? heightMm : heightMm,
      lowerHeightMm: lower ? lower.heightMm : null,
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

  function symmetricStriplineOhm(width, bHeight, thickness, er) {
    if (!positive(width) || !positive(bHeight) || !(er >= 1)) return null;
    const ratio = width / bHeight;
    const nt = thickness / bHeight;
    if (ratio < 0.005 || ratio > 50 || nt >= 0.96) return null;
    if (thickness <= 0) {
      const arg = Math.PI * width / (2 * bHeight);
      if (arg > 30) {
        // Wide parallel-plate limit avoids cosh overflow
        return (eta / (4 * Math.sqrt(er))) / (width / bHeight + 2 * Math.LN2 / Math.PI);
      }
      const k = 1 / Math.cosh(arg);
      return eta / (4 * Math.sqrt(er)) * ellipRatio(k);
    }
    const exponent = 2 / (1 + 2 * nt * (1 - nt) / 3);
    const correction = Math.max(1e-12, (nt / (2 - nt)) ** 2 +
      (0.0796 * nt / (ratio + 1.1 * nt)) ** exponent);
    const edge = nt * (1 - Math.log(correction) / 2) / (Math.PI * (1 - nt));
    const factor = 4 / (Math.PI * (width / (bHeight - thickness) + edge));
    const z0 = 30 * Math.log1p(factor * (2 * factor + Math.hypot(2 * factor, Math.sqrt(6.27)))) / Math.sqrt(er);
    return positive(z0) ? z0 : null;
  }

  function singleEnded(width, geometry) {
    if (!geometry || !positive(width)) return null;
    const { heightMm: height, copperMm: thickness, er, topology } = geometry;
    if (!positive(height) || !(er >= 1)) return null;
    const ratio = width / height;
    const normalizedThickness = thickness / height;
    if (topology === "symmetric-stripline" || topology === "asymmetric-stripline") {
      if (ratio < 0.005 || ratio > 50 || normalizedThickness >= 0.96) return null;
      let impedanceOhm = symmetricStriplineOhm(width, height, thickness, er);
      if (topology === "asymmetric-stripline" && positive(geometry.upperHeightMm) && positive(geometry.lowerHeightMm)) {
        // Wadell / IPC-2141 dual-plane parallel harmonic model:
        // Exact symmetric limit when h1 == h2 and physically accurate even for strongly offset striplines.
        const b1 = 2 * geometry.upperHeightMm + thickness;
        const b2 = 2 * geometry.lowerHeightMm + thickness;
        const z1 = symmetricStriplineOhm(width, b1, thickness, er);
        const z2 = symmetricStriplineOhm(width, b2, thickness, er);
        if (positive(z1) && positive(z2)) {
          impedanceOhm = (2 * z1 * z2) / (z1 + z2);
        } else if (positive(impedanceOhm)) {
          const hMin = Math.min(geometry.upperHeightMm, geometry.lowerHeightMm);
          const asym = 1 - 2 * hMin / Math.max(height - thickness, 1e-9);
          impedanceOhm *= Math.max(0.25, 1 - 0.347 * asym * asym);
        }
      }
      return positive(impedanceOhm) ? { impedanceOhm, effectivePermittivity: er } : null;
    }
    // Microstrip: Hammerstad-Jensen / Wheeler closed form valid across w/h in [0.01, 50]
    // and thick-copper HDI prepregs up to t/h <= 2.5.
    if (ratio < 0.01 || ratio > 50 || normalizedThickness > 2.5) return null;
    const nt = Math.min(normalizedThickness, 1.5);
    const tanh = Math.tanh(Math.sqrt(6.517 * ratio));
    const airWidth = nt > 0 ? nt * Math.log1p(4 * Math.E * tanh ** 2 / nt) / Math.PI : 0;
    const adjustedWidth = ratio + airWidth * (1 + 1 / Math.cosh(Math.sqrt(Math.max(0, er - 1)))) / 2;
    const airOhm = airImpedance(adjustedWidth);
    const narrowCorrection = 0.02 * Math.max(0, 1 - adjustedWidth) ** 2;
    const airRatio = airImpedance(ratio + airWidth) / airOhm;
    const bareEffectivePermittivity = Math.max(1, Math.min(er,
      ((er + 1) / 2 + (er - 1) * (1 / (2 * Math.sqrt(1 + 12 / adjustedWidth)) + narrowCorrection)) *
      (airRatio * airRatio)
    ));
    let effectivePermittivity = bareEffectivePermittivity;
    if (geometry.mask && positive(geometry.mask.thicknessMm) && geometry.mask.er > 1) {
      // Wadell / IPC-2141 coated microstrip: use actual solder-mask thickness t_mask / h
      // (never adding copper thickness t_cu to t_mask, which over-counted mask fill by 3-4x).
      const maskFill = 1 - Math.exp(-1.55 * geometry.mask.thicknessMm / height);
      const airShare = er > 1 ? Math.max(0, (er - effectivePermittivity) / (er - 1)) : 0;
      effectivePermittivity = Math.min(er, effectivePermittivity + (geometry.mask.er - 1) * maskFill * airShare);
    }
    return effectivePermittivity >= 1 && effectivePermittivity <= er * (1 + 1e-12)
      ? {
          impedanceOhm: airOhm / Math.sqrt(effectivePermittivity),
          bareImpedanceOhm: airOhm / Math.sqrt(bareEffectivePermittivity),
          effectivePermittivity
        }
      : null;
  }

  function ellipK(k) {
    if (k >= 1) return Infinity;
    let a = 1;
    let b = Math.sqrt((1 - k) * (1 + k));
    for (let i = 0; i < 48 && Math.abs(a - b) > 1e-15 * a; i++) {
      [a, b] = [(a + b) / 2, Math.sqrt(a * b)];
    }
    return Math.PI / (2 * a);
  }

  // Exact K(k)/K(k') with WayriCAD EMerge small-modulus asymptotes avoiding cancellation.
  function ellipRatio(k) {
    if (!Number.isFinite(k) || k < 0 || k > 1) return NaN;
    if (k === 0) return 0;
    if (k === 1) return Infinity;
    if (k < 1e-7) return (Math.PI / 2) / Math.log(4 / k);
    const kp = Math.sqrt((1 - k) * (1 + k));
    if (kp < 1e-7) return Math.log(4 / kp) / (Math.PI / 2);
    return ellipK(k) / ellipK(kp);
  }

  // Kirschning & Jansen (1984) closed-form even/odd-mode coupled microstrip.
  function coupledMicrostripKJ(u, g, er, z0, eeff) {
    if (!(u >= 0.1 && u <= 10 && g >= 0.05 && g <= 10 && er >= 1)) return null;
    // Even-mode effective permittivity
    const v = u * (20 + g * g) / (10 + g * g) + g * Math.exp(-g);
    const ae = 1 + Math.log((v ** 4 + (v / 52) ** 2) / (v ** 4 + 0.432)) / 49 + Math.log1p((v / 18.1) ** 3) / 18.7;
    const be = 0.564 * ((er - 0.9) / (er + 3)) ** 0.053;
    const eeffE = 0.5 * (er + 1) + 0.5 * (er - 1) * (1 + 10 / v) ** (-ae * be);
    // Odd-mode effective permittivity
    const ao = 0.7287 * (eeff - 0.5 * (er + 1)) * (1 - Math.exp(-0.179 * u));
    const bo = 0.747 * er / (0.15 + er);
    const co = bo - (bo - 0.207) * Math.exp(-0.414 * u);
    const d0 = 0.593 + 0.694 * Math.exp(-0.562 * u);
    const eeffO = (0.5 * (er + 1) + ao - eeff) * Math.exp(-co * (g ** d0)) + eeff;
    // Even-mode impedance
    const q1 = 0.8695 * (u ** 0.194);
    const q2 = 1 + 0.7519 * g + 0.189 * (g ** 2.31);
    const q3 = 0.1975 + (16.6 + (8.4 / g) ** 6) ** (-0.387) + Math.log((g ** 10) / (1 + (g / 3.4) ** 10)) / 241;
    const q4 = (2 * q1 / q2) / (Math.exp(-g) * (u ** q3) + (2 - Math.exp(-g)) * (u ** (-q3)));
    const zEven = z0 * Math.sqrt(eeff / eeffE) / (1 - (z0 / eta) * Math.sqrt(eeff) * q4);
    // Odd-mode impedance
    const q5 = 1.794 + 1.14 * Math.log1p(0.638 / (g + 0.517 * (g ** 2.43)));
    const q6 = 0.2305 + Math.log((g ** 10) / (1 + (g / 5.8) ** 10)) / 281.3 + Math.log1p(0.598 * (g ** 1.154)) / 5.1;
    const q7 = (10 + 190 * g * g) / (1 + 82.3 * (g ** 3));
    const q8 = Math.exp(-6.5 - 0.95 * Math.log(g) - (g / 0.15) ** 5);
    const q9 = Math.log(q7) * (q8 + 1 / 16.5);
    const q10 = (q2 * q4 - q5 * Math.exp(Math.log(u) * q6 * (u ** (-q9)))) / q2;
    const zOdd = z0 * Math.sqrt(eeff / eeffO) / (1 - (z0 / eta) * Math.sqrt(eeff) * q10);
    if (!positive(zEven) || !positive(zOdd) || zOdd > zEven) return null;
    return {
      differentialOhm: 2 * zOdd,
      oddModeOhm: zOdd,
      evenModeOhm: zEven,
      couplingFactor: (zEven - zOdd) / (zEven + zOdd),
    };
  }

  function differentialPair(width, gap, geometry) {
    if (!positive(gap) || !positive(width) || !geometry) return null;
    const { heightMm, er, topology } = geometry;
    if (!positive(heightMm) || Math.max(width, gap) / heightMm > 50) return null;
    if (topology === "symmetric-stripline" || topology === "asymmetric-stripline") {
      const t = positive(geometry.copperMm) ? geometry.copperMm : 0;
      const se = singleEnded(width, geometry);
      if (!se || !positive(se.impedanceOhm)) return null;
      const seZero = singleEnded(width, { ...geometry, copperMm: 0 });
      const scale = Math.PI / (2 * heightMm);
      const argW = scale * width, argWG = scale * (width + gap);
      let zOdd;
      // Avoid float64 tanh saturation to 1.0 on loosely coupled / thin-dielectric striplines
      if (argW > 18 || argWG > 18) {
        const kb = Math.min(0.65, 0.45 * Math.exp(-Math.PI * gap / heightMm));
        zOdd = se.impedanceOhm * (1 - kb);
      } else {
        const complementary = Math.tanh(argW) / Math.tanh(argWG);
        if (!(complementary > 0 && complementary < 1)) {
          zOdd = se.impedanceOhm * 0.995;
        } else {
          const modulus = Math.sqrt((1 - complementary) * (1 + complementary));
          const zOddZero = eta * ellipRatio(modulus) / (4 * Math.sqrt(er));
          // Finite-thickness admittance correction: isolated copper-thickness shift +
          // odd-mode facing-sidewall parallel-plate capacitance (2 * sqrt(er) / eta * t / s).
          zOdd = zOddZero;
          if (t > 0 && seZero && positive(seZero.impedanceOhm)) {
            const yOdd0 = 1 / zOddZero;
            const deltaYSe = Math.max(0, 1 / se.impedanceOhm - 1 / seZero.impedanceOhm);
            const deltaYWall = (2 * Math.sqrt(er) / eta) * (t / gap);
            zOdd = 1 / (yOdd0 + deltaYSe + deltaYWall);
          }
          if (topology === "asymmetric-stripline" && positive(geometry.upperHeightMm) && positive(geometry.lowerHeightMm)) {
            // Preserve the exact dual-plane asymmetry ratio relative to symmetric stripline
            const symSe = symmetricStriplineOhm(width, heightMm, t, er);
            if (positive(symSe)) {
              zOdd *= Math.max(0.25, Math.min(1.0, se.impedanceOhm / symSe));
            } else {
              const hMin = Math.min(geometry.upperHeightMm, geometry.lowerHeightMm);
              const asym = 1 - 2 * hMin / Math.max(heightMm - t, 1e-9);
              zOdd *= Math.max(0.25, 1 - 0.347 * asym * asym);
            }
          }
        }
      }
      // Physical invariant: edge-coupled odd-mode impedance cannot exceed isolated Z0.
      if (zOdd >= se.impedanceOhm) {
        zOdd = se.impedanceOhm * 0.995;
      }
      const diff = 2 * zOdd;
      if (!positive(diff)) return null;
      const oddModeOhm = zOdd;
      const evenModeOhm = (se.impedanceOhm * se.impedanceOhm) / oddModeOhm;
      const couplingFactor = evenModeOhm > oddModeOhm ? (evenModeOhm - oddModeOhm) / (evenModeOhm + oddModeOhm) : 0;
      return { differentialOhm: diff, oddModeOhm, evenModeOhm, couplingFactor };
    }
    if (topology === "microstrip") {
      const se = singleEnded(width, geometry);
      if (!se || !positive(se.impedanceOhm)) return null;
      const t = positive(geometry.copperMm) ? geometry.copperMm : 0;
      const uRaw = width / heightMm;
      const gRaw = gap / heightMm;
      // Hammerstad-Jensen finite-thickness effective width widens trace and narrows gap.
      let deltaU = 0;
      if (t > 0) {
        const nt = t / heightMm;
        const tanh = Math.tanh(Math.sqrt(6.517 * uRaw));
        const airW = nt * Math.log1p(4 * Math.E * tanh * tanh / nt) / Math.PI;
        deltaU = airW * (1 + 1 / Math.cosh(Math.sqrt(Math.max(0, er - 1)))) / 2;
      }
      const u = uRaw + deltaU;
      const g = Math.max(0.05, gRaw - deltaU);
      // Kirschning & Jansen (1984) coupled microstrip (accurate <1% across w/h, s/h, er).
      const kj = coupledMicrostripKJ(u, g, er, se.impedanceOhm, se.effectivePermittivity);
      if (kj) {
        // Solder mask fills the inter-trace gap where odd-mode E-field concentrates.
        if (geometry.mask && positive(geometry.mask.thicknessMm) && geometry.mask.er > 1) {
          const gapMaskFill = 1 - Math.exp(-1.8 * geometry.mask.thicknessMm / Math.max(gap, 0.04));
          const oddDrop = 1 / Math.sqrt(1 + 0.14 * (geometry.mask.er - 1) * gapMaskFill / Math.max(1, se.effectivePermittivity));
          const oddModeOhm = Math.min(se.impedanceOhm * 0.995, kj.oddModeOhm * oddDrop);
          const evenModeOhm = Math.max(se.impedanceOhm, kj.evenModeOhm);
          return {
            differentialOhm: 2 * oddModeOhm,
            oddModeOhm,
            evenModeOhm,
            couplingFactor: (evenModeOhm - oddModeOhm) / (evenModeOhm + oddModeOhm)
          };
        }
        return kj;
      }
      // Fallback for extreme aspect ratios outside Kirschning-Jansen bounds.
      const k = Math.min(0.75, 0.48 * Math.exp(-0.96 * g));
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

  // Exact complex hyperbolic slab skin-diffusion factor from WayriCAD RLC (rlc_model.py):
  // Re(q / tanh(q)) for q = (1 + j) * t / (delta * excitedFaces).
  function slabSkinFactor(frequencyHz, thicknessMm, excitedFaces = 1) {
    if (!positive(frequencyHz) || !positive(thicknessMm)) return 1;
    const deltaMm = skinDepthMm(frequencyHz);
    if (!positive(deltaMm)) return 1;
    const r = thicknessMm / (deltaMm * excitedFaces);
    if (r < 1e-3) return 1 + (4 * (r ** 4)) / 45;
    if (r > 40) return r;
    const s2 = Math.sinh(2 * r), c2 = Math.cosh(2 * r), sn2 = Math.sin(2 * r), cs2 = Math.cos(2 * r);
    const denom = c2 - cs2;
    if (!(denom > 0)) return 1;
    // Re((r + j*r) / tanh(r + j*r)) = r * (sinh(2r) + sin(2r)) / (cosh(2r) - cos(2r))
    return Math.max(1, r * (s2 + sn2) / denom);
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
      // Stitch minor floating-point / 45-degree / export rounding gaps (<= 0.05 mm) between
      // dangling track endpoints on the same layer so continuous traces stay connected.
      for (const [key, info] of trackLocations) {
        if ((graph.get(key)?.length || 0) !== 1) continue;
        const [x, y] = info.point;
        const cx = Math.floor(x), cy = Math.floor(y);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (const other of cells.get(cellKey(info.layer, cx + dx, cy + dy)) || []) {
              if (other === key || other < key) continue;
              const oInfo = trackLocations.get(other);
              if (!oInfo) continue;
              const d = Math.hypot(oInfo.point[0] - x, oInfo.point[1] - y);
              if (d > 0 && d <= 0.05 && !graph.get(key).some(e => e.to === other)) {
                connect(key, other, { cost: d });
              }
            }
          }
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
      let remainingZoneVertexOps = 400_000;
      function pointInZonePoly(pt, poly) {
        const [x, y] = pt, [minX, minY, maxX, maxY] = poly.box;
        if (x < minX - 1e-4 || x > maxX + 1e-4 || y < minY - 1e-4 || y > maxY + 1e-4) return false;
        const pts = poly.points;
        if (remainingZoneVertexOps <= 0) return false;
        remainingZoneVertexOps -= pts.length;
        let inside = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[j];
          if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
        }
        return inside;
      }
      const zonePolys = [];
      const zoneIndicesByLayer = new Map();
      for (const node of objects) if (tag(node) === "zone") {
        for (const poly of zoneFillPolygons(node)) {
          const zi = zonePolys.length;
          zonePolys.push(poly);
          if (!zoneIndicesByLayer.has(poly.layer)) zoneIndicesByLayer.set(poly.layer, []);
          zoneIndicesByLayer.get(poly.layer).push(zi);
          trackLayers.add(poly.layer);
        }
      }
      const viaContacts=new Map(), vias=[];
      const exactViaContacts=new Set(), nearbyViaContacts=new Map();
      let remainingViaChecks=2_000_000;
      for(const [i,node] of objects.entries()) if(tag(node)==="via"){
        const position=point(node,"at"), rawDeclared=(child(node,"layers")||[]).slice(1).map(value);
        if(!position.every(Number.isFinite))continue;
        const positionKey=vertex("",position);
        if(!viaContacts.has(positionKey))viaContacts.set(positionKey,new Set());
        const declared=rawDeclared.includes("*.Cu")&&copperOrder.length>=2?[copperOrder[0],copperOrder[copperOrder.length-1]]:rawDeclared;
        for(const layer of declared)if(copperOrder.includes(layer))viaContacts.get(positionKey).add(layer);
        const indices=declared.map(layer=>copperOrder.indexOf(layer)).filter(idx=>idx>=0).sort((a,b)=>a-b);
        if(indices.length<2||indices[0]===indices[indices.length-1])continue;
        const from=indices[0],to=indices[indices.length-1];
        const sizeMm=Number(field(node,"size"));
        vias.push({position,positionKey,from,to,drillMm:Number(field(node,"drill")),sizeMm:positive(sizeMm)?sizeMm:null,viaId:savedId(node)||"via-"+i});
        const radius=Math.min(7,(positive(sizeMm)?sizeMm:0.5)/2+0.01), [x,y]=position;
        const firstCol=Math.floor(x-radius), firstRow=Math.floor(y-radius);
        const columns=Math.floor(x+radius)-firstCol+1, rows=Math.floor(y+radius)-firstRow+1;
        for(let n=from;n<=to;n++){
          const layer=copperOrder[n];
          if(!trackLayers.has(layer))continue;
          const viaKey=vertex(layer,position);
          if(trackLocations.has(viaKey))exactViaContacts.add(viaKey);
          if(!positive(radius))continue;
          // Connect track endpoints terminating inside the saved via land (including
          // slightly offset junctions on 45-degree bends or through-routed vias).
          for(let col=0;col<columns;col++)for(let row=0;row<rows;row++){
            const candidates=cells.get(cellKey(layer,firstCol+col,firstRow+row))||[];
            remainingViaChecks-=1+candidates.length;
            if(remainingViaChecks<0)throw new Error("Selected net via contact search exceeds the geometry budget.");
            for(const key of candidates){
              if(key===viaKey)continue;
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
      const zoneContacts = zonePolys.map(() => []);
      const zoneContactLimit = 48;
      const padZoneNodes = new Map();
      const padCopperLayers = p => (p.layer === "*.Cu" || p.padType === "thru_hole") ? copperOrder : [p.layer];
      if (zonePolys.length) {
        // Connect pads to zones FIRST so terminals are never starved by dense via arrays.
        for (const p of padShapes.get(id) || []) {
          if (remainingZoneVertexOps <= 0) break;
          const { x, y } = p.padCenter;
          if (![x, y].every(Number.isFinite)) continue;
          const pt = [x, y];
          for (const pLayer of padCopperLayers(p)) {
            const layerZones = zoneIndicesByLayer.get(pLayer);
            if (!layerZones) continue;
            for (const zi of layerZones) {
              if (zoneContacts[zi].length >= zoneContactLimit) continue;
              if (pointInZonePoly(pt, zonePolys[zi])) {
                const pVert = vertex(pLayer, pt);
                zoneContacts[zi].push({ key: pVert, at: pt, widthMm: Math.max(p.padWidth || 0.5, p.padHeight || 0.5) });
                if (!padZoneNodes.has(p)) padZoneNodes.set(p, []);
                padZoneNodes.get(p).push({ key: pVert, layer: pLayer });
              }
            }
          }
        }
      }
      const viaEdgesForStitch=[];
      for(const {position,positionKey,from,to,drillMm,sizeMm,viaId} of vias){
        const contacts=[];
        const viaZoneByLayer=new Map();
        for(let n=from;n<=to;n++){
          const layer=copperOrder[n], key=vertex(layer,position);
          const layerZones = zoneIndicesByLayer.get(layer);
          let inZone = false;
          if (layerZones && remainingZoneVertexOps > 0) {
            for (const zi of layerZones) {
              if (zoneContacts[zi].length >= zoneContactLimit && inZone) continue;
              if (pointInZonePoly(position, zonePolys[zi])) {
                inZone = true;
                if (!viaZoneByLayer.has(layer)) viaZoneByLayer.set(layer, zi);
                if (zoneContacts[zi].length < zoneContactLimit) {
                  zoneContacts[zi].push({ key, at: position, widthMm: sizeMm || 0.6 });
                }
              }
            }
          }
          if(viaContacts.get(positionKey).has(layer)||trackLocations.has(key)||attachedViaContacts.has(key)||inZone)contacts.push(n);
        }
        for(let j=1;j<contacts.length;j++){
          const a=contacts[j-1],b=contacts[j],fromLayer=copperOrder[a],toLayer=copperOrder[b];
          const via={id:viaId,start:a,end:b,fromLayer,toLayer,drillMm,sizeMm,at:position};
          const revVia={...via,fromLayer:toLayer,toLayer:fromLayer};
          const edge={via,cost:0.001};
          const x=vertex(fromLayer,position),y=vertex(toLayer,position);
          const key=JSON.stringify([x,y]);
          const overlapping=viaTrust.get(key);
          if(overlapping)throw new Error("Overlapping saved via barrels make the routed path ambiguous.");
          viaTrust.set(key,viaId);
          connect(x,y,edge,{...edge,via:revVia});
          viaEdgesForStitch.push({via,revVia,fromLayer,toLayer,at:position,
            fromZone:viaZoneByLayer.has(fromLayer)?viaZoneByLayer.get(fromLayer):-1,
            toZone:viaZoneByLayer.has(toLayer)?viaZoneByLayer.get(toLayer):-1});
        }
      }
      // Cluster parallel stitching vias bridging the same layer pair (within 4.5 mm or same zone pair)
      // so DC resistance computes the parallel equivalent R_eq = (sum 1/R_k)^-1.
      if(viaEdgesForStitch.length>1){
        const byPair=new Map();
        for(const item of viaEdgesForStitch){
          const pk=item.fromLayer<item.toLayer?item.fromLayer+"|"+item.toLayer:item.toLayer+"|"+item.fromLayer;
          if(!byPair.has(pk))byPair.set(pk,[]);
          byPair.get(pk).push(item);
        }
        for(const group of byPair.values()){
          if(group.length<2)continue;
          const visited=new Uint8Array(group.length);
          for(let i=0;i<group.length;i++){
            if(visited[i])continue;
            const cluster=[];
            const stack=[i];visited[i]=1;
            while(stack.length){
              const cur=stack.pop();
              cluster.push(group[cur]);
              const a=group[cur];
              for(let k=0;k<group.length;k++){
                if(visited[k])continue;
                const b=group[k];
                const sameZones=a.fromZone>=0&&a.toZone>=0&&a.fromZone===b.fromZone&&a.toZone===b.toZone;
                const near=Math.hypot(a.at[0]-b.at[0],a.at[1]-b.at[1])<=4.5;
                if(sameZones||near){visited[k]=1;stack.push(k);}
              }
            }
            if(cluster.length>1){
              const stitchVias=cluster.map(c=>({id:c.via.id,at:c.via.at,drillMm:c.via.drillMm,sizeMm:c.via.sizeMm}));
              for(const c of cluster){
                c.via.stitchVias=stitchVias;c.via.stitchCount=cluster.length;
                c.revVia.stitchVias=stitchVias;c.revVia.stitchCount=cluster.length;
              }
            }
          }
        }
      }
      // Connect filled zones to pads, vias, and track endpoints lying inside them
      // so zone-only and mixed trace+via+zone nets route and compute resistance seamlessly.
      if (zonePolys.length) {
        for (const [key, info] of trackLocations) {
          if (remainingZoneVertexOps <= 0) break;
          const layerZones = zoneIndicesByLayer.get(info.layer);
          if (!layerZones) continue;
          for (const zi of layerZones) {
            if (zoneContacts[zi].length >= zoneContactLimit) continue;
            if (pointInZonePoly(info.point, zonePolys[zi])) {
              zoneContacts[zi].push({ key, at: info.point, widthMm: 0.35 });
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
          const limit = Math.min(unique.length, zoneContactLimit);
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
        const radius=Math.min(7,Math.hypot(p.padWidth||0,p.padHeight||0)/2+0.05);
        const attached=new Map();
        const pLayers=padCopperLayers(p);
        for(const pLayer of pLayers){
          const center=vertex(pLayer,[x,y]);
          if(graph.has(center))attached.set(center,pLayer);
        }
        for(const zk of padZoneNodes.get(p)||[])attached.set(zk.key,zk.layer);
        if(radius>0){
          const shape={...p,width:Number.MIN_VALUE};
          for(const pLayer of pLayers){
            if(!trackLayers.has(pLayer))continue;
            for(let col=Math.floor(x-radius);col<=Math.floor(x+radius);col++)for(let row=Math.floor(y-radius);row<=Math.floor(y+radius);row++){
              for(const key of cells.get(cellKey(pLayer,col,row))||[]){
                const [tx,ty]=trackLocations.get(key).point;
                if((hit&&hit(shape,{x:tx,y:ty},0.015))||Math.hypot(tx-x,ty-y)<=radius)attached.set(key,pLayer);
              }
            }
          }
        }
        if(!attached.size)continue;
        if(!pads.has(padId))pads.set(padId,{id:padId,uuid,ownerUuid,reference,number,label:reference?reference+"."+number:"Pad "+number,at:[x,y]});
        for(const [key,cLayer] of attached)if(!graph.get(padKey)?.some(edge=>edge.to===key))connect(padKey,key,{cost:1e-12,contactLayer:cLayer});
      }
      const bound={graph,pads,latest:null};
      compiled.set(id,bound);return bound;
    }
    function route(id,endpoints,steps,preferredRefs){
      const {graph,pads}=compile(id);
      const {start,end}=endpoints||{};
      if(start&&!pads.has(start)||end&&!pads.has(end)) throw new Error("Pick a routed pad on the selected net.");
      if(start&&start===end)throw new Error("Start and end pads must differ.");
      if(pads.size<2&&(start||end))throw new Error("This net has fewer than two connected routed pads.");
      const compiledNet=compiled.get(id);
      const key=JSON.stringify([start,end,preferredRefs,steps.map(row=>row.lengthMm)]);
      if(compiledNet.latest?.key===key)return compiledNet.latest.route;
      // Different stackup options can change the physical length of via edges.
      for(const edges of graph.values())for(const edge of edges)if(edge.via){
        const span=steps.slice(edge.via.start,edge.via.end);
        edge.cost=span.every(row=>mmLength(row.lengthMm))?span.reduce((n,row)=>n+row.lengthMm,0):
          (stack.boardThicknessMm??1.6)*span.length/Math.max(1,stack.layers.length-1);
      }
      function singleChainRoute(){
        // Recover a clean non-branching trace+via chain when <2 pads attached (e.g. missing/unmatched end pad),
        // while refusing branched or disconnected nets so ambiguous paths are never fabricated.
        const copperNodes=[];
        for(const [k,edges] of graph){
          if(k.startsWith("pad:"))continue;
          const cEdges=edges.filter(e=>!e.to.startsWith("pad:"));
          if(cEdges.length>2)return null;
          copperNodes.push([k,cEdges]);
        }
        if(copperNodes.length<2)return null;
        const ends=copperNodes.filter(([,cEdges])=>cEdges.length===1);
        if(ends.length!==2)return null;
        const adj=new Map(copperNodes);
        const edges=[];let cur=ends[0][0],prev=null,dist=0;
        const seen=new Set([cur]);
        while(true){
          const next=(adj.get(cur)||[]).find(e=>e.to!==prev);
          if(!next)break;
          if(seen.has(next.to))return null;
          edges.push(next);dist+=next.cost||0;
          prev=cur;cur=next.to;seen.add(cur);
        }
        if(seen.size!==copperNodes.length||!edges.some(e=>e.track||e.zone))return null;
        return {startPad:null,endPad:null,edges,distance:dist,routeSelection:"chain"};
      }
      let result=null;
      if(pads.size>=2){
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
          const budget={remaining:400000};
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
        result=longest(starts.length?starts:ordered,ends.length?ends:ordered);
        if(!result&&(preferStart||preferEnd)){
          result=longest(start?starts:ordered,end?ends:ordered);
        }
      }
      if(!result&&pads.size>=1&&!start&&!end)result=singleChainRoute();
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
  // Also computes Goldfarb-Pucel / Bogatin via barrel L, C, Z_via, AC R, and stub resonance.
  function viaSections(route,steps,platingMm,frequencyHz=null) {
    const groups=new Map();
    const totalBoardLenMm=steps?.length&&steps.every(row=>row.lengthMm!==null)
      ?steps.reduce((sum,row)=>sum+row.lengthMm,0):null;
    const avgEr=(()=>{
      let erSum=0,lenSum=0;
      for(const row of steps||[]){
        if(positive(row.lengthMm)&&positive(row.delayPs)){
          const n=(row.delayPs*c)/(row.lengthMm*1e9);
          if(Number.isFinite(n)&&n>=1){erSum+=n*n*row.lengthMm;lenSum+=row.lengthMm;}
        }
      }
      return lenSum>0?erSum/lenSum:4.2;
    })();
    for(const {via} of route?.edges||[]){
      if(!via)continue;
      const span=steps.slice(via.start,via.end);
      const lengthMm=span.every(row=>row.lengthMm!==null)?span.reduce((sum,row)=>sum+row.lengthMm,0):null;
      const delayPs=span.every(row=>row.delayPs!==null)?span.reduce((sum,row)=>sum+row.delayPs,0):null;
      const stitch=Array.isArray(via.stitchVias)&&via.stitchVias.length>1?via.stitchVias:null;
      let area=positive(via.drillMm)&&positive(platingMm)?Math.PI*platingMm*(via.drillMm+platingMm):null;
      if(stitch&&positive(platingMm)){
        let totalArea=0,valid=true;
        for(const sv of stitch){
          const d=positive(sv.drillMm)?sv.drillMm:via.drillMm;
          if(!positive(d)){valid=false;break;}
          totalArea+=Math.PI*platingMm*(d+platingMm);
        }
        if(valid&&totalArea>0)area=totalArea;
      }
      const existing=groups.get(via.id);
      if(existing){
        existing.toLayer=via.toLayer;
        existing.lengthMm=existing.lengthMm===null||lengthMm===null?null:existing.lengthMm+lengthMm;
        existing.delayPs=existing.delayPs===null||delayPs===null?null:existing.delayPs+delayPs;
      }else{
        groups.set(via.id,{id:via.id,fromLayer:via.fromLayer,toLayer:via.toLayer,lengthMm,delayPs,
          drillMm:positive(via.drillMm)?via.drillMm:null,
          padMm:positive(via.sizeMm)?via.sizeMm:(positive(via.drillMm)?via.drillMm+0.3:null),
          platingMm,crossSectionMm2:area,
          stitchCount:stitch?stitch.length:1,
          spanSource:lengthMm===null?null:span[0]?.spanSource});
      }
    }
    return [...groups.values()].map(via=>{
      const resistanceOhm=via.lengthMm!==null&&via.crossSectionMm2!==null
        ?copperResistivityOhmMm*via.lengthMm/via.crossSectionMm2:null;
      const nStitch=Math.max(1,via.stitchCount||1);
      // Parallel stitching via mutual-inductance derating (N_eff = 1 + 0.72*(N-1))
      const nEff=1+0.72*(nStitch-1);
      let inductanceNh=null,capacitancePf=null,impedanceOhm=null,acResistanceOhm=null,stubMm=null,stubResonanceGhz=null;
      if(positive(via.lengthMm)&&positive(via.drillMm)){
        const dEff=via.drillMm+2*(positive(via.platingMm)?via.platingMm:0.025);
        // Goldfarb & Pucel / Bogatin barrel self-inductance (nH)
        const lSingle=0.2*via.lengthMm*(Math.log(Math.max(1.2,(4*via.lengthMm)/dEff))+1);
        inductanceNh=lSingle/nEff;
        const pad=positive(via.padMm)?via.padMm:via.drillMm+0.3;
        const antipad=Math.max(pad*1.65,pad+0.45);
        // Bogatin / IPC-2141 coaxial barrel-to-plane capacitance (pF)
        capacitancePf=nStitch*(0.0555*avgEr*via.lengthMm*pad)/Math.max(0.1,antipad-pad);
        if(positive(inductanceNh)&&positive(capacitancePf)){
          impedanceOhm=Math.sqrt((1000*inductanceNh)/capacitancePf);
        }
        if(positive(resistanceOhm)&&positive(frequencyHz)&&positive(via.platingMm)){
          acResistanceOhm=resistanceOhm*slabSkinFactor(frequencyHz,via.platingMm,1);
        }
        if(positive(totalBoardLenMm)){
          const rem=Math.max(0,totalBoardLenMm-via.lengthMm);
          stubMm=rem>0.02?rem:0;
          if(stubMm>0.05){
            stubResonanceGhz=c/(4*stubMm*1e6*Math.sqrt(avgEr));
          }
        }
      }
      return {...via,resistanceOhm,acResistanceOhm,inductanceNh,capacitancePf,impedanceOhm,stubMm,stubResonanceGhz};
    });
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
        const viasToRecord=Array.isArray(edge.via.stitchVias)&&edge.via.stitchVias.length>1?edge.via.stitchVias:[edge.via];
        for(const v of viasToRecord){
          if(Array.isArray(v.at)&&v.at.every(Number.isFinite)){
            resistanceVias.push({
              at:v.at,drillMm:v.drillMm||edge.via.drillMm||0.3,sizeMm:v.sizeMm||edge.via.sizeMm||((v.drillMm||0.3)*2),
              fromLayer:edge.via.fromLayer,toLayer:edge.via.toLayer,
              stitchCount:viasToRecord.length,
              cumulativeStartOhm:startOhm,cumulativeEndOhm:cumulative,resistanceOhm:viaR
            });
          }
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
          // WayriCAD RLC complex hyperbolic slab skin-diffusion factor (1 face microstrip, 2 faces stripline).
          const rDc = section.resistanceOhm || 0;
          const excitedFaces = section.geometry?.topology === "symmetric-stripline" || section.geometry?.topology === "asymmetric-stripline" ? 2 : 1;
          section.acResistanceOhm = rDc * slabSkinFactor(frequencyHz, thicknessMm, excitedFaces);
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
    const vias=viaSections(routedPath,steps,platingMm,frequencyHz);
    const viaLengthMm=routedPath?sumKnown(vias,"lengthMm"):null;
    const viaDelayPs=sumKnown(vias,"delayPs");
    const viaResistanceOhm=routedPath?sumKnown(vias,"resistanceOhm"):null;
    const viaInductanceNh=vias.length?sumKnown(vias,"inductanceNh"):0;
    const viaCapacitancePf=vias.length?sumKnown(vias,"capacitancePf"):0;
    const trackDelayPs=simpleRoute?sumKnown(rows,"delayPs"):null;
    const traceResistanceOhm=simpleRoute?(rows.length?sumKnown(rows,"resistanceOhm"):0):null;
    const delayPs=trackDelayPs===null||viaDelayPs===null?null:trackDelayPs+viaDelayPs;
    const seriesResistance=traceResistanceOhm===null||routedPath&&viaResistanceOhm===null?null:traceResistanceOhm+(viaResistanceOhm??0)+zoneResistanceOhm;
    const totalPathLengthMm=lengthMm+zoneLengthMm;
    const profile=positive(seriesResistance)&&!invalidTracks
      ?resistanceProfile(routedPath?.edges||orderedTraceEdges(traceGeometry,endpoints[0]?.[0]),
        traceGeometry,sections,steps,platingMm,totalPathLengthMm,copperByLayer,assumedCopperMm):{};
    const traceInductanceNh = simpleRoute ? sumKnown(rows, "inductanceNh") : null;
    const traceCapacitancePf = simpleRoute ? sumKnown(rows, "capacitancePf") : null;
    const totalInductanceNh = traceInductanceNh !== null ? traceInductanceNh + (viaInductanceNh ?? 0) : null;
    const totalCapacitancePf = traceCapacitancePf !== null ? traceCapacitancePf + (viaCapacitancePf ?? 0) : null;
    const totalLossDb = simpleRoute ? sumKnown(rows, "totalLossDb") : null;
    // Length-weighted effective Z0 across valid trace sections so short BGA fanout neckdowns
    // do not obscure or falsely fail the dominant route impedance.
    let zWeightedNum = 0, zWeightedDen = 0, dominantSection = null, minImpedanceOhm = Infinity, maxImpedanceOhm = -Infinity;
    for (const r of rows) {
      if (positive(r.impedanceOhm) && positive(r.lengthMm)) {
        zWeightedNum += r.impedanceOhm * r.lengthMm;
        zWeightedDen += r.lengthMm;
        if (r.impedanceOhm < minImpedanceOhm) minImpedanceOhm = r.impedanceOhm;
        if (r.impedanceOhm > maxImpedanceOhm) maxImpedanceOhm = r.impedanceOhm;
        if (!dominantSection || r.lengthMm > dominantSection.lengthMm) dominantSection = r;
      }
    }
    const effectiveImpedanceOhm = zWeightedDen > 0 ? zWeightedNum / zWeightedDen : null;
    const dominantImpedanceOhm = dominantSection?.impedanceOhm ?? null;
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
      viaInductanceNh: vias.length ? viaInductanceNh : null,
      viaCapacitancePf: vias.length ? viaCapacitancePf : null,
      effectiveImpedanceOhm, dominantImpedanceOhm,
      minImpedanceOhm: Number.isFinite(minImpedanceOhm) ? minImpedanceOhm : null,
      maxImpedanceOhm: Number.isFinite(maxImpedanceOhm) ? maxImpedanceOhm : null,
      totalInductanceNh, totalCapacitancePf, totalLossDb, bottleneckCurrentA10C, analytics,
      startPad:routedPath?.startPad??null,endPad:routedPath?.endPad??null,routeSelection:routedPath?.routeSelection??null,
      net: net.name, id: net.id, lengthMm: invalidTracks ? null : totalPathLengthMm+(viaLengthMm??0),
      traceLengthMm:invalidTracks?null:lengthMm,
      delayPs, phaseDeg: phase(delayPs, frequencyHz), tracks, invalidTracks,
      viaCount: routedPath?vias.length:viaCount, routedZone, simpleRoute, sections: rows,
      scope: routedPath?(routedPath.startPad&&routedPath.endPad?"pad-to-pad":"routed chain"):ids?"selected tracks":"total routed copper"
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
    const longest=segments=>segments.slice().sort((a,b)=>b.length-a.length).slice(0,220);
    const candidates=[],longestSecond=longest(second);
    const maxGap=Math.max(10*width,6*height);
    for(const a of longest(first)){
      const dx=(a.end[0]-a.start[0])/a.length,dy=(a.end[1]-a.start[1])/a.length;
      let best=null;
      for(const b of longestSecond){
        const project=([x,y])=>[(x-a.start[0])*dx+(y-a.start[1])*dy,(y-a.start[1])*dx-(x-a.start[0])*dy];
        const [[left,s1],[right,s2]]=[project(b.start),project(b.end)].sort((a,b)=>a[0]-b[0]);
        const length=Math.min(right,a.length)-Math.max(left,0);
        const effWidth=(a.widthMm+b.widthMm)*0.5;
        const gap=Math.abs((s1+s2)/2)-effWidth;
        if(length<Math.min(a.length,b.length)*0.22||Math.abs(s1-s2)>0.04||!positive(gap)||gap>maxGap)continue;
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
    const peerByLayer=new Map();
    for(const row of b.sections){
      if(!peerByLayer.has(row.layer))peerByLayer.set(row.layer,[]);
      peerByLayer.get(row.layer).push(row);
    }
    for(const row of a.sections){
      const geometry=row.geometry;
      if(!geometry||!positive(row.impedanceOhm)||!positive(row.widthMm))continue;
      const layerPeers=peerByLayer.get(row.layer)||[];
      const widthTol=Math.max(0.01,row.widthMm*0.12);
      const peer=layerPeers.find(p=>Math.abs((p.widthMm||0)-row.widthMm)<=1e-6)
        || layerPeers.slice().sort((x,y)=>Math.abs((x.widthMm||0)-row.widthMm)-Math.abs((y.widthMm||0)-row.widthMm))
          .find(p=>positive(p.widthMm)&&Math.abs(p.widthMm-row.widthMm)<=widthTol);
      if(!peer)continue;
      const effWidth=(row.widthMm+peer.widthMm)*0.5;
      const local=(route,w)=>route.straightSegments.filter(item=>item.layer===row.layer&&Math.abs((item.widthMm||0)-w)<=widthTol);
      const left=local(first,row.widthMm),right=local(second,peer.widthMm);
      const exact=left.length===1&&right.length===1?parallelGap(left[0],right[0]):null;
      const sample=exact===null&&left.length&&right.length?routedGap(left,right,effWidth,geometry.heightMm):null;
      const gapMm=pairGapMm??exact??sample;
      if(gapMm===null)continue;
      const microstrip=geometry.topology==="microstrip";
      const maskGapFactor=microstrip&&geometry.mask&&positive(geometry.mask.thicknessMm)&&geometry.mask.er>1
        ? 1+0.25*((geometry.mask.er-1)/Math.max(1,geometry.er))*(1-Math.exp(-1.55*(geometry.mask.thicknessMm+geometry.copperMm)/Math.max(gapMm,geometry.heightMm*0.25)))
        : 1;
      const diffResult=differentialPair(effWidth,gapMm,geometry);
      const differentialOhm=microstrip
        ? 2*row.impedanceOhm*(1-Math.min(0.75,0.48*Math.exp(-0.96*gapMm/geometry.heightMm)*maskGapFactor))
        : (diffResult?.differentialOhm??null);
      if(!positive(differentialOhm))continue;
      const sectionLen=Math.min(row.lengthMm||0,peer.lengthMm||0);
      sections.push({layer:row.layer,widthMm:effWidth,gapMm,differentialOhm,lengthMm:sectionLen,
        oddModeOhm:diffResult?.oddModeOhm??null,evenModeOhm:diffResult?.evenModeOhm??null,
        couplingFactor:diffResult?.couplingFactor??null,
        gapSource:pairGapMm!==null?"supplied":exact!==null?(selected?"selected parallel segments":"parallel routed segments"):"measured parallel sections",
        model:microstrip?"Edge-coupled microstrip approximation":"Finite-thickness edge-coupled stripline"});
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
    const refs=path=>path?.startPad&&path?.endPad?[path.startPad.reference,path.endPad.reference]:null;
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
      const validLengths = primary.invalidTracks === 0 && secondary.invalidTracks === 0;
      const fullLengths = simple && [primary,secondary].every(path=>!path.viaCount||path.viaLengthMm!==null);
      const skewPs = primary.delayPs === null || secondary.delayPs === null ? null : primary.delayPs - secondary.delayPs;
      const sections = pairSections(firstRoute,secondRoute,pairGapMm,Boolean(firstIds||secondIds));
      const uniform = sections.length===1&&primary.sections.length===1&&secondary.sections.length===1?sections[0]:null;
      let effDiffNum = 0, effDiffDen = 0, effGapNum = 0;
      for (const s of sections) {
        const w = positive(s.lengthMm) ? s.lengthMm : 1;
        if (positive(s.differentialOhm)) { effDiffNum += s.differentialOhm * w; effDiffDen += w; }
        if (positive(s.gapMm)) effGapNum += s.gapMm * w;
      }
      const effectiveDifferentialOhm = effDiffDen > 0 ? effDiffNum / effDiffDen : null;
      const effectiveGapMm = effDiffDen > 0 && effGapNum > 0 ? effGapNum / effDiffDen : pairGapMm;
      const originalEnds=refs(firstPath), otherEnds=refs(secondPath);
      const endpointMatch=originalEnds?.every(Boolean)&&otherEnds?.every(Boolean)?
        originalEnds.slice().sort().join("\0")===otherEnds.slice().sort().join("\0"):null;
      const skewMm = fullLengths ? primary.lengthMm - secondary.lengthMm
        : (validLengths && Number.isFinite(primary.traceLengthMm) && Number.isFinite(secondary.traceLengthMm))
          ? primary.traceLengthMm - secondary.traceLengthMm : null;
      const meanLengthMm = fullLengths ? (primary.lengthMm + secondary.lengthMm) / 2
        : (validLengths && Number.isFinite(primary.traceLengthMm) && Number.isFinite(secondary.traceLengthMm))
          ? (primary.traceLengthMm + secondary.traceLengthMm) / 2 : null;
      pair = {
        skewMm,
        lengthBasis: fullLengths ? "full path" : "planar trace length only",
        skewPs, phaseSkewDeg: phase(skewPs, frequencyHz),
        differentialOhm: uniform?.differentialOhm ?? effectiveDifferentialOhm,
        gapMm: uniform?.gapMm ?? effectiveGapMm,
        gapSource: uniform?.gapSource ?? (sections[0]?.gapSource ?? null),
        model: uniform?.model ?? (sections[0]?.model ?? null),
        sections, endpointMatch,
        meanLengthMm,
        meanDelayPs: skewPs===null?null:(primary.delayPs+secondary.delayPs)/2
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

  function resistanceSurfaces(route,options={}){
    const steps=route?.resistanceProfile;
    if(!Array.isArray(steps)||steps.length>maxProfileSteps||!positive(route.resistanceOhm))return [];
    const fastPreview=Boolean(options&&options.fastPreview);
    route._zoneFields=[];
    const fieldMode=route.fieldMode||(positive(route.dropCurrentA)?'drop':'resistance');
    const dropCurrentA=positive(route.dropCurrentA)?route.dropCurrentA:1;
    const copperMmByLayer=new Map((route.sections||[]).map(s=>[s.layer,positive(s.copperThicknessMm)?s.copperThicknessMm:0.035]));
    const unit=fieldMode==='drop'?'mV':fieldMode==='current-density'?'A/mm²':fieldMode==='power-loss'?'mW/mm':fieldMode==='bottleneck'?(positive(route.dropCurrentA)?'mV/mm':'mΩ/mm'):'Ω';
    const stepMetric=(step,atStart=false)=>{
      const startOhm=Number.isFinite(step.cumulativeStartOhm)?step.cumulativeStartOhm:Math.max(0,step.cumulativeOhm-step.stepResistanceOhm);
      const ohm=atStart?startOhm:step.cumulativeOhm;
      if(fieldMode==='drop')return ohm*dropCurrentA*1000;
      if(fieldMode==='current-density'){
        const tMm=copperMmByLayer.get(step.layer)||0.035;
        return dropCurrentA/Math.max(1e-6,(step.widthMm||0.2)*tMm);
      }
      if(fieldMode==='power-loss'){
        const [x,y]=step.start,[X,Y]=step.end,len=Math.max(1e-4,Math.hypot(X-x,Y-y));
        return dropCurrentA*dropCurrentA*(step.stepResistanceOhm/len)*1000;
      }
      if(fieldMode==='bottleneck'){
        const [x,y]=step.start,[X,Y]=step.end,len=Math.max(1e-4,Math.hypot(X-x,Y-y));
        const rPerMm=step.stepResistanceOhm/len;
        return (positive(route.dropCurrentA)?dropCurrentA:1)*rPerMm*1000;
      }
      return ohm;
    };
    let maxVal=fieldMode==='drop'?route.resistanceOhm*dropCurrentA*1000:fieldMode==='resistance'?route.resistanceOhm:0;
    if(fieldMode==='current-density'||fieldMode==='power-loss'||fieldMode==='bottleneck'){
      for(const step of steps){if(!step.isZone)maxVal=Math.max(maxVal,stepMetric(step,false));}
      if(fieldMode==='bottleneck'){
        for(const via of route.resistanceVias||[]){
          const viaSpan=Math.max(0.25,via.sizeMm||via.drillMm*2||0.5);
          const vMetric=(positive(route.dropCurrentA)?dropCurrentA:1)*((via.resistanceOhm||0)/viaSpan)*1000;
          if(Number.isFinite(vMetric))maxVal=Math.max(maxVal,vMetric);
        }
      }
      if(!(maxVal>0))maxVal=1;
    }
    const layers=new Map(),range=[0,maxVal];
    // High-definition 256-entry perceptually uniform OKLab color LUT
    // (deep indigo -> azure -> cyan -> emerald -> gold -> amber -> crimson).
    const oklabStops=[[22,52,168],[26,128,224],[22,198,202],[112,222,118],[246,214,68],[244,128,42],[216,36,48]];
    const srgbToLin=c=>{const v=c/255;return v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4);};
    const linToSrgb=v=>Math.round(255*Math.max(0,Math.min(1,v<=0.0031308?12.92*v:1.055*Math.pow(Math.max(0,v),1/2.4)-0.055)));
    const labAnchors=oklabStops.map(([r8,g8,b8])=>{
      const r=srgbToLin(r8),g=srgbToLin(g8),b=srgbToLin(b8);
      const l=Math.cbrt(0.4122214708*r+0.5363325363*g+0.0514459929*b);
      const m=Math.cbrt(0.2119034982*r+0.6806995451*g+0.1073969566*b);
      const s=Math.cbrt(0.0883024619*r+0.2817188376*g+0.6299787005*b);
      return [0.2104542553*l+0.793617785*m-0.0040720468*s,1.9779984951*l-2.428592205*m+0.4505937099*s,0.0259040371*l+0.7827717662*m-0.808675766*s];
    });
    const lut=new Uint8Array(256*3);
    for(let i=0;i<256;i++){
      const q=(i/255)*(labAnchors.length-1),idx=Math.min(labAnchors.length-2,Math.floor(q)),t=q-idx;
      const a0=labAnchors[idx],a1=labAnchors[idx+1];
      const L=a0[0]+(a1[0]-a0[0])*t,A=a0[1]+(a1[1]-a0[1])*t,B=a0[2]+(a1[2]-a0[2])*t;
      const l=Math.pow(L+0.3963377774*A+0.2158037573*B,3);
      const m=Math.pow(L-0.1055613458*A-0.0638541728*B,3);
      const s=Math.pow(L-0.0894841775*A-1.291485548*B,3);
      lut[i*3]=linToSrgb(4.0767416621*l-3.3077115913*m+0.2309699292*s);
      lut[i*3+1]=linToSrgb(-1.2684380046*l+2.6097574011*m-0.3413193965*s);
      lut[i*3+2]=linToSrgb(-0.0041960863*l-0.7034186147*m+1.707614701*s);
    }
    const color=f=>{
      const idx=Math.max(0,Math.min(255,Math.round(Math.max(0,Math.min(1,f))*255)))*3;
      return [lut[idx],lut[idx+1],lut[idx+2]];
    };
    const ensureLayer=layer=>{
      if(!layers.has(layer))layers.set(layer,{
        layer,range,points:[],triangles:[],values:[],colors:[],nodal:true,unit,
        zoneFields:[],currentArrows:[],zoneTriangleStart:null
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
    // Coalesce collinear same-layer, same-width steps into straight runs so GPU
    // Gouraud interpolation produces an identical gradient with ~100x fewer triangles.
    const runs=[];
    for(const step of steps){
      if(step.isZone)continue;
      const [x,y]=step.start,[X,Y]=step.end,dx=X-x,dy=Y-y,length=Math.hypot(dx,dy);
      if(!positive(length))continue;
      const ux=dx/length,uy=dy/length;
      const v0=stepMetric(step,true),v1=stepMetric(step,false);
      const prev=runs.length?runs[runs.length-1]:null;
      if(prev&&prev.layer===step.layer&&Math.abs(prev.widthMm-step.widthMm)<1e-6&&
         Math.abs(prev.X-x)<1e-4&&Math.abs(prev.Y-y)<1e-4&&
         (prev.ux*ux+prev.uy*uy)>0.99999&&
         Math.abs(prev.v1-v0)<1e-6*Math.max(1,maxVal)){
        prev.X=X;prev.Y=Y;prev.v1=v1;
      }else{
        runs.push({layer:step.layer,widthMm:step.widthMm,x,y,X,Y,ux,uy,v0,v1});
      }
    }
    const joined=new Set();
    for(const run of runs){
      const {layer,widthMm,x,y,X,Y,v0,v1}=run;
      const dx=X-x,dy=Y-y,length=Math.hypot(dx,dy);
      if(!positive(length))continue;
      const surface=ensureLayer(layer),index=surface.points.length;
      const halfW=widthMm/2,scale=halfW/length,nx=-dy*scale,ny=dx*scale;
      const c0=color(v0/maxVal),c1=color(v1/maxVal);
      surface.points.push([x+nx,y+ny,0],[x-nx,y-ny,0],[X-nx,Y-ny,0],[X+nx,Y+ny,0]);
      surface.values.push(v0,v0,v1,v1);
      surface.colors.push(c0,c0,c1,c1);
      surface.triangles.push([index,index+1,index+2],[index,index+2,index+3]);
      // Round corner/endpoint joins eliminate V-notches on diagonal bends.
      const k0=`${layer}:${Math.round(x*1e3)}:${Math.round(y*1e3)}`;
      if(!joined.has(k0)){joined.add(k0);addDisk(surface,x,y,halfW,v0,c0,10);}
      const k1=`${layer}:${Math.round(X*1e3)}:${Math.round(Y*1e3)}`;
      if(!joined.has(k1)){joined.add(k1);addDisk(surface,X,Y,halfW,v1,c1,10);}
      // Emit crisp tiny current-direction arrows along traces in current-density mode
      if(fieldMode==='current-density'&&!route.siMode&&length>0.35){
        const arrowStep=Math.max(1.2,Math.min(4.0,widthMm*4.5));
        const count=Math.max(1,Math.min(14,Math.floor(length/arrowStep)));
        const strength=Math.max(0.25,Math.min(1,((v0+v1)*0.5)/maxVal));
        const ux=dx/length,uy=dy/length;
        for(let a=0;a<count;a++){
          const f=(a+0.5)/count;
          surface.currentArrows.push({
            x:x+dx*f,y:y+dy*f,ux,uy,strength,
            sizeMm:Math.max(0.18,Math.min(0.65,widthMm*0.75)),
            kind:'trace'
          });
        }
      }
    }
    const viaScale=fieldMode==='drop'?dropCurrentA*1000:1;
    for(const via of route.resistanceVias||[]){
      const [vx,vy]=via.at||[];
      if(!Number.isFinite(vx)||!Number.isFinite(vy))continue;
      const radius=(via.sizeMm||via.drillMm*2||0.6)/2;
      for(const [layer,ohm] of [[via.fromLayer,via.cumulativeStartOhm],[via.toLayer,via.cumulativeEndOhm]]){
        if(!layer)continue;
        let val=(fieldMode==='resistance'||fieldMode==='drop')?ohm*viaScale:maxVal*0.5;
        if(fieldMode==='bottleneck'){
          const viaSpan=Math.max(0.25,via.sizeMm||via.drillMm*2||0.5);
          val=(positive(route.dropCurrentA)?dropCurrentA:1)*((via.resistanceOhm||0)/viaSpan)*1000;
        }
        addDisk(ensureLayer(layer),vx,vy,radius,val,color(val/maxVal),14);
      }
    }
    // 2D Harmonic Laplace solver (∇²V = 0) on exact copper zone polygons.
    // Produces:
    //  1. High-resolution bilinearly upsampled OKLab RGBA texture (for artifact-free
    //     per-pixel GPU rendering in 3D and SVG-clipped rendering in 2D).
    //  2. Spatially varying current density |J| = |∇V| and vector field (Jx, Jy)
    //     for tiny directional flow arrows when fieldMode === 'current-density'.
    //  3. Clean interior-grid fallback triangulation tagged with zoneTriangleStart
    //     so legacy triangle-based consumers & tests still receive valid geometry.
    const rasterizePolyScanline=(pts,cols,rows,minX,minY,dx,dy)=>{
      const mask=new Uint8Array(cols*rows);
      const n=pts.length;
      const xs=[];
      for(let r=0;r<rows;r++){
        const py=minY+(r+0.5)*dy;
        xs.length=0;
        for(let i=0,j=n-1;i<n;j=i++){
          const x1=pts[j][0],y1=pts[j][1],x2=pts[i][0],y2=pts[i][1];
          if((y1>py)!==(y2>py)){
            xs.push(x1+(py-y1)*(x2-x1)/(y2-y1));
          }
        }
        if(xs.length<2)continue;
        xs.sort((a,b)=>a-b);
        for(let k=0;k+1<xs.length;k+=2){
          const c0=Math.max(0,Math.floor((xs[k]-minX)/dx));
          const c1=Math.min(cols-1,Math.floor((xs[k+1]-minX)/dx));
          const rowOff=r*cols;
          for(let c=c0;c<=c1;c++)mask[rowOff+c]=1;
        }
      }
      return mask;
    };
    const solveZoneHarmonic=(zp,minX,minY,maxX,maxY,sx,sy,ex,ey,zStart,zEnd)=>{
      const spanX=maxX-minX,spanY=maxY-minY;
      const aspect=spanX/Math.max(1e-6,spanY);
      const targetCells=fastPreview?900:5400,maxDim=fastPreview?40:96,minDim=fastPreview?16:24;
      let cols,rows;
      if(aspect>=1){
        cols=Math.max(minDim,Math.min(maxDim,Math.round(Math.sqrt(targetCells*aspect))));
        rows=Math.max(14,Math.min(maxDim,Math.round(cols/aspect)));
      }else{
        rows=Math.max(minDim,Math.min(maxDim,Math.round(Math.sqrt(targetCells/aspect))));
        cols=Math.max(14,Math.min(maxDim,Math.round(rows*aspect)));
      }
      const dx=spanX/cols,dy=spanY/rows;
      const mask=rasterizePolyScanline(zp.points,cols,rows,minX,minY,dx,dy);
      let activeCount=0;
      for(let i=0;i<mask.length;i++)if(mask[i])activeCount++;
      if(activeCount<4)return null;
      const nearestActive=(wx,wy)=>{
        const tc=Math.max(0,Math.min(cols-1,Math.floor((wx-minX)/dx)));
        const tr=Math.max(0,Math.min(rows-1,Math.floor((wy-minY)/dy)));
        if(mask[tr*cols+tc])return tr*cols+tc;
        let bestIdx=-1,bestD=Infinity;
        for(let r=0;r<rows;r++){
          const rowOff=r*cols;
          for(let c=0;c<cols;c++){
            if(!mask[rowOff+c])continue;
            const d=(c-tc)*(c-tc)+(r-tr)*(r-tr);
            if(d<bestD){bestD=d;bestIdx=rowOff+c;}
          }
        }
        return bestIdx;
      };
      const sIdx=nearestActive(sx,sy),eIdx=nearestActive(ex,ey);
      if(sIdx<0||eIdx<0)return null;
      const sc=sIdx%cols,sr=(sIdx-sc)/cols,ec=eIdx%cols,er=(eIdx-ec)/cols;
      const adx=ex-sx,ady=ey-sy,alenSq=Math.max(1e-6,adx*adx+ady*ady);
      const V=new Float32Array(cols*rows);
      const fixed=new Uint8Array(cols*rows);
      // Warm-start V with linear projection so SOR converges rapidly
      for(let r=0;r<rows;r++){
        const py=minY+(r+0.5)*dy,rowOff=r*cols;
        for(let c=0;c<cols;c++){
          if(!mask[rowOff+c])continue;
          const px=minX+(c+0.5)*dx;
          V[rowOff+c]=Math.max(0,Math.min(1,((px-sx)*adx+(py-sy)*ady)/alenSq));
        }
      }
      // Small finite-radius Dirichlet contact pads (avoids 1-cell singularity)
      const padRad=Math.max(1.2,Math.min(3.0,Math.min(cols,rows)*0.035));
      const padRadSq=padRad*padRad;
      const markPad=(cc,cr,val,flag)=>{
        const r0=Math.max(0,Math.floor(cr-padRad)),r1=Math.min(rows-1,Math.ceil(cr+padRad));
        const c0=Math.max(0,Math.floor(cc-padRad)),c1=Math.min(cols-1,Math.ceil(cc+padRad));
        for(let r=r0;r<=r1;r++){
          for(let c=c0;c<=c1;c++){
            const idx=r*cols+c;
            if(!mask[idx])continue;
            if((c-cc)*(c-cc)+(r-cr)*(r-cr)<=padRadSq){fixed[idx]=flag;V[idx]=val;}
          }
        }
        fixed[cr*cols+cc]=flag;V[cr*cols+cc]=val;
      };
      markPad(sc,sr,0,1);
      markPad(ec,er,1,2);
      // Build compact list of free interior cells for fast SOR iteration
      const freeCells=[];
      for(let i=0;i<mask.length;i++)if(mask[i]&&!fixed[i])freeCells.push(i);
      const omega=1.72,iters=fastPreview?28:Math.min(110,Math.max(60,Math.round(Math.max(cols,rows)*1.25)));
      const invDx2=1/(dx*dx),invDy2=1/(dy*dy);
      for(let it=0;it<iters;it++){
        for(let k=0;k<freeCells.length;k++){
          const idx=freeCells[k];
          const c=idx%cols,r=(idx-c)/cols;
          let sum=0,wSum=0;
          if(c>0&&mask[idx-1]){sum+=V[idx-1]*invDx2;wSum+=invDx2;}
          if(c+1<cols&&mask[idx+1]){sum+=V[idx+1]*invDx2;wSum+=invDx2;}
          if(r>0&&mask[idx-cols]){sum+=V[idx-cols]*invDy2;wSum+=invDy2;}
          if(r+1<rows&&mask[idx+cols]){sum+=V[idx+cols]*invDy2;wSum+=invDy2;}
          if(wSum>0){
            const target=sum/wSum;
            V[idx]=V[idx]+omega*(target-V[idx]);
          }
        }
      }
      // Compute 2D current density vector field J = +∇V (conventional current flows from S(V=0) to L(V=1))
      const Jx=new Float32Array(cols*rows),Jy=new Float32Array(cols*rows),Jmag=new Float32Array(cols*rows);
      for(let r=0;r<rows;r++){
        const rowOff=r*cols;
        for(let c=0;c<cols;c++){
          const idx=rowOff+c;
          if(!mask[idx])continue;
          let gx=0,gy=0;
          const hasL=c>0&&mask[idx-1],hasR=c+1<cols&&mask[idx+1];
          if(hasL&&hasR)gx=(V[idx+1]-V[idx-1])/(2*dx);
          else if(hasR)gx=(V[idx+1]-V[idx])/dx;
          else if(hasL)gx=(V[idx]-V[idx-1])/dx;
          const hasU=r>0&&mask[idx-cols],hasD=r+1<rows&&mask[idx+cols];
          if(hasU&&hasD)gy=(V[idx+cols]-V[idx-cols])/(2*dy);
          else if(hasD)gy=(V[idx+cols]-V[idx])/dy;
          else if(hasU)gy=(V[idx]-V[idx-cols])/dy;
          Jx[idx]=gx;Jy[idx]=gy;Jmag[idx]=Math.hypot(gx,gy);
        }
      }
      // Two gentle masked 3x3 smoothing passes remove finite-difference edge staircasing
      const smoothMasked=arr=>{
        const tmp=new Float32Array(arr.length);
        for(let pass=0;pass<2;pass++){
          for(let r=0;r<rows;r++){
            const rowOff=r*cols;
            for(let c=0;c<cols;c++){
              const idx=rowOff+c;
              if(!mask[idx])continue;
              let s=arr[idx]*4,w=4;
              if(c>0&&mask[idx-1]){s+=arr[idx-1]*2;w+=2;}
              if(c+1<cols&&mask[idx+1]){s+=arr[idx+1]*2;w+=2;}
              if(r>0&&mask[idx-cols]){s+=arr[idx-cols]*2;w+=2;}
              if(r+1<rows&&mask[idx+cols]){s+=arr[idx+cols]*2;w+=2;}
              if(c>0&&r>0&&mask[idx-cols-1]){s+=arr[idx-cols-1];w+=1;}
              if(c+1<cols&&r>0&&mask[idx-cols+1]){s+=arr[idx-cols+1];w+=1;}
              if(c>0&&r+1<rows&&mask[idx+cols-1]){s+=arr[idx+cols-1];w+=1;}
              if(c+1<cols&&r+1<rows&&mask[idx+cols+1]){s+=arr[idx+cols+1];w+=1;}
              tmp[idx]=s/w;
            }
          }
          arr.set(tmp);
        }
      };
      smoothMasked(Jmag);
      smoothMasked(Jx);
      smoothMasked(Jy);
      // Percentile scale for current density so contact singularities don't crush contrast
      const nz=[];
      for(let i=0;i<mask.length;i++)if(mask[i]&&Jmag[i]>1e-9)nz.push(Jmag[i]);
      nz.sort((a,b)=>a-b);
      const jRef=nz.length?nz[Math.min(nz.length-1,Math.floor(nz.length*0.96))]:1;
      const scalar=new Float32Array(cols*rows);
      const rawStart=Math.max(0,Math.min(1,zStart/Math.max(1e-12,route.resistanceOhm)));
      const rawEnd=Math.max(0,Math.min(1,zEnd/Math.max(1e-12,route.resistanceOhm)));
      // When a wide copper plane carries a small fraction of total route resistance (e.g. fed by thin
      // lead-in traces), expand its visual ramp around its route midpoint so the least-resistance
      // voltage-drop gradient across the plane remains vivid instead of collapsing to one flat color.
      let fStart=rawStart,fEnd=rawEnd;
      if((fieldMode==='drop'||fieldMode==='resistance')&&(fEnd-fStart)<0.45){
        const mid=(fStart+fEnd)*0.5,halfSpan=0.38;
        fStart=Math.max(0.04,mid-halfSpan);
        fEnd=Math.min(0.96,mid+halfSpan);
        if(fEnd-fStart<0.62){
          if(fStart<=0.05)fEnd=Math.min(0.96,fStart+0.68);
          else fStart=Math.max(0.04,fEnd-0.68);
        }
      }
      for(let i=0;i<mask.length;i++){
        if(!mask[i])continue;
        if(fieldMode==='current-density'){
          const norm=Math.max(0,Math.min(1,Jmag[i]/Math.max(1e-9,jRef)));
          scalar[i]=Math.pow(norm,0.68);
        }else if(fieldMode==='power-loss'){
          const norm=Math.max(0,Math.min(1,Jmag[i]/Math.max(1e-9,jRef)));
          scalar[i]=Math.pow(norm,1.25);
        }else if(fieldMode==='bottleneck'){
          const norm=Math.max(0,Math.min(1,Jmag[i]/Math.max(1e-9,jRef)));
          scalar[i]=Math.pow(norm,0.85);
        }else{
          const vClamped=Math.max(0,Math.min(1,V[i]));
          scalar[i]=fStart+(fEnd-fStart)*vClamped;
        }
      }
      // Dilate scalar into 3 rings of off-copper neighbors so bilinear interpolation
      // right up to the exact vector polygon boundary is silky-smooth with zero edge dark halo
      const filled=new Uint8Array(mask);
      const dilScalar=new Float32Array(scalar);
      const nextFilled=new Uint8Array(filled);
      const nextScalar=new Float32Array(dilScalar);
      for(let pass=0;pass<4;pass++){
        nextFilled.set(filled);nextScalar.set(dilScalar);
        let changed=false;
        for(let r=0;r<rows;r++){
          const rowOff=r*cols;
          for(let c=0;c<cols;c++){
            const idx=rowOff+c;
            if(filled[idx])continue;
            let s=0,n=0;
            if(c>0&&filled[idx-1]){s+=dilScalar[idx-1];n++;}
            if(c+1<cols&&filled[idx+1]){s+=dilScalar[idx+1];n++;}
            if(r>0&&filled[idx-cols]){s+=dilScalar[idx-cols];n++;}
            if(r+1<rows&&filled[idx+cols]){s+=dilScalar[idx+cols];n++;}
            if(n){nextScalar[idx]=s/n;nextFilled[idx]=1;changed=true;}
          }
        }
        filled.set(nextFilled);dilScalar.set(nextScalar);
        if(!changed)break;
      }
      // Bilinearly upsample scalar to high-definition texture (up to 256px) and map through OKLab LUT
      const texMax=fastPreview?96:256;
      const texW=aspect>=1?texMax:Math.max(fastPreview?32:64,Math.round(texMax*aspect));
      const texH=aspect>=1?Math.max(fastPreview?32:64,Math.round(texMax/aspect)):texMax;
      const rgba=new Uint8Array(texW*texH*4);
      const sampleScalar=(u,v)=>{
        const gx=u*cols-0.5,gy=v*rows-0.5;
        const c0=Math.max(0,Math.min(cols-1,Math.floor(gx)));
        const r0=Math.max(0,Math.min(rows-1,Math.floor(gy)));
        const c1=Math.min(cols-1,c0+1),r1=Math.min(rows-1,r0+1);
        const fx=Math.max(0,Math.min(1,gx-c0)),fy=Math.max(0,Math.min(1,gy-r0));
        const i00=r0*cols+c0,i10=r0*cols+c1,i01=r1*cols+c0,i11=r1*cols+c1;
        const w00=(1-fx)*(1-fy)*(filled[i00]?1:0);
        const w10=fx*(1-fy)*(filled[i10]?1:0);
        const w01=(1-fx)*fy*(filled[i01]?1:0);
        const w11=fx*fy*(filled[i11]?1:0);
        const wSum=w00+w10+w01+w11;
        if(wSum<=1e-6)return null;
        return (dilScalar[i00]*w00+dilScalar[i10]*w10+dilScalar[i01]*w01+dilScalar[i11]*w11)/wSum;
      };
      for(let py=0;py<texH;py++){
        const v=(py+0.5)/texH;
        const rowBase=py*texW*4;
        for(let px=0;px<texW;px++){
          const u=(px+0.5)/texW;
          const f=sampleScalar(u,v);
          const off=rowBase+px*4;
          if(f===null){rgba[off]=22;rgba[off+1]=52;rgba[off+2]=168;rgba[off+3]=0;continue;}
          const li=Math.max(0,Math.min(255,Math.round(Math.max(0,Math.min(1,f))*255)))*3;
          rgba[off]=lut[li];rgba[off+1]=lut[li+1];rgba[off+2]=lut[li+2];rgba[off+3]=255;
        }
      }
      // Sample tiny current-direction arrows on a clean interior grid when current-density is active
      const arrows=[];
      if(fieldMode==='current-density'&&!route.siMode){
        const diag=Math.hypot(spanX,spanY);
        const stepMm=Math.max(0.9,Math.min(4.2,diag/14));
        const arrowSizeMm=Math.max(0.26,Math.min(0.95,stepMm*0.36));
        const minMag=jRef*0.045;
        const candidates=[];
        for(let wy=minY+stepMm*0.5;wy<maxY;wy+=stepMm){
          const r=Math.max(0,Math.min(rows-1,Math.floor((wy-minY)/dy)));
          for(let wx=minX+stepMm*0.5;wx<maxX;wx+=stepMm){
            const c=Math.max(0,Math.min(cols-1,Math.floor((wx-minX)/dx)));
            const idx=r*cols+c;
            if(!mask[idx])continue;
            const jx=Jx[idx],jy=Jy[idx],m=Math.hypot(jx,jy);
            if(!(m>=minMag))continue;
            candidates.push({
              x:wx,y:wy,ux:jx/m,uy:jy/m,
              strength:Math.max(0.15,Math.min(1,m/Math.max(1e-9,jRef))),
              sizeMm:arrowSizeMm,kind:'zone'
            });
          }
        }
        const stride=Math.max(1,Math.ceil(candidates.length/96));
        for(let i=0;i<candidates.length;i+=stride)arrows.push(candidates[i]);
      }
      return {
        points:zp.points,layer:zp.layer,
        bounds:{minX,minY,maxX,maxY},
        width:texW,height:texH,rgba,
        gridCols:cols,gridRows:rows,gridMask:mask,gridScalar:scalar,gridPotential:V,
        zStartOhm:zStart,zEndOhm:zEnd,totalRouteOhm:route.resistanceOhm,
        dropCurrentA:positive(route.dropCurrentA)?route.dropCurrentA:null,
        fieldMode,net:route.net||'',
        arrows
      };
    };
    for(const zp of route.zonePolygons||[]){
      if(!Array.isArray(zp.points)||zp.points.length<3||!zp.layer)continue;
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(const [px,py] of zp.points){
        if(px<minX)minX=px;if(px>maxX)maxX=px;if(py<minY)minY=py;if(py>maxY)maxY=py;
      }
      const spanX=maxX-minX,spanY=maxY-minY;
      if(!(spanX>1e-5)||!(spanY>1e-5))continue;
      const [sx,sy]=zp.start||[minX,minY],[ex,ey]=zp.end||[maxX,maxY];
      const zStart=Number.isFinite(zp.cumulativeStartOhm)?zp.cumulativeStartOhm:0;
      const zEnd=Number.isFinite(zp.cumulativeEndOhm)?zp.cumulativeEndOhm:route.resistanceOhm;
      const surface=ensureLayer(zp.layer);
      if(surface.zoneTriangleStart===null)surface.zoneTriangleStart=surface.triangles.length;
      const zField=solveZoneHarmonic(zp,minX,minY,maxX,maxY,sx,sy,ex,ey,zStart,zEnd);
      if(zField){
        surface.zoneFields.push(zField);
        if(!Array.isArray(route._zoneFields))route._zoneFields=[];
        route._zoneFields.push(zField);
        if(zField.arrows.length)surface.currentArrows.push(...zField.arrows);
        // Emit clean non-overlapping grid quads inside mask for legacy triangle consumers/tests
        const {gridCols:cols,gridRows:rows,gridMask:mask,gridScalar:scalar}=zField;
        const gdx=spanX/cols,gdy=spanY/rows;
        const vertIdx=new Int32Array((cols+1)*(rows+1)).fill(-1);
        const getVert=(c,r,sVal)=>{
          const k=r*(cols+1)+c;
          if(vertIdx[k]>=0)return vertIdx[k];
          const idx=surface.points.length;
          vertIdx[k]=idx;
          const val=sVal*maxVal;
          surface.points.push([minX+c*gdx,minY+r*gdy,0]);
          surface.values.push(val);
          surface.colors.push(color(sVal));
          return idx;
        };
        for(let r=0;r<rows;r++){
          const rowOff=r*cols;
          for(let c=0;c<cols;c++){
            if(!mask[rowOff+c])continue;
            const sVal=scalar[rowOff+c];
            const v00=getVert(c,r,sVal),v10=getVert(c+1,r,sVal),v11=getVert(c+1,r+1,sVal),v01=getVert(c,r+1,sVal);
            surface.triangles.push([v00,v10,v11],[v00,v11,v01]);
          }
        }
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
    if (!best && Array.isArray(route._zoneFields)) {
      for (const zf of route._zoneFields) {
        if (!zf.bounds || !zf.gridMask || !(zf.gridCols >= 2 && zf.gridRows >= 2)) continue;
        const { minX, minY, maxX, maxY } = zf.bounds;
        if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) continue;
        const c = Math.max(0, Math.min(zf.gridCols - 1, Math.floor(((pt.x - minX) / Math.max(1e-6, maxX - minX)) * zf.gridCols)));
        const r = Math.max(0, Math.min(zf.gridRows - 1, Math.floor(((pt.y - minY) / Math.max(1e-6, maxY - minY)) * zf.gridRows)));
        const idx = r * zf.gridCols + c;
        if (!zf.gridMask[idx]) continue;
        const vPot = zf.gridPotential ? Math.max(0, Math.min(1, zf.gridPotential[idx])) : 0.5;
        const zStart = Number.isFinite(zf.zStartOhm) ? zf.zStartOhm : 0;
        const zEnd = Number.isFinite(zf.zEndOhm) ? zf.zEndOhm : route.resistanceOhm;
        const cum = zStart + (zEnd - zStart) * vPot;
        return {
          layer: zf.layer, cumulativeOhm: cum, ohmPerMm: null,
          dropMv: amps ? cum * amps * 1000 : null,
          dropMvPerMm: null,
          via: false, zone: true, distanceMm: 0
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

  const netCopperCache = new WeakMap();
  function getNetCopperIndex(ast) {
    if (ast && typeof ast === "object" && netCopperCache.has(ast)) return netCopperCache.get(ast);
    const nets = listNets(ast);
    const stack = readStackup(ast);
    const copperOrder = stack.layers.map(l => l.name);
    const byId = new Map();
    const byName = new Map();
    const ensure = id => {
      let bucket = byId.get(id);
      if (!bucket) { bucket = { tracks: [], vias: [], zones: [], pads: [] }; byId.set(id, bucket); }
      return bucket;
    };
    for (const n of nets) { byName.set(n.name, n); byName.set(String(n.id), n); ensure(n.id); }
    for (const node of ast) {
      const k = tag(node);
      if (k === "segment" || k === "arc") {
        const netId = field(node, "net");
        const layer = field(node, "layer");
        if (!copper(layer) || !byId.has(netId)) continue;
        const p0 = point(node, "start"), p1 = point(node, "end");
        const len = trackLength(node, p0, p1);
        if (!p0.every(Number.isFinite) || !p1.every(Number.isFinite) || !positive(len)) continue;
        byId.get(netId).tracks.push({ layer, w: Number(field(node, "width")) || 0.25, p0, p1, len });
      } else if (k === "via") {
        const netId = field(node, "net");
        if (!byId.has(netId)) continue;
        const pos = point(node, "at");
        if (!pos.every(Number.isFinite)) continue;
        const declared = (child(node, "layers") || []).slice(1).map(value).filter(copper);
        const [fIdx, tIdx] = declared.map(l => copperOrder.indexOf(l)).sort((a, b) => a - b);
        byId.get(netId).vias.push({
          pos, declared, from: fIdx, to: tIdx,
          drillMm: Number(field(node, "drill")) || 0.3,
          sizeMm: Number(field(node, "size")) || 0.6
        });
      } else if (k === "zone" && !child(node, "keepout")) {
        const netId = field(node, "net");
        if (!byId.has(netId)) continue;
        const fallbackLayer = field(node, "layer") || (child(node, "layers") || []).slice(1).map(value).find(copper) || "";
        for (const fill of node.filter(item => tag(item) === "filled_polygon")) {
          const layer = field(fill, "layer") || fallbackLayer;
          if (!copper(layer)) continue;
          const ptsNode = child(fill, "pts");
          if (!Array.isArray(ptsNode)) continue;
          const pts = [];
          if (ptsNode[1] instanceof Float64Array) {
            const arr = ptsNode[1];
            for (let i = 0; i + 1 < arr.length; i += 2) pts.push([arr[i], arr[i + 1]]);
          } else {
            for (let i = 1; i < ptsNode.length; i++) if (tag(ptsNode[i]) === "xy") pts.push([Number(value(ptsNode[i][1])), Number(value(ptsNode[i][2]))]);
          }
          if (pts.length < 3) continue;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, area2 = 0;
          for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const [x, y] = pts[i], [px, py] = pts[j];
            if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
            area2 += px * y - x * py;
          }
          const areaMm2 = Math.abs(area2) * 0.5;
          if (areaMm2 > 1e-6) byId.get(netId).zones.push({ layer, points: pts, box: [minX, minY, maxX, maxY], areaMm2 });
        }
      } else if (k === "footprint") {
        const fpAt = child(node, "at");
        const fx = Number(value(fpAt?.[1])) || 0, fy = Number(value(fpAt?.[2])) || 0;
        const fAng = -(Number(value(fpAt?.[3])) || 0) * Math.PI / 180;
        const cosA = Math.cos(fAng), sinA = Math.sin(fAng);
        for (const pNode of node) {
          if (tag(pNode) !== "pad") continue;
          const netNode = child(pNode, "net");
          if (!netNode) continue;
          const netIdRaw = value(netNode[1]);
          const netNameRaw = netNode.length > 2 ? value(netNode[2]) : undefined;
          let targetBucket = byId.get(netIdRaw);
          if (!targetBucket && netNameRaw !== undefined) {
            const foundNet = byName.get(String(netNameRaw));
            if (foundNet) targetBucket = byId.get(foundNet.id);
          }
          if (!targetBucket) continue;
          const pAt = child(pNode, "at");
          const lx = Number(value(pAt?.[1])) || 0, ly = Number(value(pAt?.[2])) || 0;
          const px = fx + lx * cosA - ly * sinA;
          const py = fy + lx * sinA + ly * cosA;
          if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
          const sz = child(pNode, "size");
          const wMm = Math.max(0.05, Number(value(sz?.[1])) || 0.5);
          const hMm = Math.max(0.05, Number(value(sz?.[2])) || wMm);
          const pAng = -(Number(value(pAt?.[3])) || 0) * Math.PI / 180;
          const padType = String(value(pNode[2]) || "smd");
          const shape = String(value(pNode[3]) || "rect");
          const rawLayers = (child(pNode, "layers") || []).slice(1).map(value);
          const padLayers = rawLayers.includes("*.Cu")
            ? (copperOrder.length ? copperOrder.slice() : ["F.Cu", "B.Cu"])
            : rawLayers.filter(copper);
          if (!padLayers.length) continue;
          const drillNode = child(pNode, "drill");
          const isOvalDrill = drillNode && String(value(drillNode[1])) === "oval";
          const drillMm = drillNode ? (Number(value(drillNode[isOvalDrill ? 2 : 1])) || 0) : 0;
          const idxs = padLayers.map(l => copperOrder.indexOf(l)).filter(i => i >= 0).sort((a, b) => a - b);
          let radiusMm = Math.hypot(wMm, hMm) * 0.5;
          if (shape === "custom") {
            const primNode = child(pNode, "primitives");
            if (Array.isArray(primNode)) {
              for (let pi = 1; pi < primNode.length; pi++) {
                const pr = primNode[pi], pk = tag(pr);
                if (pk === "gr_rect" || pk === "gr_line") {
                  const sP = child(pr, "start"), eP = child(pr, "end");
                  for (const q of [sP, eP]) if (q) radiusMm = Math.max(radiusMm, Math.hypot(Number(value(q[1])) || 0, Number(value(q[2])) || 0));
                } else if (pk === "gr_circle") {
                  const cP = child(pr, "center"), eP = child(pr, "end");
                  if (cP && eP) {
                    const cx = Number(value(cP[1])) || 0, cy = Number(value(cP[2])) || 0;
                    const ex = Number(value(eP[1])) || 0, ey = Number(value(eP[2])) || 0;
                    radiusMm = Math.max(radiusMm, Math.hypot(cx, cy) + Math.hypot(ex - cx, ey - cy));
                  }
                } else if (pk === "gr_poly") {
                  const ptsN = child(pr, "pts");
                  if (Array.isArray(ptsN)) {
                    for (let qi = 1; qi < ptsN.length; qi++) {
                      if (tag(ptsN[qi]) === "xy") radiusMm = Math.max(radiusMm, Math.hypot(Number(value(ptsN[qi][1])) || 0, Number(value(ptsN[qi][2])) || 0));
                    }
                  }
                }
              }
            }
          }
          targetBucket.pads.push({
            pos: [px, py], wMm, hMm, angleRad: pAng, radiusMm,
            padType, shape, layers: padLayers, drillMm,
            from: idxs.length ? idxs[0] : -1,
            to: idxs.length ? idxs[idxs.length - 1] : -1
          });
        }
      }
    }
    const index = { nets, stack, copperOrder, byId, byName };
    if (ast && typeof ast === "object") netCopperCache.set(ast, index);
    return index;
  }

  function clampPointToNet(ast, netNameOrId, pt) {
    if (!ast || !pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
    const idx = getNetCopperIndex(ast);
    const targetNet = idx.byName.get(netNameOrId) || idx.byName.get(String(netNameOrId));
    if (!targetNet) return null;
    const bucket = idx.byId.get(targetNet.id);
    if (!bucket) return null;
    const preferredLayer = pt.layer || null;
    const closestOnSeg = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      const cx = ax + t * dx, cy = ay + t * dy;
      return { x: cx, y: cy, dist: Math.hypot(px - cx, py - cy), t };
    };
    const polyContains = (px, py, poly) => {
      const [minX, minY, maxX, maxY] = poly.box;
      if (px < minX - 1e-3 || px > maxX + 1e-3 || py < minY - 1e-3 || py > maxY + 1e-3) return false;
      let inside = false;
      const pts = poly.points;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[j];
        if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
      }
      return inside;
    };
    let best = null;
    const consider = (cand) => {
      // Very slight tie-break toward current layer so dragging freely crosses vias & multi-layer copper.
      const layerPenalty = preferredLayer && cand.layer && cand.layer !== preferredLayer ? 0.005 : 0;
      const score = cand.distMm + layerPenalty;
      if (!best || score < best._score) best = { ...cand, _score: score };
    };
    for (const seg of bucket.tracks) {
      const c = closestOnSeg(pt.x, pt.y, seg.p0[0], seg.p0[1], seg.p1[0], seg.p1[1]);
      consider({ x: c.x, y: c.y, layer: seg.layer, kind: "track", distMm: c.dist });
    }
    for (const v of bucket.vias) {
      const layer = (preferredLayer && v.declared.includes(preferredLayer)) ? preferredLayer : (v.declared[0] || "F.Cu");
      const d = Math.hypot(pt.x - v.pos[0], pt.y - v.pos[1]);
      const r = Math.max(0.15, v.sizeMm * 0.5);
      consider({ x: v.pos[0], y: v.pos[1], layer, kind: "via", distMm: Math.max(0, d - r) });
    }
    for (const pad of bucket.pads || []) {
      const layer = (preferredLayer && pad.layers.includes(preferredLayer)) ? preferredLayer : pad.layers[0];
      const dx = pt.x - pad.pos[0], dy = pt.y - pad.pos[1];
      const c = Math.cos(pad.angleRad || 0), sA = Math.sin(pad.angleRad || 0);
      const lx = dx * c + dy * sA, ly = -dx * sA + dy * c;
      const ex = Math.max(0, Math.abs(lx) - pad.wMm * 0.5);
      const ey = Math.max(0, Math.abs(ly) - pad.hMm * 0.5);
      const d = Math.hypot(ex, ey);
      const snappedX = d === 0 ? pt.x : pad.pos[0] + (Math.max(-pad.wMm * 0.5, Math.min(pad.wMm * 0.5, lx)) * c - Math.max(-pad.hMm * 0.5, Math.min(pad.hMm * 0.5, ly)) * sA);
      const snappedY = d === 0 ? pt.y : pad.pos[1] + (Math.max(-pad.wMm * 0.5, Math.min(pad.wMm * 0.5, lx)) * sA + Math.max(-pad.hMm * 0.5, Math.min(pad.hMm * 0.5, ly)) * c);
      consider({ x: snappedX, y: snappedY, layer, kind: "pad", distMm: d });
    }
    for (const poly of bucket.zones) {
      if (polyContains(pt.x, pt.y, poly)) {
        consider({ x: pt.x, y: pt.y, layer: poly.layer, kind: "zone", distMm: 0 });
      } else {
        let bestEdge = null;
        const pts = poly.points;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          const c = closestOnSeg(pt.x, pt.y, a[0], a[1], b[0], b[1]);
          if (!bestEdge || c.dist < bestEdge.dist) bestEdge = c;
        }
        if (bestEdge) consider({ x: bestEdge.x, y: bestEdge.y, layer: poly.layer, kind: "zone", distMm: bestEdge.dist });
      }
    }
    if (!best) return null;
    delete best._score;
    return best;
  }

  function routeResistanceBetween(ast, netNameOrId, startPt, endPt, options = {}) {
    const s = clampPointToNet(ast, netNameOrId, startPt);
    const e = clampPointToNet(ast, netNameOrId, endPt);
    if (!s || !e) return null;
    if (Math.hypot(e.x - s.x, e.y - s.y) < 0.05 && s.layer === e.layer) return null;
    const idx = getNetCopperIndex(ast);
    const targetNet = idx.byName.get(netNameOrId) || idx.byName.get(String(netNameOrId));
    if (!targetNet) return null;
    const bucket = idx.byId.get(targetNet.id);
    if (!bucket) return null;
    const stack = idx.stack;
    const copperOrder = idx.copperOrder;
    const copperByLayer = new Map(stack.layers.map(l => [l.name, l.thicknessMm]));
    const assumedCopperMm = positive(options.assumedCopperMm) ? options.assumedCopperMm : 0.035;
    const platingMm = positive(options.viaPlatingMm) ? options.viaPlatingMm : 0.025;
    const thicknessOf = layer => positive(copperByLayer.get(layer)) ? copperByLayer.get(layer) : assumedCopperMm;
    const graph = new Map();
    const coords = new Map();
    const vKey = (layer, x, y) => `${layer}:${Math.round(x * 1e3)}:${Math.round(y * 1e3)}`;
    const addEdge = (a, b, edge) => {
      if (!graph.has(a)) graph.set(a, []);
      if (!graph.has(b)) graph.set(b, []);
      graph.get(a).push({ to: b, edge });
      graph.get(b).push({ to: a, edge: { ...edge, start: edge.end, end: edge.start, fromLayer: edge.toLayer, toLayer: edge.fromLayer } });
    };
    const trackSegs = bucket.tracks;
    const zonePolys = bucket.zones;
    const vias = bucket.vias.filter(v => v.declared.length >= 2 && v.from >= 0 && v.from !== v.to);
    const polyContains = (px, py, poly) => {
      const [minX, minY, maxX, maxY] = poly.box;
      if (px < minX - 1e-3 || px > maxX + 1e-3 || py < minY - 1e-3 || py > maxY + 1e-3) return false;
      let inside = false;
      const pts = poly.points;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[j];
        if ((ay > py) !== (by > py) && px < (bx - ax) * (py - ay) / (by - ay) + ax) inside = !inside;
      }
      return inside;
    };
    const splitPoints = [s, e];
    const addTrackEdge = (layer, w, a, b) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!(len > 1e-5)) return;
      const ka = vKey(layer, a[0], a[1]), kb = vKey(layer, b[0], b[1]);
      coords.set(ka, { layer, at: a }); coords.set(kb, { layer, at: b });
      const rOhm = copperResistivityOhmMm * len / (w * thicknessOf(layer));
      addEdge(ka, kb, { kind: "track", layer, widthMm: w, start: a, end: b, lengthMm: len, resistanceOhm: rOhm });
    };
    for (const seg of trackSegs) {
      const splits = [{ t: 0, pt: seg.p0 }, { t: 1, pt: seg.p1 }];
      const dx = seg.p1[0] - seg.p0[0], dy = seg.p1[1] - seg.p0[1], l2 = dx * dx + dy * dy || 1;
      for (const sp of splitPoints) {
        if (sp.layer !== seg.layer) continue;
        const t = Math.max(0, Math.min(1, ((sp.x - seg.p0[0]) * dx + (sp.y - seg.p0[1]) * dy) / l2));
        const cx = seg.p0[0] + t * dx, cy = seg.p0[1] + t * dy;
        if (Math.hypot(sp.x - cx, sp.y - cy) <= Math.max(seg.w * 0.75, 0.15) && t > 1e-4 && t < 1 - 1e-4) {
          splits.push({ t, pt: [cx, cy] });
        }
      }
      splits.sort((a, b) => a.t - b.t);
      for (let i = 0; i + 1 < splits.length; i++) addTrackEdge(seg.layer, seg.w, splits[i].pt, splits[i + 1].pt);
    }
    const spanLengthMm = (aIdx, bIdx) => {
      if (stack.gaps?.length && aIdx >= 0 && bIdx > aIdx) {
        let sum = 0, complete = true;
        for (let g = aIdx; g < bIdx; g++) {
          const rows = stack.gaps[g];
          if (!Array.isArray(rows) || !rows.length || !rows.every(r => positive(r.thicknessMm))) { complete = false; break; }
          sum += rows.reduce((acc, r) => acc + r.thicknessMm, 0);
          if (g > aIdx) sum += thicknessOf(copperOrder[g]);
        }
        if (complete && sum > 0) return sum + 0.5 * (thicknessOf(copperOrder[aIdx]) + thicknessOf(copperOrder[bIdx]));
      }
      return stack.boardThicknessMm || 1.6;
    };
    const viaEdges = [];
    for (const v of vias) {
      const activeLayers = [];
      for (let idx = v.from; idx <= v.to; idx++) {
        const layer = copperOrder[idx];
        const k = vKey(layer, v.pos[0], v.pos[1]);
        const inZone = zonePolys.some(z => z.layer === layer && polyContains(v.pos[0], v.pos[1], z));
        if (coords.has(k) || inZone || idx === v.from || idx === v.to) activeLayers.push(idx);
      }
      for (let j = 1; j < activeLayers.length; j++) {
        const a = activeLayers[j - 1], b = activeLayers[j], fl = copperOrder[a], tl = copperOrder[b];
        const vLen = spanLengthMm(a, b);
        const area = Math.PI * platingMm * (v.drillMm + platingMm);
        const singleR = copperResistivityOhmMm * vLen / area;
        const ka = vKey(fl, v.pos[0], v.pos[1]), kb = vKey(tl, v.pos[0], v.pos[1]);
        coords.set(ka, { layer: fl, at: v.pos }); coords.set(kb, { layer: tl, at: v.pos });
        viaEdges.push({ ka, kb, fl, tl, v, vLen, singleR });
      }
    }
    // Account for multi-via stitches in parallel
    const visitedV = new Uint8Array(viaEdges.length);
    for (let i = 0; i < viaEdges.length; i++) {
      if (visitedV[i]) continue;
      const cluster = [], stackIdx = [i]; visitedV[i] = 1;
      while (stackIdx.length) {
        const cur = stackIdx.pop(); cluster.push(viaEdges[cur]);
        const a = viaEdges[cur];
        for (let k = 0; k < viaEdges.length; k++) {
          if (visitedV[k]) continue;
          const b = viaEdges[k];
          if (a.fl === b.fl && a.tl === b.tl && Math.hypot(a.v.pos[0] - b.v.pos[0], a.v.pos[1] - b.v.pos[1]) <= 4.5) {
            visitedV[k] = 1; stackIdx.push(k);
          }
        }
      }
      const totalG = cluster.reduce((sum, item) => sum + 1 / Math.max(1e-9, item.singleR), 0);
      const eqR = 1 / totalG;
      const stitchVias = cluster.map(c => ({ at: c.v.pos, drillMm: c.v.drillMm, sizeMm: c.v.sizeMm }));
      for (const c of cluster) {
        addEdge(c.ka, c.kb, { kind: "via", fromLayer: c.fl, toLayer: c.tl, at: c.v.pos, drillMm: c.v.drillMm, sizeMm: c.v.sizeMm, lengthMm: c.vLen, resistanceOhm: eqR, stitchCount: cluster.length, stitchVias });
      }
    }
    const startKey = vKey(s.layer, s.x, s.y), endKey = vKey(e.layer, e.x, e.y);
    coords.set(startKey, { layer: s.layer, at: [s.x, s.y] });
    coords.set(endKey, { layer: e.layer, at: [e.x, e.y] });
    // Register pads, merged/overlapping pads, pad-to-track contacts, and through-hole pad barrels
    const netPads = bucket.pads || [];
    const padNodesByLayer = new Map();
    for (const pad of netPads) {
      const effPadW = Math.max(0.25, Math.min(pad.wMm, pad.hMm));
      for (const layer of pad.layers) {
        const pk = vKey(layer, pad.pos[0], pad.pos[1]);
        coords.set(pk, { layer, at: pad.pos });
        if (!padNodesByLayer.has(layer)) padNodesByLayer.set(layer, []);
        padNodesByLayer.get(layer).push({ key: pk, pad, effPadW });
      }
      if (pad.padType === "thru_hole" && pad.drillMm > 0 && pad.from >= 0 && pad.to > pad.from) {
        const activeL = [];
        for (let idxL = pad.from; idxL <= pad.to; idxL++) {
          const lName = copperOrder[idxL];
          if (idxL === pad.from || idxL === pad.to || pad.layers.includes(lName)) activeL.push(idxL);
        }
        for (let j = 1; j < activeL.length; j++) {
          const a = activeL[j - 1], b = activeL[j], fl = copperOrder[a], tl = copperOrder[b];
          const vLen = spanLengthMm(a, b);
          const area = Math.PI * platingMm * (pad.drillMm + platingMm);
          const rVia = copperResistivityOhmMm * vLen / Math.max(1e-9, area);
          const ka = vKey(fl, pad.pos[0], pad.pos[1]), kb = vKey(tl, pad.pos[0], pad.pos[1]);
          coords.set(ka, { layer: fl, at: pad.pos }); coords.set(kb, { layer: tl, at: pad.pos });
          addEdge(ka, kb, { kind: "via", fromLayer: fl, toLayer: tl, at: pad.pos, drillMm: pad.drillMm, sizeMm: Math.min(pad.wMm, pad.hMm), lengthMm: vLen, resistanceOhm: rVia, stitchCount: 1, stitchVias: [{ at: pad.pos, drillMm: pad.drillMm, sizeMm: Math.min(pad.wMm, pad.hMm) }] });
        }
      }
    }
    for (const [layer, pList] of padNodesByLayer) {
      const tMm = thicknessOf(layer);
      // Connect overlapping / merged pads on the same layer
      for (let i = 0; i < pList.length; i++) {
        const pa = pList[i];
        for (let j = i + 1; j < pList.length; j++) {
          const pb = pList[j];
          const dist = Math.hypot(pb.pad.pos[0] - pa.pad.pos[0], pb.pad.pos[1] - pa.pad.pos[1]);
          if (dist <= pa.pad.radiusMm + pb.pad.radiusMm + 0.08 && dist > 1e-5) {
            const w = Math.max(pa.effPadW, pb.effPadW);
            addEdge(pa.key, pb.key, { kind: "track", layer, widthMm: w, start: pa.pad.pos, end: pb.pad.pos, lengthMm: dist, resistanceOhm: copperResistivityOhmMm * dist / (w * tMm) });
          }
        }
      }
      // Connect any track/via/endpoint coordinate falling inside or touching a pad
      for (const [ck, info] of coords) {
        if (info.layer !== layer) continue;
        for (const pa of pList) {
          if (ck === pa.key) continue;
          const dist = Math.hypot(info.at[0] - pa.pad.pos[0], info.at[1] - pa.pad.pos[1]);
          if (dist <= pa.pad.radiusMm + 0.08 && dist > 1e-5) {
            addEdge(pa.key, ck, { kind: "track", layer, widthMm: pa.effPadW, start: pa.pad.pos, end: info.at, lengthMm: dist, resistanceOhm: copperResistivityOhmMm * dist / (pa.effPadW * tMm) });
          }
        }
      }
    }
    // Connect zones to all vertices inside (or pads touching) each filled polygon.
    // Always prioritize startKey & endKey first so dense via arrays never push them past the cap.
    for (const z of zonePolys) {
      const priority = [], others = [];
      const layerPads = padNodesByLayer.get(z.layer) || [];
      const padRadiusByKey = new Map(layerPads.map(p => [p.key, p.pad.radiusMm]));
      for (const [k, info] of coords) {
        if (info.layer !== z.layer) continue;
        let touches = polyContains(info.at[0], info.at[1], z);
        if (!touches) {
          const tol = padRadiusByKey.has(k) ? (padRadiusByKey.get(k) + 0.05) : 0.08;
          const [minX, minY, maxX, maxY] = z.box;
          if (info.at[0] >= minX - tol && info.at[0] <= maxX + tol && info.at[1] >= minY - tol && info.at[1] <= maxY + tol) {
            for (let i = 0; i < z.points.length && !touches; i++) {
              const a = z.points[i], b = z.points[(i + 1) % z.points.length];
              const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
              const t = Math.max(0, Math.min(1, ((info.at[0] - a[0]) * dx + (info.at[1] - a[1]) * dy) / l2));
              if (Math.hypot(info.at[0] - (a[0] + t * dx), info.at[1] - (a[1] + t * dy)) <= tol) touches = true;
            }
          }
        }
        if (touches) {
          if (k === startKey || k === endKey) priority.push({ key: k, at: info.at });
          else others.push({ key: k, at: info.at });
        }
      }
      const contacts = priority.concat(others);
      const cap = Math.min(contacts.length, 72);
      for (let a = 0; a < cap; a++) {
        for (let b = a + 1; b < cap; b++) {
          const dist = Math.hypot(contacts[b].at[0] - contacts[a].at[0], contacts[b].at[1] - contacts[a].at[1]);
          if (!(dist > 1e-4)) continue;
          const effW = Math.max(0.35, Math.min(Math.sqrt(z.areaMm2), z.areaMm2 / Math.max(dist, 0.25)));
          const rOhm = copperResistivityOhmMm * dist / (effW * thicknessOf(z.layer));
          addEdge(contacts[a].key, contacts[b].key, { kind: "zone", layer: z.layer, widthMm: effW, start: contacts[a].at, end: contacts[b].at, lengthMm: dist, resistanceOhm: rOhm, areaMm2: z.areaMm2, points: z.points });
        }
      }
    }
    // Snap start/end to nearest vertex on same layer (or any layer if isolated) so dragging never stalls
    for (const [ptKey, ptInfo] of [[startKey, s], [endKey, e]]) {
      if (graph.has(ptKey)) continue;
      let nearest = null, bestD = 4.0;
      for (const [k, info] of coords) {
        if (k === ptKey || info.layer !== ptInfo.layer || !graph.has(k)) continue;
        const d = Math.hypot(info.at[0] - ptInfo.x, info.at[1] - ptInfo.y);
        if (d < bestD) { bestD = d; nearest = k; }
      }
      if (!nearest) {
        bestD = 4.0;
        for (const [k, info] of coords) {
          if (k === ptKey || !graph.has(k)) continue;
          const d = Math.hypot(info.at[0] - ptInfo.x, info.at[1] - ptInfo.y);
          if (d < bestD) { bestD = d; nearest = k; }
        }
      }
      if (nearest) addEdge(ptKey, nearest, { kind: "track", layer: ptInfo.layer, widthMm: 0.25, start: [ptInfo.x, ptInfo.y], end: coords.get(nearest).at, lengthMm: Math.max(bestD, 0.01), resistanceOhm: copperResistivityOhmMm * Math.max(bestD, 0.01) / (0.25 * thicknessOf(ptInfo.layer)) });
    }
    // Dijkstra by electrical resistance
    const distMap = new Map([[startKey, 0]]), prevMap = new Map(), visited = new Set();
    const queue = [{ key: startKey, cost: 0 }];
    while (queue.length) {
      queue.sort((a, b) => a.cost - b.cost);
      const { key, cost } = queue.shift();
      if (visited.has(key)) continue;
      visited.add(key);
      if (key === endKey) break;
      for (const { to, edge } of graph.get(key) || []) {
        const nextCost = cost + (edge.resistanceOhm || 1e-9);
        if (nextCost < (distMap.get(to) ?? Infinity)) {
          distMap.set(to, nextCost);
          prevMap.set(to, { from: key, edge });
          queue.push({ key: to, cost: nextCost });
        }
      }
    }
    if (!prevMap.has(endKey)) return null;
    const pathEdges = [];
    for (let cur = endKey; cur !== startKey;) {
      const step = prevMap.get(cur);
      if (!step) return null;
      pathEdges.push(step.edge);
      cur = step.from;
    }
    pathEdges.reverse();
    let cumulative = 0, traceR = 0, viaR = 0, lengthMm = 0, viaCount = 0, stitchViaCount = 0;
    const samples = [], resistanceVias = [], zonePolygons = [];
    for (const edge of pathEdges) {
      if (edge.kind === "via") {
        const cStart = cumulative;
        cumulative += edge.resistanceOhm;
        viaR += edge.resistanceOhm;
        viaCount += 1;
        stitchViaCount += edge.stitchCount || 1;
        for (const sv of edge.stitchVias || [edge]) {
          resistanceVias.push({ at: sv.at, drillMm: sv.drillMm, sizeMm: sv.sizeMm, fromLayer: edge.fromLayer, toLayer: edge.toLayer, stitchCount: edge.stitchCount || 1, cumulativeStartOhm: cStart, cumulativeEndOhm: cumulative, resistanceOhm: edge.resistanceOhm });
        }
      } else if (edge.kind === "zone") {
        const cStart = cumulative;
        const count = Math.max(4, Math.min(32, Math.ceil(edge.lengthMm / 0.25)));
        const stepR = edge.resistanceOhm / count;
        let from = edge.start;
        for (let i = 1; i <= count; i++) {
          const f = i / count;
          const to = [edge.start[0] + (edge.end[0] - edge.start[0]) * f, edge.start[1] + (edge.end[1] - edge.start[1]) * f];
          const s0 = cumulative; cumulative += stepR;
          samples.push({ start: from, end: to, layer: edge.layer, widthMm: edge.widthMm, stepResistanceOhm: stepR, cumulativeStartOhm: s0, cumulativeOhm: cumulative, isZone: true });
          from = to;
        }
        traceR += edge.resistanceOhm;
        lengthMm += edge.lengthMm;
        zonePolygons.push({ layer: edge.layer, points: edge.points, start: edge.start, end: edge.end, areaMm2: edge.areaMm2, cumulativeStartOhm: cStart, cumulativeEndOhm: cumulative });
      } else {
        const count = Math.max(1, Math.min(64, Math.ceil(edge.lengthMm / 0.2)));
        const stepR = edge.resistanceOhm / count;
        let from = edge.start;
        for (let i = 1; i <= count; i++) {
          const f = i / count;
          const to = [edge.start[0] + (edge.end[0] - edge.start[0]) * f, edge.start[1] + (edge.end[1] - edge.start[1]) * f];
          const s0 = cumulative; cumulative += stepR;
          samples.push({ start: from, end: to, layer: edge.layer, widthMm: edge.widthMm, stepResistanceOhm: stepR, cumulativeStartOhm: s0, cumulativeOhm: cumulative });
          from = to;
        }
        traceR += edge.resistanceOhm;
        lengthMm += edge.lengthMm;
      }
    }
    return {
      net: targetNet.name,
      resistanceOhm: cumulative,
      traceResistanceOhm: traceR,
      viaResistanceOhm: viaR,
      viaCount,
      stitchViaCount,
      lengthMm,
      startPoint: s,
      endPoint: e,
      resistanceProfile: samples,
      resistanceVias,
      zonePolygons,
      sections: stack.layers.map(l => ({ layer: l.name, copperThicknessMm: thicknessOf(l.name) })),
      dropCurrentA: positive(options.dropCurrentA) ? options.dropCurrentA : undefined,
      fieldMode: options.fieldMode || (positive(options.dropCurrentA) ? "drop" : "resistance"),
      elevationPlot3D: Boolean(options.elevationPlot3D)
    };
  }

  const api = { analyze, listNets, readStackup, createRouteIndex, resistanceSurfaces, sampleResistanceAt, clampPointToNet, routeResistanceBetween, differentialPair, skinDepthMm, ipc2221Ampacity, detectTerminations, parseResistanceOhm };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.KiCadTraceImpedance = api;
})(globalThis);
