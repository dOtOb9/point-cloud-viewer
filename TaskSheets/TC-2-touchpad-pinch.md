# TC-2: Windows 版で、タッチパッドのピンチでズームできるようにする

- 日付: 2027-01-01
- 依頼: 所有者（「PC でタッチパッドで Zoom ができなくて」。Windows 版で、ピンチの操作とみられる）

## 原因

wry 0.55.1 は、Tauri の `zoomHotkeysEnabled`（既定は `false`）の値を、WebView2 の `IsPinchZoomEnabled` にも渡す（wry の `src/webview2/mod.rs` 593 行）。このアプリは値を指定していないので、ピンチが無効になっている。

無効のとき、ピンチはページに届く前に捨てられる。これは同じ症状を直したほかのアプリの PR（[readest #9151](https://github.com/readest/readest/pull/9151) など）の説明で、このアプリではまだ確かめていない。

`src/renderer/orbit-camera.ts` の `onWheel` にも問題がある。動きの量を見ずに、イベント1回ごとに 1.1 倍ずつ拡大縮小する。ピンチは小さな動きのイベントを続けて送るので、届くようにするだけではズームが速くなりすぎる見込みである。横だけに動かした（`deltaY` が 0 の）ときも拡大する。

## 直し方

- 起動時に、WebView2 の `ICoreWebView2Settings5` でピンチだけを有効にする。`zoomHotkeysEnabled` は `false` のままにする。`true` にすると、Ctrl と + や − のキーで画面の部品まで拡大されるためである
- 点群と断面図の外でピンチしても、画面の部品が拡大されないようにする。`ctrlKey` の付いた `wheel` を、アプリの全体で止める
- ズームの倍率を `deltaY` の大きさから決める。マウスのホイール1段（100px）は今と同じ約 1.1 倍にする。ピンチは動きの量が小さいので、`ctrlKey` が付いているときは係数を大きくする
- 倍率の計算は純粋な関数にし、断面図（`src/app/section-view.ts` の `wheelZoomFactor`）と共通にする
- WebView2 の設定に失敗しても、アプリは起動する。失敗はログに残す

## 範囲

- 触ってよい: `src-tauri/`、`src/renderer/orbit-camera.ts` の `onWheel`、`src/app/section-view.ts`、倍率の関数、アプリの全体で `wheel` を止める配線、テスト、E2E
- 触らない: `src/renderer/orbit-camera.ts` のポインターの処理（TC-1 が直している）

## 受け入れ基準

- **AC-1** Windows 版の WebView2 で、起動した後に `IsPinchZoomEnabled` が `true`、`IsZoomControlEnabled` が `false` になる
- **AC-2** ピンチと同じ `wheel`（`ctrlKey` あり、`deltaY` が数 px）を続けて送ると、向きに合わせてなめらかに拡大縮小する。10 回で 2 倍を超えるような急な変化をしない
- **AC-3** マウスのホイール1段の倍率は、今とほぼ同じ（約 1.1 倍）。`deltaY` が 0 なら変わらない
- **AC-4** 点群の外でピンチしても、画面の部品は拡大されない。レイヤー欄などのふつうのスクロールは変わらない
- **AC-5** 断面図でもピンチで拡大縮小できる
- **AC-6** Android 版のビルドに影響しない

## 所有者の確認手順

1. タッチパッドのある PC で Windows 版を開き、点群の上でピンチする。広げると近づき、狭めると離れることを見る
2. 2本指の上下スクロールとマウスのホイールでも、ズームの速さが不自然でないことを見る
3. レイヤー欄の上でピンチしても、画面の文字やボタンの大きさが変わらないことを見る

## 記録

### 実装の記録 R1

#### 何をしたか

- `src-tauri/src/pinch_zoom.rs`（新規）: Windows だけ、`setup` で `with_webview` を使い、`ICoreWebView2Settings5::SetIsPinchZoomEnabled(true)` を呼ぶ。設定した後に `IsPinchZoomEnabled` と `IsZoomControlEnabled` を読み戻し、ログに出す。失敗は警告のログにして、起動は続ける。依存は `cfg(windows)` の `webview2-com` 0.38 と `windows-core` 0.61（どちらも `Cargo.lock` に入っていた版）
- `src/renderer/wheel-zoom.ts`（新規）: 倍率を求める関数 `wheelZoomFactor`。`orbit-camera.ts` の `onWheel` と断面図が使う。`deltaY` が 0 の `wheel` は、点群では何もしない
- `src/state/page-zoom.ts`（新規）: `ctrlKey` の付いた `wheel` を `window` の捕捉の段で打ち消す。`src/main.tsx` から呼ぶ
- `src/index.css`: `html` に `touch-action: pan-x pan-y` を足した
- `src/ui/toolbar/useToolbarDragScroll.ts`: `ctrlKey` の付いた `wheel` では横にスクロールしない
- `src/core/app-shortcut-keys.test.ts`: このテストは `ctrlKey` を含むファイルをキー操作のファイルとして数える。ピンチのためだけに `ctrlKey` を見る3つのファイルは、`keydown` などが無ければ数えないようにした

#### 倍率の決め方

- `ctrlKey` なし: `exp(-px × 0.001)`。ホイール1段（100px）で 1.105 倍
- `ctrlKey` あり: `exp(-px × 0.01)`。ただし1回の `px` は ±10 までにする。Chromium はタッチパッドのピンチを `deltaY = -100 × ln(指の広がりの比)` の `wheel` にする（`components/input/touchpad_pinch_event_queue.cc`）ので、指を 1.5 倍に広げると 1.5 倍になる
- ±10 の上限は、Ctrl を押しながらマウスのホイールを回したとき（`ctrlKey` ありで 100px）のためにある。上限が無いと1段で約 2.7 倍になる。上限があれば、ふつうの1段と同じ 1.105 倍になる

#### 設定を反映する時点

Microsoft の文書では、`IsPinchZoomEnabled` を `FALSE` にした効果は次のナビゲーションから出る。`TRUE` に戻すときの時点は書かれていない。実際のアプリで試すと、起動して最初に読み込んだページにピンチの `wheel` が届いた。再読み込みなどの手当ては足していない。

#### 実際のアプリで確かめたこと

`npx tauri build --debug --no-bundle` で、識別子を `com.pointcloudviewer.tc2` に変え、WebView2 のデータのフォルダも一時フォルダにして起動した。所有者のインストール済みのアプリのデータは使っていない。`pinch_zoom::enable` の呼び出しだけを外したビルドと比べた。操作は CDP で合成した。

| 操作 | 呼び出しを外したビルド | この変更 |
|---|---|---|
| 起動時のログ | なし | `IsPinchZoomEnabled=true, IsZoomControlEnabled=false` |
| タッチパッドのピンチ（`Input.synthesizePinchGesture`、`mouse`）1.5 倍。最初のページ | `wheel` 0 回 | `wheel` 17 回。全部 `ctrlKey` あり、全部打ち消した。`deltaY` の合計 -40.5、絶対値の最大 3.3。ページの倍率 1.000 |
| 同じ操作。`window` で打ち消していない空のページ | `wheel` 0 回、倍率 1.000 | 倍率 1.500 |
| 指2本のタッチ（`Input.dispatchTouchEvent`）。アプリのページ | 倍率 1 | 倍率 1 |
| 同じ操作。`html` の `touch-action` を `auto` に戻す | 倍率 1 | 倍率 4 |

最後の行では、ピンチを有効にしたアプリが、合成したタッチでも画面の部品を拡大した。`touch-action` はこれを止めている。タッチ画面の Windows でも同じことが起きる見込みである（実機では未確認）。そのため、シートの「直し方」に無い CSS を足した。`Input.synthesizePinchGesture` の `touch` は、どちらのビルドでもページの倍率が変わらなかったので、根拠にしていない。

#### 受け入れ基準

| AC | 確かめ方 |
|---|---|
| AC-1 | 上の表の起動時のログ |
| AC-2 | `wheel-zoom.test.ts`、`orbit-camera-wheel.test.ts`。実際のアプリの点群では未確認 |
| AC-3 | 同じ2つのテスト |
| AC-4 | `page-zoom.test.ts`、`e2e/web-page-zoom.spec.ts`（打ち消しとタッチのピンチ）、上の表 |
| AC-5 | `section-view.test.ts` のピンチのテスト。実際のアプリの断面図では未確認 |
| AC-6 | 追加した依存と Rust の処理は `cfg(windows)` の中にある。Android のビルドは、この PC に NDK が無いので未確認 |

#### 実行した検査

- `npm run check:all`: 13 項目すべて OK
- `src-tauri` の `cargo test`: 117 passed
- `PCV_E2E_PORT=4415 npx playwright test`: 31 passed

#### 挙動が変わるところ

- Web 版でも、Ctrl とホイールによるブラウザの拡大と、画面の部品の上のタッチのピンチが効かなくなる。Ctrl と + や − のキーは変わらない。Android 版にも同じ CSS と `wheel` の処理が入る
- ホイールの倍率は `deltaY` の大きさに比例する。Windows の「1回にスクロールする行数」を変えている PC では、ズームの速さも変わる見込み（未確認）

#### 採らなかった案

- `zoomHotkeysEnabled` を `true` にしてから `IsZoomControlEnabled` を `false` に戻す: 戻すのに失敗すると、キーで画面の部品が拡大されたままになる
- ページの再読み込みで設定を反映する: 上のとおり要らなかった

#### 確かめていないこと

- タッチパッドの実機のピンチ（この PC にタッチパッドが無い）。「所有者の確認手順」の 1〜3 が残っている
- タッチ画面の実機
- リリースビルド（確かめたのはデバッグビルド）

### 取り込みの記録 R2

- `origin/develop`（`424cded9`、DS-1 の `datasource` のフォルダ分けを含む）をマージした（`46f8d5b8`）。コンフリクトは出なかった。このタスクで足したファイルは `datasource` を import していないので、直す所は無かった
- `README.md` の操作の表に、タッチパッドのピンチを書き足した。`docs/releases/next/tc-2.md` を足した。画面の見た目は変わらないので、画像は無い
- 所有者の判断（2027-01-01）: Web 版で Ctrl とホイールによるブラウザの拡大を止めたままにする
- 取り込んだ直後の `check:docs` は、`ADR-0028` が DS-1 で移る前の `source-format.ts` を指していたので失敗した。このファイルは `origin/develop` と同じ内容だったので、`develop` の CI（run 53019942648、PR #55 のマージ）も同じ行で失敗している。参照の場所だけを直した
- 最後のコードでの検査: `npm run check:all` は 13 項目すべて OK、`src-tauri` の `cargo test` は 117 passed、E2E は 31 passed。実際のアプリでの合成操作は R1 の結果で、取り込みの後はやり直していない
- `node scripts/check-task-sheet.mjs origin/develop` は終了コード 1 になる。指摘は `ADR-0028-external-programs.md` の参照の場所を直した1行だけで、このシートへの指摘は無い。`check:docs` を通すために要る直しなので、直したままにした（DS-1 の `ADR-0026` と同じ扱い）

### 実装の記録 R3（監査 R1 の should の3件）

#### F-1: Firefox のホイール1段

Firefox は、`deltaMode` より先に `deltaY` を読むと、行単位の値を px に直して返す（監査の指摘による。Firefox の実機では未確認）。R1 のコードは `deltaY` を先に読んでいたので、1段が約 1.05 倍になる見込みだった。

- `wheel-zoom.ts` は、`readDeltaModeBeforeDeltaY` で `deltaMode` を先に読む。`orbit-camera.ts` の `onWheel` は `deltaY` を直接読まず、倍率が 1 なら何もしない
- 行単位の換算は、1行を 100/3 px にした。3行で 100px になり、約 1.105 倍になる。Chrome・Edge・WebView2 の px の値とピンチの計算は変えていない
- テストは、読む順番で返す値が変わる代役（`fake-firefox-wheel.ts`）を使う。`deltaY` を先に読む形に戻すと、3件が落ちることを確かめた
- Firefox のピンチの `deltaMode` と値は確かめていない

#### F-3: 配線のテスト

- 断面図の上の `wheel` で倍率が変わるテストと、ピンチで断面図のボタンの列が横に動かないテストを足した（`SectionToolbar.test.tsx`）
- 滑らかなズームの途中の横スクロールで、ズームの向きが変わらないテストを足した（`orbit-camera-wheel.test.ts`）
- `src/main.tsx` の `blockPageZoom` の呼び出しと import を一時的に消すと、`e2e/web-page-zoom.spec.ts` の「ピンチの wheel は打ち消し」が落ちた
- `node scripts/wiring-mutations.mjs origin/develop`（対象は `section-view.ts`・`main.tsx`・`orbit-camera.ts`・`wheel-zoom.ts`・`page-zoom.ts`・`SectionPanel.tsx`・`useToolbarDragScroll.ts`、テストは関係する vitest）の結果は `14 mutations, 1 survived`。残った1件は `main.tsx` の呼び出しで、vitest は `main.tsx` を読まないためである。上の E2E が落ちることで代える。`fake-firefox-wheel.ts` はテストの代役なので対象から外した

#### 検査

- 型の検査、lint、`check:circular`、`check:docs`、`check:comments` は OK。vitest は関係する範囲（`renderer`・`ui/section`・`ui/toolbar`・`app/section-view`・`state`・`core` など）で 1132 passed、40 skipped
- `PCV_E2E_PORT=4540` の E2E（`web-page-zoom`・`web-tools`・`web-map-credit`・`web-view-button`・`web-map-mode`）は 15 passed
- `develop` は、同じ `ADR-0028` の直しを PR #57 で取り込んだ。そのため `node scripts/check-task-sheet.mjs origin/develop` は OK になった（R2 の記録の終了コード 1 は解消した）

監査 R2 は APPROVE だった。次の版のメモが、前の版の断面図も急に拡大していたように書いていたので直した。前の版の断面図は動かした量に比例し、ピンチではわずかしか動かなかった。
- 触った部品 `SectionPanel.tsx` に story が無かったので、`SectionPanel.stories.tsx` を足した（断面線があるときと無いとき。点は作り物）。`npm run pr:screenshots` で撮った明暗 4 枚を見た。断面線があるときは CSV のボタンが出て、レイヤー名は「作り物の…」に省かれる

### 所有者の確認（2027-01-01）

所有者は ThinkBook に最新の `develop` を入れ直して、タッチパッドの拡大縮小を試した。結果は「大丈夫だった」。拡大縮小の速さの計算は変えていない。
