// 古い形（v0.1：弾・カード）のデータが、新しい形（弾・カード・所持）に変換されること
const fs = require('fs');
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBD';

const OLD_SETS = [
  { id: 's1', name: '旧データ第1弾', total: 6, createdAt: 1 },
  { id: 's2', name: '旧データ第2弾', total: 0, createdAt: 2 },
];
const OLD_CARDS = [
  { id: 'c1', setId: 's1', no: '01', name: 'リボンブラウス', rarity: 'PR', brand: 'テスト店', category: 'トップス', qty: 2, wish: false, memo: 'メモあり', photo: PHOTO, createdAt: 1, updatedAt: 1 },
  { id: 'c2', setId: 's1', no: '02', name: 'スカート', rarity: 'R', brand: '', category: 'ボトムス', qty: 1, wish: false, memo: '', photo: null, createdAt: 2, updatedAt: 2 },
  { id: 'c3', setId: 's1', no: '03', name: 'ティアラ', rarity: 'SR', brand: '', category: 'アクセサリー', qty: 0, wish: true, memo: '', photo: null, createdAt: 3, updatedAt: 3 },
  { id: 'c4', setId: '', no: '', name: '未分類のくつ', rarity: '', brand: '', category: 'シューズ', qty: 3, wish: false, memo: '', photo: null, createdAt: 4, updatedAt: 4 },
];

// アプリを開く前に、古い形（DB バージョン1）のデータベースを作る
async function seedLegacy(page, sets, cards) {
  await page.goto('/icons/icon.svg');
  await page.evaluate(([sets, cards]) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('sets', { keyPath: 'id' });
      req.result.createObjectStore('cards', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['sets', 'cards'], 'readwrite');
      sets.forEach((s) => t.objectStore('sets').put(s));
      cards.forEach((c) => t.objectStore('cards').put(c));
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), [sets, cards]);
}

// 保存場所の中身を読む
function dump(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const names = [...d.objectStoreNames];
      const t = d.transaction(names, 'readonly');
      const out = { version: d.version, names };
      // Blob はそのままでは受け取れないので、種類と大きさに直す
      const reqs = names.map((n) => {
        const r = t.objectStore(n).getAll();
        r.onsuccess = () => { out[n] = n === 'assets' ? r.result.map((a) => ({ id: a.id, kind: a.kind, isBlob: a.blob instanceof Blob, type: a.blob.type, size: a.blob.size })) : r.result; };
      });
      t.oncomplete = () => { d.close(); resolve(out); };
      t.onerror = () => reject(t.error);
      return reqs;
    };
  }));
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

test('古いデータが初回起動で変換され、画面では同じように見える', async ({ page }) => {
  const w = watch(page);
  await seedLegacy(page, OLD_SETS, OLD_CARDS);
  await page.goto('/');

  await expect(page.locator('.stat b')).toHaveText(['3', '6', '3', '1']); // 種類・枚数・ダブり・欲しい
  await page.click('[data-tab=settings]'); // シーズンの一覧は設定にある
  await expect(page.locator('.setline .count').first()).toHaveText('2 / 6枚');
  await expect(page.locator('.setline .name')).toHaveText(['旧データ第1弾 ›', '旧データ第2弾 ›']);

  // 保存場所が新しい形になっている
  const d = await dump(page);
  expect(d.version).toBe(6); // v6：枚数の履歴 history を足した（Issue #108）
  expect(d.names).toEqual(expect.arrayContaining(['folders', 'catalogs', 'cards', 'owned', 'assets', 'history']));
  expect(d.history).toEqual([]); // 履歴は空で始まる
  expect(d.names).not.toContain('sets');
  // どのバインダーにも入っていない弾には、起動時にバインダーができる（Issue #35）。弾ごとに1つ・同じ名前
  expect(d.folders.map((f) => f.name).sort()).toEqual(['旧データ第1弾', '旧データ第2弾']);
  expect(d.folders.map((f) => f.catalogIds.join()).sort()).toEqual(['s1', 's2']);
  expect(d.assets).toHaveLength(1); // c1 の写真だけが Blob になる
  expect(d.assets[0]).toMatchObject({ kind: 'photo' });
  expect(d.assets[0]).toMatchObject({ isBlob: true, type: 'image/jpeg' });
  expect(d.catalogs).toHaveLength(2);
  expect(d.cards).toHaveLength(4);
  expect(d.owned).toHaveLength(4);
  const def = d.cards.find((c) => c.id === 'c1');
  expect(def).toMatchObject({ catalogId: 's1', no: '01', name: 'リボンブラウス', rarity: 'PR' });
  expect(def.qty).toBeUndefined(); // 所持データは cards ではなく owned に入る
  expect(d.owned.find((o) => o.cardId === 'c1')).toMatchObject({ qty: 2, memo: 'メモあり', photo: d.assets[0].id });
  // 画像のURLを持つ項目がない
  expect(JSON.stringify(d)).not.toMatch(/imageurl|imgurl|refimage/i);

  // 一覧・欲しい・ダブり・写真・メモ
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile')).toHaveCount(4);
  await expect(page.locator('.tile .thumb').first()).toHaveAttribute('style', /background-image/);
  await page.click('[data-tab=collection]');
  await page.click('[data-coll=wish]');
  await expect(page.locator('.item .t')).toHaveText(['ティアラ']);
  await page.click('[data-coll=dupes]');
  await expect(page.locator('.item .t')).toHaveText(['リボンブラウス', '未分類のくつ']);
  await page.click('[data-tab=cards]');
  await page.locator('[data-action=open-card][data-id=c1]').click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click();
  await expect(page.locator('textarea[name=memo]')).toHaveValue('メモあり');
  await expect(page.locator('input[name=brand]')).toHaveValue('テスト店');
  await expect(page.locator('#preview')).toHaveAttribute('style', /background-image/);
  expect(w.errors).toEqual([]);
});

test('変換は1回だけ。何度起動してもデータは増えも消えもしない', async ({ page }) => {
  await seedLegacy(page, OLD_SETS, OLD_CARDS);
  await page.goto('/');
  await expect(page.locator('.stat b')).toHaveText(['3', '6', '3', '1']);
  const first = await dump(page);

  // 変換後に画面で変更しても、再起動で元に戻ったり重複したりしない
  await page.click('[data-tab=settings]');
  await page.click('.setline .name');
  await page.locator('[data-action=inc][data-id=c2]').click();
  await expect(page.locator('.tile', { hasText: 'スカート' }).locator('.qty b')).toHaveText('×2');
  for (let i = 0; i < 3; i++) await page.reload();
  await page.click('[data-tab=home]');
  await expect(page.locator('.stat b')).toHaveText(['3', '7', '4', '1']);
  const after = await dump(page);
  expect(after.catalogs).toEqual(first.catalogs);
  expect(after.cards).toEqual(first.cards);
  expect(after.owned).toHaveLength(4);
  expect(after.owned.find((o) => o.cardId === 'c2').qty).toBe(2);
});

test('保存時に文字数の上限がかかる（番号12・名前40・レアリティ12）', async ({ page }) => {
  await page.goto('/');
  await page.click('#fab');
  await page.evaluate(() => {
    // 入力欄の maxlength を外して、保存側の上限を確かめる
    document.querySelectorAll('#modal input').forEach((i) => i.removeAttribute('maxlength'));
  });
  await page.fill('input[name=name]', 'あ'.repeat(60));
  await page.fill('input[name=no]', '1234567890123456');
  await page.fill('input[name=rarity]', 'R'.repeat(20));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
  const d = await dump(page);
  expect(d.cards[0].name).toHaveLength(40);
  expect(d.cards[0].no).toHaveLength(12);
  expect(d.cards[0].rarity).toHaveLength(12);
});

test('新しい形のバックアップを保存して復元できる。写真も戻る', async ({ page }) => {
  await seedLegacy(page, OLD_SETS, OLD_CARDS);
  await page.goto('/');
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.version).toBe(3);
  expect(backup.catalogs).toHaveLength(2);
  // 所持データは写真の id を持ち、画像は assets に入る
  const pid = backup.owned.find((o) => o.cardId === 'c1').photo;
  expect(backup.assets.find((a) => a.id === pid)).toMatchObject({ kind: 'photo', data: PHOTO });

  await page.click('[data-action=wipe]');
  await page.click('[data-tab=home]');
  await expect(page.locator('.stat b')).toHaveText(['0', '0', '0', '0']);

  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await page.click('[data-tab=home]');
  await expect(page.locator('.stat b')).toHaveText(['3', '6', '3', '1']);
  const d = await dump(page);
  const id = d.owned.find((o) => o.cardId === 'c1').photo;
  expect(d.assets.find((a) => a.id === id)).toMatchObject({ kind: 'photo' });
});

test('古い形のバックアップファイルも読み込める', async ({ page }, testInfo) => {
  await page.goto('/');
  const file = testInfo.outputPath('old-backup.json');
  fs.writeFileSync(file, JSON.stringify({
    app: 'card-closet', version: 1, exportedAt: '2026-01-01T00:00:00.000Z',
    sets: OLD_SETS,
    cards: OLD_CARDS.map((c, i) => (i === 1 ? { ...c, refImageUrl: 'https://example.invalid/a.png' } : c)),
  }));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await page.click('[data-tab=home]');
  await expect(page.locator('.stat b')).toHaveText(['3', '6', '3', '1']);
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .count').first()).toHaveText('2 / 6枚');
  const d = await dump(page);
  expect(d.cards).toHaveLength(4);
  expect(JSON.stringify(d)).not.toContain('example.invalid'); // 画像のURLは保存しない
});

// ---- 番号ルール（rules）・tagNames を保存のたびに消さない ----
const RULES = [
  { id: 'r1', label: '通常', prefix: 'S2', sep: '-', digits: 2, from: 1, to: 60 },
  { id: 'r2', label: 'おまけ', prefix: 'PX', sep: ' ', digits: 3, from: 1, to: 12 },
];

test('シーズン名を変えても rules と tagNames が消えない', async ({ page }) => {
  await page.goto('/');
  await page.evaluate((rules) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction('catalogs', 'readwrite');
      t.objectStore('catalogs').put({ id: 'k1', name: 'ルール付き', rules, tagNames: ['種類', '色'], total: 0, createdAt: 1 });
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
  }), RULES);
  await page.reload();
  await page.click('[data-tab=settings]');
  await page.locator('[data-action=edit-set]').first().click();
  await page.fill('input[name=name]', '名前を変えた');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
  const d = await dump(page);
  const k = d.catalogs.find((c) => c.id === 'k1');
  expect(k.name).toBe('名前を変えた');
  expect(k.rules).toEqual(RULES);
  expect(k.tagNames).toEqual(['種類', '色']);
});

test('バックアップで rules が残り、復元時に上限がかかる', async ({ page }, testInfo) => {
  await page.goto('/');
  const file = testInfo.outputPath('rules-backup.json');
  const big = { id: 'r9', label: 'あ'.repeat(30), prefix: 'ABCDEFGHIJKL', sep: '----', digits: 9, from: 5, to: 5000 };
  fs.writeFileSync(file, JSON.stringify({
    app: 'card-closet', version: 2, folders: [], cards: [], owned: [], assets: [],
    catalogs: [
      { id: 'k1', name: 'A', rules: RULES, tagNames: ['種類'], total: 0, createdAt: 1 },
      { id: 'k2', name: 'B', rules: [big], tagNames: ['x'.repeat(30)], total: 0, createdAt: 2 },
    ],
  }));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました'); // 保存の完了を待つ
  await page.click('[data-tab=home]');
  let d = await dump(page);
  expect(d.catalogs.find((c) => c.id === 'k1').rules).toEqual(RULES);
  const r = d.catalogs.find((c) => c.id === 'k2').rules[0];
  expect(r.label).toHaveLength(20);
  expect(r.prefix).toHaveLength(8);
  expect(r.sep).toHaveLength(2);
  expect(r.digits).toBe(4);
  expect(r.to - r.from + 1).toBe(500);
  expect(d.catalogs.find((c) => c.id === 'k2').tagNames[0]).toHaveLength(20);

  // 保存 → 復元でも残る
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const path = await dl.path();
  const out = JSON.parse(fs.readFileSync(path, 'utf8'));
  expect(out.catalogs.find((c) => c.id === 'k1').rules).toEqual(RULES);
  await page.click('[data-action=wipe]');
  // 最初の復元の「復元しました」がまだ残っていると、2回目の復元の完了と取り違えて先へ進んでしまう。
  // 削除が終わった合図を待ってから、もう一度復元する
  await expect(page.locator('#toast')).toHaveText('すべて削除しました');
  await page.setInputFiles('input[data-action=import]', path);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await page.click('[data-tab=home]');
  d = await dump(page);
  expect(d.catalogs.find((c) => c.id === 'k1').rules).toEqual(RULES);
});

test('古いデータの変換でも、rules を持つ弾は残る', async ({ page }) => {
  await seedLegacy(page, [{ id: 's1', name: '旧', total: 3, createdAt: 1, rules: RULES, tagNames: ['種類'] }], []);
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .name').first()).toBeVisible();
  const d = await dump(page);
  expect(d.catalogs[0].rules).toEqual(RULES);
  expect(d.catalogs[0].tagNames).toEqual(['種類']);
});

test('写真データが安全な形でないバックアップは、エラーにならず写真なしで読み込まれる', async ({ page }, testInfo) => {
  const w = watch(page);
  await page.goto('/');
  const bad = [
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,AAAA);background:url(https://example.invalid/x.png',
    'data:image/png;base64,AA AA',
    'data:image/jpeg;base64,',
    'data:image/png,AAAA',
    'https://example.invalid/x.png',
  ];
  const owned = [{ cardId: 'g0', qty: 1, memo: '', photo: PHOTO }, ...bad.map((photo, i) => ({ cardId: 'g' + (i + 1), qty: 1, memo: '', photo }))];
  const file = testInfo.outputPath('bad-photo.json');
  fs.writeFileSync(file, JSON.stringify({
    app: 'card-closet', version: 2, folders: [], assets: [],
    catalogs: [{ id: 'k1', name: 'A', rules: [], tagNames: [], total: 0, createdAt: 1 }],
    cards: owned.map((o, i) => ({ id: o.cardId, catalogId: 'k1', no: String(i + 1), name: 'カード' + i, rarity: '', createdAt: 1, updatedAt: 1 })),
    owned,
  }));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  const d = await dump(page);
  expect(d.owned).toHaveLength(bad.length + 1);
  expect(d.assets.some((a) => a.id === d.owned.find((o) => o.cardId === 'g0').photo && a.kind === 'photo')).toBe(true);
  expect(d.assets).toHaveLength(1);
  for (let i = 1; i <= bad.length; i++) expect(d.owned.find((o) => o.cardId === 'g' + i).photo || null).toBeNull();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
