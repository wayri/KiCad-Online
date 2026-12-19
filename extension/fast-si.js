/* Browser-native Fast SI & Crosstalk Engine: 2D Cross-Section MoM + Segmented MTL.
 * Estimates multi-conductor [L]/[C], NEXT, FEXT, TDR impedance profile, S21/S11,
 * E/H coupling fields, and 3W/5H neighbor hotspots directly from saved KiCad PCB geometry. */
((root) => {
  "use strict";

  const EPS0 = 8.8541878128e-12; // F/m
  const MU0 = 4e-7 * Math.PI;    // H/m
  const C0_MM_NS = 299.792458;   // mm/ns
  const RHO_CU = 1.7241e-8;      // Ohm*m at 20 C

  const value = item => (item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item);
  const tag = node => (Array.isArray(node) ? String(value(node[0])) : "");
  const child = (node, name) => {
    if (!Array.isArray(node)) return undefined;
    for (let i = 1; i < node.length; i++) {
      const part = node[i];
      if (Array.isArray(part) && String(value(part[0])) === name) return part;
    }
    return undefined;
  };
  const field = (node, name) => { const c = child(node, name); return c ? value(c[1]) : undefined; };
  const num = (v, fb = NaN) => { const n = Number(value(v)); return Number.isFinite(n) ? n : fb; };
  const positive = v => Number.isFinite(v) && v > 0;

  function inferSignalPreset(netName = "") {
    // Prefer an explicit interface over unrelated substrings in qualifiers
    // (e.g. CLK in I2C_CLKMUX_SCL and TXD in UART_TXD).
    const bus = root.KiCadReviewWorkspace?.classifyProtocolNet?.(netName);
    const n = (!bus || bus.implicit ? String(netName || "") : bus.id).toUpperCase();
    if (/PCIE|SATA|SERDES|SGMII|XAUI|MGT|GTX|GTH/.test(n)) {
      return { id: "pcie", label: "PCIe / SerDes", riseTimePs: 50, swingV: 0.8, freqGHz: 4.0, targetZ0: 50, tanD: 0.015 };
    }
    if (/DDR|LPDDR|DQ\d|DQS|DM\d|CK_/.test(n)) {
      return { id: "ddr", label: "DDR Memory", riseTimePs: 80, swingV: 1.2, freqGHz: 1.6, targetZ0: 50, tanD: 0.018 };
    }
    if (/USB|DP_|DM_|D_P|D_N/.test(n)) {
      return { id: "usb", label: "USB High-Speed", riseTimePs: 150, swingV: 0.8, freqGHz: 0.48, targetZ0: 45, tanD: 0.02 };
    }
    if (/ETH|RGMII|RMII|GMII|MII|MDI|TXD|RXD/.test(n)) {
      return { id: "eth", label: "Ethernet / RGMII", riseTimePs: 200, swingV: 2.5, freqGHz: 0.125, targetZ0: 50, tanD: 0.02 };
    }
    if (/SPI|QSPI|OSPI|I2S|SDIO|SD_|CLK|SCK|MCLK|SCLK/.test(n)) {
      return { id: "spi", label: "SPI / Clock", riseTimePs: 350, swingV: 3.3, freqGHz: 0.1, targetZ0: 50, tanD: 0.02 };
    }
    if (/I2C|I3C|SMBUS|SDA|SCL|CAN|UART|TX|RX|RS485|RS422|RS232|^LIN$/.test(n)) {
      return { id: "serial", label: "Serial / Control", riseTimePs: 1500, swingV: 3.3, freqGHz: 0.01, targetZ0: 50, tanD: 0.02 };
    }
    return { id: "cmos", label: "Digital CMOS", riseTimePs: 250, swingV: 3.3, freqGHz: 0.5, targetZ0: 50, tanD: 0.02 };
  }

  // Solve dense N x N linear system A * X = B (multiple RHS) using Gaussian elimination with partial pivoting.
  function solveLinear(A, B, n, m) {
    const M = new Float64Array(A);
    const R = new Float64Array(B);
    for (let col = 0; col < n; col++) {
      let pivotRow = col, maxVal = Math.abs(M[col * n + col]);
      for (let r = col + 1; r < n; r++) {
        const v = Math.abs(M[r * n + col]);
        if (v > maxVal) { maxVal = v; pivotRow = r; }
      }
      if (!(maxVal > 1e-18)) return null;
      if (pivotRow !== col) {
        for (let c = col; c < n; c++) {
          const tmp = M[col * n + c]; M[col * n + c] = M[pivotRow * n + c]; M[pivotRow * n + c] = tmp;
        }
        for (let k = 0; k < m; k++) {
          const tmp = R[col * m + k]; R[col * m + k] = R[pivotRow * m + k]; R[pivotRow * m + k] = tmp;
        }
      }
      const diag = M[col * n + col];
      for (let r = col + 1; r < n; r++) {
        const factor = M[r * n + col] / diag;
        if (factor === 0) continue;
        for (let c = col + 1; c < n; c++) M[r * n + c] -= factor * M[col * n + c];
        for (let k = 0; k < m; k++) R[r * m + k] -= factor * R[col * m + k];
      }
    }
    const X = new Float64Array(n * m);
    for (let r = n - 1; r >= 0; r--) {
      const diag = M[r * n + r];
      for (let k = 0; k < m; k++) {
        let sum = R[r * m + k];
        for (let c = r + 1; c < n; c++) sum -= M[r * n + c] * X[c * m + k];
        X[r * m + k] = sum / diag;
      }
    }
    return X;
  }

  /**
   * Lightweight 2D Cross-Section Method-of-Moments (MoM / BEM) solver for two coupled
   * rectangular finite-thickness conductors above 1 (microstrip) or between 2 (stripline) planes.
   * Estimates [C], [L], Z0, Zeven, Zodd, Zdiff, Kc, Kl, Kb (NEXT), Kf (FEXT), vp.
   */
  const globalMomCache = new Map();
  function solveCached(params) {
    // Include copper, dielectric split and mask, even across successive board loads.
    const key = JSON.stringify(params);
    if (globalMomCache.has(key)) return globalMomCache.get(key);
    const result = solveCrossSectionMoM(params);
    momCacheSet(key, result);
    return result;
  }
  function momCacheSet(key, val) {
    if (globalMomCache.size >= 2048) {
      const firstKey = globalMomCache.keys().next().value;
      globalMomCache.delete(firstKey);
    }
    globalMomCache.set(key, val);
  }

  function solveCrossSectionMoM({
    w1Mm, w2Mm = w1Mm, gapMm, heightMm, copperMm = 0.035, er = 4.2,
    topology = "microstrip", upperHeightMm = null, lowerHeightMm = null,
    mask = null, broadside = false, verticalSepMm = null, shieldWidthMm = 0
  }) {
    if (!positive(w1Mm) || !positive(w2Mm) || !positive(heightMm) || !positive(er)) return null;
    const t = Math.max(0.005, Math.min(copperMm || 0.035, heightMm * 0.6));
    const s = Math.max(0.02, gapMm);
    const isStripline = topology === "symmetric-stripline" || topology === "asymmetric-stripline";
    const h1 = isStripline && positive(lowerHeightMm) ? lowerHeightMm : heightMm;
    const h2 = isStripline && positive(upperHeightMm) ? upperHeightMm : heightMm;
    const b = isStripline ? (h1 + h2 + t) : heightMm;

    // Discretize each conductor perimeter (4 sides) into panels: 4 top, 4 bottom, 2 left, 2 right = 12 panels/conductor (24x24 system -> < 0.4 ms!)
    const panels = [];
    const addRectPanels = (cx, yBot, w, h, condIdx) => {
      const nH = 4, nV = 2;
      const dx = w / nH, dy = h / nV;
      for (let i = 0; i < nH; i++) {
        panels.push({ x: cx - w / 2 + (i + 0.5) * dx, y: yBot, len: dx, cond: condIdx });
        panels.push({ x: cx - w / 2 + (i + 0.5) * dx, y: yBot + h, len: dx, cond: condIdx });
      }
      for (let i = 0; i < nV; i++) {
        panels.push({ x: cx - w / 2, y: yBot + (i + 0.5) * dy, len: dy, cond: condIdx });
        panels.push({ x: cx + w / 2, y: yBot + (i + 0.5) * dy, len: dy, cond: condIdx });
      }
    };

    const y1 = h1;
    const y2 = broadside && positive(verticalSepMm) ? Math.min(b - t - 0.01, h1 + verticalSepMm) : h1;
    const x1 = 0;
    const x2 = broadside ? gapMm : (w1Mm / 2 + s + w2Mm / 2);
    addRectPanels(x1, y1, w1Mm, t, 0);
    addRectPanels(x2, y2, w2Mm, t, 1);
    const hasShield = !broadside && positive(shieldWidthMm) && shieldWidthMm < s * 0.85;
    if (hasShield) {
      const xShield = w1Mm / 2 + s * 0.5;
      addRectPanels(xShield, y1, shieldWidthMm, t, 2);
    }

    const N = panels.length;
    const P = new Float64Array(N * N);
    const twoPi = 2 * Math.PI;

    // Exact 2D electrostatic Green's function:
    // - Microstrip (1 plane at y=0): exact single image
    // - Stripline (2 planes at y=0, y=b): exact analytical conformal-mapping Green's function
    const green = (xi, yi, xj, yj, lenJ, same) => {
      const dx = Math.abs(xi - xj);
      if (isStripline) {
        const piOverB = Math.PI / b;
        if (same) {
          const sinY = Math.max(1e-6, Math.sin(piOverB * yi));
          return (1 + Math.log(Math.max(1e-6, (4 * b * sinY) / (Math.PI * Math.max(1e-6, lenJ))))) / twoPi;
        }
        const arg = piOverB * dx;
        if (arg > 20) {
          // Asymptotic expansion avoids cosh overflow for large dx/b
          const e = Math.exp(-arg);
          const num = 1 - 2 * e * Math.cos(piOverB * (yi + yj));
          const den = 1 - 2 * e * Math.cos(piOverB * (yi - yj));
          return Math.log(Math.max(1e-12, num / Math.max(1e-12, den))) / (4 * Math.PI);
        }
        const ch = Math.cosh(arg);
        const num = Math.max(1e-12, ch - Math.cos(piOverB * (yi + yj)));
        const den = Math.max(1e-12, ch - Math.cos(piOverB * (yi - yj)));
        return Math.log(num / den) / (4 * Math.PI);
      }
      let val = same
        ? (1 - Math.log(Math.max(1e-6, lenJ * 0.5))) / twoPi
        : -Math.log(Math.max(1e-6, Math.hypot(dx, yi - yj))) / twoPi;
      val += Math.log(Math.max(1e-6, Math.hypot(dx, yi + yj))) / twoPi;
      return val;
    };

    for (let i = 0; i < N; i++) {
      const pi = panels[i];
      for (let j = 0; j < N; j++) {
        const pj = panels[j];
        P[i * N + j] = green(pi.x, pi.y, pj.x, pj.y, pj.len, i === j);
      }
    }

    // RHS: column 0 -> V1=1, V2=0 (V_shield=0); column 1 -> V1=0, V2=1 (V_shield=0)
    const RHS = new Float64Array(N * 2);
    for (let i = 0; i < N; i++) {
      if (panels[i].cond < 2) RHS[i * 2 + panels[i].cond] = 1;
    }
    const Q = solveLinear(P, RHS, N, 2);
    if (!Q) return null;

    // Free-space capacitance matrix [C0] (F/m) (grounding shield conductor 2 at V=0)
    let c0_11 = 0, c0_12 = 0, c0_21 = 0, c0_22 = 0;
    for (let i = 0; i < N; i++) {
      const q0 = Q[i * 2] * EPS0;
      const q1 = Q[i * 2 + 1] * EPS0;
      if (panels[i].cond === 0) { c0_11 += q0; c0_12 += q1; }
      else if (panels[i].cond === 1) { c0_21 += q0; c0_22 += q1; }
    }
    const c0_m = 0.5 * (c0_12 + c0_21); // negative mutual capacitance
    const detC0 = c0_11 * c0_22 - c0_m * c0_m;
    if (!(detC0 > 0)) return null;

    // Exact inductance matrix [L] = mu0 * eps0 * [C0]^-1 (H/m)
    const scaleL = (MU0 * EPS0) / detC0;
    const L11 = c0_22 * scaleL;
    const L22 = c0_11 * scaleL;
    const L12 = -c0_m * scaleL; // positive mutual inductance

    // Effective dielectric filling:
    // - Stripline: homogeneous dielectric => erEffEven = erEffOdd = er (physically zero modal velocity mismatch => FEXT ~ 0)
    // - Microstrip: Kirschning & Jansen (1984) validated closed-form even/odd modal permittivities + solder mask loading
    let erEffEven = er, erEffOdd = er;
    if (!isStripline) {
      const u = Math.max(0.05, (0.5 * (w1Mm + w2Mm)) / h1);
      const g = Math.max(0.01, s / h1);
      // Hammerstad-Jensen single-line bare effective permittivity
      const aU = 1 + (1 / 49) * Math.log((Math.pow(u, 4) + Math.pow(u / 52, 2)) / (Math.pow(u, 4) + 0.432))
        + (1 / 18.7) * Math.log(1 + Math.pow(u / 18.1, 3));
      const bEr = 0.564 * Math.pow((er - 0.9) / (er + 3), 0.053);
      const erBare = 0.5 * (er + 1) + 0.5 * (er - 1) * Math.pow(1 + 10 / u, -aU * bEr);
      // Kirschning & Jansen even-mode permittivity
      const v = (u * (20 + g * g)) / (10 + g * g) + g * Math.exp(-g);
      const aE = 1 + (1 / 49) * Math.log((Math.pow(v, 4) + Math.pow(v / 52, 2)) / (Math.pow(v, 4) + 0.432))
        + (1 / 18.7) * Math.log(1 + Math.pow(v / 18.1, 3));
      let erEvenBare = 0.5 * (er + 1) + 0.5 * (er - 1) * Math.pow(1 + 10 / Math.max(0.05, v), -aE * bEr);
      // Kirschning & Jansen odd-mode permittivity
      const aO = 0.7287 * (erBare - 0.5 * (er + 1)) * (1 - Math.exp(-0.179 * u));
      const bO = (0.747 * er) / (0.15 + er);
      const cO = bO - (bO - 0.207) * Math.exp(-0.414 * u);
      const dO = 0.593 + 0.694 * Math.exp(-0.562 * u);
      let erOddBare = (0.5 * (er + 1) + aO - erBare) * Math.exp(-cO * Math.pow(g, dO)) + erBare;
      // Ensure physical ordering: 1 <= erOddBare <= erBare <= erEvenBare <= er
      erEvenBare = Math.max(erBare, Math.min(er, erEvenBare));
      erOddBare = Math.max(1, Math.min(erBare, erOddBare));
      erEffEven = erEvenBare;
      erEffOdd = erOddBare;
      if (mask && positive(mask.thicknessMm) && mask.er > 1) {
        const maskFill = 1 - Math.exp(-1.55 * mask.thicknessMm / h1);
        const airShareEven = er > 1 ? Math.max(0, (er - erEvenBare) / (er - 1)) : 0;
        const airShareOdd = er > 1 ? Math.max(0, (er - erOddBare) / (er - 1)) : 0;
        const gapFill = 1 - Math.exp(-1.8 * mask.thicknessMm / Math.max(s, 0.04));
        erEffEven = Math.min(er, erEvenBare + (mask.er - 1) * maskFill * airShareEven);
        erEffOdd = Math.min(er, erOddBare + (mask.er - 1) * Math.max(maskFill, 0.55 * gapFill) * airShareOdd);
      }
    }

    // Dielectric capacitance matrix [C] using modal permittivity weighting
    const cEven0 = c0_11 + c0_m; // positive
    const cOdd0 = c0_11 - c0_m;  // positive
    const cEven = cEven0 * erEffEven;
    const cOdd = cOdd0 * erEffOdd;
    const C11 = 0.5 * (cEven + cOdd);
    const C22 = (c0_22 / Math.max(1e-18, c0_11)) * C11;
    const C12 = 0.5 * (cEven - cOdd); // negative

    const kl = Math.max(0, Math.min(0.95, L12 / Math.sqrt(L11 * L22)));
    const kc = Math.max(0, Math.min(0.95, Math.abs(C12) / Math.sqrt(C11 * C22)));
    const z0_1 = Math.sqrt(L11 / C11);
    const z0_2 = Math.sqrt(L22 / C22);
    const zEven = Math.sqrt((L11 + L12) / Math.max(1e-18, cEven));
    const zOdd = Math.sqrt(Math.max(1e-18, L11 - L12) / Math.max(1e-18, cOdd));
    const erEff = 0.5 * (erEffEven + erEffOdd);
    const vpMmNs = C0_MM_NS / Math.sqrt(erEff);

    // Exact backward (NEXT) and forward (FEXT) coupling factors
    const kb = 0.25 * (kc + kl);
    const kf = 0.5 * (kc - kl);

    return {
      z0Ohm: z0_1,
      victimZ0Ohm: z0_2,
      zEvenOhm: zEven,
      zOddOhm: zOdd,
      zDiffOhm: 2 * zOdd,
      erEff,
      erEffEven,
      erEffOdd,
      vpMmNs,
      vpEvenMmNs: C0_MM_NS / Math.sqrt(erEffEven),
      vpOddMmNs: C0_MM_NS / Math.sqrt(erEffOdd),
      L11NhMm: L11 * 1e6,
      L12NhMm: L12 * 1e6,
      C11PfMm: C11 * 1e9,
      C12PfMm: Math.abs(C12) * 1e9,
      kl,
      kc,
      kb,
      kf
    };
  }

  const astExtractCache = new WeakMap();
  // Keep the complete polygon private. The capped points array is only for display.
  const fillCoordinates = new WeakMap();
  const blockStride = 128; // 64 edges per block, two coordinates per vertex
  function coversPoint(zone, x, y) {
    const [xmin, ymin, xmax, ymax] = zone.box;
    if (x < xmin || x > xmax || y < ymin || y > ymax) return false;
    const fill = fillCoordinates.get(zone);
    const { xy } = fill;
    // Build only for queried pours. Include each block's incoming edge in its range.
    if (!fill.ranges) {
      const ranges = [];
      for (let start = 0; start < xy.length; start += blockStride) {
        let low = xy[(start || xy.length) - 1], high = low;
        const end = Math.min(start + blockStride, xy.length);
        for (let i = start + 1; i < end; i += 2) {
          low = Math.min(low, xy[i]);
          high = Math.max(high, xy[i]);
        }
        ranges.push(low, high);
      }
      fill.ranges = ranges;
    }
    let inside = false;
    for (let start = 0, k = 0; start < xy.length; start += blockStride, k += 2) {
      if (y < fill.ranges[k] || y >= fill.ranges[k + 1]) continue;
      const end = Math.min(start + blockStride, xy.length);
      for (let i = start, j = (start || xy.length) - 2; i < end; j = i, i += 2) {
        const y0 = xy[j + 1], y1 = xy[i + 1];
        if ((y0 > y) === (y1 > y)) continue;
        if (x < xy[j] + (y - y0) * (xy[i] - xy[j]) / (y1 - y0)) inside = !inside;
      }
    }
    return inside;
  }
  function extractTracksAndStackup(ast) {
    if (ast && typeof ast === "object" && astExtractCache.has(ast)) return astExtractCache.get(ast);
    const ti = root.KiCadTraceImpedance || (typeof require === "function" ? require("./trace-impedance.js") : null);
    const nets = new Map();
    const tracks = [];
    const vias = [];
    const zones = [];
    const pads = [];
    const stackup = ti?.readStackup ? ti.readStackup(ast) : null;
    const allCopperLayers = (stackup?.layers || []).map(l => l.name);
    for (const node of ast) {
      const t = tag(node);
      if (t === "net") {
        const id = field(node, "id") ?? value(node[1]);
        const name = value(node[2]) ?? "";
        if (id != null) nets.set(String(id), String(name));
      } else if (t === "via") {
        const at = child(node, "at");
        const x = num(at?.[1]), y = num(at?.[2]);
        const netRaw = field(node, "net");
        const netId = netRaw != null ? String(netRaw) : "";
        const drillMm = num(field(node, "drill"), 0.3);
        const sizeMm = num(field(node, "size"), Math.max(0.6, drillMm * 2));
        const layers = (child(node, "layers") || []).slice(1).map(value).filter(l => typeof l === "string" && l.endsWith(".Cu"));
        if (Number.isFinite(x) && Number.isFinite(y) && layers.length >= 1) {
          vias.push({ x, y, drillMm, sizeMm, fromLayer: layers[0], toLayer: layers[layers.length - 1], netId });
        }
      } else if (t === "footprint") {
        const fpAt = child(node, "at");
        const fx = num(fpAt?.[1], 0), fy = num(fpAt?.[2], 0);
        const fAng = -(num(fpAt?.[3], 0)) * Math.PI / 180;
        const cosA = Math.cos(fAng), sinA = Math.sin(fAng);
        const refProp = node.find(c => (tag(c) === "property" && value(c[1]) === "Reference") || (tag(c) === "fp_text" && value(c[1]) === "reference"));
        const ref = refProp ? String(value(refProp[2]) || "") : "";
        for (const pNode of node) {
          if (tag(pNode) !== "pad") continue;
          const netNode = child(pNode, "net");
          if (!netNode) continue;
          const netId = value(netNode[1]) != null ? String(value(netNode[1])) : "";
          const netNameInline = value(netNode[2]) != null ? String(value(netNode[2])) : "";
          const pAt = child(pNode, "at");
          const lx = num(pAt?.[1], 0), ly = num(pAt?.[2], 0);
          const x = fx + lx * cosA - ly * sinA;
          const y = fy + lx * sinA + ly * cosA;
          const sz = child(pNode, "size");
          const wMm = Math.max(0.05, num(sz?.[1], 0.5)), hMm = Math.max(0.05, num(sz?.[2], wMm));
          const shape = String(value(pNode[3]) || "rect");
          const padType = String(value(pNode[2]) || "smd");
          const rawLayers = (child(pNode, "layers") || []).slice(1).map(value);
          const padLayers = rawLayers.includes("*.Cu")
            ? (allCopperLayers.length ? allCopperLayers.slice() : ["F.Cu", "B.Cu"])
            : rawLayers.filter(l => typeof l === "string" && l.endsWith(".Cu"));
          if (!padLayers.length) continue;
          const drillNode = child(pNode, "drill");
          const isOvalDrill = drillNode && String(value(drillNode[1])) === "oval";
          const drillMm = drillNode ? num(drillNode[isOvalDrill ? 2 : 1], 0) : 0;
          const shapeFactor = shape === "circle" || shape === "oval" ? Math.PI / 4 : shape === "roundrect" ? 0.92 : 1.0;
          const areaMm2 = Math.max(0.01, wMm * hMm * shapeFactor - (drillMm > 0 ? Math.PI * (drillMm * 0.5) ** 2 : 0));
          pads.push({ x, y, wMm, hMm, areaMm2, drillMm, shape, padType, layers: padLayers, layer: padLayers[0], netId, netNameInline, ref });
        }
      } else if (t === "segment") {
        const st = child(node, "start"), en = child(node, "end");
        const x1 = num(st?.[1]), y1 = num(st?.[2]), x2 = num(en?.[1]), y2 = num(en?.[2]);
        const widthMm = num(field(node, "width"), 0.2);
        const layer = String(field(node, "layer") || "");
        const netRaw = field(node, "net");
        const netId = netRaw != null ? String(netRaw) : "";
        const uuid = String(field(node, "uuid") || field(node, "tstamp") || "");
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (Number.isFinite(x1) && Number.isFinite(y1) && Number.isFinite(x2) && Number.isFinite(y2) && len > 1e-4 && layer.endsWith(".Cu")) {
          tracks.push({ x1, y1, x2, y2, len, ux: (x2 - x1) / len, uy: (y2 - y1) / len, widthMm, layer, netId, uuid });
        }
      } else if (t === "zone" && !child(node, "keepout")) {
        const netRaw = field(node, "net");
        const netId = netRaw != null ? String(netRaw) : "";
        const fallbackLayer = String(field(node, "layer") || (child(node, "layers") || []).slice(1).map(value).find(l => typeof l === "string" && l.endsWith(".Cu")) || "");
        const uuid = String(field(node, "uuid") || field(node, "tstamp") || "");
        for (const fill of node.filter(item => tag(item) === "filled_polygon")) {
          const layer = String(field(fill, "layer") || fallbackLayer);
          if (!layer.endsWith(".Cu")) continue;
          const ptsNode = child(fill, "pts");
          if (!Array.isArray(ptsNode)) continue;
          const pts = [];
          const xy = ptsNode[1] instanceof Float64Array ? ptsNode[1] : [];
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
          if (ptsNode[1] instanceof Float64Array) {
            const arr = ptsNode[1];
            for (let i = 0; i + 1 < arr.length; i += 2) {
              const x = arr[i], y = arr[i + 1];
              if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
              if (pts.length < 256) pts.push([x, y]);
              count++;
            }
          } else {
            for (let i = 1; i < ptsNode.length; i++) {
              if (tag(ptsNode[i]) === "xy") {
                const x = Number(value(ptsNode[i][1])), y = Number(value(ptsNode[i][2]));
                if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
                if (pts.length < 256) pts.push([x, y]);
                xy.push(x, y);
                count++;
              }
            }
          }
          if (count < 3) continue;
          const spanX = maxX - minX, spanY = maxY - minY;
          if (!(spanX > 1e-3) || !(spanY > 1e-3)) continue;
          const horiz = spanX >= spanY;
          const x1 = horiz ? minX : (minX + maxX) * 0.5, y1 = horiz ? (minY + maxY) * 0.5 : minY;
          const x2 = horiz ? maxX : (minX + maxX) * 0.5, y2 = horiz ? (minY + maxY) * 0.5 : maxY;
          const len = Math.hypot(x2 - x1, y2 - y1);
          const widthMm = Math.max(0.2, Math.min(spanX, spanY));
          if (len > 1e-4) {
            let area2 = 0;
            for (let i = 0, j = xy.length - 2; i < xy.length; j = i, i += 2) {
              area2 += xy[j] * xy[i + 1] - xy[i] * xy[j + 1];
            }
            const areaMm2 = Math.max(0.01, Math.abs(area2) * 0.5);
            tracks.push({ x1, y1, x2, y2, len, ux: (x2 - x1) / len, uy: (y2 - y1) / len, widthMm, layer, netId, uuid, isZone: true });
            const zone = { points: pts, box: [minX, minY, maxX, maxY], x1, y1, x2, y2, len, ux: (x2 - x1) / len, uy: (y2 - y1) / len, widthMm, areaMm2, layer, netId };
            fillCoordinates.set(zone, { xy });
            zones.push(zone);
          }
        }
      }
    }
    for (const tr of tracks) tr.netName = nets.get(tr.netId) || tr.netId || "";
    for (const v of vias) v.netName = nets.get(v.netId) || v.netId || "";
    for (const z of zones) z.netName = nets.get(z.netId) || z.netId || "";
    for (const p of pads) p.netName = nets.get(p.netId) || p.netNameInline || p.netId || "";
    const out = { nets, tracks, vias, zones, pads, stackup, ti };
    if (ast && typeof ast === "object") astExtractCache.set(ast, out);
    return out;
  }

  function layerGeometry(stackup, layerName, assumedCopperMm = 0.035, assumedEr = 4.2) {
    const layers = stackup?.layers || [];
    const idx = layers.findIndex(l => l.name === layerName);
    const outer = idx <= 0 || idx === layers.length - 1;
    let heightMm = 0.18, er = assumedEr, upperHeightMm = null, lowerHeightMm = null;
    let copperMm = positive(layers[idx]?.thicknessMm) ? layers[idx].thicknessMm : assumedCopperMm;
    const mask = idx === 0 ? stackup?.topMask || null : idx === layers.length - 1 ? stackup?.bottomMask || null : null;
    if (idx >= 0 && stackup?.gaps?.length) {
      const gapBelow = stackup.gaps[idx]?.reduce((s, p) => s + (positive(p.thicknessMm) ? p.thicknessMm : 0), 0) || 0;
      const gapAbove = idx > 0 ? (stackup.gaps[idx - 1]?.reduce((s, p) => s + (positive(p.thicknessMm) ? p.thicknessMm : 0), 0) || 0) : 0;
      const erBelow = stackup.gaps[idx]?.find(p => positive(p.er))?.er || assumedEr;
      const erAbove = idx > 0 ? (stackup.gaps[idx - 1]?.find(p => positive(p.er))?.er || assumedEr) : assumedEr;
      if (outer) {
        heightMm = idx === 0 ? (gapBelow || 0.18) : (gapAbove || 0.18);
        er = idx === 0 ? erBelow : erAbove;
      } else {
        upperHeightMm = gapAbove || 0.18;
        lowerHeightMm = gapBelow || 0.18;
        heightMm = upperHeightMm + lowerHeightMm + copperMm;
        er = (erAbove * lowerHeightMm + erBelow * upperHeightMm) / (upperHeightMm + lowerHeightMm);
      }
    }
    const topology = outer ? "microstrip" : (Math.abs((upperHeightMm || 0) - (lowerHeightMm || 0)) < 0.02 ? "symmetric-stripline" : "asymmetric-stripline");
    return { layer: layerName, layerIndex: idx, outer, topology, heightMm, upperHeightMm, lowerHeightMm, copperMm, er, mask };
  }

  function scanCoupledNeighbors(tracks, aggressorNet, stackup, { searchRadiusMm = null, includeBroadside = true, ignorePowerPlanes = true } = {}) {
    const aggTracks = tracks.filter(t => t.netName === aggressorNet);
    if (!aggTracks.length) return { aggTracks: [], windows: [], radiusMm: searchRadiusMm || 1.0 };

    const layers = stackup?.layers || [];
    const layerIdxMap = new Map(layers.map((l, i) => [l.name, i]));
    const firstGeom = layerGeometry(stackup, aggTracks[0].layer);
    const radiusMm = positive(searchRadiusMm) ? searchRadiusMm : Math.max(0.8, Math.min(4.0, 5 * (firstGeom.outer ? firstGeom.heightMm : Math.min(firstGeom.upperHeightMm || 0.18, firstGeom.lowerHeightMm || 0.18))));

    // Build spatial hash of non-aggressor tracks
    const cell = Math.max(1.0, radiusMm);
    const grid = new Map();
    const isPowerNet = name => /^(?:GND|AGND|DGND|PGND|VSS|VCC|VDD|\+\d|\-\d|3V3|5V|12V|1V8|2V5|VBAT)/i.test(name);
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      if (!tr.netName || tr.netName === aggressorNet) continue;
      if (ignorePowerPlanes && isPowerNet(tr.netName)) continue;
      const minX = Math.floor((Math.min(tr.x1, tr.x2) - tr.widthMm) / cell);
      const maxX = Math.floor((Math.max(tr.x1, tr.x2) + tr.widthMm) / cell);
      const minY = Math.floor((Math.min(tr.y1, tr.y2) - tr.widthMm) / cell);
      const maxY = Math.floor((Math.max(tr.y1, tr.y2) + tr.widthMm) / cell);
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cy = minY; cy <= maxY; cy++) {
          const key = `${cx},${cy}`;
          let bucket = grid.get(key);
          if (!bucket) { bucket = []; grid.set(key, bucket); }
          bucket.push(i);
        }
      }
    }

    const windows = [];
    const seenPair = new Set();
    for (let ai = 0; ai < aggTracks.length; ai++) {
      const a = aggTracks[ai];
      const aIdx = layerIdxMap.get(a.layer);
      const minX = Math.floor((Math.min(a.x1, a.x2) - radiusMm - a.widthMm) / cell);
      const maxX = Math.floor((Math.max(a.x1, a.x2) + radiusMm + a.widthMm) / cell);
      const minY = Math.floor((Math.min(a.y1, a.y2) - radiusMm - a.widthMm) / cell);
      const maxY = Math.floor((Math.max(a.y1, a.y2) + radiusMm + a.widthMm) / cell);
      const checked = new Set();
      for (let cx = minX; cx <= maxX; cx++) {
        for (let cy = minY; cy <= maxY; cy++) {
          const bucket = grid.get(`${cx},${cy}`);
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi++) {
            const vi = bucket[bi];
            if (checked.has(vi)) continue;
            checked.add(vi);
            const v = tracks[vi];
            const sameLayer = v.layer === a.layer;
            let broadside = false;
            if (!sameLayer) {
              if (!includeBroadside || aIdx == null) continue;
              const vIdx = layerIdxMap.get(v.layer);
              if (vIdx == null || Math.abs(vIdx - aIdx) !== 1) continue;
              // Broadside coupling only if both are signal layers (no plane between)
              broadside = true;
            }
            // Parallel check: |cos theta| >= 0.90 (within ~25 deg)
            const dot = a.ux * v.ux + a.uy * v.uy;
            if (Math.abs(dot) < 0.90) continue;
            // Project victim endpoints onto aggressor coordinate frame
            const p1 = (v.x1 - a.x1) * a.ux + (v.y1 - a.y1) * a.uy;
            const p2 = (v.x2 - a.x1) * a.ux + (v.y2 - a.y1) * a.uy;
            const ovStart = Math.max(0, Math.min(p1, p2));
            const ovEnd = Math.min(a.len, Math.max(p1, p2));
            const overlapMm = ovEnd - ovStart;
            if (!(overlapMm >= 0.15)) continue;
            // Lateral separation at overlap midpoint
            const midT = 0.5 * (ovStart + ovEnd);
            const ax = a.x1 + a.ux * midT, ay = a.y1 + a.uy * midT;
            const projV = Math.max(0, Math.min(v.len, (ax - v.x1) * v.ux + (ay - v.y1) * v.uy));
            const vx = v.x1 + v.ux * projV, vy = v.y1 + v.uy * projV;
            const centerDistMm = Math.hypot(vx - ax, vy - ay);
            const edgeGapMm = broadside ? centerDistMm : Math.max(0.02, centerDistMm - 0.5 * (a.widthMm + v.widthMm));
            if (edgeGapMm > radiusMm) continue;
            const pairKey = `${ai}:${vi}`;
            if (seenPair.has(pairKey)) continue;
            seenPair.add(pairKey);
            const aggStart = [a.x1 + a.ux * ovStart, a.y1 + a.uy * ovStart];
            const aggEnd = [a.x1 + a.ux * ovEnd, a.y1 + a.uy * ovEnd];
            // Project aggStart/aggEnd onto victim line
            const vt0 = Math.max(0, Math.min(v.len, (aggStart[0] - v.x1) * v.ux + (aggStart[1] - v.y1) * v.uy));
            const vt1 = Math.max(0, Math.min(v.len, (aggEnd[0] - v.x1) * v.ux + (aggEnd[1] - v.y1) * v.uy));
            const vicStart = [v.x1 + v.ux * vt0, v.y1 + v.uy * vt0];
            const vicEnd = [v.x1 + v.ux * vt1, v.y1 + v.uy * vt1];
            windows.push({
              aggressorNet,
              victimNet: v.netName, aggIndex:ai, vicIndex:vi, victimZone:v.isZone, parallel:Math.abs(dot),
              aggressorLayer: a.layer,
              victimLayer: v.layer,
              broadside,
              aggWidthMm: a.widthMm,
              vicWidthMm: v.widthMm,
              edgeGapMm,
              centerDistMm,
              overlapMm,
              aggStart, aggEnd,
              vicStart, vicEnd,
              midpoint: [0.5 * (ax + vx), 0.5 * (ay + vy)]
            });
            if (windows.length >= 2500) break;
          }
          if (windows.length >= 2500) break;
        }
        if (windows.length >= 2500) break;
      }
      if (windows.length >= 2500) break;
    }
    return { aggTracks, windows, radiusMm };
  }

  /**
   * Main Fast SI & Crosstalk Analysis Entrypoint.
   * Highly automated (infers preset, stackup, terminations, and radius), with full manual overrides.
   */
  function autoPartner(names, net) {
    const ws = root.KiCadReviewWorkspace || (typeof require === "function" ? require("./review-workspace.js") : null);
    if (!ws?.differentialPartner) return "";
    const entries = [...new Set(names)].map(name => ({name, id:name, kind:"pcb"}));
    const primary = entries.find(n => n.name === net);
    const other = ws.differentialPartner(entries, primary);
    return other && ws.differentialPartner(entries, other) === primary ? other.name : "";
  }

  function lineTarget(net, mate, options = {}) {
    const pair = Boolean(mate);
    const key = pair ? "zdiff" : "z0";
    const profile = options.tuningProfile;
    const manual = pair ? options.targetZdiff : options.targetZ0;
    const tuned = profile?.kind === (pair ? "differential" : "single-ended") && positive(profile.targetOhms);
    const guide = options.protocol?.[key];
    const useGuide = !positive(manual) && !tuned && positive(guide?.[0]) && guide[1] > guide[0];
    const nominal = positive(manual) ? manual : tuned ? profile.targetOhms : useGuide ? (guide[0]+guide[1])/2 :
      inferSignalPreset(net).targetZ0 * (pair ? 2 : 1);
    const tolerance = positive(options.tolerancePct) && options.tolerancePct < 100 ? options.tolerancePct :
      useGuide ? (guide[1]-guide[0])*50/nominal : 10;
    const source = positive(manual) ? "Manual" : tuned ? "KiCad · "+profile.name :
      useGuide ? options.protocol.label : "Estimated target";
    return {nominal, tolerance, source, low:nominal*(1-tolerance/100), high:nominal*(1+tolerance/100)};
  }

  function analyze(ast, options = {}) {
    if (!Array.isArray(ast)) throw new Error("A parsed KiCad PCB AST is required for Fast SI.");
    const {tracks} = extractTracksAndStackup(ast);
    const names = new Set(tracks.filter(t=>!t.isZone).map(t=>t.netName));
    const net = String(options.net || "").trim();
    const mate = options.pairNet ?? autoPartner(names, net);
    if (mate && (mate === net || !names.has(mate) || !names.has(net))) throw Error("Select two distinct routed nets.");
    const target = lineTarget(net, mate, options);
    const settings = {...options, net, pairNet:mate, targetZ0:mate ? options.targetZ0 : target.nominal};
    const result = analyzeLeg(ast, settings);
    let sections = result.tdrSegments.filter(s=>s.solved);
    if (mate) {
      // Screen each leg against external nets independently. Never add the
      // opposing signals as if their timing and direction were known.
      const other = analyzeLeg(ast, {...settings, net:mate, pairNet:net, ...result.inputs, collectPair:false});
      const a = result.summary, b = other.summary;
      sections = result.coupled;
      result.pair = {
        mate, lengthSkewMm:Math.abs(a.aggressorLengthMm-b.aggressorLengthMm),
        delaySkewPs:Math.abs(a.aggressorDelayPs-b.aggressorDelayPs),
        viaCounts:[result.aggressorVias.length,other.aggressorVias.length],
        lengths:[a.aggressorLengthMm,b.aggressorLengthMm], sections
      };
      const byVictim = new Map();
      for (const victim of [...result.victims,...other.victims]) {
        if (!byVictim.has(victim.net) || victim.totalMv > byVictim.get(victim.net).totalMv) byVictim.set(victim.net,victim);
      }
      result.victims = [...byVictim.values()].sort((x,y)=>y.totalMv-x.totalMv);
      a.victimCount=result.victims.length;
      for (const k of ["peakNextMv","peakFextMv","peakNextDb","peakFextDb","peakNextPct","peakFextPct","peakTotalMv"]) a[k]=Math.max(a[k],b[k]);
      for (const k of ["windowCount","rule2WViolations","rule3WViolations","rule5HViolations","activeSpacingViolations","planeVoidCount","shieldedCount","uncheckedReferenceCount","viaCrosstalkCount"]) a[k]=(a[k]||0)+(b[k]||0);
      if (result.rlcg && other.rlcg) {
        const ra = result.rlcg, rb = other.rlcg;
        const totLen = (ra.totalLenMm || 0) + (rb.totalLenMm || 0);
        const totRDc = ra.totalRDcOhm + rb.totalRDcOhm;
        const totRAc = ra.totalRAcOhm + rb.totalRAcOhm;
        const totL = ra.totalLNh + rb.totalLNh;
        const totC = ra.totalCPf + rb.totalCPf;
        const totG = ra.totalGUs + rb.totalGUs;
        const mergeBk = (x, y) => ({
          count: x.count + y.count,
          ...(x.lengthMm != null ? { lengthMm: x.lengthMm + y.lengthMm } : {}),
          ...(x.areaMm2 != null ? { areaMm2: x.areaMm2 + y.areaMm2 } : {}),
          rDcOhm: x.rDcOhm + y.rDcOhm, rAcOhm: x.rAcOhm + y.rAcOhm,
          lNh: x.lNh + y.lNh, cPf: x.cPf + y.cPf, gUs: x.gUs + y.gUs
        });
        result.rlcg = {
          freqGHz: ra.freqGHz, tanD: ra.tanD, totalLenMm: totLen,
          rDcOhmPerMm: totLen > 0 ? totRDc / totLen : 0,
          rAcOhmPerMm: totLen > 0 ? totRAc / totLen : 0,
          lNhPerMm: totLen > 0 ? totL / totLen : 0,
          cPfPerMm: totLen > 0 ? totC / totLen : 0,
          gUsPerMm: totLen > 0 ? totG / totLen : 0,
          totalRDcOhm: totRDc, totalRAcOhm: totRAc, totalLNh: totL, totalCPf: totC, totalGUs: totG,
          zEffOhm: totC > 1e-6 ? Math.sqrt((totL * 1e-9) / (totC * 1e-12)) : ra.zEffOhm,
          breakdown: {
            tracks: mergeBk(ra.breakdown.tracks, rb.breakdown.tracks),
            zones: mergeBk(ra.breakdown.zones, rb.breakdown.zones),
            vias: mergeBk(ra.breakdown.vias, rb.breakdown.vias),
            pads: mergeBk(ra.breakdown.pads, rb.breakdown.pads)
          }
        };
      }
      if (b.worstGapMm!=null) a.worstGapMm=Math.min(a.worstGapMm??Infinity,b.worstGapMm);
      for (const k of ["windows","viaCrosstalk","aggressorVias","aggressorZones","tdrSegments"]) result[k].push(...other[k]);
      Object.assign(result.heightByLayer,other.heightByLayer);
      result.hotspots=result.windows.slice().sort((x,y)=>y.totalMv-x.totalMv).slice(0,12);
      result.truncated ||= other.truncated;
    }
    let worst=null, outsideMm=0, checkedMm=0, geometryMismatchMm=0, missingReferenceMm=0, uncheckedMm=0;
    const profile=options.tuningProfile;
    const rules=profile?.kind===(mate?"differential":"single-ended") ? profile.layers : null;
    for (const s of sections) {
      s.mismatchOhm=Math.abs(s.z0Ohm-target.nominal);
      s.outside=s.z0Ohm<target.low || s.z0Ohm>target.high;
      checkedMm+=s.lengthMm;
      if(s.missedSamples==null)uncheckedMm+=s.lengthMm;
      else if(s.missedSamples>0)missingReferenceMm+=s.lengthMm;
      const rule=rules?.get(s.layer);
      if(rule && (Math.abs(rule.widthMm-s.widthMm)>1e-5 ||
          (mate && positive(rule.gapMm) && Math.abs(rule.gapMm-s.gapMm)>1e-5)))geometryMismatchMm+=s.lengthMm;
      if (s.outside) outsideMm+=s.lengthMm;
      if (!worst || s.mismatchOhm>worst.mismatchOhm) worst=s;
    }
    result.impedance={target,checkedMm,outsideMm,geometryMismatchMm,missingReferenceMm,uncheckedMm,worst,assumed:sections.some(s=>s.assumed)};
    return result;
  }

  // Deliberately opt-in. Reuse the SI extraction and spatial fill tests, never
  // the rectangular zone proxies used for neighbor discovery.
  function screenEMI(ast, result, radiusMm = 2) {
    if (!positive(radiusMm) || radiusMm > 50) throw Error("Choose a via search radius above 0 and up to 50 mm.");
    const { tracks, vias, zones, stackup } = extractTracksAndStackup(ast);
    const layers = (stackup?.layers || []).map(l => l.name);
    const signals = new Set([result.net, result.pair?.mate].filter(Boolean));
    const ground = name => !signals.has(name) && /^(?:[ADP]?GND|VSS)(?:$|[_0-9-])/i.test(name.split("/").pop());
    const fills = new Map(), grid = new Map();
    function add(index,key,item) {
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(item);
    }
    for (const z of zones) if (ground(z.netName)) add(fills,z.layer,z);
    const cell = x => Math.floor(x / radiusMm);
    for (const v of vias) if (ground(v.netName)) add(grid,cell(v.x)+","+cell(v.y),v);
    const findings = [];
    let viaCount = 0, missingVias = 0, unknownVias = 0;
    for (const v of vias) {
      if (!signals.has(v.netName)) continue;
      viaCount++;
      const a = layers.indexOf(v.fromLayer), b = layers.indexOf(v.toLayer);
      if (a < 0 || b < 0 || a === b) { unknownVias++; continue; }
      let found = false;
      for (let i=-1; i<=1 && !found; i++) for (let j=-1; j<=1 && !found; j++) {
        const bin = grid.get((cell(v.x)+i)+","+(cell(v.y)+j));
        found = bin?.some(g => {
          const c = layers.indexOf(g.fromLayer), d = layers.indexOf(g.toLayer);
          return c>=0 && d>=0 && Math.min(c,d)<=Math.min(a,b) && Math.max(c,d)>=Math.max(a,b)
            && Math.hypot(g.x-v.x,g.y-v.y)<=radiusMm;
        });
      }
      if (!found) {
        missingVias++;
        if (findings.length < 12) findings.push({kind:"via",net:v.netName,x:v.x,y:v.y,layer:v.fromLayer,to:v.toLayer});
      }
    }

    let unknownMm = 0, checkedMm = 0, exposedMm = 0, samples = 0;
    const gaps = [];
    const adjacent = layers.map((_,i) => [layers[i-1],layers[i+1]].flatMap(l => fills.get(l) || []));
    for (const t of tracks) {
      if (t.isZone || !signals.has(t.netName)) continue;
      const planes = adjacent[layers.indexOf(t.layer)];
      const n = Math.min(64, Math.max(1, Math.ceil(t.len / 0.5)));
      if (!planes?.length || samples+n > 8192) { unknownMm += t.len; continue; }
      samples += n;
      checkedMm += t.len;
      let start = 0;
      for (let k=0; k<=n; k++) {
        const s = t.len*(k+0.5)/n;
        if (k<n && !planes.some(z=>coversPoint(z,t.x1+t.ux*s,t.y1+t.uy*s))) continue;
        if (k>start) {
          const mm = t.len*(k-start)/n, mid = t.len*(k+start)/(2*n);
          exposedMm += mm;
          gaps.push({kind:"gap",net:t.netName,layer:t.layer,mm,x:t.x1+t.ux*mid,y:t.y1+t.uy*mid});
        }
        start=k+1;
      }
    }
    gaps.sort((a,b)=>b.mm-a.mm);
    return {radiusMm,viaCount,missingVias,unknownVias,checkedMm,unknownMm,exposedMm,samples,
      findings:[...gaps.slice(0,12),...findings]};
  }

  function analyzeLeg(ast, options) {
    if (!Array.isArray(ast)) throw new Error("A parsed KiCad PCB AST is required for Fast SI.");
    const { tracks, vias, zones, pads, stackup, ti } = extractTracksAndStackup(ast);
    const aggressorNet = String(options.net || "").trim();
    if (!aggressorNet) throw new Error("Select a routed net to run Fast SI & Crosstalk analysis.");

    const preset = inferSignalPreset(aggressorNet);
    const riseTimePs = positive(options.riseTimePs) ? options.riseTimePs : preset.riseTimePs;
    const swingV = positive(options.swingV) ? options.swingV : preset.swingV;
    const freqGHz = positive(options.freqGHz) ? options.freqGHz : preset.freqGHz;
    const targetZ0 = positive(options.targetZ0) ? options.targetZ0 : preset.targetZ0;
    const loadOhm = positive(options.loadOhm) ? options.loadOhm : targetZ0;
    const tanD = positive(options.tanD) ? options.tanD : preset.tanD;
    const assumedCopperMm = positive(options.assumedCopperMm) ? options.assumedCopperMm : 0.035;
    const assumedEr = positive(options.assumedEr) ? options.assumedEr : 4.2;
    const rawSpacingRule = String(options.spacingRule || "auto").toLowerCase();
    const spacingRule = ["auto", "2w", "3w", "5h", "all"].includes(rawSpacingRule) ? rawSpacingRule : "auto";

    const { aggTracks, windows, radiusMm } = scanCoupledNeighbors(tracks, aggressorNet, stackup, {
      searchRadiusMm: options.searchRadiusMm,
      includeBroadside: options.includeBroadside !== false,
      ignorePowerPlanes: options.ignorePowerPlanes !== false
    });
    if (!aggTracks.length) throw new Error(`Net "${aggressorNet}" has no routed copper segments.`);

    // Index power/GND reference zones and guard traces for return-path void & shielding checks
    const isPowerOrGnd = name => /^(?:GND|AGND|DGND|PGND|VSS|VCC|VDD|\+\d|\-\d|3V3|5V|12V|1V8|2V5|VBAT)/i.test(name || "");
    const refZonesByLayer = new Map();
    for (const z of zones || []) {
      if (!isPowerOrGnd(z.netName)) continue;
      if (!refZonesByLayer.has(z.layer)) refZonesByLayer.set(z.layer, []);
      refZonesByLayer.get(z.layer).push(z);
    }
    const guardTracksByLayer = new Map();
    for (const tr of tracks) {
      if (tr.isZone || tr.netName === aggressorNet || !/^(?:[ADP]?GND|VSS)(?:$|[_0-9])/i.test(tr.netName)) continue;
      if (!guardTracksByLayer.has(tr.layer)) guardTracksByLayer.set(tr.layer, []);
      guardTracksByLayer.get(tr.layer).push(tr);
    }
    const layersList = stackup?.layers || [];
    const referenceFills = new Map(layersList.map((layer, i) => [
      layer.name, [layersList[i - 1], layersList[i + 1]].flatMap(l => refZonesByLayer.get(l?.name) || [])
    ]));
    const referenceMisses = w => {
      const fills = referenceFills.get(w.aggressorLayer);
      if (!fills?.length) return null;
      let misses = 0;
      // Sample the aggressor centerline, not the space between traces.
      for (let i = 0; i < 5; i++) {
        const t = (i + 0.5) / 5;
        const x = w.aggStart[0] + (w.aggEnd[0] - w.aggStart[0]) * t;
        const y = w.aggStart[1] + (w.aggEnd[1] - w.aggStart[1]) * t;
        if (!fills.some(z => coversPoint(z, x, y))) misses++;
      }
      return misses;
    };
    const findGuardBetween = w => {
      if (w.broadside) return 0;
      const ux = (w.aggEnd[0] - w.aggStart[0]) / w.overlapMm;
      const uy = (w.aggEnd[1] - w.aggStart[1]) / w.overlapMm;
      for (const g of guardTracksByLayer.get(w.aggressorLayer) || []) {
        if (g.netName === w.victimNet || g.widthMm >= w.edgeGapMm * 0.85) continue;
        const dot = g.ux * ux + g.uy * uy;
        if (Math.abs(dot) < 0.99) continue;
        // Only credit a continuous guard fitting between both copper edges at both ends.
        const fits = (a, v) => {
          const t = ((a[0] - g.x1) * ux + (a[1] - g.y1) * uy) / dot;
          if (t < -1e-6 || t > g.len + 1e-6) return false;
          const span = (v[1] - a[1]) * ux - (v[0] - a[0]) * uy;
          const offset = ((g.y1 + t * g.uy - a[1]) * ux - (g.x1 + t * g.ux - a[0]) * uy) * Math.sign(span);
          return offset > (g.widthMm + w.aggWidthMm) / 2 &&
            Math.abs(span) - offset > (g.widthMm + w.vicWidthMm) / 2;
        };
        if (fits(w.aggStart, w.vicStart) && fits(w.aggEnd, w.vicEnd)) return g.widthMm;
      }
      return 0;
    };

    const solveWindow = (w) => {
      const geom = layerGeometry(stackup, w.aggressorLayer, assumedCopperMm, assumedEr);
      const shieldWidthMm = findGuardBetween(w);
      const missedSamples = referenceMisses(w);
      const em = solveCached({
        w1Mm: w.aggWidthMm, w2Mm: w.vicWidthMm, gapMm: w.edgeGapMm,
        heightMm: geom.heightMm, upperHeightMm: geom.upperHeightMm, lowerHeightMm: geom.lowerHeightMm,
        copperMm: geom.copperMm, er: geom.er, topology: geom.topology, mask: geom.mask,
        broadside: w.broadside,
        verticalSepMm: w.broadside ? (geom.outer ? geom.heightMm : Math.min(geom.upperHeightMm || 0.18, geom.lowerHeightMm || 0.18)) : null,
        shieldWidthMm
      });
      return { geom, em, shielded: shieldWidthMm > 0, shieldWidthMm, missedSamples };
    };

    const victimMap = new Map();
    const solvedWindows = [], coupled = [];
    const used = new Map();
    const assumed = layer => {
      const i = layersList.findIndex(l=>l.name===layer);
      if (i<0 || !positive(layersList[i].thicknessMm) || layersList.length<2) return true;
      const gaps = stackup.gaps.slice(Math.max(0,i-1),Math.min(layersList.length-1,i+1));
      return !gaps.length || gaps.some(g=>!g.length || g.some(p=>!positive(p.thicknessMm)||!positive(p.er)));
    };
    if (options.pairNet && options.collectPair!==false) {
      // Nearest non-overlapping, symmetric edge-coupled sections only.
      // Reject ambiguous repeated runs instead of counting meander legs twice.
      const candidates=windows.filter(w=>w.victimNet===options.pairNet && !w.victimZone && !aggTracks[w.aggIndex].isZone &&
        !w.broadside && w.parallel>0.99999 && Math.abs(w.aggWidthMm-w.vicWidthMm)<1e-6 &&
        w.centerDistMm-w.aggWidthMm>=0.02-1e-8).sort((a,b)=>a.edgeGapMm-b.edgeGapMm);
      for(const w of candidates){
        const intervals=[[aggTracks[w.aggIndex],w.aggStart,w.aggEnd],[tracks[w.vicIndex],w.vicStart,w.vicEnd]].map(([tr,a,b])=>{
          const at=p=>(p[0]-tr.x1)*tr.ux+(p[1]-tr.y1)*tr.uy;
          return [tr,Math.min(at(a),at(b)),Math.max(at(a),at(b))];
        });
        if(intervals.some(([tr,lo,hi])=>used.get(tr)?.some(([x,y])=>hi>x+1e-6&&lo<y-1e-6)))continue;
        const {em,shielded,missedSamples}=solveWindow(w);
        if(!positive(em?.zDiffOhm)||shielded)continue;
        for(const [tr,lo,hi] of intervals){
          if(!used.has(tr))used.set(tr,[]);
          used.get(tr).push([lo,hi]);
        }
        coupled.push({start:w.aggStart,end:w.aggEnd,mateStart:w.vicStart,mateEnd:w.vicEnd,
          layer:w.aggressorLayer,widthMm:w.aggWidthMm,lengthMm:w.overlapMm,gapMm:w.edgeGapMm,
          z0Ohm:em.zDiffOhm,zDiffOhm:em.zDiffOhm,oddOhm:em.zOddOhm,evenOhm:em.zEvenOhm,
          assumed:assumed(w.aggressorLayer),missedSamples:missedSamples==null?null:
            missedSamples+referenceMisses({...w,aggStart:w.vicStart,aggEnd:w.vicEnd})});
      }
    }
    let peakNextMv = 0, peakFextMv = 0, worstGapMm = Infinity;
    let rule2WViolations = 0, rule3WViolations = 0, rule5HViolations = 0, activeSpacingViolations = 0;
    let planeVoidCount = 0, shieldedCount = 0;
    const freqHz = freqGHz * 1e9;
    const skinDepthM = Math.sqrt(RHO_CU / (Math.PI * MU0 * Math.max(1e3, freqHz)));
    const rqM = 0.5e-6; // 0.5 um RMS RTF copper surface roughness
    const kRough = 1 + (2 / Math.PI) * Math.atan(1.4 * Math.pow(rqM / Math.max(1e-9, skinDepthM), 2));

    const evalSpacingPass = (p2w, p3w, p5h) => {
      if (spacingRule === "2w") return p2w;
      if (spacingRule === "3w") return p3w;
      if (spacingRule === "5h") return p5h;
      if (spacingRule === "all") return p2w && p3w && p5h;
      return p2w && p3w; // auto applies both 2W (critical) and 3W (caution)
    };

    for (const w of windows) {
      if(w.victimNet===options.pairNet)continue;
      const { geom, em, shielded, shieldWidthMm, missedSamples } = solveWindow(w);
      const planeVoid = missedSamples > 0;
      if (!em) continue;
      if (shielded) shieldedCount++;
      if (planeVoid) planeVoidCount++;
      const voidBoost = 1 + 0.35 * ((missedSamples ?? 0) / 5);
      const tdPs = (w.overlapMm / em.vpMmNs) * 1000;
      const satFactor = Math.min(1, (2 * tdPs) / riseTimePs);
      const termScale = (2 * loadOhm) / (em.victimZ0Ohm + loadOhm);
      // Frequency-dependent attenuation factor along coupled window (skin + dielectric) so long lossy runs don't over-predict FEXT
      const rsWin = (RHO_CU / Math.min(skinDepthM, geom.copperMm * 1e-3)) * kRough;
      const alphaCondNp = (rsWin / Math.max(1e-6, em.z0Ohm * w.aggWidthMm * 1e-3)) * (w.overlapMm * 1e-3);
      const alphaDielNp = (Math.PI * freqHz * Math.sqrt(em.erEff || geom.er) / 299792458) * tanD * (w.overlapMm * 1e-3);
      const fextAtten = Math.exp(-(alphaCondNp + alphaDielNp));
      const nextRatio = Math.min(0.49, em.kb * voidBoost * satFactor * termScale);
      const fextRatio = Math.min(0.49, Math.abs(em.kf) * voidBoost * (tdPs / riseTimePs) * termScale * fextAtten);
      const nextMv = swingV * 1000 * nextRatio;
      const fextMv = swingV * 1000 * fextRatio;
      const totalMv = Math.hypot(nextMv, fextMv);
      const nextDb = nextRatio > 1e-6 ? 20 * Math.log10(nextRatio) : -120;
      const fextDb = fextRatio > 1e-6 ? 20 * Math.log10(fextRatio) : -120;
      const hRef = geom.outer ? geom.heightMm : Math.min(geom.upperHeightMm || 0.18, geom.lowerHeightMm || 0.18);
      // Center-to-center >= 2W <=> edgeGap >= 1W; center-to-center >= 3W <=> edgeGap >= 2W
      const pass2W = w.broadside ? false : w.edgeGapMm >= w.aggWidthMm;
      const pass3W = w.broadside ? false : w.edgeGapMm >= 2 * w.aggWidthMm;
      const pass5H = w.broadside ? false : w.edgeGapMm >= 5 * hRef;
      const spacingPass = evalSpacingPass(pass2W, pass3W, pass5H);
      if (!pass2W) rule2WViolations++;
      if (!pass3W) rule3WViolations++;
      if (!pass5H) rule5HViolations++;
      if (!spacingPass) activeSpacingViolations++;
      if (w.edgeGapMm < worstGapMm) worstGapMm = w.edgeGapMm;

      const entry = {
        ...w,
        z0Ohm: em.z0Ohm,
        victimZ0Ohm: em.victimZ0Ohm,
        zDiffOhm: em.zDiffOhm,
        kb: em.kb,
        kf: em.kf,
        kl: em.kl,
        kc: em.kc,
        tdPs,
        nextMv,
        fextMv,
        totalMv,
        nextPct: nextRatio * 100,
        fextPct: fextRatio * 100,
        nextDb,
        fextDb,
        pass2W,
        pass3W,
        pass5H,
        spacingPass,
        shielded,
        shieldWidthMm,
        planeVoid,
        missedSamples,
        topology: geom.topology,
        hRefMm: hRef
      };
      solvedWindows.push(entry);

      let vic = victimMap.get(w.victimNet);
      if (!vic) {
        vic = {
          net: w.victimNet,
          layer: w.victimLayer,
          totalOverlapMm: 0,
          minGapMm: Infinity,
          nextMv: 0,
          fextMv: 0,
          totalMv: 0,
          nextDb: -120,
          fextDb: -120,
          pass2W: true,
          pass3W: true,
          pass5H: true,
          spacingPass: true,
          hotspot: entry.midpoint,
          peakWindow: entry,
          windows: []
        };
        victimMap.set(w.victimNet, vic);
      }
      vic.totalOverlapMm += w.overlapMm;
      vic.minGapMm = Math.min(vic.minGapMm, w.edgeGapMm);
      vic.nextMv = Math.min(swingV * 490, Math.hypot(vic.nextMv, nextMv));
      vic.fextMv = Math.min(swingV * 490, vic.fextMv + fextMv);
      vic.totalMv = Math.max(vic.nextMv, vic.fextMv);
      vic.nextDb = vic.nextMv > 1e-3 ? 20 * Math.log10(vic.nextMv / (swingV * 1000)) : -120;
      vic.fextDb = vic.fextMv > 1e-3 ? 20 * Math.log10(vic.fextMv / (swingV * 1000)) : -120;
      if (!pass2W) vic.pass2W = false;
      if (!pass3W) vic.pass3W = false;
      if (!pass5H) vic.pass5H = false;
      if (!spacingPass) vic.spacingPass = false;
      if (totalMv > vic.peakWindow.totalMv) { vic.peakWindow = entry; vic.hotspot = entry.midpoint; }
      vic.windows.push(entry);
    }

    // Via-to-via vertical barrel crosstalk screening in dense pin/BGA fields
    const aggressorVias = (vias || []).filter(v => v.netName === aggressorNet);
    const viaCrosstalk = [];
    const boardThickMm = positive(stackup?.boardThicknessMm) ? stackup.boardThicknessMm : 1.6;
    if (aggressorVias.length) {
      const otherVias = (vias || []).filter(v => v.netName && v.netName !== aggressorNet && v.netName !== options.pairNet && !isPowerOrGnd(v.netName));
      for (const av of aggressorVias) {
        for (const vv of otherVias) {
          const pitchMm = Math.hypot(av.x - vv.x, av.y - vv.y);
          if (!(pitchMm > 0.05) || pitchMm > radiusMm) continue;
          const lmH = (MU0 * (boardThickMm * 1e-3) / (2 * Math.PI)) * Math.log(Math.max(1.2, (2 * boardThickMm) / pitchMm));
          const diDt = (swingV / Math.max(10, targetZ0)) / (riseTimePs * 1e-12);
          const viaNextMv = Math.min(swingV * 300, lmH * diDt * 1000 * 0.5);
          if (viaNextMv < 0.2) continue;
          viaCrosstalk.push({
            aggressorAt: [av.x, av.y], victimAt: [vv.x, vv.y], victimNet: vv.netName,
            pitchMm, lmNh: lmH * 1e9, nextMv: viaNextMv,
            midpoint: [(av.x + vv.x) * 0.5, (av.y + vv.y) * 0.5]
          });
          let vic = victimMap.get(vv.netName);
          if (!vic) {
            vic = {
              net: vv.netName, layer: vv.fromLayer || "F.Cu", totalOverlapMm: boardThickMm,
              minGapMm: pitchMm, nextMv: 0, fextMv: 0, totalMv: 0, nextDb: -120, fextDb: -120,
              pass3W: pitchMm >= 1.0, pass5H: true, hotspot: [(av.x + vv.x) * 0.5, (av.y + vv.y) * 0.5],
              peakWindow: {
                aggressorNet, victimNet: vv.netName, aggressorLayer: av.fromLayer || "F.Cu", victimLayer: vv.fromLayer || "F.Cu",
                aggWidthMm: av.sizeMm || 0.6, vicWidthMm: vv.sizeMm || 0.6, edgeGapMm: pitchMm, overlapMm: boardThickMm,
                nextMv: viaNextMv, fextMv: viaNextMv * 0.2, totalMv: viaNextMv, tdPs: (boardThickMm / 150) * 1000,
                hRefMm: 0.2, topology: "via-barrel", viaPair: true
              },
              windows: []
            };
            victimMap.set(vv.netName, vic);
          }
          vic.nextMv = Math.min(swingV * 490, Math.hypot(vic.nextMv, viaNextMv));
          vic.totalMv = Math.max(vic.nextMv, vic.fextMv);
          vic.nextDb = vic.nextMv > 1e-3 ? 20 * Math.log10(vic.nextMv / (swingV * 1000)) : -120;
          if (viaCrosstalk.length >= 120) break;
        }
        if (viaCrosstalk.length >= 120) break;
      }
    }

    const victims = [...victimMap.values()].sort((a, b) => b.totalMv - a.totalMv);
    for (const v of victims) {
      if (v.nextMv > peakNextMv) peakNextMv = v.nextMv;
      if (v.fextMv > peakFextMv) peakFextMv = v.fextMv;
    }

    // Aggressor TDR, S-parameters (S21 insertion loss with Hammerstad-Jensen copper roughness, S11 return loss)
    // and full mixed-copper RLCG (traces + copper zones/pours + vias + pads)
    const tdrSegments = [];
    let totalLenMm = 0, totalDelayPs = 0, zSum = 0, zMin = Infinity, zMax = -Infinity;
    let totalCondLossDb = 0, totalDielLossDb = 0;
    const rlcgTracks = { count: 0, lengthMm: 0, rDcOhm: 0, rAcOhm: 0, lNh: 0, cPf: 0, gUs: 0 };
    const rlcgZones  = { count: 0, areaMm2: 0, rDcOhm: 0, rAcOhm: 0, lNh: 0, cPf: 0, gUs: 0 };
    const rlcgVias   = { count: 0, rDcOhm: 0, rAcOhm: 0, lNh: 0, cPf: 0, gUs: 0 };
    const rlcgPads   = { count: 0, areaMm2: 0, rDcOhm: 0, rAcOhm: 0, lNh: 0, cPf: 0, gUs: 0 };
    const omega = 2 * Math.PI * freqHz;
    for (const tr of aggTracks) {
      if (tr.isZone && options.pairNet) continue;
      const geom = layerGeometry(stackup, tr.layer, assumedCopperMm, assumedEr);
      const em = solveCached({
        w1Mm: tr.widthMm, w2Mm: tr.widthMm, gapMm: Math.max(2.0, 8 * geom.heightMm),
        heightMm: geom.heightMm, upperHeightMm: geom.upperHeightMm, lowerHeightMm: geom.lowerHeightMm,
        copperMm: geom.copperMm, er: geom.er, topology: geom.topology, mask: geom.mask
      });
      const z0 = em?.z0Ohm || 50;
      const vp = em?.vpMmNs || (C0_MM_NS / Math.sqrt(geom.er));
      const delayPs = (tr.len / vp) * 1000;
      // Conductor attenuation with Hammerstad-Jensen surface roughness factor K_SR
      const rs = (RHO_CU / Math.min(skinDepthM, geom.copperMm * 1e-3)) * kRough;
      const alphaCondDb = 8.68589 * (rs / Math.max(1e-6, z0 * tr.widthMm * 1e-3)) * (tr.len * 1e-3);
      // Dielectric attenuation (dB): 8.686 * (pi * f * sqrt(er_eff) / c) * tanD * len
      const alphaDielDb = 8.68589 * (Math.PI * freqHz * Math.sqrt(em?.erEff || geom.er) / 299792458) * tanD * (tr.len * 1e-3);
      totalCondLossDb += alphaCondDb;
      totalDielLossDb += alphaDielDb;
      totalLenMm += tr.len;
      totalDelayPs += delayPs;
      zSum += z0 * tr.len;
      if (z0 < zMin) zMin = z0;
      if (z0 > zMax) zMax = z0;
      if (!tr.isZone) {
        const segRDc = RHO_CU * (tr.len * 1e-3) / Math.max(1e-12, (tr.widthMm * 1e-3) * (geom.copperMm * 1e-3));
        const segRSk = rs * (tr.len * 1e-3) / Math.max(1e-6, tr.widthMm * 1e-3);
        const segRAc = Math.hypot(segRDc, segRSk);
        const segLNh = (em?.L11NhMm || (z0 / vp)) * tr.len;
        const segCPf = (em?.C11PfMm || (1000 / (z0 * vp))) * tr.len;
        const segGUs = omega * (segCPf * 1e-12) * tanD * 1e6;
        rlcgTracks.count++;
        rlcgTracks.lengthMm += tr.len;
        rlcgTracks.rDcOhm += segRDc;
        rlcgTracks.rAcOhm += segRAc;
        rlcgTracks.lNh += segLNh;
        rlcgTracks.cPf += segCPf;
        rlcgTracks.gUs += segGUs;
      }
      const start=[tr.x1,tr.y1], end=[tr.x2,tr.y2];
      tdrSegments.push({ net:aggressorNet, solved:!tr.isZone && positive(em?.z0Ohm), assumed:assumed(tr.layer),
        missedSamples:options.pairNet?null:referenceMisses({aggressorLayer:tr.layer,aggStart:start,aggEnd:end}),
        start,end,layer:tr.layer,widthMm:tr.widthMm,lengthMm:tr.len,z0Ohm:z0,mismatchOhm:Math.abs(z0-targetZ0) });
    }
    const aggressorZones = (zones || []).filter(z => z.netName === aggressorNet);
    for (const z of aggressorZones) {
      const geom = layerGeometry(stackup, z.layer, assumedCopperMm, assumedEr);
      const hRefMm = geom.outer ? geom.heightMm : Math.min(geom.upperHeightMm || 0.18, geom.lowerHeightMm || 0.18);
      const areaMm2 = z.areaMm2 || Math.max(0.05, z.len * z.widthMm);
      const squares = Math.max(0.15, z.len / Math.max(0.2, z.widthMm));
      const sheetRDc = RHO_CU / Math.max(1e-9, geom.copperMm * 1e-3);
      const sheetRSk = (RHO_CU / Math.min(skinDepthM, geom.copperMm * 1e-3)) * kRough;
      const zRDc = sheetRDc * squares;
      const zRAc = Math.hypot(zRDc, sheetRSk * squares);
      const planeMult = geom.outer ? 1.05 : 2.0; // stripline sees upper + lower reference planes
      const zCPf = EPS0 * geom.er * ((areaMm2 * 1e-6) / Math.max(1e-5, hRefMm * 1e-3)) * planeMult * 1e12;
      const zLNh = MU0 * (hRefMm * 1e-3) * squares * 1e9;
      const zGUs = omega * (zCPf * 1e-12) * tanD * 1e6;
      rlcgZones.count++;
      rlcgZones.areaMm2 += areaMm2;
      rlcgZones.rDcOhm += zRDc;
      rlcgZones.rAcOhm += zRAc;
      rlcgZones.lNh += zLNh;
      rlcgZones.cPf += zCPf;
      rlcgZones.gUs += zGUs;
    }
    const viaPlatingMm = 0.025;
    for (const v of aggressorVias) {
      const hvMm = boardThickMm;
      const dMm = Math.max(0.1, v.drillMm || 0.3);
      const dPadMm = Math.max(dMm + 0.15, v.sizeMm || dMm * 2);
      const areaM2 = Math.PI * (viaPlatingMm * 1e-3) * ((dMm + viaPlatingMm) * 1e-3);
      const vRDc = RHO_CU * (hvMm * 1e-3) / Math.max(1e-12, areaM2);
      const vRSk = (RHO_CU / Math.min(skinDepthM, viaPlatingMm * 1e-3)) * kRough * (hvMm * 1e-3) / Math.max(1e-6, Math.PI * dMm * 1e-3);
      const vRAc = Math.hypot(vRDc, vRSk);
      // Goldfarb-Pucel / Bogatin barrel inductance
      const vLNh = (MU0 * (hvMm * 1e-3) / (2 * Math.PI)) * (Math.log(Math.max(1.5, (4 * hvMm) / dMm)) + 1) * 1e9;
      // Via-to-plane clearance capacitance (C ~ 1.41 * er * h * D1 / (D2 - D1) in pF/inch)
      const dAntiMm = dPadMm + 0.4;
      const vCPf = 1.41 * assumedEr * (hvMm / 25.4) * (dPadMm / Math.max(0.1, dAntiMm - dPadMm));
      const vGUs = omega * (vCPf * 1e-12) * tanD * 1e6;
      rlcgVias.count++;
      rlcgVias.rDcOhm += vRDc;
      rlcgVias.rAcOhm += vRAc;
      rlcgVias.lNh += vLNh;
      rlcgVias.cPf += vCPf;
      rlcgVias.gUs += vGUs;
    }
    const aggressorPads = (pads || []).filter(p => p.netName === aggressorNet);
    for (const p of aggressorPads) {
      const geom = layerGeometry(stackup, p.layer || "F.Cu", assumedCopperMm, assumedEr);
      const hRefMm = geom.outer ? geom.heightMm : Math.min(geom.upperHeightMm || 0.18, geom.lowerHeightMm || 0.18);
      const pCPf = EPS0 * geom.er * ((p.areaMm2 * 1e-6) / Math.max(1e-5, hRefMm * 1e-3)) * 1.15 * 1e12;
      const sheetRDc = RHO_CU / Math.max(1e-9, geom.copperMm * 1e-3);
      const pRDc = sheetRDc * 0.35;
      const pRAc = Math.hypot(pRDc, (RHO_CU / Math.min(skinDepthM, geom.copperMm * 1e-3)) * kRough * 0.35);
      const pLNh = p.padType === "thru_hole" && p.drillMm > 0
        ? (MU0 * (boardThickMm * 1e-3) / (2 * Math.PI)) * (Math.log(Math.max(1.5, (4 * boardThickMm) / p.drillMm)) + 1) * 1e9
        : Math.max(0.04, Math.min(0.35, 0.2 * Math.max(p.wMm, p.hMm)));
      const pGUs = omega * (pCPf * 1e-12) * tanD * 1e6;
      rlcgPads.count++;
      rlcgPads.areaMm2 += p.areaMm2;
      rlcgPads.rDcOhm += pRDc;
      rlcgPads.rAcOhm += pRAc;
      rlcgPads.lNh += pLNh;
      rlcgPads.cPf += pCPf;
      rlcgPads.gUs += pGUs;
    }
    const totalRDcOhm = rlcgTracks.rDcOhm + rlcgZones.rDcOhm + rlcgVias.rDcOhm + rlcgPads.rDcOhm;
    const totalRAcOhm = rlcgTracks.rAcOhm + rlcgZones.rAcOhm + rlcgVias.rAcOhm + rlcgPads.rAcOhm;
    const totalLNh    = rlcgTracks.lNh    + rlcgZones.lNh    + rlcgVias.lNh    + rlcgPads.lNh;
    const totalCPf    = rlcgTracks.cPf    + rlcgZones.cPf    + rlcgVias.cPf    + rlcgPads.cPf;
    const totalGUs    = rlcgTracks.gUs    + rlcgZones.gUs    + rlcgVias.gUs    + rlcgPads.gUs;
    const effLenMm = Math.max(1e-3, totalLenMm);
    const rlcg = {
      freqGHz,
      tanD,
      totalLenMm,
      rDcOhmPerMm: totalRDcOhm / effLenMm,
      rAcOhmPerMm: totalRAcOhm / effLenMm,
      lNhPerMm: totalLNh / effLenMm,
      cPfPerMm: totalCPf / effLenMm,
      gUsPerMm: totalGUs / effLenMm,
      totalRDcOhm,
      totalRAcOhm,
      totalLNh,
      totalCPf,
      totalGUs,
      zEffOhm: totalCPf > 1e-6 ? Math.sqrt((totalLNh * 1e-9) / (totalCPf * 1e-12)) : targetZ0,
      breakdown: { tracks: rlcgTracks, zones: rlcgZones, vias: rlcgVias, pads: rlcgPads }
    };
    const avgZ0Ohm = totalLenMm > 0 ? zSum / totalLenMm : targetZ0;
    const s21Db = -(totalCondLossDb + totalDielLossDb);
    const maxGamma = Math.max(
      Math.abs((zMax - targetZ0) / (zMax + targetZ0)),
      Math.abs((zMin - targetZ0) / (zMin + targetZ0)),
      Math.abs((loadOhm - avgZ0Ohm) / (loadOhm + avgZ0Ohm))
    );
    const s11Db = maxGamma > 1e-5 ? 20 * Math.log10(maxGamma) : -80;

    // Auto-detect board terminations on the aggressor net
    const terminations = ti?.detectTerminations ? ti.detectTerminations(ast, aggressorNet, null, preset.id) : null;

    const hotspots = solvedWindows
      .slice()
      .sort((a, b) => (Number(!b.spacingPass) - Number(!a.spacingPass)) || (b.totalMv - a.totalMv))
      .slice(0, 16);

    const heightByLayer = {};
    for (const seg of tdrSegments) {
      if (!(seg.layer in heightByLayer)) {
        const lg = layerGeometry(stackup, seg.layer, assumedCopperMm, assumedEr);
        heightByLayer[seg.layer] = lg.outer ? lg.heightMm : Math.min(lg.upperHeightMm || 0.18, lg.lowerHeightMm || 0.18);
      }
    }

    return {
      net: aggressorNet,
      preset,
      inputs: { riseTimePs, swingV, freqGHz, targetZ0, loadOhm, tanD, searchRadiusMm: radiusMm, assumedCopperMm, assumedEr, spacingRule },
      summary: {
        aggressorLengthMm: totalLenMm,
        aggressorDelayPs: totalDelayPs,
        avgZ0Ohm,
        zMinOhm: Number.isFinite(zMin) ? zMin : avgZ0Ohm,
        zMaxOhm: Number.isFinite(zMax) ? zMax : avgZ0Ohm,
        s21Db,
        s11Db,
        peakNextMv,
        peakFextMv,
        peakTotalMv: Math.max(peakNextMv, peakFextMv),
        peakNextPct: (peakNextMv / (swingV * 1000)) * 100,
        peakFextPct: (peakFextMv / (swingV * 1000)) * 100,
        peakNextDb: peakNextMv > 1e-3 ? 20 * Math.log10(peakNextMv / (swingV * 1000)) : -120,
        peakFextDb: peakFextMv > 1e-3 ? 20 * Math.log10(peakFextMv / (swingV * 1000)) : -120,
        victimCount: victims.length,
        windowCount: solvedWindows.length,
        worstGapMm: Number.isFinite(worstGapMm) ? worstGapMm : null,
        spacingRule,
        rule2WViolations,
        rule3WViolations,
        rule5HViolations,
        activeSpacingViolations,
        planeVoidCount,
        uncheckedReferenceCount: solvedWindows.filter(w => w.missedSamples == null).length,
        shieldedCount,
        viaCrosstalkCount: viaCrosstalk.length
      },
      rlcg,
      terminations,
      victims,
      hotspots,
      viaCrosstalk,
      windows: solvedWindows, coupled, truncated: windows.length>=2500,
      tdrSegments,
      aggressorVias,
      aggressorZones,
      aggressorPads,
      heightByLayer
    };
  }

  /**
   * Build 2D/3D overlay payload compatible with board3d.setTraceResistanceOverlay + 2D SVG + 3D Z-height & contour map.
   * viewMode: 'crosstalk' | 'next' | 'fext' | 'field' | 'hotspots' | 'tdr'
   */
  function buildOverlayRoute(siResult, viewMode = "crosstalk", elevationPlot3D = false) {
    if (!siResult) return null;
    const mode = ["crosstalk", "next", "fext", "field", "hotspots", "tdr"].includes(viewMode) ? viewMode : "crosstalk";
    const profile = [];
    const zonePolygons = [];
    let maxVal = 1e-6;

    if (mode === "tdr") {
      const impedanceSegments=siResult.pair ? siResult.pair.sections.flatMap(s=>[
        {...s,net:siResult.net},{...s,net:siResult.pair.mate,start:s.mateStart,end:s.mateEnd}
      ]) : (siResult.tdrSegments||[]).filter(s=>s.solved!==false);
      for (const seg of impedanceSegments) maxVal = Math.max(maxVal, seg.mismatchOhm);
      for (const seg of impedanceSegments) {
        profile.push({
          start: seg.start, end: seg.end, layer: seg.layer, widthMm: Math.max(seg.widthMm, 0.25),
          stepResistanceOhm: 0, cumulativeStartOhm: seg.mismatchOhm, cumulativeOhm: seg.mismatchOhm,
          siMeta: { kind: "tdr", net: seg.net||siResult.net, zDiffOhm:seg.zDiffOhm, outside:seg.outside, z0Ohm: seg.z0Ohm, mismatchOhm: seg.mismatchOhm }
        });
      }
      return {
        net: siResult.pair ? `${siResult.net} ↔ ${siResult.pair.mate} (ΔZdiff)` : `${siResult.net} (TDR ΔZ₀)`,
        resistanceOhm: maxVal,
        lengthMm: siResult.summary.aggressorLengthMm,
        resistanceProfile: profile,
        zonePolygons: [],
        resistanceVias: [],
        siMode: mode,
        siUnit: "Ω",
        elevationPlot3D
      };
    }

    const srcWindows = mode === "hotspots"
      ? (() => {
          const seen = new Set(siResult.hotspots || []);
          for (const w of siResult.windows || []) if (w.spacingPass === false) seen.add(w);
          return [...seen];
        })()
      : (siResult.windows || []);
    const metricOf = w => (mode === "next" ? w.nextMv : mode === "fext" ? w.fextMv : w.totalMv);
    for (const w of srcWindows) maxVal = Math.max(maxVal, metricOf(w));

    const peakCurrentA = (siResult.inputs?.swingV || 3.3) / Math.max(10, siResult.summary?.avgZ0Ohm || 50);
    const searchR = siResult.inputs?.searchRadiusMm || 1.5;
    const heightOf = layer => siResult.heightByLayer?.[layer] || 0.18;
    const siNoiseHalos = [];
    const siMagneticRings = [];
    const siElectricLines = [];
    const placedRings = [];
    const minRingSepMm = mode === "field" ? 0.95 : 1.35;
    const canPlaceRing = (x, y, layer) => {
      for (let i = 0; i < placedRings.length; i++) {
        const r = placedRings[i];
        if (r.layer === layer && Math.hypot(r.x - x, r.y - y) < minRingSepMm) return false;
      }
      placedRings.push({ x, y, layer });
      return true;
    };

    // 1. Noise & crosstalk affected-area gradient envelopes around every aggressor trace
    //    (Paul's coupled-line image-current decay K_b(s,h) ~ 1 / (1 + (s/h)^2)).
    const tdrSegs = siResult.tdrSegments || [];
    const totalAggLen = Math.max(1, siResult.summary?.aggressorLengthMm || 10);
    const ringSpacingMm = Math.max(1.1, Math.min(3.2, totalAggLen / 32));
    for (const seg of tdrSegs) {
      const dx = seg.end[0] - seg.start[0], dy = seg.end[1] - seg.start[1], len = Math.hypot(dx, dy);
      if (!(len > 1e-4)) continue;
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      const hMm = Math.min(0.45, Math.max(0.08, heightOf(seg.layer)));
      const effW = Math.min(0.85, Math.max(0.10, seg.widthMm || 0.2));
      const haloR = Math.min(searchR, Math.max(effW * 1.8, hMm * 3.2), 1.15);
      // Find peak victim coupling along this segment to modulate halo severity
      let localSeverity = 0.26;
      for (const w of srcWindows) {
        if (w.aggressorLayer !== seg.layer && w.victimLayer !== seg.layer) continue;
        const mx = w.midpoint?.[0], my = w.midpoint?.[1];
        if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
        const t = Math.max(0, Math.min(1, ((mx - seg.start[0]) * ux + (my - seg.start[1]) * uy) / len));
        const px = seg.start[0] + ux * t * len, py = seg.start[1] + uy * t * len;
        if (Math.hypot(mx - px, my - py) <= haloR + w.edgeGapMm + 0.5) {
          localSeverity = Math.max(localSeverity, Math.min(1, metricOf(w) / maxVal));
        }
      }
      siNoiseHalos.push({
        kind: "trace-halo",
        start: seg.start, end: seg.end, layer: seg.layer,
        widthMm: effW, haloRadiusMm: haloR, heightMm: hMm,
        severity: localSeverity
      });
      // Transverse Biot-Savart + image-current magnetic flux rings spaced cleanly along traces
      // (skip tiny < 0.65 mm miter/corner stubs so rings never pile up at bends).
      if ((mode === "field" || mode === "crosstalk" || mode === "hotspots") && len >= 0.65) {
        const count = Math.max(1, Math.min(10, Math.floor(len / Math.max(1.3, ringSpacingMm))));
        const hPeakAm = peakCurrentA / (2 * Math.PI * Math.max(0.05, effW * 0.5));
        for (let i = 0; i < count; i++) {
          if (siMagneticRings.length >= 90) break;
          const f = (i + 0.5) / count;
          const rx = seg.start[0] + dx * f, ry = seg.start[1] + dy * f;
          if (!canPlaceRing(rx, ry, seg.layer)) continue;
          siMagneticRings.push({
            kind: "trace-ring",
            at: [rx, ry],
            tangent: [ux, uy], normal: [nx, ny],
            widthMm: effW, heightMm: hMm, layer: seg.layer,
            currentA: peakCurrentA, hPeakAm, severity: localSeverity,
            shells: mode === "field" ? [0.42, 0.82, 1.24] : [0.55, 1.0]
          });
        }
      }
    }

    // 2. Ampère's Law concentric horizontal magnetic rings around top coupled aggressor vias
    //    (prioritized by proximity to victim hotspots and capped so dense BGA arrays stay legible).
    const scoredVias = (siResult.aggressorVias || []).map(v => {
      let sev = 0.25, nearDist = Infinity;
      for (const w of srcWindows) {
        const mx = w.midpoint?.[0], my = w.midpoint?.[1];
        if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
        const d = Math.hypot(v.x - mx, v.y - my);
        if (d < nearDist) nearDist = d;
        if (d <= searchR + 0.8) sev = Math.max(sev, Math.min(1, metricOf(w) / maxVal));
      }
      return { v, sev, nearDist };
    }).sort((a, b) => (b.sev - a.sev) || (a.nearDist - b.nearDist));
    const maxViaRings = 22;
    const viaStride = scoredVias.length > maxViaRings ? Math.ceil(scoredVias.length / maxViaRings) : 1;
    let viaRingCount = 0;
    for (let i = 0; i < scoredVias.length && viaRingCount < maxViaRings; i += (i < 10 ? 1 : viaStride)) {
      const { v, sev } = scoredVias[i];
      const r0 = Math.max(0.18, Math.min(0.42, (v.sizeMm || 0.5) * 0.5));
      siMagneticRings.push({
        kind: "via-ring",
        at: [v.x, v.y],
        fromLayer: v.fromLayer, toLayer: v.toLayer,
        drillMm: v.drillMm, sizeMm: v.sizeMm,
        currentA: peakCurrentA, severity: sev,
        hPeakAm: peakCurrentA / (2 * Math.PI * r0),
        radii: [r0 * 1.18, Math.min(0.68, r0 * 1.62), Math.min(0.92, r0 * 2.1)]
      });
      viaRingCount++;
    }

    // 3. Zone edge-crowded magnetic flux loops placed cleanly along coupled zone edges
    //    (clamped to physical edge-fringe scale — never spanning the full 20mm+ plane width).
    for (const z of siResult.aggressorZones || []) {
      const hMm = Math.min(0.42, Math.max(0.08, heightOf(z.layer)));
      const edgeW = Math.min(0.55, Math.max(0.18, hMm * 2.0));
      const steps = Math.max(2, Math.min(6, Math.ceil(z.len / Math.max(3.0, z.len / 5))));
      for (let i = 0; i < steps; i++) {
        if (siMagneticRings.length >= 160) break;
        const f = (i + 0.5) / steps;
        siMagneticRings.push({
          kind: "zone-ring",
          at: [z.x1 + (z.x2 - z.x1) * f, z.y1 + (z.y2 - z.y1) * f],
          tangent: [z.ux, z.uy], normal: [-z.uy, z.ux],
          widthMm: edgeW, heightMm: hMm, layer: z.layer,
          currentA: peakCurrentA, severity: 0.58,
          hPeakAm: peakCurrentA / Math.max(0.5, z.widthMm),
          shells: [0.5, 0.92]
        });
      }
    }

    for (const w of srcWindows) {
      const val = metricOf(w);
      const sev = Math.max(0.18, Math.min(1, val / maxVal));
      profile.push({
        start: w.vicStart, end: w.vicEnd, layer: w.victimLayer,
        widthMm: Math.max(w.vicWidthMm * 1.35, 0.28),
        stepResistanceOhm: 0, cumulativeStartOhm: val, cumulativeOhm: val,
        siMeta: {
          kind: mode, victimNet: w.victimNet, aggressorNet: w.aggressorNet,
          nextMv: w.nextMv, fextMv: w.fextMv, totalMv: w.totalMv,
          nextDb: w.nextDb, fextDb: w.fextDb, gapMm: w.edgeGapMm, overlapMm: w.overlapMm,
          pass2W: w.pass2W, pass3W: w.pass3W, pass5H: w.pass5H, spacingPass: w.spacingPass
        }
      });
      // Align aggressor & victim endpoints so coupling ribbon is never a twisted bowtie,
      // and clamp oversized plane spans so zones don't cast giant flat sheets across the board.
      const adx = w.aggEnd[0] - w.aggStart[0], ady = w.aggEnd[1] - w.aggStart[1];
      const vdx = w.vicEnd[0] - w.vicStart[0], vdy = w.vicEnd[1] - w.vicStart[1];
      const sameDir = (adx * vdx + ady * vdy) >= 0;
      const v0 = sameDir ? w.vicStart : w.vicEnd;
      const v1 = sameDir ? w.vicEnd : w.vicStart;
      const bridge0 = Math.hypot(v0[0] - w.aggStart[0], v0[1] - w.aggStart[1]);
      const bridge1 = Math.hypot(v1[0] - w.aggEnd[0], v1[1] - w.aggEnd[1]);
      const maxBridge = Math.max(searchR * 2.2, 2.5);
      if (bridge0 <= maxBridge && bridge1 <= maxBridge) {
        zonePolygons.push({
          layer: w.aggressorLayer,
          points: [w.aggStart, w.aggEnd, v1, v0],
          start: v0,
          end: w.aggStart,
          cumulativeStartOhm: val * 0.35,
          cumulativeEndOhm: val
        });
        // Transverse electric-field (E-field) flux arcs bridging aggressor -> victim across the coupling gap
        if (siElectricLines.length < 180) {
          const eCount = Math.max(2, Math.min(7, Math.ceil((w.overlapMm || 1) / 0.85)));
          for (let e = 0; e < eCount; e++) {
            const frac = (e + 0.5) / eCount;
            const ax = w.aggStart[0] + adx * frac, ay = w.aggStart[1] + ady * frac;
            const vx = v0[0] + (v1[0] - v0[0]) * frac, vy = v0[1] + (v1[1] - v0[1]) * frac;
            const gLen = Math.hypot(vx - ax, vy - ay);
            if (gLen > 0.04 && gLen <= maxBridge) {
              siElectricLines.push({
                start: [ax, ay], end: [vx, vy],
                layer: w.aggressorLayer, severity: sev
              });
            }
          }
        }
      }
    }

    // Always include the selected aggressor net clearly for spatial reference across all overlay modes
    for (const seg of tdrSegs) {
      profile.push({
        start: seg.start, end: seg.end, layer: seg.layer,
        widthMm: Math.max(seg.widthMm, 0.22),
        stepResistanceOhm: 0, cumulativeStartOhm: maxVal * 0.08, cumulativeOhm: maxVal * 0.08,
        siMeta: { kind: "aggressor", net: seg.net||siResult.net, z0Ohm: seg.z0Ohm }
      });
    }

    const modeLabel = mode === "next" ? "NEXT" : mode === "fext" ? "FEXT" : mode === "field" ? "H-Rings & E-Field" : mode === "hotspots" ? "Hotspots" : "Crosstalk";
    return {
      net: (siResult.pair ? siResult.net+" ↔ "+siResult.pair.mate : siResult.net)+" ("+modeLabel+")",
      resistanceOhm: maxVal,
      lengthMm: siResult.summary.aggressorLengthMm,
      resistanceProfile: profile,
      zonePolygons,
      resistanceVias: (siResult.aggressorVias || []).map(v => ({
        at: [v.x, v.y], drillMm: v.drillMm, sizeMm: v.sizeMm,
        fromLayer: v.fromLayer, toLayer: v.toLayer,
        cumulativeStartOhm: maxVal * 0.55, cumulativeEndOhm: maxVal * 0.65, resistanceOhm: 0
      })),
      siNoiseHalos,
      siMagneticRings,
      siElectricLines,
      siMode: mode,
      siUnit: "mV",
      elevationPlot3D
    };
  }

  /**
   * Compute sampled time-domain NEXT(t) and FEXT(t) trapezoidal pulse waveforms
   * for a coupled window, accounting for rise time t_r and coupled-length delay t_d.
   */
  function computeCrosstalkWaveform(win, inputs = {}, samples = 64) {
    if (!win) return null;
    const tr = Math.max(10, inputs.riseTimePs || 250);
    const td = Math.max(5, win.tdPs || 40);
    const tMax = Math.max(tr * 2.5, 2 * td + tr * 1.8);
    const peakNext = Math.max(0, win.nextMv || 0);
    const peakFext = Math.max(0, win.fextMv || 0);
    const fextSign = (win.kf || 0) < 0 ? -1 : 1;
    const tPs = [], nextMv = [], fextMv = [];
    const ramp = t => (t <= 0 ? 0 : t >= tr ? 1 : t / tr);
    for (let i = 0; i < samples; i++) {
      const t = (i / (samples - 1)) * tMax;
      // NEXT(t): rises over [0, tr], plateaus until 2*td, falls over [2*td, 2*td+tr]
      const nEnv = Math.max(0, ramp(t) - ramp(t - 2 * td));
      // FEXT(t): derivative pulse centered around [td, td + tr]
      const fEnv = t >= td && t <= td + tr ? Math.sin(Math.PI * (t - td) / tr) : 0;
      tPs.push(t);
      nextMv.push(peakNext * nEnv);
      fextMv.push(fextSign * peakFext * fEnv);
    }
    return { tPs, nextMv, fextMv, tMaxPs: tMax, peakNextMv: peakNext, peakFextMv: peakFext, tdPs: td, trPs: tr };
  }

  const api = {
    autoPartner, lineTarget, inferSignalPreset,
    solveCrossSectionMoM,
    scanCoupledNeighbors,
    computeCrosstalkWaveform,
    analyze,
    screenEMI,
    buildOverlayRoute
  };

  root.KiCadFastSI = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
