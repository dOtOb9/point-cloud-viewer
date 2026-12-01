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
