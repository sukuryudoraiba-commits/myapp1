// Issue #99：自分の画像でアプリのアイコンとマイ棚（ヘッダー画像）を飾る。名前はすべて架空
const fs = require('fs');
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });

async function makeImg(page, color = '#39c', w = 200, h = 120) {
  const b64 = await page.evaluate(([color, w, h]) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    x.fillStyle = '#fc0'; x.fillRect(0, 0, w / 2, h);
    return cv.toDataURL('image/png').split(',')[1];
  }, [color, w, h]);
  return { name: 'mine.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

const openSettings = async (page) => { await page.click('[data-tab=settings]'); await expect(page.locator('#look-box')).toBeVisible(); };
const links = (page) => page.evaluate(() => ({
  icon: document.querySelector('link[rel=icon]').href,
  apple: document.querySelector('link[rel=apple-touch-icon]').href,
  bar: document.querySelector('#app-ic').src,
}));

async function pickIcon(page) {
  await page.setInputFiles('#look-box input[data-action=look-icon]', await makeImg(page));
  await expect(page.locator('#crop-cv')).toBeVisible();
  await page.click('#crop-ok');
  await expect(page.locator('#modal')).toBeHidden();
}

test('アイコン：選ぶ・切り抜く・上のバーとタブとホーム画面用に出て、再読み込みで残り、最初に戻せる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await openSettings(page);
  const note = await page.locator('#look-icon-note').innerText();
  expect(note).toContain('iPhone：ホーム画面のアイコンを消して、もう一度追加すると変わります');
  expect(note).toContain('Android：アプリの中のアイコンだけ変わります');
  await page.click('#look-icon-more summary'); // 「さらに細かく」（#112）
  await expect(page.locator('[data-action=look-icon-reset]')).toBeDisabled();

  // 切り抜き：ドラッグと拡大ができる
  await page.setInputFiles('#look-box input[data-action=look-icon]', await makeImg(page));
  const cv = page.locator('#crop-cv');
  await expect(cv).toBeVisible();
  const box = await cv.boundingBox();
  expect(Math.abs(box.width - box.height)).toBeLessThan(2); // 正方形
  const px = () => cv.evaluate((c) => Array.from(c.getContext('2d').getImageData(290, 150, 1, 1).data).join());
  const before = await px();
  await page.locator('#crop-zoom').fill('2');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 250, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(await px()).not.toBe(before); // 位置が動いて、見える部分が変わった
  await page.click('#crop-ok');
  await expect(page.locator('#modal')).toBeHidden();

  const l = await links(page);
  expect(l.icon).toMatch(/^blob:/);
  expect(l.bar).toMatch(/^blob:/);
  expect(l.apple).toMatch(/^data:image\/png;base64,/);
  await expect(page.locator('#look-icon-prev')).toHaveAttribute('src', /^blob:/);

  // 保存された大きさ：512px と 180px の PNG
  const sizes = await page.evaluate(async () => {
    const as = (await Store.loadAssets()).filter((a) => a.kind === 'appicon');
    return Promise.all(as.map(async (a) => { const b = await createImageBitmap(a.blob); return [a.blob.type, b.width, b.height]; }));
  });
  expect(sizes.sort((a, b) => a[1] - b[1])).toEqual([['image/png', 180, 180], ['image/png', 512, 512]]);

  await page.reload();
  await page.waitForSelector('html[data-ready]');
  const r = await links(page);
  expect(r.icon).toMatch(/^blob:/);
  await expect.poll(async () => (await links(page)).apple).toMatch(/^data:image\/png/);

  await openSettings(page);
  await page.click('#look-icon-more summary');
  await page.click('[data-action=look-icon-reset]');
  await expect(page.locator('[data-action=look-icon-reset]')).toBeDisabled();
  const o = await links(page);
  expect(o.icon).toContain('icons/icon.svg');
  expect(o.bar).toContain('icons/icon.svg');
  expect(o.apple).toContain('icons/icon-180.png');
  expect(await page.evaluate(async () => (await Store.loadAssets()).filter((a) => a.kind === 'appicon').length)).toBe(0); // 使わない画像は消える
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('ヘッダー画像：マイ棚の上に出て、はずせる。再読み込みで残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('#look-header')).toHaveCount(0);
  await openSettings(page);
  await page.setInputFiles('#look-box input[data-action=look-header]', await makeImg(page, '#c36', 400, 300));
  const cv = page.locator('#crop-cv');
  const b = await cv.boundingBox();
  expect(b.width / b.height).toBeGreaterThan(2.8); // 横長（3:1）
  await page.click('#crop-ok');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#look-header-prev')).toBeVisible();

  await page.click('[data-tab=home]');
  const hd = page.locator('#look-header');
  await expect(hd).toBeVisible();
  const hb = await hd.boundingBox();
  expect(hb.height).toBeGreaterThanOrEqual(100);
  expect(hb.height).toBeLessThanOrEqual(130);
  await expect(hd.locator('.etitle')).toHaveText('マイ棚');
  expect(await hd.evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('blob:');

  await page.reload();
  await page.waitForSelector('html[data-ready]');
  await expect(page.locator('#look-header')).toBeVisible();

  await openSettings(page);
  await page.click('#look-header-more summary');
  await page.click('[data-action=look-header-clear]');
  await page.click('[data-tab=home]');
  await expect(page.locator('#look-header')).toHaveCount(0);
  await expect(page.locator('.etitle')).toHaveText('マイ棚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バックアップに入って復元でき、共有ファイルには入らない', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await pickIcon(page);
  await page.setInputFiles('#look-box input[data-action=look-header]', await makeImg(page));
  await page.click('#crop-ok');
  await expect(page.locator('#modal')).toBeHidden();

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#easy-backup [data-action=export]')]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  expect(backup.look.icon512 && backup.look.icon180 && backup.look.header).toBeTruthy();
  const kinds = backup.assets.map((a) => a.kind).sort();
  expect(kinds).toEqual(['appicon', 'appicon', 'header']);

  // 共有ファイルには入らない
  const share = await page.evaluate(async () => {
    const s = await Store.saveSet({ name: 'テスト' });
    return JSON.stringify(await Store.exportShare(s.id));
  });
  expect(share).toContain('テスト'); // 共有ファイルは作れている
  expect(share).not.toContain('data:image');
  expect(share).not.toContain('icon512');
  expect(share).not.toContain('header');

  // 全部消してから復元
  await page.evaluate(() => Store.wipe());
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  expect((await links(page)).icon).toContain('icons/icon.svg');
  await openSettings(page);
  await page.setInputFiles('#easy-backup input[data-action=import]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.waitForFunction(() => document.querySelector('link[rel=icon]').href.startsWith('blob:'), null, { timeout: 5000 }).catch(() => {});
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  expect((await links(page)).icon).toMatch(/^blob:/);
  await page.click('[data-tab=home]');
  await expect(page.locator('#look-header')).toBeVisible();
});

test('棚のタイル：表紙の写真があるときは写真がタイルいっぱいに出る', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞら');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('[data-action=easy-back]');
  const tile = page.locator('#easy-shelves .etile:not(.eadd) .cover');
  await expect(tile).not.toHaveClass(/photo/);
  await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 60; cv.height = 80;
    cv.getContext('2d').fillRect(0, 0, 60, 80);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const f = state.folders[0];
    await Store.saveFolder({ ...f, cover: { type: 'image', value: 'imgx' } }, [{ id: 'imgx', kind: 'cover', blob }]);
    state.folders[0] = { ...f, cover: { type: 'image', value: 'imgx' } };
    syncAssets(await Store.loadAssets());
    render();
  });
  await expect(tile).toHaveClass(/photo/);
  const box = await tile.boundingBox(); // 切り取りの画面で決めた形（3:4）のまま、切れずに出る
  expect(box.width / box.height).toBeCloseTo(3 / 4, 2);
  await expect(tile).toHaveCSS('background-size', 'cover');
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：横スクロールが出ない・切り抜きの画面が収まる・外部通信なし`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 700 });
    await page.goto('/');
    await openSettings(page);
    await pickIcon(page);
    await page.setInputFiles('#look-box input[data-action=look-header]', await makeImg(page));
    await expect(page.locator('#crop-ok')).toBeVisible();
    const noScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await noScroll()).toBe(true);
    const cb = await page.locator('#crop-cv').boundingBox();
    expect(cb.x).toBeGreaterThanOrEqual(0);
    expect(cb.x + cb.width).toBeLessThanOrEqual(360);
    await page.click('#crop-ok');
    await expect(page.locator('#modal')).toBeHidden();
    expect(await noScroll()).toBe(true);
    await page.click('[data-tab=home]');
    await expect(page.locator('#look-header .etitle')).toBeVisible();
    expect(await page.locator('#look-header .etitle').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
    expect(await noScroll()).toBe(true);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
