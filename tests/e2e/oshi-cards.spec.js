// 推しのカードの集まり具合とお祝い（Issue #33）。名前はすべて架空
const fs = require('fs');
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

async function addCard(page, no, name, qty) {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.selectOption('select[name=setId]', { index: 1 });
  await page.fill('input[name=no]', no);
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

async function addOshi(page, name) {
  await page.click('[data-tab=settings]');
  await page.click('[data-action=oshi-new]');
  await page.fill('#modal input[name=name]', name);
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// カードを開く（「カード」タブの一覧から）
async function openCard(page, no) {
  await page.click('[data-tab=cards]');
  await page.locator('.tile', { hasText: `No.${no}` }).locator('[data-action=open-card]').click();
  await expect(page.locator('#modal')).toBeVisible();
}

async function mark(page, no, oshiName) {
  await openCard(page, no);
  await openCardMore(page);
  await page.locator('#modal label.check', { hasText: oshiName }).locator('input').check();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#modal')).toBeHidden();
}

// 01・02 を持っていて、03・04 は持っていない。推しのカードは 01・02・03
async function setup(page) {
  await page.goto('/');
  await addSet(page, 'テスト弾', 4);
  await addCard(page, '01', 'あおぞら', 1);
  await addCard(page, '02', 'ゆうやけ', 2);
  await addCard(page, '03', 'よぞら', 0);
  await addCard(page, '04', 'ひだまり', 0);
  await addOshi(page, 'ほしぞらさん');
}

test('推しが未登録なら、カード詳細に設定画面への案内だけが出る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await addSet(page, 'テスト弾', 1);
  await addCard(page, '01', 'あおぞら', 1);
  await openCard(page, '01');
  await expect(page.locator('#oshi-mark')).toContainText('まだ推しが登録されていません');
  await expect(page.locator('#oshi-mark input')).toHaveCount(0);
  await openCardMore(page);
  await page.click('#oshi-mark [data-action=goto-oshi-settings]');
  await expect(page.locator('#oshi-box')).toBeVisible();
  await expect(page.locator('#modal')).toBeHidden();
  // 推しを登録していなければ、ホームに推しのカードは出ない
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-progress')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('印の付け外し・ホームの進み具合と並び・足りない一覧への移動・お祝い', async ({ page }) => {
  const w = watch(page);
  await setup(page);

  // 印を付ける前は案内だけ
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-empty')).toBeVisible();

  await mark(page, '01', 'ほしぞらさん');
  await mark(page, '02', 'ほしぞらさん');
  await mark(page, '03', 'ほしぞらさん');
  await mark(page, '04', 'ほしぞらさん');

  // 付け外し：04 の印をはずす（チェックが保存されて開き直しても反映）
  await openCard(page, '04');
  await expect(page.locator('#modal [data-action=oshi-mark]')).toBeChecked();
  await openCardMore(page);
  await page.locator('#modal [data-action=oshi-mark]').uncheck();
  await expect(page.locator('#modal [data-action=oshi-mark]')).not.toBeChecked();
  await page.click('#modal [data-action=close]');

  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-count')).toHaveText('推しのカード 2 / 3 枚');
  await expect(page.locator('#oshi-progress .obar')).toHaveAttribute('aria-valuenow', '2');
  await expect(page.locator('#oshi-thumbs .othumb')).toHaveCount(2);
  await expect(page.locator('#oshi-thumbs .othumb').first()).toHaveText('01'); // 写真がなければ番号のマス
  await expect(page.locator('#oshi-complete')).toHaveCount(0);
  // 進み具合のバーは推しの色（強調色）
  const same = await page.evaluate(() => {
    const bar = getComputedStyle(document.querySelector('#oshi-progress .obar i')).backgroundColor;
    const probe = document.createElement('i');
    probe.style.background = 'var(--pink-d)';
    document.body.append(probe);
    const want = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return bar === want;
  });
  expect(same).toBe(true);

  // 足りない一覧：推しのカードで絞り込まれる（03 だけ。04 は印なし）
  await expect(page.locator('#oshi-missing')).toHaveText(/あと1枚/);
  await page.click('#oshi-missing');
  await expect(page.locator('[data-tab=collection]')).toHaveClass(/active/);
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：1枚');
  await expect(page.locator('#coll-body .mrow')).toHaveCount(1);
  await expect(page.locator('#coll-body .mrow')).toContainText('03');
  await expect(page.locator('#oshi-filter')).toContainText('ほしぞらさん');
  await page.click('#oshi-filter');
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：2枚');

  // 03 を手に入れる → コンプリート
  await openCard(page, '03');
  await page.click('#modal [data-action=detail-got]');
  await expect(page.locator('#modal')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-count')).toHaveText('推しのカード 3 / 3 枚');
  await expect(page.locator('#oshi-complete')).toHaveText('👑 推しコンプリート！');
  await expect(page.locator('#oshi-missing')).toHaveCount(0);
  await expect(page.locator('#oshi-thumbs .othumb')).toHaveCount(3);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バックアップに印が入り共有ファイルには入らない・推しを削除すると印が外れる', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await mark(page, '01', 'ほしぞらさん');
  await mark(page, '03', 'ほしぞらさん');

  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.oshi.list[0].cards).toHaveLength(2);
  const ids = backup.cards.filter((c) => ['01', '03'].includes(c.no)).map((c) => c.id).sort();
  expect([...backup.oshi.list[0].cards].sort()).toEqual(ids);

  // 共有ファイルには入らない
  await page.locator('[data-action=edit-set]').first().click();
  const dl2 = page.waitForEvent('download');
  await page.click('#modal [data-action=export-share]');
  const share = fs.readFileSync(await (await dl2).path(), 'utf8');
  expect(share).not.toContain('ほしぞらさん');
  expect(share).not.toContain('oshi');
  for (const id of ids) expect(share).not.toContain(id);
  await page.keyboard.press('Escape');

  // 全部消してから復元すると、印も戻る
  await page.click('[data-tab=settings]');
  await page.click('[data-action=wipe]');
  await expect(page.locator('#toast')).toHaveText('すべて削除しました'); // 消して描きなおすのを待ってから選ぶ（古い入力欄に入って消えるのを防ぐ）
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-count')).toHaveText('推しのカード 1 / 2 枚');

  // 推しを削除すると印が外れる（同じ名前で作り直しても印は戻らない）
  await page.click('[data-tab=settings]');
  await page.locator('[data-action=oshi-edit]').click();
  await page.click('#modal [data-action=oshi-delete]');
  await expect(page.locator('#modal')).toBeHidden();
  await addOshi(page, 'ほしぞらさん');
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-empty')).toBeVisible();
  const marks = await page.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('card-closet');
    rq.onsuccess = () => { const g = rq.result.transaction('prefs').objectStore('prefs').get('oshi'); g.onsuccess = () => res(g.result.list.map((o) => o.cards)); };
  }));
  expect(marks).toEqual([[]]);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('古い推しのデータ（印の項目なし）はそのまま読め、壊れた印は直る', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  const backup = {
    app: 'card-closet', version: 3, folders: [], assets: [],
    catalogs: [{ id: 's1', name: 'テスト弾', total: 1 }],
    cards: [{ id: 'c1', catalogId: 's1', no: '01', name: 'あおぞら', rarity: '', tags: {} }],
    owned: [{ cardId: 'c1', qty: 1 }],
    oshi: { list: [{ id: 'o1', name: 'ほしぞらさん', color: '#4a9bff', image: '' }, { id: 'o2', name: 'ひだまりさん', color: '#ff9f4a', image: '', cards: ['c1', 'c1', 'ない', 5, null] }], selected: 'o2' },
  };
  fs.writeFileSync(test.info().outputPath('old.json'), JSON.stringify(backup));
  await page.setInputFiles('input[data-action=import]', test.info().outputPath('old.json'));
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-count')).toHaveText('推しのカード 1 / 1 枚');
  await expect(page.locator('#oshi-complete')).toBeVisible();
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：横スクロールがなく、推しのカードの文字が読める`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await setup(page);
    for (const no of ['01', '02', '03']) await mark(page, no, 'ほしぞらさん');
    await page.click('[data-tab=home]');
    await expect(page.locator('#oshi-progress')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#oshi-progress')).backgroundColor);
    const fg = await page.evaluate(() => getComputedStyle(document.querySelector('#oshi-count')).color);
    const lum = (css) => {
      const [r, g, b] = (css.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map((v) => { v = Number(v) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (Math.max(lum(bg), lum(fg)) + 0.05) / (Math.min(lum(bg), lum(fg)) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
}

test('持っている推しのカードの写真が、ホームに並ぶ', async ({ page }) => {
  await setup(page);
  await mark(page, '01', 'ほしぞらさん');
  await mark(page, '02', 'ほしぞらさん');
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 20; cv.height = 28;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 20, 28);
    return cv.toDataURL('image/png').split(',')[1];
  });
  await openCard(page, '01');
  await page.locator('#modal input[data-action=detail-photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);
  await page.click('#modal [data-action=close]');
  await page.click('[data-tab=home]');
  await expect(page.locator('#oshi-thumbs .othumb.photo')).toHaveCount(1);
  await expect(page.locator('#oshi-thumbs .othumb.photo')).toHaveCSS('background-image', /blob:/);
  await expect(page.locator('#oshi-thumbs .othumb:not(.photo)')).toHaveText('02');
});
