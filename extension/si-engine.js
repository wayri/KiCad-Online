/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* PCB parasitic RLGC extractor, Eye Diagram, TDR, and time-delay wavefront animation engine. */
((root) => {
  'use strict';

  const getSim = () => root.KiCadCircuitSimulator || (typeof require === 'function' ? require('./circuit-simulator.js') : null);

  function normalizeSections(routeOrSegments) {
    if (Array.isArray(routeOrSegments)) return routeOrSegments.filter(s => s && Number.isFinite(s.delayPs) && s.delayPs > 0);
    const out = [];
    for (const sec of routeOrSegments?.sections || []) {
      const lengthMm = Number(sec.lengthMm) || 0;
      if (lengthMm <= 0) continue;
      const z0 = Number.isFinite(sec.impedanceOhm) && sec.impedanceOhm > 0 ? sec.impedanceOhm : 50;
      const delayPs = Number.isFinite(sec.delayPs) && sec.delayPs > 0 ? sec.delayPs : lengthMm * 6.5;
      const rOhm = Number.isFinite(sec.resistanceOhm) && sec.resistanceOhm >= 0 ? sec.resistanceOhm : 0.05 * lengthMm;
      const lNh = Number.isFinite(sec.inductanceNh) && sec.inductanceNh > 0 ? sec.inductanceNh : (z0 * delayPs) / 1000;
      const cPf = Number.isFinite(sec.capacitancePf) && sec.capacitancePf > 0 ? sec.capacitancePf : delayPs / z0;
      out.push({ layer: sec.layer || 'F.Cu', lengthMm, z0, delayPs, rOhm, lNh, cPf });
    }
    for (const via of routeOrSegments?.vias || []) {
      const len = Number(via.lengthMm) || 1.6;
      const d = Number(via.drillMm) || 0.3;
      const lNh = Math.max(0.1, 0.2 * len * (Math.log(Math.max(1.5, 4 * len / d)) + 1));
      const cPf = Math.max(0.1, 0.35 * len);
      const delayPs = Math.sqrt(lNh * cPf) * 31.62;
      out.push({ layer: (via.fromLayer || 'F.Cu') + '→' + (via.toLayer || 'B.Cu'), lengthMm: len, z0: Math.sqrt((lNh * 1e-9) / (cPf * 1e-12)), delayPs, rOhm: Number(via.resistanceOhm) || 0.005, lNh, cPf, isVia: true });
    }
    return out;
  }

  function extractRouteParasitics(routeOrSegments, options = {}) {
    const sections = normalizeSections(routeOrSegments);
    if (!sections.length) throw Error('Supply at least one routed PCB section with positive length/delay.');
    const inNode = options.inNode || 'tx';
    const outNode = options.outNode || 'rx';
    const prefix = (options.prefix || 'TL').replace(/[^A-Za-z0-9_]/g, '_');
    const maxSegments = Math.max(4, Math.min(40, Number(options.maxSegments) || 20));
    const riseTimePs = Math.max(10, Number(options.riseTimePs) || 100);

    const totalDelayPs = sections.reduce((s, x) => s + x.delayPs, 0);
    const totalResistanceOhm = sections.reduce((s, x) => s + x.rOhm, 0);
    const totalInductanceNh = sections.reduce((s, x) => s + x.lNh, 0);
    const totalCapacitancePf = sections.reduce((s, x) => s + x.cPf, 0);

    const targetSegs = Math.max(4, Math.min(maxSegments, Math.ceil((totalDelayPs / (riseTimePs / 4)))));
    const lines = [`* Extracted PCB RLGC Ladder (${sections.length} sections, ${totalDelayPs.toFixed(1)} ps total delay)`];
    let nodeIdx = 0;
    let prevNode = inNode;
    const totalCells = sections.reduce((acc, sec) => acc + Math.max(1, Math.round(targetSegs * (sec.delayPs / totalDelayPs))), 0);
    let cellCounter = 0;

    for (const sec of sections) {
      const nCells = Math.max(1, Math.round(targetSegs * (sec.delayPs / totalDelayPs)));
      const rCell = Math.max(1e-4, sec.rOhm / nCells);
      const lCell = Math.max(1e-12, (sec.lNh * 1e-9) / nCells);
      const cCell = Math.max(1e-15, (sec.cPf * 1e-12) / nCells);
      for (let i = 0; i < nCells; i++) {
        cellCounter++;
        const isLast = cellCounter === totalCells;
        const midNode = `${prefix}_m${++nodeIdx}`;
        const nextNode = isLast ? outNode : `${prefix}_n${nodeIdx}`;
        lines.push(`C_${prefix}_a${nodeIdx} ${prevNode} 0 ${(cCell / 2).toExponential(4)}`);
        lines.push(`R_${prefix}_${nodeIdx} ${prevNode} ${midNode} ${rCell.toExponential(4)}`);
        lines.push(`L_${prefix}_${nodeIdx} ${midNode} ${nextNode} ${lCell.toExponential(4)}`);
        lines.push(`C_${prefix}_b${nodeIdx} ${nextNode} 0 ${(cCell / 2).toExponential(4)}`);
        prevNode = nextNode;
      }
    }

    return {
      inNode, outNode, sections,
      totalDelayPs, totalResistanceOhm, totalInductanceNh, totalCapacitancePf,
      segmentCount: cellCounter,
      subcktLines: lines
    };
  }

  function simulateTDR(routeOrSegments, options = {}) {
    const sections = normalizeSections(routeOrSegments);
    if (!sections.length) throw Error('Supply routed sections for TDR simulation.');
    const zRef = Math.max(1, Number(options.zRef) || 50);
    const rLoad = options.rLoad === Infinity || options.rLoad === 'open' ? 1e6 : Math.max(0.01, Number(options.rLoad) || 50);
    const riseTimePs = Math.max(5, Number(options.riseTimePs) || 50);
    const oneWayPs = sections.reduce((s, x) => s + x.delayPs, 0);
    const roundTripPs = 2 * oneWayPs;
    const tStopPs = roundTripPs + Math.max(150, 4 * riseTimePs);
    const nPts = Math.min(1000, Math.max(120, Math.round(tStopPs / Math.max(1, riseTimePs / 8))));
    const dt = tStopPs / (nPts - 1);

    // Piecewise ideal Z(t_rt) along round-trip delay
    const rawZ = new Float64Array(nPts);
    const discontinuities = [];
    let accRt = 0;
    const spans = sections.map(sec => {
      const start = accRt;
      accRt += 2 * sec.delayPs;
      discontinuities.push({ timePs: start, layer: sec.layer, z0: sec.z0, isVia: Boolean(sec.isVia) });
      return { start, end: accRt, z0: sec.z0 };
    });
    for (let i = 0; i < nPts; i++) {
      const t = i * dt;
      if (t >= roundTripPs) {
        rawZ[i] = Math.min(500, rLoad);
      } else {
        const hit = spans.find(sp => t >= sp.start && t < sp.end);
        rawZ[i] = hit ? hit.z0 : zRef;
      }
    }
    // Convolve with Gaussian kernel matching incident TDR edge rise time (sigma = tr / 2.2)
    const sigma = Math.max(dt, riseTimePs / 2.2);
    const halfWin = Math.min(nPts - 1, Math.ceil((3 * sigma) / dt));
    const zPoints = [], rhoPoints = [];
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < nPts; i++) {
      let num = 0, den = 0;
      for (let k = -halfWin; k <= halfWin; k++) {
        const j = Math.max(0, Math.min(nPts - 1, i + k));
        const w = Math.exp(-0.5 * ((k * dt) / sigma) ** 2);
        num += rawZ[j] * w;
        den += w;
      }
      const z = num / den;
      const rho = (z - zRef) / (z + zRef);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      zPoints.push({ x: i * dt, y: z });
      rhoPoints.push({ x: i * dt, y: rho });
    }

    return {
      roundTripPs, oneWayPs, minZ, maxZ, discontinuities,
      plot: {
        title: 'TDR Impedance Profile Z(t)',
        xLabel: 'Round-trip time (ps)',
        series: [
          { name: 'Z_TDR (Ω)', signal: { expression: 'Z_TDR', quantity: 'impedance', unit: 'Ω', component: 'real' }, points: zPoints },
          { name: 'Reflection ρ', signal: { expression: 'rho', quantity: 'ratio', unit: '', component: 'real' }, points: rhoPoints }
        ]
      }
    };
  }

  function prbs7() {
    // Maximal-length 127-bit PRBS-7 sequence (x^7 + x^6 + 1)
    let state = 0x7f;
    const bits = [];
    for (let i = 0; i < 127; i++) {
      bits.push(state & 1);
      const nextBit = ((state >> 6) ^ (state >> 5)) & 1;
      state = ((state << 1) | nextBit) & 0x7f;
    }
    return bits;
  }

  function simulateEyeDiagram(routeOrSegments, options = {}) {
    const sim = getSim();
    if (!sim) throw Error('Load circuit-simulator.js before si-engine.js.');
    const dataRateGbps = Math.max(0.05, Math.min(25, Number(options.dataRateGbps) || 1.0));
    const uiPs = 1000 / dataRateGbps;
    const vSwing = Math.max(0.1, Number(options.vSwing) || 1.0);
    const rDriver = Math.max(1, Number(options.rDriver) || 50);
    const rTerm = options.rTerm === Infinity || options.rTerm === 'open' ? 1e6 : Math.max(1, Number(options.rTerm) || 50);
    const cLoadPf = Math.max(0, Number(options.cLoadPf) || 1.0);
    const riseTimePs = Math.max(5, Number(options.riseTimePs) || Math.min(150, uiPs * 0.2));

    const extracted = extractRouteParasitics(routeOrSegments, { inNode: 'tx_in', outNode: 'rx', riseTimePs, maxSegments: 16 });
    const settlePs = Math.max(6 * uiPs, extracted.totalDelayPs * 3 + 4 * riseTimePs);
    const samplesPerUi = 32;
    const dtPs = uiPs / samplesPerUi;
    const tStepS = dtPs * 1e-12;
    const tStopS = settlePs * 1e-12;

    const netlist = [
      '* Channel Step Response for Eye Diagram',
      `V_DRV drv 0 PULSE(0 ${vSwing} 0 ${riseTimePs}p ${riseTimePs}p ${(settlePs * 2).toFixed(1)}p ${(settlePs * 4).toFixed(1)}p)`,
      `R_DRV drv tx_in ${rDriver}`,
      ...extracted.subcktLines,
      `R_TERM rx 0 ${rTerm}`,
      ...(cLoadPf > 0 ? [`C_LOAD rx 0 ${cLoadPf}p`] : []),
      `.tran ${tStepS.toExponential(4)} ${tStopS.toExponential(4)}`,
      '.end'
    ].join('\n');

    const res = sim.simulate(netlist, 'channel-step.cir');
    const rxSeries = res.plots[0]?.series.find(s => s.name === 'V(rx)');
    if (!rxSeries?.points.length) throw Error('Channel step response did not produce V(rx).');

    // Resample step response onto uniform dtPs grid
    const stepLen = Math.ceil(settlePs / dtPs);
    const step = new Float64Array(stepLen);
    let srcIdx = 0;
    const pts = rxSeries.points;
    for (let i = 0; i < stepLen; i++) {
      const tS = i * tStepS;
      while (srcIdx + 1 < pts.length && pts[srcIdx + 1].x <= tS) srcIdx++;
      step[i] = pts[Math.min(srcIdx, pts.length - 1)].y;
    }
    const vFinal = step[stepLen - 1] || (vSwing * rTerm / (rDriver + rTerm + extracted.totalResistanceOhm));

    // Superpose PRBS-7 bit stream using exact LTI step response
    const bits = prbs7();
    const totalSamples = bits.length * samplesPerUi;
    const wave = new Float64Array(totalSamples);
    let prevBit = 0;
    for (let b = 0; b < bits.length; b++) {
      const delta = bits[b] - prevBit;
      prevBit = bits[b];
      if (delta === 0) continue;
      const start = b * samplesPerUi;
      for (let k = 0; k < stepLen && start + k < totalSamples; k++) {
        wave[start + k] += delta * step[k];
      }
      if (start + stepLen < totalSamples) {
        const tail = delta * vFinal;
        for (let k = start + stepLen; k < totalSamples; k++) wave[k] += tail;
      }
    }

    // Align eye to 50% crossing of step response
    const vMid = vFinal * 0.5;
    let delaySamples = 0;
    for (let i = 0; i < stepLen; i++) { if (step[i] >= vMid) { delaySamples = i; break; } }
    const offset = delaySamples % samplesPerUi;

    // Fold into 2-UI eye traces (skip initial 8 bits for ISI settling)
    const eyeLen = samplesPerUi * 2;
    const timeUi = Array.from({ length: eyeLen }, (_, i) => (i / samplesPerUi));
    const tracesV = [];
    let minHigh = Infinity, maxLow = -Infinity, globalMax = -Infinity, globalMin = Infinity;
    const centerA = Math.round(samplesPerUi * 0.5), centerB = Math.round(samplesPerUi * 1.5);
    const crossTimes = [];

    for (let b = 8; b + 2 < bits.length; b++) {
      const base = b * samplesPerUi + offset;
      if (base + eyeLen >= totalSamples) break;
      const slice = new Array(eyeLen);
      for (let i = 0; i < eyeLen; i++) {
        const y = wave[base + i];
        slice[i] = y;
        if (y > globalMax) globalMax = y;
        if (y < globalMin) globalMin = y;
        if (i > 0 && ((slice[i - 1] < vMid && y >= vMid) || (slice[i - 1] >= vMid && y < vMid))) {
          const frac = (vMid - slice[i - 1]) / (y - slice[i - 1] || 1);
          const tUi = (i - 1 + frac) / samplesPerUi;
          if (tUi > 0.7 && tUi < 1.3) crossTimes.push(tUi);
        }
      }
      for (const c of [centerA, centerB]) {
        if (slice[c] >= vMid) minHigh = Math.min(minHigh, slice[c]);
        else maxLow = Math.max(maxLow, slice[c]);
      }
      tracesV.push(slice);
    }

    const eyeHeightV = Number.isFinite(minHigh) && Number.isFinite(maxLow) ? Math.max(0, minHigh - maxLow) : 0;
    const jitterUi = crossTimes.length >= 2 ? (Math.max(...crossTimes) - Math.min(...crossTimes)) : 0;
    const eyeWidthUi = Math.max(0, 1 - jitterUi);
    const eyeWidthPs = eyeWidthUi * uiPs;
    const jitterPs = jitterUi * uiPs;
    const overshootPct = vFinal > 0 ? Math.max(0, ((globalMax - vFinal) / vFinal) * 100) : 0;
    const undershootPct = vFinal > 0 ? Math.max(0, (-globalMin / vFinal) * 100) : 0;
    const maskMinHeightV = (Number(options.maskHeightPct) || 35) / 100 * vFinal;
    const maskMinWidthUi = (Number(options.maskWidthPct) || 40) / 100;
    const maskPass = eyeHeightV >= maskMinHeightV && eyeWidthUi >= maskMinWidthUi;

    return {
      dataRateGbps, uiPs, vFinal, vMid,
      eyeHeightV, eyeWidthUi, eyeWidthPs, jitterPs, overshootPct, undershootPct, maskPass,
      timeUi, tracesV,
      stepPlot: res.plots[0],
      extracted
    };
  }

  function createWavefrontTimeline(routes) {
    const items = [];
    for (const r of routes || []) {
      const segs = Array.isArray(r.segments) ? r.segments : [];
      if (!segs.length) continue;
      let accPs = 0, accMm = 0;
      const timeline = [];
      for (const seg of segs) {
        const len = Number(seg.lengthMm) || Math.hypot((seg.end[0] - seg.start[0]), (seg.end[1] - seg.start[1]));
        const delay = Number.isFinite(seg.delayPs) && seg.delayPs > 0 ? seg.delayPs : len * 6.5;
        timeline.push({ start: seg.start, end: seg.end, layer: seg.layer || 'F.Cu', startPs: accPs, endPs: accPs + delay, lengthMm: len });
        accPs += delay;
        accMm += len;
      }
      items.push({ net: r.net || 'Net', totalDelayPs: accPs, totalLengthMm: accMm, timeline });
    }
    if (!items.length) throw Error('Supply at least one routed net with segments for wavefront animation.');
    const minDelayPs = Math.min(...items.map(i => i.totalDelayPs));
    const maxDelayPs = Math.max(...items.map(i => i.totalDelayPs));
    const skewPs = maxDelayPs - minDelayPs;
    const netArrivals = items.map(i => ({
      net: i.net,
      totalDelayPs: i.totalDelayPs,
      totalLengthMm: i.totalLengthMm,
      skewFromFastestPs: i.totalDelayPs - minDelayPs
    }));

    function sampleAt(timePs) {
      const t = Math.max(0, Number(timePs) || 0);
      return items.map(item => {
        const arrived = t >= item.totalDelayPs;
        const progress = item.totalDelayPs > 0 ? Math.min(1, t / item.totalDelayPs) : 1;
        const trail = [];
        let head = item.timeline[0].start, activeLayer = item.timeline[0].layer;
        for (const seg of item.timeline) {
          if (t >= seg.endPs) {
            trail.push({ start: seg.start, end: seg.end, layer: seg.layer });
            head = seg.end;
            activeLayer = seg.layer;
          } else if (t > seg.startPs) {
            const frac = (t - seg.startPs) / (seg.endPs - seg.startPs || 1);
            const pt = [seg.start[0] + (seg.end[0] - seg.start[0]) * frac, seg.start[1] + (seg.end[1] - seg.start[1]) * frac];
            trail.push({ start: seg.start, end: pt, layer: seg.layer });
            head = pt;
            activeLayer = seg.layer;
            break;
          } else break;
        }
        return { net: item.net, x: head[0], y: head[1], layer: activeLayer, progress, arrived, totalDelayPs: item.totalDelayPs, trail };
      });
    }

    return { minDelayPs, maxDelayPs, skewPs, netArrivals, sampleAt };
  }

  const API = { extractRouteParasitics, simulateTDR, simulateEyeDiagram, createWavefrontTimeline };
  root.KiCadSIEngine = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof globalThis === 'object' ? globalThis : this);
