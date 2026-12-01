# RF-2: ツールを `DataSource` に入れ、`src/app` からプラットフォームの分岐をなくす

- 元: `TaskSheets/REVIEW-architecture-2026-11.md` の A-1・RF-2、`PLAN-2026-11.md` の 7
- 後のタスク: RF-3（デスクトップのツールの進捗を専用のイベントにする。`toolLock`・`isToolRunning` はそちらで扱う）。PL-2（表示範囲・土量のプラグイン）は、この形の上にツールを足す
- 方針: 画面と操作は今と同じにする。1 ツールずつ移し、ツールごとにコミットを分ける。コードにコメントを書かない。push しない（push はメイン）

## いまの形（メインが数えて確かめたこと、2026-12-01 の main `bdd0883`）

- `src/datasource/DataSource.ts` の `interface DataSource` にあるのは `open`・`prepareToOpen`・`cancelConversion`・`readNode`・`close` の 5 つだけ
- ツールの呼び方は、Web が `WebSource`（`src/datasource/web.ts`）のメソッド、デスクトップが `src/datasource/tauri.ts` の自由関数で、形が別々
- `git grep -n "instanceof WebSource\|instanceof TauriSource" -- src ':!*.test.ts' ':!*.test.tsx'` は 14 か所で、全部 `src/app` の次の 4 ファイルにある
  - `point-cloud-tools.ts`: 126・157・187・193・213・230・248 行。抽出・断面線・結合・キャンセル・間引き・フィルタ・DTM
  - `raster-window.ts`: 58・62・67・149・164 行。プレビューの開く・描く・閉じる、GeoTIFF の保存先と書き出し
  - `section-export.ts`: 85 行。断面線の CSV・DXF を、Web はダウンロード、デスクトップは保存のダイアログ
  - `section-view.ts`: 114 行。断面図の点を読む
- `src/datasource/tauri.ts` か `web.ts` を import している、テスト以外のファイル: `src/app` の `open-files.ts`・`point-cloud-tools.ts`・`raster-window.ts`・`section-export.ts`・`section-view.ts`、`src/state` の `useRendererLifecycle.ts`・`useTempDir.ts`・`useUpdateCheck.ts`
- `src/app/point-cloud-tools.test.ts` は `vi.mock("../datasource/tauri", …)` でモジュールを差し替えて、デスクトップの道を通している
- プラットフォームによって違うところ（壊しやすい所）
  - Web だけが使う `isMobile`（結合）と、デスクトップだけが使う `tempDir`
  - キャンセル: Web は `WebSource.cancelConversion()`、デスクトップは `cancelLasConversion()`（変換と共用）
  - ラスタの GeoTIFF: デスクトップは書き出す**前に**保存先のダイアログを出す。キャンセルされたら何も走らせない。Web は書き出した**後に**ダウンロードを始める
  - 断面線の CSV・DXF も同じく、Web はダウンロード、デスクトップは保存のダイアログ

## 範囲

触ってよい:
- `src/datasource/`（`DataSource.ts`・`tauri.ts`・`web.ts` と、新しい型やファイル）
- `src/app/point-cloud-tools.ts`・`raster-window.ts`・`section-export.ts`・`section-view.ts` とそのテスト
- `src/state/` の配線（文脈に `DataSource` を渡すところだけ）
- `eslint.config.js`・`src/layer-rules.test.ts`
- 新しい ADR（`TaskSheets/ADR-0025-*.md`。`TaskSheets/ADR-TEMPLATE.md` の形）
- `TaskSheets/ARCHITECTURE.md`
- このシートの記録

触らない:
- `src-tauri/`・`crates/`（Rust は変えない。RF-3 で触る）
- `src/app/open-files.ts` の `isToolRunning`、`toolLock`（RF-3 で扱う）
- `src/datasource/copc.worker.ts` の中身（呼び方を変えずに済むはず。変える必要が出たら止まって報告）
- 並行して CM-F14（e2e・`src/app/tea.test.ts`・ADR-0017・ADR-0023・`docs/book/`・`crates/pcv-core/src/copc.rs`）が動く。そこは触らない

## 受け入れ基準

- **AC-1** `git grep -n "instanceof WebSource\|instanceof TauriSource" -- src/app src/state src/ui src/plugins src/core` が 0 件
- **AC-2** `src/app` の、テスト以外のファイルが `src/datasource/tauri.ts`・`src/datasource/web.ts` を import しない（`import type` もしない）。これを `eslint.config.js` のルールにし、`src/layer-rules.test.ts` で、破る形（値の import・`import type`・動的 `import()`）が落ちることを固定する
- **AC-3** ツールの呼び方を `DataSource`（またはそれが持つ1つのオブジェクト）の口にする。対象は今 `src/app` が分岐している全部: 抽出・結合・間引き・フィルタ・DTM・断面線・断面図の点・ラスタのプレビュー（開く・描く・閉じる）・GeoTIFF の書き出し・断面線の CSV・DXF の保存・ツールのキャンセル。
  `TauriSource` は今の `tauri.ts` の自由関数を呼ぶだけ、`WebSource` は今のメソッドを呼ぶだけにする（中身の処理は変えない）。片方のプラットフォームだけが使う引数（`isMobile`・`tempDir`）は、使う側だけが読む形にまとめる
- **AC-4** 保存の順番を今と同じにする。デスクトップの GeoTIFF と断面線は、保存先のダイアログで取り消したら何も走らせず、進捗も出さない。Web は書き出した後にダウンロードを始める。どちらも、偽の `DataSource` を使ったテストで固定する（「取り消したら書き出しが呼ばれない」「Web はダイアログを呼ばない」など）
- **AC-5** `src/app` のテストは、`vi.mock("../datasource/tauri")`・`vi.mock("../datasource/web")` を使わず、偽の `DataSource` で書く。`point-cloud-tools.test.ts` の今のテストが確かめていることは、全部残す（消す・書き換えるテストごとに、どこへ移したかを記録の表に書く）
- **AC-6** キャンセルと進捗の扱いは今と同じにする。ツールのキャンセルは、Web では `cancelConversion`、デスクトップでは `cancelLasConversion` に届く。進捗は今と同じ値が `setToolProgress` に入る。両方をテストで固定する
- **AC-7** 新しい ADR（`ADR-0025`、状態は「承認」でなく「提案」）に、`DataSource` に足した口の形・名前の一覧・採らなかった案を書く。`npm run check:docs`（`scripts/check-adr.mjs`）が通る。
  あわせて ADR-0001・ADR-0012 の `DataSource` の記述を grep し、食い違う所があれば、その ADR の末尾に「改訂（RF-2、日付）」の節を足す（AGENTS.md の作業役の決まり）
- **AC-8** 1 ツールずつ移し、ツールごとにコミットを分ける。各コミットで `npm run typecheck` と、そのツールのテストが通る
- **AC-9** 画面は変わらない。Web 版で、抽出・間引き・ラスタのプレビュー・断面図を1回ずつ動かし、`scripts/ui-shots.mjs` か Playwright の台本で、作業の前と後を 375px・1280px で撮って見比べ、所見を記録に書く（WebGPU の描画が出なければ「未確認」）。
  デスクトップ（Tauri）は**未確認**とし、所有者の確認手順（抽出・間引き・DTM・ラスタの GeoTIFF・断面線の保存を1回ずつ。保存先のダイアログで取り消すと何も起きないこと）を記録に書く
- **AC-10** `npm run check:all` が全部 OK。`node scripts/check-task-sheet.mjs <base>` の出力を作業報告に貼る

## 確かめ方

- 上のテストの名前、`git grep` の件数、`npm run check:all` の一覧、`node scripts/check-task-sheet.mjs <base>`
- E2E（`npx playwright test`、`PCV_E2E_PORT` で空いているポート）が今と同じに通る

## 記録

（作業役が足す）
