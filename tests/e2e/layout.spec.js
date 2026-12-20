// 見た目の持ち越し（Issue #31）：コレクションのマス目の番号・下のタブ（名前・記号は架空）
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

for (const scheme of ['light', 'dark']) {
  test(`360px ${scheme}：下のタブは4つが横いっぱいで1行、マス目の番号が切れない`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    const w = watch(page);
    await page.goto('/');
    const boxes = await page.locator('.tabbar button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, r: r.right }; }));
    expect(boxes).toHaveLength(4);
    expect(boxes[0].l).toBeLessThan(1);
    expect(boxes[3].r).toBeGreaterThan(359);
    expect(Math.abs((boxes[0].r - boxes[0].l) - (boxes[3].r - boxes[3].l))).toBeLessThan(1);
    // 「コレクション」の文字が1行
    const rects = await page.locator('.tabbar button', { hasText: 'コレクション' }).evaluate((b) => {
      const r = document.createRange(); r.selectNodeContents(b.lastChild); return r.getClientRects().length;
    });
    expect(rects).toBe(1);

    await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
    await page.fill('input[name=name]', 'ほしぞら弾');
    await page.fill('input[name=total]', '3');
    await page.locator('#modal button.primary').click();
    await page.click('#fab');
    await page.fill('input[name=name]', 'ほしぞらカード');
    await page.selectOption('select[name=setId]', { label: 'ほしぞら弾' });
    await page.fill('input[name=no]', 'QX-0012');
    await page.fill('input[name=qty]', '2');
    await page.locator('#modal button.primary').click();
    await expect(page.locator('#modal')).toBeHidden();
    await page.click('[data-tab=collection]');
    const cno = page.locator('.cell.own .cno').first();
    await expect(cno).toHaveText('QX-0012');
    expect(await cno.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
