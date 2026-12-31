// バインダー棚とバインダーの編集・削除（Issue #4）。Issue #35 から、バインダーは弾を作るとできる
const { test, expect } = require('./base');
const { watch, editBinder, openMore, saveToShelf } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
}

async function addCard(page, name, no, qty) {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.fill('input[name=no]', no);
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

test('バインダーの見た目を編集すると棚に並び、プレビューが選ぶとすぐ変わり、再読み込みしても残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await addSet(page, 'おきにいり', 5);
  await editBinder(page, 'おきにいり');

  // 選択肢の数
  await expect(page.locator('#icon-pane .sw')).toHaveCount(13); // 「なし」＋12個
  await expect(page.locator('#folder-preview .ic')).toHaveText(''); // はじめはマークなし
  await expect(page.locator('#color-pane .sw')).toHaveCount(6);
  await expect(page.locator('#grad-pane .sw')).toHaveCount(6);
  await expect(page.locator('input[name=pockets]')).toHaveCount(4);

  // プレビューに即反映
  await expect(page.locator('#folder-preview .nm')).toHaveText('おきにいり');
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#icon-pane .sw >> nth=4');
  await expect(page.locator('#folder-preview .ic')).toHaveText('👑');
  await page.click('#color-pane .sw >> nth=2');
  await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-color', 'rgb(168, 230, 207)');
  await page.click('#grad-pane .sw >> nth=1');
  await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-image', /linear-gradient/);
  await expect(page.locator('#grad-pane .sw >> nth=1')).toHaveClass(/on/);
  await expect(page.locator('#color-pane .sw.on')).toHaveCount(0);

  await page.check('input[name=pockets][value="4"]');
  await saveToShelf(page);

  const binder = page.locator('.shelf .binder:not(.add)');
  await expect(binder).toHaveCount(1);
  await expect(binder.locator('.nm')).toHaveText('おきにいり');
  await expect(binder.locator('.ic')).toHaveText('👑');
  await expect(binder.locator('.cover')).toHaveCSS('background-image', /linear-gradient/);

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText('おきにいり');
  await page.click('.shelf .binder:not(.add) .open');
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#icon-pane .sw.on')).toHaveText('👑');
  await expect(page.locator('#grad-pane .sw.on')).toHaveCount(1);
  await expect(page.locator('input[name=pockets][value="4"]')).toBeChecked();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('コンプ率は入れた弾のカードのうち持っている種類の割合（複数の弾・くわしい設定）', async ({ page }) => {
  await page.goto('/');
  await addSet(page, 'テスト第1弾', 4);
  await addSet(page, 'テスト第2弾', 4);
  await addSet(page, 'ひもづけない弾', 4);
  await page.click('#fab');
  await page.fill('input[name=name]', 'a1');
  await page.selectOption('select[name=setId]', { label: 'テスト第1弾' });
  await page.fill('input[name=qty]', '1');
  await page.locator('#modal button.primary').click();
  await page.click('#fab');
  await page.fill('input[name=name]', 'a2');
  await page.selectOption('select[name=setId]', { label: 'テスト第1弾' });
  await page.fill('input[name=qty]', '0');
  await page.locator('#modal button.primary').click();
  await page.click('#fab');
  await page.fill('input[name=name]', 'b1');
  await page.selectOption('select[name=setId]', { label: 'テスト第2弾' });
  await page.fill('input[name=qty]', '2');
  await page.locator('#modal button.primary').click();
  await page.click('#fab');
  await page.fill('input[name=name]', 'c1');
  await page.selectOption('select[name=setId]', { label: 'ひもづけない弾' });
  await page.fill('input[name=qty]', '0');
  await page.locator('#modal button.primary').click();

  // 1つめのバインダーに、第2弾も入れる（くわしい設定は、はじめはたたまれている）
  await editBinder(page, 'テスト第1弾');
  await expect(page.locator('#folder-more')).not.toHaveJSProperty('open', true);
  await page.fill('input[name=name]', '2つ入り');
  await openMore(page);
  await page.getByLabel('テスト第2弾').check();
  await saveToShelf(page);
  // 3枚中2種類 = 67%。第2弾・第3弾のバインダーは、そのまま残る
  await expect(page.locator('.binder:not(.add) .pc')).toHaveText(['67%（2 / 3）', '100%（1 / 1） 👑', '0%（0 / 1）']);
  await expect(page.locator('.binder .prog b').first()).toHaveCSS('width', /\d/);
});

test('バインダーを編集でき、削除しても弾とカードは消えない（起動すると弾のバインダーがもどる）', async ({ page }) => {
  await page.goto('/');
  await addSet(page, 'テスト第1弾', 2);
  await addCard(page, 'ブーツ', '01', 1);
  await expect(page.locator('.binder:not(.add) .pc')).toHaveText('100%（1 / 1） 👑');

  await page.click('.binder .open');
  await page.click('[data-action=edit-folder]');
  await page.fill('input[name=name]', 'あたらしい名前');
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#color-pane .sw >> nth=0');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('.btitle')).toContainText('あたらしい名前');
  await page.click('[data-action=close-folder]');
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText('あたらしい名前');

  await page.click('.binder .open');
  await page.click('[data-action=edit-folder]');
  await page.click('[data-action=delete-folder]');
  await page.click('[data-action=delete-folder-only]'); // 「バインダーだけ消す」（Issue #36）
  await expect(page.locator('.binderview')).toHaveCount(0); // 削除後は棚にもどる
  await expect(page.locator('.shelf')).toBeVisible();
  await expect(page.locator('.shelf .binder:not(.add)')).toHaveCount(0);
  // シーズンとカードは残る
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .count')).toHaveText('1 / 2枚');
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .nm')).toHaveText(['ブーツ']);
  // 「バインダーだけ消す」を選んだシーズンは、起動してもバインダーを作り直さない（詳しくは season-term.spec.js）
  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add)')).toHaveCount(0);
});

test('360px幅で横スクロールが出ない（長い名前・複数のバインダー）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
    await page.fill('input[name=name]', `とてもながいなまえの弾${i}`.repeat(2).slice(0, 40));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
    await page.locator('#modal button.primary').click();
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await expect(page.locator('.shelf .binder:not(.add)')).toHaveCount(3);
});
