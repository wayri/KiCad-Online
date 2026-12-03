/* Read-only Layout and 3D report for saved PCB trace geometry. */
((root) => {
  "use strict";

  function open(document, {ast, file, host, netName, pairName, tracks = [], highlighted = [], routeIndex, findPartner, tuningProfile, onPickMode}) {
    const engine = root.KiCadTraceImpedance;
    const nets = engine.listNets(ast);
    routeIndex ??= engine.createRouteIndex(ast);
    if (!nets.length) throw new Error("This board has no saved routed traces.");
    const {layers, gaps, boardThicknessMm} = engine.readStackup(ast);
    const surface = document.createElement(host ? "section" : "dialog");
    surface.className = "trace-impedance-report" + (host ? "" : " trace-impedance-dialog");
    surface.setAttribute("aria-label", "Trace impedance, resistance & delay");

    const make = (tag, text) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const action = (text, fn) => {
      const button = make("button", text);
      button.type = "button";
      button.onclick = fn;
      return button;
    };
    const field = (label, input) => {
      const wrapper = make("label", label);
      wrapper.append(input);
      return wrapper;
    };
    function choices(select, rows) {
      select.replaceChildren();
      for (const [value, label] of rows) {
        const option = make("option", label);
        option.value = value;
        select.append(option);
      }
    }
    const primary = make("select"), secondary = make("select"), scope = make("select");
    const netOptions = nets.map((net, i) => [String(i), net.name]);
    const indexFor = name => netOptions.find(([_, label]) => label === name)?.[0] ?? "";
    choices(primary, [["", "Select a routed net"], ...netOptions]);
    primary.value = indexFor(netName);
    const frequency = make("input"), gap = make("input"), copperThickness = make("input"), er = make("input");
    for (const input of [frequency, gap, copperThickness, er]) {
      input.type = "number";input.min = "0";input.step = "any";input.placeholder = "Optional";
    }
    const plating = make("input");
    plating.type = "number";plating.min = "0";plating.step = "any";plating.value = "25";
    const form = make("form");
    form.className = "trace-impedance-fields";
    const tuning = make("details");
    const refs = make("details");
    refs.append(make("summary", "Reference planes"));
    const refInputs = new Map();
    layers.forEach((layer, index) => {
      const adjacent = [layers[index - 1]?.name, layers[index + 1]?.name].filter(Boolean);
      const check = make("input");check.type = "checkbox";
      if (!adjacent.length) return;
      refs.append(field(layer.name + " uses " + adjacent.join(" and "), check));
      refInputs.set(layer.name, {check, adjacent});
    });
    const profileSummary = make("small");
    profileSummary.className = "trace-impedance-profile";
    const gapField = field("Pair edge gap (mm)", gap);
    tuning.append(make("summary", "Advanced inputs"), field("Phase frequency (MHz)", frequency), gapField, refs);
    form.append(field("Trace net", primary), field("Differential partner", secondary), field("Route scope", scope));
    copperThickness.value = "35";
    er.value = "4.2";er.min = "1";
    const copperThicknessField = field("Assumed copper thickness for missing layers (µm)", copperThickness);
    const erField = field("Assumed relative permittivity (εr)", er);
    erField.hidden = layers.length !== 2 || (!boardThicknessMm && !(gaps[0]?.[0]?.thicknessMm > 0));
    tuning.append(copperThicknessField, erField, field("Assumed via plating (µm)", plating));
    const status = make("p");status.setAttribute("role", "status");
    const output = make("section");output.className = "trace-impedance-output";
    const footer = make("footer");
    let result = null, timer = null, disposed = false;
    const download = action("Export JSON", () => {
      if (!result) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify({board: file, ...result}, null, 2)], {type: "application/json"}));
      const link = make("a");link.href = url;link.download = "trace-impedance.json";document.body.append(link);link.click();link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    footer.append(download);
    if (!host) {
      const heading = make("header");
      const close = action("×", () => surface.close());close.setAttribute("aria-label", "Close trace impedance");
      heading.append(make("h2", "Trace impedance, resistance & delay"), close);
      surface.append(heading);
    }
    const endpoints = make("details");
    endpoints.className = "trace-impedance-endpoints";
    const lane = make("select"), padFields = make("div");
    endpoints.append(make("summary", "Route endpoints"), field("Trace to edit", lane), padFields);
    const pickPrompt = make("p"), pickBar = make("div");
    pickPrompt.setAttribute("role", "status");
    pickBar.className = "trace-impedance-pick";
    pickBar.hidden = true;
    const cancelButton = action("Cancel pick", () => cancelPick());
    pickBar.append(pickPrompt, cancelButton);
    surface.append(pickBar, form, endpoints, tuning, profileSummary, status, output, footer);
    const overrides = new Map(), resolvedPads = new Map(), recommendedOptions = new Map();
    let pickTarget = null;
    const touchedRefs = new Set();
    function applyProfileReferences() {
      const selected = reportLanes().map(index => nets[Number(index)]);
      const profiles = selected.map(net => tuningProfile?.(net?.name));
      let changed = false;
      for (const [layer, {check, adjacent}] of refInputs) {
        if (touchedRefs.has(layer)) continue;
        const savedReference = profiles.length > 0 && profiles.every(profile => {
          const saved = profile?.layers.get(layer)?.references;
          return saved?.length === adjacent.length && adjacent.every(name => saved.includes(name));
        });
        const declaredPlane = adjacent.every(name => layers.find(row => row.name === name)?.type === "power");
        const useReference = savedReference || declaredPlane;
        if (check.checked !== useReference) {check.checked = useReference;changed = true;}
      }
      return changed;
    }
    const selectedTracks = index => index === "" ? [] : tracks.filter(track => track.netName === nets[Number(index)]?.name).map(track => track.uuid);
    function refreshScope() {
      const canSelect = selectedTracks(primary.value).length > 0 && (secondary.value === "" || selectedTracks(secondary.value).length > 0);
      const previous = scope.value;
      const canRecommend = reportLanes().some(index => padsFor(index).length >= 2);
      choices(scope, [["all", canRecommend ? "Pad-to-pad route" : "Entire net"],
        ...(canSelect ? [["selected", "Picked traces"]] : [])]);
      scope.value = canSelect && (previous === "selected" || (!previous && !canRecommend && secondary.value === "")) ? "selected" : "all";
      scope.disabled = !canSelect;
      gapField.hidden = secondary.value === "";
      refreshEndpoints();
    }
    function additionalPairs() {
      const used = new Set([primary.value, secondary.value].filter(Boolean)), pairs = [];
      for (const name of highlighted) {
        const first = indexFor(name), second = indexFor(findPartner?.(name));
        if (!first || !second || used.has(first) || used.has(second)) continue;
        pairs.push([first, second]);
        used.add(first);used.add(second);
      }
      return pairs;
    }
    function reportLanes() {
      return [primary.value, secondary.value, ...additionalPairs().flat()].filter(Boolean);
    }
    function padsFor(index) {
      if (index === "") return [];
      try {return routeIndex.pads(nets[Number(index)].id);}
      catch {return [];} // The analysis below surfaces route indexing errors.
    }
    function setPad(index, side, id) {
      const next = {...overrides.get(index)};
      if (id) next[side] = id;
      else delete next[side];
      if (next.start || next.end) overrides.set(index, next);
      else overrides.delete(index);
      cancelPick();refreshPadFields();run();
    }
    function cancelPick() {
      if (!pickTarget) return false;
      pickTarget = null;
      pickBar.hidden = true;
      onPickMode?.(false);
      return true;
    }
    function startPick(index, side) {
      if (onPickMode?.(true) === false) return;
      pickTarget = {index, side};
      pickPrompt.textContent = "Pick the " + (side === "start" ? "source" : "sink") +
        " pad on " + nets[Number(index)].name + " in the board view.";
      pickBar.hidden = false;
      pickBar.scrollIntoView?.({block:"nearest"});
      cancelButton.focus?.({preventScroll:true});
    }
    function pickPad(hits) {
      if (!pickTarget) return false;
      const {index, side} = pickTarget, available = padsFor(index), candidates = new Set();
      for (const hit of Array.isArray(hits) ? hits : [hits]) {
        if (!hit) continue;
        const uuid = hit.uuid || hit.id, owner = hit.ownerUuid, number = hit.pinNumber ?? hit.number ?? hit.name;
        const at = Array.isArray(hit.at) ? hit.at : [hit.padCenter?.x ?? hit.x, hit.padCenter?.y ?? hit.y];
        let matches = uuid ? available.filter(pad => pad.uuid === uuid || pad.id === uuid) : [];
        if (!matches.length && owner && number != null) {
          matches = available.filter(pad => pad.ownerUuid === owner && String(pad.number) === String(number));
          if (matches.length > 1 && at.every(Number.isFinite)) {
            matches = matches.filter(pad => Math.hypot(pad.at[0] - at[0], pad.at[1] - at[1]) < 1e-5);
          }
        }
        for (const pad of matches) candidates.add(pad.id);
      }
      if (candidates.size !== 1) {
        pickPrompt.textContent = candidates.size ? "Several routed pads overlap here. Zoom in or choose a pad from the list."
          : "Pick a routed pad on " + nets[Number(index)].name + " or choose a pad from the list.";
        return true;
      }
      const [id] = candidates;
      if (overrides.get(index)?.[side === "start" ? "end" : "start"] === id) {
        pickPrompt.textContent = "Choose a different pad for each endpoint.";
        return true;
      }
      setPad(index, side, id);
      return true;
    }
    function updateRecommendedOptions() {
      const pads = resolvedPads.get(lane.value);
      for (const [side, option] of recommendedOptions) {
        const pad = overrides.get(lane.value)?.[side] ? null : pads?.[side];
        option.textContent = pad ? "Recommended · " + pad.label : "Recommended";
      }
    }
    function refreshPadFields() {
      padFields.replaceChildren();
      recommendedOptions.clear();
      if (lane.value === "") return;
      const index = lane.value, pads = padsFor(index);
      for (const [side, label] of [["start", "Source"], ["end", "Sink"]]) {
        const select = make("select");
        const other = side === "start" ? "end" : "start";
        choices(select, [["", "Recommended"], ...pads.filter(pad => pad.id !== overrides.get(index)?.[other])
          .map(pad => [pad.id, pad.label])]);
        recommendedOptions.set(side, select.children[0]);
        select.value = overrides.get(index)?.[side] ?? "";
        select.onchange = () => setPad(index, side, select.value);
        const row = make("div");
        row.className = "trace-impedance-pad-field";
        row.append(field(label, select));
        if (onPickMode) {
          const button = action("Pick on board", () => startPick(index, side));
          button.setAttribute("aria-label", "Pick " + label.toLowerCase() + " pad on the board");
          row.append(button);
        }
        padFields.append(row);
      }
      updateRecommendedOptions();
    }
    function refreshEndpoints() {
      const lanes = reportLanes().filter(index => (scope.value !== "selected" || index !== primary.value && index !== secondary.value)
        && padsFor(index).length >= 2);
      const previous = lane.value;
      choices(lane, lanes.map(index => [index, nets[Number(index)].name]));
      lane.value = lanes.includes(previous) ? previous : lanes[0] ?? "";
      endpoints.hidden = lanes.length === 0;
      refreshPadFields();
    }
    lane.onchange = () => {cancelPick();refreshPadFields();};
    function setPartner(name) {
      choices(secondary, [["", "Single-ended"], ...netOptions.filter(([index]) => index !== primary.value)]);
      secondary.disabled = primary.value === "";
      const index = secondary.disabled ? "" : indexFor(name || findPartner?.(nets[Number(primary.value)].name));
      secondary.value = index !== primary.value ? index : "";
    }
    const optional = (input, factor) => input.value === "" ? null : Number(input.value) * factor;
    const format = (value, unit) => value == null ? "—" : Number(value.toPrecision(5)) + " " + unit;
    const formatResistance = ohms => ohms != null && ohms < 1 ? format(ohms * 1000, "mΩ") : format(ohms, "Ω");
    function metrics(items) {
      const list = make("dl");list.className = "trace-impedance-metrics";
      for (const [label, value] of items) {
        const cell = make("div");cell.append(make("dt", label), make("dd", value));list.append(cell);
      }
      return list;
    }
    function renderRoute(path) {
      const card = make("section");card.className = "trace-impedance-result";
      const impedance = new Set(path.sections.map(section => section.impedanceOhm));
      const scopeLabel = path.routeSelection === "recommended" ? "Recommended pad-to-pad route"
        : path.routeSelection === "picked" ? "Selected pad-to-pad route"
        : path.scope === "selected tracks" ? "Picked traces" : "Entire net";
      const scopeNote = make("small", scopeLabel + " · " + path.tracks + (path.tracks === 1 ? " trace" : " traces"));
      card.append(make("h3", path.net), scopeNote, metrics([
        ["Length", format(path.lengthMm, "mm")], ["Delay", format(path.delayPs, "ps")],
        ["DC route resistance", formatResistance(path.resistanceOhm)],
        ["Z₀", impedance.size > 1 ? "By section" : format(path.sections[0]?.impedanceOhm, "Ω")],
        ...(result.frequencyHz ? [["Phase lag", format(path.phaseDeg, "°")]] : [])
      ]));
      if (path.startPad || path.endPad) {
        card.append(metrics([["Source", path.startPad?.label ?? "—"], ["Sink", path.endPad?.label ?? "—"]]));
      }
      if (path.startPad || path.endPad || path.viaCount) {
        card.append(metrics([
          ["Trace resistance", formatResistance(path.traceResistanceOhm)], ["Via resistance", formatResistance(path.viaResistanceOhm)],
          ["Vias", String(path.viaCount ?? 0)], ["Via length", format(path.viaLengthMm, "mm")]
        ]));
      }
      const vias = path.vias ?? [];
      if (vias.length) {
        const details = make("details");
        details.append(make("summary", "Via barrels · " + vias.length));
        for (const via of vias.slice(0, 50)) {
          const row = make("section");
          row.append(make("strong", via.fromLayer + " → " + via.toLayer), metrics([
            ["Drill", format(via.drillMm, "mm")],
            ["Assumed plating", format(via.platingMm == null ? null : via.platingMm * 1000, "µm")],
            ["Barrel length", format(via.lengthMm, "mm")], ["DC resistance", formatResistance(via.resistanceOhm)]
          ]));
          details.append(row);
        }
        if (vias.length > 50) details.append(make("small", "First 50 via barrels shown. Export JSON for all barrels."));
        card.append(details);
      }
      const layers = make("details");layers.append(make("summary", "Copper sections · " + path.sections.length));
      layers.open = path.sections.length === 1;
      for (const row of path.sections.slice(0, 50)) {
        const section = make("section");
        const thickness = row.copperThicknessMm === null ? null : row.copperThicknessMm * 1000;
        section.append(make("strong", row.layer + " · " + format(row.widthMm, "mm") + " wide"), metrics([
          ["Length", format(row.lengthMm, "mm")],
          ["Copper thickness", format(thickness, "µm") + (row.copperThicknessSource === "user assumption" ? " assumed" : row.copperThicknessSource === "saved stackup" ? " saved" : "")],
          ["Section DC resistance", formatResistance(row.resistanceOhm)],
          ...(row.geometry ? [["Z₀", format(row.impedanceOhm, "Ω")], ["Delay", format(row.delayPs, "ps")]] : [])
        ]));
        if (row.geometry) {
          const g = row.geometry;
          section.append(make("small", [
            g.topology === "microstrip" ? "Microstrip" : "Symmetric stripline",
            "Reference " + g.referenceLayers.join(" and "),
            (g.topology === "microstrip" ? "Dielectric height " : "Plane separation ") + format(g.heightMm, "mm") + " (" + g.heightSource + ")",
            "εr " + g.er + " (" + g.erSource + ")"
          ].join(" · ")));
        }
        layers.append(section);
      }
      if (path.sections.length > 50) layers.append(make("small", "First 50 sections shown. Export JSON for all sections."));
      card.append(layers);return card;
    }
    function run() {
      clearTimeout(timer);timer = null;
      result = null;output.replaceChildren();download.disabled = true;profileSummary.hidden = true;
      resolvedPads.clear();
      updateRecommendedOptions();
      if (primary.value === "") {status.textContent = "Select a trace, pad or routed net in the board view.";return;}
      try {
        const referenceLayers = Object.fromEntries([...refInputs].filter(([, row]) => row.check.checked)
          .map(([name, row]) => [name, row.adjacent]));
        const common = {
          routeIndex, referenceLayers, assumedCopperMm: optional(copperThickness, 1e-3),
          assumedEr: optional(er, 1), frequencyHz: optional(frequency, 1e6),
          viaPlatingMm: optional(plating, 1e-3) ?? undefined
        };
        function analyze(first, second, active = false) {
          const picked = active && scope.value === "selected";
          return engine.analyze(ast, {
            ...common, net: nets[Number(first)].id,
            ...(second ? {pairNet: nets[Number(second)].id} : {}),
            ...(picked ? {trackIds: selectedTracks(first), ...(second ? {pairTrackIds: selectedTracks(second)} : {})}
              : {endpoints: overrides.get(first), pairEndpoints: overrides.get(second)}),
            pairGapMm: active && second ? optional(gap, 1) : null
          });
        }
        result = analyze(primary.value, secondary.value, true);
        const additional = [], problems = [];
        for (const [first, second] of additionalPairs()) {
          try {additional.push(analyze(first, second));}
          catch (error) {problems.push(nets[Number(first)].name + " / " + nets[Number(second)].name + " · " + error.message);}
        }
        const analyses = [result, ...additional];
        const routes = analyses.flatMap(analysis => [analysis.primary, analysis.secondary].filter(Boolean));
        const detected = analysis => analysis.pair && findPartner?.(analysis.primary.net) === analysis.secondary.net;
        const pairs = analyses.filter(detected).map(analysis => analysis.pair);
        if (additional.length) result = {...result, additional};
        if (pairs.length > 1) {
          const spread = key => {
            const values = pairs.map(pair => pair[key]);
            return values.every(Number.isFinite) ? Math.max(...values) - Math.min(...values) : null;
          };
          const lengthMm = spread("meanLengthMm"), delayPs = spread("meanDelayPs");
          const phaseDeg = delayPs == null || !result.frequencyHz ? null : delayPs * 360e-12 * result.frequencyHz;
          result.pairToPair = {lengthMm, delayPs, phaseDeg};
          const card = make("section");
          card.className = "trace-impedance-result";
          card.append(make("h3", "Pair-to-pair skew"), metrics([
            ["Mean length spread", format(lengthMm, "mm")], ["Mean time spread", format(delayPs, "ps")],
            ...(result.frequencyHz ? [["Mean phase spread", format(phaseDeg, "°")]] : [])
          ]));
          output.append(card);
        }
        const profiles = routes.map(route => tuningProfile?.(route.net));
        profileSummary.textContent = [...new Set(profiles.filter(Boolean).map(profile => profile.name +
          (profile.targetOhms ? " · " + format(profile.targetOhms, "Ω") + " target" : "")))].join(" / ");
        profileSummary.hidden = !profileSummary.textContent;
        for (const analysis of analyses) {
          for (const route of [analysis.primary, analysis.secondary].filter(Boolean)) {
            resolvedPads.set(indexFor(route.net), {start:route.startPad, end:route.endPad});
          }
          const pair = analysis.pair;
          if (pair) {
            const card = make("section");
            card.className = "trace-impedance-result";
            card.append(make("h3", (detected(analysis) ? "Differential pair" : "Manual pair comparison") +
              " · " + analysis.primary.net + " / " + analysis.secondary.net), metrics([
              ["Zdiff", format(pair.differentialOhm, "Ω")], ["Lane length skew", format(pair.skewMm, "mm")],
              ["Lane time skew", format(pair.skewPs, "ps")],
              ...(pair.gapMm != null ? [["Edge gap", format(pair.gapMm, "mm")]] : []),
              ...(analysis.frequencyHz ? [["Lane phase skew", format(pair.phaseSkewDeg, "°")]] : [])
            ]));
            if (pair.gapSource) card.append(make("small", "Gap from " + pair.gapSource));
            const sections = pair.sections ?? [];
            if (pair.differentialOhm === null && sections.length) {
              const detail = make("details");
              detail.append(make("summary", "Differential impedance by section"));
              for (const section of sections) {
                const row = make("section");
                row.append(make("strong", section.layer), metrics([
                  ["Zdiff", format(section.differentialOhm, "Ω")], ["Width", format(section.widthMm, "mm")],
                  ["Edge gap", format(section.gapMm, "mm")]
                ]));
                if (section.gapSource) row.append(make("small", "Gap from " + section.gapSource));
                detail.append(row);
              }
              card.append(detail);
            } else if (pair.differentialOhm === null) {
              card.append(make("small", "Zdiff requires supported coupled geometry and a known gap."));
            }
            if (pair.endpointMatch === false) card.append(make("small", "The two routes connect different endpoint components."));
            output.append(card);
          }
          output.append(renderRoute(analysis.primary));
          if (analysis.secondary) output.append(renderRoute(analysis.secondary));
        }
        updateRecommendedOptions();
        for (const problem of problems) output.append(make("p", problem));
        const sections = routes.flatMap(route => route.sections);
        const missingReference = sections.some(section => !section.geometry);
        const estimated = sections.some(section => section.geometry?.dielectricSource === "estimated two-layer stackup");
        const missingCopper = routes.some(route => route.sections.some(section => section.copperThicknessSource !== "saved stackup"));
        copperThicknessField.hidden = !missingCopper;
        status.textContent = [
          missingCopper && (copperThickness.value ? "DC resistance uses " + copperThickness.value + " µm assumed copper where thickness is missing." : "Set a fallback copper thickness in Advanced inputs."),
          routes.some(route => !route.simpleRoute) && "Choose endpoints on a connected, unambiguous route for end-to-end resistance and delay.",
          estimated && "Signal estimates use a two-layer stackup approximation.",
          missingReference && "Impedance and delay need valid stackup geometry and a reference plane. See Advanced inputs.",
          sections.some(section => section.geometry && section.impedanceOhm === null) && "Some trace geometries fall outside the impedance model’s range."
        ].filter(Boolean).join(" ") || "Estimated from saved copper and reference planes.";
        const assumptions = make("details");
        assumptions.append(make("summary", "Model assumptions"), ...result.limitations.map(line => make("p", line)));
        output.append(assumptions);download.disabled = false;
      } catch (error) {
        status.textContent = error.message;
      }
    }
    function schedule() {
      clearTimeout(timer);
      result = null;download.disabled = true;status.textContent = "Updating estimate…";
      timer = setTimeout(run, 150);
    }
    primary.onchange = () => {cancelPick();scope.value = "";setPartner();refreshScope();applyProfileReferences();run();};
    secondary.onchange = () => {cancelPick();scope.value = "";refreshScope();applyProfileReferences();run();};
    scope.onchange = () => {cancelPick();refreshEndpoints();run();};
    form.onsubmit = event => {event.preventDefault();run();};
    frequency.oninput = gap.oninput = copperThickness.oninput = er.oninput = plating.oninput = schedule;
    for (const [layer, {check}] of refInputs) check.onchange = () => {touchedRefs.add(layer);run();};
    setPartner(pairName);refreshScope();applyProfileReferences();
    function dispose() {cancelPick();disposed = true;clearTimeout(timer);surface.remove();}
    if (host) host.replaceChildren(surface);
    else {
      surface.addEventListener("close", dispose, {once: true});
      document.body.append(surface);surface.showModal();
    }
    run();
    return {
      dispose,
      isPicking: () => Boolean(pickTarget),
      pickPad,
      cancelPick,
      refreshProfiles(){if(!disposed){applyProfileReferences();run();}},
      followSelection(name, pickedTracks, highlightedNames = []){
        if (disposed) return;
        cancelPick();
        tracks = pickedTracks;
        highlighted = highlightedNames;
        const index = indexFor(name);
        if (primary.value !== index) {
          primary.value = index;
          scope.value = "";
          setPartner();
        }
        refreshScope();
        applyProfileReferences();
        schedule();
      }
    };
  }

  root.KiCadTraceImpedancePanel = {open};
})(globalThis);
