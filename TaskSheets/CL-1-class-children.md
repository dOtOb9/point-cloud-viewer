# CL-1: 分類された点群を、レイヤー欄で分類ごとに表示・非表示にする

- 日付: 2027-01-01
- 依頼: 所有者（「点群レイヤーは分類されていたら子レイヤーに分割することで、分類ごとにみれるようにしたい」）

## 目的

点群に分類（地表、建物、植生など）が付いていたら、レイヤーの行の下に分類ごとの子の行を出す。子の行のチェックで、その分類の点だけを隠したり、見せたりできるようにする。

## 決めたこと

- **点は複製しない。** 子の行は表示の設定で、ファイルもレイヤーも増やさない。分類ごとの点群を作ると、数億点の点群で同じ大きさの書き出しが要る。表示の設定なので、ADR-0018 の「新しいレイヤーを作る」形の対象外である
- 隠す分類はレイヤーごとに 256 種類分のビットで持つ。`src/renderer/shaders/points.wgsl` の `ColorSettings` に足し、頂点シェーダで隠す。読み込み済みのノードを作り直さないので、切り替えはすぐに効く
- 子の行に出すのは、**読み込んだノードで見つかった分類**だけにする。COPC のヘッダーには分類の一覧がなく、全点を読んで調べると数億点では時間がかかる。拡大して新しい分類が見つかったら、行を足す
- 見つかった分類が1種類以下のときと、0（分類なし）と 1（未分類）だけのときは、子の行を出さない。0 と 1 だけの点群は、まだ分類されていないとみなす
- 子の行は折りたためる。最初は閉じておき、親の行に開くボタンを出す。分類が多いとレイヤー欄が埋まるためである
- 子の行に分類の色、番号、日本語の名前を出す。色は `src/renderer/colormap.ts` の分類の色を使う。点の数を出すと、読み込んだ分だけの数が全体の数と誤解されるので、出さない
- 親のチェックは今までどおりレイヤー全体を隠す。分類を1つ以上隠しているときは、親の行にそのことが分かる印を出す
- 計測と断面の点を選ぶときは、隠した分類の点を選ばない。画面に見えない点が選ばれないようにする
- **カット、間引き、書き出しなどのツールは隠した分類の点も対象にする。** 分類で絞った点群を作る機能は ADR-0018 の表の「分類で絞る」として別に作る。隠した分類があるときにツールを始めたら、隠した点も含まれることを知らせる

## 範囲

- 触ってよい: `src/renderer/`、`src/state/layers.ts`、`src/app/layer-operations.ts`、`src/ui/layers/`、ノードを解釈する処理、テスト、E2E、設計書の該当する文
- 触らない: Rust、`src/plugins/`、DTM のファイル（別のタスクが進んでいる）
- 見つかった分類の一覧は、ノードの数が増えても大きさが増えない形（256 ビット）で持つ

## 受け入れ基準

- **AC-1** 分類が2種類以上ある点群を開くと、親の行を開いたときに分類ごとの子の行が出る。0 と 1 だけの点群では出ない
- **AC-2** 子の行のチェックを外すと、その分類の点が画面から消え、戻すと現れる。どの着色でも、点の形が丸でも四角でも、EDL の有無でも同じ
- **AC-3** 隠した分類の点は計測で選ばれない
- **AC-4** 2つのレイヤーを開いて片方の分類を隠しても、もう片方は変わらない
- **AC-5** GPU のデバイスを失って回復した後も、隠した分類が隠れたままになる
- **AC-6** 分類を切り替えても、ノードの読み直しと頂点バッファの作り直しが起きない
- **AC-7** 子の行をキーボードと読み上げで操作できる。タッチでの行の高さは 44px 以上にする
- **AC-8** 子の行を開いた状態と閉じた状態のスクリーンショットを、幅 375px と 1280px、明るいテーマと暗いテーマで撮って見る

## 所有者の確認手順

1. `autzen-classified.copc.laz` を開き、レイヤーの行を開く。分類の一覧が出ることを見る
2. 地表以外のチェックを外し、地表だけが残ることを見る
3. その状態で距離を測り、隠した建物の点が選ばれないことを見る

## 記録

### 実装の記録 R1（2027-01-01）

#### 何をしたか

| 受け入れ基準 | 実装 | 確かめ方 |
|---|---|---|
| AC-1 | `src/renderer/class-set.ts` の `listableClasses`、`src/ui/layers/LayerClassList.tsx` | `class-set.test.ts`、`LayerList.test.tsx` の「LayerList の分類」、`e2e/web-classes.spec.ts` |
| AC-2 | `points.wgsl` の `isOfHiddenClass` | `e2e/web-classes.spec.ts` と、下の実 GPU の画素数 |
| AC-3 | 同じ頂点シェーダ。計測の描き直し（`renderDepthWindow`）も通る | `e2e/web-classes.spec.ts`（隠した側をクリックすると「点がありません」） |
| AC-4 | 隠す分類は `RendererLayer` と `ViewerLayer` がレイヤーごとに持つ | `point-cloud-renderer-layers.test.ts` の "hides a class in one layer …"、`layer-operations.test.ts` |
| AC-5 | 着色の uniform を毎フレーム `RendererLayer` から書く | 同じファイルの "writes the hidden classes into the new buffer …" と、下の実 GPU の確認 |
| AC-6 | uniform を書き換えるだけ | 同じファイルの "hides a class in one layer without reading or building any node again, …" |
| AC-7 | 子の行は `label` とチェックボックス、開くボタンは `aria-expanded` を持つ。高さは `min-h-11` | `LayerList.test.tsx`。実ブラウザで測った子の行の高さは 44px |
| AC-8 | | 下の「見た画面」 |

隠した分類があるときの知らせは、`point-cloud-tools.ts` の `tellThatHiddenClassesAreIncluded` に置いた。カット、断面、間引き、フィルタ、合成、DTM は `runTool` から呼び、書き出しは保存先を選んだ後、ラスタ化はウィンドウを開くときに呼ぶ。知らせはツールの警告と同じエラーログに出るので、消えるのは利用者がログを閉じたときである。

#### その方法を選んだ理由

- 分類の集合は `bigint` にした。ノードがいくつ増えても 256 ビットで、値の比較だけで「増えたか」が分かるので、React の状態を変えるのは増えたときだけになる。`Uint32Array` にすると、比較と複製を自分で書くことになる
- 子の行は親の `li` の中でなく、隣の `li` に置いた。`layer-row` の中に入れると、行の文字で絞る E2E に子の文字が混ざり、子のクリックが親の選択にも届く
- 知らせのために、シートの「触ってよい」にない `src/app/point-cloud-tools.ts`、`export-point-cloud.ts`、`raster-window.ts` と、renderer の通知をつなぐ `src/state/useCopcViewer.ts`、`useRendererLifecycle.ts` を変えた。ツールが始まる所がここにしかない
- テスト用の LAS に分類を指定できるように、`scripts/make-test-las.ts` に `classificationOf` を足した

#### 実 GPU で確かめたこと

`data/autzen-classified.copc.laz` を開発サーバーで開いた。`adapter.info` は vendor `nvidia`、architecture `lovelace`、`isFallbackAdapter: false` で、SwiftShader ではない。

- 着色4種類、点の形2種類、EDL の有無の16通りで、点のある画素を数えた。どれも全部隠すと 0、戻すと隠す前と同じ数になった
- 地表以外を隠した状態でデバイスを `destroy()` し、`handleDeviceLost` を `reason: "unknown"` で呼んで回復させた。回復の前後のスクリーンショットは同じ絵で、隠したビットも残った。回復の途中で WebGPU のエラーがログに252件出て、回復した後は増えなかった。変更前のコードで同じ件数が出るかは確かめていない

#### 実行した検査

- `npm run check:all`: すべて OK
- E2E（`PCV_E2E_PORT=4414`）: 全体を流して 29 件成功、1件失敗。失敗は `web-point-file-conversion.spec.ts` の E57 が 60 秒で時間切れになったもので、そのファイルだけを流し直すと成功した。時間切れの原因は調べていない
- 頂点シェーダから `isOfHiddenClass` の呼び出しを外すと、`web-classes.spec.ts` が失敗することを確かめた
- `node scripts/wiring-mutations.mjs 68c34d6 …`（範囲は `src/renderer`、`src/app`、`src/state`、`src/ui`）: 73 個の変異のうち 15 個が残った。内訳は次の表のとおり。`scripts/make-test-las.ts` と `src/app/fake-layers.ts` はテスト用なので渡していない

| 残った変異 | 扱い |
|---|---|
| `gpu-resources.ts` の `writeColorSettings` の行（2個） | 単体テストは `GpuResources` を差し替える。隠すビットを 0 に変えると `web-classes.spec.ts` が失敗することを確かめた |
| `useRendererLifecycle.ts` の `onLayerClassesReported` の行、`useCopcViewer.ts` の `onLayerClasses`（2個） | React のフックの配線で、vitest は通らない。前者の行を消すと `web-classes.spec.ts` が失敗することを確かめた。後者の変異は流していない |
| `useRendererLifecycle.ts` の型の宣言と、effect の依存配列（2個） | 型の行は動きを持たない。依存配列の `onLayerClasses` は値が変わらないので、消しても動きは同じ |
| `LayerClassList.tsx` の `checked`（1個） | テストを足した（「隠していない分類のチェックが残る」の行） |
| `LayerList.tsx` の右クリックと長押しの行（8個） | 子の行を足すときに字下げが変わって、増えた行として数えられた。処理は変えていない。変更前からテストがない |

#### 残っていること

- 変換中の下見のレイヤーで隠した分類は、変換後の COPC のレイヤーに引き継がない
- 隠した点も点の予算と「表示点数」に数える
- 幅 375px では、パネルを開くボタン（◀）が子の行のチェックボックスに重なることがある。スクロールすれば避けられる。ボタンの位置は変えていない
- `CLAUDE.md` の `data-testid` の表は変えていない
- `ViewerLayer` に `foundClasses`、`hiddenClasses`、`classListOpen` の3欄が増えた。ADR-0026 の「欄ごとに保存するかを決めた」表にはまだない。改訂を足すと、`check-task-sheet.mjs` がメインの部分の変更とみなして落ちる。`npm run check:docs` も、ADR-0026 の古い参照（`src-tauri/src/tools.rs:46` の `tool_output_path`）で落ちるので、ADR は変えていない。案の一つは、`foundClasses` は保存せず、`hiddenClasses` と `classListOpen` は案件の保存を実装するときに決める、である

#### 見た画面

幅 375px と 1280px、明るいテーマと暗いテーマの4通りで、子の行を閉じた状態、開いた状態、地表だけにした状態を撮って見た。画像は作業用の一時フォルダにあり、リポジトリには入れていない。

- どの組み合わせでも、色、番号、名前が読めた。行に「一部非表示」が出ると、長いファイル名は末尾が省かれる
- 幅 375px ではパネルが画面の大部分を覆うので、切り替えた結果を見るにはパネルを閉じる

#### 所有者が確かめる手順

シートの「所有者の確認手順」のとおり。実機のタブレットとスマートフォン、読み上げソフトでの操作は確かめていない。
