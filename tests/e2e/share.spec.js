// 弾の共有ファイル（Issue #10）。名前・記号はすべて架空
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

let dialogs;
test.beforeEach(async ({ page }) => {
  dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
});

const dumpDb = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('card-closet');
  r.onsuccess = () => {
    const d = r.result;
    const t = d.transaction([...d.objectStoreNames]);
    const out = {};
    for (const n of d.objectStoreNames) { const q = t.objectStore(n).getAll(); q.onsuccess = () => { out[n] = q.result; }; }
    t.oncomplete = () => res(out);
  };
}));

// リスト取り込みで弾を作り、本人用の項目（出典・メモ・参考URL・所持・写真）をわざと入れる
async function seed(page) {
  await page.goto('/');
  await page.getByRole('button', { name: /リストから取り込む/ }).click();
  await page.locator('#modal [data-import=name]').fill('ためしの弾');
  await page.locator('#modal [data-import=text]').fill('QX-001, ためしカード, R\nQX-002, もうひとつ, N');
  await page.locator('#modal [data-import=source]').fill('ひみつの出典メモ');
  await page.locator('#import-go').click();
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('card-closet');
    r.onsuccess = () => {
      const d = r.result;
      const t = d.transaction(['cards', 'owned', 'assets'], 'readwrite');
      const c = t.objectStore('cards');
      c.getAll().onsuccess = (e) => {
        for (const x of e.target.result) { x.refPageUrl = 'https://example.com/secret-page'; x.tags = { ブランド: 'たいよう', 部位: 'ひだり' }; c.put(x); }
        const o = t.objectStore('owned');
        o.getAll().onsuccess = (e2) => {
          for (const y of e2.target.result) { y.qty = 3; y.memo = 'ひみつのメモ'; y.photo = 'photo-secret'; o.put(y); }
        };
      };
      t.objectStore('assets').put({ id: 'photo-secret', kind: 'photo', blob: new Blob(['x'], { type: 'image/jpeg' }) });
      t.oncomplete = () => res();
    };
  }));
  await page.reload();
}

async function exportShare(page) {
  await page.click('[data-tab=settings]'); // シーズンの一覧は設定にある
  await page.locator('[data-action=edit-set]').first().click();
  const dl = page.waitForEvent('download');
  await page.click('#modal [data-action=export-share]');
  const file = await (await dl).path();
  return fs.readFileSync(file, 'utf8');
}

test('書き出し：確認が出て、文字情報だけが入る（写真・メモ・URL・出典・所持・id は入らない）', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  const text = await exportShare(page);
  expect(dialogs.some((m) => m.includes('自分で作成したものですか'))).toBe(true);

  const j = JSON.parse(text);
  expect(j).toMatchObject({ app: 'card-closet', kind: 'catalog-share', catalog: { name: 'ためしの弾' } });
  expect(j.catalog.cards).toHaveLength(2);
  expect(j.catalog.cards[0]).toEqual({ no: 'QX-001', name: 'ためしカード', rarity: 'R', tags: { ブランド: 'たいよう', 部位: 'ひだり' } });
  expect(Object.keys(j.catalog).sort()).toEqual(['cards', 'name', 'rules', 'tagNames']);
  for (const word of ['ひみつ', 'secret', 'example.com', 'photo', 'memo', 'source', 'refPageUrl', 'qty', 'owned', 'assets', 'data:', 'catalogId']) {
    expect(text).not.toContain(word);
  }
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('キャンセルすると書き出さない', async ({ page }) => {
  await seed(page);
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => d.dismiss());
  await page.click('[data-tab=settings]'); // シーズンの一覧は設定にある
  await page.locator('[data-action=edit-set]').first().click();
  let downloaded = false;
  page.on('download', () => { downloaded = true; });
  await page.click('#modal [data-action=export-share]');
  await page.waitForTimeout(300);
  expect(downloaded).toBe(false);
});

test('読み込み：新しい弾として追加され、所持データは空。既存のデータは変わらない', async ({ page }) => {
  await seed(page);
  const text = await exportShare(page);
  const before = await dumpDb(page);
  await page.click('#modal [data-action=close]');
  await page.click('[data-tab=settings]');
  await page.locator('input[data-action=import-share]').setInputFiles({ name: 'share.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.locator('#toast')).toContainText('ためしの弾');
  const after = await dumpDb(page);
  expect(after.catalogs).toHaveLength(2);
  expect(after.cards).toHaveLength(4);
  const old = before.catalogs[0];
  const fresh = after.catalogs.find((c) => c.id !== old.id);
  expect(fresh.source).toBeUndefined();
  expect(after.catalogs.find((c) => c.id === old.id)).toEqual(old);
  const newCards = after.cards.filter((c) => c.catalogId === fresh.id);
  expect(newCards.map((c) => c.no).sort()).toEqual(['QX-001', 'QX-002']);
  expect(newCards.every((c) => !before.cards.some((b) => b.id === c.id) && !c.refPageUrl)).toBe(true);
  expect(newCards.find((c) => c.no === 'QX-001').tags['ブランド']).toBe('たいよう');
  // 新しいカードには所持データがない（あっても枚数0）
  expect(after.owned.filter((o) => newCards.some((c) => c.id === o.cardId) && (o.qty > 0 || o.memo || o.photo))).toEqual([]);
  // 既存の所持データはそのまま
  expect(after.owned.filter((o) => before.cards.some((c) => c.id === o.cardId))).toEqual(before.owned);
});

test('読み込み：知らない項目・画像データ・長すぎる文字は捨てられる', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  const evil = {
    app: 'card-closet', kind: 'catalog-share', version: 1, owned: [{ cardId: 'x', qty: 9 }], assets: [{ id: 'a', data: 'data:image/png;base64,AAAA' }],
    catalog: {
      id: 'keep-me', name: 'あ'.repeat(100), source: 'しゅってん', tagNames: ['ブランド', '部位'],
      rules: [{ id: 'r-old', prefix: 'ZZ', sep: '-', digits: 3, from: 1, to: 2, label: 'ふつう', evil: 1 }],
      cards: [
        { id: 'keep-card', no: 'ZZ-001', name: 'い'.repeat(100), rarity: 'R', memo: 'めも', photo: 'data:image/png;base64,AAAA', refPageUrl: 'https://example.com/', qty: 5, tags: { ブランド: 'う', 部位: 'え', ほか: 'お' } },
        { no: 'ZZ-001', name: '重複' },
        { no: '', name: '番号なし' },
        'ぶんじ', null,
      ],
    },
  };
  await page.locator('input[data-action=import-share]').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(evil)) });
  await expect(page.locator('#toast')).toContainText('1枚');
  const db = await dumpDb(page);
  expect(db.catalogs).toHaveLength(1);
  expect(db.catalogs[0].id).not.toBe('keep-me');
  expect(db.catalogs[0].name).toHaveLength(40);
  expect(db.catalogs[0].source).toBeUndefined();
  expect(db.catalogs[0].rules[0].id).not.toBe('r-old');
  expect(db.catalogs[0].rules[0]).not.toHaveProperty('evil');
  expect(db.cards).toHaveLength(1);
  expect(db.cards[0].id).not.toBe('keep-card');
  expect(db.cards[0].name).toHaveLength(40);
  expect(db.cards[0]).not.toHaveProperty('photo');
  expect(db.cards[0]).not.toHaveProperty('memo');
  expect(db.cards[0]).not.toHaveProperty('refPageUrl');
  expect(db.cards[0].tags).toEqual({ ブランド: 'う', 部位: 'え' });
  expect(db.owned.filter((o) => o.qty > 0)).toEqual([]);
  expect(db.assets).toEqual([]);
});

test('バックアップと共有ファイルを取り違えたら、分かりやすく断る', async ({ page }) => {
  await seed(page);
  await page.click('[data-tab=settings]');
  const share = JSON.stringify({ app: 'card-closet', kind: 'catalog-share', version: 1, catalog: { name: 'x', rules: [], cards: [] } });
  await page.locator('input[data-action=import]').setInputFiles({ name: 's.json', mimeType: 'application/json', buffer: Buffer.from(share) });
  await expect(page.locator('#toast')).toContainText('共有ファイルです');
  expect((await dumpDb(page)).cards).toHaveLength(2); // 復元されていない

  const backup = JSON.stringify({ app: 'card-closet', version: 3, folders: [], catalogs: [], cards: [], owned: [], assets: [] });
  await page.locator('input[data-action=import-share]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  await expect(page.locator('#toast')).toContainText('バックアップのファイルです');
  expect((await dumpDb(page)).catalogs).toHaveLength(1);

  await page.locator('input[data-action=import-share]').setInputFiles({ name: 'n.json', mimeType: 'application/json', buffer: Buffer.from('これはJSONではない') });
  await expect(page.locator('#toast')).toContainText('共有ファイルを読み込めませんでした');
  expect((await dumpDb(page)).catalogs).toHaveLength(1);
});

test('360px幅で設定画面・弾編集に横スクロールが出ない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await seed(page);
  await page.click('[data-tab=settings]');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.click('[data-tab=settings]'); // シーズンの一覧は設定にある
  await page.locator('[data-action=edit-set]').first().click();
  await expect(page.locator('#modal [data-action=export-share]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
