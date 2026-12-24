// 三维渲染：分子模型、等值面、相机、标注层、出图
const DEFAULT_STYLE = {
  mode: 'ball', atom: .28, bond: .12, mat: 'real', gloss: .55, light: 1, shadow: true, outline: 0, fog: 0, persp: true,
  palette: 'jmol', elColor: {}, elRad: {}, bondColor: 'atom', bondHex: '#8a8a8a', bg: 'auto', bgHex: '#ffffff', hyd: 'all', order: false, noFeFe: true, tol: 1.2, hbond: false, cell: true, pack: 'asym',
  label: 'none', labelNoCH: false, labelSize: 15, labelHex: '#15140f', axes: false,
  iso: .03, pos: '#2f6fde', neg: '#e0482f', orbStyle: 'glass', orbOp: .62, grid: 'mid', orbSwap: false
};
const PRESETS = {
  球棍: { mode: 'ball', atom: .28, bond: .12, mat: 'real', gloss: .55, shadow: true, outline: 0, bondColor: 'atom' },
  棍状: { mode: 'stick', atom: .28, bond: .16, mat: 'real', gloss: .5, shadow: true, outline: 0, bondColor: 'atom' },
  空间填充: { mode: 'space', atom: 1, bond: .12, mat: 'real', gloss: .45, shadow: true, outline: 0 },
  线框: { mode: 'stick', atom: .2, bond: .045, mat: 'flat', shadow: false, outline: 0, bondColor: 'atom' },
  论文描边: { mode: 'ball', atom: .26, bond: .09, mat: 'matte', gloss: .2, shadow: false, outline: .035, bondColor: 'one', bondHex: '#d9d9d9' },
  卡通: { mode: 'ball', atom: .32, bond: .13, mat: 'toon', shadow: false, outline: .045, bondColor: 'atom' }
};
const SOFT = { H: '#f4f4f0', C: '#4a4a4a', N: '#4a78d6', O: '#e0533f', F: '#7cc36a', P: '#ef9b3a', S: '#edc531', Cl: '#5fb85a', Br: '#a5553a', I: '#7f4aa5', B: '#eab0a5', Si: '#d8bd94', Fe: '#d9793a', Cu: '#c98147', Zn: '#8487b5' };

function bondList(z, p, tol, guess) {
  const n = z.length, R = i => ELEMENTS[z[i]]?.[1] || 1.5, out = []; let mx = 0; for (let i = 0; i < n; i++) mx = Math.max(mx, R(i));
  const s = Math.max(1, 2 * mx * tol), H = new Map(), key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791, C = i => [0, 1, 2].map(k => Math.floor(p[3 * i + k] / s));
  for (let i = 0; i < n; i++) { const k = key(...C(i)); (H.get(k) || H.set(k, []).get(k)).push(i); }
  const seen = new Set();
  for (let i = 0; i < n; i++) { const c = C(i), ks = new Set(); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) ks.add(key(c[0] + a, c[1] + b, c[2] + d));
    for (const k of ks) for (const j of H.get(k) || []) if (j > i) { const d = Math.hypot(p[3 * i] - p[3 * j], p[3 * i + 1] - p[3 * j + 1], p[3 * i + 2] - p[3 * j + 2]); if (d < .4 || d > tol * (R(i) + R(j)) || (z[i] === 1 && z[j] === 1 && d > 1)) continue; out.push([i, j, 1, d]); } }
  if (guess) guessOrders(z, out);
  return out;
}
const ORD = { // 键长阈值 Å：[三键, 双键, 芳香]
  '6-6': [1.25, 1.37, 1.435], '6-7': [1.2, 1.3, 1.385], '6-8': [1.15, 1.27, 0], '7-7': [1.14, 1.27, 1.37], '7-8': [1.1, 1.26, 0], '6-16': [0, 1.68, 1.745], '8-15': [0, 1.52, 0], '8-16': [0, 1.5, 0], '5-7': [0, 0, 1.46]
};
function guessOrders(z, B) {
  const nb = z.map ? Array.from(z, () => []) : []; for (const b of B) { nb[b[0]].push(b[1]); nb[b[1]].push(b[0]); }
  for (const b of B) {
    const t = ORD[[z[b[0]], z[b[1]]].sort((x, y) => x - y).join('-')]; if (!t) continue; const d = b[3];
    if (d > Math.max(...t)) continue; if (d < t[0]) { b[2] = 3; continue; }
    const r = ring(nb, b[0], b[1]); b[4] = r; const flat = r && r.every(i => nb[i].length <= 3);
    if (flat && d < t[2] && d > t[1] - .02) b[2] = 1.5; else if (d < t[1]) b[2] = 2;
  }
}
function ring(nb, a, b) { // 含 a-b 键的最小环（≤6 元）
  let q = [[a]]; const seen = new Set([a]);
  for (let L = 1; L < 6; L++) { const nx = []; for (const path of q) for (const j of nb[path[path.length - 1]]) { if (L === 1 && j === b) continue; if (j === b) return [...path, b]; if (!seen.has(j)) { seen.add(j); nx.push([...path, j]); } } q = nx; if (q.length > 200) return null; }
  return null;
}

class View {
  constructor(gl, ov, box) {
    this.box = box; this.ov = ov; this.r = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.r.setClearColor(0, 0); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap; this.r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene(); this.root = new THREE.Group(); this.mol = new THREE.Group(); this.orb = new THREE.Group(); this.root.add(this.mol, this.orb); this.scene.add(this.root);
    this.pc = new THREE.PerspectiveCamera(28, 1, .1, 1000); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 1000);
    this.amb = new THREE.HemisphereLight(0xffffff, 0xb8b4aa, 1); this.key = new THREE.DirectionalLight(0xffffff, 2); this.fill = new THREE.DirectionalLight(0xffffff, .5); this.fill.position.set(-3, -1, 2);
    this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.radius = 5; this.key.shadow.normalBias = .03; this.scene.add(this.amb, this.key, this.key.target, this.fill);
    this.env = this.makeEnv(); this.zoom = 1; this.R = 5; this.center = new THREE.Vector3(); this.st = { ...DEFAULT_STYLE }; this.dirty = true;
    this.sph = {}; new ResizeObserver(() => { this.dirty = true; }).observe(box);
    const loop = () => { this.tick?.(); if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);
  }
  makeEnv() { // 摄影棚式柔光箱
    const s = new THREE.Scene(), add = (w, h, x, y, z, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c, c, c), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.background = new THREE.Color(.32, .32, .32); add(7, 5, 3, 7, 5, 7); add(3, 8, -8, 2, 3, 3); add(10, 2, 0, -7, 3, .8); add(4, 4, 7, 0, -4, 2);
    const g = new THREE.PMREMGenerator(this.r), t = g.fromScene(s, .03).texture; g.dispose(); return t;
  }
  sphere(n) { const d = n < 400 ? 56 : n < 3000 ? 28 : 12; return this.sph[d] ??= new THREE.SphereGeometry(1, d, Math.round(d * .7)); }
  cyl(n) { const d = n < 600 ? 32 : 12; return this.sph['c' + d] ??= new THREE.CylinderGeometry(1, 1, 1, d, 1); }
  material(o = {}) {
    const s = this.st, rough = 1 - .82 * s.gloss;
    if (s.mat === 'flat') return new THREE.MeshBasicMaterial(o);
    if (s.mat === 'toon') { if (!this.grad) { this.grad = new THREE.DataTexture(new Uint8Array([150, 215, 255]), 3, 1, THREE.RedFormat); this.grad.minFilter = this.grad.magFilter = THREE.NearestFilter; this.grad.needsUpdate = true; } return new THREE.MeshToonMaterial({ gradientMap: this.grad, ...o }); }
    if (s.mat === 'matte') return new THREE.MeshStandardMaterial({ roughness: Math.max(.5, rough), metalness: 0, ...o });
    if (s.mat === 'metal') return new THREE.MeshStandardMaterial({ roughness: .5 * rough + .08, metalness: .75, envMap: this.env, envMapIntensity: 1.3 * s.light, ...o });
    return new THREE.MeshPhysicalMaterial({ roughness: rough, metalness: 0, clearcoat: s.gloss, clearcoatRoughness: .12 + .4 * (1 - s.gloss), envMap: this.env, envMapIntensity: .5 * s.light, ...o });
  }
  elementColor(sym, z) { const s = this.st; return s.elColor[sym] || (s.palette === 'soft' && SOFT[sym]) || (s.palette === 'mono' ? (sym === 'H' ? '#f2f2f2' : sym === 'C' ? '#777777' : '#' + ELEMENTS[z][3]) : '#' + ELEMENTS[z][3]); }

  // m: {z, xyz, bonds:[[i,j,order,d,ring]], visible(i), color(i), radius(i), cell, hb, arrows}
  build(m) {
    this.m = m; const s = this.st, n = m.z.length;
    for (const c of [...this.mol.children]) { this.mol.remove(c); c.material.dispose(); c.dispose?.(); }
    const stick = s.mode === 'stick', space = s.mode === 'space', vis = []; for (let i = 0; i < n; i++) if (m.visible(i)) vis.push(i);
    m.rad = Float64Array.from({ length: n }, (_, i) => { const e = ELEMENTS[m.z[i]], f = m.radius(i); return f * (stick ? s.bond * (s.bond > .08 ? 1 : 1.01) : space ? e[2] * s.atom : s.elRad[e[0]] ? s.elRad[e[0]] * s.atom / .28 : (m.z[i] === 1 ? 1.1 * .75 : e[2] > 2.3 ? 2.3 : e[2]) * s.atom * .9); });
    const seg = []; // 圆柱段：[i, j, t0, t1, 侧移, 半径, 颜色原子(-1=单色), 环]
    if (!space) for (const b of m.bonds) {
      const [i, j, o] = b; if (!m.visible(i) || !m.visible(j)) continue;
      const w = s.order ? o : 1, r = w === 1 ? s.bond : w === 3 ? s.bond * .42 : s.bond * .52, g = w === 3 ? s.bond * 1.15 : w === 1 ? 0 : s.bond * (stick ? .85 : .95), off = w === 1 ? [0] : w === 3 ? [-g, 0, g] : [-g, g];
      off.forEach((d, k) => { const dash = w === 1.5 && k === 1, parts = dash ? 7 : 2; for (let q = 0; q < parts; q++) { let a = q / parts, c = (q + 1) / parts; if (dash) { a += .025; c -= .025; } if (dash && q === 3) { seg.push([i, j, a, .5, d, r, i, b[4]], [i, j, .5, c, d, r, j, b[4]]); continue; } seg.push([i, j, a, c, d, r, a + c < 1 ? i : j, b[4]]); } });
    }
    for (const [i, j] of m.hb || []) for (let q = 0; q < 8; q++) if (m.visible(i) && m.visible(j)) seg.push([i, j, (q + .25) / 8, (q + .75) / 8, 0, Math.min(.045, s.bond * .5), -2]);
    m.vis = vis; m.seg = seg;
    const mk = (geo, cnt, mat, cast) => { const x = new THREE.InstancedMesh(geo, mat, Math.max(1, cnt)); x.count = cnt; x.frustumCulled = false; x.castShadow = x.receiveShadow = !!cast; this.mol.add(x); return x; };
    const white = { color: 0xffffff }, sh = s.shadow;
    this.A = mk(this.sphere(n), vis.length, this.material(white), sh); this.B = mk(this.cyl(seg.length), seg.length, this.material(white), sh);
    const c = new THREE.Color(); vis.forEach((i, k) => this.A.setColorAt(k, c.set(m.color(i))));
    seg.forEach((g, k) => this.B.setColorAt(k, c.set(g[6] === -2 ? '#8d8a80' : s.bondColor === 'one' ? s.bondHex : m.color(g[6]))));
    this.AO = this.BO = null;
    if (s.outline > 0) { const ink = () => new THREE.MeshBasicMaterial({ color: 0x101010, side: THREE.BackSide }); this.AO = mk(this.sphere(n), vis.length, ink()); this.BO = mk(this.cyl(seg.length), seg.length, ink()); }
    this.halo = mk(this.sphere(n), 64, new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: .45, depthWrite: false })); this.halo.count = 0;
    if (m.cell && s.cell) { const e = [], O = [0, 0, 0], [a, b, d] = m.cell, add = (...v) => O.map((_, k) => v.reduce((t, x) => t + x[k], 0)); for (const [f, g, h] of [[a, b, d], [b, a, d], [d, a, b]]) for (const o of [O, g, h, add(g, h)]) e.push([o, add(o, f)]); this.static(e.map(([p, q]) => [p, q, .025]), '#8d8a80'); }
    if (m.arrows) this.arrowMesh = { c: mk(this.cyl(1), m.arrows.length, this.material({ color: 0x1aa06d })), h: mk(this.sph.cone ??= new THREE.ConeGeometry(1, 1, 24), m.arrows.length, this.material({ color: 0x1aa06d })) }; else this.arrowMesh = null;
    this.place(m.xyz);
  }
  static(list, hex) { const x = new THREE.InstancedMesh(this.cyl(1), new THREE.MeshBasicMaterial({ color: hex }), list.length); x.frustumCulled = false; const M = new THREE.Matrix4(); list.forEach(([p, q, r], k) => x.setMatrixAt(k, this.rod(M, ...p, ...q, r))); this.mol.add(x); }
  rod(M, ax, ay, az, bx, by, bz, r) { const d = this._d ??= new THREE.Vector3(), q = this._q ??= new THREE.Quaternion(), p = this._p ??= new THREE.Vector3(), s = this._s ??= new THREE.Vector3(), up = this._u ??= new THREE.Vector3(0, 1, 0); d.set(bx - ax, by - ay, bz - az); const l = d.length() || 1e-6; q.setFromUnitVectors(up, d.divideScalar(l)); return M.compose(p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), q, s.set(r, l, r)); }
  place(x) { // 只更新位置（动画时每帧调用）
    const m = this.m, s = this.st, M = new THREE.Matrix4(), o = s.outline; m.cur = x;
    const ball = (k, i, r, mesh) => { M.makeScale(r, r, r).setPosition(x[3 * i], x[3 * i + 1], x[3 * i + 2]); mesh.setMatrixAt(k, M); };
    m.vis.forEach((i, k) => { ball(k, i, m.rad[i], this.A); if (this.AO) ball(k, i, m.rad[i] + o, this.AO); });
    const D = new THREE.Vector3(), U = new THREE.Vector3(), nb = this.m.nb;
    m.seg.forEach((g, k) => {
      const [i, j, t0, t1, d, r, , ringp] = g, ax = x[3 * i], ay = x[3 * i + 1], az = x[3 * i + 2], dx = x[3 * j] - ax, dy = x[3 * j + 1] - ay, dz = x[3 * j + 2] - az, l = Math.hypot(dx, dy, dz) || 1; let ox = 0, oy = 0, oz = 0;
      // 两色分界放在两球表面之间的中点
      const ri = Math.min(m.rad[i], l / 2), rj = Math.min(m.rad[j], l / 2), mid = s.mode === 'stick' ? .5 : (ri + (l - rj)) / 2 / l, f = t => t <= .5 ? t * 2 * mid : mid + (t - .5) * 2 * (1 - mid), a = f(t0), b = f(t1);
      if (d) {
        U.set(0, 0, 0); const mx = ax + dx / 2, my = ay + dy / 2, mz = az + dz / 2;
        if (ringp) for (const q of ringp) U.add(D.set(x[3 * q] - mx, x[3 * q + 1] - my, x[3 * q + 2] - mz)); else { const q = nb[i].find(v => v !== j) ?? nb[j].find(v => v !== i); if (q !== undefined) U.set(x[3 * q] - mx, x[3 * q + 1] - my, x[3 * q + 2] - mz); }
        D.set(dx / l, dy / l, dz / l); U.addScaledVector(D, -U.dot(D)); if (U.length() < .05) { U.set(Math.abs(D.x) < .8 ? 1 : 0, Math.abs(D.x) < .8 ? 0 : 1, 0); U.addScaledVector(D, -U.dot(D)); }
        U.normalize(); ox = U.x * d; oy = U.y * d; oz = U.z * d;
      }
      const P = [ax + dx * a + ox, ay + dy * a + oy, az + dz * a + oz, ax + dx * b + ox, ay + dy * b + oy, az + dz * b + oz];
      this.B.setMatrixAt(k, this.rod(M, ...P, r)); if (this.BO) this.BO.setMatrixAt(k, this.rod(M, ...P, g[6] === -2 ? 0 : r + o));
    });
    if (this.arrowMesh) m.arrows.forEach(([i, v], k) => { const L = Math.hypot(...v), h = Math.min(.3, L * .4), p = [0, 1, 2].map(q => x[3 * i + q]), e = p.map((c, q) => c + v[q] * (1 - h / (L || 1))), t = p.map((c, q) => c + v[q]), on = L > .05 && m.visible(i) ? 1 : 0; this.arrowMesh.c.setMatrixAt(k, this.rod(M, ...p, ...e, .045 * on)); this.arrowMesh.h.setMatrixAt(k, this.rod(M, ...e, ...t, .12 * on)); });
    for (const c of this.mol.children) if (c.instanceMatrix) c.instanceMatrix.needsUpdate = true;
    this.halos(this.sel || []); this.dirty = true;
  }
  halos(sel) { this.sel = sel; if (!this.halo) return; const M = new THREE.Matrix4(), x = this.m.cur, s = sel.filter(i => i < this.m.z.length).slice(0, 64); this.halo.count = s.length; s.forEach((i, k) => { const r = this.m.rad[i] * 1.12 + .09; M.makeScale(r, r, r).setPosition(x[3 * i], x[3 * i + 1], x[3 * i + 2]); this.halo.setMatrixAt(k, M); }); this.halo.instanceMatrix.needsUpdate = true; this.dirty = true; }

  setOrbital(lobes) { // [{p,n,i}, {p,n,i}] 正、负
    for (const c of [...this.orb.children]) { this.orb.remove(c); c.geometry.dispose(); c.material.dispose(); }
    this.lobes = lobes; this.om = null; this.dirty = true; if (!lobes) return; const s = this.st, [a, b] = lobes, na = a.p.length / 3, nb = b.p.length / 3; if (!na && !nb) return;
    const P = new Float32Array(3 * (na + nb)), N = new Float32Array(P.length), C = new Float32Array(P.length), I = new Uint32Array(a.i.length + b.i.length); P.set(a.p); P.set(b.p, 3 * na); N.set(a.n); N.set(b.n, 3 * na); I.set(a.i); for (let k = 0; k < b.i.length; k++) I[a.i.length + k] = b.i[k] + na;
    const c1 = new THREE.Color(s.orbSwap ? s.neg : s.pos), c2 = new THREE.Color(s.orbSwap ? s.pos : s.neg); for (let k = 0; k < na + nb; k++) { const c = k < na ? c1 : c2; C[3 * k] = c.r; C[3 * k + 1] = c.g; C[3 * k + 2] = c.b; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); 
    const glass = s.orbStyle === 'glass', wire = s.orbStyle === 'wire';
    if (wire) { const L = []; for (let k = 0; k < I.length; k += 3) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) if (I[k + u] < I[k + v]) L.push(I[k + u], I[k + v]); g.setIndex(L); this.orb.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .75 }))); this.orb.children[0].frustumCulled = false; return; }
    g.setIndex(new THREE.BufferAttribute(I, 1)); const mat = this.material({ vertexColors: true, transparent: glass, opacity: glass ? s.orbOp : 1, depthWrite: !glass, side: THREE.FrontSide }); if (s.mat === 'flat') { mat.dispose(); }
    const mesh = new THREE.Mesh(g, s.mat === 'flat' ? new THREE.MeshStandardMaterial({ roughness: .6, vertexColors: true, transparent: glass, opacity: glass ? s.orbOp : 1, depthWrite: !glass }) : mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.receiveShadow = false; mesh.castShadow = !glass && s.shadow; this.orb.add(mesh);
    if (glass) { const T = I.length / 3, cx = new Float32Array(3 * T); for (let t = 0; t < T; t++) for (let q = 0; q < 3; q++) cx[3 * t + q] = (P[3 * I[3 * t] + q] + P[3 * I[3 * t + 1] + q] + P[3 * I[3 * t + 2] + q]) / 3; this.om = { mesh, src: I.slice(), cx, T, key: '' }; }
  }
  sortOrbital() { // 半透明三角形按深度排序，正负叶交叠时颜色才正确
    const o = this.om; if (!o) return; const e = new THREE.Matrix4().makeRotationFromQuaternion(this.root.quaternion).elements, x = e[2], y = e[6], z = e[10], k = x.toFixed(3) + y.toFixed(3) + z.toFixed(3); if (k === o.key) return; o.key = k;
    let lo = Infinity, hi = -Infinity; const D = new Float32Array(o.T); for (let t = 0; t < o.T; t++) { const d = D[t] = x * o.cx[3 * t] + y * o.cx[3 * t + 1] + z * o.cx[3 * t + 2]; if (d < lo) lo = d; if (d > hi) hi = d; }
    const B = 4096, cnt = new Uint32Array(B + 1), f = (B - 1) / (hi - lo || 1); for (let t = 0; t < o.T; t++) cnt[((D[t] - lo) * f | 0) + 1]++; for (let b = 0; b < B; b++) cnt[b + 1] += cnt[b]; const I = o.mesh.geometry.index.array; for (let t = 0; t < o.T; t++) { const w = 3 * cnt[(D[t] - lo) * f | 0]++; I[w] = o.src[3 * t]; I[w + 1] = o.src[3 * t + 1]; I[w + 2] = o.src[3 * t + 2]; } o.mesh.geometry.index.needsUpdate = true;
  }

  fit(reset) {
    const m = this.m, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; const put = p => p.forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); });
    for (const i of m.vis.length ? m.vis : [0]) put([0, 1, 2].map(k => m.xyz[3 * i + k])); if (m.cell && this.st.cell) { const [a, b, c] = m.cell; for (let q = 0; q < 8; q++) put([0, 1, 2].map(k => (q & 1) * a[k] + (q >> 1 & 1) * b[k] + (q >> 2) * c[k])); }
    const c = lo.map((v, k) => (v + hi[k]) / 2); let R = 0; for (const i of m.vis) R = Math.max(R, Math.hypot(m.xyz[3 * i] - c[0], m.xyz[3 * i + 1] - c[1], m.xyz[3 * i + 2] - c[2]) + Math.max(.6, m.rad[i])); if (m.cell && this.st.cell) R = Math.max(R, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
    this.center.set(...c); this.R = Math.max(R, 1.6); this.mol.position.copy(this.center).negate(); this.orb.position.copy(this.mol.position); this.zoom = 1; this.root.position.set(0, 0, 0); if (reset) this.orient(m); this.dirty = true;
  }
  orient(m) { // 让分子最宽的平面朝向屏幕：对惯量张量做 Jacobi 对角化
    const n = m.z.length, C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], c = [0, 0, 0]; if (n < 3) { this.root.quaternion.setFromEuler(new THREE.Euler(.3, .5, 0)); return; } for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += m.xyz[3 * i + k] / n;
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (m.xyz[3 * i + a] - c[a]) * (m.xyz[3 * i + b] - c[b]);
    const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; for (let it = 0; it < 30; it++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) { if (Math.abs(C[p][q]) < 1e-12) continue; const th = (C[q][q] - C[p][p]) / (2 * C[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.hypot(th, 1)), co = 1 / Math.hypot(t, 1), s = t * co; for (let k = 0; k < 3; k++) { const a = C[k][p], b = C[k][q]; C[k][p] = co * a - s * b; C[k][q] = s * a + co * b; } for (let k = 0; k < 3; k++) { const a = C[p][k], b = C[q][k]; C[p][k] = co * a - s * b; C[q][k] = s * a + co * b; } for (let k = 0; k < 3; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = co * a - s * b; V[k][q] = s * a + co * b; } }
    const o = [0, 1, 2].sort((a, b) => C[b][b] - C[a][a]), ax = o.map(k => new THREE.Vector3(V[0][k], V[1][k], V[2][k])); ax[2].crossVectors(ax[0], ax[1]);
    const M = new THREE.Matrix4().makeBasis(...ax).transpose(); this.root.quaternion.setFromRotationMatrix(M).premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.5, .3, 0)));
  }
  along(k) { const V = (...v) => new THREE.Vector3(...v), X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), b = { x: [Y, Z, X], y: [Z, X, Y], z: [X, Y, Z] }[k]; this.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...b).transpose()); this.root.position.set(0, 0, 0); this.dirty = true; }
  rotate(dx, dy, roll) { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(dy, dx, roll || 0)); this.root.quaternion.premultiply(q).normalize(); this.dirty = true; }
  camera(asp) {
    const f = 14 * Math.PI / 180, k = Math.min(1, asp), D0 = this.R * 1.04 / Math.sin(f) / k, D = D0 / this.zoom, cam = this.st.persp ? this.pc : this.oc, z = this.st.persp ? D : D0 + this.R; this.unit = 2 * Math.tan(f) * D;
    if (cam === this.pc) cam.aspect = asp; else { const h = Math.tan(f) * D; cam.top = h; cam.bottom = -h; cam.left = -h * asp; cam.right = h * asp; }
    cam.position.set(0, 0, z); cam.near = Math.max(.05, z - this.R * 3 - 8); cam.far = z + this.R * 3 + 8; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.cam = cam; return cam;
  }
  paint(asp) {
    const s = this.st, cam = this.camera(asp), env = s.mat === 'real' || s.mat === 'metal', R = this.R + 2; this.amb.intensity = (env ? .75 : 1.5) * s.light; this.key.intensity = (env ? 1.65 : 1.7) * s.light; this.fill.intensity = .5 * s.light;
    this.key.position.set(R * .9, R * 1.5, R * 2); const c = this.key.shadow.camera; if (c.right !== R) { c.left = c.bottom = -R; c.right = c.top = R; c.near = .1; c.far = R * 6; c.updateProjectionMatrix(); } this.key.castShadow = s.shadow && s.mat !== 'flat';
    const z = cam.position.z; const want = s.fog > 0; if (want !== !!this.scene.fog) { this.scene.fog = want ? new THREE.Fog(0xffffff, 1, 10) : null; this.mol.children.concat(this.orb.children).forEach(m => m.material.needsUpdate = true); } if (want) { this.scene.fog.color.set(this.background() || '#ffffff'); this.scene.fog.near = z - this.R * .9; this.scene.fog.far = z + this.R * (1 + 4 * (1 - s.fog)); }
    this.root.updateMatrixWorld(); this.sortOrbital(); this.r.render(this.scene, cam);
  }
  dark() { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme:dark)').matches; }
  background() { const s = this.st; return { auto: this.dark() ? '#191919' : '#ffffff', white: '#ffffff', black: '#000000', custom: s.bgHex }[s.bg]; }
  draw() {
    const w = this.box.clientWidth, h = this.box.clientHeight, pr = Math.min(3, devicePixelRatio || 1); if (!w || !h || !this.m) return;
    if (this.w !== w || this.h !== h || this.pr !== pr) { this.w = w; this.h = h; this.pr = pr; this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.ov.width = w * pr; this.ov.height = h * pr; }
    this.box.style.background = this.background(); this.paint(w / h); const g = this.ov.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.ov.width, this.ov.height); this.overlay(g, w * pr, h * pr, pr);
  }
  project(i, W, H) { const x = this.m.cur, v = new THREE.Vector3(x[3 * i], x[3 * i + 1], x[3 * i + 2]); v.applyMatrix4(this.mol.matrixWorld); const z = v.z, ppu = H / (this.st.persp ? this.unit * (this.cam.position.z - z) / this.cam.position.z : this.unit); v.project(this.cam); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, z, r: this.m.rad[i] * ppu, ppu }; }
  overlay(g, W, H, k) {
    const m = this.m, s = this.st; if (!this.cam) return; const L = m.labels || [], M = m.measures || [];
    const font = (z, b) => `${b ? 600 : 500} ${z * k}px "Helvetica Neue",Arial,"PingFang SC",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const bg = this.background(), halo = parseInt(bg.slice(1, 3), 16) > 110 ? '#ffffff' : '#000000', ink = s.labelHex === '#15140f' && halo === '#000000' ? '#f3f0e6' : s.labelHex;
    const text = (t, x, y) => { g.lineWidth = 4 * k; g.strokeStyle = halo; g.strokeText(t, x, y); g.fillStyle = ink; g.fillText(t, x, y); };
    if (L.length) { const P = m.vis.map(i => ({ i, ...this.project(i, W, H) })), at = new Map(P.map(p => [p.i, p])), few = P.length < 400; g.font = font(s.labelSize, 1); for (const [i, t] of L) { const p = at.get(i); if (!p || (few && P.some(q => q.z > p.z + .1 && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < (q.r * .85) ** 2))) continue; text(t, p.x, p.y); } }
    for (const q of M) { if (q.at.some(i => !m.visible(i))) continue; const P = q.at.map(i => this.project(i, W, H)); g.setLineDash([5 * k, 4 * k]); g.lineWidth = 1.6 * k; g.strokeStyle = ink; g.beginPath(); P.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); g.stroke(); g.setLineDash([]); g.font = font(s.labelSize, 1); let x, y; if (P.length === 3) { const c = P[1], a = Math.atan2(P[0].y - c.y, P[0].x - c.x), b = Math.atan2(P[2].y - c.y, P[2].x - c.x); let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; const r = 26 * k; g.beginPath(); g.arc(c.x, c.y, r, a, a + d, d < 0); g.stroke(); x = c.x + Math.cos(a + d / 2) * r * 2; y = c.y + Math.sin(a + d / 2) * r * 2; } else { const a = P[P.length / 2 - 1], b = P[P.length / 2]; x = (a.x + b.x) / 2; y = (a.y + b.y) / 2 - 12 * k; } text(q.text, x, y); }
    if (s.axes) { const o = [46 * k, H - 46 * k], q = this.root.quaternion, A = [['x', '#d6301d', 1, 0, 0], ['y', '#2a9d3c', 0, 1, 0], ['z', '#2f6fde', 0, 0, 1]].map(([n, c, ...v]) => [n, c, new THREE.Vector3(...v).applyQuaternion(q)]).sort((a, b) => a[2].z - b[2].z); g.font = font(13, 1); for (const [n, c, v] of A) { const x = o[0] + v.x * 28 * k, y = o[1] - v.y * 28 * k; g.strokeStyle = c; g.lineWidth = 2.5 * k; g.beginPath(); g.moveTo(...o); g.lineTo(x, y); g.stroke(); g.fillStyle = c; g.fillText(n, o[0] + v.x * 38 * k, o[1] - v.y * 38 * k); } }
  }
  hit(x, y) { let best = -1, bz = -1e9; for (const i of this.m.vis) { const p = this.project(i, this.w, this.h), r = Math.max(p.r, 7), d = Math.hypot(p.x - x, p.y - y); if (d < r) { const z = p.z + Math.sqrt(1 - (d / r) ** 2) * this.m.rad[i]; if (z > bz) { bz = z; best = i; } } } return best; }

  // 出图：重新按目标分辨率渲染，返回 canvas
  image(width, { bg = null, trim = false, pad = .02 } = {}) {
    const W = width, H = Math.round(width * this.h / this.w), gl = this.r.getContext(), max = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), 12288), ss = Math.max(W, H) * 2 <= max && W * H * 4 <= 7e7 ? 2 : 1; if (Math.max(W, H) > max) throw Error(`显卡最大支持 ${max} 像素，请减小宽度`);
    const n = this.halo.count; this.halo.count = 0; this.r.setPixelRatio(1); this.r.setSize(W * ss, H * ss, false); let c;
    try {
      this.paint(this.w / this.h); if (gl.drawingBufferWidth < W * ss) throw Error('显存不足，请减小图片宽度'); c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(this.r.domElement, 0, 0, W, H); this.overlay(g, W, H, W / this.w);
    } finally { this.halo.count = n; this.w = 0; this.dirty = true; this.draw(); }
    if (trim) { const g = c.getContext('2d'), D = g.getImageData(0, 0, W, H).data; let x0 = W, x1 = -1, y0 = H, y1 = -1; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (D[4 * (y * W + x) + 3] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (x1 >= 0) { const p = Math.round(W * pad), o = document.createElement('canvas'); o.width = x1 - x0 + 1 + 2 * p; o.height = y1 - y0 + 1 + 2 * p; o.getContext('2d').drawImage(c, p - x0, p - y0); c = o; } }
    if (bg) { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const g = o.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); c = o; }
    return c;
  }
  svg(bg) { // 矢量图：按深度排序的圆和线，不含轨道
    const m = this.m, s = this.st, W = this.w, H = this.h, P = new Map(m.vis.map(i => [i, this.project(i, W, H)])), it = [], used = new Set(), f = x => x.toFixed(2), out = s.outline > 0;
    for (const [i, p] of P) { const c = m.color(i); used.add(c); it.push([p.z, `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r)}" fill="${s.mat === 'flat' ? c : `url(#g${c.slice(1)})`}"${out ? ` stroke="#101010" stroke-width="${f(s.outline * p.ppu)}"` : ''}/>`]); }
    const mix = (c, t, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - k) + t * k).toString(16).padStart(2, '0')).join('');
    const X = m.cur, pt = v => { const q = new THREE.Vector3(...v).applyMatrix4(this.mol.matrixWorld), z = q.z; q.project(this.cam); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H, z }; };
    // 每根键拆成两半，从球面开始画，各自按深度排序
    if (s.mode !== 'space') for (const b of m.bonds) {
      const [i, j] = b, A = P.get(i), B = P.get(j); if (!A || !B) continue; const p = [0, 1, 2].map(k => X[3 * i + k]), q = [0, 1, 2].map(k => X[3 * j + k]), l3 = Math.hypot(...p.map((v, k) => q[k] - v)) || 1, at = t => pt(p.map((v, k) => v + (q[k] - v) * t)), ta = s.mode === 'stick' ? 0 : Math.min(.5, .93 * m.rad[i] / l3), tb = s.mode === 'stick' ? 1 : 1 - Math.min(.5, .93 * m.rad[j] / l3), mid = (ta + tb) / 2;
      const w = s.order ? b[2] : 1, r = s.bond * (A.ppu + B.ppu) / 2, off = w === 1 ? [0] : w === 3 ? [-1.15, 0, 1.15] : [-.95, .95], wd = 2 * r * (w === 1 ? 1 : w === 3 ? .42 : .52), L = Math.hypot(B.x - A.x, B.y - A.y) || 1, nx = -(B.y - A.y) / L * r, ny = (B.x - A.x) / L * r, dash = ` stroke-dasharray="${f(L / 16)} ${f(L / 22)}"`;
      for (const [t0, t1, c] of [[ta, mid, i], [mid, tb, j]]) { const u = at(t0), v = at(t1), hex = s.bondColor === 'one' ? s.bondHex : m.color(c); let t = '';
        const ln = (o, col, ww, d) => `<line x1="${f(u.x + nx * o)}" y1="${f(u.y + ny * o)}" x2="${f(v.x + nx * o)}" y2="${f(v.y + ny * o)}" stroke="${col}" stroke-width="${f(ww)}"${d ? dash : ''}/>`;
        off.forEach((o, k) => { const d = w === 1.5 && k === 1; if (out && !d) t += ln(o, '#101010', wd + 2 * s.outline * A.ppu); if (s.mat === 'flat') t += ln(o, hex, wd, d); else t += ln(o, mix(hex, 0, .38), wd, d) + ln(o, hex, wd * .74, d) + ln(o, mix(hex, 255, .4), wd * .26, d); }); it.push([(u.z + v.z) / 2, `<g>${t}</g>`]); }
    }
    it.sort((a, b) => a[0] - b[0]); 
    const defs = [...used].map(c => `<radialGradient id="g${c.slice(1)}" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="${mix(c, 255, .75)}"/><stop offset=".45" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, 0, .45)}"/></radialGradient>`).join('');
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), txt = (x, y, t) => `<text x="${f(x)}" y="${f(y)}" stroke="#fff" stroke-width="4" paint-order="stroke" stroke-linejoin="round" fill="${s.labelHex}">${esc(t)}</text>`; let lab = '';
    for (const [i, t] of m.labels || []) if (P.has(i)) lab += txt(P.get(i).x, P.get(i).y, t);
    for (const q of m.measures || []) { const Q = q.at.map(i => P.get(i)); if (Q.some(x => !x)) continue; lab += `<polyline points="${Q.map(p => f(p.x) + ',' + f(p.y)).join(' ')}" fill="none" stroke="${s.labelHex}" stroke-width="1.6" stroke-dasharray="5 4"/>`; const a = Q.length === 3 ? Q[1] : Q[Q.length / 2 - 1], b = Q.length === 3 ? Q[1] : Q[Q.length / 2]; lab += txt((a.x + b.x) / 2, (a.y + b.y) / 2 - (Q.length === 3 ? 26 : 12), q.text); }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}</defs>${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}<g stroke-linecap="butt">${it.map(x => x[1]).join('\n')}</g><g font-family="Helvetica,Arial,sans-serif" font-weight="600" font-size="${s.labelSize}" text-anchor="middle" dominant-baseline="central">${lab}</g></svg>`;
  }
}

// PNG 写入 DPI 信息 (pHYs)
async function pngWithDpi(blob, dpi) {
  const b = new Uint8Array(await blob.arrayBuffer()), c = new Uint8Array(21), v = new DataView(c.buffer), ppm = Math.round(dpi / .0254); v.setUint32(0, 9); c.set([112, 72, 89, 115], 4); v.setUint32(8, ppm); v.setUint32(12, ppm); c[16] = 1; let r = -1; for (let i = 4; i < 17; i++) { r ^= c[i]; for (let k = 0; k < 8; k++) r = r >>> 1 ^ (r & 1 ? 0xedb88320 : 0); } v.setUint32(17, ~r >>> 0);
  return new Blob([b.subarray(0, 33), c, b.subarray(33)], { type: 'image/png' });
}
