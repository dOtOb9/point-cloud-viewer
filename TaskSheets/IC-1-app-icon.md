# IC-1: アプリのアイコンを作る

- 依頼: 所有者（2026-12-30）「このプロジェクト用のアイコンを作ってPRして」「５個くらい候補を作ってほしい」
- ブランチ: `feat/ic-1-app-icon`

## 目的

デスクトップと Android は Tauri、Web は Vite の初期のアイコンのままだった。3つの形態を、このアプリのアイコンに揃える。

## 受け入れ基準

- **AC-1** デスクトップ用の `src-tauri/icons/` の画像がすべて新しい図柄になっている
- **AC-2** Web 版のタブのアイコンが新しい図柄になり、GitHub Pages のサブパスでも読める
- **AC-3** `release.yml` が作る APK に新しいアイコンが入り、円や角丸に切り抜かれても図柄が欠けない
- **AC-4** 原本の SVG から、1つのコマンドで全部の画像を作り直せる

## 図柄の決定

5つの候補（A 点の立方体、B 地形、C 八分木、D 断面、E スキャナー）から、所有者が **D 断面**を選んだ（2026-12-30）。
橙の線が断面線、緑の点が地面の点群を表す。色は `src/index.css` の役割の色に合わせた（緑が主、橙が副、背景は濃紺）。

## 実装の記録 R1

### 選んだ方法

- 原本は `src-tauri/icon-source/` の SVG とマニフェスト。`npm run build:icons`（`tauri icon`）で画像を作る。新しい依存は無い
- `index.html` は原本の `icon.svg` を直接参照する。`public/` に写しを置くと、片方だけ直す間違いが起きるため
- Android の前景と単色の SVG は、図柄を 0.66 倍に縮めてある。マニフェストの `android_fg_scale` は旧形式の `ic_launcher.png` と `ic_launcher_round.png` にだけ効き、アダプティブアイコンの前景には効かなかった（Tauri CLI 2.11.5 で試した）
- `release.yml` では `tauri android init` の直後に `npm run build:icons` を実行する。`src-tauri/gen/android` があると、`tauri icon` はそこへ書き込む

### 採らなかった案

- Android の画像をコミットして `release.yml` で写す: 生成物が増え、原本とずれるおそれがある
- iOS 用と `64x64.png`: 使っていないので、`src-tauri/.gitignore` で除いた

### 触ったファイル

- `src-tauri/icon-source/`（新規）、`src-tauri/icons/`（作り直し）、`src-tauri/.gitignore`
- `index.html`、`package.json`、`.github/workflows/release.yml`、`docs/book/src/distribution.md`
- `public/vite.svg` と `public/tauri.svg` は、使う所が無くなったので消した

### 確かめたこと

- 作った画像をブラウザで並べて描き、アダプティブアイコンを円と角丸で切り抜いても図柄が欠けないことを見た
- `GITHUB_PAGES_BUILD=true npm run build` の `dist/index.html` が `/point-cloud-viewer/assets/icon-*.svg` を指す
- `npm run check:all` の13項目がすべて OK
- 同じ画像で小さいサイズも見た。32px 以下では点がつぶれ、橙の線が目立つ

### 確かめていないこと

- Windows のタスクバーとインストーラ、Android の実機のホーム画面での見え方

### 所有者の確認手順

1. `npm run dev` を実行し、ブラウザのタブのアイコンを見る
2. `npm run tauri dev` を実行し、ウィンドウとタスクバーのアイコンを見る。古いアイコンが残るときは Windows のアイコンのキャッシュを疑う
3. 手動実行した `release.yml` の成果物 `android-apk` をスマホに入れ、ホーム画面のアイコンを見る

## 監査の記録

### R1（2026-12-30、実装者とは別のエージェント）: APPROVE

- AC-1・AC-2・AC-4 は満たした。AC-3 は仕組みまで確かめ、APK そのものは未確認
- アダプティブアイコンの前景と単色の図柄は、中心からの最大半径が 32.21〜32.60dp で、安全円の 33dp に全密度で収まる
- F-1（should）: `icon.icns` は、原本が同じでも実行のたびに中の画像の並び順が変わる。`docs/book/src/distribution.md` に、原本を直していないときは差分を戻すことを書いた
- vitest は、cargo などと同時に走らせた回だけ `src/app/preview-layer-sequences.test.ts` の2件が時間切れで落ち、単独では全部通った。同時に走らせた負荷が原因と推定する

### APK の確認（2026-12-30、監査の後にメインが実施）

- `release.yml` を手動で実行した（run 52668924252、成功）。成果物の APK から画像を取り出し、`npm run build:icons` の Android 用の25枚と画素で比べた。25枚すべてが APK に入っていた（色の差は各成分2以内）
- アダプティブアイコンの XML も1つ入っていて、前景・背景・単色の3つを持つ
- APK の中の画像名は大文字と小文字だけが違うものがあり、Windows で普通に展開すると上書きされる。比べるときは1つずつ取り出す
