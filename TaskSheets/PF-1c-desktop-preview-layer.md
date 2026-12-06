# PF-1c: デスクトップで、変換中の下見を仮のレイヤーとして描き、変換が終わったら COPC に切り替える

- 元: `TaskSheets/ADR-0024-progressive-open.md`（承認 2026-12-03）の「全体の流れ」「ADR-0022/0023 との整合」、`PLAN-2026-11.md` の 9
- PF-1 の分け方:
  - PF-1a（レンダラの口）: 完了
  - PF-1b（下見を `DataSource` の `onPreview` まで）: 完了
  - **PF-1c（このシート）**
  - PF-1d（Web）
  - PF-1e（メモリの監視と手放す順）
- 方針:
  - デスクトップの単一 LAS/LAZ だけ。Web は `onPreview` を呼ばないので、Web の画面は変わらない。
  - コードにコメントを書かない。push しない。

## いまの形（メインが読んで確かめたこと、2026-12-06 の main `ec09e63`）

- `src/app/open-files.ts` の `runOpen`（60 行）:
  - `source.prepareToOpen(items, { tempDir, isMobile, onConverting, onProgress })` を await し、終わってから `addOpenedLayer`（128 行）で COPC のレイヤーを足す。
  - `onPreview` は渡していない。
- `DataSource.ts` の `ConversionPreview`（44 行）:
  - 中身: `conversionId`・`totalPoints`・`hasColor`・`boundsMin/Max`・`nodes: PreviewNodeInfo[]`（`positionKey` つき）・`replacements`・`readNode`・`discard`。
  - 最初の1回はすぐ届き、そのあとは 500 ms 以上空けて届く。最後の1回は `conversion-done` より先に届く。
- レンダラの口（PF-1a）:
  - `addLayer`・`replaceLayerHierarchy(layerId, hierarchy, replacements)`・`getLayerStats(layerId)`（描画点数・ノード数・読み込み中・待ち）・`getPointBudget()`。
- レイヤーの一覧は `src/state/layers.ts` の `ViewerLayer`（30 行）。仮のレイヤーを表す欄は無い。
- 構成の負債（PF-1b の監査の F-4）:
  - `pcv://preview` の読み出しは、保管庫の錠を握ったままセル1つ分を写す。
  - 16×16 の格子では、1セルの点数に上限が無い。

## 範囲

触ってよい:
- `src/app/`（開く流れ、下見の状態の遷移。新しいモジュールとテスト）
- `src/state/`（配線と一覧の欄）
- `src/ui/`（レイヤーの一覧の「下見」の印、ツールのボタンのグレーアウト、下見を消す前の確認）
- `src/renderer/`（要るなら、口の小さな足し。行数の上限を守る）
- `crates/pcv-convert/examples/`（計測）
- ADR-0024 の末尾の改訂の節
- このシートの記録

触らない:
- `src-tauri/src/conversion*.rs` の振る舞い（PF-1b で作った道を使うだけ）
- Web の道（`web.ts`・`copc.worker.ts`）
- `vendor/`

## 受け入れ基準

- **AC-1（状態の遷移を純粋な関数で）** 下見の状態の遷移を、`src/app/` の純粋な関数（ADR-0022 の update の形）に書き、vitest で固定する。
  - Model: 変換の ID・段階・仮のレイヤーの ID など。
  - Msg: 下見が届いた・変換が終わった・失敗した・中止した・利用者が下見を消した・COPC が十分に描けた、など。
  - 遷移の決まり（ADR-0024）:
    - 最初の下見で、仮のレイヤーを足す。
    - 以後の下見では、`replaceLayerHierarchy` で階層を差し替える。レイヤー ID は変えない。
    - 変換が終わったら COPC のレイヤーを足すが、下見はまだ消さない。
    - 中止の後に届いた完了は捨てる。
    - 失敗したら下見は残し、エラーを出す。
- **AC-2（切り替え）** 下見を消して `discard` を呼ぶのは、次のどちらか早い方が成り立ったとき。判定は `getLayerStats` で行い、純粋な関数にしてテストする。
  - COPC のレイヤーの描画点数が、今の点予算の 1/2 以上になった。
  - COPC のレイヤーの読み込みが尽きた（読み込み中も待ちも 0）。
- **AC-3（カメラ）**
  - 最初の下見が届いたら、入力の範囲（`boundsMin/Max`）に合わせてカメラを向ける。
  - そのあとの差し替えと、COPC への切り替えでは、カメラを動かさない。
  - 往復のあとも成り立つことをテストする（差し替えを何度もしても、カメラが動かない）。
- **AC-4（仮のレイヤーの扱い）** 一覧の欄に、仮のレイヤーであることを足す。
  - 一覧には「下見」の印を出す。
  - レイヤーを元にするツールは、下見を選んでいる間はグレーアウトし、「変換が終わるまで使えません」と出す。対象は計測・選択・断面・ラスタ・間引き・フィルタ・DTM・結合。
  - 表示の設定（着色・点の大きさ・EDL）は、下見にも効く。
- **AC-5（下見を消す）** 変換の途中に利用者が下見のレイヤーを消そうとしたら、次のとおりにする。
  - 「変換も中止します」と確認を出す（ダイアログの形は HANDOFF 5 章に従う）。
  - 確認したら、変換を中止し、下見を `discard` する。
  - 取り消したら、何もしない。
  - テストで固定する。
- **AC-6（小さな入力）** 100 万点以下の入力（下見が届かない）では、今と同じ流れで COPC だけが出ることを、テストで固定する。
- **AC-7（計測。F-4 の負債）** `beer.laz` で、次を `crates/pcv-convert` の example で測り、記録に書く。
  - いちばん点の多いセルを `pcv://preview` と同じ読み出しで読む時間。
  - その間、変換の読み込みが止まる時間。
  - 値が大きい（目安: 1 回 50 ms を超える）ときは、止まって報告する（1セルの上限を入れる判断が要るため）。
  - P コアに固定する。
- **AC-8（画面）** Web の画面が変わらないことを確かめる。E2E と `scripts/ui-shots.mjs` で、作業の前後を 375px・1280px で撮る。
  - 一覧の「下見」の印と、ツールのグレーアウトの見た目は、jsdom のテストで DOM を確かめる。
  - デスクトップでの見た目は未確認とし、所有者の確認手順を記録に書く（下の「所有者の確認手順」）。
- **AC-9**
  - `npm run check:all` が全部 OK。
  - 配線を足したので、`node scripts/wiring-mutations.mjs` を `run_in_background` で走らせ、最後の行を作業報告に貼る（`check:all` と同時に走らせない）。
  - `node scripts/check-task-sheet.mjs <base>` と `node scripts/check-adr.mjs --base origin/main` を走らせる。

## 所有者の確認手順（作業役が記録に書き足してよい）

1. `npm run tauri dev` で `beer.laz` を開く。1 秒ほどで粗い点が出て、だんだん細かくなる。点滅しない。
2. 一覧に「下見」の印が出る。計測などのボタンがグレーアウトする。
3. 変換が終わると、見た目が途切れずに COPC に変わる。印が消え、ボタンが使えるようになる。
4. 変換の途中で下見のレイヤーを消そうとすると、確認が出る。消すと変換が止まる。
5. 下見を描いている間と、ない時の fps を、ステータスバーで比べる。
6. 渋谷の 1 枚（620 万点）でも、同じことを確かめる。

## 記録

（作業役が足す）
