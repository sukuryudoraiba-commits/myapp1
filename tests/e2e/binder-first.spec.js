// 棚＝弾ごとのバインダー、写真を入れたら持っているカード（Issue #35）。名前・記号はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makePng(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 40, 20);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

// 番号ルール（QX-01〜QX-count）つきの弾を作る。入口は引数で選べる（上のボタン／棚の「＋ 新しい弾」）
async function newSetWithRule(page, name, count, entry = 'top') {
  if (entry === 'top') await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  else await page.locator('.shelf .binder.add').click();
  await page.fill('input[name=name]', name);
  await page.fill('[data-rule=prefix]', 'QX');
  await page.selectOption('[data-rule=digits]', '2');
  await page.fill('[data-rule=from]', '1');
  await page.fill('[data-rule=to]', String(count));
  await page.click('#rule-add');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

const dumpFolders = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction('folders').objectStore('folders').getAll();
    r.onsuccess = () => { resolve(r.result); req.result.close(); };
  };
}));

test('弾を保存すると同じ名前のバインダーが棚にでき、開くと空きポケットが並ぶ。棚の「＋ 新しい弾」も同じ画面', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('＋ 新しいシーズン');

  await newSetWithRule(page, 'ほしぞら弾', 4);
  await expect(page.locator('#toast')).toContainText('空きポケット');
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ほしぞら弾']);

  // 棚の「＋ 新しい弾」：弾の名前・番号ルール・取り込みへの入口が同じ画面にある
  await page.locator('.shelf .binder.add').click();
  await expect(page.locator('#modal h3')).toHaveText('シーズンを追加');
  await expect(page.locator('#modal input[name=name]')).toBeVisible();
  await expect(page.locator('#modal [data-rule=prefix]')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await newSetWithRule(page, 'つきあかり弾', 3, 'shelf');
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ほしぞら弾', 'つきあかり弾']);

  // 表紙の色は順番に変わる
  const colors = await page.locator('.shelf .binder:not(.add) .cover').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(new Set(colors).size).toBe(2);

  // 開くと、番号順の空きポケットが入っている
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await expect(page.locator('.pocket.empty .pno')).toHaveText(['QX-01', 'QX-02', 'QX-03', 'QX-04']);
  await expect(page.locator('#binder-pct')).toHaveText('0%（0 / 4）');

  // 棚の各バインダーにコンプ率が出る
  await page.click('[data-action=close-folder]');
  await expect(page.locator('.binder:not(.add) .pc')).toHaveText(['0%（0 / 4）', '0%（0 / 3）']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('見た目はバインダーの編集で。1つのバインダーに複数の弾を入れる設定は「くわしい設定」にたたんである', async ({ page }) => {
  await page.goto('/');
  await newSetWithRule(page, 'ほしぞら弾', 2);
  await page.locator('.shelf .binder:not(.add) .open').click();
  await page.click('[data-action=edit-folder]');
  await expect(page.locator('#modal h3')).toHaveText('バインダーを編集');
  await expect(page.locator('#icon-pane')).toBeHidden();
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await expect(page.locator('#icon-pane')).toBeVisible();
  await expect(page.locator('#color-pane')).toBeVisible();
  await expect(page.locator('input[name=pockets]')).toHaveCount(4);
  await expect(page.locator('#folder-more')).not.toHaveJSProperty('open', true);
  await expect(page.locator('input[name=catalogIds]')).toBeHidden();
  await page.locator('#folder-more summary').click();
  await expect(page.locator('input[name=catalogIds]')).toBeVisible();
  await expect(page.locator('input[name=catalogIds]')).toBeChecked();
});

test('古いデータ：どのバインダーにも入っていない弾にだけ、起動時にバインダーができる（紐付き済みは変えない）', async ({ page }) => {
  await page.goto('/');
  await newSetWithRule(page, 'あさひ弾', 2);
  await newSetWithRule(page, 'ゆうやけ弾', 2);

  // あさひ弾のバインダーを自分好みに変えておく
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await page.click('[data-action=edit-folder]');
  await page.fill('input[name=name]', 'おきにいり');
  await page.click('#folder-look-more summary'); // 色・マークなどは「さらに細かく」の中
  await page.click('#icon-pane .sw >> nth=3');
  await page.locator('#modal button.primary').click();
  await page.click('[data-action=close-folder]');
  const before = await dumpFolders(page);
  expect(before).toHaveLength(2);
  const kept = before.find((f) => f.name === 'おきにいり');

  // ゆうやけ弾のバインダーだけを消した状態（バインダーのなかった古いデータ）にする
  await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const t = req.result.transaction('folders', 'readwrite');
      const s = t.objectStore('folders');
      const all = s.getAll();
      all.onsuccess = () => { for (const f of all.result) if (f.name === 'ゆうやけ弾') s.delete(f.id); };
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  expect(await dumpFolders(page)).toHaveLength(1);

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['おきにいり', 'ゆうやけ弾']);
  const after = await dumpFolders(page);
  expect(after).toHaveLength(2);
  expect(after.find((f) => f.id === kept.id)).toEqual(kept); // すでにあるものは変わらない
  const made = after.find((f) => f.name === 'ゆうやけ弾');
  expect(made.catalogIds).toHaveLength(1);
  // もう一度起動しても増えない
  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add)')).toHaveCount(2);
  expect(await dumpFolders(page)).toHaveLength(2);
});

test('ホームは棚だけ（シーズンの一覧は設定へ移した）。棚のバインダーにコンプ率がある', async ({ page }) => {
  await page.goto('/');
  await newSetWithRule(page, 'ほしぞら弾', 4);
  await expect(page.getByRole('heading', { name: 'シーズンの一覧' })).toHaveCount(0);
  await expect(page.locator('.setline')).toHaveCount(0);
  await page.click('[data-tab=settings]');
  await expect(page.getByRole('heading', { name: 'シーズンの一覧' })).toBeVisible();
  await expect(page.locator('.setline')).toHaveCount(1);
  await expect(page.locator('.setline .count')).toHaveText('0 / 4枚');
  await expect(page.locator('.set .bar')).toHaveCount(0);
});

test('0枚のカードに写真を入れると1枚になり「持っているカードにしました」と出る。1枚以上なら枚数は変わらない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await newSetWithRule(page, 'ほしぞら弾', 2);
  const png = await makePng(page);
  await page.click('[data-tab=cards]');

  // 0枚のカード（QX-01）に、写真を選んで入れる
  await page.locator('[data-action=open-card]').first().click();
  await page.locator('#modal input[data-action=detail-photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#toast')).toHaveText('持っているカードにしました');
  await expect(page.locator('#dqty')).toHaveText('×1');
  await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);

  // すでに持っている（3枚にした）カードに撮り直しても、枚数はそのまま
  await openCardMore(page);
  await page.click('[data-action=detail-inc]');
  await page.click('[data-action=detail-inc]');
  await expect(page.locator('#dqty')).toHaveText('×3');
  // 名前がまだないカードは、同じボタンで名前も読み取る。番号は変えない
  await page.evaluate(() => { window.__ocrFake = { no: 'QX-999', text: '' }; });
  const no = await page.evaluate(() => cardById(detailId).no);
  await page.locator('#modal input[data-action=scan]').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png });
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue(no);
  await page.getByRole('button', { name: 'この内容で登録' }).click();
  await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);
  await expect(page.locator('#dqty')).toHaveText('×3');
  await expect(page.locator('#toast')).not.toContainText('持っているカードにしました'); // もう持っているので、この知らせは出ない

  // 再読み込みしても残る
  await page.click('#modal [data-action=close]');
  await page.reload();
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile .qty b').first()).toHaveText('×3');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('空きポケットをタップすると、詳細の一番上に大きな「📷 撮って登録」。撮ると写真が入って1枚になる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await newSetWithRule(page, 'ほしぞら弾', 3);
  const png = await makePng(page);
  await page.locator('.shelf .binder:not(.add) .open').click();
  await expect(page.locator('.pocket.empty')).toHaveCount(3);

  await page.locator('.pocket.empty').first().click();
  const shoot = page.locator('#modal .dbody > *').first();
  await expect(shoot).toHaveText(/撮って登録/);
  await expect(shoot.locator('input[type=file]')).toHaveAttribute('capture', 'environment');
  const box = await shoot.boundingBox();
  expect(box.height).toBeGreaterThan(44); // 大きなボタン
  await shoot.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.click('#fit-ok');
  await expect(page.locator('#toast')).toHaveText('持っているカードにしました');
  await expect(page.locator('#dqty')).toHaveText('×1');

  await page.click('#modal [data-action=close]');
  await expect(page.locator('.pocket.own.photo')).toHaveCount(1);
  await expect(page.locator('.pocket.empty')).toHaveCount(2);
  await expect(page.locator('#binder-pct')).toHaveText('33%（1 / 3）');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('はじめての案内：カードも弾もないときだけ、3つの手順がホームに出る', async ({ page }) => {
  await page.goto('/');
  const g = page.locator('#first-guide');
  await expect(g).toBeVisible();
  await expect(g.locator('li')).toHaveText([
    /① シーズンを作る（番号のルールを入れると、空きポケットができます）/,
    /② バインダーを開く/,
    /③ 持っているカードのポケットをタップして、写真を撮る/,
  ]);
  await g.getByRole('button', { name: /最初のシーズンを追加/ }).click();
  await expect(page.locator('#modal h3')).toHaveText('シーズンを追加');
  await page.fill('input[name=name]', 'ほしぞら弾');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#first-guide')).toHaveCount(0);
});

test('言葉が「バインダー」「弾」にそろっている（ホーム・バインダー・編集・設定・案内）', async ({ page }) => {
  await page.goto('/');
  await newSetWithRule(page, 'ほしぞら弾', 2);
  const bad = /フォルダ|カタログ/;
  const text = async () => (await page.locator('body').innerText()) + (await page.locator('[aria-label]').evaluateAll((es) => es.map((e) => e.getAttribute('aria-label')).join(' ')));
  expect(await text()).not.toMatch(bad);
  expect(await text()).toContain('バインダー');
  await page.locator('.shelf .binder:not(.add) .open').click();
  expect(await text()).not.toMatch(bad);
  await page.click('[data-action=edit-folder]');
  await page.locator('#folder-more summary').click();
  expect(await text()).not.toMatch(bad);
  await page.click('#modal [data-action=close]');
  for (const tab of ['cards', 'collection', 'settings']) {
    await page.click(`[data-tab=${tab}]`);
    expect(await text()).not.toMatch(bad);
  }
  await page.click('[data-tab=settings]');
  await page.locator('[data-action=edit-set]').first().click();
  expect(await text()).not.toMatch(bad);
});

for (const scheme of ['light', 'dark']) {
  test(`360px ${scheme}：案内・棚・撮って登録の詳細で横スクロールがなく、文字が読める`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    await page.goto('/');
    expect(await over()).toBe(false);
    const [fg, bg] = await page.locator('#first-guide').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
    expect(fg).not.toBe(bg);

    await newSetWithRule(page, 'とてもながいなまえのほしぞらのだんそのいち', 3);
    expect(await over()).toBe(false);
    await page.locator('.shelf .binder:not(.add) .open').click();
    await page.locator('.pocket.empty').first().click();
    await expect(page.locator('#shoot')).toBeVisible();
    expect(await page.locator('#modal .sheet').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    expect(await over()).toBe(false);
    const [fg2, bg2] = await page.locator('#shoot').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
    expect(fg2).not.toBe(bg2);
    expect(w.external).toEqual([]);
  });
}
