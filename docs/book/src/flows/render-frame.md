# 毎フレームの描画

## 何をするか

`requestAnimationFrame` のたびに、カメラを進め、点予算を決め、**見えているレイヤー全部から**今描くノードを選び、
足りないノードをローダーに頼み、画面に出る物が前に描いたときと違えば、選んだノードを WebGPU で描きます。
違いが無いフレームは何も描かず、画面には前の絵が残ります（AO-1）。
UI（React）はこの間まったく関わりません。統計だけが 500ms ごとに UI へ戻ります。

## 入口

`src/renderer/point-cloud-renderer.ts` の `PointCloudRenderer.renderOnce(time)`（`start()` が張った `requestAnimationFrame` から毎フレーム呼ばれる）。

## 流れ

1. `renderOnce` — `gpu.isReady()` でなければ何もしない（デバイス消失中など）。fps 用の時刻を `frameTimestamps` に積む。
2. **カメラを進める** — `camera.update(経過時間)`（`src/renderer/orbit-camera.ts` の `OrbitCamera`。慣性・ズーム・視点移動）。
   動きを使うかは `motionEnabled()`（設定のアニメーション **かつ** OS の「視差効果を減らす」がオフ）で毎フレーム決める。
3. **点予算を決める** — `src/renderer/auto-point-budget.ts` の `stepAutoPointBudget(state, frame)`（純粋関数）が、次を順に行う。
   - 直近のフレーム間隔を `allFrameDeltasMs` と `recentFrameDeltasMs` に積む。`recentFrameDeltasMs` に積むのは、前のフレームで描いたとき（`previousFrameDrawn`）だけ。描かなかったフレームの短い間隔を「速い」と数えないため。`allFrameDeltasMs` に20フレームたまったら、短いほうから5番目の間隔をリフレッシュ周期の推定（`updateRefreshIntervalEstimate`、`src/renderer/point-budget.ts`）に渡す。止まって点予算を引き上げている間は、まだ推定が無いときか、今の推定より短いときだけ渡す。
   - 止まったときの引き上げ（HQ-2。判定の本体は `src/renderer/idle-boost.ts` の `stepIdleBoost`）: カメラが `IDLE_BOOST_DELAY_MS`（500ms）
     止まったら点予算を上限（`AutoPointBudget.max`）まで上げ、動いたらその**描く前に**元の値へ戻す。
     止まっている間は AIMD を呼ばない（戻すときに2つの間隔の記録を捨てて AIMD をやり直す）。
   - フレーム時間に合わせた増減（止まっておらず、前のフレームで描いたときだけ）: `evaluatePointBudget`（`point-budget.ts`）に直近のフレーム間隔を渡し、
     vsync に間に合っているかで予算を増減する（AIMD）。モバイルでは60fpsでなく30fpsを目標にし、動かしている間も点を多く残す（`device-profile.ts` の `MOBILE_MOVING_FRAME_TARGET_MS`）。手で予算を決めると自動調整は止まる（`setPointBudget`）。
   ノードを選ぶための読み込みの枠と、読み込んだノードを残しておく量は、`pointLoadLimits` が分けて決める。枠は点予算の上限の2倍で、タッチの端末でカメラが止まっている間だけ3倍にする。残しておく量はデスクトップが2倍、タッチの端末が4倍で、`useBudget` がキャッシュの上限にする。どちらも上限があり、動かしている間に点予算が下がっても読み込んだノードは捨てない。
4. **行列を作る** — `perspective`・`camera.viewMatrix()`・`multiply`（`src/renderer/mat4.ts`）で `viewProj` を作り、`frustumPlanes`（`frustum.ts`）で視錐台の面を得る。
   描くときに `lastFrame`（`last-frame.ts` の `LastFrame`。行列・投影・描画の設定）へまとめて保存する（ホイール・ダブルクリック・ピックが使う）。
5. **ノードを選ぶ** — `visibleLayersOf(layers)`（`layer-table.ts`。`visible` が真のレイヤーだけ）を `SelectionLayer`（`keyPrefix` と `hierarchy`）にして、
   `src/renderer/node-selection.ts` の `selectNodesForLayers(...)` を呼ぶ（クラスのフィールドに触らない純粋関数）。
   - レイヤーごとに octree の根から子へたどる。視錐台の外（`aabbIntersectsFrustum`）の部分木には降りない。
   - **LOD A**: 先祖の点だけで点間隔が `MIN_NODE_SPACING_PIXELS`（0.5px）より細かくなるノードは候補にしない（画素より細かい点は読んでも見た目が変わらない）。
   - **全レイヤーを一つの候補リストに入れ、点予算と読み込みの上限を一つずつ共有する**。レイヤーごとに分けない。
   - 粗いノードから順に、読み込みの上限（`cache.maxPoints`）まで採用する。
   - 描く点の合計が点予算に収まるいちばん高い点の密度を探す（`src/renderer/point-density.ts` の `densityWithinBudget`）。
   - キャッシュ済みは `toDraw`、描く点の範囲は `portions`、未取得は `wanted`。読み込む順は、粗いノードと画面の中央に近いノード（`center-priority.ts` の `centerPriorityWeight`）が先。
   ノードのキーは `"<通し番号>:<ノードキー>"`（`src/renderer/layer-key.ts`）で、レイヤーごとに分かれる。
6. **ローダーに頼む** — `loader.setWanted(selection.wanted, (key) => cache.has(key))`（`src/renderer/node-loader.ts` の `NodeLoader`）。
   同時要求数を絞って `readLayerNode(key)` を呼び、キーの前置きからそのレイヤーの `readNode`（= `DataSource.readNode(cloudId, nodeKey)`）に届く。
   届いたら `handleNodeLoaded` → `gpu.createCachedNode`（点を区画ごとに並べ直す。`src/renderer/point-cells.ts`）→ `cache.set`。そのレイヤーの強度の範囲と、見つかった分類（`foundClasses`）もここで足す。
   読み込み中に消されたレイヤーの結果は捨てる（`StaleNodeRequestError`・通し番号が無い場合）。
7. **フェードインの起点** — 初めて `toDraw` に入ったノードに `firstDrawnAtMs = time` を刻む。
8. **描くかどうかを決める** — `DrawFrameOptions`（背景・グリッド・EDL・レンダースケール・`nodeStyle`・`nodePortion`・カメラ位置・上方向）を組み、`drawIfChanged` が画面に出る物を `ShownFrame`（`src/renderer/shown-frame.ts` の `shownFrameOf`）にまとめる。
   - 中身は、`viewProj`、キャンバスの大きさ、地図のタイルの版（`MapTilePass.version`）、見えているレイヤーの着色設定（隠す分類を含む）、`DrawFrameOptions` の値、ノードごとのフェードの進み・描く点の範囲・点の見た目。
   - 前に描いたものと `showsTheSame` で比べ、同じならここで終わる。`getCurrentTexture` を呼ばないので、画面には前の絵が残る。
   - 次のときは比べる相手を捨てて必ず描く: キャンバスの大きさを変えた後（`applyCanvasSize`。大きさを設定すると絵が消える）、GPU を作り直した後（`handleDeviceRecovered`）、タブの表示・非表示が切り替わった後（`visibilitychange`）。
   - `DrawFrameOptions` に足した値は `nowMs` と2つの関数を除いて自動で比べる対象になる。**それ以外の道で画面に出る物を足すときは、`ShownScreen` か `ShownNode` にも足す。** 足し忘れると、その値を変えても画面が変わらない。
   - 計測の線・断面の線・カットの範囲などはキャンバスに重ねた DOM なので、ここには含まれない。
9. **描く** — 見えている各レイヤーについて `ensureColorBuffer(layer)` で uniform バッファを得て `gpu.writeColorSettings` で着色設定を書き、
   `src/renderer/gpu-resources.ts` の `GpuResources.drawFrame(viewProj, width, height, selection.toDraw, drawOptions)` を呼ぶ。
   標高の範囲は LAS ヘッダーの実データ範囲（`CloudInfo.min/max`）、強度の範囲はノードが届くたびに広げた値。**どちらもレイヤーごと**。隠す分類（256 ビット）も同じ uniform に入り、`points.wgsl` の頂点シェーダがその分類の点を捨てる。
   - EDL オン: パス1で点群だけをオフスクリーンの色＋深度へ描く → 空・グリッドをスワップチェーンへ → EDL 合成パス（`edl.ts`）。
   - EDL オフ: 一つのパスで背景と点群を直接スワップチェーンへ描く。
   - ノードごとに `options.nodeStyle(node)`（= `PointCloudRenderer.nodeStyleOf` が**ノードのキーの前置きからレイヤーを引いて**点の形と大きさを返す）で
     丸/四角のパイプラインを選び、点の大きさは `sizePx × canvasPixelsPerCssPixel`。着色はノードの bind group が指すレイヤーの uniform バッファが決める。
10. `updateStats(time, visibleLayers.length)` — `STATS_INTERVAL_MS`（500ms）ごとに `onStats` を呼ぶ。描かないフレームでも呼ぶ。fps は `requestAnimationFrame` が回った回数で、描いた回数ではない（止まっている間も、画面の更新の速さに近い値になる）。
    受け口は `src/app/frame-stats.ts` の `receiveFrameStats` で、3つを順に呼ぶ: `src/app/display-settings.ts` の `receiveStats`（`stats` と、自動調整で変わった点予算を `viewer.display` のストアへ写す）、`syncViewWithStats`（視点の名前とレイヤーの有無）、`samplePreviewSwitch`（変換中の下見から COPC への切り替えを見る）。

## 状態の持ち場所

| もの | 持ち主 |
|---|---|
| カメラ・点予算の実値・キャッシュ・ローダー・各レイヤー（`RendererLayer`）・直近のフレーム（`LastFrame`） | `PointCloudRenderer`（React は持たない） |
| 画面に出す点予算・fps などのコピー（`stats`） | `viewer.display.stats`（`receiveStats` が 500ms ごとに更新。読むのはステータスバーと詳細統計だけ） |
| 点予算・背景・グリッド・EDL・レンダースケールなどの設定値 | `viewer.display.settings` のストア。`src/app/display-settings.ts` の関数が renderer に流す（[設定と単位](./settings.md)） |
| レイヤーごとの着色・点の形・大きさ | renderer の `RendererLayer.colorMode`・`style`。UI 側の写しは `LayerContext`（[レイヤー操作](./layers.md)） |

## 関連と落とし穴

- [ADR-0009](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0009-adaptive-render-settings.md)・
  [ADR-0010](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0010-lod-priority-and-point-budget.md)（点予算の自動調整。ラチェットの不具合の経緯）、
  `TaskSheets/HQ-high-quality-mode.md`（LOD A・止まったら上限）、`TaskSheets/L1-multi-layer.md`（複数レイヤー）、
  [ADR-0011](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0011-gpu-error-visibility.md)（GPU エラーの可視化）。
- 点を選ぶ処理（`readDepthWindow`）は、最後に描いたときの深度を読む。描かないフレームでは深度も変わらないので、結果は同じになる。
- **選択の本体は純粋関数、WebGPU を叩くのは `gpu-resources.ts` とパスごとのファイル（`point-pass.ts` など）だけ。** 数式やアルゴリズムを直すなら `vitest` で確かめられる前者、
  描画の見た目なら後者。`point-cloud-renderer.ts` は「いつ何を渡すか」だけを持つ。
- 非表示のレイヤーは選択の対象にならず、ロードも要求されない。表示に戻すとそこから読み直す。
- 標高の範囲を octree のセル（立方体）から取ると「標高が全部同じ色」になる（実機で起きた）。必ず `CloudInfo.min/max`。
- 点予算の自動調整は、60Hz で「下がる一方で二度と増えない」不具合を三段階で直した。`point-budget.ts` を触る前に ADR-0010 の追記を読むこと。
- 緑のテストでも画面は真っ黒になりうる（EDL の `depthStencil` 宣言漏れ）。描画を触ったら実ブラウザで見る。
