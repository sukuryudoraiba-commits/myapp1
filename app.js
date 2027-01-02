'use strict';

/* ============================================================
 * カードクローゼット — カードコレクション管理 (プロトタイプ)
 * データはすべて端末内の IndexedDB に保存されます。
 * ============================================================ */

const APP_VERSION = '0.7.0'; // package.json の version と同じ値にする
const RARITIES =['N', 'R', 'PR', 'CP', 'SR', 'その他'];
const CATEGORIES = ['トップス', 'ボトムス', 'ワンピース', 'シューズ', 'アクセサリー', 'その他'];
const CAT_ICON = { 'トップス': '👚', 'ボトムス': '👖', 'ワンピース': '👗', 'シューズ': '👠', 'アクセサリー': '💍', 'その他': '✨' };
/* ---------- 画面のアイコン（自作の線画SVG。docs/design.md 5.13） ----------
 * 24x24・線の太さ2・角は丸め。色は currentColor なので、ダークモードや推しの色にそのまま合う */
const ICON_PATHS = {
  home: '<path d="M3.5 11 12 3.5 20.5 11"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  cards: '<rect x="5" y="3.5" width="11" height="15" rx="2.5"/><path d="M8.5 21h8a2.5 2.5 0 0 0 2.5-2.5V8"/><path d="M10.5 9.5l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>',
  chart: '<path d="M4 20h16"/><rect x="5" y="12" width="3.5" height="6" rx="1"/><rect x="10.25" y="7" width="3.5" height="11" rx="1"/><rect x="15.5" y="10" width="3.5" height="8" rx="1"/>',
  dots: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  pencil: '<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z"/><path d="M14.5 6.5l3 3"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7"/><path d="M10 11v5M14 11v5"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  stack: '<rect x="4" y="9" width="13" height="11" rx="2.5"/><path d="M7 6h12a1 1 0 0 1 1 1v10"/><path d="M9.5 3.5H20"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  swap: '<path d="M5 9h13l-3-3M19 15H6l3 3"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  party: '<path d="M12 3.5l1.7 4.3 4.3 1.7-4.3 1.7L12 15.5l-1.7-4.3L6 9.5l4.3-1.7z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  warn: '<path d="M12 4 3.5 19h17z"/><path d="M12 10v4M12 16.8v.2"/>',
  camera: '<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6H8l1.3-2h5.4L16 6h1.5A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.3"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4"/>',
  gridL: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  gridS: '<path d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  none: '<circle cx="12" cy="12" r="8"/><path d="M6.3 6.3l11.4 11.4"/>',
  scan: '<path d="M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16"/><circle cx="11.5" cy="11.5" r="3.2"/><path d="M14 14l2.5 2.5"/>',
};
// 自作アイコンのSVG文字列。cls で大きさなどを指定できる（色は currentColor）
function ic(name, cls = '') {
  return `<svg class="svgic ${cls}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON_PATHS[name]}</svg>`;
}
const RAR_COLOR = {
  N: ['#e9e4ee', '#d7cde2'], R: ['#cfe6ff', '#a9cdfa'], PR: ['#ffd1e6', '#ffa6cc'],
  CP: ['#ffe9b8', '#ffc96b'], SR: ['#e7d2ff', '#c69cff'],
};
const NO_SET = '__none';

/* 保存まわりは js/db.js（Store）にまとめています */

/* ---------- state ---------- */
const state = {
  folders: [],
  sets: [],
  cards: [],
  history: [], // 枚数の履歴（新しい順。Issue #108）
  tab: 'home',
  binder: null, // 開いているバインダー { id, page, show: 'all' | 'missing' | 'dupes' }
  filter: { setId: '', group: '', rarity: '', category: '', own: 'all', q: '' },
  coll: { view: 'all', setId: '', group: '', rarity: '', oshiId: '' }, // コレクション画面（all | missing | wish | dupes）
  theme: { color: '#ff6fae', bar: 'gradient', fx: true }, // テーマ（Issue #76）
  look: { icon512: '', icon180: '', header: '' }, // 自分のアイコンとマイ棚のヘッダー画像（Issue #99）
  oshi: { list: [], selected: '' }, // 推し（最大3人）と、いま表示する推しの id
  term: { kind: 'season', custom: '' }, // カードのまとまりの呼び方（Issue #36）
  view: { sort: 'added', dir: 'asc', size: 'large' }, // 棚の中の並べ替えと大きさ（Issue #64）
  shelfQ: '', shelfDupes: false, shelfSearch: false, shelfMissing: false, shelfPage: 0, // バインダー表示のページ。 棚の中の検索（保存しない）
  mode: 'easy', // 'easy'（かんたん・はじめ）| 'detail'（くわしい）。js/easy.js（Issue #44）
};

/* ---------- まとまり（弾）の呼び方（Issue #36、docs/design.md 5.11） ---------- */
// 画面に出す「弾」にあたる言葉は、すべてここから作る。HTML に入れるときは termH()（エスケープ済み）を使う
const termWord = () => (state.term.kind === 'custom' && state.term.custom ? state.term.custom : Store.TERM_WORDS[state.term.kind] || Store.TERM_WORDS.season);
const termH = () => esc(termWord());

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const setById = (id) => state.sets.find((s) => s.id === id);
const cardById = (id) => state.cards.find((c) => c.id === id);
const setName = (id) => setById(id)?.name || '未分類';

/* ---------- 推しの色（Issue #31、docs/design.md 5.9） ---------- */
// 色は #rrggbb だけ（Store が確かめた値）。文字が読めるよう、コントラスト比を計算して文字色・濃さを決める
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
function lum(h) {
  const [r, g, b] = hexRgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mixColor = (a, b, t) => { const q = hexRgb(b); return toHex(hexRgb(a).map((v, i) => v + (q[i] - v) * t)); };
const INK = '#1a1118';
const onColor = (bg) => (contrast('#ffffff', bg) >= contrast(INK, bg) ? '#ffffff' : INK);
// bg の上で文字として読める（コントラスト比 target 以上）まで、色を暗く（明るい背景）／明るく（暗い背景）する
function readableOn(c, bg, target = 5) {
  const toward = lum(bg) > 0.5 ? '#000000' : '#ffffff';
  let out = c;
  for (let t = 0.05; contrast(out, bg) < target && t <= 1.0001; t += 0.05) out = mixColor(c, toward, t);
  return out;
}
const BAR_NAMES = { gradient: 'グラデーション', solid: '単色', dots: 'もよう：ドット', stripes: 'もよう：ストライプ', check: 'もよう：チェック', bubbles: 'もよう：バブル' };
const BWH = 'rgba(255,255,255,.22)'; // 上のバーのもようは、文字が読めるよう うすく重ねる（自作の柄）
const BAR_PATTERN_CSS = {
  dots: `background-image:radial-gradient(${BWH} 22%,transparent 24%);background-size:14px 14px`,
  stripes: `background-image:repeating-linear-gradient(45deg,${BWH} 0 7px,transparent 7px 14px)`,
  check: `background-image:conic-gradient(${BWH} 25%,transparent 0 50%,${BWH} 0 75%,transparent 0);background-size:24px 24px`,
  bubbles: `background-image:radial-gradient(circle at 12% 30%,${BWH} 0 14%,transparent 15%),radial-gradient(circle at 48% 70%,${BWH} 0 20%,transparent 21%),radial-gradient(circle at 80% 25%,${BWH} 0 12%,transparent 13%)`,
};
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const OSHI_VARS = ['--pink', '--pink-d', '--on-pink', '--on-pink-d', '--bar-a', '--bar-b', '--bar-ink'];
const currentOshi = () => state.oshi.list.find((x) => x.id === state.oshi.selected) || null;
const firstChar = (s) => Array.from(String(s)).slice(0, 1).join('');

function applyOshi() {
  const root = document.documentElement.style;
  const o = currentOshi();
  const meta = document.querySelector('meta[name=theme-color]');
  const th = state.theme;
  const bar = $('.topbar');
  document.body.dataset.theme = o ? 'oshi' : th.color;
  document.body.dataset.bar = th.bar;
  if (!o && th.color === '#ff6fae' && th.bar === 'gradient') {
    OSHI_VARS.forEach((n) => root.removeProperty(n));
    bar.style.cssText = '';
    if (meta) meta.content = '#ff6fae';
  } else {
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const c = o ? o.color : th.color; // 推しを表示しているときは推しの色（設定の色と同じ値を共有する）
    const d = readableOn(c, dark ? '#2a2030' : '#ffffff'); // 文字・強調に使う色（カードの上で読める）
    const patt = BAR_PATTERN_CSS[th.bar];
    const ink = patt ? onColor(mixColor(c, '#ffffff', 0.22)) : onColor(c);
    const vars = {
      '--pink': c, '--on-pink': ink, '--pink-d': d, '--on-pink-d': onColor(d),
      '--bar-a': c, '--bar-b': mixColor(c, ink === '#ffffff' ? '#000000' : '#ffffff', 0.25), '--bar-ink': ink,
    };
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    bar.style.cssText = patt ? `background-color:${c};${patt}` : th.bar === 'solid' ? `background:${c}` : '';
    if (meta) meta.content = c;
  }
  // 上のバー：推しの画像（なければ頭文字のスタンプ）とタイトルの横の「◯◯推し」
  const av = $('#oshi-av'), lb = $('#oshi-label');
  av.hidden = lb.hidden = !o;
  $('#app-ic').hidden = !!o; // 推しを表示しているときは推しの画像を優先
  if (o) {
    av.innerHTML = oshiAvatar(o);
    lb.textContent = `${o.name}推し`;
    lb.title = `${o.name}推し`;
  }
}
function oshiAvatar(o) {
  const u = o.image ? assetUrl(o.image) : '';
  return u ? `<img class="oshi-av" alt="" src="${esc(u)}">`
    : `<span class="oshi-av stamp" style="background:${o.color};color:${onColor(o.color)}" aria-hidden="true">${esc(firstChar(o.name))}</span>`;
}

/* ---------- 番号ルールのグループ（docs/design.md 5.5） ---------- */
const ruleName = (r) => r.label || r.prefix || '番号だけ';
// カードの番号の頭の文字から、グループ（ルール）を決める。保存はせず、いつもルールから求める
function groupOf(c) {
  const s = setById(c.setId);
  return s?.rules?.length ? Store.matchRule(s.rules, c.no) : null;
}
const groupNameOf = (c) => { const r = groupOf(c); return r ? ruleName(r) : ''; };
const groupIndex = (c) => { const r = groupOf(c); return r ? setById(c.setId).rules.indexOf(r) : 1e6; };
// 絞り込みの選択肢：対象のカードにあるグループ名
function groupNames(cards) {
  return [...new Set(cards.map(groupNameOf).filter(Boolean))];
}

function sortCards(list) {
  const order = new Map(state.sets.map((s, i) => [s.id, i]));
  return [...list].sort((a, b) =>
    (order.get(a.setId) ?? 1e9) - (order.get(b.setId) ?? 1e9) ||
    groupIndex(a) - groupIndex(b) ||
    String(a.no).localeCompare(String(b.no), 'ja', { numeric: true }) ||
    a.name.localeCompare(b.name, 'ja'));
}

function setProgress(set) {
  const owned = state.cards.filter((c) => c.setId === set.id && c.qty > 0).length;
  const total = Math.max(set.total || 0, owned);
  return { owned, total, pct: total ? Math.round((owned / total) * 100) : 0 };
}

/* ---------- バインダー（棚） ---------- */
const GRADS = [
  ['#ff8ac0', '#c08bff'], ['#ffd36e', '#ff8ac0'], ['#7ee8fa', '#80ff72'],
  ['#a18cd1', '#fbc2eb'], ['#232526', '#5b4a6b'], ['#fddb92', '#d1fdff'],
];
const COLOR_NAMES = ['ピンク', 'きいろ', 'みどり', 'みずいろ', 'むらさき', 'くろ'];
const folderById = (id) => state.folders.find((f) => f.id === id);

const PATTERN_NAMES = { dots: 'ドット', stripes: 'ストライプ', check: 'チェック', bubbles: 'バブル' };
const SHAPE_NAMES = { circle: '丸', star: '星', heart: 'ハート', flower: '花' };
const STAMP_COLOR_NAMES = ['ピンク', 'オレンジ', 'みどり', 'あお', 'むらさき', 'くろ'];
const WH = 'rgba(255,255,255,.55)';
// 自作の柄（CSS だけ。P1）。ベース色の上に白っぽい模様を重ねる
const PATTERN_CSS = {
  dots: `background-image:radial-gradient(${WH} 22%,transparent 24%);background-size:16px 16px`,
  stripes: `background-image:repeating-linear-gradient(45deg,${WH} 0 8px,transparent 8px 16px)`,
  check: `background-image:conic-gradient(${WH} 25%,transparent 0 50%,${WH} 0 75%,transparent 0);background-size:28px 28px`,
  bubbles: `background-image:radial-gradient(circle at 22% 24%,${WH} 0 11%,transparent 12%),radial-gradient(circle at 72% 58%,${WH} 0 16%,transparent 17%),radial-gradient(circle at 34% 84%,${WH} 0 8%,transparent 9%),radial-gradient(circle at 84% 14%,${WH} 0 6%,transparent 7%)`,
};

// 自分の画像の表示用 URL。1枚につき1回だけ作り、使わなくなったら revoke する（描き直しのたびには作らない）
const assetUrls = new Map();
const pendingImages = {}; // バインダー編集中に選んだ、まだ保存していない画像 { id: { id, kind, blob, url } }
const assetUrl = (id) => pendingImages[id]?.url || assetUrls.get(id) || '';
const assetBlobs = new Map(); // 画像の id → Blob（見た目で当てるときに、保存の中を読み直さなくてよいように持つ。Blob は端末の中のもの）
function syncAssets(list) {
  assetBlobs.clear();
  for (const a of list) assetBlobs.set(a.id, a.blob);
  const ids = new Set(list.map((a) => a.id));
  for (const [id, url] of assetUrls) if (!ids.has(id)) { URL.revokeObjectURL(url); assetUrls.delete(id); }
  for (const a of list) if (!assetUrls.has(a.id)) assetUrls.set(a.id, URL.createObjectURL(a.blob));
}
function releasePending() {
  for (const id of Object.keys(pendingImages)) { URL.revokeObjectURL(pendingImages[id].url); delete pendingImages[id]; }
}

// 表紙の背景（style 属性に入れる宣言）。値はすべて決まった選択肢か、自分で作った URL だけ
function coverStyle(cv) {
  if (cv.type === 'gradient') { const [a, b] = GRADS[Number(cv.value)] || GRADS[0]; return `background:linear-gradient(135deg,${a},${b})`; }
  if (cv.type === 'pattern') return `background-color:${cv.value};${PATTERN_CSS[cv.pattern] || PATTERN_CSS.dots}`;
  if (cv.type === 'image') {
    const u = assetUrl(cv.value);
    return u ? `background:${Store.FOLDER_COLORS[0]} center/cover url(${u})` : `background:${Store.FOLDER_COLORS[0]}`;
  }
  return `background:${cv.value}`;
}

const STAMP_PATHS = {
  circle: '<circle cx="50" cy="50" r="46"/>',
  star: '<polygon points="50,4 62,36 96,38 69,59 79,93 50,73 21,93 31,59 4,38 38,36"/>',
  heart: '<path d="M50 90C10 60 4 30 26 16 38 8 48 16 50 26 52 16 62 8 74 16 96 30 90 60 50 90Z"/>',
  flower: '<circle cx="50" cy="22" r="20"/><circle cx="76.6" cy="41.3" r="20"/><circle cx="66.5" cy="72.7" r="20"/><circle cx="33.5" cy="72.7" r="20"/><circle cx="23.4" cy="41.3" r="20"/><circle cx="50" cy="50" r="18"/>',
};
function stampHtml(ic) {
  return `<span class="stamp" aria-hidden="true"><svg viewBox="0 0 100 100" fill="${esc(ic.color)}">${STAMP_PATHS[ic.shape] || STAMP_PATHS.circle}</svg><b>${esc(ic.text)}</b></span>`;
}
function iconHtml(ic) {
  if (ic.type === 'none') return '';
  if (ic.type === 'stamp') return stampHtml(ic);
  if (ic.type === 'image') { const u = assetUrl(ic.value); return u ? `<img class="icimg" alt="" src="${esc(u)}">` : '🖼️'; }
  return esc(ic.value);
}

// コンプ率＝紐付けた弾のカードのうち、持っている種類の割合
function folderProgress(f) {
  const ids = new Set(f.catalogIds);
  const list = state.cards.filter((c) => ids.has(c.setId));
  const owned = list.filter((c) => c.qty > 0).length;
  return { owned, total: list.length, pct: list.length ? Math.round((owned / list.length) * 100) : 0 };
}

// 弾を作るとバインダーができる（docs/design.md 5.1）。どのバインダーにも入っていない弾に、同じ名前のバインダーを作る。
// 表紙の色は、できた順に変える。すでに紐付いている弾は変えない
async function ensureBinders() {
  const linked = new Set(state.folders.flatMap((f) => f.catalogIds));
  for (const s of state.sets) {
    if (linked.has(s.id) || s.noBinder) continue; // 「バインダーだけ消す」を選んだ弾は、作り直さない
    const n = state.folders.length;
    const f = await Store.saveFolder({
      id: uid(), name: s.name, order: Math.max(-1, ...state.folders.map((x) => x.order)) + 1, createdAt: Date.now(), pocketsPerPage: 9, catalogIds: [s.id],
      icon: { type: 'none', value: '' },
      cover: { type: 'color', value: Store.FOLDER_COLORS[n % Store.FOLDER_COLORS.length] },
      inside: { layout: 'binder', order: 'auto', pocket: 9 }, // 新しい棚は、マスのバインダー表示から（Issue #96）。今ある棚は変えない
    });
    state.folders.push(f);
    linked.add(s.id);
  }
}

function folderCards(f) {
  const ids = new Set(f.catalogIds);
  return sortCards(state.cards.filter((c) => ids.has(c.setId)));
}

function coverHtml(f, p, extra = '', initial = '') {
  return `<div class="cover${extra ? ' ' + extra : ''}${initial ? ' hasinit' : ''}" style="${esc(coverStyle(f.cover))}"><div class="ic">${initial ? `<span class="cinit" aria-hidden="true">${esc(initial)}</span>` : iconHtml(f.icon)}</div>${stickersHtml(f.stickers, 'cover')}${
    p ? `<div class="prog"><b style="width:${p.pct}%"></b></div>` : ''}</div>`;
}

/* ---------- UI helpers ---------- */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 1800);
}
// 「元に戻す」つきのお知らせ（ms ミリ秒だけ出る）
function undoToast(msg, ms) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span> <button class="btn small" data-action="undo-toast">元に戻す</button>`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

// カードの写真の表示用 URL（なければ ''）。写真は assets の Blob で、URL は assetUrl が使い回す
// 自分の写真がなければ、みほん画像（持っていないカードに付けた、自分で保存した画像）を使う（Issue #46）
const sampleUrl = (card) => (card.sample ? assetUrl(card.sample) : '');
const photoUrl = (card) => (card.photo ? assetUrl(card.photo) : '') || sampleUrl(card);

function thumbStyle(card) {
  const u = photoUrl(card);
  if (u) return `background-image:url(${esc(u)})`;
  const [a, b] = RAR_COLOR[card.rarity] || ['#f3e6ee', '#e6d3df'];
  return `background:linear-gradient(135deg,${a},${b})`;
}
function thumbIcon(card) {
  return photoUrl(card) ? '' : CAT_ICON[card.category] || '✨';
}

/* ---------- 戻る操作（Issue #74）：スマホの「戻る」で、モーダルを閉じる／棚の中からマイ棚へ戻る ----------
 * 「棚の中」「モーダルが開いている」の数だけ、履歴に1つずつ積む（history.pushState）。
 * 画面が先に変わったら、積みすぎた分を history.go(-n) で戻す。戻している間は、新しく積まない。 */
let histN = 0, histGo = 0, histBusy = false, histReady = false;
const histWant = () => (state.tab === 'home' && state.binder && folderById(state.binder.id) ? 1 : 0) + ($('#modal').hidden ? 0 : 1) + (Camera.isOpen() ? 1 : 0) + (CropUi.isOpen() ? 1 : 0);
function histSync() {
  if (!histReady || histBusy) return;
  const want = histWant();
  while (histN < want) { history.pushState({ cc: histN + 1 }, ''); histN++; }
  if (histN > want) { histBusy = true; histGo = want; history.go(want - histN); }
}
function initHistory() {
  histReady = true;
  history.replaceState({ cc: 0 }, '');
  window.addEventListener('popstate', () => {
    if (histBusy) { histBusy = false; histN = histGo; histSync(); return; } // 自分で戻した分
    histN = Math.max(0, histN - 1); // 利用者が「戻る」を押した
    if (CropUi.isOpen()) CropUi.close();
    else if (Camera.isOpen()) Camera.close();
    else if (!$('#modal').hidden) closeModal();
    else if (state.binder) { state.shelfQ = ''; state.shelfDupes = false; state.shelfSearch = false; state.binder = null; render(); }
    histSync();
  });
}

function openModal(html) {
  const m = $('#modal');
  $('.sheet', m).className = 'sheet';
  $('.sheet', m).innerHTML = html;
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  histSync();
}
function closeModal() {
  if (!bulkConfirmClose()) return; // まとめて追加の途中は、閉じる前に確認する（Issue #80）
  dropBulk();
  if (scanSession) { CardOcr.cancel(scanSession); scanSession = null; } // 読み取り中に閉じたら、読み取りもやめる
  if (scanDraft?.photo?.url) { URL.revokeObjectURL(scanDraft.photo.url); scanDraft = null; }
  dropEasyDraft();
  releasePending();
  setPendingPhoto(undefined);
  cardMoreId = '';
  $('#modal').hidden = true;
  document.body.style.overflow = '';
  histSync();
}

/* ---------- データの守り（docs/design.md「データの守り」） ---------- */
const KEEP = { backupAt: 'cc.backupAt', a2hsOff: 'cc.a2hsOff', laterDay: 'cc.backupLaterDay', a2hsShown: 'cc.a2hsShown', guideOn: 'cc.guideOn', guideOff: 'cc.guideOff', decoDone: 'cc.decoDone' };
const BACKUP_DAYS = 14;
const DAY_MS = 86400000;
function keepGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function keepSet(k, v) { try { localStorage.setItem(k, v); } catch { /* 保存できなくても動く */ } }
const keep = { persisted: null, usage: null, showA2hs: false, howOpen: false };
const dayKey = () => { const d = new Date(Date.now()); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
const lastBackup = () => { const n = Number(keepGet(KEEP.backupAt)); return n > 0 ? n : 0; };
function backupLabel() {
  const t = lastBackup();
  if (!t) return 'まだバックアップしていません';
  const d = new Date(t);
  const ago = Math.max(0, Math.floor((Date.now() - t) / DAY_MS));
  return `${d.getMonth() + 1}月${d.getDate()}日（${ago === 0 ? '今日' : `${ago}日前`}）`;
}
function needBackupNotice() {
  // 持っているカードが1枚以上あるときだけ（番号ルールの空きポケットだけでは出さない）
  if (!state.cards.some((c) => c.qty > 0) || keepGet(KEEP.laterDay) === dayKey()) return false;
  const t = lastBackup();
  return !t || Date.now() - t >= BACKUP_DAYS * DAY_MS;
}
function a2hsSteps() {
  return isIos()
    ? 'Safari の「共有」ボタンを押して、「ホーム画面に追加」を選びます。'
    : 'ブラウザのメニュー（⋮）を開いて、「ホーム画面に追加」または「アプリをインストール」を選びます。';
}
// はじめてカードを足したあと、1回だけ「ホーム画面に追加」を帯で案内する（2回目以降のカード追加では出さない）
function offerA2hs() {
  if (keepGet(KEEP.a2hsShown)) return;
  keepSet(KEEP.a2hsShown, '1');
  keep.showA2hs = true;
}
const showA2hs = () => !isStandalone() && keepGet(KEEP.a2hsOff) !== '1';
function a2hsHtml() {
  return `<div class="notice keep-hint" id="a2hs-hint">
      <b>ホーム画面に追加すると、データが消えにくくなります</b>
      <p class="small">${a2hsSteps()}</p>
      <button class="btn small" data-action="a2hs-off">今は表示しない</button>
    </div>`;
}
// お知らせは細い帯を一度に1つだけ（優先：バックアップ → ホーム画面に追加）。右の × は「あとで／今は表示しない」
function stripHtml(id, text, mid, closeAction, closeLabel, extra = '') {
  return `<div class="strip-wrap"><div class="strip" id="${id}" role="group">
      <span class="stx">${text}</span>${mid}
      <button type="button" class="stclose" data-action="${closeAction}" aria-label="${closeLabel}">${ic('x')}</button>
    </div>${extra}</div>`;
}
function hintsHtml() {
  if (state.tab === 'home' && !state.binder && needBackupNotice()) {
    return stripHtml('backup-notice', 'バックアップしていません',
      '<button type="button" class="btn small primary" data-action="export">バックアップする</button>', 'backup-later', 'あとで');
  }
  // かんたんモードでは、マイ棚の画面だけに出す（棚の中でカードを押し下げない）
  const a2hsHere = isEasy() ? state.tab === 'home' && !state.binder : state.tab !== 'settings';
  if (!(keep.showA2hs && a2hsHere && showA2hs())) return '';
  return stripHtml('a2hs-hint', 'ホーム画面に追加するとアプリのように使えます',
    `<button type="button" class="btn small" data-action="a2hs-how" aria-expanded="${keep.howOpen}" aria-controls="a2hs-steps">やり方</button>`,
    'a2hs-off', '今は表示しない',
    keep.howOpen ? `<p class="small ststeps" id="a2hs-steps">${a2hsSteps()}</p>` : '');
}
async function initKeep() {
  const st = navigator.storage;
  if (!st) return;
  try {
    if (st.persist) await st.persist();
    if (st.persisted) keep.persisted = !!(await st.persisted());
  } catch { /* 使えないときは何もしない */ }
  try { if (st.estimate) keep.usage = (await st.estimate())?.usage ?? null; } catch { /* 同上 */ }
  if (state.tab === 'settings') render();
}

/* ---------- views ---------- */
const NAV = {
  detail: [['home', 'home', 'ホーム'], ['cards', 'search', '探す'], ['collection', 'chart', '集まり具合'], ['history', 'clock', '履歴'], ['settings', 'gear', '設定']],
  easy: [['home', 'home', 'マイ棚'], ['history', 'clock', '履歴'], ['settings', 'gear', '設定']],
};
function renderEasy() {
  const view = $('#view');
  const inShelf = state.tab === 'home' && !!state.binder && !!folderById(state.binder.id);
  // 「＋」は、棚の中でカードがあるときだけ「カードを追加」（空のときは、中央の大きなボタン）
  const fab = $('#fab');
  fab.hidden = !(inShelf && shelfCards(folderById(state.binder.id)).length);
  fab.dataset.action = 'easy-add';
  fab.setAttribute('aria-label', 'カードを追加');
  view.innerHTML = hintsHtml() + (state.tab === 'history' ? historyViewHtml() : state.tab === 'settings' ? easySettingsHtml() : inShelf ? easyShelfHtml() : easyHomeHtml());
  if (inShelf) CardOcr.warm().catch(() => {}); // たなを開いたら、読み取りの部品を うらで先に読み込んでおく（Issue #48）
  fab.classList.toggle('low', inShelf && !fab.hidden && insideOf(folderById(state.binder.id)).layout === 'binder'); // マスの棚は、ページめくりの行の右に置く
  fitBinderPage();
  histSync();
}
function render() { renderCore(); afterRender(); }
function renderCore() {
  // 下のタブ（モードごとに作りなおす）
  const nav = $('.tabbar');
  if (nav.dataset.mode !== state.mode) {
    nav.dataset.mode = state.mode;
    nav.innerHTML = NAV[state.mode].map(([tab, icon, label]) => `<button data-tab="${tab}"><span>${ic(icon)}</span>${label}</button>`).join('');
  }
  document.body.classList.toggle('easy', isEasy());
  if (isEasy() && state.tab !== 'settings' && state.tab !== 'history') state.tab = 'home'; // かんたんモードの画面は「たな」「履歴」「せってい」だけ
  document.querySelectorAll('.tabbar button').forEach((b) =>
    b.classList.toggle('active', b.dataset.tab === state.tab));
  if (isEasy()) {
    renderEasy();
    return;
  }
  // 設定画面と、バインダー表示中（ページ送りに重なるため）は「＋」を隠す
  // バインダーを開いているときの「＋」は、そのバインダーにカードを足す動きにする
  const inBinder = state.tab === 'home' && !!state.binder && !!folderById(state.binder.id);
  $('#fab').hidden = state.tab === 'settings' || state.tab === 'history' || (state.tab === 'home' && !!state.binder?.look);
  $('#fab').dataset.action = inBinder ? 'add-in-binder' : 'new-card';
  $('#fab').setAttribute('aria-label', inBinder ? 'このバインダーにカードを追加' : 'カードを追加');
  const view = $('#view');
  const fn = state.tab === 'home' && state.binder ? viewBinder
    : { home: viewHome, cards: viewCards, collection: viewCollection, history: historyViewHtml, settings: viewSettings }[state.tab];
  view.innerHTML = hintsHtml() + fn();
  histSync();
}

/* ---------- 推しのカード（Issue #33、docs/design.md 5.9） ---------- */
// 推しの印は推しごとの cards（カードの id）に持つ。いま画面にあるカードだけを数える
const oshiCards = (o) => {
  const ids = new Set(o?.cards || []);
  return state.cards.filter((c) => ids.has(c.id));
};

function oshiHomeHtml() {
  const o = currentOshi();
  if (!o) return '';
  const all = oshiCards(o);
  const have = all.filter((c) => c.qty > 0);
  const miss = all.length - have.length;
  const done = all.length > 0 && miss === 0;
  const pct = all.length ? Math.round((have.length / all.length) * 100) : 0;
  const thumbs = have.map((c) => {
    const u = photoUrl(c);
    return `<button class="othumb ${u ? 'photo' : ''}" style="${u ? thumbStyle(c) : ''}" data-action="open-card" data-id="${esc(c.id)}" aria-label="${esc(c.no)} ${esc(c.name)}を開く">${u ? '' : `<span>${esc(c.no || '？')}</span>`}</button>`;
  }).join('');
  return `<section class="oshicard" id="oshi-progress" aria-label="推しのカード">
      <h2>${ic('heart')} 推しのカード</h2>
      ${all.length ? `
        <div><b id="oshi-count">推しのカード ${have.length} / ${all.length} 枚</b></div>
        <div class="obar" role="progressbar" aria-valuemin="0" aria-valuemax="${all.length}" aria-valuenow="${have.length}" aria-label="推しのカードの進み具合"><i style="width:${pct}%"></i></div>
        ${done ? '<div class="ocomplete" id="oshi-complete">👑 推しコンプリート！</div>' : ''}
        ${thumbs ? `<div class="othumbs" id="oshi-thumbs">${thumbs}</div>` : ''}
        ${miss ? `<button class="btn block" id="oshi-missing" data-action="oshi-missing">あと${miss}枚（足りないカードを見る）</button>` : ''}`
        : '<p class="muted small" id="oshi-empty">まだ推しのカードがありません。カードの詳細で「推しのカード」にチェックを入れてね。</p>'}
    </section>`;
}

// カード詳細：どの推しのカードか（印の付け外し）
function oshiMarkHtml(c) {
  const list = state.oshi.list;
  if (!list.length) {
    return `<div class="field" id="oshi-mark"><span>${ic('heart')} 推しのカード</span>
      <p class="muted small">まだ推しが登録されていません。設定で推しを登録すると、ここで選べます。</p>
      <button type="button" class="btn small" data-action="goto-oshi-settings">設定で推しを登録する</button></div>`;
  }
  return `<div class="field" id="oshi-mark"><span>${ic('heart')} 推しのカード</span>
    ${list.map((o) => `<label class="check"><input type="checkbox" data-action="oshi-mark" data-oshi="${esc(o.id)}" ${o.cards.includes(c.id) ? 'checked' : ''}> ${esc(o.name)}の推しカード</label>`).join('')}</div>`;
}

function viewHome() {
  const kinds = state.cards.filter((c) => c.qty > 0).length;
  const total = state.cards.reduce((n, c) => n + c.qty, 0);
  const extra = state.cards.reduce((n, c) => n + Math.max(0, c.qty - 1), 0);
  const wish = state.cards.filter((c) => c.wish && c.qty === 0).length;

  const shelf = state.folders.map((f) => {
    const p = folderProgress(f);
    return `
      <div class="binder">
        <button class="open" data-action="open-folder" data-id="${f.id}" aria-label="バインダー「${esc(f.name)}」を開く">${coverHtml(f, p)}</button>
        <div class="nm">${esc(f.name)}</div>
        <div class="pc">${p.total ? `${p.pct}%（${p.owned} / ${p.total}）${p.owned >= p.total ? ' 👑' : ''}` : f.catalogIds.length ? 'まだカードがありません' : `${termH()}が入っていません`}</div>
      </div>`;
  }).join('');

  // ホームは棚だけ（Issue #36）。まとまりの編集は、バインダーを開いた画面か、設定の「〇〇の一覧」から行う
  const guide = !state.cards.length && !state.sets.length ? `
    <div class="notice guide" id="first-guide">
      <b>はじめての使いかた</b>
      <ol>
        <li>① ${termH()}を作る（番号のルールを入れると、空きポケットができます）</li>
        <li>② バインダーを開く</li>
        <li>③ 持っているカードのポケットをタップして、写真を撮る</li>
      </ol>
      <button class="btn primary" data-action="new-set">＋ 最初の${termH()}を追加</button>
    </div>` : '';

  return `
    <div class="stats">
      <div class="stat"><b>${kinds}</b><small>${ic('cards')} 所持種類</small></div>
      <div class="stat"><b>${total}</b><small>${ic('stack')} 総枚数</small></div>
      <div class="stat"><b>${extra}</b><small>${ic('copy')} ダブり</small></div>
      <div class="stat"><b>${wish}</b><small>${ic('heart')} 欲しい</small></div>
    </div>
    ${guide}
    ${oshiHomeHtml()}
    <h2>バインダー棚</h2>
    <div class="shelf">
      ${shelf}
      <button class="binder add" data-action="new-set" ><div class="cover" aria-hidden="true">＋</div><div class="nm">${termH()}を追加</div></button>
    </div>
    <div class="h2-actions"><button class="btn small" data-action="open-import">📋 リストから取り込む</button></div>
  `;
}

/* ---------- バインダー表示（docs/design.md 5.3） ---------- */
const BINDER_SHOW = [['all', 'すべて'], ['missing', '未所持だけ'], ['dupes', 'ダブり']];

function pocketHtml(c) {
  const no = c.no ? `<span class="pno">${esc(c.no)}</span>` : '';
  if (c.qty <= 0) {
    // 未所持：アプリは画像を持たない（P1・P3）。自分で付けたみほん画像があれば、うすく見せて「みほん」の印を付ける
    const su = sampleUrl(c);
    return `<button class="pocket empty ${su ? 'sample' : ''}" data-action="open-card" data-id="${c.id}" aria-label="${esc(c.no)} ${esc(c.name)}（未所持${su ? '・みほん画像あり' : ''}）を開く">
      ${su ? `<span class="psamp" style="background-image:url(${esc(su)})"></span><span class="pbadge">みほん</span>` : ''}${no}<span class="pnm">${esc(c.name)}</span><span class="pmiss">未所持</span></button>`;
  }
  const hasPhoto = !!photoUrl(c);
  return `<button class="pocket own ${hasPhoto ? 'photo' : ''}" style="${thumbStyle(c)}" data-action="open-card" data-id="${c.id}" aria-label="${esc(c.no)} ${esc(c.name)}を開く">
    ${no}${hasPhoto ? '' : `<span class="pnm">${esc(c.name)}</span>`}${c.qty >= 2 ? `<span class="pqty">×${c.qty}</span>` : ''}</button>`;
}

function viewBinder() {
  const b = state.binder;
  const f = folderById(b.id);
  if (!f) { state.binder = null; return viewHome(); }
  const p = folderProgress(f);
  const all = folderCards(f);
  const groups = groupNames(all);
  if (b.group && !groups.includes(b.group)) b.group = '';
  const list = all.filter((c) => (b.show === 'missing' ? c.qty <= 0 : b.show === 'dupes' ? c.qty >= 2 : true) && (!b.group || groupNameOf(c) === b.group));
  const per = f.pocketsPerPage;
  const pages = Math.max(1, Math.ceil(list.length / per));
  b.page = Math.min(Math.max(0, b.page), pages - 1);
  const pockets = list.slice(b.page * per, (b.page + 1) * per).map(pocketHtml).join('');
  const dots = Array.from({ length: pages }, (_, i) =>
    `<button class="dot ${i === b.page ? 'on' : ''}" data-action="binder-page" data-p="${i}" aria-label="${i + 1}ページ目" aria-current="${i === b.page}"></button>`).join('');
  const msg = all.length ? 'この条件のカードはありません。' : f.catalogIds.length ? 'まだカードがありません。' : `${termH()}がまだ入っていません。「バインダーを編集」の「くわしい設定」で入れられます。`;
  const img = f.cover.type === 'image' && assetUrl(f.cover.value); // 表紙が自分の画像：操作を小さくまとめて、画像を見せる
  if (img && b.look) {
    return `<button type="button" class="binderlook" data-action="binder-look" style="background-image:url(${esc(img)})" aria-label="${esc(f.name)}の画像だけを表示中。押すともどる"><span>押すともどります</span></button>`;
  }
  const filtered = b.show !== 'all' || !!b.group;
  const tools = (html) => (img ? `<details class="btools" ${b.tools || filtered ? 'open' : ''}><summary data-action="binder-tools" aria-label="絞りこみ">絞りこみ</summary>${html}</details>` : html);
  return `
    <div class="binderview${img ? ' hasimg' : ''}" style="${esc(coverStyle(f.cover))}">
      <div class="bhead">
        <div class="btop">
          <button class="btn small" data-action="close-folder">‹ 棚にもどる</button>
          ${img ? `<button class="btn small" data-action="binder-look">${ic('image')} 画像を見る</button>` : ''}
          <button class="btn small" data-action="edit-folder" data-id="${f.id}" aria-label="バインダーを編集">✏️ 編集</button>
        </div>
        <h2 class="btitle"><span>${iconHtml(f.icon)}</span> ${esc(f.name)}</h2>
        <div class="bprog"><div class="bar"><i style="width:${p.pct}%"></i></div>
          <span id="binder-pct">${p.total ? `${p.pct}%（${p.owned} / ${p.total}）${p.owned >= p.total ? ' 👑' : ''}` : '0%（0 / 0）'}</span></div>
        ${tools(`<div class="bfilter" role="group" aria-label="絞り込み">${BINDER_SHOW.map(([v, l]) =>
          `<button class="chipbtn" data-action="binder-show" data-v="${v}" aria-pressed="${b.show === v}">${l}</button>`).join('')}</div>
        ${groups.length ? `<select class="bgroup" data-bgroup aria-label="グループで絞り込み">${option('', 'すべてのグループ', b.group || '')}${groups.map((g) => option(g, g, b.group)).join('')}</select>` : ''}`)}
      </div>
      ${list.length ? `<div class="pockets-grid n${per}" id="binder-pages" data-page="${b.page}">${pockets}</div>` : `<div class="empty bempty">${msg}</div>`}
      ${img && pages === 1 ? '' : `<div class="bnav">
        <button class="btn small" data-action="binder-prev" ${b.page <= 0 ? 'disabled' : ''}>‹ まえ</button>
        <div class="dots">${dots}</div>
        <button class="btn small" data-action="binder-next" ${b.page >= pages - 1 ? 'disabled' : ''}>つぎ ›</button>
      </div>
      <div class="bpage" id="binder-pageno">${b.page + 1} / ${pages} ページ</div>`}
    </div>`;
}

/* ---------- カード詳細（docs/design.md 5.4） ---------- */
// 「ネットで調べる」：検索ページを新しいタブで開くリンクを作るだけ。結果は取得・表示しない（P3）
function searchUrl(c) {
  const q = [setById(c.setId)?.name, c.no, c.name].filter(Boolean).join(' ');
  return 'https://www.google.com/search?q=' + encodeURIComponent(q);
}

/* 写真を入れるボタンは、どの画面でも1つだけ。押すと撮影画面（js/camera.js）が開き、スマホの中の写真もそこの「写真を選ぶ」から使える。
   action が scan のときは、写真から番号と名前も読む（端末の中だけ。docs/design.md 5.12）。input は見えないだけで押せる形（.vh） */
const PICK_NOTE = '撮影画面の「写真を選ぶ」から、スマホの中の写真も使えます。写真はこの端末の中だけで使います。';
const photoButton = (action, text, { id = '', big = false } = {}) => `<label class="btn ${big ? 'primary bigcam ' : ''}block filebtn"${id ? ` id="${id}"` : ''}>${ic('camera')} ${text}<input type="file" accept="image/*" capture="environment" data-action="${action}" class="vh"></label>`;

let detailId = '';

/* ---------- みほん画像（Issue #46）：自分で保存した画像を、端末の中だけで カードに付ける ---------- */
const SAMPLE_NOTE = 'cc.sampleNote';
const SAMPLE_NOTE_TEXT = '自分で保存した画像は、この端末の中だけで使われます。SNS などに出したり、他の人に渡したりしないでください。';
// easy＝かんたんモードのやさしい言葉
function sampleBox(c, easy) {
  const u = sampleUrl(c);
  return `<div class="field samplebox" id="sample-box"><span>${easy ? 'みほん画像' : 'みほん画像（見本）'}</span>
    ${c.sample && u ? `<div class="sampleprev" id="sample-prev" style="background-image:url(${esc(u)})" role="img" aria-label="みほん画像"></div>` : ''}
    <div class="photobtns">
      <button type="button" class="btn" data-action="sample-pick">${ic('image')} みほん画像を${easy ? '選ぶ' : 'えらぶ'}</button>
      ${c.sample ? '<button type="button" class="btn" data-action="sample-clear">みほん画像を外す</button>' : ''}
    </div>
    <small class="muted">自分で保存した画像を、この端末の中だけで使います。枚数は変わりません。</small>
  </div>`;
}
const reopenCard = () => (state.mode === 'easy' ? easyCard(detailId) : cardDetail(detailId));
// はじめてのときだけ、やさしい注意を出してから、画像をえらぶ
function samplePick() {
  if (keepGet(SAMPLE_NOTE) === '1') { $('#sample-input').click(); return; }
  openModal(`<h3>みほん画像について</h3>
    <div class="notice" id="sample-note">${esc(SAMPLE_NOTE_TEXT)}</div>
    <div class="actions"><div class="right"><button class="btn primary" data-action="sample-ok">わかった</button></div></div>`);
}
function sampleOk() {
  keepSet(SAMPLE_NOTE, '1');
  reopenCard();
  $('#sample-input').click();
}
async function pickSample(file) {
  const c = cardById(detailId);
  if (!c) return;
  try {
    const fit = await FitUi.run(file); // 自動トリミング（カードの形に切り抜き）を通す
    if (!fit) return;
    await saveCard({ ...c }, null, { id: 'sm' + uid(), blob: fit.blob }); // 持っている枚数は変えない
    render();
    reopenCard();
    toast('みほん画像を付けました');
  } catch (err) { toast(err.message || '画像を保存できませんでした。もう一度ためしてください'); }
}
async function clearSample() {
  const c = cardById(detailId);
  if (!c || !c.sample) return;
  await saveCard({ ...c, sample: null });
  render();
  reopenCard();
  toast('みほん画像を外しました');
}

/* カードをタップしたとき：まずカードを大きく見る。見えるのは名前・番号・レアリティ・枚数・メモだけ。
   直すための操作は「編集・詳しい情報」を開いたところに置く（かんたんモードの easyCard も同じ形） */
let cardMoreId = ''; // 「編集・詳しい情報」を開いているカード。直して作り直しても閉じない。シートを閉じたら忘れる
function cardHero(c, photoId, titleId) {
  const u = photoUrl(c), shelf = setName(c.setId);
  const meta = [shelf, c.no ? `No.${c.no}` : '', c.rarity].filter(Boolean).join(' · ');
  return `<div class="chero ${u ? '' : 'nophoto'}" id="${photoId}" ${u ? `role="img" aria-label="${esc(c.name || 'カード')}の画像" style="${esc(`background-image:url(${u})`)}"` : ''}>${u ? '' : `<span>${esc(c.no || '？')}</span><small>写真がありません</small>`}</div>
    <div class="cinfo"><h3${titleId ? ` id="${titleId}"` : ''}>${esc(c.name || '（名前なし）')}</h3>
      <b class="cqty" id="card-qty">${c.qty > 0 ? `${c.qty}枚` : '未所持'}</b>
      <p class="muted dmeta">${esc(meta)}</p>
      ${c.memo ? `<p class="cmemo" id="card-memo">${esc(c.memo)}</p>` : ''}</div>`;
}
const cardMore = (c, inner) => `<details class="cmore" id="card-more" data-id="${esc(c.id)}" ${cardMoreId === c.id ? 'open' : ''}><summary>編集・詳しい情報</summary><div class="dbody">${inner}</div></details>`;
document.addEventListener('toggle', (e) => { // toggle は親に伝わらないので、先に受けとる
  const d = e.target;
  if (d.id !== 'card-more' || !d.isConnected) return;
  const now = d.open && cardMoreId !== d.dataset.id;
  cardMoreId = d.open ? d.dataset.id : '';
  if (now) d.scrollIntoView({ block: 'start' }); // 開いた中身が、大きなカードの下にかくれないように
}, true);
// 入力の途中で、上の大きなカードの情報だけを新しくする（入力欄は作り直さない）
function cardHeroRefresh() {
  const c = cardById(detailId), old = [$('#modal .chero'), $('#modal .cinfo')];
  if (!c || !old[0] || !old[1]) return;
  const t = document.createElement('template');
  t.innerHTML = cardHero(c, old[0].id, $('h3', old[1]).id);
  old[0].replaceWith($('.chero', t.content)); old[1].replaceWith($('.cinfo', t.content));
}

function cardDetail(id) {
  const c = cardById(id);
  if (!c) return;
  detailId = id;
  const own = c.qty > 0, u = photoUrl(c);
  const ref = `
    <div class="field dref"><span>参考ページ</span>
      ${c.refPageUrl ? `<a class="btn block" id="ref-link" href="${esc(c.refPageUrl)}" target="_blank" rel="noopener noreferrer">🔗 参考ページを開く</a>
        <p class="muted urltext">${esc(c.refPageUrl)}</p>` : '<p class="muted small">まだ登録していません。</p>'}
      <form class="refform" data-form="refurl">
        <input name="url" type="text" inputmode="url" maxlength="300" placeholder="URLをはりつけ（http / https）" aria-label="参考ページのURL" value="${esc(c.refPageUrl)}">
        <button class="btn small">${c.refPageUrl ? '変更' : '登録'}</button>
        ${c.refPageUrl ? '<button type="button" class="btn small" data-action="clear-ref">消す</button>' : ''}
      </form>
      <p class="muted small">開くだけです。ページの中身や画像は、このアプリに取りこみません。</p>
    </div>`;
  const edit = `<button class="btn block" data-action="edit-card" data-id="${c.id}">✏️ 名前・番号などを編集</button>`;
  // 名前がまだないカードは、同じボタンで名前も読み取る
  const photo = `<div class="stack">${c.name ? photoButton('detail-photo-camera', c.photo ? '写真を変える' : '写真を撮る') : photoButton('scan', c.photo ? '写真を変える（名前も読み取る）' : '写真を撮る（名前も読み取る）')}<small class="muted">${PICK_NOTE}</small></div>`;
  const foot = '<div class="actions"><button class="btn block" data-action="close">閉じる</button></div>';
  if (own) {
    openModal(`${cardHero(c, 'dphoto')}
      ${u ? '' : photo}
      ${cardMore(c, `
        ${edit}
        <div class="field"><span>持っている枚数</span>
          <div class="stepper">
            <button type="button" data-action="detail-dec" aria-label="1枚減らす">−</button>
            <b id="dqty">×${c.qty}</b>
            <button type="button" data-action="detail-inc" aria-label="1枚増やす">＋</button>
          </div>
        </div>
        <label>メモ<textarea data-detail="memo" rows="2" maxlength="200" placeholder="入手した場所など">${esc(c.memo)}</textarea></label>
        ${c.photo ? '<button type="button" class="btn block" data-action="photo-adjust">写真の位置・大きさ・角度を直す</button>' : ''}
        ${u ? photo : ''}
        ${sampleBox(c, false)}
        ${oshiMarkHtml(c)}
        ${cardHistoryHtml(c)}
        ${ref}`)}${foot}`);
  } else {
    openModal(`${cardHero(c, 'dphoto')}
      <div class="dbody">
        ${photoButton('detail-photo-camera', '撮って登録', { id: 'shoot', big: true })}
        <div class="cgot">
          <button class="btn" data-action="detail-wish" aria-pressed="${c.wish}">${c.wish ? '💖 欲しい（はずす）' : '💖 欲しいに入れる'}</button>
          <button class="btn" data-action="detail-got">🎉 手に入れた！</button>
        </div>
      </div>
      ${cardMore(c, `
        ${edit}
        <p class="muted small">「撮って登録」で写真を入れると、持っているカード（1枚）になります。${PICK_NOTE}</p>
        ${sampleBox(c, false)}
        ${oshiMarkHtml(c)}
        <a class="btn block" id="search-link" href="${esc(searchUrl(c))}" target="_blank" rel="noopener noreferrer">🔍 ネットで調べる</a>
        <p class="muted small">検索ページを新しいタブで開きます。</p>
        ${ref}`)}${foot}`);
  }
}

// 詳細の中での変更を保存して、後ろの画面と詳細を作り直す
async function detailUpdate(patch, toastMsg, newPhoto) {
  const c = cardById(detailId);
  if (!c) return;
  await saveCard({ ...c, ...patch }, newPhoto);
  render();
  cardDetail(detailId);
  if (toastMsg) toast(toastMsg);
}

function filteredCards() {
  const f = state.filter;
  const q = f.q.trim().toLowerCase();
  return sortCards(state.cards.filter((c) => {
    if (f.setId === NO_SET ? c.setId : f.setId && c.setId !== f.setId) return false;
    if (f.group && groupNameOf(c) !== f.group) return false;
    if (f.rarity && c.rarity !== f.rarity) return false;
    if (f.category && c.category !== f.category) return false;
    if (f.own === 'owned' && c.qty === 0) return false;
    if (f.own === 'missing' && c.qty > 0) return false;
    if (q && !`${c.name} ${c.brand} ${c.no} ${c.memo}`.toLowerCase().includes(q)) return false;
    return true;
  }));
}

function option(value, label, selected) {
  return `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`;
}

function cardResults() {
  const list = filteredCards();
  const tiles = list.map((c) => `
    <div class="tile ${c.qty === 0 ? 'unowned' : ''}">
      <button class="thumb" style="${thumbStyle(c)};border:0" data-action="open-card" data-id="${c.id}" aria-label="${esc(c.name)}を開く">
        ${c.rarity ? `<span class="rar">${esc(c.rarity)}</span>` : ''}
        ${c.wish && c.qty === 0 ? '<span class="wish">💖</span>' : ''}
        ${thumbIcon(c)}
      </button>
      <div class="info">
        <div class="no">${esc(setName(c.setId))}${c.no ? ` · No.${esc(c.no)}` : ''}</div>
        ${groupNameOf(c) ? `<div class="grp">${esc(groupNameOf(c))}</div>` : ''}
        <div class="nm">${esc(c.name)}</div>
      </div>
      <div class="qty">
        <button data-action="dec" data-id="${c.id}" aria-label="1枚減らす">−</button>
        <b>×${c.qty}</b>
        <button data-action="inc" data-id="${c.id}" aria-label="1枚増やす">＋</button>
      </div>
    </div>`).join('');
  return `
    <p class="muted">${list.length} 種類を表示中</p>
    ${list.length ? `<div class="grid">${tiles}</div>` : `
      <div class="empty"><span class="big">🃏</span>
        ${state.cards.length ? '条件に合うカードがありません。' : 'まだカードがありません。<br>右下の「＋」から登録しましょう。'}
      </div>`}`;
}

// 画面のいちばん上に、ここで何ができるかを1行で書く（「探す」と「集まり具合」の違いが分かるように）
const tabHead = (title, text) => `<div class="tabhead"><h2>${title}</h2><p class="muted">${text}</p></div>`;

function viewCards() {
  const f = state.filter;
  const rarities = [...new Set([...RARITIES, ...state.cards.map((c) => c.rarity).filter(Boolean)])];
  const groups = groupNames(state.cards.filter((c) => !f.setId || (f.setId === NO_SET ? !c.setId : c.setId === f.setId)));
  return `${tabHead('カードを探す', '登録したカードの一覧です。名前や番号で探して、タップすると大きく見られます。')}
    <div class="filters">
      <input type="search" data-filter="q" placeholder="🔍 名前・ブランド・No.で検索" value="${esc(f.q)}">
      <select data-filter="setId">
        ${option('', `全ての${termWord()}`, f.setId)}
        ${state.sets.map((s) => option(s.id, s.name, f.setId)).join('')}
        ${option(NO_SET, '未分類', f.setId)}
      </select>
      ${groups.length ? `<select data-filter="group" aria-label="グループ">
        ${option('', '全グループ', f.group)}
        ${groups.map((g) => option(g, g, f.group)).join('')}
      </select>` : ''}
      <select data-filter="own">
        ${option('all', '所持：すべて', f.own)}
        ${option('owned', '持っている', f.own)}
        ${option('missing', '持っていない', f.own)}
      </select>
      <select data-filter="rarity">
        ${option('', '全レアリティ', f.rarity)}
        ${rarities.map((r) => option(r, r, f.rarity)).join('')}
      </select>
      <select data-filter="category">
        ${option('', '全部位', f.category)}
        ${CATEGORIES.map((r) => option(r, r, f.category)).join('')}
      </select>
    </div>
    <div id="results">${cardResults()}</div>
  `;
}

function listItem(c, right) {
  return `
    <div class="item">
      <div class="mini" style="${thumbStyle(c)}">${thumbIcon(c)}</div>
      <button style="border:0;background:none;text-align:left;padding:0" data-action="open-card" data-id="${c.id}">
        <div class="t">${esc(c.name)}</div>
        <div class="s">${esc(setName(c.setId))}${c.no ? ` · No.${esc(c.no)}` : ''}${c.rarity ? ` · ${esc(c.rarity)}` : ''}${c.brand ? ` · ${esc(c.brand)}` : ''}</div>
      </button>
      ${right}
    </div>`;
}

function viewWish() {
  const list = sortCards(state.cards.filter((c) => c.wish && c.qty === 0));
  return `
    <h2>欲しいものリスト <span class="muted">${list.length} 種類</span></h2>
    ${list.length ? `<div class="list">${list.map((c) =>
      listItem(c, `<button class="btn small primary" data-action="got" data-id="${c.id}">ゲット！</button>`)).join('')}</div>
      <p><button class="btn block" data-action="copy-wish">📋 リストをテキストでコピー</button></p>` : `
      <div class="empty"><span class="big">${ic('heart')}</span>
        欲しいカードはまだありません。<br>カード登録時に「欲しい」にチェックするとここに出ます。
      </div>`}
  `;
}

function viewDupes() {
  const list = sortCards(state.cards.filter((c) => c.qty >= 2));
  const extra = list.reduce((n, c) => n + c.qty - 1, 0);
  return `
    <h2>ダブっているカード <span class="muted">余り ${extra} 枚</span></h2>
    ${list.length ? `<div class="list">${list.map((c) =>
      listItem(c, `<span class="badge">余り ×${c.qty - 1}</span>`)).join('')}</div>
      <p><button class="btn block" data-action="copy-dupes">📋 交換用リストをテキストでコピー</button></p>` : `
      <div class="empty"><span class="big">${ic('swap')}</span>ダブっているカードはありません。</div>`}
  `;
}

/* ---------- コレクション（docs/design.md 5.8） ---------- */
const COLL_VIEWS = [['all', 'ぜんぶ'], ['missing', '足りない'], ['wish', '欲しい'], ['dupes', 'ダブり']];

// 名前が空のカード（番号ルールで作った空きポケット）は番号だけで表す
const cardLabel = (c) => [c.no, c.name].filter(Boolean).join(' ') || '（番号なし）';

// 「持っている種類」の数え方（詳細モードのコレクションと、かんたんモードの棚の進み具合で共通。同じ番号が2枚あっても1種類）
const isOwnedKind = (c) => c.qty > 0;
const countOwnedKinds = (cards) => cards.filter(isOwnedKind).length;

function collSummaryHtml() {
  const total = state.cards.length;
  const owned = countOwnedKinds(state.cards);
  const pct = total ? Math.round((owned / total) * 100) : 0;
  const done = state.sets.filter((s) => {
    const cs = state.cards.filter((c) => c.setId === s.id);
    return cs.length > 0 && cs.every((c) => c.qty > 0);
  }).length;
  return `<div class="collsum" id="coll-summary">
    <div><b id="coll-kinds">持っている種類 ${owned} / 全体 ${total}（${pct}%）</b></div>
    <div class="muted">👑 コンプリートした${termH()}：<span id="coll-done">${done}</span> 個</div>
  </div>`;
}

function collSetSelect(allowAll, selected) {
  return `<select data-coll-filter="setId" aria-label="${termH()}">
    ${allowAll ? option('', `すべての${termWord()}`, selected) : ''}
    ${state.sets.map((s) => option(s.id, s.name, selected)).join('')}
  </select>`;
}

// ぜんぶ：弾の全カードを番号順のマス目で見渡す（1回の描画でまとめて作る）
function collAllHtml() {
  if (!state.sets.length) return `<div class="empty"><span class="big">${ic('chart')}</span>${termH()}がまだありません。<br>ホームから「${termH()}を追加」しましょう。</div>`;
  const set = setById(state.coll.setId) || state.sets[0];
  const cards = sortCards(state.cards.filter((c) => c.setId === set.id));
  const byGroup = new Map();
  for (const c of cards) {
    const g = groupNameOf(c);
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(c);
  }
  const showTitle = byGroup.size > 1 || (byGroup.size === 1 && !byGroup.has(''));
  const sections = [...byGroup].map(([g, list]) => {
    const own = list.filter((c) => c.qty > 0).length;
    const pct = Math.round((own / list.length) * 100);
    const cells = list.map((c) => `<button class="cell ${c.qty > 0 ? 'own' : 'none'}" data-action="open-card" data-id="${c.id}" aria-label="${esc(cardLabel(c))}（${c.qty > 0 ? `持っている${c.qty >= 2 ? `・${c.qty}枚` : ''}` : '持っていない'}）を開く"><span class="cno">${esc(c.no || '?')}</span>${c.qty >= 2 ? `<span class="cq">×${c.qty}</span>` : ''}</button>`).join('');
    return `<section class="cgroup" data-group="${esc(g)}">
      ${showTitle ? `<div class="chead"><b>${esc(g || 'そのほか')}</b><span class="cprog">${own} / ${list.length}</span></div>
      <div class="cbar"><i style="width:${pct}%"></i></div>` : ''}
      <div class="cells">${cells}</div></section>`;
  }).join('');
  const own = cards.filter((c) => c.qty > 0).length;
  return `<div class="filters">${collSetSelect(false, set.id)}</div>
    <p class="muted">${esc(set.name)}：${own} / ${cards.length}</p>
    ${sections || '<div class="empty">まだカードがありません。</div>'}`;
}

const missingList = () => {
  const marks = state.coll.oshiId ? new Set(state.oshi.list.find((x) => x.id === state.coll.oshiId)?.cards || []) : null;
  return sortCards(state.cards.filter((c) => c.qty <= 0 && (!state.coll.setId || c.setId === state.coll.setId) && (!marks || marks.has(c.id))));
};
function missingFiltered() {
  const k = state.coll;
  return missingList().filter((c) => (!k.group || groupNameOf(c) === k.group) && (!k.rarity || c.rarity === k.rarity));
}
const missingLine = (c) => [c.no, c.name].filter(Boolean).join(' ') + (c.rarity ? `（${c.rarity}）` : '');

function collMissingHtml() {
  const k = state.coll;
  if (k.oshiId && !state.oshi.list.some((x) => x.id === k.oshiId)) k.oshiId = '';
  const oshiF = state.oshi.list.find((x) => x.id === k.oshiId);
  const base = missingList();
  const groups = groupNames(base);
  const rars = [...new Set(base.map((c) => c.rarity).filter(Boolean))];
  if (k.group && !groups.includes(k.group)) k.group = '';
  if (k.rarity && !rars.includes(k.rarity)) k.rarity = '';
  const list = missingFiltered();
  return `${oshiF ? `<p><button class="chipbtn" id="oshi-filter" data-action="oshi-filter-off" aria-pressed="true">${ic('heart')} ${esc(oshiF.name)}のカードだけ（✕ はずす）</button></p>` : ''}
    <div class="filters">
      ${collSetSelect(true, k.setId)}
      ${groups.length ? `<select data-coll-filter="group" aria-label="グループ">${option('', '全グループ', k.group)}${groups.map((g) => option(g, g, k.group)).join('')}</select>` : ''}
      ${rars.length ? `<select data-coll-filter="rarity" aria-label="レアリティ">${option('', '全レアリティ', k.rarity)}${rars.map((r) => option(r, r, k.rarity)).join('')}</select>` : ''}
    </div>
    <h2 id="missing-count">足りないカード：${list.length}枚</h2>
    ${list.length ? `<div class="list">${list.map((c) => `<div class="item mrow">
        <button class="mbtn" data-action="open-card" data-id="${c.id}">
          <div class="t">${esc(c.no || '（番号なし）')}${c.name ? ` ${esc(c.name)}` : ''}${c.rarity ? ` <span class="badge">${esc(c.rarity)}</span>` : ''}</div>
          <div class="s">${esc(setName(c.setId))}${groupNameOf(c) ? ` · ${esc(groupNameOf(c))}` : ''}</div>
        </button></div>`).join('')}</div>
      <p><button class="btn block" data-action="copy-missing">📋 文字でコピー</button></p>` : `
      <div class="empty"><span class="big">${ic('party')}</span>足りないカードはありません。</div>`}`;
}

function viewCollection() {
  const k = state.coll;
  const body = { all: collAllHtml, missing: collMissingHtml, wish: viewWish, dupes: viewDupes }[k.view]();
  return `${tabHead('集まり具合', 'どこまで集まったか、あと何が足りないかを見る画面です。')}${collSummaryHtml()}
    <div class="bfilter collseg" role="group" aria-label="見かた">${COLL_VIEWS.map(([v, l]) =>
      `<button class="chipbtn" data-coll="${v}" aria-pressed="${k.view === v}">${l}</button>`).join('')}</div>
    <div id="coll-body">${body}</div>`;
}

function keepSettingsHtml() {
  const p = keep.persisted;
  const mb = keep.usage == null ? '' : `<li id="keep-usage">使っている容量：約${Math.max(0.1, Math.round(keep.usage / 1048576 * 10) / 10)}MB</li>`;
  const a2 = isStandalone() ? '' : showA2hs() ? a2hsHtml()
    : '<p><button class="btn small" data-action="a2hs-on">ホーム画面に追加の案内を出す</button></p>';
  return `
    <h2>データの守り</h2>
    <div class="notice" id="keep-info">
      <ul class="rights-list">
        <li id="keep-persisted">データの守り：${p === true ? '守られています' : p === false ? '守られていません' : 'わかりません'}</li>
        <li id="keep-backup">最後のバックアップ：${backupLabel()}</li>
        ${mb}
      </ul>
      ${p === false ? '<p class="small">ブラウザの都合で、しばらく使わないと消えることがあります。バックアップを保存しておくと安心です。</p>' : ''}
    </div>
    ${a2}`;
}

/* ---------- 推しの登録（設定画面） ---------- */
let oshiDraft = { id: '', color: '', image: '' };

async function saveOshiState(next, newAssets = []) {
  state.oshi = await Store.saveOshi(next, newAssets);
  syncAssets(await Store.loadAssets());
  applyOshi();
}

function oshiSettingsHtml() {
  const o = state.oshi;
  const rows = o.list.map((x) => `<div class="oshi-row">
      <label><input type="radio" name="oshi-sel" value="${esc(x.id)}" data-action="oshi-select" ${o.selected === x.id ? 'checked' : ''}>
        ${oshiAvatar(x)}<span class="oshi-nm">${esc(x.name)}</span></label>
      <button class="btn small" data-action="oshi-edit" data-id="${esc(x.id)}" aria-label="${esc(x.name)}を編集">編集</button></div>`).join('');
  return `
    <h2>💗 推し</h2>
    <div class="notice" id="oshi-box">
      <p class="muted small">推しの名前と色で、アプリの見た目が変わります（3人まで）。<br>推しの画像は、この端末の中だけで使われ、共有されません。</p>
      <div class="oshi-list" role="radiogroup" aria-label="いま表示する推し">
        <div class="oshi-row"><label><input type="radio" name="oshi-sel" value="" data-action="oshi-select" ${o.selected ? '' : 'checked'}>
          <span class="oshi-nm">推しを使わない（ふつうの色）</span></label></div>
        ${rows}
      </div>
      ${o.list.length < Store.LIMITS.oshiCount ? '<button class="btn block" data-action="oshi-new">＋ 推しを登録する</button>'
        : '<p class="muted small">推しは3人まで登録できます。</p>'}
    </div>`;
}

function oshiForm(o) {
  releasePending();
  oshiDraft = { id: o?.id || '', color: o?.color || Store.OSHI_COLORS[0], image: o?.image || '' };
  openModal(`
    <h3>${o ? '推しを編集' : '推しを登録'}</h3>
    <form class="form" data-form="oshi">
      <div class="preview" id="oshi-preview"></div>
      <label>推しの名前（20字まで）<input name="name" required maxlength="20" value="${esc(o?.name || '')}" placeholder="例：ほしぞらさん"></label>
      <div class="field"><span>推しの色</span>
        <div class="swatches" id="oshi-colors">${Store.OSHI_COLORS.map((c, i) => swatchHtml('oshi-color', c, `色${i + 1}`, `background:${c}`).replace('data-action="pick-oshi-color"', 'data-action="oshi-color"')).join('')}</div>
        <label class="check">自由に選ぶ <input type="color" name="color" value="${esc(oshiDraft.color)}" aria-label="自由に色を選ぶ"></label>
      </div>
      <div class="field"><span>推しの画像（なくてもOK。正方形に切り抜きます）</span>
        <div class="stack"><label class="btn filebtn">${ic('image')} 画像を選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-action="oshi-image" class="vh"></label>
        <button type="button" class="btn small" data-action="oshi-image-clear">画像をはずす</button></div>
        <p class="muted">推しの画像は、この端末の中だけで使われ、共有されません。</p>
      </div>
      <div class="actions">
        ${o ? '<button type="button" class="btn danger" data-action="oshi-delete">削除</button>' : ''}
        <div class="right"><button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary" type="submit">保存</button></div>
      </div>
    </form>`);
  refreshOshiForm();
}

function refreshOshiForm() {
  const d = oshiDraft;
  const name = $('#modal input[name=name]')?.value.trim() || '';
  const url = d.image ? assetUrl(d.image) : '';
  const prev = $('#oshi-preview');
  if (prev) prev.innerHTML = `${oshiAvatar({ name: name || '推', color: d.color, image: url ? d.image : '' })}<div class="nm">${esc(name || 'なまえ')}推し</div>`;
  document.querySelectorAll('#oshi-colors .sw').forEach((b) => { const v = b.dataset.v === d.color; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  const ci = $('#modal input[name=color]');
  if (ci && ci.value !== d.color) ci.value = d.color;
}

/* ---------- カードのまとまりの呼び方（設定画面） ---------- */
const TERM_KINDS = ['season', 'dan', 'series', 'pack'];
function termSettingsHtml() {
  const t = state.term;
  const radios = TERM_KINDS.map((k) => `<label class="check"><input type="radio" name="term-kind" value="${k}" data-action="term-select" ${t.kind === k ? 'checked' : ''}> ${esc(Store.TERM_WORDS[k])}</label>`).join('');
  return `
    <h2>カードのまとまりの呼び方</h2>
    <div class="notice" id="term-box">
      <p class="muted small">カードをまとめる単位を、自分に分かる言葉で呼べます。画面の言葉が入れかわります。</p>
      <div class="termlist" role="radiogroup" aria-label="カードのまとまりの呼び方">
        ${radios}
        <label class="check"><input type="radio" name="term-kind" value="custom" data-action="term-select" ${t.kind === 'custom' ? 'checked' : ''}> 自由に入力（${Store.LIMITS.termCustom}字まで）</label>
        <input name="term-custom" data-term-custom maxlength="${Store.LIMITS.termCustom}" autocomplete="off" aria-label="自由に入力する呼び方" placeholder="例：ステージ" value="${esc(t.custom)}">
      </div>
    </div>`;
}

// ホームには出さない「まとまりの一覧」。バインダーに入っていないものにも、ここから行ける
function setListHtml() {
  if (!state.sets.length) return '';
  const rows = state.sets.map((s) => {
    const p = setProgress(s);
    return `<div class="setline">
        <button class="name" data-action="open-set" data-id="${esc(s.id)}">${esc(s.name)} ›</button>
        <span class="count">${p.owned} / ${p.total || '?'}枚</span>
        <button class="linkbtn" data-action="edit-set" data-id="${esc(s.id)}" aria-label="${termH()}「${esc(s.name)}」を編集">編集</button>
      </div>`;
  }).join('');
  return `<h2 id="set-list-title">${termH()}の一覧</h2><div class="setlist" id="set-list">${rows}</div>`;
}

/* ---------- テーマ（Issue #76、docs/design.md 5.20） ---------- */
function themeSettingsHtml() {
  const th = state.theme, cur = currentOshi()?.color || th.color;
  const sw = Store.THEME_COLORS.map((t) => `<button type="button" class="sw${cur === t.color ? ' on' : ''}" data-action="theme-color" data-v="${t.color}" style="background:${t.color}" aria-label="${esc(t.name)}" aria-pressed="${cur === t.color}"></button>`).join('');
  const bars = Store.THEME_BARS.map((b) => `<button type="button" class="chipbtn" data-action="theme-bar" data-v="${b}" aria-pressed="${th.bar === b}">${esc(BAR_NAMES[b])}</button>`).join('');
  return `<h2>テーマ</h2>
    <div class="notice" id="theme-box">
      <div class="field"><span>テーマカラー</span><div class="swatches" id="theme-colors" role="group" aria-label="テーマカラー">${sw}</div>
        ${currentOshi() ? '<p class="muted small">推しを表示しているので、推しの色も同じ色に変わります。</p>' : ''}</div>
      <div class="field"><span>上のバーの見た目</span><div class="themebars" id="theme-bars" role="group" aria-label="上のバーの見た目">${bars}</div></div>
      <label class="check themefx"><input type="checkbox" id="theme-fx" data-action="theme-fx" ${th.fx ? 'checked' : ''}> カードを追加したときの演出（きらめき・コンプリートの紙ふぶき）</label>
      <p class="muted small">端末の設定で「視覚効果を減らす」がオンのときは、この設定にかかわらず演出は出ません。</p>
    </div>`;
}

async function saveThemeState(part) {
  state.theme = { ...state.theme, ...part };
  applyOshi();
  render();
  state.theme = await Store.saveTheme(state.theme);
}

/* ---------- 追加・コンプリートの演出（Issue #76）：自作の CSS と canvas。reduced-motion・設定オフのときは出さない ---------- */
const fxPending = { add: null, addMany: null, done: false };
const fxOn = () => state.theme.fx && !reducedMotion();
const doneShelves = () => new Set(state.folders.filter((f) => f.goal && goalStats(f).done).map((f) => f.id));
function afterRender() {
  if (fxPending.add) {
    const id = fxPending.add; fxPending.add = null;
    const f = shelfOf(cardById(id) || {});
    const el = document.querySelector(`#view [data-id="${CSS.escape(id)}"]`) || (f && document.querySelector(`#view .etile[data-id="${CSS.escape(f.id)}"]`));
    if (el) { el.classList.add('fx-add'); setTimeout(() => el.classList.remove('fx-add'), 1200); }
  }
  if (fxPending.addMany) {
    const ids = fxPending.addMany; fxPending.addMany = null;
    const els = [...ids].map((id) => document.querySelector(`#view [data-id="${CSS.escape(id)}"]`)).filter(Boolean);
    els.forEach((el) => { el.classList.add('fx-add'); setTimeout(() => el.classList.remove('fx-add'), 1200); });
  }
  if (fxPending.done) { fxPending.done = false; confetti(); }
}
function confetti() {
  if ($('#confetti')) return;
  const cv = document.createElement('canvas');
  cv.id = 'confetti'; cv.setAttribute('aria-hidden', 'true');
  const W = cv.width = window.innerWidth, H = cv.height = window.innerHeight;
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  const base = currentOshi()?.color || state.theme.color;
  const cols = [base, mixColor(base, '#ffffff', 0.5), mixColor(base, '#000000', 0.25), '#ffd36e', '#ffffff', '#8ad4ff'];
  const ps = Array.from({ length: 70 }, (_, i) => ({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 2, r: Math.random() * 6, w: 6 + Math.random() * 6, c: cols[i % cols.length] }));
  const t0 = performance.now();
  (function frame(now) {
    const t = now - t0;
    if (t > 1500) { cv.remove(); return; }
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = Math.min(1, (1500 - t) / 400);
    for (const p of ps) {
      p.vy += 0.25; p.x += p.vx; p.y += p.vy; p.r += 0.2;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); ctx.restore();
    }
    requestAnimationFrame(frame);
  })(t0);
}

function modeSettingsHtml() {
  return `<h2>画面のモード</h2>
    <div class="notice" id="mode-box">
      <label class="check emode dmode"><input type="checkbox" data-action="mode-toggle" checked> くわしいモード</label>
      <p class="small">オフにすると、棚とカードだけの、かんたんモードになります。カードのデータは変わりません。</p>
    </div>`;
}

function viewSettings() {
  return modeSettingsHtml() + requestSettingsHtml() + themeSettingsHtml() + lookSettingsHtml() + termSettingsHtml() + setListHtml() + oshiSettingsHtml() + keepSettingsHtml() + `
    <h2>データの管理</h2>
    <div class="stack">
      <button class="btn block" data-action="export">⬇️ バックアップを保存（JSON）</button>
      <label class="btn block filebtn">⬆️ バックアップから復元
        <input type="file" accept="application/json,.json" data-action="import" class="vh">
      </label>
      <label class="btn block filebtn">📥 ${termH()}の共有ファイルを読み込む
        <input type="file" accept="application/json,.json" data-action="import-share" class="vh">
      </label>
      <p class="muted small">友だちの共有ファイルは、新しい${termH()}として追加されます（持っているカードの記録は空です）。</p>
      <button class="btn block danger" data-action="wipe">🗑 すべてのデータを削除</button>
    </div>
    <h2>このアプリについて</h2>
    <div class="notice">
      カードクローゼットは、手持ちのカードを記録・整理するための個人用アプリです。機種変更の前には、バックアップを保存してください。
      <div id="app-version" style="font-size:12px;opacity:.7;margin-top:8px">バージョン ${APP_VERSION}</div>
    </div>
    <h2>権利について</h2>
    <div class="notice" id="rights">
      <ul class="rights-list">
        <li>このアプリは、個人がつくった<b>非公式</b>の整理ツールです。どの作品や会社とも、関係はありません。</li>
        <li>データも写真も、この端末の中だけに入っています。この端末の外には送られません。「要望を送る」で自分が書いた文章だけは、GitHub に送ると公開されます。</li>
        <li>写真の文字の読み取りは、この端末の中だけで行います。</li>
        <li>このアプリは、ネットから画像や情報を取ってきません。参考のページは、新しいタブで開くだけです。</li>
        <li>入れた内容は、使う人の責任です。自分ひとりで楽しむ範囲で使ってください。</li>
        <li>他のサイトのカードリストを、そのまま人に配らないでください。共有ファイルには、自分でつくったリストだけを入れてください。</li>
        <li>みほん画像は、自分で保存した画像を、この端末の中だけで使います。</li>
        <li>自分で撮った写真は、共有ファイルには入りません。でも、バックアップのファイルには入ります。バックアップは、人に渡さないでください。</li>
      </ul>
    </div>
  `;
}

/* ---------- forms ---------- */
/* ---------- 番号ルール（弾作成画面） ---------- */
let ruleDraft = { rules: [], added: new Set() }; // added = この画面で足したルールの id（カードを作る対象）
const SEPS = [['', 'なし'], ['-', '「-」'], [' ', '空白']];

// 入力欄の値からルールを作る。作れないときは理由を返す。上限の数字は Store.LIMITS のものを使う
function readRuleInput() {
  const L = Store.LIMITS;
  const v = (k) => $(`#modal [data-rule=${k}]`).value;
  const raw = { prefix: v('prefix').trim(), sep: v('sep'), digits: parseInt(v('digits'), 10), from: parseInt(v('from'), 10), to: parseInt(v('to'), 10), label: v('label').trim() };
  if (raw.prefix.length > L.rulePrefix) return { error: `頭の文字は${L.rulePrefix}字までです。` };
  if (raw.label.length > L.ruleLabel) return { error: `グループ名は${L.ruleLabel}字までです。` };
  if (!(raw.digits >= 1 && raw.digits <= L.ruleDigits)) return { error: `桁数は1〜${L.ruleDigits}にしてください。` };
  if (!Number.isInteger(raw.from) || !Number.isInteger(raw.to)) return { error: 'はじめとおわりの数字を入れてください。' };
  if (raw.from < 1 || raw.to > L.ruleNoMax) return { error: `数字は1〜${L.ruleNoMax}にしてください。` };
  if (raw.to < raw.from) return { error: 'おわりは、はじめより大きくしてください。' };
  const count = raw.to - raw.from + 1;
  if (count > L.ruleCount) return { error: `1つのルールは${L.ruleCount}枚までです（いまは${count}枚）。` };
  if (String(raw.to).length > raw.digits) return { error: `${raw.digits}桁に入りきらない数字があります。桁数をふやしてください。` };
  const rule = Store.normRule({ ...raw, id: 'r' + uid() }, 0);
  if (Store.ruleNo(rule, rule.to).length > L.no) return { error: `番号が${L.no}字より長くなります。頭の文字か桁数を短くしてください。` };
  // 同じ頭の文字・区切りで数字の範囲が重なるものは、桁数が違っても重なりとみなす
  const hit = ruleDraft.rules.find((r) => r.prefix === rule.prefix && r.sep === rule.sep && r.from <= rule.to && rule.from <= r.to);
  if (hit) return { error: `「${ruleName(hit)}」のルールと番号が重なります。` };
  return { rule };
}

function rulePreviewText(r) {
  const n = r.to - r.from + 1;
  const no = (i) => Store.ruleNo(r, i);
  const body = n <= 3 ? Array.from({ length: n }, (_, i) => no(r.from + i)).join('、') : `${no(r.from)}、${no(r.from + 1)}、… ${no(r.to)}`;
  return `${body}（${n}枚）`;
}

function ruleListHtml() {
  if (!ruleDraft.rules.length) return '<p class="muted small">まだルールがありません。</p>';
  return `<ul class="rules">${ruleDraft.rules.map((r) => `
    <li><div><b>${esc(ruleName(r))}</b><div class="muted small">${esc(rulePreviewText(r))}</div></div>
      <button type="button" class="btn small" data-action="delete-rule" data-id="${esc(r.id)}" aria-label="ルール「${esc(ruleName(r))}」を削除">削除</button></li>`).join('')}</ul>`;
}

// 入力中のプレビューと、追加できない理由を出す
function refreshRuleBox() {
  const box = $('#rule-preview');
  if (!box) return;
  const empty = ['from', 'to'].every((k) => !$(`#modal [data-rule=${k}]`).value);
  const res = readRuleInput();
  box.classList.toggle('bad', !!res.error && !empty);
  box.textContent = empty ? '' : res.error || `できる番号：${rulePreviewText(res.rule)}`;
  $('#rule-add').disabled = !!res.error;
}

function addRule() {
  const res = readRuleInput();
  if (res.error) return;
  ruleDraft.rules.push(res.rule);
  ruleDraft.added.add(res.rule.id);
  $('#rule-list').innerHTML = ruleListHtml();
  for (const k of ['from', 'to', 'label']) $(`#modal [data-rule=${k}]`).value = '';
  refreshRuleBox();
  $('#modal [data-rule=from]').focus();
}

function ruleBoxHtml() {
  const L = Store.LIMITS;
  return `
    <div class="field rulebox"><span>番号のルール（あとから足せます）</span>
      <div id="rule-list">${ruleListHtml()}</div>
      <div class="two"><label>頭の文字<input data-rule="prefix" maxlength="${L.rulePrefix}" placeholder="例：QX"></label>
        <label>区切り<select data-rule="sep">${SEPS.map(([v, l]) => `<option value="${esc(v)}" ${v === '-' ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="two"><label>桁数<select data-rule="digits">${Array.from({ length: L.ruleDigits }, (_, i) => `<option ${i === 2 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        <label>グループ名（任意）<input data-rule="label" maxlength="${L.ruleLabel}" placeholder="例：ふつうの番号"></label></div>
      <div class="two"><label>はじめ<input data-rule="from" type="number" inputmode="numeric" min="1" max="${L.ruleNoMax}" placeholder="1"></label>
        <label>おわり<input data-rule="to" type="number" inputmode="numeric" min="1" max="${L.ruleNoMax}" placeholder="30"></label></div>
      <p id="rule-preview" class="rule-preview" aria-live="polite"></p>
      <button type="button" class="btn" id="rule-add" data-action="add-rule" disabled>＋ このルールを追加</button>
      <p class="muted small">1つのルールは${L.ruleCount}枚までです。保存すると、名前が空のカードがまとめてできます。すでにある番号は、そのまま残ります。</p>
    </div>`;
}

function setForm(set) {
  const s = set || { id: '', name: '', total: '' };
  ruleDraft = { rules: (set?.rules || []).map((r) => ({ ...r })), added: new Set() };
  openModal(`
    <h3>${termH()}を${set ? '編集' : '追加'}</h3>
    <form class="form" data-form="set" data-id="${s.id}">
      <label>${termH()}の名前<input name="name" required maxlength="40" value="${esc(s.name)}" placeholder="例：2026 第1回"></label>
      <label>この${termH()}のカードの全体枚数<input name="total" type="number" min="0" max="999" inputmode="numeric" value="${esc(s.total)}" placeholder="例：60"></label>
      ${ruleBoxHtml()}
      <div class="actions">
        ${set ? '<button type="button" class="btn danger" data-action="delete-set">削除</button>' : ''}
        ${set ? `<button type="button" class="btn" data-action="export-share" data-id="${esc(s.id)}">📤 共有ファイルを書き出す</button>` : ''}
        <div class="right">
          <button type="button" class="btn" data-action="close">キャンセル</button>
          <button class="btn primary">保存</button>
        </div>
      </div>
    </form>
  `);
  $('#modal input[name=name]').focus();
}

/* ---------- リストの貼り付け・CSV の取り込み（docs/design.md 5.6）※補助 ---------- */
const IMPORT_NOTICE = '取り込むのは番号や名前などの情報だけにしてください。他のサイトのリストを使うときは、そのサイトの利用規約を確認し、個人で使う範囲にとどめてください。';
const IMPORT_SEPS = ',\t、，';
const HEAD_RE = { no: /^(no\.?|number|#|番号|ナンバー)$/i, name: /^(name|名前|名称|なまえ|カード名)$/i, rarity: /^(rarity|レアリティ|レア|レア度)$/i };
let importDraft = { rows: [], long: 0, bad: 0, merged: 0 };

// 1行を項目に分ける。カンマ・タブ・読点があればそれで分け（"…" で囲めば中の区切りは文字）、なければ空白で分ける
function splitFields(line) {
  if (![...IMPORT_SEPS].some((ch) => line.includes(ch))) {
    const t = line.trim().split(/[\s　]+/);
    // 空白区切りは、4つ以上なら2つめ以降を名前としてまとめる（名前に空白があってもよい）
    return t.length > 3 ? [t[0], t.slice(1).join(' '), ''] : t;
  }
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"' && !cur.trim()) { q = true; cur = ''; }
    else if (IMPORT_SEPS.includes(ch)) { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

// 貼り付けた文字を「番号・名前・レアリティ」の行にする。長すぎる行は除外して数える（P4）
function parseList(text) {
  const L = Store.LIMITS;
  const lines = String(text ?? '').slice(0, L.importChars).split(/\r?\n/).filter((l) => l.trim());
  const res = { rows: [], long: 0, bad: 0, merged: 0 };
  let cols = { no: 0, name: 1, rarity: 2 };
  const byNo = new Map();
  lines.forEach((line, i) => {
    const f = splitFields(line);
    if (i === 0) { // 見出しの行（番号・名前・レアリティ など）があれば、列の順番を読みとる
      const m = {};
      f.forEach((x, k) => { for (const key of Object.keys(HEAD_RE)) if (HEAD_RE[key].test(x) && !(key in m)) m[key] = k; });
      if ('no' in m && Object.keys(m).length >= 2) { cols = { no: m.no, name: m.name ?? -1, rarity: m.rarity ?? -1 }; return; }
    }
    if (byNo.size + res.long + res.bad >= L.importRows) { res.bad++; return; }
    const get = (k) => (k >= 0 ? (f[k] || '').trim() : '');
    const row = { no: get(cols.no), name: get(cols.name), rarity: get(cols.rarity) };
    if (row.name.length > L.name) { res.long++; return; }
    if (!row.no || row.no.length > L.no || row.rarity.length > L.rarity) { res.bad++; return; }
    if (byNo.has(row.no)) res.merged++;
    byNo.set(row.no, row); // 同じ番号が2回あれば、あとの行を使う
  });
  res.rows = [...byNo.values()];
  return res;
}

const importTarget = () => $('#modal [data-import=target]').value; // '' = 新しいまとまり

// setId があれば、その棚のカードの一覧に取りこむ（かんたんモードの「カードの一覧を取りこむ」から）
function importDialog(setId = '') {
  importDraft = { rows: [], long: 0, bad: 0, merged: 0 };
  openModal(`
    <h3>リストから取り込む</h3>
    <form class="form" data-form="import">
      <div class="notice" id="import-notice">${esc(IMPORT_NOTICE)}</div>
      <p class="small" id="import-own"><b>自分で用意した一覧だけを使ってください。</b>この端末の中だけで使い、外には送りません。</p>
      <label>取り込み先
        <select data-import="target">${option('', `新しい${termWord()}を作る`, setId)}${state.sets.map((s) => option(s.id, s.name, setId)).join('')}</select>
      </label>
      <label id="import-newname">新しい${termH()}の名前<input data-import="name" maxlength="${Store.LIMITS.name}" placeholder="例：ためしのリスト"></label>
      <label>リストを貼り付け（1行に1枚：番号、名前、レアリティ）
        <textarea data-import="text" rows="6" placeholder="例：&#10;QX-001, ためしカード, R&#10;QX-002, もうひとつ, N"></textarea>
      </label>
      <label class="btn filebtn">📄 CSVファイルを選ぶ
        <input type="file" accept=".csv,.txt,text/csv,text/plain" data-action="import-csv" class="vh">
      </label>
      <label>出典メモ（任意。この端末だけに保存し、共有ファイルには入れません）
        <input data-import="source" maxlength="${Store.LIMITS.source}" placeholder="例：自分で作ったリスト">
      </label>
      <div id="import-preview" class="import-preview" aria-live="polite"></div>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="close">キャンセル</button>
        <button class="btn primary" id="import-go" disabled>取り込む</button>
      </div></div>
    </form>`);
  refreshImport();
}

const PREVIEW_MAX = 50;
function refreshImport() {
  const box = $('#import-preview');
  if (!box) return;
  const text = $('#modal [data-import=text]').value;
  const target = importTarget();
  $('#import-newname').hidden = !!target;
  importDraft = parseList(text);
  const d = importDraft;
  const have = new Map(state.cards.filter((c) => c.setId === target).map((c) => [c.no, c]));
  const upd = target ? d.rows.filter((r) => have.has(r.no)).length : 0;
  const nameOk = target || $('#modal [data-import=name]').value.trim();
  $('#import-go').disabled = !d.rows.length || !nameOk;
  if (!text.trim()) { box.innerHTML = ''; return; }
  const ex = d.long + d.bad;
  const rows = d.rows.slice(0, PREVIEW_MAX).map((r) => `
    <tr><td>${esc(r.no)}</td><td>${esc(r.name)}</td><td>${esc(r.rarity)}</td><td>${have.has(r.no) ? '更新' : '新規'}</td></tr>`).join('');
  box.innerHTML = `
    <p><b id="import-count">取り込める行：${d.rows.length}行</b>${target ? `（新規 ${d.rows.length - upd}、更新 ${upd}）` : ''}</p>
    <p id="import-excluded" class="${ex ? 'bad' : ''}">除外した行：${ex}行${ex ? `（名前が${Store.LIMITS.name}字をこえる行 ${d.long}、番号がない・長すぎる行など ${d.bad}）` : ''}</p>
    ${d.merged ? `<p class="muted small">同じ番号の行は、あとの行を使います（${d.merged}行）。</p>` : ''}
    ${d.rows.length ? `<div class="tablewrap"><table class="itable"><thead><tr><th>番号</th><th>名前</th><th>レア</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
    ${d.rows.length > PREVIEW_MAX ? `<p class="muted small">ほか ${d.rows.length - PREVIEW_MAX}行</p>` : ''}
    ${target ? '<p class="muted small">同じ番号のカードは、名前とレアリティだけ更新します。持っている枚数・写真・メモは変わりません。</p>' : ''}`;
}

async function runImport() {
  const d = importDraft;
  if (!d.rows.length) return;
  const targetId = importTarget();
  const source = $('#modal [data-import=source]').value.trim();
  let set;
  if (targetId) set = { ...setById(targetId) };
  else {
    const name = $('#modal [data-import=name]').value.trim();
    if (!name) return;
    set = { id: uid(), name, total: 0, createdAt: Date.now(), rules: [] };
  }
  const now = Date.now();
  const have = new Map(state.cards.filter((c) => c.setId === set.id).map((c) => [c.no, c]));
  const views = [];
  let added = 0, updated = 0;
  d.rows.forEach((r, i) => {
    const old = have.get(r.no);
    if (old) { // 同じ番号：名前とレアリティだけ。所持データ・写真・メモはそのまま
      views.push({ ...old, name: r.name || old.name, rarity: r.rarity || old.rarity, updatedAt: now });
      updated++;
    } else {
      views.push({ id: uid() + i, setId: set.id, no: r.no, name: r.name, rarity: r.rarity, brand: '', category: '', qty: 0, wish: false, trade: false, memo: '', photo: null, createdAt: now, updatedAt: now });
      added++;
    }
  });
  set.total = Math.max(set.total || 0, have.size + added);
  if (source) set.source = source;
  const res = await Store.saveSetWithCards(set, views);
  const i = state.sets.findIndex((s) => s.id === res.set.id);
  if (i >= 0) state.sets[i] = res.set; else state.sets.push(res.set);
  for (const c of res.cards) {
    const k = state.cards.findIndex((x) => x.id === c.id);
    if (k >= 0) state.cards[k] = c; else state.cards.push(c);
  }
  await ensureBinders();
  closeModal();
  toast(`${added}枚を追加、${updated}枚を更新しました`);
  render();
}

let folderDraft;
function useStamp() { folderDraft.icon = { type: 'stamp', value: '', ...folderDraft.stamp }; refreshFolderPreview(); }
function usePattern() { folderDraft.cover = { type: 'pattern', ...folderDraft.pattern }; refreshFolderPreview(); }

// 自分の画像を端末の中で加工する（P2：外には出さない）。アイコンは正方形に切り抜き、表紙は縮小
function makeImageBlob(file, kind, maxSide) {
  return new Promise((resolve, reject) => {
    // カードの写真は JPEG に作り直して保存するので、元の種類は SVG 以外の画像なら受け付ける（HEIC など）。バインダーの画像は従来どおり
    const okType = kind === 'photo' ? /^image\//.test(file.type) && file.type !== 'image/svg+xml' : Store.ASSET_MIME.includes(file.type);
    if (!okType) { reject(new Error(kind === 'photo' ? '写真（画像のファイル）を選んでください' : 'png・jpeg・webp・gif の画像を選んでください')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const cv = document.createElement('canvas');
      const ctx = cv.getContext('2d');
      if (kind === 'icon') {
        const side = Math.min(img.width, img.height);
        cv.width = cv.height = Math.min(160, side);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, cv.width, cv.height);
      } else {
        const sc = Math.min(1, (maxSide || (kind === 'photo' ? 520 : 720)) / Math.max(img.width, img.height));
        cv.width = Math.max(1, Math.round(img.width * sc));
        cv.height = Math.max(1, Math.round(img.height * sc));
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.drawImage(img, 0, 0, cv.width, cv.height);
      }
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(kind === 'photo' ? 'この写真は読み込めませんでした。ほかの写真を選んでみてください' : '画像を読み込めませんでした')); };
    img.src = url;
  });
}

async function pickOwnImage(file, kind) {
  try {
    const look = await cutNew(kind, file); // 位置と大きさを決める（js/crop.js）
    if (!look) return;
    folderDraft[kind] = look;
    refreshFolderPreview();
  } catch (err) { toast(err.message); }
}
// 選んである画像の位置・大きさを直す
async function adjustOwnImage(kind) {
  try {
    const look = await cutAgain(kind, folderDraft[kind]);
    if (!look) return;
    folderDraft[kind] = look;
    refreshFolderPreview();
  } catch (err) { toast(err.message); }
}

function swatchHtml(kind, value, label, style, text = '') {
  return `<button type="button" class="sw" data-action="pick-${kind}" data-v="${esc(value)}" style="${style}" aria-label="${esc(label)}" aria-pressed="false">${text}</button>`;
}

function folderForm(folder) {
  const f = folder || { id: '', name: '', icon: { type: 'none', value: '' }, cover: { type: 'color', value: Store.FOLDER_COLORS[0] }, pocketsPerPage: 9, catalogIds: [] };
  releasePending();
  folderDraft = {
    icon: { ...f.icon }, cover: { ...f.cover },
    stamp: f.icon.type === 'stamp' ? { shape: f.icon.shape, color: f.icon.color, text: f.icon.text } : { shape: 'circle', color: Store.STAMP_COLORS[0], text: '' },
    pattern: f.cover.type === 'pattern' ? { pattern: f.cover.pattern, value: f.cover.value } : { pattern: 'dots', value: Store.FOLDER_COLORS[0] },
  };
  const mySets = f.catalogIds.map(setById).filter(Boolean);
  const editSets = folder ? mySets.map((s) => `<button type="button" class="btn block" data-action="edit-set" data-id="${esc(s.id)}">${mySets.length > 1 ? `「${esc(s.name)}」` : termH()}の枚数・番号を編集 ›</button>`).join('') : '';
  openModal(`
    <h3>${folder ? 'バインダーを編集' : 'バインダーを作る'}</h3>
    ${editSets ? `<div class="stack" id="folder-sets">${editSets}<p class="muted small">全体枚数や番号のルールは、こちらから変えられます。</p></div>` : ''}
    <form class="form" data-form="folder" data-id="${f.id}">
      <div class="preview" id="folder-preview"></div>
      <label>バインダーの名前<input name="name" required maxlength="40" value="${esc(f.name)}" placeholder="例：おきにいり"></label>
      <div class="field" id="folder-images">
        <label class="btn primary block filebtn">${ic('image')} 表紙の画像を選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-action="cover-image" class="vh"></label>
        <button type="button" class="btn block" data-action="cover-adjust" id="cover-adjust" hidden>表紙の位置・大きさ・角度を直す</button>
        <label class="btn primary block filebtn">${ic('image')} アイコンの画像を選ぶ<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-action="icon-image" class="vh"></label>
        <button type="button" class="btn block" data-action="icon-adjust" id="icon-adjust" hidden>アイコンの位置・大きさ・角度を直す</button>
        <p class="muted">この端末の中だけで使われ、共有されません。</p>
      </div>
      <div class="field"><span>1ページのポケット数</span>
        <div class="pockets">${Store.FOLDER_POCKETS.map((n) => `<label class="chip"><input type="radio" name="pockets" value="${n}" ${n === f.pocketsPerPage ? 'checked' : ''}> ${n}</label>`).join('')}</div>
      </div>
      <details class="field more" id="folder-look-more"><summary>さらに細かく</summary>
      <div class="field"><span>アイコンのマーク</span>
        <div class="swatches" id="icon-pane">${swatchHtml('none', '', 'マークなし', '', 'なし')}${Store.FOLDER_EMOJIS.map((e) => swatchHtml('emoji', e, e, '', e)).join('')}</div>
      </div>
      <div class="field"><span>スタンプを作る（形・色・文字）</span>
        <div class="swatches" id="shape-pane">${Store.STAMP_SHAPES.map((sh) => swatchHtml('shape', sh, 'スタンプの形：' + SHAPE_NAMES[sh], '', stampHtml({ shape: sh, color: '#8a7b86', text: '' }))).join('')}</div>
        <div class="swatches" id="stampcolor-pane">${Store.STAMP_COLORS.map((c, i) => swatchHtml('stampcolor', c, 'スタンプの色：' + STAMP_COLOR_NAMES[i], `background:${c}`)).join('')}</div>
        <input name="stamptext" maxlength="2" autocomplete="off" placeholder="中の文字（1〜2字）" value="${esc(folderDraft.stamp.text)}" aria-label="スタンプの中の文字">
      </div>
      <div class="field"><span>表紙の色</span>
        <div class="swatches" id="color-pane">${Store.FOLDER_COLORS.map((c, i) => swatchHtml('color', c, '単色：' + COLOR_NAMES[i], `background:${c}`)).join('')}</div>
      </div>
      <div class="field"><span>表紙のグラデーション</span>
        <div class="swatches" id="grad-pane">${GRADS.map(([a, b], i) => swatchHtml('grad', String(i), 'グラデーション' + (i + 1), `background:linear-gradient(135deg,${a},${b})`)).join('')}</div>
      </div>
      <div class="field"><span>表紙の柄</span>
        <div class="swatches" id="pattern-pane">${Store.COVER_PATTERNS.map((pt) => swatchHtml('pattern', pt, '柄：' + PATTERN_NAMES[pt], coverStyle({ type: 'pattern', value: '#ffb3d1', pattern: pt }))).join('')}</div>
        <span>柄のベースの色</span>
        <div class="swatches" id="pbase-pane">${Store.FOLDER_COLORS.map((c, i) => swatchHtml('pbase', c, '柄のベースの色：' + COLOR_NAMES[i], `background:${c}`)).join('')}</div>
      </div>
      </details>
      <details class="field more" id="folder-more"><summary>くわしい設定（1つのバインダーに、いくつもの${termH()}を入れる）</summary>
        <span>入れる${termH()}（いくつでも）</span>
        ${state.sets.length ? `<div class="checks">${state.sets.map((s) => `<label class="check"><input type="checkbox" name="catalogIds" value="${esc(s.id)}" ${f.catalogIds.includes(s.id) ? 'checked' : ''}> ${esc(s.name)}</label>`).join('')}</div>`
          : `<p class="muted">まだ${termH()}がありません。</p>`}
      </details>
      <div class="actions">
        ${folder ? '<button type="button" class="btn danger" data-action="delete-folder">削除</button>' : ''}
        <div class="right">
          <button type="button" class="btn" data-action="close">キャンセル</button>
          <button class="btn primary">保存</button>
        </div>
      </div>
    </form>
  `);
  refreshFolderPreview();
  if (!folder) $('#modal input[name=name]').focus(); // 編集のときは、キーボードで画像のボタンが隠れないように、名前へ移さない
}

// 選んだ内容を、上のプレビューと選択マークにすぐ反映する
function refreshFolderPreview() {
  const d = folderDraft;
  const name = $('#modal input[name=name]')?.value.trim() || '';
  $('#folder-preview').innerHTML = coverHtml({ icon: d.icon, cover: d.cover }, null) + `<div class="nm">${esc(name || 'なまえ')}</div>`;
  $('#cover-adjust').hidden = d.cover.type !== 'image';
  $('#icon-adjust').hidden = d.icon.type !== 'image';
  const mark = (sel, on) => document.querySelectorAll(sel).forEach((b) => { const v = on(b); b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
  mark('#icon-pane .sw', (b) => (d.icon.type === 'emoji' && b.dataset.v === d.icon.value) || (d.icon.type === 'none' && b.dataset.action === 'pick-none'));
  mark('#shape-pane .sw', (b) => d.icon.type === 'stamp' && b.dataset.v === d.stamp.shape);
  mark('#stampcolor-pane .sw', (b) => d.icon.type === 'stamp' && b.dataset.v === d.stamp.color);
  mark('#pattern-pane .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.pattern);
  mark('#pbase-pane .sw', (b) => d.cover.type === 'pattern' && b.dataset.v === d.cover.value);
  mark('#color-pane .sw', (b) => d.cover.type === 'color' && b.dataset.v === d.cover.value);
  mark('#grad-pane .sw', (b) => d.cover.type === 'gradient' && b.dataset.v === d.cover.value);
}

// 番号を打つと、番号の頭の文字から決まるグループを見せる
function refreshGroupHint() {
  const hint = $('#group-hint');
  if (!hint) return;
  const g = groupNameOf({ setId: $('#modal select[name=setId]').value, no: $('#modal input[name=no]').value });
  hint.textContent = g ? `グループ：${g}` : '';
  refreshDupHint();
}

let pendingPhoto; // undefined = 変更なし, null = 削除, { id, blob, url } = 新しい写真（保存するまで assets には入れない）
function setPendingPhoto(v) {
  if (pendingPhoto?.url) URL.revokeObjectURL(pendingPhoto.url);
  pendingPhoto = v;
}

// opts.adding＝バインダーの「＋ カードを追加」から開いた（番号は自動。名前は空でもよい。カメラが一番上）
function cardForm(card, opts = {}) {
  const adding = !!opts.adding;
  const isNew = adding || !card; // 新しく登録する画面
  const defaultSet = state.filter.setId && state.filter.setId !== NO_SET ? state.filter.setId : (state.sets.at(-1)?.id || '');
  const c = card || { id: '', setId: defaultSet, no: '', name: '', rarity: '', brand: '', category: '', qty: 1, wish: false, memo: '', photo: null };
  setPendingPhoto(undefined);
  setTimeout(() => { refreshGroupHint(); refreshNameHint(); });
  const brands = [...new Set(state.cards.map((x) => x.brand).filter(Boolean))];
  const rarities = [...new Set([...RARITIES, ...state.cards.map((x) => x.rarity).filter(Boolean)])];
  openModal(`
    <h3>${adding ? 'カードを追加' : card ? 'カードを編集' : 'カードを登録'}</h3>
    <form class="form" data-form="card" data-id="${c.id}" ${adding ? 'data-adding="1"' : ''}>
      ${isNew ? `${photoButton('scan', '撮って登録', { id: 'scan-btn', big: true })}
      <p class="muted small">写真から番号と名前を読み取って入れます。${PICK_NOTE}</p>` : `<div class="photo">
        <div class="preview" id="preview" style="${photoUrl(c) ? `background-image:url(${esc(photoUrl(c))})` : ''}">${photoUrl(c) ? '' : ic('camera')}</div>
        <div class="stack">
          ${photoButton('photo-camera', photoUrl(c) ? '写真を変える' : '写真を撮る')}
          <button type="button" class="linkbtn" data-action="clear-photo">写真を外す</button>
        </div>
      </div>`}
      <label>カード名<input name="name" ${adding ? '' : 'required'} maxlength="40" value="${esc(c.name)}" placeholder="例：ピンクリボンブラウス"></label>
      <p class="muted small" id="name-hint" aria-live="polite"></p>
      <div class="two">
        <label>${termH()}
          <select name="setId">
            ${option('', '未分類', c.setId)}
            ${state.sets.map((s) => option(s.id, s.name, c.setId)).join('')}
          </select>
        </label>
        <label>カードNo.<input name="no" maxlength="${Store.LIMITS.no}" value="${esc(c.no)}" placeholder="例：01"></label>
      </div>
      <p class="muted small" id="group-hint" aria-live="polite"></p>
      <p class="notice small" id="no-dup" aria-live="polite" hidden></p>
      <div class="two">
        <label>レアリティ<input name="rarity" list="dl-rarity" maxlength="12" value="${esc(c.rarity)}" placeholder="例：PR"></label>
        <label>部位
          <select name="category">
            ${option('', '選択しない', c.category)}
            ${CATEGORIES.map((x) => option(x, x, c.category)).join('')}
          </select>
        </label>
      </div>
      <label>ブランド<input name="brand" list="dl-brand" maxlength="40" value="${esc(c.brand)}" placeholder="例：自由に入力"></label>
      <datalist id="dl-rarity">${rarities.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <datalist id="dl-brand">${brands.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <label>持っている枚数
        <div class="stepper">
          <button type="button" data-action="step" data-d="-1">−</button>
          <input name="qty" type="number" min="0" max="999" inputmode="numeric" value="${c.qty}">
          <button type="button" data-action="step" data-d="1">＋</button>
        </div>
      </label>
      <label class="check"><input type="checkbox" name="wish" ${c.wish ? 'checked' : ''}> 💖 欲しいものリストに入れる（持っていないとき表示）</label>
      <label>メモ<textarea name="memo" rows="2" maxlength="200" placeholder="交換の約束、入手した場所など">${esc(c.memo)}</textarea></label>
      <div class="actions">
        ${card && !adding ? '<button type="button" class="btn danger" data-action="delete-card">削除</button>' : ''}
        <div class="right">
          <button type="button" class="btn" data-action="close">キャンセル</button>
          <button class="btn primary">保存</button>
        </div>
      </div>
    </form>
  `);
}

// 名前が空のとき「あとで入れられます」を出す（バインダーから追加するときだけ。名前なしでも保存できる）
function refreshNameHint() {
  const h = $('#name-hint');
  const form = $('#modal form[data-form=card]');
  if (!h || !form) return;
  h.textContent = form.dataset.adding && !$('#modal input[name=name]').value.trim() ? '名前はあとで入れられます' : '';
}

// 番号が、同じ呼び名のほかのカードとかぶるときに知らせる（保存はできる）
function refreshDupHint() {
  const box = $('#no-dup');
  const form = $('#modal form[data-form=card]');
  if (!box || !form) return;
  const no = $('#modal input[name=no]').value.trim();
  const setId = $('#modal select[name=setId]').value;
  const other = no ? state.cards.find((x) => x.id !== form.dataset.id && x.setId === setId && x.no === no) : null;
  box.hidden = !other;
  box.textContent = other ? `この番号は、すでに${other.name ? `「${other.name}」の` : ''}カードで使われています。` : '';
}

/* ---------- actions ---------- */
// newPhoto＝新しく選んだ写真 {id, blob}。null（写真を外す）は card.photo = null で渡す
// hist（Issue #108）：枚数が変わるときの履歴。{ reason, memo, id }。省略すると、増えたときは自動の理由（写真つきなら「撮って追加」、ほかは「＋で追加」）で残す。
// false なら残さない（「元に戻す」）。減らすときは、減らすシートで選んだ理由（hist.reason）がなければ減らさない（理由なしに減らす道を作らない）
async function saveCard(card, newPhoto = null, newSample = null, hist = undefined) {
  const before = cardById(card.id)?.photo ?? null;
  const beforeSample = cardById(card.id)?.sample ?? null;
  const prevQty = cardById(card.id)?.qty || 0;
  const doneBefore = doneShelves();
  let entry = null;
  if (card.qty < prevQty && hist !== false) {
    if (Store.REASONS_DOWN.includes(hist?.reason)) entry = { id: hist.id || uid(), cardId: card.id, setId: card.setId, at: Date.now(), from: prevQty, to: card.qty, reason: hist.reason, memo: String(hist.memo || '').trim().slice(0, Store.LIMITS.historyMemo) };
    else card = { ...card, qty: prevQty };
  } else if (card.qty > prevQty && hist !== false) {
    entry = { id: hist?.id || uid(), cardId: card.id, setId: card.setId, at: Date.now(), from: prevQty, to: card.qty, reason: hist?.reason || (newPhoto ? '撮って追加' : '＋で追加'), memo: '' };
  }
  const saved = await Store.saveCard({ ...card, updatedAt: Date.now() }, newPhoto, newSample, entry);
  if (entry) state.history.unshift(entry);
  if (saved.photo !== before || saved.sample !== beforeSample) syncAssets(await Store.loadAssets()); // 写真・みほん画像が変わったときだけ、表示用 URL を作り直す
  const i = state.cards.findIndex((c) => c.id === saved.id);
  if (i >= 0) state.cards[i] = saved; else state.cards.push(saved);
  if (fxOn()) {
    if (saved.qty > prevQty) fxPending.add = saved.id;
    if ([...doneShelves()].some((id) => !doneBefore.has(id))) fxPending.done = true; // 進み具合が 100% になった瞬間だけ
  }
  return saved;
}

async function saveTermState(term) {
  state.term = await Store.saveTerm(term);
  render();
}

/* ---------- バインダーの中で「＋ カードを追加」（Issue #36、docs/design.md 5.11） ---------- */
// 次のカード番号。番号ルールがあれば、ルールの範囲でまだ持っていない（枚数0・なし）一番小さい番号（いっぱいなら最後のルールの続き）。
// ルールがなければ、今ある番号の数字の最大＋1（頭の文字と桁数は、その番号に合わせる。1つもなければ 001）
function nextCardNo(setId) {
  const set = setById(setId);
  const cards = state.cards.filter((c) => c.setId === setId);
  const rules = set?.rules || [];
  if (rules.length) {
    const used = new Set(cards.filter((c) => c.qty > 0).map((c) => c.no));
    for (const r of rules) {
      for (let n = r.from; n <= r.to; n++) if (!used.has(Store.ruleNo(r, n))) return Store.ruleNo(r, n);
    }
    const last = rules[rules.length - 1];
    let n = last.to + 1;
    while (used.has(Store.ruleNo(last, n))) n++;
    return Store.ruleNo(last, n);
  }
  let best = null;
  for (const c of cards) {
    const m = /^(.*?)(\d+)$/.exec(String(c.no));
    if (m && (!best || Number(m[2]) > best.n)) best = { n: Number(m[2]), prefix: m[1], width: m[2].length };
  }
  return best ? best.prefix + String(best.n + 1).padStart(best.width, '0') : '001';
}

function addInBinder() {
  const f = state.binder && folderById(state.binder.id);
  const set = f && f.catalogIds.map(setById).find(Boolean);
  if (!set) { toast(`先に${termWord()}を入れてください（バインダーの編集の「くわしい設定」）`); return; }
  const no = nextCardNo(set.id);
  const have = state.cards.find((c) => c.setId === set.id && c.no === no);
  // 名前つきで用意されているカードなら、名前・レアリティを入れて「持っている」にする（二重に作らない）
  const card = have ? { ...have, qty: Math.max(1, have.qty) }
    : { id: '', setId: set.id, no, name: '', rarity: '', brand: '', category: '', qty: 1, wish: false, memo: '', photo: null };
  cardForm(card, { adding: true });
}

/* ---------- 写真から読み取る（Issue #37、docs/design.md 5.12） ---------- */
let scanSession = null;
let scanDraft = null; // { ctx, photo: {id, blob, url}, found, failed }

// 自分の一覧（番号ルール・取り込み・共有ファイルで用意したカード）から、番号に合うカードを探す。同じまとまりを優先
function lookupInList(no, setId) {
  if (!no) return null;
  const hit = (c) => c.no === no && c.name;
  return state.cards.find((c) => c.setId === setId && hit(c)) || state.cards.find(hit) || null;
}

// 読み取った文字 → 確認画面に出す内容（画面に関係しない部分）
// scan は、文字（画像全体）か、CardOcr.recognize の結果 { text, no, rarity }（すみから読んだ番号・レアリティ）
function interpretScan(scan, setId) {
  const { text = '', no: cornerNo = '', rarity: cornerRarity = '', nameConf = null } = typeof scan === 'string' ? { text: scan } : scan || {};
  const set = setById(setId);
  const rules = set?.rules?.length ? set.rules : state.sets.flatMap((s) => s.rules || []);
  // 番号：すみから読めたもの。なければ画像全体の文字から。きびしい形（E1-01）か学んだ形に合うものだけ。合わなければ空（自動の番号を使う）
  const shapes = knownShapes(setId);
  const whole = CardOcr.findNoCandidates(text, rules, Store.ruleNo, shapes).find((n) => CardOcr.isStrictNo(n) || CardOcr.fixByShape(n, shapes)) || '';
  const no = cornerNo || whole;
  // 名前：単語ごとの確からしさの平均が 70 未満なら入れない
  const read = nameConf !== null && nameConf < CardOcr.NAME_CONF_MIN ? '' : CardOcr.findNameCandidate(text); // 日本語らしくない文字は入らない（空のまま）
  const hit = lookupInList(no, setId);
  const rarity = hit?.rarity || (cornerNo && cornerNo === no ? cornerRarity : '');
  return {
    no, noFrom: no ? '読み取り' : '',
    name: hit ? hit.name : read, nameFrom: hit ? '一覧から' : read ? '読み取り' : '',
    rarity, rarityFrom: hit?.rarity ? '一覧から' : rarity ? '読み取り' : '',
  };
}

// 同じ棚の番号から学んだ番号の形（Issue #67）。この棚を先に、ほかの棚も使う
const knownShapes = (setId) => CardOcr.learnShapes([...state.cards.filter((c) => c.setId === setId), ...state.cards.filter((c) => c.setId !== setId)].map((c) => c.no));

// 同じ番号で、もう持っているカード（同じまとまりの中だけ）。かんたん・くわしい、どちらの読み取りも これを使う（Issue #48）
const ownedByNo = (no, setId) => (no ? state.cards.find((c) => c.setId === setId && c.no === no && c.qty > 0) || null : null);

// 写真の見た目の近さ：同じまとまりで持っているカードの写真と比べて、近い順に最大3まい
const fpCache = new Map(); // 写真の id → 指紋の Promise（写真は あとから書きかわらないので、使い回せる）
const fpOf = (aid) => {
  if (!fpCache.has(aid)) fpCache.set(aid, Similar.fingerprint(assetBlobs.get(aid)).catch(() => null));
  return fpCache.get(aid);
};
// くらべる相手：同じまとまりの、持っているカードの写真と、みほん画像（持っていなくても、写真がなくても入る）
async function lookItems(setId) {
  const items = [];
  for (const c of state.cards) {
    if (c.setId !== setId) continue;
    for (const aid of [c.qty > 0 ? c.photo : null, c.sample]) if (aid && assetBlobs.has(aid)) items.push({ id: c.id, aid });
  }
  await Promise.all(items.map(async (it) => { it.fp = await fpOf(it.aid); }));
  return items;
}
// 起動のあと、ひまなときに写真の指紋を作っておく（はじめの1枚を待たせない）
function warmFingerprints() {
  const run = async () => { for (const c of state.cards) for (const aid of [c.photo, c.sample]) if (aid && assetBlobs.has(aid)) await fpOf(aid); };
  (window.requestIdleCallback || setTimeout)(() => { run().catch(() => {}); });
}

async function similarCards(blob, setId, max = 3) {
  try {
    const fp = await Similar.fingerprint(blob);
    if (!Similar.informative(fp)) return [];
    const items = await lookItems(setId);
    const seen = new Set();
    return Similar.rank(fp, items, max * 2).filter((r) => !seen.has(r.id) && seen.add(r.id)).slice(0, max).map((r) => cardById(r.id)).filter(Boolean);
  } catch { return []; } // 比べられなくても、そのままいれられる
}

// 撮った写真を、端末の中の写真・みほん画像と見た目でくらべる（Issue #98）。{ card, sure, score, cards } か null
async function lookMatch(blob, setId) {
  if (window.__lookOff) return null; // （テスト用：見た目では当てない。文字の読み取りだけの流れを確かめるとき）
  try {
    const fp = await Similar.fingerprint(blob, { rotate: true }); // 少しかたむいた写真にも強くする
    const b = Similar.best(fp, await lookItems(setId));
    const card = b && cardById(b.id);
    return card ? { card, sure: b.sure, score: b.score, gap: b.gap, cards: b.list.map((x) => cardById(x.id)).filter(Boolean) } : null;
  } catch { return null; }
}

// 文字の読み取り（found）と見た目（look）を合わせる。まちがった値を入れるより、空のままにする
// ・見た目が「確か」なら、そのカードの番号・名前・レアリティを使う（文字の結果とちがうときも、確からしさの高い見た目を使う）
// ・そうでなければ、文字の結果のまま
function applyLook(found, look) {
  if (!look?.sure) return { ...found, look: null };
  const c = look.card;
  const same = found.no === c.no;
  return {
    no: c.no, noFrom: '見た目',
    name: c.name || (same ? found.name : ''), nameFrom: c.name ? '見た目' : same && found.name ? found.nameFrom : '',
    rarity: c.rarity || (same ? found.rarity : ''), rarityFrom: c.rarity ? '見た目' : same && found.rarity ? found.rarityFrom : '',
    look: { id: c.id, score: look.score },
  };
}

function scanScreen(msg, pct) {
  openModal(`<h3>写真から読み取る</h3>
    <p id="scan-msg" role="status">${esc(msg)}</p>
    <progress id="scan-bar" max="1" value="${pct}" aria-label="進み具合"></progress>
    <div class="actions"><div class="right"><button type="button" class="btn" data-action="scan-cancel">キャンセル</button></div></div>`);
}

async function startScan(file) {
  const form = $('#modal form[data-form=card]');
  const val = (n) => String(form?.elements[n]?.value ?? '').trim();
  const now = form ? null : cardById(detailId);
  // had＝もう入っている内容。読めなかったところは、これを使う（番号は「次の番号」が入っていることが多い）
  const ctx = form
    ? { kind: 'form', setId: val('setId'), cardId: form.dataset.id, had: { no: val('no'), name: val('name'), rarity: val('rarity') }, extra: { brand: val('brand'), category: val('category'), memo: val('memo') } }
    : { kind: 'detail', setId: now?.setId || '', cardId: detailId, had: { no: now?.no || '', name: now?.name || '', rarity: now?.rarity || '' } };
  let photo;
  let image, corner;
  try {
    const fit = await FitUi.run(file); // 保存の前に、カードを切り抜いてまっすぐにする（読み取りは、ととのえた大きめの画像で）
    if (!fit) return;
    image = fit.image;
    corner = fit.hires;
    photo = { id: 'ph' + uid(), blob: fit.blob, url: URL.createObjectURL(fit.blob) };
  } catch (err) { toast(err.message || '写真を読み込めませんでした。もう一度ためしてください'); return; }
  const session = { cancelled: false, worker: null };
  scanSession = session;
  scanScreen('読み取りの準備をしています（はじめてだけ少し時間がかかります）', 0);
  let text = '';
  let failed = false;
  try {
    const t0 = performance.now();
    text = await CardOcr.recognize(image, session, (msg, pct) => {
      if (scanSession !== session) return;
      const m = $('#scan-msg'), b = $('#scan-bar');
      if (m) m.textContent = msg;
      if (b) b.value = pct || 0;
    }, { shapes: knownShapes(ctx.setId), corner });
    corner = null; // 大きい画像はすぐ手放す
    console.log(`読み取り：${((performance.now() - t0) / 1000).toFixed(2)} 秒`);
  } catch { failed = true; }
  if (session.cancelled || scanSession !== session) { URL.revokeObjectURL(photo.url); return; }
  scanSession = null;
  let found = interpretScan(failed ? '' : text, ctx.setId);
  if (ctx.kind === 'form') found = applyLook(found, await lookMatch(photo.blob, ctx.setId)); // 見た目が確かなら、番号・名前・レアリティを入れる
  const draft = { ctx, photo, found, failed: !found.no && !found.name, similar: [] };
  const keep = (k) => { if (ctx.had[k]) { found[k] = ctx.had[k]; found[`${k}From`] = '入力ずみ'; } };
  if (ctx.kind === 'detail') keep('no'); // 番号の決まっているカードは、番号を変えない
  for (const k of ['name', 'rarity']) if (!found[k]) keep(k);
  scanDraft = draft;
  if (!found.no && ctx.kind === 'form') draft.similar = await similarCards(photo.blob, ctx.setId); // 番号が読めないときは、写真の見た目でさがす
  if (scanDraft !== draft) return; // 待っている間に閉じられた
  scanConfirm();
}

// 番号が読めず、空のまま登録するときに使う番号（登録画面に入っていた「次の番号」。もう持っている番号なら使わない）
const scanSpareNo = (ctx) => (ctx.had.no && !ownedByNo(ctx.had.no, ctx.setId) ? ctx.had.no : '');

// 確認画面：どこから来た内容かを見せ、直せる入力欄にする
function scanConfirm() {
  const { found: f, photo, failed, ctx, similar = [] } = scanDraft;
  const spare = scanSpareNo(ctx);
  const max = { no: Store.LIMITS.no, name: Store.LIMITS.name, rarity: Store.LIMITS.rarity };
  const row = (label, name, value, from, extra = '') => `<label>${label}<span class="src" data-src="${name}">（${from ? esc(from) : '手で入力'}）</span>
      <input name="${name}" maxlength="${max[name]}" value="${esc(value)}" ${extra}></label>`;
  openModal(`<h3>この内容でいいですか？</h3>
    <form class="form" data-form="scan">
      ${failed ? '<p class="notice" id="scan-fail" role="alert">うまく読み取れませんでした。番号が写るように、明るい場所でまっすぐ撮ってみてください</p><p class="muted small">手で入力することもできます。</p>' : ''}
      <div class="photo"><div class="preview" style="background-image:url(${esc(photo.url)})"></div></div>
      ${ctx.kind === 'form' && ownedByNo(f.no, ctx.setId) ? `<p class="notice" id="scan-dup">もう もってるよ！ 登録すると ${ownedByNo(f.no, ctx.setId).qty + 1}まいめに なります（べつのカードにしたいときは 番号を直してください）</p>` : ''}
      ${similar.length ? `<div class="notice" id="scan-similar"><b>このカード？</b> タップすると、その番号が入ります
        <div class="esims">${similar.map((c) => `<button type="button" class="esim" data-action="scan-sim" data-no="${esc(c.no)}" aria-label="${esc(c.no)} ${esc(c.name)}">
          <span class="eph" style="${esc(`background-image:url(${photoUrl(c)})`)}"></span><span class="ecn">${esc(c.name || c.no)}</span></button>`).join('')}</div></div>` : ''}
      ${row('番号', 'no', f.no, f.noFrom, spare ? `placeholder="空のままなら ${esc(spare)}"` : '')}
      ${noHelpHtml()}
      ${row('名前', 'name', f.name, f.nameFrom)}
      ${row('レアリティ', 'rarity', f.rarity, f.rarityFrom, 'list="dl-rarity"')}
      <datalist id="dl-rarity">${RARITIES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
      <p class="muted small">登録すると、この写真がカードの写真になり、持っている枚数は1枚になります。写真はこの端末の中だけに保存されます。</p>
      <div class="actions"><div class="right">
        <button type="button" class="btn" data-action="scan-cancel">やめる</button>
        <button class="btn primary">この内容で登録</button>
      </div></div>
    </form>`);
  noHelpUpdate($('#modal .nohelp'), { blob: photo.blob, setId: ctx.setId, show: true }); // 番号が空のとき、番号のあたりの拡大と候補を出す
}

async function saveScan(fd) {
  const { ctx, photo } = scanDraft;
  const no = String(fd.get('no') ?? '').trim() || (ctx.kind === 'form' ? scanSpareNo(ctx) : '');
  const name = String(fd.get('name') ?? '').trim();
  const rarity = String(fd.get('rarity') ?? '').trim();
  // 詳細から来たときはそのカード。登録画面から来たときは、同じ番号のカード（空きポケットなど）→編集中のカード→新しいカード
  const byNo = no ? state.cards.find((c) => c.setId === ctx.setId && c.no === no) : null;
  const target = ctx.kind === 'detail' ? cardById(ctx.cardId) : byNo || (no === ctx.had.no ? cardById(ctx.cardId) : null); // ちがう番号が読めたら、空きポケットの番号は書きかえず、新しいカードにする
  const base = target || { id: uid(), setId: ctx.setId, createdAt: Date.now(), brand: '', category: '', memo: '', ...ctx.extra };
  const more = !!target && ctx.kind !== 'detail' && target.qty > 0 && target.id !== ctx.cardId; // もう持っている番号は、まい数をふやす
  const c = { ...base, no, name: name || base.name || '', rarity: rarity || base.rarity || '', qty: more ? Math.min(999, base.qty + 1) : Math.max(1, base.qty || 0), wish: false };
  const first = !target && state.cards.length === 0;
  try { await saveCard(c, { id: photo.id, blob: photo.blob }, null, { reason: '撮って追加' }); } catch (err) { toast(err.message); return; }
  if (first) offerA2hs();
  URL.revokeObjectURL(photo.url);
  scanDraft = null;
  closeModal();
  toast(ctx.kind === 'detail' ? '保存しました' : `「${c.name || c.no || 'カード'}」を登録しました`);
  render();
  if (ctx.kind === 'detail') cardDetail(c.id); // カードから来たときは、そのカードを大きく見る画面にもどる
}

function cancelScan() {
  if (scanSession) { CardOcr.cancel(scanSession); scanSession = null; }
  if (scanDraft?.photo?.url) URL.revokeObjectURL(scanDraft.photo.url);
  scanDraft = null;
  closeModal();
}

async function changeQty(id, d) {
  const c = cardById(id);
  if (!c) return;
  if (d < 0) { reduceOpen(id); return; } // 減らすときは、理由を書くシートを通す（Issue #108）
  const qty = Math.max(0, c.qty + d);
  if (qty === c.qty) return;
  await saveCard({ ...c, qty });
  if (state.tab === 'cards') $('#results').innerHTML = cardResults(); else render();
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    openModal(`<h3>コピーできませんでした</h3>
      <p class="muted">下のテキストを長押ししてコピーしてください。</p>
      <textarea style="width:100%;height:200px">${esc(text)}</textarea>
      <div class="actions"><div class="right"><button class="btn" data-action="close">閉じる</button></div></div>`);
  }
}

function cardLine(c) {
  return `・${setName(c.setId)}${c.no ? ` No.${c.no}` : ''} ${c.name}${c.rarity ? `（${c.rarity}）` : ''}`;
}

async function onClick(e) {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    state.tab = tabBtn.dataset.tab;
    state.binder = null;
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (e.target.id === 'modal') return closeModal();
  const collBtn = e.target.closest('[data-coll]');
  if (collBtn) { state.coll.view = collBtn.dataset.coll; render(); return; }

  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const { action, id } = el.dataset;

  switch (action) {
    case 'close': closeModal(); break;
    case 'scan-cancel': cancelScan(); break;
    case 'scan-sim': { const i = $('#modal input[name=no]'); if (i) { i.value = el.dataset.no; $('#scan-similar')?.remove(); noHelpRefresh(i); } break; }
    case 'nohelp-next': noHelpNext(el); break;
    case 'nohelp-cand': noHelpUseCand(el); break;
    case 'easy-dup-inc': await easyDupInc(); break;
    case 'easy-dup-new': await easyDupNew(); break;
    case 'easy-import': await easyImport(); break;
    case 'easy-sim-pick': await easySimPick(id); break;
    case 'easy-sim-no': if (easyDraft) { easyDraft.simNo = true; easyExtra(); } break;
    case 'easy-new-shelf': easyShelfForm(); break;
    case 'deco-open': decoForm(id); break;
    case 'deco-color': decoDraft.cover = { type: 'color', value: el.dataset.v }; decoRefresh(); break;
    case 'deco-grad': decoDraft.cover = { type: 'gradient', value: el.dataset.v }; decoRefresh(); break;
    case 'deco-pattern': decoDraft.pattern.pattern = el.dataset.v; decoDraft.cover = { type: 'pattern', ...decoDraft.pattern }; decoRefresh(); break;
    case 'deco-pbase': decoDraft.pattern.value = el.dataset.v; decoDraft.cover = { type: 'pattern', ...decoDraft.pattern }; decoRefresh(); break;
    case 'deco-none': decoDraft.icon = { type: 'none', value: '' }; decoRefresh(); break;
    case 'deco-emoji': decoDraft.icon = { type: 'emoji', value: el.dataset.v }; decoRefresh(); break;
    case 'deco-cardphoto': await decoCardPhoto(el.dataset.v); break;
    case 'deco-save': await decoSave(); break;
    case 'deco-where': decoWhere(el.dataset.v); break;
    case 'stk-book': stkBook(true); break;
    case 'stk-book-close': stkBook(false); break;
    case 'stk-add': stkAdd(el.dataset.v); break;
    case 'stk-front': stkFront(); break;
    case 'stk-del': stkDelete(); break;
    case 'stk-undo': stkUndo(); break;
    case 'easy-open': state.shelfMissing = false; state.shelfQ = ''; state.shelfDupes = false; state.shelfSearch = false; state.shelfPage = 0; state.binder = { id, page: 0, show: 'all' }; render(); window.scrollTo(0, 0); break;
    case 'easy-back': state.shelfQ = ''; state.shelfDupes = false; state.shelfSearch = false; state.binder = null; render(); break;
    case 'shelf-search-toggle': state.shelfSearch = !state.shelfSearch; if (!state.shelfSearch) state.shelfQ = ''; render(); if (state.shelfSearch) $('#shelf-q')?.focus(); break;
    case 'shelf-page-prev': shelfPage(-1); break;
    case 'shelf-page-next': shelfPage(1); break;
    case 'shelf-size-toggle': await saveView({ size: state.view.size === 'large' ? 'small' : 'large' }); break;
    case 'deco-in-bg': decoInBg(el.dataset.t, el.dataset.v); break;
    case 'deco-in-pbase': decoInBg('pattern', null, el.dataset.v); break;
    case 'deco-in-samecover': decoInSameCover(); break;
    case 'deco-unimage': decoUnimage(); break;
    case 'photo-adjust': await cutCardPhoto(); break;
    case 'deco-adjust': await decoAdjust(); break;
    case 'cover-adjust': await adjustOwnImage('cover'); break;
    case 'icon-adjust': await adjustOwnImage('icon'); break;
    case 'deco-in-dim': decoDraft.inside.bgDim = dimOf(Number(el.dataset.v)); decoRefresh(); break;
    case 'deco-in-layout': decoDraft.inside.layout = el.dataset.v; decoRefresh(); break;
    case 'deco-in-frame': decoDraft.inside.frame = el.dataset.v; decoRefresh(); break;
    case 'easy-add': bulkMenu(); break; // 右下の「＋」＝小さなメニュー（1枚撮る／写真をまとめて選ぶ。Issue #80）
    case 'bulk-cancel': closeModal(); break;
    case 'shoot-fix': shootShowList(false); break;
    case 'shoot-end': shootShowList(true); break;
    case 'shoot-back': shootBack(); break;
    case 'bulk-save': await saveBulk(); break;
    case 'bulk-toggle': bulkToggle(el.dataset.key); break;
    case 'bulk-remove': bulkRemove(el.dataset.key); break;
    case 'shelf-menu': shelfMenu(id); break;
    case 'shelf-goal': goalForm(id); break;
    case 'goal-clear': await goalSave(id, null); break;
    case 'goal-toggle': state.shelfMissing = !state.shelfMissing; render(); break;
    case 'goal-copy': { const f = folderById(id); if (f) await copyText(goalCopyText(f), 'コピーしました'); break; }
    case 'shelf-rename': shelfRenameForm(id); break;
    case 'shelf-sort': shelfSort(id); break;
    case 'shelf-up': await shelfMove(id, -1); break;
    case 'shelf-down': await shelfMove(id, 1); break;
    case 'shelf-delete': shelfDeleteAsk(id); break;
    case 'shelf-delete-go': await shelfDelete(id); break;
    case 'undo-toast': if (!(await historyUndo())) shelfUndoDelete(); break;
    case 'reduce-step': reduceStep(Number(el.dataset.d)); break;
    case 'reduce-reason': reduceReason(el.dataset.v); break;
    case 'reduce-cancel': reduceCancel(); break;
    case 'reduce-go': await reduceGo(); break;
    case 'history-open': historyOpen(id); break;
    case 'history-del': await historyDelete(el.dataset.hid); break;
    case 'shelf-dupes': state.shelfDupes = !state.shelfDupes; state.shelfPage = 0; render(); break;
    case 'easy-card': easyCard(id); break;
    case 'sample-pick': samplePick(); break;
    case 'sample-ok': sampleOk(); break;
    case 'sample-clear': await clearSample(); break;
    case 'easy-inc': await easyQty(1); break;
    case 'easy-dec': await easyQty(-1); break;
    case 'easy-del': if (confirm('このカードを削除しますか？')) await easyRemove(cardById(detailId)); break;
    case 'easy-move': easyMoveList(); break;
    case 'easy-move-to': await easyMoveTo(id); break;
    case 'slot-move': slotMoveForm(id); break;
    case 'slot-step': { const c = cardById(id); const f = c && shelfOf(c); const cur = f ? shelfSlots(f).findIndex((s) => s?.card?.id === id) : -1; if (cur >= 0) await slotMoveTo(id, cur + 1 + Number(el.dataset.d)); break; }
    case 'deco-in-pocket': decoDraft.inside.pocket = Number(el.dataset.v) === 4 ? 4 : 9; decoRefresh(); break;
    case 'request-open': requestForm(); break;
    case 'request-copy': { const r = requestContent(requestDraft); await copyText(`${r.title}\n\n${r.body}`, 'コピーしました'); break; }
    case 'request-done': requestDraft = { ...requestDraft, text: '' }; closeModal(); toast('ありがとうございます'); break;
    case 'new-set': setForm(); break;
    case 'add-rule': addRule(); break;
    case 'open-import': importDialog(); break;
    case 'delete-rule':
      ruleDraft.rules = ruleDraft.rules.filter((r) => r.id !== el.dataset.id);
      ruleDraft.added.delete(el.dataset.id);
      $('#rule-list').innerHTML = ruleListHtml();
      refreshRuleBox();
      break;
    case 'edit-set': setForm(setById(id)); break;
    case 'open-set':
      state.filter = { ...state.filter, setId: id, own: 'all' };
      state.tab = 'cards';
      render();
      break;
    case 'open-folder': state.binder = { id, page: 0, show: 'all', group: '' }; render(); window.scrollTo(0, 0); break;
    case 'close-folder': state.binder = null; render(); break;
    case 'binder-look': state.binder.look = !state.binder.look; render(); window.scrollTo(0, 0); break;
    case 'binder-tools': state.binder.tools = !el.parentElement.open; break; // 開け閉めはブラウザにまかせ、描き直しても同じ状態にする
    case 'binder-show': state.binder.show = el.dataset.v; state.binder.page = 0; render(); break;
    case 'binder-page': state.binder.page = Number(el.dataset.p); render(); break;
    case 'binder-prev': state.binder.page -= 1; render(); break;
    case 'binder-next': state.binder.page += 1; render(); break;
    case 'edit-folder': folderForm(folderById(id)); break;
    case 'pick-none': folderDraft.icon = { type: 'none', value: '' }; refreshFolderPreview(); break;
    case 'pick-emoji': folderDraft.icon = { type: 'emoji', value: el.dataset.v }; refreshFolderPreview(); break;
    case 'pick-shape': folderDraft.stamp.shape = el.dataset.v; useStamp(); break;
    case 'pick-stampcolor': folderDraft.stamp.color = el.dataset.v; useStamp(); break;
    case 'pick-pattern': folderDraft.pattern.pattern = el.dataset.v; usePattern(); break;
    case 'pick-pbase': folderDraft.pattern.value = el.dataset.v; usePattern(); break;
    case 'pick-color': folderDraft.cover = { type: 'color', value: el.dataset.v }; refreshFolderPreview(); break;
    case 'pick-grad': folderDraft.cover = { type: 'gradient', value: el.dataset.v }; refreshFolderPreview(); break;
    case 'oshi-edit': oshiForm(state.oshi.list.find((x) => x.id === id)); break;
    case 'oshi-new': oshiForm(null); break;
    case 'oshi-missing': {
      const o = currentOshi();
      if (!o) break;
      state.tab = 'collection'; state.binder = null;
      state.coll = { view: 'missing', setId: '', group: '', rarity: '', oshiId: o.id };
      render(); window.scrollTo(0, 0); break;
    }
    case 'oshi-filter-off': state.coll.oshiId = ''; render(); break;
    case 'goto-oshi-settings': closeModal(); state.tab = 'settings'; state.binder = null; render(); $('#oshi-box')?.scrollIntoView(); break;
    case 'theme-color': {
      const cur = currentOshi();
      if (cur) await saveOshiState({ ...state.oshi, list: state.oshi.list.map((x) => (x.id === cur.id ? { ...x, color: el.dataset.v } : x)) }); // 推しの色と同じ値を共有
      await saveThemeState({ color: el.dataset.v });
      break;
    }
    case 'theme-bar': await saveThemeState({ bar: el.dataset.v }); break;
    case 'oshi-color': oshiDraft.color = el.dataset.v; refreshOshiForm(); break;
    case 'oshi-image-clear': oshiDraft.image = ''; refreshOshiForm(); break;
    case 'oshi-delete': {
      const o = state.oshi.list.find((x) => x.id === oshiDraft.id);
      if (!o || !confirm(`推し「${o.name}」を削除しますか？`)) return;
      const list = state.oshi.list.filter((x) => x.id !== o.id);
      await saveOshiState({ list, selected: state.oshi.selected === o.id ? '' : state.oshi.selected });
      closeModal(); toast('推しを削除しました'); render();
      break;
    }
    case 'delete-folder': { // 確認画面で「まとまりも消す」か「バインダーだけ消す」かを選ぶ
      const f = folderById($('#modal form').dataset.id);
      if (!f) break;
      const others = new Set(state.folders.filter((x) => x.id !== f.id).flatMap((x) => x.catalogIds));
      const alone = f.catalogIds.map(setById).filter((s) => s && !others.has(s.id));
      openModal(`
        <h3>バインダーを消す</h3>
        <p>バインダー「${esc(f.name)}」を消します。どちらにしますか？</p>
        <div class="stack" id="delete-choice">
          ${alone.length ? `<button class="btn danger block" data-action="delete-folder-all" data-id="${esc(f.id)}">このバインダーの${termH()}も消す（中のカード・持っている枚数・写真も消えます）</button>` : ''}
          <button class="btn block" data-action="delete-folder-only" data-id="${esc(f.id)}">バインダーだけ消す</button>
          <p class="muted small">「バインダーだけ消す」では、${termH()}とカードは残ります。${termH()}の一覧は、設定の「${termH()}の一覧」から開けます。</p>
          <button class="btn block" data-action="close">やめる</button>
        </div>`);
      break;
    }
    case 'delete-folder-all':
    case 'delete-folder-only': {
      await Store.deleteFolder(id, action === 'delete-folder-all');
      state.binder = null;
      state.filter = { ...state.filter, setId: '', group: '' };
      state.coll.setId = '';
      closeModal();
      await load();
      toast('バインダーを削除しました'); render();
      break;
    }
    case 'new-card': cardForm(); break;
    case 'add-in-binder': addInBinder(); break;
    case 'open-card': cardDetail(id); break;
    case 'edit-card': cardForm(cardById(id)); break;
    case 'detail-inc': await detailUpdate({ qty: Math.min(999, cardById(detailId).qty + 1) }); break;
    case 'detail-dec': reduceOpen(detailId); break; // 減らすときは、理由を書くシートを通す（Issue #108）
    case 'detail-wish': await detailUpdate({ wish: !cardById(detailId).wish }); break;
    case 'detail-got': { const c = cardById(detailId); await detailUpdate({ qty: Math.max(1, c.qty), wish: false }, `🎉 ${c.name} をゲット！`); break; }
    case 'clear-ref': await detailUpdate({ refPageUrl: '' }, '参考ページを消しました'); break;
    case 'inc': await changeQty(id, 1); break;
    case 'dec': await changeQty(id, -1); break;
    case 'got': {
      const c = cardById(id);
      await saveCard({ ...c, qty: Math.max(1, c.qty), wish: false });
      toast(`🎉 ${c.name} をゲット！`);
      render();
      break;
    }
    case 'step': {
      const input = $('#modal input[name=qty]');
      input.value = Math.max(0, (parseInt(input.value, 10) || 0) + Number(el.dataset.d));
      break;
    }
    case 'clear-photo':
      setPendingPhoto(null);
      $('#preview').style.backgroundImage = '';
      $('#preview').innerHTML = ic('camera');
      break;
    case 'delete-card': {
      const form = $('#modal form');
      const c = cardById(form.dataset.id);
      if (!confirm(`「${c.name}」を削除しますか？`)) return;
      historyAfterDelete(await Store.deleteCard(c.id));
      state.cards = state.cards.filter((x) => x.id !== c.id);
      if (c.photo) syncAssets(await Store.loadAssets());
      closeModal(); toast('削除しました'); render();
      break;
    }
    case 'delete-set': {
      const form = $('#modal form');
      const s = setById(form.dataset.id);
      const n = state.cards.filter((c) => c.setId === s.id).length;
      if (!confirm(`${termWord()}「${s.name}」を削除しますか？\n${n ? `この${termWord()}のカード ${n} 種類は「未分類」に移ります。` : ''}`)) return;
      await Store.deleteSet(s.id);
      state.cards = state.cards.map((c) => (c.setId === s.id ? { ...c, setId: '' } : c));
      state.sets = state.sets.filter((x) => x.id !== s.id);
      state.folders = state.folders.map((f) => ({ ...f, catalogIds: f.catalogIds.filter((x) => x !== s.id) }));
      if (state.filter.setId === s.id) state.filter.setId = '';
      if (state.coll.setId === s.id) state.coll.setId = '';
      closeModal(); toast('削除しました'); render();
      break;
    }
    case 'copy-missing': {
      const list = missingFiltered();
      await copyText(list.map(missingLine).join('\n'), 'コピーしました');
      break;
    }
    case 'copy-wish': {
      const list = sortCards(state.cards.filter((c) => c.wish && c.qty === 0));
      await copyText(`【欲しいカード】\n${list.map(cardLine).join('\n')}`, 'コピーしました');
      break;
    }
    case 'copy-dupes': {
      const list = sortCards(state.cards.filter((c) => c.qty >= 2));
      await copyText(`【交換に出せるカード】\n${list.map((c) => `${cardLine(c)} ×${c.qty - 1}`).join('\n')}`, 'コピーしました');
      break;
    }
    case 'export': {
      const data = JSON.stringify(await Store.exportData());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = `card-closet-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      keepSet(KEEP.backupAt, String(Date.now()));
      render();
      break;
    }
    case 'backup-later': keepSet(KEEP.laterDay, dayKey()); render(); break;
    case 'a2hs-how': keep.howOpen = !keep.howOpen; render(); break;
    case 'guide-off': keepSet(KEEP.guideOff, '1'); render(); break;
    case 'a2hs-off': keepSet(KEEP.a2hsOff, '1'); keep.showA2hs = false; render(); break;
    case 'a2hs-on': keepSet(KEEP.a2hsOff, '0'); render(); break;
    case 'export-share': {
      const set = setById(id);
      if (!set) break;
      if (!confirm('共有ファイルには、番号・名前・レアリティ・タグだけが入ります（写真・メモ・持っている枚数は入りません）。\n\nこのリストは、自分で作成したものですか？')) break;
      const share = await Store.exportShare(set.id);
      if (!share) break;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(share)], { type: 'application/json' }));
      a.download = `catalog-share-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('共有ファイルを書き出しました');
      break;
    }
    case 'wipe':
      if (!confirm(`すべての${termWord()}とカードを削除します。元に戻せません。よろしいですか？`)) return;
      await Store.wipe();
      state.sets = []; state.cards = []; state.folders = []; state.binder = null;
      state.oshi = { list: [], selected: '' };
      state.term = { kind: 'season', custom: '' };
      state.mode = defaultMode();
      state.view = { sort: 'added', dir: 'asc', size: 'large' };
      state.theme = { color: '#ff6fae', bar: 'gradient', fx: true };
      state.look = { icon512: '', icon180: '', header: '' };
      syncAssets([]); applyOshi(); applyOwnIcon();
      render(); toast('すべて削除しました'); // 描きなおしてから知らせる（テストの完了の目印）
      break;
  }
}

async function onChange(e) {
  const t = e.target;
  if (t.dataset.histF) { historyUi[t.dataset.histF] = t.value; render(); return; }
  if (t.dataset.collFilter && t.tagName === 'SELECT') {
    state.coll[t.dataset.collFilter] = t.value;
    if (t.dataset.collFilter === 'setId') { state.coll.group = ''; state.coll.rarity = ''; }
    render();
    return;
  }
  if (t.dataset.filter && t.tagName === 'SELECT') {
    state.filter[t.dataset.filter] = t.value;
    if (t.dataset.filter === 'setId') state.filter.group = '';
    render();
    return;
  }
  if (t.dataset.bgroup !== undefined && state.binder) {
    state.binder.group = t.value;
    state.binder.page = 0;
    render();
    return;
  }
  if (t.dataset.action === 'term-select' || t.dataset.termCustom !== undefined) {
    const custom = $('[data-term-custom]').value.trim();
    if (t.dataset.action === 'term-select' && t.value !== 'custom') await saveTermState({ kind: t.value, custom });
    else if (custom) await saveTermState({ kind: 'custom', custom }); // 自由入力：言葉があるときだけ保存する
    else if (t.dataset.termCustom !== undefined) await saveTermState({ kind: state.term.kind === 'custom' ? 'season' : state.term.kind, custom: '' });
    else $('[data-term-custom]').focus();
    return;
  }
  if (t.dataset.import === 'target') { refreshImport(); return; }
  if (t.dataset.action === 'import-csv') {
    const file = t.files[0];
    if (file) {
      if (file.size > Store.LIMITS.importChars * 4) toast('ファイルが大きすぎます');
      else $('#modal [data-import=text]').value = await file.text();
      refreshImport();
    }
    t.value = '';
    return;
  }
  if (t.name === 'setId' && t.closest('[data-form=card]')) { refreshGroupHint(); return; }
  if (t.dataset.action === 'oshi-mark') {
    const c = cardById(detailId);
    if (!c) return;
    const list = state.oshi.list.map((o) => (o.id !== t.dataset.oshi ? o
      : { ...o, cards: t.checked ? [...new Set([...o.cards, c.id])] : o.cards.filter((x) => x !== c.id) }));
    await saveOshiState({ ...state.oshi, list });
    render();
    cardDetail(detailId);
    return;
  }
  if (t.dataset.action === 'theme-fx') { await saveThemeState({ fx: t.checked }); return; }
  if (t.dataset.action === 'oshi-select') {
    await saveOshiState({ ...state.oshi, selected: t.value });
    render();
    return;
  }
  if (t.dataset.action === 'oshi-image' && t.files[0]) {
    try {
      const blob = await makeImageBlob(t.files[0], 'icon'); // 正方形に切り抜く
      const id = 'img' + uid();
      pendingImages[id] = { id, kind: 'oshi', blob, url: URL.createObjectURL(blob) };
      oshiDraft.image = id;
      refreshOshiForm();
    } catch (err) { toast(err.message); }
    t.value = '';
    return;
  }
  if ((t.dataset.action === 'icon-image' || t.dataset.action === 'cover-image') && t.files[0]) {
    await pickOwnImage(t.files[0], t.dataset.action === 'icon-image' ? 'icon' : 'cover');
    t.value = '';
    return;
  }
  if (t.dataset.action === 'deco-photo' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    await decoUseBlob(file);
    return;
  }
  if (t.dataset.action === 'sample' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    await pickSample(file);
    return;
  }
  if (t.dataset.action === 'shelf-order') { const f = state.binder && folderById(state.binder.id); if (f) await shelfSetOrder(f, t.value === 'free' || t.value === 'qty' ? t.value : 'auto'); return; }
  if (t.dataset.action === 'shelf-sort-by') { const [sort, dir] = t.value.split(':'); state.shelfPage = 0; await saveView({ sort, dir }); return; }
  if (t.dataset.action === 'deco-in-photo' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    await decoUseBlob(file, 'inside');
    return;
  }
  if (t.dataset.action === 'mode-toggle') { await setMode(t.checked ? 'detail' : 'easy'); return; }
  if (t.dataset.action === 'shoot-photo' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    if ($('#add-menu')) closeModal(); // 「＋」のメニューを閉じてから進む
    await shootPhoto(file);
    return;
  }
  if (t.dataset.action === 'bulk-photos' && t.files.length) {
    const files = Array.from(t.files);
    t.value = '';
    closeModal();
    await startBulk(files);
    return;
  }
  if (t.dataset.action === 'easy-photo' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    if ($('#add-menu')) closeModal(); // 「＋」のメニューを閉じてから進む
    await startEasyAdd(file, t.dataset.no || '');
    return;
  }
  if (t.dataset.easy === 'name') {
    const c = cardById(detailId);
    if (!c) return;
    const name = t.value.trim().slice(0, Store.LIMITS.name);
    await saveCard({ ...c, name });
    cardHeroRefresh();
    render();
    return;
  }
  if (t.dataset.easy === 'no' || t.dataset.easy === 'rarity') {
    const c = cardById(detailId);
    if (!c) return;
    const key = t.dataset.easy;
    const val = t.value.trim().slice(0, Store.LIMITS[key]);
    if (key === 'no' && (!val || state.cards.some((x) => x.id !== c.id && x.setId === c.setId && x.no === val))) {
      toast(val ? 'その番号は、この棚で使われています' : '番号を入力してください');
      t.value = c.no;
      return;
    }
    await saveCard({ ...c, [key]: val });
    cardHeroRefresh();
    render();
    return;
  }
  if (t.dataset.action === 'scan' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    await startScan(file);
    return;
  }
  if ((t.dataset.action === 'photo' || t.dataset.action === 'photo-camera') && t.files[0]) {
    try {
      const fit = await FitUi.run(t.files[0]);
      if (!fit) { t.value = ''; return; }
      const blob = fit.blob;
      setPendingPhoto({ id: 'ph' + uid(), blob, url: URL.createObjectURL(blob) });
      $('#preview').style.backgroundImage = `url(${pendingPhoto.url})`;
      $('#preview').textContent = '';
      const q = $('#modal input[name=qty]'); // 写真を入れたら持っているカード（1枚以上）
      if (q && !(parseInt(q.value, 10) > 0)) q.value = 1;
    } catch (err) { toast(err.message || '写真を読み込めませんでした。もう一度ためしてください'); }
    t.value = '';
    return;
  }
  if ((t.dataset.action === 'detail-photo' || t.dataset.action === 'detail-photo-camera') && t.files[0]) {
    try {
      const fit = await FitUi.run(t.files[0]);
      if (!fit) return;
      const blob = fit.blob;
      // 持っていない（0枚）カードに写真を入れたら、持っているカードにする。1枚以上のときは枚数を変えない
      const got = cardById(detailId)?.qty <= 0;
      await detailUpdate(got ? { qty: 1 } : {}, got ? '持っているカードにしました' : null, { id: 'ph' + uid(), blob });
    } catch (err) { toast(err.message || '写真を保存できませんでした。もう一度ためしてください'); }
    return;
  }
  if (t.dataset.detail === 'memo') {
    const c = cardById(detailId);
    if (!c) return;
    await saveCard({ ...c, memo: t.value.trim() });
    render();
    cardHeroRefresh();
    toast('保存しました');
    return;
  }
  if (t.dataset.action === 'import-share' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    if (file.size > Store.LIMITS.shareBytes) { toast('ファイルが大きすぎます'); return; }
    try {
      let data;
      try { data = JSON.parse(await file.text()); } catch { toast('共有ファイルを読み込めませんでした'); return; }
      const p = Store.parseShare(data, uid);
      if (p.error === 'backup') { toast('これはバックアップのファイルです。「バックアップから復元」から読み込んでください'); return; }
      if (p.error) { toast('共有ファイルを読み込めませんでした'); return; }
      await Store.addShared(p);
      await load();
      toast(`「${p.catalog.name}」を追加しました（${p.cards.length}枚）`); render();
    } catch { toast('共有ファイルを読み込めませんでした'); }
    return;
  }
  if (t.dataset.action === 'import' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (data && data.kind === 'catalog-share') { toast(`これは共有ファイルです。「${termWord()}の共有ファイルを読み込む」から読み込んでください`); t.value = ''; return; }
      const b = Store.parseBackup(data);
      if (!b) throw new Error();
      if (!confirm(`${isEasy() ? '棚' : termWord()} ${b.catalogs.length} 件・カード ${b.cards.length} 種類を復元します。\n今のデータは置き換えられます。よろしいですか？`)) return;
      await Store.replaceAll(b);
      await load();
      render(); // 画面を描いてから知らせる（お知らせの文言が「復元の完了」の目印になる）
      toast(b.skippedAssets ? `復元しました（読み込めない画像が ${b.skippedAssets} 枚ありました）` : '復元しました');
    } catch { toast('バックアップファイルを読み込めませんでした'); }
    t.value = '';
  }
}

function onInput(e) {
  const t = e.target;
  if (t.closest?.('#bulk-list')) { bulkEdit(t); return; }
  if (t.dataset.reduce === 'memo') { reduceMemo(t.value); return; }
  if (t.id === 'shelf-q') { state.shelfQ = t.value; state.shelfPage = 0; refreshShelfList(); return; }
  if (t.name === 'name' && t.closest('[data-form=folder]')) refreshFolderPreview();
  if (easyDraft && t.closest('[data-form=easy-add]')) { // 自分で書いた欄は、読み取りで上書きしない
    easyDraft.touched[t.name] = true;
    if (t.name === 'no') { easyDraft.choice = null; easyExtra(); } // 番号を直したら、「もう もってる？」を見なおす
  }
  if (t.closest('[data-form=oshi]')) {
    if (t.name === 'color') oshiDraft.color = t.value;
    refreshOshiForm();
  }
  if (t.name === 'no' && t.closest('[data-form=scan], [data-form=easy-add]')) noHelpRefresh(t);
  if (t.name === 'stamptext') { folderDraft.stamp.text = Array.from(t.value.trim()).slice(0, 2).join(''); useStamp(); }
  if (t.name === 'no' && t.closest('[data-form=card]')) refreshGroupHint();
  if (t.name === 'name' && t.closest('[data-form=card]')) refreshNameHint();
  if (t.dataset.rule !== undefined) refreshRuleBox();
  if (t.dataset.import !== undefined) refreshImport();
  if (t.dataset.filter === 'q') {
    state.filter.q = t.value;
    $('#results').innerHTML = cardResults();
  }
}

async function onSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const fd = new FormData(form);
  if (form.dataset.form === 'import') { await runImport(); return; }
  if (form.dataset.form === 'request') { requestNext(fd); return; }
  if (form.dataset.form === 'scan') { await saveScan(fd); return; }
  if (form.dataset.form === 'easy-shelf') {
    const name = String(fd.get('name') ?? '').trim();
    if (name) await easyCreateShelf(name);
    return;
  }
  if (form.dataset.form === 'easy-add') { await saveEasyAdd(fd); return; }
  if (form.dataset.form === 'goal') { await goalSave(form.dataset.id, { prefix: fd.get('prefix'), digits: fd.get('digits'), last: fd.get('last') }); return; }
  if (form.dataset.form === 'slot-move') { await slotMoveTo(form.dataset.id, fd.get('slot')); return; }
  if (form.dataset.form === 'shelf-rename') { await shelfRename(form.dataset.id, fd.get('name')); return; }
  if (form.dataset.form === 'refurl') {
    const raw = String(fd.get('url') ?? '').trim();
    const url = Store.safeUrl(raw);
    if (raw && !url) { toast('http:// か https:// で始まるURLを入れてください'); return; }
    await detailUpdate({ refPageUrl: url }, url ? '参考ページを登録しました' : '参考ページを消しました');
    return;
  }
  if (form.dataset.form === 'oshi') {
    const name = Array.from(String(fd.get('name') ?? '').trim()).slice(0, Store.LIMITS.oshiName).join('');
    if (!name) return;
    const old = state.oshi.list.find((x) => x.id === oshiDraft.id);
    const item = { id: oshiDraft.id || 'o' + uid(), name, color: oshiDraft.color, image: oshiDraft.image, cards: old?.cards || [] };
    if (!old && state.oshi.list.length >= Store.LIMITS.oshiCount) { toast('推しは3人までです'); return; }
    const list = old ? state.oshi.list.map((x) => (x.id === old.id ? item : x)) : [...state.oshi.list, item];
    const p = oshiDraft.image && pendingImages[oshiDraft.image];
    await saveOshiState({ list, selected: old ? state.oshi.selected : state.oshi.selected || item.id },
      p ? [{ id: p.id, kind: 'oshi', blob: p.blob }] : []);
    closeModal(); toast('推しを保存しました'); render();
    return;
  }
  if (form.dataset.form === 'folder') {
    const old = folderById(form.dataset.id);
    const draft = {
      ...(old || { id: uid(), createdAt: Date.now(), order: state.folders.length }),
      name: fd.get('name').trim(),
      icon: folderDraft.icon,
      cover: folderDraft.cover,
      pocketsPerPage: Number(fd.get('pockets')) || 9,
      catalogIds: fd.getAll('catalogIds'),
    };
    if (!draft.name) return;
    // 選んだ自分の画像のうち、実際に使うものだけ一緒に保存する
    const used = pendingOf(draft.icon, draft.cover);
    const saved = await Store.saveFolder(draft, used.map(({ id, kind, blob }) => ({ id, kind, blob })));
    if (old) Object.assign(old, saved); else state.folders.push(saved);
    syncAssets(await Store.loadAssets());
    closeModal(); toast(old ? '保存しました' : 'バインダーを作りました'); render();
  } else if (form.dataset.form === 'set') {
    const old = setById(form.dataset.id);
    const draft = { ...(old || { id: uid(), createdAt: Date.now() }), name: fd.get('name').trim(), total: parseInt(fd.get('total'), 10) || 0, rules: ruleDraft.rules };
    if (!draft.name) return;
    // この画面で足したルールの番号のうち、まだ無いものだけ空のカードを作る（既存のカードは消さない・二重に作らない）
    const have = new Set(state.cards.filter((c) => c.setId === draft.id).map((c) => c.no));
    const fresh = [];
    for (const r of ruleDraft.rules.filter((x) => ruleDraft.added.has(x.id))) {
      for (const no of Store.ruleNos(r)) {
        if (have.has(no)) continue;
        have.add(no);
        fresh.push({ id: uid() + fresh.length, setId: draft.id, no, name: '', rarity: '', brand: '', category: '', qty: 0, wish: false, trade: false, memo: '', photo: null, createdAt: Date.now(), updatedAt: Date.now() });
      }
    }
    const total = ruleDraft.rules.reduce((n, r) => n + r.to - r.from + 1, 0);
    draft.total = Math.max(draft.total, total);
    const res = await Store.saveSetWithCards(draft, fresh);
    if (old) Object.assign(old, res.set); else state.sets.push(res.set);
    state.cards.push(...res.cards);
    await ensureBinders(); // 新しい弾には、同じ名前のバインダーができる
    closeModal();
    toast(res.cards.length ? `${res.cards.length}枚の空きポケットを作りました` : old ? '保存しました' : `${termWord()}を追加して、バインダーを作りました`);
    render();
  } else if (form.dataset.form === 'card') {
    const old = cardById(form.dataset.id);
    const c = {
      ...(old || { id: uid(), createdAt: Date.now(), photo: null }),
      name: fd.get('name').trim(),
      setId: fd.get('setId'),
      no: fd.get('no').trim(),
      rarity: fd.get('rarity').trim(),
      brand: fd.get('brand').trim(),
      category: fd.get('category'),
      qty: Math.max(0, parseInt(fd.get('qty'), 10) || 0),
      wish: fd.get('wish') === 'on',
      memo: fd.get('memo').trim(),
    };
    if (!c.name && !form.dataset.adding) return;
    const np = pendingPhoto?.blob ? { id: pendingPhoto.id, blob: pendingPhoto.blob } : null;
    if (pendingPhoto === null) c.photo = null;
    const first = !old && state.cards.length === 0;
    const wantQty = c.qty;
    if (old && wantQty < old.qty) c.qty = old.qty; // 減らすときは、ほかの変更だけ先に保存して、かならず「減らす」シートを通す（Issue #108）
    try { await saveCard(c, np); } catch (err) { toast(err.message); return; }
    if (first) offerA2hs();
    setPendingPhoto(undefined);
    closeModal(); toast(old && !form.dataset.adding ? '保存しました' : `「${c.name || c.no || 'カード'}」を登録しました`); render();
    if (old && wantQty < old.qty) reduceOpen(old.id, wantQty);
  }
}

async function load() {
  const { assets, ...rest } = await Store.load();
  Object.assign(state, rest);
  state.mode = rest.mode || defaultMode(); // 保存がなければ、データのある人も かんたんモードで始める（Issue #44）
  await ensureBinders(); // 古いデータ：どのバインダーにも入っていない弾に、バインダーを作る
  syncAssets(assets);
  applyOshi();
  applyOwnIcon();
  warmFingerprints();
}

async function init() {
  await Store.open();
  await load();
  // はじめての案内：データがまったくない状態で はじめて開いたときだけ「出す」印をつける（古いデータの人には出ない）
  if (keepGet(KEEP.guideOn) === null && !state.folders.length && !state.cards.length) keepSet(KEEP.guideOn, '1');
  initHistory();
  initDecoLongPress();
  initLook();
  initStickerDrag();
  initShelfSwipe();
  initShelfDrag();
  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('input', onInput);
  document.addEventListener('submit', onSubmit);
  // 左右スワイプでページ送り（バインダーのポケット部分）
  let sx = null, sy = 0;
  document.addEventListener('touchstart', (e) => {
    sx = e.target.closest?.('#binder-pages') && e.touches.length === 1 ? e.touches[0].clientX : null;
    sy = e.touches[0]?.clientY ?? 0;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (sx === null || !state.binder) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx;
    sx = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(t.clientY - sy) * 1.5) return;
    state.binder.page += dx < 0 ? 1 : -1;
    render();
  }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#modal').hidden) closeModal();
    // ルール欄で Enter：弾を保存せず、ルールの追加にする
    if (e.key === 'Enter' && e.target.dataset?.rule !== undefined) { e.preventDefault(); addRule(); }
  });
  // ダークモードとの切り替えで、推しの色の濃さを選び直す
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyOshi);
  // index.html の data-ic に自作アイコンを入れる（タブ・＋ボタン・上のバー）
  document.querySelectorAll('[data-ic]').forEach((el) => { el.innerHTML = ic(el.dataset.ic); });
  render();
  initKeep();
  document.documentElement.dataset.ready = '1'; // 起動が終わった目印（テストが待つ。docs/design.md「テストの待ち方のきまり」）
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}

init().catch((err) => {
  $('#view').innerHTML = `<div class="empty"><span class="big">${ic('warn')}</span>データを開けませんでした。<br>${esc(err.message)}</div>`;
});

// 新しい版のお知らせ。アプリを閉じずに開き直すと、画面は読み直されず古いまま残る。
// 開いたときと、画面にもどってきたときに、自分のサイトの app.js の更新日時だけを見くらべ、変わっていたら帯を出す。
// 入力の途中で消えないように、勝手には読み直さない。
let loadedStamp = '';
async function siteStamp() {
  try {
    const r = await fetch('app.js', { method: 'HEAD', cache: 'no-store' });
    return r.ok ? r.headers.get('etag') || r.headers.get('last-modified') || '' : '';
  } catch { return ''; } // 圏外のときは何もしない
}
async function checkUpdate() {
  const now = await siteStamp();
  if (!now) return;
  if (!loadedStamp) { loadedStamp = now; return; }
  if (now === loadedStamp || $('#update-bar')) return;
  const bar = document.createElement('div');
  bar.id = 'update-bar';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>新しい版があります</span><button type="button" class="btn">更新する</button>';
  bar.querySelector('button').addEventListener('click', () => location.reload());
  document.body.append(bar);
}
if (location.protocol !== 'file:') {
  checkUpdate();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
}
