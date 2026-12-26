// アプリの中のカメラ画面・ぶれの確認・高解像度のすみの読み取り・まちがった番号を入れない（Issue #91）
// getUserMedia は、canvas の captureStream() で架空の擬似カード（番号 QX-012 など）を映す偽のカメラに置きかえる。
// 画像はすべて canvas で描いた架空のもの（P1・P5）。映像・写真は端末の外に出ない（外部通信 0 件）
const { test, expect } = require('./base');
const { watch } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(240_000);

// 偽のカメラ：縦長の映像（960×1280）。案内の枠の位置に、擬似カードを描く。window.__camBlur が true のときは、ぼかして描く
const FAKE_CAMERA = () => {
  window.__camCalls = [];
  window.__camTracks = [];
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    window.__camCalls.push(JSON.parse(JSON.stringify(constraints)));
    const cv = document.createElement('canvas');
    cv.width = 960; cv.height = 1280;
    const x = cv.getContext('2d');
    const draw = () => {
      x.filter = 'none';
      x.fillStyle = '#4a4f5a'; x.fillRect(0, 0, 960, 1280); // 机
      const h = 0.9 * 1280, w = h * 63 / 88, left = (960 - w) / 2, top = (1280 - h) / 2;
      x.save();
      x.translate(left, top); x.scale(w / 630, h / 880);
      if (window.__camBlur) x.filter = 'blur(7px)';
      x.fillStyle = '#fff'; x.fillRect(0, 0, 630, 880);
      x.fillStyle = '#000'; x.textBaseline = 'middle'; x.textAlign = 'center';
      x.font = 'bold 60px sans-serif'; x.fillText('ほしぞら', 315, 300);
      x.font = 'bold 26px sans-serif'; x.textAlign = 'left'; x.fillText('QX-012 SR', 14, 0.962 * 880);
      x.restore();
    };
    draw();
    const timer = setInterval(draw, 100);
    const stream = cv.captureStream(15);
    stream.getTracks().forEach((t) => {
      window.__camTracks.push(t);
      t.addEventListener('ended', () => clearInterval(timer));
      const stop = t.stop.bind(t);
      t.stop = () => { clearInterval(timer); stop(); };
    });
    return stream;
  };
};

const tracksEnded = (page) => page.evaluate(() => window.__camTracks.length > 0 && window.__camTracks.every((t) => t.readyState === 'ended'));

async function emptyShelf(page) {
  await page.goto('/');
  await page.click('[data-action=easy-new-shelf]');
  await page.fill('#modal input[name=name]', 'ほしぞらシーズン1');
  await page.click('#modal button.primary');
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('#easy-empty')).toBeVisible();
}

test.describe('カメラ画面', () => {
  test('1枚撮る：枠と案内が出る → 撮ると整える画面へ → カメラが止まる（360px・ダーク・外部通信 0 件）', async ({ page }) => {
    const w = watch(page);
    await page.addInitScript(FAKE_CAMERA);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await emptyShelf(page);
    await page.evaluate(() => { window.__bulkNoRead = true; });
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#camlayer')).toBeVisible();
    await expect(page.locator('#cam-frame')).toBeVisible();
    await expect(page.locator('#cam-guide')).toContainText('枠いっぱいにカードを入れてください');
    await expect(page.locator('#cam-guide')).toContainText('真上');
    await expect(page.locator('#cam-hint')).toContainText('スリーブ');
    await expect(page.locator('#cam-pick')).toHaveText('写真を選ぶ');
    // 外側のカメラ・高い解像度を求める
    const call = await page.evaluate(() => window.__camCalls[0]);
    expect(call.video.facingMode).toEqual({ ideal: 'environment' });
    expect(call.video.width.ideal).toBe(3840);
    // 枠はカードの形（63:88）
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    const fb = await page.locator('#cam-frame').boundingBox();
    expect(Math.abs(fb.width / fb.height - 63 / 88)).toBeLessThan(0.03);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const sb = await page.locator('#cam-shutter').boundingBox();
    expect(sb.y + sb.height).toBeLessThanOrEqual(740);
    expect(await tracksEnded(page)).toBe(false);
    await page.click('#cam-shutter');
    await expect(page.locator('#fitlayer')).toBeVisible();
    await expect(page.locator('#camlayer')).toHaveCount(0);
    expect(await tracksEnded(page)).toBe(true); // 撮ったら、カメラは止まる
    await expect(page.locator('#fit-main')).toBeVisible();
    await expect(page.locator('#fit-note')).toContainText(/まっすぐ|案内の枠|そのまま/);
    await expect(page.locator('#fit-blur')).toBeHidden(); // くっきり写っているので、注意は出ない
    await page.click('#fit-ok');
    await expect(page.locator('#modal h3')).toContainText('このカードを追加しますか？');
    expect(w.external).toEqual([]);
    expect(w.errors).toEqual([]);
  });

  test('閉じる・Esc でもカメラが止まる。「写真を選ぶ」は写真から選ぶ入口（capture なし）を開く', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await emptyShelf(page);
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#camlayer')).toBeVisible();
    await page.click('#cam-close');
    await expect(page.locator('#camlayer')).toHaveCount(0);
    expect(await tracksEnded(page)).toBe(true);
    await expect(page.locator('#fitlayer')).toHaveCount(0);

    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#camlayer')).toHaveCount(0);
    expect(await tracksEnded(page)).toBe(true);

    // 写真を選ぶ：カメラが止まり、ファイルを選ぶ画面（capture を外した状態）が開く
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#cam-pick')]);
    expect(chooser).toBeTruthy();
    expect(await tracksEnded(page)).toBe(true);
    await expect(page.locator('#camlayer')).toHaveCount(0);
    await expect(page.locator('#easy-empty .easycam input')).toHaveAttribute('capture', 'environment'); // 元にもどっている
  });

  test('対応していない・許可されないときは、今の file input（カメラアプリ）にもどる', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); });
    await emptyShelf(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#easy-empty .easycam')]);
    expect(chooser).toBeTruthy();
    await expect(page.locator('#camlayer')).toHaveCount(0);
  });

  test('カメラの許可がされないときも、file input にもどる（壊れない）', async ({ page }) => {
    const w = watch(page);
    await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); });
    await emptyShelf(page);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#easy-empty .easycam')]);
    expect(chooser).toBeTruthy();
    await expect(page.locator('#camlayer')).toHaveCount(0);
    expect(w.errors).toEqual([]);
  });

  test('ライト：対応していれば、オン／オフのボタンが出る。対応していなければ出ない', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await page.addInitScript(() => {
      const gum = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = async (c) => {
        const s = await gum(c);
        if (window.__torch) {
          const t = s.getVideoTracks()[0];
          t.getCapabilities = () => ({ torch: true });
          t.applyConstraints = async (k) => { window.__torchSet = k.advanced[0].torch; };
        }
        return s;
      };
    });
    await emptyShelf(page);
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await expect(page.locator('#cam-torch')).toBeHidden();
    await page.click('#cam-close');
    await page.evaluate(() => { window.__torch = true; });
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-torch')).toBeVisible();
    await page.click('#cam-torch');
    await expect(page.locator('#cam-torch')).toHaveText('ライト：オン');
    expect(await page.evaluate(() => window.__torchSet)).toBe(true);
    await page.click('#cam-torch');
    await expect(page.locator('#cam-torch')).toHaveText('ライト：オフ');
    await page.click('#cam-close');
    expect(await tracksEnded(page)).toBe(true);
  });
});

test.describe('ぶれの確認', () => {
  test('ぶれた写真：注意が出て、「撮りなおす」でカメラにもどる・「このまま使う」で注意が消える', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await emptyShelf(page);
    await page.evaluate(() => { window.__camBlur = true; });
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#fit-blur')).toBeVisible();
    await expect(page.locator('#fit-blur')).toContainText('ぶれているかもしれません。もう一度撮りますか？');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.click('#fit-keep');
    await expect(page.locator('#fit-blur')).toBeHidden();
    await page.click('#fit-cancel');
    // もう一度：撮りなおす
    await page.click('#easy-empty .easycam');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#fit-blur')).toBeVisible();
    await page.evaluate(() => { window.__camBlur = false; });
    await page.click('#fit-retake');
    await expect(page.locator('#fitlayer')).toHaveCount(0);
    await expect(page.locator('#camlayer')).toBeVisible();
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#fit-main')).toBeVisible();
    await expect(page.locator('#fit-blur')).toBeHidden();
  });

  test('続けて撮る：ぶれた写真は、小さなカードに注意が出る', async ({ page }) => {
    await page.addInitScript(FAKE_CAMERA);
    await emptyShelf(page);
    await page.evaluate(() => { window.__bulkNoRead = true; window.__camBlur = true; });
    await page.click('#empty-shoot');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#shoot-card')).toContainText('ぶれているかもしれません');
    expect(await tracksEnded(page)).toBe(true);
    await page.evaluate(() => { window.__camBlur = false; });
    await page.click('#shoot-next');
    await expect(page.locator('#cam-shutter')).toBeEnabled();
    await page.click('#cam-shutter');
    await expect(page.locator('#shoot-count')).toHaveText('2枚撮りました');
    await expect(page.locator('#shoot-card')).not.toContainText('ぶれ');
  });
});

test.describe('高解像度のすみ・まちがった番号', () => {
  // 長い辺 4200px の写真に、小さな番号のカード（縮めた画像では読めない大きさ）。架空のカード
  const bigPhoto = (page) => page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 3200; cv.height = 4300;
    const x = cv.getContext('2d');
    x.fillStyle = '#6b7080'; x.fillRect(0, 0, 3200, 4300);
    const cw = 2760, ch = Math.round(cw * 88 / 63), cx = 220, cy = 190;
    x.fillStyle = '#fff'; x.fillRect(cx, cy, cw, ch);
    x.fillStyle = '#000'; x.font = 'bold 300px sans-serif'; x.textAlign = 'center'; x.fillText('ほしぞら', cx + cw / 2, cy + ch * 0.4);
    x.textAlign = 'left'; x.textBaseline = 'middle'; x.font = 'bold 24px sans-serif';
    x.fillText('E1-31 SR', cx + 70, cy + ch * 0.965);
    return cv.toDataURL('image/jpeg', 0.95).split(',')[1];
  }).then((b) => ({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b, 'base64') }));

  // かんたんモード：棚に1枚撮る（ファイルで渡す）→ 整える → 読み取り。読み終わるまで待って、番号の欄を返す
  async function readNo(page, file) {
    await emptyShelf(page);
    await page.locator('#easy-empty .easycam input').setInputFiles(file);
    await page.click('#fit-ok');
    await expect(page.locator('#easy-read')).not.toHaveAttribute('data-state', 'reading', { timeout: 200_000 });
    return page.locator('#modal input[name=no]');
  }

  test('縮めた画像では読めない小さな番号が、元の解像度からの切り出しで読める', async ({ page }) => {
    await expect(await readNo(page, await bigPhoto(page))).toHaveValue('E1-31');
  });

  test('高解像度の切り出しを使わないと（縮めた画像だけだと）、同じ写真は読めない', async ({ page }) => {
    await page.addInitScript(() => { window.__noHires = true; });
    await expect(await readNo(page, await bigPhoto(page))).not.toHaveValue('E1-31');
  });

  test('番号の選び方：1回だけ読めた「ふつうの形」は採らない。2回同じ・レアリティつき・形に合わせて直せたものは入る', async ({ page }) => {
    await page.goto('/');
    const r = await page.evaluate(() => {
      const shapes = CardOcr.learnShapes(['E1-01', 'E1-02', 'E1-03']);
      return {
        once: CardOcr.pickNo(['LN-44'], []),
        onceShapes: CardOcr.pickNo(['LN-44'], shapes),
        twice: CardOcr.pickNo(['LN-44', 'xx LN-44'], []),
        twiceNo: CardOcr.pickNo(['LN-44', 'LN-44'], []).no,
        sameReadTwice: CardOcr.pickNo(['LN-44 ab LN-44'], []), // 1つの読みの中で2回見えても、1回の読み
        rarity: CardOcr.pickNo(['LN-44 SR'], []),
        fixed: CardOcr.pickNo(['E1-3l'], shapes),
        other: CardOcr.pickNo(['LN-44', 'E1-31 R'], []),
        mixedReads: CardOcr.pickNo(['LN-44', 'AB-12', 'LN-44'], []),
      };
    });
    expect(r.once).toBeNull();
    expect(r.onceShapes).toBeNull();
    expect(r.twice.no).toBe('LN-44');
    expect(r.twice.count).toBe(2);
    expect(r.twiceNo).toBe('LN-44');
    expect(r.sameReadTwice).toBeNull();
    expect(r.rarity).toMatchObject({ no: 'LN-44', rarity: 'SR' });
    expect(r.fixed.no).toBe('E1-31');
    expect(r.other.no).toBe('E1-31');
    expect(r.mixedReads.no).toBe('LN-44');
  });
});
