// 推し活カスタマイズ（Issue #31）：推しの登録・色・上のバー・保存・バックアップ。名前はすべて架空
const fs = require('fs');
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const lumOf = (rgb) => {
  const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const x = lumOf(a), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const rgbOf = (css) => (css.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);

async function makePng(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 20, 20);
    x.fillStyle = '#36c'; x.fillRect(20, 0, 20, 20);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

async function addOshi(page, name, { color, png } = {}) {
  await page.click('[data-tab=settings]');
  await page.click('[data-action=oshi-new]');
  await page.fill('#modal input[name=name]', name);
  if (color) await page.locator('#modal input[name=color]').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, color);
  if (png) await page.locator('#modal input[data-action=oshi-image]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

const cssVar = (page, n) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n).trim(), n);

test('推しを登録：名前は文字のまま・色で強調色が変わる・上のバーに「◯◯推し」と頭文字', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('#oshi-box')).toContainText('推しの画像は、この端末の中だけで使われ、共有されません');
  await expect(page.locator('.topbar #oshi-label')).toBeHidden();

  await page.click('[data-action=oshi-new]');
  await expect(page.locator('#oshi-colors .sw')).toHaveCount(12);
  await page.fill('#modal input[name=name]', '<b>ほしぞら</b>さん');
  await page.locator('#oshi-colors .sw').nth(7).click();
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();

  // 名前の <b> はタグにならず、そのまま文字で出る
  await expect(page.locator('#oshi-label')).toHaveText('<b>ほしぞら</b>さん推し');
  await expect(page.locator('#oshi-label b')).toHaveCount(0);
  await expect(page.locator('.oshi-row .oshi-nm').nth(1)).toHaveText('<b>ほしぞら</b>さん');
  await expect(page.locator('#oshi-av .oshi-av.stamp')).toHaveText('<'); // 画像なし：名前の頭文字
  expect(await cssVar(page, '--pink')).toBe('#4a9bff');
  await expect(page.locator('.topbar')).toHaveCSS('background-image', /linear-gradient/);

  // 色を自由に選び直すと変数が変わる
  await page.locator('.oshi-row [data-action=oshi-edit]').click();
  await page.locator('#modal input[name=color]').evaluate((el) => { el.value = '#aa2266'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
  expect(await cssVar(page, '--pink')).toBe('#aa2266');

  // 保存されていて、読み込み直しても同じ
  await page.reload();
  await expect(page.locator('#oshi-label')).toHaveText('<b>ほしぞら</b>さん推し');
  expect(await cssVar(page, '--pink')).toBe('#aa2266');

  // 「使わない」にするともとの色に戻る
  await page.click('[data-tab=settings]');
  await page.locator('input[data-action=oshi-select][value=""]').check();
  await expect(page.locator('#oshi-label')).toBeHidden();
  expect(await cssVar(page, '--pink')).toBe('');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('推しは3人まで。いま表示する推しを選べる・削除できる', async ({ page }) => {
  await page.goto('/');
  await addOshi(page, 'ほしぞらさん');
  await addOshi(page, 'つきあかりさん', { color: '#ffd84a' });
  await addOshi(page, 'にじいろさん', { color: '#3cb48a' });
  await expect(page.locator('[data-action=oshi-new]')).toHaveCount(0);
  await expect(page.locator('#oshi-box')).toContainText('3人まで');
  await expect(page.locator('#oshi-label')).toHaveText('ほしぞらさん推し'); // 最初の推しが表示される
  await page.locator('input[data-action=oshi-select]').nth(2).check();
  await expect(page.locator('#oshi-label')).toHaveText('つきあかりさん推し');
  expect(await cssVar(page, '--pink')).toBe('#ffd84a');

  await page.locator('.oshi-row [data-action=oshi-edit]').nth(1).click();
  await page.click('#modal [data-action=oshi-delete]');
  await expect(page.locator('#oshi-label')).toBeHidden();
  await expect(page.locator('.oshi-row .oshi-nm')).toHaveCount(3); // 「使わない」＋2人
  await expect(page.locator('[data-action=oshi-new]')).toHaveCount(1);
});

for (const scheme of ['light', 'dark']) {
  test(`${scheme}：明るい色・暗い色でも文字が読める（コントラスト比 4.5 以上）`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const card = scheme === 'dark' ? [0x2a, 0x20, 0x30] : [255, 255, 255];
    let n = 0;
    for (const color of ['#ffd84a', '#fff0f5', '#4a4a5a', '#000000', '#ff6fae', '#3cc4d0']) {
      await page.click('[data-tab=settings]');
      if (n === 0) await page.click('[data-action=oshi-new]'); else await page.locator('[data-action=oshi-edit]').click();
      if (n === 0) await page.fill('#modal input[name=name]', 'ほしぞらさん');
      await page.locator('#modal input[name=color]').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, color);
      await page.locator('#modal button.primary').click();
      await expect(page.locator('#modal')).toBeHidden();
      n++;
      const r = await page.evaluate(() => {
        const cs = (sel, p) => getComputedStyle(document.querySelector(sel))[p];
        const root = getComputedStyle(document.documentElement);
        return {
          barInk: cs('.topbar', 'color'), a: root.getPropertyValue('--bar-a').trim(), b: root.getPropertyValue('--bar-b').trim(),
          fab: [cs('#fab', 'color'), cs('#fab', 'backgroundColor')],
          tab: cs('.tabbar button.active', 'color'),
          prim: [cs('.btn.primary', 'color'), cs('.btn.primary', 'backgroundColor')],
        };
      });
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      {
        expect(ratio(rgbOf(r.barInk), hex(r.a)), `${color} 上のバー(左)`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(rgbOf(r.barInk), hex(r.b)), `${color} 上のバー(右)`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(rgbOf(r.fab[0]), rgbOf(r.fab[1])), `${color} ＋ボタン`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(rgbOf(r.tab), card), `${color} 選んだタブ`).toBeGreaterThanOrEqual(4.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    // 長い名前でも上のバーがはみ出さない
    await page.click('[data-tab=settings]');
    await page.locator('[data-action=oshi-edit]').click();
    await page.fill('#modal input[name=name]', 'ほしぞらさんほしぞらさんほしぞらさんほしぞらさん');
    await page.locator('#modal button.primary').click();
    await expect(page.locator('#modal')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.evaluate(() => (document.querySelector('#oshi-label').textContent.length))).toBeLessThanOrEqual(22);
  });
}

test('推しの画像：正方形に切り抜かれて上のバーに出る・バックアップに入り共有ファイルには入らない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  // 共有ファイルを書き出す弾
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', 'ほしぞら弾');
  await page.fill('input[name=total]', '2');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();

  const png = await makePng(page);
  await addOshi(page, 'ほしぞらさん', { png });
  const img = page.locator('#oshi-av img.oshi-av');
  await expect(img).toHaveAttribute('src', /^blob:/);
  const box = await img.boundingBox();
  expect(Math.abs(box.width - box.height)).toBeLessThan(1);
  const st = await page.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('card-closet');
    rq.onsuccess = () => {
      const t = rq.result.transaction(['assets', 'prefs'], 'readonly');
      const a = t.objectStore('assets').getAll(); const p = t.objectStore('prefs').getAll();
      t.oncomplete = () => res({ assets: a.result.map((x) => ({ kind: x.kind, w: 0, size: x.blob.size, type: x.blob.type })), prefs: p.result });
    };
  }));
  expect(st.assets).toHaveLength(1);
  expect(st.assets[0]).toMatchObject({ kind: 'oshi', type: 'image/jpeg' });
  const side = await page.evaluate(async () => {
    const rq = indexedDB.open('card-closet');
    const blob = await new Promise((res) => { rq.onsuccess = () => { const g = rq.result.transaction('assets').objectStore('assets').getAll(); g.onsuccess = () => res(g.result[0].blob); }; });
    const bmp = await createImageBitmap(blob);
    return [bmp.width, bmp.height];
  });
  expect(side[0]).toBe(side[1]);
  expect(st.prefs[0]).toMatchObject({ key: 'oshi' });

  // バックアップ：推しと画像が入る
  await page.click('[data-tab=settings]');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const file = await dl.path();
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(backup.oshi.list).toHaveLength(1);
  expect(backup.oshi.list[0].name).toBe('ほしぞらさん');
  expect(backup.assets.find((a) => a.id === backup.oshi.list[0].image).data).toMatch(/^data:image\/jpeg;base64,/);

  // 共有ファイル：推しの名前・画像・色は入らない
  await page.click('[data-tab=settings]');
  await page.locator('[data-action=edit-set]').first().click();
  const dl2 = page.waitForEvent('download');
  await page.click('#modal [data-action=export-share]');
  const share = fs.readFileSync(await (await dl2).path(), 'utf8');
  expect(share).not.toContain('ほしぞらさん');
  expect(share).not.toContain('oshi');
  expect(share).not.toContain('data:image');
  await page.keyboard.press('Escape');

  // 全部消してから復元すると、推しも画像も戻る
  await page.click('[data-tab=settings]');
  await page.click('[data-action=wipe]');
  await expect(page.locator('#oshi-label')).toBeHidden();
  await page.setInputFiles('input[data-action=import]', file);
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await expect(page.locator('#oshi-label')).toHaveText('ほしぞらさん推し');
  await expect(page.locator('#oshi-av img.oshi-av')).toHaveAttribute('src', /^blob:/);

  // 画像をはずすと、使われなくなった画像は消える
  await page.locator('[data-action=oshi-edit]').click();
  await page.click('#modal [data-action=oshi-image-clear]');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#oshi-av .oshi-av.stamp')).toBeVisible();
  const n = await page.evaluate(() => new Promise((res) => {
    const rq = indexedDB.open('card-closet');
    rq.onsuccess = () => { const g = rq.result.transaction('assets').objectStore('assets').count(); g.onsuccess = () => res(g.result); };
  }));
  expect(n).toBe(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('古いデータ（v3）を開いても、データはそのままで推しの保存場所が増える', async ({ page }) => {
  await page.goto('/icons/icon.svg'); // アプリを開く前に、v3（prefs なし）の保存場所を作る
  await page.evaluate(() => new Promise((res, rej) => {
    const rq = indexedDB.open('card-closet', 3);
    rq.onupgradeneeded = () => {
      for (const [n, k] of Object.entries({ folders: 'id', catalogs: 'id', cards: 'id', owned: 'cardId', assets: 'id' })) rq.result.createObjectStore(n, { keyPath: k });
    };
    rq.onsuccess = () => {
      const t = rq.result.transaction(['catalogs'], 'readwrite');
      t.objectStore('catalogs').put({ id: 'k1', name: '旧データの弾', createdAt: 1, total: 3, rules: [] });
      t.oncomplete = () => { rq.result.close(); res(); };
    };
    rq.onerror = () => rej(rq.error);
  }));
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await expect(page.locator('.setline .name')).toContainText('旧データの弾');
  const names = await page.evaluate(() => new Promise((res) => { const q = indexedDB.open('card-closet'); q.onsuccess = () => { res({ v: q.result.version, n: [...q.result.objectStoreNames] }); q.result.close(); }; }));
  expect(names.v).toBe(6); // v6：枚数の履歴 history を足した（Issue #108）
  expect(names.n).toContain('prefs');
  await expect(page.locator('#oshi-label')).toBeHidden();
});

test('壊れたバックアップの推し：色・画像・人数が直る', async ({ page }) => {
  await page.goto('/');
  const bad = {
    app: 'card-closet', version: 3, folders: [], catalogs: [], cards: [], owned: [], assets: [],
    oshi: { list: [
      { id: 'a', name: 'あ'.repeat(40), color: 'red', image: 'nothing' },
      { id: 'b', name: 'つきさん', color: '#ABCDEF', image: '' },
      { id: 'c', name: 'c' }, { id: 'd', name: 'd' }, { id: 'e', name: 'e' },
    ], selected: 'zzz' },
  };
  await page.click('[data-tab=settings]');
  await page.locator('input[data-action=import]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(page.locator('#toast')).toHaveText('復元しました');
  await expect(page.locator('.oshi-row .oshi-nm')).toHaveCount(4); // 「使わない」＋3人まで
  await expect(page.locator('#oshi-label')).toBeHidden(); // 選ばれた推しが無いので、ふつうの色
  await page.locator('input[data-action=oshi-select]').nth(2).check();
  await expect(page.locator('#oshi-label')).toHaveText('つきさん推し');
  expect(await cssVar(page, '--pink')).toBe('#abcdef');
  await page.locator('input[data-action=oshi-select]').nth(1).check();
  await expect(page.locator('#oshi-label')).toHaveText('あ'.repeat(20) + '推し'); // 名前は20字まで
  expect(await cssVar(page, '--pink')).toBe('#ff6fae'); // 色が壊れていたので、最初の色
});
