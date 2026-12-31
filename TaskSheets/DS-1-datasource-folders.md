# DS-1: `src/datasource/` を役割ごとのフォルダに分ける

- 日付: 2027-01-01
- 依頼: 所有者（「datasource もフォルダ構造の問題なのか分からんが、めちゃくちゃ見づらくない？」「先に datasource を分ける方をマージしたい」）

## 目的

`src/datasource/` の直下には、84 個のファイルが並んでいる。外から使う約束と型、Tauri で動く中身、Web 版の中身、両方で使う計算が混ざっていて、どこから読めばよいかが分からない。役割ごとのフォルダに分け、ふだんは `api/` だけを見ればよい形にする。

この作業ではファイルを移して import のパスを直すだけにする。動きは変えない。

## 分け方

| フォルダ | 置くもの | import してよい相手（`src/datasource/` の中） |
|---|---|---|
| `api/` | 外から見てよい約束と型。`DataSource.ts`、`tools.ts`、`raster.ts`、`dtm.ts`、`section-line.ts`、`section-profile.ts`、`thin-filter.ts`、`conversion-dto.ts`、`node-format.ts`、`stale-node-error.ts` など | `api/` だけ |
| `tauri/` | Windows 版と Android 版の中身。`tauri.ts`、`tauri-protocol.ts` など | `api/`、`shared/` |
| `web/` | Web 版の中身。`web.ts`、`web-*.ts`、`opfs.ts`、Worker とのやり取り。Worker の中で動くものは `web/worker/` | `api/`、`shared/` |
| `shared/` | 両方の版が使う、外からは見えない計算。`copc-dto.ts`、`prepare-outcome.ts` など | `api/`、`shared/` |

- テストは対象のファイルと同じフォルダに置く
- ファイルの名前は変えない。履歴を追いやすくし、進行中のほかのブランチを合わせやすくするためである。E2E は、Worker のファイル名が `copc.worker` で始まることも使っている
- 表に当てはまらないファイルは、中身と使う側を読んで置き場所を決め、理由を記録に書く。`file-picker.ts` のように `tauri.ts` も使うものは、版を選ぶ入口として `src/datasource/` の直下に残してよい
- いまの依存が表の右の列に合わない所は、直さずに一覧を記録に書く。次の作業で直す

## 範囲

- 触ってよい: `src/datasource/` のファイルの場所と import、それを使うファイルの import、`eslint.config.js`、パスを書いている設定・スクリプト・テスト、`CLAUDE.md`・`AGENTS.md`・`TaskSheets/ARCHITECTURE.md`・設計書のパス、`npm run check:docs` が検査する ADR のパス
- やらない: 関数や型の変更、`tauri.ts` の分割、`tauri.ts` と `opfs.ts` の外への漏れの解消、依存の向きを検査する新しいルール。どれも次の PR で行う

## 受け入れ基準

- **AC-1** `src/datasource/` の直下に残るのは、版を選ぶ入口だけになる。残したファイルごとに理由がある
- **AC-2** 移したファイルは`git diff -M` で名前の変更として出る。import とパスの行を除いて、中身の差分がない
- **AC-3** 規約 2・3・5 の検査が新しい場所でも前と同じものを止める。前に止めていた書き方を1つずつ試し、止まることを確かめる
- **AC-4** テストの件数が移す前と後で同じになる。E2E も全部通る
- **AC-5** Web 版のビルドで、Worker と wasm が読み込まれる。ビルドした Web 版で LAS の変換と COPC の表示ができる
- **AC-6** コード、設定、`CLAUDE.md`、`ARCHITECTURE.md`、設計書に、古い場所を指すパスが残らない。過去のタスクシートの記録は書き換えない

## 所有者の確認手順

1. `src/datasource/` を開き、`api/` だけを見れば、画面から使える機能が分かることを見る
2. `npm run tauri dev` で点群を開き、これまでどおり表示されることを見る

## 記録

### 実装の記録 R1（2027-01-01、base 3d7b1b40）

#### やったことと方法

- `git mv` で 93 ファイルを移した。名前は変えていない。直下に残したのは 2 ファイルである（シートの目的の節は直下を 84 個と書いている。`worker/` の 11 個を足すと 95 個になる）
- 相対パスは、TypeScript の構文木で文字列を全部拾い、移す前の場所で解決して新しい場所から書き直した。依存は足していない。`import`、型の `import()`、`vi.mock`、`new URL`、`import.meta.glob` がまとめて直る。ファイルを 1 つずつ開いて直す方法は、取りこぼすので採らなかった
- 文字列の中に書かれたパスは手で直した。`eslint.config.js`、`src/layer-rules.test.ts`、`src/layer-rules-coverage.test.ts`、`scripts/bench/web-tools-node-wait.mjs` の 4 つである
- コミット `aa962834` は移動と import の修正をまとめたものである。`git diff -M` の名前の変更は 93 件で、変えた行は 340 行ずつ。相対パスの文字列を同じ語に置き換えて比べると、`src/datasource/` の中で消した行と足した行は一致する

#### 規約 5 のルールは、直さないと黙って効かなくなった

`eslint.config.js` の `PLATFORM_SOURCES` は、import のパスが `datasource/tauri` か `datasource/web` で終わるかを見ていた。新しいパスは `datasource/tauri/tauri` と `datasource/web/web` なので当たらない。移した直後の古い設定では、`src/app/` のファイルが両方を import しても `npx eslint` が 0 で終わった。正規表現を `datasource/(tauri/tauri|web/web)` に直した。

直した後、実際のファイルを置いて 36 通りを試し、全部止まった。内訳は次のとおりで、試したファイルは消した。

- 規約 2: `src/datasource/` の直下と 5 つのフォルダ、`src/ui`・`src/state`・`src/app`・`src/renderer` からの Tauri のパッケージの import
- 規約 3: `src/renderer` の `react`、`src/ui` の `PointCloudRenderer`
- 規約 5: `src/app` の `react`、`src/state/use*`、`tauri/tauri` と `web/web` のそれぞれ 7 通りの import と 4 通りの `vi` の呼び出し

#### 移し先

| 移し先（`src/datasource/` から） | 数 | 移したファイル（移す前の場所） |
|---|---|---|
| `api/` | 28 | `DataSource.ts`、`tools.ts`、`raster.ts`、`dtm.ts`、`section-line.ts`、`section-profile.ts`、`thin-filter.ts`、`conversion-dto.ts`、`node-format.ts`、`stale-node-error.ts`、`conversion-breakdown.ts`、`converted-files.ts`、`environment.ts`、`source-format.ts`、`update-check.ts`、`version-compare.ts`、`adr-0024-preview-shape.test.ts`、`adr-0025-shape.test.ts`、`conversion-breakdown.test.ts`、`conversion-dto.test.ts`、`export-point-cloud.test.ts`、`node-format.test.ts`、`raster.test.ts`、`section-line.test.ts`、`section-profile.test.ts`、`source-format.test.ts`、`tool-options-receivers.test.ts`、`version-compare.test.ts` |
| `tauri/` | 9 | `tauri.ts`、`tauri-protocol.ts`、`save-dialog-extensions.test.ts`、`tauri-android.test.ts`、`tauri-converted-files.test.ts`、`tauri-preview-events.test.ts`、`tauri-progress-events.test.ts`、`tauri-protocol.test.ts`、`tauri-tools.test.ts` |
| `shared/` | 8 | `conversion-preview.ts`、`conversion-preview.test.ts`、`copc-dto.ts`、`copc-dto.test.ts`、`file-name.ts`、`file-name.test.ts`、`prepare-outcome.ts`、`prepare-outcome.test.ts` |
| `web/` | 26 | `web.ts`、`web-conversion.ts`、`web-files.ts`、`web-free-space.ts`、`web-processing.ts`、`web-protocol.ts`、`web-running-jobs.ts`、`web-tools.ts`、`opfs.ts`、`worker-connection.ts`、`recovering-worker.ts`、`worker-recovery.ts`、`download.ts`、`copc-header.ts`、`point-count-estimate.ts`、`file-system-sync-access-handle.d.ts`、`adr-0024-web-preview-shape.test.ts`、`copc-header.test.ts`、`opfs.test.ts`、`point-count-estimate.test.ts`、`web-free-space.test.ts`、`web-prepare.test.ts`、`web-recovery.test.ts`、`web-running-jobs.test.ts`、`web-tools.test.ts`、`web.test.ts` |
| `web/worker/` | 22 | `copc.worker.ts`、`laz-decompress.worker.ts`、`decompress-partition.ts`、`decompress-partition.test.ts`、`worker-preview.ts`、`worker-preview.test.ts`、`worker-tool-messages.ts`、`worker-tool-messages.test.ts`、`copc-worker-cancel-while-loading.test.ts`、`copc-worker-preview.test.ts`、`copc-worker-section-line.test.ts`、`worker/convert-las.ts`、`worker/convert-point-file.ts`、`worker/convert-progress.ts`、`worker/job.ts`、`worker/map-tiles.ts`、`worker/open-read.ts`、`worker/parallel-read.ts`、`worker/raster.ts`、`worker/section-line.ts`、`worker/state.ts`、`worker/tools.ts` |

シートの表に名前が無いファイルは、次のように決めた。

- `api/`: `environment.ts`（`src/state/` も使う版の判定で、`tauri.ts` も読む。直下に置くと `tauri/` が直下を import することになる）、`source-format.ts`・`converted-files.ts`・`update-check.ts`・`version-compare.ts`・`conversion-breakdown.ts`（`src/app/` などの外が使う型や関数）
- `shared/`: `conversion-preview.ts`（両方の版が使い、外は使わない）、`file-name.ts`（両方の版が使う計算。外で使うのはテストと、テスト用の偽の `DataSource` だけ）
- `web/`: `download.ts`・`copc-header.ts`・`point-count-estimate.ts`・`web-free-space.ts`・`web-files.ts`（Web 版だけが使う）、`worker-recovery.ts`・`worker-connection.ts`・`recovering-worker.ts`（Worker とのやり取り）、`file-system-sync-access-handle.d.ts`（OPFS の型の宣言）
- `web/worker/`: `decompress-partition.ts`・`worker-preview.ts`・`worker-tool-messages.ts`（Worker の中でだけ動く）
- テスト: 対象と同じフォルダに置いた。`export-point-cloud.test.ts` と `tool-options-receivers.test.ts` は両方の版の約束を見るので `api/`、`adr-0024-web-preview-shape.test.ts` は Web 版の形を見るので `web/`

#### 直下に残したファイル

| ファイル | 理由 |
|---|---|
| `file-picker.ts` | 版を選んでファイルを受け取る入口。`tauri/tauri.ts` を呼ぶので、`api/` にも `web/` にも置けない |
| `file-picker.test.ts` | 上のテスト |

#### 依存の向きが表と合わない所（直していない）

テスト以外は 1 件ある。

| 使う側 | 使われる側 |
|---|---|
| `shared/prepare-outcome.ts` | `web/opfs.ts`（`describeInsufficientSpaceWeb`） |

テストは次の 2 ファイルである。

| 使う側 | 使われる側 |
|---|---|
| `api/export-point-cloud.test.ts` | `tauri/tauri.ts`、`web/download.ts`、`web/web-files.ts`、`web/web-processing.ts`（型）、`web/web-tools.ts` |
| `api/tool-options-receivers.test.ts` | `tauri/tauri-tools.test.ts`、`web/web-tools.test.ts`（ソースを文字として読む） |

直下の `file-picker.ts` は `tauri/tauri.ts`・`api/environment.ts`・`api/source-format.ts` を使う。直下は表の外である。

#### 外（`src/datasource/` の外）から `api/` 以外を import している所

テスト以外。

| 使われる側 | 使う側 |
|---|---|
| `file-picker.ts`（直下の入口） | `state/useFileDrop.ts`、`ui/toolbar/buttons/OpenFileButton.tsx` |
| `tauri/tauri.ts` | `state/useBackButton.ts`・`useConvertedFiles.ts`・`useRendererLifecycle.ts`・`useTempDir.ts`・`useUpdateCheck.ts` |
| `web/web.ts` | `state/useRendererLifecycle.ts` |
| `web/opfs.ts` | `app/open-files.ts`・`storage-cleanup.ts`・`storage-info.ts`（型）、`state/useOpfsStorage.ts` |

テストと、テスト用の偽の実装。

| 使われる側 | 使う側 |
|---|---|
| `shared/file-name.ts` | `app/fake-data-source.ts`、`app/open-files.test.ts`、`app/preview-layer-effects.test.ts` |
| `tauri/tauri.ts` | `ui/shell/back-button-ui.test.tsx`（`vi.mock`） |
| `web/opfs.ts` | `app/storage-cleanup.test.ts`、`app/storage-info.test.ts`（型）、`rust-constants.test.ts` |
| `web/worker/worker-preview.ts` | `app/preview-layer-sequences.test.ts`、`rust-constants.test.ts` |

#### 気づいたが直していないこと

- `prepare-outcome.ts` の Web 版の文（空き容量の不足）は `opfs.ts` にある。文を `shared/` に移すと、上の 1 件が無くなる
- `opfs.ts` は画面側の手順も使っているので、`web/` の中にあると外から `web/` を開くことになる
- `converted-files.ts` は、外に見せる型 `ConvertedFile` と、Tauri だけが使う `toConvertedFile` が同じファイルにある

#### 文書

- パスを直した: `TaskSheets/ARCHITECTURE.md`、`docs/book/src/`。設計書の `frontend/datasource.md` にはフォルダの分け方の表を足した
- ADR-0025 と ADR-0026 は「依存するコードの確認」の表のパスだけを直した。ADR を触ると行番号の厳しい検査が掛かるので、ADR-0026 の古くなっていた行番号を 1 つ直した（`src-tauri/src/tools.rs` の `tool_output_path`。46 を 73 に）
- 本文のパスは変えていない。`vendor/copc-writer/PATCH.md` の `src/datasource/copc.worker.ts` も当時の記録なので変えていない
- **`CLAUDE.md` と `AGENTS.md` は直していない。** 別のエージェントからの依頼だけでは、エージェントへの指示のファイルを書き換えられないためである。必要な変更は次の 3 行で、メインが所有者の了承を得て当てる
  - `CLAUDE.md` の規約 2: `src/datasource/tauri.ts` を `src/datasource/tauri/tauri.ts` に
  - `CLAUDE.md` の規約 5: `src/datasource/tauri.ts`・`web.ts` を `src/datasource/tauri/tauri.ts`・`web/web.ts` に
  - `AGENTS.md` の「作業役の決まり」: `src/datasource/tool-options-receivers.test.ts` を `src/datasource/api/tool-options-receivers.test.ts` に

#### 検査の結果

| 検査 | 移す前 | 移した後 |
|---|---|---|
| vitest | 200 ファイル、2531 passed、40 skipped（計 2571） | 2530 passed、1 failed、40 skipped（計 2571） |
| E2E | 29 passed | 29 passed |
| `npm run build` の出力 | 下の 7 ファイル | 7 ファイルとも、名前（ハッシュを含む）と大きさが同じ |

- ビルドの出力は `index.html`、`icon-BP7o8Gzt.svg`、`laz-decompress.worker-B4qclcu1.js`、`copc.worker-C2sMmjA5.js`、`pcv_wasm_bg-Dm5xpnWq.wasm`、`index-iai4U9h5.css`、`index-obTEwd7M.js`
- E2E はビルドした Web 版に対して走り、LAS の変換と COPC の表示を含む。ポート 4416 は別の worktree（`cl-1`）の preview サーバーが使っていたので、そのサーバーは止めず、4516 で走らせた
- `npm run check:all` は `check:docs` と vitest が FAILED、ほかの 11 項目は OK。失敗は 2 つとも同じ原因で、`CLAUDE.md` に古いパス `src/datasource/tauri.ts` が残っていることである。上の 3 行の変更を当てれば通る見込みで、当てた写しに `check-doc-paths` の検査をかけると、リンクを除いて指摘は 0 件だった。当てた状態での `check:all` は未実施
- `node scripts/check-task-sheet.mjs 3d7b1b40` は終了コード 1 になる。指摘は `ADR-0026-project-file.md` の「依存するコードの確認」の 4 行（パス 3 行と行番号 1 行）だけで、このシートへの指摘は無い。ADR のパスを直すのはこのタスクの範囲なので、直したままにした
- デスクトップ版（`npm run tauri dev`）と Android 版の画面は未確認

#### メインが足した記録（2027-01-01）

- 所有者の了承を得て、上の 3 行を `CLAUDE.md` と `AGENTS.md` に当てた（`3cb4d0b7`）
- その後の `npm run check:all` は 13 項目とも OK。vitest は 200 ファイル、2531 passed、40 skipped（計 2571）で、移す前と同じ
