// 番号の英字が小文字で読まれても番号が入る（Issue #84）。名前・記号はすべて架空
// 読み取りの結果は window.__ocrFake で決めた値に置きかえる（本物の読み取りでは、切り抜きによって「Qx-012」のように読まれることがある）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(120_000);

const png = (b64, name = 'card.png') => ({ name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
const tiny = (page, hue = 200) => page.evaluate((hue) => {
  const cv = document.createElement('canvas');
  cv.width = 50; cv.height = 70;
  const x = cv.getContext('2d');
  x.fillStyle = `hsl(${hue} 60% 50%)`; x.fillRect(0, 0, 50, 70);
  return cv.toDataURL('image/png').split(',')[1];
}, hue).then((b) => png(b));
const fake = (page, text) => page.evaluate((text) => { window.__ocrFake = { no: '', text }; }, text);

test('番号の候補：大文字にそろえて返す。ただの英単語・小文字だけの語は、学んだ形に合うときだけ', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => {
    const rn = (r, n) => r.prefix + String(n).padStart(r.digits, '0');
    const shapes = CardOcr.learnShapes(['QX-001', 'QX-002']);
    const f = (t, s = []) => CardOcr.findNoCandidates(t, [], rn, s);
    return {
      qx: f('ほしぞらドレス\nQx-012\n', shapes),
      qxNoShape: f('ほしぞらドレス\nQx-012\n'),
      e1: f('e1-01', CardOcr.learnShapes(['E1-02', 'E1-03'])),
      e1NoShape: f('e1-01'),
      big: f('E1-01'),
      dress: f('Dress 2024').filter((n) => CardOcr.isStrictNo(n)),
      ok: f('ok-1 yes').filter((n) => CardOcr.isStrictNo(n)),
      lower: f('ab-12'),
      lowerShape: f('ab-12', CardOcr.learnShapes(['AB-01', 'AB-02'])),
    };
  });
  expect(r.qx).toContain('QX-012');
  expect(r.qxNoShape).toContain('QX-012');
  expect(r.e1).toContain('E1-01');
  expect(r.e1NoShape).not.toContain('E1-01'); // 小文字だけ：学んだ形がないと番号にしない
  expect(r.big).toContain('E1-01');
  expect(r.dress).toEqual([]);
  expect(r.ok).toEqual([]);
  expect(r.lower).not.toContain('AB-12');
  expect(r.lowerShape).toContain('AB-12');
});

async function easyShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
}
async function easyAdd(page, file) {
  await page.setInputFiles('#view .easycam input', file);
  await page.click('#fit-orig');
  await expect(page.locator('#easy-read')).toHaveAttribute('data-state', 'ok', { timeout: 30_000 });
}
async function addFirst(page) {
  await fake(page, 'QX-011');
  await easyAdd(page, await tiny(page));
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-011');
  await page.click('#easy-save');
  await expect(page.locator('#easy-done')).toHaveText('追加しました');
  await page.click('#modal [data-action=close]');
}

test('かんたん追加：小文字まじり「Qx-012」でも番号が QX-012 で入る', async ({ page }) => {
  const w = watch(page);
  await easyShelf(page);
  await addFirst(page);
  await fake(page, 'ほしぞらドレス\nQx-012\n');
  await easyAdd(page, await tiny(page, 40));
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('まとめて追加：小文字まじりの番号でも読めて、同じカードは枚数+1', async ({ page }) => {
  const w = watch(page);
  await easyShelf(page);
  await addFirst(page);
  await fake(page, 'ほしぞらドレス\nQx-011\n');
  await page.click('#fab');
  await page.locator('#bulk-pick input').setInputFiles([await tiny(page, 10), await tiny(page, 90)]);
  await expect(page.locator('#bulk-progress')).toHaveText('2 / 2 枚 処理が終わりました', { timeout: 60_000 });
  const rows = page.locator('#bulk-list .brow');
  for (const i of [0, 1]) {
    await expect(rows.nth(i).locator('input[name=no]')).toHaveValue('QX-011');
    await expect(rows.nth(i).locator('.bstat')).toHaveText('枚数+1（同じカード）');
  }
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});
