// 写真から番号と名前を読み取る（Issue #37）。名前・記号はすべて架空。読み取りは端末の中だけ（外部通信 0 件）
const { test, expect } = require('@playwright/test');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// テスト内で、番号と名前を描いた写真を作る（texts が空なら白紙）
async function makeCardPhoto(page, texts = ['QX-012', 'ためしカード']) {
  const b64 = await page.evaluate((texts) => {
    const cv = document.createElement('canvas');
    cv.width = 1200; cv.height = 800;
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 1200, 800);
    x.fillStyle = '#000'; x.textBaseline = 'middle';
    texts.forEach((t, i) => { x.font = 'bold 150px sans-serif'; x.fillText(t, 100, 250 + i * 260); });
    return cv.toDataURL('image/png').split(',')[1];
  }, texts);
  return { name: 'card.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function newSetWithRule(page, name = 'ほしぞら弾') {
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('[data-rule=prefix]', 'QX');
  await page.selectOption('[data-rule=digits]', '3');
  await page.fill('[data-rule=from]', '1');
  await page.fill('[data-rule=to]', '20');
  await page.click('#rule-add');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

const dumpCards = (page) => page.evaluate(() => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction('cards').objectStore('cards').getAll();
    const o = req.result.transaction('owned').objectStore('owned').getAll();
    r.onsuccess = () => o.onsuccess = () => { resolve({ cards: r.result, owned: o.result }); req.result.close(); };
  };
}));

const confirmTitle = (page) => page.locator('#modal h3', { hasText: 'この内容でいいですか？' });

test.describe('写真から読み取る', () => {
  test.setTimeout(180_000);

  test('写真から番号と名前が入り、確認して登録すると写真つきの持っているカードになる。読み取り中も外部通信は0件', async ({ page }) => {
    const w = watch(page);
    const asked = [];
    page.on('request', (r) => asked.push(r.url()));
    await page.goto('/');
    await newSetWithRule(page);
    expect(asked.some((u) => u.includes('vendor/tesseract'))).toBe(false); // 使うまで読み込まない

    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeCardPhoto(page));
    await page.click('#fit-orig'); // この写真は文字だけの紙（カードではない）なので、切り抜かず「もとの写真のまま」（Issue #45）
    await expect(page.locator('#modal h3')).toHaveText('写真から読み取る');
    await expect(page.locator('#scan-msg')).toContainText(/読み取り/);
    await expect(page.locator('[data-action=scan-cancel]')).toBeVisible();

    await expect(confirmTitle(page)).toBeVisible({ timeout: 150_000 });
    await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012');
    await expect(page.locator('#modal input[name=name]')).toHaveValue('ためしカード');
    await expect(page.locator('[data-src=no]')).toHaveText('（読み取り）');
    await expect(page.locator('[data-src=name]')).toHaveText('（読み取り）');
    await expect(page.locator('#scan-fail')).toHaveCount(0);

    await page.getByRole('button', { name: 'この内容で登録' }).click();
    await expect(page.locator('#modal')).toBeHidden();
    const d = await dumpCards(page);
    const c = d.cards.find((x) => x.no === 'QX-012');
    expect(c.name).toBe('ためしカード');
    const own = d.owned.find((x) => x.id === c.id || x.cardId === c.id);
    expect(own.qty).toBe(1);
    expect(own.photo).toBeTruthy();

    expect(asked.some((u) => u.includes('vendor/tesseract/worker.min.js'))).toBe(true);
    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });

  test('番号が自分の一覧にあれば、一覧の名前・レアリティを使う', async ({ page }) => {
    const w = watch(page);
    await page.goto('/');
    await newSetWithRule(page);
    await page.evaluate(async () => {
      const set = state.sets[0];
      // 番号ルールでできた空きポケット（QX-012）に、一覧の名前とレアリティを入れておく
      const pocket = state.cards.find((c) => c.setId === set.id && c.no === 'QX-012');
      await Store.saveCard({ ...pocket, name: 'ほしぞらドレス', rarity: 'SR', updatedAt: 1 });
      window.__pocketId = pocket.id;
    });
    const pocketId = await page.evaluate(() => window.__pocketId);
    await page.reload();

    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeCardPhoto(page));
    await page.click('#fit-orig');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 150_000 });
    await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-012');
    await expect(page.locator('#modal input[name=name]')).toHaveValue('ほしぞらドレス');
    await expect(page.locator('#modal input[name=rarity]')).toHaveValue('SR');
    await expect(page.locator('[data-src=name]')).toHaveText('（一覧から）');
    await expect(page.locator('[data-src=rarity]')).toHaveText('（一覧から）');

    await page.getByRole('button', { name: 'この内容で登録' }).click();
    const d = await dumpCards(page);
    expect(d.cards.filter((x) => x.no === 'QX-012')).toHaveLength(1); // 二重に作らない
    const own = d.owned.find((x) => x.id === pocketId || x.cardId === pocketId);
    expect(own.qty).toBe(1);
    expect(own.photo).toBeTruthy();
    expect(w.external).toEqual([]);
  });
});

test('読みまちがいの直しと、番号・名前の候補の選び方（読み取り後の処理だけ）', async ({ page }) => {
  await page.goto('/');
  const r = await page.evaluate(() => {
    const rules = [{ prefix: 'QX', sep: '-', digits: 3, from: 1, to: 20 }];
    return {
      o: CardOcr.fixNo('QX-O12'),
      i: CardOcr.fixNo('QX-I2l'),
      full: CardOcr.fixNo('ＱＸ－０１２'),
      word: CardOcr.fixNo('Hello'),
      rule: CardOcr.findNoCandidates('ためしカード\nQX-O12\nXY-5', rules, Store.ruleNo),
      inRangeFirst: CardOcr.findNoCandidates('QX-099 QX-012', rules, Store.ruleNo),
      generic: CardOcr.findNoCandidates('AB 034 カード', [], Store.ruleNo),
      digits: CardOcr.findNoCandidates('カード 057', [], Store.ruleNo),
      name: CardOcr.findNameCandidate('QX-012\nほし ぞ ら ドレ ス\nカード'),
      long: CardOcr.findNameCandidate('あ'.repeat(41) + '\nみじかい'),
      none: CardOcr.findNameCandidate('QX-012\nabc'),
    };
  });
  expect(r.o).toBe('QX-012');
  expect(r.i).toBe('QX-121');
  expect(r.full).toBe('QX-012');
  expect(r.word).toBe('Hello');
  expect(r.rule[0]).toBe('QX-012');
  expect(r.inRangeFirst[0]).toBe('QX-012'); // 範囲に入るものを先に
  expect(r.generic[0]).toBe('AB034');
  expect(r.digits[0]).toBe('057');
  expect(r.name).toBe('ほしぞらドレス');
  expect(r.long).toBe('みじかい');
  expect(r.none).toBe('');
});

test('アプリを開いただけでは vendor/tesseract を読み込まない（登録画面を開いても）', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  await page.goto('/');
  await page.click('#fab');
  await expect(page.locator('#scan-btn')).toContainText('写真から読み取る');
  await page.waitForTimeout(500);
  expect(asked.filter((u) => u.includes('vendor/tesseract'))).toEqual([]);
  expect(await page.evaluate(() => typeof window.Tesseract)).toBe('undefined');
});

test.describe('読み取れないとき・やめるとき（360px・ダークモード）', () => {
  test.use({ viewport: { width: 360, height: 740 }, colorScheme: 'dark' });
  test.setTimeout(180_000);

  test('読み取れなかったら案内を出し、手で入力して登録できる。横スクロールなし', async ({ page }) => {
    const w = watch(page);
    await page.goto('/');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeCardPhoto(page, []));
    await page.click('#fit-orig');
    await expect(confirmTitle(page)).toBeVisible({ timeout: 150_000 });
    await expect(page.locator('#scan-fail')).toHaveText('うまく読み取れませんでした。番号が写るように、明るい場所でまっすぐ撮ってみてください');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.fill('#modal input[name=no]', '007');
    await page.fill('#modal input[name=name]', 'てにゅうりょく');
    await page.getByRole('button', { name: 'この内容で登録' }).click();
    const d = await dumpCards(page);
    expect(d.cards.some((x) => x.no === '007' && x.name === 'てにゅうりょく')).toBe(true);
    expect(w.external).toEqual([]);
  });

  test('読み取り中は「キャンセル」で止められ、確認画面は出ない。0枚のカードの詳細にも入口がある', async ({ page }) => {
    await page.goto('/');
    await page.click('#fab');
    await page.locator('#scan-btn input').setInputFiles(await makeCardPhoto(page));
    await page.click('#fit-orig');
    await expect(page.locator('#scan-msg')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.click('[data-action=scan-cancel]');
    await expect(page.locator('#modal')).toBeHidden();
    await page.waitForTimeout(1500);
    await expect(page.locator('#modal')).toBeHidden();

    await page.evaluate(async () => {
      await Store.saveCard({ id: 'z1', setId: '', no: '001', name: 'からのカード', rarity: '', brand: '', category: '', qty: 0, wish: false, memo: '', photo: null, createdAt: 1, updatedAt: 1 });
    });
    await page.reload();
    await page.evaluate(() => cardDetail('z1'));
    await expect(page.locator('#scan-btn')).toContainText('写真から読み取る');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});
