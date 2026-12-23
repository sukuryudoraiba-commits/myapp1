// 続けて撮る（Issue #86）。カメラの代わりに、capture つきの file input に擬似カード画像を1枚ずつ入れる
// 画像は canvas で描いた架空のカード（番号 QX-012 など）。読み取りも保存も端末の中だけ（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(240_000);

const card = (page, no, name = '') => page.evaluate(([no, name]) => {
  const cv = document.createElement('canvas');
  cv.width = 630; cv.height = 880;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 630, 880);
  x.fillStyle = '#000'; x.textBaseline = 'middle'; x.textAlign = 'center';
  if (name) { x.font = 'bold 70px sans-serif'; x.fillText(name, 315, 300); }
  x.font = 'bold 110px sans-serif'; x.fillText(no, 315, 520);
  return cv.toDataURL('image/png').split(',')[1];
}, [no, name]).then((b) => ({ name: 'c.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));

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

async function emptyShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();
}

// 空の棚は大きいボタンだけなので、1枚目は「＋」がある状態にするため、先に1枚入れる
async function shelfWithOne(page) {
  await emptyShelf(page);
  await page.evaluate(() => { window.__bulkNoRead = true; });
  await page.setInputFiles('#view .easycam input', await card(page, 'ZZ-900'));
  await page.click('#fit-orig');
  await page.fill('#modal input[name=no]', 'ZZ-900');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
}

test('続けて撮る（読み取りなし）：3枚→3行・小さなカード・終わるで一覧・保存・途中で閉じると保存されない（360px・ダーク）', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await shelfWithOne(page);
  await page.click('#fab');
  const cam = page.locator('#shoot-pick input');
  await expect(page.locator('#add-menu')).toContainText('続けて撮る');
  await expect(cam).toHaveAttribute('capture', 'environment');
  expect(await cam.getAttribute('multiple')).toBeNull();
  await cam.setInputFiles(await card(page, 'AB-011'));
  await expect(page.locator('#shoot-count')).toHaveText('1枚撮りました');
  await expect(page.locator('#shoot-card')).toContainText('番号なし');
  await expect(page.locator('#shoot-card')).toContainText('新しく追加');
  await expect(page.locator('#shoot-next')).toContainText('次を撮る');
  // 大きい主ボタン
  const nb = await page.locator('#shoot-next').boundingBox();
  expect(nb.height).toBeGreaterThanOrEqual(56);
  await page.locator('#shoot-next input').setInputFiles(await card(page, 'AB-012'));
  await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました');
  await page.locator('#shoot-next input').setInputFiles(await card(page, 'AB-013'));
  await expect(page.locator('#shoot-count')).toHaveText('3枚撮りました');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  // 直す：一覧が出て、戻れる
  await page.click('#shoot-fix');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(3);
  await page.locator('#bulk-list .brow').nth(0).locator('input[name=no]').fill('AB-100');
  await page.click('#shoot-back');
  await expect(page.locator('#shoot-next')).toBeVisible();
  // 終わる：一覧で確認して保存
  await page.click('#shoot-end');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(3);
  await expect(page.locator('#bulk-progress')).toHaveText('3枚撮りました');
  await expect(page.locator('#shoot-back')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('3枚追加しました');
  await expect(page.locator('#bulk-done-detail')).toContainText('新しいカード 3 種類');
  const cards = (await dumpCards(page)).filter((c) => c.qty > 0);
  expect(cards.length).toBe(4);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('続けて撮る：途中で閉じると確認が出て、やめると何も保存されない', async ({ page }) => {
  const w = watch(page);
  await shelfWithOne(page);
  await page.click('#fab');
  await page.locator('#shoot-pick input').setInputFiles(await card(page, 'AB-011'));
  await expect(page.locator('#shoot-count')).toHaveText('1枚撮りました');
  await page.click('#shoot-fix');
  let asked = '';
  page.on('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await page.click('[data-action=bulk-cancel]');
  await expect.poll(() => asked).toContain('保存されません');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(1); // 「やめない」なら残る
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => d.accept());
  await page.click('[data-action=bulk-cancel]');
  await expect(page.locator('#modal')).toBeHidden();
  expect((await dumpCards(page)).filter((c) => c.qty > 0).length).toBe(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('続けて撮る：50枚まで。50枚になると「次を撮る」が使えず、終わるで50行', async ({ page }) => {
  const w = watch(page);
  await shelfWithOne(page);
  const tiny = (i) => page.evaluate((i) => {
    const cv = document.createElement('canvas'); cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d'); x.fillStyle = `hsl(${(i * 37) % 360} 60% 50%)`; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  }, i).then((b) => ({ name: 't.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
  await page.click('#fab');
  await page.locator('#shoot-pick input').setInputFiles(await tiny(0));
  for (let i = 1; i < 50; i++) {
    await expect(page.locator('#shoot-count')).toHaveText(`${i}枚撮りました`);
    await page.locator('#shoot-next input').setInputFiles(await tiny(i));
  }
  await expect(page.locator('#shoot-count')).toHaveText('50枚撮りました');
  await expect(page.locator('#shoot-max')).toBeVisible();
  await expect(page.locator('#shoot-next input')).toBeDisabled();
  await page.click('#shoot-end');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(50);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('続けて撮る（本物の読み取り）：QX-012 の小さなカード・同じ写真2枚で枚数+1・保存で枚数 1→3', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await emptyShelf(page);
  await page.setInputFiles('#view .easycam input', await card(page, 'QX-012', 'ほしぞらドレス'));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012', { timeout: 200_000 });
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);

  await page.click('#fab');
  await page.locator('#shoot-pick input').setInputFiles(await card(page, 'QX-012', 'ほしぞらドレス'));
  await expect(page.locator('#shoot-card')).toContainText('QX-012', { timeout: 200_000 });
  await expect(page.locator('#shoot-card')).toContainText('枚数+1');
  await page.locator('#shoot-next input').setInputFiles(await card(page, 'QX-012', 'ほしぞらドレス'));
  await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました', { timeout: 200_000 });
  await expect(page.locator('#shoot-card')).toContainText('枚数+1');
  await page.click('#shoot-end');
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('2枚追加しました');
  const cards = (await dumpCards(page)).filter((c) => c.qty > 0);
  expect(cards.length).toBe(1);
  expect(cards[0].qty).toBe(3);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
