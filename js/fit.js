'use strict';

/* ============================================================
 * 写真をととのえる：確認画面（Issue #45、docs/design.md 5.15）
 * 写真を撮る／選ぶ すべての入口が、保存の前にここを通る。FitUi.run(file) が、
 *   ・ととのえた写真 { blob（保存用・長い辺 520px の JPEG）, image（読み取り用・大きめ）, mode }
 *   ・やめたとき null
 * を返す（写真が読み込めないときは、やさしい文言の Error で失敗する）。
 * 計算は js/cardfit.js。写真は端末の中だけで扱う（P2）。外には何も取りにいかない（P3）。
 * ============================================================ */
const FitUi = (() => {
  const SAVE_SIDE = 520; // 保存する写真の長い辺（今までの写真と同じ）
  const READ_SIDE = 1100; // 読み取り用（大きめ）
  const SRC_SIDE = 1600; // 元の写真を縮める大きさ（長い辺）
  const PREVIEW_SIDE = 480; // 動かしている間の、すぐ出る見本
  const NAMES = ['左上', '右上', '右下', '左下'];
  let cur = null; // 開いているあいだの状態

  const q = (sel) => document.querySelector(`#fitlayer ${sel}`);

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\//.test(file.type) || file.type === 'image/svg+xml') { reject(new Error('写真（画像のファイル）を選んでください')); return; }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この写真は読み込めませんでした。ほかの写真を選んでみてください')); };
      img.src = url;
    });
  }

  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const toBlob = (cv) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('画像を作れませんでした'))), 'image/jpeg', 0.85));

  // 元の写真を、長い辺 SRC_SIDE 以下の canvas にする（白い背景）
  function shrink(img, side) {
    const sc = Math.min(1, side / Math.max(img.width, img.height));
    const cv = makeCanvas(img.width * sc, img.height * sc);
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height);
    x.drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }

  // 4つの角を探す（長い辺 800px ほどに縮めた画像で。見つけた角は元の大きさに戻す）
  function findCorners(src) {
    const sc = Math.min(1, CardFit.DETECT_SIDE / Math.max(src.width, src.height));
    const small = sc < 1 ? makeCanvas(src.width * sc, src.height * sc) : src;
    if (small !== src) small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
    const d = small.getContext('2d').getImageData(0, 0, small.width, small.height);
    const r = CardFit.detect(d);
    return { found: r.found, corners: r.corners.map((p) => ({ x: p.x / sc, y: p.y / sc })) };
  }

  // 4つの角でまっすぐにして、明るさをととのえた canvas
  function render(side, st = cur) {
    const { w, h } = CardFit.outSize(side);
    const out = CardFit.warp(st.data, st.corners, w, h);
    CardFit.enhance(out);
    const cv = makeCanvas(w, h);
    cv.getContext('2d').putImageData(new ImageData(out.data, w, h), 0, 0);
    return cv;
  }

  function drawPreview() {
    if (!cur) return;
    cur.raf = 0;
    if (!q('#fit-canvas')) return;
    const cv = render(PREVIEW_SIDE);
    const view = q('#fit-canvas');
    view.width = cv.width; view.height = cv.height;
    view.getContext('2d').drawImage(cv, 0, 0);
  }
  const schedule = () => { if (cur && !cur.raf) cur.raf = requestAnimationFrame(drawPreview); };

  /* ---------- 角のつまみ ---------- */
  function layoutBox() {
    const box = q('#fit-box');
    if (!box) return;
    const view = q('#fit-srcview');
    const area = q('#fit-editbox');
    const aw = Math.max(80, area.clientWidth - 48);
    const ah = Math.max(120, window.innerHeight * 0.38);
    const sc = Math.min(aw / view.width, ah / view.height);
    view.style.width = `${Math.round(view.width * sc)}px`;
    view.style.height = `${Math.round(view.height * sc)}px`;
    placeHandles();
  }

  function placeHandles() {
    const W = cur.src.width, H = cur.src.height;
    cur.corners.forEach((p, i) => {
      const hd = q(`[data-handle="${i}"]`);
      if (hd) { hd.style.left = `${(p.x / W) * 100}%`; hd.style.top = `${(p.y / H) * 100}%`; }
    });
  }

  function startDrag(e, i) {
    e.preventDefault();
    const hd = e.currentTarget;
    hd.setPointerCapture?.(e.pointerId);
    const r = hd.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); // つまんだ場所のずれ
    const move = (ev) => {
      const b = q('#fit-srcview').getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (ev.clientX - dx - b.left) / b.width)) * cur.src.width;
      const y = Math.min(1, Math.max(0, (ev.clientY - dy - b.top) / b.height)) * cur.src.height;
      cur.corners[i] = { x, y };
      cur.edited = true;
      placeHandles();
      schedule();
    };
    const up = () => { hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up); };
    hd.addEventListener('pointermove', move);
    hd.addEventListener('pointerup', up);
    hd.addEventListener('pointercancel', up);
  }

  function openEditor() {
    const area = q('#fit-editbox');
    area.hidden = false;
    q('.fitsheet').classList.add('editing');
    q('#fit-adjust').hidden = true;
    const view = q('#fit-srcview');
    view.width = cur.src.width; view.height = cur.src.height;
    view.getContext('2d').drawImage(cur.src, 0, 0);
    layoutBox();
    q('#fit-edit-hint').focus?.();
  }

  /* ---------- 画面 ---------- */
  function html() {
    const handles = NAMES.map((n, i) => `<button type="button" class="fithandle" data-handle="${i}" aria-label="かどのつまみ ${i + 1}（${n}のあたり）"></button>`).join('');
    return `<div class="modal fitlayer" id="fitlayer" style="z-index:25">
      <div class="sheet fitsheet" role="dialog" aria-modal="true" aria-labelledby="fit-title">
        <h3 id="fit-title">写真を整える</h3>
        <p id="fit-msg" role="status">調整しています…</p>
        <div id="fit-main" hidden>
          <div id="fit-editbox" class="fiteditbox" hidden>
            <p id="fit-edit-hint" class="muted small" tabindex="-1">丸を指で動かして、カードの角に合わせてください</p>
            <div class="fitbox" id="fit-box"><canvas id="fit-srcview" aria-label="もとの写真"></canvas>${handles}</div>
          </div>
          <div class="fitres"><canvas id="fit-canvas" aria-label="ととのえた写真"></canvas></div>
          <p id="fit-note" class="muted small" role="status"></p>
          <div class="estack">
            <button type="button" class="btn primary" id="fit-ok" data-fit="ok">これでOK</button>
            <button type="button" class="btn" id="fit-adjust" data-fit="adjust">角を動かす</button>
            <button type="button" class="btn" id="fit-orig" data-fit="orig">元の写真のまま</button>
            <button type="button" class="btn" id="fit-cancel" data-fit="cancel">キャンセル</button>
          </div>
        </div>
      </div>
    </div>`;
  }

  function close(result) {
    const c = cur;
    if (!c) return;
    cur = null;
    if (c.raf) cancelAnimationFrame(c.raf);
    document.removeEventListener('keydown', onKey, true);
    document.getElementById('fitlayer')?.remove();
    c.done(result);
  }

  function onKey(e) {
    if (e.key !== 'Escape' || !cur) return;
    e.stopImmediatePropagation();
    close(null);
  }

  async function finish(mode) {
    if (!cur || cur.busy) return;
    cur.busy = true;
    q('#fit-msg').hidden = false;
    q('#fit-main').hidden = true;
    await new Promise((r) => setTimeout(r, 0)); // 「ととのえています…」を先に見せる
    try {
      let big, small;
      if (mode === 'orig') {
        big = shrink(cur.src, SRC_SIDE);
        small = shrink(cur.src, SAVE_SIDE);
      } else {
        big = render(READ_SIDE);
        const s = CardFit.outSize(SAVE_SIDE);
        small = makeCanvas(s.w, s.h);
        small.getContext('2d').drawImage(big, 0, 0, s.w, s.h);
      }
      const result = { blob: await toBlob(small), image: await toBlob(big), mode };
      close(result);
    } catch (err) {
      const c = cur;
      close(null);
      c?.fail?.(err);
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-fit]');
    if (!b || !cur) return;
    const a = b.dataset.fit;
    if (a === 'ok') finish('fit');
    else if (a === 'orig') finish('orig');
    else if (a === 'cancel') close(null);
    else if (a === 'adjust') openEditor();
  }

  // 写真（File）をととのえる。確認画面を出して、結果を返す
  async function run(file) {
    const img = await loadImage(file);
    if (cur) close(null);
    const canvas = shrink(img, SRC_SIDE);
    return new Promise((resolve, reject) => {
      document.body.insertAdjacentHTML('beforeend', html());
      const layer = document.getElementById('fitlayer');
      layer.addEventListener('click', onClick);
      layer.querySelectorAll('[data-handle]').forEach((h) => h.addEventListener('pointerdown', (e) => startDrag(e, Number(h.dataset.handle))));
      document.addEventListener('keydown', onKey, true);
      cur = { src: canvas, done: resolve, fail: reject, corners: null, data: null, raf: 0, busy: false, edited: false, found: false };
      // 少しだけ待って「ととのえています…」を描いてから、重い計算をする
      setTimeout(() => {
        if (!cur || cur.src !== canvas) return;
        try {
          cur.data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
          const r = findCorners(canvas);
          cur.corners = r.corners; cur.found = r.found;
          cur.whole = !r.found && CardFit.isCardShaped(canvas.width, canvas.height); // カードだけの画像は、切り抜かず全体を使う
          if (cur.whole) cur.corners = CardFit.wholeCorners(canvas.width, canvas.height);
          drawPreview();
          q('#fit-note').textContent = r.found
            ? 'カードを見つけて、まっすぐにしました'
            : cur.whole ? 'カードだけの写真のようなので、全体をそのまま使います。「角を動かす」で直せます'
            : 'カードが見つからなかったので、中央を切り抜きました。「角を動かす」で直せます';
          q('#fit-msg').hidden = true;
          q('#fit-main').hidden = false;
          q('#fit-ok').focus();
        } catch (err) { close(null); reject(new Error('この写真は読み込めませんでした。ほかの写真を選んでみてください')); }
      }, 30);
    });
  }

  // いま開いている確認画面の様子（テスト用）。corners は元の写真（長い辺 1600px 以下）の上の座標
  const current = () => (cur && cur.corners ? { corners: cur.corners.map((p) => ({ ...p })), width: cur.src.width, height: cur.src.height, found: cur.found, whole: !!cur.whole, edited: cur.edited } : null);

  // 確認画面を出さずに、自動の結果をそのまま使う（まとめて追加用。Issue #80）。1枚ずつ呼ぶ。
  // 返すのは run と同じ { blob（保存用 520px）, image（読み取り用）}。大きい canvas は返す前に手放す
  async function auto(file) {
    const img = await loadImage(file);
    const canvas = shrink(img, SRC_SIDE);
    const st = { data: canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), corners: null };
    const r = findCorners(canvas);
    st.corners = !r.found && CardFit.isCardShaped(canvas.width, canvas.height) ? CardFit.wholeCorners(canvas.width, canvas.height) : r.corners;
    canvas.width = canvas.height = 1;
    const big = render(READ_SIDE, st);
    const s = CardFit.outSize(SAVE_SIDE);
    const small = makeCanvas(s.w, s.h);
    small.getContext('2d').drawImage(big, 0, 0, s.w, s.h);
    try { return { blob: await toBlob(small), image: await toBlob(big), mode: 'auto' }; }
    finally { big.width = big.height = 1; small.width = small.height = 1; st.data = null; }
  }

  return { run, auto, current };
})();
