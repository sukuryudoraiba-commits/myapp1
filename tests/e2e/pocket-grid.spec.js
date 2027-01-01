// Issue #96：棚の中をカードフォルダのマスにする（番号順（自動）／自由に配置・4／9マス）。名前はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

const mk = (n, extra = {}) => ({ no: String(n).padStart(3, '0'), name: `ためしカード${n}`, qty: 1, at: 1000 + n, ...extra });

async function newShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

async function putCards(page, cards, reload = true) {
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        const cat = g.result[0].id;
        cards.forEach((c) => {
          const id = 'seed' + c.no;
          t.objectStore('cards').put({ id, catalogId: cat, no: c.no, name: c.name, rarity: '', tags: {}, createdAt: c.at });
          t.objectStore('owned').put({ cardId: id, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: c.at, ...(c.pos != null ? { pos: c.pos } : {}) });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  if (reload) { await page.reload(); await openShelf(page); }
}
const openShelf = async (page) => { await page.locator('.etile:not(.eadd)').first().click(); await expect(page.locator('#shelf-bg')).toBeVisible(); };
// 保存（非同期）が終わって、画面が落ち着いてから読む
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => r()), 150)));
const names = async (page) => { await settle(page); return page.locator('#easy-cards .bpocket').evaluateAll((els) => els.map((e) => e.querySelector('.ecn')?.textContent || (e.classList.contains('miss') ? 'miss:' + e.textContent : ''))); };
const setOrder = (page, v) => page.selectOption('[data-action=shelf-order]', v);

async function dragSlot(page, from, to, { hold = 400 } = {}) {
  await settle(page);
  await page.locator('#easy-cards .bpocket').first().scrollIntoViewIfNeeded();
  const a = await page.locator(`#easy-cards .bpocket[data-slot="${from}"]`).boundingBox();
  const b = await page.locator(`#easy-cards .bpocket[data-slot="${to}"]`).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(hold);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
}

async function openDecoInside(page) {
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  const d = page.locator('#deco-in-more'); // 「さらに細かく」を開く（#112）
  if (!(await d.evaluate((e) => e.open))) await d.locator('summary').click();
}

test('新しい棚は、マス表示・番号順（自動）・9マスで始まる。1 / 1 ページと出る', async ({ page }) => {
  const w = watch(page);
  await newShelf(page);
  expect(await page.evaluate(() => state.folders[0].inside)).toMatchObject({ layout: 'binder', order: 'auto', pocket: 9 });
  await putCards(page, [mk(1), mk(2)]);
  await expect(page.locator('#easy-cards.bpages')).toBeVisible();
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(9);
  await expect(page.locator('#shelf-pageno')).toHaveText('1 / 1 ページ');
  await expect(page.locator('[data-action=shelf-order]')).toHaveValue('auto');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('4マス／9マスを切りかえられ、ページが数えなおされる。再読み込みで残る', async ({ page }) => {
  await newShelf(page);
  await putCards(page, Array.from({ length: 10 }, (_, i) => mk(i + 1)));
  await expect(page.locator('#shelf-pageno')).toHaveText('1 / 2 ページ');

  await openDecoInside(page);
  await page.click('[data-action=deco-in-pocket][data-v="4"]');
  await expect(page.locator('[data-action=deco-in-pocket][data-v="4"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(4);
  const cols = await page.locator('#easy-cards').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(cols).toBe(2);
  await expect(page.locator('#shelf-pageno')).toHaveText('1 / 3 ページ');
  await page.click('[data-action=shelf-page-next]');
  await expect(page.locator('#shelf-pageno')).toHaveText('2 / 3 ページ');
  await expect(page.locator('#easy-cards .ecn')).toHaveText(['ためしカード5', 'ためしカード6', 'ためしカード7', 'ためしカード8']);

  await page.reload();
  await openShelf(page);
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(4);
  expect(await page.evaluate(() => state.folders[0].inside.pocket)).toBe(4);
  // 9マスにもどせる
  await openDecoInside(page);
  await page.click('[data-action=deco-in-pocket][data-v="9"]');
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(9);
});

test('番号順（自動）：追加すると、番号どおりのマスに入る。足りない番号は薄く出る', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(3), mk(5)]);
  expect((await names(page)).slice(0, 4)).toEqual(['ためしカード1', 'ためしカード3', 'ためしカード5', '']);
  // 追加：番号 002 は、1 と 3 のあいだに入る
  await putCards(page, [mk(2, { at: 9999 })]);
  expect((await names(page)).slice(0, 4)).toEqual(['ためしカード1', 'ためしカード2', 'ためしカード3', 'ためしカード5']);

  // 全部の枚数（001〜006）：足りない番号が、空いたマスに番号だけ薄く出る
  await page.click('.ehead .emore');
  await page.click('#shelf-menu [data-action=shelf-goal]');
  await page.fill('#modal input[name=prefix]', '');
  await page.selectOption('#modal select[name=digits]', '3');
  await page.fill('#modal input[name=last]', '6');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  expect((await names(page)).slice(0, 6)).toEqual(['ためしカード1', 'ためしカード2', 'ためしカード3', 'miss:004', 'ためしカード5', 'miss:006']);
  // 自由に配置にすると、足りない番号は出ない（カードは同じマスのまま）
  await setOrder(page, 'free');
  expect((await names(page)).slice(0, 6)).toEqual(['ためしカード1', 'ためしカード2', 'ためしカード3', '', 'ためしカード5', '']);
  await expect(page.locator('.bpocket.miss')).toHaveCount(0);
});

test('自由に配置：番号順から切りかえると場所が固定され、長押しドラッグで移動・入れかえ・となりのページへ。再読み込みで残る', async ({ page }) => {
  const w = watch(page);
  await newShelf(page);
  await putCards(page, [mk(1), mk(2), mk(3)]);
  await setOrder(page, 'free');
  await expect(page.locator('#easy-cards.free')).toBeVisible();
  expect((await names(page)).slice(0, 3)).toEqual(['ためしカード1', 'ためしカード2', 'ためしカード3']);
  expect(await page.evaluate(() => state.folders[0].inside.order)).toBe('free');
  expect(await page.evaluate(() => state.cards.map((c) => c.pos).sort())).toEqual([0, 1, 2]);

  // 空いたマスへ移動（3 → 7番目）。持ち上げているあいだは、置けるマスが光る
  const a = await page.locator('#easy-cards .bpocket[data-slot="2"]').boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await expect(page.locator('#easy-cards.dragging')).toBeVisible();
  await expect(page.locator('.dragghost')).toHaveCount(1);
  expect(await page.locator('.dragghost').evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe('none');
  const b = await page.locator('#easy-cards .bpocket[data-slot="6"]').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await expect(page.locator('#easy-cards .bpocket[data-slot="6"]')).toHaveClass(/drop/);
  await page.mouse.up();
  await expect(page.locator('.dragghost')).toHaveCount(0);
  await expect(page.locator('#modal')).toBeHidden(); // ドラッグのあとに、カードの詳細は開かない
  expect((await names(page))).toEqual(['ためしカード1', 'ためしカード2', '', '', '', '', 'ためしカード3', '', '']);

  // カードのあるマスへ置くと、入れかわる（1 ⇄ 7番目）
  await dragSlot(page, 0, 6);
  expect((await names(page))[0]).toBe('ためしカード3');
  expect((await names(page))[6]).toBe('ためしカード1');

  // ページの端へ運ぶと、となりのページへ移る。いちばん後ろでは、空のページが出る
  const c = await page.locator('#easy-cards .bpocket[data-slot="1"]').boundingBox();
  const g = await page.locator('#easy-cards').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.move(g.x + g.width - 8, c.y + c.height / 2, { steps: 5 });
  await expect(page.locator('#shelf-pageno')).toHaveText('2 / 2 ページ', { timeout: 3000 });
  await page.mouse.move(g.x + g.width / 2, g.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#shelf-pageno')).toHaveText('2 / 2 ページ');
  expect((await names(page)).filter(Boolean)).toEqual(['ためしカード2']);
  expect(await page.evaluate(() => state.cards.find((c) => c.name === 'ためしカード2').pos)).toBeGreaterThanOrEqual(9);

  // 再読み込みで位置が残る
  await page.reload();
  await openShelf(page);
  expect(await page.evaluate(() => Object.fromEntries(state.cards.map((c) => [c.name, c.pos])))).toMatchObject({ 'ためしカード3': 0, 'ためしカード1': 6 });
  await expect(page.locator('[data-action=shelf-order]')).toHaveValue('free');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('指（タッチ）：長押しの前に動くとドラッグにならず、長押しすると持ち上がって移動できる', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2)]);
  await setOrder(page, 'free');
  await settle(page);
  const pt = async (slot) => { const b = await page.locator(`#easy-cards .bpocket[data-slot="${slot}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const fire = (type, p, target) => page.evaluate(([type, p, target]) => {
    const el = target === 'doc' ? document : document.elementFromPoint(p.x, p.y);
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: p.x, clientY: p.y, button: 0 }));
  }, [type, p, target]);
  const a = await pt(0), b = await pt(4);
  // 長押しの前に指が動いた（スクロール・スワイプのつもり）→ 持ち上がらない
  await fire('pointerdown', a, 'el');
  await fire('pointermove', { x: a.x + 30, y: a.y + 30 }, 'doc');
  await page.waitForTimeout(450);
  await expect(page.locator('.dragghost')).toHaveCount(0);
  await fire('pointerup', { x: a.x + 30, y: a.y + 30 }, 'doc');
  // 長押し（300ms）→ 持ち上がる → 動かして離す
  await fire('pointerdown', a, 'el');
  await page.waitForTimeout(450);
  await expect(page.locator('.dragghost')).toHaveCount(1);
  await fire('pointermove', b, 'doc');
  await expect(page.locator('#easy-cards .bpocket[data-slot="4"]')).toHaveClass(/drop/);
  await fire('pointerup', b, 'doc');
  expect((await names(page)).slice(0, 5)).toEqual(['', 'ためしカード2', '', '', 'ためしカード1']);
});

test('自由に配置：新しく追加したカードは、最初の空いたマスに入る', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2), mk(3)]);
  await setOrder(page, 'free');
  await dragSlot(page, 1, 4); // 2番目を5番目へ → 2番目が空く
  expect((await names(page)).slice(0, 5)).toEqual(['ためしカード1', '', 'ためしカード3', '', 'ためしカード2']);
  await putCards(page, [mk(9, { at: 5000 })]); // 追加（001〜 の番号に関係なく）
  expect((await names(page)).slice(0, 5)).toEqual(['ためしカード1', 'ためしカード9', 'ためしカード3', '', 'ためしカード2']);
});

test('「移動」メニュー：前へ・後ろへ・マス番号で、指を使わずに動かせる', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2), mk(3)]);
  await setOrder(page, 'free');
  await page.locator('#easy-cards .ecard', { hasText: 'ためしカード1' }).click();
  await openCardMore(page);
  await page.click('#slot-open');
  await expect(page.locator('#slot-now')).toContainText('1 番のマス');
  await expect(page.locator('#slot-prev')).toBeDisabled();
  await page.click('#slot-next'); // 後ろへ：2番目のカードと入れかわる
  await expect(page.locator('#slot-now')).toContainText('2 番のマス');
  expect((await names(page)).slice(0, 3)).toEqual(['ためしカード2', 'ためしカード1', 'ためしカード3']);
  await page.click('#slot-prev'); // 前へ
  expect((await names(page)).slice(0, 3)).toEqual(['ためしカード1', 'ためしカード2', 'ためしカード3']);
  await page.fill('#modal input[name=slot]', '8');
  await page.click('#slot-go');
  await expect(page.locator('#slot-now')).toContainText('8 番のマス');
  await page.click('#modal [data-action=close]');
  expect((await names(page))[7]).toBe('ためしカード1');
  // 番号順のときは、「移動」は出ない
  page.once('dialog', (d) => d.accept());
  await setOrder(page, 'auto');
  await settle(page);
  await page.locator('#easy-cards .ecard').first().click();
  await expect(page.locator('#slot-open')).toHaveCount(0);
});

test('自由に配置から番号順に戻すときは、確認を出してから並べ直す。やめると変わらない', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2), mk(3)]);
  await setOrder(page, 'free');
  await dragSlot(page, 0, 5);
  expect((await names(page))[5]).toBe('ためしカード1');

  const msgs = [];
  page.once('dialog', (d) => { msgs.push(d.message()); d.dismiss(); });
  await setOrder(page, 'auto');
  await expect(page.locator('[data-action=shelf-order]')).toHaveValue('free'); // やめたので、そのまま
  expect(msgs[0]).toContain('番号順に並べ直します');
  expect((await names(page))[5]).toBe('ためしカード1');

  page.once('dialog', (d) => d.accept());
  await setOrder(page, 'auto');
  await expect(page.locator('[data-action=shelf-order]')).toHaveValue('auto');
  expect((await names(page)).slice(0, 3)).toEqual(['ためしカード2', 'ためしカード3', 'ためしカード1'].sort((a, b) => a.localeCompare(b, 'ja', { numeric: true })));
  expect(await page.evaluate(() => state.cards.every((c) => c.pos == null))).toBe(true);
});

test('古いデータ（inside に order・pocket がない／カードに pos がない）は、番号順・9マス・位置なしに変換される', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2)], false);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['folders'], 'readwrite');
      const s = t.objectStore('folders');
      const g = s.getAll();
      g.onsuccess = () => { for (const f of g.result) s.put({ ...f, inside: { bg: { type: 'none', value: '' }, layout: 'binder', frame: 'none' } }); };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }));
  await page.reload();
  await openShelf(page);
  expect(await page.evaluate(() => state.folders[0].inside)).toEqual({ bg: { type: 'none', value: '' }, layout: 'binder', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 }); // 項目のない古いデータは 50%（#110）
  expect(await page.evaluate(() => state.cards.map((c) => c.pos))).toEqual([null, null]);
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(9);
  // 今ある「ふつう」の棚は、見た目を変えない
  await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['folders'], 'readwrite');
      const s = t.objectStore('folders');
      s.getAll().onsuccess = (e) => { for (const f of e.target.result) { const { inside, ...rest } = f; s.put(rest); } };
      t.oncomplete = () => { d.close(); resolve(); };
    };
  }));
  await page.reload();
  expect(await page.evaluate(() => state.folders[0].inside)).toMatchObject({ layout: 'list', order: 'auto', pocket: 9 });
});

test('バックアップに位置が入り、復元で戻る。共有ファイルには位置は入らない', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2)]);
  await setOrder(page, 'free');
  await dragSlot(page, 1, 5);
  await page.evaluate(() => Store.saveFolder({ ...state.folders[0], inside: { ...state.folders[0].inside, pocket: 4 } }));
  const data = await page.evaluate(() => Store.exportData());
  expect(data.owned.map((o) => o.pos).sort()).toEqual([0, 5]);
  expect(data.folders[0].inside).toMatchObject({ order: 'free', pocket: 4 });
  const share = await page.evaluate(async () => JSON.stringify(await Store.exportShare(state.sets[0].id)));
  expect(share).not.toContain('"pos"');
  expect(share).not.toContain('pocket');

  // いったん消してから、復元する
  await page.evaluate(async (data) => { await Store.wipe(); await Store.replaceAll(Store.parseBackup(JSON.parse(JSON.stringify(data)))); }, data);
  await page.reload();
  await openShelf(page);
  expect(await page.evaluate(() => state.folders[0].inside)).toMatchObject({ order: 'free', pocket: 4 });
  expect(await page.evaluate(() => Object.fromEntries(state.cards.map((c) => [c.name, c.pos])))).toEqual({ 'ためしカード1': 0, 'ためしカード2': 5 });
});

test('360px でも横スクロールが出ない（9・4マス）。ダークモードでも読める', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await newShelf(page);
  await putCards(page, Array.from({ length: 6 }, (_, i) => mk(i + 1)));
  await setOrder(page, 'free');
  const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(await noScroll()).toBe(true);
  await page.evaluate(() => Store.saveFolder({ ...state.folders[0], inside: { ...state.folders[0].inside, pocket: 4 } }).then((f) => { Object.assign(state.folders[0], f); render(); }));
  await expect(page.locator('#easy-cards .bpocket')).toHaveCount(4);
  expect(await noScroll()).toBe(true);
  const col = await page.locator('#easy-cards .ecn').first().evaluate((e) => getComputedStyle(e).color);
  expect(col).not.toBe('rgb(0, 0, 0)');
});

// ---- Issue #101：1ページが1画面に見える・置く先のマスだけ光る・写真のないカードは無地に小さな番号
for (const per of [9, 4]) {
  test(`360×740：${per}マスの1ページとページめくりが1画面に入り、「＋」と重ならない`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await newShelf(page);
    await putCards(page, Array.from({ length: 12 }, (_, i) => mk(i + 1)));
    if (per === 4) await page.evaluate(() => Store.saveFolder({ ...state.folders[0], inside: { ...state.folders[0].inside, pocket: 4 } }).then((f) => { Object.assign(state.folders[0], f); render(); }));
    const pockets = page.locator('#easy-cards .bpocket');
    await expect(pockets).toHaveCount(per);
    await settle(page);
    const tab = await page.locator('.tabbar').boundingBox();
    const tools = await page.locator('#shelf-tools').boundingBox();
    const fab = await page.locator('#fab').boundingBox();
    const pager = await page.locator('#shelf-pager').boundingBox();
    const pagerParts = await page.locator('#shelf-pager > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
    const grid = await page.locator('#easy-cards').boundingBox();
    const boxes = await pockets.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
    for (const b of boxes) {
      expect(b.y).toBeGreaterThanOrEqual(tools.y + tools.height - 1); // ツールの行より下
      expect(b.y + b.h).toBeLessThanOrEqual(tab.y); // 下のタブより上（どのマスも見える）
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(360);
      expect(Math.abs(b.w / b.h - 63 / 88)).toBeLessThan(0.02); // 63:88 を保つ
      const overlap = b.x < fab.x + fab.width && b.x + b.w > fab.x && b.y < fab.y + fab.height && b.y + b.h > fab.y;
      expect(overlap).toBe(false); // 「＋」と重ならない
    }
    // ページめくりの行は、ページのすぐ下。「＋」とも重ならない
    expect(pager.y - (grid.y + grid.height)).toBeLessThan(16);
    expect(pager.y + pager.height).toBeLessThanOrEqual(tab.y);
    for (const p of pagerParts) expect(p.x + p.w <= fab.x || p.x >= fab.x + fab.width || p.y + p.h <= fab.y || p.y >= fab.y + fab.height).toBe(true);
    await expect(page.locator('#shelf-pageno')).toBeVisible();
    // 文字：名前は 11px・番号は 10px
    const fs = await page.locator('#easy-cards .ecn').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(fs).toBe(11);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}

test('ドラッグ中は、置く先（指の下）のマスだけに印がつく。持ち上げたカードのもとのマスには薄い影が残る', async ({ page }) => {
  await newShelf(page);
  await putCards(page, [mk(1), mk(2), mk(3)]);
  await setOrder(page, 'free');
  await settle(page);
  const a = await page.locator('#easy-cards .bpocket[data-slot="0"]').boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await expect(page.locator('#easy-cards.dragging')).toBeVisible();
  const shadows = () => page.locator('#easy-cards .bpocket').evaluateAll((els) => els.map((e) => ({ drop: e.classList.contains('drop'), lifted: e.classList.contains('lifted'), shadow: getComputedStyle(e).boxShadow, bg: getComputedStyle(e).backgroundColor })));
  const b = await page.locator('#easy-cards .bpocket[data-slot="5"]').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await expect(page.locator('#easy-cards .bpocket.drop')).toHaveCount(1);
  const s = await shadows();
  expect(s.filter((x) => x.drop)).toHaveLength(1);
  expect(s[5].drop).toBe(true);
  expect(s[5].shadow).toMatch(/3px/); // 太いふち
  const others = s.filter((x, i) => i !== 5 && !x.lifted);
  expect(others.length).toBe(7);
  expect(new Set(others.map((x) => x.shadow)).size).toBe(1); // ほかのマスは光らない（みな同じ）
  expect(others[0].shadow).not.toBe(s[5].shadow);
  expect(s[0].lifted).toBe(true); // もとのマスに薄い影
  expect(s[0].bg).not.toBe('rgba(0, 0, 0, 0)');
  await expect(page.locator('#easy-cards .bpocket[data-slot="0"] .ecard')).toBeHidden();
  // 別のマスへ動かすと、印も動く（つねに1つだけ）
  const c = await page.locator('#easy-cards .bpocket[data-slot="7"]').boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2, { steps: 5 });
  await expect(page.locator('#easy-cards .bpocket.drop')).toHaveCount(1);
  await expect(page.locator('#easy-cards .bpocket[data-slot="7"]')).toHaveClass(/drop/);
  await page.mouse.up();
});

test('写真のないカードは、薄い色の無地に番号が小さく（左下）。ダークモードでも読める', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await newShelf(page);
  await putCards(page, [mk(1)]);
  const card = page.locator('#easy-cards .ecard.nophoto').first();
  await expect(card).toBeVisible();
  const m = await card.evaluate((e) => {
    const eph = e.querySelector('.eph');
    const cs = getComputedStyle(eph);
    const r = e.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(eph);
    const t = range.getBoundingClientRect();
    return { fs: parseFloat(cs.fontSize), bg: cs.backgroundColor, text: eph.textContent, left: t.left - r.left, bottom: r.bottom - t.bottom, w: r.width, h: r.height };
  });
  expect(m.text).toBe('001');
  expect(m.fs).toBeLessThanOrEqual(10); // 小さい番号（マスいっぱいの大きな文字ではない）
  expect(m.bg).not.toBe('rgba(0, 0, 0, 0)'); // 無地の色がある
  expect(m.left).toBeLessThan(m.w / 3); // 左
  expect(m.bottom).toBeLessThan(m.h / 4); // 下
});
