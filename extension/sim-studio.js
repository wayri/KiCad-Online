/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* Interactive KiCad-Inherited Simulation Studio, Eye Diagram, TDR & Wavefront Delay Animator UI. */
((root) => {
  'use strict';

  const CSS = `
.kivi-studio{display:grid;gap:12px;padding:12px;font:13px system-ui,sans-serif;color:var(--ink,#e3eaf4)}
.studio-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}
.studio-card{background:var(--panel,#1c2633);border:1px solid var(--line,#344254);border-radius:10px;padding:12px;display:grid;gap:8px;align-content:start}
.studio-card h3{margin:0;font-size:13px;font-weight:650;display:flex;align-items:center;justify-content:space-between;gap:8px}
.studio-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.studio-row label{display:grid;gap:3px;font-size:11px;color:var(--muted,#9fb0c3);min-width:92px;flex:1}
.studio-card textarea{width:100%;min-height:170px;font:12px/1.45 ui-monospace,monospace;background:var(--bg,#121821);color:inherit;border:1px solid var(--line,#344254);border-radius:6px;padding:8px;resize:vertical}
.studio-card input,.studio-card select,.studio-card button{font:inherit;color:inherit;background:var(--bg,#121821);border:1px solid var(--line,#344254);border-radius:5px;padding:4px 8px;min-height:30px}
.studio-card button{cursor:pointer}
.studio-card button.primary{background:#1c6ec7;border-color:#2b82e0;color:#fff;font-weight:600}
.studio-metrics{display:flex;gap:8px;flex-wrap:wrap;font:12px ui-monospace,monospace}
.studio-chip{background:var(--bg,#121821);border:1px solid var(--line,#344254);border-radius:6px;padding:4px 8px}
.studio-chip.pass{border-color:#2ea043;color:#56d364}
.studio-chip.fail{border-color:#f85149;color:#ff7b72}
.studio-canvas{width:100%;height:220px;display:block;border-radius:6px;border:1px solid var(--line,#344254);background:#0d131b}
.studio-audit{font-size:11px;color:var(--muted,#9fb0c3);max-height:100px;overflow:auto;white-space:pre-wrap}
`;

  function mount(container, options = {}) {
    if (!container?.ownerDocument) throw Error('Choose a valid Sim Studio container.');
    const doc = container.ownerDocument;
    const win = doc.defaultView || root;
    const make = (tag, text) => { const n = doc.createElement(tag); if (text !== undefined) n.textContent = String(text); return n; };

    const section = make('section');
    section.className = 'kivi-studio';
    section.append(make('style', CSS));

    const grid = make('div');
    grid.className = 'studio-grid';
    section.append(grid);

    // --- Card 1: KiCad Inherited Circuit + SPICE Simulation Builder ---
    const simCard = make('div'); simCard.className = 'studio-card';
    const simHead = make('h3', 'KiCad Inherited Circuit & SPICE Studio');
    const inheritBtn = make('button', 'Inherit Open Schematic');
    inheritBtn.type = 'button';
    inheritBtn.hidden = typeof options.readSchematicFiles !== 'function';
    simHead.append(inheritBtn);

    const templateRow = make('div'); templateRow.className = 'studio-row';
    const tplSelect = make('select');
    const templates = root.KiCadCircuitSimulator?.TEMPLATES || {};
    for (const [key, tpl] of Object.entries(templates)) {
      const opt = make('option', tpl.title); opt.value = key; tplSelect.append(opt);
    }
    const modelSelect = make('select');
    const groupedModels = root.KiCadSimModels?.listModelsByType?.() || {};
    modelSelect.append(make('option', 'Internal device models…'));
    for (const [type, list] of Object.entries(groupedModels)) {
      for (const m of list) {
        const opt = make('option', `${type}: ${m.name} — ${m.label}`);
        opt.value = m.name;
        modelSelect.append(opt);
      }
    }
    templateRow.append(tplSelect, modelSelect);

    const netlistArea = make('textarea');
    netlistArea.setAttribute('aria-label', 'SPICE netlist');
    netlistArea.value = templates.rc_lowpass?.netlist || '';

    const auditBox = make('div'); auditBox.className = 'studio-audit';

    const simActions = make('div'); simActions.className = 'studio-row';
    const runBtn = make('button', 'Run Simulation'); runBtn.type = 'button'; runBtn.className = 'primary';
    const exportBtn = make('button', 'Export .cir'); exportBtn.type = 'button';
    const simStatus = make('span'); simStatus.style.fontSize = '12px';
    simActions.append(runBtn, exportBtn, simStatus);

    simCard.append(simHead, templateRow, netlistArea, auditBox, simActions);

    // --- Card 2: Signal Integrity Lab (Eye Diagram, TDR & Time-Delay Wavefront) ---
    const siCard = make('div'); siCard.className = 'studio-card';
    siCard.append(make('h3', 'Signal Integrity: Eye Diagram, TDR & Wavefront Delay'));

    const siInputs = make('div'); siInputs.className = 'studio-row';
    const field = (label, value, step = 'any') => {
      const l = make('label', label), inp = make('input');
      inp.type = 'number'; inp.value = String(value); inp.step = step;
      l.append(inp); siInputs.append(l); return inp;
    };
    const inRate = field('Data rate (Gbps)', 2.5, '0.1');
    const inRise = field('Rise time (ps)', 80, '5');
    const inLen = field('Trace len (mm)', 80, '5');
    const inZ0 = field('Trace Z0 (Ω)', 50, '1');
    const inRdrv = field('Driver R (Ω)', 45, '1');
    const inRterm = field('Term R (Ω)', 50, '1');
    const inCload = field('Load C (pF)', 1.5, '0.1');

    const siActions = make('div'); siActions.className = 'studio-row';
    const runEyeBtn = make('button', 'Run Eye Diagram'); runEyeBtn.type = 'button'; runEyeBtn.className = 'primary';
    const runTdrBtn = make('button', 'Run TDR Z(t)'); runTdrBtn.type = 'button';
    const injectBtn = make('button', 'Extract RLGC to Netlist'); injectBtn.type = 'button';
    siActions.append(runEyeBtn, runTdrBtn, injectBtn);

    const eyeCanvas = make('canvas'); eyeCanvas.className = 'studio-canvas';
    eyeCanvas.setAttribute('role', 'img'); eyeCanvas.setAttribute('aria-label', 'Simulated eye diagram');
    const eyeMetrics = make('div'); eyeMetrics.className = 'studio-metrics';

    // Wavefront Delay Animator controls
    const wfRow = make('div'); wfRow.className = 'studio-row';
    const wfPlayBtn = make('button', '▶ Animate Delay'); wfPlayBtn.type = 'button';
    const wfScrub = make('input'); wfScrub.type = 'range'; wfScrub.min = '0'; wfScrub.max = '100'; wfScrub.value = '0'; wfScrub.style.flex = '1';
    const wfTimeLabel = make('span', '0.0 ps'); wfTimeLabel.style.font = '12px ui-monospace,monospace';
    wfRow.append(wfPlayBtn, wfScrub, wfTimeLabel);

    const wfCanvas = make('canvas'); wfCanvas.className = 'studio-canvas'; wfCanvas.style.height = '140px';
    wfCanvas.setAttribute('role', 'img'); wfCanvas.setAttribute('aria-label', 'Time-delay wavefront animation');

    siCard.append(siInputs, siActions, eyeCanvas, eyeMetrics, wfRow, wfCanvas);
    grid.append(simCard, siCard);
    container.append(section);

    // --- Event Wiring ---
    tplSelect.onchange = () => {
      const tpl = templates[tplSelect.value];
      if (tpl) { netlistArea.value = tpl.netlist; auditBox.textContent = ''; }
    };

    inheritBtn.onclick = async () => {
      if (!root.KiCadCircuitExtractor || typeof options.readSchematicFiles !== 'function') return;
      try {
        simStatus.textContent = 'Inheriting KiCad schematic…';
        const schFiles = await options.readSchematicFiles();
        const extracted = root.KiCadCircuitExtractor.extractFromProject(schFiles);
        const supplies = extracted.powerRails.map(r => ({ node: r.node, voltage: r.suggestedVoltage }));
        const firstSignal = extracted.nodes.find(n => !extracted.powerRails.some(r => r.node === n));
        const stimuli = firstSignal ? [{ node: firstSignal, dc: 0, acMag: 1, pulse: '0 3.3 0 1u 1u 1m 2m' }] : [];
        netlistArea.value = extracted.composeNetlist({ supplies, stimuli, analyses: ['.op', '.ac dec 40 10 10meg'] });
        auditBox.textContent =
          `Inherited ${extracted.components.length} active devices, ${extracted.nodes.length} nodes, ${extracted.powerRails.length} rails.` +
          (extracted.excluded.length ? `\nExcluded (${extracted.excluded.length}): ` + extracted.excluded.map(e => `${e.reference} [${e.reason}]`).join(', ') : '');
        simStatus.textContent = 'Base KiCad circuit inherited.';
      } catch (err) {
        simStatus.textContent = 'Inherit error: ' + err.message;
      }
    };

    runBtn.onclick = () => {
      if (!root.KiCadCircuitSimulator) return;
      try {
        const res = root.KiCadCircuitSimulator.simulate(netlistArea.value, 'sim-studio.cir');
        simStatus.textContent = `Solved: ${res.plots.length} plot(s), ${res.tables.length} table(s).`;
        options.onResult?.(res, netlistArea.value);
      } catch (err) {
        simStatus.textContent = 'Error: ' + err.message;
      }
    };

    exportBtn.onclick = () => {
      const blob = new Blob([netlistArea.value], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = make('a'); a.href = url; a.download = 'kicad-online-sim.cir'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    function currentChannel() {
      const len = Math.max(1, Number(inLen.value) || 80);
      const z0 = Math.max(10, Number(inZ0.value) || 50);
      const delayPs = len * 6.4;
      return [
        { layer: 'F.Cu', lengthMm: len * 0.45, z0, delayPs: delayPs * 0.45, rOhm: 0.04 * len * 0.45, lNh: (z0 * delayPs * 0.45) / 1000, cPf: (delayPs * 0.45) / z0 },
        { layer: 'F.Cu→In2.Cu', lengthMm: 1.2, z0: z0 * 0.82, delayPs: 18, rOhm: 0.008, lNh: 0.65, cPf: 0.4, isVia: true },
        { layer: 'In2.Cu', lengthMm: len * 0.55, z0: z0 * 1.04, delayPs: delayPs * 0.55, rOhm: 0.05 * len * 0.55, lNh: (z0 * 1.04 * delayPs * 0.55) / 1000, cPf: (delayPs * 0.55) / (z0 * 1.04) }
      ];
    }

    function drawEye(eye) {
      const w = eyeCanvas.clientWidth || 440, h = eyeCanvas.clientHeight || 220, dpr = Math.min(2, win.devicePixelRatio || 1);
      eyeCanvas.width = Math.round(w * dpr); eyeCanvas.height = Math.round(h * dpr);
      const ctx = eyeCanvas.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0d131b'; ctx.fillRect(0, 0, w, h);
      const pad = { l: 42, r: 16, t: 16, b: 24 }, pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
      const yMax = Math.max(eye.vFinal * 1.3, 0.2), yMin = -eye.vFinal * 0.25;
      const sx = u => pad.l + (u / 2) * pw, sy = v => pad.t + ph - ((v - yMin) / (yMax - yMin)) * ph;

      ctx.strokeStyle = '#243244'; ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = pad.t + (i / 4) * ph;
        ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
      }
      // Eye traces
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)'; ctx.lineWidth = 1.25;
      for (const slice of eye.tracesV) {
        ctx.beginPath();
        for (let i = 0; i < slice.length; i++) {
          const x = sx(eye.timeUi[i]), y = sy(slice[i]);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // Eye mask hexagon at center of UI 1 (0.5 UI)
      ctx.strokeStyle = eye.maskPass ? '#56d364' : '#ff7b72';
      ctx.fillStyle = eye.maskPass ? 'rgba(86,211,100,0.12)' : 'rgba(255,123,114,0.16)';
      ctx.lineWidth = 1.5;
      const mx1 = sx(0.3), mx2 = sx(0.7), my1 = sy(eye.vMid + eye.vFinal * 0.175), my2 = sy(eye.vMid - eye.vFinal * 0.175);
      ctx.fillRect(mx1, my1, mx2 - mx1, my2 - my1);
      ctx.strokeRect(mx1, my1, mx2 - mx1, my2 - my1);

      ctx.fillStyle = '#9fb0c3'; ctx.font = '10px ui-monospace,monospace';
      ctx.fillText('0 UI', pad.l, h - 7); ctx.fillText('1 UI', sx(1) - 12, h - 7); ctx.fillText('2 UI', w - pad.r - 24, h - 7);
      ctx.fillText(eye.vFinal.toFixed(2) + ' V', 4, sy(eye.vFinal) + 3);

      eyeMetrics.replaceChildren();
      const chip = (txt, cls = '') => { const s = make('span', txt); s.className = 'studio-chip ' + cls; eyeMetrics.append(s); };
      chip(`Mask: ${eye.maskPass ? 'PASS' : 'FAIL'}`, eye.maskPass ? 'pass' : 'fail');
      chip(`Height: ${(eye.eyeHeightV * 1000).toFixed(0)} mV`);
      chip(`Width: ${eye.eyeWidthPs.toFixed(1)} ps (${(eye.eyeWidthUi * 100).toFixed(0)}% UI)`);
      chip(`Jitter: ${eye.jitterPs.toFixed(1)} ps`);
      chip(`Overshoot: ${eye.overshootPct.toFixed(1)}%`);
    }

    runEyeBtn.onclick = () => {
      if (!root.KiCadSIEngine) return;
      try {
        const eye = root.KiCadSIEngine.simulateEyeDiagram(currentChannel(), {
          dataRateGbps: Number(inRate.value), riseTimePs: Number(inRise.value),
          rDriver: Number(inRdrv.value), rTerm: Number(inRterm.value), cLoadPf: Number(inCload.value)
        });
        drawEye(eye);
      } catch (err) { simStatus.textContent = 'Eye error: ' + err.message; }
    };

    runTdrBtn.onclick = () => {
      if (!root.KiCadSIEngine) return;
      try {
        const tdr = root.KiCadSIEngine.simulateTDR(currentChannel(), {
          riseTimePs: Number(inRise.value), rLoad: Number(inRterm.value), zRef: Number(inZ0.value)
        });
        options.onResult?.({
          kind: 'Browser TDR Impedance Profile', family: 'spice', familyLabel: 'SI Engine',
          path: 'tdr-profile.raw', title: 'TDR Z(t)', spice: true,
          plots: [tdr.plot], tables: [], fields: [
            { path: 'One-way delay', value: tdr.oneWayPs.toFixed(1) + ' ps' },
            { path: 'Round-trip delay', value: tdr.roundTripPs.toFixed(1) + ' ps' },
            { path: 'Impedance range', value: `${tdr.minZ.toFixed(1)} – ${tdr.maxZ.toFixed(1)} Ω` }
          ], warnings: []
        }, '');
      } catch (err) { simStatus.textContent = 'TDR error: ' + err.message; }
    };

    injectBtn.onclick = () => {
      if (!root.KiCadSIEngine) return;
      try {
        const ext = root.KiCadSIEngine.extractRouteParasitics(currentChannel(), { riseTimePs: Number(inRise.value) });
        netlistArea.value = [
          '* Extracted PCB Route Parasitic RLGC Simulation',
          `V1 drv 0 AC 1 PULSE(0 1 0 ${inRise.value}p ${inRise.value}p 5n 10n)`,
          `R_drv drv tx ${inRdrv.value}`,
          ...ext.subcktLines,
          `R_term rx 0 ${inRterm.value}`,
          `C_load rx 0 ${inCload.value}p`,
          '.ac dec 40 1meg 10g',
          '.tran 10p 3n',
          '.end'
        ].join('\n');
        simStatus.textContent = `Extracted ${ext.segmentCount}-stage RLGC ladder (${ext.totalDelayPs.toFixed(1)} ps).`;
      } catch (err) { simStatus.textContent = 'Extract error: ' + err.message; }
    };

    // --- Time-Delay Wavefront Animation ---
    let wfTimeline = null, wfPlaying = false, wfRaf = 0, wfCurrentPs = 0;
    const buildDemoTimeline = () => {
      const len = Math.max(10, Number(inLen.value) || 80);
      return root.KiCadSIEngine?.createWavefrontTimeline([
        { net: 'CLK_P', segments: [{ start: [20, 28], end: [20 + len * 3, 28], layer: 'F.Cu', lengthMm: len, delayPs: len * 6.2 }] },
        { net: 'CLK_N', segments: [{ start: [20, 58], end: [20 + len * 2.95, 58], layer: 'F.Cu', lengthMm: len * 0.98, delayPs: len * 6.08 }] },
        { net: 'DATA_0', segments: [{ start: [20, 92], end: [20 + len * 3.25, 92], layer: 'In2.Cu', lengthMm: len * 1.12, delayPs: len * 7.1 }] }
      ]);
    };

    function drawWavefront(tPs) {
      if (!wfTimeline) wfTimeline = buildDemoTimeline();
      if (!wfTimeline) return;
      const w = wfCanvas.clientWidth || 440, h = wfCanvas.clientHeight || 140, dpr = Math.min(2, win.devicePixelRatio || 1);
      wfCanvas.width = Math.round(w * dpr); wfCanvas.height = Math.round(h * dpr);
      const ctx = wfCanvas.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0d131b'; ctx.fillRect(0, 0, w, h);
      const states = wfTimeline.sampleAt(tPs);
      const colors = ['#38bdf8', '#a78bfa', '#34d399'];
      const trackW = Math.max(80, w - 150);
      states.forEach((st, idx) => {
        const y = 26 + idx * 36;
        ctx.fillStyle = '#9fb0c3'; ctx.font = '11px ui-monospace,monospace';
        ctx.fillText(st.net, 10, y + 4);
        ctx.strokeStyle = '#243244'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(76, y); ctx.lineTo(76 + trackW * (st.totalDelayPs / wfTimeline.maxDelayPs), y); ctx.stroke();
        const headX = 76 + trackW * (st.totalDelayPs / wfTimeline.maxDelayPs) * st.progress;
        ctx.strokeStyle = colors[idx % colors.length]; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(76, y); ctx.lineTo(headX, y); ctx.stroke();
        ctx.fillStyle = st.arrived ? '#56d364' : '#ffffff';
        ctx.beginPath(); ctx.arc(headX, y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#dce7f5';
        ctx.fillText(`${st.totalDelayPs.toFixed(0)} ps`, w - 62, y + 4);
      });
      wfTimeLabel.textContent = `${tPs.toFixed(1)} / ${wfTimeline.maxDelayPs.toFixed(0)} ps (skew ${wfTimeline.skewPs.toFixed(1)} ps)`;
    }

    wfScrub.oninput = () => {
      if (!wfTimeline) wfTimeline = buildDemoTimeline();
      wfCurrentPs = (Number(wfScrub.value) / 100) * (wfTimeline?.maxDelayPs || 100);
      drawWavefront(wfCurrentPs);
    };

    wfPlayBtn.onclick = () => {
      wfTimeline = buildDemoTimeline();
      wfPlaying = !wfPlaying;
      wfPlayBtn.textContent = wfPlaying ? '⏸ Pause' : '▶ Animate Delay';
      if (!wfPlaying) { win.cancelAnimationFrame?.(wfRaf); return; }
      let last = win.performance?.now?.() || Date.now();
      const tick = now => {
        if (!wfPlaying) return;
        const dt = Math.min(50, (now || Date.now()) - last); last = now || Date.now();
        wfCurrentPs = (wfCurrentPs + (wfTimeline.maxDelayPs * dt) / 2400) % (wfTimeline.maxDelayPs * 1.15);
        wfScrub.value = String(Math.min(100, Math.round((wfCurrentPs / wfTimeline.maxDelayPs) * 100)));
        drawWavefront(wfCurrentPs);
        wfRaf = (win.requestAnimationFrame || (fn => setTimeout(fn, 16)))(tick);
      };
      wfRaf = (win.requestAnimationFrame || (fn => setTimeout(fn, 16)))(tick);
    };

    // Initial render
    setTimeout(() => { try { runEyeBtn.onclick(); drawWavefront(0); } catch {} }, 0);

    return {
      element: section,
      dispose() { wfPlaying = false; win.cancelAnimationFrame?.(wfRaf); section.remove(); }
    };
  }

  const API = { mount };
  root.KiCadSimStudio = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof globalThis === 'object' ? globalThis : this);
