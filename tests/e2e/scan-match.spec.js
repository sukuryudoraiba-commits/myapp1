// 写真をとるだけで情報が入る（Issue #48）：読み取り結果の表示・照らし合わせ・同じカードはまい数をふやす・見た目でさがす
// 名前・記号はすべて架空。読み取りも見た目の比べも端末の中だけ（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } }); // かんたんモード（ふつうの初期値）で始める
test.setTimeout(240_000);

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const png = (b64) => ({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });

// 番号と名前を描いた写真
const textPhoto = (page, texts = ['AB-012', 'ためしカード']) => page.evaluate((texts) => {
  const cv = document.createElement('canvas');
  cv.width = 1200; cv.height = 800;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 1200, 800);
  x.fillStyle = '#000'; x.textBaseline = 'middle'; x.font = 'bold 150px sans-serif';
  texts.forEach((t, i) => x.fillText(t, 100, 250 + i * 260));
  return cv.toDataURL('image/png').split(',')[1];
}, texts).then(png);

// 文字のない、図形だけの写真（seed がちがえば絵もちがう）
const shapePhoto = (page, seed = 1) => page.evaluate((seed) => {
  const cv = document.createElement('canvas');
  cv.width = 500; cv.height = 700;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 500, 700);
  g.addColorStop(0, seed === 1 ? '#2a6fd6' : '#d6a02a'); g.addColorStop(1, seed === 1 ? '#ffe9a8' : '#2a8f5a');
  x.fillStyle = g; x.fillRect(0, 0, 500, 700);
  x.fillStyle = seed === 1 ? '#c0392b' : '#3b2a7a'; x.beginPath(); x.arc(seed === 1 ? 160 : 340, 220, 110, 0, 7); x.fill();
  x.fillStyle = seed === 1 ? '#222' : '#eee'; x.fillRect(seed === 1 ? 260 : 60, seed === 1 ? 420 : 460, 180, 200);
  x.fillStyle = '#fff'; x.beginPath(); x.moveTo(60, 640); x.lineTo(200, 460); x.lineTo(240, 640); x.fill();
  return cv.toDataURL('image/png').split(',')[1];
}, seed).then(png);

const blankPhoto = (page) => page.evaluate(() => {
  const cv = document.createElement('canvas');
  cv.width = 500; cv.height = 700;
  const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 500, 700);
  return cv.toDataURL('image/png').split(',')[1];
}).then(png);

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

async function makeShelf(page, name = 'ほしぞらシーズン1') {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

// 写真を撮って、確認画面まで進む（fit は 'orig'＝もとの写真のまま／'ok'＝ととのえる）
async function shoot(page, file, fit = 'orig') {
  await page.setInputFiles('#view .easycam input', file);
  await page.click(fit === 'orig' ? '#fit-orig' : '#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
}
const readState = (page, state) => expect(page.locator('#easy-read')).toHaveAttribute('data-state', state, { timeout: 150_000 });
const field = (page, name) => page.locator(`#modal input[name=${name}]`);

test('読めた：「よみとり中…」→「よみとれたよ」。なまえ・ばんごうが入った状態で見せ、その場で直せる。「いれる」を押すまで保存しない', async ({ page }) => {
  const w = watch(page);
  await makeShelf(page);
  await shoot(page, await textPhoto(page));
  await expect(page.locator('#easy-read')).toHaveText('読み取り中…');
  await readState(page, 'ok');
  await expect(page.locator('#easy-read')).toHaveText('読み取れました');
  await expect(field(page, 'no')).toHaveValue('AB-012');
  await expect(field(page, 'name')).toHaveValue('ためしカード');
  expect((await owned(page)).length).toBe(0); // 勝手に保存しない
  await field(page, 'name').fill('なおした名前');
  await field(page, 'rarity').fill('SR');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  const cards = await owned(page);
  expect(cards.length).toBe(1);
  expect(cards[0]).toMatchObject({ no: 'AB-012', name: 'なおした名前', rarity: 'SR', qty: 1 });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('たなにある番号：なまえ・レアリティが自動で入る →「もう もってるよ！」→「ふやす」でまい数が2、カードは ふえない', async ({ page }) => {
  const w = watch(page);
  await makeShelf(page);
  await shoot(page, await textPhoto(page));
  await readState(page, 'ok');
  await field(page, 'name').fill('ひかるカード');
  await field(page, 'rarity').fill('SR');
  await page.click('#easy-save');
  await page.click('#modal [data-action=close]');

  await page.setInputFiles('#view .easycam input', await textPhoto(page, ['AB-012']));
  await page.click('#fit-orig');
  await readState(page, 'ok');
  await expect(field(page, 'no')).toHaveValue('AB-012');
  await expect(field(page, 'name')).toHaveValue('ひかるカード'); // たなの中のカードから
  await expect(field(page, 'rarity')).toHaveValue('SR');
  await expect(page.locator('#easy-dup')).toContainText('すでに持っています。2枚目にしますか？');
  await page.click('#easy-dup-inc');
  await expect(page.locator('#easy-done')).toHaveText('2枚になりました');
  const cards = await owned(page);
  expect(cards.length).toBe(1);
  expect(cards[0].qty).toBe(2);
  expect((await dumpCards(page)).length).toBe(1); // 新しいカードは作らない
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-shelf-count')).toHaveText('2枚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('「べつのカードとして いれる」：新しいカードになり、元のカードは そのまま。「いれる」を押しても、えらぶまで保存しない', async ({ page }) => {
  await page.addInitScript(() => { window.__lookOff = true; }); // 文字の読み取りだけの流れ（見た目で当たる流れは look-match.spec.js）
  await makeShelf(page);
  await shoot(page, await textPhoto(page));
  await readState(page, 'ok');
  await page.click('#easy-save');
  await page.click('#modal [data-action=close]');

  await page.setInputFiles('#view .easycam input', await textPhoto(page));
  await page.click('#fit-orig');
  await readState(page, 'ok');
  await expect(page.locator('#easy-dup')).toBeVisible();
  await page.click('#easy-save'); // えらばずに「いれる」→ たずねる画面のまま
  await expect(page.locator('#easy-dup')).toBeVisible();
  expect((await owned(page)).length).toBe(1);
  await page.click('#easy-dup-new');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  const cards = await owned(page);
  expect(cards.length).toBe(2);
  expect(cards.map((c) => c.qty)).toEqual([1, 1]);
  expect(new Set(cards.map((c) => c.no)).size).toBe(2); // 番号はかぶらない
});

test('番号のない写真：同じ写真のカードが「このカード？」に出る → タップでまい数がふえる。「ちがう」で新しく入る', async ({ page }) => {
  const w = watch(page);
  await page.addInitScript(() => { window.__lookOff = true; }); // 「確か」に当たる流れは look-match.spec.js。ここは、あやしいときの候補（このカードですか？）
  await makeShelf(page);
  await shoot(page, await shapePhoto(page, 1), 'ok');
  await readState(page, 'fail');
  await expect(page.locator('#easy-read')).toHaveText('読み取れませんでした。そのまま追加できます');
  await field(page, 'name').fill('えのカード');
  await page.click('#easy-save');
  await page.click('#modal [data-action=close]');

  // ちがう絵：「このカード？」は出ない
  await shoot(page, await shapePhoto(page, 2), 'ok');
  await readState(page, 'fail');
  await expect(page.locator('#easy-similar')).toHaveCount(0);
  await page.click('#modal [data-action=close]');

  // 同じ絵：出る → タップで まい数がふえる
  await shoot(page, await shapePhoto(page, 1), 'ok');
  await readState(page, 'fail');
  const sim = page.locator('#easy-similar .esim');
  await expect(sim).toHaveCount(1);
  await expect(page.locator('#easy-similar')).toContainText('このカードですか？');
  await sim.first().click();
  await expect(page.locator('#easy-done')).toHaveText('2枚になりました');
  let cards = await owned(page);
  expect(cards.length).toBe(1);
  expect(cards[0]).toMatchObject({ name: 'えのカード', qty: 2 });
  await page.click('#modal [data-action=close]');

  // 同じ絵でも「ちがう」→ 新しいカードとして入る
  await shoot(page, await shapePhoto(page, 1), 'ok');
  await readState(page, 'fail');
  await expect(page.locator('#easy-similar')).toBeVisible();
  await page.click('#easy-sim-no');
  await expect(page.locator('#easy-similar')).toHaveCount(0);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  cards = await owned(page);
  expect(cards.length).toBe(2);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('読めない写真でも いれられる。360px 幅・ダークモードでも、はみ出さず読める', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await makeShelf(page);
  await shoot(page, await blankPhoto(page), 'ok');
  await readState(page, 'fail');
  await expect(page.locator('#easy-read')).toHaveText('読み取れませんでした。そのまま追加できます');
  const over = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth - document.documentElement.clientWidth, sheet: (() => { const s = document.querySelector('#modal .sheet'); return s.scrollWidth - s.clientWidth; })() }));
  expect(over.doc).toBeLessThanOrEqual(0);
  expect(over.sheet).toBeLessThanOrEqual(0);
  const colors = await page.locator('#easy-read').evaluate((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor]; });
  expect(colors[0]).not.toBe(colors[1]);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  expect((await owned(page)).length).toBe(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('もう持っている番号の確認も、360px・ダークモードで はみ出さない。「もう1まい いれる」で すぐカメラ', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await makeShelf(page);
  await shoot(page, await textPhoto(page));
  await readState(page, 'ok');
  await page.click('#easy-save');
  await page.click('#modal [data-action=close]');
  await page.setInputFiles('#view .easycam input', await textPhoto(page));
  await page.click('#fit-orig');
  await readState(page, 'ok');
  await expect(page.locator('#easy-dup')).toBeVisible();
  const over = await page.evaluate(() => document.querySelector('#modal .sheet').scrollWidth - document.querySelector('#modal .sheet').clientWidth);
  expect(over).toBeLessThanOrEqual(0);
  await page.click('#easy-dup-inc');
  await expect(page.locator('#easy-done')).toBeVisible();
  await expect(page.locator('#modal .easycam input[capture]')).toHaveCount(1); // 「もう1まい いれる」＝カメラをすぐ開ける
});

test('たなを開くと、読み取りの部品を うらで先に読み込む（アプリを開いただけでは読み込まない）', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('/');
  expect(asked.some((u) => u.includes('vendor/tesseract'))).toBe(false);
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'さきよみ');
  await page.click('#modal button.primary');
  await expect.poll(() => asked.some((u) => u.includes('vendor/tesseract/tesseract.min.js')), { timeout: 20_000 }).toBe(true);
});
