/* Read-only Layout and 3D report for saved PCB trace geometry. */
((root) => {
  "use strict";

  const tiLayoutGuide = "https://www.ti.com/lit/an/spraar7j/spraar7j.pdf#page=16";
  const protocols = {
    usb2: {label: "USB 2.0 high-speed", z0: [40.5, 49.5], zdiff: [81, 99], source: tiLayoutGuide},
    usb3: {label: "USB SuperSpeed", zdiff: [76.5, 103.5], source: "https://www.ti.com/lit/ug/sllu149e/sllu149e.pdf#page=19"},
    pcie: {label: "PCIe high-speed data", zdiff: [70, 100], source: "https://www.ti.com/lit/an/snla426/snla426.pdf#page=7"},
    hdmi: {label: "HDMI TMDS", zdiff: [90, 110], source: tiLayoutGuide},
    dp: {label: "DisplayPort", zdiff: [85, 115], source: tiLayoutGuide},
    sata: {label: "SATA", zdiff: [85, 115], source: tiLayoutGuide},
    csi: {label: "MIPI CSI / DSI", z0: [45, 55], zdiff: [85, 115], source: "https://www.ti.com/lit/an/spraar7j/spraar7j.pdf#page=19"},
    eth: {label: "Ethernet MDI / SGMII", zdiff: [90, 110], source: tiLayoutGuide},
    rgmii: {label: "Ethernet RGMII / RMII / MII", z0: [45, 55], source: tiLayoutGuide},
    lvds: {label: "LVDS / SerDes", zdiff: [90, 110], source: tiLayoutGuide},
    ddr: {label: "DDR / LPDDR", z0: [36, 55], zdiff: [72, 110], source: tiLayoutGuide},
    can: {label: "CAN / CAN-FD", zdiff: [108, 132], source: tiLayoutGuide},
    rs485: {label: "RS-485 / RS-422", zdiff: [108, 132], source: tiLayoutGuide},
    i2c: {label: "I2C / I3C / SMBus", z0: [40, 80], source: tiLayoutGuide},
    spi: {label: "SPI / QSPI", z0: [45, 65], source: tiLayoutGuide},
    sdio: {label: "SDIO / eMMC", z0: [45, 55], source: tiLayoutGuide},
    i2s: {label: "I2S Audio", z0: [45, 65], source: tiLayoutGuide},
    uart: {label: "UART / RS-232", z0: [45, 75], source: tiLayoutGuide},
    jtag: {label: "JTAG / SWD", z0: [45, 65], source: tiLayoutGuide},
    clk: {label: "Clock", z0: [45, 55], zdiff: [85, 115], source: tiLayoutGuide},
    rf: {label: "RF 50 Ω", z0: [47.5, 52.5], source: tiLayoutGuide}
  };
  const profileByBus = {
    i2c:'i2c', i3c:'i2c', smbus:'i2c', spi:'spi', qspi:'spi', uart:'uart', rs232:'uart',
    rs485:'rs485', rs422:'rs485', i2s:'i2s', sdio:'sdio', jtag:'jtag', rgmii:'rgmii',
    rmii:'rgmii', gmii:'rgmii', mii:'rgmii', sgmii:'eth', lvds:'lvds', serdes:'lvds',
    ddr:'ddr', sata:'sata'
  };
  function guessProtocol(name) {
    const net = (name ?? "").toUpperCase();
    const bus = root.KiCadReviewWorkspace?.classifyProtocolNet?.(name);
    // A bus can also carry control and power nets. Only infer a high-speed
    // profile for the corresponding signal roles.
    if (bus && !bus.implicit) {
      if (profileByBus[bus.id]) return profileByBus[bus.id];
      if (bus.id === 'usb' && /^D[MPN]$/.test(bus.role)) return 'usb2';
      if (bus.id === 'usb' && /^(?:SS)?[TR]X/.test(bus.role)) return 'usb3';
      if (bus.id === 'can' && /^(?:H|L|HI|LO|HIGH|LOW|P|N)$/.test(bus.role)) return 'can';
      if (bus.id === 'pcie' && /^(?:[TR]X|PET|PER[PN0-9]|REFCLK|CLK$)/.test(bus.role)) return 'pcie';
      if (bus.id === 'ethernet' && /^(?:TX|RX|TD|RD|TRD|MDI[0-9])/.test(bus.role)) return 'eth';
      if (bus.id === 'mipi' && /^(?:D\d|DATA|LANE|C[PNK]|CLK)/.test(bus.role)) return 'csi';
      if (bus.id === 'hdmi' && /^(?:D\d|TMDS|CLK|ML|AUX|LANE|TX|RX)/.test(bus.role))
        return /^(?:E?DP|DISPLAYPORT)/.test(bus.instance.split('/').pop()) ? 'dp' : 'hdmi';
    }
    if (/(?:^|[^A-Z0-9])(?:USB[ _-]?3[0-9]*[_ -](?:SS)?(?:TX|RX)|SSUSB|USB[ _-]?SS|SSTX|SSRX)/.test(net)) return "usb3";
    if (/(?:^|[^A-Z0-9])USB(?:[ _-]?2[.]0|[0-9]*)[_ -]D(?:P|M|[+-])(?:$|[^A-Z0-9])/.test(net)) return "usb2";
    if (/(?:^|[^A-Z0-9])PCIE[0-9]*[_ -](?:TX|RX|CLK|REFCLK)/.test(net)) return "pcie";
    if (/(?:^|[^A-Z0-9])(?:HDMI[0-9]*[_ -](?:TMDS|D[0-2]|CLK)|TMDS)/.test(net)) return "hdmi";
    if (/(?:^|[^A-Z0-9])(?:DP[0-9]*[_ -](?:LANE|TX|AUX|ML)|DISPLAYPORT)/.test(net)) return "dp";
    if (/(?:^|[^A-Z0-9])SATA[0-9]*[_ -](?:TX|RX)/.test(net)) return "sata";
    if (/(?:^|[^A-Z0-9])(?:MIPI[_ -])?(?:CSI|DSI)[0-9]*[_ -](?:DATA|CLK|D[0-9]|C[PN])/.test(net)) return "csi";
    if (/(?:^|[^A-Z0-9])(?:SGMII|QSGMII|MDI[0-3]?|ETH[0-9]*[_ -](?:TX|RX|MDI|TD|RD))/.test(net)) return "eth";
    if (/(?:^|[^A-Z0-9])(?:RGMII|RMII|GMII|MII)[0-9]*[_ -]/.test(net)) return "rgmii";
    if (/(?:^|[^A-Z0-9])(?:LVDS|SERDES|CML)[0-9]*[_ -]?/.test(net)) return "lvds";
    if (/(?:^|[^A-Z0-9])(?:LP)?DDR[0-9]*[_ -]/.test(net)) return "ddr";
    if (/(?:^|[^A-Z0-9])CAN[0-9]*(?:FD)?[_ -]?(?:H|L|P|N|TX|RX)(?:$|[^A-Z0-9])/.test(net)) return "can";
    if (/(?:^|[^A-Z0-9])RS[_-]?(?:485|422)[0-9]*[_ -]?/.test(net)) return "rs485";
    if (/(?:^|[^A-Z0-9])(?:I2C|I3C|SMB|TWI)[0-9]*[_ -]?(?:SDA|SCL|DAT|CLK)|(?:^|[^A-Z0-9])(?:SDA|SCL)[0-9]*(?:$|[^A-Z0-9])/.test(net)) return "i2c";
    if (/(?:^|[^A-Z0-9])(?:Q?SPI|OSPI)[0-9]*[_ -]?(?:MOSI|MISO|SCK|SCLK|CLK|CS|SS|IO[0-7]|D[0-7])/.test(net)) return "spi";
    if (/(?:^|[^A-Z0-9])(?:SDIO|SDMMC|EMMC|SD)[0-9]*[_ -]?(?:CLK|CMD|D[0-7]|DAT[0-7])/.test(net)) return "sdio";
    if (/(?:^|[^A-Z0-9])I2S[0-9]*[_ -]?/.test(net)) return "i2s";
    if (/(?:^|[^A-Z0-9])(?:UART|USART|RS[_-]?232)[0-9]*[_ -]?(?:TX|RX|RTS|CTS)/.test(net)) return "uart";
    if (/(?:^|[^A-Z0-9])(?:JTAG|SWD)[0-9]*[_ -]?|(?:^|[^A-Z0-9])(?:SWDIO|SWCLK|TCK|TMS|TDI|TDO)(?:$|[^A-Z0-9])/.test(net)) return "jtag";
    if (/(?:^|[^A-Z0-9])(?:RF[_ -]?|ANT(?:ENNA)?[_ -]?|LNA[_ -]?|PA[_ -]?OUT)/.test(net)) return "rf";
    if (/(?:^|[^A-Z0-9])(?:SYS|REF|EXT|M|B|P)?CLK(?:OUT|IN|_?[PN])?(?:$|[^A-Z0-9])/.test(net)) return "clk";
    return "";
  }

  function open(document, {
    ast, file, host, netName, pairName, tracks = [], highlighted = [], routeIndex,
    findPartner, tuningProfile, onPickMode, onFastPI, onFastSI, onResistanceProfile, onHoverNet
  }) {
    const engine = root.KiCadTraceImpedance;
    const nets = engine.listNets(ast);
    routeIndex ??= engine.createRouteIndex(ast);
    if (!nets.length) throw new Error("This board has no saved routed traces.");
    const {layers, gaps, boardThicknessMm} = engine.readStackup(ast);
    const surface = document.createElement(host ? "section" : "dialog");
    surface.className = "trace-impedance-report" + (host ? "" : " trace-impedance-dialog");
    surface.setAttribute("aria-label", "Trace impedance, resistance & delay");

    const applyCardNetColor = (card, primaryNet, secondaryNet = null) => {
      const colorFn = root.KiCadSheetHierarchyLinks?.netColor;
      const darkColor = colorFn && primaryNet ? colorFn(primaryNet, true) : null;
      if (darkColor && card.style?.setProperty) {
        card.setAttribute("data-net-color", "true");
        card.style.setProperty("--card-net-color", darkColor);
      }
      if (onHoverNet && primaryNet) {
        const target = secondaryNet ? [primaryNet, secondaryNet] : primaryNet;
        card.onmouseenter = () => onHoverNet(target);
        card.onmouseleave = () => onHoverNet(null);
      }
    };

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
    refs.className = "trace-impedance-references";
    refs.open = false;
    const refsSummary = make("summary", "Reference layers (auto)");
    refs.append(refsSummary,
      make("small", "Auto-selected from stackup. Override if a different copper plane acts as reference."));
    const refInputs = new Map();
    function availableReferences(side) {
      const plane = side.findIndex(layer => layer.type === "power");
      return (plane === -1 ? side : side.slice(0, plane + 1)).map(layer => layer.name);
    }
    layers.forEach((layer, index) => {
      const sides = [
        ["Above", availableReferences(layers.slice(0, index).reverse())],
        ["Below", availableReferences(layers.slice(index + 1))]
      ].filter(([, names]) => names.length);
      if (!sides.length) return;
      const check = make("input");check.type = "checkbox";
      const row = make("div");
      row.className = "trace-impedance-reference-row";
      row.append(field(layer.name, check));
      check.setAttribute("aria-label", "Confirm reference layers for " + layer.name);
      const selections = sides.map(([side, names]) => {
        const select = make("select");
        choices(select, names.map(name => [name, name]));
        select.value = names[0];
        select.setAttribute("aria-label", "Reference " + side.toLowerCase() + " " + layer.name);
        row.append(field(side, select));
        return {select, names};
      });
      refs.append(row);
      refInputs.set(layer.name, {row, check, selections});
    });
    const profileSummary = make("small");
    profileSummary.className = "trace-impedance-profile";
    const gapField = field("Pair edge gap (mm)", gap);
    tuning.append(make("summary", "Advanced inputs"), field("Phase frequency (MHz)", frequency), gapField);
    const protocol = make("select"), protocolBounds = make("small"), manualBounds = make("div");
    const protocolField = field("Protocol", protocol);
    protocolBounds.className = "trace-impedance-protocol-bounds";
    protocolBounds.setAttribute("aria-live", "polite");
    manualBounds.className = "trace-impedance-manual-bounds";
    const manualInputs = {};
    for (const [key, label] of [["z0", "Z₀"], ["zdiff", "Zdiff"]]) {
      manualInputs[key] = ["Min", "Max"].map(limit => {
        const input = make("input");
        input.type = "number";input.min = "0";input.step = "any";input.placeholder = "Optional";
        manualBounds.append(field(label + " " + limit.toLowerCase() + " (Ω)", input));
        return input;
      });
    }
    const primaryRow = make("div");
    primaryRow.className = "trace-impedance-primary-row";
    primaryRow.append(field("Trace net", primary));
    const optionsGroup = make("details");
    optionsGroup.className = "trace-impedance-options";
    optionsGroup.append(make("summary", "Options & endpoints"),
      field("Differential partner", secondary), field("Route scope", scope),
      protocolField, protocolBounds, manualBounds);
    form.append(primaryRow, optionsGroup);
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
    const resetPads = action("Use recommended endpoints", () => {
      overrides.delete(lane.value);
      cancelPick();refreshPadFields();run();
    });
    endpoints.append(make("summary", "Route endpoints"), field("Trace to edit", lane), padFields, resetPads);
    const pickPrompt = make("p"), pickBar = make("div");
    pickPrompt.setAttribute("role", "status");
    pickBar.className = "trace-impedance-pick";
    pickBar.hidden = true;
    const cancelButton = action("Cancel pick", () => cancelPick());
    pickBar.append(pickPrompt, cancelButton);
    status.className = "trace-impedance-status";
    const statusRow = make("div"), disclosure = make("details"), infoIcon = make("summary", "ⓘ"), infoPanel = make("div");
    statusRow.className = "analysis-info-row";disclosure.className = "analysis-info";disclosure.hidden = true;
    infoIcon.setAttribute("aria-label", "Trace impedance assumptions and warnings");infoIcon.title = "Assumptions and warnings";
    infoPanel.className = "analysis-info-content";
    disclosure.append(infoIcon, infoPanel);statusRow.append(status, disclosure);
    optionsGroup.append(endpoints, tuning);
    surface.append(pickBar, form, profileSummary, statusRow, output, footer);
    const overrides = new Map(), resolvedPads = new Map(), recommendedOptions = new Map();
    let pickTarget = null;
    const touchedRefs = new Set();
    function applyProfileReferences() {
      const profiles = reportLanes().map(index => tuningProfile?.(nets[Number(index)]?.name));
      for (const [layer, {check, selections}] of refInputs) {
        if (touchedRefs.has(layer)) continue;
        const saved = profiles[0]?.layers.get(layer)?.references;
        const matchingProfiles = saved?.length === selections.length && profiles.every(profile => {
          const names = profile?.layers.get(layer)?.references;
          return names?.length === saved.length && saved.every(name => names.includes(name));
        });
        const references = matchingProfiles ? selections.map(({names}) => names.find(name => saved.includes(name))) : [];
        const useSaved = references.length > 0 && references.every(Boolean);
        for (const [index, {select, names}] of selections.entries()) {
          const powerRef = names.find(name => layers.find(row => row.name === name)?.type === "power");
          select.value = useSaved ? references[index] : (powerRef || names[0]);
        }
        // Auto-confirm nearest/power stackup reference so Z0, Zdiff, and delay compute automatically on click.
        check.checked = selections.length > 0;
      }
    }
    const protocolOverrides = new Map(), manualValues = new Map();
    function autoPreset(first, second) {
      const a = guessProtocol(first), b = guessProtocol(second);
      return a && b && a !== b ? null : protocols[a || b] ?? null;
    }
    function protocolKey() {
      return primary.value + "/" + secondary.value;
    }
    function readManual() {
      const preset = {};
      for (const [key, inputs] of Object.entries(manualInputs)) {
        if (inputs.every(input => input.value === "" && !input.validity?.badInput)) continue;
        const [low, high] = inputs.map(input => Number(input.value));
        if (low > 0 && high >= low && Number.isFinite(high)) preset[key] = [low, high];
        else preset.invalid = true;
      }
      return preset;
    }
    function refreshProtocol() {
      const key = protocolKey();
      const preset = autoPreset(netOptions[primary.value]?.[1], netOptions[secondary.value]?.[1]);
      choices(protocol, [["", "Auto · " + (preset?.label ?? "unclassified")],
        ...Object.entries(protocols).map(([key, value]) => [key, value.label]), ["manual", "Manual / unclassified"]]);
      protocol.value = protocolOverrides.get(key) ?? "";
      protocol.disabled = primary.value === "";
      for (const [keyName, inputs] of Object.entries(manualInputs)) {
        for (const [index, input] of inputs.entries()) {
          input.value = manualValues.get(key)?.[keyName][index] ?? "";
        }
      }
    }
    function currentPreset() {
      if (protocol.value === "manual") return readManual();
      return protocol.value ? protocols[protocol.value] : autoPreset(netOptions[primary.value]?.[1], netOptions[secondary.value]?.[1]);
    }
    function updateProtocolBounds(preset) {
      manualBounds.hidden = protocol.value !== "manual";
      protocolBounds.replaceChildren();
      protocolBounds.textContent = "";
      if (primary.value === "") return;
      const bounds = [["Z₀", preset?.z0], ["Zdiff", preset?.zdiff]].filter(([, range]) => range)
        .map(([label, [low, high]]) => label + " " + low + "–" + high + " Ω");
      const message = [bounds.join(" · ") || "No impedance bounds set.",
        preset?.invalid && "Enter positive bounds with min ≤ max."].filter(Boolean).join(" ");
      protocolBounds.append(make("span", message));
      if (preset?.source) {
        const source = make("a", "TI routing guidance");
        source.href = preset.source;source.target = "_blank";source.rel = "noopener noreferrer";
        protocolBounds.append(source);
      }
    }
    const selectedTracks = index => index === "" ? [] : tracks.filter(track => track.netName === nets[Number(index)]?.name).map(track => track.uuid);
    function refreshScope() {
      const canSelect = selectedTracks(primary.value).length > 0;
      const previous = scope.value;
      const canRecommend = reportLanes().some(index => padsFor(index).length >= 2);
      choices(scope, [...(canRecommend ? [["all", "Pad-to-pad route"]] : []), ["totals", "Entire net"],
        ...(canSelect ? [["selected", "Picked traces"]] : [])]);
      scope.value = canSelect && (previous === "selected" || (!previous && !canRecommend)) ? "selected"
        : canRecommend && previous !== "totals" ? "all" : "totals";
      scope.disabled = primary.value === "" || !canSelect && !canRecommend;
      gapField.hidden = secondary.value === "";
      refreshEndpoints();
    }
    function additionalReports() {
      const used = new Set([primary.value, secondary.value].filter(Boolean)), reports = [];
      for (const name of highlighted) {
        const first = indexFor(name), second = indexFor(findPartner?.(name));
        if (!first || !second || used.has(first) || used.has(second)) continue;
        reports.push([first, second]);
        used.add(first);used.add(second);
      }
      for (const name of highlighted) {
        const index = indexFor(name);
        if (!index || used.has(index)) continue;
        used.add(index);
        reports.push([index]);
      }
      return reports;
    }
    function reportLanes() {
      return [primary.value, secondary.value, ...additionalReports().flat()].filter(Boolean);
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
      resetPads.hidden = !overrides.has(lane.value);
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
      const lanes = reportLanes().filter(index => (scope.value === "all" || index !== primary.value && index !== secondary.value)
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
      for (const [label, value, bounds] of items) {
        const cell = make("div"), reading = make("dd", typeof value === "string" ? value : undefined);
        if (value && typeof value !== "string") reading.append(value);
        if (bounds) {
          reading.className = "trace-impedance-" + (bounds.inRange ? "within" : "outside");
          const unit = bounds.unit ?? "Ω";
          const range = make("small", bounds.inRange ? "In range" : "Outside range");
          range.title = "Design bounds " + bounds.range.join("–") + " " + unit;
          reading.append(range);
          if (Array.isArray(bounds.range) && bounds.range.length === 2) {
            const boundsText = make("small", `(${bounds.range[0]}–${bounds.range[1]} ${unit})`);
            boundsText.className = "trace-impedance-range";
            reading.append(boundsText);
          }
        }
        cell.append(make("dt", label), reading);list.append(cell);
      }
      return list;
    }
    function evaluate(range, ...values) {
      if (!range || !values.length) return null;
      if (values.some(value => Number.isFinite(value) && (value < range[0] || value > range[1]))) return {range, inRange: false};
      return values.every(Number.isFinite) ? {range, inRange: true} : null;
    }
    let activeResistance = null;
    let resistanceOverlayActive = false;
    let traceElevation3D = false;
    function emitResistanceProfile(route) {
      resistanceOverlayActive = Boolean(route);
      onResistanceProfile?.(route);
    }
    function clearResistanceProfile() {
      if (!activeResistance && !resistanceOverlayActive) return;
      if (activeResistance) {
        activeResistance(false);
        activeResistance = null;
      }
      if (resistanceOverlayActive) {
        resistanceOverlayActive = false;
        onResistanceProfile?.(null);
      }
    }
    function buildElevation3DToggle(path, dropCurrentA = null) {
      if (!onResistanceProfile || !path.resistanceProfile?.length) return null;
      const row = make("label");
      row.className = "trace-elevation-3d-toggle";
      row.style && (row.style.cssText = "display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;cursor:pointer;user-select:none");
      const input = make("input");
      input.type = "checkbox";
      input.checked = traceElevation3D;
      input.setAttribute("aria-label", "3D Z-height plot on trace");
      input.onchange = () => {
        traceElevation3D = Boolean(input.checked);
        emitResistanceProfile({...path, ...(dropCurrentA ? {dropCurrentA} : {}), elevationPlot3D: traceElevation3D});
      };
      const text = make("span", "3D Z-height plot on trace (cursor snaps to trace)");
      row.title = "Extrude resistance/drop as a 2D vertical plot along the trace in 3D view with trace-snapping cursor readout";
      row.append(input, text);
      return row;
    }
    function buildHeatmapStrip(path, dropCurrentA = null) {
      const steps = path.resistanceProfile || [];
      if (!steps.length || !Number.isFinite(path.resistanceOhm) || path.resistanceOhm <= 0) return null;
      const wrap = make("div");
      wrap.className = "trace-resistance-heatmap";
      wrap.style.cssText = "display:grid;gap:4px;margin-top:4px";
      const bar = make("div");
      bar.className = "trace-resistance-heatmap-bar";
      bar.style.cssText = "display:flex;width:100%;height:12px;border-radius:3px;overflow:hidden;border:1px solid var(--border,#444)";
      const palette = [[30,74,196],[25,190,198],[142,216,112],[250,196,58],[227,42,46]];
      const colorAt = f => {
        const clamped = Math.max(0, Math.min(1, f));
        const pos = clamped * (palette.length - 1), idx = Math.min(palette.length - 2, Math.floor(pos)), frac = pos - idx;
        const rgb = palette[idx].map((v, i) => Math.round(v + frac * (palette[idx + 1][i] - v)));
        return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
      };
      const maxCells = Math.min(steps.length, 160);
      const stride = Math.max(1, Math.ceil(steps.length / maxCells));
      for (let i = 0; i < steps.length; i += stride) {
        const s = steps[i];
        const frac = s.cumulativeOhm / path.resistanceOhm;
        const cell = make("span");
        cell.style.cssText = `flex:1;min-width:1px;background:${colorAt(frac)}`;
        cell.title = dropCurrentA
          ? `Step ${i + 1}/${steps.length} · ${format(s.cumulativeOhm * dropCurrentA * 1000, "mV")} drop (${s.layer})`
          : `Step ${i + 1}/${steps.length} · ${formatResistance(s.cumulativeOhm)} (${s.layer}, ${format(path.resistanceProfileStepMm ?? 0.02, "mm")} steps)`;
        bar.append(cell);
      }
      const scaleRow = make("small");
      scaleRow.textContent = dropCurrentA
        ? `Drop heat map (${steps.length} steps @ ${format(path.resistanceProfileStepMm ?? 0.02, "mm")}): 0 mV → ${format(dropCurrentA * path.resistanceOhm * 1000, "mV")}`
        : `Resistance heat map (${steps.length} steps @ ${format(path.resistanceProfileStepMm ?? 0.02, "mm")}): 0 Ω → ${formatResistance(path.resistanceOhm)}`;
      wrap.append(bar, scaleRow);
      return wrap;
    }
    function resistanceToggle(path, valueOverride = null) {
      const label = formatResistance(valueOverride ?? path.resistanceOhm);
      if (!onResistanceProfile || !path.resistanceProfile?.length || !Number.isFinite(path.resistanceOhm)) return label;
      const group = make("div");
      group.className = "trace-impedance-resistance";
      const legend = make("small", "Cumulative resistance · blue 0 → red " + label +
        (path.viaCount ? " (all layers & vias)" : " (all layers)"));
      const heatmap = buildHeatmapStrip(path);
      if (heatmap) heatmap.hidden = true;
      const piBox = make("div");
      piBox.className = "trace-pi-inplace";
      piBox.hidden = true;
      let fieldMode = "resistance";
      let inplaceCurrentA = 1;
      const modeSelect = make("select");
      modeSelect.setAttribute("aria-label", "Overlay field parameter");
      for (const [val, txt] of [
        ["resistance", "Resistance (Ω / mΩ)"],
        ["drop", "Voltage drop (mV)"],
        ["bottleneck", "Bottleneck (mΩ/mm · mV/mm)"],
        ["current-density", "Current density (A/mm²)"],
        ["power-loss", "Power loss (mW/mm)"]
      ]) {
        const opt = make("option", txt);
        opt.value = val;
        modeSelect.append(opt);
      }
      const curInput = make("input");
      curInput.type = "number"; curInput.min = "0.001"; curInput.step = "any";
      curInput.value = String(inplaceCurrentA);
      curInput.setAttribute("aria-label", "In-place analysis current (A)");
      const kpiStrip = make("div");
      kpiStrip.className = "trace-pi-inplace-kpis";
      const updateInplaceKpis = () => {
        const amps = Number(curInput.value);
        if (amps > 0 && Number.isFinite(amps)) inplaceCurrentA = amps;
        const dropMv = inplaceCurrentA * path.resistanceOhm * 1000;
        const lossMw = inplaceCurrentA * inplaceCurrentA * path.resistanceOhm * 1000;
        const minW = path.analytics?.minWidthMm || path.sections?.[0]?.widthMm || 0.2;
        const tMm = path.sections?.[0]?.copperThicknessMm || 0.035;
        const peakJ = inplaceCurrentA / Math.max(1e-6, minW * tMm);
        const peakRmm = (1.724e-5 / Math.max(1e-6, minW * tMm)) * 1000;
        const peakVmm = peakRmm * inplaceCurrentA;
        kpiStrip.textContent = fieldMode === "bottleneck"
          ? `Peak ΔR: ${format(peakRmm, "mΩ/mm")} · Peak ΔV: ${format(peakVmm, "mV/mm")} · Drop: ${format(dropMv, "mV")}`
          : `Drop: ${format(dropMv, "mV")} · Loss: ${format(lossMw, "mW")} · Peak J: ${format(peakJ, "A/mm²")}`;
        legend.textContent = fieldMode === "bottleneck"
          ? "Segmental resistance/drop bottleneck · blue low → red peak local mΩ/mm & mV/mm"
          : fieldMode === "drop"
            ? "Cumulative voltage drop · blue 0 mV → red " + format(dropMv, "mV")
            : fieldMode === "current-density"
              ? "Local current density · blue low → red " + format(peakJ, "A/mm²")
              : fieldMode === "power-loss"
                ? "Local resistive power loss · blue low → red peak mW/mm"
                : "Cumulative resistance · blue 0 → red " + label + (path.viaCount ? " (all layers & vias)" : " (all layers)");
      };
      const pushInplace = (explicitElevation = false) => {
        updateInplaceKpis();
        const isDefault = fieldMode === "resistance" && !traceElevation3D && !explicitElevation;
        emitResistanceProfile(isDefault ? path : {...path, fieldMode, dropCurrentA: inplaceCurrentA, elevationPlot3D: traceElevation3D});
      };
      modeSelect.onchange = () => { fieldMode = modeSelect.value; pushInplace(); };
      curInput.onchange = pushInplace;
      const controlsRow = make("div");
      controlsRow.className = "trace-pi-inplace-row";
      controlsRow.append(field("Overlay parameter", modeSelect), field("Current (A)", curInput));
      piBox.append(controlsRow, kpiStrip);
      const hasAreaOrMulti = (path.tracks || 0) > 1 || Boolean(path.zonePolygons?.length);
      if (onFastPI && hasAreaOrMulti) {
        const fullPiBtn = make("button", path.zonePolygons?.length ? "Expand Full Net Fast DC Drop (2D/3D Plane)" : "Expand Full Net Fast DC Drop");
        fullPiBtn.type = "button";
        fullPiBtn.className = "trace-pi-inplace-btn";
        fullPiBtn.onclick = async () => {
          fullPiBtn.disabled = true;
          try { await onFastPI({route: path, currentA: inplaceCurrentA, assumptions: {}}); }
          finally { fullPiBtn.disabled = false; }
        };
        piBox.append(fullPiBtn);
      }
      const elevToggle = buildElevation3DToggle(path);
      if (elevToggle) {
        const cb = elevToggle.children?.[0];
        if (cb) cb.onchange = () => { traceElevation3D = Boolean(cb.checked); pushInplace(true); };
        elevToggle.hidden = true;
      }
      const setPressed = pressed => {
        legend.hidden = !pressed;
        if (heatmap) heatmap.hidden = !pressed;
        piBox.hidden = !pressed;
        if (elevToggle) elevToggle.hidden = !pressed;
        button.setAttribute("aria-pressed", String(pressed));
        if (pressed) updateInplaceKpis();
      };
      const button = action(label, () => {
        if (!result) return;
        const wasActive = activeResistance === setPressed;
        if (wasActive) { clearResistanceProfile(); return; }
        if (activeResistance) { activeResistance(false); activeResistance = null; }
        activeResistance = setPressed;
        setPressed(true);
        emitResistanceProfile(fieldMode === "resistance" && !traceElevation3D ? path : {...path, fieldMode, dropCurrentA: inplaceCurrentA, elevationPlot3D: traceElevation3D});
      });
      button.title = "Toggle route resistance overlay";
      button.setAttribute("aria-label", label + " · toggle route resistance overlay for " + path.net);
      setPressed(false);
      group.append(button, legend);
      if (heatmap) group.append(heatmap);
      group.append(piBox);
      if (elevToggle) group.append(elevToggle);
      return group;
    }
    const plotSettings = new Map();
    function renderDropPlot(path, assumptions) {
      const resistance = path.resistanceOhm;
      if (!path.startPad || !path.endPad || !Number.isFinite(resistance) || resistance <= 0) return null;
      let state = plotSettings.get(path.net);
      if (!state) {
        state = {maxA: 1, tick: 10};
        plotSettings.set(path.net, state);
      }
      const plot = make("section"), maxInput = make("input"), slider = make("input");
      const chart = make(onFastPI ? "button" : "div"), point = make("span"), currentMin = make("span", "0 A");
      const voltageMax = make("span"), currentMax = make("span"), readout = make("output");
      const launchStatus = make("p");
      launchStatus.className = "trace-impedance-status";
      launchStatus.setAttribute("role", "status");
      launchStatus.hidden = true;
      plot.className = "trace-impedance-drop";
      maxInput.type = "number";maxInput.min = "0";maxInput.step = "any";maxInput.value = String(state.maxA);
      slider.type = "range";slider.min = "0";slider.max = "100";slider.step = "1";
      chart.className = "trace-impedance-drop-chart";
      if (onFastPI) {
        chart.type = "button";
        chart.setAttribute("aria-label", "Open Fast DC drop using the selected current for " + path.net);
        chart.title = "Open Fast DC drop using the selected current";
      }
      const figure = make("div"), currentAxis = make("div"), voltageAxis = make("div");
      figure.className = "trace-impedance-drop-figure";
      currentAxis.className = "trace-impedance-drop-current";
      voltageAxis.className = "trace-impedance-drop-voltage";
      const maxField = field("Maximum current (A)", maxInput);
      const sliderField = field("Current", slider);
      const fastPIButton = onFastPI ? action("Open Fast DC drop", launchFastPI) : null;
      let launching = false;
      sliderField.className = "trace-impedance-drop-slider";
      point.setAttribute("aria-hidden", "true");
      chart.append(point);
      voltageAxis.append(voltageMax, make("span", "0 mV"));
      currentAxis.append(currentMin, currentMax);
      figure.append(voltageAxis, chart, currentAxis);
      const currentA = () => state.maxA * (state.tick / 100);
      const voltage = amps => format(amps * resistance * 1000, "mV");
      function update(tick) {
        state.tick = Math.max(0, Math.min(100, tick));
        slider.value = String(state.tick);
        point.style.setProperty("--cursor-position", state.tick + "%");
        const value = format(currentA(), "A") + " · " + voltage(currentA());
        const copperLoss = currentA() ** 2 * resistance * 1000;
        readout.textContent = value + (Number.isFinite(copperLoss) ? " · " + format(copperLoss, "mW") + " copper loss" : "");
        slider.setAttribute("aria-valuetext", readout.textContent);
        updateLaunchState();
      }
      function updateLaunchState() {
        if (!fastPIButton) return;
        fastPIButton.disabled = !(currentA() > 0) || launching;
        chart.setAttribute("aria-disabled", String(fastPIButton.disabled));
      }
      function updateAxes() {
        voltageMax.textContent = voltage(state.maxA);
        currentMax.textContent = format(state.maxA, "A");
        update(state.tick);
      }
      function pointerTick(event) {
        const box = chart.getBoundingClientRect();
        return box.width > 0 ? Math.round(100 * (event.clientX - box.left) / box.width) : state.tick;
      }
      maxInput.oninput = () => {
        const value = Number(maxInput.value);
        const valid = value > 0 && Number.isFinite(value * resistance * 1000);
        maxInput.setAttribute("aria-invalid", String(!valid));
        if (!valid) return;
        state.maxA = value;
        updateAxes();
      };
      slider.oninput = () => update(Number(slider.value));
      chart.onpointermove = event => {if (event.pointerType !== "touch") update(pointerTick(event));};
      chart.onwheel = event => {
        if (!event.deltaY || event.ctrlKey) return;
        const previous = state.tick;
        update(previous - Math.sign(event.deltaY) * 5);
        if (previous !== state.tick) event.preventDefault();
      };
      const dropAnalysisBox = make("div");
      dropAnalysisBox.className = "trace-drop-auto-analysis";
      dropAnalysisBox.hidden = true;
      let dropOverlayActive = false;
      function renderDropAutoAnalysis(amps) {
        dropAnalysisBox.replaceChildren();
        if (!(amps > 0)) { dropAnalysisBox.hidden = true; dropOverlayActive = false; return; }
        dropAnalysisBox.hidden = false;
        dropOverlayActive = true;
        const totalDropMv = amps * resistance * 1000;
        const totalLossMw = amps * amps * resistance * 1000;
        const header = make("strong", `Drop analysis @ ${format(amps, "A")}`);
        const summary = make("small", `Total drop: ${format(totalDropMv, "mV")} · Copper loss: ${format(totalLossMw, "mW")} · ${path.startPad?.label || "Source"} → ${path.endPad?.label || "Sink"}`);
        const inlineCurrentInput = make("input");
        inlineCurrentInput.type = "number";
        inlineCurrentInput.min = "0.001";
        inlineCurrentInput.step = "any";
        inlineCurrentInput.value = String(Number(amps.toPrecision(4)));
        inlineCurrentInput.setAttribute("aria-label", "Analysis current (A)");
        inlineCurrentInput.style && (inlineCurrentInput.style.width = "84px");
        inlineCurrentInput.onchange = () => {
          const nextA = Number(inlineCurrentInput.value);
          if (!(nextA > 0) || !Number.isFinite(nextA)) return;
          if (nextA > state.maxA) {
            state.maxA = nextA;
            maxInput.value = String(state.maxA);
            voltageMax.textContent = voltage(state.maxA);
            currentMax.textContent = format(state.maxA, "A");
          }
          state.tick = Math.max(1, Math.min(100, Math.round((nextA / state.maxA) * 100)));
          update(state.tick);
          renderDropAutoAnalysis(nextA);
        };
        const inlineRow = make("div");
        inlineRow.className = "trace-drop-inline-current";
        inlineRow.style && (inlineRow.style.display = "flex", inlineRow.style.alignItems = "center", inlineRow.style.gap = "8px", inlineRow.style.margin = "4px 0");
        inlineRow.append(field("Current (A)", inlineCurrentInput));
        dropAnalysisBox.append(header, summary, inlineRow);
        if (onResistanceProfile && path.resistanceProfile?.length) {
          emitResistanceProfile({...path, dropCurrentA: amps, elevationPlot3D: traceElevation3D});
        }
        const steps = path.resistanceProfile || [];
        if (steps.length) {
          const w = 240, h = 76, padL = 28, padB = 16, padT = 8, padR = 8;
          const plotW = w - padL - padR, plotH = h - padT - padB;
          const pts = ["0,0"];
          const n = steps.length;
          const stride = Math.max(1, Math.floor(n / 120));
          for (let i = 0; i < n; i += stride) {
            const x = ((i + 1) / n) * plotW;
            const y = (steps[i].cumulativeOhm / resistance) * plotH;
            pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
          }
          pts.push(`${plotW.toFixed(1)},${plotH.toFixed(1)}`);
          const polyPts = pts.map(p => {
            const [x, y] = p.split(",").map(Number);
            return `${(padL + x).toFixed(1)},${(padT + plotH - y).toFixed(1)}`;
          }).join(" ");
          const svg = document.createElementNS ? document.createElementNS("http://www.w3.org/2000/svg", "svg") : make("svg");
          svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
          svg.setAttribute("class", "trace-drop-profile-svg");
          svg.style && (svg.style.width = "100%", svg.style.height = "84px", svg.style.display = "block", svg.style.marginTop = "4px");
          const mkSvg = (tag, attrs) => {
            const el = document.createElementNS ? document.createElementNS("http://www.w3.org/2000/svg", tag) : make(tag);
            for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
            return el;
          };
          svg.append(
            mkSvg("line", {x1: padL, y1: padT, x2: padL, y2: padT + plotH, stroke: "currentColor", "stroke-opacity": "0.35"}),
            mkSvg("line", {x1: padL, y1: padT + plotH, x2: padL + plotW, y2: padT + plotH, stroke: "currentColor", "stroke-opacity": "0.35"}),
            mkSvg("polyline", {points: polyPts, fill: "none", stroke: "#ef5350", "stroke-width": "2"})
          );
          const yTop = mkSvg("text", {x: 2, y: padT + 7, "font-size": "8", fill: "currentColor"});
          yTop.textContent = format(totalDropMv, "mV");
          const xEnd = mkSvg("text", {x: padL + plotW - 36, y: h - 3, "font-size": "8", fill: "currentColor"});
          xEnd.textContent = format(path.lengthMm ?? 0, "mm");
          svg.append(yTop, xEnd);
          dropAnalysisBox.append(svg);
          const strip = buildHeatmapStrip(path, amps);
          if (strip) dropAnalysisBox.append(strip);
          const elevToggle = buildElevation3DToggle(path, amps);
          if (elevToggle) dropAnalysisBox.append(elevToggle);
        }
      }
      const origSliderOnInput = slider.oninput;
      slider.oninput = () => {
        origSliderOnInput?.();
        if (dropOverlayActive && currentA() > 0) renderDropAutoAnalysis(currentA());
      };
      async function launchFastPI(dropOnly = false) {
        if (!result || (fastPIButton && fastPIButton.disabled)) return;
        const amps = currentA();
        if (!(amps > 0)) return;
        if (dropOnly) {
          renderDropAutoAnalysis(amps);
          return;
        }
        if (!onFastPI) return;
        launchStatus.hidden = true;
        launching = true;
        updateLaunchState();
        try {
          await onFastPI({route: path, currentA: amps, assumptions});
        } catch (error) {
          launchStatus.textContent = error?.message || "Fast DC drop could not be opened.";
          launchStatus.hidden = false;
        } finally {
          launching = false;
          updateLaunchState();
        }
      }
      if (onFastPI) {
        chart.onkeydown = event => {
          if (!["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const delta = event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 1;
          update(event.key === "Home" ? 0 : event.key === "End" ? 100 : state.tick + delta);
        };
        chart.onpointerdown = event => {if (event.pointerType === "touch") update(pointerTick(event));};
        chart.onclick = () => launchFastPI(true);
      } else {
        chart.onclick = () => renderDropAutoAnalysis(currentA());
      }
      plot.append(make("h4", "Power drop"), maxField, figure, sliderField, readout,
        make("small", "V = I × R · Copper at 20 °C · Click chart for drop-only auto analysis"), dropAnalysisBox);
      if (fastPIButton) plot.append(fastPIButton, launchStatus);
      updateAxes();
      return plot;
    }
    function renderRoute(path, preset, showDrop, assumptions, mate) {
      const card = make("section");card.className = "trace-impedance-result";
      applyCardNetColor(card, path.net);
      const impedance = new Set(path.sections.map(section => section.impedanceOhm));
      const scopeLabel = path.routeSelection === "recommended" ? "Recommended pad-to-pad route"
        : path.routeSelection === "picked" ? "Selected pad-to-pad route"
        : path.scope === "selected tracks" ? "Picked traces" : "Entire net";
      const scopeNote = make("small", [
        scopeLabel,
        path.tracks ? path.tracks + (path.tracks === 1 ? " trace" : " traces") : null,
        path.viaCount ? path.viaCount + (path.viaCount === 1 ? " via" : " vias") : null,
        path.analytics?.zoneCount ? path.analytics.zoneCount + (path.analytics.zoneCount === 1 ? " zone" : " zones") + " (" + format(path.analytics.zoneAreaMm2, "mm²") + ")" : null
      ].filter(Boolean).join(" · "));
      if (onFastSI && path.net) {
        const headRow = make("div");
        headRow.className = "trace-impedance-card-head";
        const siBtn = action("Interference check", () => onFastSI(path.net, mate, preset));
        siBtn.className = "trace-impedance-si-btn";
        siBtn.title = "Open Fast Interference Check for " + path.net;
        headRow.append(make("h3", path.net), siBtn);
        card.append(headRow, scopeNote);
      } else {
        card.append(make("h3", path.net), scopeNote);
      }
      const validImpedances = path.sections.map(section => section.impedanceOhm).filter(v => Number.isFinite(v) && v > 0);
      const uniqueImpedances = new Set(validImpedances.map(v => v.toFixed(1)));
      const headlineZ0 = Number.isFinite(path.effectiveImpedanceOhm) && path.effectiveImpedanceOhm > 0
        ? path.effectiveImpedanceOhm
        : validImpedances[0] ?? null;
      const z0Text = headlineZ0 == null ? "—"
        : uniqueImpedances.size > 1 && Number.isFinite(path.minImpedanceOhm) && Number.isFinite(path.maxImpedanceOhm) && (path.maxImpedanceOhm - path.minImpedanceOhm) > 0.5
          ? `${format(headlineZ0, "Ω")} (${path.minImpedanceOhm.toFixed(1)}–${path.maxImpedanceOhm.toFixed(1)})`
          : format(headlineZ0, "Ω");
      const z0Status = headlineZ0 != null ? evaluate(preset?.z0, headlineZ0) : null;
      card.append(metrics([
        [path.simpleRoute ? "Route length" : "Total trace length", format(path.lengthMm, "mm")], ["Delay", format(path.delayPs, "ps")],
        ["DC route resistance", resistanceToggle(path)],
        ["Z₀", z0Text, z0Status],
        ...(path.bottleneckCurrentA10C != null ? [["Max current (ΔT 10 °C)", format(path.bottleneckCurrentA10C, "A")]] : []),
        ...(path.totalInductanceNh != null ? [["Loop L / C", format(path.totalInductanceNh, "nH") + " / " + format(path.totalCapacitancePf, "pF")]] : []),
        ...(result.frequencyHz ? [["Phase lag", format(path.phaseDeg, "°")], ...(path.totalLossDb != null ? [["Insertion loss", format(path.totalLossDb, "dB")]] : [])] : [])
      ]));
      if (path.startPad || path.endPad) {
        card.append(metrics([["Source", path.startPad?.label ?? "—"], ["Sink", path.endPad?.label ?? "—"]]));
      }
      if (path.startPad || path.endPad || path.viaCount) {
        card.append(metrics([
          ["Trace resistance", resistanceToggle(path, path.traceResistanceOhm)], ["Via resistance", formatResistance(path.viaResistanceOhm)],
          ["Vias", String(path.viaCount ?? 0)], ["Via length", format(path.viaLengthMm, "mm")]
        ]));
      }
      if (path.analytics) {
        const a = path.analytics;
        const analyticsItems = [
          ...(a.layers?.length ? [["Layers", a.layers.join(", ")]] : []),
          ...(a.minWidthMm != null ? [["Trace width", a.minWidthMm === a.maxWidthMm ? format(a.minWidthMm, "mm") : `${format(a.minWidthMm, "mm")} – ${format(a.maxWidthMm, "mm")}`]] : []),
          ...(a.avgOhmPerMm != null ? [["Avg R / mm", formatResistance(a.avgOhmPerMm) + "/mm"]] : []),
          ...(a.zoneCount ? [["Zone area", format(a.zoneAreaMm2, "mm²")]] : []),
          ...(a.zoneResistanceOhm != null ? [["Zone resistance", formatResistance(a.zoneResistanceOhm)]] : [])
        ];
        if (analyticsItems.length) {
          const analyticsBox = make("details");
          analyticsBox.className = "trace-impedance-analytics";
          analyticsBox.open = true;
          analyticsBox.append(make("summary", "Net analytics"), metrics(analyticsItems));
          card.append(analyticsBox);
        }
      }
      const plot = showDrop ? renderDropPlot(path, assumptions) : null;
      if (plot) card.append(plot);
      const vias = path.vias ?? [];
      if (vias.length) {
        const details = make("details");
        details.append(make("summary", "Via barrels · " + vias.length));
        for (const via of vias.slice(0, 50)) {
          const row = make("section");
          const stitchSuffix = via.stitchCount > 1 ? ` · ${via.stitchCount}× stitch` : "";
          row.append(make("strong", via.fromLayer + " → " + via.toLayer + stitchSuffix), metrics([
            ["Drill", format(via.drillMm, "mm")],
            ["Assumed plating", format(via.platingMm == null ? null : via.platingMm * 1000, "µm")],
            ["Barrel length", format(via.lengthMm, "mm")], ["DC resistance", formatResistance(via.resistanceOhm)],
            ...(via.impedanceOhm != null ? [["Via Z₀", format(via.impedanceOhm, "Ω")]] : []),
            ...(via.inductanceNh != null && via.capacitancePf != null ? [["Via L / C", format(via.inductanceNh, "nH") + " / " + format(via.capacitancePf, "pF")]] : []),
            ...(via.acResistanceOhm != null ? [["AC resistance", formatResistance(via.acResistanceOhm)]] : []),
            ...(via.stubMm > 0.05 ? [["Stub (fλ/4)", format(via.stubMm, "mm") + (via.stubResonanceGhz != null ? " · " + format(via.stubResonanceGhz, "GHz") : "")]] : [])
          ]));
          if (via.spanSource) row.append(make("small", "Barrel span from " + via.spanSource));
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
          ...(row.maxCurrentA10C != null ? [["Ampacity (10 °C)", format(row.maxCurrentA10C, "A")]] : []),
          ...(row.geometry ? [["Z₀", format(row.impedanceOhm, "Ω"), evaluate(preset?.z0, row.impedanceOhm)], ["Delay", format(row.delayPs, "ps")], ...(row.inductanceNhPerMm != null ? [["L / C per mm", format(row.inductanceNhPerMm, "nH/mm") + " / " + format(row.capacitancePfPerMm, "pF/mm")]] : []), ...(row.totalLossDb != null ? [["Loss (AC)", format(row.totalLossDb, "dB")]] : [])] : [])
        ]));
        if (row.geometry) {
          const g = row.geometry;
          section.append(make("small", [
            g.topology === "microstrip" ? "Microstrip" : g.topology === "asymmetric-stripline" ? "Asymmetric stripline" : "Symmetric stripline",
            "Reference " + g.referenceLayers.join(" and "),
            (g.topology === "microstrip" ? "Dielectric height " : "Plane separation ") + format(g.heightMm, "mm") +
              (g.topology === "asymmetric-stripline" && g.upperHeightMm != null && g.lowerHeightMm != null
                ? ` (${format(g.upperHeightMm, "mm")} / ${format(g.lowerHeightMm, "mm")})` : "") +
              " (" + g.heightSource + ")",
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
      clearResistanceProfile();
      const preset = currentPreset();
      updateProtocolBounds(preset);
      refs.hidden = true;
      result = null;output.replaceChildren();download.disabled = true;profileSummary.hidden = true;disclosure.hidden = true;
      resolvedPads.clear();
      updateRecommendedOptions();
      if (primary.value === "") {status.textContent = "Select a trace, pad or routed net in the board view.";return;}
      try {
        const referenceLayers = Object.fromEntries([...refInputs].filter(([, row]) => row.check.checked)
          .map(([name, row]) => [name, row.selections.map(({select}) => select.value)]));
        const common = {
          routeIndex, referenceLayers, assumedCopperMm: optional(copperThickness, 1e-3),
          assumedEr: optional(er, 1), frequencyHz: optional(frequency, 1e6),
          viaPlatingMm: optional(plating, 1e-3) ?? undefined
        };
        function analyze(first, second, active = false) {
          const picked = active && scope.value === "selected";
          const pairSelected = second ? selectedTracks(second) : [];
          return engine.analyze(ast, {
            ...common, net: nets[Number(first)].id, netTotals: active && scope.value === "totals",
            ...(second ? {pairNet: nets[Number(second)].id} : {}),
            ...(picked ? {trackIds: selectedTracks(first), ...(pairSelected.length ? {pairTrackIds: pairSelected} : {})}
              : {endpoints: overrides.get(first), pairEndpoints: overrides.get(second)}),
            pairGapMm: active && second ? optional(gap, 1) : null
          });
        }
        const analyses = [], problems = [];
        function analyzeGroup(first, second, active = false) {
          try {analyses.push(analyze(first, second, active));return;}
          catch (error) {
            if (second) problems.push("Pair comparison unavailable · " + nets[Number(first)].name +
              " / " + nets[Number(second)].name + " · " + error.message);
          }
          for (const index of [first, second].filter(Boolean)) {
            try {analyses.push(analyze(index, "", active));}
            catch (error) {
              const net = nets[Number(index)].id;
              if (overrides.has(index) || active && scope.value === "selected") {
                try {
                  const automatic = engine.analyze(ast, {...common, net});
                  automatic.primary.selectionWarning = error.message + " Showing automatic results for this net.";
                  analyses.push(automatic);
                  continue;
                } catch { /* Try saved trace totals if automatic routing also fails. */ }
              }
              try {
                const totals = engine.analyze(ast, {...common, net, netTotals: true});
                totals.primary.selectionWarning = error.message + " Showing saved trace totals for this net.";
                analyses.push(totals);
                continue;
              } catch { /* Surface the original error below. */ }
              problems.push(nets[Number(index)].name + " · " + error.message);
            }
          }
        }
        analyzeGroup(primary.value, secondary.value, true);
        for (const [first, second] of additionalReports()) analyzeGroup(first, second);
        if (!analyses.length) throw new Error(problems[0] || "Trace analysis is unavailable for this selection.");
        const [main, ...additional] = analyses;
        result = main;
        const routes = analyses.flatMap(analysis => [analysis.primary, analysis.secondary].filter(Boolean));
        const notes = routes.filter(route => route.selectionWarning).map(route => route.net + " · " + route.selectionWarning);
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
        const activeNames = new Set([netOptions[primary.value]?.[1], netOptions[secondary.value]?.[1]]);
        const assumptions = {assumedCopperMm: common.assumedCopperMm, viaPlatingMm: common.viaPlatingMm ?? 0.025};
        for (const analysis of analyses) {
          const active = activeNames.has(analysis.primary.net);
          const comparison = active ? preset : autoPreset(analysis.primary.net, analysis.secondary?.net);
          const singleEnded = !analysis.secondary && (!active || secondary.value === "");
          for (const route of [analysis.primary, analysis.secondary].filter(Boolean)) {
            resolvedPads.set(indexFor(route.net), {start:route.startPad, end:route.endPad});
          }
          const pair = analysis.pair;
          if (pair) {
            const sections = pair.sections ?? [];
            const values = sections.map(section => section.differentialOhm).filter(Number.isFinite);
            const min = Math.min(...values), max = Math.max(...values);
            const low = values.length ? format(min, "Ω") : "—";
            const high = values.length ? format(max, "Ω") : "—";
            const impedance = pair.differentialOhm !== null
              ? (values.length > 1 && low !== high
                ? `${format(pair.differentialOhm, "Ω")} (${low.replace(" Ω", "")}–${high.replace(" Ω", "")})`
                : format(pair.differentialOhm, "Ω"))
              : low === high ? low : low.replace(" Ω", "") + "–" + high;
            const card = make("section");
            card.className = "trace-impedance-result";
            applyCardNetColor(card, analysis.primary.net, analysis.secondary?.net);
            card.append(make("h3", (detected(analysis) ? "Differential pair" : "Manual pair comparison") +
              " · " + analysis.primary.net + " / " + analysis.secondary.net), metrics([
              [pair.differentialOhm === null && values.length ? "Zdiff by section" : "Zdiff", impedance,
                evaluate(comparison?.zdiff, ...(sections.length ? sections.map(section => section.differentialOhm) : [pair.differentialOhm]))],
              ["Lane length skew", format(pair.skewMm, "mm")],
              ["Lane time skew", format(pair.skewPs, "ps")],
              ...(pair.gapMm != null ? [["Edge gap", format(pair.gapMm, "mm")]] : []),
              ...(analysis.frequencyHz ? [["Lane phase skew", format(pair.phaseSkewDeg, "°")]] : [])
            ]));
            if (pair.gapSource) card.append(make("small", "Gap from " + pair.gapSource));
            if (pair.skewMm !== null && pair.lengthBasis === "planar trace length only") {
              notes.push(analysis.primary.net + " · Length skew uses planar trace length.");
            }
            if (sections.length > 1 || (pair.differentialOhm === null && sections.length)) {
              const detail = make("details");
              detail.append(make("summary", "Differential impedance by section"));
              for (const section of sections) {
                const row = make("section");
                row.append(make("strong", section.layer), metrics([
                  ["Zdiff", format(section.differentialOhm, "Ω"), evaluate(comparison?.zdiff, section.differentialOhm)],
                  ["Width", format(section.widthMm, "mm")],
                  ["Edge gap", format(section.gapMm, "mm")]
                ]));
                if (section.gapSource) row.append(make("small", "Gap from " + section.gapSource));
                detail.append(row);
              }
              card.append(detail);
            } else if (pair.differentialOhm === null) {
              notes.push(analysis.primary.net + " · Zdiff requires supported coupled geometry and a known gap.");
            }
            if (pair.endpointMatch === false) notes.push(analysis.primary.net + " · The two routes connect different endpoint components.");
            output.append(card);
          }
          output.append(renderRoute(analysis.primary, comparison, singleEnded, assumptions, analysis.secondary?.net));
          if (analysis.secondary) output.append(renderRoute(analysis.secondary, comparison, false, assumptions, analysis.primary.net));
        }
        updateRecommendedOptions();
        const sections = routes.flatMap(route => route.sections);
        const routedLayers = new Set(sections.map(section => section.layer));
        const activeRefSummary = [];
        for (const [layer, {row, check, selections}] of refInputs) {
          const used = routedLayers.has(layer);
          row.hidden = !used;
          if (used && check.checked) {
            activeRefSummary.push(layer + " → " + selections.map(({select}) => select.value).join("/"));
          }
        }
        refsSummary.textContent = activeRefSummary.length
          ? "Reference layers · " + activeRefSummary.join(" · ")
          : "Reference layers (auto)";
        refs.hidden = ![...refInputs.keys()].some(layer => routedLayers.has(layer));
        const firstCard = [...output.children].find(child => child.className === "trace-impedance-result");
        if (firstCard && typeof engine.detectTerminations === "function" && routes.length) {
          const protoId = protocol.value === "auto" ? guessProtocol(routes[0].net) : (protocols[protocol.value] ? protocol.value : "");
          const term = engine.detectTerminations(ast, routes[0].net, pairName || (routes[1]?.net || null), protoId);
          if (term && (term.items.length || term.status === "unterminated" || term.status === "missing-pull-up")) {
            const termBox = make("div");
            termBox.className = "trace-impedance-termination";
            termBox.style.cssText = "margin-top:8px;padding:7px 9px;border-radius:6px;border:1px solid var(--line,#334155);font-size:11px;display:flex;flex-direction:column;gap:4px";
            const bad = term.status === "unterminated" || term.status === "missing-pull-up";
            const head = make("strong", bad ? `⚠ ${term.label}` : `✓ ${term.label || "Termination / bias"}`);
            head.style.color = bad ? "#f59e0b" : "#34d399";
            termBox.append(head);
            for (const item of term.items.slice(0, 6)) {
              const kindLabel = {
                "pull-up": "Pull-up", "pull-down": "Pull-down",
                "diff-termination": "Diff term", "parallel-termination": "Shunt term",
                "series-termination": "Series term", "ac-coupling": "AC coupling"
              }[item.kind] || item.kind;
              termBox.append(make("small", `${item.ref}${item.value ? " (" + item.value + ")" : ""} · ${kindLabel} → ${item.otherNet}`));
            }
            if (bad && !term.items.length) {
              termBox.append(make("small", term.status === "missing-pull-up"
                ? "No pull-up resistor to a power rail was detected on this net."
                : "No series, shunt, differential, or AC-coupling termination was detected on this net."));
            }
            firstCard.append(termBox);
          }
        }
        if (!refs.hidden && firstCard) firstCard.append(refs);
        const missingReference = sections.some(section => !section.geometry);
        const estimated = sections.some(section => section.geometry?.dielectricSource === "estimated two-layer stackup");
        const missingCopper = routes.some(route => route.sections.some(section => section.copperThicknessSource !== "saved stackup"));
        copperThicknessField.hidden = !missingCopper;
        const warnings = [
          missingCopper && (copperThickness.value ? "DC resistance uses " + copperThickness.value + " µm assumed copper where thickness is missing." : "Set a fallback copper thickness in Advanced inputs."),
          routes.some(route => !route.simpleRoute) && "Net totals describe saved traces. Choose two connected pads for route resistance and delay.",
          estimated && "Signal estimates use a two-layer stackup approximation.",
          missingReference && "Check the stackup and confirm reference layers for missing impedance or delay.",
          sections.some(section => section.geometry && section.impedanceOhm === null) && "Some trace geometries fall outside the impedance model’s range."
        ].filter(Boolean);
        status.textContent = problems.length ? "Some routes could not be analyzed." :
          routes.some(route => route.selectionWarning) ? "Using suggested endpoints for an unroutable selection." : "";
        infoPanel.replaceChildren(make("strong", "Trace impedance assumptions"),
          ...[...new Set([...problems, ...notes, ...warnings, ...result.limitations])].map(line => make("p", line)));
        disclosure.hidden = false;download.disabled = false;
      } catch (error) {
        status.textContent = error.message;
      }
    }
    function schedule() {
      clearResistanceProfile();
      clearTimeout(timer);
      result = null;download.disabled = true;disclosure.hidden = true;status.textContent = "Updating estimate…";
      timer = setTimeout(run, 150);
    }
    primary.onchange = () => {cancelPick();scope.value = "";setPartner();refreshScope();applyProfileReferences();refreshProtocol();run();};
    secondary.onchange = () => {cancelPick();scope.value = "";refreshScope();applyProfileReferences();refreshProtocol();run();};
    scope.onchange = () => {cancelPick();refreshEndpoints();run();};
    form.onsubmit = event => {event.preventDefault();run();};
    frequency.oninput = gap.oninput = copperThickness.oninput = er.oninput = plating.oninput = schedule;
    for (const [layer, {check, selections}] of refInputs) {
      check.onchange = () => {touchedRefs.add(layer);run();};
      for (const {select} of selections) select.onchange = () => {check.checked = true;check.onchange();};
    }
    protocol.onchange = () => {protocolOverrides.set(protocolKey(), protocol.value);run();};
    function setManualBounds() {
      manualValues.set(protocolKey(), Object.fromEntries(Object.entries(manualInputs)
        .map(([key, inputs]) => [key, inputs.map(input => input.value)])));
      run();
    }
    for (const inputs of Object.values(manualInputs)) for (const input of inputs) input.oninput = setManualBounds;
    setPartner(pairName);refreshScope();applyProfileReferences();refreshProtocol();
    function dispose() {cancelPick();clearResistanceProfile();onHoverNet?.(null);disposed = true;clearTimeout(timer);surface.remove();}
    if (host) host.replaceChildren(surface);
    else {
      surface.addEventListener("close", dispose, {once: true});
      document.body.append(surface);surface.showModal();
    }
    run();
    return {
      dispose,
      clearResults: clearResistanceProfile,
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
        refreshProtocol();
        schedule();
      }
    };
  }

  root.KiCadTraceImpedancePanel = {open, guessProtocol, protocolFor:name=>protocols[guessProtocol(name)]};
})(globalThis);
