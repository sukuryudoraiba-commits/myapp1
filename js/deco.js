'use strict';

/* ============================================================
 * かんたんモードの「かざる」（Issue #54、docs/design.md 5.18）と「シール」（Issue #55、5.19）
 * たなの ひょうし（folder.cover / folder.icon / assets の cover）と、シール（folder.stickers）をかざる。
 * くわしいモードの「バインダーの編集」と同じデータ。
 * もよう・マーク・シールは自作（コードだけ。P1・P5）。写真は端末の中だけ（P2）。外には何も取りにいかない（P3）。
 * app.js より前に読み込む（coverHtml・coverStyle・pendingImages などは app.js にある）。
 * ============================================================ */

const STK_FIRST_SCALE = 0.83; // はじめの大きさ：STICKER_BASE(30%) × 0.83 ＝ 表紙の はばの 25% くらい
let decoDraft;// { fid, icon, cover, pattern:{pattern,value}, stickers, where, sel }（保存するまで、たなには入れない）

// 写真を ひょうしの比率（3:4）で中央を切り抜く。ととのえ（#45）は通さない。端末の中で作る（P2）
function cropToCoverBlob(blob) {
  return new Promise((resolve, reject) => {
    if (!blob || !/^image\//.test(blob.type) || blob.type === 'image/svg+xml') { reject(new Error('しゃしん（がぞうの ファイル）を えらんでね')); return; }
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const ratio = 3 / 4;
      let sw = img.width, sh = img.height;
      if (sw / sh > ratio) sw = Math.round(sh * ratio); else sh = Math.round(sw / ratio);
      const sx = Math.round((img.width - sw) / 2), sy = Math.round((img.height - sh) / 2);
      const k = Math.min(1, 480 / sw);
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(sw * k));
      cv.height = Math.max(1, Math.round(sh * k));
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('がぞうを つくれなかったよ'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この しゃしんは よみこめなかったよ。ほかの しゃしんを えらんでね')); };
    img.src = url;
  });
}

function decoBtn(kind, value, label, style, text = '') {
  return `<button type="button" class="sw dsw" data-action="deco-${kind}" data-v="${esc(value)}" style="${esc(style)}" aria-label="${esc(label)}" aria-pressed="false">${text}</button>`;
}

function decoForm(fid) {
  const f = folderById(fid);
  if (!f) return;
  releasePending();
  decoDraft = {
    fid, icon: { ...f.icon }, cover: { ...f.cover },
    pattern: f.cover.type === 'pattern' ? { pattern: f.cover.pattern, value: f.cover.value } : { pattern: 'dots', value: Store.FOLDER_COLORS[0] },
    stickers: (f.stickers || []).map((s) => ({ ...s })), where: 'cover', sel: null,
    inside: { ...insideOf(f), bg: { ...insideOf(f).bg } },
    inPattern: f.inside?.bg?.type === 'pattern' ? { pattern: f.inside.bg.pattern, value: f.inside.bg.value } : { pattern: 'dots', value: Store.FOLDER_COLORS[0] },
  };
  const withPhoto = shelfCards(f).filter((c) => c.photo && assetUrl(c.photo));
  openModal(`
    <div class="decosheet">
      <div class="decotop">
        <h3 id="deco-title">表紙をデコ</h3>
        <div class="decoprev" id="deco-preview"></div>
        <div class="decotools">
          <div class="seg" role="group" aria-label="貼る場所">
            <button type="button" class="btn" data-action="deco-where" data-v="cover" aria-pressed="true">表紙</button>
            <button type="button" class="btn" data-action="deco-where" data-v="inside" aria-pressed="false">棚の中</button>
          </div>
          <button type="button" class="btn primary" data-action="stk-book" id="stk-open">${ic('party')} シール</button>
        </div>
        <div class="decotools" id="stk-tools">
          <button type="button" class="btn" data-action="stk-front" id="stk-front" disabled>${ic('up')} 前面へ</button>
          <button type="button" class="btn" data-action="stk-del" id="stk-del" disabled>${ic('trash')} 削除</button>
          <button type="button" class="btn" data-action="stk-undo" id="stk-undo" disabled>戻す</button>
        </div>
      </div>
      <div class="decoscroll" id="deco-scroll">
        <p class="muted" id="deco-inside-note" hidden>棚の中の背景に貼れます。カードは、いつも通り押せます。</p>
        <div id="deco-inside-pane" hidden>
          <div class="field">
            <label class="btn primary filebtn decofile">${ic('image')} 背景の画像を選ぶ<input type="file" accept="image/*" data-action="deco-in-photo" class="vh" id="deco-in-photo"></label>
            <button type="button" class="btn decofile" data-action="deco-in-samecover" id="deco-in-samecover" hidden>表紙と同じ画像を使う</button>
            <p class="muted">この端末の中だけで使われます。</p>
          </div>
          <div class="field"><span>ページの見た目</span>
            <div class="inseg" id="deco-in-layout" role="group" aria-label="ページの見た目">
              <button type="button" class="btn" data-action="deco-in-layout" data-v="binder" aria-pressed="false">バインダー</button>
              <button type="button" class="btn" data-action="deco-in-layout" data-v="list" aria-pressed="false">ふつう</button>
            </div>
          </div>
          <div class="field" id="deco-in-dimbox" hidden><span>画像の暗さ</span>
            <div class="inseg" id="deco-in-dim" role="group" aria-label="画像の暗さ">${DIM_CHOICES.map(([v, l]) => `<button type="button" class="btn" data-action="deco-in-dim" data-v="${v}" aria-pressed="false">${l}</button>`).join('')}</div>
          </div>
          <details class="field more" id="deco-in-more"><summary>さらに細かく</summary>
          <div class="field"><span>背景</span>
            <div class="swatches" id="deco-in-bg">${insBtn('deco-in-bg', 'none', '', 'なし', '', ic('none'))}${Store.FOLDER_COLORS.map((c, i) => insBtn('deco-in-bg', 'color', c, '背景のいろ：' + COLOR_NAMES[i], `background:${c}`)).join('')}${
              GRADS.map(([a, b], i) => insBtn('deco-in-bg', 'gradient', String(i), '背景のグラデーション' + (i + 1), `background:linear-gradient(135deg,${a},${b})`)).join('')}</div>
            <span>模様</span>
            <div class="swatches" id="deco-in-patterns">${Store.COVER_PATTERNS.map((pt) => insBtn('deco-in-bg', 'pattern', pt, '背景のもよう：' + PATTERN_NAMES[pt], coverStyle({ type: 'pattern', value: '#ffb3d1', pattern: pt }))).join('')}</div>
            <span>模様の色</span>
            <div class="swatches" id="deco-in-pbase">${Store.FOLDER_COLORS.map((c, i) => `<button type="button" class="sw dsw" data-action="deco-in-pbase" data-v="${esc(c)}" style="background:${c}" aria-label="${esc('背景のもようの いろ：' + COLOR_NAMES[i])}" aria-pressed="false"></button>`).join('')}</div>
          </div>
          <div class="field"><span>1ページのマスの数</span>
            <div class="inseg" id="deco-in-pocket" role="group" aria-label="1ページのマスの数">
              <button type="button" class="btn" data-action="deco-in-pocket" data-v="9" aria-pressed="false">9マス（3×3）</button>
              <button type="button" class="btn" data-action="deco-in-pocket" data-v="4" aria-pressed="false">4マス（2×2）</button>
            </div>
          </div>
          <div class="field"><span>カードのふち</span>
            <div class="inseg" id="deco-in-frame" role="group" aria-label="カードのふち">${INSIDE_FRAME_NAMES.map(([k, l]) => `<button type="button" class="btn" data-action="deco-in-frame" data-v="${k}" aria-pressed="false">${l}</button>`).join('')}</div>
          </div>
          </details>
        </div>
        <div id="deco-cover-pane">
          <div class="field">
            <label class="btn primary filebtn decofile">${ic('image')} 画像を選ぶ<input type="file" accept="image/*" data-action="deco-photo" class="vh"></label>
            <p class="muted">この端末の中だけで使われます。ほかの人には見えません。</p>
            <span>この棚のカードから</span>
            ${withPhoto.length ? `<div class="swatches" id="deco-cards">${withPhoto.map((c) => decoBtn('cardphoto', c.id, `${c.name || c.no || 'カード'}の写真を使う`, `background:center/cover url(${assetUrl(c.photo)})`)).join('')}</div>`
              : '<p class="muted" id="deco-nocards">写真のあるカードがまだありません</p>'}
            <button type="button" class="btn decofile" data-action="deco-adjust" id="deco-adjust" hidden>位置・大きさ・角度を直す</button>
            <button type="button" class="btn decofile" data-action="deco-unimage" id="deco-unimage" hidden>画像を外す</button>
          </div>
          <details class="field more" id="deco-cover-more"><summary>さらに細かく</summary>
          <div class="field"><span>色</span>
            <div class="swatches" id="deco-colors">${Store.FOLDER_COLORS.map((c, i) => decoBtn('color', c, 'いろ：' + COLOR_NAMES[i], `background:${c}`)).join('')}${
              GRADS.map(([a, b], i) => decoBtn('grad', String(i), 'グラデーション' + (i + 1), `background:linear-gradient(135deg,${a},${b})`)).join('')}</div>
          </div>
          <div class="field"><span>模様</span>
            <div class="swatches" id="deco-patterns">${Store.COVER_PATTERNS.map((pt) => decoBtn('pattern', pt, 'もよう：' + PATTERN_NAMES[pt], coverStyle({ type: 'pattern', value: '#ffb3d1', pattern: pt }))).join('')}</div>
            <span>模様の色</span>
            <div class="swatches" id="deco-pbase">${Store.FOLDER_COLORS.map((c, i) => decoBtn('pbase', c, 'もようの いろ：' + COLOR_NAMES[i], `background:${c}`)).join('')}</div>
          </div>
          <div class="field"><span>マーク</span>
            <div class="swatches" id="deco-marks">${decoBtn('none', '', 'マークなし', '', 'なし')}${Store.FOLDER_EMOJIS.map((e) => decoBtn('emoji', e, 'マーク：' + e, '', e)).join('')}</div>
          </div>
          </details>
        </div>
      </div>
      <div class="stkbook" id="stk-book" role="group" aria-label="シール帳" hidden>
        <div class="stkbookhead"><b>シール帳</b><button type="button" class="btn" data-action="stk-book-close">閉じる</button></div>
        <div class="stkgrid" id="stk-grid">${stickerKinds().map((k) => `<button type="button" class="stkbtn" data-action="stk-add" data-v="${esc(k)}" aria-label="シール：${esc(stickerLabel(k))}">${stickerSvg(k)}</button>`).join('')}</div>
      </div>
      <div class="decobar">
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button type="button" class="btn primary" data-action="deco-save">完了</button>
      </div>
    </div>`);
  $('#modal .sheet').classList.add('deco');
  decoRefresh();
}

// ふちどりと つまみ（えらんだシールに出る）。つまみは 44px 以上
const STK_HANDLES = '<span class="stkh stkh-rot" data-h="rot" role="button" aria-label="回転">↻</span><span class="stkh stkh-size" data-h="size" role="button" aria-label="大きさを変える">⤡</span>';

function decoInsideHtml() {
  const ins = decoDraft.inside;
  const bgs = insideBgStyle(ins.bg, ins.bgDim);
  const n = ins.layout === 'binder' ? 9 : 6;
  return `<div class="inprev fr-${ins.frame} lay-${ins.layout}${bgs ? ' hasbg' : ''}" id="deco-inside" style="${esc(`${bgs ? bgs + ';' : ''}--fc:${pastelOf(decoDraft.cover)}`)}"><div class="ghosts">${'<i></i>'.repeat(n)}</div>${stickersHtml(decoDraft.stickers, 'inside')}</div>`;
}

const INSIDE_FRAME_NAMES = [['none', 'なし'], ['white', '白ふち'], ['sparkle', 'きらきら'], ['pastel', 'パステル']];
const insBtn = (action, t, v, label, style, text = '') => `<button type="button" class="sw dsw" data-action="${action}" data-t="${esc(t)}" data-v="${esc(v)}" style="${esc(style)}" aria-label="${esc(label)}" aria-pressed="false">${text}</button>`;

// 棚の中の背景を えらぶ（t：none / color / gradient / pattern）
function decoInBg(t, v, base) {
  const d = decoDraft;
  if (t === 'none') d.inside.bg = { type: 'none', value: '' };
  else if (t === 'color') d.inside.bg = { type: 'color', value: v };
  else if (t === 'gradient') d.inside.bg = { type: 'gradient', value: v };
  else if (t === 'pattern') {
    if (v) d.inPattern.pattern = v;
    if (base) d.inPattern.value = base;
    d.inside.bg = { type: 'pattern', ...d.inPattern };
  }
  decoRefresh();
}

function decoRefresh() {
  const d = decoDraft;
  const f = folderById(d.fid);
  const stage = d.where === 'inside' ? decoInsideHtml() : coverHtml({ icon: d.icon, cover: d.cover, stickers: d.stickers }, null);
  $('#deco-preview').innerHTML = `<div class="decostage" id="deco-stage">${stage}<div class="stksel" id="stk-sel" hidden>${STK_HANDLES}</div></div><div class="nm">${esc(f.name)}</div>`;
  const mark = (sel, on) => document.querySelectorAll(sel).forEach((b) => { const v = on(b); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  mark('#deco-colors [data-action=deco-color]', (b) => d.cover.type === 'color' && b.dataset.v === d.cover.value);
  mark('#deco-colors [data-action=deco-grad]', (b) => d.cover.type === 'gradient' && b.dataset.v === String(d.cover.value));
  mark('#deco-patterns .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.pattern);
  mark('#deco-pbase .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.value);
  mark('#deco-cards .sw', () => false);
  mark('#deco-marks .sw', (b) => (d.icon.type === 'emoji' && b.dataset.v === d.icon.value) || (d.icon.type === 'none' && b.dataset.action === 'deco-none'));
  $('#deco-title').textContent = d.where === 'inside' ? '棚の中をデコ' : '表紙をデコ';
  mark('[data-action=deco-where]', (b) => b.dataset.v === d.where);
  const bg = d.inside.bg;
  mark('#deco-in-bg [data-action=deco-in-bg]', (b) => b.dataset.t === bg.type && (bg.type === 'none' || b.dataset.v === String(bg.value)));
  mark('#deco-in-patterns .sw', (b) => bg.type === 'pattern' && b.dataset.v === bg.pattern);
  mark('#deco-in-pbase .sw', (b) => bg.type === 'pattern' && b.dataset.v === bg.value);
  mark('#deco-in-layout .btn', (b) => b.dataset.v === d.inside.layout);
  mark('#deco-in-pocket .btn', (b) => Number(b.dataset.v) === d.inside.pocket);
  mark('#deco-in-dim .btn', (b) => Number(b.dataset.v) === dimOf(d.inside.bgDim));
  $('#deco-in-dimbox').hidden = bg.type !== 'image';
  $('#deco-unimage').hidden = $('#deco-adjust').hidden = d.cover.type !== 'image';
  $('#deco-in-samecover').hidden = d.cover.type !== 'image' || (bg.type === 'image' && bg.value === d.cover.value);
  mark('#deco-in-frame .btn', (b) => b.dataset.v === d.inside.frame);
  $('#deco-inside-pane').hidden = d.where !== 'inside';
  $('#deco-cover-pane').hidden = d.where === 'inside';
  $('#deco-inside-note').hidden = d.where !== 'inside';
  stkSyncSel();
}

/* ---------- シール（Issue #55） ---------- */
const stkSelected = () => decoDraft.stickers.find((s) => s.id === decoDraft.sel && s.where === decoDraft.where) || null;
const stkMaxZ = (where) => decoDraft.stickers.filter((s) => !where || s.where === where).reduce((m, s) => Math.max(m, s.z), 0);

// えらんだシールの ふちどり・つまみの位置と、「まえへ」「けす」の押せる／押せない
function stkSyncSel() {
  const s = stkSelected();
  if (decoDraft.sel && !s) decoDraft.sel = null;
  const stage = $('#deco-stage');
  const box = $('#stk-sel');
  document.querySelectorAll('#deco-stage .stk').forEach((el) => el.classList.toggle('sel', !!s && el.dataset.sid === s.id));
  $('#stk-front').disabled = !s;
  $('#stk-del').disabled = !s;
  $('#stk-undo').disabled = !decoDraft.undo;
  if (!stage || !s) { if (box) box.hidden = true; return; }
  const W = stage.clientWidth, H = stage.clientHeight;
  const size = STICKER_BASE * s.scale * W; // シールと同じ大きさ。つまみは角の外がわに出るので、本体をかくさない
  box.hidden = false;
  box.style.cssText = `left:${s.x * W}px;top:${s.y * H}px;width:${size}px;height:${size}px;transform:translate(-50%,-50%) rotate(${s.rot}deg)`;
  const el = stage.querySelector(`.stk[data-sid="${CSS.escape(s.id)}"]`);
  if (el) el.style.cssText = stickerStyle(s);
}

function stkAdd(kind) {
  const d = decoDraft;
  if (!Store.isStickerKind(kind)) return;
  if (d.stickers.length >= Store.STICKER_MAX) { toast(`シールは 1つの棚に ${Store.STICKER_MAX}枚までです`); return; }
  const scale = STK_FIRST_SCALE;
  const n = d.stickers.filter((x) => x.where === d.where).length;
  const half = STICKER_BASE * scale / 2; // 表紙からはみ出さない ぎりぎりの内がわ
  const ring = Math.floor((n + 5) / 6), ang = (n * 137.5 - 90) * Math.PI / 180; // 1まいめは真ん中。あとは まわりに少しずつ ずらす
  const r = n ? Math.min(0.1 + 0.07 * (ring - 1), 0.34) : 0;
  const s = { id: 'st' + uid(), kind, scale, rot: 0, z: stkMaxZ() + 1, where: d.where,
    x: Math.round(stkLimit(0.5 + r * Math.cos(ang), half, 1 - half) * 1000) / 1000,
    y: Math.round(stkLimit(0.5 + r * Math.sin(ang), half, 1 - half) * 1000) / 1000 };
  d.stickers.push(s);
  d.sel = s.id;
  stkBook(false); // えらんだら シール帳を とじて、はったシールが見えるように
  decoRefresh();
}
function stkFront() {
  const s = stkSelected();
  if (!s) return;
  s.z = stkMaxZ(s.where) + 1;
  decoRefresh();
}
function stkDelete() {
  const s = stkSelected();
  if (!s) return;
  decoDraft.undo = { ...s }; // 1回ぶんだけ「もどす」できる
  decoDraft.stickers = decoDraft.stickers.filter((x) => x !== s);
  decoDraft.sel = null;
  decoRefresh();
}
function stkUndo() {
  const d = decoDraft, u = d.undo;
  if (!u) return;
  d.undo = null;
  if (d.stickers.length >= Store.STICKER_MAX) { toast(`シールは 1つの棚に ${Store.STICKER_MAX}枚までです`); decoRefresh(); return; }
  d.stickers.push(u);
  d.where = u.where;
  d.sel = u.id;
  decoRefresh();
}
function decoWhere(where) {
  decoDraft.where = where === 'inside' ? 'inside' : 'cover';
  decoDraft.sel = null;
  decoRefresh();
}
function stkBook(open) {
  $('#stk-book').hidden = !open;
  $('#deco-scroll').hidden = open;
}

// 指（マウス）の位置にある いちばん上のシール。うごかした向きも ふくめて、四角の中かどうかを みる
function stkHit(px, py, W, H) {
  const list = decoDraft.stickers.filter((s) => s.where === decoDraft.where).sort((a, b) => b.z - a.z);
  for (const s of list) {
    const half = Math.max(40, STICKER_BASE * s.scale * W) / 2;
    const a = -s.rot * Math.PI / 180;
    const dx = px - s.x * W, dy = py - s.y * H;
    const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= half && Math.abs(ly) <= half) return s;
  }
  return null;
}

let stkOp = null;
const stkPtrs = new Map();
const stkLimit = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function initStickerDrag() {
  const centerOf = (stage, s) => { const r = stage.getBoundingClientRect(); return { r, cx: r.left + s.x * r.width, cy: r.top + s.y * r.height }; };
  document.addEventListener('pointerdown', (e) => {
    const stage = decoDraft && e.target.closest?.('#deco-stage');
    if (!stage) return;
    e.preventDefault();
    stkPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { stage.setPointerCapture(e.pointerId); } catch { /* 画面の外の指などは、つかまえなくてよい */ }
    const cur = stkSelected();
    if (stkPtrs.size === 2 && cur) { // 2本指：大きさと向き
      const [p, q] = [...stkPtrs.values()];
      stkOp = { type: 'pinch', d0: Math.hypot(q.x - p.x, q.y - p.y) || 1, a0: Math.atan2(q.y - p.y, q.x - p.x), scale0: cur.scale, rot0: cur.rot };
      return;
    }
    if (stkPtrs.size > 1) return;
    const h = e.target.closest('[data-h]');
    if (h && cur) { // 角のつまみ
      const { cx, cy } = centerOf(stage, cur);
      stkOp = { type: h.dataset.h, cx, cy, d0: Math.hypot(e.clientX - cx, e.clientY - cy) || 1, a0: Math.atan2(e.clientY - cy, e.clientX - cx), scale0: cur.scale, rot0: cur.rot };
      return;
    }
    const r = stage.getBoundingClientRect();
    const hit = stkHit(e.clientX - r.left, e.clientY - r.top, r.width, r.height);
    decoDraft.sel = hit ? hit.id : null;
    stkOp = hit ? { type: 'move', ox: hit.x * r.width - (e.clientX - r.left), oy: hit.y * r.height - (e.clientY - r.top) } : null;
    stkSyncSel();
  });
  document.addEventListener('pointermove', (e) => {
    if (!stkPtrs.has(e.pointerId)) return;
    stkPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = decoDraft && stkOp && stkSelected();
    const stage = s && $('#deco-stage');
    if (!stage) return;
    e.preventDefault();
    const [lo, hi] = Store.STICKER_SCALE;
    if (stkOp.type === 'move') {
      const r = stage.getBoundingClientRect();
      s.x = stkLimit((e.clientX - r.left + stkOp.ox) / r.width, 0, 1);
      s.y = stkLimit((e.clientY - r.top + stkOp.oy) / r.height, 0, 1);
    } else if (stkOp.type === 'size') {
      s.scale = stkLimit(stkOp.scale0 * Math.hypot(e.clientX - stkOp.cx, e.clientY - stkOp.cy) / stkOp.d0, lo, hi);
    } else if (stkOp.type === 'rot') {
      s.rot = ((stkOp.rot0 + (Math.atan2(e.clientY - stkOp.cy, e.clientX - stkOp.cx) - stkOp.a0) * 180 / Math.PI) % 360 + 360) % 360;
    } else if (stkOp.type === 'pinch' && stkPtrs.size >= 2) {
      const [p, q] = [...stkPtrs.values()];
      s.scale = stkLimit(stkOp.scale0 * (Math.hypot(q.x - p.x, q.y - p.y) / stkOp.d0), lo, hi);
      s.rot = ((stkOp.rot0 + (Math.atan2(q.y - p.y, q.x - p.x) - stkOp.a0) * 180 / Math.PI) % 360 + 360) % 360;
    }
    stkSyncSel();
  });
  const up = (e) => {
    stkPtrs.delete(e.pointerId);
    if (!stkPtrs.size) {
      if (stkOp && decoDraft) { // 保存する値は、なめらかな数字のまま（けたを そろえるのは保存のとき）
        const s = stkSelected();
        if (s) { s.x = Math.round(s.x * 1000) / 1000; s.y = Math.round(s.y * 1000) / 1000; s.scale = Math.round(s.scale * 1000) / 1000; s.rot = Math.round(s.rot * 10) / 10; }
      }
      stkOp = null;
    } else if (stkOp?.type === 'pinch') stkOp = null;
  };
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
}

// 切り抜いた写真を、保存前の画像として持つ（保存するまで assets には入れない）
// target：'cover'（ひょうし）か 'inside'（棚の中の背景。assets の kind は ひょうしと同じ 'cover'）
// 用意が終わるまで decoBusy に入れておき、保存はそれを待つ（選んですぐ「保存」を押しても、画像が抜けないように）
let decoBusy = null;
function decoUseBlob(blob, target = 'cover') {
  const job = decoTakeBlob(blob, target).finally(() => { if (decoBusy === job) decoBusy = null; });
  decoBusy = job;
  return job;
}
async function decoTakeBlob(blob, target) {
  try {
    const look = target === 'cover' ? await cutNew('cover', blob, 'photo') : null; // 表紙は、位置と大きさを決めてもらう（js/crop.js）
    if (target === 'cover' && (!look || !decoDraft)) return;
    const out = look ? null : await cropToCoverBlob(blob);
    const cur = target === 'inside' ? decoDraft.inside.bg : decoDraft.cover;
    const other = target === 'inside' ? decoDraft.cover : decoDraft.inside.bg;
    const shared = other.type === 'image' && other.value === cur.value; // 表紙と同じ画像を使っているときは消さない
    const prev = cur.type === 'image' && !shared && pendingImages[cur.value]; // 同じ場所で前に選んだ写真は使わない（もう一方の場所の写真は残す）
    if (prev) { URL.revokeObjectURL(prev.url); delete pendingImages[cur.value]; }
    const id = look ? '' : addPending('cover', out);
    if (target === 'inside') { decoDraft.inside.bg = { type: 'image', value: id }; decoDraft.inside.bgDim = 15; }
    else { if (cur.type !== 'image') decoDraft.prevCover = { ...cur }; decoDraft.cover = look; }
    decoRefresh();
  } catch (err) { toast(err.message); }
}

// 表紙の画像の位置・大きさを直す
async function decoAdjust() {
  try {
    const look = await cutAgain('cover', decoDraft.cover);
    if (!look || !decoDraft) return;
    decoDraft.cover = look;
    decoRefresh();
  } catch (err) { toast(err.message); }
}

// 表紙と同じ画像を、棚の中の背景にする（画像は複製せず、同じ asset を参照する）
function decoInSameCover() {
  const d = decoDraft;
  if (d.cover.type !== 'image') return;
  d.inside.bg = { type: 'image', value: d.cover.value };
  d.inside.bgDim = 15;
  decoRefresh();
}

// 表紙の画像を外す（前の色。なければ最初の色）
function decoUnimage() {
  const d = decoDraft;
  if (d.cover.type !== 'image') return;
  const shared = d.inside.bg.type === 'image' && d.inside.bg.value === d.cover.value;
  const prev = !shared && pendingImages[d.cover.value];
  if (prev) { URL.revokeObjectURL(prev.url); delete pendingImages[d.cover.value]; }
  d.cover = d.prevCover || { type: 'color', value: Store.FOLDER_COLORS[0] };
  const more = $('#deco-cover-more');
  if (more) more.open = true;
  decoRefresh();
}

async function decoCardPhoto(cardId) {
  const c = cardById(cardId);
  const a = c?.photo && (await Store.loadAssets()).find((x) => x.id === c.photo);
  if (a) await decoUseBlob(a.blob);
}

async function decoSave() {
  await decoBusy;
  if (!decoDraft) return; // 待っている間に閉じられた
  const f = folderById(decoDraft.fid);
  if (!f) { closeModal(); return; }
  const draft = { ...f, icon: decoDraft.icon, cover: decoDraft.cover, stickers: decoDraft.stickers, inside: decoDraft.inside };
  const used = pendingOf(draft.cover, draft.inside.bg);
  try {
    const saved = await Store.saveFolder(draft, used.map(({ id, kind, blob }) => ({ id, kind, blob })));
    Object.assign(f, saved);
    syncAssets(await Store.loadAssets());
    keepSet(KEEP.decoDone, '1');
    closeModal(); toast('保存しました'); render();
  } catch (err) { toast(err.message); }
}

// 棚のタイルを長押し（0.6秒）すると ⋯メニューが開く（デコはそこから）。そのあとの「ひらく」は しない
function initDecoLongPress() {
  let timer = null, sx = 0, sy = 0, fired = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest?.('.etile[data-action=easy-open]');
    if (!t || !isEasy()) return;
    fired = false; sx = e.clientX; sy = e.clientY;
    stop();
    timer = setTimeout(() => { fired = true; shelfMenu(t.dataset.id); }, 600);
  });
  document.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) stop(); });
  ['pointerup', 'pointercancel'].forEach((n) => document.addEventListener(n, stop));
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('.etile[data-action=easy-open]')) e.preventDefault(); });
  // 長押しのあとに来る click は、app.js に渡さない
  document.addEventListener('click', (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
