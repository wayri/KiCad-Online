/* Saved-board quasi-static trace screening. Geometry is in mm. */
((root) => {
  "use strict";

  const c = 299792458;
  const copperResistivityOhmMm = 1.72e-5;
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
      if (kind === "segment" || kind === "arc") {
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
    for (const node of child(child(ast, "setup"), "stackup") || []) {
      if (tag(node) !== "layer") continue;
      const name = value(node[1]);
      if (copper(name)) {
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
      boardThicknessMm
    };
  }

  const point = (node, name) => [Number(field(node, name)), Number(field(node, name, 2))];
  const angle = (x, y) => Math.atan2(y, x);
  const fullTurn = 2 * Math.PI;
  const positiveTurn = radians => (radians + fullTurn) % fullTurn;

  function trackLength(node, start, end) {
    if (![...start, ...end].every(Number.isFinite)) return NaN;
    const x = end[0] - start[0];
    const y = end[1] - start[1];
    if (tag(node) === "segment") return Math.hypot(x, y);
    const mid = point(node, "mid");
    if (!mid.every(Number.isFinite)) return NaN;
    const u = mid[0] - start[0];
    const v = mid[1] - start[1];
    const cross = 2 * (u * y - v * x);
    if (Math.abs(cross) <= Number.EPSILON * Math.hypot(u, v) * Math.hypot(x, y)) return NaN;
    const centerX = ((u * u + v * v) * y - (x * x + y * y) * v) / cross;
    const centerY = (u * (x * x + y * y) - x * (u * u + v * v)) / cross;
    const first = angle(-centerX, -centerY);
    const through = positiveTurn(angle(u - centerX, v - centerY) - first);
    const last = positiveTurn(angle(x - centerX, y - centerY) - first);
    return Math.hypot(centerX, centerY) * (through <= last ? last : fullTurn - last);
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
    if (stack.layers.length < 2 || !positive(thickness)) return null;
    const outer = index === 0 || index === stack.layers.length - 1;
    const refs = outer ? [index === 0 ? 1 : index - 1] : [index - 1, index + 1];
    const names = refs.map(i => stack.layers[i].name);
    const supplied = referenceLayers && Object.hasOwn(referenceLayers, layer) ? referenceLayers[layer] : null;
    if (!Array.isArray(supplied) || supplied.length !== names.length ||
        names.some(name => !supplied.includes(name))) return null;
    const parts = stack.gaps[Math.min(index, refs[0])];
    let dielectric = refs.map(i => dielectricGap(stack.gaps[Math.min(i, index)]));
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
    return {
      topology: outer ? "microstrip" : "symmetric-stripline",
      referenceLayers: names,
      er,
      heightMm: outer ? heightMm : heightMm + lower.heightMm + thickness,
      copperMm: thickness,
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
    const effectivePermittivity = ((er + 1) / 2 + (er - 1) *
      (1 / (2 * Math.sqrt(1 + 12 / adjustedWidth)) + narrowCorrection)) *
      (airImpedance(ratio + airWidth) / airOhm) ** 2;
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

  function idealPair(width, gap, geometry) {
    if (!positive(gap) || geometry?.topology !== "symmetric-stripline") return null;
    const { heightMm, er } = geometry;
    if (Math.max(width, gap) / heightMm > 10) return null;
    const scale = Math.PI / (2 * heightMm);
    const complementary = Math.tanh(scale * width) / Math.tanh(scale * (width + gap));
    if (!(complementary > 0 && complementary < 1)) return null;
    const modulus = Math.sqrt((1 - complementary) * (1 + complementary));
    const estimate = eta * ellipticMean(modulus) / (2 * Math.sqrt(er) * ellipticMean(complementary));
    return positive(estimate) ? estimate : null;
  }

  function phase(delayPs, frequencyHz) {
    if (delayPs === null || frequencyHz === null) return null;
    const degrees = 360 * (delayPs * 1e-12) * frequencyHz;
    return Number.isFinite(degrees) ? degrees : null;
  }
  const vertex = (layer, point) => JSON.stringify([layer, ...point]);

  function selection(ids) {
    if (ids == null) return null;
    if (!Array.isArray(ids) && !(ids instanceof Set)) throw new Error("Track selection must contain saved UUIDs.");
    if ((ids.length ?? ids.size) > maxTracks) throw new Error("Track selection budget exceeded.");
    if (Array.from(ids).some(id => typeof id !== "string" || !id)) throw new Error("Track selection must contain saved UUIDs.");
    return ids.length === 0 || ids.size === 0 ? null : new Set(ids);
  }

  function measure(ast, net, geometryByLayer, copperByLayer, assumedCopperMm, frequencyHz, ids) {
    const sections = new Map();
    const vertices = new Map();
    const seenIds = new Set();
    let viaCount = 0;
    let tracks = 0;
    let invalidTracks = 0;
    let lengthMm = 0;
    let routedZone = false;
    let straight = null;
    for (const node of ast) {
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
      if (tracks === 1 && kind === "segment") straight = { start, end, widthMm, length };
      lengthMm += length;
      const a = vertex(layer, start);
      const b = vertex(layer, end);
      if (!vertices.has(a)) vertices.set(a, []);
      if (!vertices.has(b)) vertices.set(b, []);
      vertices.get(a).push(b);
      vertices.get(b).push(a);
      const key = JSON.stringify([layer, widthMm]);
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
      if (positive(section.widthMm) && positive(thicknessMm)) {
        const resistance = copperResistivityOhmMm * section.lengthMm / (section.widthMm * thicknessMm);
        if (positive(resistance)) section.resistanceOhm = resistance;
      }
      if (section.effectivePermittivity !== null) {
        section.delayPs = section.lengthMm * 1e9 * Math.sqrt(section.effectivePermittivity) / c;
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
    const delayPs = simpleRoute && rows.every(section => section.delayPs !== null)
      ? rows.reduce((sum, section) => sum + section.delayPs, 0) : null;
    const seriesResistance = simpleRoute && rows.every(section => section.resistanceOhm !== null)
      ? rows.reduce((sum, section) => sum + section.resistanceOhm, 0) : null;
    const result = {
      resistanceOhm: positive(seriesResistance) ? seriesResistance : null,
      net: net.name, id: net.id, lengthMm: invalidTracks ? null : lengthMm,
      delayPs, phaseDeg: phase(delayPs, frequencyHz), tracks, invalidTracks,
      viaCount, routedZone, simpleRoute, sections: rows,
      scope: ids ? "selected tracks" : "total routed copper"
    };
    return { result, straight: tracks === 1 ? straight : null };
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

  function analyze(ast, {
    net, pairNet, frequencyHz = null, referenceLayers, pairGapMm = null, trackIds, pairTrackIds, assumedCopperMm = null, assumedEr = null
  } = {}) {
    if (frequencyHz !== null && !positive(frequencyHz)) throw new Error("Frequency must be positive and finite in Hz.");
    if (pairGapMm !== null && !positive(pairGapMm)) throw new Error("Pair edge gap must be positive and finite in mm.");
    if (assumedCopperMm !== null && !positive(assumedCopperMm)) throw new Error("Assumed copper thickness must be positive and finite.");
    if (assumedEr !== null && (!Number.isFinite(assumedEr) || assumedEr < 1)) throw new Error("Relative permittivity must be at least 1.");
    const nets = listNets(ast);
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
    const stack = readStackup(ast);
    const geometryByLayer = new Map(stack.layers.map(({ name }) => [name, crossSection(stack, name, referenceLayers, assumedCopperMm, assumedEr)]));
    const copperByLayer = new Map(stack.layers.map(({ name, thicknessMm }) => [name, thicknessMm]));
    const firstRoute = measure(ast, first, geometryByLayer, copperByLayer, assumedCopperMm, frequencyHz, selection(trackIds));
    const secondRoute = second ? measure(ast, second, geometryByLayer, copperByLayer, assumedCopperMm, frequencyHz, selection(pairTrackIds)) : null;
    const primary = firstRoute.result;
    const secondary = secondRoute?.result ?? null;
    let pair = null;
    if (secondary) {
      const simple = primary.simpleRoute && secondary.simpleRoute;
      const [a] = primary.sections;
      const [b] = secondary.sections;
      const sameSection = simple && primary.sections.length === 1 && secondary.sections.length === 1 &&
        a.layer === b.layer && a.widthMm === b.widthMm;
      const skewPs = primary.delayPs === null || secondary.delayPs === null ? null : primary.delayPs - secondary.delayPs;
      const measuredGap = sameSection ? parallelGap(firstRoute.straight, secondRoute.straight) : null;
      const gapMm = pairGapMm ?? measuredGap;
      pair = {
        skewMm: simple ? primary.lengthMm - secondary.lengthMm : null,
        skewPs,
        phaseSkewDeg: phase(skewPs, frequencyHz),
        differentialOhm: sameSection && a.impedanceOhm !== null ? idealPair(a.widthMm, gapMm, a.geometry) : null,
        gapMm,
        gapSource: pairGapMm !== null ? "supplied" : measuredGap !== null ? (trackIds && pairTrackIds ? "selected parallel segments" : "parallel routed segments") : null,
        model: "Ideal zero-thickness edge-coupled symmetric stripline"
      };
    }
    return {
      frequencyHz, primary, secondary, pair,
      limitations: [
        "Quasi-static estimates assume continuous user-selected reference planes. Copper coverage and return path continuity are unverified.",
        "Routed length sums saved segment and arc centerlines. Delay and positive unwrapped phase lag require a single connected, unbranched track route without vias or zones.",
        "DC resistance uses saved copper thickness or the supplied assumption for layers with missing thickness, with nominal copper resistivity at 20 °C. Section values sum trace copper only. A route total requires one continuous, unbranched path, with no via or zone contribution.",
        "Skew is primary minus secondary. Time and phase skew use uncoupled per-net delay.",
        "Differential impedance uses the gap from matching parallel straight segments or a supplied uniform edge gap. It assumes zero-thickness symmetric stripline.",
        "Two-layer dielectric estimates show the assumed permittivity and the derived height. Confirm the reference plane and fabrication stackup before relying on the estimate.",
        "Pad and via transitions, solder mask, nearby copper, dielectric loss and frequency dispersion are outside these models."
      ]
    };
  }

  const api = { analyze, listNets, readStackup };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.KiCadTraceImpedance = api;
})(globalThis);
