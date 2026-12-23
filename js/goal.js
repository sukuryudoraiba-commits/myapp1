'use strict';

/* ============================================================
 * 棚の「全部の枚数」と進み具合・足りない番号（Issue #72、docs/design.md 5.14）
 * folder.goal = { prefix, digits, last }。番号の一覧は利用者が決めた範囲から作るだけ（公式のカードリストは使わない。P1・P3・P4）。
 * 持っている種類で数える（枚数ではない）。数え方は詳細モードのコレクションと同じ isOwnedKind（app.js）。
 * easy.js・app.js より前に読み込む。
 * ============================================================ */

function goalStats(f) {
  if (!f.goal) return null;
  const cards = folderCards(f);
  const nos = Store.goalNos(f.goal);
  const missing = nos.filter((no) => !cards.some((c) => c.no === no && isOwnedKind(c)));
  const have = nos.length - missing.length;
  return { total: nos.length, have, missing, pct: have === nos.length ? 100 : Math.min(99, Math.round((have / nos.length) * 100)), done: have === nos.length }; // 全部そろうまでは99%まで
}

// 足りない番号：番号だけ。名前・みほん画像があれば（持っていない空きのカードから）それも
function goalMissing(f) {
  const st = goalStats(f);
  const cards = folderCards(f);
  return (st?.missing || []).map((no) => { const c = cards.find((x) => x.no === no); return { no, name: c?.name || '', card: c || null }; });
}
const goalCopyText = (f) => goalMissing(f).map((m) => (m.name ? `${m.no} ${m.name}` : m.no)).join('\n');

function goalBarHtml(f) {
  const st = goalStats(f);
  if (!st) return '';
  const label = st.done ? `コンプリート（${st.have} / ${st.total} 種類）` : `${st.have} / ${st.total} 種類（${st.pct}%）`;
  const hint = state.shelfMissing ? '持っているカードを見る' : st.done ? '' : '足りない番号を見る';
  return `<button class="goalbar${st.done ? ' done' : ''}" id="goal-bar" data-action="goal-toggle" aria-pressed="${state.shelfMissing}" aria-label="進み具合 ${esc(label)}。押すと足りない番号の表示を切りかえます">
    <span class="gtxt" id="goal-text">${esc(label)}</span>
    <span class="gtrack"><i style="width:${st.pct}%"></i></span>
    ${hint ? `<span class="ghint">${hint}</span>` : ''}
  </button>`;
}

function goalMissingHtml(f) {
  const list = goalMissing(f);
  if (!list.length) return '<p class="eguide" id="goal-none">足りない番号はありません。</p>';
  const frames = list.map((m) => {
    const u = m.card ? sampleUrl(m.card) : '';
    const label = m.no + (m.name ? ' ' + m.name : '');
    return `<label class="ecard emiss" data-no="${esc(m.no)}">
      <span class="eph" style="${esc(u ? `background-image:url(${u})` : '')}">${u ? '' : esc(m.no)}</span>
      <span class="ecn">${esc(m.name || m.no)}</span>${m.name ? `<span class="eno">${esc(m.no)}</span>` : ''}
      <input type="file" accept="image/*" capture="environment" data-action="easy-photo" data-no="${esc(m.no)}" aria-label="${esc(label)} を追加" class="vh">
    </label>`;
  }).join('');
  return `<p class="ehits" id="goal-missing-count" role="status">足りない番号：${list.length}</p>
    <div class="ecards ${state.view.size}" id="goal-missing">${frames}</div>
    <p><button class="btn block" data-action="goal-copy" data-id="${esc(f.id)}">足りない番号をコピー</button></p>`;
}

// 番号の形の提案：棚のカードの番号から学ぶ（#67 の learnShapes）。なければ「頭の文字＋数字」の形から
function goalSuggest(f) {
  const nos = folderCards(f).map((c) => c.no).filter(Boolean);
  let prefix = '', digits = 0;
  const sh = CardOcr.learnShapes(nos)[0];
  if (sh) { prefix = sh.prefix; digits = sh.digits; } else {
    const count = new Map();
    for (const no of nos) {
      const m = /^(.{0,8}?)(\d{1,4})$/.exec(String(no));
      if (m) { const k = `${m[1]}|${m[2].length}`; count.set(k, (count.get(k) || 0) + 1); }
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) { const [p, d] = top[0].split('|'); prefix = p; digits = Number(d); }
  }
  if (!digits) return null;
  let last = 0;
  for (const no of nos) {
    if (no.startsWith(prefix) && no.length === prefix.length + digits && /^\d+$/.test(no.slice(prefix.length))) last = Math.max(last, Number(no.slice(prefix.length)));
  }
  return { prefix, digits, last: last || '' };
}

function goalPreview(g) {
  const goal = Store.normGoal(g);
  if (!goal) return '';
  const nos = Store.goalNos(goal);
  return `${nos[0]} 〜 ${nos[nos.length - 1]}（${nos.length}種類）`;
}

function goalForm(id) {
  const f = folderById(id);
  if (!f) return;
  const sug = f.goal ? null : goalSuggest(f);
  const g = f.goal || sug || { prefix: '', digits: 2, last: '' };
  openModal(`<h3>全部の枚数</h3>
    <form class="form" data-form="goal" data-id="${esc(id)}">
      <p class="muted small" id="goal-note">${sug ? '棚のカードの番号から、番号の形を提案しました。直してもかまいません。' : '全部で何種類かが決まっているときだけ入れます（入れなくてもかまいません）。'}</p>
      <label>番号の頭の文字（例：E1-）<input name="prefix" maxlength="${Store.LIMITS.rulePrefix}" autocomplete="off" value="${esc(g.prefix)}"></label>
      <label>数字のけた数<select name="digits">${[1, 2, 3, 4].map((d) => `<option value="${d}" ${Number(g.digits) === d ? 'selected' : ''}>${d}けた</option>`).join('')}</select></label>
      <label>最後の番号（例：31）<input name="last" type="number" inputmode="numeric" min="1" max="${Store.LIMITS.ruleCount}" required value="${esc(g.last)}"></label>
      <p class="muted small" id="goal-preview">${esc(goalPreview(g))}</p>
      <div class="actions"><div class="right">
        ${f.goal ? `<button type="button" class="btn danger" data-action="goal-clear" data-id="${esc(id)}">決めない</button>` : ''}
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary">保存</button>
      </div></div>
    </form>`);
}

async function goalSave(id, raw) {
  const f = folderById(id);
  if (!f) return;
  const goal = raw ? Store.normGoal(raw) : null;
  if (raw && !goal) { toast('最後の番号を入れてください'); return; }
  const next = { ...f };
  if (goal) next.goal = goal; else delete next.goal;
  const saved = await Store.saveFolder(next);
  delete f.goal;
  Object.assign(f, saved);
  if (!goal) state.shelfMissing = false;
  closeModal();
  toast(goal ? '保存しました' : '全部の枚数を決めない棚にしました');
  render();
}
