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

### したこと（2026-12-30）

- `crates/pcv-convert/src/source_kind.rs`（新規）: `identify` が先頭の 1024 バイトを読み、E57・PLY・PCD の印を探す。無ければ LAS として読んで COPC か LAS/LAZ かを決め、それも失敗したときだけ拡張子を使う
- `src-tauri/src/conversion.rs`: `decide_and_start` が `identify` の結果で経路を選ぶ
- `crates/pcv-convert/src/copc_detect.rs`: COPC を作るテスト用の関数を、`source_kind` のテストからも使えるようにした
- 設計書: `flows/conversion.md` と `rust/pcv-convert.md`

### この方法を選んだ理由

採らなかった案は`is_copc_reader` より先に拡張子を見る方法。変更は小さいが、拡張子の無い Android の URI では LAS として扱われ、直らない。

### 確かめたこと

- `cargo test -p pcv-convert`: 全部通った（`source_kind` のテストは10件）
- `npm run check:all`: ビルドと同時に走らせた回は、vitest の1件が時間切れ（5秒）で落ち、ほかは全部 OK。単独で走らせ直した `npx vitest run` は 2153 passed
- Windows 版（AC-5）: `npx tauri build --no-bundle` の実行ファイルで、PLY（20,000点）・PCD（20,000点）・E57（2,000点）が開き、レイヤーになった。LAS・LAZ・COPC と LAS 2つの同時の変換も開いた。壊れた LAS・無関係な中身・空のファイルはエラーになった
- 監査（実装していない別のエージェント）: R1 は REQUEST_CHANGES、R2 は APPROVE。R1 の指摘で、COPC を見分けるテスト、壊れた LAS を拡張子で PLY と扱わないこと、小文字の `version` を足した

### 残っている制限

- 拡張子の無い PCD のうち、最初のコメントが 1024 バイトを超えるもの、BOM で始まるもの、`FIELDS` が `VERSION` より先にあるものは見分けられず、LAS のエラーになる。拡張子があれば開ける
- 項目名が小文字のバイナリの PCD は、見分けた後に読めないことがある（`crates/pcv-import/src/pcd.rs` の前からの制限）
- 拡張子の無いファイルは、変換の内訳の形式が「(不明)」になる
- `TaskSheets/ARCHITECTURE.md` の158行目に「拡張子で経路を振り分ける」と残っている。このシートの範囲外なので直していない

### Android の実機（AC-6、2026-12-30）

このブランチの APK（release.yml の run 52732832306）を OPPO Pad Air に入れ、1つずつ開いた。PLY は 20,000点、PCD は 20,000点、E57 は 2,000点が表示された。
ファイル名が `msf%3A1000000307` のように出るのは前からの不具合で、この変更では直していない。

### 確かめていないこと

- Android で大きい PCD を開いたときのメモリ
