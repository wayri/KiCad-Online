const test = require('node:test');
const assert = require('node:assert/strict');
const orcad = require('../orcad-allegro-importer.js');

function capturePage(t) {
  const buf = Buffer.alloc(800);
  const library = Buffer.alloc(160);
  const saved = globalThis.KiCadAltiumImporter;
  t.after(() => { globalThis.KiCadAltiumImporter = saved; });
  globalThis.KiCadAltiumImporter = {
    readCFB: () => ({streams: new Map([['Views/A/Pages/First', buf], ['Library', library]])})
  };
  function mark(i, type) {
    buf[i - 3] = type;
    buf.writeUInt32BE(0xffe45c39, i);
  }
  function str(i, s) {
    buf.writeUInt16LE(s.length, i);
    buf.write(s, i + 2);
    return i + s.length + 3;
  }
  function wire(i, type, x, y) {
    mark(i, type);
    buf.writeUInt32LE(123, i + 12);
    [x, y, x, y + 30].forEach((v, j) => buf.writeInt32LE(v, i + 20 + 4 * j));
  }
  return {buf, library, mark, str, wire, read: () => orcad.convertDsn(Buffer.from([0]), 'demo.DSN')};
}

test('Capture reads property-prefixed parts and keeps unannotated references', t => {
  const {buf, mark, str, wire, read} = capturePage(t);
  mark(80, 0);
  buf.writeUInt32LE(39, 84);
  buf.write('1 9 Reference 128 0  0  ', 100);
  const base = str(80 + 16 + 39, 'RESISTOR.Normal');
  [100, 120, 130, 150].forEach((v, i) => buf.writeInt16LE(v, base + 4 + 2 * i));
  mark(200, 0x27);
  str(224, 'R?');
  wire(300, 0x14, 120, 100);
  const doc = read();
  assert.equal(doc.stats.symbols, 1);
  assert.match(doc.content, /reference "R\?"/);
  // LAUNCHXL-CC1310 placements also occur with hierarchy and bus tags.
  for (const tag of [0x0c, 0x15, 0x27]) {
    mark(80, tag);
    const page = read();
    assert.equal(page.stats.symbols, 1);
    assert.equal(page.stats.wires, 1);
    assert.match(page.content, /RESISTOR/);
  }
  buf.writeUInt32LE(0xffffffff, 84);
  assert.equal(read().stats.symbols, 0);
});

test('Capture anchors power to a unique scalar endpoint and names its hidden pin', t => {
  const {buf, mark, str, wire, read} = capturePage(t);
  buf.writeUInt32LE(123, str(70, 'VBAT'));
  wire(130, 0x14, 110, 100);
  wire(200, 0x15, 115, 100);
  mark(300, 0x25);
  const base = str(316, 'VCC_ARROW');
  [80, 100, 100, 123, 100, 90].forEach((v, i) => buf.writeInt16LE(v, base + 4 + 2 * i));
  const doc = read();
  assert.match(doc.content, /lib_id "power:VBAT"\) \(at 27.94 25.4 0\)/);
  assert.match(doc.content, /pin power_in .*hide \(name "VBAT"/);
  assert.equal(doc.stats.labels, 0);
  wire(200, 0x14, 115, 100);
  assert.doesNotMatch(read().content, /lib_id "power:VBAT"/);
});

test('Capture resolves indexed component values and rejects broken Library tables', t => {
  const {buf, library, mark, str, read} = capturePage(t);
  library.writeUInt32LE(4, 16);
  let offset = 23;
  for (const text of ['TitleBlock0', 'Page Count', '56K']) {
    library.writeUInt16LE(text.length, offset);
    library.write(text, offset + 2);
    offset += text.length + 3;
  }
  mark(80, 0);
  str(96, 'R.Normal');
  mark(180, 0x27);
  buf[202] = 0x18;
  buf.writeUInt16LE(3, str(203, 'R-SENSE'));
  const doc = read();
  assert.match(doc.content, /reference "R-SENSE"/);
  assert.match(doc.content, /property "Value" "56K"/);
  library.writeUInt32LE(5, 16);
  assert.doesNotMatch(read().content, /"56K"/);
});
