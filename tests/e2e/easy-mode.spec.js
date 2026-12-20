// かんたんモード（Issue #44）：たなを作ってカードを入れるだけ。名前はすべて架空
// 他のテストは「くわしいモードで始める」設定（playwright.config.js）。ここでは外して、ふつうの初期値（かんたん）で始める
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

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

// 下の大きなボタンから1まい入れる（nameがあれば名前も）。「1まい いれたよ！」を閉じて、たなにもどる
async function addCard(page, color, name = '') {
  await page.setInputFiles('#view .easycam input', await makeImg(page, color));
  await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
  await expect(page.locator('#easy-preview')).toBeVisible();
  if (name) await page.fill('#modal input[name=name]', name);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('1まい いれたよ！');
  await page.click('#modal [data-action=close]');
}

const FORBIDDEN = ['弾', 'シーズン', 'バインダー', 'カタログ', '番号ルール', '番号のルール', 'フォルダ'];
async function expectEasyWords(page, except = []) {
  const text = await page.evaluate(() => document.body.innerText);
  for (const w of FORBIDDEN) {
    if (except.includes(w)) continue;
    expect(text, `「${w}」が出ている`).not.toContain(w);
  }
}

test('はじめは かんたんモード：下のタブは「たな」「せってい」だけ。ホームは「わたしのたな」', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('body')).toHaveClass(/easy/);
  const tabs = page.locator('.tabbar button');
  await expect(tabs).toHaveText(['たな', 'せってい']);
  await expect(page.locator('#view h2').first()).toHaveText('わたしのたな');
  await expect(page.locator('[data-action=easy-new-shelf]')).toContainText('＋ たなをつくる');
  await expect(page.locator('#fab')).toBeHidden();
  await expectEasyWords(page);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('たなを作る（名前だけ）→ すぐ開く。カードが0枚のときは案内。作るたびに表紙の色がかわる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await expect(page.locator('#easy-shelf-name')).toContainText('ほしぞらシーズン1');
  await expect(page.locator('#easy-empty')).toHaveText('📷 をおして、カードをとってね');
  await expect(page.locator('#fab')).toBeVisible();
  await expectEasyWords(page, ['シーズン']); // 名前に「シーズン」を入れたので、それだけはある
  await page.click('[data-action=easy-back]');
  await makeShelf(page, 'つきあかりシーズン2');
  await page.click('[data-action=easy-back]');
  const tiles = page.locator('.etile:not(.eadd)');
  await expect(tiles).toHaveCount(2);
  await expect(tiles.nth(0)).toContainText('0まい');
  const bg = await page.locator('.etile .cover').evaluateAll((els) => els.slice(0, 2).map((e) => e.getAttribute('style')));
  expect(bg[0]).not.toEqual(bg[1]);
  // 「＋ たなをつくる」はいちばん後ろ
  await expect(page.locator('#easy-shelves > :last-child')).toHaveClass(/eadd/);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('写真からカードをいれる：名前なしで保存でき、たなに並び、もう1まい いれられる。「＋」も同じ', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');

  // 名前なし
  await page.setInputFiles('#view .easycam input', await makeImg(page, '#d33'));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await expect(page.locator('#modal')).toContainText('なまえ（なくてもOK）');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('1まい いれたよ！');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  await expect(page.locator('#easy-shelf-count')).toHaveText('1まい');

  // もう1まい（名前つき）
  await page.setInputFiles('#modal .easycam input', await makeImg(page, '#3a3'));
  await page.click('#fit-ok');
  await page.fill('#modal input[name=name]', 'ひかるうさぎ');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(2);
  await expect(page.locator('#easy-cards')).toContainText('ひかるうさぎ');
  await expect(page.locator('#easy-shelf-count')).toHaveText('2まい');

  // 「＋」はカメラ（ファイル選択）を開く
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#fab')]);
  await fc.setFiles(await makeImg(page, '#33d'));
  await page.click('#fit-ok');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(3);

  // 番号は自動で、ぜんぶちがう。写真は端末の中（assets）に入る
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
  await expect(page.locator('.etile:not(.eadd) .ecnt')).toHaveText('3まい');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('やめると、いれない', async ({ page }) => {
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await page.setInputFiles('#view .easycam input', await makeImg(page));
  await page.click('#fit-ok');
  await page.click('#modal [data-action=close]');
  await expect(page.locator('#easy-empty')).toBeVisible();
});

test('カードを見る：まい数の ＋ − ・0にすると「けす？」・なまえ・ほかのたなへ うごかす・けす', async ({ page }) => {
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
  await expect(page.locator('#modal')).toContainText('もっている まい数');
  await expect(page.locator('#easy-qty')).toHaveText('1まい');
  await page.click('[data-action=easy-inc]');
  await page.click('[data-action=easy-inc]');
  await expect(page.locator('#easy-qty')).toHaveText('3まい');
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#easy-qty')).toHaveText('2まい');
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#easy-qty')).toHaveText('1まい');

  // 1まい → 0 にしようとすると「けす？」。断ると、そのまま
  page.removeAllListeners('dialog');
  const asked = [];
  page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#easy-qty')).toHaveText('1まい');
  expect(asked).toEqual(['けす？']);

  // なまえ
  await page.fill('#modal input[data-easy=name]', 'きらきらうさぎ');
  await page.locator('#modal input[data-easy=name]').blur();
  await expect(page.locator('#easy-card-title')).toHaveText('きらきらうさぎ');

  // ほかのたなへ うごかす
  await page.click('[data-action=easy-move]');
  await expect(page.locator('#easy-move-list button')).toHaveText(['つきあかりシーズン2']);
  await page.click('#easy-move-list button');
  await expect(page.locator('#easy-cards .ecard')).toHaveCount(1);
  await expect(page.locator('#easy-cards')).not.toContainText('きらきらうさぎ');
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .ecnt')).toHaveText(['1まい', '1まい']);
  await page.locator('.etile:not(.eadd)').nth(1).click();
  await expect(page.locator('#easy-cards')).toContainText('きらきらうさぎ');

  // 0 にして「けす？」→ はい で消える
  page.removeAllListeners('dialog');
  page.on('dialog', (d) => { asked.push(d.message()); d.accept(); });
  await page.locator('.ecard').click();
  await page.click('[data-action=easy-dec]');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();

  // 「けす」ボタン
  await page.click('[data-action=easy-back]');
  await page.locator('.etile:not(.eadd)').first().click();
  await page.locator('.ecard').click();
  await page.click('[data-action=easy-del]');
  await expect(page.locator('#easy-empty')).toBeVisible();
  expect(asked).toEqual(['けす？', 'けす？', 'このカードを けす？']);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('くわしいモードに切りかえても、データはそのまま。もどしても同じ。選んだモードは保存され、バックアップに入る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await makeShelf(page, 'ほしぞらシーズン1');
  await addCard(page, '#d33', 'ひかるうさぎ');
  await page.click('[data-tab=settings]');
  await expectEasyWords(page);
  await expect(page.locator('#mode-box')).toContainText('くわしいモード（おとなむけ）');

  await page.check('#mode-box input[data-action=mode-toggle]');
  await expect(page.locator('body')).not.toHaveClass(/easy/);
  await expect(page.locator('.tabbar button')).toHaveText(['ホーム', 'カード', 'コレクション', '設定']);
  await expect(page.locator('#mode-box input')).toBeChecked();
  // 今の画面：バインダーの棚に、同じ名前のバインダーがある。カードも見える
  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: 'バインダー「ほしぞらシーズン1」を開く' }).click();
  await expect(page.locator('#binder-pages .pocket.own')).toHaveCount(1);
  await page.click('[data-tab=cards]');
  await expect(page.locator('#results')).toContainText('ひかるうさぎ');

  // くわしいモードで入れたカードも、かんたんモードで見える
  await page.click('[data-tab=home]');
  await page.click('[data-action=new-card]');
  await page.fill('#modal input[name=name]', 'おとなのカード');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();

  // 保存される（再読み込みしても くわしいまま）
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

test('既存のデータがある人も、はじめは かんたんモードで開く（保存されたモードがないとき）', async ({ page }) => {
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

// 押せるところは 48px 以上、文字は 16px 以上。360px で横スクロールなし。ダークモードでも読める
for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}：押せるところ 48px 以上・文字 16px 以上・横スクロールなし`, async ({ page }) => {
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
          if (r.height < 47.5 || r.width < 47.5) out.push(`${e.tagName}.${e.className} ${Math.round(r.width)}x${Math.round(r.height)}`);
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
    }

    await audit('ホーム（空）');
    await page.click('[data-action=easy-new-shelf]');
    await audit('たなをつくる');
    await page.fill('#modal input[name=name]', 'ほしぞらシーズン1 ながいながい なまえの たな ほしぞらシーズン1');
    await page.click('#modal button.primary');
    await audit('たなの中（0まい）');
    await page.setInputFiles('#view .easycam input', await makeImg(page));
    await page.click('#fit-ok');
    await expect(page.locator('#easy-preview')).toBeVisible();
    await audit('カードをいれる');
    await page.click('#easy-save');
    await expect(page.locator('#easy-done')).toBeVisible();
    await audit('いれたよ');
    await page.click('#modal [data-action=close]');
    await audit('たなの中');
    await page.click('.ecard');
    await audit('カードを見る');
    await page.click('[data-action=easy-move]');
    await audit('うごかす');
    await page.click('#modal [data-action=easy-card]');
    await page.click('#modal [data-action=close]');
    await page.click('[data-action=easy-back]');
    await audit('ホーム');
    await page.click('[data-tab=settings]');
    await audit('せってい');
    expect(w.errors).toEqual([]);
    expect(w.external).toEqual([]);
  });
}
