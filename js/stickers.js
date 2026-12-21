'use strict';

/* ============================================================
 * シール（Issue #55、docs/design.md 5.19）
 * 絵はすべて自作の SVG（コードで描く）。外の画像・フォント・キャラクターは使わない（P1・P5）。
 * 種類＝「かたち-いろ」（12 かたち × 3 いろ ＝ 36 しゅるい）。db.js の STICKER_SHAPES / STICKER_COLORS と同じ並び。
 * app.js より前に読み込む（esc は app.js にある。呼ばれるのは起動後）。
 * ============================================================ */

const STICKER_BASE = 0.3; // シールの はば（ひょうしの はばに対する割合）。scale をかける
const STICKER_FILL = { pink: '#ff6fae', yellow: '#ffc93c', blue: '#4a9bff' };
const STICKER_NAMES = {
  heart: 'ハート', star: 'ほし', sparkle: 'きらきら', ribbon: 'リボン', crown: 'おうかん', note: 'おんぷ',
  flower: 'おはな', cloud: 'くも', moon: 'つき', rainbow: 'にじ', dot: 'ドット', bubble: 'ふきだし',
};
const STICKER_COLOR_NAMES = { pink: 'ピンク', yellow: 'きいろ', blue: 'あお' };

const stkRing = (cx, cy, r1, r2) => `M${cx - r2} ${cy}A${r2} ${r2} 0 0 1 ${cx + r2} ${cy}L${cx + r1} ${cy}A${r1} ${r1} 0 0 0 ${cx - r1} ${cy}Z`;
const stkPetals = [[50, 22], [76.6, 41.3], [66.5, 72.7], [33.5, 72.7], [23.4, 41.3]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="20"/>`).join('');

// body：色をぬる形（まわりに白いふちが付く）。detail：その上に白でかく かざり
const STICKER_ART = {
  heart: { body: '<path d="M50 90C10 60 4 30 26 16 38 8 48 16 50 26 52 16 62 8 74 16 96 30 90 60 50 90Z"/>', detail: '<path d="M24 28C28 22 34 22 36 26" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>' },
  star: { body: '<polygon points="50,4 62,36 96,38 69,59 79,93 50,73 21,93 31,59 4,38 38,36"/>', detail: '<circle cx="50" cy="46" r="6" fill="#fff" opacity=".8"/>' },
  sparkle: { body: '<path d="M50 4C54 34 66 46 96 50 66 54 54 66 50 96 46 66 34 54 4 50 34 46 46 34 50 4Z"/>', detail: '<circle cx="50" cy="50" r="6" fill="#fff" opacity=".85"/>' },
  ribbon: {
    body: '<path d="M50 50C30 16 4 20 6 46 8 72 32 68 50 50ZM50 50C70 16 96 20 94 46 92 72 68 68 50 50Z"/><path d="M40 52 26 92 42 82 50 94 54 56ZM60 52 74 92 58 82 50 94 46 56Z"/><circle cx="50" cy="50" r="11"/>',
    detail: '<path d="M18 36C20 30 26 28 32 32" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="50" r="4" fill="#fff" opacity=".8"/>',
  },
  crown: { body: '<path d="M10 80 6 30 30 52 50 16 70 52 94 30 90 80Z"/>', detail: '<circle cx="50" cy="64" r="6" fill="#fff"/><circle cx="26" cy="64" r="4" fill="#fff"/><circle cx="74" cy="64" r="4" fill="#fff"/>' },
  note: { body: '<ellipse cx="34" cy="76" rx="18" ry="14"/><rect x="46" y="12" width="9" height="64" rx="3"/><path d="M50 12C72 20 86 34 78 58 74 46 62 40 50 40Z"/>', detail: '<ellipse cx="28" cy="72" rx="6" ry="3" fill="#fff" opacity=".8"/>' },
  flower: { body: `${stkPetals}<circle cx="50" cy="50" r="18"/>`, detail: '<circle cx="50" cy="50" r="12" fill="#fff" opacity=".92"/>' },
  cloud: { body: '<circle cx="30" cy="60" r="20"/><circle cx="52" cy="44" r="24"/><circle cx="74" cy="58" r="18"/><rect x="30" y="58" width="44" height="22" rx="4"/>', detail: '<path d="M26 48C30 40 38 38 44 40" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/>' },
  moon: { body: '<path d="M62 6A44 44 0 1 0 94 66 36 36 0 0 1 62 6Z"/>', detail: '<circle cx="34" cy="40" r="5" fill="#fff" opacity=".8"/><circle cx="44" cy="68" r="3.5" fill="#fff" opacity=".8"/>' },
  rainbow: { body: `<path d="${stkRing(50, 78, 38, 46)}"/><path d="${stkRing(50, 78, 28, 36)}" fill-opacity=".75"/><path d="${stkRing(50, 78, 18, 26)}" fill-opacity=".5"/>`, detail: '' },
  dot: { body: '<circle cx="34" cy="36" r="22"/><circle cx="68" cy="46" r="17"/><circle cx="44" cy="74" r="16"/>', detail: '<circle cx="27" cy="29" r="6" fill="#fff" opacity=".8"/><circle cx="62" cy="40" r="4.5" fill="#fff" opacity=".8"/><circle cx="39" cy="69" r="4" fill="#fff" opacity=".8"/>' },
  bubble: { body: '<path d="M20 12H80Q94 12 94 26V54Q94 68 80 68H58L38 90 42 68H20Q6 68 6 54V26Q6 12 20 12Z"/>', detail: '<path d="M18 26H44" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/>' },
};

// 種類 → { shape, color }。知らない種類は null
function stickerParts(kind) {
  if (typeof kind !== 'string') return null;
  const i = kind.lastIndexOf('-');
  const shape = kind.slice(0, i), color = kind.slice(i + 1);
  return STICKER_ART[shape] && STICKER_FILL[color] ? { shape, color } : null;
}
const stickerKinds = () => Store.STICKER_SHAPES.flatMap((s) => Store.STICKER_COLORS.map((c) => `${s}-${c}`));
function stickerLabel(kind) {
  const p = stickerParts(kind);
  return p ? `${STICKER_NAMES[p.shape]}（${STICKER_COLOR_NAMES[p.color]}）` : 'シール';
}

function stickerSvg(kind) {
  const p = stickerParts(kind);
  if (!p) return '';
  const a = STICKER_ART[p.shape];
  return `<svg viewBox="-6 -6 112 112" aria-hidden="true" focusable="false">`
    + `<g fill="#fff" stroke="#fff" stroke-width="12" stroke-linejoin="round" stroke-linecap="round">${a.body}</g>`
    + `<g fill="${STICKER_FILL[p.color]}">${a.body}</g>${a.detail}</svg>`;
}

// 1まいぶんの style（ひょうし・たなの中どちらでも同じ。位置と大きさは まわりの はばに対する割合）
function stickerStyle(s) {
  const w = Math.round(STICKER_BASE * s.scale * 10000) / 100;
  return `left:${Math.round(s.x * 10000) / 100}%;top:${Math.round(s.y * 10000) / 100}%;width:${w}%;z-index:${s.z};transform:translate(-50%,-50%) rotate(${s.rot}deg)`;
}

// where のシールを、重なり順（z）で まとめた層。pointer-events なし（下のカードや ボタンは そのまま おせる）
function stickersHtml(list, where) {
  const items = (list || []).filter((s) => s.where === where && stickerParts(s.kind)).sort((a, b) => a.z - b.z);
  if (!items.length) return '';
  return `<div class="stks" data-where="${where}" aria-hidden="true">${items.map((s) => `<span class="stk" data-sid="${esc(s.id)}" data-kind="${esc(s.kind)}" style="${stickerStyle(s)}">${stickerSvg(s.kind)}</span>`).join('')}</div>`;
}
