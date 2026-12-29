# GP-1a: 計測から GeoPackage のバイト列を作るクレートを足す

- 日付: 2026-12-29
- 状態: 実装と監査が終わり、PR を出した（2026-12-29）
- 関係: [計測の書き出し（GP-1）](./GP-1-geopackage-export.md)、点群の書き出し（EX-1、別のブランチで作業中）

## 目的

GP-1 の段階1を、画面から切り離して先に作る。計測の名前、座標、長さと面積、座標系を受け取り、GeoPackage（`.gpkg`）のバイト列を返す Rust のクレート `crates/pcv-gpkg` を足す。

画面と保存は、EX-1 の「書き出す」ボタンが main に入った後の GP-1b で作る。このタスクでは画面が変わらない。

GP-1 の「所有者に決めてほしいこと」は、2026-12-29 に所有者が3つとも案のまま承認した。計測だけを出し、座標系が同じ計測は1つのファイルにまとめ、テーブルと列の名前は日本語にする。決定の記録は EX-1 のブランチの GP-1 のシートにある。このブランチでは、重ならないように GP-1 のシートを変えない。

## 依存するコードの確認

2026-12-29 の `origin/main`（`f1ccf31`）を読んだ。

| 場所 | 識別子 | 前提（読んで確かめたこと） |
|---|---|---|
| `src/state/measure.ts:8` | `Measurement` | 計測は種類、点の座標、上方向を持つ。種類は `distance`・`height`・`area` の3つである |
| `src/state/measure.ts:39` | `distanceStats` | 距離、水平距離、高低差を、座標の単位のまま返す |
| `src/state/measure.ts:53` | `polygonStats` | 面積と周長を、座標の単位のまま返す |
| `crates/pcv-core/src/crs/mod.rs:71` | `CrsId` | 座標系を、なし・EPSG コード・それ以外の3つに分ける |

## 範囲

触ってよいものは次のとおり。

- `crates/pcv-gpkg/`（新規）と、ルートの `Cargo.toml`、`Cargo.lock`
- C のコンパイラを用意するための `tools/wasm-cc/`（新規）と、それを呼ぶスクリプト
- `.github/workflows/ci.yml`（wasm32 のビルドの検査）と、CI の説明がある文書
- 設計書 `docs/book/` のクレートの説明

`crates/pcv-wasm`、`src/`、`src-tauri/` は触らない。

## 設計

- テーブル、列、座標系の書き方は GP-1 の「ファイルの中身」のとおりにする
- 長さと面積は、メートルに直した値を呼ぶ側から受け取る。画面と同じ値にするためで、このクレートでは計算しない
- 座標系は、EPSG コード、名前、WKT の本文をそれぞれ省ける形で受け取る。点群のファイルは読まない
- 1回の呼び出しで1つのファイルを作り、座標系は1つだけ受け取る。座標系ごとに計測を分けるのは、呼ぶ側（GP-1b）の役目にする
- `rusqlite` で書き、データベースはメモリの中に作る。計測は人が1つずつ取るので、量は点群の点数に比例しない
- Tauri には依存しない。`wasm32-unknown-unknown` でもビルドできるようにする
- 所有者の PC には clang がない。PC 全体には何も入れず、必要なら `tools/wasm-cc/` に版を固定した C のコンパイラを用意する。`uv` で入る Zig（PyPI の `ziglang`）が候補である。C のコンパイラなしで wasm にできる方法があれば、そちらを使ってよい
- Windows 向けの `cargo test --workspace` は、いまの PC と CI の道具だけで通るようにする

## 受け入れ基準

- **AC-1** 距離2つ、高さ1つ、面積1つを渡すと、3つのテーブルに合わせて4行が入る。名前、XYZ の座標、属性の値が渡した値と一致する。書いたバイト列を読み戻して確かめる
- **AC-2** 該当する計測がない種類のテーブルは作らない。計測が1つもなければエラーにする
- **AC-3** 規格で必須のものが揃っている。`application_id`、`user_version`、`gpkg_spatial_ref_sys` の必須の3行、`gpkg_contents`、`gpkg_geometry_columns`、範囲を調べる。SQLite の整合性の検査にも通る
- **AC-4** EPSG コードを渡すと、その番号が `srs_id` と形のデータの両方に入る。WKT があれば本文に入れ、なければ `undefined` にする。座標系を渡さないと `srs_id` が -1 になる
- **AC-5** 面の輪は閉じる。NaN と無限大、点の数が足りない計測は、理由と計測の名前が分かるエラーにする。panic しない
- **AC-6** 同じ名前の計測、引用符や絵文字を含む名前、空の名前をそのまま保存できる
- **AC-7** GeoPandas で読むと、テーブルの名前、行の数、座標、属性、EPSG コードが一致する。使ったバージョンと出力を記録に書く。Python の環境は一時フォルダに置き、コミットしない
- **AC-8** `pcv-gpkg` を `wasm32-unknown-unknown` 向けにビルドできる。ビルドした wasm を Node.js で動かし、AC-1 と同じ入力で正しいファイルができる。所有者の PC で使うコマンドを記録に書き、CI でもビルドを検査する
- **AC-9** いまの `crates/pcv-wasm` と `pcv_wasm_bg.wasm` は変わらない
- **AC-10** `npm run check:all`、`cargo test --workspace`、`cargo clippy --workspace --all-targets -- -D warnings` が通る

## 所有者の確認手順

画面は変わらないので、自動テストで確かめる。QGIS と画面での確認は GP-1b で行う。

## 記録

### 実装の記録 R1（2026-12-29、作業役）

#### 作ったもの

- `crates/pcv-gpkg` を足した。公開している関数は `write_geopackage(measurements, crs)` の1つで、失敗は `GpkgError` で返す。文は日本語にした
- 計測は `Measurement`（名前、点の列、値の列挙）、座標系は `Crs`（EPSG コード、名前、WKT をそれぞれ省ける）で受け取る
- データベースはメモリの中に作り、`sqlite3_serialize` でバイト列にする。入力の検査は、データベースを作る前に全部終える
- 画面からはまだ呼ばない。`crates/pcv-wasm`、`src/`、`src-tauri/`、`vendor/` は変えていない

#### 選んだ方法と、採らなかった案

| 選んだ方法 | 採らなかった案と理由 |
|---|---|
| `rusqlite` 0.40.2（公開 2026-08-08）。wasm32 では `sqlite-wasm-rs` 0.5.5 を使う | 0.44.0 は公開から19日だった。`libsqlite3-sys` の `bundled` だけでは、wasm32 に C の標準ライブラリがない |
| C のコンパイラは `ziglang` 0.16.0（公開 2026-04-15）を `tools/wasm-cc/` の uv で版固定する | C のコンパイラなしの方法は見つからなかった。指定せずにビルドすると `failed to find tool "clang"` になる。0.17.1（公開 2026-11-05）は新しいので使わない |
| `CC`・`AR`・`CFLAGS` の環境変数を `scripts/check-gpkg-wasm.mjs` が渡す | 別の変換用のスクリプトで引数を書き換える案。`CFLAGS` に `-target wasm32-freestanding` を足せば後の指定が勝つので、要らなかった。指定しないと zig は `wasm32-unknown-unknown` を読めずに失敗する |
| wasm の確認の関数は `examples/wasm_smoke.rs` に置く | 別のクレートを作る案。製品の口は汚れず、example で足りた |
| できた wasm のファイルは `node:sqlite` で読み戻す | wasm 側で読み戻す案。書いた側と別の読み手で確かめたかった |

- `wasm-bindgen` は `sqlite-wasm-rs` が依存しているので、wasm を動かすには CLI を通す必要がある。版は `Cargo.lock` の 0.2.128 と同じで、違うとスクリプトが止まる
- `Cargo.lock` は行が増えただけで、既存の依存の版は変わっていない

#### 依存のライセンス

| 依存 | 版 | ライセンス |
|---|---|---|
| `rusqlite` | 0.40.2 | MIT |
| `libsqlite3-sys` | 0.38.2（SQLite 3.53.2 を同梱） | MIT |
| `sqlite-wasm-rs` | 0.5.5（SQLite 3.53.0 を同梱） | MIT |
| `rsqlite-vfs` | 0.1.1 | MIT |
| `fallible-iterator`・`fallible-streaming-iterator`・`vcpkg` | 0.3.0・0.1.9・0.2.15 | MIT OR Apache-2.0 |
| `ziglang`（ビルドにだけ使う） | 0.16.0 | MIT |

SQLite 本体はパブリックドメインである。`sqlite-wasm-rs` に同梱の musl と printf の C のコードの表示は、GP-1b で wasm を配るときに確かめる。

#### 仕様で確かめたことと、決めたこと

GeoPackage の仕様は <https://www.geopackage.org/spec140/> を 2026-12-29 に読んだ。

- 必須の3行は `srs_id` が -1・0・4326 の行である。-1 と 0 は `organization` が `NONE`、`definition` が `undefined`
- 形のヘッダーは、XYZ の範囲（indicator 2）とリトルエンディアンにした
- `gpkg_geometry_columns` の `z` は 1（必須）にした
- 面の輪の向きは GeoPackage の仕様に指定がない。参照先の Simple Features の慣習に合わせ、上から見て反時計回りに揃える。時計回りに取った面は、始点を残して順番が逆になる。座標の値は変わらない
- `user_version` は 10300（1.3）にした。1.4 の機能は使っていない
- 空間索引（拡張）は作らない

次の扱いはシートに指定がなかったので、作業役が決めた。

- EPSG コードがなければ、WKT と名前を渡されても `srs_id` は -1 にして、どちらも書かない（GP-1 の「ファイルの中身」に合わせた）
- EPSG コードが 4326 で WKT があれば、必須の行の本文をその WKT にする。WKT がなければ WGS 84 の標準の本文を残す
- WKT の末尾の NUL は落とす
- EPSG コードの 0 と、`i32` に入らない番号はエラーにする
- 距離と高さの点は、ちょうど2点にする。3点以上は、余りを捨てることはせずにエラーにする
- 上方向が Z 軸でない計測を除くのは、呼ぶ側（GP-1b）の役目である。このクレートは上方向を受け取らない

#### 受け入れ基準と根拠

テストは `crates/pcv-gpkg/tests/write.rs` にある。

| AC | テストや確かめ方 |
|---|---|
| AC-1 | `four_measurements_become_four_rows_in_three_tables_with_their_values` |
| AC-2 | `only_the_tables_of_the_given_kinds_are_created`、`no_measurement_is_an_error` |
| AC-3 | `header_catalog_and_integrity_follow_the_specification`、`each_geometry_header_carries_the_xyz_envelope_and_the_srs_id` |
| AC-4 | `epsg_code_is_used_and_the_definition_is_undefined_without_wkt`、`wkt_becomes_the_definition_without_the_trailing_nul_of_las_records`、`epsg_4326_reuses_the_required_row`、`without_an_epsg_code_the_srs_id_is_minus_one`、`epsg_codes_outside_the_srs_id_range_are_errors` |
| AC-5 | `ring_is_closed_once_and_turns_counterclockwise_from_the_first_point`、`non_finite_coordinates_are_errors_that_name_the_measurement`、`non_finite_values_are_errors_that_name_the_measurement_and_the_column`、`too_few_points_are_errors_that_name_the_measurement`、`a_line_with_more_than_two_points_is_an_error_instead_of_dropping_points` |
| AC-6 | `names_are_stored_as_they_are` |
| AC-7 | 下の GeoPandas の出力（手で実行した。CI には入れていない） |
| AC-8 | `node scripts/check-gpkg-wasm.mjs`。CI の `invariants` ジョブにも足した |
| AC-9 | `git diff --stat 9f10068 -- crates/pcv-wasm src src-tauri vendor` の出力が空。`pcv_wasm_bg.wasm` は 2,133,553 バイトのまま |
| AC-10 | 下の「実行したコマンドと結果」 |

#### AC-7: GeoPandas で読んだ結果

環境は一時フォルダの uv の仮想環境で、geopandas 1.2.1、pyogrio 0.13.0、GDAL 3.12.4、shapely 2.2.0、pyproj 3.8.0。読ませたのは、テストと同じ入力から書いたファイルである。

```
== out/epsg.gpkg ['距離', '高さ', '面積']
-- 距離: rows=2 epsg=6677 crs=JGD2011 / Japan Plane Rectangular CS IX
   {'名前': '道路の幅', '距離_m': 13.0, '水平距離_m': 5.0, '高低差_m': 12.0} LINESTRING Z (-12000 -37000 10, -11997 -36996 22)
   {'名前': '歩道の幅', '距離_m': 2.0, '水平距離_m': 2.0, '高低差_m': 0.0} LINESTRING Z (-11990 -37010 11.5, -11990 -37008 11.5)
-- 高さ: rows=1 epsg=6677 crs=JGD2011 / Japan Plane Rectangular CS IX
   {'名前': '電柱', '高さ_m': 12.5} LINESTRING Z (-11980 -37020 9.25, -11980 -37020 21.75)
-- 面積: rows=1 epsg=6677 crs=JGD2011 / Japan Plane Rectangular CS IX
   {'名前': '敷地', '面積_m2': 100.0, '周長_m': 40.0} POLYGON Z ((-11970 -37040 8, -11960 -37040 8.5, -11960 -37030 9, -11970 -37030 8.25, -11970 -37040 8))
```

wasm で書いたファイルも、同じテーブル、行、値、EPSG コードで読めた。ほかに次も読んだ（座標の値は入力のままで、座標系の扱いだけを見た）。

| 渡した座標系 | GeoPandas の読み |
|---|---|
| 6677 と WKT1 の本文 | `epsg=6677` |
| 6677 と、高さの座標系を含む複合の WKT（`COMPD_CS`） | `epsg=6677`。高さの座標系は読みに出ない |
| 4326（WKT なし） | `epsg=4326 crs=WGS 84` |
| なし | `epsg=None crs=Undefined Cartesian SRS` |

#### AC-8: wasm

所有者の PC（と CI）で使うコマンド。

```sh
node scripts/check-gpkg-wasm.mjs
```

`uv`、rustup の `wasm32-unknown-unknown`、`wasm-bindgen` の CLI 0.2.128 が要る。ビルドだけなら `--build-only` を付ける。初回は Zig（約 94 MB）を取得する。

```
wasm_smoke.wasm: 1902658 bytes, gzip 633231 bytes
pcv_gpkg_smoke_bg.wasm: 1426765 bytes, gzip 572813 bytes
OK: the GeoPackage written by the wasm in Node.js v22.16.0 has the expected contents
```

配るときに近いのは下の行（`wasm-bindgen` を通した後。SQLite 込みで約 1,393 KB、gzip で約 559 KB）である。固定の入力を持つ確認用の wasm なので、GP-1b で作る wasm とは少し違う。

リポジトリのパスに空白があると、`cc` が環境変数を空白で区切るので使えない。スクリプトは理由を示して止まる。

#### 壊すと落ちることの確認

`src/` を1か所ずつ一時的に壊して `cargo test -p pcv-gpkg --test write` を走らせ、元に戻した。20 通りすべてでコンパイルは通り、テストが落ちた。

- AC-1: 水平距離と高低差の入れ替え、点の座標のずれ
- AC-2: 空のテーブルも作る、計測なしを通す
- AC-3: `application_id`、`user_version`、`srs_id` = 0 の行を書かない、`z` の値、範囲の値
- AC-4: -1 を別の値にする、WKT を使わない、形の `srs_id` を 0 にする、NUL を残す
- AC-5: 輪を閉じない、向きを揃えない、座標の検査を外す、値の検査を外す、面の点の下限を外す、線の3点目を通す
- AC-6: 名前の前後の空白を削る

AC-8 は、固定の入力の名前を1つ変えて `node scripts/check-gpkg-wasm.mjs` を走らせ、`AssertionError` で落ちることを確かめてから戻した。

#### 実行したコマンドと結果

- `npm run check:all`: 1回目は `vitest` だけが FAILED だった。出力の末尾だけを残していて、落ちたテストの名前は分からない。`npx vitest run` を単独で走らせると `Test Files 166 passed (166)` だった。もう一度 `check:all` を全部走らせると、13 項目すべて OK だった（`Tests 2153 passed | 40 skipped`）
- `cargo test --workspace`: 終了コード 0。`pcv-gpkg` は `16 passed`
- `cargo clippy --workspace --all-targets -- -D warnings`: `check:all` の中で OK
- コミットの後に `cargo test -p pcv-gpkg`、`npm run check:docs`、`npm run check:comments`、`npx vitest run scripts/book-ci-facts.test.mjs`（10 passed）を走らせ直して、通った

#### 確かめていないこと

- GitHub Actions の実行。`invariants` ジョブに足した手順（`setup-uv`、`wasm-bindgen-cli` の導入、Linux の zig でのビルド）は一度も動かしていない。ジョブが伸びる時間も分からない
- QGIS、ブラウザ、Android、デスクトップの画面
- ブラウザでの wasm の実行（Node.js でだけ動かした）
- GeoPackage の適合性の試験ツール

#### GP-1b への引き継ぎ

- Web 版では、`wasm-bindgen` を付けた別の cdylib を作り、`build:wasm` と `pages.yml` にも同じ C のコンパイラの指定が要る
- デスクトップ版は `pcv-gpkg` をそのまま依存に足せる（MSVC でビルドとテストが通った）

#### 監査 R1 を受けた追加の引き継ぎ（R2 で追記）

1. 画面は、距離の高低差と高さを絶対値で出す（`src/state/measure.ts` の `measurementLabelLines`）。GP-1b も絶対値を渡す。GP-1 の AC-1「画面の計測と一致」に合わせた、メインの判断である。このクレートは渡された符号のまま書く
2. 距離をメートルに直す式は `hypot(horizontal * h, vertical * v)`（`src/state/units.ts` の `formatDistance3d` と同じ）。`h` と `v` は、水平と高さの単位をメートルに直す倍率である
3. 単位が分からない点群で列に何を入れるかは、GP-1b の前に所有者が決める
4. XY が同じ「高さ」の線は、上から見ると長さが 0 になる。QGIS でどう見えるかは未確認
5. 自己交差の面は、そのまま書く
6. `crates/pcv-core/src/crs/mod.rs` の `epsg_from_wkt` は、`VERT` より前で最後に現れる `AUTHORITY["EPSG",…]` を取る。座標系の本体に番号のない WKT では、単位などの番号を拾う可能性がある（コードを読んだだけで、実行しては確かめていない）。GP-1b の前に確かめる
7. wasm を配るときのライセンス表示に `foldhash`（Zlib）も入れる。`rsqlite-vfs` → `hashbrown` を通して wasm に入る

### 実装の記録 R2（2026-12-29、作業役）

監査 R1 は APPROVE（must 0、should 3、nit 4）だった。指摘のうち作業役に届いた内容と、対応は次のとおりである。

| 指摘 | 対応 |
|---|---|
| F-1（should）座標がビット単位で入ること、負の高低差、空の WKT と名前、輪の向きの始点の引き算に、落ちるテストがない | テストを3件足した（下の一覧）。`src/` は変えていない |
| F-2（should）同じ点を3つ渡すと「2 点」と出て、4つだと通る | 面は「違う位置の頂点が3つ未満」ならエラーにした。位置は XYZ で比べ、離れた場所の重複も1つに数える。文は「違う位置の頂点が 3 つ以上要る。同じ位置の頂点を1つに数えると N つ」。通る面は、渡された頂点をそのまま書く |
| F-3（should）引き継ぎが足りない | 上の「追加の引き継ぎ」に7点を足した |
| F-5（nit）`uv` がないときと `--out-dir` の値がないときの文 | `scripts/check-gpkg-wasm.mjs` が理由を出して、終了コード 1 で止まる。値の検査はビルドの前にする |
| F-4・F-6（nit） | 指摘の内容が作業役に届いていないので、ここには書けない。メインが監査の記録に残す |

- F-2 で、エラーの種類に `NotEnoughPositions` を足した。`NotEnoughPoints` は線の点の数だけに使う
- 1直線の面と自己交差の面は、GP-1 のとおりそのまま書く

足したテスト（`crates/pcv-gpkg/tests/write.rs`）。

- `coordinates_and_values_are_stored_bit_for_bit_including_negative_ones`
- `an_empty_name_or_wkt_of_the_crs_counts_as_not_given`
- `a_tiny_ring_at_large_coordinates_still_turns_counterclockwise`
- `a_ring_needs_three_different_positions_however_many_points_are_given`
- `repeated_collinear_and_crossing_vertices_are_written_as_given`

次の変更を一時的に入れて、どれもコンパイルが通り、テストが落ちることを確かめて戻した。

- 座標を `f32` にする、値を `f32` にする、値を絶対値にする
- 空の WKT を除かない、空の名前を除かない、輪の向きの計算で始点を引かない
- 面の位置の検査を外す、位置でなく点を数える、輪の隣り合う重複を消す

R2 のコードのコミットの後に実行した結果。

- `npm run check:all`: 13 項目すべて OK（`Test Files 166 passed`、`Tests 2153 passed | 40 skipped`）。今回は `vitest` は落ちなかった
- `cargo test --workspace`: 終了コード 0。合計 563 passed、0 failed、4 ignored。`pcv-gpkg` は 21 passed
- `node scripts/check-gpkg-wasm.mjs`: OK。`wasm-bindgen` を通した後の wasm は 1,427,571 バイト（gzip 572,905 バイト）
- `yomiyasu_lint`（`--doc-type formal`）: このシート、`TaskSheets/RECURRENCE.md`、`docs/book/src/rust/pcv-gpkg.md` は、どれも error 0 件。GP-1a で足した範囲に直すべき warn はない
- `scripts/check-gpkg-wasm.mjs` の2つの停止は、`PATH` から `uv` を外した実行と、`--out-dir` に値を付けない実行で確かめた

### 監査の記録（2026-12-29、ループの監査役）

R1、R2、再発防止策 R1 のどれも APPROVE だった。R1 の should 3件と F-5 は「実装の記録 R2」で直した。残りの nit は次のとおり扱う。

| 指摘 | 内容 | 扱い |
|---|---|---|
| F-4 [nit] | 計測の名前の途中に NUL があると、SQLite には入るが、GDAL で読むと後ろが切れる | 画面から入る見込みは低いので直さない |
| F-6 [nit] | CI の `setup-uv@v7` は uv 本体の版を固定していない。Zig は `uv.lock` のハッシュで固定している | そのままにする |
| F-7 [nit] | wasm の依存の `foldhash`（Zlib）がライセンスの表にない | 追加の引き継ぎの7に入れた |
| F-8 [nit] | 頂点の位置を XYZ で比べることを固定するテストがない | GP-1b で `pcv-gpkg` を直すときにテストを足す |

- 監査役が、GDAL の `validate_gpkg.py`（v3.12.4）で、自作の 24 ファイルと wasm の 1 ファイルを検査し、すべて通った
- 断られる面が1つあると、ファイル全体を書き出せない。その計測を除いて続けるかは GP-1b で決める
- `gh run view` で見た直近6回の CI では、`invariants` は 20〜33 秒、いちばん長い `rust` は 580〜650 秒だった。足した検査の時間は、この PR の CI で確かめる
