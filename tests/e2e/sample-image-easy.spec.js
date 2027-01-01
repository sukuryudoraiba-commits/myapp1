// みほん画像（Issue #46）：かんたんモードのカード画面でも、みほん画像をえらべる。名前はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } }); // ふつうの初期値（かんたんモード）で始める

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makeImg(page, color) {
  const b64 = await page.evaluate((color) => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 50, 70);
    return cv.toDataURL('image/png').split(',')[1];
  }, color);
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

test('かんたんモード：みほん画像をえらべる（枚数は変わらない）。注意は1回だけ。はずせる', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほし');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await page.setInputFiles('#view .easycam input', await makeImg(page, '#d33'));
  await page.click('#fit-ok');
  await page.click('#easy-save');
  await page.click('#modal [data-action=close]');

  await page.click('.ecard');
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  await openCardMore(page);
  await page.click('[data-action=sample-pick]');
  await expect(page.locator('#sample-note')).toContainText('この端末の中だけで使われます');
  await page.click('[data-action=sample-ok]');
  await expect(page.locator('#easy-card-title')).toBeVisible(); // カードの画面にもどる
  await page.setInputFiles('#sample-input', await makeImg(page, '#36c'));
  await page.click('#fit-ok');
  await expect(page.locator('#sample-prev')).toHaveCSS('background-image', /blob:/);
  await expect(page.locator('#easy-qty')).toHaveText('1枚');

  // 選び直しは注意なし
  await page.click('[data-action=sample-pick]');
  await expect(page.locator('#sample-note')).toHaveCount(0);
  await page.setInputFiles('#sample-input', await makeImg(page, '#3a3'));
  await page.click('#fit-ok');
  await expect(page.locator('#sample-prev')).toBeVisible();

  await page.click('[data-action=sample-clear]');
  await expect(page.locator('#sample-prev')).toHaveCount(0);
  await expect(page.locator('[data-action=sample-clear]')).toHaveCount(0);
  await expect(page.locator('#easy-qty')).toHaveText('1枚');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
