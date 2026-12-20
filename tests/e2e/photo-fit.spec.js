// 写真をととのえる（Issue #45）：カードを見つけて、まっすぐ切り抜く。写真は端末の中だけ
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } }); // ふつうの初期値（かんたんモード）で始める

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
});

// テスト内で「模様のある背景の上に、ふちのはっきりしたカード」を描いた写真を作る。
// quad＝カードの4つの角（左上・右上・右下・左下の順の目安）。返す corners は、本当の角
async function scene(page, { W = 900, H = 1100, quad, plain = false }) {
  return page.evaluate(({ W, H, quad, plain }) => {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = '#9db8a8'; x.fillRect(0, 0, W, H);
    if (plain === 'gradient') { // ゆるやかなグラデーション（カードのふちは無い）
      const g = x.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#b0c8ba'); g.addColorStop(1, '#6d8878');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    if (!plain) {
      // 模様：ゆるいしま模様と水玉（カードのふちより、ずっと弱い）
      x.strokeStyle = '#8fae9c'; x.lineWidth = 10;
      for (let i = -H; i < W + H; i += 34) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + H, H); x.stroke(); }
      x.fillStyle = '#a9c4b3';
      for (let i = 0; i < 120; i++) { x.beginPath(); x.arc((i * 137) % W, (i * 71) % H, 9 + (i % 5), 0, 7); x.fill(); }
      const p = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      const path = (q) => { x.beginPath(); q.forEach((c, i) => (i ? x.lineTo(c.x, c.y) : x.moveTo(c.x, c.y))); x.closePath(); };
      path(quad); x.fillStyle = '#fbf6ee'; x.fill();
      x.lineWidth = 7; x.strokeStyle = '#1d2a4a'; x.lineJoin = 'miter'; x.stroke();
      // 中の絵（かたむきに合わせて、角の近くを内側に寄せる）
      const mid = (t) => [p(p(quad[0], quad[1], t), p(quad[3], quad[2], t), t), p(p(quad[0], quad[1], 1 - t), p(quad[3], quad[2], 1 - t), t), p(p(quad[0], quad[1], 1 - t), p(quad[3], quad[2], 1 - t), 1 - t), p(p(quad[0], quad[1], t), p(quad[3], quad[2], t), 1 - t)];
      path(mid(0.1)); x.fillStyle = '#e0508c'; x.fill();
      path(mid(0.3)); x.fillStyle = '#f2c14e'; x.fill();
    }
    return { b64: cv.toDataURL('image/png').split(',')[1], quad };
  }, { W, H, quad, plain });
}

const file = (b64) => ({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });

// 角度 deg だけ回した長方形（中心 cx,cy、幅 w、高さ h）の4つの角。台形にするなら、上の辺を squeeze 倍に縮める
const quadOf = (cx, cy, w, h, deg, squeeze = 1) => {
  const r = (deg * Math.PI) / 180;
  const pts = [[-w / 2 * squeeze, -h / 2], [w / 2 * squeeze, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  return pts.map(([px, py]) => ({ x: cx + px * Math.cos(r) - py * Math.sin(r), y: cy + px * Math.sin(r) + py * Math.cos(r) }));
};

// 見つけた角が、本当の角から tol px 以内にあるか（順番は問わず、近いものどうしで）
function expectNear(found, truth, tol) {
  for (const t of truth) {
    const d = Math.min(...found.map((f) => Math.hypot(f.x - t.x, f.y - t.y)));
    expect(d, `角 (${Math.round(t.x)}, ${Math.round(t.y)}) から ${Math.round(d)}px`).toBeLessThanOrEqual(tol);
  }
}

async function openShelf(page) {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためしのたな');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

// 「かんたんモード」で写真を渡して、確認画面（ととのえた写真）が出るまで待つ
async function shoot(page, img) {
  await page.setInputFiles('#view .easycam input', file(img.b64));
  await expect(page.locator('#fit-main')).toBeVisible();
}

// 保存した写真（blob）の大きさ
const savedSize = (page) => page.evaluate(async () => {
  const el = document.querySelector('#easy-preview');
  const url = el.style.backgroundImage.slice(5, -2);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { w: img.naturalWidth, h: img.naturalHeight };
});

test.describe('計算の部品（CardFit）を単体で', () => {
  test('射影変換：4つの角をまっすぐな長方形に写す', async ({ page }) => {
    const r = await page.evaluate(() => {
      const quad = [{ x: 100, y: 50 }, { x: 400, y: 80 }, { x: 430, y: 500 }, { x: 80, y: 470 }];
      const to = [{ x: 0, y: 0 }, { x: 372, y: 0 }, { x: 372, y: 520 }, { x: 0, y: 520 }];
      const H = CardFit.homography(quad, to);
      return quad.map((p) => CardFit.applyH(H, p.x, p.y));
    });
    const to = [[0, 0], [372, 0], [372, 520], [0, 520]];
    r.forEach((p, i) => { expect(Math.abs(p.x - to[i][0])).toBeLessThan(0.01); expect(Math.abs(p.y - to[i][1])).toBeLessThan(0.01); });
  });

  test('outSize は 63:88、orient は並べ方をそろえて横向きを縦にする', async ({ page }) => {
    const r = await page.evaluate(() => {
      const s = CardFit.outSize(520);
      // 横長の四角（800×560）を、ばらばらの順で
      const o = CardFit.orient([{ x: 900, y: 660 }, { x: 100, y: 100 }, { x: 900, y: 100 }, { x: 100, y: 660 }]);
      return { s, o };
    });
    expect(r.s.h).toBe(520);
    expect(Math.abs(r.s.w / r.s.h - 63 / 88)).toBeLessThan(0.002);
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    expect(d(r.o[0], r.o[1])).toBeLessThan(d(r.o[0], r.o[3])); // 縦長になる
  });

  test('エッジから角を見つける／無地では見つからず、真ん中の切り抜きになる', async ({ page }) => {
    const truth = quadOf(450, 550, 560, 780, 8, 0.9);
    const img = await scene(page, { quad: truth });
    const r = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
      const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
      return CardFit.detect(x.getImageData(0, 0, cv.width, cv.height));
    }, img.b64);
    expect(r.found).toBe(true);
    expectNear(r.corners, truth, 18);

    const plain = await scene(page, { quad: truth, plain: true });
    const p = await page.evaluate(async (b64) => {
      const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
      const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
      const x = cv.getContext('2d'); x.drawImage(im, 0, 0);
      return CardFit.detect(x.getImageData(0, 0, cv.width, cv.height));
    }, plain.b64);
    expect(p.found).toBe(false);
    const w = Math.hypot(p.corners[1].x - p.corners[0].x, p.corners[1].y - p.corners[0].y);
    const h = Math.hypot(p.corners[3].x - p.corners[0].x, p.corners[3].y - p.corners[0].y);
    expect(Math.abs(w / h - 63 / 88)).toBeLessThan(0.01);
    expect(Math.abs((p.corners[0].x + p.corners[2].x) / 2 - 450)).toBeLessThan(2); // 真ん中
  });

  test('enhance：暗い写真は明るく、ふつうの写真・無地は変えない', async ({ page }) => {
    const r = await page.evaluate(() => {
      const mk = (f) => { const d = new Uint8ClampedArray(40 * 40 * 4); for (let i = 0; i < 1600; i++) { const v = f(i); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } return { data: d, width: 40, height: 40 }; };
      const mean = (im) => { let s = 0; for (let i = 0; i < 1600; i++) s += im.data[i * 4]; return s / 1600; };
      const dark = mk((i) => 10 + (i % 40)); const before = mean(dark);
      CardFit.enhance(dark);
      const flat = mk(() => 120); const f = CardFit.enhance(flat);
      const good = mk((i) => (i % 40) * 6); const g = CardFit.enhance(good);
      return { before, after: mean(dark), flat: f.changed, good: g.changed, flatV: flat.data[0] };
    });
    expect(r.after).toBeGreaterThan(r.before + 10);
    expect(r.flat).toBe(false);
    expect(r.flatV).toBe(120);
    expect(r.good).toBe(false);
  });
});

test('ななめ・台形に撮ったカードを、自動で見つけて 63:88 にする', async ({ page }) => {
  const w = watch(page);
  await openShelf(page);
  const truth = quadOf(450, 560, 560, 780, 9, 0.88);
  const img = await scene(page, { quad: truth });
  await page.setInputFiles('#view .easycam input', file(img.b64));
  await expect(page.locator('#fit-msg')).toBeVisible(); // 「ととのえています…」
  await expect(page.locator('#fit-main')).toBeVisible();
  await expect(page.locator('#fit-note')).toContainText('みつけて');
  const cur = await page.evaluate(() => FitUi.current());
  expect(cur.found).toBe(true);
  expectNear(cur.corners, truth, Math.hypot(cur.width, cur.height) * 0.02);
  // 見せている写真は 63:88
  const size = await page.locator('#fit-canvas').evaluate((c) => ({ w: c.width, h: c.height }));
  expect(Math.abs(size.w / size.h - 63 / 88)).toBeLessThan(0.005);
  await page.click('#fit-ok');
  await expect(page.locator('#fitlayer')).toHaveCount(0);
  await expect(page.locator('#easy-preview')).toBeVisible();
  const s = await savedSize(page);
  expect(s.h).toBe(520);
  expect(Math.abs(s.w / s.h - 63 / 88)).toBeLessThan(0.005);
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('横向きに撮った写真は、縦向きになる', async ({ page }) => {
  await openShelf(page);
  const truth = quadOf(450, 550, 780, 560, -7); // 横長（高さ < 幅）
  const img = await scene(page, { W: 1000, H: 1100, quad: truth });
  await shoot(page, img);
  const cur = await page.evaluate(() => FitUi.current());
  expect(cur.found).toBe(true);
  expectNear(cur.corners, truth, 25);
  const size = await page.locator('#fit-canvas').evaluate((c) => ({ w: c.width, h: c.height }));
  expect(size.h).toBeGreaterThan(size.w);
  // 写真の中の絵は、まっすぐ四角に並ぶ（ふちの色が 4 辺ともに出る）
  const edge = await page.locator('#fit-canvas').evaluate((c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const px = (x, y) => { const i = (Math.floor(y) * c.width + Math.floor(x)) * 4; return d[i] + d[i + 1] + d[i + 2]; };
    return { mid: px(c.width / 2, c.height / 2), corner: px(8, 8) };
  });
  expect(edge.mid).not.toBe(edge.corner);
});

test('見つからない写真（無地）は、真ん中の切り抜き。かどを うごかすと結果が変わる', async ({ page }) => {
  await openShelf(page);
  const img = await scene(page, { quad: quadOf(450, 550, 500, 700, 0), plain: 'gradient' });
  await shoot(page, img);
  await expect(page.locator('#fit-note')).toContainText('まんなか');
  const cur = await page.evaluate(() => FitUi.current());
  expect(cur.found).toBe(false);
  const w = cur.corners[1].x - cur.corners[0].x, h = cur.corners[3].y - cur.corners[0].y;
  expect(Math.abs(w / h - 63 / 88)).toBeLessThan(0.01);
  expect(Math.abs((cur.corners[0].x + cur.corners[2].x) / 2 - cur.width / 2)).toBeLessThan(2);

  const before = await page.locator('#fit-canvas').evaluate((c) => c.toDataURL());
  await page.click('#fit-adjust');
  const handles = page.locator('.fithandle');
  await expect(handles).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    const b = await handles.nth(i).boundingBox();
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  // 左上のつまみを、右下に向けて指でドラッグ
  const hb = await handles.nth(0).boundingBox();
  const cx = hb.x + hb.width / 2, cy = hb.y + hb.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 60, { steps: 5 });
  await page.mouse.up();
  const moved = await page.evaluate(() => FitUi.current());
  expect(moved.edited).toBe(true);
  expect(moved.corners[0].x).toBeGreaterThan(cur.corners[0].x + 20);
  expect(moved.corners[0].y).toBeGreaterThan(cur.corners[0].y + 20);
  await expect.poll(() => page.locator('#fit-canvas').evaluate((c) => c.toDataURL())).not.toBe(before);
  // どれだけ動かしても、出力は 63:88
  const size = await page.locator('#fit-canvas').evaluate((c) => ({ w: c.width, h: c.height }));
  expect(Math.abs(size.w / size.h - 63 / 88)).toBeLessThan(0.005);
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
});

test('「もとの写真のまま」：切り抜かず、もとの縦横比で保存する', async ({ page }) => {
  await openShelf(page);
  const img = await scene(page, { W: 800, H: 600, quad: quadOf(400, 300, 300, 420, 5) });
  await shoot(page, img);
  await page.click('#fit-orig');
  await expect(page.locator('#easy-preview')).toBeVisible();
  const s = await savedSize(page);
  expect(s.w).toBe(520);
  expect(Math.abs(s.w / s.h - 800 / 600)).toBeLessThan(0.01);
});

test('「やめる」：何も保存しない', async ({ page }) => {
  await openShelf(page);
  const img = await scene(page, { quad: quadOf(450, 550, 500, 700, 0) });
  await shoot(page, img);
  await page.click('#fit-cancel');
  await expect(page.locator('#fitlayer')).toHaveCount(0);
  await expect(page.locator('#easy-preview')).toHaveCount(0);
  await expect(page.locator('#easy-empty')).toBeVisible();
});

test('スマホ幅（360px）でも、ダークモードでも、横にはみ出さず つまみが押せる', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, colorScheme: 'dark', hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const w = watch(page);
  await page.goto('/');
  await openShelf(page);
  const img = await scene(page, { quad: quadOf(450, 550, 500, 700, 6) });
  await shoot(page, img);
  await page.click('#fit-adjust');
  const over = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    sheet: document.querySelector('.fitsheet').scrollWidth - document.querySelector('.fitsheet').clientWidth,
  }));
  expect(over.doc).toBeLessThanOrEqual(0);
  expect(over.sheet).toBeLessThanOrEqual(0);
  for (let i = 0; i < 4; i++) {
    const b = await page.locator('.fithandle').nth(i).boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(360);
  }
  // 文字が読める（背景と文字の色がちがう）
  const colors = await page.locator('#fit-title').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(document.querySelector('.fitsheet')).backgroundColor]);
  expect(colors[0]).not.toBe(colors[1]);
  await expect(page.locator('#fit-ok')).toBeVisible();
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
  await ctx.close();
});
