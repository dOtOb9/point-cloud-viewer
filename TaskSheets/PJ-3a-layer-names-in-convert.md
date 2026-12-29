# PJ-3a: 案件の中の点群を、レイヤーの名前で示す

- 日付: 2026-12-29
- 状態: 着手（2026-12-29）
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
