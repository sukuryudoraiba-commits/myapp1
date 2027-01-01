// 表紙・アイコンの画像の位置と大きさを決める（js/crop.js）。画像はすべてその場で作る
const { test, expect } = require('./base');
const { watch } = require('./helpers');

// 左半分が赤・右半分が青・左上のすみが緑の、横長の画像（400×200）
async function wide(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 200; const x = c.getContext('2d');
    x.fillStyle = '#e00000'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#0000e0'; x.fillRect(200, 0, 200, 200);
    x.fillStyle = '#00c000'; x.fillRect(0, 0, 40, 40);
    return c.toDataURL().split(',')[1];
  });
  return { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
async function openEdit(page) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.evaluate(async () => { await saveBinderForTest(); async function saveBinderForTest() { const f = await Store.saveFolder({ id: 'f1', name: 'ほしぞら', icon: { type: 'none', value: '' }, cover: { type: 'color', value: Store.FOLDER_COLORS[0] }, createdAt: 1, order: 0, pocketsPerPage: 9, catalogIds: [] }); state.folders.push(f); render(); } });
  await page.click('.shelf .binder:not(.add) .open');
  await page.click('[data-action=edit-folder]');
}
const pick = async (page, kind) => { await page.setInputFiles(`input[data-action=${kind}-image]`, await wide(page)); await expect(page.locator('#cutter')).toBeVisible(); };
const save = async (page) => { await page.click('#modal .actions button.primary'); await expect(page.locator('#modal')).toBeHidden(); };
const ok = async (page) => { await page.click('[data-cut=ok]'); await expect(page.locator('#cutter')).toHaveCount(0); };
// 切り取り画面・保存した画像の、ある点（割合）の色の名前
const name = ([r, g, b]) => (r > 150 && g < 90 && b < 90 ? '赤' : b > 150 && r < 90 && g < 90 ? '青' : g > 130 && r < 100 && b < 100 ? '緑' : 'ほか');
const onCut = async (page, x, y) => name(await page.evaluate(([x, y]) => { const c = document.querySelector('#cut-cv'); return [...c.getContext('2d').getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data]; }, [x, y]));
const onSaved = async (page, kind, x, y) => name(await page.evaluate(async ([kind, x, y]) => {
  const b = await createImageBitmap(assetBlobs.get(state.folders[0][kind].value));
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0);
  return [...g.getImageData(Math.round(c.width * x), Math.round(c.height * y), 1, 1).data];
}, [kind, x, y]));
const look = (page, kind) => page.evaluate((k) => state.folders[0][k], kind);
async function drag(page, dx, dy) {
  const b = await page.locator('#cut-cv').boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 5 }); await page.mouse.up();
}

test('表紙：指で動かすと見える場所が変わり、見えたとおりに保存される。再読み込みしても残る', async ({ page }) => {
  const w = watch(page);
  await openEdit(page);
  await pick(page, 'cover');
  expect([await onCut(page, 0.2, 0.5), await onCut(page, 0.8, 0.5)]).toEqual(['赤', '青']); // はじめはまん中
  await drag(page, 400, 0); // 右へいっぱいに動かす → 左はしが見える
  expect([await onCut(page, 0.05, 0.05), await onCut(page, 0.9, 0.5)]).toEqual(['緑', '赤']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const s of ['ok', 'no', 'fit', 'fill']) expect((await page.locator(`[data-cut=${s}]`).boundingBox()).height).toBeGreaterThanOrEqual(48);
  await expect(page.locator('[data-cut=ok]')).toBeInViewport({ ratio: 1 });
  await ok(page);
  await expect(page.locator('#modal')).toBeVisible(); // 編集の画面はそのまま
  await expect(page.locator('#modal input[name=name]')).toHaveValue('ほしぞら');
  await save(page);
  await page.reload();
  expect([await onSaved(page, 'cover', 0.05, 0.05), await onSaved(page, 'cover', 0.9, 0.5)]).toEqual(['緑', '赤']);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test('アイコン：スライダーで大きく、「全体を入れる」で小さくできる。枠は丸い', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'icon');
  await expect(page.locator('#cut-cv')).toHaveCSS('border-radius', '50%');
  await page.click('[data-cut=fit]'); // 横長の全体が入る：左はしと右はしが両方見える
  expect([await onCut(page, 0.03, 0.5), await onCut(page, 0.97, 0.5)]).toEqual(['赤', '青']);
  expect(await onCut(page, 0.02, 0.27)).toBe('緑');
  const z = page.locator('#cut-zoom');
  await z.fill(await z.getAttribute('max')); // いちばん大きく
  await drag(page, 60, 0);
  expect([await onCut(page, 0.1, 0.5), await onCut(page, 0.6, 0.5)]).toEqual(['赤', '赤']);
  await ok(page);
  await expect(page.locator('#folder-preview .icimg')).toHaveCount(1);
  await save(page);
  expect((await look(page, 'icon')).crop.z).toBeCloseTo(5, 1);
  expect([await onSaved(page, 'icon', 0.1, 0.5), await onSaved(page, 'icon', 0.6, 0.5)]).toEqual(['赤', '赤']);
});

test('2本の指で広げると大きくなる', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'cover');
  const b = await page.locator('#cut-cv').boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type, d) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: d ? [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }] : [] });
  await send('touchStart', 30);
  for (const d of [40, 50, 60]) await send('touchMove', d);
  await send('touchEnd');
  await ok(page);
  const at = await page.evaluate(() => folderDraft.cover.crop);
  expect(at.z).toBeGreaterThan(1.8); expect(at.z).toBeLessThan(2.2);
  expect(Math.abs(at.x)).toBeLessThan(0.05);
});

test('あとから直せる：前の位置から始まり、切り取った外側ももどせる。使わない画像は残らない', async ({ page }) => {
  await openEdit(page);
  await expect(page.locator('#cover-adjust')).toBeHidden();
  await pick(page, 'cover');
  await drag(page, 400, 0);
  await ok(page); await save(page);
  for (let i = 0; i < 2; i++) {
    await page.click('[data-action=edit-folder]');
    await page.click('#cover-adjust');
    await expect(page.locator('#cutter')).toBeVisible();
    if (i === 0) expect(await onCut(page, 0.05, 0.05)).toBe('緑'); // 前の位置
    await drag(page, -600, 0); // 今度は右はし（前は切り取られていた青）
    await ok(page); await save(page);
  }
  expect(await onSaved(page, 'cover', 0.5, 0.5)).toBe('青');
  expect(await page.evaluate(async () => (await Store.loadAssets()).length)).toBe(2); // 切り取った画像と、元の画像だけ
});

test('やめる・スマホの「戻る」では、何も変わらず編集の画面にもどる', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'cover');
  await page.click('[data-cut=no]');
  await expect(page.locator('#cutter')).toHaveCount(0);
  await expect(page.locator('#cover-adjust')).toBeHidden();
  await pick(page, 'cover');
  await page.goBack();
  await expect(page.locator('#cutter')).toHaveCount(0);
  await expect(page.locator('#modal')).toBeVisible();
  expect(await page.evaluate(() => folderDraft.cover.type)).toBe('color');
});

test('前の版で入れた画像（元の画像の記録なし）もそのまま出て、位置・大きさを直せる', async ({ page }) => {
  await openEdit(page);
  await page.click('#modal [data-action=close]');
  const img = await wide(page);
  await page.evaluate(async (b64) => {
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' });
    await Store.saveFolder({ ...state.folders[0], cover: { type: 'image', value: 'old1' } }, [{ id: 'old1', kind: 'cover', blob }]);
  }, img.buffer.toString('base64'));
  await page.reload();
  expect(await look(page, 'cover')).toEqual({ type: 'image', value: 'old1' });
  await page.click('.shelf .binder:not(.add) .open');
  await expect(page.locator('.binderview.hasimg')).toBeVisible();
  await page.click('[data-action=edit-folder]');
  await page.click('#cover-adjust');
  await drag(page, 400, 0);
  await ok(page); await save(page);
  expect((await look(page, 'cover')).src).toBe('old1');
  expect(await onSaved(page, 'cover', 0.05, 0.05)).toBe('緑');
});

test('バックアップに元の画像と位置が入り、もどしたあとも直せる', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'cover'); await drag(page, 400, 0); await ok(page); await save(page);
  const before = await look(page, 'cover');
  const parsed = await page.evaluate(async () => { const d = JSON.parse(JSON.stringify(await Store.exportData())); return { n: d.assets.length, cover: d.folders[0].cover }; });
  expect(parsed).toEqual({ n: 2, cover: before });
});

test('かんたんモードのデコでも、表紙の位置・大きさを決められ、直せる', async ({ page }) => {
  await openEdit(page);
  await page.click('#modal [data-action=close]');
  await page.evaluate(() => decoForm('f1'));
  await expect(page.locator('#deco-adjust')).toBeHidden();
  await page.setInputFiles('input[data-action=deco-photo]', await wide(page)); // 位置と大きさを決める
  await drag(page, 400, 0);
  await ok(page);
  await page.click('#deco-adjust');
  await expect(page.locator('#cutter')).toBeVisible();
  expect(await onCut(page, 0.05, 0.05)).toBe('緑');
  await page.click('[data-cut=fill]');
  await ok(page);
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
  expect([await onSaved(page, 'cover', 0.2, 0.5), await onSaved(page, 'cover', 0.8, 0.5)]).toEqual(['赤', '青']);
});

test('角度：スライダー・1度ずつ・90度ずつで 360度回せる。回してもすき間ができず、再読み込みのあとも続きから直せる', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'cover');
  const deg = page.locator('#cut-deg');
  await expect(deg).toHaveText('0°');
  for (const d of ['90°', '180°', '-90°', '0°']) { await page.click('[data-cut=r90]'); await expect(deg).toHaveText(d); }
  await page.click('[data-cut=r90]'); await page.click('[data-cut=r90]'); // さかさま：左右が入れかわる
  expect([await onCut(page, 0.2, 0.5), await onCut(page, 0.8, 0.5)]).toEqual(['青', '赤']);
  await page.locator('#cut-rot').fill('45');
  await expect(deg).toHaveText('45°');
  for (const [x, y] of [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.98, 0.98]]) expect(['赤', '青', '緑']).toContain(await onCut(page, x, y)); // 四すみにも絵がある
  await page.click('[data-cut=r1]'); await expect(deg).toHaveText('46°');
  await page.click('[data-cut=r-1]'); await page.click('[data-cut=r-1]'); await expect(deg).toHaveText('44°');
  await page.locator('#cut-rot').fill('91'); // まっすぐの近くでは、ぴたりと止まる
  await expect(deg).toHaveText('90°');
  expect([await onCut(page, 0.5, 0.2), await onCut(page, 0.5, 0.8)]).toEqual(['赤', '青']);
  await ok(page); await save(page);
  await page.reload();
  expect((await look(page, 'cover')).crop.r).toBe(90);
  expect([await onSaved(page, 'cover', 0.5, 0.2), await onSaved(page, 'cover', 0.5, 0.8)]).toEqual(['赤', '青']);
  await page.click('.shelf .binder:not(.add) .open');
  await page.click('[data-action=edit-folder]');
  await page.click('#cover-adjust');
  await expect(deg).toHaveText('90°');
});

test('2本の指でひねると回る。アイコンも回せる', async ({ page }) => {
  await openEdit(page);
  await pick(page, 'icon');
  const b = await page.locator('#cut-cv').boundingBox();
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type, deg) => { const t = (deg ?? 0) * Math.PI / 180, x = 60 * Math.cos(t), y = 60 * Math.sin(t); return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: deg === undefined ? [] : [{ x: cx - x, y: cy - y, id: 1 }, { x: cx + x, y: cy + y, id: 2 }] }); };
  await send('touchStart', 0);
  for (let d = 10; d <= 60; d += 10) await send('touchMove', d);
  await send('touchEnd');
  await ok(page);
  const at = await page.evaluate(() => folderDraft.icon.crop);
  expect(at.r).toBeGreaterThan(50); expect(at.r).toBeLessThan(62);
});

test('カードの写真も、表紙と同じ画面で、あとから直せる（枚数や名前は変わらない）', async ({ page }) => {
  await openEdit(page);
  await page.click('#modal [data-action=close]');
  await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 372; cv.height = 520; const x = cv.getContext('2d');
    x.fillStyle = '#e00000'; x.fillRect(0, 0, 372, 260); x.fillStyle = '#0000e0'; x.fillRect(0, 260, 372, 260);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
    await saveCard({ id: 'a', setId: '', no: 'QX-001', name: 'ほしのドレス', rarity: 'SR', brand: '', category: '', qty: 2, wish: false, trade: false, memo: '', photo: null, createdAt: 1 }, { id: 'ph1', blob }, null, { reason: 'x' });
    render(); cardDetail('a');
  });
  await page.click('#card-more > summary');
  await page.click('[data-action=photo-adjust]');
  await expect(page.locator('#cut-title')).toContainText('カードの写真');
  expect([await onCut(page, 0.5, 0.2), await onCut(page, 0.5, 0.8)]).toEqual(['赤', '青']);
  await page.click('[data-cut=r90]'); await page.click('[data-cut=r90]');
  await ok(page);
  await expect(page.locator('#toast')).toHaveText('写真を直しました');
  const r = await page.evaluate(async () => {
    const c = cardById('a'), b = await createImageBitmap(assetBlobs.get(c.photo)), cv = document.createElement('canvas'); cv.width = b.width; cv.height = b.height; const g = cv.getContext('2d'); g.drawImage(b, 0, 0);
    return { qty: c.qty, name: c.name, photo: c.photo, w: b.width, h: b.height, top: [...g.getImageData(186, 100, 1, 1).data], n: (await Store.loadAssets()).length };
  });
  expect(r).toMatchObject({ qty: 2, name: 'ほしのドレス', w: 372, h: 520, n: 1 });
  expect(r.photo).not.toBe('ph1');
  expect(name(r.top)).toBe('青');
});
