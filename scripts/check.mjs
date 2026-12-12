// 静的チェック：構文チェック + 権利チェック（docs/design.md 2章の原則 P1・P3・P5）
// 失敗したら理由を表示して終了コード 1 を返す。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const policy = JSON.parse(readFileSync('rights-policy.json', 'utf8'));
const errors = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative('.', p).replaceAll('\\', '/');
    if (statSync(p).isDirectory()) {
      if (!policy.ignoreDirs.includes(name)) walk(p, out);
    } else if (!policy.ignoreFiles.includes(rel)) out.push(rel);
  }
  return out;
}
const files = walk('.');

// 1. JavaScript の構文チェック
for (const f of files.filter((f) => /\.(m?js)$/.test(f))) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { errors.push(`[構文] ${f}: ${String(e.stderr).split('\n').slice(0, 5).join(' ')}`); }
}

// 2. 特定作品・企業の名称を使わない（P5）
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.md', '.webmanifest', '.svg', '.txt', '.yml', '.yaml']);
for (const f of files.filter((f) => TEXT.has(extname(f)))) {
  const text = readFileSync(f, 'utf8').toLowerCase();
  for (const term of policy.bannedTerms) {
    if (text.includes(term.toLowerCase())) errors.push(`[名称] ${f}: 使用しない名称「${term}」が含まれています`);
  }
}

// 3. アプリ本体から外部のURLを読み込まない・埋め込まない（P3）
const shipped = files.filter((f) => policy.shippedFiles.some((p) =>
  p.endsWith('/') ? f.startsWith(p) && /\.(m?js|html|css)$/.test(f)
    : p === '*.js' ? !f.includes('/') && f.endsWith('.js') && !f.endsWith('.config.js')
      : f === p));
for (const f of shipped) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(/https?:\/\/[^\s"'`)<>]+/g)) {
    if (!policy.allowedUrlPrefixes.some((p) => m[0].startsWith(p))) {
      errors.push(`[外部URL] ${f}: ${m[0]} （外部の取得・埋め込みは禁止。許可が必要なら rights-policy.json を人間がレビューして更新）`);
    }
  }
}

// 4. 他者の画像を同梱しない（P1）：画像は icons/ のみ
const IMG = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
for (const f of files.filter((f) => IMG.test(f))) {
  if (!policy.allowedImageDirs.some((d) => f.startsWith(d))) errors.push(`[画像] ${f}: 画像は ${policy.allowedImageDirs.join(', ')} にのみ置けます`);
}

if (errors.length) {
  console.error(`チェック失敗（${errors.length} 件）\n` + errors.map((e) => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log(`チェックOK（${files.length} ファイル）`);
