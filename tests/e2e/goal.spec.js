// Issue #72：棚ごとの「全部の枚数」・進み具合・足りない番号（かんたんモード）。名前はすべて架空
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] }, permissions: ['clipboard-read', 'clipboard-write'] });
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });

async function makeImg(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = '#39c'; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

// E1-01〜E1-12 を持っている（E1-02 は2枚）。E1-20 は名前だけある、持っていないカード
const CARDS = [
  ...Array.from({ length: 12 }, (_, i) => ({ no: `E1-${String(i + 1).padStart(2, '0')}`, name: `カード${i + 1}`, qty: i === 1 ? 2 : 1 })),
  { no: 'E1-20', name: 'ねむりねこ', qty: 0 },
];

async function seed(page, cards = CARDS, open = true) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        cards.forEach((c, i) => {
          t.objectStore('cards').put({ id: 'seed' + i, catalogId: g.result[0].id, no: c.no, name: c.name, rarity: '', tags: {}, createdAt: 1000 + i });
          t.objectStore('owned').put({ cardId: 'seed' + i, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  await page.reload();
  if (open) {
    await page.locator('.etile:not(.eadd)').first().click();
    await expect(page.locator('#shelf-tools')).toBeVisible();
  }
}

async function setGoal(page, { prefix, digits, last } = {}) {
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('[data-action=shelf-goal]');
  if (prefix != null) await page.fill('#modal input[name=prefix]', prefix);
  if (digits != null) await page.selectOption('#modal select[name=digits]', String(digits));
  if (last != null) await page.fill('#modal input[name=last]', String(last));
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

test('番号の形を棚のカードから提案する。決めるまでバーは出ない（決めない棚）', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('[data-action=shelf-goal]');
  await expect(page.locator('#modal input[name=prefix]')).toHaveValue('E1-');
  await expect(page.locator('#modal select[name=digits]')).toHaveValue('2');
  await expect(page.locator('#modal input[name=last]')).toHaveValue('20'); // 棚の番号の最大
  await expect(page.locator('#goal-note')).toContainText('提案');
  await page.click('#modal [data-action=close]'); // 入れなくてもよい
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('進み具合は持っている種類で数える（2枚でも1種類）。マイ棚のタイルに%。再読み込みで残る', async ({ page }) => {
  await seed(page);
  await setGoal(page, { last: 31 });
  await expect(page.locator('#goal-text')).toHaveText('12 / 31 種類（39%）');
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .epct')).toHaveText('39%');
  await page.reload();
  await expect(page.locator('.etile .epct')).toHaveText('39%');
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#goal-text')).toHaveText('12 / 31 種類（39%）');
  // 「決めない」にもどせる
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('[data-action=shelf-goal]');
  await expect(page.locator('#modal input[name=last]')).toHaveValue('31');
  await page.click('#modal [data-action=goal-clear]');
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .epct')).toHaveCount(0);
});

test('足りない番号の一覧（名前つきも出る）→ タップして写真で追加（番号は自動）。コピーは文字だけ', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await setGoal(page, { last: 31 });
  await page.click('#goal-bar');
  await expect(page.locator('#goal-missing-count')).toHaveText('足りない番号：19');
  await expect(page.locator('#goal-missing .ecard')).toHaveCount(19);
  await expect(page.locator('#goal-missing label[data-no="E1-20"]')).toContainText('ねむりねこ');
  await expect(page.locator('#goal-missing label[data-no="E1-13"]')).toContainText('E1-13');

  await page.click('[data-action=goal-copy]');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const lines = text.split('\n');
  expect(lines.length).toBe(19);
  expect(lines[0]).toBe('E1-13');
  expect(lines).toContain('E1-20 ねむりねこ');
  expect(text).not.toMatch(/data:|blob:/);

  await page.setInputFiles('#goal-missing [data-no="E1-13"] input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-13');
  await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 20000 }); // 読み取りが終わってから
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#goal-text')).toHaveText('13 / 31 種類（42%）');
  await expect(page.locator('#goal-missing .ecard')).toHaveCount(18);
  // 名前つきの空き（E1-20）に入れると、その名前のカードが持っている状態になる
  await page.setInputFiles('#goal-missing [data-no="E1-20"] input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-20');
  await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 20000 });
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#goal-text')).toHaveText('14 / 31 種類（45%）');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('すべてそろうと「コンプリート」になる', async ({ page }) => {
  await seed(page);
  await setGoal(page, { last: 12 });
  await expect(page.locator('#goal-text')).toHaveText('コンプリート（12 / 12 種類）');
  await expect(page.locator('#goal-bar')).toHaveClass(/done/);
  await page.click('#goal-bar');
  await expect(page.locator('#goal-none')).toHaveText('足りない番号はありません。');
});

test('古いデータ（goal なし）はそのまま開ける。goal の形がおかしいときは決めない扱い', async ({ page }) => {
  await seed(page);
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const t = req.result.transaction('folders', 'readwrite');
      const s = t.objectStore('folders');
      s.getAll().onsuccess = (e) => { for (const f of e.target.result) { f.goal = { prefix: 'E1-', digits: 'x', last: 'abc' }; s.put(f); } };
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  await expect(page.locator('.ecard').first()).toBeVisible();
});

test('バックアップに入り、復元で戻る', async ({ page }) => {
  await seed(page);
  await setGoal(page, { last: 31 });
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#easy-backup [data-action=export]')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  expect(data.folders[0].goal).toEqual({ prefix: 'E1-', digits: 2, last: 31 });
  // 決めない棚にしてから復元
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').first().click();
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('[data-action=shelf-goal]');
  await page.click('#modal [data-action=goal-clear]');
  await expect(page.locator('#goal-bar')).toHaveCount(0);
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  await page.setInputFiles('#easy-backup input[data-action=import]', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#goal-text')).toHaveText('12 / 31 種類（39%）');
});

test('360px・ダークモードで横スクロールが出ず、文字が読める', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(page);
  await setGoal(page, { last: 31 });
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  const box = await page.locator('#goal-bar').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(48);
  await page.click('#goal-bar');
  expect(await over()).toBeLessThanOrEqual(0);
  const color = await page.locator('#goal-text').evaluate((e) => getComputedStyle(e).color);
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const lum = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  expect(Math.abs(lum(color) - lum(bg))).toBeGreaterThan(100);
  await page.click('[data-action=easy-back]');
  expect(await over()).toBeLessThanOrEqual(0);
});
