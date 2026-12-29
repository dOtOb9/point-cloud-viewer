# PJ-1: 案件ファイルを Rust で読み書きする

- 日付: 2026-12-28
- 状態: 完了（2026-12-29、PR #17 をマージ）
- 前提: ADR-0026（案件ファイルの形式。[PR #4](https://github.com/dOtOb9/point-cloud-viewer/pull/4)）がマージされていること

## 目的

案件ファイル（`.pcvproj`）を書き、読み、中の点群を展開せずに開く処理を Rust で作る。画面、Tauri のコマンド、Web の Worker は変えない。

このタスクは ADR-0026 の「進める順番」の段階1である。段階2で、デスクトップ版と Web 版の画面からこの処理を呼ぶ。

## 範囲

触ってよいものは次のとおり。

- 新しいクレート `crates/pcv-project`
- ルートの `Cargo.toml` の `members` と `Cargo.lock`
- `.github/workflows/ci.yml`（`pcv-project` を wasm でビルドするステップを足す）
- `TaskSheets/ARCHITECTURE.md` のクレートの一覧

`pcv-core` は変えない。`pcv-convert` のツールが入力を開く 11 か所も、このタスクでは変えない。

## 設計

### クレートを分ける

ZIP、JSON、SHA-256 の依存は点群の表示や解析には要らない。`pcv-core` に入れず、`pcv-import` と同じように、デスクトップ版と Web 版の両方が使うクレートにする。

### 作るもの

| 名前（案） | 役割 |
|---|---|
| `ProjectManifest` | `project.json` の型。形は ADR-0026 に合わせる |
| `write_project` | 点群の読み手とマニフェストを受け取り、`Write + Seek` に案件ファイルを書く。SHA-256 は書きながら計算する |
| `read_project` | `Read + Seek` から目次と `project.json` を読み、検査して、点群ごとの位置と長さを返す |
| `RangeReader` | 位置と長さを持つ `Read + Seek`。範囲の外は読まない |

- UUID と保存の日時は呼び出し側から受け取る。Web 版で panic する `SystemTime::now` を使わないためである
- 進捗と中止は、書き写したバイト数を渡すコールバックで扱う。コールバックが中止を返したら、エラーを返して止まる
- 新しいファイルに書いてから置き換える手順と、空き容量の確認は、段階2で呼び出し側に作る

### ZIP のクレート

`zip` 9.10.1 を `default-features = false` で使う。2026-12-28 に、リポジトリの外の小さなプロジェクトで次のことを確かめた。

- 無圧縮で `large_file(true)` を付けて書いた項目を読み戻すと、中身が一致した
- `data_start()` で項目の始まる位置が分かり、その範囲のバイトが元の中身と一致した
- `wasm32-unknown-unknown` でビルドできた。wasm では実行していない

4 GiB を超える項目では試していない。

自分で ZIP の読み書きを書く案は採らない。ZIP64 と壊れたファイルの扱いを、自分で保守することになるためである。

## 受け入れ基準

- **AC-1** 点群2つと計測3つを書いて読み戻すと、マニフェストの全部の項目が一致し、取り出した COPC がバイト単位で一致する
- **AC-2** 案件の中の点群を `RangeReader` と `CopcFile::from_reader` で開くと、点の数、階層、全ノードの点が、単独の COPC で開いたときと一致する
- **AC-3** `RangeReader` は範囲の先頭より前に `seek` するとエラーを返し、範囲の終わりより後ろを読むと 0 バイトを返す。`SeekFrom::End` は範囲の終わりから数える
- **AC-4** 点群の大きさを 10 倍にしても、`write_project` が1回に読む量の最大値が変わらない。上限は 1 MiB とする。読む量を数える読み手でテストする
- **AC-5** `read_project` は点群の中身を読まない。読んだ範囲を記録する読み手でテストする
- **AC-6** 次のファイルは panic せず、種類の分かるエラーになる。それぞれにテストを置く
  - 知らない `version`
  - `project.json` がない、JSON として読めない、上限の大きさを超えている
  - `file` が `layers/` の直下を指していない（`../`、絶対パス、`\` を含む名前）
  - `file` が指す項目が ZIP にない
  - 圧縮された項目がある
  - 項目の位置と長さがファイルの範囲を超えている、またはほかの項目と重なっている
  - 途中で切れている
- **AC-7** 書き写す点群の SHA-256 が、呼び出し側の渡した値と違えば、エラーを返す
- **AC-8** 4 GiB を超える項目を書いて読み戻せる。CI では走らせず、`#[ignore]` を付けたテストを手元で実行して、使ったディスクの量と時間を記録に書く
- **AC-9** `cargo build -p pcv-project --target wasm32-unknown-unknown` が通り、CI でも検査する
- **AC-10** `npm run check:all` と `cargo test -p pcv-project` が通る

`project.json` の上限の大きさはこのタスクで決める。計測を 10 万点持つ案件が収まることを確かめ、決めた値と理由を ADR-0026 の改訂に書く。

## 確かめ方

- 上のテストの名前と、`npm run check:all` の一覧を記録に書く
- 手元の `autzen-classified.copc.laz` で案件ファイルを作り、AC-2 を実データでも確かめる。点群と案件ファイルはコミットしない

## 所有者の確認手順

画面は変わらない。作業役が作った案件ファイルの拡張子を `.zip` に変えてエクスプローラーで開き、`layers` の中の COPC と `project.json` が見えることを確かめる。

## 後のタスク

| 内容 | ADR-0026 の段階 |
|---|---|
| デスクトップ版と Web 版で、保存し、開く。ツールが入力を開く 11 か所を直す | 2 |
| Android 版で開く | 3 |
| プレビュー画像と、開く前の一覧の表示 | 4 |

## 記録

### 実装の記録 R1（2026-12-28）

`crates/pcv-project` を作った。画面、Tauri のコマンド、Web の Worker、`pcv-core`、`pcv-convert` は変えていない。

#### 作った物

| ファイル | 中身 |
|---|---|
| `src/manifest.rs` | `ProjectManifest` の型と中身の検査 |
| `src/parse.rs` | `project.json` を型に読み、知らない項目の名前を集める処理（R2） |
| `src/write.rs` | `write_project`。1 MiB のバッファで点群を書き写し、SHA-256 を計算して、最後に `project.json` を書く |
| `src/read.rs` | `read_project`。点群ごとの位置と長さ、知らない項目の一覧を返す |
| `src/zip_end.rs` | ZIP の終わりの記録を、`zip` に渡す前に調べる |
| `src/range_reader.rs` | `RangeReader` |
| `src/error.rs` | `ProjectError`。理由ごとに種類を分けた |

`Cargo.toml` の `members` と `Cargo.lock`、`.github/workflows/ci.yml` の `invariants` ジョブ、`TaskSheets/ARCHITECTURE.md` のクレートの一覧も直した。

#### 選んだ方法と、採らなかった案

- `sha256` は `Option` にした。`None` なら書きながら計算して埋め、値があれば書き写した中身と比べる。空の文字列を「未計算」にする案は、型から意味が読めないので採らなかった
- 知らない項目は R1 では JSON の木を2つ作って比べていた。R2 で `serde_ignored` に変えた（下の R2）
- `zip` は目次の件数を見てメモリを確保するので、先に自分で終わりの記録を読み、件数と大きさを確かめる。ZIP の読み書きそのものは `zip` に任せる
- `serde_json` には `float_roundtrip` を付けた。計測の座標を書いた値のまま読み戻すためである
- 保存に失敗するか中止すると、出力先には書きかけのデータが残る。新しいファイルに書いて置き換える手順は段階2で作る

#### テストの名前

| AC | ファイル | テスト |
|---|---|---|
| 1 | `tests/round_trip.rs` | `two_point_clouds_and_three_measurements_come_back_unchanged` |
| 2 | `tests/round_trip.rs` | `a_point_cloud_inside_a_project_opens_like_the_standalone_copc` |
| 2（実データ） | `tests/real_data.rs` | `a_real_copc_inside_a_project_matches_the_standalone_file` |
| 3 | `tests/round_trip.rs` | `range_reader_stays_inside_its_range` |
| 4 | `tests/round_trip.rs` | `the_largest_read_does_not_grow_with_a_ten_times_larger_point_cloud` |
| 5 | `tests/round_trip.rs` | `reading_a_project_does_not_read_point_cloud_bytes`、`reading_a_project_with_a_short_manifest_does_not_read_point_cloud_bytes` |
| 6 | `tests/broken_files.rs` | 30 件 |
| 7 | `tests/round_trip.rs` | `a_hash_that_differs_from_the_copied_bytes_stops_the_save` |
| 8 | `tests/large.rs` | `an_entry_over_4_gib_and_a_copc_behind_it_come_back` |
| 上限 | `tests/round_trip.rs` | `a_project_with_100000_measurement_points_fits_under_the_manifest_limit` |

#### 実行したコマンドと結果

R2 の後の結果を書く。`cargo test -p pcv-project` は、`broken_files` が 30 件、`manifest_memory` が 2 件、`round_trip` が 15 件通った。`large`、`real_data`、`manifest_memory` の各1件は `#[ignore]` である。

`cargo build -p pcv-project --target wasm32-unknown-unknown` は通った。wasm では実行していない。CI は push していないので走っていない。

`npm run check:all` は終了コード 0 で、一覧は次のとおりだった。vitest は 160 ファイルの 2,073 件が通り、40 件は飛ばされた。

```
OK     typecheck
OK     lint
OK     check:circular
OK     check:docs
OK     check:comments
OK     check:wasm-paths
OK     vitest
OK     cargo fmt (workspace)
OK     cargo clippy (workspace)
OK     cargo fmt (vendor/copc-writer)
OK     cargo fmt (pcv-wasm)
OK     cargo clippy (pcv-wasm)
OK     cargo test (pcv-wasm)
```

`node scripts/check-task-sheet.mjs 374ea48` は、このシートには指摘を出さず、`ADR-0026` に足した改訂の節を「コーディネーターの部分の変更」として落ちる（終了コード 1）。ADR-0026 は本文に AC の一覧があるので、この検査がタスクシートとして扱う。改訂の節はこのタスクの指示で足したので、そのままにした。

4 GiB を超える項目（AC-8）の結果は次のとおりである。

```
cargo test -p pcv-project --release --test large -- --ignored --nocapture
project file: 4362096357 bytes
second point cloud starts at byte 4362076302
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 37.35s
```

使ったディスクは一時フォルダの案件ファイル 4,362,096,357 バイトと、小さな COPC 1つである。入力の 4 GiB はメモリ上で作るので、ディスクを使わない。始める前の C: の空きは `df -B1 /c` で 191,638,695,936 バイトだった。一時フォルダはテストの終了時に消える。時間は R1 で 16.36 秒、R2 で 37.35 秒だった。各1回で、P コアには固定していないので、差の原因は分からない。

実データ（AC-2）でも次のように確かめた。

```
PCV_PROJECT_TEST_COPC=C:\rust\point-cloud-viewer\data\autzen-classified.copc.laz
PCV_PROJECT_TEST_OUTPUT=<worktree>\data\pj-1-autzen.pcvproj
cargo test -p pcv-project --release --test real_data -- --ignored --nocapture
278 nodes and 10653336 points match
test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 12.83s
```

できた案件ファイルを .NET の `ZipFile` で開くと、`layers/a.copc.laz`（81,123,042 バイト）と `project.json`（1,024 バイト）が並んだ。

検査を一時的に外して、テストが落ちることも確かめた。

| 外した物 | 落ちたテスト |
|---|---|
| `project.json` を空白で埋める処理 | `reading_a_project_with_a_short_manifest_does_not_read_point_cloud_bytes` |
| 重なりの検査 | `an_entry_overlapping_another_is_refused` |
| 同じ名前の検査 | `two_entries_with_one_name_are_refused` |
| 終わりの記録の検査 | `a_cut_off_file_is_refused`、`a_directory_claiming_too_many_entries_is_refused_before_it_is_read` |

#### 確かめていないこと

- エクスプローラーで開くこと（下の「所有者の確認手順」）
- Web のブラウザ、Android、wasm の中での実行
- 4 GiB を超える項目を、他の ZIP のソフトで開くこと
- 目次の確認を通ったファイルで、`zip` が手前の別の終わりの記録に戻らないことは、PR R3 で戻る条件を並べ、手前に戻る形のテストを置いた（下の「実装の記録 PR R3」）
- ブラウザで上限の大きさの `project.json` を読むときのメモリの量と時間（wasm を Node で動かした値は監査が測り、ADR-0026 の改訂に書いた）

段階2で知っておくこと: デバッグビルドで保存中に I/O エラーが1回だけ起きると、`zip` の `Drop` にある `debug_assert` で panic することがある（監査の指摘。こちらでは再現していない）。

#### 所有者の確認手順

`<worktree>` は `C:\rust\point-cloud-viewer\.claude\worktrees\pj-1` である。`data\pj-1-autzen.pcvproj` の拡張子を `.zip` に変えてエクスプローラーで開き、`layers` の中の COPC と `project.json` が見えることを確かめる。`data` はコミットしないので、worktree を消すと一緒に消える。

### 実装の記録 R2（2026-12-28）

監査の指摘を直した。

| 指摘 | 直した内容 |
|---|---|
| F-1 | `project.json` を `serde_json::Value` にせず、型に直接読む。レイヤーは `RawValue` で借りて、1つずつ `kind` ごとの型に読む。知らない項目は `serde_ignored` で名前だけを集め、100 個と 16 KiB を上限にした。`unknown_fields` は `names` と `omitted` を持つ型に変えた |
| F-2 | 検査ごとにテストを足した。`sha256`、ID、`file`、255 バイト、2つの大きさ、目次 4 MiB、書く側の2つの上限は、検査を1つずつ外すと対応するテストが落ちた。知らない `kind` のテストも足した |
| F-3 | 目次を1項目ずつたどり、件数分を読んだ位置が目次の終わりと一致することを調べる |
| F-4 | 直さない。上の「段階2で知っておくこと」に書いた |
| M-1 | 計測のレイヤーに必須の `display.visible` を足した。往復のテストは非表示の計測を1つ含む |

`project.json` の直下とレイヤーがオブジェクトかを先に調べる検査も一度足したが、外しても配列の入力は型の読み込みでエラーになったので消した。

赤のテスト `manifest_memory.rs` は計測の JSON に `"display":{"visible":true}` を足し、2件とも `read_project` が Ok を返すことを確かめるようにした。M-1 の後は `display` がないとエラーになり、成功する読み取りのメモリを測れないためである。上限の 256 MiB は変えていない。

メモリの最大量は ADR-0026 の改訂の表に書いた。監査の表にある知らない項目の入力は、指示で分かった `{"":0}` を並べる形と、名前がすべて違う形の2つで測った。

`cargo build -p pcv-project --target wasm32-unknown-unknown` は通った。実データの案件ファイル `data\pj-1-autzen.pcvproj` は新しい形で作り直した。.NET の `ZipFile` で開くと、COPC と `project.json` があり、計測に `display` が入っていた。

R2 の `npm run check:all` は1回目に `vitest` だけが FAILED だった。このタスクで変えていない `src/app/preview-layer-sequences.test.ts` の2件が5,000 ms のタイムアウトになった。同じコードでもう一度実行すると、上の一覧の全部が OK で、vitest は 2,073 件が通り 40 件が飛ばされた。1回目はほかの重いテストのすぐ後に走らせたので負荷が原因と考えるが、確かめていない。

### 監査の記録

R1 の判定は CHANGES_REQUESTED だった。

| 指摘 | 重さ | 要点 |
|---|---|---|
| F-1 | must | 上限内の `project.json` でメモリが数 GB になる |
| F-2 | should | 外してもテストが落ちない検査がある |
| F-3 | should | 終わりの記録の件数を減らしても開く |
| F-4 | nit | デバッグビルドで I/O エラーのあとに panic しうる |
| M-1 | must（メイン） | 計測の表示・非表示が保存されない |

### 監査の記録 R2

R2 の判定は APPROVED だった（must 0、should 2、nit 1）。

| 指摘 | 重さ | 要点 |
|---|---|---|
| F-5 | should | 上限内の入力で、エラーの文が 200 MB になる |
| F-6 | should | `an_unknown_layer_kind_is_refused` が `kind` の検査を固定していない |
| F-7 | nit | 項目の名前の重複を開かないことが、ADR に書かれていない |

### 実装の記録 R3（監査の残りの指摘と再発防止策、2026-12-28）

| 指摘 | 直した内容 |
|---|---|
| F-5 | `ProjectError` が持つ文字列を `ShortText` にした。200 文字を超えると、前の 150 文字と後ろの 50 文字を残して切る。`project.json` の型と読み書きの手順は変えていない |
| F-6 | 正しい計測の JSON の `kind` だけを変えるテストにした。知らない `kind` を計測として読むように壊すと落ちた |
| F-7 | ADR-0026 の改訂に1行足し、テスト `a_known_field_given_twice_is_refused` を置いた |

再発防止策は `TaskSheets/RECURRENCE.md` の PJ-1 の節に書き、`AGENTS.md` の作業役の決まりに2行足した。

長さを切る処理を外すと、`broken_files` の 4 件と `src/error.rs` の 1 件が落ちた。`ProjectError` に `String` を持つ種類を一時的に足すと、`no_error_variant_holds_an_unbounded_string` が落ちた。

`cargo test -p pcv-project` は、`src` の 2 件、`broken_files` の 35 件、`manifest_memory` の 2 件、`round_trip` の 15 件が通った。`cargo build -p pcv-project --target wasm32-unknown-unknown` は通った。4 GiB と実データの `#[ignore]` のテストは点群を読み書きする経路を変えていないので、もう一度は実行していない。

`npm run check:all` は、1回目に `vitest` だけが FAILED だった。このタスクで変えていない `src/app/preview-layer-sequences.test.ts` の 1 件が 5,000 ms のタイムアウトになった（5,451 ms）。同じコードでもう一度実行すると全部が OK で、vitest は 2,073 件が通り 40 件が飛ばされた。このテストは R2 でもタイムアウトしている。

### 監査の記録 RP R1

RP R1 の判定は CHANGES_REQUESTED だった。作業役の直しと再発防止策は、RP-2 を除いて問題がなかった。

| 指摘 | 重さ | 要点 |
|---|---|---|
| RP-1 | must（メイン） | 計測だけを保存すると、長さの単位が失われる |
| RP-2 | should | `huge_entry_names_give_short_errors` が重なりのエラーを通っていない |

### 実装の記録 RP R2（2026-12-28）

| 指摘 | 直した内容 |
|---|---|
| RP-1 | 計測のレイヤーに `crs`（`epsg`、`name`、`kind`、2つの単位の倍率）を足した。倍率は有限で 0 より大きい値だけを受け付ける。ADR-0026 の改訂の表と説明、AGENTS.md の行を直した |
| RP-2 | テストを重なり、範囲外、圧縮の3件に分けた。エラーの文の上限は 2 KiB にした。長さの切り方は変えていない |

外すと落ちることは、次の形で確かめた。倍率の検査を呼ばない、0 を許す、負の値を許す、無限大を許す、水平の倍率だけを見る、`crs` を書き出さない、エラーの文を切らない、重なりを調べない。どの場合も、対応するテストが落ちた。

`project.json` の大きさは、10 万点の面積の計測が 5,784,127 バイト、距離の計測 50,000 個が 26,583,715 バイトだった。上限の 32 MiB に収まるので、上限は変えていない。

### 監査の記録 RP R2

RP R2 の判定は APPROVED だった（指摘なし）。監査役は `d14a394` で `npm run check:all`、`cargo test -p pcv-project`、4 GiB と実データの `#[ignore]` のテストを実行し、すべて通った。

### 監査の記録 PR R1

PR #17 の PR と CI の監査の判定は APPROVED だった（must 0、should 3、nit 2）。CI は全ジョブが成功した。

| 指摘 | 重さ | 要点 |
|---|---|---|
| F-1 | should | `project.json` がちょうど上限の大きさだと、CRC が調べられない |
| F-2 | should | 外してもテストが落ちない検査が 13 か所ある |
| F-3 | should | メインが直す |
| N-1、N-2 | nit | メインが直す |

### 実装の記録 PR R1（2026-12-29）

F-1 は、`read_manifest_bytes` の読み取りの打ち切りを `MAX_MANIFEST_BYTES + 1` にした。大きさは手前で検査している。監査役の再現と同じ入力のテストは、直す前は落ち、直した後は通った。`print_peak_memory_at_the_manifest_limit` にちょうど上限の大きさの入力を足し、直す前後で 9 件の最大量がすべて同じであることを確かめた。ちょうど上限の入力は 33,555,272 バイトだった。

F-2 は、src の断る検査を全部並べ、1つずつ外して `cargo test -p pcv-project` を実行した。ZIP64 の入力は、小さな ZIP の終わりを ZIP64 の形に書き換えて作る（`tests/zip_end_records.rs`）。

| ファイル | 外した検査 | 落ちるテスト |
|---|---|---|
| zip_end.rs | 22 バイト未満、終わりの記録の署名 | `a_cut_off_file_is_refused` |
| zip_end.rs | コメントの長さ | `a_comment_length_without_a_comment_is_refused` |
| zip_end.rs | ZIP64 の分岐と、その3つの条件 | `a_zip64_end_of_the_file_is_accepted_whichever_field_is_saturated` |
| zip_end.rs | 分割 ZIP の2つの番号 | `a_split_zip_is_refused` |
| zip_end.rs | ZIP64 の終わりの記録を置く場所がない | `a_zip64_locator_with_no_room_for_its_record_is_refused` |
| zip_end.rs | ZIP64 の位置の記録の3項目、終わりの記録の4項目 | `a_broken_zip64_locator_or_record_is_refused` |
| zip_end.rs | 件数の上限、目次の大きさの上限 | `*_too_many_entries_*`、`a_directory_over_the_byte_limit_is_refused` |
| zip_end.rs | 2つの件数の一致 | `fewer_entries_on_this_disk_than_in_the_archive_are_refused` |
| zip_end.rs | 目次の位置と大きさ | `a_broken_zip64_locator_or_record_is_refused` |
| zip_end.rs | 件数が目次を超える、目次の終わりの位置 | `a_directory_count_that_differs_from_the_directory_is_refused` |
| read.rs | 同じ名前、暗号化、圧縮、2つの大きさ、範囲外、重なり | 検査ごとの `*_is_refused` |
| read.rs | `project.json` がない、上限超え、終端まで読む、指す項目がない | 検査ごとの `*_is_refused` |
| parse.rs | UTF-8、format、version、整数でない version、知らない kind、sha256 がない | 検査ごとのテスト |
| manifest.rs | format と version（書く側） | `another_format_or_version_is_refused_before_writing` |
| manifest.rs | ID の重複、`file` の重複、sha256 の長さと文字 | 検査ごとの `*_refused` |
| manifest.rs | `layers/`、空、`.`、`..`、`/`、`\`、NUL、255 バイト | `a_file_outside_layers_is_refused` ほか2件 |
| manifest.rs | `point_size`、`up`、点の有限 | `a_number_that_is_not_finite_is_refused_before_writing` |
| manifest.rs | 単位の倍率（呼び出し、0 より大きい、有限） | `a_unit_factor_*` |
| write.rs | 項目の数、元がない、使われない元、大きさ、取り消し、ハッシュ | 検査ごとのテスト |
| range_reader.rs | 範囲の桁あふれ、先頭より前への移動 | `range_reader_stays_inside_its_range` |

次の2つは、外してもテストが落ちず、別の場所が同じ入力を断るので消した。R1 ではもう1つ、目次の署名の検査も消したが、重複ではなかったので R3 で戻した。外すと `an_earlier_end_record_is_not_used_when_the_last_directory_has_no_signature` と `an_earlier_directory_over_the_entry_limit_is_not_read` が落ちる。

| 消した検査 | 代わりに断る場所 | 固定するテスト |
|---|---|---|
| 目次の件数が 0 | `project.json` がないことの検査。件数 0 で大きさが合わない入力は、目次の終わりの位置の検査が断る（エラーの種類は `InvalidZip` に変わる） | `a_zip_without_project_json_is_refused` |
| 文書の後ろの余り（`deserializer.end()`） | `format` と `version` を先に読む `serde_json::from_str`。レイヤーは値1つを切り出して読む | `anything_after_the_document_is_refused` |

次の3つは一覧に含めない。`Option` や `Result` を扱うための分岐で、そこへ来る入力を作れないため、外して確かめていない。`data_start` が分からない項目、書き写しの途中で元がない場合、`project.json` の書き出しの失敗である。

4 GiB のテストの時間は、実行ごとに 16.36、37.35、17.39、22.80、41.12 秒だった。P コアに固定せず、1回ずつ測った値である。

直しの後の `cargo test -p pcv-project` は、`src` の 2 件、`broken_files` の 48 件、`manifest_memory` の 2 件、`round_trip` の 16 件、`zip_end_records` の 8 件が通った。`npm run check:all` は全項目が OK で、wasm32 のビルドと `check:docs` も通った。`#[ignore]` のテストは、4 GiB（21.08 秒、案件ファイル 4,362,096,357 バイト）と実データ（278 ノード、10,653,336 点が一致）を1回ずつ実行した。

### 監査の記録 PR R2

判定は CHANGES_REQUESTED だった（must 1、should 1）。R1 の F-1〜F-3 は直っていた。

| 指摘 | 重さ | 要点 |
|---|---|---|
| F-4 | must | 目次の署名の検査を消したので、検査していない手前の目次が使われる |
| F-5 | should | 「重複なので消した」という説明が事実と違う |

### 実装の記録 PR R3（2026-12-29）

目次の署名の検査を戻した。監査役のテスト2件は、検査がないと落ち、戻すと通った。件数も大きさも 0 の終わりの記録を普通の ZIP の後ろに足した形は、手前の目次を開かない（`an_appended_empty_end_record_does_not_open_the_earlier_directory`）。件数 0 の検査は戻していない。

#### `zip` 9.10.1 が手前の終わりの記録に戻る条件

`zip` は、ファイルの末尾から終わりの記録の署名を順に探し、次の条件のどれかに当たると、手前の署名に進む。行は `zip-9.10.1/src/` の中の位置である。`check_end_records` を通ったファイルでは、末尾の 22 バイトの記録について、どれも起きない。

| 位置 | 条件 | 起きない理由 |
|---|---|---|
| `format/find_central_directory.rs:253` | 終わりの記録を読めない | 末尾の 22 バイトは署名があり、コメントの長さが 0 である。記録の中にある署名らしい4バイトは、後ろが 22 バイトに足りず読めないので、次に末尾の記録が選ばれる |
| 同 `:261` | コメントがファイルを超える | コメントの長さは 0 に限る |
| 同 `:295` | 分割 ZIP（ZIP64 でない形） | ディスクの番号は 0、2つの件数は同じに限る |
| 同 `:308` | 件数 0 で、目次の位置が終わりの記録より後ろ | 位置と大きさの和が終わりの記録の位置に一致する |
| 同 `:320` | 目次の位置が終わりの記録以後 | 件数が1以上なら、目次は 46 バイト以上ある |
| 同 `:368` | 目次の位置に署名がない | 目次の署名の検査（今回戻した） |
| 同 `:374` | ZIP64 の位置の記録が指す場所がおかしい | 指す場所は終わりの記録の場所と一致する |
| 同 `:379` | ZIP64 のディスク数が2以上 | 1 以下に限る |
| 同 `:491`、`:537` | ZIP64 の終わりの記録を使えない（署名、長さ、ディスク、件数、件数が目次に入らない） | 署名、長さ 44、ディスクの番号、2つの件数を調べる。目次の位置と大きさの一致と、項目ごとの 46 バイトから、件数は目次に入る |
| `read/zip_archive.rs:277`、`:312` | 記録か目次を読めず、目次が終わりの記録に接していない | 目次は終わりの記録（ZIP64 では ZIP64 の終わりの記録）に接する形に限るので、戻らずにエラーになる（`:273`、`:304`） |

ZIP64 の形と扱う条件は、`may_be_zip64`（`format/blocks.rs:403`）と同じである。新しい検査は足していない。

#### 直す前との比較

`e3b7fa8` と直した後のコードを1つの実行ファイルに入れ、同じ壊れた入力を渡した。元の形は、点群のレイヤー2つを持つ ZIP、その ZIP64、目次を後ろに足した形（普通と ZIP64）、終わりの記録だけを足した形（件数ありと 0 件）の6つである。元の形ごとに乱数で 100,000 件を作った。

| 項目 | 結果 |
|---|---|
| 直した後だけ開く入力 | 0 件 |
| `e3b7fa8` だけが開く入力 | 0 件 |
| 開いた入力で、点群の範囲がファイルの外を指すもの | 0 件 |
| panic | 0 件 |
| 1回の読み込みで確保した最大量 | 両方とも 66,175 バイト |

約 100 万項目の ZIP の後ろに終わりの記録を足した4件は、どちらも開かなかった。直した後の最大量は 176 バイトだった。

道具が違いを見つけられることは、直した後の `zip_end.rs` だけを直す前（`63d10dd`）に戻して確かめた。`e3b7fa8` は断るのに開く入力が 1,112 件出て、約 100 万項目の形では 301,801,586 バイトを確保した。

直しの後の `npm run check:all` は全項目が OK だった。`cargo test -p pcv-project` は、`src` の 2 件、`broken_files` の 48 件、`manifest_memory` の 2 件、`round_trip` の 16 件、`zip_end_records` の 11 件が通った。wasm32 のビルドと `check:docs` も通った。`#[ignore]` のテストは、4 GiB（11.95 秒）と実データ（278 ノード、10,653,336 点が一致）を1回ずつ実行した。

### 監査の記録 PR R3

判定は APPROVED だった（指摘なし）。R2 の指摘は直っていた。監査役は `check:all` の 13 項目を実行し、すべて通った。直す前と後の版に、壊した案件ファイル 800 万件を渡して比べ、panic と、直した後だけ開く入力はどちらも 0 件だった。CI（`5f439c4`、run 52414690762）は全ジョブが成功した。PR #17 は 2026-12-29 にマージした。
