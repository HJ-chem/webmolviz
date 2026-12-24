// Opens the built site in Chromium: rendering, orbitals, autosave, share link, offline use, no outside requests
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '../web/site'), MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = path.join(ROOT, path.normalize(new URL(q.url, 'http://x').pathname.replace(/^\/app\//, '/')).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[f.split('.').pop()] || 'text/plain' }); r.end(fs.readFileSync(f)); });
server.listen(0, '127.0.0.1', async () => {
  const origin = 'http://127.0.0.1:' + server.address().port, url = origin + '/app/', outside = new Set(), errors = []; let bad = 0;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = async locale => { const c = await browser.newContext({ locale, permissions: ['clipboard-read', 'clipboard-write'] }); c.on('request', r => { if (!r.url().startsWith(origin) && !/^(blob|data):/.test(r.url())) outside.add(r.url()); }); return c; };
  const open = async (c, u = url) => { const p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(u); await p.waitForFunction(() => window.molWeb?.ready && window.__app.doc, null, { timeout: 30000 }); return p; };
  const step = async (n, f) => { try { await f(); console.log('ok  ', n); } catch (e) { bad++; console.log('FAIL', n, e.message.split('\n')[0]); } };
  const c = await context('en-US'), p = await open(c); let link; const name = q => q.evaluate(() => __app.doc.name);
  await step('orbital of the sample is drawn', () => p.waitForFunction(() => __app.doc.lobes?.[0].i.length > 0, null, { timeout: 30000 }));
  await step('English for an English browser', async () => assert.equal(await p.evaluate(() => document.documentElement.lang), 'en'));
  await step('no Chinese text left in English', async () => { for (const t of ['style', 'orb', 'atoms', 'out']) { await p.evaluate(t => __app.go(t), t); const s = await p.evaluate(() => document.body.innerText.match(/[\u4e00-\u9fff]+/g)); assert.equal(s, null, String(s)); } });
  await step('autosave survives a reload', async () => { await p.evaluate(() => __app.openText('water.xyz', '3\n\nO 0 0 0\nH .76 .59 0\nH -.76 .59 0\n')); await p.waitForTimeout(3300); await p.reload(); await p.waitForFunction(() => window.molWeb?.ready); assert.equal(await name(p), 'water.xyz'); });
  await step('share link opens elsewhere, Chinese for a Chinese browser', async () => { await p.click('#share'); await p.waitForTimeout(400); link = await p.evaluate(() => navigator.clipboard.readText()); const q = await open(await context('zh-CN'), link); assert.equal(await name(q), 'water.xyz'); assert.equal(await q.evaluate(() => document.documentElement.lang), 'zh-CN'); });
  await step('works offline', async () => { await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500); await c.setOffline(true); await p.goto(url); await p.waitForFunction(() => window.molWeb?.ready, null, { timeout: 20000 }); assert.equal(await name(p), 'water.xyz'); });
  await step('no outside requests', async () => assert.deepEqual([...outside], []));
  await step('no page errors', async () => assert.deepEqual(errors, []));
  await browser.close(); process.exit(bad ? 1 : 0);
});
