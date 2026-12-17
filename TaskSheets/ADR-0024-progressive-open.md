# ADR-0024: LAS/LAZ などを開くとき、変換の完了を待たずに「下見の点」を描く

- 状態: **承認**（所有者 2026-12-03。案 (a) の下見の点を採る。PF-1 は描く側（PF-1a のレンダラの口）から分けて進める）。それまでは提案（PF-0 の作業エージェントの草稿。R2 で監査の F-2〜F-7 を反映）
- 日付: 2026-11-16
- 関係: [PF-first-open.md](./PF-first-open.md)（受け入れ基準）、[BENCH-first-open.md](./BENCH-first-open.md)（実測）、
  [ADR-0006](./ADR-0006-conversion-strategy.md)（out-of-core の変換）、[ADR-0019](./ADR-0019-record-carrying-lod.md)（レコードを運ぶ LOD）、
  [ADR-0020](./ADR-0020-web-conversion-is-core.md)（Web の変換は中核）、[ADR-0012](./ADR-0012-web-worker-sync-io.md)（Web は Worker の同期 I/O）、
  [R11](./R11-open-awaits-conversion.md)（開くことは変換を await する）、[ADR-0022](./ADR-0022-tea-architecture.md)・[ADR-0023](./ADR-0023-plugins.md)（今後の構成）

## 文脈

所有者の依頼（2026-11-16）: 初回の読み込みが遅い。メモリに余裕があるなら、先にメモリに乗せて描き、あとから変換（ディスクへの書き出し）が追いついてメモリが減るようにしたい。
ただし、アプリが落ちるなど UX を損なう挙動は避ける。

### 測ったこと（[BENCH-first-open.md](./BENCH-first-open.md)。i5-14600K、P コア固定、実 GPU）

| 場面 | 結果 |
|---|---|
| COPC を開く（Web、80 MB〜4.2 GB の 3 ファイル） | 開けるまで 0.11〜0.18 秒、最初のノードが GPU に載るまで 0.18〜0.28 秒、全部見えるまで 0.7〜2.1 秒。ファイルの大きさにほぼ依らない |
| COPC を開く（Rust、ヘッダーと階層） | 6〜55 ms |
| LAS 1 枚（620 万点）の変換 | ネイティブ 約 2〜6 秒、Web 約 4.4 秒（そのあと 1 秒ほどで全部見える） |
| LAS 55 枚（3.48 億点）の変換 | **ネイティブ 220 秒**（読み込み 81、LOD 107、圧縮 8）。何も出ない。private ピーク 309 MiB |
| LAS 10 枚（6,700 万点）の変換（Web） | **73.8 秒**。何も出ない。ブラウザ全体の private ピーク 1.7 GiB |
| LAS 55 枚（Web） | 開始前に「空き容量が足りません」（一時領域の quota 10 GiB） |
| 点が入ってくる速さ（ネイティブ） | LAS 約 430〜500 万点/秒、LAZ 約 300 万点/秒。最初の 1% は 0.07〜0.21 秒 |
| COPC を開いたあとに実際に描く点 | 79 万〜200 万点（autzen・sofi・shibuya） |

読み取れること:

1. **遅いのは COPC ではなく、変換が終わるまで何も出ないこと。** COPC は既に十分速い。変換される入力（LAS/LAZ/PLY/PCD/E57）が問題
2. 変換の時間の多くは LOD の索引（ネイティブ 49%）と圧縮（Web 63%）で、読み込みではない。点は変換の最初の 0.1 秒から手元に流れてきている
3. 画面が 1 度に描く点は 100〜200 万点で足りている。**下見として全点を持つ必要は無く、数百万点で十分**
4. メモリは今も余裕がある側にある: 変換のピークはネイティブ 309〜492 MiB（1 枚は回によって約 370〜480 MiB）、レンダラのキャッシュ予算は 1 GiB（デスクトップ）。Web は変換中に 1.7 GiB（10 枚）まで増える

## 依存するコードの確認

この ADR が前提にしているコードを、読んで確かめたもの（`npm run check:docs` が、ファイル・行・識別子の近さを検査する）。PF-0 の R1〜R4 の指摘は、ほとんどがここに挙げる箇所を読まずに書いたことから出た。

| 場所 | 識別子 | この ADR の前提（読んで確かめたこと） |
|---|---|---|
| `src/renderer/node-selection.ts:10` | `parentKey` | キーを `split("-")` して 4 つの整数として読む。他の形は `null`（世代つきのキーを混ぜると親子が切れる。`positionKey` が要る理由） |
| `src/renderer/node-selection.ts:25` | `treeOf` | 階層ごとに 1 回、位置のキー → 配列の添字（`indexByKey`）で木を作る。重複したキーは後のものが勝つ。先祖の無いノードは roots |
| `src/renderer/node-selection.ts:96` | `selectNodesForLayers` | 全レイヤーの候補を **1 つの点予算**で選ぶ（c + p ≤ B。切り替えの条件と下見の上限 B/2 の理由）。候補のキーは `keyPrefix + node.key` |
| `src/renderer/point-cloud-renderer.ts:167` | `addLayer` | `LayerInput.hierarchy` を一度だけ `Layer` に写す。あとから変える口が無い（階層の差し替えの口が要る理由） |
| `src/renderer/layer-nodes.ts:34` | `hierarchyByKey` | `n.key` を索引にした Map。`key` が重複すると片方が消える（新旧の世代は `key` を変える理由） |
| `src/renderer/point-cloud-renderer.ts:274` | `readLayerNode` | `"<通し番号>:<ノードキー>"` からレイヤーの `readNode` を引く。`readNode` の引数はノードキーそのもの |
| `src/renderer/point-cloud-renderer.ts:457` | `handleNodeLoaded` | 通し番号で消えたレイヤーかどうかだけを見て捨てる。階層に無いキーを捨てる確認は今は無い（足す確認） |
| `src/renderer/point-cloud-renderer.ts:564` | `updateStats` | 統計は全レイヤーの合計だけ。レイヤーごとの値は無い（`getLayerStats` を足す理由） |
| `src/renderer/node-cache.ts:55` | `removeByPrefix` | キーを指定してバッファを捨てる口は無い（レイヤーを消すときだけ）。`NodeCache.remove` を足す理由 |
| `src/renderer/animation.ts:9` | `nodeFadeFactor` | まだ描いていないノード（`firstDrawnAtMs === null`）は 0 から始まる。後継が前の世代の値を引き継がないと点滅する |
| `src/renderer/device-profile.ts:24` | `DESKTOP_POINT_CACHE_MEMORY_BUDGET_BYTES` | デスクトップのキャッシュ予算は 1 GiB（`pointBudgetMax` 約 2,684 万点の元） |
| `crates/pcv-convert/src/streaming.rs:114` | `convert_and_timings` | 単一 LAS/LAZ の入口。進捗は件数だけを渡す |
| `crates/pcv-convert/src/merge.rs:360` | `merge_paths_and_timings` | 複数 LAS の入口（別の読み手） |
| `vendor/copc-writer/src/writer.rs:759` | `memory_budget_bytes` | 変換のメモリ内予算は開始時の値を一度だけ割って使う。途中では変えられない |

## 数えた物

- 変換の入口（デスクトップ）: `grep -rn "pub fn convert_and_timings|pub fn merge_paths_and_timings|pub fn convert_paths_to_copc_and_timings|pub fn convert_to_copc_and_timings" crates/pcv-convert/src` の結果は 4 行（`import/merge.rs:47`、`import/mod.rs:96`、`merge.rs:360`、`streaming.rs:114`）。Web は `crates/pcv-wasm` の別の読み手で 1 系統（`convert.rs` の `finish` など）。計 5 つ
- 点予算を使う者: `selectNodesForLayers` の呼び出しは `point-cloud-renderer.ts` の 1 か所（全レイヤーで 1 つの予算）。レイヤーごとの予算は無い

## 整合の確認

- ADR-0018（レイヤーから新しいレイヤーを作る）: 下見は一部の点なので元になれない。ツールはグレーアウトする（「ADR-0022/0023 との整合」）
- ADR-0021（React は表示だけ）: 下見の手順（ためる・差し替える・切り替える）は `src/app/` の関数と Effect にあり、React は状態を読むだけ
- ADR-0022（TEA）: Model・Msg・Effect を「状態の流れ」に書いた。`previewGrew` は間引いて dispatch する
- ADR-0023（プラグイン）: `layers.addProvisional` が `ProvisionalLayerHandle` を返す。下見は「開く」の中核で、プラグインにしない
- ADR-0019（変換）: 触れない。ADR-0006・0012・0020: 変換の入口は変えず、読み込みの出口にコールバックを足すだけ

## 決定（提案）

**案 (a) を採る。** 変換と並行して、読み込んだ点から一様に間引いた「下見の点」を持ち、仮のレイヤーとして描く。変換が終わって COPC のレイヤーが描けたら、下見を捨てる。
そのために**レンダラに「レイヤーの階層の差し替えとノードの無効化」の口を足す**（下の「レンダラに足す口」。コーディネーターの判断 2026-11-16、PF-0 監査 F-2）。
案 (c)（COPC の初回表示の改善）は、PF-0 の計測では不要。案 (b) は採らない（理由は下）。

### 全体の流れ

```
ファイルを選ぶ
  ├─ すぐ: ヘッダーから範囲（bounds）が分かる（55 枚でも 0.03 秒）。カメラを範囲に合わせ、各タイルの範囲の枠と「変換中」を出す
  ├─ 変換を始める（今と同じ。copc-writer の out-of-core。ADR-0019 は変えない）
  │    └─ 読み込みの途中で、一様に間引いた点を「下見の保管庫」にためる
  ├─ 最初の数万点がたまったら、仮のレイヤー（下見）を足して描く。以後は階層の差し替えで細かくなる（レイヤー ID は変えない）
  └─ 変換が終わる
       ├─ COPC のレイヤーを足す（今の addOpenedLayer）。カメラは動かさない。このとき**下見はまだ消さない**
       ├─ COPC 側が「下見と同じくらい描けた」と判断できたら下見を消し、保管庫を捨てる（メモリを返す）
       │    条件（どちらか早いほう）: COPC のレイヤーの描画点数 c が、**今の点予算 B の 1/2 以上**になる（下見の上限が B の 1/2 以下なので、c ≥ B/2 なら下見より疎にならない）／COPC のレイヤーの loading==0 && queued==0。
       │    どちらもレイヤーごとの統計で判定する（下の「レンダラに足す口」の `getLayerStats`）
       └─ 失敗・中止なら: 下見は残す。エラーは既存の表示（ADR-0011）に出す。「下見のみ・変換は失敗」と表示する
```

切り替えを「COPC の最初のノードが描かれたら」にしない理由（F-3）: 実測で COPC の最初の描画は 8.4〜11.8 万点、下見は最大で数百万点なので、その瞬間に点が 1/30 ほどにまばらになる。
**点予算 B は全レイヤーで共有**（`selectNodesForLayers` が全レイヤーの候補を 1 つの予算で選ぶ）なので、COPC の描画点数 c と下見の描画点数 p は c + p ≤ B。
したがって「c が p 以上」は p ≤ B/2 のときしか起きない。そこで**下見の上限を `pointBudgetMax` の 1/2 にし**（下の「メモリ」）、比べる相手は**今の点予算 B の 1/2**にする（B は自動調整で上下する。`getPointBudget()` で読める）。
loading==0 && queued==0（そのレイヤーの読み込みが尽きた）が先に来る場合は、COPC のレイヤーがそれ以上細かくならないので、そこで切り替える。
両方を描いている間も GPU のメモリは増えない: `NodeCache` は全レイヤーで共有で、点予算の中に収まる（下見のノードも COPC のノードも同じ予算から追い出される）。
下見の点は COPC の点の部分集合で座標が同じなので、重ねて描いても見た目は変わらない。

### レンダラに足す口（F-2。今のレンダラのままでは下見が細かくならない）

今のレンダラは、`addLayer` の `LayerInput.hierarchy` を固定で持つ（`Layer.hierarchy`・`hierarchyByKey`・`sceneBounds` はそのとき一度だけ作る）。
`NodeCache` はキーで GPU バッファを持ち続け、キーを指定して捨てる口が無い（`removeByPrefix` はレイヤーを消すときだけ）。ノード選択は階層の `pointCount` に頼る。
つまり、そのままでは下見は**最初の 1 回の中身から細かくならない**（以前の草稿の「レンダラは変えずに」は誤りだった）。

案（コーディネーターが (ii) を採った。(i) は、下見を消して新しいレイヤーを足し直す案。レイヤー ID が変わり、ADR-0023 のプラグインが持つレイヤーへの参照が壊れるので採らない）:

```ts
// src/renderer/point-cloud-renderer.ts に足す（形の案）
interface NodeReplacement { oldKey: string; newKey: string }
replaceLayerHierarchy(layerId: string, hierarchy: HierarchyNodeInfo[], replacements: readonly NodeReplacement[]): void;
getLayerStats(layerId: string): { drawnPoints: number; drawnNodes: number; loadingNodes: number; queuedNodes: number } | null;
```

- **規則: 中身が変わるノードは、新しいキーにする**。同じキーの中身は変えない。
  古いキャッシュを誤って使う・古い読み込みの結果が新しい中身に化ける、が構造上起きない
- **キーの形（F-12 の 2）**: `parentKey`（`node-selection.ts`）は `key.split("-")` を 4 つの整数として読むので、`3-1-2-0@g5` のような接尾辞は `NaN` になり親が `null` になる。
  ただし今のコードでは、`d-x-y-z` の形でないキーは「先祖の無いノード」として **roots に入る**（`HierarchyTree` のコメントと実装を読んだ。実行して確かめてはいない）ので、
  世代つきのキーを混ぜると、親子が切れて、粗い根と細かい子が**二重に描かれる**。
  そこで**逆にする**（最小の変更。F-19）: `HierarchyNodeInfo.key` は今までどおり**唯一の読み込み・キャッシュのキー**で、世代つきの形（`3-1-2-0@g5`）にする。
  今のコードは `key` 1 つを、選択の候補・キャッシュの検索・読み込みの要求（`keyPrefix + node.key`、`selectNodesForLayers`）、`readNode` の引数（`parseLayerNodeKey(...).nodeKey`）、
  `hierarchyByKey` の作成と検索（ダブルクリックで寄る処理など）の全部に使っているので、これらは**変えずに**済む。新しい世代と古い世代は `key` が違うので、`hierarchyByKey` の Map で片方が消えることも無い。
  足すのは、**木だけが読む欄 `positionKey?: string`**（`3-1-2-0`。世代の無い位置のキー）。`treeOf`（`node-selection.ts`）は親子を探すとき `n.positionKey ?? n.key` を使い、`parentKey()` はその値に対して呼ぶ（`parentKey` 自体は変えない）。
  `positionKey` が無いノード（COPC の通常のノード）は今までどおり `key` で探すので、既存の挙動は変わらない。
  新旧の世代が**同時に**階層にあるとき（後継が載るまでの間）は、同じ `positionKey` が重複する。`treeOf` の `indexByKey`（位置のキー → 配列の添字）は**新しい世代を優先**して登録し、子は新しい世代につなぐ
  （古い世代は、後継が載るまで描くだけの葉として扱い、後継が `NodeCache` にあれば選ばない。下の「点滅させない」）。
  `handleNodeLoaded` の「今の階層に無いキーを捨てる」確認は、`hierarchyByKey`（`key` が索引）で引くので、そのまま正しく働く（古い世代のキーが階層から外れたら、届いた結果は捨てられる）。
  `selectNodesForLayers` が候補に付ける `keyPrefix + node.key` も `key` のままなので、世代の付け方は「下見の側が、置き換えるノードに新しい `key`（`<位置のキー>@g<世代>`）と `positionKey` を付けて渡す」だけで、レンダラの選択のコードは `treeOf` のほかに変わらない。
  テストで、世代つきのノードを混ぜた階層で、親子が切れず、二重に描かれないこと、新旧が同時にあるとき子が新しい世代につながること、`hierarchyByKey` から両方引けることを確かめる
- **点滅させない（F-12 の 1）**: 新しい世代のキーはまだ GPU に無いので、古いキーをすぐ捨てると、そのセルが空になり、さらに AN-1 のフェードイン（`firstDrawnAtMs === null` から 250 ms のディザ、`animation.ts` の `nodeFadeFactor`）で 0 から出直す。
  2 回/秒の差し替えごとに下見が点滅する。そのため:
  1. 階層には、古いキーと新しいキーを**両方**入れて渡す（`replacements` で対にする）。古いキーは、新しいキーの GPU バッファが `NodeCache` に入るまで**描き続ける**（古いキーを外すのは、後継が載った時点で階層から外す側だけで足りる。選択側に「後継があれば古いほうを選ばない」という特別扱いは足さない。監査 F-23）
  2. 後継のノードが載るとき（`handleNodeLoaded`）、古いキーの `firstDrawnAtMs` を**引き継ぐ**（0 からのフェードにしない）。そのあとで古いキーを `NodeCache.remove(key)`（頂点・uniform のバッファを `destroy`、`totalPoints` を減らす）で捨て、階層からも外す
  3. 後継がなかなか載らない（読み込みが失敗した）ときは、古いキーを残したまま（見えなくならない）
- `replaceLayerHierarchy` がすること:
  1. `Layer.hierarchy`・`hierarchyByKey`・`sceneBounds` を差し替える（`elevationRange` はヘッダーの範囲から決まるので変わらない）。**`intensityRange` は広げるだけで、狭めない・`null` に戻さない**（F-17。残るノードは読み直されないので、範囲を変えると色が跳ぶ）。カメラは動かさない。グリッドは `updateGridFromVisibleLayers` で合わせ直す
  2. `replacements` の古いキーの読み込み中・待ちを取り消す（新しい口 `NodeLoader.cancel(key)`）
  3. **新しく足す確認（F-16）**: `handleNodeLoaded` は、今は通し番号で消えたレイヤーかどうかだけを見る（`point-cloud-renderer.ts` の `handleNodeLoaded`）。ここに「キーが今の階層に無ければ捨てる」を足す。取り消しに間に合わず届いた古い結果をこれで捨てる（今のコードにある確認ではない）
- **レイヤーごとの統計（F-13）**: `RenderStats` は全レイヤーの合計しか持たない。`getLayerStats(layerId)` で、そのレイヤーの描画点数・描画ノード数・読み込み中・待ちを返す（`updateStats` の集計でレイヤーごとにも数える）。切り替えの条件の判定に使う
- 無効になるもの: ノード選択の結果（次のフレームで階層から作り直す。キャッシュしていない）、統計（次の更新で正しくなる。最大 500 ms の遅れ）、古いキーの GPU バッファ（上の手順で）。
  idle-boost・点予算の自動調整・他のレイヤーには触らない
- 呼ぶ頻度は 1 秒に数回まで（下の「状態の流れ」）。数百〜数千ノードの配列を渡すだけ（ノード数に比例する処理は既にフレームごとにある）
- テスト（vitest、GPU なし）: 差し替え後に、後継が載るまで古いキーが選ばれ続ける／後継が載ったら古いキーが選ばれず `destroy` される／後継が `firstDrawnAtMs` を引き継ぐ（フェードが 0 に戻らない）／
  世代つきのノード（`key` は `…@g5`、`positionKey` は `d-x-y-z`）が混ざっても木の親子が切れず、二重に描かれない／新旧が同時にあるとき子が新しい世代につながる／`hierarchyByKey` から新旧の両方が引ける／取り消しに間に合わなかった古い結果が捨てられる／`intensityRange` が狭まらない／`getLayerStats` がレイヤーごとの値を返す／既存の `addLayer`・`removeLayer` が変わらない。実 GPU での確認は別（未確認）

ADR-0023 の `LayerApi` での見え方: プラグインには `layers.addProvisional(options)` が `ProvisionalLayerHandle`（`id`・`grow(nodes, replacements)`・`finish(finalLayerId)`・`discard()`）を返す形にし、`replaceLayerHierarchy` はホストの中にしまう。
下見は「開く」の中核の一部でプラグインではないが、同じ口を ADR-0023 の将来のプラグイン（途中経過を出すツール、表示範囲で中身が変わるレイヤー）が使える。
一覧には `provisional: true` を持たせ、「下見」の印を出す（下の「ADR-0022/0023 との整合」）。

### 下見の持ち方

- **平らな 16×16 の問題（F-21）**: 下見を平らなセルの集まりにすると、見下ろした画面でも、下見が最大 1,342 万点（cap）の**全部**を描こうとする（点予算の半分まで。COPC は同じ画面を 79 万〜200 万点で描いている）。
  LOD が無いので、画面の大きさに合わせて減らせない。PF-1 で、下見あり・なしの fps を見る（AC に入れる）か、**最初から 2 段の階層（根＝粗い間引き、子＝細かい点）にして**レンダラの LOD で画面に必要な分だけ描かせる。後者を勧める（根と子の点は同じ入れ子の間引きから作れる）

- 保管庫は **ノード形式（`node-format`、1 点 20 B）のバッファそのもの**で持つ。`readNode(key)` は保管庫のバッファを返すだけの小さなリーダー
- 間引きは、**点の通し番号のハッシュの下位ビット**で決める（`hash(i) % 2^k == 0` なら残す）。k が大きいほど粗い。
  粗くするときは、残っている点から `hash(i) % 2^(k+1) != 0` の点を捨てるだけで、点が全体に一様に残る（入れ子）。走査順に並んだ入力でも、読んだ範囲では一様
- 空間への割り振りは、ヘッダーの bounds を一定の格子（例: 水平 16×16）に切り、セルごとに 1 ノードにする。
  セルの点が増えたら新しい世代のキーで置き換える（`replacements` に古いキーと新しいキーを対にして渡す。上の「点滅させない」の手順）。1 回の差し替えで置き換えるセルは、変わったものだけ
- k の初期値は、ヘッダーの総点数から決める: 最終的な下見の点数が目標（下の「メモリ」）になるように `k = ceil(log2(総点数 ÷ 目標))`。
  総点数が 100 万点以下の入力は下見を出さない（変換が数秒で終わる。BENCH の 6.2M 点でも 2〜6 秒）
- 複数ファイル（55 枚）は、ファイルを順に読むので、下見は**読み終えたタイルから**広がる（最初は 1 枚ぶんだけ）。範囲の枠は最初から全部出す。
  全体を最初から粗く見せたい場合は、LAS（非圧縮）に限り各ファイルから間引いて読む「下見だけの先読み」が考えられるが、
  読み取り量が入力のほぼ全部（12 GB）になりうるので、PF-1 で測ってから決める（未測定）
- 読み込みの終わり（55 枚で 81 秒）から変換の完了（220 秒）までの約 140 秒は、下見が変わらない（F-10）。
  この間は、各タイルの範囲の枠（ヘッダーの確認 `summarize_headers` の結果で最初から出せる）と「細部を準備中（経過 xx 秒）」を出す。
  変換の後半は割合が取れない（`PostProcessing` の通知だけ。`streaming.rs` のドキュメント参照）ので、割合は出さず経過時間だけにする（割合を出すには変換側にフックが要り、PF-1 の範囲外）

### 変換のどこに足すか（F-4）

デスクトップの変換の入口は**4 つに分かれている**。下見の点を取る口は、それぞれの読み込みの出口に要る:

| 経路 | 関数 | 口を足す場所 | 補足 |
|---|---|---|---|
| 単一の LAS/LAZ | `pcv_convert::streaming::convert_and_timings` | `BatchedLasPoints`（64Ki 点ごとのバッチ） | 本番の単一ファイル。`on_progress` は件数しか渡さない |
| 複数の LAS/LAZ（渋谷 55 枚はここ） | `pcv_convert::merge::merge_paths_and_timings` | `MultiFileLasPoints` の読み出し | 別の読み手。入力ごとに CRS・スケールの合わせ直しがある |
| 形式が混在 | `pcv_convert::import::merge::convert_paths_to_copc_and_timings` | 形式ごとの読み手の出口 | |
| PLY/PCD/E57 | `pcv_convert::import::convert_to_copc_and_timings` | `import::convert` の読み込みループ（このクレート側にある） | |
| Web（全形式） | `crates/pcv-wasm`（`convert`・`point_file_import`・`point_merge` など） | TypeScript が回すバッチの出口（Worker から取り出す） | `pcv-wasm` は `pcv-convert` に依存できず、読み手が別（ADR-0020） |

どの経路も「読み込んだ点（座標・色などを含む 1 バッチ）を、変換とは別に 1 回だけ見るコールバック」を足す形で、ADR-0019 の分割・LOD・圧縮には触れない。
ただし、口が **5 か所**に要り、点の座標系（スケール・オフセット、複数ファイルでの合わせ）を下見のバッファに直す処理が経路ごとに要る。
このため実装の大きさは **中〜大**（以前の草稿の「小〜中」は過小だった）。**範囲の分け方（コーディネーターの判断）**: PF-1 は**単一 LAS/LAZ（デスクトップと Web）に絞る**。PF-1 で、下見の点を受ける型（例 `PreviewSink`）を `pcv-convert` に 1 つ定義し、
複数 LAS（10 枚・55 枚。`merge_paths_and_timings`）は直後の PF-2 で同じ型を使って足す。形式が混在する経路と PLY/PCD/E57 は、入口を統合するリファクタリングと一緒にやる。

**構成の負債**: 変換の入口がデスクトップで 4 経路、Web で別の読み手と、計 5 つに分かれていて、同じ「読み込みの出口」が 5 回要る。
下見を足すと 5 つの口が増えて負債が広がる。経路を 1 つの「点の源（`PointSource`）」に寄せるリファクタリングを、PF-1 の前に別タスクとして起こすことを勧める
（ADR-0020 が言う「重複する読み手を減らす」と同じ方向）。寄せずに進める場合の分け方は、上のとおり（PF-1 は単一 LAS/LAZ、PF-2 で複数 LAS）。

### メモリ（AC-4。F-5: 固定の上限ではなく、空きに応じて増やし、逼迫したら手放す）

所有者の依頼は「メモリに余裕があれば先に使う」。そこで下見の上限は固定にせず、空きメモリに応じて決める。メモリを使うものは下見だけではない:

| 使うもの | 大きさ | 出どころ |
|---|---|---|
| 下見の保管庫 | 点数 × 20 B（下の目標で決まる） | この ADR |
| `NodeCache`（GPU に載せた点） | デスクトップ最大 1 GiB（`pointBudgetMax` 約 2,684 万点 × 20 B × 2）。モバイルは deviceMemory ÷ 64 | `device-profile.ts` |
| 変換の中のメモリ | ADR-0019 の既定で、小さな部分木をメモリで仕上げる予算が約 1 GiB。実測の private ピークは 309〜492 MiB（1 枚は回によって約 370〜480 MiB。上は監査役の再計測値） | ADR-0019、BENCH-first-open |
| Web の変換 | ブラウザ全体の private で 1 枚 974〜1,040 MiB、10 枚 1,696 MiB（wasm32 の 4 GiB の上限が別にある） | BENCH-first-open |

**デスクトップ（空きメモリが取れる）**:

- 空きメモリ A（利用可能な物理メモリ）を、`GlobalMemoryStatusEx` の `ullAvailPhys` で取る。Windows は `pcv-convert` が既に依存する `windows-sys` に `Win32_System_SystemInformation` の feature を足すだけ（新しい依存は無い）。
  Linux/Android は `/proc/meminfo` の `MemAvailable`（Android でも読める）。macOS は対象外（今のところ出していない）
- 下見の目標点数 `cap = clamp(A × 4% ÷ 20 B, 50 万点, pointBudgetMax ÷ 2)`。例: A = 25 GiB なら 1 GiB ÷ 20 B で 5,300 万点だが、`pointBudgetMax` の 1/2、約 1,342 万点（268 MB）で止める（推定の例。実機で確かめていない）。A = 4 GiB なら 約 860 万点
- **上限を `pointBudgetMax` の 1/2 にする理由**: レンダラは点予算（最大でも `pointBudgetMax`）を超えて描かない。それを超えて下見を持っても画面には出ない。さらに点予算は全レイヤーで共有なので、切り替えの間に COPC と下見が同時に描かれると、下見は予算の半分までしか描けない（上の「切り替え」）。
  さらに、最初の画面で実際に描く点は 79 万〜200 万点（BENCH）。カメラを寄せて点予算を使い切るまで細かく見る（idle-boost）ときだけ、2,000 万点台が効く。
  よって「余裕があるほど増やす」効果は、空きが数 GiB を超えたあたりで頭打ち（上の例のとおり。1,342 万点まで）。それ以上の余裕は、変換とキャッシュに残すのが正しい
- **変換の中のメモリ予算は、変換を始めるときに決める（F-14。コーディネーターの判断）**: ADR-0019 の「メモリで仕上げる部分木の予算」は、writer に開始時の `u64`（`memory_budget_bytes`）で渡され、一度だけ割って使う（`vendor/copc-writer/src/writer.rs`）ので、変換の途中では変えられない。
  vendor は変えず、**変換を始めるときの空きメモリ A から予算を決める**（A が小さければ既定の約 1 GiB より小さい値を渡す。式の案: `min(1 GiB, A × 10%)`。推定）。途中の逼迫には、下の 1・2（下見と `NodeCache`）だけで応える
- 手放す順（A を 5 秒ごとに見る。閾値は推定で、PF-1 で実機に合わせる。`total` は物理メモリの合計）:
  1. A < max(2 GiB, total の 10%): **下見を 1/2 に**（k+1。入れ子なので捨てるだけ）
  2. A < max(1 GiB, total の 5%): **`NodeCache` を縮める**（`setPointBudget` で点予算を下げる。これは既存の口）。下見はさらに 1/2。
     A < 512 MiB: 下見は捨てて、仮のレイヤーを消し、進捗の表示だけに戻る（変換は続ける。変換のメモリは開始時に小さめに決めてあるので、途中で減らせなくても落ちない見込み。未検証）
  A が戻ったら、下見は増やさない（一度捨てた点は取り戻せない。変換が終われば COPC が出る）。`NodeCache` の点予算は、既存の自動調整（ADR-0010）が戻す
- 下見が増やすメモリは、最大でも A の 4%（上の式）。他の使い手（キャッシュ、変換）が先に足りなくなる前に下見が手放す順になっている

**Web/Android**: 空きメモリは取れない（`performance.measureUserAgentSpecificMemory` はクロスオリジン分離が要り、GitHub Pages では使えない）。`navigator.deviceMemory`（丸めた値）しか無い。
Web は**変換のメモリ（ブラウザ全体で 1.0〜1.7 GiB、wasm32 の 4 GiB の上限）が先に問題になる**。下見は wasm のヒープの外（Worker の外の JS ヒープ）に置き、
点数を `min(400 万点, pointBudgetMax の 1/2)`（`pointBudgetMax` の 1/2 は、切り替えの条件のためでもある。400 万点 × 20 B = 80 MB。ブラウザ全体の 1.0〜1.7 GiB に対して約 5〜8%。モバイルは約 84 万点で 17 MB）に固定して、
**変換のメモリを悪化させない**。Web の変換は一時領域の quota（実測 10 GiB）が先に尽きるので、下見のために断るケースは増えない。メモリの少ない端末での確認は未実施。

### ADR-0022/0023 との整合（F-6）

- **下見のレイヤーの扱い**: 下見のレイヤーは `provisional: true`（一覧に「下見」の印）。レイヤーを元にするツール（計測・土量・断面・ラスタ・間引き・フィルタ・DTM・結合）は、
  **下見には走らせない（ボタンをグレーアウトし「変換が終わるまで使えません」と出す）**。理由: 下見は点の一部なので結果が全点と食い違い、ADR-0018 の「選んだレイヤーから新しいレイヤーを作る」の元になれない。
  警告つきで走らせる案は、間違った土量が保存されうるので採らない。表示の設定（着色・EDL・点の大きさ）は下見にも効かせる
- **レイヤー ID は差し替えで変えない**（F-2 の (ii)）。COPC が描けたあと、下見のレイヤーを消して COPC のレイヤーを残す（COPC のレイヤーの ID は新しい）。
  プラグインが持つ下見の ID は `finish(finalLayerId)` で COPC の ID に付け替える通知を受ける
- **変換の途中で利用者が下見のレイヤーを消したら、変換を中止する**（`cancelConversion`）。消す前に「変換も中止します」と確認を出す（変換が止まるのを知らずに消さないように。ダイアログの形は HANDOFF 5 章に従う）。変換の ID を持ち、中止後に届く `conversionFinished` は、その ID の下見が無ければ**捨てる**
  （R11 の `prepareToOpen` は `cancelled` で返る。完了が先に届いた場合の競合は、`update` が「その ID の下見が一覧に無ければ COPC を足さない」とするだけで済む）
- **状態の流れ**（ADR-0022）: Model は `{ conversionId, phase, previewPoints, previewLayerId | null }`、Msg は `previewStarted`・`previewGrew`・`conversionFinished`・`conversionFailed`・`previewDiscarded`、
  Effect は保管庫への追加・`replaceLayerHierarchy`・`cancelConversion`。
  `previewGrew` は**間引く**: 保管庫への追加は毎バッチ（約 66 回/秒＝430 万点/秒 ÷ 64Ki）でよいが、Msg を `dispatch` するのは最大 2 回/秒（統計の更新と同じ 500 ms）。
  差し替え（`replaceLayerHierarchy`）も同じ頻度で、最後の 1 回だけが効く（間のものは畳む）。遷移（失敗しても下見が残る、中止後の完了を捨てる）は `update` の純粋な関数として vitest で確かめられる

### PF-1 の受け入れ基準の案（F-7。変えられる数値の線）

PF-1（単一 LAS/LAZ。デスクトップと Web）の AC の案。入力は `data` にある大きな単一ファイルから選ぶ: `beer.laz`（LAZ、66,848,096 点、470 MB。LAS 1.2 点形式 2）が最大の単一 LAS/LAZ（`data/` を確認した）。
渋谷の 1 枚（620 万点、LAS）も測るが、変換が 2〜6 秒で終わるので効果は小さい（下見を出さない閾値 100 万点より上だが、利用者にとっては待ちが短い）。意味のある確認は `beer.laz` 級のファイルで行う。

1. 最初の点まで（ファイルを渡してから、最初の下見の点が描かれるまで）: **ネイティブ ≤ 1 秒、Web ≤ 2 秒**。`beer.laz`（Web は quota と時間で開けるか PF-1 の最初に確かめる。開けなければ渋谷 1 枚と、先頭 数枚を 1 枚に結合した LAS で代える）と渋谷 1 枚、P コア固定、各 3 回の最大値。「最初のノードが載った時刻」で測る（統計の 500 ms の粗さを避ける）
2. 下見ありの変換時間は、下見なしの **+5% 以内**（同じ入力・同じ日・P コア固定、3 回の中央値。BENCH の `beer.laz` 30.3 秒なら +1.5 秒）
3. 下見の CPU 側の private の増分: 目標点数 × 20 B の **1.2 倍以内**（デスクトップの cap は最大 1,342 万点＝268 MB なので上限は約 322 MB。Web の 400 万点なら 96 MB。測り方は BENCH と同じ private）
4. 切り替え: COPC への切り替えの前後で、描画点数が点予算 B の 1/2 を**下回らない**か、COPC の読み込みが尽きている（レイヤーごとの統計の記録で。画面の確認も）
5. 中止・失敗: 失敗すると下見が残り、エラーが既存の表示に出る。下見を消す前に確認が出て、消すと変換が中止される。後から届いた完了は捨てられる（`update` の遷移として vitest）
6. メモリ: 空きを人工的に減らした状態（大きなダミーの確保）で、下見が手放す順（1 → 2）に従い、アプリが落ちない（`update` の遷移の vitest と、実機での確認）。変換のメモリ予算が開始時の空きから決まる（関数の vitest）
7. 下見あり・なしで、見下ろした画面の fps を比べる（F-21。平らな階層なら必須。2 段の階層にした場合も確認する）
8. レンダラの口（`replaceLayerHierarchy`・`getLayerStats`・`NodeCache.remove`・`NodeLoader.cancel`）の vitest（上の「テスト」。点滅しない・二重に描かない・フェードを引き継ぐ・`intensityRange` が狭まらない）が緑。実 GPU の確認は未確認として手順を残す

PF-2（複数 LAS。`PreviewSink` を `merge_paths_and_timings` に足す）の AC の案:

1. 渋谷 10 枚・55 枚（デスクトップ）で、最初の点まで ≤ 1 秒、各 3 回の最大値。Web の 10 枚は ≤ 2 秒（Web の 55 枚は quota で開けない）
2. 最初の 1 秒以内に、各タイルの範囲の枠と「全体の x%（読み終えたタイルの割合）」が出る
3. 変換時間 +5% 以内（55 枚 220 秒なら +11 秒）、private の増分の上限は PF-1 と同じ式

### 案の比較（AC-3）

| | (a) 下見の点（採る） | (b) LOD の上の段を先に書き、途中の COPC を開く | (c) COPC の初回表示の改善 |
|---|---|---|---|
| 最初の点までの時間 | ネイティブ 約 0.5〜1 秒、Web 約 1〜2 秒（推定。入力の最初の 64Ki 点が 0.07〜0.08 秒で届く実測＋ノードを描くまでの実測 0.2〜0.6 秒＋Web で内訳に入っていない約 0.9 秒） | 読み込みと spill が終わるまで（55 枚で約 81 秒、Web 10 枚で約 10 秒）＋ 1 回目の分割（未測定）。入力の大きさに比例する | COPC では既に 0.2〜0.6 秒。改善の余地が小さい |
| 入力の大きさへの依存 | 無い（最初の数十万点が届けば描ける） | ある | ほぼ無い |
| メモリの上限の決め方 | 空きメモリに応じた目標点数（上の「メモリ」）。手放す順つき | 追加は不要 | 追加は不要 |
| 落ちないための仕組み | 目標点数＋入れ子で粗くする＋手放す順（下見→NodeCache。変換のメモリは開始時に決める）。失敗しても下見は残る | 途中のファイルを開いたまま書き続けるので、壊れた COPC を開く危険がある | ― |
| ADR-0019 との関係 | 触れない（読み込みの出口にコールバックを足すだけ） | **衝突する**。親ノードの点は「ラン全体から均等に」選ぶ（M4-16）ので、上の段はラン全体を 2 回読むまで決まらない | 無関係 |
| Web と デスクトップの差 | 保管庫の置き場所が違う（Rust 側／JS）。メモリの取り方が違う（空き／固定） | Web の OPFS の途中ファイルを別ハンドルで開く必要（同期アクセスハンドルは 1 つ。ADR-0012） | ― |
| 実装の大きさ（推定） | **中〜大**（レンダラの口、5 つの読み込みの出口、保管庫、仮レイヤー、メモリの監視） | 大（vendor のライターと LOD の変更） | 小 |

(b) を採らない理由: 最初の点までの時間が入力の大きさに比例したまま残る（所有者の目標 1 を満たさない）うえ、vendor の変換の中を変える必要があり、
過去に何度も直した部分（ADR-0019 の前後の M4-1・M4-6・M4-7・M4-9）にもう一度手を入れることになる。

### 壊れやすい所（未検証）

1. **平らな階層と、中身が変わるノード**: (1) レンダラが、点を持たない根の無い平らなノードの集まりを階層として受けるか。コードを読むと、`d-x-y-z` 形でないキーや先祖の無いノードは roots に入る作りなので受けられそうだが、実行して確かめていない（未確認）。
   受けなければ、下見は「根 1 つ＋ 8 の子」の 2 段にする。(2) 中身が変わるノードは新しいキー（世代つき。位置のキーとは別に持つ）にする規則と、`replaceLayerHierarchy`・`NodeCache.remove`・`NodeLoader.cancel`、後継が載るまで古いキーを描く手順、フェードの引き継ぎを守って、
   点滅・二重描画・古い GPU バッファ・古い読み込みの結果が残らないこと。どちらも PF-1 の最初に小さな試作と vitest で確かめる
2. 下見から COPC へ**途切れずに**切り替わること（切り替えの条件は上。画面での確認が要る。未確認）
3. 複数ファイルで、下見が最初は 1 枚ぶんしか出ない（上記）。「変換中、全体の x% が見えています」の UX
4. 変換中に下見を描くことで CPU/GPU を取り合い、変換が遅くなる可能性（AC 2 で測る。未測定）
5. 入力の点の順序が偏っていると、密度は一様でも見える範囲が偏る
6. Tauri のアプリそのものでの時間（PF-0 はネイティブを example で、Web を実ブラウザで測った）
7. 空きメモリの閾値は推定。`GlobalMemoryStatusEx` の値が、OS のキャッシュ（ファイルキャッシュ）を空きに含める点が実際の逼迫とずれる可能性

## 採らなかった案

- **全点をメモリに読んでから描く**: 数億点で点数に比例して落ちる（CLAUDE.md「メモリが点数に比例しないこと」）
- **変換を速くするだけ**: 55 枚で 220 秒、Web 10 枚で 74 秒の待ちは、LOD の索引と圧縮が主で、1/10 にするのは別の大きな仕事。待ちの間に何も見えないこと自体は変わらない
- **案 (b)**: 上の表
- **下見を消して COPC を足し直すだけの案 (i)（レンダラを変えずに、ID を変える）**: 下見が最初の中身から細かくならず（階層が固定）、ID が変わるのでプラグインの参照が壊れる。
  (ii)（階層の差し替え）は汎用の口になり、他の用途にも使える

## PF-1 以降のための確認事項

- 上の「壊れやすい所」の 1（平らな階層と、中身が変わるノード）の試作
- 変換の入口を 1 つに寄せるリファクタリングを先にやるか（上の「構成の負債」）
- 下見あり・なしでの変換の時間
- 55 枚の下見の見え方と、LAS の先読み（読み取り量）の測定
- 空きメモリの閾値と `cap` の式の割合（4%）を、実機で変換のピークと比べて決め直す

## 改訂（PF-1a、2026-12-03）: レンダラの口の実際の形

PF-1a で「レンダラに足す口」を実装した。本文の案と違う所と、レンダラの暗黙の約束をここに書く（本文は書き換えない）。
形は `src/renderer/adr-0024-shape.test.ts` が、下の ts のブロックとコードを突き合わせる。

```ts
interface LayerHierarchyNode extends HierarchyNodeInfo {
  positionKey?: string;
}
interface NodeReplacement {
  oldKey: string;
  newKey: string;
}
interface LayerStats {
  drawnPoints: number;
  drawnNodes: number;
  loadingNodes: number;
  queuedNodes: number;
}
replaceLayerHierarchy(layerId: string, hierarchy: LayerHierarchyNode[], replacements: readonly NodeReplacement[]): void
getLayerStats(layerId: string): LayerStats | null
remove(key: string): void
peek(key: string): CachedNode | undefined
cancel(key: string): void
loadingCountWithPrefix(prefix: string): number
queuedCountWithPrefix(prefix: string): number
```

- 置き場所: `replaceLayerHierarchy`・`getLayerStats` は `src/renderer/point-cloud-renderer.ts`、`LayerHierarchyNode` は `src/renderer/node-selection.ts`、`NodeReplacement` と差し替えの手順（`replaceLayerNodes`・`storeLoadedNode`）は `src/renderer/layer-nodes.ts`、`LayerStats` と `layerStatsOf` は `src/renderer/render-stats.ts`、`remove`・`peek` は `NodeCache`、`cancel`・`…WithPrefix` は `NodeLoader`
- **`positionKey` は `HierarchyNodeInfo` ではなく、レンダラの型 `LayerHierarchyNode`（`HierarchyNodeInfo` を広げたもの）に置いた。** PF-1a の範囲が `src/datasource/` を触らないため。`HierarchyNodeInfo[]` はそのまま `LayerHierarchyNode[]` として渡せるので、`addLayer` と COPC の道は変わらない。下見の階層を `DataSource` から渡す PF-1b で、`HierarchyNodeInfo` に移すかを決める
- `getLayerStats` の描画の値は、`updateStats` で数えるのではなく、呼ばれたときに前のフレームで描いたノード（`lastDrawn`）から数える。読み込み中・待ちは `NodeLoader` のキーをレイヤーの接頭辞で数える。全体の `RenderStats` は変えていない
- 足した口: 本文に無い `NodeCache.peek`（LRU の順を動かさずに読む。引き継ぐ `firstDrawnAtMs` を読むのに使う）、`NodeLoader.loadingCountWithPrefix`・`queuedCountWithPrefix`（`getLayerStats` 用）
- `NodeLoader.cancel` は、待ちのキーを消し、読み込み中のキーはその結果を `onLoaded`・`onFailed` に渡さない。`readNode` 自体は止められないので、返るまでは同時に読む枠を使い続ける（`loadingCount` には数えない）
- 差し替えの手順で、本文より細かく決めたこと:
  1. 対にした古いキーがまだ GPU に無い（読み込み中か、読んでいない）なら、残しても描く物が無いので、すぐ階層から外し、読み込みを取り消す（残すと、次のフレームでまた要求される）
  2. 後継がまだ載らないうちに後継をさらに差し替えたとき（g1 を描いている間に g2 → g3）は、描いている g1 を g3 の前の世代として持ち続ける。g2 は外して取り消す。g3 が載ったら g1 の `firstDrawnAtMs` を g3 が引き継ぐ
  3. 前の呼び出しの対（後継待ち）は、次の呼び出しの `replacements` に書かなくても続く。後継のキーが次の階層に無いか、古いキーがキャッシュから消えていたら、対を捨てる
  4. 古いキーは、レンダラが階層の配列の**前**に並べ直す。木（`treeOf`）は同じ位置のキーが重なると配列の後のものに子をつなぐので、呼ぶ側が新旧をどの順で渡しても、子は新しい世代につながる
  5. 後継が載るとき、古いキーの `firstDrawnAtMs` は `cache.set` の**前**に読む（`set` の追い出しで古いキーが先に消えても、フェードを引き継げるように）
  6. 差し替えでバッファを捨てたノードが前のフレームの `lastDrawn` に残るので、点の拾い上げ（`pickPoint` の `renderDepthWindow`）には、まだキャッシュにあるノードだけを渡す（`stillCached`）。渡すノードはテスト（`src/renderer/point-cloud-renderer-layers.test.ts` の "does not hand the depth pick a node whose buffers the replacement destroyed before the next frame"。GPU をモックしたもの）で確かめた。実 GPU で WebGPU のエラーが出ないことは未確認
- 「依存するコードの確認」の表の `hierarchyByKey` の行だけ、参照先を `src/renderer/point-cloud-renderer.ts:309` から `src/renderer/layer-nodes.ts:34` に直した（PF-1a で `hierarchyByKey` を作る所が `layer-nodes.ts` の `hierarchyFieldsOf` に移り、`npm run check:docs` が「宣言が無い」で落ちたため。前提の文は変えていない）。ほかの行（`addLayer`・`handleNodeLoaded`・`updateStats` など）の行番号は PF-1a で数十行ずれたが、検査が通るので直していない
- 平らな階層（「壊れやすい所」の 1 の (1)）: `d-x-y-z` 形でないキーの 16×16 のセルは、全部が根として選ばれ、キャッシュにあるものは選択の結果の `toDraw` に入った（vitest。GPU での描画は未確認。`src/renderer/node-selection-generations.test.ts` の "selects every one of the 16x16 cells as a root and puts the cached ones in toDraw"）。下見を 2 段の階層にする必要は無い

### レンダラの暗黙の約束（PF-1a で書き出した）

1. **同じ `key` の中身は変えない。** 中身が変わるノードは新しい `key`（例 `3-1-2-0@g5`）にする。レンダラは `key` が同じなら読み直さず、キャッシュの中身をそのまま使う
2. **`key` は読み込み・キャッシュ・選択の唯一のキー。** `readNode` の引数、`NodeCache` のキー（レイヤーの接頭辞＋`key`）、選択の候補、`hierarchyByKey`、`handleNodeLoaded` の「今の階層にあるか」の確認は、全部 `key` で引く。`positionKey` はこれらに使わない
3. **親子は `positionKey ?? key` の位置で決まる。** 位置が `d-x-y-z` の形なら、`parentKey` で先祖をたどってつなぐ。形が違う位置（平らなセルなど）や、先祖が階層に無いノードは根になる。同じ位置が重なったら、配列の後のものが子を持つ（`replaceLayerHierarchy` は古い世代を前に置く）

## 改訂（PF-1b、2026-12-05）: 下見を受ける口・イベント・`pcv://` のパス・保管庫を捨てる時期・仮の cap

PF-1b で、デスクトップの単一 LAS/LAZ の変換から下見の点を取り出し、`DataSource` まで渡す道を作った（画面に描くのは PF-1c）。本文の案と違う所と、決めたことを書く（本文は書き換えない）。
TS の形は `src/datasource/adr-0024-preview-shape.test.ts` が、下の ts のブロックとコードを突き合わせる。

### 口の形

- Rust（`crates/pcv-convert/src/preview/`）:
  - `PreviewSink`（`begin(&PreviewSource)`・`accept(index, &LasPointRecord)`・`end_of_batch()`）。`streaming.rs` の `BatchedLasPoints` が、ヘッダーを読んだ後に `begin`、点を 1 つ渡すたびに `accept`（通し番号は 0 始まりの読んだ順）、バッチを読み足す前と読み終えたときに `end_of_batch` を呼ぶ
  - 口を受けるのは新しい `convert_and_timings_with_preview`。`convert_and_timings` は口の無い `NoPreview` で呼ぶだけで、前と同じに動く。口の有無で COPC がバイト単位で同じことを、105 万点の LAS でテストした（`crates/pcv-convert/tests/preview_conversion.rs` の `the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_feed`）
  - `PreviewFeed`（`PreviewSink` の実装）は、残す点だけを手元に最大 64Ki 点（`PREVIEW_PENDING_LIMIT`）ためて、バッチの終わりに保管庫へ入れる。保管庫は `PreviewChannel`（`Mutex` と `Condvar`）の中にあり、`pcv://` の読み出しと共有する
  - `PreviewChannel::run_publisher` を別のスレッドで回し、変わったセルがあれば階層を作って送る。**最初の 1 回はすぐ、そのあとは 500 ms（`PREVIEW_PUBLISH_INTERVAL`）より短い間隔では送らない**。間の変化は「変わったセル」の印として畳まれ、次の 1 回にまとまる。
  - **例外（監査 R1 F-1 で直した）**: `close`（変換の終わり。成功・失敗とも）の後は、残った変化を**間隔を待たずにすぐ** 1 回送ってから止まる。間隔を待つと、`PreviewSession::finish` がこのスレッドを待つので `conversion-done` が最大 0.5 秒遅れるため。このため、変換の終わりの前後だけは 500 ms より短い間隔で 2 回送ることがある。最後の下見は `conversion-done`・`conversion-failed` より先に送る（`finish` が送るスレッドの終わりを待ってから、変換のスレッドが終わりのイベントを送る）
  - 送るかどうかの判定は純粋な関数 `next_publisher_step`（中止 → 止まる、変化なし → close なら止まる・でなければ待つ、変化あり → close か初回か間隔が過ぎたら送る・でなければ残りを待つ）で、`crates/pcv-convert/tests/preview_channel.rs` がテストする
- 本文の「64Ki 点ごとのバッチ」は誤りだった。`BatchedLasPoints` は 1Mi 点（`READ_BATCH_SIZE`）ずつ読む。保管庫へ入れるのは、64Ki 点の手元の上限か、1Mi 点の読み足しのどちらか早いほう
- 保管庫（`PreviewStore`）は、セルごとに **20 B の点のレコード（`encode_node` で作ったものからヘッダーを除いた部分）と、点ごとの間引きの段（1 B）** を持つ。読み出しのときに `encode_node(&[], …)` のヘッダーに点数を書き入れて前に付ける（形式は変えていない。`a_node_reads_as_encode_node_of_its_points_with_the_cell_corner_as_origin` が `encode_node` と同じバイト列になることを確かめる）。原点はセルの角（x・y はセルの下端、z はヘッダーの最小）
- 間引きの段は、通し番号の `splitmix64` のハッシュの末尾の 0 の数（最大 63）。段が `k` 以上の点を残す。`k` の初期値は `ceil(log2(総点数 ÷ cap))`。点数が cap を超えたら `k+1` にして、段が `k+1` 未満の点を捨てる（入れ子）
- 色の 8 bit・16 bit は、最初に保管庫へ入れた点で決める（どれかの成分が 255 を超えたら 16 bit。COPC の `color_depth::detect` と同じ規則を、`pcv-core` を変えずに `store.rs` に持った）。決めた後に別の深さの点が来ても変えない（COPC は根のノードの点で決めるので、まれに色の明るさが下見と COPC で違いうる。未確認）
- ヘッダーの範囲の外の点は、端のセルに入れ、そのセルの範囲（`bounds_min`・`bounds_max`）を広げる。座標が有限でない点は捨てる。点が 0 個のセルは階層に出さない。間引きで点が 0 個になったセルは、階層から外す（`replacements` には書かない）
- `positionKey` は `HierarchyNodeInfo` に移さず、`DataSource.ts` の新しい型 `PreviewNodeInfo`（`HierarchyNodeInfo` を広げたもの）に置いた。レンダラの `LayerHierarchyNode` とは構造が同じなので、そのまま渡せる。COPC の道は変わらない

```ts
interface PreviewNodeInfo extends HierarchyNodeInfo {
  positionKey: string;
}
interface PreviewNodeReplacement {
  oldKey: string;
  newKey: string;
}
interface ConversionPreview {
  conversionId: number;
  totalPoints: number;
  hasColor: boolean;
  boundsMin: readonly [number, number, number];
  boundsMax: readonly [number, number, number];
  nodes: PreviewNodeInfo[];
  replacements: PreviewNodeReplacement[];
  readNode(key: string): Promise<ArrayBuffer>;
  discard(): Promise<void>;
}
onPreview?: (preview: ConversionPreview) => void;
```

- `onPreview` は `PrepareOptions` に足した。`TauriSource` は `onPreview` があるときだけイベントを聞く。`WebSource` は読まない（PF-1d）
- 変換の ID: `start_las_conversion`・`start_multi_las_conversion` の `Converting` は `{ kind: "converting", conversion_id }` を返す（TS は `conversionId: number | null`。Web は `null`）。変換の開始の応答より先に届いた下見は TS が持っておき、ID が分かってからその ID の分だけを順に渡す（`createPreviewRelay`）

### イベント

- 名前は `conversion-preview`（`src-tauri/src/conversion.rs` の `EVENT_PREVIEW`。送るのは `emit_preview` の 1 か所で、表 `EMIT_SITES` に足した）
- 中身: `conversion_id`・`total_points`・`has_color`・`bounds_min`・`bounds_max`（ヘッダーの値）・`nodes`（今の下見の階層の全部。`key`・`position_key`・`point_count`・`bounds_min`・`bounds_max`）・`replacements`（前に送った階層からの `old_key`→`new_key`）
- `replacements` は、前に**送った**キーから今のキーへの対だけ。送る間に何度変わっても、セルは送るときに 1 回だけ世代を上げるので、対は 1 つに畳まれる

### `pcv://` のパス

- 下見のノードは `preview/<変換の ID>/cell-<ix>-<iy>@g<世代>`（TS は `buildPreviewNodeRequestPath`。`convertFileSrc` が `/`・`@` を符号化したものも読む）。COPC のパス `<世代番号>/<d-x-y-z>` は最初が数なので、`preview/` で始まるパスと取り違えない（`lib.rs` の `the_copc_parser_never_takes_a_preview_path_for_a_node`）
- 応答: 形の不正（ID が数でない・キーが `cell-<0..15>-<0..15>@g<1 以上>` でない）は 400。下見が無い・キーが最後に送った世代でない場合は 409（COPC の「古い世代」と同じ。TS は `StaleNodeRequestError` にする）。読み出しの panic は 500
- **同じキーの中身は変えない**（PF-1a の約束 1）: セルは送った後も点が後ろに足されるだけなので、送った世代のキーは、送ったときの点数までを返す。次の世代を送った後は、古い世代のキーは 409 になる（レンダラは、まだ GPU に無い古いキーをすぐ取り消すので、困らない見込み。実機は未確認）。
  間引きで、送った世代の点が抜けたセルは、抜く直前に送った世代の中身（ノードのバッファ）を写して持ち、次にそのセルを送るまでその写しを返す（監査 R1 F-3。中止の直前に間引きが起きると、画面が持つ最後の階層のキーが読めなくなっていた）。中止の後は送らないので、写しは捨てるまで残る。
  メインの指示は「中止の前の変化を、中止の後も 1 回だけ送る」だったが、監査役の赤のテスト（`preview_audit_red.rs` の `every_key_of_the_last_update_sent_before_a_cancel_stays_readable`）は中止の後に何も送らないことも求めるので、送らずに、最後に送ったキーを読めるようにする形にした（AC-7 の「中止したら受け取りも止まる」とも合う）

### 保管庫を捨てる時期

- 変換の ID ごとに 1 つの保管庫を、Tauri の `PreviewState`（`src-tauri/src/conversion_preview.rs`）が持つ
- 変換が**終わっても・失敗しても・中止しても捨てない**（本文の「失敗・中止なら下見は残す」と、PF-1c が COPC へ切り替えるまで読める必要があるため）。中止したら、点の受け取りと送るのは止まる
- 捨てるのは次のとき:
  1. TS が `ConversionPreview.discard()`（Tauri のコマンド `discard_preview`）を呼んだとき（PF-1c が切り替えの後、または利用者が下見のレイヤーを消したときに呼ぶ）
  2. 新しい変換を始めたとき、終わった下見のうち**保管庫を持つもの**の新しい 1 つ（`MAX_ENDED_PREVIEWS_HELD`）より古いものと、保管庫を持たない終わった下見（100 万点以下の入力など）を捨てる（TS が `discard` を呼び忘れても、持ち続ける保管庫は「動いている変換の分＋1 つ」に限られる。下見を作らなかった変換が前の下見を押し出さない。監査 R1 F-8）
- 変換のスレッドが panic しても、`PreviewSession` の `Drop` が送るスレッドを止め、終わった扱いにする

### 仮の cap（PF-1e まで）

- デスクトップの cap は固定の **400 万点**（`DESKTOP_PREVIEW_POINT_CAP`）。本文の Web の値に合わせた。保管庫は 1 点 21 B（20 B のレコード＋1 B の段）なので約 84 MB。`pointBudgetMax` の 1/2（約 1,342 万点）より小さく、平らな 16×16 の階層で全部を描いても点予算の半分に収まる
- 本文の式（空きメモリの 4%）は PF-1e で入れる
- 抱えるメモリ: 点数は cap 以下。バイトは、レコードと段の容量（間引いた後は `shrink_to_fit` で返す。足すときは `Vec` の伸び方で最大 2 倍）と、間引きのときの送った世代の写し（最大で cap 点ぶん）を合わせて、cap × (3 × 21 B) ＋ 小さなヘッダー以下（`never_holds_more_points_than_the_cap_however_many_points_come_in` が `retained_bytes` で確かめる）

### 構成の負債（監査 R1 F-4。このタスクでは直さない）

- 16×16 の平らな格子では、1 セルの点数に上限が無い（外れ値で範囲が広がると、点が 1 セルに集まりうる）
- `pcv://preview` の読み出しは、保管庫の `Mutex` を握ったまま、そのセルのバッファを写す。点が集まったセルを読むたびに、変換の読み込み（保管庫へ入れる側）が待たされうる（推定。未測定）
- PF-1c で、下見を描いている間の読み出しの時間と fps を測り、必要なら、送った世代のバッファを `Arc` で共有して錠の外で写す、セルを細かく割る、などを決める

### 測ったこと（AC-6）

- `beer.laz`（66,848,096 点）の計測は、タスクシート `PF-1b-desktop-preview-source.md` の記録に、コマンドと出力のまま書いた
- **下見ありの変換時間が「+5% 以内」かは未確認**（監査 R1 F-2）。変換時間の回ごとのぶれ（下見なしだけで 10〜30%）が閾値より大きく、下見あり・なしの中央値の差は、作業役の 2 回で −2.3%・−0.8%、監査役の再計測で +11.4% と、どちらにも出た
- 代わりに、下見の処理にかかった時間そのものを積算した（`crates/pcv-convert/examples/preview_cost_bench.rs`）: 読み込みのスレッドの `accept`・`end_of_batch` が 0.438〜0.460 秒、送る前の階層づくり（`publish`）が 0.002〜0.003 秒（3 回、P コア固定）。同じ日の下見なしの変換（31.7〜54.5 秒）の 0.8〜1.5% に当たる。読み込みのスレッドで順に足される時間の見積もり（推定）で、変換時間の差を直接測ったものではない
- 最初の下見の階層ができるまでは 0.233〜0.269 秒（作業役・監査役の計 9 回）で、目安の 0.5 秒以内

## 改訂（PF-1c、2026-12-06）: 下見のレイヤーの状態の遷移・切り替え・カメラ・削除の確認

PF-1c で、デスクトップの単一 LAS/LAZ の下見を仮のレイヤーとして描き、変換が終わったら COPC に切り替えた。本文の「ADR-0022/0023 との整合」の Model・Msg の案と違う所と、決めたことを書く（本文は書き換えない）。
下の ts のブロックとコードの形は `src/app/adr-0024-preview-layer-shape.test.ts` が突き合わせる。

```ts
type PreviewPhase = "converting" | "converted" | "switching" | "stopped";
interface PreviewRun {
  readonly conversionId: number;
  readonly layerId: string;
  readonly phase: PreviewPhase;
  readonly copcLayerId: string | null;
  readonly preview: ConversionPreview;
}
interface PreviewModel {
  readonly runs: readonly PreviewRun[];
  readonly abandonedConversionId: number | null;
  readonly confirmingRemovalOf: string | null;
  readonly newestEndedConversionHadNoPreview: boolean;
}
type PreviewMsg =
  | { type: "conversionStarted" }
  | { type: "previewArrived"; preview: ConversionPreview; name: string }
  | { type: "conversionFinished" }
  | { type: "conversionFailed" }
  | { type: "conversionCancelled" }
  | { type: "copcLayerAdded"; layerId: string }
  | { type: "copcStatsSampled"; copcLayerId: string; stats: LayerStats | null; pointBudget: number }
  | { type: "previewRemovalRequested"; layerId: string }
  | { type: "previewRemovalConfirmed" }
  | { type: "previewRemovalDismissed" }
  | { type: "effectFailed"; error: unknown };
interface PreviewEffects {
  addPreviewLayer(layerId: string, preview: ConversionPreview, name: string): Effect<PreviewMsg>;
  replacePreviewHierarchy(layerId: string, preview: ConversionPreview): Effect<PreviewMsg>;
  removePreviewLayer(layerId: string): Effect<PreviewMsg>;
  discardPreview(preview: ConversionPreview): Effect<PreviewMsg>;
  cancelConversion: Effect<PreviewMsg>;
  reportFailure(error: unknown): Effect<PreviewMsg>;
}
type NewLayerCamera = "fitNodes" | "fitInputBounds" | "keep";
```

### 置き場所と形

- 遷移は `src/app/preview-layer.ts` の `updatePreview`（純粋な関数。ADR-0022 の update の形で、効果は `PreviewEffects` で受け取る。`src/plugins/view/model.ts` の `updateView` と同じ形）。効果は `src/app/preview-layer-effects.ts` の `createPreviewEffects`、プログラムは `createPreviewProgram`（`src/app/tea.ts` の `createProgram`）。React の側は `src/state/usePreviewProgram.ts` がビューアごとに 1 つ作るだけ
- **Model は「変換 1 つ」ではなく、下見の一覧（`runs`）にした。** 本文の `{ conversionId, phase, previewPoints, previewLayerId | null }` は変換 1 つ分だった。変換が失敗・中止して残った下見（`stopped`）や、切り替えを待つ下見（`switching`）がある間に、利用者が次のファイルを開けるので、1 つ分では前の下見を見失う
- `previewPoints` は持たない。点の数は保管庫（Rust）が持ち、TS は送られた階層をそのまま渡すだけのため
- 本文の `previewStarted`・`previewGrew` は `previewArrived` 1 つにした。最初か以後かは、その変換の ID の下見が `runs` にあるかで `update` が分ける（最初は `addPreviewLayer`、以後は `replacePreviewHierarchy`）。間引き（500 ms）は PF-1b の Rust の送る側で済んでいるので、TS では畳まない
- 段階: `converting`（変換中）→ `converted`（変換が終わり、COPC を開いている）→ `switching`（COPC のレイヤーを足した。統計を待つ）→ 下見を消して `runs` から外す。失敗・中止・COPC を開けなかったときは `stopped`（下見を残す）
- **残す終わった下見は 1 つまで**（PF-1c の監査 R1 F-2、R2 F-2）。
  - Rust の規則（`src-tauri/src/conversion_preview.rs` の `PreviewState::register` を読んで確かめた）:
    - 呼ぶのは、単一の LAS/LAZ の変換を始めるとき。大きさは問わない（`conversion.rs` の `start_preview_session`）
    - そのとき、終わっていて保管庫を持つ下見を数え、`MAX_ENDED_PREVIEWS_HELD`（1）を超える分を古い順（登録の順）に捨てる。段階は区別しない
    - 終わっていて保管庫を持たない下見は、全部捨てる
  - TS の規則:
    - 変換が始まったとき（`runOpen` の `onConverting` が送る `conversionStarted`）に、`converting` でない下見（`stopped`・`converted`・`switching`）を、古い順に新しい 1 つ（`MAX_ENDED_PREVIEWS_KEPT`）まで残して、残りを消して `discard` する。`switching` の下見を消しても、COPC のレイヤーは残る
    - **いちばん新しく終わった変換が下見を出さなかったら、1 つも残さない**（`newestEndedConversionHadNoPreview`）。大きな入力でも、最初の下見が届く前に終わる（中止・失敗）と、デスクトップには TS の知らない保管庫が残る。そのとき Rust はそれを「新しい 1 つ」として残し、TS が見せている下見の方を捨てうる。100 万点以下の変換（保管庫が無い）とは TS から区別できないので、捨てる側に倒した
  - 食い違いの向き:
    - TS は、デスクトップより多くを捨てることがある。対象は、次の 2 つの下見
      - 100 万点以下の変換の後に残っていた下見
      - LAS/LAZ でない変換・複数の LAS の変換（`register` を呼ばない）の後に残っていた下見
    - 捨てると `discard` がデスクトップの保管庫も返す。デスクトップが捨てたのに TS が残す向き（読めないノードの要求が続き、点が欠けたままになる）は、起きない
  - テスト:
    - `src/app/preview-layer-sequences.test.ts` が、上の Rust の規則をまねた保管庫の一覧を持ち、1 手ごとに「一覧に出ている下見には、どれも保管庫がある」を確かめる
    - `src/app/preview-layer-audit-r2.test.ts` は監査役の赤のテスト
- 下見のレイヤーの ID は `preview-<変換の ID>`（`previewLayerIdFor`）。`update` を純粋に保つため、`nextLayerId` の通し番号を使わない。開いたファイルの `layer-N` と重ならない
- 一覧の欄は `ViewerLayer.provisional?: true`（本文の `provisional: true`）。`cloudId` は -1、`sourcePath` は無い（`toolSourceLayers` が元にしない）。消すときにファイルを閉じない（`useLayers` の `removeLayer`）
- プラグインへの `finish(finalLayerId)` の通知は作っていない。下見の ID を持つプラグインがまだ無いため（作るのは、プラグインが一覧を読む口を持つとき）

### 変換の終わりと「中止の後の完了」

- `runOpen`（`src/app/open-files.ts`）は、`prepareToOpen` の結果を Msg にして渡す（`ready` → `conversionFinished`、`failed`・例外 → `conversionFailed`、`cancelled` → `conversionCancelled`）
- COPC を開くかどうかは、`conversionFinished` を送る**前**に純粋な関数 `openAfterConversion(model)` で決める: 利用者が下見を消して中止した変換なら `drop`（開かず、「変換をキャンセルしました」と出す）、変換中の下見があれば `openKeepingCamera`、無ければ `open`（今までと同じ）。本文の「その ID の下見が一覧に無ければ COPC を足さない」をそのまま書くと、下見の届かない小さな入力（100 万点以下）でも COPC を足さなくなるため、「利用者が消して中止した」を `abandonedConversionId` で覚える形にした
- COPC を開いた後に `copcLayerAdded`、開けなかったら `conversionFailed`（下見は `stopped` で残る）
- 中止の後に同じ変換の下見がもう 1 回届いても、`abandonedConversionId` と同じ ID なら捨てる（消した下見が戻らない）

### 切り替え（本文の条件の細部）

- 条件は本文どおり、COPC のレイヤーの `drawnPoints ≥ 今の点予算 / 2`、または `loadingNodes == 0 && queuedNodes == 0`（`copcCoversPreview`）。COPC のレイヤーの統計が `null`（利用者が COPC のレイヤーを消した）でも下見を消す
- **統計は、描いたフレームの中で取る。** レンダラの `onStatsUpdate` の呼び出し（`renderOnce` の最後。その前に同じフレームの選択と `loader.setWanted` が済んでいる）の中で `samplePreviewSwitch` が `getLayerStats`・`getPointBudget` を読む。React の再描画の後に読むと、子のノードの読み込みが終わった直後で次のフレームがまだ子を要求していない間（読み込み中も待ちも 0）に当たり、粗いまま切り替えうる（推定）。フレームの中なら、待ちが 0 なのは「この視点で読むものが無い」ときだけになる
- 足した直後でまだフレームを描いていない COPC のレイヤーは、統計を取らない（統計はフレームの中でしか出ない）
- **前提と例外（PF-1c の監査 R1 F-3。直していない）**: 本文の「c ≥ B/2 なら下見より疎にならない」は、下見の点数が B/2 以下であることを前提にしている。PF-1c の cap は固定の 400 万点なので、**今の点予算 B が 800 万点（cap の 2 倍）より小さい**と、この前提が崩れる。そのとき COPC は B の範囲でしか描かないので、「読み込みが尽きた」が先に成り立ち、下見（B を超える点を持つ）より疎な COPC に切り替わりうる（推定。点予算はスマホや自動の調整で数十万〜数百万点になる）。下見も同じ点予算の中で選ばれるので、画面に出る点はどちらも B 以下だが、切り替えの瞬間に見え方が変わりうる（未確認）。PF-1e で cap を空きメモリと点予算から決めるとき、cap ≤ B/2 を保つか、条件を見直すかを確かめる

### カメラ

- `LayerInput.camera`（`NewLayerCamera`。既定は `fitNodes` で、今までの `addLayer` と同じ）を足した。選ぶのは純粋な関数 `newLayerFocusBounds`（`src/renderer/layer-focus.ts`）
- 最初の下見は `fitInputBounds`（ヘッダーの範囲。最初の下見のセルは入力の一部しか覆わないことがあるため）、COPC は下見があれば `keep`。以後の差し替え（`replaceLayerHierarchy`）はカメラを動かさない（PF-1a）
- 往復のテスト: `src/app/preview-layer-effects.test.ts` の "aims at the input bounds at the first preview, then keeps the camera through many replacements, the COPC and the switch"（GPU をモックした本物のレンダラで、24 回の差し替え・COPC を足す・切り替えの後に、フレームを進めてから目の位置と注視点が変わらないことを確かめる）。実 GPU での見た目は未確認

### 利用者が下見を消すとき

- 削除（ボタン・Delete キー・右クリックのメニュー）は `removeLayerOrPreview` が振り分ける。下見のレイヤーなら `previewRemovalRequested`、それ以外は今までどおり消す
- 変換中（`converting`）の下見なら、`confirmingRemovalOf` に入れて確認のダイアログ（`src/ui/layers/PreviewRemovalDialog.tsx`。題は「変換も中止します」、ボタンは「キャンセル」と「中止して削除」）を出す。確かめたら、変換の中止・レイヤーを消す・`discard` の順に効果を出す。変換が終わった後の下見（`converted`・`switching`・`stopped`）は、確認なしで消して `discard` する（止める変換が無いため）
- 確認を出している間に変換が終わったら、確かめても中止しない

### 画面の細部

- 今の変換の下見（`converting` の下見）が出たら、変換の進み具合のダイアログ（中央。下見を覆う）を閉じる。ステータスバーから開き直せる。判定は純粋な関数 `conversionDialogChange`（`src/app/preview-layer.ts`）で、変換中かどうかと、変換中の下見があるかの前後から「開く・閉じる・そのまま」を返す。止まって残った下見（`stopped`）や切り替えを待つ下見（`switching`）は数えないので、次の変換ではダイアログが開く（PF-1c の監査 R1 F-1）。最初の下見は約 0.25 秒で届くので、ダイアログは一瞬出て閉じる（ちらつき）。開くのを遅らせると、小さな入力で中止のボタンが出るのも遅れるので、ちらつきは許す（メインの決定）
- 失敗・中止で残った下見には、本文の「下見のみ・変換は失敗」の文は出していない。一覧の「下見」の印と、既存のエラーの表示（ADR-0011）で表す
- レイヤーを元にするツールのグレーアウトは `toolbar-state.ts` の `isPreviewSelected` と `PREVIEW_BLOCKS_TOOL_TITLE`（「変換が終わるまで使えません」）。本文の「土量」のツールは今のリボンに無い。合成は、選んだレイヤーのどれかが下見なら押せない

### 構成の負債（PF-1b の F-4）の計測と判断

- `crates/pcv-convert/examples/preview_read_lock_bench.rs` で `beer.laz` を測った（3 回ずつ、P コア固定）。数値とコマンドはタスクシート `PF-1c-desktop-preview-layer.md` の記録にある
- いちばん点の多いセル（143,601 点）の読み出しは、中央値 0.494〜0.892 ms、最大 0.552〜1.546 ms。全セルの読み出しの最大は 1.819〜15.284 ms（15 ms は 1 回だけ）。点を入れる呼び出しは、読み出しの間は錠を取れないので、1 回の待ちは長くても読み出し 1 回分（観測の最大 15 ms）。この 3 回では、点を入れる呼び出しが読み出しの最中に始まったことは無かったが、読み出しの回数が少ない（820〜924 回）ので、重ならないことの根拠にはしない
- 1 回 50 ms を大きく下回るので、**1 セルの点数の上限と、錠の外で写す直しは、今は入れない**（PF-1c の判断）。外れ値で 1 セルに点が集まる入力（範囲が広がる LAS）は測っていない（未確認）。cap が 400 万点なので、1 セルの最大も 400 万点（約 80 MB の写し）で、そのときの時間は推定で数十 ms になりうる。PF-1e で cap を空きメモリから決めるときに、もう一度測る

## 改訂（PF-1d、2026-12-10）: Web の単一 LAS/LAZ の下見・保管庫を pcv-core へ・保管庫は変換の wasm のヒープの中

PF-1d で、Web 版の単一 LAS/LAZ の変換でも下見を描くようにした（画面の側は PF-1c のまま）。本文の Web の節と違う所と、決めたことを書く（本文は書き換えない）。
下の ts のブロックとコードの形は `src/datasource/adr-0024-web-preview-shape.test.ts` が突き合わせる。

```ts
interface PreviewReadNodeRequest {
  type: "previewReadNode";
  id: number;
  conversionId: number;
  key: string;
}
interface PreviewDiscardRequest {
  type: "previewDiscard";
  id: number;
  conversionId: number;
}
interface ConvertPreviewResponse {
  type: "convert-preview";
  id: number;
  preview: ConversionPreviewDto;
}
interface PreviewNodeResponse {
  type: "preview-node";
  id: number;
  buffer: ArrayBuffer;
}
interface PreviewDiscardedResponse {
  type: "preview-discarded";
  id: number;
}
previewPointCap?: number;
previewPointCap: number | null;
```

### 保管庫を 1 つに（AC-1）

- 保管庫（`PreviewStore`。16×16 のセル・入れ子の間引き・cap・世代つきのキー・送った世代の写し）を `crates/pcv-convert/src/preview/store.rs` から `crates/pcv-core/src/conversion_preview.rs` に移した。`pcv-convert` の `preview::store` は出し直すだけ。ヘッダーから `PreviewSource` を作る `preview_source_of_las_header` と、点のレコードから下見の点を作る `PreviewPoint::of_record` も `pcv-core` に置いた
- 保管庫は `Instant::now` などを使わず、依存は `pcv-core` の中だけ。`cargo build -p pcv-core --target wasm32-unknown-unknown` が通る
- PF-1b の保管庫のテスト（`preview_store.rs`・`preview_store_sequences.rs`）は `crates/pcv-core/tests/` に移し、`use` の行だけを直した

### 変換のどこに足したか（AC-2・AC-5）

- `crates/pcv-wasm/src/intake.rs` の `ConversionIntake::push_records` が、spill へ点を渡した**後**に、同じバッチを保管庫へ渡す（`offer_to_preview`）。順番に読む道（`WasmConverter::feed`）も並べて読む道（`pushSerializedRecords`。展開用の Worker のバイト列を `deserialize_records` で戻す）も、この 1 つの関数を通る
- 点の通し番号は、0 始まりの「届いた順」。順番に読む道はファイルの順と同じ（デスクトップと同じ）。並べて読む道は展開用の Worker からバッチが届いた順で、ファイルの順ではない。間引きは通し番号のハッシュで決まるので、どちらの順でも点は一様に残る（推定。並べて読む道の見え方は画面で確かめていない）
- 下見の口があっても COPC がバイト単位で同じことを、105 万点の LAS で 2 つの道ともテストした（`crates/pcv-wasm/tests/preview_conversion.rs`）
- 下見を求めるのは単一の LAS/LAZ（`convertStart`）だけ。複数ファイル（`convertMultiStart`）と PLY/PCD/E57（`pointFileConvertStart`）は求めない（PF-1 の範囲）

### 保管庫の置き場所: 変換の wasm のヒープの**中**（AC-3。本文の「wasm のヒープの外」と違う）

- 本文は「下見は wasm のヒープの外（Worker の外の JS ヒープ）に置く」だった。PF-1d では、保管庫を変換と同じ Worker の wasm のヒープの中に置いた（`WasmConverter.startPreview` が作り、`Rc<RefCell<PreviewStore>>` を変換と `WasmPreview` が共有する）
- 外に置かなかった理由:
  1. AC-1 の「TS に間引きの決まりを写さない」と両立しない。JS のヒープに置くには、間引き・世代・送った世代の写しの決まりを TS に写すことになる
  2. wasm の決まりのまま外に置くには、同じ Worker の中に pcv-wasm の 2 つ目のインスタンス（別の線形メモリ）を作る必要がある。wasm-bindgen の糊（`pcv_wasm.js`）はモジュールごとに 1 つのインスタンスを持つ作りなので、糊を 2 つ読み込む仕組みが要る（推定。試していない）。下見のためだけの仕組みとしては大きすぎる
  3. 送ったノードのバイト列をメインスレッドへ全部写して持つ形は、保管庫（wasm）と写し（JS）で同じ点を 2 度持つ
- 変換のメモリへの影響の見積もり:
  - 保管庫が抱えるバイトは、cap × 63 B（20 B のレコード＋1 B の段を、`Vec` の伸び・送った世代の写しで最大 3 倍）＋ 256 × `HEADER_BYTES` 以下（`preview_conversion.rs` の `the_preview_holds_a_bounded_number_of_bytes_however_many_points_come_in`。PF-1b の `retained_bytes` の形）
  - cap 400 万点で最大約 252 MB、モバイル（cap 約 84 万点）で最大約 53 MB。間引きの直後の一瞬を除くと、ほぼ cap × 21 B × (1〜2)、つまり 84〜168 MB（推定）
  - wasm の線形メモリは縮まないので、一度伸びた分は Worker が終わるまで残る。保管庫を捨てた後の空きは、次の変換が使い回す（増え続けはしない）
  - 変換の中のメモリ（wasm32 の 4 GiB の上限の内）に対しては、下見の分だけ上限に近づく。実測の値は下の「測ったこと」
- **前提が崩れる範囲**: 変換が wasm32 の 4 GiB 近くまで使う入力では、下見の分（最大約 252 MB）が先に上限に届かせうる。そのときは「メモリ不足の可能性があります」の失敗になる（推定。そこまで大きな入力は、先に OPFS の quota（実測 10 GiB）で断られる見込み）

### 下見の点数の上限（cap）

- 本文の Web の値 `min(400 万点, pointBudgetMax の 1/2)` のまま。`src/app/preview-layer.ts:50` の `previewPointCapFor` が、開くときのレンダラの `getAutoPointBudgetMax()` から求め、`PrepareOptions.previewPointCap` で渡す。読むのは `WebSource` だけ（デスクトップの cap は Rust の固定値 `DESKTOP_PREVIEW_POINT_CAP` のまま）
- **前提が崩れる範囲**（PF-1c の監査 R1 F-3 と同じ）: cap ≤ `pointBudgetMax` / 2 は開くときに保つが、切り替えの条件が比べるのは**今の**点予算 B（自動で下がる）。B が 2 × cap より小さくなると（デスクトップのブラウザで B < 800 万点、モバイルでは B が `pointBudgetMax` より少しでも下がると）、「読み込みが尽きた」が先に成り立ち、下見より疎な COPC に切り替わりうる（推定）。PF-1e で cap を決め直すときに一緒に見る

### 送る時機（AC-4）

- Worker の中で送る（`src/datasource/worker-preview.ts` の `createPreviewPublisher`）。読み込みのバッチ（64Ki 点）ごとに `afterBatch` を呼び、最初の変化はすぐ、そのあとは 500 ms（`PREVIEW_PUBLISH_INTERVAL_MS`）より短い間隔では保管庫に問い合わせもしない。間の変化は次の 1 回にまとまる
- 読み終えたら（`worker/convert-las.ts` の `preview.flush()`）、間隔を待たずに残りを送ってから後処理（`finish`）に入る。デスクトップは後処理の間も送るスレッドが動くが、Web は Worker が 1 本で、後処理の前に全部の点を読み終えているので、送る中身は同じになる
- 失敗したら、残りを送ってから `convert-failed` を送る（`flushAfterFailure`。送れなければ Console に出す）。中止なら送らない（デスクトップの `next_publisher_step` と同じ）
- 最後の下見は `convert-done`・`convert-failed` より先に届く（同じ Worker からの `postMessage` は順番が保たれる）

### ノードの読み出しと、後処理の間の制約

- `ConversionPreview.readNode` は Worker への `previewReadNode`、`discard` は `previewDiscard`。最後に送った世代でないキーは `readNode-stale` を返し、TS は `StaleNodeRequestError` にする（デスクトップの 409 と同じ扱い）
- **後処理（`converter.finish()`、LOD と圧縮）の間は、Worker が同期の処理でふさがるので、読み出しの要求は後処理が終わるまで待たされる。** その間、すでに読み込んだ下見のノードは描かれたままだが、カメラを動かして新しく要るノードや、最後に送った世代のノードは、後処理が終わるまで出ない（デスクトップとの違い）。直すには、後処理を小分けにして間で読み出しに答えるか、下見を別の Worker に置くことになる。PF-1d では直さない
- 渋谷の 1 枚（575 万点）では、ファイルを渡してから約 4 秒の画面で進み具合が後処理（割合の無い「変換中…」）に変わっており、`convert-done` は 18.0〜19.1 秒だった（画面の撮影の 2 回から。読み込みと後処理の境の時刻は測っていない。推定）。下見は読み込みの間に届いて描かれた（撮った画面で確かめた）

### 保管庫を捨てる時期（デスクトップとそろえた）

- Worker の `createWorkerPreviews`（`src/datasource/worker-preview.ts:71`）が、変換の ID ごとの保管庫を持つ。規則は `src-tauri/src/conversion_preview.rs:93` の `PreviewState::register` を読んで写した:
  - 単一の LAS/LAZ の変換を始めるとき（ヘッダーを読んだ後。`startConversionPreview`）に登録する。cap が無い・100 万点以下で保管庫を作らない変換も、保管庫の無いものとして登録する
  - そのとき、終わっていて保管庫を持つものを数え、`MAX_ENDED_PREVIEWS_HELD`（1。デスクトップの `src-tauri/src/conversion_preview.rs:13` と同じ値）を超える分を古い順に `free` する。終わっていて保管庫を持たないものは全部外す
  - 変換が終わる・失敗する・中止するときは、終わった印を付けるだけで捨てない（`previews.markEnded`）
  - TS が `discard` を呼んだら `free` する
- デスクトップと違う所: 登録がヘッダーを読んだ後になる。ヘッダーが読めずに失敗した変換は登録されないが、デスクトップでも「終わっていて保管庫を持たないもの」は次の登録で外れるので、残る保管庫は同じ
- TS の側（`src/app/preview-layer.ts:46` の `MAX_ENDED_PREVIEWS_KEPT` = 1）と食い違わないことは、PF-1c の並びのテスト（`src/app/preview-layer-sequences.test.ts`）を、デスクトップの写しと Worker の本物の `createWorkerPreviews` の両方で回して確かめる
- `WebSource` は Worker を止めない（ページを閉じるまで同じ Worker）ので、保管庫は `discard` か次の変換の登録まで残る

### 構成の負債（このタスクでは直さない）

- `crates/pcv-wasm` はワークスペースの外（ルートの `Cargo.toml` の `exclude`）で、CI（`.github/workflows/ci.yml` の `cargo test --workspace`）は `pcv-wasm` のテストを走らせない。AC-2 の「口あり・口なしで COPC が同じ」のテストは、手元で `cargo test --manifest-path crates/pcv-wasm/Cargo.toml` を走らせたときだけ効く。CI に足すのを勧める（`ci.yml` はこのタスクの範囲の外）

### 測ったこと（AC-7）

（測ったコマンドと出力は、タスクシート `PF-1d-web-preview.md` の記録にある）

- 最初の下見が届くまで（`beer.laz`、6,685 万点。ビルドした Web 版、ヘッドレスの Chromium、実 GPU のアダプター、P コア固定、3 回）: ファイルを渡してから最初の `convert-preview` がメインスレッドに届くまで 0.608〜0.640 秒、一覧に「下見」の印が出るまで 0.827〜0.835 秒。目安の 2 秒以内
- 下見の処理の積算（ネイティブで、Web の順番に読む道と同じ 64Ki 点のバッチ。`web_preview_cost_bench`、P コア固定、3 回）: 保管庫へ点を渡す時間 0.235〜0.237 秒、送る階層を作る時間 0.002 秒、保管庫の最大 60.5 MiB（下見の点は 208 万点）。同じ回の spill への書き込みは 1.839〜1.859 秒。wasm の中ではネイティブより遅い見込み（推定。wasm の中では測っていない）
- 変換時間（下見あり・なし、同じ条件で交互に 3 回ずつ）: なし 38.336〜40.846 秒、あり 38.655〜42.205 秒。`compare-runs.mjs` の判定は **undecidable**（中央値の差 +0.3%、回の幅がなし 6.5%・あり 9.1% で閾値 5% より大きい）。「+5% 以内」は**未確認**
- Worker の線形メモリ（wasm のヒープ）が下見でどれだけ伸びたかは測っていない（ブラウザの外から読めないため。未確認）。上の 60.5 MiB はネイティブの保管庫のバイトで、wasm32 でも同じ `Vec` の容量になる見込み（推定）
- 同じ表の `src/renderer/point-cloud-renderer.ts` の4行の行番号を、RF-12 の分割に合わせて直した（2026-12-17。`addLayer` 266 → 167、`readLayerNode` 429 → 274、`handleNodeLoaded` 621 → 457、`updateStats` 736 → 564）。前提の文は変えていない
