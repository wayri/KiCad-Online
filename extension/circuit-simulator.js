/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* Browser-native linear MNA SPICE solver for OP, DC, AC (Bode), and Transient analyses. */
((root) => {
  'use strict';

  const LIMITS = Object.freeze({
    maxNodes: 128,
    maxElements: 256,
    maxSweepPoints: 4000,
    maxTranSteps: 10000
  });

  const SI_SUFFIX = Object.freeze({
    f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3,
    k: 1e3, meg: 1e6, g: 1e9, t: 1e12
  });

  function parseSpiceNumber(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
    const s = String(raw || '').trim();
    if (!s) return NaN;
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(meg|[fpnuµmkgt])?/i.exec(s);
    if (!m) return NaN;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return NaN;
    const suffix = (m[2] || '').toLowerCase();
    return base * (SI_SUFFIX[suffix] || 1);
  }

  function normNode(name) {
    const n = String(name || '').trim();
    if (!n || n === '0' || n.toLowerCase() === 'gnd') return '0';
    return n;
  }

  function parseSourceWaveform(tokens) {
    const joined = tokens.join(' ');
    let dc = 0, acMag = 0, acPhase = 0, pulse = null, sin = null;
    const dcMatch = /\bdc\s+([^\s()]+)/i.exec(joined);
    if (dcMatch) {
      const v = parseSpiceNumber(dcMatch[1]);
      if (Number.isFinite(v)) dc = v;
    } else if (tokens.length && Number.isFinite(parseSpiceNumber(tokens[0])) && !/^(ac|pulse|sin)$/i.test(tokens[0])) {
      dc = parseSpiceNumber(tokens[0]);
    }
    const acMatch = /\bac(?:\s+([^\s()]+))?(?:\s+([^\s()]+))?/i.exec(joined);
    if (acMatch) {
      const m = acMatch[1] ? parseSpiceNumber(acMatch[1]) : 1;
      const p = acMatch[2] ? parseSpiceNumber(acMatch[2]) : 0;
      acMag = Number.isFinite(m) ? m : 1;
      acPhase = Number.isFinite(p) ? p : 0;
    }
    const pulseMatch = /\bpulse\s*\(([^)]+)\)/i.exec(joined);
    if (pulseMatch) {
      const args = pulseMatch[1].trim().split(/[\s,]+/).map(parseSpiceNumber);
      if (args.length >= 2 && Number.isFinite(args[0]) && Number.isFinite(args[1])) {
        pulse = {
          v1: args[0], v2: args[1],
          td: Number.isFinite(args[2]) ? args[2] : 0,
          tr: Number.isFinite(args[3]) && args[3] > 0 ? args[3] : 1e-9,
          tf: Number.isFinite(args[4]) && args[4] > 0 ? args[4] : 1e-9,
          pw: Number.isFinite(args[5]) && args[5] > 0 ? args[5] : 1e6,
          per: Number.isFinite(args[6]) && args[6] > 0 ? args[6] : 2e6
        };
      }
    }
    const sinMatch = /\bsin\s*\(([^)]+)\)/i.exec(joined);
    if (sinMatch) {
      const args = sinMatch[1].trim().split(/[\s,]+/).map(parseSpiceNumber);
      if (args.length >= 3 && args.slice(0, 3).every(Number.isFinite)) {
        sin = {
          vo: args[0], va: args[1], freq: args[2],
          td: Number.isFinite(args[3]) ? args[3] : 0,
          theta: Number.isFinite(args[4]) ? args[4] : 0
        };
      }
    }
    return { dc, acMag, acPhase, pulse, sin };
  }

  function evalSourceAtTime(src, t) {
    if (src.pulse) {
      const { v1, v2, td, tr, tf, pw, per } = src.pulse;
      if (t < td) return v1;
      const tau = (t - td) % per;
      if (tau < tr) return v1 + (v2 - v1) * (tau / tr);
      if (tau < tr + pw) return v2;
      if (tau < tr + pw + tf) return v2 + (v1 - v2) * ((tau - tr - pw) / tf);
      return v1;
    }
    if (src.sin) {
      const { vo, va, freq, td, theta } = src.sin;
      if (t < td) return vo;
      const dt = t - td;
      return vo + va * Math.exp(-theta * dt) * Math.sin(2 * Math.PI * freq * dt);
    }
    return src.dc;
  }

  function parseNetlist(text) {
    const rawLines = String(text || '').replace(/\r/g, '').split('\n');
    const lines = [];
    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith(';')) continue;
      if (trimmed.startsWith('+') && lines.length) {
        lines[lines.length - 1] += ' ' + trimmed.slice(1).trim();
      } else {
        lines.push(trimmed.replace(/\s*;.*$/, ''));
      }
    }
    const title = rawLines[0]?.trim().replace(/^\*\s*/, '') || 'Browser SPICE simulation';
    const elements = [], analyses = [], warnings = [];
    const nodeSet = new Set();

    for (const line of lines) {
      if (line.startsWith('.')) {
        const tokens = line.split(/\s+/);
        const cmd = tokens[0].toLowerCase();
        if (cmd === '.op') {
          analyses.push({ type: 'OP' });
        } else if (cmd === '.ac' && tokens.length >= 5) {
          const scale = tokens[1].toLowerCase();
          const npts = Math.round(parseSpiceNumber(tokens[2]));
          const fstart = parseSpiceNumber(tokens[3]);
          const fstop = parseSpiceNumber(tokens[4]);
          if (['dec', 'oct', 'lin'].includes(scale) && npts > 0 && fstart > 0 && fstop >= fstart) {
            analyses.push({ type: 'AC', scale, npts, fstart, fstop });
          } else warnings.push('Skipped malformed .ac directive: ' + line);
        } else if (cmd === '.dc' && tokens.length >= 5) {
          const src = tokens[1];
          const start = parseSpiceNumber(tokens[2]);
          const stop = parseSpiceNumber(tokens[3]);
          const step = parseSpiceNumber(tokens[4]);
          if (src && Number.isFinite(start) && Number.isFinite(stop) && Number.isFinite(step) && step !== 0) {
            analyses.push({ type: 'DC', source: src, start, stop, step });
          } else warnings.push('Skipped malformed .dc directive: ' + line);
        } else if (cmd === '.tran' && tokens.length >= 3) {
          const tstep = parseSpiceNumber(tokens[1]);
          const tstop = parseSpiceNumber(tokens[2]);
          const tstart = tokens[3] ? parseSpiceNumber(tokens[3]) : 0;
          if (tstep > 0 && tstop > 0) {
            analyses.push({ type: 'TRAN', tstep, tstop, tstart: Number.isFinite(tstart) && tstart >= 0 ? tstart : 0 });
          } else warnings.push('Skipped malformed .tran directive: ' + line);
        }
        continue;
      }

      const tokens = line.split(/\s+/);
      if (tokens.length < 4) continue;
      const name = tokens[0], kind = name[0].toUpperCase();
      if (!['R', 'C', 'L', 'V', 'I', 'E', 'G'].includes(kind)) {
        if (!line.toLowerCase().startsWith('title')) warnings.push('Unsupported element skipped: ' + name);
        continue;
      }
      if (elements.length >= LIMITS.maxElements) throw Error('Circuit exceeds 256-element browser simulation limit.');
      const n1 = normNode(tokens[1]), n2 = normNode(tokens[2]);
      if (n1 !== '0') nodeSet.add(n1);
      if (n2 !== '0') nodeSet.add(n2);

      if (kind === 'R' || kind === 'C' || kind === 'L') {
        const val = parseSpiceNumber(tokens[3]);
        if (!Number.isFinite(val) || val <= 0) { warnings.push('Invalid value for ' + name); continue; }
        elements.push({ kind, name, n1, n2, value: val });
      } else if (kind === 'V' || kind === 'I') {
        const wf = parseSourceWaveform(tokens.slice(3));
        elements.push({ kind, name, n1, n2, ...wf });
      } else if ((kind === 'E' || kind === 'G') && tokens.length >= 6) {
        const nc1 = normNode(tokens[3]), nc2 = normNode(tokens[4]);
        const gain = parseSpiceNumber(tokens[5]);
        if (nc1 !== '0') nodeSet.add(nc1);
        if (nc2 !== '0') nodeSet.add(nc2);
        if (!Number.isFinite(gain)) { warnings.push('Invalid gain for ' + name); continue; }
        elements.push({ kind, name, n1, n2, nc1, nc2, gain });
      }
    }

    const nodes = [...nodeSet];
    if (nodes.length > LIMITS.maxNodes) throw Error('Circuit exceeds 128-node browser simulation limit.');
    return { title, nodes, elements, analyses, warnings };
  }

  function solveReal(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let pivot = col, best = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        const mag = Math.abs(M[r][col]);
        if (mag > best) { best = mag; pivot = r; }
      }
      if (best < 1e-18) throw Error('Singular circuit matrix (check ground reference or floating nodes).');
      if (pivot !== col) { const tmp = M[col]; M[col] = M[pivot]; M[pivot] = tmp; }
      const diag = M[col][col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r][col] / diag;
        if (factor === 0) continue;
        for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
      }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let sum = M[i][n];
      for (let j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
      x[i] = sum / M[i][i];
    }
    return x;
  }

  function solveComplex(Ar, Ai, br, bi) {
    const n = br.length;
    const R = Ar.map((row, i) => [...row, br[i]]);
    const I = Ai.map((row, i) => [...row, bi[i]]);
    for (let col = 0; col < n; col++) {
      let pivot = col, best = Math.hypot(R[col][col], I[col][col]);
      for (let r = col + 1; r < n; r++) {
        const mag = Math.hypot(R[r][col], I[r][col]);
        if (mag > best) { best = mag; pivot = r; }
      }
      if (best < 1e-18) throw Error('Singular AC circuit matrix (check ground reference or floating nodes).');
      if (pivot !== col) {
        [R[col], R[pivot]] = [R[pivot], R[col]];
        [I[col], I[pivot]] = [I[pivot], I[col]];
      }
      const dr = R[col][col], di = I[col][col], denom = dr * dr + di * di;
      for (let r = col + 1; r < n; r++) {
        const ar = R[r][col], ai = I[r][col];
        if (ar === 0 && ai === 0) continue;
        const fr = (ar * dr + ai * di) / denom;
        const fi = (ai * dr - ar * di) / denom;
        for (let c = col; c <= n; c++) {
          const mr = R[col][c], mi = I[col][c];
          R[r][c] -= fr * mr - fi * mi;
          I[r][c] -= fr * mi + fi * mr;
        }
      }
    }
    const xr = new Float64Array(n), xi = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let sr = R[i][n], si = I[i][n];
      for (let j = i + 1; j < n; j++) {
        sr -= R[i][j] * xr[j] - I[i][j] * xi[j];
        si -= R[i][j] * xi[j] + I[i][j] * xr[j];
      }
      const dr = R[i][i], di = I[i][i], denom = dr * dr + di * di;
      xr[i] = (sr * dr + si * di) / denom;
      xi[i] = (si * dr - sr * di) / denom;
    }
    return { re: xr, im: xi };
  }

  function buildIndex(circuit) {
    const nodeIdx = new Map(circuit.nodes.map((n, i) => [n, i]));
    const branchElems = circuit.elements.filter(e => e.kind === 'V' || e.kind === 'E' || e.kind === 'L');
    const branchIdx = new Map(branchElems.map((e, i) => [e.name, circuit.nodes.length + i]));
    return { nodeIdx, branchElems, branchIdx, size: circuit.nodes.length + branchElems.length };
  }

  function stampDC(circuit, idx, overrides = null) {
    const n = idx.size;
    const A = Array.from({ length: n }, () => new Float64Array(n));
    const b = new Float64Array(n);
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    // Tiny GMIN to ground prevents singular matrices on floating AC-coupled nodes.
    for (let i = 0; i < circuit.nodes.length; i++) A[i][i] += 1e-12;
    for (const el of circuit.elements) {
      const a = ni(el.n1), c = ni(el.n2);
      if (el.kind === 'R') {
        const g = 1 / el.value;
        if (a >= 0) A[a][a] += g;
        if (c >= 0) A[c][c] += g;
        if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; }
      } else if (el.kind === 'I') {
        const val = overrides?.has(el.name.toLowerCase()) ? overrides.get(el.name.toLowerCase()) : el.dc;
        if (a >= 0) b[a] -= val;
        if (c >= 0) b[c] += val;
      } else if (el.kind === 'V') {
        const k = idx.branchIdx.get(el.name);
        const val = overrides?.has(el.name.toLowerCase()) ? overrides.get(el.name.toLowerCase()) : el.dc;
        if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
        if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
        b[k] += val;
      } else if (el.kind === 'L') {
        // DC steady state: ideal short (0 V drop across inductor).
        const k = idx.branchIdx.get(el.name);
        if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
        if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
      } else if (el.kind === 'E') {
        const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
        if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
        if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
        if (ca >= 0) A[k][ca] -= el.gain;
        if (cc >= 0) A[k][cc] += el.gain;
      } else if (el.kind === 'G') {
        const ca = ni(el.nc1), cc = ni(el.nc2);
        if (a >= 0 && ca >= 0) A[a][ca] += el.gain;
        if (a >= 0 && cc >= 0) A[a][cc] -= el.gain;
        if (c >= 0 && ca >= 0) A[c][ca] -= el.gain;
        if (c >= 0 && cc >= 0) A[c][cc] += el.gain;
      }
    }
    return solveReal(A, b);
  }

  function runOP(circuit) {
    const idx = buildIndex(circuit);
    const x = stampDC(circuit, idx);
    const rows = [];
    for (const [i, node] of circuit.nodes.entries()) rows.push(['V(' + node + ')', 'V', Number(x[i].toPrecision(7))]);
    for (const el of idx.branchElems) {
      const k = idx.branchIdx.get(el.name);
      rows.push(['I(' + el.name + ')', 'A', Number(x[k].toPrecision(7))]);
    }
    return {
      title: 'Operating Point',
      table: { title: 'Operating Point', columns: ['Signal', 'Unit', 'Value'], rows }
    };
  }

  function runDC(circuit, spec) {
    const idx = buildIndex(circuit);
    const srcName = spec.source.toLowerCase();
    const step = spec.stop >= spec.start ? Math.abs(spec.step) : -Math.abs(spec.step);
    const count = Math.min(LIMITS.maxSweepPoints, Math.floor(Math.abs((spec.stop - spec.start) / step)) + 1);
    const nodePoints = circuit.nodes.map(() => []);
    const branchPoints = idx.branchElems.map(() => []);
    for (let s = 0; s < count; s++) {
      const val = spec.start + s * step;
      const x = stampDC(circuit, idx, new Map([[srcName, val]]));
      for (let i = 0; i < circuit.nodes.length; i++) nodePoints[i].push({ x: val, y: x[i] });
      for (let j = 0; j < idx.branchElems.length; j++) {
        branchPoints[j].push({ x: val, y: x[idx.branchIdx.get(idx.branchElems[j].name)] });
      }
    }
    const series = [
      ...circuit.nodes.map((node, i) => ({
        name: 'V(' + node + ')',
        signal: { expression: 'V(' + node + ')', quantity: 'voltage', unit: 'V', net: node, component: 'real' },
        points: nodePoints[i]
      })),
      ...idx.branchElems.map((el, j) => ({
        name: 'I(' + el.name + ')',
        signal: { expression: 'I(' + el.name + ')', quantity: 'current', unit: 'A', device: el.name, component: 'real' },
        points: branchPoints[j]
      }))
    ];
    return { title: 'DC Sweep (' + spec.source + ')', xLabel: spec.source + ' (v-sweep)', series };
  }

  function frequencyGrid(spec) {
    const freqs = [];
    if (spec.scale === 'lin') {
      const n = Math.max(2, Math.min(LIMITS.maxSweepPoints, spec.npts));
      for (let i = 0; i < n; i++) freqs.push(spec.fstart + (spec.fstop - spec.fstart) * (i / (n - 1)));
    } else {
      const base = spec.scale === 'oct' ? 2 : 10;
      const span = Math.log(spec.fstop / spec.fstart) / Math.log(base);
      const total = Math.max(2, Math.min(LIMITS.maxSweepPoints, Math.ceil(span * spec.npts) + 1));
      for (let i = 0; i < total; i++) freqs.push(spec.fstart * Math.pow(spec.fstop / spec.fstart, i / (total - 1)));
    }
    return freqs;
  }

  function runAC(circuit, spec) {
    const idx = buildIndex(circuit);
    const freqs = frequencyGrid(spec);
    const n = idx.size;
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    const nodeRe = circuit.nodes.map(() => []), nodeIm = circuit.nodes.map(() => []);
    const brRe = idx.branchElems.map(() => []), brIm = idx.branchElems.map(() => []);

    for (const f of freqs) {
      const w = 2 * Math.PI * f;
      const Ar = Array.from({ length: n }, () => new Float64Array(n));
      const Ai = Array.from({ length: n }, () => new Float64Array(n));
      const br = new Float64Array(n), bi = new Float64Array(n);
      for (let i = 0; i < circuit.nodes.length; i++) Ar[i][i] += 1e-12;
      for (const el of circuit.elements) {
        const a = ni(el.n1), c = ni(el.n2);
        if (el.kind === 'R') {
          const g = 1 / el.value;
          if (a >= 0) Ar[a][a] += g;
          if (c >= 0) Ar[c][c] += g;
          if (a >= 0 && c >= 0) { Ar[a][c] -= g; Ar[c][a] -= g; }
        } else if (el.kind === 'C') {
          const b = w * el.value;
          if (a >= 0) Ai[a][a] += b;
          if (c >= 0) Ai[c][c] += b;
          if (a >= 0 && c >= 0) { Ai[a][c] -= b; Ai[c][a] -= b; }
        } else if (el.kind === 'L') {
          const k = idx.branchIdx.get(el.name);
          if (a >= 0) { Ar[a][k] += 1; Ar[k][a] += 1; }
          if (c >= 0) { Ar[c][k] -= 1; Ar[k][c] -= 1; }
          Ai[k][k] -= w * el.value;
        } else if (el.kind === 'V') {
          const k = idx.branchIdx.get(el.name);
          if (a >= 0) { Ar[a][k] += 1; Ar[k][a] += 1; }
          if (c >= 0) { Ar[c][k] -= 1; Ar[k][c] -= 1; }
          const rad = el.acPhase * Math.PI / 180;
          br[k] += el.acMag * Math.cos(rad);
          bi[k] += el.acMag * Math.sin(rad);
        } else if (el.kind === 'I') {
          const rad = el.acPhase * Math.PI / 180;
          const ir = el.acMag * Math.cos(rad), ii = el.acMag * Math.sin(rad);
          if (a >= 0) { br[a] -= ir; bi[a] -= ii; }
          if (c >= 0) { br[c] += ir; bi[c] += ii; }
        } else if (el.kind === 'E') {
          const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0) { Ar[a][k] += 1; Ar[k][a] += 1; }
          if (c >= 0) { Ar[c][k] -= 1; Ar[k][c] -= 1; }
          if (ca >= 0) Ar[k][ca] -= el.gain;
          if (cc >= 0) Ar[k][cc] += el.gain;
        } else if (el.kind === 'G') {
          const ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0 && ca >= 0) Ar[a][ca] += el.gain;
          if (a >= 0 && cc >= 0) Ar[a][cc] -= el.gain;
          if (c >= 0 && ca >= 0) Ar[c][ca] -= el.gain;
          if (c >= 0 && cc >= 0) Ar[c][cc] += el.gain;
        }
      }
      const sol = solveComplex(Ar, Ai, br, bi);
      for (let i = 0; i < circuit.nodes.length; i++) {
        nodeRe[i].push({ x: f, y: sol.re[i] });
        nodeIm[i].push({ x: f, y: sol.im[i] });
      }
      for (let j = 0; j < idx.branchElems.length; j++) {
        const k = idx.branchIdx.get(idx.branchElems[j].name);
        brRe[j].push({ x: f, y: sol.re[k] });
        brIm[j].push({ x: f, y: sol.im[k] });
      }
    }

    const series = [];
    const bodeMetrics = {};
    for (let i = 0; i < circuit.nodes.length; i++) {
      const node = circuit.nodes[i], expr = 'V(' + node + ')';
      series.push(
        { name: expr + ' real (V)', signal: { expression: expr, quantity: 'voltage', unit: 'V', net: node, component: 'real' }, points: nodeRe[i] },
        { name: expr + ' imaginary (V)', signal: { expression: expr, quantity: 'voltage', unit: 'V', net: node, component: 'imaginary' }, points: nodeIm[i] }
      );
      bodeMetrics[expr] = computeBodeMetrics(nodeRe[i], nodeIm[i]);
    }
    for (let j = 0; j < idx.branchElems.length; j++) {
      const el = idx.branchElems[j], expr = 'I(' + el.name + ')';
      series.push(
        { name: expr + ' real (A)', signal: { expression: expr, quantity: 'current', unit: 'A', device: el.name, component: 'real' }, points: brRe[j] },
        { name: expr + ' imaginary (A)', signal: { expression: expr, quantity: 'current', unit: 'A', device: el.name, component: 'imaginary' }, points: brIm[j] }
      );
    }
    return { title: 'AC Analysis', xLabel: 'frequency (Hz)', series, bodeMetrics };
  }

  function computeBodeMetrics(rePts, imPts) {
    if (!rePts.length) return null;
    const mags = rePts.map((p, i) => {
      const m = Math.hypot(p.y, imPts[i].y);
      return { f: p.x, db: m > 0 ? 20 * Math.log10(m) : -Infinity, phase: Math.atan2(imPts[i].y, p.y) * 180 / Math.PI };
    });
    let peak = mags[0];
    for (const m of mags) if (m.db > peak.db) peak = m;
    const target = peak.db - 3.0103;
    let cutoffLow = null, cutoffHigh = null;
    for (let i = 1; i < mags.length; i++) {
      const a = mags[i - 1], b = mags[i];
      if ((a.db <= target && b.db >= target) || (a.db >= target && b.db <= target)) {
        const frac = (target - a.db) / (b.db - a.db || 1);
        const fCross = a.f * Math.pow(b.f / a.f, Math.max(0, Math.min(1, frac)));
        if (b.db > a.db && cutoffLow === null) cutoffLow = fCross;
        else if (b.db < a.db && cutoffHigh === null) cutoffHigh = fCross;
      }
    }
    return { dcGainDb: mags[0].db, peakGainDb: peak.db, peakFreqHz: peak.f, cutoffLowHz: cutoffLow, cutoffHighHz: cutoffHigh };
  }

  function runTransient(circuit, spec) {
    const idx = buildIndex(circuit);
    const n = idx.size;
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    const steps = Math.max(2, Math.min(LIMITS.maxTranSteps, Math.ceil(spec.tstop / spec.tstep)));
    const dt = spec.tstop / steps;

    // Initial DC operating point at t = 0
    const initOverrides = new Map();
    for (const el of circuit.elements) {
      if (el.kind === 'V' || el.kind === 'I') initOverrides.set(el.name.toLowerCase(), evalSourceAtTime(el, 0));
    }
    let prev = stampDC(circuit, idx, initOverrides);
    const nodePoints = circuit.nodes.map(() => []);
    const branchPoints = idx.branchElems.map(() => []);
    const record = (t, vec) => {
      if (t < spec.tstart) return;
      for (let i = 0; i < circuit.nodes.length; i++) nodePoints[i].push({ x: t, y: vec[i] });
      for (let j = 0; j < idx.branchElems.length; j++) branchPoints[j].push({ x: t, y: vec[idx.branchIdx.get(idx.branchElems[j].name)] });
    };
    record(0, prev);

    // Backward-Euler integration for unconditional numerical stability on stiff RC/RLC circuits.
    for (let s = 1; s <= steps; s++) {
      const t = s * dt;
      const A = Array.from({ length: n }, () => new Float64Array(n));
      const b = new Float64Array(n);
      for (let i = 0; i < circuit.nodes.length; i++) A[i][i] += 1e-12;
      for (const el of circuit.elements) {
        const a = ni(el.n1), c = ni(el.n2);
        if (el.kind === 'R') {
          const g = 1 / el.value;
          if (a >= 0) A[a][a] += g;
          if (c >= 0) A[c][c] += g;
          if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; }
        } else if (el.kind === 'C') {
          const geq = el.value / dt;
          const vPrev = (a >= 0 ? prev[a] : 0) - (c >= 0 ? prev[c] : 0);
          const ieq = geq * vPrev;
          if (a >= 0) { A[a][a] += geq; b[a] += ieq; }
          if (c >= 0) { A[c][c] += geq; b[c] -= ieq; }
          if (a >= 0 && c >= 0) { A[a][c] -= geq; A[c][a] -= geq; }
        } else if (el.kind === 'L') {
          const k = idx.branchIdx.get(el.name);
          const req = el.value / dt;
          const iPrev = prev[k];
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
          A[k][k] -= req;
          b[k] -= req * iPrev;
        } else if (el.kind === 'V') {
          const k = idx.branchIdx.get(el.name);
          const val = evalSourceAtTime(el, t);
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
          b[k] += val;
        } else if (el.kind === 'I') {
          const val = evalSourceAtTime(el, t);
          if (a >= 0) b[a] -= val;
          if (c >= 0) b[c] += val;
        } else if (el.kind === 'E') {
          const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
          if (ca >= 0) A[k][ca] -= el.gain;
          if (cc >= 0) A[k][cc] += el.gain;
        } else if (el.kind === 'G') {
          const ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0 && ca >= 0) A[a][ca] += el.gain;
          if (a >= 0 && cc >= 0) A[a][cc] -= el.gain;
          if (c >= 0 && ca >= 0) A[c][ca] -= el.gain;
          if (c >= 0 && cc >= 0) A[c][cc] += el.gain;
        }
      }
      prev = solveReal(A, b);
      record(t, prev);
    }

    const series = [
      ...circuit.nodes.map((node, i) => ({
        name: 'V(' + node + ')',
        signal: { expression: 'V(' + node + ')', quantity: 'voltage', unit: 'V', net: node, component: 'real' },
        points: nodePoints[i]
      })),
      ...idx.branchElems.map((el, j) => ({
        name: 'I(' + el.name + ')',
        signal: { expression: 'I(' + el.name + ')', quantity: 'current', unit: 'A', device: el.name, component: 'real' },
        points: branchPoints[j]
      }))
    ];
    return { title: 'Transient Analysis', xLabel: 'time (s)', series };
  }

  function simulate(netlistText, path = 'browser-sim.cir') {
    const circuit = parseNetlist(netlistText);
    if (!circuit.elements.length) throw Error('No supported linear SPICE elements (R, C, L, V, I, E, G) found in netlist.');
    const analyses = circuit.analyses.length ? circuit.analyses : [{ type: 'OP' }];
    const plots = [], tables = [], fields = [], metrics = {};
    for (const analysis of analyses) {
      if (analysis.type === 'OP') {
        const op = runOP(circuit);
        tables.push(op.table);
      } else if (analysis.type === 'DC') {
        plots.push(runDC(circuit, analysis));
      } else if (analysis.type === 'AC') {
        const ac = runAC(circuit, analysis);
        plots.push({ title: ac.title, xLabel: ac.xLabel, series: ac.series });
        metrics.ac = ac.bodeMetrics;
        for (const [sig, m] of Object.entries(ac.bodeMetrics)) {
          if (m?.cutoffHighHz) fields.push({ path: sig + ' −3 dB cutoff', value: Number(m.cutoffHighHz.toPrecision(5)) + ' Hz' });
          if (m && Number.isFinite(m.peakGainDb)) fields.push({ path: sig + ' peak gain', value: Number(m.peakGainDb.toPrecision(4)) + ' dB @ ' + Number(m.peakFreqHz.toPrecision(4)) + ' Hz' });
        }
      } else if (analysis.type === 'TRAN') {
        plots.push(runTransient(circuit, analysis));
      }
    }
    return {
      kind: 'Browser linear SPICE simulation',
      family: 'spice',
      familyLabel: 'Browser SPICE solver',
      path,
      title: circuit.title,
      spice: true,
      plots,
      tables,
      fields,
      metrics,
      warnings: [...circuit.warnings, 'Linear browser MNA solver (R/C/L/V/I/E/G). Validate nonlinear/thermal effects in ngspice or KiCad.']
    };
  }

  const TEMPLATES = Object.freeze({
    rc_lowpass: {
      title: 'RC Low-Pass Filter (AC + Transient)',
      netlist: '* RC Low-Pass Filter (fc = 1.59 kHz)\nV1 in 0 DC 0 AC 1 PULSE(0 5 0 1u 1u 2m 4m)\nR1 in out 1k\nC1 out 0 100n\n.ac dec 40 10 1meg\n.tran 10u 4m\n.end'
    },
    rlc_bandpass: {
      title: 'Series RLC Resonant Filter (AC)',
      netlist: '* Series RLC Resonance (f0 = 15.9 kHz)\nV1 in 0 AC 1\nL1 in n1 1m\nC1 n1 out 100n\nR1 out 0 20\n.ac dec 60 100 1meg\n.end'
    },
    sallen_key_lp: {
      title: '2nd-Order Sallen-Key Butterworth Low-Pass (AC)',
      netlist: '* Sallen-Key Unity-Gain Butterworth LP (fc = 10 kHz)\nV1 in 0 AC 1\nR1 in n1 10k\nR2 n1 n2 10k\nC1 n1 out 2.25n\nC2 n2 0 1.125n\nE1 out 0 n2 out 100000\n.ac dec 50 100 1meg\n.end'
    },
    pdn_decoupling: {
      title: 'PDN Decoupling Impedance |Z(f)| (AC)',
      netlist: '* PDN Impedance: 1 A AC injection -> V(rail) = Z_PDN(f)\nI1 0 rail AC 1\nR_vrm rail n_vrm 5m\nL_vrm n_vrm 0 100n\nR_bulk rail n_b1 20m\nL_bulk n_b1 n_b2 2n\nC_bulk n_b2 0 22u\nR_cer rail n_c1 10m\nL_cer n_c1 n_c2 0.6n\nC_cer n_c2 0 100n\n.ac dec 60 1k 200meg\n.end'
    },
    buck_lc_filter: {
      title: 'Buck Converter LC Output Filter (AC + Step)',
      netlist: '* Buck LC Output Filter (f0 = 1.59 kHz)\nVsw sw 0 DC 5 AC 1 PULSE(0 5 0 1u 1u 1m 2m)\nL1 sw n_esr 100u\nR_dcr n_esr out 50m\nC_out out n_c 100u\nR_esr n_c 0 30m\nR_load out 0 5\n.ac dec 50 10 1meg\n.tran 5u 2m\n.end'
    }
  });

  const API = { LIMITS, parseSpiceNumber, parseNetlist, simulate, TEMPLATES };
  root.KiCadCircuitSimulator = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof globalThis === 'object' ? globalThis : this);
