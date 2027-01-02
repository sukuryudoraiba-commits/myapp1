// 写真・ファイルを選ぶボタンが、実機でも確実に開く形になっていること（Issue #26）
const { test, expect } = require('./base');
const { openCardMore, watch, editBinder } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeImg(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 40, 20);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

async function seed(page, qty) {
  await page.goto('/');
  await page.getByRole('button', { name: /最初のシーズンを追加/ }).click();
  await page.fill('input[name=name]', 'テスト弾');
  await page.fill('input[name=total]', '2');
  await page.locator('#modal button.primary').click();
  await page.click('#fab');
  await page.fill('input[name=name]', 'テストカード');
  await page.selectOption('select[name=setId]', { label: 'テスト弾' });
  await page.fill('input[name=no]', '01');
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// どの file input も display:none ではなく、見えないだけで押せる形
async function expectNoDisplayNone(page) {
  const bad = await page.evaluate(() => [...document.querySelectorAll('input[type=file]')]
    .filter((i) => getComputedStyle(i).display === 'none' || i.hidden).length);
  expect(bad).toBe(0);
}

test('カード登録画面：ボタンは「撮って登録」の1つだけ。写真を入れると、読み取って確認画面へ進む', async ({ page }) => {
  const w = watch(page);
  await seed(page, 1);
  await page.click('#fab');
  await expectNoDisplayNone(page);
  await page.evaluate(() => { window.__ocrFake = { no: '', text: '' }; }); // 文字が読めなかったとき
  await expect(page.locator('#modal label.filebtn')).toHaveCount(1);
  await expect(page.locator('#modal input[type=file]')).toHaveCount(1);
  await expect(page.locator('#modal label.filebtn')).toContainText('撮って登録');
  await expect(page.locator('#modal input[type=file]')).toHaveAttribute('capture', 'environment');
  await expect(page.locator('#modal')).toContainText('撮影画面の「写真を選ぶ」から');
  await page.fill('#modal input[name=no]', 'ZZ-09');
  await page.fill('#modal input[name=memo], #modal textarea[name=memo]', '駅前で');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#modal label.filebtn').click()]);
  expect(chooser.isMultiple()).toBe(false);
  await chooser.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: await makeImg(page) });
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#modal h3')).toHaveText('この内容でいいですか？');
  await expect(page.locator('#modal input[name=no]')).toHaveAttribute('placeholder', '空のままなら ZZ-09');
  await page.getByRole('button', { name: 'この内容で登録' }).click();
  await expect(page.locator('#modal')).toBeHidden();
  const c = await page.evaluate(() => state.cards.find((x) => x.no === 'ZZ-09'));
  expect(c).toMatchObject({ qty: 1, memo: '駅前で' });
  expect(c.photo).toBeTruthy();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

// 1枚以上のときは枚数が変わらない。0枚のときは写真を入れると1枚（持っているカード）になる（Issue #35）
for (const qty of [1, 0]) {
  test(`カード詳細（${qty}枚）：写真のボタンは1つ。押すと選択画面が開き、選んだ写真が保存される。枚数は${qty ? '変わらない' : '1枚になる'}`, async ({ page }) => {
    const w = watch(page);
    await seed(page, qty);
    await page.click('[data-tab=cards]');
    await page.locator('[data-action=open-card]').first().click();
    await expectNoDisplayNone(page);
    await expect(page.locator('#modal input[data-action=detail-photo-camera]')).toHaveAttribute('capture', 'environment');
    await expect(page.locator('#modal input[type=file]:not(#sample-input)')).toHaveCount(1);

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#modal label.filebtn', { hasText: qty ? '写真を撮る' : '撮って登録' }).click(),
    ]);
    await chooser.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: await makeImg(page) });
    await page.click('#fit-ok');
    await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);
    await expect(page.locator('#dqty')).toHaveText(`×${qty || 1}`);

    await openCardMore(page);
    const [chooser2] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('#modal label.filebtn', { hasText: '写真を変える' }).click(), // 0枚だったカードも、写真を入れたあとは持っているカードの画面
    ]);
    await chooser2.setFiles({ name: 'b.png', mimeType: 'image/png', buffer: await makeImg(page) });
    await page.click('#fit-ok');
    await expect(page.locator('#dphoto')).toHaveCSS('background-image', /blob:/);

    // 閉じて再読み込みしても写真が残り、枚数は変わらない
    await page.click('#modal [data-action=close]');
    await page.reload();
    await page.click('[data-tab=cards]');
    await expect(page.locator('.tile .thumb').first()).toHaveCSS('background-image', /blob:/);
    await expect(page.locator('.tile .qty b').first()).toHaveText(`×${qty || 1}`);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('読み込めない写真を選ぶと、やさしいメッセージが出る', async ({ page }) => {
  await seed(page, 1);
  await page.click('[data-tab=cards]');
  await page.locator('[data-action=open-card]').first().click();
  await page.locator('input[data-action=detail-photo-camera]').setInputFiles({ name: 'x.heic', mimeType: 'image/heic', buffer: Buffer.from('broken') });
  await expect(page.locator('#toast')).toContainText('この写真は読み込めませんでした');
});

test('設定・バインダー・CSV の読み込みボタンも、押せる形で選択画面が開く', async ({ page }) => {
  const w = watch(page);
  await seed(page, 1);
  await page.click('[data-tab=settings]');
  await expectNoDisplayNone(page);
  for (const name of ['バックアップから復元', '共有ファイルを読み込む']) {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.locator('label.filebtn', { hasText: name }).click()]);
    expect(c).toBeTruthy();
  }
  await expect(page.locator('#view')).toContainText('この端末の外には送られません');

  // バインダーの「画像を選ぶ」（アイコン・表紙）
  await page.click('[data-tab=home]');
  await editBinder(page, 'テスト弾');
  await expectNoDisplayNone(page);
  for (const action of ['icon-image', 'cover-image']) {
    const label = page.locator(`#modal label.filebtn:has(input[data-action=${action}])`);
    await label.scrollIntoViewIfNeeded();
    const [c] = await Promise.all([page.waitForEvent('filechooser'), label.click()]);
    expect(c).toBeTruthy();
  }
  await page.click('#modal [data-action=close]');

  // 取り込み（CSV）。編集をやめたバインダー表示から棚にもどる
  await page.click('[data-tab=home]');
  await page.locator('[data-action=open-import]').first().click();
  await expectNoDisplayNone(page);
  const [csv] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#modal label.filebtn', { hasText: 'CSV' }).click()]);
  expect(csv).toBeTruthy();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('360px 幅・ダークモードで、写真のボタンが折り返さず、横スクロールも出ない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await seed(page, 0);
  await page.click('[data-tab=cards]');
  await page.locator('[data-action=open-card]').first().click();
  for (const name of ['撮って登録']) {
    const b = page.locator('#modal label.filebtn', { hasText: name });
    const box = await b.boundingBox();
    expect(box.height).toBeLessThan(72); // 1行
    const fits = await b.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    expect(fits).toBe(true);
    await expect(b).toBeVisible();
  }
  const noScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(noScroll).toBe(true);
});
