// 入力をなくす（Issue #98）：一度登録したカードは「見た目」で当てる・自分のカード一覧（CSV）の取りこみ
// 画像は canvas で描いた架空の擬似カード（tests/e2e/pseudo.js）。名前・記号はすべて架空。すべて端末の中だけ（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');
const { drawCard, shoot } = require('./pseudo');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(300_000);

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const NAMES = ['', 'きらめきリボン', 'ひかりのつばさ', 'あおぞらスープ', 'ゆうやけロケット', 'もりのしずく'];
const RARES = ['', 'R', 'SR', 'N', 'R', 'SR'];
const no = (n) => `QX-${String(n).padStart(3, '0')}`;
const png = (b64) => ({ name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
const draw = (page, seed) => page.evaluate(drawCard, seed);
const shot = (page, seed, opt) => page.evaluate(async ([fn, seed, opt, dc]) => {
  const d = eval('(' + dc + ')');
  return eval('(' + fn + ')')(d(seed), opt);
}, [shoot.toString(), seed, opt, drawCard.toString()]).then(png);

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

// 棚を作り、擬似カード 1〜5 を「持っているカード（写真つき）」として登録する
async function shelfWithFive(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate(async ([fn, names, rares]) => {
    const f = state.binder && folderById(state.binder.id);
    const set = await shelfSet(f);
    const d = eval('(' + fn + ')');
    for (let n = 1; n <= 5; n++) {
      const bin = atob(d(n)); const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await saveCard({ id: uid(), setId: set.id, no: 'QX-' + String(n).padStart(3, '0'), name: names[n], rarity: rares[n], brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() }, { id: 'ph' + uid(), blob: new Blob([u], { type: 'image/png' }) });
    }
    render();
  }, [drawCard.toString(), NAMES, RARES]);
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(5);
}

const field = (page, name) => page.locator(`#modal input[name=${name}]`);

// 角度 ±8°・明るさ ±30%・ぼかし・白い反射の帯をすべて組み合わせる（36 通り）
const VARIANTS = [];
for (const deg of [-8, 0, 8]) for (const bright of [0.7, 1, 1.3]) for (const blur of [0, 3]) for (const band of [0, 0.7]) VARIANTS.push({ deg, bright, blur, band, bandAt: 0.3 });

test('見た目で当てる：登録した5種を、角度・明るさ・ぼかし・反射の帯を変えて撮っても、まちがい 0。登録していないカードは当てない', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  const res = await page.evaluate(async ([dc, sh, variants]) => {
    const d = eval('(' + dc + ')'), s = eval('(' + sh + ')');
    const setId = state.cards[0].setId;
    const blobOf = async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'image/png' }); };
    const out = { right: 0, wrong: [], missed: 0, unknownSure: [], total: 0 };
    for (let n = 1; n <= 5; n++) for (const v of variants) {
      const m = await lookMatch(await blobOf(await s(d(n), v)), setId);
      out.total++;
      if (m?.sure && m.card.no === 'QX-' + String(n).padStart(3, '0')) out.right++;
      else if (m?.sure) out.wrong.push([n, v, m.card.no]);
      else out.missed++;
    }
    for (let n = 6; n <= 15; n++) for (const v of variants) {
      const m = await lookMatch(await blobOf(await s(d(n), v)), setId);
      if (m?.sure) out.unknownSure.push([n, v, m.card.no]);
    }
    return out;
  }, [drawCard.toString(), shoot.toString(), VARIANTS]);
  expect(res.wrong).toEqual([]); // まちがい 0
  expect(res.unknownSure).toEqual([]); // 登録していないカードは当てない
  expect(res.right).toBe(res.total); // 全部ちゃんと当たる（36 通り × 5 種）
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('撮る（1枚）：登録ずみのカードは、番号・名前・レアリティが自動で入り、そのまま「追加」で枚数+1（持っているカード 1 → 2）', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  await page.setInputFiles('#view .easycam input', await shot(page, 2, { deg: 8, bright: 0.7, blur: 3, band: 0.7, bandAt: 0.3 }));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveText('見た目で一致しました', { timeout: 60_000 });
  await expect(field(page, 'no')).toHaveValue('QX-002');
  await expect(field(page, 'name')).toHaveValue('ひかりのつばさ');
  await expect(field(page, 'rarity')).toHaveValue('SR');
  await expect(page.locator('#easy-look')).toContainText('QX-002 ひかりのつばさ SR ／ 見た目で一致（持っているカード）→ 枚数 1 → 2');
  await page.click('#easy-save'); // 確認の画面は出るが、押すだけ
  await expect(page.locator('#easy-done')).toHaveText('2枚になりました');
  const cards = await owned(page);
  expect(cards.length).toBe(5); // 新しいカードは作らない
  expect(cards.find((c) => c.no === 'QX-002').qty).toBe(2);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('撮る（1枚）：登録していないカードは当てず、新しいカードとして追加になる', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  await page.setInputFiles('#view .easycam input', await shot(page, 9, { deg: 0, bright: 1 }));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).not.toHaveText('読み取り中…', { timeout: 150_000 });
  await expect(page.locator('#easy-read')).not.toHaveText('見た目で一致しました');
  await expect(page.locator('#easy-dup')).toHaveCount(0);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  expect((await owned(page)).length).toBe(6);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('続けて撮る：確認なしで次へ進み、同じカードは枚数が増える（見た目で一致）。一覧で直せる', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  await page.evaluate(() => { window.__bulkNoRead = true; }); // 文字の読み取りは使わず、見た目だけで当てる
  await page.click('#fab');
  await page.locator('#shoot-pick input').setInputFiles(await shot(page, 1, { deg: -8, bright: 1.3, blur: 0, band: 0.7, bandAt: 0.3 }));
  await expect(page.locator('#shoot-count')).toHaveText('1枚撮りました');
  await expect(page.locator('#shoot-card')).toContainText('QX-001 きらめきリボン');
  await expect(page.locator('#shoot-card')).toContainText('枚数+1（同じカード）');
  await expect(page.locator('#shoot-card')).toContainText('見た目で一致');
  await page.locator('#shoot-next input').setInputFiles(await shot(page, 1, { deg: 8, bright: 0.7, blur: 3, band: 0, bandAt: 0.3 }));
  await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました');
  await page.locator('#shoot-next input').setInputFiles(await shot(page, 4, { deg: 0, bright: 1, blur: 0, band: 0.7, bandAt: 0.6 }));
  await expect(page.locator('#shoot-count')).toHaveText('3枚撮りました');
  await page.locator('#shoot-next input').setInputFiles(await shot(page, 12, { deg: 0, bright: 1 })); // 登録していない
  await expect(page.locator('#shoot-count')).toHaveText('4枚撮りました');
  await expect(page.locator('#shoot-card')).toContainText('新しく追加');
  await page.click('#shoot-end');
  await expect(page.locator('#bulk-list .brow')).toHaveCount(4);
  await expect(page.locator('#bulk-list .brow[data-kind=same]')).toHaveCount(3);
  await expect(page.locator('#bulk-list .brow[data-kind=new]')).toHaveCount(1);
  await page.click('#bulk-save');
  await expect(page.locator('#bulk-done')).toHaveText('4枚追加しました');
  const cards = await owned(page);
  expect(cards.length).toBe(6);
  expect(cards.find((c) => c.no === 'QX-001').qty).toBe(3);
  expect(cards.find((c) => c.no === 'QX-004').qty).toBe(2);
  expect(cards.find((c) => c.no === 'QX-002').qty).toBe(1);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('みほん画像だけのカード（まだ持っていない）も、見た目で当たって、名前・レアリティが入る', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  // QX-020 は、一覧に名前だけある（枚数 0）＋みほん画像がある。持っていない
  await page.evaluate(async ([fn]) => {
    const set = state.sets[0];
    const bin = atob(eval('(' + fn + ')')(20)); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    await saveCard({ id: uid(), setId: set.id, no: 'QX-020', name: 'ほしのたまご', rarity: 'UR', brand: '', category: '', qty: 0, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() }, null, { id: 'sm' + uid(), blob: new Blob([u], { type: 'image/png' }) });
  }, [drawCard.toString()]);
  await page.setInputFiles('#view .easycam input', await shot(page, 20, { deg: 8, bright: 1.3, blur: 3, band: 0.7, bandAt: 0.3 }));
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveText('見た目で一致しました', { timeout: 60_000 });
  await expect(field(page, 'no')).toHaveValue('QX-020');
  await expect(field(page, 'name')).toHaveValue('ほしのたまご');
  await expect(field(page, 'rarity')).toHaveValue('UR');
  await expect(page.locator('#easy-dup')).toHaveCount(0); // まだ持っていないので、枚数+1 ではなく「追加」
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  const cards = await owned(page);
  expect(cards.length).toBe(6);
  expect(cards.find((c) => c.no === 'QX-020')).toMatchObject({ name: 'ほしのたまご', rarity: 'UR', qty: 1 });
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('自分のカード一覧（CSV）：かんたんモードの「＋」から取りこみ、番号が読めたら名前とレアリティが自動で入る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.click('#empty-import'); // カードがまだない棚から
  await expect(page.locator('#import-own')).toContainText('自分で用意した一覧だけを使ってください');
  await expect(page.locator('#modal [data-import=target]')).not.toHaveValue(''); // この棚が選ばれている
  await page.setInputFiles('#modal input[data-action=import-csv]', { name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from('番号,名前,レアリティ\nAB-012,ためしカード,SR\nAB-013,もうひとつ,N\n', 'utf8') });
  await expect(page.locator('#import-count')).toContainText('取り込める行：2行');
  await page.click('#import-go');
  await expect(page.locator('#modal')).toBeHidden();
  // 番号だけが写った写真 → 名前とレアリティは一覧から
  const photo = await page.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 800;
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1200, 800);
    x.fillStyle = '#000'; x.textBaseline = 'middle'; x.font = 'bold 150px sans-serif'; x.fillText('AB-012', 100, 400);
    return cv.toDataURL('image/png').split(',')[1];
  }).then(png);
  await expect(page.locator('#easy-empty')).toBeVisible(); // 一覧のカードは枚数 0（持っていない）なので、棚はまだ空
  await page.setInputFiles('#view .easycam input', photo);
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveAttribute('data-state', 'ok', { timeout: 150_000 });
  await expect(field(page, 'no')).toHaveValue('AB-012');
  await expect(field(page, 'name')).toHaveValue('ためしカード');
  await expect(field(page, 'rarity')).toHaveValue('SR');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  expect((await owned(page)).length).toBe(1);
  await page.click('#modal [data-action=close]');
  await page.click('#fab'); // カードがあるときは「＋」のメニューにも、一覧の取りこみがある
  await page.click('#easy-import');
  await expect(page.locator('#import-own')).toBeVisible();
  await expect(page.locator('#modal [data-import=target]')).not.toHaveValue('');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('処理時間：カード 300 枚が登録ずみのとき、1枚を当てるのに 1 秒以内（擬似データ）', async ({ page }) => {
  const w = watch(page);
  await shelfWithFive(page);
  const r = await page.evaluate(async ([dc, sh]) => {
    const d = eval('(' + dc + ')'), s = eval('(' + sh + ')');
    const blobOf = async (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'image/png' }); };
    const setId = state.cards[0].setId;
    // 300 枚ぶんの指紋（まだ写真のないカードを足す代わりに、指紋を直接つくる）
    const base = await Similar.fingerprint(await blobOf(d(1)));
    const items = await lookItems(setId);
    for (let i = 0; i < 295; i++) {
      const fp = await Similar.fingerprint(await blobOf(d(100 + i)));
      items.push({ id: 'fake' + i, fp });
    }
    const targetBlob = await blobOf(await s(d(3), { deg: 8, bright: 1.3, blur: 3, band: 0.7, bandAt: 0.3 }));
    const t0 = performance.now();
    const fp = await Similar.fingerprint(targetBlob);
    const b = Similar.best(fp, items);
    const ms = performance.now() - t0;
    return { ms, id: b.id, n: items.length, sure: b.sure, base: !!base };
  }, [drawCard.toString(), shoot.toString()]);
  expect(r.n).toBeGreaterThanOrEqual(300);
  expect(r.sure).toBe(true);
  expect(r.ms).toBeLessThan(1000);
  console.log(`1枚を当てる時間（${r.n}枚）：${r.ms.toFixed(1)} ms`);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
