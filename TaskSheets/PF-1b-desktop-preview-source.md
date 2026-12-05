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
