# OF-2: iPhone の Web 版で、ファイルを選んでも無反応になるのを直す

- 依頼: 所有者（2026-12-30）「iphoneのWebで点群ファイルが開けないのもある．エラー画面出てこず、ファイルを選択しても何も反応がない」
- ブランチ: `fix/iphone-file-picker`

## 症状

所有者の iPhone で起きる。ファイルは iPhone 本体にある。選んだ後も「開く」のボタンは「開いています…」に変わらない。
もう一度選ぶと開けたことがあった気がする（所有者の記憶）。

## 原因（推定。iPhone で再現して確かめてはいない）

`src/datasource/file-picker.ts` は `<input type="file">` を作り、ページに付けずに `click()` する。
選んでいる間に Safari がこの要素を片付けると `change` が届かず、アプリは何も始めない。
`TaskSheets/R6-file-picker-in-datasource.md` に、ページに付けない要素の Safari での動作は未確認と書いてある。

ほかに、`src/app/open-files.ts` の `openFiles` は、描画の準備ができていないと何も知らせずに終わる。これも同じ見え方になる。

## 直し方

- `<input>` を見えない形でページに付け、選び終わるか取り消したら外す
- `openFiles` は、準備ができていないときにエラーを出す

## 受け入れ基準

- **AC-1** 選んでいる間は `<input>` がページにあり、選び終わるか取り消すと外れる
- **AC-2** 選んだファイルが呼び出し元に渡り、取り消すと `null` になる（今と同じ）
- **AC-3** 準備ができていないときに開こうとすると、エラーが画面に出る
- **AC-4** `npm run check:all` が全部 OK で、Web の E2E が通る
- **AC-5** 所有者の iPhone で、続けて5回選んで毎回「開いています…」に変わる

## 記録

### したこと（2026-12-30）

- `src/datasource/file-picker.ts`: `<input>` に `hidden` を付けて `document.body` に足してから `click()` する。`change` か `cancel` が来たら外す
- `src/app/open-files.ts`: 描画の準備ができていないときに、エラーを出して終わる
- `docs/book/src/flows/open-file.md`: 説明を実装に合わせた
- テスト: `src/datasource/file-picker.test.ts`（新規）と `src/app/open-files.test.ts`

### この方法を選んだ理由

監査役が見つけた公開の資料に、同じ症状と同じ直し方がある。

- Google の browser-fs-access は、`display: none` の `<input>` を body に付けて開く。コードに「付けないと iOS の Safari で `change` が確実には届かない」という説明がある（<https://raw.githubusercontent.com/GoogleChromeLabs/browser-fs-access/main/src/legacy/file-open.mjs>）
- WebKit の不具合 201289 はページに無い `<input>` が選択中に片付けられ、選んだ結果が捨てられるという報告（<https://bugs.webkit.org/show_bug.cgi?id=201289>）

採らなかった案: `<input>` を React の部品として常に置く方法。ファイルの選び方の違いを `file-picker.ts` にまとめる今の形が崩れる。

### 確かめたこと

- `npm run check:all`: 全部 OK
- `PCV_E2E_PORT=4417 npx playwright test`: 18 passed（Chromium）
- 新しいテスト3件は直す前の `file-picker.ts` では3件とも落ちる
- 監査（実装していない別のエージェント）: APPROVE

### 確かめていないこと

- iPhone で直ったか（AC-5）。原因も推定のまま
- 描画の準備の不足はボタンを押せる時点では起きにくいことが監査で分かった。エラーの追加は念のための対処である
- `change` が0件のファイルで届いた場合は、今も取り消しと同じく何も出ない。AC-5 で無反応が残ったら、まずここを調べる

### 所有者の確認手順

1. マージの後、公開ページの更新が終わったら、iPhone の Safari で Web 版を読み込み直す
2. 「開く」で iPhone 本体の点群を選ぶ。ボタンが「開いています…」に変わることを見る
3. 同じことを続けて5回する。1回は選ばずに取り消し、その後も開けることを見る
