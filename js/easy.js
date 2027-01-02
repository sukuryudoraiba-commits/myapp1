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

// 表紙の画像もアイコンもない棚は、棚の名前の頭文字を大きく出す（どの棚か分かるように）
const tileInitial = (f) => (f.cover.type !== 'image' && f.icon.type === 'none' ? [...String(f.name || '').trim()][0] || '' : '');

function easyHomeHtml() {
  const shelves = visibleShelves();
  const tiles = shelves.map((f) => `
    <div class="etilewrap">
      <button class="etile" data-action="easy-open" data-id="${esc(f.id)}" aria-label="棚「${esc(f.name)}」を開く（${shelfCount(f)}枚）">
        ${coverHtml(f, null, f.cover.type === 'image' ? 'photo' : '', tileInitial(f))}
        <span class="enm">${esc(f.name)}</span>
        <span class="ecnt">${shelfCount(f)}枚${f.goal ? ` <span class="epct" data-pct>${goalStats(f).pct}%</span>` : ''}</span>
        ${f.goal ? `<span class="etbar" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${goalStats(f).pct}"><i style="width:${goalStats(f).pct}%"></i></span>` : ''}
      </button>
      ${moreBtn(f.id, f.name)}
    </div>`).join('');
  const head = lookHeaderHtml('マイ棚');
  const hasHeader = head.includes('id="look-header"'); // ヘッダー画像があるときは、画像がいちばん上・案内はそのすぐ下
  return `
    ${hasHeader ? head + guideHtml() : guideHtml() + head}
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
  if (state.shelfDupes) list = list.filter((c) => c.qty >= 2); // 「2枚以上」のしぼりこみ（Issue #108）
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
  return `<button class="ecard${u ? '' : ' nophoto'}" data-action="easy-card" data-id="${esc(c.id)}" aria-label="${esc(label)}を見る">
    <span class="eph" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}${c.qty > 1 ? `<span class="eqty">×${c.qty}</span>` : ''}</span>
    <span class="ecn">${esc(c.name || c.no || 'カード')}</span>${c.no && c.name ? `<span class="eno">${esc(c.no)}</span>` : ''}
  </button>`;
}
const shelfItemsHtml = (list) => list.map(shelfCardHtml).join('');

// ---- 棚の中のページの見た目（Issue #65）：背景・ページの見た目・カードのふち
// Issue #96：1ページのマスの数は folder.inside.pocket（9 か 4）。並び方は folder.inside.order（'auto'＝番号順／'free'＝自由に配置）
const INSIDE_DEFAULT = { bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 };
const insideOf = (f) => ({ ...INSIDE_DEFAULT, ...(f.inside || {}) });
const pocketsOf = (f) => (insideOf(f).pocket === 4 ? 4 : 9);
const isFreeShelf = (f) => !!f && insideOf(f).layout === 'binder' && insideOf(f).order === 'free';
const pageCount = (n, per = 9) => Math.max(1, Math.ceil(n / per));
let dragMinPages = 0; // ドラッグ中だけ、いちばん後ろに空のページを1つ出す

// 背景の style。写真は暗くして、カードの文字が読めるようにする
// dim＝重ねる黒の濃さ（%）。0・15・30・50 のどれか。項目のない古いデータは 50（#110）
const DIM_CHOICES = [[0, 'なし'], [15, 'うすく'], [30, 'ふつう'], [50, 'こく']];
const dimOf = (n) => (typeof n === 'number' && DIM_CHOICES.some(([v]) => v === n) ? n : 50);
function insideBgStyle(bg, dim = 50) {
  if (!bg || bg.type === 'none') return '';
  if (bg.type === 'image') {
    const u = assetUrl(bg.value);
    const a = dimOf(dim) / 100;
    return u ? `background:${a ? `linear-gradient(rgba(0,0,0,${a}),rgba(0,0,0,${a})),` : ''}center/cover no-repeat url(${u})` : '';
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
  const bgs = ins.bg.type !== 'none' ? insideBgStyle(ins.bg, ins.bgDim) : '';
  const hasbg = !!bgs;
  const cls = `shelfbg fr-${ins.frame} lay-${ins.layout}${hasbg ? ' hasbg' : ''}${hasbg && ins.bg.type === 'image' ? ' imgbg' : ''}${ins.layout === 'binder' && state.shelfPage > 0 ? ' nostk' : ''}`;
  return { cls, style: `${hasbg ? bgs + ';' : ''}--fc:${pastelOf(f.cover)}` };
}

// バインダー表示のマス（Issue #96）。要素は { card } か { missing: 番号 } か null（空きマス）。
// 番号順（auto）：番号順に詰める。足りない番号（#72）は、空いたマスに番号だけ薄く出す。
// 自由に配置（free）：カードの pos のマス。pos のないカード（追加したてなど）は、最初の空きマスに入る。足りない番号は出さない
const noCmp = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });
function shelfSlots(f) {
  const cards = shelfCards(f);
  if (insideOf(f).order === 'free') {
    const map = new Map();
    const rest = [];
    for (const c of cards.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
      if (c.pos != null && !map.has(c.pos)) map.set(c.pos, c); else rest.push(c);
    }
    let s = 0;
    for (const c of rest) { while (map.has(s)) s++; map.set(s, c); }
    const max = Math.max(-1, ...map.keys());
    return Array.from({ length: max + 1 }, (_, i) => (map.has(i) ? { card: map.get(i) } : null));
  }
  if (insideOf(f).order === 'qty') { // 枚数が多い順：自由に配置の場所は使わず、詰めて並べる（同じ枚数は番号順。足りない番号は出さない）
    return cards.slice().sort((a, b) => b.qty - a.qty || (!a.no - !b.no) || noCmp(a.no, b.no) || (a.createdAt || 0) - (b.createdAt || 0)).map((card) => ({ card }));
  }
  const items = cards.map((card) => ({ card, no: card.no }));
  for (const no of goalStats(f)?.missing || []) items.push({ missing: no, no });
  return items.sort((a, b) => (!a.no - !b.no) || (a.no && noCmp(a.no, b.no)) || ((a.card?.createdAt || 0) - (b.card?.createdAt || 0)));
}
const searching = () => !!state.shelfQ.trim() || state.shelfDupes;
const slotList = (f) => (searching() ? shelfView(f).sort((a, b) => (insideOf(f).order === 'qty' ? b.qty - a.qty : 0)).map((card) => ({ card })) : shelfSlots(f)); // 検索・しぼりこみ中は、見つかったカードを詰めて出す
const slotPages = (f, slots) => Math.max(pageCount(slots.length, pocketsOf(f)), dragMinPages);

// 自由に配置の場所を、いまの見た目のとおりに固定して保存する（変わったカードだけ）。change＝{ id, to } なら、その動きも入れる
async function freezePositions(f, change = null) {
  const slots = shelfSlots(f);
  const want = new Map();
  slots.forEach((it, i) => { if (it?.card) want.set(it.card.id, i); });
  if (change) {
    const from = want.get(change.id);
    const occ = slots[change.to]?.card;
    want.set(change.id, change.to);
    if (occ && occ.id !== change.id && from != null) want.set(occ.id, from); // カードのあるマスなら入れかわる
  }
  const entries = [];
  for (const [id, pos] of want) { const c = cardById(id); if (c && c.pos !== pos) { c.pos = pos; entries.push([id, pos]); } }
  if (entries.length) await Store.savePositions(entries);
}
let freezeBusy = false;
function queueFreeze(f) { // 自由に配置の棚に、場所のないカードがあれば、いまの場所で固定する（あとで空きが変わっても動かないように）
  if (freezeBusy || !shelfCards(f).some((c) => c.pos == null)) return;
  freezeBusy = true;
  Promise.resolve().then(() => freezePositions(f)).catch(() => {}).finally(() => { freezeBusy = false; });
}

async function shelfSetOrder(f, order) {
  if (insideOf(f).order === order) return;
  if (order === 'qty') {
    // 枚数が多い順：場所（pos）は消さずに残す（自由に配置にもどすと、前の場所がそのまま使われる）
  } else if (order === 'free') {
    // 前が枚数順で場所が残っているなら、それを使う。そうでなければ、いまの並びのまま場所を固定する（番号順のとき、足りない番号の空きマスもそのまま）
    if (!(insideOf(f).order === 'qty' && shelfCards(f).some((c) => c.pos != null))) await freezePositions(f);
  } else {
    if (!confirm('番号順に並べ直します。自由に置いた場所はなくなります。よろしいですか？')) { render(); return; }
    const entries = shelfCards(f).filter((c) => c.pos != null).map((c) => { c.pos = null; return [c.id, null]; });
    if (entries.length) await Store.savePositions(entries);
  }
  Object.assign(f, await Store.saveFolder({ ...f, inside: { ...insideOf(f), order } }));
  state.shelfPage = 0;
  render();
}

// マスを動かす（空きマスなら移動・カードのあるマスなら入れかえ）。toSlot は 0 から数えた通し番号
async function moveCardToSlot(f, id, toSlot) {
  dragMinPages = 0;
  if (!isFreeShelf(f) || !(toSlot >= 0)) { render(); return; }
  await freezePositions(f, { id, to: toSlot });
  state.shelfPage = Math.floor(toSlot / pocketsOf(f));
  render();
}

// バインダー表示：マスのページ。下の「‹ 1 / 3 ページ ›」とスワイプでめくる
function binderPageHtml(f, p) {
  const per = pocketsOf(f);
  const slots = slotList(f);
  return Array.from({ length: per }, (_, i) => {
    const g = p * per + i;
    const it = slots[g];
    if (it?.card) return `<div class="bpocket" data-slot="${g}">${shelfCardHtml(it.card)}</div>`;
    if (it?.missing) return `<div class="bpocket blank miss" data-slot="${g}" aria-label="足りない番号 ${esc(it.missing)}"><span class="mno">${esc(it.missing)}</span></div>`;
    return `<div class="bpocket blank" data-slot="${g}"></div>`;
  }).join('');
}
// マスの大きさ：1ページ全体（縦×横）が、ツールの行から下のタブ・ページめくりの行までに入るように、画面の高さと幅の小さいほうに合わせる（63:88 は保つ）
const PK_GAP = 6, PK_PAD = 6, PAGER_H = 60; // ページめくりの行（48px＋すきま）
function fitBinderPage() {
  const g = document.getElementById('easy-cards');
  if (!g || !g.classList.contains('bpages')) return;
  const cols = g.classList.contains('n4') ? 2 : 3;
  const tab = document.querySelector('.tabbar')?.offsetHeight || 64;
  const top = g.getBoundingClientRect().top + window.scrollY;
  const availH = window.innerHeight - tab - PAGER_H - top - 2 * PK_PAD - 2 - (cols - 1) * PK_GAP;
  const availW = (g.parentElement.clientWidth - 2 * PK_PAD - 2 - (cols - 1) * PK_GAP) / cols;
  const w = Math.floor(Math.max(48, Math.min(availW, (availH / cols) * 63 / 88)));
  g.style.setProperty('--pw', w + 'px');
}
window.addEventListener('resize', fitBinderPage);
const pagerText = (p, pages) => `${p + 1} / ${pages} ページ`;
function shelfBinderHtml(f) {
  const per = pocketsOf(f);
  const pages = slotPages(f, slotList(f));
  state.shelfPage = Math.min(Math.max(0, state.shelfPage), pages - 1);
  const p = state.shelfPage;
  const free = isFreeShelf(f) && !searching();
  if (free) queueFreeze(f);
  return `<div class="bpages n${per}${free ? ' free' : ''}" id="easy-cards" data-page="${p}">${binderPageHtml(f, p)}</div>
    <div class="bpager" id="shelf-pager">
      <button class="btn etool" data-action="shelf-page-prev" aria-label="前のページ" ${p <= 0 ? 'disabled' : ''}>‹</button>
      <span id="shelf-pageno" role="status" aria-live="polite">${pagerText(p, pages)}</span>
      <button class="btn etool" data-action="shelf-page-next" aria-label="次のページ" ${p >= pages - 1 ? 'disabled' : ''}>›</button>
    </div>`;
}

// カードの並びの部分（検索のたびに、ここだけ入れ替える。入力欄のフォーカスを保つため）
function shelfListHtml(f) {
  const total = shelfCards(f).length;
  const list = shelfView(f);
  const hits = state.shelfQ.trim() || state.shelfDupes ?`<p class="ehits" id="easy-hits" role="status">${list.length}件</p>` : '';
  if (!total) return `<div class="eguide" id="easy-empty"><p>まだカードがありません。下のボタンから、カードを撮って追加できます。</p>${easyCamLabel('primary', 'カードを追加')}<label class="btn small filebtn" id="empty-shoot">${ic('camera')} 続けて撮る<input type="file" accept="image/*" capture="environment" data-action="shoot-photo" class="vh"></label><label class="btn small filebtn" id="empty-bulk">${ic('image')} 写真をまとめて選ぶ<input type="file" accept="image/*" multiple data-action="bulk-photos" class="vh"></label><button type="button" class="btn small" id="empty-import" data-action="easy-import">${ic('chart')} カードの一覧を取りこむ</button></div>`;
  if (!list.length) return `${hits}<p class="eguide" id="easy-nohit">見つかりません</p>`;
  if (insideOf(f).layout === 'binder') return `${hits}${shelfBinderHtml(f)}`;
  return `${hits}<div class="ecards ${state.view.size}" id="easy-cards">${shelfItemsHtml(list)}</div>`;
}

function refreshShelfList() {
  const f = state.binder && folderById(state.binder.id);
  const box = document.getElementById('easy-list');
  if (f && box) { box.innerHTML = shelfListHtml(f); fitBinderPage(); }
  const bg = document.getElementById('shelf-bg'); // バインダー表示は、シールが1ページ目の上にだけ重なる
  if (f && bg) bg.classList.toggle('nostk', insideOf(f).layout === 'binder' && state.shelfPage > 0);
}

function shelfPage(d) {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  const pages = insideOf(f).layout === 'binder' ? slotPages(f, slotList(f)) : 1;
  state.shelfPage = Math.min(Math.max(0, state.shelfPage + d), pages - 1);
  refreshShelfList();
}

// ---- 自由に配置：カードを長押し（約300ms。マウスは少し動かすだけ）で持ち上げて、ほかのマスへ運ぶ（Issue #96）。指もマウスも Pointer Events
let dragLifted = false;
const LIFT_MS = 300;
const EDGE_PX = 36, EDGE_MS = 700;
function initShelfDrag() {
  let st = null; // { id, pid, sx, sy, timer, ghost, src, grid, edgeDir, edgeTimer, target }
  const clearEdge = () => { if (st) { clearTimeout(st.edgeTimer); st.edgeTimer = null; st.edgeDir = 0; } };
  const cleanup = () => {
    if (!st) return;
    clearTimeout(st.timer); clearEdge();
    st.ghost?.remove();
    document.querySelectorAll('.bpocket.lifted, .bpocket.drop').forEach((n) => n.classList.remove('lifted', 'drop'));
    st.grid?.classList.remove('dragging');
    try { st.grid?.releasePointerCapture(st.pid); } catch { /* 取りこぼしても問題ない */ }
    st = null;
  };
  const flip = (d) => { // となりのページへ。いちばん後ろでは、空のページを1つ足す
    const f = state.binder && folderById(state.binder.id);
    if (!f || !st) return;
    const pages = slotPages(f, slotList(f));
    let p = state.shelfPage + d;
    if (p < 0 || p > pages) return;
    if (p >= pages) dragMinPages = pages + 1;
    state.shelfPage = p;
    const grid = document.getElementById('easy-cards');
    if (grid) grid.innerHTML = binderPageHtml(f, p);
    st.target = null;
    document.getElementById('shelf-pageno').textContent = pagerText(p, slotPages(f, slotList(f)));
    document.querySelector('[data-action=shelf-page-prev]').disabled = p <= 0;
    document.querySelector('[data-action=shelf-page-next]').disabled = p >= slotPages(f, slotList(f)) - 1;
    document.querySelector(`#easy-cards .bpocket[data-slot="${st.fromSlot}"]`)?.classList.add('lifted');
  };
  const lift = (e) => {
    const card = st.src.querySelector('.ecard');
    const r = card.getBoundingClientRect();
    const ghost = document.createElement('div'); // マスと同じ見た目の入れもの（.bpocket）に、カードの複製を入れる
    ghost.className = 'bpocket dragghost';
    const copy = card.cloneNode(true);
    copy.removeAttribute('data-action');
    ghost.appendChild(copy);
    const pr = st.src.getBoundingClientRect();
    Object.assign(ghost.style, { width: pr.width + 'px', height: pr.height + 'px', left: '0', top: '0' });
    document.body.appendChild(ghost);
    st.ghost = ghost; st.dx = pr.width / 2; st.dy = pr.height / 2;
    st.src.classList.add('lifted');
    st.grid.classList.add('dragging');
    try { st.grid.setPointerCapture(st.pid); } catch { /* なくても動く */ }
    dragLifted = true;
    move(e);
  };
  const move = (e) => {
    st.ghost.style.transform = `translate(${e.clientX - st.dx}px, ${e.clientY - st.dy}px) scale(1.08)`;
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#easy-cards .bpocket[data-slot]');
    if (st.target !== t) { st.target?.classList.remove('drop'); st.target = t; t?.classList.add('drop'); }
    const gr = st.grid.getBoundingClientRect();
    const dir = e.clientX < gr.left + EDGE_PX ? -1 : e.clientX > gr.right - EDGE_PX ? 1 : 0;
    if (dir !== st.edgeDir) {
      clearEdge();
      if (dir) { st.edgeDir = dir; st.edgeTimer = setTimeout(function again() { flip(dir); if (st) st.edgeTimer = setTimeout(again, EDGE_MS); }, EDGE_MS); }
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (st || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const src = e.target.closest?.('#easy-cards.free .bpocket');
    if (!src || !src.querySelector('.ecard')) return;
    const grid = src.parentElement;
    st = { id: src.querySelector('.ecard').dataset.id, pid: e.pointerId, sx: e.clientX, sy: e.clientY, src, grid, fromSlot: Number(src.dataset.slot), mouse: e.pointerType === 'mouse', edgeDir: 0 };
    st.timer = setTimeout(() => { if (st && !st.ghost) lift(e); }, LIFT_MS);
  });
  document.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.pid) return;
    if (st.ghost) { move(e); return; }
    const far = Math.hypot(e.clientX - st.sx, e.clientY - st.sy);
    if (st.mouse && far > 6) { clearTimeout(st.timer); lift(e); } // マウスは、すぐドラッグできる
    else if (!st.mouse && far > 10) cleanup(); // 指が動いたら、ふつうのスクロール・スワイプ
  });
  const end = async (e) => {
    if (!st || e.pointerId !== st.pid) return;
    const s = st;
    const lifted = !!s.ghost;
    const slot = s.target ? Number(s.target.dataset.slot) : -1;
    const ok = e.type === 'pointerup' && lifted && slot >= 0 && slot !== s.fromSlot;
    cleanup();
    if (!lifted) return;
    setTimeout(() => { dragLifted = false; }, 60); // 持ち上げたあとの click と スワイプは、受けつけない
    const f = state.binder && folderById(state.binder.id);
    if (f && ok) await moveCardToSlot(f, s.id, slot); else { dragMinPages = 0; render(); }
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // 持ち上げたあとは、指でページが動かないように。長押しのメニュー（contextmenu）も出さない
  document.addEventListener('touchmove', (e) => { if (dragLifted && e.cancelable) e.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('#easy-cards.free')) e.preventDefault(); });
  document.addEventListener('click', (e) => { if (dragLifted) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st?.ghost) { cleanup(); dragLifted = false; dragMinPages = 0; render(); } });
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
    if (dragLifted) return; // カードを持ち上げているときは、ページをめくらない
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
  ['qty:asc', '枚数が少ない順'], ['qty:desc', '枚数が多い順'],
];

// 1行にまとめる：検索（アイコン）／並べ替え（1つの選択）／表示の大きさ（アイコン1つで 大⇔小）
function shelfToolbarHtml(f) {
  const ins = insideOf(f);
  const inBinder = ins.layout === 'binder'; // マスの棚は、並び方（番号順／自由に配置）。ふつうの棚は、並べ替え
  const v = state.view;
  const large = v.size === 'large';
  const cur = `${v.sort}:${v.dir}`;
  return `<div class="etools" id="shelf-tools" role="toolbar" aria-label="棚の表示">
    <button class="btn etool" data-action="shelf-search-toggle" aria-label="検索" aria-expanded="${state.shelfSearch}">${ic('search')}</button>
    ${inBinder ? `<select class="etool esortby" data-action="shelf-order" aria-label="並び方">
      <option value="auto" ${ins.order === 'auto' ? 'selected' : ''}>番号順（自動）</option>
      <option value="free" ${ins.order === 'free' ? 'selected' : ''}>自由に配置</option>
      <option value="qty" ${ins.order === 'qty' ? 'selected' : ''}>枚数が多い順</option></select>` : `<select class="etool esortby" data-action="shelf-sort-by" aria-label="並べ替え">${SORT_OPTS.map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
    <button class="btn etool edupes" data-action="shelf-dupes" aria-pressed="${state.shelfDupes}" aria-label="2枚以上のカードだけを表示">2枚以上</button>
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
      : has ? `${shelfToolbarHtml(f)}<div id="easy-list">${shelfListHtml(f)}</div><span class="vh easycam">${easyCamInput}</span>` : shelfListHtml(f)}
    </div>`;
}

function easySettingsHtml() {
  return `
    <h2 class="etitle">設定</h2>
    <div class="notice" id="mode-box">
      <label class="check emode"><input type="checkbox" data-action="mode-toggle"> 詳細モード</label>
      <p>オンにすると、リストの取り込みなど、より細かい機能が使えます。追加したカードはそのままです。</p>
    </div>
    ${requestSettingsHtml()}
    ${themeSettingsHtml()}
    ${lookSettingsHtml()}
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
        <li>カードの写真は、この端末の中だけに保存されます。外には送られません。「要望を送る」で自分が書いた文章だけは、GitHub に送ると公開されます。</li>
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
  easyDraft = { setId: set.id, photo, touched: {}, choice: null, simNo: false, similar: [], found: null, look: null, done: false };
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
  let found = ok ? interpretScan(text, setId) : { no: '', name: '', rarity: '' };
  const look = await lookMatch(photo.blob, setId); // 見た目でも当てる（端末の中の写真・みほん画像と。Issue #98）
  if (easyDraft !== draft) return;
  found = applyLook(found, look);
  draft.found = found;
  draft.look = found.look ? { card: look.card } : null;
  if (draft.look || found.no || found.name) {
    easyReadMsg('ok', draft.look ? '見た目で一致しました' : '読み取れました');
    // 番号だけ読めたとき：見た目の候補に同じ番号のカードがあれば、その名前・レアリティを使う
    const same = !draft.look && found.no ? (look?.cards || []).find((c) => c.no === found.no && c.name) : null;
    for (const k of ['name', 'no', 'rarity']) { // 自分で書いた欄は上書きしない
      const input = easyField(k);
      const v = found[k] || same?.[k] || '';
      if (input && v && !input.value && !draft.touched[k]) input.value = v;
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

// 見た目で当たったときの表示（モック v2 ③）：「QX-002 きらめきリボン R ／ 見た目で一致（持っているカード）→ 枚数 2 → 3」
const lookLineText = (c, qty) => `${[c.no, c.name, c.rarity].filter(Boolean).join(' ')} ／ 見た目で一致（持っているカード）→ 枚数 ${qty} → ${qty + 1}`;

// 「すでに持っています」または「このカードですか？」を出す（なければ消す）
function easyExtra() {
  const d = easyDraft, box = $('#easy-extra');
  if (!d || !box) return;
  const no = String(easyField('no')?.value ?? '').trim();
  const dup = ownedByNo(no, d.setId);
  if (dup && d.choice !== 'new') {
    const u = photoUrl(dup);
    const byLook = d.look?.card.id === dup.id; // 見た目で当たったカード：そのまま「追加」を押すだけで、枚数が増える
    box.innerHTML = `<div class="notice edup" id="easy-dup" role="alert" data-look="${byLook ? '1' : '0'}">
      <div class="edupbody"><span class="eph s" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(dup.no)}</span>
        <div><b>すでに持っています。${dup.qty + 1}枚目にしますか？</b>
        ${byLook ? `<br><span id="easy-look">${esc(lookLineText(dup, dup.qty))}</span>` : ''}</div></div>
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
  try { await saveCard({ ...card, qty }, card.photo ? null : { id: d.photo.id, blob: d.photo.blob }, null, { reason: '撮って追加' }); } catch (err) { toast(err.message); return; }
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
  const dupCard = ownedByNo(rawNo, d.setId);
  if (dupCard && d.choice !== 'new' && d.look?.card.id === dupCard.id) { await easyIncrease(dupCard); return; } // 見た目で当たったカードは、そのまま枚数+1
  if (dupCard && d.choice !== 'new') { easyExtra(); $('#easy-dup')?.scrollIntoView({ block: 'nearest' }); return; }
  // 番号がないとき・もう使っているときは自動。ほかは、書いてある（読めた）番号をそのまま使う
  const no = rawNo && !ownedByNo(rawNo, d.setId) ? rawNo : nextCardNo(d.setId);
  const have = state.cards.find((c) => c.setId === d.setId && c.no === no); // 名前つきで用意された空きがあれば使う
  const card = have ? { ...have, name: name || have.name, rarity: rarity || have.rarity, qty: Math.max(1, have.qty) }
    : { id: uid(), setId: d.setId, no, name, rarity, brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() };
  const first = state.cards.length === 0;
  try { await saveCard(card, { id: d.photo.id, blob: d.photo.blob }, null, { reason: '撮って追加' }); } catch (err) { toast(err.message); return; }
  if (first) offerA2hs();
  const saved = cardById(card.id);
  closeModal(); // 下書きの写真は、ここで手放す
  render();
  easyDoneModal(saved, '追加しました');
}

// ---- カードを見る：まず大きく（app.js の cardHero）。直す入力は「編集・詳しい情報」の中
function easyCard(id) {
  const c = cardById(id);
  if (!c) return;
  detailId = id;
  openModal(`${cardHero(c, 'easy-card-photo', 'easy-card-title')}
    ${cardMore(c, `<div class="field"><span>枚数</span>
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
    ${isFreeShelf(shelfOf(c)) ? `<div class="field"><span>マス</span><button class="btn" id="slot-open" data-action="slot-move" data-id="${esc(c.id)}">マスを移動</button></div>` : ''}
    ${c.photo ? '<button type="button" class="btn block" data-action="photo-adjust">写真の位置・大きさ・角度を直す</button>' : ''}
    ${sampleBox(c, true)}
    ${cardHistoryHtml(c)}
    <button class="btn danger" data-action="easy-del">${ic('trash')} 削除</button>`)}
    <div class="estack"><button class="btn" data-action="close">閉じる</button></div>`);
}

async function easyRemove(c) {
  historyAfterDelete(await Store.deleteCard(c.id)); // そのカードの履歴は残る（「削除したカード」）
  state.cards = state.cards.filter((x) => x.id !== c.id);
  if (c.photo) syncAssets(await Store.loadAssets());
  closeModal();
  toast('削除しました');
  render();
}

async function easyQty(d) {
  const c = cardById(detailId);
  if (!c) return;
  if (d < 0) { reduceOpen(c.id); return; } // 減らすときは、かならず理由を書くシートを通す（Issue #108）
  const qty = Math.min(999, c.qty + d);
  if (qty === c.qty) return;
  await saveCard({ ...c, qty });
  render();
  easyCard(detailId); // 「このカードの履歴」も作りなおす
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

// 指を使わずにマスを動かす（Issue #96）。「前へ」「後ろへ」と、移動先のマス番号（1から）
function slotMoveForm(id) {
  const c = cardById(id);
  const f = c && shelfOf(c);
  if (!f || !isFreeShelf(f)) return;
  const slots = shelfSlots(f);
  const cur = slots.findIndex((s) => s?.card?.id === id);
  const per = pocketsOf(f);
  const max = (slotPages(f, slots) + 1) * per;
  openModal(`<h3 id="slot-title">マスを移動</h3>
    <p id="slot-now" role="status">「${esc(c.name || c.no || 'カード')}」は、いま ${cur + 1} 番のマス（${Math.floor(cur / per) + 1}ページ目）です。</p>
    <form class="form" data-form="slot-move" data-id="${esc(id)}">
      <div class="estack">
        <button type="button" class="btn" id="slot-prev" data-action="slot-step" data-d="-1" data-id="${esc(id)}" ${cur <= 0 ? 'disabled' : ''}>前へ</button>
        <button type="button" class="btn" id="slot-next" data-action="slot-step" data-d="1" data-id="${esc(id)}" ${cur + 1 >= max ? 'disabled' : ''}>後ろへ</button>
      </div>
      <label>移動先のマス番号（1〜${max}）<input name="slot" type="number" inputmode="numeric" min="1" max="${max}" required value="${cur + 1}"></label>
      <p class="muted small">カードのあるマスを選ぶと、入れかわります。</p>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">閉じる</button>
        <button class="btn primary" id="slot-go">移動する</button>
      </div></div>
    </form>`);
}
async function slotMoveTo(id, n) {
  const c = cardById(id);
  const f = c && shelfOf(c);
  if (!f) return;
  const max = (slotPages(f, shelfSlots(f)) + 1) * pocketsOf(f);
  const to = Math.min(max, Math.max(1, Math.round(Number(n)) || 1)) - 1;
  await moveCardToSlot(f, id, to);
  slotMoveForm(id);
  toast(`${to + 1} 番のマスに移動しました`);
}

async function easyMoveTo(folderId) {
  const c = cardById(detailId);
  const f = folderById(folderId);
  if (!c || !f) return;
  const set = await shelfSet(f);
  const clash = state.cards.some((x) => x.setId === set.id && x.no === c.no);
  await saveCard({ ...c, setId: set.id, no: clash ? nextCardNo(set.id) : c.no, pos: null }); // 別の棚では、マスの場所はなくなる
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
