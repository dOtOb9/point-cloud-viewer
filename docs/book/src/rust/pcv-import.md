# pcv-import: PLY・PCD・E57 の読み込み（デスクトップと Web で共通）

`crates/pcv-import` は、PLY・PCD・E57 のファイルから点を1点ずつ取り出す部分と、変換の出力の決まりのうち両方の版で同じもの（scale/offset の選び方、元の LAS ヘッダーからの `CopcWriteMetadata`）を持つクレートです。
デスクトップ版の `pcv-convert` と Web 版の `pcv-wasm` の両方がパスで依存します（RF-7。それまでは `pcv-wasm` に同じコードの写しがありました）。

## なぜ別のクレートにしたか

`pcv-wasm` が `pcv-convert` に直接依存すると、`pcv-convert` が使う並列の機能（`las` の `laz-parallel` など）が wasm32 のビルドに入ってしまいます。
`pcv-import` は `rayon` にも `copc-writer` の機能（フィーチャ）にも依存しないので、どちらからも使えます。
CI の `invariants` ジョブが、`pcv-import` が wasm32 でビルドできることと、`pcv-wasm` の依存に `rayon` が無いことを確かめます。

`pcv-import` はルートのワークスペースに入っています。`pcv-wasm` はワークスペースの外にあり（Windows の CI の clippy・test が壊れるため）、`path = "../pcv-import"` で参照します。

## 中身

| ファイル | 持つもの |
|---|---|
| `src/lib.rs` | `RawPoint`（x・y・z・16bit の色・強度） |
| `src/ply.rs` | `PlyReader`（`open`・`has_color`・`declared_point_count`・`next_point`）と `PlyError`。自前の実装 |
| `src/pcd.rs` | `PcdReader` と `PcdError`。`pcd-rs` を包む。`binary_compressed` は展開後 512MiB を超えると開く前に断る |
| `src/e57.rs` | `raw_point_from_e57`（E57 の1点を `RawPoint` にする）。読み進め方は両方の版で違うので共通にしていない（下） |
| `src/scale.rs` | `choose_scale_offset`（座標の値域から LAS の scale/offset を選ぶ） |
| `src/write_metadata.rs` | `copc_write_metadata_with_wkt`（CRS の WKT は呼ぶ側が決めて渡す）と `decode_wkt_bytes` |

読み込みは**呼ぶ側が1点ずつ引き出す形**（`next_point`）です。Web 版は `feed` の呼び出しごとに少しずつ読むためこの形が要り、デスクトップ版は `PointSource::for_each_point` の中で `next_point` を回します。

## 両方の版で違うところ（残したもの）

- **エラーの文**: 型（`PlyError`・`PcdError`）は共通です。画面に出る文は、デスクトップは型の文に「PLYの読み込みに失敗した: 」などを付けたもの、Web は `pcv-wasm` の `ply_import.rs`・`pcd_import.rs` の `web_message` が前からの文に写したものです。2つの文を揃えるのは画面の変更なので、整理には入れていません
- **CRS の WKT**: デスクトップは CRS の上書き（`crs_override.rs`）を解決した WKT、Web はヘッダーの WKT をそのまま渡します
- **E57 の読み進め方**: Web の `E57Stream` は、`feed` をまたいでイテレータを持つために `unsafe` の自己参照を使います。デスクトップは安全な `for` で足りるので、`unsafe` をデスクトップに広げないよう、共通にしたのは1点の変換だけです
