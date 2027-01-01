// バインダーの見た目：スタンプ・柄・自分の画像（Issue #9）
const fs = require('fs');
const { test, expect } = require('./base');
const { watch, editBinder } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  // createObjectURL / revokeObjectURL の回数を数える（描き直しのたびに増えないことの確認用）
  await page.addInitScript(() => {
    window.__urls = { made: 0, revoked: 0 };
    const c = URL.createObjectURL.bind(URL);
    const r = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { window.__urls.made++; return c(b); };
    URL.revokeObjectURL = (u) => { window.__urls.revoked++; return r(u); };
  });
});

// テスト内で小さな画像（横長 40x20 の PNG）を作る
async function makePng(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 20, 20);
    x.fillStyle = '#36c'; x.fillRect(20, 0, 20, 20);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

// 弾を作るとバインダーができる（Issue #35）。その弾のバインダーの編集画面を開く
let fresh = false;
async function startFolder(page, name) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.locator('#modal button.primary').click();
  await editBinder(page, name);
  fresh = true;
}
// 保存する。startFolder で開いた直後の保存は、棚にもどる
async function save(page) {
  await page.locator('#modal button.primary').click();
  if (fresh) { fresh = false; await page.click('[data-action=close-folder]'); }
}

test('スタンプ：形4・色6・文字1〜2字。文字はエスケープされ、保存して再読み込みしても残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await startFolder(page, 'スタンプ');
  await expect(page.locator('#shape-pane .sw')).toHaveCount(4);
  await expect(page.locator('#stampcolor-pane .sw')).toHaveCount(6);

  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#shape-pane .sw >> nth=2');
  await page.click('#stampcolor-pane .sw >> nth=3');
  await page.fill('input[name=stamptext]', '<b>x');
  await expect(page.locator('input[name=stamptext]')).toHaveValue('<b');
  await expect(page.locator('#folder-preview .stamp b')).toHaveText('<b');
  await expect(page.locator('#folder-preview .stamp b b')).toHaveCount(0);
  await expect(page.locator('#shape-pane .sw >> nth=2')).toHaveClass(/on/);
  await expect(page.locator('#icon-pane .sw.on')).toHaveCount(0);
  await save(page);

  await expect(page.locator('.shelf .binder:not(.add) .stamp b')).toHaveText('<b');
  await page.reload();
  const stamp = page.locator('.shelf .binder:not(.add) .stamp');
  await expect(stamp).toHaveCount(1);
  await expect(stamp.locator('svg')).toHaveAttribute('fill', '#2a7fd4');
  await page.click('.shelf .binder:not(.add) .open');
  await expect(page.locator('.btitle .stamp b')).toHaveText('<b');
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#shape-pane .sw.on')).toHaveAttribute('data-v', 'heart');
  await expect(page.locator('input[name=stamptext]')).toHaveValue('<b');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('表紙の柄：4種とベースの色。バインダーの背景にも使われる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await startFolder(page, 'がら');
  await expect(page.locator('#pattern-pane .sw')).toHaveCount(4);
  await expect(page.locator('#pbase-pane .sw')).toHaveCount(6);

  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  for (let i = 0; i < 4; i++) {
    await page.click(`#pattern-pane .sw >> nth=${i}`);
    await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-image', /gradient/);
    await expect(page.locator(`#pattern-pane .sw >> nth=${i}`)).toHaveClass(/on/);
  }
  await page.click('#pattern-pane .sw >> nth=1'); // ストライプ
  await page.click('#pbase-pane .sw >> nth=2'); // みどり
  await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-color', 'rgb(168, 230, 207)');
  await expect(page.locator('#color-pane .sw.on')).toHaveCount(0);
  await save(page);
  await expect(page.locator('#modal')).toBeHidden();

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .cover')).toHaveCSS('background-image', /repeating-linear-gradient/);
  await page.click('.shelf .binder:not(.add) .open');
  await expect(page.locator('.binderview')).toHaveCSS('background-color', 'rgb(168, 230, 207)');
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#pattern-pane .sw.on')).toHaveAttribute('data-v', 'stripes');
  await expect(page.locator('#pbase-pane .sw.on')).toHaveAttribute('data-v', '#a8e6cf');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('自分の画像：アイコンは正方形に切り抜き、表紙は縮小。Blob で assets に入り、通信は 0 件', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  const png = await makePng(page);
  await startFolder(page, 'じぶんの画像');
  await expect(page.locator('#modal')).toContainText('この端末の中だけで使われ、共有されません');
  await page.locator('input[data-action=icon-image]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect(page.locator('#folder-preview .icimg')).toHaveCount(1);
  await page.locator('input[data-action=cover-image]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png });
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await expect(page.locator('#folder-preview .cover')).toHaveCSS('background-image', /blob:/);
  await save(page);
  await expect(page.locator('.shelf .binder:not(.add) .icimg')).toHaveCount(1);

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .icimg')).toHaveCount(1);
  await expect(page.locator('.shelf .binder:not(.add) .cover')).toHaveCSS('background-image', /blob:/);

  const info = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('assets').objectStore('assets').getAll();
      r.onsuccess = async () => {
        const out = [];
        for (const a of r.result) {
          const bmp = await createImageBitmap(a.blob);
          out.push({ kind: a.kind, isBlob: a.blob instanceof Blob, type: a.blob.type, w: bmp.width, h: bmp.height });
        }
        resolve(out);
      };
    };
  }));
  expect(info).toHaveLength(4); // 切り取った画像と、あとで直すための元の画像が、アイコン・表紙で1枚ずつ
  for (const [kind, w2, h2] of [['icon', 320, 320], ['cover', 720, 960]]) {
    const own = info.filter((a) => a.kind === kind);
    expect(own).toHaveLength(2);
    expect(own).toContainEqual(expect.objectContaining({ isBlob: true, w: w2, h: h2 })); // 枠の形に切り取った画像
    expect(own).toContainEqual(expect.objectContaining({ isBlob: true, w: 40, h: 20 })); // 元の画像
  }

  // 画面を何度描き直しても、画像の URL は増えない
  const before = await page.evaluate(() => window.__urls.made);
  for (const tab of ['cards', 'collection', 'home', 'cards', 'home']) await page.click(`[data-tab=${tab}]`);
  expect(await page.evaluate(() => window.__urls.made)).toBe(before);

  // 編集画面を開いて閉じる → もう一度保存。画像は消えない
  await page.click('.shelf .binder:not(.add) .open');
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#folder-preview .icimg')).toHaveCount(1);
  await save(page);
  await expect(page.locator('.btitle .icimg')).toHaveCount(1);

  // 絵文字に変えて保存すると、使われなくなった画像は消える（URL も revoke される）
  await page.click('[data-action=edit-folder]');
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#icon-pane .sw >> nth=0');
  await page.click('#color-pane .sw >> nth=0');
  await save(page);
  const left = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('assets').objectStore('assets').getAll();
      r.onsuccess = () => resolve(r.result.length);
    };
  }));
  expect(left).toBe(0);
  expect(await page.evaluate(() => window.__urls.revoked)).toBeGreaterThan(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('画像以外のファイル（SVG など）は選べない', async ({ page }) => {
  await page.goto('/');
  await startFolder(page, 'だめ');
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  await page.locator('input[data-action=icon-image]').setInputFiles({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: svg });
  await expect(page.locator('#toast')).toContainText('png・jpeg・webp・gif');
  await expect(page.locator('#folder-preview .icimg')).toHaveCount(0);
});

test('バックアップに自分の画像が入り、復元で戻る。合わない画像は読み込まない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  const png = await makePng(page);
  await startFolder(page, 'バックアップ');
  await page.locator('input[data-action=icon-image]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.locator('input[data-action=cover-image]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png });
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await save(page);

  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.assets).toHaveLength(4); // アイコン・表紙それぞれの、切り取った画像と元の画像
  for (const a of backup.assets) expect(a.data).toMatch(/^data:image\/jpeg;base64,/);

  await page.click('[data-action=wipe]');
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder:not(.add)')).toHaveCount(0);

  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder:not(.add) .icimg')).toHaveCount(1);
  await expect(page.locator('.shelf .binder:not(.add) .cover')).toHaveCSS('background-image', /blob:/);

  // 合わない画像を混ぜたバックアップ：SVG・大きすぎる・種類の偽装・id のない画像は読み込まず、バインダーは既定の見た目に戻る
  const good = backup.assets[0];
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const fake = 'data:image/png;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const big = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(1_600_000)]).toString('base64');
  const bad = {
    ...backup,
    folders: [
      { ...backup.folders[0], id: 'fx', name: '壊れた画像', icon: { type: 'image', value: 'svg1' }, cover: { type: 'image', value: 'big1' } },
      { ...backup.folders[0], id: 'fy', name: '良い画像', icon: { type: 'image', value: good.id }, cover: { type: 'color', value: '#ffb3d1' } },
    ],
    assets: [
      { id: 'svg1', kind: 'icon', data: svg },
      { id: 'fake1', kind: 'icon', data: fake },
      { id: 'big1', kind: 'cover', data: big },
      { id: '', kind: 'icon', data: good.data },
      good,
    ],
  };
  const badFile = test.info().outputPath('bad.json');
  fs.writeFileSync(badFile, JSON.stringify(bad));
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', badFile);
  await expect(page.locator('#toast')).toContainText('読み込めない画像が 4 枚');
  await page.click('[data-tab=home]');
  const broken = page.locator('.shelf .binder', { hasText: '壊れた画像' });
  await expect(broken.locator('.ic')).toHaveText('🎀');
  await expect(broken.locator('.icimg')).toHaveCount(0);
  await expect(page.locator('.shelf .binder', { hasText: '良い画像' }).locator('.icimg')).toHaveCount(1);
  const count = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('assets').objectStore('assets').count();
      r.onsuccess = () => resolve(r.result);
    };
  }));
  expect(count).toBe(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('360px 幅で横スクロールが出ない（編集画面・ダークモード）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await startFolder(page, 'せま');
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#shape-pane .sw >> nth=3');
  await page.fill('input[name=stamptext]', 'あい');
  const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || document.querySelector('#modal .sheet').scrollWidth > document.querySelector('#modal .sheet').clientWidth);
  expect(over).toBe(false);
  await save(page);
  const over2 = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(over2).toBe(false);
});

test('編集画面：「表紙の画像」「アイコンの画像」が主役で、最初から見える。色・マーク・スタンプは「さらに細かく」を開いたときだけ', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const w = watch(page);
  await page.goto('/');
  await startFolder(page, 'がぞう');
  await save(page);
  await page.click('.shelf .binder:not(.add) .open');
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#modal h3')).toHaveText('バインダーを編集');
  for (const t of ['表紙の画像を選ぶ', 'アイコンの画像を選ぶ']) {
    const b = page.locator('#folder-images label.btn.primary', { hasText: t });
    await expect(b).toBeInViewport({ ratio: 1 });
    expect((await b.boundingBox()).width).toBeGreaterThan(250);
  }
  // キーボードが出て画像のボタンが隠れないように、名前の欄には移らない
  await expect(page.locator('#modal input[name=name]')).not.toBeFocused();
  await expect(page.locator('#folder-look-more')).toHaveJSProperty('open', false);
  for (const id of ['#icon-pane', '#shape-pane', '#color-pane', '#grad-pane', '#pattern-pane']) await expect(page.locator(id)).toBeHidden();
  await page.click('#folder-look-more summary');
  for (const id of ['#icon-pane', '#shape-pane', '#color-pane', '#grad-pane', '#pattern-pane']) await expect(page.locator(id)).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
