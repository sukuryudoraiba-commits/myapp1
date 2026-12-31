/* 自分の見た目（Issue #99）：アプリのアイコンとマイ棚のヘッダー画像。
   画像は端末の中（IndexedDB の assets）だけ。外へは送らない・共有ファイルにも入れない（P2）。
   切り抜きは canvas の上でドラッグと拡大スライダーで行う。app.js の後ろで読む。 */

const ORIG_ICON = { href: 'icons/icon.svg', type: 'image/svg+xml', apple: 'icons/icon-180.png' };
const CROP = {
  icon: { aspect: 1, title: 'アプリのアイコン', out: [[512, 512, 'icon512'], [180, 180, 'icon180']], mime: 'image/png' },
  header: { aspect: 3, title: 'マイ棚のヘッダー画像', out: [[960, 320, 'header']], mime: 'image/jpeg' },
};
let crop = null; // 切り抜き中の状態 { mode, bmp, w, h, zoom, ox, oy, cv }

const lookUrl = (id) => (id ? assetUrl(id) : '');
const lookHasIcon = () => !!(state.look?.icon512 && state.look?.icon180);

// ホーム画面用（apple-touch-icon）は data URL にする（blob URL は iPhone が使わないため）
function blobDataUrl(blob) {
  return new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => resolve(''); r.readAsDataURL(blob); });
}

async function applyOwnIcon() {
  const own = lookHasIcon();
  const u512 = own ? lookUrl(state.look.icon512) : '';
  const bar = $('#app-ic');
  if (bar) bar.src = u512 || ORIG_ICON.href;
  const ic = document.querySelector('link[rel=icon]');
  if (ic) { ic.type = u512 ? 'image/png' : ORIG_ICON.type; ic.href = u512 || ORIG_ICON.href; }
  const ap = document.querySelector('link[rel=apple-touch-icon]');
  if (ap) {
    const b = own ? assetBlobs.get(state.look.icon180) : null;
    ap.href = (b && (await blobDataUrl(b))) || ORIG_ICON.apple;
  }
}

// マイ棚の上のヘッダー（画像がなければ、いつもの見出しだけ）
function lookHeaderHtml(title) {
  const u = lookUrl(state.look?.header);
  const h = `<h2 class="etitle">${esc(title)}</h2>`;
  return u ? `<div class="lookhead" id="look-header" style="background-image:url(${esc(u)})">${h}</div>` : h;
}

function lookSettingsHtml() {
  const own = lookHasIcon(), hd = !!state.look?.header;
  const prev = lookUrl(own ? state.look.icon512 : '') || ORIG_ICON.href;
  const hprev = lookUrl(state.look?.header);
  return `<h2>アイコンとマイ棚の見た目</h2>
    <div class="notice" id="look-box">
      <div class="field"><span>アプリのアイコン</span>
        <div class="lookrow"><img id="look-icon-prev" class="lookprev" src="${esc(prev)}" alt="いまのアイコン" width="56" height="56">
          <div class="stack">
            <label class="btn primary filebtn">${ic('image')} 画像を選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-action="look-icon" class="vh" aria-label="アプリのアイコンの画像を選ぶ"></label>
            <details class="more" id="look-icon-more"><summary>さらに細かく</summary>
              <button type="button" class="btn small" data-action="look-icon-reset" ${own ? '' : 'disabled'}>最初のアイコンに戻す</button>
            </details>
          </div></div>
        <p class="muted small" id="look-icon-note">iPhone：ホーム画面のアイコンを消して、もう一度追加すると変わります。Android：アプリの中のアイコンだけ変わります。</p>
      </div>
      <div class="field"><span>マイ棚のヘッダー画像</span>
        ${hd && hprev ? `<div class="lookhead small" id="look-header-prev" style="background-image:url(${esc(hprev)})"></div>` : ''}
        <div class="stack">
          <label class="btn primary filebtn">${ic('image')} 画像を選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-action="look-header" class="vh" aria-label="ヘッダーの画像を選ぶ"></label>
          <details class="more" id="look-header-more"><summary>さらに細かく</summary>
            <button type="button" class="btn small" data-action="look-header-clear" ${hd ? '' : 'disabled'}>画像をはずす</button>
          </details>
        </div>
      </div>
      <p class="muted small">選んだ画像は、この端末の中だけで使われ、共有されません。</p>
    </div>`;
}

async function saveLookState(next, newAssets = []) {
  state.look = await Store.saveLook(next, newAssets);
  syncAssets(await Store.loadAssets());
  await applyOwnIcon();
  render();
}

/* ---------- 切り抜き ---------- */
function cropBase() { return Math.max(crop.cv.width / crop.w, crop.cv.height / crop.h); }
function cropClamp() {
  const k = cropBase() * crop.zoom;
  const mx = Math.max(0, (crop.w * k - crop.cv.width) / 2), my = Math.max(0, (crop.h * k - crop.cv.height) / 2);
  crop.ox = Math.min(mx, Math.max(-mx, crop.ox));
  crop.oy = Math.min(my, Math.max(-my, crop.oy));
}
// 今の枠に入る元画像の範囲 { sx, sy, sw, sh }
function cropRect() {
  const k = cropBase() * crop.zoom, cv = crop.cv;
  const sw = cv.width / k, sh = cv.height / k;
  return { sx: (crop.w - sw) / 2 - crop.ox / k, sy: (crop.h - sh) / 2 - crop.oy / k, sw, sh };
}
function cropDraw() {
  cropClamp();
  const cv = crop.cv, g = cv.getContext('2d'), r = cropRect();
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(crop.bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, cv.width, cv.height);
}

function loadBitmap(file) {
  return new Promise((resolve, reject) => {
    if (!Store.ASSET_MIME.includes(file.type)) { reject(new Error('png・jpeg・webp・gif の画像を選んでください')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を読み込めませんでした')); };
    img.src = url;
  });
}

async function lookStartCrop(file, mode) {
  let img;
  try { img = await loadBitmap(file); } catch (err) { toast(err.message); return; }
  const c = CROP[mode];
  openModal(`<h3>${c.title}を切り抜く</h3>
    <div class="croparea"><canvas id="crop-cv" class="cropcv" width="300" height="${Math.round(300 / c.aspect)}" aria-label="切り抜く範囲（ドラッグで動かせます）"></canvas></div>
    <label class="field croprange"><span>拡大</span><input type="range" id="crop-zoom" min="1" max="4" step="0.01" value="1" aria-label="拡大"></label>
    <p class="muted small">ドラッグで位置を、スライダーで大きさを変えます。この画像は、この端末の中だけで使われます。</p>
    <div class="actions"><div class="right"><button type="button" class="btn" data-action="close">キャンセル</button>
      <button type="button" class="btn primary" id="crop-ok" data-action="crop-ok">この範囲にする</button></div></div>`);
  crop = { mode, bmp: img, w: img.naturalWidth, h: img.naturalHeight, zoom: 1, ox: 0, oy: 0, cv: $('#crop-cv'), drag: null };
  cropDraw();
}

function cropOut(w, h, mime) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), r = cropRect();
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.drawImage(crop.bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
  return new Promise((resolve) => cv.toBlob(resolve, mime, 0.88));
}

async function cropFinish() {
  if (!crop) return;
  const c = CROP[crop.mode], mode = crop.mode;
  const blobs = [];
  for (const [w, h, key] of c.out) blobs.push({ key, blob: await cropOut(w, h, c.mime) });
  crop = null;
  if (blobs.some((b) => !b.blob || b.blob.size > Store.LIMITS.assetBytes)) { toast('画像が大きすぎます。ほかの画像を選んでください'); return; }
  const kind = mode === 'icon' ? 'appicon' : 'header';
  const next = { ...state.look }, news = [];
  for (const b of blobs) { const id = 'lk' + uid() + b.key.slice(-3); next[b.key] = id; news.push({ id, kind, blob: b.blob }); }
  try { await saveLookState(next, news); } catch (err) { toast(err.message); return; }
  closeModal();
  toast(mode === 'icon' ? 'アイコンを変えました' : 'ヘッダー画像を設定しました');
}

function initLook() {
  document.addEventListener('change', (e) => {
    const t = e.target, a = t.dataset?.action;
    if ((a === 'look-icon' || a === 'look-header') && t.files?.[0]) { const f = t.files[0]; t.value = ''; lookStartCrop(f, a === 'look-icon' ? 'icon' : 'header'); }
  });
  document.addEventListener('input', (e) => {
    if (crop && e.target.id === 'crop-zoom') { crop.zoom = Number(e.target.value) || 1; cropDraw(); }
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest?.('[data-action]')?.dataset.action;
    if (a === 'crop-ok') await cropFinish();
    else if (a === 'look-icon-reset') { await saveLookState({ ...state.look, icon512: '', icon180: '' }); toast('最初のアイコンに戻しました'); }
    else if (a === 'look-header-clear') { await saveLookState({ ...state.look, header: '' }); toast('ヘッダー画像をはずしました'); }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!crop || e.target !== crop.cv) return;
    crop.drag = { x: e.clientX, y: e.clientY, ox: crop.ox, oy: crop.oy };
    crop.cv.setPointerCapture?.(e.pointerId);
  });
  document.addEventListener('pointermove', (e) => {
    if (!crop?.drag) return;
    const s = crop.cv.width / crop.cv.getBoundingClientRect().width; // 画面の大きさと canvas の大きさの比
    crop.ox = crop.drag.ox + (e.clientX - crop.drag.x) * s;
    crop.oy = crop.drag.oy + (e.clientY - crop.drag.y) * s;
    cropDraw();
  });
  const end = () => { if (crop) crop.drag = null; };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
}
