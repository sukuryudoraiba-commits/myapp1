// データの守り（Issue #28）：消さないでのお願い・ホーム画面に追加の案内・バックアップのお知らせ
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// navigator.storage を差し替える
async function fakeStorage(page, { persisted, usage = 3 * 1048576 }) {
  await page.addInitScript(([persisted, usage]) => {
    window.__persistCalls = 0;
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persist: async () => { window.__persistCalls++; return persisted; },
        persisted: async () => persisted,
        estimate: async () => ({ usage, quota: 1e9 }),
      },
    });
  }, [persisted, usage]);
}

async function addCard(page, name = 'ためし') {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.fill('input[name=no]', '001');
  await page.fill('input[name=qty]', '1');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

test('起動時に persist を呼び、守られている／いないを設定に表示する', async ({ page }) => {
  const w = watch(page);
  await fakeStorage(page, { persisted: true });
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#keep-persisted')).toHaveText('データの守り：守られています');
  await expect(page.locator('#keep-usage')).toHaveText('使っている容量：約3MB');
  expect(await page.evaluate(() => window.__persistCalls)).toBe(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('守られていないときは、やさしい言葉で知らせる', async ({ page }) => {
  await fakeStorage(page, { persisted: false });
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#keep-persisted')).toHaveText('データの守り：守られていません');
  await expect(page.locator('#keep-info')).toContainText('バックアップを保存しておくと安心');
});

test('navigator.storage が使えなくてもエラーにならない', async ({ page }) => {
  const w = watch(page);
  await page.addInitScript(() => Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined }));
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#keep-persisted')).toContainText('わかりません');
  await expect(page.locator('#keep-usage')).toHaveCount(0);
  expect(w.errors).toEqual([]);
});

test('バックアップを保存すると、設定に日付が出る', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#keep-backup')).toHaveText('最後のバックアップ：まだバックアップしていません');
  const dl = page.waitForEvent('download');
  await page.click('[data-action=export]');
  await dl;
  const d = new Date();
  await expect(page.locator('#keep-backup')).toHaveText(`最後のバックアップ：${d.getMonth() + 1}月${d.getDate()}日（今日）`);
});

test('14日たつとお知らせが出て、「あとで」で消え、その日はもう出ない', async ({ page }) => {
  await page.goto('/');
  await addCard(page);
  // 一度もバックアップしていない → お知らせが出る
  await expect(page.locator('#backup-notice')).toContainText('バックアップしていません');
  // バックアップすると消える
  const dl = page.waitForEvent('download');
  await page.click('#backup-notice [data-action=export]');
  await dl;
  await expect(page.locator('#backup-notice')).toHaveCount(0);
  // 13日後：出ない
  await page.addInitScript((off) => { const n = Date.now; Date.now = () => n() + off; }, 13 * 86400000);
  await page.reload();
  await expect(page.locator('.stats')).toBeVisible();
  await expect(page.locator('#backup-notice')).toHaveCount(0);
  // 15日後（別の日付）：出る → 「あとで」で消え、再読み込みしても出ない
  await page.addInitScript((off) => { const n = Date.now; Date.now = () => n() + off; }, 2 * 86400000);
  await page.reload();
  await expect(page.locator('#backup-notice')).toBeVisible();
  await expect(page.locator('#backup-notice')).toContainText('バックアップする');
  await page.click('[data-action=backup-later]');
  await expect(page.locator('#backup-notice')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.stats')).toBeVisible();
  await expect(page.locator('#backup-notice')).toHaveCount(0);
});

test('カードが0枚のときはバックアップのお知らせを出さない', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.stats')).toBeVisible();
  await expect(page.locator('#backup-notice')).toHaveCount(0);
});

test('ホーム画面に追加の案内：Android と iPhone で手順が違い、閉じると再読み込みしても出ない', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#a2hs-hint')).toContainText('ホーム画面に追加すると、データが消えにくくなります');
  await expect(page.locator('#a2hs-hint')).toContainText('メニュー（⋮）');
  await page.click('[data-action=a2hs-off]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.reload();
  await page.click('[data-tab=settings]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
});

test('初めてカードを登録したあとにも案内が出る', async ({ page }) => {
  await page.goto('/');
  await addCard(page);
  await expect(page.locator('#a2hs-hint')).toHaveCount(0); // 同時には出ない：まずバックアップ
  await page.click('[data-action=backup-later]');
  await expect(page.locator('#a2hs-hint')).toBeVisible();
  await page.click('[data-action=a2hs-off]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.reload();
  await addCard(page, 'ふたつめ');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
});

test.describe('iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1' });
  test('iPhone では「共有」ボタンの手順を出す', async ({ page }) => {
    await page.goto('/');
    await page.click('[data-tab=settings]');
    await expect(page.locator('#a2hs-hint')).toContainText('「共有」ボタン');
  });
});

test('ホーム画面のアプリとして開いているときは案内を出さない', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }));
  await page.goto('/');
  await addCard(page);
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.click('[data-tab=settings]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
});

test('360px幅・ダークモードで、お知らせと設定が読めて横スクロールが出ない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await fakeStorage(page, { persisted: false });
  await page.goto('/');
  await addCard(page);
  await expect(page.locator('#backup-notice')).toBeVisible();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.click('[data-action=backup-later]');
  await expect(page.locator('#a2hs-hint')).toBeVisible();
  const over = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(await over()).toBe(false);
  await page.click('[data-tab=settings]');
  await expect(page.locator('#keep-info')).toBeVisible();
  expect(await over()).toBe(false);
  const colors = await page.locator('#keep-info').evaluate((el) => {
    const s = getComputedStyle(el); return [s.color, s.backgroundColor];
  });
  expect(colors[0]).not.toBe(colors[1]);
});

test('持っているカードが0枚（空きポケットだけ）のときは、バックアップのお知らせを出さない', async ({ page }) => {
  await page.goto('/');
  await page.click('#fab');
  await page.fill('input[name=name]', 'からのポケット');
  await page.fill('input[name=no]', '001');
  await page.fill('input[name=qty]', '0');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-tab=home]');
  await expect(page.locator('.stats')).toBeVisible();
  await expect(page.locator('#backup-notice')).toHaveCount(0);
  // 1枚持つと出る
  await addCard(page, 'もっている');
  await expect(page.locator('#backup-notice')).toBeVisible();
});
