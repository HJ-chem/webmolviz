// 在后台线程里计算轨道格点和等值面。整个函数会被转成字符串放进 Worker。
function gridWorker() {
  const cache = new Map();
  // 一条轨道 = Σ 壳层：中心 c、角动量单项式 mono[[i,j,k,系数]]、收缩高斯
  function evalMO(sh, org, h, dim) {
    const [nx, ny, nz] = dim, g = new Float32Array(nx * ny * nz);
    for (const s of sh) {
      const amin = Math.min(...s.ex), l = s.l, rc = Math.sqrt((15 + 2 * l) / amin), np = s.ex.length;
      const lo = [0, 1, 2].map(k => Math.max(0, Math.ceil((s.c[k] - rc - org[k]) / h))), hi = [0, 1, 2].map(k => Math.min(dim[k] - 1, Math.floor((s.c[k] + rc - org[k]) / h)));
      if (lo.some((v, k) => v > hi[k])) continue;
      const tab = (k) => { const n = hi[k] - lo[k] + 1, T = new Float64Array(n * np); for (let i = 0; i < n; i++) { const d = org[k] + (lo[k] + i) * h - s.c[k]; for (let p = 0; p < np; p++) T[i * np + p] = Math.exp(-s.ex[p] * d * d); } return T; };
      const X = tab(0), Y = tab(1), Z = tab(2), pz = new Float64Array(l + 1), w = new Float64Array(np), rc2 = rc * rc;
      for (let ix = lo[0]; ix <= hi[0]; ix++) {
        const x = org[0] + ix * h - s.c[0], xi = (ix - lo[0]) * np;
        for (let iy = lo[1]; iy <= hi[1]; iy++) {
          const y = org[1] + iy * h - s.c[1], yi = (iy - lo[1]) * np; if (x * x + y * y > rc2) continue;
          pz.fill(0); for (const m of s.mono) pz[m[2]] += m[3] * x ** m[0] * y ** m[1];
          for (let p = 0; p < np; p++) w[p] = s.co[p] * X[xi + p] * Y[yi + p];
          const b = (ix * ny + iy) * nz;
          for (let iz = lo[2], q = 0; iz <= hi[2]; iz++) {
            const z = org[2] + iz * h - s.c[2]; let r = 0; for (let p = 0; p < np; p++) r += w[p] * Z[q++];
            let a = pz[l]; for (let k = l - 1; k >= 0; k--) a = a * z + pz[k];
            g[b + iz] += a * r;
          }
        }
      }
    }
    return g;
  }
  // 表面网格 (surface nets)：顶点放在格子内各边交点的平均处，法线取场的梯度
  function surface(g, dim, org, ax, iso, sgn) {
    const [nx, ny, nz] = dim, sx = ny * nz, sy = nz, P = [], N = [], I = [], id = new Int32Array(nx * ny * nz).fill(-1);
    const F = k => sgn * g[k] - iso, det = ax[0][0] * (ax[1][1] * ax[2][2] - ax[1][2] * ax[2][1]) - ax[0][1] * (ax[1][0] * ax[2][2] - ax[1][2] * ax[2][0]) + ax[0][2] * (ax[1][0] * ax[2][1] - ax[1][1] * ax[2][0]);
    const cr = (a, b) => [(a[1] * b[2] - a[2] * b[1]) / det, (a[2] * b[0] - a[0] * b[2]) / det, (a[0] * b[1] - a[1] * b[0]) / det], rec = [cr(ax[1], ax[2]), cr(ax[2], ax[0]), cr(ax[0], ax[1])];
    const off = [0, 1, sy, sy + 1, sx, sx + 1, sx + sy, sx + sy + 1], f = new Float64Array(8), E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    let nv = 0;
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
      const b = i * sx + j * sy + k; let mask = 0; for (let c = 0; c < 8; c++) { f[c] = F(b + off[c]); if (f[c] > 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let u = 0, v = 0, w = 0, n = 0; for (const [a, c] of E) if ((f[a] > 0) !== (f[c] > 0)) { const t = f[a] / (f[a] - f[c]); u += (a >> 2 & 1) + t * ((c >> 2 & 1) - (a >> 2 & 1)); v += (a >> 1 & 1) + t * ((c >> 1 & 1) - (a >> 1 & 1)); w += (a & 1) + t * ((c & 1) - (a & 1)); n++; }
      u /= n; v /= n; w /= n;
      let G; const grad = () => { const L = (a, b, t) => a + (b - a) * t, d = [L(L(f[4] - f[0], f[5] - f[1], w), L(f[6] - f[2], f[7] - f[3], w), v), L(L(f[2] - f[0], f[3] - f[1], w), L(f[6] - f[4], f[7] - f[5], w), u), L(L(f[1] - f[0], f[3] - f[2], v), L(f[5] - f[4], f[7] - f[6], v), u)], val = L(L(L(f[0], f[1], w), L(f[2], f[3], w), v), L(L(f[4], f[5], w), L(f[6], f[7], w), v), u); return [d, val]; };
      const [d, val] = grad(), dd = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; 
      if (dd > 0) { const s = Math.max(-.5, Math.min(.5, val / dd)); u = Math.max(0, Math.min(1, u - d[0] * s)); v = Math.max(0, Math.min(1, v - d[1] * s)); w = Math.max(0, Math.min(1, w - d[2] * s)); }
      // 法线：对 8 个角点的中心差分梯度做三线性插值，比单个格子内的差分平滑
      d[0] = d[1] = d[2] = 0;
      for (let c = 0; c < 8; c++) { const a = i + (c >> 2 & 1), e = j + (c >> 1 & 1), h = k + (c & 1), q = b + off[c], t = (c & 4 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 1 ? w : 1 - w); d[0] += t * (a > 0 && a < nx - 1 ? (F(q + sx) - F(q - sx)) / 2 : a ? F(q) - F(q - sx) : F(q + sx) - F(q)); d[1] += t * (e > 0 && e < ny - 1 ? (F(q + sy) - F(q - sy)) / 2 : e ? F(q) - F(q - sy) : F(q + sy) - F(q)); d[2] += t * (h > 0 && h < nz - 1 ? (F(q + 1) - F(q - 1)) / 2 : h ? F(q) - F(q - 1) : F(q + 1) - F(q)); }
      G = [0, 1, 2].map(q => -(d[0] * rec[0][q] + d[1] * rec[1][q] + d[2] * rec[2][q])); const m = Math.hypot(...G) || 1;
      const U = i + u, V = j + v, W = k + w; for (let q = 0; q < 3; q++) { P.push(org[q] + U * ax[0][q] + V * ax[1][q] + W * ax[2][q]); N.push(G[q] / m); }
      id[b] = nv++;
    }
    const tri = (a, b, c) => { const e = [0, 1, 2].map(q => P[3 * b + q] - P[3 * a + q]), h = [0, 1, 2].map(q => P[3 * c + q] - P[3 * a + q]), n = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]]; let s = 0; for (let q = 0; q < 3; q++) s += n[q] * (N[3 * a + q] + N[3 * b + q] + N[3 * c + q]); if (s >= 0) I.push(a, b, c); else I.push(a, c, b); };
    const quad = (a, b, c, d) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; const l = (p, q) => (P[3 * p] - P[3 * q]) ** 2 + (P[3 * p + 1] - P[3 * q + 1]) ** 2 + (P[3 * p + 2] - P[3 * q + 2]) ** 2; if (l(a, c) <= l(b, d)) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); } };
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
      const b = i * sx + j * sy + k, s = F(b) > 0;
      if (j && k && s !== F(b + sx) > 0) quad(id[b], id[b - sy], id[b - sy - 1], id[b - 1]);
      if (i && k && s !== F(b + sy) > 0) quad(id[b], id[b - sx], id[b - sx - 1], id[b - 1]);
      if (i && j && s !== F(b + 1) > 0) quad(id[b], id[b - sx], id[b - sx - sy], id[b - sy]);
    }
    return { p: new Float32Array(P), n: new Float32Array(N), i: new Uint32Array(I) };
  }
  function stats(g, dim, vol) {
    let s = 0, edge = 0, max = 0, min = 0, j = 0; const [nx, ny, nz] = dim;
    for (let i = 0; i < nx; i++) for (let y = 0; y < ny; y++) for (let k = 0; k < nz; k++) { const v = g[j++], a = v < 0 ? -v : v; s += v * v; if (v > max) max = v; if (v < min) min = v; if (a > edge && (i === 0 || y === 0 || k === 0 || i === nx - 1 || y === ny - 1 || k === nz - 1)) edge = a; }
    return { norm: s * vol, edge, max, min };
  }
  const api = { evalMO, surface, stats };
  if (typeof WorkerGlobalScope === 'undefined') return api;
  const B = 0.529177210903;
  self.onmessage = ({ data: d }) => {
    try {
      let G = cache.get(d.key);
      if (!G) {
        if (d.grid) { const a = d.ax.map(v => v.map(x => x / B)), vol = Math.abs(a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])); G = { g: d.grid, dim: d.dim, org: d.org, ax: d.ax }; G.st = stats(G.g, G.dim, vol); }
        else { const g = evalMO(d.shells, d.orgB, d.h, d.dim), a = d.h * B; G = { g, dim: d.dim, org: d.orgB.map(x => x * B), ax: [[a, 0, 0], [0, a, 0], [0, 0, a]], st: stats(g, d.dim, d.h ** 3) }; }
        cache.set(d.key, G); let sum = 0; const ks = [...cache.keys()].reverse(); for (const k of ks) { sum += cache.get(k).g.length * 4; if (sum > 3e8 && k !== d.key) cache.delete(k); }
      }
      const a = surface(G.g, G.dim, G.org, G.ax, d.iso, 1), b = surface(G.g, G.dim, G.org, G.ax, d.iso, -1);
      self.postMessage({ id: d.id, a, b, st: G.st }, [a.p.buffer, a.n.buffer, a.i.buffer, b.p.buffer, b.n.buffer, b.i.buffer]);
    } catch (e) { self.postMessage({ id: d.id, err: String(e.message || e) }); }
  };
}
