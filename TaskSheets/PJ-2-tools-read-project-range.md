# PJ-2: 案件ファイルの中の点群を、点群ツールの入力にする

- 日付: 2026-12-29
- 状態: 実装済み。監査 R1 で承認（2026-12-29）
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

### 実装の記録 R1（2026-12-29、作業役）

#### 作ったものと選んだ方法

- `crates/pcv-convert/src/input.rs` に `PointCloudInput` を作った。持つのはファイルのパスと、省略できる「項目名、始まり、長さ」である。11 か所はすべて `open_las` と `open_copc` で開く。読み手は `BufReader<RangeReader<File>>` の1種類にした
- 開くときにファイルの大きさを調べる。始まりと長さの足し算があふれる場合と、範囲がファイルの終わりを超える場合は「点群の範囲がファイルの終わりを超えています」のエラーになる
- ツールの公開の関数は、入力を `impl Into<PointCloudInput>` で受ける。`&Path`、`&PathBuf`、`PathBuf` をそのまま渡せるので、`src-tauri` は変えていない。引数の型を `&PointCloudInput` に固定する案は、呼び出しを数十か所書き換えることになるので採らなかった
- エラーの型の `path` という欄の名前は残し、型だけ `PointCloudInput` にした。既存のテストの `path.file_name()` がそのまま使える
- 範囲の情報は `Box` に入れた。入れないと `MergeError` が大きくなり、clippy の `result_large_err` で落ちた
- 合成はヘッダーを `las::Reader` でしか読まないので、そのままでは、範囲の中身が COPC でない LAS でも通る。案件の中の入力のときだけ COPC としても開き、開けなければ `MergeError::NotCopc` を返す。単独のファイルは、いままでどおり LAS と LAZ を受け付ける
- 合成の CRS の警告は、単独のファイルはファイル名だけ（いままでどおり）、案件の中の点群は「案件ファイルのパス の中の 項目名」にした
- DTM の LandXML の面の名前は、入力のファイル名から作る。案件の中の点群では、項目名のファイル名（`layers/<ID>.copc.laz` なら `<ID>`）になる。レイヤーの名前を使うかは PJ-3 で決める

#### 触ったファイル

- `crates/pcv-convert/src/`: `input.rs`（新規）、`lib.rs`、`extract.rs`、`dtm.rs`、`raster.rs`、`thin_filter.rs`、`merge.rs`
- `crates/pcv-convert/Cargo.toml` と `Cargo.lock`（`pcv-project` への依存）
- `crates/pcv-convert/tests/project_input.rs`（新規）
- 既存のテストと例: `extract.rs`、`raster.rs`、`thin_filter/tests.rs` のテストに `use std::path::PathBuf;` を足した（本体の側の import を消したため）。`extract.rs` のテストの1行と `examples/rasterize_copc.rs`、`examples/merge_las_to_copc.rs` は引数と表示の型に合わせた
- `TaskSheets/ARCHITECTURE.md`（依存の説明）

#### 受け入れ基準ごとの根拠

テスト名は `tests/project_input.rs` のものである。案件は `write_project` で一時フォルダに作り、`read_project` の範囲を使う。案件には点群を2つ入れ、2つめを入力にする。

| AC | テストと確かめ方 |
|---|---|
| AC-1 | `cut_`、`merge_`、`thinning_`、`outlier_filters_`、`dtm_`、`rasterize_` で始まるテスト。出力をバイト単位で比べ、一致した |
| AC-2 | `raster_preview_gives_the_same_image_from_a_project_as_from_a_single_copc`（点数と、描いた画像のバイト列） |
| AC-3 | 下の節 |
| AC-4 | `merge_takes_a_project_entry_together_with_a_single_file` |
| AC-5 | `a_range_past_the_end_of_the_project_file_is_an_error_that_names_the_entry`、`a_range_that_does_not_hold_a_copc_is_an_error_that_names_the_entry`（8つの呼び出しすべて） |
| AC-6 | `errors_of_a_single_file_read_the_same_as_before` と、既存のテスト |
| AC-7 | 下の節 |
| AC-8 | `extract.rs`、`dtm.rs`、`raster.rs`、`thin_filter.rs`、`merge.rs` を `grep` した。残る `from_path` は `extract.rs` のテストの中だけである |
| AC-9 | 下の節 |

AC-1 のカットは、ワーカーを1つにして比べた。複数のワーカーでは、ノードを書く順番が実行ごとに変わりうる。計測のときに、ワーカー 20 の出力は変更の前後でハッシュが違い、ワーカー 1 の出力は一致した。

#### AC-3: 範囲の始まりを 0 にした結果

`input.rs` の `(entry.start, entry.length)` を一時的に `(0u64, entry.length)` に変えて `cargo test -p pcv-convert --test project_input` を実行した。12 件のうち 9 件が落ち、3 件が通った。AC-1、AC-2、AC-4 のテストはすべて落ちた。通ったのは、単独のファイルのエラー、COPC でない範囲のエラー、案件の中で入力の点群が先頭にないことの確認の3件である。確かめた後で元に戻した。

#### AC-9: 検査

| コマンド | 結果 |
|---|---|
| `npm run check:all` | 13 項目すべて OK |
| `cargo test --workspace` | 542 件成功、0 件失敗、4 件は対象外（ignored） |
| `cargo clippy --workspace --all-targets -- -D warnings` | 終了コード 0 |
| `cargo fmt --all --check` | 終了コード 0 |

#### AC-7: カットの時間

`examples/extract_copc` の release ビルドで、変更の前（`c766126`）と後を交互に5回ずつ測った。`ProcessorAffinity = 0xFFF` に固定した。入力は `autzen-classified.copc.laz`、箱は `636434 850046 400` から `638147 852374 620`（2,873,896 点が残る）である。表は、ほかの作業のプロセス（`cargo`、`node`。常駐の docusaurus を除く）がない状態で測った値で、単位は秒である。

| ワーカー | 前 | 後 | 中央値（前 → 後） |
|---|---|---|---|
| 20（既定） | 0.28, 0.26, 0.31, 0.35, 0.32 | 0.27, 0.27, 0.30, 0.28, 0.32 | 0.31 → 0.28 |
| 1 | 1.74, 1.78, 1.85, 1.76, 1.74 | 1.75, 1.80, 1.76, 1.77, 1.80 | 1.76 → 1.77（+0.6%） |

既定のワーカー数では、1回が約 0.3 秒と短く、ばらつきが 5% を超える。この設定だけでは 5% の差を判定できない。ワーカー 1 では、ばらつきは前が約 6%、後が約 3% で、中央値の差は +0.6% だった。5% を超える遅れは見つからなかった。

その前に、別の作業の `check:all` が動いている間にも2回測った。中央値は、ワーカー 20 で 0.31 → 0.32、ワーカー 1 で 1.93 → 1.87 だった。1回だけ 0.95 秒や 4.62 秒になるなど、ばらつきが大きいので、判定には使っていない。

#### 確かめていないこと

- 画面からは、案件の中の点群を入力にできない（PJ-3 で作る）。デスクトップ版と Web 版の画面は起動して確かめていない
- Android 向けのビルドは試していない
- 4 GiB を超える案件は試していない
- 壊れた単独のファイルで、範囲の先頭より前へ移動しようとした場合は、エラーの文の末尾（OS の文か `RangeReader` の文か）が変わりうる。テストしていない
- 単独のファイルは、開いたときの大きさまでしか読まない。読んでいる途中でファイルが伸びる場合は試していない

### 監査の記録 R1

判定は APPROVE だった（must 0、should 1、nit 2）。差し戻しと、この差分が持ち込んだ不具合がないので、再発防止策は足さない。

監査役は `npm run check:all`、`cargo test --workspace`（542 件成功）、`cargo clippy`、`cargo fmt` を実行し直し、すべて通った。ほかに次のことを確かめた。

- `autzen-classified.copc.laz` を2つめに入れた案件で、カット（ワーカー 1）、間引き、ラスタ化の結果が、単独のファイルとバイト単位で一致した。合成とワーカー 20 のカットは、バイト列は違ったが、全ノードの圧縮データが一致した
- 範囲の始まりが 5 GiB を超えるファイルでも、カットの結果が単独のファイルとバイト単位で一致した
- 変更の前後の実行ファイルに 27 通りの入力を渡した。25 通りは、エラーの文、終了コード、出力のハッシュが同じだった。残りの2通りの違いは、変更の前からある出力の揺れと、panic の文のスレッド番号だった
- 既定のワーカー 20 のカットを各 25 回測り、中央値は 330 ms から 327 ms だった。ほかのプロセスが動いていて、ばらつきは 5% を超えていた

| 指摘 | 内容 | 扱い |
|---|---|---|
| F-1 [should] | 合成で、点を読んでいる途中に失敗すると、エラーの文に入力の名前が付かない。変更の前からの動作である | 直すと単独のファイルの文も変わり、AC-6 と両立しない。PJ-3 で直す |
| F-2 [nit] | `merge.rs` の `summarize_headers` など3つの関数の型引数は要らない | F-1 と同じファイルなので、PJ-3 で直す |
| F-3 [nit] | 大きなデータの合成も、出力のバイト列が実行ごとに変わる（変更の前から） | この表に書いた |

### PJ-3 の受け入れ基準に入れること

- DTM の LandXML の面の名前は、案件の中の点群ではレイヤーの名前にする（所有者の決定 2026-12-29）。単独のファイルではファイル名のままにする
- ツールが作るファイルの名前も、案件の中の点群ではレイヤーの名前から作る。ファイル名に使えない文字は置き換える。面の名前の決定に合わせてメインが決めた
- 上の F-1 と F-2 を直す
