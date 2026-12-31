# UP-1: Windows 版をアプリの中から更新できるようにする

- 日付: 2026-12-31
- 依頼: 所有者「Windows版用の署名鍵も入れて自動更新できるようにしようかな？更新通知のところのMarkdown埋め込みとかは削除で」
- 関係: [配布と更新（ADR-0004）](./ADR-0004-distribution-and-update.md) の追記5

## 目的

今は、新しいバージョンの通知からリリースページを開き、インストーラーを自分で選んで入れる必要がある。Windows 版では、通知のボタンを押すだけで更新が終わるようにする。
0.2.0 に入れる。この仕組みが入った版を一度入れないと、その後の更新が始まらないため。

あわせて、通知に出している Release の説明文を消す。Markdown の記号がそのまま出て読みにくい。
0.2.0 から Android 版も Release に載せるので、`release.yml` が APK を Release に添付するようにする。

## 範囲

- 触ってよい: 更新の確認と通知（`src/app/update-check.ts`、`src/datasource/`、`src/state/useUpdateCheck.ts`、`src/ui/status/UpdateNotice.tsx`、`src/ui/settings/pages/UpdateDialog.tsx`）、`src-tauri/`、`release.yml`、`scripts/make-latest-json.mjs`、ADR-0004 の追記、設計書
- 範囲外: Android 版の中からの更新、Windows のコード署名、バージョン番号、0.2.0 の説明文

## 受け入れ基準

- **AC-1** Windows 版で「更新する」を押すと、新しい版がダウンロードされて入り、アプリが新しい版で開き直る
- **AC-2** 押すまで、ダウンロードもインストールもしない
- **AC-3** 署名が合わないファイルは入れず、理由を通知に出す。そのあと、もう一度試すこととリリースページを開くことができる
- **AC-4** 通知に Release の説明文を出さない
- **AC-5** NSIS で入れたアプリには exe、MSI で入れたアプリには msi を渡す
- **AC-6** Android 版の通知は、今までどおりリリースページを開く
- **AC-7** タグの実行で、`latest.json` と APK が下書きの Release に載る

## 記録


### 実装の記録（2026-12-31）

- 更新は Rust のコマンド `install_update`（`src-tauri/src/app_update.rs`）1つにした。決めた理由と追記4 の手順との違いは ADR-0004 の追記5 に書いた
- `src-tauri/tauri.conf.json` の `plugins.updater`（公開鍵と `latest.json` の場所）は、所有者が鍵を作ってから入れる。**入れるまで、このブランチのアプリは起動しない見込み**（更新プラグインが設定を必須にしているため。未検証）

#### ThinkBook で動かした結果

使い捨ての鍵で、名前と識別子を変えたテスト用のアプリを NSIS で作り、更新ファイルはこの PC から配った。

| 操作 | 結果 |
|---|---|
| 0.1.5 を起動する | 「新しいバージョンがあります: v0.1.6」が出た。説明文は出ない |
| 途中の1バイトを変えた更新ファイルで「更新する」を押す | `The signature verification failed` と出て、「リリースページを開く」「もう一度試す」が出た。ファイルは入らなかった |
| 正しいファイルで「もう一度試す」を押す | 進み具合が出たあとアプリが閉じ、0.1.7 が入って開き直った |

#### 確かめていないこと

- MSI で入れたアプリの更新
- GitHub の Release の `latest.json` からの更新と、`release.yml` のタグの実行（AC-7）
- Android の通知の画面（AC-6。コードを読んだだけ）
