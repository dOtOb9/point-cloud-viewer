# CP-9: Web 版で、処理の間も点群を読み込めるようにする

- 元: [CP-0](./CP-0-processing-survey.md)。MP-1（`feat/mp-1-gsi-map`）も `web.ts` と `copc.worker.ts` を変えているので、MP-1 のマージの後に始める

## 目的

Web 版でカットや DTM を実行している間も、視点を動かした先の点が出るようにする。

## いまの形

- Web 版は開く・ノードの読み込み・断面・変換・カット・間引き・DTM・ラスタ化を、全部1つの Worker（`src/datasource/copc.worker.ts`、作るのは `src/datasource/web.ts:134`）で動かす
- `src/datasource/worker/tools.ts` の `finish()`（83・201・288 行）、断面図の読み込み、`job.advance()` の1回分は、終わるまで Worker を離さない。その間に頼まれたノードは待たされる（コードから読み取った。長さは測っていない）
- GitHub Pages では `SharedArrayBuffer` を使えない（ADR-0020）。Worker の間でメモリを共有する方法は採れない

## 進め方

1. ブラウザで autzen のカットと DTM を実行し、その間にノードの読み込みが待たされる時間の最大を測る
2. 最大が 200 ms を超えたら、ツールと変換を2つ目の Worker に移す。超えなければ、変えずに測った結果だけを記録する

## 方針（2つ目の Worker を作る場合）

- 同じ `copc.worker.ts` を2つ起動し、片方はノードの読み込みと断面、もう片方はツールと変換に使う。2つ目は最初にツールか変換を使うときに作る
- OPFS の同期ハンドル（`createSyncAccessHandle`）は、同じファイルを2つの Worker から同時に開けない場合がある。ツールの元のファイルが変換済みの COPC（OPFS にある）のときの読み方を、先に調べて記録に書く

## 範囲

触ってよい: `src/datasource/web.ts`、`src/datasource/copc.worker.ts`、`src/datasource/worker/`、それぞれのテスト、`e2e/`、このシートの記録

## 受け入れ基準

- **AC-1** 1 の計測の結果を、コードを変える前に記録に書く
- **AC-2** 変えた場合、カットと DTM の間にノードの読み込みが待たされる時間の最大を同じ方法で測り、200 ms 以下になる
- **AC-3** 中止、進捗、エラー、Worker の起動の失敗からの復帰（`e2e/web-worker-recovery.spec.ts`）が、両方の Worker で動く
- **AC-4** 変換済みの COPC と、手元のファイルのどちらを元にしても、全部のツールが最後まで動く（`e2e/web-tools.spec.ts`）
- **AC-5** 2つ目の Worker を足した後のメモリを測り、記録に書く。スマホの実機で確かめられなければ「未確認」と書く
- **AC-6** `npm run check:all` が全部 OK

## 確かめ方

- 上のテストと計測
- 所有者の確認手順: Web 版で autzen の DTM を作り、その間に視点を動かして、移動した先の点が細かくなること

## 記録
