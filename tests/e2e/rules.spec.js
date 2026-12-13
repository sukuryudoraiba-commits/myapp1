// 番号ルールでカタログを作る（Issue #7）。記号はすべて架空（QX / ZZ）
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const rule = (page, k) => page.locator(`#modal [data-rule=${k}]`);

async function fillRule(page, { prefix = '', sep = '-', digits = '3', from, to, label = '' }) {
  await rule(page, 'prefix').fill(prefix);
  await rule(page, 'sep').selectOption(sep);
  await rule(page, 'digits').selectOption(digits);
  await rule(page, 'from').fill(String(from));
  await rule(page, 'to').fill(String(to));
  await rule(page, 'label').fill(label);
}

async function addRule(page, r) {
  await fillRule(page, r);
  await page.click('#rule-add');
}

async function newSet(page, name) {
  await page.getByRole('button', { name: /弾を追加/ }).first().click();
  await page.fill('input[name=name]', name);
}

const save = (page) => page.locator('#modal button.primary').click();

// 画面に出ている番号と、保存された番号を取り出す（表示と保存が同じ形かを確かめるため）
const storedNos = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('card-closet');
  r.onsuccess = () => {
    const q = r.result.transaction('cards').objectStore('cards').getAll();
    q.onsuccess = () => res(q.result.map((c) => c.no).sort());
  };
}));

test('入力中にプレビューが出て、追加したルールで空きポケットがまとまって作られる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await fillRule(page, { prefix: 'QX', digits: '3', from: 1, to: 30, label: 'ふつう' });
  await expect(page.locator('#rule-preview')).toHaveText('できる番号：QX-001、QX-002、… QX-030（30枚）');
  await page.click('#rule-add');
  await expect(page.locator('#rule-list')).toContainText('ふつう');
  await addRule(page, { prefix: 'ZZ', sep: '', digits: '2', from: 1, to: 5, label: 'おまけ' });
  await expect(page.locator('#rule-list li')).toHaveCount(2);
  await save(page);
  await expect(page.locator('#modal')).toBeHidden();

  await page.click('[data-tab=cards]');
  await expect(page.getByText('35 種類を表示中')).toBeVisible();
  const nos = await storedNos(page);
  expect(nos).toHaveLength(35);
  expect(nos).toContain('QX-001');
  expect(nos).toContain('QX-030');
  expect(nos).toContain('ZZ01');
  expect(nos).toContain('ZZ05');
  // 画面に出る番号も、保存された番号と同じ形
  await expect(page.locator('.tile .no').filter({ hasText: 'No.QX-001' })).toHaveCount(1);
  await expect(page.locator('.tile .no').filter({ hasText: 'No.ZZ01' })).toHaveCount(1);
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('重なるルール・500枚を超えるルールは追加できず、理由が出る', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await addRule(page, { prefix: 'QX', from: 1, to: 30 });

  await fillRule(page, { prefix: 'QX', from: 20, to: 40 });
  await expect(page.locator('#rule-preview')).toContainText('重なります');
  await expect(page.locator('#rule-add')).toBeDisabled();
  await expect(page.locator('#rule-list li')).toHaveCount(1);

  await fillRule(page, { prefix: 'ZZ', from: 1, to: 501 });
  await expect(page.locator('#rule-preview')).toContainText('500枚まで');
  await expect(page.locator('#rule-add')).toBeDisabled();

  await fillRule(page, { prefix: 'ZZ', digits: '1', from: 1, to: 12 });
  await expect(page.locator('#rule-preview')).toContainText('桁に入りきらない');

  // ちょうど500枚はOK。別の頭の文字なら重ならない
  await fillRule(page, { prefix: 'ZZ', digits: '3', from: 1, to: 500 });
  await expect(page.locator('#rule-add')).toBeEnabled();
  // ルールを消すと、その番号は使える
  await page.getByRole('button', { name: /ルール「QX」を削除/ }).click();
  await fillRule(page, { prefix: 'QX', from: 20, to: 40 });
  await expect(page.locator('#rule-add')).toBeEnabled();
});

test('既存のカタログにルールを足すと、足りない番号だけ作られ、既存のカードは消えない', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await addRule(page, { prefix: 'QX', from: 1, to: 5 });
  await save(page);

  // 1枚に名前をつけて持っていることにする
  await page.click('[data-tab=cards]');
  await page.locator('.tile', { hasText: 'No.QX-003' }).locator('.thumb').click();
  await page.locator('#modal [data-action=edit-card]').click();
  await page.fill('input[name=name]', 'ひとつめ');
  await page.fill('input[name=qty]', '2');
  await page.locator('#modal button.primary').click();

  // 範囲をのばしたルール（QX 1〜8）は重なるので、続きのルールを足す
  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: '編集' }).click();
  await addRule(page, { prefix: 'QX', from: 6, to: 8 });
  await addRule(page, { prefix: 'ZZ', from: 1, to: 2 });
  await save(page);

  const nos = await storedNos(page);
  expect(nos).toEqual(['QX-001', 'QX-002', 'QX-003', 'QX-004', 'QX-005', 'QX-006', 'QX-007', 'QX-008', 'ZZ-001', 'ZZ-002']);
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tile', { hasText: 'No.QX-003' })).toContainText('ひとつめ');
  await expect(page.locator('.tile', { hasText: 'No.QX-003' })).toContainText('×2');

  // もう一度開いて保存しても、二重にはできない
  await page.click('[data-tab=home]');
  await page.getByRole('button', { name: '編集' }).click();
  await save(page);
  expect(await storedNos(page)).toHaveLength(10);
});

test('同じ番号の既存カードがあるときは、その番号は作らない', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await save(page);
  await page.click('#fab');
  await page.fill('input[name=name]', 'さきに登録');
  await page.selectOption('select[name=setId]', { label: 'ためし弾' });
  await page.fill('input[name=no]', 'QX-002');
  await page.locator('#modal button.primary').click();

  await page.getByRole('button', { name: '編集' }).click();
  await addRule(page, { prefix: 'QX', from: 1, to: 3 });
  await save(page);
  const nos = await storedNos(page);
  expect(nos).toEqual(['QX-001', 'QX-002', 'QX-003']);
});

test('カードを1枚登録するとき、番号の頭の文字からグループが決まり、一覧で並べる・絞り込める', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await addRule(page, { prefix: 'QX', from: 1, to: 3, label: 'ふつう' });
  await addRule(page, { prefix: 'ZZ', from: 1, to: 2, label: 'おまけ' });
  await save(page);

  await page.click('#fab');
  await page.selectOption('select[name=setId]', { label: 'ためし弾' });
  await page.fill('input[name=no]', 'ZZ-009');
  await expect(page.locator('#group-hint')).toHaveText('グループ：おまけ');
  await page.fill('input[name=no]', 'QX-002');
  await expect(page.locator('#group-hint')).toHaveText('グループ：ふつう');
  await page.fill('input[name=no]', 'AB-001');
  await expect(page.locator('#group-hint')).toHaveText('');
  await page.fill('input[name=name]', 'ばんがい');
  await page.fill('input[name=no]', 'ZZ-009');
  await page.locator('#modal button.primary').click();

  await page.click('[data-tab=cards]');
  await expect(page.getByText('6 種類を表示中')).toBeVisible();
  // グループごとに並ぶ：ふつう（QX）→ おまけ（ZZ）
  const nos = await page.locator('.tile .no').allTextContents();
  expect(nos.map((t) => t.replace(/.*No\./, ''))).toEqual(['QX-001', 'QX-002', 'QX-003', 'ZZ-001', 'ZZ-002', 'ZZ-009']);

  await page.selectOption('select[data-filter=group]', 'おまけ');
  await expect(page.getByText('3 種類を表示中')).toBeVisible();
  await expect(page.locator('.tile .no').filter({ hasText: 'QX' })).toHaveCount(0);
  await page.selectOption('select[data-filter=group]', '');
  await expect(page.getByText('6 種類を表示中')).toBeVisible();
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('バインダー表示でもグループで絞り込める（360px幅で横スクロールなし）', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const w = watch(page);
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await addRule(page, { prefix: 'QX', from: 1, to: 3, label: 'ふつう' });
  await addRule(page, { prefix: 'ZZ', from: 1, to: 2, label: 'おまけ' });
  await expect(page.locator('#modal')).toHaveJSProperty('scrollWidth', await page.locator('#modal').evaluate((e) => e.clientWidth));
  await save(page);

  await page.click('[data-action=new-folder]');
  await page.fill('input[name=name]', 'ためし');
  await page.getByLabel('ためし弾').check();
  await page.locator('#modal button.primary').click();
  await page.click('.shelf .binder:not(.add) .open');

  await expect(page.locator('.pocket')).toHaveCount(5);
  await page.selectOption('select[data-bgroup]', 'おまけ');
  await expect(page.locator('.pocket')).toHaveCount(2);
  await expect(page.locator('.pocket .pno').first()).toHaveText('ZZ-001');
  const over = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(over).toBe(false);
  expect(w.external).toEqual([]);
  expect(w.errors).toEqual([]);
});

test('桁数だけ違うルールでも、数字の範囲が重なれば追加できない。重ならなければ追加できる', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ためし弾');
  await addRule(page, { prefix: 'QX', digits: '2', from: 1, to: 30 });

  await fillRule(page, { prefix: 'QX', digits: '3', from: 20, to: 40 });
  await expect(page.locator('#rule-preview')).toContainText('重なります');
  await expect(page.locator('#rule-add')).toBeDisabled();

  await fillRule(page, { prefix: 'QX', digits: '3', from: 1, to: 30 });
  await expect(page.locator('#rule-preview')).toContainText('重なります');
  await expect(page.locator('#rule-add')).toBeDisabled();

  // 重ならない範囲・別の頭の文字は、桁数が違っても追加できる
  await fillRule(page, { prefix: 'QX', digits: '3', from: 31, to: 60 });
  await expect(page.locator('#rule-add')).toBeEnabled();
  await fillRule(page, { prefix: 'ZZ', digits: '3', from: 1, to: 30 });
  await expect(page.locator('#rule-add')).toBeEnabled();
  await page.click('#rule-add');
  await expect(page.locator('#rule-list li')).toHaveCount(2);
});
