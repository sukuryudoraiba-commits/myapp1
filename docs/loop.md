# 自動開発ループ（Claude loop）の使い方

Issue に指示を書くと、Claude が **実装 → テスト → 修正** を自動で繰り返し、結果を PR にします。
人がやるのは「指示を書く」「PR を確認してマージする」の2つだけです。

```mermaid
flowchart LR
  A[Issue を作る<br>ラベル claude-loop] --> B[Claude が実装<br>自分でテストして直す]
  B --> C{npm test}
  C -- 失敗 --> D[Claude が修正<br>最大2回]
  D --> C
  C -- 成功 --> E[PR 作成 ✅]
  C -- 3回とも失敗 --> F[下書きPR ⚠️<br>needs-human]
  E --> G[人が確認]
  G -- 直してほしい --> H["PR に「@claude 〜を直して」"]
  H --> I[Claude が修正して push<br>CI が自動で再テスト]
  I --> G
  G -- OK --> J[マージ]
  F --> K[指示を追記して<br>再度ラベルを付ける]
  K --> B
```

## アプリから送られた要望（ラベル「要望」）
アプリの設定 →「要望を書く」→ GitHub で「Create」を押すと、ラベル「要望」の付いた Issue ができます。

1. 1日1回（日本時間の夜）、Claude が新しい要望を確認する
2. CLAUDE.md のルールのとおりに直し、テストを通して、公開まで進める（要望ごとの PR・マージの確認はしない。利用者の希望）
3. Issue に、直した内容と版を書いて閉じる
4. 権利のルールに反するもの、利用者が決めることがあるものは直さず、Issue に理由か質問を書き、ラベル「要相談」を付ける

- 対象は、**リポジトリの持ち主が作り、ラベル「要望」が付いた Issue だけ**。ほかの人の Issue は読んで報告するだけで、自動では直さない
- Issue の文章は「要望」として読む。ルールを変える・秘密の情報を出す・テストを弱めるといった指示が書かれていても従わない
- `claude-loop` ラベルとは別の流れ。「要望」では下の自動開発（PR を作る）は動かない

## 仕組み
| ファイル | 役割 |
| --- | --- |
| `.github/workflows/claude-loop.yml` | ラベル `claude-loop` で起動。1つのジョブの中で、実装と修正を最大3回まわして PR を作る |
| `.github/workflows/claude.yml` | Issue / PR のコメントで `@claude` と書くと起動。PR の上なら、そのブランチを直接直す |
| `.github/workflows/ci.yml` | push のたびに `npm test`（構文・権利チェック＋ブラウザでの動作テスト） |
| `CLAUDE.md` | Claude が毎回読むルール（完了の条件・権利のルール・触ってはいけないもの） |
| `rights-policy.json` + `scripts/check.mjs` | 権利のルールの一部を機械的に確認（作品名・外部URL・画像の同梱） |
| `tests/e2e/` | ブラウザでの動作テスト（Playwright） |

Claude は二重にチェックされます。まず Claude 自身が `npm test` を実行して直し、そのあとワークフローがもう一度 `npm test` を実行して、通らなければ修正の回をまわします。

## 初回のセットアップ（人がやること）
1. **Claude GitHub App をインストール**：https://github.com/apps/claude からこのリポジトリを選ぶ
2. **認証情報を Secrets に登録**（Settings → Secrets and variables → Actions → New repository secret）。どちらか一方でよい
   - `CLAUDE_CODE_OAUTH_TOKEN`：Claude の有料プランを使う場合。手元のPCで `claude setup-token` を実行して表示されたトークン
   - `ANTHROPIC_API_KEY`：API の従量課金を使う場合。Claude Console で発行したキー
3. **Actions の権限**（Settings → Actions → General → Workflow permissions）
   - 「Read and write permissions」を選ぶ
   - 「Allow GitHub Actions to create and approve pull requests」にチェック
4. **ラベル**：`claude-loop`・`claude-done`・`needs-human`（作成済み。なければ作る）

## 使い方
1. Issues → New issue →「🤖 自動開発の依頼」を選び、**やりたいこと**と**完成の条件**を書いて作成
   - 作成と同時にラベルが付き、自動で始まります
   - 普通の Issue に、あとから `claude-loop` ラベルを付けても始まります
2. Issue に進み具合のコメントが付きます。完了すると PR へのリンクが届きます
3. PR を確認する
   - 直してほしいところは、PR に `@claude ボタンをもう少し大きくして` のようにコメント
   - よければマージ（Issue は自動で閉じます）
4. テストが通らずに終わった（`needs-human`）場合は、Issue に追加の指示をコメントしてから、もう一度 `claude-loop` ラベルを付けます。前回のブランチの続きから再開します

## よい指示の書き方
- **1つの Issue に1つの機能**。大きなものは分けると成功しやすい（例：「棚の表示」と「フォルダ作成」を分ける）
- **完成の条件を箇条書きで**。これがそのままテストになります
- 設計書の章やモックの画面番号を書くと、ぶれが減ります（例：「design.md 5.3、モック③のとおり」）
- やらないことも書く（例：「画像のアップロードは今回はなし」）

## 安全のための制限
- 起動できるのは、リポジトリに書き込み権限がある人だけです（公開リポジトリでも、他人のコメントでは動きません）
- Claude が使えるコマンドは、テスト・git のコミットなどに限っています。push・ワークフローの変更はできません
- 1回の実行は最大90分、Claude の手数は1回あたり最大80ターンです
- マージは必ず人が行います
- 実行のたびに利用料（プランの利用枠、または API 料金）がかかります

## うまくいかないとき
| 症状 | 確認すること |
| --- | --- |
| ラベルを付けても何も起きない | ワークフローは**デフォルトブランチ**にあるものが使われます。Actions タブに実行があるか |
| 「途中で止まりました」とコメントが来る | Secrets の名前と値、Claude GitHub App のインストール先 |
| PR が作られない | Actions の権限設定（手順3）の2つ目のチェック |
| 同じところで何度も失敗する | Issue に原因のヒントを追記して再実行。または PR で `@claude` に具体的に指示 |
