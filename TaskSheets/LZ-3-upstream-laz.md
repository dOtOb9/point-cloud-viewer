# LZ-3: `laz` の複製をやめて、本家の 0.14.0 を使う

- 日付: 2026-12-31
- 依頼: 所有者「本家のやつ入れない？」
- 関係: 壊れた点群で終了しないようにする作業（LZ-1、PR #32。このブランチには入っていない）、`laz` の複製を置いた理由（[L2-layer-tools.md](./L2-layer-tools.md) の L2-G）

## 目的

`vendor/laz` は `laz` 0.12.2 の複製（約14,600行）で、可変長チャンクの `seek` を1か所直すために置いた。PR #32 はこの複製をさらに直して、壊れた点群でアプリが終了しないようにする。
本家の 0.14.0 は、変更履歴によるとこのどちらも直している。複製を消して本家を使えば、自分たちで保つコードが減る。

## 直し方

1. `las` を 0.11.3 に、`laz` を 0.14 に上げ、`vendor/laz` を消す
2. `copc-core` 0.9.0 の複製を `vendor/copc-core` に置き、`las` の版だけを 0.11.3 にする。`copc-core` は公開する関数で `las` の型を受け渡し、`las` 0.10 に依存しているので、そのままではビルドが通らない
3. PR #32 のうち、`copc-reader` を直した所とテスト `bounded_allocation.rs` を移す。階層に書かれた点数で巨大な確保をする問題は `copc-reader` にあり、`laz` を上げても残るため

次の案は採らなかった。

- `copc-reader` も本家の 0.10.1 にする: 階層が複数ページのファイル（`sofi.copc.laz`）を断る検査が残っている。`las` も 0.10 のまま
- `las` 0.10 のまま `laz` だけを上げる: `las` 0.10 は `laz` 0.12 に依存する

## 範囲

- 触ってよい: 各 `Cargo.toml` と `Cargo.lock`、`vendor/`、`crates/pcv-convert/tests/bounded_allocation.rs`、作り直した `src/wasm/pcv-wasm/`、設計書と `ARCHITECTURE.md` の vendor の説明
- 範囲外: アプリの Rust のコード、`las` が読む前の検査（LZ-2。`las` 0.11.3 でも、末尾の追加情報の長さをそのまま確保する）

## 受け入れ基準

- **AC-1** `vendor/laz` が無い状態で、可変長チャンクの範囲読みのテスト `range_of_variable_chunk_copc_matches_the_same_slice_of_a_full_read` が通る
- **AC-2** 壊れたファイルのテスト `bounded_allocation.rs` が通る
- **AC-3** `beer.laz` を変換した COPC の点が直す前の main で変換したものと一致する
- **AC-4** 変換が直す前より遅くならない
- **AC-5** 階層が複数ページの `sofi.copc.laz` が開ける
- **AC-6** wasm を作り直し、Web 版の E2E が通る

## 記録

### 実装の記録（2026-12-31）

ベースは `origin/main` の `2e44ad9`。アプリの Rust のコードは変えていない。

| AC | 結果 | 根拠 |
|---|---|---|
| AC-1 | 満たした | `vendor/laz/PATCH.md` に外してよい条件として書いてあったテスト。`crates/pcv-wasm` の 61 件が通った（1 件は飛ばす指定） |
| AC-2 | 満たした | `bounded_allocation.rs` の 19 件が通った（1 件は時間がかかるので飛ばす指定）。無作為に壊した 300 個のファイルで panic は 0 件だった。飛ばす指定の1件（20,000 個）を監査役が走らせると、メモリの上限は超えず、panic は 13 件だった（PR #32 の記録では 335 件）。EVLR の長さが壊れたファイルは `las` に読ませていない（300 個中 2 個、20,000 個中 245 個） |
| AC-3 | 満たした | `beer.laz`（66,848,096 点）を両方で変換し、`compare_copc_nodes` で 1,330 ノードの点が一致した。比べたのは画面に渡す値で、LAS のすべての項目ではない |
| AC-4 | 差は見えなかった | 下の「計測」 |
| AC-5 | 満たした | `pcv_core::CopcFile` で開き、13,163 ノードの階層と、間を空けて選んだ約 40 ノードを読めた |
| AC-6 | 満たした | `npm run build:wasm` で作り直し、`npx playwright test --workers=2` の 20 件が通った |

#### PR #32 のテストで変えたところ

`laz` 0.14.0 は同じ壊れ方を断るが、エラーの文が違う。5 件のテストの期待する文を本家のものに合わせた。
`a_gps_time_layer_that_keeps_switching_sequences_is_an_error` は、本家では系列の切り替えより前の検査で断る。切り替えの上限は本家のテストが見ている。名前を `a_gps_time_layer_filled_with_ff_is_an_error` に変えた。
`more_chunks_than_bytes_before_the_chunk_table_are_refused` は、本家では表が途中で切れていることだけを見るので、`a_chunk_table_that_ends_too_early_is_an_error` に変えた。

`copc-reader` を直す前は `a_huge_node_point_count_in_the_hierarchy_is_an_error` が 292,057,775,992 バイトを確保しようとして終了した。直しを移すと通った。

#### 計測

`convert_timings` で `beer.laz` を変換した。P コアに固定し、交互に3回ずつ測った。ほかの軽い作業と並べて走らせている。

| 版 | 全体（秒） |
|---|---|
| `laz` 0.14.0 | 37.77, 42.67, 36.09 |
| 今の main（`vendor/laz` 0.12.2） | 36.56, 40.60, 40.93 |

ぶれが差より大きいので、速くなったとも遅くなったとも言えない。

出力の大きさは 494,844,694 バイトと 494,844,667 バイトで、バイトは一致しない。同じバージョンで2回変換してもハッシュが変わるので、バージョンの違いによるものとは言えない。監査役が `autzen` で見た大きさの差も、同じバージョンで変換を繰り返したときのぶれに収まった。

#### 残ったこと

- `las` 0.11.3 も末尾の追加情報（EVLR）の長さをそのまま確保する（`src/raw/vlr.rs`）。PR #32 が LZ-2 として残した問題は、この作業では直らない
- ヘッダーの点レコード長だけが LASzip の VLR と違うと、並列の読み方で panic する。これも LZ-2 の対象で、本家 0.14.0 でも起きる（監査役が確かめた）
- PR #32 は点データのバイト数より多いチャンクの数を断っていた。本家は断らない。32,559 バイトのファイルから約 800 MB のチャンクの表を作れた（監査役が試した。今の main でも同じ）。LZ-2 の検査に足す
- wasm は 2,148,380 バイトから 2,186,417 バイトに増えた

#### 実行したコマンドと結果

| コマンド | 結果 |
|---|---|
| `cargo test --workspace` | 653 件が通り、5 件は飛ばす指定（最後の形で実行。`src-tauri` も含む） |
| `cargo test -p pcv-convert --test bounded_allocation` | 19 件が通った |
| `cargo test --manifest-path vendor/copc-writer/Cargo.toml` | 43 件が通った |
| `cargo test`（`crates/pcv-wasm`） | 61 件が通った |
| `cargo clippy`（`pcv-core`・`pcv-convert`・`pcv-import`・`pcv-project`、wasm32 向けの `pcv-wasm`） | 警告なし |
| `npm run check:docs`・`check:comments`・`check:wasm-paths`、`cargo fmt --all -- --check` | 通った |

`copc-writer` は単体でも検査するので、`[patch.crates-io]` だけでは足りなかった。`copc-reader` と `copc-writer` の `Cargo.toml` から `vendor/copc-core` を直接指している。

#### 確かめていないこと

- Android とデスクトップのアプリで点群を開くこと（テストと変換の道具でだけ確かめた）
