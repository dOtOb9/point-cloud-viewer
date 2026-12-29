# pcv-gpkg: 計測の GeoPackage

`crates/pcv-gpkg` は、計測の名前、座標、長さと面積、座標系を受け取り、GeoPackage（`.gpkg`）のバイト列を返すクレートです（GP-1a）。
画面の書き出しボタンと保存はまだありません（GP-1b で作ります）。仕様は [GP-1 のタスクシート](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/GP-1-geopackage-export.md) にあります。

## 呼び出し方

公開している関数は `write_geopackage(measurements, crs)` の1つです。1回の呼び出しで1つのファイルを作り、座標系は1つだけ受け取ります。

- 計測（`Measurement`）は名前、点の列、値（`MeasurementValues`）を持ちます。長さと面積はメートルに直した値を呼ぶ側が渡し、このクレートでは計算しません
- 座標系（`Crs`）は EPSG コード、名前、WKT の本文をそれぞれ省けます。EPSG コードがなければ `srs_id` は -1 で、名前と WKT は書きません
- 座標は渡された値のまま書き、変換しません。上方向が Z 軸でない計測を除くのは呼ぶ側の役目です

## ファイルの中身

| テーブル | 形 | 値の列 |
|---|---|---|
| `距離` | LineString Z | `距離_m`・`水平距離_m`・`高低差_m` |
| `高さ` | LineString Z | `高さ_m` |
| `面積` | Polygon Z | `面積_m2`・`周長_m` |

どのテーブルにも `fid`、`geom`、`名前` があります。該当する計測がない種類のテーブルは作りません。
面の輪は閉じ、上から見て反時計回りに揃えます（始点は変えません）。違う位置の頂点が3つに満たない面はエラーにします。それ以外は、重なった頂点や交差した辺があっても、渡された頂点をそのまま書きます。規格の版は 1.3（`user_version` = 10300）で、空間索引は作りません。

## ソースの分け方

| ファイル | 持つもの |
|---|---|
| `src/write.rs` | 入力の検査、テーブルの作成と行の追加、`gpkg_contents`・`gpkg_geometry_columns` |
| `src/spatial_reference.rs` | `Crs` と `gpkg_spatial_ref_sys` |
| `src/geometry.rs` | GeoPackage の形のバイト列（ヘッダーと WKB）、範囲、面の輪 |
| `src/measurement.rs`・`src/error.rs` | 受け取る型と、画面に出すエラー |

データベースは `rusqlite` でメモリの中に作り、`sqlite3_serialize` でバイト列にします。抱える量は計測の数と名前の長さに比例し、点群の点数には比例しません。

## wasm のビルド

SQLite は C のコードなので、wasm にするには C のコンパイラが要ります。`tools/wasm-cc` の uv のプロジェクトが版を固定した Zig（PyPI の `ziglang`）を持ち、次のスクリプトがその `zig cc` を使います。PC 全体には何も入れません。

```sh
node scripts/check-gpkg-wasm.mjs
```

`examples/wasm_smoke.rs`（固定の計測で `write_geopackage` を呼ぶだけの、確認用の関数）を wasm にし、Node.js で動かして、できたファイルを `node:sqlite` で読み戻します。
`uv`、rustup の `wasm32-unknown-unknown`、`Cargo.lock` と同じ版の `wasm-bindgen` の CLI が要ります。ビルドだけなら `--build-only` を付けてください。
wasm32 で使う SQLite は、`sqlite-wasm-rs` に含まれるものです。時刻などを JavaScript から取るので、`wasm-bindgen` を通す必要があります。
