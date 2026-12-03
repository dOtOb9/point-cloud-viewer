# RF-3: デスクトップのツールの進捗を専用のイベントにし、開く処理からツールのロックを読まない

- 元: `TaskSheets/REVIEW-architecture-2026-11.md` の A-12・RF-3、`PLAN-2026-11.md` の 7
- 前のタスク: RF-2（main `ec27ec7`）。ツールは `DataSource.tools` から呼ぶ形になった
- 方針: 画面と操作は今と同じにする。コードにコメントを書かない。push しない（push はメイン）

## いまの形（メインが読んで確かめたこと、2026-12-02 の main `ec27ec7`）

- **Rust の進捗**: `src-tauri/src/conversion.rs` の `tool_progress`（690 行あたり）が、ツールの進捗を変換と同じ `EVENT_PROGRESS`（`"conversion-progress"`、17 行）で `ConversionProgressEvent::Reading` として送っている
- **TS の受け側**: `src/datasource/tauri.ts` の `withToolProgress`（305 行あたり）が、同じ `onConversionProgress` を聞き、`phase === "reading"` だけをツールの進捗として渡している。変換の `prepareToOpen` も同じイベントを聞く
- **開く処理**: `src/app/open-files.ts` の 84 行が `if (!ctx.isToolRunning()) ctx.setConversionProgress(progress)` で、ツールの実行中に届いた進捗を変換の進捗として出さないようにしている。`isToolRunning` は `src/state/useFileOpen.ts` の 40 行で `toolLock.running` を読む。開く処理とツールが、イベント名とロックで隠れて結びついている
- **ロック**: `toolLock` は `src/state/useCopcViewer.ts` 29 行の `useState(() => ({ running: false }))`。React の外で書き換えられる箱で、`point-cloud-tools.ts`・`raster-window.ts`（ツール同士の排他）と `useFileOpen.ts`（上の `isToolRunning`）に配られている
- **Web**: Worker は既に `type: "tool-progress"` で別に送っている（`src/datasource/copc.worker.ts`・`web.ts`）。デスクトップだけが同じイベントを使い回している
- **キャンセル**: 変換とツールは、Rust の `ConversionState` の1つの枠を取り合う。`run_tool`（705 行あたり）は、変換が動いていると「別の変換またはツールの処理が進行中です」で断る。同時には走らないので、`cancel_las_conversion` を共用していても、取り違えは起きない。
  キャンセルを分けるのは、同時に走らせる設計の変更になる。このタスクの範囲の外とする（要るようになったら、ADR で決める）
  - **訂正（メイン、2026-12-03。作業役が R1 で見つけた）**: 上の「同時には走らない」は誤り。
    - 断るのはツールの側（`run_tool`、727 行）だけで、変換を始める側（`conversion.rs` 277 行・499 行）は、枠を確かめずに上書きする。TS の `openFiles` も `openLock` しか見ない。
    - そのため、ツールの実行中にファイルを開くと変換が始まる（推定。動かしていない）。
    - そのときツールのキャンセルの旗は変換のものに置き換わる。ツールが先に終わると枠が `None` になり、その変換はキャンセルできなくなる（推定）。
    - RF-3 の前からある不具合で、RF-3 は悪くしない。排他とキャンセルの作りの変更になるので、このタスクでは直さず、PLAN の F17 にする

## 範囲

触ってよい:
- `src-tauri/src/conversion.rs`（ツールの進捗のイベント）と、そのテスト
- `src/datasource/tauri.ts` とそのテスト
- `src/app/open-files.ts`・`src/app/point-cloud-tools.ts`・`src/app/raster-window.ts` とそのテスト
- `src/state/useFileOpen.ts`・`useCopcViewer.ts`・`usePointCloudTools.ts`・`viewer-types.ts`（配線だけ）
- ADR-0025 の末尾の改訂（要るなら）
- `TaskSheets/ARCHITECTURE.md`、設計書の該当の行
- このシートの記録

触らない:
- Web の Worker（`copc.worker.ts`）の中身
- `crates/`
- 変換とツールの排他の作り（上のキャンセルの節）

## 受け入れ基準

- **AC-1** Rust のツールは、専用のイベント（例: `"tool-progress"`）で進捗を送る。変換の `"conversion-progress"` には、ツールの進捗が流れない。
  - イベント名は定数にする。
  - 送る中身（読んだ点数・全点数）は、今の `ConversionProgressEvent::Reading` と同じ値にする。
  - `cargo test -p pcv-tauri`（クレート名は `src-tauri/Cargo.toml` で確かめる）で、送る形をテストする（Tauri の実行時に頼らずに確かめられる部分。たとえばイベントの中身を作る純粋な関数）
- **AC-2** `src/datasource/tauri.ts` のツールは、専用のイベントだけを聞いて `onProgress` に渡す。変換の `prepareToOpen` は、変換のイベントだけを聞く。両方をテストで固定する（偽の `listen` で、片方のイベントがもう片方の受け手に届かないこと）
- **AC-3** `git grep -n isToolRunning -- src/app/open-files.ts src/state/useFileOpen.ts` が 0 件。開く処理の文脈から `isToolRunning` を消す。
  - `open-files.test.ts` の「ツール中は変換の進捗を無視する」に当たるテストは消す。
  - 代わりに、ツールの進捗が開く処理の状態（`setConversionProgress`）に入らないことを、`tauri.ts` のテスト（AC-2）か `point-cloud-tools.test.ts` で確かめる。
  - 消す・書き換えるテストごとに、どこへ移したかを記録の表に書く
- **AC-4** `toolLock` は、ツール同士の排他にだけ使う（`git grep -n toolLock -- src ':!*.test.ts'` の使い手が、ツールの関数と、それを作る・渡す配線だけになる）。使い手の数を、前と後で記録に書く
- **AC-5** 画面は変わらない。Web 版は、E2E（`npx playwright test`）が今と同じに通ることで確かめる。
  デスクトップ（Tauri）は**未確認**とし、所有者の確認手順を記録に書く。手順は次の3つ:
  1. 大きな LAS を開いて変換の進捗が出ること
  2. ツール（間引きなど）の進捗がツールの進捗のダイアログに出て、変換の進捗の欄には出ないこと
  3. （メインが 2026-12-03 に直した。前の文「ツールの実行中に別のファイルを開こうとすると、今と同じく断られること」は、今のコードと合わない。上の「キャンセル」の訂正を参照）
     ツールの実行中に LAS を開いたときの今の動き（変換が始まり、その進捗が変換の欄に出る見込み）を見て、F17 の材料として記録する
- **AC-6** `npm run check:all` が全部 OK。Rust を触るので `cargo test -p <触ったクレート>` も通す。`node scripts/check-task-sheet.mjs <base>` の出力を作業報告に貼る

## 確かめ方

- 上のテストの名前、`git grep` の件数、`npm run check:all` の一覧、`cargo test` の出力、`node scripts/check-task-sheet.mjs <base>`

## 記録

（作業役が足す）

### 実装の記録 R1（作業役、2026-12-02、base `d7587a5`）

コミット:

- `4355b90` ♻️ デスクトップのツールの進捗を専用の tool-progress イベントで送る（Rust・`tauri.ts`・テスト）
- `05e43cc` ♻️ 開く処理からツールのロック（isToolRunning）を読まない
- `cf8ba50` 📝 設計書と ADR-0025 に、ツールの進捗の専用イベント（RF-3）を書く

#### したこと

- **AC-1**: `src-tauri/src/conversion.rs` に定数 `EVENT_TOOL_PROGRESS`（`"tool-progress"`）、型 `ToolProgressEvent { points_read, total_points, elapsed_secs }`、純粋な関数 `tool_progress_event` を足した。`tool_progress` はこの関数で中身を作り、`EVENT_TOOL_PROGRESS` で送る。`EVENT_PROGRESS` を送るのは変換（`run_conversion_thread` など）だけになった。
  テスト（`cargo test -p pcv-tauri`）: `tool_progress_goes_out_on_its_own_event_name`・`tool_progress_event_carries_the_same_values_as_a_conversion_reading_event`（JSON にして、`Reading` から `phase` を除いたものと一致）・`tool_progress_event_is_serialized_with_the_field_names_the_frontend_reads`
- **AC-2**: `src/datasource/tauri.ts` に `CONVERSION_PROGRESS_EVENT`・`TOOL_PROGRESS_EVENT` と `onToolProgress` を足し、`withToolProgress` は `onToolProgress` だけを聞く。変換の `watchConversionEnd` は今までどおり `onConversionProgress` だけ。
  テスト `src/datasource/tauri-progress-events.test.ts`（偽の `listen` のイベントの表に、両方のイベントを流す）:
  - "passes the tool progress event to the tool's onProgress"
  - "does not pass conversion progress to the tool's onProgress"
  - "stops listening to tool progress when the tool ends" / "… when the tool fails"
  - "does not listen to any progress when the tool has no onProgress"
  - "passes conversion progress to prepareToOpen's onProgress"
  - "does not pass tool progress to prepareToOpen's onProgress, so it never reaches setConversionProgress"
  - "never listens to the tool progress event while opening"
  - "uses the event name the Rust side sends tool progress on"（`conversion.rs` を読み、TS と Rust の 2 つのイベント名が同じことを確かめる）
  `withToolProgress` を一時的に RF-2 の形（`onConversionProgress` の `reading` を渡す）に戻すと、上の 2 件（"passes the tool progress event …"・"does not pass conversion progress …"）が落ちることを確かめてから戻した（`npx vitest run src/datasource/tauri-progress-events.test.ts` → 2 failed / 7 passed）
- **AC-3**: `OpenFilesContext.isToolRunning` を消し、`openFiles` は `onProgress: ctx.setConversionProgress` にした。`useFileOpen` の入力から `toolLock` を、`useCopcViewer` から渡す行を消した。
  `git grep -n isToolRunning -- src/app/open-files.ts src/state/useFileOpen.ts` → 0 件（出力なし）
- **AC-4**: `git grep -n toolLock -- src ':!*.test.ts'` の行数: 前（`d7587a5`、`ec27ec7` も同じ）**17** → 後 **14**。
  後の使い手: `src/app/point-cloud-tools.ts` 7 行（型と `runTool`・`computeSectionLine`）、`src/app/raster-window.ts` 3 行（`exportRaster`）、`src/state/useCopcViewer.ts` 2 行（作る・`usePointCloudTools` に渡す）、`src/state/usePointCloudTools.ts` 2 行（型の `Pick` と渡す）。消えたのは `useCopcViewer.ts` の `useFileOpen` に渡す 1 行と `useFileOpen.ts` の 2 行
- **AC-5**: 画面の部品は触っていない。Web は Worker を触っていない（`git diff d7587a5 --stat` に `copc.worker.ts`・`web.ts` は無い）。E2E の結果は下の「実行したコマンド」。デスクトップは**未確認**（下の手順）
- **AC-6**: 下の「実行したコマンド」

#### 消した・書き換えたテストと移した先

| 前のテスト | どうしたか | 移した先 |
|---|---|---|
| `src/app/open-files.test.ts` "ignores progress while a point-cloud tool runs" | 消した（`isToolRunning` が無くなった） | `src/datasource/tauri-progress-events.test.ts` "does not pass tool progress to prepareToOpen's onProgress, so it never reaches setConversionProgress"・"never listens to the tool progress event while opening"（ツールの進捗は開く処理の `onProgress` に来ないので、`setConversionProgress` に入らない） |
| `src/app/open-files.test.ts` の `runWithProgress(toolRunningAtSecond)` と、試験台の `state.toolRunning`・`isToolRunning` | 引数と箱を消した | "sends progress while converting and clears it afterwards" は残した（中身は同じ） |

#### 採らなかった案

- **ツールの進捗も `ConversionProgressEvent::Reading` の形のまま、イベント名だけ変える**: TS の受け手は `phase` を見ずに済むが、ツールの進捗に「変換の段階（phase）」が付いたままになり、変換の型にツールの都合が残る。点数 2 つと経過時間だけの `ToolProgressEvent` にし、値が同じことはテストで固定した
- **`onConversionProgress` に「どちらのイベントか」の引数を足す**: 受け手が 1 つの関数に戻り、取り違えの道が残る。関数を分けた（`onToolProgress` は `tauri.ts` の中だけで使うので `export` しない）

#### 文書（設計書・ADR）

- 直した: `docs/book/src/flows/open-file.md`（`onProgress` の項）、`flows/point-cloud-tools.md`（3-B の 1）、`frontend/datasource.md`（ツールの節の末尾 2 行を 1 行に）、`frontend/state.md`（`toolLock` の項）、`maps/open-file.md`（図の `toolLock` の行と、ゲッターの表の `isToolRunning()`）、`rust/tauri-backend.md`（ツールの進捗のイベント）
- grep の語と件数: `grep -rn "isToolRunning\|conversion-progress\|toolLock" docs/ CLAUDE.md TaskSheets/ARCHITECTURE.md`（`docs/book/book/` を除く）→ 直した後は 9 件。残りは変換の進捗の話（`flows/conversion.md:46`・`flows/open-file.md:47, 103-104`・`ARCHITECTURE.md:151`）と、ツール同士の排他の話（`flows/point-cloud-tools.md:36`）、直した 3 行で、どれも今のコードと合う。`ARCHITECTURE.md` はツールの進捗に触れていないので直していない
- ADR: `grep -ln "toolLock\|isToolRunning\|withToolProgress\|conversion-progress\|onConversionProgress\|tool-progress\|EVENT_PROGRESS" TaskSheets/ADR-*.md` → ADR-0025 だけ。末尾に「改訂（RF-3、2026-12-02）」を足した。
  本文の「依存するコードの確認」の 2 行（`withToolProgress`・`open-files.ts`）は、`npm run check:docs`（`check-adr.mjs`。ADR-0025 は「提案」なので行の近さまで見る）が `isToolRunning is not in the file at all` で落ちたので、今の形に直し、行の中に「RF-3 で変わった」と書いた

#### 確かめていないこと・気づいたこと

- **デスクトップ（Tauri）は未確認**（画面で動かしていない）。所有者の確認手順:
  1. デスクトップ版で大きな LAS を開き、レイヤーの欄に変換の進捗（読み込みの点数・その後の段階）が出ること
  2. COPC のレイヤーを選び、間引き（またはフィルタ・抽出）を実行する。進捗が「点群ツールを実行中」のダイアログに点数で出て、変換の進捗の欄には何も出ないこと
  3. ツールの実行中（ダイアログを畳んで）に LAS を開き、今の動きを見て F17 の材料として記録する（変換が始まり、その進捗が変換の欄に出る見込み。下の (a)〜(c) が見えるか）。（R2 で、メインが `8ef138a` で直した AC-5 の手順3に合わせた。R1 の文は「別のファイルを開こうとする。今と同じ振る舞いになること」だった）
- **手順 3 について、コードを読んで気づいたこと（推定。動かしていない）**: シートの AC-5 は「今と同じく断られる」と書いているが、今のコードでは、ツールの実行中に開くのを断る所が見当たらない。
  - TS: `openFiles` は `openLock` だけを見る（`src/app/open-files.ts` の `openFiles`）。開くボタンの `disabled` は `isFileOpenBusy(viewer.status)`（`opening`・`converting` だけ）で、ツールの進捗のダイアログは畳める（`onCollapse`）。ドロップも同じ `openFiles` を通る
  - Rust: `run_tool` は変換中のツールを断るが、逆（ツール中の変換）は、`decide_and_start` が `ConversionState` の枠を断らずに上書きする（`*state.0.lock()… = Some(cancel_flag.clone())`）。設計書 `flows/open-file.md` の 103-104 行も「Rust は2つ目を拒まず、キャンセルのフラグを上書きする」と書いている
  - そのため、今も（RF-3 の前も後も）ツールの実行中に LAS を開くと変換が始まる、と推定する。RF-3 の前は、その変換の進捗が `isToolRunning` で捨てられていた。RF-3 の後は、変換の進捗の欄に出る（ツールの進捗はツールのダイアログに出る）。この場合（変換とツールが重なったとき）に画面が変わる。変わり方は下の「重なったときの画面の変化（R2）」の (a)〜(c)（R1 では (a) しか数えていなかった。監査 R1 F-1）
  - さらに、ツールが先に終わると `run_tool` が枠を `None` にするので、その変換は「キャンセル」が効かなくなる（`cancel_las_conversion` が「進行中の変換が無い」になる）と推定する。これは排他とキャンセルの作りの話で、シートの範囲の外なので直していない。メインの判断に上げる
- Web の画面（幅 375px・1280px の撮影）は撮っていない。UI の部品を触っていないため

#### 実行したコマンド（R1）

- `PCV_E2E_PORT=4391 npx playwright test` → **7 passed (36.5s)**（web-conversion・web-multi-conversion ×2・web-point-file-conversion ×3・web-view-button）。終わった後、4391 番を待ち受けるプロセスが無いことを確かめた（Playwright の webServer が止めた）
- `npm run check:all`・`cargo test -p pcv-tauri`・`node scripts/check-task-sheet.mjs d7587a5` の出力は作業報告 RF-3 R1 に貼った

### 実装の記録 R2（作業役、2026-12-03、base `8ef138a`）

メインが `8ef138a` で直したシート（「キャンセル」の訂正と AC-5 の手順3）に照らして、R1 の記録を見直した。直したのは「確かめていないこと」の所有者の手順3（直した AC-5 の文に合わせた）と、重なったときの画面の変化の数（下の (a)〜(c)）。

コミット（R2・RP R1）:

- `9c8a7de` ✅ ツールの進捗を送るイベント名を、送る場所のテストで固定する（F-2）
- `7a55fb4` ✅ テスト名を確かめている中身に合わせる（F-3）
- `53ec6e0` 📝 ADR-0025 の改訂（RF-3）の関数名を tool_progress_emission に直す
- このシートの記録と、再発防止策（`scripts/check-task-sheet.mjs`・AGENTS.md・`RECURRENCE.md`）は、この後のコミット

#### 重なったときの画面の変化（R2。変換とツールが重なったとき。どれも推定で、動かしていない）

| | RF-3 の前 | RF-3 の後 | 根拠（読んだコード） |
|---|---|---|---|
| (a) ツールの実行中に LAS を開いた | 変換の進捗は `isToolRunning` で全部捨てられ、変換のダイアログは「変換を準備しています…」のまま。ステータスバーにも変換の割合が出ない | 変換のダイアログとステータスバーに、変換の進捗が出る | `src/ui/dialogs/ConversionDialog.tsx` 67 行、`src/ui/status/StatusBar.tsx` 27 行（`converting` かつ `reading` のときだけ割合を出す） |
| (b) 同じく重なっている間のツールのダイアログ | `withToolProgress` が `conversion-progress` の `reading` も渡すので、ツールの値と変換の読み込みの点数の間を行き来した。断面線（`computeSectionLine`）は `showAsPercent: true` なので、変換の点数がそのまま % になった | ツールの値だけが出る | `src/app/point-cloud-tools.ts` の `computeSectionLine`（`showAsPercent: true`）、R1 の前の `withToolProgress` |
| (c) 変換の途中にツールを押した | `run_tool` が「別の変換またはツールの処理が進行中です」で断るまでの短い間、`withToolProgress` が先に聞き始めているので、ツールのダイアログに変換の点数が出えた | 出ない | `tauri.ts` の `withToolProgress`（`invoke` の前に聞き始める）、`conversion.rs` の `run_tool`（断るのは `invoke` の中）。間が短いので、目に見えるかは怪しい |

#### 構成の負債（F17 の材料、推定）

- `runTool` は成功すると `setStatus({ kind: "ready" })` にする（`src/app/point-cloud-tools.ts` 81 行）。ツールの実行中に始まった変換が `converting` の間にツールが終わると、ステータスが `ready` に上書きされ、変換中の表示（開くボタンの `isFileOpenBusy`・ステータスバーの割合）が消える
- R1 に書いた、`run_tool` が終わると枠を `None` にして重なった変換がキャンセルできなくなる件と合わせて、排他とキャンセルの作り（F17）で扱う

#### 指摘への対応

- **F-1 直した**: 上の手順3を AC-5（`8ef138a`）の文に合わせ、(a)〜(c) と構成の負債を書いた。R1 の「この場合だけ画面が変わる」の行は、(a)〜(c) を指す形に直した
- **F-2 直した**:
  - `conversion.rs` の `tool_progress_event` を `tool_progress_emission(progress, elapsed) -> (&'static str, ToolProgressEvent)` にし、`tool_progress` は返った名前で `emit` するだけにした。テスト `tool_progress_emission_names_the_tool_progress_event_not_the_conversion_one`
  - それだけでは `tool_progress` の中で名前を捨てて `EVENT_PROGRESS` を書くと落ちないので、`conversion.rs` の本番の部分から `emit` の呼び出しを関数ごとに集め、表 `EMIT_SITES` と突き合わせるテスト `every_emit_site_sends_the_event_listed_for_its_function` を足した。走査そのものは `the_emit_site_scan_sees_tool_progress_sent_on_the_conversion_event` が確かめる
  - `tool_progress` を一時的に `app.emit(EVENT_PROGRESS, &event)`（名前は `_event_name` で捨てる）に戻すと、`every_emit_site_sends_the_event_listed_for_its_function` が落ちることを確かめてから戻した（`cargo test -p pcv-tauri --lib conversion` → `FAILED. 10 passed; 1 failed`。left に `("tool_progress", "EVENT_PROGRESS")`）
  - 限界: 走査は `emit(` の最初の引数を同じ行から読む。引数を次の行に折ると、名前が空になって表と合わずに落ちる（見逃しではなく、表の直しを求める側に倒れる）
- **F-3 直した**: テスト名を "does not pass tool progress to prepareToOpen's onProgress" にした（`setConversionProgress` まではこのテストで見ていない）
- R1 の記録の AC-1 の行の `tool_progress_event` は R1 の時点の名前なので残した。ADR-0025 の改訂（RF-3）は今の名前に直した

### 再発防止策の記録 RP R1（作業役、2026-12-03）

`TaskSheets/RECURRENCE.md` の「## RF-3」に、根本原因と仕組みを書いた。

- **F-1**: `scripts/check-task-sheet.mjs` に `findUnreviewedRecords` を足した。base のコミット自体がシートのメインの部分を変えていて、変える前のシートに記録があったら、head の記録の中に base の短いハッシュ（7 文字）が無いと落ちる。
  `node scripts/check-task-sheet.mjs 8ef138a 8ef138a`（R1 の記録のまま）→ `the record was not reviewed against 8ef138a` で exit 1。このシートの今の形 → `task sheets OK`。テストは `scripts/check-task-sheet.test.mjs` の "a record written before the coordinator fixed the sheet (RF-3 audit R1 F-1)" の 6 件。AGENTS.md の check-task-sheet の項に 1 文足した
- **F-2**: 上の `EMIT_SITES` のテスト（仕組み）と、AGENTS.md の作業役の決まりに 1 項（「受け入れ基準の要は、送る・渡す呼び出しを通るテストで固定し、元に戻して落ちることを確かめる」）

### 再発防止策の記録 RP R2（作業役、2026-12-03、base `8ef138a`）

- **F-RP-1 直した（must）**: `findUnreviewedRecords` が見るシートを絞った。base が変えたシートのうち、base から head までに作業役の記録（`workerRecordLines`。見出しに「監査」を含む節を除いた記録の節）が変わったものだけを見る。ハッシュも作業役の記録の中だけで探す。
  - 監査役が挙げた誤って落ちる 3 つは通る: `node scripts/check-task-sheet.mjs 20288fd 20288fd`・`46f3a71 46f3a71`・`5fb37cb 5fb37cb` → どれも `task sheets OK`。`5fb37cb` の次の監査の記録だけのコミット `73cfce8` を head にしても通る
  - 狙いの形は、作業役が次のラウンドを書いた head で落ちる: `0da6fe9` → `1329400`・`8d2360f` は `not reviewed`。このシートで、記録から `8ef138a` を一時的に消すと `node scripts/check-task-sheet.mjs 8ef138a` が exit 1
  - 監査役が「直した後も落ちること」に挙げた `d05c858`・`0da6fe9` を head = base で当てると、今は通る。範囲を「作業役の記録が変わったシート」に絞ったので、作業役がまだ何も書いていない head では、作りの上で落ちない（監査役の案「base..head で変わったシート」でも同じ）。作業役の次のコミットを head にすると、`0da6fe9` は落ち、`d05c858` → `c2f1c56` は作業役の記録が `d05c858` を書いているので通る
  - 当てた数（一時スクリプトで、新しい規則だけを 150 コミットに当てた）: head = base で 0 件、head = `8ef138a` で 1 件（`46f3a71` の CM-F2。メインが `2d8a0eb` で付け替えに合わせて作業役の記録のハッシュを直したため。RECURRENCE の限界に書いた）
  - テスト（`scripts/check-task-sheet.test.mjs`）: "asks nothing of a sheet nobody writes a worker record on after the fix (… like CM-0 in 20288fd)"、"asks nothing when only an audit record is added after the fix (… like 73cfce8 after 5fb37cb)"、"does not count the hash written only in an audit record"、"leaves audit sections out of the worker's record, at any level"。前の "fails when the record was left as it was …" は "fails when the worker writes the next round but leaves the record as it was before the coordinator's fix" に書き換えた（記録が変わらない形は、今は求めない）
- **F-RP-2 直した（should）**: `conversion.rs` の走査を直し、監査役の赤のテスト 3 件を弱めずに一緒にコミットした（`b4503a2`）
  - (a) `tool_progress_emission` の戻り値を `let (名前, …)` で束ねた名前を渡したときだけ `tool_progress_emission` とみなす。それ以外は引数の文字をそのまま記録する
  - (b) `.emit…(` と `…::emit…(` を探し、`emit` 以外は `メソッド:イベント` の形で記録する（`emit_to` は 2 つ目、`…::emit` は 2 つ目、`emit`・`emit_filter` は 1 つ目の引数をイベントとする）
  - (c) 本番の部分は `#[cfg(test)]` の直後の行が `mod tests` で始まる所の前まで
  - 足したテスト: `the_emit_site_scan_records_each_emitting_method_with_its_event_argument`・`the_emit_site_scan_takes_only_the_name_bound_from_tool_progress_emission`
  - `tool_progress` を一時的に `app.emit(EVENT_PROGRESS, &event)` に戻すと `every_emit_site_sends_the_event_listed_for_its_function` が落ちる（left に `("tool_progress", "EVENT_PROGRESS")`）ことを確かめてから戻した
  - RECURRENCE の「限界（F-2）」に、まだ見ないもの（別の関数を通した `emit` など）と、正しい変更でも落ちる側の例を書いた
- **F-RP-3 直した（nit）**: AGENTS.md の check-task-sheet の 1 文を、絞った範囲（作業役の記録が変わったシートだけ）に合わせた。送る・渡す呼び出しの項はそのまま

### 監査の記録

| ラウンド | 監査役 | 判定 | 主な指摘 |
|---|---|---|---|
| R1 | ループ | APPROVE | F-1 [should] 作業役の記録が、メインの訂正（`8ef138a`、AC-5 の手順3）の後も前の文のままだった。重なったときの画面の変化も (a) しか数えていなかった。F-2 [should] ツールの進捗を送る名前が、定数の値のテストでしか守られていなかった。F-3・F-4 [nit] |
| R2 | ループ | APPROVE | F-1〜F-3 は直った（`tool_progress_emission` と `EMIT_SITES`。`EVENT_PROGRESS` に戻すと落ちることを監査役も確かめた） |
| RP R1 | ループ | CHANGES_REQUESTED | F-RP-1 [must] 新しい `check-task-sheet` の規則が、過去のメインのコミット（`20288fd`・`46f3a71`・`5fb37cb`）を base にすると、関係の無いシートで落ちた。F-RP-2 [should] emit の走査が、文字の名前・`emit_to`・途中の `#[cfg(test)]` を見逃した（監査役の赤のテスト3件） |
| RP R2 | ループ | APPROVE | 規則を「作業役の記録が変わったシート」に絞り、走査を広げた。過去のコミットに当て直して、誤った落ち方が無いことと、狙いの形で落ちることを確かめた。メインの判断: 規則は作業役が記録を書いた後に走らせる前提（head = base では必ず通る） |
| PR R1 | PR・CI | APPROVE | CI run 47077690428 は緑（pcv-tauri のテストは 21 → 32 件が走った。警告・skip は main と同じ）。途中のコミットを抜き取りで確かめた（`9c8a7de` だけ clippy が落ち、`f8b9f23` で直る）。S-1 [should] PLAN に F17 が無い → マージで足した。S-2 [should] 設計書の「同時に1つだけ」の文 → F17 に含めた。N-1〜N-3 [nit] |

PR の本文に当たる内容（PL-2 までの例外なので PR は作らない）:

- 変えたこと:
  - Rust: ツールの進捗を専用のイベント `"tool-progress"`（`EVENT_TOOL_PROGRESS`、`ToolProgressEvent`）で送る。値は前の `ConversionProgressEvent::Reading` と同じで、`phase` が無いだけ。名前と中身は `tool_progress_emission` が返す
  - TS: `withToolProgress` は `onToolProgress` だけを、変換の `watchConversionEnd` は `onConversionProgress` だけを聞く
  - 開く処理から `isToolRunning` を消した。`toolLock` はツール同士の排他にだけ使う（行数 17 → 14）
  - 設計書 6 ファイルと ADR-0025 の改訂（RF-3）
- 画面の変化（デスクトップ、推定。動かしていない）: 変換とツールが重なったとき（ツールの実行中に LAS を開いた）だけ変わる
  - (a) 変換の進捗が出るようになる
  - (b) ツールのダイアログに変換の点数が混ざらなくなる
  - (c) 断られるまでの短い間の表示が変わる
  - Web は変わらない（E2E 7 passed）
- 再発防止:
  - `scripts/check-task-sheet.mjs` の `findUnreviewedRecords`
  - `conversion.rs` の `EMIT_SITES` の走査
  - AGENTS.md の2か所
  - RECURRENCE の「## RF-3」
- 範囲の外（PLAN の F17）: 変換を始める側が Rust の枠を確かめずに上書きする。そのため、ツールの実行中に LAS を開くと変換が始まり、ツールが先に終わるとその変換をキャンセルできなくなる。`runTool` の成功で status が ready になり、重なった変換の表示も消える（どれも推定）。RF-3 の前からあり、RF-3 は悪くしない
- 残件:
  - デスクトップの確認（上の所有者の手順 1〜3）
  - nit: emit の走査は、別の関数・別のファイルの `emit` を見ない（RECURRENCE の限界）
- PR 監査の nit（後のタスクで）:
  - `conversion.rs` のテストの、意味の無い文字列の分け書き（`format!("{separator}{}", "emit")` など）
  - 赤のテストの名前の接頭辞 `audit_rf3_r2_red_`
