<div align="center">

<img src="docs/releases/images/v0.1.6-map.jpg" alt="渋谷駅前の点群を、地図の上に立体で表示した point-cloud-viewer の画面" width="100%">

<br><br>

**数億点の点群を、ブラウザでも、タブレットでも。**

開いて、測って、切って、図面や地形データにできる無料の点群ビューアです。

[![ブラウザで試す](https://img.shields.io/badge/%E3%83%96%E3%83%A9%E3%82%A6%E3%82%B6%E3%81%A7%E8%A9%A6%E3%81%99-Web%20%E7%89%88-15803d?style=for-the-badge&labelColor=0f172a)](https://dotob9.github.io/point-cloud-viewer/)
[![Windows 版をダウンロード](https://img.shields.io/github/v/release/dOtOb9/point-cloud-viewer?label=Windows%20%E7%89%88%E3%82%92%E3%83%80%E3%82%A6%E3%83%B3%E3%83%AD%E3%83%BC%E3%83%89&style=for-the-badge&color=15803d&labelColor=0f172a)](https://github.com/dOtOb9/point-cloud-viewer/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/dOtOb9/point-cloud-viewer/ci.yml?branch=main&label=CI&style=for-the-badge&labelColor=0f172a)](https://github.com/dOtOb9/point-cloud-viewer/actions/workflows/ci.yml)

[特長](#数億点でも開ける) ・ [すぐに試す](#すぐに試す) ・ [できること](#できること) ・ [Windows で使う](#windows-で使う) ・ [開発](#開発) ・ [設計書](https://dotob9.github.io/point-cloud-viewer/book/)

</div>

## 点群とは

レーザー測量やドローンの写真から作る、位置を持った点の集まりです。建物や地形を、色の付いた無数の点で立体に表します。上の画像は、約640万個の点で表した渋谷駅前です。

LAS・LAZ・COPC・PLY・PCD・E57 のファイルを開けます。

## 数億点でも開ける

ファイルを丸ごとメモリに載せず、いま見ている所に要る点だけを読みます。使うメモリが点の数に比例して増えないので、メモリの少ない端末でも大きな点群を開けます。

<table>
<tr>
<td width="73%" valign="top"><img src="docs/readme/laptop-348m.jpg" alt="ノート PC のブラウザで約3.5億点の渋谷を開き、駅の周りに近づいた画面" width="100%"><br><sub>内蔵 GPU のノート PC で開いた約3.5億点</sub></td>
<td width="27%" valign="top"><img src="docs/readme/tablet-348m.jpg" alt="Android タブレットで同じ約3.5億点を開いた画面" width="100%"><br><sub>メモリ 4GB のタブレットで開いた同じ点群</sub></td>
</tr>
</table>

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/readme/memory-by-points-dark.svg">
<img src="docs/readme/memory-by-points-light.svg" alt="点の数とメモリの比較。約640万点では約290MB、約3.5億点では約300MB" width="100%">
</picture>

| 点群 | 開いた端末 | 結果 |
|---|---|---|
| 約10.6億点（13.1GB） | Windows PC（RTX 4070）のブラウザ | 約1秒で最初の点が出た。メモリの量は約3.5億点のときと同じくらい |
| 約3.5億点（4.2GB） | 内蔵 GPU（Iris Xe）のノート PC（メモリ 16GB）のブラウザ | 約1秒で最初の点が出た。視点を動かしている間は、全体の表示で 60fps、街に近づくと約30fps。ブラウザ全体のメモリは約770MB |
| 約3.5億点（4.2GB） | メモリ 4GB の Android タブレット（OPPO Pad Air） | 約2秒で最初の点が出た。視点を動かしている間は、全体の表示で 60fps、街に近づくと約45fps |

<sub>どれも、東京都の点群をつないで作った COPC 形式のファイルで測りました。fps は中央値です。一度に描く点の数は端末の速さに合わせて自動で変わります。タブレットは公開前の Android 版での結果です。条件と詳しい値は[計測の記録](TaskSheets/BENCH-low-spec-devices.md)にあります。</sub>

COPC は、見る所だけを読めるように点を並べた LAZ です。LAS や LAZ などを開くと、アプリが COPC に変換します。数億点の LAS や LAZ は、Windows 版で開くのがお勧めです。約10.6億点を COPC にしたときも、変換の処理が確保したメモリは約400MB でした。

## どこでも使える

| | 使い方 |
|---|---|
| PC のブラウザ | [Web 版](https://dotob9.github.io/point-cloud-viewer/)を開くだけ。インストールは要りません |
| スマートフォン・タブレット | 同じ Web 版を Android の Chrome で開きます。画面の幅に合わせて並びが変わり、指で操作できます |
| Windows | [インストーラー](#windows-で使う)で入れます |
| Android のアプリ | 準備中です |

## インストーラーは 3.9MB

画面の表示に Windows の WebView2 を使うので、アプリに含めるものが少なく済みます。

<picture>
<source media="(prefers-color-scheme: dark)" srcset="docs/readme/installer-size-dark.svg">
<img src="docs/readme/installer-size-light.svg" alt="Windows 版のダウンロードの大きさ。point-cloud-viewer は 3.9MB、MeshLab は 77MB、PotreeDesktop は 110MB、CloudCompare は 273MB" width="100%">
</picture>

<sub>2026年12月31日に、各ソフトの公式の配布ファイルで調べました（point-cloud-viewer 0.1.6、MeshLab 2025.07d、PotreeDesktop 1.8.2、CloudCompare 2.14.0）。できることはソフトごとに違います。</sub>

## すぐに試す

インストールは要りません。点群を持っていなくても、サンプルで試せます。

1. [渋谷駅前のサンプル](https://github.com/dOtOb9/point-cloud-viewer/releases/download/v0.1.6/tokyo-shibuya-station.copc.laz)（約77MB）をダウンロードします。
2. PC の Chrome か Edge で [Web 版](https://dotob9.github.io/point-cloud-viewer/)を開きます。
3. 左上の「開く」を押して、ダウンロードしたファイルを選びます。

渋谷の街が出たら、動かしてみてください。

| したいこと | マウス | タッチ |
|---|---|---|
| 回す | 左ドラッグ | 1本指でドラッグ |
| 近づく・離れる | ホイール | 2本指で広げる・狭める |
| 横にずらす | ホイールを押しながらドラッグ | 2本指でドラッグ |
| 見たい所へ移動する | ダブルクリック | ダブルタップ |

開いた点群は手元の端末で処理し、サーバーには送りません。

## できること

### 線を引いて断面図を作る

<img src="docs/releases/images/v0.1.6-section.jpg" alt="渋谷の点群に線を引き、右下に断面図を出した画面" width="100%">

「断面」を押して2か所をクリックし、「作る」を押すと、断面図ができます。オレンジの線は自動で見つけた地面で、なぞって直せます。書き出しは CSV と DXF です。

<table>
<tr>
<td width="50%" valign="top">

### 📏 測る

<img src="docs/readme/measure.jpg" alt="2つの点を線で結び、距離・水平の長さ・高さの差を出した画面" width="100%">

点をクリックして、距離・高さ・面積を測れます。

</td>
<td width="50%" valign="top">

### 🗺️ 地図に重ねる

<img src="docs/readme/map-2d.jpg" alt="渋谷の点群を、真上から見た地図に重ねた画面" width="100%">

日本の座標系を持つ点群の下に、国土地理院の地図を敷けます。真上から見る 2D 表示にも切り替わります。

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ✂️ 切って整える

<img src="docs/readme/cut.jpg" alt="切り出す範囲を4つの点で囲んだ画面" width="100%">

要る所だけを切り出す「カット」、点を減らす「間引き」、ノイズを除く「フィルタ」、複数の点群をまとめる「合成」があります。

</td>
<td width="50%" valign="top">

### ⛰️ 図面や GIS で使う

<img src="docs/releases/images/v0.1.6-raster.jpg" alt="点群を真上から見た画像にして GeoTIFF に書き出す画面" width="100%">

真上から見た画像を GeoTIFF に、建物や木を除いた地面を GeoTIFF と LandXML にできます。

</td>
</tr>
</table>

どの操作も結果を新しいレイヤーやファイルに作るので、元の点群は変わりません。

## Windows で使う

1. [Releases](https://github.com/dOtOb9/point-cloud-viewer/releases/latest) の Assets から `point-cloud-viewer_<バージョン>_x64-setup.exe` をダウンロードして開きます。
2. 「Windows によって PC が保護されました」と出たら、「詳細情報」→「実行」で進めます。インストーラーにコード署名をしていないためです。

新しいバージョンが出ると、起動したときに知らせます。

## 知っておいてほしいこと

- WebGPU が使えるブラウザと GPU が要ります。使えないときは、理由を画面に出します
- Windows 11 と、Android タブレットで確かめています。Windows 10、スマートフォンの実機、iPhone、Mac では確かめていません
- 地図を表示すると、見ている場所が国土地理院に伝わります。はじめに、表示してよいかを聞きます
- 画面は日本語だけです

不具合や要望は [Issues](https://github.com/dOtOb9/point-cloud-viewer/issues) へお寄せください。

## 開発

Tauri v2・React・WebGPU・Rust で作っています。

[Node.js](https://nodejs.org/) 22.12 以上を入れて次を実行し、`http://localhost:1420` を開くと、Web 版が手元で動きます。

```bash
git clone https://github.com/dOtOb9/point-cloud-viewer.git
cd point-cloud-viewer
npm install
npm run dev
```

デスクトップ版を動かすには、[Tauri の準備](https://v2.tauri.app/start/prerequisites/)にある Rust などを入れてから、次を実行します。

```bash
npm run tauri dev
```

Rust 側を変えたら、`npm run build:wasm` で Web 版が使う wasm（`src/wasm/pcv-wasm/`）を作り直してコミットします。

| 知りたいこと | 読むもの |
|---|---|
| コードの全体像と読む順番 | [設計書](https://dotob9.github.io/point-cloud-viewer/book/) |
| 守っている規約 | [TaskSheets/ARCHITECTURE.md](TaskSheets/ARCHITECTURE.md) |
| 設計を決めた理由 | [ADR の索引](https://dotob9.github.io/point-cloud-viewer/book/adr-index.html) |

## ライセンス

[Apache License 2.0](LICENSE-APACHE) か [MIT License](LICENSE-MIT) のどちらかを選んで使えます。

特に別段の意思表示がない限り、あなたが本プロジェクトに意図的に提出した貢献は、
Apache-2.0 の定義に従い、追加の条件なく上記のデュアルライセンスで提供されるものとします。

## データの出典

- 点群: 東京都デジタルツイン実現プロジェクト「[区部点群データ](https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024)」（CC BY 4.0）を加工して作成
- 地図: [地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)
