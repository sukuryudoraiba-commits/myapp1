// 色つきの帯の上の白い小さな文字を読む（Issue #90）。画像はすべて canvas で描く架空の擬似カード（本物のカード画像は入れない：P1・P5）
const { test, expect } = require('./base');

// 擬似カードを描いて、CardOcr.recognize で読む。blur＝半分の大きさで描いてから拡大（ぼかし）。戻り値は読み取りの結果
async function readFake(page, { band, text = 'QX-012 R', blur = false, w = 630, h = 880, dy = 0 }) {
  return page.evaluate(async ({ band, text, blur, w, h, dy }) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = '#7a5cc4'; x.fillRect(0, 0, w, h);
    const fs = Math.round(h * 0.0145); // 文字の高さ 12px ほど
    const bh = fs * 2, bw = w * 0.24, bx = 10, by = h * 0.958 + dy;
    const draw = (c, k) => { // k：描く大きさの倍率
      let fill = band;
      if (band === 'grad') { fill = c.createLinearGradient(bx * k, 0, (bx + bw) * k, 0); fill.addColorStop(0, '#f06aa8'); fill.addColorStop(1, '#f4c24a'); }
      c.fillStyle = fill; c.beginPath(); c.roundRect(bx * k, by * k, bw * k, bh * k, (bh / 2) * k); c.fill();
      c.fillStyle = '#fff'; c.font = `bold ${fs * k}px sans-serif`; c.textBaseline = 'middle'; c.textAlign = 'left';
      c.fillText(text, (bx + bh / 2) * k, (by + bh / 2) * k);
    };
    if (blur) {
      const s = document.createElement('canvas'); s.width = w / 2; s.height = h / 2;
      const sc = s.getContext('2d'); sc.fillStyle = '#7a5cc4'; sc.fillRect(0, 0, w / 2, h / 2);
      draw(sc, 0.5);
      x.imageSmoothingEnabled = true; x.drawImage(s, 0, 0, w, h);
    } else draw(x, 1);
    return CardOcr.recognize(cv, { cancelled: false, worker: null }, () => {}, { shapes: [] });
  }, { band, text, blur, w, h, dy });
}

test.describe('色つきの帯の上の白い小さな文字（擬似カード）', () => {
  test.setTimeout(240_000);
  for (const [label, opt] of [
    ['ピンク', { band: '#e0558f' }],
    ['黄色', { band: '#e8c43c' }],
    ['グラデーション', { band: 'grad' }],
    ['ピンク・ぼかし', { band: '#e0558f', blur: true }],
    ['グラデーション・ぼかし', { band: 'grad', blur: true }],
    ['ピンク・少しずれた位置', { band: '#e0558f', dy: -18 }],
  ]) {
    test(`${label} → QX-012`, async ({ page }) => {
      await page.goto('/');
      const r = await readFake(page, opt);
      expect(r.no).toBe('QX-012');
    });
  }
});
