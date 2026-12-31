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

まだない。
