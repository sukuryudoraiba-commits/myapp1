// 追加の入口と、読み取り中・読めなかった行の分かりやすさ（Issue #88）
// 画像は canvas で描いた架空のカード。読み取りは止める（__bulkNoRead）ので、番号は読めない扱いになる。外部通信 0 件
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(120_000);

const card = (page, no) => page.evaluate((no) => {
  const cv = document.createElement('canvas');
  cv.width = 630; cv.height = 880;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 630, 880);
  x.fillStyle = '#000'; x.textAlign = 'center'; x.font = 'bold 110px sans-serif'; x.fillText(no, 315, 520);
  return cv.toDataURL('image/png').split(',')[1];
}, no).then((b) => ({ name: 'c.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));

async function emptyShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();
  await page.evaluate(() => { window.__bulkNoRead = true; });
}

const noScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('空の棚から「続けて撮る」：次を撮る→読み取り中…、読めなかった行に帯と件数、保存後に fx-add（360px・ダーク）', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await emptyShelf(page);
  // 空の棚：「続けて撮る」と「写真をまとめて選ぶ」が並ぶ
  await expect(page.locator('#empty-shoot')).toContainText('続けて撮る');
  await expect(page.locator('#empty-bulk')).toBeVisible();
  expect(await noScroll(page)).toBe(true);

  // 読み取り中の「次を撮る」の見た目を記録する
  await page.evaluate(() => {
    window.__nx = [];
    new MutationObserver(() => {
      const n = document.querySelector('#shoot-next');
      if (n) window.__nx.push([n.textContent.trim(), n.getAttribute('aria-disabled'), n.getAttribute('aria-busy')].join('|'));
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await page.locator('#empty-shoot input').setInputFiles(await card(page, 'AB-011'));
  await expect(page.locator('#shoot-count')).toHaveText('1枚撮りました');
  const log = await page.evaluate(() => window.__nx);
  expect(log.some((s) => s.startsWith('読み取り中…') && s.endsWith('|true|true'))).toBe(true);
  await expect(page.locator('#shoot-next')).toContainText('次を撮る');
  await expect(page.locator('#shoot-next')).toHaveAttribute('aria-disabled', 'false');
  await expect(page.locator('#shoot-next')).toHaveAttribute('aria-busy', 'false');
  await page.locator('#shoot-next input').setInputFiles(await card(page, 'AB-012'));
  await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました');

  await page.click('#shoot-end');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(2);
  await expect(page.locator('#bulk-warn')).toHaveText('番号が読めなかったカード：2枚');
  await expect(page.locator('#bulk-list .brow[data-nonum="1"]')).toHaveCount(2);
  const bw = await page.locator('#bulk-list .brow').first().evaluate((e) => getComputedStyle(e).borderLeftWidth);
  expect(bw).toBe('6px');
  // 番号を入れると、その行の帯と件数が減る
  await page.locator('#bulk-list .brow').nth(0).locator('input[name=no]').fill('AB-100');
  await expect(page.locator('#bulk-warn')).toHaveText('番号が読めなかったカード：1枚');
  await expect(page.locator('#bulk-list .brow[data-nonum="1"]')).toHaveCount(1);
  await page.locator('#bulk-list .brow').nth(1).locator('input[name=no]').fill('AB-101');
  await expect(page.locator('#bulk-warn')).toBeHidden();
  expect(await noScroll(page)).toBe(true);

  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('2枚追加しました');
  await expect(page.locator('#easy-cards .ecard.fx-add')).toHaveCount(2);
  await expect(page.locator('.fx-add')).toHaveCount(0, { timeout: 4000 });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('「＋」のメニュー：3つに1行の説明。まとめて追加でも読めなかった行を示す（360px・ダーク）', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await emptyShelf(page);
  await page.setInputFiles('#view .easycam input', await card(page, 'ZZ-900'));
  await page.click('#fit-orig');
  await page.fill('#modal input[name=no]', 'ZZ-900');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await page.click('#fab');
  const m = page.locator('#add-menu');
  await expect(m).toContainText('1枚ずつ確かめながら追加');
  await expect(m).toContainText('次々に撮って、最後にまとめて確かめる');
  await expect(m).toContainText('撮ってある写真から選ぶ');
  await expect(m.locator('.mdesc')).toHaveCount(3);
  expect(await noScroll(page)).toBe(true);

  await page.locator('#bulk-pick input').setInputFiles([await card(page, 'AB-021'), await card(page, 'AB-022')]);
  await expect(page.locator('#bulk-progress')).toContainText('処理が終わりました');
  await expect(page.locator('#bulk-warn')).toHaveText('番号が読めなかったカード：2枚');
  await expect(page.locator('#bulk-list .brow[data-nonum="1"]')).toHaveCount(2);
  await page.locator('#bulk-list .brow').nth(1).locator('[data-action=bulk-remove]').click();
  await expect(page.locator('#bulk-warn')).toHaveText('番号が読めなかったカード：1枚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('保存後の演出：reduced-motion では fx-add をつけない', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await emptyShelf(page);
  await page.locator('#empty-bulk input').setInputFiles([await card(page, 'AB-031')]);
  await expect(page.locator('#bulk-progress')).toContainText('処理が終わりました');
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toBeVisible();
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  await expect(page.locator('.fx-add')).toHaveCount(0);
});
