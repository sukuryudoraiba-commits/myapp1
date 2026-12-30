'use strict';

/* ============================================================
 * 交換・売却（Issue #97、docs/design.md 5.27）
 * 全部の棚で2枚以上あるカード（ダブり）の一覧。出せる枚数＝持っている枚数−手元に残す枚数（初期は1）。
 * 「交換に出す」（trade）「売る」（sell）の印と、「1枚出した」（5秒は元に戻せる）。
 * 書き出す文は、番号・名前・レアリティ・枚数だけ（写真・説明文・作品名は入れない。P2・P4・P5）。外には何も送らない（P3）。
 * easy.js より後・app.js より前に読み込む。
 * ============================================================ */

const keepOf = (c) => (c.keep == null ? 1 : Math.min(c.keep, c.qty));
const spareOf = (c) => Math.max(0, c.qty - (c.keep == null ? 1 : c.keep));
const TRADE_SORTS = [['spare', '出せる枚数が多い順'], ['no', '番号順'], ['shelf', '棚ごと']];
const tradeUi = { sort: 'spare', shelf: '', rarity: '', filterOpen: false, open: '' }; // open：パネルを開いている行のカード id
let giveUndo = null; // 「1枚出した」を元に戻すための記録 { id, timer }

const tradeShelfName = (c) => shelfOf(c)?.name || setName(c.setId);

// ダブり（2枚以上）を、しぼりこみと並べ方に合わせて返す
function tradeList() {
  const text = (a, b) => String(a).localeCompare(String(b), 'ja', { numeric: true });
  let list = state.cards.filter((c) => c.qty >= 2);
  if (tradeUi.shelf) list = list.filter((c) => shelfOf(c)?.id === tradeUi.shelf);
  if (tradeUi.rarity) list = list.filter((c) => (c.rarity || '') === (tradeUi.rarity === '__none' ? '' : tradeUi.rarity));
  const byNo = (a, b) => text(a.no, b.no) || text(a.name, b.name);
  const cmp = {
    spare: (a, b) => spareOf(b) - spareOf(a) || byNo(a, b),
    no: byNo,
    shelf: (a, b) => text(tradeShelfName(a), tradeShelfName(b)) || byNo(a, b),
  }[tradeUi.sort] || byNo;
  return list.sort(cmp);
}

// 書き出す文。1行＝「番号 レアリティ 名前 ×出せる枚数」（印があれば末尾に（交換）（売却））。出せる枚数が0のカードは入れない
function tradeText(list) {
  const rows = list.filter((c) => spareOf(c) > 0).map((c) => {
    const marks = [c.trade ? '交換' : '', c.sell ? '売却' : ''].filter(Boolean);
    return `${[c.no, c.rarity, c.name].filter(Boolean).join(' ')} ×${spareOf(c)}${marks.length ? `（${marks.join('・')}）` : ''}`;
  });
  return `【交換・売却に出せるカード】\n${rows.join('\n')}`;
}

// 1枚の行は1段：小さな見本・番号と名前・印・右に「持っている N／出せる ×M」。タップすると、下に小さなパネル（残す・交換に出す・売る・1枚出した）が開く（Issue #101）
function tradeRowHtml(c) {
  const u = photoUrl(c);
  const sp = spareOf(c);
  const label = cardLabel(c);
  const open = tradeUi.open === c.id;
  const marks = [c.trade ? '交換' : '', c.sell ? '売却' : ''].filter(Boolean);
  return `<li class="trow${open ? ' open' : ''}" data-id="${esc(c.id)}">
    <button type="button" class="trmain" data-action="trade-open" data-id="${esc(c.id)}" aria-expanded="${open}" aria-label="${esc(label)}の枚数・印を${open ? '閉じる' : '開く'}">
      <span class="trph" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(c.no || '？')}</span>
      <span class="trinfo">
        <span class="trname">${esc(c.name || c.no || 'カード')}</span>
        <span class="trsub">${esc(c.no)}${c.rarity ? ` · ${esc(c.rarity)}` : ''} · ${esc(tradeShelfName(c))}</span>
        ${marks.length ? `<span class="trtags">${marks.map((m) => `<i class="trtag">${m}</i>`).join('')}</span>` : ''}
      </span>
      <span class="trnums"><span class="trhave">持っている <b class="tr-qty">${c.qty}</b></span><strong class="trspare">出せる ×<b class="tr-spare">${sp}</b></strong></span>
    </button>
    ${open ? `<div class="trpanel" role="group" aria-label="${esc(label)}の設定">
      <span class="trkeep" role="group" aria-label="${esc(label)}の手元に残す枚数">
        <span class="trkl">残す</span>
        <button type="button" data-action="trade-keep" data-id="${esc(c.id)}" data-d="-1" aria-label="${esc(label)}の残す枚数を1つ減らす" ${keepOf(c) <= 0 ? 'disabled' : ''}>−</button>
        <b class="tr-keep">${keepOf(c)}</b>
        <button type="button" data-action="trade-keep" data-id="${esc(c.id)}" data-d="1" aria-label="${esc(label)}の残す枚数を1つ増やす" ${keepOf(c) >= c.qty ? 'disabled' : ''}>＋</button>
      </span>
      <label class="check trmark"><input type="checkbox" data-trade-mark="trade" data-id="${esc(c.id)}" ${c.trade ? 'checked' : ''} aria-label="${esc(label)}を交換に出す"> 交換に出す</label>
      <label class="check trmark"><input type="checkbox" data-trade-mark="sell" data-id="${esc(c.id)}" ${c.sell ? 'checked' : ''} aria-label="${esc(label)}を売る"> 売る</label>
      <button type="button" class="btn small trgive" data-action="trade-give" data-id="${esc(c.id)}" ${sp <= 0 ? 'disabled' : ''} aria-label="${esc(label)}を1枚出した">1枚出した</button>
    </div>` : ''}
  </li>`;
}

function tradeViewHtml() {
  const all = state.cards.filter((c) => c.qty >= 2);
  const list = tradeList();
  const total = list.reduce((n, c) => n + spareOf(c), 0);
  const shelves = visibleShelves();
  const rars = [...new Set(all.map((c) => c.rarity || ''))].sort((a, b) => (RARITIES.indexOf(a) + 1 || 99) - (RARITIES.indexOf(b) + 1 || 99));
  const opt = (v, t, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  const nf = (tradeUi.shelf ? 1 : 0) + (tradeUi.rarity ? 1 : 0);
  return `
    <h2 class="etitle">交換・売却</h2>
    <div class="trchips" role="group" aria-label="並べ方">
      ${TRADE_SORTS.map(([v, t]) => `<button type="button" class="trchip" data-action="trade-sort" data-v="${v}" aria-pressed="${v === tradeUi.sort}">${esc(t)}</button>`).join('')}
      <button type="button" class="trchip trfbtn" data-action="trade-filter-toggle" aria-expanded="${!!tradeUi.filterOpen}" aria-controls="trade-filters">しぼりこむ${nf ? `（${nf}）` : ''}</button>
    </div>
    ${tradeUi.filterOpen ? `<div class="trfilters" id="trade-filters">
      <label>棚<select data-trade-f="shelf" aria-label="棚でしぼりこむ">${opt('', 'すべての棚', tradeUi.shelf)}${shelves.map((f) => opt(f.id, f.name, tradeUi.shelf)).join('')}</select></label>
      <label>レアリティ<select data-trade-f="rarity" aria-label="レアリティでしぼりこむ">${opt('', 'すべて', tradeUi.rarity)}${rars.map((r) => opt(r || '__none', r || '（なし）', tradeUi.rarity)).join('')}</select></label>
    </div>` : ''}
    ${list.length ? `
      <ul class="trlist" id="trade-list">${list.map(tradeRowHtml).join('')}</ul>
      <div class="trbar" id="trade-bar">
        <p class="trsum"><b id="trade-count">${list.length}種類・出せる ${total}枚</b></p>
        <button class="btn primary trsend" data-action="trade-send">文をコピー・共有</button>
      </div>`
    : `<div class="empty"><span class="big">${ic('swap')}</span>${all.length ? '条件に合うカードはありません。' : '2枚以上あるカードは、まだありません。<br>同じカードを撮ると、枚数が増えてここに出ます。'}</div>`}`;
}

// 「文をコピー・共有」：書き出す文の見本を見せて、そこでコピー・共有する（確認のため）
function tradeSendModal() {
  const text = tradeText(tradeList());
  openModal(`<h3>この文を書き出します</h3>
    <p class="muted">番号・名前・レアリティ・枚数だけが入ります。写真は入りません。</p>
    <textarea id="trade-preview" readonly rows="8" style="width:100%" aria-label="書き出す文">${esc(text)}</textarea>
    <div class="actions"><div class="right">
      <button class="btn" data-action="close">閉じる</button>
      ${navigator.share ? '<button class="btn" data-action="trade-share">共有する</button>' : ''}
      <button class="btn primary" data-action="trade-copy">コピーする</button>
    </div></div>`);
}

async function tradeSave(id, patch) {
  const c = cardById(id);
  if (!c) return;
  await saveCard({ ...c, ...patch });
  render();
}

async function tradeKeep(id, d) {
  const c = cardById(id);
  if (!c) return;
  const next = Math.min(c.qty, Math.max(0, keepOf(c) + d));
  await tradeSave(id, { keep: next });
}

// 「1枚出した」：枚数を1つ減らす。5秒のあいだは元に戻せる（Issue #60 と同じ形）
async function tradeGive(id) {
  const c = cardById(id);
  if (!c || spareOf(c) <= 0) return;
  await saveCard({ ...c, qty: c.qty - 1 });
  clearTimeout(giveUndo?.timer);
  giveUndo = { id, timer: setTimeout(() => { giveUndo = null; }, 5000) };
  render();
  undoToast(`${c.name || c.no || 'カード'} を1枚出しました`, 5000);
}

async function tradeGiveUndo() {
  if (!giveUndo) return false;
  const { id, timer } = giveUndo;
  clearTimeout(timer);
  giveUndo = null;
  const c = cardById(id);
  if (c) await saveCard({ ...c, qty: Math.min(999, c.qty + 1) });
  toast('元に戻しました');
  render();
  return true;
}

async function tradeShare() {
  const text = tradeText(tradeList());
  try { await navigator.share({ text }); } catch { /* 閉じただけ・使えないときは何もしない */ }
}
