// Issue #65：棚の中のページをかざる（背景・バインダー表示・カードのふち）。名前はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

// 架空のカード 12枚（写真なし）。番号は 001〜012、追加順は番号の逆
const CARDS = Array.from({ length: 12 }, (_, i) => ({ no: String(i + 1).padStart(3, '0'), name: `ためしカード${i + 1}`, rarity: 'N', qty: 1, at: 2000 - i }));

async function seed(page, cards = CARDS) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate((cards) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned', 'folders'], 'readwrite');
      // 新しい棚はマス表示から始まる（#96）が、このテストは「ふつう」の棚（今ある棚）から確かめる
      const fs = t.objectStore('folders');
      fs.getAll().onsuccess = (e) => { for (const f of e.target.result) fs.put({ ...f, inside: { bg: { type: 'none', value: '' }, layout: 'list', frame: 'none' } }); };
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        const cat = g.result[0].id;
        cards.forEach((c, i) => {
          const id = 'seed' + i;
          t.objectStore('cards').put({ id, catalogId: cat, no: c.no, name: c.name, rarity: c.rarity, tags: {}, createdAt: c.at });
          t.objectStore('owned').put({ cardId: id, qty: c.qty, wish: false, trade: false, memo: '', photo: null, updatedAt: c.at });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), cards);
  await page.reload();
  await openShelf(page);
}

async function openShelf(page) {
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#shelf-bg')).toBeVisible();
}

async function makeImg(page, color = '#e33', w = 60, h = 80) {
  const b64 = await page.evaluate(([color, w, h]) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, w, h);
    return cv.toDataURL('image/png').split(',')[1];
  }, [color, w, h]);
  return { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

// 「さらに細かく」（色・マスの数・ふち。#112）を、閉じているときだけ開く
async function openMoreIn(page) {
  const d = page.locator('#deco-in-more');
  if (!(await d.evaluate((e) => e.open))) await d.locator('summary').click();
}
// 「デコ」→「棚の中」を開く
async function openInside(page) {
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await expect(page.locator('#deco-inside-pane')).toBeVisible();
  await openMoreIn(page);
}
async function saveDeco(page) {
  await page.click('[data-action=deco-save]');
  await expect(page.locator('#modal')).toBeHidden();
}
// 背景のボタンの名前は「背景の」で始まる（表紙のボタンと区別するため）。「背景なし」だけはそのまま
const inPane = (page, label) => page.locator(`#deco-inside-pane [aria-label="${label === 'なし' || label.startsWith('背景') ? label : '背景の' + label}"]`);
const bgStyle = (page) => page.locator('#shelf-bg').evaluate((e) => e.style.cssText);
const savedInside = (page) => page.evaluate(() => state.folders[0].inside);
const settle = (page) => page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => r()), 100)));

// 文字色と、その後ろの面の色のコントラスト比（WCAG）。後ろの面が不透明でなければ、親をたどって重ねる
const CONTRAST = () => {
  const parse = (s) => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  return (el) => {
    const fg = parse(getComputedStyle(el).color);
    let bg = null;
    for (let e = el; e && !bg; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c.a >= 0.99) bg = c; // 不透明な面
      else if (c.a > 0) throw new Error('半透明の背景の上に文字がある：' + e.className);
    }
    const [hi, lo] = [lum(fg), lum(bg || { r: 255, g: 255, b: 255 })].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  };
};

test('背景4種（色・グラデーション・模様・なし）が反映され、再読み込みで残る', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  // はじめは今の見た目：背景なし・ふつう・ふちなし
  expect(await savedInside(page)).toEqual({ bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 });
  await expect(page.locator('#shelf-bg')).not.toHaveClass(/hasbg/);

  await openInside(page);
  await inPane(page, 'いろ：きいろ').click();
  expect(await page.locator('#deco-inside').evaluate((e) => e.style.cssText)).toContain('255, 216, 138');
  await saveDeco(page);
  expect(await bgStyle(page)).toContain('255, 216, 138');
  await expect(page.locator('#shelf-bg')).toHaveClass(/hasbg/);

  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await expect(inPane(page, 'いろ：きいろ')).toHaveAttribute('aria-pressed', 'true'); // 今の選びが出る
  await inPane(page, 'グラデーション2').click();
  await saveDeco(page);
  expect(await bgStyle(page)).toContain('linear-gradient');

  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await inPane(page, 'もよう：ストライプ').click();
  await inPane(page, 'もようの いろ：みどり').click();
  await saveDeco(page);
  expect(await bgStyle(page)).toContain('repeating-linear-gradient');
  expect(await bgStyle(page)).toContain('168, 230, 207');
  const saved = await savedInside(page);
  expect(saved.bg).toMatchObject({ type: 'pattern', pattern: 'stripes' });

  // 再読み込みしても残る
  await page.reload();
  await openShelf(page);
  expect(await bgStyle(page)).toContain('repeating-linear-gradient');
  expect(await savedInside(page)).toEqual(saved);

  // 「なし」にもどせる
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await inPane(page, 'なし').click();
  await saveDeco(page);
  await expect(page.locator('#shelf-bg')).not.toHaveClass(/hasbg/);
  expect(await page.evaluate(() => state.folders[0].inside.bg)).toEqual({ type: 'none', value: '' });

  // 「やめる」では変わらない
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await inPane(page, 'いろ：ピンク').click();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#shelf-bg')).not.toHaveClass(/hasbg/);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`写真の背景（${scheme}）：うすく表示し、カードの文字のコントラスト比が 4.5 以上`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await seed(page);
    await openInside(page);
    // いちばん明るい写真でも、暗くして表示される（白い写真）
    await page.setInputFiles('#deco-in-photo', await makeImg(page, '#ffffff'));
    await expect(page.locator('#deco-inside')).toHaveClass(/hasbg/);
    await saveDeco(page);
    const css = await bgStyle(page);
    expect(css).toContain('rgba(0, 0, 0, 0.15)'); // 暗くする重ね（新しく選んだ画像の初期値は 15%。#110）
    expect(css).toContain('url("blob:');
    const saved = await savedInside(page);
    expect(saved.bg.type).toBe('image');

    await page.evaluate(`window.__ratio = (${CONTRAST})()`);
    const ratios = await page.evaluate(() => {
      const sel = ['.ecard .ecn', '.ecard .eno', '#easy-shelf-name', '#easy-shelf-name small'];
      return sel.map((s) => [s, Math.min(...[...document.querySelectorAll(s)].map(window.__ratio))]);
    });
    for (const [s, r] of ratios) expect(r, s).toBeGreaterThanOrEqual(4.5);
    // 検索の件数・バインダーのページ番号も
    await page.click('[data-action=shelf-search-toggle]');
    await page.fill('#shelf-q', 'カード1');
    expect(await page.locator('#easy-hits').evaluate((e) => window.__ratio(e))).toBeGreaterThanOrEqual(4.5);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('写真は assets（kind cover）に入り、表紙の写真と別々に選べる。使わなくなった写真は消える', async ({ page }) => {
  await seed(page);
  await page.click('[data-action=deco-open]');
  await page.setInputFiles('.decofile input[data-action=deco-photo]', await makeImg(page, '#3a3')); // 表紙の写真
  await page.click('[data-cut=ok]'); // 位置と大きさを決める画面
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await page.setInputFiles('#deco-in-photo', await makeImg(page, '#33a')); // 棚の中の写真
  await saveDeco(page);
  const f = await page.evaluate(() => state.folders[0]);
  expect(f.cover.type).toBe('image');
  expect(f.inside.bg.type).toBe('image');
  expect(f.cover.value).not.toBe(f.inside.bg.value);
  const kinds = async () => page.evaluate(async () => (await Store.loadAssets()).map((a) => [a.id, a.kind]));
  const k = await kinds();
  const sorted = (a) => a.map(([id]) => id).sort();
  expect(sorted(k)).toEqual([f.cover.value, f.cover.src, f.inside.bg.value].sort()); // 表紙（と、直すための元の画像）・背景
  // 背景を色にすると、写真は消える。表紙の写真は残る
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await inPane(page, 'いろ：ピンク').click();
  await saveDeco(page);
  const k2 = await kinds();
  expect(sorted(k2)).toEqual([f.cover.value, f.cover.src].sort());
});

test('バインダー表示：9ポケットずつ。ボタンとスワイプでめくる。並べ替えに従う', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page);
  await openInside(page);
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await expect(page.locator('#deco-inside .ghosts i')).toHaveCount(9); // プレビューも 9ポケット
  await saveDeco(page);

  const names = async () => { await settle(page); return page.locator('#easy-cards .ecard .ecn').allTextContents(); };
  const pageNo = page.locator('#shelf-pageno');
  await expect(page.locator('#easy-cards.bpages')).toBeVisible();
  await expect(page.locator('.bpocket')).toHaveCount(9);
  await expect(page.locator('.bpocket .ecard')).toHaveCount(9);
  await expect(pageNo).toHaveText('1 / 2 ページ');
  // 番号順（自動）：追加順に関係なく、番号の小さい順 ＝ ためしカード1 から
  expect((await names(page))[0]).toBe('ためしカード1');
  // ポケットはうすい透明シート風のふち
  const border = await page.locator('.bpocket').first().evaluate((e) => getComputedStyle(e).borderTopWidth + ' ' + getComputedStyle(e).backgroundImage);
  expect(border).toMatch(/^1(\.5)?px linear-gradient/); // 1.5px は端末によって 1px に丸められる
  // 360px で横スクロールなし
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // 下の「‹ 1 / 2 ›」：押せる大きさ 48px
  const prev = page.locator('[data-action=shelf-page-prev]'), next = page.locator('[data-action=shelf-page-next]');
  for (const b of [prev, next]) { const r = await b.boundingBox(); expect(r.width).toBeGreaterThanOrEqual(48); expect(r.height).toBeGreaterThanOrEqual(48); }
  await expect(prev).toBeDisabled();

  await next.click();
  await expect(pageNo).toHaveText('2 / 2 ページ');
  await expect(page.locator('.bpocket')).toHaveCount(9); // 最後のページも 9ポケット（あきは空）
  await expect(page.locator('.bpocket .ecard')).toHaveCount(3);
  await expect(page.locator('.bpocket.blank')).toHaveCount(6);
  await expect(next).toBeDisabled();
  await prev.click();
  await expect(pageNo).toHaveText('1 / 2 ページ');

  // スワイプ：左へ → 次、右へ → 前。スワイプではカードが開かない
  await page.evaluate(() => document.querySelector('#easy-cards').scrollIntoView({ block: 'center' }));
  const b2 = await page.locator('#easy-cards').boundingBox();
  const cy = b2.y + b2.height / 2;
  await page.mouse.move(b2.x + 250, cy);
  await page.mouse.down();
  await page.mouse.move(b2.x + 150, cy, { steps: 5 });
  await page.mouse.up();
  await expect(pageNo).toHaveText('2 / 2 ページ');
  await expect(page.locator('#modal')).toBeHidden();
  await page.mouse.move(b2.x + 100, cy);
  await page.mouse.down();
  await page.mouse.move(b2.x + 250, cy, { steps: 5 });
  await page.mouse.up();
  await expect(pageNo).toHaveText('1 / 2 ページ');
  await expect(page.locator('#modal')).toBeHidden();
  // 短いドラッグ（50px 未満）ではめくらない
  await page.mouse.move(b2.x + 4, cy); // ページのふち（マスの外）から始める。マスの上だと、カードを開くタップになる
  await page.mouse.down();
  await page.mouse.move(b2.x + 34, cy, { steps: 3 });
  await page.mouse.up();
  await expect(pageNo).toHaveText('1 / 2 ページ');

  // マスの棚は、並べ替えのかわりに「並び方」（#96）。番号順（自動）なので、追加順に関係なく 001 から
  await expect(page.locator('[data-action=shelf-sort-by]')).toHaveCount(0);
  await expect(page.locator('[data-action=shelf-order]')).toHaveValue('auto');
  expect(await names(page)).toEqual(Array.from({ length: 9 }, (_, i) => `ためしカード${i + 1}`));
  // 検索で絞ると、ページ数も変わる
  await page.click('[data-action=shelf-search-toggle]');
  await page.fill('#shelf-q', 'カード1');
  await expect(pageNo).toHaveText('1 / 1 ページ'); // 1, 10, 11, 12
  await expect(page.locator('.bpocket .ecard')).toHaveCount(4);

  // カードは今までどおり開ける
  await page.locator('.bpocket .ecard').first().click();
  await expect(page.locator('#modal')).toBeVisible();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バインダー表示でも、シールは1ページ目の上に重なり、カードのタップは邪魔しない', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await seed(page);
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await page.click('[data-action=stk-book]');
  await page.click('#stk-grid .stkbtn >> nth=0');
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await saveDeco(page);

  const stks = page.locator('#shelf-bg > .stks');
  await expect(stks.locator('.stk')).toHaveCount(1);
  await expect(stks).toBeVisible();
  expect(await stks.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
  // シールの真上にあるカードも押せる
  const s = await page.locator('#shelf-bg > .stks .stk').boundingBox();
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.ecard, .stk, .stks, .shelfbg')?.className || '', [s.x + s.width / 2, s.y + s.height / 2]);
  expect(hit).not.toMatch(/stk/);
  // 2ページ目では出ない
  await page.click('[data-action=shelf-page-next]');
  await expect(stks).toBeHidden();
  await page.click('[data-action=shelf-page-prev]');
  await expect(stks).toBeVisible();
  await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2);
  // シールの下のカード（または空き）をクリックしても、シールには邪魔されない
  const ids = await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).map((e) => e.className?.toString?.() || ''), [s.x + s.width / 2, s.y + s.height / 2]);
  expect(ids.some((c) => /ecard|bpocket|eph/.test(c))).toBe(true);
});

test('カードのふち：なし・白ふち・きらきら・パステル（表紙の色に合わせる）', async ({ page }) => {
  await seed(page);
  const eph = page.locator('#easy-cards .eph').first();
  const look = () => eph.evaluate((e) => ({ shadow: getComputedStyle(e).boxShadow, after: getComputedStyle(e, '::after').backgroundImage, content: getComputedStyle(e, '::after').content }));
  const setFrame = async (label) => {
    await page.click('[data-action=deco-open]');
    await page.click('[data-action=deco-where][data-v=inside]');
    await openMoreIn(page);
    await page.click(`[data-action=deco-in-frame]:has-text("${label}")`);
    await expect(page.locator(`[data-action=deco-in-frame]:has-text("${label}")`)).toHaveAttribute('aria-pressed', 'true');
    await saveDeco(page);
  };
  // なし（今の見た目）
  const base = await look();
  expect(base.after).toBe('none');
  expect(base.shadow).not.toContain('255, 255, 255');

  await setFrame('白ふち');
  expect((await look()).shadow).toContain('rgb(255, 255, 255) 0px 0px 0px 3px');

  await setFrame('きらきら');
  const sp = await look();
  expect(sp.after).toContain('linear-gradient');
  expect(sp.content).not.toBe('none');

  // パステル：表紙の色を白と混ぜた色。表紙の色を変えるとふちの色も変わる
  await setFrame('パステル');
  const cover = await page.evaluate(() => state.folders[0].cover);
  const pastel = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => Math.round(v * 0.55 + 255 * 0.45)); };
  const want = pastel(cover.value);
  expect((await look()).shadow).toContain(`rgb(${want.join(', ')}) 0px 0px 0px 3px`);
  await page.click('[data-action=deco-open]');
  await page.click('#deco-cover-more summary'); // 「さらに細かく」は、いつも閉じている
  await page.click('#deco-cover-pane [aria-label="いろ：みずいろ"]'); // 表紙の色（表紙のタブ）
  await saveDeco(page);
  const cover2 = await page.evaluate(() => state.folders[0].cover);
  expect(cover2.value).not.toBe(cover.value);
  expect((await look()).shadow).toContain(`rgb(${pastel(cover2.value).join(', ')}) 0px 0px 0px 3px`);

  // 保存され、再読み込みで残る
  await page.reload();
  await openShelf(page);
  expect(await page.evaluate(() => state.folders[0].inside.frame)).toBe('pastel');
  await expect(page.locator('#shelf-bg')).toHaveClass(/fr-pastel/);
});

test('古いデータ（inside なし）は今の見た目で動く。壊れた値は初期値になる', async ({ page }) => {
  await seed(page);
  // inside を消して保存し直す（古いバージョンのデータ）
  await page.evaluate(() => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const t = req.result.transaction('folders', 'readwrite');
      const st = t.objectStore('folders');
      const g = st.getAll();
      g.onsuccess = () => { for (const f of g.result) { delete f.inside; st.put(f); } };
      t.oncomplete = () => { req.result.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
  }));
  await page.reload();
  await openShelf(page);
  expect(await savedInside(page)).toEqual({ bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 });
  await expect(page.locator('#easy-cards.ecards')).toBeVisible();
  await expect(page.locator('#shelf-bg')).not.toHaveClass(/hasbg/);
  await expect(page.locator('#shelf-bg')).toHaveClass(/fr-none/);

  const fixed = await page.evaluate(() => [
    { bg: { type: 'color', value: '#123456' }, layout: 'grid', frame: 'gold' },
    { bg: { type: 'gradient', value: '99' }, layout: 'binder', frame: 'sparkle' },
    { bg: { type: 'pattern', value: '#nope', pattern: 'zebra' } },
    { bg: { type: 'image', value: '' } },
    'こわれている',
    null,
  ].map((x) => Store.parseBackup({ app: 'card-closet', version: 3, catalogs: [], cards: [], owned: [], assets: [], folders: [{ id: 'f', name: 'あ', inside: x }] }).folders[0].inside));
  expect(fixed[0]).toEqual({ bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 });
  expect(fixed[1]).toEqual({ bg: { type: 'gradient', value: '5' }, layout: 'binder', frame: 'sparkle', order: 'auto', pocket: 9, bgDim: 50 });
  expect(fixed[2].bg.type).toBe('pattern');
  expect(fixed[2].bg.pattern).toBe('dots');
  expect(fixed[2].bg.value).toMatch(/^#[0-9a-f]{6}$/i);
  expect(fixed[3].bg).toEqual({ type: 'none', value: '' });
  expect(fixed[4]).toEqual({ bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 });
  expect(fixed[5]).toEqual({ bg: { type: 'none', value: '' }, layout: 'list', frame: 'none', order: 'auto', pocket: 9, bgDim: 50 });
});

test('バックアップに入り、復元で元にもどる。共有ファイルには入らない', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await openInside(page);
  await page.setInputFiles('#deco-in-photo', await makeImg(page, '#a3a'));
  await page.click('[data-action=deco-in-layout][data-v=binder]');
  await page.click('[data-action=deco-in-frame]:has-text("きらきら")');
  await saveDeco(page);
  const before = await savedInside(page);

  const out = await page.evaluate(async () => {
    const b = await Store.exportData();
    const share = JSON.stringify(await Store.exportShare(state.sets[0].id));
    const f = b.folders[0];
    const asset = b.assets.find((a) => a.id === f.inside.bg.value);
    return { inside: f.inside, assetKind: asset?.kind, dataUrl: asset?.data.slice(0, 23), share };
  });
  expect(out.inside).toEqual(before);
  expect(out.assetKind).toBe('cover');
  expect(out.dataUrl).toBe('data:image/jpeg;base64,');
  expect(out.share).not.toContain('inside');
  expect(out.share).not.toContain('binder');
  expect(out.share).not.toContain(before.bg.value);

  // 写真が確かめられないバックアップ（画像が入っていない）は、背景だけ なしにもどる。ページの見た目とふちは残る
  const noImg = await page.evaluate(async () => {
    const b = await Store.exportData();
    b.assets = [];
    return Store.parseBackup(b).folders[0].inside;
  });
  expect(noImg).toEqual({ bg: { type: 'none', value: '' }, layout: 'binder', frame: 'sparkle', order: 'auto', pocket: 9, bgDim: 15 }); // 画像を新しく選んだので暗さは 15%（#110）
  // 画像の中身が SVG などのバックアップは読み込まない（kind 'cover' の検査と同じ）
  const bad = await page.evaluate(async () => {
    const b = await Store.exportData();
    b.assets = b.assets.map((a) => ({ ...a, data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>') }));
    const p = Store.parseBackup(b);
    return { inside: p.folders[0].inside, assets: p.assets.length, skipped: p.skippedAssets };
  });
  expect(bad.assets).toBe(0);
  expect(bad.skipped).toBeGreaterThan(0);
  expect(bad.inside.bg.type).toBe('none');

  // 本当に復元して、画面に出る
  await page.evaluate(async () => { await Store.replaceAll(Store.parseBackup(await Store.exportData())); });
  await page.reload();
  await openShelf(page);
  expect(await savedInside(page)).toEqual(before);
  await expect(page.locator('#shelf-bg')).toHaveClass(/hasbg/);
  await expect(page.locator('#shelf-bg')).toHaveClass(/lay-binder/);
  expect(await bgStyle(page)).toContain('url("blob:');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：デコ画面・バインダー表示・ふちで横スクロールが出ない。外部通信0件`, async ({ page }) => {
    const w = watch(page);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await seed(page);
    await openInside(page);
    await page.setInputFiles('#deco-in-photo', await makeImg(page, '#2a6'));
    await page.click('[data-action=deco-in-layout][data-v=binder]');
    await page.click('[data-action=deco-in-frame]:has-text("白ふち")');
    const noOver = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 0);
    expect(await noOver()).toBe(true);
    expect(await page.locator('.decosheet').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    // 上と下のボタンは画面に見える
    for (const sel of ['[data-action=deco-save]', '[data-action=deco-where][data-v=inside]']) {
      const r = await page.locator(sel).boundingBox();
      expect(r.y + r.height).toBeLessThanOrEqual(740);
      expect(r.x + r.width).toBeLessThanOrEqual(360);
    }
    await saveDeco(page);
    expect(await noOver()).toBe(true);
    await page.click('[data-action=shelf-page-next]');
    expect(await noOver()).toBe(true);
    await page.click('[data-action=shelf-size-toggle]');
    expect(await noOver()).toBe(true);
    // 文字は 読める色（暗い背景でも）
    await page.evaluate(`window.__ratio = (${CONTRAST})()`);
    expect(await page.locator('#shelf-pageno').evaluate((e) => window.__ratio(e))).toBeGreaterThanOrEqual(4.5);
    expect(await page.locator('.ecard .ecn').first().evaluate((e) => window.__ratio(e))).toBeGreaterThanOrEqual(4.5);
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}

test('背景の画像を選んですぐ「保存」を押しても、画像が抜けない', async ({ page }) => {
  await seed(page);
  await page.click('[data-action=deco-open]');
  await page.click('[data-action=deco-where][data-v=inside]');
  await openMoreIn(page);
  await page.evaluate(() => { const f = cropToCoverBlob; window.cropToCoverBlob = async (b) => { await new Promise((r) => setTimeout(r, 600)); return f(b); }; }); // 画像の用意が遅い端末
  await page.setInputFiles('#deco-in-photo', await makeImg(page, '#33a'));
  await saveDeco(page);
  expect(await page.evaluate(() => state.folders[0].inside.bg.type)).toBe('image');
});
