// 界面逻辑
{
  const $ = i => document.getElementById(i), esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
  const S = Object.assign({}, DEFAULT_STYLE, store.get('mol-style')), X = Object.assign({ fmt: 'png', width: 2400, dpi: 300, bg: 'none', trim: true, cfmt: 'xyz', route: '#p opt freq b3lyp/6-31g(d) em=gd3bj', orca: '! B3LYP D3BJ def2-SVP Opt Freq', nproc: 8, mem: 16, onlyVis: false, amp: .5, speed: 1, arrows: false }, store.get('mol-export'));
  if (!store.get('mol-order-off')) { S.order = false; store.set('mol-order-off', 1); if (store.get('mol-style')) store.set('mol-style', S); } // 默认改为不显示键级，旧设置只迁移一次
  let mine = store.get('mol-presets') || {};
  const NATIVE = window.molNative, WEB = window.molWeb, pickFiles = () => NATIVE ? NATIVE.open() : WEB?.pick ? WEB.pick() : $('file').click(); // Mac 应用由 native.js 提供 molNative，网页里没有；独立网站由 web.js 提供 molWeb
  const HA = 27.211386245988; let docs = [], uid = 0, doc = null, view;
  const toast = (t, err) => { const e = $('toast'); e.textContent = tr(t); e.className = err ? 'err' : ''; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, err ? 9000 : 3500); };
  const save = () => { store.set('mol-style', S); store.set('mol-export', X); markStyle(); };
  // 当前样式：[类别, 名字]。类别与按钮的 data-* 同名；没有记录时找第一个与当前设置完全一致的
  let cur = store.get('mol-cur');
  const setCur = c => { cur = c; store.set('mol-cur', c); }, groups = () => ({ preset: PRESETS, cc: CC_STYLES, mine });
  const same = p => (p.elRad || !Object.keys(S.elRad).length) && (p.elColor || !Object.keys(S.elColor).length) && Object.keys(p).every(k => JSON.stringify(p[k]) === JSON.stringify(S[k]));
  function markStyle() {
    const G = groups(); let c = cur && G[cur[0]]?.[cur[1]] ? cur : null; if (!c) for (const g in G) for (const n in G[g]) if (!c && same(G[g][n])) c = [g, n];
    const mod = !!c && !same(G[c[0]][c[1]]); for (const g in G) document.querySelectorAll(`[data-${g}]`).forEach(b => b.setAttribute('aria-pressed', !!c && c[0] === g && c[1] === b.dataset[g]));
    const t = $('stmod'); if (t) { t.hidden = !mod; if (mod) document.querySelector(`#p-style [data-${c[0]}][aria-pressed=true]`)?.closest('.tiles').after(t); }
  }

  // ---------- 文件 ----------
  function openText(name, text, quiet) {
    const data = parseFile(name, text), d = { id: ++uid, data, name, text, fi: data.frames.length - 1, sel: [], ed: { color: {}, hide: [], bonds: {}, meas: [] }, undo: [], mode: -1 };
    if (data.modes) d.fi = data.frames.length - 1; if (data.sym || data.cell) d.pack = 'asym';
    docs.push(d); if (!quiet) show(d); else if (data.warn) setTimeout(() => toast(data.warn, true), 60); if (data.warn && !quiet) toast(data.warn, true); return d;
  }
  async function openFiles(fs) {
    let last; for (const f of fs) try { const cc = f.size < 6e4 && chemcraftStyle(await f.arrayBuffer()); if (cc) { importStyle(f.name, cc); continue; } if (f.size > 6e8) throw Error('文件超过 600 MB，浏览器装不下'); if (f.size > 2e7) toast(`正在读取 ${f.name}…`); await new Promise(r => setTimeout(r, 20)); last = openText(f.name, await f.text(), true); last.src = f.src; } catch (e) { toast(`${f.name} 打不开：${e.message}`, true); }
    if (last) { const t = $('toast'), k = !t.hidden && t.className === 'err' && t.textContent; show(last); if (k) toast(k, true); }
  }
  function apply(p) { // 样式没带按元素设的半径或颜色时，清掉上一个样式留下的
    if (!p.elRad) S.elRad = {}; if (!p.elColor) S.elColor = {};
    Object.assign(S, JSON.parse(JSON.stringify(p))); save(); if (!doc) return; rebuild(); if (doc.orbKey != null) view.setOrbital(doc.lobes); panels();
  }
  function importStyle(file, p) {
    const base = file.replace(/\.[^.]*$/, '') || file; let n = base, i = 2; while (mine[n] && JSON.stringify(mine[n]) !== JSON.stringify(p)) n = `${base} ${i++}`;
    mine[n] = p; store.set('mol-presets', mine); setCur(['mine', n]); apply(p); if (doc) go('style'); toast(`已导入样式“${n}”`);
  }
  // 磁盘上的文件变了（Mac 版）：换掉数据，视角、样式、手动改动和选中都留着
  function reload(src, name, text) {
    for (const d of docs.filter(d => d.src === src)) {
      if (d.text === text) continue; const data = parseFile(name, text), a = d.data.frames.at(-1).z, b = data.frames.at(-1).z, same = a.length === b.length && a.every((v, i) => v === b[i]), tail = d.fi >= d.data.frames.length - 1;
      d.data = data; d.text = text; d.sKey = null; d.rev = (d.rev || 0) + 1; d.fi = tail ? data.frames.length - 1 : Math.min(d.fi, data.frames.length - 1); d.at = new Date().toTimeString().slice(0, 8); if (!same) { d.ed = { color: {}, hide: [], bonds: {}, meas: [] }; d.undo = []; d.sel = []; }
      const N = data.cube ? data.cube.grids.length : data.orb?.mos.length || 0, first = data.orb ? 1 : data.cube ? 0 : null; if (d !== doc) { if (d.orbKey >= N) d.orbKey = undefined; continue; }
      if (d.mode >= (data.modes?.length || 0)) { d.mode = -1; if (play?.kind === 'vib') play = null; }
      rebuild(!same); if (!document.querySelector('aside').contains(document.activeElement) || !typing({ target: document.activeElement })) panels();
      if (d.orbKey != null && d.orbKey < N) pickOrb(d.orbKey); else if (d.orbKey !== null && first !== null) pickOrb(first ? homo('a') : 0); else if (d.orbKey >= N) pickOrb(null);
    }
  }
  function show(d) {
    stop(); doc = d; NATIVE?.title(tr(d.name), SAMPLES.some(s => s.name === d.name)); d.sel = []; $('toast').hidden = true; orbHide(); rebuild(true); fillDocs(); panels();
    const o = d.data.orb, c = d.data.cube; if (d.orbKey !== undefined) pickOrb(d.orbKey); else if (o) pickOrb(homo('a')); else if (c) pickOrb(0);
    // 停在当前标签页；如果它对这个文件是空的，回到样式页
    if ((tab === 'orb' && !o && !c && !d.data.moe) || (tab === 'anim' && !hasAnim())) go('style');
  }
  const hasAnim = () => doc.data.modes || doc.data.frames.length > 1;
  function closeDoc() { const i = docs.indexOf(doc); if (i < 0) return; docs.splice(i, 1); if (docs.length) show(docs[Math.min(i, docs.length - 1)]); else openText(SAMPLES[0].name, SAMPLES[0].text); }
  // 用分享链接里的样式；自己改过的样式先存一份，免得丢了
  function useStyle(p) { const old = store.get('mol-style'); if (old && !same(p) && !Object.values(groups()).some(g => Object.values(g).some(same))) { mine['打开链接前的样式'] = JSON.parse(JSON.stringify(S)); store.set('mol-presets', mine); } setCur(null); apply(p); }
  function fillDocs() { $('doc').innerHTML = `<optgroup label="已打开">${docs.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join('')}</optgroup><optgroup label="示例">${SAMPLES.map((s, i) => `<option value="s${i}">${esc(s.label)}</option>`).join('')}</optgroup>`; $('doc').value = docs.indexOf(doc); localize($('doc')); }

  // ---------- 当前结构 ----------
  function structure() { // 应用晶胞填充
    const f = doc.data.frames[doc.fi], key = doc.fi + doc.pack; if (doc.sKey === key) return doc.s; let z = f.z, x = f.xyz;
    if (doc.pack !== 'asym' && doc.data.cell) [z, x] = fillCell(f, doc.data.cell, doc.data.sym, doc.pack === 'mol'); doc.sKey = key; return doc.s = { z, xyz: x, own: z !== f.z };
  }
  // 按对称操作补全分子；molOnly 时只补全，否则再填满一个晶胞。无限网络（盐、MOF）按单个原子平移
  function fillCell(f, C, sym, molOnly) {
    const V3 = THREE.Vector3, M = new THREE.Matrix3().set(C[0][0], C[1][0], C[2][0], C[0][1], C[1][1], C[2][1], C[0][2], C[1][2], C[2][2]), I = M.clone().invert(), n = f.z.length, ops = (sym || [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]]).map(m => new THREE.Matrix4().fromArray(m));
    const pos = Array.from({ length: n }, (_, i) => new V3().fromArray(f.xyz, 3 * i)), images = []; // 全部对称等价原子的分数坐标
    pos.forEach((p, i) => { for (const m of ops) { const q = p.clone().applyMatrix4(m).applyMatrix3(I); if (!images.some(a => a.z === f.z[i] && near(a.f, q) < .15)) images.push({ z: f.z[i], f: q }); } });
    function near(a, b) { const d = a.clone().sub(b); d.set(d.x - Math.round(d.x), d.y - Math.round(d.y), d.z - Math.round(d.z)); return d.applyMatrix3(M).length(); }
    const rad = z => ELEMENTS[z]?.[1] || 1.5, done = new Uint8Array(n), mols = [];
    for (let i = 0; i < n; i++) {
      if (done[i]) continue; const g = [{ z: f.z[i], p: pos[i].clone(), f: pos[i].clone().applyMatrix3(I) }]; let inf = false; const D = new V3();
      for (let q = 0; q < g.length && !inf; q++) for (const a of images) {
        D.copy(a.f).sub(g[q].f); D.set(D.x - Math.round(D.x), D.y - Math.round(D.y), D.z - Math.round(D.z)); const df = D.clone(), d = D.applyMatrix3(M).length(); if (d < .4 || d > S.tol * (rad(a.z) + rad(g[q].z)) || (a.z === 1 && g[q].z === 1 && d > 1)) continue;
        const p = g[q].p.clone().add(D); if (g.some(b => b.p.distanceTo(p) < .15)) continue; const fr = g[q].f.clone().add(df);
        if (g.some(b => b.z === a.z && near(b.f, fr) < .1) || g.length > 1500) { inf = true; break; } g.push({ z: a.z, p, f: fr });
      }
      if (inf) { mols.push([{ z: f.z[i], p: pos[i] }]); done[i] = 1; } else { mols.push(g); for (let k = 0; k < n; k++) if (!done[k] && g.some(b => b.z === f.z[k] && near(b.f, pos[k].clone().applyMatrix3(I)) < .1)) done[k] = 1; }
    }
    if (molOnly) return [mols.flat().map(a => a.z), Float64Array.from(mols.flat().flatMap(a => a.p.toArray()))];
    const Z = [], P = [], seen = new Map(), W = new V3();
    const dup = (z, v) => { const k = v.toArray().map(t => Math.round(t / .5)); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const [y, u] of seen.get([k[0] + a, k[1] + b, k[2] + c].join()) || []) if (y === z && u.distanceTo(v) < .15) return true; const q = k.join(); (seen.get(q) || seen.set(q, []).get(q)).push([z, v.clone()]); return false; };
    for (const g of mols) for (const m of ops) {
      const pts = g.map(a => a.p.clone().applyMatrix4(m)), c = new V3(); pts.forEach(p => c.addScaledVector(p, 1 / pts.length)); c.applyMatrix3(I);
      const u = c.toArray(), b = u.map(t => -Math.floor(t + 1e-3)), im = u.map((t, k) => g.length === 1 && Math.abs(t + b[k]) < 2e-3 ? [0, 1] : [0]);
      for (const x of im[0]) for (const y of im[1]) for (const w of im[2]) { W.set(b[0] + x, b[1] + y, b[2] + w).applyMatrix3(M); pts.forEach((p, k) => { const q = p.clone().add(W); if (!dup(g[k].z, q)) { Z.push(g[k].z); P.push(q.x, q.y, q.z); } }); }
    }
    return [Z, Float64Array.from(P)];
  }
  const sym = i => ELEMENTS[doc.m.z[i]]?.[0] || 'X';
  const kb = (a, b) => a < b ? `${a}-${b}` : `${b}-${a}`;
  const feS = z => z.includes(16) && z.includes(26) && (z.includes(42) || z.indexOf(26) !== z.lastIndexOf(26)); // 含硫，且有两个铁或一铁一钼
  function rebuild(fit) {
    if (!doc) return; const { z, xyz, own } = structure(), n = z.length, e = doc.ed;
    let bonds = doc.data.bonds && !own && doc.data.frames.length === 1 ? doc.data.bonds.map(b => [...b]) : bondList(z, xyz, S.tol, true);
    if (S.noFeFe && feS(z)) bonds = bonds.filter(b => { const p = z[b[0]], q = z[b[1]]; return !(p === 26 && (q === 26 || q === 42) || p === 42 && q === 26); }); // 铁硫簇默认不画 Fe–Fe、Mo–Fe 键；手动连的键在下一行加回
    if (Object.keys(e.bonds).length) { bonds = bonds.filter(b => !(kb(b[0], b[1]) in e.bonds)); for (const [k, o] of Object.entries(e.bonds)) if (o) { const [a, b] = k.split('-').map(Number); if (b < n) bonds.push([a, b, o]); } }
    const nb = Array.from({ length: n }, () => []); for (const b of bonds) { nb[b[0]].push(b[1]); nb[b[1]].push(b[0]); }
    if (doc.data.bonds) for (const b of bonds) if (b[2] > 1 && !b[4]) b[4] = ring(nb, b[0], b[1]);
    const hide = new Set(e.hide), hidH = i => z[i] === 1 && (S.hyd === 'none' || (S.hyd === 'polar' && nb[i].length > 0 && nb[i].every(j => z[j] === 6)));
    const m = doc.m = { z, xyz, bonds, nb, visible: i => !hide.has(i) && !hidH(i), color: i => e.color[i] || view.elementColor(ELEMENTS[z[i]]?.[0] || 'X', z[i]), radius: () => 1, cell: doc.data.cell };
    if (S.hbond && n < 4000) { m.hb = []; for (let h = 0; h < n; h++) if (z[h] === 1 && [7, 8, 9].includes(z[nb[h][0]])) for (let a = 0; a < n; a++) if ([7, 8, 9].includes(z[a]) && a !== nb[h][0]) { const v = q => [0, 1, 2].map(k => xyz[3 * q + k] - xyz[3 * h + k]), A = v(a), D = v(nb[h][0]), r = Math.hypot(...A); if (r < 2.5 && (A[0] * D[0] + A[1] * D[1] + A[2] * D[2]) / r / Math.hypot(...D) < -.5) m.hb.push([h, a]); } }
    const ch = doc.data.charges; m.labels = []; if (S.label !== 'none') for (let i = 0; i < n; i++) if (m.visible(i) && !(S.labelNoCH && (z[i] === 6 || z[i] === 1))) { const s = ELEMENTS[z[i]]?.[0] || 'X', t = { el: s, num: i + 1, both: s + (i + 1), chg: ch?.[i]?.toFixed(3) }[S.label]; if (t !== undefined) m.labels.push([i, String(t)]); }
    if (doc.mode >= 0 && X.arrows) { const v = doc.data.modes[doc.mode].vec, k = 1.6 * X.amp / .5 / maxDisp(v); m.arrows = z.map ? Array.from(z, (_, i) => [i, [0, 1, 2].map(q => v[3 * i + q] * k)]) : []; }
    view.st = S; m.measures = measures(xyz); view.sel = doc.sel; view.build(m); if (fit) view.fit(true); header(); pickBar(); view.background(); $('undo').disabled = !doc.undo.length;
  }
  const maxDisp = v => { let m = 1e-9; for (let i = 0; i < v.length; i += 3) m = Math.max(m, Math.hypot(v[i], v[i + 1], v[i + 2])); return m; };
  function geom(at, x) {
    const v = (a, b) => [0, 1, 2].map(k => x[3 * at[b] + k] - x[3 * at[a] + k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n = a => Math.hypot(...a), D = 180 / Math.PI;
    if (at.length === 2) return n(v(0, 1)).toFixed(3) + ' Å'; if (at.length === 3) { const a = v(1, 0), b = v(1, 2); return (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / n(a) / n(b)))) * D).toFixed(1) + '°'; }
    const a = v(0, 1), b = v(1, 2), c = v(2, 3), p = cr(a, b), q = cr(b, c); return (Math.atan2(dot(cr(p, q), b) / n(b), dot(p, q)) * D).toFixed(1) + '°';
  }
  const measures = x => doc.ed.meas.filter(a => a.every(i => i < x.length / 3)).map(at => ({ at, text: geom(at, x) }));
  function formula(z) { const c = {}; for (const i of z) { const s = ELEMENTS[i]?.[0] || 'X'; c[s] = (c[s] || 0) + 1; } const met = e => (ELEMENTS[Z_OF[e.toLowerCase()]]?.[1] || 0) > 1.2 && e !== 'I' ? 0 : 1, o = Object.keys(c).sort((a, b) => !c.C && met(a) !== met(b) ? met(a) - met(b) : c.C ? (a === 'C' ? -1 : b === 'C' ? 1 : a === 'H' ? -1 : b === 'H' ? 1 : a < b ? -1 : 1) : a < b ? -1 : 1); return o.map(k => k + (c[k] > 1 ? `<sub>${c[k]}</sub>` : '')).join(''); }
  function header() {
    const d = doc.data, f = d.frames[doc.fi]; $('formula').innerHTML = formula(doc.m.z);
    $('meta').textContent = [d.format, `${doc.m.z.length} 个原子`, d.charge !== undefined && `电荷 ${d.charge}，多重度 ${d.mult ?? '?'}`, f.energy !== undefined && `E = ${f.energy.toFixed(6)}`, d.frames.length > 1 && `第 ${doc.fi + 1}/${d.frames.length} 帧`, doc.at && `${doc.at} 已刷新`].filter(Boolean).map(tr).join(' · ');
  }

  // ---------- 编辑与撤销 ----------
  function edit(fn) { doc.undo.push(JSON.stringify(doc.ed)); if (doc.undo.length > 100) doc.undo.shift(); fn(doc.ed); rebuild(); if (tab === 'atoms') panels(); }
  function undo() { if (!doc?.undo.length) return toast('没有可撤销的操作'); doc.ed = JSON.parse(doc.undo.pop()); rebuild(); if (tab === 'atoms') panels(); }
  function pickBar() {
    const s = doc.sel, el = $('pick'); el.hidden = !s.length; if (!s.length) return; const n = s.map(i => `${sym(i)}${i + 1}`).join('–'), k = s.length, b = k === 2 && doc.m.bonds.find(b => kb(b[0], b[1]) === kb(...s));
    el.innerHTML = `<span>${k > 6 ? `已选 ${k} 个原子` : n}</span>${k >= 2 && k <= 4 ? `<b>${geom(s, view.m.cur)}</b><button data-a="pin">标到图上</button>` : ''}${k === 2 ? `<button data-a="bond"${b ? '' : ' title="Ctrl+B"'}>${b ? '改键级' : '连键'}</button>${b ? '<button data-a="cut" title="Ctrl+B">断键</button>' : ''}` : ''}<label class="c">颜色 <input type="color" id="selcol" aria-label="所选原子颜色" value="${doc.m.color(s[k - 1])}"></label><button data-a="hide">隐藏</button><button data-a="clear" title="Esc">取消</button>`; localize(el);
    $('selcol').onchange = e => { const v = e.target.value; edit(d => s.forEach(i => d.color[i] = v)); };
  }
  function toggleBond() { // Ctrl/⌘+B：有键断开，没键连上；重新连上时恢复断开前的键级
    const s = doc.sel; if (s.length !== 2) return toast('先点选两个原子，再按 Ctrl+B'); const k = kb(...s), b = doc.m.bonds.find(b => kb(b[0], b[1]) === k);
    edit(d => { if (b) { (d.was ??= {})[k] = b[2]; d.bonds[k] = 0; } else d.bonds[k] = d.was?.[k] || 1; }); view.halos(doc.sel); pickBar(); toast(b ? '已断键' : '已连键');
  }
  $('pick').onclick = e => {
    const a = e.target.dataset?.a, s = [...doc.sel]; if (!a) return;
    if (a === 'clear') doc.sel = []; if (a === 'pin') { doc.sel = []; edit(d => d.meas.push(s)); } if (a === 'hide') { doc.sel = []; edit(d => d.hide.push(...s)); } if (a === 'cut') return toggleBond();
    if (a === 'bond') { const b = doc.m.bonds.find(b => kb(b[0], b[1]) === kb(...s)); if (!b) return toggleBond(); const o = { 1: 1.5, 1.5: 2, 2: 3, 3: 1 }[S.order ? b[2] : 1]; if (!S.order && b) { S.order = true; save(); } edit(d => d.bonds[kb(...s)] = o); }
    view.halos(doc.sel); pickBar();
  };

  // ---------- 轨道 ----------
  let worker, job = 0, busy = false, queued = null, orbDone = null;
  const GRID = { low: .4, mid: .22, high: .16 };
  const homo = sp => { const M = doc.data.orb.mos; let b = -1; M.forEach((m, i) => { if (m.spin === sp && m.occ > (M.some(q => q.spin === 'b') ? .5 : .99) && (b < 0 || m.e >= M[b].e)) b = i; }); return b; };
  function mkWorker() { worker = new Worker(URL.createObjectURL(new Blob([`(${gridWorker})()`], { type: 'text/javascript' }))); worker.onmessage = ({ data: r }) => { busy = false; if (queued) { const q = queued; queued = null; return send(q); } if (r.id !== job) return; if (r.err) return toast('轨道计算失败：' + r.err, true); doc.lobes = [r.a, r.b]; doc.ost = r.st; view.setOrbital(doc.lobes); orbNote(); orbDone?.(); }; worker.onerror = e => { busy = false; toast('轨道计算失败：' + e.message, true); }; }
  function send(q) { if (!worker) mkWorker(); if (busy) { queued = q; return; } busy = true; worker.postMessage(q); }
  function orbHide() { job++; queued = null; view.setOrbital(null); $('orbbar').hidden = true; }
  function pickOrb(k) {
    const d = doc.data; if (k === null || k === undefined || k < 0) { doc.orbKey = null; orbHide(); orbMark(); return; } const fresh = doc.orbKey !== k; doc.orbKey = k; const base = `${doc.id}r${doc.rev || 0}`;
    if (d.cube) { const g = d.cube; if (fresh || doc.iso === undefined) { let mx = 0, mn = 0; for (const v of g.grids[k]) { if (v > mx) mx = v; if (v < mn) mn = v; } doc.isoMax = Math.max(mx, -mn); if (doc.iso === undefined) doc.iso = mn > -.02 * mx ? Math.min(.02, mx / 5) : Math.min(S.iso, doc.isoMax / 4); } send({ id: ++job, key: `${base}/c${k}`, grid: g.grids[k], dim: g.dim, org: g.org, ax: g.ax, iso: doc.iso }); }
    else {
      const o = d.orb, mo = o.mos[k]; doc.iso ??= S.iso; let h = GRID[S.grid], q = 0; const f = d.frames[0], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < f.xyz.length; i++) { lo[i % 3] = Math.min(lo[i % 3], f.xyz[i] / BOHR); hi[i % 3] = Math.max(hi[i % 3], f.xyz[i] / BOHR); } const mg = 7.5, L = lo.map((v, i) => hi[i] - v + 2 * mg); h = Math.max(h, Math.cbrt(L[0] * L[1] * L[2] / 1.2e7));
      const shells = []; for (const s of o.shells) { const mono = new Map(); for (const c of s.comps) { const a = mo.c[q++]; if (Math.abs(a) > 1e-7) for (const [i, j, l, v] of c) { const t = [i, j, l].join(); mono.set(t, (mono.get(t) || 0) + a * v); } } if (mono.size) shells.push({ c: s.c, l: s.l, ex: s.ex, co: s.co, mono: [...mono].map(([t, v]) => [...t.split(',').map(Number), v]) }); }
      send({ id: ++job, key: `${base}/m${k}/${h.toFixed(3)}`, shells, orgB: lo.map(v => v - mg), h, dim: L.map(v => Math.ceil(v / h) + 1), iso: doc.iso });
    }
    orbBar(); orbMark();
  }
  const orbName = k => { const d = doc.data; if (d.cube) return d.cube.labels[k]; const M = d.orb.mos, m = M[k], un = M.some(q => q.spin === 'b'), L = M.map((q, i) => i).filter(i => M[i].spin === m.spin).sort((a, b) => M[a].e - M[b].e), h = L.indexOf(homo(m.spin)), p = L.indexOf(k) - h; return (un ? { a: 'α ', b: 'β ' }[m.spin] : '') + (h < 0 ? `#${k + 1}` : p === 0 ? 'HOMO' : p === 1 ? 'LUMO' : p < 0 ? `HOMO${p}` : `LUMO+${p - 1}`); };
  function orbBar() { const k = doc.orbKey, m = doc.data.orb?.mos[k], el = $('orbbar'); el.hidden = false; el.innerHTML = `<button data-o="-1" aria-label="上一条轨道" title="↓">‹</button><b>${esc(orbName(k))}${m ? `<br><small>${(m.e * HA).toFixed(2)} eV</small>` : ''}</b><button data-o="1" aria-label="下一条轨道" title="↑">›</button><button data-o="x">隐藏</button>`; localize(el); }
  $('orbbar').onclick = e => { const o = e.target.dataset?.o; if (o === 'x') pickOrb(null); else if (o) step(+o); };
  function step(n) { const d = doc.data, N = d.cube ? d.cube.grids.length : d.orb?.mos.length; if (!N) return; if (doc.orbKey == null) return pickOrb(d.orb ? homo('a') : 0); if (d.cube) return pickOrb((doc.orbKey + n + N) % N); const M = d.orb.mos, L = M.map((_, i) => i).filter(i => M[i].spin === M[doc.orbKey].spin).sort((a, b) => M[a].e - M[b].e), t = L[L.indexOf(doc.orbKey) + n]; if (t !== undefined) pickOrb(t); }
  function orbNote() { const e = $('orbnote'); if (!e || !doc.ost) return; const s = doc.ost, t = []; if (doc.data.orb) { t.push(`格点积分 ∫ψ² = ${s.norm.toFixed(3)}`); if (Math.abs(s.norm - 1) > .05) t.push('和 1 相差较大：内层轨道需要更细的网格；价层轨道出现这种情况时请核对文件'); } if (s.edge > doc.iso) t.push('等值面碰到了网格边界，外侧会被截断，请调大等值'); if (!doc.lobes[0].i.length && !doc.lobes[1].i.length) t.push('这个等值下没有曲面，请调小等值'); e.textContent = t.map(tr).join(LANG === 'en' ? '. ' : '。'); e.classList.toggle('warn', t.length > (doc.data.orb ? 1 : 0)); }
  function orbMark() { document.querySelectorAll('#p-orb .list button').forEach(b => { const on = +b.dataset.k === doc.orbKey; b.setAttribute('aria-pressed', on); if (on) { const l = b.parentNode; if (b.offsetTop < l.scrollTop || b.offsetTop > l.scrollTop + l.clientHeight - 30) l.scrollTop = b.offsetTop - l.clientHeight / 2; } }); }

  // ---------- 动画 ----------
  let play = null; // {kind:'vib'|'traj', t}
  function stop() { play = null; if (doc?.mode >= 0) { doc.mode = -1; rebuild(); } }
  function vib(k) { if (doc.mode === k) { stop(); return panels(); } const last = doc.data.frames.length - 1; if (doc.fi !== last) doc.fi = last; if (doc.pack) doc.pack = 'asym'; doc.mode = k; play = { kind: 'vib', t: 0 }; orbHide(); rebuild(); panels(); }
  function setFrame(i) { doc.fi = Math.max(0, Math.min(doc.data.frames.length - 1, i)); rebuild(); const r = $('fr'); if (r) { r.value = doc.fi + 1; r.nextElementSibling.textContent = doc.fi + 1; } plot(); }
  function plot() {
    const el = $('plot'); if (!el) return; const F = doc.data.frames, P = F.map((f, i) => [i, f.energy]).filter(p => p[1] !== undefined); if (P.length < 2) { el.style.display = 'none'; return; } const W = el.clientWidth || 290, H = 110, a = Math.min(...P.map(p => p[1])), b = Math.max(...P.map(p => p[1])), x = i => 10 + (W - 20) * i / (F.length - 1), y = e => 92 - 72 * (e - a) / (b - a || 1), c = F[doc.fi].energy;
    el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.innerHTML = `<path d="M${P.map(p => x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('L')}" fill="none" stroke="var(--ink)" stroke-width="1.8"/>${P.length < 80 ? P.map(p => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="2.6" fill="var(--ink)"/>`).join('') : ''}${c !== undefined ? `<circle cx="${x(doc.fi)}" cy="${y(c)}" r="6" fill="var(--y)" stroke="var(--ink)" stroke-width="1.8"/><text x="${Math.min(W - 60, Math.max(60, x(doc.fi)))}" y="${y(c) < 28 ? y(c) + 22 : y(c) - 11}" text-anchor="middle" font-size="13" fill="var(--ink)">${((c - a) * 627.5095).toFixed(2)} kcal/mol</text>` : ''}`;
    el.onclick = e => setFrame(Math.round((e.offsetX - 10) / (W - 20) * (F.length - 1)));
  }

  // ---------- 面板 ----------
  const TABS = { style: '样式', orb: '轨道', anim: '动画', atoms: '原子', out: '导出' }; let tab = 'style';
  document.querySelector('nav').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" id="t-${k}" data-t="${k}" aria-controls="p-${k}">${t}</button>`).join('');
  function go(t) { tab = t; for (const k in TABS) { $('p-' + k).hidden = k !== t; $('t-' + k).setAttribute('aria-selected', k === t); } if (doc) panels(); }
  document.querySelector('nav').onclick = e => e.target.dataset.t && go(e.target.dataset.t);
  const O = (v, list) => Object.entries(list).map(([k, t]) => `<option value="${k}"${String(v) === k ? ' selected' : ''}>${t}</option>`).join('');
  const rng = (id, t, v, a, b, st, fmt = x => (+x).toFixed(2)) => `<label class="f"><span>${t}</span><input type="range" id="${id}" min="${a}" max="${b}" step="${st}" value="${v}"><output>${fmt(v)}</output></label>`;
  const sel = (id, t, v, l) => `<label class="f"><span>${t}</span><select id="${id}">${O(v, l)}</select></label>`, chk = (id, t, v) => `<label class="c k"><input type="checkbox" id="${id}"${v ? ' checked' : ''}>${t}</label>`, col = (id, t, v) => `<label class="c"><input type="color" id="${id}" value="${v}">${t}</label>`;
  // 可折叠分组，开合状态记住
  const secs = Object.assign({ look: false, label: false }, store.get('mol-sec')), sec = (k, t, h) => `<details data-sec="${k}"${secs[k] === false ? '' : ' open'}><summary>${t}</summary>${h}</details>`;
  document.querySelector('aside').addEventListener('toggle', e => { const k = e.target.dataset?.sec; if (k) { secs[k] = e.target.open; store.set('mol-sec', secs); } }, true);
  // 样式缩略图：用样式自己的颜色、半径、键粗细画一个小片段；Chemcraft 风格画 Fe–S 片段
  function thumb(p) {
    const s = { ...DEFAULT_STYLE, ...p }, fe = !!Object.keys(s.elRad).length, k = s.mode === 'space' ? 9.5 : 19;
    const A = fe ? [[26, -1.45, .5], [16, 0, -.72], [26, 1.45, .5], [0, 0, .62], [1, 1.8, -.66]] : [[8, -1.42, .42], [6, 0, -.36], [7, 1.3, .42], [1, 0, -1.16]].map(a => s.mode === 'space' ? [a[0], a[1] * .95, a[2] + .25] : a), B = fe ? [[0, 1], [1, 2], [2, 4]] : [[0, 1], [1, 2], [1, 3]];
    const X = a => 42 + a[1] * k, Y = a => (fe ? 27 : s.mode === 'space' ? 25 : 30) + a[2] * k, C = z => view.elementColor.call({ st: s }, ELEMENTS[z][0], z), R = z => k * (s.mode === 'stick' ? s.bond : s.mode === 'space' ? ELEMENTS[z][2] * s.atom : s.elRad[ELEMENTS[z][0]] ? s.elRad[ELEMENTS[z][0]] * s.atom / .28 : (z === 1 ? .825 : Math.min(ELEMENTS[z][2], 2.3)) * s.atom * .9), w = 2 * s.bond * k, o = s.outline * k * 1.3, sh = { real: 'real', metal: 'real', matte: 'matte' }[s.mat];
    const ln = (a, b, t, u, c, w) => `<path d="M${X(a) + (X(b) - X(a)) * t} ${Y(a) + (Y(b) - Y(a)) * t}L${X(a) + (X(b) - X(a)) * u} ${Y(a) + (Y(b) - Y(a)) * u}" stroke="${c}" stroke-width="${w}"/>`, bonds = B.map(([i, j]) => [A[i], A[j]]), one = s.bondColor === 'one';
    let h = o ? bonds.map(([a, b]) => ln(a, b, 0, 1, '#111', w + 2 * o)).join('') + A.map(a => `<circle cx="${X(a)}" cy="${Y(a)}" r="${R(a[0]) + o}" fill="#111"/>`).join('') : '';
    h += bonds.map(([a, b]) => one ? ln(a, b, 0, 1, s.bondHex, w) : ln(a, b, 0, .5, C(a[0]), w) + ln(a, b, .5, 1, C(b[0]), w)).join('');
    h += A.map(a => { const q = `cx="${X(a)}" cy="${Y(a)}" r="${R(a[0])}"`; return `<circle ${q} fill="${C(a[0])}"/>${sh && R(a[0]) > w * .56 ? `<circle ${q} fill="url(#th-${sh})"/>` : ''}`; }).join('');
    return `<svg viewBox="0 0 84 50" aria-hidden="true">${h}</svg>`;
  }
  const tile = (g, k, p) => { const n = g === 'cc' ? CC_NAMES[k] : k; return `<button class="tile" data-${g}="${esc(k)}" title="${esc(n)}">${thumb(p)}<span>${esc(n)}</span></button>`; }, tiles = (g, G) => Object.keys(G).map(k => tile(g, k, G[k])).join('');
  // 样式控件统一用 s-键名 做 id
  function panels() {
    if (!doc) return; const d = doc.data, P = $('p-' + tab), top = P.scrollTop; let h = '';
    if (tab === 'style') {
      const els = [...new Set(doc.m.z)].sort((a, b) => a - b);
      const mk = Object.keys(mine);
      h = sec('pre', '一键样式', `<div class="tiles">${tiles('preset', PRESETS)}</div>`) + sec('cc', 'Chemcraft 风格', `<div class="tiles">${tiles('cc', CC_STYLES)}</div>`)
        + sec('mine', '我的样式', `${mk.length ? `<div class="tiles">${mk.map(k => `<span class="mine">${tile('mine', k, mine[k])}<button data-rm="${esc(k)}" title="删除" aria-label="删除 ${esc(k)}">✕</button></span>`).join('')}</div>` : ''}<p class="note" id="stmod" hidden>当前样式已改动，再点一次它可恢复原样</p><div class="row"><button data-act="keep">存为我的样式</button><button data-act="cc">导入 Chemcraft 样式</button><button data-act="reset">恢复默认</button></div>`)
        + sec('model', '模型', `${sel('s-mode', '画法', S.mode, { ball: '球棍', stick: '棍状', space: '空间填充' })}${rng('s-atom', '原子大小', S.atom, .08, 1.2, .01)}${rng('s-bond', '键粗细', S.bond, .02, .35, .005, x => (+x).toFixed(3))}${sel('s-hyd', '氢原子', S.hyd, { all: '全部显示', polar: '隐藏 C–H 上的氢', none: '全部隐藏' })}<div class="row">${chk('s-order', '显示双键、芳香键', S.order)}${chk('s-hbond', '显示氢键', S.hbond)}${feS(doc.m.z) ? chk('s-noFeFe', 'Fe–Fe、Mo–Fe 不成键', S.noFeFe) : ''}</div>${rng('s-tol', '成键判据', S.tol, 1, 1.5, .01)}`)
        + (d.cell ? sec('cell', '晶胞', `${chk('s-cell', '显示晶胞框', S.cell)}${sel('pack', '范围', doc.pack, { asym: '文件里的原子', mol: '补全分子', cell: '填满一个晶胞' })}`) : '')
        + sec('color', '颜色', `${sel('s-palette', '配色', S.palette, { jmol: '标准 (Jmol/CPK)', soft: '柔和', mono: '灰阶碳骨架' })}<div class="row sws">${els.map(z => { const e = ELEMENTS[z]?.[0] || 'X'; return `<label class="sw"><input type="color" data-el="${e}" value="${view.elementColor(e, z)}">${e}</label>`; }).join('')}</div>${sel('s-bondColor', '键的颜色', S.bondColor, { atom: '跟随两端原子', one: '统一颜色' })}${S.bondColor === 'one' ? col('s-bondHex', '键', S.bondHex) : ''}`)
        + sec('look', '质感与光影', `${sel('s-mat', '材质', S.mat, { real: '拟真（环境反射）', matte: '哑光', metal: '金属', toon: '卡通', flat: '纯平' })}${rng('s-gloss', '光泽', S.gloss, 0, 1, .01)}${rng('s-light', '亮度', S.light, .4, 1.8, .01)}${rng('s-outline', '描边', S.outline, 0, .12, .005, x => (+x).toFixed(3))}${rng('s-fog', '远处变淡', S.fog, 0, 1, .01)}<div class="row">${chk('s-shadow', '阴影', S.shadow)}${chk('s-persp', '透视', S.persp)}${chk('s-axes', '坐标轴', S.axes)}</div>${sel('s-bg', '背景', S.bg, { auto: '跟随界面', white: '白', black: '黑', custom: '自选' })}${S.bg === 'custom' ? col('s-bgHex', '背景色', S.bgHex) : ''}`)
        + sec('label', '标签', `${sel('s-label', '内容', S.label, { none: '不显示', el: '元素', num: '编号', both: '元素和编号', ...(d.charges ? { chg: 'Mulliken 电荷' } : {}) })}${rng('s-labelSize', '字号', S.labelSize, 9, 36, 1, x => x)}<div class="row">${chk('s-labelNoCH', '不标 C 和 H', S.labelNoCH)}${col('s-labelHex', '文字颜色', S.labelHex)}</div>`);
    }
    if (tab === 'orb') {
      const o = d.orb, c = d.cube, M = o?.mos;
      const rows = (L, un) => { const H = L.filter(i => M[i].occ > (un ? .5 : .99)), hi = H.length ? Math.max(...H.map(i => M[i].e)) : null; const T = [...L].sort((a, b) => M[b].e - M[a].e); let gap = false; return T.map(i => { let g = ''; if (!gap && hi !== null && M[i].e <= hi && M[i].occ > .4) { gap = true; const u = L.filter(q => M[q].occ < .5).map(q => M[q].e); if (u.length && Math.min(...u) > hi) g = `<div class="gap">能隙 ${((Math.min(...u) - hi) * HA).toFixed(2)} eV</div>`; } return `${g}<button data-k="${i}"${M[i].occ < .5 ? ' class="un"' : ''}><span>${orbName(i).replace(/^[αβ] /, '')}</span><span>${+M[i].occ.toFixed(2)}</span><span>${(M[i].e * HA).toFixed(3)} eV</span></button>`; }).join(''); };
      if (o) { const un = M.some(m => m.spin === 'b'), ix = s => M.map((_, i) => i).filter(i => M[i].spin === s); h = `<div class="seg"><button data-orb="homo">HOMO</button><button data-orb="lumo">LUMO</button><button data-orb="none">不显示</button></div><h2>${un ? 'α 轨道' : '分子轨道（占据数，能量）'}</h2><div class="list">${rows(ix('a'), un)}</div>${un ? `<h2>β 轨道</h2><div class="list">${rows(ix('b'), un)}</div>` : ''}<p class="note">按 ↑ ↓ 键逐条切换</p>`; }
      else if (c) h = `<h2>体数据</h2><div class="list">${c.labels.map((l, i) => `<button data-k="${i}" style="grid-template-columns:1fr">${esc(l)}</button>`).join('')}</div>`;
      else if (d.moe?.a.length) { const f = (A, t) => { if (!A.length) return ''; const oc = A.filter(x => x.occ > 0), vi = A.filter(x => !(x.occ > 0)), a = oc.length ? oc[oc.length - 1].e : 0; return `<h2>${t}</h2><div class="list">${[...A.map((x, i) => [x, i])].reverse().map(([x, i]) => `${i === oc.length - 1 && vi.length ? `<div class="gap">能隙 ${((vi[0].e - a) * HA).toFixed(2)} eV</div>` : ''}<button disabled${x.occ > 0 ? '' : ' class="un"'}><span>${i < oc.length ? (i === oc.length - 1 ? 'HOMO' : `HOMO${i - oc.length + 1}`) : (i === oc.length ? 'LUMO' : `LUMO+${i - oc.length}`)}</span><span>${x.occ}</span><span>${(x.e * HA).toFixed(3)} eV</span></button>`).join('')}</div>`; }; h = f(d.moe.a, d.moe.b.length ? 'α 轨道能量' : '轨道能量') + f(d.moe.b, 'β 轨道能量') + HELP; }
      else h = HELP;
      if (o || c) h += `<h2>等值面</h2><label class="f"><span>等值</span><input type="range" id="iso" min="-4" max="${Math.log10(Math.max(.3, (doc.isoMax || .3) * .95)).toFixed(3)}" step=".01" value="${Math.log10(doc.iso || S.iso)}"><output>${(+(doc.iso || S.iso)).toPrecision(2)}</output></label>${sel('s-orbStyle', '画法', S.orbStyle, { glass: '半透明', solid: '实体', wire: '网格线' })}${S.orbStyle === 'glass' ? rng('s-orbOp', '不透明度', S.orbOp, .1, 1, .01) : ''}${o ? sel('s-grid', '精细度', S.grid, { low: '快', mid: '标准', high: '精细' }) : ''}<div class="row">${col('s-pos', '正', S.pos)}${col('s-neg', '负', S.neg)}${chk('s-orbSwap', '对调正负', S.orbSwap)}</div><p class="note" id="orbnote"></p>${d.convention && d.convention !== '标准' ? `<p class="note">已按 ${d.convention} 的 molden 约定换算系数</p>` : ''}`;
    }
    if (tab === 'anim') {
      const F = d.frames; if (F.length > 1) h += `<h2>结构序列</h2><label class="f"><span>帧</span><input type="range" id="fr" min="1" max="${F.length}" value="${doc.fi + 1}"><output>${doc.fi + 1}</output></label><div class="row"><button data-act="first">首帧</button><button data-act="traj" class="pri">${play?.kind === 'traj' ? '暂停' : '播放'}</button><button data-act="last">末帧</button></div><svg id="plot" role="img" aria-label="各帧能量"></svg>`;
      if (d.modes) h += `<h2>振动模式</h2><div class="list">${d.modes.map((m, i) => `<button data-m="${i}" aria-pressed="${doc.mode === i}"><span>模式 ${i + 1}</span><span></span><span>${m.freq < 0 ? Math.abs(m.freq).toFixed(1) + 'i' : m.freq.toFixed(1)} cm⁻¹${m.ir !== undefined ? ` · ${m.ir.toFixed(1)}` : ''}</span></button>`).join('')}</div><p class="note">点一下播放，再点停止。${d.modes[0].ir !== undefined ? '右侧是红外强度，单位 km/mol。' : ''}</p>${rng('x-amp', '振幅', X.amp, .1, 1.5, .05)}${chk('x-arrows', '显示位移箭头', X.arrows)}`;
      h += h ? rng('x-speed', '速度', X.speed, .2, 3, .1, x => (+x).toFixed(1) + '×') : '<h2>没有动画数据</h2><p class="note">打开多帧 XYZ、优化或扫描的 Gaussian/ORCA 输出，可以播放结构变化；打开频率计算的输出，可以播放振动模式。</p>';
    }
    if (tab === 'atoms') {
      const e = doc.ed, z = doc.m.z, x = doc.m.xyz; h = `<h2>测量</h2><p class="note">在图中依次点原子：2 个得键长，3 个得键角，4 个得二面角。</p>${e.meas.length ? `<div class="list">${e.meas.map((a, i) => `<button data-del="${i}" title="点击删除" style="grid-template-columns:1fr auto"><span>${a.map(q => sym(q) + (q + 1)).join('–')}</span><span>${geom(a, x)}  ✕</span></button>`).join('')}</div>` : ''}<h2>按编号或元素选择</h2><div class="row"><input type="text" id="selq" placeholder="例如 1-6, 9, Fe" style="flex:1"><button data-act="selq">选择</button></div><div class="row">${e.hide.length ? `<button data-act="unhide">显示隐藏的 ${e.hide.length} 个原子</button>` : ''}${Object.keys(e.color).length ? '<button data-act="uncolor">清除单独上色</button>' : ''}${Object.keys(e.bonds).length ? '<button data-act="unbond">恢复自动成键</button>' : ''}</div><h2>坐标 (Å)</h2><div class="list">${Array.from(z).slice(0, 1500).map((q, i) => `<button data-at="${i}" style="grid-template-columns:3.6em 1fr 1fr 1fr" aria-pressed="${doc.sel.includes(i)}"><span>${ELEMENTS[q]?.[0] || 'X'}${i + 1}</span>${[0, 1, 2].map(k => `<span style="text-align:right">${x[3 * i + k].toFixed(3)}</span>`).join('')}</button>`).join('')}</div>${z.length > 1500 ? '<p class="note">只列出前 1500 个原子</p>' : ''}`;
    }
    if (tab === 'out') h = `<h2>图片</h2>${sel('x-fmt', '格式', X.fmt, { png: 'PNG', jpg: 'JPG', webp: 'WebP', svg: 'SVG 矢量（不含轨道）' })}${X.fmt === 'svg' ? '' : sel('x-width', '画布宽度', X.width, { 1200: '1200 像素', 2400: '2400 像素', 3600: '3600 像素', 4800: '4800 像素', 7200: '7200 像素' })}${X.fmt === 'png' ? sel('x-dpi', '分辨率标记', X.dpi, { 144: '144 dpi', 300: '300 dpi', 600: '600 dpi' }) : ''}${sel('x-bg', '背景', X.bg, { ...(X.fmt === 'jpg' ? {} : { none: '透明' }), white: '白色', view: '和视图相同' })}${X.fmt === 'svg' ? '' : chk('x-trim', '裁掉四周空白', X.trim)}<div class="row"><button class="pri" data-act="img">保存图片</button>${X.fmt === 'svg' ? '' : '<button data-act="copyimg">复制图片</button>'}</div>
      <h2>坐标与输入文件</h2>${sel('x-cfmt', '格式', X.cfmt, { xyz: 'XYZ', ...(d.frames.length > 1 ? { traj: 'XYZ（全部帧）' } : {}), gjf: 'Gaussian 输入 (.gjf)', inp: 'ORCA 输入 (.inp)', mol: 'MOL (V2000)', pdb: 'PDB', tm: 'Turbomole coord' })}${X.cfmt === 'gjf' ? `<label class="f"><span>计算设置</span><input type="text" id="x-route" value="${esc(X.route)}"></label>` : ''}${X.cfmt === 'inp' ? `<label class="f"><span>计算设置</span><input type="text" id="x-orca" value="${esc(X.orca)}"></label>` : ''}${/gjf|inp/.test(X.cfmt) ? `<label class="f"><span>核数</span><input type="number" id="x-nproc" min="1" max="512" value="${X.nproc}"></label><label class="f"><span>内存 (GB)</span><input type="number" id="x-mem" min="1" max="4000" value="${X.mem}"></label>` : ''}${chk('x-onlyVis', '只导出可见原子', X.onlyVis)}<textarea id="txt" readonly aria-label="导出内容预览"></textarea><div class="row"><button class="pri" data-act="txt">保存文件</button><button data-act="copy">复制文本</button></div>`;
    P.innerHTML = h; localize(P); P.scrollTop = top; markStyle(); if (tab === 'orb') { orbNote(); orbMark(); } if (tab === 'anim') plot(); if (tab === 'out') $('txt').value = coords();
  }
  const HELP = `<h2>怎样看到轨道图形</h2><p class="note">图形需要基组和轨道系数，下面几种文件里才有：</p><p class="note"><b>Gaussian</b>：运行 <code>formchk 名称.chk</code>，打开得到的 .fchk</p><p class="note"><b>ORCA</b>：运行 <code>orca_2mkl 名称 -molden</code>，打开得到的 .molden.input</p><p class="note"><b>其他程序</b>：导出 .molden 或 .cube</p>`;

  $('p-orb').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; if (b.dataset.k) return pickOrb(+b.dataset.k === doc.orbKey ? null : +b.dataset.k); const o = b.dataset.orb; if (o === 'none') pickOrb(null); if (o === 'homo') pickOrb(homo('a')); if (o === 'lumo') { pickOrb(homo('a')); step(1); } });
  document.querySelector('aside').addEventListener('input', e => {
    const t = e.target, id = t.id || '', [pre, key] = [id.slice(0, 2), id.slice(2)], v = t.type === 'checkbox' ? t.checked : t.type === 'range' || t.type === 'number' ? +t.value : t.value; const out = t.type === 'range' && t.nextElementSibling;
    if (t.dataset.el) { S.elColor = { ...S.elColor, [t.dataset.el]: v }; save(); return rebuild(); }
    if (id === 'iso') { doc.iso = 10 ** v; if (doc.data.orb) S.iso = doc.iso; out.textContent = doc.iso.toPrecision(2); save(); if (doc.orbKey != null) pickOrb(doc.orbKey); return; }
    if (id === 'fr') { play = null; return setFrame(v - 1); } if (id === 'pack') { doc.pack = v; doc.sel = []; return rebuild(true); }
    if (pre === 's-') {
      S[key] = v; save(); if (out) out.textContent = key === 'labelSize' ? v : v.toFixed(/bond|outline/.test(key) ? 3 : 2);
      if (key === 'grid') { if (doc.orbKey != null) pickOrb(doc.orbKey); } else if (/^(orb|pos|neg)/.test(key)) view.setOrbital(doc.orbKey != null ? doc.lobes : null); else if (/^(persp|light|fog|bg|axes|labelSize|labelHex)/.test(key)) view.dirty = true; else { rebuild(); if (/^(mat|gloss|shadow)$/.test(key) && doc.orbKey != null) view.setOrbital(doc.lobes); }
      if (key === 'mode') { S.atom = v === 'space' ? 1 : S.atom > .6 ? .28 : S.atom; rebuild(); } if (t.tagName === 'SELECT') panels();
    }
    if (pre === 'x-') { X[key] = /^(width|dpi)$/.test(key) ? +v : v; if (key === 'fmt' && v === 'jpg' && X.bg === 'none') X.bg = 'white'; save(); if (out) out.textContent = key === 'speed' ? v.toFixed(1) + '×' : v.toFixed(2); if (key === 'arrows' || (key === 'amp' && X.arrows)) rebuild(); if (t.tagName === 'SELECT') panels(); else if (tab === 'out') $('txt').value = coords(); }
  });
  document.querySelector('aside').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const D = b.dataset, a = D.act;
    for (const [g, G] of Object.entries(groups())) if (D[g]) { setCur([g, D[g]]); apply(G[D[g]]); } if (a === 'cc') pickFiles();
    if (D.rm) { delete mine[D.rm]; store.set('mol-presets', mine); panels(); toast(`已删除“${D.rm}”`); }
    if (a === 'keep') { let i = 1; while (mine['我的样式 ' + i]) i++; mine['我的样式 ' + i] = JSON.parse(JSON.stringify(S)); setCur(['mine', '我的样式 ' + i]); store.set('mol-presets', mine); panels(); toast(`已保存为“我的样式 ${i}”，点旁边的 ✕ 可以删除`); }
    if (a === 'reset') { for (const k in S) delete S[k]; S.elRad = {}; setCur(null); apply(JSON.parse(JSON.stringify(DEFAULT_STYLE))); }
    if (D.m) vib(+D.m); if (D.del) edit(d => d.meas.splice(+D.del, 1));
    if (D.at) { toggle(+D.at); }
    if (a === 'first') setFrame(0); if (a === 'last') setFrame(1e9); if (a === 'traj') { if (play?.kind === 'traj') play = null; else { if (doc.mode >= 0) stop(); orbHide(); if (doc.fi === doc.data.frames.length - 1) doc.fi = 0; play = { kind: 'traj', t: doc.fi }; } panels(); }
    if (a === 'unhide') edit(d => d.hide = []); if (a === 'uncolor') edit(d => d.color = {}); if (a === 'unbond') edit(d => d.bonds = {});
    if (a === 'selq') query(); if (a === 'img') image(X); if (a === 'copyimg') copyImage(); if (a === 'txt') saveFile(base() + { xyz: '.xyz', traj: '_traj.xyz', gjf: '.gjf', inp: '.inp', mol: '.mol', pdb: '.pdb', tm: '.coord' }[X.cfmt], coords()); if (a === 'copy') copy(coords());
  });
  $('p-atoms').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'selq') query(); });
  function query() { const s = new Set(), z = doc.m.z; for (const p of $('selq').value.split(/[\s,，、]+/)) { const m = /^(\d+)(?:[-–](\d+))?$/.exec(p); if (m) for (let i = +m[1]; i <= Math.min(z.length, +(m[2] || m[1])); i++) { if (i > 0) s.add(i - 1); } else if (p) { const k = Z_OF[p.toLowerCase()]; for (let i = 0; i < z.length; i++) if (z[i] === k) s.add(i); } } if (!s.size) return toast('没有符合条件的原子'); doc.sel = [...s]; view.halos(doc.sel); pickBar(); }
  function toggle(i) { const k = doc.sel.indexOf(i); if (k >= 0) doc.sel.splice(k, 1); else doc.sel.push(i); view.halos(doc.sel); pickBar(); document.querySelectorAll('[data-at]').forEach(b => b.setAttribute('aria-pressed', doc.sel.includes(+b.dataset.at))); }

  // ---------- 导出 ----------
  const base = () => tr(doc.name).replace(/\.(txt|molden|input|xyz|log|out|gjf|com|fchk|cube|cub|cif|pdb|mol2?|sdf|inp)$/i, '').replace(/\.molden$/i, '') || 'molecule';
  function coords() {
    const { z, xyz: x } = doc.m, d = doc.data, I = Array.from(z, (_, i) => i).filter(i => !X.onlyVis || doc.m.visible(i)), E = i => ELEMENTS[z[i]]?.[0] || 'X', f = (v, w = 14, p = 8) => (Math.abs(v) < .5 * 10 ** -p ? 0 : v).toFixed(p).padStart(w), L = I.map(i => `${E(i).padEnd(3)}${f(x[3 * i])}${f(x[3 * i + 1])}${f(x[3 * i + 2])}`).join('\n'), q = d.charge ?? 0;
    let ne = -q; for (const i of I) ne += z[i]; const mult = d.mult ?? (ne % 2 ? 2 : 1), fr = d.frames[doc.fi], title = base().replace(/[^\x20-\x7e]/g, '') || 'molecule';
    switch (X.cfmt) {
      case 'traj': if (d.frames.length > 1) return d.frames.map(F => `${F.z.length}\n${F.energy !== undefined ? `energy: ${F.energy}` : ''}\n${F.z.map((a, i) => `${(ELEMENTS[a]?.[0] || 'X').padEnd(3)}${f(F.xyz[3 * i])}${f(F.xyz[3 * i + 1])}${f(F.xyz[3 * i + 2])}`).join('\n')}`).join('\n') + '\n';
      case 'xyz': return `${I.length}\n${title}${fr.energy !== undefined ? ` energy: ${fr.energy}` : ''}\n${L}\n`;
      case 'gjf': return `%nprocshared=${X.nproc}\n%mem=${X.mem}GB\n%chk=${title.replace(/\s/g, '_')}.chk\n${X.route}\n\n${title}\n\n${q} ${mult}\n${L}\n\n`;
      case 'inp': return `${X.orca}\n%pal nprocs ${X.nproc} end\n%maxcore ${Math.floor(X.mem * 1024 * .75 / X.nproc)}\n\n* xyz ${q} ${mult}\n${L}\n*\n`;
      case 'mol': { const at = new Map(I.map((i, k) => [i, k + 1])), B = doc.m.bonds.filter(b => at.has(b[0]) && at.has(b[1])); if (I.length > 999 || B.length > 999) return tr('# MOL V2000 最多 999 个原子，请改用 XYZ 或 PDB'); const n3 = v => String(v).padStart(3); return `${title}\n  viewer\n\n${n3(I.length)}${n3(B.length)}  0  0  0  0  0  0  0  0999 V2000\n${I.map(i => `${f(x[3 * i], 10, 4)}${f(x[3 * i + 1], 10, 4)}${f(x[3 * i + 2], 10, 4)} ${E(i).padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`).join('\n')}\n${B.map(b => `${n3(at.get(b[0]))}${n3(at.get(b[1]))}${n3(b[2] === 1.5 ? 4 : b[2])}  0`).join('\n')}${B.length ? '\n' : ''}M  END\n`; }
      case 'pdb': { const at = new Map(I.map((i, k) => [i, k + 1])); return `TITLE     ${title}\n${I.map((i, k) => `HETATM${String((k + 1) % 1e5).padStart(5)} ${(E(i).length > 1 ? E(i).toUpperCase() : ' ' + E(i)).padEnd(4)} MOL A   1    ${f(x[3 * i], 8, 3)}${f(x[3 * i + 1], 8, 3)}${f(x[3 * i + 2], 8, 3)}  1.00  0.00          ${E(i).toUpperCase().padStart(2)}`).join('\n')}\n${I.length < 1e5 ? doc.m.bonds.filter(b => at.has(b[0]) && at.has(b[1])).map(b => `CONECT${String(at.get(b[0])).padStart(5)}${String(at.get(b[1])).padStart(5)}\n`).join('') : ''}END\n`; }
      case 'tm': return `$coord\n${I.map(i => `${f(x[3 * i] / BOHR, 20, 12)}${f(x[3 * i + 1] / BOHR, 20, 12)}${f(x[3 * i + 2] / BOHR, 20, 12)}  ${E(i).toLowerCase()}`).join('\n')}\n$end\n`;
    }
  }
  const copy = t => (NATIVE ? NATIVE.copyText(t) : navigator.clipboard.writeText(t)).then(() => toast('已复制')).catch(() => { go('out'); $('txt').focus(); $('txt').select(); toast('浏览器不允许自动复制，文本已选中，请按 ⌘C'); });
  async function saveFile(name, data) {
    if (NATIVE) try { if (await NATIVE.save(name, data)) toast(`已保存 ${name}`); return; } catch (e) { return toast(`没有保存成功：${e.message}`, true); }
    const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3e4); toast(`已保存 ${name}`);
  }
  async function makeImage(o) {
    if (o.fmt === 'svg') return new Blob([view.svg(o.bg === 'none' ? null : o.bg === 'white' ? '#ffffff' : view.background())], { type: 'image/svg+xml' });
    const c = view.image(+o.width, { trim: o.trim, bg: o.bg === 'none' ? null : o.bg === 'white' ? '#ffffff' : view.background() }), b = await new Promise(r => c.toBlob(r, { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[o.fmt], .95)); if (!b) throw Error('图片太大，浏览器无法编码'); return o.fmt === 'png' ? pngWithDpi(b, +o.dpi) : b;
  }
  async function image(o) { try { const orb = doc.orbKey != null ? '_' + orbName(doc.orbKey).replace(/[^\w+α-ω-]+/g, '') : ''; const b = await makeImage(o); await saveFile(`${base()}${orb}.${o.fmt === 'webp' && b.type !== 'image/webp' ? 'png' : o.fmt}`, b); } catch (e) { toast(e.message, true); } }
  function copyImage() { if (NATIVE) return makeImage({ ...X, fmt: 'png' }).then(NATIVE.copyImage).then(() => toast('图片已复制'), e => toast(e.message, true)); try { navigator.clipboard.write([new ClipboardItem({ 'image/png': makeImage({ ...X, fmt: 'png' }) })]).then(() => toast('图片已复制')).catch(() => toast('这个页面不允许复制图片，请用“保存图片”', true)); } catch { toast('这个浏览器不支持复制图片，请用“保存图片”', true); } }

  // ---------- 交互 ----------
  function pointer(c) {
    const P = new Map(); let moved = 0, start;
    c.onpointerdown = e => { c.setPointerCapture(e.pointerId); P.set(e.pointerId, e); if (P.size === 1) { moved = 0; start = e; } };
    c.onpointermove = e => { const o = P.get(e.pointerId); if (!o) return; const dx = e.clientX - o.clientX, dy = e.clientY - o.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (P.size === 2) { const q = [...P.values()].find(v => v.pointerId !== e.pointerId), d0 = Math.hypot(o.clientX - q.clientX, o.clientY - q.clientY), d1 = Math.hypot(e.clientX - q.clientX, e.clientY - q.clientY); zoom(d1 / (d0 || 1)); pan(dx / 2, dy / 2); } else if (moved > 4) { if (start.button === 2 || start.shiftKey) pan(dx, dy); else if (start.altKey) view.rotate(0, 0, -dx * .01); else view.rotate(dx * .009, dy * .009); } P.set(e.pointerId, e); };
    c.onpointerup = c.onpointercancel = e => { const one = P.size === 1; P.delete(e.pointerId); if (e.type === 'pointerup' && one && moved < 5 && start.button === 0 && doc) { const r = c.getBoundingClientRect(), i = view.hit(e.clientX - r.left, e.clientY - r.top); if (i >= 0) toggle(i); else if (doc.sel.length) { doc.sel = []; view.halos([]); pickBar(); } } };
    c.oncontextmenu = e => e.preventDefault(); c.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016) * (e.deltaMode ? 16 : 1))); }, { passive: false });
    const zoom = f => { view.zoom = Math.max(.1, Math.min(40, view.zoom * f)); view.dirty = true; }, pan = (dx, dy) => { const k = view.unit / view.h; view.root.position.x += dx * k; view.root.position.y -= dy * k; view.dirty = true; };
  }
  $('tools').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (v === 'fit') view.fit(true); else if (v) view.along(v); }; $('undo').onclick = undo;
  $('open').onclick = pickFiles; $('close').onclick = closeDoc; $('file').onchange = e => { openFiles([...e.target.files]); e.target.value = ''; };
  $('quick').onclick = () => image({ ...X, fmt: 'png', bg: 'none', trim: true });
  $('doc').onchange = e => { const v = e.target.value; if (v[0] === 's') { const s = SAMPLES[+v.slice(1)], o = docs.find(d => d.name === s.name && d.text === s.text); o ? show(o) : openText(s.name, s.text); } else show(docs[+v]); };
  let dep = 0; addEventListener('dragenter', e => { e.preventDefault(); dep++; $('drop').hidden = false; }); addEventListener('dragover', e => e.preventDefault()); addEventListener('dragleave', () => { if (--dep <= 0) { dep = 0; $('drop').hidden = true; } });
  addEventListener('drop', e => { e.preventDefault(); dep = 0; $('drop').hidden = true; if (e.dataTransfer.files.length) WEB?.drop ? WEB.drop(e.dataTransfer) : openFiles([...e.dataTransfer.files]); });
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !/range|checkbox|color/.test(e.target.type);
  addEventListener('paste', e => { if (typing(e)) return; const f = [...e.clipboardData.files]; if (f.length) return openFiles(f); const t = e.clipboardData.getData('text'); if (t.trim()) try { openText('粘贴的结构', t); } catch (x) { toast('粘贴的内容无法识别：' + x.message, true); } });
  addEventListener('keydown', e => {
    if (!doc) return; const c = e.metaKey || e.ctrlKey; if (c && e.key.toLowerCase() === 'o') { e.preventDefault(); return pickFiles(); } if (c && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); if (!e.repeat) toggleBond(); return; } if (typing(e)) return; if (c && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); } if (c) return;
    if (e.key === 'Escape') { doc.sel = []; view.halos([]); pickBar(); } if (e.key.toLowerCase() === 'f') view.fit(true); if (e.target.type === 'range') return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { if (doc.data.orb || doc.data.cube) { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } } if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && doc.data.frames.length > 1) { play = null; setFrame(doc.fi + (e.key === 'ArrowRight' ? 1 : -1)); }
  });

  // ---------- 启动 ----------
  function start() {
    try { view = new View($('gl'), $('ov'), $('view')); } catch (e) { $('load').textContent = tr(window.THREE ? '这个浏览器没有开启 WebGL，无法显示三维图形。请在浏览器设置里打开“硬件加速”后重试。' : '三维引擎没有加载成功，请检查网络后刷新页面。'); return; }
    view.st = S; $('load').remove(); pointer($('gl')); let t0 = performance.now();
    view.tick = () => { const t = performance.now(), dt = Math.min(.1, (t - t0) / 1000); t0 = t; if (!play || !doc) return;
      if (play.kind === 'vib') { play.t += dt * X.speed * 6; const f = doc.data.frames[doc.fi].xyz, v = doc.data.modes[doc.mode].vec, a = X.amp * .7 / maxDisp(v) * Math.sin(play.t); const x = f.map((p, i) => p + a * v[i]); view.m.measures = measures(x); view.place(x); }
      else { play.t += dt * X.speed * Math.min(30, Math.max(5, doc.data.frames.length / 6)); const i = Math.floor(play.t) % doc.data.frames.length; if (i !== doc.fi) setFrame(i); } };
    go('style'); const first = () => { if (!doc) openText(SAMPLES[0].name, SAMPLES[0].text); };
    if (NATIVE) NATIVE.ready().then(async f => { if (f.length) await openFiles(f); const t = $('toast'), k = !doc && f.length && t.textContent; first(); if (k) toast(k, true); }, first); else if (!WEB) first();
    new MutationObserver(() => view.dirty = true).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => view.dirty = true);
    window.__app = { view, S, X, get doc() { return doc; }, openText, pickOrb, makeImage, coords, go, openFiles, reload, toast, undo, toggleBond, fit: () => view.fit(true), onOrb: f => orbDone = f, get docs() { return docs; }, show, useStyle, copy };
    WEB?.start(window.__app, first);
  }
  function setLang(l) { LANG = l; NATIVE?.lang(l); try { localStorage.setItem('mol-lang', l); } catch { } document.documentElement.lang = l === 'en' ? 'en' : 'zh-CN'; document.title = tr('WebMolViz'); localize(document.body); { const t = l === 'en' ? '切换到中文' : 'Switch to English', b = $('lang'); b.title = t; b.setAttribute('aria-label', t); b.lang = l === 'en' ? 'zh-CN' : 'en'; } if (!doc) return; $('toast').hidden = true; header(); pickBar(); panels(); if (doc.orbKey != null) orbBar(); }
  $('lang').onclick = () => setLang(LANG === 'en' ? 'zh' : 'en'); setLang(LANG);
  start();
}
