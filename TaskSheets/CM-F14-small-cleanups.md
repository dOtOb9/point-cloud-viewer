# CM-F14: 視点のボタンが開いた後に押せることの E2E と、小さな後始末（F14・F12・F6・F5）

- 元: `PLAN-2026-11.md` の「CM で見つかった後のタスク」の F14・F12・F6・F5
- 方針: 関心事ごとにコミットを分ける（F14・F12・F6・F5 で、それぞれ1つ以上）。コードにコメントを書かない。push しない
- 並行: RF-2 と同時に走る。RF-2 が触るファイルは触らない（`src/datasource/`・`src/app/point-cloud-tools.ts`・`raster-window.ts`・`section-export.ts`・`section-view.ts`・`src/state/`・`eslint.config.js`・`src/layer-rules.test.ts`・ADR-0001・ADR-0012・ADR-0025・`TaskSheets/ARCHITECTURE.md`）

## いまの形（メインが読んで確かめたこと、2026-12-01 の main `bdd0883`）

- **F14**: 点群を開いた後に「視点」のボタン（`data-testid="view-button"`）が押せるようになるのは、`src/state/useCopcViewer.ts` の effect（`syncViewWithLayers`）がレイヤーの一覧を視点の文脈に写すからである。この継ぎ目を通る自動テストが無い（PL-1 の PR 監査 F-1）。
  E2E は `e2e/web-conversion.spec.ts`・`web-multi-conversion.spec.ts`・`web-point-file-conversion.spec.ts` の3つで、どれも視点に触らない
- **F12**: PL-0 の nit が3つある
  - `src/app/tea.test.ts` の `it(` の字下げが崩れている所がある（168 行の "reports, instead of feeding back to update, …" ほか）
  - ADR-0023 の改訂（PL-0）の 133 行「効果の失敗はホストが `errors.report(…)` に流してから Msg にし」の順が、`src/core/plugin-host.ts` の `program` の順（プラグインの `effectFailed` を呼んでから報告する）と逆
  - `TaskSheets/PL-0-tea-and-plugin-host.md` の R1 の「確かめていないこと」に、古くなった1行がある（PL-0 の PR 監査 F-2。どの行かは PL-0 のシートの監査の記録と照らして決める）
- **F6**: `crates/pcv-core/src/copc.rs` 244 行の `LAS_FORMATS_WITH_RGB: [u8; 2] = [7, 8]` は、COPC のポイント形式（6〜8）の中だけの話で、LAS 全体では 2・3・5 も RGB を持つ。名前が中身より広い
- **F5**: 古い文書が残っている
  - `TaskSheets/ADR-0017-ui-shell-ribbon.md` の 467〜468 行: 「設定画面にはコメントが残るだけ。コメントの参照先だけ…」。コードのコメントは CM で全部消した
  - `docs/book/src/conventions.md` の 69〜71 行: 「`invariants` ジョブの『規約3・5』ステップ…文字列検索なので、コメントに…と書いただけでも落ちます」。今の検査は ESLint（RF-1）
  - `node scripts/removed-comment-reasons.mjs --docs` が出す残り（vendor と一般論を除く）

## 範囲

触ってよい:
- `e2e/`（新しいテストか、既存のテストへの1段の追加）
- `src/app/tea.test.ts`
- `TaskSheets/ADR-0023-plugins.md`（末尾の改訂の文の直しだけ。本文は変えない）
- `TaskSheets/PL-0-tea-and-plugin-host.md`（記録の古い1行に、訂正を足すだけ）
- `crates/pcv-core/src/copc.rs`。名前を変えるなら、使い手と `src/wasm/`（`npm run build:wasm` で作り直す）も
- `TaskSheets/ADR-0017-ui-shell-ribbon.md`（末尾に改訂の節を足す形で）
- `docs/book/src/` の該当の行
- このシートの記録

## 受け入れ基準

- **AC-1（F14）** E2E で、次の流れを確かめる
  - 点群を開く前は `view-button` が押せない
  - 開いた後は押せるようになる
  - 押すと視点のダイアログ（`view-presets`）が出る
  - その中の1つ（例: `view-preset-top`）を押すと、ステータスバーの `view-status` の文が変わる

  `src/state/useCopcViewer.ts` の `syncViewWithLayers` の effect を一時的に消すと、このテストが落ちることを確かめて記録に書く。
  手元で `PCV_E2E_PORT=<空き> npx playwright test <そのファイル>` が通る。ヘッドレスで WebGPU が出ずに `view-status` が出ない場合は、そこを確かめる段だけを外し、理由を記録に書く
- **AC-2（F12）** 次の3つを直す
  - `tea.test.ts` の字下げをそろえる（`npx prettier --check` か lint で崩れが無いことを示す）
  - ADR-0023 の改訂（PL-0）の文を、コードの順（プラグインの `effectFailed` を呼んでから `errors.report`）に合わせる。直したことを、同じ節の末尾に一言書く
  - PL-0 のシートの古い1行に、訂正を足す
- **AC-3（F6）** `LAS_FORMATS_WITH_RGB` を、中身どおりの名前（例 `COPC_FORMATS_WITH_RGB`）にする。
  - 使い手は `grep -rn` で数え、数を記録に書く
  - wasm に入るクレートなので、`npm run build:wasm` で作り直し、`npm run check:wasm-paths` と `npm run check:wasm-glue` が通ることを示す（中身が名前だけの違いなら、wasm が変わらないこともある。そのときはそう書く）
  - `cargo test -p pcv-core` が通る
- **AC-4（F5）** 古い2か所を今の事実に直す
  - ADR-0017 は末尾に改訂の節を足す
  - `docs/book` は本文を直す

  `node scripts/removed-comment-reasons.mjs --docs` の出力を記録に貼る。残った行ごとに「直した／直さない（理由: vendor・一般論・過去の記録）」を書く
- **AC-5** `npm run check:all` が全部 OK。`node scripts/check-task-sheet.mjs <base>` の出力を作業報告に貼る

## 確かめ方

- E2E のファイル名と出力、上の各コマンドの出力
- 所有者の確認は不要（画面は変えない）

## 記録

（作業役が足す）

### 実装の記録 R1（作業役、2026-12-01）

#### F14（AC-1）: 視点のボタンの E2E

- 足したテスト: `e2e/web-view-button.spec.ts` の「視点のボタンは点群を開くまで押せず、開いた後に押すと視点のダイアログが出て、上を選ぶとステータスの視点が変わる」。
  合成の LAS（`scripts/make-test-las.ts`、2,000 点）を `open-button` から開き、次を順に確かめる:
  開く前は `view-button` が disabled → `conversion-breakdown` が出た後、「変換が完了しました」のダイアログを「閉じる」で閉じる → `view-button` が enabled →
  `view-status` が出る（その文を覚える）→ `view-button` を押すと `view-presets` が出る → `view-preset-top` を押すと `aria-pressed="true"` になり、`view-status` の文が前と変わって「上」を含む
- 既存の E2E に1段足さず、新しいファイルにした理由: 既存の3つは変換の結果（内訳・点数・panic が無いこと）を見るテストで、視点の確かめを足すと失敗したときにどちらの継ぎ目か分かりにくくなるため
- 変換の後に出る「変換が完了しました」のダイアログ（`src/ui/dialogs/Dialog.tsx` の `role="dialog"`・`aria-labelledby`）が、閉じるまで後ろのボタンの押下を受け止める（最初の版はここで `locator.click` が 60 秒待って落ちた）。
  このダイアログと「閉じる」には `data-testid` が無いので、役割と名前（`getByRole("dialog", { name: "変換が完了しました" })`）で探した。範囲が `e2e/` だけなので UI に ID は足していない
- `syncViewWithLayers` の effect を消すと落ちること: `src/state/useCopcViewer.ts` の `useEffect(() => syncViewWithLayers(viewContext, layers.layers), …)` の行と import の名前を一時的に消して走らせると、
  `Error: expect(locator).toBeEnabled() failed / Expected: enabled / Received: disabled`（spec の 30 行、`await expect(viewButton).toBeEnabled({ timeout: 15_000 })`）で `1 failed`。`git checkout -- src/state/useCopcViewer.ts` で戻し、`git status` で差分が無いことを見た
- 手元の実行（ポート 4471 が空いていることを `Get-NetTCPConnection` で見てから）:
  - `PCV_E2E_PORT=4471 npx playwright test e2e/web-view-button.spec.ts` → `1 passed (8.4s)`
  - `PCV_E2E_PORT=4471 npx playwright test`（全部）→ `7 passed (36.3s)`
  - preview サーバーは Playwright の `webServer` が立てて止めた。終わった後、4471 には TimeWait の接続だけが残り、待ち受けているプロセスは無かった
- このヘッドレスの Chromium（Windows、`--enable-unsafe-webgpu`）では WebGPU が出て `view-status` が描かれたので、`view-status` を確かめる段は外していない。CI（ubuntu、SwiftShader）で `view-status` が出るかは未確認（push の後の e2e ジョブで分かる）

#### F12（AC-2）: PL-0 の nit 3つ

- `src/app/tea.test.ts`: describe の外の字下げだった `it("reports, instead of feeding back to update, …")`（168 行）を直し、`it("reports both errors when effectFailed itself throws, …")` の前に空行を足した。
  このリポジトリに prettier の設定と依存は無いので、`npx prettier@3.10.1 --print-width 160` で整形した（ファイルの最長の行は 158 字）。
  直す前のファイルに `--check` をかけると、168 行の字下げが差分に出た。整形の後は `npx prettier@3.10.1 --print-width 160 --check src/app/tea.test.ts` → `All matched files use Prettier code style!`。
  整形で、`Msg` の型の和と `createProgram` の呼び出し1つの折り返しも変わった（中身は同じ。vitest は通る）
- `TaskSheets/ADR-0023-plugins.md` の改訂（PL-0）の `program` の項を、`src/core/plugin-host.ts` の `program`（216〜223 行: `const msg = effectFailed(error); report(pluginId, error); return msg;`）の順に合わせて直し、同じ節の末尾に「この節の直し（CM-F14）」の1行を足した。本文（改訂より前）は変えていない
  - 同じ語（`effectFailed`・`errors.report`）で `TaskSheets/ADR-*.md`・`ARCHITECTURE.md`・`docs/book/src/*.md` を grep した。`TaskSheets/ADR-0022-tea-architecture.md` の 78 行（改訂の節）にも「`effectFailed` で Msg にする前にも `errors.report` に流す」と逆の順の文がある。ADR-0022 はこのタスクの範囲に無いので直していない（作業報告でメインに伝える）。`ARCHITECTURE.md` の 161〜163 行は順を書いていない
- `TaskSheets/PL-0-tea-and-plugin-host.md`: R1 の「確かめていないこと」の2行目（「既存のキー … とプラグインのショートカットが同じキーを取り合ったときの扱い（ホストはプラグイン同士の重なりしか見ない）」）を、古い1行と判断した。
  理由: 同じシートの R2 の F-5 で、ホストは `APP_SHORTCUT_KEYS` のキーの登録を断って報告するようになった（今の `src/core/plugin-host.ts` 62・154 行、`src/core/app-shortcut-keys.test.ts`）。PL-0 の監査の記録の PR R1 の F-2〜F-4 のうち、残りの2つ（字下げ・ADR の順）は別の物なので、F-2 がこの行に当たる。
  行は消さず、その下に「訂正（CM-F14）」を足した

#### F6（AC-3）: `LAS_FORMATS_WITH_RGB` → `COPC_FORMATS_WITH_RGB`

- 使い手の数: `grep -rn "LAS_FORMATS_WITH_RGB" crates src src-tauri vendor scripts` → 2 行（`crates/pcv-core/src/copc.rs` の定義 244 行と、使う所 262 行の1か所）。ほかに当たったのは文書だけ（`TaskSheets/CM-4-remove-comments-pcv-core-wasm.md` の 134・265 行は過去の記録なので変えない、PLAN とこのシート）
- `cargo test -p pcv-core`（`CARGO_TARGET_DIR=C:/workspace/pcv-cargo-target`）→ `test result: ok. 195 passed; 0 failed; 1 ignored`
- wasm: 名前を変えた後に `npm run build:wasm` で作り直し、`npm run check:wasm-paths` → `OK …\pcv_wasm_bg.wasm: no absolute path of the build machine`、`npm run check:wasm-glue` → 終了コード 0（glue の3ファイルは変わらない）。
  `.wasm` 自体はコミット済みの物と違った（sha256 `6f07b28f…` に対し、コミット済みは `b570a9d4…`、2,080,772 → 2,080,879 バイト）。
  名前のせいかを見るため、名前を元に戻して作り直すと sha256 は同じ `6f07b28f…` だった。だから名前を変えても wasm は変わらず、違いはこの PC のビルドの環境（推定: ツールチェーンか依存の版。rustc 1.99.0）から来ている。
  名前だけの違いなので、作り直した wasm はコミットせず `git checkout -- src/wasm` で戻した（戻した後も `check:wasm-paths` は OK、`check:wasm-glue` は 0）

#### F5（AC-4）: 古い文書

- `TaskSheets/ADR-0017-ui-shell-ribbon.md`: 末尾に「改訂（CM-F14、2026-12-01）」を足した（467〜468 行の本文は変えない）。確かめた事実: `grep -c "//\|/\*" src/ui/settings/SettingsModal.tsx` → 0、`git show 5853bb9 -- src/ui/settings/SettingsModal.tsx`（CM-3）でコメントが消えたこと、
  `git log --diff-filter=DR -- src/ui/dialogs/ViewDialogs.tsx` → `dff54e3`（着色・見た目の2ダイアログに分けた）、`b67ca77`（`src/ui/shell` から `src/ui/dialogs` へ移した）、`ls src/ui/dialogs/ColorModeDialog.tsx src/ui/dialogs/AppearanceDialog.tsx`
- `docs/book/src/conventions.md`: 69〜71 行（規約3）だけでなく、同じ章の同じ古い事実（規約2・3・5 を `invariants` ジョブの文字列検索で見る）を書いた所を全部直した: 冒頭の段落（9 行）、規約2 の「CI での検査」（`grep -rl "@tauri-apps/api"` の yaml と「`@tauri-apps/api` だけが対象」）、規約3、規約5 の「CI での検査」、「まず読むファイル」。
  確かめた事実: `.github/workflows/ci.yml` の `invariants` ジョブは「規約1: pcv-core が wasm32 でビルドできる」の1ステップだけ、`frontend` ジョブが `npm run lint`・`npm run check:circular` を走らせる。
  `eslint.config.js` の `TAURI`（`^@tauri-apps/`、`src/datasource/tauri.ts` 以外の `src/**`）・`REACT`・`JSX_SYNTAX`（`src/renderer`・`src/app`）・`RENDERER_CLASS`（`src/ui`）・`STATE_HOOKS`（`src/app`）と、`layerRules` が import 文・`ImportExpression`・`TSImportType`・`require` を見ること。
  `src/layer-rules.test.ts` の "does not fail on a comment that names the package"・"rejects a state hook in src/app, even as a type import"・"rejects JSX in src/app and src/renderer"。
  `grep -rln "@tauri-apps/" src`（テスト以外）→ `src/datasource/tauri.ts` だけ（前の文の `update-check.ts` は今は import していない）。`ls src/renderer/*.tsx` → 0 件（`.tsx` のファイル自体は ESLint では落ちず、落ちるのは JSX）
- `node scripts/removed-comment-reasons.mjs --docs`: 直す前は 19 行（`18 document lines …` を含む）。直した後の出力:

```
AGENTS.md:99: - **コメントを消したら（CM タスク）、終わる前に `node scripts/removed-comments-near-literals.mjs <ループ開始前のコミット> <範囲のパス…>` を実行する。**
TaskSheets/ADR-0007-pcv-protocol-concurrency.md:99: コードの詳しいコメントは`src-tauri/src/copc_state.rs`冒頭のモジュールドキュメントと
TaskSheets/ADR-0008-formats-and-crs.md:188: いずれもテストコード（`crates/pcv-core/src/crs/mod.rs`）のコメントに、出典URL・
TaskSheets/ADR-0008-formats-and-crs.md:203: 合わせて実装した（詳細・コードコメントは`crates/pcv-core/src/crs/transverse_mercator.rs`）。
TaskSheets/ADR-0008-formats-and-crs.md:249: 「それらしい値」ではなく、対応表として明示的にコードコメントへ記録した
TaskSheets/ADR-0008-formats-and-crs.md:301: （実装の詳細はM4-9タスクシートと各モジュールのコメント参照）。
TaskSheets/ADR-0008-formats-and-crs.md:337: 採用した経路（`convert.rs`のモジュールコメントも参照）:
TaskSheets/ADR-0010-lod-priority-and-point-budget.md:136: `point-budget.ts`と`point-cloud-renderer.ts`のコメントに明記した。
TaskSheets/ADR-0010-lod-priority-and-point-budget.md:306: `point-budget.test.ts`のコメントに、テスト内の数値が何を計算した結果かを
TaskSheets/ADR-0010-lod-priority-and-point-budget.md:531: `point-budget.test.ts`の該当テストのコメントに、何を確認しているかを
TaskSheets/ADR-0010-lod-priority-and-point-budget.md:877: - 「`point-budget.ts`と`point-cloud-renderer.ts`のコメントに明記した」（数値について正直に書く）・「4msという値も実測ではなく設計判断であることをコメントに明記した」（追記3）: 値とその理由（どれも実測していない未検証の初期値・設計判断であること）は、CM-1 のシートの「移した理由の記録」の表の `point-budget.ts:DEFAULT_P
TaskSheets/ADR-0010-lod-priority-and-point-budget.md:878: - 「テスト内のコメントに、旧実装(`nextPointBudget`)では同じ入力で回復しないことを明記した」: 旧実装はこの ADR の本文（「なぜ作り直したか」）のとおり。テストは名前（`point-budget.test.ts` の「【最重要】vsyncに量子化されたフレーム間隔の列を与えたとき、コマ落ち区間の後に予算が元の水準へ向かって回復する」）で残っている
TaskSheets/ADR-0012-web-worker-sync-io.md:120: - どちらも`unsafe impl Send`を書いている。理由はコード中のコメント参照:
TaskSheets/ADR-0017-ui-shell-ribbon.md:467: - 設定画面(`SettingsModal.tsx`)とは項目の重複なし(これらは以前の移動で設定画面から外してあり、設定画面にはコメントが残るだけ。
TaskSheets/ADR-0017-ui-shell-ribbon.md:468: コメントの参照先だけ`ViewDialogs.tsx`に直した)。
TaskSheets/ADR-0017-ui-shell-ribbon.md:623: 上の「追記(2026-10-14): 「表示」グループをボタンだけにし、操作をダイアログへ移す」の「決めたこと」の、「設定画面にはコメントが残るだけ。コメントの参照先だけ`ViewDialogs.tsx`に直した」は、今のコードに合わない。本文は書き換えない。
TaskSheets/ADR-0020-web-conversion-is-core.md:8: "to make a Tauri app work on the Web". The coordinator measured it (line counts of non-test `.ts` / `.rs` files, comments
docs/book/src/flows/conversion.md:149: - Web では `std::time::Instant::now` が panic するため、`copc-writer` は `web_time::Instant` を使います。`None` のときでも無条件に呼んでいたため、Web の変換がファイルサイズに関係なく失敗していた事故があります(`writer.rs` の `PostProcessStageTimings` のコメント)。
18 document lines send the reader to a comment in the code
```

  行ごとの扱い（18 行）:

  | 行 | 扱い | 理由 |
  |---|---|---|
  | `AGENTS.md:99` | 直さない | 一般論（コメントを消す作業の決まり。コードのコメントを指していない） |
  | `ADR-0007:99` | 直さない | 過去の記録（ADR の本文。`src-tauri/src/copc_state.rs` のコメントは今は 0 行）。範囲外 |
  | `ADR-0008:188・203・249・301・337` | 直さない | 過去の記録（ADR の本文。`crs/mod.rs`・`transverse_mercator.rs` のコメントは今は 0 行）。範囲外 |
  | `ADR-0010:136・306・531` | 直さない | 過去の記録。同じ ADR の 877・878 行（CM の改訂）が、移した先を既に書いている |
  | `ADR-0010:877・878` | 直さない | 過去の記録（CM で足した改訂そのもの。移した先を書いている） |
  | `ADR-0012:120` | 直さない | 指す先の `// SAFETY:` は CLAUDE.md の例外として残っている（`crates/pcv-wasm/src/file_reader.rs:18`・`http_reader.rs:19`・`opfs.rs:158`）。ADR-0012 は RF-2 が触るファイル |
  | `ADR-0017:467・468` | 直した（改訂の節で） | 本文は変えない決まりなので行は残り、623 行の改訂の節が訂正する |
  | `ADR-0017:623` | 直さない | このタスクで足した改訂そのもの（古い文を引用しているので当たる） |
  | `ADR-0020:8` | 直さない | 一般論（行数を数えるときにコメントを除いた、という測り方の説明） |
  | `docs/book/src/flows/conversion.md:149` | 直さない | vendor（`vendor/copc-writer/src/writer.rs` のコメントは vendor なので残っていて、23〜32 行・176〜193 行に指す中身がある） |
  | （直す前にあった）`docs/book/src/conventions.md:71` | 直した | 出力から消えた |

#### AC-5

- `npm run check:all`（作業報告に末尾を貼る）: 全部 OK。vitest は `Test Files 114 passed (114)`・`Tests 1437 passed (1437)`
- `node scripts/check-task-sheet.mjs fd1661c` の出力も作業報告に貼る

#### 触ったファイル

`e2e/web-view-button.spec.ts`（新規）、`src/app/tea.test.ts`、`TaskSheets/ADR-0023-plugins.md`、`TaskSheets/PL-0-tea-and-plugin-host.md`、`crates/pcv-core/src/copc.rs`、`TaskSheets/ADR-0017-ui-shell-ribbon.md`、`docs/book/src/conventions.md`、このシート。
RF-2 のファイルには触っていない（`src/state/useCopcViewer.ts` は AC-1 の確かめで一時的に変え、戻した）

#### 確かめていないこと

- CI（ubuntu・SwiftShader）の e2e ジョブで、新しい E2E が通るか（特に `view-status` が描かれるか）。push の後に見る
- `CLAUDE.md` の「E2E テストが使う ID は残すこと」の表に、新しい E2E が使う `view-button`・`view-presets`・`view-preset-top`・`view-status` が無い。`CLAUDE.md` はこのタスクの範囲外なので足していない（メインに伝える）
- `TaskSheets/ADR-0022-tea-architecture.md` の 78 行の順の文（上の F12）
- 画面は変えていないので撮っていない

#### 所有者の確認手順

- `PCV_E2E_PORT=<空き> npx playwright test e2e/web-view-button.spec.ts` が通ること
- 設計書の「規約1〜5」の章（`docs/book/src/conventions.md`）を読み、CI の検査の説明が `.github/workflows/ci.yml`・`eslint.config.js` と合っていること

### 実装の記録 R1 の追記（メインの決定、2026-12-01。監査の前）

上の「確かめていないこと」の2点（ADR-0022 の順の文、CLAUDE.md の ID の表）も、このタスクで直した。

- `TaskSheets/ADR-0022-tea-architecture.md` の改訂（PL-0）の 78 行を、`src/core/plugin-host.ts` の `program` の順（プラグインの `effectFailed` で Msg にしてから `errors.report`）に合わせて直し、同じ節の末尾に「この節の直し（CM-F14）」を1行足した。本文（改訂より前）は変えていない
- `CLAUDE.md` の「E2E テストが使う ID は残すこと」: 表の上の説明に `e2e/web-view-button.spec.ts` を足し、表に `view-button`・`view-presets`・`view-preset-top`・`view-status` の4行を足した。
  場所は開いて確かめた: `view-button` は `src/plugins/view/index.ts` 26 行の `testId: "view-button"`（`src/plugin-api/index.ts` 19 行の `RibbonItem.testId`）で、`src/ui/plugins/PluginRibbonItems.tsx` 21 行が描くボタンに渡す。
  `view-presets`・`view-preset-${id}` は `src/plugins/view/view/ViewDialogBody.tsx` 17・35 行、`view-status` は `src/plugins/view/view/ViewStatus.tsx`

### 実装の記録 R2（監査 R1 の should 2つと nit、2026-12-01）

| 指摘 | 対応 | コミット |
|---|---|---|
| F-1 [should] `not.toHaveText(statusBefore)` が `innerText` と `textContent` の取り違えでいつも通る | 直した。押した後の比べ方を `not.toHaveText(statusBefore, { useInnerText: true })` にし、押す前に対照として `toHaveText(statusBefore, { useInnerText: true })` と `not.toContainText("上")` を置いた。確かめ: 直した否定の assertion を押す前（`viewButton.click()` の前）に一時的に置くと `Error: expect(locator).not.toHaveText(expected) failed`（38 行）で `1 failed`。前の形（オプション無し）を同じ所に置くと `1 passed`（監査役の実測と同じ、いつも通る）。戻して `PCV_E2E_PORT=4471 npx playwright test e2e/web-view-button.spec.ts` → `1 passed (9.0s)` | c166d96 |
| F-2 [should] `docs/book/src/distribution.md` 14〜16 行の「`invariants`（規約1・2）」「4ジョブ」が古い | 直した。`ci.yml` のジョブ（`frontend`・`invariants`・`rust`・`e2e`・`build`、`build` だけが `needs: [frontend]`）と各ジョブの中身に合わせ、「5ジョブ」「`invariants` は規約1、lint が規約2・3・5」にした | 6c79c26 |
| N-1 [nit] ダイアログの文言に頼る | CLAUDE.md の E2E の節に一言足した | 848a2b4 |
| N-2・N-3 [nit] | 直していない（理由は `TaskSheets/RECURRENCE.md` の CM-F14 の節） | — |

F-2 で使った grep と結果: `grep -rnE "invariants|4ジョブ|４ジョブ|文字列検索|規約1・2|grep -rl" docs/ TaskSheets/ARCHITECTURE.md --include=*.md` → 7 件（`docs/book/book/` の生成物を除く）。
`conventions.md` の 10・22・59・110 行（CM-F14 で直した後の今の事実）、`distribution.md` の 15・17 行（直した）、`ARCHITECTURE.md:89`（今の事実と合う）。
加えて `grep -rn "ジョブ" docs/book/src TaskSheets/ARCHITECTURE.md`（conventions.md を除く）→ 6 件。`distribution.md:17`（直した）、`distribution.md:76・82`（`pages.yml` の build・deploy ジョブで、`pages.yml` の話なので合う）、`ARCHITECTURE.md:89`（合う）、`ARCHITECTURE.md:137`（「規約1/規約2 をCIで機械的に強制している」。M0-4 の完了の行で当時の記録。RF-2 のファイルなので直していない）、`ARCHITECTURE.md:153`（`e2e` ジョブの説明で合う）。`docs/video` には当たらない

再発防止（CM-F14-RP R1）は `TaskSheets/RECURRENCE.md` の「## CM-F14」に書いた。足した仕組み: `scripts/e2e-text-assertions.test.mjs`（8f5ed9a）、`scripts/book-ci-facts.test.mjs`（6917a02）、AGENTS.md の作業役の決まり1行（c181f27）

### 実装の記録 RP R2（監査 RP R1 の should の直し、2026-12-02）

| 指摘 | 対応 | コミット |
|---|---|---|
| RP-F1 [should] `scripts/book-ci-facts.test.mjs` の `ciJobs` が、ジョブの間の行頭のコメント（`# rust job`）で読むのを止め、`jobs: # all` で jobs の行を見つけられない | 直した。読む前に行頭からのコメント行を捨て、引用の外の行末の ` #…` を落とす（`withoutYamlComment`・`yamlLinesWithoutComments`）。`jobs:` は行として探し、無ければ空の一覧を返す（"reads the jobs of ci.yml" が落ちる）。"the readers of the CI facts" に3件足した: "reads the jobs and their convention numbers from a small ci.yml"、"reads the same jobs when comments are added: a whole-line comment between jobs, after jobs:, and at the end of lines"、"keeps a # inside a quoted step name"。確かめ: RP R1 の `ciJobs`（6917a02）に一時的に戻すと "reads the same jobs when comments are added …" が `expected [ [ 'frontend', [] ] ] to deeply equal [ [ 'frontend', [] ], …(1) ]` で落ちる。直した形で、元の誤りに戻すと落ちることを確かめ直した: R1 の `distribution.md`（202478a）で 2 failed、直す前の `conventions.md`（fd1661c）で 1 failed | 下の1つ目 |
| RP-F2 [should] `scripts/e2e-text-assertions.test.mjs` の限界のうち (b)（正しい「無いこと」の確かめでも落ちる）と (d)（引数に括弧があると見逃す）が RECURRENCE に無い | 直した。`TaskSheets/RECURRENCE.md` の CM-F14 の「限界」に (a)・(b)・(d) を足した。(b) は失敗の文（`NO_POSITIVE_TWIN_HINT`）で `expect(locator.filter({ hasText: "…" })).toHaveCount(0)` で書く道を示し、テスト "rejects a check of absence written as a negative text assertion, and accepts it written as toHaveCount(0)" で、その形が検査に当たらないことを固定した。確かめ直し: R1 の spec（afa4323）に一時的に戻すと 2 failed で、失敗の文に "…toHaveCount(0) instead." が出る | 下の2つ目、RECURRENCE はこの記録と同じコミット |

コミット: `git log --oneline` の「book-ci-facts の ci.yml の読み方を、コメントで崩れないようにする」と「e2e-text-assertions の失敗の文に、無いことの確かめの書き方を示す」

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | APPROVE | F-1 [should] 「ステータスが変わった」の否定の assertion が、`innerText` と `textContent` の取り違えで、いつも通っていた。F-2 [should] `docs/book/src/distribution.md` に、同じ古い CI の事実が残っていた。N-1〜N-3 [nit] |
| R2 | ループ | APPROVE | F-1（`useInnerText: true` と、押す前の対照2つ）・F-2・N-1 は直った |
| RP R1 | ループ | APPROVE | 仕組みは元の誤りを捕まえる（古い版に戻すと 4 件落ちる）。RP-F1 [should] `book-ci-facts` が `ci.yml` のコメントで誤って落ちる。RP-F2 [should] `e2e-text-assertions` の限界の書き漏れ → 作業役が RP R2 で直し、PR・CI の監査で見た |
| PR R1 | PR・CI | APPROVE | CI run 46847288269 は緑（e2e は Linux で 7 passed。新しい `web-view-button.spec.ts` は skip されずに走った。警告は main と同じ）。RP R2 の直し（`2a36d15`・`ffa1de3`・`9819aeb`）も見た。N-1〜N-3 [nit] は下の「残件（PR 監査）」 |

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 受け入れ条件:
  - AC-1 ✓ `e2e/web-view-button.spec.ts`（effect を消すと 30 行で落ちる。作業役と監査役がそれぞれ再現した）
  - AC-2 ✓
  - AC-3 ✓（`COPC_FORMATS_WITH_RGB`。wasm は名前を戻しても sha256 が同じなので、コミットしない）
  - AC-4 ✓（ADR-0017 の改訂。`conventions.md`・`distribution.md` を `ci.yml` に合わせた）
  - AC-5 ✓
- CLAUDE.md: E2E の ID の表に、視点の4つを足した。変換完了のダイアログを文言で探すことを書いた
- 再発防止:
  - `scripts/e2e-text-assertions.test.mjs`
  - `scripts/book-ci-facts.test.mjs`
  - AGENTS.md に1行（古い事実を直すときは、同じ語で文書全体を grep する）
- 残件:
  - CI の ubuntu・SwiftShader で `view-status` が描かれるか
  - `TaskSheets/ARCHITECTURE.md:137` の古い記録の行（RF-2 の範囲）
  - prettier の設定が無いこと（所有者の判断）

残件（PR 監査の nit。後のタスクで）:

- N-1: RP の失敗の文が勧める `expect(locator.filter({ hasText })).toHaveCount(0)` も対照を持たない（testid を打ち間違えると、いつも 0 で通る）→ 「フィルタする前の locator が出ていることを先に確かめる」を一言足す
- N-2: `book-ci-facts` の `conventionsClaimedForJob` が「規約1, 2」の「,」で止まる（今の文書には無い書き方）
- N-3: 上の RP R2 の表は、件名でなくハッシュ（`2a36d15`・`ffa1de3`）で指すとよい。RECURRENCE の限界の番号に (c) が無い
