# EX-1: 選んだ点群を COPC で書き出すボタンを作る

- 日付: 2026-12-29
- 状態: 着手（2026-12-29）
- 関係: [ADR-0018](./ADR-0018-layer-centric-operations.md)、[ADR-0023](./ADR-0023-plugins.md)、[計測の書き出し（GP-1）](./GP-1-geopackage-export.md)、[案件ファイル（ADR-0026）](./ADR-0026-project-file.md)

## 目的

リボンに「書き出す」ボタンを置き、選んだ点群のレイヤーを COPC（`.copc.laz`）で保存できるようにする。デスクトップ版と Web 版の両方で使えるようにする。

所有者の言葉（2026-12-29）: 「いまだにエクスポート用のボタンがないのやばい」

カット、合成、間引き、フィルタ、断面、DTM で作った点群は、いまはどちらの版でも保存できない。デスクトップ版では一時フォルダの `pcv-tools` に残るだけで、画面から取り出せない。変換した COPC も、デスクトップ版では保存できない。

このタスクの後に GP-1 で、同じボタンから計測を GeoPackage で書き出せるようにする。所有者の決定（2026-12-29）で、案件ファイルを開く PJ-3 より先に、EX-1、GP-1 の順に進める。

## 依存するコードの確認

2026-12-29 の `origin/main`（`c766126`）を読んだ。

| 場所 | 識別子 | 前提（読んで確かめたこと） |
|---|---|---|
| `src/plugin-api/index.ts:80` | `LayersApi` | プラグインから分かるのは、点群があるかどうかだけである。選んだレイヤーは分からない |
| `src/plugin-api/index.ts:10` | `RibbonGroup` | 置く場所は `"view"` だけである |
| `src/app/point-cloud-tools.ts:54` | `runTool` | 同時に1つだけ動かす錠（`toolLock`）と、進捗のダイアログを使う |
| `src/state/layers.ts:32` | `ViewerLayer` | `cloudId` が、開いている点群を Rust と Worker に伝える番号である |
| `src-tauri/src/tools.rs:346` | `save_tool_file` | `pcv-tools` の直下のファイルだけを写せる。進捗も中止もない |
| `src-tauri/src/copc_state.rs:98` | `CopcState` | 開いている点群を番号で持つ。元のファイルのパスは持っていない |
| `src/datasource/web.ts:184` | `localFiles` | Web 版では、開いた `File` をキーで持つ。ツールの結果も同じ形で入る |

## 範囲

触ってよいものは次のとおり。

- `src/plugins/export/`（新規）と `src/plugins/builtin.ts`
- `src/plugin-api/index.ts`、`src/core/plugin-host.ts` と、ホストに渡す値を作る箇所
- `src/app/` の書き出しの手順（新規のファイル）と、`src/datasource/` の書き出しの口
- `src/ui/toolbar/Toolbar.tsx`（ボタンの場所）と、進捗のダイアログの文
- `src-tauri/src/` の書き出しのコマンド
- `e2e/`、`CLAUDE.md` の `data-testid` の表、設計書 `docs/book/` の書き出しの説明、ADR-0023 の改訂の節

点群の中身を変える処理は作らない。LAS、LAZ、CSV への変換と、複数のレイヤーをまとめて書き出すことは範囲に入れない。

## 設計

- ボタンはプラグイン `pcv.export` に置く。点群のファイルを写す処理と、進捗、中止、錠はコアに置く。ファイルの読み書きはコアに残すと決めているためである
- プラグインの口には、選んでいるレイヤー（ID、名前、種類）を読むものと、そのレイヤーの書き出しを頼むものだけを足す。書き出せない状態（下見のレイヤーなど）も、ここから分かるようにする
- ボタンを押すと、デスクトップ版は保存先を選ぶダイアログを開き、Web 版はダウンロードを始める。形式は1つなので、形式を選ぶ画面は作らない
- ファイルはそのまま写す。点の値、色、座標系が変わらず、どの点群でも同じ処理になる
- デスクトップ版の Rust のコマンドは、パスではなく開いている点群の番号を受け取る。画面から来た任意のパスを写せないようにするためである
- 写す間は決まった大きさのバッファを使い、進捗を出し、中止できるようにする。10 GB を超える点群では時間がかかるためである
- 保存先と同じフォルダの一時的な名前に書き終えてから、名前を変える。途中で失敗しても、前からあったファイルを失わないようにする
- 口とプラグインを1つの PR にする。`AGENTS.md` は共有面の変更を先に出すとしているが、`CLAUDE.md` は使う物だけを口に足すとしており、使い手のない口だけの PR になる。地図モード（PR #14）も1つの PR で出している。コミットは分ける

`save_tool_file` の「`pcv-tools` の中だけ」という条件を外す案は採らない。画面の不具合で、関係のないファイルを写せるようになる。

## 受け入れ基準

- **AC-1** カットで作ったレイヤーを選び「書き出す」を押すと、Web 版で `.copc.laz` がダウンロードされる。中身は開いているファイルとバイト単位で一致し、開き直すと点数が一致する。E2E で確かめる
- **AC-2** デスクトップ版のコマンドは、開いている点群を選んだ場所へ写し、中身がバイト単位で一致する。Rust のテストで確かめる
- **AC-3** ボタンが押せるのは、選んでいるレイヤーが点群のときだけである。計測、変換中の下見、レイヤーがないときは押せず、理由がツールチップに出る。別のツールが動いているときに押すと、既存のツールと同じ文で断る
- **AC-4** ファイル名の初期値は、レイヤーの名前から作る。名前の末尾の点群の拡張子は1つの `.copc.laz` にまとめる。Windows でファイル名に使えない文字と予約された名前は置き換え、名前が空になるときの既定の名前も決める。PJ-3 でも使うので、独立した関数にしてテストする
- **AC-5** 保存先を選ぶダイアログを閉じたときは、何も書かず、エラーも出さない
- **AC-6** 書き出しの途中で中止または失敗すると、書きかけのファイルが残らず、前からあった同じ名前のファイルも変わらない。エラーは本文のままバナーとログに出る
- **AC-7** 保存先が、書き出す元のファイルと同じときは、書かずにエラーにする。大文字と小文字の違いや `..` を含むパスでも見分ける。開いている別のレイヤーのファイルと同じときも、書かずにエラーにする
- **AC-8** 点群の大きさを 10 倍にしても、写すときのバッファの大きさが変わらない
- **AC-9** 進捗のダイアログは、書き出しに合う文で、割合を表示する。点数の欄や、キャンセルが効かないという説明を出さない
- **AC-10** Android 版ではボタンを押せず、未対応であることがツールチップに出る。`content://` のファイルを写す処理は作らない
- **AC-11** 幅 375px で、ボタンがリボンのほかのボタンと同じ見た目で並ぶ。明るいテーマと暗いテーマのスクリーンショットで確かめる
- **AC-12** `npm run check:all`、`cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings`、Web 版の E2E が通る

## 所有者の確認手順

1. デスクトップ版で点群を開き、一部をカットする
2. カットでできたレイヤーを選び、「書き出す」を押して保存する
3. 保存したファイルをこのアプリで開き直し、点数と色が同じことを見る
4. 同じ操作を Web 版でも行う

## 記録

### 実装の記録 R1

#### 触ったファイル

- ファイル名と書き出しの手順: `src/app/export-file-name.ts`、`export-point-cloud.ts`、`plugin-layers.ts`、`tool-progress-wording.ts`、テスト用の `fake-plugin-layers.ts`
- 読み込みの側: `src/datasource/DataSource.ts`、`tauri.ts`、`web.ts`、`web-tools.ts`、`environment.ts`
- Rust: `src-tauri/src/export.rs`（新規）、`tools.rs`、`copc_state.rs`、`lib.rs`、`src-tauri/Cargo.toml`（`same-file` を足した）
- 口とホスト: `src/plugin-api/index.ts`、`src/core/plugin-host.ts`
- プラグインと画面: `src/plugins/export/`、`src/plugins/builtin.ts`、`src/ui/toolbar/Toolbar.tsx`、`src/ui/shell/AppShell.tsx`、`src/ui/tools/ToolProgressDialog.tsx`、`src/ui/status/StatusBar.tsx`
- テストと文書: `e2e/web-tools.spec.ts`、各テスト、`CLAUDE.md` の表、設計書の4ページ、ADR-0023 と ADR-0025 の改訂の節

#### 選んだ方法と、採らなかった案

- 同じファイルかの判定は `same-file` クレートを使う。Windows のファイルの番号を比べるので、大文字と小文字、`..`、ハードリンクのどれでも見分けられる。`canonicalize` した文字列を比べる案は、ハードリンクを見分けられない。標準ライブラリのファイル番号は、安定版の Rust では読めない
- 書き出せるかの判定は、口の `exportSupported()` と `selected().kind` に分けた。Android 版では、レイヤーを選ぶ前から理由を出すためである
- 押せないときのツールチップは、登録するときに決める1つの文にした。状態ごとに差し替える案は `RibbonHandle` に口が増えるので採らなかった
- ボタンは、新しい置き場所 `"file"`（「開く」のすぐ後）に置いた。`"view"` に置くと視点のボタンと並ぶ
- Web 版のダウンロードの前に、`File` の先頭の1バイトを読む。保存領域から消えたファイルは、ここで失敗してエラーの表示が出る。読まずに渡すと、アプリには失敗が分からない
- Web 版では進捗のダイアログを出さない。ダウンロードはブラウザが進めるためである
- ADR-0025 の宣言が変わったので、改訂の節に今の宣言を書き、`adr-0025-shape.test.ts` は最後の宣言を読むように直した

#### 受け入れ基準の要を壊して確かめた

一時的に直して、テストが落ちることを見てから元に戻した。

| 壊し方 | 落ちたテスト |
|---|---|
| 同じファイルかの判定を外す | `export::tests` の4件と `copc_state` の1件 |
| バッファをファイルの大きさにする | `the_copy_buffer_does_not_grow_with_the_file` ほか1件 |
| 書きかけのファイルを消さない | 中止と失敗のテスト4件 |
| 一時ファイルを使わず保存先に直接書く | 7件 |
| Web 版が末尾の1バイトを欠いて渡す | `export-point-cloud.test.ts` の Web の1件と、E2E の書き出しの1件 |
| デスクトップが別の番号を送る | `export-point-cloud.test.ts` のデスクトップの1件 |
| ホストが選択の変化を追わない | `plugin-host-lifecycle.test.ts` と `export-plugin.test.tsx` の各1件 |
| プラグインが書き出しを頼まない | `export-plugin.test.tsx` の1件 |
| 錠を見ない | `export-point-cloud.test.ts` の1件 |

`export_point_cloud` のコマンドの本体（番号からパスを引いて `export_file` に渡し、進捗を送る行）は、`AppHandle` が要るので単体テストがない。`source_path_of` と `export_file` は、開いた点群を使うテストで通している。

#### 画面

`scratchpad` のスクリプトで、幅 375px と 1280px、明るいテーマと暗いテーマを撮った（`C:\Users\Masa1\AppData\Local\Temp\claude\s\644240143969\scratchpad\shots\`）。12 枚のうち 5 枚を開いて見た。「書き出す」はほかのボタンと同じ形で「開く」の右に並び、開く前はグレーで、開いた後は押せる。進捗のダイアログは Web 版では出ないので、撮っていない。文はテストで確かめた。

#### 確かめていないこと

- デスクトップ版の実機の操作（保存先のダイアログ、`.copc.laz` の拡張子の付き方、進捗のダイアログの見た目、中止）
- Android 版の実機（ボタンがグレーで、理由が出ること）。判定は利用者エージェントの文字列を差し替えたテストだけである
- 10 GB を超える点群の書き出し。Web 版の大きいファイルのダウンロードと、10 秒後に URL を捨てても落ちきること
- タッチ操作の端末では、ツールチップが出ない。これはリボンのほかのボタンと同じである
- 書き出しの途中でアプリを閉じると、`pcv-export-*.part` が保存先のフォルダに残る（推定）

#### ほかに気づいたこと

`TaskSheets/ARCHITECTURE.md` のプラグインの節は、MP-1 の時点から口の一覧と組み込みの一覧が古い。今回の範囲に入っていないので直していない。

#### 実行したコマンドと結果

最後のコミット（テストを足したもの）の後で実行した。

| コマンド | 結果 |
|---|---|
| `npm run check:all` | 全項目が OK。vitest は 174 ファイル、2228 件が成功、40 件がスキップ |
| `cargo test --workspace` | 545 件が成功、失敗 0、除外 4 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 終了コード 0 |
| `PCV_E2E_PORT=58913 npm run e2e` | 19 件が成功 |
| `node scripts/check-task-sheet.mjs b4e005b` | `task sheets OK (128 files compared with b4e005b)` |

`cargo test --workspace` と clippy を走らせると、`laz` クレートの警告が 6 件出る。このタスクで直したコードのものではない。

テストを足す前の `npx vitest run` では、`preview-layer-sequences.test.ts` の1件が一度落ちた。単独で走らせると通り、その後の `check:all` でも通った。このファイルは変えていない。負荷による時間切れだと推定する。

#### 配線の変異

`node scripts/wiring-mutations.mjs b4e005b <変えた src のファイル> --tests export plugin tool-progress ToolProgress point-cloud-tools adr-0025 web-tools tauri StatusBar Toolbar AppShell environment` を実行した。全部のテストで回すと時間がかかりすぎるので、テストを絞った。

1回目は 65 件のうち 9 件が残った。テストを足し、要らない行（`export-file-name.ts` の長さの早期リターン）を消した。2回目は `64 mutations, 3 survived` で、残ったのは次の3件である。

- `src/plugins/export/index.ts` の30行目と31行目（`stopFollowingLayers()`、`unsubscribeFromProgram()`）。プラグインを止めると、ホストが購読とリボンをまとめて捨てるので、この2行を消しても動きが変わらない。`pcv.view` と同じ書き方である
- `src/plugins/export/model.ts` の11行目。型の宣言の行で、実行時の動きがない。型の検査が見る
