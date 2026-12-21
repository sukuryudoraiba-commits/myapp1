// シールを はりやすく（Issue #58）。名前はすべて架空
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeShelf(page, name) {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

async function openDeco(page) {
  await page.click('[data-action=deco-open]');
  await expect(page.locator('#deco-preview')).toBeVisible();
}

const draft = (page) => page.evaluate(() => decoDraft.stickers.map((s) => ({ ...s })));
const inView = (page, sel) => page.locator(sel).evaluate((e) => {
  const r = e.getBoundingClientRect();
  return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth && r.height > 0;
});

async function addSticker(page, kind) {
  if (await page.locator('#stk-book').isHidden()) await page.click('#stk-open');
  await page.click(`[aria-label="シール：${kind}"]`);
}

for (const scheme of ['light', 'dark']) {
  test(`はりやすさ（360px・${scheme}）：はじめの大きさ・つまみ・ずらして置く・シール帳が とじる・けす→もどす`, async ({ page }) => {
    const w = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await makeShelf(page, 'ほしぞら');
    await openDeco(page);

    // えらぶと シール帳が とじて、はったシールが見える
    await page.click('#stk-open');
    await expect(page.locator('#stk-book')).toBeVisible();
    await page.click('[aria-label="シール：ハート（ピンク）"]');
    await expect(page.locator('#stk-book')).toBeHidden();
    await expect(page.locator('#deco-preview .cover .stk')).toHaveCount(1);
    expect(await inView(page, '#deco-preview .cover .stk')).toBe(true);

    // はじめの大きさ：表紙の はばの 20〜30%
    const cw = (await page.locator('#deco-preview .cover').boundingBox()).width;
    const sb = await page.locator('#deco-preview .cover .stk').boundingBox();
    expect(sb.width / cw).toBeGreaterThanOrEqual(0.2);
    expect(sb.width / cw).toBeLessThanOrEqual(0.3);

    // つまみ：44px以上で、シール本体の中心にも本体にも かさならない
    const ctr = { x: sb.x + sb.width / 2, y: sb.y + sb.height / 2 };
    for (const sel of ['.stkh-size', '.stkh-rot']) {
      const hb = await page.locator(`#stk-sel ${sel}`).boundingBox();
      expect(hb.width).toBeGreaterThanOrEqual(44);
      expect(hb.height).toBeGreaterThanOrEqual(44);
      const hitsCenter = ctr.x >= hb.x && ctr.x <= hb.x + hb.width && ctr.y >= hb.y && ctr.y <= hb.y + hb.height;
      expect(hitsCenter).toBe(false);
      const overlap = hb.x < sb.x + sb.width - 1 && hb.x + hb.width > sb.x + 1 && hb.y < sb.y + sb.height - 1 && hb.y + hb.height > sb.y + 1;
      expect(overlap).toBe(false);
    }
    // シールの中心を つかんで ドラッグできる
    const before = (await draft(page))[0];
    await page.mouse.move(ctr.x, ctr.y);
    await page.mouse.down();
    await page.mouse.move(ctr.x - 15, ctr.y + 10, { steps: 4 });
    await page.mouse.up();
    const after = (await draft(page))[0];
    expect(after.x).toBeLessThan(before.x);
    expect(after.y).toBeGreaterThan(before.y);

    // 3まいつづけてはる：位置がちがう・表紙からはみ出さない
    await addSticker(page, 'ほし（きいろ）');
    await addSticker(page, 'つき（きいろ）');
    const list = await draft(page);
    expect(list).toHaveLength(3);
    expect(new Set(list.map((s) => `${s.x},${s.y}`)).size).toBe(3);
    const cb = await page.locator('#deco-preview .cover').boundingBox();
    for (const el of await page.locator('#deco-preview .cover .stk').all()) {
      const b = await el.boundingBox();
      expect(b.x).toBeGreaterThanOrEqual(cb.x - 1);
      expect(b.y).toBeGreaterThanOrEqual(cb.y - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(cb.x + cb.width + 1);
      expect(b.y + b.height).toBeLessThanOrEqual(cb.y + cb.height + 1);
    }

    // けす→もどす
    await expect(page.locator('#stk-undo')).toBeDisabled();
    await page.click('#stk-del');
    expect(await draft(page)).toHaveLength(2);
    await expect(page.locator('#stk-undo')).toBeEnabled();
    await page.click('#stk-undo');
    const back = await draft(page);
    expect(back).toHaveLength(3);
    expect(back.find((s) => s.id === list[2].id)).toMatchObject({ x: list[2].x, y: list[2].y });
    await expect(page.locator('#stk-undo')).toBeDisabled();

    // 「⭐ シール」でまた開く／横スクロールなし／下のボタンが見える
    await page.click('#stk-open');
    await expect(page.locator('#stk-book')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await inView(page, '[data-action=deco-save]')).toBe(true);
    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });
}

test('たくさんはっても はみ出さない（たなの中・14まい）', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await page.click('[data-action=deco-where][data-v=inside]');
  for (let i = 0; i < 14; i++) await addSticker(page, 'ハート（ピンク）');
  const list = await draft(page);
  expect(list).toHaveLength(14);
  for (const s of list) {
    expect(s.x).toBeGreaterThanOrEqual(0.1);
    expect(s.x).toBeLessThanOrEqual(0.9);
    expect(s.y).toBeGreaterThanOrEqual(0.1);
    expect(s.y).toBeLessThanOrEqual(0.9);
  }
});
