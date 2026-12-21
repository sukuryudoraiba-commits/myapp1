// 設定「権利について」（Issue #11）
const { test, expect } = require('@playwright/test');

test('設定に「権利について」が表示され、問い合わせ先の行は出ない', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  const r = page.locator('#rights');
  await expect(page.getByRole('heading', { name: '権利について' })).toBeVisible();
  await expect(r).toContainText('非公式');
  await expect(r).toContainText('どの作品や会社とも、関係はありません');
  await expect(r).toContainText('この端末の中だけ');
  await expect(r).toContainText('使う人の責任');
  await expect(r).toContainText('自分ひとりで楽しむ範囲');
  await expect(r).toContainText('そのまま人に配らないでください');
  await expect(r).toContainText('共有ファイルには入りません');
  await expect(r).toContainText('バックアップは、人に渡さないでください');
  await expect(r).toContainText('ネットから画像や情報を取ってきません');
  // 個人で使うアプリなので、問い合わせ先の行は出さない（Issue #54）
  await expect(page.locator('#rights-contact')).toHaveCount(0);
  await expect(r).not.toContainText('問い合わせ先');
  await expect(r).not.toContainText('準備中');
});

test('360px幅・ダークモードでも「権利について」が読めて横スクロールが出ない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await page.locator('#rights').scrollIntoViewIfNeeded();
  await expect(page.locator('#rights')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const [fg, bg] = await page.locator('#rights').evaluate((e) => [getComputedStyle(e.querySelector('li')).color, getComputedStyle(e).backgroundColor]);
  expect(fg).not.toBe(bg);
});

test('360px幅で、設定のシーズン一覧の最後の「編集」が「＋」ボタンに隠れずクリックできる', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto('/');
  await page.getByRole('button', { name: /リストから取り込む/ }).click();
  await page.locator('#modal [data-import=name]').fill('ためしの弾');
  await page.locator('#modal [data-import=text]').fill('QX-001, ためしカード, R');
  await page.locator('#import-go').click();
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-tab=settings]');
  const btn = page.locator('[data-action=edit-set]').last();
  await btn.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await btn.click(); // 重なっていれば Playwright が失敗する
  await expect(page.locator('#modal')).toBeVisible();
});
