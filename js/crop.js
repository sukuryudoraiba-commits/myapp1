/* 画像の切り取り（表紙・アイコン）：枠の中で、指で動かす・2本指かスライダーで大きさを変える。
   開いているシートの上に重ねて出すので、編集中の内容は消えない。計算はすべて端末の中（P2）。
   CropUi.open(blob, { aspect, round, title, out: [幅, 高さ], at }) → { at, blob } か、やめたら null
   at = { z, x, y }：z は大きさ（1＝枠いっぱい）、x・y は中心からのずれ（枠の幅・高さに対する割合）。あとからやり直すときに渡す */
const CropUi = (() => {
  let cur = null;
  const MAX = 5;
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const load = (blob) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を読み込めませんでした。ほかの画像を選んでみてください')); };
    img.src = url;
  });
  const cover = (c) => Math.max(c.aspect / c.w, 1 / c.h); // 枠の高さを1としたとき、枠いっぱいになる倍率
  const fit = (c) => Math.min(c.aspect / c.w, 1 / c.h); // 全体が入る倍率
  const minZ = (c) => (fit(c) / cover(c)) * 0.5; // 全体が入る大きさの、さらに半分まで小さくできる
  // 枠から画像が出ていかない・すき間が勝手にできない範囲におさめる
  function clamp(c) {
    c.z = Math.min(MAX, Math.max(minZ(c), c.z));
    const k = cover(c) * c.z;
    const mx = Math.abs(c.w * k / c.aspect - 1) / 2, my = Math.abs(c.h * k - 1) / 2;
    c.x = Math.min(mx, Math.max(-mx, c.x));
    c.y = Math.min(my, Math.max(-my, c.y));
  }
  function paint(c, cv) {
    const W = cv.width, H = cv.height, g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    const k = cover(c) * c.z * H, w = c.w * k, h = c.h * k;
    if (w < W - 0.5 || h < H - 0.5) { // 画像を小さくしてできるすき間は、同じ画像をぼかしてうめる
      const b = cover(c) * H * 1.15;
      g.globalAlpha = 0.55;
      g.drawImage(c.blur, (W - c.w * b) / 2, (H - c.h * b) / 2, c.w * b, c.h * b);
      g.globalAlpha = 1;
    }
    g.drawImage(c.img, (W - w) / 2 + c.x * W, (H - h) / 2 + c.y * H, w, h);
  }
  function draw() {
    clamp(cur); paint(cur, cur.cv);
    const r = cur.el.querySelector('#cut-zoom');
    r.value = String(Math.log(cur.z));
    r.setAttribute('aria-valuetext', `${Math.round(cur.z * 100)}%`);
  }
  // 画面の点 (px, py)（枠の中心からの割合）を動かさずに、大きさを変える
  function zoomTo(z, px = 0, py = 0) {
    const c = cur, n = Math.min(MAX, Math.max(minZ(c), z)), r = n / c.z;
    c.x = px - (px - c.x) * r; c.y = py - (py - c.y) * r; c.z = n;
    draw();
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
    const blur = document.createElement('canvas'); // 小さくしてから広げると、ぼける
    blur.width = blur.height = 14;
    const bg = blur.getContext('2d'); bg.fillStyle = '#fff'; bg.fillRect(0, 0, 14, 14); bg.drawImage(img, 0, 0, 14, 14);
    return new Promise((done) => {
      const el = document.createElement('div');
      el.id = 'cutter';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'cut-title');
      el.innerHTML = `<div class="cutbox">
        <h3 id="cut-title">${esc(title)}の位置と大きさ</h3>
        <div class="cutstage"><canvas id="cut-cv" class="${round ? 'round' : ''}" tabindex="0" role="img" aria-label="切り取る範囲。指で動かせます。矢印キーでも動きます"></canvas></div>
        <p class="cuthint">1本の指で動かす・2本の指で大きさを変える</p>
        <label class="cutzoom"><span aria-hidden="true">小</span><input type="range" id="cut-zoom" step="any" aria-label="大きさ"><span aria-hidden="true">大</span></label>
        <div class="cutquick"><button type="button" class="btn" data-cut="fit">全体を入れる</button><button type="button" class="btn" data-cut="fill">枠いっぱい</button></div>
        <div class="cutbar"><button type="button" class="btn" data-cut="no">やめる</button><button type="button" class="btn primary" data-cut="ok">決定</button></div>
      </div>`;
      const cv = el.querySelector('#cut-cv');
      cv.width = Math.round(720 * Math.min(1, aspect)); cv.height = Math.round(cv.width / aspect);
      cv.style.setProperty('--r', String(aspect));
      const c = cur = { el, cv, img, blur, w: img.naturalWidth, h: img.naturalHeight, aspect, done, pts: new Map(), back: document.activeElement, z: num(at?.z, 1), x: num(at?.x, 0), y: num(at?.y, 0) };
      const zoom = el.querySelector('#cut-zoom');
      zoom.min = Math.log(minZ(c)).toFixed(3); zoom.max = Math.log(MAX).toFixed(3);
      zoom.addEventListener('input', () => zoomTo(Math.exp(Number(zoom.value))));
      el.addEventListener('click', (e) => {
        e.stopPropagation(); // 下のシートの操作にしない
        const a = e.target.closest('[data-cut]')?.dataset.cut;
        if (a === 'no') finish(null);
        else if (a === 'fit' || a === 'fill') { c.x = c.y = 0; c.z = a === 'fit' ? fit(c) / cover(c) : 1; draw(); }
        else if (a === 'ok') {
          // 画像ができてから閉じる（閉じた直後に「保存」を押しても、前の画像で保存されないように）
          clamp(c);
          e.target.closest('button').disabled = true;
          const round4 = (v) => Math.round(v * 1e4) / 1e4;
          const at2 = { z: round4(c.z), x: round4(c.x), y: round4(c.y) };
          const o = document.createElement('canvas'); [o.width, o.height] = out;
          paint(c, o);
          o.toBlob((b) => { if (cur !== c) return; if (!b) toast('画像を作れませんでした'); finish(b && { at: at2, blob: b }); }, 'image/jpeg', 0.88);
        }
      });
      // 指の位置（枠の中心からの割合）
      const pos = (p) => { const r = cv.getBoundingClientRect(); return { x: (p.x - r.left) / r.width - 0.5, y: (p.y - r.top) / r.height - 0.5, r }; };
      const grip = () => { // 今さわっている指のまん中と、2本の間の長さ
        const a = [...c.pts.values()].slice(0, 2), q = a.length > 1 ? a[1] : a[0];
        return { m: pos({ x: (a[0].x + q.x) / 2, y: (a[0].y + q.y) / 2 }), d: Math.hypot(a[0].x - q.x, a[0].y - q.y) };
      };
      cv.addEventListener('pointerdown', (e) => { e.preventDefault(); cv.setPointerCapture?.(e.pointerId); c.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
      cv.addEventListener('pointermove', (e) => {
        if (!c.pts.has(e.pointerId)) return;
        const a = grip();
        c.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const b = grip();
        c.x += b.m.x - a.m.x; c.y += b.m.y - a.m.y;
        if (c.pts.size > 1 && a.d > 0) zoomTo(c.z * b.d / a.d, b.m.x, b.m.y); else draw();
      });
      for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, (e) => c.pts.delete(e.pointerId));
      cv.addEventListener('wheel', (e) => { e.preventDefault(); const p = pos({ x: e.clientX, y: e.clientY }); zoomTo(c.z * Math.exp(-e.deltaY * 0.0015), p.x, p.y); }, { passive: false });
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
  return { open, isOpen: () => !!cur, close: () => finish(null) };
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
// 今の画像の位置・大きさを直す。元の画像がない古いデータは、今の画像を元として使う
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
