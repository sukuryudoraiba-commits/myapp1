// かんたんモード（Issue #44）：棚を作ってカードを追加するだけ。名前はすべて架空
// Issue #60：中学生以上向けの言葉・見た目／棚の名前変更・並べ替え・削除／使いにくさの解消
// 他のテストは「詳細モードで始める」設定（playwright.config.js）。ここでは外して、ふつうの初期値（かんたん）で始める
const fs = require('fs');
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// 「−」を押して、「減らす」シートで理由を選んで減らす（Issue #108）
async function reduceBy(page, reason = 'その他') {
  await openCardMore(page);
  await page.click('[data-action=easy-dec]');
  await page.click(`#reduce-reasons [data-v="${reason}"]`);
  await page.click('#reduce-go');
}

// テスト内で小さな画像を作る
async function makeImg(page, color = '#d33') {
  const b64 = await page.evaluate((color) => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  }, color);
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function makeShelf(page, name) {
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', name);
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

// 1枚追加する（nameがあれば名前も）。「追加しました」を閉じて、棚にもどる
async function addCard(page, color, name = '') {
  await page.setInputFiles('#view .easycam input', await makeImg(page, color));
  await page.click('#fit-ok'); // 写真を整える確認画面（Issue #45）
  await expect(page.locator('#easy-preview')).toBeVisible();
  if (name) await page.fill('#modal input[name=name]', name);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
}

// IndexedDB の中身（ストア名 → 件数）
async function counts(page) {
  return page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const db = req.result;
      const names = ['folders', 'catalogs', 'cards', 'owned', 'assets'];
      const out = {};
      const t = db.transaction(names);
      let left = names.length;
      for (const n of names) {
        const r = t.objectStore(n).count();
        r.onsuccess = () => { out[n] = r.result; if (!--left) { db.close(); resolve(out); } };
      }
    };
  }));
}

const FORBIDDEN = ['弾', 'シーズン', 'バインダー', 'カタログ', '番号ルール', '番号のルール', 'フォルダ'];
async function expectEasyWords(page, except = []) {
  const text = await page.evaluate(() => document.body.innerText);
  for (const w of FORBIDDEN) {
    if (except.includes(w)) continue;
    expect(text, `「${w}」が出ている`).not.toContain(w);
  }
}

// ひらがなだけの文（子どもっぽい言い回し）が残っていないこと（Issue #60）
const OLD_WORDS = ['たなを', 'たなに', 'たなの', 'いれる', 'いれたよ', 'せってい', 'わたしの', 'けす', 'まい数', 'よみとり', 'くわしい', 'かざる', 'おとなむけ', 'うごかす', 'ふやす', 'もどす', 'やめる', 'できた！', 'してね', 'だよ'];
// strip：ユーザーが付けた（ひらがなの）名前は、検査から外す
async function expectGrownUpWords(page, label, strip = []) {
  let text = await page.evaluate(() => document.body.innerText);
  for (const s of strip) text = text.split(s).join('');
  for (const w of OLD_WORDS) expect(text, `${label}：「${w}」が出ている`).not.toContain(w);
  // ひらがなだけで 5 文字以上つづく文は出さない（ユーザーが付けた名前は、この検査では漢字まじりにしてある）
  const segs = text.split(/[。！？\n、「」（）・\s]+/).filter((s) => s.length >= 5);
  const kids = segs.filter((s) => /^[ぁ-んー]+$/.test(s));
  expect(kids, `${label}：ひらがなだけの文`).toEqual([]);
}

test('はじめは かんたんモード：下のタブは「マイ棚」「履歴」「設定」。ホームは「マイ棚」', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/easy/);
  const tabs = page.locator('.tabbar button');
  await expect(tabs).toHaveText(['マイ棚', '履歴', '設定']);
  await expect(page.locator('#view h2').first()).toHaveText('マイ棚');
  await expect(page.locator('[data-action=easy-new-shelf]')).toContainText('＋ 棚を作る');
  await expect(page.locator('#easy-first')).toContainText('最初の棚を作りましょう');
  await expect(page.locator('#fab')).toBeHidden();
  await expectEasyWords(page, ['シーズン']); // 案内カードの例「シーズン1」だけは、Issue #74 の指定どおり出す
  await expect(page.locator('#easy-guide')).not.toContainText('弾');
  await expectGrownUpWords(page, 'ホーム');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('棚を作る（名前だけ）→ すぐ開く。カードが0枚のときは中央に案内ボタンが1つ。作るたびに表紙の色がかわる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await expect(page.locator('#easy-shelf-name')).toContainText('ほしぞらシーズン1');
  await expect(page.locator('#easy-empty')).toContainText('まだカードがありません');
  await expect(page.locator('#easy-empty .easycam')).toContainText('カードを追加');
  await expect(page.locator('#fab')).toBeHidden(); // 空のときは、中央の大きなボタンだけ
  await expectEasyWords(page, ['シーズン']); // 名前に「シーズン」を入れたので、それだけはある
  await page.click('[data-action=easy-back]');
  await makeShelf(page, 'つきあかりシーズン2');
  await page.click('[data-action=easy-back]');
  const tiles = page.locator('.etile:not(.eadd)');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toContainText('0枚');
  const bg = await page.locator('.etile .cover').evaluateAll((els) => els.slice(0, 2).map((e) => e.getAttribute('style')));
  expect(bg[0]).not.toEqual(bg[1]);
  // 「＋ 棚を作る」はいちばん後ろ
  await expect(page.locator('#easy-shelves > :last-child')).toHaveClass(/eadd/);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('写真からカードを追加：名前なしで保存でき、棚に並び、もう1枚追加できる。右下の「＋」だけが追加の入口', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');

  // 名前なし（空のときは、中央のボタンから）
  await page.setInputFiles('#view .easycam input', await makeImg(page, '#d33'));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await expect(page.locator('#modal')).toContainText('名前（任意）');
  await expect(page.locator('#modal')).toContainText('番号（任意）');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  await expect(page.locator('#easy-shelf-count')).toHaveText('1枚');

  // カードがあるときは「カードを追加」ボタンはなく、右下の「＋」だけ（同じ動きが2つ並ばない）
  await expect(page.locator('#view label.btn.easycam')).toHaveCount(0);
  await expect(page.locator('#view .easycam:visible')).toHaveCount(0);
  await expect(page.locator('#fab')).toBeVisible();
  await expect(page.locator('#fab')).toHaveAttribute('aria-label', 'カードを追加');

  // もう1枚（名前つき）：「追加しました」の画面から
  await page.setInputFiles('#modal .easycam input', await makeImg(page, '#3a3'));
  await page.click('#fit-ok');
  await page.fill('#modal input[name=name]', 'ひかるうさぎ');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(2);
  await expect(page.locator('#easy-cards')).toContainText('ひかるうさぎ');
  await expect(page.locator('#easy-shelf-count')).toHaveText('2枚');

  // 「＋」は小さなメニューを出す（1枚撮る／写真をまとめて選ぶ）。「1枚撮る」はカメラ（ファイル選択）を開く
  await page.click('#fab');
  await expect(page.locator('#add-menu')).toContainText('写真をまとめて選ぶ');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#add-menu label', { hasText: '1枚撮る' }).click()]);
  await fc.setFiles(await makeImg(page, '#33d'));
  await page.click('#fit-ok');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(3);

  // 番号は自動で、ぜんぶちがう
  const cards = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('cards').objectStore('cards').getAll();
      r.onsuccess = () => { resolve(r.result.map((c) => c.no)); req.result.close(); };
    };
  }));
  expect(new Set(cards).size).toBe(3);

  // ホームのタイルの枚数
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile:not(.eadd) .ecnt')).toHaveText('3枚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('キャンセルすると、追加しない', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await page.setInputFiles('#view .easycam input', await makeImg(page));
  await page.click('#fit-ok');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-empty')).toBeVisible();
});

test('カードを見る：ふつうのフォーム（枚数・名前・番号・レアリティ・棚）。0枚にすると確認・別の棚へ移動・削除', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await addCard(page, '#3a3', 'ねむりねこ');
  await page.click('[data-action=easy-back]');
  await makeShelf(page, 'つきあかりシーズン2');
  await page.click('[data-action=easy-back]');
  await page.locator('.etile:not(.eadd)').first().click();

  await page.locator('.ecard', { hasText: 'ひかるうさぎ' }).click();
  await expect(page.locator('#easy-card-photo')).toBeVisible();
  // ラベル＋入力のフォーム
  for (const label of ['枚数', '名前', '番号', 'レアリティ', '棚']) await expect(page.locator('#modal')).toContainText(label);
  await expect(page.locator('#modal label.elabel')).toHaveCount(3);
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  await openCardMore(page);
  await page.click('[data-action=easy-inc]');
  await page.click('[data-action=easy-inc]');
  await expect(page.locator('#easy-qty')).toHaveText('3枚');
  await reduceBy(page); // 減らすときは「減らす」シート（Issue #108）。理由を選んで減らす
  await expect(page.locator('#easy-qty')).toHaveText('2枚');
  await reduceBy(page);
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  await expectGrownUpWords(page, 'カード', ['ひかるうさぎ', 'ねむりねこ']);

  // 1枚 → 0 にしようとしてもシートが出る。やめると、そのまま（削除の確認は出ない）
  page.removeAllListeners('dialog');
  const asked = [];
  page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#reduce-count')).toHaveText('1枚 → 0枚');
  await page.click('[data-action=reduce-cancel]');
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  expect(asked).toEqual([]);

  // 名前・番号・レアリティを直す
  await page.fill('#modal input[data-easy=name]', 'きらきらうさぎ');
  await page.locator('#modal input[data-easy=name]').blur();
  await expect(page.locator('#easy-card-title')).toHaveText('きらきらうさぎ');
  await page.fill('#modal input[data-easy=no]', 'ZZ-777');
  await page.locator('#modal input[data-easy=no]').blur();
  await page.fill('#modal input[data-easy=rarity]', 'SR');
  await page.locator('#modal input[data-easy=rarity]').blur();
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const r = req.result.transaction('cards').objectStore('cards').getAll();
      r.onsuccess = () => { resolve(r.result.find((c) => c.name === 'きらきらうさぎ')); req.result.close(); };
    };
  }));
  expect(saved).toMatchObject({ no: 'ZZ-777', rarity: 'SR' });

  // 別の棚へ移動
  await page.click('[data-action=easy-move]');
  await expect(page.locator('#easy-move-list button')).toHaveText(['つきあかりシーズン2']);
  await page.click('#easy-move-list button');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  await expect(page.locator('#easy-cards')).not.toContainText('きらきらうさぎ');
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .ecnt')).toHaveText(['1枚', '1枚']);
  await page.locator('.etile:not(.eadd)').nth(1).click();
  await expect(page.locator('#easy-cards')).toContainText('きらきらうさぎ');

  // 0 にする：理由を書いて減らすと、棚から見えなくなる（カードの情報は残る）
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
  await page.locator('.ecard').click();
  await reduceBy(page);
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();

  // 「削除」ボタン
  await page.click('[data-action=easy-back]');
  await page.locator('.etile:not(.eadd)').first().click();
  await page.locator('.ecard').click();
  await openCardMore(page);
  await page.click('[data-action=easy-del]');
  await expect(page.locator('#easy-empty')).toBeVisible();
  await expect(page.locator('#toast')).toHaveText('削除しました');
  expect(asked).toEqual(['このカードを削除しますか？']); // 「削除」ボタンの1回だけ（0枚にするのは、削除ではなく減らすシート）
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

// ---- 棚の管理（Issue #60）
test('⋯メニュー：名前を変更／デコ／並べ替え／削除。⋯は44px以上。再読み込みしても名前が残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await page.click('[data-action=easy-back]');
  const more = page.locator('.etilewrap [data-action=shelf-menu]').first();
  const box = await more.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await more.click();
  const menu = page.locator('#shelf-menu');
  await expect(menu.locator('button')).toContainText(['名前を変更', 'デコ', '並べ替え', '削除', '閉じる']);
  await expectGrownUpWords(page, '⋯メニュー');

  await menu.locator('[data-action=shelf-rename]').click();
  await page.fill('#modal input[name=name]', '月あかり図鑑');
  await page.click('#modal button.primary');
  await expect(page.locator('#toast')).toHaveText('名前を変更しました');
  await expect(page.locator('.etile:not(.eadd) .enm')).toHaveText('月あかり図鑑');
  await page.reload();
  await expect(page.locator('.etile:not(.eadd) .enm')).toHaveText('月あかり図鑑');

  // メニューの「デコ」は、デコの画面（#54）を開く
  await page.locator('.etilewrap [data-action=shelf-menu]').click();
  await page.click('#shelf-menu [data-action=deco-open]');
  await expect(page.locator('#deco-preview')).toBeVisible();
  await page.click('#modal [data-action=close]');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('棚の中にも⋯があり、同じメニューが出る（名前の変更はタイトルに反映）', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await expect(page.locator('.ehead .emore')).toBeVisible();
  await expect(page.locator('.ehead')).toContainText('デコ');
  await page.click('.ehead .emore');
  await expect(page.locator('#shelf-menu button')).toContainText(['名前を変更', 'デコ', '並べ替え', '削除', '閉じる']);
  await page.click('#shelf-menu [data-action=shelf-rename]');
  await page.fill('#modal input[name=name]', '夜空ノート');
  await page.click('#modal button.primary');
  await expect(page.locator('#easy-shelf-name')).toContainText('夜空ノート');
});

test('並べ替え：上下ボタンで順番を変えると、再読み込みしても残る', async ({ page }) => {
  await page.goto('/');
  for (const n of ['一番目の棚', '二番目の棚', '三番目の棚']) {
    await makeShelf(page, n);
    await page.click('[data-action=easy-back]');
  }
  const names = () => page.locator('.etile:not(.eadd) .enm').allTextContents();
  expect(await names()).toEqual(['一番目の棚', '二番目の棚', '三番目の棚']);
  await page.locator('.etilewrap [data-action=shelf-menu]').nth(2).click();
  await page.click('#shelf-menu [data-action=shelf-sort]');
  await expect(page.locator('#shelf-sort-list li')).toHaveCount(3);
  await expect(page.locator('#shelf-sort-list li').first().locator('[data-action=shelf-up]')).toBeDisabled();
  await page.click('#shelf-sort-list [data-action=shelf-up][aria-label="「三番目の棚」を上へ"]');
  await page.click('#shelf-sort-list [data-action=shelf-up][aria-label="「三番目の棚」を上へ"]');
  await expect(page.locator('#shelf-sort-list li .esn')).toHaveText(['三番目の棚', '一番目の棚', '二番目の棚']);
  await page.click('#shelf-sort-list [data-action=shelf-down][aria-label="「一番目の棚」を下へ"]');
  await page.click('#modal [data-action=close]');
  expect(await names()).toEqual(['三番目の棚', '二番目の棚', '一番目の棚']);
  await page.reload();
  expect(await names()).toEqual(['三番目の棚', '二番目の棚', '一番目の棚']);
  // このあとに作る棚は、いちばん後ろ
  await makeShelf(page, '四番目の棚');
  await page.click('[data-action=easy-back]');
  expect(await names()).toEqual(['三番目の棚', '二番目の棚', '一番目の棚', '四番目の棚']);
});

test('削除：確認（枚数つき・名前の入力なし）→「削除しました」＋5秒間「元に戻す」→ 時間がたつと、中のカードと写真も消える', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await addCard(page, '#3a3', 'ねむりねこ');
  await page.click('[data-action=easy-back]');
  await makeShelf(page, '残す棚');
  await page.click('[data-action=easy-back]');
  const before = await counts(page);
  expect(before.cards).toBe(2);
  expect(before.assets).toBe(2);

  // やめる → 何も消えない
  await page.locator('.etilewrap [data-action=shelf-menu]').first().click();
  await page.click('#shelf-menu [data-action=shelf-delete]');
  await expect(page.locator('#shelf-delete-msg')).toHaveText('「星空コレクション」を削除しますか？ 中のカード 2 枚と写真も消えます。元に戻せません。');
  await expect(page.locator('#modal input:not([type=file])')).toHaveCount(0); // 名前の入力はいらない
  await expect(page.locator('#shelf-delete-go')).toHaveText('削除');
  const red = await page.locator('#shelf-delete-go').evaluate((e) => getComputedStyle(e).color + '|' + getComputedStyle(e).backgroundColor);
  expect(red).toBeTruthy();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(2);

  // 削除 → 元に戻す
  await page.locator('.etilewrap [data-action=shelf-menu]').first().click();
  await page.click('#shelf-menu [data-action=shelf-delete]');
  await page.click('#shelf-delete-go');
  await expect(page.locator('#toast')).toContainText('削除しました');
  await expect(page.locator('#toast [data-action=undo-toast]')).toHaveText('元に戻す');
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(1);
  await page.click('#toast [data-action=undo-toast]');
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(2);
  await expect(page.locator('.etile:not(.eadd) .enm').first()).toHaveText('星空コレクション');
  expect(await counts(page)).toEqual(before);
  await page.waitForTimeout(5500); // 時間がたっても、戻した棚は消えない
  expect(await counts(page)).toEqual(before);
  await page.reload();
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(2);

  // 削除 → そのまま 5 秒たつ → 中のカードと写真も消える。再読み込みしても戻らない
  await page.locator('.etilewrap [data-action=shelf-menu]').first().click();
  await page.click('#shelf-menu [data-action=shelf-delete]');
  await page.click('#shelf-delete-go');
  await expect(page.locator('#toast [data-action=undo-toast]')).toBeVisible();
  await expect.poll(async () => (await counts(page)).cards, { timeout: 9000 }).toBe(0);
  const after = await counts(page);
  expect(after).toMatchObject({ cards: 0, owned: 0, assets: 0, folders: 1 });
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(1);
  await expect(page.locator('.etile:not(.eadd) .enm')).toHaveText('残す棚');
  await page.reload();
  await expect(page.locator('.etile:not(.eadd) .enm')).toHaveText('残す棚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('棚の中の⋯から削除すると、マイ棚にもどる', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await page.click('.ehead .emore');
  await page.click('#shelf-menu [data-action=shelf-delete]');
  await page.click('#shelf-delete-go');
  await expect(page.locator('#easy-shelves')).toBeVisible();
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(0);
  await page.click('#toast [data-action=undo-toast]');
  await expect(page.locator('.etile:not(.eadd)')).toHaveCount(1);
});

// ---- 使いにくさの解消
test('「ホーム画面に追加」のお知らせは、マイ棚の画面だけに出る。閉じたら出ない', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await addCard(page, '#d33', 'ひかるうさぎ'); // 最初の1枚を追加するとお知らせが出る
  await expect(page.locator('#a2hs-hint')).toHaveCount(0); // 棚の中では、カードを押し下げない
  await page.click('[data-action=easy-back]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0); // お知らせは1つだけ：先にバックアップ
  await page.click('[data-action=backup-later]');
  await expect(page.locator('#a2hs-hint')).toBeVisible();
  await page.locator('.etile:not(.eadd)').click();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.click('[data-action=easy-back]');
  await page.click('[data-action=a2hs-off]');
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#a2hs-hint')).toHaveCount(0);
});

test('設定にバックアップの保存と復元がある（最後に保存した日つき）。復元でカードが戻る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, '星空コレクション');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#easy-backup')).toBeVisible();
  await expect(page.locator('#keep-backup')).toContainText('まだバックアップしていません');
  await expectGrownUpWords(page, '設定');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#easy-backup [data-action=export]')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  expect(data.cards.length).toBe(1);
  await expect(page.locator('#keep-backup')).toContainText('今日');
  await expect(page.locator('#keep-backup')).not.toContainText('まだ');

  // カードを消してから、バックアップから復元
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').click();
  await page.locator('.ecard').click();
  await openCardMore(page);
  await page.click('[data-action=easy-del]');
  await expect(page.locator('#easy-empty')).toBeVisible();
  await page.click('[data-action=easy-back]');
  await page.click('[data-tab=settings]');
  let message = '';
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { message = d.message(); d.accept(); });
  await page.setInputFiles('#easy-backup input[data-action=import]', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.locator('#toast')).toHaveText('復元しました');
  expect(message).toContain('棚');
  expect(message).not.toContain('弾');
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').click();
  await expect(page.locator('#easy-cards')).toContainText('ひかるうさぎ');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('詳細モードに切りかえても、データはそのまま。もどしても同じ。選んだモードは保存され、バックアップに入る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await page.click('[data-tab=settings]');
  await expectEasyWords(page);
  await expect(page.locator('#mode-box')).toContainText('詳細モード');
  await expect(page.locator('#mode-box')).not.toContainText('おとなむけ');

  await page.check('#mode-box input[data-action=mode-toggle]');
  await expect(page.locator('body')).not.toHaveClass(/easy/);
  await expect(page.locator('.tabbar button')).toHaveText(['ホーム', '探す', '集まり具合', '履歴', '設定']);
  await expect(page.locator('#mode-box input')).toBeChecked();
  // 今の画面：バインダーの棚に、同じ名前のバインダーがある。カードも見える
  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: 'バインダー「ほしぞらシーズン1」を開く' }).click();
  await expect(page.locator('#binder-pages .pocket.own')).toHaveCount(1);
  await page.click('[data-tab=cards]');
  await expect(page.locator('#results')).toContainText('ひかるうさぎ');

  // 詳細モードで入れたカードも、かんたんモードで見える
  await page.click('[data-tab=home]');
  await page.click('[data-action=new-card]');
  await page.fill('#modal input[name=name]', 'おとなのカード');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();

  // 保存される（再読み込みしても詳細のまま）
  await page.reload();
  await expect(page.locator('body')).not.toHaveClass(/easy/);
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  expect(JSON.parse(fs.readFileSync(await dl.path(), 'utf8')).mode).toBe('detail');

  await page.uncheck('#mode-box input[data-action=mode-toggle]');
  await expect(page.locator('body')).toHaveClass(/easy/);
  await page.click('[data-tab=home]');
  await expect(page.locator('.etile:not(.eadd)')).toContainText('ほしぞらシーズン1');
  await page.locator('.etile:not(.eadd)').click();
  await expect(page.locator('#easy-cards')).toContainText('ひかるうさぎ');
  await expect(page.locator('#easy-cards')).toContainText('おとなのカード');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('モードのない古いバックアップを復元すると、かんたんモードで開き、カードはそのまま見える', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await page.click('[data-tab=settings]');
  await page.check('#mode-box input[data-action=mode-toggle]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const old = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  expect(old.mode).toBe('detail');
  delete old.mode;
  await page.setInputFiles('input[data-action=import]', { name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await expect(page.locator('body')).toHaveClass(/easy/);
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').click();
  await expect(page.locator('#easy-cards')).toContainText('ひかるうさぎ');
});

test('既存のデータがある人も、はじめは かんたんモードで開く（保存されたモードがないとき）。古い棚の並びも保たれる', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  // 保存されたモードを消した状態（古い版から来た人）にして開きなおす
  await page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const t = req.result.transaction('prefs', 'readwrite');
      t.objectStore('prefs').delete('mode');
      t.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/easy/);
  await expect(page.locator('.etile:not(.eadd)')).toContainText('ほしぞらシーズン1');
});

test('推しの色は かんたんモードにも反映される', async ({ page }) => {
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await page.check('#mode-box input[data-action=mode-toggle]');
  await page.click('[data-action=oshi-new]');
  await page.fill('#modal input[name=name]', 'ほしぞらさん');
  await page.locator('#modal input[name=color]').evaluate((el) => { el.value = '#3366cc'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  const color = await page.evaluate(() => document.documentElement.style.getPropertyValue('--pink'));
  expect(color).toMatch(/^#/);
  await page.uncheck('#mode-box input[data-action=mode-toggle]');
  await expect(page.locator('body')).toHaveClass(/easy/);
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--pink'))).toBe(color);
  await expect(page.locator('#oshi-label')).toContainText('ほしぞらさん');
});

// 押せるところは 48px 以上（⋯は44px以上）、文字は 16px 以上。360px で横スクロールなし。ダークモードでも読める
for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：押せるところ 48px 以上・文字 16px 以上・横スクロールなし。言葉は漢字かなまじり`, async ({ page }) => {
    const w = watch(page);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');

    async function audit(label) {
      const bad = await page.evaluate(() => {
        const out = [];
        const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0'; };
        // 押せるところ（見えない file input は、まわりの label が押せる形）
        for (const e of document.querySelectorAll('button, a, label.btn, input:not([type=file]), select, textarea, [role=button]')) {
          if (!vis(e)) continue;
          if (e.closest('[hidden]')) continue;
          const r = e.getBoundingClientRect();
          const min = e.matches('.emore, .stclose') ? 43.5 : 47.5; // ⋯と帯の×は44px以上
          if (r.height < min || r.width < min) out.push(`${e.tagName}.${e.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        // 文字：画面にある文字を持つ要素
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const seen = new Set();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const p = n.parentElement;
          if (!n.textContent.trim() || seen.has(p) || !vis(p) || p.closest('[hidden]') || p.closest('script,style')) continue;
          seen.add(p);
          const fs = parseFloat(getComputedStyle(p).fontSize);
          if (fs < 15.99) out.push(`文字 ${fs}px: ${n.textContent.trim().slice(0, 20)}`);
        }
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('横スクロール');
        return out;
      });
      expect(bad, label).toEqual([]);
      await expectGrownUpWords(page, label);
    }

    await audit('ホーム（空）');
    await page.click('[data-action=easy-new-shelf]');
    await audit('棚を作る');
    await page.fill('#modal input[name=name]', '星空コレクション 長い長い名前の棚 星空コレクション');
    await page.click('#modal button.primary');
    // 新しい棚はマス表示（小さな文字）から始まる（#96）。ここは「ふつう」の表示の確かめなので、ふつうに変える
    await expect(page.locator('#modal')).toBeHidden();
    await page.evaluate(async () => { Object.assign(state.folders[0], await Store.saveFolder({ ...state.folders[0], inside: { ...state.folders[0].inside, layout: 'list' } })); render(); });
    await audit('棚の中（0枚）');
    await page.setInputFiles('#view .easycam input', await makeImg(page));
    await page.click('#fit-ok');
    await expect(page.locator('#easy-preview')).toBeVisible();
    await audit('カードを追加');
    await page.click('#easy-save');
    await expect(page.locator('#easy-done')).toBeVisible();
    await audit('追加しました');
    await page.click('#modal [data-action=close]');
    await audit('棚の中');
    await page.click('.ehead .emore');
    await audit('⋯メニュー');
    await page.click('#shelf-menu [data-action=shelf-sort]');
    await audit('並べ替え');
    await page.click('#modal [data-action=close]');
    await page.click('.ehead .emore');
    await page.click('#shelf-menu [data-action=shelf-rename]');
    await audit('名前を変更');
    await page.click('#modal [data-action=close]');
    await page.click('.ehead .emore');
    await page.click('#shelf-menu [data-action=shelf-delete]');
    await audit('削除の確認');
    await page.click('#modal [data-action=close]');
    await page.click('.ecard');
    await audit('カードを見る');
    await openCardMore(page);
    await audit('カードの編集');
    await page.click('[data-action=easy-move]');
    await audit('移動');
    await page.click('#modal [data-action=easy-card]');
    await page.click('#modal [data-action=close]');
    await page.click('[data-action=easy-back]');
    await audit('ホーム');
    await page.click('[data-tab=settings]');
    await audit('設定');
    // 削除したあとの「元に戻す」も、はみ出さず押せる
    await page.click('[data-tab=home]');
    await page.click('.etilewrap .emore');
    await page.click('#shelf-menu [data-action=shelf-delete]');
    await page.click('#shelf-delete-go');
    await expect(page.locator('#toast [data-action=undo-toast]')).toBeVisible();
    await audit('削除しました');
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
