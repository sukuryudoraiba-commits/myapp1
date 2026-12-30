// 一時的な設定（作業中だけ。コミットしない）：すでに動いている確認用サーバーを使う
const base = require('./playwright.config.js');
module.exports = { ...base, webServer: { ...base.webServer, reuseExistingServer: true } };
