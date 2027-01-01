// 共通ヘルパー：ページのエラーと外部通信を記録する
function watch(page) {
  const errors = [];
  const external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  return { errors, external };
}

// 弾を作るとバインダーができる（Issue #35）。弾の名前と同じバインダーを開いて、編集画面を出す
async function editBinder(page, name) {
  await page.getByRole('button', { name: `バインダー「${name}」を開く` }).click();
  await page.click('[data-action=edit-folder]');
}

// 「くわしい設定」（1つのバインダーに複数の弾を入れる）を開く
async function openMore(page) {
  const d = page.locator('#folder-more');
  if (!(await d.evaluate((e) => e.open))) await d.locator('summary').click();
}

// バインダーの編集を保存して、棚にもどる
async function saveToShelf(page) {
  await page.locator('#modal button.primary').click();
  await page.click('[data-action=close-folder]');
}

// カードは、まず大きく見る画面で開く。直す操作は「編集・詳しい情報」を開いてから
async function openCardMore(page) {
  const d = page.locator('#card-more');
  await d.waitFor();
  if (!(await d.evaluate((e) => e.open))) await d.locator('> summary').click();
}

module.exports = { openCardMore, watch, editBinder, openMore, saveToShelf };
