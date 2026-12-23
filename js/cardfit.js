'use strict';

/* ============================================================
 * 写真をととのえる：計算だけの部品（Issue #45、docs/design.md 5.15）
 * 画面には関係しない関数だけ。素の JavaScript（外部ライブラリなし）。写真は端末の中だけで扱う（P2）。
 *  - detect：明るさの差（エッジ）からカードの4つの角を見つける（直線を集めて四角形を選ぶ）
 *  - warp：4つの角から、ななめ・台形のゆがみを直して 63:88（縦長）の画像にする（射影変換）
 *  - enhance：暗すぎる・明るすぎる写真を、やさしく整える
 * 角は {x, y} を [左上, 右上, 右下, 左下] の順に並べる。
 * ============================================================ */
const CardFit = (() => {
  const ASPECT = 63 / 88; // 幅 / 高さ（縦長のカード）
  const DETECT_SIDE = 800; // 見つけるときの長い辺
  const MIN_CONF = 0.5; // これより自信が低いときは、真ん中の切り抜きにする
  const RAD = Math.PI / 180;

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // 出力の大きさ（長い辺を決めると、縦横比 63:88 の幅と高さ）
  function outSize(longSide) {
    const h = Math.max(1, Math.round(longSide));
    return { w: Math.max(1, Math.round(h * ASPECT)), h };
  }

  // 4つの角を [左上, 右上, 右下, 左下] に並べ、横向きなら縦向きになるよう回す
  function orient(pts) {
    const c = { x: pts.reduce((s, p) => s + p.x, 0) / 4, y: pts.reduce((s, p) => s + p.y, 0) / 4 };
    const sorted = pts.slice().sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x)); // 画面で時計まわり
    let start = 0;
    sorted.forEach((p, i) => { if (p.x + p.y < sorted[start].x + sorted[start].y) start = i; });
    let q = [0, 1, 2, 3].map((i) => sorted[(start + i) % 4]);
    const horiz = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2;
    const vert = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
    if (horiz > vert) q = [q[3], q[0], q[1], q[2]]; // 時計まわりに90度
    return q.map((p) => ({ x: p.x, y: p.y }));
  }

  // 見つからないときの切り抜き：真ん中を、カードの縦横比（縦長）でできるだけ大きく（まわりに少しゆとり）
  function centerCorners(w, h) {
    let ch = h * 0.92;
    let cw = ch * ASPECT;
    if (cw > w * 0.92) { cw = w * 0.92; ch = cw / ASPECT; }
    const x0 = (w - cw) / 2, y0 = (h - ch) / 2;
    return [{ x: x0, y: y0 }, { x: x0 + cw, y: y0 }, { x: x0 + cw, y: y0 + ch }, { x: x0, y: y0 + ch }];
  }

  // 画像全体の縦横比が、すでにカード（63:88）に近い（±8%）か。カードだけを撮った・保存した画像のとき
  const isCardShaped = (w, h) => h > 0 && Math.abs(w / h / ASPECT - 1) <= 0.08;
  // 画像全体を、そのまま使うときの4つの角
  const wholeCorners = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];

  /* ---------- 見つける ---------- */
  function toGray(img) {
    const { data, width: w, height: h } = img;
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    return g;
  }

  function blur3(g, w, h) {
    const t = new Float32Array(g.length);
    const o = new Float32Array(g.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        t[i] = (g[x > 0 ? i - 1 : i] + g[i] * 2 + g[x < w - 1 ? i + 1 : i]) / 4;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        o[i] = (t[y > 0 ? i - w : i] + t[i] * 2 + t[y < h - 1 ? i + w : i]) / 4;
      }
    }
    return o;
  }

  // 明るさの変わり目の強さ（mag）と向き（ang：0〜179度）
  function edges(img) {
    const w = img.width, h = img.height;
    const g = blur3(toGray(img), w, h);
    const mag = new Float32Array(w * h);
    const ang = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = (g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1]) / 4;
        const gy = (g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1]) / 4;
        mag[i] = Math.hypot(gx, gy);
        ang[i] = Math.floor(((Math.atan2(gy, gx) / RAD) % 180 + 180) % 180) % 180;
      }
    }
    // 強いエッジ（上位 0.5%）の強さ p を返す。しきい値は detect が、p の何割かで段階的に決める
    const hist = new Uint32Array(256);
    for (let i = 0; i < mag.length; i++) hist[Math.min(255, mag[i] | 0)]++;
    let acc = 0, p = 255;
    const top = mag.length * 0.005;
    for (; p > 0; p--) { acc += hist[p]; if (acc >= top) break; }
    return { mag, ang, w, h, p };
  }

  const angDiff = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

  // ハフ変換：エッジの点から、まっすぐな線の候補を集める
  const PER_BIN = 10;
  function findLines(e, maxLines = 100) {
    const { mag, ang, w, h, thr } = e;
    const diag = Math.ceil(Math.hypot(w, h));
    const R = 2 * diag + 1;
    const acc = new Float32Array(180 * R);
    const cos = new Float32Array(180), sin = new Float32Array(180);
    for (let t = 0; t < 180; t++) { cos[t] = Math.cos(t * RAD); sin[t] = Math.sin(t * RAD); }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (mag[i] < thr) continue;
        const wt = Math.min(3, mag[i] / thr); // 強いエッジ（カードのふち）ほど重く、ぎりぎりの弱い線（木目）は軽く
        for (let d = -1; d <= 1; d++) {
          const t = (ang[i] + d + 180) % 180;
          acc[t * R + Math.round(x * cos[t] + y * sin[t]) + diag] += wt;
        }
      }
    }
    // まわり 3×3 を足して、ずれに強くする
    const S = new Float32Array(acc.length);
    for (let t = 0; t < 180; t++) {
      for (let r = 1; r < R - 1; r++) {
        let s = 0;
        for (let d = -1; d <= 1; d++) {
          const row = ((t + d + 180) % 180) * R + r;
          s += acc[row - 1] + acc[row] + acc[row + 1];
        }
        S[t * R + r] = s;
      }
    }
    const minScore = 3 * 0.15 * Math.min(w, h);
    const cand = [];
    for (let t = 0; t < 180; t++) {
      for (let r = 1; r < R - 1; r++) {
        const v = S[t * R + r];
        if (v < minScore) continue;
        let isMax = true;
        for (let d = -1; d <= 1 && isMax; d++) {
          const row = ((t + d + 180) % 180) * R + r;
          if (S[row - 1] > v || S[row] > v || S[row + 1] > v) isMax = false;
        }
        if (isMax) cand.push({ t, rho: r - diag, score: v });
      }
    }
    cand.sort((a, b) => b.score - a.score);
    const lines = [];
    const perBin = new Array(12).fill(0); // 向き（15度ずつ）ごとに数を決める。木目のように同じ向きの線が山ほどあっても、ほかの向き（カードの辺）が押し出されない
    for (const c of cand) {
      const bin = Math.floor(c.t / 15);
      if (perBin[bin] >= PER_BIN) continue;
      const near = lines.some((l) => {
        const dt = angDiff(c.t, l.t);
        if (dt > 5) return false;
        const wrapped = Math.abs(c.t - l.t) > 90; // 0度と179度のあいだは、向きが逆になる
        return Math.abs(c.rho - (wrapped ? -l.rho : l.rho)) <= 7; // カードのふちと、すぐ内側の絵の枠は、べつの線として残す
      });
      if (!near) { lines.push(c); perBin[bin]++; }
      if (lines.length >= maxLines) break;
    }
    return lines;
  }

  // ハフ変換の線は ±数px ずれる。線のまわりのエッジの点から、最小二乗で線をぴったり合わせ直す（2回）
  function refine(e, l) {
    let t = l.t, rho = l.rho;
    for (let it = 0; it < 2; it++) {
      const nx = Math.cos(t * RAD), ny = Math.sin(t * RAD), dx = -ny, dy = nx;
      const reach = it === 0 ? 5 : 3;
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
      const diag = Math.hypot(e.w, e.h);
      for (let s = -diag; s <= diag; s++) {
        const cx = rho * nx + s * dx, cy = rho * ny + s * dy;
        if (cx < 2 || cy < 2 || cx > e.w - 3 || cy > e.h - 3) continue;
        let bm = 0, bx = 0, by = 0;
        for (let k = -reach; k <= reach; k++) { // 線に直角な向きに、いちばん強いエッジを1つ探す
          const x = Math.round(cx + k * nx), y = Math.round(cy + k * ny);
          const i = y * e.w + x;
          if (e.mag[i] >= e.thr && e.mag[i] > bm && angDiff(e.ang[i], t) <= 15) { bm = e.mag[i]; bx = x; by = y; }
        }
        if (bm > 0) { sw++; sx += bx; sy += by; sxx += bx * bx; sxy += bx * by; syy += by * by; }
      }
      if (sw < 12) break;
      const mx = sx / sw, my = sy / sw;
      const cxx = sxx / sw - mx * mx, cxy = sxy / sw - mx * my, cyy = syy / sw - my * my;
      let th = 0.5 * Math.atan2(2 * cxy, cxx - cyy); // 点が並ぶ向き
      let ax = -Math.sin(th), ay = Math.cos(th); // 直角の向き（線の法線）
      if (ax * nx + ay * ny < 0) { ax = -ax; ay = -ay; }
      t = Math.atan2(ay, ax) / RAD;
      rho = mx * ax + my * ay;
      if (t < 0) { t += 180; rho = -rho; } else if (t >= 180) { t -= 180; rho = -rho; }
    }
    return { ...l, t, rho };
  }

  // ほとんど同じになった線をまとめる（強いほうを残す）
  function dedupe(lines) {
    const out = [];
    for (const c of lines.slice().sort((a, b) => b.score - a.score)) {
      const same = out.some((l) => {
        if (angDiff(c.t, l.t) > 1.5) return false;
        const wrapped = Math.abs(c.t - l.t) > 90;
        return Math.abs(c.rho - (wrapped ? -l.rho : l.rho)) <= 2.5;
      });
      if (!same) out.push(c);
    }
    return out;
  }

  const lineN = (l) => ({ x: Math.cos(l.t * RAD), y: Math.sin(l.t * RAD) });
  function cross(a, b) {
    const na = lineN(a), nb = lineN(b);
    const det = na.x * nb.y - na.y * nb.x;
    if (Math.abs(det) < 1e-6) return null;
    return { x: (a.rho * nb.y - b.rho * na.y) / det, y: (na.x * b.rho - nb.x * a.rho) / det };
  }
  const lineGap = (a, b) => { // 2本のほぼ平行な線のあいだの距離
    const na = lineN(a), nb = lineN(b);
    return Math.abs(na.x * nb.x * b.rho + na.y * nb.y * b.rho - a.rho);
  };

  // 辺にそって、エッジが続いている割合（0〜1）
  function support(e, p, q, t) {
    const n = Math.max(24, Math.round(dist(p, q) / 6));
    let seen = 0, hit = 0;
    for (let k = 0; k < n; k++) {
      const f = 0.04 + 0.92 * (k / (n - 1));
      const x = Math.round(p.x + (q.x - p.x) * f), y = Math.round(p.y + (q.y - p.y) * f);
      if (x < 1 || y < 1 || x >= e.w - 1 || y >= e.h - 1) continue;
      seen++;
      let ok = false;
      for (let dy = -3; dy <= 3 && !ok; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 1 || yy < 1 || xx >= e.w - 1 || yy >= e.h - 1) continue;
          const i = yy * e.w + xx;
          if (e.mag[i] >= e.thr && angDiff(e.ang[i], t) <= 20) { ok = true; break; }
        }
      }
      if (ok) hit++;
    }
    return seen < n * 0.5 ? 0 : hit / seen;
  }

  const isConvex = (q) => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(z) < 1e-6) return false;
      if (sign && Math.sign(z) !== sign) return false;
      sign = Math.sign(z);
    }
    return true;
  };

  // 画像（ImageData）からカードの4つの角を見つける。見つからない・自信が低いときは found:false と、真ん中の切り抜き
  // 段階：まず強いエッジだけ（木目などの弱い模様を拾わない）。見つからないときだけ、しきい値を下げる（明るい机など）
  const LEVELS = [0.35, 0.18, 0.09];
  const GOOD_CONF = 0.72;
  const MIN_THR = 3; // これより弱い差は、ノイズとして見る

  function detect(img) {
    const w = img.width, h = img.height;
    const fallback = { found: false, confidence: 0, corners: centerCorners(w, h) };
    if (w < 40 || h < 40) return fallback;
    const base = edges(img);
    let top = null;
    for (const f of LEVELS) {
      const thr = Math.max(MIN_THR, base.p * f);
      let n = 0;
      for (let i = 0; i < base.mag.length; i++) if (base.mag[i] >= thr) n++;
      if (n > base.mag.length * 0.3) break; // ほとんどが「エッジ」では、模様かノイズ。これ以上さげない
      const r = detectAt({ ...base, thr });
      if (r && (!top || r.score > top.score)) top = r;
      if (top && top.score >= GOOD_CONF) break; // 4辺ともはっきり見つかったら、ここまで。自信が足りないときは、弱いエッジも使って もう一度
    }
    if (!top || top.score < MIN_CONF) return { ...fallback, confidence: top ? top.score : 0 };
    // 線は「ピクセルの真ん中」を 0 とした座標で求めた。warp は「ピクセルの左上の角」を 0 とするので、0.5 だけずらす
    return { found: true, confidence: top.score, corners: top.corners.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 })) };
  }

  // あるしきい値のエッジから、いちばんカードらしい四角形（{score, corners}）を選ぶ。なければ null
  function detectAt(e) {
    const { w, h } = e;
    const lines = dedupe(findLines(e).map((l) => refine(e, l)));
    const pairs = [];
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        if (angDiff(lines[i].t, lines[j].t) <= 15 && lineGap(lines[i], lines[j]) >= 0.2 * Math.min(w, h)) pairs.push([lines[i], lines[j]]);
      }
    }
    let best = null;
    const area = (q) => Math.abs(q.reduce((s, p, i) => s + p.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * p.y, 0)) / 2;
    for (let i = 0; i < pairs.length; i++) {
      for (let j = i + 1; j < pairs.length; j++) {
        const [a, b] = pairs[i], [c, d] = pairs[j];
        const turn = angDiff(a.t, c.t);
        if (turn < 60 || turn > 120) continue;
        const pts = [cross(a, c), cross(a, d), cross(b, d), cross(b, c)];
        if (pts.some((p) => !p || p.x < -0.05 * w || p.x > 1.05 * w || p.y < -0.05 * h || p.y > 1.05 * h)) continue;
        if (!isConvex(pts)) continue;
        const frac = area(pts) / (w * h);
        if (frac < 0.12 || frac > 0.99) continue;
        const ls = [a, d, b, c]; // pts[i]→pts[i+1] の辺は、それぞれ a, d, b, c の線の上
        const sup = ls.map((l, k) => support(e, pts[k], pts[(k + 1) % 4], l.t));
        const minSup = Math.min(...sup);
        if (minSup < 0.5) continue;
        const o = orient(pts);
        const long = (dist(o[0], o[3]) + dist(o[1], o[2])) / 2, short = (dist(o[0], o[1]) + dist(o[3], o[2])) / 2;
        const dev = Math.log(long / short / (1 / ASPECT)); // カードの縦横比から、どれだけちがうか
        const shape = Math.exp(-(dev * dev) / (2 * 0.3 * 0.3));
        const score = (0.5 * minSup + 0.5 * (sup[0] + sup[1] + sup[2] + sup[3]) / 4) * shape * (0.6 + 0.4 * Math.sqrt(frac));
        if (!best || score > best.score) best = { score, corners: o };
      }
    }
    return best;
  }

  /* ---------- まっすぐにする（射影変換） ---------- */
  // 4組の点（from → to）から、変換の 3×3 行列（h33 = 1）を求める
  function homography(from, to) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = from[i], u = to[i].x, v = to[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let m = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
      if (Math.abs(A[m][c]) < 1e-12) return null;
      [A[c], A[m]] = [A[m], A[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
      }
    }
    const s = A.map((row, i) => row[n] / row[i]);
    return [s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7], 1];
  }

  const applyH = (H, x, y) => {
    const d = H[6] * x + H[7] * y + H[8];
    return { x: (H[0] * x + H[1] * y + H[2]) / d, y: (H[3] * x + H[4] * y + H[5]) / d };
  };

  // 元の画像（ImageData）の中の4つの角を、outW × outH の長方形にまっすぐ引きのばす
  function warp(src, corners, outW, outH) {
    const dst = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
    const H = homography(dst, corners); // 出力の点 → 元の点
    const out = new Uint8ClampedArray(outW * outH * 4);
    const { data, width: sw, height: sh } = src;
    if (H) {
      for (let y = 0; y < outH; y++) {
        for (let x = 0; x < outW; x++) {
          const p = applyH(H, x + 0.5, y + 0.5);
          const fx = Math.min(sw - 1, Math.max(0, p.x - 0.5)), fy = Math.min(sh - 1, Math.max(0, p.y - 0.5));
          const x0 = Math.floor(fx), y0 = Math.floor(fy);
          const x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
          const ax = fx - x0, ay = fy - y0;
          const o = (y * outW + x) * 4;
          for (let k = 0; k < 3; k++) {
            const top = data[(y0 * sw + x0) * 4 + k] * (1 - ax) + data[(y0 * sw + x1) * 4 + k] * ax;
            const bot = data[(y1 * sw + x0) * 4 + k] * (1 - ax) + data[(y1 * sw + x1) * 4 + k] * ax;
            out[o + k] = top * (1 - ay) + bot * ay;
          }
          out[o + 3] = 255;
        }
      }
    }
    return { data: out, width: outW, height: outH };
  }

  /* ---------- 見た目をととのえる ---------- */
  // 暗すぎる・明るすぎる・のっぺりした写真だけ、やさしく直す（やりすぎない）。img.data を書きかえる
  function enhance(img) {
    const d = img.data;
    const n = img.width * img.height;
    const hist = new Uint32Array(256);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const l = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
      hist[l]++; sum += l;
    }
    const mean = sum / n;
    const at = (q) => { let a = 0; for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= n * q) return v; } return 255; };
    const lo = at(0.02), hi = at(0.98);
    const info = { mean, lo, hi, changed: false };
    if (hi - lo < 12) return info; // ほぼ無地：触らない（ノイズが目立つため）
    // 1) 明るさの広がりが小さいときは、少しだけ広げる（半分だけ）
    const wantLo = Math.max(0, lo - 8), wantHi = Math.min(255, hi + 8);
    const stretch = hi - lo < 200 ? 0.5 : 0;
    // 2) 平均が暗い・明るいときは、ガンマで真ん中に少し近づける（半分だけ）
    let gamma = 1;
    if (mean < 90 || mean > 180) {
      const target = mean < 90 ? 0.4 : 0.6;
      gamma = Math.min(1.6, Math.max(0.6, Math.log(target) / Math.log(Math.max(1, Math.min(254, mean)) / 255)));
      gamma = 1 + (gamma - 1) * 0.5;
    }
    if (stretch === 0 && gamma === 1) return info;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const wide = Math.min(255, Math.max(0, ((v - wantLo) * 255) / Math.max(1, wantHi - wantLo)));
      const s = (v * (1 - stretch) + wide * stretch) / 255; // もとの明るさと半分ずつ混ぜる
      lut[v] = Math.pow(s, gamma) * 255;
    }
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] = lut[d[i * 4 + k]];
    info.changed = true;
    return info;
  }

  return { ASPECT, DETECT_SIDE, MIN_CONF, outSize, orient, centerCorners, isCardShaped, wholeCorners, detect, homography, applyH, warp, enhance };
})();
