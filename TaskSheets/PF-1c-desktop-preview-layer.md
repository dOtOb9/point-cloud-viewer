# PF-1c: デスクトップで、変換中の下見を仮のレイヤーとして描き、変換が終わったら COPC に切り替える

- 元: `TaskSheets/ADR-0024-progressive-open.md`（承認 2026-12-03）の「全体の流れ」「ADR-0022/0023 との整合」、`PLAN-2026-11.md` の 9
- PF-1 の分け方:
  - PF-1a（レンダラの口）: 完了
  - PF-1b（下見を `DataSource` の `onPreview` まで）: 完了
  - **PF-1c（このシート）**
  - PF-1d（Web）
  - PF-1e（メモリの監視と手放す順）
- 方針:
  - デスクトップの単一 LAS/LAZ だけ。Web は `onPreview` を呼ばないので、Web の画面は変わらない。
  - コードにコメントを書かない。push しない。

## いまの形（メインが読んで確かめたこと、2026-12-06 の main `ec09e63`）

- `src/app/open-files.ts` の `runOpen`（60 行）:
  - `source.prepareToOpen(items, { tempDir, isMobile, onConverting, onProgress })` を await し、終わってから `addOpenedLayer`（128 行）で COPC のレイヤーを足す。
  - `onPreview` は渡していない。
- `DataSource.ts` の `ConversionPreview`（44 行）:
  - 中身: `conversionId`・`totalPoints`・`hasColor`・`boundsMin/Max`・`nodes: PreviewNodeInfo[]`（`positionKey` つき）・`replacements`・`readNode`・`discard`。
  - 最初の1回はすぐ届き、そのあとは 500 ms 以上空けて届く。最後の1回は `conversion-done` より先に届く。
- レンダラの口（PF-1a）:
  - `addLayer`・`replaceLayerHierarchy(layerId, hierarchy, replacements)`・`getLayerStats(layerId)`（描画点数・ノード数・読み込み中・待ち）・`getPointBudget()`。
- レイヤーの一覧は `src/state/layers.ts` の `ViewerLayer`（30 行）。仮のレイヤーを表す欄は無い。
- 構成の負債（PF-1b の監査の F-4）:
  - `pcv://preview` の読み出しは、保管庫の錠を握ったままセル1つ分を写す。
  - 16×16 の格子では、1セルの点数に上限が無い。

## 範囲

触ってよい:
- `src/app/`（開く流れ、下見の状態の遷移。新しいモジュールとテスト）
- `src/state/`（配線と一覧の欄）
- `src/ui/`（レイヤーの一覧の「下見」の印、ツールのボタンのグレーアウト、下見を消す前の確認）
- `src/renderer/`（要るなら、口の小さな足し。行数の上限を守る）
- `crates/pcv-convert/examples/`（計測）
- ADR-0024 の末尾の改訂の節
- このシートの記録

触らない:
- `src-tauri/src/conversion*.rs` の振る舞い（PF-1b で作った道を使うだけ）
- Web の道（`web.ts`・`copc.worker.ts`）
- `vendor/`

## 受け入れ基準

- **AC-1（状態の遷移を純粋な関数で）** 下見の状態の遷移を、`src/app/` の純粋な関数（ADR-0022 の update の形）に書き、vitest で固定する。
  - Model: 変換の ID・段階・仮のレイヤーの ID など。
  - Msg: 下見が届いた・変換が終わった・失敗した・中止した・利用者が下見を消した・COPC が十分に描けた、など。
  - 遷移の決まり（ADR-0024）:
    - 最初の下見で、仮のレイヤーを足す。
    - 以後の下見では、`replaceLayerHierarchy` で階層を差し替える。レイヤー ID は変えない。
    - 変換が終わったら COPC のレイヤーを足すが、下見はまだ消さない。
    - 中止の後に届いた完了は捨てる。
    - 失敗したら下見は残し、エラーを出す。
- **AC-2（切り替え）** 下見を消して `discard` を呼ぶのは、次のどちらか早い方が成り立ったとき。判定は `getLayerStats` で行い、純粋な関数にしてテストする。
  - COPC のレイヤーの描画点数が、今の点予算の 1/2 以上になった。
  - COPC のレイヤーの読み込みが尽きた（読み込み中も待ちも 0）。
- **AC-3（カメラ）**
  - 最初の下見が届いたら、入力の範囲（`boundsMin/Max`）に合わせてカメラを向ける。
  - そのあとの差し替えと、COPC への切り替えでは、カメラを動かさない。
  - 往復のあとも成り立つことをテストする（差し替えを何度もしても、カメラが動かない）。
- **AC-4（仮のレイヤーの扱い）** 一覧の欄に、仮のレイヤーであることを足す。
  - 一覧には「下見」の印を出す。
  - レイヤーを元にするツールは、下見を選んでいる間はグレーアウトし、「変換が終わるまで使えません」と出す。対象は計測・選択・断面・ラスタ・間引き・フィルタ・DTM・結合。
  - 表示の設定（着色・点の大きさ・EDL）は、下見にも効く。
- **AC-5（下見を消す）** 変換の途中に利用者が下見のレイヤーを消そうとしたら、次のとおりにする。
  - 「変換も中止します」と確認を出す（ダイアログの形は HANDOFF 5 章に従う）。
  - 確認したら、変換を中止し、下見を `discard` する。
  - 取り消したら、何もしない。
  - テストで固定する。
- **AC-6（小さな入力）** 100 万点以下の入力（下見が届かない）では、今と同じ流れで COPC だけが出ることを、テストで固定する。
- **AC-7（計測。F-4 の負債）** `beer.laz` で、次を `crates/pcv-convert` の example で測り、記録に書く。
  - いちばん点の多いセルを `pcv://preview` と同じ読み出しで読む時間。
  - その間、変換の読み込みが止まる時間。
  - 値が大きい（目安: 1 回 50 ms を超える）ときは、止まって報告する（1セルの上限を入れる判断が要るため）。
  - P コアに固定する。
- **AC-8（画面）** Web の画面が変わらないことを確かめる。E2E と `scripts/ui-shots.mjs` で、作業の前後を 375px・1280px で撮る。
  - 一覧の「下見」の印と、ツールのグレーアウトの見た目は、jsdom のテストで DOM を確かめる。
  - デスクトップでの見た目は未確認とし、所有者の確認手順を記録に書く（下の「所有者の確認手順」）。
- **AC-9**
  - `npm run check:all` が全部 OK。
  - 配線を足したので、`node scripts/wiring-mutations.mjs` を `run_in_background` で走らせ、最後の行を作業報告に貼る（`check:all` と同時に走らせない）。
  - `node scripts/check-task-sheet.mjs <base>` と `node scripts/check-adr.mjs --base origin/main` を走らせる。

## 所有者の確認手順（作業役が記録に書き足してよい）

1. `npm run tauri dev` で `beer.laz` を開く。1 秒ほどで粗い点が出て、だんだん細かくなる。点滅しない。
2. 一覧に「下見」の印が出る。計測などのボタンがグレーアウトする。
3. 変換が終わると、見た目が途切れずに COPC に変わる。印が消え、ボタンが使えるようになる。
4. 変換の途中で下見のレイヤーを消そうとすると、確認が出る。消すと変換が止まる。
5. 下見を描いている間と、ない時の fps を、ステータスバーで比べる。
6. 渋谷の 1 枚（620 万点）でも、同じことを確かめる。

## 記録

（作業役が足す）

### 実装の記録 R1（作業役、2026-12-06）

#### したこと（受け入れ基準ごと）

- **AC-1（状態の遷移を純粋な関数で）**: `src/app/preview-layer.ts` の `updatePreview(model, msg, effects)`。ADR-0022 の update の形で、効果は `PreviewEffects` で受け取る（`src/plugins/view/model.ts` の `updateView` と同じ形）。
  - Model: `runs`（下見の一覧。変換の ID・レイヤー ID・段階・COPC のレイヤー ID・最後の下見）、`abandonedConversionId`（利用者が下見を消して中止した変換）、`confirmingRemovalOf`（確認を出している下見）
  - Msg: `previewArrived`・`conversionFinished`・`conversionFailed`・`conversionCancelled`・`copcLayerAdded`・`copcStatsSampled`・`previewRemovalRequested`・`previewRemovalConfirmed`・`previewRemovalDismissed`・`effectFailed`
  - 遷移: 最初の下見でレイヤーを足す（`preview-<変換の ID>`）／以後は `replaceLayerHierarchy` で差し替え、ID は変えない／終わったら COPC を足すが下見は残す（`converted` → `switching`）／中止の後の完了は捨てる（`openAfterConversion` が `drop`）／失敗・中止・COPC を開けないときは下見を残し（`stopped`）、エラーは今までどおり出す
  - テスト: `src/app/preview-layer.test.ts`（33 件）、`src/app/preview-layer-sequences.test.ts`（種から決まる 1000 通り × 60 手で、1 手ごとに「一覧に出ている下見 = runs」「discard は 1 回だけ、消した後だけ」「中止は変換中だけ」を確かめる。AGENTS.md の「状態をまたぐ約束」の決まり）
- **AC-2（切り替え）**: 判定は純粋な関数 `copcCoversPreview(stats, pointBudget)`（`drawnPoints ≥ pointBudget / 2`、または `loadingNodes == 0 && queuedNodes == 0`）。`copcStatsSampled` で `update` が使う。統計は `samplePreviewSwitch` が `getLayerStats`・`getPointBudget` から読む。
  - 読む時機は、レンダラの `onStatsUpdate` の呼び出しの中（`renderOnce` の最後で、同じフレームの選択と `loader.setWanted` の後）。React の再描画の後に読むと、読み込みが終わった直後で次のフレームがまだ子を要求していない瞬間に「読み込み中も待ちも 0」と読みうるため（推定）
  - COPC のレイヤーの統計が `null`（利用者が COPC を消した）でも下見を消す
  - テスト: `preview-layer.test.ts` の "copcCoversPreview (PF-1c AC-2)" の表と "updatePreview: switching to the COPC (PF-1c AC-2)"。本物のレンダラ（GPU はモック）では、読み込み中は切り替えず、根が載って待ちが 0 になったら切り替えることを `src/app/preview-layer-effects.test.ts` の AC-3 のテストの中で確かめた
- **AC-3（カメラ）**: `LayerInput.camera`（`fitNodes`・`fitInputBounds`・`keep`。既定は `fitNodes` で今までと同じ）を足した。最初の下見は `fitInputBounds`、下見があるときの COPC は `keep`。
  - 往復のテスト: `src/app/preview-layer-effects.test.ts` の "aims at the input bounds at the first preview, then keeps the camera through many replacements, the COPC and the switch"。`openFiles` を本物のレンダラ（GPU はモック）で回し、最初の下見で注視点が入力の範囲の中心（下見のセルの中心ではない）になること、24 回の差し替え・COPC を足す・切り替えの後も、フレームを進めてから目の位置と注視点が変わらないことを見る（AGENTS.md の「変わらないはフレームを進めてから比べる」）。レンダラ単体は `src/renderer/point-cloud-renderer-layers.test.ts` の "PointCloudRenderer.addLayer camera"、選ぶ関数は `src/renderer/layer-focus.test.ts` の `newLayerFocusBounds`
  - `point-cloud-renderer.ts` は、`LayerInput` を `src/renderer/layer-input.ts` に出して 840 → 835 行（`src/code-limits.test.ts` の BASELINE も 835 に下げた）
- **AC-4（仮のレイヤーの扱い）**: `ViewerLayer.provisional?: true`（`isProvisionalLayer`）。一覧に「下見」の印（`LayerList`）、レイヤー情報に「変換中の下見（点の一部）です。変換が終わると置き換わります」。
  - 計測（距離・高さ・面積）・カット（選択）・断面・ラスタ化・間引き・フィルタ・DTM・合成は、下見を選んでいる間は押せず、`title` が「変換が終わるまで使えません」（`toolbar-state.ts` の `isPreviewSelected`・`PREVIEW_BLOCKS_TOOL_TITLE`）。合成は、選んだレイヤーのどれかが下見なら押せない。すでに動いている計測・カット・断面は、止められるように押せるまま
  - 着色・見た目（点の大きさ・形）は下見にも効く（ボタンは押せる。レンダラの `setLayerColorMode` などはレイヤー ID で効く）。EDL は全体の設定で、レイヤーを問わない
  - 下見には `sourcePath` が無く `cloudId` は -1 なので、`toolSourceLayers` は元にせず、消すときにファイルを閉じない（`useLayers` の `removeLayer`）
  - テスト（jsdom で DOM を確かめた。画面での見た目は未確認）: `src/ui/layers/preview-layer-ui.test.tsx`
- **AC-5（下見を消す）**: 削除（ボタン・Delete キー・右クリックのメニュー。どれも `viewer.removeLayer`）は `removeLayerOrPreview` が振り分ける。変換中の下見なら `PreviewRemovalDialog`（題「変換も中止します」、本文「この下見は変換の途中です。下見を削除すると、変換も中止します。」、ボタン「キャンセル」「中止して削除」。`Dialog` の形なので、題と下のボタンは中央、✕ なし、外をクリックで閉じる）。確かめたら中止・レイヤーを消す・`discard`。取り消したら何もしない。変換が終わった後の下見は確認なしで消して `discard` する
  - テスト: `preview-layer.test.ts` の "updatePreview: removing the preview (PF-1c AC-5)"、`preview-layer-effects.test.ts` の "removing the preview through the open flow (PF-1c AC-5)"（中止の後に `ready` が返っても COPC を開かない、を含む）、`preview-layer-ui.test.tsx` の "PreviewRemovalDialog (PF-1c AC-5, AC-8)"（jsdom）
- **AC-6（小さな入力）**: 下見が届かなければ `openAfterConversion` は `open` で、COPC は `fitNodes` で今までどおり足し、仮のレイヤーは出ない。テスト: `src/app/open-files.test.ts` の "opens a converted file without a preview as before: …"、`preview-layer-effects.test.ts` の "fits the COPC as before when no preview came (PF-1c AC-6)"、`preview-layer.test.ts` の "opens as before when no preview came, …"
- **AC-7（計測）**: 下の「AC-7 の計測」。1 回の読み出しは最大 15.3 ms で、50 ms を超えなかったので止まらずに進めた
- **AC-8（画面）**: 下の「画面」
- **AC-9**: 下の「実行したコマンド」

#### 選んだ方法と、採らなかった案

- **Model を変換 1 つ分ではなく下見の一覧にした**（ADR-0024 の本文の案は 1 つ分）。失敗で残った下見や切り替えを待つ下見がある間に、次のファイルを開けるため。詳しくは ADR-0024 の「改訂（PF-1c）」
- **「中止の後の完了を捨てる」を `abandonedConversionId` で覚えた**。本文の「その ID の下見が一覧に無ければ COPC を足さない」のままだと、下見の届かない 100 万点以下の入力でも COPC を足さなくなる（AC-6 と食い違う）
- **プログラムは `src/state/usePreviewProgram.ts` でビューアごとに 1 つ作る**。`useCopcViewer` の中で `useState(() => createPreviewProgram({ getRenderer: () => rendererRef.current, … }))` と書くと、ESLint の `react-hooks/refs`（描画中に ref を読む関数を渡す）で落ちた。`usePluginHost` と同じく、受け取った入力から作る小さなフックに分けた。`eslint-disable` は使っていない
- **カメラを動かさない方法は `addLayer` の引数にした**。`addLayer` の後でカメラを戻す案は、アニメーションの途中を描くので採らなかった。別のメソッド（`addLayerKeepingCamera`）を足す案は、800 行の上限の中で行が増えるので採らなかった
- **最初の下見が出たら、変換の進み具合のダイアログを閉じる**（`AppShell`）。AC には無いが、中央のダイアログと背景のぼかしが下見を覆い、下見を出す意味が無くなるため。ステータスバーから開き直せる。下見が先に出て、そのあと状態が「変換中」になった場合も開き直さない
- **失敗・中止で残った下見に、本文の「下見のみ・変換は失敗」の文は出していない**。一覧の「下見」の印と、既存のエラーの表示で表す（AC は印だけを求めている）
- **下見のレイヤーの名前は開いたファイルの名前**（`previewArrived` に `name` を載せた）。「下見」は印で表す

#### 触ったファイル

- 新規: `src/app/preview-layer.ts`・`src/app/preview-layer-effects.ts`・`src/state/usePreviewProgram.ts`・`src/renderer/layer-input.ts`・`src/ui/layers/PreviewRemovalDialog.tsx`・`crates/pcv-convert/examples/preview_read_lock_bench.rs`
- 新規のテスト: `src/app/preview-layer.test.ts`・`src/app/preview-layer-sequences.test.ts`・`src/app/preview-layer-effects.test.ts`・`src/app/adr-0024-preview-layer-shape.test.ts`・`src/ui/layers/preview-layer-ui.test.tsx`
- 変更: `src/app/open-files.ts`・`src/state/layers.ts`・`src/state/useLayers.ts`・`src/state/useFileOpen.ts`・`src/state/useCopcViewer.ts`・`src/state/viewer-types.ts`・`src/renderer/point-cloud-renderer.ts`・`src/renderer/layer-focus.ts`・`src/ui/toolbar/toolbar-state.ts`・`src/ui/toolbar/buttons/`（計測・カット・断面・ラスタ化・間引き・フィルタ・DTM・合成）・`src/ui/layers/LayerList.tsx`・`src/ui/layers/LayerInfoSection.tsx`・`src/ui/dialogs/dialog-styles.ts`・`src/ui/shell/AppShell.tsx`・`src/code-limits.test.ts`・既存のテスト（`open-files.test.ts`・`layer-focus.test.ts`・`point-cloud-renderer-layers.test.ts`・`src/datasource/adr-0024-preview-shape.test.ts`）
- `src/datasource/adr-0024-preview-shape.test.ts` は、ADR の「`ConversionPreview` を含む最後の ts のブロック」を読んでいた。PF-1c のブロックも `ConversionPreview` を含むので、「`interface ConversionPreview` を含む最後のブロック」を読むように直した（中身の確かめは変えていない）
- 触っていない: `src-tauri/src/conversion*.rs`・`web.ts`・`copc.worker.ts`・`vendor/`

#### AC-7 の計測（PF-1b の F-4 の負債）

- 道具: `crates/pcv-convert/examples/preview_read_lock_bench.rs`。`beer.laz` を変換と同じ 1Mi 点ずつ読み、`PreviewFeed` と同じ規則（`sample_level`・64Ki 点ごと・バッチの終わり）で `PreviewChannel::add` に入れる。送るスレッド（`run_publisher`、500 ms）が送った階層ごとに、別のスレッドが**全部のセルを点の多い順に** `PreviewChannel::read_node`（`pcv://preview` の読み出しと同じ関数。錠を握ったまま写す）で読む。
  - 出すもの: いちばん点の多いセルの読み出しの時間、全部の読み出しの最大、`add` の時間、`add` が読み出しの最中に始まって待った時間（`add` の始まりから、その読み出しの終わりまで。読み出しの時間は錠を取るまでの待ちも含むので、上に寄った値）
  - `without-reads` は読み出しをしない比べる側
- コマンド（P コアに固定。`scripts/bench/run-native.ps1` と同じ `ProcessorAffinity = 0xFFF`。メモリは測らないので `Start-Process` で直に起動した）:

```powershell
$p = Start-Process -FilePath C:\workspace\pcv-cargo-target\release\examples\preview_read_lock_bench.exe -ArgumentList with-reads,C:\rust\point-cloud-viewer\data\beer.laz -NoNewWindow -PassThru -RedirectStandardOutput <out>
$p.ProcessorAffinity = 0xFFF; $p.WaitForExit()
```

- 出力（`with-reads` と `without-reads` を交互に 3 回ずつ。ツールの出力から写した）:

| 回 | 読み出し | いちばん点の多いセル | そのセルの読み出し 中央値 / 最大 (ms) | 全部の読み出しの最大 (ms) | `add` 中央値 / 最大 (ms) | 読み出しを待った `add` | 待った最大 (ms) |
|---|---|---|---|---|---|---|---|
| with 1 | 820 回（失敗 0） | 143,601 点 | 0.892 / 1.032 | 15.284 | 1.416 / 4.433 | 0 / 64 | 0.000 |
| with 2 | 924 回（失敗 0） | 143,601 点 | 0.494 / 0.552 | 1.819 | 1.309 / 3.252 | 0 / 64 | 0.000 |
| with 3 | 924 回（失敗 0） | 143,601 点 | 0.720 / 1.546 | 2.082 | 1.413 / 7.671 | 0 / 64 | 0.000 |
| without 1 | — | — | — | — | 1.570 / 3.449 | — | — |
| without 2 | — | — | — | — | 1.393 / 2.920 | — | — |
| without 3 | — | — | — | — | 1.358 / 2.132 | — | — |

- 読み取れること: いちばん点の多いセル（cap 400 万点のうち 14.4 万点）を読むのは最大 1.5 ms。全部の読み出しの最大 15.3 ms は 3 回のうち 1 回だけで、ほかは 2 ms 前後。点を入れる側の 1 回の待ちは、長くても読み出し 1 回分（観測の最大 15 ms）（R2 で書き直した。前は「待った回は 3 回とも 0」と書いたが、読み出しの回数が少なく、重ならないことの根拠にならないため）。目安の 50 ms を下回るので、**1 セルの上限と、錠の外で写す直しは入れない**（ADR-0024 の改訂（PF-1c）に書いた）
- 測っていないこと: 外れ値でヘッダーの範囲が広がり、点が 1 セルに集まる入力（未確認。cap が 400 万点なので、1 セルの最大は 400 万点。写すのは約 80 MB で、数十 ms になりうる（推定））。読み出しの頻度は、送った階層ごとに全部のセルを 1 回ずつ読む形で、実際のレンダラ（見えるセルだけ・同時に読む数の上限あり）より多い側
- `wall` は 4.0〜4.4 秒で、BENCH の変換（約 30 秒）より短い。この道具は COPC を書かず、点を読んで下見に入れるだけのため

#### 画面（AC-8）

- Web の画面が変わらないこと: `node scripts/ui-shots.mjs --file C:/rust/point-cloud-viewer/data/tokyo-shibuya/09LD2626.las` を、作業の前（base `543f862` を `git archive` で一時フォルダに出し、`npx vite --port 5371`）と後（この worktree、`--port 5372`）で撮った。幅 375px・1280px の 4 枚を自分の目で見比べ、違いはステータスバーの fps の値（53 と 55）だけだった（Web は `onPreview` を呼ばないので、下見の印・ダイアログは出ない）。画像は `C:\Users\<利用者名>\AppData\Local\Temp\claude\…\scratchpad\shots-before\`・`shots-after\` の `375-0-loaded.png`・`1280-0-loaded.png`（一時フォルダ。コミットしていない）。点群の描画は、変換の完了のダイアログの後ろにぼけて写っている程度で、細部は見ていない
- E2E: `PCV_E2E_PORT=4391 npx playwright test` が 7 件とも通った（作業の後）
- 一覧の「下見」の印・ツールのグレーアウト・確認のダイアログは、jsdom のテスト（`preview-layer-ui.test.tsx`）で DOM を確かめた。**デスクトップ（Tauri）での見た目・動きは未確認**（下の「所有者の確認手順」）

#### 確かめていないこと

- デスクトップのアプリそのもので、下見が描かれ、差し替えで細かくなり、COPC に途切れずに切り替わること（未確認。実 GPU・Tauri のイベントは、この作業の中で動かしていない）
- 下見を描いている間と、ない時の fps（未確認。所有者の確認手順 5）
- 切り替えの瞬間に点がまばらにならないこと（判定はテストで固定したが、画面は未確認）
- 外れ値で 1 セルに点が集まる入力での読み出しの時間（上の AC-7）
- `samplePreviewSwitch` を描いたフレームの中で呼ぶ配線（`useCopcViewer` の `onStats`）は、React のフックなので単体のテストが無い（下の「配線の変異」）

#### 所有者の確認手順（足したもの）

7. 下見のレイヤーを選んで「着色」「見た目」を変えると、下見にも効く。計測・カット・断面などのボタンにマウスを載せると「変換が終わるまで使えません」と出る
8. 変換の途中で下見を消そうとして「キャンセル」を押すと、変換は続き、下見も残る
9. 変換が失敗した（または進み具合のダイアログの「キャンセル」で止めた）とき、下見は一覧に残り、エラーが出る。その下見は確認なしで消せる
10. 変換の途中で進み具合を見たいときは、ステータスバーから開ける（最初の下見が出ると、進み具合のダイアログは閉じる）

#### 配線の変異（`scripts/wiring-mutations.mjs`）

- 1 回目（2026-12-06）は利用の上限で途中で止まった（最後の行が出ていない）。そこまでで残った変異のうち、テストを足せるものに `7372d2f` でテストを足した（失敗・中止・COPC を開けないときに下見が `stopped` になる、捨てた変換のダウンロードを revoke する、以後の下見が差し替えとしてレンダラに渡る、レンダラが無いときの `samplePreviewSwitch`、当てはまらない Msg で Model を変えない、`focusLayer` が移る）
- 2 回目（2026-12-08、`7372d2f` の後）のコマンドと最後の行:

```
node scripts/wiring-mutations.mjs 543f862 src/app/open-files.ts src/app/preview-layer.ts src/app/preview-layer-effects.ts src/state/useCopcViewer.ts src/state/useLayers.ts src/state/useFileOpen.ts src/state/usePreviewProgram.ts src/state/layers.ts src/renderer/point-cloud-renderer.ts src/renderer/layer-focus.ts src/ui/toolbar/toolbar-state.ts src/ui/toolbar/buttons/{MeasureButton,SelectPointsButton,SectionButton,RasterizeButton,ThinButton,FilterButton,DtmButton,MergeLayersButton}.tsx src/ui/layers/LayerList.tsx src/ui/layers/LayerInfoSection.tsx src/ui/layers/PreviewRemovalDialog.tsx src/ui/shell/AppShell.tsx --tests src/app src/renderer src/ui src/state
85 mutations, 20 survived
```

- 残った 20 の扱い:
  - `point-cloud-renderer.ts:361`（`layerFocusBounds(…)` を第 1 引数に戻す）: 2 回目の後に `point-cloud-renderer-layers.test.ts` の "moves to the input bounds of a layer that has no nodes yet when asked to focus it" を足した（`a2cd087`）。その変異の形（`layer.sceneBounds` をそのまま渡す）に手で戻すと、このテストが落ちることを確かめた（戻した）。変異のスクリプトはもう一度は走らせていない
  - 型の行（6）: `preview-layer-effects.ts:13〜17`（`PreviewLayerContext` の欄）、`useLayers.ts:43`（`Layers.addLayerToList` の欄）。複数行の interface の中の欄をスクリプトが文とみなしたもの。消しても実行の振る舞いは変わらない（型だけ。`npm run typecheck` が落とす）
  - `preview-layer-effects.ts:94`（`switching` でない下見を飛ばす `continue`）: 消すと、変換中の下見について `copcLayerId: null` の `copcStatsSampled` を送るが、`update` は `switching` で同じ ID の下見しか見ないので、Model も効果も変わらない（読む回数が増えるだけ）
  - React のフックと `AppShell` の配線（12）: `useCopcViewer.ts:36・48・49（2）・152`、`useLayers.ts:64・165`、`AppShell.tsx:74・76（2）・77・78`。この 2 つのファイルとフックには、描画して確かめるテストが無い（既存の配線も同じ）。中身の判定は `src/app` の関数（`samplePreviewSwitch`・`removeLayerOrPreview`・`addLayerToState`）と `isProvisionalLayer` に出してテストした。配線そのもの（統計を取る呼び出し、削除の振り分け、下見のレイヤーでファイルを閉じない、最初の下見で進み具合のダイアログを閉じる）は、デスクトップの画面で確かめる（所有者の確認手順 2〜4・10。未確認）

#### 実行したコマンド

- `npm run check:all`（`a2cd087` の後。記録だけを足した作業ツリー）: typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths・vitest（140 files、1882 passed・40 skipped）・cargo fmt (workspace)・cargo clippy (workspace)・cargo fmt (vendor/copc-writer) が全部 OK
- `cargo test -p pcv-convert --release`: 169 passed、0 failed（example を足したため）
- `PCV_E2E_PORT=4391 npx playwright test`: 7 passed
- `node scripts/check-task-sheet.mjs 543f862`・`node scripts/check-adr.mjs --base origin/main`: 作業報告に出力を貼る

### 実装の記録 R2（作業役、2026-12-08。監査 R1 の指摘への対応）

- **F-1 [must] 直した**（`60454e8`）。進み具合のダイアログを開く・閉じる判定を、`src/app/preview-layer.ts` の純粋な関数 `conversionDialogChange(prev, next)` に出した。
  - 入力は、変換中かどうかと、変換中の下見（`hasConvertingPreview`。`converting` の下見だけ）があるか。止まって残った下見（`stopped`）と、切り替えを待つ下見（`switching`）は数えない。`AppShell` は結果のとおりに開く・閉じるだけにした
  - テスト（`preview-layer.test.ts` の "conversionDialogChange (PF-1c audit R1 F-1)"）:
    - 変換が始まったら開く
    - 今の変換の下見が出たら閉じる
    - 止まった下見が一覧に残っていても、次の変換では開く
    - 切り替えを待つ下見があっても、次の変換では開く
  - ちらつき: 最初の下見は約 0.25 秒で届くので、ダイアログは一瞬出て閉じる。メインの決定で許した（開くのを遅らせると、小さな入力で中止のボタンが出るのも遅れるため）。ADR-0024 の改訂（PF-1c）の「画面の細部」にも書いた
- **F-2 [should] 直した**（`fdb053d`）。新しい変換の最初の下見が届いたとき、`stopped` の下見が `MAX_STOPPED_PREVIEWS_KEPT`（1）より多ければ、古いものから消して `discard` する。
  - Rust の `MAX_ENDED_PREVIEWS_HELD`（1）と数をそろえた
  - テスト: `preview-layer.test.ts` の "updatePreview keeps as many stopped previews as the desktop keeps stores (PF-1c audit R1 F-2)"。2 つの止まった下見のうち古い方を消すこと、`switching` の下見は数えないことを見る
  - 種から決まる並びのテスト（`preview-layer-sequences.test.ts`）も、この変更の後に通る（discard は 1 回だけ、消した後だけ）
  - 残る穴（R3 で誤りと分かった。下の「実装の記録 R3」）: R2 では「下見の届かない変換の後も食い違いは起きない見込み」と書いた。これはコードと合わなかった。Rust の `register` は、下見の届かない単一の LAS/LAZ の変換でも呼ばれ、保管庫を持つ終わった下見を減らすため
- **F-3 [should] 直さない**（メインの決定）。ADR-0024 の改訂（PF-1c）の「切り替え」に、前提（下見の点数が B/2 以下）と例外を書いた。例外は、点予算 B が cap の 2 倍の 800 万点より小さいと、まばらな COPC に切り替わりうること（推定）。PF-1e の確認事項にした
- **F-4 [should] 一部を直した**（`223ae54`）。
  - 直したこと: `useLayers.ts` の「消すときにファイルを閉じるか」を、`src/state/layers.ts` の `layerHoldsOpenFile` に出した。`layers.test.ts` の "layerHoldsOpenFile (PF-1c)" で、開いた点群・計測・下見を確かめる
  - 直していないこと（メインの決定）: `useCopcViewer.ts:49`（描いたフレームの中で `samplePreviewSwitch` を呼ぶ）と `:152`（削除の振り分け）
  - **構成の負債（フックの中の要の配線にテストが無い）**:
    - 上の 2 か所の配線は、外してもどのテストも落ちない
    - 判定の側（`samplePreviewSwitch`・`removeLayerOrPreview`）は `src/app` でテストしている
    - フックを描画して配線を確かめる土台が、このリポジトリに無い
    - PLAN に起こすのはメイン
- **nit-1 書いた**。下見のレイヤーの「点数」（`info.pointCount`）は、入力の全点数（`totalPoints`）を出している。下見として描く点の数ではない。`nodeCount` は最初の下見のセルの数のままで、差し替えでは直していない。`nodeCount` は `LayerStatsDetails` の「nodes:」に出るので、下見を選ぶと最初のセルの数が出たままになる（`grep nodeCount src/ui` で使い手はこの 1 か所）。記録に書くだけにした
- **nit-2 直した**。AC-7 の「読み出しを待った回は 0」を、R1 の記録と ADR で書き直した。新しい文は「1 回の待ちは、長くても読み出し 1 回分（観測の最大 15 ms）」。3 回とも重ならなかったことは、重ならないことの根拠にしないと書いた

#### 実行したコマンド（R2）

- `npm run check:all`（`223ae54` の後、単独で）: 全部 OK
  - typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths
  - vitest（140 files、1891 passed・40 skipped）
  - cargo fmt (workspace)・cargo clippy (workspace)・cargo fmt (vendor/copc-writer)
- `node scripts/check-task-sheet.mjs 543f862`・`node scripts/check-adr.mjs --base origin/main`: 作業報告に出力を貼る

#### 配線の変異（R2）

- `node scripts/wiring-mutations.mjs 543f862 <R1 と同じ 23 ファイル> --tests src/app src/renderer src/ui src/state`（`223ae54` の後、`check:all` の後に単独で）の最後の行:

```
94 mutations, 20 survived
```

- R1 の 2 回目で残った `point-cloud-renderer.ts:361` は、今回は捕まった（`a2cd087` のテスト）
- 残った 20 の内訳:
  - 型の行（6）: `preview-layer-effects.ts:13〜17`、`useLayers.ts:43`
  - 同じ振る舞いの `continue`（1）: `preview-layer-effects.ts:94`
  - フックと `AppShell` の配線（13）: `useCopcViewer.ts:36・48・49（2）・152`、`useLayers.ts:64・165`、`AppShell.tsx:73・75・83（2）・84・85`
- 理由は R1 の「配線の変異」と同じ。判定は `src/app`・`src/state/layers.ts` の関数（`conversionDialogChange`・`layerHoldsOpenFile`・`samplePreviewSwitch`・`removeLayerOrPreview`）に出してテストした
- 配線そのものは、上の F-4 の「構成の負債」に入れる
  - `AppShell.tsx:73・75・83・84・85`（ダイアログの開閉を結果のとおりにする配線）
  - `useLayers.ts:165`（`layerHoldsOpenFile` を呼ぶ行）

### 実装の記録 R3（作業役、2026-12-08。監査 R2 の指摘への対応）

- **F-2 [must] 直した**（`9aac935`）。
  - Rust の規則（`PreviewState::register`）を、`src-tauri/src/conversion_preview.rs:93` と `src-tauri/src/conversion.rs:611` を開いて確かめた:
    - 単一の LAS/LAZ の変換を始めるたびに、大きさを問わず呼ばれる
    - 終わっていて保管庫を持つ下見を、段階を問わず古い順に、新しい 1 つまで減らす
    - LAS/LAZ でない変換と、複数の LAS の変換では呼ばれない
  - 直し:
    - `runOpen` の `onConverting` で、新しい Msg の `conversionStarted` を送る
    - `update` は、`converting` でない下見を古い順に新しい 1 つまで残し、残りを `removeRun`（レイヤーを消して `discard`）する
    - R2 の「新しい下見が届いたとき」に減らす形は、やめた
  - 監査の案に足したこと: いちばん新しく終わった変換が下見を出さなかったら、1 つも残さない（`newestEndedConversionHadNoPreview`）
    - 見つけたきっかけ: デスクトップの規則をまねた並びのテストが、seed 14 で落ちた
    - 何が起きるか: 大きな入力でも、最初の下見が届く前に中止・失敗すると、デスクトップには TS の知らない保管庫が残る。Rust はそれを「新しい 1 つ」として残し、TS が見せている下見の方を捨てる
    - なぜ捨てる側に倒したか: 100 万点以下の変換とは TS から区別できないため
    - 何が起きなくなるか: TS が捨てすぎるだけで、デスクトップが捨てたのに TS が残す向きは起きない
    - 代わりに起きること: 100 万点以下の変換・LAS/LAZ でない変換・複数の LAS の変換の後に次の変換を始めると、その前から残っていた下見も消える。下見は失われるが、変換した COPC が無いという状態は前と同じ
  - テスト:
    - 監査役の赤のテスト `src/app/preview-layer-audit-r2.test.ts`
      - Msg に合わせて、変換の始まりごとに `conversionStarted` を挟んだ
      - 意味（3 つ目の変換が始まったら、`switching` の後ろにある古い `stopped` を残さない）は変えていない。挟まないと、減らす時機が来ない
    - `preview-layer.test.ts` の "updatePreview keeps as many ended previews as the desktop keeps stores (PF-1c audit R1 F-2, R2 F-2)"（6 件）。見る場合:
      - 監査の壊れ方 a（`stopped` が先で `switching` が後）
      - 監査の壊れ方 b（`stopped` が 2 つあり、下見の届かない変換が始まる）
      - 下見を出さなかった変換が最も新しいとき
      - 動いている変換の下見は消さないこと
    - `preview-layer-effects.test.ts` の "tells the preview program when a conversion starts, …"（`onConverting` の配線）
    - `preview-layer-sequences.test.ts`
      - Rust の `register` の規則をまねた保管庫の一覧を持つ。入力の 7 割は下見を出し、3 割は出さない
      - 1 手ごとに「一覧に出ている下見には、どれも保管庫がある」を確かめる
      - デスクトップが捨てた回が 50 回以上あることも確かめる
    - 元に戻すと落ちることを確かめた（どちらも戻した）:
      - `conversionStarted` で何もしない形 → 赤のテストと並びのテスト（seed 14）が落ちた
      - 「下見を出さなかったら 0」を外す形 → 並びのテストが落ちた
  - `preview-layer-effects.test.ts` の道具 `options()` は、最初の `prepareToOpen` の呼び出しを読んでいた。最新の呼び出しを読むように直した（3 回開くテストのため）
  - ADR-0024 の改訂（PF-1c）の該当の項を書き直した。PreviewModel・PreviewMsg の ts のブロックにも `newestEndedConversionHadNoPreview` と `conversionStarted` を足した。`adr-0024-preview-layer-shape.test.ts` がコードと突き合わせる
  - R2 の記録の「残る穴」の推定は誤りだったので、その行に R3 を指す一文を足した

#### 実行したコマンド（R3）

- `npm run check:all`（`9aac935` と記録の後、単独で）: 全部 OK
  - typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths
  - vitest（141 files、1897 passed・40 skipped）
  - cargo fmt (workspace)・cargo clippy (workspace)・cargo fmt (vendor/copc-writer)
- `node scripts/check-task-sheet.mjs 543f862`: `task sheets OK (108 files compared with 543f862)`
- `node scripts/check-adr.mjs --base origin/main`: `ADRs OK (2 checked)`
- `wiring-mutations`（R1・R2 と同じ 23 ファイル。`run_in_background` で、`check:all` の後に単独で）の最後の行: `94 mutations, 21 survived`
  - R2 の 20 は同じもの（型の行 6、同じ振る舞いの `continue` 1、フックと `AppShell` の配線 13。理由は R1・R2 の「配線の変異」）
  - 新しい 1 つは `open-files.ts:87`（`onConverting` の中の `ctx.setStatus({ kind: "converting" })`）。前は 1 行だった呼び出しを、`conversionStarted` を足すために中かっこの形にしたので、増えた行として変異の対象になった
    - その後に、`preview-layer-effects.test.ts` の "tells the preview program and the status when a conversion starts, …" に状態の確かめを足した
    - この行を消すとそのテストが落ちることを確かめた（戻した）
    - 変異のスクリプトはもう一度は走らせていない

### 再発防止の記録（作業役、2026-12-08。PF-1c-RP R1）

- 全ラウンドの must・should の根本原因と仕組みは、`TaskSheets/RECURRENCE.md` の「## PF-1c」の節に書いた
  - 仕組み: `scripts/wiring-mutations.mjs` の `[decision?]` の印、AGENTS.md の 3 項
- R3 の監査の nit（自動で消える古い下見について、何も知らせない）は、直さない
  - 消えるのは、変換が終わらなかった下見（失敗・中止）と、切り替えを待つ下見だけ
  - 前者は、エラー・中止の表示を一度出している
  - 後者は COPC が残るので、点群は消えない
  - どちらも、利用者が新しい変換を始めた結果として消える
  - 一時の案内を足すなら、「いつ消えるか」の決まり（AGENTS.md）に沿って、消える時ごとのテストが要る。PF-1c の範囲を広げないため、見送った

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | CHANGES_REQUESTED | F-1 [must] 進み具合のダイアログの開閉の判定が AppShell にあり、残った下見があると次の変換でダイアログが開かなかった。F-2 [should] Rust が捨てた下見を TS が見せ続けた。F-3 [should] 点予算が小さいとまばらなまま切り替わりうる。F-4 [should] フックの中の判定。nit 2 |
| R2 | ループ | CHANGES_REQUESTED | F-1 は直った（`conversionDialogChange`）。F-2 [must] 直しの時機（最初の下見）と数え方（`stopped` だけ）が Rust の `register` と合わず、記録の推定もコードと食い違った（監査役の赤のテスト） |
| R3 | ループ | APPROVE | `conversionStarted` で、終わった下見をデスクトップの保管庫の数（1）まで減らす。最も新しく終わった変換が下見を出さなかったら 0 にする。Rust の規則をまねた並びのテストで確かめる |
| RP R1 | ループ | APPROVE | `wiring-mutations.mjs` が判定を含む残りに `[decision?]` の印を付ける。AGENTS.md に3つの決まり（判定の残り、層をまたぐ約束は相手のコードを開いて `path:line` を書きまねるテストを置く、ADR の前提を固定値・自動の値で崩す範囲を書く） |
| PR R1 | PR・CI | APPROVE | CI run 48036233468 は緑（警告・skip は main と同じ。新しいテストは全部走った。1000 通りの並びのテストは CI で 1.1 秒）。Web で下見の道に入らないことを確かめた。nit 3（読み出しの数値の書き方、`removeLayer` が描画ごとに新しい関数になる、COPC を足した後に開く流れが投げると下見を早く捨てる側に倒れる） |

決着（メインが記す）:

- R1 F-1 のちらつき（最初の下見が約 0.25 秒後に届くので、進み具合のダイアログが一瞬出て消える）は許した（メインの決定。開くのを遅らせると小さな入力で中止のボタンが出るのも遅れるため）
- R1 F-3 は直さず、ADR-0024 の改訂（PF-1c）に前提と例外を書き、PF-1e の確認事項にした（メインの決定）
- R1 F-4 のフックの要の配線（`useCopcViewer` のフレームの中の `samplePreviewSwitch`・削除の振り分け、AppShell のダイアログの配線）は、PLAN の F19 に起こした
- 差し戻しは R1・R2 の2回で、上限（3 往復）の内に収まった

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件: AC-1〜AC-9 ✓（根拠は実装の記録 R1〜R3）。AC-8 のデスクトップの見た目は未確認
- 実装:
  - `src/app/preview-layer.ts`（`updatePreview`・`copcCoversPreview`・`conversionDialogChange`）、`preview-layer-effects.ts`
  - Model は下見の一覧（段階は `converting` → `converted` → `switching` → 消す、または失敗・中止で `stopped` を残す）。中止の後の完了は `abandonedConversionId` で捨てる
  - `LayerInput.camera`（最初の下見で入力の範囲に向け、以後は動かさない）
  - `ViewerLayer.provisional`、一覧の「下見」の印、レイヤーのツール 10 個のグレーアウト、`PreviewRemovalDialog`
  - `layerHoldsOpenFile`
  - `crates/pcv-convert/examples/preview_read_lock_bench.rs`（いちばん点の多いセルの読み出しは最大 1.546 ms、全部の読み出しの最大は 15.3 ms。50 ms の目安を下回るので1セルの上限は入れない）
- 残件:
  - 所有者の確認手順（上の 1〜10）: デスクトップで下見が出て細かくなり、途切れずに COPC に切り替わること、点滅しないこと、fps、グレーアウト・確認のダイアログ、渋谷の1枚
  - PF-1e: cap を空きメモリと点予算から決め、cap ≤ 点予算/2 を確かめる（F-3）。1セルに点が集まる入力の読み出しの時間
  - 次の候補: `looksLikeDecision` に `??` を足す、Rust と TS の保持の数（`MAX_ENDED_PREVIEWS_HELD` と `MAX_ENDED_PREVIEWS_KEPT`）を突き合わせるテスト、自動で消える古い下見の案内
  - nit: 下見のレイヤーの「点数」は入力の全点数、`nodeCount` は最初のセルの数のまま
  - PR 監査の nit: `useCopcViewer.ts:152` の `removeLayer` が描画のたびに新しい関数になり、`LayerActions.tsx` の Delete キーの購読が付け直される（振る舞いは同じ）。COPC を足した後に `runOpen` の後半が投げると `conversionFailed` が届き、その下見は次の変換の始まりに切り替えを待たずに消える（多く捨てる側に倒れるだけ）
