# 設定と単位

## 何をするか

ツールバーの「設定」で開く設定の一覧と、各ページの値が、どの関数を通って renderer（または別の場所）に届くか、
そしてどれが localStorage に**保存される**かをまとめます。設定の値の多くは**保存されません**（再起動すると端末ごとの既定値に戻る）。

## 入口

`src/ui/toolbar/buttons/SettingsButton.tsx` の「設定」ボタン → `setSettingsOpen(dialogs, true)`（`src/app/shell-dialogs.ts`） → `src/ui/settings/SettingsModal.tsx` の `SettingsModal`。

## 流れ

1. `SettingsModal` — 一覧は「アイコン＋名前のボタン」だけ。ボタンを押すと一覧を閉じて、その項目専用のダイアログ（`settings/pages/*.tsx`）を開く。
   一覧と専用ダイアログは同時に開かない。どちらを開いているかは `settings-nav.ts` の `settingsNavReducer` が持ち、出す項目は `visibleSettingsPages` が決める
   （一時フォルダはデスクトップだけ）。設定を開くたびに一覧から始める（`useLayoutEffect` で `reset`）。
2. 各ページ（`settings/pages/*.tsx`）— 共通の枠 `SettingsPageDialog.tsx`（タイトルと「戻る」）に、入力を載せるだけ。描画の設定のページは `display`（`viewer.display`）だけを受け取り、`useStore(display.settings)` で値を読み、`setXxx(display, 値)` を呼ぶ。
3. `setXxx` は `src/app/display-settings.ts` の普通の関数（`setGridEnabled(display, enabled)` など）。
   どれも「`display.settings` のストアを変える」と「`display.getRenderer()?.setXxx(...)` で renderer に伝える」を対で行う。
4. renderer は次のフレームから新しい値を使う（[毎フレームの描画](./render-frame.md)）。

### 設定の一覧

| 項目 | ページ | 呼ぶ関数 | 届く先 | 保存 |
|---|---|---|---|---|
| テーマ | `ThemeDialog` | `theme.setPreference`（`useTheme.ts`） | `<html data-theme>` | localStorage `pcv-theme-preference` |
| アニメーション | `AnimationDialog` | `setAnimationEnabled`（`src/app/display-settings.ts`。下の描画の設定も同じファイル） | `renderer.setAnimationEnabled` と `<html data-motion>`（`applyMotionAttribute`） | localStorage `pcv-animation-enabled`（`motion-setting.ts`） |
| 背景・グリッド | `BackgroundDialog` | `setBackgroundMode`／`setGridEnabled` | `renderer.setBackgroundMode`／`setGridEnabled`（`sky.ts`・`ground-grid.ts`） | なし |
| 点予算（自動調整） | `PointBudgetDialog` | `setPointBudget`／`setAutoPointBudgetEnabled` | `renderer.setPointBudget`（呼ぶと自動調整が止まる）／`setAutoPointBudgetEnabled` | なし |
| 読み込み優先（中央優先度） | `LoadPriorityDialog` | `setCenterPriorityStrength`／`setMinCenterPriorityWeight` | `renderer.setCenterPriorityStrength`／`setMinCenterPriorityWeight` | なし |
| 陰影（EDL） | `EdlDialog` | `setEdlEnabled` | `renderer.setEdlEnabled`（強さ `0.05` は固定） | なし |
| 単位 | `UnitDialog` | `useDisplayUnit()` の `setDisplayUnit`（`useDisplayUnit.ts`） | 計測ラベル・レイヤー情報（購読している側が再描画） | localStorage `pcv-display-unit` |
| 解像度 | `RenderScaleDialog` | `setRenderScale` | `renderer.setRenderScale` → `applyCanvasSize`（描画バッファを作り直す） | なし |
| 更新の確認 | `UpdateDialog` | `update.setEnabled`（`useUpdateCheck.ts`） | 起動時の更新チェック（開発中は走らない） | localStorage `pcv-update-check-enabled` |
| 一時ファイル（デスクトップのみ） | `TempDirDialog` | `viewer.tempDirSetting.pickAndSetTempDir`／`clearTempDir`（`useTempDir.ts`。フォルダ選択は `pickTempDirectory`、`src/datasource/tauri/tauri.ts`） | `openFiles`（`ctx.tempDir`）／`src/app/point-cloud-tools.ts`（`ctx.tempDir`）が Rust に `tempDir` として渡す | localStorage `pcv-conversion-temp-dir` |
| 保存領域（Web のみ） | `StorageDialog` | `viewer.opfs.refreshOpfsStorageInfo`（`useOpfsStorage.ts`）、消すのは `removeStorageUnlessConverting`（`src/app/storage-cleanup.ts`。変換のロックを取れたときだけ消す） | OPFS の変換キャッシュ・作業フォルダ | OPFS 自体 |
| 保存領域（デスクトップ・Android） | `ConvertedFilesDialog` | `refreshConvertedFiles`・`removeConvertedFilesAndRefresh`（`src/app/converted-files.ts`） | Rust の `list_converted_files`・`remove_converted_files`（`src-tauri/src/converted_files.rs`）。開いているレイヤーのファイルと、変換やツールの実行中は消さない | アプリのキャッシュの `converted` フォルダ |

点の形・大きさ・着色は設定画面ではなく**レイヤーごと**（[レイヤー操作](./layers.md)）。全体の点の形を変える設定は無い（形を省いて足したレイヤーの初期値は、端末プロファイルの既定値）。

### 端末ごとの既定値

`createDisplayContext` に渡す初期値（`src/state/useDisplayContext.ts`）と renderer のコンストラクタの初期値は、どちらも `defaultRenderSettings(readDeviceProfileInput())`（`src/renderer/device-profile.ts`）から来る。
モバイル判定（`navigator.deviceMemory` とタッチ主体か）で、点予算の初期値と上限・レンダースケール・点の形・EDL・ガラス表現を一箇所で決める。
同じ純粋関数を同じ入力で呼ぶので、握手なしで一致する。だから、**保存しない設定は再起動で端末の既定値に戻る**。

### 単位

- 表示単位（`DisplayUnit` = `"meter" | "foot"`）は `src/state/units.ts` の型。保存と購読は `src/state/useDisplayUnit.ts`
  （モジュール単位の小さなストアを `useSyncExternalStore` で読む。props を木の奥まで渡さずに済ませるため）。
  読み書きは `try/catch` で囲み、localStorage が使えなくても動く（その場の選択は有効、再読込で既定の m に戻る）。
- 換算は `lengthUnitsFor(crs, display)` → `formatLength` などの純粋関数（[計測](./measure.md)の「単位の換算」）。
- 一時フォルダの保存先・OPFS の使用量など、**単位ではない保存**は `useTempDir`／`useOpfsStorage`。

## 状態の持ち場所

| もの | 持ち主 |
|---|---|
| 点予算・背景・グリッド・EDL・アニメーション・レンダースケール・中央優先度 | `viewer.display.settings`（ストア。`src/app/display-settings.ts`） |
| `stats`（500ms ごとの統計） | `viewer.display.stats`（同上） |
| テーマ | `useTheme`（`AppShell` が呼ぶ。`SettingsModal` へ props） |
| 更新確認 | `useUpdateCheck`（同上） |
| 表示単位 | `useDisplayUnit`（hook ではなくモジュールのストア） |
| 一時フォルダ | `useTempDir` |
| OPFS の保存領域 | `useOpfsStorage` |
| 変換結果の一覧（デスクトップ・Android） | `viewer.convertedFiles`（`useConvertedFiles`） |
| 設定の一覧／専用ページのどちらを開いているか | `SettingsModal` 内の `useReducer`（`settings-nav.ts`） |

## 関連と落とし穴

- [ADR-0009](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0009-adaptive-render-settings.md)（手動設定を常に自動より優先）、
  [ADR-0017](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0017-ui-shell-ribbon.md)（設定を「アイコンの一覧＋1項目1ダイアログ」にした）、
  [R2-ui-components.md](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/R2-ui-components.md)。
- 新しい設定を足す手順: ① `src/app/display-settings.ts` の `DisplaySettings` に項目を、`createDisplayContext` に初期値を足し、ストアを変えて renderer を呼ぶ関数を書く ② `DisplayRenderer` に renderer のメソッド名を足す
  ③ `settings/pages/` に 1 ファイル、`SettingsModal.tsx` の `PAGE_BUTTONS` と `settings-nav.ts` の `SettingsPageId`・`visibleSettingsPages` に追加。保存したいなら localStorage を `try/catch` で。
- 点予算は、手で変えると自動調整が止まる。UI が 500ms 遅れて気づくと「勝手に切り替わった」ように見えるため、`setPointBudget` は UI 側でも自動調整のフラグを先に下ろす。
  自動調整が変えた値は `stats` 経由で UI に写る（`receiveStats`）。
- レンダースケールの基準は端末で違う。タッチの端末では画面の画素（`devicePixelRatio`、上限 2）で、デスクトップでは CSS の大きさ。モバイルの既定は、止まっている間が 1.0、視点を動かしている間が 0.5。利用者がダイアログで選んだ値は、止まっている間にも動かしている間にも使う（[ADR-0009](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0009-adaptive-render-settings.md) の改訂）。
- localStorage は読み書きとも `try/catch`。プライベートウィンドウやサイトデータのブロックで例外になる。
- 中央優先度が変えるのは読み込む順だけで、描く点の密度は変えない。下限を 0 にすると、画面の端のノードが最後に回る。
