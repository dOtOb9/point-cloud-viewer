# PJ-2: 案件ファイルの中の点群を、点群ツールの入力にする

- 日付: 2026-12-29
- 状態: 着手（2026-12-29）
- 前提: [ADR-0026](./ADR-0026-project-file.md) と [PJ-1](./PJ-1-project-file-core.md) が main に入っていること（`c766126` で確認した）

## 目的

`pcv-convert` の点群ツール（カット、合成、間引き、フィルタ、DTM、ラスタ化）が、案件ファイル（`.pcvproj`）の中の点群を、展開せずに入力として読めるようにする。

いまのツールは、入力をファイルのパスで受け取り、ファイルの先頭から COPC が始まるものとして開く。案件の中の点群は途中から始まるので、このままでは開けない。

## 段階2の分け方

ADR-0026 の段階2は1つの PR には大きいので、4つに分ける。PJ-3 から後の受け入れ基準は、着手するときにそれぞれのタスクシートに書く。

| ID | 内容 | 置く場所 |
|---|---|---|
| PJ-2 | 点群ツールが、ファイルの一部の範囲を入力にできるようにする。画面は変えない | `pcv-convert` |
| PJ-3 | デスクトップ版と Web 版で、いまの「開く」とドロップから `.pcvproj` を開く | コア |
| PJ-4 | 開いているレイヤーを新しい `.pcvproj` に保存する | 画面はプラグイン、書き込みはコア |
| PJ-5 | 開いている案件に上書き保存する（デスクトップ版） | 画面はプラグイン、書き込みはコア |

ADR-0026 の「整合の確認」は、開くことも保存することもコアに置くとしていた。その後の決まり（`CLAUDE.md` の「機能はプラグインで作る」、2026-12-29）は、新しい機能をプラグインにし、ファイルの読み込みとレイヤーの一覧をコアに残す。これに合わせ、保存のボタン、ダイアログ、進捗の表示はプラグインにする。開く側は、ファイルの読み込みなのでコアに置く。ADR-0026 の改訂は PJ-4 で書く。

保存より先に開く側を作るのは、PJ-1 で作った `pj-1-autzen.pcvproj` を使って画面で確かめられるためである。

## 依存するコードの確認

2026-12-29 の `origin/main`（`c766126`）を読んだ。

| 場所 | 識別子 | 前提（読んで確かめたこと） |
|---|---|---|
| `crates/pcv-convert/src/extract.rs:143` | `extract_path` | `CopcReader::from_path` で開く。`NodeSource` の型が `BufReader<File>` に固定されている |
| `crates/pcv-convert/src/thin_filter.rs:236` | `tile_reader_for` | 同じ入力を何度も開き直すので、開く関数を渡している |
| `crates/pcv-convert/src/merge.rs:274` | `open_next` | 入力を順に1つずつ開く。案件の点群と単独のファイルが混ざりうる |
| `src-tauri/src/conversion.rs:440` | `merge_paths_and_timings` | ツールの合成だけでなく、複数の LAS と LAZ の変換も同じ関数を使う |
| `vendor/copc-reader/src/points.rs:116` | `CopcReader::open` | `Read + Seek + Send` を満たす読み手なら開ける |
| `crates/pcv-project/src/range_reader.rs:3` | `RangeReader` | 位置と長さを持つ `Read + Seek`。範囲の外は読まない |

`las` 0.10.0 の `Reader::new` は `Read + Seek + Send + Sync + 'static` を求める。`Reader::from_path` は、ファイルを `BufReader` に入れて `Reader::new` に渡すだけである。

## 数えた物

`pcv-convert` で、テスト以外のコードがツールの入力を開く箇所は 11 か所ある。`extract.rs`、`dtm.rs`、`raster.rs`、`thin_filter.rs`、`merge.rs` で `las::Reader::from_path` と `CopcReader::from_path` を数えた。内訳は `extract.rs` 2、`dtm.rs` 2、`raster.rs` 3、`thin_filter.rs` 2、`merge.rs` 2 で、ADR-0026 の数と同じである。

## 範囲

触ってよいものは次のとおり。

- `crates/pcv-convert`（`src`、`tests`、`examples`、`Cargo.toml`）と `Cargo.lock`
- `src-tauri/src/tools.rs` と `src-tauri/src/conversion.rs` の、上の関数を呼ぶ箇所
- `TaskSheets/ARCHITECTURE.md` のクレートの依存の説明

`pcv-project`、`pcv-core`、`vendor`、TypeScript のコードは変えない。

## 設計

- 入力を表す型 `PointCloudInput` を `pcv-convert` に1つ作る。ファイルのパスと、あれば範囲（始まりと長さ）を持つ。`PathBuf` からは、ファイル全体を指す値を作る
- 開き方は `PointCloudInput` の関数に集める。ファイル全体のときも、長さをファイルの大きさにした `RangeReader` で開く。読み手の型が1つになり、ツールの中で場合分けをしなくて済む
- 読む順は `BufReader<RangeReader<File>>` とする。`RangeReader` は読むたびに `seek` するので、外側の `BufReader` で回数を減らす
- エラーと警告の文では、範囲を持つ入力を、案件ファイルのパスと点群の項目名で示す。どのレイヤーで失敗したかが分かるようにするためである
- `pcv-convert` は `RangeReader` のために `pcv-project` に依存する。同じ読み手をもう1つ書く案は、検査を2か所で保守することになるので採らない
- 案件を開いて範囲を調べる処理と、画面から来た文字列を `PointCloudInput` に直す処理は、PJ-3 で作る

ツールの関数を読み手の型でジェネリックにする案は採らない。ツールは入力を2回以上開くので、読み手ではなく開き方を渡す必要がある。

## 受け入れ基準

- **AC-1** カット、合成、間引き、フィルタ、DTM、ラスタ化のそれぞれで、案件の中の点群を入力にした結果が、同じ点群を単独の COPC で入力にした結果と一致する。出力のファイルをバイト単位で比べる。作った日時などで一致しない部分があれば、その部分と理由を記録に書き、点の全部の属性を比べる
- **AC-2** ラスタ化のプレビュー（`read_coarse_path`）でも、AC-1 と同じく結果が一致する
- **AC-3** AC-1 と AC-2 の案件には点群を2つ以上入れ、先頭ではない点群を入力にする。範囲の始まりを無視すると、テストが落ちることを確かめる
- **AC-4** 合成で、案件の中の点群と単独のファイルを一緒に入力にできる
- **AC-5** 範囲がファイルの終わりを超えている、または範囲の中身が COPC ではないとき、panic せずにエラーを返す。エラーの文に、案件ファイルのパスと点群の項目名が入る
- **AC-6** 単独のファイルを入力にしたときの、結果とエラーの文が変わらない。既存のテストは、引数の型に合わせる以外は変えない
- **AC-7** 単独のファイルを入力にしたカットの時間が、変更の前と比べて 5% を超えて遅くならない。release ビルドを P コアに固定し、`autzen-classified.copc.laz` で前後を交互に5回ずつ測り、中央値を比べる。ばらつきが 5% を超えて判定できなければ、そのことを書く
- **AC-8** 11 か所の `from_path` が `pcv-convert` のテスト以外のコードに残っていない。残す箇所があれば、理由を記録に書く
- **AC-9** `cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo fmt --all --check`、`npm run check:all` が通る

## 確かめ方

画面は変わらないので、自動テストと計測で確かめる。所有者が画面で確かめるのは PJ-3 からになる。

## 記録
