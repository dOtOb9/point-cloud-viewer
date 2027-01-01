# このリポジトリで作業する Claude へ

点群ビューア（Tauri + React + WebGPU、COPC）。デスクトップ（Windows）・Android・Web（GitHub Pages）の3形態がある。
全体像は設計書 `docs/book/`（公開: https://dotob9.github.io/point-cloud-viewer/book/）、再開時の状態は `TaskSheets/HANDOFF.md`、
決定の理由は `TaskSheets/ADR-*.md` にある。

## 最優先: 所有者が実装を追えること

- 凝った抽象化より、退屈で読めるコードを選ぶ。抽象化を入れるなら理由を書く
- **コード中にコメントを書かない**（Rust・TypeScript・WGSL・スクリプト・設定。所有者の決定 2026-11-17。2026-10-15 の「コメントは英語」を置き換えた）。
  意図はコードから読めるようにする: 名前（関数・変数・定数・型）、小さな関数への切り出し、型、テストの名前で表す。
  コードで表せない「なぜ」（外部の不具合の回避、測った結果の選択）は、タスクシート・ADR に書く。既存のコメントは CM タスク（`TaskSheets/CM-0-no-comments.md`）で消す。
  例外は、道具が読む指示（`eslint-disable-*`・`@ts-expect-error`・`/// <reference>`・`@vitest-environment`・`// @ts-check`・shebang）と、`unsafe` の前の1行の `// SAFETY:` だけ
  （`// @ts-check` は 2026-11-18 に足した。JS のファイルに型の検査をかける指示で、消すと検査が外れる。`@ts-ignore` は例外にしない。`@ts-expect-error` で代わりになり、そちらはエラーが無くなると落ちる。一覧は `scripts/check-comments.mjs` の `TOOL_DIRECTIVES` と揃える）
- **`TaskSheets/` の文書（タスクシート・ADR・ベンチの記録）は日本語**で書く（所有者の決定 2026-10-22。
  2026-10-15 の「英語で書く」を取り消した）。新しく作るファイルは日本語。既存の英語のファイルに追記する節も日本語でよい
  （既存の英語の本文は一度に訳さない）。`TaskSheets/HANDOFF.md` はコーディネーターが管理する
- 設計書（`docs/book/`）・コミットメッセージ・所有者への報告も**日本語**。コード中の名前・テストの名前は英語。画面に出る文（エラーの本文を含む）は日本語で、利用者の目に触れない内部の不変条件の違反の文は英語（2026-11-21 に直した。11-17 の「エラーメッセージは英語」は、画面に出る既存のエラーの本文が日本語であることと合っていなかった）
- 何をしたか、なぜその方法を選んだか、他の案をなぜ採らなかったか、触ったファイル、所有者が自分で確かめる手順を `TaskSheets/` に記録する
- 1コミット1関心事。逐次コミットする（push・PR・main へのマージの流れは `AGENTS.md` の「承認の後: push・CI・Pull Request」。作業役は push しない）

## 正直さ

- **測っていないこと・確かめていないことを「実測した」「確認した」と書かない。** 推測や設計上の見込みは「未検証」「推定」と明記する
- 数値は、実際に実行したコマンドの出力から書く
- 画面・実機（GPU、スマホ、ブラウザ）で確かめられないことは「未確認」と書き、所有者の確認手順を残す
- **テストと CI が緑でも、動くとは限らない。** このプロジェクトでは、緑のまま画面が真っ黒・全ノード読み込み失敗・Web の変換が必ず失敗、が何度も起きている

## 規約（ESLint の `no-restricted-imports` と CI が検査する。詳細は `TaskSheets/ARCHITECTURE.md`）

1. `crates/pcv-core` は Tauri に依存せず、`wasm32-unknown-unknown` でビルドできる
2. Tauri の API パッケージ（`@tauri-apps/` で始まる npm パッケージ）を import してよいのは `src/datasource/tauri/tauri.ts` だけ。
   例外は無い（`@tauri-apps/plugin-opener` も `tauri.ts` から呼ぶ）。検査は `eslint.config.js` のルールで、**import 文（動的 `import()` と型の `import()` を含む）だけを見る**ので、コメントにパッケージ名を書いても落ちない
3. `src/renderer/` は React を import しない。`src/ui/` は `PointCloudRenderer` クラス（`point-cloud-renderer.ts`）を import しない
   （純粋な関数・定数・型、たとえば `screen-project.ts`・`colormap.ts` はよい。操作は `src/app/` の関数を呼ぶ）
5. `src/app/` は React も `src/state/use*` も import しない（`import type` も不可）。`src/datasource/tauri/tauri.ts`・`web/web.ts` も import しない（型も、テストの `vi.mock` も不可。ツールは `DataSource.tools` から呼ぶ。RF-2、ADR-0025）。番号は `ARCHITECTURE.md` に合わせている。4 は検査の対象外

規約 2・3・5 は `npm run lint`（CI の `frontend` ジョブ）が、import の循環は `npm run check:circular`（madge。同じジョブ）が、規約 1 は `invariants` ジョブが検査する。
将来の `src/plugins/**`（ADR-0023）が import してよいのは `src/plugin-api`・自分のフォルダ・`react`・`lucide-react`・`src/ui/kit` だけで、このルールも `eslint.config.js` に入っている（`src/layer-rules.test.ts` がテストする）

## React は表示だけ（`TaskSheets/ADR-0021-thin-react.md`、所有者の決定 2026-10-18）

- React（`src/ui/` の部品）は、状態を表示し、操作されたら `src/app/` の関数を呼ぶだけにする
- 手順のある処理（ファイルを開く・変換・レイヤー・ツール・計測・表示の設定）は、`src/app/` の**普通の関数**に書く。
  `useCallback`・依存配列・ref・`this` を使わず、上から順に読める形にする。読む物・変える物は全部引数（コンテキスト）で受け取る
- **状態は `src/app/` のクラスでない小さなストア**（`{ get, set, subscribe }` を返す関数。`useDisplayUnit.ts` の形）に置き、React は `useSyncExternalStore` で読むだけ
  （所有者の決定 2026-11-16、ADR-0021 の RF-5 の改訂）。手順の関数はコンテキストで受け取ったストアの `get()` で最新を読み、`set()` で変える。ref の箱を新しく作らない。
  既存の `useState`＋ref は触ったところから移す。関数の中に状態を隠し持たない
- **クラスは、長く生きる資源を持つものだけ**（WebGPU の `PointCloudRenderer`、Worker の `WebSource`）。手順や画面の状態をクラスにしない（所有者の決定 2026-10-18。副作用を見えるようにするため）
- `src/ui/` は `src/app/` の関数を直接呼ぶ（`openFiles(fileOpenContext, items)`）。F12 で本体に飛べるようにするため
- **新しいロジックをフックに足さない。** 既存のフックは、1関心ごとずつ `src/app/` へ移す（R12・R13 から）

## エラー処理（`TaskSheets/ADR-0015-error-handling-incremental.md`）

**触ったコードとその周りに当てはめる。** 全体を一度に直す作業はしない。

- 触った関数では `unwrap`・`expect`・`panic!` など panic しうる書き方を `Result` に直す（テストは対象外）
- wasm で使われるクレート（`crates/pcv-core`・`crates/pcv-wasm`・`vendor/copc-writer` など）では、
  ブラウザで panic する標準ライブラリの機能（`std::time::Instant::now`・`SystemTime::now` など）を使わない
- Rust を呼ぶ入口（`pcv://`、Tauri のコマンド、Web の Worker）で panic を受け止め、エラーとして画面に流す
- エラーは黙って捨てず、既存のエラー表示（ADR-0011 のバナーとログ）に本文のまま出す

## 機能の向き（`TaskSheets/ADR-0018-layer-centric-operations.md`）

点群に対する機能は「**選んだレイヤーから、新しいレイヤーを作る**」形に揃える。元のレイヤーは書き換えない。
着色・EDL などの表示の設定は対象外。

## 機能はプラグインで作る（`TaskSheets/ADR-0023-plugins.md`、所有者の決定 2026-12-29）

- 新しい機能は `src/plugins/` のプラグインとして作る
- プラグインにするのは、独自の状態か画面を持つ機能（計測、カット・断面、DTM、ラスタ化など）。ボタンとダイアログからコアの処理を呼ぶだけの機能（合成、間引き・フィルタ）は移さない
- 足したい機能の元になる処理がアプリ側（`src/app/`・`src/state/`・`src/ui/`）にあるときは、先にその処理をプラグインに移す。移すのは、足す機能に要る分だけにする
- 移す PR と機能を足す PR は分ける。移す PR では動きを変えない
- `src/plugin-api` の口は、使う物だけを足す
- 対象外: 描画（`src/renderer/`）、ファイルの読み込み（`src/datasource/`）、Rust の計算、レイヤーの一覧、画面の枠。これらはコアに置き、プラグインは口を通して使う
- 移す対象の機能の不具合は、先にプラグインに移してから直す（所有者の決定 2027-01-01）。公開済みの版で利用者が困っているものと、原因がコアにあるものは、移さずに直す。移す PR と直す PR は分ける

## メモリ

- 変換・読み込みでは、**メモリが点数に比例しないこと**を守る（数億点を扱う。M4-1・M4-6・M4-7・M4-9 で同じ問題を何度も直している）
- 新しく大きなデータを扱う処理を書いたら、抱える量に上限があることをテストで確かめる

## E2E テストが使う ID は残すこと

`playwright.config.ts`・`e2e/web-conversion.spec.ts`（[ADR-0016](./TaskSheets/ADR-0016-e2e-web-conversion.md)）が、
Web版の変換の流れを実ブラウザで確かめるのに次の`data-testid`を使っている。
`e2e/web-view-button.spec.ts`（CM-F14）は、点群を開いた後に視点のボタンが押せ、視点を選ぶとステータスが変わることを確かめるのに使っている。
`e2e/web-map-mode.spec.ts`（MP-1）は、地図モードに入って元の視点に戻れることと、許可するまで地理院のサーバーに要求を出さず、許可した後に地図が描かれることを確かめる（地図の画像は偽物で、サーバーには接続しない）。
`e2e/web-tools.spec.ts`（RF-10）は、間引き・フィルタ・合成・カット・断面・DTM・ラスタ化が Web 版で最後まで動くことを確かめる。
`e2e/web-tools.spec.ts` は、カットで作ったレイヤーを「書き出す」でダウンロードし、中身と開き直したときの点数を確かめる（EX-1）。
`e2e/web-worker-recovery.spec.ts`（RF-9）は、Worker のスクリプトの読み込みに1回失敗しても点群が開けることを確かめる（ファイル名が `copc.worker` で始まることを使っている）。
`e2e/web-broken-file.spec.ts`（LZ-2）は、壊れた LAS を開くと理由が出て、続けて正しい LAS を開けることを確かめる（エラーのダイアログの「LAS/LAZ が壊れています」と「閉じる」を使っている）。
これらのテストは、変換の後に出るダイアログを `data-testid` でなく役割と文言（`role="dialog"` の見出し「変換が完了しました」と「閉じる」のボタン）で探して閉じるので、その文言を変えるときも E2E を一緒に直す。
UIを作り直すときも、同じ役割の要素にこれらの`data-testid`を付け直すこと
（クラス名やDOM構造を変えるだけなら問題ない）。削る場合は、E2E側も必ず一緒に直す。

| `data-testid` | 場所（現在） | 役割 |
|---|---|---|
| `open-button` | `src/ui/toolbar/buttons/OpenFileButton.tsx` | 開くボタン。E2E はこれを押して `filechooser` でファイルを渡す |
| `conversion-breakdown` | `src/ui/layers/ConversionBreakdownPanel.tsx` | 変換完了後の「変換の内訳」パネル。表示を待つ |
| `download-link` | `src/ui/layers/LayerInfoSection.tsx` | 変換したCOPCのダウンロードリンク（`<a>`） |
| `viewer-error` | `src/ui/layers/LayerInfoSection.tsx` | エラーメッセージの`<p>`。無いことを確かめる |
| `export-button` | `src/plugins/export/index.ts`（リボンの `RibbonItem.testId`） | 書き出すボタン。開く前は押せないことと、押すと開いている点群がダウンロードされることを確かめる |
| `view-button` | `src/plugins/view/index.ts`（リボンの `RibbonItem.testId`。`src/ui/plugins/PluginRibbonItems.tsx` が付ける） | 視点のボタン。開く前は押せず、開いた後に押せることを確かめる |
| `view-presets` | `src/plugins/view/view/ViewDialogBody.tsx` | 視点のダイアログの、視点のボタンの並び。表示を待つ |
| `view-preset-top` | `src/plugins/view/view/ViewDialogBody.tsx`（`view-preset-${id}`） | 「上」の視点のボタン。押して `aria-pressed` を見る |
| `view-status` | `src/plugins/view/view/ViewStatus.tsx` | ステータスバーの視点の文。視点を選んだ後に変わることを確かめる |
| `map-mode-button` | `src/plugins/map/view/MapModeButton.tsx` | 左下の、地図と 3D を切り替えるボタン。押して読み上げ用の名前と画像が変わることを見る |
| `sketch-2d`・`sketch-3d` | `src/plugins/map/view/ViewSketch.tsx` | 切り替えボタンの「2D」「3D」の絵。押した後に絵が替わることを見る |
| `map-permission-allow`・`map-permission-deny` | `src/plugins/map/view/PermissionCard.tsx` | 地理院地図の通信を許可する・しないボタン |
| `background-button` | `src/ui/plugins/PluginBackgrounds.tsx` | 「背景」の欄の「地理院地図」のボタン。E2E はスイッチを読み上げ用の名前「地理院地図を表示」で探す |
| `map-credit`・`map-notice` | `src/plugins/map/view/BackgroundCredit.tsx` | 地図の出典と、地図を重ねられない理由の文 |
| `layer-row` | `src/ui/layers/LayerList.tsx` | レイヤー欄の1行。ツールの後に数が増え、新しい行が `aria-selected` になることを見る |
| `layer-class-row` | `src/ui/layers/LayerClassList.tsx` | 分類ごとの子の行。チェックを外すとその分類の点が隠れる。`layer-row` の数には入らない |
| `layer-classes-toggle` | `src/ui/layers/LayerList.tsx` | 親の行の、子の行を開く・閉じるボタン |
| `layer-hidden-classes-badge` | `src/ui/layers/LayerList.tsx` | 分類を隠しているときに親の行に出る「一部非表示」 |
| `layer-class-only` | `src/ui/layers/LayerClassList.tsx` | 分類の行の「これだけ」のボタン。幅の狭い画面で、指で押せる高さがあることを見る |
| `hidden-classes-note` | `src/ui/layers/LayerClassList.tsx` | ツールと書き出しが隠した分類の点も対象にする、という文。分類の行を開いている間と、隠している間に出ることを見る |
| `layer-point-count` | `src/ui/layers/LayerInfoSection.tsx` | 選んだレイヤーの点数。ツールの前後で比べる |
| `thin-button`・`filter-button`・`merge-button`・`cut-button`・`section-button`・`raster-button` | `src/ui/toolbar/buttons/` | ツールのボタン |
| `dtm-button` | `src/plugins/dtm/index.ts`（リボンの `RibbonItem.testId`） | DTM のボタン |
| `thin-size`・`thin-confirm`・`filter-radius`・`filter-min-neighbors`・`filter-confirm`・`section-thickness`・`section-confirm` | `src/ui/tools/` の各ダイアログ | ツールの入力欄と実行のボタン |
| `dtm-confirm` | `src/plugins/dtm/view/DtmDialogFooter.tsx` | DTM のダイアログの実行のボタン |
| `raster-canvas`・`raster-preview-error`・`raster-export`・`raster-download-link` | `src/ui/tools/RasterWindow.tsx` | ラスタ化のプレビュー・そのエラー・書き出し・GeoTIFF のリンク |
| `dtm-info` | `src/ui/layers/DtmInfoSection.tsx` | DTM の結果の欄 |
| `layer-tool-hud`・`layer-tool-overlay` | `src/ui/tools/LayerToolOverlay.tsx` | 断面の線を引いている間の案内（「点がありません」）と、取れた点の丸 |
| `section-panel`・`section-export-csv` | `src/ui/section/SectionPanel.tsx` | 断面のパネルと、断面線ができると出る CSV のボタン |

## 守ること

- 秘密鍵・キーストア・パスワード、点群データ（`*.laz`・`*.copc.laz`・`*.pcd`・`/data`）は**コミットしない**
- タグ・Release は、所有者かコーディネーターに頼まれたときだけ作る
- `TaskSheets/HANDOFF.md` はコーディネーターが更新する。エージェントは触らない
- 外部のリポジトリ（上流のクレートなど）への提案・Issue・PR はしない

## エージェントとしての作業の手順

- 作業は作業ブランチ（または worktree）で行い、`main` と `develop` に直接 push しない。作業ブランチは `develop` から切り、PR も `develop` に出す（`main` は公開した版。リリースと公開した版の急ぎの直しは別で、`AGENTS.md` の「ブランチとリリース」に従う。所有者の決定 2027-01-01）。始める前にベースのブランチを `git fetch origin` で最新にする。
  push する前に `git diff origin/develop --stat` で自分の差分だけか確かめる（push はメイン＝所有者と話しているセッションがする）
- **`git stash` は使わない**（他のセッションと共有されている）。退避は一時コミットで
- 10分以上かかりうるコマンド（大きなビルド、数億点の変換、CI の完了待ち）は `run_in_background` で走らせる。返らないと中断される
- 時間を測る計測は、プロセスを **P コアに固定して**走らせる（`ProcessorAffinity = 0xFFF`。この PC の i5-14600K の値）。
  そのままだと Windows が E コアに回し、同じ処理が3〜4倍遅くなる（`TaskSheets/BENCH-measurement-cores.md`）
- E2E/画面確認で preview サーバーを立てるときは `PCV_E2E_PORT` で空いているポートを使い、終わったら自分が立てたプロセスだけを止める（コマンドラインを確かめてから）。全 node/cmd/chrome の一括終了は禁止（理由と使い方は ADR-0016）
- 点群データは worktree に無い（gitignore）。`C:\rust\point-cloud-viewer\data\` を絶対パスで読む
- `yomiyasu` の検査のスクリプトは、このリポジトリの Python で動かす。スキルの手順の `python3` を `uv run --project tools/yomiyasu python` に読み替える
  （スクリプトはスキルのフォルダの絶対パスで指定する）。Python の設定と `.venv` は `tools/yomiyasu/` にまとめ、ルートには置かない。PC 全体の Python には頼らない
- コミットメッセージの1行目は「絵文字 + 種類 + 本文」にする（所有者の決定 2026-10-17。それより前のコミットは書き換えない）。
  例: `♻️ refactor: 中継するだけの App を消す`。種類と絵文字は次の対応に揃える。scope を付けるときは `📝 docs(book): ...`
  | 種類 | 絵文字 | | 種類 | 絵文字 |
  |---|---|---|---|---|
  | `feat` | ✨ | | `docs` | 📝 |
  | `fix` | 🐛 | | `chore` | 🔧 |
  | `refactor` | ♻️ | | `test` | ✅ |
  | `style` | 🎨 | | `build` | 📦 |
- コミットメッセージの末尾に、ハーネスが指定する `Co-Authored-By` の行を付ける
- 画面の見た目に関わる PR では、本文にスクリーンショットを載せる（所有者の決定 2026-12-31）。不具合の直しでは、直す前と後を並べる。
  実機で撮った画像は `pr-screenshots` ブランチの `device-pr-<番号>/` に置き、コミットのハッシュを含む URL で参照する。画像は公開されるので、通知や個人の情報を塗りつぶしてから置く
- 利用者や所有者が気づく変更の PR には、次の版の説明文に使うメモと画像を `docs/releases/next/` に入れる（書き方は同じフォルダの `README.md`）
- 終わったら、実行したコマンドとその出力（テスト結果、CI・Pages の run id）、確かめていないこと、所有者の確認手順を添えて報告する
