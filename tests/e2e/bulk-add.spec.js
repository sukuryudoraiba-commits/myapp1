// 写真をまとめて選んで、一気に追加する（Issue #80）
// 画像はすべて canvas で描いた擬似カード（架空の番号）。読み取りも保存も端末の中だけ（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(240_000);

const png = (b64, name = 'card.png') => ({ name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });

// 番号を真ん中に大きく描いた、カードの形（63:88）の画像。text が空なら、何も描かない
const cardImg = (page, text, name) => page.evaluate((text) => {
  const cv = document.createElement('canvas');
  cv.width = 630; cv.height = 880;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 630, 880);
  if (text) {
    x.fillStyle = '#000'; x.textBaseline = 'middle'; x.textAlign = 'center'; x.font = 'bold 130px sans-serif';
    x.fillText(text, 315, 440);
  }
  return cv.toDataURL('image/png').split(',')[1];
}, text).then((b) => png(b, name));

// 小さい画像（枚数のテスト用）
const tinyImgs = (page, n) => page.evaluate((n) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = `hsl(${(i * 37) % 360} 60% 50%)`; x.fillRect(0, 0, 50, 70);
    out.push(cv.toDataURL('image/png').split(',')[1]);
  }
  return out;
}, n).then((l) => l.map((b, i) => png(b, `t${i}.png`)));

const dumpCards = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction('cards').objectStore('cards').getAll();
    const o = req.result.transaction('owned').objectStore('owned').getAll();
    r.onsuccess = () => o.onsuccess = () => {
      resolve(r.result.map((c) => ({ ...c, qty: (o.result.find((x) => x.cardId === c.id) || {}).qty ?? 0 })));
      req.result.close();
    };
  };
}));
const owned = async (page) => (await dumpCards(page)).filter((c) => c.qty > 0);

// 棚を作って、カードを1枚入れる（「＋」が出るのは、カードがあるときだけ）
async function shelfWithOneCard(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.setInputFiles('#view .easycam input', (await tinyImgs(page, 1))[0]);
  await page.click('#fit-orig');
  await page.fill('#modal input[name=no]', 'ZZ-900');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
}

// 「＋」→「写真をまとめて選ぶ」
async function pickMany(page, files) {
  await page.click('#fab');
  await expect(page.locator('#add-menu')).toBeVisible();
  const input = page.locator('#bulk-pick input');
  await expect(input).toHaveAttribute('multiple', '');
  expect(await input.getAttribute('capture')).toBeNull();
  await input.setInputFiles(files);
  await expect(page.locator('#bulk-list')).toBeVisible();
}

const rows = (page) => page.locator('#bulk-list .brow');
const finished = (page, n) => expect(page.locator('#bulk-progress')).toHaveText(`${n} / ${n} 枚 処理が終わりました`, { timeout: 200_000 });
const noOf = (page, i) => rows(page).nth(i).locator('input[name=no]');

test('メニュー：「＋」で「1枚撮る」と「写真をまとめて選ぶ」が出る（まとめて選ぶは multiple で capture なし）', async ({ page }) => {
  const w = watch(page);
  await shelfWithOneCard(page);
  await page.click('#fab');
  await expect(page.locator('#add-menu')).toContainText('1枚撮る');
  const cam = page.locator('#add-menu input[capture]');
  await expect(cam).toHaveCount(2); // 「1枚撮る」と「続けて撮る」（Issue #86）
  await expect(page.locator('#add-menu')).toContainText('続けて撮る');
  await expect(page.locator('#bulk-pick input')).toHaveAttribute('multiple', '');
  expect(await page.locator('#bulk-pick input').getAttribute('capture')).toBeNull();
  await page.click('#add-menu [data-action=close]');
  await expect(page.locator('#modal')).toBeHidden();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('まとめて追加（本物の読み取り）：5枚→5行・進み具合・同じ番号は枚数+1・読めない行は自動の番号・直す／外す・まとめて保存', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await shelfWithOneCard(page);
  const workers = [];
  page.on('worker', (wk) => workers.push(wk.url()));
  const files = [
    await cardImg(page, 'AB-011', 'a.png'),
    await cardImg(page, 'AB-012', 'b.png'),
    await cardImg(page, 'AB-013', 'c.png'),
    await cardImg(page, 'AB-012', 'd.png'), // 同じ番号
    await cardImg(page, '', 'e.png'), // 読めない
  ];
  await pickMany(page, files);
  await expect(page.locator('#bulk-progress')).toContainText('/ 5 枚 処理中…'); // 進み具合
  await finished(page, 5);
  await expect(rows(page)).toHaveCount(5);
  await expect(page.locator('#bulk-bar')).toHaveAttribute('value', '5');

  // 番号・同じカード
  await expect(noOf(page, 0)).toHaveValue('AB-011');
  await expect(noOf(page, 1)).toHaveValue('AB-012');
  await expect(noOf(page, 2)).toHaveValue('AB-013');
  await expect(noOf(page, 3)).toHaveValue('AB-012');
  await expect(rows(page).nth(1).locator('.bstat')).toHaveText('新しく追加');
  await expect(rows(page).nth(3).locator('.bstat')).toHaveText('枚数+1（同じカード）');
  await expect(rows(page).nth(3)).toHaveAttribute('data-kind', 'same');
  // 読めない行は番号が空（保存すると自動の番号）
  await expect(noOf(page, 4)).toHaveValue('');
  await expect(noOf(page, 4)).toHaveAttribute('placeholder', '自動の番号');
  await expect(rows(page).nth(4).locator('.bstat')).toHaveText('新しく追加');

  // 360px・横スクロールなし・外部通信なし
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await page.evaluate(() => { const s = document.querySelector('#modal .sheet'); return s.scrollWidth <= s.clientWidth; })).toBe(true);

  // 直す：名前を入れる。「別のカード」「同じカード」の切りかえ。行を外す
  await rows(page).nth(0).locator('input[name=name]').fill('ひかるうさぎ');
  await rows(page).nth(3).locator('[data-action=bulk-toggle]').click();
  await expect(rows(page).nth(3).locator('.bstat')).toHaveText('新しく追加');
  await rows(page).nth(3).locator('[data-action=bulk-toggle]').click();
  await expect(rows(page).nth(3).locator('.bstat')).toHaveText('枚数+1（同じカード）');
  await rows(page).nth(2).locator('[data-action=bulk-remove]').click(); // AB-013 を外す
  await expect(rows(page)).toHaveCount(4);

  // 保存の前は、何も増えていない
  expect((await owned(page)).length).toBe(1);

  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('4枚追加しました');
  await expect(page.locator('#bulk-done-detail')).toContainText('新しいカード 3 種類・枚数を増やした 0 種類');
  const cards = await owned(page);
  expect(cards.length).toBe(4); // もとの1枚＋新しい3種類
  expect(cards.reduce((n, c) => n + c.qty, 0)).toBe(5);
  const byNo = Object.fromEntries(cards.map((c) => [c.no, c]));
  expect(byNo['AB-011'].name).toBe('ひかるうさぎ');
  expect(byNo['AB-012'].qty).toBe(2);
  expect(byNo['AB-013']).toBeUndefined();
  const auto = cards.filter((c) => !['ZZ-900', 'AB-011', 'AB-012'].includes(c.no));
  expect(auto.length).toBe(1);
  expect(auto[0].no).not.toBe('');
  // 写真は、新しいカードの分だけ（保存用の小さい画像）
  const assets = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('assets').objectStore('assets').getAll();
      r.onsuccess = () => { resolve(r.result.map((a) => a.blob.size)); req.result.close(); };
    };
  }));
  expect(assets.length).toBe(4);
  expect(Math.max(...assets)).toBeLessThan(200_000);

  // 読み取りの部品（ワーカー）は使い回す（毎回作らない）。棚を開いたときに用意したもの1つだけ
  expect(workers.length).toBeLessThanOrEqual(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test.describe('読み取りを止めて（処理は本物でなくてよい）', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { window.__bulkNoRead = true; });
    page.on('dialog', (d) => d.accept());
  });

  test('51枚選ぶと50枚だけ使う。360px・ダークモードでも横にはみ出さず読める。途中で閉じると何も保存されない', async ({ page }) => {
    const w = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await shelfWithOneCard(page);
    await pickMany(page, await tinyImgs(page, 51));
    await expect(page.locator('#bulk-limit')).toContainText('最初の50枚だけ使います');
    await finished(page, 50);
    await expect(rows(page)).toHaveCount(50);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    // ダークモードで、文字と背景が同じ色にならない
    const [fg, bg] = await rows(page).first().evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    expect(fg).not.toBe(bg);
    // 閉じる：確認が出て、「やめる」と何も保存されない
    let asked = '';
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => { asked = d.message(); d.accept(); });
    await page.click('[data-action=bulk-cancel]');
    expect(asked).toContain('保存されません');
    await expect(page.locator('#modal')).toBeHidden();
    expect((await owned(page)).length).toBe(1);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });

  test('途中で閉じる：確認で「いいえ」なら続けられ、「はい」なら何も保存されない（処理中でも）', async ({ page }) => {
    await shelfWithOneCard(page);
    await pickMany(page, await tinyImgs(page, 3));
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => d.dismiss());
    await page.click('[data-action=bulk-cancel]');
    await expect(page.locator('#bulk-list')).toBeVisible();
    await finished(page, 3);
    page.removeAllListeners('dialog');
    page.on('dialog', (d) => d.accept());
    await page.click('[data-action=bulk-cancel]');
    await expect(page.locator('#modal')).toBeHidden();
    expect((await owned(page)).length).toBe(1);
  });

  test('番号を直して保存：同じ番号は枚数+1。持っているカードと同じ番号は「同じカード」。「N枚追加しました（新しい・増やした）」', async ({ page }) => {
    await shelfWithOneCard(page);
    await pickMany(page, await tinyImgs(page, 3));
    await finished(page, 3);
    await expect(noOf(page, 0)).toHaveValue('');
    await noOf(page, 0).fill('AB-001');
    await noOf(page, 1).fill('AB-001');
    await noOf(page, 2).fill('AB-002');
    await expect(rows(page).nth(0).locator('.bstat')).toHaveText('新しく追加');
    await expect(rows(page).nth(1).locator('.bstat')).toHaveText('枚数+1（同じカード）');
    await page.click('#bulk-save');
    await expect(page.locator('#bulk-done')).toHaveText('3枚追加しました');
    await page.click('#modal [data-action=close]');
    await expect(page.locator('#easy-shelf-count')).toHaveText('4枚');

    // もう一度：持っているカードと同じ番号
    await pickMany(page, await tinyImgs(page, 2));
    await finished(page, 2);
    await noOf(page, 0).fill('AB-001');
    await noOf(page, 1).fill('AB-005');
    await expect(rows(page).nth(0).locator('.bstat')).toHaveText('枚数+1（同じカード）');
    await expect(rows(page).nth(1).locator('.bstat')).toHaveText('新しく追加');
    await rows(page).nth(0).locator('[data-action=bulk-toggle]').click(); // 別のカードにする
    await expect(rows(page).nth(0).locator('.bstat')).toHaveText('新しく追加');
    await rows(page).nth(0).locator('[data-action=bulk-toggle]').click(); // やっぱり同じカード
    await page.click('#bulk-save');
    await expect(page.locator('#bulk-done')).toHaveText('2枚追加しました');
    await expect(page.locator('#bulk-done-detail')).toContainText('新しいカード 1 種類・枚数を増やした 1 種類');
    const cards = await owned(page);
    const byNo = Object.fromEntries(cards.map((c) => [c.no, c]));
    expect(byNo['AB-001'].qty).toBe(3);
    expect(byNo['AB-005'].qty).toBe(1);
    expect(cards.reduce((n, c) => n + c.qty, 0)).toBe(6);
  });
});
