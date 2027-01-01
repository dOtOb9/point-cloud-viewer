# 再発防止の台帳

`AGENTS.md` の「承認の後の再発防止策」で、タスクごとに作業エージェントが書き、監査役が承認する。
1タスク1節。指摘ごとに「根本原因」と「次から防ぐ仕組み」（人の注意に頼らない物を優先）を書く。

形式:

```
## <タスクID>（<日付>、監査: R<n> で APPROVE、再発防止: <APPROVE の日付>）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
```

---

## TP-1（2026-11-16、監査: R2 で APPROVE、再発防止: R3 で APPROVE 2026-11-16）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 幅 375px でダイアログが点群（押した結果）を隠した | must | 作業エージェントは PC 幅の画面でしか見ておらず、狭い幅は「幅 375px で収まる」と設計で済ませた。テストと CI は DOM の存在しか見ないので、「結果が見えるか」は誰も機械的に見ていなかった | スクリプト: `scripts/ui-shots.mjs` が 375px と 1280px で操作の前後を自動で撮る（手で Playwright を組む手間を無くす）。決まり: AGENTS.md「UI を足す・変えたら、画面を撮って自分の目で見る」（画像のパスと所見を報告に書く）。見た目の判断そのものは自動化できないので、撮る手間を下げて「見る」を必須にした | `scripts/ui-shots.mjs`、AGENTS.md（作業エージェントの決まり） |
| F-2 カーソルズームの式がクラスの中でテスト無し。なのに「確かめた」と書いた。ファイルも 1000 行超からさらに増えた | must | 数式をクラスのメソッドに直接書き、「画面で確かめる」で済ませた。さらに記録の「確かめた」に根拠を求める決まりが無かった。既に大きいファイルに足す抵抗が無かった | テスト: `src/code-limits.test.ts` が、800 行超のファイルの新設と、超えているファイルの増加（BASELINE）で落ちる（`npm test` なので CI も）。決まり: AGENTS.md「『確かめた』には根拠を添える」「数式は純粋な関数に出してテスト」 | `src/code-limits.test.ts`、AGENTS.md。元の誤り（renderer に1行足す）で落ちることを一時的に確かめた（1310 行 > 上限 1309 で失敗） |
| F-3 平行投影のズームで注視点が視線方向へ滑り、往復すると画面が空になりうる | should | 1回のズームだけを考え、「引く→回す→寄る」を重ねた後の不変条件（データが奥行き範囲に入る）を考えなかった。テストも1回の操作しか見ていなかった | テスト: R2 で `projection.test.ts` に往復後の不変条件のテストを置いた（既に入っている）。決まり: AGENTS.md「操作を重ねるものは、往復のあとも成り立つことのテストを置く」。他の操作（パン・回転）への一般化はテストの内容が個別なので、機械的な検査にはしない | `src/renderer/projection.test.ts`（22cc9a7）、AGENTS.md |
| F-4 状態を古い形（`useState` + `useCallback`）で足した（作業中に決まりが ADR-0021 の改訂で変わった） | must（コーディネーターが引き上げ） | 作業の開始時に決まりを読んだきり、途中で CLAUDE.md / ADR が改訂されたことに気づく手段が無かった | 決まり: AGENTS.md「終わる前に、決まりが変わっていないか確かめる」（`git log <開始のコミット>..HEAD -- CLAUDE.md AGENTS.md ADR` を見る）。lint 化は見送り: 「どの状態をどこに置くか」は ADR-0022（TEA）で形が変わる途中で、今ルール化すると次の改訂で壊れるため。TEA の形が固まったら lint 化を再検討する | AGENTS.md |
| F-5 「入力欄にフォーカスがあるか」の判定が4か所に別々にあり、中身が揃っていなかった（SELECT を見るのは新しいものだけ） | must | 既存の3つのうち1つの形をコピーして4つ目を書き、先に共通の関数が無いか探さなかった。判定の中身が揃っていないことを見る仕組みも無かった | テスト: `src/code-limits.test.ts` の「typing target」が、`src/app/typing-target.ts` 以外の非テストコードに、大文字の `"INPUT"`/`"TEXTAREA"`/`"SELECT"`、`isContentEditable`（型宣言を除く）、`instanceof HTML(Input|TextArea|Select)Element` のどれかがあると落ちる（検出は `findTypingTargetCopies`。行をまたぐ形も見つける。小文字は "select" ツールのモード名とぶつかるので見ない。見逃す形: `matches("input, textarea, select")`・`closest(...)`・小文字のタグ名の一覧など。これらは検査では防げず、AGENTS.md の決まり「`isTypingTarget` を呼ぶ」と監査役の差分の確認で防ぐ）。R1 の検査は「tagName と文字列が同じ行」だけを見ていて、元の4つのうち layer-delete-key.ts の形（次の行で比べる）を見逃していた（監査 RP R1 の F-RP-1）。R2 で、その元の形（77aa8e4 の1つ前の layer-delete-key.ts）を一時的に置いて落ちることを確かめ、A・B・C の形を見つけるテストも置いた。決まり: AGENTS.md に1行 | `src/code-limits.test.ts`、AGENTS.md、`src/app/typing-target.ts`（77aa8e4） |
| F-6 ショートカットが [ctx] 依存で付け直し・置き場所が Toolbar | nit | 画面全体のものを部品の中に置いた。一度きりで仕組みにするほどではない | 仕組みにしない（R2 で直した。一度きりの設計判断で、検査にすると誤検出が多い） | — |
| F-7 ラジオの名前が語の途中で折り返す | nit | 狭い幅で見ていなかった（F-1 と同じ） | F-1 のスクリーンショットの決まりで拾う（別の仕組みは作らない） | — |
| F-8 テスト名・コメントが実際（平行は 0.866 倍）と違う | nit | 式を確かめずにコメントを書いた | 仕組みにしない（一度きり。コメントの正しさを機械で見る手段が無い） | — |
| F-9 ツールチップにキー6・7が無い、レイヤーが無いのに 5 が効く、平行で新規レイヤーの距離が透視のまま | nit | ショートカット表（`VIEW_SHORTCUTS`）と表示（ツールチップ）が別々に書かれていた | 仕組みにしない（R2 で直した。ツールチップを表から生成するほどの数ではない。キーが増えるタスクで再検討） | — |
| F-10 点群のレイヤーを消して計測レイヤーだけが残ると、「視点」ボタンはグレーアウトするのに 5 キーで投影が切り替わった（AppShell が `viewer.layers.length > 0` で有効を判定） | nit | 「視点が使える条件」をボタン（`hasPointCloud`）とショートカット（`layers.length > 0`）で別々に書いた。計測レイヤーもレイヤーに数えられることを見落とした | テスト（振る舞い）: 有効の判定を `src/app/view.ts` の `ViewContext.pointCloud`（ストア）に持たせ、`runViewAction`・`showViewPreset`・`fitAllView`・`setProjection` が、点群が無いとき何もしないようにした。`view.test.ts` が「計測レイヤーだけ（pointCloud = false）」のとき投影も視点も変わらないことを確かめる。点群があるかを決める式も `src/app/view.ts` の `hasPointCloudLayer` / `syncViewEnabled` に置き（ボタンの `hasPointCloud` も同じ関数）、`useViewShortcuts.test.tsx`（jsdom）が「計測レイヤーだけ → 5 で変わらない／点群あり → 変わる／レイヤーを消すと止まる」を通す。元の誤りを一時的に戻して確かめた: ①フックの同期呼び出しを消す → 2 件落ちる、②判定を `layers.length > 0` に戻す → view.test.ts と useViewShortcuts.test.tsx で各 2 件落ちる（AppShell が `viewer.layers` 以外を渡す誤りは、AppShell を描く手段が無いので検査していない）（R1 の文字列検査は、`hasPointCloud(` が別の形で書かれても通るので、監査 RP R1 の F-RP-2 で消した） | `hasPointCloud(viewer)` に統一（012c6db）、`src/app/view.ts`・`src/app/view.test.ts`・`src/ui/toolbar/useViewShortcuts.ts` |

## RF-0/1/15（2026-11-16、監査: R2 で APPROVE、再発防止: R2 で APPROVE 2026-11-16）

根本原因は 2 つにまとまる。(A) **検査を別の仕組みに置き換えたとき、前の検査が捕まえていた物を全部捕まえるかを確かめなかった**（F-1・F-2・F-3・F-5・F-6）。
置き換えの受け入れ基準を「新しいルールが、わざとの違反で落ちる」（RF-1 の AC-2）としか書かず、「前の検査が落とした物で落ちなくなる物が無い」を持っていなかった。
(B) **文書に書く事実を、コードを開いて確かめずに、REVIEW の文や記憶から写した**（F-7）。

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 ESLint の `no-restricted-imports` が動的 `import()` を見ず、grep からの置き換えで検査が後退した | must | (A)。`no-restricted-imports` が import 文しか見ないことを知らず、grep が文字列を全部見ていたこと（動的 import・export-from・require も落としていた）を数えなかった | テスト: `src/layer-rules.test.ts` の「everything the old CI greps caught is still caught」。旧 grep が捕まえた形（import・export-from・動的 import・型の import・require・JSX、全部の層とファイル種別）を固定したケース（ファイル全体で 140 ケース）。決まり: AGENTS.md「検査を置き換えるときは、前の検査が捕まえていた形を全部捕まえることをテストで固定」。元の誤り（`ImportExpression` のセレクタを消す）で 15 ケースが落ちることを一時的に確かめ、戻した | `src/layer-rules.test.ts`、`eslint.config.js`（`require()` のセレクタを足した）、AGENTS.md |
| F-2 型の位置の `import("…").X`（TSImportType）を見ない | should | F-1 と同じ（(A)）。TypeScript 固有の import の形を一覧にしなかった | F-1 のテストと、`layerRules()` がパターンを import 文・`import()`・型の `import()`・`require()` の全部に同じ正規表現で展開する作り（パターンを 1 つ足せば全部に効く）。別の仕組みは作らない | 同上 |
| F-3 `RENDERER_CLASS` が拡張子つき（`.ts`・`.js`）を見ない | should | 正規表現を import 文の文字列の見た目だけで書き、tsconfig の `allowImportingTsExtensions` を見なかった | テスト: F-3 のケース（拡張子つき）。設定との食い違いを自動で見る仕組みは作らない（tsconfig の他の設定がルールを変える場合は、その場で足す） | `src/layer-rules.test.ts` |
| F-5 正規化していないパス（`./../x` など）でプラグインのルールをすり抜ける | nit | 「`../` の数」で判定する作りの限界を、書いた時点で数えなかった | lint: 正規化していないパスを `src/app`・`src/plugins` で禁止（`UNNORMALIZED`）。テスト: F-5 のケース。限界（深さ 9 以上、`../state` の index）は `eslint.config.js` と RF-safety-net.md に書いた | `eslint.config.js`、`src/layer-rules.test.ts` |
| F-6 層のルールが `.js`・`.mjs` を見ない（`files` が `ts,tsx` だけ） | nit | 旧 grep は拡張子を問わなかったことに気づかなかった（(A)） | テスト: F-6 のケースと、F-9（生成物の `src/wasm/**` は見ない）。旧 grep の形のテストにも `src/zz.js`・`.mjs` を含めた | `src/layer-rules.test.ts` |
| F-7 文書の事実の誤り: ROADMAP「HTML/SVG」（実際は Canvas 2D と SVG）、`pcv-convert/Cargo.toml` の description（まだ「スパイク」）、記録の「版が動いた」の一覧（`detect-libc` などは動いていない） | nit（監査役の判定。R1 の指摘では should と書かれていた） | (B)。REVIEW の文・記憶から写し、該当のコード（`section-2d.ts` の先頭のコメントなど）・`git diff` を開かなかった。CLAUDE.md の「数値は実際に実行したコマンドの出力から」は数値だけで、機能の説明・一覧には効いていなかった | スクリプト+CI: `scripts/check-doc-paths.mjs`（`npm run check:docs`、CI の `frontend` ジョブ）が ARCHITECTURE.md・ROADMAP.md・CLAUDE.md の中のパスと相対リンクの存在を見る（RP R2 で ROADMAP を足し、テスト `scripts/check-doc-paths.test.ts` で ROADMAP の存在しないパスが落ちることを固定した。許可リストは完全一致だけで、実在するようになったら落ちる）（RF-0 の AC-1 のワンライナーを置き換えた）。決まり: AGENTS.md「文書に書く事実は、書く前にコードを開く／コマンドを実行して確かめ、方法を作業報告に書く」と、作業報告の形式に「文書に書いた事実の確かめ方」の行。**事実の中身（機能の説明・版・数）は機械で見られない**ので、ここは決まりと報告の欄に頼る（弱い仕組みであることを承知で残す） | `scripts/check-doc-paths.mjs`、`package.json`、`ci.yml`、AGENTS.md |

- `npm run check:docs` が落ちることの確認: CLAUDE.md の末尾にわざと存在しないパス（`src/app/not-here.ts`）と相対リンクを足して実行 → 終了コード 1 とその 2 件を表示（確かめて戻した）。現状は `OK`
- 仕組みにしなかったもの: 作業報告の「文書の事実の確かめ方」の中身の真偽（監査役が見る）
- RP R2（監査役の指摘）: F-RP-1 `check:docs` の対象に ROADMAP を足し、AGENTS.md の文に対象のファイルを明記した。F-RP-2 層のルールの `files` に `.jsx`・`.mts`・`.cts` を足した（赤のテスト 4 件が緑）。
  F-RP-3 `NOT_BUILT_YET` を完全一致にし、実在するようになったら落とす。F-RP-4 旧 grep の `[^'"]*state/use[A-Z]` は `../appstate/useX` のような別名のフォルダも捕まえた。
  今の `(^|/)state/use[A-Z]` はフォルダ名が `state` のときだけ捕まえる。**意図した変更**（`appstate` は src/state ではない。誤検出の方が害になる）。
  F-RP-5 `check-doc-paths.mjs` の先頭のコメントに限界（対象の文書、`](./…)` 以外のリンク、`{a,b}` 形のパス）を書いた

## PF-0（2026-11-16、監査: R4 で APPROVE、再発防止: R3 で APPROVE 2026-11-16）

PF-0 は 4 ラウンドかかった。指摘は 3 つの根本原因に集まる: (A) **確かめずに書いた**（計測の読み違い、設計がコードと食い違う）、(B) **数え漏らした**（共有の資源・経路・使い手）、(C) **コーディネーターの部分を書き換えた**。
下の表は指摘ごと、その後に根本原因ごとの掘り下げと、仕組みを入れたあとの検証を書く。

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 出力と合わない数値（CSV の桁区切りで 1 GiB 超が落ちた、最初のノードの時間の取り違え） | must | A1 | サンプラーが桁区切り無しで書く＋CSV を厳密に読む（列数・数値が合わない行はエラー）（スクリプト＋テスト）。Web の計測を道具にし、範囲を道具が出す（スクリプト＋テスト）。表の数値は道具の出力から写す（決まり） | `scripts/bench/sampler.ps1`・`run-native.ps1`・`summarize-samples.mjs`(+test)・`web-first-open.mjs`・`summarize-runs.mjs`(+test)、AGENTS.md |
| R1 F-2 ADR がレンダラの実際（階層固定・無効化の口が無い）を確かめず「レンダラは変えずに」と書いた | must | A2 | ADR の雛形に「依存するコードの確認」（`path:line`・識別子・読んで確かめたこと、3 行以上）を必須にし、参照が実在するかを検査（スクリプト＋CI） | `TaskSheets/ADR-TEMPLATE.md`、`scripts/check-adr.mjs`(+test)、`npm run check:docs`、`.github/workflows/ci.yml` |
| R2 F-12 世代つきキーがレンダラ（AN-1 のフェード・`parentKey`）と合わない／R3 F-19 `key` の使い分けがコードと合わない | must | A2（F-2 と同じ。3 ラウンド続いた） | 同上。加えて、API の形を決める ADR は、その値を使う箇所を全部挙げる（「数えた物」に `rg` の結果）（決まり＋雛形） | 同上 |
| R1 F-3 切り替えの瞬間に点がまばらになる、R2 F-13 点予算が全レイヤー共有で条件が成り立たない | should | B（共有の資源を使う者を全部挙げていない） | 雛形の「数えた物」: 共有の資源は使う者を全部挙げ、コマンドと出力を載せる。ADR-0024 では `selectNodesForLayers` が 1 つの予算を使うことを表に入れた（決まり＋検査は節の有無だけ） | `ADR-TEMPLATE.md`、`check-adr.mjs` |
| R1 F-4 変換の入口を 1 つしか数えなかった、F-5 落ちない仕組みが大きい消費者（NodeCache・変換・Web の変換）に効かない | should | B | 同上（「数えた物」。メモリのように使う者が複数いる資源は、全部を表にする） | 同上 |
| R1 F-6 TEA・プラグインとの整合、F-7 PF-1 の AC に数値の線が無い | should | A2／雛形が無かった | 雛形の「整合の確認」（ADR-0022・0023 を名指しした節が無いと CI が落ちる）と「受け入れ基準の案（数値の線）」（前者は検査、後者は決まり） | `ADR-TEMPLATE.md`、`check-adr.mjs` |
| R2 F-11 作業エージェントがタスクシートの受け入れ基準と記録を消した・書き換えた | must | C | コーディネーターの部分（「記録」節の外）が変わったら落ちるスクリプト。作業の終わりと監査で実行（スクリプト＋テスト＋決まり） | `scripts/check-task-sheet.mjs`(+test)、AGENTS.md |
| R2 F-14 変換のメモリ予算を途中で変えられると仮定した、F-15 PF-1 の範囲と AC の食い違い | should | F-14: A2。F-15: 一度きり | F-14 は「依存するコードの確認」の `writer.rs:759`。F-15 は仕組みにしない（範囲を決める判断の食い違いで、コーディネーターの判断で直った。雛形の「受け入れ基準の案」に範囲を書く欄がある程度） | `ADR-0024`、`ADR-TEMPLATE.md` |

### 根本原因の掘り下げ

**A1 計測の読み違い（F-1）。**
- 起きたこと: サンプラーが `{0:N0}` で書いた値が `1,040` となり、CSV の列が割れた。読む側は `awk -F,` で列の数を確かめず、1 GiB を超えた値を**黙って落とした**（ピークが 974 MiB 以下に見えた）。最初のノードの読み出し時間は、10 枚の 31.8 ms だけを見て「32〜40 ms」と書いた。
- 根本原因は 3 つ。(1) 書く側が文化依存の書式で、読む側が合わない行を捨てた（失敗が静か）。(2) 表の数値を、複数回・複数シナリオの出力から**目で**まとめた。(3) 作業時点で自分の表を出力と突き合わせる手順が無かった。
- 仕組み: (1) は書式を `InvariantCulture`・`F0` に固定し、読む側は列数・数値形式が合わなければ**エラー**（`summarize-samples.mjs`）。(2) は範囲（最小〜最大・回数）を `summarize-runs.mjs` が全回から出す。(3) は AGENTS.md に「表の数値は道具の出力から写す」。
- 限界: 手で打った数値の写し間違い自体は防げない（監査役が出力と突き合わせる）。計測の道具のうち、ネイティブの `convert_timings`・`merge_las_to_copc` の出力の読み取りは今まで通り手でやる。

**A2 設計がコードを確かめずに書かれた（F-2・F-12・F-19、3 ラウンド）。**
- 起きたこと: R1 は「レンダラは変えずに」、R2 は世代つきキー（フェードと `parentKey` に合わない）、R3 は `key` と位置のキーの使い分け（`hierarchyByKey`・選択・`readNode` の全部が `key` を使う）。ラウンドごとに、監査役が**別の箇所**を開いて新しい食い違いを見つけた。
- 根本原因: (1) 設計の文書に「どのコードを読んだか」を書く場所が無く、名前（`parentKey` など）を知っているだけで、その呼び出し元・使い手まで読まなかった。(2) 直すたびに、直した部分だけをコードと突き合わせ、同じ部品の**他の使い手**（今回は `key` の全使用箇所）を調べ直さなかった。(3) 作業エージェントの自己点検が、ADR の文章の整合だけで、コードとの整合ではなかった。
- 仕組み: ADR の雛形に「依存するコードの確認」を**必須の節**にし、`path:line`・識別子の組が実在するかを `scripts/check-adr.mjs` が検査する（CI でも走る）。ファイルが無い・行が無い・識別子が行の近く（20 行以内）に無いと落ちる。
  これで「コードを開かずに名前だけで書く」「コードが動いて参照が古くなる」は捕まる。さらに、API の形（キーなど）を決める ADR は、その値の**全使用箇所**を `数えた物` に `rg` の出力で載せる決まりにした。
- 限界（正直に）: スクリプトは「その箇所を挙げた」ことしか確かめられず、「前提」の欄の文が正しいかは確かめられない。そこは監査役が見る（AGENTS.md の監査の手順に `npm run check:docs` と「前提の欄を、挙げられた箇所と照らす」を足した）。
  ただし R1〜R3 の 3 件はいずれも「挙げるべき箇所を挙げていれば、書いている間に気づけた」種類で、挙げさせる効果は大きいと見ている（推定。次のタスクの指摘の数で確かめる）。

**B 数え漏らし（F-3・F-4・F-5・F-13）。** 「経路は 1 つ」「メモリの使い手は下見だけ」「点予算は下見と COPC で別」は、いずれも**全体を数えずに**書いた。仕組み: 雛形の「数えた物」（数えたコマンドと出力、または「なし」。空だと CI が落ちる）。数え方の正しさは検査できない（決まり）。

**C 受け入れ基準の書き換え（F-11）。**
- 起きたこと: R2 でタスクシートの記録を直すとき、ファイルを「見出しから見出しまで」文字列で切って組み直し、その範囲に入っていたコーディネーターの AC-4・「### PF-1 以降」・「## 記録」を消して、AC-4 を設計の要約に置き換えた。
- 根本原因: (1) コーディネーターの文と作業エージェントの記録が**同じファイル**にあり、編集の道具（文字列で切る）が境界を知らなかった。(2) 編集のあと、`git diff` の**削除側**を見て確かめなかった。(3) AGENTS.md に「受け入れ基準を緩めない」はあったが、「書き換えない」とそれを機械で見る手段が無かった。
- 仕組み: `scripts/check-task-sheet.mjs <ループ開始前のコミット>`: 「記録」節の外の行が 1 行でも変わる・足される・消えると落ちる。作業の終わりと監査で実行し、出力を作業報告に貼る（AGENTS.md）。

### 仕組みが本当に捕まえるかの確認（元の誤りを戻して実行した）

- `node scripts/check-task-sheet.mjs 3bfc36d a5626f4`（問題の a5626f4 と、コーディネーターの原本）→ **exit 1**。「AC-4 が変わった」「### PF-1 以降 が消えた」「## 記録 が消えた」「記録の外に行が足された」と出る。同じコマンドを今の HEAD に対して実行 → exit 0（84 ファイル OK）
- `node scripts/check-adr.mjs TaskSheets/ADR-0024-progressive-open.md` を、「依存するコードの確認」を足す前の ADR-0024 に実行 → exit 1（3 つの節が無い）。足したあと → OK。`check-adr.test.mjs` で、存在しないファイル・範囲外の行・行の近くに無い識別子（例: `hierarchyByKey` を `parentKey` の行に結びつける）を落とすことを確かめた
- `summarize-samples.test.mjs`: 初版の誤り（`5.2,1,319,8,271.6` のような桁区切りの行）が「5 columns, expected 4」で落ちることを確かめた。サンプラーを実際に動かして、新しい CSV が桁区切り無しで、厳密な読み手を通ることも確かめた（3 行、ピーク 3 MiB のテスト用の短い実行）
- `npx vitest run scripts`（C:\ の大文字のパスから）: 4 ファイル 17 テスト緑。`npx eslint scripts/...` 警告なし。`npm run check:docs` OK
- `web-first-open.mjs` は、パスを引数・環境変数にして道具に直したあと、autzen の COPC で 1 回動かして結果（`outcome: settled`）が出ることを確かめた。P コアへの固定は、道具を起動する側（PowerShell で `ProcessorAffinity`）の責任で、この 1 回は固定していない（スクリプトの先頭コメントに書いた）

### 仕組みにしなかったもの

- F-15（PF-1 の範囲と AC の食い違い）: 範囲を決めるのはコーディネーターの判断で、一度きりの調整だった
- 「前提の欄の文の正しさ」: 機械では確かめられない。監査役の手順に足すだけにした

### PF-0-RP R2 での直し（監査 F-1・F-2・F-4〜F-6）

- `check-task-sheet`: 記録の節を「見出しに『記録』を含む節」にし（どのレベルでも。TP の「### 実装の記録 R1」の形を通す）、条件を「コーディネーターの行が、記録の外に全部残っている」にした（記録の見出しを AC の前に差し込んで飲み込ませても、AC が消えた扱いで落ちる）。
  `ee5ecb0→85932de`・`9a312db→3bfc36d`・`85932de→3bfc36d`・`ee5ecb0→3bfc36d` は exit 0（誤検出が消えた）、`3bfc36d→a5626f4` は引き続き exit 1。base はループ開始前のコミットで、コーディネーターがループ中に AC を直したら、その後のコミットにする（AGENTS.md）
- `check-adr`: 識別子は単語の境界で一致・3 文字以上・汎用語（`key`・`if` など）は不可、「前提」が空なら落とす。行の近さ（20 行以内）は、ADR が「提案」の間か、`--base` 以降に変わった時だけ見る。それ以外はファイルにその識別子が在ることだけ（関係ない PR が、採択済みの ADR で落ちない）
- 計測: `summarize-runs` が `.mem.csv` から `peak_private_mib` も出す（厳密な読み手を通す。PF-0 の元の CSV（桁区切りあり）を読ませると「5 columns, expected 4」で落ちることを確かめた）。`run-native.ps1` の affinity の遅れと `web-first-open.mjs` のポートのコメントを直した

### PF-0-RP R3 での直し（監査 F-7〜F-10）

- `check-task-sheet`（F-7）: 記録の外に足された**空でない行は全部**問題にする（「記録」を含む見出しの行だけ例外）。AC の下に「ただし Web と Android は対象外」と足す、記録の外に「## 補足」を足す、は落ちる。
  base の行が head の中で同じ順に並ぶことも見る（AC-3 と AC-4 の入れ替えは落ちる）。水平線（`---`）は区切りなので無視する（TP-1 のシートは、記録を `---` の前に挿入するので、`---` が記録に飲み込まれて順の検査が誤って落ちた。実際の履歴 `ee5ecb0→85932de` で確かめて直した）。
  テストを 4 つ足した。履歴の確認: `ee5ecb0→85932de`・`ee5ecb0→3bfc36d`・`9a312db→3bfc36d`・`85932de→3bfc36d`・`3bfc36d→HEAD` は exit 0、`3bfc36d→a5626f4` は exit 1
- `check-adr`（F-8・F-9）: 汎用語の一覧に TypeScript と Rust の予約語・標準の型（`private`・`readonly`・`interface`・`Promise`・`Result`・`Option`・`Self` など）を入れた。さらに、識別子が引いたファイルの中で**宣言か定義**（`function/const/class/fn/struct … 名前`、`名前(`、`名前:`、`名前 =`）されていることを求める（コメントに書かれているだけの語は落ちる）。文言は「キーワードか汎用語」「3 文字未満」に分けた
- **限界（正直に）**: これらの検査は、ADR が「コードを開いて名前を挙げた」ことを確かめるだけで、本気でごまかす人（宣言のある別の名前を挙げる、AC の意味を変えずに書き足す、など）は止められない。目的は「コードを開かせる」「コーディネーターの部分を黙って変えさせない」ことで、「前提」の欄の正しさと AC の意味は監査役が見る
- CI の `check:docs`（F-10）は今は `--base` 無しで走る。採択済みの ADR を PR で書き換えたときの厳しい検査（行の近さ）を CI で効かせるには、PR の base の sha を `--base` に渡す。これは本流との統合のときに決める

## TP-1-CI（2026-11-17、PR・CI の監査 trendpoint-parity-PR R1 の F-2）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| CI の rust ジョブが `cargo fmt --check` で落ちた（run 43932290047。Rust の example の整形）。ループの中では誰も気づかなかった | should | 作業役の「終わる前に必ず」の一覧に `cargo fmt` が無く、ループの監査役も Rust を触った差分で fmt を走らせなかった。CI が見るものと手元で走らせるものが別々に書かれていて、差が出ても気づく手段が無かった。決まりを後から AGENTS.md に足した（867e58a）だけでは、人の注意に頼ったまま | スクリプト: `npm run check:all`（`scripts/check-all.mjs`）。typecheck・lint・check:circular・check:docs・vitest・`cargo fmt --all -- --check`・vendor の fmt を1つ落ちても最後まで走らせ、OK / FAILED の一覧を出す（Windows では作業ディレクトリのドライブ名を大文字にして vitest の失敗も避ける）。決まり: AGENTS.md の作業役の「終わる前に必ず」を check:all に置き換え、一覧を作業報告に貼る形にした。元の誤り（Rust の example `compare_copc_nodes.rs` に整形の崩れた行を一時的に足す）で `check:all` が `FAILED cargo fmt (workspace)` を出すことを確かめた（その後 `git checkout` で戻した）。限界: wasm・e2e・tauri のビルドは CI だけ（時間と環境が要るため）。clippy（`cargo clippy --workspace --all-targets -- -D warnings`）も check:all に足した（PR 監査 R2-F-2） | `scripts/check-all.mjs`、`package.json`、AGENTS.md |
| 判定を共有する関数の直しで、Delete（確認なしでレイヤーを消す）の安全が黙って外れた（PR 監査 R2 F-1）。R1 の直しで気づかなかった | must | 「視点のキーがラジオで効かない」を直すために共有の `isTypingTarget` を変え、同じ関数を使う他の使い手（Delete・計測の Enter/Esc）の数と、その向き（壊れて困る側）を数えなかった。破壊的なキーと害のないキーでは、安全な側が逆 | テスト: `layer-delete-key.test.ts` の「チェックボックス・ラジオ・スライダーでも消さない」と、`code-limits.test.ts` の「どのキーがどちらの判定を使うか」（破壊的な3か所は `isFormControl`、視点は `isTypingTarget`）。決まり: 「どちらをいつ使うか」は AGENTS.md の作業役の決まり（「入力欄にフォーカスがあるか」の行）に書く（当初は `typing-target.ts` の冒頭コメントに書いたが、コードにコメントを書かない決まり（CM-0）で消えるため、2026-11-18 に AGENTS.md へ移した。CM-0 の PR 監査 R1 F-3）。共有の関数を変えるときは、その関数の使い手を全部数えて報告に書く（AGENTS.md の確認に足した） | `src/app/typing-target.ts`、`src/ui/layers/layer-delete-key.ts`、`src/state/useMeasureTool.ts`、`src/state/useLayerTool.ts` |

## CM-0（2026-11-17、監査: R1 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-17）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 コメントの検査が WGSL のコメントを見ていない（シェーダーは TS のテンプレート文字列の中にあり、AC-2 の「文字列の中の `//` は数えない」に当たる） | should | 検査の対象を「ファイルの拡張子」で決め、CLAUDE.md の決まりが挙げる言語（Rust・TypeScript・WGSL・スクリプト・設定）と一つずつ突き合わせなかった。WGSL は独立したファイルでなく TS の文字列の中にあるので、拡張子でも字句でも見えない場所にあった。作業役は R1 で取りこぼし（138 行）を数えて記録に書いたが、検査の穴としては残した | テスト＋スクリプト: `.wgsl` を `scripts/check-comments.mjs` の対象の拡張子に足し（`LEXED_LIKE_RUST`）、`check-comments.test.mjs` の `check-comments: WGSL` で数え方を固定した。メインの決定で、CM-1 がシェーダーを `src/renderer/shaders/*.wgsl` に出して `?raw` で import するので、その時点で WGSL のコメントは `npm run check:comments`（check:all と CI の frontend）に入る。直す前の版に戻すと WGSL のテストが落ちることを確かめた。限界: シェーダーを TS の文字列の中に書き戻すと、また見えなくなる。CM-1 への申し送り: シェーダーを出し終えたら、`.ts`/`.tsx` に `/* wgsl */` の印が残っていたら `src/code-limits.test.ts` で落とす（今は `git grep -l "/\* wgsl \*/" -- '*.ts' '*.tsx'` で `src/renderer/` の 5 ファイル: depth-pick・edl・gpu-resources・ground-grid・sky。CM-1 で出した後に置く）。`depth-pick.ts` は行頭が `//` の行の取りこぼしに出なかったが、シェーダーを持つので CM-1 の範囲に入る。AGENTS.md の決まりは足さない（拡張子を足したことで、今ある言語は全部検査に入るため） | `scripts/check-comments.mjs`・`scripts/check-comments.test.mjs`（44d525a） |
| F-2 `// SAFETY:` の次の行がコメントでも、`unsafe` の語があれば許した | nit | 「次の空でない行に `unsafe` がある」を文字列で見て、それがコードかを見なかった | 仕組みにしない（直してテストを置いた: e217dbc。一度きりの判定の甘さで、同じ種類の誤りを捕まえる一般の仕組みは無い） | — |
| F-3 Rust の行コメントの本文の先頭に CRLF の `\r` が残った | nit | Windows の作業コピーが CRLF なのに、テストのケースを LF だけで書いた | 仕組みにしない（直してテストを置いた: f04dc00。出力の見た目だけで、数は変わらない） | — |
| F-4 `git mv` すると新しいパスが上限 0 で落ちる | nit | 決まりどおりの動き（上限はパスごと）。付け替えの手順が書かれていなかった | 仕組みにしない（検査が付け替えを推し量ると、別のファイルへのコメントの持ち込みも通ってしまう）。CM-0 のシートの記録に「名前を変えたら baseline のキーを手で付け替える」と書いた（08605d2）。検査は古いパスに「remove the entry」、新しいパスに上限 0 の超過を出すので、何をすればよいかは出力から分かる | `TaskSheets/CM-0-no-comments.md` |

## CM-2（2026-11-18、監査: R1 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-18）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 `opfs.ts` の `attempt`・`attemptSync` の名前から「失敗を捨てる」ことが読めず、誰も使わない boolean を返していた | should | コメントを消して空になった `catch` を ESLint の `no-empty` が落とし、それを通すための関数を「どう動くか（試す）」で名付けた。消したコメント（「実害なし」「後始末は続ける」）が言っていたのは「失敗を捨てる」ことで、その結果を名前にしなかった。戻り値は「いつか使うかも」で付け、使い手を数えなかった（CM-0 の「名前に移す」は、何を名前にするかまでは言っていない） | 決まり: AGENTS.md の作業役の決まりに「コメントを名前に移すときは、何をするかより何が起きるかを名前にし、使い手のいない戻り値を作らない」を足した（例に `ignoreFailure` と、採らない `attempt`）。CM-1・3〜5 もコメントを消すと同じ空の `catch` に当たるので、そこで効く。lint・テストにしない理由: 「名前が意図を表すか」は機械で判定できず、「戻り値を誰も使わない」も、typescript-eslint に関数の戻り値の未使用を見るルールが無い（`no-unused-vars` は変数だけ。呼び出しの式文として捨てられる戻り値は見ない）。直した後: `ignoreFailure`・`ignoreFailureSync`（`Promise<void>`・`void`） | AGENTS.md、`src/datasource/opfs.ts`（6613450） |
| F-2 `SIZE_OF_A_DIR_IN_USE_BY_ANOTHER_TAB` がどんな失敗でも 0 になるのに、理由の 1 つだけを名前にしていた | nit | 仕組みにしない。F-1 と同じ根本原因（何が起きるかでなく、消したコメントが挙げた原因の 1 つを名前にした）なので、F-1 の決まりで足りる | — |
| F-3 表に `openFiles`・`reportPreparing` の理由が無かった | nit | 仕組みにしない。1,207 個のコメントから「なぜ」を選ぶ判断の漏れで、機械で拾えない。監査役が消したコメントと表を突き合わせて見つけられた | — |
| F-4 先頭の BOM が 3 ファイルで消えた | nit | 仕組みにしない。一時的なスクリプト（コミットしていない）の `trim()` が BOM も空白として扱った。BOM は動作に影響せず、そのスクリプトは使い回さない | — |

## CM-5（2026-11-18、監査: R1 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-19）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 テストの小さいメモリ予算（64 KiB・256 KiB）の理由（octree をディスク上で分けさせる。既定ではメモリの中で終わる。ADR-0019）を消し、名前に移さなかった | should | 3,237 個を一時的なスクリプトでまとめて消し、「なぜ」を探すのを、`src/` の行の中のコメント（`///`・`//!` を除く）をキーワード（「ため」「実測」「ADR」など）で grep した結果だけに絞った。テスト（`tests/`・`mod tests`）を見る対象から外したので、**テストの数値の理由**を見落とした。数値の理由は「理由の語」を含まない文（"A small memory budget makes the octree split on disk"）で書かれていることが多く、キーワードでは拾えない | スクリプト＋テスト: `scripts/removed-comments-near-literals.mjs <base> <パス…>`。base にあって今は無いコメントのうち、すぐ後（8 行以内）か同じ行に、名前の無い数値（0・1・2 以外）か 3 文字以下の文字列が**変わらずに残っている**ものを、行ごとに1件で出す。`removed-comments-near-literals.test.mjs` の 7 ケース（F-1・F-2 の形を含む）で固定した。元の誤り（付け替え前の R1 の `97a507b`。付け替え後は `e357ec0`）に当てると、F-1 の 3 か所（`import/convert.rs:232`・`tests/streaming_conversion.rs:476`・`tests/import_merge_memory_is_bounded.rs:112`）と F-2（`src-tauri/src/lib.rs:227` の `"*"`）が出ることを確かめた（R1 の全体で 193 件）。決まり: AGENTS.md の作業役の決まりに「CM タスクでは終わる前にこれを実行し、出た行ごとに名前にするか判断し、件数と名前にしなかった理由を持つ値を報告に書く」を足した。CM-1〜CM-4 も同じ base（ループ開始前のコミット）と自分の範囲で使える（TS・JS・WGSL も読む） | `scripts/removed-comments-near-literals.mjs`・`.test.mjs`、AGENTS.md |
| F-2 `pcv://` の応答の `Access-Control-Allow-Origin: *` の理由（開発中は devUrl `http://localhost:1420` から fetch するのでオリジンが違い、無いと "Failed to fetch"）をどこにも残さなかった | should | F-1 と同じ（関数の上の `///` は、キーワードの grep の前に `///` を除いていたので見なかった）。加えて、**本番では見えない開発時だけの理由**は、テストも本番の動きも落ちないので、消しても何も赤くならない | 上と同じスクリプトが `"*"` を出す。直しでは、関数 `allow_fetch_from_dev_server_origin` に出し、テスト `every_pcv_response_allows_fetch_from_the_dev_server_origin` で4つの応答が全部ヘッダを持つことを確かめる（ヘッダを消すと落ちる。理由は関数の名前と CM-5 のシートの表にある） | `src-tauri/src/lib.rs`（9ce7be9） |
| 構成の負債: `PROGRESS_REPORT_STRIDE` を `import/convert.rs` と `streaming.rs` の2か所で持ち、「同じ値」のコメントが消えた | should | 「同じ値を持つ」というコメントが2つの定義をつないでいたのに、コメントを消すときに2つを1つにまとめなかった。同じ形の `READ_BATCH_SIZE`（`streaming.rs`・`merge.rs`・`import/las.rs`）も同じだった | 直した（4410008、`READ_BATCH_SIZE` も1つに: 0696974）。仕組みにはしない: 「同じ名前・同じ値の定数が複数ある」を機械で見ると、examples（クレートの外から `pub(crate)` を使えない）やテストの意図的な複製も当たり、判断が要る。上のスクリプトは、消えたコメントの後に残った数値として、この形（`const READ_BATCH_SIZE: u64 = 1024 * 1024;` の3か所）も出したので、見落としは同じ仕組みで捕まる | `crates/pcv-convert/src/streaming.rs` ほか |
| F-3・F-4（nit） | nit | F-3 は同じ値 0 の定数を別の意味の欄に流用した。F-4 は2つ並んだ `unsafe` の1つ目の前だけに `// SAFETY:` を置いた | 仕組みにしない（直した: 2131c14・177954c）。F-4 の形は `clippy::undocumented_unsafe_blocks`（pedantic でなく restriction）で捕まえられるが、`vendor/` を除いて有効にする設定と、既存の `unsafe` の全部への適用が要り、CM-4 の範囲（`pcv-wasm`）にも及ぶので、ここでは入れない | — |

### 限界と、仕組みを当てた結果

- スクリプトは「数値・短い文字列の近くのコメント」しか見ない。数値を持たない理由（「`File::try_clone` はシーク位置を共有するので開き直す」のような、手順の理由）は出ない。その種類は R1 で `src/` の行の中のコメントを読んで表に書いた分に頼っている
- 出る件数は多い（CM-5 の今で 186 件。大半はテストのデータ）。出た行を全部直す必要は無く、「理由を持つ値か」を1件ずつ見る道具。見た結果、CM-5 では `READ_BATCH_SIZE` の3か所の重複（1つにまとめた）、PLY の `257`（`U8_TO_U16_FULL_RANGE_FACTOR` にした）、`MAX_BINARY_COMPRESSED_UNCOMPRESSED_BYTES`・`RASTER_MAX_CELLS_DESKTOP`・`default_pool_size` の `4`（シートの表に足した）を直した

## CM-1（2026-11-19、監査: R2 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-19）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `points.wgsl` に空行が 2 行続いた（`${ELEVATION_INTENSITY_RAMP_WGSL_SRC}` の行を消した跡。AC-3） | must | 空行の跡を消す処理を、コメントを消した場所にだけ掛け、テンプレートの値を抜いた場所（同じ「行を消した跡」）には掛けなかった。手で見た「空行の跡」の検査（awk）も `src/renderer/*.ts` だけで、新しく作った `.wgsl` を対象に入れなかった。lint・整形の道具は `.wgsl` を見ないので、どの検査にも掛からなかった | テスト: `src/renderer/shaders/shaders.test.ts`「no shader file keeps two blank lines in a row where a comment or a template value was removed」（監査役の赤のテスト。`shaders/*.wgsl` を全部読み、5 ファイルあることも確かめる）。R1 の `points.wgsl` に戻すと落ちることを確かめた（R2 の記録）。限界: TS の空行は見ない（TS は lint と、行数に頼る） | 718fe21 |
| R1 F-2 `device.lost` の `.catch(() => {\n})` が空のまま残り、捨てる理由（reject しない）が消えた | should | コメントだけが中身だったブロックを、機械的に消した後に「中身が空になった所」を探さなかった。CM-2 で同じ形が出て決まり（AGENTS.md の「何が起きるか」を名前に）が入ったが、CM-1 は並行していて知らなかった | 決まり: CM-2 が足した AGENTS.md の行（空の `catch` は「何が起きるか」の名前の関数に）。CM-1 は `ignoreRejection` にした（RP で `ignoreBecauseDeviceLostNeverRejects` から改名）。lint（`@typescript-eslint/no-empty-function`）は入れない: 名前の付いた空の関数そのもの（`ignoreRejection`）も落とすので、決まりで足りる形を lint で禁じることになるため | `src/renderer/gpu-resources.ts`（718fe21・RP） |
| R1 F-3・R2 F-7 理由を文にした長い名前（`YELLOW_SO_GREEN_TO_RED_IS_NOT_MUDDY`・`MIN_CONCURRENCY_SO_FEW_CORES_DO_NOT_SERIALIZE`・`UP_TOO_CLOSE_TO_Z_FOR_A_Z_SEED`・`UP_IS_AN_AXIS`・`CONCURRENCY_MEASURED_IN_ADR_0007`）。CM-3 でも同じ傾向（`layerPanelStartsOpenExceptOnANarrowScreenWhereTheDrawerWouldCoverThePoints` など） | should / nit | CM-0 の「なぜの移し方」が「1. 名前にする」を先頭に置き、例も `// wasm32 is single-threaded` → `WASM32_IS_SINGLE_THREADED` と、理由の文をそのまま名前にする形だった。そのため「理由を消さずに残す」ことを名前で果たそうとし、「それが何か」を表す名前と「なぜか」を書く表を分けなかった。表という置き場があるのに、名前と表の役割分担が決まりに無かった | 決まり: AGENTS.md の作業役の決まりに「名前は『それが何か』（値の意味・単位）だけ、『なぜ』は表」と、文の形の名前の目印（`_SO_`・`_FOR_A_`・`_IS_AN_`・`Because`・`_MEASURED_IN_…`）と例を足した。仕組み（機械）にしない理由: CM-1 の時点の `src/` で 5 語以上の名前は 49 個あり、文の形はそのうち 4 個（`git grep -ohE` で数えた）。残り 45 個（`DESKTOP_POINT_CACHE_MEMORY_BUDGET_BYTES`・`estimatePointCountForLasFile` など）は単位や対象を並べた普通の名前で、長さの上限は誤検知の方が多い。接続詞の一覧で見る案も、`is`・`for`・`to` は普通の名前（`isTypingTarget`・`waitFor…`・`toScreen…`）に多く、4 語の `UP_IS_AN_AXIS` も長さでは捕まらない。監査役が差分の新しい名前を見る（決まりの行を根拠に指摘できる） | AGENTS.md（作業役の決まり）、改名は RP のコミット |

- CM-0 のシート（例外・「なぜ」の移し方）の「1. 名前にする」の例が文の形のままなのは、CM-0 のメインの部分（記録の外）で、作業役は変えられない。CM-2〜5 がまだ動いているなら、メインがその例を直すか、AGENTS.md の新しい行を指すことを勧める

## CM-3（2026-11-19、監査: R2 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-19）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 コードから読めない「なぜ」が移されずに消えた（`sectionAxes` が Rust と同じ組み立て、レイヤーパネルの初期の開閉と E2E、portal の理由、型の再エクスポート、`converting` に進捗を入れない理由（R5）、断面の地表線を元のレイヤーから計算する理由、レンダースケールの決め打ち） | must | 作業役は、消す前の全コメント（約 3,000 行）を一度通して読み、「大事な理由」を自分の判断で選んで表に移した。読む量に対して、消した1件ずつに「移し先」を付ける手順も一覧も無く、注意だけに頼った。選ぶ基準も「外部の不具合・測った値」（CM-0 の例）に寄り、手順の理由（なぜこの順か、なぜ状態に入れないか、なぜこの組み立てか）を落とした。CM-5 の道具（`removed-comments-near-literals.mjs`）は消したコメントの近くに残った名前の無い数値を出すので、数値の無い手順の理由は拾えない | スクリプト＋テスト＋決まり: `scripts/removed-comment-reasons.mjs <base> <パス…>` が、base にあって今は無いコメントのうち理由の語（because・so that・never・must・not in・twin・same as・ため・ので・と同じ・に合わせ・避け・未検証・実測 など）を含むものを `ファイル:行` で全部出す（コードは `check-comments.mjs` と同じ字句解析、yml・toml・ps1・.gitattributes は `#` の行）。AGENTS.md の作業役の決まりに「コメントを消すときは、この一覧の各行の移し先を確かめ、件数を作業報告に書く」を足した。テスト `removed-comment-reasons.test.mjs` が F-1 の文の形を固定する。確かめたこと: d05c858 と今の src/app・src/state・src/ui で 207 件を出し、F-1 の7件（`section-3d.ts:3`・`AppShell.tsx:62`・`LayerActions.tsx:11`・`LayerContextMenu.tsx:13`・`useCopcViewer.ts:17`・`open-files.ts:42`・`:50`・`point-cloud-tools.ts:182`・`layers.ts:35`・`RenderScaleDialog.tsx:4`）が全部一覧に入る（最初の語の一覧では `section-3d.ts:3`（twin）と `open-files.ts:50`（Not in）が漏れたので語を足した）。限界: 理由の語を含まない理由は拾えない。一覧は「移し先があるか」までは見ない（表の行とコメントを機械で突き合わせると、言い換えた行を誤って落とすため）。作業報告の件数と表を監査役が抜き取りで見る | `scripts/removed-comment-reasons.mjs`・`.test.mjs`、`AGENTS.md`（作業役の決まり） |
| R1 F-2 消したコメントを指す文書が残った（`docs/book/src/frontend/state.md` の「各 hook の先頭のコメントを読めば」、ADR-0016 の「`ci.yml` の `rust` ジョブのコメント」） | should | CM-0 の範囲の表は文書（`docs/`・`TaskSheets/`）を対象外にし、コメントを消す側が「そのコメントを指す文書」を探す手順が無かった。`check-doc-paths.mjs` はパスの実在しか見ないので、パスは残ったまま中のコメントが無くなっても通る | スクリプト＋テスト＋決まり: 同じ道具の `--docs` が、設計書・ADR・ARCHITECTURE・CLAUDE・AGENTS のうち「コメント」とコードのファイル名（または冒頭・先頭・モジュール）を同じ行に書いている行を出す。上と同じ決まりで件数を作業報告に書く。確かめたこと: d05c858 の state.md の 79・119 行目と ADR-0016 の 37 行目を出す（テスト `finds the lines of CM-3 R1 F-2`、ADR-0016 は d05c858 版を読んで確かめた）。今は 17 行を出し、残りは CM-1・CM-2・CM-4・CM-5 の範囲のコメントを指す ADR-0007・0008・0010・0012・`docs/book/src/rust/pcv-convert.md:151` など。限界: 一覧で、CI では落とさない（今落とすと他の CM の範囲で全部赤になる。全部の CM が終わって 0 件になったら CI に入れるかをメインが決める） | 同上 |
| R2 F-4 理由まで入れた長い名前（`layerPanelStartsOpenExceptOnANarrowScreenWhereTheDrawerWouldCoverThePoints` など 17 個） | should | CM-0 の「なぜは名前に」を、理由の文をそのまま名前に入れることだと読んだ。名前に入れるのは「それが何か」で、「なぜ」は表、という区別が決まりに無かった。CM-1 でも同じ形が出ている | 決まり: CM-1 の作業役が AGENTS.md の作業役の決まりに足す「名前は『それが何か』（値の意味・単位）だけ、『なぜ』はタスクシートの表」に任せる（同じ趣旨の行を二重に足さない）。CM-3 では 17 個を短い名前にし、表の各行に理由があることを確かめた（4d3afc2）。採らなかった案: 識別子の長さを `src/code-limits.test.ts` で上限（例 40 文字）にする。今の最長は `DESKTOP_POINT_CACHE_MEMORY_BUDGET_BYTES`（39 文字、`git grep -o -E '\b[A-Za-z_][A-Za-z0-9_]{34,}\b'` で数えた）で、長さだけでは「理由が入っているか」を見分けられず、CM-1 の決まりと監査の目で足りると判断した | CM-1 の AGENTS.md の行（main に入った AGENTS.md の作業役の決まり）、4d3afc2 |

### CM-3-RP R2 での直し（監査 F-RP-1〜F-RP-4）

- F-RP-1（should）: 理由の語が F-1 の例に寄っていて、CM-3 が自分で表に移した `src/state/measure.ts` の2文（To keep precision … / so squares do not get huge）を出さなかった。語に `so`・`to keep`・`in order to`・`why`・`ように` を足し、続いた `//` の行を1つのコメントとして読むようにした（理由が2行に分かれても拾う）。出力の行番号は、コメントのうち理由の語がある最初の行。テスト「finds reasons outside the F-1 examples too」「reads consecutive // lines as one comment」で、F-1 以外の文での再現を固定した。d05c858→c718aff（付け替え前の 874a964） で 226 件を出し、`measure.ts:5`・`:76` と F-1 の箇所が入る（同じコメントの塊の中の `useCopcViewer.ts:17` は、塊の最初の理由の行 `:14` として出る）
- F-RP-2（nit）: `--head <ref>` を足し、作業コピー以外のコミットにも当てられるようにした
- F-RP-3（nit）: `--docs` が AGENTS.md の自分の決まりの行を出していたので、`removed-comment-reasons` を含む行を除いた（テストのケースを足した）。今は 17 行
- F-RP-4（nit、CM-3 のコード）: `playwright.config.ts` の `REUSE_EXISTING_SERVER` は設定のキーをなぞっただけだったので、リテラルの `false` に戻した（理由は CM-3 のシートの表）

## CM-4（2026-11-19、監査: R1 で APPROVE、再発防止: RP R1 で APPROVE 2026-11-19）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 シートに書いた wasm の大きさが変わった理由が違った（「panic の行番号などの文字列が縮んだ」と推定。実際の主な原因は、panic の位置に埋め込まれたビルドしたディレクトリの絶対パス 37 か所） | should | 生成物の差の理由を、差の中身（どのバイトが変わったか）を見ずに、変えたこと（行が減った）から推した。「推定（未検証）」と書いたので嘘ではないが、確かめる手段（パスの頭を揃えて比べる・エクスポートとインポートの数を比べる）があったのに使わなかった。生成物にビルドした場所の絶対パスが入るので、worktree が違えば中身が変わることを知らなかった | 注意: 生成物の差の理由を書くときは、差の中身を見てから書く。見ていなければ理由を書かずに「理由は未確認」とだけ書く。仕組みの直し（`--remap-path-prefix` などでパスを入れない）は、メインが別タスクに起こす（構成の負債。CM-4 では直さない）。限界: 機械では見ていない | `TaskSheets/CM-4-remove-comments-pcv-core-wasm.md` の記録の訂正（1314599） |
| F-2 GeoTIFF に書ける EPSG の境界（1..=32766）を `raster/geotiff.rs` では定数にしたが、`crs/mod.rs` の2か所・`crs/describe.rs`・`raster/output.rs` は数値（`(1..=32766)`・`< 32767`）のまま残した | should | コメントを名前に移すとき、いま開いているファイルの数値だけを名前にし、同じ数値・同じ規則がほかのファイルにあるかを `git grep -nw` で探さなかった。境界の書き方が `<= 32766`・`< 32767`・`>= 32767` とばらばらで、同じ規則だと見て取りにくかった | テスト: 規則を関数 `crs::is_geotiff_epsg_code` 1つにして5か所から呼び、境界のテスト `geotiff_epsg_code_is_1_to_32766` と、ほかのファイルに `32766`・`32767` が戻ったら落とす `geotiff_epsg_code_range_is_written_only_in_is_geotiff_epsg_code` を置いた。`raster/output.rs` を元の `code < 32767` に戻すと後者が「raster/output.rs has 32767」で落ちることを確かめ、戻した。決まり（提案、メインが判断）: 数値を定数・関数に切り出すときは、その数値と、±1 した数値を範囲全体で `git grep -nw` し、同じ規則なら1つにする。機械で見られるか: 「同じ規則が複数の場所に数値のまま」は一般には見られない（同じ数値でも別の意味のことが多く、`< 32767` と `<= 32766` のように数値が違っても同じ規則になる）。見つけた規則ごとに、上のような「この数値はここにしか書かない」テストを置くことはできるが、まだ見つけていない規則は守れない | `crates/pcv-core/src/crs/mod.rs`（0451a1c・d814414） |
| F-3 読み違えやすい名前・文や計算を入れた名前（`SYNCHRONOUS_ONLY_IN_A_WORKER: bool = false` を `open_with_async` に渡す、割る数を `MEASURED_ABOUT_90_PERCENT_SO_ASSERT_OVER_HALF`、`CAP_JUST_ABOVE_2004_SQUARED_…` など） | should | 「コメントを名前に移す」を、コメントの文をそのまま名前にすることと取り違えた。その結果、名前が「それが何か」でなく「なぜそうするか」を言い、値（false・2）と名前の意味がずれた。計算を名前に入れたので、値を変えると名前が嘘になる形になった | 決まり: 名前は「それが何か」（値の意味・単位）だけ。「なぜ」と計算はシートの表に書く（CM-1 の再発防止として AGENTS.md に入る予定。CM-4 では AGENTS.md を触っていない）。見直しのコマンドは CM-4 のシートの「CM-4-RP R1」の記録にある。機械で見られるか: 文の形の語（`_SO_`・`_THAT_`・`_GIVING_`・`_BECAUSE_`）を含む新しい名前は、`check-comments` と同じく差分の識別子を字句で数えれば落とせる（今は置いていない。仕様の名前 `PHOTOMETRIC_BLACK_IS_ZERO` やテスト名は除く必要がある）。値と名前の意味のずれ（`false` を「同期」と読ませる）は機械では見られないので、監査役が見る | `crates/pcv-core/**`・`crates/pcv-wasm/**`（f253c34） |

## CM-F1（2026-11-21、監査: R2 で APPROVE、再発防止: RP R2 で APPROVE 2026-11-21）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 「変換・ツールの実行中なので消せません」の文が実際の状態より長く残った（変換が終わって一覧が「無し」になっても残る、閉じて開き直しても残る） | must | 表示の状態を「いつ忘れるか」を設計で決めず、「次に押すまで」にした。受け入れ基準（AC-2）が「出す」ことだけを求めていたので、出す側のテストだけを書き、消える側（開き直し・読み直し・対象が無くなる）を考えなかった。画面の確認も「押す→出る→ロックを離して消す」の一本道だけで、押した後に別の経路で状態が変わる順を撮らなかった | 決まり: AGENTS.md の作業役の決まりに「案内・警告の表示を足すときは『いつ消えるか』を先に決め、消える時ごとにテストを置く（開き直し・読み直し・対象が無くなったとき）」を足した。テスト: `src/app/scratch-cleanup.test.ts` の "forgets the busy notice when the storage page is opened again after the conversion ended"・"forgets the busy notice of a row when the list is refreshed" | 直し: f613f87。決まり: この節と同じコミット |
| R1 F-2 止められた記録のストアをモジュールの最上位で 1 つ作った（`scratchCleanupBlockedByConversion`。ADR-0021「関数は隠れた状態を持たない」から外れ、F-1 の根っこ） | should | `src/app/view.ts` の `export const viewContext = createViewContext()`（モジュールに 1 つの文脈）を手本に読み、同じ形でよいと判断した。ADR-0021 の「ストアは生成関数で作り文脈で渡す」は文書にしか無く、機械で見ていなかった | lint: `eslint.config.js` の `MODULE_STATE_SYNTAX`（`src/app/**` の最上位の `let`・`var` と、最上位の `createStore(...)` の呼び出しを `no-restricted-syntax` で落とす）。`src/layer-rules.test.ts` の "rejects module state in src/app: …"（4 件）と "allows a store created inside a function in src/app, and module state outside src/app" で固定。R1 の形（`git show 2a16563:src/app/scratch-cleanup.ts`）に一時的に戻して `npx eslint src/app/scratch-cleanup.ts` が 17 行目で落ちる（rc=1）ことを確かめ、戻した | 7c07e5f |
| R1 F-3 `onClick={() => void removeScratchDirsUnlessConverting(…)}` で失敗が処理されない reject になり、画面に何も出なかった | nit | もとからある `void` で呼ぶ形をそのまま使い、呼んだ関数が投げうるかを見なかった | 仕組みにしない（直した: f613f87。関数の中で受け止めて `reportError` に流す）。`src/ui` の `=> void ` は 20 か所あり、投げるかどうかは呼ぶ関数次第で lint では区別できない（`@typescript-eslint/no-floating-promises` も `void` を許す）。nit で一度きりのため | — |

### 限界

- lint は `createStore` を直接呼ぶ形だけを見る。生成関数をモジュールの最上位で呼ぶ形（`src/app/view.ts:26` の `export const viewContext = createViewContext()`）は落ちない。これは既存の形で、使い手が `src/ui/status/`・`src/ui/shell/`（PL-0 が並行して触る）にあるため、この節では変えていない。ビューアごとに作るかはメインの判断（構成の負債の候補）
- F-1 の「いつ消えるか」は機械で見られない（どの状態が一時的な案内かを lint は知らない）ので決まりにした

### CM-F1-RP R2 での直し（監査 F-1〜F-3）

- F-1（must）: R1 のセレクタは `VariableDeclarator > CallExpression` の直下しか見ず、`createStore(null) as Store<…>`・`{ blocked: createStore(null) }`・`export default createStore(null)`・名前空間の import（`st.createStore`）・`Object.freeze(createStore(null))` ですり抜けた。
  `CallExpression:matches([callee.name="createStore"], [callee.property.name="createStore"]):not(:function CallExpression)`（関数の外のどこでも）に替え、別名の import（`ImportSpecifier[imported.name="createStore"][local.name!="createStore"]`）も落とす。
  監査役の赤のテスト "rejects module state in src/app written another way: …"（4 件）と、足した "rejects module state in src/app hidden behind a call or a rename: …"（`Object.freeze`・別名、2 件）で固定。`npx eslint --stdin --stdin-filename src/app/zz-probe.ts` で上の 6 つの形が rc=1、関数の中の `createStore` が rc=0
- F-2（should）: テストのファイル（`src/app/**/*.test.*`）は `ignores` で外し、層の規則（React・フックの import、JSX）だけを当てる別の設定にした。監査役の赤のテスト "allows a top-level let in a test file in src/app" と、足した "still applies the layer rules to test files in src/app" で固定
- F-3（nit）: 直さない（上の「限界」のとおり、`viewContext` はメインが構成の負債として扱う）
- 残る限界: 最上位のブロック（`{ let x; }`）の中の `let`、`store["createStore"]` の形は見ない（書く理由の無い形で、手間に見合わないため）

## CM-F2（2026-11-21、監査: R1・R2 で APPROVE、再発防止: RP R1 で APPROVE、RP R2）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `check:wasm-paths` が利用者名を大文字・小文字を問わず語の中のどこでも探したので、よくある利用者名（root・node・build・data など）が wasm の普通の文字列に当たり、コンテナや別の PC で走らせると、パスが無いのに落ちる | should | 環境から読む値（`os.userInfo().username`）を使う検査を、今の PC（<利用者名>）と CI（runner）の名前でしか確かめなかった。「名前が wasm に現れない」ことは、その 2 つの名前でしか成り立っていなかった | テスト: `scripts/check-wasm-paths.test.mjs` の "passes when the check runs as a user named %s"。コミットした wasm に、よくある利用者名 24 個（監査の 10 個に、runner・admin・ubuntu・vscode・docker・jenkins・github・cargo・rust・wasm・src・lib・core・std を足した）で検査をかけ、どれも当たらないことを確かめる。決まり: AGENTS.md の作業役の決まりに「環境から読む値を使う検査・コードは、ありそうな別の値でもテストする」を足した | 直し: 7eaeb61（監査役の赤のテストを含む）。仕組み: 4e83c3f、AGENTS.md はこの節と同じコミット |
| R1 F-2 `build-wasm.mjs` の `--help` に「and is the same from any folder」が残った（測って成り立たないと分かり、AC-1 から外した性質） | should | 止まって報告する前に書いた `--help` の文を、メインが AC を直した（9714ca2）後に読み返さなかった。作業の再開を「報告に書いた次の手順」から始め、それより前に書いた物を AC の変更と突き合わせなかった | 決まり: AGENTS.md の作業役の決まりに「AC が途中で直ったら、外した・変えた性質の語で自分の差分を grep し、語と件数を作業報告に書く」を足した。機械の検査にしない理由: 「外した性質」を表す語は AC ごとに違い（今回は "same"・"同じ wasm"・"reproducible"）、どの語を探すかを機械は決められない。差分の grep は作業役が語を選べば 1 行で済む | 直し: d58a693。決まり: この節と同じコミット |
| R2 F-3 `startsInsideRemappedRoot` が、付け替えた根の名前（`/pcv/`・`/cargo/`・`/rustc/`・`/rust/deps/`）がパスの途中にあるだけでも例外にしたので、付け替えていないパス（`/mnt/pcv/someone/…`）の利用者名のフォルダを見逃した | should | F-1 の裏返し。誤って落ちる側（よくある利用者名 24 個）を直すために例外を足したとき、その例外のせいで見逃す側（根の名前が途中に出る、付け替えていないパス）を考えず、テストも誤って落ちる側にしか置かなかった | テスト: 監査役の赤のテスト `audit CM-F2 R2 red`（根の名前 4 つが途中のフォルダにあるパスで、利用者名のフォルダを捕まえる）。決まり: AGENTS.md の「環境から読む値」の行に「誤って落ちるのを避ける例外を足したら、その例外のせいで見逃す側のテストも置く」を足した。直す前のコード（`git show 4e83c3f:scripts/check-wasm-paths.mjs`）に一時的に戻すと、このテストが 4 件落ちることを確かめてから戻した | 直し: 631f4d3。決まり: この行と同じコミット |

- 確かめたこと（F-1 の仕組み）: `scripts/check-wasm-paths.mjs` を R1 の形（`git show 2ced692:scripts/check-wasm-paths.mjs`）に一時的に戻し、`npx vitest run scripts/check-wasm-paths.test.mjs -t "committed wasm"` が 24 件中 17 件で落ちる（root・user・dev・ken・test・build・app・data・node・pcv・cargo・rust・wasm・src・lib・core・std）ことを見てから戻した。
  7eaeb61 の形（フォルダ名として探すが、付け替えた根の中も見る）でも src・lib・core・std・rust の 5 件で落ち、この仕組みを足したときに見つかった（`/pcvendorlazsrc…`、`/rustc/<hash>/library/std/…`、`/rust/deps/…`）。4e83c3f で、付け替えた根と Rust の配布物が付け替えた根（`/rustc/`・`/rust/deps/`）より後ろの利用者名のフォルダは見ないようにした
- 確かめたこと（F-2 の決まりを今回に当てた結果）: `git diff cfcae6a..HEAD -- . ':!TaskSheets' | grep -niE "same from any folder|is the same|reproducib|同じ wasm"` は、AGENTS.md に足した決まりの 1 行だけ（その決まりが例として引く文）。コード・`--help`・設計書には 0 件。TaskSheets の中は、メインの「メインの決定」・AC の直しと、性質を外したことを書いたこの節・シートの記録だけ
- 直さない nit: N-2（消すのに失敗したとき一覧を読み直さない）は CM-F1 からある形で、失敗の後は「更新」で読み直せるため、このタスクでは変えない。N-1（既にある `RUSTFLAGS` を上書き）は直した（fb5aada）
- 限界: 24 個の名前の一覧は人が選んだもの。一覧に無い名前で当たる文字列が wasm に増えることはありうる。そのときは `check:all`・CI が落ち、出力に当たった文字列が出る

## PL-0（2026-11-21、監査: R2 で APPROVE、再発防止: RP R2 で APPROVE 2026-11-21）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 Error Boundary を `Dialog` の中に置いたので、ダイアログの中身が投げるとタイトルだけの空の枠が残った | must | 「描画の例外はそのプラグインの UI だけを消す」を「Boundary で中身を包む」と読み、消える単位（枠ごと）を考えなかった。テストは「ほかが残る・報告される」だけを見て、「投げた UI の跡が残らない」を見ていなかった。描く場所ごとに別の部品で Boundary を置いたので、場所ごとに置き方がずれうる形だった | テスト: `src/ui/plugins/plugin-ui.test.tsx` の "a plugin UI that throws leaves nothing behind, in every place the host draws"。リボン・ステータス・ダイアログのそれぞれで、投げる UI を登録したときの DOM が、何も登録していないときと同じ（枠ごと消える）こと、報告されることを確かめる。「ホストの状態の描く一覧（`shortcuts` 以外のキー）が全部この表にある」も確かめるので、描く場所を足すと、その場所のケースを足すまで落ちる。R1 の形（Boundary を `Dialog` の中、閉じない）に一時的に戻すと "dialogs: the whole frame goes…" が落ちることを確かめた | 7ca3d42（監査役の赤のテストは 226a4ed） |
| R1 F-2 効果の失敗を Msg にして `update` に戻す道で、その Msg への `update` がまた同期で投げる効果を返すと、同期の無限ループで固まる | should | AC-1 の「失敗を Msg として update に戻す」をそのまま作り、「戻した先でまた失敗したら」を考えなかった。失敗の経路を1回分しかテストしていなかった | テスト: `src/app/tea.test.ts` の "reports, instead of feeding back to update, an effect that fails while update handles an effect failure" ほか2件（同期・reject・失敗の Msg の効果が dispatch した普通の Msg）。決まり: AGENTS.md の作業役の決まりに「失敗を処理に戻す道を作ったら、戻した先でまた失敗したときの行き先をテストで固定する」を足した。一般の形（失敗を戻す道を持つ全部の仕組み）を機械で見つけるのは、コードの形が決まっていないので置かない | 22fa25a、475706b（AGENTS.md） |
| R1 F-3 プラグインのプログラムの効果の失敗が `update` にしか行かず、`update` が無視すると誰にも見えない | should | AC-1 の文だけを読み、ADR-0022 の「受け入れの目安」の「効果の例外を黙って捨てない（既存のバナーとログに流す）」と ADR-0023 の「効果の例外はホストが errors.report に流す」をホストの `program` の実装と突き合わせなかった | テスト: `src/core/plugin-host.test.ts` の "reports an effect failure of a plugin program under the plugin's id and still gives the msg to update" ほか2件。仕組み（機械）にしない理由: 「ADR の決まりの文が実装に当てはまっているか」は文の意味の判断で、機械で見られない。下の F-4 の決まり（ADR と違う形にしたら ADR を直す）で、ADR を読み返す場面が作業の中に入る。監査役が ADR の「決まり」と照らす | 039681f |
| R1 F-4 ADR-0022・0023 と実装の API の形が違った（3引数の `createProgram`、`shortcuts.add` の形、`ViewNode`・`IconComponent`、enabled の先送り、Error Boundary のクラス）のに、ADR は直さずタスクシートの記録にだけ書いた | should | ADR は「決まった物」で作業役は触らないものと考え、ずれをタスクシートに書けば足りると判断した。ADR とコードの形を突き合わせる仕組みが無く、ずれは人が両方読まないと見えない | テスト: `src/core/adr-shape.test.ts`。ADR-0023 の「PL-0 の口は …だけ」に並べた名前と、ホストがプラグインに渡す `PluginHost` のキーが同じこと、ADR-0022 の最後の改訂の `Failures`・`createProgram` の宣言の各行が `src/app/tea.ts` にあることを確かめる（そろえるため、`Failures.effectFailed` をメソッドの書き方にした）。ADR の行から `program` を消す・`tea.ts` の宣言を前の形に戻すと、それぞれ落ちることを確かめた。決まり: AGENTS.md に「ADR と違う形で実装したら、同じ作業で ADR の末尾に改訂の節を足す。形が一覧や宣言なら突き合わせるテストを置く」。限界: テストが見るのは宣言と口の名前だけで、文の決まり（「組み込みも同じ API で書く」など）は見ない | fc317e1、475706b（AGENTS.md）、ADR の改訂は 7383a9b |
| R1 F-5 プラグインのショートカットと既存のキー処理（視点の F・1〜7、Delete、Enter・Escape）が同じキーで両方走る | should | ホストはプラグイン同士の重なりだけを見て、まだプラグインになっていない既存のキー処理（`window`・`document` の `keydown`）を数えなかった。移行の途中は「ホストの外にもキーの持ち主がいる」ことを前提にしていなかった | 実装＋テスト: `APP_SHORTCUT_KEYS` を断って報告する（4f1d001）。`src/core/app-shortcut-keys.test.ts` が、視点のキーの一覧とソース中のキーの比較が全部 `APP_SHORTCUT_KEYS` に入っていることを確かめる（下の F-6 で範囲を広げた） | 4f1d001、3083fdf |
| R2 F-6 F-5 のテストの正規表現が `(e\|event\|input).key ===/!== "…"` しか拾わず、`switch (e.key) { case … }`・`e.code`・`[…].includes(e.key)`・分割代入の `key`・別の変数名をすり抜けた | should | 検査を、今のコードにある書き方（`e.key === "…"`）に合わせて書き、キーを名指す書き方を先に全部書き出さなかった。AGENTS.md の「検査を置き換えるときは前の検査が捕まえていた形を全部書き出す」は置き換えのときの決まりで、新しく書く検査には当てていなかった | テスト: キーを扱うファイル（`keydown`・`onKeyDown`・`KeyboardEvent`・`ctrlKey` を含むもの）の一覧を `KEYBOARD_FILES` に固定し、増えたら落ちて人が見る。その中で、どの変数名でも `.key` との比較・逆向きの比較・配列の `includes`・`switch (….key)` の `case` を拾い、名前の付いた一覧・Set でのキーの引き当てと `event.code` は「読めない形」として一覧が空であることを確かめる。拾う形ごとのテスト（"the scanner finds every way a key handler names a key"）を置いた。監査役が挙げた形（`case "Backspace"`・`e.code === "KeyQ"`・`["Home","End"].includes(e.key)`・`const { key } = e; key === "PageUp"`・`ev.key === "Insert"`）を `Dialog.tsx` に、`keydown` を持つ新しいファイルを `src/ui/` に一時的に置くと、ファイルの一覧・キーの一覧・読めない形の3つのテストが落ちることを確かめてから戻した。限界: キーを関数の引数で渡す形（`isKey(e, "X")`）は拾わない。その形のファイルは `KEYBOARD_FILES` に入るので、増えたときに人が見る | 3083fdf |
| R2 N-8（nit） `effectFailed` 自身が投げると `dispatch` の外へ抜ける | nit | 失敗を Msg に変える関数を、失敗しないものとして扱った（F-2 と同じ根: 失敗の経路の中の失敗を考えなかった） | テスト: `tea.test.ts` "reports both errors when effectFailed itself throws, and keeps the program usable"、`plugin-host.test.ts` "reports an effect failure once, and the error of an effectFailed that throws, under the plugin's id"。F-2 の決まりが同じ形を指す | dcce8fc |

- R1 の nit（N-1 報告の文を `new Error` で包む、N-3 購読者の例外、N-5 描き方の不揃い）は R2 で直した。一度きりの形で、仕組みにはしない（N-5 は F-1 のテストが全部の描き場所を同じ形で見るので、ずれは同じテストで出る）
- R2 の N-7（`DialogSpec` に閉じたことの通知が無い）は直していない。使い手（自分のダイアログの開閉を Model に持つプラグイン）がまだいないため、PL-1 で `pcv.view` を移すときに要るかを決める（PL-0 のシートの記録に書いた）

### PL-0-RP R2 での直し（監査 RP-F1〜RP-F3）

- RP-F1（must）: `src/core/adr-shape.test.ts` が ```` ```ts\n ```` の LF だけを前提にしていて、`core.autocrlf=true` で ADR が CRLF になると塊が 0 個で落ちる形だった。読み込んだ直後に全部（ADR-0022・ADR-0023・`tea.ts`）の改行を LF にそろえ、塊を探す関数・行に分ける関数の中でもそろえる。
  監査役の赤のテスト "reads the createProgram signature from ADR-0022 checked out with CRLF (core.autocrlf=true on Windows)" を弱めずに一緒にコミットした。ADR-0022・ADR-0023・`tea.ts` を一時的に CRLF にして `adr-shape.test.ts` が全部通ることを確かめてから戻した。
  同じ前提がほかの新しいテストに無いか見た: `app-shortcut-keys.test.ts` の走査は `\s` で改行を読むので CRLF でも拾える（CRLF の `switch`・比較のケースを足して固定した）。`plugin-ui.test.tsx`・`plugin-host.test.ts`・`tea.test.ts` はソースを文字列で読まない
- RP-F2（should）: ADR-0023 の口の一覧を「PL-0 の口は」の最初の行に結びつけていた。改訂の節に「口の一覧:」の行を置き、テストは最後の「口の一覧:」の行を読む。PL-1 の作業役は、改訂の節に新しい「口の一覧:」の行を書けばテストを直さずに通る（テスト "a later revision with its own "口の一覧:" line replaces the earlier list"）
- RP-F3（nit）: ADR-0022 の突き合わせを両方向にした。`interface Failures` の中身の行が、ADR とコードで同じ（数も中身も）であることを確かめる（"interface Failures has the same members in the ADR and in src/app/tea.ts, both ways"）
- 根本原因（RP-F1）: Windows のこの PC で、ファイルを文字列で読むテストの改行の形を考えなかった。作業ツリーの ADR が LF だったので手元では通った。仕組み: 決まりには足さず、ファイルを読むテストは読んだ直後に改行をそろえる形を `adr-shape.test.ts` に置いた（今ある、Markdown を読む新しいテストはこれだけ）

## PL-1（2026-11-21、監査: R2 で APPROVE、再発防止: RP R1 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `layers.subscribe`・`view.subscribe` の購読をホストがプラグインごとに覚えておらず、`activate` が投げたプラグインや、cleanup を返さずに止めたプラグインの購読が残った | must | 口を足すとき、PL-0 のホストの保証（`activate` が投げた・`deactivate` したら、そのプラグインの物を全部消す）が新しい口にも当てはまるかを確かめなかった。「後片付けはプラグインの cleanup がする」と考え、`pcv.view` が cleanup で外すことだけをテストした。PL-0 のテストはホストの状態（リボン・ダイアログなど）に残る物しか数えておらず、外のストアへの購読は見ていなかった | テスト: `src/core/plugin-host-lifecycle.test.ts`。ホストがプラグインに渡す口のうち `subscribe` を持つ物を全部数え、表 `SUBSCRIBING_PARTS`（今は `layers`・`view`）と一致することを確かめる（"covers every part of the host that has subscribe (a new one must be added here)"。PL-0 の "covers every drawn list of the host state" と同じ形）。口ごとに「動いている間は聞こえる」（変化を起こす手段が効いていることの対照）、「`activate` が投げた後」「cleanup を返さずに `deactivate` した後」「`deactivateAll` の後」に聞こえないことを確かめる。決まり: AGENTS.md の作業役の決まりに「ホストに口を足したら、プラグインが終わるときにその口が片付くことをテストで固定する」。R1 の `plugin-host.ts`（`972af47`）に一時的に戻すと 9 件中 6 件（口2つ × 3 場面）が落ち、表から `view` を一時的に消すと網羅のテストが落ちることを確かめてから戻した。限界: 網羅の判定は「`subscribe` という名前のメソッドを持つ口」で、別の名前で外に登録する口（`on`・タイマー・Worker）は拾わない。そのため決まりの方で「拾わない形は自分でケースを足す」と書いた | 直しは 9dc0520（監査役の赤のテスト `plugin-host-subscriptions.test.ts` を含む）。仕組みは 8c77d56、決まりは d3eb26a |
| R1 F-2 投影をホストの文脈（`ViewContext.state`）に残した判断を ADR-0023 にだけ書き、ADR-0022 の「移行」（TP-1 のストアはプラグイン化のときに TEA の形に移す）と食い違ったままだった。採らなかった案の理由（「道がホストに無くなる」）も、確かめずに言い切った | should | AGENTS.md の「ADR と違う形にしたら改訂を書く」を、今いじっている API の ADR（0023）にだけ当て、同じ物（TP-1 のストア）に触れているほかの ADR を探さなかった。採らなかった案の理由は、ほかの案を書き出してから比べず、最初に思いついた不都合をそのまま書いた | 決まり: AGENTS.md の作業役の決まりに「ADR の改訂を書くときは、変えた物の名前で `TaskSheets/ADR-*.md` を grep し、当たった ADR すべてで改訂を書くか食い違わないことを確かめる。確かめていない予想には『推定』と付ける」。機械にしない理由: 「ADR の文が今の判断と食い違うか」は文の意味の判断で、名前の一致だけでは決まらない（例: ADR-0022 の「移行」は「ストア」としか書いておらず、`ViewContext` という名前は出てこない）。grep は人が読む ADR を絞る手段として決まりに入れた | 直しは 9ceab09。決まりは d3eb26a |

- R1 の nit（F-3 "other keys are ignored" から Escape が抜けた、F-4 `useCopcViewer.ts` の `useEffect` の追加）は仕組みにしない。F-3 は消したテストの行き先の表を作るときにケース単位まで見なかった一度きりの抜けで、表がテスト名の単位なのでケースまで機械で突き合わせる手間が見合わない。F-4 は PL-3 以降で片付ける（コーディネーターの指示）

## CM-F14（2026-12-01、監査: R1 で APPROVE（should 2つ）、再発防止: RP R1）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `e2e/web-view-button.spec.ts` の `await expect(viewStatus).not.toHaveText(statusBefore)` が、どんな状態でも通った。`statusBefore` は `innerText`（見えている幅広用の文だけ）、`toHaveText` は `textContent`（幅広用と幅狭用の2つの span をつないだ文）と全体一致で比べるので、いつも「違う」になる | should | 「変わった」を否定の assertion だけで確かめ、その比べ方が同じ状態で「同じ」と言えることを一度も確かめなかった（対照が無い）。AC-1 の「effect を消すと落ちる」は前の段（`toBeEnabled`）で落ちたので、否定の段が何も見ていないことは、その確かめでは分からなかった | テスト: `scripts/e2e-text-assertions.test.mjs`。`e2e/*.spec.ts` の `expect(x).not.toHaveText(…)`・`not.toContainText(…)` は、同じ locator・matcher・引数（オプションも含めて同じ）の肯定の assertion が同じファイルに無いと落ちる（肯定の対が実行時に通ることで、比べ方が働いていることを確かめる）。`innerText()` で取った値を `toHaveText`・`toContainText` で比べるときは `useInnerText: true` を求める。R1 の spec（`git show afa4323:e2e/web-view-button.spec.ts`）に一時的に戻すと、"web-view-button.spec.ts: every negative text assertion has a positive twin …" と "… a value taken with innerText() is compared with useInnerText: true" の2件が落ちることを確かめてから戻した | 直し: c166d96。仕組み: 8f5ed9a |
| R1 F-2 `docs/book/src/distribution.md` の「`invariants`（規約1・2 の機械検査）」「4ジョブ」が古いまま残った。同じ事実（規約2・3・5 を `invariants` で見る）を `conventions.md` では直していた | should | 古い事実を直すとき、タスクシートが挙げた行とその章だけを直し、同じ事実を表す語（`invariants`・ジョブの数・「文字列検索」）で文書全体を grep しなかった。設計書の CI の説明を `ci.yml` と突き合わせる仕組みも無かった | テスト: `scripts/book-ci-facts.test.mjs`。`ci.yml` のジョブの一覧と、ジョブのステップの名前に書いた規約の番号（今は `invariants` の「規約1」だけ）を読み、`distribution.md` の `ci.yml` の節が全部のジョブの名前とその数を書いていること、`docs/book/src/**`・`TaskSheets/ARCHITECTURE.md`・`CLAUDE.md` で「`<ジョブ>` … 規約N」と書いた所（ジョブ名の後、次の「、」「。」か次のジョブ名まで）の番号がそのジョブのステップにあることを確かめる。R1 の `distribution.md`（202478a）に戻すと2件（`e2e` のジョブが無い・数が違う、`invariants` が規約1・2）、直す前の `conventions.md`（fd1661c）に戻すと1件（40・70・114 行）落ちることを確かめてから戻した。決まり: AGENTS.md の作業役の決まりに「古くなった事実を文書で直すときは、その事実を表す語で `docs/`・`ARCHITECTURE.md`・`CLAUDE.md` を grep し、語と件数を作業報告に書く」を足した | 直し: 6c79c26。仕組み: 6917a02、決まりはこの節と同じコミット |

### 限界

- F-1 のテストは、`expect(<変数>)` の形の文の assertion だけを見る（`expect(page.getByTestId("…"))` のように式を直接渡す形、`toHaveAttribute`・`toHaveValue` などほかの matcher の否定は見ない）。今の spec にその形の否定は無い。否定の対が「同じファイルのどこか」にあればよいので、対照を後ろに置いても通る（実行時に肯定が通れば比べ方は働いている、という意味では足りる）
- F-1 のテストの限界の追記（CM-F14-RP 監査 R1 RP-F2）:
  - (a) 対を locator の変数の名前で探すので、同じ要素を別の変数で指して肯定を書くと、対として数えない（落ちる側に倒れる）。逆に、同じ名前の変数が別の要素を指す形（ブロックごとに `const status = …` を作り直す）では、別の要素への肯定を対として数えてしまう
  - (b) 肯定の対を作れない、正しい「無いこと」の確かめ（例 `expect(log).not.toContainText("panicked at")`）でも落ちる。この形には逃げ道（例外の印）を作っていない。代わりに `expect(locator.filter({ hasText: "…" })).toHaveCount(0)` で書く（落ちたときの文がこの道を示す。テスト "rejects a check of absence written as a negative text assertion, and accepts it written as toHaveCount(0)"）
  - (d) 引数に括弧がある形（`not.toHaveText(String(before))`・`not.toHaveText(new RegExp(x))`）は、正規表現が引数の括弧を読まないので見逃す。今の spec にこの形は無い
- F-2 のテストは ci.yml を正規表現で行ごとに読む（YAML の構文解析はしない）。行頭のコメント行と、引用の外の行末の ` #…` は読む前に落とす（RP-F1 で直した。テスト "reads the same jobs when comments are added: …"）。複数行の文字列（`run: |`）の中の `#` も落とすが、ジョブと規約の番号の読み取りには使わない行なので影響しない。フロー形式（`jobs: { a: … }`）やアンカーは読まない
- F-2 のテストが番号を確かめるのは、ステップの名前に「規約N」を書いたジョブ（今は `invariants`）だけ。`frontend` の lint が規約2・3・5 を見ることは、ステップの名前に出ないので機械では見ない（`src/layer-rules.test.ts` がルールそのものを見る）。CI 以外の古い事実は、AGENTS.md の決まりの grep に頼る
- grep で見つけて直さなかった物: `TaskSheets/ARCHITECTURE.md:137` の「規約1/規約2 をCIで機械的に強制している」（M0-4 の完了の行で、その時点の記録。`invariants` の名前を出さないのでテストも当たらない。ARCHITECTURE.md は RF-2 が触るファイルなので、このタスクでは変えない）

### nit

- N-1（変換完了のダイアログを文言で探す）: CLAUDE.md の E2E の節に一言足した（848a2b4）
- N-2（SwiftShader で描画が出ないときの落ち方）: 直していない。CI の e2e ジョブの結果を見てから決める（出ないなら AC-1 のとおり `view-status` の段を外し、理由をシートに書く）
- N-3（prettier の設定が無い）: 直していない。リポジトリに整形の道具を入れるかは所有者の決定で、このタスクの範囲外

## RF-2（2026-12-02、監査: R1 で APPROVE（should 3つ）、再発防止: RP R1）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 新しい lint の規則（`src/app` は `src/datasource/tauri`・`web` を import しない）が、`CLAUDE.md` の規約 5 と設計書の規約 5 に書かれず、`ARCHITECTURE.md` では規約 2 の下に足していた。ADR-0025 は「規約 5 に加わった」と書いていて、番号も食い違った | should | 規則を `eslint.config.js` に足したとき、規約の説明（`CLAUDE.md`・設計書・`ARCHITECTURE.md`）を同じ番号でそろえて直す手順が無かった。どこに書くかを「話の近い所」（規約 2 の Tauri の話）で選び、規則がどの規約の検査かを先に決めなかった。3 つの文書と lint の規則を突き合わせる物が無かった | テスト: `src/layer-rules-coverage.test.ts`。番号の付いた規約の層（`src/app`・`src/renderer`・`src/ui`・`src/state`・`src/datasource`）で ESLint が使う `no-restricted-imports` の型を全部集め、表 `PATTERNS` と一致することを確かめる（"covers every restricted-import pattern …（a new one must be added here）"）。表の各行は規約の番号と文書の語を持ち、`CLAUDE.md` の「## 規約」・`ARCHITECTURE.md` の「## 守る規約」の番号の項と、設計書の「## 規約N:」の節に、その語があることを確かめる。項は次の番号の項で切るので、規約 2 の下に書いた語は規約 5 と読まない（"stops a numbered item at the next item …"）。3 つの文書を R1 の形（9268bd6）に一時的に戻すと、"is written in … under convention 5" が 3 件落ちることを確かめてから戻した | 直し: de7b281。仕組み: この節と同じコミット |
| R1 F-2 `isMobile` を「渡す側が明示する」から「受け取る側（Web の結合）が読む」に変えたのに、受け取る側が `isMobile` を Worker の要求に入れることのテストが無かった。テスト名 "…, which reads only its own" は確かめていないことを言っていた | should | 値の受け渡しの形を変えたとき、渡す側（`src/app` の偽の `DataSource`）だけをテストし、読む側（`WebSource.mergeCopcs`）は「中身を変えていないから」とテストを足さなかった。テスト名を、テストの中身でなく設計の意図から付けた | テスト: `src/datasource/tool-options-receivers.test.ts`。`ToolOptions` のメンバーを `tools.ts` から読み、どのメンバーの名前も、プラットフォームの側のテスト（`web-tools.test.ts`・`tauri-tools.test.ts`）に出てくることを確かめる。`web-tools.test.ts` を R1 の形（9268bd6）に戻すと "isMobile appears in a platform test" が落ちることを確かめた。決まり: AGENTS.md の作業役の決まりに「値を『受け取る側が読む』形に変えたら、読む側で値が効くことのテストを置く。テスト名は確かめている中身だけを言う」を足した | 直し: 1f0df65。仕組み: この節と同じコミット |
| R1 F-3 RF-2 の規則が、式の無いテンプレートリテラル（`` import(`…`) ``・`` vi.mock(`…`) ``）、`vi.importActual`・`vi.importMock`、正規化していないパス、大文字（`"../datasource/Tauri"`）をすり抜けた | should | 新しい規則を、前からの層の規則の書き方（`layerRules` の選択子）にそのまま乗せ、その書き方の穴を引き継いだ。「その規則をすり抜ける書き方」を先に全部書き出さず、思いついた形（値・型・動的 `import()`・`require`）だけをテストした | テスト: `src/layer-rules-coverage.test.ts` の `IMPORT_FORMS`・`MOCK_FORMS`。表 `PATTERNS` のどの規則にも、同じ 8 つの import の書き方（値・型・再エクスポート・動的 `import()` の文字列とテンプレートリテラル・`import()` 型・`require` の文字列とテンプレートリテラル）を当て、`src/app` のテストを差し替えさせない規則には `vi.mock`・`vi.doMock`・`vi.importActual`・`vi.importMock` の文字列とテンプレートリテラルも当てる。規則を足すと表に足すまで網羅のテストが落ち、表に足せば全部の書き方を自動で当てる。`eslint.config.js` を R1 の形（9268bd6）に戻すと 18 件落ちることを確かめた。個々の形は `src/layer-rules.test.ts` の "audit RF-2 R1 F-3: …" | 直し: 51e16b6。仕組み: この節と同じコミット |

- 限界（F-3）: 別名の `vi`（`import { vi as v }`）と、式を含むテンプレートリテラル（`` import(`../datasource/${name}`) ``）は見ない。前者はわざと書かないと起きず、後者は値が lint の時点で分からない（"does not see a template literal with an expression" で固定）。`vi["mock"]` の形は見る
- 限界（F-1）: 表は `src/core`・`src/plugin-api`・`src/plugins` の規則（ADR-0023。番号の付いた規約ではない）を対象にしていない。文書の語は「その語がその規約の節にある」ことしか見ず、文の正しさは見ない
- 限界（F-2）: テストは「名前がプラットフォームのテストに出てくる」ことしか見ず、値が効くことの確かめまでは見ない。そのため決まりの方でも「読む側で値が効くことのテスト」を求めた
- nit F-4・F-5 は記録と ADR の文の直しで、仕組みにしない（一度きりの書き方の誤り）

## RF-3（2026-12-03、監査: R1・R2 で APPROVE、再発防止: RP R2 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 メインがシートを直した（`8ef138a`。「同時には走らない」の訂正と AC-5 の手順3）後も、作業役の記録の所有者の手順3が前の文（「今と同じ振る舞いになること」）のまま残り、直した AC-5 と食い違った。変換とツールが重なったときの画面の変化を (a) しか数えず、(b)(c) を落とした | should | 記録は作業役が書いた時点の AC に合わせてあり、メインが後から AC を直しても、記録を見直させる物が無かった（`check-task-sheet` は base より後のメインの部分の変化しか見ず、base の直しそのものと記録の食い違いは見ない）。自分の見立て（「断られない」）とも記録の手順を合わせなかった。重なった状況の変化を、自分が消した側（開く処理）からだけ数え、ツールの側（`withToolProgress` が聞いていた物）を数えなかった | スクリプト: `scripts/check-task-sheet.mjs` の `findUnreviewedRecords`。base のコミット自体がシートのメインの部分を変え、変える前のシートに記録があり、base から head までに作業役の記録（見出しに「監査」を含む節を除く）が変わったら、作業役の記録の中に base の短いハッシュ（7 文字）が書かれるまで落ちる（見直した所に書く。RF-3-RP R2 で範囲を絞った。監査 R1 F-RP-1）。作業役の記録 R2 を書いた後のこのシートから `8ef138a` を一時的に消すと、`node scripts/check-task-sheet.mjs 8ef138a` が `the record was not reviewed against 8ef138a` で exit 1 になることを確かめた（RF-3-RP R2。R1 では head を base と同じにして落としたが、範囲を絞った後はその形では落ちない）。テスト: `scripts/check-task-sheet.test.mjs` の "a record written before the coordinator fixed the sheet (RF-3 audit R1 F-1)"。決まり: AGENTS.md の check-task-sheet の項に 1 文 | 直し: この節の前のシートの記録 R2。仕組み: この節と同じコミット |
| R1 F-2 AC-1 の要（ツールの進捗をどのイベント名で送るか）が、定数 `EVENT_TOOL_PROGRESS` の値のテストだけで守られ、`tool_progress` の `emit` を `EVENT_PROGRESS` に戻してもどのテストも落ちなかった | should | Tauri の実行時に頼らずに確かめられる部分として「中身を作る純粋な関数」と「定数の値」だけをテストし、`emit` を呼ぶ行（AC の要そのもの）をテストの外に残した。テストを置いた後、AC の要を元に戻して落ちるかを試さなかった | テスト: `src-tauri/src/conversion.rs` の表 `EMIT_SITES` と `every_emit_site_sends_the_event_listed_for_its_function`。本番の部分の `emit` の呼び出しを関数ごとに集め、どの関数がどのイベントを送るかを表と突き合わせる。送る場所を足す・変えると、表を直すまで落ちる。`tool_progress` を `EVENT_PROGRESS` に戻すと落ちることを確かめた。決まり: AGENTS.md の作業役の決まりに「受け入れ基準の要は、送る・渡す呼び出しを通るテストで固定し、元に戻して落ちることを確かめる」 | 直し・仕組み: `9c8a7de`（テスト）、AGENTS.md はこの節と同じコミット |

- 限界（F-1）: スクリプトはハッシュが作業役の記録のどこかにあるかしか見ず、見直しの中身の正しさは見ない。見るのは、base が変えたシートのうち、base から head までに作業役の記録（見出しに「監査」を含む節を除く）が変わったものだけ。作業役がそのシートに何も書かないうちは落ちない（head が base と同じなら必ず通る）。base より前の直し（base の 1 つ前より古いコミット）は見ない（AGENTS.md の「直し以降のコミットを base にする」に頼る）。メインが作業役の記録を直すコミット（例: `46f3a71` の後の `2d8a0eb`、付け替えでハッシュを直した）を head にすると落ちるが、check-task-sheet を走らせるのは作業役の head なので、その形では使わない。重なった状況を両側から数えることは、仕組みにできていない（注意。監査役の確かめに頼る）
- 範囲を絞った後の当て方（RF-3-RP R2）: `8ef138a` から 150 コミットに、新しい規則（`findUnreviewedRecords`）だけを当てた。head を base と同じにすると 0 件落ちる（作業役の記録が変わらないので、作りの上で必ず通る）。head を `8ef138a` にすると 1 件（`46f3a71` の CM-F2。上の `2d8a0eb` の形）。監査役が挙げた誤って落ちる 3 つ（`20288fd`・`46f3a71`・`5fb37cb`）は通る。狙いの形は、作業役の次のコミットを head にすると落ちる（`0da6fe9` → `1329400`・`8d2360f`）。`d05c858` → `c2f1c56` は、作業役の記録が `d05c858` を書いているので通る
- 限界（F-2）: 走査は `conversion.rs` だけを見る（`src-tauri/src` で `emit` を呼ぶのは今はこのファイルだけ。`git grep -n "emit(" -- src-tauri/src` のうち `mod tests` より前の行が 8 か所で、すべて `conversion.rs`）。RF-3-RP R2（監査 R1 F-RP-2）で、`emit` で始まるメソッド（`emit_to`・`emit_filter`）と `…::emit`（`Emitter::emit`）も数え、`tool_progress_emission` の戻り値を束ねた名前を渡したときだけ `tool_progress_emission` とみなし、それ以外は引数の文字をそのまま記録し、本番の部分を `#[cfg(test)]` の直後の `mod tests` の前までにした。
  まだ見ないもの（見逃す側）: 別のファイルの `emit`、マクロや別の関数を通した `emit`（`fn send(app, name) { app.emit(name, …) }` を作ると、`send` の中の `name` しか記録されない）。
  正しい変更でも落ちる側の例: 最初の引数を次の行に折る（`emit(` の後で改行すると名前が空になる）、変数に入れたイベント名（`let name = EVENT_PROGRESS;` の後の `emit(name, …)` は `name` と記録される）、`emit` を別の関数に移す、送る場所を足す。どれも表 `EMIT_SITES` か走査を直すまで落ちる（見逃す側ではなく、直しを求める側）
- nit F-3 はテスト名の直しで、仕組みにしない（RF-2 の F-2 で足した決まり「テスト名は確かめている中身だけを言う」の範囲）

## PF-1a（2026-12-03、監査: R1 で APPROVE（should 3つ）、再発防止: RP R1）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `pickPoint` が `stillCached` を通すことを、どのテストも確かめていなかった（`stillCached(this.lastDrawn, this.cache)` を `this.lastDrawn` に戻しても緑） | should | 「要を元に戻して落ちることを確かめる」（RF-3 の決まり）を、自分で選んだ 8 か所にだけ当てた。選ぶときに「AC の要」だけを見て、AC に名前の無い配線（`stillCached` は ADR に無い、自分で足した対策）を選ばなかった。どの行を戻すかを人が選ぶ限り、選び漏れは防げない | スクリプト: `scripts/wiring-mutations.mjs`。base から増えた行を全部、1 つずつ変異させ（文を消す・`f(a, b)` を `a` に戻す）、テストを走らせて、落ちなかった変異を全部出す（exit 1）。選ぶ人がいないので選び漏れが無い。テスト: `scripts/wiring-mutations.test.mjs` の "replaces a call that wraps its first argument (PF-1a audit R1 F-1: …)"。R1 のテスト（`0f2d861` の `point-cloud-renderer-layers.test.ts`）に一時的に戻して実行すると、`point-cloud-renderer.ts:257 replace stillCached(…) with its first argument` が SURVIVED と出ることを確かめた（9 変異のうち 3 つが残った）。決まり: AGENTS.md の「受け入れ基準の要」の項の下に、配線を足したらこのスクリプトを実行し、最後の行を作業報告に貼る、を足した | 直し: `df55659`。仕組み: `60538cf`（スクリプト）、`94a1bf2`（残った変異のテスト）、AGENTS.md はこの節と同じコミット |
| R1 F-2 "keeps the layer id, the camera and the other layers" が差し替えた直後の `eye()` を比べるだけで、フレームを進めていなかった（`replaceLayerHierarchy` に `moveCameraToLayer(layer, false)` を足しても緑） | should | F-1 と同じく、確かめる誤りを自分で思いついた形（呼び出しを消す）にだけ当てた。「変わらない」を確かめるテストで、時間で進むもの（カメラのアニメーション）が、フレームを進めないと表に出ないことを考えなかった | 決まり（注意）: AGENTS.md の同じ項に「余計な呼び出しを足す誤りは変異で作れないので、『変わらない』を確かめるテストは、時間で進むものをフレームを進めてから比べる」を足した。仕組みにしない理由: 「足すと困る呼び出し」はタスクごとに違い（カメラ・選択・グリッド）、変異の候補を機械で作れない。スクリプトで捕まえられるのは消す・戻す側だけ（限界に書く） | 直し: `df55659`。決まり: この節と同じコミット |
| R1 F-3 ADR-0024 の改訂に、vitest の選択の結果だけを根拠に、平らな階層が「描かれた」と書いた。手順の 6（`stillCached`）にも GPU で未確認と書かなかった | should | テストの名前（"…draws the cached ones"）の語をそのまま文書の事実に写し、テストが見ているのは選択の結果（`toDraw`）で、GPU の描画は未確認だと書き分けなかった。CLAUDE.md の「画面・実機で確かめられないことは未確認と書く」を、文書を書くときに機械で見る物が無かった | スクリプト: `scripts/check-task-sheet.mjs` の `findUnqualifiedScreenClaims`。base から変わった `TaskSheets/*.md` の新しい行のうち、描かれた・表示された・見えた などを言い、根拠にテスト（`.test.ts`・vitest・引用したテスト名）を挙げ、どこまで確かめたか（未確認・未検証・モック・実 GPU・ui-shots など）を書いていない行で落ちる。作業報告に必ず貼る `node scripts/check-task-sheet.mjs <base>` の中で走る。テスト: `scripts/check-task-sheet.test.mjs` の "findUnqualifiedScreenClaims (PF-1a audit R1 F-3)"。R1 の head（`220960d`）に対して `node scripts/check-task-sheet.mjs 047621e 220960d` を実行すると、ADR-0024 の 339 行（平らな階層の行）で exit 1 になることを確かめた。テスト名も確かめている中身に合わせた（"…puts the cached ones in toDraw"） | 直し: `b49fad0`。仕組み: `f6cee31` |
| PR 監査 R1 F-1 `scripts/wiring-mutations.mjs` の片付けが、`--scratch-root` の直下を全部読み、持ち主の印が無いものを全部 `rmSync` で消した。自分が作った `run-*` かを見ていなかった（`--scratch-root .` で作業ツリーの `src`・`.git` などが消える） | must | 消す処理の対象を、自分が作った印（名前の前置き・持ち主の印）のある物だけに絞らず、「印が無い＝壊れた残り」とみなした。渡された場所が安全か（リポジトリの中・上でないか）を確かめずに消し始めた。RP の R2・R3 でも、消す処理のテストは自分で作った写しだけを置いた場所で書き、関係の無い物が置かれた場所を試さなかった | テスト: 監査役の赤のテスト `scripts/wiring-mutations-scratch-root.test.mjs`（弱めずにそのまま足した。直す前は落ちた）。`scripts/wiring-mutations.test.mjs` の "looks only at folders named run-* (PF-1a-PR audit R1 F-1)"（名前の絞り込みを外すと落ちる）、"keeps a run-* folder without an owner file while it may still be being made, …"、`unsafeScratchRootReason` の 4 件（リポジトリ自身・中・上・`.git` を含む）と "refuses --scratch-root . before it removes anything, and the working tree stays"（拒むのを外すと落ちる） | `de81fdd` |
| PR 監査 R2 F-5 `scratchCopiesToRemove` が、持ち主の印（`.wiring-mutations-owner.json`）が無くても、名前が `run-` で始まり 10 分より古いフォルダを消した（`--scratch-root` に外のフォルダを渡すと、ほかの道具の `run-2026-11-30` のような結果が中身ごと消える） | must | 消す対象を、名前と古さで推し量り、自分が作った証拠（印）で決めなかった。R1 F-1 の直しで「印の無い写しは作られてすぐかもしれない」とだけ考え、印の無い `run-*` が自分の物でない場合を考えなかった。印は `mkdtempSync` の直後に書くので、印の無い写しを消す必要はそもそも無かった | テスト: 監査役の赤のテスト `scripts/wiring-mutations-foreign-run.test.mjs`（弱めずにそのまま足した。直す前は落ちた）。`scripts/wiring-mutations.test.mjs` の "never removes a run-* folder without an owner file, however old, and only reports it (PF-1a-PR audit R2 F-5)"（印の無いものを消す形に戻すと落ちる）、"keeps a dead run's copy that another repository made (PF-1a-PR audit R2 F-5)"（リポジトリを見ない形に戻すと落ちる）。消すのは「`run-*`・印がある・印のリポジトリが今のもの・印の pid が死んでいる」の全部がそろうものだけ。nit F-6（リンクを使った `--scratch-root`）は "refuses a link that points to the repository or to a folder above it (PF-1a-PR audit R2 F-6)" | `021bbe9` |

- 限界（F-1）: 変異は「増えた行の文を消す」と「`f(a, b)` を `a` に戻す」の 2 つだけ。条件を反転する・引数を入れ替える・呼び出しを足す（F-2 の形）は作らない。宣言（型・interface・import・メソッドの頭・`const`/`let` の宣言・`return`）は変異させない（消すと型や構文が壊れるだけで、vitest は型を見ないため）。TypeScript の行だけを見る（Rust は見ない）。残った変異が本当に同じ振る舞いかは人が判断し、シートに理由を書く。全体を回すと 1 変異ごとに vitest を走らせるので遅い（PF-1a の 6 ファイル・71 変異で数分）
- 限界（F-3）: 語の一覧（描かれ・描いた・表示され・画面に出・見え）に無い言い方と、テストを挙げずに「描かれた」と書いた行は見ない。手順の 6 のように「描く」の語を使わずに GPU の振る舞いを言う行（`stillCached` の行）も見ない（その形は、確かめていないことを「確かめていないこと」に書く、の注意に頼る）。古い行は base に同じ行があれば見ない
- PF-1a の全変異の当て方（RP R1）: 上のスクリプトを PF-1a の 6 ファイルに当てると、最初は 71 変異のうち 16 が残った。そのうち interface のメソッドの宣言 7 つはスクリプトの誤り（宣言として外すよう直した）、`NodeLoader.dispose` の `cancelledInFlight = 0` は捨てた後に使われない行なので消した。残り 8 つは、テストを 6 件足し（グリッドが差し替えた階層に合う、消えたレイヤーへの結果で投げない、待ちの対を後継ごと捨てる、GPU がノードを作れないとき古いキーと対が残る、前の世代の無いノードを受けても階層の配列を作り直さない、取り消した後に reset すると枠が空く）、世代を続けて差し替えるテストに対の中身の確かめを 2 つ足して捕まえた

### PF-1a-RP R2 での直し（監査 F-RP-1・F-RP-2・nit）

- F-RP-1（must）: `scripts/wiring-mutations.mjs` は、元に戻すのを `try/finally` に頼っていたため、途中で殺されると変異させたソースが作業ツリーに残った。そこで、変異を作業ツリーでかけるのをやめた（メインの勧めた案 (a)）。HEAD の worktree を一時フォルダ（`pcv-wiring-mutations-*`）に作り、作業ツリーの未コミット・未追跡のファイルを写し、`node_modules` をジャンクションでつなぎ、その中だけを書き換える。止まった実行が残した一時の worktree は、次の起動で消して知らせる。テスト: `scripts/wiring-mutations.test.mjs` の "keeps the working tree as it was when the run is killed in the middle of a mutation, and removes the left copy at the next start"（使い捨ての git の木で、最初の変異のテスト中に SIGKILL で殺し、作業ツリーが元のままで、次の起動で残りが消えることを見る）。一時の worktree をやめて作業ツリーで変異させる形（R1 の形）に一時的に戻すと、このテストが落ちることを確かめた。AGENTS.md の項に「`run_in_background` で走らせる」を足した（`93dd75f`、AGENTS.md はこの節と同じコミット）
- F-RP-2（should）: `check-task-sheet.mjs` の「どこまで確かめたか」の語に、スクリーンショット・E2E（大文字・小文字）・Playwright を足し、それぞれ通るテストを置いた（"passes a line where it was seen on a screenshot" など 3 件）。足した語を一時的に外すと 3 件が落ち、R1 の head（`220960d`）の平らな階層の行は今も落ちることを確かめた（`bb49546`）
- nit: 閉じ括弧だけの行（`};`・`});`・`)` など）は変異させない（`93dd75f`）。PF-1a の 6 ファイルの変異は 63 から 61 に減り、`61 mutations, 0 survived` だった
- 限界（F-RP-1 で足したもの。この形は R3 で直した: 写しを git の worktree にするのをやめ、生きている実行の写しを消さないようにした。下の「PF-1a-RP R3 での直し」）: 一時の worktree は HEAD から作り、作業ツリーの変更をファイルごと写すので、git が無視するファイル（`.gitignore` に当たる生成物）は写らない。同じリポジトリで 2 つの実行を同時に走らせると、後から起動した方が前の方の一時の worktree を「残り」とみなして消す（同時には走らせない）

### PF-1a-RP R3 での直し（監査 F-RP-3・F-RP-4・nit）

- F-RP-3（must）: R2 の一時の写しは git の worktree で、止まった実行が残すと `git worktree list` に載った。その木を `git worktree remove --force` で消すと、git が `node_modules` のジャンクションの先までたどり、元の木の `node_modules` の中身を消す（監査役が再現）。R2 のテストの fixture には `node_modules` が無く、ジャンクションの道をどのテストも通っていなかった。
  直し（`7591d43`）: 写しを git の worktree にしない。`%TEMP%\pcv-wiring-mutations\run-*` の普通のフォルダに、追跡と未追跡（無視されないもの）のファイルを写し、`node_modules` はジャンクションでつなぐ。片付けは、ジャンクションを `unlinkSync` で外してから `rmSync` だけを使う。diff は元の作業ツリーで取る。
  テスト: `scripts/wiring-mutations.test.mjs` の "keeps the working tree and the real node_modules when a run is killed in the middle of a mutation and the next start cleans up"。fixture に目印のファイルを入れた偽の `node_modules`（gitignore したもの）を置き、変異のテスト中に殺し、`git worktree list` に写しが無いこと、次の起動で写しが片付き、目印が残ることを確かめる。
  決まり: AGENTS.md の項に「ジャンクションを含む木を `git worktree remove --force` で消さない」を足した（この節と同じコミット）。
  途中で分かったこと: Windows で、殺した実行の子（シェルとテストのプロセス）が写しを作業フォルダにしている間は `rmSync` が EBUSY で落ち、`maxRetries` を渡しても待たずに落ちた（node v22.16.0 で、子に 3 秒待たせて試した）。そこで自前で 250 ms ずつ、最大 60 回待って消し直す。起動のときの片付けは、消せなければ知らせて次の起動に回す
- F-RP-4（should）: 起動のたびに前置きの付いた写しを全部消していたので、並行する実行の写しも消した。写しに実行の pid と repoRoot を `.wiring-mutations-owner.json` に書き、起動のときは pid が生きていない写し（と、持ち主の書かれていない写し）だけを消す。変異をかけ終えた後に変異なしのテストをもう一度走らせ、落ちたら「the tests fail without mutations after the run」と出して exit 2 にする（0 survived の誤った緑を出さない）。
  テスト: "does not remove the copy of a run that is still alive (PF-1a-RP audit R2 F-RP-4)"、"does not trust the result when the tests fail without mutations after the run (PF-1a-RP audit R2 F-RP-4)"、`scratchCopiesToRemove` の 1 件。生きているかの判定を外すと 2 件、最後の走らせ直しを外すと 1 件が落ちることを確かめた（`7591d43`）
- nit: 限界に足す（下）
- 限界（R3 の形）: gitignore されていない未追跡のファイル（例: うっかり置いた `.env`）も一時フォルダに写る（実行の間だけ。終われば消える。止まった実行の写しは、次の起動まで残る）。git が無視する生成物は写らない。pid は OS が使い回すので、死んだ実行の pid を別のプロセスが使っていると、その写しは消されずに残る（消しすぎる側ではなく残す側）。実行の途中で作業ツリーを書き換えても、写しは起動のときの内容のまま

## PF-1b（2026-12-05、監査: R2 で APPROVE、再発防止: RP R1）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `close` の後も送るスレッドが間隔（500 ms）を待ってから最後の下見を送り、それを `PreviewSession::finish` が待つので、`conversion-done` が最大 0.5 秒遅れた | must | 計測を大きな 1 ファイル（`beer.laz`、変換 30〜50 秒）でしか取らず、変換の終わりに足される一定の遅れを見る観点が無かった（この遅れは小さな入力ほど比が大きい。100 万点を少し超える入力の 1〜2 秒の変換では +25〜50%）。送るスレッドのテストは「間隔を守る」側だけを見て、「止めるときに待たせない」側を見ていなかった | テスト: `src-tauri/src/conversion_preview.rs` の `finishing_right_after_an_update_sends_the_last_changes_without_waiting_for_the_interval`（下見を送った直後に点を足し、`finish` が上限の時間より前に返り、その前に最後の下見が送られていることを確かめる。変換のスレッドが待つ境目そのもの）。`next_publisher_step` の close の枝を一時的に消すと、`finishing held the conversion for 402.9286ms` で落ちることを確かめた（戻した）。PR・CI の監査 R1 F-1 で、間隔 500 ms・上限 100 ms では負荷のある機械で落ちる（監査役の 20 回中 16 回）ことが分かったので、`PreviewSession::start_with_interval` で間隔を 30 秒にし、上限を 5 秒にした（待ったか待たなかったかが、スケジューラの遅れと桁で分かれる）。この形でも close の枝を消すと `finishing held the conversion for 29.9131538s` で落ちる。ほかに監査役の赤のテスト `preview_audit_red.rs` と、判定の純粋な関数のテスト（R2）。決まり: AGENTS.md の計測の項に「足した処理の時間は小さな入力でも見る。止める・待つ処理を足したら、終わりのイベントを遅らせないことを時間の上限つきのテストで固定する」 | 直し: `18b6df8`。仕組み: この節と同じコミット |
| R1 F-2 回の幅（下見なしだけで 28%）が閾値の 5% より大きいのに、3 回の中央値で「+5% 以内」と結論した | must | 中央値の差だけを閾値と比べ、回のぶれを閾値と比べる手順が無かった。2 回目の組だけを見ればぶれが小さかったので、組ごとに見て都合のよい結論に寄った | スクリプト: `scripts/bench/compare-runs.mjs`（基準と比べる側の秒を渡すと、どちらかの側の幅（最大−最小を中央値で割る）が閾値を超えるか 3 回に満たないとき `undecidable` を出し、そうでなければ `within`／`exceeds`）。テスト: `scripts/bench/compare-runs.test.mjs` の "cannot judge +5% from the PF-1b R1 runs, whose spread was larger than 5% (PF-1b audit R1 F-2)"（R1 の 1 回目と監査役の数値は `undecidable`）、"cannot judge when the runs of both PF-1b R1 rounds are given together, though the second round alone looked steady"（同じ日の全部の回を渡すと `undecidable`）。幅の判定を一時的に外すと、この 2 件と "does not judge when the candidate's runs spread more than the limit" の 3 件が落ちることを確かめた（戻した）。決まり: AGENTS.md の計測の項に「閾値の判定はこのスクリプトの `verdict` を写す。同じ日の回を組に分けずに全部渡す」 | 直し: R2 の記録と ADR（`2892efe`・`95f3bb4`）。仕組み: この節と同じコミット |
| R1 F-3 間引きと中止が重なると、画面が持つ最後の階層のキーが二度と読めなくなった | should | 「送ったキーの中身は変えない」（PF-1a の約束 1）を、自分で思いついた順の数件（足す → 送る → 間引く → 送る）でしか確かめず、「送った後に間引き、そのあと送らずに止まる」の重なりを試さなかった | テスト: `crates/pcv-convert/tests/preview_store_sequences.rs` の `every_key_of_the_last_update_reads_as_sent_whatever_adds_coarsenings_and_stops_follow`（種から決まる 200 通りの操作の並び（足す・送る）を 40 手ずつ回し、1 手ごとに、最後に送った階層の全部のキーが送ったときと同じバイトで読めることを確かめる。どこで止まっても「中止」と同じ状態になる。送った後の間引きが十分に起きたこと（200 通りで 50 回以上）も確かめる）。写しを作る行（`retire_published_content`）を一時的に消すと落ちることを確かめた（戻した）。決まり: AGENTS.md に「状態をまたぐ約束を持つ物には、操作をたくさん並べて 1 手ごとに約束を確かめるテストを置く」 | 直し: `51a69e8`。仕組み: この節と同じコミット |
| R1 F-4 `pcv://preview` の読み出しが保管庫の錠を握ったままセルを写す。16×16 の格子では 1 セルの点数に上限が無い | should | 読み出しと書き込みの取り合いを、外れ値で点が 1 セルに集まる入力で考えなかった。測る手段（画面から読む）が PF-1b の範囲に無かった | **仕組みにしない**。直していない構成の負債で、直し方（送った世代のバッファの共有、セルの細分）が PF-1c の計測（読み出しの時間と fps）で決まるため。今テストや検査を置いても、何を上限にするかが決まらない。代わりに ADR-0024 の改訂（PF-1b）の「構成の負債」に書き、PF-1c で測ることにした（メインの決定） | ADR: `95f3bb4` |

- nit F-9（R2 の監査）: `never_holds_more_points_than_the_cap_however_many_points_come_in` は、`add` の直後（送った世代の写しを持つ最悪の時）と送った後の両方で、抱えるバイトが「3 × 21 B × cap ＋ セル数 × `HEADER_BYTES`」以下であることを確かめるように締めた（この節と同じコミット）
- nit F-10（R2 の監査）: `run_publisher` が計測のためだけに `Duration` を返すのは、そのままにする。返さない形にすると、`preview_cost_bench` が送るスレッドの時間を測るのに、同じループを example の側に写す必要があり、本番と違うコードを測ることになるため
- 限界（F-1）: テストが見るのは、下見の送るスレッドが `finish` を待たせないことだけ。変換のスレッドが別の待ち（ほかのスレッドの `join` など）を足した場合は、その待ちごとに同じ形のテストが要る（決まりに頼る）。上限の 5 秒は、テストの間隔（30 秒）より桁で小さく、スケジューラの遅れ（監査役の負荷の下で最大 607 ms）より桁で大きい
- 限界（F-2）: スクリプトは渡された数値しか見ない。測った回の一部だけを渡す（組を選ぶ）ことは防げない（決まりに頼る）。幅の判定は閾値と同じ値を使うので、閾値が大きい判定ではぶれも大きく許す
- 限界（F-3）: 並びの中の操作は「足す」と「送る」だけ。中止・終わりは「そこで送るのをやめる」と同じ状態なので、どの手の後でも確かめることで表した。送るスレッドの間隔や、読み出しと書き込みの同時の実行（スレッドの重なり）は試さない（`preview_channel.rs`・`preview_audit_red.rs` の個別のテストに頼る）

## PF-1c（2026-12-08、監査: R3 で APPROVE、再発防止: RP R1）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 進み具合のダイアログを開く・閉じる判定を `AppShell` に書いた。判定が「一覧に仮のレイヤーが 1 つでもあるか」だったので、止まって残った下見があると、次の変換でダイアログが開かなかった | must | 判定を UI の部品に書き、`src/app` の純粋な関数とテストに出さなかった。`wiring-mutations` で残った `AppShell` の 5 行を、中身を見ずに「配線」と分類し、判定かどうかを見直さなかった（ADR-0021） | スクリプト: `scripts/wiring-mutations.mjs` の `looksLikeDecision`・`survivorSummary`。残った変異のうち、条件・比べる式・分かれ（`if`・`while`・`switch`・`case`・`===` などの比較・`&&`/`\|\|`・三項）を含む行に `[decision?]` の印を付ける。最後に「N 個は判定を含む。配線と呼ばず、純粋な関数に出してテストする」と出す。テスト: `scripts/wiring-mutations.test.mjs` の "wiring-mutations marks the survivors that hold a decision (PF-1c audit R1 F-1, F-4)"。R1 で実際に残った判定の行（`AppShell` の 2 行・`useLayers` の 1 行・`preview-layer-effects` の 1 行）と、三項・`while` の行の計 6 行には印が付く。R1 で残ったただの配線の行など 5 行には付かない。判定の見分けを外す（`looksLikeDecision` が常に false）と、7 件が落ちることを確かめた（戻した）。決まり: AGENTS.md の変異の項に「`[decision?]` の残りは配線ではなく判定。`src/app` の純粋な関数に出し、UI の部品・フックは結果を使うだけ」 | 直し: `60454e8`。仕組み: `e3658a6`、AGENTS.md はこの節と同じコミット |
| R1 F-2・R2 F-2 TS が、デスクトップ（Rust）がすでに捨てた下見を残し続けた（読めないノードの要求が続き、点が欠けたままになる）。R2 では減らす時機（「新しい下見が届いたとき」）と数え方（`stopped` だけ）を推定で決め、記録に「食い違いは起きない見込み」と書いて、もう一度差し戻された | must | 層をまたぐ約束（Rust の `PreviewState::register` が、いつ・何を数えて・いくつまで保管庫を減らすか）を、相手のコードを開かずに、PF-1b の ADR の要約から推定で写した。状態をまたぐ約束の並びのテスト（PF-1b の決まり）はあったが、TS の中の約束（一覧と run がそろう）だけを確かめ、相手の層の規則を入れていなかったので、順番による抜けを捕まえられなかった | テスト: `src/app/preview-layer-sequences.test.ts` の `registerLikeTheDesktop`（`conversion_preview.rs:93` の `register` をそのまま写した関数）で、デスクトップの保管庫の一覧を持つ。1000 通り × 60 手の 1 手ごとに「一覧に出ている下見には、どれも保管庫がある」を確かめる。デスクトップが捨てた回が 50 回を超えることも見る。R3 の直しで、`conversionStarted` を何もしない形（R2 の時機に当たる）に戻すと、このテストと監査役の赤のテスト `preview-layer-audit-r2.test.ts` が落ちた。「下見を出さなかった変換の後は 0」を外す形でも、このテストが落ちた（seed 14。監査の案に無い抜けを、この形のテストが見つけた）。決まり: AGENTS.md に「別の層の約束に合わせるコードは、相手のコードを開いて `path:line` を記録と ADR の改訂に書く。相手の規則をまねた関数を並びのテストに入れ、こちらが持つ物は相手もまだ持っている、を 1 手ごとに確かめる」 | 直し: `fdb053d`（R2、不十分）、`9aac935`（R3）。仕組み: `9aac935`（テスト）、AGENTS.md はこの節と同じコミット |
| R1 F-3 点予算 B が cap の 2 倍（800 万点）より小さいと、「読み込みが尽きた」が先に成り立ち、下見より疎な COPC に切り替わりうる | should | ADR の本文の前提（下見の上限 ≤ B/2）を、PF-1b が固定にした cap（400 万点）と、自動で上下する B に当てはめ直さなかった。本文の式をそのまま実装の条件に写し、前提を確かめる手順が無かった | 決まり（注意）: AGENTS.md に「ADR の本文の前提（不等式・比）を固定の値・自動で変わる値で実装したら、前提が崩れる範囲と、そのとき何が起きるかを ADR の改訂に書く」。仕組みにしない理由: 前提は文の中にあり、どの値と比べるかがタスクごとに違うので、機械で拾えない。直しは PF-1e（cap を空きメモリと点予算から決める）の確認事項にした（ADR-0024 の改訂（PF-1c）の「切り替え」） | 決まり: この節と同じコミット。ADR: `575ca3e` |
| R1 F-4 新しい判定（下見のレイヤーではファイルを閉じない）と要の配線（フレームの中の `samplePreviewSwitch`、削除の振り分け）を、フックに置いた | should | フックを描画して確かめる土台が無いのに、判定と要の配線をフックに置いた。判定の部分は F-1 と同じ根本原因 | 判定の部分: F-1 と同じ仕組み（`[decision?]` の印と AGENTS.md の決まり）。`useLayers.ts` の判定は、`src/state/layers.ts` の `layerHoldsOpenFile` に出してテストした（`223ae54`）。要の配線の部分は**仕組みにしない**: フックを描いて確かめる土台を作るのはタスクの外なので、メインが PLAN に起こす（記録 R2 の「構成の負債」） | 直し: `223ae54` |

- 限界（F-1）:
  - `[decision?]` は行の字面だけを見る。判定の関数を呼ぶだけの行（`if` の無い `const x = isY(a)`）には付かない
  - 比べる式は、前後に空白のある `<`・`>` だけを数える。型引数の `useState<T>(` には付かない
  - 印は知らせるだけで、終わりのコードは変えない（残りがあれば今までどおり exit 1）
  - 印の付いた行を「判定ではない」と判断したら、理由をシートに書く（人の判断に頼る）
- 限界（F-2）:
  - `registerLikeTheDesktop` は、Rust のコードを手で写したもの。Rust の `register` が変わっても、このテストは落ちない
  - Rust と TS を同じテストでつなぐ道は無い（Tauri のコマンドを vitest から呼べない）
  - 相手の規則が変わったら写し直す必要がある。そのことは、AGENTS.md の「相手のコードを開いて `path:line` を書く」の決まりに頼る
- nit（R3 の監査）: 自動で消える古い下見について、何も知らせていない。直さずに、タスクシートの記録に書いた。理由: 消えるのは変換が終わらなかった下見で、どれもエラー・中止の表示を一度出している。新しい変換を始めた操作の結果として消えるため

## CP-1（2026-12-28、監査: 実装したセッションが R1 で自己監査。所有者の指示）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 カットのスレッドの panic を受け止めず、点が欠けたファイルが残りえた | must | 同じ形の処理（`vendor/copc-writer/src/node_pipeline.rs` の `worker`）が panic をエラーに変えているのに、新しいスレッドを書くときに合わせなかった | 仕組みにしない。panic を起こす入力が無く、テスト用の差し込み口を本番のコードに足すほどではない | — |
| F-2 読み込みの失敗が「書き出しに失敗しました」と表示された | should | 書き出しの関数にイテレータで渡したエラーが、全部書き出しのエラーになることを見落とした | テスト: 壊れたノードで `ExtractError::Read` になり、出力が残らないことを確かめる | `crates/pcv-convert/src/extract.rs` の `a_node_that_cannot_be_read_is_reported_as_a_read_error_and_leaves_no_output` |
| F-3 圧縮し直す経路にテストが無かった | should | 手元のデータは全部同じ圧縮形式で、この経路を通らなかった | テスト: 写しを禁じて、点数が保たれることを確かめる | 同じファイルの `nodes_in_another_compression_format_are_recompressed_with_the_same_points` |

## PJ-1（2026-12-28、監査: R2 で APPROVE、再発防止: RP R2 で APPROVE 2026-12-28）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 上限（32 MiB）内の `project.json` を読むと、メモリを数 GB 使った | must | 入力の大きさの上限を決めただけで、上限に近い悪い形の入力を通したときに使う量を測っていなかった。「測っていない」と記録に書いて済ませた（F-5 と同じ原因） | テスト: 監査役の `tests/manifest_memory.rs`（8 MiB の入力 2 件で、最大量が 256 MiB 以下）。直しの前の `src`（`8d5355f`）に一時的に戻すと、2 件とも落ちた（841,251,188 バイトと 352,320,001 バイト）。上限いっぱいの 8 件の量を出す `print_peak_memory_at_the_manifest_limit`（`#[ignore]`）も置いた。決まり: AGENTS.md「大きさの上限を決めた入力は、上限いっぱいの悪い形を通したときのメモリとエラーの文の量もテストする」 | 直し: `ee3235a`。決まり: `2fed02d` |
| R2 F-5 上限内の入力で、エラーの文が 200 MB になった | should | F-1 と同じ原因。読むメモリは F-1 で直したが、同じ入力から出る量（エラーの文）は見なかった | テスト: `tests/broken_files.rs` の `a_huge_*` の 3 件と、長い項目名の 3 件（`*_with_a_huge_name*`・`overlapping_entries_with_huge_names_*`。エラーの文が 2 KiB 以下）。長さを切る処理を外すと、この 6 件と `src/error.rs` の 1 件が落ちた。型: `ProjectError` が持つ文字列を `ShortText` にしたので、切らない文字列は今の種類に渡せない。`no_error_variant_holds_an_unbounded_string` は `String` を持つ種類を足すと落ちる（一時的に足して確かめた） | `db6d21a` |
| R1 F-2 外しても全テストが緑のままの検査が 9 つあり、知らない `kind` のテストも無かった | should | 検査を書いた後、外すと落ちるかを確かめたのは一部だけだった。R1 で確かめた 4 つ以外は、テストがあると思い込んでいた（F-6 と同じ原因） | テスト: 検査ごとに 1 件（`tests/broken_files.rs`）。9 つの検査を 1 つずつ外して、対応するテストが落ちることを確かめた（直しの後にもう一度確かめた）。決まり: AGENTS.md「断る検査を足したら、検査ごとに、正しい入力と 1 点だけが違うテストを置き、一時的に外して落ちることを確かめる」。Rust の変異を自動でかける道具は、このタスクの大きさに見合わないので作らない | 直し: `8d5355f`。決まり: `2fed02d` |
| R2 F-6 `an_unknown_layer_kind_is_refused` は、`kind` の検査を壊しても通った | should | F-2 で足したテストのうち、これだけ外して確かめなかった。入力が `kind` 以外の欄も欠けていて、別の理由で落ちていた | テスト: 正しい計測の JSON の `kind` だけを変える形にした。知らない `kind` を計測として読むように壊すと落ちた。決まり: F-2 と同じ行（「1 点だけが違う」） | 直し: `a18f1a3`。決まり: `2fed02d` |
| R1 F-3 終わりの記録の件数を減らしても開いた。ADR には「件数が食い違うと開かない」と書いていた | should | 検査は、終わりの記録の値どうしの不等式（件数 × 46 ≤ 大きさ）だけで、実際の目次と比べていなかった。ADR の文に対応するテストを置かなかった | テスト: `a_directory_count_that_differs_from_the_directory_is_refused`（件数を 2 から 1 と 3 に変える）。目次の終わりの比較を外すと落ちた。決まり: F-2 と同じ行（ADR に書いた条件も検査ごとのテストで固定される） | 直し: `80228d2`。決まり: `2fed02d` |
| R1 M-1 隠した計測が、開き直すと表示された | must（メイン） | ADR の例をそのまま型にした。画面の `ViewerLayer` が持つ欄（`src/state/layers.ts`）を並べて、保存する・しないを決めていなかった | テスト: `two_point_clouds_and_three_measurements_come_back_unchanged` に非表示の計測を入れた。`visible` を書き出さないように壊すと落ちた。決まり: AGENTS.md「保存の形式を決めるときは、保存する側の型の欄を全部並べ、欄ごとに保存する・しないを ADR に書く」。`ViewerLayer` との突き合わせを機械でするテストは、対応づけのコードができる段階2まで置けない | 直し: `279329f`。決まり: `2fed02d` |

- 限界（F-1）: メモリのテストは 2 つの形だけを見る。別の悪い形は `print_peak_memory_at_the_manifest_limit` を手で走らせないと分からない。wasm の量はテストしない
- 限界（F-5）: `Io` のエラーは `std::io::Error` のままで、長さを切らない。`ShortText` を使わずに別の型（`PathBuf` など）で外の文字列を持つ種類は、テストが見逃す

### PJ-1-RP R2 での直し（監査 RP-1・RP-2）

- RP-1（must、メインの表の誤り）: ADR-0026 の改訂の表は `info` を1行にまとめ、「選んだ座標系だけ保存する」と書いた。計測のレイヤーの `info.crs` は単位の倍率を持つので、元の点群のない案件では距離と面積の単位が分からなくなる。M-1 と同じ原因で、レイヤーの種類ごとに欄を見なかった。`MeasurementLayer` に `crs` を足し、表の `info` の行を点群と計測に分けた。テスト「measurements_keep_their_units_without_the_point_cloud_they_came_from」で固定し、`crs` を書き出さないように壊すと落ちた。AGENTS.md の行は「レイヤーの種類ごと」に直した
- RP-2（should）: `huge_entry_names_give_short_errors` は、大きさ 100,000 がファイルの範囲を超えるので、重なりのエラーを一度も通らなかった。2種類のどちらでもよい書き方が、それを隠した。重なり（1,000）と範囲外（100,000）のテストに分けて、それぞれ1種類だけを受け付けるようにした。エラーの文の上限は 2 KiB にした。重なりの検査を外すと、重なりのテストが落ちる

### PJ-1-PR R1 での直し（監査 F-1・F-2）

- F-1（should）: `project.json` がちょうど 32 MiB だと、CRC が調べられずに壊れたファイルが開いた。上限の値を、大きさの検査と読み取りの打ち切りの両方にそのまま使ったので、読み取りが終端の手前で止まった。上限のテストは超える大きさと小さい大きさだけで、ちょうどの大きさがなかった。打ち切りを上限より 1 バイト大きくし、「a_changed_byte_is_refused_in_a_project_json_of_exactly_the_limit」を置いた。直す前は落ちた
- F-2（should）: 外してもテストが落ちない検査が残っていた。決まりを足したときに、指摘された検査にだけ当てはめ、既存の検査を全部並べなかった。src の検査を全部並べて1つずつ外し、テストを足した。zip と型の読み込みが同じ入力を断るとみなして3つを消したが、目次の署名は重複でなかったので R3 で戻した（下の F-4）。消したままなのは2つである。一覧はタスクシートの「実装の記録 PR R1」にある。AGENTS.md の行に、一覧を記録に書くことを足した

### PJ-1-PR R3 での直し（監査 F-4・F-5）

- F-4（must）: 目次の署名の検査を消すと、`zip` 9.10.1 が、検査を通していない手前の目次を使った。指示の「断る入力が変わらないことを確かめる」を、壊した入力1つ（目次の署名を書き換えた形）だけで済ませた。その入力には手前の終わりの記録がないので、`zip` が戻る先がなかった。タスクシートに「手前の終わりの記録に戻らないことは、テストがない」と書いていたのに、消す判断と結びつけなかった。メインのレビューでも見落とした。検査を戻し、監査役のテスト2件と、空の終わりの記録を足す形のテストを置いた。`zip` が手前に戻る条件を全部並べて、タスクシートの「実装の記録 PR R3」に書いた。AGENTS.md の行に、消す前後のコードの比較を足した
- F-5（should）: 「別の場所が同じ入力を断るので消した」と、確かめた範囲より広いことを書いた。原因は F-4 と同じで、1つの入力の結果を全部の入力の結果として書いた。記録を直した。仕組みは F-4 の比較の決まりで、比較していなければ「重複」と書けない
- 限界: 比較は乱数で作る入力なので、当たらない形は見逃す。今回の比較の道具はリポジトリに入れていない。直す前と後の2つのコミットだけを比べる道具だからである

## UI-3（2026-12-29、監査: R2 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 幅 1280px で、ボタンの上で少し動いて離すとクリックが消えた | must | リボンのフックを、列がはみ出さない画面でも使うことになった。前後の比較は見た目だけで、動いて離す押し方を比べていなかった | テスト: はみ出していないときは押され、はみ出しているときは押されないことを見る。フックの検査を外すと落ちる | `src/ui/section/SectionToolbar.test.tsx`・`663018c` |
| F-2 書き出しのボタンの呼び出しを外しても、テストが落ちなかった | should | 別のファイルから移した行なので、テストの要る配線と考えなかったと推定する。`wiring-mutations.mjs` の結果も記録に無かった | テスト: 形式ごとに、書き出しが呼ばれることを見る。決まりは AGENTS.md に既にあるので足さない | 同じファイル・`3fa23e1` |
| F-3 負荷がかかると、既存の `src/app/preview-layer-sequences.test.ts` の2件が時間切れで落ちる | should | 1件のテストで 1000 個の種を回し、時間の上限は既定の 5 秒のままだった | 別タスクで決める | — |

## EX-1（2026-12-29、監査: R2 で APPROVE、再発防止: RP R1 で APPROVE、PR 監査の分も RP R1 で APPROVE 2026-12-30）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 Windows の保存ダイアログに拡張子 `copc.laz` を渡し、名前が `site.copc.laz.copc.laz.copc.laz` になった | must | ダイアログが拡張子を名前にどう足すかを調べずに値を決めた。テストは渡した値が自分の書いた値と同じことを見ただけで、値の誤りは見つからない。デスクトップ版のダイアログを通る自動テストはない | テスト: `tauri.ts` の `saveFileDialog` の呼び出しを構文から全部拾い、拡張子に点がないことを確かめる。変数で渡す所（csv と dxf）は呼び出しを通す。COPC を `copc.laz` に戻すと落ちた。点入りの拡張子を持つ5つ目のダイアログを足しても落ちた | `src/datasource/save-dialog-extensions.test.ts` |
| R1 F-2 開いている別のレイヤーのファイルへ書き出せた | should | 受け入れ基準が「元のファイル」だけを挙げていた。書き込み先がアプリの持つほかの何かと重なるかは、考えなかった | 台帳: ファイルに書くコマンドを足すときは、`src-tauri/src/export.rs` の判定を使う。保存先を、開いている全部の点群のファイルと、その変換元のファイルに比べる。時間のかかる書き込みでは、置き換える直前にもう一度比べる。上書きした後に元のファイルを開き直す操作まで確かめる。次に書き込みを足すのは GP-1b と PJ-4 である | この行。直しは `1503ee2` |
| R1 F-3 読み取りの失敗が「保存できませんでした」と出た | should | 読みと書きの失敗を `CopyError::Io` の1種類にまとめた。失敗のテストは文の一部だけを見ていて、どちら側の失敗かを区別しなかった | テストと型: `Read` と `Write` に分け、文の全体をテストで固定した | `export.rs` の `a_failure_to_read_names_the_source_and_keeps_the_old_file`・`a_failure_to_write_names_the_destination`。`557c719` |
| R1 F-4 写しのループの中の中止の判定を外しても、テストが全部通った | should | 写した後にも中止の判定があるので、中止のテストはそちらで通った。壊して確かめる対象に、この判定を入れなかった | 決まり: AGENTS.md の「入力を断る検査を足したら、検査ごとに…一時的に外して落ちることを確かめる」と同じ扱いにする。Rust の判定は、同じ結果になる判定が2つあるときも1つずつ外す。今回の判定はテストを足した | `export.rs` の `a_cancel_stops_the_copy_before_the_rest_of_the_file`。`e9826b8` |
| R1 F-5 ADR-0025 の表の文と行番号、改訂の節の説明が、コードと合わなかった | should | 口を足した後、`check:docs` が落ちた2行だけを直し、表を読み直さなかった。この検査が見るのは、行の近くに識別子の宣言があるかだけである | 仕組みにしない（下の理由） | 直しは `368b12e` |

- F-5 を仕組みにしない理由: 行番号を1行も違わないことまで検査すると、行を足しただけの無関係な PR でも ADR を直すことになる。行番号を書かない形にするには、`check-adr.mjs` の表の読み方と、対象の ADR の表を全部変える必要がある。どちらにしても、今回の害の大きい方だった「文が正しくない」は見つからない。行がずれても、表の識別子で検索すれば宣言に着く
- 限界（F-1）: テストが読むのは `tauri.ts` だけである（ダイアログの API を import できるのがこのファイルだけなのは、ESLint が検査する）。`save` を別の名前で import した呼び出しは拾わない。Windows のダイアログの実際の動きは確かめない

### PR・CI の監査の指摘（PR #28。監査 R3 で APPROVE）

F-1、F-2、F-5 の根本原因は同じである。書き出し先のファイルに、ほかの処理が何を結びつけているか（変換の目印、変換のキャッシュ、開いているプール、変換元）を並べなかった。直した後も、その直し方が次の操作で何を起こすかを追わなかった。F-6 の原因は別で、書き込みの間も状態が変わることを考えなかった。

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| PR R1 F-1 変換結果に上書きすると目印が残り、元のファイルを開くと別の点群が出た | must | 保存先の隣に変換の目印があることを、書き出しの側で考えなかった。受け入れ基準も、書いた直後のファイルの中身だけを見ていた | テスト: 開く・閉じる・変換結果へ書き出すを4回並べる全部の順番（81 通り）で、元のファイルを開くと元の点群が出ることを確かめる。目印を消す行を外すと落ちた | `src-tauri/src/copc_state.rs` の `no_order_of_opening_closing_and_exporting_loses_saved_points_or_shows_other_points`。直しは `3c3e7e2` |
| PR R1 F-2 変換して開いた点群の、元の `.laz` を上書きできた | must | 「開いているファイル」を、プールが持つパスだけで考えた。利用者が開いたのは変換元で、プールが持つのは変換結果である | テスト: 変換元を保存先にすると断ることを、1ファイル、複数ファイル、同じ出力先になる2ファイルで確かめる | `copc_state.rs` の `export_refuses_*` と `export_keeps_refusing_*`。`e6c74f3` |
| PR R2 F-5 F-1 の直しで、保存した点群が後の変換で黙って消えるようになった | must | 目印を消すと次の変換がどう動くかを追わなかった。F-1 のテストは「目印が消える」までで、次に開く操作を含まなかった。作業役、監査役、メインの全員が見落とした | テスト: F-1 と同じ総当たりで、利用者が保存した中身が後の操作で変わらないことを確かめる。隣のファイルの判定を外すと落ちた（この判定は、変換結果をいつもキャッシュに置くようにした R5 で消えた。テストは残っている） | 同じテスト。直しは `363a817` |
| PR R2 F-6 保存先が開いているかを、開始のときに1回だけ確かめた | should | 書き出しは長くかかり、その間も画面は操作できることを考えなかった | テスト: 写している途中で保存先を開くと断り、保存先と目印が変わらないことを確かめる | `copc_state.rs` の `a_destination_opened_while_the_export_runs_is_left_as_it_was`。`29bc016` |
| PR R4 F-2 開いている途中のファイルを、消すことも上書きすることもできた | should | 「開いている」を、開き終えて表に載ったファイルだけで考えた。main の変更で、2本目以降のリーダーを後から開くようになったことと組み合わせなかった | テスト: 開いている途中に消す操作と書き出しを割り込ませ、断ることと、その後に2本目が開けることを確かめる | `converted_files.rs` の `a_conversion_that_is_being_opened_is_kept_and_stays_readable`、`copc_state.rs` の `export_refuses_a_file_that_is_being_opened_and_what_it_was_converted_from` |
| PR R4 F-3 変換結果のフォルダの中のリンクをたどり、外のファイルを消せた | should | 画面から来るパスだけを疑い、フォルダの中身は自分が作った物だと決めていた | テスト: フォルダへのリンクを置き、一覧に出ないことと、消してもリンク先が残ることを確かめる | `converted_files.rs` の `a_link_to_another_folder_is_neither_listed_nor_followed_when_removing` |

- AGENTS.md に決まりは足さない。今回の壊れ方はテストで捕まる。次に書き込みを足す GP-1b と PJ-4 では、ループの監査の表の「R1 F-2」の行に書いた条件を、シートの受け入れ基準に入れる
- 総当たりのテストの限界: 変換は、目印の判定を写した形で模している（`decide_and_start` は `AppHandle` が要る）。操作は3種類で、元のファイルの編集、元のファイルへの書き出し、変換結果を直接開く操作は入れていない。4回で約 1.5 秒かかり、種類か回数を増やすと数秒を超えるためである。N-5（変換結果だけを消すと、残った目印で変換済みとみなす。main からある不具合）は既知として、この並びに入れていない

## SB-1（2026-12-29、監査: R1 で APPROVE、再発防止: R1 で APPROVE 2026-12-29）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 タスクシートの記録に書いた2つのクラス名が、アプリの CSS に入った（36,715 → 36,792 バイト） | should | 2つあった。①Tailwind が `.storybook/` のクラス名を拾うことは作業中に分かったのに、同じことがシートの文にも起きると考えなかった。②`dist` を比べる相手を base にせず、story を一時的に外したビルドにした。両側に同じシートがあるので、差が出なかった。比較は記録を書く前でもあった | 今回は入れていない。案（未実施）: `src/index.css` の Tailwind の読み込みに `source("./")` を付け、読む範囲を `src/` に絞る | 別のタスクにする（`src/index.css` は SB-1 の範囲の外） |

別のタスクでは次のことを確かめる。

- 監査役の実測では、範囲を絞ると CSS は 35.63 kB になり、base と HEAD で同じになった。画面が崩れないかは確かめていない
- `.storybook/` は範囲の外になる。`preview.tsx` が使うクラスが Storybook で効くかを確かめる
- story は `src/` の中にあるので、範囲を絞っても story のクラス名はアプリの CSS に入る
- 仕組みが入るまでは、同じことを防ぐ物が無い

## SB-2（2026-12-31、監査: R1 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 撮影の失敗の判定を外しても、テストが全部通った。記録も、`capture.mjs` を調べていないことを書いていなかった | should | 壊して確かめる対象を自分で選び、手で確かめた `capture.mjs` を入れなかった。UI-3 の F-2（推定）と EX-1 の R1 F-4 も、確かめる対象から漏れていた | テスト: 失敗の判定を切り出してテストする。スクリプト: `wiring-mutations.mjs` が、変えたのに対象に入れなかったソースの名前を最後に出す | `scripts/pr-screenshots/capture-story.test.mjs`・`529d6ed`、`scripts/wiring-mutations.test.mjs`・`95d927b` |
| R1 F-2 画像のブランチが、普通の clone と全部の履歴を取る CI の取得量を増やすことを、ADR に書いていなかった | should | ブランチを置く側だけを考え、それを取得する側を並べなかった | 仕組みにしない。増え続ける物をリポジトリに置く決定はまれで、機械で見分けるのも難しい。影響と見直す条件を ADR に書いた | `TaskSheets/ADR-0027-storybook.md` の「引き受けること」 |

## IC-1（2026-12-30、監査: R1 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| F-1 原本が同じでも `npm run build:icons` のたびに `icon.icns` の差分が出る | should | 画像を作り直すコマンドを足したとき、2回続けて実行して差分が出ないかを確かめなかった | 注意: 差分を戻すことを文書に書いた。並び順は Tauri の CLI が決めるので、スクリプトで直すほどの手間はかけない | `docs/book/src/distribution.md` の「アプリのアイコン」 |

## CP-9（2026-12-29、監査: R3 で APPROVE、再発防止: RP R1 で APPROVE）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 wasm の読み込み中に届いた中止が消えた | must | Worker を作る時期を遅らせたのに、起動が済んでいることを前提にしていた手順（中止）を洗い出さなかった。前は点群を開いた時点で読み込みが済んでいたので、隙間が見えなかった | テスト: 読み込みが終わらない wasm の代役で、開始と中止を続けて送る。処理の開始は `beginJob` の1か所にまとめ、中止の扱いを処理ごとに書かない形にした | `src/datasource/copc-worker-cancel-while-loading.test.ts`、`src/datasource/worker/state.ts` |
| R1 F-2 失敗した変換の下見が、断面を見ると消えた | should | 「開く」要求の意味が、画面の操作から断面の準備にも広がったのに、作り直しの判定（`needsFreshWorker`）を見直さなかった | テスト: トラップの後の断面図で Worker が残ることと、断面線では新しい Worker で開いてから計算すること。R2 の G-1 も同じ見落としなので、開き直せない点群で表示用の Worker を作り直し続けないことも足した | `src/datasource/web-recovery.test.ts` |

## LZ-1（PR #32、2026-12-30。入れずに LZ-3 と LZ-2 で置き換えた。監査: R2 で APPROVE、再発防止: RP R1 で APPROVE 2026-12-30）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 LASzip の項目が実際より大きい長さを宣言すると、点の位置がずれたまま `Ok` を返した | must | 4箇所にあった「伸長器の実際の長さと点レコード長を比べる」検査を、伸長器を作る所の1つにまとめ、前に動かした。動かした先で比べたのは VLR が宣言する大きさの合計で、比べる値が変わったことに気づかなかった。AGENTS.md の「検査を重複として消すときは前後を比べる」（PJ-1）は、消すときだけの決まりで、置き換えに当たると読まなかった。当てはめても捕まえにくい。ずれるには項目の大きさと点レコード長の2欄を組で書き換える必要があり、乱数の比較はまず当たらない | テスト: `laszip_items_that_decode_to_another_record_length_than_they_declare_are_refused`（`copc-reader` と `pcv_core`。監査役）と `las_readers_refuse_laszip_items_that_decode_to_another_length_than_they_declare`（順次と並列の `las::Reader`）。`points.rs` と `details.rs` を R1 の形（`3932afe`）に一時的に戻すと、2件とも落ちた。決まり: AGENTS.md の PJ-1 の行に「検査を動かす・まとめる・置き換えるときは、前と後の検査が比べる値を記録に並べる」を足した | 直し・テスト: `4f99af0`。決まりはこの節と同じコミット |
| R1 F-2 EVLR が壊れたファイルでアプリが終了しうることを、利用者が踏む経路まで書かなかった | must | `las::Reader` が終了することは確かめたが、どの操作がそこを通るかは呼び出し元を開かず、「取り込みと Web の変換」と短く書いた。実際はファイルを開く操作とツールの大半が通る | 決まり: AGENTS.md の「文書に書く事実」の行に「残った問題に『終了する』『壊れる』と書くときは、呼ぶ場所を grep して操作ごとの経路を書く」を足した。仕組みにしない部分: 書いた経路が足りているかは機械で見られない。壊れ方そのものは LZ-2 で直し、テストで固定する | 直し: `8580ab2`。決まりはこの節と同じコミット |
| R1 F-3 残る panic は `catch_unwind` で受け止められると書いた。wasm32 では受け止められない | should | 入口の実装を開かず、対象（ネイティブと wasm32）も分けずに、ネイティブの動きを全体の動きとして書いた。既にある「書く前にコードを開いて確かめる」に従っていなかった | 決まり: F-2 と同じ行（ネイティブと wasm32 を分ける）。テストは置かない。Web の Worker で panic させる入力を固定するには、直していない panic に頼ることになる | 直し: `8580ab2` |
| R1 F-4 ダイアログがまた出る時間を「30秒の間」と書いた。実際は閉じても出続ける | should | 画面で見た範囲だけから時間の限りがあると書き、要求し直すコード（`src/renderer/node-loader.ts` の `setWanted`）を開かずに書いた | 仕組みにしない。「『確かめた』には根拠を添える」「文書に書く事実はコードを開いて確かめる」が既にあり、守らなかった。画面で見た事の書き方は機械で見られない。動きそのものは後続のタスクで直す | 直し: `8580ab2` |
| R1 F-5 並列の `seek` の 0 埋めをやめた変更に、テストがなかった | should | 「直した16箇所を1つずつ戻した」の一覧を、断る・上限を置くという直しから思い出して作った。返す値が変わった所は一覧に入らず、差分と突き合わせなかった。配線の変異の道具は TypeScript だけを見る | テスト: `seeking_into_the_last_fixed_size_chunk_gives_the_remaining_points_and_no_more`（0 埋めを戻すと落ちる）。決まり: AGENTS.md「戻して確かめたと書くときは、差分のまとまりを全部並べる」。Rust の変異を自動でかける道具は作らない（まとまりを1つだけ戻すとコンパイルできない所が多く、このタスクの大きさに見合わない） | 直し・テスト: `4f99af0`。決まりはこの節と同じコミット |
| R1 F-6 点レコードが大きいファイルで確保する量を、測らずに「数百 MiB」と書いた | should | 項目の大きさの合計に上限（65,535 バイト）を足したのに、上限に近い入力で量を測らなかった。AGENTS.md の「大きさの上限を決めた入力は、上限いっぱいの悪い形を通したときのメモリもテストする」（PJ-1）があり、守らなかった | テスト: `one_decompressor_for_65000_extra_bytes_stays_under_700_mib`（このPCで 633,462,206 バイト）。決まりは上の PJ-1 の行で足りる | テスト: `a30057d` |

- この節のコミット番号は PR #32 のもので、main の履歴には無い
- 限界（F-1）: 決まりは人が値を並べることに頼る。テストはこの置き換えだけを固定する
- 限界（F-5）: 差分のまとまりの並べ漏れは、監査役が差分と突き合わせるまで分からない
- 限界（F-6）: テストは伸長器1つの量を見る。並列の読み方でスレッドの数だけ掛かることは測っていない（推定）

## TC-1（2027-01-01、監査: R2 で APPROVE、再発防止: R2 で APPROVE 2027-01-01）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 タップ、払って回す、タップの順で操作するとカメラが飛んだ | must | 前の実装は、指を離したときにドラッグかどうかを決め、ドラッグなら `lastTap` を消していた。今回は移動の途中で決めるようにし、離したときの処理は押下が残っている場合だけ通る形にした。離したときに書き換えていた状態を数えなかったので、`lastTap` を消す処理が通らなくなった。テストは1つの操作ごとで、操作を続けた場合を見ていなかった（AGENTS.md の「操作を重ねるものは、往復のあとも成り立つことのテストを置く」を、タップの組に当てはめなかった） | テスト: タップ、ドラッグ、長押しなどを種から決まる順に並べ、「直前の操作が使っていないタップのときのタップだけが移動する」ことを1手ごとに確かめる。`lastTap = null` を抜くと落ちる | `src/renderer/orbit-controls-pointer.test.ts`（`92f151af`） |
| R1 F-2 計測の購読を外してもテストが通った | should | 移動の可否のテストを、カットと断面の道具だけで書いた。`wiring-mutations` は変数の宣言の行を変えないので、配列に並べた2つの購読は変異の対象にならなかった。道具の出力に残らないことを、テストがある根拠にした | テスト: 計測の3種類で可否を確かめる。`wiring-mutations` が宣言の中の呼び出しを変えないことは、このタスクでは直さない（道具の変更は別のタスクにする） | `src/app/canvas-tools-touch.test.ts`（`92f151af`） |
| R1 F-3 しきい値の 10px と 5px をテストが固定していなかった | should | 上限まで動かしてそのまま離すテストだけを書いた。範囲を出た最初の移動は視点を変えないので、しきい値が小さくても結果が同じになる。定数を変えて落ちることを確かめなかった | テスト: 上限まで動かして戻す形と、1px 超えて戻す形の2つで、両側を固定する | `src/renderer/orbit-controls-pointer.test.ts`（`92f151af`） |
| 所有者の指摘 触った部品の story を作らなかった | — | 変えたのが文言だけなので要らないと判断した。CI は story の無い部品の名前を載せるだけで、落ちない | 注意: 触った部品に story が無ければ作る。CI で落とす仕組みは、このタスクでは作らない（検査の変更は別のタスクにする） | `src/ui/tools/`・`src/ui/toolbar/buttons/` の5ファイル（`6121e7ce`） |

## TC-2（2027-01-01、監査: R1 で APPROVE、再発防止: R2 で APPROVE 2027-01-01）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 Firefox でホイール1段が約 1.05 倍になる見込み | should | `deltaMode` が読む順番で変わることを考えず、Chromium の値だけで作った。テストの `wheel` は値を持つだけのオブジェクトで、順番が違っても同じ値を返した | テスト: 先に読んだ方で返す値が決まる代役を置き、点群・断面図・倍率の関数の3か所で使う。順番を戻すと3件落ちる。限界: 代役は Firefox の動きの写しで、実機では確かめていない | `src/renderer/fake-firefox-wheel.ts`（a5eb6cbc、15fcee90） |
| R1 F-2 次の版のメモに、ホイールの速さの変化と Web 版のピンチの前の動きが無かった | should | 依頼の症状（Windows 版で反応しない）からメモを書き、差分で動きが変わる操作と版を数えなかった | 決まり: 次の版のメモは、「対象」に挙げた版ごとに前との違いを差分から数えて書く。文の内容は機械で見られない | `docs/releases/next/README.md` |
| R1 F-3 断面図の `wheel`、ボタンの列の `ctrlKey`、`main.tsx` の呼び出しに、落ちるテストが無かった | should | TypeScript の配線を足したら `scripts/wiring-mutations.mjs` を実行するという AGENTS.md の決まりがあるのに、実行しなかった。作業報告の形に結果の欄が無く、抜けても報告で目立たなかった | テスト: 3つの配線を通るテストを足し、`14 mutations, 1 survived`（残りは E2E が落ちる）にした。決まりは既にあるので足さない。限界: 次のタスクで実行し忘れることは、このテストでは防げない。作業報告の形（AGENTS.md）に結果の欄を足す案があり、所有者の了承を待つ | `src/ui/section/SectionToolbar.test.tsx`（15fcee90） |

## PL-3（2027-01-01、監査: R1 で APPROVE、再発防止: R2 で APPROVE 2027-01-01）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 `src/plugin-api` だけを読むと、`tools.start` に渡す長さが表示の単位だと分からない。m のつもりで渡すと、表示が ft のときは ft として黙って実行される | should | ダイアログの中で閉じていた「値は表示の単位」という前提を、口の型にするときに型にも名前にも出さなかった。書いたのは ADR と設計書だけで、口を使う側の目で `src/plugin-api` だけを読み返さなかった | 注意: 長さの型を `DisplayLength` にし、換算の関数を `metersToDisplayLength` にした。`DisplayLength` は `number` の別名なので、m の数を渡しても型の検査は通る。新しい長さの欄に付け忘れても、機械では見つからない。ブランド型にすれば、ただの数を渡したときに型の検査で落とせる（監査 R2 が写しで確かめた）。入力欄を読む所と定数にキャストが要り、プラグインを書く人が覚えることが増えるので採らない。単位の取り違えがまた起きたら、ブランド型にする | `src/plugin-api/index.ts`。この節と同じコミット |
| PR #59 触った部品に story が無いまま PR を出した（所有者の指摘） | should | 決まりに「書かないときは理由を書く」という例外があり、メイン・作業役・監査役の3者が「見た目を変えていない」という理由を通した | 決まり: AGENTS.md の「PR の画面の欄」を改め、story が無ければ作ることにして例外を消した。`pr:screenshots` は story の無い部品の名前を「画面」の欄に載せる | `AGENTS.md`（`5b4bf4e1`）。story はこの行と同じコミット |

## CL-1（2027-01-01、監査: R1・R2 で CHANGES_REQUESTED、再発防止: R1 の分は R2 で承認）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 隠した分類の知らせが、赤い「エラー」のダイアログで出た | must | ツールが利用者に文を出す手段として `reportError` しか見つけられず、それを使った。`reportError` の件数が増えるとダイアログが開くこと（`src/app/shell-dialogs.ts` の `showCurrentErrors`）は開いて確かめず、「エラーログに出る」と書いた。単体テストは `reportError` が呼ばれることを期待し、R1 と R2 の画面はレイヤー欄だけを撮って、分類を隠したままツールを動かした画面を1枚も撮らなかった | テスト: E2E は、分類を隠して書き出し、ラスタ化、間引きを動かし、「エラー」のダイアログが出ないことを見る。知らせは R2 の直しでツールの経路から外してレイヤー欄の文にし、R9 で文そのものをなくした。仕組みにしない部分: 正常な知らせを `reportError` に渡すことは、型や lint では見分けられない | `e2e/web-classes.spec.ts`（6ff9ba74） |
| R1 F-2 設計書の描画の章と renderer の章に、隠す分類が無かった | should | 直す設計書を、機能の流れを書く `flows/layers.md` だけだと決めた。引数を足した `writeColorSettings` や、足した欄の名前で `docs/` を grep しなかった | 仕組みにしない。設計書の引数の並びや欄の一覧がコードと合うかは、機械で見ていない。古い事実を直すときに grep する決まりは AGENTS.md にある | e7f31ca2 の次の設計書のコミット（d2d06492） |
| R1 F-3 変換中に隠した分類が戻ることが、利用者向けのメモに無かった | should | シートの「残っていること」を書いた後にメモを書き、残っていることを上から写して突き合わせなかった | 仕組みにしない。利用者が気づく制限かどうかの判断は機械でできない | e7f31ca2 |
| R1 F-4 「全部表示」を押すとフォーカスが `body` に落ちた | nit | 「押せない」を `disabled` で作り、押した直後にそのボタン自身が押せなくなることを考えなかった | ボタンは R8 でなくした。テスト: E2E は、親のチェックを Space で押した後もフォーカスが残ることを見る | 4fea0e25、eb44a637、a7c92d0d |
| R1 F-5 知らせに分類が全部並んだ | nit | 文のテストが1〜2種類の例だけで、多い場合の文を見なかった | 仕組みにしない。分類の名前を並べる文を R4 でやめたので、文もそのテストも無くなった | 6966afe3、6ff9ba74 |
| R1 F-6 44px と下の余白を消しても、テストが落ちなかった | nit | 見た目の条件を、画面を測った記録だけで済ませた | テスト: E2E が幅 375px で高さと重なりを見る。余白を消すと落ちることを確かめた | eb44a637 |
| R1 F-7 1つずつ外す場合と「これだけ」で、後から見つかった分類の扱いが違う | nit | 仕様どおり（下の理由） | 見送り。「これだけ」は後から見つかった分類も隠すと指示で決まっていて、チェックを1つ外す操作はその分類だけを隠す。違いを画面で伝えるには常に出る説明の文が要り、狭いパネルに置くほど起きる場面ではない（推定） | なし |
| R2 F-8 Web 版の書き出しで知らせが出なかった | must | 知らせを進捗のダイアログに移したとき、前は知らせが出ていた経路（各ツール、書き出し、ラスタ化、Web 版とデスクトップ版）を並べて、移した後も出るかを比べなかった。Web 版の書き出しは進捗のダイアログが出ない。出ないことに気づいた後も、報告に書いただけで直さなかった | 知らせは R9 で所有者の決定によりなくしたので、経路ごとに出るかを見るテストも無い | 6ff9ba74 |
| R2 F-9 「試しのマージで型の検査が通る」が、最後のコードでは通らなかった | must | 試しのマージの後に story を足し、マージをやり直さずに前の結果を記録に残した。結果がどのコミットのものかを、記録の所見として突き合わせなかった | 仕組みにしない。別のブランチと合わせた結果は CI に無い。記録には相手と自分の両方のコミットを書き、コードを足した後はやり直してから報告する | 下の R4 の記録 |
| R2 F-10 「地表のみ」のラスタ化でも、隠した分類を含むと出た | should | 知らせの文を、ツールが実際に使う点の条件（ラスタ化の「数える点」）を見ずに作った | ツールごとの文をやめて1文にし、R9 でその文もなくした。ツールの条件と食い違う文は出ない | 6ff9ba74 |
| R2 F-11 同名のレイヤー2つの合成で、知らせの `key` が重なった | nit | 文の中身を `key` にした。名前が同じレイヤーを考えなかった | テストなし。複数の文を並べる所を消した | 6ff9ba74 |

### CI で初めて落ちた件（PR #62）

手元の E2E の全件と監査では通っていたが、CI（2〜3fps）では `e2e/web-classes.spec.ts` の2件がやり直しを含めて毎回落ちた。CI が走ったのは PR を出してからで、それまでは手元の Windows の速い環境でしか動かしていなかった。

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| CI-1 建物を戻した後の画素が、隠す前と一致しなかった | must | 計測の後に画素を比べた。計測の結果の文字が画面の右へ伸び、比べる 16px の四角の上2行に重なった（CI の2枚の画素を比べて確かめた）。文字の大きさはフォントで変わり、手元では重ならなかった（推定） | テスト: 隠して戻す比較を、計測の前に終える。文字を大きくした手元の実行で、直す前は落ち、直した後は通ることを見た | dab8e2b6 |
| CI-2 幅を狭めた後の測定が、広い画面の配置を測った | must | `setViewportSize` の直後に1回だけ測った。React が配置を替えるのは `matchMedia` の `change` の後で、描画が遅い環境ではそれが測定より後になる（trace では、画面の大きさを変えてから 200ms で測定まで終わっていた） | テスト: 狭い画面にだけある要素が出るのを待ち、スクロールと測定を `toPass` でまとめる。`change` の通知を 600ms 遅らせると、直す前は CI と同じ数値（112 と 311.25）で落ち、直した後は通る | dab8e2b6 |
| CI-3 計測のレイヤーができるのを5秒しか待たなかった | must | 点を選ぶ処理も描画の速さに左右されるのに、画素の比較だけを30秒待ち、計測の結果は既定の5秒で待った。CI-1 と CI-2 を直したとき、同じファイルのほかの待ち時間を見直さなかった | テスト: 点を選んだ結果を待つ2か所を、描画の待ち時間と同じ30秒にした。仕組みにしない部分: どの待ち時間が描画の速さに左右されるかは、機械で見分けられない | `e2e/web-classes.spec.ts`（この節と同じコミット） |

仕組みにしないこと: 遅い環境を手元の E2E に常に足すと、全件が遅くなる。画面の大きさを変えた後と、画面に文字が出た後の比較は、書くときに順と待ち方を見る。

同じ書き方はこのファイルでほかに1か所、子の行の位置を1回だけ測る所にあった。R9 で知らせの文をなくしたので、その確認も消した。

## AO-2・AO-1（2027-01-01、監査: R1 で CHANGES_REQUESTED、R2 で APPROVE、再発防止: 承認待ち）

| 指摘 | 重さ | 根本原因 | 防ぐ仕組み（種類: テスト / lint / CI / スクリプト / 決まり / 注意） | 置いた場所・コミット |
|---|---|---|---|---|
| R1 F-1 GPU のエラーで描けなかったフレームを「描いた」と記録し、画面が黒いまま残った | must | 描く命令を出せたら画面に出たとみなした。GPU の検証エラーとメモリ不足が後から届くことを、描かない条件を決めるときに数えなかった | テスト: エラーが知らされた後の次のフレームで描き直すことを2件で確かめる（偽の device のテストで、実際の GPU と画面は未確認） | `src/renderer/point-cloud-renderer-redraw.test.ts`（`2a7f520c`） |
| R1 F-2 描かなかったフレームの間隔を除く配線を壊してもテストが通った | should | 間隔を点予算に使わない決まりを、renderer を通して確かめていなかった。`wiring-mutations` は値の差し替えをしないので、`previousFrameDrawn` に渡す値は変異の対象にならない | テスト: 描かないフレームの後に `recentFrameDeltasMs` が増えないことを renderer を通して確かめる | `src/renderer/point-cloud-renderer-redraw.test.ts`（`cdcc2609`） |
| R1 F-3 描き直しの条件の足し忘れを見つけるテストが無かった | should | 画面に出る物を人が並べて比較の対象にし、並べ漏れがあると古い画面が残ることを確かめる手段を作らなかった | テスト: 描かなかったフレームを強制で描き、最後に描いたときの命令と比べる。画面を変える公開メソッドは型で一覧にし、足して一覧に入れないと型の検査が失敗する。命令を比べるだけで、実際の GPU と画面は未確認 | `src/renderer/point-cloud-renderer-skipped-frames.test.ts`（`2dc30303`） |
| R1 F-4 次の版のメモの画像に `fps:22` が写り、悪くなったように見えた | should | 画像を撮った後に AO-1 を足して fps の出方が変わったが、撮り直すかを見直さなかった | 仕組みにしない。画像がどのコードの画面かは機械で確かめられない。撮ったコミットをシートに書き、画面の出方を変える直しを足した後は画像を見直す | `docs/releases/next/images/ao-2-still-after.jpg`（`f0b96b4a`） |
| R1 F-5 前提が変わった文書と計測の道具の注意が残っていた | should | 「毎フレーム描く」をやめる直しで、その前提を使う文書と道具を探さなかった（ADR-0011 と、止まっている間のフレーム間隔を測る `scripts/igpu-bench/bench.mjs`） | 仕組みにしない。前提に頼っている文章と道具は機械で見分けられない | `TaskSheets/ADR-0011-gpu-error-visibility.md`・`TaskSheets/BENCH-igpu-thinkbook.md`（`6cf38a45`） |
| R1 F-6 グリッドと地平線の線の太さを渡す行を消してもテストが通った | should | `wiring-mutations` の基点にした `8010bec9` が作業の途中のコミットで、それより前の `b5328ce4` で変えた線の太さの行が、変異の対象から外れていた。差分が無いファイルは「渡していないファイル」の一覧にも出ないので、「0 survived」を見ても気づけなかった | テスト: 線の太さが uniform に書かれることと、直近のフレームの縦横比を確かめる。決まり: 監査に出す前の `wiring-mutations` は、基点を `origin/develop` にし、変えたソースを全部渡す（`AGENTS.md` に足すかは所有者に確認中） | `src/renderer/background-pass.test.ts`・`src/renderer/last-frame.test.ts`（`dbe7199b`） |
| CI-1 止まっている間に読み込む点のテスト3件が、CI でだけ落ちた（PR #64） | must | 同時に読み込む数は CPU のコア数で決まる（`node-loader.ts` の `defaultMaxConcurrent`）。手元の PC はコアが多く、1フレームで6つ頼めたが、4コアの CI では4つまでだった。テストが「1回で頼む数」を、読み込みの枠だけで決まると考えていた | テスト: 同時に読み込む数をテストの中で8に固定した。コア数を4に見せた手元の実行で、直す前は同じ3件が落ち、直した後は通ることを見た。仕組みにしない部分: 手元の全件を4コアでも走らせると時間が倍になるので、CI に任せる | `src/renderer/point-cloud-renderer-layers.test.ts`（この行と同じコミット） |

仕組みにしないこと（F-4・F-5）は、直した後に前提が変わった物を人が見直す。
