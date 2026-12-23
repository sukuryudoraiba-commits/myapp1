// まとめて追加を、本物の読み取りで確かめる（Issue #82）。画像は canvas で描いた擬似カード（架空の番号・名前）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(240_000);

// 名前と番号「QX-012」をはっきり書いた、カードの形（63:88）の画像
const qxCard = (page) => page.evaluate(() => {
  const cv = document.createElement('canvas');
  cv.width = 630; cv.height = 880;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 630, 880);
  x.fillStyle = '#000'; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.font = 'bold 70px sans-serif'; x.fillText('ほしぞらドレス', 315, 300);
  x.font = 'bold 110px sans-serif'; x.fillText('QX-012', 315, 520);
  return cv.toDataURL('image/png').split(',')[1];
}).then((b) => ({ name: 'qx.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));

const dumpCards = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction('cards').objectStore('cards').getAll();
    const o = req.result.transaction('owned').objectStore('owned').getAll();
    r.onsuccess = () => o.onsuccess = () => {
      resolve(r.result.map((c) => ({ ...c, qty: (o.result.find((x) => x.cardId === c.id) || {}).qty ?? 0 })));
      req.result.close();
    };
  };
}));

test('1枚ずつで入れたカードと同じ写真を、まとめて2枚：2行とも番号 QX-012・枚数+1。カードは増えず枚数 1→3', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  // 1枚ずつ：本当に読む
  await page.setInputFiles('#view .easycam input', await qxCard(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012', { timeout: 200_000 });
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);

  await page.click('#fab');
  await page.locator('#bulk-pick input').setInputFiles([await qxCard(page), await qxCard(page)]);
  await expect(page.locator('#bulk-progress')).toHaveText('2 / 2 枚 処理が終わりました', { timeout: 200_000 });
  const rows = page.locator('#bulk-list .brow');
  for (const i of [0, 1]) {
    await expect(rows.nth(i).locator('input[name=no]')).toHaveValue('QX-012');
    await expect(rows.nth(i).locator('.bstat')).toHaveText('枚数+1（同じカード）');
  }
  // 番号は1行目、名前は2行目（番号欄が狭くならない）。横スクロールなし
  const no = await rows.nth(0).locator('input[name=no]').boundingBox();
  const nm = await rows.nth(0).locator('input[name=name]').boundingBox();
  expect(nm.y).toBeGreaterThan(no.y + no.height - 1);
  expect(no.width).toBeGreaterThan(150);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('2枚追加しました');
  const cards = (await dumpCards(page)).filter((c) => c.qty > 0);
  expect(cards.length).toBe(1);
  expect(cards[0].qty).toBe(3);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('空の棚（カード 0 枚）でも「写真をまとめて選ぶ」が使える。進み具合のバーはテーマカラー', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();
  const input = page.locator('#empty-bulk input');
  await expect(page.locator('#empty-bulk')).toContainText('写真をまとめて選ぶ');
  await expect(input).toHaveAttribute('multiple', '');
  // 中央の大きなボタンの下に、小さめに並ぶ
  const big = await page.locator('#easy-empty .easycam').boundingBox();
  const small = await page.locator('#empty-bulk').boundingBox();
  expect(small.y).toBeGreaterThan(big.y + big.height - 1);
  expect(small.height).toBeLessThan(big.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  await input.setInputFiles([await qxCard(page)]);
  await expect(page.locator('#bulk-progress')).toHaveText('1 / 1 枚 処理が終わりました', { timeout: 200_000 });
  // バーの色は、ブラウザの青ではなくテーマカラー（--pink-d）
  const [accent, themed] = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--pink-d)';
    document.body.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(document.querySelector('#bulk-bar')).accentColor, c];
  });
  expect(accent).toBe(themed);
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('1枚追加しました');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
