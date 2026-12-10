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

### 実装の記録 R1（作業役、2026-12-08〜12-10）

このタスクでは、ループの監査役を起こさない（所有者の決定。メインが差分と CI を確かめる）。そのため、確かめたことと確かめていないことを分けて書く。

#### したこと（コミット順）

| コミット | 中身 |
|---|---|
| `5c448f7` | 保管庫（`store.rs`）を `crates/pcv-core/src/conversion_preview.rs` に移した。`pcv-convert` の `preview::store` は出し直すだけ。`PreviewPoint::of_record` を足して `PreviewFeed` も使う。保管庫のテスト 2 本を `crates/pcv-core/tests/` に移し、`use` の行だけを直した（AGENTS.md の参照のパスも直した） |
| `f35db3a` | `webToolsOf` を `src/datasource/web-tools.ts` に分けた（F15。`web.ts` 745 → 712 行） |
| `6a7ab4a` | `preview_source_of_las_header` も `pcv-core` に移した |
| `94abc16` | `pcv-wasm`: `intake.rs`（`ConversionIntake`。spill へ渡した後に保管庫へ渡す。2 つの読み込みの道が通る 1 つの関数 `push_records`）、`preview.rs`（`WasmPreview`・DTO・`start_preview`）、`WasmConverter.startPreview`、ネイティブのテスト `tests/preview_conversion.rs` |
| `55d5cef` | `npm run build:wasm` で wasm を作り直した |
| `3086530` | Worker: `worker-preview.ts`（送る時機・保管庫の一覧・読み出しと破棄の答え）、`copc.worker.ts` の配線、`web-protocol.ts` の要求と応答。行数を増やさないため `translateForTool` を `worker-tool-messages.ts` に出した（1376 → 1350 行、`BASELINE` も下げた）。PF-1c の並びのテストを、デスクトップの写しと Worker の本物の保管庫の一覧の両方で回すようにした |
| `447a3fa` | `WebSource.prepareToOpen` が `onPreview` を呼ぶ。`PrepareOptions.previewPointCap`（Web だけが読む） |
| `7841ae7` | `src/app`: `previewPointCapFor`（`min(400 万点, pointBudgetMax の 1/2)`）を求めて渡す |
| `6b7e987` | ADR-0025 の「依存するコードの確認」の 3 行（`webToolsOf` の移動で `check-adr` が落ちた）と改訂 |
| `1e8b7b4`・`0e97dc9`・`99be330`・`317b8f2` | Worker の配線のテスト（`copc-worker-preview.test.ts`。結合のツールの `tool-done` も）、WebSource の予期しない応答のテスト、`wiring-mutations` で残った変異のテスト（`web-tools-forwarding.test.ts`、`translateForTool` の done、レンダラが無いときの `openFiles`） |
| `28f1d27`・`6d5fada` | 計測の道具（`scripts/bench/web-preview.mjs`、`crates/pcv-wasm/examples/web_preview_cost_bench.rs`） |
| この記録のコミット | ADR-0024 の改訂（PF-1d）、ADR と型の突き合わせのテスト `src/datasource/adr-0024-web-preview-shape.test.ts`、この記録 |

#### 受け入れ基準ごとの根拠

- **AC-1**: 保管庫は `crates/pcv-core/src/conversion_preview.rs` の 1 つ。デスクトップは `pcv-convert` の出し直し、Web は `crates/pcv-wasm/src/intake.rs`・`preview.rs` から使う。TS には間引き・世代の決まりが無い（TS は送る時機と保管庫の一覧だけを持つ）。`cargo build -p pcv-core --target wasm32-unknown-unknown` は通った。`crates/pcv-core/tests/preview_store.rs`（13 件）・`preview_store_sequences.rs`（1 件）は `use` の行のほかは同じ中身で通る（`git diff -M 261ea58 -- crates/pcv-core/tests` で確かめられる）
- **AC-2**: `crates/pcv-wasm/tests/preview_conversion.rs` の `the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_on_the_sequential_path`・`…_on_the_parallel_path`（105 万点の LAS、cap 2 万点で間引きも起こす。並べて読む道は 3 つの範囲の 64Ki 点のバッチを交互に届ける）
- **AC-3**: 同じファイルの `the_preview_holds_a_bounded_number_of_bytes_however_many_points_come_in`（105 万点・210 万点で、保管庫のバイトの最大が cap × 63 B ＋ 256 × `HEADER_BYTES` 以下）。置き場所（wasm のヒープの中）と理由・見積もりは ADR-0024 の改訂（PF-1d）。cap は `src/app/preview-layer.ts` の `previewPointCapFor`（テスト: `preview-layer.test.ts` の "previewPointCapFor"、`open-files.test.ts` の "asks prepareToOpen for a preview of …"）
- **AC-4**: 送る時機は `worker-preview.test.ts` の "createPreviewPublisher" の 4 件（最初はすぐ・500 ms は畳む・間には保管庫に問い合わせない・終わりは間隔を待たない（間隔 30 秒で渡して 5 秒以内））。Worker の中の配線は `copc-worker-preview.test.ts`（読み込みの途中で最初の下見・読み終えて残りを送ってから `convert-done`・失敗の前に残りを送る・cap が無ければ作らない・読み出し／古いキー／破棄・終わりの印で古い保管庫を `free`）。WebSource は `web-prepare.test.ts` の "WebSource.prepareToOpen: the preview of a single LAS/LAZ (PF-1d AC-4)"。保管庫を捨てる規則は `src-tauri/src/conversion_preview.rs:93`（`register`）と `:13`（`MAX_ENDED_PREVIEWS_HELD`）を読んで写し、`src/app/preview-layer-sequences.test.ts` の "also holds with the Web worker's real store keeper …"（1,000 通りの並び）で `src/app/preview-layer.ts:46` の `MAX_ENDED_PREVIEWS_KEPT` と食い違わないことを確かめる
- **AC-5**: Rust は上の 2 本と `both_paths_number_the_points_in_the_order_they_arrive_and_fill_the_same_kind_of_store`。Worker は `copc-worker-preview.test.ts` の "sends previews on the parallel reading path too …"（60 万点、展開用の Worker を偽物にした）
- **AC-6**: 下の「画面」。`beer.laz` で、変換中に下見が描かれ、COPC に切り替わった
- **AC-7**: 下の「計測」
- **AC-8**: ADR-0024 の末尾に「改訂（PF-1d、2026-12-10）」。`npm run check:docs`・`node scripts/check-adr.mjs --base origin/main` は通る（下の「実行したコマンド」）
- **AC-9**: 下の「実行したコマンド」

#### 元に戻すと落ちるか（確かめた変異）

- Rust（手で入れて、テストを走らせて、戻した）:
  - `push_records` の中の `offer_to_preview(…)` を消す → `preview_conversion.rs` の 4 件が落ちた（2 つの道の「同じ」と、下見が入力を覆うこと、メモリ、2 つの道の比べ）
  - 下見があるときだけ spill へ渡す点の `intensity` を変える → 2 つの道の「バイト単位で同じ」の 2 件が落ちた（`preview_conversion.rs:230`・`:246`）
  - 下見があるときだけ最初の点を spill に渡さない → 4 件が落ちた（点の数の確認で）
  - `start_preview` に渡す cap を 1,000 倍にする → メモリのテストと 2 つの道の 2 件が落ちた
- TypeScript: `node scripts/wiring-mutations.mjs 261ea58 src/datasource/copc.worker.ts src/datasource/worker-preview.ts src/datasource/web.ts src/datasource/web-tools.ts src/datasource/worker-tool-messages.ts src/datasource/web-protocol.ts src/datasource/DataSource.ts src/app/open-files.ts src/app/preview-layer.ts --tests src/datasource src/app`
  - 1 回目（`1e8b7b4` の前、途中で止めた）: `copc.worker.ts` の下見の配線の 10 行が全部残った（Worker を読み込むテストが無かった）→ `copc-worker-preview.test.ts` を足した
  - 2 回目（`6d5fada` の時点）: `78 mutations, 10 survived`。`translateForTool` の呼び出し、`web-tools.ts` の転送 6 行（`web.ts` から移した行）、`translateForTool` の done の `delete`、`open-files.ts:48` の `if (!renderer || !source) return;`（`[decision?]`。前からある判定の形を変えた行）→ `99be330`・`317b8f2` でテストを足した。`translateForTool` を外すと新しいテストが落ちることは手でも確かめた
  - 3 回目（`317b8f2` の時点）の最後の行: `78 mutations, 1 survived`。残りは `src/datasource/web.ts:151` の `onPreview: (preview: ConversionPreview) => void;`（`WebPreviewRequest` の型の宣言の 1 行）。実行時の振る舞いは変わらず、消すと `tsc` が `webPreviewRequestOf` の返す値と `preview?.onPreview` で落ちる（vitest は型を見ない）ので、テストは足さない

#### 画面（AC-6。ビルドした Web 版または dev サーバー、ヘッドレスの Chromium、`navigator.gpu` のアダプターあり）

撮った画像は `C:\Users\<利用者名>\AppData\Local\Temp\claude\…\scratchpad\shots-beer\`・`shots-shibuya\` にある（コミットしていない）。

- `beer.laz`・1280px（ビルドした版）: 0.83 秒で一覧に「下見」の印、点が描かれ（`1280-1-first-preview.png`）、変換 42% の画面で点が増えている（`1280-2-growing.png`）。変換中はツール 10 個が「変換が終わるまで使えません」でグレーアウト。38.4 秒で変換の内訳、40.3 秒で下見のレイヤーが消えて COPC だけになった（`1280-5-after.png`。カメラは動いていない）。Console のエラー・panic は無し
- 渋谷の 1 枚（09LD2626.las、577 万点）・1280px（dev サーバー）: 0.95 秒で印、19.1 秒で内訳、31.5 秒で下見が消えた。COPC と下見が並んでいる途中（`1280-4-converted.png`）と、切り替わった後（`1280-5-after.png`）も見た
- 渋谷の 1 枚・375px（dev サーバー）: 最初の `convert-preview` まで 0.595 秒、`convert-done` 18.0 秒、印あり、グレーアウト 10 個、切り替えの後に印が消えた。375px ではレイヤーのパネルを開くと点群の大半を覆う（PF-1d の前からの形。`375-1-first-preview.png`）
- `beer.laz`・375px は撮れていない。使い捨ての文脈では OPFS の容量が足りず、変換が spill の書き込み（`OPFSへの書き込みに失敗しました（…4294967288…）`）で失敗した。永続のプロファイルに変えた後は 1280px だけを撮った（タスクシートの「渋谷の1枚」で 375px を撮った）
- 失敗した試み（記録として）: dev サーバーで `beer.laz` を変換している途中に、ワークツリーのファイルを直したので、Vite がページを読み直して変換が消えた。以降はビルドした版（`GITHUB_PAGES_BUILD=true npm run build` と `vite preview`）で撮った
- 375px のエミュレーション（`hasTouch`・`isMobile`）でも、cap は 400 万点だった（ヘッドレスの Chromium の `deviceMemory` でデスクトップの点予算になったため）。**モバイルの cap（約 84 万点）と、モバイルの並べて読む道の数は、ブラウザでは確かめていない**（純粋な関数のテストだけ）

#### 計測（AC-7。P コア固定 `ProcessorAffinity = 0xFFF`）

最初の下見と変換時間（`beer.laz`、ビルドした版、ヘッドレスの Chromium。Node を P コアに固定して起動し、Chromium はそれを受け継ぐ）:

```
node scripts/bench/web-preview.mjs http://localhost:5390/point-cloud-viewer/ C:/rust/point-cloud-viewer/data/beer.laz 3 <out.json>
{"mode":"with","first_preview_s":0.608,"first_badge_s":0.827,"done_s":38.828,"failed_s":null,"previews":25,"last_preview_points":2088980,"errors":[]}
{"mode":"without","first_preview_s":null,"first_badge_s":null,"done_s":38.707,"failed_s":null,"previews":0,"last_preview_points":0,"errors":[]}
{"mode":"with","first_preview_s":0.64,"first_badge_s":0.835,"done_s":38.655,"failed_s":null,"previews":24,"last_preview_points":2088980,"errors":[]}
{"mode":"without","first_preview_s":null,"first_badge_s":null,"done_s":38.336,"failed_s":null,"previews":0,"last_preview_points":0,"errors":[]}
{"mode":"with","first_preview_s":0.631,"first_badge_s":0.828,"done_s":42.205,"failed_s":null,"previews":24,"last_preview_points":2088980,"errors":[]}
{"mode":"without","first_preview_s":null,"first_badge_s":null,"done_s":40.846,"failed_s":null,"previews":0,"last_preview_points":0,"errors":[]}

node scripts/bench/compare-runs.mjs 38.707,38.336,40.846 38.828,38.655,42.205 5
verdict: undecidable
increase of the median: 0.3%
spread: baseline 6.5%, candidate 9.1%
undecidable because baseline runs spread 6.5%, more than the 5% being judged
undecidable because candidate runs spread 9.1%, more than the 5% being judged
```

- 最初の下見: 0.608〜0.640 秒（目安 2 秒以内）。送った回数 24〜25（約 38 秒で 2 回/秒より少ない）
- 変換時間の「+5% 以内」は **未確認（ぶれが閾値より大きい）**

下見の処理の積算（ネイティブ。Web の順番に読む道と同じ 64Ki 点のバッチで `ConversionIntake` を通す。spill は捨てる）:

```
cargo build --release --example web_preview_cost_bench   (crates/pcv-wasm で)
web_preview_cost_bench.exe C:/rust/point-cloud-viewer/data/beer.laz   (P コア固定で 3 回)
run 1: wall 23.431 / spill push 1.859 / preview intake 0.235 / preview publish 0.002 / updates 47 / first update after 0.030 / peak retained 60.5 MiB
run 2: wall 23.704 / spill push 1.856 / preview intake 0.237 / preview publish 0.002 / updates 48 / first update after 0.022 / peak retained 60.5 MiB
run 3: wall 23.273 / spill push 1.839 / preview intake 0.235 / preview publish 0.002 / updates 47 / first update after 0.029 / peak retained 60.5 MiB
```

（出力は 1 行ずつの形を 1 行にまとめた。数は出力のまま）

- 下見に渡す時間は spill への書き込みの約 13%、同じ日の Web の変換（約 38〜42 秒）の約 0.6%（ネイティブの値で割った推定。wasm の中の時間は測っていない）

#### 決めたこと（ADR-0024 の改訂に詳しく書いた）

- 保管庫は変換の wasm のヒープの**中**（本文は外）。理由は TS に決まりを写さないため、2 つ目の wasm のインスタンスは大きすぎるため
- 点の通し番号は届いた順（並べて読む道ではファイルの順ではない）
- 読み終えたら後処理の前に残りを送る。中止なら送らない、失敗なら送ってから `convert-failed`
- **後処理の間は Worker がふさがるので、下見のノードの読み出しは後処理が終わるまで待たされる**（デスクトップとの違い。直していない）

#### 採らなかった案

- 間引きを TS で行い、保管庫を JS のヒープに置く: AC-1 に反する
- 下見の送る時機を Rust（`web_time::Instant`）に置く: `postMessage` は TS にしかできず、時刻を渡す口が増えるだけなので、時機は TS の純粋な関数（`isPreviewPublishDue`）と小さな送り手にした
- E2E（Playwright）に下見のテストを足す: 下見は 100 万点を超える入力でしか出ない。`scripts/make-test-las.ts` は点の数だけ引数を `Math.min(...)` に渡すので 100 万点では使えず、CI の時間も延びる。代わりに Worker を読み込む vitest と、実データでの撮影にした

#### 構成の負債（直していない）

- `crates/pcv-wasm` のテストは CI で走らない（ルートの `Cargo.toml` の `exclude`、`ci.yml` は `cargo test --workspace` だけ）。AC-2 のテストは手元でしか効かない。CI に `cargo test --manifest-path crates/pcv-wasm/Cargo.toml` を足すのを勧める（`ci.yml` はこのタスクの範囲の外）
- `crates/pcv-wasm` の `cargo clippy` は、`web_time::Instant::now` をネイティブでは `std::time::Instant::now` として `clippy.toml` の禁止に当てる（前からある `dtm.rs`・`extract.rs` と同じ）。`check:all` の clippy はワークスペースだけを見るので落ちない
- 後処理の間に下見のノードを読めない（上）

#### 確かめていないこと

- モバイルの実機・モバイルの cap（約 84 万点）でのブラウザの動き
- **順番に読む道をブラウザで通したこと**。`decompressWorkerCountFor`（`src/datasource/decompress-partition.ts:34`）は 50 万点以上で `hardwareConcurrency` が 2 以上なら並べて読む道を選ぶので、撮影と計測（`beer.laz`・渋谷の 1 枚、このマシンは論理コア 20）は全部、並べて読む道だった（コードから推定。どちらの道を通ったかは記録していない）。順番に読む道は、Rust のテストと `copc-worker-preview.test.ts` だけで確かめた
- Worker の wasm の線形メモリの増え方（ブラウザで測っていない）
- 下見ありの変換時間が「+5% 以内」か（undecidable）
- 実 GPU を画面に出したヘッドありのブラウザでの見た目（ヘッドレスの Chromium で WebGPU のアダプターは取れ、点は描かれた）

#### 所有者の確認手順（足したもの）

4. `npm run dev` ではなく `GITHUB_PAGES_BUILD=true npm run build` と `npx vite preview --port <空き> --strictPort` で開くと、途中でファイルを直しても読み直されない
5. `cargo test --manifest-path crates/pcv-wasm/Cargo.toml --test preview_conversion` が通ること（CI では走らない）

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| — | （省いた） | — | 所有者の指示（2026-12-10「トークン消費が激しいので、監査はスキップしてマージしてよいが、慎重に」）で、ループ・再発防止・PR・CI の監査役を起こさなかった |
| メインの確認 | メイン | マージ | 差分（42 ファイル）を読み、関係ない変更・コードのコメント・デバッグの残り・利用者名・データのファイルが無いことを grep で確かめた。手元で `npm run check:all`（全部 OK）、`cargo test --manifest-path crates/pcv-wasm/Cargo.toml --test preview_conversion`（8 passed。順番に読む道と並べて読む道の両方で COPC がバイト単位で同じ、メモリの上限）、`cargo test -p pcv-core --test preview_store`（13 passed）、`check-task-sheet`・`check-adr --base origin/main`（OK）を走らせた。CI の緑を見てマージした |

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件: AC-1〜AC-9 ✓（根拠は実装の記録 R1）。AC-7 の「変換時間 +5% 以内」は `compare-runs.mjs` が undecidable（未確認。PF-1b と同じく、積算の見積もりで見る）
- 実装:
  - 下見の保管庫を `crates/pcv-core/src/conversion_preview.rs` に移し、デスクトップと Web が同じコードを使う
  - `pcv-wasm` の順番に読む道（`feed`）と並べて読む道（`pushSerializedRecords`）の両方から保管庫に点を入れる（`intake.rs`・`preview.rs`）
  - Worker が下見を作って送り、`WebSource.prepareToOpen` が `onPreview` を呼ぶ。cap は `previewPointCapFor`（`min(400 万点, pointBudgetMax/2)`）
  - 保管庫は wasm のヒープの中に置いた（ADR-0024 本文の「外」と違う。理由は ADR の改訂（PF-1d））
  - F15: `webToolsOf` を `web-tools.ts` に分けた。`copc.worker.ts` は 1376 → 1350 行
  - 画面: ヘッドレスの Chromium で、`beer.laz` は 0.83 秒で下見の印と点が出て、変換の後に COPC に切り替わった。渋谷の1枚も 375px・1280px で同じ
- 残件:
  - 順番に読む道をブラウザで通していない（このマシンでは並べて読む道だった）。モバイル（順番に読む道、cap 約 84 万点）は実機で未確認
  - Worker の wasm の線形メモリが下見でどれだけ伸びるか（未測定）
  - 後処理（`finish`）の間は、下見のノードの読み出しが待たされる（デスクトップとの違い）
  - `crates/pcv-wasm` のテストは CI で走らない（PLAN の F21）
