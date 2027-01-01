// 新しい版がすぐ届くこと：端末に残った古いファイルを使わない・開いたままの画面には「新しい版があります」を出す
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('./base');

const ROOT = path.resolve(__dirname, '../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

// 公開先と同じように「10分間は端末に残してよい」と返すサーバー。label で版を変えられる
async function startSite() {
  const site = { label: 'きゅう' };
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    const file = path.join(ROOT, p === '/' ? 'index.html' : path.normalize(p));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    let body = fs.readFileSync(file);
    if (p === '/app.js') body = Buffer.from(`window.__site = ${JSON.stringify(site.label)};\n${body}`);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600', ETag: `"${encodeURIComponent(site.label)}"` });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise((r) => server.listen(0, r));
  return { site, url: `http://localhost:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('新しい版を公開したら、次に開いたときに出る（10分間残る古いファイルを使わない）', async ({ browser }) => {
  const s = await startSite();
  const ctx = await browser.newContext({ serviceWorkers: 'allow' });
  try {
    const page = await ctx.newPage();
    const open = async () => { await page.goto(s.url); await page.waitForSelector('html[data-ready]', { state: 'attached' }); };
    await open();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await open(); // ここからは sw.js を通る
    expect(await page.evaluate(() => window.__site)).toBe('きゅう');
    s.site.label = 'しん';
    await open();
    expect(await page.evaluate(() => window.__site)).toBe('しん');
  } finally { await ctx.close(); s.close(); }
});

test('開いたままの画面にもどったとき、新しい版があれば帯が出て、「更新する」で読み直す', async ({ page }) => {
  let tag = '"a"';
  await page.route('**/app.js', (r) => (r.request().method() === 'HEAD' ? r.fulfill({ status: 200, headers: { etag: tag } }) : r.continue()));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.waitForFunction(() => loadedStamp === '"a"');
  const back = () => page.evaluate(async () => { document.dispatchEvent(new Event('visibilitychange')); await checkUpdate(); });
  await back();
  await expect(page.locator('#update-bar')).toHaveCount(0); // 変わっていなければ出ない
  tag = '"b"';
  await back();
  await expect(page.locator('#update-bar')).toHaveCount(1);
  await expect(page.locator('#update-bar')).toContainText('新しい版があります');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(() => { window.__old = true; });
  await page.click('#update-bar button');
  await page.waitForFunction(() => !window.__old && document.documentElement.dataset.ready);
  await expect(page.locator('#update-bar')).toHaveCount(0);
});

test('ホーム画面のアイコン：ファイル名に中身のハッシュが入っている（Chrome は名前が変わらないと、新しい絵に更新しない）', async ({ page }) => {
  const crypto = require('node:crypto');
  await page.goto('/');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(href).toBe('manifest.webmanifest'); // この名前を変えると、入れてあるアプリに更新が届かない
  const m = await (await page.request.get(`/${href}`)).json();
  expect(m.icons.map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  for (const i of m.icons) {
    const r = await page.request.get(`/${i.src}`);
    expect(r.ok()).toBe(true);
    const hash = crypto.createHash('sha256').update(await r.body()).digest('hex').slice(0, 8);
    expect(i.src).toBe(`icons/icon-${i.sizes.split('x')[0]}.${hash}.png`);
  }
});
