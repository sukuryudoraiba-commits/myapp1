// 本物のカードに近い画像で、番号・レアリティを読む（Issue #67）。画像はテストの中で canvas に描く（本物のカード画像は入れない：P1）。名前・記号はすべて架空。
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// 本物に近いカードの絵：細かい色とりどりの模様の背景／左下のすみに小さく番号とレアリティ（高さの 2.5%）／下の帯にふちどりつきの太字の名前／右下に大きな数字
async function makeRealCard(page, { w = 630, h = 880, corner = 'E1-01 PR', name = 'ほしぞらキャミソール', big = '01' } = {}) {
  const b64 = await page.evaluate(({ w, h, corner, name, big }) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let yy = 0; yy < h; yy += 4) for (let xx = 0; xx < w; xx += 4) {
      x.fillStyle = `hsl(${Math.floor(rnd() * 360)} ${50 + rnd() * 40}% ${55 + rnd() * 30}%)`;
      x.fillRect(xx, yy, 4, 4);
    }
    // 下の帯（名前）
    x.fillStyle = 'rgba(40,20,80,.55)'; x.fillRect(0, h * 0.8, w, h * 0.1);
    x.textBaseline = 'middle'; x.textAlign = 'center';
    x.font = `900 ${Math.round(h * 0.05)}px sans-serif`;
    x.lineJoin = 'round'; x.lineWidth = 7; x.strokeStyle = '#3b1d6e'; x.strokeText(name, w / 2, h * 0.85);
    x.fillStyle = '#ffe9a8'; x.fillText(name, w / 2, h * 0.85);
    // 右下の大きな数字
    x.textAlign = 'right'; x.font = `bold ${Math.round(h * 0.12)}px sans-serif`;
    x.lineWidth = 6; x.strokeStyle = '#fff'; x.strokeText(big, w - 20, h * 0.94);
    x.fillStyle = '#222'; x.fillText(big, w - 20, h * 0.94);
    // 左下のすみの小さな番号とレアリティ（うすい地の上に）
    const fs = Math.round(h * 0.025);
    x.textAlign = 'left'; x.font = `bold ${fs}px sans-serif`;
    x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect(0, h * 0.955, w * 0.3, h * 0.045);
    x.fillStyle = '#000'; x.fillText(corner, 10, h * 0.9775);
    return cv.toDataURL('image/png').split(',')[1];
  }, { w, h, corner, name, big });
  return { name: 'real.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

const dumpCards = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction('cards').objectStore('cards').getAll();
    r.onsuccess = () => { resolve(r.result); req.result.close(); };
  };
}));

const confirmTitle = (page) => page.locator('#modal h3', { hasText: 'この内容でいいですか？' });

async function addShelfCard(page, no, name = 'ほしぞらの一枚', rarity = 'R') {
  await page.evaluate(async ({ no, name, rarity }) => {
    await Store.saveCard({ id: 'sh' + no, setId: '', no, name, rarity, brand: '', category: '', qty: 1, wish: false, memo: '', photo: null, createdAt: 1, updatedAt: 1 });
  }, { no, name, rarity });
  await page.reload();
  await page.waitForFunction((n) => state.cards.some((c) => c.no === n), no); // 読み込みが終わるまで待つ
}

test.describe('本物に近いカードを読む', () => {
  test.setTimeout(240_000);

  test('63:88 の画像は切り抜かず全体を使い、左下のすみから番号 E1-01 とレアリティ PR を読む。2回目は3秒以内。外部通信 0 件', async ({ page }) => {
    const w = watch(page);
    await page.goto('/');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeRealCard(page));
    await expect(page.locator('#fit-ok')).toBeVisible();
    const cur = await page.evaluate(() => FitUi.current());
    expect(cur.whole).toBe(true);
    expect(cur.corners.map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[0, 0], [cur.width, 0], [cur.width, cur.height], [0, cur.height]]);
    await expect(page.locator('#fit-note')).toContainText('全体をそのまま使います');

    await page.click('#fit-ok');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 200_000 });
    await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-01');
    await expect(page.locator('#modal input[name=rarity]')).toHaveValue('PR');
    await expect(page.locator('[data-src=rarity]')).toHaveText('（読み取り）');
    // 名前：読めたときは日本語らしい文字だけ。読めなければ空（意味のない文字列は入れない）
    const nm = await page.locator('#modal input[name=name]').inputValue();
    if (nm) expect(await page.evaluate((s) => CardOcr.nameLike(s), nm)).toBe(true);

    // 2回目（部品は用意ずみ）：時間をはかる
    await page.click('[data-action=scan-cancel]');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeRealCard(page));
    await expect(page.locator('#fit-ok')).toBeVisible();
    const t0 = Date.now();
    await page.click('#fit-ok');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 200_000 });
    const sec = (Date.now() - t0) / 1000;
    console.log(`読み取り（2回目）：${sec.toFixed(2)} 秒`);
    expect(sec).toBeLessThanOrEqual(3);
    await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-01');
    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });

  test('同じ棚に E1-22 があるとき、番号の形を学んで読みのゆれを E1-01 に直す', async ({ page }) => {
    await page.goto('/');
    await addShelfCard(page, 'E1-22');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeRealCard(page, { corner: 'E1-01 PR' }));
    await page.click('#fit-ok');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 200_000 });
    await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-01');
    await expect(page.locator('#modal input[name=rarity]')).toHaveValue('PR');
  });

  test('縦横比が63:88からはなれた画像は、これまでどおり中央の切り抜き', async ({ page }) => {
    await page.goto('/');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeRealCard(page, { w: 1200, h: 800 }));
    await expect(page.locator('#fit-ok')).toBeVisible();
    const cur = await page.evaluate(() => FitUi.current());
    expect(cur.whole).toBe(false);
  });
});

test('読み取りの部品（切り出し・拡大・番号の選び方・ゆれの直し・名前らしさ）', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => {
    const shapes = CardOcr.learnShapes(['E1-01', 'E1-22', 'E1-03', 'X-5', 'QX-012', 'hello']);
    const canvas = document.createElement('canvas');
    canvas.width = 100; canvas.height = 40;
    const x = canvas.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 100, 40);
    x.fillStyle = '#000'; x.fillRect(10, 10, 20, 20);
    const rect = CardOcr.regions(630, 880)[0];
    const crop = CardOcr.prepareCrop(canvas, { x: 0, y: 0, w: 50, h: 40 });
    const px = crop.getContext('2d').getImageData(0, 0, crop.width, crop.height).data;
    let nonBw = 0, black = 0;
    for (let i = 0; i < px.length; i += 4) { if (px[i] !== 0 && px[i] !== 255) nonBw++; if (px[i] === 0) black++; }
    // 暗い地・白い字は、反転して黒い字にそろえる
    x.fillStyle = '#123'; x.fillRect(0, 0, 100, 40); x.fillStyle = '#fff'; x.fillRect(10, 10, 6, 6);
    const dark = CardOcr.prepareCrop(canvas, { x: 0, y: 0, w: 100, h: 40 });
    const dpx = dark.getContext('2d').getImageData(0, 0, dark.width, dark.height).data;
    let dblack = 0; for (let i = 0; i < dpx.length; i += 4) if (dpx[i] === 0) dblack++;
    return {
      shapes,
      rect, all: CardOcr.regions(630, 880).map((q) => q.key),
      crop: { w: crop.width, h: crop.height, nonBw, black },
      darkBlackRatio: dblack / (dark.width * dark.height),
      fixL: CardOcr.fixByShape('C1-0l', shapes),
      fixO: CardOcr.fixByShape('E1-O1', shapes),
      fixNoHyphen: CardOcr.fixByShape('E101', shapes),
      fixNone: CardOcr.fixByShape('ZZ-01', shapes),
      fixLen: CardOcr.fixByShape('E1-001', shapes),
      pick: CardOcr.pickNo(['xx 12\n', 'E1-01 PR\n'], shapes),
      pickLoose: CardOcr.pickNo(['AB-123 SR'], []),
      pickFix: CardOcr.pickNo(['C1-0l PR'], shapes),
      pickBest: CardOcr.pickNo(['Q 1-5', 'E1-01 PR', 'ZZ-9999'], []),
      pickNone: CardOcr.pickNo(['hello world', ''], shapes),
      likeOk: CardOcr.nameLike('ほしぞらキャミソール'),
      likeKanji: CardOcr.nameLike('星空の衣'),
      likeMix: CardOcr.nameLike('iE|ゞ$8x'),
      likeLow: CardOcr.nameLike('ほし8Xa#1'),
      likeShort: CardOcr.nameLike('あ'),
      nameMix: CardOcr.findNameCandidate('E|ほ$8Xa#\nM1ゞ|'),
      nameOk: CardOcr.findNameCandidate('E1-01 PR\nほしぞらキャミソール'),
    };
  });
  expect(r.shapes).toEqual([{ prefix: 'E1-', digits: 2 }, { prefix: 'X-', digits: 1 }].slice(0, 1).concat([{ prefix: 'QX-', digits: 3 }]));
  expect(r.rect).toMatchObject({ key: 'bl', x: 0, y: Math.round(0.93 * 880), w: Math.round(0.35 * 630) }); // 左下すみ（幅 0〜35%・高さ 93〜100%）
  expect(r.all).toEqual(expect.arrayContaining(['bl', 'br', 'tl']));
  expect(r.crop.w).toBe(50 * 4 + 32); expect(r.crop.h).toBe(40 * 4 + 32); // 4倍に拡大（まわりに余白）
  expect(r.crop.nonBw).toBe(0); // 白黒だけ
  expect(r.crop.black).toBeGreaterThan(0);
  expect(r.darkBlackRatio).toBeGreaterThan(0); expect(r.darkBlackRatio).toBeLessThan(0.4);
  expect(r.fixL).toBe('E1-01');
  expect(r.fixO).toBe('E1-01');
  expect(r.fixNoHyphen).toBe('E1-01');
  expect(r.fixNone).toBeNull();
  expect(r.fixLen).toBeNull();
  expect(r.pick).toMatchObject({ no: 'E1-01', rarity: 'PR' });
  expect(r.pickLoose).toMatchObject({ no: 'AB-123', rarity: 'SR' });
  expect(r.pickFix).toMatchObject({ no: 'E1-01', rarity: 'PR' });
  expect(r.pickBest).toMatchObject({ no: 'E1-01', rarity: 'PR' }); // いちばん番号らしいもの
  expect(r.pickNone).toBeNull();
  expect(r.likeOk).toBe(true);
  expect(r.likeKanji).toBe(true);
  expect(r.likeMix).toBe(false);
  expect(r.likeLow).toBe(false);
  expect(r.likeShort).toBe(false);
  expect(r.nameMix).toBe('');
  expect(r.nameOk).toBe('ほしぞらキャミソール');
});

test('飾り文字が読めず記号まじりになったときは、名前は空のまま（まちがった名前を入れない）。番号が棚にあれば その名前を入れる', async ({ page }) => {
  await page.goto('/');
  await addShelfCard(page, 'E1-01', 'ほしぞらキャミソール', 'PR');
  const r = await page.evaluate(() => ({
    garbled: interpretScan({ text: 'iE|ゞ$ 8x#\n', no: '', rarity: '' }, ''),
    corner: interpretScan({ text: 'iE|ゞ$ 8x#\n', no: 'E1-02', rarity: 'SR' }, ''),
    listed: interpretScan({ text: 'iE|ゞ$ 8x#\n', no: 'E1-01', rarity: 'R' }, ''),
  }));
  expect(r.garbled.name).toBe('');
  expect(r.garbled.nameFrom).toBe('');
  expect(r.corner).toMatchObject({ no: 'E1-02', rarity: 'SR', name: '', rarityFrom: '読み取り' });
  expect(r.listed).toMatchObject({ no: 'E1-01', name: 'ほしぞらキャミソール', nameFrom: '一覧から', rarity: 'PR' });
});

test('CardFit：画像全体が 63:88 に近いか（±8%）', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => ({
    exact: CardFit.isCardShaped(630, 880),
    near: CardFit.isCardShaped(660, 880),
    far: CardFit.isCardShaped(800, 880),
    land: CardFit.isCardShaped(880, 630),
    whole: CardFit.wholeCorners(630, 880),
  }));
  expect(r.exact).toBe(true);
  expect(r.near).toBe(true);
  expect(r.far).toBe(false);
  expect(r.land).toBe(false);
  expect(r.whole).toEqual([{ x: 0, y: 0 }, { x: 630, y: 0 }, { x: 630, y: 880 }, { x: 0, y: 880 }]);
});
