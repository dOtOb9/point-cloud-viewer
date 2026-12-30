# PJ-3a: 案件の中の点群を、レイヤーの名前で示す

- 日付: 2026-12-29
- 状態: 実装と監査が終わり、PR を出した（2026-12-29）
- 関係: [ツールの入力（PJ-2）](./PJ-2-tools-read-project-range.md)、[案件ファイル（ADR-0026）](./ADR-0026-project-file.md)

## 目的

PJ-3 で `.pcvproj` を画面から開けるようにする前に、点群ツールの側で残っている次の3点を直す。

- 案件の中の点群から作った DTM の LandXML で、面の名前がレイヤーの ID になる。所有者の決定（2026-12-29）に合わせ、レイヤーの名前にする
- 合成で点を読んでいる途中に失敗すると、どの入力で失敗したかがエラーの文から分からない（PJ-2 の監査 R1 F-1）
- `merge.rs` の `summarize_headers` など3つの関数に、要らない型引数がある（同 F-2）

`crates/pcv-convert` だけの変更で、画面は変わらない。PJ-3 の本体は同じファイルを直している EX-1、CP-2、CP-9 が main に入ってから始める。

## 依存するコードの確認

2026-12-29 の `origin/main`（`f1ccf31`）を読んだ。

| 場所 | 識別子 | 前提（読んで確かめたこと） |
|---|---|---|
| `crates/pcv-convert/src/input.rs:26` | `in_project` | 案件のパス、項目名、位置、長さを受け取る。レイヤーの名前は受け取らない |
| `crates/pcv-convert/src/input.rs:41` | `file_name` | 案件の中の点群では、項目名（`layers/<ID>.copc.laz`）のファイル名を返す |
| `crates/pcv-convert/src/dtm.rs:280` | `write_landxml` | 面の名前は `file_name` から作る |
| `crates/pcv-convert/src/merge.rs:154` | `summarize_headers` | 入力の型を型引数で受け取る |

## 範囲

触ってよいのは `crates/pcv-convert/` と、設計書 `docs/book/src/rust/pcv-convert.md` である。引数の型が変わって呼ぶ側の直しが要るときだけ、`src-tauri/src/` の呼び出しも直す。`crates/pcv-convert/src/raster.rs` は CP-10 が直しているので触らない。

## 設計

- `PointCloudInput::in_project` でレイヤーの名前も受け取る。面の名前、エラー、警告の文では項目名の代わりにレイヤーの名前を使う。ID は利用者に見えない値である
- エラーと警告には案件のファイルも出す。別の案件に同じ名前のレイヤーがあっても区別できるようにするためである
- 単独のファイルの表示と面の名前は変えない。変わるのは、合成の途中で失敗したときの文だけである
- ツールが作るファイルの名前は `src-tauri/src/tools.rs` で決めているので、PJ-3 で直す

## 受け入れ基準

- **AC-1** 案件の中の点群から作った LandXML の面の名前が、レイヤーの名前と一致する。`.` や `/`、XML の記号を含む名前でも、読み戻すと同じ名前になる。単独のファイルではいまと同じ名前になる
- **AC-2** 合成で2つ目の入力を読んでいる途中に失敗すると、エラーの文に2つ目の入力の名前と元のエラーが入る。単独のファイルと案件の中の点群の両方で確かめる
- **AC-3** 合成をキャンセルしたときは、いままでと同じくキャンセルとして扱う。入力の名前を付けたために、失敗として表示されることがない
- **AC-4** 案件の中の点群のエラーと警告に、案件のファイルとレイヤーの名前が入り、項目名の ID は出ない
- **AC-5** `summarize_headers`、`summarize_headers_lenient`、`summarize_headers_with_options` から型引数がなくなる
- **AC-6** 成功したときの出力は変わらない。`crates/pcv-convert/tests/project_input.rs` のテストが、名前に関する箇所のほかは変えずに通る
- **AC-7** 設計書 `docs/book/src/rust/pcv-convert.md` のモジュールの一覧に `input` がある
- **AC-8** `npm run check:all`、`cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings` が通る

## 所有者の確認手順

画面は変わらないので、自動テストで確かめる。

## 記録

### 実装の記録 R1（2026-12-29、作業役）

#### 選んだ方法

- `PointCloudInput::in_project` の引数は、項目名をレイヤーの名前に置き換えた。項目名を使う箇所がなくなり、残すと読まれない欄になるためである。設計の「レイヤーの名前も受け取る」とは、この点が違う
- 案件の中の点群では、`file_name` が `None` を返す。`file_name` を使っていたのは、面の名前と合成の警告の文である
- 面の名前は `PointCloudInput::surface_name` が返す。単独のファイルではファイル名から `.laz` と `.copc` を除き、案件の中の点群ではレイヤーの名前をそのまま返す
- 合成の読み取りの失敗は、`MultiFileLasPoints` の中で入力の表示を付ける。`las` の失敗だけを包むので、書き出し側が返す `Cancelled` は変わらず、`src-tauri` のキャンセルの判定も変えていない
- `summarize_headers` の3つの関数は、`&[PointCloudInput]` を受け取る
- LandXML を読み戻すテストのために、開発時の依存に `roxmltree` を足した。版は `Cargo.lock` にあった 0.21 である。テストの中で XML の記号を元に戻す処理を書く案は、書き出し側と同じ誤りを持ちうるので採らなかった

#### 採らなかった案

- `MergeError` に、読み取りの失敗を表す種類を足す案。点の列が返せるのは `copc_core::Error` だけなので、失敗した入力を別に持ち出す仕組みが要る
- `merge_paths_and_timings` で書き出しの失敗をまとめて包む案。どの入力かが分からず、キャンセルも包んでしまう

#### 触ったファイル

- `crates/pcv-convert/src/`: `input.rs`、`dtm.rs`、`merge.rs`
- `crates/pcv-convert/tests/project_input.rs`
- `crates/pcv-convert/examples/`: `merge_las_to_copc.rs`、`synthetic_copies_to_copc.rs`（引数の型に合わせた）
- `crates/pcv-convert/Cargo.toml` と `Cargo.lock`
- `docs/book/src/rust/pcv-convert.md`

#### 共有の関数の使い手

| 関数 | 使い手 | 扱い |
|---|---|---|
| `in_project` | テストの2か所。`src-tauri` にはない | 名前を渡すように直した |
| `PointCloudInput` の `file_name` | 本体の `merge.rs` の警告と `dtm.rs` の面の名前 | 警告は `None` のときに全体の表示を使う。面の名前は `surface_name` に替えた |
| `summarize_headers` の3つ | 本体の内側の2か所、`merge.rs` のテスト13か所、例の2か所。`src-tauri` にはない | 引数の型に合わせた |
| `merge_paths_and_timings` | `src-tauri` の2か所、例の1か所、テストの7か所 | 型は変わらない。読み取りの失敗の文に入力の表示が加わる |

#### 受け入れ基準ごとの根拠

テスト名は `crates/pcv-convert/tests/project_input.rs` のものである。

| AC | テストと確かめ方 |
|---|---|
| AC-1 | `landxml_surface_of_a_project_layer_is_named_exactly_as_the_layer`、`landxml_surface_of_a_single_file_keeps_the_name_taken_from_the_file_name` |
| AC-2 | `merge_failing_while_reading_the_second_input_names_it_and_keeps_the_cause`。2つめの点の圧縮データを 0 で埋め、文の全体を比べる |
| AC-3 | `a_cancelled_merge_is_reported_as_cancelled` |
| AC-4 | `a_range_past_the_end_…`、`a_range_that_does_not_hold_a_copc_…`、`merge_warnings_name_a_project_layer_by_the_project_and_the_layer` |
| AC-5 | `merge.rs` を `summarize_headers…<` と `I: Clone` で `grep` し、0 件だった |
| AC-6 | `_from_a_project_as_from_a_single_copc` などの既存のテスト |
| AC-7 | `docs/book/src/rust/pcv-convert.md` のモジュールの一覧 |
| AC-8 | 下の節 |

AC-6 のために変えた既存のテストの箇所は次のとおりである。案件を作る補助の関数がレイヤーの名前を渡す。エラーの文のテスト2件は、項目名ではなくレイヤーの名前を確かめ、テスト名の `entry` を `layer` にした。DTM のテストから、2つの入力の `file_name` が同じという確認を消した。

#### 壊してテストが落ちることの確認

どれも確かめた後で元に戻し、差分が壊す前と同じであることをハッシュで確かめた。

| 壊し方 | 落ちたテストの数 |
|---|---|
| 案件の面の名前を `.` で切る | 1（AC-1 の案件） |
| 単独のファイルの面の名前から `.copc` を除かない | 2（AC-1 の単独、DTM の一致） |
| 読み取りの失敗に入力を付けない | 1（AC-2） |
| 書き出しの失敗を、キャンセルも含めて包む | 2（AC-3、AC-2） |
| 表示にレイヤーの名前ではなく `layers/` で始まる文字列を出す | 4（AC-4 の3件、AC-2） |

#### AC-8: 検査

| コマンド | 結果 |
|---|---|
| `npm run check:all` | 13 項目すべて OK。vitest は 2153 件成功、40 件は対象外（skipped） |
| `cargo test --workspace` | 547 件成功、0 件失敗、4 件は対象外（ignored） |
| `cargo clippy --workspace --all-targets -- -D warnings` | `check:all` の項目として OK |
| `node scripts/check-task-sheet.mjs b0ca8f9` | OK |

`check:all` の1回目は、`vitest` だけが失敗した。出力の末尾しか残していなかったので、落ちたテストは分からない。そのときは `cargo test --workspace` を同時に動かしていた。直後の `npx vitest run` と2回目の `check:all` は通った。この差分は TypeScript のファイルを変えていない。

#### 見つけたが直していないこと

- カット、間引き、フィルタ、DTM、ラスタ化で、開いた後に点の読み取りが失敗した場合は、文に入力の名前が入らない。入力が1つのツールで、今回の設計の範囲外である。テストしていない
- 合成の読み取りの失敗は「COPC書き出しに失敗した」で始まる。変更の前からの文である
- 点の圧縮データを `0xff` で埋めたファイルを `las::Reader` で読むと、約 4 GiB の確保に失敗してプロセスが終了した。テストを作るための試行で見つけた。`las` を直接呼んだ結果で、アプリの画面からは試していない
- LandXML の書き出し（`pcv-core`）は、タブ、改行、制御文字を置き換えない。名前にそれらがあると、読み戻した名前が変わるか、XML として読めなくなると推定する。テストしていない

#### 確かめていないこと

- 画面からは、案件の中の点群を入力にできない（PJ-3 で作る）。画面は起動していない
- 実データ（`C:\rust\point-cloud-viewer\data\`）と `pj-1-autzen.pcvproj` は使っていない
- LandXML を測量や CAD のソフトで開くことは試していない

### 監査の記録 R1（2026-12-29、ループの監査役）

判定は APPROVE（must 0、should 2、nit 4）だった。should の2件は `crates/pcv-convert` の外を直すものなので、この PR では直さない。

| 指摘 | 内容 | 扱い |
|---|---|---|
| F-1 [should] | `src/app/point-cloud-tools.ts` は、エラーの文に「キャンセル」という語があるとキャンセルとして表示する。合成の入力の名前にこの語があると、読み取りの失敗もキャンセルと表示される。`src/app/raster-window.ts` にも同じ判定がある | PJ-3 の前に直す。同じファイルを変える EX-1 が main に入ってから始める |
| F-2 [should] | レイヤーの名前に制御文字があると、LandXML が XML として読めない。改行とタブは、読み戻すと空白に変わる（`crates/pcv-core/src/dtm/landxml.rs` の `escape`） | F-1 と一緒に直す |
| F-3 [nit] | カット、間引き、フィルタ、DTM、ラスタ化は、開いた後の読み取りの失敗に入力の名前を出さない | AC-4 の対象は、開くときのエラー、合成のエラー、合成の警告とする。入力が1つで、進捗の表示にレイヤーの名前が出るためである。直すときは、CP-10 が main に入った後に5つのツールをまとめて直す |
| F-4 [nit] | `merge.rs` の `next` に、起こりえない `expect` が残っている | 次に `merge.rs` を直すときに消す |
| F-5 [nit] | `merge.rs` の `warning_name` の `is_in_project` の判定は要らなくなった | F-4 と同じときに消す |
| F-6 [nit] | 同じ案件に同じ名前のレイヤーが2つあると、合成のエラーで区別できない | PJ-3 で扱いを決める |

このほかに、main からある問題が見つかった。圧縮データがおかしい COPC を読むと、約 4 GiB のメモリを確保しようとしてプロセスが終了する。別のタスク（LZ-1）で直す。
