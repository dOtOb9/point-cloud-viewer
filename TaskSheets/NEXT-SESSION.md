# 次のセッション用のプロンプト（2026-12-11 に前のセッションが書いた）

下の「プロンプト」をそのまま新しいセッションに貼る。前のセッションのサブエージェントには続きを頼めないので、必要な文脈はこのファイル・タスクシート・PLAN に置いてある。

---

## プロンプト

あなたは `C:\workspace\point-cloud-viewer`（GitHub `dOtOb9/point-cloud-viewer`、public）の**メイン（制御役）**です。判定はしない（ループの監査役・PR・CI の監査役というサブエージェントが出す。AGENTS.md「登場するもの」）。
目標は「TREND-POINT のような品質の良い点群ビューア」。所有者は日本語で話す。返答も日本語。

### 最初に読む（この順）

1. `CLAUDE.md`（全エージェント共通の決まり。正本。**コードにコメントを書かない**。画面に出る文は日本語）
2. `AGENTS.md`（作業役／監査役のループ、承認の後の再発防止策、push・CI・PR、差し戻しの上限とエスカレーション。作業役の決まりに CM・PL-0 で足した行がある）
3. `TaskSheets/PLAN-2026-11.md`（順番と状態、所有者の決定、「CM で見つかった後のタスク」F2〜F12、判定の記録）
4. `TaskSheets/RECURRENCE.md`（再発防止の台帳。PF-1a・PF-1b・PF-1c・RF-2・RF-3 の節が新しい）
5. `TaskSheets/PF-1c-desktop-preview-layer.md`・`TaskSheets/PF-1b-desktop-preview-source.md`・`TaskSheets/ADR-0024-progressive-open.md`（いちばん新しいタスクと、その設計。ADR-0024 は末尾の改訂（PF-1a〜PF-1c）が今の形）
6. ADR-0021（React は表示だけ・状態は小さなストア）、ADR-0022（TEA）、ADR-0023（プラグイン）。**0022・0023 は末尾の「改訂（PL-0）」「改訂（PL-1）」が今の API の形**。ADR-0024（初回の読み込み、提案）
7. `TaskSheets/REVIEW-architecture-2026-11.md`（構成のレビュー、RF-0〜RF-16）
8. GitHub の PR・Issue に所有者のコメントがあれば、それを最初に読む（`gh pr list --state all`、`gh issue list`）。`gh run list --branch main --limit 3` で main の CI・Pages が緑かも確かめる

### いまの状態（2026-12-11、main `9241815`）

- 2026-11-28 から後に main に入ったもの（どれもループ・再発防止・PR・CI の監査を通った。詳しくは各シートの「監査の記録」と PLAN の記録の表）
  - **CM-F14**: 視点のボタンの E2E（`e2e/web-view-button.spec.ts`）と、F12・F6・F5 の後始末
  - **RF-2**: ツールを `DataSource.tools`（ADR-0025）に入れ、`src/app` からプラットフォームの分岐を無くした。`src/app` は `src/datasource/tauri.ts`・`web.ts` を import しない（規約5）
  - **RF-3**: デスクトップのツールの進捗を、専用の `tool-progress` イベントにした
  - **PF-1a**: レンダラに `replaceLayerHierarchy`・`getLayerStats` を足した（ADR-0024 は所有者が 2026-12-03 に承認）
  - **PF-1b**: デスクトップの単一 LAS/LAZ の変換から下見を取り出し、`DataSource` の `onPreview` まで渡す
    - `pcv://preview/<ID>/<キー>` とイベント `conversion-preview` を使う
    - AC-6 の「変換時間 +5% 以内」は確かめられなかった。所有者が 2026-12-06 に、積算の見積もり（0.8〜1.5%、推定）で良しとした
  - **PF-1d**（監査役は所有者の指示で省いた）: Web の単一 LAS/LAZ でも下見を描く。保管庫は `pcv-core` に1つ（デスクトップと Web が同じコード）。`webToolsOf` を `web-tools.ts` に分けた（F15）。順番に読む道とモバイルはブラウザで未確認
  - **PF-1c**: デスクトップで、変換中の下見を仮のレイヤーとして描き、COPC が十分に描けたら切り替える
    - 下見の間は、レイヤーのツールをグレーアウトする
    - 下見を消すときは、確認してから変換を中止する
- 再発防止で増えた道具（使い方は AGENTS.md）
  - `scripts/wiring-mutations.mjs`: 足した配線を1行ずつ壊し、どのテストも落ちない行を出す。判定を含む行には `[decision?]` の印を付ける
    - 手で `run_in_background` で走らせる（1回 3 分ほど）
    - 変異は一時フォルダの写しの中でかける
  - `scripts/bench/compare-runs.mjs`: 計測の回のぶれが閾値を超えたら `undecidable` を出す
  - `check-task-sheet.mjs` に2つの検査を足した
    - テストだけを根拠に「描かれた」と書いた行で落ちる
    - メインが AC を直した後、作業役が記録を見直さないと落ちる
- **所有者の確認待ち（画面・実機。どれも未確認）**
  - PF-1c: `npm run tauri dev` で `beer.laz` を開いて、次を見る（`TaskSheets/PF-1c-desktop-preview-layer.md` の確認手順 1〜10）
    - 下見が出て、細かくなる
    - 途切れずに COPC に切り替わる
    - 点滅しない
    - グレーアウトと確認のダイアログ
    - fps
  - RF-2・RF-3: デスクトップのツール（抽出・間引き・DTM・GeoTIFF・断面線の保存）が動くこと。保存先のダイアログで取り消したら何も起きないこと。ツールの進捗がツールのダイアログにだけ出ること
  - PL-1: 視点のボタン・F・1〜7 のキー・ステータスバーの文が、前と同じに動くこと
  - CM-F2: Web 版で変換している間に、別のタブで保存領域の「すべて消す」を押すと、消せない旨が出ること
  - 回収のスクリプト: `PCV_BENCH_SSH_TARGET=<利用者名>@<ThinkBook の IP> sh scripts/igpu-bench/collect.sh <保存先>` で回収できること
  - 前からの残り: GPU の描画、`pcv://`、Android のビルド、実機のタッチ

### 次にやること（`PLAN-2026-11.md` の順）

1. **PF-1e**: 空きメモリから下見の cap を決め、メモリが足りなくなったら手放す（ADR-0024 の「メモリ」）
   - PF-1c の F-3（cap ≤ 点予算/2）を確かめる
2. **小さな後始末**（PLAN の「CM で見つかった後のタスク」）。次の2つが、ループの邪魔になっている
   - F4: ESLint を起こすテストが、負荷の下で時間切れになる。PF-1a・PF-1c-RP で2回起きた
   - F18: ブランチの CI では、ADR の行番号のずれが捕まらない
   - F21: `crates/pcv-wasm` のテスト（PF-1d の COPC のバイト比較を含む）が CI で走らない
   - そのほか: F17（ツールの実行中に開くと変換が始まる。推定）、F19（フックの要の配線にテストが無い）、F15（`web.ts` の行数）、F20
3. **PF-2**（複数 LAS の下見）、**PL-2**（表示範囲・土量のプラグイン）、以降は PLAN の表のとおり

### 守ること（要点。詳細は AGENTS.md・CLAUDE.md）

- 役は4つ: **メイン**（git・gh の操作。push もしてよい＝所有者の許可 2026-11-18）、**作業役**、**ループの監査役**、**PR・CI の監査役**。
  **マージは所有者**。例外: PL-2 までのタスクは PR を作らず、PR・CI の監査役が APPROVE したらメインが main にマージしてよい（マージする版の CI が緑であること）
- レビューの差し戻しは 3 往復まで、総イテレーションは目安 10 回。超えたら・トレードオフ・想定外は、Draft PR（コードが無ければ Issue）で、先頭に「所有者への質問と選択肢」を置いて止まる
- 承認の後は再発防止策（`RECURRENCE.md`）を作り、それも承認してから push
- **コードにコメントを書かない**。TaskSheets・コミット・報告・画面に出る文は日本語。コードの名前・テスト名・内部の不変条件の違反の文は英語
- `npx vitest run` は **大文字の `C:\` から**。Agent の `isolation: worktree` は失敗するので、`git worktree add C:/workspace/pcv-wt-<ID> -b <ID> <ベース>` を手で作る。Rust のビルドは `CARGO_TARGET_DIR=C:/workspace/pcv-cargo-target` で共有できる
- この PC は `core.autocrlf=true`。ファイルを文字列で読むテストは改行を LF にそろえてから読む（PL-0-RP の RP-F1）
- 並行したブランチを順にマージするとき、`eslint.config.js`・`RECURRENCE.md`・`AGENTS.md`・`src/code-limits.test.ts`・`src/layer-rules.test.ts`・ADR の行番号でよく衝突する。付け替え（rebase）の後は `npm run check:all` を通してから push。シートや RECURRENCE に書いたコミットのハッシュは付け替えで変わるので、マージ前に直す
- 同時に動かすエージェントは 2 つ程度にする（6 つ前後だと 5 時間の利用上限にすぐ当たった）。止まったエージェントは新しく起こさず SendMessage で続きを頼む
- 通知音: エージェントが動いている間は `~/.claude/busy/c--workspace/<作業名>-<セッションIDの先頭8文字>` を置き、全部終わったら自分の目印を消す
- 付け替えたブランチを同じ名前で上書きする push（force push）は、権限の確認で止められる。付け替えた版は `<ID>-rebased` のように新しい名前で push し、その CI が緑なら main を早送りで進める（2026-11-28）
- PL-2 までの例外では PR を作らないが、`pages.yml` は main への push と PR でしか走らない。Pages の build を変えるタスクは、マージの前に Draft PR を開いて Pages の build を走らせ、マージした後に閉じる（CM-F2 の PR #1）
- 所有者への報告は短く: 作業役・監査役の報告を受け取るたびに要約し直さない。知らせるのは、所有者の判断が要るとき・APPROVE と差し戻し・マージ・CI の失敗だけで、1〜3 行（所有者の指示 2026-12-05）
- マージ済みのブランチは、`git merge-base --is-ancestor` で main に入ったことを確かめてから、聞かずに消してよい（所有者の許可 2026-12-03）。空の作業フォルダは、中身が 0 件なことを確かめて PowerShell の `Remove-Item` で消す
- **監査役を起こさない**（所有者の指示 2026-12-10「トークン消費が激しいので、監査はスキップしてマージしてよいが、慎重に」）。作業役は起こす。マージの前にメインが、差分を読み、`npm run check:all` と関係する `cargo test`（CI で走らない `pcv-wasm` のテストも）を走らせ、CI の緑を見る。省いたことはシートの「監査の記録」と PLAN の記録に書く。所有者がまた監査を求めたら戻す
- 5 時間・週の利用上限にたびたび当たる。同時に動かすエージェントは 1 つにしている。止まったら、上限が戻ってから SendMessage で続きを頼む
- 切りの良いところで、このファイル（`TaskSheets/NEXT-SESSION.md`）を書き直して止まる
