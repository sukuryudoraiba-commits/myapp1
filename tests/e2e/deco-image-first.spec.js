// Issue #112：デコは「画像を選ぶ」が主役。色・模様などは「さらに細かく」にしまう。名前はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

async function makeImg(page, color = '#d33', w = 60, h = 80) {
  const b64 = await page.evaluate(([color, w, h]) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return cv.toDataURL('image/png').split(',')[1];
  }, [color, w, h]);
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function openDeco(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=deco-open]');
  await expect(page.locator('#deco-preview')).toBeVisible();
}
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('表紙：いちばん上が大きな「画像を選ぶ」。色の棚でも「さらに細かく」は閉じている', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const w = watch(page);
  await openDeco(page);
  const main = page.locator('#deco-cover-pane label.btn.primary', { hasText: '画像を選ぶ' });
  await expect(main).toBeVisible();
  const first = await page.locator('#deco-cover-pane').evaluate((p) => p.querySelector('label, button, summary').textContent.trim());
  expect(first).toContain('画像を選ぶ');
  expect((await main.boundingBox()).width).toBeGreaterThan(250);
  await expect(page.locator('#deco-cover-more')).toHaveJSProperty('open', false);
  await expect(page.locator('[aria-label="いろ：きいろ"]')).toBeHidden();
  await expect(page.locator('#deco-cover-more summary')).toHaveText('さらに細かく');
  await expect(page.locator('#deco-unimage')).toBeHidden();
  expect(await noHScroll(page)).toBe(true);
  expect(w.external).toEqual([]);
});

test('表紙：画像にすると「さらに細かく」は閉じ、色は見えない。開くと今までどおり選べて保存される。「画像を外す」で前の色に戻る', async ({ page }) => {
  await openDeco(page);
  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('[aria-label="いろ：きいろ"]');
  await page.setInputFiles('#deco-cover-pane input[data-action=deco-photo]', await makeImg(page));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect(page.locator('#deco-unimage')).toBeVisible();
  await expect(page.locator('#deco-preview .cover')).toHaveCSS('background-image', /url/);
  // 外すと、前の色（きいろ）に戻り、細かい選択が開く
  await page.click('#deco-unimage');
  await expect(page.locator('#deco-unimage')).toBeHidden();
  await expect(page.locator('[aria-label="いろ：きいろ"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#deco-cover-more')).toHaveJSProperty('open', true);
  // 画像のまま保存して開き直すと、閉じていて色のボタンは見えない
  await page.setInputFiles('#deco-cover-pane input[data-action=deco-photo]', await makeImg(page, '#36c'));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=deco-open]');
  await expect(page.locator('#deco-cover-more')).toHaveJSProperty('open', false);
  await expect(page.locator('[aria-label="いろ：ピンク"]')).toBeHidden();
  await page.click('#deco-cover-more summary');
  await page.click('[aria-label="いろ：ピンク"]');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  expect(await page.evaluate(() => state.folders[0].cover.type)).toBe('color');
});

test('表紙：画像だけの棚から外すと、最初の色に戻る', async ({ page }) => {
  await openDeco(page);
  await page.setInputFiles('#deco-cover-pane input[data-action=deco-photo]', await makeImg(page));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=deco-open]');
  await page.click('#deco-unimage');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  const c = await page.evaluate(() => ({ cover: state.folders[0].cover, first: Store.FOLDER_COLORS[0] }));
  expect(c.cover).toEqual({ type: 'color', value: c.first });
});

test('棚の中：「背景の画像を選ぶ」とバインダー／ふつうの切りかえが、開かずに見える・押せる', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openDeco(page);
  await page.click('[data-action=deco-where][data-v=inside]');
  const pane = page.locator('#deco-inside-pane');
  const first = await pane.evaluate((p) => p.querySelector('label, button, summary').textContent.trim());
  expect(first).toContain('背景の画像を選ぶ');
  await expect(pane.locator('label.btn.primary')).toBeVisible();
  // 背景が「なし」の初期状態：細かい選択は閉じている
  await expect(page.locator('#deco-in-more')).toHaveJSProperty('open', false);
  await expect(page.locator('[aria-label="背景のいろ：きいろ"]')).toBeHidden();
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await expect(page.locator('[data-action=deco-in-layout][data-v=binder]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-action=deco-in-layout][data-v=list]');
  await expect(page.locator('[data-action=deco-in-layout][data-v=list]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  // 背景を画像にすると、暗さがすぐ見える
  await expect(page.locator('#deco-in-dimbox')).toBeHidden();
  await page.setInputFiles('#deco-in-photo', await makeImg(page));
  await expect(page.locator('#deco-in-dimbox')).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  // 「さらに細かく」を開くと背景の色・マスの数・ふちが出て、保存される
  await page.click('#deco-in-more summary');
  await page.click('[aria-label="背景のいろ：きいろ"]');
  await page.click('[data-action=deco-in-pocket][data-v="4"]');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  const ins = await page.evaluate(() => state.folders[0].inside);
  expect(ins.layout).toBe('binder');
  expect(ins.pocket).toBe(4);
  expect(ins.bg.type).toBe('color');
});

test('棚の中：背景が色の棚でも「さらに細かく」は閉じている。ダークモードでも読める', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDeco(page);
  await page.click('[data-action=deco-where][data-v=inside]');
  await page.click('#deco-in-more summary');
  await page.click('[aria-label="背景のいろ：きいろ"]');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-in-more')).toHaveJSProperty('open', false);
  const col = await page.locator('#deco-in-more summary').evaluate((e) => { const c = getComputedStyle(e).color.match(/\d+/g).map(Number); return (c[0] + c[1] + c[2]) / 3; });
  expect(col).toBeGreaterThan(128); // 暗い背景の上で、文字が明るい
});

test('設定の見た目：「画像を選ぶ」が主ボタン。「最初のアイコンに戻す」と「画像をはずす」は「さらに細かく」の中', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const w = watch(page);
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#look-box')).toBeVisible();
  await expect(page.locator('#look-box label.btn.primary')).toHaveCount(2);
  await expect(page.locator('[data-action=look-icon-reset]')).toBeHidden();
  await expect(page.locator('[data-action=look-header-clear]')).toBeHidden();
  await page.click('#look-icon-more summary');
  await expect(page.locator('[data-action=look-icon-reset]')).toBeVisible();
  await page.click('#look-header-more summary');
  await expect(page.locator('[data-action=look-header-clear]')).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
  expect(w.external).toEqual([]);
});
