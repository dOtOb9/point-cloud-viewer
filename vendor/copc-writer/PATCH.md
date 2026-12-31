# なぜこのクレートが vendor/ にあるのか

これは [`copc-writer` 0.9.0](https://crates.io/crates/copc-writer) の複製に、
**ファイルシステムに触れる箇所をトレイト越しに差し替える改修**を当てたもの。

- 上流: https://github.com/roteiro-gis/copc-rust
- ライセンス: MIT OR Apache-2.0(本プロジェクトと同じ。改変して再配布できる)
- 取り込み元: crates.io の 0.9.0 パッケージそのまま

## 経緯

M4-6a(`TaskSheets/M4-import-and-conversion.md`)で、この改修が

- 改修が `copc-writer` の約500行(純増分556行/変更行数合計1,128行。
  数え方で解釈が分かれる)に収まり
- ネイティブのテストが通り(振る舞いが変わっていないこと。バイト同一性で確認)
- `wasm32-unknown-unknown` でビルドできる(メモリ実装のみ)

ことをスパイクブランチ(`spike/m4-6`)で確かめた。**所有者が2026-09-30に
「実装する」と決定**し、`main` に取り込んだ(M4-6b)。詳細な調査結果・
判断表への当てはめはタスクシートのM4-6a節を参照。

## 何をしたか

`copc-writer`本体は、ファイルシステムに3箇所で直接触れていた。

1. `spill.rs`: 点レコードを吐き出す一時ファイル(`tempfile::NamedTempFile`)。
   読み戻しは`memmap2::Mmap`でファイル全体をマップする
2. `lod.rs`: octree(LOD)構築が使う一時ファイル(root・partition・order索引。
   同じく`tempfile`)。`std::fs::File`で開き直し・`seek`で読む
3. `writer.rs`: 出力ファイル(COPC本体)。一時名(`tempfile::NamedTempFile`)で
   書き、成功時だけ本来の名前へアトミックに`rename`する(`PendingOutput`)

`wasm32-unknown-unknown`には`tempfile`(OS一時ファイル)も`memmap2`
(メモリマップ)も実行時には使えない(コンパイル自体は通る。M4-6aで確認した
`memmap2`の`stub.rs`の話は下記「wasm32でのビルドについて」参照)ため、
このままではブラウザで動かせない(`TaskSheets/ADR-0006-conversion-strategy.md`
の追記参照)。

この3箇所を、`src/scratch.rs`に新設した3つのトレイトにまとめた。

```rust
pub trait ScratchFs: Send + Sync {
    fn create_temp(&self, label: &str) -> Result<Box<dyn ScratchWriter>>;
    fn create_output(&self, final_path: &Path) -> Result<Box<dyn ScratchWriter>>;
}

pub trait ScratchWriter: Write + Seek + Send + Sync {
    fn finish_temp(self: Box<Self>) -> Result<Box<dyn ScratchReader>>;
    fn finish_output(self: Box<Self>) -> Result<()>;
}

pub trait ScratchReader: Send + Sync {
    fn open_at(&self, offset: u64) -> Result<Box<dyn Read + Send>>;
    fn read_at(&self, offset: u64, buf: &mut [u8]) -> Result<()>;
    fn len(&self) -> Result<u64>;
}
```

- `ScratchFs::create_temp` / `create_output` が、今まで`tempfile::Builder`が
  直接呼ばれていた箇所を置き換える
- `ScratchWriter`(`Write + Seek`)が、今までの`NamedTempFile`/`BufWriter<File>`
  を置き換える。書き終えたら`finish_temp`(一時ファイル→読み出し用ハンドルへ)
  か`finish_output`(出力ファイル→最終確定)のどちらかを呼ぶ
- `ScratchReader::read_at`(範囲読み)が、今までの`unsafe { Mmap::map(&file) }`を
  置き換える(spillのランダムアクセス読み出し)。`open_at`が、今までの
  「同じ一時ファイルを`File::open`で開き直して`seek`する」を置き換える
  (LOD索引の読み出し)。**この`read_at`は当初`as_bytes`
  (`Result<Arc<dyn AsRef<[u8]>>>`、ファイル全体をランダムアクセス領域として
  返す)という形だったが、M4-6の実機不具合を受けて範囲読みに変えた
  (下記「M4-6 追記」参照)

### 3つの実装

- **`NativeScratchFs`**(`native-fs`フィーチャ、既定オン): 今までどおり
  `tempfile::NamedTempFile`+`memmap2::Mmap`。**振る舞いは変えていない**
  (下記「改修前後で出力が変わっていないことの確認」参照)。デスクトップ・
  Androidの変換経路(`crates/pcv-convert`)が使う
- **`MemoryScratchFs`**: OS一時ファイルもmmapも使わない、`Vec<u8>`だけの
  実装。単体テスト・`wasm32-unknown-unknown`向けのビルド可否確認に使う
- **`OpfsScratchFs`**(`crates/pcv-wasm/src/opfs.rs`。このクレートの外、
  M4-6b で追加): Web版がOPFS(`FileSystemSyncAccessHandle`)の上で動かす実装。
  `copc-writer`本体はこの実装を知らない(`&dyn ScratchFs`だけに依存する)

`native-fs`フィーチャを切ると、`tempfile`/`memmap2`への依存自体が外れる
(`Cargo.toml`で`optional = true`)。`NativeScratchFs`自身と、それを内部で
使う公開関数(`write_source`・`write_source_with_cancel`・
`write_streaming_with_cancel`・`convert_las_to_copc_streaming*`)も
`#[cfg(feature = "native-fs")]`で外れる。

**`write_copc_inner`・`write_copc_from_spill`・`build_lod_index`・
`SpillWriter`/`SpillReader`は`&dyn ScratchFs`を受け取る形にしただけで、
どちらのフィーチャでも常にコンパイルされる。** 公開APIの署名
(`write_streaming_with_cancel`等の引数)は変えていない。`pcv-convert`側は
無変更で動く(`cargo test --workspace`で確認済み)。

### M4-6b で追加した公開関数

`write_copc_from_spill_with_fs(fs: &dyn ScratchFs, path: &Path, reader:
SpillReader, params, cancel, metadata: &CopcWriteMetadata) -> Result<()>`。

M4-6aのスパイクは`NativeScratchFs`/`MemoryScratchFs`をクレート内部の
テストから使っただけで、外部の呼び出し側(`pcv-wasm`)へ`&dyn ScratchFs`を
直接渡せる公開の入口が無かった。`write_copc_from_spill`自体は最初から
`&dyn ScratchFs`を受け取る形(M4-6aの改修)だったので、薄い公開ラッパーを
1つ足すだけで済んだ。`native-fs`フィーチャの有無に関わらず常にビルドされる。

Web版(`crates/pcv-wasm`)は、点の読み込みをTypeScript側からバッチ単位で
駆動する設計にしたため(理由は`crates/pcv-wasm/src/convert.rs`のドキュメント
参照。要点: ブラウザのメインスレッド→Workerへのキャンセル通知は
`postMessage`のイベントループ経由でしか届かず、Rustの1回の長い同期呼び出しの
「途中」では受け取れないため、読み込みフェーズをJS側のループから
バッチごとに呼び出し可能にして、バッチの合間にキャンセル要求を反映できる
ようにしている)、`SpillWriter::create`/`push`/`finalize`(すべて元から公開
済み)を直接呼び、最後にこの関数で書き出しを終える。

### あえて単純化した点(元の実装との差)

出力ファイルの書き出し(`writer.rs`)は、元は`PendingOutput`が
`NamedTempFile`を保持しつつ、書き込みには`.reopen()`で別のファイル
ハンドルを使っていた(理由は元のコードには書かれていない)。この改修では
`ScratchWriter`が書き込みと確定(`finish_output`でのrename)を1つの
オブジェクトで担うようにし、別ハンドルへの`reopen`を無くした。
最終的にディスクに残るバイト列は同じ(下記の検証で確認済み)なので、
挙動を変える単純化と判断した。

## 改修前後で出力が変わっていないことの確認(M4-6a)

`crates/pcv-convert/examples/spike_make_las.rs`(M4-6aで使った、200,000点の
合成LASを作る使い捨てヘルパー。**`main`には入れていない**、スパイク限定)で
合成LASを作り、`crates/pcv-convert/examples/convert_streaming.rs`で
(1)この改修を当てる前の`copc-writer`(crates.io版、無改造)、
(2)この改修を当てた`vendor/copc-writer`(`NativeScratchFs`使用)の
両方に通した。結果はタスクシートのM4-6a節に記録した
(出力ファイルのSHA-256ハッシュが一致、hierarchyのノード構成が一致)。

**M4-6bでは、この確認を`crates/pcv-convert`の自動テストとして残した**
(`crates/pcv-convert/tests/streaming_conversion.rs`の
`native_output_hash_matches_recorded_value`)。小さな合成LAS(決定的な
座標・複数ノードに分かれる程度の点数)を変換し、出力バイト列のハッシュを
固定値と比較する回帰テスト。ハッシュが変わったら、`NativeScratchFs`の
挙動が変わった(意図した変更か、退行か)ことを意味する。

## wasm32-unknown-unknownでのビルドについて(M4-6a)

無改造の`copc-writer` 0.9.0も含め、`tempfile`・`memmap2`は
**コンパイル自体は`wasm32-unknown-unknown`で通る**(`memmap2`は
`unix`/`windows`以外で`src/stub.rs`という「全メソッドが
`Err(Unsupported)`を返すダミー実装」に切り替わるため)。「ビルドできるか」は
判定基準として機能しなかった。実質的な価値は、`MemoryScratchFs`が
OS依存のAPIを一切使わない(`Vec<u8>`・`HashMap`・`Mutex`のみ)ため、
実行時にも動く見込みがあるパスを`native-fs`頼みのパスから切り離せたこと
にある。詳細はタスクシートのM4-6a節5節を参照。

## M4-6 追記: 実機不具合「数千万点でunreachable」とas_bytesの廃止(2026-10-01〜02、Sonnet)

### 症状(所有者の実機、Chrome、数千万点の入力)

```
変換に失敗しました: unreachable
```

### 原因

`crates/pcv-wasm/src/opfs.rs`の`OpfsTempReader::as_bytes`(当時)は、
一時ファイル(spill。1点あたり50〜60バイト)の中身を`vec![0u8; len]`へ
**丸ごと**読み込んでいた。`ScratchReader::as_bytes`はM4-6aの時点で
「`copc-writer`本体が元々mmapでファイル全体を1つのスライスとして扱う
作りだったので、その形を引き継いだ」API(上記「3つのトレイト」節の
コメント参照)で、ネイティブ実装(`NativeScratchFs`、mmap)はOSがページ
単位で必要な部分だけを載せるため問題にならなかったが、**OPFSには
mmap相当のAPIが無い**ため、OPFS実装はこの「ファイル全体を1つのスライス
として扱う」契約を、丸ごとメモリへ読み込むことでしか満たせなかった。

数千万点の入力ではspillが数GBになり、wasm32-unknown-unknownのアドレス
空間(実務上4GiB未満)を超えて`vec![0u8; len]`の確保が失敗し、
`std::alloc::handle_alloc_error`→`unreachable`でwasmごと即座に停止した
(メモリ確保の失敗はRustのpanic機構を通らないため、`init_panic_hook`が
あってもメッセージが出なかった)。

これはM4-1で退けた「メモリが点数に比例する」問題が、Web版で形を変えて
戻ってきたものである。

### M4-6aの調査が見落としていたこと

M4-6aは「改修前後で出力ファイルがバイト同一である」ことを検証基準にし、
これは満たされていた(アルゴリズム本体は変えていないため)。**しかし
出力の一致は、読み込み中にどれだけのメモリを同時に保持するかについては
何も保証しない。** `as_bytes`というAPI自体が「ファイル全体をメモリ上の
1つのスライスとして返す」契約である以上、ネイティブ(mmap)なら無害でも、
mmap相当の手段を持たない実装(OPFS)に対しては原理的に「全体を読み込む」
以外の実装のしようがなかった。M4-6aのスパイクは`MemoryScratchFs`
(`Vec<u8>`だけの実装。これも全体保持が前提)でしか動作確認しておらず、
OPFS実装はM4-6bで初めて書かれたため、この構造的な問題はM4-6bの時点でも
見過ごされた。**「出力が一致する」ことと「メモリの使い方が妥当である」
ことは別の軸であり、前者だけを確認基準にしたことが、この不具合を
最後まで見つけられなかった理由である。**

### 直したこと

1. **`ScratchReader`から`as_bytes`を廃止し、`read_at(offset, buf)`
   (範囲読み)と`len()`を追加した。** `spill.rs`(`as_bytes`の唯一の
   呼び出し元だった)は、`xyz_at`が24バイト(x/y/z)、`record_into`が
   レコード幅ぶんだけを、その都度`read_at`で読む形に変えた。
   `record_into`用に小さな再利用バッファ(`RefCell<Vec<u8>>`)を1つ
   `SpillReader`に持たせ、呼び出しのたびにアロケートしないようにした。
   `lod.rs`は元々`open_at`(逐次読み出し)しか使っておらず、無変更
2. **ネイティブ実装(`SharedBytesReader`、`NativeScratchFs`/
   `MemoryScratchFs`が共有)は、`read_at`をmmap(またはVec)上の
   スライスを範囲ぶんだけコピーするだけで実装した。** mmapは今までどおり
   OSがページ管理するので、性能特性は変えていない。ネイティブの出力が
   バイト単位で変わらないことは、既存の回帰テスト
   (`crates/pcv-convert/tests/streaming_conversion.rs`の
   `native_output_hash_matches_recorded_value`)で確認した(引き続き成功)
3. **OPFS実装(`crates/pcv-wasm/src/opfs.rs`)は、`read_at`を
   `FileSystemSyncAccessHandle::read`に`at`オプションを渡して必要な範囲
   だけ読む形にした。ファイル全体を一度もメモリに載せない。**
   頻繁な小さい読み(1レコード=数十バイトごとのJS往復)を抑えるため、
   64KiBブロック×最大64個(合計4MiB固定。点数・ファイルサイズによらず
   一定)のLRUブロックキャッシュ(`ReadCache`)を追加した
4. **`init_panic_hook`が変換用のWorkerで呼ばれているかを確認した。**
   `#[wasm_bindgen(start)]`により、`init()`解決時にwasm-bindgenの生成
   コードが既に自動で1回呼んでいた(`src/datasource/copc.worker.ts`の
   `ensureWasmReady`は変換・COPC読込どちらの前にも`init()`を待つため)。
   この自動呼び出しは実装を追う上で見えにくいため、`ensureWasmReady`で
   明示的にもう一度呼ぶようにした(副作用なし)
5. **メモリ確保の失敗を検知する`#[global_allocator]`を追加した**
   (`crates/pcv-wasm/src/alloc_guard.rs`)。`std::alloc::System`を薄く
   ラップし、確保失敗(null)を検知した瞬間に`web_sys::console::error_1`で
   メッセージを出す。メモリ確保の失敗はRustのpanic機構を通らないため、
   `init_panic_hook`だけでは捕まえられない(`#[alloc_error_handler]`は
   nightly限定の不安定機能で使えない)。これにより、同種の不具合が
   将来再発しても「メモリ不足を疑う」ための手がかりがconsoleに残る

### 新規テスト

`vendor/copc-writer/tests/scratch_read_is_bounded.rs`(ネイティブで実行)。
`MemoryScratchFs`/`ScratchReader`を薄くラップし、`read_at`・`open_at`
(`Read::read`)に渡された1回あたりの読み取りバッファの最大サイズを記録する
トラッキング層を用意した。200万点の合成入力を
`write_copc_from_spill_with_fs`で最後まで変換し、記録された最大値が
固定の上限(2MiB)に収まる(= 点数に比例しない)ことを確認する。
`as_bytes`相当の全体読み込みが復活すれば、200万点では数千万バイト規模に
なり、このテストが落ちる。

### 確認したコマンドと結果

```
$ cargo test --manifest-path vendor/copc-writer/Cargo.toml
20 passed; 0 failed(既存19件+新規の scratch_read_is_bounded 1件)

$ cargo test --workspace
native_output_hash_matches_recorded_valueを含め、全テスト成功
(本文書の「改修前後で出力が変わっていないことの確認」節の回帰テスト)

$ cargo test --manifest-path crates/pcv-wasm/Cargo.toml
ユニット15件(新規のReadCache単体テスト3件含む)+統合2件、すべて成功

$ cargo clippy --workspace --all-targets -- -D warnings
警告・エラー無し

$ cargo clippy --manifest-path crates/pcv-wasm/Cargo.toml --all-targets -p pcv-wasm -- -D warnings
pcv-wasm自身は警告0件(wasm32ターゲットでも確認)

$ cargo build --manifest-path crates/pcv-wasm/Cargo.toml --target wasm32-unknown-unknown
成功

$ cargo fmt --all -- --check / cargo fmt --manifest-path vendor/copc-writer/Cargo.toml -- --check /
  cargo fmt --manifest-path crates/pcv-wasm/Cargo.toml -- --check
いずれも差分無し

$ npm run build:wasm / typecheck / lint / test / build
いずれも成功(testは27ファイル231件)
```

### 所有者が確かめる手順

**ブラウザでの確認はできない環境で直したため、以下は所有者に確認して
もらう必要がある。**

1. **数千万点のLAS/LAZをWeb版で変換する**(今回の不具合の再現条件)。
   「変換に失敗しました: unreachable」が出ずに変換が完了することを確認する
2. もし依然として`unreachable`が出る場合は、devtoolsのconsoleに
   「pcv-wasm: メモリの確保に失敗しました。入力が大きすぎて、ブラウザの
   メモリ上限(wasm32は最大4GiB)を超えた可能性があります。」という
   メッセージが出ているか確認する(出ていれば、別の箇所でまだ点数に
   比例する確保が残っている可能性がある。出ていなければ、
   メモリ以外の原因を疑う)
3. 変換が完了したCOPCファイルが、今までどおり正しく表示されることを確認する
   (M4-6b節の「所有者が確かめる手順」と同じ)

## M4-8 追記: octreeの分割(LOD構築)を並列化した(2026-10-03、Opus計画・Sonnet実装)

### 背景

`TaskSheets/M4-import-and-conversion.md`のM4-8で、変換の後処理(octree構築・ノードごとの
LAZ圧縮・書き出し)の内訳を実測したところ、**octreeの分割(LOD構築、`lod.rs`の
`build_lod_index`)が後処理全体の約半分〜7割を占める最大の部分**だと分かった。この分割は
「ルート直下のオクタントごとに独立」という構造なので並列化した。詳細・実測値はタスクシート参照。

### 変更したこと

1. **`lod.rs`に`build_lod_index`の並列版を追加した**(`parallel-lod`フィーチャ)。
   ルートを8オクタントへ分割した後、**残った子(最大8個)をオクタントごとに独立した
   ローカルの一時ファイルへ`rayon`で並列に処理**し、オクタント順(0→7)で結果を
   グローバルなorderファイルへそのまま連結する(オフセットを足すだけ)。逐次版も
   同じDFS順でorderファイルを埋めるため、**連結後の内容は逐次版とバイト単位で一致する**。
   全レベルを再帰的に並列化せず「ルート直下の1段」に留めた理由はタスクシート参照
   (部分木ごとに新しい一時ファイルを作るコストと、葉に近い小さい部分木まで並列化
   することの見合わなさ)。
2. **`CopcPointSource`トレイトに`Sync`を上位トレイトとして追加した**(`source.rs`)。
   複数スレッドから`&S`を共有して`xyz()`を呼ぶ必要があるため。これに伴い、
   `SpillSource`(`source.rs`)・`SpillReader`(`spill.rs`)が内部の使い回しバッファに
   使っていた`RefCell`(`Sync`でない)を`Mutex`に変えた。`record_into`(ノード圧縮が
   単一スレッドから呼ぶ)からしか触れないため、実質的なロック競合は無い。
3. **`copc_core::CancelCheck`トレイトオブジェクトの参照型を`&dyn CancelCheck`から
   `&(dyn CancelCheck + Sync)`に変えた**(`lod.rs`・`writer.rs`・`validate.rs`、および
   `crates/pcv-convert/src/streaming.rs`の対応箇所)。同じ理由(複数スレッドから
   `cancel.check()`を呼ぶ)。`copc_core`自体は編集できない(vendorしていない外部
   クレート)ため、トレイト定義は変えず受け取る側の型だけを変えた。既存の実装
   (`NeverCancel`・`AtomicCancel`)はどちらも元から`Sync`なので、呼び出し側の
   コード変更は不要だった。
4. **`Cargo.toml`の`parallel`フィーチャを`parallel-lod`/`parallel-compress`に分割した。**
   `parallel-compress`は**upstream(`copc-writer` 0.9.0そのもの)に元からあった**
   ノードごとのLAZ圧縮の並列実装(`writer.rs`の`#[cfg(feature = "parallel")]
   compress_nodes`。本タスクでは一切変更していない)を指す。これまで一度も有効化
   されたことが無く未検証だったため、本タスクで実際に試した。
5. **計測専用API(`PostProcessStageTimings`・`write_copc_from_spill_with_fs_and_timings`)を
   `writer.rs`に追加した。** 本番の変換経路は使わない。内訳の実測に使った
   (`crates/pcv-convert/examples/post_process_stage_bench.rs`)。

### `parallel-compress`を採用しなかった理由

実際に有効にして`native_output_hash_matches_recorded_value`(ネイティブ出力のバイト同一性の
回帰テスト)を実行したところ、**出力がバイト単位で変わった**(ファイルサイズ自体が数バイト
違う。ヘッダーから点データ領域まで広範囲に差分がある)。使い捨ての比較スクリプトで調べた
ところ、「連続した1本の`LasZipCompressor`でチャンク境界ごとに`finish_current_chunk()`する」
(逐次版)場合と、「ノードごとに新しい`LasZipCompressor`を作って独立に圧縮する」
(upstreamの並列版)場合とで、**LAZの圧縮バイト列そのものが異なる**ことが分かった。
`laz`クレート内部の挙動差が原因と見られるが、深追いしていない(本タスクの担当範囲は
`copc-writer`の利用方法であり、`laz`クレート自体のバグ調査は範囲外と判断した)。

「どうしてもバイト単位の一致を保てない場合は、止まって理由を報告する(期待値を書き換えて
済ませないこと)」という約束に従い、**`parallel-compress`は採用しなかった**
(`crates/pcv-convert`は`parallel-lod`だけを指定する)。`parallel-compress`自体のコードは
削除せず、フィーチャとして残してある(将来`laz`クレート側の挙動差が解消されるか、
バイト同一性を要求しない用途が出てきたら使える)。

### 確認したこと

- `cargo test --manifest-path vendor/copc-writer/Cargo.toml --release --features parallel-lod`:
  既存19件(`lod.rs`の既存テストが並列版を実際に通す)+新規2件
  (`parallel_lod_open_files_bounded`・`parallel_lod_cancel`)+`scratch_read_is_bounded`、
  合計22件成功
- `cargo test -p pcv-convert --test streaming_conversion`(`native_output_hash_matches_recorded_value`
  含む): `parallel-lod`有効・フィーチャ無しのどちらでも成功。`parallel-compress`を混ぜると失敗
  (上記の理由)
- 新規テスト`parallel_lod_open_files_bounded.rs`: 点数が10倍でも、同時に開いている
  一時ファイル数のピークが10倍にはならない(3倍以内)ことを確認
- 新規テスト`parallel_lod_cancel.rs`: octreeの分割が並列化された後もキャンセルが働き、
  キャンセル経路でも一時ファイルが全て手放されることを確認
- `cargo build --manifest-path crates/pcv-wasm/Cargo.toml --target wasm32-unknown-unknown`:
  成功。`crates/pcv-wasm`は`parallel-lod`/`parallel-compress`のどちらも有効にしていない
  (別ワークスペースで`default-features = false`のまま)ため、`rayon`はwasm32向けビルドに
  一切入り込まない。ただし`CopcPointSource: Sync`化・`RefCell`→`Mutex`化はフィーチャに
  関わらず常にコンパイルされる変更のため、生成されるwasmバイナリのバイト列自体は変わる
  (`npm run build:wasm`で再生成した。TypeScript向けの型定義に差分は無い)

実測値(beer.laz、66,848,096点)・判断の詳細は`TaskSheets/M4-import-and-conversion.md`の
M4-8を参照。

## M4-10 追記: ノードごとのLAZ圧縮の並列化(parallel-compress)を採用した(2026-10-03〜04、Opus計画・Sonnet実装)

### 背景・所有者の決定

M4-8で、`copc-writer`に元からあった(upstream由来の)ノードごとのLAZ圧縮の並列実装
(`parallel-compress`フィーチャ)を試したところ、出力がバイト単位で変わった
(ファイルサイズ自体が数バイト違う)ため、「バイト単位で一致しなければ止まる」という
当時の約束に従って採用しなかった(M4-8追記の「`parallel-compress`を採用しなかった理由」
参照)。

**所有者が2026-10-03、この条件を「点の集合が一致すること」へ緩めることを承認した。**
これを受けて、出力が変わる理由を確かめ、点の内容(座標・強度・分類・色の多重集合、
ノード構成)が変わらないことを確認したうえで、`parallel-compress`をデスクトップ・
Androidで採用した。

### 1. 出力が変わる理由(確かめたこと)

`writer.rs`の2つの`compress_nodes`実装を読み比べた。

- **逐次実装**: ルートからリーフまでの全ノードを1本の`LasZipCompressor`で順に処理する。
  ノードの境界で`finish_current_chunk()`を呼んで「可変長チャンク」を区切るが、
  圧縮器(エントロピー符号器)自体は1つのオブジェクトのまま使い回す。
- **並列実装**(upstream由来、本タスクでは中身を変えていない): ノードをバッチ
  (`2 * rayon::current_num_threads()`個ずつ)にまとめ、バッチ内の各ノードを
  **新しく作った独立した`LasZipCompressor`**でそれぞれ圧縮し(`compress_standalone_chunk`)、
  `rayon`で並列に実行してから、元の順序でまとめて書き出す。チャンクテーブルは
  (upstreamの実装が)自前で組み立て直す。

この2つの構造の違いから、変わりうる(そして実際に変わった)のは次の3つだけで、
**点の内容そのものではない**:

1. **圧縮バイト列そのもの**: 「1本の圧縮器でチャンク境界ごとに区切る」のと
   「ノードごとに真新しい圧縮器を使う」のとでは、`laz`クレート内部のエントロピー
   符号化の文脈(コーデックの初期状態・統計モデルの引き継ぎ方)が異なり、同じ入力点
   列でも出力されるビット列が異なりうる。LASzipの可変長チャンクは「各チャンクは
   独立に復号できる」ことを保証するためのものだが、「独立に復号できる」ことと
   「どのバイト列に符号化するか」は別の話で、実装によって後者は変わりうる。
2. **チャンクの区切り(バイト列中の並び)**: 並列実装は「バッチごとに圧縮してから
   書き出す」ため、各ノードの圧縮済みバイト列の**長さ**が逐次実装と異なり(1の結果)、
   ファイル中での開始位置・サイズも変わる。
3. **hierarchyのオフセット**: 2の結果、`hierarchy_entry`が記録する各ノードの
   `offset`/`byte_size`が変わり、COPC info VLRの`root_hier_offset`や、
   ファイル全体のサイズも変わる。

**点の内容(座標・強度・分類・色)は変わらない**という予想の根拠: どちらの実装も、
各ノードに割り当てる点の集合(`lod_index`、`compress_nodes`より前に確定済み)・
各点を生バイト列へエンコードする関数(`encode_node_points`→`encode_point_record`、
`scale`/`offset`も共通)は完全に同じコードパスを通る。違うのはその後の「生バイト列を
どう圧縮するか」だけなので、正しく復号できれば同じ点が出てくるはず、という予想が立つ。

**この予想を、読むだけでなく実際に動かして確認した**(新規テスト
`crates/pcv-convert/tests/streaming_conversion.rs`の
`parallel_compress_point_set_matches_sequential`。詳細は下記)。同じ合成入力を
逐次・並列それぞれで変換し、`pcv-core`で両方を開いて、(1)ノード構成(キーごとの点数)が
一致すること、(2)全ノードを合わせた点の多重集合(座標・強度・分類・色)が一致すること
を確認し、**両方とも一致した**。予想どおり、点が欠ける・重複する・座標が変わるといった
問題は無かった。

### 2. 逐次/並列を実行時に選べるようにした(設計変更)

M4-8時点では、`compress_nodes`を`#[cfg(feature = "parallel-compress")]`で
**排他的に**切り替えていた(フィーチャが有効なビルドでは並列版しかコンパイルされない)。
これだと、`native_output_hash_matches_recorded_value`(逐次のバイト一致)と
新しい点集合一致テストを**同じcrateの同じビルドで両立できない**(一方を通すには
`cargo test`をフィーチャを変えて複数回実行する必要がある)。

そこで、`compress_nodes`を`compress_nodes_sequential`(常にコンパイル)と
`compress_nodes_parallel`(`parallel-compress`フィーチャが有効なときだけ
コンパイル、中身は無変更)に分け、新しい`CopcWriterParams::parallel_node_compression`
(実行時のbool。`new()`の既定値は`parallel-compress`フィーチャの有無と同じ)を
`compress_nodes_dispatch`が見て選ぶ形にした。`parallel-compress`フィーチャが
無効なビルド(Web/wasm32)では、このフラグの値に関わらず常に逐次(並列実装自体が
コンパイルされていないため)。本番の呼び出し側(`pcv-convert`)はこのフィールドを
変更せず、既定値のまま使う。

副産物として、並列圧縮が実際に処理したバッチ(ノードのまとまり)のノード数を
記録する回帰テスト専用API(`write_copc_from_spill_with_fs_and_batch_sizes`)も
追加した(メモリの確認に使う。下記参照)。

### 3. 回帰テストの置き換え

`crates/pcv-convert/tests/streaming_conversion.rs`:

- **`native_output_hash_matches_recorded_value`(既存、残す)**: 既定が
  `parallel-compress`を有効にしたため、`CopcWriterParams::
  with_parallel_node_compression(false)`で**逐次経路を明示的に強制**するよう
  変更した。期待ハッシュ値自体は変えていない(逐次のアルゴリズムは無変更のため)。
- **`parallel_compress_point_set_matches_sequential`(新規)**: 同じ合成入力
  (x/y/z全軸に散らし、複数ノード・複数階層に分かれる規模)を逐次・並列それぞれで
  変換し、`pcv-core`で両方を開いて、hierarchyの全ノードの点を集め、(1)ノード構成
  (キーごとの点数)、(2)点数・全点の(座標・強度・分類・色)の多重集合、の両方が
  一致することを確認する。座標はノードバイナリ形式(`pcv_core::node_format`)の
  ヘッダに書かれた原点(f32)とノードローカル相対座標(f32)から世界座標(f64)を
  復元し、ビット列(`f64::to_bits`)で比較する(浮動小数点はEq/Ordを実装しないため、
  またノードごとの原点は逐次・並列で決定的に一致するはずという前提に基づく)。

`vendor/copc-writer/tests/`に新規追加:

- **`parallel_compress_batch_bounded.rs`**: `write_copc_from_spill_with_fs_and_batch_sizes`で、
  点数が10倍(100,000→1,000,000、どちらも`max_points_per_node=20`で多数のノードに
  分かれる)でも、観測された最大バッチサイズ(同時に圧縮するノード数)が変わらない
  (`2 * rayon::current_num_threads()`で頭打ちになる)ことを確認する。
- **`parallel_compress_cancel.rs`**: ノードごとのLAZ圧縮が並列化された後も
  `cancel.check()`が働くことを確認する。LOD構築・圧縮どちらも`cancel.check()`を
  呼ぶため、「圧縮フェーズの終盤でキャンセルする」ことを機種依存のパラメータを
  仮定せずに決定的に作るため、まずキャンセルせずに1回実行して総呼び出し回数を数え、
  その直前(残り10回以内)でキャンセルする2段構えにした。

### 4. メモリ: 同時に圧縮するノード数が点数に比例しないことを確認

`parallel_compress_batch_bounded.rs`(上記)で確認した。`compress_nodes_parallel`の
バッチサイズ(`batch_size = 2 * rayon::current_num_threads()`)はスレッド数だけで
決まる定数で、総ノード数に依存しない。ピークメモリはおおよそ
`2 * batch_size * max_points_per_node * record_len`バイト(生バッファと圧縮済み
バッファの両方を同時に抱える分)で、これも総ノード数に依存しない。

### 5. Web: 対象外であることの確認(変更なし)

`crates/pcv-wasm`は引き続き別ワークスペースで`parallel-lod`・`parallel-compress`の
どちらも有効にしていない(wasm32向けビルドに`rayon`は一切入り込まない)。
`CopcWriterParams`に新しいフィールドを足したこと・`compress_nodes_dispatch`の導入は
フィーチャに関わらず常にコンパイルされる変更のため、生成されるwasmバイナリの
バイト列自体は変わる(`npm run build:wasm`で再生成した。TypeScript向けの型定義
(`.d.ts`)に差分は無い)。

### 6. 実測: 並列化の前後比較(デスクトップ、beer.laz)

実測値・中央値・ばらつきの詳細は`TaskSheets/M4-import-and-conversion.md`のM4-10を参照。

### 確認したコマンドと結果

```
$ cargo fmt --all -- --check / cargo fmt --manifest-path vendor/copc-writer/Cargo.toml -- --check
いずれも差分無し

$ cargo clippy --workspace --all-targets -- -D warnings
警告・エラー無し

$ cargo test --workspace --release
全て成功(pcv-convertの新規parallel_compress_point_set_matches_sequentialを含む)

$ cargo test --manifest-path vendor/copc-writer/Cargo.toml --release --features parallel-lod,parallel-compress
24件(既存19件のライブラリテスト+新規parallel_compress_batch_bounded・
parallel_compress_cancel+既存のparallel_lod_cancel・parallel_lod_open_files_bounded・
scratch_read_is_bounded)全て成功

$ cargo build --manifest-path crates/pcv-wasm/Cargo.toml --target wasm32-unknown-unknown
成功

$ cargo clippy --manifest-path crates/pcv-wasm/Cargo.toml --target wasm32-unknown-unknown --all-targets -p pcv-wasm -- -D warnings
pcv-wasm自身は警告0件

$ cargo test --manifest-path crates/pcv-wasm/Cargo.toml
ユニット17件+統合2件、すべて成功

$ npm run build:wasm / typecheck / lint / test / build
いずれも成功
```

**vendor clippyについて**: M4-8と同じく、`cargo clippy --manifest-path
vendor/copc-writer/Cargo.toml --all-targets -- -D warnings`は本タスクと無関係の
既存のlint(`ScratchReader`トレイトの`clippy::len_without_is_empty`、`scratch.rs`は
本タスクで変更していない)で失敗する。CI(`ci.yml`)は`cargo clippy --workspace
--all-targets`(`vendor`はワークスペース除外)しか実行しないため、受け入れ条件には
影響しない。

### 新規・変更したファイル

- `vendor/copc-writer/src/writer.rs`: `CopcWriterParams::parallel_node_compression`
  (新フィールド)・`with_parallel_node_compression`(builder)、
  `compress_nodes_sequential`/`compress_nodes_parallel`/`compress_nodes_dispatch`
  (実行時切り替え)、`write_copc_from_spill_with_fs_and_batch_sizes`(回帰テスト専用API)
- `vendor/copc-writer/src/lib.rs`: 上記の新規公開API
- `vendor/copc-writer/Cargo.toml`: 新規テスト2件を登録
- `vendor/copc-writer/tests/parallel_compress_batch_bounded.rs`・
  `parallel_compress_cancel.rs`: 新規
- `crates/pcv-convert/Cargo.toml`: `copc-writer`に`parallel-compress`フィーチャを追加
- `crates/pcv-convert/tests/streaming_conversion.rs`: 逐次経路の明示的強制、
  点集合一致テストの新規追加
- `crates/pcv-convert/examples/post_process_stage_bench.rs`: `--sequential-compress`
  フラグを追加(前後比較用)
- `src/wasm/pcv-wasm/*`: `npm run build:wasm`による再生成(API面の変更なし)

### 所有者が確かめる手順

1. **デスクトップ: 大きめの生LAS/LAZ(beer.laz等、数千万点)を変換する。** 変換が
   今までどおり完了し、結果が正しく表示されることを確認する
2. **キャンセル**: 変換中(特に後処理が始まった後)にキャンセルを押し、今までどおり
   止まることを確認する
3. 同じファイルを複数回変換しても、`pcv-core`で開いたときに同じ点群として表示される
   ことを確認する(バイト単位では一致しなくなったが、点の内容は一致するはず)
4. Android実機: `gh run download <run-id> -n android-apk`でAPKを取得し、生のLAS/LAZの
   変換が今までどおり完了することを確認する(`parallel-compress`はAndroidでも有効)

## いつ削除するか

`main`に一度取り込んだ後は、Web版の変換経路(`crates/pcv-wasm`)が
`OpfsScratchFs`経由でこの改修に依存する。upstream(`roteiro-gis/copc-rust`)が
同等のScratchFs抽象を取り込んだら、そちらに乗り換えてこの`vendor/`を
削除できる。**上流への提案はしない**(コーディネーター指示)。

## M4-16: 親ノードへ入れる点を子の列の全体から等間隔に選ぶ(`src/lod.rs`)

上流は、親ノードに入れる点を各子オクタントの点列の先頭から取っていた。入力が空間的に
並んでいる(LASの走査線順、結合では図郭順)と、上位ノードが空間的に偏る。
`append_lod_selection_to_order`を`select_for_parent_and_split_children`に置き換え、
子の列を1回読んで等間隔に選び、残りを新しい一時ファイルへ書いて子に渡すようにした。
理由・採らなかった案・測定は`TaskSheets/M4-16-lod-sampling-bias.md`。

## ADR-0019 (L3-B): the LOD builder carries point records, small subtrees are finished in memory

Design and reasons: `TaskSheets/ADR-0019-record-carrying-lod.md`. Measurements:
`TaskSheets/BENCH-conversion-profile.md` ("after ADR-0019").

What changed in this crate:

- `src/lod.rs` is rewritten. A *run* is a file of fixed-width spill records. `expand_run` partitions a run
  that does not fit the memory budget into 8 child runs with one sequential read and one sequential write, and
  deletes the run. The parent keeps its points by the M4-16 rule (evenly across each child run). The per-octant
  counts of a child run are counted while it is written (`RunTask::counts`), so only the root run needs a counting
  pass. A run that fits is loaded and `build_in_memory` builds the rest of the subtree from `Vec<u8>` buffers.
  The "order" file of point indices, the index width switch (L3-A's `IndexWidth`) and the random reads of the
  spill by index are gone from production code.
- `src/lod_reference.rs` (test only) keeps the old index-based builder. `lod::tests::record_builder_matches_index_reference`
  checks that, for several inputs and for different mixes of disk and memory levels, every node holds exactly the same
  points in the same order as the old builder.
- `src/node_pipeline.rs` (new) runs the tasks and compresses the nodes. One thread: depth first. With
  `parallel-compress`: `workers` threads take tasks from a shared stack (newest first) and a bounded channel feeds
  the writer thread; chunks are written in the order they finish (COPC does not need an order; the hierarchy has the
  offsets). `rayon` is no longer used (`parallel-compress` now only switches the std threads on; `parallel-lod` is an
  empty feature kept so that `pcv-convert`'s feature list still resolves).
- `CopcWriterParams` has two new fields: `memory_budget_bytes` (default 1 GiB desktop, 256 MiB Android, 64 MiB wasm32)
  and `max_concurrent_subtrees` (default: logical CPUs, at most 8; 1 without `parallel-compress`). A run is finished in
  memory when it is at most `memory_budget_bytes / (2 * workers)` bytes.
- `writer.rs`: the writer works on a `SpillReader` only. `write_source*` (generic `CopcPointSource`) copies the source into a
  spill first. `write_copc_from_spill_with_fs_and_batch_sizes` and its test were removed (no batches any more).
- `scratch.rs` (native): `finish_temp` no longer calls `sync_all` (temporary files never have to survive a crash), and
  `open_at` reads the file with ordinary reads instead of through the memory map (sequential reads through the map
  page-faulted on every 4 KiB page, about 190 MB/s measured on the development machine, Windows).
- `PostProcessStageTimings`: `lod_index_build` is now the wall-clock time during which at least one run was being
  partitioned on disk; `node_compression` is the rest of the node pass (subtrees in memory, compression, chunk writes).
  The two overlap in reality when there are several threads, so compare their sum with the old sum, not each with its old value.
- Output: chunk order in the file changed (subtree order, or completion order with several threads), so the recorded
  hash in `crates/pcv-convert/tests/streaming_conversion.rs` was updated. `crates/pcv-convert/examples/compare_copc_nodes.rs`
  compares two COPC files node by node (multiset of points per node).
- Tests: `tests/lod_runs_bounded.rs` (live temp bytes peak at about two copies of the data; open files do not grow with
  points), `tests/heap_is_bounded.rs` (counting allocator: heap peak flat from 50,000 to 400,000 points),
  `tests/lod_cancel.rs`, `tests/compress_cancel.rs`, `tests/scratch_read_is_bounded.rs` (adapted).

## L3-C: compact spill and run records (36 bytes per point for point format 3)

Measurements: `TaskSheets/BENCH-conversion-profile.md` ("after L3-C"). Options B and C of
`TaskSheets/BENCH-multi-billion.md` section 3.

Before, a spill record was the generic `copc_core::serialize_le` form: 57 bytes for point format 3 with RGB (x, y, z as
three f64 = 24 bytes, one byte per flag, scan angle as f32, ...). Now a record is the point as the output COPC stores it
(`src/record.rs`): the LAS PDRF 6/7 record. Nothing is stored that the output cannot hold, so nothing the output
keeps is lost.

| layout | quantized (`SpillWriter::create(.., Some(transform))`) | wide (`None`) |
|---|---|---|
| x, y, z | 3 x i32, the output's integers (12 B) | 3 x f64 (24 B) |
| rest | 18 B (24 B with RGB) + extra bytes, exactly bytes 12.. of the output record | same |
| no colour (PDRF 6) | 30 B | 42 B |
| with colour (PDRF 7) | 36 B | 48 B |

(Point format 3 with GPS time and RGB was 57 B; without colour and with GPS 51 B. With the quantized form it is 36 B and 30 B.)

- `SpillWriter::create` has a third argument, `Option<LasTransform>` (scale and offset of the output). The callers
  that know them before the first point pass `CopcWriteMetadata::transform()` (LAS/LAZ streaming and merge, Web
  converter, Web extract, `write_source`). `write_copc_from_spill` refuses a spill whose transform differs from the
  output's. The E57/PLY/PCD import (`pcv-convert` `import/convert.rs`, `pcv-wasm` `pcd_import.rs`) chooses the offset from
  the bounds after the last point, so it passes `None` and keeps the wide form (quantized when a node is encoded, as before).
- A point is encoded once, at `SpillWriter::push`, with the same `encode_point_record` the node encoder used
  (`writer.rs`; split into `encode_point_record` and `encode_point_body`). A coordinate that does not fit i32 now fails at
  `push` instead of when its node is encoded (same message, earlier).
- The nodes need no re-encoding: for quantized records `compress_node` hands the records to the LAZ compressor as they are.
  Wide records are converted in `wide_to_output_records`.
- The octree decides the octant of a point from `scale * i + offset` of the stored integer (`RecordFormat::xyz`), which is the
  coordinate the output stores. For points that sit on the output grid (every LAS point read with the output's own scale and
  offset) this is the same decision as from the f64, bit for bit, because the `las` crate computes the same expression. A point
  that is not on the grid and lies within half a step of the plane between two octants may land in the other octant than
  before (the output is still valid COPC). Merged files with a different scale/offset than the first file can hit this.
- `SpillReader::xyz_at`, `record_at`, `record_into` (random access to a record) are gone: nothing in production used them.
  `SpillReader::into_run` is the only way to read a spill. `RecordDecoder` (`source.rs`) is gone; `fields_from_record`
  replaces it for the write side. `NodeContext` no longer carries the layout or the LAS format.
- `NIR` and waveform layouts are refused in `SpillWriter::create` (they were refused later by the writer; the records cannot hold them).
- Tests: `src/record.rs` (widths), `src/spill.rs` (stored bytes equal the output's record bytes, scan angle, range errors, wide and
  quantized), `src/lod.rs` (`quantized_records_match_index_reference_for_grid_points`), `tests/compact_records_match_wide.rs`
  (quantized and wide spills give byte-identical COPC files, with colour and without, with and without GPS, one thread, disk
  and memory levels), `tests/lod_runs_bounded.rs` and `tests/heap_is_bounded.rs` (both forms).

## CP-1: write a COPC file from finished nodes

`src/node_copy.rs` writes a COPC file from nodes that already belong to an octree (`write_copc_from_nodes`), without a
spill file and without building the octree again. The cut (`crates/pcv-convert/src/extract.rs`) uses it.

- `NodeEncoder` makes a `FinishedNode` from a compressed chunk of the source (`copy_chunk`) or from raw records (`compress`).
  It also gathers the bounds, the GPS time range and the return counts of the node.
- `accepts_chunks_compressed_with` compares the LAZ items (type, size, version). A chunk may be copied only when they are equal.
- Ancestors that lost all their points get a hierarchy entry with 0 points, so every node has a parent entry.
- `write_copc_from_spill` was split: `write_copc_file` holds the part both writers share (header, VLRs, hierarchy, COPC info).
  The header is written once as a placeholder and again at the end, because the bounds and counts are known only then.

## 依存の版（LZ-3、2026-12-31）

`Cargo.toml` の `las` を 0.10 から 0.11.3 に、`laz` を 0.12 から 0.14 にし、`copc-core` は隣の複製を指すようにした。`src/` はこのために変えていない。
理由は [`vendor/copc-core/PATCH.md`](../copc-core/PATCH.md) にある。
