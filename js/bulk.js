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
      <label class="btn primary filebtn easycam menuitem">${ic('camera')} 1枚撮る${easyCamInput}<small class="mdesc">1枚ずつ確かめながら追加</small></label>
      <label class="btn filebtn easycam menuitem" id="shoot-pick">${ic('camera')} 続けて撮る<input type="file" accept="image/*" capture="environment" data-action="shoot-photo" class="vh"><small class="mdesc">次々に撮って、最後にまとめて確かめる</small></label>
      <label class="btn filebtn easycam menuitem" id="bulk-pick">${ic('image')} 写真をまとめて選ぶ<input type="file" accept="image/*" multiple data-action="bulk-photos" class="vh"><small class="mdesc">撮ってある写真から選ぶ</small></label>
      <button type="button" class="btn menuitem" id="easy-import" data-action="easy-import">${ic('chart')} カードの一覧を取りこむ</button>
      <button type="button" class="btn" data-action="close">キャンセル</button>
    </div>`);
}

// この棚に、自分で用意したカードの一覧（CSV）を取りこむ（Issue #98）。既存の取りこみ画面を、この棚を選んだ状態で開く
async function easyImport() {
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  try { importDialog((await shelfSet(f)).id); } catch (err) { toast(err.message || '開けませんでした'); }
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
    ${bulkBodyHtml()}`);
  bulkProgress();
  const shapes = knownShapes(set.id);
  for (const file of files) {
    if (bulk !== mine) return; // 閉じられた
    if (!(await bulkProcess(mine, file, shapes))) return;
    mine.done++;
    bulkProgress();
  }
  if (bulk !== mine) return;
  mine.finished = true;
  bulkProgress();
}

// 一覧と下のボタン（まとめて選ぶ・続けて撮る で同じ）
function bulkBodyHtml() {
  return `<p class="muted small">番号が読めなかったカードは、自動の番号になります。まちがいは、ここで直せます。「まとめて追加」を押すまで、何も保存されません。</p>
    <p class="bwarn" id="bulk-warn" role="status" hidden></p>
    <ul class="blist" id="bulk-list"></ul>
    <div class="actions"><div class="right">
      <button type="button" class="btn" data-action="bulk-cancel">やめる</button>
      <button type="button" class="btn primary" id="bulk-save" data-action="bulk-save" disabled>まとめて追加</button>
    </div></div>`;
}

// 1枚を 整える → 読み取り → 照らし合わせ して、一覧に1行足す（まとめて選ぶ・続けて撮る の共通の処理）。閉じられたら false
async function bulkProcess(mine, file, shapes) {
  const row = { key: 'b' + (++bulkSeq), no: '', name: '', rarity: '', blob: null, url: '', force: null, removed: false, error: false, ready: false };
  mine.rows.push(row);
  try {
    const fit = await FitUi.auto(file); // 確認画面は出さない
    row.blob = fit.blob;
    row.blur = !!fit.blur; // カメラで撮った写真で、番号のあたりがぼけているかも
    row.url = URL.createObjectURL(fit.blob);
    if (bulk !== mine) { URL.revokeObjectURL(row.url); return false; }
    bulkAddRow(row);
    let text = '';
    if (!window.__bulkNoRead) { // （テスト用：読み取りを止める）
      const session = { cancelled: false, worker: null };
      mine.session = session;
      try { text = await CardOcr.recognize(fit.image, session, () => {}, { shapes, corner: fit.hires }); } catch { text = ''; }
      mine.session = null;
    }
    fit.image = null; fit.hires = null; // 大きい画像はすぐ手放す。持つのは保存用の小さい画像だけ
    if (bulk !== mine) return false;
    const look = await lookMatch(fit.blob, mine.setId); // 見た目でも当てる（Issue #98）
    if (bulk !== mine) return false;
    const found = applyLook(interpretScan(text, mine.setId), look);
    Object.assign(row, { no: found.no, name: found.name, rarity: found.rarity, look: !!found.look });
  } catch {
    row.error = true;
    if (!row.url) bulkAddRow(row);
  }
  row.ready = true;
  bulkRowUpdate(row, true);
  bulkWarn();
  mine.last = row;
  return true;
}

function bulkProgress() {
  const b = bulk;
  if (!b) return;
  const p = $('#bulk-progress');
  if (p) {
    p.textContent = b.shoot ? `${bulkLive().length}枚撮りました` : b.finished ? `${b.total} / ${b.total} 枚 処理が終わりました` : `${b.done} / ${b.total} 枚 処理中…`;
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

// 見た目で当たった行の表示（モック v2 ③）。持っているカードなら「→ 枚数 2 → 3」（この中の前の行の分も数える）
function bulkLookText(row) {
  const no = row.no.trim();
  const c = ownedByNo(no, bulk.setId);
  if (!c) return '見た目で一致';
  const before = bulk.rows.slice(0, bulk.rows.indexOf(row)).filter((r) => !r.removed && !r.error && r.no.trim() === no).length;
  return lookLineText({ no, name: row.name.trim() || c.name, rarity: c.rarity }, c.qty + before);
}

function bulkStatusText(row) {
  if (row.error) return '読み込めませんでした';
  if (!row.ready) return '読み取り中…';
  return (bulkIsSame(row) ? '枚数+1（同じカード）' : '新しく追加') + (row.blur ? '　ぶれているかもしれません' : '');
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
        ${noHelpHtml()}
        <div class="bact">
          <span class="bstat" role="status"></span>
          <span class="blook" hidden>見た目で一致</span>
          <button type="button" class="btn small btoggle" data-action="bulk-toggle" data-key="${row.key}" hidden></button>
          <button type="button" class="btn small" data-action="bulk-remove" data-key="${row.key}" aria-label="この行を外す">外す</button>
        </div>
      </div>`;
  }
  const stat = $('.bstat', li);
  if (stat) stat.textContent = bulkStatusText(row);
  const lk = $('.blook', li);
  if (lk) { lk.hidden = !row.look; if (row.look) lk.textContent = bulkLookText(row); } // 見た目で当たった行（Issue #98）
  const tg = $('.btoggle', li);
  if (tg) {
    const show = row.ready && !row.error && bulkMatch(row);
    tg.hidden = !show;
    tg.textContent = bulkIsSame(row) ? '別のカードにする' : '同じカードにする';
  }
  li.dataset.kind = row.error ? 'error' : !row.ready ? 'wait' : bulkIsSame(row) ? 'same' : 'new';
  li.dataset.nonum = bulkNoNum(row) ? '1' : '0';
  // 番号が空の行には、番号のあたりの拡大と候補（ほかの行が使っている番号は、候補にしない）
  noHelpUpdate($('.nohelp', li), { blob: row.blob, setId: bulk.setId, show: row.ready && !row.error, exclude: () => bulk.rows.filter((r) => r !== row && !r.removed && !r.error).map((r) => r.no.trim()) });
}

// 番号が読めなかった（空のまま＝自動の番号になる）行
const bulkNoNum = (row) => row.ready && !row.error && !row.removed && !row.no.trim();
function bulkWarn() {
  const w = $('#bulk-warn');
  if (!w || !bulk) return;
  const n = bulk.rows.filter(bulkNoNum).length;
  w.hidden = !n;
  w.textContent = n ? `番号が読めなかったカード：${n}枚` : '';
}

function bulkRefreshAll() {
  if (bulk) for (const r of bulk.rows) bulkRowUpdate(r);
  bulkWarn();
}

function bulkEdit(input) {
  if (!bulk) return;
  const li = input.closest('.brow');
  const row = li && bulk.rows.find((r) => r.key === li.dataset.key);
  if (!row) return;
  row[input.name] = input.value;
  if (input.name === 'no') { row.force = null; row.look = false; }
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
  const reason = b.shoot ? '撮って追加' : 'まとめて追加'; // 枚数の履歴の理由（Issue #108）
  try {
    for (const row of rows) {
      const no = row.no.trim().slice(0, Store.LIMITS.no);
      const name = row.name.trim().slice(0, Store.LIMITS.name);
      const rarity = String(row.rarity || '').trim().slice(0, Store.LIMITS.rarity);
      const photo = { id: 'ph' + uid(), blob: row.blob };
      const dup = ownedByNo(no, b.setId); // 前の行で保存したカードも、ここに入っている
      if (dup && row.force !== 'new') { // 同じカード：枚数を1増やす
        await saveCard({ ...dup, qty: Math.min(999, dup.qty + 1), name: dup.name || name }, dup.photo ? null : photo, null, { reason });
        if (!added.has(dup.id)) increased.add(dup.id);
      } else {
        const useNo = no && !dup ? no : nextCardNo(b.setId);
        const have = state.cards.find((c) => c.setId === b.setId && c.no === useNo); // 名前つきで用意された空きがあれば使う
        const card = have ? { ...have, name: name || have.name, rarity: rarity || have.rarity, qty: Math.max(1, have.qty) }
          : { id: uid(), setId: b.setId, no: useNo, name, rarity, brand: '', category: '', qty: 1, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now() };
        await saveCard(card, photo, null, { reason });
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
  if (fxOn()) fxPending.addMany = new Set([...added, ...increased]);
  render();
  openModal(`<h3 id="bulk-done" role="status">${count}枚追加しました</h3>
    <p id="bulk-done-detail">（新しいカード ${added.size} 種類・枚数を増やした ${increased.size} 種類）</p>
    <div class="estack"><button class="btn primary" data-action="close">完了</button></div>`);
}

/* ---------- 続けて撮る（Issue #86）：撮るたびに1枚ずつ、同じ処理（bulkProcess）で同じ一覧にためる ---------- */

// 「続けて撮る」のカメラ入力。最初の1枚で画面を開き、2枚目からは同じ画面にためる
async function shootPhoto(file) {
  if (!file || !/^image\//.test(file.type)) { toast('写真（画像のファイル）を選んでください'); return; }
  if (bulk && bulk.shoot) { await shootAdd(file); return; }
  const f = state.binder && folderById(state.binder.id);
  if (!f) return;
  let set;
  try { set = await shelfSet(f); } catch (err) { toast(err.message || '追加できませんでした'); return; }
  dropBulk();
  const mine = { setId: set.id, rows: [], total: 0, done: 0, finished: false, cancelled: false, session: null, shoot: true, busy: false, last: null, shapes: knownShapes(set.id) };
  bulk = mine;
  openModal(`<h3 id="shoot-title">続けて撮る</h3>
    <div id="shoot-panel">
      <p id="shoot-count" role="status"></p>
      <div id="shoot-card" class="brow" hidden></div>
      <p class="notice" id="shoot-max" role="alert" hidden>${BULK_MAX}枚になりました。これ以上は撮れないので、「終わる」を押してください。</p>
      <div class="estack">
        <label class="btn primary big filebtn" id="shoot-next">${ic('camera')} <span class="nxt">次を撮る</span><input type="file" accept="image/*" capture="environment" data-action="shoot-photo" class="vh"></label>
        <div class="bact">
          <button type="button" class="btn" id="shoot-fix" data-action="shoot-fix">直す</button>
          <button type="button" class="btn" id="shoot-end" data-action="shoot-end">終わる</button>
        </div>
      </div>
    </div>
    <div id="shoot-list" hidden>
      <p id="bulk-progress" role="status" data-done="0"></p>
      ${bulkBodyHtml()}
      <div class="estack"><button type="button" class="btn" id="shoot-back" data-action="shoot-back">続けて撮る</button></div>
    </div>`);
  await shootAdd(file);
}

async function shootAdd(file) {
  const b = bulk;
  if (!b || !b.shoot || b.busy) return;
  if (b.rows.filter((r) => !r.removed).length >= BULK_MAX) { shootRefresh(); return; }
  b.busy = true;
  shootRefresh();
  const ok = await bulkProcess(b, file, b.shapes);
  if (!ok || bulk !== b) return;
  b.busy = false;
  b.total = b.done = b.rows.length;
  shootRefresh();
}

function shootRefresh() {
  const b = bulk;
  if (!b || !b.shoot) return;
  const n = bulkLive().length;
  const full = b.rows.filter((r) => !r.removed).length >= BULK_MAX;
  $('#shoot-count').textContent = b.busy ? `${n + 1}枚目を読み取り中…` : `${n}枚撮りました`;
  const card = $('#shoot-card');
  const row = b.last && !b.last.removed ? b.last : null;
  card.hidden = !row || b.busy;
  if (row && !b.busy) {
    const label = row.error ? '読み込めませんでした' : `${row.no.trim() || '番号なし'}${row.name.trim() ? ' ' + row.name.trim() : ''}`;
    card.innerHTML = `<span class="bth" style="${row.url ? esc(`background-image:url(${row.url})`) : ''}" role="img" aria-label="写真"></span>
      <div class="bfields"><strong class="sc-name">${esc(label)}</strong><span class="bstat sc-stat">${esc(row.error ? '' : bulkStatusText(row))}</span>${row.look ? `<span class="blook">${esc(bulkLookText(row))}</span>` : ''}</div>`;
  }
  const off = b.busy || full;
  const nx = $('#shoot-next');
  nx.classList.toggle('disabled', off);
  $('input', nx).disabled = off;
  nx.setAttribute('aria-disabled', String(off));
  nx.setAttribute('aria-busy', String(b.busy));
  $('.nxt', nx).textContent = b.busy ? '読み取り中…' : '次を撮る';
  $('#shoot-max').hidden = !full;
  $('#shoot-fix').disabled = b.busy;
  $('#shoot-end').disabled = b.busy;
}

// 一覧を見せる。「直す」は直したあと撮影に戻れる。「終わる」は撮影を終えて、まとめて追加へ
function shootShowList(finish) {
  const b = bulk;
  if (!b || !b.shoot || b.busy) return;
  b.finished = true;
  b.total = b.done = b.rows.length;
  $('#shoot-panel').hidden = true;
  $('#shoot-list').hidden = false;
  $('#shoot-back').hidden = !!finish;
  $('#shoot-title').textContent = 'まとめて追加';
  bulkProgress();
}

function shootBack() {
  const b = bulk;
  if (!b || !b.shoot) return;
  b.finished = false;
  $('#shoot-list').hidden = true;
  $('#shoot-panel').hidden = false;
  $('#shoot-title').textContent = '続けて撮る';
  shootRefresh();
}
