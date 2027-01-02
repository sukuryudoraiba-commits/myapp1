// カードの写真を Blob（assets）で保存する（Issue #21）
const fs = require('fs');
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  // createObjectURL の回数を数える（描き直しのたびに増えないことの確認用）
  await page.addInitScript(() => {
    window.__urls = { made: 0, revoked: 0 };
    const c = URL.createObjectURL.bind(URL);
    const r = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { window.__urls.made++; return c(b); };
    URL.revokeObjectURL = (u) => { window.__urls.revoked++; return r(u); };
  });
});

// テスト内で小さな画像を作る
async function makeImg(page, type = 'image/png', color = '#d33') {
  const b64 = await page.evaluate(([type, color]) => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 40, 20);
    return cv.toDataURL(type).split(',')[1];
  }, [type, color]);
  return Buffer.from(b64, 'base64');
}

// 保存場所の中身を読む（バージョンは指定しない）
function dump(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const names = [...d.objectStoreNames];
      const t = d.transaction(names, 'readonly');
      const out = { version: d.version, names };
      // Blob はそのままでは受け取れないので、種類と大きさに直す
      names.forEach((n) => {
        const r = t.objectStore(n).getAll();
        r.onsuccess = () => {
          out[n] = n === 'assets' ? r.result.map((a) => ({ id: a.id, kind: a.kind, isBlob: a.blob instanceof Blob, type: a.blob.type, size: a.blob.size })) : r.result;
        };
      });
      t.oncomplete = () => { d.close(); resolve(out); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }));
}

// 弾1つと、持っているカード1枚を作る
async function seedCard(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /最初のシーズンを追加/ }).click();
  await page.fill('input[name=name]', 'テスト弾');
  await page.fill('input[name=total]', '2');
  await page.locator('#modal button.primary').click();
  await page.click('#fab');
  await page.fill('input[name=name]', 'テストカード');
  await page.selectOption('select[name=setId]', { label: 'テスト弾' });
  await page.fill('input[name=no]', '01');
  await page.fill('input[name=qty]', '1');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

test('写真は Blob で assets に入り、置き換え・外すと古い写真は消え、URL は描き直しで増えない。通信は 0 件', async ({ page }) => {
  const w = watch(page);
  await seedCard(page);
  const red = await makeImg(page, 'image/png', '#d33');
  const blue = await makeImg(page, 'image/jpeg', '#36c');

  // 詳細から写真を付ける
  await page.click('[data-tab=cards]');
  await page.locator('[data-action=open-card]').first().click();
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: red });
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);
  let d = await dump(page);
  expect(d.assets).toHaveLength(1);
  expect(d.assets[0]).toMatchObject({ kind: 'photo' });
  expect(d.assets[0]).toMatchObject({ isBlob: true, type: 'image/jpeg' });
  const o = d.owned[0];
  expect(o.photo).toBe(d.assets[0].id);
  expect(JSON.stringify(d.owned)).not.toContain('data:image');

  // 置き換え：古い写真は消える
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: blue });
  await page.click('#fit-ok');
  await expect.poll(async () => (await dump(page)).assets[0]?.id).not.toBe(o.photo); // ととのえたあと、新しい写真に置きかわる
  d = await dump(page);
  expect(d.assets).toHaveLength(1);
  expect(d.assets[0].id).not.toBe(o.photo);
  expect(d.owned[0].photo).toBe(d.assets[0].id);

  // 画像以外は選べない
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'x.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(page.locator('#toast')).toContainText('写真（画像のファイル）');
  expect((await dump(page)).assets).toHaveLength(1);
  // HEIC など png/jpeg/webp/gif 以外の画像でも受け付ける。ブラウザが読めないときはやさしいメッセージを出す
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('not really an image') });
  await expect(page.locator('#toast')).toContainText('この写真は読み込めませんでした');
  expect((await dump(page)).assets).toHaveLength(1);
  // 種類が heic と名乗っていても、中身が読める画像なら JPEG に作り直して保存される
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'y.heic', mimeType: 'image/heic', buffer: await makeImg(page, 'image/png', '#3a3') });
  await page.click('#fit-ok');
  const beforeHeic = (await dump(page)).assets[0].id;
  await expect.poll(async () => (await dump(page)).assets[0].id).not.toBe(beforeHeic); // ととのえたあと、新しい写真に置きかわる
  expect((await dump(page)).assets[0].type).toBe('image/jpeg');
  await page.click('#modal [data-action=close]');

  // 描き直しを繰り返しても、URL は増えない
  const before = await page.evaluate(() => window.__urls.made);
  for (let i = 0; i < 3; i++) {
    for (const tab of ['home', 'collection', 'cards', 'settings']) await page.click(`[data-tab=${tab}]`);
  }
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .thumb').first()).toHaveCSS('background-image', /blob:/);
  expect(await page.evaluate(() => window.__urls.made)).toBe(before);

  // 再読み込みしても残る。このとき作る URL は写真1枚ぶんだけ
  await page.reload();
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .thumb').first()).toHaveCSS('background-image', /blob:/);
  expect(await page.evaluate(() => window.__urls.made)).toBe(1);

  // 編集画面で写真を外して保存 → assets からも消える
  await page.locator('[data-action=open-card]').first().click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click();
  await page.click('[data-action=clear-photo]');
  await page.locator('#modal button.primary').click();
  await expect.poll(async () => (await dump(page)).assets.length).toBe(0);
  expect((await dump(page)).owned[0].photo).toBeNull();
  await page.reload();
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .thumb').first()).not.toHaveCSS('background-image', /blob:/);

  // 編集画面で新しい写真を選んで保存。保存前に選び直した写真は残らない
  await page.locator('[data-action=open-card]').first().click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click();
  await page.locator('input[data-action=photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: red });
  await page.click('#fit-ok');
  await expect(page.locator('#preview')).toHaveCSS('background-image', /blob:/);
  await page.locator('input[data-action=photo-camera]').setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: blue });
  await page.click('#fit-ok');
  expect((await dump(page)).assets).toHaveLength(0); // 保存するまでは入らない
  await page.locator('#modal button.primary').click();
  await expect.poll(async () => (await dump(page)).assets.length).toBe(1);

  // カードを消すと写真も消える
  await page.locator('[data-action=open-card]').first().click();
  await openCardMore(page);
  await page.locator('#modal [data-action=edit-card]').click();
  await page.click('[data-action=delete-card]');
  await expect.poll(async () => (await dump(page)).assets.length).toBe(0);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

// v2（写真が dataURL）の保存場所を、アプリを開く前に作る
async function seedV2(page, cards) {
  await page.goto('/icons/icon.svg');
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet', 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('folders', { keyPath: 'id' });
      d.createObjectStore('catalogs', { keyPath: 'id' });
      d.createObjectStore('cards', { keyPath: 'id' });
      d.createObjectStore('owned', { keyPath: 'cardId' });
      d.createObjectStore('assets', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      t.objectStore('catalogs').put({ id: 's1', name: '旧弾', rules: [], tagNames: [], total: 9, createdAt: 1 });
      cards.forEach((c, i) => {
        t.objectStore('cards').put({ id: c.id, catalogId: 's1', no: String(i + 1), name: c.name, rarity: '', tags: {}, createdAt: i });
        t.objectStore('owned').put({ cardId: c.id, qty: 1, wish: false, trade: false, photo: c.photo, memo: c.memo || '', updatedAt: 1 });
      });
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
}

test('v2 の写真（dataURL）は起動時に Blob へ変わり、変換できない写真があっても他のデータは残る', async ({ page }) => {
  const w = watch(page);
  const png = (await makeImg(page)).toString('base64');
  const good = 'data:image/png;base64,' + png;
  await seedV2(page, [
    { id: 'a', name: 'きれい', photo: good, memo: 'めも' },
    { id: 'b', name: 'SVGのふり', photo: 'data:image/png;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64') },
    { id: 'c', name: '壊れた', photo: 'data:image/jpeg;base64,!!!' },
    { id: 'd', name: '大きすぎ', photo: 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(2100000) },
    { id: 'e', name: '写真なし', photo: null },
  ]);
  await page.goto('/');
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile')).toHaveCount(5);
  const d = await dump(page);
  expect(d.version).toBe(6); // v6：枚数の履歴 history を足した（Issue #108）
  expect(d.assets).toHaveLength(1);
  expect(d.assets[0]).toMatchObject({ kind: 'photo' });
  expect(d.assets[0]).toMatchObject({ isBlob: true, type: 'image/png' });
  const by = (id) => d.owned.find((o) => o.cardId === id);
  expect(by('a')).toMatchObject({ photo: d.assets[0].id, memo: 'めも', qty: 1 });
  for (const id of ['b', 'c', 'd', 'e']) expect(by(id)).toMatchObject({ photo: null, qty: 1 });
  expect(d.cards).toHaveLength(5);
  expect(d.catalogs).toHaveLength(1);
  await expect(page.locator('.tile .thumb[style*="blob:"]')).toHaveCount(1);
  // 変換したあとにもう一度開いても、同じ（二重に変換されない）
  await page.reload();
  expect((await dump(page)).assets).toHaveLength(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バックアップに写真が入り、復元で戻る。合わない写真は写真なしで読み込む', async ({ page }, testInfo) => {
  const w = watch(page);
  await seedCard(page);
  const img = await makeImg(page);
  await page.click('[data-tab=cards]');
  await page.locator('[data-action=open-card]').first().click();
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: img });
  await page.click('#fit-ok');
  await expect.poll(async () => (await dump(page)).assets.length).toBe(1);
  await page.click('#modal [data-action=close]');

  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  const pid = backup.owned[0].photo;
  expect(backup.assets.find((a) => a.id === pid)).toMatchObject({ kind: 'photo' });
  expect(backup.assets.find((a) => a.id === pid).data).toMatch(/^data:image\/jpeg;base64,/);

  // そのまま復元できる
  await page.click('[data-action=wipe]');
  expect((await dump(page)).assets).toHaveLength(0);
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  let d = await dump(page);
  expect(d.assets).toHaveLength(1);
  expect(d.owned[0].photo).toBe(d.assets[0].id);
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .thumb').first()).toHaveCSS('background-image', /blob:/);

  // 合わない写真：SVG・種類のうそ・大きすぎ・壊れたもの・id が無い・バインダー用の画像の id
  const good = backup.assets.find((a) => a.id === pid).data;
  const svg = 'data:image/png;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64');
  const big = 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(2100000);
  const badAssets = [
    { id: 'p-svg', kind: 'photo', data: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    { id: 'p-lie', kind: 'photo', data: svg },
    { id: 'p-big', kind: 'photo', data: big },
    { id: 'p-broken', kind: 'photo', data: 'data:image/png;base64,@@@@' },
  ];
  const ids = ['ok', ...badAssets.map((a) => a.id), 'p-none', 'p-icon'];
  const bad = testInfo.outputPath('bad.json');
  fs.writeFileSync(bad, JSON.stringify({
    app: 'card-closet', version: 3,
    // アイコン i1 を使うバインダー（弾 k1 に紐付き済み。使われている画像は復元でも残る）
    folders: [{ id: 'f1', name: 'A', icon: { type: 'image', value: 'i1' }, cover: { type: 'color', value: '#ffb3d1' }, pocketsPerPage: 9, catalogIds: ['k1'] }],
    assets: [{ id: 'ok', kind: 'photo', data: good }, ...badAssets, { id: 'i1', kind: 'icon', data: good }],
    catalogs: [{ id: 'k1', name: 'A', rules: [], tagNames: [], total: 0, createdAt: 1 }],
    cards: ids.map((id, i) => ({ id, catalogId: 'k1', no: String(i + 1), name: 'カード' + i, rarity: '', createdAt: 1 })),
    owned: ids.map((id) => ({ cardId: id, qty: 1, memo: 'm-' + id, photo: id === 'p-icon' ? 'i1' : id })),
  }));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', bad);
  await expect(page.locator('#toast')).toContainText('復元しました');
  await expect(page.locator('#toast')).toContainText('4 枚');
  d = await dump(page);
  expect(d.owned).toHaveLength(ids.length);
  expect(d.cards).toHaveLength(ids.length);
  for (const o of d.owned) expect(o.memo).toBe('m-' + o.cardId); // ほかのデータは残る
  expect(d.owned.find((o) => o.cardId === 'ok').photo).toBe('ok');
  for (const id of ids.filter((x) => x !== 'ok')) expect(d.owned.find((o) => o.cardId === id).photo).toBeNull();
  expect(d.assets.map((a) => a.id).sort()).toEqual(['i1', 'ok']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('前の形（写真が dataURL）のバックアップも、写真を Blob にして読み込める。共有ファイルには写真が入らない', async ({ page }, testInfo) => {
  const w = watch(page);
  await page.goto('/');
  const good = 'data:image/png;base64,' + (await makeImg(page)).toString('base64');
  const file = testInfo.outputPath('v2.json');
  fs.writeFileSync(file, JSON.stringify({
    app: 'card-closet', version: 2, folders: [], assets: [],
    catalogs: [{ id: 'k1', name: 'A', rules: [], tagNames: [], total: 0, createdAt: 1 }],
    cards: [{ id: 'g1', catalogId: 'k1', no: '1', name: 'あ', rarity: '', createdAt: 1 }],
    owned: [{ cardId: 'g1', qty: 1, memo: '', photo: good }],
  }));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  const d = await dump(page);
  expect(d.assets).toHaveLength(1);
  expect(d.owned[0].photo).toBe(d.assets[0].id);
  // 共有用の形には写真がない
  const share = await page.evaluate(() => Store.toShareCard({ id: 'g1', catalogId: 'k1', no: '1', name: 'あ', photo: 'x' }));
  expect(Object.keys(share).sort()).toEqual(['name', 'no', 'rarity', 'tags']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('360px 幅：ホームの弾の見出しボタンが途中で折り返さず、横スクロールも出ない（ダークモードも）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await expect(page.locator('.shelf [data-action=new-set], .h2-actions [data-action=new-set]')).toHaveCount(1); // 「シーズンを追加」は棚の中の1つだけ
    for (const name of ['📋 リストから取り込む']) {
      const btn = page.locator('.h2-actions .btn', { hasText: name });
      await expect(btn).toBeVisible();
      const h = await btn.evaluate((el) => el.getBoundingClientRect().height);
      expect(h).toBeLessThan(40);
      const right = await btn.evaluate((el) => el.getBoundingClientRect().right);
      expect(right).toBeLessThanOrEqual(360);
    }
    const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(over).toBe(false);
  }
});
