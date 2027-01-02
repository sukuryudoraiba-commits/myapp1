// カードをタップしたとき：まずカードを大きく見る。編集は「編集・詳しい情報」を開いてから
const { test, expect } = require('./base');
const { watch, openCardMore } = require('./helpers');

async function seed(page, { easy = false } = {}) {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/');
  await page.evaluate(async (easy) => {
    const cv = document.createElement('canvas'); cv.width = 372; cv.height = 520;
    const x = cv.getContext('2d'); x.fillStyle = '#c3a6ff'; x.fillRect(0, 0, 372, 520);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.9));
    const mk = (id, no, name, qty, memo = '') => ({ id, setId: '', no, name, rarity: 'SR', brand: '', category: '', qty, wish: false, trade: false, memo, photo: null, createdAt: 1 });
    await saveCard(mk('a', 'QX-001', 'ほしのドレス', 2, '駅前のお店で'), { id: 'ph1', blob }, null, { reason: 'x' });
    await saveCard(mk('b', 'QX-002', 'つきのドレス', 0));
    await saveCard(mk('c', 'QX-003', 'そらのドレス', 1));
    render();
    window.__open = (id) => (easy ? easyCard(id) : cardDetail(id));
  }, easy);
}
const open = (page, id) => page.evaluate((i) => window.__open(i), id);

test('カード一覧でタップすると、カードが大きく出て、見えるのは最低限の情報だけ', async ({ page }) => {
  const w = watch(page);
  await seed(page);
  await page.click('[data-tab=cards]');
  await page.getByRole('button', { name: 'ほしのドレスを開く' }).click();
  const hero = page.locator('#dphoto');
  await expect(hero).toHaveCSS('background-image', /blob:/);
  const b = await hero.boundingBox();
  expect(b.width).toBeGreaterThan(300); // 360px の画面で、幅いっぱい近く
  expect(b.height / b.width).toBeCloseTo(7 / 5, 1);
  await expect(hero).toBeInViewport({ ratio: 1 });
  const m = page.locator('#modal');
  for (const t of ['ほしのドレス', 'No.QX-001', 'SR', '2枚', '駅前のお店で']) await expect(m).toContainText(t);
  await expect(m.getByRole('button', { name: '閉じる' })).toBeInViewport({ ratio: 1 });
  // 編集の操作は、たたんである
  await expect(m.locator('input:visible, textarea:visible, [data-action=edit-card]:visible, .stepper:visible')).toHaveCount(0);
  await openCardMore(page);
  await expect(m.locator('[data-action=edit-card]')).toBeInViewport();
  await expect(page.locator('#dqty')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(w.errors).toEqual([]); expect(w.external).toEqual([]);
});

test('直している間は開いたまま。大きいほうの情報もすぐ変わる。閉じて開き直すと、また見る画面から', async ({ page }) => {
  await seed(page);
  await open(page, 'a');
  await openCardMore(page);
  await page.click('[data-action=detail-inc]');
  await expect(page.locator('#card-qty')).toHaveText('3枚');
  await expect(page.locator('#card-more')).toHaveAttribute('open', '');
  await page.fill('textarea[data-detail=memo]', '大切なカード');
  await page.locator('textarea[data-detail=memo]').blur();
  await expect(page.locator('#card-memo')).toHaveText('大切なカード');
  // 理由をつけて減らして、もどってきたときも開いたまま
  await page.click('[data-action=detail-dec]');
  await page.click('#reduce-reasons [data-v="あげた"]');
  await page.click('#reduce-go');
  await expect(page.locator('#card-qty')).toHaveText('2枚');
  await expect(page.locator('#card-more')).toHaveAttribute('open', '');
  await page.click('#modal [data-action=close]');
  await open(page, 'a');
  await expect(page.locator('#dphoto')).toBeVisible();
  await expect(page.locator('[data-action=edit-card]')).toBeHidden();
});

test('写真がないカードは、写真を入れるボタンが見える。未所持は「撮って登録」「欲しい」「手に入れた」が見える', async ({ page }) => {
  await seed(page);
  await open(page, 'c');
  await expect(page.locator('#dphoto')).toContainText('QX-003');
  await expect(page.locator('#modal label.filebtn', { hasText: '写真を撮る' })).toHaveCount(1);
  await expect(page.locator('#modal input[type=file]:not(#sample-input)')).toHaveCount(1); // 写真のボタンは1つだけ
  await open(page, 'b');
  await expect(page.locator('#card-qty')).toHaveText('未所持');
  await expect(page.locator('#shoot')).toBeVisible();
  await expect(page.locator('[data-action=detail-wish]')).toBeVisible();
  await page.click('[data-action=detail-got]');
  await expect(page.locator('#card-qty')).toHaveText('1枚');
});

test('かんたんモードも同じ：大きく見て、開くと名前や枚数を直せる', async ({ page }) => {
  await seed(page, { easy: true });
  await open(page, 'a');
  expect((await page.locator('#easy-card-photo').boundingBox()).width).toBeGreaterThan(300);
  await expect(page.locator('#modal input:visible')).toHaveCount(0);
  await openCardMore(page);
  await page.fill('[data-easy=name]', 'ほしぞらのドレス');
  await page.fill('[data-easy=rarity]', 'UR');
  await page.locator('[data-easy=rarity]').blur();
  await expect(page.locator('#easy-card-title')).toHaveText('ほしぞらのドレス');
  await expect(page.locator('#modal .dmeta')).toContainText('UR');
});

test('「探す」と「集まり具合」：名前と、いちばん上の1行で、何をする画面か分かる', async ({ page }) => {
  await seed(page);
  await page.click('[data-tab=cards]');
  await expect(page.locator('.tabhead h2')).toHaveText('カードを探す');
  await expect(page.locator('.tabhead p')).toContainText('名前や番号で探して');
  await page.click('[data-tab=collection]');
  await expect(page.locator('.tabhead h2')).toHaveText('集まり具合');
  await expect(page.locator('.tabhead p')).toContainText('あと何が足りないか');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
