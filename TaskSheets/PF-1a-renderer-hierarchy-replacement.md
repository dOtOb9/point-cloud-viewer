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

（作業役が足す）
