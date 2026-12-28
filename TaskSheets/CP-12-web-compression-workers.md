# CP-12: Web 版の書き出しの圧縮を、複数の Worker に分ける

- 元: [CP-0](./CP-0-processing-survey.md)。[CP-9](./CP-9-web-tools-keep-nodes-loading.md) の後に始める

## 目的

Web 版の変換・結合・フィルタ・DTM で、最後に COPC を書き出す時間を縮める。

## いまの形

- LAZ の伸長は最大8 Worker に分けているが、LOD の作成と圧縮は1つの Worker で動く
- 渋谷の LAS 1枚（620万点）の変換は 6.49 秒で、ノードの圧縮が 3.26 秒だった。以前の記録では、6,700万点の結合の 74 秒のうち圧縮が 44.7 秒
- autzen の DTM と ROR では、最後の進捗が出てから終わるまでに 7.1 秒と 5.8 秒かかった。この間に LOD の作成と圧縮をする
- `finish()` は1回の呼び出しで全部を書くので、途中で中止も進捗の表示もできない
- GitHub Pages では `SharedArrayBuffer` を使えない（ADR-0020）ので、点は Worker の間でコピーか譲渡で渡す

## 進め方

1. autzen の全点を、ノードごとの点のバイト列にして Worker に渡し、圧縮して返す試作を作る。Worker の数を 1・2・4・8 にして時間を測る
2. 4 Worker で圧縮の時間が半分以下にならなければ、実装せずに測った結果だけを記録する
3. 半分以下になったら、`finish()` を「圧縮する点を出す」「圧縮した結果を書く」に分け、間を Worker に渡す

## 範囲

触ってよい: `crates/pcv-wasm/src/`、`vendor/copc-writer/src/`、`src/datasource/worker/`、`src/datasource/` の圧縮の Worker（新しいファイル1つ）、`src/wasm/`（作り直した生成物）、それぞれのテスト、このシートの記録

## 受け入れ基準

- **AC-1** 1 の計測の結果を、実装の前に記録に書く
- **AC-2** 実装した場合、出力の COPC の点・階層・ヘッダーが前と同じ
- **AC-3** 渡している途中の点のバイト数に上限があり、超えないテストがある。スマホでは Worker を1つにする（LAZ の伸長と同じ。`decompress-partition.ts` の `MAX_DECOMPRESS_WORKERS_MOBILE`）
- **AC-4** 圧縮の途中で中止でき、進捗が進む。Worker のエラーは画面に出る
- **AC-5** 変換・結合・DTM・ROR の時間を前後で測り、記録に書く
- **AC-6** `e2e/web-conversion.spec.ts` と `e2e/web-tools.spec.ts` が通る。`npm run check:all` が全部 OK

## 確かめ方

- 上のテストと計測
- 所有者の確認手順: Web 版で LAS を変換し、変換の内訳の圧縮の時間を前と比べる

## 記録
