'use strict';

/* ============================================================
 * 番号が読めなかったときの助け（Issue #90、docs/design.md 5.12）
 * ① 番号のあたりの拡大：整えた写真のすみを 3 倍に拡大して見せる。自分の目で読んで打てる（タップで右下・左上に切りかえ）
 * ② 番号の候補ボタン：その棚に「全部の枚数」（goal）か学んだ形があるとき、足りない番号の次を1つ出す
 * どちらも画面に出すだけ。拡大画像は端末の中だけ（P2）・どこにも保存しない。外部へは何も取りにいかない（P3）。
 * ocr.js・goal.js より後、easy.js・bulk.js より前に読み込む。
 * ============================================================ */

const NOHELP_AREAS = [
  { key: 'bl2', name: '左下' },
  { key: 'br', name: '右下' },
  { key: 'tl', name: '左上' },
];
const NOHELP_SCALE = 3;

// 番号の候補：決まりがない棚では ''。exclude は、いま作業中でほかの行が使っている番号（同じ候補を何度も出さない）
function noCandidate(setId, exclude = []) {
  const f = state.folders.find((x) => x.catalogIds.includes(setId));
  const mine = state.cards.filter((c) => c.setId === setId);
  const used = new Set(exclude.filter(Boolean));
  if (f?.goal) { // 全部の枚数：足りない番号のうち、いちばん前のもの
    return goalMissing(f).map((m) => m.no).find((no) => !used.has(no)) || '';
  }
  const sh = CardOcr.learnShapes(mine.map((c) => c.no))[0]; // 学んだ形（この棚の番号から）
  if (!sh) return '';
  let last = 0;
  const re = new RegExp(`^${sh.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([0-9]{${sh.digits}})$`);
  for (const no of [...mine.map((c) => c.no), ...used]) {
    const m = re.exec(String(no || '').trim());
    if (m) last = Math.max(last, parseInt(m[1], 10));
  }
  const next = last + 1;
  if (next >= 10 ** sh.digits) return '';
  return sh.prefix + String(next).padStart(sh.digits, '0');
}

const noHelpHtml = () => `<div class="nohelp" hidden>
  <p class="muted small nohelp-cap">番号のあたり（<span class="nohelp-area">左下</span>）を拡大しています。見ながら番号を入れられます</p>
  <canvas class="nozoom" role="img" aria-label="番号のあたりの拡大"></canvas>
  <div class="nohelp-btns">
    <button type="button" class="btn small nohelp-next" data-action="nohelp-next">見えにくいとき：<span class="nohelp-nextname">右下</span>を見る</button>
    <button type="button" class="btn small nohelp-cand" data-action="nohelp-cand" hidden></button>
  </div>
</div>`;

// 見せる・隠す・描きなおす。opts = { blob, setId, show, exclude() }。入力の値は box のそばの番号欄を見る
async function noHelpUpdate(box, opts) {
  if (!box) return;
  if (opts) box._opts = opts;
  const o = box._opts;
  if (!o) return;
  const input = box.closest('form, li')?.querySelector('input[name=no]');
  const empty = !String(input?.value ?? '').trim();
  const show = !!(o.show && o.blob && empty);
  box.hidden = !show;
  if (!show) return;
  const area = box._area || 0;
  const cand = noCandidate(o.setId, o.exclude ? o.exclude() : []);
  const cb = box.querySelector('.nohelp-cand');
  cb.hidden = !cand;
  cb.dataset.no = cand;
  cb.textContent = cand ? `候補：${cand}` : '';
  cb.setAttribute('aria-label', cand ? `番号の候補 ${cand} を入れる` : '');
  box.querySelector('.nohelp-area').textContent = NOHELP_AREAS[area].name;
  box.querySelector('.nohelp-nextname').textContent = NOHELP_AREAS[(area + 1) % NOHELP_AREAS.length].name;
  box.querySelector('canvas').setAttribute('aria-label', `番号のあたりの拡大（${NOHELP_AREAS[area].name}）`);
  const sig = `${area}`;
  if (box._drawn === o.blob && box._sig === sig) return; // 同じ写真・同じ場所は描きなおさない
  box._drawn = o.blob; box._sig = sig;
  const tok = (box._tok = (box._tok || 0) + 1);
  let bmp = null;
  try {
    bmp = await createImageBitmap(o.blob);
    if (box._tok !== tok) return;
    const r = CardOcr.regions(bmp.width, bmp.height).find((x) => x.key === NOHELP_AREAS[area].key);
    const cv = box.querySelector('canvas');
    cv.width = r.w * NOHELP_SCALE; cv.height = r.h * NOHELP_SCALE;
    const x = cv.getContext('2d');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, r.x, r.y, r.w, r.h, 0, 0, cv.width, cv.height);
    cv.dataset.area = NOHELP_AREAS[area].key;
    cv.dataset.drawn = String(Date.now());
  } catch { box._drawn = null; } finally { if (bmp?.close) bmp.close(); }
}

function noHelpNext(el) {
  const box = el.closest('.nohelp');
  if (!box) return;
  box._area = ((box._area || 0) + 1) % NOHELP_AREAS.length;
  noHelpUpdate(box);
}

// 候補を番号欄に入れる（input を知らせて、ほかの表示も更新する）
function noHelpUseCand(el) {
  const box = el.closest('.nohelp');
  const input = box?.closest('form, li')?.querySelector('input[name=no]');
  if (!input || !el.dataset.no) return;
  input.value = el.dataset.no;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  noHelpUpdate(box);
  input.focus();
}

// 番号欄を打ったとき、同じフォームの助けを見なおす
function noHelpRefresh(input) {
  const box = input.closest('form, li')?.querySelector('.nohelp');
  if (box) noHelpUpdate(box);
}
