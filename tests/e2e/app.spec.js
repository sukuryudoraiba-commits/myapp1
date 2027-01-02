// v0.1 アプリ（index.html）の基本動作
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
}

async function addCard(page, { name, no, rarity, category, qty, wish }) {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.fill('input[name=no]', no);
  await page.fill('input[name=rarity]', rarity);
  await page.selectOption('select[name=category]', category);
  await page.fill('input[name=qty]', String(qty));
  if (wish) await page.check('input[name=wish]');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

test('空の状態でホームが表示され、エラーも外部通信もない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('#first-guide')).toContainText('はじめての使いかた'); // 3ステップの案内（Issue #35）
  await expect(page.getByRole('button', { name: /最初のシーズンを追加/ })).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('弾とカードを登録するとコンプ率・ダブり・欲しいが集計され、再読み込み後も残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await addSet(page, 'テスト第1弾', 6);
  await addCard(page, { name: 'リボンブラウス', no: '01', rarity: 'PR', category: 'トップス', qty: 2 });
  await addCard(page, { name: 'スカート', no: '02', rarity: 'R', category: 'ボトムス', qty: 1 });
  await addCard(page, { name: 'ブーツ', no: '03', rarity: 'N', category: 'シューズ', qty: 3 });
  await addCard(page, { name: 'ティアラ', no: '04', rarity: 'SR', category: 'アクセサリー', qty: 0, wish: true });

  const stats = page.locator('.stat b');
  await expect(stats).toHaveText(['3', '6', '3', '1']);
  await page.click('[data-tab=settings]'); // 「シーズンの一覧」は設定にある
  await expect(page.locator('.setline .count')).toHaveText('3 / 6枚');

  await page.reload();
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .count')).toHaveText('3 / 6枚');
  expect(w.errors).toEqual([]);
});

test('カード一覧で枚数変更・検索・絞り込みができる', async ({ page }) => {
  await page.goto('/');
  await addSet(page, 'テスト第1弾', 4);
  await addCard(page, { name: 'リボンブラウス', no: '01', rarity: 'PR', category: 'トップス', qty: 1 });
  await addCard(page, { name: 'ブーツ', no: '02', rarity: 'N', category: 'シューズ', qty: 0 });

  await page.click('[data-tab=settings]');
  await page.click('.setline .name');
  await expect(page.locator('#results p')).toHaveText('2 種類を表示中');

  await page.locator('[data-action=inc]').first().click();
  await expect(page.locator('.qty b').first()).toHaveText('×2');

  await page.fill('[data-filter=q]', 'ブーツ');
  await expect(page.locator('#results p')).toHaveText('1 種類を表示中');
  await page.fill('[data-filter=q]', '');

  await page.selectOption('[data-filter=own]', 'missing');
  await expect(page.locator('.tile .nm')).toHaveText(['ブーツ']);
});

test('欲しいものリストで「ゲット！」すると所持になり、ダブり一覧に余りが出る', async ({ page }) => {
  await page.goto('/');
  await addSet(page, 'テスト第1弾', 4);
  await addCard(page, { name: 'ティアラ', no: '01', rarity: 'SR', category: 'アクセサリー', qty: 0, wish: true });
  await addCard(page, { name: 'ブーツ', no: '02', rarity: 'N', category: 'シューズ', qty: 3 });

  await page.click('[data-tab=collection]');
  await page.click('[data-coll=wish]');
  await page.getByRole('button', { name: 'ゲット！' }).click();
  await expect(page.getByText('欲しいカードはまだありません')).toBeVisible();

  await page.click('[data-coll=dupes]');
  await expect(page.locator('#coll-body h2')).toContainText('余り 2 枚');
});

test('設定タブの「このアプリについて」にバージョンが表示され、package.json と一致する', async ({ page }) => {
  const pkg = require('../../package.json');
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#app-version')).toHaveText(`バージョン ${pkg.version}`);
  await expect(page.locator('#app-version')).toHaveText('バージョン 0.6.1');
});
