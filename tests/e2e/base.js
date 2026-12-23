// テストの土台：アプリの起動（IndexedDB を開く・画面を描く・操作の受け付けを始める）が終わったことを、
// html の data-ready 属性で待ってから次へ進む。goto / reload のあとに自動で待つ（固定の待ち時間は使わない）
const base = require('@playwright/test');

const test = base.test.extend({
  page: async ({ page }, use) => {
    const wait = () => page.waitForSelector('html[data-ready]', { state: 'attached' });
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (url, opts) => {
      const r = await goto(url, opts);
      if (typeof url === 'string' && /^(\/|\/index\.html)?(\?.*)?$/.test(url)) await wait();
      return r;
    };
    page.reload = async (opts) => { const r = await reload(opts); await wait(); return r; };
    await use(page);
  },
});

module.exports = { ...base, test };
