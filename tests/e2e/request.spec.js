// 要望を送る（docs/design.md 5.32）。GitHub のページは実際には開かず、開こうとした先だけを確かめる
const { test, expect } = require('./base');

const setup = async (page) => {
  await page.addInitScript(() => { window.__opened = []; window.open = (u, t, f) => { window.__opened.push([u, t, f]); return null; }; });
  const external = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4173') && !/^(blob|data):/.test(r.url())) external.push(r.url()); });
  await page.goto('/');
  await page.click('[data-tab=settings]');
  return external;
};

for (const scheme of ['light', 'dark']) {
  test(`書いた内容が入った GitHub のページを開く。カードの情報は入らない（360px・${scheme}）`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    const external = await setup(page);
    await page.evaluate(() => Store.saveCard({ id: 'z1', setId: '', no: 'ZZ-77', name: 'ひみつのカード', rarity: '', brand: '', category: '', qty: 1, wish: false, memo: 'ひみつのメモ', photo: null, createdAt: 1, updatedAt: 1 }));
    await page.getByRole('button', { name: '要望を書く' }).click();
    await expect(page.locator('#request-public')).toContainText('だれでも見られます');
    await page.getByText('使いにくい・いらない').click();
    await page.fill('#request-text', '色で探したい & <b>太字</b>\n2行目 #1');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: '次へ（GitHubを開く）' }).click();

    const [[url, target, feature]] = await page.evaluate(() => window.__opened);
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://github.com/sukuryudoraiba-commits/myapp1/issues/new');
    expect([target, feature]).toEqual(['_blank', 'noopener']);
    expect(u.searchParams.get('title')).toBe('[要望] 色で探したい & <b>太字</b>');
    expect(u.searchParams.get('labels')).toBe('要望');
    const body = u.searchParams.get('body');
    expect(body).toContain('使いにくい・いらない');
    expect(body).toContain('2行目 #1');
    expect(body).toMatch(/バージョン \d+\.\d+\.\d+/);
    expect(body).not.toMatch(/ひみつ|ZZ-77/);
    await expect(page.locator('#request-again')).toHaveAttribute('href', url);

    // 書き直すと内容が残り、送り終わると消える
    await page.getByRole('button', { name: '書き直す' }).click();
    await expect(page.locator('#request-text')).toHaveValue(/色で探したい/);
    await page.getByRole('button', { name: '次へ（GitHubを開く）' }).click();
    await page.getByRole('button', { name: '送り終わった' }).click();
    await page.getByRole('button', { name: '要望を書く' }).click();
    await expect(page.locator('#request-text')).toHaveValue('');
    expect(external).toEqual([]);
  });
}

test('いちばん長い文章でも、開けるURLの長さに収まる。空では進めない', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: '要望を書く' }).click();
  await page.fill('#request-text', '   ');
  await page.getByRole('button', { name: '次へ（GitHubを開く）' }).click();
  expect(await page.evaluate(() => window.__opened)).toEqual([]);
  await page.fill('#request-text', 'あ'.repeat(600));
  await page.getByRole('button', { name: '次へ（GitHubを開く）' }).click();
  const [[url]] = await page.evaluate(() => window.__opened);
  expect(url.length).toBeLessThan(7500);
});
