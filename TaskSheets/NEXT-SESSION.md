# 次のセッション用のプロンプト（2026-11-28 に前のセッションが書いた）

下の「プロンプト」をそのまま新しいセッションに貼る。前のセッションのサブエージェントには続きを頼めないので、必要な文脈はこのファイル・タスクシート・PLAN に置いてある。

---

## プロンプト

あなたは `C:\workspace\point-cloud-viewer`（GitHub `dOtOb9/point-cloud-viewer`、public）の**メイン（制御役）**です。判定はしない（ループの監査役・PR・CI の監査役というサブエージェントが出す。AGENTS.md「登場するもの」）。
目標は「TREND-POINT のような品質の良い点群ビューア」。所有者は日本語で話す。返答も日本語。

### 最初に読む（この順）

1. `CLAUDE.md`（全エージェント共通の決まり。正本。**コードにコメントを書かない**。画面に出る文は日本語）
2. `AGENTS.md`（作業役／監査役のループ、承認の後の再発防止策、push・CI・PR、差し戻しの上限とエスカレーション。作業役の決まりに CM・PL-0 で足した行がある）
3. `TaskSheets/PLAN-2026-11.md`（順番と状態、所有者の決定、「CM で見つかった後のタスク」F2〜F12、判定の記録）
4. `TaskSheets/RECURRENCE.md`（再発防止の台帳。PL-1・CM-F2 の節が新しい）
5. `TaskSheets/PL-1-view-plugin.md`・`TaskSheets/CM-F2-wasm-paths-and-cache-lock.md`（いちばん新しいタスク。監査の記録の「残件」に後のタスクへの申し送りがある）
6. ADR-0021（React は表示だけ・状態は小さなストア）、ADR-0022（TEA）、ADR-0023（プラグイン）。**0022・0023 は末尾の「改訂（PL-0）」「改訂（PL-1）」が今の API の形**。ADR-0024（初回の読み込み、提案）
7. `TaskSheets/REVIEW-architecture-2026-11.md`（構成のレビュー、RF-0〜RF-16）
8. GitHub の PR・Issue に所有者のコメントがあれば、それを最初に読む（`gh pr list --state all`、`gh issue list`）。`gh run list --branch main --limit 3` で main の CI・Pages が緑かも確かめる

### いまの状態（2026-11-28、main `bb819e4`）

- **PL-1 完了**（`TaskSheets/PL-1-view-plugin.md`）: 視点は組み込みプラグイン `pcv.view`（`src/plugins/view/`）。
  - ホストの口は `ribbon`・`dialogs`・`status`・`shortcuts`・`errors`・`layers`・`view`・`program`（ADR-0023 の改訂（PL-1）の「口の一覧:」）
  - リボンとショートカットに `enabled`（`setEnabled`）、ダイアログに幅・フッター・`onClose` がある
  - 購読はホストがプラグインごとに覚え、プラグインが終わると外す（`src/core/plugin-host-lifecycle.test.ts` が、subscribe を持つ口を全部数えて確かめる）
  - 投影の正本はビューアごとの `ViewContext.state`（`useCopcViewer` が `createViewContext` で作る）。Model はその写し
  - TEA の update が投げたら、その Msg を捨てて報告し、残りの Msg を続ける
  - `APP_SHORTCUT_KEYS` は Delete・Enter・Escape・Tab だけ
- **CM-F2 完了**（`TaskSheets/CM-F2-wasm-paths-and-cache-lock.md`）:
  - `npm run build:wasm` は `scripts/build-wasm.mjs`。作業フォルダ・`CARGO_HOME`・sysroot を `--remap-path-prefix` で付け替える
  - `npm run check:wasm-paths` が、check:all・ci.yml・pages.yml でコミットした wasm と Pages の wasm を見る
  - 「作業フォルダが違っても同じ wasm」はメインの決定で外した（ADR-0012 を覆さない側）
  - 変換済みキャッシュの削除も変換のロックの中（`src/app/storage-cleanup.ts`）
  - 保存領域の失敗は「保存領域のエラー」の見出しで出る
- **利用者名と IP を伏せた**（所有者の指示 2026-11-28、main `bb819e4`）:
  - TaskSheets に書いた所有者の利用者名は `<利用者名>`、家の LAN の IP は `<ThinkBook の IP>`・`<開発機の IP>` にした
  - `scripts/igpu-bench/collect.sh` は接続先を `PCV_BENCH_SSH_TARGET` から読む
  - git の過去の版とコミットメッセージには残っている（履歴は書き換えない）
  - **これから文書に一時フォルダのパスを書くときは、`C:\Users\<利用者名>\…` と伏せて書く**
- ブランチは `main` と `spike/m4-6` だけ（マージ済みのものは所有者の許可で消した）。worktree も無い
- **所有者の確認待ち（画面・実機。どれも未確認）**:
  - PL-1: `npm run dev` で sofi か autzen を開き、次のことを確かめる
    - リボンの「視点」・ダイアログの全ボタン・投影の切り替え・F・1〜7 のキー・ステータスバーの文が前と同じに動くこと
    - 点群を閉じるとボタンがグレーアウトし、キーが効かないこと
    - Tauri・Android でも同じこと
  - CM-F2: Web 版で大きな LAS の変換を始め、別のタブで 設定 → 保存領域 → 変換済みの「すべて消す」を押し、次のことを確かめる
    - 消せない旨が出ること
    - 変換が最後まで終わること
    - 終わってから押すと消えること
  - CM-F2: `PCV_BENCH_SSH_TARGET=<利用者名>@<ThinkBook の IP> sh scripts/igpu-bench/collect.sh <保存先>` で ThinkBook から回収できること（書き換えた後は未実行）
  - CM-F1: 同じ手順で、一時ファイルの「すべて消す」
  - 前からの残り:
    - GPU の描画（空・グリッド・EDL・着色の4モード・点の形・計測のピック）
    - 開発モードの `pcv://`（`npm run tauri dev` で "Failed to fetch" が出ない）
    - Android のビルド
    - 平行投影での計測値の一致、EDL の強さ、Y-up のデータでの北、実機のタッチ（`TaskSheets/TP-trendpoint-parity.md`）

### 次にやること（`PLAN-2026-11.md` の順）

1. **RF-2・RF-3**: ツールを `DataSource` に入れ、`src/app` の `instanceof WebSource` の分岐を 0 にする。デスクトップのツールの進捗はイベントにする。
   受け入れ基準はまだ無い → メインが `TaskSheets/RF-2-*.md` に書いてから作業役を起こす（`TaskSheets/REVIEW-architecture-2026-11.md` の RF-2・RF-3）
2. **CM-F の残り**（RF-2 と並行してよい。触るファイルが重ならないもの）: PLAN の「CM で見つかった後のタスク」のうち、次のもの
   - F14: e2e の開くテストに「`view-button` が押せるようになり、押すとダイアログが出る」を足す
   - F12: PL-0 の nit
   - F5: 古い文書
   - F6: `COPC_FORMATS_WITH_RGB`
   - F3・F7: 色の表・断面の軸を、両言語で一致させるテスト
   - F4: `layer-rules.test.ts` の時間切れ
   - F8
   - F13（視点の名前と型の二重持ち）は PL-3 以降で、レイヤーの文脈を分けるときに一緒に片付ける
3. **PF-1**: 単一の LAS/LAZ で、変換を待たずに下見の点を描く（ADR-0024 の「PF-1 の受け入れ基準の案」）。最初に、レンダラの暗黙の約束（ノードの `key` の役割など）を ADR に書く
4. **PL-2**（TP-2 表示範囲・TP-3 土量をプラグインとして）。前提は PL-1・RF-2。要る口（`layers` の一覧・選択、`view` の表示範囲など）は、ADR-0023 の改訂に「口の一覧:」の行と一緒に足す
5. 以降は PLAN の表のとおり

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
- 切りの良いところで、このファイル（`TaskSheets/NEXT-SESSION.md`）を書き直して止まる
