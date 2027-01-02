/* 要望を送る（docs/design.md 5.32）。
   アプリは通信をしない。書いた文章を入れた GitHub の「Issue を作る」ページを、新しいタブで開くだけ（P3）。送るのは利用者がそのページで押したとき。
   送る文章に入れるのは、自分で書いた内容・版・モード・画面の大きさだけ。カードの情報や写真は入れない（P2）。 */
const REQUEST_URL = 'https://github.com/sukuryudoraiba-commits/myapp1/issues/new';
const REQUEST_MAX = 600; // URL が長すぎると開けないため
const REQUEST_KINDS = ['ほしい機能', '使いにくい・いらない', 'うまく動かない'];
let requestDraft = { kind: REQUEST_KINDS[0], text: '' }; // 閉じても、アプリを開いている間は残す

const requestSettingsHtml = () => `<h2>要望を送る</h2>
    <div class="notice" id="request-box">
      <p>ほしい機能や、使いにくいところを送れます。届いた要望は、順番に確認して直します。</p>
      <button class="btn primary block" data-action="request-open">${ic('pencil')} 要望を書く</button>
    </div>`;

// 送る内容。ラベル「要望」は、このアプリの持ち主が送ったときだけ GitHub が付ける（ほかの人のものは自動では直さない）
function requestContent({ kind, text }) {
  const t = text.trim();
  const first = t.split('\n')[0];
  const body = `### 種類\n${kind}\n\n### 内容\n${t}\n\n---\nバージョン ${APP_VERSION}・${state.mode === 'easy' ? 'かんたん' : '詳細'}モード・画面 ${innerWidth}×${innerHeight}`;
  return { title: `[要望] ${first.length > 30 ? `${[...first].slice(0, 30).join('')}…` : first}`, body };
}
const requestHref = (d) => { const c = requestContent(d); return `${REQUEST_URL}?${new URLSearchParams({ title: c.title, body: c.body, labels: '要望' })}`; };

function requestForm() {
  openModal(`<h3>要望を送る</h3>
    <form class="form" data-form="request">
      <div class="field"><span>種類</span><div class="pockets reqkinds">${REQUEST_KINDS.map((k) => `<label class="chip"><input type="radio" name="kind" value="${k}" ${k === requestDraft.kind ? 'checked' : ''}> ${k}</label>`).join('')}</div></div>
      <label>内容（${REQUEST_MAX}字まで）<textarea name="text" id="request-text" rows="6" required maxlength="${REQUEST_MAX}" placeholder="例：カードを色でも探せるようにしたい">${esc(requestDraft.text)}</textarea></label>
      <p class="notice" id="request-public">送った文章は、GitHub で<b>だれでも見られます</b>。名前や連絡先は書かないでください。カードの情報や写真は送られません。</p>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">やめる</button>
        <button class="btn primary">次へ（GitHubを開く）</button>
      </div></div>
    </form>`);
}

function requestNext(fd) {
  requestDraft = { kind: REQUEST_KINDS.includes(fd.get('kind')) ? fd.get('kind') : REQUEST_KINDS[0], text: String(fd.get('text') ?? '').slice(0, REQUEST_MAX) };
  if (!requestDraft.text.trim()) { toast('内容を書いてください'); return; }
  const href = requestHref(requestDraft);
  window.open(href, '_blank', 'noopener');
  openModal(`<h3>あと1回押すと届きます</h3>
    <p>開いた GitHub のページで、緑の「Create」ボタンを押してください。はじめてのときは、GitHub へのログインが必要です。</p>
    <div class="stack">
      <a class="btn block" id="request-again" href="${esc(href)}" target="_blank" rel="noopener noreferrer">GitHub をもう一度開く</a>
      <button class="btn block" data-action="request-copy">文章をコピーする</button>
      <p class="muted small">ページが開かないときや、文章が入っていないときは、コピーして貼り付けてください。</p>
    </div>
    <div class="actions">
      <button class="btn" data-action="request-open">書き直す</button>
      <div class="right"><button class="btn primary" data-action="request-done">送り終わった</button></div>
    </div>`);
}
