// Issue #106：同じシリーズ風の擬似カードで、見た目で当てる判定を確かめる／モック v2 との見比べ（マイ棚・当たったときの表示）
// 画像は canvas で描いた架空の図形だけ（tests/e2e/pseudo.js）。名前・記号はすべて架空。端末の中だけ（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');
const { drawSeriesCard, shoot } = require('./pseudo');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(300_000);
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });

const NAMES = ['', 'きらめきリボン', 'ひかりのつばさ', 'あおぞらスープ'];
const RARES = ['', 'R', 'SR', 'N'];
const png = (b64) => ({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
const shot = (page, n, opt) => page.evaluate(async ([fn, dc, n, opt]) => eval('(' + fn + ')')(eval('(' + dc + ')')(n), opt), [shoot.toString(), drawSeriesCard.toString(), n, opt]).then(png);

// 棚を作り、同じシリーズ風の擬似カード 1〜3 を「持っているカード（写真つき）」として登録する（4〜6 は登録しない）
async function shelfWithThree(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate(async ([fn, names, rares, qty]) => {
    const set = await shelfSet(folderById(state.binder.id));
    const d = eval('(' + fn + ')');
    for (let n = 1; n <= 3; n++) {
      const bin = atob(d(n)); const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await saveCard({ id: uid(), setId: set.id, no: 'QX-' + String(n).padStart(3, '0'), name: names[n], rarity: rares[n], brand: '', category: '', qty: n === 1 ? qty : 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() }, { id: 'ph' + uid(), blob: new Blob([u], { type: 'image/png' }) });
    }
    render();
  }, [drawSeriesCard.toString(), NAMES, RARES, 2]);
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(3);
}

// 角度 ±8°・明るさ ±30%・ぼかしを組み合わせた 6 通り
const VARIANTS = [
  { deg: -8, bright: 1, blur: 0 }, { deg: 8, bright: 1, blur: 0 },
  { deg: 0, bright: 0.7, blur: 0 }, { deg: 0, bright: 1.3, blur: 0 },
  { deg: 0, bright: 1, blur: 3 }, { deg: 8, bright: 0.7, blur: 3 },
];

test('同じシリーズ風：登録した3種は当たり、登録していない3種は「確か」にならない（まちがって枚数+1にならない）', async ({ page }) => {
  const w = watch(page);
  await shelfWithThree(page);
  const res = await page.evaluate(async ([dc, sh, variants]) => {
    const d = eval('(' + dc + ')'), s = eval('(' + sh + ')');
    const setId = state.cards[0].setId;
    const blobOf = (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'image/png' }); };
    const out = { right: 0, total: 0, missed: [], wrong: [], unknownSure: [], unknownMax: 0 };
    for (let n = 1; n <= 6; n++) for (const v of variants) {
      const m = await lookMatch(blobOf(await s(d(n), v)), setId);
      const no = 'QX-' + String(n).padStart(3, '0');
      if (n <= 3) {
        out.total++;
        if (m?.sure && m.card.no === no) out.right++;
        else if (m?.sure) out.wrong.push([n, v, m.card.no]);
        else out.missed.push([n, v, m && [m.score, m.gap]]);
      } else {
        out.unknownMax = Math.max(out.unknownMax, m?.score ?? 0);
        if (m?.sure) out.unknownSure.push([n, v, m.card.no, m.score, m.gap]);
      }
    }
    return out;
  }, [drawSeriesCard.toString(), shoot.toString(), VARIANTS]);
  expect(res.unknownSure).toEqual([]); // 登録していないカードは「確か」にしない
  expect(res.wrong).toEqual([]);
  expect(res.missed).toEqual([]); // 登録した3種は、同じ変え方でも当たる
  expect(res.right).toBe(res.total); // 6 通り × 3 種
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('同じシリーズ風：登録していないカードを撮ると、新しいカードとして追加になる（枚数は増えない）', async ({ page }) => {
  const w = watch(page);
  await shelfWithThree(page);
  await page.setInputFiles('#view .easycam input', await shot(page, 5, { deg: 8, bright: 0.7, blur: 3 }));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).not.toHaveText('読み取り中…', { timeout: 150_000 });
  await expect(page.locator('#easy-read')).not.toHaveText('見た目で一致しました');
  await expect(page.locator('#easy-dup')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('当たったときの表示（モック v2 ③）：1枚撮る・続けて撮る、どちらも「番号 名前 レアリティ ／ 見た目で一致（持っているカード）→ 枚数 2 → 3」', async ({ page }) => {
  const w = watch(page);
  await shelfWithThree(page); // QX-001 は 2 枚持っている
  const line = 'QX-001 きらめきリボン R ／ 見た目で一致（持っているカード）→ 枚数 2 → 3';
  await page.evaluate(() => { window.__bulkNoRead = true; });
  await page.setInputFiles('#view .easycam input', await shot(page, 1, { deg: 8, bright: 0.7, blur: 3 }));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveText('見た目で一致しました', { timeout: 60_000 });
  await expect(page.locator('#easy-look')).toHaveText(line);
  await page.click('#modal [data-action=close]');

  await page.click('#fab');
  await page.locator('#shoot-pick input').setInputFiles(await shot(page, 1, { deg: -8, bright: 1.3, blur: 0 }));
  await expect(page.locator('#shoot-count')).toHaveText('1枚撮りました');
  await expect(page.locator('#shoot-card .blook')).toHaveText(line);
  await page.locator('#shoot-next input').setInputFiles(await shot(page, 1, { deg: 0, bright: 1, blur: 3 }));
  await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました');
  await expect(page.locator('#shoot-card .blook')).toHaveText('QX-001 きらめきリボン R ／ 見た目で一致（持っているカード）→ 枚数 3 → 4'); // 前に撮った分も数える
  await page.click('#shoot-end');
  await expect(page.locator('#bulk-list .blook').first()).toHaveText(line);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

// ---- マイ棚（モック v2 ①）
for (const scheme of ['light', 'dark']) {
  test(`マイ棚：ヘッダー画像がいちばん上・その下に案内・そのすぐ下に棚のタイル。頭文字のタイル（360px・${scheme}）`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    await expect(page.locator('#easy-guide')).toBeVisible();
    const tops = () => page.evaluate(() => ['#look-header', '#easy-guide', '#easy-shelves'].map((s) => document.querySelector(s)?.getBoundingClientRect().top ?? null));
    // ヘッダー画像がないときは今のまま：案内 → 見出し
    expect((await tops())[0]).toBeNull();
    expect(await page.evaluate(() => document.querySelector('#easy-guide').compareDocumentPosition(document.querySelector('.etitle')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    // ヘッダー画像を入れると、画像 → 案内 → 棚
    await page.evaluate(async () => {
      const cv = document.createElement('canvas');
      cv.width = 960; cv.height = 320;
      const x = cv.getContext('2d');
      x.fillStyle = '#39c'; x.fillRect(0, 0, 960, 320);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
      const id = 'lk' + uid() + 'hdr';
      await saveLookState({ ...state.look, header: id }, [{ id, kind: 'header', blob }]);
    });
    await expect(page.locator('#look-header')).toBeVisible();
    const [h, g, s] = await tops();
    expect(h).toBeLessThan(g);
    expect(g).toBeLessThan(s);
    const hb = await page.locator('#look-header').boundingBox();
    expect(hb.y).toBeLessThan(120); // いちばん上（上のバーのすぐ下）

    // 棚を作ると、頭文字のタイル。案内は出たまま（ヘッダーの下）
    await page.click('[data-action=easy-new-shelf]');
    await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
    await page.click('#modal button.primary');
    await expect(page.locator('#modal')).toBeHidden();
    if (await page.locator('[data-action=easy-back]').count()) await page.click('[data-action=easy-back]');
    const tile = page.locator('#easy-shelves .etile:not(.eadd) .cover');
    await expect(tile.locator('.cinit')).toHaveText('ほ');
    const fs = await tile.locator('.cinit').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    expect(fs).toBeGreaterThanOrEqual(40); // 大きく出す
    const [cw, ch] = await tile.evaluate((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
    expect(cw).toBeGreaterThan(100);
    expect(ch).toBeGreaterThan(100);
    const ib = await tile.locator('.cinit').boundingBox();
    const tb = await tile.boundingBox();
    expect(ib.x).toBeGreaterThanOrEqual(tb.x);
    expect(ib.x + ib.width).toBeLessThanOrEqual(tb.x + tb.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator('#look-header')).toBeVisible();
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
