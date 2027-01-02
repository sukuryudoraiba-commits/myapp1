// みほん画像（Issue #46）：持っていないカードに、自分で保存した画像を付ける（端末の中だけ）。名前はすべて架空
const { test, expect } = require('./base');
const { openCardMore, watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

// テスト内で小さな画像を作る（縞もよう）
async function makeImg(page, color = '#3a6fd8') {
  const b64 = await page.evaluate((color) => {
    const cv = document.createElement('canvas');
    cv.width = 50; cv.height = 70;
    const x = cv.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 50, 70);
    x.fillStyle = color;
    for (let i = 0; i < 7; i++) x.fillRect(0, i * 10, 50, 5);
    return cv.toDataURL('image/png').split(',')[1];
  }, color);
  return { name: 'mine.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

// 番号ルール（QX-01〜QX-count）つきの弾を作る。持っていないカードが count 枚できる
async function newSet(page, name, count) {
  await page.goto('/');
  await page.getByRole('button', { name: /シーズンを追加/ }).first().click();
  await page.fill('input[name=name]', name);
  await page.fill('[data-rule=prefix]', 'QX');
  await page.selectOption('[data-rule=digits]', '2');
  await page.fill('[data-rule=from]', '1');
  await page.fill('[data-rule=to]', String(count));
  await page.click('#rule-add');
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

// 保存場所の中身（assets は種類と大きさだけ）
const dump = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const d = req.result;
    const t = d.transaction(['assets', 'owned'], 'readonly');
    const out = {};
    const a = t.objectStore('assets').getAll();
    a.onsuccess = () => { out.assets = a.result.map((x) => ({ id: x.id, kind: x.kind, type: x.blob.type })); };
    const o = t.objectStore('owned').getAll();
    o.onsuccess = () => { out.owned = o.result; };
    t.oncomplete = () => { d.close(); resolve(out); };
    t.onerror = () => reject(t.error);
  };
}));

const openPocket = async (page, no) => {
  await page.locator('.pocket', { hasText: no }).first().click();
};

// 「みほん画像をえらぶ」→（はじめてだけ注意）→ 画像を選ぶ → ととのえる確認で OK
async function pickSample(page, img, first = false) {
  await openCardMore(page);
  await page.click('[data-action=sample-pick]');
  if (first) {
    await expect(page.locator('#sample-note')).toHaveText('自分で保存した画像は、この端末の中だけで使われます。SNS などに出したり、他の人に渡したりしないでください。');
    await page.click('[data-action=sample-ok]');
  } else {
    await expect(page.locator('#sample-note')).toHaveCount(0);
  }
  await page.setInputFiles('#sample-input', img);
  await page.click('#fit-ok'); // 自動トリミング（Issue #45）
  await expect(page.locator('#toast')).toContainText('みほん画像を付けました');
}

test('持っていないカードにみほん画像を付けると、うすく「みほん」の印。枚数は変わらず、外す・選び直せる。注意は1回だけ', async ({ page }) => {
  const w = watch(page);
  await newSet(page, 'ほしぞら弾', 3);
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await expect(page.locator('.pocket.sample')).toHaveCount(0);

  await openPocket(page, 'QX-01');
  await openCardMore(page);
  await expect(page.locator('#sample-box')).toBeVisible();
  await expect(page.locator('[data-action=sample-pick]')).toContainText('みほん画像をえらぶ');
  await expect(page.locator('#sample-input')).not.toHaveAttribute('capture', /.*/); // 端末の写真から選ぶ（カメラではない）
  await expect(page.locator('[data-action=sample-clear]')).toHaveCount(0);
  await pickSample(page, await makeImg(page), true);

  // 保存：kind: 'sample' の別項目。所持データの photo は空、枚数は 0 のまま
  let d = await dump(page);
  expect(d.assets.map((a) => a.kind)).toEqual(['sample']);
  const o1 = d.owned.find((o) => o.sample);
  expect(o1).toMatchObject({ qty: 0, photo: null, sample: d.assets[0].id });
  await expect(page.locator('#sample-prev')).toHaveCSS('background-image', /blob:/);
  await page.click('#modal [data-action=close]');

  // 持っていないカード：うすい画像＋「みほん」の印。番号と名前は読める
  const pocket = page.locator('.pocket.empty.sample');
  await expect(pocket).toHaveCount(1);
  await expect(pocket.locator('.pbadge')).toHaveText('みほん');
  await expect(pocket.locator('.psamp')).toHaveCSS('background-image', /blob:/);
  expect(Number(await pocket.locator('.psamp').evaluate((e) => getComputedStyle(e).opacity))).toBeLessThan(0.6);
  await expect(pocket.locator('.pmiss')).toHaveText('未所持');
  await expect(page.locator('#binder-pct')).toHaveText('0%（0 / 3）');

  // 注意は1回だけ：2回目は出ない（再読み込みしても）。選び直すと古い画像は消える
  await page.reload();
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await openPocket(page, 'QX-01');
  await openCardMore(page);
  await expect(page.locator('[data-action=sample-clear]')).toBeVisible();
  const oldId = (await dump(page)).assets[0].id;
  await pickSample(page, await makeImg(page, '#d33'));
  d = await dump(page);
  expect(d.assets).toHaveLength(1);
  expect(d.assets[0].id).not.toBe(oldId);
  expect(d.owned.find((o) => o.sample).qty).toBe(0);

  // 外す：画像も消える
  await page.click('[data-action=sample-clear]');
  await expect(page.locator('#toast')).toContainText('みほん画像を外しました');
  await expect.poll(async () => (await dump(page)).assets.length).toBe(0);
  expect((await dump(page)).owned.every((o) => !o.sample)).toBe(true);
  await page.click('#modal [data-action=close]');
  await expect(page.locator('.pocket.sample')).toHaveCount(0);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]); // 外への通信は 0 件
});

test('持っているカード：自分の写真があれば写真が先、なければみほん画像をふつうに見せる。カードを消すと画像も消える', async ({ page }) => {
  const w = watch(page);
  await newSet(page, 'つきあかり弾', 2);
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await openPocket(page, 'QX-01');
  await pickSample(page, await makeImg(page), true);
  // 手に入れた（写真は入れない）
  await page.click('[data-action=detail-got]');
  await expect(page.locator('#sample-box')).toBeVisible();
  await page.click('#modal [data-action=close]');

  // みほん画像のみ：持っているカードとして、ふつうに（うすくせず）表示。「みほん」の印はない
  const own = page.locator('.pocket.own').first();
  await expect(own).toHaveCSS('background-image', /blob:/);
  await expect(page.locator('.pocket.sample, .pbadge')).toHaveCount(0);
  const urls = () => page.evaluate(() => {
    const c = state.cards.find((x) => x.no === 'QX-01');
    return { shown: photoUrl(c), sample: assetUrl(c.sample), photo: c.photo ? assetUrl(c.photo) : '' };
  });
  let u = await urls();
  expect(u.shown).toBe(u.sample);

  // 自分の写真を入れると、そちらが先。みほん画像は残る
  await openPocket(page, 'QX-01');
  // 名前のないカードなので、同じボタンで名前も読み取る（ここでは読めなかったことにする）
  await page.evaluate(() => { window.__ocrFake = { no: '', text: '' }; });
  await page.setInputFiles('#modal input[data-action=scan]', await makeImg(page, '#3a3'));
  await page.click('#fit-ok');
  await page.getByRole('button', { name: 'この内容で登録' }).click();
  await expect.poll(async () => (await urls()).photo).not.toBe('');
  u = await urls();
  expect(u.shown).toBe(u.photo);
  expect(u.sample).not.toBe(u.photo);
  const d = await dump(page);
  expect(d.assets.map((a) => a.kind).sort()).toEqual(['photo', 'sample']);
  expect(d.owned.find((o) => o.sample)).toMatchObject({ qty: 1 });

  // カードを消すと、写真もみほん画像も消える
  await openCardMore(page);
  await page.click('#modal [data-action=edit-card]');
  await page.click('[data-action=delete-card]');
  await expect.poll(async () => (await dump(page)).assets.length).toBe(0);

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('バックアップには入って復元でき、共有ファイルには入らない。不正な画像は読み込まない', async ({ page }) => {
  const w = watch(page);
  await newSet(page, 'ひかり弾', 2);
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await openPocket(page, 'QX-01');
  await pickSample(page, await makeImg(page), true);
  await page.click('#modal [data-action=close]');

  const r = await page.evaluate(async () => {
    const backup = await Store.exportData();
    const setId = state.sets[0].id;
    const share = JSON.stringify(await Store.exportShare(setId));
    const sample = backup.assets.find((a) => a.kind === 'sample');
    const good = Store.parseBackup(JSON.parse(JSON.stringify(backup)));
    const mutate = (fn) => { const b = JSON.parse(JSON.stringify(backup)); fn(b); return Store.parseBackup(b); };
    const svg = 'data:image/png;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"></svg>');
    const svgType = mutate((b) => { b.assets.find((a) => a.kind === 'sample').data = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'); });
    const fake = mutate((b) => { b.assets.find((a) => a.kind === 'sample').data = svg; }); // png と名乗る SVG（先頭バイトが合わない）
    const huge = mutate((b) => { b.assets.find((a) => a.kind === 'sample').data = 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(2100000); });
    const old = mutate((b) => { for (const o of b.owned) delete o.sample; b.assets = b.assets.filter((a) => a.kind !== 'sample'); }); // みほん画像ができる前の形
    return {
      sampleInBackup: !!sample && /^data:image\/(png|jpeg|webp|gif);base64,/.test(sample.data),
      share,
      goodKinds: good.assets.map((a) => a.kind),
      goodSample: good.owned.filter((o) => o.sample).length,
      bad: [svgType, fake, huge].map((p) => ({ assets: p.assets.length, samples: p.owned.filter((o) => o.sample).length, skipped: p.skippedAssets })),
      old: { owned: old.owned.length, samples: old.owned.filter((o) => o.sample).length },
    };
  });
  expect(r.sampleInBackup).toBe(true);
  expect(r.share).not.toContain('sample');
  expect(r.share).not.toContain('data:image');
  expect(r.share).not.toContain('blob');
  expect(r.goodKinds).toEqual(['sample']);
  expect(r.goodSample).toBe(1);
  for (const b of r.bad) expect(b).toEqual({ assets: 0, samples: 0, skipped: 1 });
  expect(r.old).toEqual({ owned: 2, samples: 0 });

  // 画面からも：バックアップを保存 → 全消し → 復元で、みほん画像がもどる
  await page.click('[data-tab=settings]');
  const dl = page.waitForEvent('download');
  await page.click('[data-action=export]');
  const file = await (await dl).path();
  await page.evaluate(() => Store.wipe());
  await page.reload();
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', file);
  await expect.poll(async () => (await dump(page)).assets.map((a) => a.kind)).toEqual(['sample']);
  await page.reload();
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await expect(page.locator('.pocket.empty.sample .pbadge')).toHaveText('みほん');

  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('写真の見た目でさがす：みほん画像があるカードは、写真がなくても「このカード？」の相手になる', async ({ page }) => {
  await newSet(page, 'にじ弾', 3);
  const r = await page.evaluate(async () => {
    const make = (shift) => new Promise((resolve) => {
      const cv = document.createElement('canvas');
      cv.width = 120; cv.height = 168;
      const x = cv.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 168);
      x.fillStyle = '#222';
      for (let i = 0; i < 8; i++) x.fillRect(shift ? i * 14 : 0, i * 20, shift ? 8 : 120 - i * 10, 9);
      cv.toBlob(resolve, 'image/png');
    });
    const a = await make(false), b = await make(true);
    const setId = state.sets[0].id;
    const c1 = state.cards.find((c) => c.no === 'QX-01');
    const c2 = state.cards.find((c) => c.no === 'QX-02');
    const before = (await similarCards(a, setId)).map((c) => c.no);
    await saveCard({ ...c1 }, null, { id: 'smA', blob: a }); // 持っていない・写真もない・みほん画像だけ
    await saveCard({ ...c2 }, null, { id: 'smB', blob: b });
    const after = (await similarCards(a, setId)).map((c) => c.no);
    return { before, after, qty: state.cards.filter((c) => c.qty > 0).length };
  });
  expect(r.before).toEqual([]);
  expect(r.after[0]).toBe('QX-01'); // 同じ絵のカードが、いちばん近い
  expect(r.qty).toBe(0);
});

test('360px・ダークモードでも、横スクロールが出ず、印と文字が読める', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await newSet(page, 'よぞら弾', 4);
  await page.locator('.shelf .binder:not(.add) .open').first().click();
  await openPocket(page, 'QX-02');
  await pickSample(page, await makeImg(page), true);
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('#modal .sheet').scrollWidth <= document.querySelector('#modal .sheet').clientWidth);
  expect(await noOverflow()).toBe(true);
  await page.click('#modal [data-action=close]');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const badge = page.locator('.pocket.sample .pbadge');
  await expect(badge).toBeVisible();
  const [fg, bg] = await badge.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
  expect(fg).not.toBe(bg);
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  expect(Math.abs(lum(fg) - lum(bg))).toBeGreaterThan(100); // 文字と背景の明るさが十分ちがう
  await expect(page.locator('.pocket.sample .pnm, .pocket.sample .pno').first()).toBeVisible();
});
