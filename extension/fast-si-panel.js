/* Docked Fast Interference Check side panel: auto-solved from selection with full manual override,
 * multi-mode 2D/3D overlays (Crosstalk, NEXT, FEXT, E/H Field, Hotspots, TDR), and hotspot zoom. */
((root) => {
  "use strict";

  function open(doc, {
    host,
    experimentalSI = false,
    ast,
    initialNet = "", findPartner, tuningProfile,
    onOverlay,
    onFocusHotspot,
    onHoverNet,
    onClearOverlay
  } = {}) {
    const engine = root.KiCadFastSI || (typeof require === "function" ? require("./fast-si.js") : null);
    const ti = root.KiCadTraceImpedance || (typeof require === "function" ? require("./trace-impedance.js") : null);
    if (!engine) throw new Error("Fast Interference Check engine is unavailable.");

    const make = (tag, text, cls) => {
      const el = doc.createElement(tag);
      if (text) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    };
    const fmt = (n, unit, digits = 2) => (Number.isFinite(n) ? `${Number(n.toFixed(digits))} ${unit}` : "—");

    const surface = make("section", "", "fast-si-panel");
    surface.setAttribute("aria-label", "Fast Interference Check");

    const allNets = (ti?.listNets ? ti.listNets(ast) : [])
      .filter(n => n?.name && !/^(?:GND|AGND|DGND|PGND|VSS|VCC|VDD|\+\d|\-\d)/i.test(n.name));

    let currentNet = initialNet || allNets[0]?.name || "";
    let currentViewMode = "crosstalk";
    let elevation3D = false;
    let lastResult = null;
    let disposed = false;
    let manualOverrides = {};

    // Top bar: Edit inputs toggle + View Mode selector
    const topBar = make("div", "", "fast-si-topbar");
    const editBtn = make("button", "Edit inputs", "fast-si-edit-btn");
    editBtn.type = "button";
    editBtn.setAttribute("aria-expanded", "false");
    const badge = make("span", "2D MoM screening", "fast-si-badge");
    const scopeDisclosure = make("details", "", "analysis-info");
    const scopeSummary = make("summary", "ⓘ");
    scopeSummary.setAttribute("aria-label", "Fast Interference Check assumptions and scope");
    scopeSummary.title = "Screening scope and assumptions";
    const scopeBody = make("div", "", "analysis-info-content");
    scopeBody.append(
      make("strong", "Fast Interference Check scope"),
      make("p", "Each leg is screened separately. Each neighbor shows its stronger leg, without assuming cancellation. Skew uses straight trace totals and estimated propagation, excluding vias, arcs and branches as paths. Loss and isolated Z₀ refer to the selected leg."),
      make("p", "Zdiff uses matched-width parallel overlaps on one layer within the search radius. Unmatched spans are excluded. Targets use the saved tuning profile, protocol guide or a preset. Confirm the tolerance and stack before review."),
      make("p", "Five samples along each aggressor overlap check adjacent saved power or ground fills. Narrow gaps may be missed. Each uncovered sample adds 7% to estimated coupling, up to 35%. Guard estimates assume one continuous grounded trace and do not verify stitching."),
      make("p", "Quasi-static 2D MoM + segmented MTL pairwise screening · net-preset or manual edge inputs · excludes IBIS driver/receiver models, simultaneous multi-aggressor superposition, and 3D full-wave discontinuities. Use full-wave EM / SPICE+IBIS for sign-off.")
    );
    scopeDisclosure.append(scopeSummary, scopeBody);
    topBar.append(editBtn, badge, scopeDisclosure);

    // Collapsible manual setup drawer (auto-populated from net preset)
    const setupBox = make("form", "", "fast-si-setup");
    setupBox.hidden = true;

    const netSelect = make("select");
    netSelect.setAttribute("aria-label", "Aggressor net");
    const ensureNetOption = (name) => {
      if (!name) return;
      if (![...netSelect.options].some(o => o.value === name)) {
        const opt = make("option", name);
        opt.value = name;
        netSelect.append(opt);
      }
    };
    const mateSelect = make("select");
    mateSelect.setAttribute("aria-label", "Differential partner");
    const single = make("option", "Single-ended");
    single.value = "";
    mateSelect.append(single);
    for (const n of allNets) {
      const a=make("option",n.name), b=make("option",n.name);
      a.value=b.value=n.name;
      netSelect.append(a);mateSelect.append(b);
    }
    if (currentNet) ensureNetOption(currentNet);
    netSelect.value = currentNet;

    const numInput = (val, step, min, aria) => {
      const inp = make("input");
      inp.type = "number"; inp.step = step; inp.min = min; inp.value = String(val);
      inp.setAttribute("aria-label", aria);
      return inp;
    };
    const preset0 = engine.inferSignalPreset(currentNet);
    const riseInput = numInput(preset0.riseTimePs, "10", "5", "Rise time (ps)");
    const swingInput = numInput(preset0.swingV, "0.1", "0.1", "Voltage swing (V)");
    const freqInput = numInput(preset0.freqGHz, "0.1", "0.001", "Frequency (GHz)");
    const targetZInput = numInput(preset0.targetZ0, "1", "10", "Target Z0 (Ohm)");
    const loadInput = numInput(preset0.targetZ0, "1", "10", "Load termination (Ohm)");
    const radiusInput = numInput(1.5, "0.1", "0.2", "Neighbor search radius (mm)");
    const spacingRuleSelect = make("select");
    spacingRuleSelect.setAttribute("aria-label", "Spacing rule (2W / 3W / 5H)");
    for (const [val, txt] of [
      ["auto", "Auto (2W + 3W)"],
      ["2w", "2W rule (critical)"],
      ["3w", "3W rule (standard)"],
      ["5h", "5H rule (dielectric)"],
      ["all", "2W + 3W + 5H (strict)"]
    ]) {
      const opt = make("option", txt);
      opt.value = val;
      spacingRuleSelect.append(opt);
    }
    spacingRuleSelect.value = "auto";
    const broadsideCheck = make("input");
    broadsideCheck.type = "checkbox"; broadsideCheck.checked = true;

    const field = (labelText, control) => {
      const l = make("label");
      l.append(make("span", labelText), control);
      return l;
    };
    const targetDiff = numInput(100,"any","1","Target differential impedance");
    const tolerance = numInput(10,"any","0.01","Impedance tolerance (%)");
    tolerance.max="99.99";
    for(const input of [riseInput,swingInput,freqInput,targetZInput,loadInput])input.step="any";
    const diffField = field("Target Zdiff (Ω)",targetDiff);
    const grid2 = make("div", "", "fast-si-setup-grid");
    grid2.append(
      field("Rise time (ps)", riseInput),
      field("Swing (V)", swingInput),
      field("Frequency (GHz)", freqInput),
      field("Target Z₀ (Ω)", targetZInput), diffField, field("Tolerance (±%)",tolerance),
      field("Termination (Ω)", loadInput),
      field("Search radius (mm)", radiusInput),
      field("Spacing rule", spacingRuleSelect)
    );
    const broadsideRow = make("label", "", "fast-si-check-row");
    broadsideRow.append(broadsideCheck, make("span", "Include broadside adjacent layers"));

    const runBtn = make("button", "Run Interference Check", "fast-si-run-btn");
    runBtn.type = "submit";
    const autoBtn = make("button", "Reset to Auto", "fast-si-reset-btn");
    autoBtn.type = "button";
    const setupActions = make("div", "", "fast-si-setup-actions");
    setupActions.append(runBtn, autoBtn);

    setupBox.append(field("Aggressor net", netSelect),field("Differential partner",mateSelect),grid2, broadsideRow, setupActions);

    editBtn.onclick = () => {
      const openNow = setupBox.hidden;
      setupBox.hidden = !openNow;
      editBtn.setAttribute("aria-expanded", String(openNow));
    };

    // View mode & 3D plot controls
    const viewBar = make("div", "", "fast-si-viewbar");
    const modeSelect = make("select");
    modeSelect.setAttribute("aria-label", "Fast Interference Check overlay mode");
    for (const [val, txt] of [
      ["crosstalk", "Crosstalk & Noise Halo (mV)"],
      ["field", "Magnetic H-Rings & E-Field (2D/3D)"],
      ["next", "NEXT (Near-End mV)"],
      ["fext", "FEXT (Far-End mV)"],
      ["hotspots", "Hotspots & 2W/3W/5H Violations"],
      ["tdr", "Impedance mismatch (Ω)"]
    ]) {
      const opt = make("option", txt);
      opt.value = val;
      modeSelect.append(opt);
    }
    const elevCheck = make("input");
    elevCheck.type = "checkbox"; elevCheck.checked = elevation3D;
    const elevRow = make("label", "", "fast-si-check-row");
    elevRow.append(elevCheck, make("span", "3D Z-height plot & E/H field contours (cursor snaps)"));
    viewBar.append(field("Overlay view", modeSelect), elevRow);

    const status = make("p", "", "fast-si-status");
    const output = make("div", "", "fast-si-output");

    const sections = make("div", "", "fast-si-sections");
    const interference = make("button","Interference check");
    const emi = make("button","Fast EMI");
    sections.setAttribute("role","group");
    sections.setAttribute("aria-label","Fast SI analysis");
    sections.append(interference,emi);
    interference.type = emi.type = "button";
    const stitchRadius = numInput(2,"0.1","0.1","Ground via search radius (mm)");
    stitchRadius.max = "50";
    const emiSettings = make("div","","fast-si-viewbar");
    emiSettings.append(field("Ground via search radius (mm)",stitchRadius));
    let emiActive = false;

    function renderEMI(res) {
      output.replaceChildren();
      const heading = make("div","","fast-si-head");
      heading.append(make("strong", [res.net,res.pair?.mate].filter(Boolean).join(" / ")),
        make("small","Geometry screening only. Emissions and compliance require separate verification."));
      output.append(heading);
      let report;
      try {
        report = engine.screenEMI(ast,res,Number(stitchRadius.value));
      } catch (err) {
        output.append(make("p",err.message,"hint"));
        return;
      }
      const {checkedMm,unknownMm,exposedMm,viaCount,missingVias,unknownVias,findings} = report;
      const stats = make("div","","fast-si-viewbar");
      stats.append(make("strong","Adjacent ground coverage"),
        make("span",checkedMm ? fmt(exposedMm,"mm")+" without ground out of "+fmt(checkedMm,"mm")+" sampled" : "No adjacent saved ground fill to evaluate"),
        make("small",fmt(unknownMm,"mm")+" unchecked · straight segments only"),
        make("strong","Return stitching"),
        make("span",viaCount ? missingVias+" of "+(viaCount-unknownVias)+" checked vias lack a nearby ground via · "+unknownVias+" unchecked" : "No signal vias"));
      const scope = make("details");
      scope.append(make("summary","How to interpret this check"),
        make("p","Samples straight trace centers against adjacent saved GND/VSS fills, up to 64 points per segment and 8,192 total. Missing fill data is unchecked. Narrow gaps, arcs, power references and unnamed grounds can be missed."),
        make("p","Via proximity uses matching or wider layer spans. Confirm electrical continuity and actual reference layers. Up to 12 gaps and 12 vias are shown."));
      output.append(stats,scope);
      if (findings.length) output.append(make("strong","Inspect on board"));
      for (const item of findings) {
        const row = make("button","","fast-si-victim-row");
        row.type = "button";
        row.append(make("strong",item.net+" · "+item.layer),
          make("span",item.kind==="via" ? "Check stitching to "+item.to : "Review ground gap · ≈"+fmt(item.mm,"mm")),
          make("small","X "+fmt(item.x,"mm")+" · Y "+fmt(item.y,"mm")));
        row.onclick = () => onFocusHotspot?.(item);
        output.append(row);
      }
    }

    function selectSection(showEMI) {
      if (experimentalSI !== true) return;
      emiActive = showEMI;
      runBtn.textContent = showEMI ? "Run Fast EMI" : "Run Interference Check";
      emi.setAttribute("aria-pressed",String(showEMI));
      interference.setAttribute("aria-pressed",String(!showEMI));
      viewBar.hidden = showEMI;
      emiSettings.hidden = !showEMI;
      if (showEMI) {
        onHoverNet?.(null);
        onClearOverlay?.();
      }
      if (lastResult) {
        renderResult(lastResult);
        pushOverlay();
      }
    }
    interference.onclick = () => selectSection(false);
    emi.onclick = () => selectSection(true);
    stitchRadius.onchange = () => { if (emiActive && lastResult) renderEMI(lastResult); };
    selectSection(false);

    let chosenProtocol;
    function evidence(){
      const mate=mateSelect.value;
      const a=tuningProfile?.(currentNet), b=mate && tuningProfile?.(mate);
      const conflict=mate && a?.kind==="differential" && b?.kind==="differential" && a.targetOhms!==b.targetOhms;
      return {tuningProfile:conflict?null:mate && b?.kind==="differential"?b:a, conflict,
        protocol:chosenProtocol || root.KiCadTraceImpedancePanel?.protocolFor?.(currentNet)};
    }
    function setTargets(){
      const mate=mateSelect.value;
      const target=engine.lineTarget(currentNet,mate,evidence());
      diffField.hidden=!mate;
      targetDiff.disabled=!mate;
      if(mate)targetDiff.value=String(target.nominal);
      const z0=engine.lineTarget(currentNet,"",evidence()).nominal;
      targetZInput.value=loadInput.value=String(z0);
      tolerance.value=String(Number(target.tolerance.toFixed(4)));
    }
    mateSelect.onchange=setTargets;
    function applyPresetToInputs(netName,mate,protocol) {
      const p = engine.inferSignalPreset(netName);
      riseInput.value = String(p.riseTimePs);
      swingInput.value = String(p.swingV);
      freqInput.value = String(p.freqGHz);
      spacingRuleSelect.value = "auto";
      chosenProtocol=protocol;
      for(const option of mateSelect.options)option.disabled=Boolean(option.value)&&option.value===netName;
      const candidate=mate??findPartner?.(netName)??engine.autoPartner(allNets.map(n=>n.name),netName);
      mateSelect.value=candidate && candidate!==netName && allNets.some(n=>n.name===candidate)?candidate:"";
      setTargets();
      manualOverrides = {};
    }

    function pushOverlay() {
      if (emiActive || !lastResult || !onOverlay) return;
      if(currentViewMode==="tdr"&&!lastResult.impedance.worst){onClearOverlay?.();return;}
      const route = engine.buildOverlayRoute(lastResult, currentViewMode, elevation3D);
      onOverlay(route, lastResult);
    }

    function renderResult(res) {
      if (emiActive) return renderEMI(res);
      output.replaceChildren();
      const s = res.summary;
      const head = make("div", "", "fast-si-head");
      head.append(
        make("strong", res.pair ? res.net+" ↔ "+res.pair.mate : res.net),
        make("small", `${res.preset.label} · tr=${res.inputs.riseTimePs} ps · ${res.inputs.swingV} V · ${res.inputs.freqGHz} GHz`)
      );

      // Legend gradient bar
      const legend = make("div", "", "fast-si-legend");
      const bar = make("div", "", "fast-si-legend-bar");
      const scaleText = make("small",
        currentViewMode === "tdr"
          ? res.impedance.worst ? "0 Ω → "+fmt(res.impedance.worst.mismatchOhm,"Ω")+" Δ"+(res.pair?"Zdiff":"Z₀") : "No supported impedance sections"
          : `0 mV → ${fmt(s.peakTotalMv, "mV")} (${fmt(Math.max(s.peakNextPct, s.peakFextPct), "%", 1)} swing)`
      );
      legend.append(bar, scaleText);

      // KPI grid (2-column sleek tiles)
      const kpis = make("dl", "", "trace-impedance-metrics fast-si-kpis");
      const addKpi = (label, val, cls = "") => {
        const tile = make("div");
        const dt = make("dt", label);
        const dd = make("dd", val, cls);
        tile.append(dt, dd);
        kpis.append(tile);
      };
      const {target,worst,checkedMm,outsideMm,assumed}=res.impedance;
      const kind=res.pair?"Zdiff":"Z₀";
      head.append(make("small",target.source+" · "+kind+" "+fmt(target.nominal,"Ω")+" ±"+fmt(target.tolerance,"%",2)));
      if(res.pair){
        addKpi("Trace length skew",fmt(res.pair.lengthSkewMm,"mm",3));
        addKpi("Trace delay skew",fmt(res.pair.delaySkewPs,"ps",2));
        addKpi("Via count",res.pair.viaCounts.join(" / "));
        addKpi("Leg lengths",res.pair.lengths.map(n=>Number(n.toFixed(2))).join(" / ")+" mm");
      }
      if(worst){
        addKpi("Worst "+kind,fmt(worst.z0Ohm,"Ω"),outsideMm?"trace-impedance-outside":assumed||res.impedance.uncheckedMm||res.impedance.missingReferenceMm||res.truncated?"":"trace-impedance-within");
        addKpi("Outside / checked",fmt(outsideMm,"mm")+" / "+fmt(checkedMm,"mm"));
        if(res.pair){
          addKpi("Odd / even at worst",fmt(worst.oddOhm,"Ω")+" / "+fmt(worst.evenOhm,"Ω"));
          addKpi("Edge gap at worst",fmt(worst.gapMm,"mm",3));
        }
      }
      const nextBad = s.peakNextPct >= 5;
      const fextBad = s.peakFextPct >= 5;
      addKpi("Peak NEXT", `${fmt(s.peakNextMv, "mV", 1)} (${fmt(s.peakNextDb, "dB", 1)})`, nextBad ? "trace-impedance-outside" : "trace-impedance-within");
      addKpi("Peak FEXT", `${fmt(s.peakFextMv, "mV", 1)} (${fmt(s.peakFextDb, "dB", 1)})`, fextBad ? "trace-impedance-outside" : "trace-impedance-within");
      addKpi("Avg Z₀ (TDR)", `${fmt(s.avgZ0Ohm, "Ω", 1)} (${s.zMinOhm.toFixed(0)}–${s.zMaxOhm.toFixed(0)})`);
      addKpi("Loss S₂₁ / S₁₁", `${fmt(s.s21Db, "dB", 2)} / ${fmt(s.s11Db, "dB", 1)}`);
      addKpi("Victims / Windows", `${s.victimCount} nets · ${s.windowCount} segs`);
      const spacingLabel = s.spacingRule === "2w" ? "2W Spacing" : s.spacingRule === "3w" ? "3W Spacing" : s.spacingRule === "5h" ? "5H Spacing" : "2W / 3W / 5H Spacing";
      const spacingSummary = !s.windowCount
        ? "No trace pairs"
        : s.spacingRule === "2w"
          ? `${s.rule2WViolations || 0} × 2W flags`
          : s.spacingRule === "3w"
            ? `${s.rule3WViolations || 0} × 3W flags`
            : s.spacingRule === "5h"
              ? `${s.rule5HViolations || 0} × 5H flags`
              : `${s.rule2WViolations || 0} × 2W · ${s.rule3WViolations || 0} × 3W · ${s.rule5HViolations || 0} × 5H`;
      addKpi(spacingLabel, spacingSummary,
        (s.activeSpacingViolations || s.rule2WViolations || s.rule3WViolations) ? "trace-impedance-outside" : (s.windowCount ? "trace-impedance-within" : ""));
      if (res.rlcg) {
        const r = res.rlcg;
        const rDcText = r.totalRDcOhm < 1 ? `${(r.totalRDcOhm * 1000).toFixed(1)} mΩ` : `${r.totalRDcOhm.toFixed(2)} Ω`;
        const rAcText = r.totalRAcOhm < 1 ? `${(r.totalRAcOhm * 1000).toFixed(1)} mΩ` : `${r.totalRAcOhm.toFixed(2)} Ω`;
        addKpi("RLCG · R (DC / AC)", `${rDcText} / ${rAcText}`);
        addKpi("RLCG · L / C", `${fmt(r.totalLNh, "nH", 2)} / ${fmt(r.totalCPf, "pF", 2)}`);
        addKpi("RLCG · G (@ " + r.freqGHz + " GHz)", `${fmt(r.totalGUs, "µS", 2)} · Z_eff ${fmt(r.zEffOhm, "Ω", 1)}`);
        const bk = r.breakdown;
        if (bk) {
          const parts = [
            bk.tracks?.count ? `${bk.tracks.count} traces` : null,
            bk.zones?.count ? `${bk.zones.count} zones` : null,
            bk.vias?.count ? `${bk.vias.count} vias` : null,
            bk.pads?.count ? `${bk.pads.count} pads` : null
          ].filter(Boolean).join(" · ");
          if (parts) addKpi("RLCG Copper Mix", parts);
        }
      }
      if (s.planeVoidCount > 0 || s.viaCrosstalkCount > 0 || s.shieldedCount > 0) {
        const flags = [
          s.planeVoidCount > 0 ? `${s.planeVoidCount} window${s.planeVoidCount === 1 ? "" : "s"} with fill gaps` : null,
          s.viaCrosstalkCount > 0 ? `${s.viaCrosstalkCount} via pair${s.viaCrosstalkCount === 1 ? "" : "s"}` : null,
          s.shieldedCount > 0 ? `${s.shieldedCount} guarded` : null
        ].filter(Boolean).join(" · ");
        addKpi("Return & Shielding", flags, s.planeVoidCount > 0 ? "trace-impedance-outside" : "trace-impedance-within");
      }

      output.append(head, legend, kpis);
      if(worst){
        const locate=make("button","Locate worst "+kind+" · "+worst.layer,"fast-si-edit-btn");
        locate.type="button";
        locate.onclick=()=>{
          currentViewMode=modeSelect.value="tdr";renderResult(res);pushOverlay();
          onFocusHotspot?.({x:(worst.start[0]+worst.end[0])/2,y:(worst.start[1]+worst.end[1])/2,layer:worst.layer,net:res.net});
        };
        output.append(locate);
      }else output.append(make("small","No supported "+kind+" sections within search radius."));
      const {geometryMismatchMm,missingReferenceMm,uncheckedMm}=res.impedance;
      if(geometryMismatchMm)output.append(make("small","Width or gap differs from profile · "+fmt(geometryMismatchMm,"mm")));
      if(missingReferenceMm)output.append(make("small","Sections with reference gaps · "+fmt(missingReferenceMm,"mm")));
      if(uncheckedMm)output.append(make("small","Reference unverified · "+fmt(uncheckedMm,"mm")));
      if(res.pair)output.append(make("small","External noise · stronger leg per neighbor"));
      if(res.truncated)output.append(make("small","Window limit reached · partial screen"));
      if(assumed)output.append(make("small","Estimated stack inputs · verify before use"));
      if(evidence().conflict)output.append(make("small","Pair targets disagree · set a manual target"));
      if (s.uncheckedReferenceCount && !uncheckedMm) {
        output.append(make("p", `Reference unchecked for ${s.uncheckedReferenceCount} of ${s.windowCount} windows. No adjacent saved power or ground fill identified.`, "hint"));
      }

      // Interactive 2D Cross-Section & Time-Domain NEXT/FEXT Waveform Inspector
      const inspectorBox = make("div", "", "fast-si-inspector");
      inspectorBox.hidden = true;
      const svgEl = (tag, attrs = {}) => {
        const node = doc.createElementNS ? doc.createElementNS("http://www.w3.org/2000/svg", tag) : make(tag);
        for (const [k, val] of Object.entries(attrs)) node.setAttribute(k, String(val));
        return node;
      };
      function renderVictimInspector(victim) {
        inspectorBox.replaceChildren();
        const win = victim?.peakWindow;
        if (!win) { inspectorBox.hidden = true; return; }
        inspectorBox.hidden = false;
        const hdr = make("div", "", "fast-si-inspector-head");
        hdr.append(
          make("strong", `${res.net} → ${victim.net}`),
          make("small", [
            win.topology || "microstrip",
            win.shielded ? "GND guard" : null,
            win.planeVoid ? `⚠ ${win.missedSamples}/5 samples outside reference fill` : null,
            win.viaPair ? "Via barrel" : null
          ].filter(Boolean).join(" · "))
        );
        inspectorBox.append(hdr);

        // 1. 2D Cross-Section Field SVG
        const cw = 260, ch = 84;
        const xsec = svgEl("svg", { viewBox: `0 0 ${cw} ${ch}`, class: "fast-si-svg", role: "img", "aria-label": "2D coupled cross-section" });
        const isStrip = win.topology === "symmetric-stripline" || win.topology === "asymmetric-stripline";
        // Reference plane(s)
        xsec.append(svgEl("rect", { x: 10, y: 68, width: 240, height: 6, rx: 1.5, fill: win.planeVoid ? "#7f1d1d" : "#475569" }));
        if (isStrip) xsec.append(svgEl("rect", { x: 10, y: 8, width: 240, height: 6, rx: 1.5, fill: "#475569" }));
        // Dielectric body
        xsec.append(svgEl("rect", { x: 10, y: isStrip ? 14 : 42, width: 240, height: isStrip ? 54 : 26, fill: "rgba(56,189,248,0.08)" }));
        // Aggressor & Victim copper rectangles
        const aggX = 56, vicX = 166, traceW = 38, traceY = isStrip ? 38 : 34;
        // E/H coupling field arcs
        for (let k = 0; k < 3; k++) {
          const arcY = traceY - 6 - k * 8;
          xsec.append(svgEl("path", {
            d: `M ${aggX + traceW * 0.5} ${traceY} Q 130 ${arcY} ${vicX + traceW * 0.5} ${traceY}`,
            fill: "none", stroke: k === 0 ? "#f97316" : "#38bdf8", "stroke-width": 1.3 - k * 0.25, "stroke-opacity": 0.8 - k * 0.2, "stroke-dasharray": k ? "3 2" : "none"
          }));
        }
        if (win.shielded) {
          xsec.append(svgEl("rect", { x: 121, y: traceY, width: 18, height: 8, rx: 1.5, fill: "#22c55e" }));
          const gl = svgEl("text", { x: 130, y: traceY + 20, "text-anchor": "middle", fill: "#4ade80", "font-size": 8 });
          gl.textContent = "GND";
          xsec.append(gl);
        }
        xsec.append(
          svgEl("rect", { x: aggX, y: traceY, width: traceW, height: 8, rx: 1.5, fill: "#f59e0b" }),
          svgEl("rect", { x: vicX, y: traceY, width: traceW, height: 8, rx: 1.5, fill: "#ef4444" })
        );
        const l1 = svgEl("text", { x: aggX + traceW / 2, y: traceY + 20, "text-anchor": "middle", fill: "#fcd34d", "font-size": 8.5 });
        l1.textContent = `Agg ${(win.aggWidthMm || 0.2).toFixed(2)}mm`;
        const l2 = svgEl("text", { x: vicX + traceW / 2, y: traceY + 20, "text-anchor": "middle", fill: "#fca5a5", "font-size": 8.5 });
        l2.textContent = `Vic ${(win.vicWidthMm || 0.2).toFixed(2)}mm`;
        const lg = svgEl("text", { x: 130, y: 63, "text-anchor": "middle", fill: "#94a3b8", "font-size": 8 });
        lg.textContent = `gap ${(win.edgeGapMm || 0).toFixed(3)} mm · h ${(win.hRefMm || 0.18).toFixed(2)} mm`;
        xsec.append(l1, l2, lg);
        inspectorBox.append(xsec);

        // 2. Time-Domain NEXT / FEXT Waveform SVG
        const wf = engine.computeCrosstalkWaveform?.(win, res.inputs, 64);
        if (wf && wf.tPs.length) {
          const ww = 260, wh = 72, pL = 30, pR = 8, pT = 10, pB = 16;
          const pw = ww - pL - pR, ph = wh - pT - pB;
          const peakAbs = Math.max(1, wf.peakNextMv, wf.peakFextMv);
          const midY = pT + ph * 0.55;
          const wfSvg = svgEl("svg", { viewBox: `0 0 ${ww} ${wh}`, class: "fast-si-svg", role: "img", "aria-label": "Time-domain NEXT and FEXT waveform" });
          wfSvg.append(svgEl("line", { x1: pL, y1: midY, x2: ww - pR, y2: midY, stroke: "#334155", "stroke-width": 1 }));
          const polyFor = (arr) => arr.map((val, i) => {
            const x = pL + (i / (arr.length - 1)) * pw;
            const y = midY - (val / peakAbs) * (ph * 0.45);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          }).join(" ");
          wfSvg.append(
            svgEl("polyline", { points: polyFor(wf.nextMv), fill: "none", stroke: "#f97316", "stroke-width": 1.7 }),
            svgEl("polyline", { points: polyFor(wf.fextMv), fill: "none", stroke: "#38bdf8", "stroke-width": 1.4, "stroke-dasharray": "3 2" })
          );
          const cap = svgEl("text", { x: pL, y: wh - 3, fill: "#94a3b8", "font-size": 8 });
          cap.textContent = `0 → ${wf.tMaxPs.toFixed(0)} ps · NEXT (orange) / FEXT (cyan)`;
          const yLab = svgEl("text", { x: 2, y: pT + 7, fill: "#cbd5e1", "font-size": 8 });
          yLab.textContent = `${peakAbs.toFixed(0)}mV`;
          wfSvg.append(cap, yLab);
          inspectorBox.append(wfSvg);
        }
      }

      // Terminations note if detected
      if (res.terminations?.label) {
        const termEl = make("div", `${res.terminations.status === "unterminated" ? "⚠" : "✓"} ${res.terminations.label}`, "fast-si-term");
        output.append(termEl);
      }

      // Affected neighbors & hotspots list (scrollable, color-coded, hover-blinks, click-focuses)
      const listSection = make("div", "", "fast-si-victims");
      listSection.append(make("h4", `Affected Neighbor Traces (${res.victims.length})`));
      if (!res.victims.length) {
        listSection.append(make("p", `No coupled neighbor traces found within ${res.inputs.searchRadiusMm.toFixed(2)} mm.`, "hint"));
      } else {
        const listWrap = make("div", "", "fast-si-victims-list");
        const colorFn = root.KiCadSheetHierarchyLinks?.netColor;
        let activeRow = null;
        for (const v of res.victims.slice(0, 24)) {
          const row = make("button", "", "fast-si-victim-row");
          row.type = "button";
          const vColor = colorFn ? colorFn(v.net, true) : (v.totalMv >= res.inputs.swingV * 50 ? "#ef4444" : "#38bdf8");
          if (row.style?.setProperty) row.style.setProperty("--victim-color", vColor);
          const topLine = make("div", "", "fast-si-victim-top");
          const isHot = v.totalMv >= res.inputs.swingV * 50;
          const nameEl = make("strong", v.net);
          nameEl.title = v.net;
          topLine.append(
            nameEl,
            make("span", `${fmt(v.totalMv, "mV", 1)} (${v.nextDb > v.fextDb ? fmt(v.nextDb, "dB", 1) : fmt(v.fextDb, "dB", 1)})`, isHot ? "fast-si-score fast-si-hot" : "fast-si-score")
          );
          const spacingTag = !v.pass2W ? "2W!" : !v.pass3W ? "3W!" : !v.pass5H ? "5H!" : "2W/3W OK";
          const subLine = make("small",
            (res.pair?v.peakWindow.aggressorNet+" · ":"")+`NEXT ${fmt(v.nextMv, "mV", 1)} · FEXT ${fmt(v.fextMv, "mV", 1)} · gap ${fmt(v.minGapMm, "mm", 3)} · len ${fmt(v.totalOverlapMm, "mm", 1)} · ${spacingTag}`
          );
          row.append(topLine, subLine);
          row.title = `Click to focus peak coupling hotspot with ${v.net}`;
          row.onmouseenter = () => onHoverNet?.(v.net);
          row.onmouseleave = () => onHoverNet?.(null);
          row.onclick = () => {
            if (activeRow && activeRow !== row) activeRow.classList?.remove?.("is-active");
            activeRow = row;
            row.classList?.add?.("is-active");
            onHoverNet?.(v.net);
            renderVictimInspector(v);
            if (v.hotspot && onFocusHotspot) {
              onFocusHotspot({ x: v.hotspot[0], y: v.hotspot[1], layer: v.layer, net: v.net });
            }
          };
          listWrap.append(row);
        }
        listSection.append(listWrap);
        if (res.victims[0]) renderVictimInspector(res.victims[0]);
      }
      output.append(inspectorBox, listSection);
    }

    function run() {
      if (disposed) return;
      if (!currentNet) {
        status.textContent = "Select any routed trace or net on the PCB to run an automatic crosstalk & interference check.";
        output.replaceChildren();
        return;
      }
      try {
        status.textContent = "";
        const opts = {
          net: currentNet, pairNet:mateSelect.value, ...evidence(),
          includeBroadside: Boolean(broadsideCheck.checked),
          spacingRule: spacingRuleSelect.value || "auto",
          ...manualOverrides
        };
        lastResult = engine.analyze(ast, opts);
        renderResult(lastResult);
        pushOverlay();
      } catch (err) {
        lastResult = null;
        status.textContent = err?.message || "Fast Interference Check could not run for this net.";
        output.replaceChildren();
        onClearOverlay?.();
      }
    }

    setupBox.onsubmit = (e) => {
      e.preventDefault();
      currentNet = netSelect.value;
      manualOverrides = {
        riseTimePs: Number(riseInput.value),
        swingV: Number(swingInput.value),
        freqGHz: Number(freqInput.value),
        targetZ0: Number(targetZInput.value),
        targetZdiff: Number(targetDiff.value),
        tolerancePct: Number(tolerance.value),
        loadOhm: Number(loadInput.value),
        searchRadiusMm: Number(radiusInput.value),
        spacingRule: spacingRuleSelect.value || "auto"
      };
      run();
    };
    autoBtn.onclick = () => {
      currentNet = netSelect.value;
      applyPresetToInputs(currentNet);
      run();
    };
    netSelect.onchange = () => {
      currentNet = netSelect.value;
      applyPresetToInputs(currentNet);
      run();
    };
    modeSelect.onchange = () => {
      currentViewMode = modeSelect.value;
      if (lastResult) renderResult(lastResult);
      pushOverlay();
    };
    elevCheck.onchange = () => {
      elevation3D = Boolean(elevCheck.checked);
      pushOverlay();
    };

    if (experimentalSI === true) surface.append(sections, topBar, setupBox, viewBar, emiSettings, status, output);
    else surface.append(topBar, setupBox, viewBar, status, output);
    if (host) host.replaceChildren(surface);

    applyPresetToInputs(currentNet);
    run();

    return {
      checkInterference(netName,mate,protocol) {
        if (emiActive) selectSection(false);
        this.followNet(netName,mate,protocol);
      },
      followNet(netName,mate,protocol) {
        if (disposed || !netName || (netName === currentNet && mate===undefined && !protocol)) return;
        ensureNetOption(netName);
        netSelect.value = netName;
        currentNet = netName;
        applyPresetToInputs(netName,mate,protocol);
        run();
      },
      getResult: () => lastResult,
      clearOverlay() {
        lastResult = null;
        output.replaceChildren();
        status.textContent = "Results cleared. Select a net or click Run Interference Check to analyze.";
        onHoverNet?.(null);
        onClearOverlay?.();
      },
      dispose() {
        disposed = true;
        onHoverNet?.(null);
        onClearOverlay?.();
        surface.remove();
      }
    };
  }

  root.KiCadFastSIPanel = { open };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadFastSIPanel;
})(globalThis);
