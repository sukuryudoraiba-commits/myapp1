// カード詳細（Issue #6）と、バインダー表示の「＋」ボタンの重なり修正
const { test, expect } = require('./base');
const { openCardMore, watch, editBinder, saveToShelf } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
}

async function addCard(page, no, name, qty) {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.selectOption('select[name=setId]', { label: 'テスト弾' });
  await page.fill('input[name=no]', no);
  await page.fill('input[name=rarity]', 'SR');
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// 01 を持っている、02 は持っていない。バインダーを開いてバインダー表示にする
async function setup(page) {
  await page.goto('/');
  await addSet(page, 'テスト弾', 2);
  await addCard(page, '01', 'カードいち', 1);
  await addCard(page, '02', 'カードに', 0);
  // 弾を作るとバインダーができている
  await page.click('.shelf .binder:not(.add) .open');
}

test('未所持：番号・名前・レアリティと、検索リンク（新しいタブ）・欲しい・手に入れた', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await page.locator('.pocket.empty').click();
  const m = page.locator('#modal');
  await expect(m).toContainText('カードに');
  await expect(m).toContainText('No.02');
  await expect(m).toContainText('SR');

  const link = page.locator('#search-link');
  await expect(link).toHaveText(/ネットで調べる/);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  const href = await link.getAttribute('href');
  expect(href.startsWith('https://www.google.com/search?q=')).toBe(true);
  expect(new URL(href).searchParams.get('q')).toBe('テスト弾 02 カードに');

  await m.getByRole('button', { name: /欲しいに入れる/ }).click();
  await expect(m.getByRole('button', { name: /はずす/ })).toBeVisible();
  await m.getByRole('button', { name: /手に入れた/ }).click();
  // 持っている表示に切り替わる
  await expect(page.locator('#dqty')).toHaveText('×1');
  await expect(page.locator('#search-link')).toHaveCount(0);
  await page.getByRole('button', { name: '閉じる' }).click();
  await expect(page.locator('#binder-pct')).toContainText('100%（2 / 2）');
  // 欲しいリストからは外れる
  await page.click('[data-tab=collection]');
  await page.click('[data-coll=wish]');
  await expect(page.locator('.item')).toHaveCount(0);
  expect(w.errors).toEqual([]);
});

test('所持：枚数の＋／−・メモ・交換に出す・写真の変更ができ、保存される', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await page.locator('.pocket.own').click();
  await openCardMore(page);
  await page.getByRole('button', { name: '1枚増やす' }).click();
  await expect(page.locator('#dqty')).toHaveText('×2');
  await expect(page.locator('.pocket.own .pqty')).toHaveText('×2');

  await page.locator('textarea[data-detail=memo]').fill('ともだちと交換');
  await page.locator('textarea[data-detail=memo]').blur();
  await expect(page.locator('#toast')).toContainText('保存しました');
  await expect(page.locator('input[data-detail=trade]')).toHaveCount(0); // 交換・売却の印は外した（Issue #108）
  // 保存が終わるのを待ってから、つぎの操作へ
  await expect.poll(() => page.evaluate(async () => (await Store.exportData()).owned.some((o) => o.memo === 'ともだちと交換'))).toBe(true);

  // 写真（テスト用の小さな画像をその場で作って選ぶ）
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#dphoto')).toHaveAttribute('style', /background-image/);

  // 再読み込みしても残っている
  await page.reload();
  await page.click('.shelf .binder:not(.add) .open');
  await page.locator('.pocket.own').click();
  await expect(page.locator('#dqty')).toHaveText('×2');
  await expect(page.locator('textarea[data-detail=memo]')).toHaveValue('ともだちと交換');
  await expect(page.locator('#dphoto')).toHaveAttribute('style', /background-image/);

  // −で0枚にすると、持っていない表示になる（減らすときは理由を書くシートを通る）
  await openCardMore(page);
  await page.getByRole('button', { name: '1枚減らす' }).click();
  await page.click('#reduce-reasons [data-v="あげた"]');
  await page.click('#reduce-go');
  await openCardMore(page);
  await page.getByRole('button', { name: '1枚減らす' }).click();
  await expect(page.locator('#reduce-count')).toHaveText('1枚 → 0枚');
  await page.click('#reduce-reasons [data-v="なくした"]');
  await page.click('#reduce-go');
  await page.locator('.pocket.empty').first().click();
  await openCardMore(page);
  await expect(page.locator('#search-link')).toBeVisible();
  expect(w.errors).toEqual([]);
});

test('参考ページのURL：http/https だけ登録でき、リンクは新しいタブで開くだけ。バックアップには入る', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await page.locator('.pocket.empty').click();
  const input = page.locator('input[name=url]');

  for (const bad of ['javascript:alert(1)', 'ftp://example.com/a', 'data:text/html,hi', 'ただの文字']) {
    await openCardMore(page);
    await input.fill(bad);
    await page.locator('.refform button').first().click();
    await expect(page.locator('#toast')).toContainText('http://');
    await expect(page.locator('#ref-link')).toHaveCount(0);
  }

  await input.fill('https://example.com/ref?a=1');
  await page.locator('.refform button').first().click();
  const ref = page.locator('#ref-link');
  await expect(ref).toHaveAttribute('href', 'https://example.com/ref?a=1');
  await expect(ref).toHaveAttribute('target', '_blank');
  await expect(ref).toHaveAttribute('rel', 'noopener noreferrer');
  // 中身を取りこむ要素（画像・iframeなど）は無い
  await expect(page.locator('#modal img, #modal iframe, #modal object, #modal embed')).toHaveCount(0);

  // バックアップには含まれ、共有用の形には含まれない
  const out = await page.evaluate(async () => {
    const b = await Store.exportData();
    const def = b.cards.find((c) => c.name === 'カードに');
    return { backup: def.refPageUrl, share: Store.toShareCard(def) };
  });
  expect(out.backup).toBe('https://example.com/ref?a=1');
  expect(JSON.stringify(out.share)).not.toContain('example.com');
  expect(Object.keys(out.share).sort()).toEqual(['name', 'no', 'rarity', 'tags']);

  // バックアップの読み込みでも http/https 以外は捨てられる
  const parsed = await page.evaluate(() => Store.parseBackup({
    app: 'card-closet', version: 2, catalogs: [], owned: [], folders: [],
    cards: [{ id: 'x', name: 'a', refPageUrl: 'javascript:alert(1)' }, { id: 'y', name: 'b', refPageUrl: 'http://example.org/' }],
  }).cards.map((c) => c.refPageUrl ?? null));
  expect(parsed).toEqual([null, 'http://example.org/']);

  // 消す
  await page.getByRole('button', { name: '消す' }).click();
  await expect(page.locator('#ref-link')).toHaveCount(0);
  expect(w.errors).toEqual([]);
});

test('詳細画面を開いて操作しても、外部への通信は発生しない', async ({ page }) => {
  const w = watch(page);
  await setup(page);
  await page.locator('.pocket.empty').click();
  await openCardMore(page);
  await page.locator('input[name=url]').fill('https://example.com/ref');
  await page.locator('.refform button').first().click();
  await expect(page.locator('#ref-link')).toBeVisible();
  await page.getByRole('button', { name: /欲しいに入れる/ }).click();
  await page.getByRole('button', { name: '閉じる' }).click();
  await page.locator('.pocket.empty').click();
  await page.waitForTimeout(300);
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('バインダー表示では「＋」を隠し、360px幅で「つぎ ›」が隠れず押せる', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await addSet(page, 'テスト弾', 12);
  for (let i = 1; i <= 12; i++) await addCard(page, String(i).padStart(2, '0'), `カード${i}`, 0);
  await editBinder(page, 'テスト弾');
  await page.check('input[name=pockets][value="4"]');
  await saveToShelf(page);
  await expect(page.locator('#fab')).toBeVisible(); // 棚では見える
  await page.click('.shelf .binder:not(.add) .open');

  // バインダーの中では「＋」は、このバインダーにカードを足す動き（Issue #36）
  await expect(page.locator('#fab')).toBeVisible();
  await expect(page.locator('#fab')).toHaveAttribute('data-action', 'add-in-binder');
  const next = page.getByRole('button', { name: /つぎ/ });
  await next.scrollIntoViewIfNeeded();
  // ボタンの中心を実際に押せる（ほかの要素が上に乗っていない）
  const free = await next.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el === top || el.contains(top);
  });
  expect(free).toBe(true);
  await next.click();
  await expect(page.locator('#binder-pageno')).toHaveText('2 / 3 ページ');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // 棚にもどると「＋」が戻る
  await page.click('[data-action=close-folder]');
  await expect(page.locator('#fab')).toBeVisible();
  await expect(page.locator('#fab')).toHaveAttribute('data-action', 'new-card'); // 棚では「カードを登録」
});

test('カード一覧から開いても、まず詳細画面が開き、「編集」から編集画面へ進める', async ({ page }) => {
  await setup(page);
  await page.click('[data-tab=cards]');
  await page.locator('.tile', { hasText: 'No.01' }).locator('.thumb').click();
  await openCardMore(page);
  await expect(page.locator('#modal [data-action=edit-card]')).toBeVisible();
  await expect(page.locator('#modal input[name=name]')).toHaveCount(0);
  await page.locator('#modal [data-action=edit-card]').click();
  await expect(page.locator('#modal input[name=name]')).toBeVisible();
});

test('詳細画面のリンクは文字色がそろい、URL入力欄は他の入力欄と同じ枠になる', async ({ page }) => {
  await setup(page);
  await page.click('[data-tab=cards]');
  await page.locator('.tile', { hasText: 'No.02' }).locator('.thumb').click();
  const text = await page.evaluate(() => getComputedStyle(document.body).color);
  expect(await page.locator('#search-link').evaluate((e) => getComputedStyle(e).color)).toBe(text);
  const input = page.locator('.refform input');
  expect(await input.evaluate((e) => getComputedStyle(e).borderRadius)).toBe('10px');
});
