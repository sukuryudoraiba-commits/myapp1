// Issue #97：同じカードの枚数を、交換・売却に使える一覧にする。名前・番号はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

// qty：持っている枚数、shelf：0 か 1（棚の番号）、keep：手元に残す枚数（省略＝決めていない）
const CARDS = [
  { id: 'a', shelf: 0, no: 'T1-01', name: 'ひかるうさぎ', rarity: 'SR', qty: 3 },
  { id: 'b', shelf: 0, no: 'T1-02', name: 'ねむりねこ', rarity: 'N', qty: 2 },
  { id: 'c', shelf: 1, no: 'T2-01', name: 'カラフルペンギン', rarity: 'R', qty: 5 },
  { id: 'd', shelf: 1, no: 'T2-02', name: 'ひとりくま', rarity: 'N', qty: 1 },
];

async function seed(page, cards = CARDS) {
  await page.goto('/');
  for (const name of ['みどり棚', 'あお棚']) {
    await page.click('[data-action=easy-new-shelf]');
    await page.fill('#modal input[name=name]', name);
    await page.click('#modal button.primary');
    await expect(page.locator('#modal')).toBeHidden();
    await page.click('[data-tab=home]'); // 作った棚が開くので、マイ棚にもどる
  }
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned', 'folders'], 'readwrite');
      t.objectStore('folders').getAll().onsuccess = (fe) => {
        const folders = fe.target.result.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
        const byName = (n) => folders.find((f) => f.name === n).catalogIds[0];
        const cats = [byName('みどり棚'), byName('あお棚')];
        cards.forEach((c, i) => {
          t.objectStore('cards').put({ id: c.id, catalogId: cats[c.shelf], no: c.no, name: c.name, rarity: c.rarity, tags: {}, createdAt: 1000 + i });
          t.objectStore('owned').put({ cardId: c.id, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  await page.reload();
}

const open = async (page) => { await page.click('[data-tab=trade]'); await expect(page.locator('h2', { hasText: '交換・売却' })).toBeVisible(); };
const nos = (page) => page.locator('#trade-list .trow .trsub').evaluateAll((els) => els.map((e) => e.textContent.split(' · ')[0]));
const readOwned = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => { const r = req.result.transaction('owned').objectStore('owned').getAll(); r.onsuccess = () => { req.result.close(); resolve(r.result); }; };
}));

test('下のタブは「マイ棚・交換・売却・設定」の3つ。ダブり（2枚以上）だけが出る', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await expect(page.locator('.tabbar button')).toHaveText(['マイ棚', '交換・売却', '設定']);
  await open(page);
  expect(await nos(page)).toEqual(['T2-01', 'T1-01', 'T1-02']); // 1枚だけのカードは出ない。出せる枚数の多い順（4・2・1）
  await expect(page.locator('#trade-count')).toHaveText('3種類・出せる 7枚');
  const row = page.locator('.trow[data-id=a]');
  await expect(row).toContainText('ひかるうさぎ');
  await expect(row).toContainText('SR');
  await expect(row).toContainText('みどり棚');
  await expect(row.locator('.tr-qty')).toHaveText('3');
  await expect(row.locator('.tr-spare')).toHaveText('2'); // 3枚−残す1枚
  await expect(row.locator('.tr-keep')).toHaveText('1');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('残す枚数を変えると、出せる枚数が変わる（0〜枚数）。再読み込みしても残る', async ({ page }) => {
  await seed(page);
  await open(page);
  const row = page.locator('.trow[data-id=a]');
  await row.getByRole('button', { name: /残す枚数を1つ増やす/ }).click();
  await expect(row.locator('.tr-keep')).toHaveText('2');
  await expect(row.locator('.tr-spare')).toHaveText('1');
  await row.getByRole('button', { name: /残す枚数を1つ増やす/ }).click();
  await expect(row.locator('.tr-spare')).toHaveText('0');
  await expect(row.getByRole('button', { name: /残す枚数を1つ増やす/ })).toBeDisabled(); // 枚数より多くは残せない
  await expect(row.getByRole('button', { name: /1枚出した/ })).toBeDisabled();
  for (let i = 0; i < 3; i++) await row.getByRole('button', { name: /残す枚数を1つ減らす/ }).click();
  await expect(row.locator('.tr-keep')).toHaveText('0');
  await expect(row.locator('.tr-spare')).toHaveText('3');
  await expect(row.getByRole('button', { name: /残す枚数を1つ減らす/ })).toBeDisabled();
  await page.reload();
  await open(page);
  await expect(page.locator('.trow[data-id=a] .tr-keep')).toHaveText('0');
  await expect(page.locator('.trow[data-id=a] .tr-spare')).toHaveText('3');
});

test('並べ方と、棚・レアリティのしぼりこみ', async ({ page }) => {
  await seed(page);
  await open(page);
  await page.selectOption('[data-trade-f=sort]', 'no');
  expect(await nos(page)).toEqual(['T1-01', 'T1-02', 'T2-01']);
  await page.selectOption('[data-trade-f=sort]', 'shelf'); // あお棚 → みどり棚
  expect(await nos(page)).toEqual(['T2-01', 'T1-01', 'T1-02']);
  await page.selectOption('[data-trade-f=sort]', 'spare');
  await page.selectOption('[data-trade-f=shelf]', { label: 'みどり棚' });
  expect(await nos(page)).toEqual(['T1-01', 'T1-02']);
  await expect(page.locator('#trade-count')).toHaveText('2種類・出せる 3枚');
  await page.selectOption('[data-trade-f=rarity]', 'N');
  expect(await nos(page)).toEqual(['T1-02']);
  await page.selectOption('[data-trade-f=rarity]', 'R'); // みどり棚に R はない
  await expect(page.locator('#trade-list')).toHaveCount(0);
  await expect(page.locator('#view')).toContainText('条件に合うカードはありません');
});

test('「交換に出す」「売る」の印は、再読み込みしても残る', async ({ page }) => {
  await seed(page);
  await open(page);
  await page.locator('.trow[data-id=a]').getByLabel(/を交換に出す/).check();
  await page.locator('.trow[data-id=c]').getByLabel(/を売る/).check();
  // 保存が終わるのを待ってから読み込みなおす
  await expect.poll(async () => (await readOwned(page)).filter((o) => o.trade || o.sell).length).toBe(2);
  await page.reload();
  await open(page);
  await expect(page.locator('.trow[data-id=a]').getByLabel(/を交換に出す/)).toBeChecked();
  await expect(page.locator('.trow[data-id=a]').getByLabel(/を売る/)).not.toBeChecked();
  await expect(page.locator('.trow[data-id=c]').getByLabel(/を売る/)).toBeChecked();
  const owned = await readOwned(page);
  expect(owned.find((o) => o.cardId === 'a')).toMatchObject({ trade: true, sell: false });
  expect(owned.find((o) => o.cardId === 'c')).toMatchObject({ trade: false, sell: true });
});

test('書き出す文：番号・レアリティ・名前・出せる枚数だけ。写真も説明文も入らない', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await seed(page);
  await open(page);
  await page.locator('.trow[data-id=a]').getByLabel(/を交換に出す/).check();
  await page.locator('.trow[data-id=c]').getByLabel(/を売る/).check();
  await page.locator('.trow[data-id=b]').getByRole('button', { name: /残す枚数を1つ増やす/ }).click(); // b は出せる 0 枚 → 入らない
  await page.click('[data-action=trade-copy]');
  const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => null);
  const shown = text ?? (await page.locator('#modal textarea').inputValue()); // コピーが使えない環境では、テキスト欄に出る
  expect(shown).toBe([
    '【交換・売却に出せるカード】',
    'T2-01 R カラフルペンギン ×4（売却）',
    'T1-01 SR ひかるうさぎ ×2（交換）',
  ].join('\n'));
  expect(shown).not.toMatch(/data:|blob:|http/);
});

test('共有（navigator.share）にも、同じ文が渡る', async ({ page }) => {
  await page.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; });
  await seed(page);
  await open(page);
  await page.click('[data-action=trade-share]');
  const shared = await page.evaluate(() => window.__shared);
  expect(Object.keys(shared)).toEqual(['text']); // 写真（files）は渡さない
  expect(shared.text).toContain('T1-01 SR ひかるうさぎ ×2');
});

test('「1枚出した」で枚数が1つ減り、5秒のあいだは元に戻せる', async ({ page }) => {
  await seed(page);
  await open(page);
  const row = page.locator('.trow[data-id=c]');
  await row.getByRole('button', { name: /1枚出した/ }).click();
  await expect(row.locator('.tr-qty')).toHaveText('4');
  await expect(row.locator('.tr-spare')).toHaveText('3');
  await expect(page.locator('#toast')).toContainText('1枚出しました');
  await page.locator('#toast [data-action=undo-toast]').click();
  await expect(row.locator('.tr-qty')).toHaveText('5');
  await expect(page.locator('#toast')).toContainText('元に戻しました');
  expect((await readOwned(page)).find((o) => o.cardId === 'c').qty).toBe(5);
  // 戻さないと、そのまま減る。2枚→1枚になったカードは一覧から消える
  await page.locator('.trow[data-id=b]').getByRole('button', { name: /残す枚数を1つ減らす/ }).click();
  await expect(page.locator('.trow[data-id=b] .tr-spare')).toHaveText('2');
  await page.locator('.trow[data-id=b]').getByRole('button', { name: /1枚出した/ }).click();
  await expect(page.locator('.trow[data-id=b]')).toHaveCount(0);
  expect((await readOwned(page)).find((o) => o.cardId === 'b').qty).toBe(1);
});

test('棚の中のカードに、出せる枚数の印（×2）が出る。今の枚数の印とは別', async ({ page }) => {
  await seed(page);
  await page.getByRole('button', { name: /棚「みどり棚」を開く/ }).click();
  const card = page.locator('#easy-cards .ecard', { hasText: 'ひかるうさぎ' });
  await expect(card.locator('.eqty')).toHaveText('×3');
  await expect(card.locator('.espare')).toHaveText('出せる×2');
  await expect(card).toHaveAttribute('aria-label', /3枚、出せる2枚/);
});

test('古いデータ（DB v4・sell/keep なし）が自動で変換され、すぐ使える', async ({ page }) => {
  await page.goto('/icons/icon.svg');
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet', 4);
    req.onupgradeneeded = () => {
      for (const [n, k] of Object.entries({ folders: 'id', catalogs: 'id', cards: 'id', owned: 'cardId', assets: 'id', prefs: 'key' })) req.result.createObjectStore(n, { keyPath: k });
    };
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      t.objectStore('catalogs').put({ id: 'k1', name: '古い棚', rules: [], tagNames: [], total: 0, createdAt: 1 });
      t.objectStore('cards').put({ id: 'o1', catalogId: 'k1', no: 'Z-01', name: 'ふるいカード', rarity: 'R', tags: {}, createdAt: 1 });
      t.objectStore('owned').put({ cardId: 'o1', qty: 3, wish: false, trade: true, photo: null, memo: '', updatedAt: 1 });
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.goto('/');
  await open(page);
  const row = page.locator('.trow[data-id=o1]');
  await expect(row.locator('.tr-spare')).toHaveText('2'); // keep なし＝1枚残す
  await expect(row.getByLabel(/を交換に出す/)).toBeChecked(); // 前からの trade は残る
  await expect(row.getByLabel(/を売る/)).not.toBeChecked();
  const o = (await readOwned(page)).find((x) => x.cardId === 'o1');
  expect(o).toMatchObject({ qty: 3, trade: true, sell: false, keep: null });
  const v = await page.evaluate(() => new Promise((r) => { const q = indexedDB.open('card-closet'); q.onsuccess = () => { r(q.result.version); q.result.close(); }; }));
  expect(v).toBe(5);
});

test('360px・ダークモードで横スクロールが出ず、外部通信は0件', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 700 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(page);
  await open(page);
  await page.locator('.trow[data-id=a]').getByLabel(/を売る/).check();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  const bad = await page.evaluate(() => [...document.querySelectorAll('.trow *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length);
  expect(bad).toBe(0);
  // 押せるところは44px以上
  const small = await page.locator('.trow button, .trow label.trmark').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length);
  expect(small).toBe(0);
  // ダークモードでも文字が読める（背景と文字の色がちがう）
  const colors = await page.locator('.trow').first().evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
  expect(colors[0]).not.toBe(colors[1]);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
