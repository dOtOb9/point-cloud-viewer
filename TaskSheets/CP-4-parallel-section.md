# CP-4: 断面図と断面線の読み込みを並列にする（デスクトップ版）

- 元: [CP-0](./CP-0-processing-survey.md)。CP-3 の部品を使う。Web 版は読み込みを CP-10 で速くし、その間ノードが読めないことを CP-9 で直す

## 目的

断面のパネルを開いてから図が出るまでの時間を縮める。図の点は今と変えない。

## いまの形

- `crates/pcv-core/src/profile.rs:195` の `read_section_profile` が全ノードを順に読んで点を断面に投影する。autzen 全体で 5.62 秒（Rust だけの実測。CP-10 の後に測り直す）
- 点が上限を超えると、図の格子の各マスに最初に来た点だけを残す（同 180 行）。ノードの順番が変わると、残る点が変わる
- 断面線（`crates/pcv-core/src/section_line.rs:404` の `read_nodes`）も1スレッドで、同じ範囲を「布の準備」と「分類」の2回読む。布の計算は DTM と同じ `csf.rs` を使う
- どちらも `pcv-core` にあり、Web 版も同じ関数を使う。`pcv-core` は wasm でビルドするので、スレッドを使えない

## 方針

- `pcv-core` には「ノードの点を受け取って足す」部分を残し、読む部分と分ける。Web 版は今のとおり順に読み、デスクトップ版は CP-3 の部品で並列に読んで、順番どおりに渡す

## 範囲

触ってよい: `crates/pcv-core/src/profile.rs`、`crates/pcv-core/src/section_line.rs`、`crates/pcv-convert/src/` の新しいファイル1つ、`src-tauri/src/` の断面のコマンド、それぞれのテスト、このシートの記録

## 受け入れ基準

- **AC-1** `read_section_profile` の出力が、間引く場合も間引かない場合も、前とバイト単位で同じ
- **AC-2** 断面線の結果（地面の点と線）が前と同じ
- **AC-3** `pcv-core` にスレッドを足さず、`wasm32-unknown-unknown` でビルドできる。Web 版の断面の E2E（`e2e/web-tools.spec.ts`）が通る
- **AC-4** 抱える点の量が CP-3 の予算に収まる
- **AC-5** autzen と渋谷のカット結果で、図と断面線の時間を前後で測り、記録に書く
- **AC-6** `npm run check:all` が全部 OK

## 確かめ方

- 上のテストと計測
- 所有者の確認手順: デスクトップ版で断面を作り、図と断面線が前と同じ形で出ること

## 記録
