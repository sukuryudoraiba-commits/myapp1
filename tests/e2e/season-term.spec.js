// 呼び方（シーズン等）の選択と、バインダーの中での「＋ カードを追加」（Issue #36）。名前・記号はすべて架空
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
});

async function makePng(page) {
  const b64 = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 40; cv.height = 20;
    const x = cv.getContext('2d');
    x.fillStyle = '#d33'; x.fillRect(0, 0, 40, 20);
    return cv.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

// 番号ルール（QX-01〜QX-count）つきのまとまりを作る（なければルールなし）
async function newSet(page, name, count) {
  await expect(page.locator('.shelf')).toBeVisible(); // 起動直後は下の「＋」しかないので、棚が出るのを待つ
  await page.getByRole('button', { name: /を追加/ }).first().click();
  await page.fill('input[name=name]', name);
  if (count) {
    await page.fill('[data-rule=prefix]', 'QX');
    await page.selectOption('[data-rule=digits]', '2');
    await page.fill('[data-rule=from]', '1');
    await page.fill('[data-rule=to]', String(count));
    await page.click('#rule-add');
  }
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
}

const openBinder = (page, name) => page.getByRole('button', { name: `バインダー「${name}」を開く` }).click();

// 開いているバインダーで「＋ カードを追加」を押す
async function addInBinder(page) {
  await page.locator('#fab').click(); // カードの追加は、下の「＋」だけ
  await expect(page.locator('#modal h3')).toHaveText('カードを追加');
}
const saveForm = async (page) => {
  await page.locator('#modal button.primary').click();
  await expect(page.locator('#modal')).toBeHidden();
};

const dump = (page, store) => page.evaluate((s) => new Promise((resolve) => {
  const req = indexedDB.open('card-closet');
  req.onsuccess = () => {
    const r = req.result.transaction(s).objectStore(s).getAll();
    r.onsuccess = () => { resolve(r.result); req.result.close(); };
  };
}), store);

async function chooseTerm(page, label) {
  await page.click('[data-tab=settings]');
  await page.getByLabel(label, { exact: true }).check();
  // 保存が終わって画面が描きなおされるのを待つ（描きなおす前にファイルを選ぶと、古い入力欄に入って消える）
  await expect(page.locator('.filebtn', { hasText: `${label}の共有ファイルを読み込む` })).toBeVisible();
}

test('呼び方：はじめは「シーズン」。選ぶと画面の言葉が変わり、再読み込み後も残る', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('シーズンを追加');
  await expect(page.locator('#first-guide')).toContainText('① シーズンを作る');

  await page.click('[data-tab=settings]');
  await expect(page.getByRole('heading', { name: 'カードのまとまりの呼び方' })).toBeVisible();
  await expect(page.locator('input[name=term-kind]')).toHaveCount(5); // シーズン・弾・シリーズ・パック・自由に入力
  await expect(page.getByLabel('シーズン', { exact: true })).toBeChecked();

  for (const word of ['弾', 'シリーズ', 'パック']) {
    await page.getByLabel(word, { exact: true }).check();
    await page.click('[data-tab=home]');
    await expect(page.locator('.shelf .binder.add .nm')).toHaveText(`${word}を追加`);
    await page.locator('.shelf .binder.add').click();
    await expect(page.locator('#modal h3')).toHaveText(`${word}を追加`);
    await expect(page.locator('#modal')).toContainText(`${word}の名前`);
    await page.click('#modal [data-action=close]');
    await page.click('[data-tab=settings]');
  }

  await page.reload();
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('パックを追加');
  await page.click('[data-tab=collection]');
  await expect(page.locator('#coll-summary')).toContainText('コンプリートしたパック');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('呼び方：自由入力は6字まで。<b> も文字のまま出て、HTML にならない', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await page.click('[data-tab=settings]');
  await page.locator('input[name=term-kind][value=custom]').check(); // 言葉がまだないので保存されない
  await page.fill('[data-term-custom]', '<b>あいうえお');
  await page.locator('[data-term-custom]').blur();
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('<b>あいうを追加'); // 6字まで
  await expect(page.locator('.shelf .binder.add .nm b')).toHaveCount(0);
  await page.locator('.shelf .binder.add').click();
  await expect(page.locator('#modal h3')).toHaveText('<b>あいうを追加');
  await expect(page.locator('#modal b')).toHaveCount(0);
  await page.click('#modal [data-action=close]');

  await page.reload();
  await page.click('[data-tab=settings]');
  await expect(page.locator('[data-term-custom]')).toHaveValue('<b>あいう');
  await expect(page.locator('input[name=term-kind][value=custom]')).toBeChecked();
  await expect(page.locator('#term-box b')).toHaveCount(0);
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('呼び方はバックアップに入って復元でき、共有ファイルには入らない', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ほしぞら', 3);
  await chooseTerm(page, 'シリーズ');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export]')]);
  const backup = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  expect(backup.term).toEqual({ kind: 'series', custom: '' });

  // 共有ファイル：呼び方は入らない
  await page.click('[data-tab=home]');
  await openBinder(page, 'ほしぞら');
  await page.getByRole('button', { name: 'バインダーを編集' }).click();
  await page.getByRole('button', { name: 'シリーズの枚数・番号を編集' }).click();
  const [sdl] = await Promise.all([page.waitForEvent('download'), page.click('[data-action=export-share]')]);
  expect(require('fs').readFileSync(await sdl.path(), 'utf8')).not.toContain('term');
  await page.click('#modal [data-action=close]');

  // 別の呼び方にしてから復元すると、バックアップの呼び方にもどる
  await chooseTerm(page, 'パック');
  await page.setInputFiles('input[data-action=import]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.locator('#toast')).toContainText('復元しました'); // 復元が終わるのを待つ
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('シリーズを追加');

  // 呼び方のないバックアップ（古い形式）は、はじめの値「シーズン」
  delete backup.term;
  await page.click('[data-tab=settings]');
  await page.setInputFiles('input[data-action=import]', { name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.locator('#toast')).toContainText('復元しました');
  await page.click('[data-tab=home]');
  await expect(page.locator('.shelf .binder.add .nm')).toHaveText('シーズンを追加');
});

test('＋ カードを追加：番号ルールがあると、まだ持っていない一番小さい番号が入り、いっぱいなら続きの番号', async ({ page }) => {
  const w = watch(page);
  await page.goto('/');
  await newSet(page, 'ほしぞら', 2);
  await openBinder(page, 'ほしぞら');
  const png = await makePng(page);
  await page.evaluate(() => { window.__ocrFake = { no: '', text: '' }; }); // 番号が読めなくても、次の番号で登録できる

  for (const no of ['QX-01', 'QX-02', 'QX-03']) {
    await addInBinder(page);
    await expect(page.locator('#modal input[name=no]')).toHaveValue(no);
    await page.locator('#scan-btn input').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
    await page.click('#fit-ok'); // 写真をととのえる確認画面（Issue #45）
    await expect(page.locator('#modal input[name=no]')).toHaveAttribute('placeholder', `空のままなら ${no}`);
    await page.getByRole('button', { name: 'この内容で登録' }).click();
    await expect(page.locator('#modal')).toBeHidden();
  }
  const cards = await dump(page, 'cards');
  expect(cards.filter((c) => c.catalogId).map((c) => c.no).sort()).toEqual(['QX-01', 'QX-02', 'QX-03']); // 二重に作られない
  const owned = await dump(page, 'owned');
  expect(owned.filter((o) => o.qty === 1 && o.photo).length).toBe(3);
  await expect(page.locator('#binder-pct')).toContainText('3 / 3');
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
});

test('＋ カードを追加：下の「＋」ボタンも同じ動きで、写真なしでも保存できる', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ほしぞら', 3);
  await openBinder(page, 'ほしぞら');
  await expect(page.locator('#fab')).toBeVisible();
  await page.click('#fab');
  await expect(page.locator('#modal h3')).toHaveText('カードを追加');
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-01');
  await expect(page.locator('#modal #scan-btn')).toContainText('撮って登録');
  await saveForm(page);
  // 一覧のタブでは、これまでどおり「カードを登録」
  await page.click('[data-tab=cards]');
  await page.click('#fab');
  await expect(page.locator('#modal h3')).toHaveText('カードを登録');
});

test('＋ カードを追加：番号ルールがないと、今ある番号の最大＋1（頭の文字と桁数を合わせる）。何もなければ 001', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ルールなし');
  await openBinder(page, 'ルールなし');
  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('001');
  await page.fill('input[name=no]', 'AB-009');
  await saveForm(page);
  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('AB-010');
  await page.fill('input[name=no]', 'AB-0041');
  await saveForm(page);
  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('AB-0042');
});

test('用意済みの名前つきカードは、名前・レアリティが自動で入って「持っている」になり、二重に作られない。名前がなくても保存できる', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ほしぞら', 3);
  // リストの取り込みで QX-01 に名前を入れておく
  await page.click('[data-action=open-import]');
  await page.locator('#modal [data-import=target]').selectOption({ label: 'ほしぞら' });
  await page.locator('#modal [data-import=text]').fill('QX-01, ためしカード, R');
  await page.click('#import-go');
  await expect(page.locator('#modal')).toBeHidden();
  const before = (await dump(page, 'cards')).length;

  await openBinder(page, 'ほしぞら');
  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-01');
  await expect(page.locator('#modal input[name=name]')).toHaveValue('ためしカード');
  await expect(page.locator('#modal input[name=rarity]')).toHaveValue('R');
  await expect(page.locator('#modal input[name=qty]')).toHaveValue('1');
  await expect(page.locator('#name-hint')).toHaveText('');
  await saveForm(page);
  expect((await dump(page, 'cards')).length).toBe(before); // 新しく作っていない
  expect((await dump(page, 'owned')).find((o) => o.qty === 1)).toBeTruthy();

  // 次は名前のない QX-02：名前は空で「あとで入れられます」。このまま保存できる
  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-02');
  await expect(page.locator('#modal input[name=name]')).toHaveValue('');
  await expect(page.locator('#name-hint')).toHaveText('名前はあとで入れられます');
  await page.fill('input[name=name]', 'あとの名前');
  await expect(page.locator('#name-hint')).toHaveText('');
  await page.fill('input[name=name]', '');
  await expect(page.locator('#name-hint')).toHaveText('名前はあとで入れられます');
  await saveForm(page);
  expect((await dump(page, 'cards')).length).toBe(before);
  await expect(page.locator('#binder-pct')).toContainText('2 / 3');
});

test('番号を変えて、ほかのカードとかぶるときは知らせる（保存はできる）', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ほしぞら', 3);
  await openBinder(page, 'ほしぞら');
  await addInBinder(page);
  await page.fill('input[name=name]', 'いちばん');
  await expect(page.locator('#no-dup')).toBeHidden();
  await saveForm(page);

  await addInBinder(page);
  await expect(page.locator('#modal input[name=no]')).toHaveValue('QX-02');
  await expect(page.locator('#no-dup')).toBeHidden();
  await page.fill('input[name=no]', 'QX-01');
  await expect(page.locator('#no-dup')).toBeVisible();
  await expect(page.locator('#no-dup')).toContainText('「いちばん」');
  await page.fill('input[name=no]', 'QX-03'); // 空きポケットの番号も「使われている」
  await expect(page.locator('#no-dup')).toContainText('すでに');
  await page.fill('input[name=no]', 'QX-09');
  await expect(page.locator('#no-dup')).toBeHidden();
  await saveForm(page); // かぶっていても、そうでなくても保存はできる
});

test('バインダーを開いた画面から「✏️ 〇〇を編集」でき、ホームに一覧は出ない。一覧は設定にある', async ({ page }) => {
  await page.goto('/');
  await newSet(page, 'ほしぞら', 2);
  await expect(page.getByRole('heading', { name: 'シーズンの一覧' })).toHaveCount(0);
  await expect(page.locator('.setline')).toHaveCount(0);

  await openBinder(page, 'ほしぞら');
  await expect(page.locator('.binderview [data-action^=edit-]')).toHaveCount(1); // 編集の入口は1つ
  await page.getByRole('button', { name: 'バインダーを編集' }).click();
  await page.getByRole('button', { name: 'シーズンの枚数・番号を編集' }).click();
  await expect(page.locator('#modal h3')).toHaveText('シーズンを編集');
  await expect(page.locator('#modal [data-rule=prefix]')).toBeVisible();
  await expect(page.locator('#modal [data-action=export-share]')).toBeVisible();
  await page.click('#modal [data-action=close]');

  await page.click('[data-tab=settings]');
  await expect(page.getByRole('heading', { name: 'シーズンの一覧' })).toBeVisible();
  await page.locator('#set-list .linkbtn').click();
  await expect(page.locator('#modal h3')).toHaveText('シーズンを編集');
});

async function twoSeasons(page) {
  await page.goto('/');
  await newSet(page, 'あさひ', 2);
  await newSet(page, 'ゆうひ', 2);
  // 持っているカードを1枚ずつ（あさひ）
  await openBinder(page, 'あさひ');
  await addInBinder(page);
  await page.fill('input[name=name]', 'あさカード');
  await saveForm(page);
  await page.click('[data-action=close-folder]');
}

async function deleteBinder(page, name, choice) {
  await openBinder(page, name);
  await page.click('[data-action=edit-folder]');
  await page.click('#modal [data-action=delete-folder]');
  await expect(page.locator('#delete-choice')).toBeVisible();
  await page.click(`#modal [data-action=${choice}]`);
  await expect(page.locator('#modal')).toBeHidden();
}

test('バインダーを消す：「シーズンも消す」を選ぶと、中のカード・枚数・写真も消え、再読み込みでも作り直されない', async ({ page }) => {
  await twoSeasons(page);
  await openBinder(page, 'あさひ');
  await page.click('[data-action=edit-folder]');
  await page.click('#modal [data-action=delete-folder]');
  await expect(page.locator('#delete-choice')).toContainText('このバインダーのシーズンも消す（中のカード・持っている枚数・写真も消えます）');
  await expect(page.locator('#delete-choice')).toContainText('バインダーだけ消す');
  await page.click('#modal [data-action=delete-folder-all]');
  await expect(page.locator('#modal')).toBeHidden();

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ゆうひ']);
  await page.click('[data-tab=settings]');
  await expect(page.locator('#set-list .name')).toHaveText(['ゆうひ ›']);
  expect((await dump(page, 'catalogs')).map((c) => c.name)).toEqual(['ゆうひ']);
  expect((await dump(page, 'cards')).every((c) => c.name !== 'あさカード')).toBe(true);
  expect((await dump(page, 'owned')).length).toBe(2); // ゆうひの2枚分だけ（あさひの枚数は消えた）
});

test('バインダーを消す：「バインダーだけ消す」を選ぶと、シーズンとカードは残り、再読み込みでもバインダーは作り直されない', async ({ page }) => {
  await twoSeasons(page);
  await deleteBinder(page, 'あさひ', 'delete-folder-only');
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ゆうひ']);

  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ゆうひ']);
  await page.click('[data-tab=settings]');
  await expect(page.locator('#set-list .name')).toHaveText(['あさひ ›', 'ゆうひ ›']);
  const sets = await dump(page, 'catalogs');
  expect(sets.find((c) => c.name === 'あさひ').noBinder).toBe(true);
  expect(sets.find((c) => c.name === 'ゆうひ').noBinder).toBeUndefined();
  expect((await dump(page, 'cards')).some((c) => c.name === 'あさカード')).toBe(true);
  expect((await dump(page, 'owned')).some((o) => o.qty === 1)).toBe(true);

  // 設定の一覧から、バインダーのないシーズンを編集できる
  await page.locator('#set-list .linkbtn').first().click();
  await expect(page.locator('#modal h3')).toHaveText('シーズンを編集');
});

test('バインダーを消す：他のバインダーにも入っているシーズンは、「シーズンも消す」でも消えない', async ({ page }) => {
  await twoSeasons(page);
  // あさひのバインダーに、ゆうひも入れる
  await openBinder(page, 'あさひ');
  await page.click('[data-action=edit-folder]');
  await page.locator('#folder-more summary').click();
  await page.getByLabel('ゆうひ').check();
  await page.locator('#modal button.primary').click();
  await page.click('[data-action=close-folder]');

  await deleteBinder(page, 'あさひ', 'delete-folder-all');
  await page.reload();
  await expect(page.locator('.shelf .binder:not(.add) .nm')).toHaveText(['ゆうひ']);
  expect((await dump(page, 'catalogs')).map((c) => c.name)).toEqual(['ゆうひ']);
});

test('360px 幅・ダークモード：設定の呼び方・バインダー・登録画面で横スクロールが出ず、文字が読める', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const w = watch(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('/');
  await newSet(page, 'ながい名前のためしのシーズンです', 3);
  const noScroll = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.click('[data-tab=settings]');
  await page.fill('[data-term-custom]', 'ながいことばです');
  await page.locator('[data-term-custom]').blur();
  await noScroll();
  await expect(page.locator('#term-box')).toBeVisible();
  await page.click('[data-tab=home]');
  await openBinder(page, 'ながい名前のためしのシーズンです');
  await noScroll();
  await expect(page.locator('#view [data-action=add-in-binder]')).toHaveCount(0); // 同じ働きのボタンを2つ出さない
  await expect(page.locator('#fab')).toBeVisible();
  await page.click('#fab');
  await expect(page.locator('#modal h3')).toHaveText('カードを追加');
  const sheet = await page.locator('#modal .sheet').evaluate((e) => { const c = getComputedStyle(e); return [c.color, c.backgroundColor]; });
  expect(sheet[0]).not.toBe(sheet[1]);
  expect(await page.evaluate(() => document.querySelector('#modal .sheet').scrollWidth <= document.querySelector('#modal .sheet').clientWidth)).toBe(true);
  await page.click('#modal [data-action=close]');
  await page.click('[data-action=close-folder]');
  await noScroll();
  expect(w.errors).toEqual([]);
  expect(w.external).toEqual([]);
  await ctx.close();
});
