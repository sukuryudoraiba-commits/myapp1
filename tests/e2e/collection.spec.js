// コレクション画面（Issue #30）：全体マップ・足りない一覧・文字でコピー。名前・記号はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const rule = (page, k) => page.locator(`#modal [data-rule=${k}]`);

async function addRule(page, { prefix, digits = '3', from, to, label }) {
  await rule(page, 'prefix').fill(prefix);
  await rule(page, 'sep').selectOption('-');
  await rule(page, 'digits').selectOption(digits);
  await rule(page, 'from').fill(String(from));
  await rule(page, 'to').fill(String(to));
  await rule(page, 'label').fill(label);
  await page.click('#rule-add');
}

// 番号ルールだけで作る弾（名前は空）
async function ruleSet(page, name, rules) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  for (const r of rules) await addRule(page, r);
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

async function addSet(page, name, total) {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('input[name=total]', String(total));
  await page.locator('#modal button.primary').click();
}

async function addCard(page, set, no, name, qty, rarity = '') {
  await page.click('#fab');
  await page.fill('input[name=name]', name);
  await page.selectOption('select[name=setId]', { label: set });
  await page.fill('input[name=no]', no);
  await page.fill('input[name=rarity]', rarity);
  await page.fill('input[name=qty]', String(qty));
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// クリップボードを差し替えて、書き込まれた文字を window.__copied に残す
const stubClipboard = (page, fail = false) => page.evaluate((fail) => {
  window.__copied = null;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (t) => { if (fail) throw new Error('no'); window.__copied = t; } },
  });
}, fail);

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test('ぜんぶ：マス目の数と色・グループごとの進み具合・マスから詳細・まとめ', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await ruleSet(page, 'ためし弾', [
    { prefix: 'QX', from: 1, to: 10, label: 'ふつう' },
    { prefix: 'ZZ', from: 1, to: 4, label: 'おまけ' },
  ]);
  await page.click('[data-tab=collection]');
  await expect(page.locator('.tabbar button')).toHaveCount(5);
  await expect(page.locator('[data-coll=all]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#coll-kinds')).toHaveText('持っている種類 0 / 全体 14（0%）');
  await expect(page.locator('#coll-done')).toHaveText('0');
  await expect(page.locator('.cell')).toHaveCount(14);
  await expect(page.locator('.cell.none')).toHaveCount(14);
  await expect(page.locator('.chead')).toHaveText(['ふつう0 / 10', 'おまけ0 / 4']);
  // マスは番号だけ（空きポケットの名前は無い）
  await expect(page.locator('.cell .cno').first()).toHaveText('QX-001');

  // マスから詳細 → 手に入れた → もう1枚
  await page.locator('.cell', { hasText: 'QX-001' }).click();
  await expect(page.locator('#modal')).toContainText('QX-001');
  await page.click('#modal [data-action=detail-got]');
  await page.click('#modal [data-action=close]');
  await page.locator('.cell', { hasText: 'QX-002' }).click();
  await page.click('#modal [data-action=detail-got]');
  await openCardMore(page);
  await page.click('#modal [data-action=detail-inc]');
  await expect(page.locator('#dqty')).toHaveText('×2');
  await page.click('#modal [data-action=close]');

  await expect(page.locator('.cell.own')).toHaveCount(2);
  await expect(page.locator('.cell.none')).toHaveCount(12);
  await expect(page.locator('.cell .cq')).toHaveText(['×2']);
  await expect(page.locator('.cell.own .cq')).toHaveCount(1);
  await expect(page.locator('.chead')).toHaveText(['ふつう2 / 10', 'おまけ0 / 4']);
  await expect(page.locator('.cbar i').first()).toHaveAttribute('style', /width:20%/);
  await expect(page.locator('#coll-kinds')).toHaveText('持っている種類 2 / 全体 14（14%）');

  // 1行に 6〜8 マス（360px）
  await page.setViewportSize({ width: 360, height: 740 });
  const cols = await page.locator('.cells').first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(cols).toBeGreaterThanOrEqual(6);
  expect(cols).toBeLessThanOrEqual(8);
  expect(await overflow(page)).toBe(false);

  // 全部集めるとコンプリートの数が増える
  for (let i = 3; i <= 14; i++) {
    const cell = page.locator('.cell.none').first();
    await cell.click();
    await page.click('#modal [data-action=detail-got]');
    await page.click('#modal [data-action=close]');
  }
  await expect(page.locator('#coll-done')).toHaveText('1');
  await expect(page.locator('#coll-kinds')).toHaveText('持っている種類 14 / 全体 14（100%）');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('500枚の弾でもマス目が一度に作られる', async ({ page }) => {
  await page.goto('/');
  await ruleSet(page, 'おおきい弾', [{ prefix: 'QX', digits: '3', from: 1, to: 500, label: 'ぜんぶ' }]);
  await page.click('[data-tab=collection]');
  await expect(page.locator('.cell')).toHaveCount(500);
});

test('足りない：件数・グループとレアリティの絞り込み・名前なしは番号だけ・文字でコピー', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await addSet(page, 'A弾', 5);
  await addSet(page, 'B弾', 5);
  await addCard(page, 'A弾', 'QX-001', 'もっている', 1, 'N');
  await addCard(page, 'A弾', 'QX-003', 'ためしカード', 0, 'R');
  await addCard(page, 'A弾', 'QX-004', '<b>たいとる</b>', 0, 'SR');
  await addCard(page, 'B弾', 'ZZ-001', 'べつの弾', 0, 'R');
  await ruleSet(page, 'ルール弾', [{ prefix: 'QY', from: 1, to: 2, label: 'あき' }]);

  await page.click('[data-tab=collection]');
  await page.click('[data-coll=missing]');
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：5枚');
  // <b> はそのまま文字で出る（タグとして働かない）
  await expect(page.locator('#coll-body b')).toHaveCount(0);
  await expect(page.locator('.mrow .t').filter({ hasText: '<b>たいとる</b>' })).toHaveCount(1);
  // 名前が空のカードは番号だけ
  await expect(page.locator('.mrow .t').filter({ hasText: /^QY-001$/ })).toHaveCount(1);

  // 弾で絞る → レアリティで絞る
  await page.selectOption('[data-coll-filter=setId]', { label: 'A弾' });
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：2枚');
  await page.selectOption('[data-coll-filter=rarity]', 'SR');
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：1枚');
  await page.selectOption('[data-coll-filter=rarity]', '');

  // コピーされる文字：1行1枚・文字だけ
  await stubClipboard(page);
  await page.click('[data-action=copy-missing]');
  expect(await page.evaluate(() => window.__copied)).toBe('QX-003 ためしカード（R）\nQX-004 <b>たいとる</b>（SR）');

  // すべての弾＋グループ絞り込み
  await page.selectOption('[data-coll-filter=setId]', '');
  await page.selectOption('[data-coll-filter=group]', 'あき');
  await expect(page.locator('#missing-count')).toHaveText('足りないカード：2枚');
  await page.click('[data-action=copy-missing]');
  expect(await page.evaluate(() => window.__copied)).toBe('QY-001\nQY-002');

  // 一覧から詳細が開く
  await page.locator('.mrow').first().click();
  await expect(page.locator('#modal')).toContainText('QY-001');
  await page.click('#modal [data-action=close]');

  // クリップボードが使えないとき：選んでコピーできる文字欄
  await stubClipboard(page, true);
  await page.click('[data-action=copy-missing]');
  await expect(page.locator('#modal textarea')).toHaveValue('QY-001\nQY-002');
  await page.click('#modal [data-action=close]');

  // ぜんぶ表示：<b> は文字のまま、マスをタップで詳細
  await page.click('[data-coll=all]');
  await page.selectOption('[data-coll-filter=setId]', { label: 'A弾' });
  await expect(page.locator('.cell')).toHaveCount(3);
  await expect(page.locator('.chead')).toHaveCount(0); // ルールのない弾は見出しなし
  await page.locator('.cell', { hasText: 'QX-004' }).click();
  await expect(page.locator('#modal')).toContainText('<b>たいとる</b>');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

for (const scheme of ['light', 'dark']) {
  test(`360px・${scheme}モードで横スクロールが出ない（ぜんぶ・足りない）`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    await ruleSet(page, 'ながい名前のためし弾弾その二', [
      { prefix: 'QX', from: 1, to: 120, label: 'とてもながいグループの名前をつけてみる' },
    ]);
    await page.click('[data-tab=collection]');
    expect(await overflow(page)).toBe(false);
    await page.click('[data-coll=missing]');
    expect(await overflow(page)).toBe(false);
    // ダークでも、持っている／いないマスの文字が背景と同じ色にならない
    await page.click('[data-coll=all]');
    const colors = await page.locator('.cell.none').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor, s.borderTopStyle];
    });
    expect(colors[0]).not.toBe(colors[1]);
    expect(colors[2]).toBe('dashed');
  });
}
