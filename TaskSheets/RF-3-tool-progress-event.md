# RF-3: デスクトップのツールの進捗を専用のイベントにし、開く処理からツールのロックを読まない

- 元: `TaskSheets/REVIEW-architecture-2026-11.md` の A-12・RF-3、`PLAN-2026-11.md` の 7
- 前のタスク: RF-2（main `ec27ec7`）。ツールは `DataSource.tools` から呼ぶ形になった
- 方針: 画面と操作は今と同じにする。コードにコメントを書かない。push しない（push はメイン）

## いまの形（メインが読んで確かめたこと、2026-12-02 の main `ec27ec7`）

- **Rust の進捗**: `src-tauri/src/conversion.rs` の `tool_progress`（690 行あたり）が、ツールの進捗を変換と同じ `EVENT_PROGRESS`（`"conversion-progress"`、17 行）で `ConversionProgressEvent::Reading` として送っている
- **TS の受け側**: `src/datasource/tauri.ts` の `withToolProgress`（305 行あたり）が、同じ `onConversionProgress` を聞き、`phase === "reading"` だけをツールの進捗として渡している。変換の `prepareToOpen` も同じイベントを聞く
- **開く処理**: `src/app/open-files.ts` の 84 行が `if (!ctx.isToolRunning()) ctx.setConversionProgress(progress)` で、ツールの実行中に届いた進捗を変換の進捗として出さないようにしている。`isToolRunning` は `src/state/useFileOpen.ts` の 40 行で `toolLock.running` を読む。開く処理とツールが、イベント名とロックで隠れて結びついている
- **ロック**: `toolLock` は `src/state/useCopcViewer.ts` 29 行の `useState(() => ({ running: false }))`。React の外で書き換えられる箱で、`point-cloud-tools.ts`・`raster-window.ts`（ツール同士の排他）と `useFileOpen.ts`（上の `isToolRunning`）に配られている
- **Web**: Worker は既に `type: "tool-progress"` で別に送っている（`src/datasource/copc.worker.ts`・`web.ts`）。デスクトップだけが同じイベントを使い回している
- **キャンセル**: 変換とツールは、Rust の `ConversionState` の1つの枠を取り合う。`run_tool`（705 行あたり）は、変換が動いていると「別の変換またはツールの処理が進行中です」で断る。同時には走らないので、`cancel_las_conversion` を共用していても、取り違えは起きない。
  キャンセルを分けるのは、同時に走らせる設計の変更になる。このタスクの範囲の外とする（要るようになったら、ADR で決める）

## 範囲

触ってよい:
- `src-tauri/src/conversion.rs`（ツールの進捗のイベント）と、そのテスト
- `src/datasource/tauri.ts` とそのテスト
- `src/app/open-files.ts`・`src/app/point-cloud-tools.ts`・`src/app/raster-window.ts` とそのテスト
- `src/state/useFileOpen.ts`・`useCopcViewer.ts`・`usePointCloudTools.ts`・`viewer-types.ts`（配線だけ）
- ADR-0025 の末尾の改訂（要るなら）
- `TaskSheets/ARCHITECTURE.md`、設計書の該当の行
- このシートの記録

触らない:
- Web の Worker（`copc.worker.ts`）の中身
- `crates/`
- 変換とツールの排他の作り（上のキャンセルの節）

## 受け入れ基準

- **AC-1** Rust のツールは、専用のイベント（例: `"tool-progress"`）で進捗を送る。変換の `"conversion-progress"` には、ツールの進捗が流れない。
  - イベント名は定数にする。
  - 送る中身（読んだ点数・全点数）は、今の `ConversionProgressEvent::Reading` と同じ値にする。
  - `cargo test -p pcv-tauri`（クレート名は `src-tauri/Cargo.toml` で確かめる）で、送る形をテストする（Tauri の実行時に頼らずに確かめられる部分。たとえばイベントの中身を作る純粋な関数）
- **AC-2** `src/datasource/tauri.ts` のツールは、専用のイベントだけを聞いて `onProgress` に渡す。変換の `prepareToOpen` は、変換のイベントだけを聞く。両方をテストで固定する（偽の `listen` で、片方のイベントがもう片方の受け手に届かないこと）
- **AC-3** `git grep -n isToolRunning -- src/app/open-files.ts src/state/useFileOpen.ts` が 0 件。開く処理の文脈から `isToolRunning` を消す。
  - `open-files.test.ts` の「ツール中は変換の進捗を無視する」に当たるテストは消す。
  - 代わりに、ツールの進捗が開く処理の状態（`setConversionProgress`）に入らないことを、`tauri.ts` のテスト（AC-2）か `point-cloud-tools.test.ts` で確かめる。
  - 消す・書き換えるテストごとに、どこへ移したかを記録の表に書く
- **AC-4** `toolLock` は、ツール同士の排他にだけ使う（`git grep -n toolLock -- src ':!*.test.ts'` の使い手が、ツールの関数と、それを作る・渡す配線だけになる）。使い手の数を、前と後で記録に書く
- **AC-5** 画面は変わらない。Web 版は、E2E（`npx playwright test`）が今と同じに通ることで確かめる。
  デスクトップ（Tauri）は**未確認**とし、所有者の確認手順を記録に書く。手順は次の3つ:
  1. 大きな LAS を開いて変換の進捗が出ること
  2. ツール（間引きなど）の進捗がツールの進捗のダイアログに出て、変換の進捗の欄には出ないこと
  3. ツールの実行中に別のファイルを開こうとすると、今と同じく断られること
- **AC-6** `npm run check:all` が全部 OK。Rust を触るので `cargo test -p <触ったクレート>` も通す。`node scripts/check-task-sheet.mjs <base>` の出力を作業報告に貼る

## 確かめ方

- 上のテストの名前、`git grep` の件数、`npm run check:all` の一覧、`cargo test` の出力、`node scripts/check-task-sheet.mjs <base>`

## 記録

（作業役が足す）
