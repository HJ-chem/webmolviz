// 只在独立网站里加载，且在 app.js 之前：自动保存、分享链接、离线安装、磁盘文件自动刷新
{
  const $ = i => document.getElementById(i), T = s => tr(s); let A, first;
  const RAW = 3e5, LINK = 30000; // 原文上限、链接长度上限

  // ---------- 分享链接：内容压缩后放在 # 后面，浏览器不会把这部分发给服务器 ----------
  const pipe = async (data, s, max = 5e6) => { const out = []; let n = 0; const r = new Blob([data]).stream().pipeThrough(s).getReader(); for (;;) { const { done, value } = await r.read(); if (done) break; if ((n += value.length) > max) { r.cancel(); throw Error('too big'); } out.push(value); } return new Uint8Array(await new Blob(out).arrayBuffer()); };
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const viewOf = v => ({ q: v.root.quaternion.toArray().map(x => +x.toFixed(4)), z: +v.zoom.toFixed(3), p: [v.root.position.x, v.root.position.y].map(x => +x.toFixed(3)) });
  const setView = (v, o) => { if (!o || ![...o.q, o.z, ...o.p].every(Number.isFinite) || o.q.length !== 4) return; v.root.quaternion.fromArray(o.q).normalize(); v.zoom = Math.max(.1, Math.min(40, o.z)); v.root.position.set(o.p[0], o.p[1], 0); v.dirty = true; };
  async function link() {
    if (!window.CompressionStream) throw Error('这个浏览器版本太旧，不支持分享链接');
    const d = A.doc, D = d.data, f = D.frames[d.fi], keep = (D.cell || D.bonds) && d.text.length < RAW && D.frames.length === 1; // 晶胞和键信息只有原文里有
    const xyz = () => `${f.z.length}\n\n${Array.from(f.z, (z, i) => `${ELEMENTS[z]?.[0] || 'X'} ${[0, 1, 2].map(k => +f.xyz[3 * i + k].toFixed(4)).join(' ')}`).join('\n')}\n`;
    const o = { v: 1, n: keep ? d.name : d.name.replace(/(\.molden)?\.[^.]*$/, '') + '.xyz', t: keep ? d.text : xyz(), e: d.ed, s: A.S, w: viewOf(A.view) };
    const u = `${location.origin}${location.pathname}#m=${b64(await pipe(JSON.stringify(o), new CompressionStream('deflate-raw')))}`;
    if (u.length > LINK) throw Error('这个结构太大，放不进链接。请在“导出”里保存坐标文件再发给对方'); return u;
  }
  async function share() {
    const p = link(), ok = () => A.toast('链接已复制。里面有结构、样式和视角，不含轨道');
    try { // Safari 要求在点击的当下就调用剪贴板，所以把还没算完的内容交给它
      if (window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': p.then(t => new Blob([t], { type: 'text/plain' })) })]); else await navigator.clipboard.writeText(await p); await p; ok();
    } catch { let u; try { u = await p; } catch (e) { return A.toast(e.message, true); } try { await navigator.clipboard.writeText(u); ok(); } catch { prompt(T('复制这个链接：'), u); } }
  }
  // 链接来自别人，只收认识的字段和格式
  const HEX = /^#[0-9a-f]{3,8}$/i, plain = o => o && typeof o === 'object' && !Array.isArray(o), int = i => Number.isInteger(i) && i >= 0 && i < 1e6;
  const pickObj = (o, k, v) => Object.fromEntries(Object.entries(plain(o) ? o : {}).filter(([a, b]) => k.test(a) && v(b)));
  function cleanStyle(s) {
    const r = {}; for (const [k, d] of Object.entries(DEFAULT_STYLE)) { const v = s?.[k]; if (k === 'elColor') r[k] = pickObj(v, /^[A-Z][a-z]?$/, x => HEX.test(x)); else if (k === 'elRad') r[k] = pickObj(v, /^[A-Z][a-z]?$/, x => x > 0 && x < 20); else r[k] = typeof v === typeof d && (typeof v === 'number' ? Number.isFinite(v) && Math.abs(v) < 1000 : typeof v === 'string' ? (HEX.test(d) ? HEX.test(v) : /^[a-z0-9]{1,16}$/i.test(v)) : typeof v === 'boolean') ? v : d; } return r;
  }
  const cleanEd = e => ({ color: pickObj(e?.color, /^\d{1,6}$/, x => HEX.test(x)), hide: (Array.isArray(e?.hide) ? e.hide : []).filter(int), bonds: pickObj(e?.bonds, /^\d{1,6}-\d{1,6}$/, x => [0, 1, 1.5, 2, 3].includes(x)), meas: (Array.isArray(e?.meas) ? e.meas : []).filter(m => Array.isArray(m) && m.length > 1 && m.length < 5 && m.every(int)) });
  async function openLink() {
    const m = /^#m=([\w-]+)$/.exec(location.hash); if (!location.hash.startsWith('#m=')) return false; history.replaceState(null, '', location.pathname + location.search);
    try { const o = JSON.parse(new TextDecoder().decode(await pipe(unb64(m[1]), new DecompressionStream('deflate-raw')))); if (o.v !== 1 || typeof o.t !== 'string' || typeof o.n !== 'string') throw 0;
      const d = A.openText(o.n.slice(0, 120), o.t); d.ed = cleanEd(o.e); A.useStyle(cleanStyle(o.s)); setView(A.view, o.w); return true;
    } catch { A.toast('分享链接不完整或已损坏', true); return false; }
  }

  // ---------- 自动保存：全部放在这台电脑的浏览器里（IndexedDB） ----------
  let db, last = '', stored = new Map(), warned = false, saving = false;
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const openDb = () => { const r = indexedDB.open('molviewer', 1); r.onupgradeneeded = () => { r.result.createObjectStore('text'); r.result.createObjectStore('state'); }; return req(r); };
  const state = () => ({ on: A.doc.id, w: viewOf(A.view), list: A.docs.map(d => ({ id: d.id, rev: d.rev || 0, fi: d.fi, ed: d.ed, orb: d.orbKey, iso: d.iso, pack: d.pack })) });
  async function persist() {
    if (!db || saving || !A.doc) return; const s = state(), j = JSON.stringify(s); if (j === last) return; saving = true;
    try {
      const t = db.transaction(['text', 'state'], 'readwrite'), X = t.objectStore('text'), now = new Map(s.list.map(d => [d.id, d.rev])), done = new Promise((ok, no) => { t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error); });
      for (const d of A.docs) if (stored.get(d.id) !== (d.rev || 0)) X.put({ name: d.name, text: d.text }, d.id); for (const id of stored.keys()) if (!now.has(id)) X.delete(id);
      t.objectStore('state').put(s, 'main'); await done; stored = now; last = j; warned = false;
    } catch { if (!warned) { warned = true; A.toast('浏览器空间不够，当前内容没有自动保存', true); } } finally { saving = false; }
  }
  async function restore() {
    const t = db.transaction(['text', 'state']), s = await req(t.objectStore('state').get('main')), X = t.objectStore('text'), T0 = s ? await Promise.all(s.list.map(d => req(X.get(d.id)))) : []; let on = null;
    s?.list.forEach((o, i) => { if (!T0[i]) return; try { const d = A.openText(T0[i].name, T0[i].text, true); d.ed = o.ed; if (o.fi < d.data.frames.length) d.fi = o.fi; if (o.orb !== undefined) d.orbKey = o.orb; if (o.iso !== undefined) d.iso = o.iso; if (o.pack) d.pack = o.pack; if (o.id === s.on) on = d; } catch { } });
    if (!A.docs.length) return; A.show(on || A.docs[0]); if (on) setView(A.view, s.w); await wipe();
  }
  // 恢复后编号会重排，先清掉旧原文，再按新编号存一遍（同一个事务，中途关掉也不会丢）
  async function wipe() { const t = db.transaction(['text', 'state'], 'readwrite'), X = t.objectStore('text'), s = state(); X.clear(); for (const d of A.docs) X.put({ name: d.name, text: d.text }, d.id); t.objectStore('state').put(s, 'main'); await new Promise((ok, no) => { t.oncomplete = ok; t.onabort = () => no(t.error); }); stored = new Map(s.list.map(d => [d.id, d.rev])); last = JSON.stringify(s); }
  // 只让一个标签页负责保存，免得互相覆盖
  // 直接问“现在有没有人占着”，不靠计时判断：电脑慢时计时会先到，误以为有别的标签页。刷新时旧页面可能还没松手，所以多问几次
  const tryOwn = () => new Promise(ok => navigator.locks.request('molviewer', { ifAvailable: true }, l => { ok(!!l); return l && new Promise(() => { }); }).catch(() => ok(true)));
  const own = async () => { if (!navigator.locks) return true; for (let i = 0; i < 6; i++) { if (await tryOwn()) return true; await new Promise(r => setTimeout(r, 200)); } return false; };

  // ---------- 磁盘文件：Chrome 和 Edge 能拿到文件句柄，内容更新后自动刷新 ----------
  const live = new Map(); let n = 0, down = false; addEventListener('pointerdown', () => down = true, true); for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => down = false, true);
  async function openHandles(hs) { const fs = []; for (const h of hs) if (h?.kind === 'file') { const f = await h.getFile(); f.src = 'h' + ++n; live.set(f.src, { h, at: f.lastModified, size: f.size }); fs.push(f); } if (fs.length) await A.openFiles(fs); }
  async function check() {
    if (down) return; for (const [src, w] of live) { if (!A.docs.some(d => d.src === src)) { live.delete(src); continue; } if (Date.now() < (w.next || 0)) continue;
      try { const f = await w.h.getFile(); if (f.lastModified === w.at && f.size === w.size) continue; const t0 = performance.now(); w.at = f.lastModified; w.size = f.size; A.reload(src, f.name, await f.text()); w.next = Date.now() + (performance.now() - t0) * 5; } catch { } } // 写到一半的文件读不懂，等下次更新
  }

  window.molWeb = {
    get saved() { return stored.size; }, // 已自动保存的文件数
    pick: window.showOpenFilePicker && (async () => { let h; try { h = await showOpenFilePicker({ multiple: true }); } catch (e) { if (e.name !== 'AbortError') $('file').click(); return; } openHandles(h); }),
    drop: async dt => { const files = [...dt.files], hs = [...dt.items].filter(i => i.kind === 'file').map(i => i.getAsFileSystemHandle?.()); let h = []; try { h = await Promise.all(hs); } catch { } h.length && h.every(x => x?.kind === 'file') ? openHandles(h) : A.openFiles(files); },
    start: async (app, f) => {
      A = app; first = f; const mine = await own(); let note = null;
      if (mine) try { db = await openDb(); await restore(); } catch { } else note = '另一个标签页正在使用自动保存，这个标签页的内容不会保存';
      await openLink(); if (!A.doc) { const t = $('toast'), k = !t.hidden && t.textContent; first(); if (k) A.toast(k, true); } if (note && $('toast').hidden) A.toast(note);
      window.launchQueue?.setConsumer(p => p.files?.length && openHandles(p.files)); addEventListener('hashchange', openLink);
      const loop = async () => { await persist(); await check(); setTimeout(loop, 1500); }; loop(); addEventListener('visibilitychange', () => document.hidden && persist()); addEventListener('pagehide', persist); molWeb.ready = true;
    }
  };

  // ---------- 按钮、离线和安装 ----------
  addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button'); b.id = 'share'; b.title = '复制分享链接'; b.setAttribute('aria-label', '复制分享链接'); b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg>'; b.onclick = share; $('lang').before(b); localize(b);
    let ask; const i = $('install'); addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; i.textContent = '安装到电脑'; delete i.firstChild.__zh; localize(i); i.hidden = false; i.onclick = async () => { i.hidden = true; ask.prompt(); }; }); addEventListener('appinstalled', () => i.hidden = true);
    if ('serviceWorker' in navigator && isSecureContext) { const had = !!navigator.serviceWorker.controller; navigator.serviceWorker.register('sw.js').catch(() => { }); navigator.serviceWorker.addEventListener('controllerchange', () => had && A?.toast('有新版本，刷新页面即可使用')); }
  });
}
