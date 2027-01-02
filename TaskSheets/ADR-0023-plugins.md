# ADR-0023: TS 側の機能はプラグインとして分け、後から第三者の機能を足せるようにする

- 状態: 採択（所有者の依頼 2026-11-16「Unreal Engine の Plugin のように、TS 側の機能をすべて Plugin として分離し、3rd Party の機能を入れる余地を作れるか。可能なら作業に追加」。
  可能と判断し、設計の細部はコーディネーターが決めた。外部のプラグインは所有者の決定（2026-11-16）で「権限が要る処理は利用者に許可を求め、許可は設定から後で編集できる」形で入れる）
- 日付: 2026-11-16
- 関係: [ADR-0022](./ADR-0022-tea-architecture.md)（各プラグインは TEA の1プログラム）、[ADR-0018](./ADR-0018-layer-centric-operations.md)、
  REVIEW の A-1（ツールが `DataSource` に入っていない）・A-3（層の規約の抜け穴）

## 可能か

可能。今の機能（計測・断面・選択・結合・ラスタ・間引き・フィルタ・DTM・視点）は、どれも「リボンのボタン → ダイアログ → 長い処理（`DataSource` 経由） → 新しいレイヤー／計測レイヤー」
という同じ形をしている。違いは配線が `Toolbar.tsx`・`AppShell.tsx`・`useCopcViewer.ts`・`src/app/*` に**機能ごとに手で書かれている**ことだけ。
この配線を「ホストが差し出す API」と「プラグインが登録する物」に分ければよい。WebGPU のレンダラ・データの読み込み（Rust/wasm）・レイヤーの一覧・殻（リボン・ダイアログの枠・ステータスバー）は**コア**として残す。

## 決定

### 形

```
src/plugin-api/      プラグインが import してよい唯一のコアの入口（型と小さな関数だけ。apiVersion を持つ）
src/plugins/<id>/    1プラグイン = 1フォルダ。index.ts（定義）・model.ts（TEA の Model/Msg/update）・effects.ts・view/*.tsx・*.test.ts
src/plugins/builtin.ts  組み込みプラグインの一覧（静的な import の配列。並び順がリボンの順）
src/core/plugin-host.ts ホストの実装（コア側。プラグインに API を渡し、登録された物を殻に並べる）
```

```ts
export interface PcvPlugin {
  id: string;                 // "pcv.view"、第三者は "vendor.name"
  name: string;               // 画面に出す名前（日本語）
  apiVersion: 1;
  activate(host: PluginHost): void | (() => void);   // 戻り値は後片付け
}

export interface PluginHost {
  ribbon: { add(item: RibbonItem): void };                 // アイコン＋名前、グループ、enabled の条件、onClick
  dialogs: { open(render: DialogRender): DialogHandle };   // 既存の Dialog の枠（中央・side）に中身を描く
  status: { add(item: StatusItem): void };                 // ステータスバーの項目（UX-1）
  shortcuts: { add(key: string, label: string, run: () => void): void };  // 入力欄では反応しない判定はホストが持つ
  layers: LayerApi;          // 一覧・選択の購読、新しいレイヤーを足す（ADR-0018: 元は書き換えない）
  tools: ToolApi;            // 長い処理（DataSource のツール、RF-2 の後）。進捗・中止のダイアログはホストが出す
  view: ViewApi;             // カメラ・投影・ピック・2D の重ね描き（ワールド→画面の変換を渡す）・表示の範囲
  units: UnitsApi;           // 表示単位（m / ft）と換算
  errors: { report(source: string, error: unknown): void };  // ADR-0011 のバナーとログ
  settings: SettingsApi;     // プラグインごとに名前空間を分けた保存（localStorage、try/catch はホストが持つ）
  program<Model, Msg>(init: Model, update: Update<Model, Msg>): Program<Model, Msg>;  // ADR-0022
}
```

### 決まり

- **組み込みの機能もすべて同じ API で書く。** 組み込みだけが使える裏口を作らない（第三者が同じことをできる証明になる）。
  API が足りなければ API を足す。足した API には `src/plugin-api/` にテストと説明を置く
- `src/plugins/**` が import してよいのは `src/plugin-api`・自分のフォルダ・`react`・`lucide-react`・`src/ui/kit`（ボタン・数値入力・単位つき入力欄など、見た目の部品だけ）。
  ESLint の `no-restricted-imports` で検査する（RF-1 の仕組みに足す）
- プラグイン同士は直接 import しない。必要なら API（`layers`・`view` など）を通して話す
- 1つのプラグインの失敗（`activate` の例外、効果の例外、描画の例外）でアプリを落とさない。ホストが受け止めて `errors.report` に流し、そのプラグインだけを止める（React の Error Boundary をプラグインの UI ごとに置く）
- `apiVersion` を上げるのは壊す変更のときだけ。ホストは自分の知らない `apiVersion` のプラグインを読み込まず、理由を表示する
- Rust（`pcv-core` の計算）はプラグインにしない。重い計算が要るプラグインは、ホストの `tools` が差し出す汎用の道（例: 範囲の全点を順に渡す `streamPoints`。メモリは点数に比例させない）を使う。
  専用の Rust が要る機能は組み込みとして Rust を足し、`tools` に1つ口を増やす

### 段階

| ID | 内容 | 前提 |
|---|---|---|
| PL-0 | `src/app/tea.ts`（ADR-0022）・`src/plugin-api/`・`src/core/plugin-host.ts`・`builtin.ts`。リボン・ダイアログ・ステータス・ショートカット・エラー境界。組み込みは空のまま、殻が今と同じに見える | RF-1 |
| PL-1 | 視点（TP-1）を最初のプラグイン `pcv.view` に移す。API が実用になるかの試金石 | PL-0 |
| PL-2 | TP-2（表示範囲）・TP-3（土量）をプラグインとして新しく作る | PL-1、RF-2 |
| PL-3〜8 | 既存の機能を1つずつ移す（計測 → 選択・断面 → 結合 → ラスタ → 間引き・フィルタ → DTM）。`Toolbar.tsx`・`AppShell.tsx`・`useCopcViewer.ts` から機能ごとの配線が消える | PL-1、RF-2 |
| PL-9a | 外部のプラグインの実行環境: サンドボックスの iframe、メッセージの API、権限の仲介（下の「外部のプラグインと権限」） | PL-3〜8 |
| PL-9b | 入れる・許可を求める・設定の「プラグイン」ページ（権限の編集・無効化・削除） | PL-9a |

## 外部のプラグインと権限（所有者の決定 2026-11-16）

所有者の決定: 「外部のプラグインも読み込めるようにする。権限が必要な処理は利用者に許可を求める。許可した権限は設定項目から後で編集できる」。

### 閉じ込める（許可を意味のあるものにするため）

ページの中でそのまま動く JavaScript には権限をかけられない（ホストの API を通らずに `fetch`・DOM・`localStorage` に触れる）。
そこで**外部のプラグインは組み込みと同じ場所では動かさない**。

- `sandbox="allow-scripts"`（`allow-same-origin` を付けない）の iframe の中で動かす。オリジンが不透明になるので、アプリの DOM・保存領域・Cookie・Tauri の API に届かない
- iframe の中身は `srcdoc` で作り、`<meta http-equiv="Content-Security-Policy">` で `connect-src` を**許可された接続先だけ**にする（既定は `'none'`）
- ホストとの話は `postMessage` だけ。ホスト側の仲介（`src/core/plugin-broker.ts`）が、メッセージごとに権限を確かめてから API を呼ぶ。API は非同期の RPC になる
- プラグインの画面（ダイアログの中身）は iframe の中で描き、ホストはその iframe を既存の Dialog の枠に入れる。リボン・ステータス・ショートカットは宣言（名前・アイコン名・キー）で登録し、ホストが描く
- 2D の重ね描きは「点・線・文字のリスト」を宣言で渡し、ホストが SVG で描く。3D の重ね描きは当面、外部には出さない
- 組み込みのプラグインは同じページで動く（信頼する）。ただし権限は同じ形で宣言し、宣言の漏れをテストで捕まえる

### 権限

プラグインは `manifest.json` に、使う権限と理由を宣言する。

| 権限 | できること | 許可を求める時 |
|---|---|---|
| `layers.read` | レイヤーの一覧・範囲・CRS・選択を読む | 入れる時 |
| `layers.create` | 新しいレイヤーを足す（ADR-0018。元は書き換えない） | 入れる時 |
| `points.read` | 選んだレイヤーの点を、範囲を指定して順に受け取る（メモリは点数に比例させない） | 入れる時 |
| `view.control` | カメラ・投影・表示の範囲を変える | 入れる時 |
| `view.overlay` | 画面に点・線・文字を重ねる | 入れる時 |
| `file.save` | ファイルを保存する（保存先は毎回利用者が選ぶ） | 使う時に毎回 |
| `file.open` | 利用者が選んだファイルを読む | 使う時に毎回 |
| `network:<オリジン>` | 宣言したオリジンにだけ接続する | 入れる時（オリジンごと） |
| `storage` | プラグイン専用の保存領域（容量の上限つき） | 入れる時 |

- 入れる時に、宣言された権限と理由を一覧で見せ、1つずつ許可／拒否を選ばせる。拒否された権限の呼び出しは `permission-denied` のエラーとしてプラグインに返す。アプリは止めない
- 宣言していない権限は使えない。権限を増やした版に更新する時は、増えた分だけ許可を求め直す
- **設定に「プラグイン」のページを足す**: 入れたプラグインの一覧、有効／無効、権限ごとの許可の切り替え、接続先の一覧、削除。変えたらすぐ効く（そのプラグインを読み込み直す）
- 許可の記録（プラグインの id・版・manifest のハッシュ・権限ごとの許可）はアプリの設定として保存する（Web は localStorage、デスクトップは設定ファイル。どちらも `datasource` 経由）。
  manifest が変わったら記録を無効にして求め直す
- 入れる元: Web は HTTPS の URL（CORS が要る）かファイル（zip、または .js と manifest）、デスクトップはファイルの選択。中身を保存してから動かす（毎回取りに行かない）

### 落ちないこと

- iframe の中の例外・無限ループで本体は止まらない。応答が一定時間ない RPC は失敗にし、繰り返せばそのプラグインを止めて理由を表示する
- `points.read` の受け渡しは、プラグインが受け取りを確認してから次を送る（ホストが抱える量に上限）

### 採らなかった案（外部のプラグイン）

- **同じページで `import()` して警告だけ出す**: 権限を宣言させても守らせられない。所有者の「許可を求める」に応えられない
- **Web Worker に閉じ込める**: DOM が無いので画面を描けない。Worker の `fetch` にはページの CSP しか効かず、プラグインごとの接続先の制限ができない

## 採らなかった案

- **組み込みはそのままで、第三者用の口だけ足す**: 口が実際に使えるかを誰も確かめないまま腐る。組み込みが同じ口を使うことが保証になる
- **Rust の計算もプラグインにする（wasm のプラグイン）**: 所有者の依頼は TS 側。wasm のプラグインは ABI・メモリの上限・デスクトップとの二重化が重く、今は割に合わない

## 改訂（PL-0、2026-11-21）: PL-0 で作った API の形

PL-0（`src/plugin-api/index.ts`・`src/core/plugin-host.ts`・`src/ui/plugins/`）で、上の「形」の `PluginHost` を次のように決めた。本文は書き換えない。

- **PL-0 の口は `ribbon`・`dialogs`・`status`・`shortcuts`・`errors`・`program` だけ。** `layers`・`tools`・`view`・`units`・`settings` は、使う機能を移すとき（PL-1 以降）に足す。使えない口を見せない
- 口の一覧: `ribbon`・`dialogs`・`status`・`shortcuts`・`errors`・`program`（後の改訂で口を足したら、その改訂の節に同じ「口の一覧:」の行を書く。`src/core/adr-shape.test.ts` が最後の「口の一覧:」の行と、ホストがプラグインに渡す口を突き合わせる）
- **`program(init, update, effectFailed)`**: ADR-0022 の改訂（PL-0）の3つ目の引数のうち、`effectFailed` だけをプラグインが渡す。
  効果の失敗は、ホストがプラグインの `effectFailed` で Msg にしてから `errors.report(プラグインの id, error)` に流し、失敗の Msg の処理中の失敗は報告だけにする
- **`shortcuts.add({ key, label, kind, run })`**: 上の `add(key, label, run)` に、入力欄での扱いの種類 `kind` を足した。
  `"harmless"` は `isTypingTarget`（文字を打つ欄でだけ止める）、`"irreversible"` は `isFormControl`（フォーム部品なら止める）で、判定はホストがする（プラグインは判定を書かない）。
  位置の引数が4つになるので、名前つきの1つのオブジェクトにした
- **アプリが使っているキーはプラグインに渡さない**: `APP_SHORTCUT_KEYS`（`src/core/plugin-host.ts`。F・1〜7 は視点、Delete はレイヤーの削除、Enter・Escape は計測・範囲選択とダイアログ、Tab はダイアログのフォーカスの巡回）を
  登録しようとしたら、同じキーの2度目の登録と同じく断って `errors.report` に流す（PL-0 監査 R1 F-5。同じキーで既存の処理とプラグインの両方が走るのを防ぐ）。
  `src/core/app-shortcut-keys.test.ts` が、視点のキーの一覧（`VIEW_SHORTCUTS`）と、ソースの中のキーの比較（`e.key === "…"` の形）が全部この一覧に入っていることを確かめる。
  PL-1 で視点が `pcv.view` に移ったら、F・1〜7 をこの一覧から外す（その時は視点のプラグインが登録する）
- **描く物の型は `ViewNode`、アイコンは `IconComponent`**: `src/plugin-api` は React を import しない（型も）ので、`ReactNode` の代わりに広い型
  （`ViewNode` は object・文字列・数・真偽・null・undefined、`IconComponent` は object）を置き、`src/ui/plugins` が `ReactNode`・lucide のアイコンとして描く。
  誤った物を渡されたら描画で投げ、Error Boundary が受け止める。アイコンを名前の文字列にしてホストが引く案は、全アイコンを読み込む表が要るので採らなかった（外部のプラグインの宣言の形は PL-9a で決める）
- **リボンの `enabled` の条件とグループは PL-1 で足す**: 「点群があるか」を知る `layers` の口がまだ無く、PL-0 では使い手がいないため
- **Error Boundary は ADR-0021 の「クラスは長く生きる資源を持つものだけ」の例外**: React の Error Boundary はクラスの部品でしか書けない（フックの API が無い、React の仕様）。
  `src/ui/plugins/PluginErrorBoundary.tsx` が持つ状態は `failed` 1つだけで、手順は持たない。リボンの項目・ステータスの項目・ダイアログごとに置き、ダイアログの中身が投げたらダイアログごと閉じる
- **エラーの行き先**: `errors.report(source, error)` は既存の `reportError("<source>: <本文>", "tool")` に流れる（ErrorDialog の見出しは「点群ツール」）。新しいバナーは作らない
- **この節の直し（CM-F14、2026-12-01）**: `program` の項の報告の順を、`src/core/plugin-host.ts` の `program`（プラグインの `effectFailed` を呼んでから `errors.report`）に合わせて直した（PL-0 の PR 監査 F-4）。前の文は「`errors.report` に流してから Msg にし」で、コードと逆だった

## 改訂（PL-1、2026-11-21）: 視点を `pcv.view` に移すために足した口

PL-1 で視点（TP-1）を組み込みプラグイン `pcv.view`（`src/plugins/view/`）に移したとき、上の「改訂（PL-0）」の形に次を足した。本文と PL-0 の改訂は書き換えない。

- **`DialogSpec.onClose`（閉じたことの通知、PL-0 の N-7）**: ホストが閉じたとき（Esc・枠の外のクリック・フッターの閉じるボタン、中身が投げてホストが閉じたとき）に、ちょうど1度呼ぶ。
  プラグインが自分で `handle.close()` したときと、プラグインを止めるとき（`deactivate`）は呼ばない（閉じたことをプラグインが知っている、またはプラグインがもう居ないため）。
  `onClose` が投げたら `errors.report(プラグインの id, error)` に流し、ダイアログは閉じたままにする。使い手は `pcv.view`（ダイアログが開いているかを Model に持ち、リボンを2度押しても2つ開かない）
- **リボンの `group`・`enabled`・`disabledTitle`・`testId` と、`ribbon.add` が返す `RibbonHandle { setEnabled }`**（PL-0 の改訂で PL-1 に先送りした物）: `group` は置く場所で、今は `"view"`（「開く」の区切りの後、計測の区切りの前）だけ（使い手のいない場所は足さない。PL-3 以降で足す）。
  `enabled: false` のボタンはグレーアウトし、ツールチップは `disabledTitle`。`setEnabled` で、登録し直さずに（同じボタンのまま）押せる／押せないを変える。押せないボタンの `onClick` はホストが呼ばない。
  `enabled` を「条件の関数」にしてホストが毎回呼ぶ案は、いつ呼び直すか（何が変わったら描き直すか）をホストが知りようがないので採らなかった。プラグインは自分の Model の変化で `setEnabled` を呼ぶ
- **`Shortcut.enabled` と、`shortcuts.add` が返す `ShortcutHandle { setEnabled }`**: 押せないショートカットは、走らせず、キーも取らない（`preventDefault` しない）。TP-1 の「点群が無いとき視点のキーは何もせず、キーも取らない」をそのまま移すため。断った登録（アプリのキー・他のプラグインのキー）には何もしない handle を返す
- **`DialogSpec.width`（`"normal"`・`"narrow"`）と `closeButtonLabel`**: ダイアログの枠の幅と、フッターの閉じるボタン。ホストが既存の `Dialog` の `widthClass`（`normal` は今の既定の `max-w-lg`、`narrow` は視点のダイアログが使っていた `max-w-xs`）と、
  既存のダイアログと同じ形のボタン（`DIALOG_TERTIARY_BUTTON_CLASS`）で描く。押したら、ホストが閉じたのと同じに `onClose` を呼ぶ。
  幅をクラス名の文字列で渡す案と、フッターを `ViewNode` で渡す案は、プラグインが `src/ui/dialogs` の見た目の定数を import できない（ADR-0023 の import の決まり）ので、同じ見た目を保つ道が無く採らなかった
- **`layers`（読む側だけ）: `{ hasPointCloud(): boolean; subscribe(listener) }`**: 点群のレイヤー（計測のレイヤー以外）が1つでもあるか。上の「形」の `LayerApi`（一覧・選択・新しいレイヤーを足す）のうち、`pcv.view` が使う読む側だけを置いた。一覧・選択・足す側は、使うプラグイン（PL-2 以降）を移すときに足す。
  今の値はビューの文脈（`src/app/view.ts` の `ViewContext.pointCloud`、`syncViewWithLayers` がレイヤーの一覧から作る）にある。レイヤーの一覧を移すときにレイヤーの文脈へ分ける
- **`view`: `{ get(): ViewState; subscribe(listener); fitAll(); showPreset(id); setProjection(mode) }`**（`ViewState` は `projection`・`preset`・`rendererHasLayers`）: 上の「形」の `ViewApi` のうち、視点（全体・決まった視点・投影）と、その読み取りだけ。ピック・2D の重ね描き・表示の範囲は、使うプラグイン（計測・TP-2）を移すときに足す。
  `preset` はレンダラの stats の `viewPreset`（`matchViewPreset` で今の向きから求めた値）、`rendererHasLayers` は stats の `layerCount > 0`（ステータスバーの視点の文を出す条件。TP-1 と同じ）。
  `ProjectionMode`・`ViewPresetId`・`VIEW_PRESET_IDS` は `src/plugin-api` に置いた（`src/plugin-api` は `src/renderer` を import しないため）。レンダラの型と同じであることは、ホストの配線の型検査（`ViewState` へ渡す向きと `showPreset` の向きの両方）と、`src/ui/plugins/view-plugin.test.tsx` の "the plugin API's viewpoints are the renderer's" で確かめる
- **投影の正本はビューの文脈**: 選んだ投影は、プラグインの Model ではなく、ビューアごとのビューの文脈（`ViewContext.state`）に置く。レンダラを作り直したとき（`attachViewRenderer`）に、選んでいた投影を新しいレンダラに渡すため（F11）。`pcv.view` の Model は `view.subscribe` でその値を写す。
  採らなかった案は2つある。
  (1) プラグインの Model だけに正本を置き、ホストは何も覚えない案: レンダラの付け外しはプラグインの外（`src/state/useRendererLifecycle.ts`）で起きるので、新しいレンダラに投影を渡すには、ホストがプラグインに「レンダラを付けた」ことを知らせる口が別に要る（今の口には無い）。
  (2) その口を足し、ホストが「レンダラを付けた」ことを知らせて、プラグインが投影を送り直す案: 付けてから送り直すまでの間、新しいレンダラの投影が既定（透視投影）に戻り、平行投影を選んでいたら、その間に透視投影で描かれうる（推定。フレームの順を測っていない。既定は `point-cloud-renderer.ts` の `projectionMode = DEFAULT_PROJECTION_MODE`、`projection.ts` で `"perspective"`）。今の形は `attachViewRenderer` の中で同期に渡すので、その間が無い
- **ビューの文脈はビューアごと（F11）**: `export const viewContext`（モジュールに1つ）を消し、`useCopcViewer` がビューアごとに `createViewContext()` を作って、レンダラの付け外しとホスト（`createPluginHost({ reportError, view })`）に渡す
- **購読の失敗**: `layers.subscribe`・`view.subscribe` に渡した関数が投げたら、ホストが `errors.report(プラグインの id, error)` に流し、ほかの購読者とレイヤー・ビューの更新は続ける
- **購読はプラグインと一緒に終わる**（PL-1 監査 R1 F-1）: ホストはプラグインの id ごとに `layers.subscribe`・`view.subscribe` の購読を覚え、そのプラグインを止めるとき（`deactivate`、`activate` が投げたとき）に、登録（リボン・ダイアログなど）を消すのと一緒に全部外す。cleanup を返さないプラグインや、購読した後に `activate` で投げたプラグインの購読が残らないようにするため。プラグインが返した購読の解除の関数は、ホストが先に外した後に呼んでも何もしない。止まったプラグインの `subscribe` は何も登録しない
- **視点のキー（F・1〜7）は `pcv.view` が持つ**: `pcv.view` が `shortcuts.add` で `kind: "harmless"` として登録し、点群が無い間は `setEnabled(false)` にする。`APP_SHORTCUT_KEYS` から F・1〜7 を外し、Delete・Enter・Escape・Tab だけにした。他のプラグインが同じキーを登録しようとすると、2度目の登録として断って報告する（`src/core/app-shortcut-keys.test.ts`）
- **ステータスバーのプラグインの場所**: プラグインの項目を、fps の後（視点の文があった場所）に描く。中身が何も描かないとき（点群が無いとき）は包む `span` を `empty:hidden` で消し、空の項目の間隔が残らないようにした
- 口の一覧: `ribbon`・`dialogs`・`status`・`shortcuts`・`errors`・`layers`・`view`・`program`

## 改訂（MP-1、2026-12-28）: 地図モードをプラグイン `pcv.map` にする

地図モード（[MP-1](./MP-1-map-mode.md)）を `src/plugins/map/` に置いた。はじめはコアに書いたが、所有者の決定（2026-12-28「出来ればPluginとして分離したい」）で移した。そのために口を2つ足した。

- **`corners`**: 画面の左下か右下に部品を置く。置き場所の余白と、スマホでレイヤー欄を開いているあいだ隠すことは、殻の `src/ui/plugins/PluginCornerItems.tsx` が受け持つ
- **`map`**: 地図モードに入る・出る・購読する。カメラを真上に向ける処理と、別の視点を選んだら地図を終える処理は、コアの `src/app/view.ts` に残した。`view.showPreset` からも地図を終える必要があり、プラグインの中だけでは決められないためである

- 口の一覧: `ribbon`・`dialogs`・`status`・`corners`・`shortcuts`・`errors`・`layers`・`view`・`map`・`program`

## 改訂（MP-1 の段階 2、2026-12-28）: 背景地図のために足した口

地理院地図の背景を `pcv.map` に足した。コアは地図の業者を知らず、プラグインが取ってきた画像を描くだけにする。

- **`map` の `viewports`・`tilesCovering`・`showTiles`・`hasImage`・`addImage`・`clearTiles`**: 見えている範囲を読み（地図モードでは1つ、3D では周りと手前の2つ）、その範囲に要るタイルの番号と四隅を受け取り、画像を渡す。四隅の計算は `pcv-core`、描画と枚数の上限は `src/renderer/map-tile-pass.ts` が受け持つ。取りに行く URL、通信の許可、取り直しはプラグインにある
- **`settings`**: プラグインごとの設定を文字列で読み書きする。鍵の前に `pcv-plugin:<プラグインの id>:` を付けるので、ほかのプラグインの値とは混ざらない。使い手は、通信の許可と表示の切り替えを覚える `pcv.map`
- **`backgrounds`**: レイヤー欄の「背景」に、表示の切り替えだけができるカードを置く。渡すのは名前、絵、スイッチの状態、短い説明で、カードはコア（`src/ui/plugins/PluginBackgrounds.tsx`）が描く。点群のレイヤーの一覧（`src/app/layer-operations.ts`）には入れない。入れると、削除・書き出し・ツールの入力・複数選択のすべてに「地図なら除く」という分岐が要るためである
- 外部のプラグインの「権限」の節にある通信の制限は、組み込みのプラグインには掛けていない。`pcv.map` は `fetch` を直接呼ぶ

- 口の一覧: `ribbon`・`dialogs`・`status`・`corners`・`backgrounds`・`shortcuts`・`errors`・`layers`・`view`・`map`・`settings`・`program`

## 改訂（2026-12-29）: 状態は Model だけに置き、動いている物は `index.ts` で作る

所有者の決定（2026-12-29）。

- 状態は Model だけに置く。画面の表示か `update` の判断に使う物は、必ず Model に入れる
- タイマーのように、副作用が動かしていて、後で止めたり続けたりするためだけに要る物は、`index.ts` で作って `effects.ts` に引数で渡す。`effects.ts` の関数の中に隠さない

きっかけは `pcv.map` である。視点を追うタイマーと読み込み中のタイルを `createMapEffects` の中の変数に持っていて、`index.ts` からは見えなかった。`RunningBackground` を `index.ts` で作って渡す形に直した。`pcv.view` の `effects.ts` はこうした物を持っていないので、変えていない。

採らなかった案は2つある。

- 副作用を `index.ts` に集める案: 何を登録するかと、どう実行するかが1つのファイルに混ざる
- タイマーと読み込み中のタイルを Model に入れる案: 読み込み中のタイルの一覧は `updateMap` を通らずに書き換わるので、Model を変えるのは `updateMap` だけという形が崩れる

## 改訂（2026-12-29）: `src/plugin-api` は React の型だけを import してよい

所有者の決定（2026-12-29）。描く物の型を、`ViewNode` から React の `ReactNode` に変えた。上の PL-0 の改訂にある「`src/plugin-api` は React を import しない（型も）」を、次のように改める。

- `src/plugin-api` は `import type { ReactNode } from "react"` のように、React の型だけを import してよい。関数や部品の import と JSX は、これまでどおり書かない
- `render` と `picture` は `ReactNode` を返す。`ViewNode` は消した
- `src/core` の決まりは変えない。React は型も import しない

`ViewNode` は、React の型を使えないために置いた代わりの型だった。`object` を含むので、React が描けない物を返しても型エラーにならなかった。プラグインは React を使ってよく、描くのも React だけなので、`src/plugin-api` で型を隠しても得る物がない。型も禁じた理由は PL-0 のタスクシートにもこの ADR にも書かれていなかった。

アイコンの型 `IconComponent`（`object`）は変えていない。

## 改訂（2026-12-29）: `layers`・`view`・`map` の `subscribe` を `onChange` に変える

所有者の決定（2026-12-29）。`host.map.subscribe(followMap)` では、何が起きたら `followMap` が呼ばれるのかを名前から読み取れなかった。`host.map.onChange(followMap)` なら「地図が変わったら呼ぶ」と読める。

- 変えたのは、プラグインに見せる `layers`・`view`・`map` の名前だけで、動きは同じである。戻り値もこれまでどおり登録を解除する関数である
- `program.subscribe` とストアの `subscribe` は変えない。React の `useSyncExternalStore` にそのまま渡す関数で、`subscribe` は React の文書でも使われている名前である

これより前の節にある `layers.subscribe`・`view.subscribe` は `onChange` に読み替える。外部のプラグインはまだ無いので、`apiVersion` は上げない。

## 改訂（2026-12-29）: ホストの状態を `HostContext` にまとめる

所有者の決定（2026-12-29）。`src/core/plugin-host.ts` の `createPluginHost` は、中に20個の関数を持つ260行ほどの関数だった。中の関数は、外側で宣言した状態を引数に書かずに使っていたので、何を読み書きするのかを引数から読み取れなかった。

- ホストの状態を `HostContext` の5つの項目（`deps`・`store`・`active`・`subscriptions`・`nextKey`）にまとめ、中の関数を `createPluginHost` の外に出した。どの関数も `ctx` を最初の引数で受け取る。`src/app/view.ts` の `ViewContext` と同じ形である
- `createPluginHost` は、`HostContext` を作って公開する関数を並べるだけにした。公開する関数とプラグインに見せる API の形は変えていない

状態を1つずつ引数で渡す案は採らなかった。引数が最大で5つ増え、呼び出しが読みにくくなる。

## 改訂（2026-12-29）: `activate` は後片付けの関数を必ず返す

所有者の決定（2026-12-29）。`activate` の戻り値を、`void | (() => void)` から `Cleanup`（`() => void` に付けた名前）に変えた。

- 前の型では、後片付けの関数を返し忘れても型エラーにならなかった。必ず返す決まりにしたので、返し忘れは型の検査で見つかる
- 片付ける物が無いプラグインは `() => {}` を返す

型の検査を通さずに読み込むプラグインには、この決まりが効かない。外部のプラグインを読み込めるようにするとき（PL-9a）は、`activate` が関数を返したことを実行時にも確かめる必要がある。

## 改訂（2026-12-29）: 機能を足すときに、要る所からプラグインに移す

所有者の決定（2026-12-29「これから、開発するときはPluginで作ることにして、アプリ側に機能が集中していてできない場合はそのPlugin化から始める」）。決まりの本文は `CLAUDE.md` の「機能はプラグインで作る」に置く。

- 上の「段階」の PL-3〜8 は、計測から DTM までの順番を決めていた。この順番はやめ、次に足す機能に要る所から移す。たとえば、計測を GeoPackage で書き出す GP-1 の前に計測を、DTM の面レイヤー G1-T19 の前に DTM を移す
- 移す PR と機能を足す PR を分ける。1つにまとめると、動きが変わったときに、移したためか機能を足したためかが分からなくなる
- コアに残す物は、上の「可能か」と「決まり」から変えない

全部を移してから機能を足す案は採らなかった。機能を足す予定がない所も先に移すことになり、使える機能が増えるのが遅くなる。

外部のプラグイン（PL-9a）を始める前には、残りの機能もすべて移す。

## 改訂（EX-1、2026-12-29）: 点群を書き出すために足した口

[EX-1](./EX-1-export-point-cloud.md) の「書き出す」ボタンを、プラグイン `pcv.export`（`src/plugins/export/`）にした。口の名前の一覧は変わらない。`layers` の中身と、リボンの置き場所を足した。

- **`layers.selected()`**: 選んでいるレイヤーの `id`・`name`・`kind`（`pointCloud`・`measurement`・`preview`）を返す。選んでいなければ `null`。`name` は、今の `pcv.export` は使っていない（EX-1 の設計で、読むものを ID・名前・種類と決めた）
- **`layers.exportSupported()`**: このアプリで点群を書き出せるかを返す。Android 版だけ `false` になる。レイヤーを選んでいなくても理由を出せるように、レイヤーの種類とは分けた
- **`layers.exportPointCloud(layerId)`**: 書き出しを頼む。保存先の選択、写す処理、進捗、中止、錠、エラーの表示は、コアの `src/app/export-point-cloud.ts` が受け持つ。ファイルの読み書きはコアに残すと決めているためである
- **`layers.onChange`**: 点群があるかどうかに加えて、選んでいるレイヤー（ID・名前・種類）が変わったときにも呼ぶ。`pcv.view` と `pcv.map` は、呼ばれるたびに `hasPointCloud()` を読み直して同じ値なら何も変えないので、動きは変わらない
- **`RibbonGroup` の `"file"`**: 「開く」のすぐ後に置く。書き出しは視点の操作ではなく、ファイルの操作であるためである
- ホストの依存に `layers`（`src/app/plugin-layers.ts` の `PluginLayers`）を足した

押せないときのツールチップは、登録するときに決める1つの文にした。Android 版かどうかで文を変え、ほかの版では、レイヤーがない・計測・変換中の下見の3つの理由を1つの文に並べる。状態ごとに文を差し替える案は、`RibbonHandle` に口を足すことになり、EX-1 の「足す口は読むものと頼むものだけ」を越えるので採らなかった。

## 改訂（EX-2、2026-12-31）: `layers.exportSupported()` を消した

Android 版でも点群を書き出せるようにしたので（[EX-2](./EX-2-export-on-android.md)）、`layers.exportSupported()` は使う所が無くなり、口から消した。押せないときのツールチップは、どの版でも同じ1つの文になった。

## 改訂（2027-01-01）: 移す機能を絞り、不具合は移してから直す

### 移す機能

プラグインにするのは、独自の状態か画面を持つ機能（計測、カット・断面、DTM、ラスタ化、これから作る表示範囲と土量計算）にする。ボタンとダイアログからコアの処理を呼ぶだけの機能（合成、間引き・フィルタ）は移さない。ラスタ化は、結果を見て調べる専用のウィンドウと状態を持つので対象に入れる。順番は計測とカット・断面の後にする（所有者の決定 2027-01-01）。

小さい機能では、プラグインにするとかえって追いにくくなるためである。`pcv.export` は、押されたらコアの関数を1つ呼ぶだけの機能だが、テストを除いて4ファイル・87行ある。同じ働きの `DtmButton.tsx` は1ファイル・31行である。

外部のプラグインを始める前に残りの機能をすべて移す、という条件（2026-12-29 の改訂）は外す。外部のプラグインは別のプログラムとして動き、組み込みの機能が使う `src/plugin-api` を呼ばない形になったためである（下の節）。

### 不具合を直すとき

所有者の決定（2027-01-01）。2026-12-29 の改訂では、機能を足す前にだけ移し、不具合は移すのを待たずに直すことにしていた。これを、移す対象の機能なら、不具合を直すときも先に移す形に改める。決まりの本文は `CLAUDE.md` の「機能はプラグインで作る」に置く。

- 先に移すと、直す場所が最初から最終的な置き場所になり、同じコードを2回触らずに済む
- 移す PR と直す PR は、これまでどおり分ける。移す PR では、不具合も含めて動きを変えない

次の2つは、移さずに直す。

- 公開済みの版で、利用者が困っている不具合。移す PR には画面が変わっていないことの確認も要り、その分だけ修正が届くのが遅れる
- 原因がコアにある不具合。移しても、直す場所は変わらない

カットと面積の多角形がタッチで消える不具合（TC-1）は、v0.2.0 で起きていて、原因もカメラの操作（`src/renderer/orbit-camera.ts`）にあるとみている。この例外に当たるので先に直し、カット・断面と計測はその後で移す。

### 外部のプラグイン

上の「外部のプラグインと権限」の節と、段階の PL-9a・PL-9b は、[ADR-0028](./ADR-0028-external-programs.md) の案で置き換える。隔離した iframe で JavaScript を動かす代わりに、利用者のプログラムを起動する。SLAM のような処理は、iframe の中では動かせないためである。

## 改訂（PL-3、2027-01-01）: DTM を `pcv.dtm` に移すために足した口

[PL-3](./PL-3-dtm-plugin.md) で、DTM のボタン、ダイアログ、値の検査を `src/plugins/dtm/` に移した。画面と動きは変えていない。そのために次を足した。

- **リボンの `group` の `"tool"`**: 「フィルタ」の後、「設定」の区切りの前に置く。DTM のボタンがあった場所である
- **`RibbonHandle.setTitle`**: DTM のボタンのツールチップは選んでいるレイヤーで3通りに変わる。押せないときの1つの文（`disabledTitle`）では足りない。実行中は、押せないがツールチップは押せるときの文である
- **`DialogSpec.footer`**: ダイアログの下に置く部品を `ReactNode` で返す。「作る」は入力が正しい間だけ押せるので、プラグインの部品が Model を購読して描く。`closeButtonLabel` と両方を指定したら、両方を描く。見た目の定数は `src/ui/kit` から import する
- **`layers.selectionIncludesPreview()`**: 複数選択を含めて、下見のレイヤーが選ばれているか。`layers.onChange` は、この値が変わったときにも呼ぶ
- **`units`**: `metersToDisplayLength(m)` は m の長さを表示の単位にする。`selectedLayerLabel()` は、選んでいるレイヤーの長さの欄に添える文（`m`・`ft`、座標の単位が分からないときはその説明）を返す
- **`tools`**: `isRunning()` と `onChange` は点群ツールを実行中かどうか。`start(request)` は点群ツールを始める。`request` の型 `ToolRequest` は、ツールの種類 `kind` で分かれる union で、今は DTM（`DtmToolRequest`: `kind: "dtm"`・`layerId`・`csf`・`cellSize`）だけである。長さは表示の単位で渡す。`cellSize` と `CsfValues` の長さの欄の型は `DisplayLength`（`number` の別名）で、単位が型の名前に出る。ブランド型にすれば、ただの数を渡したときに型の検査で落とせる。それでも採らないのは、入力欄を読む所と定数にキャストが要り、プラグインを書く人が覚えることが増えるためである。ファイルの単位への換算、出力の設定の読み出し、単位が分からないときの警告、DTM の計算はコアの `src/app/dtm.ts` の `requestDtm` が受け持つ。`dtmOutputDescription()` は設定の「DTM の出力」の説明の文を返す
- **`src/plugin-api` が出す関数**: `parsePositive`・`parseWholeAtLeast`・`roundedText`。数の入力欄の読み方を、コアのダイアログと同じにするためである
- **`src/ui/kit`**: `NumberField`・`OptionRow`・ダイアログのボタンの見た目を、`src/ui/dialogs` から出し直す。ファイルは動かしていない。設定の画面など、ほかの使い手を変えないためである

ツールの進捗は `usePointCloudTools` の `useState` から `createStore` のストアに移した。ホストが React の外から購読するためである。

`tools.dtmOutputDescription` は、G1-T19 で設定の「DTM の出力」が無くなるときに消す。それまでは、ダイアログの文を変えないために残す。

カット、断面、ラスタ化を移すときは、`ToolRequest` に種類を足し、`src/app/plugin-tools.ts` の `start` に分岐を足す。ツールを登録する表や汎用の仕組みは作らない。呼び出しから計算まで F12 で追えるようにするためである。

地表の判定のプリセットは、`src/plugins/dtm/presets.ts` に置く。口から値を配らない。同じ値は断面線がコアの `src/app/csf-params.ts` で使うので2か所にある。ずれは `src/rust-constants.test.ts` が見る（コアの値は、同じテストが Rust の `CsfParams` とも突き合わせる）。

選ばなかった案は次のとおり。

- **機能ごとの関数（`makeDtm` を置き、後で `cut`・`section`・`raster` を足す）**: ツールが増えるたびに口の名前が増える
- **ツールを名前で登録する表**: 型が分かれて追いにくくなる。呼ぶ側はプラグインだけで、登録の仕組みは要らない
- **プリセットを口で配る（`csfPresets()`）**: DTM だけが使う値で、口に DTM 専用の関数が残る
- **プリセットをコアに置いて `src/plugin-api` から再エクスポートする**: 同じ値が1か所で済むが、口が DTM の値を配る形は変わらない
- **`units`、`layers.selectionIncludesPreview()`、`RibbonHandle.setTitle`、`DialogSpec.footer` を DTM 専用の形にする**: どれも DTM に固有ではない。長さの欄、下見の間は押せないボタン、状態で変わるツールチップ、入力が正しい間だけ押せる実行のボタンは、カットや断面を移すときにも要る。この形のまま残す

- 口の一覧: `ribbon`・`dialogs`・`status`・`corners`・`backgrounds`・`shortcuts`・`errors`・`layers`・`view`・`map`・`units`・`tools`・`settings`・`program`

## 改訂（2027-01-02）: 視点を「見た目」のダイアログの節に移すために足した口

所有者の決定で、リボンの「視点」ボタンを無くし、視点の操作（全体・決まった視点・投影）をレイヤー欄の「見た目」ダイアログの中の節に置いた。視点は `pcv.view` プラグインのままである。コアのダイアログの中にプラグインが節を描く口が無かったので、次を足した。

- **`appearanceSections`**: `add({ render(): ReactNode })` で、「見た目」ダイアログの中に描く節を登録する。描くのは `src/ui/plugins/PluginAppearanceSections.tsx` で、ほかの置き場所と同じく `PluginErrorBoundary` で包む。プラグインが止まると（`activate` が投げた・`deactivate`・`deactivateAll`）登録は消える（`src/core/plugin-host.test.ts` の "plugin host: appearance sections"）
- `pcv.view` はリボンと自分のダイアログ（`host.dialogs.open`）をやめ、`appearanceSections` に節（`src/plugins/view/view/ViewpointSection.tsx`）を登録する。ショートカット（F・1〜7）とステータスバーの文はそのままである
- 「見た目」ボタンは、点群のレイヤーが1つでもあれば押せる（計測レイヤーを選んでいるときも含む）。点の形と大きさは、点群のレイヤーを選んでいるときだけ変えられる。視点はレイヤーの選択によらない操作なので、選んでいるレイヤーで開けなくすると、計測を選んだだけで視点へ届かなくなるためである
- 節のボタンと投影のラジオは、点群が無い間は押せない形（`disabled`）にした。以前はダイアログを開いたまま点群を消すと、押しても何も起きなかった
- リボンの `RibbonGroup` の `"view"` は、使うプラグインが無くなったので消した（`"file"` と `"tool"` だけ）

選ばなかった案は次のとおり。

- **視点の操作をコア（`AppearanceDialog`）に移す**: `pcv.view` に移したものを戻すことになる。ショートカットとステータスの文だけプラグインに残り、同じ機能が2か所に分かれる
- **「見た目」ボタンの有効条件を今のままにする**: 計測レイヤーを選ぶと視点に届かず、以前リボンで届いていた操作が後退する
- **汎用の「ダイアログの節」の口（どのダイアログか名前で指定する）**: 今要るのは「見た目」だけである。名前の表を作ると、存在しないダイアログ名を登録できてしまう

- 口の一覧: `ribbon`・`dialogs`・`status`・`appearanceSections`・`corners`・`backgrounds`・`shortcuts`・`errors`・`layers`・`view`・`map`・`units`・`tools`・`settings`・`program`
