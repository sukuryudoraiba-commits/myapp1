'use strict';

/* ============================================================
 * かんたんモード（Issue #44、docs/design.md 5.14）
 * 画面の言葉は「棚」と「カード」だけ。データの名前は今のまま（棚＝弾＋バインダーを1つずつ）。
 * 言葉は中学生以上向け：やさしいが子どもっぽくしない（Issue #60）。
 * 写真は端末の中だけ（P2）。外には何も取りにいかない（P3）。
 * app.js より前に読み込む（関数と const は、app.js と同じ場所にある）。
 * ============================================================ */

const isEasy = () => state.mode === 'easy';
// 保存されたモードがないときの初期値。ふつうは かんたん。テストが「cc.defaultMode = detail」を入れたときだけ 詳細
const defaultMode = () => (keepGet('cc.defaultMode') === 'detail' ? 'detail' : 'easy');

// 棚の中のカード（持っているものだけ）と、棚に入っている枚数
const shelfCards = (f) => folderCards(f).filter((c) => c.qty > 0);
const shelfCount = (f) => shelfCards(f).reduce((n, c) => n + c.qty, 0);
const shelfOf = (c) => state.folders.find((f) => f.catalogIds.includes(c.setId));

// 消す途中（元に戻せる5秒間）の棚は、画面から隠す
let pendingDel = null;
const visibleShelves = () => state.folders.filter((f) => f.id !== pendingDel?.id);
const moreBtn = (id, name) => `<button class="emore" data-action="shelf-menu" data-id="${esc(id)}" aria-label="棚「${esc(name)}」のメニュー" aria-haspopup="dialog">${ic('dots')}</button>`;

// ---- はじめての案内（Issue #74）：データがない状態で はじめて開いたときだけ。× で閉じたら二度と出さない（localStorage。値がなくても壊れない）
const guideShown = () => keepGet(KEEP.guideOn) === '1' && keepGet(KEEP.guideOff) !== '1';
function guideHtml() {
  if (!guideShown()) return '';
  const done = [visibleShelves().length > 0, state.cards.some((c) => c.qty > 0), keepGet(KEEP.decoDone) === '1'];
  const cur = done.indexOf(false);
  const steps = ['棚を作る（例：シーズン1）', 'カードを撮って追加', 'デコして楽しむ'];
  return `<section class="notice eguidecard" id="easy-guide" aria-label="はじめての案内">
    <button type="button" class="stclose gclose" data-action="guide-off" aria-label="案内を閉じる">${ic('x')}</button>
    <b>はじめての使いかた</b>
    <ol class="gsteps">${steps.map((t, i) => `<li class="${done[i] ? 'done' : i === cur ? 'now' : ''}"${i === cur ? ' aria-current="step"' : ''}><span class="gmark"${done[i] ? ' role="img" aria-label="終わり"' : ' aria-hidden="true"'}>${done[i] ? ic('check') : i + 1}</span><span class="gtext">${t}</span></li>`).join('')}</ol>
  </section>`;
}

function easyHomeHtml() {
  const shelves = visibleShelves();
  const tiles = shelves.map((f) => `
    <div class="etilewrap">
      <button class="etile" data-action="easy-open" data-id="${esc(f.id)}" aria-label="棚「${esc(f.name)}」を開く（${shelfCount(f)}枚）">
        ${coverHtml(f, null)}
        <span class="enm">${esc(f.name)}</span>
        <span class="ecnt">${shelfCount(f)}枚${f.goal ? ` <span class="epct" data-pct>${goalStats(f).pct}%</span>` : ''}</span>
        ${f.goal ? `<span class="etbar" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goalStats(f).pct}"><i style="width:${goalStats(f).pct}%"></i></span>` : ''}
      </button>
      ${moreBtn(f.id, f.name)}
    </div>`).join('');
  return `
    ${guideHtml()}
    <h2 class="etitle">マイ棚</h2>
    ${shelves.length ? '' : '<p class="eguide" id="easy-first">「＋ 棚を作る」を押して、最初の棚を作りましょう。</p>'}
    <div class="etiles" id="easy-shelves">
      ${tiles}
      <button class="etile eadd" data-action="easy-new-shelf"><span class="cover">＋</span><span class="enm">＋ 棚を作る</span></button>
    </div>`;
}

// 棚の中：カードを写真で大きく並べる。追加は右下の「＋」だけ（空のときは、中央に大きなボタンを1つ）
const easyCamInput = '<input type="file" accept="image/*" capture="environment" data-action="easy-photo" class="vh">';
const easyCamLabel = (cls, text) => `<label class="btn ${cls} filebtn easycam">${ic('camera')} ${text}${easyCamInput}</label>`;

// ---- 棚の中の検索・並べ替え・大きさ（Issue #64）
// 検索用にそろえる：全角/半角（NFKC）・大文字小文字・カタカナ→ひらがな
const normKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60)).replace(/\s+/g, ' ').trim();

// 並べ替えと検索をかけた、棚の中のカード
function shelfView(f) {
  const { sort, dir } = state.view;
  const words = normKey(state.shelfQ).split(' ').filter(Boolean);
  let list = shelfCards(f);
  if (words.length) list = list.filter((c) => { const h = normKey(`${c.name} ${c.no} ${c.rarity}`); return words.every((w) => h.includes(w)); });
  const idx = new Map(list.map((c, i) => [c.id, i]));
  const rank = (r) => { const i = RARITIES.indexOf(r); return i < 0 ? RARITIES.length : i; };
  const text = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });
  const key = {
    added: (a, b) => (a.createdAt || 0) - (b.createdAt || 0),
    no: (a, b) => text(a.no, b.no),
    name: (a, b) => text(a.name, b.name),
    rarity: (a, b) => rank(a.rarity) - rank(b.rarity) || text(a.rarity, b.rarity),
    qty: (a, b) => a.qty - b.qty,
  }[sort];
  const sign = dir === 'desc' ? -1 : 1;
  const empty = (c) => (sort === 'no' ? !c.no : sort === 'name' ? !c.name : sort === 'rarity' ? !c.rarity : false);
  return list.sort((a, b) => (empty(a) - empty(b)) || sign * key(a, b) || (a.createdAt || 0) - (b.createdAt || 0) || idx.get(a.id) - idx.get(b.id)); // 空の項目はいつも最後
}

function shelfCardHtml(c) {
  const u = photoUrl(c);
  const label = `${c.name || c.no || 'カード'}${c.no && c.name ? `（${c.no}）` : ''}${c.qty > 1 ? `、${c.qty}枚` : ''}`;
  return `<button class="ecard" data-action="easy-card" data-id="${esc(c.id)}" aria-label="${esc(label)}を見る">
    <span class="eph" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}${c.qty > 1 ? `<span class="eqty">×${c.qty}</span>` : ''}</span>
    <span class="ecn">${esc(c.name || c.no || 'カード')}</span>${c.no && c.name ? `<span class="eno">${esc(c.no)}</span>` : ''}
  </button>`;
}
const shelfItemsHtml = (list) => list.map(shelfCardHtml).join('');

// ---- 棚の中のページの見た目（Issue #65）：背景・ページの見た目・カードのふち
const POCKETS = 9; // バインダー表示は 1ページ 9ポケット（3×3）
const pageCount = (n) => Math.max(1, Math.ceil(n / POCKETS));
const insideOf = (f) => f.inside || { bg: { type: 'none', value: '' }, layout: 'list', frame: 'none' };

// 背景の style。写真は暗くして、カードの文字が読めるようにする
function insideBgStyle(bg) {
  if (!bg || bg.type === 'none') return '';
  if (bg.type === 'image') {
    const u = assetUrl(bg.value);
    return u ? `background:linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.5)),center/cover no-repeat url(${u})` : '';
  }
  return coverStyle(bg);
}
// 「パステル」のふちの色：表紙の色を白と混ぜる（#rrggbb）
function pastelOf(cover) {
  const base = cover.type === 'gradient' ? (GRADS[Number(cover.value)] || GRADS[0])[0] : cover.type === 'image' ? Store.FOLDER_COLORS[0] : cover.value;
  const m = /^#([0-9a-f]{6})$/i.exec(base || '');
  const n = m ? parseInt(m[1], 16) : 0xffb3d1;
  const mix = (v) => Math.round(v * 0.55 + 255 * 0.45).toString(16).padStart(2, '0');
  return `#${mix(n >> 16 & 255)}${mix(n >> 8 & 255)}${mix(n & 255)}`;
}
function shelfBgAttrs(f) {
  const ins = insideOf(f);
  const hasbg = ins.bg.type !== 'none' && !!insideBgStyle(ins.bg);
  const cls = `shelfbg fr-${ins.frame} lay-${ins.layout}${hasbg ? ' hasbg' : ''}${ins.layout === 'binder' && state.shelfPage > 0 ? ' nostk' : ''}`;
  return { cls, style: `${hasbg ? insideBgStyle(ins.bg) + ';' : ''}--fc:${pastelOf(f.cover)}` };
}

// バインダー表示：9ポケットのページ。下の「‹ 1 / 3 ›」とスワイプでめくる
function shelfBinderHtml(list) {
  const pages = pageCount(list.length);
  state.shelfPage = Math.min(Math.max(0, state.shelfPage), pages - 1);
  const p = state.shelfPage;
  const pockets = Array.from({ length: POCKETS }, (_, i) => { const c = list[p * POCKETS + i]; return `<div class="bpocket${c ? '' : ' blank'}">${c ? shelfCardHtml(c) : ''}</div>`; }).join('');
  return `<div class="bpages" id="easy-cards" data-page="${p}">${pockets}</div>
    <div class="bpager" id="shelf-pager">
      <button class="btn etool" data-action="shelf-page-prev" aria-label="前のページ" ${p <= 0 ? 'disabled' : ''}>‹</button>
      <span id="shelf-pageno" role="status" aria-live="polite">${p + 1} / ${pages}</span>
      <button class="btn etool" data-action="shelf-page-next" aria-label="次のページ" ${p >= pages - 1 ? 'disabled' : ''}>›</button>
    </div>`;
}

// カードの並びの部分（検索のたびに、ここだけ入れ替える。入力欄のフォーカスを保つため）
function shelfListHtml(f) {
  const total = shelfCards(f).length;
  const list = shelfView(f);
  const hits = state.shelfQ.trim() ? `<p class="ehits" id="easy-hits" role="status">${list.length}件</p>` : '';
  if (!total) return `<div class="eguide" id="easy-empty"><p>まだカードがありません。下のボタンから、カードを撮って追加できます。</p>${easyCamLabel('primary', 'カードを追加')}<label class="btn small filebtn" id="empty-shoot">${ic('camera')} 続けて撮る<input type="file" accept="image/*" capture="environment" data-action="shoot-photo" class="vh"></label><label class="btn small filebtn" id="empty-bulk">${ic('image')} 写真をまとめて選ぶ<input type="file" accept="image/*" multiple data-action="bulk-photos" class="vh"></label></div>`;
  if (!list.length) return `${hits}<p class="eguide" id="easy-nohit">見つかりません</p>`;
  if (insideOf(f).layout === 'binder') return `${hits}${shelfBinderHtml(list)}`;
  return `${hits}<div class="ecards ${state.view.size}" id="easy-cards">${shelfItemsHtml(list)}</div>`;
}

function refreshShelfList() {
  const f = state.binder && folderById(state.binder.id);
  const box = document.getElementById('easy-list');
  if (f && box) box.innerHTML = shelfListHtml(f);
  const bg = document.getElementById('shelf-bg'); // バインダー表示は、シールが1ページ目の上にだけ重なる
  if (f && bg) bg.classList.toggle('nostk', insideOf(f).layout === 'binder' && state.shelfPage > 0);
}

function shelfPage(d) {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  const pages = pageCount(shelfView(f).length);
  state.shelfPage = Math.min(Math.max(0, state.shelfPage + d), pages - 1);
  refreshShelfList();
}

// バインダー表示のページを、左右のスワイプ（50px以上）でめくる。スワイプのあとは、カードを開かない
function initShelfSwipe() {
  let sx = 0, sy = 0, on = false, swiped = false;
  document.addEventListener('pointerdown', (e) => {
    on = !!e.target.closest?.('.bpages') && e.isPrimary;
    swiped = false; sx = e.clientX; sy = e.clientY;
  });
  const end = (e) => {
    if (!on) return;
    on = false;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (e.type === 'pointerup' && Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { swiped = true; shelfPage(dx < 0 ? 1 : -1); }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('click', (e) => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true);
}

// 並べ替え（向きもふくめて1つの選択）
const SORT_OPTS = [
  ['added:asc', '追加順（古い順）'], ['added:desc', '追加順（新しい順）'],
  ['no:asc', '番号順 ↑'], ['no:desc', '番号順 ↓'],
  ['name:asc', '名前順 ↑'], ['name:desc', '名前順 ↓'],
  ['rarity:asc', 'レアリティ順 ↑'], ['rarity:desc', 'レアリティ順 ↓'],
  ['qty:asc', '枚数順 ↑'], ['qty:desc', '枚数順 ↓'],
];

// 1行にまとめる：検索（アイコン）／並べ替え（1つの選択）／表示の大きさ（アイコン1つで 大⇔小）
function shelfToolbarHtml() {
  const v = state.view;
  const large = v.size === 'large';
  const cur = `${v.sort}:${v.dir}`;
  return `<div class="etools" id="shelf-tools" role="toolbar" aria-label="棚の表示">
    <button class="btn etool" data-action="shelf-search-toggle" aria-label="検索" aria-expanded="${state.shelfSearch}">${ic('search')}</button>
    <select class="etool esortby" data-action="shelf-sort-by" aria-label="並べ替え">${SORT_OPTS.map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <button class="btn etool" data-action="shelf-size-toggle" data-size="${v.size}" aria-label="表示の大きさ：${large ? '大' : '小'}（押すと${large ? '小' : '大'}にします）">${ic(large ? 'gridL' : 'gridS')}</button>
  </div>
  ${state.shelfSearch ? `<input class="esearch" id="shelf-q" type="search" inputmode="search" autocomplete="off" aria-label="名前・番号・レアリティで検索" placeholder="名前・番号・レアリティで検索" value="${esc(state.shelfQ)}">` : ''}`;
}

async function saveView(part) {
  state.view = { ...state.view, ...part }; // 先に画面へ。続けて押されても、前の変更を上書きしない
  render();
  await Store.saveView(state.view);
}

function easyShelfHtml() {
  const f = folderById(state.binder.id);
  if (!f) { state.binder = null; return easyHomeHtml(); }
  const has = shelfCards(f).length > 0;
  const at = shelfBgAttrs(f);
  return `
    <div class="${at.cls}" id="shelf-bg" style="${esc(at.style)}">${stickersHtml(f.stickers, 'inside')}
    <div class="ehead"><button class="btn" data-action="easy-back">${ic('back')} マイ棚</button> <button class="btn decobtn" data-action="deco-open" data-id="${esc(f.id)}">${ic('party')} デコ</button> ${moreBtn(f.id, f.name)}</div>
    <h2 class="etitle" id="easy-shelf-name">${esc(f.name)} <small id="easy-shelf-count">${shelfCount(f)}枚</small></h2>
    ${goalBarHtml(f)}
    ${f.goal && state.shelfMissing ? `<div id="easy-list">${goalMissingHtml(f)}</div><span class="vh easycam">${easyCamInput}</span>`
      : has ? `${shelfToolbarHtml()}<div id="easy-list">${shelfListHtml(f)}</div><span class="vh easycam">${easyCamInput}</span>` : shelfListHtml(f)}
    </div>`;
}

function easySettingsHtml() {
  return `
    <h2 class="etitle">設定</h2>
    <div class="notice" id="mode-box">
      <label class="check emode"><input type="checkbox" data-action="mode-toggle"> 詳細モード</label>
      <p>オンにすると、リストの取り込みなど、より細かい機能が使えます。追加したカードはそのままです。</p>
    </div>
    ${themeSettingsHtml()}
    <h2>バックアップ</h2>
    <div class="notice" id="easy-backup">
      <p id="keep-backup">最後に保存した日：${backupLabel()}</p>
      <div class="stack">
        <button class="btn block" data-action="export">${ic('download')} バックアップを保存</button>
        <label class="btn block filebtn">${ic('upload')} バックアップから復元
          <input type="file" accept="application/json,.json" data-action="import" class="vh">
        </label>
      </div>
    </div>
    <h2>このアプリについて</h2>
    <div class="notice" id="rights">
      <ul class="rights-list">
        <li>このアプリは、個人が作った<b>非公式</b>の整理アプリです。特定の作品や会社とは関係ありません。</li>
        <li>カードの写真は、この端末の中だけに保存されます。外には送られません。</li>
        <li>ネットから画像や情報を取ってくることはありません。</li>
        <li>個人で楽しむ範囲で使ってください。</li>
      </ul>
      <div id="app-version">バージョン ${APP_VERSION}</div>
    </div>`;
}

// ---- 棚の管理：名前の変更・並べ替え・削除（⋯メニュー）
function shelfMenu(id) {
  const f = folderById(id);
  if (!f) return;
  openModal(`<h3 id="shelf-menu-title">${esc(f.name)}</h3>
    <div class="estack" id="shelf-menu">
      <button class="btn" data-action="shelf-rename" data-id="${esc(id)}">${ic('pencil')} 名前を変更</button>
      <button class="btn" data-action="shelf-goal" data-id="${esc(id)}">${ic('chart')} 全部の枚数</button>
      <button class="btn" data-action="deco-open" data-id="${esc(id)}">${ic('party')} デコ</button>
      <button class="btn" data-action="shelf-sort" data-id="${esc(id)}">${ic('swap')} 並べ替え</button>
      <button class="btn danger" data-action="shelf-delete" data-id="${esc(id)}">${ic('trash')} 削除</button>
      <button class="btn" data-action="close">閉じる</button>
    </div>`);
}

function shelfRenameForm(id) {
  const f = folderById(id);
  if (!f) return;
  openModal(`<h3>名前を変更</h3>
    <form class="form" data-form="shelf-rename" data-id="${esc(id)}">
      <label>棚の名前<input name="name" required maxlength="${Store.LIMITS.name}" autocomplete="off" value="${esc(f.name)}"></label>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary">保存</button>
      </div></div>
    </form>`);
  $('#modal input[name=name]').select();
}

async function shelfRename(id, name) {
  const f = folderById(id);
  name = String(name ?? '').trim().slice(0, Store.LIMITS.name);
  if (!f || !name) return;
  Object.assign(f, await Store.saveFolder({ ...f, name }));
  closeModal();
  toast('名前を変更しました');
  render();
}

function shelfSortHtml(id) {
  const list = visibleShelves();
  return `<h3>並べ替え</h3>
    <ol class="esort" id="shelf-sort-list">${list.map((f, i) => `<li class="${f.id === id ? 'on' : ''}">
      <span class="esn">${esc(f.name)}</span>
      <button class="btn" data-action="shelf-up" data-id="${esc(f.id)}" aria-label="「${esc(f.name)}」を上へ" ${i === 0 ? 'disabled' : ''}>${ic('up')}</button>
      <button class="btn" data-action="shelf-down" data-id="${esc(f.id)}" aria-label="「${esc(f.name)}」を下へ" ${i === list.length - 1 ? 'disabled' : ''}>${ic('down')}</button>
    </li>`).join('')}</ol>
    <div class="estack"><button class="btn primary" data-action="close">完了</button></div>`;
}
const shelfSort = (id) => openModal(shelfSortHtml(id));

// 順番を入れ替えて、order を 0,1,2… に振りなおして保存する
async function shelfMove(id, dir) {
  const list = visibleShelves();
  const i = list.findIndex((f) => f.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  for (const [n, f] of list.entries()) if (f.order !== n) Object.assign(f, await Store.saveFolder({ ...f, order: n }));
  state.folders.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  openModal(shelfSortHtml(id));
  document.querySelector(`#shelf-sort-list [data-action=shelf-${dir < 0 ? 'up' : 'down'}][data-id="${id}"]`)?.focus();
  render();
}

function shelfDeleteAsk(id) {
  const f = folderById(id);
  if (!f) return;
  openModal(`<h3>棚を削除</h3>
    <p id="shelf-delete-msg">「${esc(f.name)}」を削除しますか？ 中のカード ${shelfCount(f)} 枚と写真も消えます。元に戻せません。</p>
    <div class="estack">
      <button class="btn danger" id="shelf-delete-go" data-action="shelf-delete-go" data-id="${esc(id)}">削除</button>
      <button class="btn" data-action="close">キャンセル</button>
    </div>`);
}

// 削除は5秒あとに実行する。その間に「元に戻す」を押せば、何も消えない（その間に読み込みなおしても棚は残る）
const UNDO_MS = 5000;
async function flushPendingDelete() {
  const p = pendingDel;
  if (!p) return;
  clearTimeout(p.timer);
  await Store.deleteFolder(p.id, true);
  pendingDel = null;
  await load();
}
async function shelfDelete(id) {
  await flushPendingDelete();
  if (!folderById(id)) return;
  closeModal();
  if (state.binder?.id === id) state.binder = null;
  pendingDel = { id, timer: setTimeout(async () => { try { await flushPendingDelete(); } catch { toast('削除できませんでした'); } render(); }, UNDO_MS) };
  render();
  undoToast('削除しました', UNDO_MS);
}
function shelfUndoDelete() {
  if (!pendingDel) return;
  clearTimeout(pendingDel.timer);
  pendingDel = null;
  toast('元に戻しました');
  render();
}

// ---- 棚を作る（名前だけ）。表紙の色は、できた順にかわる（ensureBinders）
function easyShelfForm() {
  openModal(`<h3>棚を作る</h3>
    <form class="form" data-form="easy-shelf">
      <label>棚の名前<input name="name" required maxlength="${Store.LIMITS.name}" autocomplete="off" placeholder="例：ほしぞらシーズン1"></label>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary">作る</button>
      </div></div>
    </form>`);
  $('#modal input[name=name]').focus();
}

async function easyCreateShelf(name) {
  const set = await Store.saveSet({ id: uid(), name, total: 0, rules: [], createdAt: Date.now() });
  state.sets.push(set);
  await ensureBinders();
  const f = state.folders.find((x) => x.catalogIds.includes(set.id));
  state.binder = { id: f.id, page: 0, show: 'all' };
  closeModal();
  render();
  window.scrollTo(0, 0);
}

// 棚に、カードを入れる「まとまり」がなければ作る（詳細モードで作った、からっぽのバインダー用）
async function shelfSet(f) {
  const have = f.catalogIds.map(setById).find(Boolean);
  if (have) return have;
  const set = await Store.saveSet({ id: uid(), name: f.name, total: 0, rules: [], createdAt: Date.now() });
  state.sets.push(set);
  const saved = await Store.saveFolder({ ...f, catalogIds: [...f.catalogIds, set.id] });
  Object.assign(f, saved);
  return set;
}

// ---- カードを追加：撮る → 大きく見せる → 「追加」だけ
let easyDraft = null; // { setId, photo: {id, blob, url}, no, touched }
function dropEasyDraft() {
  if (easyDraft?.photo?.url) URL.revokeObjectURL(easyDraft.photo.url);
  easyDraft = null;
}

async function startEasyAdd(file, wantNo = '') {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  let image, corner, photo, set;
  try {
    set = await shelfSet(f);
    const fit = await FitUi.run(file); // 切り抜き・まっすぐ（見つからないときは、もとの写真のままも選べる）
    if (!fit) return;
    image = fit.image; // 読み取りは、ととのえた大きめの画像で
    corner = fit.hires; // 番号のすみは、元の写真からの高解像度で
    photo = { id: 'ph' + uid(), blob: fit.blob, url: URL.createObjectURL(fit.blob) };
  } catch (err) { toast(err.message || '写真を読み込めませんでした。もう一度試してください'); return; }
  dropEasyDraft();
  easyDraft = { setId: set.id, photo, touched: {}, choice: null, simNo: false, similar: [], found: null, done: false };
  openModal(`<h3>このカードを追加しますか？</h3>
    <form class="form" data-form="easy-add">
      <div class="ebig" id="easy-preview" style="background-image:url(${esc(photo.url)})"></div>
      <p class="eread" id="easy-read" data-state="reading" role="status">読み取り中…</p>
      <div id="easy-extra"></div>
      <label>名前（任意）<input name="name" maxlength="${Store.LIMITS.name}" autocomplete="off"></label>
      <label>番号（任意）<input name="no" maxlength="${Store.LIMITS.no}" autocomplete="off"></label>
      ${noHelpHtml()}
      <label>レアリティ（任意）<input name="rarity" maxlength="${Store.LIMITS.rarity}" autocomplete="off" list="dl-erarity"></label>
      <datalist id="dl-erarity">${RARITIES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary" id="easy-save">追加</button>
      </div></div>
    </form>`);
  if (wantNo) { easyField('no').value = wantNo; easyDraft.touched.no = true; } // 足りない番号から来たときは、その番号を入れる
  easyRead(photo, image, set.id, easyDraft, corner); // 写真から名前・番号・レアリティの候補をさがす（うらで。できなくてもよい）
}

const easyField = (name) => $(`#modal form[data-form=easy-add] input[name=${name}]`);
const easyReadMsg = (state, text) => { const p = $('#easy-read'); if (p) { p.dataset.state = state; p.textContent = text; } };

async function easyRead(photo, image, setId, draft, corner) {
  const session = { cancelled: false, worker: null };
  scanSession = session; // 閉じたときに、読み取りもやめる（closeModal）
  let text = '';
  let ok = true;
  try { text = await CardOcr.recognize(image, session, () => {}, { shapes: knownShapes(setId), corner }); } catch { ok = false; }
  if (session.cancelled || easyDraft !== draft) return;
  if (scanSession === session) scanSession = null;
  const found = ok ? interpretScan(text, setId) : { no: '', name: '', rarity: '' };
  draft.found = found;
  if (found.no || found.name) {
    easyReadMsg('ok', '読み取れました');
    for (const k of ['name', 'no', 'rarity']) { // 自分で書いた欄は上書きしない
      const input = easyField(k);
      if (input && found[k] && !input.value && !draft.touched[k]) input.value = found[k];
    }
  } else {
    easyReadMsg('fail', '読み取れませんでした。そのまま追加できます');
  }
  if (!found.no) { // 番号が読めないときは、同じ棚の写真と見た目をくらべる（端末の中だけ）
    const sim = await similarCards(photo.blob, setId);
    if (easyDraft !== draft) return;
    draft.similar = sim;
  }
  draft.done = true;
  easyExtra();
}

// 「すでに持っています」または「このカードですか？」を出す（なければ消す）
function easyExtra() {
  const d = easyDraft, box = $('#easy-extra');
  if (!d || !box) return;
  const no = String(easyField('no')?.value ?? '').trim();
  const dup = ownedByNo(no, d.setId);
  if (dup && d.choice !== 'new') {
    const u = photoUrl(dup);
    box.innerHTML = `<div class="notice edup" id="easy-dup" role="alert">
      <div class="edupbody"><span class="eph s" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(dup.no)}</span>
        <b>すでに持っています。${dup.qty + 1}枚目にしますか？</b></div>
      <div class="estack">
        <button type="button" class="btn" id="easy-dup-inc" data-action="easy-dup-inc">枚数を増やす</button>
        <button type="button" class="btn" id="easy-dup-new" data-action="easy-dup-new">別のカードとして追加</button>
      </div></div>`;
  } else if (!no && d.similar.length && !d.simNo) {
    box.innerHTML = `<div class="notice" id="easy-similar"><b>このカードですか？</b>
      <div class="esims">${d.similar.map((c) => `<button type="button" class="esim" data-action="easy-sim-pick" data-id="${esc(c.id)}" aria-label="${esc(c.name || c.no || 'カード')}（${c.qty}枚）にする">
        <span class="eph" style="${esc(`background-image:url(${photoUrl(c)})`)}"></span><span class="ecn">${esc(c.name || c.no || 'カード')}</span></button>`).join('')}</div>
      <div class="estack"><button type="button" class="btn" id="easy-sim-no" data-action="easy-sim-no">違う</button></div></div>`;
  } else box.innerHTML = '';
  noHelpUpdate($('#modal [data-form=easy-add] .nohelp'), { blob: d.photo.blob, setId: d.setId, show: d.done }); // 読み取りが終わって番号が空なら、拡大と候補
}

const easyDoneModal = (card, title) => {
  const url = photoUrl(card);
  openModal(`<h3 id="easy-done" role="status">${esc(title)}</h3>
    <div class="ebig" style="${esc(url ? `background-image:url(${url})` : '')}"></div>
    <div class="estack">
      ${easyCamLabel('primary', 'もう1枚追加')}
      <button class="btn" data-action="close">完了</button>
    </div>`);
};

// もう持っているカードの枚数を1増やす（新しいカードは作らない）。そのカードに写真がなければ、この写真を使う
async function easyIncrease(card) {
  const d = easyDraft;
  if (!d || !card) return;
  const qty = Math.min(999, card.qty + 1);
  try { await saveCard({ ...card, qty }, card.photo ? null : { id: d.photo.id, blob: d.photo.blob }); } catch (err) { toast(err.message); return; }
  const saved = cardById(card.id);
  closeModal();
  render();
  easyDoneModal(saved, `${qty}枚になりました`);
}
const easyDupInc = () => easyIncrease(ownedByNo(String(easyField('no')?.value ?? '').trim(), easyDraft?.setId));
const easySimPick = (id) => easyIncrease(cardById(id));
async function easyDupNew() {
  if (!easyDraft) return;
  easyDraft.choice = 'new';
  easyExtra();
  await saveEasyAdd(new FormData($('#modal form[data-form=easy-add]')));
}

async function saveEasyAdd(fd) {
  const d = easyDraft;
  if (!d) return;
  const name = String(fd.get('name') ?? '').trim().slice(0, Store.LIMITS.name);
  const rawNo = String(fd.get('no') ?? '').trim().slice(0, Store.LIMITS.no);
  const rarity = String(fd.get('rarity') ?? '').trim().slice(0, Store.LIMITS.rarity);
  // 同じ番号のカードを もう持っているなら、枚数を増やすかたずねる（かならず自分で選ぶ）
  if (ownedByNo(rawNo, d.setId) && d.choice !== 'new') { easyExtra(); $('#easy-dup')?.scrollIntoView({ block: 'nearest' }); return; }
  // 番号がないとき・もう使っているときは自動。ほかは、書いてある（読めた）番号をそのまま使う
  const no = rawNo && !ownedByNo(rawNo, d.setId) ? rawNo : nextCardNo(d.setId);
  const have = state.cards.find((c) => c.setId === d.setId && c.no === no); // 名前つきで用意された空きがあれば使う
  const card = have ? { ...have, name: name || have.name, rarity: rarity || have.rarity, qty: Math.max(1, have.qty) }
    : { id: uid(), setId: d.setId, no, name, rarity, brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() };
  const first = state.cards.length === 0;
  try { await saveCard(card, { id: d.photo.id, blob: d.photo.blob }); } catch (err) { toast(err.message); return; }
  if (first) offerA2hs();
  const saved = cardById(card.id);
  closeModal(); // 下書きの写真は、ここで手放す
  render();
  easyDoneModal(saved, '追加しました');
}

// ---- カードを見る：ふつうのフォーム（ラベル＋入力）
function easyCard(id) {
  const c = cardById(id);
  if (!c) return;
  detailId = id;
  const u = photoUrl(c);
  openModal(`<h3 id="easy-card-title">${esc(c.name || 'カード')}</h3>
    <div class="ebig" id="easy-card-photo" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}</div>
    <div class="field"><span>枚数</span>
      <div class="stepper">
        <button type="button" data-action="easy-dec" aria-label="1枚減らす">−</button>
        <b id="easy-qty">${c.qty}枚</b>
        <button type="button" data-action="easy-inc" aria-label="1枚増やす">＋</button>
      </div>
    </div>
    <label class="elabel">名前<input data-easy="name" maxlength="${Store.LIMITS.name}" autocomplete="off" value="${esc(c.name)}"></label>
    <label class="elabel">番号<input data-easy="no" maxlength="${Store.LIMITS.no}" autocomplete="off" value="${esc(c.no)}"></label>
    <label class="elabel">レアリティ<input data-easy="rarity" maxlength="${Store.LIMITS.rarity}" autocomplete="off" list="dl-erarity" value="${esc(c.rarity)}"></label>
    <datalist id="dl-erarity">${RARITIES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
    <div class="field"><span>棚</span>
      <button class="btn" id="easy-shelf-btn" data-action="easy-move">${esc(shelfOf(c)?.name || '')}　別の棚へ移動</button>
    </div>
    ${sampleBox(c, true)}
    <div class="estack">
      <button class="btn danger" data-action="easy-del">${ic('trash')} 削除</button>
      <button class="btn" data-action="close">閉じる</button>
    </div>`);
}

async function easyRemove(c) {
  await Store.deleteCard(c.id);
  state.cards = state.cards.filter((x) => x.id !== c.id);
  if (c.photo) syncAssets(await Store.loadAssets());
  closeModal();
  toast('削除しました');
  render();
}

async function easyQty(d) {
  const c = cardById(detailId);
  if (!c) return;
  const qty = Math.min(999, c.qty + d);
  if (qty <= 0) {
    if (confirm('このカードを削除しますか？')) await easyRemove(c);
    return;
  }
  if (qty === c.qty) return;
  await saveCard({ ...c, qty });
  $('#easy-qty').textContent = `${qty}枚`;
  render();
}

function easyMoveList() {
  const c = cardById(detailId);
  const here = c && shelfOf(c);
  const others = state.folders.filter((f) => f !== here);
  openModal(`<h3>移動先の棚</h3>
    ${others.length ? `<div class="estack" id="easy-move-list">${others.map((f) => `<button class="btn" data-action="easy-move-to" data-id="${esc(f.id)}">${esc(f.name)}</button>`).join('')}</div>`
      : '<p id="easy-move-none">ほかの棚がありません。先に棚を作ってください。</p>'}
    <div class="estack"><button class="btn" data-action="easy-card" data-id="${esc(detailId)}">戻る</button></div>`);
}

async function easyMoveTo(folderId) {
  const c = cardById(detailId);
  const f = folderById(folderId);
  if (!c || !f) return;
  const set = await shelfSet(f);
  const clash = state.cards.some((x) => x.setId === set.id && x.no === c.no);
  await saveCard({ ...c, setId: set.id, no: clash ? nextCardNo(set.id) : c.no });
  closeModal();
  toast(`「${f.name}」に移動しました`);
  render();
}

// ---- モードの切りかえ。データは変えない
async function setMode(mode) {
  state.mode = await Store.saveMode(mode);
  state.binder = null;
  state.tab = 'settings';
  render();
  toast(state.mode === 'detail' ? '詳細モードにしました' : 'かんたんモードにしました');
}
