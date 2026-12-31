# src/datasource: データの入口

`src/datasource/` は、Tauri 版と Web 版の違いをすべて閉じ込める層です。
[規約2](../conventions.md#規約2-tauri-の-api-を-import-してよいのは-srcdatasourcetauritaurits-だけ) により、
`@tauri-apps/api` を import してよいのは [`tauri.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/tauri/tauri.ts) だけです。
レンダラ・state・UI は [`DataSource.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/DataSource.ts) で定義されたインターフェースしか見ません。

## フォルダの分け方

ふだんは `api/` を読めば、画面から使える機能が分かります。Tauri 版と Web 版の中身は、直すときにだけ開きます。

| フォルダ | 置くもの | `src/datasource/` の中で import してよい相手 |
|---|---|---|
| `api/` | 外から見てよい約束と型 | `api/` |
| `tauri/` | デスクトップ版と Android 版の中身 | `api/`、`shared/` |
| `web/` | Web 版の中身。Worker の中で動くものは `web/worker/` | `api/`、`shared/` |
| `shared/` | 両方の版が使う、外には見せない計算 | `api/`、`shared/` |

直下には、版を選んでファイルを受け取る入口の `file-picker.ts` だけがあります。

右の列は決まりで、検査はまだありません。いまは合っていない所があり、`TaskSheets/DS-1-datasource-folders.md` の記録に一覧があります。

```ts
export interface DataSource {
  readonly tools: PointCloudToolBackend;
  open(path: string): Promise<OpenedCloud>;
  prepareToOpen(items: string[] | File[], options: PrepareOptions): Promise<PrepareOutcome>;
  cancelConversion(): void;
  readNode(cloudId: number, key: string): Promise<ArrayBuffer>;
  close(cloudId: number): Promise<void>;
  reportToBackendConsole(message: string): Promise<void>;
}
```

点群ツール・保存・ツールのキャンセルは `tools`（`PointCloudToolBackend`）の後ろにあります（下の「点群ツールの API」。RF-2、[ADR-0025](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0025-tools-in-datasource.md)）。
`src/app/` は `tauri.ts`・`web.ts` を import せず、`source.tools.<口>` だけを呼びます（`eslint.config.js` が検査する）。

### prepareToOpen: 開く前の準備

選んだファイルを「`open` に渡せる COPC」にする操作です。COPC ならそのまま、そうでなければ変換（複数 LAS/LAZ は結合）します。
Web とデスクトップで同じことをするので、`src/app/open-files.ts` は `instanceof` で分けずにこれを呼びます。
**変換が要るときも、この呼び出しの中で終わり、終わってから結果を返します**（R11。「変換開始 → 後で完了イベントが開き直す」往復は無い）。
`options`（`PrepareOptions`）は `tempDir`・`isMobile` に加えて、変換が本当に始まったとき1回呼ばれる `onConverting` と、進捗の `onProgress` を持ちます。
結果の `PrepareOutcome` は次の3つです。
- `ready { path, conversion }` — `open` に渡せるパス／キー。変換したときだけ `conversion`（`ConversionResult`: レイヤー名・`platform`・元の形式・段階ごとの秒数・警告・Web のダウンロード用 URL）が入る。
- `failed { summary, details }` — `summary` はパネル、`details` はエラーログ。変換の失敗もここ。
- `cancelled` — 利用者が変換を止めた。

`WebSource` は `File` を受けて OPFS で変換し（`tempDir` は使わない）、Worker の `convert-done` / `convert-failed` を要求 id ごとに待ちます。
`TauriSource` はイベントを先に購読してから Rust のコマンドを呼び（`isMobile` は使わない）、完了／失敗イベントを待ちます。
`cancelConversion()` は走っている変換を止める合図です（走っていなければ何もしない）。
`ConversionOutcome` から `PrepareOutcome` への変換と文言は `prepare-outcome.ts` です（[ファイルを開く](../flows/open-file.md)）。

### cloudId: 複数のファイルを同時に開く

`open` は**他に開いているファイルを閉じません**（複数同時に開ける）。返る `OpenedCloud` の `cloudId` が「開いたファイルの識別子」で、
`readNode` と `close` に渡します。Tauri では Rust 側の世代番号が、Web では Worker の表のキーが `cloudId` です。
`close(cloudId)` はリーダー（Tauri: ファイルハンドルのプール、Web: Worker の wasm リーダー）を手放します。
閉じたあとの `readNode`、および古い世代宛ての要求は `StaleNodeRequestError`（`stale-node-error.ts`。Tauri では HTTP 409）になり、
呼び出し側（`NodeLoader`）が**黙って捨てます**。Web で Worker を作り直したために中断した要求は `StaleRequestError`（`StaleNodeRequestError` の親）になり、同じように捨てます。知らない `cloudId` を `close` してもエラーにしません。

renderer は `cloudId` を知りません。`src/app/open-files.ts` の `addOpenedLayer` が
`readNode: (key) => source.readNode(opened.cloudId, key)` と `cloudId` を閉じ込めた関数にして renderer に渡します
（`NodeReader` インターフェース、`DataSource.ts`）。ファイルを閉じるのは `layer-operations.ts` の `removeLayer`（[レイヤー操作](../flows/layers.md)）。

`open` の `path` の意味は実装によって違います。`TauriSource` ではファイルシステム
パス（または Android の `content://` URI）、`WebSource` では `registerFile` が返す、
ローカルファイルを指す `"file:<連番>"` キーです。

### 点群ツールの API（`tools.ts`）

選択・断面・結合は、**選んだレイヤーのファイルから新しい COPC を作る**関数です（元は書き換えない。ADR-0018）。
口は `DataSource.tools`（`PointCloudToolBackend`、`DataSource.ts`）にまとまっています。デスクトップは `tauri.ts` の `TAURI_TOOLS`（自由関数を並べたもの）、Web は `web-tools.ts` の `webToolsOf`（処理用の Worker に頼む関数を並べたもの）が実装です。
引数と結果の型は [`tools.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/tools.ts) などにあります。下は主な口で、全部の一覧は ADR-0025 の「口の一覧」です。

- `ExtractFilter` — `ScreenPolygonFilter`（画面上の多角形と `viewProj`。多角形の中に映り、カメラの手前にある点）または `OrientedBoxFilter`（断面の板）。座標はファイルの実座標（f64）。
- `extractToCopc(path, filter, options)` — フィルターに合う点だけを新しい COPC にする。点が 0 なら「選んだ範囲に点がありません」で失敗（Rust 側のエラー文をそのまま画面に出す）。
  デスクトップは `tauri.ts` の関数（Tauri コマンド `extract_copc`）、Web は `web-tools.ts` の `extractToCopc`（Worker + OPFS）。
- `mergeCopcs(paths, options)` — 開いている複数の COPC を一つにする（デスクトップ `merge_copcs`、Web は `web-tools.ts` の `mergeCopcs`）。CRS が無いファイルは通し、理由を `warnings` で返す。CRS が違えば失敗。
- ラスタ化のウィンドウ用（G1。型とバッファの読み方は `src/datasource/api/raster.ts`。結果はレイヤーにしない）:
  - `openRasterPreview(path)` / `renderRasterPreview(sessionId, request)` / `closeRasterPreview(sessionId)` — 上のほうのレベルだけを読んで Rust 側に持ち、設定ごとにプレビューの絵（RGBA）を返し、閉じるときに捨てる。`request` は `{ cellSize（ファイルの単位）, value, groundOnly }`。
    デスクトップは `tauri.ts`（Tauri コマンド `raster_preview_open` / `_render` / `_close`）、Web は `web-tools.ts` の同名の関数（Worker の `rasterPreviewOpen` / `Render` / `Close`）。
  - `chooseGeoTiffDestination(suggestedName)` → `exportRasterGeoTiff(path, request, destination, options)` — 先に保存先を選び（デスクトップは保存のダイアログ。取り消したら `null` で、何も走らない。Web はダイアログを出さずに `{ kind: "download" }`）、全点を読んで GeoTIFF を書く。`request` に `tiff`（`colored` / `values`）と `range`（プレビューの色の範囲）が付く。
    デスクトップは Tauri コマンド `rasterize_copc`（結果はテンポラリのファイル）を、書いた後に `save_tool_file` で選んだ場所へコピーする。Web は Worker の `rasterStart`（結果は `raster-done` で転送した GeoTIFF のバイト列）を、書いた後にダウンロードする。
- `saveDtmFile(file, kind)`・`saveText(fileName, text, format)` — DTM の GeoTIFF・LandXML と、断面線の CSV・DXF の保存。デスクトップは保存のダイアログ（取り消したら何もしない）、Web はダウンロード。
- `choosePointCloudDestination(suggestedName)` → `exportPointCloud(cloud, destination, options)` — 開いている点群の COPC を書き出す。デスクトップは保存のダイアログの後、開いている点群の番号を Tauri コマンド `export_point_cloud` に渡してファイルを写す。Web は開いた `File` をそのままダウンロードする。呼ぶのは `src/app/export-point-cloud.ts`。
- `cancel()` — ツールのキャンセル。Web は変換と共用の `cancelActiveJob`（`web-processing.ts`）、デスクトップは変換と共用の `cancel_las_conversion`。
- `ToolResult` — `outputPath`（そのまま `DataSource.open()` に渡せる）・`pointCount`・`warnings`（エラーログへ）。`ToolOptions` — 進捗コールバック・一時フォルダ（デスクトップだけが読む）・`isMobile`（Web の結合だけが読む）。

これらを呼ぶのは `src/app/point-cloud-tools.ts` です。デスクトップのツールの進捗は、変換の `conversion-progress` と別の `tool-progress` イベントで来ます（RF-3）。

## `tauri.ts`: デスクトップ・Android 実装

[`TauriSource`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/tauri/tauri.ts) は `DataSource` を実装し、`pcv://`（`convertFileSrc`）でノードを取得し、
`invoke` で `open_copc`・`close_copc` 等の制御コマンドを呼びます。ノードの URL は
`"<cloudId>/<level>-<x>-<y>-<z>"`（`tauri-protocol.ts` の `buildNodeRequestPath`）を `convertFileSrc` に渡して作ります。
このファイルはほかにも次を持ちます。**Tauri 系のパッケージを import するのはすべてここに閉じています。**

- ファイル選択・ドロップ: UI や state が呼ぶ入口は `file-picker.ts` の `pickFilesToOpen`・`onFilesDroppedToOpen`（Web と Tauri を切り替える）。Tauri 側の実体は `pickLocalFiles`（複数選択）・`onFilesDropped`（OS のドロップ）・`pickTempDirectory`
- 変換: `startLasConversion`・`startMultiLasConversion`・`cancelLasConversion`、進捗・完了・失敗のイベント購読 `onConversionProgress`／`onConversionDone`／`onConversionFailed`
- 点群ツール: `extractToCopc`・`mergeCopcs` など、`TAURI_TOOLS` に並べる関数（上の「点群ツールの API」。外へは `TauriSource.tools` からだけ出る）
- バックエンドのコンソールへの報告 `reportToBackendConsole`、アプリバージョンの取得 `getAppVersion`、更新通知で使うリリースページを開く処理

## `web.ts`・`copc.worker.ts`: Web 実装

[`WebSource`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web.ts) は Tauri の npm パッケージを一切 import しません。COPC の読み込みと
変換はすべて [`copc.worker.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/worker/copc.worker.ts) という専用の Web Worker の中で行われ、`WebSource` は
`postMessage` でメッセージをやり取りするだけです。Worker の中でなければならない
理由（`FileReaderSync` が Worker 専用の API であること）は
[データの流れの章](../data-flow.md#web-worker-経路web)を参照してください。

メッセージの形は [`web-protocol.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-protocol.ts) に定義されており、Worker の実体や
`pcv-wasm` には依存しない「ただのデータ形と組み立てる純粋関数」だけが置かれて
います。これにより、Worker を実際に起動できない `vitest` 環境でも
メッセージの組み立てが正しいかをテストできます。

`WebSource` は、同じ `copc.worker.ts` を2つの Worker として動かします（CP-9）。

| Worker | 作るとき | 受け持つ要求 |
|---|---|---|
| 表示用（`displayWorker`） | `WebSource` を作ったとき | 開く・ノードの読み出し・閉じる・地図のタイルの計算 |
| 処理用（`processing.worker`） | 最初の処理のとき | 変換と下見のノード・断面・カットなどのツール・ラスタ化 |

処理の間は処理用の Worker が何秒も返事をしないことがありますが、ノードは表示用から読めるので、視点を動かした先の点が出ます。
断面は開いている点群を読むため、最初の断面のときに、処理用でも同じ `File` を同じ `cloudId` で開きます（`web-processing.ts` の `openInProcessing`）。`close` は両方で閉じます。
要求の id と返事の対応は、Worker ごとに [`worker-connection.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/worker-connection.ts) の `WorkerConnection` が持ちます。
変換・ツール・断面線・ラスタ化の書き出しは、進捗と完了で返事が何度も来るので、待ちと返事の振り分けを [`web-running-jobs.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-running-jobs.ts) が受け持ちます。

`WebSource` に残しているのは、開く・ノードの読み出し・閉じる・地図のタイルの計算だけです。処理用の Worker に頼む仕事は、次のファイルの関数が受け持ちます。関数は状態を持たず、使う物（`Processing`・`WebFiles`）だけを引数で受け取ります。

| ファイル | 受け持つこと |
|---|---|
| [`web-conversion.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-conversion.ts) | 開く前の変換と、変換中の下見 |
| [`web-tools.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-tools.ts) | カット・間引き・フィルタ・合成・断面・DTM・ラスタ化 |
| [`web-processing.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-processing.ts) | `Processing`（処理用の Worker、実行中の処理、処理用でも開いている点群）と、中止・点群を開く・閉じる |
| [`web-files.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web-files.ts) | `WebFiles`（登録したファイルと、どの点群がどのファイルか） |

ノードの読み出しに使う Worker は1つなので、デスクトップ版の
ようにリーダーをプールして並列読み出しする仕組みはありません（[ADR-0012](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0012-web-worker-sync-io.md)）。
変換の読み込み段階だけは、メモリを共有しない LAZ 展開専用 Worker（`laz-decompress.worker.ts`。範囲分割は `decompress-partition.ts`）を複数立てて並列化します（SharedArrayBuffer が使えないため）。

### Worker が止まったとき

どちらの Worker も、生成と作り直しは [`recovering-worker.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/recovering-worker.ts) の `RecoveringWorker` が受け持ちます。片方が止まっても、もう片方で待っている処理は続きます。

- **Worker が落ちた**（`onerror`）: その Worker で待っている処理を全部失敗で終わらせます。新しい Worker は、次の操作が来たときに作ります
- **wasm がトラップした**（メモリ不足など）: Worker が `wasm-trapped` を送ります。処理用の Worker が変換やツールの途中でトラップしたら、次の変換・ツールで作り直し、それまでの下見のノードの読み出しは元の Worker が続けます。変換に失敗しても下見を残すためです（[ADR-0024](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0024-progressive-open.md)）。点群を開く途中やノードの読み出しの途中なら、次の要求で作り直します。動いている変換やツールは止めません
- 作り直した Worker には、開いている点群を同じ `cloudId` で開き直してから、次の要求を送ります
- 処理用の Worker が wasm を読み込んでいる間に届いた中止は、処理の id で覚えておき（`web/worker/state.ts` の `cancelJob`）、処理が始まったときに中止します

いつ作り直すかの判定は [`worker-recovery.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/worker-recovery.ts) の `needsFreshWorker` です。

## `opfs.ts`: Web 版の変換用一時ファイル

[`opfs.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/opfs.ts) は OPFS（Origin Private File System）上の一時ファイルプールを TypeScript 側
から管理します。変換ごとに一意な一時ディレクトリ名（`crypto.randomUUID()`）を使い、
複数タブでの同時変換は Web Locks API（`navigator.locks`）で防いでいます。
これは実機不具合（`createSyncAccessHandle` の衝突）を受けて追加された仕組みで、
詳細は[落とし穴と教訓](../pitfalls.md)を参照してください。

## `node-format.ts` / `copc-dto.ts` / `conversion-dto.ts`

- [`node-format.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/node-format.ts) — `pcv-core` が決めたノードのバイナリ形式のパーサ。`magic`/`version`/
  バイト長を検証してから読み返します（[データの流れの章](../data-flow.md)参照）
- [`copc-dto.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/shared/copc-dto.ts) — Rust 側（`CloudInfoDto`/`HierarchyNodeDto`）が JSON で返す値を、
  フロントの `CloudInfo`/`HierarchyNodeInfo` に変換します
- [`conversion-dto.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/conversion-dto.ts) — 変換の進捗・結果のイベントを同様に変換します

## `copc-header.ts`: COPC かどうかの判定（Web 版）

拡張子ではなく、ヘッダー（COPC info VLR の有無）で判定します。Rust 側の
`crates/pcv-convert/src/copc_detect.rs` と同じ考え方を、Web 版にも一貫させています。
Web 側には `las` 相当のパーサライブラリが無いため、LAS ヘッダーのバイナリ
レイアウトを自前で最小限だけ読んでいます。

## `source-format.ts`: 変換経路の振り分け（Web 版）

`isCopcFile`（ヘッダー）は「変換が要るか」を、`detectSourceFormatByName`（拡張子。大文字小文字を区別しない。Rust の `detect_format` と同じ考え方）は
「どの変換経路に回すか」（`lasLaz`／`pcd`／`ply`／`e57`／`unknown`）を決めます。PCD を LAS/LAZ の見積もりに回して
「空き容量が足りません」と誤判定した実機不具合から分けられました。呼ぶのは `WebSource.prepareToOpen`（`openFiles`（`src/app/open-files.ts`）から。[ファイルを開く](../flows/open-file.md)）。

## `update-check.ts`: 更新通知（デスクトップ・Android 共通）

GitHub Releases の最新版を `fetch` で確認し、新しければ知らせます。確認のしかたは、デスクトップも Android も同じです。
知らせた後は、デスクトップではアプリの中でダウンロードして更新し、Android ではリリースページを開きます
（[配布の章](../distribution.md)、[ADR-0004 の追記5](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0004-distribution-and-update.md)）。

## まず読むファイル

- [`src/datasource/api/DataSource.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/DataSource.ts) — すべての実装が従うインターフェース
- [`src/datasource/tauri/tauri.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/tauri/tauri.ts) / [`web.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/web.ts) — 2つの実装
- [`src/datasource/web/worker/copc.worker.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/web/worker/copc.worker.ts) — Web 版の Worker の入口。メッセージを振り分けるだけで、処理は `src/datasource/web/worker/`（`open-read.ts`・`convert-las.ts`・`convert-point-file.ts`・`parallel-read.ts`・`tools.ts`・`section-line.ts`・`raster.ts`）、状態は `web/worker/state.ts` の `workerState`
