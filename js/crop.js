/* 画像の編集（表紙・アイコン・カードの写真）：枠の中で、指で動かす・2本の指かスライダーで大きさと角度（360度）を変える。
   開いているシートの上に重ねて出すので、編集中の内容は消えない。計算はすべて端末の中（P2）。
   CropUi.open(blob か canvas, { aspect, round, title, out: [幅, 高さ], at }) → { at, blob } か、やめたら null
   at = { z, x, y, r }：z は大きさ（1＝まっすぐのとき枠いっぱい）、x・y は中心からのずれ（枠の幅・高さに対する割合）、r は角度（度。右回り。-180〜180）。
   あとからやり直すときに渡す。計算の長さの単位は「枠の高さ＝1」 */
const CropUi = (() => {
  let cur = null;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const load = (blob) => new Promise((resolve, reject) => {
    if (blob.getContext) { resolve(blob); return; }
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を読み込めませんでした。ほかの画像を選んでみてください')); };
    img.src = url;
  });
  const wrap = (r) => { const v = ((r + 180) % 360 + 360) % 360 - 180; return v === -180 ? 180 : v; };
  const turn = (x, y, deg) => { const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return [x * c - y * s, x * s + y * c]; };
  const box = (w, h, deg) => { const t = deg * Math.PI / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)); return [w * c + h * s, w * s + h * c]; }; // 回した四角を囲む四角
  const cover = (c) => Math.max(c.aspect / c.w, 1 / c.h); // まっすぐのとき、枠いっぱいになる倍率
  // 今の角度で、枠いっぱいになる大きさ（すき間なし）・全体が入る大きさ
  const fillZ = (c, r = c.r) => { const [fw, fh] = box(c.aspect, 1, r); return Math.max(fw / c.w, fh / c.h) / cover(c); };
  const fitZ = (c) => { const [bw, bh] = box(c.w, c.h, c.r); return Math.min(c.aspect / bw, 1 / bh) / cover(c); };
  const isFull = (c) => c.z >= fillZ(c) - 1e-3;
  function state(img, aspect, at) {
    const blur = document.createElement('canvas'); // 小さくしてから広げると、ぼける
    blur.width = blur.height = 14;
    const bg = blur.getContext('2d'); bg.fillStyle = '#fff'; bg.fillRect(0, 0, 14, 14); bg.drawImage(img, 0, 0, 14, 14);
    const c = { img, blur, aspect, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, z: num(at?.z, 1), x: num(at?.x, 0), y: num(at?.y, 0), r: wrap(num(at?.r, 0)) };
    c.max = Math.max(5, c.z * 2);
    c.min = Math.min(c.z, Math.min(aspect, 1) / Math.hypot(c.w, c.h) / cover(c) * 0.6); // どの角度でも全体が入り、もう少し小さくもできる
    return c;
  }
  // 枠から画像が出ていかない・すき間が勝手にできない範囲におさめる
  function clamp(c) {
    c.z = Math.min(c.max, Math.max(c.min, c.z));
    const k = cover(c) * c.z, lim = (v, m) => Math.min(m, Math.max(-m, v));
    if (isFull(c)) { // 枠いっぱいのとき：どの角度でも、すき間ができないところまで
      const [fw, fh] = box(c.aspect, 1, c.r);
      const [u, v] = turn(c.x * c.aspect, c.y, -c.r);
      const [x, y] = turn(lim(u, Math.max(0, c.w * k - fw) / 2), lim(v, Math.max(0, c.h * k - fh) / 2), c.r);
      c.x = x / c.aspect; c.y = y;
    } else {
      const [bw, bh] = box(c.w * k, c.h * k, c.r);
      c.x = lim(c.x, Math.abs(bw / c.aspect - 1) / 2); c.y = lim(c.y, Math.abs(bh - 1) / 2);
    }
  }
  function paint(c, cv) {
    const W = cv.width, H = cv.height, g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    if (!isFull(c)) { // 小さくした・回したときにできるすき間は、同じ画像をぼかしてうめる
      const b = cover(c) * H * 1.15;
      g.globalAlpha = 0.55;
      g.drawImage(c.blur, (W - c.w * b) / 2, (H - c.h * b) / 2, c.w * b, c.h * b);
      g.globalAlpha = 1;
    }
    const k = cover(c) * c.z * H, w = c.w * k, h = c.h * k;
    g.save();
    g.translate(W / 2 + c.x * W, H / 2 + c.y * H);
    g.rotate(c.r * Math.PI / 180);
    g.drawImage(c.img, -w / 2, -h / 2, w, h);
    g.restore();
  }
  function draw() {
    clamp(cur); paint(cur, cur.cv);
    const r = cur.el.querySelector('#cut-zoom'), d = cur.el.querySelector('#cut-rot'), deg = Math.round(cur.r);
    r.value = String(Math.log(cur.z));
    r.setAttribute('aria-valuetext', `${Math.round(cur.z * 100)}%`);
    d.value = String(deg); d.setAttribute('aria-valuetext', `${deg}度`);
    cur.el.querySelector('#cut-deg').textContent = `${deg}°`;
  }
  // 画面の点 (px, py)（枠の中心からの割合）を動かさずに、大きさと角度を変える
  function change(z, r, px = 0, py = 0) {
    const c = cur, n = Math.min(c.max, Math.max(c.min, z)), q = n / c.z;
    const [x, y] = turn((c.x - px) * c.aspect * q, (c.y - py) * q, r - c.r);
    c.x = px + x / c.aspect; c.y = py + y; c.z = n; c.r = wrap(r);
    draw();
  }
  // スライダーやボタンで回す：枠いっぱいだった画像は、回してもすき間ができないように大きさを合わせる
  function rotateTo(r) { const c = cur; change(isFull(c) ? c.z / fillZ(c) * fillZ(c, r) : c.z, r); }
  /* カードの写真用：見つけた4つの角（左上・右上・右下・左下）に枠を合わせる at と、その逆 */
  function fromQuad(q, w, h, aspect) {
    const mid = (a) => q.reduce((t, p) => t + p[a], 0) / 4;
    const vx = (q[1].x - q[0].x + q[2].x - q[3].x) / 2, vy = (q[1].y - q[0].y + q[2].y - q[3].y) / 2;
    const ux = (q[3].x - q[0].x + q[2].x - q[1].x) / 2, uy = (q[3].y - q[0].y + q[2].y - q[1].y) / 2;
    const k = (aspect / Math.hypot(vx, vy) + 1 / Math.hypot(ux, uy)) / 2, r = -Math.atan2(vy, vx) * 180 / Math.PI;
    const [x, y] = turn((w / 2 - mid('x')) * k, (h / 2 - mid('y')) * k, r);
    return { z: k / cover({ w, h, aspect }), x: x / aspect, y, r };
  }
  function toQuad(at, w, h, aspect) {
    const k = cover({ w, h, aspect }) * at.z;
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
      const [x, y] = turn((a / 2 - at.x) * aspect, b / 2 - at.y, -at.r);
      return { x: w / 2 + x / k, y: h / 2 + y / k };
    });
  }
  // 画面を出さずに、at のとおりの画像（canvas）を作る
  function render(img, at, w, h) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    paint(state(img, w / h, at), cv);
    return cv;
  }
  function finish(v) {
    if (!cur) return;
    const c = cur; cur = null;
    document.removeEventListener('keydown', c.onKey, true);
    c.el.remove();
    histSync();
    c.back?.focus?.();
    c.done(v);
  }
  async function open(blob, { aspect = 1, round = false, title = '画像', out = [720, 720], at = null } = {}) {
    const img = await load(blob);
    finish(null);
    return new Promise((done) => {
      const el = document.createElement('div');
      el.id = 'cutter';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'cut-title');
      el.innerHTML = `<div class="cutbox">
        <h3 id="cut-title">${esc(title)}の位置・大きさ・角度</h3>
        <div class="cutstage"><canvas id="cut-cv" class="${round ? 'round' : ''}" tabindex="0" role="img" aria-label="切り取る範囲。指で動かせます。矢印キーでも動きます"></canvas></div>
        <p class="cuthint">1本の指で動かす・2本の指で大きさと角度</p>
        <label class="cutzoom"><span aria-hidden="true">小</span><input type="range" id="cut-zoom" step="any" aria-label="大きさ"><span aria-hidden="true">大</span></label>
        <label class="cutzoom"><span>角度</span><input type="range" id="cut-rot" min="-180" max="180" step="1" aria-label="角度"><output id="cut-deg">0°</output></label>
        <div class="cutquick turns"><button type="button" class="btn" data-cut="r-1" aria-label="左に1度回す">−1°</button><button type="button" class="btn" data-cut="r1" aria-label="右に1度回す">＋1°</button><button type="button" class="btn" data-cut="r90">90°回す</button></div>
        <div class="cutquick"><button type="button" class="btn" data-cut="fit">全体を入れる</button><button type="button" class="btn" data-cut="fill">枠いっぱい</button></div>
        <div class="cutbar"><button type="button" class="btn" data-cut="no">やめる</button><button type="button" class="btn primary" data-cut="ok">決定</button></div>
      </div>`;
      const cv = el.querySelector('#cut-cv');
      cv.width = Math.round(720 * Math.min(1, aspect)); cv.height = Math.round(cv.width / aspect);
      cv.style.setProperty('--r', String(aspect));
      const c = cur = Object.assign(state(img, aspect, at), { el, cv, done, pts: new Map(), back: document.activeElement });
      const zoom = el.querySelector('#cut-zoom');
      zoom.min = Math.log(c.min).toFixed(3); zoom.max = Math.log(c.max).toFixed(3);
      zoom.addEventListener('input', () => change(Math.exp(Number(zoom.value)), c.r));
      el.querySelector('#cut-rot').addEventListener('input', (e) => { // まっすぐ（0・90・180度）の近くでは、ぴたりと止まる
        const v = Number(e.target.value), near = Math.round(v / 90) * 90;
        rotateTo(Math.abs(v - near) <= 2 ? near : v);
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation(); // 下のシートの操作にしない
        const a = e.target.closest('[data-cut]')?.dataset.cut;
        if (a === 'no') finish(null);
        else if (a === 'fit' || a === 'fill') { c.x = c.y = 0; c.z = a === 'fit' ? fitZ(c) : fillZ(c); draw(); }
        else if (/^r/.test(a || '')) rotateTo(c.r + Number(a.slice(1)));
        else if (a === 'ok') {
          // 画像ができてから閉じる（閉じた直後に「保存」を押しても、前の画像で保存されないように）
          clamp(c);
          e.target.closest('button').disabled = true;
          const round4 = (v) => Math.round(v * 1e4) / 1e4;
          const at2 = { z: round4(c.z), x: round4(c.x), y: round4(c.y), r: round4(c.r) };
          const o = document.createElement('canvas'); [o.width, o.height] = out;
          paint(c, o);
          o.toBlob((b) => { if (cur !== c) return; if (!b) toast('画像を作れませんでした'); finish(b && { at: at2, blob: b }); }, 'image/jpeg', 0.88);
        }
      });
      // 指の位置（枠の中心からの割合）
      const pos = (p) => { const r = cv.getBoundingClientRect(); return { x: (p.x - r.left) / r.width - 0.5, y: (p.y - r.top) / r.height - 0.5, r }; };
      const grip = () => { // 今さわっている指のまん中と、2本の間の長さ
        const a = [...c.pts.values()].slice(0, 2), q = a.length > 1 ? a[1] : a[0];
        return { m: pos({ x: (a[0].x + q.x) / 2, y: (a[0].y + q.y) / 2 }), d: Math.hypot(a[0].x - q.x, a[0].y - q.y), t: Math.atan2(q.y - a[0].y, q.x - a[0].x) * 180 / Math.PI };
      };
      cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture?.(e.pointerId); c.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.twist = 0; });
      cv.addEventListener('pointermove', (e) => {
        if (!c.pts.has(e.pointerId)) return;
        const a = grip();
        c.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const b = grip();
        c.x += b.m.x - a.m.x; c.y += b.m.y - a.m.y;
        if (c.pts.size > 1 && a.d > 0) {
          const t = wrap(b.t - a.t);
          c.twist += t; // 大きさを変えるだけのつもりのとき、少しの傾きでは回さない
          change(c.z * b.d / a.d, Math.abs(c.twist) > 6 ? c.r + t : c.r, b.m.x, b.m.y);
        } else draw();
      });
      for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, (e) => c.pts.delete(e.pointerId));
      cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos({ x: e.clientX, y: e.clientY }); change(c.z * Math.exp(-e.deltaY * 0.0015), c.r, p.x, p.y); }, { passive: false });
      cv.addEventListener('keydown', (e) => {
        const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
        if (d) { e.preventDefault(); c.x += d[0]; c.y += d[1]; draw(); }
      });
      c.onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(null); } };
      document.addEventListener('keydown', c.onKey, true);
      document.body.append(el);
      draw(); cv.focus({ preventScroll: true });
      histSync();
    });
  }
  return { open, render, fromQuad, toQuad, isOpen: () => !!cur, close: () => finish(null) };
})();

/* 表紙・アイコンの画像を選ぶ・直す。元の画像（長い辺 1280px まで）も端末に残すので、あとから何度でもやり直せる */
const CUT = { cover: { aspect: 3 / 4, out: [720, 960], title: '表紙の画像' }, icon: { aspect: 1, round: true, out: [320, 320], title: 'アイコンの画像' } };
function addPending(kind, blob) {
  const id = 'img' + uid() + Math.random().toString(36).slice(2, 5);
  pendingImages[id] = { id, kind, blob, url: URL.createObjectURL(blob) };
  return id;
}
// 保存していない画像のうち、この見た目（表紙・アイコンなど）が使うもの
const pendingOf = (...looks) => [...new Set(looks.filter((x) => x?.type === 'image').flatMap((x) => [x.value, x.src]))].map((id) => pendingImages[id]).filter(Boolean);
// 新しく選んだ画像を切り取る。やめたら null
async function cutNew(kind, file, type = 'cover') {
  const src = await makeImageBlob(file, type, 1280); // type 'photo'：スマホの写真（HEIC など）も受け付ける
  const c = CUT[kind], r = await CropUi.open(src, c);
  if (!r) return null;
  return { type: 'image', value: addPending(kind, r.blob), src: addPending(kind, src), crop: r.at };
}
// 今の画像の位置・大きさ・角度を直す。元の画像がない古いデータは、今の画像を元として使う
async function cutAgain(kind, look) {
  if (look?.type !== 'image') return null;
  const has = look.src && (pendingImages[look.src]?.blob || assetBlobs.get(look.src));
  const src = has ? look.src : look.value;
  const blob = pendingImages[src]?.blob || assetBlobs.get(src);
  if (!blob) { toast('画像が見つかりません。もう一度選んでください'); return null; }
  const c = CUT[kind], r = await CropUi.open(blob, { ...c, at: has ? look.crop : null });
  if (!r) return null;
  return { type: 'image', value: addPending(kind, r.blob), src, crop: r.at };
}

// 保存してあるカードの写真を直す（表紙と同じ画面）。元の写真は残していないので、今の写真の中で直す
async function cutCardPhoto() {
  const c = cardById(detailId), blob = c?.photo && assetBlobs.get(c.photo);
  if (!blob) { toast('写真が見つかりません。もう一度入れてください'); return; }
  const s = CardFit.outSize(520);
  const r = await CropUi.open(blob, { aspect: s.w / s.h, title: 'カードの写真', out: [s.w, s.h] });
  const now = r && cardById(c.id);
  if (!now) return;
  await saveCard(now, { id: 'ph' + uid(), blob: r.blob });
  render();
  reopenCard();
  toast('写真を直しました');
}
