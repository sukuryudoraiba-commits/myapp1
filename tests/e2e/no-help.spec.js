// 番号が読めなかったときの助け（Issue #90）：番号のあたりの拡大・見えにくいときの切りかえ・番号の候補ボタン
// 画像はすべて canvas で描いた擬似カード（架空の番号）。拡大は表示だけ（保存しない）・外部通信 0 件
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.setTimeout(120_000);
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });
// かんたんモード（はじめて開いた状態）で始めるものは、名前に「かんたん」「まとめて」がつく。くわしいのテストだけ、くわしいモードで始める
test.use({ storageState: { cookies: [], origins: [] } });

// 左下・右下・左上に、小さな字を描いたカード形の画像（番号は架空）
const cardImg = (page) => page.evaluate(() => {
  const cv = document.createElement('canvas');
  cv.width = 630; cv.height = 880;
  const x = cv.getContext('2d');
  x.fillStyle = '#dfe6f7'; x.fillRect(0, 0, 630, 880);
  x.fillStyle = '#000'; x.font = 'bold 22px sans-serif'; x.textBaseline = 'middle';
  x.fillText('QX-013 R', 12, 850);
  x.textAlign = 'right'; x.fillText('RIGHT', 618, 850);
  x.textAlign = 'left'; x.fillText('TOPLEFT', 12, 24);
  return cv.toDataURL('image/png').split(',')[1];
}).then((b) => ({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));

// 棚を作って、カードを入れる（nos＝番号）。goal があれば「全部の枚数」を決める
async function shelf(page, nos, goal) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate(async (nos) => {
    const setId = state.folders[0].catalogIds[0];
    for (const [i, no] of nos.entries()) {
      await Store.saveCard({ id: 'nh' + i, setId, no, name: `カード${i + 1}`, rarity: '', brand: '', category: '', qty: 1, wish: false, memo: '', photo: null, createdAt: 1 + i, updatedAt: 1 + i });
    }
  }, nos);
  await page.reload();
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(1);
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#shelf-tools')).toBeVisible();
  if (goal) {
    await page.click('.ehead [data-action=shelf-menu]');
    await page.click('[data-action=shelf-goal]');
    await page.fill('#modal input[name=prefix]', goal.prefix);
    await page.selectOption('#modal select[name=digits]', String(goal.digits));
    await page.fill('#modal input[name=last]', String(goal.last));
    await page.click('#modal button.primary');
    await expect(page.locator('#modal')).toBeHidden();
  }
}
const QX = Array.from({ length: 12 }, (_, i) => `QX-${String(i + 1).padStart(3, '0')}`);

// 「＋」→「1枚撮る」→ そのまま使う。読み取りは番号が空の結果にする
async function addOne(page) {
  await page.evaluate(() => { window.__ocrFake = { no: '', text: '' }; });
  await page.click('#fab');
  await page.locator('#add-menu input[capture]').first().setInputFiles(await cardImg(page));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveAttribute('data-state', 'fail');
}

// 拡大の canvas に、字（暗い点）が描かれている
const inked = (page, sel) => page.locator(sel).evaluate((cv) => {
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 80) n++;
  return { n, w: cv.width, h: cv.height };
});

for (const scheme of ['light', 'dark']) {
  test(`かんたん：番号が空→拡大が出る・見えにくいと右下→左上→左下・候補（全部の枚数）で入る（360px・${scheme}）`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await shelf(page, QX, { prefix: 'QX-', digits: 3, last: 30 });
    await addOne(page);

    const help = page.locator('#modal .nohelp');
    await expect(help).toBeVisible();
    const zoom = help.locator('canvas.nozoom');
    await expect(zoom).toHaveAttribute('data-area', 'bl2');
    const a = await inked(page, '#modal canvas.nozoom');
    expect(a.n).toBeGreaterThan(20); // 左下の字が写っている
    const srcW = await page.evaluate(async () => { const b = await createImageBitmap(easyDraft.photo.blob); const w = b.width; b.close(); return w; });
    expect(a.w).toBe(Math.round(srcW * 0.4) * 3); // 整えた写真の左下（幅の40%）を 3 倍に拡大

    // 見えにくいとき：右下 → 左上 → 左下
    await page.click('#modal [data-action=nohelp-next]');
    await expect(zoom).toHaveAttribute('data-area', 'br');
    await expect(help.locator('.nohelp-area')).toHaveText('右下');
    await page.click('#modal [data-action=nohelp-next]');
    await expect(zoom).toHaveAttribute('data-area', 'tl');
    await page.click('#modal [data-action=nohelp-next]');
    await expect(zoom).toHaveAttribute('data-area', 'bl2');

    // 横スクロールが出ない
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // 候補：足りない番号の次（QX-001〜012 があるので QX-013）
    const cand = help.locator('[data-action=nohelp-cand]');
    await expect(cand).toHaveText('候補：QX-013');
    await cand.click();
    await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-013');
    await expect(help).toBeHidden(); // 番号が入ったら拡大は消える
    await page.fill('#modal input[name=no]', '');
    await expect(help).toBeVisible(); // 空にもどすとまた出る

    // 保存：番号が入る。拡大の画像は保存されない（写真のぶんだけ）
    await cand.click();
    await page.click('#easy-save');
    await expect(page.locator('#easy-done')).toHaveText('追加しました');
    const rec = await page.evaluate(() => state.cards.find((c) => c.no === 'QX-013'));
    expect(rec).toBeTruthy();
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('かんたん：全部の枚数が無くても、学んだ形（QX-＋3けた）があれば次の番号を候補に出す', async ({ page }) => {
  await shelf(page, QX);
  await addOne(page);
  await expect(page.locator('#modal .nohelp [data-action=nohelp-cand]')).toHaveText('候補：QX-013');
});

test('かんたん：決まりがない棚（番号が形にならない）では、拡大は出るが候補は出ない', async ({ page }) => {
  const w = watch(page);
  await shelf(page, ['1', '2', '3']);
  await addOne(page);
  await expect(page.locator('#modal .nohelp')).toBeVisible();
  await expect(page.locator('#modal .nohelp [data-action=nohelp-cand]')).toBeHidden();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('かんたん：番号が読めたときは拡大を出さない', async ({ page }) => {
  await shelf(page, QX);
  await page.evaluate(() => { window.__ocrFake = { no: 'QX-020', text: '' }; });
  await page.click('#fab');
  await page.locator('#add-menu input[capture]').first().setInputFiles(await cardImg(page));
  await page.click('#fit-orig');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-020');
  await expect(page.locator('#modal .nohelp')).toBeHidden();
});

test('まとめて追加：番号が空の行に拡大と候補。ほかの行が使った番号は候補にしない', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await shelf(page, QX, { prefix: 'QX-', digits: 3, last: 30 });
  await page.evaluate(() => { window.__bulkNoRead = true; });
  await page.click('#fab');
  const files = [await cardImg(page), await cardImg(page)];
  await page.locator('#bulk-pick input').setInputFiles(files);
  await expect(page.locator('#bulk-progress')).toHaveText('2 / 2 枚 処理が終わりました', { timeout: 100_000 });
  const rows = page.locator('#bulk-list .brow');
  await expect(rows.locator('.nohelp:visible')).toHaveCount(2);
  await expect(rows.nth(0).locator('canvas.nozoom')).toHaveAttribute('data-area', 'bl2');
  expect((await inked(page, '#bulk-list .brow:nth-child(1) canvas.nozoom')).n).toBeGreaterThan(20);
  await expect(rows.nth(0).locator('[data-action=nohelp-cand]')).toHaveText('候補：QX-013');
  await rows.nth(0).locator('[data-action=nohelp-cand]').click();
  await expect(rows.nth(0).locator('input[name=no]')).toHaveValue('QX-013');
  await expect(rows.nth(0).locator('.nohelp')).toBeHidden();
  await expect(rows.nth(1).locator('[data-action=nohelp-cand]')).toHaveText('候補：QX-014'); // 同じ番号を出さない
  // 見えにくいときの切りかえも行ごと
  await rows.nth(1).locator('[data-action=nohelp-next]').click();
  await expect(rows.nth(1).locator('canvas.nozoom')).toHaveAttribute('data-area', 'br');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test.describe('くわしいモード', () => {
test.use({ storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'cc.defaultMode', value: 'detail' }] }] } });
test('くわしい（1枚ずつ追加の確認画面）：番号が空のとき拡大が出る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.evaluate(() => { window.__ocrFake = { no: '', text: '' }; });
  await page.click('#fab');
  await page.locator('#scan-btn input').setInputFiles(await cardImg(page));
  await page.click('#fit-orig');
  await expect(page.locator('#modal h3', { hasText: 'この内容でいいですか？' })).toBeVisible();
  await expect(page.locator('#modal .nohelp')).toBeVisible();
  await expect(page.locator('#modal canvas.nozoom')).toHaveAttribute('data-area', 'bl2');
  await page.click('#modal [data-action=nohelp-next]');
  await expect(page.locator('#modal canvas.nozoom')).toHaveAttribute('data-area', 'br');
  await page.fill('#modal input[name=no]', 'QX-001');
  await expect(page.locator('#modal .nohelp')).toBeHidden();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
});
