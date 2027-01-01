// バインダー表示（Issue #5）と、バインダー棚まわりの小さな修正
const { test, expect } = require('./base');
const { openCardMore, watch, editBinder, openMore, saveToShelf } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
}

async function addCard(page, set, no, name, qty, rarity = '') {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.selectOption('select[name=setId]', { label: set });
  await page.fill('input[name=no]', no);
  await page.fill('input[name=rarity]', rarity);
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// 弾を作るとバインダーができるので、先頭の弾のバインダーを編集して、名前・ポケット数・入れる弾を変える
async function addFolder(page, name, pockets, sets) {
  await editBinder(page, sets[0]);
  await page.fill('input[name=name]', name);
  await page.check(`input[name=pockets][value="${pockets}"]`);
  await openMore(page);
  for (const s of sets.slice(1)) await page.getByLabel(s).check();
  await saveToShelf(page);
}

// 10枚（01〜10）。1・2・3・10 を持っている（02 は2枚、03 は3枚）
async function setup(page, pockets) {
  await page.goto('/');
  await addSet(page, 'テスト弾', 10);
  const owned = { 1: 1, 2: 2, 3: 3, 10: 1 };
  for (let i = 1; i <= 10; i++) {
    const no = String(i).padStart(2, '0');
    await addCard(page, 'テスト弾', no, `カード${no}`, owned[i] || 0, i === 1 ? 'SR' : '');
  }
  await addFolder(page, 'ためしバインダー', pockets, ['テスト弾']);
}

test('棚のバインダーを開くと、ポケットに番号順で並び、未所持は画像なしの空きポケットになる', async ({ page }) => {
  const w = watch(page);
  await setup(page, 9);
  await page.click('.shelf .binder:not(.add) .open');

  // 背景にバインダーの表紙が使われる
  await expect(page.locator('.binderview')).toHaveCSS('background-color', /rgb/);
  await expect(page.locator('.btitle')).toContainText('ためしバインダー');
  await expect(page.locator('#binder-pct')).toHaveText('40%（4 / 10）');

  // 9ポケット・3列・番号順
  await expect(page.locator('.pocket')).toHaveCount(9);
  await expect(page.locator('.pocket .pno')).toHaveText(['01', '02', '03', '04', '05', '06', '07', '08', '09']);
  const cols = await page.locator('.pockets-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(cols).toBe(3);

  // 持っているカード：名前、2枚以上は枚数
  await expect(page.locator('.pocket.own')).toHaveCount(3);
  await expect(page.locator('.pocket.own >> nth=0')).toContainText('カード01');
  await expect(page.locator('.pocket.own >> nth=0 >> .pqty')).toHaveCount(0);
  await expect(page.locator('.pocket.own >> nth=1 >> .pqty')).toHaveText('×2');
  await expect(page.locator('.pocket.own >> nth=2 >> .pqty')).toHaveText('×3');

  // 持っていないカード：番号・名前・「未所持」だけで、画像要素や背景画像がない
  const empty = page.locator('.pocket.empty');
  await expect(empty).toHaveCount(6);
  await expect(empty.first()).toContainText('04');
  await expect(empty.first()).toContainText('カード04');
  await expect(empty.first()).toContainText('未所持');
  expect(await empty.first().locator('img').count()).toBe(0);
  await expect(empty.first()).toHaveCSS('background-image', 'none');

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('ポケット数に合わせて 4・2・1 の並びになる', async ({ page }) => {
  await setup(page, 4);
  await page.click('.shelf .binder:not(.add) .open');
  await expect(page.locator('.pocket')).toHaveCount(4);
  const cols = (sel) => page.locator(sel).evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(await cols('.pockets-grid')).toBe(2);
  await expect(page.locator('#binder-pageno')).toHaveText('1 / 3 ページ');

  for (const [n, count, c] of [[2, 2, 2], [1, 1, 1]]) {
    await page.click('[data-action=edit-folder]');
    await page.check(`input[name=pockets][value="${n}"]`);
    await page.locator('#modal button.primary').click();
    await expect(page.locator('.pocket')).toHaveCount(count);
    expect(await cols('.pockets-grid')).toBe(c);
  }
});

test('ページ送り：前後のボタン・ページの点・絞り込みで1ページ目に戻る', async ({ page }) => {
  await setup(page, 4);
  await page.click('.shelf .binder:not(.add) .open');
  await expect(page.locator('.dot')).toHaveCount(3);
  await expect(page.locator('[data-action=binder-prev]')).toBeDisabled();

  await page.click('[data-action=binder-next]');
  await expect(page.locator('.pocket .pno')).toHaveText(['05', '06', '07', '08']);
  await expect(page.locator('.dot.on')).toHaveCount(1);
  await page.click('[data-action=binder-next]');
  await expect(page.locator('.pocket .pno')).toHaveText(['09', '10']);
  await expect(page.locator('[data-action=binder-next]')).toBeDisabled();

  await page.click('.dot >> nth=0');
  await expect(page.locator('.pocket .pno')).toHaveText(['01', '02', '03', '04']);
  await page.click('[data-action=binder-next]');
  await page.click('[data-action=binder-prev]');
  await expect(page.locator('#binder-pageno')).toHaveText('1 / 3 ページ');

  // 3ページ目で絞り込むと1ページ目から表示される
  await page.click('.dot >> nth=2');
  await page.click('[data-action=binder-show][data-v=missing]');
  await expect(page.locator('#binder-pageno')).toHaveText('1 / 2 ページ');
});

test('左右スワイプでもページ送りできる', async ({ page }) => {
  await setup(page, 4);
  await page.click('.shelf .binder:not(.add) .open');
  const swipe = (from, to) => page.evaluate(([a, b]) => {
    const el = document.querySelector('#binder-pages');
    const mk = (type, x) => {
      const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    };
    mk('touchstart', a); mk('touchend', b);
  }, [from, to]);
  await swipe(300, 100);
  await expect(page.locator('#binder-pageno')).toHaveText('2 / 3 ページ');
  await swipe(100, 300);
  await expect(page.locator('#binder-pageno')).toHaveText('1 / 3 ページ');
});

test('絞り込み：すべて／未所持だけ／ダブり。コンプ率は絞り込みで変わらない', async ({ page }) => {
  await setup(page, 9);
  await page.click('.shelf .binder:not(.add) .open');

  await page.click('[data-action=binder-show][data-v=missing]');
  await expect(page.locator('.pocket')).toHaveCount(6);
  await expect(page.locator('.pocket.own')).toHaveCount(0);
  await expect(page.locator('[data-v=missing]')).toHaveAttribute('aria-pressed', 'true');

  await page.click('[data-action=binder-show][data-v=dupes]');
  await expect(page.locator('.pocket .pno')).toHaveText(['02', '03']);
  await expect(page.locator('#binder-pct')).toHaveText('40%（4 / 10）');

  await page.click('[data-action=binder-show][data-v=all]');
  await expect(page.locator('.pocket')).toHaveCount(9);
});

test('ポケットをタップするとカード詳細が開き、編集画面から保存するとバインダーに反映される', async ({ page }) => {
  await setup(page, 9);
  await page.click('.shelf .binder:not(.add) .open');
  await page.locator('.pocket.empty').first().click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click(); // カード詳細 → 編集フォーム
  await expect(page.locator('#modal input[name=name]')).toHaveValue('カード04');
  await page.fill('input[name=qty]', '1');
  await page.locator('#modal button.primary').click();

  // バインダーを開いたまま反映される
  await expect(page.locator('.binderview')).toBeVisible();
  await expect(page.locator('.pocket.own')).toHaveCount(4);
  await expect(page.locator('#binder-pct')).toHaveText('50%（5 / 10）');

  // 棚にもどる・再度開く
  await page.click('[data-action=close-folder]');
  await expect(page.locator('.binder .pc')).toHaveText('50%（5 / 10）');
});

test('カードのない弾のバインダー：棚の表示とバインダーの案内。弾を外すと「弾が入っていません」', async ({ page }) => {
  await page.goto('/');
  await addSet(page, 'からっぽ弾', 3);
  await addSet(page, 'からっぽ弾2', 3);
  // 2つめのバインダーから、くわしい設定で弾を外す
  await editBinder(page, 'からっぽ弾2');
  await openMore(page);
  await page.getByLabel('からっぽ弾2').uncheck();
  await saveToShelf(page);
  await expect(page.locator('.binder:not(.add) .pc')).toHaveText(['まだカードがありません', 'シーズンが入っていません']);
  await page.locator('.binder:not(.add) .open >> nth=0').click();
  await expect(page.locator('.bempty')).toContainText('まだカードがありません');
  await page.click('[data-action=close-folder]');
  await page.locator('.binder:not(.add) .open >> nth=1').click();
  await expect(page.locator('.bempty')).toContainText('シーズンがまだ入っていません');
});

test('ダークモード・360px幅：横スクロールなし、表紙の色の見本に枠線がある', async ({ browser }) => {
  const ctx = await browser.newContext({ colorScheme: 'dark', viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await setup(page, 9);
  await page.click('.shelf .binder:not(.add) .open');
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(await overflow()).toBe(false);
  await expect(page.locator('.pocket.empty').first()).toBeVisible();

  await page.click('[data-action=edit-folder]');
  const dark = page.locator('#color-pane .sw >> nth=5');
  await expect(dark).toHaveCSS('background-color', 'rgb(58, 42, 53)');
  const border = await dark.evaluate((el) => { const s = getComputedStyle(el); return { w: s.borderTopWidth, c: s.borderTopColor, bg: s.backgroundColor }; });
  expect(parseFloat(border.w)).toBeGreaterThanOrEqual(2);
  expect(border.c).not.toBe(border.bg);
  // 背景（ダークモードの #1d1620）とも区別できる枠線の色
  expect(border.c).not.toBe('rgb(29, 22, 32)');
  await ctx.close();
});
