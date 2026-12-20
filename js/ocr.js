// 写真からカードの番号と名前を読み取る（Issue #37、docs/design.md 5.12）
// 読み取りは端末の中だけ（P2）。部品 vendor/tesseract/ は、読み取りを初めて使うときだけ読み込む（アプリを開いたときは読み込まない）。
// 外部へは何も取りにいかない（P3）：パスはすべてこのアプリの中のもの。
const CardOcr = (() => {
  const BASE = 'vendor/tesseract/';
  const NAME_MAX = 40;

  /* ---------- 読み取ったあとの文字の整理（画面や部品に関係しない関数） ---------- */
  // 全角を半角に、いろいろなハイフンを「-」に
  const normalize = (s) => String(s ?? '').normalize('NFKC').replace(/[‐‑‒–—―−ー－ｰ]/g, '-');

  // 数字のつもりで読みまちがえやすい文字を数字に（番号の数字の部分だけに使う）
  const DIGIT = { O: '0', o: '0', Q: '0', D: '0', I: '1', l: '1', '|': '1', S: '5', B: '8', Z: '2' };
  const toDigits = (s) => Array.from(s).map((c) => DIGIT[c] ?? c).join('');
  const DIGITISH = '0-9OoQDIl|SBZ';

  // 「QX-O12」→「QX-012」。最後の数字の並び（O・I・l などを含む）だけを直す。頭の文字は触らない
  function fixNo(raw) {
    const s = normalize(raw).trim();
    const m = /^(.*?)([0-9OoIl|]+)$/.exec(s);
    if (!m || !/[0-9]/.test(m[2])) return s; // 数字が1つも無い並び（例：Hello）は直さない
    return m[1] + toDigits(m[2]);
  }

  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 番号ルールの頭の文字は、見まちがえやすい文字（Q と O など）も同じものとして探す。見つけたら、ルールの文字に直して使う
  const LOOKALIKE = ['O0QD', 'I1l|', 'S5', 'B8', 'Z2', 'U', 'V'];
  const prefixRe = (prefix) => Array.from(prefix).map((ch) => {
    const g = LOOKALIKE.find((x) => x.toLowerCase().includes(ch.toLowerCase()));
    return g && g.length > 1 ? `[${escRe(g)}${escRe(g.toLowerCase())}]` : escRe(ch);
  }).join('');
  const uniq =(a) => [...new Set(a)];

  // 番号の候補（前にあるほど有力）。rules は番号ルール（頭の文字・区切り・桁数・範囲）。
  // 1) ルールに合って範囲内 2) ルールに合うが範囲外 3) 「英字＋区切り＋数字」 4) 数字だけ
  function findNoCandidates(text, rules = [], ruleNo) {
    const t = normalize(text);
    const inRange = [], outRange = [], generic = [], digitsOnly = [];
    for (const r of rules || []) {
      const d = Math.max(1, Math.min(4, r.digits || 2));
      const head = r.prefix ? `${prefixRe(r.prefix)}[\\s-]*` : '(?<![0-9A-Za-z])';
      const re = new RegExp(`${r.prefix ? '(?<![A-Za-z])' : ''}${head}([${DIGITISH}]{1,${d}})(?![0-9A-Za-z])`, r.prefix ? 'gi' : 'g');
      for (const m of t.matchAll(re)) {
        if (!/[0-9]/.test(m[1]) && !r.prefix) continue;
        const n = parseInt(toDigits(m[1]), 10);
        if (!(n >= 0)) continue;
        const no = ruleNo(r, n);
        (n >= r.from && n <= r.to ? inRange : outRange).push(no);
      }
    }
    for (const m of t.matchAll(/(?<![A-Za-z])([A-Z]{1,6})([\s-]*)([0-9OoIl|]{1,4})(?![0-9A-Za-z])/g)) {
      if (!/[0-9]/.test(m[3]) && m[3].length < 2) continue;
      generic.push(m[1] + (m[2].includes('-') ? '-' : '') + toDigits(m[3]));
    }
    for (const m of t.matchAll(/(?<![0-9A-Za-z-])([0-9]{1,4})(?![0-9A-Za-z])/g)) digitsOnly.push(m[1]);
    return uniq([...inRange, ...outRange, ...generic, ...digitsOnly]);
  }

  // カード名の候補：日本語の行から、文字の間の空白を取り除き、40字以内のいちばん長い行
  const JP = /[぀-ヿ㐀-鿿]/;
  function findNameCandidate(text) {
    let best = '';
    for (const line of String(text ?? '').split(/\r?\n/)) {
      const s = line.normalize('NFKC').replace(/[\s　]+/g, '').replace(/[|_~`^<>{}\\]/g, '');
      if (!JP.test(s) || Array.from(s).length > NAME_MAX) continue;
      if (Array.from(s).length > Array.from(best).length) best = s;
    }
    return best;
  }

  /* ---------- 読み取り（部品は、はじめて使うときだけ読み込む） ---------- */
  let loading = null;
  function loadLib() {
    if (window.Tesseract) return Promise.resolve();
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = BASE + 'tesseract.min.js';
        s.onload = () => resolve();
        s.onerror = () => { loading = null; s.remove(); reject(new Error('読み取りの部品を読み込めませんでした')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  // 部品を うらで先に用意しておく（Issue #48）。使い終わった部品も、次のために取っておく（2回目からは すぐ読める）
  let spare = null; // 用意した部品の Promise
  let onLog = () => {};
  const makeWorker = () => Tesseract.createWorker(['eng', 'jpn'], 1, {
    workerPath: BASE + 'worker.min.js',
    corePath: BASE,
    langPath: BASE + 'lang',
    workerBlobURL: false,
    logger: (m) => onLog(m),
  });
  let active = 0; // 読み取り中の数（読み取り中は、新しい部品を用意しない）
  function warm() {
    if (!spare && !active) {
      const p = loadLib().then(makeWorker);
      spare = p;
      p.catch(() => { if (spare === p) spare = null; });
    }
    return spare || Promise.resolve(null);
  }

  // session = { cancelled, worker }。onStatus(文字, 0〜1)
  async function recognize(image, session, onStatus) {
    active++;
    try { return await run(image, session, onStatus); } finally { active--; }
  }
  async function run(image, session, onStatus) {
    const PREP = '読み取りの準備をしています（はじめてだけ少し時間がかかります）';
    onStatus(PREP, 0);
    const ready = spare;
    spare = null; // この読み取りが使っている間は、ほかには渡さない
    onLog = (m) => {
      if (session.cancelled) return;
      if (m.status === 'recognizing text') onStatus('読み取り中…', m.progress);
      else onStatus(PREP, m.progress || 0);
    };
    await loadLib();
    if (session.cancelled) { if (ready) ready.then((w) => w.terminate()).catch(() => {}); throw new Error('cancelled'); }
    const worker = await (ready || makeWorker());
    session.worker = worker;
    if (session.cancelled) { await worker.terminate(); throw new Error('cancelled'); }
    try {
      onStatus('読み取り中…', 0);
      const { data } = await worker.recognize(image);
      if (session.cancelled) throw new Error('cancelled');
      if (!spare) { spare = Promise.resolve(worker); session.worker = null; } // 次のために取っておく
      return data.text || '';
    } finally {
      if (session.worker) { session.worker = null; worker.terminate().catch(() => {}); }
    }
  }

  function cancel(session) {
    session.cancelled = true;
    if (session.worker) { session.worker.terminate().catch(() => {}); session.worker = null; }
  }

  return { normalize, fixNo, findNoCandidates, findNameCandidate, recognize, cancel, warm };
})();
