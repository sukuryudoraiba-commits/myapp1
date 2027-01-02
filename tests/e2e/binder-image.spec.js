// くわしいモードのバインダー：表紙が自分の画像のとき、画像が操作やカードにかくれず見えること。名前はすべて架空
const { test, expect } = require('./base');

test.use({ storageState: { cookies: [], origins: [] } });

async function open(page, { image = true, cards = 2 } = {}) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞら');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate(async (n) => {
    const set = await shelfSet(state.folders[0]);
    for (let i = 1; i <= n; i++) await saveCard({ id: uid(), setId: set.id, no: '00' + i, name: 'カード' + i, rarity: '', brand: '', category: '', qty: i === 2 ? 0 : 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() + i });
  }, cards);
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  await page.check('[data-action=mode-toggle]');
  await page.click('[data-tab=home]');
  await page.click('.shelf .binder:not(.add) .open');
  if (!image) return;
  await page.click('[data-action=edit-folder]');
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 80; const x = c.getContext('2d'); x.fillStyle = '#36c'; x.fillRect(0, 0, 60, 80); return c.toDataURL().split(',')[1]; });
  await page.setInputFiles('input[data-action=cover-image]', { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-image', /blob:/);
  await page.click('#modal .actions button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('.binderview.hasimg')).toBeVisible();
}
// バインダーの枠のうち、何にもおおわれず画像がそのまま見えている割合
const clear = (page) => page.evaluate(() => {
  const v = document.querySelector('.binderview'); const r = v.getBoundingClientRect(); let ok = 0; let all = 0;
  const bottom = Math.min(r.bottom, document.querySelector('[data-tab=home]').getBoundingClientRect().top);
  for (let y = r.top + 5; y < bottom; y += 10) for (let x = r.left + 5; x < r.right; x += 10) { all++; const e = document.elementFromPoint(x, y); if (e === v || e?.matches('.bhead, .pockets-grid, .btop')) ok++; }
  return ok / all;
});

test('画像の表紙：画面いっぱいに広がり、画像の半分より多くがかくれずに見える', async ({ page }) => {
  const external = [];
  page.on('request', (r) => { if (!/^(http:\/\/localhost|blob:|data:)/.test(r.url())) external.push(r.url()); });
  await open(page);
  expect(await clear(page)).toBeGreaterThan(0.5);
  expect((await page.locator('.binderview').boundingBox()).height).toBeGreaterThan(500);
  // 後ろの画像はすこし薄い。「画像を見る」では元の濃さ
  const veil = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.binderview'), '::before'); return { o: Number(c.opacity), ev: c.pointerEvents }; });
  expect(veil.o).toBeGreaterThan(0.4); expect(veil.o).toBeLessThan(0.65); expect(veil.ev).toBe('none');
  await expect(page.locator('.bfilter')).toBeHidden();
  await expect(page.locator('.bnav')).toHaveCount(0); // 1ページだけのときは、ページ送りも出さない
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(external).toEqual([]);
});

test('画像の表紙：「メニュー」を開くと今までの操作が使え、絞りこみ中は開いたまま', async ({ page }) => {
  await open(page);
  await page.click('.btools summary');
  await expect(page.locator('.btools .bfilter')).toBeVisible();
  await expect(page.locator('#fab')).toBeVisible(); // カードの追加は下の「＋」
  await page.click('[data-action=binder-show][data-v=missing]');
  await expect(page.locator('.pocket')).toHaveCount(1);
  await expect(page.locator('.bfilter')).toBeVisible();
  await page.click('[data-action=binder-show][data-v=all]');
  await expect(page.locator('.pocket')).toHaveCount(2);
});

test('「画像を見る」で画像だけになり、押すともどる。ページが2つ以上ならページ送りが出る', async ({ page }) => {
  await open(page, { cards: 10 });
  await expect(page.locator('#binder-pageno')).toHaveText('1 / 2 ページ');
  await page.click('[data-action=binder-next]');
  await expect(page.locator('#binder-pageno')).toHaveText('2 / 2 ページ');
  await page.click('.btop [data-action=binder-look]');
  await expect(page.locator('.binderlook')).toHaveCSS('background-size', 'contain');
  await expect(page.locator('.pocket')).toHaveCount(0);
  await expect(page.locator('#fab')).toBeHidden();
  await page.click('.binderlook');
  await expect(page.locator('#binder-pageno')).toHaveText('2 / 2 ページ');
  await expect(page.locator('#fab')).toBeVisible();
});

test('画像でない表紙は、今までの並びのまま', async ({ page }) => {
  await open(page, { image: false });
  await expect(page.locator('.hasimg')).toHaveCount(0);
  await expect(page.locator('.btools')).toHaveCount(0);
  await expect(page.locator('.bfilter')).toBeVisible();
  await expect(page.locator('.bnav')).toBeVisible();
});
