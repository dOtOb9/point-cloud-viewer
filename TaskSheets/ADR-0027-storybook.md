# ADR-0027: 画面の部品の状態を見るために Storybook を残す

- 状態: 採択（所有者の決定 2026-12-30）
- 日付: 2026-12-30
- 関係: [SB-1](./SB-1-storybook-trial.md)、[ADR-0021](./ADR-0021-thin-react.md)、[ADR-0022](./ADR-0022-tea-architecture.md)、[ADR-0023](./ADR-0023-plugins.md)

## 文脈

変換中やエラーの画面は、アプリで見ようとすると、点群を変換したりエラーを起こしたりする必要がある。
SB-1 で Storybook 11 を試しに入れ、4つの部品の 13 の状態を、アプリを動かさずに見られるようにした。
SB-1 で story を見たときに、ダイアログの不具合が2件見つかり、UI-1（PR #21）で直した。

SB-1 のシートでは、しばらく UI の変更に使ってから残すかどうかを決める予定だった。
所有者は Storybook の説明を受けた後、その期間を待たずに残すと決めた。
部品の props を変えたときに story を直す手間は、まだ確かめていない。

## 依存するコードの確認

| 場所 | 識別子 | この ADR の前提（読んで確かめたこと） |
|---|---|---|
| `.storybook/main.ts:5` | `stories` | story として読むのは `src/ui/` の下の `*.stories.tsx` だけ。`src/plugins/` は入らない |
| `src/ui/dialogs/ConversionDialog.tsx:32` | `ConversionDialog` | 変換の状態と進捗を props で受け取る。story から値を渡せば、変換しなくても表示できる |
| `src/app/open-files.ts:23` | `OpenFilesContext` | 省略できる項目が無い。story の偽物は全部の項目を持つので、項目が増えたら story も直す |

## 数えた物

`git grep -hE '^export const \w+: Story' -- 'src/ui/*.stories.tsx' | wc -l` の出力は `13`。

## 決定

- Storybook を開発用の道具として残す。`npm run storybook` で起動する
- 使い道は見た目と状態の確認だけにする。画像の比較テスト、公開、addon の追加はしない
- story は、アプリを動かして出すのが難しい状態に書く。全部の部品には書かない
- 部品の props を変えたら、同じ PR で story も直す。直し忘れは `npm run typecheck` で分かる
- story を直す手間が、早く確認できる利点に見合わなければ外す。外すときは `.storybook/`、`*.stories.tsx`、2つの依存、2つの npm scripts と、`tsconfig.json`・`eslint.config.js`・`.gitignore` の設定を消す

## 整合の確認

- ADR-0018: 関係なし。点群に対する機能ではない
- ADR-0021: 合う。部品は表示だけを受け持つので、story は props かストアを渡すだけで表示できる
- ADR-0022: 関係なし。状態の更新の仕組みは変えない
- ADR-0023: 関係なし。アプリの機能ではなく開発用の道具で、プラグインの story は今は対象にしない
- CLAUDE.md の規約: 合う。story は `src/ui/` の lint のルールで検査される

## 案の比較・採らなかった案

- Storybook を入れず、アプリを動かして確かめる: 依存は増えない。変換中の画面を直すたびに点群を変換し、終わる前に見る必要がある
- 確認用のページを自分で作る: 依存は増えない。部品の一覧、明暗の切り替え、値を変える欄を自分で作り、直し続ける必要がある

## 受け入れ基準の案（次のタスク）

次のタスクは無い。#26（Tailwind がクラス名を探す範囲を `src/` に絞る）が入った後に、`.storybook/preview.tsx` の背景と余白が崩れないかを確かめる。
