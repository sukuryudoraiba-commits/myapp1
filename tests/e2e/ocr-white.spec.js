// 白い文字の番号（色つきの丸い帯の上）を読む（Issue #70）。画像はすべて canvas で描く（本物のカード画像は入れない：P1）。名前・記号は架空。
const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

const confirmTitle = (page) => page.locator('#modal h3', { hasText: 'この内容でいいですか？' });

async function makeBandCard(page, { band, text = 'E1-01 PR', noise = false } = {}) {
  const b64 = await page.evaluate(({ band, text, noise }) => {
    const w = 630, h = 880;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const x = cv.getContext('2d');
    let seed = 777;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let yy = 0; yy < h; yy += 4) for (let xx = 0; xx < w; xx += 4) {
      x.fillStyle = `hsl(${Math.floor(rnd() * 360)} ${40 + rnd() * 40}% ${50 + rnd() * 35}%)`;
      x.fillRect(xx, yy, 4, 4);
    }
    const fs = Math.round(h * 0.026);
    if (noise) { // 字ではない細かい線だけ
      x.strokeStyle = '#fff'; x.lineWidth = 2;
      for (let i = 0; i < 25; i++) { x.beginPath(); x.moveTo(rnd() * w * 0.35, h * (0.94 + rnd() * 0.05)); x.lineTo(rnd() * w * 0.35, h * (0.94 + rnd() * 0.05)); x.stroke(); }
    } else {
      const bw = w * 0.27, bh = fs * 1.9, bx = 8, by = h * 0.955;
      x.fillStyle = band; x.beginPath(); x.roundRect(bx, by, bw, bh, bh / 2); x.fill();
      x.fillStyle = '#fff'; x.font = `bold ${fs}px sans-serif`; x.textBaseline = 'middle'; x.textAlign = 'left';
      x.fillText(text, bx + bh / 2, by + bh / 2 + 1);
    }
    return cv.toDataURL('image/png').split(',')[1];
  }, { band, text, noise });
  return { name: 'band.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function scanCard(page, file) {
  await page.click('#fab');
  await page.locator('#scan-btn input').setInputFiles(file);
  await page.click('#fit-ok');
  await expect(confirmTitle(page)).toBeVisible({ timeout: 200_000 });
}

test.describe('白い文字の番号', () => {
  test.setTimeout(240_000);

  test('ピンクの帯の上の白い文字 E1-01 PR → 番号・レアリティが入る。2回目は4秒以内', async ({ page }) => {
    await page.goto('/');
    await scanCard(page, await makeBandCard(page, { band: '#e0558f' }));
    await expect(page.locator('#modal input[name=no]')).toHaveValue('E1-01');
    await expect(page.locator('#modal input[name=rarity]')).toHaveValue('PR');
    await page.click('[data-action=scan-cancel]');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeBandCard(page, { band: '#e0558f' }));
    const t0 = Date.now();
    await page.click('#fit-ok');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 200_000 });
    const sec = (Date.now() - t0) / 1000;
    console.log(`白い文字の読み取り（2回目）：${sec.toFixed(2)} 秒`);
    expect(sec).toBeLessThanOrEqual(4);
  });

  test('金色の帯の上の白い文字（明るさの差が小さい）→ 入る、または空。まちがった番号は入らない', async ({ page }) => {
    await page.goto('/');
    await scanCard(page, await makeBandCard(page, { band: '#d9b84a', text: 'E1-22 N' }));
    const no = await page.locator('#modal input[name=no]').inputValue();
    expect(['', 'E1-22']).toContain(no);
    if (no) expect(await page.locator('#modal input[name=rarity]').inputValue()).toBe('N');
  });

  test('ノイズだけのすみ → 番号は空（短いまちがった番号は入らない）', async ({ page }) => {
    await page.goto('/');
    await scanCard(page, await makeBandCard(page, { noise: true }));
    await expect(page.locator('#modal input[name=no]')).toHaveValue('');
  });
});

test('番号はきびしい形だけ・名前は確からしさ70未満なら入れない（部品の単体）', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => ({
    short1: CardOcr.pickNo(['F9', 'S4', '4', 'NM4', 'WW2', 'A2'], []),
    short2: CardOcr.pickNo(['F-9 S-4 A-2'], []),
    ok: CardOcr.pickNo(['xx E1-31 ER'], []),
    strict: ['E1-01', 'AB-123', 'F9', 'E1-1', 'ABCD-01', 'e1-01'].map((n) => CardOcr.isStrictNo(n)),
    confLow: CardOcr.nameConfidence([{ text: 'ほし', confidence: 40 }, { text: 'ぞら', confidence: 80 }]),
    confNone: CardOcr.nameConfidence([]),
    lowName: interpretScan({ text: 'ほしぞらキャミソール\n', no: '', rarity: '', nameConf: 69 }, ''),
    highName: interpretScan({ text: 'ほしぞらキャミソール\n', no: '', rarity: '', nameConf: 85 }, ''),
    wholeShort: interpretScan({ text: 'F9\nS4\n4\n', no: '', rarity: '' }, ''),
  }));
  expect(r.short1).toBeNull();
  expect(r.short2).toBeNull();
  expect(r.ok).toMatchObject({ no: 'E1-31', rarity: 'ER' });
  expect(r.strict).toEqual([true, true, false, false, false, false]);
  expect(r.confLow).toBe(60);
  expect(r.confNone).toBeNull();
  expect(r.lowName.name).toBe('');
  expect(r.highName.name).toBe('ほしぞらキャミソール');
  expect(r.wholeShort.no).toBe('');
});
