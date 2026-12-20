// @ts-check
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    serviceWorkers: 'block',
    // はじめは かんたんモード（Issue #44）。今までの画面を確かめるテストは、モードの保存がないときの初期値を
    // くわしいモードにして始める（app.js の defaultMode）。かんたんモードのテスト（easy-mode.spec.js）は、この設定を外して始める
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'cc.defaultMode', value: 'detail' }] }] },
  },
  projects: [{ name: 'mobile', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'node scripts/serve.mjs',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
});
