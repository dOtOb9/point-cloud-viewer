# EX-2: Android 版でも点群を書き出せるようにする

- 日付: 2026-12-31
- 決定: 所有者（2026-12-31）。Windows 版と Android 版の機能をそろえ、0.2.0 に入れる
- ブランチ: `feat/an-export-android`（`origin/main` の `4dff5e4` から作成）
- 関係: [点群の書き出し（EX-1）](./EX-1-export-point-cloud.md)、[Android 版の保存（AN-1）](./AN-1-android-release-blockers.md)

## 直す問題

EX-1 の「書き出す」は、Android 版では押せない。カットや間引きで作った点群を、アプリの外に持ち出せない。

## 決めたこと

- Android では、中身のあるファイルへの上書きを断る。新しいファイルにだけ書く
- 途中で失敗したときと中止したときは、書きかけの中身を消す。空のファイルは残る
- 直接開いた COPC（`content://` のファイル）も、変換やツールで作った点群も書き出せる

デスクトップ版は、別の名前で書いてから入れ替えるので、失敗しても前のファイルが残る。Android では選んだファイル1つにしか触れず、同じ方法が使えない。
上書きを断れば、書き出す元のファイル、開いているほかの点群、変換元のファイルを壊すこともない。

## 受け入れ基準

- **AC-1** Android 版でボタンを押せて、書き出したファイルが元と同じ中身になる
- **AC-2** 中身のあるファイルを選ぶと、書かずにエラーを出し、そのファイルは変わらない
- **AC-3** 中止すると、書きかけの中身が残らない
- **AC-4** デスクトップ版と Web 版の動きが変わらない
- **AC-5** `npm run check:all` と `cargo test -p pcv-tauri` が通る

## 所有者の確認手順

1. Android 版で点群を開き、一部をカットする
2. カットでできたレイヤーを選び、「書き出す」を押して保存する
3. 保存したファイルを開き直し、点数が同じことを見る
4. もう一度「書き出す」を押し、今度は既にあるファイルを選ぶ。上書きできないというエラーが出ることを見る

## 記録

### したこと

- `src-tauri/src/tools.rs`: `export_point_cloud` を、保存先がパスのとき（`export_to_file`。今までの処理）と `content://` のとき（`export_to_android_document`）に分けた
- `src-tauri/src/export.rs`: `export_to_new_document` を足した。中身があれば断る、写す、失敗したら長さを 0 に戻す、の順に動く
- `src-tauri/src/copc_pool.rs`: 開いた点群の場所を、パスと `content://` のどちらも `source` に覚える。前はパスだけだった
- 使われなくなった `exportSupported`（プラグインの口）と `canExportPointClouds` を消した
- `tools.rs` にあった `run_blocking` は、`blocking.rs` の同じ関数に寄せた

### 採らなかった案

- 上書きの前に、同じファイルかどうかを調べる: 同じファイルでも `content://` の番号が違うことがあり、見落とすと元の点群を失う
- 失敗したときにファイルごと消す: 今使っている部品（tauri-plugin-fs）に、`content://` のファイルを消す関数が無い

### 確かめたこと

- `cargo test -p pcv-tauri --lib` は 114 件が成功
- `npx vitest run` は 2,330 件が成功

### 確かめていないこと

- Android の実機（AC-1〜3）
- Google Drive など、端末の外の保存先
