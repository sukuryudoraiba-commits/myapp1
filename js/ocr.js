// 写真からカードの番号と名前を読み取る（Issue #37、docs/design.md 5.12）
// 読み取りは端末の中だけ（P2）。部品 vendor/tesseract/ は、読み取りを初めて使うときだけ読み込む（アプリを開いたときは読み込まない）。
// 外部へは何も取りにいかない（P3）：パスはすべてこのアプリの中のもの。
const CardOcr = (() => {
  const BASE = 'vendor/tesseract/';
  const NAME_MAX = 40;

  /* ---------- 読み取ったあとの文字の整理（画面や部品に関係しない関数） ---------- */
  // 全角を半角に、いろいろなハイフンを「-」に
  const normalize = (s) => String(s ?? '').normalize('NFKC').replace(/[‐‑‒–—―−ー－ｰ]/g, '-');

  // 数字のつもりで読みまちがえやすい文字を数字に（番号の数字の部分だけに使う）
  const DIGIT = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', '|': '1', S: '5', B: '8', Z: '2' };
  const toDigits = (s) => Array.from(s).map((c) => DIGIT[c] ?? c).join('');
  const DIGITISH = '0-9OoQDIl|SBZ';

  // 「QX-O12」→「QX-012」。最後の数字の並び（O・I・l などを含む）だけを直す。頭の文字は触らない
  function fixNo(raw) {
    const s = normalize(raw).trim();
    const m = /^(.*?)([0-9OoIl|]+)$/.exec(s);
    if (!m || !/[0-9]/.test(m[2])) return s; // 数字が1つも無い並び（例：Hello）は直さない
    return m[1] + toDigits(m[2]);
  }

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 番号ルールの頭の文字は、見まちがえやすい文字（Q と O など）も同じものとして探す。見つけたら、ルールの文字に直して使う
  const LOOKALIKE = ['O0QD', 'I1l|', 'S5', 'B8', 'Z2', 'U', 'V'];
  const prefixRe = (prefix) => Array.from(prefix).map((ch) => {
    const g = LOOKALIKE.find((x) => x.toLowerCase().includes(ch.toLowerCase()));
    return g && g.length > 1 ? `[${escRe(g)}${escRe(g.toLowerCase())}]` : escRe(ch);
  }).join('');
  const uniq =(a) => [...new Set(a)];

  // 番号の候補（前にあるほど有力）。rules は番号ルール（頭の文字・区切り・桁数・範囲）。
  // 1) ルールに合って範囲内 2) ルールに合うが範囲外 3) 「英字＋区切り＋数字」 4) 数字だけ
  function findNoCandidates(text, rules = [], ruleNo, shapes = []) {
    const t = normalize(text);
    const inRange = [], outRange = [], generic = [], digitsOnly = [];
    for (const r of rules || []) {
      const d = Math.max(1, Math.min(4, r.digits || 2));
      const head = r.prefix ? `${prefixRe(r.prefix)}[\\s-]*` : '(?<![0-9A-Za-z])';
      const re = new RegExp(`${r.prefix ? '(?<![A-Za-z])' : ''}${head}([${DIGITISH}]{1,${d}})(?![0-9A-Za-z])`, r.prefix ? 'gi' : 'g');
      for (const m of t.matchAll(re)) {
        if (!/[0-9]/.test(m[1]) && !r.prefix) continue;
        const n = parseInt(toDigits(m[1]), 10);
        if (!(n >= 0)) continue;
        const no = ruleNo(r, n);
        (n >= r.from && n <= r.to ? inRange : outRange).push(no);
      }
    }
    // 英字は大文字・小文字を区別せずに探し、大文字にそろえて返す（「Qx-012」→「QX-012」）。
    // 小文字だけの語（「ab-12」「ok-1」）は、学んだ形に合うときだけ入れる（文章の一部を番号にしない）
    const okCase = (raw) => raw !== raw.toLowerCase() || !!fixByShape(raw, shapes);
    for (const m of t.matchAll(/(?<![A-Za-z0-9])([A-Za-z]{1,3}[0-9OoIl|]{0,2})\s*-\s*([0-9OoIlSBZ|]{2,3})(?![0-9A-Za-z])/g)) {
      if (!/[0-9]/.test(m[2]) && !/[0-9]/.test(m[1])) continue;
      const raw = `${m[1]}-${toDigits(m[2])}`;
      if (okCase(raw)) generic.push(raw.replace(/^[A-Za-z]+/, (h) => h.toUpperCase()));
    }
    for (const m of t.matchAll(/(?<![A-Za-z])([A-Za-z]{1,6})([\s-]*)([0-9OoIl|]{1,4})(?![0-9A-Za-z])/g)) {
      if (!/[0-9]/.test(m[3]) && m[3].length < 2) continue;
      const raw = m[1] + (m[2].includes('-') ? '-' : '') + toDigits(m[3]);
      if (okCase(raw)) generic.push(raw.replace(/^[A-Za-z]+/, (h) => h.toUpperCase()));
    }
    for (const m of t.matchAll(/(?<![0-9A-Za-z-])([0-9]{1,4})(?![0-9A-Za-z])/g)) digitsOnly.push(m[1]);
    return uniq([...inRange, ...outRange, ...generic, ...digitsOnly]);
  }

  // カード名の候補：日本語の行から、文字の間の空白を取り除き、40字以内のいちばん長い行
  const JP = /[぀-ヿ㐀-鿿]/;
  // 名前らしさ：ひらがな・カタカナ・漢字の割合が高いときだけ「ふつうの日本語らしい」とみなす（飾り文字を読みまちがえた、記号・英字・数字まじりの文字列をはじく）
  const JP_G = /[぀-ヿ㐀-鿿]/g;
  function nameLike(text) {
    const chars = Array.from(String(text ?? '').normalize('NFKC').replace(/[\s　]+/g, ''));
    if (chars.length < 2) return false;
    const jp = (chars.join('').match(JP_G) || []).length;
    return jp / chars.length >= 0.8;
  }
  function findNameCandidate(text) {
    let best = '';
    for (const line of String(text ?? '').split(/\r?\n/)) {
      const s = line.normalize('NFKC').replace(/[\s　]+/g, '').replace(/[|_~`^<>{}\\]/g, '');
      if (!JP.test(s) || Array.from(s).length > NAME_MAX || !nameLike(s)) continue;
      if (Array.from(s).length > Array.from(best).length) best = s;
    }
    return best;
  }

  /* ---------- 場所をしぼって番号を読む（Issue #67、docs/design.md 5.12） ---------- */
  // 番号は左下のすみに とても小さく書かれている。画像全体を1回読むのではなく、すみを切り出して大きく・白黒にして読む。
  // 割合は 画像の幅・高さに対するもの。左下を先に、右下・左上も候補にする
  const REGIONS = [
    { key: 'bl', x0: 0, y0: 0.93, x1: 0.35, y1: 1 },
    { key: 'blb', x0: 0, y0: 0.95, x1: 0.35, y1: 1 }, // 絵柄が上にはみ出して写るときのために、せまい帯も
    { key: 'blc', x0: 0, y0: 0.96, x1: 0.4, y1: 0.995 },
    { key: 'bl2', x0: 0, y0: 0.9, x1: 0.4, y1: 1 },
    { key: 'bl3', x0: 0, y0: 0.92, x1: 0.5, y1: 0.995 },
    { key: 'bl4', x0: 0, y0: 0.87, x1: 0.45, y1: 1 },
    { key: 'br', x0: 0.55, y0: 0.92, x1: 1, y1: 1 },
    { key: 'tl', x0: 0, y0: 0, x1: 0.4, y1: 0.08 },
  ];
  const CROP_SCALE = 4; // 切り出しを 4 倍に拡大する
  const regions = (w, h) => REGIONS.map((r) => ({
    key: r.key,
    x: Math.round(r.x0 * w), y: Math.round(r.y0 * h),
    w: Math.max(1, Math.round((r.x1 - r.x0) * w)), h: Math.max(1, Math.round((r.y1 - r.y0) * h)),
  }));

  // 切り出して、拡大・白黒（しきい値は大津の方法）にした canvas。黒い字が白地に出る向きにそろえる
  function prepareCrop(src, rect, scale = CROP_SCALE) {
    const W = rect.w * scale, H = rect.h * scale, M = 16;
    const cv = document.createElement('canvas');
    cv.width = W + M * 2; cv.height = H + M * 2;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(src, rect.x, rect.y, rect.w, rect.h, M, M, W, H);
    const img = x.getImageData(0, 0, cv.width, cv.height);
    const d = img.data, n = cv.width * cv.height, hist = new Array(256).fill(0), g = new Uint8Array(n);
    for (let i = 0; i < n; i++) { g[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]); hist[g[i]]++; }
    let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = n - wB; if (!wF) break;
      sB += t * hist[t];
      const between = wB * wF * ((sB / wB) - ((sum - sB) / wF)) ** 2;
      if (between > best) { best = between; th = t; }
    }
    let dark = 0; for (let i = 0; i < n; i++) if (g[i] <= th) dark++;
    const invert = dark > n / 2; // 暗いほうが多い＝字が白・地が暗い → 反転して、黒い字にする
    // 背景が細かい絵柄のときは、全体で1つのしきい値だと字が消える。まわりの明るさ（局所の平均）より はっきり暗い点を字にする
    const cw = cv.width, ch = cv.height, R = Math.max(12, Math.round(H * 0.3));
    const I = new Float64Array((cw + 1) * (ch + 1)); // 積分画像（暗いほど大きい向きにそろえた明るさの合計）
    const dk = (i) => (invert ? 255 - g[i] : g[i]);
    for (let yy = 0; yy < ch; yy++) {
      let row = 0;
      for (let xx = 0; xx < cw; xx++) { row += dk(yy * cw + xx); I[(yy + 1) * (cw + 1) + xx + 1] = I[yy * (cw + 1) + xx + 1] + row; }
    }
    for (let yy = 0; yy < ch; yy++) {
      const y0 = Math.max(0, yy - R), y1 = Math.min(ch, yy + R + 1);
      for (let xx = 0; xx < cw; xx++) {
        const x0 = Math.max(0, xx - R), x1 = Math.min(cw, xx + R + 1);
        const mean = (I[y1 * (cw + 1) + x1] - I[y0 * (cw + 1) + x1] - I[y1 * (cw + 1) + x0] + I[y0 * (cw + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        const v0 = dk(yy * cw + xx);
        const i = yy * cw + xx;
        const v = (v0 < mean - Math.max(25, mean * 0.3) || v0 < 40) ? 0 : 255;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
      }
    }
    x.putImageData(img, 0, 0);
    return cv;
  }

  // 色のまま拡大した画像（白い文字が色つきの帯の上にあっても読めるように、白黒にしない）。
  // mode：'bright'＝まわりより明るい点を黒・ほかを白／'color'＝そのまま／'contrast'＝明るさのはばを広げる／'sat'＝彩度の低い画素（白い文字）を黒、ほかを白／'invert'＝白黒の反転
  function prepareColor(src, rect, mode = 'color', scale = CROP_SCALE) {
    const W = rect.w * scale, H = rect.h * scale, M = 16;
    const cv = document.createElement('canvas');
    cv.width = W + M * 2; cv.height = H + M * 2;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(src, rect.x, rect.y, rect.w, rect.h, M, M, W, H);
    if (mode === 'color') return cv;
    const img = x.getImageData(0, 0, cv.width, cv.height), d = img.data, n = cv.width * cv.height;
    if (mode === 'bright') {
      // 明るさ＝min(r,g,b)（色つきの帯は低く、白い文字は高い）。まわり（文字の高さの2倍ほど）の平均より はっきり明るい点を文字（黒）に、ほかは白にする
      const cw = cv.width, ch = cv.height, R = Math.max(12, Math.round(H * 0.2)), M = 16;
      const g = new Uint8Array(n), I = new Float64Array((cw + 1) * (ch + 1));
      let sum = 0;
      for (let i = 0; i < n; i++) { g[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); sum += g[i]; }
      if (sum / n > 205) { cv.skip = true; return cv; } // ほとんど白っぽい地（黒い字のふつうのカード）には、白い文字はない。読む時間をむだにしない
      for (let yy = 0; yy < ch; yy++) {
        let row = 0;
        for (let xx = 0; xx < cw; xx++) { row += g[yy * cw + xx]; I[(yy + 1) * (cw + 1) + xx + 1] = I[yy * (cw + 1) + xx + 1] + row; }
      }
      for (let yy = 0; yy < ch; yy++) {
        const y0 = Math.max(M, yy - R), y1 = Math.min(ch - M, yy + R + 1);
        for (let xx = 0; xx < cw; xx++) {
          const i = yy * cw + xx;
          let v = 255;
          if (xx >= M && xx < cw - M && yy >= M && yy < ch - M) { // 余白（白く足した部分）は文字にしない
            const x0 = Math.max(M, xx - R), x1 = Math.min(cw - M, xx + R + 1);
            const mean = (I[y1 * (cw + 1) + x1] - I[y0 * (cw + 1) + x1] - I[y1 * (cw + 1) + x0] + I[y0 * (cw + 1) + x0]) / ((x1 - x0) * (y1 - y0));
            if (g[i] > mean + 30 && g[i] > 110) v = 0;
          }
          d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255;
        }
      }
    } else if (mode === 'contrast') {
      const hist = new Array(256).fill(0);
      for (let i = 0; i < n; i++) hist[Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2])]++;
      let lo = 0, hi = 255, acc = 0;
      for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= n * 0.02) { lo = t; break; } }
      acc = 0;
      for (let t = 255; t >= 0; t--) { acc += hist[t]; if (acc >= n * 0.02) { hi = t; break; } }
      const span = Math.max(1, hi - lo);
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] = Math.max(0, Math.min(255, ((d[i * 4 + k] - lo) * 255) / span));
    } else if (mode === 'sat') {
      for (let i = 0; i < n; i++) {
        const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        const sat = mx ? (mx - mn) / mx : 0;
        const v = (sat < 0.25 && mx > 150) ? 0 : 255; // 彩度が低く明るい＝白い文字
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
      }
    } else if (mode === 'invert') {
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) d[i * 4 + k] = 255 - d[i * 4 + k];
    }
    x.putImageData(img, 0, 0);
    return cv;
  }
  const PREPS = ['bright', 'color', 'contrast', 'sat', 'invert']; // この順にためす。bright＝まわりより明るい点だけを文字にする（色つきの帯の上の白い文字）
  const MAX_READS = 12; // 1枚で読む回数の上限

  // 単語ごとの確からしさ（0〜100）の平均。日本語をふくむ単語だけ数える。単語の情報がなければ null
  function nameConfidence(words) {
    const ws = (words || []).filter((w) => w && JP.test(String(w.text || '')) && Number.isFinite(w.confidence));
    if (!ws.length) return null;
    return ws.reduce((a, w) => a + w.confidence, 0) / ws.length;
  }
  const NAME_CONF_MIN = 70;

  // 番号の形：同じ棚の番号（例「E1-01」「E1-22」）から、頭の文字（「E1-」）と数字のけた数を学ぶ。多い形が先
  function learnShapes(nos) {
    const count = new Map();
    for (const no of nos || []) {
      const m = /^([A-Z]{1,3}[0-9]{0,2}-)([0-9]{2,3})$/.exec(normalize(no).trim());
      if (!m) continue;
      const k = `${m[1]}|${m[2].length}`;
      count.set(k, (count.get(k) || 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => { const [prefix, d] = k.split('|'); return { prefix, digits: Number(d) }; });
  }

  // 読みまちがえやすい文字の仲間（同じ仲間なら、形に合う方へ直してよい）
  const CONFUSE = ['CEG', 'O0QD', 'I1Ll|', 'S5', 'B8', 'Z2', 'UV'].map((g) => g + g.toLowerCase());
  const sameGroup = (a, b) => CONFUSE.some((g) => g.includes(a) && g.includes(b));

  // 読み取りのゆれを、学んだ形に合う方へ直す。「C1-0l」→「E1-01」。合う形がなければ null
  function fixByShape(raw, shapes) {
    const s = normalize(raw).replace(/\s+/g, '');
    if (!s) return null;
    const hy = s.indexOf('-');
    const flat = s.replace(/-/g, '');
    for (const sh of shapes || []) {
      const head = sh.prefix.slice(0, -1); // ハイフンをのぞいた頭の部分
      if (flat.length !== head.length + sh.digits) continue;
      if (hy >= 0 && hy !== head.length) continue;
      let out = '', ok = true;
      for (let i = 0; i < head.length && ok; i++) {
        const c = flat[i], e = head[i];
        if (c.toUpperCase() === e || sameGroup(c, e)) out += e; else ok = false;
      }
      if (!ok) continue;
      const tail = toDigits(flat.slice(head.length));
      if (!/^[0-9]+$/.test(tail)) continue;
      return sh.prefix + tail;
    }
    return null;
  }

  // 番号として受け入れる形：英大文字1〜3＋数字0〜2けた＋ハイフン＋数字2〜3けた（Issue #70）
  const STRICT_NO = /^[A-Z]{1,3}[0-9]{0,2}-[0-9]{2,3}$/;
  const isStrictNo = (no) => STRICT_NO.test(normalize(no).trim());

  // 切り出しを読んだ文字から、番号らしいものを選ぶ。texts は読んだ文字の並び（左下が先）。
  // 得点：形に合わせて直せた=10／ふつうの形（英字1〜3＋数字0〜2＋ハイフン＋数字2〜3けた）=6（形を学んだあとは4）／それ以外は選ばない。レアリティも読めたら+1
  // Issue #91：形に合わせて直せなかった「ふつうの形」だけの番号は、1回だけ読めたものは採らない（まちがった番号より、空のほうがよい）。
  //   ちがう読み方（枠か前処理がちがう）で2回以上同じ番号に読めたとき、またはレアリティも読めたときだけ入れる。戻り値の count は、その番号が読めた回数
  function pickNo(texts, shapes = [], bonus = []) {
    const cands = [];
    const add = (no, rarity, score, order) => {
      cands.push({ no, rarity, score: score + (rarity ? 1 : 0) + (bonus[order] || 0) - order * 0.01, order, strict: score < 7 });
    };
    const reads = (no) => new Set(cands.filter((c) => c.no === no).map((c) => c.order)).size;
    const finalize = () => {
      let best = null;
      for (const c of cands) {
        const count = reads(c.no);
        if (c.strict && count < 2 && !c.rarity) continue;
        if (!best || c.score > best.score) best = { no: c.no, rarity: c.rarity, score: c.score, count };
      }
      return best;
    };
    (texts || []).forEach((raw, order) => {
      const t = normalize(raw).replace(/[^A-Za-z0-9\-|\s]/g, ' ');
      // 1) 数字がちゃんと数字で読めたもの（レアリティが空白なしで続いても可：「E1-01PR」）
      // 2) 数字を読みまちがえていそうなもの（O・I・l など）。こちらのレアリティは、空白で区切られたものだけ
      const re1 = /(?<![A-Za-z0-9])([A-Za-z]{1,3}[0-9OoIl|]{0,2})\s*-\s*([0-9]{2,3})(?:\s*([A-Z]{1,3})(?![A-Za-z0-9])|(?![0-9A-Za-z]))/g;
      const re2 = /(?<![A-Za-z0-9])([A-Za-z]{1,3}[0-9OoIl|]{0,2})\s*-\s*([0-9OoIlSBZ|]{2,3})(?![0-9A-Za-z])(?:\s+([A-Z]{1,3})(?![A-Za-z0-9]))?/g;
      for (const m of [...t.matchAll(re1), ...t.matchAll(re2)]) {
        const rawNo = `${m[1]}-${m[2]}`;
        const fixed = fixByShape(rawNo, shapes);
        if (fixed) { add(fixed, m[3] || '', 10, order); continue; }
        const plain = `${m[1].toUpperCase()}-${toDigits(m[2])}`;
        if (!STRICT_NO.test(plain)) continue; // きびしい形に合わないもの（F9・S4・4 など）は入れない（空のほうがよい）
        const mixed = /[A-Z][a-z]+[A-Z]/.test(m[1]) ? 1.5 : 0; // 「QxX」のような大文字・小文字のまざり方は、読みまちがいの印
        add(plain, m[3] || '', (shapes.length ? 4 : 6) - mixed, order);
      }
      // ハイフンが読めなかったとき（「E101」）は、学んだ形があるときだけ直せる
      if (shapes.length) {
        const toks = t.split(/\s+/).filter(Boolean);
        toks.forEach((tok, i) => {
          if (!/^[A-Za-z0-9|]{3,6}$/.test(tok)) return;
          const fixed = fixByShape(tok, shapes);
          if (!fixed) return;
          const next = toks[i + 1];
          add(fixed, next && /^[A-Z]{1,3}$/.test(next) ? next : '', 7, order);
        });
      }
    });
    return finalize();
  }

  /* ---------- 読み取り（部品は、はじめて使うときだけ読み込む） ---------- */
  let loading = null;
  function loadLib() {
    if (window.Tesseract) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = BASE + 'tesseract.min.js';
        s.onload = () => resolve();
        s.onerror = () => { loading = null; s.remove(); reject(new Error('読み取りの部品を読み込めませんでした')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  // 部品を うらで先に用意しておく（Issue #48）。使い終わった部品も、次のために取っておく（2回目からは すぐ読める）
  let spare = null; // 用意した部品の Promise
  let onLog = () => {};
  const makeWorker = () => Tesseract.createWorker(['eng', 'jpn'], 1, {
    workerPath: BASE + 'worker.min.js',
    corePath: BASE,
    langPath: BASE + 'lang',
    workerBlobURL: false,
    logger: (m) => onLog(m),
  });
  let active = 0; // 読み取り中の数（読み取り中は、新しい部品を用意しない）
  function warm() {
    if (!spare && !active) {
      const p = loadLib().then(makeWorker);
      spare = p;
      p.catch(() => { if (spare === p) spare = null; });
    }
    return spare || Promise.resolve(null);
  }

  // session = { cancelled, worker }。onStatus(文字, 0〜1)
  // 戻り値 { text（画像全体の文字）, no, rarity（すみから読んだ番号・レアリティ。なければ空）}。hints.shapes は learnShapes の結果
  async function recognize(image, session, onStatus, hints = {}) {
    if (window.__ocrFake) return window.__ocrFake; // （テスト用：読み取りの結果を決めた値にする。例 { no: '', text: 'Qx-012' }）
    active++;
    try { return await run(image, session, onStatus, hints); } finally { active--; }
  }
  let preferBright = false; // 直前のカードが bright で読めたか
  // すみを読む（左下のいくつかの枠を順に。形に合う番号が読めたら、そこでやめる）
  async function readCorners(worker, image, session, shapes) {
    const src = image instanceof Blob ? await createImageBitmap(image) : image;
    const scale = src.height > 1500 ? 2 : CROP_SCALE; // 元の写真からつくった高解像度の画像（長い辺 2200px）は、2倍で十分な細かさ（Issue #91）
    const texts = [];
    try {
      // 左下の候補の枠を、4倍に拡大して「まばらな文字」モード（11）で読む。1周目：どの枠も bright と color。2周目：のこりの前処理。全部で MAX_READS 回まで
      if (session.cancelled) throw new Error('cancelled');
      await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789- ', tessedit_pageseg_mode: '11' });
      const all = regions(src.width, src.height);
      const rects = ['bl', 'bl2', 'bl4', 'blc'].map((k) => all.find((r) => r.key === k)); // きっちり→広め。切り抜きが少しずれても番号が入るように
      const plan = [];
      // 黒い字のふつうのカードは color の1回で終わる。白い文字は次の bright で読む。前のカードが bright で読めたときは、同じデザインが続くと考えて bright を先に
      for (const r of rects) for (const m of preferBright ? ['bright', 'color'] : ['color', 'bright']) plan.push([r, m]);
      for (const r of rects) for (const m of PREPS.slice(2)) plan.push([r, m]);
      for (const [rect, mode] of plan.slice(0, MAX_READS)) {
        if (session.cancelled) throw new Error('cancelled');
        const cvs = prepareColor(src, rect, mode, scale);
        if (cvs.skip) continue;
        const { data } = await worker.recognize(cvs);
        cvs.width = cvs.height = 1; // 大きい切り出しはすぐ手放す
        texts.push(data.text || '');
        const p = pickNo(texts, shapes);
        if (p && (p.score >= 10 || (!shapes.length && p.rarity && p.score >= 6))) { preferBright = mode === 'bright'; break; } // 形に合う番号、または形を学んでいないときは「ふつうの形の番号＋レアリティ」が読めた（読んだ順の小さな減点で 7 を下回っても止める）
      }
    } finally {
      // 閉じたあとのワーカーには送らない（中の postMessage が null になってエラーになる）
      if (!session.cancelled) await worker.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '3' }).catch(() => {});
      if (src.close) src.close();
    }
    const best = pickNo(texts, shapes);
    if (best && !best.rarity) { // レアリティが読めなかったときは、同じ番号を読んだほかの読みから補う
      const other = texts.map((t, i) => pickNo([t], shapes)).find((p) => p && p.no === best.no && p.rarity);
      if (other) best.rarity = other.rarity;
    }
    return best;
  }
  async function run(image, session, onStatus, hints) {
    const PREP = '読み取りの準備をしています（はじめてだけ少し時間がかかります）';
    onStatus(PREP, 0);
    const ready = spare;
    spare = null; // この読み取りが使っている間は、ほかには渡さない
    onLog = (m) => {
      if (session.cancelled) return;
      if (m.status === 'recognizing text') onStatus('読み取り中…', m.progress);
      else onStatus(PREP, m.progress || 0);
    };
    await loadLib();
    if (session.cancelled) { if (ready) ready.then((w) => w.terminate()).catch(() => {}); throw new Error('cancelled'); }
    const worker = await (ready || makeWorker());
    session.worker = worker;
    if (session.cancelled) { await worker.terminate(); throw new Error('cancelled'); }
    try {
      onStatus('読み取り中…', 0);
      if (session.cancelled) throw new Error('cancelled');
      const { data } = await worker.recognize(image);
      if (session.cancelled) throw new Error('cancelled');
      let corner = null;
      // すみは、あれば元の写真からつくった高解像度の画像（hints.corner）から読む。全体の文字は今までの大きさの画像で
      try { corner = await readCorners(worker, hints.corner || image, session, hints.shapes || []); } catch (e) { if (session.cancelled) throw e; }
      if (session.cancelled) throw new Error('cancelled');
      if (!spare) { spare = Promise.resolve(worker); session.worker = null; } // 次のために取っておく
      const words = data.words || (data.blocks || []).flatMap((bl) => (bl.paragraphs || []).flatMap((pa) => (pa.lines || []).flatMap((l) => l.words || [])));
      return { text: data.text || '', no: corner?.no || '', rarity: corner?.rarity || '', nameConf: nameConfidence(words) };
    } finally {
      if (session.worker) { session.worker = null; worker.terminate().catch(() => {}); }
    }
  }

  function cancel(session) {
    session.cancelled = true;
    if (session.worker) { session.worker.terminate().catch(() => {}); session.worker = null; }
  }

  return { normalize, fixNo, findNoCandidates, findNameCandidate, nameLike, regions, prepareCrop, prepareColor, nameConfidence, isStrictNo, NAME_CONF_MIN, learnShapes, fixByShape, pickNo, recognize, cancel, warm };
})();
