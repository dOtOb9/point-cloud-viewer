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

### 実装の記録 R1（2026-12-31）

#### したこと

- `npm run pr:screenshots`（`scripts/pr-screenshots/capture.mjs`）が、base との共通の祖先から変わった部品を選び、Storybook をビルドし、800×600 で明暗を撮る。コミットしていない変更も対象に入る。画像と一覧（`manifest.json`）は `pr-screenshots/` にできる
- `scripts/pr-screenshots/publish.mjs` が、受け取った一覧と画像を検査し、`pr-screenshots` ブランチに push し、PR の説明の欄を書き換える。CI だけが使う
- `.github/workflows/pr-screenshots.yml` を、撮るジョブ（`capture`）と書き込むジョブ（`publish`）に分けた
- `UpdateNotice` の story を6つ、`UpdateDialog` の story を2つ書いた。PR に載る名前なので、story の名前は日本語にした。既存の4つの story の名前は英語のまま

#### 決めたこと

| 場面 | 扱い | 理由 |
|---|---|---|
| story のある部品は無く、story の無い部品だけが変わった | Storybook はビルドせず、部品の名前だけを欄に載せる | AC-5 の「欄を消す」は、載せるものが何も無いときと読んだ。「決めたこと」に、story の無い部品の名前を載せるとあるため |
| 消えた部品、テスト、`*.generated.tsx` | 対象にしない | 撮る物が無い |
| 名前を変えた部品 | 新しい名前の部品として撮る | 古い名前は消えた部品として扱う |
| 欄の印が片方だけ、または2組ある | 説明に触らず、ジョブを失敗させる | どこまでが欄か決められない。推測で書き換えると、人の文を消すおそれがある |
| 説明が 65536 文字を超える | 画像の代わりに、枚数と画像のフォルダへのリンクを載せる。それでも超えたら失敗させる | 人の文は削らない |
| 撮っている間に新しい push があった | 古い実行は何も書かない | 新しい実行が書く。PR の先頭のコミットを、画像の push の前と説明を書く前に確かめる |
| 画像が 400 枚、1枚 5 MB を超える | 失敗させる | 書き込むジョブが受け取る量に上限を置く |
| `pr-screenshots` への push が失敗した | 最新を取り直して 8 回まで試す | 別の PR が先に push すると、git が拒否する。上書きの push は使わない |

撮影にサーバーは立てていない。Playwright が `http://localhost` への要求を受け取り、ビルドした Storybook のファイルを返す。ほかの宛先への要求は止める。ポートを使わないので、ほかのプロセスとぶつからない。

撮るのは、Storybook が表示を終えたと報告し、フォントを読み終えた後にした。Storybook は、終わりのあるアニメーションが終わるのを待ってから報告する。

撮るジョブは npm のキャッシュを使わない。撮る部品が無い PR では `npm ci` をしないので、保存するキャッシュのフォルダが無く、ジョブが失敗するおそれがあるため（推定）。

#### 実行した結果

- `npm run pr:screenshots`（base は `origin/main`）で16枚を撮り、全部を目で見た。6つの状態と2つのダイアログが、明暗とも欠けずに写っていた
- わざとエラーを出す story を2つ足すと、`status-updatenotice--throws (dark): not shown: broken on purpose` と `status-updatenotice--logs (light): console: logged on purpose` などを出し、終了コード 1 で終わった。`manifest.json` はできなかった。story は元に戻した
- `src/plugins/` に仮の story を置くと撮れた。story の無い仮の部品は `withoutStory` に載った。どちらも消した
- 変わった部品が無い状態で実行すると、Storybook をビルドせずに空の一覧を書いた
- `scripts/pr-screenshots/push-images.test.mjs` は、一時フォルダの bare リポジトリに実際に push する。ブランチが無いところへの4つの同時の push で、4つとも画像が残った
- 撮った16枚を bare リポジトリに push し、説明を2回書き換えた。2回目は「変更なし」になり、欄は1つのままだった。GitHub の API は偽物を使った
- R1 では、検査や手順の行を1行ずつ消して、テストが落ちるかを調べた。対象は `targets.mjs`・`manifest.mjs`・`description.mjs`・`push-images.mjs`・`publish.mjs` から選んだ46行で、43行で落ちた。`capture.mjs` は対象に入れておらず、自動のテストも無かった。壊れた story で失敗することは、上のとおり手で確かめただけだった。R2 でテストを足した
- `npm run build` の `dist/` は変更の前と一致した

#### 確かめていないこと

- GitHub 上での動き全部: ワークフローの実行、権限、画像の表示、フォークからの PR、同じ PR の古い実行の置き換え
- Linux での撮影と、そのときの日本語のフォント
- 説明を取得してから書き戻すまでの短い間に、人が説明を直した場合。直した分は消える見込み（推定）

### 実装の記録 R2（2026-12-31、監査 R1 の指摘を直した）

- F-1: 撮影の失敗の判定を `scripts/pr-screenshots/capture-story.mjs` に、撮る story の一覧を作る処理を `targets.mjs` に切り出し、テストを置いた。判定の条件を `false` に変えると、`capture-story.test.mjs` の "fails after trying all of them, and names every story that has a problem" が落ちた
- F-1: 小さなリポジトリで `capture.mjs` を動かすテスト（`capture.test.mjs`）と、`publish.mjs` が失敗を終了コードで返すテストを足した。わざと壊した story で終了コード 1 になることを、切り出した後にもう一度手で確かめた
- `scripts/wiring-mutations.mjs` で変異を試した。`capture.mjs` は 38 個のうち 12 個が残った。Storybook とブラウザが要る所、`--help`、最後の件数の表示で、自動のテストは無い。`capture-story.mjs`・`description.mjs`・`manifest.mjs`・`publish.mjs` は 99 個のうち、`publish.mjs` の 4 個が残った。そのうち 3 個には、後でテストを足した。残る 1 個は結果の表示である。`push-images.mjs` は途中で止め、`targets.mjs` には試していない
- F-2: ADR-0027 の「引き受けること」に、取得する量が増えることを書いた

#### 残件

- F-3: `gh pr view` で説明を取って書き戻すと、末尾に改行が1つ増える。その後に CI が欄を消すと、空行が残る
- F-4: story だけを消した PR では、その部品は「story が無く、撮っていない部品」に載らない
- F-5: `BASE_SHA` が main より古いと、main の側の変更も撮る可能性がある（未確認）
- CI が説明を読んで書き戻すまでの間に人が編集すると、その編集は消える見込み（推定）
- README は、Windows 版と Android 版を 0.2.0 として出した後の内容で書いた。インストーラーの約5MB は更新の機能が入ったテスト用のビルド（5,078,535 バイト）、APK の約12MB は `release.yml` の試しのビルド（11,879,544 バイト、run 52946648720）の値なので、0.2.0 を公開する前に配布するファイルの大きさと比べる
- Android 版の入れ方（README）は、画面の文を実機で確かめていない
- Storybook をビルドしてブラウザで撮る所は、`npm run pr:screenshots` を実行したときだけ確かめられる
