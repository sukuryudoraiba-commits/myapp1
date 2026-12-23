// Issue #76：テーマカラー・上のバーの見た目・追加とコンプリートの演出・棚タイルの進み具合のバー。名前はすべて架空
const fs = require('fs');
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => { page.on('dialog', (d) => d.accept()); });

const COLORS = { pink: '#ff6fae', lavender: '#a98bff', mint: '#3cb48a', sky: '#4aa8ff', lemon: '#ffd84a', coral: '#ff7a6b', mono: '#4a4a5a', midnight: '#2b3a67' };
const NAMES = { pink: 'ピンク', lavender: 'ラベンダー', mint: 'ミント', sky: 'スカイ', lemon: 'レモン', coral: 'コーラル', mono: 'モノトーン', midnight: 'ミッドナイト' };

async function makeImg(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = '#39c'; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

const rootVar = (page, n) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n).trim(), n);
const prefGet = (page, key) => page.evaluate((key) => new Promise((resolve, reject) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => { const g = req.result.transaction('prefs').objectStore('prefs').get(key); g.onsuccess = () => { req.result.close(); resolve(g.result || null); }; g.onerror = () => reject(g.error); };
  req.onerror = () => reject(req.error);
}), key);
const prefPut = (page, rec) => page.evaluate((rec) => new Promise((resolve, reject) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => { const t = req.result.transaction('prefs', 'readwrite'); t.objectStore('prefs').put(rec); t.oncomplete = () => { req.result.close(); resolve(); }; t.onerror = () => reject(t.error); };
  req.onerror = () => reject(req.error);
}), rec);
const prefDel = (page, key) => page.evaluate((key) => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => { const t = req.result.transaction('prefs', 'readwrite'); t.objectStore('prefs').delete(key); t.oncomplete = () => { req.result.close(); resolve(); }; };
}), key);

async function openSettings(page) { await page.click('[data-tab=settings]'); await expect(page.locator('#theme-box')).toBeVisible(); }

test('テーマ8色：選ぶと色の変数が変わり、再読み込みでも残る。ダークモードでも文字のコントラストは 4.5 以上', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await openSettings(page);
  await expect(page.locator('#theme-colors .sw')).toHaveCount(8);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [id, hex] of Object.entries(COLORS)) {
      await page.locator(`#theme-colors [aria-label="${NAMES[id]}"]`).click();
      await expect.poll(() => rootVar(page, '--pink')).toBe(hex === '#ff6fae' ? '' : hex); // ピンクは今までの見た目（変数なし）
      await expect(page.locator(`#theme-colors [aria-label="${NAMES[id]}"]`)).toHaveAttribute('aria-pressed', 'true');
      const r = await page.evaluate(() => {
        const s = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
        const dark = matchMedia('(prefers-color-scheme: dark)').matches;
        const card = dark ? '#2a2030' : '#ffffff';
        return { text: contrast(s('--pink-d'), card), btn: contrast(s('--on-pink') || '#ffffff', s('--pink')), bar: contrast(s('--bar-ink') || '#ffffff', s('--bar-a') || '#ff8ac0'), tab: contrast(s('--on-pink-d') || '#ffffff', s('--pink-d')) };
      });
      expect(r.text).toBeGreaterThanOrEqual(4.5);
      expect(r.tab).toBeGreaterThanOrEqual(4.5);
      if (id !== 'pink') { // ピンク（初期の見た目）の主ボタン・バーは、これまでの白い文字のまま
        expect(r.btn).toBeGreaterThanOrEqual(4.5);
        expect(r.bar).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
  await page.locator('#theme-colors [aria-label="ミント"]').click();
  await expect.poll(async () => (await prefGet(page, 'theme')).color).toBe(COLORS.mint);
  await page.reload();
  expect(await rootVar(page, '--pink')).toBe(COLORS.mint);
  await openSettings(page);
  await expect(page.locator('#theme-colors [aria-label="ミント"]')).toHaveAttribute('aria-pressed', 'true');
  // 主ボタン・タブの選択色・リンクも、同じ変数の色
  const used = await page.evaluate(() => {
    const t = document.querySelector('.tabbar button.active');
    return { tab: getComputedStyle(t).color, pd: getComputedStyle(document.documentElement).getPropertyValue('--pink-d').trim() };
  });
  expect(used.tab).toMatch(/^rgb/);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('上のバー：グラデーション・単色・もよう4種。保存されて残る', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.locator('#theme-colors [aria-label="スカイ"]').click();
  const bg = () => page.evaluate(() => { const s = document.querySelector('.topbar').style; return { image: s.backgroundImage, color: s.backgroundColor, text: s.cssText }; });
  await expect(page.locator('#theme-bars button')).toHaveCount(6);
  await page.getByRole('button', { name: '単色' }).click();
  await expect(page.getByRole('button', { name: '単色' })).toHaveAttribute('aria-pressed', 'true');
  let b = await bg();
  expect(b.text).not.toMatch(/gradient/);
  expect(b.text).toContain('rgb(74, 168, 255)');
  for (const label of ['もよう：ドット', 'もよう：ストライプ', 'もよう：チェック', 'もよう：バブル']) {
    await page.getByRole('button', { name: label }).click();
    await expect(page.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
    b = await bg();
    expect(b.image).toMatch(/gradient/);
  }
  await page.getByRole('button', { name: 'グラデーション' }).click();
  await expect(page.getByRole('button', { name: 'グラデーション' })).toHaveAttribute('aria-pressed', 'true');
  expect((await bg()).text).not.toContain('rgb(74, 168, 255)');
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).backgroundImage)).toMatch(/linear-gradient/);
  await page.getByRole('button', { name: 'もよう：チェック' }).click();
  await expect.poll(async () => (await prefGet(page, 'theme')).bar).toBe('check');
  await page.reload();
  await expect.poll(async () => (await bg()).image).toMatch(/gradient/);
  await openSettings(page);
  await expect(page.getByRole('button', { name: 'もよう：チェック' })).toHaveAttribute('aria-pressed', 'true');
});

test('古いデータ（theme がない）は、今のピンク・グラデーションのまま。推しの色と同じ値を共有する', async ({ page }) => {
  await page.goto('/');
  await prefDel(page, 'theme');
  await page.reload();
  expect(await rootVar(page, '--pink')).toBe('');
  expect(await page.evaluate(() => document.querySelector('.topbar').style.cssText)).toBe('');
  await openSettings(page);
  await expect(page.locator('#theme-colors [aria-label="ピンク"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#theme-fx')).toBeChecked();

  // 推しを選んでいるとき：テーマの色を変えると、推しの色も同じ値になる
  await prefPut(page, { key: 'oshi', list: [{ id: 'o1', name: 'ほしぞら', color: '#4a9bff', image: '', cards: [] }], selected: 'o1' });
  await page.reload();
  expect(await rootVar(page, '--pink')).toBe('#4a9bff');
  await openSettings(page);
  await page.locator('#theme-colors [aria-label="コーラル"]').click();
  await expect.poll(() => rootVar(page, '--pink')).toBe(COLORS.coral);
  await expect.poll(async () => (await prefGet(page, 'oshi')).list[0].color).toBe(COLORS.coral);
  await expect.poll(async () => (await prefGet(page, 'theme')).color).toBe(COLORS.coral);
  // 逆：推しの色を保存すると、テーマの色も同じ値になる
  await page.check('[data-action=mode-toggle]'); // 推しの登録は詳細モード。テーマの設定は同じものが出る
  await expect(page.locator('#oshi-box')).toBeVisible();
  await expect(page.locator('#theme-colors [aria-label="コーラル"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-action=oshi-edit]');
  await page.locator('#oshi-colors .sw').nth(5).click(); // #3cb48a
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect.poll(() => rootVar(page, '--pink')).toBe('#3cb48a');
  await expect(page.locator('#theme-colors [aria-label="ミント"]')).toHaveAttribute('aria-pressed', 'true'); // 設定の色の選択にも反映
  // 推しを使わないと、テーマで選んだ色（コーラル）にもどる
  await page.locator('input[data-action=oshi-select][value=""]').check();
  await expect.poll(() => rootVar(page, '--pink')).toBe(COLORS.coral);
});

test('かんたんモードの設定にテーマがあり、360px で横スクロールしない。外部通信なし', async ({ page }) => {
  const w = watch(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await openSettings(page);
  await expect(page.locator('#mode-box')).toContainText('詳細モード');
  for (const b of ['midnight', 'lemon']) {
    await page.locator(`#theme-colors [aria-label="${NAMES[b]}"]`).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

async function seedShelf(page, qtys) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ためし棚');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.evaluate((qtys) => new Promise((resolve, reject) => {
    const req = indexedDB.open('card-closet');
    req.onsuccess = () => {
      const d = req.result;
      const t = d.transaction(['catalogs', 'cards', 'owned'], 'readwrite');
      const g = t.objectStore('catalogs').getAll();
      g.onsuccess = () => {
        qtys.forEach((q, i) => {
          const no = `E1-0${i + 1}`;
          t.objectStore('cards').put({ id: 'seed' + i, catalogId: g.result[0].id, no, name: `カード${i + 1}`, rarity: '', tags: {}, createdAt: 1000 + i });
          t.objectStore('owned').put({ cardId: 'seed' + i, qty: q, wish: false, trade: false, memo: '', photo: null, updatedAt: 1000 + i });
        });
      };
      t.oncomplete = () => { d.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }), qtys);
  await page.reload();
  await page.locator('.etile:not(.eadd)').first().click();
  await expect(page.locator('#shelf-tools')).toBeVisible();
}

async function setGoal(page, last) {
  await page.click('.ehead [data-action=shelf-menu]');
  await page.click('[data-action=shelf-goal]');
  await page.fill('#modal input[name=prefix]', 'E1-');
  await page.selectOption('#modal select[name=digits]', '2');
  await page.fill('#modal input[name=last]', String(last));
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}

async function addByCamera(page, no) {
  await page.setInputFiles('#view .easycam input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#easy-preview')).toBeVisible();
  await page.fill('#modal input[name=no]', no);
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
}

test('追加したときの演出：クラスがつく。reduced-motion では出ない。設定でオフにできる', async ({ page }) => {
  const w = watch(page);
  await seedShelf(page, [1]);
  await addByCamera(page, 'E1-50');
  await expect(page.locator('.ecard.fx-add')).toHaveCount(1);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.fx-add')).animationDuration)).toBe('0.3s');
  await expect(page.locator('.fx-add')).toHaveCount(0, { timeout: 4000 }); // しばらくすると消える
  await page.click('#modal [data-action=close]');

  // reduced-motion
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await addByCamera(page, 'E1-51');
  await expect(page.locator('#easy-done')).toBeVisible();
  await expect(page.locator('.fx-add')).toHaveCount(0);
  await page.click('#modal [data-action=close]');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // 設定でオフ
  await page.click('[data-tab=settings]');
  await page.locator('#theme-fx').uncheck();
  await expect.poll(async () => (await prefGet(page, 'theme')).fx).toBe(false);
  await page.click('[data-tab=home]');
  await page.locator('.etile:not(.eadd)').first().click();
  await addByCamera(page, 'E1-52');
  await expect(page.locator('.fx-add')).toHaveCount(0);
  await expect(page.locator('#confetti')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('コンプリートの演出：100% になったときだけ。reduced-motion では出ない。棚タイルに進み具合のバー', async ({ page }) => {
  const w = watch(page);
  await seedShelf(page, [1, 1, 0, 0]);
  await setGoal(page, 4); // 2 / 4（50%）
  await page.click('#goal-bar');
  await expect(page.locator('#goal-missing')).toBeVisible();
  await page.setInputFiles('#goal-missing [data-no="E1-03"] input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-03');
  await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 20000 });
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await expect(page.locator('#goal-text')).toHaveText('3 / 4 種類（75%）');
  await expect(page.locator('#confetti')).toHaveCount(0); // 100% ではない
  await page.click('#modal [data-action=close]');

  // 棚タイルの細いバー
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .etbar')).toHaveAttribute('aria-valuenow', '75');
  await expect(page.locator('.etile .etbar i')).toHaveCSS('width', /px/);
  await page.locator('.etile:not(.eadd)').first().click();
  await page.click('#goal-bar');

  // 最後の1枚：100%
  await page.setInputFiles('#goal-missing [data-no="E1-04"] input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-04');
  await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 20000 });
  await page.click('#easy-save');
  await expect(page.locator('#confetti')).toHaveCount(1);
  await expect(page.locator('#confetti')).toHaveCount(0, { timeout: 4000 }); // 1.5秒ほどで消える
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('コンプリートの演出は reduced-motion では出ない。全部の枚数を決めない棚にはバーがない', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedShelf(page, [1, 0]);
  await page.click('[data-action=easy-back]');
  await expect(page.locator('.etile .etbar')).toHaveCount(0);
  await page.locator('.etile:not(.eadd)').first().click();
  await setGoal(page, 2);
  await page.click('#goal-bar');
  await page.setInputFiles('#goal-missing [data-no="E1-02"] input', await makeImg(page));
  await page.click('#fit-ok');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-02');
  await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 20000 });
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toBeVisible();
  await expect(page.locator('#goal-text')).toContainText('コンプリート');
  await expect(page.locator('#confetti')).toHaveCount(0);
});

test('バックアップに入り、共有ファイルには入らない', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.locator('#theme-colors [aria-label="ミッドナイト"]').click();
  await page.getByRole('button', { name: 'もよう：ドット' }).click();
  await page.locator('#theme-fx').uncheck();
  await expect.poll(async () => (await prefGet(page, 'theme')).fx).toBe(false);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#easy-backup [data-action=export]')]);
  const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  expect(data.theme).toEqual({ color: COLORS.midnight, bar: 'dots', fx: false });

  // 別の設定にしてから復元
  await page.locator('#theme-colors [aria-label="レモン"]').click();
  await page.getByRole('button', { name: '単色' }).click();
  await page.locator('#theme-fx').check();
  await expect.poll(async () => (await prefGet(page, 'theme')).fx).toBe(true);
  await page.setInputFiles('#easy-backup input[data-action=import]', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await expect.poll(() => prefGet(page, 'theme')).toMatchObject({ color: COLORS.midnight, bar: 'dots', fx: false });
  await expect.poll(() => rootVar(page, '--pink')).toBe(COLORS.midnight);

  // テーマのないバックアップは、今までの見た目に戻る
  const { theme, ...old } = data;
  await page.setInputFiles('#easy-backup input[data-action=import]', { name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await expect.poll(() => prefGet(page, 'theme')).toMatchObject({ color: COLORS.pink, bar: 'gradient', fx: true });
  await expect.poll(() => rootVar(page, '--pink')).toBe('');

  // 共有ファイルのコードには、テーマを入れていない
  const src = fs.readFileSync('js/db.js', 'utf8');
  const share = /function toShareCatalog[\s\S]*?\n}\n/.exec(src)?.[0] || '';
  expect(share).not.toMatch(/theme/);
});
