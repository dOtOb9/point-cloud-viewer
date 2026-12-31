# 配布

このアプリには4つの GitHub Actions ワークフローがあります。

| ファイル | いつ走るか | 目的 |
|---|---|---|
| [`ci.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/ci.yml) | 毎 push・PR | 壊れていないことを速く確認する |
| [`release.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/release.yml) | タグ push（`v*`）、手動実行 | インストーラ・APK を作って配る |
| [`pages.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/pages.yml) | 毎 push（main）・PR | Web 版と、この本を GitHub Pages へ公開する |
| [`pr-screenshots.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/pr-screenshots.yml) | PR | 変えた部品の画像を PR の説明に載せる |

目的も所要時間も違うため、意図的に別ファイルに分けられています。

## `ci.yml`

`frontend`（typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths・test。lint が[規約2・3・5](./conventions.md)の機械検査）・
`invariants`（[規約1](./conventions.md)の機械検査: `pcv-core` が wasm32 でビルドできる）・`rust`（ワークスペース・`vendor/copc-writer`・`crates/pcv-wasm` の fmt/clippy/test。`copc-writer` は clippy を除く）・
`e2e`（Playwright で Web 版を実ブラウザで通す。[ADR-0016](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0016-e2e-web-conversion.md)）・
`build`（`tauri build --no-bundle`、インストーラ生成は含めない）の5ジョブです。
`build` は `frontend` の完了だけを待ち、ほかのジョブとは並行に走らせることで CI 全体の時間を縮めています。

## `release.yml`: インストーラと APK

タグ（`v*`）を push すると、`check-version`（タグと `tauri.conf.json` の
バージョン一致と、説明文の有無を検査）→ `windows`（MSI/NSIS をビルドし、アプリの更新が読む `latest.json` と一緒に下書きの Release に添付）→
`android`（APK をビルドして署名し、同じ下書きの Release に添付）の順で走ります。

- Release は下書きで作られます。インストーラーを入れて確かめてから、GitHub の画面で公開します
- `main` は公開した版、`develop` は次の版です。`develop` にたまった変更のメモと画像は [`docs/releases/next/`](https://github.com/dOtOb9/point-cloud-viewer/blob/develop/docs/releases/next/README.md) にあり、リリースするときに説明文へまとめます
- 説明文は `docs/releases/<タグ>.md`（日本語と英語）、画像は `docs/releases/images/` に置きます。タグを付ける前に用意します。画像の URL には、タグでなく画像を入れたコミットの番号を使います。タグを付ける前から表示を確かめられます
- インストーラーは英語と日本語です。MSI は言語ごとに1つ、NSIS は1つのファイルに両方が入り、Windows の言語に合わせて選ばれます。アプリの画面は日本語だけです
- Release を公開すると、入っているアプリに更新の通知が出ます。下書きの間は出ません

### アプリの更新

起動時に GitHub の API で最新の Release を調べ、新しければ画面の下に知らせます。黙って更新はしません。

- **Windows**: 「ダウンロードする」を押すと、Rust のコマンド `download_update`（`src-tauri/src/app_update.rs`）が Release の `latest.json` を読み、
  インストーラーをダウンロードして署名を確かめます。続けて「閉じて更新する」を押すと、`install_downloaded_update` がインストーラーを実行します。アプリは閉じて、新しい版で開き直します。
  MSI で入れたアプリの更新には管理者の許可が要ります。断ると、アプリは古い版のまま閉じる見込みです（未確認）
- **Android**: Tauri の updater プラグインが対応していないので、リリースページを開きます。APK は手で入れます

`latest.json` は `scripts/make-latest-json.mjs` が作ります。NSIS で入れた人には exe、MSI で入れた人には msi を渡します。
決めた理由は [ADR-0004 の追記5](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0004-distribution-and-update.md) にあります。

### 更新の署名の鍵

更新のファイルが本物かを確かめる鍵です。公開鍵は `src-tauri/tauri.conf.json` の `plugins.updater.pubkey`、秘密鍵は GitHub の secrets
（`TAURI_SIGNING_PRIVATE_KEY`・`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）にあります。未登録だと `windows` ジョブが失敗します。

**この鍵を失うと、すでに入っているアプリに更新を届けられません。** 鍵は所有者が作って保管します。作り方は次のとおりです。

```powershell
npx tauri signer generate -w <保存する場所>\pcv-updater.key
```

できた `pcv-updater.key` の中身とパスワードを、上の2つの secrets に登録します。`pcv-updater.key.pub` の中身は `src-tauri/tauri.conf.json` に書きます。

```json
"plugins": {
  "updater": {
    "pubkey": "<pcv-updater.key.pub の中身>",
    "endpoints": ["https://github.com/dOtOb9/point-cloud-viewer/releases/latest/download/latest.json"],
    "requireSignedVersion": true
  }
}
```

`scripts/make-latest-json.test.mjs` がこの設定の有無と形を調べ、`release.yml` は、公開鍵とインストーラーの署名が同じ鍵のものでなければ止まります。
違う鍵のまま公開すると、その版を入れた人は次の更新を受け取れなくなるためです。

### インストーラーと APK の署名

- Windows の MSI/NSIS には Windows のコード署名が無いので、SmartScreen が「発行元不明」の警告を出します
  （リリース本文に明記されています）
- Android の APK は、GitHub の secrets に登録した決まった鍵で署名します
  （`ANDROID_KEYSTORE_BASE64`・`ANDROID_KEYSTORE_PASSWORD`、鍵の別名は `pcv`、
  鍵のパスワードはキーストアのパスワードと同じ）。鍵が同じ間は、新しい APK を上書きで入れられます。
  鍵が未登録のとき、手動の実行ではその実行だけの鍵で署名し（配布には使えません）、タグの実行では失敗します。
  2026-12-31 より前に作った APK とは鍵が違うので、入れ替えるときは一度アンインストールが要ります

`workflow_dispatch`（手動実行）では Release を作らず、ビルドの成否だけを確認でき、
Android の APK は `actions/upload-artifact` でワークフロー実行の成果物として
残ります。タグを打たずに試験用 APK を取れる経路です（[ADR-0013](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0013-crash-visibility.md)）。

### アプリのアイコン

アイコンの原本は `src-tauri/icon-source/` の SVG です。直したら `npm run build:icons` を実行し、
作り直された `src-tauri/icons/` も一緒にコミットします。Web 版のタブのアイコンは、`index.html` が
原本の `icon.svg` を直接読みます。

`icon.icns` は、原本が同じでも実行のたびに中の画像の並び順が変わり、差分が出ます。原本を
直していないときは、この差分をコミットせずに戻してください。

Android のプロジェクト（`src-tauri/gen/android`）は Git の管理外で、`release.yml` が毎回
`tauri android init` で作ります。そのままでは Tauri の初期のアイコンになるため、直後に
`npm run build:icons` を実行して上書きします。手元で APK を作るときも、同じ順で実行してください。

### このワークフローが実際に踏んだ不具合

`release.yml` は一度も「書いたら最初から動いた」わけではありません。実際に
タグを打って3つの不具合が見つかり、直されています。

1. **`GITHUB_TOKEN` に `contents: write` 権限が無く、Release の作成自体が
   403 で失敗した。** `permissions: { contents: write }` を追加して解決
2. **インストーラが1つも Release に添付されていなかった。** ルートの
   `Cargo.toml` が `src-tauri` を含むワークスペースのため、ビルド成果物は
   `src-tauri/target/` ではなく**リポジトリ直下の `target/`** に出ます。誤った
   パスを指定していたため何もマッチせず、しかも `softprops/action-gh-release`
   は既定では「添付ファイルが0件でも失敗しない」ため、**インストーラ抜きの
   Release がそのまま「成功」として公開されていました。** `fail_on_unmatched_files: true`
   を追加し、ビルド成果物を毎回ログに残すステップも足して解決しました
3. **Android の APK が 493MB の `--debug` ビルドだった。** `--debug` は Gradle の
   ビルドタイプだけでなく Rust 側も最適化なしにしてしまいます。`--debug` を
   外して release 最適化ビルドにし、対象 ABI を実機（arm64）だけに絞り、
   署名は `zipalign`→`apksigner` で後付けする形に直し、**493MB → 7.6MB** になりました

これらはいずれも「CI が緑でも壊れている」の具体例です。[落とし穴と教訓](./pitfalls.md)で
改めて取り上げます。

## `pages.yml`: Web 版とこの本の公開

`main` への push ごとに、Web 版（`crates/pcv-wasm` を実際にビルドし直して
`npm run build`）と、この本（`mdbook build`）をビルドし、同じ GitHub Pages の
成果物にまとめて公開します。

```
build ジョブ
  1. crates/pcv-wasm を release ビルド → wasm-bindgen で src/wasm/pcv-wasm/ を生成
  2. npm run build (GITHUB_PAGES_BUILD=true, dist/ に出力)
  3. mdbook build docs/book (docs/book/book/ に出力)
  4. docs/book/book/ の中身を dist/book/ にコピー
  5. actions/upload-pages-artifact で dist/ 全体をアップロード
deploy ジョブ
  actions/deploy-pages でそのまま公開
```

アプリは引き続き `https://dotob9.github.io/point-cloud-viewer/` で動き、
この本は `https://dotob9.github.io/point-cloud-viewer/book/` で読めます。
mdBook は [`peaceiris/actions-mdbook`](https://github.com/peaceiris/actions-mdbook) で導入しています（バイナリの手動取得ではなく、
この Action を使う形にしました）。

Web 版は `crates/pcv-wasm` が `wasm32-unknown-unknown` でビルドできること
（[規約1](./conventions.md)）に依存しています。規約1が壊れれば、このワークフロー自体が
失敗し、Pages のデプロイが止まります。wasm-bindgen CLI のバージョンは
`Cargo.lock` から実際のバージョンを読んで決めており、ハードコードしていません
（バージョンがずれると `wasm-bindgen` は動かないため）。

## `pr-screenshots.yml`: PR の説明に載せる画面の画像

PR で変えた部品の見た目を、アプリを動かさずに確かめるためのワークフローです。
`src/ui/` と `src/plugins/` の `.tsx` のうち、PR で追加か変更があり、同じフォルダに `<部品名>.stories.tsx` があるものを撮ります。

- `capture` ジョブは Storybook をビルドし、story を明るいテーマと暗いテーマで撮ります。撮る部品が無ければビルドしません。story を表示できないときと、コンソールにエラーが出たときは失敗します
- `publish` ジョブは画像を `pr-screenshots` ブランチに push し、PR の説明の「画面」の欄を書き換えます。欄の外は変えません。フォークからの PR では動きません

手元では `npm run pr:screenshots` で同じ画像を撮れます。先に `npx playwright install chromium` が要ります。
`origin/develop` から変わった部品が対象です。コミットしていない変更も入ります。画像は `pr-screenshots/` にできます。

画像は公開されます。`pr-screenshots` ブランチを消すと、過去の PR の画像が見えなくなります。
決めた理由は [ADR-0027 の改訂](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0027-storybook.md) にあります。

## まず読むファイル

- [`.github/workflows/ci.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/ci.yml)
- [`.github/workflows/pages.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/pages.yml)
- [`TaskSheets/ADR-0004-distribution-and-update.md`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0004-distribution-and-update.md) — 配布と更新の決定。Windows 版の自動更新は追記5
- [`.github/workflows/pr-screenshots.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/pr-screenshots.yml)
