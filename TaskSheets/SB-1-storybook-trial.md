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

### 実装の記録 R1

#### したことと、その方法を選んだ理由

- `storybook` と `@storybook/react-vite`（どちらも 11.1.2）を `devDependencies` に足し、`.storybook/main.ts`・`preview.tsx` と4つの story を手で書いた。`storybook init` は、要らない addon・サンプル・設定の書き換えが入るので使っていない
- `npm run storybook`（ポート 6006）と `npm run build-storybook` を足した
- `.storybook/storybook.lock` は Storybook が自分で書くファイル。先頭に「Commit it」とあるので、そのまま git に入れた。中身は版と初回の日時とチェックサム
- 利用状況の送信は `core.disableTelemetry: true` で止めた
- `typescript.reactDocgen: false` にした。型から説明文を作る `react-docgen` は任意の依存で、入れていない
- 明暗の切り替えは addon を足さず `globalTypes` と decorator で `<html data-theme>` を変える
- decorator の背景にはアプリの CSS に既にあるクラスだけを使う。Tailwind は `.storybook/` に書いたクラス名も拾うので、最初に書いた、画面の高さいっぱいにする指定と薄い灰色の背景の指定は、アプリの CSS を増やした
- `tsconfig.json` の `include` に `.storybook/**/*` を足した。`".storybook"` とだけ書くと、`tsc --listFilesOnly` の一覧に出なかった
- `eslint.config.js` の `ignores` と `.gitignore` に、出力先の `storybook-static` を足した。ルールは変えていない
- `knip.json` は変えていない（`package.json` の scripts にも CI にも knip の実行が無い）

#### 偽物

- `ConversionDialog` に渡す `OpenFilesContext` は story の中に型どおりに作った。型が全部の項目を必須にしているので、部品が使わない項目にも、何もしない関数や固定の値を入れた
- `src/app/fake-layers.ts` の `previewWithoutRuns` は使えなかった。このファイルは `vitest` を import するので、開発サーバーで使うとダイアログが出ず、コンソールに `TypeError`（`customEqualityTesters`）が出た（試してから戻した）。この偽物を `src/app/` の別のファイルに移すのは範囲の外なので、移していない
- `EdlDialog` のストアは story を表示するたびに `useState` で作る。コントロールパネルで値を変えたときも表示に反映されるように、`key` を変えて作り直す。コントロールは `edlEnabled` だけを出す

#### 実行した結果

- `npm run typecheck`・`lint`・`check:circular`・`check:docs`・`check:comments`・`check:wasm-paths`・`build`・`build-storybook` は終了コード 0。`npm run test` は 166 ファイル、2153 件成功、40 件スキップ
- Rust は触っていないので、Rust の検査（`check:all` の cargo のステップを含む）は走らせていない。まとめて走らせる `check:all` も使っていない
- `npm run build` の `dist/` は、`.storybook/` と story を一時的に外してビルドした `dist/` と `diff -r` で一致した
- `package-lock.json` に増えた項目は 53 個。この PC に入ったのは 17 個（残りは他の OS・CPU 向け）。既存のパッケージの版は変わっていない
- `npm audit` は導入の前後とも 18 件（moderate 12、high 4、critical 2）
- `storybook build` の出力を Playwright の Chromium で開き、13 story を明暗 × 幅 1280px・375px の 52 枚撮った。コンソールのエラーと警告は 0 件、外部への要求は 0 件、横のはみ出しは無かった。画像は一覧にして目で見た（`C:\tmp\sb-1\shots\sheet-*.png`）
- ツールバーで暗いテーマを選ぶと、表示中の story の `data-theme` が `dark` になった
- EDL がオンの story のチェックを外し、オフの story でチェックを入れた後、それぞれを開き直すと初めの状態に戻っていた
- `npm run storybook` に `-p 6791` を足して起動し、`ConversionDialog` の story がエラー無しで出て、Tailwind の角丸が効いていることを確かめた

#### story を見て気付いた、部品の側のこと（直していない）

- 暗いテーマでは、ダイアログの上の色の線が出ない（`EdlDialog` の `border-top-color` が、明るいテーマは緑、暗いテーマは白の 10%）。`glass.ts` の `dark:border-white/10` が、線の色を上書きしていると推定する
- 長いエラー本文の `ErrorDialog` は、開いた時点で一番下までスクロールしている（本文の中で最初にフォーカスできる要素が、末尾の「履歴を見る」のため）

アプリの画面ではどちらも確かめていない。

#### 確かめていないこと

- Chromium（ヘッドレス）以外のブラウザと、実機
- 「コピー」ボタンなど、撮影で押していない操作
- 開発サーバーを起動したまま story を書き換えて結果を読み直したのは、上の偽物を試した1回だけ
- CI（push していない）

### 実装の記録 R2（監査 R1 の指摘を直した）

- F-1: R1 の記録に書いた2つのクラス名を言葉に直した。Tailwind は文書も読むので、クラス名を書くだけでアプリの CSS に入っていた。R1 で「`dist/` が一致した」と書いた比較は、記録を書く前に、story だけを外したビルドと比べたもので、この増加は見えなかった
- F-2: `npm run storybook` に `--no-version-updates` を足した。このオプションがあると、`core-server/index.js` は更新確認を始めない
- 確認先を手元の偽のサーバーに向け（`STORYBOOK_VERSION_BASE`）、確認の記録のキャッシュを消してから、空きポート 6792 で起動した。オプションなしでは `/versions.json?current=11.1.2` への要求が1件届き、ありでは0件だった。どちらも `ConversionDialog` の story がエラー無しで出た
- 見た通信はこの偽のサーバーに届いた分だけ。開発サーバーのほかの通信と、管理画面を開いたブラウザからの通信は見ていない
- この記録を書き終えた後の状態で、`c766126`（base）の `dist/` と HEAD の `dist/` を `diff -r` で比べ、一致した。CSS はどちらも 36.71 kB。base には、監査役が展開した `C:\tmp\sb-1-audit\base\` を使い、中身が `git archive c766126` と同じことを先に確かめた（改行コードの違いは無視した）

## 監査の記録

### ループ R1（APPROVE）

| 指摘 | 重さ | 内容 | 対応 |
|---|---|---|---|
| F-1 | should | 記録に書いた2つのクラス名を Tailwind が拾い、アプリの CSS が 77 バイト増えた | R2 で言葉に直した。再発防止は `TaskSheets/RECURRENCE.md` の SB-1 |
| F-2 | nit | `npm run storybook` の更新確認が、今のバージョン番号を `storybook.js.org` に送ることがある | R2 で `--no-version-updates` を足した |

## 残す決定（2026-12-30）

所有者が残すと決めた。理由は [ADR-0027](./ADR-0027-storybook.md) に書いた。
`main` を取り込み、`TaskSheets/RECURRENCE.md` の競合を直した。競合したのは、SB-1 の節と、`main` に入った IC-1・CP-9 の節で、全部残した。
