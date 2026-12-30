// 写真の見た目の近さ（js/similar.js、Issue #48）の関数だけのテスト。画面は使わない
const { test, expect } = require('@playwright/test');
const Similar = require('../../js/similar.js');

const N = 64;
// 疑似乱数（毎回同じ）
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

// 大きさのちがう四角をいくつか描いた、64×64 の明るさ。seed がちがえば、絵もちがう
function picture(seed) {
  const r = rng(seed);
  const g = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) g[y * N + x] = 90 + ((x * (3 + (seed % 4)) + y * (seed % 3)) % 90); // 地の模様（絵ごとにちがう）
  for (let k = 0; k < 6; k++) {
    const x0 = Math.floor(r() * 40), y0 = Math.floor(r() * 40), w = 8 + Math.floor(r() * 24), h = 8 + Math.floor(r() * 24), v = Math.floor(r() * 255);
    for (let y = y0; y < Math.min(N, y0 + h); y++) for (let x = x0; x < Math.min(N, x0 + w); x++) g[y * N + x] = v;
  }
  return g;
}
const noisy = (g, seed, amp) => { const r = rng(seed); return g.map((v) => Math.max(0, Math.min(255, v + (r() - 0.5) * amp))); };
const brighter = (g, d) => g.map((v) => Math.min(255, v + d));
const fp = (g) => Similar.dhash(g, N, N);

test.describe('Similar（写真の指紋）', () => {
  test('指紋は 64 文字の16進。同じ絵は距離0', () => {
    const a = fp(picture(1));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Similar.distance(a, fp(picture(1)))).toBe(0);
  });

  test('少し明るくした・ざらざらした同じ絵は近く、ちがう絵は遠い', () => {
    const base = picture(1);
    const a = fp(base);
    expect(Similar.distance(a, fp(brighter(base, 25)))).toBeLessThanOrEqual(10);
    expect(Similar.distance(a, fp(noisy(base, 9, 6)))).toBeLessThanOrEqual(40);
    for (const seed of [2, 3, 4, 5]) expect(Similar.distance(a, fp(picture(seed)))).toBeGreaterThan(64);
  });

  test('ほぼ一色の写真は、くらべない（rank は空）', () => {
    const flat = fp(new Float32Array(N * N).fill(120));
    expect(Similar.informative(flat)).toBe(false);
    expect(Similar.rank(flat, [{ id: 'x', fp: flat }])).toEqual([]);
    expect(Similar.rank(fp(picture(1)), [{ id: 'x', fp: flat }])).toEqual([]);
  });

  test('rank：近い順に、近いものだけ、最大3つ', () => {
    const base = picture(1);
    const items = [
      { id: 'far', fp: fp(picture(7)) },
      { id: 'near2', fp: fp(noisy(base, 3, 12)) },
      { id: 'same', fp: fp(base) },
      { id: 'near1', fp: fp(brighter(base, 20)) },
      { id: 'near3', fp: fp(noisy(base, 5, 16)) },
    ];
    const r = Similar.rank(fp(base), items);
    expect(r.length).toBeLessThanOrEqual(3);
    expect(r[0].id).toBe('same');
    expect(r.map((x) => x.id)).not.toContain('far');
    for (let i = 1; i < r.length; i++) expect(r[i].d).toBeGreaterThanOrEqual(r[i - 1].d);
    expect(Similar.rank(fp(base), items, 2).length).toBe(2);
  });

  test('見た目の指紋（Issue #98）：色相の分布は合計 1・ブロックは 16 個・同じ絵は点数 1・ほぼ一色や文字だけの白いカードは「確か」にしない', () => {
    const W = 64;
    const rgba = (fn) => { const a = new Uint8ClampedArray(W * W * 4); for (let i = 0; i < W * W; i++) { const [r, g, b] = fn(i % W, Math.floor(i / W)); a.set([r, g, b, 255], i * 4); } return a; };
    const art = (seed) => rgba((x, y) => [(x * (3 + seed) + y * seed) % 256, (x * 2 + y * (5 + seed)) % 256, ((x ^ y) * (seed + 1)) % 256]);
    const a = Similar.describe(art(1), W, W);
    expect(a.hist.length).toBe(13);
    expect(a.hist.reduce((s, v) => s + v, 0)).toBeGreaterThan(0.99);
    expect(a.blocks.length).toBe(16 * 16);
    expect(a.bstd.length).toBe(16);
    expect(Similar.score(a, Similar.describe(art(1), W, W))).toBeCloseTo(1, 2); // 色相の割合を小数3桁に丸めるので、ほんの少しずれる
    expect(Similar.score(a, Similar.describe(art(5), W, W))).toBeLessThan(0.7);
    // 白地に小さな文字だけ（くらべられるブロックが少ない）：同じ絵でも、見た目だけでは決めない
    const text = Similar.describe(rgba((x, y) => (x > 20 && x < 40 && y > 28 && y < 36 ? [0, 0, 0] : [255, 255, 255])), W, W);
    expect(Similar.best(text, [{ id: 'a', fp: text }])?.sure).not.toBe(true);
    // 登録が1枚だけでも、ちがう絵を「確か」にしない／同じ絵は確か
    expect(Similar.best(Similar.describe(art(5), W, W), [{ id: 'a', fp: a }])?.sure).toBe(false);
    expect(Similar.best(a, [{ id: 'a', fp: a }]).sure).toBe(true);
  });

  test('isSure：点数 0.745 未満は、2番目との差 0.085 以上のときだけ「確か」。境目で変わる（Issue #106）', () => {
    const { isSure } = Similar;
    expect(Similar.MATCH_SURE).toBe(0.745);
    expect(Similar.MATCH_GAP_WIDE).toBe(0.085);
    // 点数の境目（差は十分に広くないとき）
    expect(isSure(0.744, 0.084, true)).toBe(false);
    expect(isSure(0.746, 0.084, true)).toBe(true);
    expect(isSure(0.745, 0.084, true)).toBe(true);
    // 差の境目（点数が低いとき）
    expect(isSure(0.744, 0.086, true)).toBe(true);
    expect(isSure(0.744, 0.085, true)).toBe(true);
    expect(isSure(0.73, 0.071, true)).toBe(false); // 本物で起きた、登録していないカードの例
    // 点数が高くても、差が MATCH_GAP（0.066）未満なら確かではない
    expect(isSure(0.9, 0.065, true)).toBe(false);
    expect(isSure(0.9, 0.066, true)).toBe(true);
    // 最低点・色や形が合っていないとき
    expect(isSure(0.699, 0.2, true)).toBe(false);
    expect(isSure(0.7, 0.2, true)).toBe(true);
    expect(isSure(0.9, 0.2, false)).toBe(false);
    expect(isSure(0.9, 0.2, undefined)).toBe(false);
  });

  test('resizeGray は平均で縮める／distance は長さがちがうと無限大', () => {
    const g = new Float32Array(4 * 4).fill(10);
    g[0] = 50;
    expect(Array.from(Similar.resizeGray(g, 4, 4, 2, 2))[0]).toBeCloseTo((50 + 30) / 4, 5);
    expect(Similar.distance({ hash: 'ab' }, { hash: 'abc' })).toBe(Infinity);
  });
});
