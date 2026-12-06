/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* Browser-native linear & nonlinear MNA SPICE solver (OP, DC, AC small-signal Bode, Transient). */
((root) => {
  'use strict';

  const LIMITS = Object.freeze({
    maxNodes: 256,
    maxElements: 512,
    maxSweepPoints: 4000,
    maxTranSteps: 10000,
    maxNewtonIter: 60
  });

  const VT = 0.02585199; // Thermal voltage at 300 K
  const GMIN = 1e-12;

  const SI_SUFFIX = Object.freeze({
    f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, m: 1e-3,
    k: 1e3, meg: 1e6, g: 1e9, t: 1e12
  });

  const getModels = () => root.KiCadSimModels || (typeof require === 'function' ? require('./sim-models.js') : null);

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

  function parseModelDirective(line) {
    // .model NAME TYPE (param=val ...)
    const m = /^\.model\s+(\S+)\s+(\S+)(?:\s*\(([^)]*)\)|\s+(.*))?$/i.exec(line);
    if (!m) return null;
    const name = m[1].toUpperCase(), type = m[2].toUpperCase();
    const spec = { name, type };
    const body = (m[3] || m[4] || '').trim();
    for (const pair of body.split(/[\s,]+/)) {
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const k = pair.slice(0, eq).toLowerCase(), v = parseSpiceNumber(pair.slice(eq + 1));
      if (Number.isFinite(v)) spec[k] = v;
    }
    return spec;
  }

  function lookupDeviceModel(modelName, fallbackType, customModels) {
    const key = String(modelName || '').trim().toUpperCase();
    if (key && customModels.has(key)) return customModels.get(key);
    const lib = getModels();
    const resolved = lib?.resolveModel(key);
    if (resolved) return resolved;
    if (fallbackType === 'D') return { name: key || 'D_GENERIC', type: 'D', is: 1e-14, n: 1.0, rs: 0.5, cjo: 4e-12, bv: 100, ibv: 1e-4 };
    if (fallbackType === 'Q') return { name: key || '2N3904', type: 'NPN', is: 1e-14, bf: 200, br: 5, nf: 1.0, vaf: 75 };
    if (fallbackType === 'M') return { name: key || '2N7002', type: 'NMOS', vto: 1.5, kp: 0.5, lambda: 0.015, cgs: 25e-12, cgd: 5e-12 };
    if (fallbackType === 'OPAMP') return { name: key || 'IDEAL_OPAMP', type: 'OPAMP', aol: 1e6, gbwp: 10e6, rin: 1e9, rout: 10 };
    return null;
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
    const customModels = new Map();
    const nodeSet = new Set();
    const addNode = n => { if (n !== '0') nodeSet.add(n); };

    // First pass: collect .model definitions
    for (const line of lines) {
      if (/^\.model\b/i.test(line)) {
        const parsed = parseModelDirective(line);
        if (parsed) customModels.set(parsed.name, parsed);
      }
    }

    for (const line of lines) {
      if (line.startsWith('.')) {
        const tokens = line.split(/\s+/);
        const cmd = tokens[0].toLowerCase();
        if (cmd === '.model' || cmd === '.end' || cmd === '.options' || cmd === '.param') continue;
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
      if (elements.length >= LIMITS.maxElements) throw Error('Circuit exceeds 512-element browser simulation limit.');
      const n1 = normNode(tokens[1]), n2 = normNode(tokens[2]);

      if (kind === 'R' || kind === 'C' || kind === 'L') {
        const val = parseSpiceNumber(tokens[3]);
        if (!Number.isFinite(val) || val <= 0) { warnings.push('Invalid value for ' + name); continue; }
        addNode(n1); addNode(n2);
        elements.push({ kind, name, n1, n2, value: val });
      } else if (kind === 'V' || kind === 'I') {
        addNode(n1); addNode(n2);
        elements.push({ kind, name, n1, n2, ...parseSourceWaveform(tokens.slice(3)) });
      } else if ((kind === 'E' || kind === 'G') && tokens.length >= 6) {
        const nc1 = normNode(tokens[3]), nc2 = normNode(tokens[4]), gain = parseSpiceNumber(tokens[5]);
        if (!Number.isFinite(gain)) { warnings.push('Invalid gain for ' + name); continue; }
        addNode(n1); addNode(n2); addNode(nc1); addNode(nc2);
        elements.push({ kind, name, n1, n2, nc1, nc2, gain });
      } else if (kind === 'D') {
        addNode(n1); addNode(n2);
        const model = lookupDeviceModel(tokens[3], 'D', customModels);
        elements.push({ kind: 'D', name, n1, n2, model });
      } else if (kind === 'Q' && tokens.length >= 5) {
        const n3 = normNode(tokens[3]);
        addNode(n1); addNode(n2); addNode(n3);
        const model = lookupDeviceModel(tokens[4], 'Q', customModels);
        elements.push({ kind: 'Q', name, c: n1, b: n2, e: n3, model });
      } else if (kind === 'M' && tokens.length >= 5) {
        // Support 3-terminal (D G S model) or 4-terminal (D G S B model)
        const hasBulk = tokens.length >= 6 && !lookupDeviceModel(tokens[4], null, customModels);
        const sNode = normNode(tokens[3]);
        const modelTok = hasBulk ? tokens[5] : tokens[4];
        addNode(n1); addNode(n2); addNode(sNode);
        const model = lookupDeviceModel(modelTok, 'M', customModels);
        elements.push({ kind: 'M', name, d: n1, g: n2, s: sNode, model });
      } else if (kind === 'X' && tokens.length >= 5) {
        // Internal Op-Amp macromodel expansion: Xname in+ in- out MODEL
        const outNode = normNode(tokens[3]);
        const model = lookupDeviceModel(tokens[4], 'OPAMP', customModels);
        if (model?.type === 'OPAMP') {
          const pNode = '__' + name + '_pole';
          const bufNode = '__' + name + '_buf';
          addNode(n1); addNode(n2); addNode(outNode); addNode(pNode); addNode(bufNode);
          const aol = model.aol || 1e5, gbwp = model.gbwp || 1e6, rin = model.rin || 1e7, rout = model.rout || 50;
          const cp = aol / (2 * Math.PI * gbwp);
          elements.push({ kind: 'R', name: name + '_Rin', n1, n2, value: rin });
          elements.push({ kind: 'G', name: name + '_Gm', n1: '0', n2: pNode, nc1: n1, nc2: n2, gain: aol });
          elements.push({ kind: 'R', name: name + '_Rp', n1: pNode, n2: '0', value: 1 });
          elements.push({ kind: 'C', name: name + '_Cp', n1: pNode, n2: '0', value: cp });
          elements.push({ kind: 'E', name: name + '_Buf', n1: bufNode, n2: '0', nc1: pNode, nc2: '0', gain: 1 });
          elements.push({ kind: 'R', name: name + '_Rout', n1: bufNode, n2: outNode, value: rout });
        } else {
          warnings.push('Unsupported subcircuit skipped: ' + name);
        }
      } else {
        if (!line.toLowerCase().startsWith('title')) warnings.push('Unsupported element skipped: ' + name);
      }
    }

    const nodes = [...nodeSet];
    if (nodes.length > LIMITS.maxNodes) throw Error('Circuit exceeds 256-node browser simulation limit.');
    const hasNonlinear = elements.some(e => e.kind === 'D' || e.kind === 'Q' || e.kind === 'M');
    return { title, nodes, elements, analyses, warnings, hasNonlinear };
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

  // --- Nonlinear device evaluators (returning current + small-signal conductances) ---
  function diodeEval(vd, model) {
    const is = model.is || 1e-14, n = model.n || 1.0, nvt = n * VT;
    const clamped = Math.max(-200, Math.min(40 * nvt, vd));
    const expF = Math.exp(Math.min(40, clamped / nvt));
    let id = is * (expF - 1) + GMIN * vd;
    let gd = (is / nvt) * expF + GMIN;
    // Reverse Zener breakdown
    if (model.bv && vd < -model.bv + 10 * nvt) {
      const ibv = model.ibv || 1e-4;
      const arg = Math.min(40, -(vd + model.bv) / nvt);
      const expR = Math.exp(arg);
      id -= ibv * expR;
      gd += (ibv / nvt) * expR;
    }
    return { id, gd, ieq: id - gd * vd };
  }

  function bjtEval(vbeRaw, vbcRaw, model) {
    const pol = model.type === 'PNP' ? -1 : 1;
    const is = model.is || 1e-14, bf = model.bf || 200, br = model.br || 5;
    const nvt = (model.nf || 1.0) * VT, vaf = model.vaf || 100;
    const vbe = Math.max(-50, Math.min(35 * nvt, pol * vbeRaw));
    const vbc = Math.max(-50, Math.min(35 * nvt, pol * vbcRaw));
    const expF = Math.exp(Math.min(35, vbe / nvt));
    const expR = Math.exp(Math.min(35, vbc / nvt));
    const iF = is * (expF - 1), gF = (is / nvt) * expF;
    const iR = is * (expR - 1), gR = (is / nvt) * expR;
    const vce = vbe - vbc;
    const early = 1 + Math.max(-0.5, vce / vaf);
    const ic = pol * (iF * early - iR * (1 + 1 / br)) + GMIN * (vbeRaw - vbcRaw);
    const ib = pol * (iF / bf + iR / br) + GMIN * vbeRaw;
    const gpi = gF / bf + GMIN;
    const gmu = gR / br + GMIN;
    const gm = gF * early;
    const go = Math.max(GMIN, iF / vaf + gR);
    return { ic, ib, gpi, gmu, gm, go };
  }

  function mosEval(vgsRaw, vdsRaw, model) {
    const pol = model.type === 'PMOS' ? -1 : 1;
    const vto = Math.abs(model.vto ?? 1.5), kp = model.kp || 0.5, lam = model.lambda || 0.015;
    const vgs = pol * vgsRaw, vds = pol * vdsRaw;
    let id = 0, gm = 0, gds = GMIN;
    if (vgs > vto && vds >= 0) {
      const vov = vgs - vto;
      if (vds < vov) {
        id = kp * (vov * vds - 0.5 * vds * vds) * (1 + lam * vds);
        gm = kp * vds * (1 + lam * vds);
        gds = kp * (vov - vds) * (1 + lam * vds) + kp * (vov * vds - 0.5 * vds * vds) * lam + GMIN;
      } else {
        id = 0.5 * kp * vov * vov * (1 + lam * vds);
        gm = kp * vov * (1 + lam * vds);
        gds = 0.5 * kp * vov * vov * lam + GMIN;
      }
    }
    return { id: pol * id + GMIN * vdsRaw, gm, gds };
  }

  function buildIndex(circuit) {
    const nodeIdx = new Map(circuit.nodes.map((n, i) => [n, i]));
    const branchElems = circuit.elements.filter(e => e.kind === 'V' || e.kind === 'E' || e.kind === 'L');
    const branchIdx = new Map(branchElems.map((e, i) => [e.name, circuit.nodes.length + i]));
    return { nodeIdx, branchElems, branchIdx, size: circuit.nodes.length + branchElems.length };
  }

  function stampNonlinear(circuit, idx, x, A, b) {
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    const nv = i => i >= 0 ? x[i] : 0;
    for (const el of circuit.elements) {
      if (el.kind === 'D') {
        const a = ni(el.n1), c = ni(el.n2);
        const { gd, ieq } = diodeEval(nv(a) - nv(c), el.model);
        if (a >= 0) { A[a][a] += gd; b[a] -= ieq; }
        if (c >= 0) { A[c][c] += gd; b[c] += ieq; }
        if (a >= 0 && c >= 0) { A[a][c] -= gd; A[c][a] -= gd; }
      } else if (el.kind === 'Q') {
        const ci = ni(el.c), bi = ni(el.b), ei = ni(el.e);
        const vbe = nv(bi) - nv(ei), vbc = nv(bi) - nv(ci), vce = nv(ci) - nv(ei);
        const { ic, ib, gpi, gmu, gm, go } = bjtEval(vbe, vbc, el.model);
        const ieqB = ib - gpi * vbe - gmu * vbc;
        const ieqC = ic - gm * vbe - go * vce + gmu * vbc;
        // Base-Emitter gpi
        if (bi >= 0) A[bi][bi] += gpi; if (ei >= 0) A[ei][ei] += gpi;
        if (bi >= 0 && ei >= 0) { A[bi][ei] -= gpi; A[ei][bi] -= gpi; }
        // Base-Collector gmu
        if (bi >= 0) A[bi][bi] += gmu; if (ci >= 0) A[ci][ci] += gmu;
        if (bi >= 0 && ci >= 0) { A[bi][ci] -= gmu; A[ci][bi] -= gmu; }
        // Collector-Emitter go + transconductance gm * vbe
        if (ci >= 0) A[ci][ci] += go; if (ei >= 0) A[ei][ei] += go;
        if (ci >= 0 && ei >= 0) { A[ci][ei] -= go; A[ei][ci] -= go; }
        if (ci >= 0 && bi >= 0) A[ci][bi] += gm;
        if (ci >= 0 && ei >= 0) A[ci][ei] -= gm;
        if (ei >= 0 && bi >= 0) A[ei][bi] -= gm;
        if (ei >= 0) A[ei][ei] += gm;
        // Norton currents
        if (bi >= 0) b[bi] -= ieqB;
        if (ci >= 0) b[ci] -= ieqC;
        if (ei >= 0) b[ei] += ieqB + ieqC;
      } else if (el.kind === 'M') {
        const di = ni(el.d), gi = ni(el.g), si = ni(el.s);
        const vgs = nv(gi) - nv(si), vds = nv(di) - nv(si);
        const { id, gm, gds } = mosEval(vgs, vds, el.model);
        const ieq = id - gm * vgs - gds * vds;
        if (di >= 0) A[di][di] += gds; if (si >= 0) A[si][si] += gds;
        if (di >= 0 && si >= 0) { A[di][si] -= gds; A[si][di] -= gds; }
        if (di >= 0 && gi >= 0) A[di][gi] += gm;
        if (di >= 0 && si >= 0) A[di][si] -= gm;
        if (si >= 0 && gi >= 0) A[si][gi] -= gm;
        if (si >= 0) A[si][si] += gm;
        if (di >= 0) b[di] -= ieq;
        if (si >= 0) b[si] += ieq;
      }
    }
  }

  function solveDC(circuit, idx, overrides = null, initialGuess = null) {
    const n = idx.size;
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    let x = initialGuess ? Float64Array.from(initialGuess) : new Float64Array(n);
    const maxIter = circuit.hasNonlinear ? LIMITS.maxNewtonIter : 1;

    for (let iter = 0; iter < maxIter; iter++) {
      const A = Array.from({ length: n }, () => new Float64Array(n));
      const b = new Float64Array(n);
      for (let i = 0; i < circuit.nodes.length; i++) A[i][i] += GMIN;
      for (const el of circuit.elements) {
        const a = ni(el.n1), c = ni(el.n2);
        if (el.kind === 'R') {
          const g = 1 / el.value;
          if (a >= 0) A[a][a] += g; if (c >= 0) A[c][c] += g;
          if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; }
        } else if (el.kind === 'I') {
          const val = overrides?.has(el.name.toLowerCase()) ? overrides.get(el.name.toLowerCase()) : el.dc;
          if (a >= 0) b[a] -= val; if (c >= 0) b[c] += val;
        } else if (el.kind === 'V') {
          const k = idx.branchIdx.get(el.name);
          const val = overrides?.has(el.name.toLowerCase()) ? overrides.get(el.name.toLowerCase()) : el.dc;
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
          b[k] += val;
        } else if (el.kind === 'L') {
          const k = idx.branchIdx.get(el.name);
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
        } else if (el.kind === 'E') {
          const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
          if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
          if (ca >= 0) A[k][ca] -= el.gain; if (cc >= 0) A[k][cc] += el.gain;
        } else if (el.kind === 'G') {
          const ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0 && ca >= 0) A[a][ca] += el.gain; if (a >= 0 && cc >= 0) A[a][cc] -= el.gain;
          if (c >= 0 && ca >= 0) A[c][ca] -= el.gain; if (c >= 0 && cc >= 0) A[c][cc] += el.gain;
        }
      }
      if (circuit.hasNonlinear) stampNonlinear(circuit, idx, x, A, b);
      const next = solveReal(A, b);
      if (!circuit.hasNonlinear) return next;
      // Damped step for guaranteed convergence on stiff exponential junctions
      let maxDelta = 0;
      for (let i = 0; i < n; i++) {
        let delta = next[i] - x[i];
        if (i < circuit.nodes.length && Math.abs(delta) > 0.5) delta = Math.sign(delta) * 0.5;
        x[i] += delta;
        maxDelta = Math.max(maxDelta, Math.abs(delta));
      }
      if (maxDelta < 1e-7) return x;
    }
    return x;
  }

  const visibleNodes = circuit => circuit.nodes.map((node, i) => ({ node, i })).filter(({ node }) => !node.startsWith('__'));
  const visibleBranches = idx => idx.branchElems.map((el, j) => ({ el, j })).filter(({ el }) => !el.name.includes('_Buf'));

  function runOP(circuit) {
    const idx = buildIndex(circuit);
    const x = solveDC(circuit, idx);
    const rows = [];
    for (const { node, i } of visibleNodes(circuit)) rows.push(['V(' + node + ')', 'V', Number(x[i].toPrecision(7))]);
    for (const { el } of visibleBranches(idx)) {
      const k = idx.branchIdx.get(el.name);
      rows.push(['I(' + el.name + ')', 'A', Number(x[k].toPrecision(7))]);
    }
    return { title: 'Operating Point', table: { title: 'Operating Point', columns: ['Signal', 'Unit', 'Value'], rows }, solution: x };
  }

  function runDC(circuit, spec) {
    const idx = buildIndex(circuit);
    const srcName = spec.source.toLowerCase();
    const step = spec.stop >= spec.start ? Math.abs(spec.step) : -Math.abs(spec.step);
    const count = Math.min(LIMITS.maxSweepPoints, Math.floor(Math.abs((spec.stop - spec.start) / step)) + 1);
    const vNodes = visibleNodes(circuit), vBranches = visibleBranches(idx);
    const nodePoints = vNodes.map(() => []), branchPoints = vBranches.map(() => []);
    let prev = null;
    for (let s = 0; s < count; s++) {
      const val = spec.start + s * step;
      prev = solveDC(circuit, idx, new Map([[srcName, val]]), prev);
      for (let k = 0; k < vNodes.length; k++) nodePoints[k].push({ x: val, y: prev[vNodes[k].i] });
      for (let k = 0; k < vBranches.length; k++) branchPoints[k].push({ x: val, y: prev[idx.branchIdx.get(vBranches[k].el.name)] });
    }
    const series = [
      ...vNodes.map(({ node }, k) => ({ name: 'V(' + node + ')', signal: { expression: 'V(' + node + ')', quantity: 'voltage', unit: 'V', net: node, component: 'real' }, points: nodePoints[k] })),
      ...vBranches.map(({ el }, k) => ({ name: 'I(' + el.name + ')', signal: { expression: 'I(' + el.name + ')', quantity: 'current', unit: 'A', device: el.name, component: 'real' }, points: branchPoints[k] }))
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
    const dcBias = circuit.hasNonlinear ? solveDC(circuit, idx) : null;
    const freqs = frequencyGrid(spec);
    const n = idx.size;
    const ni = name => name === '0' ? -1 : idx.nodeIdx.get(name);
    const nv = i => (dcBias && i >= 0) ? dcBias[i] : 0;
    const vNodes = visibleNodes(circuit), vBranches = visibleBranches(idx);
    const nodeRe = vNodes.map(() => []), nodeIm = vNodes.map(() => []);
    const brRe = vBranches.map(() => []), brIm = vBranches.map(() => []);

    for (const f of freqs) {
      const w = 2 * Math.PI * f;
      const Ar = Array.from({ length: n }, () => new Float64Array(n));
      const Ai = Array.from({ length: n }, () => new Float64Array(n));
      const br = new Float64Array(n), bi = new Float64Array(n);
      for (let i = 0; i < circuit.nodes.length; i++) Ar[i][i] += GMIN;
      for (const el of circuit.elements) {
        const a = ni(el.n1), c = ni(el.n2);
        if (el.kind === 'R') {
          const g = 1 / el.value;
          if (a >= 0) Ar[a][a] += g; if (c >= 0) Ar[c][c] += g;
          if (a >= 0 && c >= 0) { Ar[a][c] -= g; Ar[c][a] -= g; }
        } else if (el.kind === 'C') {
          const b = w * el.value;
          if (a >= 0) Ai[a][a] += b; if (c >= 0) Ai[c][c] += b;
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
          br[k] += el.acMag * Math.cos(rad); bi[k] += el.acMag * Math.sin(rad);
        } else if (el.kind === 'I') {
          const rad = el.acPhase * Math.PI / 180;
          const ir = el.acMag * Math.cos(rad), ii = el.acMag * Math.sin(rad);
          if (a >= 0) { br[a] -= ir; bi[a] -= ii; }
          if (c >= 0) { br[c] += ir; bi[c] += ii; }
        } else if (el.kind === 'E') {
          const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0) { Ar[a][k] += 1; Ar[k][a] += 1; }
          if (c >= 0) { Ar[c][k] -= 1; Ar[k][c] -= 1; }
          if (ca >= 0) Ar[k][ca] -= el.gain; if (cc >= 0) Ar[k][cc] += el.gain;
        } else if (el.kind === 'G') {
          const ca = ni(el.nc1), cc = ni(el.nc2);
          if (a >= 0 && ca >= 0) Ar[a][ca] += el.gain; if (a >= 0 && cc >= 0) Ar[a][cc] -= el.gain;
          if (c >= 0 && ca >= 0) Ar[c][ca] -= el.gain; if (c >= 0 && cc >= 0) Ar[c][cc] += el.gain;
        } else if (el.kind === 'D') {
          const { gd } = diodeEval(nv(a) - nv(c), el.model);
          const bc = w * (el.model.cjo || 0);
          if (a >= 0) { Ar[a][a] += gd; Ai[a][a] += bc; }
          if (c >= 0) { Ar[c][c] += gd; Ai[c][c] += bc; }
          if (a >= 0 && c >= 0) { Ar[a][c] -= gd; Ar[c][a] -= gd; Ai[a][c] -= bc; Ai[c][a] -= bc; }
        } else if (el.kind === 'Q') {
          const ci = ni(el.c), biIdx = ni(el.b), ei = ni(el.e);
          const { gpi, gmu, gm, go } = bjtEval(nv(biIdx) - nv(ei), nv(biIdx) - nv(ci), el.model);
          if (biIdx >= 0) Ar[biIdx][biIdx] += gpi + gmu;
          if (ei >= 0) Ar[ei][ei] += gpi + go + gm;
          if (ci >= 0) Ar[ci][ci] += gmu + go;
          if (biIdx >= 0 && ei >= 0) { Ar[biIdx][ei] -= gpi; Ar[ei][biIdx] -= gpi + gm; }
          if (biIdx >= 0 && ci >= 0) { Ar[biIdx][ci] -= gmu; Ar[ci][biIdx] += gm - gmu; }
          if (ci >= 0 && ei >= 0) { Ar[ci][ei] -= go + gm; Ar[ei][ci] -= go; }
        } else if (el.kind === 'M') {
          const di = ni(el.d), gi = ni(el.g), si = ni(el.s);
          const { gm, gds } = mosEval(nv(gi) - nv(si), nv(di) - nv(si), el.model);
          if (di >= 0) Ar[di][di] += gds; if (si >= 0) Ar[si][si] += gds + gm;
          if (di >= 0 && si >= 0) { Ar[di][si] -= gds + gm; Ar[si][di] -= gds; }
          if (di >= 0 && gi >= 0) Ar[di][gi] += gm;
          if (si >= 0 && gi >= 0) Ar[si][gi] -= gm;
          const bgs = w * (el.model.cgs || 0), bgd = w * (el.model.cgd || 0);
          if (gi >= 0) Ai[gi][gi] += bgs + bgd;
          if (si >= 0) Ai[si][si] += bgs; if (di >= 0) Ai[di][di] += bgd;
          if (gi >= 0 && si >= 0) { Ai[gi][si] -= bgs; Ai[si][gi] -= bgs; }
          if (gi >= 0 && di >= 0) { Ai[gi][di] -= bgd; Ai[di][gi] -= bgd; }
        }
      }
      const sol = solveComplex(Ar, Ai, br, bi);
      for (let k = 0; k < vNodes.length; k++) {
        nodeRe[k].push({ x: f, y: sol.re[vNodes[k].i] });
        nodeIm[k].push({ x: f, y: sol.im[vNodes[k].i] });
      }
      for (let k = 0; k < vBranches.length; k++) {
        const idxB = idx.branchIdx.get(vBranches[k].el.name);
        brRe[k].push({ x: f, y: sol.re[idxB] });
        brIm[k].push({ x: f, y: sol.im[idxB] });
      }
    }

    const series = [], bodeMetrics = {};
    for (let k = 0; k < vNodes.length; k++) {
      const node = vNodes[k].node, expr = 'V(' + node + ')';
      series.push(
        { name: expr + ' real (V)', signal: { expression: expr, quantity: 'voltage', unit: 'V', net: node, component: 'real' }, points: nodeRe[k] },
        { name: expr + ' imaginary (V)', signal: { expression: expr, quantity: 'voltage', unit: 'V', net: node, component: 'imaginary' }, points: nodeIm[k] }
      );
      bodeMetrics[expr] = computeBodeMetrics(nodeRe[k], nodeIm[k]);
    }
    for (let k = 0; k < vBranches.length; k++) {
      const el = vBranches[k].el, expr = 'I(' + el.name + ')';
      series.push(
        { name: expr + ' real (A)', signal: { expression: expr, quantity: 'current', unit: 'A', device: el.name, component: 'real' }, points: brRe[k] },
        { name: expr + ' imaginary (A)', signal: { expression: expr, quantity: 'current', unit: 'A', device: el.name, component: 'imaginary' }, points: brIm[k] }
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

    const initOverrides = new Map();
    for (const el of circuit.elements) {
      if (el.kind === 'V' || el.kind === 'I') initOverrides.set(el.name.toLowerCase(), evalSourceAtTime(el, 0));
    }
    let prev = solveDC(circuit, idx, initOverrides);
    const vNodes = visibleNodes(circuit), vBranches = visibleBranches(idx);
    const nodePoints = vNodes.map(() => []), branchPoints = vBranches.map(() => []);
    const record = (t, vec) => {
      if (t < spec.tstart) return;
      for (let k = 0; k < vNodes.length; k++) nodePoints[k].push({ x: t, y: vec[vNodes[k].i] });
      for (let k = 0; k < vBranches.length; k++) branchPoints[k].push({ x: t, y: vec[idx.branchIdx.get(vBranches[k].el.name)] });
    };
    record(0, prev);

    for (let s = 1; s <= steps; s++) {
      const t = s * dt;
      let cur = Float64Array.from(prev);
      const maxIter = circuit.hasNonlinear ? 25 : 1;
      for (let iter = 0; iter < maxIter; iter++) {
        const A = Array.from({ length: n }, () => new Float64Array(n));
        const b = new Float64Array(n);
        for (let i = 0; i < circuit.nodes.length; i++) A[i][i] += GMIN;
        for (const el of circuit.elements) {
          const a = ni(el.n1), c = ni(el.n2);
          if (el.kind === 'R') {
            const g = 1 / el.value;
            if (a >= 0) A[a][a] += g; if (c >= 0) A[c][c] += g;
            if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; }
          } else if (el.kind === 'C') {
            const geq = el.value / dt;
            const vPrev = (a >= 0 ? prev[a] : 0) - (c >= 0 ? prev[c] : 0);
            const ieq = geq * vPrev;
            if (a >= 0) { A[a][a] += geq; b[a] += ieq; }
            if (c >= 0) { A[c][c] += geq; b[c] -= ieq; }
            if (a >= 0 && c >= 0) { A[a][c] -= geq; A[c][a] -= geq; }
          } else if (el.kind === 'L') {
            const k = idx.branchIdx.get(el.name), req = el.value / dt;
            if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
            if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
            A[k][k] -= req; b[k] -= req * prev[k];
          } else if (el.kind === 'V') {
            const k = idx.branchIdx.get(el.name), val = evalSourceAtTime(el, t);
            if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
            if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
            b[k] += val;
          } else if (el.kind === 'I') {
            const val = evalSourceAtTime(el, t);
            if (a >= 0) b[a] -= val; if (c >= 0) b[c] += val;
          } else if (el.kind === 'E') {
            const k = idx.branchIdx.get(el.name), ca = ni(el.nc1), cc = ni(el.nc2);
            if (a >= 0) { A[a][k] += 1; A[k][a] += 1; }
            if (c >= 0) { A[c][k] -= 1; A[k][c] -= 1; }
            if (ca >= 0) A[k][ca] -= el.gain; if (cc >= 0) A[k][cc] += el.gain;
          } else if (el.kind === 'G') {
            const ca = ni(el.nc1), cc = ni(el.nc2);
            if (a >= 0 && ca >= 0) A[a][ca] += el.gain; if (a >= 0 && cc >= 0) A[a][cc] -= el.gain;
            if (c >= 0 && ca >= 0) A[c][ca] -= el.gain; if (c >= 0 && cc >= 0) A[c][cc] += el.gain;
          }
        }
        if (circuit.hasNonlinear) stampNonlinear(circuit, idx, cur, A, b);
        const next = solveReal(A, b);
        if (!circuit.hasNonlinear) { cur = next; break; }
        let maxDelta = 0;
        for (let i = 0; i < n; i++) {
          let delta = next[i] - cur[i];
          if (i < circuit.nodes.length && Math.abs(delta) > 0.5) delta = Math.sign(delta) * 0.5;
          cur[i] += delta;
          maxDelta = Math.max(maxDelta, Math.abs(delta));
        }
        if (maxDelta < 1e-6) break;
      }
      prev = cur;
      record(t, prev);
    }

    const series = [
      ...vNodes.map(({ node }, k) => ({ name: 'V(' + node + ')', signal: { expression: 'V(' + node + ')', quantity: 'voltage', unit: 'V', net: node, component: 'real' }, points: nodePoints[k] })),
      ...vBranches.map(({ el }, k) => ({ name: 'I(' + el.name + ')', signal: { expression: 'I(' + el.name + ')', quantity: 'current', unit: 'A', device: el.name, component: 'real' }, points: branchPoints[k] }))
    ];
    return { title: 'Transient Analysis', xLabel: 'time (s)', series };
  }

  function simulate(netlistText, path = 'browser-sim.cir') {
    const circuit = parseNetlist(netlistText);
    if (!circuit.elements.length) throw Error('No supported SPICE elements (R, C, L, V, I, E, G, D, Q, M, X) found in netlist.');
    const analyses = circuit.analyses.length ? circuit.analyses : [{ type: 'OP' }];
    const plots = [], tables = [], fields = [], metrics = {};
    for (const analysis of analyses) {
      if (analysis.type === 'OP') {
        tables.push(runOP(circuit).table);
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
      kind: circuit.hasNonlinear ? 'Browser nonlinear SPICE simulation' : 'Browser linear SPICE simulation',
      family: 'spice',
      familyLabel: 'Browser SPICE solver',
      path,
      title: circuit.title,
      spice: true,
      plots,
      tables,
      fields,
      metrics,
      warnings: [...circuit.warnings, 'Browser MNA solver (R/C/L/V/I/E/G/D/Q/M/OpAmp macromodels). Validate final signoff in ngspice or KiCad.']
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
      title: '2nd-Order Sallen-Key Active Filter (TL072 AC)',
      netlist: '* Sallen-Key Butterworth LP with TL072 GBWP macromodel\nV1 in 0 AC 1\nR1 in n1 10k\nR2 n1 n2 10k\nC1 n1 out 2.25n\nC2 n2 0 1.125n\nX1 n2 out out TL072\n.ac dec 50 100 10meg\n.end'
    },
    diode_clamp: {
      title: '1N4148 Diode Clipper / Rectifier (Transient)',
      netlist: '* 1N4148 Diode Half-Wave Rectifier\nV1 in 0 SIN(0 5 1k)\nD1 in out 1N4148\nR1 out 0 1k\nC1 out 0 10u\n.tran 20u 3m\n.end'
    },
    bjt_ce_amp: {
      title: '2N3904 Common-Emitter Amplifier (OP + Small-Signal AC)',
      netlist: '* 2N3904 Common-Emitter Amplifier\nVcc vcc 0 DC 12\nVin in 0 DC 0 AC 1m\nCin in base 10u\nR1 vcc base 47k\nR2 base 0 10k\nRc vcc col 2.2k\nRe emit 0 470\nCe emit 0 100u\nQ1 col base emit 2N3904\n.op\n.ac dec 40 10 10meg\n.end'
    },
    mosfet_switch: {
      title: '2N7002 NMOS Inverter Transfer (DC Sweep)',
      netlist: '* 2N7002 NMOS Low-Side Switch DC Transfer\nVdd vdd 0 DC 5\nVgs gate 0 DC 0\nRd vdd drain 1k\nM1 drain gate 0 2N7002\n.dc Vgs 0 5 0.1\n.end'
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
