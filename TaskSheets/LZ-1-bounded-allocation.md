# LZ-1: おかしい点群を読んでも、メモリの確保でアプリを終了させない

- 日付: 2026-12-29
- 状態: 着手（2026-12-29）
- 関係: [エラー処理（ADR-0015）](./ADR-0015-error-handling-incremental.md)、[案件ファイル（ADR-0026）](./ADR-0026-project-file.md)、案件の中の名前（PJ-3a、PR #25）

## 目的

圧縮データがおかしい COPC を読むと、約 4 GiB のメモリを確保しようとして、プロセスが終了することがある。panic ではないので `catch_unwind` では受け止められず、開いているほかのレイヤーと計測も失われる。

案件ファイルを受け渡すようになると、他人が作った点群を開く機会が増える。おかしい点群は、理由の分かるエラーにして、アプリは動き続けるようにする。

PJ-3a の監査で、23,377 バイトの合成のファイルから 4,294,967,295 バイトを確保しようとすることを確かめた。256 MiB を超える確保を断る仕組みを付けて、カット、合成、間引き、フィルタ、DTM、ラスタ化とプレビューの全部で終了した。main（`f1ccf31`）でも同じである。

## 依存するコードの確認

2026-12-29 の `origin/main`（`f1ccf31`）を読んだ。

| 場所 | 識別子 | 前提（読んで確かめたこと） |
|---|---|---|
| `vendor/laz/src/las/utils.rs:168` | `copy_bytes_into_decoder` | ファイルから読んだ層の大きさで `resize` してから、中身を読む。残りの長さと比べない |
| `vendor/copc-reader/src/lib.rs:389` | `hierarchy_bytes` | 階層の大きさで確保する。上限の検査があるかは、作業で確かめる |

## 範囲

触ってよいものは次のとおり。

- `vendor/laz/` と `vendor/copc-reader/` のうち、ファイルから読んだ大きさでメモリを確保する箇所と、それぞれの `PATCH.md`
- 上のテストを置く `crates/pcv-core/`、`crates/pcv-convert/tests/`、`crates/pcv-wasm/` のテスト
- 設計書 `docs/book/` の vendor の説明
- 作り直した `src/wasm/pcv-wasm/`

`crates/pcv-convert/src/` と `crates/pcv-core/src/` の本体は、CP-10 と PJ-3a が直しているので触らない。書き込みと圧縮の側は範囲に入れない。上流のリポジトリには何も送らない。

## 設計

- 確保する前に、ファイルに書かれた大きさを信用しない。実際に読めた分だけバッファを伸ばし、足りなければ読み取りのエラーを返す
- ファイルから来た大きさで確保する箇所を、`vendor/laz` と `vendor/copc-reader` の読む側で全部数え、箇所ごとに、直すか、直さなくてよい理由を記録に書く
- 正しいファイルの読み方と結果は変えない。速さが落ちないように、ノードごとにバッファを使い回す動きも残す
- 点群ごとに上限の値を決める案は採らない。大きくても正しい点群を断るおそれがある

## 受け入れ基準

- **AC-1** 圧縮データを `0xff` で埋めた COPC を読むと、プロセスが終了せず、エラーが返る。画面で開くときの読み方（`CopcFile::read_node`）、`las::Reader`、`copc-reader` のそれぞれで確かめる
- **AC-2** AC-1 のあいだに確保するメモリに上限があることを、確保の量を数えるテストで固定する。直す前のコードでは落ちることを確かめる
- **AC-3** 乱数の種を固定して、合成の COPC の圧縮データ、チャンクの表、階層、ヘッダーを少しずつ書き換えたファイルを多数読む。どれもプロセスが終了せず、確保の量が上限を超えない。このテストで見つかった確保の問題は直す
  - 監査 R1 の後のメインの決定（2026-12-30）: EVLR の長さが壊れたファイルを `las` クレートに読ませる場合は対象から外し、後続の LZ-2 で直す。`las` は vendor しておらず、直すにはこのタスクの範囲外の `crates/` か `las` を変える必要があるためである。外した件数と、利用者が踏む経路を記録に書く。LZ-2 が終わるまで、この壊れ方ではアプリが終了しうる
- **AC-4** 正しいファイルを読んだ結果が変わらない。既存のテストに加えて、`autzen-classified.copc.laz` の全部の点を直す前後で読み、一致を確かめる
- **AC-5** 読む速さが落ちない。autzen の全ノードを読む時間を、P コアに固定して直す前後で交互に5回以上測り、`scripts/bench/compare-runs.mjs` で 5% を閾値に判定する
  - 監査 R1 の後のメインの決定（2026-12-30）: 作業役と監査役の計測は、ぶれが大きく、どれも「判定できない」だった。監査役がコードを読み、並列の伸長の仕事はほぼ増えていないと確かめたので、結果を「判定できない」と書いたまま先に進める。速さが落ちないことを確かめたとは書かない
- **AC-6** Web 版の wasm を作り直す。wasm32 でも、おかしいファイルがエラーになる
- **AC-7** `vendor/laz/PATCH.md` と `vendor/copc-reader/PATCH.md` のうち直した側に、変更の内容、理由、テスト、外してよい条件を書く。設計書の「1箇所だけ直した」という説明も合わせる
- **AC-8** `npm run check:all`、`cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings`、Web 版の E2E が通る

## 所有者の確認手順

いつも使う点群を1つ開き、これまでと同じように表示されることを確かめる。

## 記録

### 実装の記録 R1（2026-12-29）

#### 選んだ方法

ファイルに書かれた大きさでは確保せず、読めた分だけバッファを伸ばす。先に確保する量には固定の上限（1 MiB、64 Ki 件、16 MiB）を置いた。
バッファを呼び出しの間で使い回す動きは残した。

#### 確保する箇所と扱い

| 箇所 | 大きさの出どころ | 扱い |
|---|---|---|
| `vendor/laz/src/las/utils.rs` `copy_bytes_into_decoder` | 層の大きさ | 直した（`read_exact_into_growing_vec`） |
| 同、seek できない入力の読み飛ばし | 層の大きさ | 直した（`io::copy`） |
| `vendor/laz/src/laszip/chunk_table.rs` | チャンク数 | 直した。先の確保は 64 Ki 件まで。表の位置（バイト）より多いチャンク数は断る |
| `vendor/laz/src/laszip/parallel/decompression.rs` `selective` | 表の点数 | 直した（先に確保しない） |
| 同、圧縮データ（`decompress_many`・`seek`） | 表のバイト数 | 直した（読めた分だけ伸ばす） |
| 同、伸長した点の残り | 表の点数、VLR のチャンクの大きさ | 直した（1 MiB ずつ伸ばす） |
| `vendor/laz/src/laszip/vlr.rs` の項目 | 項目の大きさ | 直した。合計が 65,535 を超えたら断る |
| `vendor/laz/src/las/file.rs` `SimpleReader::read_to_end` | ヘッダーの点数 | 直した（1点ずつ足す） |
| `vendor/copc-reader/src/points.rs` `decompress_chunk` | 階層の点数 | 直した（1 MiB ずつ伸ばす） |
| 同、`read_node` と列の読み出し | 階層の点数 | 直した（先の確保は 64 Ki 点まで） |
| 同、伸長器の組み立て | VLR の項目の大きさ | 直した。ヘッダーの点レコード長と違えば、組み立てる前に断る |

直さなかった箇所と理由。

- `vendor/laz` の `Vlr::read_from`、VLR の項目の列、`vendor/copc-reader` の VLR の本体: 長さの欄が16ビット
- `vendor/copc-reader` の階層のページ（64 MiB まで）、`read_chunk_bytes`（512 MiB まで）、`CopcRangeReader` のまとめ読み: 上限があり、
  ファイルの中に収まることを確保の前に検査している
- `CopcRangeReader` の VLR の区画: 64 MiB まで
- `vendor/laz/src/models.rs`: 大きさはコードの中の定数
- `vendor/laz` の `sequential/appender.rs` と圧縮の側: 書き込みなので範囲の外

#### 作業の途中で見つけて直した、確保でない終了

壊れたデータで GPS 時刻の復号が「別の系列へ切り替える」を繰り返すと、`vendor/laz` が再帰し続け、スタックを使い切ってプロセスが終わった。
点形式 3 の LAZ を `0xff` で埋めると再現する。COPC の側（`point6.rs`）も同じ作りなので、両方で切り替えを1点につき4回までにした。
圧縮の側が切り替えるのは1点につき多くて1回である（コードを読んだ判断）。

#### 採らなかった案

- 点群ごとの上限の値: 大きくて正しい点群を断るおそれがある（設計のとおり）
- `CopcFile` を開くときに、項目の大きさと点レコード長を比べる: 開けるファイルが変わるので、伸長器を作る所で比べた

#### 受け入れ基準の結果

テストは `crates/pcv-convert/tests/bounded_allocation.rs`。以下の名前はこのファイルのテスト。

| AC | 結果 | 根拠 |
|---|---|---|
| AC-1 | 満たした | `compressed_data_filled_with_ff_is_an_error_in_every_reader`（`read_node`、`las::Reader` の順次と並列、`copc-reader` の3通り） |
| AC-2 | 満たした | 同じテストで確保が 256 MiB 以下であることを見る。直す前の `vendor/` では 4,294,967,295 バイトの確保で終了した |
| AC-3 | 一部 | `randomly_damaged_copc_files_stay_within_the_memory_limit`。下の「残った問題」の 1 の場合は `las::Reader` に読ませていない |
| AC-4 | 満たした | autzen の 10,653,336 点を5通りで読み、ハッシュが直す前後で一致した |
| AC-5 | 判定できない | 下の「計測」 |
| AC-6 | 満たした | wasm を作り直し、Chromium で壊したファイルを開いた。下の「Web 版で開いた結果」 |
| AC-7 | 満たした | `vendor/laz/PATCH.md`、`vendor/copc-reader/PATCH.md`、設計書の2つの章 |
| AC-8 | 満たした | 下の「実行したコマンドと結果」 |

直した箇所は、1つずつ元に戻してテストが落ちることを確かめた（16 箇所）。
直す前の `vendor/` では、正しいファイルを読むテスト以外の 13 件が落ちた（GPS の層のテストは、この確認の後に足した）。

#### 計測（AC-5）

P コアに固定し、直す前後を交互に7回ずつ測った。同じ PC で他のビルドが動いていて、ぶれが大きかった。
3つとも `compare-runs.mjs` の判定は `undecidable`。

| 読み方 | 直す前（秒） | 直した後（秒） |
|---|---|---|
| 全ノードの `read_node` | 5.873, 6.062, 6.926, 10.435, 6.664, 5.609, 6.117 | 5.708, 6.664, 8.776, 7.271, 6.922, 6.417, 5.104 |
| `las::Reader` 順次 | 4.583, 5.906, 7.770, 7.457, 6.131, 6.286, 5.829 | 4.718, 4.986, 9.752, 5.109, 6.247, 5.013, 3.968 |
| `las::Reader` 並列 | 3.774, 4.405, 4.913, 4.089, 5.430, 5.412, 5.569 | 3.625, 4.495, 6.560, 3.694, 4.539, 3.990, 2.736 |

全部の計測の後に、負荷の低い時間（開始前の CPU 使用率 19%）で5回ずつ測り直した。これも3つとも `undecidable` だった。

| 読み方 | 直す前（秒） | 直した後（秒） | 中央値の増減（参考） |
|---|---|---|---|
| 全ノードの `read_node` | 6.414, 4.292, 4.376, 4.455, 4.942 | 4.246, 5.117, 4.439, 4.617, 4.846 | +3.6% |
| `las::Reader` 順次 | 4.174, 4.029, 3.611, 3.795, 4.018 | 4.286, 4.272, 3.762, 3.839, 4.096 | +1.9% |
| `las::Reader` 並列 | 3.714, 4.055, 3.067, 3.185, 3.069 | 4.140, 4.598, 3.079, 2.948, 3.557 | +11.7% |

ぶれが 5% より大きいので、遅くなったかどうかは言えない。並列の読み方は伸長の残りの作り方を変えたので、静かな PC で測り直す必要がある。

#### Web 版で開いた結果（AC-6）

一時的な Playwright の spec で、テストの中で作った壊れたファイルを開いた。spec はコミットしていない。

| ファイル | 画面に出たもの | 続けて正しいファイルを開けたか |
|---|---|---|
| 圧縮データが `0xff`、点形式 6 | ノード読み出しエラー（`unexpected end of file`） | 確かめられなかった。エラーのダイアログが、閉じても30秒の間はまた出た |
| 同、点形式 7 | 変換エラー（`unexpected end of file`） | 開けた |
| チャンクの表の件数が最大 | 何も出ない（COPC を開くときは表を使わない） | 開けた |
| 点形式 3 の LAZ が `0xff` | `GPS time keeps switching between sequences` | 開けた |

#### 実行したコマンドと結果

| コマンド | 結果 |
|---|---|
| `npm run check:all` | 1回目は `cargo fmt` と `cargo clippy` がテストの書き方で落ちた。直した後は 13 項目すべて OK |
| `cargo test --workspace` | 557 件が通り、0 件が失敗、5 件を飛ばした |
| `cargo clippy --workspace --all-targets -- -D warnings` | 通った |
| `cargo test --release -p pcv-convert --test bounded_allocation many_ -- --ignored` | 通った。乱数の種2つ、各10,000件（`Tally` のパニックは 145 と 190、`las` に読ませなかったのは 135 と 110） |
| `npm run e2e` | 1回目は並列の既定で2件が時間切れ。`--workers=2` で 18 件すべて通った |
| `vendor/laz` の写しで `cargo test --all-features` | 6件が落ちる。直す前の写しでも同じ6件（取り込むときに `tests/data` を外したため） |
| `vendor/copc-reader` の写しで `cargo test --all-features` | 19 件通った |

#### 触ったファイル

`vendor/laz/src/`（`las/{utils,file,mod,gps,point6}.rs`、`laszip/{chunk_table,vlr}.rs`、`laszip/parallel/decompression.rs`）、
`vendor/copc-reader/src/points.rs`、2つの `PATCH.md`、`crates/pcv-convert/tests/bounded_allocation.rs`、
`docs/book/src/rust/{copc-reader,copc-writer}.md`、`src/wasm/pcv-wasm/pcv_wasm_bg.wasm`。

#### 残った問題

1. **`las` クレート（vendor していない）が、EVLR の長さをそのまま確保する。** COPC の EVLR の長さを 1 TiB に書き換えると、
   `las::Reader` は `memory allocation of 1099511627776 bytes failed` で終了した。`pcv_core::CopcFile` と `copc-reader` はエラーを返す。
   `las::Reader` はデスクトップの取り込み（`src-tauri/src/conversion.rs` の `is_copc_reader` など）と Web の変換で使う。
   この作業の範囲（`vendor/laz` と `vendor/copc-reader`）の外なので直していない
2. 壊れたファイルで panic する箇所が `vendor/laz` に残る（`sequential/decompression.rs` の表の添字、`byteslice.rs`、`decoders.rs`、`details.rs` など）。
   panic はプロセスを終了させず、入口の `catch_unwind` で受け止められる（入口の実装は今回は確かめていない）。今回のテストは数えるだけで落とさない
3. 点レコード長と VLR の項目が両方とも約 65,535 バイトのファイルは、数百 MiB を確保する
4. 壊れたデータが長く点に復号できる場合は、ファイルが宣言する点数まで伸びる

#### 確かめていないこと

- デスクトップのアプリで壊れたファイルを開くこと
- Android
- 静かな PC での速さ
