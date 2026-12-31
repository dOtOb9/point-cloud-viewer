# DS-1: `src/datasource/` を役割ごとのフォルダに分ける

- 日付: 2027-01-01
- 依頼: 所有者（「datasource もフォルダ構造の問題なのか分からんが、めちゃくちゃ見づらくない？」「先に datasource を分ける方をマージしたい」）

## 目的

`src/datasource/` の直下には、84 個のファイルが並んでいる。外から使う約束と型、Tauri で動く中身、Web 版の中身、両方で使う計算が混ざっていて、どこから読めばよいかが分からない。役割ごとのフォルダに分け、ふだんは `api/` だけを見ればよい形にする。

この作業ではファイルを移して import のパスを直すだけにする。動きは変えない。

## 分け方

| フォルダ | 置くもの | import してよい相手（`src/datasource/` の中） |
|---|---|---|
| `api/` | 外から見てよい約束と型。`DataSource.ts`、`tools.ts`、`raster.ts`、`dtm.ts`、`section-line.ts`、`section-profile.ts`、`thin-filter.ts`、`conversion-dto.ts`、`node-format.ts`、`stale-node-error.ts` など | `api/` だけ |
| `tauri/` | Windows 版と Android 版の中身。`tauri.ts`、`tauri-protocol.ts` など | `api/`、`shared/` |
| `web/` | Web 版の中身。`web.ts`、`web-*.ts`、`opfs.ts`、Worker とのやり取り。Worker の中で動くものは `web/worker/` | `api/`、`shared/` |
| `shared/` | 両方の版が使う、外からは見えない計算。`copc-dto.ts`、`prepare-outcome.ts` など | `api/`、`shared/` |

- テストは対象のファイルと同じフォルダに置く
- ファイルの名前は変えない。履歴を追いやすくし、進行中のほかのブランチを合わせやすくするためである。E2E は、Worker のファイル名が `copc.worker` で始まることも使っている
- 表に当てはまらないファイルは、中身と使う側を読んで置き場所を決め、理由を記録に書く。`file-picker.ts` のように `tauri.ts` も使うものは、版を選ぶ入口として `src/datasource/` の直下に残してよい
- いまの依存が表の右の列に合わない所は、直さずに一覧を記録に書く。次の作業で直す

## 範囲

- 触ってよい: `src/datasource/` のファイルの場所と import、それを使うファイルの import、`eslint.config.js`、パスを書いている設定・スクリプト・テスト、`CLAUDE.md`・`AGENTS.md`・`TaskSheets/ARCHITECTURE.md`・設計書のパス、`npm run check:docs` が検査する ADR のパス
- やらない: 関数や型の変更、`tauri.ts` の分割、`tauri.ts` と `opfs.ts` の外への漏れの解消、依存の向きを検査する新しいルール。どれも次の PR で行う

## 受け入れ基準

- **AC-1** `src/datasource/` の直下に残るのは、版を選ぶ入口だけになる。残したファイルごとに理由がある
- **AC-2** 移したファイルは`git diff -M` で名前の変更として出る。import とパスの行を除いて、中身の差分がない
- **AC-3** 規約 2・3・5 の検査が新しい場所でも前と同じものを止める。前に止めていた書き方を1つずつ試し、止まることを確かめる
- **AC-4** テストの件数が移す前と後で同じになる。E2E も全部通る
- **AC-5** Web 版のビルドで、Worker と wasm が読み込まれる。ビルドした Web 版で LAS の変換と COPC の表示ができる
- **AC-6** コード、設定、`CLAUDE.md`、`ARCHITECTURE.md`、設計書に、古い場所を指すパスが残らない。過去のタスクシートの記録は書き換えない

## 所有者の確認手順

1. `src/datasource/` を開き、`api/` だけを見れば、画面から使える機能が分かることを見る
2. `npm run tauri dev` で点群を開き、これまでどおり表示されることを見る

## 記録

まだない。
