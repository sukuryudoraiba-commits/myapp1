'use strict';

/* ============================================================
 * 写真の見た目の近さ（Issue #48、docs/design.md 5.16）
 * 写真を小さく縮めて、となりとの明るさを比べた「指紋」（dHash）を端末の中で計算する。
 * 指紋は小さな文字列。写真も指紋も、端末の外には出さない（P2）。外部へは何も取りにいかない（P3）。
 * 関数（toGray・resizeGray・dhash・distance・rank）は画面に関係しないので、そのままテストできる。
 * ============================================================ */
const Similar = (() => {
  const W = 17, H = 16; // 17×16 の明るさを比べて 16×16 = 256 ビットの指紋
  const MAX_RATIO = 0.25; // 256 ビットのうち、違うのが この割合以下なら「近い」
  const MIN_SPREAD = 8; // 明るさのばらつき（標準偏差）がこれ未満の、ほぼ一色の写真は比べない

  // RGBA（canvas の ImageData.data）→ 明るさ 0〜255 の配列
  function toGray(rgba, w, h) {
    const g = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    return g;
  }

  // 平均で縮める（箱の平均）
  function resizeGray(gray, w, h, tw, th) {
    const out = new Float32Array(tw * th);
    for (let ty = 0; ty < th; ty++) {
      const y0 = Math.floor((ty * h) / th), y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * h) / th));
      for (let tx = 0; tx < tw; tx++) {
        const x0 = Math.floor((tx * w) / tw), x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * w) / tw));
        let sum = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { sum += gray[y * w + x]; n++; }
        out[ty * tw + tx] = sum / n;
      }
    }
    return out;
  }

  // 明るさの配列 → 指紋 { hash: 16進の文字列(64文字), spread }
  function dhash(gray, w, h) {
    const s = resizeGray(gray, w, h, W, H);
    const mean = s.reduce((a, b) => a + b, 0) / s.length;
    const spread = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
    let hex = '', nib = 0, n = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W - 1; x++) {
        nib = (nib << 1) | (s[y * W + x] < s[y * W + x + 1] ? 1 : 0);
        if (++n === 4) { hex += nib.toString(16); nib = 0; n = 0; }
      }
    }
    return { hash: hex, spread: Math.round(spread * 10) / 10 };
  }

  const POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  // 違うビットの数（0 = そっくり）
  function distance(a, b) {
    if (!a?.hash || !b?.hash || a.hash.length !== b.hash.length) return Infinity;
    let d = 0;
    for (let i = 0; i < a.hash.length; i++) d += POP[parseInt(a.hash[i], 16) ^ parseInt(b.hash[i], 16)];
    return d;
  }

  const informative = (fp) => !!fp?.hash && fp.spread >= MIN_SPREAD;

  // fp に近い順に、近いものだけ最大 max 個。items は [{ id, fp }]
  function rank(fp, items, max = 3) {
    if (!informative(fp)) return [];
    const limit = Math.floor(fp.hash.length * 4 * MAX_RATIO);
    return items
      .filter((it) => informative(it.fp))
      .map((it) => ({ id: it.id, d: distance(fp, it.fp) }))
      .filter((x) => x.d <= limit)
      .sort((a, b) => a.d - b.d)
      .slice(0, max);
  }

  // 写真（Blob）→ 指紋。画面の外に出さず、小さな canvas の中だけで計算する
  async function fingerprint(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('写真を読み込めませんでした'));
        im.src = url;
      });
      const cw = 64, ch = 64;
      const cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      const x = cv.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, cw, ch);
      return dhash(toGray(x.getImageData(0, 0, cw, ch).data, cw, ch), cw, ch);
    } finally { URL.revokeObjectURL(url); }
  }

  return { toGray, resizeGray, dhash, distance, informative, rank, fingerprint, MAX_RATIO, MIN_SPREAD };
})();
if (typeof module !== 'undefined') module.exports = Similar;
