# vendor/tesseract — 写真からカードの文字を読むための部品

利用者の許可（2026-12-20）を得て同梱している、オープンソースの文字読み取り（OCR）の部品です。

| ファイル | 元 | ライセンス |
| --- | --- | --- |
| `tesseract.min.js` / `worker.min.js` | tesseract.js 5.1.1（npm） | Apache-2.0 |
| `tesseract-core-lstm.wasm.js` / `tesseract-core-simd-lstm.wasm.js` | tesseract.js-core 5.1.1（npm） | Apache-2.0（`LICENSE.txt`） |
| `lang/eng.traineddata.gz` / `lang/jpn.traineddata.gz` | tesseract-ocr/tessdata_fast（gzip 圧縮のみ） | Apache-2.0（`lang/LICENSE.txt`） |

## 守ること（権利・P2/P3）
- 読み取りは **端末の中だけ** で行う。写真をどこにも送らない。
- 部品の初期値は CDN（cdn.jsdelivr.net）から読み込む設定になっているため、`createWorker` には **必ず** 次を渡す（外部へ通信しないため）：
  ```js
  Tesseract.createWorker(['eng', 'jpn'], 1, {
    workerPath: 'vendor/tesseract/worker.min.js',
    corePath: 'vendor/tesseract/',
    langPath: 'vendor/tesseract/lang',
    workerBlobURL: false,
  });
  ```
- 部品（約12MB）は、読み取りを初めて使うときだけ読み込む。アプリを開いたときには読み込まない。
- このフォルダの中身は書き換えない（更新するときは人が行う）。
