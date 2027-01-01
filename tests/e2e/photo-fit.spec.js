// 写真をととのえる（Issue #45）：カードを見つけて、まっすぐ切り抜く。写真は端末の中だけ
const { test, expect } = require('./base');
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
  // 「ととのえています…」は一瞬しか出ないので、出たかどうかではなく、終わった状態（本体が出て、メッセージが消える）を待つ
  await expect(page.locator('#fit-main')).toBeVisible();
  await expect(page.locator('#fit-msg')).toBeHidden();
  await expect(page.locator('#fit-note')).toContainText('見つけて');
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

test('見つからない写真（無地）は、真ん中の切り抜き。位置・大きさ・角度を直すと結果が変わる', async ({ page }) => {
  await openShelf(page);
  const img = await scene(page, { quad: quadOf(450, 550, 500, 700, 0), plain: 'gradient' });
  await shoot(page, img);
  await expect(page.locator('#fit-note')).toContainText('中央');
  const cur = await page.evaluate(() => FitUi.current());
  expect(cur.found).toBe(false);
  const w = cur.corners[1].x - cur.corners[0].x, h = cur.corners[3].y - cur.corners[0].y;
  expect(Math.abs(w / h - 63 / 88)).toBeLessThan(0.01);
  expect(Math.abs((cur.corners[0].x + cur.corners[2].x) / 2 - cur.width / 2)).toBeLessThan(2);

  const before = await page.locator('#fit-canvas').evaluate((c) => c.toDataURL());
  await page.click('#fit-adjust');
  await expect(page.locator('.fithandle')).toHaveCount(0); // 角のつまみは、もうない
  // 枠は、いま切り抜いているところから始まる
  const at = await page.evaluate(() => CropUi.fromQuad(FitUi.current().corners, FitUi.current().width, FitUi.current().height, 63 / 88));
  expect(Math.abs(at.r)).toBeLessThan(0.1);
  // 指で右下へ動かす → 写真の左上のほうが枠に入る。さらに 90度回す
  const hb = await page.locator('#cut-cv').boundingBox();
  const cx = hb.x + hb.width / 2, cy = hb.y + hb.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 12, cy + 15, { steps: 5 });
  await page.mouse.up();
  await page.click('[data-cut=ok]');
  await expect(page.locator('#fit-note')).toContainText('直した'); // 画像ができて閉じるまで待つ
  const moved = await page.evaluate(() => FitUi.current());
  expect(moved.edited).toBe(true);
  expect(moved.corners[0].x).toBeLessThan(cur.corners[0].x - 5);
  expect(moved.corners[0].y).toBeLessThan(cur.corners[0].y - 5);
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

test('スマホ幅（360px）でも、ダークモードでも、横にはみ出さず、直す画面のボタンが押せる', async ({ browser }) => {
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
  for (const k of ['r-1', 'r1', 'r90', 'fit', 'fill', 'no', 'ok']) {
    const b = await page.locator(`[data-cut="${k}"]`).boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(360);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('[data-cut=ok]')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape'); // 直す画面だけが閉じる
  await expect(page.locator('#cutter')).toHaveCount(0);
  // 文字が読める（背景と文字の色がちがう）
  const colors = await page.locator('#fit-title').evaluate((e) => [getComputedStyle(e).color, getComputedStyle(document.querySelector('.fitsheet')).backgroundColor]);
  expect(colors[0]).not.toBe(colors[1]);
  await expect(page.locator('#fit-ok')).toBeVisible();
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
  await ctx.close();
});

/* ============================================================
 * 本物に近い写真（Issue #50）：木目の机・明るい無地の机・小さく写ったカード
 * ============================================================ */
// 写真を作る。desk＝'wood'（木目）か 'light'（明るい無地）。返す quad が本当の角
async function realPhoto(page, opts = {}) {
  return page.evaluate(({ W = 1200, H = 1600, desk = 'wood', cw = 630, ch = 880, cx = W / 2, cy = H / 2, rot = -0.12, squeeze = 0.94 }) => {
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    if (desk === 'wood') {
      const g = x.createLinearGradient(0, 0, W * 0.4, H);
      g.addColorStop(0, '#8a5a34'); g.addColorStop(0.5, '#a8744a'); g.addColorStop(1, '#6e4426');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      for (let i = 0; i < 4000; i++) { // 細い横線の木目
        const y = rnd() * H, x0 = rnd() * W * 0.8, len = 150 + rnd() * W;
        x.strokeStyle = rnd() < 0.5 ? 'rgba(40,20,5,' + (0.08 + rnd() * 0.25) + ')' : 'rgba(230,180,120,' + (0.06 + rnd() * 0.2) + ')';
        x.lineWidth = 0.6 + rnd() * 1.8;
        x.beginPath(); x.moveTo(x0, y); x.lineTo(x0 + len, y + (rnd() - 0.5) * 6); x.stroke();
      }
    } else { // 明るい無地の机（白っぽいカードとの差が小さい）
      x.fillStyle = '#dcd8cf'; x.fillRect(0, 0, W, H);
      const g = x.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(0,0,0,.06)');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    // カードそのもの（まっすぐな絵）
    const card = document.createElement('canvas');
    card.width = cw; card.height = ch;
    const c = card.getContext('2d');
    c.fillStyle = '#f4f1ea'; c.fillRect(0, 0, cw, ch);
    const m = cw * 0.06;
    const g2 = c.createLinearGradient(m, m, cw - m, ch * 0.7);
    g2.addColorStop(0, '#3b6fd8'); g2.addColorStop(0.5, '#a24bd1'); g2.addColorStop(1, '#f08a5d');
    c.fillStyle = g2; c.fillRect(m, m, cw - 2 * m, ch * 0.7 - m);
    c.fillStyle = 'rgba(255,255,255,.55)';
    [[0.3, 0.25, 0.12], [0.65, 0.4, 0.17], [0.4, 0.55, 0.08]].forEach(([a, b, r]) => { c.beginPath(); c.arc(cw * a, ch * b, cw * r, 0, 7); c.fill(); });
    c.fillStyle = '#111'; c.textBaseline = 'middle'; c.textAlign = 'center';
    c.font = 'bold ' + Math.round(cw * 0.1) + 'px sans-serif'; c.fillText('ほしぞらドレス', cw / 2, ch * 0.80);
    c.font = 'bold ' + Math.round(cw * 0.085) + 'px sans-serif'; c.fillText('QX-012', cw / 2, ch * 0.91);
    // 本当の角（上の辺を squeeze 倍に縮めた台形を、rot だけ回す）
    const pts = [[-cw / 2 * squeeze, -ch / 2], [cw / 2 * squeeze, -ch / 2], [cw / 2, ch / 2], [-cw / 2, ch / 2]];
    const R = (px, py) => ({ x: cx + px * Math.cos(rot) - py * Math.sin(rot), y: cy + px * Math.sin(rot) + py * Math.cos(rot) });
    const quad = pts.map(([px, py]) => R(px, py));
    x.save();
    x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 30; x.shadowOffsetX = 12; x.shadowOffsetY = 16;
    x.beginPath(); quad.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.closePath();
    x.fillStyle = '#f4f1ea'; x.fill();
    x.restore();
    // 1行ずつ、台形に合わせて幅を変えて貼る
    for (let row = 0; row < ch; row++) {
      const s = squeeze + (1 - squeeze) * (row / ch);
      x.save();
      x.translate(cx, cy); x.rotate(rot);
      x.drawImage(card, 0, row, cw, 1, -cw / 2 * s, -ch / 2 + row, cw * s, 1.5);
      x.restore();
    }
    return { b64: cv.toDataURL('image/jpeg', 0.9).split(',')[1], quad };
  }, opts);
}
const jpg = (b64) => ({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b64, 'base64') });

// 確認画面を開いて、見つけた角と かかった時間を調べる
async function fitOf(page, img, label) {
  const t0 = Date.now();
  await page.setInputFiles('#view .easycam input', jpg(img.b64));
  await expect(page.locator('#fit-main')).toBeVisible();
  const ms = Date.now() - t0;
  const cur = await page.evaluate(() => FitUi.current());
  const gap = Math.max(...img.quad.map((t) => Math.min(...cur.corners.map((f) => Math.hypot(f.x - t.x, f.y - t.y))))) / Math.hypot(cur.width, cur.height);
  expect(ms, 'スマホで 1 秒以内が目安。テスト環境でも大きく超えないこと').toBeLessThan(2500);
  console.log('[写真をととのえる] ' + label + '：' + ms + 'ms（見つけた=' + cur.found + '、角のずれ=' + (gap * 100).toFixed(2) + '%）');
  return cur;
}
const diag = (cur) => Math.hypot(cur.width, cur.height);

test.describe('本物に近い写真でも、カードを見つける（Issue #50）', () => {
  test.setTimeout(120_000);

  test('木目の机：カードの角が、対角線の 2% 以内で見つかる', async ({ page }) => {
    await openShelf(page);
    const img = await realPhoto(page, {});
    const cur = await fitOf(page, img, '木目の机');
    expect(cur.found).toBe(true);
    expectNear(cur.corners, img.quad, diag(cur) * 0.02);
  });

  test('明るい無地の机（白っぽいカードとの差が小さい）：角が 2% 以内で見つかる', async ({ page }) => {
    await openShelf(page);
    const img = await realPhoto(page, { desk: 'light', rot: 0.1, squeeze: 0.95 });
    const cur = await fitOf(page, img, '明るい無地の机');
    expect(cur.found).toBe(true);
    expectNear(cur.corners, img.quad, diag(cur) * 0.02);
  });

  test('カードが写真の高さの半分くらいの大きさでも、角が 2% 以内で見つかる', async ({ page }) => {
    await openShelf(page);
    const img = await realPhoto(page, { cw: 573, ch: 800, cx: 520, cy: 760, rot: -0.1 });
    const cur = await fitOf(page, img, '小さく写ったカード');
    expect(cur.found).toBe(true);
    expectNear(cur.corners, img.quad, diag(cur) * 0.02);
  });

  test('かたむいたカード：直す画面は、見つけたカードに枠が合った（まっすぐな）ところから始まり、保存した写真は見たとおり', async ({ page }) => {
    await openShelf(page);
    const img = await scene(page, { quad: quadOf(450, 550, 400, 559, 20) });
    await shoot(page, img);
    await expect(page.locator('#fit-note')).toContainText('見つけて');
    const cur = await page.evaluate(() => FitUi.current());
    await page.click('#fit-adjust');
    await expect(page.locator('#cut-deg')).toHaveText(/^-(19|20|21)°$/); // 20度かたむいた写真を、まっすぐに
    await page.click('[data-cut=ok]');
    await expect(page.locator('#fit-note')).toContainText('直した');
    const now = await page.evaluate(() => FitUi.current());
    for (let i = 0; i < 4; i++) expect(Math.hypot(now.corners[i].x - cur.corners[i].x, now.corners[i].y - cur.corners[i].y)).toBeLessThan(diag(cur) * 0.02);
    await page.click('#fit-adjust'); // もう一度開いても、続きから
    await page.click('[data-cut=r90]');
    await expect(page.locator('#cut-deg')).toHaveText(/^(69|70|71)°$/);
    const mid = (sel) => page.locator(sel).evaluate((c) => [...c.getContext('2d').getImageData(Math.round(c.width * 0.5), Math.round(c.height * 0.5), 1, 1).data].slice(0, 3));
    const seen = await mid('#cut-cv');
    await page.click('[data-cut=ok]');
    await expect(page.locator('#cutter')).toHaveCount(0);
    const used = await mid('#fit-canvas');
    for (let i = 0; i < 3; i++) expect(Math.abs(used[i] - seen[i])).toBeLessThan(12); // 直す画面で見たままの色
    await page.click('#fit-ok');
    await expect(page.locator('#easy-preview')).toBeVisible();
    const s = await savedSize(page);
    expect(s).toMatchObject({ w: 372, h: 520 });
  });

  test('木目の机の写真：かんたんモードで「これでOK」のあと、なまえ・番号が入る', async ({ page }) => {
    test.setTimeout(240_000);
    await openShelf(page);
    const img = await realPhoto(page, {});
    await fitOf(page, img, '名前を読む');
    await page.click('#fit-ok');
    await expect(page.locator('#easy-preview')).toBeVisible();
    await expect(page.locator('#modal input[name=name]')).toHaveValue(/ほしぞらドレス/, { timeout: 150_000 });
    await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012', { timeout: 30_000 }); // 読めた番号は、入力欄に入る（Issue #48）
  });

});
