# PF-1d: Web 版の単一 LAS/LAZ でも、変換中の下見を描く

- 元: `TaskSheets/ADR-0024-progressive-open.md`（承認 2026-12-03）の「変換のどこに足すか」と「メモリ」の Web の節、`PLAN-2026-11.md` の 9
- PF-1 の分け方: PF-1a・PF-1b・PF-1c は完了 → **PF-1d（このシート）** → PF-1e（メモリの監視と手放す順）
- 方針:
  - 画面の側（`src/app/preview-layer.ts` の状態の遷移、仮のレイヤー、切り替え、グレーアウト）は PF-1c で作ってある。Web は `WebSource.prepareToOpen` が `onPreview` を呼ぶようにするだけで、同じ画面になる
  - コードにコメントを書かない。push しない

## いまの形（メインが読んで確かめたこと、2026-12-08 の main `e8e01f5`）

- **下見の保管庫**: `crates/pcv-convert/src/preview/store.rs` にある（16×16 のセル、入れ子の間引き、cap、世代つきのキー、送った世代の写し）。
  - 依存は `pcv_core`（`encode_node` など）だけ。
  - `crates/pcv-wasm` は `pcv-convert` に依存できない（ADR-0020）ので、今のままでは Web から使えない。
- **Web の単一ファイルの変換**は Worker の中で行う。読み込みの道は2つある。
  - 順番に読む道: `crates/pcv-wasm/src/convert.rs` の `WasmConverter::feed`（258 行）。`fill_points` で読んだ `LasPointRecord` を `spill.push` する
  - 並べて読む道: 展開用の Worker が読んだバイト列を、`WasmConverter::pushSerializedRecords`（228 行）で受ける（`copc.worker.ts` の `runParallelReadPhase`、411 行あたり）。`isMobile` や点数で、どちらの道になるかが変わる
- **TS 側**:
  - `src/datasource/web.ts` は 745 行（上限 800）。PLAN の F15 で、`webToolsOf` を分ける予定だった
  - `src/datasource/copc.worker.ts` は 1376 行で、`src/code-limits.test.ts` の `BASELINE` に載っている（増やせない）
  - `WebSource` は `onPreview` を呼ばない（PF-1b の AC-5）
- **ADR-0024 の Web の決まり**:
  - 下見は wasm のヒープの外に置く（wasm32 の 4 GiB と、変換のメモリを悪化させないため）
  - 点数は `min(400 万点, pointBudgetMax の 1/2)` の固定（空きメモリが取れないため）
  - Worker から間引いて送る（2 回/秒まで）

## 範囲

触ってよい:
- `crates/pcv-core/`: 下見の保管庫を移す先。wasm でもビルドできること（規約1）
- `crates/pcv-convert/src/preview/`: 移した後は、`pcv-core` のものを使うだけにする
- `crates/pcv-wasm/`: 変換の2つの道の出口で、下見に点を渡す
- `src/wasm/pcv-wasm/`: `npm run build:wasm` で作り直す。`check:wasm-paths` と `check:wasm-glue` が通ること
- `src/datasource/`: Worker・`web.ts`・`web-protocol.ts`。新しいモジュールを足してよい
  - `web.ts` が 800 行を超えそうなら、先に `webToolsOf` を `web-tools.ts` に分ける（F15。そのときは別のコミットにする）
  - `copc.worker.ts` は行数を増やさない。足す処理は新しいモジュールに出す
- `src/app/`: Web で要る小さな配線だけ。PF-1c の遷移の決まりは変えない
- `scripts/bench/`
- ADR-0024 の末尾の改訂の節
- このシートの記録

触らない:
- `src-tauri/`（デスクトップの道は変えない）
- `vendor/`
- PF-1c の遷移の決まり（`updatePreview` の Msg と段階）

## 受け入れ基準

- **AC-1（保管庫を1つに）**
  - 下見の保管庫を `pcv-core` に移し、デスクトップ（`pcv-convert`）と Web（`pcv-wasm`）が同じコードを使う。TS に間引きの決まりを写さない
  - 移した後も、PF-1b の保管庫のテスト（`preview_store.rs`・`preview_store_sequences.rs` など）が同じ中身で通る
  - `cargo build -p pcv-core --target wasm32-unknown-unknown` が通る
- **AC-2（変換の出力を変えない）**
  - Web の変換に下見の口を付けても、出来上がる COPC が変わらない
  - 同じ入力を、口あり・口なしで `pcv-wasm` の変換に通し、バイト単位で同じことをテストで確かめる（ネイティブで走るテストでよい。PF-1b の `preview_conversion.rs` の形）
  - 順番に読む道と並べて読む道の、両方で確かめる
- **AC-3（メモリ）** 下見が抱えるバイト数に上限があり、入力の点数に比例しないことを、テストで確かめる（PF-1b の `retained_bytes` の形）
  - 保管庫を wasm のヒープの中に置くか外に置くかを決め、その理由と、変換のメモリへの影響の見積もりを ADR の改訂に書く
  - ADR-0024 本文の「wasm のヒープの外」と違う形にするなら、改訂に理由を書く
  - cap は ADR-0024 の Web の値: `min(400 万点, pointBudgetMax の 1/2)`
- **AC-4（画面へ渡す道）**
  - Worker から下見の階層と `replacements` を送る。送るのは 2 回/秒までで、変換の終わりの1回はすぐ送る（PF-1b と同じ約束）
  - 下見のノードの中身を読めるようにする
  - `WebSource.prepareToOpen` は `onPreview` を呼ぶ
  - 変換が終わる・中止する・失敗するときの保管庫の扱いは、デスクトップと同じ約束にそろえる。そろえられない所は ADR の改訂に書く
  - `src/app/preview-layer.ts` の保持の数（`MAX_ENDED_PREVIEWS_KEPT`）と食い違わないこと
- **AC-5（2つの読み込みの道）**
  - 順番に読む道でも、並べて読む道でも、下見が届く
  - 並べて読む道は、展開用の Worker から届いたバイト列を `pushSerializedRecords` で受けるところに口を付ける。どちらの道でも同じ保管庫に入る
  - 両方をテストで固定する
- **AC-6（画面）**
  - Web 版で `beer.laz`（または、quota と時間で開けない場合は渋谷の1枚）を開くと、変換中に下見が描かれ、COPC に切り替わる
  - Playwright の E2E か `scripts/ui-shots.mjs` で、変換の途中の画面と、終わった後の画面を、375px・1280px で撮って見る
  - 「下見」の印と、ツールのグレーアウトも見る
  - ヘッドレスで WebGPU が出ない場合は、描画は未確認と書き、DOM（印・グレーアウト）だけを確かめる
  - 既存の E2E（7 本）が通る
- **AC-7（計測。P コアに固定する）**
  - 最初の下見が届くまでの時間を測る（ADR の目安は Web で 2 秒以内）
  - 下見の処理の積算の時間も測る（PF-1b の `preview_cost_bench` の形。変換時間の差は、ぶれが大きいので `compare-runs.mjs` の判定に従う）
  - 測ったコマンドと出力をそのまま書く
- **AC-8（ADR）**
  - ADR-0024 の末尾に「改訂（PF-1d、日付）」の節を足す
  - `npm run check:docs` と `node scripts/check-adr.mjs --base origin/main` が通る
- **AC-9**
  - `npm run check:all` が全部 OK
  - Rust を触るので、`cargo test -p pcv-core -p pcv-convert -p pcv-wasm`（`pcv-wasm` はネイティブのテスト）を走らせる
  - `wiring-mutations.mjs` を `run_in_background` で走らせ、最後の行を貼る（`check:all` と同時に走らせない）
  - `node scripts/check-task-sheet.mjs <base>` を走らせる

## 所有者の確認手順（作業役が書き足してよい）

1. `npm run dev` で Web 版を開き、`beer.laz`（大きすぎれば渋谷の1枚）を開く。2 秒ほどで粗い点が出て、だんだん細かくなり、変換が終わると途切れずに COPC に変わる
2. 一覧の「下見」の印と、ツールのグレーアウトを見る
3. スマホ（`isMobile`）でも同じに出るか（並べて読む道が変わる）

## 記録

（作業役が足す）
