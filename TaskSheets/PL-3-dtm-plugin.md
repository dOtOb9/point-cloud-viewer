# PL-3: DTM をプラグイン `pcv.dtm` に移す

- 日付: 2027-01-01
- 依頼: 所有者
- 関係: [ADR-0023](./ADR-0023-plugins.md)、[G1-T19](./G1-T19-dtm-surface-layer.md)（この後に始める、面レイヤーの段階 3〜5）

## 目的

DTM のボタン、ダイアログ、値の検査を `src/plugins/dtm/` に移す。画面と動きは変えない。DTM の結果を面のレイヤーにする変更（G1-T19）の前に、移すだけの PR として分ける。

## 移すものと残すもの

| もの | 扱い |
|---|---|
| `src/ui/toolbar/buttons/DtmButton.tsx`、`src/ui/tools/DtmDialog.tsx`、`src/app/dtm.ts` のうちダイアログだけが使う部分 | プラグインに移す |
| DTM の計算、進捗、中止、結果のレイヤーを足す処理（`src/app/point-cloud-tools.ts` の `makeDtm`） | コアに残し、口を通して頼む |
| `src/ui/layers/DtmInfoSection.tsx`、設定の「DTM の出力」（`src/state/dtm-setting.ts` など） | コアに残す。G1-T19 の段階 4・5 で消すので、移すための口を作らない |

## 口の足し方

足す口はこの移行で使うものだけにする。名前と形は作業役がコードを読んで決め、ADR-0023 に「改訂（PL-3、日付）」を書く。必要になる見込みのものは次のとおり。

- リボンの置き場所。今と同じ順番に並ぶこと
- 選んだレイヤーの座標系の単位と、表示の単位
- ツールを実行しているかどうか。実行中はボタンを押せない
- ダイアログの下の「キャンセル」「作る」のボタン。今と同じ見た目で、「作る」は値が正しくないと押せない
- DTM を頼む口。「DTM の出力」の設定を読むのはコアの側にし、ダイアログに出す出力の説明だけをプラグインに渡す

## 範囲

- 触ってよい: `src/plugins/dtm/`（新しく作る）、`src/plugins/builtin.ts`、`src/plugin-api/`、`src/core/`、`src/ui/plugins/`、`src/ui/kit/`、上の表のファイルと、その配線、テスト、`CLAUDE.md` の `data-testid` の表、ADR-0023、設計書の該当する文
- 触らない: Rust、`src/renderer/`、`src/state/layers.ts`、`src/ui/layers/`、`src/ui/settings/`

## 受け入れ基準

- **AC-1** DTM のボタンの位置、文、ツールチップ、押せる条件が移す前と同じ
- **AC-2** ダイアログの項目、初期値、検査、プリセットの切り替えが移す前と同じ。m と ft の両方で、同じ入力から同じ `DtmRequest` ができることをテストで確かめる
- **AC-3** 既存の `data-testid`（`dtm-button`、`dtm-confirm` など）が残り、`e2e/web-tools.spec.ts` の DTM のテストを変えずに通る
- **AC-4** `Toolbar.tsx`、`ToolWindows.tsx`、`shell-dialogs.ts` から DTM の配線が消える
- **AC-5** プラグインを止めると、ボタン、ダイアログ、購読が片付く
- **AC-6** 移す前と後のスクリーンショットを、ボタンとダイアログについて幅 375px と 1280px で撮って比べる

## 所有者の確認手順

1. 点群を開いて「DTM」を押し、標準の設定で作る。前と同じく、地表のレイヤーと保存のボタンが出ることを見る

## 記録

### 実装の記録 R1

#### したこと

DTM のボタン、ダイアログ、値の検査を `src/plugins/dtm/` に移し、プラグイン `pcv.dtm` にした。`src/ui/tools/DtmDialog.tsx` は消した。足した口は [ADR-0023](./ADR-0023-plugins.md) の改訂（PL-3）に書いた。

- プラグインが持つもの: ボタンを押せる条件とツールチップ、入力欄の値、プリセットの判定、入力の検査。状態は Model に置いた
- コアが持つもの: 表示の単位からファイルの単位への換算、出力の設定の読み出し、単位が分からないときの警告、DTM の計算（`src/app/dtm.ts` の `requestDtm`、`src/app/plugin-tools.ts`）
- ツールの進捗は `useState` から `createStore` のストアに移した。ホストが React の外から「実行中か」を購読するためである

採らなかった案は2つある。

- プラグインで `DtmRequest` まで組み立てる案: ファイルの単位、出力の設定、CSF の換算をプラグインに渡すことになる。換算は断面線と共有しているので、口が増える
- `NumberField` と `OptionRow` を `src/ui/kit/` に移す案: 設定の画面も使っていて、この作業で触らない `src/ui/settings/` を書き換えることになる。`src/ui/kit/index.ts` から出し直すだけにした

#### 残した物: `DtmButton.tsx`

`src/ui/toolbar/buttons/DtmButton.tsx` は消していない。`Toolbar.tsx` からは使わなくなったが、`src/ui/layers/preview-layer-ui.test.tsx` が import している。`src/ui/layers/` は別の作業役が並行で触るので、変えなかった。消すにはこのテストから `DtmButton` の import と描画の2行、`TOOL_LABELS` の `"DTM"` を外す。下見を選んでいるときに DTM のボタンが押せないことは、`src/ui/plugins/dtm-plugin.test.tsx` の "follows the selection, the preview and the running tool" が確かめる。

#### 検査を変えた所

`scripts/check-doc-paths.mjs` の `NOT_BUILT_YET` には `src/ui/kit` だけがあった。作ったので空にした。`check-doc-paths.test.ts` の、一覧が空でないことを確かめる1行も消した。一覧の扱いそのものは同じファイルのほかのテストが確かめている。

#### 移す前からの動き（直していない）

表示の単位が ft のとき、ダイアログを開くと「標準」でなく「カスタム」が選ばれる。入力欄には小数3桁に丸めた値が入り、丸めていないプリセットの値と一致しないためである。前と後のスクリーンショットと値が同じであることを確かめた。直すなら別のタスクにする。

#### 確かめたこと

- **AC-1**: `dtm-plugin.test.tsx` の "follows the selection, the preview and the running tool"、`app-shell-dialogs.test.tsx` の "keeps the order of the buttons on the ribbon"
- **AC-2**: 移す前のコミットで `DtmDialog` の表示と `DtmRequest` をスナップショットに残した。移した後のプラグインでも、そのスナップショットを1文字も変えずに一致した（m と ft、ft のファイル、US survey foot のファイル、単位が分からないファイル）
- **AC-3**: `e2e/web-tools.spec.ts` は変えていない。ワーカー1つで走らせると、E2E は全部（29 件）通った。変異の検査と同時に、ワーカー数を指定せずに走らせた回は、`web-tools.spec.ts` と `web-view-button.spec.ts` の 10 件中 7 件が 60 秒の時間切れになった
- **AC-4**: `Toolbar.tsx`、`ToolWindows.tsx`、`shell-dialogs.ts` から DTM の配線を消した
- **AC-5**: "takes its button, dialog and subscriptions away when the plugin stops"、`plugin-host-lifecycle.test.ts` の `tools` の行
- **AC-6**: 幅 375px と 1280px、m と ft で、前と後を各 16 枚撮った（`autzen-classified.copc.laz`、ヘッドレスの Chromium）。15 枚は全画素が同じ。残る1枚は 37 画素が違い、ステータスバーの fps の数字（59 と 55）だった。ボタンのツールチップ、押せる状態、並び、ダイアログの文と入力値は前後で同じ

#### 変異の検査

`node scripts/wiring-mutations.mjs 40d9479 <足した・変えたソース 21 本> --tests src/app src/core src/plugins src/ui src/state` の結果は `74 mutations, 10 survived` だった。4 件はテストを足し、その行を消すと落ちることを手で確かめた（検査の全体は走らせ直していない）。

| 残った行 | 扱い |
|---|---|
| `effects.ts` の `makeDtm` の中の `close` | "closes the dialog when the DTM is asked for" を足した |
| `model.ts` の `changeForm` の `!dialog` | "ignores typing that arrives after the dialog closed" を足した |
| `DtmDialogBody.tsx` の `!model.dialog` | "draws nothing for a dialog that has already closed" を足した |
| `PluginDialogs.tsx` の `footerOf` の早い `return` | "is not there for a dialog without a footer or a close button" を足した |
| `plugin-tools.ts:11`、`plugin-api/index.ts:123`、`model.ts:37` | 型の宣言なので、実行時の動きはない |
| `plugins/dtm/index.ts` の後片付けの3行 | 消しても動きは変わらない。購読はホストが外し、止めた後の Model を読む部品はない |

検査に渡さなかったのは、`scripts/check-doc-paths.mjs`、テスト用の `fake-plugin-layers.ts` と `fake-plugin-tools.ts`、行を消しただけの `ToolWindows.tsx` である。

#### 確かめていないこと

- デスクトップ版と Android 版での動き。画面とテストは Web 版で確かめた
- 実機のスマホでの操作
- GitHub の CI

#### 触ったファイル

- 新しく作った: `src/plugins/dtm/`、`src/ui/kit/index.ts`、`src/app/plugin-tools.ts`、`src/app/fake-plugin-tools.ts`、テスト（`src/ui/plugins/dtm-plugin.test.tsx` とそのスナップショット、`src/app/plugin-tools.test.ts`）
- 変えた: `src/plugin-api/index.ts`、`src/core/plugin-host.ts`、`src/app/`（`dtm.ts`、`plugin-layers.ts`、`shell-dialogs.ts`）、`src/state/`（`usePointCloudTools.ts`、`useDtmOutput.ts`）、`src/ui/`（`Toolbar.tsx`、`ToolWindows.tsx`、`AppShell.tsx`、`PluginDialogs.tsx`）、`src/plugins/builtin.ts`、`scripts/check-doc-paths.mjs`、関係するテスト
- 消した: `src/ui/tools/DtmDialog.tsx`
- 文書: ADR-0023、`CLAUDE.md` の `data-testid` の表、`TaskSheets/ARCHITECTURE.md`、設計書の4章

R1 では部品の story を書かなかった。この判断は誤りで、後で足した（下の「実装の記録 R4」）。

### 実装の記録 R2

#### したこと

`develop` をマージコミットで取り込んだ。コンフリクトは次の3か所だった。

- ADR-0023: `develop` の改訂と PL-3 の改訂を、この順で両方残した
- `docs/book/src/flows/dtm.md`: PL-3 の文を残し、`tauri.ts` のパスは `develop` の新しい場所にした
- `src/app/dtm.ts`: import を `src/datasource/api/` のパスに直した

テスト2本の import も、同じ新しいパスに直した。

そのうえで、`tools` の口を見直した。口の形と、選ばなかった案は [ADR-0023](./ADR-0023-plugins.md) の改訂（PL-3）に書いた。

- `makeDtm(layerId, values)` を `start(request)` にした。`request` は `kind` で分かれる union で、今は DTM だけである
- `csfPresets()` と `CsfPresetId` を口から消し、プリセットを `src/plugins/dtm/presets.ts` に移した。断面線がコアで同じ値を使うので、`src/rust-constants.test.ts` に一致を見るテストを足した
- コアの `csfPresetInDisplay` は使う所が無くなったので消した。このテスト2件は `presets.test.ts` に移した
- `CsfValues` は口に残した。`DtmToolRequest` の `csf` の型である
- `DtmButton.tsx` を消した。R1 の「残した物」はこれで解消した。`preview-layer-ui.test.tsx` から DTM の分を外し、下見のレイヤーを選ぶと DTM のボタンが押せないことは `dtm-plugin.test.tsx` に足して確かめた

`CLAUDE.md` は R2 では変えていない。`data-testid` の表は R1 で直してあり、`DtmButton.tsx` を消しても古くなる行はない。

#### 確かめたこと

- `npm run check:all`（`CARGO_BUILD_JOBS=4`）は全部の項目が OK。vitest は 204 ファイル、2578 件が通り、40 件は飛ばされた。この回は、下の ADR-0028 のパスを直した状態で走らせた
- E2E は全部（29 件）通った（ワーカー1つ）
- DTM のダイアログのスナップショットは変えていない。`dtm.test.ts` の `DtmRequest` の期待値も変えていない
- スクリーンショット 16 枚を撮り直し、移す前の画像と比べた。15 枚は全画素が同じ。残る1枚の違いは、ステータスバーの fps の数字（0 と 60）だった。ボタンのツールチップ、押せる状態、並びの記録は一致した
- 変異の検査（`eb4e6d5e` から増えた行）は `5 mutations, 0 survived`。テスト用の `fake-plugin-tools.ts` は渡していない

#### 残っていること

`develop` の `check:docs` が失敗している。DS-1 で `source-format.ts` が移り、ADR-0028 の表のパスが古くなったためである。`develop` の CI（run 53019942648）も同じ所で落ちた。表は記録の節の外にあり、直すと `check-task-sheet.mjs` が落ちるので、このブランチでは直していない。別の PR で直すまで、このブランチの CI も同じ所で落ちる。

### 実装の記録 R3（監査 R1 の後）

監査 R1 は APPROVE で、should は F-1 の1件だった。

F-1 は、`src/plugin-api` に `DisplayLength` を足して直した。付けたのは `cellSize` と、`CsfValues` の `clothResolution`・`classThresholdUpper`・`classThresholdLower`・`hdiff`・`convergenceThreshold` である。どれもコアの `src/app/dtm.ts` が表示の単位から換算している欄に合わせた。換算先は、`cellSize` がファイルの単位、ほかは m である。`units.fromMeters` は `metersToDisplayLength` に改名した。動きとスナップショットは変えていない。根本原因は [RECURRENCE](./RECURRENCE.md) の PL-3 の節に書いた。

nit は直していない。

- F-2: G1-T19 で消えるので見送る
- F-3: 下見中のツールチップの文が `src/plugins/dtm/labels.ts` と `toolbar-state.ts` の2か所にある。今はずれると `dtm-plugin.test.tsx` が落ちるので見送り、次のツールを移すときに口へまとめるか決める
- F-4: 存在しない `layerId` を渡すと、座標の単位が分からないという警告が先に出る。DTM のプラグインからは起きないので見送る
- F-5: 型の名前だけの話なので見送る
- F-6: `DtmDialogBody` と `DtmDialogFooter` の story がない。R3 では見送ったが、R4 で足した


監査 R2 も APPROVE だった。should は、ブランド型を採らない理由が実際より大きく書かれていることで、[ADR-0023](./ADR-0023-plugins.md) と RECURRENCE の文を直した。`src/plugins/dtm/presets.ts` の m の定数が `DisplayLength` の型を持つこと（nit）は、名前に `METRES` があり、口からは出ていないので見送る。

### 実装の記録 R4（story を足した）

PR #59 で、触った部品に story が無いことを所有者が指摘した。CI が挙げた6つの部品に story を足した。本体のコードは変えていない。

| story | 写る所 |
|---|---|
| `DtmDialogBody.stories.tsx` | 標準の設定、詳細設定、入力の誤り、ft の表示 |
| `DtmDialogFooter.stories.tsx` | 「作る」が押せる所と押せない所 |
| `PluginDialogs.stories.tsx` | DTM のダイアログの全体。標準の設定、詳細設定（下まで送った所）、入力の誤り、ft の表示 |
| `Toolbar.stories.tsx` | レイヤーが無い所、点群を選んでいる所。全部のボタンが入るように 0.7 倍にしている |
| `ToolWindows.stories.tsx` | 間引きとフィルタのダイアログ、DTM の進捗 |
| `AppShell.stories.tsx` | 画面の枠。`navigator.gpu` を応答しない偽物にし、更新の確認を切って撮る |

共有する作り物は `src/plugins/dtm/view/story-program.ts` と `src/ui/shell/story-viewer.ts` に置いた。プラグインの story は `@storybook/react-vite` を import できない決まりなので、型を付けずに書いた。

`npm run pr:screenshots` は 6 部品の 32 枚を撮り、エラーは出なかった。明るい画像と暗い画像を目で見た。ft の表示では、移す前からの動きのとおり「カスタム」が選ばれる。画面の高さが足りないので、`PluginDialogs` の画像には本文の一部だけが写る。本文の全体は `DtmDialogBody` の画像で見る。移す前の DTM のダイアログの画像と並べて比べ、題名、文、項目の並び、ボタンが同じことを確かめた。画素の比較はしていない。
