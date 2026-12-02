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

### 実装の記録 R1（作業役、2026-12-01〜02）

#### 何をしたか

- `DataSource` に `readonly tools: PointCloudToolBackend` を足し、`src/app/` のツール・保存・キャンセルをすべて `source.tools.<口>` から呼ぶ形にした。形・名前の一覧・採らなかった案は [ADR-0025](./ADR-0025-tools-in-datasource.md)
- `TauriSource.tools` は `tauri.ts` の自由関数を並べたオブジェクト（`TAURI_TOOLS`）、`WebSource.tools` は今のメソッドを呼ぶだけのオブジェクト（`webToolsOf`）。中身の処理は変えていない
- `ToolOptions` に `isMobile?` を足し、`src/app/` は `toolOptionsFor` で `tempDir`・`isMobile`・`onProgress` を全部渡す。Web は `isMobile`（結合だけ）、デスクトップは `tempDir` だけを読む
- 保存: GeoTIFF は `chooseGeoTiffDestination` → `exportRasterGeoTiff(…, destination, …)` の 2 つの口。DTM のファイルは `saveDtmFile`、断面線の CSV・DXF は `saveText` の 1 つの口
- `startDownload` を `src/app/download.ts` から `src/datasource/download.ts` に移した（Web の口がダウンロードを始めるため）
- `open-files.ts` が `tauri.ts` の `reportToBackendConsole` を直接 import していた（AC-2 の対象）ので、`DataSource.reportToBackendConsole` を足した。ツールではないので `tools` には入れていない。`isToolRunning`・`toolLock` には触っていない
- `eslint.config.js` に `PLATFORM_SOURCES` を足した。AC-2 は「テスト以外」だが、AC-5 と合わせてテストにも当て、テストでは `vi.mock`・`vi.doMock` での差し替えも落とす
- 偽の `DataSource` は `src/app/fake-data-source.ts` の `fakeDataSource(tools)`。渡されなかった口を呼ぶと投げる

#### コミット（1 ツールずつ。AC-8）

| コミット | 中身 |
|---|---|
| 6a6e427 | `startDownload` を `src/datasource` に移す（下ごしらえ） |
| c627709 | 抽出（`extractToCopc`）。`PointCloudToolBackend`・`fakeDataSource` を作った |
| 885bd82 | 断面線（`computeSectionLine`） |
| 943639a | 結合（`mergeCopcs`）と `ToolOptions.isMobile`・`toolOptionsFor` |
| 7706e0d | キャンセル（`cancel`） |
| bbbe00d | 間引き（`thinCopc`） |
| 360c056 | フィルタ（`filterCopc`） |
| ec5b643 | DTM（`dtmCopc`・`saveDtmFile`） |
| 9d83d3f | 断面図の点（`readSectionProfile`） |
| 8bfd605 | ラスタのプレビュー（`openRasterPreview`・`renderRasterPreview`・`closeRasterPreview`） |
| 6c0f910 | GeoTIFF の書き出し（`chooseGeoTiffDestination`・`exportRasterGeoTiff`） |
| 15b6bae | 断面線の CSV・DXF（`saveText`） |
| 465631a | 開いたファイルの診断ログ（`DataSource.reportToBackendConsole`） |
| d34262b | ESLint の規則と `src/layer-rules.test.ts`（AC-2） |
| 9268bd6 | ADR-0025・ADR-0001 の改訂・ARCHITECTURE.md・`src/datasource/adr-0025-shape.test.ts` |

各コミットで `npm run typecheck`・`npx vitest run src/app src/datasource`・`npx eslint src/app src/datasource` を通してからコミットした。

#### 消した・書き換えたテストの行き先（AC-5）

テストの名前が変わらず、`tauri.X` を偽の `DataSource` の `tools.X` に替えただけのもの（`point-cloud-tools.test.ts` の抽出・断面線・結合、`thin-filter-tools.test.ts` 全部、`dtm-tools.test.ts` の `makeDtm`、`section-view.test.ts` 全部、`raster-window.test.ts` のプレビュー）は表に入れていない。

| 元のテスト（ファイル: 名前） | 行き先 |
|---|---|
| `point-cloud-tools.test.ts`: "calls the shared cancel command on desktop" | `point-cloud-tools.test.ts` "asks the data source's tools to cancel"（`src/app` が口を呼ぶ）＋ `src/datasource/tauri-tools.test.ts` "reaches the cancel command shared with conversion"（`cancel_las_conversion` に届く）。Web は `web-tools.test.ts` "sends the Worker's cancel for the running tool" を足した |
| `dtm-tools.test.ts`: "copies the file where the user chose" | `tauri-tools.test.ts` 同じ名前（ダイアログ → `save_tool_file`）＋ `dtm-tools.test.ts` "hands the file and its kind to the data source" |
| `dtm-tools.test.ts`: "uses the LandXML dialog for LandXML" | `tauri-tools.test.ts` 同じ名前 |
| `dtm-tools.test.ts`: "does nothing when the dialog is closed" | `tauri-tools.test.ts` "copies nothing when the dialog is closed" |
| `dtm-tools.test.ts`: "a failed copy goes to the error log" | 同じ名前のまま（偽の `saveDtmFile` が投げる） |
| `raster-window.test.ts`: "asks where to save, exports with the preview's range, and copies the file there" | `raster-window.test.ts` "asks for the destination first, then exports with the preview's range to that destination"（呼ぶ順番も `invocationCallOrder` で確かめる）＋ `tauri-tools.test.ts` "asks where to save with the save dialog"・"writes the GeoTIFF first, then copies it to the chosen file" |
| `raster-window.test.ts`: "does nothing when the save dialog is closed" | `raster-window.test.ts` "runs nothing and shows no progress when the destination is not chosen"（書き出しを呼ばない・進捗なし・ロックを取らない）＋ `tauri-tools.test.ts` "gives no destination when the dialog is closed" |
| `raster-window.test.ts`: "reports a failure and a cancel, and frees the tool lock" の `saveToolFile` を呼ばないこと | `tauri-tools.test.ts` "copies nothing when writing fails"。テストの残りは同じ名前のまま |
| `raster-window.test.ts` の `describe("exportRaster (desktop)")` | `describe("exportRaster")`（プラットフォームを知らなくなったため） |
| `section-export.test.ts`: "does nothing for a layer without a line" | 同じ名前（`tools.saveText` を呼ばない） |
| `section-export.test.ts`: "asks where to save and writes the CSV on the desktop" | `section-export.test.ts` "hands the CSV text, the file name and the format to the data source" ＋ `tauri-tools.test.ts` "asks where to save and writes the text there" |
| `section-export.test.ts`: "writes nothing when the dialog is closed" | `tauri-tools.test.ts` 同じ名前 |
| `section-export.test.ts`: "reports a failure to write" | 同じ名前のまま ＋ `tauri-tools.test.ts` "passes a failure to write on to the caller" |
| `section-export.test.ts`: "downloads on the Web without asking" | `web-tools.test.ts` "downloads the text without asking, and frees the URL later"（ダイアログを呼ばない・10 秒後に URL を放す・MIME） |
| `open-files.test.ts` の `vi.mock("../datasource/tauri")` | 偽の source の `reportToBackendConsole`。"tells the data source's backend console what was opened" を足した |

足したテスト: 進捗の値（"hands the temp folder to the data source and shows the tool's progress as it comes"・DTM の "shows the progress as a percentage"・ラスタの "shows the export's progress as it comes"）、`isMobile`・`tempDir` の受け渡し（"hands both platform-only values (isMobile and the temp folder) to the merge of the data source"（R2 で名前を直した。監査 R1 F-2））、Web の保存の順番（`web-tools.test.ts` "starts the download only after the export has finished"・"chooses the download without asking"・`saveDtmFile`）、`src/datasource/adr-0025-shape.test.ts`。

#### 今と変わった所（画面の操作からは届かない道だけ）

- `cancelTool`・`exportSectionLine`・`saveDtmFile` は、`DataSource` がまだ無いときに何もしない。前はデスクトップの道（`cancelLasConversion`・保存のダイアログ）に進んだ。点群のレイヤーも断面・DTM のレイヤーも `DataSource` を作った後にしかできないので、画面からは届かない
- Web の `tools.saveDtmFile` は `downloadUrl` のダウンロードを始める。今の画面（`DtmInfoSection.tsx`）は Web ではリンクを出し、このボタンを出さないので呼ばれない
- Web の GeoTIFF は、前は保存先を選ばずに同期でロックを取ったが、今は `await chooseGeoTiffDestination()`（すぐ解決する）の後に取る。監査役が試した結果（R1 の監査 F-4）: 別のタスクから来る 2 回目のクリックは「別の点群ツールを実行中です」で断られる。同じタスクの中で `exportRaster` を 2 回呼ぶと 2 回走るが、画面からは届かない（書き出しの間はボタンが無効になるため）

#### ADR の突き合わせ（AC-7）

- `grep -n "DataSource\|WebSource\|TauriSource\|instanceof" TaskSheets/ADR-*.md` で当たった ADR: 0001・0012・0020・0021・0022・0023
- ADR-0001: `HttpSource` と「UI は DataSource しか知らない」が実際と違ったので、末尾に「改訂（RF-2、2026-12-01）」を足した
- ADR-0012: `WebSource` は `DataSource` の Web 版の実装で、Worker との仲介。Web の口は今のメソッドを呼ぶだけで、Worker と `web-protocol.ts` は変えていない。食い違わないので改訂は書いていない
- ADR-0020: 39 行目の「`useConversionSession.ts`・`usePointCloudTools.ts` の残りの `instanceof WebSource`」は 10 月時点の記述（今の `src/state` に `instanceof` は 0 件）。RF-2 の決定と食い違う文ではないので触っていない
- ADR-0021: クラスは `WebSource`・`TauriSource` だけ。食い違わない
- ADR-0022: Effect の I/O は `DataSource`。食い違わない
- ADR-0023: 40 行目の `tools: ToolApi`（「DataSource のツール、RF-2 の後」）はプラグインの API で、RF-2 は変えない。食い違わない（並行の CM-F14 が触るので、ADR-0023 には書いていない）

#### 画面（AC-9）

Web 版（`npx vite --port 5391 --strictPort`、作業ツリーの dev サーバー）で、`autzen-classified.copc.laz` を開き、ラスタのプレビュー → 間引き → 断面（2 点を引いて抽出、断面線の計算、断面図）を 1 回ずつ動かし、375px と 1280px で撮った（台本は scratchpad の `rf2-shots.mjs`。`scripts/ui-shots.mjs` はクリックだけで断面の 2 点を引けないため、同じ起動の仕方で Playwright の台本を書いた）。
作業の前と後の画像（どれも `C:\Users\<利用者名>\AppData\Local\Temp\claude\…\scratchpad\` の下。各フォルダに 375px と 1280px が 4 枚ずつ）:

- `before`: 作業を始める前の作業ツリー（17b4864）、ポート 5391
- `before2`: 17b4864 を別の作業ツリーに取り出し、ポート 5392 で撮り直したもの（下の 375px の断面の差を確かめるため。撮った後に、その作業ツリーとサーバーは消した）
- `after`・`after2`: 8b04e48、ポート 5391（2 回）
- 17b4864・8b04e48 は、R2 で main（dedaad9）の上に付け直す前のハッシュ。付け直した後は 9b69000・9268bd6 で、`git diff --stat 17b4864 9b69000 -- src` と `git diff --stat 8b04e48 9268bd6 -- src` はどちらも main から来た `src/app/tea.test.ts` だけ

画面の所見:

- ラスタのプレビュー（`*-1-raster-preview.png`）: 前後で同じ。ダイアログの配置・プレビューの画像・「書き出すセルの数」の文が同じ
- 間引き（`*-2-thin.png`）: 前後とも「間引き - autzen-classified.copc.laz」ができ、元のレイヤーが隠れる。点数 10,249,491。375px の表示点数 668,942 も同じ
- 断面（`*-3-section.png`。2 点を引いて抽出 → 断面線の計算 → 断面図）: 1280px は前後とも「断面 - 間引き - …」が 5,674 点、バウンディングボックスも同じで、断面図と断面線が出る。
  375px は `before` だけ 4,088 点（線の長さ約 500）で、`before2`・`after`・`after2` は 3 回とも 1,684 点（約 200）。変更前のコードの `before2` でも 1,684 点なので、差は変更によるものではなく、最初の 1 回だけクリックで拾った点が違ったため（推定。ピックはツールより前の段階で、RF-2 は触っていない）
- 進捗のダイアログ（「点群ツールを実行中」）は、間引きの途中で出る（前の撮影の途中の画像で見た。後の撮影は台本が終わりを待つので、途中の画像は残っていない）
- コンソールのエラーは、どの回もどちらの幅も 0 件
- 1 回目の `after` の 1280px の断面は、撮影中にこのシートを書いたため dev サーバーが読み直し、レイヤーが消えて失敗した。シートを触らずに撮り直したのが今の `after`

Web の GeoTIFF の書き出し（ダウンロード）・断面線の CSV・DXF・DTM・結合・フィルタ・キャンセルは、画面では動かしていない（**未確認**。単体テストだけ）。

#### デスクトップ（Tauri）: 未確認。所有者の確認手順

`npm run tauri dev` で起動し、`autzen-classified.copc.laz` を開いて次を 1 回ずつ:

1. カット（多角形で抽出）: 新しいレイヤー「カット - …」ができ、元が隠れる。進捗のダイアログが出て消える
2. 間引き: 「間引き - …」ができる。途中でキャンセルを押すと「間引き（…）をキャンセルしました」が出る
3. DTM: 「地表 - …」ができ、レイヤー情報の「保存…」で GeoTIFF の保存のダイアログが出る。ダイアログで取り消すと何も起きない（エラーも出ない）。保存すると選んだ所にファイルができる
4. ラスタ化: プレビューが出る。「書き出す」で保存のダイアログが**先に**出る。取り消すと進捗のダイアログも出ず何も起きない。保存すると進捗の後に、選んだ所に `.tif` ができる
5. 断面: 2 点を引いて断面を作ると断面図が出る。断面図の「CSV」「DXF」で保存のダイアログが出る。取り消すと何も起きない。保存すると選んだ所にファイルができる
6. 一時フォルダを設定で変えた後に間引きをして、その一時フォルダが使われる（`tempDir` が届く）

#### 実行したコマンドと結果（R1 の最後、付け直す前の 8b04e48 の上。付け直した後は 9268bd6）

- `npm run check:all`（`CARGO_TARGET_DIR=C:/workspace/pcv-cargo-target`）: typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths・vitest・cargo fmt (workspace)・cargo clippy (workspace)・cargo fmt (vendor/copc-writer) がすべて OK。vitest は 117 files・1517 tests passed
- `PCV_E2E_PORT=4391 npx playwright test`: 6 passed（30.6s）。終わった後に 4391 で待ち受けるプロセスが無いことを確かめた
- AC-1: `git grep -n "instanceof WebSource\|instanceof TauriSource" -- src/app src/state src/ui src/plugins src/core` → 0 件（テスト以外の `src` 全体でも 0 件。付け直す前の 17b4864（今の 9b69000）では 14 件）
- AC-2: `git grep -n 'datasource/tauri\|datasource/web"' -- src/app` → 0 件。規則を外すと `src/layer-rules.test.ts` が 253 件中 42 件落ち、17b4864（今の 9b69000）の `src/app` の 5 ファイル・テスト 7 ファイルはどれも `npx eslint --stdin` が落ちる
- AC-7: `npm run check:docs` → "ADRs OK (2 checked)"。`src/datasource/adr-0025-shape.test.ts` は、ADR の「口の一覧:」から `cancel` を消すと 1 件、`DataSource.ts` に口を 1 つ足すと 2 件落ちることを確かめてから戻した
- 作業中に決まりが変わっていないか: `git log 17b4864..HEAD --oneline -- CLAUDE.md AGENTS.md "TaskSheets/ADR-*.md"` は自分の 8b04e48（今の 9268bd6）だけ。`git fetch` の後、`origin/main` に新しいコミットは無い

### 実装の記録 R2・RP R1（作業役、2026-12-02）

- main（dedaad9、CM-F14 が入った）の上に `git rebase origin/main` で付け直した。ぶつかりは無かった。付け直した後のシートのコミット 9b69000 を新しい base にした。上の R1 の表と ADR のハッシュは新しいものに直した
- F-1（should）: 規則を規約 5 にそろえた（de7b281）。`CLAUDE.md` の規約 5 の行、設計書 `docs/book/src/conventions.md` の規約 5 の「CI での検査」、`ARCHITECTURE.md` の規約 5（規約 2 の下から移した）に同じ旨を書いた。
  設計書の `docs/book/src/frontend/datasource.md` も、`DataSource` の宣言と点群ツールの口が古かったので直した。
  AGENTS.md の「古くなった事実を直すとき」に従い、`docs/`・`TaskSheets/ARCHITECTURE.md`・`CLAUDE.md` を grep した語と件数（直した後）: 「規約 5」1・「規約5」2・「規約 2・3・5」2・「規約2・3・5」3・「Rules 2, 3 and 5」1。
  当たった所はどれも規約 5 の中身（React・フック）か、検査するジョブの話で、今回の規則と食い違う文は無い。新しい文にはジョブ名を書いていない（`book-ci-facts.test.mjs` の突き合わせの対象にしないため）
- F-2（should）: `web-tools.test.ts` に "puts isMobile: true into the Worker's merge request" ほか 1 件を足した（1f0df65）。`WebSource.mergeCopcs` が `false` を送る形に一時的に変えると落ちることを確かめてから戻した。テスト名を "hands both platform-only values (isMobile and the temp folder) to the merge of the data source" に直した
- F-3（should）: `eslint.config.js` で、式の無いテンプレートリテラルを文字列と同じに見る（層の規則の全部）、`vi.mock`・`vi.doMock`・`vi.importActual`・`vi.importMock`（`vi["mock"]` の形も）を見る、渡すパスの正規化を見る、`PLATFORM_SOURCES` だけ大文字・小文字を区別しない、にした（51e16b6）。
  `src/layer-rules.test.ts` の "audit RF-2 R1 F-3: …" で固定し、前の設定に戻すと 17 件落ちる。別名の `vi` は見ない（RECURRENCE の限界）
- F-4（nit）: 上の「今と変わった所」の Web の GeoTIFF の行を、監査役が試した結果に書き直した（a3e5b12）
- F-5（nit）: ADR-0025 の決まり 6 を「呼ぶと投げる（try の中ではエラーの報告になる）」に直した（a3e5b12。まだ main に入っていない ADR なので本文を直した）
- RP: `TaskSheets/RECURRENCE.md` に「## RF-2」を書き、`src/layer-rules-coverage.test.ts`・`src/datasource/tool-options-receivers.test.ts` と AGENTS.md の決まり 1 行を足した（28678c7）。
  R1 の形（9268bd6）の 3 つの文書・`eslint.config.js`・`web-tools.test.ts` に一時的に戻すと、それぞれ 3 件・18 件・1 件落ちることを確かめてから戻した
- 実行したコマンドと結果（28678c7 の上）: `npm run check:all` は 10 項目すべて OK（vitest 121 files・1649 passed・40 skipped。skipped は `layer-rules-coverage.test.ts` の、vi の書き方を当てない規則の分）。
  `PCV_E2E_PORT=4391 npx playwright test` は 7 passed。終わった後に 4391 で待ち受けるプロセスは無い

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | APPROVE | F-1 [should] 新しい規則が規約の説明（CLAUDE.md・設計書）に無く、番号も ADR-0025（規約5）と ARCHITECTURE.md（規約2）で食い違う。F-2 [should] Web の結合が `isMobile` を読むテストが無く、テスト名が言い過ぎ。F-3 [should] ESLint の抜け道（テンプレートリテラル・`vi.importActual` など・大文字・正規化していないパス）。F-4・F-5 [nit] |
| R2 | ループ | APPROVE | CM-F14 が入った main（`dedaad9`）の上に付け直した（`git range-diff` で中身は同じ）。F-1〜F-5 は直った。F-1 はメインの判断で範囲を `CLAUDE.md`・`docs/book/src/conventions.md` に広げた |
| RP R1 | ループ | APPROVE | `src/layer-rules-coverage.test.ts`・`src/datasource/tool-options-receivers.test.ts`・AGENTS.md に1行。R1 の形に戻すと 18・3・1 件落ちることを監査役が確かめた |
| PR R1 | PR・CI | APPROVE | CI run 46853902379 は緑（e2e 7 passed、vitest 1649 passed・40 skipped）。全 23 コミットで `tsc --noEmit` が通ることを監査役が一時 worktree で確かめた（AC-8）。F-1 [should] 非推奨の `TSImportType[argument…]` の警告が CI で増えた（PLAN の F8 へ）。F-2〜F-4 [nit] |

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件: AC-1〜AC-10 ✓（AC-9 のデスクトップは未確認）。根拠は実装の記録 R1・R2
- 実装:
  - `DataSource.tools: PointCloudToolBackend`（15 の口）と `DataSource.reportToBackendConsole` を足した。Tauri は `TAURI_TOOLS`、Web は `webToolsOf`。どちらも前の関数・メソッドを呼ぶだけ
  - GeoTIFF は「`chooseGeoTiffDestination` → `exportRasterGeoTiff`」の 2 段。デスクトップは先にダイアログを出し、取り消したらロックにも進捗にも触らない。Web は書き出した後にダウンロードする
  - `src/app` のテストは偽の `DataSource`（`src/app/fake-data-source.ts`）で書く
  - 規約 5 に「`src/app` は `src/datasource/tauri.ts`・`web.ts` を import しない」を足した（`CLAUDE.md`・`ARCHITECTURE.md`・`conventions.md`。設計書の `frontend/datasource.md` も今の形に直した）
  - 数: `instanceof` は 14 → 0、tauri・web を `vi.mock` するファイルは 7 → 0
- 残件:
  - デスクトップ（Tauri）の確認（上の「所有者の確認手順」）
  - Web で画面から動かしていないもの: GeoTIFF・CSV・DXF のダウンロード、DTM・結合・フィルタ・キャンセル（単体テストだけ）
  - 後のタスク（PLAN）:
    - RF-3: ツール専用の進捗のイベント。`tools.cancel` を変換のキャンセルと分ける
    - F8: `eslint.config.js` の `TSImportType[argument…]` を `source` に移す。CI の非推奨の警告は 15 行 → 24 行に増えた
    - F15: `src/datasource/web.ts` が 745 行。PL-2 の前に `webToolsOf` を分ける
    - F16: 幅 375px の断面図のツールバーで、ボタンの文字が1文字ずつ縦に折り返す（前からある）
  - nit:
    - `layer-rules-coverage.test.ts` の 40 skipped は、`PATTERNS` を先に絞って出さない形にできる
    - `UNNORMALIZED` の vi の形のうち、テンプレートリテラルは、どこでも確かめていない
    - 設計書 `frontend/datasource.md` の「呼ぶのは `point-cloud-tools.ts`」は、`raster-window.ts`・`section-export.ts`・`section-view.ts` も呼ぶ（前からある文）
    - `fake-data-source.ts` はテストでない場所にある（本番からは import されない）
