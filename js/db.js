'use strict';

/* ============================================================
 * 保存まわり（IndexedDB）— docs/design.md 6章のデータ設計
 *   folders / catalogs / cards(CardDef) / owned / assets
 * 画面側（app.js）は Store だけを使う。
 * 画像のURLを保存する項目は作らない（P3）。カードの写真も自分の画像と同じく assets に Blob で保存する（P2）。
 * ============================================================ */

const DB_NAME = 'card-closet';
const DB_VERSION = 6; // v4：推しの設定を入れる prefs を追加／v5：owned に sell・keep を追加（#97。いまは新しく書かない）／v6：枚数の履歴 history を追加（#108）

// 保存時の文字数の上限（長文が入り込まないようにする。P4）
const LIMITS = { name: 40, no: 12, rarity: 12, tag: 40, memo: 200, ruleLabel: 20, rulePrefix: 8, ruleSep: 2, ruleCount: 500, ruleDigits: 4, ruleNoMax: 9999, tagName: 20, source: 40, importRows: 1000, importChars: 100000, stampText: 2, oshiName: 20, oshiCount: 3, oshiCards: 5000, termCustom: 6, assetBytes: 1500000, assetCount: 400, photoCount: 3000, historyCount: 5000, historyMemo: 40, shareCards: 5000, shareRules: 20, shareBytes: 3000000 };
// v0.1 の「ブランド」「部位」は、カードの tags に入れる
const TAG_NAMES = ['ブランド', '部位'];

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const toInt = (v, max = 999) => Math.min(max, Math.max(0, parseInt(v, 10) || 0));
// 参考ページのURL：http / https だけ。文字として保存するだけで、アプリは中身を取得しない（P3）
const URL_MAX = 300;
function safeUrl(v) {
  const t = String(v ?? '').trim();
  if (!t || t.length > URL_MAX) return '';
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch { return ''; }
}
// 写真は画面で style の url(...) に入るので、画像の種類と base64 の文字だけで構成されたものに限る（P2・安全のため）
const PHOTO_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const isPhoto = (p) => typeof p === 'string' && PHOTO_RE.test(p);

/* ---------- 正規化（保存する形に整える。ここに無い項目は捨てる） ---------- */
// 番号ルール（docs/design.md 5.5・6章）：label 20字・prefix 8字・sep 2字・digits 1〜4・1ルール500枚まで
function normRule(r, i) {
  if (!r || typeof r !== 'object') return null;
  const from = Math.min(LIMITS.ruleNoMax, Math.max(1, parseInt(r.from, 10) || 1));
  const to = Math.min(from + LIMITS.ruleCount - 1, LIMITS.ruleNoMax, Math.max(from, parseInt(r.to, 10) || from));
  const rule = {
    id: r.id != null && String(r.id) ? clip(r.id, 40) : 'r' + (i + 1),
    label: clip(r.label, LIMITS.ruleLabel),
    prefix: clip(r.prefix, LIMITS.rulePrefix),
    sep: String(r.sep ?? '').slice(0, LIMITS.ruleSep),
    digits: Math.min(LIMITS.ruleDigits, Math.max(1, parseInt(r.digits, 10) || 2)),
    from,
    to,
  };
  if (typeof r.format === 'string' && r.format.trim()) rule.format = clip(r.format, LIMITS.no * 2);
  return rule;
}

// ルールから作る番号。プレビューも保存も、必ずこの関数を使う（頭の文字＋区切り＋ゼロ埋め）
function ruleNo(rule, n) {
  const num = String(n).padStart(rule.digits, '0');
  return rule.prefix ? rule.prefix + rule.sep + num : num;
}

function ruleNos(rule) {
  const out = [];
  for (let n = rule.from; n <= rule.to; n++) out.push(ruleNo(rule, n));
  return out;
}

// 番号の頭の文字から、当てはまるルールを探す（範囲に入るルールを優先、次に頭の文字が長いもの）
function matchRule(rules, no) {
  no = String(no ?? '').trim();
  let best = null;
  let bestScore = -1;
  for (const r of rules || []) {
    const head = r.prefix ? r.prefix + r.sep : '';
    if (!no.startsWith(head)) continue;
    const rest = no.slice(head.length);
    if (!/^\d+$/.test(rest) || rest.length > LIMITS.ruleDigits) continue;
    const n = parseInt(rest, 10);
    const score = (n >= r.from && n <= r.to ? 1000 : 0) + head.length;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  return best;
}

function normTagNames(t) {
  if (!Array.isArray(t)) return [...TAG_NAMES];
  return t.map((x) => clip(x, LIMITS.tagName)).filter(Boolean).slice(0, 10);
}

function normCatalog(s) {
  const out = {
    id: String(s.id),
    name: clip(s.name, LIMITS.name),
    rules: (Array.isArray(s.rules) ? s.rules : []).map(normRule).filter(Boolean),
    tagNames: normTagNames(s.tagNames),
    total: toInt(s.total),
    createdAt: Number(s.createdAt) || 0,
  };
  if (typeof s.source === 'string' && s.source.trim()) out.source = clip(s.source, LIMITS.source);
  if (s.noBinder === true) out.noBinder = true; // 「バインダーだけ消す」を選んだ印。起動時にバインダーを自動で作らない
  return out;
}

// フォルダ（docs/design.md 5.2・6章）。この段階の選択肢：絵文字12種・単色6色・グラデ6種・ポケット9/4/2/1
const FOLDER_EMOJIS = ['🎀', '⭐', '💖', '👑', '🌸', '🦄', '🍓', '🌙', '⚽', '🎵', '🐱', '💎'];
const FOLDER_COLORS = ['#ffb3d1', '#ffd88a', '#a8e6cf', '#9fd3ff', '#c9b6ff', '#3a2a35'];
const FOLDER_GRADS = 6;
const FOLDER_POCKETS = [9, 4, 2, 1];

const STAMP_SHAPES = ['circle', 'star', 'heart', 'flower'];
const STAMP_COLORS = ['#e0457b', '#f08a24', '#2e9e6b', '#2a7fd4', '#7a55d6', '#3a2a35'];
const COVER_PATTERNS = ['dots', 'stripes', 'check', 'bubbles'];

// シール（Issue #55）。種類＝「かたち-いろ」。絵は js/stickers.js（自作の SVG）。知らない種類は捨てる
const STICKER_SHAPES = ['heart', 'star', 'sparkle', 'ribbon', 'crown', 'note', 'flower', 'cloud', 'moon', 'rainbow', 'dot', 'bubble'];
const STICKER_COLORS = ['pink', 'yellow', 'blue'];
const STICKER_MAX = 50; // 1つのたなに はれる数
const STICKER_SCALE = [0.3, 4];
const isStickerKind = (k) => typeof k === 'string' && STICKER_SHAPES.some((s) => STICKER_COLORS.some((c) => k === `${s}-${c}`));
const stkNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
// 古いデータ（stickers なし）は空。種類が分からないもの・はる場所が分からないものは捨てる。50まい・id の重なりも整える
function normStickers(list) {
  const out = [];
  const ids = new Set();
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || typeof s !== 'object' || !isStickerKind(s.kind) || (s.where !== 'cover' && s.where !== 'inside')) continue;
    let id = clip(s.id, 40) || 'st' + out.length;
    while (ids.has(id)) id += 'x';
    ids.add(id);
    out.push({
      id, kind: s.kind, where: s.where,
      x: Math.round(stkNum(s.x, 0, 1, 0.5) * 1000) / 1000, y: Math.round(stkNum(s.y, 0, 1, 0.5) * 1000) / 1000,
      scale: Math.round(stkNum(s.scale, STICKER_SCALE[0], STICKER_SCALE[1], 1) * 1000) / 1000,
      rot: Math.round((((stkNum(s.rot, -100000, 100000, 0) % 360) + 360) % 360) * 10) / 10,
      z: Math.round(stkNum(s.z, 0, 100000, 0)),
    });
    if (out.length >= STICKER_MAX) break;
  }
  return out;
}

// 棚の中のページの見た目（Issue #65）：folder.inside = { bg, layout, frame }。古いデータ（inside なし）は今の見た目（背景なし・ふつう・ふちなし）
// Issue #96：order＝'auto'（番号順）か 'free'（自由に配置）、pocket＝1ページのマスの数（9 か 4）。古いデータは auto・9
const INSIDE_LAYOUTS = ['list', 'binder'];
const INSIDE_ORDERS = ['auto', 'free', 'qty']; // qty＝枚数が多い順（#108。自由に配置の場所は使わず、詰めて並べる）
const INSIDE_POCKETS = [9, 4];
const INSIDE_FRAMES = ['none', 'white', 'sparkle', 'pastel'];
const INSIDE_DIMS = [0, 15, 30, 50]; // 画像の暗さ（%）。項目のない古いデータは 50（今までの見え方。#110）
function normInside(x, assetIds = null) {
  const src = x && typeof x === 'object' ? x : {};
  const bg = src.bg && typeof src.bg === 'object' ? src.bg : {};
  const base = FOLDER_COLORS.includes(bg.value) ? bg.value : FOLDER_COLORS[0];
  let out = { type: 'none', value: '' };
  if (bg.type === 'color' && FOLDER_COLORS.includes(bg.value)) out = { type: 'color', value: bg.value };
  else if (bg.type === 'gradient') out = { type: 'gradient', value: String(Math.min(FOLDER_GRADS - 1, toInt(bg.value, FOLDER_GRADS - 1))) };
  else if (bg.type === 'pattern') out = { type: 'pattern', value: base, pattern: COVER_PATTERNS.includes(bg.pattern) ? bg.pattern : COVER_PATTERNS[0] };
  else if (bg.type === 'image' && typeof bg.value === 'string' && bg.value && (!assetIds || assetIds.has(bg.value))) out = { type: 'image', value: clip(bg.value, 40) };
  return {
    bg: out,
    layout: INSIDE_LAYOUTS.includes(src.layout) ? src.layout : 'list',
    frame: INSIDE_FRAMES.includes(src.frame) ? src.frame : 'none',
    order: INSIDE_ORDERS.includes(src.order) ? src.order : 'auto',
    pocket: INSIDE_POCKETS.includes(Number(src.pocket)) ? Number(src.pocket) : 9,
    bgDim: typeof src.bgDim === 'number' && INSIDE_DIMS.includes(src.bgDim) ? src.bgDim : 50,
  };
}

// 棚の「全部の枚数」（Issue #72）：folder.goal = { prefix, digits, last }。番号は prefix＋1〜last をゼロ埋め。決めない棚は goal なし
function normGoal(g) {
  if (!g || typeof g !== 'object') return null;
  const last = parseInt(g.last, 10);
  if (!(last >= 1)) return null;
  return {
    prefix: clip(g.prefix, LIMITS.rulePrefix),
    digits: Math.min(LIMITS.ruleDigits, Math.max(1, parseInt(g.digits, 10) || 2)),
    last: Math.min(LIMITS.ruleCount, last),
  };
}
// 全部の番号（番号ルールと同じ作り方：ruleNo）
const goalNos = (g) => (g ? ruleNos({ prefix: g.prefix, sep: '', digits: g.digits, from: 1, to: g.last }) : []);

// 自分の画像の見た目。src＝切り取る前の画像（assets の id）・crop＝位置と大きさ（js/crop.js）。どちらもない古いデータは、そのまま使える
function imageLook(o, has) {
  const out = { type: 'image', value: clip(o.value, 40) };
  if (!has(o.src)) return out;
  const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return { ...out, src: clip(o.src, 40), crop: { z: n(o.crop?.z, 0.01, 5, 1), x: n(o.crop?.x, -5, 5, 0), y: n(o.crop?.y, -5, 5, 0), r: n(o.crop?.r, -180, 180, 0) } };
}

// assetIds を渡したときは、存在しない画像を指すフォルダを既定の見た目に戻す（バックアップの復元用）
function normFolder(f, i = 0, assetIds = null) {
  const ic = f.icon || {};
  const has = (v) => typeof v === 'string' && v && (!assetIds || assetIds.has(v));
  let icon = { type: 'emoji', value: FOLDER_EMOJIS[0] };
  if (ic.type === 'none') icon = { type: 'none', value: '' };
  else if (ic.type === 'emoji' && FOLDER_EMOJIS.includes(ic.value)) icon = { type: 'emoji', value: ic.value };
  else if (ic.type === 'stamp') {
    icon = {
      type: 'stamp', value: '',
      shape: STAMP_SHAPES.includes(ic.shape) ? ic.shape : STAMP_SHAPES[0],
      color: STAMP_COLORS.includes(ic.color) ? ic.color : STAMP_COLORS[0],
      text: Array.from(String(ic.text ?? '').trim()).slice(0, LIMITS.stampText).join(''),
    };
  } else if (ic.type === 'image' && has(ic.value)) icon = imageLook(ic, has);
  const cv = f.cover || {};
  const base = FOLDER_COLORS.includes(cv.value) ? cv.value : FOLDER_COLORS[0];
  let cover = { type: 'color', value: base };
  if (cv.type === 'gradient') cover = { type: 'gradient', value: String(Math.min(FOLDER_GRADS - 1, toInt(cv.value, FOLDER_GRADS - 1))) };
  else if (cv.type === 'pattern') cover = { type: 'pattern', value: base, pattern: COVER_PATTERNS.includes(cv.pattern) ? cv.pattern : COVER_PATTERNS[0] };
  else if (cv.type === 'image' && has(cv.value)) cover = imageLook(cv, has);
  const goal = normGoal(f.goal);
  return {
    id: String(f.id),
    name: clip(f.name, LIMITS.name),
    ...(goal ? { goal } : {}),
    order: Number.isFinite(f.order) ? f.order : i,
    icon,
    cover,
    pocketsPerPage: FOLDER_POCKETS.includes(Number(f.pocketsPerPage)) ? Number(f.pocketsPerPage) : 9,
    catalogIds: [...new Set((Array.isArray(f.catalogIds) ? f.catalogIds : []).map(String))].slice(0, 100),
    stickers: normStickers(f.stickers),
    inside: normInside(f.inside, assetIds),
    createdAt: Number(f.createdAt) || 0,
  };
}

/* ---------- 推し（Issue #31）：名前・色・画像（assets の id）。3人まで。prefs の { key: 'oshi' } に1件で持つ ---------- */
// 色は自作の12色（特定の作品の色の組み合わせではない）。自由に選んだ色も #rrggbb なら使える
const OSHI_COLORS = ['#ff6fae', '#ff7a7a', '#ff9f4a', '#ffd84a', '#9bd84a', '#3cb48a', '#3cc4d0', '#4a9bff', '#7a6bff', '#b46bff', '#8a6a55', '#4a4a5a'];
const HEX_RE = /^#[0-9a-f]{6}$/i;
// assetIds を渡したときは、存在しない画像を「画像なし」にする（バックアップの復元用）
function normOshi(o, assetIds = null) {
  const src = o && typeof o === 'object' ? o : {};
  const seen = new Set();
  const list = [];
  for (const x of Array.isArray(src.list) ? src.list : []) {
    if (!x || typeof x.id !== 'string' || !x.id || seen.has(x.id) || list.length >= LIMITS.oshiCount) continue;
    const name = Array.from(String(x.name ?? '').trim()).slice(0, LIMITS.oshiName).join('');
    if (!name) continue;
    seen.add(x.id);
    const img = typeof x.image === 'string' && x.image && (!assetIds || assetIds.has(x.image)) ? clip(x.image, 40) : '';
    // 推しのカードの印（Issue #33）：カードの id の並び。古いデータには無いので空にする。推しを消せば印も一緒に消える
    const cs = [...new Set((Array.isArray(x.cards) ? x.cards : []).filter((v) => typeof v === 'string' && v).map((v) => clip(v, 60)))].slice(0, LIMITS.oshiCards);
    list.push({ id: clip(x.id, 40), name, color: HEX_RE.test(x.color) ? x.color.toLowerCase() : OSHI_COLORS[0], image: img, cards: cs });
  }
  return { list, selected: list.some((x) => x.id === src.selected) ? src.selected : '' };
}

// 存在しないカードの印を外す（バックアップの復元用）
function dropUnknownMarks(o, cardIds) {
  return { ...o, list: o.list.map((x) => ({ ...x, cards: x.cards.filter((id) => cardIds.has(id)) })) };
}

/* ---------- カードのまとまりの呼び方（Issue #36）：prefs の { key: 'term' } に1件。端末内だけ・共有ファイルには入れない ---------- */
const TERM_WORDS = { season: 'シーズン', dan: '弾', series: 'シリーズ', pack: 'パック' };
function normTerm(t) {
  const src = t && typeof t === 'object' ? t : {};
  const custom = Array.from(String(src.custom ?? '').trim()).slice(0, LIMITS.termCustom).join('');
  if (src.kind === 'custom' && custom) return { kind: 'custom', custom };
  return { kind: Object.hasOwn(TERM_WORDS, src.kind) ? src.kind : 'season', custom };
}

/* ---------- 画面のモード（Issue #44）：prefs の { key: 'mode' } に1件。'easy'（かんたん・はじめ）か 'detail'（くわしい）。 ---------- */
const MODES = ['easy', 'detail'];
// 保存されていない・読めないときは null（呼ぶ側で、はじめの かんたんモード にする）
const normMode = (m) => (MODES.includes(m) ? m : null);

/* ---------- 棚の中の見かた（Issue #64）：prefs の { key: 'view' } に1件。並べ替えと表示の大きさ。棚ごとではなくアプリ全体 ---------- */
const VIEW_SORTS = ['added', 'no', 'name', 'rarity', 'qty'];
const VIEW_SIZES = ['large', 'small'];
// 保存がない・読めないときは初期値（追加順・昇順・大）
function normView(v) {
  const src = v && typeof v === 'object' ? v : {};
  return {
    sort: VIEW_SORTS.includes(src.sort) ? src.sort : 'added',
    dir: src.dir === 'desc' ? 'desc' : 'asc',
    size: VIEW_SIZES.includes(src.size) ? src.size : 'large',
  };
}

/* ---------- 自分の見た目（Issue #99）：prefs の { key: 'look' } に1件。アプリのアイコン（512px・180px の PNG）とマイ棚のヘッダー画像。assets の id を持つ。共有ファイルには入れない ---------- */
function normLook(l, ids) {
  const src = l && typeof l === 'object' ? l : {};
  const ok = (v) => typeof v === 'string' && v && v.length <= 40 && (!ids || ids.has(v));
  const icon = ok(src.icon512) && ok(src.icon180);
  return { icon512: icon ? src.icon512 : '', icon180: icon ? src.icon180 : '', header: ok(src.header) ? src.header : '' };
}

/* ---------- テーマ（Issue #76）：prefs の { key: 'theme' } に1件。色（#rrggbb）・上のバーの見た目・追加の演出。共有ファイルには入れない ---------- */
// 色の名前は自作（特定の作品を思わせない）。8色。推しの色（#rrggbb）と同じ値を共有する
const THEME_COLORS = [
  { id: 'pink', name: 'ピンク', color: '#ff6fae' }, { id: 'lavender', name: 'ラベンダー', color: '#a98bff' },
  { id: 'mint', name: 'ミント', color: '#3cb48a' }, { id: 'sky', name: 'スカイ', color: '#4aa8ff' },
  { id: 'lemon', name: 'レモン', color: '#ffd84a' }, { id: 'coral', name: 'コーラル', color: '#ff7a6b' },
  { id: 'mono', name: 'モノトーン', color: '#4a4a5a' }, { id: 'midnight', name: 'ミッドナイト', color: '#2b3a67' },
];
const THEME_BARS = ['gradient', 'solid', 'dots', 'stripes', 'check', 'bubbles'];
// 保存がない・読めないときは、今までの見た目（ピンク・グラデーション・演出オン）
function normTheme(t) {
  const src = t && typeof t === 'object' ? t : {};
  return {
    color: HEX_RE.test(src.color) ? src.color.toLowerCase() : THEME_COLORS[0].color,
    bar: THEME_BARS.includes(src.bar) ? src.bar : 'gradient',
    fx: src.fx !== false,
  };
}

/* ---------- 自分の画像（assets）：Blob で保存。種類は png / jpeg / webp / gif だけ（SVG は不可） ---------- */
// sample＝持っていないカードの「みほん画像」（自分で保存した画像。端末の中だけ。Issue #46）
const ASSET_KINDS = ['icon', 'cover', 'photo', 'oshi', 'sample', 'appicon', 'header'];
const ASSET_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

// 先頭のバイトが宣言した種類と合っているか（SVG などを画像のふりで入れられないように）
function sniffMime(b) {
  const at = (i, s) => s.every((x, k) => b[i + k] === x);
  if (b.length < 12) return '';
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return '';
}

// バックアップの画像（{id, kind, data: dataURL}）を確かめて Blob にする。合わなければ null
function assetFromBackup(a) {
  if (!a || typeof a.id !== 'string' || !a.id || a.id.length > 40 || !ASSET_KINDS.includes(a.kind)) return null;
  if (!isPhoto(a.data)) return null;
  const mime = a.data.slice(5, a.data.indexOf(';'));
  const b64 = a.data.slice(a.data.indexOf(',') + 1);
  if (Math.floor(b64.length * 3 / 4) > LIMITS.assetBytes) return null;
  try {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    if (sniffMime(bytes) !== mime) return null;
    return { id: a.id, kind: a.kind, blob: new Blob([bytes], { type: mime }) };
  } catch { return null; }
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function normCardDef(c) {
  const tags = c.tags && typeof c.tags === 'object' ? c.tags : {};
  const refPageUrl = safeUrl(c.refPageUrl);
  const def = {
    id: String(c.id),
    catalogId: String(c.catalogId ?? ''),
    no: clip(c.no, LIMITS.no),
    name: clip(c.name, LIMITS.name),
    rarity: clip(c.rarity, LIMITS.rarity),
    tags: {
      [TAG_NAMES[0]]: clip(tags[TAG_NAMES[0]], LIMITS.tag),
      [TAG_NAMES[1]]: clip(tags[TAG_NAMES[1]], LIMITS.tag),
    },
    createdAt: Number(c.createdAt) || 0,
  };
  if (refPageUrl) def.refPageUrl = refPageUrl;
  return def;
}

// 共有ファイル用の形：番号・名前・レアリティ・タグだけ。参考ページのURL・写真・メモは入れない（docs/design.md 6章）
function toShareCard(def) {
  const d = normCardDef(def);
  return { no: d.no, name: d.name, rarity: d.rarity, tags: d.tags };
}

// カタログの共有ファイル（kind: 'catalog-share'）。入れてよい項目だけを1つずつ書き出す（ホワイトリスト）。
// source・写真・メモ・参考ページURL・所持データ・自分の画像・id は、項目を足しても自動では入らない（docs/design.md 6章）
const SHARE_KIND = 'catalog-share';
function toShareCatalog(catalog, defs) {
  const c = normCatalog(catalog);
  return {
    app: 'card-closet',
    kind: SHARE_KIND,
    version: 1,
    catalog: {
      name: c.name,
      tagNames: c.tagNames,
      rules: c.rules.map((r) => ({ label: r.label, prefix: r.prefix, sep: r.sep, digits: r.digits, from: r.from, to: r.to })),
      cards: defs.map(toShareCard),
    },
  };
}

// 共有ファイルを読み込める形にする。中身は信用せず、上限と形を確かめ、知らない項目は捨てる。
// 戻り値：{ catalog, cards }（id は新しく振る。所持データは作らない）／{ error: 'backup' | 'invalid' }
function parseShare(data, newId) {
  if (!data || typeof data !== 'object' || data.app !== 'card-closet') return { error: 'invalid' };
  if (data.kind !== SHARE_KIND) {
    const isBackup = data.kind === undefined && (Array.isArray(data.catalogs) || Array.isArray(data.sets));
    return { error: isBackup ? 'backup' : 'invalid' };
  }
  const src = data.catalog;
  if (!src || typeof src !== 'object' || !Array.isArray(src.cards)) return { error: 'invalid' };
  const catalogId = newId();
  const now = Date.now();
  const rules = (Array.isArray(src.rules) ? src.rules : []).slice(0, LIMITS.shareRules)
    .map((r, i) => (r && typeof r === 'object' ? normRule({ label: r.label, prefix: r.prefix, sep: r.sep, digits: r.digits, from: r.from, to: r.to, id: newId() }, i) : null))
    .filter(Boolean);
  const seen = new Set();
  const cards = [];
  for (const c of src.cards.slice(0, LIMITS.shareCards)) {
    if (!c || typeof c !== 'object') continue;
    const t = c.tags && typeof c.tags === 'object' ? c.tags : {};
    const d = normCardDef({ id: newId(), catalogId, no: c.no, name: c.name, rarity: c.rarity, tags: { [TAG_NAMES[0]]: t[TAG_NAMES[0]], [TAG_NAMES[1]]: t[TAG_NAMES[1]] }, createdAt: now });
    if (!d.no || seen.has(d.no)) continue;
    seen.add(d.no);
    cards.push(d);
  }
  const catalog = normCatalog({ id: catalogId, name: clip(src.name, LIMITS.name) || '共有されたカタログ', rules, tagNames: src.tagNames, total: cards.length, createdAt: now });
  return { catalog, cards };
}

// 写真は assets の id（文字列）で持つ。古い形（dataURL）は keepLegacy のときだけ通す（Blob への変換の前段階）
const photoId = (p) => (typeof p === 'string' && p.length > 0 && p.length <= 40 && !p.includes(':') ? p : null);
const normPos = (p) => (Number.isInteger(p) && p >= 0 && p < 100000 ? p : null); // 棚の中で「自由に配置」した場所（通し番号。Issue #96）。古いデータは null
// 手元に残す枚数（Issue #97）。null＝決めていない（1枚として数える）。古いデータには無いので null
const normKeep = (k) => (k == null || k === '' || !Number.isFinite(Number(k)) ? null : toInt(k));
function normOwned(o, keepLegacy = false) {
  return {
    cardId: String(o.cardId),
    qty: toInt(o.qty),
    wish: !!o.wish,
    trade: !!o.trade,
    sell: !!o.sell, // 「売る」の印（Issue #97）。古いデータには無いので false
    keep: normKeep(o.keep),
    photo: photoId(o.photo) || (keepLegacy && isPhoto(o.photo) ? o.photo : null),
    sample: photoId(o.sample), // みほん画像（assets の id）。写真（photo）とは別の項目。古いデータにはないので null
    memo: clip(o.memo, LIMITS.memo),
    pos: normPos(o.pos),
    updatedAt: Number(o.updatedAt) || 0,
  };
}

// 枚数の履歴（Issue #108）。1件＝{ id, cardId, setId, at, from, to, reason, memo }。カードを消したときは no・name・gone を写して残す。
// 減らす理由は利用者が選ぶ。増えたときの理由は自動。メモは40字まで（長文は入れない。P4）
const REASONS_DOWN = ['交換した', '売った', 'あげた', 'なくした', 'まちがいを直した', 'その他'];
const REASONS_UP = ['撮って追加', '＋で追加', 'まとめて追加'];
function normHistory(h) {
  if (!h || typeof h !== 'object' || h.id == null || h.cardId == null) return null;
  const reason = [...REASONS_DOWN, ...REASONS_UP].includes(h.reason) ? h.reason : 'その他';
  const out = { id: clip(h.id, 40), cardId: String(h.cardId), setId: String(h.setId ?? ''), at: Number(h.at) || 0, from: toInt(h.from), to: toInt(h.to), reason, memo: clip(h.memo, LIMITS.historyMemo) };
  if (h.gone === true) { out.gone = true; out.no = clip(h.no, LIMITS.no); out.name = clip(h.name, LIMITS.name); }
  return out.id ? out : null;
}

/* ---------- 古い形（v0.1：弾・カード）→ 新しい形 ---------- */
function convertLegacy(sets, cards) {
  const catalogs = (sets || []).filter((s) => s && s.id != null).map(normCatalog);
  const defs = [];
  const owned = [];
  for (const c of (cards || []).filter((x) => x && x.id != null)) {
    defs.push(normCardDef({
      id: c.id, catalogId: c.setId, no: c.no, name: c.name, rarity: c.rarity,
      tags: { [TAG_NAMES[0]]: c.brand, [TAG_NAMES[1]]: c.category }, createdAt: c.createdAt,
    }));
    owned.push(normOwned({
      cardId: c.id, qty: c.qty, wish: c.wish, photo: c.photo, memo: c.memo, updatedAt: c.updatedAt,
    }, true));
  }
  return { catalogs, cards: defs, owned };
}

/* ---------- 画面用の形（弾・カード）との行き来 ---------- */
function toView(def, o) {
  o = o || {};
  return {
    id: def.id,
    setId: def.catalogId,
    no: def.no,
    name: def.name,
    rarity: def.rarity,
    brand: def.tags?.[TAG_NAMES[0]] || '',
    category: def.tags?.[TAG_NAMES[1]] || '',
    qty: o.qty || 0,
    wish: !!o.wish,
    trade: !!o.trade,
    sell: !!o.sell,
    keep: normKeep(o.keep),
    memo: o.memo || '',
    photo: o.photo || null,
    sample: o.sample || null,
    pos: normPos(o.pos),
    refPageUrl: def.refPageUrl || '',
    createdAt: def.createdAt,
    updatedAt: o.updatedAt || 0,
  };
}

function fromView(v) {
  return {
    def: normCardDef({
      id: v.id, catalogId: v.setId, no: v.no, name: v.name, rarity: v.rarity,
      tags: { [TAG_NAMES[0]]: v.brand, [TAG_NAMES[1]]: v.category }, createdAt: v.createdAt, refPageUrl: v.refPageUrl,
    }),
    owned: normOwned({
      cardId: v.id, qty: v.qty, wish: v.wish, trade: v.trade, sell: v.sell, keep: v.keep, photo: v.photo, sample: v.sample, memo: v.memo, pos: v.pos, updatedAt: v.updatedAt,
    }),
  };
}

const toSetView = (c) => ({ id: c.id, name: c.name, total: c.total || 0, createdAt: c.createdAt, rules: c.rules || [], noBinder: c.noBinder === true });

/* ---------- IndexedDB ---------- */
const STORES = { folders: 'id', catalogs: 'id', cards: 'id', owned: 'cardId', assets: 'id', prefs: 'key', history: 'id' }; // history は最後（exportData が順番で受け取る）

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const d = req.result;
      const t = req.transaction;
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
      }
      // v1（sets / cards）からの変換。アップグレードの途中で行うので、1回だけ・全部か無しで終わる
      if (ev.oldVersion >= 1 && d.objectStoreNames.contains('sets')) {
        const sReq = t.objectStore('sets').getAll();
        sReq.onsuccess = () => {
          const cReq = t.objectStore('cards').getAll();
          cReq.onsuccess = () => {
            const conv = convertLegacy(sReq.result, cReq.result);
            t.objectStore('cards').clear();
            for (const c of conv.cards) t.objectStore('cards').put(c);
            for (const c of conv.catalogs) t.objectStore('catalogs').put(c);
            for (const o of conv.owned) t.objectStore('owned').put(o);
            d.deleteObjectStore('sets');
            migratePhotos(t);
          };
        };
      } else if (ev.oldVersion === 2) migratePhotos(t);
      // v3・v4 → v5：持っているカードに sell・keep の項目を足す（すでにある値は変えない）。読むときも同じ整え方をするので、途中で失敗しても壊れない
      // v5 → v6：履歴（history）は空で始まる（上の createObjectStore）。trade・sell・keep は消さずに残す（読み捨て）
      if (ev.oldVersion >= 3 && ev.oldVersion < 5) {
        const os = t.objectStore('owned');
        const r = os.getAll();
        r.onsuccess = () => { for (const o of r.result) os.put({ ...o, sell: !!o.sell, keep: normKeep(o.keep) }); };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// v2 までの写真（dataURL）を assets の Blob に変える。1枚ずつ確かめ、変換できない写真は「写真なし」にするだけで、
// ほかのデータには触らない。アップグレードの途中で行うので、全部か無しで終わる
function migratePhotos(t) {
  const os = t.objectStore('owned');
  const as = t.objectStore('assets');
  const req = os.getAll();
  req.onsuccess = () => {
    let n = 0;
    for (const o of req.result) {
      if (typeof o.photo !== 'string' || !o.photo.includes(':')) continue;
      const a = assetFromBackup({ id: 'pm' + ++n, kind: 'photo', data: o.photo });
      if (a) as.put(a);
      os.put({ ...o, photo: a ? a.id : null });
    }
  };
}

let db;

// fn(stores) に、指定したストアをまとめて渡す。1つのトランザクションで書く
function tx(names, mode, fn) {
  names = [].concat(names);
  return new Promise((resolve, reject) => {
    const t = db.transaction(names, mode);
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]));
    const r = fn(stores);
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// どのフォルダ・どのカードからも使われていない画像を消す（folders・owned・assets を含むトランザクションの中で呼ぶ）
function pruneAssets(s) {
  const fReq = s.folders.getAll();
  fReq.onsuccess = () => {
    const used = new Set();
    for (const f of fReq.result) {
      if (f.icon?.type === 'image') { used.add(f.icon.value); used.add(f.icon.src); }
      if (f.cover?.type === 'image') { used.add(f.cover.value); used.add(f.cover.src); }
      if (f.inside?.bg?.type === 'image') used.add(f.inside.bg.value);
    }
    const oReq = s.owned.getAll();
    oReq.onsuccess = () => {
      for (const o of oReq.result) { if (o.photo) used.add(o.photo); if (o.sample) used.add(o.sample); }
      const pReq = s.prefs.get('oshi');
      pReq.onsuccess = () => {
        for (const x of pReq.result?.list || []) if (x.image) used.add(x.image);
        const lReq = s.prefs.get('look');
        lReq.onsuccess = () => {
          const l = lReq.result || {};
          for (const k of [l.icon512, l.icon180, l.header]) if (k) used.add(k);
          const kReq = s.assets.getAllKeys();
          kReq.onsuccess = () => { for (const k of kReq.result) if (!used.has(k)) s.assets.delete(k); };
        };
      };
    };
  };
}

// 画面から渡された Blob が、保存してよい画像か（種類・大きさ）
const okBlob = (a) => a && ASSET_KINDS.includes(a.kind) && a.blob instanceof Blob && ASSET_MIME.includes(a.blob.type) && a.blob.size <= LIMITS.assetBytes;

const getAll = (name) => tx(name, 'readonly', (s) => s[name].getAll());

// バックアップの所持データの写真をそろえる。確かめ済みの assets にある id はそのまま使い、
// 古い形（dataURL）はここで確かめて Blob にする。合わないものは写真なしにする
function resolvePhotos(owned, assets) {
  const all = [...assets];
  const photoIds = new Set(assets.filter((a) => a.kind === 'photo').map((a) => a.id));
  let skipped = 0;
  let n = 0;
  const out = owned.map((o) => {
    if (!o.photo || photoIds.has(o.photo)) return o;
    if (isPhoto(o.photo)) {
      const a = photoIds.size < LIMITS.photoCount ? assetFromBackup({ id: 'pb' + ++n, kind: 'photo', data: o.photo }) : null;
      if (a) { all.push(a); photoIds.add(a.id); return { ...o, photo: a.id }; }
      skipped++;
    }
    return { ...o, photo: null };
  });
  return { owned: out, assets: all, skipped };
}

const Store = {
  LIMITS,
  convertLegacy,
  safeUrl,
  toShareCard,
  parseShare,
  normRule,
  ruleNo,
  ruleNos,
  normGoal,
  goalNos,
  matchRule,

  async open() { db = await openDB(); },

  FOLDER_EMOJIS, FOLDER_COLORS, FOLDER_GRADS, FOLDER_POCKETS, STAMP_SHAPES, STAMP_COLORS, COVER_PATTERNS, STICKER_SHAPES, STICKER_COLORS, STICKER_MAX, STICKER_SCALE, isStickerKind, ASSET_MIME,

  // 画面用の { sets, cards, folders } を返す
  async load() {
    const [catalogs, defs, owned, folders, assets, prefs, hist] = await Promise.all([getAll('catalogs'), getAll('cards'), getAll('owned'), getAll('folders'), getAll('assets'), getAll('prefs'), getAll('history')]);
    const om = new Map(owned.map((o) => [o.cardId, o]));
    return {
      sets: catalogs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map(toSetView),
      cards: defs.map((d) => toView(d, om.get(d.id))),
      folders: folders.map((f, i) => normFolder(f, i)).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
      assets,
      history: hist.map(normHistory).filter(Boolean).sort((a, b) => b.at - a.at),
      oshi: normOshi(prefs.find((p) => p.key === 'oshi')),
      term: normTerm(prefs.find((p) => p.key === 'term')),
      mode: normMode(prefs.find((p) => p.key === 'mode')?.value),
      view: normView(prefs.find((p) => p.key === 'view')),
      theme: normTheme(prefs.find((p) => p.key === 'theme')),
      look: normLook(prefs.find((p) => p.key === 'look'), new Set(assets.map((a) => a.id))),
    };
  },

  THEME_COLORS, THEME_BARS,
  async saveTheme(theme) {
    const d = normTheme(theme);
    await tx(['prefs'], 'readwrite', (s) => s.prefs.put({ key: 'theme', ...d }));
    return d;
  },

  // 自分の見た目と、新しく作った画像（{id, kind:'appicon'|'header', blob}）を1回で保存する。使われなくなった画像は消す
  async saveLook(look, newAssets = []) {
    const d = normLook(look);
    await tx(['folders', 'assets', 'owned', 'prefs'], 'readwrite', (s) => {
      for (const a of newAssets) if (okBlob(a) && (a.kind === 'appicon' || a.kind === 'header')) s.assets.put({ id: String(a.id), kind: a.kind, blob: a.blob });
      s.prefs.put({ key: 'look', ...d });
      pruneAssets(s);
    });
    return d;
  },

  async saveView(view) {
    const d = normView(view);
    await tx(['prefs'], 'readwrite', (s) => s.prefs.put({ key: 'view', ...d }));
    return d;
  },

  TERM_WORDS,

  async saveMode(mode) {
    const m = normMode(mode) || 'easy';
    await tx(['prefs'], 'readwrite', (s) => s.prefs.put({ key: 'mode', value: m }));
    return m;
  },

  async saveTerm(term) {
    const d = normTerm(term);
    await tx(['prefs'], 'readwrite', (s) => s.prefs.put({ key: 'term', ...d }));
    return d;
  },

  async loadAssets() { return getAll('assets'); },

  OSHI_COLORS,

  // 推しの設定と、新しく選んだ画像（{id, kind:'oshi', blob}）を1回で保存する。使われなくなった画像は消す
  async saveOshi(oshi, newAssets = []) {
    const d = normOshi(oshi);
    await tx(['folders', 'assets', 'owned', 'prefs'], 'readwrite', (s) => {
      for (const a of newAssets) if (okBlob(a) && a.kind === 'oshi') s.assets.put({ id: String(a.id), kind: 'oshi', blob: a.blob });
      s.prefs.put({ key: 'oshi', ...d });
      pruneAssets(s);
    });
    return d;
  },

  // newAssets＝このフォルダで新しく選んだ自分の画像（{id, kind, blob}）。フォルダと一緒に1回で保存し、
  // どのフォルダからも使われなくなった画像は消す
  async saveFolder(f, newAssets = []) {
    const d = normFolder(f);
    await tx(['folders', 'assets', 'owned', 'prefs'], 'readwrite', (s) => {
      for (const a of newAssets) if (okBlob(a)) s.assets.put({ id: String(a.id), kind: a.kind, blob: a.blob });
      s.folders.put(d);
      pruneAssets(s);
    });
    return d;
  },

  // フォルダを消す。withSets が true なら、このフォルダにだけ入っている弾（と中のカード・持っている枚数・写真）も消す。
  // false なら弾とカードは残し、どこにも入らなくなる弾に noBinder の印を付ける（起動時にバインダーを作り直さない）。
  // 他のバインダーにも入っている弾は、どちらでも消さない。使われなくなった画像は消す
  async deleteFolder(id, withSets = false) {
    await tx(['folders', 'catalogs', 'cards', 'owned', 'assets', 'prefs'], 'readwrite', (s) => {
      const fReq = s.folders.getAll();
      fReq.onsuccess = () => {
        const me = fReq.result.find((f) => f.id === id);
        s.folders.delete(id);
        const other = new Set(fReq.result.filter((f) => f.id !== id).flatMap((f) => f.catalogIds || []));
        const alone = (me?.catalogIds || []).filter((c) => !other.has(c));
        if (withSets) {
          const cReq = s.cards.getAll();
          cReq.onsuccess = () => {
            for (const d of cReq.result) if (alone.includes(d.catalogId)) { s.cards.delete(d.id); s.owned.delete(d.id); }
            pruneAssets(s); // 写真は owned が消えたあと、使われなくなったものとして消える
          };
          for (const c of alone) s.catalogs.delete(c);
        } else {
          for (const c of alone) {
            const r = s.catalogs.get(c);
            r.onsuccess = () => { if (r.result) s.catalogs.put({ ...r.result, noBinder: true }); };
          }
          pruneAssets(s);
        }
      };
    });
  },

  async saveSet(set) {
    return (await this.saveSetWithCards(set, [])).set;
  },

  // カタログと、ルールから作ったカード（画面用の形）を1回で保存する。全部か無しで終わる
  async saveSetWithCards(set, views) {
    // 画面は tagNames などを持たないので、保存済みのカタログから引き継ぐ
    let c;
    const saved = [];
    await tx(['catalogs', 'cards', 'owned'], 'readwrite', (s) => {
      const req = s.catalogs.get(String(set.id));
      req.onsuccess = () => {
        const old = req.result || {};
        c = normCatalog({ ...old, ...set, rules: set.rules ?? old.rules, tagNames: set.tagNames ?? old.tagNames, source: set.source ?? old.source });
        s.catalogs.put(c);
        for (const v of views) {
          const { def, owned } = fromView(v);
          s.cards.put(def);
          s.owned.put(owned);
          saved.push(toView(def, owned));
        }
      };
      return req;
    });
    return { set: toSetView(c), cards: saved };
  },

  // 弾を消す。中のカードは未分類に移す
  async deleteSet(id) {
    await tx(['catalogs', 'cards', 'folders'], 'readwrite', (s) => {
      const req = s.cards.getAll();
      req.onsuccess = () => {
        for (const d of req.result) if (d.catalogId === id) s.cards.put({ ...d, catalogId: '' });
      };
      const fReq = s.folders.getAll();
      fReq.onsuccess = () => {
        for (const f of fReq.result) if (f.catalogIds?.includes(id)) s.folders.put({ ...f, catalogIds: f.catalogIds.filter((x) => x !== id) });
      };
      return s.catalogs.delete(id);
    });
  },

  // newPhoto＝新しく選んだ写真（{id, blob}）。保存と同時に assets へ入れ、使われなくなった写真は消す
  // newSample＝新しく選んだ みほん画像（{id, blob}）。写真とは別に kind: 'sample' で保存する
  async saveCard(view, newPhoto = null, newSample = null, entry = null) {
    const { def, owned } = fromView(view);
    const photo = newPhoto ? { id: String(newPhoto.id), kind: 'photo', blob: newPhoto.blob } : null;
    if (photo && !okBlob(photo)) throw new Error('写真を保存できませんでした');
    if (photo) owned.photo = photo.id;
    const sample = newSample ? { id: String(newSample.id), kind: 'sample', blob: newSample.blob } : null;
    if (sample && !okBlob(sample)) throw new Error('みほん画像を保存できませんでした');
    if (sample) owned.sample = sample.id;
    const h = normHistory(entry);
    await tx(['cards', 'owned', 'assets', 'folders', 'prefs', 'history'], 'readwrite', (s) => {
      if (h) s.history.put(h);
      if (photo) s.assets.put(photo);
      if (sample) s.assets.put(sample);
      s.owned.put(owned);
      s.cards.put(def);
      pruneAssets(s);
    });
    return toView(def, owned);
  },

  // 「自由に配置」の場所をまとめて保存する（[[cardId, pos|null], …]）。持っていないカードの記録は作らない
  async savePositions(entries) {
    await tx(['owned'], 'readwrite', (s) => {
      for (const [id, pos] of entries) {
        const r = s.owned.get(id);
        r.onsuccess = () => { if (r.result) s.owned.put({ ...r.result, pos: normPos(pos) }); };
      }
    });
  },

  // カードを消す。そのカードの履歴は残し、番号・名前を写しておく（「削除したカード」。Issue #108）。写した履歴を返す
  async deleteCard(id) {
    const copied = [];
    await tx(['cards', 'owned', 'assets', 'folders', 'prefs', 'history'], 'readwrite', (s) => {
      const dReq = s.cards.get(id);
      dReq.onsuccess = () => {
        const d = dReq.result;
        const hReq = s.history.getAll();
        hReq.onsuccess = () => {
          for (const h of hReq.result) {
            if (h.cardId !== id) continue;
            const n = normHistory({ ...h, gone: true, no: d?.no, name: d?.name });
            if (n) { s.history.put(n); copied.push(n); }
          }
        };
      };
      s.owned.delete(id); s.cards.delete(id);
      pruneAssets(s);
    });
    return copied;
  },

  // 履歴を1件消す（まちがえて記録したとき・「元に戻す」のとき。枚数は変えない）
  async deleteHistory(id) { await tx(['history'], 'readwrite', (s) => s.history.delete(id)); },
  REASONS_DOWN, REASONS_UP,

  async wipe() {
    await tx(Object.keys(STORES), 'readwrite', (s) => { for (const st of Object.values(s)) st.clear(); });
  },

  // バックアップ用。写真（所持データ）と自分の画像を含む本人用の全データ。画像は dataURL にして入れる
  async exportData() {
    const [folders, catalogs, cards, owned, assets, prefs, hist] = await Promise.all(Object.keys(STORES).map(getAll));
    const imgs = await Promise.all(assets.map(async (a) => ({ id: a.id, kind: a.kind, data: await blobToDataUrl(a.blob) })));
    return { app: 'card-closet', version: 3, exportedAt: new Date().toISOString(), folders, catalogs, cards, owned, assets: imgs, history: hist.map(normHistory).filter(Boolean), oshi: normOshi(prefs.find((p) => p.key === 'oshi')), term: normTerm(prefs.find((p) => p.key === 'term')), mode: normMode(prefs.find((p) => p.key === 'mode')?.value), view: normView(prefs.find((p) => p.key === 'view')), theme: normTheme(prefs.find((p) => p.key === 'theme')), look: normLook(prefs.find((p) => p.key === 'look')) };
  },

  // カタログ1つ分の共有ファイルの中身（文字情報だけ）
  async exportShare(catalogId) {
    const [catalogs, cards] = await Promise.all([getAll('catalogs'), getAll('cards')]);
    const c = catalogs.find((x) => x.id === catalogId);
    if (!c) return null;
    return toShareCatalog(c, cards.filter((d) => d.catalogId === catalogId).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.no).localeCompare(String(b.no), 'ja', { numeric: true })));
  },

  // parseShare の結果を新しいカタログとして足す（既存のデータには触らない）。所持データは作らない
  async addShared(p) {
    await tx(['catalogs', 'cards'], 'readwrite', (s) => {
      s.catalogs.put(p.catalog);
      for (const c of p.cards) s.cards.put(c);
    });
  },

  // バックアップを読み込める形に直す（新旧どちらも）。読めなければ null
  parseBackup(data) {
    if (!data || data.app !== 'card-closet') return null;
    if (Array.isArray(data.sets) && Array.isArray(data.cards)) {
      const conv = convertLegacy(data.sets, data.cards);
      const r = resolvePhotos(conv.owned, []);
      return { ...conv, owned: r.owned, history: [], folders: [], assets: r.assets, skippedAssets: r.skipped, oshi: normOshi(null), term: normTerm(null), mode: null, theme: normTheme(null), look: normLook(null) };
    }
    if (Array.isArray(data.catalogs) && Array.isArray(data.cards) && Array.isArray(data.owned)) {
      // 画像は1枚ずつ確かめる。合わないもの（種類・大きさ・中身）は読み込まずに捨て、数だけ知らせる
      const rawAssets = Array.isArray(data.assets) ? data.assets : [];
      const assets = [];
      const count = { photo: 0, other: 0 };
      for (const a of rawAssets) {
        const group = a && (a.kind === 'photo' || a.kind === 'sample') ? 'photo' : 'other';
        if (count[group] >= (group === 'photo' ? LIMITS.photoCount : LIMITS.assetCount)) continue;
        const ok = assetFromBackup(a);
        if (ok && !assets.some((x) => x.id === ok.id)) { assets.push(ok); count[group]++; }
      }
      const r = resolvePhotos(data.owned.filter((x) => x && x.cardId != null).map((o) => normOwned(o, true)), assets);
      const ids = new Set(r.assets.filter((a) => a.kind !== 'photo' && a.kind !== 'sample').map((a) => a.id));
      const sampleIds = new Set(r.assets.filter((a) => a.kind === 'sample').map((a) => a.id));
      return {
        history: (Array.isArray(data.history) ? data.history : []).map(normHistory).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, LIMITS.historyCount),
        assets: r.assets,
        skippedAssets: rawAssets.length - assets.length + r.skipped,
        catalogs: data.catalogs.filter((x) => x && x.id != null).map(normCatalog),
        cards: data.cards.filter((x) => x && x.id != null).map(normCardDef),
        owned: r.owned.map((o) => (o.sample && !sampleIds.has(o.sample) ? { ...o, sample: null } : o)), // 画像が確かめられなかったみほん画像は外す
        folders: (Array.isArray(data.folders) ? data.folders : []).filter((f) => f && typeof f.id === 'string').map((f, i) => normFolder(f, i, ids)),
        oshi: dropUnknownMarks(normOshi(data.oshi, ids), new Set(data.cards.filter((x) => x && x.id != null).map((x) => String(x.id)))),
        term: normTerm(data.term),
        mode: normMode(data.mode),
        view: normView(data.view),
        theme: normTheme(data.theme),
        look: normLook(data.look, new Set(assets.filter((a) => a.kind === 'appicon' || a.kind === 'header').map((a) => a.id))),
      };
    }
    return null;
  },

  // parseBackup の結果で、今のデータをすべて置き換える
  async replaceAll(b) {
    await tx(Object.keys(STORES), 'readwrite', (s) => {
      for (const st of Object.values(s)) st.clear();
      for (const f of b.folders) s.folders.put(f);
      for (const c of b.catalogs) s.catalogs.put(c);
      for (const c of b.cards) s.cards.put(c);
      for (const o of b.owned) s.owned.put(o);
      for (const a of b.assets || []) s.assets.put(a);
      for (const h of b.history || []) s.history.put(h);
      s.prefs.put({ key: 'oshi', ...normOshi(b.oshi) });
      s.prefs.put({ key: 'term', ...normTerm(b.term) });
      s.prefs.put({ key: 'view', ...normView(b.view) });
      s.prefs.put({ key: 'theme', ...normTheme(b.theme) });
      s.prefs.put({ key: 'look', ...normLook(b.look) });
      if (normMode(b.mode)) s.prefs.put({ key: 'mode', value: b.mode }); // モードのない古いバックアップは、はじめの状態にもどる
    });
  },
};
