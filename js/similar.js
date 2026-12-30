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

  /* ---- 見た目で当てる（Issue #98）：全体の dHash ＋ 色相の分布 ＋ 4×4 ブロックごとの dHash ---- */
  const BX = 4, BY = 4, BW = 9, BH = 8; // 4×4 ブロック。各ブロックは 9×8 の明るさ → 8×8 = 64 ビット
  const HUES = 12; // 色相を 12 に分ける。あと1つは「色のない（白・黒・灰）」
  const BLOCK_KEEP = 0.7; // くらべるブロックのうち、近いほうから 7 割の平均を使う（反射の帯・ずれで外れたブロックを無視する）
  const BLOCK_STD_MIN = 8; // ブロックの明るさのばらつきがこれ未満（ほぼ一色）なら、くらべない
  const BLOCK_MIN_N = 6; // くらべられるブロックがこれより少ない（文字だけの白いカードなど）と、見た目では決めない

  // ブロックごとの dHash（16進。ブロックあたり 16 文字）
  function blockHash(gray, w, h) {
    const s = resizeGray(gray, w, h, BX * BW, BY * BH);
    let hex = '';
    const std = []; // ブロックごとの明るさのばらつき（ほぼ一色のブロックを見分ける）
    for (let by = 0; by < BY; by++) for (let bx = 0; bx < BX; bx++) {
      let nib = 0, n = 0, sum = 0, sq = 0;
      for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
        const i = (by * BH + y) * BX * BW + bx * BW + x;
        sum += s[i]; sq += s[i] * s[i];
        if (x === BW - 1) continue;
        nib = (nib << 1) | (s[i] < s[i + 1] ? 1 : 0);
        if (++n === 4) { hex += nib.toString(16); nib = 0; n = 0; }
      }
      const m = sum / (BW * BH);
      std.push(Math.round(Math.sqrt(Math.max(0, sq / (BW * BH) - m * m))));
    }
    return { hex, std };
  }

  // 色相の分布：長さ 13 の割合（合計 1）。色の濃い画素は色相ごとに、うすい・暗い画素は最後の1つに数える
  function hueHist(rgba, w, h) {
    const bins = new Float32Array(HUES + 1);
    const n = w * h;
    for (let i = 0; i < n; i++) {
      const r = rgba[i * 4] / 255, g = rgba[i * 4 + 1] / 255, b = rgba[i * 4 + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      if (mx < 0.15 || d / mx < 0.25) { bins[HUES]++; continue; }
      let hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      if (hue < 0) hue += 6;
      bins[Math.min(HUES - 1, Math.floor((hue / 6) * HUES))]++;
    }
    return Array.from(bins, (v) => Math.round((v / n) * 1000) / 1000);
  }

  // 色の配置：GX×GY のマスごとの平均の色（赤・緑・青）。全体の明るさで割るので、明るさのちがいに強い。整数の配列
  const GX = 6, GY = 8;
  function colorGrid(rgba, w, h) {
    const ch = [0, 1, 2].map((k) => {
      const g = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) g[i] = rgba[i * 4 + k];
      return resizeGray(g, w, h, GX, GY);
    });
    let mean = 0;
    for (let i = 0; i < GX * GY; i++) mean += (ch[0][i] + ch[1][i] + ch[2][i]) / 3;
    mean = Math.max(1, mean / (GX * GY));
    const out = [];
    for (let i = 0; i < GX * GY; i++) for (let k = 0; k < 3; k++) out.push(Math.max(0, Math.min(255, Math.round((ch[k][i] / mean) * 100))));
    return out;
  }

  // RGBA → 見た目の指紋 { hash, spread, blocks, hist, grid }
  function describe(rgba, w, h) {
    const gray = toGray(rgba, w, h);
    const bl = blockHash(gray, w, h);
    return { ...dhash(gray, w, h), blocks: bl.hex, bstd: bl.std, hist: hueHist(rgba, w, h), grid: colorGrid(rgba, w, h) };
  }

  const hexDist = (a, b, from, len) => { let d = 0; for (let i = from; i < from + len; i++) d += POP[parseInt(a[i], 16) ^ parseInt(b[i], 16)]; return d; };

  // 近さの部品（それぞれ 0〜1、1 = そっくり）
  function parts(a, b) {
    if (!a?.hash || !b?.hash || !a.blocks || !b.blocks || !a.hist || !b.hist || !a.grid || !b.grid) return null;
    const global = 1 - distance(a, b) / (a.hash.length * 4);
    // ブロックごとの dHash。ほぼ一色のブロック（どちらも明るさのばらつきが小さい）は、くらべても意味がないので数えない
    const per = [];
    const L = a.blocks.length / (BX * BY);
    for (let k = 0; k < BX * BY; k++) if (Math.max(a.bstd?.[k] ?? 0, b.bstd?.[k] ?? 0) >= BLOCK_STD_MIN) per.push(hexDist(a.blocks, b.blocks, k * L, L) / (L * 4));
    per.sort((x, y) => x - y);
    const nb = per.length;
    const keepB = Math.ceil(nb * BLOCK_KEEP);
    const blocks = nb >= BLOCK_MIN_N ? 1 - per.slice(0, keepB).reduce((t, v) => t + v, 0) / keepB : 0;
    let hist = 0;
    for (let i = 0; i < a.hist.length; i++) hist += Math.min(a.hist[i], b.hist[i]);
    // 色の配置：マスごとの色のちがい。大きく外れた 1/4 のマス（反射の帯など）は数えない
    const gd = [];
    for (let i = 0; i < GX * GY; i++) gd.push((Math.abs(a.grid[i * 3] - b.grid[i * 3]) + Math.abs(a.grid[i * 3 + 1] - b.grid[i * 3 + 1]) + Math.abs(a.grid[i * 3 + 2] - b.grid[i * 3 + 2])) / 3);
    gd.sort((x, y) => x - y);
    const keep = Math.floor(gd.length * 0.75);
    const grid = Math.max(0, 1 - gd.slice(0, keep).reduce((t, v) => t + v, 0) / keep / GRID_SCALE);
    return { global, blocks, hist, grid, nb };
  }
  const GRID_SCALE = 60; // マスの色のちがいの平均がこの値のとき、近さ 0
  // 部品を 1 つの点数にする
  const weigh = (p) => 0.2 * p.global + 0.25 * p.blocks + 0.2 * p.hist + 0.35 * p.grid;
  const score = (a, b) => { const p = parts(a, b); return p ? weigh(p) : 0; };

  // 一番近い 1 枚を決める。items は [{ id, fp }]。同じ id が複数あれば、一番近いものを使う
  // sure＝まちがいがほぼ 0 と言える（点数が高く、2 番目との差も大きい）。あやしいときは sure にしない
  // しきい値は実験で決めた（tests/e2e/look-match.spec.js の擬似カード。角度 ±8°・明るさ ±30%・ぼかし・反射の帯を組み合わせた 36 通りで、
  // 同じカードは 点数 0.75 以上・2 番目との差 0.073 以上・色相 0.70 以上・色の配置 0.78 以上。登録していないカードは、
  // 差が 0.071 以下・色相が 0.65 以下のどれかになり、すべての条件を満たすものは 0 件）
  const MATCH_MIN = 0.7; // これ以上の点数（下の MATCH_SURE と MATCH_GAP_WIDE も見る）。擬似カード（下の説明）の同じカードは 0.75 以上。本物のカード3枚（リポジトリには入れない）で確かめると、同じカードは角度 ±6°・明るさ ±25%・ぼかしで 0.84 以上、登録していない同じシリーズのカードは 0.73 まで（0.70 だとまちがえて「確か」になった）
  const HIST_MIN = 0.68; // 色相の分布の近さが、これ以上（色合いが合っていること）
  const GRID_MIN = 0.7; // 色の配置の近さが、これ以上（どこにどんな色があるかが合っていること）
  const MATCH_GAP = 0.066; // 2 番目（べつのカード）との差がこれ以上
  const MATCH_SURE = 0.745; // 点数がこれ未満のときは、差が MATCH_GAP_WIDE 以上あるときだけ「確か」にする
  const MATCH_GAP_WIDE = 0.085; // 本物のカードで、登録していないカードの差は 0.071 まで
  const ROTATIONS = [-8, -4, 4, 8]; // 撮った写真は、この角度だけ回したものともくらべる（度）
  const COLOR_MIN = 0.3; // 色のある部分（白・黒・灰でない画素）がこの割合より少ないカードは、見た目では「確か」にしない（文字だけの白いカードは、どれも似てしまう）
  const UNRELATED = 0.66; // 2 番目がいないときは、「関係ないカード」でもこのくらい出るものとして差を数える
  // 「確か」かどうか。score＝点数、gap＝2 番目との差、firm＝色や形が合っているか（境目をテストで確かめられるよう切り出した）
  function isSure(score, gap, firm) {
    return !!firm && score >= MATCH_MIN && gap >= MATCH_GAP && (score >= MATCH_SURE || gap >= MATCH_GAP_WIDE);
  }
  function best(fp, items) {
    if (!informative(fp) || !fp.blocks) return null;
    const byId = new Map();
    for (const it of items) {
      if (!informative(it.fp)) continue;
      let sc = 0, firm = false, agree = false;
      for (const q of [fp, ...(fp.alts || [])]) { // 回した指紋のうち、一番近いもの
        const p = parts(q, it.fp);
        const s = p ? weigh(p) : 0;
        if (s > sc) { sc = s; firm = p.nb >= BLOCK_MIN_N; agree = p.hist >= HIST_MIN && p.grid >= GRID_MIN; }
      }
      // 撮った写真は反射で色がうすくなることがあるので、登録してある側（変わらない）の色で決める
      firm = firm && 1 - it.fp.hist[HUES] >= COLOR_MIN;
      if (!byId.has(it.id) || sc > byId.get(it.id).score) byId.set(it.id, { score: sc, firm: firm && agree });
    }
    const list = [...byId].map(([id, v]) => ({ id, ...v })).sort((x, y) => y.score - x.score);
    if (!list.length) return null;
    const top = list[0], gap = top.score - (list[1] ? list[1].score : UNRELATED);
    return { id: top.id, score: top.score, gap, sure: isSure(top.score, gap, top.firm), list: list.slice(0, 3) };
  }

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
  // 絵 → 64×64 の指紋。deg があれば、その角度だけ回してから（すみの空きは灰色）
  function fpOfDrawable(src, deg = 0) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const x = cv.getContext('2d', { willReadFrequently: true });
    if (deg) {
      x.fillStyle = '#808080'; x.fillRect(0, 0, 64, 64);
      x.translate(32, 32); x.rotate((deg * Math.PI) / 180); x.translate(-32, -32);
    }
    x.drawImage(src, 0, 0, 64, 64);
    return describe(x.getImageData(0, 0, 64, 64).data, 64, 64);
  }

  // opts.rotate＝回した指紋も作る（撮った写真のほう用。まっすぐでない写真に強くなる。alts に入る）
  async function fingerprint(blob, opts = {}) {
    const make = (src) => {
      const fp = fpOfDrawable(src);
      if (opts.rotate) fp.alts = ROTATIONS.map((d) => fpOfDrawable(src, d));
      return fp;
    };
    if (typeof createImageBitmap === 'function') { // URL を作らずに読む（画面に出す写真の URL の数を増やさない）
      let bmp = null;
      try { bmp = await createImageBitmap(blob); } catch { bmp = null; }
      if (bmp) {
        try { return make(bmp); } finally { bmp.close?.(); }
      }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('写真を読み込めませんでした'));
        im.src = url;
      });
      return make(img);
    } finally { URL.revokeObjectURL(url); }
  }

  return { toGray, resizeGray, dhash, blockHash, hueHist, describe, parts, score, best, isSure, distance, informative, rank, fingerprint, MAX_RATIO, MIN_SPREAD, MATCH_MIN, MATCH_GAP, MATCH_SURE, MATCH_GAP_WIDE };
})();
if (typeof module !== 'undefined') module.exports = Similar;
