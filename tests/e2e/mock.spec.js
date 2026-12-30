// 設計モック（mock/index.html）が壊れていないこと
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test('モックが表示され、エラーも外部通信もない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/mock/v1.html');
  await expect(page.locator('.frame')).toHaveCount(7);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('番号ルール：プレビュー・追加・重複チェックが動く', async ({ page }) => {
  await page.goto('/mock/v1.html');
  await expect(page.locator('#rulePv')).toContainText('CP-001、CP-002、… CP-008（8 枚の空きポケットを作成）');
  await page.click('#addRule');
  await expect(page.locator('#ruleTotal')).toHaveText('3 ルール・合計 80 枚');
  await page.fill('#rFrom', '5');
  await page.fill('#rTo', '6');
  await expect(page.locator('#rulePv')).toHaveText('同じ番号がすでにあります');
  await expect(page.locator('#addRule')).toBeDisabled();
});

test('弾取り込み：長文の行は除外される', async ({ page }) => {
  await page.goto('/mock/v1.html');
  await page.click('#modeSeg [data-v=paste]');
  await page.fill('#imText', `01, テストA, SR\n02, ${'あ'.repeat(60)}, R\n03 テストC`);
  await expect(page.locator('#imCount')).toHaveText('2 枚（長文 1 行を除外）');
});
