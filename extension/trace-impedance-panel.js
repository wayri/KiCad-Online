/* Read-only Layout and 3D report for saved PCB trace geometry. */
((root) => {
  "use strict";

  function open(document, {ast, file, host, netName, pairName, tracks = [], findPartner, tuningProfile}) {
    const engine = root.KiCadTraceImpedance;
    const nets = engine.listNets(ast);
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
    tuning.append(copperThicknessField, erField);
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
    surface.append(form, tuning, profileSummary, status, output, footer);
    const touchedRefs = new Set();
    function applyProfileReferences() {
      const selected = [primary.value, secondary.value].filter(index => index !== "").map(index => nets[Number(index)]);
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
    function refreshScope(preferPicked = false) {
      const canSelect = selectedTracks(primary.value).length > 0 && (secondary.value === "" || selectedTracks(secondary.value).length > 0);
      const previous = scope.value;
      choices(scope, [...(canSelect ? [["selected", "Picked traces"]] : []), ["all", "Entire net"]]);
      scope.value = canSelect && (preferPicked || previous !== "all") ? "selected" : "all";
      scope.disabled = !canSelect;
      gapField.hidden = secondary.value === "";
    }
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
      const scopeNote = make("small", (path.scope === "selected tracks" ? "Picked traces" : "Entire net") + " · " + path.tracks + (path.tracks === 1 ? " trace" : " traces") + (path.viaCount ? " · " + path.viaCount + " vias" : ""));
      card.append(make("h3", path.net), scopeNote, metrics([
        ["Length", format(path.lengthMm, "mm")], ["Delay", format(path.delayPs, "ps")],
        ["DC trace resistance", formatResistance(path.resistanceOhm)],
        ["Z₀", impedance.size > 1 ? "By section" : format(path.sections[0]?.impedanceOhm, "Ω")],
        ...(result.frequencyHz ? [["Phase lag", format(path.phaseDeg, "°")]] : [])
      ]));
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
      if (primary.value === "") {status.textContent = "Select a trace, pad or routed net in the board view.";return;}
      try {
        const pairNet = secondary.value === "" ? undefined : nets[Number(secondary.value)].id;
        const ids = scope.value === "selected" ? {
          trackIds: selectedTracks(primary.value),
          ...(pairNet === undefined ? {} : {pairTrackIds: selectedTracks(secondary.value)})
        } : {};
        const referenceLayers = Object.fromEntries([...refInputs].filter(([, row]) => row.check.checked)
          .map(([name, row]) => [name, row.adjacent]));
        result = engine.analyze(ast, {
          net: nets[Number(primary.value)].id, pairNet, ...ids, referenceLayers,
          assumedCopperMm: optional(copperThickness, 1e-3), assumedEr: optional(er, 1), frequencyHz: optional(frequency, 1e6), pairGapMm: pairNet === undefined ? null : optional(gap, 1)
        });
        const routes = [result.primary, result.secondary].filter(Boolean);
        const profiles = routes.map(route => tuningProfile?.(route.net));
        profileSummary.textContent = [...new Set(profiles.filter(Boolean).map(profile => profile.name +
          (profile.targetOhms ? " · " + format(profile.targetOhms, "Ω") + " target" : "")))].join(" / ");
        profileSummary.hidden = !profileSummary.textContent;
        if (result.pair) {
          const pair = result.pair;
          const card = make("section");card.className = "trace-impedance-result";
          const detected = findPartner?.(result.primary.net) === result.secondary.net;
          card.append(make("h3", detected ? "Differential pair" : "Manual pair comparison"), metrics([
            ["Zdiff", format(pair.differentialOhm, "Ω")], ["Length skew", format(pair.skewMm, "mm")],
            ["Time skew", format(pair.skewPs, "ps")],
            ...(pair.gapMm !== null ? [["Edge gap", format(pair.gapMm, "mm")]] : []),
            ...(result.frequencyHz ? [["Phase skew", format(pair.phaseSkewDeg, "°")]] : [])
          ]));
          if (pair.gapSource) card.append(make("small", "Gap: " + pair.gapSource));
          if (pair.differentialOhm === null) card.append(make("small", "Zdiff requires equal-width traces on a single symmetric stripline layer and a known gap."));
          output.append(card);
        }
        output.append(...routes.map(renderRoute));
        const sections = routes.flatMap(route => route.sections);
        const missingReference = sections.some(section => !section.geometry);
        const estimated = sections.some(section => section.geometry?.dielectricSource === "estimated two-layer stackup");
        const missingCopper = routes.some(route => route.sections.some(section => section.copperThicknessSource !== "saved stackup"));
        copperThicknessField.hidden = !missingCopper;
        status.textContent = [
          missingCopper && (copperThickness.value ? "DC resistance uses " + copperThickness.value + " µm assumed copper where thickness is missing." : "Set a fallback copper thickness in Advanced inputs."),
          routes.some(route => !route.simpleRoute) && "Pick a continuous unbranched trace path for end-to-end resistance and delay.",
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
    primary.onchange = () => {setPartner();refreshScope();applyProfileReferences();run();};
    secondary.onchange = () => {refreshScope();applyProfileReferences();run();};
    scope.onchange = run;
    form.onsubmit = event => {event.preventDefault();run();};
    frequency.oninput = gap.oninput = copperThickness.oninput = er.oninput = schedule;
    for (const [layer, {check}] of refInputs) check.onchange = () => {touchedRefs.add(layer);run();};
    setPartner(pairName);refreshScope(true);applyProfileReferences();
    function dispose() {disposed = true;clearTimeout(timer);surface.remove();}
    if (host) host.replaceChildren(surface);
    else {
      surface.addEventListener("close", dispose, {once: true});
      document.body.append(surface);surface.showModal();
    }
    run();
    return {
      dispose,
      refreshProfiles(){if(!disposed){applyProfileReferences();run();}},
      followSelection(name, pickedTracks){
        if (disposed) return;
        tracks = pickedTracks;
        const index = indexFor(name);
        if (primary.value !== index) {
          primary.value = index;
          setPartner();
        }
        refreshScope(true);
        applyProfileReferences();
        schedule();
      }
    };
  }

  root.KiCadTraceImpedancePanel = {open};
})(globalThis);
