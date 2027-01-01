// Issue #108：交換・売却をやめて、2枚以上を並べる・減らすときは理由を書く・枚数の履歴を残す。名前・番号はすべて架空
// （trade.spec.js の「交換・売却」のテストは、仕様が変わったため、このファイルの新しい動きのテストに置きかえた）
const fs = require('fs');
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// shelf：0＝みどり棚・1＝あお棚
const CARDS = [
  { id: 'a', shelf: 0, no: 'T1-01', name: 'ひかるうさぎ', rarity: 'SR', qty: 3 },
  { id: 'b', shelf: 0, no: 'T1-02', name: 'ねむりねこ', rarity: 'N', qty: 2 },
  { id: 'e', shelf: 0, no: 'T1-03', name: 'ほしぐま', rarity: 'R', qty: 5 },
  { id: 'd', shelf: 0, no: 'T1-04', name: 'ひとりくま', rarity: 'N', qty: 1 },
  { id: 'c', shelf: 1, no: 'T2-01', name: 'カラフルペンギン', rarity: 'R', qty: 4 },
];

async function seed(page, cards = CARDS, extraOwned = {}) {
  await page.goto('/');
  for (const name of ['みどり棚', 'あお棚']) {
    await page.click('[data-action=easy-new-shelf]');
    await page.fill('#modal input[name=name]', name);
    await page.click('#modal button.primary');
    await expect(page.locator('#modal')).toBeHidden();
    await page.click('[data-tab=home]');
  }
  await page.evaluate(([cards, extra]) => new Promise((resolve, reject) => {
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
          t.objectStore('owned').put({ cardId: c.id, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i, ...(extra[c.id] || {}) });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), [cards, extraOwned]);
  await page.reload();
}

const readStore = (page, name) => page.evaluate((name) => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => { const r = req.result.transaction(name).objectStore(name).getAll(); r.onsuccess = () => { req.result.close(); resolve(r.result); }; };
}), name);
const qtyOf = async (page, id) => (await readStore(page, 'owned')).find((o) => o.cardId === id).qty;
const putHistory = (page, list) => page.evaluate((list) => new Promise((resolve, reject) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const t = req.result.transaction('history', 'readwrite');
    list.forEach((h) => t.objectStore('history').put(h));
    t.oncomplete = () => { req.result.close(); resolve(); };
    t.onerror = () => reject(t.error);
  };
}), list);
const catOf = (page, shelf) => page.evaluate((n) => state.folders.find((f) => f.name === n).catalogIds[0], shelf);

const openShelf = async (page, name = 'みどり棚') => { await page.locator('.etile:not(.eadd)', { hasText: name }).click(); await expect(page.locator('#shelf-bg')).toBeVisible(); };
const openCard = async (page, name) => { await page.locator('.ecard', { hasText: name }).click(); await expect(page.locator('#easy-card-title')).toHaveText(name); };
const setLayout = (page, layout) => page.evaluate(async (layout) => { const f = state.folders[0]; Object.assign(f, await Store.saveFolder({ ...f, inside: { ...f.inside, layout } })); render(); }, layout);
const listNames = (page) => page.locator('#easy-cards .ecn').allTextContents();
const slotNames = async (page) => { await page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => r()), 150))); return page.locator('#easy-cards .bpocket').evaluateAll((els) => els.map((e) => e.querySelector('.ecn')?.textContent || '')); };
const today = () => { const d = new Date(); return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`; };
// 「−」→ 減らすシート → 理由 → 「理由をつけて減らす」
async function reduce(page, reason, memo = '') {
  await openCardMore(page);
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#reduce-title')).toBeVisible();
  await page.click(`#reduce-reasons [data-v="${reason}"]`);
  if (memo) await page.fill('#reduce-memo', memo);
  await page.click('#reduce-go');
}

test('交換・売却のタブ・画面・印はない。下のタブは「マイ棚・履歴・設定」', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await expect(page.locator('.tabbar button')).toHaveText(['マイ棚', '履歴', '設定']);
  await expect(page.locator('[data-tab=trade]')).toHaveCount(0);
  expect(await page.evaluate(() => typeof tradeViewHtml)).toBe('undefined'); // 画面のしくみ（js/trade.js）ごと外した
  await openShelf(page);
  await expect(page.locator('.espare')).toHaveCount(0); // 「出せる×N」の印
  await expect(page.locator('#easy-cards .ecard').first()).not.toHaveAttribute('aria-label', /出せる/);
  await expect(page.locator('#modal')).toBeHidden();
  await openCard(page, 'ひかるうさぎ');
  await expect(page.locator('#modal')).not.toContainText('交換に出す');
  await expect(page.locator('#modal')).not.toContainText('売る');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('ふつうの一覧：「枚数が多い順」と「2枚以上」。2枚以上のカードには ×N の印', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await setLayout(page, 'list');
  expect(await listNames(page)).toEqual(['ひかるうさぎ', 'ねむりねこ', 'ほしぐま', 'ひとりくま']); // はじめは追加順
  const sort = page.locator('[data-action=shelf-sort-by]');
  await sort.selectOption({ label: '枚数が多い順' });
  expect(await listNames(page)).toEqual(['ほしぐま', 'ひかるうさぎ', 'ねむりねこ', 'ひとりくま']);
  await expect(page.locator('.ecard', { hasText: 'ほしぐま' }).locator('.eqty')).toHaveText('×5'); // 枚数の印
  await expect(page.locator('.ecard', { hasText: 'ひとりくま' }).locator('.eqty')).toHaveCount(0);

  const chip = page.locator('[data-action=shelf-dupes]');
  await expect(chip).toHaveText('2枚以上');
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  expect(await listNames(page)).toEqual(['ほしぐま', 'ひかるうさぎ', 'ねむりねこ']);
  await expect(page.locator('#easy-hits')).toHaveText('3件');
  await sort.selectOption('added:asc');
  expect(await listNames(page)).toEqual(['ひかるうさぎ', 'ねむりねこ', 'ほしぐま']); // 並べ方と重ねて使える
  await chip.click();
  expect(await listNames(page)).toHaveLength(4);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('マスの棚：並び方は「番号順（自動）・自由に配置・枚数が多い順」。枚数順は位置を使わず詰める。2枚以上のしぼりこみ', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  const order = page.locator('[data-action=shelf-order]');
  await expect(order.locator('option')).toHaveText(['番号順（自動）', '自由に配置', '枚数が多い順']);
  expect((await slotNames(page)).slice(0, 4)).toEqual(['ひかるうさぎ', 'ねむりねこ', 'ほしぐま', 'ひとりくま']);

  await order.selectOption('free'); // いまの並びのまま場所が固定される
  await page.evaluate(async () => { cardById('e').pos = 7; await Store.savePositions([['e', 7]]); render(); }); // ほしぐま を 8 番のマスへ
  expect((await slotNames(page))[7]).toBe('ほしぐま');

  await order.selectOption('qty');
  await expect(order).toHaveValue('qty');
  expect((await slotNames(page)).slice(0, 5)).toEqual(['ほしぐま', 'ひかるうさぎ', 'ねむりねこ', 'ひとりくま', '']); // 位置は使わず、詰めて並ぶ
  await expect(page.locator('#easy-cards.free')).toHaveCount(0); // ドラッグでの移動もしない
  await expect(page.locator('#easy-cards .bpocket .eqty').first()).toHaveText('×5');

  await page.click('[data-action=shelf-dupes]');
  expect((await slotNames(page)).slice(0, 4)).toEqual(['ほしぐま', 'ひかるうさぎ', 'ねむりねこ', '']);
  await page.click('[data-action=shelf-dupes]');

  await order.selectOption('free'); // 自由に配置にもどすと、前に置いた場所がそのまま使われる
  expect((await slotNames(page))[7]).toBe('ほしぐま');
  await order.selectOption('qty');
  await expect.poll(async () => (await readStore(page, 'folders'))[0].inside.order).toBe('qty'); // 保存が終わるのを待ってから読み直す
  await page.reload();
  await openShelf(page);
  await expect(order).toHaveValue('qty'); // 再読み込みしても残る
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('減らすシート：理由がないと減らせない。減らすと、いつ・何枚から何枚・理由・メモが履歴に残る', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await openCard(page, 'ひかるうさぎ');
  await expect(page.locator('#card-history')).toContainText('まだ履歴はありません');
  await openCardMore(page);
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#reduce-title')).toContainText('ひかるうさぎ');
  await expect(page.locator('#reduce-count')).toHaveText('3枚 → 2枚');
  await expect(page.locator('#reduce-reasons .hchip')).toHaveText(['交換した', '売った', 'あげた', 'なくした', 'まちがいを直した', 'その他']);
  await expect(page.locator('#reduce-go')).toBeDisabled(); // 理由がないと押せない
  await expect(page.locator('#reduce-memo')).toHaveAttribute('maxlength', '40');
  // 何枚にするかの −／＋
  await page.getByRole('button', { name: '1枚少なくする' }).click();
  await expect(page.locator('#reduce-count')).toHaveText('3枚 → 1枚');
  await page.getByRole('button', { name: '1枚少なくする' }).click();
  await expect(page.locator('#reduce-count')).toHaveText('3枚 → 0枚');
  await expect(page.getByRole('button', { name: '1枚少なくする' })).toBeDisabled();
  await page.getByRole('button', { name: '1枚多くする' }).click();
  await page.getByRole('button', { name: '1枚多くする' }).click();
  await expect(page.locator('#reduce-count')).toHaveText('3枚 → 2枚');
  await expect(page.getByRole('button', { name: '1枚多くする' })).toBeDisabled(); // いまの枚数までは増やせない（増やすときは理由を聞かない別の操作）
  expect(await qtyOf(page, 'a')).toBe(3); // ここまでは減っていない

  await page.click('#reduce-reasons [data-v="売った"]');
  await expect(page.locator('#reduce-reasons [data-v="売った"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#reduce-go')).toBeEnabled();
  await page.fill('#reduce-memo', 'ふるいカードの店');
  await page.click('#reduce-go');
  await expect(page.locator('#easy-qty')).toHaveText('2枚'); // カードの詳細にもどる
  expect(await qtyOf(page, 'a')).toBe(2);
  const [h] = await readStore(page, 'history');
  expect(h).toMatchObject({ cardId: 'a', from: 3, to: 2, reason: '売った', memo: 'ふるいカードの店' });
  expect(Math.abs(h.at - Date.now())).toBeLessThan(60000);
  await expect(page.locator('#card-history li')).toHaveText([`${today()} 3枚 → 2枚 売った（ふるいカードの店）`]);

  // 「やめる」と、何も変わらず詳細にもどる。メモは40字まで
  await openCardMore(page);
  await page.click('[data-action=easy-dec]');
  await page.click('#reduce-reasons [data-v="その他"]');
  await page.evaluate(() => { const i = document.getElementById('reduce-memo'); i.value = 'あ'.repeat(60); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('[data-action=reduce-cancel]');
  await expect(page.locator('#easy-qty')).toHaveText('2枚');
  expect(await readStore(page, 'history')).toHaveLength(1);
  await page.click('[data-action=easy-dec]');
  await page.click('#reduce-reasons [data-v="あげた"]');
  await page.evaluate(() => { const i = document.getElementById('reduce-memo'); i.value = 'あ'.repeat(60); i.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#reduce-go');
  const hs = await readStore(page, 'history');
  expect(hs).toHaveLength(2);
  expect(hs.find((x) => x.reason === 'あげた').memo).toHaveLength(40);

  // 0枚にするときも同じシート。0枚のカードは「持っていない」扱いで、棚から消えるが、情報は消えない
  await openCardMore(page);
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#reduce-count')).toHaveText('1枚 → 0枚');
  await page.click('#reduce-reasons [data-v="なくした"]');
  await page.click('#reduce-go');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('.ecard', { hasText: 'ひかるうさぎ' })).toHaveCount(0);
  expect(await qtyOf(page, 'a')).toBe(0);
  expect((await readStore(page, 'cards')).some((c) => c.id === 'a')).toBe(true);
  expect(await readStore(page, 'history')).toHaveLength(3);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('理由なしに減らす道はない：プログラムから枚数を下げても、枚数は変わらず履歴も増えない', async ({ page }) => {
  await seed(page);
  const r = await page.evaluate(async () => {
    await saveCard({ ...cardById('a'), qty: 0 }); // 理由なし
    await saveCard({ ...cardById('b'), qty: 0 }, null, null, { reason: '交換した', memo: '' }); // 理由あり
    return { a: cardById('a').qty, b: cardById('b').qty };
  });
  expect(r).toEqual({ a: 3, b: 0 });
  expect(await readStore(page, 'history')).toHaveLength(1);
});

test('増やす操作は理由を聞かず、自動で履歴に残る（撮って追加・＋で追加・まとめて追加）', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await openCard(page, 'ねむりねこ');
  await openCardMore(page);
  await page.click('[data-action=easy-inc]'); // ＋：シートは出ない
  await expect(page.locator('#easy-qty')).toHaveText('3枚');
  await expect(page.locator('#reduce-title')).toHaveCount(0);
  await expect(page.locator('#card-history li')).toHaveText([`${today()} 2枚 → 3枚 ＋で追加`]);
  // 写真つきで増える（撮って追加）・まとめて追加は、保存のときに理由を渡す
  await page.evaluate(async () => {
    const blob = await new Promise((r) => { const c = document.createElement('canvas'); c.width = 8; c.height = 8; c.getContext('2d').fillRect(0, 0, 8, 8); c.toBlob(r, 'image/png'); });
    await saveCard({ ...cardById('d'), qty: 2 }, { id: 'phx1', blob });
    await saveCard({ ...cardById('c'), qty: 6 }, null, null, { reason: 'まとめて追加' });
  });
  const hs = await readStore(page, 'history');
  expect(hs.find((h) => h.cardId === 'd')).toMatchObject({ from: 1, to: 2, reason: '撮って追加', memo: '' });
  expect(hs.find((h) => h.cardId === 'c')).toMatchObject({ from: 4, to: 6, reason: 'まとめて追加' });
  expect(hs.find((h) => h.cardId === 'b')).toMatchObject({ from: 2, to: 3, reason: '＋で追加' });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('履歴タブ：新しい順・月ごとの見出し・棚ごと／理由ごとのしぼりこみ・タップでカードの詳細・1件を消す', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  const cat0 = await catOf(page, 'みどり棚');
  const cat1 = await catOf(page, 'あお棚');
  const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
  await putHistory(page, [
    { id: 'h1', cardId: 'a', setId: cat0, at: at(2026, 12, 20), from: 4, to: 3, reason: '売った', memo: '店で' },
    { id: 'h2', cardId: 'c', setId: cat1, at: at(2026, 12, 5), from: 5, to: 4, reason: '交換した', memo: '' },
    { id: 'h3', cardId: 'b', setId: cat0, at: at(2026, 11, 28), from: 3, to: 2, reason: 'なくした', memo: '' },
    { id: 'h4', cardId: 'b', setId: cat0, at: at(2026, 11, 2), from: 1, to: 2, reason: '＋で追加', memo: '' },
  ]);
  await page.reload();
  await page.click('[data-tab=history]');
  await expect(page.locator('h2.etitle')).toHaveText('履歴');
  await expect(page.locator('#history-list .hmonth')).toHaveText(['2026年12月', '2026年11月']);
  await expect(page.locator('#history-list .hline')).toHaveText([
    '2026/12/20 4枚 → 3枚 売った（店で）', '2026/12/05 5枚 → 4枚 交換した', '2026/11/28 3枚 → 2枚 なくした', '2026/11/02 1枚 → 2枚 ＋で追加',
  ]);

  await page.selectOption('[data-hist-f=shelf]', { label: 'あお棚' });
  await expect(page.locator('.hrow')).toHaveCount(1);
  await expect(page.locator('.hrow .hname')).toHaveText('カラフルペンギン');
  await page.selectOption('[data-hist-f=shelf]', { label: 'すべての棚' });
  await page.selectOption('[data-hist-f=reason]', 'なくした');
  await expect(page.locator('.hrow')).toHaveCount(1);
  await expect(page.locator('#history-list .hmonth')).toHaveText(['2026年11月']);
  await page.selectOption('[data-hist-f=shelf]', { label: 'あお棚' }); // 重ねると、あてはまるものがない
  await expect(page.locator('.hrow')).toHaveCount(0);
  await expect(page.locator('.empty')).toContainText('条件に合う履歴はありません');
  await page.selectOption('[data-hist-f=shelf]', { label: 'すべての棚' });
  await page.selectOption('[data-hist-f=reason]', '');
  await expect(page.locator('.hrow')).toHaveCount(4);

  // 行をタップすると、そのカードの詳細
  await page.locator('.hrow', { hasText: '店で' }).locator('.hmain').click();
  await expect(page.locator('#easy-card-title')).toHaveText('ひかるうさぎ');
  await expect(page.locator('#card-history li')).toHaveText(['2026/12/20 4枚 → 3枚 売った（店で）']);
  await page.click('#modal [data-action=close]');

  // 1件を消す：確認あり。やめれば残る。消しても枚数は戻らない
  const qtyBefore = await qtyOf(page, 'b');
  let msg = '';
  page.removeAllListeners('dialog');
  page.once('dialog', (d) => { msg = d.message(); d.dismiss(); });
  await page.locator('.hrow', { hasText: 'なくした' }).locator('.hdel').click();
  expect(msg).toContain('この履歴を1件消しますか');
  await expect(page.locator('.hrow')).toHaveCount(4);
  page.once('dialog', (d) => d.accept());
  await page.locator('.hrow', { hasText: 'なくした' }).locator('.hdel').click();
  await expect(page.locator('.hrow')).toHaveCount(3);
  expect((await readStore(page, 'history')).map((h) => h.id).sort()).toEqual(['h1', 'h2', 'h4']);
  expect(await qtyOf(page, 'b')).toBe(qtyBefore);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('減らした直後の「元に戻す」（5秒）：枚数ももどり、その履歴も取り消される', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await openCard(page, 'ほしぐま');
  await reduce(page, 'あげた', 'ともだちに');
  await expect(page.locator('#toast')).toContainText('5枚 → 4枚');
  // お知らせの文が1文字ずつ縦に折れず、ふつうに読める幅で出る（レビューで見つけた崩れ）
  const tb = await page.locator('#toast > span').boundingBox();
  expect(tb.width).toBeGreaterThan(tb.height * 2);
  expect(await readStore(page, 'history')).toHaveLength(1);
  await page.click('#toast [data-action=undo-toast]');
  await expect(page.locator('#toast')).toContainText('元に戻しました');
  expect(await qtyOf(page, 'e')).toBe(5);
  expect(await readStore(page, 'history')).toHaveLength(0);
  await expect(page.locator('#easy-qty')).toHaveText('5枚'); // 開いている詳細も作りなおされる
  await expect(page.locator('#card-history')).toContainText('まだ履歴はありません');
  // 5秒たつと、元に戻せない
  await reduce(page, 'その他');
  await expect(page.locator('#toast [data-action=undo-toast]')).toBeVisible();
  await page.waitForTimeout(5300);
  await expect(page.locator('#toast')).toBeHidden();
  expect(await page.evaluate(async () => historyUndo())).toBe(false);
  expect(await qtyOf(page, 'e')).toBe(4);
  expect(await readStore(page, 'history')).toHaveLength(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('カードを削除しても履歴は残る（「削除したカード」として番号・名前を写す）', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await openCard(page, 'ねむりねこ');
  await reduce(page, '交換した', 'ともだちと');
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  await openCardMore(page);
  await page.click('[data-action=easy-del]');
  await expect(page.locator('#modal')).toBeHidden();
  expect((await readStore(page, 'cards')).some((c) => c.id === 'b')).toBe(false);
  const hs = await readStore(page, 'history');
  expect(hs).toHaveLength(1);
  expect(hs[0]).toMatchObject({ cardId: 'b', gone: true, no: 'T1-02', name: 'ねむりねこ', from: 2, to: 1, reason: '交換した' });
  await page.click('[data-tab=history]');
  await expect(page.locator('.hrow .hname')).toHaveText('削除したカード（T1-02 ねむりねこ）');
  await expect(page.locator('.hrow .hline')).toHaveText(`${today()} 2枚 → 1枚 交換した（ともだちと）`);
  await page.locator('.hrow .hmain').click();
  await expect(page.locator('#toast')).toContainText('削除されています'); // 開けないが、エラーにはならない
  await expect(page.locator('#modal')).toBeHidden();
  await page.reload(); // 再読み込みしても残る
  await page.click('[data-tab=history]');
  await expect(page.locator('.hrow')).toHaveCount(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('古いデータ（v5：trade・sell・keep あり／history なし）は、そのまま残って履歴だけ空で足される', async ({ page }) => {
  const w = watch(page);
  await page.goto('/icons/icon.svg');
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet', 5);
    req.onupgradeneeded = () => {
      const d = req.result;
      for (const [n, k] of [['folders', 'id'], ['catalogs', 'id'], ['cards', 'id'], ['owned', 'cardId'], ['assets', 'id'], ['prefs', 'key']]) d.createObjectStore(n, { keyPath: k });
    };
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      t.objectStore('catalogs').put({ id: 's1', name: 'むかしの棚', rules: [], tagNames: [], total: 0, createdAt: 1 });
      t.objectStore('cards').put({ id: 'o1', catalogId: 's1', no: 'M-01', name: 'むかしのうさぎ', rarity: 'R', tags: {}, createdAt: 1 });
      t.objectStore('owned').put({ cardId: 'o1', qty: 3, wish: false, trade: true, sell: true, keep: 2, photo: null, memo: '', updatedAt: 1 });
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.goto('/');
  await page.locator('.etile:not(.eadd)', { hasText: 'むかしの棚' }).click();
  await expect(page.locator('.ecard')).toHaveCount(1);
  await expect(page.locator('.ecard .eqty')).toHaveText('×3');
  await expect(page.locator('.espare')).toHaveCount(0);
  const info = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const out = { version: d.version, names: [...d.objectStoreNames] };
      const t = d.transaction(['owned', 'history'], 'readonly');
      t.objectStore('owned').getAll().onsuccess = (e) => { out.owned = e.target.result; };
      t.objectStore('history').getAll().onsuccess = (e) => { out.history = e.target.result; };
      t.oncomplete = () => { d.close(); resolve(out); };
    };
  }));
  expect(info.version).toBe(6);
  expect(info.names).toContain('history');
  expect(info.history).toEqual([]);
  expect(info.owned[0]).toMatchObject({ cardId: 'o1', qty: 3, trade: true, sell: true, keep: 2 }); // 消さずに残す（読み捨て）
  // カードをさわっても、trade・sell・keep はそのまま。新しく書き足すこともしない
  await page.locator('.ecard').click();
  await reduce(page, '売った');
  const after = (await readStore(page, 'owned'))[0];
  expect(after).toMatchObject({ qty: 2, trade: true, sell: true, keep: 2 });
  expect(await readStore(page, 'history')).toHaveLength(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バックアップに履歴が入って、復元で戻る。共有ファイルには入らない', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openShelf(page);
  await openCard(page, 'ひかるうさぎ');
  await reduce(page, '売った', 'ひみつのメモ');
  await page.click('#modal [data-action=close]');
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.history).toHaveLength(1);
  expect(backup.history[0]).toMatchObject({ cardId: 'a', from: 3, to: 2, reason: '売った', memo: 'ひみつのメモ' });
  // 共有ファイル（番号ルールと番号・名前だけ）には入らない
  const cat0 = await catOf(page, 'みどり棚');
  const share = JSON.stringify(await page.evaluate((c) => Store.exportShare(c), cat0));
  expect(share).not.toContain('ひみつのメモ');
  expect(share).not.toContain('history');
  expect(share).not.toContain('売った');

  await page.evaluate(() => Store.wipe());
  await page.reload();
  expect(await readStore(page, 'history')).toHaveLength(0);
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toContainText('復元しました');
  expect(await readStore(page, 'history')).toHaveLength(1);
  await page.click('[data-tab=history]');
  await expect(page.locator('.hrow .hline')).toHaveText(`${today()} 3枚 → 2枚 売った（ひみつのメモ）`);
  await expect(page.locator('.hrow .hname')).toHaveText('ひかるうさぎ');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('詳細モード：タブは「ホーム・カード・コレクション・履歴・設定」。− も 数の入力も、理由を書くシートを通る', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await page.click('[data-tab=settings]');
  await page.check('#mode-box input[data-action=mode-toggle]');
  await expect(page.locator('.tabbar button')).toHaveText(['ホーム', '探す', '集まり具合', '履歴', '設定']);
  await expect(page.locator('[data-tab=trade]')).toHaveCount(0);
  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: 'バインダー「みどり棚」を開く' }).click();
  await page.locator('.pocket.own', { hasText: 'T1-01' }).click();
  await expect(page.locator('input[data-detail=trade]')).toHaveCount(0);
  await expect(page.locator('#dqty')).toHaveText('×3');
  await openCardMore(page);
  await expect(page.locator('#card-history')).toBeVisible();

  // 詳細の「−」
  await page.getByRole('button', { name: '1枚減らす' }).click();
  await expect(page.locator('#reduce-count')).toHaveText('3枚 → 2枚');
  await expect(page.locator('#reduce-go')).toBeDisabled();
  await page.click('#reduce-reasons [data-v="まちがいを直した"]');
  await page.click('#reduce-go');
  await expect(page.locator('#dqty')).toHaveText('×2');
  await expect(page.locator('#card-history li')).toHaveText([`${today()} 3枚 → 2枚 まちがいを直した`]);

  // 「編集」の枚数の入力：ほかの変更は保存して、枚数を減らすときはシートを通る（シートでやめれば減らない）
  await openCardMore(page);
  await page.click('[data-action=edit-card]');
  await page.fill('#modal input[name=name]', 'ひかるうさぎ2');
  await page.fill('#modal input[name=qty]', '0');
  await page.click('#modal form button.primary');
  await expect(page.locator('#reduce-title')).toBeVisible();
  await expect(page.locator('#reduce-count')).toHaveText('2枚 → 0枚');
  expect((await readStore(page, 'cards')).find((c) => c.id === 'a').name).toBe('ひかるうさぎ2'); // 名前は保存済み
  expect(await qtyOf(page, 'a')).toBe(2); // 枚数はまだ減っていない
  await page.click('#reduce-reasons [data-v="あげた"]');
  await page.click('#reduce-go');
  expect(await qtyOf(page, 'a')).toBe(0);
  const hs = await readStore(page, 'history');
  expect(hs.map((h) => [h.from, h.to, h.reason]).sort()).toEqual([[2, 0, 'あげた'], [3, 2, 'まちがいを直した']].sort());

  // カードの一覧の「−」も同じ
  await page.click('[data-tab=cards]');
  await page.locator('.tile:not(.unowned) [data-action=dec]').first().click();
  await expect(page.locator('#reduce-title')).toBeVisible();
  await page.click('[data-action=reduce-cancel]');
  await expect(page.locator('#modal')).toBeHidden();

  // 履歴タブ
  await page.click('[data-tab=history]');
  await expect(page.locator('.hrow')).toHaveCount(2);
  await page.locator('.hrow', { hasText: 'まちがいを直した' }).locator('.hmain').click();
  await expect(page.locator('#modal')).toContainText('ひかるうさぎ2');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('360px：横スクロールが出ない。ダークモードでも文字が読める', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page);
  const cat0 = await catOf(page, 'みどり棚');
  await putHistory(page, [{ id: 'h1', cardId: 'a', setId: cat0, at: Date.now(), from: 4, to: 3, reason: 'まちがいを直した', memo: 'あ'.repeat(40) }]);
  await page.reload();
  await page.evaluate(`window.__ratio = (${CONTRAST})()`);
  const noOver = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.click('[data-tab=history]');
    expect(await noOver(), `履歴タブ ${scheme}`).toBe(true);
    for (const s of ['.hrow .hname', '.hrow .hline', '.hrow .hshelf', '.hmonth', '.hfilters label']) {
      expect(await page.locator(s).first().evaluate((e) => window.__ratio(e)), `${s} ${scheme}`).toBeGreaterThanOrEqual(4.5);
    }
    await openShelfFromTab(page);
    await page.click('[data-action=shelf-dupes]');
    expect(await noOver(), `棚 ${scheme}`).toBe(true);
    await page.click('[data-action=shelf-dupes]');
    await page.locator('.ecard', { hasText: 'ひかるうさぎ' }).click();
    expect(await noOver(), `詳細 ${scheme}`).toBe(true);
    expect(await page.locator('#card-history li').first().evaluate((e) => window.__ratio(e)), `詳細の履歴 ${scheme}`).toBeGreaterThanOrEqual(4.5);
    await openCardMore(page);
    await page.click('[data-action=easy-dec]');
    await page.click('#reduce-reasons [data-v="まちがいを直した"]');
    await page.fill('#reduce-memo', 'あ'.repeat(40));
    expect(await noOver(), `減らすシート ${scheme}`).toBe(true);
    for (const s of ['#reduce-title', '#reduce-count', '#reduce-reasons .hchip[aria-pressed=true]', '#reduce-reasons .hchip[aria-pressed=false]']) { // 主ボタン（.btn.primary）の色は、アプリ共通のもの
      expect(await page.locator(s).first().evaluate((e) => window.__ratio(e)), `${s} ${scheme}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.click('[data-action=reduce-cancel]');
    await page.click('#modal [data-action=close]');
    await page.click('[data-action=easy-back]');
  }
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

async function openShelfFromTab(page) {
  await page.click('[data-tab=home]');
  await openShelf(page);
  await setLayout(page, 'list');
}

const CONTRAST = () => {
  const parse = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  return (el) => {
    const fg = parse(getComputedStyle(el).color);
    let bg = null;
    for (let e = el; e && !bg; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.a >= 0.99) bg = c;
    }
    const [hi, lo] = [lum(fg), lum(bg || { r: 255, g: 255, b: 255 })].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  };
};
