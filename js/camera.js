'use strict';

/* ============================================================
 * アプリの中のカメラ画面（Issue #91、docs/design.md 5.24）
 * 「撮る」の入口（capture つきの file input）を押したとき、端末が getUserMedia に対応していれば、
 * カード形（63:88）の案内の枠つきカメラを開く。対応していない・許可されないときは、今までの file input（カメラアプリ）にもどる。
 * 映像・写真は端末の中だけ（P2）。画面を閉じたら、必ずカメラを止める（track.stop）。外には何も送らない（P3）。
 * 撮った写真（File）は、もとの input の change として渡す（受け取る側は今までと同じ）。
 * ============================================================ */
const Camera = (() => {
  const RATIO = 63 / 88; // カードの 幅 / 高さ
  const FRAME_H = 0.9; // 枠の高さ（映像の高さに対する割合。幅がたりないときは幅に合わせる）
  const shots = new WeakMap(); // 撮った File → { corners（案内の枠の4つの角。映像の幅・高さに対する割合 0〜1。左上・右上・右下・左下。なければ null）}
  let cur = null; // 開いているカメラ画面
  let lastInput = null;

  const supported = () => !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

  // 案内の枠：映像（vw×vh）の真ん中に、カードの形で。割合で返す
  function frameRect(vw, vh) {
    let h = FRAME_H * vh, w = h * RATIO;
    if (w > 0.9 * vw) { w = 0.9 * vw; h = w / RATIO; }
    return { x: (vw - w) / 2 / vw, y: (vh - h) / 2 / vh, w: w / vw, h: h / vh };
  }
  const frameCorners = (r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];

  // 画面いっぱい表示（object-fit: cover）のとき、画面の枠（px）が、映像のどこにあたるか（映像の幅・高さに対する割合 0〜1）
  // 映像は画面を覆うように拡大され、はみ出た分は切れて見えない。その余白（ox, oy）を引いてから、拡大率で割る
  function screenToVideo(rect, W, H, vw, vh) {
    const s = Math.max(W / vw, H / vh);
    const ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
    const cl = (v) => Math.min(1, Math.max(0, v));
    const pt = (x, y) => ({ x: cl((x - ox) / s / vw), y: cl((y - oy) / s / vh) });
    return [pt(rect.x, rect.y), pt(rect.x + rect.w, rect.y), pt(rect.x + rect.w, rect.y + rect.h), pt(rect.x, rect.y + rect.h)];
  }
  // 案内の枠：画面（W×H px）の幅の 80%（縦長の画面）。高さがたりないときは高さに合わせる。やや上寄りに置く
  function screenFrame(W, H) {
    let w = 0.8 * W, h = w / RATIO;
    if (h > 0.62 * H) { h = 0.62 * H; w = h * RATIO; }
    return { x: (W - w) / 2, y: Math.max(0, H * 0.47 - h / 2), w, h };
  }

  function html() {
    return `<div class="camlayer" id="camlayer" role="dialog" aria-modal="true" aria-label="カードを撮る">
      <video id="cam-video" playsinline muted autoplay></video>
      <div class="camframe" id="cam-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="camtop">
        <p id="cam-guide" class="camguide" role="status">枠いっぱいにカードを入れてください。画面の真上から撮ります。</p>
        <p id="cam-hint" class="camhint">反射をさけるため、スリーブは外すか、光の向きを変えてください。</p>
      </div>
      <div class="cambar">
        <button type="button" class="camside" id="cam-torch" data-cam="torch" aria-pressed="false" hidden>ライト：オフ</button>
        <div class="camrow">
          <button type="button" class="camside" id="cam-pick" data-cam="pick">写真を選ぶ</button>
          <button type="button" class="camshutter" id="cam-shutter" data-cam="shutter" aria-label="撮る" disabled></button>
          <button type="button" class="camside" id="cam-close" data-cam="close">閉じる</button>
        </div>
      </div>
    </div>`;
  }

  // カメラを止めて、画面を消す（どの閉じ方でも、ここを通る）
  function stop() {
    const c = cur;
    if (!c) return;
    cur = null;
    document.removeEventListener('keydown', onKey, true);
    c.stream.getTracks().forEach((t) => { try { t.stop(); } catch { /* 止められなくても続ける */ } });
    const v = document.getElementById('cam-video');
    if (v) v.srcObject = null;
    window.removeEventListener('resize', c.place);
    document.getElementById('camlayer')?.remove();
    if (typeof histSync === 'function') histSync();
    c.done(c.result);
  }
  function finish(result) { if (cur) { cur.result = result; stop(); } }
  function onKey(e) { if (e.key === 'Escape' && cur) { e.stopImmediatePropagation(); finish({ kind: 'close' }); } }

  async function grab() {
    const c = cur;
    const v = document.getElementById('cam-video');
    if (!c || !v || !v.videoWidth) return null;
    const track = c.stream.getVideoTracks()[0];
    const layer = document.getElementById('camlayer');
    const corners = screenToVideo(screenFrame(layer.clientWidth, layer.clientHeight), layer.clientWidth, layer.clientHeight, v.videoWidth, v.videoHeight);
    // 1) 対応していれば、カメラ本来の大きな写真（takePhoto）
    if (window.ImageCapture && track && track.readyState === 'live') {
      try {
        const blob = await new ImageCapture(track).takePhoto();
        if (blob && blob.size) {
          const bmp = await createImageBitmap(blob);
          const ok = Math.abs(bmp.width / bmp.height - v.videoWidth / v.videoHeight) < 0.02; // 写る範囲が映像と同じときだけ、枠の角を手がかりにできる
          if (bmp.close) bmp.close();
          return { blob, corners: ok ? corners : null };
        }
      } catch { /* 動画のフレームから取る */ }
    }
    // 2) 動画のいちばん大きいフレーム
    const cv = document.createElement('canvas');
    cv.width = v.videoWidth; cv.height = v.videoHeight;
    cv.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.95));
    cv.width = cv.height = 1;
    return blob ? { blob, corners } : null;
  }

  async function onClick(e) {
    const b = e.target.closest('[data-cam]');
    if (!b || !cur) return;
    const a = b.dataset.cam;
    if (a === 'close') finish({ kind: 'close' });
    else if (a === 'pick') finish({ kind: 'pick' });
    else if (a === 'torch') {
      const track = cur.stream.getVideoTracks()[0];
      const on = b.getAttribute('aria-pressed') !== 'true';
      try {
        await track.applyConstraints({ advanced: [{ torch: on }] });
        b.setAttribute('aria-pressed', String(on));
        b.textContent = on ? 'ライト：オン' : 'ライト：オフ';
      } catch { b.hidden = true; }
    } else if (a === 'shutter') {
      b.disabled = true;
      let shot = null;
      try { shot = await grab(); } catch { shot = null; }
      if (!cur) return;
      if (!shot) { b.disabled = false; document.getElementById('cam-guide').textContent = '撮れませんでした。もう一度押してください。'; return; }
      finish({ kind: 'shot', blob: shot.blob, corners: shot.corners });
    }
  }

  // カメラ画面を開く。戻り値：{ kind: 'shot', blob, corners } | { kind: 'pick' } | { kind: 'close' } | { kind: 'error' }
  async function open() {
    if (cur) stop();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    } catch { return { kind: 'error' }; }
    return new Promise((resolve) => {
      document.body.insertAdjacentHTML('beforeend', html());
      const layer = document.getElementById('camlayer');
      layer.addEventListener('click', onClick);
      document.addEventListener('keydown', onKey, true);
      cur = { stream, done: resolve, result: { kind: 'close' } };
      const v = document.getElementById('cam-video');
      const place = () => { // 案内の枠を、画面の決まった場所に置く（px）。映像の割合は、撮るときに画面の枠から求める
        if (!cur) return;
        const r = screenFrame(layer.clientWidth, layer.clientHeight);
        document.getElementById('cam-frame').style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px`;
        if (v.videoWidth) document.getElementById('cam-shutter').disabled = false;
      };
      cur.place = place;
      window.addEventListener('resize', place);
      v.addEventListener('loadedmetadata', place);
      v.addEventListener('resize', place);
      v.srcObject = stream;
      if (v.play) v.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      let caps = {};
      try { caps = (track && track.getCapabilities && track.getCapabilities()) || {}; } catch { /* ライトなし */ }
      if (caps.torch) document.getElementById('cam-torch').hidden = false;
      document.getElementById('cam-shutter').focus();
      place();
      if (typeof histSync === 'function') histSync();
    });
  }

  // File を、もとの input の change として渡す（受け取る側は、今までの「カメラで撮る」と同じ）
  function deliver(input, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // 元の file input を（カメラ画面なしで）ふつうに開く。pickOnly＝カメラアプリではなく写真から選ぶ
  function fallback(input, pickOnly) {
    const cap = input.getAttribute('capture');
    if (pickOnly) input.removeAttribute('capture');
    input.dataset.camBypass = '1';
    try { input.click(); } finally {
      delete input.dataset.camBypass;
      if (pickOnly && cap !== null) input.setAttribute('capture', cap);
    }
  }

  async function start(input) {
    lastInput = input;
    const r = await open();
    if (r.kind === 'shot') {
      const file = new File([r.blob], `shot-${Date.now()}.jpg`, { type: r.blob.type || 'image/jpeg' });
      shots.set(file, { corners: r.corners });
      deliver(input, file);
    } else if (r.kind === 'pick') fallback(input, true);
    else if (r.kind === 'error') {
      if (typeof toast === 'function') toast('カメラを開けませんでした。カメラアプリで撮ります');
      fallback(input, false);
    }
    return r.kind;
  }

  // 撮りなおし：同じ入口で、もう一度カメラ画面を開く
  const again = () => (lastInput && document.contains(lastInput) ? start(lastInput) : null);

  // この写真は、アプリの中のカメラで撮ったもの？（撮ったものなら { corners }）
  const shotInfo = (file) => shots.get(file) || null;

  // 入口を押したとき：カメラ画面が使えるなら、file input を開かずにカメラ画面にする
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || t.type !== 'file' || !t.hasAttribute('capture')) return;
    if (t.dataset.camBypass || !supported()) return;
    e.preventDefault();
    start(t);
  }, true);

  const isOpen = () => !!cur;
  const close = () => finish({ kind: 'close' }); // スマホの「戻る」から

  return { supported, start, again, shotInfo, frameRect, screenFrame, screenToVideo, isOpen, close };
})();
