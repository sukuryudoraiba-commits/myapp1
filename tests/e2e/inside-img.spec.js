// Issue #110：バインダーの棚の中の自分の画像を、はっきり見せる（暗さの選択・表紙と同じ画像・空きマスが透ける）。名前はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

const CARDS = Array.from({ length: 12 }, (_, i) => ({ no: String(i + 1).padStart(3, '0'), name: `ためしカード${i + 1}`, at: 2000 - i }));

async function seed(page) {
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
        const cat = g.result[0].id;
        cards.forEach((c, i) => {
          const id = 'seed' + i;
          t.objectStore('cards').put({ id, catalogId: cat, no: c.no, name: c.name, rarity: 'N', tags: {}, createdAt: c.at });
          t.objectStore('owned').put({ cardId: id, qty: 1, wish: false, trade: false, memo: '', photo: null, updatedAt: c.at });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), CARDS);
  await page.reload();
  await openShelf(page);
}
async function openShelf(page) {
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#shelf-bg')).toBeVisible();
}
async function makeImg(page, color = '#e33') {
  const b64 = await page.evaluate((color) => {
    const cv = document.createElement('canvas');
    cv.width = 60; cv.height = 80;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 60, 80);
    return cv.toDataURL('image/png').split(',')[1];
  }, color);
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
async function openInside(page) {
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-inside-pane')).toBeVisible();
}
async function saveDeco(page) {
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
}
const savedInside = (page) => page.evaluate(() => state.folders[0].inside);
const bgStyle = (page) => page.locator('#shelf-bg').evaluate((e) => e.style.cssText);
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('画像の背景：初期値15%・空きマスが半透明で透ける・暗さを選べて開き直しても残る', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page);
  await openInside(page);
  // 背景が画像でないあいだは、暗さの選択を出さない
  await expect(page.locator('#deco-in-dimbox')).toBeHidden();
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await page.setInputFiles('#deco-in-photo', await makeImg(page));
  await expect(page.locator('#deco-in-dimbox')).toBeVisible();
  await expect(page.locator('#deco-in-dim [data-v="15"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#deco-in-dim .btn')).toHaveText(['なし', 'うすく', 'ふつう', 'こく']);
  await saveDeco(page);

  expect((await savedInside(page)).bgDim).toBe(15);
  expect(await bgStyle(page)).toContain('rgba(0, 0, 0, 0.15)');
  // 台紙はほぼ透明・空きマスは薄い白（18%）と白いふち
  await expect(page.locator('#shelf-bg')).toHaveClass(/imgbg/);
  expect(await page.locator('.bpages').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await page.click('[data-action=shelf-page-next]');
  const blank = page.locator('.bpocket.blank').first();
  await expect(blank).toBeVisible();
  const st = await blank.evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, bd: c.borderTopColor, img: c.backgroundImage }; });
  expect(st.bg).toMatch(/^rgba\(255, 255, 255, 0\.18\)$/);
  expect(st.bd).toMatch(/^rgba\(255, 255, 255, 0\.7/);
  expect(st.img).toBe('none');
  // カードのあるマスは今のまま（不透明の面を持つ）
  expect(await page.locator('.bpocket .ecard .eph').first().evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await overflowX(page)).toBeLessThanOrEqual(0);

  // 暗さを「こく」（50%）に変える → 保存され、開き直しても残る
  await openInside(page);
  await page.click('#deco-in-dim [data-v="50"]');
  await expect(page.locator('#deco-in-dim [data-v="50"]')).toHaveAttribute('aria-pressed', 'true');
  await saveDeco(page);
  expect((await savedInside(page)).bgDim).toBe(50);
  await page.reload();
  await openShelf(page);
  expect((await savedInside(page)).bgDim).toBe(50);
  expect(await bgStyle(page)).toContain('rgba(0, 0, 0, 0.5)');
  await openInside(page);
  await expect(page.locator('#deco-in-dim [data-v="50"]')).toHaveAttribute('aria-pressed', 'true');
  // 「なし」は重ねない
  await page.click('#deco-in-dim [data-v="0"]');
  await saveDeco(page);
  expect(await bgStyle(page)).not.toContain('linear-gradient');
  expect((await savedInside(page)).bgDim).toBe(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('古いデータ（bgDim なし）は 50% で読まれる。ふつうの一覧でも暗さが効く', async ({ page }) => {
  await seed(page);
  await openInside(page);
  await page.click('[data-action=deco-in-layout][data-v=list]'); // 新しい棚はマス表示から。ここは「ふつう」の一覧で確かめる
  await page.setInputFiles('#deco-in-photo', await makeImg(page));
  await page.click('#deco-in-dim [data-v="30"]');
  await saveDeco(page);
  expect(await bgStyle(page)).toContain('rgba(0, 0, 0, 0.3)'); // ふつうの一覧（マスでない）
  await expect(page.locator('#shelf-bg')).toHaveClass(/lay-list/);
  // 保存データから bgDim を取りのぞく（古いデータ）
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction('folders', 'readwrite');
      const s = t.objectStore('folders');
      s.getAll().onsuccess = (e) => { for (const f of e.target.result) { delete f.inside.bgDim; s.put(f); } };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.reload();
  await openShelf(page);
  expect((await savedInside(page)).bgDim).toBe(50);
  expect(await bgStyle(page)).toContain('rgba(0, 0, 0, 0.5)');
});

test('表紙と同じ画像を使う：1タップで背景になり、表紙を外しても背景が残る（逆も）', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await page.click('[data-action=deco-open]');
  // 表紙が画像でないあいだは、ボタンを出さない
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-in-samecover')).toBeHidden();
  await page.click('[data-action=deco-where][data-v=cover]');
  await page.setInputFiles('.decofile input[data-action=deco-photo]', await makeImg(page, '#3a3'));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-in-samecover')).toBeVisible();
  await page.click('#deco-in-samecover');
  await expect(page.locator('#deco-in-samecover')).toBeHidden(); // もう同じ画像
  await expect(page.locator('#deco-in-dim [data-v="15"]')).toHaveAttribute('aria-pressed', 'true');
  await saveDeco(page);
  const f = await page.evaluate(() => state.folders[0]);
  expect(f.inside.bg.type).toBe('image');
  expect(f.inside.bg.value).toBe(f.cover.value); // 複製しない
  expect(f.inside.bgDim).toBe(15);
  const ids = () => page.evaluate(async () => (await Store.loadAssets()).filter((a) => a.kind === 'cover').map((a) => a.id).sort());
  expect(await ids()).toEqual([f.cover.value, f.cover.src].sort()); // 表紙と、あとで直すための元の画像だけ

  // 表紙を色にしても、背景の画像は残る
  await page.click('[data-action=deco-open]');
  await page.click('#deco-cover-more summary'); // 画像の表紙は「さらに細かく」が閉じている（#112）
  await page.click('[data-action=deco-color]');
  await saveDeco(page);
  const g = await page.evaluate(() => state.folders[0]);
  expect(g.cover.type).not.toBe('image');
  expect(g.inside.bg.value).toBe(f.cover.value);
  expect(await ids()).toEqual([f.cover.value]);
  expect(await bgStyle(page)).toContain('url("blob:');
  // 開き直しても残る
  await page.reload();
  await openShelf(page);
  expect(await bgStyle(page)).toContain('url("blob:');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('表紙と同じ画像の背景を外しても、表紙は残る', async ({ page }) => {
  await seed(page);
  await page.click('[data-action=deco-open]');
  await page.setInputFiles('.decofile input[data-action=deco-photo]', await makeImg(page, '#a33'));
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.click('[data-action=deco-where][data-v=inside]');
  await page.click('#deco-in-samecover');
  await saveDeco(page);
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await page.click('#deco-in-more summary'); // 背景が画像のときは閉じている（#112）
  await page.click('#deco-inside-pane [aria-label="なし"]');
  await saveDeco(page);
  const f = await page.evaluate(() => state.folders[0]);
  expect(f.cover.type).toBe('image');
  expect(f.inside.bg.type).toBe('none');
  expect(await page.evaluate(async () => (await Store.loadAssets()).map((a) => a.id).sort())).toEqual([f.cover.value, f.cover.src].sort());
});

for (const scheme of ['light', 'dark']) {
  test(`画像の背景（${scheme}・360px）：白い札の文字が読める・横スクロールなし・外部通信 0 件`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await seed(page);
    await openInside(page);
    await page.click('[data-action=deco-in-layout][data-v=binder]');
    await page.setInputFiles('#deco-in-photo', await makeImg(page, '#ffffff'));
    await saveDeco(page);
    await page.click('[data-action=shelf-page-next]');
    const ratio = (sel) => page.locator(sel).first().evaluate((el) => {
      const parse = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
      const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const fg = parse(getComputedStyle(el).color), bg = parse(getComputedStyle(el).backgroundColor);
      if (bg.a !== 1) return 0; // 文字の下は不透明の札であること
      const [a, b] = [lum(fg), lum(bg)];
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    expect(await ratio('#shelf-pageno')).toBeGreaterThanOrEqual(4.5);
    expect(await ratio('#easy-shelf-name')).toBeGreaterThanOrEqual(4.5);
    expect(await overflowX(page)).toBeLessThanOrEqual(0);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
