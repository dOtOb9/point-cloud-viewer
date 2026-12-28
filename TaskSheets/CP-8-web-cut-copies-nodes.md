# CP-8: Web 版のカットも、箱を圧縮したまま写す

- 元: [CP-0](./CP-0-processing-survey.md)。CP-1 と CP-9 の後に始める

## 目的

Web 版のカットでも、範囲に丸ごと入るノードを圧縮したまま写し、境目のノードだけを詰め直す。

## いまの形

- Web 版のカット（`crates/pcv-wasm/src/extract.rs`）は CP-1 の前の方式のまま。範囲の点を全部伸長し、LOD を作り直し、全部圧縮し直す。1つの Worker で動く
- デスクトップ版は CP-1 で、渋谷の 30% のカットが 54 秒から 4.6 秒になった。読んだ 786 ノードのうち、写したのは 564、詰め直したのは 217
- Web 版の時間は測っていない。Web 版の 6,700万点の結合では、74 秒のうち圧縮が 44.7 秒だった（以前の記録）
- CP-1 のノードの選択と切り分けは `crates/pcv-convert/src/extract.rs` にあり、スレッドを使うので wasm では動かない

## 方針

- ノードの選択・点の判定・詰め直しのうち、スレッドを使わない部分を `crates/pcv-core` に移し、デスクトップ版と Web 版で同じものを使う
- まず1つの Worker で順に処理する。複数の Worker に分けるのは、測って足りないと分かったら別のタスクにする

## 範囲

触ってよい: `crates/pcv-core/src/`、`crates/pcv-convert/src/extract.rs`、`crates/pcv-wasm/src/extract.rs`、`src/datasource/worker/tools.ts`、`src/wasm/`（作り直した生成物）、それぞれのテスト、このシートの記録

## 受け入れ基準

- **AC-1** 同じ点群と範囲で、Web 版の出力の点がデスクトップ版と同じ
- **AC-2** `pcv-core` と `pcv-wasm` が `wasm32-unknown-unknown` でビルドでき、ブラウザで panic する標準ライブラリの機能を使わない
- **AC-3** 抱える量が点数でなくノード1つ分と出力の書き込み分に収まる。テストがある
- **AC-4** デスクトップ版の CP-1 のテストが全部通り、autzen のカットの時間が前より遅くならない
- **AC-5** `e2e/web-tools.spec.ts` のカットが通る
- **AC-6** 同じ PC のブラウザで、autzen の 30% のカットの時間を前後で測り、記録に書く
- **AC-7** `npm run check:all` が全部 OK

## 確かめ方

- 上のテストと計測
- 所有者の確認手順: Web 版で autzen をカットし、境目と色を見る。狭く切ったときに遠くから粗く見えることは、CP-1 と同じ

## 記録
