// 只在 Mac 应用里加载，且在 app.js 之前：把打开、保存、剪贴板、窗口标题接到 Swift
{
  const port = window.webkit?.messageHandlers?.mol, wait = new Map(); let n = 0;
  const call = (op, a = {}) => new Promise((ok, no) => { const id = ++n; wait.set(id, [ok, no]); port.postMessage({ ...a, op, id }); });
  const b64 = data => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([data])); });
  const load = list => Promise.all(list.map(async f => { const r = await fetch(f.url); if (!r.ok) throw Error(`${f.name}: ${r.status}`); return Object.assign(new File([await r.blob()], f.name), { src: f.src }); }));
  // Swift 调用的入口
  window.molReply = (id, err, val) => { const w = wait.get(id); wait.delete(id); if (w) err ? w[1](Error(err)) : w[0](val); };
  // 文件更新：拖动鼠标时先等一等；算到一半的文件读不懂就保留旧画面，等下次更新
  let down = false; addEventListener('pointerdown', () => down = true, true); for (const k of ['pointerup', 'pointercancel']) addEventListener(k, () => down = false, true);
  window.molReload = async f => { const t0 = performance.now(); try { const [x] = await load([f]), t = await x.text(); while (down) await new Promise(r => setTimeout(r, 100)); window.__app.reload(f.src, f.name, t); } catch { } call('reloaded', { src: f.src, ms: Math.round(performance.now() - t0) }); };
  window.molToast = (text, bad) => window.__app?.toast(text, bad);
  window.molOpen = list => load(list).then(f => window.__app.openFiles(f)).catch(e => call('log', { text: String(e) }));
  // 网页自己处理过的快捷键，菜单不再重复执行一次
  const done = {}; addEventListener('DOMContentLoaded', () => addEventListener('keydown', e => { if (e.metaKey && e.defaultPrevented) done[e.key.toLowerCase()] = performance.now(); })); // 排在 app.js 的监听之后
  window.molCmd = (cmd, key) => {
    const A = window.__app, $ = i => document.getElementById(i); if (!A || (key && performance.now() - (done[key] ?? -1e9) < 400)) return;
    if (cmd === 'undo') return /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) && document.activeElement.type === 'text' ? document.execCommand('undo') : A.undo();
    if (cmd === 'open') return $('open').click(); if (cmd === 'png') return $('quick').click(); if (cmd === 'bond') return A.toggleBond(); if (cmd === 'fit') return A.fit();
    if (cmd.startsWith('tab-')) return A.go(cmd.slice(4)); document.querySelector(`#tools [data-v="${cmd}"]`)?.click();
  };
  window.addEventListener('error', e => call('log', { text: `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})` }));
  window.addEventListener('unhandledrejection', e => call('log', { text: String(e.reason) }));
  document.documentElement.classList.add('native');
  if (port) window.molNative = {
    ready: () => call('ready').then(load), open: () => call('open'), title: (text, sample) => call('title', { text, sample }), lang: l => call('lang', { lang: l }),
    save: async (name, data) => await call('save', { name, data: await b64(data) }) === 'saved', copyText: text => call('copyText', { text }), copyImage: async blob => call('copyImage', { data: await b64(blob) })
  };
  // build.sh 编译后自动运行：检查文件读取、三维渲染、轨道计算和出图
  window.molSelfTest = async () => {
    const lines = []; let data = '', ok = true; const until = (f, s) => new Promise((y, no) => { const t0 = Date.now(), k = () => { let v; try { v = f(); } catch { } v ? y(v) : Date.now() - t0 > s * 1000 ? no(Error('timeout')) : setTimeout(k, 50); }; k(); });
    const step = async (name, f) => { try { lines.push(`ok    ${name}: ${await f()}`); } catch (e) { ok = false; lines.push(`FAIL  ${name}: ${e.message || e}`); } };
    await step('open file', () => until(() => /\.xyz$/.test(__app.doc.name) && `${__app.doc.name}, ${__app.doc.m.z.length} atoms`, 10));
    await step('WebGL', () => { const g = document.createElement('canvas').getContext('webgl2'), x = g.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'webgl2'; });
    await step('orbital', async () => { __app.openText(SAMPLES[0].name, SAMPLES[0].text); const L = await until(() => __app.doc.lobes, 25); return `${(L[0].i.length + L[1].i.length) / 3} triangles`; });
    await step('PNG', async () => { const b = await __app.makeImage({ ...__app.X, fmt: 'png', width: 1200, bg: 'none', trim: true }); data = await b64(b); return `${b.size} bytes`; });
    await step('auto refresh', async () => { const d = __app.doc; document.querySelector('#doc').value = '0'; document.querySelector('#doc').dispatchEvent(new Event('change')); const n = __app.doc.data.frames.length; await call('touch'); return until(() => __app.doc.data.frames.length > n && `${n} -> ${__app.doc.data.frames.length} frames`, 12); });
    await step('storage', () => { localStorage.setItem('mol-test', '1'); localStorage.removeItem('mol-test'); return location.origin; });
    call('selftest', { ok, lines, data });
  };
}
