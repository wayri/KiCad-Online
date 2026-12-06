/* Copyright (c) 2026 wayri. SPDX-License-Identifier: MPL-2.0 */
/* Internal browser SPICE device model library and KiCad symbol-to-primitive mapper. */
((root) => {
  'use strict';

  const MULT = Object.freeze({
    f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6,
    m: 1e-3, r: 1, k: 1e3, meg: 1e6, M: 1e6, g: 1e9, G: 1e9, t: 1e12, T: 1e12
  });

  function parseKiCadValue(raw, unitHint = '') {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
    let s = String(raw || '').trim();
    if (!s) return NaN;
    // Strip trailing unit tokens like Ohm, Ω, F, H, V, A, Hz
    s = s.replace(/\s*(?:ohms?|Ω|farads?|henr(?:y|ies)|volts?|amps?|hz)\s*$/i, '').trim();
    // Handle KiCad/European shorthand like 4k7, 2u2, 100n, 3V3, 10R5, 1M5
    const shorthand = /^([+-]?\d+)\s*(meg|[fpnuµμrkmgv])(\d+)$/i.exec(s);
    if (shorthand) {
      const whole = Number(shorthand[1]);
      const frac = Number('0.' + shorthand[3]);
      const key = shorthand[2] === 'M' ? 'M' : shorthand[2].toLowerCase();
      const scale = key === 'v' ? 1 : (MULT[key] ?? 1);
      const sign = whole < 0 ? -1 : 1;
      return sign * (Math.abs(whole) + frac) * scale;
    }
    // Standard number + optional SI suffix (note: uppercase M in KiCad resistors = Megaohm, lowercase m = milli)
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(meg|[fpnuµμmrkgt])?(?:[fhvaΩ])?$/i.exec(s);
    if (!m) return NaN;
    const base = Number(m[1]);
    if (!Number.isFinite(base)) return NaN;
    if (!m[2]) return base;
    const rawSuffix = m[2];
    const key = rawSuffix === 'M' && unitHint !== 'time' ? 'M' : rawSuffix.toLowerCase();
    return base * (MULT[key] ?? 1);
  }

  const MODELS = Object.freeze({
    // --- Diodes (Shockley + Rs + optional Zener breakdown Bv) ---
    '1N4148':    { type: 'D', is: 2.52e-9, n: 1.752, rs: 0.568, cjo: 4e-12, bv: 100, ibv: 1e-4, label: 'Small-signal fast diode' },
    '1N4007':    { type: 'D', is: 7.02e-9, n: 1.77,  rs: 0.034, cjo: 15e-12, bv: 1000, ibv: 1e-4, label: '1 A rectifier diode' },
    '1N5819':    { type: 'D', is: 3.17e-5, n: 1.08,  rs: 0.045, cjo: 110e-12, bv: 40, ibv: 1e-3, label: '1 A 40 V Schottky diode' },
    'BAT54':     { type: 'D', is: 1.0e-7,  n: 1.05,  rs: 2.0,   cjo: 10e-12, bv: 30, ibv: 1e-4, label: 'Small-signal Schottky diode' },
    'BZX84C3V3': { type: 'D', is: 1.5e-14, n: 1.05,  rs: 10,    cjo: 50e-12, bv: 3.3, ibv: 5e-3, label: '3.3 V Zener diode' },
    'BZX84C5V1': { type: 'D', is: 1.5e-14, n: 1.05,  rs: 8,     cjo: 40e-12, bv: 5.1, ibv: 5e-3, label: '5.1 V Zener diode' },
    'TVS_5V':    { type: 'D', is: 1.0e-12, n: 1.2,   rs: 0.5,   cjo: 30e-12, bv: 5.6, ibv: 1e-3, label: '5 V TVS clamp diode' },
    'ESD_3V3':   { type: 'D', is: 1.0e-12, n: 1.2,   rs: 0.8,   cjo: 2e-12,  bv: 3.8, ibv: 1e-3, label: '3.3 V low-cap ESD diode' },
    'LED_RED':   { type: 'D', is: 1e-18,   n: 1.8,   rs: 8,     cjo: 20e-12, bv: 5,   ibv: 1e-4, label: 'Red LED (Vf ~1.9 V)' },
    'LED_GREEN': { type: 'D', is: 1e-20,   n: 2.0,   rs: 10,    cjo: 20e-12, bv: 5,   ibv: 1e-4, label: 'Green LED (Vf ~2.2 V)' },
    'LED_BLUE':  { type: 'D', is: 1e-24,   n: 2.4,   rs: 12,    cjo: 20e-12, bv: 5,   ibv: 1e-4, label: 'Blue LED (Vf ~3.0 V)' },
    'LED_WHITE': { type: 'D', is: 1e-24,   n: 2.4,   rs: 12,    cjo: 20e-12, bv: 5,   ibv: 1e-4, label: 'White LED (Vf ~3.1 V)' },
    'D_GENERIC': { type: 'D', is: 1e-14,   n: 1.0,   rs: 0.5,   cjo: 4e-12,  bv: 100, ibv: 1e-4, label: 'Generic silicon diode' },

    // --- BJTs (Ebers-Moll NPN / PNP) ---
    '2N2222':  { type: 'NPN', is: 1.43e-14, bf: 255, br: 6, nf: 1.0, vaf: 74,  rb: 10, rc: 1,   re: 0.5, label: 'General-purpose NPN BJT' },
    '2N3904':  { type: 'NPN', is: 6.73e-15, bf: 200, br: 5, nf: 1.0, vaf: 74,  rb: 10, rc: 1,   re: 0.5, label: 'Small-signal NPN BJT' },
    'BC547':   { type: 'NPN', is: 1.8e-14,  bf: 300, br: 6, nf: 1.0, vaf: 80,  rb: 10, rc: 1,   re: 0.5, label: 'Low-noise NPN BJT' },
    '2N3906':  { type: 'PNP', is: 1.41e-15, bf: 180, br: 4, nf: 1.0, vaf: 19,  rb: 10, rc: 1,   re: 0.5, label: 'Small-signal PNP BJT' },
    'BC557':   { type: 'PNP', is: 1.5e-14,  bf: 250, br: 5, nf: 1.0, vaf: 50,  rb: 10, rc: 1,   re: 0.5, label: 'Low-noise PNP BJT' },

    // --- MOSFETs (Level-1 Shichman-Hodges NMOS / PMOS) ---
    '2N7002':  { type: 'NMOS', vto: 2.1,  kp: 0.35, lambda: 0.015, rd: 0.8,  rs: 0.2,  cgs: 25e-12,  cgd: 5e-12,  label: '60 V 300 mA N-ch MOSFET' },
    'BSS138':  { type: 'NMOS', vto: 1.3,  kp: 0.45, lambda: 0.02,  rd: 1.2,  rs: 0.2,  cgs: 30e-12,  cgd: 6e-12,  label: '50 V logic-level N-ch MOSFET' },
    'AO3400':  { type: 'NMOS', vto: 1.05, kp: 18.0, lambda: 0.02,  rd: 0.02, rs: 0.01, cgs: 500e-12, cgd: 80e-12, label: '30 V 5.7 A low-Rds(on) NMOS' },
    'IRLZ44N': { type: 'NMOS', vto: 1.7,  kp: 28.0, lambda: 0.01,  rd: 0.015,rs: 0.01, cgs: 1700e-12,cgd: 250e-12,label: '55 V 47 A power NMOS' },
    'BSS84':   { type: 'PMOS', vto: -1.5, kp: 0.18, lambda: 0.02,  rd: 3.0,  rs: 0.5,  cgs: 35e-12,  cgd: 8e-12,  label: '-50 V small-signal PMOS' },
    'AO3401':  { type: 'PMOS', vto: -0.95,kp: 12.0, lambda: 0.02,  rd: 0.04, rs: 0.02, cgs: 600e-12, cgd: 100e-12,label: '-30 V -4 A low-Rds(on) PMOS' },

    // --- Op-Amp Macromodels (Single-pole GBWP + Rin/Rout + optional rail clamping) ---
    'IDEAL_OPAMP': { type: 'OPAMP', aol: 1e6,   gbwp: 100e6, rin: 1e9,  rout: 1,   vpos: 15, vneg: -15, label: 'Ideal op-amp (100 MHz GBWP)' },
    'LM358':       { type: 'OPAMP', aol: 1e5,   gbwp: 1.0e6, rin: 2e6,  rout: 50,  vpos: 15, vneg: 0,   label: 'Dual general-purpose op-amp (1 MHz)' },
    'TL072':       { type: 'OPAMP', aol: 2e5,   gbwp: 3.0e6, rin: 1e12, rout: 75,  vpos: 15, vneg: -15, label: 'JFET-input low-noise op-amp (3 MHz)' },
    'MCP6002':     { type: 'OPAMP', aol: 1.2e5, gbwp: 1.0e6, rin: 1e13, rout: 100, vpos: 5,  vneg: 0,   label: 'Rail-to-rail CMOS op-amp (1 MHz)' },
    'OPA2134':     { type: 'OPAMP', aol: 1e6,   gbwp: 8.0e6, rin: 1e13, rout: 40,  vpos: 15, vneg: -15, label: 'Audio FET op-amp (8 MHz)' },
    'NE5532':      { type: 'OPAMP', aol: 1e5,   gbwp: 10e6,  rin: 3e5,  rout: 30,  vpos: 15, vneg: -15, label: 'Low-noise audio op-amp (10 MHz)' },

    // --- Passive Parasitic Presets ---
    'MLCC_0402':   { type: 'CAP_PARASITIC', esl: 0.45e-9, esr: 0.02, label: '0402 MLCC parasitics' },
    'MLCC_0603':   { type: 'CAP_PARASITIC', esl: 0.65e-9, esr: 0.015, label: '0603 MLCC parasitics' },
    'MLCC_0805':   { type: 'CAP_PARASITIC', esl: 0.85e-9, esr: 0.012, label: '0805 MLCC parasitics' },
    'ELEC_RADIAL': { type: 'CAP_PARASITIC', esl: 5.0e-9,  esr: 0.15, label: 'Radial electrolytic parasitics' }
  });

  const MODEL_BY_UPPER = new Map(Object.entries(MODELS).map(([k, v]) => [k.toUpperCase(), { name: k, ...v }]));

  function resolveModel(name) {
    if (!name) return null;
    const upper = String(name).trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (MODEL_BY_UPPER.has(upper)) return MODEL_BY_UPPER.get(upper);
    // Partial prefix/substring match for real part numbers like "MMBT3904", "LM358DR", "1N4148W"
    for (const [key, entry] of MODEL_BY_UPPER) {
      if (upper.includes(key)) return entry;
    }
    if (/3904|2222|547|8050|847/i.test(upper)) return MODEL_BY_UPPER.get('2N3904');
    if (/3906|557|8550|857/i.test(upper)) return MODEL_BY_UPPER.get('2N3906');
    if (/7002|138|3400|2302|44n/i.test(upper)) return MODEL_BY_UPPER.get('2N7002');
    if (/84|3401|2301/i.test(upper)) return MODEL_BY_UPPER.get('BSS84');
    if (/5819|5817|5818|bat54|ss14|ss34|schottky/i.test(upper)) return MODEL_BY_UPPER.get('1N5819');
    if (/zener|bzx|mmbz|3v3/i.test(upper)) return MODEL_BY_UPPER.get('BZX84C3V3');
    if (/5v1/i.test(upper)) return MODEL_BY_UPPER.get('BZX84C5V1');
    if (/tvs|esd|smaj|usblc/i.test(upper)) return MODEL_BY_UPPER.get('TVS_5V');
    if (/led/i.test(upper)) return MODEL_BY_UPPER.get(/blue/i.test(upper) ? 'LED_BLUE' : /green/i.test(upper) ? 'LED_GREEN' : /white/i.test(upper) ? 'LED_WHITE' : 'LED_RED');
    return null;
  }

  function classifyKiCadSymbol(symbol) {
    const props = symbol?.properties || {};
    const ref = String(symbol?.reference || props.Reference || '').trim();
    const val = String(props.Value || '').trim();
    const lib = String(props['Library ID'] || props.lib_id || '').trim();
    const simDevice = String(props['Sim.Device'] || '').trim().toUpperCase();
    const simName = String(props['Sim.Name'] || '').trim();
    const simParams = String(props['Sim.Params'] || '').trim();
    const simPins = String(props['Sim.Pins'] || '').trim();

    if (!ref || ref.startsWith('#')) return { kind: 'POWER_OR_META', skip: true };
    const prefix = ref.replace(/\d.*$/, '').toUpperCase();

    if (simDevice === 'R' || prefix === 'R' || /:R(?:_|$)/i.test(lib)) {
      const value = parseKiCadValue(val);
      return { kind: 'R', value: Number.isFinite(value) && value > 0 ? value : 1000, defaultUsed: !(Number.isFinite(value) && value > 0), simParams, simPins };
    }
    if (simDevice === 'C' || prefix === 'C' || /:C(?:_|$)/i.test(lib)) {
      const value = parseKiCadValue(val);
      return { kind: 'C', value: Number.isFinite(value) && value > 0 ? value : 100e-9, defaultUsed: !(Number.isFinite(value) && value > 0), simParams, simPins };
    }
    if (simDevice === 'L' || prefix === 'L' || /:L(?:_|$)|Ferrite/i.test(lib)) {
      const value = parseKiCadValue(val);
      return { kind: 'L', value: Number.isFinite(value) && value > 0 ? value : 10e-6, defaultUsed: !(Number.isFinite(value) && value > 0), simParams, simPins };
    }
    if (simDevice === 'VSOURCE' || prefix === 'V' || /VSOURCE/i.test(lib)) {
      const value = parseKiCadValue(val);
      return { kind: 'V', dc: Number.isFinite(value) ? value : 0, simParams, simPins };
    }
    if (simDevice === 'ISOURCE' || prefix === 'I' || /ISOURCE/i.test(lib)) {
      const value = parseKiCadValue(val);
      return { kind: 'I', dc: Number.isFinite(value) ? value : 0, simParams, simPins };
    }
    if (simDevice === 'D' || prefix === 'D' || /:D(?:_|$)|:LED/i.test(lib)) {
      const matched = resolveModel(simName || val) || resolveModel(lib) || MODEL_BY_UPPER.get('D_GENERIC');
      return { kind: 'D', model: matched.name, modelData: matched, simParams, simPins };
    }
    if (simDevice === 'NPN' || simDevice === 'PNP' || simDevice === 'NMOS' || simDevice === 'PMOS' || prefix === 'Q' || /:Q_/i.test(lib)) {
      const matched = resolveModel(simName || val);
      if (matched && (matched.type === 'NPN' || matched.type === 'PNP')) return { kind: 'Q', model: matched.name, modelData: matched, simParams, simPins };
      if (matched && (matched.type === 'NMOS' || matched.type === 'PMOS')) return { kind: 'M', model: matched.name, modelData: matched, simParams, simPins };
      const isMos = /mos/i.test(lib) || /mos/i.test(simDevice);
      const isP = /pnp|pmos/i.test(lib + ' ' + simDevice);
      const fallback = MODEL_BY_UPPER.get(isMos ? (isP ? 'BSS84' : '2N7002') : (isP ? '2N3906' : '2N3904'));
      return { kind: isMos ? 'M' : 'Q', model: fallback.name, modelData: fallback, simParams, simPins };
    }
    if (/Amplifier_Operational|OpAmp/i.test(lib) || resolveModel(simName || val)?.type === 'OPAMP') {
      const matched = resolveModel(simName || val) || MODEL_BY_UPPER.get('IDEAL_OPAMP');
      return { kind: 'OPAMP', model: matched.name, modelData: matched, simParams, simPins };
    }
    return { kind: 'UNSUPPORTED', lib, value: val, skip: true };
  }

  function listModelsByType() {
    const grouped = { D: [], NPN: [], PNP: [], NMOS: [], PMOS: [], OPAMP: [], CAP_PARASITIC: [] };
    for (const [name, spec] of Object.entries(MODELS)) {
      if (grouped[spec.type]) grouped[spec.type].push({ name, ...spec });
    }
    return grouped;
  }

  const API = { MODELS, parseKiCadValue, resolveModel, classifyKiCadSymbol, listModelsByType };
  root.KiCadSimModels = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof globalThis === 'object' ? globalThis : this);
