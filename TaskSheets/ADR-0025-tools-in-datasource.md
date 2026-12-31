# ADR-0025: 点群ツールと保存を `DataSource` の `tools` に入れる

- 状態: **提案**（RF-2 の作業役の草稿。所有者の判断の前）
- 日付: 2026-12-01
- 関係: [RF-2-tools-in-datasource.md](./RF-2-tools-in-datasource.md)（受け入れ基準）、[REVIEW-architecture-2026-11.md](./REVIEW-architecture-2026-11.md) の A-1・A-12・RF-2・RF-3、
  [ADR-0001](./ADR-0001-architecture.md)（Tauri 依存を 1 ファイルに閉じ込める）、[ADR-0012](./ADR-0012-web-worker-sync-io.md)（`WebSource`）、
  [ADR-0021](./ADR-0021-thin-react.md)（React は表示だけ）、[ADR-0022](./ADR-0022-tea-architecture.md)・[ADR-0023](./ADR-0023-plugins.md)（今後の構成）

## 文脈

`DataSource`（`src/datasource/DataSource.ts`）にあったのは `open`・`prepareToOpen`・`cancelConversion`・`readNode`・`close` の 5 つだけだった。
点群ツール（抽出・結合・間引き・フィルタ・DTM・断面線・断面図の点・ラスタのプレビューと GeoTIFF）と、その結果の保存（GeoTIFF・LandXML・断面線の CSV・DXF）は、
Web では `WebSource` のメソッド、デスクトップでは `src/datasource/tauri.ts` の自由関数として別々の形で生えていて、`src/app/` の 4 ファイルが両方を import し、
`instanceof WebSource` で振り分けていた（9b69000 で 14 か所。下の「数えた物」）。そのため:

- ツールを 1 つ足すたびに、`src/app/` に分岐を足す（PL-2 の表示範囲・土量も同じ形で足される見込みだった）
- `src/app/` のテストは `vi.mock("../datasource/tauri")` でモジュールを差し替えないとデスクトップの道を通れず、Web の道はほとんどテストが無かった
- 片方のプラットフォームだけが使う引数（Web の `isMobile`、デスクトップの `tempDir`）と、保存の順番の違い（デスクトップは書き出す前に保存先のダイアログ、Web は書き出した後にダウンロード）が、`src/app/` の手順の中に混ざっていた

## 依存するコードの確認

| 場所 | 識別子 | この ADR の前提（読んで確かめたこと） |
|---|---|---|
| `src/datasource/api/DataSource.ts:120` | `PointCloudToolBackend` | ツールと保存の口はこのインターフェース 1 つにまとまり、`DataSource` は `tools` としてそれを持つ（今の宣言は末尾の「改訂（EX-1）」） |
| `src/datasource/api/DataSource.ts:141` | `tools` | `DataSource` の `readonly tools: PointCloudToolBackend`。`src/app/` はツールをここからしか呼ばない |
| `src/datasource/tauri/tauri.ts:633` | `TAURI_TOOLS` | デスクトップの口は、今までの自由関数（`extractToCopc`・`thinCopc` など）をそのまま並べたオブジェクト。保存の 3 つ（`saveDtmFile`・`exportRasterGeoTiffTo`・`saveText`）と、EX-1 で足した 2 つ（`choosePointCloudDestination`・`exportPointCloud`）は、ダイアログや書き出しを呼ぶ小さな関数 |
| `src/datasource/tauri/tauri.ts:308` | `TauriSource` | `TauriSource` は `tools` に `TAURI_TOOLS` を入れるだけで、ツールの状態を持たない |
| `src/datasource/tauri/tauri.ts:599` | `exportRasterGeoTiffTo` | `rasterize_copc` で書き出した**後に**、保存先が `file` のときだけ `save_tool_file` で写す。書き出しが失敗したら写さない |
| `src/datasource/tauri/tauri.ts:164` | `cancelLasConversionAndLogFailure` | ツールのキャンセルは、変換と共用の `cancel_las_conversion` を呼び、失敗はログに出して投げない（`TauriSource.cancelConversion` と同じ関数） |
| `src/datasource/tauri/tauri.ts:393` | `withToolProgress` | デスクトップのツールの進捗は、ツール専用の `tool-progress` のイベントだけを `onProgress` に渡す（RF-3 で変わった。RF-2 の時点は、変換と同じ `conversion-progress` のうち `phase === "reading"` だけを渡していた。末尾の「改訂（RF-3）」） |
| `src/datasource/web/web-tools.ts:20` | `webToolsOf` | Web の口は、処理用の Worker に頼む関数を並べたオブジェクト（CP-9 で変わった。末尾の「改訂（CP-9）」）。書き出した後のダウンロード（GeoTIFF・DTM・テキスト）と、ダイアログを出さない `chooseGeoTiffDestination` もここにある。EX-1 で、同じくダイアログを出さない `choosePointCloudDestination` と、開いた `File` が読めることを確かめてダウンロードする `exportPointCloud` を足した |
| `src/datasource/web/web-processing.ts:43` | `cancelActiveJob` | Web のキャンセルは、Worker に実行中の処理の id（`web-running-jobs.ts` の `activeId`）の `convertCancel` を送る。`activeId` は変換とツールで 1 つの枠を共有する |
| `src/datasource/web/web-tools.ts:34` | `mergeCopcs` | `isMobile` を読むのは Web の結合だけ（`options?.isMobile ?? false` を Worker に渡す）。デスクトップの自由関数は `tempDir` だけを `invoke` に渡す |
| `src/app/point-cloud-tools.ts:49` | `toolOptionsFor` | `src/app/` は `tempDir`・`isMobile`・`onProgress` を、どのツールにも同じ `ToolOptions` で渡す。どちらを読むかはプラットフォームの側が決める |
| `src/app/raster-window.ts:107` | `exportRaster` | 保存先を先に選ばせ、`null`（取り消し）なら、ツールのロックも進捗も触らずに戻る。選ばれたら、ロック → 進捗 → `exportRasterGeoTiff` の順 |
| `src/state/useRendererLifecycle.ts:26` | `useRendererLifecycle` | `TauriSource` と `WebSource` のどちらを作るかは、ここで 1 回だけ決める（35 行目の `isTauriEnvironment()`）。`src/state/` はこの ADR の後も 2 つのクラスを import してよい |
| `src/app/open-files.ts:100` | `setConversionProgress` | 開く処理は、`prepareToOpen` の進捗をそのまま `setConversionProgress` に渡し、ツールのロックを読まない（RF-3 で変わった。RF-2 の時点は `isToolRunning` でツール中の進捗を捨てていた（A-12）。末尾の「改訂（RF-3）」） |

## 数えた物

- `instanceof WebSource|instanceof TauriSource`（テスト以外の `src`）: `git grep -n "instanceof WebSource\|instanceof TauriSource" 9b69000 -- src ':!*.test.ts' ':!*.test.tsx' | wc -l` → **14**。
  RF-2 の後の HEAD で同じコマンド → **0**。`-- src/app src/state src/ui src/plugins src/core` に絞っても **0**
- `src/datasource/tauri.ts`・`web.ts` を import するテスト以外のファイル: 9b69000 で 8（`src/app` の `open-files.ts`・`point-cloud-tools.ts`・`raster-window.ts`・`section-export.ts`・`section-view.ts`、`src/state` の `useRendererLifecycle.ts`・`useTempDir.ts`・`useUpdateCheck.ts`）。
  RF-2 の後は 3（`src/state` の 3 つだけ）。コマンドは `git grep -ln 'from "\.\./datasource/tauri"\|from "\.\./datasource/web"' <rev> -- src ':!*.test.ts' ':!*.test.tsx'`
- `src/app/` のテストで `vi.mock("../datasource/tauri"|"../datasource/web")` を使うファイル: 9b69000 で 7、RF-2 の後は 0
- 口の数: `PointCloudToolBackend` のメンバーは 15（下の「口の一覧:」の行。`src/datasource/adr-0025-shape.test.ts` が宣言と突き合わせる）
- 共有している資源と、その使い手:
  - ツールのロック `toolLock`（`git grep -n toolLock -- src ':!*.test.ts'`）: 使うのは `point-cloud-tools.ts` の `runTool`・`computeSectionLine`、`raster-window.ts` の `exportRaster`、開く処理の `isToolRunning`（`useFileOpen.ts` が `toolLock.running` を渡す）。この ADR はどれも変えない
  - デスクトップの `cancel_las_conversion`・`conversion-progress`: 変換とツールが共用（A-12）。この ADR は今の共用をそのまま `tools.cancel`・`withToolProgress` の中に閉じ込めただけ
  - Web の `activeConvertId`（CP-9 で `web-running-jobs.ts` の `activeId` に移した）: 変換（`beginConversion`）・ツール（`runTool`）・断面線（`computeSectionLine`）・ラスタの書き出し（`exportRasterGeoTiff`）が同じ枠を使う。`tools.cancel` と `cancelConversion` はどちらもこの枠に届く

## 決定

`DataSource` に `readonly tools: PointCloudToolBackend` を足し、`src/app/` のツール・保存・キャンセルはすべて `source.tools.<口>` から呼ぶ。

```ts
export type SaveDestination = { kind: "download" } | { kind: "file"; path: string };

export type TextFileFormat = "csv" | "dxf";

export interface PointCloudToolBackend {
  extractToCopc(path: string, filter: ExtractFilter, options: ToolOptions): Promise<ToolResult>;
  computeSectionLine(cloudId: number, line: SectionLineInput, request: SectionLineRequest, options: ToolOptions): Promise<SectionGroundLine>;
  mergeCopcs(paths: string[], options: ToolOptions): Promise<ToolResult>;
  thinCopc(path: string, request: ThinRequest, options: ToolOptions): Promise<ToolResult>;
  filterCopc(path: string, request: FilterRequest, options: ToolOptions): Promise<ToolResult>;
  dtmCopc(path: string, request: DtmRequest, options: ToolOptions): Promise<DtmResult>;
  saveDtmFile(file: DtmFile, kind: DtmFileKind): Promise<void>;
  readSectionProfile(cloudId: number, line: SectionLineInput, cap: number): Promise<SectionPoints>;
  openRasterPreview(path: string): Promise<RasterPreviewSession>;
  renderRasterPreview(sessionId: number, request: RasterRequest): Promise<RasterPreviewImage>;
  closeRasterPreview(sessionId: number): Promise<void>;
  chooseGeoTiffDestination(suggestedName: string): Promise<SaveDestination | null>;
  exportRasterGeoTiff(path: string, request: RasterExportRequest, destination: SaveDestination, options: ToolOptions): Promise<RasterExportResult>;
  saveText(fileName: string, text: string, format: TextFileFormat): Promise<void>;
  cancel(): void;
}
```

口の一覧: `extractToCopc`・`computeSectionLine`・`mergeCopcs`・`thinCopc`・`filterCopc`・`dtmCopc`・`saveDtmFile`・`readSectionProfile`・`openRasterPreview`・`renderRasterPreview`・`closeRasterPreview`・`chooseGeoTiffDestination`・`exportRasterGeoTiff`・`saveText`・`cancel`

### 決まり

1. **名前は今のメソッド名をそのまま使う。** `WebSource` のメソッドと `tauri.ts` の自由関数が同じ名前だったので、口の名前も同じにし、`TauriSource` は自由関数を、`WebSource` はメソッドを呼ぶだけにした（中身の処理は変えない）。
   口に並べた `tauri.ts` の自由関数と、その中でだけ使う保存の関数（`chooseGeoTiffDestination`・`chooseLandXmlDestination`・`saveToolFile`・`chooseTextDestination`・`saveTextFile`）は `export` を外した。
   口に並べていない `export`（`cancelLasConversion`・`startLasConversion` など）は触っていない
2. **片方のプラットフォームだけが使う引数は `ToolOptions` にまとめ、使う側だけが読む。** `ToolOptions` に `isMobile?` を足した（`tempDir?` は元からある）。
   `src/app/` は `toolOptionsFor(ctx, onProgress)` で両方を渡す。Web は `isMobile`（結合だけ）、デスクトップは `tempDir` だけを読む。`PrepareOptions` が既に同じ形（`tempDir` と `isMobile` を両方持つ）
3. **保存の違いはプラットフォームの側に入れ、順番は口の形で表す。**
   - 書き出しに時間がかかり、進捗とロックが要る GeoTIFF は 2 つの口に分ける: `chooseGeoTiffDestination` → `exportRasterGeoTiff(…, destination, …)`。
     デスクトップは保存のダイアログ（取り消したら `null`）→ 書き出し → `save_tool_file`。Web はダイアログを出さずに `{ kind: "download" }` → 書き出し → ダウンロード。
     `src/app/` は「`null` なら何もしない（ロックも進捗も触らない）」だけを知っている
   - すぐ終わる保存（DTM の GeoTIFF・LandXML、断面線の CSV・DXF）は 1 つの口: `saveDtmFile`・`saveText`。デスクトップはダイアログ → 写す／書く（取り消したら何もしない）、Web はダウンロード
4. **キャンセルは `tools.cancel()`。** 中身は今と同じ（Web は `WebSource.cancelConversion`、デスクトップは `cancel_las_conversion`）。変換のキャンセル `DataSource.cancelConversion` とは名前を分けておき、RF-3 でツールだけを止める形にするときに `src/app/` を変えずに済むようにした（推定。RF-3 で確かめる）
5. **ツール以外で `src/app/` が `tauri.ts` から直接呼んでいた 1 つ（`open-files.ts` の `reportToBackendConsole`）は `DataSource` の直下に足した。** ツールではないので `tools` には入れない。Web は何もしない（今の自由関数も Tauri の外では何もしない）
6. **検査**: `eslint.config.js` の `PLATFORM_SOURCES` が、`src/app/` の全ファイル（テストを含む）で `src/datasource/tauri`・`web` の import（値・型・動的 `import()`・型の `import()`・`require`・`export from`）を落とし、
   `src/app/` のテストでは `vi.mock`・`vi.doMock`・`vi.importActual`・`vi.importMock` でその 2 つを扱う呼び出しと、それらに正規化していないパスを渡す呼び出しも落とす。パスは大文字・小文字を区別せず、式の無いテンプレートリテラルも文字列と同じに見る（`src/layer-rules.test.ts` の "RF-2: …" と "audit RF-2 R1 F-3: …"。別名の `vi` は見ない）。`src/app/` のテストは偽の `DataSource`（`src/app/fake-data-source.ts` の `fakeDataSource`）を渡す。
   `fakeDataSource` は、渡されなかった口を呼ぶと投げる（手順の `try` の中で呼ばれたときは、テストが落ちるのでなく、エラーの報告になる）

## 整合の確認

- ADR-0001（Tauri 依存を 1 ファイルに閉じ込める）: ツールと保存も `DataSource` の後ろに入り、「UI は `DataSource` しか知らない」が `src/app/` でも成り立つ形になった。ADR-0001 の `HttpSource` の記述が実際（`WebSource`）と違うので、ADR-0001 に改訂（RF-2）を足した
- ADR-0012（`WebSource` は Worker とメインスレッドの仲介）: Web の口は `WebSource` の今のメソッドを呼ぶだけで、Worker の手順（`copc.worker.ts`）も `web-protocol.ts` も変えていない。ダウンロードを始めるのはメインスレッドの `WebSource` の側で、ADR-0012 の分担と食い違わない
- ADR-0018（レイヤーから新しいレイヤーを作る）: 関係なし。ツールの結果を新しいレイヤーにする手順（`runTool`）は変えていない
- ADR-0021（React は表示だけ）: 手順は `src/app/` の普通の関数のまま。クラスは `TauriSource`・`WebSource` だけで、口はクラスでないオブジェクト（`TAURI_TOOLS`・`webToolsOf` の戻り値）。状態を持たない
- ADR-0022（TEA）: Effect が使う I/O は `DataSource`（ADR-0022 の「Effect」の行）。ツールを Effect にするときは `source.tools.<口>` を閉じ込めればよく、プラットフォームの分岐を Effect に持ち込まずに済む（推定。PL-2 で確かめる）
- ADR-0023（プラグイン）: ADR-0023 の `tools: ToolApi`（「DataSource のツール、RF-2 の後」）の土台になる。この ADR はプラグインの API（`src/plugin-api`）を変えない。`ToolApi` の形はプラグインにする作業（PL-2 以降）で決める
- CLAUDE.md の規約: 規約 2（Tauri の npm パッケージは `tauri.ts` だけ）は変えない。規約 5（`src/app/` は React と `src/state/use*` を import しない）に、`src/datasource/tauri`・`web` を import しないことが加わった（`eslint.config.js`）

## 案の比較・採らなかった案

- **(採用) `DataSource` に `tools` という 1 つのオブジェクトを持たせる**: `DataSource` の直下は「開く・読む・閉じる」のまま 6 つ。ツールを足すときに触るのは `PointCloudToolBackend` と 2 つの実装と `fakeDataSource` で、型が足りない所を教える
- **(不採用) ツールのメソッドを `DataSource` の直下に並べる**: `WebSource` は既に同じ名前のメソッドを持つので、Web 側の追加は一番少ない。
  ただし `DataSource` のメンバーが 6 から 21 になり、「開く・読む」と「ツール」の区別が名前でしか分からない。偽の `DataSource` も毎回 21 個を並べることになる。
  壊れ方: 変換の `cancelConversion` とツールのキャンセルが同じ並びに並び、RF-3 でツールだけを止める口を足すときに取り違えやすい（推定）
- **(不採用) 保存を「保存先を選ぶ口」1 つにして、`src/app/` が `kind` で分ける**（`chooseDestination` が `{ kind: "download" }` か `{ kind: "file" }` を返し、`src/app/` が `download` ならダウンロード、`file` なら写す）:
  `instanceof` は消えるが、`src/app/` に「Web ならダウンロード」の分岐が `kind` の形で残り、`startDownload`（DOM）を `src/app/` が呼び続ける。
  壊れ方: 新しい保存を足すとき、片方の `kind` の処理を書き忘れても型では気付けない（`if` の片側だけ書ける）
- **(不採用) GeoTIFF も 1 つの口（`exportRasterGeoTiff(path, request, suggestedName, options)` が中でダイアログを出す）にする**:
  ダイアログで取り消したときに `src/app/` がロックと進捗を出さない、という今の順番を守るには、口の中から「始まった」を知らせるコールバックが要り、手順が `src/app/` と `src/datasource/` に分かれて読みにくくなる。
  壊れ方: コールバックを呼ぶ前に投げると、ロックを取らずに失敗する道と、取った後に失敗する道が混ざる。今の 2 つの口なら、`null` の後は何も走らないことが `src/app/` の上から順に読める
- **(不採用) `isMobile`・`tempDir` を `DataSource` を作るときに渡す**（`new TauriSource(tempDir)`・`new WebSource(isMobile)`）:
  `tempDir` は設定画面で変えられ（`useTempDir`）、`DataSource` は描画の付け外しのときに 1 回だけ作るので、変えた値が届かなくなる。壊れ方: 一時フォルダを変えた後のツールが、古いフォルダに書く（推定。作り直す仕組みを足せば避けられるが、その分の手順が増える）

## 受け入れ基準の案（次のタスク）

- RF-3: デスクトップのツールの進捗を専用のイベントにする。`git grep -n "conversion-progress" -- src/datasource/tauri.ts` が `withToolProgress` の中で 0 件、`tools.cancel` と `cancelConversion` が別の Tauri のコマンドに届く（`src/datasource/tauri-tools.test.ts` で固定）
- PL-2 以降で新しいツール（表示範囲・土量）を足すとき: `src/app/` の差分に `src/datasource/tauri`・`web` の import が 0 件（`npm run lint` が落とす）、`PointCloudToolBackend` に足した口が「口の一覧:」の行にもある（`src/datasource/adr-0025-shape.test.ts` が落とす）

## 改訂（RF-3、2026-12-02）: デスクトップのツールの進捗を専用のイベントにした

受け入れ基準は [RF-3-tool-progress-event.md](./RF-3-tool-progress-event.md)。上の本文のうち、「依存するコードの確認」の `withToolProgress` と `open-files.ts` の 2 行は、`npm run check:docs` がコードと突き合わせるので今の形に直した（行の中に「RF-3 で変わった」と書いた）。それ以外の本文は書き換えない。

- **Rust**: `src-tauri/src/conversion.rs`（RF-11 で `src-tauri/src/tools.rs` に移した）に `EVENT_TOOL_PROGRESS`（`"tool-progress"`）と `ToolProgressEvent { points_read, total_points, elapsed_secs }` を足した。`tool_progress` は、`tool_progress_emission` が返す名前（`EVENT_TOOL_PROGRESS`）と中身で送る。どの関数がどのイベントを送るかは、テスト `every_emit_site_sends_the_event_listed_for_its_function` の表 `EMIT_SITES` が固定する（RF-3 監査 R1 F-2）。
  値は RF-2 の時点の `ConversionProgressEvent::Reading` と同じで、`phase` が無いだけ（`tool_progress_event_carries_the_same_values_as_a_conversion_reading_event`）。変換の `EVENT_PROGRESS`（`"conversion-progress"`）にはツールの進捗が流れない
- **TS**: `src/datasource/tauri.ts` の `withToolProgress` は、`onToolProgress`（`TOOL_PROGRESS_EVENT`）だけを聞く。変換の `watchConversionEnd` は `onConversionProgress`（`CONVERSION_PROGRESS_EVENT`）だけを聞く。
  片方のイベントがもう片方の受け手に届かないことは `src/datasource/tauri-progress-events.test.ts` が固定する。TS と Rust のイベント名が同じことも同じテストが `conversion.rs` と `tools.rs` を読んで確かめる
- **開く処理**: `OpenFilesContext.isToolRunning` を消した。`openFiles` は `prepareToOpen` の進捗をそのまま `setConversionProgress` に渡す。`useFileOpen` は `toolLock` を受け取らない
- **`toolLock`**: ツール同士の排他（`point-cloud-tools.ts` の `runTool`・`computeSectionLine`、`raster-window.ts` の `exportRaster`）と、それを作る・渡す配線（`useCopcViewer.ts`・`usePointCloudTools.ts`）だけが使う。
  上の「数えた物」の「開く処理の `isToolRunning`」は無くなった。`git grep -n toolLock -- src ':!*.test.ts'` は RF-2 の後（`ec27ec7`）の 17 行から 14 行になった
- **キャンセルは変えていない**: 決まり 4 と「受け入れ基準の案」の「`tools.cancel` と `cancelConversion` が別の Tauri のコマンドに届く」は、RF-3 では採らなかった。
  変換とツールは Rust の `ConversionState` の 1 つの枠を共有していて、キャンセルを分けるのは同時に走らせる設計の変更になるため（RF-3 のシートの「キャンセル」の節で範囲の外とした）。`tools.cancel` は今も `cancel_las_conversion` に届く

## 改訂（PF-1b、2026-12-05）: 「依存するコードの確認」の行番号だけを直した

PF-1b で `DataSource.ts` に下見の型と `onPreview` を、`tauri.ts` に下見の配線（`onConversionPreview`・`watchPreviews`・`fetchPcvNode`）を足したので、表の 6 行の行番号が 22〜59 行ずれ、`npm run check:docs` が「宣言が無い」で落ちた。
行番号だけを今の宣言の行（`PointCloudToolBackend` 92、`tools` 111、`TAURI_TOOLS` 576、`TauriSource` 284、`exportRasterGeoTiffTo` 557、`withToolProgress` 361）に直した。検査の幅（20 行）の内でずれていた `cancelLasConversionAndLogFailure`（138 → 140）も、監査 R1 の F-7 を受けて直した。前提の文は変えていない（ツールの口と `TauriSource` の中身は PF-1b で変えていない）

## 改訂（PF-1d、2026-12-08）: `webToolsOf` を `web-tools.ts` に分けた・`PrepareOptions` に Web だけが読む `previewPointCap` を足した

- PF-1d で `web.ts` に下見の配線を足すと 800 行を超えそうだったので、先に `webToolsOf` を `src/datasource/web-tools.ts` に分けた（PLAN の F15）。中身は変えていない。
  `webToolsOf` は `WebSource` の型を import せず、呼ぶメソッドだけを `WebToolRunner` として受け取る（`web.ts` との循環を作らないため）。
  これに合わせて「依存するコードの確認」の表の 3 行（`webToolsOf` の場所、`cancelConversion` と `mergeCopcs` の行番号）だけを直した。前提の文は変えていない
- 決定の 2（「片方のプラットフォームだけが使う引数は、使う側だけが読む」）と同じ形で、`PrepareOptions` に `previewPointCap?: number` を足した。読むのは `WebSource` だけで（`webPreviewRequestOf`）、デスクトップの下見の cap は Rust の固定値（`DESKTOP_PREVIEW_POINT_CAP`）のまま。読む側で値が効くことは `src/datasource/web-prepare.test.ts` の "asks the worker for a preview with the cap, and hands each preview to onPreview with the conversion's id" が確かめる

## 改訂（EX-1、2026-12-29）: 点群を書き出す口を 2 つ足した

[EX-1](./EX-1-export-point-cloud.md) の「書き出す」ボタンのために、`PointCloudToolBackend` に `choosePointCloudDestination` と `exportPointCloud` を足した。口の数は 15 から 17 になる。

「依存するコードの確認」の表は、今のコードと全部の行を突き合わせて直した。

- 行番号を直した行: `PointCloudToolBackend` 120、`tools` 141、`TAURI_TOOLS` 598、`TauriSource` 287、`exportRasterGeoTiffTo` 564、`cancelLasConversionAndLogFailure` 143、`withToolProgress` 368、`webToolsOf` 41、`toolOptionsFor` 49、`exportRaster` 107、`setConversionProgress` 90。`cancelConversion`（656）、`mergeCopcs`（639）、`useRendererLifecycle`（26）は変わっていない
- 口を2つ足したことで正しくなくなった文を直した行: `PointCloudToolBackend`（宣言の場所）、`TAURI_TOOLS`（小さな関数の数）、`webToolsOf`（足したもの）

今の宣言は次のとおりで、`src/datasource/adr-0025-shape.test.ts` は最後の宣言の節と「口の一覧:」の行をコードと突き合わせる。

```ts
export type SaveDestination = { kind: "download" } | { kind: "file"; path: string };

export type TextFileFormat = "csv" | "dxf";

export interface PointCloudToolBackend {
  extractToCopc(path: string, filter: ExtractFilter, options: ToolOptions): Promise<ToolResult>;
  computeSectionLine(cloudId: number, line: SectionLineInput, request: SectionLineRequest, options: ToolOptions): Promise<SectionGroundLine>;
  mergeCopcs(paths: string[], options: ToolOptions): Promise<ToolResult>;
  thinCopc(path: string, request: ThinRequest, options: ToolOptions): Promise<ToolResult>;
  filterCopc(path: string, request: FilterRequest, options: ToolOptions): Promise<ToolResult>;
  dtmCopc(path: string, request: DtmRequest, options: ToolOptions): Promise<DtmResult>;
  saveDtmFile(file: DtmFile, kind: DtmFileKind): Promise<void>;
  readSectionProfile(cloudId: number, line: SectionLineInput, cap: number): Promise<SectionPoints>;
  openRasterPreview(path: string): Promise<RasterPreviewSession>;
  renderRasterPreview(sessionId: number, request: RasterRequest): Promise<RasterPreviewImage>;
  closeRasterPreview(sessionId: number): Promise<void>;
  chooseGeoTiffDestination(suggestedName: string): Promise<SaveDestination | null>;
  exportRasterGeoTiff(path: string, request: RasterExportRequest, destination: SaveDestination, options: ToolOptions): Promise<RasterExportResult>;
  saveText(fileName: string, text: string, format: TextFileFormat): Promise<void>;
  choosePointCloudDestination(suggestedName: string): Promise<SaveDestination | null>;
  exportPointCloud(cloud: ExportedCloud, destination: SaveDestination, options: ToolOptions): Promise<void>;
  cancel(): void;
}
```

口の一覧: `extractToCopc`・`computeSectionLine`・`mergeCopcs`・`thinCopc`・`filterCopc`・`dtmCopc`・`saveDtmFile`・`readSectionProfile`・`openRasterPreview`・`renderRasterPreview`・`closeRasterPreview`・`chooseGeoTiffDestination`・`exportRasterGeoTiff`・`saveText`・`choosePointCloudDestination`・`exportPointCloud`・`cancel`

- `ExportedCloud` は `{ path, cloudId, fileName }`。Web は `path` の `File` をそのままダウンロードし、デスクトップは `cloudId`（開いている点群の番号）だけを Rust に渡す。画面から来たパスを写せないようにするためである
- GeoTIFF と同じく、保存先を選ぶ口と写す口を分けた。`src/app/export-point-cloud.ts` は、保存先が `null` なら何もせず、ファイルに書くときだけ進捗のダイアログを出す

## 改訂（CP-9、2026-12-30）: Web のツールの本体を `web-tools.ts` に移した

- `webToolsOf` は `WebSource` のメソッドを呼び直すだけだったが、本体をここに移した。`WebToolRunner` と `WebSource` のツールのメソッドは消した。ツールの関数は状態を持たない
- ツールは `WebSource` ではなく、`Processing`（`web-processing.ts`）と `WebFiles`（`web-files.ts`）のうち使う物だけを受け取る。`web.ts` との循環は作らない
- 口（`PointCloudToolBackend`）は変えていない。キャンセルも、変換とツールで 1 つの枠を共有するまま
- 上の「依存するコードの確認」の `webToolsOf`・`cancelConversion`・`mergeCopcs` の行を、今の場所に直した
- EX-1 の `choosePointCloudDestination` と `exportPointCloud` も、main を取り込むときに同じ形にした。`exportPointCloud` は `WebFiles` に登録された `File` を読む。上の EX-1 の改訂にある `webToolsOf`・`cancelConversion`・`mergeCopcs` の行番号は、移す前のもので、`tauri.ts` の行番号も、その後の変更でずれている。今の行番号は表にある
