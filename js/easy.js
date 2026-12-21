'use strict';

/* ============================================================
 * かんたんモード（Issue #44、docs/design.md 5.14）
 * 画面の言葉は「たな」と「カード」だけ。データの名前は今のまま（たな＝弾＋バインダーを1つずつ）。
 * 写真は端末の中だけ（P2）。外には何も取りにいかない（P3）。
 * app.js より前に読み込む（関数と const は、app.js と同じ場所にある）。
 * ============================================================ */

const isEasy = () => state.mode === 'easy';
// 保存されたモードがないときの初期値。ふつうは かんたん。テストが「cc.defaultMode = detail」を入れたときだけ くわしい
const defaultMode = () => (keepGet('cc.defaultMode') === 'detail' ? 'detail' : 'easy');

// たなの中のカード（持っているものだけ）と、たなに入っている枚数
const shelfCards = (f) => folderCards(f).filter((c) => c.qty > 0);
const shelfCount = (f) => shelfCards(f).reduce((n, c) => n + c.qty, 0);
const shelfOf = (c) => state.folders.find((f) => f.catalogIds.includes(c.setId));

function easyHomeHtml() {
  const tiles = state.folders.map((f) => `
    <button class="etile" data-action="easy-open" data-id="${esc(f.id)}" aria-label="たな「${esc(f.name)}」をひらく（${shelfCount(f)}まい）">
      ${coverHtml(f, null)}
      <span class="enm">${esc(f.name)}</span>
      <span class="ecnt">${shelfCount(f)}まい</span>
    </button>`).join('');
  return `
    <h2 class="etitle">わたしのたな</h2>
    ${state.folders.length ? '' : '<p class="eguide" id="easy-first">まず「＋ たなをつくる」をおして、たなを つくってね。</p>'}
    <div class="etiles" id="easy-shelves">
      ${tiles}
      <button class="etile eadd" data-action="easy-new-shelf"><span class="cover">＋</span><span class="enm">＋ たなをつくる</span></button>
    </div>`;
}

// たなの中：カードを写真で大きく並べる。下に大きな「📷 カードをいれる」
const easyCamLabel = (cls, text) => `<label class="btn ${cls} filebtn easycam">${ic('camera')} ${text}<input type="file" accept="image/*" capture="environment" data-action="easy-photo" class="vh"></label>`;

function easyShelfHtml() {
  const f = folderById(state.binder.id);
  if (!f) { state.binder = null; return easyHomeHtml(); }
  const list = shelfCards(f);
  const items = list.map((c) => {
    const u = photoUrl(c);
    return `<button class="ecard" data-action="easy-card" data-id="${esc(c.id)}" aria-label="${esc(c.name || 'カード')}（${c.qty}まい）をみる">
      <span class="eph" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}</span>
      <span class="ecn">${esc(c.name || c.no || 'カード')}${c.qty > 1 ? ` ×${c.qty}` : ''}</span>
    </button>`;
  }).join('');
  return `
    <div class="shelfbg" id="shelf-bg">${stickersHtml(f.stickers, 'inside')}
    <div class="ehead"><button class="btn" data-action="easy-back">‹ たなにもどる</button> <button class="btn decobtn" data-action="deco-open" data-id="${esc(f.id)}">🎀 かざる</button></div>
    <h2 class="etitle" id="easy-shelf-name">${esc(f.name)} <small id="easy-shelf-count">${shelfCount(f)}まい</small></h2>
    ${list.length ? `<div class="ecards" id="easy-cards">${items}</div>` : '<div class="eguide" id="easy-empty">📷 をおして、カードをとってね</div>'}
    </div>
    <div class="ebar">${easyCamLabel('primary', 'カードをいれる')}</div>`;
}

function easySettingsHtml() {
  return `
    <h2 class="etitle">せってい</h2>
    <div class="notice" id="mode-box">
      <label class="check emode"><input type="checkbox" data-action="mode-toggle"> くわしいモード（おとなむけ）</label>
      <p>オンにすると、番号のきまり・リストのとりこみ・ともだちとのファイルなど、いろいろなきのうが つかえます。いれたカードは そのままです。</p>
    </div>
    <h2>このアプリについて</h2>
    <div class="notice" id="rights">
      <ul class="rights-list">
        <li>このアプリは、じぶんで つくった<b>非公式</b>の かたづけアプリです。どの作品や会社とも、かんけいは ありません。</li>
        <li>カードの写真は、この たんまつの中だけに はいっています。そとには おくられません。</li>
        <li>ネットから、がぞうや じょうほうを とってきません。</li>
        <li>じぶんひとりで たのしむ はんいで つかってね。</li>
      </ul>
      <div id="app-version">バージョン ${APP_VERSION}</div>
    </div>`;
}

// ---- たなをつくる（名前だけ）。表紙の色は、できた順にかわる（ensureBinders）
function easyShelfForm() {
  openModal(`<h3>たなを つくる</h3>
    <form class="form" data-form="easy-shelf">
      <label>たなの なまえ<input name="name" required maxlength="${Store.LIMITS.name}" autocomplete="off" placeholder="れい：ほしぞらシーズン1"></label>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">やめる</button>
        <button class="btn primary">つくる</button>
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

// たなに、カードを入れる「まとまり」がなければ作る（くわしいモードで作った、からっぽのバインダー用）
async function shelfSet(f) {
  const have = f.catalogIds.map(setById).find(Boolean);
  if (have) return have;
  const set = await Store.saveSet({ id: uid(), name: f.name, total: 0, rules: [], createdAt: Date.now() });
  state.sets.push(set);
  const saved = await Store.saveFolder({ ...f, catalogIds: [...f.catalogIds, set.id] });
  Object.assign(f, saved);
  return set;
}

// ---- カードをいれる：撮る → 大きく見せる → 「いれる」だけ
let easyDraft = null; // { setId, photo: {id, blob, url}, no, touched }
function dropEasyDraft() {
  if (easyDraft?.photo?.url) URL.revokeObjectURL(easyDraft.photo.url);
  easyDraft = null;
}

async function startEasyAdd(file) {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  let image, photo, set;
  try {
    set = await shelfSet(f);
    const fit = await FitUi.run(file); // 切り抜き・まっすぐ（見つからないときは、もとの写真のままも えらべる）
    if (!fit) return;
    image = fit.image; // 読み取りは、ととのえた大きめの画像で
    photo = { id: 'ph' + uid(), blob: fit.blob, url: URL.createObjectURL(fit.blob) };
  } catch (err) { toast(err.message || 'しゃしんを よみこめませんでした。もういちど ためしてね'); return; }
  dropEasyDraft();
  easyDraft = { setId: set.id, photo, touched: {}, choice: null, simNo: false, similar: [], found: null, done: false };
  openModal(`<h3>このカードを いれる？</h3>
    <form class="form" data-form="easy-add">
      <div class="ebig" id="easy-preview" style="background-image:url(${esc(photo.url)})"></div>
      <p class="eread" id="easy-read" data-state="reading" role="status">よみとり中…</p>
      <div id="easy-extra"></div>
      <label>なまえ（なくてもOK）<input name="name" maxlength="${Store.LIMITS.name}" autocomplete="off"></label>
      <label>ばんごう（なくてもOK）<input name="no" maxlength="${Store.LIMITS.no}" autocomplete="off"></label>
      <label>レアリティ（なくてもOK）<input name="rarity" maxlength="${Store.LIMITS.rarity}" autocomplete="off" list="dl-erarity"></label>
      <datalist id="dl-erarity">${RARITIES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">やめる</button>
        <button class="btn primary" id="easy-save">いれる</button>
      </div></div>
    </form>`);
  easyRead(photo, image, set.id, easyDraft); // 写真から名前・番号・レアリティの候補をさがす（うらで。できなくてもよい）
}

const easyField = (name) => $(`#modal form[data-form=easy-add] input[name=${name}]`);
const easyReadMsg = (state, text) => { const p = $('#easy-read'); if (p) { p.dataset.state = state; p.textContent = text; } };

async function easyRead(photo, image, setId, draft) {
  const session = { cancelled: false, worker: null };
  scanSession = session; // 閉じたときに、読み取りもやめる（closeModal）
  let text = '';
  let ok = true;
  try { text = await CardOcr.recognize(image, session, () => {}); } catch { ok = false; }
  if (session.cancelled || easyDraft !== draft) return;
  if (scanSession === session) scanSession = null;
  const found = ok ? interpretScan(text, setId) : { no: '', name: '', rarity: '' };
  draft.found = found;
  if (found.no || found.name) {
    easyReadMsg('ok', 'よみとれたよ');
    for (const k of ['name', 'no', 'rarity']) { // 自分で書いた欄は上書きしない
      const input = easyField(k);
      if (input && found[k] && !input.value && !draft.touched[k]) input.value = found[k];
    }
  } else {
    easyReadMsg('fail', 'よみとれなかったよ。そのまま いれてOK');
  }
  if (!found.no) { // 番号が読めないときは、同じたなの写真と見た目をくらべる（端末の中だけ）
    const sim = await similarCards(photo.blob, setId);
    if (easyDraft !== draft) return;
    draft.similar = sim;
  }
  draft.done = true;
  easyExtra();
}

// 「もう もってるよ！」または「このカード？」を出す（なければ消す）
function easyExtra() {
  const d = easyDraft, box = $('#easy-extra');
  if (!d || !box) return;
  const no = String(easyField('no')?.value ?? '').trim();
  const dup = ownedByNo(no, d.setId);
  if (dup && d.choice !== 'new') {
    const u = photoUrl(dup);
    box.innerHTML = `<div class="notice edup" id="easy-dup" role="alert">
      <div class="edupbody"><span class="eph s" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(dup.no)}</span>
        <b>もう もってるよ！ ${dup.qty + 1}まいめに する？</b></div>
      <div class="estack">
        <button type="button" class="btn" id="easy-dup-inc" data-action="easy-dup-inc">ふやす</button>
        <button type="button" class="btn" id="easy-dup-new" data-action="easy-dup-new">べつのカードとして いれる</button>
      </div></div>`;
  } else if (!no && d.similar.length && !d.simNo) {
    box.innerHTML = `<div class="notice" id="easy-similar"><b>このカード？</b>
      <div class="esims">${d.similar.map((c) => `<button type="button" class="esim" data-action="easy-sim-pick" data-id="${esc(c.id)}" aria-label="${esc(c.name || c.no || 'カード')}（${c.qty}まい）にする">
        <span class="eph" style="${esc(`background-image:url(${photoUrl(c)})`)}"></span><span class="ecn">${esc(c.name || c.no || 'カード')}</span></button>`).join('')}</div>
      <div class="estack"><button type="button" class="btn" id="easy-sim-no" data-action="easy-sim-no">ちがう</button></div></div>`;
  } else box.innerHTML = '';
}

const easyDoneModal = (card, title) => {
  const url = photoUrl(card);
  openModal(`<h3 id="easy-done" role="status">${esc(title)}</h3>
    <div class="ebig" style="${esc(url ? `background-image:url(${url})` : '')}"></div>
    <div class="estack">
      ${easyCamLabel('primary', 'もう1まい いれる')}
      <button class="btn" data-action="close">おわり</button>
    </div>`);
};

// もう持っているカードの まい数を1ふやす（新しいカードは作らない）。そのカードに写真がなければ、この写真を使う
async function easyIncrease(card) {
  const d = easyDraft;
  if (!d || !card) return;
  const qty = Math.min(999, card.qty + 1);
  try { await saveCard({ ...card, qty }, card.photo ? null : { id: d.photo.id, blob: d.photo.blob }); } catch (err) { toast(err.message); return; }
  const saved = cardById(card.id);
  closeModal();
  render();
  easyDoneModal(saved, `${qty}まいに なったよ！`);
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
  // 同じ番号のカードを もう持っているなら、まい数をふやすか たずねる（かならず自分で えらぶ）
  if (ownedByNo(rawNo, d.setId) && d.choice !== 'new') { easyExtra(); $('#easy-dup')?.scrollIntoView({ block: 'nearest' }); return; }
  // 番号がないとき・もう使っているときは自動。ほかは、書いてある（読めた）番号をそのまま使う
  const no = rawNo && !ownedByNo(rawNo, d.setId) ? rawNo : nextCardNo(d.setId);
  const have = state.cards.find((c) => c.setId === d.setId && c.no === no); // 名前つきで用意された空きがあれば使う
  const card = have ? { ...have, name: name || have.name, rarity: rarity || have.rarity, qty: Math.max(1, have.qty) }
    : { id: uid(), setId: d.setId, no, name, rarity, brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() };
  const first = state.cards.length === 0;
  try { await saveCard(card, { id: d.photo.id, blob: d.photo.blob }); } catch (err) { toast(err.message); return; }
  if (first) keep.showA2hs = true;
  const saved = cardById(card.id);
  closeModal(); // 下書きの写真は、ここで手放す
  render();
  easyDoneModal(saved, '1まい いれたよ！');
}

// ---- カードを見る
function easyCard(id) {
  const c = cardById(id);
  if (!c) return;
  detailId = id;
  const u = photoUrl(c);
  openModal(`<h3 id="easy-card-title">${esc(c.name || 'カード')}</h3>
    <div class="ebig" id="easy-card-photo" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}</div>
    <div class="field"><span>もっている まい数</span>
      <div class="stepper">
        <button type="button" data-action="easy-dec" aria-label="1まい へらす">−</button>
        <b id="easy-qty">${c.qty}まい</b>
        <button type="button" data-action="easy-inc" aria-label="1まい ふやす">＋</button>
      </div>
    </div>
    <label class="elabel">なまえ<input data-easy="name" maxlength="${Store.LIMITS.name}" autocomplete="off" value="${esc(c.name)}"></label>
    ${sampleBox(c, true)}
    <div class="estack">
      <button class="btn" data-action="easy-move">ほかのたなへ うごかす</button>
      <button class="btn danger" data-action="easy-del">けす</button>
      <button class="btn" data-action="close">とじる</button>
    </div>`);
}

async function easyRemove(c) {
  await Store.deleteCard(c.id);
  state.cards = state.cards.filter((x) => x.id !== c.id);
  if (c.photo) syncAssets(await Store.loadAssets());
  closeModal();
  toast('けしたよ');
  render();
}

async function easyQty(d) {
  const c = cardById(detailId);
  if (!c) return;
  const qty = Math.min(999, c.qty + d);
  if (qty <= 0) {
    if (confirm('けす？')) await easyRemove(c);
    return;
  }
  if (qty === c.qty) return;
  await saveCard({ ...c, qty });
  $('#easy-qty').textContent = `${qty}まい`;
  render();
}

function easyMoveList() {
  const c = cardById(detailId);
  const here = c && shelfOf(c);
  const others = state.folders.filter((f) => f !== here);
  openModal(`<h3>どのたなに うごかす？</h3>
    ${others.length ? `<div class="estack" id="easy-move-list">${others.map((f) => `<button class="btn" data-action="easy-move-to" data-id="${esc(f.id)}">${esc(f.name)}</button>`).join('')}</div>`
      : '<p id="easy-move-none">ほかの たなが ありません。さきに たなを つくってね。</p>'}
    <div class="estack"><button class="btn" data-action="easy-card" data-id="${esc(detailId)}">もどる</button></div>`);
}

async function easyMoveTo(folderId) {
  const c = cardById(detailId);
  const f = folderById(folderId);
  if (!c || !f) return;
  const set = await shelfSet(f);
  const clash = state.cards.some((x) => x.setId === set.id && x.no === c.no);
  await saveCard({ ...c, setId: set.id, no: clash ? nextCardNo(set.id) : c.no });
  closeModal();
  toast(`「${f.name}」に うごかしたよ`);
  render();
}

// ---- モードの切りかえ。データは変えない
async function setMode(mode) {
  state.mode = await Store.saveMode(mode);
  state.binder = null;
  state.tab = 'settings';
  render();
  toast(state.mode === 'detail' ? 'くわしいモードに しました' : 'かんたんモードに しました');
}
