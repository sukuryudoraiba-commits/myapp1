// Issue #74：はじめての案内・戻る操作・レビューで見つかった細かい点。名前はすべて架空
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });

async function makeImg(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = '#39c'; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
async function makeShelf(page, name = 'ほしぞら') {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}
async function addCard(page) {
  await page.setInputFiles('#view .easycam input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
}
// IndexedDB に、持っているカードを入れる（棚は makeShelf で作ったもの）
async function seedCards(page, cards) {
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        cards.forEach((c, i) => {
          t.objectStore('cards').put({ id: 'seed' + i, catalogId: g.result[0].id, no: c.no, name: c.name, rarity: '', tags: {}, createdAt: 1000 + i });
          t.objectStore('owned').put({ cardId: 'seed' + i, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  await page.reload();
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const steps = (page) => page.locator('#easy-guide .gsteps li');

for (const scheme of ['light', 'dark']) {
  test(`案内カード：3ステップが順に進み、× で閉じると再読み込みでも出ない（360px・${scheme}）`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const g = page.locator('#easy-guide');
    await expect(g).toBeVisible();
    await expect(steps(page)).toHaveCount(3);
    await expect(steps(page).nth(0)).toContainText('棚を作る（例：シーズン1）');
    await expect(steps(page).nth(1)).toContainText('カードを撮って追加');
    await expect(steps(page).nth(2)).toContainText('デコして楽しむ');
    // 案内は「マイ棚」の見出しより上
    const [gy, hy] = await page.evaluate(() => [document.querySelector('#easy-guide').getBoundingClientRect().top, document.querySelector('.etitle').getBoundingClientRect().top]);
    expect(gy).toBeLessThan(hy);
    await expect(steps(page).nth(0)).toHaveAttribute('aria-current', 'step');
    expect(await noHScroll(page)).toBe(true);

    // ① 棚を作ると ① がチェック、② が今のステップ
    await makeShelf(page);
    await page.click('[data-action=easy-back]');
    await expect(steps(page).nth(0)).toHaveClass(/done/);
    await expect(steps(page).nth(0).locator('svg')).toHaveCount(1);
    await expect(steps(page).nth(1)).toHaveAttribute('aria-current', 'step');
    // ② カードを足すと ③ が今のステップ
    await page.locator('.etile:not(.eadd)').first().click();
    await addCard(page);
    await page.click('[data-action=easy-back]');
    await expect(steps(page).nth(1)).toHaveClass(/done/);
    await expect(steps(page).nth(2)).toHaveAttribute('aria-current', 'step');
    // 再読み込みでも案内は続く（まだ閉じていない）
    await page.reload();
    await expect(g).toBeVisible();
    await expect(steps(page).nth(2)).toHaveAttribute('aria-current', 'step');
    // ③ デコを保存すると、3つともチェック
    await page.locator('.etile:not(.eadd)').first().click();
    await page.click('.ehead [data-action=deco-open]');
    await page.click('[data-action=deco-save]');
    await expect(page.locator('#modal')).toBeHidden();
    await page.click('[data-action=easy-back]');
    await expect(page.locator('#easy-guide .gsteps li.done')).toHaveCount(3);
    expect(await noHScroll(page)).toBe(true);
    // × で閉じる → 再読み込みでも出ない
    const close = g.locator('[data-action=guide-off]');
    await expect(close).toHaveAttribute('aria-label', '案内を閉じる');
    await close.click();
    await expect(g).toHaveCount(0);
    await page.reload();
    await expect(page.locator('#easy-shelves')).toBeVisible();
    await expect(g).toHaveCount(0);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('案内は、データがまったくない はじめてのときだけ。古いデータ（案内の印なし）には出ない。空の棚の説明も具体的', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page);
  await expect(page.locator('#easy-empty')).toContainText('下のボタンから、カードを撮って追加できます');
  await page.click('[data-action=easy-back]');
  await page.evaluate(() => localStorage.removeItem('cc.guideOn')); // 案内ができる前から使っている人の状態
  await page.reload();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#easy-guide')).toHaveCount(0);
  // 値がこわれていても動く
  await page.evaluate(() => localStorage.setItem('cc.guideOn', '???'));
  await page.reload();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#easy-guide')).toHaveCount(0);
});

test('はじめてカードを足したあと、1回だけ「ホーム画面に追加」を帯で案内する（重ねて出さない）', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page);
  await addCard(page);
  await page.click('[data-action=easy-back]');
  // お知らせは帯1つだけ：バックアップが先。「あとで」を押すと、ホーム画面の案内が1つだけ出る
  await expect(page.locator('.strip')).toHaveCount(1);
  await expect(page.locator('#backup-notice')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.click('#backup-notice [data-action=backup-later]');
  const strip = page.locator('#a2hs-hint');
  await expect(strip).toContainText('ホーム画面に追加するとアプリのように使えます');
  await expect(page.locator('.strip')).toHaveCount(1);
  // 再読み込みや、2枚目のカードでは、もう出ない（1回だけ）
  await page.reload();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.locator('.etile:not(.eadd)').first().click();
  await addCard(page);
  await page.click('[data-action=easy-back]');
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
});

test('デコ：「棚の中」にすると見出しが「棚の中をデコ」。背景の「なし」は斜線アイコン（名前は「なし」）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await makeShelf(page);
  await page.click('.ehead [data-action=deco-open]');
  await expect(page.locator('#deco-title')).toHaveText('表紙をデコ');
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-title')).toHaveText('棚の中をデコ');
  const none = page.locator('#deco-in-bg [aria-label="なし"]');
  await expect(none).toHaveCount(1);
  await expect(none.locator('svg')).toHaveCount(1); // 文字ではなく、アイコン
  expect((await none.textContent()).trim()).toBe('');
  const [sw, sh] = await none.evaluate((e) => [e.scrollWidth <= e.clientWidth, e.scrollHeight <= e.clientHeight]);
  expect([sw, sh]).toEqual([true, true]);
  await page.click('[data-action=deco-where][data-v=cover]');
  await expect(page.locator('#deco-title')).toHaveText('表紙をデコ');
});

test('バインダー表示：長い名前は小さい文字で2行まで（「ほしぞ…」と切れない）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await makeShelf(page);
  await seedCards(page, [{ no: 'A-01', name: 'ほしぞらのきらきらカード', qty: 1 }, { no: 'A-02', name: 'ほしぞら', qty: 1 }]);
  await page.locator('.etile:not(.eadd)').first().click();
  await page.click('.ehead [data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  const nm = page.locator('.bpocket .ecn').first();
  await expect(nm).toHaveText('ほしぞらのきらきらカード');
  const m = await nm.evaluate((e) => {
    const cs = getComputedStyle(e);
    return { fs: parseFloat(cs.fontSize), lines: Math.round(e.getBoundingClientRect().height / parseFloat(cs.lineHeight)), clip: e.scrollHeight <= e.clientHeight + 1, ell: cs.whiteSpace };
  });
  expect(m.fs).toBeLessThanOrEqual(12);
  expect(m.lines).toBeLessThanOrEqual(2);
  expect(m.clip).toBe(true); // 2行で収まって、切れていない
  expect(m.ell).not.toBe('nowrap');
  expect(await noHScroll(page)).toBe(true);
});

for (const scheme of ['light', 'dark']) {
  test(`足りない番号：小さい4列の枠。番号は1回だけ（360px・${scheme}）`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await makeShelf(page, 'ためし棚');
    await seedCards(page, [
      ...Array.from({ length: 3 }, (_, i) => ({ no: `E1-0${i + 1}`, name: `カード${i + 1}`, qty: 1 })),
      { no: 'E1-09', name: 'ねむりねこ', qty: 0 },
    ]);
    await page.locator('.etile:not(.eadd)').first().click();
    await page.click('.ehead [data-action=shelf-menu]');
    await page.click('[data-action=shelf-goal]');
    await page.fill('#modal input[name=last]', '20');
    await page.click('#modal button.primary');
    await expect(page.locator('#modal')).toBeHidden();
    await page.click('#goal-bar');
    const tiles = page.locator('#goal-missing .ecard');
    await expect(tiles).toHaveCount(17);
    // 4列
    const xs = await tiles.evaluateAll((els) => els.slice(0, 8).map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(xs).size).toBe(4);
    const w0 = await tiles.first().evaluate((e) => e.getBoundingClientRect().width);
    expect(w0).toBeLessThan(90);
    // 番号は1回だけ
    for (const no of ['E1-04', 'E1-09']) {
      const t = page.locator(`#goal-missing label[data-no="${no}"]`);
      expect(((await t.innerText()).match(new RegExp(no, 'g')) || []).length).toBe(1);
    }
    await expect(page.locator('#goal-missing label[data-no="E1-09"]')).toContainText('ねむりねこ');
    expect(await noHScroll(page)).toBe(true);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('戻る操作：モーダルは「戻る」で閉じる。棚の中からは「戻る」でマイ棚へ。ページは離れない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page); // 作ると棚の中に入る
  await expect(page.locator('#easy-shelf-name')).toBeVisible();
  // 棚の中でメニュー（モーダル）を開く → 戻る → モーダルだけ閉じる
  await page.click('.ehead [data-action=shelf-menu]');
  await expect(page.locator('#modal')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-shelf-name')).toBeVisible();
  // もう一度 戻る → マイ棚
  await page.goBack();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#easy-shelf-name')).toHaveCount(0);
  expect(page.url()).toMatch(/\/$/);
  // 棚を開く → 「マイ棚」ボタンで戻ったあと、「戻る」を押しても棚は開かない・おかしくならない
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#easy-shelf-name')).toBeVisible();
  await page.click('[data-action=easy-back]');
  await expect(page.locator('#easy-shelves')).toBeVisible();
  // マイ棚でモーダル（棚を作る）→ 戻る → 閉じる
  await page.click('[data-action=easy-new-shelf]');
  await expect(page.locator('#modal')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  // 「キャンセル」で閉じたあとも、戻る操作の数が合う（棚に入ってモーダル→ボタンで閉じる→戻る→マイ棚）
  await page.locator('.etile:not(.eadd)').first().click();
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('操作のあとのトーストは、「＋」ボタンや下のタブと重ならない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await makeShelf(page);
  await addCard(page);
  await expect(page.locator('#fab')).toBeVisible();
  await page.evaluate(() => toast('テスト：保存しました'));
  const toast = page.locator('#toast');
  await expect(toast).toBeVisible();
  const box = await toast.boundingBox();
  const fab = await page.locator('#fab').boundingBox();
  const tab = await page.locator('.tabbar').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(fab.y - 4); // 「＋」の上
  expect(box.y + box.height).toBeLessThanOrEqual(tab.y);
  // 「元に戻す」つきのお知らせも同じ
  await page.evaluate(() => undoToast('削除しました', 4000));
  const b2 = await toast.boundingBox();
  expect(b2.y + b2.height).toBeLessThanOrEqual(fab.y - 4);
  expect(b2.x).toBeGreaterThanOrEqual(0);
  expect(b2.x + b2.width).toBeLessThanOrEqual(360);
});
