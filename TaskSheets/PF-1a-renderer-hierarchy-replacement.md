# PF-1a: レンダラに「レイヤーの階層の差し替え」と「レイヤーごとの統計」の口を足す（下見の描く側）

- 元: `TaskSheets/ADR-0024-progressive-open.md`（所有者が 2026-12-03 に採った）の「レンダラに足す口」「壊れやすい所」の 1、`PLAN-2026-11.md` の 9（PF-1〜）
- PF-1 の分け方（所有者の判断 2026-12-03「描く側から」）:
  - PF-1a（このシート）: レンダラの口
  - PF-1b: デスクトップの単一 LAS/LAZ の下見（`pcv-convert` の `PreviewSink`、保管庫、仮のレイヤー、切り替え）
  - PF-1c: Web の単一 LAS/LAZ
  - PF-1d: メモリの監視と手放す順
- 方針: **画面は変わらない**（新しい口を足すだけで、まだ誰も呼ばない）。GPU なしの vitest で確かめる。コードにコメントを書かない。push しない

## いまの形（メインが読んで確かめたこと、2026-12-03 の main `4698548`）

- `src/renderer/point-cloud-renderer.ts` は 867 行で、`src/code-limits.test.ts` の `BASELINE` に 867 で載っている（増やせない）。**足す処理は新しいモジュールに出す**
- `addLayer`（301 行）は、`LayerInput.hierarchy` から `hierarchyByKey` などを一度だけ作る。差し替える口は無い
- `handleNodeLoaded`（646 行）は、レイヤーの通し番号（`parseLayerNodeKey` の serial）だけを見て、キーがそのレイヤーの今の階層にあるかは見ない
- `NodeCache`（`node-cache.ts`）の口は `get`・`has`・`set`・`removeByPrefix`・`totalCachedPoints`・`dispose`。キーを1つ指定して捨てる口が無い
- `NodeLoader`（`node-loader.ts`）の口は `setWanted`・`reset`・`dispose`。キーを指定して取り消す口が無い
- `node-selection.ts` の `treeOf`（25 行）は `parentKey(n.key)` で親を探す。`parentKey` は `d-x-y-z` の形のキーしか読まない
- フェードイン: `node-cache.ts` の `CachedNode.firstDrawnAtMs` と `animation.ts` の `nodeFadeFactor`
- 統計（`RenderStats`）は全レイヤーの合計だけ

## 範囲

触ってよい:
- `src/renderer/` の新しいモジュールとそのテスト
- `node-cache.ts`・`node-loader.ts`・`node-selection.ts`
- `point-cloud-renderer.ts`（新しい口を新しいモジュールにつなぐ配線だけ。**行数を増やさない**。減らすのはよい）
- `TaskSheets/ADR-0024-progressive-open.md`（状態の行と、末尾の改訂の節）
- このシートの記録

触らない:
- `src/app/`・`src/ui/`・`src/state/`・`src/datasource/`・`crates/`・`src-tauri/`（下見を作る側は PF-1b 以降）

## 受け入れ基準

- **AC-1（階層の差し替え）** レンダラに、レイヤーの階層を差し替える口（ADR-0024 の `replaceLayerHierarchy(layerId, hierarchy, replacements)` の形）を足す。
  - 差し替えても、レイヤー ID・カメラ・ほかのレイヤーは変わらない
  - `hierarchyByKey` と、場面の範囲（`sceneBounds`）が新しい階層になる
  - `intensityRange` は広げるだけで、狭めない・`null` に戻さない
- **AC-2（点滅させない）** `replacements` で対にした古いキーについて、次のとおりにする。
  - 古いキーは、新しいキーの GPU バッファが載るまで描かれ続ける
  - 新しいキーが載ったら、古いキーの `firstDrawnAtMs` を引き継ぎ（フェードが 0 から出直さない）、古いキーのバッファを捨てる（`destroy`）
  - 新しいキーがなかなか載らない（読み込みが失敗した）ときは、古いキーが残る
- **AC-3（古い結果を捨てる）** 差し替えで外れたキーについて、次のとおりにする。
  - 読み込み中・待ちのものは取り消す（`NodeLoader` に、キーを指定して取り消す口を足す）
  - 取り消しに間に合わず届いた結果は、`handleNodeLoaded` が「今の階層に無いキー」として捨てる
  - 捨てたものが `NodeCache` に入らないことをテストで固定する
- **AC-4（世代つきのキー）** `HierarchyNodeInfo` に、木だけが読む欄 `positionKey?`（世代の無い位置のキー `d-x-y-z`）を足す。`key` は世代つき（例 `3-1-2-0@g5`）でもよく、読み込み・キャッシュ・選択のキーのままにする。`treeOf` は親子を `positionKey ?? key` で探す。次をテストする。
  - 世代つきのノードが混ざっても、親子が切れず、二重に描かれない
  - 新旧の世代が同時にあるとき、子は新しい世代につながる
  - `hierarchyByKey` から新旧の両方が引ける
  - `positionKey` の無い今の COPC の階層では、選ぶノードが前と同じ（既存の `node-selection*.test.ts` が変わらず通る）
- **AC-5（レイヤーごとの統計）** レイヤー ID を渡すと、そのレイヤーの描画点数・描画ノード数・読み込み中・待ちを返す口を足す（ADR-0024 の `getLayerStats`）。消えたレイヤーなら `null` を返す。全体の `RenderStats` の値は前と同じ
- **AC-6（平らな階層）** ADR-0024 の「壊れやすい所」の 1 の (1) を確かめる。点を持つ平らなノードの集まり（例: 16×16 のセル。キーは `d-x-y-z` の形でない）を階層として渡したとき、全部が根として選ばれて描かれるかをテストで確かめ、結果を記録に書く。
  受けない作りなら、止まって報告する（下見を 2 段の階層にする判断が要るため）
- **AC-7（既存を壊さない）** `addLayer`・`removeLayer`・既存のテストが変わらず通る。`point-cloud-renderer.ts` の行数は 867 以下
- **AC-8（ADR）**
  - ADR-0024 の状態の行を「承認（所有者 2026-12-03）」にする（これはメインが base のコミットでする。作業役はしない）
  - 実装した口の形が ADR-0024 の案と違えば、ADR-0024 の末尾に「改訂（PF-1a、日付）」の節を足す
  - レンダラの暗黙の約束（「同じ `key` の中身は変えない」「`key` は読み込み・キャッシュ・選択の唯一のキー」「親子は `positionKey ?? key` の位置で決まる」）を、改訂の節に書く。`npm run check:docs` が通る
- **AC-9** `npm run check:all` が全部 OK。`node scripts/check-task-sheet.mjs <base>` の出力を作業報告に貼る

## 確かめ方

- 上のテストの名前、`npm run check:all` の一覧、`node scripts/check-task-sheet.mjs <base>`
- 実 GPU での確認は PF-1b で下見が画面に出てからする（PF-1a では誰も新しい口を呼ばないので、画面は変わらない）

## 記録

### 実装の記録 R1（作業役、2026-12-03）

#### したこと（コミット順）

1. `NodeCache` に `remove(key)`（キーを1つ捨て、頂点・uniform のバッファを `destroy`、点数を減らす）と `peek(key)`（LRU の順を動かさずに読む）を足した
2. `NodeLoader` に `cancel(key)` と `loadingCountWithPrefix`・`queuedCountWithPrefix` を足した。待ちのキーは消し、読み込み中のキーは結果を `onLoaded`・`onFailed` に渡さない（要求ごとの印で見分けるので、取り消した直後に同じキーをまた読んでも、新しい読み込みの結果だけが届く）
3. `node-selection.ts` に、木だけが読む欄 `positionKey?` を持つ `LayerHierarchyNode`（`HierarchyNodeInfo` を広げた型）を足し、`treeOf` が親子を `positionKey ?? key` で探すようにした
4. 新しいモジュール `src/renderer/layer-nodes.ts`: レイヤーの階層まわりの欄（`LayerNodes`）と、差し替え（`replaceLayerNodes`）・読み込んだノードを受ける（`storeLoadedNode`）・前のフレームのノードのうちまだキャッシュにあるもの（`stillCached`）
5. `point-cloud-renderer.ts` に `replaceLayerHierarchy`・`getLayerStats` を足し、`handleNodeLoaded` を `storeLoadedNode` に通した。`Layer` は `LayerNodes` を広げる形にした。
   行数を増やさないため、`RenderStats` の型を `src/renderer/render-stats.ts` に移し（`point-cloud-renderer.ts` から型として出し直すので、使う側の import は変えていない）、`LayerStats` と `layerStatsOf` も同じファイルに置いた。
   `point-cloud-renderer.ts` は 867 行 → 840 行。`src/code-limits.test.ts` の `BASELINE` を 840 に下げた
6. ADR-0024 の末尾に「改訂（PF-1a、2026-12-03）」を足し、`src/renderer/adr-0024-shape.test.ts` で改訂の ts のブロックとコードを突き合わせた

#### 受け入れ基準ごとの根拠

| AC | 満たすコード | テスト |
|---|---|---|
| AC-1 | `point-cloud-renderer.ts` の `replaceLayerHierarchy`、`layer-nodes.ts` の `replaceLayerNodes` | `point-cloud-renderer-layers.test.ts` の "keeps the layer id, the camera and the other layers"・"only widens the intensity range across replacements and never resets it"、`layer-nodes.test.ts` の "swaps the hierarchy, the key index and the scene bounds for the new ones" |
| AC-2 | `layer-nodes.ts` の `storeLoadedNode`・`inheritFirstDrawn`・`retirePredecessor` | "draws the old key until the new key is loaded, then draws only the new key with the old first-drawn time"（レンダラ）、"keeps drawing the old key until the new key is loaded"・"hands the first-drawn time to the new key, destroys the old buffers and drops the old key once the new key is loaded"・"leaves the old key drawn while the new key keeps failing to load"（`layer-nodes.test.ts`） |
| AC-3 | `NodeLoader.cancel`、`replaceLayerNodes` の外れたキーの取り消しと `NodeCache.remove`、`storeLoadedNode` の「今の階層に無いキーは捨てる」 | `node-loader.test.ts` の "NodeLoader.cancel" の 6 件、`layer-nodes.test.ts` の "cancels the loads of keys that left the hierarchy and evicts them from the cache"・"does not put a result for a key outside the current hierarchy into the cache"・"drops a late result for an old generation that was retired"、レンダラの "drops a result that arrives for a key the replacement removed, so it never enters the cache" |
| AC-4 | `node-selection.ts` の `LayerHierarchyNode`・`positionKeyOf`・`treeOf` | `node-selection-generations.test.ts` の "keeps a generation-keyed child under its parent, …"・"selects each node once when generation keys and plain keys are mixed"・"hangs the children on the newer generation …"・"drops the child with the generation it hangs on, …"・"keeps the previous selection for a COPC hierarchy without positionKey"、`layer-nodes.test.ts` の "keeps both generations in the key index while the new one is loading"。既存の `node-selection*.test.ts` 4 ファイルは変えずに通る |
| AC-5 | `getLayerStats`、`render-stats.ts` の `layerStatsOf`、`NodeLoader.…WithPrefix` | `render-stats.test.ts` の 3 件、レンダラの "returns the counts of one layer, and the totals stay the sum of the layers"・"returns null for a layer that was removed"、`node-loader.test.ts` の "counts loading and queued keys of one layer prefix only" |
| AC-6 | （変更なし。今の `treeOf` が受ける） | `node-selection-generations.test.ts` の "a flat hierarchy (ADR-0024, fragile point 1 (1))" の 3 件 |
| AC-7 | — | `npm run check:all` の vitest（128 ファイル、1724 件が通り 40 件がスキップ）。`point-cloud-renderer.ts` は 840 行 |
| AC-8 | ADR-0024 の「改訂（PF-1a、2026-12-03）」と「レンダラの暗黙の約束」 | `adr-0024-shape.test.ts`、`npm run check:docs` |
| AC-9 | — | 作業報告に `npm run check:all` と `node scripts/check-task-sheet.mjs 047621e` の出力を貼る |

#### AC-6 の結果（平らな階層）

**受ける。** キーが `cell-<ix>-<iy>`（`d-x-y-z` の形でない）の 16×16 = 256 のセルを 1 レイヤーの階層として渡すと、`parentKey` が `null` を返すので全部が根になり、
キャッシュにあるセルは 256 個とも `toDraw` に入り、`wanted` は空だった（"selects every one of the 16x16 cells as a root and puts the cached ones in toDraw"）。
細かくする条件で根で止めても 256 個とも選ばれる（"selects every cell even when refinement would stop at the roots"）。世代つきのキー（`cell-…@g1`）と、`d-x-y-z` でない `positionKey` でも同じ（"also treats flat cells …"）。
そのため、下見を「根 1 つ＋8 の子」の 2 段にする判断は要らない（止まって報告する条件に当たらない）

#### 決めたこと・採らなかった案

- **`positionKey` を `HierarchyNodeInfo`（`src/datasource/DataSource.ts`）ではなく、レンダラの型 `LayerHierarchyNode` に置いた。** AC-4 は「`HierarchyNodeInfo` に足す」と書くが、このシートの範囲は `src/datasource/` を「触らない」としていて、両方は守れない。
  範囲の方を守り、型は `HierarchyNodeInfo` を広げたもの（`HierarchyNodeInfo[]` をそのまま渡せる）にした。`DataSource` から下見の階層を渡す PF-1b で、`HierarchyNodeInfo` に移すかを決める（ADR-0024 の改訂にも書いた）
- **同じ位置の新旧が重なったとき、木は「配列の後のもの」に子をつなぐ（今の `treeOf` の「重複したキーは後のものが勝つ」のまま）。** `replaceLayerNodes` が古い世代を配列の前に並べ直すので、呼ぶ側の順に依らない。
  採らなかった案: `treeOf` が `@g<n>` を読んで世代を比べる（レンダラがキーの形を知ることになり、ADR の「レンダラの選択のコードは `treeOf` のほかに変わらない」より踏み込む）
- **対にした古いキーがまだ GPU に無いときは、すぐ外して取り消す。** 残しても描く物が無く、残すと次のフレームでまた要求されるため（"drops an old key at once when it was never loaded, so it is not requested again"）
- **後継待ちの後継をさらに差し替えたら、描いている一番古い世代を持ち続ける**（"keeps showing the oldest loaded generation when a still-loading generation is replaced again"）。前の呼び出しの対は、次の呼び出しに書かなくても続く
- **取り消した読み込みは、返るまで同時に読む枠を使い続ける。** `readNode` は止められないので、枠をすぐ空けると、裏で走る読み込みが上限を超えて増える。`loadingCount` には数えない（"takes a cancelled key out of the loading count at once but keeps its slot until the read returns"）
- **`getLayerStats` は呼ばれたときに前のフレームの `lastDrawn` から数える。** `updateStats` は `onStats` が無いと走らず 500 ms ごとなので、そこで数えると呼ぶ側が値の古さを知れない。全体の `RenderStats` は変えていない
- **`pickPoint` の `renderDepthWindow` に、まだキャッシュにあるノードだけを渡す（`stillCached`）。** 差し替えで古いキーのバッファを `destroy` した後、次のフレームまで `lastDrawn` に残るため（壊したバッファを描かせない）。GPU での確認はしていない（未確認）
- 往復のテスト: `layer-nodes.test.ts` の "never leaves a cached key outside the hierarchy, draws each cell once after settling, and keeps the first-drawn time"（4 セル、60 回の差し替えと、ばらばらの順の読み込み）、`node-loader.test.ts` の "keeps the slots consistent after many cancel and request rounds"、`node-cache.test.ts` の "keeps the point total equal to the sum of the cached nodes after many set and remove calls"

#### 要を元に戻して落ちることの確かめ（AGENTS.md「受け入れ基準の要は…元に戻して落ちることを確かめる」）

一時的に書き換えて `npx vitest run` を実行し、元に戻した:

- `handleNodeLoaded` を前の形（`createCachedNode` → `cache.set`）に戻す → レンダラのテストの 2 件（AC-2・AC-3）が落ちた
- `replaceLayerHierarchy` の中の `replaceLayerNodes` の呼び出しを消す → レンダラのテストの 4 件が落ちた
- `storeLoadedNode` の `inheritFirstDrawn` を消す → 3 件、「今の階層に無いキーは捨てる」を消す → 2 件、古い世代を前に並べ直すのをやめる → 1 件、`loader?.cancel` を消す → 3 件が落ちた
- `treeOf` を `n.key` に戻す → `node-selection-generations.test.ts` の 2 件が落ちた
- ADR の改訂の `cancel(key: string): void` を `cancel(key: string, reason: string): void` に変える → `adr-0024-shape.test.ts` の 1 件が落ちた

#### 触ったファイル

- `src/renderer/node-cache.ts`・`node-cache.test.ts`（新）
- `src/renderer/node-loader.ts`・`node-loader.test.ts`
- `src/renderer/node-selection.ts`・`node-selection-generations.test.ts`（新）
- `src/renderer/layer-nodes.ts`（新）・`layer-nodes.test.ts`（新）
- `src/renderer/render-stats.ts`（新）・`render-stats.test.ts`（新）
- `src/renderer/point-cloud-renderer.ts`・`point-cloud-renderer-layers.test.ts`（新。`./gpu-resources` をモックして、GPU なしでレンダラの口を通す）
- `src/renderer/adr-0024-shape.test.ts`（新）、`src/code-limits.test.ts`（`BASELINE` を 840 に）
- `TaskSheets/ADR-0024-progressive-open.md`（末尾の改訂の節と、「依存するコードの確認」の `hierarchyByKey` の 1 行の参照先。状態の行は触っていない）

#### ADR の本文を 1 行直したこと

`npm run check:docs`（`scripts/check-adr.mjs`）が「`src/renderer/point-cloud-renderer.ts:309` の `hierarchyByKey` が宣言されていない」で落ちた（`hierarchyByKey` を作る所が `layer-nodes.ts` に移ったため）。
AC-8 は check:docs が通ることを求めるので、「依存するコードの確認」の表のその行の参照先だけを `src/renderer/layer-nodes.ts:34` に直し、改訂の節に直したことを書いた。前提の文は変えていない。
ほかの行（`addLayer`・`handleNodeLoaded`・`updateStats`）の行番号は数十行ずれたが、`node scripts/check-adr.mjs --base 047621e`（厳しい形）も通るので直していない

#### 共有の関数の使い手

- `selectNodesForLayers`・`selectNodesForFrame` の本番の使い手は `point-cloud-renderer.ts` の 1 か所（`git grep -n "selectNodesForLayers\|selectNodesForFrame" -- src ':!*.test.ts'`）。`positionKey` の無い階層では木が前と同じなので、壊れて困る側（COPC の選択）は変わらない（既存の `node-selection*.test.ts` と "keeps the previous selection for a COPC hierarchy without positionKey"）
- `NodeCache`・`NodeLoader` を作るのは `point-cloud-renderer.ts` の 1 か所ずつ。`removeByPrefix` は変えていない。`NodeLoader` の `inFlight` を `Set` から `Map` にしたが、`cancel` を呼ばない限り、数え方と枠の使い方は前と同じ（既存の `node-loader.test.ts` の 5 件が通る）

#### 確かめていないこと

- 実 GPU・画面での見た目（PF-1a では誰も新しい口を呼ばないので、画面は変わらない。下見が画面に出る PF-1b で確かめる）。未確認
- `stillCached` で、差し替えの直後の点の拾い上げが WebGPU のエラーを出さないこと（GPU が要る）。未確認
- 1 秒に数回・数千ノードの差し替えの速さ（`replaceLayerNodes` と、後継が載るたびの `computeSceneBounds` はノード数に比例する）。未測定

#### 所有者が確かめる手順

1. `npx vitest run src/renderer/layer-nodes.test.ts src/renderer/point-cloud-renderer-layers.test.ts src/renderer/node-selection-generations.test.ts`（`C:\` の大文字から）が通ること
2. `src/renderer/point-cloud-renderer.ts` の `replaceLayerHierarchy`・`getLayerStats`・`handleNodeLoaded` を読み、処理が `layer-nodes.ts` の関数に出ていること
3. 画面は変わらないので、いつもの COPC を開いて、前と同じに描かれること（未確認。新しい口は誰も呼ばない）

### 実装の記録 R2（作業役、2026-12-03。監査 R1 の指摘への対応）

- F-1 直した（`df55659`）: `point-cloud-renderer-layers.test.ts` のモックに `readDepthWindow`（真ん中に当たりを 1 つ返す）と `renderDepthWindow`（渡されたノードのキーを記録する）を足し、"does not hand the depth pick a node whose buffers the replacement destroyed before the next frame" を置いた。差し替えて新しいキーが載った後、次のフレームの前に `pickPoint` を呼び、深さの描き直しに渡したノードが空であることを確かめる。`stillCached(this.lastDrawn, this.cache)` を `this.lastDrawn` に戻すとこのテストが落ちることを確かめた（GPU をモックしたもので、実 GPU は未確認）
- F-2 直した（`df55659`）: "keeps the layer id, the camera and the other layers" で、差し替えの前後にそれぞれ 5 フレームを進めてから `eye`・`target`・`focusedLayerId` を比べるようにした。`replaceLayerHierarchy` に `this.moveCameraToLayer(layer, false);` を足すと落ちることを確かめた
- F-3 直した（`b49fad0`）: ADR-0024 の改訂の平らな階層の行を「キャッシュにあるものは選択の結果の `toDraw` に入った（vitest。GPU での描画は未確認）」に、手順の 6 に「実 GPU で WebGPU のエラーが出ないことは未確認」を足した。テスト名も "selects every one of the 16x16 cells as a root and puts the cached ones in toDraw" に直し、R1 の記録のテスト名もそろえた
- nit（`replaceLayerNodes` を分ける）直した（`d8b2891`）: `carriedOverPairs`・`addNewPairs`・`orderOldGenerationsFirst`・`dropLeftKeys` に分けた。振る舞いは変えていない（`src/renderer` の 42 ファイル 403 件が通った）
- nit（「元に戻すと落ちる」の件数）: R1 の記録の「今の階層に無いキーは捨てる → 2 件」は、監査役の実行では 3 件だった。R1 で自分が実行したときの出力は 2 件（"does not put a result for a key outside the current hierarchy into the cache"・"drops a late result for an old generation that was retired"）で、数え方の違いは確かめていない（未検証）。R1 の記録の文は直していない
- nit（PF-1b で考える）: 1 つの古いキーを複数の新しいキーに対にしたとき（1:N）、最初の後継が載った時点で古いキーが消え、残りの後継のセルが一時的に空くこと。古いキーが LRU で追い出されたとき、階層に残っているので読み直されること。差し替えでグリッドが小さい階層に合わせて縮むこと（`updateGridFromVisibleLayers` は今の階層の範囲に合わせる）
- 再発防止（PF-1a-RP）で、`scripts/wiring-mutations.mjs` を PF-1a の 6 ファイル（`point-cloud-renderer.ts`・`layer-nodes.ts`・`node-loader.ts`・`node-cache.ts`・`node-selection.ts`・`render-stats.ts`）に当てた。最初は 71 変異のうち 16 が残り、テストを足した後（`94a1bf2`）は `63 mutations, 0 survived` だった（数が減ったのは、interface のメソッドの宣言を変異させないようスクリプトを直したのと、`NodeLoader.dispose` の使われない 1 行を消したため）。その後、RP R2 で閉じ括弧だけの行を変異させないようにしたので、最新の数は `61 mutations, 0 survived`（PF-1a の PR 監査 R1 の直しの後、`9c8def6` で実行）。表は `TaskSheets/RECURRENCE.md` の「## PF-1a」

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | APPROVE | 監査役の負荷のテスト（LRU を小さくし差し替えと読み込みを 200 回まぜる、8 通り）で、二重の `destroy`・漏れ・`totalPoints` のずれは無かった。F-1 [should] `pickPoint` が `stillCached` を通すことをどのテストも確かめていない。F-2 [should] カメラが変わらないことをフレームを進めずに比べていた。F-3 [should] ADR に、vitest の選択の結果だけを根拠に、GPU で描画まで確かめたように書いていた（GPU は未確認と書いていなかった） |
| R2 | ループ | APPROVE | F-1〜F-3 は直った（元に戻すと足したテストが落ちる）。`replaceLayerNodes` を4つの小さな関数に分けた |
| RP R1 | ループ | CHANGES_REQUESTED | F-RP-1 [must] 新しい `wiring-mutations.mjs` が作業ツリーのソースを書き換えて変異をかけ、途中で殺すと書き換えたソースが残った。F-RP-2 [should] 「描かれた」の検査が、スクリーンショットで本当に見た行まで落とした |
| RP R2 | ループ | CHANGES_REQUESTED | F-RP-3 [must] 直し方の一時の git worktree が止まった実行で残り、中の `node_modules` は本物へのジャンクション。`git worktree remove --force` で片付けると git がジャンクションの先まで消す（監査役が使い捨てのリポジトリで再現）。F-RP-4 [should] 並行する実行の写しまで消した |
| RP R3 | ループ | APPROVE | 写しを普通の一時フォルダにし、片付けはジャンクションを外してから `rmSync`。持ち主の pid を見て生きている実行の写しは消さない。最後に変異なしで走らせ直す。12 秒で止めても作業ツリー・`node_modules`・`git worktree list` は無事で、次の起動で片付いた |
| PR R1 | PR・CI | CHANGES_REQUESTED | CI run 47102109639 は緑。今の COPC の描画が前と同じことを main のコードと照らした。F-1 [must] 誤った `--scratch-root`（例 `.`）で、作業ツリーと本物の `node_modules` を消せた（監査役の赤のテスト） |
| PR R2 | PR・CI | CHANGES_REQUESTED | F-1〜F-4 は直った。F-5 [must] 印の無い古い `run-*`（ほかの道具の結果）を消した（赤のテスト）。差し戻しが上限を超えたので、所有者が「もう1回だけ直す」と決めた（2026-12-05） |
| PR R3 | PR・CI | APPROVE | F-5・F-6 は直った（消すのは印があり、印のリポジトリが今のもので、印の pid が死んでいる `run-*` だけ。`--scratch-root` はリンクを解決してから拒む）。CI run 47472740367 は緑 |

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件: AC-1〜AC-9 ✓（根拠は実装の記録 R1・R2）。AC-6 の平らな階層（16×16 のセル）は全部根になり、`toDraw` に入った（vitest。GPU での描画は未確認）。下見を 2 段の階層にする必要は無い
- 実装:
  - `src/renderer/layer-nodes.ts`（`replaceLayerNodes`・`storeLoadedNode`・`stillCached`）、`src/renderer/render-stats.ts`（`layerStatsOf`）
  - レンダラの口 `replaceLayerHierarchy`・`getLayerStats`
  - `NodeCache.remove`・`peek`、`NodeLoader.cancel`・`loadingCountWithPrefix`・`queuedCountWithPrefix`
  - `LayerHierarchyNode.positionKey?`（木は `positionKey ?? key` でつなぐ）
  - `point-cloud-renderer.ts` は 867 → 840 行
  - ADR-0024 を所有者の判断で承認にし、末尾に「改訂（PF-1a）」とレンダラの暗黙の約束3つを書いた
- 再発防止:
  - `scripts/wiring-mutations.mjs`（足した行を1つずつ変異させ、どのテストも落ちない配線を出す。手で `run_in_background` で走らせる。1 回約 3 分なので CI には入れない。PF-1a の範囲で `61 mutations, 0 survived`。片付けで消すのは自分の印があり pid が死んでいる `run-*` だけ。リポジトリの中・上・`.git` を含む `--scratch-root` は拒む）
  - `check-task-sheet.mjs` の `findUnqualifiedScreenClaims`
  - AGENTS.md（配線を足したら変異のスクリプトを走らせる、「変わらない」はフレームを進めてから比べる、ジャンクションを含む木を `git worktree remove --force` で消さない）
- 残件:
  - 実 GPU（PF-1b で、下見が画面に出てから）: 差し替えの直後に点を拾ったときの WebGPU のエラー、フェードの引き継ぎの見た目、平らなセルが描かれるか
  - 未測定: 数千ノードの差し替えの速さ（`replaceLayerNodes` と後継が載るたびの `hierarchyFieldsOf` はノード数に比例）
  - PF-1b で決めること: `positionKey` を `HierarchyNodeInfo` に移すか、1:N の対、後継を待つ古いキーが LRU で追い出されたときの読み直し、`retirePredecessor` でグリッドが縮まないこと
  - nit: 写しを作ってから持ち主の印を書くまでの短い間の競合（消されても安全な側）。止まった実行の写しを手で消さない（「次の起動に消させる」を AGENTS.md に一言足すとよい）
  - 構成の負債（PLAN の F4）: `layer-rules*.test.ts` は ESLint を起こすので負荷で時間切れになる。wiring-mutations と check:all を同時に走らせると踏みやすい
