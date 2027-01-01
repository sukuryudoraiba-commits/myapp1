'use strict';

/* ============================================================
 * 枚数の履歴・「減らす」シート（Issue #108、docs/design.md 5.27）
 * - 枚数を減らすときは、かならず「減らす」シートで理由（と40字までのメモ）を書く。理由なしに減らす道はない（app.js の saveCard が守る）
 * - 増えたときは、理由を聞かずに「撮って追加」「＋で追加」「まとめて追加」として自動で残す
 * - 1件＝{ id, cardId, setId, at, from, to, reason, memo }。カードを消しても履歴は残る（番号・名前を写す）
 * - 履歴は端末の中（IndexedDB の history）だけ。バックアップには入り、共有ファイルには入らない（P2）。メモは短い文だけ（P4）
 * easy.js より後・app.js より前に読み込む。
 * ============================================================ */

const pad2 = (n) => String(n).padStart(2, '0');
const dateText = (at) => { const d = new Date(at); return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`; };
const monthText = (at) => { const d = new Date(at); return `${d.getFullYear()}年${d.getMonth() + 1}月`; };
// 「2026/12/20 4枚 → 3枚 売った（メモ）」
const historyLine = (h) => `${dateText(h.at)} ${h.from}枚 → ${h.to}枚 ${h.reason}${h.memo ? `（${h.memo}）` : ''}`;
const historyShelf = (h) => state.folders.find((f) => f.catalogIds.includes(h.setId));
const historyCardName = (h) => {
  const c = cardById(h.cardId);
  if (c) return c.name || c.no || 'カード';
  const t = [h.no, h.name].filter(Boolean).join(' ');
  return `削除したカード${t ? `（${t}）` : ''}`;
};

// カードを消したあと、写し直された履歴（番号・名前つき）に置きかえる
function historyAfterDelete(copied) {
  const m = new Map((copied || []).map((h) => [h.id, h]));
  state.history = state.history.map((h) => m.get(h.id) || h);
}

// カードの詳細の下の「このカードの履歴」（新しい順）
function cardHistoryHtml(c) {
  const list = state.history.filter((h) => h.cardId === c.id);
  return `<div class="field chist" id="card-history"><span>このカードの履歴</span>
    ${list.length ? `<ul class="hlist small">${list.map((h) => `<li class="hitem">${esc(historyLine(h))}</li>`).join('')}</ul>` : '<p class="muted small">まだ履歴はありません。</p>'}
  </div>`;
}

/* ---------- 減らすシート ---------- */
let reduceDraft = null; // { id, to, reason, memo, back }
let reduceUndo = null; // 直後の「元に戻す」用 { cardId, from, hid, timer }

// to＝何枚にするか（省略すると1枚減らす）。カードの詳細から来たときは、やめたら詳細にもどる
function reduceOpen(id, to) {
  const c = cardById(id);
  if (!c || c.qty < 1) return;
  reduceDraft = { id, to: Math.max(0, Math.min(c.qty - 1, to ?? c.qty - 1)), reason: '', memo: '', back: !!($('#dqty') || $('#easy-qty')) };
  const label = c.name || c.no || 'カード';
  openModal(`<h3 id="reduce-title">${esc(label)} を減らす</h3>
    <div class="field"><span>何枚にしますか</span>
      <div class="stepper" role="group" aria-label="減らしたあとの枚数">
        <button type="button" data-action="reduce-step" data-d="-1" aria-label="1枚少なくする">−</button>
        <b id="reduce-count" role="status"></b>
        <button type="button" data-action="reduce-step" data-d="1" aria-label="1枚多くする">＋</button>
      </div>
    </div>
    <div class="field"><span>理由（かならず1つ選びます）</span>
      <div class="hchips" id="reduce-reasons" role="group" aria-label="理由">
        ${Store.REASONS_DOWN.map((r) => `<button type="button" class="hchip" data-action="reduce-reason" data-v="${esc(r)}" aria-pressed="false">${esc(r)}</button>`).join('')}
      </div>
    </div>
    <label>メモ（なくてもよい・40字まで）<input id="reduce-memo" data-reduce="memo" maxlength="${Store.LIMITS.historyMemo}" autocomplete="off" placeholder="例：友だちと交換"></label>
    <div class="actions"><div class="right">
      <button type="button" class="btn" data-action="reduce-cancel">やめる</button>
      <button type="button" class="btn primary" id="reduce-go" data-action="reduce-go" disabled>理由をつけて減らす</button>
    </div></div>`);
  reduceRefresh();
}

function reduceRefresh() {
  const d = reduceDraft;
  const c = d && cardById(d.id);
  if (!c) return;
  $('#reduce-count').textContent = `${c.qty}枚 → ${d.to}枚`;
  document.querySelectorAll('#reduce-reasons .hchip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === d.reason)));
  $('#reduce-go').disabled = !d.reason;
  document.querySelector('[data-action=reduce-step][data-d="-1"]').disabled = d.to <= 0;
  document.querySelector('[data-action=reduce-step][data-d="1"]').disabled = d.to >= c.qty - 1;
}

function reduceStep(dir) {
  const c = reduceDraft && cardById(reduceDraft.id);
  if (!c) return;
  reduceDraft.to = Math.max(0, Math.min(c.qty - 1, reduceDraft.to + dir));
  reduceRefresh();
}
function reduceReason(v) {
  if (!reduceDraft || !Store.REASONS_DOWN.includes(v)) return;
  reduceDraft.reason = v;
  reduceRefresh();
}
function reduceMemo(v) { if (reduceDraft) reduceDraft.memo = String(v).slice(0, Store.LIMITS.historyMemo); }

// 開いているカードの詳細を、いまの枚数・履歴で作りなおす
function openCardById(id) {
  if (!cardById(id)) return;
  if (isEasy()) easyCard(id); else cardDetail(id);
}

function reduceCancel() {
  const d = reduceDraft;
  reduceDraft = null;
  if (d?.back && cardById(d.id)) openCardById(d.id); else closeModal();
}

async function reduceGo() {
  const d = reduceDraft;
  const c = d && cardById(d.id);
  if (!c || !d.reason || d.to >= c.qty) return;
  const hid = uid();
  await saveCard({ ...c, qty: d.to }, null, null, { id: hid, reason: d.reason, memo: d.memo });
  reduceDraft = null;
  clearTimeout(reduceUndo?.timer);
  reduceUndo = { cardId: c.id, from: c.qty, hid, timer: setTimeout(() => { reduceUndo = null; }, 5000) };
  const more = cardMoreId; // 「編集・詳しい情報」を開いていたなら、もどったときも開いたまま
  closeModal();
  render();
  if (d.back && d.to > 0) { cardMoreId = more; openCardById(c.id); }
  undoToast(`${c.name || c.no || 'カード'} を ${c.qty}枚 → ${d.to}枚に減らしました`, 5000);
}

// 直後の「元に戻す」：枚数をもどして、その履歴も取り消す
async function historyUndo() {
  if (!reduceUndo) return false;
  const { cardId, from, hid, timer } = reduceUndo;
  clearTimeout(timer);
  reduceUndo = null;
  const c = cardById(cardId);
  if (c) await saveCard({ ...c, qty: from }, null, null, false);
  await Store.deleteHistory(hid);
  state.history = state.history.filter((h) => h.id !== hid);
  toast('元に戻しました');
  render();
  if ($('#dqty') || $('#easy-qty')) openCardById(cardId);
  return true;
}

/* ---------- 「履歴」タブ：全部の棚の履歴を新しい順に ---------- */
const historyUi = { shelf: '', reason: '' };

function historyViewHtml() {
  const all = state.history;
  const list = all.filter((h) => (!historyUi.shelf || historyShelf(h)?.id === historyUi.shelf) && (!historyUi.reason || h.reason === historyUi.reason)).slice(0, 500);
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  let month = '';
  const rows = list.map((h) => {
    const head = monthText(h.at) !== month ? `<h3 class="hmonth">${esc(month = monthText(h.at))}</h3>` : '';
    const shelf = historyShelf(h)?.name || '';
    return `${head}<div class="hrow" data-hid="${esc(h.id)}">
      <button type="button" class="hmain" data-action="history-open" data-id="${esc(h.cardId)}" aria-label="${esc(historyCardName(h))}の詳細を開く">
        <span class="hname">${esc(historyCardName(h))}</span>
        <span class="hline">${esc(historyLine(h))}</span>
        ${shelf ? `<span class="hshelf">${esc(shelf)}</span>` : ''}
      </button>
      <button type="button" class="hdel" data-action="history-del" data-hid="${esc(h.id)}" aria-label="${esc(historyCardName(h))}の履歴を1件消す">${ic('trash')}</button>
    </div>`;
  }).join('');
  return `
    <h2 class="etitle">履歴</h2>
    <div class="hfilters">
      <label>棚<select data-hist-f="shelf" aria-label="棚でしぼりこむ">${opt('', 'すべての棚', historyUi.shelf)}${visibleShelves().map((f) => opt(f.id, f.name, historyUi.shelf)).join('')}</select></label>
      <label>理由<select data-hist-f="reason" aria-label="理由でしぼりこむ">${opt('', 'すべて', historyUi.reason)}${[...Store.REASONS_DOWN, ...Store.REASONS_UP].map((r) => opt(r, r, historyUi.reason)).join('')}</select></label>
    </div>
    ${list.length ? `<div id="history-list">${rows}</div>`
      : `<div class="empty"><span class="big">${ic('clock')}</span>${all.length ? '条件に合う履歴はありません。' : 'まだ履歴はありません。<br>枚数を減らしたり、カードを追加したりすると、ここに残ります。'}</div>`}`;
}

function historyOpen(cardId) {
  if (!cardById(cardId)) { toast('このカードは削除されています'); return; }
  openCardById(cardId);
}

// 履歴の1件を消す（まちがえて記録したとき用。枚数はもどさない）
async function historyDelete(hid) {
  const h = state.history.find((x) => x.id === hid);
  if (!h || !confirm(`この履歴を1件消しますか？\n${historyLine(h)}\n（カードの枚数は変わりません）`)) return;
  await Store.deleteHistory(hid);
  state.history = state.history.filter((x) => x.id !== hid);
  render();
  toast('履歴を消しました');
}
