// 画面いっぱいのカメラ（Issue #94）
// 偽のカメラ（canvas の captureStream）で、架空の擬似カードを映す。画像はすべて canvas で描いた架空のもの（P1・P5）。外部通信 0 件（P2・P3）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

// 偽のカメラ（960×1280）：灰色の机。window.__camRed が true のときは、案内の枠の中に見えている範囲だけを赤（色の違う擬似カード）で描く。
// 赤の位置は、画面の枠（#cam-frame）と映像の要素の大きさから、アプリとは別に（object-fit: cover の式で）求める
const FAKE_CAMERA = () => {
  window.__camTracks = [];
  navigator.mediaDevices.getUserMedia = async () => {
    const cv = document.createElement('canvas');
    cv.width = 960; cv.height = 1280;
    const x = cv.getContext('2d');
    const draw = () => {
      x.fillStyle = '#808080'; x.fillRect(0, 0, 960, 1280);
      if (!window.__camRed) return;
      const f = document.getElementById('cam-frame'), v = document.getElementById('cam-video');
      if (!f || !v) return;
      const fb = f.getBoundingClientRect(), vb = v.getBoundingClientRect();
      if (!fb.width) return;
      const s = Math.max(vb.width / 960, vb.height / 1280);
      const ox = vb.left + (vb.width - 960 * s) / 2, oy = vb.top + (vb.height - 1280 * s) / 2;
      x.fillStyle = '#d02020';
      x.fillRect((fb.left - ox) / s, (fb.top - oy) / s, fb.width / s, fb.height / s);
      window.__redDrawn = true;
    };
    draw();
    const timer = setInterval(draw, 100);
    const stream = cv.captureStream(15);
    stream.getTracks().forEach((t) => {
      window.__camTracks.push(t);
      const stop = t.stop.bind(t);
      t.stop = () => { clearInterval(timer); stop(); };
    });
    return stream;
  };
};

const tracksEnded = (page) => page.evaluate(() => window.__camTracks.length > 0 && window.__camTracks.every((t) => t.readyState === 'ended'));

async function emptyShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();
}

test.describe('画面いっぱいのカメラ（Issue #94）', () => {
  test('画面いっぱい・枠は幅の80%・大きなボタン・360pxで横スクロールなし・外部通信 0 件', async ({ page }) => {
    const w = watch(page);
    await page.addInitScript(FAKE_CAMERA);
    await page.setViewportSize({ width: 360, height: 740 });
    await emptyShelf(page);
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    const L = await page.locator('#camlayer').evaluate((e) => { const c = getComputedStyle(e); return { pos: c.position, bg: c.backgroundColor }; });
    expect(L.pos).toBe('fixed');
    expect(L.bg).toBe('rgb(0, 0, 0)');
    expect(await page.locator('#cam-video').evaluate((e) => getComputedStyle(e).objectFit)).toBe('cover');
    const vb = await page.locator('#cam-video').boundingBox();
    expect(Math.abs(vb.width - 360)).toBeLessThanOrEqual(2);
    expect(Math.abs(vb.height - 740)).toBeLessThanOrEqual(2);
    const fb = await page.locator('#cam-frame').boundingBox();
    expect(fb.width / 360).toBeGreaterThanOrEqual(0.7);
    expect(fb.width / 360).toBeLessThanOrEqual(0.9);
    expect(Math.abs(fb.width / fb.height - 63 / 88)).toBeLessThan(0.03);
    // 案内の文は画面の上、白い文字
    const gb = await page.locator('#cam-guide').boundingBox();
    expect(gb.y + gb.height).toBeLessThanOrEqual(fb.y);
    expect(await page.locator('#cam-guide').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
    // 撮るボタン：丸くて大きい
    const sb = await page.locator('#cam-shutter').boundingBox();
    expect(sb.width).toBeGreaterThanOrEqual(72);
    expect(sb.height).toBeGreaterThanOrEqual(72);
    await expect(page.locator('#cam-shutter')).toHaveAttribute('aria-label', '撮る');
    for (const id of ['#cam-pick', '#cam-close']) {
      const b = await page.locator(id).boundingBox();
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(360);
    }
    expect((await page.locator('#cam-pick').boundingBox()).x).toBeLessThan(sb.x); // 左に「写真を選ぶ」・右に「閉じる」
    expect((await page.locator('#cam-close').boundingBox()).x).toBeGreaterThan(sb.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });

  test('撮ると整える・読み取りに進む（ライトのボタンも押しやすい大きさ）', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await page.addInitScript(() => {
      const gum = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await gum(c);
        const t = s.getVideoTracks()[0];
        t.getCapabilities = () => ({ torch: true });
        t.applyConstraints = async () => {};
        return s;
      };
    });
    await page.setViewportSize({ width: 360, height: 740 });
    await emptyShelf(page);
    await page.evaluate(() => { window.__bulkNoRead = true; });
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-torch')).toBeVisible();
    const tb = await page.locator('#cam-torch').boundingBox();
    expect(tb.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#fit-main')).toBeVisible();
    await page.click('#fit-ok');
    await expect(page.locator('#modal h3')).toContainText('このカードを追加しますか？');
    expect(await tracksEnded(page)).toBe(true);
  });

  for (const vp of [{ width: 360, height: 740 }, { width: 400, height: 500 }]) {
    test(`枠の角から切り出した範囲が、枠の中に映っていたもの（赤い擬似カード）と合う（${vp.width}×${vp.height}）`, async ({ page }) => {
      await page.addInitScript(FAKE_CAMERA);
      await page.setViewportSize(vp);
      await emptyShelf(page);
      await page.evaluate(() => {
        window.__camRed = true;
        window.__bulkNoRead = true;
        document.addEventListener('change', (e) => {
          const f = e.target.files && e.target.files[0];
          if (f && Camera.shotInfo(f)) window.__shot = { file: f, corners: Camera.shotInfo(f).corners };
        }, true);
      });
      await page.click('#easy-empty .easycam');
      await expect(page.locator('#cam-shutter')).toBeEnabled();
      await page.waitForFunction(() => window.__redDrawn);
      await page.waitForTimeout(500);
      await page.click('#cam-shutter');
      await page.waitForFunction(() => window.__shot);
      const r = await page.evaluate(async () => {
        const { file, corners } = window.__shot;
        const bmp = await createImageBitmap(file);
        const cv = document.createElement('canvas');
        cv.width = bmp.width; cv.height = bmp.height;
        const x = cv.getContext('2d');
        x.drawImage(bmp, 0, 0);
        const px = (u, v) => {
          const d = x.getImageData(Math.min(cv.width - 1, Math.max(0, Math.round(u * cv.width))), Math.min(cv.height - 1, Math.max(0, Math.round(v * cv.height))), 1, 1).data;
          return d[0] > 170 && d[1] < 90 && d[2] < 90 ? 'red' : 'other';
        };
        const cx = corners.reduce((a, p) => a + p.x / 4, 0), cy = corners.reduce((a, p) => a + p.y / 4, 0);
        const lerp = (p, k) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k });
        return {
          inner: corners.map((p) => lerp(p, 0.94)).map((p) => px(p.x, p.y)),
          outer: corners.map((p) => lerp(p, 1.08)).map((p) => px(p.x, p.y)),
          center: px(cx, cy),
        };
      });
      expect(r.inner).toEqual(['red', 'red', 'red', 'red']);
      expect(r.center).toBe('red');
      expect(r.outer.filter((c) => c === 'other').length).toBe(4); // 枠のすぐ外は、赤ではない
    });
  }

  test('表示の座標から映像の座標への直し（object-fit: cover・単体）', async ({ page }) => {
    await page.goto('/');
    const r = await page.evaluate(() => {
      const near = (a, b) => Math.abs(a - b) < 1e-6;
      // 縦長の映像を縦長の画面に：左右が切れる
      const a = Camera.screenToVideo({ x: 36, y: 100, w: 288, h: 402 }, 360, 740, 960, 1280);
      // 縦長の映像を横長の画面に：上下が切れる
      const b = Camera.screenToVideo({ x: 0, y: 50, w: 400, h: 200 }, 400, 300, 1000, 1000);
      // 画面全体＝映像の見えている範囲
      const c = Camera.screenToVideo({ x: 0, y: 0, w: 360, h: 740 }, 360, 740, 960, 1280);
      const f = Camera.screenFrame(360, 740);
      return {
        a0: near(a[0].x, (36 + 97.5) / 0.578125 / 960) && near(a[0].y, 100 / 0.578125 / 1280),
        a2: near(a[2].x, (324 + 97.5) / 0.578125 / 960) && near(a[2].y, 502 / 0.578125 / 1280),
        b0: near(b[0].x, 0) && near(b[0].y, 0.25),
        b2: near(b[2].x, 1) && near(b[2].y, 0.75),
        c: near(c[0].x, 97.5 / 0.578125 / 960) && near(c[0].y, 0) && near(c[2].x, 1 - 97.5 / 0.578125 / 960) && near(c[2].y, 1),
        frame: near(f.w, 288) && near(f.w / f.h, 63 / 88),
      };
    });
    expect(r).toEqual({ a0: true, a2: true, b0: true, b2: true, c: true, frame: true });
  });

  test('スマホの「戻る」でカメラ画面が閉じて、カメラが止まる（もう一度開ける）', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await emptyShelf(page);
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.evaluate(() => history.back());
    await expect(page.locator('#camlayer')).toHaveCount(0);
    expect(await tracksEnded(page)).toBe(true);
    await expect(page.locator('#easy-empty')).toBeVisible();
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#camlayer')).toBeVisible();
    await page.click('#cam-close'); // ふつうに閉じても、画面はそのまま
    await expect(page.locator('#camlayer')).toHaveCount(0);
    await expect(page.locator('#easy-empty')).toBeVisible();
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#camlayer')).toBeVisible();
    await page.evaluate(() => history.back()); // 閉じたあとの「戻る」でも、画面が壊れない
    await expect(page.locator('#camlayer')).toHaveCount(0);
  });
});
