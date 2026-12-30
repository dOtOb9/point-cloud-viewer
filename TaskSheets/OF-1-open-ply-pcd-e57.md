# OF-1: Windows 版と Android 版で PLY・PCD・E57 を1つだけ開けるようにする

- 元: 2026-12-30 の実機の検証（main f1ccf31 のビルド。Windows 11 と OPPO Pad Air）

## 目的

Windows 版と Android 版で PLY・PCD・E57 を1つ選んで開くと、必ず次のエラーになる。設計書では対応している形式なので、開けるようにする。

```
変換エラー ヘッダーの読み取りに失敗した (…\pcv-c.ply): the file signature is not 'LASF': [112, 108, 121, 10]
```

## 原因

1. `src-tauri/src/conversion.rs` の `decide_and_start` は形式を見分ける前に `copc_detect::is_copc_reader` を呼ぶ。この関数は LAS として読むので、LAS でないファイルはここでエラーになる
2. 形式は拡張子だけで見分けている（`import::detect_format`）。Android の `content://` の URI には `msf%3A1000000303` のように拡張子の無いものがあり、1 を直しても LAS として扱われる

## 直し方

ファイルの先頭の印を読んで形式を見分ける。印で決まらず、LAS としても読めないときだけ拡張子を使う。
見分ける関数は `crates/pcv-convert` に置き、Tauri 無しでテストできるようにする。

## 範囲

- 触ってよい: `crates/pcv-convert/src/`、`src-tauri/src/conversion.rs`、それぞれのテスト、設計書の変換の章と `pcv-convert` の章、このシートの記録
- 範囲外: 複数のファイルを開く経路、Web 版、Android のファイル名の表示、エラーの文の英語

## 受け入れ基準

- **AC-1** PLY・PCD・E57 は、拡張子が無い名前でも、先頭の印から形式が決まる
- **AC-2** COPC・LAS・LAZ の判定は今と変わらない。拡張子が `.ply` でも中身が LAS なら LAS として扱う
- **AC-3** どの形式でもないファイルと空のファイルは、今と同じくエラーになる。panic しない
- **AC-4** 見分けた後も、ファイルを先頭から読める。見分けるために読む量はファイルの大きさによらず一定にする
- **AC-5** Windows 版の実機で、PLY・PCD・E57 が開いて点が表示される
- **AC-6** Android 版の実機で、PLY・PCD・E57 が開いて点が表示される
- **AC-7** `npm run check:all` が全部 OK。`cargo test -p pcv-convert` が通る

## 確かめ方

- 上のテスト
- 所有者の確認手順: Windows 版で PLY・PCD・E57 のファイルを1つずつ開き、点群が表示されること

## 記録
