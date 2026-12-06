# PF-1b: デスクトップの単一 LAS/LAZ の変換から「下見の点」を取り出し、画面へ渡す道を作る（Rust と DataSource まで）

- 元: `TaskSheets/ADR-0024-progressive-open.md`（承認 2026-12-03）、`PLAN-2026-11.md` の 9
- PF-1 の分け方: PF-1a（レンダラの口、完了）→ **PF-1b（このシート）** → PF-1c（デスクトップの画面: 仮のレイヤー・切り替え・下見ではツールを使えなくする）→ PF-1d（Web）→ PF-1e（メモリの監視と手放す順）
- 方針:
  - **画面はまだ変わらない**。下見の点を `DataSource` の口まで届けるところまでを作り、画面に描くのは PF-1c
  - 変換の出力（COPC）は変えない
  - コードにコメントを書かない。push しない

## いまの形（メインが読んで確かめたこと、2026-12-05 の main `e67d2a3`）

- 単一の LAS/LAZ のデスクトップの変換は、`src-tauri/src/conversion.rs` の `decide_and_start`（449 行）から呼ばれる。
  中で `pcv_convert::streaming::convert_and_timings`（`crates/pcv-convert/src/streaming.rs` 114 行）を呼ぶ（`conversion.rs` 594 行）
- 点は `BatchedLasPoints`（`streaming.rs` 36 行）の `Iterator::next` で1点ずつ `copc_writer` に渡る。外から点を見る口は無く、`on_progress` は件数しか渡さない
- ノードの形式は `crates/pcv-core/src/node_format.rs` の `encode_node`（1 点 20 B）。デスクトップは `pcv://` のプロトコル（`src-tauri/src/lib.rs` の `handle_pcv_protocol`、82 行）で、`copc_state::read_node_bytes` の結果を返す。
  TS 側は `src/datasource/tauri.ts` の `readNode`（`convertFileSrc(segment, "pcv")`）
- `src-tauri/src/conversion.rs` は 1593 行ある。Rust は `src/code-limits.test.ts` の対象外だが、**新しい処理は新しいモジュールに出し、`conversion.rs` には呼び出しの配線だけを足す**
- ADR-0024 の「下見の持ち方」:
  - ヘッダーの範囲を 16×16 のセルに切る
  - 間引きは、点の通し番号のハッシュの下位ビットで決める（入れ子。`k` を 1 上げると残りの半分を捨てる）
  - 中身が変わったセルは、世代つきの新しいキー（`<位置>@g<世代>`）にする。位置のキーは `positionKey` に入れる（PF-1a のレンダラの約束）
  - 総点数が 100 万点以下の入力は、下見を出さない

## 範囲

触ってよい:
- `crates/pcv-convert/`（下見の点を受ける口と、下見の保管庫。新しいモジュールとテスト）
- `crates/pcv-core/`（要るなら、ノードの形式を作る関数を使うだけ。形式は変えない）
- `src-tauri/src/` の新しいモジュールと、`conversion.rs`・`lib.rs`・`copc_state.rs` への配線
- `src/datasource/tauri.ts`・`DataSource.ts`（下見を受け取る口）とそのテスト
- `scripts/bench/`（計測の道具を足すなら）
- ADR-0024 の末尾の改訂の節
- このシートの記録

触らない:
- `src/app/`・`src/ui/`・`src/state/`・`src/renderer/`（画面と描画は PF-1c）
- Web（`crates/pcv-wasm`・`copc.worker.ts`・`web.ts`。PF-1d）
- `vendor/copc-writer`

## 受け入れ基準

- **AC-1（下見の点を受ける口）** `pcv-convert` に、変換の読み込みの出口で点を見る口（ADR-0024 の `PreviewSink` に当たるもの）を足す。単一 LAS/LAZ の変換（`convert_and_timings` の経路）だけに付ける。
  - 口が無いときの変換は、前と同じ。
  - **同じ入力から作った COPC が、口の有無でバイト単位で同じ**であることを、小さな LAS でテストする（変換の出力を変えないことの固定）。
- **AC-2（下見の保管庫）** 受け取った点を、ADR-0024 の形でためる保管庫を作る。純粋なロジックとしてテストする。
  - ヘッダーの範囲を 16×16 のセルに切り、セルごとにノードの形式（`encode_node`）のバッファを持つ。
  - 間引きは、通し番号のハッシュの下位ビットで決める。
  - 粗くする（`k+1`）と、入れ子で半分を捨てる。
  - 保管庫の点数は上限（cap）を超えない。超えそうになったら粗くする。
  - 中身が変わったセルだけが、世代つきの新しいキー（`cell-<ix>-<iy>@g<世代>`、`positionKey` は `cell-<ix>-<iy>`）になる。古いキーと新しいキーの対（`replacements`）を返す。
  - 総点数が 100 万点以下なら、下見を作らない。
  - テストで確かめること:
    - 入力がいくら大きくても、点数が cap 以下（メモリが入力の点数に比例しない。CLAUDE.md「メモリ」）
    - 入れ子の性質
    - 一様に残る
    - 変わらないセルのキーは変わらない
    - 範囲の外の点や、点が 0 個のセルの扱い
- **AC-3（cap は仮の値）** PF-1e（空きメモリに応じた cap）までの間、デスクトップの cap は固定の値にする。値と理由を記録に書く。ADR-0024 の Web の値「400 万点」を目安とする。
- **AC-4（画面へ渡す道）** デスクトップで、変換の途中の下見を TS へ渡す。
  - 下見の階層（ノードの一覧と `replacements`）は、イベントで送る。送るのは最大 2 回/秒で、間の分は畳む（ADR-0024「状態の流れ」）。
  - 下見のノードの中身は、`pcv://` で読めるようにする。新しいパスの形を足し、既存の COPC のパスと取り違えない。不正なパスは 400 で返す。Rust でテストする。
  - 変換の ID ごとに、下見を持つ。変換が終わったとき・中止したとき・失敗したときに、いつ保管庫を捨てるかを決めて ADR の改訂に書く。PF-1c が COPC へ切り替えるまで読める必要がある。捨てる口も作る。
- **AC-5（DataSource の口）** `DataSource.prepareToOpen` の options に、下見を受け取る口を足す（例: `onPreview?`。中身は、階層と `replacements`、ノードを読む関数）。
  - `TauriSource` はイベントを聞いてこの口を呼ぶ。
  - `WebSource` は何もしない（PF-1d）。
  - 偽の `listen`・`invoke` で、TS のテストを置く（RF-3 の `tauri-progress-events.test.ts` の形）。
  - 画面の側（`src/app/` の `openFiles`）は、まだこの口を渡さない。
- **AC-6（計測。P コアに固定して）** `C:\rust\point-cloud-viewer\data\beer.laz`（66,848,096 点）で、Tauri を使わない形（`pcv-convert` の example か `scripts/bench`）で次の2つを測り、記録に書く。どちらも同じ日・同じ PC で、3 回の中央値を取る。
  - 下見ありの変換時間が、下見なしの +5% 以内であること
  - 変換を始めてから最初の下見の階層ができるまで（ネイティブの目安は 0.5 秒以内）
  - 測ったコマンドと出力を、そのまま書く（CLAUDE.md「正直さ」。`BENCH-measurement-cores.md` の固定のしかた）
- **AC-7（中止・失敗）** 変換を中止したら、下見の受け取りも止まる。失敗しても、下見の保管庫は AC-4 で決めたとおりに扱う。Rust のテストで固定する。
- **AC-8（ADR）**
  - ADR-0024 の末尾に「改訂（PF-1b、日付）」の節を足す。書くのは、口の形・イベントの名前・`pcv://` のパスの形・保管庫を捨てる時期・仮の cap。
  - `npm run check:docs` が通る（行番号を書くなら、`check-adr.mjs --base origin/main` も通す。PLAN の F18）。
- **AC-9**
  - `npm run check:all` が全部 OK。
  - `cargo test -p pcv-convert`・`cargo test -p pcv-tauri` が通る。
  - 配線を足したので `node scripts/wiring-mutations.mjs` を `run_in_background` で走らせ、最後の行を作業報告に貼る。対象は TS のファイル（Rust は対象外なら、そう書く）。
  - `node scripts/check-task-sheet.mjs <base>` の出力を、作業報告に貼る。

## 確かめ方

- 上のテストの名前、`cargo test` と `npm run check:all` の出力、計測のコマンドと出力
- 画面は変わらないので、撮らなくてよい。実機での確認は PF-1c

## 記録

（作業役が足す）

### 実装の記録 R1（作業役、2026-12-05）

#### 何をしたか

- `crates/pcv-convert/src/preview/`（新）
  - `store.rs`: 下見の保管庫 `PreviewStore`。ヘッダーの範囲を 16×16 のセルに切り、セルごとに 20 B の点のレコード（`encode_node` で作り、ヘッダーを除いた部分）と点ごとの間引きの段（1 B）を持つ。読み出し（`read_node`）は `encode_node(&[], …)` のヘッダーに点数を書き入れて前に付ける
  - `mod.rs`: 口 `PreviewSink`（`begin`・`accept`・`end_of_batch`）、何もしない `NoPreview`、口を省ける `Option<S>` の実装、`DESKTOP_PREVIEW_POINT_CAP`
  - `feed.rs`: `PreviewFeed`（`PreviewSink` の実装）。残す点だけを最大 64Ki 点ためて、バッチの終わりに保管庫へ入れる
  - `channel.rs`: `PreviewChannel`（保管庫を `Mutex` で包み、`Condvar` で送るスレッドを起こす）。`run_publisher` が最初の 1 回はすぐ、以後は 500 ms 以上空けて送る。中止の後は送らない
- `crates/pcv-convert/src/streaming.rs`: `BatchedLasPoints` に口を持たせ、`convert_and_timings_with_preview` を足した。`convert_and_timings` は `NoPreview` で呼ぶだけ
- `src-tauri/src/conversion_preview.rs`（新）: 変換の ID ごとの保管庫 `PreviewState`、変換 1 回ぶんの `PreviewSession`（送るスレッドを起こし、終わりで止める。`Drop` でも止める）、イベントの形 `PreviewEvent`、`pcv://preview/<ID>/<キー>` の読み取り `parse_preview_path`、コマンド `discard_preview`
- `src-tauri/src/conversion.rs`（配線だけ）: `EVENT_PREVIEW`、`Converting { conversion_id }`、`decide_and_start` で ID を決めて `run_conversion_thread` に渡す、`run_conversion_thread` の LAS/LAZ の枝で `start_preview_session` → `convert_and_timings_with_preview` → `finish`、`emit_preview`、表 `EMIT_SITES` に `("emit_preview", "EVENT_PREVIEW")`。触った `decide_and_start`・`start_multi_las_conversion` の `ConversionState` の `expect` を `map_err(…)?` に直した（ADR-0015）
- `src-tauri/src/lib.rs`（配線だけ）: `PreviewState` の `manage`、`discard_preview` の登録、`handle_pcv_protocol` の先頭で下見のパスを分ける `handle_preview_node_request`、応答を決める `preview_node_response`、panic を 500 にする `read_preview_node_catching_panic`
- `src/datasource/`: `DataSource.ts` に `PreviewNodeInfo`・`PreviewNodeReplacement`・`ConversionPreview` と `PrepareOptions.onPreview`、`conversion-preview.ts`（新。イベントの形を `ConversionPreview` に直す `toConversionPreview` と、ID が分かる前に届いた下見を持っておく `createPreviewRelay`）、`tauri.ts`（`onConversionPreview`・`watchPreviews`・`fetchPcvNode`）、`tauri-protocol.ts`（`buildPreviewNodeRequestPath`）、`conversion-dto.ts`（`conversionId`）
- `crates/pcv-convert/examples/preview_bench.rs`（新）: AC-6 の計測
- ADR-0024 の末尾に「改訂（PF-1b）」、ADR-0025 の表の行番号の直し

#### 受け入れ基準ごとの根拠

| AC | 満たしたこと | 根拠（テスト・ファイル） |
|---|---|---|
| AC-1 | 口を `convert_and_timings_with_preview` にだけ付け、口が無いときは `NoPreview` で前と同じ。口の有無で COPC がバイト単位で同じ | `crates/pcv-convert/tests/preview_conversion.rs` の `the_copc_is_byte_for_byte_the_same_with_and_without_the_preview_feed`（105 万点の LAS。保管庫に点が入ったことも確かめる）、`the_preview_sink_sees_every_point_once_in_reading_order` |
| AC-2 | 保管庫 | `crates/pcv-convert/tests/preview_store.rs` の 13 件: cap 以下 `never_holds_more_points_than_the_cap_however_many_points_come_in`（宣言 110 万点に 300 万点を流す）、入れ子 `coarsening_keeps_a_nested_half_of_the_points`、一様 `keeps_points_evenly_across_the_cells_for_input_in_scan_order`、キーが変わらない `keeps_the_key_of_a_cell_whose_points_did_not_change`、範囲の外 `points_outside_the_header_bounds_go_to_the_edge_cells_and_widen_their_bounds`、点が 0 個のセル `a_cell_that_loses_all_its_points_leaves_the_hierarchy_and_empty_cells_never_appear`、100 万点以下 `makes_no_preview_for_one_million_points_or_fewer`、形式 `a_node_reads_as_encode_node_of_its_points_with_the_cell_corner_as_origin`、ほか。手元にためる量の上限は `crates/pcv-convert/tests/preview_feed.rs` の `holds_at_most_the_pending_limit_between_batch_ends` |
| AC-3 | 仮の cap は 400 万点（`DESKTOP_PREVIEW_POINT_CAP`）。理由は下の「cap の値」 | `crates/pcv-convert/src/preview/mod.rs` |
| AC-4 | イベント `conversion-preview`（最大 2 回/秒、間は畳む）、`pcv://preview/<ID>/<キー>`（不正は 400）、変換の ID ごとの保管庫と捨てる口 | `crates/pcv-convert/tests/preview_channel.rs` の `updates_are_an_interval_apart_and_fold_the_changes_in_between`・`the_first_update_goes_out_as_soon_as_points_arrive`・`closing_still_sends_the_changes_made_since_the_last_update`、`src-tauri/src/conversion_preview.rs` の tests（`sends_the_preview_on_the_conversion_id_it_belongs_to`・`keeps_the_preview_readable_after_the_conversion_ends_until_it_is_discarded`・`a_new_conversion_drops_ended_previews_beyond_the_one_most_recent`・`parses_a_preview_node_path_plain_and_as_convert_file_src_encodes_it`・`leaves_copc_node_paths_to_the_copc_parser`・`rejects_a_malformed_preview_path`）、`src-tauri/src/lib.rs` の `the_copc_parser_never_takes_a_preview_path_for_a_node`・`answers_a_preview_node_read_with_the_status_for_its_result`、`conversion.rs` の `every_emit_site_sends_the_event_listed_for_its_function` |
| AC-5 | `PrepareOptions.onPreview`、`TauriSource` がイベントを聞いて渡す。`WebSource` は読まない。`openFiles` は渡さない | `src/datasource/tauri-preview-events.test.ts`（偽の `listen`・`invoke`。10 件）、`src/datasource/conversion-preview.test.ts`（4 件）、`src/datasource/adr-0024-preview-shape.test.ts`。`git grep -n onPreview -- src/app src/ui src/state src/datasource/web.ts` は 0 行 |
| AC-6 | 下の「計測」 | `crates/pcv-convert/examples/preview_bench.rs`、`scripts/bench/run-native.ps1` |
| AC-7 | 中止したら受け取りと送るのが止まる。失敗・中止でも保管庫は捨てず読める | `crates/pcv-convert/tests/preview_conversion.rs` の `cancelling_stops_the_preview_and_no_update_goes_out_afterwards`（実際の変換を 60 万点で中止）、`preview_channel.rs` の `nothing_is_received_or_sent_after_the_conversion_is_cancelled`・`the_store_stays_readable_after_the_channel_is_closed`、`preview_feed.rs` の `stops_receiving_once_the_conversion_is_cancelled`、`conversion_preview.rs` の `keeps_a_cancelled_preview_readable_and_sends_nothing_after_the_cancel`・`a_session_dropped_without_finishing_stops_its_publisher_and_counts_as_ended` |
| AC-8 | ADR-0024 の改訂（PF-1b）。`npm run check:docs` と `node scripts/check-adr.mjs --base origin/main` が通る | 下の「実行したコマンド」 |
| AC-9 | 下の「実行したコマンド」 | |

#### 決めたことと、採らなかった案

- **口の置き場所**: 点を 1 つ渡すたびに `accept` を呼ぶ形にした（`LasPointRecord` を作った直後）。バッチ（`las::Point` の `VecDeque`）ごとに渡す案は、口の型が `las` の内部の形に縛られ、PF-2 の複数 LAS（別の読み手）で同じ口を使えないので採らなかった。1 点ごとの費用は、通し番号のハッシュを 1 回計算して段を比べるだけ（下の計測で +5% に収まるかを見た）
- **保管庫の持ち方**: セルごとに 20 B のレコードを後ろへ足すだけにし、送った世代のキーは「送ったときの点数まで」を返す。これで、前の世代の中身を別に持たずに「同じキーの中身は変えない」を守れる。間引きで点が抜けたセルは、送った世代のキーを 409 にする。前の世代のバッファを別に持つ案は、メモリが最大 2 倍になるので採らなかった
- **送り方**: 送るのは別のスレッド（`run_publisher`）にした。変換のスレッドで「500 ms 経ったら送る」とする案は、読み込みの最後の変化が次のバッチまで送られない（最後のバッチの後はもう呼ばれない）ので採らなかった。別のスレッドなら、最後の変化も間隔を守って送れる
- **変換の ID**: Rust が決め、`Converting` で返す。TS は ID が分かるまでに届いた下見を持っておく（`createPreviewRelay`）。TS が ID を決めて渡す案は、Tauri のコマンドの引数を増やすうえ、同時に走った古い変換の下見と見分けるのに結局 Rust の側の ID が要るので採らなかった
- **`positionKey`**: `HierarchyNodeInfo` に移さず、`PreviewNodeInfo` に置いた（COPC の道を変えないため。ADR-0024 の改訂）
- **cap の値**（AC-3）: 400 万点。ADR-0024 の Web の値に合わせた。保管庫は 1 点 21 B なので約 84 MB。デスクトップの上限の式（`pointBudgetMax` の 1/2、約 1,342 万点）より小さく、平らな 16×16 の階層で全部を描いても点予算の半分に収まる。PF-1e で空きメモリの式に置き換える
- **保管庫を捨てる時期**（AC-4）: 変換が終わっても・失敗しても・中止しても捨てない。`discard_preview` を呼んだとき、または新しい変換を始めたときに、終わった下見のうち新しい 1 つより古いものを捨てる（ADR-0024 の改訂）

#### 配線の変異（`wiring-mutations.mjs`）

TS のファイルが対象（Rust は対象外。スクリプトは TypeScript の行だけを見る）。Rust の配線は、表 `EMIT_SITES` と上の Rust のテストで見る。

1 回目（`bb4dcf5` の前、`6f38e59` の作業ツリー）: `22 mutations, 4 survived`。
- `tauri.ts` の `if (!isTauriEnvironment()) return NOOP_UNLISTEN;`（`onConversionPreview`）→ "does not listen to previews outside Tauri" を足した
- `tauri.ts` の `throw new Error(errorMessageFromBackend || …)`（`fetchPcvNode`。`readNode` から移した行）→ "passes on the backend's message when a preview node cannot be read" を足した
- `tauri.ts` の `fetchPcvNode(buildNodeRequestPath(cloudId, key), key)` → "still reads a COPC node from pcv://<generation>/<key>" を足した
- `conversion-dto.ts` の `| { kind: "converting"; conversion_id?: number };` は、複数行の型の宣言の 1 行で、消しても vitest は型を見ないので落ちない。消すと `toConversionOutcome` の `case "converting"` が型の誤りになり、`npm run typecheck` が落ちる（振る舞いの配線ではない）

2 回目（`bb4dcf5` でテストを足した後、`eb1f394` の作業ツリー）: `22 mutations, 1 survived`。残ったのは上の `conversion-dto.ts` の型の 1 行だけ（`node scripts/wiring-mutations.mjs e1affba src/datasource/tauri.ts src/datasource/conversion-preview.ts src/datasource/conversion-dto.ts src/datasource/tauri-protocol.ts --tests src/datasource`）。この行を一時的に消して `npx tsc --noEmit` を走らせ、`src/datasource/conversion-dto.ts(33,10): error TS2678: Type '"converting"' is not comparable to …` などで落ちることを確かめた（戻した）

#### 計測（AC-6）

同じ日（2026-12-05）・同じ PC（i5-14600K）で、`scripts/bench/run-native.ps1`（起動直後に `ProcessorAffinity = 0xFFF`）を通して、下見なし（`without`）と下見あり（`with`）を交互に 3 回ずつ走らせた。example はリリースでビルドした `crates/pcv-convert/examples/preview_bench.rs`。`with` は `PreviewFeed`（cap 400 万点）と、別のスレッドの `run_publisher`（500 ms）を本番と同じに回し、送る代わりに時刻と点数を記録する。一時フォルダは `C:\Users\<利用者名>\AppData\Local\Temp\claude\…\scratchpad\spill`。

コマンド（スクリプトの中身。`$S` は上の scratchpad）:

```powershell
foreach ($round in 1..3) {
  foreach ($mode in @("without", "with")) {
    $tag = "$mode-$round"
    $copc = "$S\spill\$tag.copc.laz"
    & C:\workspace\pcv-wt-PF-1b\scripts\bench\run-native.ps1 -Exe $exe -ArgLine "$mode C:\rust\point-cloud-viewer\data\beer.laz $copc $S\spill" -Tag $tag -OutDir $out -TempDir "$S\spill"
    Get-Content "$out\$tag.stdout"
    Remove-Item $copc -ErrorAction SilentlyContinue
  }
}
```

2 回まわした。1 回目（`5339f23` のコードと、後に `f0ebee4` でコミットした example。走らせている間、ファイルを書いただけで、ビルドやテストは走らせていない）の出力:

```
RESULT tag=without-1 wall_s=38.1 peak_private_mib=410 min_free_gb=245.7
mode              : without
wall (s)          : 37.861
stage total (s)   : 31.430
RESULT tag=with-1 wall_s=40.6 peak_private_mib=449 min_free_gb=244.7
mode              : with
wall (s)          : 40.402
stage total (s)   : 33.923
first preview (s) : 0.251
first nodes       : 12
updates           : 51
last points       : 2088980
RESULT tag=without-2 wall_s=42.9 peak_private_mib=432 min_free_gb=244.9
mode              : without
wall (s)          : 42.343
stage total (s)   : 36.298
RESULT tag=with-2 wall_s=37.1 peak_private_mib=553 min_free_gb=244.2
mode              : with
wall (s)          : 36.671
stage total (s)   : 31.635
first preview (s) : 0.259
first nodes       : 12
updates           : 45
last points       : 2088980
RESULT tag=without-3 wall_s=31.8 peak_private_mib=476 min_free_gb=252.2
mode              : without
wall (s)          : 31.661
stage total (s)   : 27.156
RESULT tag=with-3 wall_s=37.2 peak_private_mib=475 min_free_gb=251.6
mode              : with
wall (s)          : 36.987
stage total (s)   : 32.750
first preview (s) : 0.269
first nodes       : 12
updates           : 40
last points       : 2088980
```

1 回目は回ごとのぶれが大きかった（下見なしで 31.7〜42.3 秒）ので、`eb1f394` のコードでもう 1 回まわした（2 回目。走らせている間、ビルドやテストは走らせていない）:

```
RESULT tag=without-1 wall_s=48.1 peak_private_mib=484 min_free_gb=251.8
mode              : without
wall (s)          : 47.930
stage total (s)   : 40.530
RESULT tag=with-1 wall_s=48.4 peak_private_mib=510 min_free_gb=251.5
mode              : with
wall (s)          : 48.221
stage total (s)   : 40.685
first preview (s) : 0.242
first nodes       : 12
updates           : 58
last points       : 2088980
RESULT tag=without-2 wall_s=49.5 peak_private_mib=531 min_free_gb=250.6
mode              : without
wall (s)          : 49.486
stage total (s)   : 41.238
RESULT tag=with-2 wall_s=48.3 peak_private_mib=494 min_free_gb=250.8
mode              : with
wall (s)          : 47.553
stage total (s)   : 39.923
first preview (s) : 0.260
first nodes       : 12
updates           : 58
last points       : 2088980
RESULT tag=without-3 wall_s=49.3 peak_private_mib=378 min_free_gb=250.0
mode              : without
wall (s)          : 47.331
stage total (s)   : 39.197
RESULT tag=with-3 wall_s=47.2 peak_private_mib=427 min_free_gb=250.4
mode              : with
wall (s)          : 46.954
stage total (s)   : 39.503
first preview (s) : 0.263
first nodes       : 12
updates           : 59
last points       : 2088980
```

まとめ（example の `wall (s)` の 3 回の中央値。上の出力から写した）:

| | 下見なし | 下見あり | 差 | 最初の下見（3 回の中央値・最大） |
|---|---|---|---|---|
| 1 回目 | 37.861 秒 | 36.987 秒 | −2.3% | 0.259 秒・0.269 秒 |
| 2 回目 | 47.930 秒 | 47.553 秒 | −0.8% | 0.260 秒・0.263 秒 |

- 変換時間: ~~どちらの回も、下見ありは下見なしの +5% 以内~~（**R2 で取り下げた**。ぶれが閾値より大きく、この計測からは言えない。下の「実装の記録 R2」の F-2）。中央値の差は −2.3%・−0.8%。1 回目の下見なしのぶれは 31.7〜42.3 秒
- 最初の下見の階層ができるまで（変換を始めてから、`run_publisher` が最初の階層を作るまで）: 0.242〜0.269 秒で、目安の 0.5 秒以内。最初の階層は 12 セル（`beer.laz` は走査の順に並んでいて、最初の 1Mi 点が範囲の一部にしか無いため）
- 下見の最終の点数は 2,088,980 点（cap 400 万点、`k = 5`。66,848,096 ÷ 32 の見込みと合う）。送った回数は 40〜59 回
- private のピーク（`run-native.ps1` の `peak_private_mib`）は、下見なし 378〜531 MiB、下見あり 427〜553 MiB で、回ごとのぶれ（下見なしだけで 150 MiB 幅）より差が小さく、この計測からは下見の増分を言えない（未測定として残す。見込みは 2,088,980 点 × 21 B ≈ 42 MiB）
- 2 回目は 1 回目より全体が約 10 秒遅い。BENCH-first-open の 30.3 秒とも違う。原因は調べていない（同じ回の中で交互に走らせたので、下見あり・なしの比べには効かない、と推定）

#### 実行したコマンド（`eb1f394` の後、記録だけを足した作業ツリーで）

- `npm run check:all`: typecheck・lint・check:circular・check:docs・check:comments・check:wasm-paths・vitest・cargo fmt (workspace)・cargo clippy (workspace)・cargo fmt (vendor/copc-writer) がすべて OK
- `npx vitest run`: `Test Files  134 passed (134)`、`Tests  1804 passed | 40 skipped (1844)`
- `cargo test -p pcv-convert`: 全部 ok（lib 100、`preview_channel` 7、`preview_conversion` 3、`preview_feed` 3、`preview_store` 13、ほか既存）
- `cargo test -p pcv-tauri`: `test result: ok. 43 passed`
- `npm run check:docs`・`node scripts/check-adr.mjs --base origin/main`: `ADRs OK (2 checked)`

#### 確かめていないこと

- 下見の private メモリのピークの増分。`run-native.ps1` の `peak_private_mib` は回ごとのぶれ（下見なしだけで 150 MiB 幅）が大きく、増分を言えなかった。未測定（見込みは 2,088,980 点 × 21 B ≈ 42 MiB。推定）
- Tauri のアプリそのもので、イベントが TS に届き、`pcv://preview/…` が読めること（Rust の単体テストと、偽の `listen`・`fetch` の TS のテストだけ。画面の側が `onPreview` を渡すのは PF-1c なので、今のアプリでは誰も聞かない）。未確認
- 下見を画面に描いたときの見た目・fps（PF-1c）。未確認
- 下見の色の深さ（8 bit／16 bit）を最初のバッチで決めるので、COPC（根のノードで決める）と判定が分かれる入力がありうる。そういう入力は試していない。未確認
- `pcv://` の読み出しと変換のスレッドが保管庫の `Mutex` を取り合うことで、どちらかが遅くなるか（読み出しは計測の example では起きない）。未測定
- Android（`content://` の入力）での下見。コードの道は同じ（`decide_and_start` を通る）が、実機は未確認

#### 所有者が確かめる手順

1. `cargo test -p pcv-convert --test preview_store --test preview_channel --test preview_feed --test preview_conversion` と `cargo test -p pcv-tauri` が通ること（`CARGO_TARGET_DIR` は任意）
2. `npx vitest run src/datasource/tauri-preview-events.test.ts src/datasource/conversion-preview.test.ts src/datasource/adr-0024-preview-shape.test.ts`（`C:\` の大文字から）が通ること
3. `cargo run --release -p pcv-convert --example preview_bench -- with C:\rust\point-cloud-viewer\data\beer.laz <出力>.copc.laz <一時フォルダ>` で `first preview (s)` が 0.5 秒前後、`last points` が 400 万以下であること（P コアに固定するなら `scripts/bench/run-native.ps1` を使う）
4. 画面は変わらない（PF-1c まで、誰も `onPreview` を渡さない）。いつもの LAS/LAZ を開いて、変換と表示が前と同じであること（未確認）

### 実装の記録 R2（作業役、2026-12-05。監査 R1 の指摘への対応）

| 指摘 | 対応 | コミット | 根拠（テスト・コマンド） |
|---|---|---|---|
| F-1 [must] 変換の完了が下見のせいで最大 0.5 秒遅れる | 直した。送るかどうかの判定を純粋な関数 `next_publisher_step` に出し、`close` の後は間隔を待たずにすぐ送って止まる。最後の下見が `conversion-done` より先に届く順は変えていない（`finish` が送るスレッドを待ってから終わりのイベントを送る）。「最大 2 回/秒」の例外として ADR-0024 の改訂（PF-1b）に書いた | `18b6df8` | 監査役の赤のテスト `preview_audit_red.rs` の `closing_right_after_an_update_does_not_hold_the_conversion_for_the_publish_interval`（弱めずにコミット）。`preview_channel.rs` の `the_publisher_sends_the_last_changes_at_once_when_closed_and_then_stops`・`the_publisher_waits_out_the_interval_while_the_conversion_runs`・`the_publisher_stops_on_cancel_whatever_else_holds`。`next_publisher_step` の close の枝を一時的に消すと、赤のテストが落ちることを確かめた（戻した）。既存の `updates_are_an_interval_apart_and_fold_the_changes_in_between` は、close の後の最後の 1 回を間隔の確かめから外した（F-1 の例外どおり） |
| F-2 [must] AC-6 の「+5% 以内」はこの計測から言えない | R1 の記録の「+5% 以内」を取り下げ、記録と ADR に「未確認（ぶれが閾値より大きい）」と書き、監査役の数値も並べた（下）。ぶれの小さい量として、下見の処理にかかった時間を積算する example（`preview_cost_bench`）を足して測った | 下の「コミット（R2）」 | 下の「計測 R2」 |
| F-3 [should] 中止の直前の間引きで、画面が持つ階層のキーが読めなくなる | 直した。間引きで送った世代の点が抜けるセルは、抜く直前に送った世代のバッファを写して持ち、次にそのセルを送るまでその写しを返す。**メインの決定（中止の前の変化を中止の後も 1 回送る）とは違う形**にした: 赤のテストは中止の後に何も送らないこと（`assert!(sent_after_cancel.is_empty())`）も求めていて、送る形ではこのテストが落ちるため。送らずに、最後に送ったキーが読めるようにした（AC-7 の「中止したら受け取りも止まる」とも合う）。メインの判断を仰ぎたい | `51a69e8` | 赤のテスト `every_key_of_the_last_update_sent_before_a_cancel_stays_readable`（弱めずにコミット）。写しを作る行（`retire_published_content`）を一時的に消すと、このテストが落ちることを確かめた（戻した）。自分の R1 のテスト `coarsening_gives_the_thinned_cells_new_keys_and_retires_the_old_content` は、間引いた直後に 409 になることを確かめていたので、`…_and_keeps_the_sent_content_until_the_next_update`（次に送るまで同じ中身が読め、送った後は 409）に直した |
| F-4 [should] 読み出しが錠を握ったままセルを写す | メインの決定どおり直さない。ADR-0024 の改訂に「構成の負債」として書いた（16×16 の格子では 1 セルの点数に上限が無いこと、読み出しが錠を握ること、PF-1c で読み出しの時間と fps を測ること） | ADR のコミット | — |
| F-5 [nit] 間引いた後に容量が返らない | 直した。間引いたセルで `shrink_to_fit` する。抱えるバイトの上限を `retained_bytes` で確かめるようにした（cap × (3 × 21 B) ＋ 小さなヘッダー。F-3 の写しを含む） | `51a69e8` | `never_holds_more_points_than_the_cap_however_many_points_come_in` |
| F-6 [nit] バイト比較が色ありの非圧縮 LAS だけ | 直した。色の無い LAS（形式 0）と LAZ でも 1 回ずつ比べる。書いたファイルが本当に圧縮・色なしであることも読み直して確かめる | `dfbc0c4` | `the_copc_of_a_las_without_color_is_byte_for_byte_the_same_with_and_without_the_preview_feed`・`the_copc_of_a_laz_is_byte_for_byte_the_same_with_and_without_the_preview_feed` |
| F-7 [nit] ADR-0025 の `tauri.ts:138` | 直した（140） | ADR-0025 のコミット | `npm run check:docs` |
| F-8 [nit] 空の下見が前の大きな下見を押し出す | 直した。終わった下見のうち保管庫を持つものだけを数えて新しい 1 つを残し、保管庫を持たない終わった下見は捨てる。送るスレッドを起こしてから登録する（起こせなければ登録しない） | `b437ad3` | `conversion_preview.rs` の `a_conversion_without_a_preview_does_not_push_out_the_preview_still_held`。数え方を前の形（保管庫の有無を見ない）に一時的に戻すと落ちることを確かめた（戻した） |
| 構成の負債（監査役の勧め） | 受けた。`run_publisher` の判定を `next_publisher_step` に出した（F-1） | `18b6df8` | 上の F-1 |

`run_publisher` は、下見を作るのにかかった時間（`publish` の時間の合計）を返すようにした（計測用。本番の呼び出しは使わない）。
`publish` の後に中止に気づいても、作り終えた 1 回は送る（作った後に送らないと、画面の階層と、写しを捨てた保管庫が食い違うため。中止と同じ瞬間の競合で、作り始める前の中止なら送らない）。

#### 計測 R2（F-2）

変換時間の差（下見あり − 下見なし）は、ぶれが閾値より大きく決まらなかった。**AC-6 の「+5% 以内」は未確認**。並べると:

| 計測 | 下見なしの中央値 | 下見ありの中央値 | 差 | 下見なしの 3 回の幅 |
|---|---|---|---|---|
| 作業役 1 回目（R1） | 37.861 秒 | 36.987 秒 | −2.3% | 31.661〜42.343 秒 |
| 作業役 2 回目（R1） | 47.930 秒 | 47.553 秒 | −0.8% | 47.331〜49.486 秒 |
| 監査役（`C:\Users\<利用者名>\AppData\Local\Temp\claude\…\scratchpad\bench-out.txt`） | 45.765 秒 | 50.978 秒 | +11.4% | 43.135〜54.520 秒 |

監査役の出力（`wall (s)`）: 下見なし 45.765・43.135・54.520 秒、下見あり 44.573・52.932・50.978 秒、最初の下見 0.233・0.243・0.253 秒。

ぶれの小さい量として、下見の処理にかかった時間を積算した。`crates/pcv-convert/examples/preview_cost_bench.rs` は、`beer.laz` を 1Mi 点ずつ読んで `LasPointRecord` にし（ここは測らない）、そのバッチを `PreviewFeed` に通す時間（`accept` を 1Mi 回と `end_of_batch`）だけを積算する。送るスレッドは本番と同じ `run_publisher`（500 ms）で回し、その `publish` の時間の合計を返させる。

コマンド（P コア固定。`$S` は scratchpad）:

```powershell
foreach ($round in 1..3) {
  $tag = "cost-$round"
  & C:\workspace\pcv-wt-PF-1b\scripts\bench\run-native.ps1 -Exe "$S\cost\preview_cost_bench.exe" -ArgLine "C:\rust\point-cloud-viewer\data\beer.laz" -Tag $tag -OutDir "$S\cost"
  Get-Content "$S\cost\$tag.stdout"
}
```

出力:

```
RESULT tag=cost-1 wall_s=10.2 peak_private_mib=291 min_free_gb=256.2
points            : 66848096
wall (s)          : 10.094
feed (s)          : 0.440
publish (s)       : 0.002
stored points     : 2088980
RESULT tag=cost-2 wall_s=10.5 peak_private_mib=248 min_free_gb=256.2
points            : 66848096
wall (s)          : 10.422
feed (s)          : 0.438
publish (s)       : 0.002
stored points     : 2088980
RESULT tag=cost-3 wall_s=10.7 peak_private_mib=291 min_free_gb=256.2
points            : 66848096
wall (s)          : 10.631
feed (s)          : 0.460
publish (s)       : 0.003
stored points     : 2088980
```

- 下見の処理は、読み込みのスレッドで 0.438〜0.460 秒（3 回の幅は 5%）、送るスレッドで 0.002〜0.003 秒
- 同じ日の下見なしの変換（作業役・監査役の 9 回で 31.661〜54.520 秒）に対して 0.8〜1.5%。読み込みのスレッドで順に足されるとみなした見積もり（推定）で、変換時間の差を直接測ったものではない。変換の中では、`accept` は 1Mi 点ずつではなく 1 点ずつ他の処理と混ざって呼ばれるので、キャッシュの効き方が違いうる（未確認）
- 最初の下見の階層ができるまで: 作業役 6 回と監査役 3 回で 0.233〜0.269 秒。目安の 0.5 秒以内

#### コミット（R2）

- `51a69e8` 🐛 fix: 間引きで中身が変わったセルの、送った世代の中身を次に送るまで写しで持ち、間引いた後に容量を返す（F-3・F-5）
- `18b6df8` 🐛 fix: 変換が終わったら、最後の下見を間隔を待たずにすぐ送り、conversion-done を遅らせない（F-1。赤のテストを含む）
- `b437ad3` 🐛 fix: 下見を作らなかった変換や、送るスレッドを起こせなかった変換が、前の下見を押し出さないようにする（F-8）
- `dfbc0c4` ✅ test: 口の有無で COPC が同じことを、色の無い LAS と LAZ でも確かめる（F-6）
- ADR-0025 の行番号（F-7）、`preview_cost_bench`（F-2）、ADR-0024 の改訂の直し（F-1〜F-4・F-8）、この記録

### 実装の記録 R3（作業役、2026-12-06。PR・CI の監査 R1 への対応）

- F-1 [should] 直した: 時間に頼るテストが、負荷のある機械で落ちた（監査役が別の cargo test を同時に走らせると 20 回中 16 回落ちた。送るスレッドが起きるまでの遅れを 100 ms の壁時計で測っていたため）。
  - `PreviewSession::start_with_interval` を足し、送る間隔を渡せるようにした（`start` は `PREVIEW_PUBLISH_INTERVAL` で呼ぶだけ。`PreviewChannel::run_publisher` は前から間隔を受ける）
  - `src-tauri/src/conversion_preview.rs` の `finishing_right_after_an_update_sends_the_last_changes_without_waiting_for_the_interval` は、間隔 30 秒、上限 5 秒にした
  - 監査役の赤のテスト `preview_audit_red.rs` の `closing_right_after_an_update_does_not_hold_the_conversion_for_the_publish_interval` も、間隔 30 秒、上限 5 秒にした（中身の意味「close の後に間隔を待たない」は変えず、測り方だけを変えた。`every_key_of_the_last_update_sent_before_a_cancel_stays_readable` も同じ送るスレッドを使うので間隔 30 秒になるが、確かめる中身は変わらない）
  - `next_publisher_step` の close の枝を一時的に消すと、2 件とも落ちることを確かめた（`finishing held the conversion for 29.9131538s`・`closing held the caller for 30.0162643s`。戻した）
  - 負荷の下で: `streaming_conversion` のテストの実行ファイル（`--test-threads=8`）を裏で繰り返し走らせながら、2 件をそれぞれ 10 回ずつ走らせ、`passed 20 failed 0` だった（裏の負荷は 20 回の間ずっと動いていた）
- nit F-2: 「確かめていないこと」に、下見の private メモリのピークの増分が未測定（見込み約 42 MiB）であることを足した（計測の節には書いてあったが、この一覧には無かった）
- nit F-3: メインが監査の記録に書くので、作業役は書いていない

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | CHANGES_REQUESTED | F-1 [must] 変換の完了（`conversion-done`）が、下見の最後の1回の送る間隔のせいで最大 0.5 秒遅れた（赤のテスト）。F-2 [must] 変換時間のぶれ（10〜30%）が閾値より大きいのに「+5% 以内」と書いた（監査役の再計測は +11.4%）。F-3 [should] 間引きと中止が重なると、画面が持つ最後の階層のキーが読めなくなった（赤のテスト）。F-4 [should] 読み出しが錠を握ったまま写す・1セルの点数に上限が無い。nit 4 件 |
| R2 | ループ | APPROVE | F-1〜F-3 と nit は直った。F-3 は、メインの最初の案（中止の後も1回送る）でなく「送った世代を写しで次に送るまで読めるようにする」形で直した。赤のテストが中止の後に送らないことも求めていたため、メインが受け入れた。F-4 はメインの決定で直さず、ADR-0024 に構成の負債として書いた |
| RP R1 | ループ | APPROVE | `finish` に時間の上限をかけるテスト、種から決まる 200 通りの並びのテスト、`scripts/bench/compare-runs.mjs`（回の幅が閾値を超えたら `undecidable`）、AGENTS.md に3項。元の誤りに戻すと落ちることを監査役が確かめた |
| PR R1 | PR・CI | APPROVE | CI run 47513725055 は緑（警告・skip は main と同じ。Rust のテストは CI の構成どおり windows-latest で走った）。F-1 [should] 100 ms の壁時計のテストが、負荷のある機械で 20 回中 16 回落ちた → 作業役が R3 で、間隔を渡せる口を作り、間隔 30 秒・上限 5 秒で測る形に直した（負荷の下で 20/20 緑、close の枝を消すと 2 件とも約 30 秒で落ちる）。この直しはテストの測り方だけなので、PR・CI の監査役には戻さず、CI の緑を見てマージした（メインの判断）。F-2・F-3 [nit] |

決着（メインが記す）:

- 実装の記録 R2 の F-3「メインの判断を仰ぎたい」: メインは作業役の形（送った世代を写しで読めるようにし、中止の後は送らない）を受け入れた（2026-12-05）
- AC-6「下見ありの変換時間は +5% 以内」: 変換時間のぶれが閾値より大きく、未確認（`compare-runs.mjs` は `undecidable`）。下見の処理の積算（`beer.laz` で 0.44〜0.46 秒、変換の 0.8〜1.5%。推定）で**良しとする、と所有者が 2026-12-06 に決めた**。実際の影響は PF-1c で画面と一緒に使って見る

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件:
  - AC-1・AC-2・AC-3・AC-4・AC-5・AC-7・AC-8・AC-9 ✓（根拠は実装の記録 R1〜R3）
  - AC-6 は上の決着のとおり（未確認のまま、所有者の決定で良しとした）
- 実装:
  - `crates/pcv-convert/src/preview/`（`store.rs`・`feed.rs`・`channel.rs`）
  - `src-tauri/src/conversion_preview.rs`
  - `src/datasource/conversion-preview.ts`
  - 下見の口は `convert_and_timings_with_preview` だけ。口の有無で COPC はバイト単位で同じ（色あり・色なし・LAZ）
  - cap は 400 万点の固定（PF-1e で空きメモリの式に）
  - イベント `conversion-preview`（間隔 500 ms 以上、終わりの1回はすぐ）と `pcv://preview/<ID>/cell-x-y@gN`
  - `PrepareOptions.onPreview`（`src/app` はまだ渡さない。画面は変わらない）
- 残件:
  - 実機（Tauri のアプリそのもので、イベントが届くこと・`pcv://preview` が読めること、Android）は未確認
  - PF-1c で測る: 下見の見た目と fps、読み出しの錠と1セルの点数の上限（構成の負債）
  - 未確認: 16 bit の色の判定が COPC と分かれる入力、下見の private メモリのピークの増分（見込み約 42 MiB、推定）
