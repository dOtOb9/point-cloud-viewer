# PL-4 プラグインを動かす側を `src/plugin-host/` に改名して分ける

- 状態: 未着手。PL-3（DTM の移行）が `develop` に入ってから始める
- 決定: 2027-01-01、所有者。名前は `src/plugin-host/`
- 関係: [ADR-0023](./ADR-0023-plugins.md)

## 目的

`src/core/` にある本体のコードは `plugin-host.ts` だけで、中身はプラグインを動かす仕組みである。文書の「コア」はプラグイン以外の本体全部を指すので、名前が合っていない。フォルダを改名し、1つのファイルにある5つの役割を分ける。

## 進め方

PR を3つに分ける。

### 1. 改名

- `src/core/` を `src/plugin-host/` に移す。`git mv` で移し、中身は import のパスだけを直す
- パスを書いてある所も直す: `eslint.config.js`、`src/layer-rules.test.ts`、`src/code-limits.test.ts`、`app-shortcut-keys.test.ts`、`AGENTS.md`、`ARCHITECTURE.md`、ADR、設計書
- 終わった作業の記録（`RECURRENCE.md` と過去のシート）は書き換えない。`check:docs` が落ちた所だけ直す
- `adr-shape.test.ts` は ADR と `PluginHost` の口を突き合わせるテストなので、一緒に移す

### 2. ファイルの分割

動きと外から使う名前は変えない。

| ファイル | 中身 |
|---|---|
| `plugin-host.ts` | `createPluginHost`、起動と停止 |
| `registrations.ts` | ボタン、ダイアログ、背景などの登録と取り消し |
| `shortcuts.ts` | キーの重なりの確認、入力中かどうかの判定、実行 |
| `subscriptions.ts` | 購読と、停止したときの片付け |
| `api/` | プラグインに渡す口の実装。口ごとに1ファイル |

クラスと汎用の仕組みは足さない。`viewFor` と `mapFor` はプラグインに見せる物を絞る場所なので残す。

### 3. 中身を直す

- `removeRegistrations` の `unchanged` の比較をなくす。登録の種類を足したときに比較に書き忘れると、その種類だけを登録したプラグインの物が停止しても残り、型では気づけない
- `SettingsApi.read` が保存領域の読み取りに失敗したとき、`write` と同じく報告する。戻り値は `null` のまま
- プラグインが受け取る `close()` は `onClose` を呼ばず、利用者が閉じたときの `closeDialog` は呼ぶ。テストで固定された動きなので変えず、違いを `src/plugin-api` のレファレンスに書く

## 受け入れ基準

- **AC-1** `src/core/` がなく、`src/plugin-host/` に React・`src/ui`・`src/state` の import を足すと lint が落ちる
- **AC-2** 1 と 2 の PR ではテストの期待する値を変えない
- **AC-3** 3 の PR では登録の種類ごとに、それだけを登録したプラグインを停止すると消えることをテストで確かめる
- **AC-4** 3 の PR では読み取りの失敗が報告されることをテストで確かめる

## 記録

（作業役がここに足す）
