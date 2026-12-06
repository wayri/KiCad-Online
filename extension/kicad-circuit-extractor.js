/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* Inherits a KiCad schematic/project into a read-only SPICE base circuit with simulation overlay support. */
((root) => {
  'use strict';

  const getDeps = () => {
    const diff = root.KiCadDesignDiff || (typeof require === 'function' ? require('./design-diff.js') : null);
    const model = root.KiCadDesignModel || (typeof require === 'function' ? require('./design-model.js') : null);
    const sch = root.KiCadSchematicRenderer || (typeof require === 'function' ? require('./schematic-renderer.js') : null);
    const netModel = root.KiCadNetModel || (typeof require === 'function' ? require('./net-model.js') : null);
    const models = root.KiCadSimModels || (typeof require === 'function' ? require('./sim-models.js') : null);
    if (!diff || !model || !sch || !netModel || !models) {
      throw Error('Load design-diff, design-model, schematic-renderer, net-model, and sim-models before kicad-circuit-extractor.');
    }
    return { diff, model, sch, netModel, models };
  };

  const GROUND_RE = /^(?:0|\/?gnd(?:[adp0-9_]|pwr|ref)?|\/?vss(?:[ad0-9_])?|\/?com|\/?earth|\/?dgnd|\/?agnd|\/?pgnd)$/i;

  function sanitizeNode(name, index) {
    const raw = String(name || '').trim();
    if (!raw || GROUND_RE.test(raw)) return '0';
    if (/^Unnamed network/i.test(raw)) return 'N_' + index;
    return raw.replace(/^\/+/, '').replace(/[^A-Za-z0-9_/-]+/g, '_').replace(/\/+/g, '_') || ('N_' + index);
  }

  function inferRailVoltage(nodeName) {
    const n = String(nodeName || '').trim();
    // Match +3V3, 3V3, +5V, -12V, +1V8, VDD_3V3, VCC_5V, +24V
    const vMatch = /([+-]?)(\d+)[vV](\d+)?/.exec(n);
    if (vMatch) {
      const sign = vMatch[1] === '-' ? -1 : 1;
      const val = Number(vMatch[2] + (vMatch[3] ? '.' + vMatch[3] : ''));
      if (Number.isFinite(val) && val > 0 && val <= 1000) return sign * val;
    }
    if (/^(?:vcc|vdd|vbat|vin|vpos|avdd|dvdd)$/i.test(n)) return 5;
    if (/^(?:vee|vneg)$/i.test(n)) return -5;
    return null;
  }

  function formatSpiceValue(val) {
    if (!Number.isFinite(val)) return '1k';
    const abs = Math.abs(val);
    if (abs === 0) return '0';
    if (abs >= 1e6) return Number((val / 1e6).toPrecision(5)) + 'meg';
    if (abs >= 1e3) return Number((val / 1e3).toPrecision(5)) + 'k';
    if (abs >= 1) return Number(val.toPrecision(5)).toString();
    if (abs >= 1e-3) return Number((val * 1e3).toPrecision(5)) + 'm';
    if (abs >= 1e-6) return Number((val * 1e6).toPrecision(5)) + 'u';
    if (abs >= 1e-9) return Number((val * 1e9).toPrecision(5)) + 'n';
    if (abs >= 1e-12) return Number((val * 1e12).toPrecision(5)) + 'p';
    return val.toExponential(4);
  }

  function parseSimPinMap(simPins) {
    // KiCad Sim.Pins format: "1=C 2=B 3=E" or "1=1 2=2"
    const map = new Map();
    if (!simPins) return map;
    for (const pair of String(simPins).trim().split(/\s+/)) {
      const [pin, role] = pair.split('=');
      if (pin && role) map.set(role.toUpperCase(), pin);
    }
    return map;
  }

  function extractFromProject(files, options = {}) {
    const { diff, model, sch, netModel, models } = getDeps();
    const schFiles = (files || []).filter(f => /\.(?:kicad_sch)$/i.test(f.path));
    if (!schFiles.length) throw Error('Supply at least one KiCad .kicad_sch file to inherit a circuit.');

    const built = model.buildProject(schFiles);
    const activeObjects = options.variantId ? model.applyVariant(built, options.variantId) : built.objects;
    const designs = new Map();
    for (const f of schFiles) {
      const ast = diff.parse(f.content);
      designs.set(f.path, sch.build(ast, f.path));
    }
    const connectivity = netModel.build(schFiles, designs);

    // Map (uuid + pin) -> SPICE node name
    const pinToNode = new Map();
    const allNodes = new Set();
    const powerRails = new Map();
    let unnamedCounter = 1;

    for (const net of connectivity.nets) {
      const preferred = net.globalNames?.[0] || net.names?.[0] || net.name;
      const nodeName = sanitizeNode(preferred, unnamedCounter++);
      if (nodeName !== '0') {
        allNodes.add(nodeName);
        const railV = inferRailVoltage(preferred);
        if (railV !== null && !powerRails.has(nodeName)) {
          powerRails.set(nodeName, { node: nodeName, originalName: preferred, suggestedVoltage: railV });
        }
      }
      for (const m of net.members || []) {
        if (m.kind === 'pin' && m.uuid && m.pin) {
          pinToNode.set(m.uuid + '::' + String(m.pin), nodeName);
        }
      }
    }

    const components = [];
    const excluded = [];
    const warnings = [...(built.warnings || [])];
    const usedRefs = new Set();

    for (const obj of activeObjects) {
      if (obj.kind !== 'symbol') continue;
      const ref = obj.reference || obj.properties?.Reference || '';
      if (!ref || ref.startsWith('#')) continue;

      // Respect DNP and Exclude-from-simulation flags (including sheet-inherited flags!)
      if (obj.populated === false) {
        excluded.push({ reference: ref, path: obj.path, reason: obj.populationReason || 'DNP', inheritedFromSheet: Boolean(obj.inheritedFromSheet) });
        continue;
      }
      if (obj.bomExclusions?.simulation) {
        excluded.push({ reference: ref, path: obj.path, reason: obj.inheritedFromSheet ? 'Sheet excluded from simulation' : 'Excluded from simulation', inheritedFromSheet: Boolean(obj.inheritedFromSheet) });
        continue;
      }

      const info = models.classifyKiCadSymbol(obj);
      if (info.skip) {
        excluded.push({ reference: ref, path: obj.path, reason: 'No internal simulation model (' + (obj.properties?.Value || obj.properties?.['Library ID'] || 'IC') + ')' });
        continue;
      }

      // Collect pins for this symbol UUID from pinToNode
      const prefixKey = obj.uuid + '::';
      const pins = new Map();
      for (const [k, node] of pinToNode) {
        if (k.startsWith(prefixKey)) pins.set(k.slice(prefixKey.length), node);
      }
      const pinList = [...pins.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
      if (pinList.length < 2) {
        warnings.push(`${ref}: fewer than 2 connected pins found; skipped.`);
        continue;
      }

      let spiceRef = ref.replace(/[^A-Za-z0-9_]/g, '_');
      if (usedRefs.has(spiceRef)) {
        let idx = 2;
        while (usedRefs.has(spiceRef + '_' + idx)) idx++;
        spiceRef = spiceRef + '_' + idx;
      }
      usedRefs.add(spiceRef);

      const pinMap = parseSimPinMap(info.simPins);
      const getPin = (role, fallbackIdx) => {
        const mapped = pinMap.get(role);
        if (mapped && pins.has(mapped)) return pins.get(mapped);
        return pinList[fallbackIdx]?.[1] || '0';
      };

      let spiceLine = '';
      let orderedNodes = [];
      if (info.kind === 'R' || info.kind === 'C' || info.kind === 'L') {
        orderedNodes = [pinList[0][1], pinList[1][1]];
        const prefixChar = info.kind;
        const name = spiceRef.toUpperCase().startsWith(prefixChar) ? spiceRef : prefixChar + '_' + spiceRef;
        spiceLine = `${name} ${orderedNodes[0]} ${orderedNodes[1]} ${formatSpiceValue(info.value)}`;
      } else if (info.kind === 'V' || info.kind === 'I') {
        orderedNodes = [pinList[0][1], pinList[1][1]];
        const name = spiceRef.toUpperCase().startsWith(info.kind) ? spiceRef : info.kind + '_' + spiceRef;
        spiceLine = `${name} ${orderedNodes[0]} ${orderedNodes[1]} DC ${info.dc}${info.simParams ? ' ' + info.simParams : ''}`;
      } else if (info.kind === 'D') {
        // KiCad Device:D pin 1 = K (cathode), pin 2 = A (anode) by default unless Sim.Pins overrides
        const anode = pinMap.has('A') ? getPin('A', 1) : (pins.get('2') ?? pinList[0][1]);
        const cathode = pinMap.has('K') ? getPin('K', 0) : (pins.get('1') ?? pinList[1][1]);
        orderedNodes = [anode, cathode];
        const name = spiceRef.toUpperCase().startsWith('D') ? spiceRef : 'D_' + spiceRef;
        spiceLine = `${name} ${anode} ${cathode} ${info.model}`;
      } else if (info.kind === 'Q') {
        const c = getPin('C', 0), b = getPin('B', 1), e = getPin('E', 2);
        orderedNodes = [c, b, e];
        const name = spiceRef.toUpperCase().startsWith('Q') ? spiceRef : 'Q_' + spiceRef;
        spiceLine = `${name} ${c} ${b} ${e} ${info.model}`;
      } else if (info.kind === 'M') {
        const d = getPin('D', 0), g = getPin('G', 1), s = getPin('S', 2);
        orderedNodes = [d, g, s];
        const name = spiceRef.toUpperCase().startsWith('M') ? spiceRef : 'M_' + spiceRef;
        spiceLine = `${name} ${d} ${g} ${s} ${info.model}`;
      } else if (info.kind === 'OPAMP') {
        // Standard KiCad op-amp pins: + = 3, - = 2, out = 1 (or ordered pinList)
        const inp = pinMap.has('+') ? getPin('+', 0) : (pins.get('3') ?? pinList[0][1]);
        const inn = pinMap.has('-') ? getPin('-', 1) : (pins.get('2') ?? pinList[1][1]);
        const out = pinMap.has('OUT') ? getPin('OUT', 2) : (pins.get('1') ?? pinList[2]?.[1] ?? '0');
        orderedNodes = [inp, inn, out];
        const name = spiceRef.toUpperCase().startsWith('X') ? spiceRef : 'X_' + spiceRef;
        spiceLine = `${name} ${inp} ${inn} ${out} ${info.model}`;
      }

      components.push({
        reference: ref,
        spiceName: spiceLine.split(/\s+/)[0],
        path: obj.path,
        uuid: obj.uuid,
        kind: info.kind,
        value: info.value ?? null,
        model: info.model || null,
        nodes: orderedNodes,
        spiceLine,
        defaultUsed: Boolean(info.defaultUsed)
      });
    }

    const baseLines = [
      `* Inherited KiCad Base Circuit (${schFiles[0].path})`,
      ...components.map(c => c.spiceLine)
    ];

    function composeNetlist(overlay = {}) {
      const lines = [...baseLines, '', '* --- Simulation Overlay (Stimuli, Supplies, Parasitics, Analysis) ---'];
      // 1. Power supplies for detected or overridden rails
      for (const rail of overlay.supplies || []) {
        if (!rail?.node || rail.node === '0' || !Number.isFinite(Number(rail.voltage))) continue;
        lines.push(`V_RAIL_${rail.node.replace(/[^A-Za-z0-9_]/g, '_')} ${rail.node} 0 DC ${Number(rail.voltage)}`);
      }
      // 2. Stimulus sources
      for (const [idx, stim] of (overlay.stimuli || []).entries()) {
        if (!stim?.node || stim.node === '0') continue;
        const refNode = stim.refNode || '0';
        const kind = stim.kind === 'I' ? 'I' : 'V';
        const parts = [`${kind}_STIM_${idx + 1}`, stim.node, refNode];
        if (Number.isFinite(Number(stim.dc))) parts.push('DC', String(Number(stim.dc)));
        if (Number.isFinite(Number(stim.acMag)) && Number(stim.acMag) > 0) parts.push('AC', String(Number(stim.acMag)), String(Number(stim.acPhase || 0)));
        if (stim.pulse) parts.push(`PULSE(${stim.pulse})`);
        if (stim.sin) parts.push(`SIN(${stim.sin})`);
        lines.push(parts.join(' '));
      }
      // 3. Extra overlay elements (loads, termination resistors, injected PCB parasitics)
      for (const extra of overlay.extraLines || []) {
        if (typeof extra === 'string' && extra.trim()) lines.push(extra.trim());
      }
      // 4. Analysis directives
      const directives = Array.isArray(overlay.analyses) && overlay.analyses.length ? overlay.analyses : ['.op'];
      for (const dir of directives) {
        if (typeof dir === 'string' && dir.trim()) lines.push(dir.trim());
      }
      lines.push('.end');
      return lines.join('\n');
    }

    return {
      sourceFiles: schFiles.map(f => f.path),
      components,
      excluded,
      nodes: [...allNodes].sort(),
      powerRails: [...powerRails.values()],
      warnings,
      baseNetlist: baseLines.join('\n'),
      composeNetlist
    };
  }

  const API = { extractFromProject, sanitizeNode, inferRailVoltage, formatSpiceValue };
  root.KiCadCircuitExtractor = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof globalThis === 'object' ? globalThis : this);
