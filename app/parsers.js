// 文件解析。每个解析器返回 {name, format, frames:[{z,xyz(Å),energy?,comment?}], bonds?, cell?, modes?, orb?, cube?, charge?, mult?, charges?, moe?}
const BOHR = 0.529177210903;
const Z_OF = {}; ELEMENTS.forEach((e, i) => Z_OF[e[0].toLowerCase()] = i); Z_OF.d = 1; Z_OF.t = 1;
const nums = s => (s.trim() ? s.trim().split(/[\s,]+/).map(x => parseFloat(x.replace(/[dD](?=[+-]?\d)/, 'e'))) : []);
const lines = t => t.split(/\r\n|\r|\n/);
const isNum = s => /^[+-]?(\d+\.?\d*|\.\d+)([eEdD][+-]?\d+)?$/.test(s);

function zOf(s) {
  if (/^\d+$/.test(s)) return +s;
  const m = /^[A-Za-z]+/.exec(s); if (!m) return 0;
  const two = m[0].slice(0, 2).toLowerCase(), one = m[0][0].toLowerCase();
  // C1, CA?, Fe2, "H(Iso=2)", "C-CT"
  return Z_OF[two] ?? Z_OF[one] ?? 0;
}
const frame = (z, xyz, extra) => ({ z, xyz: Float64Array.from(xyz), ...extra });

function energyOf(c) {
  let m = /(?:^|\s)(?:SCF|E|energy|Etot|TotEnergy)\s*[:=]?\s*(-?\d+\.\d+)/i.exec(c);
  if (!m) m = /^\s*(-?\d+\.\d+)\s*$/.exec(c);
  return m ? +m[1] : undefined;
}

function parseXYZ(t) {
  const L = lines(t), frames = []; let i = 0, cell;
  while (i < L.length) {
    if (!L[i].trim()) { i++; continue; }
    if (!/^\s*\d+\s*$/.test(L[i])) break;
    const n = +L[i], c = (L[i + 1] || '').trim(), z = [], p = [];
    if (i + 2 + n > L.length) throw Error(`第 ${frames.length + 1} 帧不完整：声明了 ${n} 个原子，但文件提前结束`);
    // extxyz: 按 Properties 找到坐标列
    let ce = 0, cp = 1; const pr = /Properties=(\S+)/i.exec(c);
    if (pr) { const f = pr[1].replace(/"/g, '').split(':'); let k = 0; for (let j = 0; j + 2 < f.length; j += 3) { if (/^species$/i.test(f[j])) ce = k; if (/^pos$/i.test(f[j])) cp = k; k += +f[j + 2]; } }
    for (let j = 0; j < n; j++) {
      const f = L[i + 2 + j].trim().split(/[\s,]+/), v = [0, 1, 2].map(k => parseFloat(f[cp + k]));
      if (v.some(x => !isFinite(x))) throw Error(`第 ${i + 3 + j} 行不是有效的坐标：${L[i + 2 + j].slice(0, 60)}`);
      z.push(zOf(f[ce])); p.push(...v);
    }
    const lat = /Lattice="([^"]+)"/i.exec(c); if (lat) { const v = nums(lat[1]); cell = [v.slice(0, 3), v.slice(3, 6), v.slice(6, 9)]; }
    frames.push(frame(z, p, { comment: c, energy: energyOf(c) })); i += 2 + n;
  }
  if (!frames.length) return parseLoose(t);
  return { format: 'XYZ', frames, cell };
}

// 没有表头、只有 “元素 x y z” 的文本
function parseLoose(t) {
  const z = [], p = [];
  for (const l of lines(t)) {
    const f = l.trim().split(/[\s,]+/); if (f.length < 4) continue;
    const c = f.slice(1).filter(isNum), e = zOf(f[0]);
    if (!e || c.length < 3 || !/^([A-Z][a-z]?\d*|\d+)$/.test(f[0])) continue;
    z.push(e); p.push(...c.slice(-3).map(Number));
  }
  if (!z.length) throw Error('没有找到原子坐标');
  return { format: '坐标文本', frames: [frame(z, p)] };
}

// 内坐标 → 直角坐标
function zmat(rows, vars) {
  const val = s => { if (isNum(s)) return +s; const neg = s[0] === '-', k = s.replace(/^[+-]/, '').toLowerCase(); if (!(k in vars)) throw Error(`Z 矩阵变量 ${s} 没有定义`); return neg ? -vars[k] : vars[k]; };
  const z = [], P = [], names = [];
  const ref = s => { const i = /^\d+$/.test(s) ? +s - 1 : names.indexOf(s.toLowerCase()); if (!P[i]) throw Error(`Z 矩阵引用了不存在的原子 ${s}`); return P[i]; };
  const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], R = Math.PI / 180;
  rows.forEach((f, i) => {
    let p = [0, 0, 0];
    if (i === 1) p = [0, 0, val(f[2])];
    if (i >= 2) {
      if (f[7] && f[7] !== '0') throw Error('暂不支持用两个键角定义的 Z 矩阵行');
      const a = ref(f[1]), b = ref(f[3]), r = val(f[2]), th = val(f[4]) * R;
      const ph = i === 2 ? 0 : val(f[6]) * R, bc = unit(sub(a, b));
      const c = i === 2 ? [b[0] + 1, b[1], b[2]] : ref(f[5]);
      let n = cross(sub(b, c), bc); if (Math.hypot(...n) < 1e-8) n = cross(Math.abs(bc[0]) < .9 ? [1, 0, 0] : [0, 1, 0], bc);
      n = unit(n); const m = cross(n, bc), d = [-r * Math.cos(th), r * Math.sin(th) * Math.cos(ph), r * Math.sin(th) * Math.sin(ph)];
      p = [0, 1, 2].map(k => a[k] + d[0] * bc[k] + d[1] * m[k] + d[2] * n[k]);
    }
    P.push(p); names.push(f[0].toLowerCase()); z.push(zOf(f[0]));
  });
  const keep = z.map((e, i) => e ? i : -1).filter(i => i >= 0);
  return frame(keep.map(i => z[i]), keep.flatMap(i => P[i]));
}

function parseGJF(t) {
  const L = lines(t.split(/^--link1--/im)[0]); let i = L.findIndex(l => /^\s*#/.test(l));
  if (i < 0) return parseLoose(t);
  const blocks = []; let cur = [];
  for (const l of L.slice(i)) { if (l.trim()) cur.push(l.trim()); else { if (cur.length) blocks.push(cur); cur = []; } }
  if (cur.length) blocks.push(cur);
  const bi = blocks.findIndex((b, k) => k > 0 && /^-?\d+[\s,]+\d+([\s,]+-?\d+)*$/.test(b[0]));
  if (bi < 0) throw Error('没有找到电荷和自旋多重度那一行');
  const [charge, mult] = nums(blocks[bi][0]), rows = [], vars = {}; let inVar = false;
  for (const l of blocks[bi].slice(1)) { if (/^(variables|constants):?$/i.test(l)) { inVar = true; continue; } if (inVar) rd(l); else rows.push(l.split(/[\s,]+/)); }
  function rd(l) { const m = /^(\w+)\s*[=\s]\s*(-?[\d.]+)/.exec(l); if (m) vars[m[1].toLowerCase()] = +m[2]; }
  const z = [], p = [], cell = []; const cart = rows.every(f => f.length >= 4 && f.slice(1, 4).every(isNum));
  if (cart) {
    for (const f of rows) { const v = (f.length > 4 && /^(0|-1)$/.test(f[1]) ? f.slice(2, 5) : f.slice(1, 4)).map(Number); if (/^tv$/i.test(f[0])) cell.push(v); else { z.push(zOf(f[0])); p.push(...v); } }
    return { format: 'Gaussian 输入', frames: [frame(z, p)], charge, mult, cell: cell.length === 3 ? cell : undefined };
  }
  for (const b of blocks.slice(bi + 1)) for (const l of b) rd(l);
  return { format: 'Gaussian 输入', frames: [zmat(rows, vars)], charge, mult };
}

function parseOrcaInp(t) {
  const m = /^\s*\*\s*(xyz|int|gzmt)\s+(-?\d+)\s+(\d+)\s*$([\s\S]*?)^\s*\*\s*$/im.exec(t);
  if (!m) { if (/\*\s*xyzfile/i.test(t)) throw Error('这个 ORCA 输入引用了外部 xyz 文件，请直接打开那个 xyz 文件'); throw Error('没有找到 * xyz 坐标块'); }
  if (m[1].toLowerCase() !== 'xyz') throw Error('暂不支持 ORCA 内坐标输入');
  return { ...parseLoose(m[4]), format: 'ORCA 输入', charge: +m[2], mult: +m[3] };
}

const sameXYZ = (a, b) => a && b && a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 2e-4);

function parseGaussianLog(t) {
  const L = lines(t), sets = { S: [], I: [] }; let charge, mult, modes = [], charges, last, energy, orient = 0, moe, mblock = null, wasOcc = false;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/(Standard|Input|Z-Matrix) orientation:/.test(l)) {
      const k = /Standard/.test(l) ? 'S' : 'I', z = [], p = []; i += 5;
      for (; i < L.length && !/^\s*-{5,}/.test(L[i]); i++) { const f = nums(L[i]); if (f.length < 5) break; const v = f.slice(-3); if (f[1] > 0) { z.push(f[1]); p.push(...v); } }
      const fr = frame(z, p), A = sets[k];
      if (A.length && sameXYZ(A[A.length - 1].xyz, fr.xyz)) last = null; else A.push(fr);
      for (const q of 'SI') if (sets[q].length) sets[q][sets[q].length - 1].energy ??= undefined;
    } else if (/SCF Done:/.test(l)) {
      const e = parseFloat(l.split('=')[1]);
      for (const q of 'SI') if (sets[q].length) sets[q][sets[q].length - 1].energy = e;
    } else if (/^\s*Charge =\s*-?\d+\s+Multiplicity/.test(l) && charge === undefined) { const m = /Charge =\s*(-?\d+)\s+Multiplicity =\s*(\d+)/.exec(l); charge = +m[1]; mult = +m[2]; }
    else if (/^\s*Frequencies -- /.test(l)) {
      const fq = nums(l.split('--')[1]); let ir = []; i++;
      for (; i < L.length && !/^\s*Atom\s+AN/.test(L[i]); i++) if (/IR Inten\s+--/.test(L[i])) ir = nums(L[i].split('--')[1]);
      const base = modes.length; fq.forEach((f, k) => modes.push({ freq: f, ir: ir[k], vec: [] })); i++;
      for (; i < L.length; i++) { const f = nums(L[i]); if (f.length !== 2 + 3 * fq.length || f.some(x => !isFinite(x))) break; fq.forEach((_, k) => modes[base + k].vec.push(...f.slice(2 + 3 * k, 5 + 3 * k))); }
      i--;
    } else if (/(Harmonic frequencies|Full mass-weighted force constant matrix)/.test(l)) { if (/Full mass/.test(l)) modes = []; }
    else if (/(Alpha|Beta)\s+(occ\.|virt\.) eigenvalues --/.test(l)) {
      const b = /Beta/.test(l), o = /occ\./.test(l);
      if (!b && o && !wasOcc) moe = { a: [], b: [] };
      wasOcc = true; (moe ??= { a: [], b: [] })[b ? 'b' : 'a'].push(...(l.split('--')[1].match(/-?\d+\.\d{5}/g) || []).map(e => ({ e: +e, occ: o ? 1 : 0 })));
      continue;
    } else if (/^\s*Mulliken (atomic )?charges( and spin densities)?:/.test(l)) {
      charges = []; i += 2; for (; i < L.length; i++) { const f = L[i].trim().split(/\s+/); if (f.length < 3 || !isNum(f[2])) break; charges.push(+f[2]); } i--;
    }
    wasOcc = false;
  }
  const frames = sets.S.length ? sets.S : sets.I;
  if (!frames.length) throw Error('输出文件里没有找到坐标（Standard / Input orientation）');
  return { format: 'Gaussian 输出', frames, charge, mult, modes: modes.length ? modes : undefined, charges, moe };
}

function parseOrcaOut(t) {
  const L = lines(t), frames = []; let charge, mult, charges, freqs, moe, vec, ir = {};
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^CARTESIAN COORDINATES \(ANGSTROEM\)/.test(l)) {
      const z = [], p = []; for (i += 2; i < L.length; i++) { const f = L[i].trim().split(/\s+/); if (f.length < 4) break; if (!Z_OF[f[0].toLowerCase()]) continue; z.push(zOf(f[0])); p.push(+f[1], +f[2], +f[3]); }
      const fr = frame(z, p), q = frames[frames.length - 1]; if (!q || !sameXYZ(q.xyz, fr.xyz)) frames.push(fr);
    } else if (/^FINAL SINGLE POINT ENERGY/.test(l)) { if (frames.length) frames[frames.length - 1].energy = +/-?\d+\.\d+/.exec(l)?.[0]; }
    else if (/^\s*Total Charge\s+Charge/.test(l)) charge ??= +l.trim().split(/\s+/).pop();
    else if (/^\s*Multiplicity\s+Mult/.test(l)) mult ??= +l.trim().split(/\s+/).pop();
    else if (/^MULLIKEN ATOMIC CHARGES/.test(l)) { charges = []; for (i += 2; i < L.length; i++) { const m = /^\s*\d+\s+\S+\s*:\s+(-?\d+\.\d+)/.exec(L[i]); if (!m) break; charges.push(+m[1]); } }
    else if (/^ORBITAL ENERGIES/.test(l)) {
      moe = { a: [], b: [] }; let k = 'a';
      for (i++; i < L.length; i++) { const s = L[i]; if (/SPIN DOWN/.test(s)) { k = 'b'; continue; } const f = s.trim().split(/\s+/); if ((f.length === 4 || f.length === 5) && f.slice(0, 4).every(isNum)) moe[k].push({ e: +f[2], occ: +f[1] }); else if (/^\s*\*|MULLIKEN|^\s*-{20,}\s*$/.test(s) && moe.a.length) { if (/^MULLIKEN/.test(s)) i--; break; } }
    } else if (/^VIBRATIONAL FREQUENCIES/.test(l)) { freqs = []; for (i++; i < L.length && !/^NORMAL MODES/.test(L[i]); i++) { const m = /^\s*(\d+):\s+(-?\d+\.\d+)\s+cm/.exec(L[i]); if (m) freqs[+m[1]] = +m[2]; } i--; }
    else if (/^NORMAL MODES/.test(l) && freqs) {
      vec = freqs.map(() => []); let cols = null;
      for (i++; i < L.length; i++) { const f = L[i].trim().split(/\s+/); if (f[0] && f.every(x => /^\d+$/.test(x))) cols = f.map(Number); else if (cols && f.length === cols.length + 1 && f.every(isNum)) cols.forEach((c, k) => vec[c][+f[0]] = +f[k + 1]); else if (/^IR SPECTRUM/.test(L[i]) || (cols && /^-{5,}/.test(L[i]))) break; }
      i--;
    } else if (/^IR SPECTRUM/.test(l)) {
      let c = -1; for (i++; i < L.length; i++) { const s = L[i]; if (/^\s*Mode\s/.test(s)) { const h = s.trim().split(/\s+/); c = h.indexOf('Int'); if (c < 0) c = h.findIndex(x => /T\*\*2/.test(x)); continue; } const m = /^\s*(\d+):\s+(.*)/.exec(s); if (m) ir[+m[1]] = parseFloat(m[2].trim().split(/\s+/)[c - 1]); else if (/^\s*\*|first frequency/.test(s)) break; }
    }
  }
  if (!frames.length) throw Error('输出文件里没有找到坐标');
  if (moe && !moe.b.length) moe.a.forEach(o => o.occ = o.occ > 1 ? 2 : o.occ);
  const modes = vec?.map((v, k) => ({ freq: freqs[k], ir: ir[k], vec: v })).filter(m => Math.abs(m.freq) > 1e-6 && m.vec.length);
  return { format: 'ORCA 输出', frames, charge, mult, charges, moe, modes: modes?.length ? modes : undefined };
}

function parseCube(t) {
  const L = lines(t); let i = 2, f = nums(L[2]), n = f[0]; const hasMO = n < 0, na = Math.abs(n), org = f.slice(1, 4), nval = f[4] > 1 ? f[4] : 1, dim = [], ax = [];
  for (let k = 0; k < 3; k++) { f = nums(L[3 + k]); dim.push(Math.abs(f[0])); ax.push(f.slice(1, 4)); }
  // 体素数为负表示单位是 Å；原点和原子坐标跟随同一单位
  const ang = nums(L[3])[0] < 0, s = ang ? 1 : BOHR, z = [], p = [];
  for (i = 6; i < 6 + na; i++) { f = nums(L[i]); z.push(f[0]); p.push(f[2] * s, f[3] * s, f[4] * s); }
  let nm = nval, ids = null;
  if (hasMO) { let v = nums(L[i++]); nm = v[0]; while (v.length < nm + 1) v = v.concat(nums(L[i++])); ids = v.slice(1); }
  const N = dim[0] * dim[1] * dim[2], grids = Array.from({ length: nm }, () => new Float32Array(N)); let k = 0;
  for (; i < L.length && k < N * nm; i++) { const s2 = L[i]; if (!s2) continue; const q = s2.trim().split(/\s+/); for (const x of q) if (x) { grids[k % nm][(k / nm) | 0] = parseFloat(x.replace(/[dD]/, 'e')); k++; } }
  if (k < N * nm) throw Error(`cube 数据不完整：应有 ${N * nm} 个值，只读到 ${k} 个`);
  const u = v => v.map(x => x * s);
  return { format: 'Cube', frames: [frame(z, p)], cube: { dim, org: u(org), ax: ax.map(u), grids, labels: grids.map((_, j) => ids ? `轨道 ${ids[j]}` : (L[0].trim() || L[1].trim() || '体数据').slice(0, 40)) } };
}

// ---------- 基组与轨道 ----------
const dfact = n => { let r = 1; for (; n > 1; n -= 2) r *= n; return r; };
const fact = n => { let r = 1; for (; n > 1; n--) r *= n; return r; };
const binom = (n, k) => (k < 0 || k > n) ? 0 : fact(n) / fact(k) / fact(n - k);
// 归一化的实球谐函数，写成直角单项式 [i,j,k,系数]
function solid(l, m) {
  const a = Math.abs(m), vm = m < 0 ? .5 : 0, out = {};
  const N = Math.sqrt(2 * fact(l + a) * fact(l - a) / (m === 0 ? 2 : 1)) / (2 ** a * fact(l)) * Math.sqrt((2 * l + 1) / (4 * Math.PI));
  for (let t = 0; t <= (l - a) >> 1; t++) for (let u = 0; u <= t; u++) for (let v = vm; v <= Math.floor(a / 2 - vm) + vm; v++) {
    const c = ((t + v - vm) % 2 ? -1 : 1) * .25 ** t * binom(l, t) * binom(l - t, a + t) * binom(t, u) * binom(a, 2 * v), y = 2 * (u + v), x = 2 * t + a - y, k = [x, y, l - 2 * t - a].join();
    out[k] = (out[k] || 0) + c * N;
  }
  return Object.entries(out).map(([k, c]) => [...k.split(',').map(Number), c]);
}
const cartMono = (i, j, k) => { const l = i + j + k; return [[i, j, k, Math.sqrt(dfact(2 * l + 1) / (4 * Math.PI * dfact(2 * i - 1) * dfact(2 * j - 1) * dfact(2 * k - 1)))]]; };
const cnt = s => [...'xyz'].map(c => s.split(c).length - 1);
const CART = { 0: [''], 1: ['x', 'y', 'z'], 2: ['xx', 'yy', 'zz', 'xy', 'xz', 'yz'], 3: ['xxx', 'yyy', 'zzz', 'xyy', 'xxy', 'xxz', 'xzz', 'yzz', 'yyz', 'xyz'], 4: ['xxxx', 'yyyy', 'zzzz', 'xxxy', 'xxxz', 'yyyx', 'yyyz', 'zzzx', 'zzzy', 'xxyy', 'xxzz', 'yyzz', 'xxyz', 'yyxz', 'zzxy'] };
const G09_G = ['zzzz', 'yzzz', 'yyzz', 'yyyz', 'yyyy', 'xzzz', 'xyzz', 'xyyz', 'xyyy', 'xxzz', 'xxyz', 'xxyy', 'xxxz', 'xxxy', 'xxxx'];
function comps(l, pure, prog) {
  if (l <= 1 || !pure) {
    let o = CART[l];
    if (prog === 'fchk' && l === 4) o = G09_G;
    if (l >= 5) { o = []; for (let i = 0; i <= l; i++) for (let j = 0; j <= l - i; j++) o.push('x'.repeat(i) + 'y'.repeat(j) + 'z'.repeat(l - i - j)); if (prog !== 'fchk') throw Error('不支持 molden 里的直角 h 函数'); }
    return o.map(s => cartMono(...cnt(s)));
  }
  const o = [solid(l, 0)]; for (let m = 1; m <= l; m++) o.push(solid(l, m), solid(l, -m));
  return o;
}
// 径向归一化：返回对原始 r^l exp(-a r²) 的系数
const gint = (l, p) => { let r = Math.sqrt(Math.PI) / 2; for (let k = 1; k <= l + 1; k++) r *= k - .5; return r / 1 / p ** (l + 1.5); }; // ∫r^(2l+2)e^(-pr²)dr = Γ(l+3/2)/(2p^(l+3/2))
function contract(l, ex, co, raw, scale) {
  const c = ex.map((a, i) => raw ? co[i] : co[i] / Math.sqrt(gint(l, 2 * a)));
  if (scale) return c.map(x => x * scale);
  let s = 0; for (let i = 0; i < ex.length; i++) for (let j = 0; j < ex.length; j++) s += c[i] * c[j] * gint(l, ex[i] + ex[j]);
  return s > 0 ? c.map(x => x / Math.sqrt(s)) : c;
}

// 抽取若干条轨道，用解析重叠积分检查 |<ψ|ψ> - 1| 的最大值
function normError(shells, mos) {
  const n = shells.reduce((a, s) => a + s.comps.length, 0), pick = mos.filter((_, i) => i % Math.max(1, Math.floor(mos.length / 24)) === 0).map(m => m.c), out = pick.map(() => 0), off = []; let o = 0; for (const s of shells) { off.push(o); o += s.comps.length; }
  const T = (la, lb, a, b, d) => { // 一维重叠表，去掉高斯前因子；d = B-A
    const p = a + b, PA = b * d / p, PB = -a * d / p, S = Array.from({ length: la + 1 }, () => new Float64Array(lb + 1)); S[0][0] = Math.sqrt(Math.PI / p);
    for (let i = 0; i <= la; i++) for (let j = 0; j <= lb; j++) { if (i + j === 0) continue; S[i][j] = i > 0 ? PA * S[i - 1][j] + ((i > 1 ? (i - 1) * S[i - 2][j] : 0) + (j > 0 ? j * S[i - 1][j - 1] : 0)) / (2 * p) : PB * S[0][j - 1] + (j > 1 ? (j - 1) * S[0][j - 2] : 0) / (2 * p); }
    return S;
  };
  for (let A = 0; A < shells.length; A++) for (let B = A; B < shells.length; B++) {
    const s = shells[A], t = shells[B], d = [0, 1, 2].map(k => t.c[k] - s.c[k]), r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, M = s.comps.map(() => new Float64Array(t.comps.length));
    let any = false;
    s.ex.forEach((a, i) => t.ex.forEach((b, j) => { const e = a * b / (a + b) * r2; if (e > 30) return; any = true; const w = s.co[i] * t.co[j] * Math.exp(-e), X = d.map(q => T(s.l, t.l, a, b, q)); s.comps.forEach((c, u) => t.comps.forEach((g, v) => { let z = 0; for (const q of c) for (const h of g) z += q[3] * h[3] * X[0][q[0]][h[0]] * X[1][q[1]][h[1]] * X[2][q[2]][h[2]]; M[u][v] += w * z; })); }));
    if (any) pick.forEach((c, k) => { let z = 0; M.forEach((row, u) => row.forEach((x, v) => z += x * (c[off[A] + u] || 0) * (c[off[B] + v] || 0))); out[k] += A === B ? z : 2 * z; });
  }
  return Math.max(...out.map(x => Math.abs(x - 1)));
}

function parseMolden(t) {
  const L = lines(t), pure = { 2: false, 3: false, 4: false, 5: true, 6: true }, z = [], p = [], centers = [], raw = [], mos = [], fz = [], fxyz = [], modes = []; let sec = '', unit = 1, cur, mo = null, fr = [], ints = [], prog = '', frames = [], vib = -1, title = '', geoTxt = [], inTitle = false, sto = false;
  const orca = /orca/i.test(t.slice(0, 2000)), geoXYZ = [];
  for (let i = 0; i < L.length; i++) {
    const l = L[i].trim(), h = /^\[([^\]]+)\]\s*(.*)/.exec(l);
    if (h) {
      sec = h[1].trim().toUpperCase(); const rest = h[2];
      if (sec === 'ATOMS') unit = /angs/i.test(rest) ? 1 : BOHR;
      if (/^5D(7F)?$/.test(sec)) pure[2] = pure[3] = true; if (sec === '5D10F') { pure[2] = true; pure[3] = false; } if (sec === '7F') pure[3] = true; if (sec === '9G') pure[4] = true;
      if (sec === '6D7F') { pure[2] = false; pure[3] = true; }
      if (sec === 'STO') sto = true; continue;
    }
    if (!l) { if (sec === 'GTO') cur = null; continue; }
    if (sec === 'ATOMS') { const f = l.split(/\s+/); z.push(+f[2] || zOf(f[0])); const q = f.slice(3, 6).map(x => +x * unit); p.push(...q); centers[+f[1]] = q; }
    else if (sec === 'GTO') {
      const f = l.split(/\s+/);
      if (/^\d+$/.test(f[0]) && (f.length === 1 || /^\d+$/.test(f[1])) && !cur?.want) { cur = { at: +f[0] }; continue; }
      if (/^[a-zA-Z]+$/.test(f[0])) { const type = f[0].toLowerCase(), n = +f[1]; const ex = [], c1 = [], c2 = []; for (let k = 0; k < n; k++) { const v = nums(L[++i]); ex.push(v[0]); c1.push(v[1]); c2.push(v[2]); } raw.push({ at: cur.at, type, ex, c1, c2 }); }
    } else if (sec === 'MO') {
      const m = /^(\w+)\s*=\s*(.*)$/.exec(l);
      if (m) { if (!mo || mo.started) { mo = { c: [], e: 0, occ: 0, spin: 'a', started: false }; mos.push(mo); } const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'ene') mo.e = parseFloat(v.replace(/[dD]/, 'e')); if (k === 'occup') mo.occ = parseFloat(v.replace(/[dD]/, 'e')); if (k === 'spin') mo.spin = /b/i.test(v[0]) ? 'b' : 'a'; if (k === 'sym') mo.sym = v; }
      else if (mo) { mo.started = true; const f = l.split(/\s+/); mo.c[+f[0] - 1] = parseFloat(f[1].replace(/[dD]/, 'e')); }
    } else if (sec === 'FREQ') fr.push(+l); else if (sec === 'INT') ints.push(nums(l)[0]);
    else if (sec === 'FR-COORD') { const f = l.split(/\s+/); fz.push(zOf(f[0])); fxyz.push(...f.slice(1, 4).map(x => +x * BOHR)); }
    else if (sec === 'FR-NORM-COORD') { if (/^vibration/i.test(l)) modes.push({ vec: [] }); else modes[modes.length - 1].vec.push(...nums(l)); }
    else if (sec === 'GEOMETRIES XYZ' || (sec === 'GEOMETRIES (XYZ)') || /^GEOMETRIES/.test(sec)) geoXYZ.push(L[i]);
  }
  if (geoXYZ.length && !z.length) frames = parseXYZ(geoXYZ.join('\n')).frames;
  else if (z.length) frames = [frame(z, p)]; else if (fz.length) frames = [frame(fz, fxyz)];
  if (!frames.length) throw Error('molden 文件里没有原子坐标');
  modes.forEach((m, k) => { m.freq = fr[k]; m.ir = ints[k]; });
  const res = { format: 'Molden', frames, modes: modes.length ? modes.filter(m => Math.abs(m.freq) > 1e-6) : undefined };
  if (sto && mos.length) res.warn = '这个 molden 使用 Slater 基组（[STO]），暂时不能画轨道';
  if (raw.length && mos.length) {
    const build = v => {
      const shells = [];
      for (const s of raw) {
        const add = (l, co) => {
          const cs = comps(l, pure[l], 'molden').map(c => c.map(q => [...q]));
          if (v.sign && pure[l] && l >= 3) cs.forEach((c, k) => { const m = (k + 1) >> 1; if (m === 3 || m === 4) c.forEach(q => q[3] *= -1); });
          if (v.cart && !pure[l] && l >= 2) cs.forEach(c => { const [i, j, k] = c[0], d = dfact(2 * i - 1) * dfact(2 * j - 1) * dfact(2 * k - 1); c[0][3] *= Math.sqrt(v.cart === 'cfour' ? d : d / dfact(2 * l - 1)); });
          shells.push({ c: centers[s.at].map(x => x / BOHR), l, ex: s.ex, co: contract(l, s.ex, co, v.raw, v.keep && Math.sqrt(dfact(2 * l - 1))), comps: cs });
        };
        if (s.type === 'sp') { add(0, s.c1); add(1, s.c2); } else { const l = 'spdfghi'.indexOf(s.type); if (l < 0) throw Error('未知的壳层类型 ' + s.type); add(l, s.c1); }
      }
      return shells;
    };
    // 各程序写 molden 时归一化约定不同；逐个尝试，取能让轨道归一的那个
    const V = [{ n: '标准' }, { n: 'ORCA', raw: 1, sign: 1 }, { n: 'Psi4 早期版本', raw: 1 }, { n: 'Psi4 直角基组', cart: 'psi4' }, { n: 'CFOUR', cart: 'cfour' }, { n: 'Turbomole', keep: 1 }];
    if (orca) V.unshift(V.splice(1, 1)[0]);
    let shells = build(V[0]);
    if (shells.length <= 400) {
      let best = Infinity;
      for (const v of V) { const sh = v === V[0] ? shells : build(v), e = normError(sh, mos); if (e < best - 1e-6) { best = e; shells = sh; res.convention = v.n; } if (e < 2e-3) break; }
      if (best > .02) res.warn = `轨道没有归一（偏差 ${best.toFixed(2)}），可能是写出程序的约定不同，轨道形状仅供参考`;
    }
    finishOrb(res, shells, mos);
  }
  return res;
}
function finishOrb(res, shells, mos) {
  const n = shells.reduce((a, s) => a + s.comps.length, 0);
  for (const m of mos) { if (m.c.length > n) throw Error(`轨道系数 (${m.c.length}) 比基函数 (${n}) 多，文件的基组部分可能不完整`); const c = new Float64Array(n); for (let i = 0; i < m.c.length; i++) c[i] = m.c[i] || 0; m.c = c; delete m.started; }
  res.orb = { shells, mos, nbf: n };
}

function parseFchk(t) {
  const L = lines(t), D = {};
  for (let i = 2; i < L.length; i++) {
    const l = L[i], key = l.slice(0, 40).trim(), type = l[43]; if (!key || !/[IRCLH]/.test(type || '')) continue;
    if (l.slice(47, 49) === 'N=') { const n = parseInt(l.slice(49)), v = []; if (type === 'I' || type === 'R') { while (v.length < n && i + 1 < L.length) { const q = nums(L[++i]); for (const x of q) v.push(x); } } D[key] = v; } else D[key] = parseFloat(l.slice(44));
  }
  const z = D['Atomic numbers'], xyz = D['Current cartesian coordinates']; if (!z || !xyz) throw Error('fchk 缺少原子坐标');
  const res = { format: 'Gaussian fchk', frames: [frame(z, xyz.map(x => x * BOHR), { energy: D['Total Energy'] })], charge: D.Charge, mult: D.Multiplicity, charges: D['Mulliken Charges'] };
  const nm = D['Number of Normal Modes'], ve = D['Vib-E2'], vm = D['Vib-Modes']; if (nm && ve && vm) res.modes = Array.from({ length: nm }, (_, k) => ({ freq: ve[k], ir: ve[3 * nm + k], vec: vm.slice(3 * z.length * k, 3 * z.length * (k + 1)) }));
  const st = D['Shell types'], C = D['Alpha MO coefficients']; if (!st || !C) return res;
  const np = D['Number of primitives per shell'], sc = D['Coordinates of each shell'], map = D['Shell to atom map'], pe = D['Primitive exponents'], cc = D['Contraction coefficients'], sp = D['P(S=P) Contraction coefficients'], shells = []; let q = 0;
  st.forEach((ty, i) => {
    const c = sc ? sc.slice(3 * i, 3 * i + 3) : xyz.slice(3 * map[i] - 3, 3 * map[i]), ex = pe.slice(q, q + np[i]), c1 = cc.slice(q, q + np[i]), add = (l, co) => shells.push({ c, l, ex, co: contract(l, ex, co), comps: comps(l, ty < -1, 'fchk') });
    if (ty === -1) { add(0, c1); add(1, sp.slice(q, q + np[i])); } else add(Math.abs(ty), c1); q += np[i];
  });
  const nb = D['Number of basis functions'], na = D['Number of alpha electrons'], nbe = D['Number of beta electrons'], mos = [];
  const push = (E, Co, n, spin, occ) => E.forEach((e, k) => mos.push({ e, occ: occ(k), spin, c: Co.slice(k * nb, (k + 1) * nb) })), B = D['Beta MO coefficients'];
  if (B) { push(D['Alpha Orbital Energies'], C, na, 'a', k => +(k < na)); push(D['Beta Orbital Energies'], B, nbe, 'b', k => +(k < nbe)); } else push(D['Alpha Orbital Energies'], C, na, 'a', k => (k < na) + (k < nbe));
  finishOrb(res, shells, mos); return res;
}

function parseTurbomole(t) {
  const m = /\$coord([^\n]*)\n([\s\S]*?)(?=\$)/.exec(t); if (!m) throw Error('没有找到 $coord'); const s = /angs/i.test(m[1]) ? 1 : BOHR, z = [], p = [];
  for (const l of lines(m[2])) { const f = l.trim().split(/\s+/); if (f.length >= 4) { z.push(zOf(f[3])); p.push(+f[0] * s, +f[1] * s, +f[2] * s); } }
  return { format: 'Turbomole', frames: [frame(z, p)] };
}

function parseMol2(t) {
  const L = lines(t), z = [], p = [], id = {}, bonds = []; let sec = '', mol = 0;
  for (const l of L) {
    if (l[0] === '@') { sec = l.trim(); if (sec === '@<TRIPOS>MOLECULE' && ++mol > 1) break; continue; } const f = l.trim().split(/\s+/);
    if (sec === '@<TRIPOS>ATOM' && f.length >= 6) { id[f[0]] = z.length; z.push(zOf(f[5].split('.')[0]) || zOf(f[1])); p.push(+f[2], +f[3], +f[4]); }
    else if (sec === '@<TRIPOS>BOND' && f.length >= 4 && f[3] !== 'nc') bonds.push([id[f[1]], id[f[2]], { 2: 2, 3: 3, ar: 1.5 }[f[3]] || 1]);
  }
  if (!z.length) throw Error('没有找到原子坐标'); return { format: 'MOL2', frames: [frame(z, p)], bonds: bonds.length ? bonds : undefined };
}
// 从 CIF 文本取对称操作（新旧两种字段名），转成直角坐标的列优先 4×4 矩阵
function cifSym(t, cell) {
  const L = lines(t), k = L.findIndex(l => /^\s*_(symmetry_equiv_pos_as_xyz|space_group_symop[_.]operation_xyz)/.test(l)); if (k < 0) return;
  const ops = [], inl = /_xyz\s+(\S.*)/.exec(L[k]); if (inl) ops.push(inl[1]); else for (let i = k + 1; i < L.length; i++) { const l = L[i].trim(); if (!l || l[0] === '#' || (l[0] === '_' && !ops.length)) continue; if (l[0] === '_' || /^(loop_|data_)/.test(l)) break; const m = /[-+xyzXYZ\d./ ]*[xyz][-+xyzXYZ\d./ ]*,[^,]+,[^,'"]+/i.exec(l.replace(/^\d+\s+/, '')); if (!m) break; ops.push(m[0]); }
  const [a, b, c] = cell, det = a[0] * b[1] * c[2], inv = [[1 / a[0], -b[0] / (a[0] * b[1]), (b[0] * c[1] - c[0] * b[1]) / det], [0, 1 / b[1], -c[1] / (b[1] * c[2])], [0, 0, 1 / c[2]]], M = [0, 1, 2].map(i => [a[i], b[i], c[i]]), mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return ops.map(o => { const W = [], w = []; for (const e of o.toLowerCase().replace(/['"\s]/g, '').split(',')) { const r = [0, 0, 0]; let s = 0; for (const [, sg, n, d, v] of e.matchAll(/([+-]?)(?:(\d*\.?\d+)(?:\/(\d+))?|([xyz]))/g)) { const g = sg === '-' ? -1 : 1; if (v) r['xyz'.indexOf(v)] += g; else s += g * n / (d || 1); } W.push(r); w.push(s); } const R = mul(mul(M, W), inv), T = M.map(r => r[0] * w[0] + r[1] * w[1] + r[2] * w[2]); return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, ...T, 1]; });
}

// ---------- 交给 3Dmol.js 解析的格式 ----------
function via3Dmol(t, fmt, label) {
  const P = globalThis.$3Dmol?.Parsers?.[fmt]; if (!P) throw Error('3Dmol.js 没有加载成功，暂时打不开这种格式');
  const r = P(t, { keepH: true, multimodel: true, frames: false, doAssembly: false, assignBonds: false, altLoc: 'A' }), md = r.modelData || [], frames = []; let bonds, cell, sym;
  for (const at of r) { if (!at.length) continue; const z = [], p = []; at.forEach(a => { z.push(zOf(a.elem || '')); p.push(a.x, a.y, a.z); }); frames.push(frame(z, p, { comment: md[frames.length]?.title })); }
  if (!frames.length) throw Error('没有找到原子坐标');
  if (fmt === 'sdf') { bonds = []; const at = r.find(a => a.length); at.forEach((a, i) => (a.bonds || []).forEach((j, k) => { if (j > i) bonds.push([i, j, a.bondOrder?.[k] === 4 ? 1.5 : (a.bondOrder?.[k] || 1)]); })); if (!bonds.length || frames.length > 1) bonds = undefined; }
  const c = md[0]?.cryst, M = md[0]?.matrix?.elements || md[0]?.matrix; 
  if (c) { const R = Math.PI / 180, ca = Math.cos(c.alpha * R), cb = Math.cos(c.beta * R), cg = Math.cos(c.gamma * R), sg = Math.sin(c.gamma * R), cx = c.c * cb, cy = c.c * (ca - cb * cg) / sg; cell = [[c.a, 0, 0], [c.b * cg, c.b * sg, 0], [cx, cy, Math.sqrt(Math.max(0, c.c ** 2 - cx * cx - cy * cy))]]; if (Math.abs(c.a * c.b * c.c) <= 1.01) cell = undefined; }
  else if (M && M.length === 9) cell = [0, 1, 2].map(k => [M[3 * k], M[3 * k + 1], M[3 * k + 2]]);
  if (fmt === 'pdb') cell = undefined; if (fmt === 'cif' && cell) sym = cifSym(t, cell);
  return { format: label, frames, bonds, cell, sym };
}

function detect(name, t) {
  const h = t.slice(0, 20000), ext = (/\.([^.]+)$/.exec(name.replace(/\.txt$/i, '')) || [])[1]?.toLowerCase() || '';
  if (/^\s*\[Molden Format\]/im.test(h)) return 'molden';
  if (/Entering Gaussian System|Gaussian, Inc\./.test(h)) return 'glog';
  if (/O\s+R\s+C\s+A\s*\*|\* O   R   C   A \*|Program Version \d+\.\d+/.test(h)) return 'orca';
  if (/^(Number of atoms|Atomic numbers)\s+I/m.test(h)) return 'fchk';
  const by = { xyz: 'xyz', extxyz: 'xyz', trj: 'xyz', allxyz: 'xyz', gjf: 'gjf', com: 'gjf', inp: 'orcainp', cube: 'cube', cub: 'cube', fchk: 'fchk', fch: 'fchk', molden: 'molden', pdb: 'pdb', ent: 'pdb', mol: 'sdf', sdf: 'sdf', mol2: 'mol2', cif: 'cif', mmcif: 'cif', mcif: 'cif', poscar: 'vasp', contcar: 'vasp', vasp: 'vasp', coord: 'tm' }[ext];
  if (by) return by;
  if (/^(POSCAR|CONTCAR)/i.test(name)) return 'vasp';
  if (/^\$coord/m.test(h)) return 'tm';
  if (/^\s*\d+\s*(\r?\n)/.test(h)) return 'xyz';
  if (/^\s*#[pntPNT]?\s/m.test(h) && /^\s*-?\d+[ ,]+\d+\s*$/m.test(h)) return 'gjf';
  if (/^\s*\*\s*xyz/im.test(h)) return 'orcainp'; if (/^data_/m.test(h)) return 'cif'; if (/^(ATOM  |HETATM)/m.test(h)) return 'pdb'; if (/V[23]000/.test(h)) return 'sdf'; if (/@<TRIPOS>/.test(h)) return 'mol2';
  return 'loose';
}

function parseFile(name, t) {
  t = t.replace(/^\uFEFF/, '');
  if (/\.gbw$/i.test(name)) throw Error('gbw 是 ORCA 的二进制文件。请先运行 orca_2mkl 文件名 -molden，再打开生成的 .molden.input');
  if (/\.chk$/i.test(name)) throw Error('chk 是 Gaussian 的二进制文件。请先运行 formchk 文件.chk，再打开生成的 .fchk');
  if (t.slice(0, 4000).includes('\0')) throw Error('这是二进制文件，无法识别');
  const k = detect(name, t), F = { xyz: parseXYZ, gjf: parseGJF, glog: parseGaussianLog, orca: parseOrcaOut, orcainp: parseOrcaInp, cube: parseCube, fchk: parseFchk, molden: parseMolden, tm: parseTurbomole, loose: parseLoose, pdb: t => via3Dmol(t, 'pdb', 'PDB'), sdf: t => via3Dmol(t.replace(/v([23]000)/g, 'V$1'), 'sdf', 'MOL/SDF'), mol2: parseMol2, cif: t => via3Dmol(t, 'cif', 'CIF'), vasp: t => via3Dmol(t, 'vasp', 'POSCAR') };
  const r = F[k](t); r.name = name;
  for (const f of r.frames) if (f.xyz.some(x => !isFinite(x))) throw Error('坐标里有无法识别的数字');
  r.modes = r.modes?.filter(m => m.vec.length === r.frames[r.frames.length - 1].xyz.length); if (!r.modes?.length) delete r.modes;
  return r;
}
