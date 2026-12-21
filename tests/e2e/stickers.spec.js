// かんたんモードで シールを はって たなを デコる（Issue #55）。名前はすべて架空
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeImg(page, color = '#d33', w = 50, h = 70) {
  const b64 = await page.evaluate(([color, w, h]) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return cv.toDataURL('image/png').split(',')[1];
  }, [color, w, h]);
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function makeShelf(page, name) {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

async function addCard(page, color) {
  await page.setInputFiles('#view .easycam input', await makeImg(page, color));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
}

async function openDeco(page) {
  await page.click('[data-action=deco-open]');
  await expect(page.locator('#deco-preview')).toBeVisible();
}

const stage = (page) => page.locator('#deco-stage');
const draft = (page) => page.evaluate(() => decoDraft.stickers.map((s) => ({ ...s })));
const inView = (page, sel) => page.locator(sel).evaluate((e) => {
  const r = e.getBoundingClientRect();
  return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth && r.height > 0;
});

async function addSticker(page, kind) {
  if (await page.locator('#stk-book').isHidden()) await page.click('#stk-open');
  await page.click(`[aria-label="シール：${kind}"]`);
}

async function stageBox(page) {
  return stage(page).boundingBox();
}

// ステージの割合（0〜1）の位置を、画面の座標に直す
async function at(page, fx, fy) {
  const b = await stageBox(page);
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
}

test('シールちょう：24種類以上・4列・大きいボタン。「やめる」「できた！」と表紙のプレビューは 360×740 でいつも見える', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);

  // 開いた直後から、下の2つのボタンとプレビューが画面の中にある（スクロールしなくていい）
  expect(await inView(page, '[data-action=deco-save]')).toBe(true);
  expect(await inView(page, '#modal .decobar [data-action=close]')).toBe(true);
  expect(await inView(page, '#deco-preview .cover')).toBe(true);

  // 「ひょうし」「たなの中」の文字が 1行（2行に折れない）
  for (const b of await page.locator('.seg .btn').all()) expect((await b.boundingBox()).height).toBeLessThan(60);
  await page.click('#stk-open');
  await expect(page.locator('#stk-book')).toBeVisible();
  const btns = page.locator('#stk-grid .stkbtn');
  expect(await btns.count()).toBeGreaterThanOrEqual(24);
  const rects = await btns.evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: r.width, h: r.height }; }));
  expect(new Set(rects.map((r) => r.x)).size).toBe(4); // 4列
  for (const r of rects) { expect(r.w).toBeGreaterThanOrEqual(44); expect(r.h).toBeGreaterThanOrEqual(44); }
  // シールの絵は自作のSVGだけ（外の画像を使わない）
  await expect(page.locator('#stk-grid img')).toHaveCount(0);
  expect(await page.locator('#stk-grid .stkbtn svg').count()).toBe(await btns.count());
  // シール帳を開いても、プレビューと「できた！」は見えたまま
  expect(await inView(page, '#deco-preview .cover')).toBe(true);
  expect(await inView(page, '[data-action=deco-save]')).toBe(true);
  // 横スクロールなし
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.locator('.decosheet').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  // 絵の名前に、特定の作品を思わせる言葉がない
  const labels = await btns.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));
  expect(new Set(labels).size).toBe(labels.length);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('はる→うごかす→大きさ・向き→まえへ→けす', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await expect(page.locator('#stk-front')).toBeDisabled();
  await expect(page.locator('#stk-del')).toBeDisabled();

  // はる：表紙の真ん中に出る
  await addSticker(page, 'ハート（ピンク）');
  let list = await draft(page);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ kind: 'heart-pink', x: 0.5, y: 0.5, scale: 1, rot: 0, where: 'cover' });
  await expect(page.locator('#deco-preview .cover .stk')).toHaveCount(1);
  await page.click('[data-action=stk-book-close]');
  await expect(page.locator('#stk-sel')).toBeVisible();

  // うごかす（1本指でドラッグ）
  const c = await at(page, 0.5, 0.5);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 20, c.y + 10, { steps: 4 });
  await page.mouse.move(c.x + 40, c.y + 30, { steps: 4 });
  await page.mouse.up();
  list = await draft(page);
  const b = await stageBox(page);
  expect(list[0].x).toBeCloseTo(0.5 + 40 / b.width, 1);
  expect(list[0].y).toBeCloseTo(0.5 + 30 / b.height, 1);
  expect(await page.locator('#deco-preview .stk').evaluate((e) => e.style.left)).toMatch(/^\d/);

  // 大きさ：角のつまみ（44px以上）を外へ引く
  const hs = page.locator('#stk-sel .stkh-size');
  const hb = await hs.boundingBox();
  expect(hb.width).toBeGreaterThanOrEqual(44);
  expect(hb.height).toBeGreaterThanOrEqual(44);
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 25, hb.y + hb.height / 2 + 25, { steps: 5 });
  await page.mouse.up();
  list = await draft(page);
  expect(list[0].scale).toBeGreaterThan(1.2);
  expect(list[0].rot).toBe(0);

  // 向き：もう1つのつまみで まわす
  const hr = page.locator('#stk-sel .stkh-rot');
  const rb = await hr.boundingBox();
  expect(rb.width).toBeGreaterThanOrEqual(44);
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width / 2 + 40, rb.y + rb.height / 2 + 30, { steps: 5 });
  await page.mouse.up();
  list = await draft(page);
  expect(list[0].rot).toBeGreaterThan(5);
  expect(await page.locator('#deco-preview .stk').evaluate((e) => e.style.transform)).toContain('rotate(');

  // まえへ：2まい目を はって、うしろの1まい目を まえへ
  await addSticker(page, 'ほし（きいろ）');
  await page.click('[data-action=stk-book-close]');
  list = await draft(page);
  expect(list).toHaveLength(2);
  expect(list[1].z).toBeGreaterThan(list[0].z);
  const p2 = await at(page, 0.5, 0.5);
  await page.mouse.move(p2.x, p2.y);
  await page.mouse.down();
  await page.mouse.move(p2.x - 40, p2.y - 40, { steps: 5 });
  await page.mouse.up();
  const first = (await draft(page))[0];
  const p1 = await at(page, first.x, first.y);
  await page.mouse.click(p1.x, p1.y); // 1まい目を えらぶ
  expect(await page.evaluate(() => decoDraft.sel)).toBe(first.id);
  await page.click('#stk-front');
  list = await draft(page);
  expect(list[0].z).toBeGreaterThan(list[1].z);

  // けす
  await page.click('#stk-del');
  list = await draft(page);
  expect(list).toHaveLength(1);
  expect(list[0].kind).toBe('star-yellow');
  await expect(page.locator('#deco-preview .stk')).toHaveCount(1);
  await expect(page.locator('#stk-sel')).toBeHidden();
  await expect(page.locator('#stk-del')).toBeDisabled();

  // 何もない所を おすと、えらびが外れる
  await addSticker(page, 'おんぷ（あお）');
  await page.click('[data-action=stk-book-close]');
  const corner = await at(page, 0.04, 0.96);
  await page.mouse.click(corner.x, corner.y);
  expect(await page.evaluate(() => decoDraft.sel)).toBeNull();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('2本指のピンチ・回転で 大きさと向きが変わる', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await addSticker(page, 'リボン（ピンク）');
  await page.click('[data-action=stk-book-close]');
  const before = (await draft(page))[0];
  await page.evaluate(() => {
    const st = document.querySelector('#deco-stage');
    const r = st.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const fire = (type, id, x, y) => st.dispatchEvent(new PointerEvent(type, { pointerId: id, bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: id === 1 }));
    fire('pointerdown', 1, cx - 10, cy); // 1本目：シールの上
    fire('pointerdown', 2, cx + 10, cy);
    fire('pointermove', 1, cx - 30, cy - 10); // ひろげて・かたむける
    fire('pointermove', 2, cx + 30, cy + 10);
    fire('pointerup', 2, cx + 30, cy + 10);
    fire('pointerup', 1, cx - 30, cy - 10);
  });
  const after = (await draft(page))[0];
  expect(after.scale).toBeGreaterThan(before.scale * 1.5);
  expect(after.rot).toBeGreaterThan(5);
  expect(after.x).toBeCloseTo(before.x, 3);
});

test('ひょうしのシールは、保存すると たなのタイルに同じ位置で見える。再読み込みしても残り、「やめる」では残らない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await addSticker(page, 'おうかん（きいろ）');
  await page.click('[data-action=stk-book-close]');
  const c = await at(page, 0.5, 0.5);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x - 30, c.y - 40, { steps: 5 });
  await page.mouse.up();
  const want = (await draft(page))[0];
  const prevStyle = await page.locator('#deco-preview .cover .stk').evaluate((e) => e.style.cssText);
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=easy-back]');

  const tile = page.locator('#easy-shelves .etile:not(.eadd) .cover .stk');
  await expect(tile).toHaveCount(1);
  expect(await tile.evaluate((e) => e.style.cssText)).toBe(prevStyle); // 同じ位置・大きさ（割合）

  await page.reload();
  await expect(tile).toHaveCount(1);
  expect(await tile.evaluate((e) => e.style.cssText)).toBe(prevStyle);
  const saved = await page.evaluate(() => state.folders[0].stickers);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ kind: 'crown-yellow', where: 'cover', scale: 1 });
  expect(saved[0].x).toBeCloseTo(want.x, 2);
  expect(saved[0].y).toBeCloseTo(want.y, 2);

  // 「やめる」では、はった分は残らない
  await page.click('.etile:not(.eadd)');
  await openDeco(page);
  await expect(page.locator('#deco-preview .cover .stk')).toHaveCount(1); // 保存したものが見える
  await addSticker(page, 'ハート（あお）');
  await page.click('[data-action=stk-book-close]');
  await expect(page.locator('#deco-preview .cover .stk')).toHaveCount(2);
  await page.click('#modal .decobar [data-action=close]');
  await page.click('[data-action=easy-back]');
  await expect(tile).toHaveCount(1);

  // くわしいモードの表紙にも同じシールが見える
  await page.click('[data-tab=settings]');
  await page.click('[data-action=mode-toggle]');
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder:not(.add) .cover .stk')).toHaveCount(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('たなの中の背景にも はれる。シールの上でも カードを おせて、カードの うしろに ある', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await addCard(page, '#3a3');
  await openDeco(page);
  await page.click('[data-action=deco-where][data-v=inside]');
  await expect(page.locator('#deco-inside')).toBeVisible();
  await expect(page.locator('#deco-cover-pane')).toBeHidden();
  await addSticker(page, 'にじ（ピンク）');
  await page.click('[data-action=stk-book-close]');
  await expect(page.locator('#deco-inside .stk')).toHaveCount(1);
  expect((await draft(page))[0].where).toBe('inside');
  // ひょうしには出ない
  await page.click('[data-action=deco-where][data-v=cover]');
  await expect(page.locator('#deco-preview .cover .stk')).toHaveCount(0);
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();

  const bg = page.locator('#shelf-bg .stks[data-where=inside] .stk');
  await expect(bg).toHaveCount(1);
  // シールを、1まい目のカードの上に かさねる（保存の形のまま、位置だけ変える）
  const pos = await page.evaluate(() => {
    const layer = document.querySelector('#shelf-bg .stks').getBoundingClientRect();
    const card = document.querySelector('.ecard .eph').getBoundingClientRect();
    return { x: (card.left + card.width / 2 - layer.left) / layer.width, y: (card.top + card.height / 2 - layer.top) / layer.height };
  });
  await page.evaluate(async (pos) => {
    const f = state.folders[0];
    await Store.saveFolder({ ...f, stickers: f.stickers.map((s) => ({ ...s, x: pos.x, y: pos.y, scale: 2 })) });
  }, pos);
  await page.reload();
  await page.click('.etile:not(.eadd)');
  await expect(bg).toHaveCount(1);
  const probe = await page.evaluate(() => {
    const s = document.querySelector('#shelf-bg .stk').getBoundingClientRect();
    const card = document.querySelector('.ecard .eph').getBoundingClientRect();
    const cx = card.left + card.width / 2, cy = card.top + card.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return { overlap: cx > s.left && cx < s.right && cy > s.top && cy < s.bottom, onCard: !!top.closest('.ecard'), inLayer: !!top.closest('.stks') };
  });
  expect(probe).toEqual({ overlap: true, onCard: true, inLayer: false });
  // 本当に おして、カードが ひらく
  const card = await page.locator('.ecard .eph').boundingBox();
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
  await expect(page.locator('#modal')).toBeVisible();
  await expect(page.locator('#modal')).toContainText('まい');
  await page.click('#modal [data-action=close]');
  // シールは タイルの表紙には出ない
  await page.click('[data-action=easy-back]');
  await expect(page.locator('#easy-shelves .etile:not(.eadd) .cover .stk')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('1つのたなに 50まいまで。51まい目は はれない', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  await openDeco(page);
  await page.click('#stk-open');
  const btn = page.locator('[aria-label="シール：ドット（ピンク）"]');
  for (let i = 0; i < 50; i++) await btn.click();
  expect(await draft(page)).toHaveLength(50);
  await btn.click();
  expect(await draft(page)).toHaveLength(50);
  await expect(page.locator('#toast')).toContainText('50まい');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  expect(await page.evaluate(() => state.folders[0].stickers.length)).toBe(50);
  // たなの中にも、たなの外の 合計で 50まい
  await page.reload();
  await page.click('.etile:not(.eadd)');
  await openDeco(page);
  await page.click('[data-action=deco-where][data-v=inside]');
  await page.click('#stk-open');
  await page.click('[aria-label="シール：ほし（あお）"]');
  expect(await draft(page)).toHaveLength(50);
});

test('古いデータ（stickers なし）は空として読める。バックアップに入り、共有ファイルには入らない。知らない種類は捨てる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞら');
  // 古い形に戻す（stickers の項目を消す）
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const db = req.result;
      const t = db.transaction('folders', 'readwrite');
      const st = t.objectStore('folders');
      const g = st.getAll();
      g.onsuccess = () => { for (const f of g.result) { delete f.stickers; st.put(f); } };
      t.oncomplete = () => { db.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
  }));
  await page.reload();
  expect(await page.evaluate(() => state.folders.map((f) => f.stickers))).toEqual([[]]);
  await expect(page.locator('#easy-shelves .etile:not(.eadd) .stk')).toHaveCount(0);

  // 1まい はって、バックアップに入る
  await page.click('.etile:not(.eadd)');
  await openDeco(page);
  await addSticker(page, 'ふきだし（あお）');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  const out = await page.evaluate(async () => {
    const b = await Store.exportData();
    const share = await Store.exportShare(state.sets[0].id);
    return { stickers: b.folders[0].stickers, share: JSON.stringify(share) };
  });
  expect(out.stickers).toHaveLength(1);
  expect(out.stickers[0]).toMatchObject({ kind: 'bubble-blue', where: 'cover' });
  expect(out.share).not.toContain('sticker');
  expect(out.share).not.toContain('bubble');

  // 復元：知らない種類・場所が分からないものは捨て、数と大きさを整える
  const parsed = await page.evaluate(() => {
    const ok = { id: 'a', kind: 'star-pink', x: 0.2, y: 0.3, scale: 1.5, rot: 30, z: 2, where: 'inside' };
    const many = Array.from({ length: 60 }, (_, i) => ({ id: 'm' + i, kind: 'heart-blue', x: 0.5, y: 0.5, scale: 1, rot: 0, z: i, where: 'cover' }));
    return Store.parseBackup({
      app: 'card-closet', version: 3, catalogs: [], cards: [], owned: [], assets: [],
      folders: [
        { id: 'f1', name: 'あ', stickers: [ok, { ...ok, id: 'b', kind: 'dragon-pink' }, { ...ok, id: 'c', kind: 'star-red' }, { ...ok, id: 'd', where: 'sky' }, null, 'x', { ...ok, id: 'e', x: 9, y: -3, scale: 99, rot: -90 }] },
        { id: 'f2', name: 'い', stickers: many },
        { id: 'f3', name: 'う', stickers: 'こわれている' },
        { id: 'f4', name: 'え' },
      ],
    }).folders.map((f) => f.stickers);
  });
  expect(parsed[0]).toHaveLength(2);
  expect(parsed[0][0]).toMatchObject({ id: 'a', kind: 'star-pink', x: 0.2, y: 0.3, scale: 1.5, rot: 30, z: 2, where: 'inside' });
  expect(parsed[0][1]).toMatchObject({ id: 'e', x: 1, y: 0, scale: 4, rot: 270 });
  expect(parsed[1]).toHaveLength(50);
  expect(parsed[2]).toEqual([]);
  expect(parsed[3]).toEqual([]);

  // 本当に 復元して、画面に出る
  await page.evaluate(async () => {
    const b = Store.parseBackup(await Store.exportData());
    await Store.replaceAll(b);
  });
  await page.reload();
  await expect(page.locator('#easy-shelves .etile:not(.eadd) .cover .stk')).toHaveCount(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：シールを はった かざる画面・タイル・たなの中で 横スクロールが出ない`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await makeShelf(page, 'ほしぞら');
    await addCard(page, '#38c');
    await openDeco(page);
    await addSticker(page, 'つき（きいろ）');
    await addSticker(page, 'きらきら（ピンク）');
    await page.click('[data-action=stk-book-close]');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.locator('.decosheet').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    // 文字とボタンの色がちがう（ダークでも読める）
    const [fg, bgc] = await page.locator('#stk-front').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
    expect(fg).not.toBe(bgc);
    expect(await inView(page, '[data-action=deco-save]')).toBe(true);
    await page.click('[data-action=deco-where][data-v=inside]');
    await addSticker(page, 'くも（あお）');
    await page.click('[data-action=stk-book-close]');
    await page.screenshot({ path: `test-results/stickers-${scheme}.png` });
    await page.click('[data-action=deco-save]');
    await expect(page.locator('#shelf-bg .stk')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.click('[data-action=easy-back]');
    await expect(page.locator('#easy-shelves .etile:not(.eadd) .cover .stk')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
