# レイヤー操作

## 何をするか

開いた点群と計測結果は、すべて**レイヤー**として左のパネルに並びます。ここでは、レイヤーの
表示・非表示、選択（クリック／Ctrl／Shift）、着色と見た目、カメラの移動、削除の流れを書きます。
どの操作も「**UI 側の一覧（ストア）を更新する**」と「**renderer のレイヤーを更新する**」の二つを、`src/app/layer-operations.ts` の関数が一緒に行います。

## 入口

UI の入口は `src/ui/layers/` の三つ。いずれも `src/app/layer-operations.ts` の関数を、レイヤーの塊 `LayerContext`（`viewer.layers`）を第1引数にして直接呼ぶ（例: `toggleLayerShown(layers, id)`）。

| 操作 | 最初に呼ばれる UI | 呼ばれる関数（`layer-operations.ts`） |
|---|---|---|
| 表示・非表示 | `LayerList.tsx` の行のチェックボックス | `toggleLayerShown(id)` |
| 選択 | `LayerList.tsx` の行の `onClick` | `selectLayer`／`toggleLayerSelection`（Ctrl・Cmd、メニューの「一緒に選ぶ」「選択から外す」）／`selectLayerRange`（Shift） |
| 移動 | `LayerList.tsx` の行の `onDoubleClick`、右クリックメニュー（`LayerContextMenu.tsx`）、`LayerActions.tsx` の「移動」 | `focusLayer(id)` |
| 着色 | `LayerActions.tsx` の「着色」→ `src/ui/dialogs/ColorModeDialog.tsx` | `setLayerColorMode(id, mode)` |
| 見た目 | `LayerActions.tsx` の「見た目」→ `src/ui/dialogs/AppearanceDialog.tsx` | `setLayerPointShape(id, shape)`・`setLayerPointSize(id, px)` |
| 削除 | `LayerActions.tsx` の削除ボタン、Delete キー（`layer-delete-key.ts` の `shouldDeleteLayerOnKey`）、右クリックメニュー | `removeLayer(id)` |

## 流れ

### 表示・非表示

行のチェックボックスは `layerShown`（`src/state/layers.ts`）が返す3つの状態を出す。押すと `toggleLayerShown` が状態に応じて動く。

| 状態 | 見た目 | 押すと |
|---|---|---|
| `all`（全部見えている） | チェックあり | レイヤーを隠す |
| `some`（見つかった分類の一部を隠している） | 横線（`indeterminate`） | 全部の分類を出す |
| `none`（レイヤーを隠しているか、見つかった分類を全部隠している） | チェックなし | レイヤーを出す。分類を全部隠していたときは、全部の分類も出す |

レイヤーを出し入れする処理は次のとおり。ツールが元のレイヤーを隠すときも、同じ関数を呼ぶ。

1. `setLayerVisible(ctx, id, visible)` — レイヤーがあれば `renderer.setLayerVisible(id, visible)`。
2. `src/renderer/point-cloud-renderer.ts` の `setLayerVisible` — `layer.visible` を変え、グリッドの高さ・大きさを見えているレイヤーに合わせ直す（`updateGridFromVisibleLayers`）。
   非表示のレイヤーは、次のフレームから**ノード選択・読み込み・描画のどれの対象にもならない**。カメラは動かさない。
3. `setLayerVisibleInList`（`src/state/layers.ts`）で作った一覧を `ctx.state.set(...)` で入れる。

### 選択（Ctrl／Shift）

1. 通常クリック: `selectLayer(id)` — 追加選択（`extraSelectedIds`）を空にし、`selectLayerInState` で主選択だけにする。
2. Ctrl／Cmd クリックと、メニュー（右クリック、タッチでは長押し）の「一緒に選ぶ」「選択から外す」: `toggleLayerSelection(id)` — `src/state/layer-selection.ts` の `toggleSelectedId` で追加・解除。主選択は「最後に選んだもの」。
3. Shift クリック: `selectLayerRange(id)` — `rangeSelectedIds` で主選択から押した行までを選ぶ（主選択は動かさない）。
4. `selectedLayerIds` は `effectiveSelectedIds` で毎回計算する。追加選択のリストは**主選択を含んでいるときだけ信用**する（通常クリック・開く・削除のあとに自然に無効になるので、リセットを書いて回らなくてよい）。
5. 着色・見た目・移動・削除のボタンは**主選択（`selectedLayerId`）**に効く。複数選択を使うのは合成（`src/app/point-cloud-tools.ts` の `mergeSelectedLayers`。`toolSourceLayers`）だけ。

### 着色・見た目

1. `setLayerColorMode(ctx, id, mode)` — `resolveLayerColorMode`（`layers.ts`）で、RGB を持たないレイヤーの `rgb` を標高に落とす。
   計測レイヤーは対象外。`renderer.setLayerColorMode(id, resolved)` を呼び、一覧も更新。
2. `setLayerPointShape`／`setLayerPointSize` — `renderer.setLayerPointShape`／`setLayerPointSize`（大きさは `sanitizePointSize` で丸める）。一覧も更新。
3. renderer 側は `Layer.colorMode`・`Layer.style` を書き換えるだけ。反映は**次のフレーム**（[毎フレームの描画](./render-frame.md) の 8. で着色の uniform、9. で `nodeStyleOf`）。
   形・大きさ・着色はすべて**レイヤーごと**。レイヤーを足すときに形を省くと、端末プロファイルの既定値（`renderer` の `pointShape`、コンストラクタで決まり、後から変えられない）が初期値になる。

### 分類ごとの表示

点群に分類が付いていれば、レイヤーの行の右の開くボタンで、分類ごとの子の行（`LayerClassList.tsx`）が出る。子の行は表示の設定で、点もファイルもレイヤーも増えない。

1. renderer は、ノードを読むたびに分類を 256 ビット（`src/renderer/class-set.ts` の `ClassSet`）に足す。増えたときだけ `onLayerClassesReported` で知らせ、`setLayerFoundClasses` が一覧に入れる。
   読んでいないノードの分類は、まだ出ない。
2. 子の行が出るのは、見つかった分類が2種類以上で、0（分類なし）と 1（未分類）だけではないとき（`listableClasses`）。
3. チェックを外すと `setLayerClassVisible` が一覧を更新し、`renderer.setLayerHiddenClasses` に隠す分類を渡す。次のフレームで着色の uniform に書き、`points.wgsl` の頂点シェーダがその分類の点を捨てる。
   ノードの読み直しも、頂点バッファの作り直しもしない。計測と断面の点を選ぶ描き直しも同じシェーダを通るので、隠した点は選ばれない。
4. カット、間引き、書き出しなどのツールは、隠した分類の点も対象にする。見つかった分類を隠しているレイヤーは、そのことを1か所に出す（`HiddenClassesNote`）。閉じている間は `LayerList.tsx` が、隠しているときだけレイヤーの行のすぐ下に置く。この条件は「一部非表示」の印と同じ（`hidesFoundClasses`、`src/state/layers.ts`）。開いている間は `LayerClassList.tsx` が、隠しているかどうかに関わらず一覧の先頭に置く。出たり消えたりすると下の行がずれ、隣の行を押すおそれがあるため。
5. 子の行の「これだけ」は `showOnlyLayerClass` が、選んだ分類を除く 256 ビット全部を隠す分類にする。後から読んだノードで見つかった分類も、隠れたまま出る。
6. レイヤーの行のチェックボックスを横線の状態で押すと、`showAllLayerClasses` が隠す分類を空にする。子の行のチェックを戻して、見つかった分類がどれも隠れていない状態になったときも空にする（`withClassVisible`）。

### 移動（focusLayer）

1. `focusLayer(ctx, id, orientation?)` — 計測レイヤー（`layer.measurement` あり）は renderer の外にあるので、
   `renderer.focusBox(layer.info.min, layer.info.max)`（点の外接箱へ）。点群レイヤーは `renderer.focusLayer(id, orientation?)`。
2. `PointCloudRenderer.focusLayer` → `moveCameraToLayer(layer, false, orientation)` — `layerFocusBounds`（`src/renderer/layer-focus.ts`）で範囲を決め、
   `camera.setSceneScale`・`applyGridBounds`（グリッドもそのレイヤーに合わせる）・`camera.animateTo(focusGoalFor(...))`。向き（yaw／pitch）は今のまま。

### 削除（removeLayer と source.close）

`removeLayer(ctx, id)` が**この順**で行う（順序に意味がある）。

1. `renderer.removeLayer(id)` — レイヤーを表から外し、`cache.removeByPrefix(keyPrefix)` でそのレイヤーのノードを GPU バッファごと捨て、着色 uniform を `destroy()`。
   読み込み中のノードが後から届いても、通し番号がもう無いので `handleNodeLoaded` が捨てる（`readLayerNode` は `StaleNodeRequestError`）。
2. 変換結果のダウンロード URL があれば `URL.revokeObjectURL`。
3. `ctx.state.set(removeLayerFromState(...))` — 選択中を消したら残りの先頭を選ぶ。レイヤーが 0 件になったら `ctx.lastLayerRemoved()`（`useCopcViewer.ts` が渡す。`status` が `"ready"` なら `"idle"` に戻す）。
4. 計測レイヤーなら終わり（`DataSource` のファイルを持たない）。点群レイヤーは `ctx.getSource()?.close(layer.cloudId)`。
   失敗は黙って捨てず `ctx.reportError("ファイルを閉じられませんでした: ...", "node-read")`。

## 状態の持ち場所

| もの | 持ち主 |
|---|---|
| レイヤー一覧・主選択（`LayersState`） | `LayerContext.state`（`createStore`。手順の関数は `get()` で最新を読み、`set()` で変える。React は `useLayerSelection` で読むだけ） |
| 追加選択（`extraSelectedIds`） | `LayerContext.extraSelectedIds`（ストア） |
| レイヤー id と計測の連番（`nextLayerId`、`layer-N`。消しても再利用しない） | `LayerContext.numbering` |
| `LayerContext` を1回だけ作る | `src/state/useLayerContext.ts`（レンダラと `DataSource` をゲッターで渡すだけ） |
| 一覧を編集する純粋関数（`addLayerToState`・`removeLayerFromState`・`setLayerVisibleInList` など） | `src/state/layers.ts`（テストあり） |
| Ctrl／Shift の選択計算 | `src/state/layer-selection.ts`（純粋関数） |
| 見つかった分類・隠した分類・子の行の開閉 | `ViewerLayer` の `foundClasses`・`hiddenClasses`・`classListOpen`。見つかった分類と隠した分類は `RendererLayer` も持つ |
| レイヤー固有の描画状態（表示・着色・形・大きさ・範囲・ノード階層） | renderer の `RendererLayer`（`layer-table.ts`） |
| `DataSource` 側のファイル（`cloudId`） | `TauriSource`／`WebSource`。`ViewerLayer.cloudId` が対応表 |
| ダイアログの開閉 | `LayerActions.tsx`（`document.body` へ portal。パネルが transform で動くため） |

## 関連と落とし穴

- `TaskSheets/L1-multi-layer.md`・`TaskSheets/L2-layer-tools.md`、[ADR-0018](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0018-layer-centric-operations.md)
  （機能は「選んだレイヤーから新しいレイヤーを作る」形。元のレイヤーは書き換えない）。
- **`ViewerLayer`（React 側）と `Layer`（renderer 側）は別物で、同じ id で結ばれている。** 片方だけ直すとずれる。
  `layer-operations.ts` の各関数が「renderer を呼ぶ→一覧を更新する」を対にして持っているので、新しいレイヤー操作を足すときも同じ対にする。テストは `layer-operations.test.ts`（偽のレンダラは `src/app/fake-layers.ts`）。
- 計測レイヤーは renderer に居ない（`cloudId = -1`）。着色・見た目・`source.close` は計測レイヤーでは飛ばす。`isMeasureLayer` で見分ける。
- `data-testid="layer-row"`・`layer-actions`・`layer-context-menu` は単体テスト（`LayerActions.test.tsx` など）が使う。UI を作り直すときは付け直すこと。
