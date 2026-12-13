'use strict';

/* ============================================================
 * 保存まわり（IndexedDB）— docs/design.md 6章のデータ設計
 *   folders / catalogs / cards(CardDef) / owned / assets
 * 画面側（app.js）は Store だけを使う。
 * 画像のURLを保存する項目は作らない（P3）。写真は端末内の dataURL のまま（P2）。
 * ============================================================ */

const DB_NAME = 'card-closet';
const DB_VERSION = 2;

// 保存時の文字数の上限（長文が入り込まないようにする。P4）
const LIMITS = { name: 40, no: 12, rarity: 12, tag: 40, memo: 200, ruleLabel: 20, rulePrefix: 8, ruleSep: 2, ruleCount: 500, ruleDigits: 4, ruleNoMax: 9999, tagName: 20, source: 40, importRows: 1000, importChars: 100000 };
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
  return out;
}

// フォルダ（docs/design.md 5.2・6章）。この段階の選択肢：絵文字12種・単色6色・グラデ6種・ポケット9/4/2/1
const FOLDER_EMOJIS = ['🎀', '⭐', '💖', '👑', '🌸', '🦄', '🍓', '🌙', '⚽', '🎵', '🐱', '💎'];
const FOLDER_COLORS = ['#ffb3d1', '#ffd88a', '#a8e6cf', '#9fd3ff', '#c9b6ff', '#3a2a35'];
const FOLDER_GRADS = 6;
const FOLDER_POCKETS = [9, 4, 2, 1];

function normFolder(f, i = 0) {
  const icon = f.icon && f.icon.type === 'emoji' && FOLDER_EMOJIS.includes(f.icon.value) ? f.icon.value : FOLDER_EMOJIS[0];
  const cv = f.cover || {};
  const cover = cv.type === 'gradient'
    ? { type: 'gradient', value: String(Math.min(FOLDER_GRADS - 1, toInt(cv.value, FOLDER_GRADS - 1))) }
    : { type: 'color', value: FOLDER_COLORS.includes(cv.value) ? cv.value : FOLDER_COLORS[0] };
  return {
    id: String(f.id),
    name: clip(f.name, LIMITS.name),
    order: Number.isFinite(f.order) ? f.order : i,
    icon: { type: 'emoji', value: icon },
    cover,
    pocketsPerPage: FOLDER_POCKETS.includes(Number(f.pocketsPerPage)) ? Number(f.pocketsPerPage) : 9,
    catalogIds: [...new Set((Array.isArray(f.catalogIds) ? f.catalogIds : []).map(String))].slice(0, 100),
    createdAt: Number(f.createdAt) || 0,
  };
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

function normOwned(o) {
  return {
    cardId: String(o.cardId),
    qty: toInt(o.qty),
    wish: !!o.wish,
    trade: !!o.trade,
    photo: isPhoto(o.photo) ? o.photo : null,
    memo: clip(o.memo, LIMITS.memo),
    updatedAt: Number(o.updatedAt) || 0,
  };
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
    }));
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
    memo: o.memo || '',
    photo: o.photo || null,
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
      cardId: v.id, qty: v.qty, wish: v.wish, trade: v.trade, photo: v.photo, memo: v.memo, updatedAt: v.updatedAt,
    }),
  };
}

const toSetView = (c) => ({ id: c.id, name: c.name, total: c.total || 0, createdAt: c.createdAt, rules: c.rules || [] });

/* ---------- IndexedDB ---------- */
const STORES = { folders: 'id', catalogs: 'id', cards: 'id', owned: 'cardId', assets: 'id' };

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
          };
        };
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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

const getAll = (name) => tx(name, 'readonly', (s) => s[name].getAll());

const Store = {
  LIMITS,
  convertLegacy,
  safeUrl,
  toShareCard,
  normRule,
  ruleNo,
  ruleNos,
  matchRule,

  async open() { db = await openDB(); },

  FOLDER_EMOJIS, FOLDER_COLORS, FOLDER_GRADS, FOLDER_POCKETS,

  // 画面用の { sets, cards, folders } を返す
  async load() {
    const [catalogs, defs, owned, folders] = await Promise.all([getAll('catalogs'), getAll('cards'), getAll('owned'), getAll('folders')]);
    const om = new Map(owned.map((o) => [o.cardId, o]));
    return {
      sets: catalogs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map(toSetView),
      cards: defs.map((d) => toView(d, om.get(d.id))),
      folders: folders.map(normFolder).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt),
    };
  },

  async saveFolder(f) {
    const d = normFolder(f);
    await tx('folders', 'readwrite', (s) => s.folders.put(d));
    return d;
  },

  // フォルダだけ消す。カタログとカードはそのまま
  async deleteFolder(id) {
    await tx('folders', 'readwrite', (s) => s.folders.delete(id));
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

  async saveCard(view) {
    const { def, owned } = fromView(view);
    await tx(['cards', 'owned'], 'readwrite', (s) => { s.owned.put(owned); return s.cards.put(def); });
    return toView(def, owned);
  },

  async deleteCard(id) {
    await tx(['cards', 'owned'], 'readwrite', (s) => { s.owned.delete(id); return s.cards.delete(id); });
  },

  async wipe() {
    await tx(Object.keys(STORES), 'readwrite', (s) => { for (const st of Object.values(s)) st.clear(); });
  },

  // バックアップ用。写真（所持データ）を含む本人用の全データ。assets は今は空
  async exportData() {
    const [folders, catalogs, cards, owned, assets] = await Promise.all(Object.keys(STORES).map(getAll));
    return { app: 'card-closet', version: 2, exportedAt: new Date().toISOString(), folders, catalogs, cards, owned, assets };
  },

  // バックアップを読み込める形に直す（新旧どちらも）。読めなければ null
  parseBackup(data) {
    if (!data || data.app !== 'card-closet') return null;
    if (Array.isArray(data.sets) && Array.isArray(data.cards)) return { ...convertLegacy(data.sets, data.cards), folders: [] };
    if (Array.isArray(data.catalogs) && Array.isArray(data.cards) && Array.isArray(data.owned)) {
      return {
        catalogs: data.catalogs.filter((x) => x && x.id != null).map(normCatalog),
        cards: data.cards.filter((x) => x && x.id != null).map(normCardDef),
        owned: data.owned.filter((x) => x && x.cardId != null).map(normOwned),
        folders: (Array.isArray(data.folders) ? data.folders : []).filter((f) => f && typeof f.id === 'string').map(normFolder),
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
    });
  },
};
