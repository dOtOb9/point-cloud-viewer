# カット・断面・合成・ラスタ化

この章は「処理の流れ(入口つき)」の1つです。点群ツールは、[ADR-0018](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0018-layer-centric-operations.md) の原則
「**選んだレイヤーから、新しいレイヤーを作る**。元のレイヤーは書き換えない」に沿って作られています。
結果は新しい COPC ファイルで、そのパスを `DataSource.open()` に渡して新しいレイヤーとして開きます。

## 1. 何をするか

| ツール | 入力 | 条件 | 出力 |
|---|---|---|---|
| カット | 選んだ1レイヤー | 画面に描いた多角形(`ScreenPolygon`)の内側で、カメラの前にある点(奥行きは問わない) | その点だけの COPC |
| 断面 | 選んだ1レイヤー | 3D 上で拾った2点を結ぶ線に厚みをつけた、鉛直の板(`OrientedBox`) | その点だけの COPC |
| 合成 | Ctrl か Shift、またはレイヤーのメニューの「一緒に選ぶ」で選んだ2レイヤー以上 | なし | 全点を1つにまとめた COPC |
| ラスタ化 | 選んだ1レイヤー | セルの大きさ・セルの値(Z の最小/最大/平均、点数、強度の平均、色の平均)・数える分類(すべて/地表のみ) | **GeoTIFF**(成果物。レイヤーは作らず、元のレイヤーも隠さない)。ウィンドウでプレビューを見ながら設定する。詳しくは「3-E. ラスタ化のウィンドウ」 |

## 2. 入口

| 操作 | 最初に呼ばれるもの |
|---|---|
| カット(多角形を「切り出す」で確定) | `src/app/canvas-tools.ts` の `finishPolygon(tools)` → `extractFromLayer(..., "カット")` |
| 断面(厚みと高さを確定) | 同 `confirmSection(tools, settings)` → `extractFromLayer(..., "断面", normal, section)`。成功して新しい断面のレイヤーが選ばれると、右下に[断面図のパネル](#3-d-断面図2d-のパネルg2-3)が開く |
| 合成(ツールバーの「合成」) | `src/ui/toolbar/buttons/MergeLayersButton.tsx` の `onClick` → `mergeSelectedLayers(toolContext)` |

`extractFromLayer` / `mergeSelectedLayers` / `cancelTool` の実体は `src/app/point-cloud-tools.ts` の普通の関数です(R13 の `openFiles` と同じ形。F12 で飛べる)。
読む物・変える物は全部、第1引数のコンテキスト(`PointCloudToolsContext`)で受け取ります。コンテキストは `src/state/usePointCloudTools.ts`(進捗の `useState` を持つ橋渡しのフック)が最初の描画で一度だけ作り(RF-13。一時フォルダと追加の選択は `getTempDir`・`getExtraSelectedIds` で呼んだ時点の値を読む)、`useCopcViewer.ts` が `viewer.tools.toolContext` として公開し、ボタンやダイアログは `toolContext` だけを受け取ります。

## 3. 流れ

### 3-A. 共通(UI → state → datasource)

1. UI — `src/ui/toolbar/buttons/`（`MeasureButton.tsx`・`SelectPointsButton.tsx`・`SectionButton.tsx`・`MergeLayersButton.tsx`。ボタン）、`src/ui/tools/LayerToolOverlay.tsx`(多角形・断面線の表示)、`src/ui/tools/SectionDialog.tsx`(断面の厚み・高さ)、`src/ui/tools/ToolProgressDialog.tsx`(進捗とキャンセル)。
2. `src/app/canvas-tools.ts` の `listenToCanvas` — 3D ビュー上のマウス操作とキーを受け、動いている道具に Msg を送る([計測](./measure.md)と共通)。状態と決まりは `src/app/layer-tool.ts` の `updateLayerTool(model, msg, effects)` にすべてある(純粋な関数。ADR-0022)。
   - カット: `canvasClicked` が頂点(画面のピクセル座標)を貯め、最初の頂点のときのカメラの `viewProj` を覚える。描いている間は `sampleCameraEveryFrame` が毎フレームのカメラを `cameraSampled` で送り、動いていたら多角形を捨てて描き直させる(頂点が点群の同じ場所に載らなくなるため)。`polygonFinishRequested` が `pixelToNdc`(`src/state/tool-math.ts`)で NDC に直し、`{ kind: "screenPolygon", viewProj, polygonNdc }` を作る。
   - 断面: `canvasClicked` のたびに `viewer.pickPoint`(GPU の深度から3D の点を拾う)を1つずつ順番に待ち、2点を貯める。`sectionConfirmed` が `sectionBox`(`tool-math.ts`)で `{ kind: "orientedBox", center, axes, halfExtents }` を作る。2点が同じ鉛直線上なら向きが決まらないので止める。
3. `src/app/point-cloud-tools.ts` `extractFromLayer` / `mergeSelectedLayers` — 対象のレイヤーの `sourcePath`(`open()` に渡したパス)を取り、`runTool` に渡す。合成は `toolSourceLayers`(`src/state/layer-selection.ts`)で測定レイヤーを除き、2つ未満なら案内を出して終わり。
4. 同 `runTool` — 同時に1つだけ(`ctx.toolLock.running`。`openLock` と同じ、アプリの間ずっと同じ素のオブジェクト)。進捗を `ctx.setToolProgress` に流し、`source` が `WebSource` なら `source.extractToCopc` / `source.mergeCopcs`、そうでなければ `src/datasource/tauri/tauri.ts` の `extractToCopc` / `mergeCopcs` を呼ぶ。
5. 成功したら: 警告(`result.warnings`)をエラーログに出し、`ctx.addOpenedLayer(result.outputPath, ...)`(中身は `src/app/open-files.ts` の `addOpenedLayer`。ツールは `openLock` を取らない)で新しいレイヤーとして開き、`hideSourceLayers` で元のレイヤーを非表示にし(レイヤー欄のチェックを外すのと同じ `setLayerVisible`。消さず、書き換えない。失敗・キャンセルのときは表示のまま)、`focusLayer` でそこへ寄る。断面は `sectionYaw` で板を正面から見る向きにする。
   失敗・キャンセル(メッセージに「キャンセル」を含む)は `reportToolMessage` でそのまま出す(ADR-0011 のエラー表示、種別 `"tool"`)。

### 3-B. デスクトップ

1. `src/datasource/tauri/tauri.ts` `extractToCopc` / `mergeCopcs` — `invoke("extract_copc", { path, filter, tempDir })` / `invoke("merge_copcs", { paths, tempDir })`。進捗はツール専用の `tool-progress` イベントを `withToolProgress` が `onProgress` に流す（変換の `conversion-progress` とは別。RF-3）。
2. `src-tauri/src/tools.rs` `extract_copc` / `merge_copcs`(非同期の Tauri コマンド) — `content://` は未対応エラー。出力先は `tool_output_path`(一時フォルダ配下の `pcv-tools/<名前>-<時刻>-<連番>.copc.laz`)。一時ファイルの置き場所は `conversion.rs` の `resolve_spill_dir` + `redirect_os_temp_dir`(変換と共通)。
3. 同 `run_tool` — 同時に1つだけ(`ConversionState::begin` で変換と同じ枠を取る。変換中なら「別の変換またはツールの処理が進行中です」。逆にツールの実行中に変換が要るファイルを開いても、同じ文で断る。F17)。`spawn_blocking` で別スレッドに出し、`catch_unwind` で panic を文字列のエラーにする(ADR-0015)。キャンセルは変換と同じ `cancel_las_conversion`。
4. カット・断面: `crates/pcv-convert/src/extract.rs` `extract_path`(CP-1)
   1. `ExtractFilter::validate`(頂点が3つ以上・数値が有限、など)。
   2. ヘッダーだけ `las::Reader` で読み、`StreamingLayout` と出力メタデータ(`write_metadata::copc_write_metadata_from_source_header`)を作る(`merge.rs` と同じ関数)。
   3. `select_nodes` — 元の COPC の hierarchy から、条件と交わりうるノードだけを選ぶ(`ExtractFilter::may_intersect`。**保守的**で、迷ったら読む。最終判定は点ごとの `contains`)。
   4. `cut_nodes_until_done` — 論理コアと同じ数（Android は最大8）のスレッドで、ノードを1つずつ受け取って `NodeCutter::cut` に渡す。全部の点が条件に合うノードは圧縮されたまま写し、一部だけ合うノードは残す点を圧縮し直す。
   5. 残るノードが1つも無ければ、出力を作らず `ExtractError::EmptySelection`(「選んだ範囲に点がありません」)。
   6. `copc_writer::write_copc_from_nodes` — 元の八分木の形とノードの番号のまま書き出す。一時ファイルは使わない。
5. 合成: `crates/pcv-convert/src/merge.rs` `merge_paths_and_timings`(複数ファイルの変換と同じ関数。COPC も `las::Reader` が LAZ として読める)。`summarize_headers_lenient` の CRS の扱いは[変換の中身](./conversion.md)の 3-C を見てください。
6. `ToolOutput { output_path, point_count, warnings }` を返す。合成の `point_count` は申告点数の合計(`declared_points_total`)。

### 3-C. Web

1. `src/datasource/web/web-tools.ts` `webToolsOf` の `extractToCopc` / `mergeCopcs` — 入力は `registerFile` 済みのキー(`"file:N"`)だけ(`inputFile`)。OPFS が使えるか、空き容量(`web-free-space.ts` の `checkInsufficientSpace`)を確かめ、`extractStart` / `toolMergeStart` の要求を Worker に送る。
2. カット・断面: `src/datasource/web/worker/tools.ts` `handleExtractStart` → `runExtract`
   1. `opfs.withConversionLock`(変換と同じロック。空いていなければ、前の処理の片付けが終わるのを3秒まで待つ。他のタブで変換中なら失敗)。
   2. 一時ファイルのプールと出力ハンドルを作り、`new WasmExtractor(file, filter, handles, outputHandle, outputName, maxPointsPerNode)`(`crates/pcv-wasm/src/extract.rs`)。
   3. `extractor.feed(CONVERT_BATCH_SIZE)` をバッチごとに呼ぶ(中で `ExtractPoints` から点を取り `SpillWriter::push`)。バッチの間に `yieldToEventLoop` してキャンセルを受け取り、`tool-progress` を返す。
   4. `extractor.finish()` — 0点なら「選んだ範囲に点がありません」で失敗。そうでなければ `write_copc_from_spill_with_fs_and_timings` を `OpfsScratchFs` で呼ぶ。**この間はキャンセルできない。**
   5. `opfs.writeToolOutputMeta` の後 `tool-done`。成功・失敗とも `finally` で一時ファイルを消す(失敗時は出力も消す)。
3. 合成: `toolMergeStart` → `handleConvertMultiStart` → `runMultiConversion`(複数ファイルの変換と同じコード)。結果だけは `toolRequestIds` に入っている id について、`convert-*` を `tool-*` に書き換えて送る(`translateForTool`)。アプリ全体の変換のリスナー(「変換結果を開く」)が反応しないようにするため。
4. `web-tools.ts` `runTool` — `tool-done` を待ち、`opfs.getConvertedFile` で OPFS の出力を `File` として取り出し、`registerFile` で新しいキー(`"file:N"`)にして `outputPath` として返す。以降は 3-A の step 5。

### 3-D. 断面図(2D のパネル。G2-3)

断面が成功すると、新しいレイヤーに断面の情報(`ViewerLayer.section` = A・B・上方向・厚み。`src/state/layers.ts` の `SectionInfo`)を持たせ、
**選んでいるレイヤーが断面のレイヤーのとき**、画面の右下に **2D の断面図**を出します(狭い画面では下に横幅いっぱい)。選択が断面でないレイヤーや「なし」に変わると消え、閉じるボタンはありません(G2-T14)。元のレイヤーは 3-A step 5 のとおり非表示のままです。

開閉は `src/state/useCopcViewer.ts` の `useEffect` 1つが `selectedLayerId` を見て、`section-view.ts` の `followSelectedLayer(ctx, selectedLayerId)` を呼ぶだけです。選択を変える場所(一覧のクリック・複数選択・ツールが作ったレイヤーの自動選択・レイヤーの削除)は多いので、値を1か所で見て漏れを無くしています。断面のレイヤーなら `openSectionPanel`(別の断面が開いていれば切り替え。同じレイヤーが開いていれば点を読み直さない)、そうでなければ `closeSectionPanel` です。ヘッダーの「拡大」(`data-testid="section-panel-enlarge"`)は `toggleSectionEnlarged` で、パネルを画面の中央に幅・高さとも約 85〜90% で出します(狭い画面でも同じ。レイヤーの引き出しやツールバーより前の `z-[25]`、進捗の表示 z-30 とダイアログの後ろ)。押すと「縮小」になり右下に戻ります。パネルが閉じると縮小に戻ります。「全体を表示」は点が全部入る表示に戻すボタンです。

1. `src/app/layer-tool.ts` の `confirmSection` が作った A・B・`up`・厚みを、効果 `extractSection`(`src/app/canvas-tools.ts`)が `extractFromLayer(..., "断面", box.normal, section)` に渡す。`runTool` は `addOpenedLayer(..., section)` でレイヤーに持たせる。新しいレイヤーは自動で選択されるので、上の `followSelectedLayer` がパネルを開く。
2. `src/app/section-view.ts` `openSectionPanel` — レイヤーの点を `(s, z)` で読む。`s` = A から A→B の水平方向への距離、`z` = 上方向の高さ(どちらもファイルの単位)。
   - デスクトップ: `src/datasource/tauri/tauri.ts` `readSectionProfile` → Tauri コマンド `read_section_profile`(`src-tauri/src/copc_state.rs`。開いているファイルの世代番号で読む。`spawn_blocking` + `catch_unwind`)。バイナリをそのまま返す。
   - Web: `src/datasource/web/web-tools.ts` の `readSectionProfile` → `web-processing.ts` の `openInProcessing` で処理用の Worker にも点群を開き(最初の1回だけ) → Worker の `sectionProfile` メッセージ → `WasmCopcFile.readSectionProfile`(`crates/pcv-wasm/src/lib.rs`)。`ArrayBuffer` を転送で返す。
   - Rust の本体は `crates/pcv-core/src/profile.rs` `read_section_profile`。ノードを1つずつ読み、**返す点は最大 200 万点**(既定)。点数が上限以下なら全部、超えるなら `(s, z)` の細かい格子(セルは上限以下)の1セルに最初の1点だけ残す。メモリは上限×12 B(約 24 MB)で、点数に比例しません(テスト: `never_returns_more_than_the_cap_and_still_covers_the_whole_section`)。
   - バッファの形は `src/datasource/api/section-profile.ts`(24 B のヘッダー + 1点 12 B: f32 s, f32 z, u8 r, g, b, 分類)。RGB があれば RGB、無ければ分類の色(`classificationToColor`)で塗る。
3. 状態は `src/app/section-view.ts` の `SectionViewContext.state`(小さなストア。開いているレイヤー・点・表示(拡大と位置)・パネルの大きさ)。`src/state/useSectionView.ts` は `createSectionViewContext` で一度だけ作り、`useStore` で読むだけ。手順の関数はストアの `get()` で最新を読むので、描き直しの前に続けて届いたポインタやホイールの動きも、前の動きの結果から計算する(RF-13)。表示が `null` の間は「全部が入るように自動で合わせる」(`effectiveSectionView`)。
4. 描画は `src/renderer/section-2d.ts`(React を使わない)。点を `ImageData` に直接書き(`fillSectionPixels`)、軸・目盛り・単位(m / ft。計測と同じ換算)を Canvas 2D で重ねる。縦と横の倍率は同じ(縦の強調は無い)。
5. 操作は `src/ui/section/SectionPanel.tsx` が `section-view.ts` の関数に渡すだけ。ホイールとピンチは `zoomAt`、右ボタンのドラッグ・右ボタンの長押し・2本指のドラッグは `panBy`(計算は `src/app/section-math.ts`)。ブラウザの右クリックメニューは出さない。
   右クリック(動かさず短く)・1本指の長押しは GL と傾斜角を出します(下の 7)。線のなぞり修正は下の 8 です。
6. **断面線(地表の線。G2-4)**。断面のレイヤーが開いたあと、`extractFromLayer` が続けて `src/app/point-cloud-tools.ts` の `computeSectionLine` を呼びます。
   - なぜ元のレイヤーから読むか: 断面の板は薄く、CSF の布を落とすには周りの地形が要るから。`SectionInfo.sourceLayerId` の元レイヤー（非表示のまま開いている）から、A→B の左右 20 m(ファイルの単位に換算)の帯だけを読みます。
   - 断面ダイアログに CSF のプリセット(標準 / 急勾配。既定は標準)の選択がある(`SectionDialog.tsx`。`sectionLineRequestFor` が m をファイルの単位に換算)。
   - Rust の本体は `crates/pcv-core/src/section_line.rs` の `SectionLineJob`。帯の座標系 `(s, t, 高さ)`(`t` は線の左右)に布を置き(布の格子が断面に揃う)、1回目の読みで IHV、`Cloth::step` を10回ずつ、2回目の読みで `is_ground`。**各セルについてセルの中心に最も近い地表の点だけ**を残し(メモリは点数でなくセル数。上限 200 万粒子を超える帯は断る)、その点で Delaunay の TIN(クレート `spade`)を作って、`t = 0` に沿って布の解像度ごとに高さを読みます。建物の下は三角形がつなぎます(辺の長さの上限なし)。凸包の外は線が出ません(凸包は直線を1区間でしか切らないので、途中で切れることはなく、端が短くなるだけです)。
   - 小さな手順(`advance`)に分けてあり、デスクトップは Tauri コマンド `compute_section_line`(`tools.rs`。進捗は千分率、キャンセルは既存のツールのキャンセルと同じ旗)、Web は `WasmSectionLine` を Worker の `sectionLineStart` から `advance` で回し、30 ms ごとにイベントループへ戻ってキャンセルを受けます。進捗は既存の `ToolProgressDialog`(`showAsPercent`)。
   - 結果は `ViewerLayer.section.line`(`original` と `history`。`history` は編集履歴で、`history.present` が今の線。G2-5 の「計算した線に戻す」のため `original` は変えずに持つ)に入り、`section-2d.ts` の `drawGroundLine` が二次色(オレンジ)の 2 px の線で点の上に描きます。計算に失敗・キャンセルしたら、エラーログに出し、パネルは点だけのままです。
7. **GL・傾斜角と 3D の断面線(G2-6・G2-8)**。
   - 右クリック(動かさず短く)・1本指の長押しは `section-view.ts` の `showGroundLevelAt(ctx, x)` に届きます。クリックした位置の `s` で、レイヤーの状態(`section.line.history.present`)から線を読み(コピーを持たないので、G2-5 の編集・元に戻すもそのまま反映される)、`section-3d.ts` の `groundLevelAt` で **GL**(線の高さの線形補間)と **傾斜角**(`s − 1 m` と `s + 1 m` の線の高さを結んだ傾き。範囲の端では窓を端で止める。幅は定数 `SLOPE_HALF_WINDOW_M`、ファイルの単位への換算は `csf-params.ts` と同じくレイヤーの CRS の係数)を出して `groundLevel` の状態に入れます。線の範囲外・線が無いときは何も出しません。
   - 断面図のパネルの上に「右クリック（長押し）で GL と傾斜角」の案内と、GL の点・文字(`GL 128.15 m / 傾斜 +0.2° (+0.4%)`。m / ft は表示の単位)が出ます。マウスの位置の `s` は `cursorS` の状態に入り、パネルに細い縦線と線上の点を出します。
   - 3D の画面には `src/ui/section/SectionLineOverlay.tsx` が、断面線を二次色(オレンジ)の折れ線として描きます。`(s, z)` を `sectionToWorld`(Rust の `SectionAxes` と同じ式。点 = A + s×向き、高さは上向き)で 3D に戻し、計測の線(`MeasureOverlay`)と同じく毎フレーム画面に投影して SVG で描くので、WebGPU の線のパイプラインは足していません。そのため線は点群に隠れず、いつも手前に出ます(受け入れ済み)。同じ `s` の所のカーソルの点と、GL の印・文字も出ます。開いている断面のレイヤーが表示中で、線があるときだけです。
8. **なぞって断面線を直す(G2-5)**。断面図の上で、マウスの左ボタンを押したままなぞる、またはタッチで1本指でなぞると、なぞった範囲の断面線がなぞった形に置き換わります。
   - 処理は `section-view.ts` の普通の関数です。`sectionPointerMove` が、左ボタンが `DRAG_THRESHOLD_PX`(5 px)を超えて動いた、または1本指で `classifyOneFinger` が `"trace"` になったら `extendTrace` を呼び、動いた点を `screenToSection` で `(s, z)` にして `gesture.trace` に溜めます(押した位置が最初の点)。溜めている間の点は `SectionViewState.trace` にも入れ、`SectionPanel.tsx` の `SectionMarks` が黄色の折れ線で描きます(離したら `null`)。
   - 離すと `commitTrace` が `section-math.ts` の `replaceRange`(なぞった点の `s` の範囲 [最小, 最大] にある線の点を捨て、なぞった点を入れる)で新しい線を作り、`section-3d.ts` の `profileToGroundLine` で `SectionGroundLine` に戻して(`edited: true` を付け、`groundPoints`・`cells` は元のまま)、`pushEdit` で履歴に積みます。履歴はレイヤーの状態(`section.line.history`)にあり、`setLayerSectionLineHistoryInList` で書き換えます。3D の断面線も同じ状態を読むので一緒に変わります。
   - 動かずに離した左クリックは何もしません。右ボタン(平行移動・GL)、ホイールの拡大縮小、2本指の操作、長押しの GL は変わりません。2本指目が付いたら、1本目のなぞりは捨てます(その指だけが残っても、そのジェスチャーの間は新しく始めません)。線がまだ無い(計算中・失敗)ときは、なぞりを始めません。
   - 断面図のヘッダーの3つのボタン(線があるときだけ出る)。「元に戻す」(`undoSectionLine`。`data-testid="section-undo"`)・「やり直す」(`redoSectionLine`。`section-redo`)は `canUndo`・`canRedo` で押せるかを決めます。「計算した線に戻す」(`resetSectionLineToComputed`。`section-reset-line`)は `pushEdit(history, original)` なので、これも元に戻せます。Ctrl+Z は付けていません。

### 3-E. ラスタ化のウィンドウ(G1。他のツールと違い、新しいレイヤーを作らない)

「ラスタ化」ボタンは、選んだ点群レイヤーのための大きめのウィンドウ(`src/ui/tools/RasterWindow.tsx`)を開きます。
結果は点群ではなく**画像のファイル**なので、レイヤーにはしません。手順は `src/app/raster-window.ts` の普通の関数で、状態は `src/state/useRasterWindow.ts` が持ちます。

1. **開く**(`openRasterWindow`): COPC の**上のほうのレベルだけ**(点の合計が約 300 万点以下になる深さまで。`RasterPoints::coarse`)を1回読み、
   間引いた点として Rust 側に持ちます(デスクトップは Tauri の状態 `RasterPreviewState`、Web は Worker の `WasmRasterPreview`)。持てる点数には上限があるので、メモリは点数に比例しません。
2. **プレビュー**(`changeRasterSettings`): 値(RGB・標高の平均/最小/最大・点数・強度)・分類(すべて/地表のみ)・セルの大きさのどれかを変えるたびに、持っている点を長辺 約 1024 セルの格子に足し直して、
   Canvas 2D の `ImageData` に描きます(ファイルは読まない)。空のセルは透明(市松模様)。色は `pcv-core/src/raster/color.rs` の1か所(標高・点数・強度は最小〜最大を `colormap.ts` と同じ配色に、RGB はそのまま)。
   プレビューは間引いた点から作るので目安です(最小・最大は外れうる)。
3. **書き出す**(`exportRaster`): 全点を指定のセルの大きさで1回読み、GeoTIFF を書きます(進捗とキャンセルはほかのツールと同じ進捗ダイアログ)。
   「色付き」(既定)は、プレビューと同じ色の **8bit RGBA**(Windows のフォトで見たとおりに開ける)。色の範囲はプレビューの最小〜最大を引き継ぎます。「値のまま」は float32(RGB は 16bit RGBA)。
   どちらも `ModelPixelScale`・`ModelTiepoint`・EPSG のタグが付きます。デスクトップは先に保存ダイアログで場所を聞き、Web はダウンロードします。
4. **閉じる**(`closeRasterWindow`): 持っていた間引いた点を捨てます。

陰影(hillshade)は付けません(所有者の決定)。

### 読み側の中身(`ExtractPoints`)

`crates/pcv-core/src/extract.rs`。`pcv-core` に置いてあるのは、デスクトップ(`pcv-convert`)と Web(`pcv-wasm`)の両方が使えるように(wasm32 でビルドでき、Tauri に依存しない)です。書き出しはここでは行いません。

- `ExtractPoints::new` — 対象ノードを `pending`(キー順)に積む。点はまだ読まない。
- `Iterator::next` → `load_next_node` — ノードを1つ `CopcReader::read_node` で読み、`contains` を通った点だけ `current` に入れる。読んだ点は次のノードを読む前に捨てる。
- `set_node_callback` — ノードを読むたびに進捗とキャンセルの確認を行う。一致する点が少ないとき、書き出し側は長く何も受け取らず、書き出し側のキャンセル確認だけでは遅いため。

### 3-F. 点群を書き出す(新しいレイヤーを作らない)

リボンの「書き出す」は、選んでいる点群のレイヤーの COPC を保存します。点の中身は変えず、ファイルをそのまま写します。

1. プラグイン `pcv.export`（`src/plugins/export/`）が、選んでいるレイヤーが点群のときだけボタンを押せるようにします。押すと `host.layers.exportPointCloud(layerId)` を呼びます。
2. `exportPointCloudLayer`（`src/app/export-point-cloud.ts`）が、ほかのツールと同じ錠（`toolLock`）を取り、レイヤーの名前からファイル名を作ります（`export-file-name.ts`）。
3. デスクトップは保存先を選び、`export_point_cloud`（`src-tauri/src/export.rs`）が写します。写し先と同じフォルダの `pcv-export-*.part` に 8 MiB ずつ書き、終わったら名前を変えます。中止と失敗では `.part` を消し、前からあったファイルは変えません。保存先が次のどれかと同じなら、書かずにエラーにします。書き出す元のファイル、開いている別のレイヤーのファイル、開いている点群の変換元のファイル（`CopcState` が変換のときに覚えます）。開いているファイルと変換元は、写し始める前と、名前を変える直前の2回確かめます。変換結果のファイルに上書きするときは、名前を変える直前に変換の目印（`.meta`）を消します。この目印は、前のバージョンが元のファイルの隣に作った変換結果に付いています。アプリが変換結果を置くフォルダは、後の変換や「保存領域」の操作で中のファイルが消えるので、保存先に選ぶと断ります（[変換の流れ](./conversion.md)）。
4. Android は、選んだファイル（`content://`）に直接書きます（`export_to_new_document`）。別の名前で書いて入れ替える方法が使えないので、中身のあるファイルと、長さを確かめられない保存先には書かず、エラーにします。中止と失敗では、書きかけの中身を消します。空のファイルは残ります。書き出している間にアプリが終了すると、途中で切れたファイルが残ります。
5. Web は開いた `File` をそのままダウンロードします。進捗はブラウザが出します。

## 4. データの形・メモリとディスクの上限

- 条件の形(`ExtractFilter`): 画面の多角形は `{ kind: "screenPolygon", viewProj(16要素・列優先), polygonNdc }`、板は `{ kind: "orientedBox", center, axes(単位ベクトル3本), halfExtents }`。座標はファイルの実座標(f64)。TS の型は `src/datasource/api/tools.ts`、Rust の型は `crates/pcv-core/src/extract.rs`(camelCase の JSON から読む)。
- デスクトップのカット・断面が同時に抱える量は**バイト数で制限**しています(`byte_budget.rs`。デスクトップ 256 MiB、Android 64 MiB)。点の総数には比例しません。テスト: `crates/pcv-convert/src/extract.rs` の `held_bytes_do_not_grow_with_the_point_count`。Web は1ノード分です。
- 今の方式の実測は `TaskSheets/CP-1-cut-copies-nodes.md` にあります。
- CP-1 より前の方式の実測(`TaskSheets/L2-layer-tools.md` の L2-C。**別の重い変換が同時に動いている状態**の数字で、速度として読まないこと):
  - `autzen-classified.copc.laz`(10,653,336点)から 1,156,505 点を抽出: 278ノード中47を読み、1.58秒、メモリ(private)のピーク 30.4 MiB。
  - 渋谷の合成(347,797,138点)から 154,661,111 点を抽出: 6462ノード中2943を読み、421.4秒、メモリ(private)のピーク 274.3 MiB(全点を持てば約6GB の見積もり)。ワーキングセットは 9,577 MiB まで上がったが、これは spill の mmap のページキャッシュと見られる(未検証)。
- 書き出し側の上限は[変換の中身](./conversion.md)の表と同じ(copc-writer を共有)。
- 結果の COPC: デスクトップは一時フォルダ(設定で選んだ場所)の `pcv-tools/` 配下、Web は OPFS。

## 5. 関連する ADR・タスクシートと落とし穴

- ADR: [ADR-0018](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0018-layer-centric-operations.md)(レイヤーから新しいレイヤーを作る)、[ADR-0015](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0015-error-handling-incremental.md)(エラー処理)、[ADR-0011](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0011-gpu-error-visibility.md)。
- タスクシート: `TaskSheets/L2-layer-tools.md` の L2-C(抽出エンジン・合成・CRS 無し)、L2-F(UI)、L2-G(Web で大きな COPC を合成できなかった原因)。
- 確かめたこと: 実ブラウザ(Edge、NVIDIA の実 GPU)で、autzen から多角形の選択(3,123,595点)、断面(8,897点)、小さなレイヤーの合成(合計と一致)が動いた(L2-F の記録)。
  autzen を2つ合成する Web の失敗は、`laz` の seek の修正後に 21,306,672点で動いた(L2-G の記録)。
- 確かめていないこと: **デスクトップの Tauri コマンドを、動いているアプリから呼んだ確認はない**(Rust の単体テストだけ)。Android(`content://` は未対応)。Chrome と Firefox。タッチ操作。
- 落とし穴:
  - 多角形はカメラが動くと捨てられます(頂点が点群の同じ場所に載らなくなるため)。仕様です。
  - カットは奥行きを区別しません。斜めから見ると、多角形の後ろの同じ視線上の点も入ります(設計どおり)。
  - Web の合成は入力の大きさに上限があります。autzen と beer の合成は 77,501,432点で「spill size overflow」になりました(wasm32 の 4 GiB を超える既知の上限。L2-G)。
  - Web では合成の結果が `convert-*` として届くと、アプリが「変換結果を開く」と誤解します。`toolRequestIds` と `translateForTool` はそのためにあります。
  - 合成で CRS が無いファイルを通すと警告が出ます。CRS を持つファイル同士の食い違いは止まります(`CrsId` の比較。`Crs` 列挙型は対応外の CRS を「不明」にしてしまうので、比較には使わない)。
