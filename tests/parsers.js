// Parser checks in plain Node, no browser needed
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = ['i18n', 'elements', 'samples', 'parsers'].map(f => fs.readFileSync(path.join(__dirname, '../app', f + '.js'), 'utf8')).join('\n');
const { parseFile, SAMPLES } = new Function('navigator', 'localStorage', src + '\nreturn { parseFile, SAMPLES };')({ language: 'en' }, { getItem: () => null });
const last = r => r.frames.at(-1), near = (a, b) => assert(Math.abs(a - b) < 1e-3, `${a} != ${b}`);
const T = {
  'xyz with two frames': () => { const r = parseFile('a.xyz', '2\n\nO 0 0 0\nH 0 0 1\n2\n\nO 0 0 0\nH 0 0 1.1\n'); assert.equal(r.frames.length, 2); near(last(r).xyz[5], 1.1); },
  'gaussian input': () => { const r = parseFile('a.gjf', '# hf/sto-3g\n\nwater\n\n0 1\nO 0 0 0\nH 0.76 0.59 0\nH -0.76 0.59 0\n\n'); assert.deepEqual([...last(r).z], [8, 1, 1]); assert.equal(r.charge, 0); },
  'orca input': () => { const r = parseFile('a.inp', '! B3LYP\n* xyz 0 1\nO 0 0 0\nH 0.76 0.59 0\nH -0.76 0.59 0\n*\n'); assert.equal(last(r).z.length, 3); },
  'turbomole coord in bohr': () => { const r = parseFile('coord', '$coord\n 0 0 0 o\n 0 0 1.889726 h\n$end\n'); near(last(r).xyz[5], 1); },
  'molden sample with orbitals': () => { const r = parseFile(SAMPLES[0].name, SAMPLES[0].text); assert.equal(last(r).z.length, 24); assert(r.orb.mos.some(m => m.occ > 0) && r.orb.mos.some(m => m.occ === 0)); },
  'molden sample with vibrations': () => { assert(parseFile(SAMPLES[1].name, SAMPLES[1].text).modes.length > 0); },
  'text without atoms is refused': () => { assert.throws(() => parseFile('a.txt', 'hello world')); },
};
let bad = 0; for (const [n, f] of Object.entries(T)) try { f(); console.log('ok  ', n); } catch (e) { bad++; console.log('FAIL', n, e.message); } process.exit(bad ? 1 : 0);
