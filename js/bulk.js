'use strict';

/* ============================================================
 * 写真をまとめて選んで、一気に追加する（Issue #80、docs/design.md 5.23）
 * かんたんモードの棚の中の「＋」→「写真をまとめて選ぶ」。写真は1枚ずつ（同時に重い処理をしない）
 *   ととのえる（確認画面なし・自動の結果）→ 読み取り → 照らし合わせ
 * の順に進め、1行ずつ一覧に出す。「まとめて追加」を押すまで、何も保存しない。
 * 写真は端末の中だけ（P2）。外には何も取りにいかない（P3）。
 * app.js より前に読み込む（関数と const は、app.js と同じ場所にある）。
 * ============================================================ */

const BULK_MAX = 50; // 1回に選べる枚数
let bulk = null; // { setId, rows, total, done, finished, session }
let bulkSeq = 0;

// 「＋」のメニュー：1枚撮る／写真をまとめて選ぶ（capture なし＝端末の写真から選ぶ）
function bulkMenu() {
  openModal(`<h3>カードを追加</h3>
    <div class="estack" id="add-menu">
      <label class="btn primary filebtn easycam">${ic('camera')} 1枚撮る${easyCamInput}</label>
      <label class="btn filebtn easycam" id="bulk-pick">${ic('image')} 写真をまとめて選ぶ<input type="file" accept="image/*" multiple data-action="bulk-photos" class="vh"></label>
      <button type="button" class="btn" data-action="close">キャンセル</button>
    </div>`);
}

function dropBulk() {
  const b = bulk;
  bulk = null;
  if (!b) return;
  b.cancelled = true;
  if (b.session) CardOcr.cancel(b.session);
  for (const r of b.rows) if (r.url) URL.revokeObjectURL(r.url);
}

// 閉じるとき（×・やめる・戻る・外をタップ）。まだ保存していないなら、確認する。false なら閉じない
function bulkConfirmClose() {
  if (!bulk) return true;
  return confirm('まとめて追加をやめますか？ 今の内容は保存されません。');
}

async function startBulk(fileList) {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  let files = Array.from(fileList).filter((x) => /^image\//.test(x.type));
  if (!files.length) { toast('写真（画像のファイル）を選んでください'); return; }
  const picked = files.length;
  files = files.slice(0, BULK_MAX);
  let set;
  try { set = await shelfSet(f); } catch (err) { toast(err.message || '追加できませんでした'); return; }
  dropBulk();
  const mine = { setId: set.id, rows: [], total: files.length, done: 0, finished: false, cancelled: false, session: null };
  bulk = mine;
  openModal(`<h3>まとめて追加</h3>
    <p id="bulk-progress" role="status" data-done="0"></p>
    <progress id="bulk-bar" max="${files.length}" value="0" aria-label="進み具合"></progress>
    ${picked > BULK_MAX ? `<p class="notice" id="bulk-limit" role="alert">${picked}枚選ばれました。1回に選べるのは${BULK_MAX}枚までなので、最初の${BULK_MAX}枚だけ使います。</p>` : ''}
    <p class="muted small">番号が読めなかったカードは、自動の番号になります。まちがいは、ここで直せます。「まとめて追加」を押すまで、何も保存されません。</p>
    <ul class="blist" id="bulk-list"></ul>
    <div class="actions"><div class="right">
      <button type="button" class="btn" data-action="bulk-cancel">やめる</button>
      <button type="button" class="btn primary" id="bulk-save" data-action="bulk-save" disabled>まとめて追加</button>
    </div></div>`);
  bulkProgress();
  const shapes = knownShapes(set.id);
  for (const file of files) {
    if (bulk !== mine) return; // 閉じられた
    const row = { key: 'b' + (++bulkSeq), no: '', name: '', rarity: '', blob: null, url: '', force: null, removed: false, error: false, ready: false };
    mine.rows.push(row);
    try {
      const fit = await FitUi.auto(file); // 確認画面は出さない
      row.blob = fit.blob;
      row.url = URL.createObjectURL(fit.blob);
      if (bulk !== mine) { URL.revokeObjectURL(row.url); return; }
      bulkAddRow(row);
      let text = '';
      if (!window.__bulkNoRead) { // （テスト用：読み取りを止める）
        const session = { cancelled: false, worker: null };
        mine.session = session;
        try { text = await CardOcr.recognize(fit.image, session, () => {}, { shapes }); } catch { text = ''; }
        mine.session = null;
      }
      fit.image = null; // 大きい画像はすぐ手放す。持つのは保存用の小さい画像だけ
      if (bulk !== mine) return;
      const found = interpretScan(text, set.id);
      Object.assign(row, { no: found.no, name: found.name, rarity: found.rarity });
    } catch {
      row.error = true;
      if (!row.url) bulkAddRow(row);
    }
    mine.done++;
    row.ready = true;
    bulkRowUpdate(row, true);
    bulkProgress();
  }
  if (bulk !== mine) return;
  mine.finished = true;
  bulkProgress();
}

function bulkProgress() {
  const b = bulk;
  if (!b) return;
  const p = $('#bulk-progress');
  if (p) {
    p.textContent = b.finished ? `${b.total} / ${b.total} 枚 処理が終わりました` : `${b.done} / ${b.total} 枚 処理中…`;
    p.dataset.done = String(b.done);
    p.dataset.state = b.finished ? 'finished' : 'working';
  }
  const bar = $('#bulk-bar');
  if (bar) bar.value = b.done;
  const save = $('#bulk-save');
  if (save) save.disabled = !b.finished || !bulkLive().length;
}

const bulkLive = () => (bulk ? bulk.rows.filter((r) => !r.removed && !r.error) : []);

// 行の「同じカード」か「新しく追加」か。同じ番号が、もう持っているカードか、この中の前の行にあれば「同じカード」にできる
function bulkMatch(row) {
  const no = row.no.trim();
  if (!no) return false;
  if (ownedByNo(no, bulk.setId)) return true;
  const i = bulk.rows.indexOf(row);
  return bulk.rows.slice(0, i).some((r) => !r.removed && !r.error && r.no.trim() === no);
}
const bulkIsSame = (row) => (bulkMatch(row) ? row.force !== 'new' : false);

function bulkStatusText(row) {
  if (row.error) return '読み込めませんでした';
  if (!row.ready) return '読み取り中…';
  return bulkIsSame(row) ? '枚数+1（同じカード）' : '新しく追加';
}

function bulkAddRow(row) {
  const ul = $('#bulk-list');
  if (!ul) return;
  const li = document.createElement('li');
  li.className = 'brow';
  li.dataset.key = row.key;
  ul.appendChild(li);
  bulkRowUpdate(row, true);
}

// 行を作り直す（full）か、状態の文字・ボタンだけ直す。入力中の欄は触らない
function bulkRowUpdate(row, full = false) {
  const li = $(`#bulk-list [data-key="${row.key}"]`);
  if (!li) return;
  if (full || !li.firstChild) {
    li.innerHTML = `
      <span class="bth" style="${row.url ? esc(`background-image:url(${row.url})`) : ''}" role="img" aria-label="写真"></span>
      <div class="bfields">
        <div class="bpair">
          <input name="no" maxlength="${Store.LIMITS.no}" autocomplete="off" placeholder="自動の番号" aria-label="番号" value="${esc(row.no)}" ${row.ready ? '' : 'disabled'}>
          <input name="name" maxlength="${Store.LIMITS.name}" autocomplete="off" placeholder="名前" aria-label="名前" value="${esc(row.name)}" ${row.ready ? '' : 'disabled'}>
        </div>
        <div class="bact">
          <span class="bstat" role="status"></span>
          <button type="button" class="btn small btoggle" data-action="bulk-toggle" data-key="${row.key}" hidden></button>
          <button type="button" class="btn small" data-action="bulk-remove" data-key="${row.key}" aria-label="この行を外す">外す</button>
        </div>
      </div>`;
  }
  const stat = $('.bstat', li);
  if (stat) stat.textContent = bulkStatusText(row);
  const tg = $('.btoggle', li);
  if (tg) {
    const show = row.ready && !row.error && bulkMatch(row);
    tg.hidden = !show;
    tg.textContent = bulkIsSame(row) ? '別のカードにする' : '同じカードにする';
  }
  li.dataset.kind = row.error ? 'error' : !row.ready ? 'wait' : bulkIsSame(row) ? 'same' : 'new';
}

function bulkRefreshAll() {
  if (bulk) for (const r of bulk.rows) bulkRowUpdate(r);
}

function bulkEdit(input) {
  if (!bulk) return;
  const li = input.closest('.brow');
  const row = li && bulk.rows.find((r) => r.key === li.dataset.key);
  if (!row) return;
  row[input.name] = input.value;
  if (input.name === 'no') row.force = null;
  bulkRefreshAll();
}

function bulkToggle(key) {
  const row = bulk?.rows.find((r) => r.key === key);
  if (!row) return;
  row.force = bulkIsSame(row) ? 'new' : 'same';
  bulkRefreshAll();
}

function bulkRemove(key) {
  const row = bulk?.rows.find((r) => r.key === key);
  if (!row) return;
  row.removed = true;
  if (row.url) { URL.revokeObjectURL(row.url); row.url = ''; }
  row.blob = null;
  $(`#bulk-list [data-key="${key}"]`)?.remove();
  bulkRefreshAll();
  bulkProgress();
}

async function saveBulk() {
  const b = bulk;
  if (!b || !b.finished) return;
  const rows = bulkLive();
  if (!rows.length) return;
  const btn = $('#bulk-save');
  if (btn) btn.disabled = true;
  const first = state.cards.length === 0;
  const added = new Set(), increased = new Set();
  let count = 0;
  try {
    for (const row of rows) {
      const no = row.no.trim().slice(0, Store.LIMITS.no);
      const name = row.name.trim().slice(0, Store.LIMITS.name);
      const rarity = String(row.rarity || '').trim().slice(0, Store.LIMITS.rarity);
      const photo = { id: 'ph' + uid(), blob: row.blob };
      const dup = ownedByNo(no, b.setId); // 前の行で保存したカードも、ここに入っている
      if (dup && row.force !== 'new') { // 同じカード：枚数を1増やす
        await saveCard({ ...dup, qty: Math.min(999, dup.qty + 1), name: dup.name || name }, dup.photo ? null : photo);
        if (!added.has(dup.id)) increased.add(dup.id);
      } else {
        const useNo = no && !dup ? no : nextCardNo(b.setId);
        const have = state.cards.find((c) => c.setId === b.setId && c.no === useNo); // 名前つきで用意された空きがあれば使う
        const card = have ? { ...have, name: name || have.name, rarity: rarity || have.rarity, qty: Math.max(1, have.qty) }
          : { id: uid(), setId: b.setId, no: useNo, name, rarity, brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() };
        await saveCard(card, photo);
        added.add(card.id);
      }
      count++;
    }
  } catch (err) {
    toast(err.message || '保存できませんでした');
    if (btn) btn.disabled = false;
    if (count) { dropBulk(); closeModal(); render(); }
    return;
  }
  if (first) offerA2hs();
  dropBulk(); // 写真の一時 URL を手放す（保存は終わっている）
  closeModal();
  render();
  openModal(`<h3 id="bulk-done" role="status">${count}枚追加しました</h3>
    <p id="bulk-done-detail">（新しいカード ${added.size} 種類・枚数を増やした ${increased.size} 種類）</p>
    <div class="estack"><button class="btn primary" data-action="close">完了</button></div>`);
}
