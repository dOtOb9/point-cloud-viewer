# SB-1: Storybook を4つの部品で試す

- 決定: 所有者（2026-12-29）。目的は、見た目と状態の確認だけにする
- ブランチ: `feat/sb-1-storybook-trial`（`origin/main` の `c766126` から作成）

## 目的

変換中やエラーなど、アプリを動かして出すのが難しい画面の状態を、すぐに見られるようにする。
これは試作で、使ってみて役に立たなければ消す。

## 範囲

触ってよいファイル:

- `.storybook/`（新規）
- `src/ui/` の `*.stories.tsx`（新規、4つ）
- `package.json`・`package-lock.json`・`.gitignore`
- `tsconfig.json`・`knip.json`・`eslint.config.js`（検査を通すのに要る分だけ。既存のルールは緩めない）
- このシートの「記録」

部品の実装（`src/ui/` の既存ファイル）は変えない。変えないと story を書けないときは、作業役がメインに報告する。

今回はしないこと: 画像の比較テスト、設計書からの公開、CI への追加、`src/plugins/` の story、既存のテストの移し替え、addon の追加。

## 受け入れ基準

- **AC-1** 増やす直接の依存は `storybook` と `@storybook/react-vite` の2つだけで、どちらも `devDependencies` に入る
- **AC-2** `npm run storybook` で起動する。既存の `vite.config.ts` の Tailwind が効き、`src/index.css` を読み込む。利用状況の送信（telemetry）は設定で止める
- **AC-3** ツールバーで明るいテーマと暗いテーマを切り替えられる。`<html>` の `data-theme` を変える（`src/state/useTheme.ts` と同じ属性）
- **AC-4** 次の story がある。ダイアログは開いた状態で表示され、どの story でもブラウザのコンソールにエラーが出ない

  | 部品 | 状態 |
  |---|---|
  | `ToolbarButton` | 通常、押せない、選択中、主ボタン |
  | `ErrorDialog` | 今のエラー1件、履歴が複数件、長い本文 |
  | `ConversionDialog` | 準備中、読み込み中、構築・書き出し中、完了 |
  | `EdlDialog` | EDL がオン、オフ。チェックを押すと表示が変わる |

- **AC-5** story は型を `as unknown as` などでごまかさない。使わないコンテキストが要るときは、必要な項目だけを持つ偽物を型の付いた形で作る。同じ偽物が既にあれば使う
- **AC-6** 1つの story の操作が、別の story の表示に影響しない（ストアは story ごとに作る）
- **AC-7** `npm run typecheck`・`npm run lint`・`npm run check:circular`・`npm run check:docs`・`npm run check:comments`・`npm run test`・`npm run build` が通る。`npm run build` の出力に story が入らない
- **AC-8** `storybook build` が通り、その出力は git に入らない

## 確かめ方

`storybook build` の出力か起動した Storybook を Playwright の Chromium で開き、全部の story を明暗それぞれで撮る。
幅は 1280px と 375px。コンソールのエラーも集める。使ったスクリプトはコミットしない。

## 所有者の確認手順

1. `C:\workspace\pcv-wt-sb-1` で `npm run storybook` を実行し、表示された URL を開く
2. 4つの部品の状態を順に見る。ツールバーで明暗を切り替える
3. しばらく UI の変更に使い、次の2点で残すかどうかを決める
   - 変換中やエラーの画面を直すとき、アプリを動かすより早く確認できたか
   - 部品の props を変えたとき、story を直す手間が気にならなかったか

残すと決めたら理由を ADR に書く。やめるなら、このブランチをマージせずに消す。

## 記録
