# SB-2: 変えた部品のスクリーンショットを PR の説明に載せる

- 決定: 所有者（2026-12-31）。「PRの説明に変更したコンポーネントのStoryBookで取ったスクショ画像とか乗せるように出来ないかな．これだけじゃなくて、毎回」
- ブランチ: `feat/up-1-windows-auto-update`（PR #50 に入れてよいと所有者が決めた）
- 関係: [ADR-0027](./ADR-0027-storybook.md)、[SB-1](./SB-1-storybook-trial.md)、[UP-1](./UP-1-windows-auto-update.md)

## 目的

PR で変えた画面の部品の見た目を、アプリを動かさずに PR の説明で確かめられるようにする。
人やエージェントが貼り忘れないよう、CI が撮って貼る。

## 決めたこと

- 撮る対象は、PR で追加か変更があった `src/ui/` と `src/plugins/` の `.tsx` のうち、同じフォルダに `<部品名>.stories.tsx` があるもの。story だけを変えたときも、その部品を撮る
- `src/ui/common/glass.ts` や `src/index.css` のような、部品の外の変更で変わった見た目は撮らない
- 画像は `pr-screenshots` ブランチに置き、コミットのハッシュを含む URL で参照する。main とは履歴を分ける。リポジトリが公開なので、画像も公開される
- 画面の大きさは、アプリの初めのウィンドウと同じ 800×600 にする。明るいテーマと暗いテーマを撮る
- story の無い部品は PR の説明に名前を載せる。CI は落とさない

## 範囲

触ってよいファイル:

- `.github/workflows/pr-screenshots.yml`（新規）
- `scripts/` の新しいスクリプトとそのテスト
- `.storybook/main.ts`（`src/plugins/` の story も読む）
- `src/ui/status/UpdateNotice.stories.tsx`・`src/ui/settings/pages/UpdateDialog.stories.tsx`（新規）
- `package.json`（npm scripts だけ）・`.gitignore`・`eslint.config.js`（出力先の除外だけ）
- `TaskSheets/ADR-0027-storybook.md` の末尾の改訂、`AGENTS.md`、`docs/book/` の関係する章、`TaskSheets/RECURRENCE.md`、このシートの「記録」

部品の実装は変えない。依存のパッケージは足さない。画像の比較テストと Storybook の公開はしない。

## 受け入れ基準

- **AC-1** `UpdateNotice` の story に、お知らせ、ダウンロード中、ダウンロード済み、インストール中、失敗、Android の6つの状態がある。`UpdateDialog` の story もある。値は作り物にする
- **AC-2** 1つのコマンドで、base との差分から対象の部品を選び、Storybook をビルドし、全部の story を明暗で撮れる。手元の Windows と CI の Linux の両方で動く。撮った画像の一覧と story の無い部品の名前を JSON に書く
- **AC-3** story の表示に失敗したときとコンソールにエラーが出たときは、story の名前を出して失敗で終わる
- **AC-4** CI は PR を開いたときと push のたびに動き、PR の説明の決まった欄だけを書き換える。欄の外の文は1文字も変えない。欄が無ければ末尾に足し、2回動かしても欄は1つのまま
- **AC-5** 対象の部品が無い PR では Storybook をビルドしない。前に作った欄があれば消し、無ければ説明に触らない
- **AC-6** 撮るジョブの権限は `contents: read` だけにする。書き込みの権限を持つジョブは `npm ci` をせず、受け取った JSON とファイル名を検査してから使う。フォークからの PR では撮るだけで、書き込まない
- **AC-7** 複数の PR が同時に `pr-screenshots` へ push しても、片方の画像が消えない。同じ PR の古い実行は新しい実行に置き換わる
- **AC-8** 対象を選ぶ、欄を作る、説明を書き換える、JSON を検査する処理は純粋な関数にし、それぞれテストがある
- **AC-9** ADR-0027 に改訂を足す。`AGENTS.md` に、部品の見た目を変えた PR では story を足すか直すことと、CI が作る欄を残して PR の説明を更新する方法を書く
- **AC-10** `npm run check:all` が通る

## 所有者の確認手順

1. PR #50 の説明の末尾にある「画面」の欄を開く
2. `UpdateNotice` の6つの状態と `UpdateDialog` が、明るいテーマと暗いテーマで並んでいることを見る

## 記録

（作業役が実装の記録を足す）
