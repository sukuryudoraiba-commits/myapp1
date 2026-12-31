// マイ棚のお知らせを細い帯1つにし、はじめのマークをなしにする（Issue #62）。名前はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeImg(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
async function makeShelf(page, name) {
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
// 棚を作ってカードを1枚入れ、マイ棚（ホーム）にもどる
async function setup(page) {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await addCard(page);
  await page.click('[data-action=easy-back]');
  await expect(page.locator('#easy-shelves')).toBeVisible();
}
const height = async (loc) => (await loc.boundingBox()).height;

test('お知らせは同時に2つ出ない。バックアップが先で、細い帯（80px以下）', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await expect(page.locator('#backup-notice')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await expect(page.locator('.strip')).toHaveCount(1);
  expect(await height(page.locator('#backup-notice'))).toBeLessThanOrEqual(80);
  // 棚が見える（帯のすぐ下）
  await expect(page.locator('.etile:not(.eadd)')).toBeInViewport();
  // 帯を閉じると、次のお知らせ（ホーム画面に追加）が1つだけ出る
  await page.click('#backup-notice [data-action=backup-later]');
  await expect(page.locator('#backup-notice')).toHaveCount(0);
  await expect(page.locator('.strip')).toHaveCount(1);
  await expect(page.locator('#a2hs-hint')).toBeVisible();
  expect(await height(page.locator('#a2hs-hint'))).toBeLessThanOrEqual(80);
  expect(w.errors).toEqual([]);
});

test('「やり方」を押したときだけ手順が開く。× で消えて、再読み込みしても出ない', async ({ page }) => {
  await setup(page);
  await page.click('#backup-notice [data-action=backup-later]');
  await expect(page.locator('#a2hs-hint')).toBeVisible();
  await expect(page.locator('#a2hs-steps')).toHaveCount(0);
  await page.click('#a2hs-hint [data-action=a2hs-how]');
  await expect(page.locator('#a2hs-steps')).toContainText('ホーム画面に追加');
  await expect(page.locator('#a2hs-steps')).toContainText('メニュー（⋮）');
  await page.click('#a2hs-hint [data-action=a2hs-how]');
  await expect(page.locator('#a2hs-steps')).toHaveCount(0);
  // × は44px以上
  const box = await page.locator('#a2hs-hint .stclose').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.click('#a2hs-hint .stclose');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await expect(page.locator('.strip')).toHaveCount(0);
});

test('バックアップの帯の × は「あとで」と同じで、その日はもう出ない', async ({ page }) => {
  await setup(page);
  await page.click('#backup-notice .stclose');
  await page.reload();
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('#backup-notice')).toHaveCount(0);
});

test('新しい棚にはマークが出ない（色だけ）。デコで「なし」を選べる', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await page.click('[data-action=easy-back]');
  const ic = page.locator('#easy-shelves .etile:not(.eadd) .cover .ic');
  await expect(ic).toHaveText('ほ'); // マークはなく、棚の名前の頭文字が出る（Issue #106）
  // マークを選ぶ → 「なし」にもどす
  await page.click('[data-action=easy-open]');
  await page.click('[data-action=deco-open]');
  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('[aria-label="マーク：🌸"]');
  await expect(page.locator('#deco-preview .cover .ic')).toHaveText('🌸');
  await page.click('[data-action=deco-none]');
  await expect(page.locator('#deco-preview .cover .ic')).toHaveText('');
  await expect(page.locator('[data-action=deco-none]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[aria-label="マーク：🌸"]');
  await page.click('[data-action=deco-save]');
  await page.click('[data-action=easy-back]');
  await expect(ic).toHaveText('🌸');
  await page.click('[data-action=easy-open]');
  await page.click('[data-action=deco-open]');
  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('[data-action=deco-none]');
  await page.click('[data-action=deco-save]');
  await page.click('[data-action=easy-back]');
  await expect(ic).toHaveText('ほ');
  await page.reload();
  await expect(ic).toHaveText('ほ'); // 保存されている
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：帯と⋯ボタンが読めて、横スクロールが出ない`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 700 });
    await setup(page);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    for (const id of ['#backup-notice', '#a2hs-hint']) {
      await expect(page.locator(id)).toBeVisible();
      expect(await height(page.locator(id))).toBeLessThanOrEqual(80);
      expect(await over()).toBe(false);
      const b = await page.locator(`${id} .stclose`).boundingBox();
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
      if (id === '#a2hs-hint') {
        await page.click('#a2hs-hint [data-action=a2hs-how]');
        await expect(page.locator('#a2hs-steps')).toBeVisible();
        expect(await over()).toBe(false);
      } else {
        await page.click('#backup-notice .stclose');
      }
    }
    // ⋯ボタン：押せる大きさ44px以上・見える丸は半透明の白
    const more = page.locator('.etilewrap .emore');
    const mb = await more.boundingBox();
    expect(mb.width).toBeGreaterThanOrEqual(44);
    expect(mb.height).toBeGreaterThanOrEqual(44);
    expect(await more.locator('svg').evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/rgba\(255, 255, 255, 0\.7/);
  });
}
