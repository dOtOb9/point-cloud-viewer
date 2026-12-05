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

- 変換時間: どちらの回も、下見ありは下見なしの +5% 以内（中央値で下見ありの方がわずかに短いのは、回ごとのぶれの範囲。1 回目の下見なしのぶれは 31.7〜42.3 秒）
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
