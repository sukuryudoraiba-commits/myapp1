// リストの貼り付け・CSV の取り込み（Issue #8）。名前・記号はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const NOTICE = '取り込むのは番号や名前などの情報だけにしてください。他のサイトのリストを使うときは、そのサイトの利用規約を確認し、個人で使う範囲にとどめてください。';
const imp = (page, k) => page.locator(`#modal [data-import=${k}]`);

async function openImport(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /リストから取り込む/ }).click();
}

const storedCards = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('card-closet');
  r.onsuccess = () => {
    const t = r.result.transaction(['cards', 'owned', 'catalogs']);
    const out = {};
    const c = t.objectStore('cards').getAll();
    const o = t.objectStore('owned').getAll();
    const k = t.objectStore('catalogs').getAll();
    t.oncomplete = () => res({ cards: c.result, owned: o.result, catalogs: k.result });
  };
}));

test('貼り付け：注意書きが常にあり、カンマ・タブ・空白・読点を判別してプレビューし、確定で作られる', async ({ page }) => {
  const w = watch(page);
  await openImport(page);
  await expect(page.locator('#import-notice')).toHaveText(NOTICE);
  await expect(page.locator('#import-go')).toBeDisabled();

  await imp(page, 'name').fill('ためしの弾');
  await imp(page, 'text').fill([
    'QX-001, ためしカード, R', // カンマ
    'QX-002\tもうひとつ\tSR', // タブ
    'QX-003 みっつめ N', // 空白
    'QX-004、よっつめ、PR', // 読点
    'QX-005,ごばんめ', // レアリティなし
  ].join('\n'));
  await expect(page.locator('#import-count')).toHaveText('取り込める行：5行');
  await expect(page.locator('#import-excluded')).toHaveText('除外した行：0行');
  await expect(page.locator('#import-preview tbody tr')).toHaveCount(5);
  await expect(page.locator('#import-preview tbody tr').nth(1)).toContainText('QX-002');
  await expect(page.locator('#import-preview tbody tr').nth(1)).toContainText('もうひとつ');
  await expect(page.locator('#import-preview tbody tr').nth(1)).toContainText('SR');
  await expect(page.locator('#import-preview tbody tr').nth(2)).toContainText('N');
  // 確定前は何も保存されない
  expect((await storedCards(page)).cards).toHaveLength(0);

  await imp(page, 'source').fill('自分のメモ');
  await page.locator('#import-go').click();
  await expect(page.locator('#modal')).toBeHidden();

  const db = await storedCards(page);
  expect(db.cards.map((c) => c.no).sort()).toEqual(['QX-001', 'QX-002', 'QX-003', 'QX-004', 'QX-005']);
  expect(db.cards.find((c) => c.no === 'QX-004')).toMatchObject({ name: 'よっつめ', rarity: 'PR' });
  expect(db.owned.every((o) => o.qty === 0)).toBe(true);
  expect(db.catalogs[0]).toMatchObject({ name: 'ためしの弾', source: '自分のメモ' });
  await page.click('[data-tab=cards]');
  await expect(page.getByText('5 種類を表示中')).toBeVisible();
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('名前が40字を超える行は除外され、除外した行数が出る。見出し行は読みとる', async ({ page }) => {
  await openImport(page);
  await imp(page, 'name').fill('ためしの弾');
  const long = 'あ'.repeat(41);
  const ok = 'い'.repeat(40);
  await imp(page, 'text').fill(`番号,名前,レアリティ\nQX-001,${long},R\nQX-002,${ok},R\n,番号なし,R\nQX-004,ふつう,R`);
  await expect(page.locator('#import-count')).toHaveText('取り込める行：2行');
  await expect(page.locator('#import-excluded')).toContainText('除外した行：2行');
  await expect(page.locator('#import-excluded')).toContainText('名前が40字をこえる行 1');
  await page.locator('#import-go').click();
  const db = await storedCards(page);
  expect(db.cards.map((c) => c.no).sort()).toEqual(['QX-002', 'QX-004']);
});

test('CSVファイルを選んで読み込める（列の順番は見出しから読む）', async ({ page }) => {
  await openImport(page);
  await imp(page, 'name').fill('ファイルの弾');
  await page.locator('#modal input[type=file]').setInputFiles({
    name: 'list.csv', mimeType: 'text/csv',
    buffer: Buffer.from('rarity,name,no\nR,"かっこ, つき",ZZ01\nN,ふつう,ZZ02\n', 'utf-8'),
  });
  await expect(page.locator('#import-count')).toHaveText('取り込める行：2行');
  await expect(page.locator('#import-preview tbody tr').first()).toContainText('ZZ01');
  await expect(page.locator('#import-preview tbody tr').first()).toContainText('かっこ, つき');
  await page.locator('#import-go').click();
  const db = await storedCards(page);
  expect(db.cards.find((c) => c.no === 'ZZ01')).toMatchObject({ name: 'かっこ, つき', rarity: 'R' });
});

test('既存の弾へ：同じ番号は名前とレアリティだけ更新し、所持データは変わらない。ルールの空きポケットにも入る', async ({ page }) => {
  await page.goto('/');
  // ルールで QX-001〜003 の空きポケットを作る
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', 'ためし弾');
  await page.locator('#modal [data-rule=prefix]').fill('QX');
  await page.locator('#modal [data-rule=from]').fill('1');
  await page.locator('#modal [data-rule=to]').fill('3');
  await page.locator('#modal [data-rule=label]').fill('ふつう');
  await page.click('#rule-add');
  await page.locator('#modal button.primary').click();
  // QX-002 は持っていて、メモもある
  await page.click('[data-tab=cards]');
  await page.locator('.tile', { hasText: 'No.QX-002' }).locator('.thumb').click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click();
  await page.fill('input[name=name]', 'むかしの名前');
  await page.fill('input[name=qty]', '3');
  await page.fill('textarea[name=memo]', '大事なメモ');
  await page.locator('#modal button.primary').click();

  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: /リストから取り込む/ }).click();
  await imp(page, 'target').selectOption({ label: 'ためし弾' });
  await expect(page.locator('#import-newname')).toBeHidden();
  await imp(page, 'text').fill('QX-001,あたらしい一\nQX-002,あたらしい二,SR\nQX-009,あたらしい九,R\nQX-009,あとの九,N');
  await expect(page.locator('#import-preview p').first()).toContainText('取り込める行：3行（新規 1、更新 2）');
  await page.locator('#import-go').click();

  const db = await storedCards(page);
  expect(db.cards).toHaveLength(4); // 二重に作られない（QX-001・002 は同じカード）
  const by = (no) => db.cards.find((c) => c.no === no);
  expect(by('QX-001').name).toBe('あたらしい一'); // 空きポケットに名前が入る
  expect(by('QX-002')).toMatchObject({ name: 'あたらしい二', rarity: 'SR' });
  expect(by('QX-009')).toMatchObject({ name: 'あとの九', rarity: 'N' }); // 同じ番号の行は、あとを使う
  const own = db.owned.find((o) => o.cardId === by('QX-002').id);
  expect(own).toMatchObject({ qty: 3, memo: '大事なメモ' });
  // グループは保存せず、番号ルールで決まる
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile', { hasText: 'No.QX-009' })).toContainText('ふつう');
  await expect(page.locator('.tile', { hasText: 'No.QX-002' })).toContainText('×3');
});

test('<b> などの記号は文字のまま表示され、外部への通信はない。出典メモは共有用の形に入らない', async ({ page }) => {
  const w = watch(page);
  await openImport(page);
  await imp(page, 'name').fill('<i>きごう</i>の弾');
  await imp(page, 'text').fill('Q<1>,<b>たろう</b>,<u>R');
  await expect(page.locator('#import-preview tbody td').nth(1)).toHaveText('<b>たろう</b>');
  await expect(page.locator('#import-preview b').filter({ hasText: 'たろう' })).toHaveCount(0);
  await page.locator('#import-go').click();
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .nm').first()).toHaveText('<b>たろう</b>');
  await expect(page.locator('.tile .nm b')).toHaveCount(0);
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .name', { hasText: '<i>きごう</i>の弾' })).toBeVisible();
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder .nm', { hasText: '<i>きごう</i>の弾' })).toBeVisible();
  const toShare = await page.evaluate(() => JSON.stringify(Store.toShareCard({ id: 'x', catalogId: 'y', no: 'A', name: 'B', source: 'メモ' })));
  expect(toShare).not.toContain('メモ');
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('360px幅で横スクロールが出ず、ダークモードでも読める', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openImport(page);
  await imp(page, 'name').fill('ためしの弾');
  await imp(page, 'text').fill('QX-0000000001,とても長い名前の行です,SR\n' + 'QX-002,' + 'あ'.repeat(40) + ',R');
  const over = await page.evaluate(() => {
    const sheet = document.querySelector('#modal .sheet');
    return [document.documentElement.scrollWidth > innerWidth, sheet.scrollWidth > sheet.clientWidth];
  });
  expect(over).toEqual([false, false]);
  // 入力欄の背景が暗く、文字は明るい
  const c = await imp(page, 'text').evaluate((el) => { const s = getComputedStyle(el); return [s.backgroundColor, s.color]; });
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).map(Number); return 0.299 * r + 0.587 * g + 0.114 * b; };
  expect(lum(c[0])).toBeLessThan(90);
  expect(lum(c[1])).toBeGreaterThan(160);
});

test('カード詳細のメモ欄：ほかの入力欄と同じ枠・背景・文字色で、ダークモードでも読め、ラベルは上にある', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openImport(page);
  await imp(page, 'name').fill('ためしの弾');
  await imp(page, 'text').fill('QX-001,ためし');
  await page.locator('#import-go').click();
  await page.click('[data-tab=cards]');
  await page.locator('.tile .thumb').click();
  await page.getByRole('button', { name: /手に入れた/ }).click();
  const memo = page.locator('textarea[data-detail=memo]');
  await openCardMore(page);
  await expect(memo).toBeVisible();
  const lum = (rgb) => { const [r, g, b] = rgb.match(/\d+/g).map(Number); return 0.299 * r + 0.587 * g + 0.114 * b; };
  const s = await memo.evaluate((el) => { const c = getComputedStyle(el); return { bg: c.backgroundColor, fg: c.color, bw: c.borderTopWidth }; });
  expect(lum(s.bg)).toBeLessThan(90);
  expect(lum(s.fg)).toBeGreaterThan(160);
  expect(s.bw).not.toBe('0px');
  // 「メモ」の文字は入力欄の上
  const label = page.locator('#modal label', { hasText: 'メモ' }).first();
  const [lb, mb] = await Promise.all([label.boundingBox(), memo.boundingBox()]);
  expect(lb.y).toBeLessThan(mb.y);
  expect(mb.x).toBeLessThanOrEqual(lb.x + 2);
});
