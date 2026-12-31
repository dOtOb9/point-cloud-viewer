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

まだない。
