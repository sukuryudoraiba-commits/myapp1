// 画面のアイコンを自作SVGにそろえる（Issue #38）。名前・記号はすべて架空
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

for (const scheme of ['light', 'dark']) {
  test(`${scheme}：タブ・＋ボタン・統計に自作SVGがあり絵文字がなく、色が背景と違う。選んだタブは --pink-d`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    const w = watch(page);
    await page.goto('/');
    await expect(page.locator('.tabbar button svg')).toHaveCount(4);
    for (const t of await page.locator('.tabbar button').all()) {
      expect(await t.innerText()).not.toMatch(EMOJI);
      await expect(t.locator('svg')).toHaveAttribute('stroke', 'currentColor');
    }
    await expect(page.locator('#fab svg')).toHaveCount(1);
    expect(await page.locator('#fab').innerText()).not.toMatch(EMOJI);
    await expect(page.locator('.stat small svg')).toHaveCount(4);

    // 選んでいるタブは --pink-d、そうでないタブは色がちがう。アイコンの色は背景と同じでない
    const pinkD = await page.evaluate(() => {
      const s = document.createElement('i'); s.style.color = 'var(--pink-d)'; document.body.append(s);
      const c = getComputedStyle(s).color; s.remove(); return c;
    });
    const col = (sel) => page.locator(sel).evaluate((e) => getComputedStyle(e).color);
    expect(await col('.tabbar button.active svg')).toBe(pinkD);
    const bg = await page.locator('.tabbar').evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await col('.tabbar button:not(.active) svg >> nth=0')).not.toBe(bg);
    expect(await col('.tabbar button.active svg')).not.toBe(bg);

    await page.click('[data-tab=collection]');
    await expect(page.locator('.tabbar button[data-tab=collection]')).toHaveClass(/active/);
    expect(await col('.tabbar button[data-tab=collection] svg')).toBe(pinkD);
    expect(await col('.tabbar button[data-tab=home] svg')).not.toBe(pinkD);
    // 空の画面の大きなアイコンも自作SVG
    await expect(page.locator('.empty .big svg')).toBeVisible();
    expect(await page.locator('.empty .big').innerText()).not.toMatch(EMOJI);

    // 360px：タブの文字とアイコンが1行（縦に並ぶ）に収まり、横スクロールもない
    const fit = await page.locator('.tabbar button').evaluateAll((bs) => bs.map((b) => {
      const r = b.getBoundingClientRect(); const i = b.querySelector('svg').getBoundingClientRect();
      return { w: r.width, iw: i.width, in: i.left >= r.left && i.right <= r.right, lines: (() => { const g = document.createRange(); g.selectNodeContents(b.lastChild); return g.getClientRects().length; })() };
    }));
    for (const f of fit) { expect(f.in).toBe(true); expect(f.iw).toBeGreaterThan(10); expect(f.lines).toBe(1); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });
}

test('上のバー：タイトルの左にアプリのアイコン。推しを表示しているときは推しの画像を優先', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  const ic = page.locator('#app-ic');
  await expect(ic).toBeVisible();
  await expect(ic).toHaveAttribute('src', 'icons/icon.svg');
  const [a, h] = await Promise.all([ic.boundingBox(), page.locator('.topbar h1').boundingBox()]);
  expect(a.x + a.width).toBeLessThanOrEqual(h.x + 1);
  expect(a.width).toBeLessThanOrEqual(32);
  expect(await ic.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);

  await page.click('[data-tab=settings]');
  await page.getByRole('button', { name: /推しを登録する/ }).click();
  await page.fill('input[name=name]', 'ひなた');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#oshi-av')).toBeVisible();
  await expect(ic).toBeHidden();
  expect(w.external).toEqual([]);
});

test('ボタン（写真から読み取る・撮って登録）も自作SVGで、絵文字が残っていない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', 'ほしぞら弾');
  await page.fill('input[name=total]', '3');
  await page.locator('#modal button.primary').click();
  await page.getByRole('button', { name: 'バインダー「ほしぞら弾」を開く' }).click();
  await page.getByRole('button', { name: '＋ カードを追加' }).click();
  await expect(page.locator('#scan-btn svg')).toHaveCount(1);
  expect(await page.locator('#scan-btn').innerText()).not.toMatch(EMOJI);
  const shoot = page.locator('#modal #shoot');
  await expect(shoot.locator('svg')).toHaveCount(1);
  expect(await shoot.innerText()).not.toMatch(EMOJI);
  await expect(page.locator('#modal .preview svg, #modal #shoot svg').first()).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
