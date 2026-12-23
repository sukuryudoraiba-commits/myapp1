// Issue #64：棚の中の 検索・並べ替え・表示の大きさ（かんたんモード）。名前はすべて架空
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

// 架空のカード（写真なし）。qty は持っている枚数
const CARDS = [
  { no: '010', name: 'ひかるうさぎ', rarity: 'SR', qty: 1 },
  { no: '002', name: 'ねむりねこ', rarity: 'N', qty: 3 },
  { no: '100', name: 'ＡＢＣドラゴン', rarity: 'PR', qty: 2 },
  { no: '001', name: 'カラフルペンギン', rarity: 'R', qty: 1 },
];

// 棚を1つ作り、テストの中で IndexedDB に直接カードを入れる（その後、再読み込みして開く）
async function seed(page, cards, shelfName = 'ためし棚') {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', shelfName);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        const cat = g.result[0].id;
        cards.forEach((c, i) => {
          const id = 'seed' + i;
          t.objectStore('cards').put({ id, catalogId: cat, no: c.no, name: c.name, rarity: c.rarity, tags: {}, createdAt: 1000 + i });
          t.objectStore('owned').put({ cardId: id, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  await page.reload();
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#shelf-tools')).toBeVisible();
}

// 並べ替えの保存（非同期）が終わって、画面が落ち着いてから読む
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => r()), 100)));
const names = async (page) => { await settle(page); return page.locator('#easy-cards .ecard .ecn').allTextContents(); };

test('検索：名前・番号・レアリティ。かな（ひらがな/カタカナ）・全角半角の違いは無視。件数と0件', async ({ page }) => {
  const w = watch(page);
  await seed(page, CARDS);
  await expect(page.locator('#easy-hits')).toHaveCount(0);
  await page.click('[data-action=shelf-search-toggle]');
  const q = page.locator('#shelf-q');
  await expect(q).toBeFocused();

  await q.fill('ねこ'); // ひらがな → 「ねむりねこ」
  await expect(page.locator('#easy-hits')).toHaveText('1件');
  expect(await names(page)).toEqual(['ねむりねこ']);
  await expect(q).toBeFocused(); // 入力中も欄が残る

  await q.fill('ネムリネコ'); // カタカナでも見つかる
  expect(await names(page)).toEqual(['ねむりねこ']);
  await q.fill('ひかる');
  await q.fill('ヒカル');
  expect(await names(page)).toEqual(['ひかるうさぎ']);

  await q.fill('abc'); // 半角小文字 → 全角「ＡＢＣ」
  expect(await names(page)).toEqual(['ＡＢＣドラゴン']);
  await q.fill('ＡＢＣ');
  expect(await names(page)).toEqual(['ＡＢＣドラゴン']);

  await q.fill('００２'); // 全角数字 → 番号 002
  expect(await names(page)).toEqual(['ねむりねこ']);
  await q.fill('sr'); // レアリティ
  expect(await names(page)).toEqual(['ひかるうさぎ']);

  await q.fill('0');
  await expect(page.locator('#easy-hits')).toHaveText('4件');

  await q.fill('ぞぞぞ');
  await expect(page.locator('#easy-hits')).toHaveText('0件');
  await expect(page.locator('#easy-nohit')).toHaveText('見つかりません');

  await q.fill('');
  await expect(page.locator('#easy-hits')).toHaveCount(0);
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(4);

  // 虫めがねをもう一度で閉じる（検索もクリア）
  await q.fill('ねこ');
  await page.click('[data-action=shelf-search-toggle]');
  await expect(page.locator('#shelf-q')).toHaveCount(0);
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(4);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('並べ替え：追加順・番号順・名前順・レアリティ順・枚数順、昇順と降順', async ({ page }) => {
  await seed(page, CARDS);
  const sort = page.locator('[data-action=shelf-sort-by]');
  const dir = page.locator('[data-action=shelf-dir]');
  const U = 'ひかるうさぎ', N = 'ねむりねこ', D = 'ＡＢＣドラゴン', P = 'カラフルペンギン';

  expect(await names(page)).toEqual([U, N, D, P]); // はじめ＝追加順
  await expect(dir).toContainText('昇順');
  await dir.click();
  await expect(dir).toContainText('降順');
  expect(await names(page)).toEqual([P, D, N, U]);
  await dir.click();

  await sort.selectOption('no');
  expect(await names(page)).toEqual([P, N, U, D]); // 001 002 010 100
  await dir.click();
  expect(await names(page)).toEqual([D, U, N, P]);
  await dir.click();

  await sort.selectOption('name');
  const asc = await names(page);
  await dir.click();
  expect(await names(page)).toEqual([...asc].reverse());
  await dir.click();

  await sort.selectOption('rarity'); // N R PR SR（アプリのレアリティの順）
  expect(await names(page)).toEqual([N, P, D, U]);
  await dir.click();
  expect(await names(page)).toEqual([U, D, P, N]);
  await dir.click();

  await sort.selectOption('qty'); // 1 1 2 3（同じ枚数は追加順）
  expect(await names(page)).toEqual([U, P, D, N]);
  await dir.click();
  expect(await names(page)).toEqual([N, D, U, P]);

  // 検索と並べ替えは重ねて使える
  await page.click('[data-action=shelf-search-toggle]');
  await page.fill('#shelf-q', '0');
  expect(await names(page)).toEqual([N, D, U, P]);
});

test('表示の大きさ：大・小（小は3列、360px で4列）。写真なしカードも崩れない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page, CARDS);
  const cols = async () => { await settle(page); return page.locator('#easy-cards').evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length); };
  await expect(page.locator('[data-action=shelf-size][data-v=large]')).toHaveAttribute('aria-pressed', 'true');
  expect(await cols()).toBe(2);
  await page.click('[data-action=shelf-size][data-v=small]');
  await expect(page.locator('[data-action=shelf-size][data-v=small]')).toHaveAttribute('aria-pressed', 'true');
  expect(await cols()).toBe(4);
  // 写真なしカードにも番号が出る
  await expect(page.locator('#easy-cards .ecard .eph').first()).toHaveText(/010/);
  await page.setViewportSize({ width: 412, height: 740 });
  expect(await cols()).toBe(3);
  await page.click('[data-action=shelf-size][data-v=large]');
  expect(await cols()).toBe(2);
});

test('並べ替えと大きさはアプリ全体で覚え、再読み込みで残る。別の棚にも効く', async ({ page }) => {
  await seed(page, CARDS);
  await page.selectOption('[data-action=shelf-sort-by]', 'qty');
  await page.click('[data-action=shelf-dir]');
  await page.click('[data-action=shelf-size][data-v=small]');
  const saved = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('prefs').objectStore('prefs').get('view');
      r.onsuccess = () => { resolve(r.result); req.result.close(); };
    };
  }));
  expect(saved).toEqual({ key: 'view', sort: 'qty', dir: 'desc', size: 'small' });

  await page.reload();
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('[data-action=shelf-sort-by]')).toHaveValue('qty');
  await expect(page.locator('[data-action=shelf-dir]')).toContainText('降順');
  await expect(page.locator('#easy-cards')).toHaveClass(/small/);
  expect(await names(page)).toEqual(['ねむりねこ', 'ＡＢＣドラゴン', 'ひかるうさぎ', 'カラフルペンギン']);
});

test('古いデータ（見かたの保存がない）は、追加順・昇順・大で動く', async ({ page }) => {
  await seed(page, CARDS);
  await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const t = req.result.transaction('prefs', 'readwrite');
      t.objectStore('prefs').delete('view');
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('[data-action=shelf-sort-by]')).toHaveValue('added');
  await expect(page.locator('[data-action=shelf-dir]')).toContainText('昇順');
  await expect(page.locator('#easy-cards')).toHaveClass(/large/);
  expect(await names(page)).toEqual(['ひかるうさぎ', 'ねむりねこ', 'ＡＢＣドラゴン', 'カラフルペンギン']);
});

test('×N バッジ（2枚以上）と、名前（1行）・小さい番号', async ({ page }) => {
  await seed(page, CARDS);
  const cards = page.locator('#easy-cards .ecard');
  await expect(page.locator('#easy-cards .eqty')).toHaveText(['×3', '×2']);
  await expect(cards.nth(0).locator('.eqty')).toHaveCount(0); // 1枚はバッジなし
  await expect(cards.nth(1).locator('.eqty')).toHaveText('×3');
  await expect(cards.nth(1).locator('.eno')).toHaveText('002');
  const oneLine = await cards.nth(1).locator('.ecn').evaluate((e) => getComputedStyle(e).whiteSpace + '/' + getComputedStyle(e).textOverflow);
  expect(oneLine).toBe('nowrap/ellipsis');
});

test('300枚でも、検索・並べ替えが100ms以内', async ({ page }) => {
  const many = Array.from({ length: 300 }, (_, i) => ({ no: String(i + 1).padStart(3, '0'), name: `ためしカード${i + 1}`, rarity: ['N', 'R', 'SR', 'PR'][i % 4], qty: 1 + (i % 3) }));
  await seed(page, many);
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(300);
  const t = await page.evaluate(() => {
    const f = folderById(state.binder.id);
    const time = (fn) => { const s = performance.now(); fn(); return performance.now() - s; };
    const out = {};
    state.shelfQ = 'カード29';
    out.search = time(() => { shelfView(f); refreshShelfList(); });
    state.shelfQ = '';
    for (const sort of ['no', 'name', 'rarity', 'qty']) {
      state.view = { sort, dir: 'desc', size: 'large' };
      out[sort] = time(() => { shelfView(f); refreshShelfList(); });
    }
    return out;
  });
  console.log('300枚の計測(ms):', JSON.stringify(t));
  for (const v of Object.values(t)) expect(v).toBeLessThan(100);
});

test('360px・ダークモードで横スクロールなし。外部通信0件', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(page, CARDS);
  await page.click('[data-action=shelf-search-toggle]');
  for (const size of ['large', 'small']) {
    await page.click(`[data-action=shelf-size][data-v=${size}]`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  }
  // 暗い背景に明るい文字
  const c = await page.locator('#easy-cards .ecn').first().evaluate((e) => {
    const rgb = (s) => s.match(/\d+/g).slice(0, 3).map(Number);
    return { fg: rgb(getComputedStyle(e).color), bg: rgb(getComputedStyle(document.body).backgroundColor) };
  });
  expect(c.fg[0] + c.fg[1] + c.fg[2]).toBeGreaterThan(c.bg[0] + c.bg[1] + c.bg[2]);
  // ツールバーの各ボタンが画面内に収まる
  const boxes = await page.locator('#shelf-tools > *, #shelf-tools .esize > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return r.right; }));
  for (const r of boxes) expect(r).toBeLessThanOrEqual(360);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
