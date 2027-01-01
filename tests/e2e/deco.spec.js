// かんたんモードで たなの ひょうしを かざる（Issue #54）。名前はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeImg(page, color = '#d33', w = 80, h = 40) {
  const b64 = await page.evaluate(([color, w, h]) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return cv.toDataURL('image/png').split(',')[1];
  }, [color, w, h]);
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function makeShelf(page, name) {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

async function addCard(page, color) {
  await page.setInputFiles('#view .easycam input', await makeImg(page, color, 50, 70));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
}

const previewCover = (page) => page.locator('#deco-preview .cover');
const tileCover = (page) => page.locator('#easy-shelves .etile:not(.eadd) .cover').first();
const bg = (loc) => loc.evaluate((e) => e.style.cssText);

// たなを つくると、そのまま たなの中が ひらく。その中の「🎀 かざる」から かざる画面を開く
async function openDeco(page) {
  const b = page.locator('[data-action=deco-open]');
  const box = await b.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(48);
  await b.click();
  await expect(page.locator('#deco-preview')).toBeVisible();
}

test('かざる：いろ・もよう・マークが プレビューと たなのタイルに反映され、再読み込みしても残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  const text = await page.locator('#modal').innerText();
  for (const bad of ['バインダー', '弾', 'カタログ', 'フォルダ']) expect(text).not.toContain(bad);

  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('[aria-label="いろ：きいろ"]');
  expect(await bg(previewCover(page))).toContain('255, 216, 138');
  await page.click('[aria-label="グラデーション2"]');
  expect(await bg(previewCover(page))).toContain('linear-gradient');
  await page.click('[aria-label="もよう：ストライプ"]');
  await page.click('[aria-label="もようの いろ：みどり"]');
  expect(await bg(previewCover(page))).toContain('repeating-linear-gradient');
  expect(await bg(previewCover(page))).toContain('168, 230, 207');
  await page.click('[aria-label="マーク：🌸"]');
  await expect(previewCover(page).locator('.ic')).toHaveText('🌸');
  await expect(page.locator('[aria-label="マーク：🌸"]')).toHaveAttribute('aria-pressed', 'true');

  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=easy-back]');
  await expect(tileCover(page).locator('.ic')).toHaveText('🌸');
  expect(await bg(tileCover(page))).toContain('repeating-linear-gradient');

  await page.reload();
  await expect(tileCover(page).locator('.ic')).toHaveText('🌸');
  expect(await bg(tileCover(page))).toContain('repeating-linear-gradient');

  // くわしいモードに切りかえても、同じ ひょうし
  await page.click('[data-tab=settings]');
  await page.check('[data-action=mode-toggle]');
  await expect(page.locator('body')).not.toHaveClass(/easy/);
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .cover .ic').first()).toHaveText('🌸');
  expect(await page.locator('.shelf .cover').first().evaluate((e) => e.style.cssText)).toContain('repeating-linear-gradient');
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('かざる：やめると元のまま', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await page.click('[data-action=easy-back]');
  const before = await bg(tileCover(page));
  const mark = await tileCover(page).locator('.ic').innerText();
  await page.click('[data-action=easy-open]');
  await page.click('[data-action=deco-open]');
  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('[aria-label="いろ：くろ"]');
  await page.click('[aria-label="マーク：🍓"]');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=easy-back]');
  expect(await bg(tileCover(page))).toBe(before);
  await expect(tileCover(page).locator('.ic')).toHaveText(mark);
});

test('かざる：じぶんの写真と「このたなのカードから」で表紙が写真になる。外には出ない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await expect(page.locator('#deco-nocards')).toBeVisible();

  await page.setInputFiles('#modal [data-action=deco-photo]', await makeImg(page, '#36c', 200, 100));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect.poll(async () => bg(previewCover(page))).toContain('blob:');
  // 横長の写真を、ひょうしの比率（3:4）で中央から切り抜く
  const size = await page.evaluate(async () => {
    const u = document.querySelector('#deco-preview .cover').style.backgroundImage.match(/url\("?(.*?)"?\)/)[1];
    const im = new Image(); im.src = u; await im.decode();
    return [im.width, im.height];
  });
  expect(Math.abs(size[0] / size[1] - 3 / 4)).toBeLessThan(0.02);
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=easy-back]');
  expect(await bg(tileCover(page))).toContain('blob:');
  await page.reload();
  expect(await bg(tileCover(page))).toContain('blob:');

  // カードを入れて「このたなのカードから」
  await page.click('[data-action=easy-open]');
  await addCard(page, '#3a3');
  await page.click('[data-action=deco-open]');
  await expect(page.locator('#deco-cards .sw')).toHaveCount(1);
  await page.click('#deco-cover-more summary'); // 画像の表紙は「さらに細かく」が閉じている（#112）
  await page.click('[aria-label="いろ：ピンク"]');
  expect(await bg(previewCover(page))).not.toContain('blob:');
  await page.click('#deco-cards .sw');
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect.poll(async () => bg(previewCover(page))).toContain('blob:');
  await page.click('[data-action=deco-save]');
  await page.click('[data-action=easy-back]');
  expect(await bg(tileCover(page))).toContain('blob:');
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('たなのタイルを長押しすると ⋯メニューが開く（ひらかない）', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await page.click('[data-action=easy-back]');
  const tile =page.locator('.etile[data-action=easy-open]');
  const box = await tile.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  // 長押しは ⋯メニューを出す（デコはそこから開く。Issue #60）
  await expect(page.locator('#shelf-menu')).toBeVisible();
  await expect(page.locator('#easy-shelf-name')).toHaveCount(0);
  await page.click('#shelf-menu [data-action=deco-open]');
  await expect(page.locator('#deco-preview')).toBeVisible();
  await page.click('#modal [data-action=close]');
  // ふつうに おすと たなが ひらく
  await tile.click();
  await expect(page.locator('#easy-shelf-name')).toBeVisible();
});

test('360px・ダークモードで かざる画面が読めて、横スクロールが出ない。問い合わせ先の行も出ない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.locator('.decosheet').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  const [fg, bgc] = await page.locator('.decosheet h3').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e.closest('.sheet')).backgroundColor]);
  expect(fg).not.toBe(bgc);
  await page.locator('[data-action=deco-save]').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-action=deco-save]')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#rights')).not.toContainText('問い合わせ先');
});
