'use strict';

/* ============================================================
 * かんたんモードの「かざる」（Issue #54、docs/design.md 5.18）
 * たなの ひょうし（folder.cover / folder.icon / assets の cover）をかざる。くわしいモードの「バインダーの編集」と同じデータ。
 * もよう・マークは自作（コードだけ。P1・P5）。写真は端末の中だけ（P2）。外には何も取りにいかない（P3）。
 * app.js より前に読み込む（coverHtml・coverStyle・pendingImages などは app.js にある）。
 * ============================================================ */

let decoDraft; // { fid, icon, cover, pattern:{pattern,value} }（保存するまで、たなには入れない）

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
  };
  const withPhoto = shelfCards(f).filter((c) => c.photo && assetUrl(c.photo));
  openModal(`
    <div class="decosheet">
      <h3>🎀 ひょうしを かざる</h3>
      <div class="decoprev" id="deco-preview"></div>
      <div class="field"><span>いろ</span>
        <div class="swatches" id="deco-colors">${Store.FOLDER_COLORS.map((c, i) => decoBtn('color', c, 'いろ：' + COLOR_NAMES[i], `background:${c}`)).join('')}${
          GRADS.map(([a, b], i) => decoBtn('grad', String(i), 'グラデーション' + (i + 1), `background:linear-gradient(135deg,${a},${b})`)).join('')}</div>
      </div>
      <div class="field"><span>もよう</span>
        <div class="swatches" id="deco-patterns">${Store.COVER_PATTERNS.map((pt) => decoBtn('pattern', pt, 'もよう：' + PATTERN_NAMES[pt], coverStyle({ type: 'pattern', value: '#ffb3d1', pattern: pt }))).join('')}</div>
        <span>もようの いろ</span>
        <div class="swatches" id="deco-pbase">${Store.FOLDER_COLORS.map((c, i) => decoBtn('pbase', c, 'もようの いろ：' + COLOR_NAMES[i], `background:${c}`)).join('')}</div>
      </div>
      <div class="field"><span>しゃしん</span>
        <label class="btn filebtn decofile">🖼️ じぶんの しゃしんから<input type="file" accept="image/*" data-action="deco-photo" class="vh"></label>
        <p class="muted">この たんまつの中だけで つかうよ。ほかの人には みえないよ。</p>
        <span>このたなの カードから</span>
        ${withPhoto.length ? `<div class="swatches" id="deco-cards">${withPhoto.map((c) => decoBtn('cardphoto', c.id, `${c.name || c.no || 'カード'}の しゃしんを つかう`, `background:center/cover url(${assetUrl(c.photo)})`)).join('')}</div>`
          : '<p class="muted" id="deco-nocards">しゃしんの あるカードが まだ ないよ</p>'}
      </div>
      <div class="field"><span>マーク</span>
        <div class="swatches" id="deco-marks">${Store.FOLDER_EMOJIS.map((e) => decoBtn('emoji', e, 'マーク：' + e, '', e)).join('')}</div>
      </div>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">やめる</button>
        <button type="button" class="btn primary" data-action="deco-save">できた！</button>
      </div></div>
    </div>`);
  $('#modal .sheet').scrollTop = 0;
  decoRefresh();
}

function decoRefresh() {
  const d = decoDraft;
  const f = folderById(d.fid);
  $('#deco-preview').innerHTML = coverHtml({ icon: d.icon, cover: d.cover }, null) + `<div class="nm">${esc(f.name)}</div>`;
  const mark = (sel, on) => document.querySelectorAll(sel).forEach((b) => { const v = on(b); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  mark('#deco-colors [data-action=deco-color]', (b) => d.cover.type === 'color' && b.dataset.v === d.cover.value);
  mark('#deco-colors [data-action=deco-grad]', (b) => d.cover.type === 'gradient' && b.dataset.v === String(d.cover.value));
  mark('#deco-patterns .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.pattern);
  mark('#deco-pbase .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.value);
  mark('#deco-cards .sw', () => false);
  mark('#deco-marks .sw', (b) => d.icon.type === 'emoji' && b.dataset.v === d.icon.value);
}

// 切り抜いた写真を、保存前の画像として持つ（保存するまで assets には入れない）
async function decoUseBlob(blob) {
  try {
    const out = await cropToCoverBlob(blob);
    releasePending(); // 前に選んだ写真は使わない
    const id = 'img' + uid();
    pendingImages[id] = { id, kind: 'cover', blob: out, url: URL.createObjectURL(out) };
    decoDraft.cover = { type: 'image', value: id };
    decoRefresh();
  } catch (err) { toast(err.message); }
}

async function decoCardPhoto(cardId) {
  const c = cardById(cardId);
  const a = c?.photo && (await Store.loadAssets()).find((x) => x.id === c.photo);
  if (a) await decoUseBlob(a.blob);
}

async function decoSave() {
  const f = folderById(decoDraft.fid);
  if (!f) { closeModal(); return; }
  const draft = { ...f, icon: decoDraft.icon, cover: decoDraft.cover };
  const used = [draft.cover].filter((x) => x.type === 'image').map((x) => pendingImages[x.value]).filter(Boolean);
  try {
    const saved = await Store.saveFolder(draft, used.map(({ id, kind, blob }) => ({ id, kind, blob })));
    Object.assign(f, saved);
    syncAssets(await Store.loadAssets());
    closeModal(); toast('ひょうしが できたよ！'); render();
  } catch (err) { toast(err.message); }
}

// たなのタイルを長押し（0.6秒）すると かざる画面が開く。そのあとの「ひらく」は しない
function initDecoLongPress() {
  let timer = null, sx = 0, sy = 0, fired = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest?.('.etile[data-action=easy-open]');
    if (!t || !isEasy()) return;
    fired = false; sx = e.clientX; sy = e.clientY;
    stop();
    timer = setTimeout(() => { fired = true; decoForm(t.dataset.id); }, 600);
  });
  document.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) stop(); });
  ['pointerup', 'pointercancel'].forEach((n) => document.addEventListener(n, stop));
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('.etile[data-action=easy-open]')) e.preventDefault(); });
  // 長押しのあとに来る click は、app.js に渡さない
  document.addEventListener('click', (e) => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
