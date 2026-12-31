# なぜこのクレートが vendor/ にあるのか

これは [`copc-core` 0.9.0](https://crates.io/crates/copc-core) の複製で、変えたのは `Cargo.toml` の1行だけである。`src/` は変えていない。

- 上流: https://github.com/roteiro-gis/copc-rust
- ライセンス: MIT OR Apache-2.0（本プロジェクトと同じ。改変して再配布できる）
- 取り込み元: crates.io の 0.9.0 パッケージ

## 何を変えたか

`Cargo.toml` の依存を `las = "0.10"` から `las = "0.11.3"` にした。

## なぜ要るか

本プロジェクトは、可変長チャンクの `seek` が正しく、壊れたデータを安全に断る `laz` 0.14.0 を使う。`laz` 0.14 に依存する `las` は 0.11.3 からである。

`copc-core` は公開する関数で `las` の型（`las::Header`、`las::Point` など）を受け渡す。`copc-core` だけが `las` 0.10 のままだと、アプリの `las` 0.11 とは同じ名前の別の型になり、ビルドが通らない。
2026-12-31 の時点で、`copc-reader` は 0.10.1 でも `las` 0.10 に依存している。

`Cargo.toml.orig` は crates.io のパッケージに入っていた元のファイルで、変えていない。

## いつ外せるか

上流の `copc-core` が `las` 0.11.3 以降に依存する版を出したとき。ルートの `Cargo.toml` と `crates/pcv-wasm/Cargo.toml` の両方の `[patch.crates-io]` から `copc-core` の行を消す。
`copc-reader` と `copc-writer` の複製の `Cargo.toml` も、同じ `las` と `laz` の版にそろえておく。
