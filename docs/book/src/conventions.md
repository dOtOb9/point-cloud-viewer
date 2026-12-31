# 規約1〜5

[`TaskSheets/ARCHITECTURE.md`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ARCHITECTURE.md)
はこう書いています。

> この4つが崩れると Web 版が出せなくなるか、実装が追えなくなる。

2026-10-18 に5つ目（React は表示だけ）が加わりました。5つとも「崩れても普通のビルドは通ってしまう」種類の約束です。
だからこそ明文化され、うち4つ（1・2・3・5）は CI（[`.github/workflows/ci.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/ci.yml)）で機械的に検査されています。
規約1は `invariants` ジョブが、規約2・3・5は `frontend` ジョブの `npm run lint`（ESLint、[`eslint.config.js`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/eslint.config.js)。RF-1 から）が見ます。

## 規約1: `pcv-core` は Tauri を知らない

`crates/pcv-core` は `tauri` に依存せず、`wasm32-unknown-unknown` ターゲットでビルドできます。

**なぜ**: Web 版のバックエンド（COPC の読み込み・octree 走査・座標変換）は、
`pcv-core` をそのまま wasm にコンパイルして成立させています（[pcv-wasm の章](./rust/pcv-wasm.md)）。
ここに Tauri や wasm 固有の依存（`wasm-bindgen`/`web-sys` など）が混ざると、
デスクトップ版はビルドできても Web 版が成立しなくなります。wasm 固有の依存は
`crates/pcv-wasm` 側に閉じ込め、`pcv-core` には持ち込みません。

**CI での検査**: `invariants` ジョブの「規約1」ステップ。

```yaml
- name: "規約1: pcv-core が wasm32 でビルドできる"
  run: cargo build -p pcv-core --target wasm32-unknown-unknown
```

さらに `.github/workflows/pages.yml` では、`crates/pcv-wasm` を実際にビルドし直して
Pages へ配信するため、規約1が壊れていれば Pages のデプロイ自体が失敗します。

## 規約2: Tauri の API を import してよいのは `src/datasource/tauri/tauri.ts` だけ

他のファイルは `DataSource` インターフェース（[`src/datasource/api/DataSource.ts`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src/datasource/api/DataSource.ts)）
しか見ません。Web 版は `src/datasource/web/web.ts`（`WebSource`）がこれを実装します。

**なぜ**: Tauri の API が他のファイルに散らばると、Web 版を出すときにそのファイルも
書き直す必要が生まれます。1ファイルに閉じ込めておけば、`WebSource` を差し替えるだけで
Web 版が成立します（[ADR-0001](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0001-architecture.md)）。

**CI での検査**: `frontend` ジョブの `npm run lint`。`eslint.config.js` の `no-restricted-imports`・`no-restricted-syntax` が、
`src/datasource/tauri/tauri.ts` 以外のファイルで `@tauri-apps/` で始まるパッケージ（`@tauri-apps/api` も、`@tauri-apps/plugin-dialog`・`@tauri-apps/plugin-opener` などのプラグインも）を
import すると落とします。見るのは import 文・動的 `import()`・型の `import()`・`require()` だけなので、コメントや文字列にパッケージ名を書いても落ちません。
このルールが捕まえる形は `src/layer-rules.test.ts` がテストしています。

## 規約3: `src/renderer/` は React を知らない

`src/renderer/` 配下のコードは `<canvas>` と `DataSource` だけを受け取ります。
逆に `src/ui/` はレンダラを直接触らず、`src/state/` を経由します。

**なぜ**: レンダラを React から独立させておくことで、WebGPU を一切起動せずに
`vitest` でロジック（どのノードを描くか、点予算をどう調整するか等）を検証できます。
`src/renderer/` の内部はさらに3つに分かれています（[renderer の章](./frontend/renderer.md)参照）。

- `node-selection.ts` — どのノードを描くかの判定（純粋関数）
- `gpu-resources.ts` と、そこから呼ぶパスごとのファイル（`point-pass.ts`・`sky.ts`・`ground-grid.ts`・`edl.ts`・`depth-pick.ts`） — WebGPU の API を直接叩くのはここだけ
- `point-cloud-renderer.ts` — フレームループ・カメラ・統計のオーケストレーション

**CI での検査**: `frontend` ジョブの `npm run lint`（ESLint。RF-1 で、それまでの `invariants` ジョブの文字列検索から置き換えました）。
`src/renderer/` で `react`・`react-dom` を import するか、JSX を書くと落ちます。`src/ui/` が `PointCloudRenderer` クラス（`point-cloud-renderer.ts`）を import しても落ちます。
規約2と同じく import と構文だけを見るので、コメントに `from "react"` と書いても落ちません。

## 規約4: 大きいデータは `pcv://` カスタムプロトコルで運ぶ

`invoke` は制御メッセージ（ファイルを開く、変換を始める、といった指示）専用です。
ノードのバイナリ（数百 KB〜数 MB）は `pcv://` カスタムプロトコルで運びます。

**なぜ**: [M0-3](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/M0-feasibility.md) の実測で、`invoke` は Windows で `pcv://` の約1/8〜1/60 のスループット
しか出ないことを確認しています（100MiB で `invoke` は約10秒、`pcv://` は約1秒）。
LOD ストリーミングのように継続的にノードを流し込む用途では、この差が直接体感に出ます。

Web 版では `invoke` 自体が存在しないため、この規約は「大きいデータは
`postMessage` 1往復あたりを小さく保つ」という形で引き継がれています
（COPC のノードは1チャンクぶんだけを読む。変換の進捗も点数カウンタだけを送る）。

**CI での検査**: 自動検査はありません。新しい重いデータ経路を `invoke` で足していないかは
レビューで保つ約束です。

## 規約5: React は表示だけ。`src/app/` は React を知らない

React の部品（`src/ui/`）は、状態を表示し、操作されたら `src/app/` の関数を呼ぶだけにします。
ファイルを開く・変換を待つ・レイヤーを管理する、といった**手順のある処理**は、`src/app/` の**普通の関数**に書きます。
関数は、読む物・変える物を全部、引数のコンテキスト（例: `viewer.fileOpen.fileOpenContext`、`viewer.layers`）で受け取ります。
`src/app/` は `react` も `src/state/use*` のフックも import しません。

**状態は React に置きます**（`src/state/` の小さなフックの `useState`）。`src/app/` の関数は、コンテキストで渡された setter でだけ状態を変え、
自分の中に状態を隠し持ちません。何に副作用を起こすかは、引数を見れば全部分かります。

**クラスは、長く生きる資源を持つものだけ**にします（WebGPU の資源を持つ `PointCloudRenderer`、Worker を持つ `WebSource`）。
最初の版（R12）では開く処理を `FileOpener` クラスにしましたが、状態を隠し持ち、React とのつなぎにも工夫が要ったため、
所有者の判断で関数に改めました（R13）。Unreal Engine でむやみにクラスを作らないのと同じ考え方です。

`src/ui/` は `src/app/` の関数を直接呼びます（`openFiles(fileOpenContext, items)`、`setLayerVisible(layers, id, visible)`）。
こうすると、呼んでいるところで F12 を押せば、関数の本体に飛べます。

**なぜ**: フックで手順を書くと、React の手続きがロジックに混ざって、処理を上から順に追えなくなるからです。
描画のたびに関数が呼び直される、`useCallback` の依存配列、古い値を避けるための ref、`useEffect` の呼び出し順、などです
（R11 のあとの `useFileOpen.ts` がそうでした）。Unreal Engine の UMG（見た目）と C++（ロジック）の分け方に近い形です。
`PointCloudRenderer`（規約3）は、もともとこの形です。

**移し方**: 1つの関心ごとずつ移します。最初はファイルを開く処理です（R13、`src/app/open-files.ts`）。

**CI での検査**: `frontend` ジョブの `npm run lint`（ESLint）。`src/app/` で `react` の import、JSX、
`src/state/use*` の import（`import type` も）があると落ちます。決定の記録は
[ADR-0021](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0021-thin-react.md) です。
`src/app/` が `src/datasource/tauri/tauri`・`web/web` を import しても（`import type` も）落ち、`src/app/` のテストがこの2つを `vi.mock` などで差し替えても落ちます。
ツール・保存・キャンセルは `DataSource.tools` から呼びます（RF-2、[ADR-0025](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0025-tools-in-datasource.md)）。

## まず読むファイル

- [`TaskSheets/ARCHITECTURE.md`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ARCHITECTURE.md) の「守る規約」節
- [`.github/workflows/ci.yml`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/.github/workflows/ci.yml) の `invariants` ジョブ（規約1）と `frontend` ジョブ（規約2・3・5 の `npm run lint`）
- [`eslint.config.js`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/eslint.config.js) と、そのテストの `src/layer-rules.test.ts`
