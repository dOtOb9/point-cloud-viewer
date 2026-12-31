# src-tauri: デスクトップ・Android の裏側

`src-tauri` はデスクトップ・Android 版の Rust 側です。[規約4](../conventions.md) により
薄く保たれており、重い処理（COPC のパース・octree 走査・変換）は `pcv-core`/
`pcv-convert` に任せ、ここは Tauri との橋渡し（`pcv://` の配信、制御コマンド）に
徹しています。主なファイルは [`copc_state.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/copc_state.rs)、
[`conversion.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/conversion.rs)、[`tools.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/tools.rs)、[`lib.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/lib.rs)の4つです。

## `copc_state.rs` と `copc_pool.rs`: 開いているファイルと `pcv://` の配信

`CopcState` が「今開いている COPC ファイル」を保持します。`CopcPool`（`copc_pool.rs`）は、同じファイルを独立に複数本開き、専用の `File`
ハンドルを持つ `CopcFile` をプールする構造です。読み出しはプールから1本借り、
使い終わったら返します。

ファイルを開いた時点で用意するリーダーは1本だけです。貸し出すときに空きが無く、総数が上限より少なければ、
もう1本開きます。上限に達していれば `Condvar` で空きを待ちます（[CP-2](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/CP-2-open-without-freezing.md)）。
後から開いたリーダーの点数や範囲が最初のリーダーと違うときは、ファイルが書き換えられたとみなしてエラーを返します。

なぜこの形になっているかは[データの流れの章](../data-flow.md#pcv-プロトコルtauri)と
[ADR-0007](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0007-pcv-protocol-concurrency.md) に詳しく書かれていますが、要点は「`CopcFile::read_node` は
`&mut self` を取るため、1個の `Mutex` で共有する限り実際の読み出しは直列化する」
ことです。上限は当初 `POOL_SIZE = 8` という決め打ちでしたが、実測の結果
フロント側の同時リクエスト数（4）が先に頭打ちになっていたと分かり、
`std::thread::available_parallelism()` から動的に決める `default_pool_size()`
に変わっています。

ファイルを開く経路は2つあります(`open_copc` が振り分ける)。

- `CopcPool::open_path` — デスクトップの通常のファイルシステムパス
- `CopcPool::open_uri` — Android の `content://` URI（`tauri-plugin-fs` 経由）

どちらも `File::try_clone()` は使わず、リーダーごとに独立に開き直します
（複製ハンドルはシーク位置を共有してしまい、並行読みの前提が壊れるため）。
Android の `content://` を開く経路は、`tauri-plugin-fs` のソースを実際に読んで
「ファイル全体をアプリのキャッシュにコピーしない」ことを確認した上で採用されました
（[`TaskSheets/M3-release-and-update.md`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/M3-release-and-update.md) M3-9参照）。

### 複数ファイルを同時に開く: `CopcState` と `generation`(`cloudId`)

`CopcState` は、以前の「今開いている1つのファイル」ではなく、**`generation`(u64)からプールを引く表**(`HashMap<u64, Arc<CopcPool>>`)を持ちます(L1-B)。

- `open_copc`(Tauri コマンド) — `blocking.rs` の `run_blocking` でブロッキングスレッドに移り、その中でファイルを開く(メインスレッドで開くと、その間ウィンドウが動かない)。パスか `content://` かを `FilePath::from_str` で判別してプールを作り、`open_copc_impl` が info と hierarchy を返す。`next_generation` を1つ進めて表に**足す**(他のファイルは閉じない)。返す `generation` がフロントの `cloudId`。
- `close_copc(generation)` — 表から外すだけ(冪等。知らない世代でもエラーにしない)。読み出し中のリクエストは `Arc` を持っているので、終わるまでハンドルは生きる。
- `read_node_bytes(state, generation, key)` — 表に無い世代(閉じた・知らない・切り替え前の古いリクエスト)は `ReadNodeError::Stale`。`lib.rs` の `handle_pcv_protocol` は HTTP 409 で返し、フロントはエラーに出さず黙って捨てる。

`pcv://` の URL は `"<generation>/<level>-<x>-<y>-<z>"` です(`lib.rs` の `parse_pcv_path`)。`convertFileSrc` が全体を1セグメントとしてパーセントエンコードするので、
`parse_pcv_path` は**解析の前に必ずデコードします**(v0.1.3 で、これを忘れて全ノードが失敗した)。流れは[ノードの読み込み](../flows/node-loading.md)の章を見てください。

### panic からの復旧（`ADR-0013`）

`read_node_bytes` は、実際の LAZ 伸長を行う `file.read_node(key)` の呼び出しだけを
`std::panic::catch_unwind` で囲みます。panic を捕まえたリーダーはプールに戻さず
捨て、同じ開き方で新しいリーダーを1本開き直して補充します
（`replenish_after_panic`）。これは Android 実機で原因不明のクラッシュが
起きたことを受けた対処で、詳細は [ADR-0013](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0013-crash-visibility.md) を参照してください。

## `conversion.rs`: 変換コマンド

生の LAS/LAZ を COPC へ変換する Tauri コマンドです。重い処理は
[`pcv_convert::streaming`](./pcv-convert.md) に任せ、ここは次のことだけを担います。

- パス（デスクトップ）か `content://` URI（Android）かで開き方を振り分ける
- 既に COPC か、変換済みキャッシュがあるかを判定する（`copc_detect`/`cache`）
- 空き容量を事前にチェックする（`disk_space`）
- 変換を別スレッドで走らせ、進捗・完了・失敗を `invoke` ではなく**イベント**で
  通知する（[規約4](../conventions.md)。進捗の連打には `invoke` よりイベントが向く）
- キャンセル要求の受け口

コマンドは次のとおりです(`lib.rs` の `invoke_handler` に登録)。`start_las_conversion` と `start_multi_las_conversion` は、変換を始める前の確認でもファイルを読むので、`run_blocking` の中で動きます。

| コマンド | 内容 |
|---|---|
| `start_las_conversion` | 単一ファイルの変換を始める。`AlreadyCopc`・`Cached`・`InsufficientSpace`・`Converting` のどれかを返し、`Converting` のときだけ別スレッド(`run_conversion_thread`)で変換する。LAS/LAZ と E57/PLY/PCD の両方を扱う |
| `start_multi_las_conversion` | 複数のファイルを1つの COPC にまとめる(M4-14。M4-17 で PLY/PCD/E57 と混在も可)。`run_merge_conversion_thread` が `merge_by_format` を呼び、全部 LAS/LAZ なら `pcv_convert::merge::merge_paths_and_timings`、1つでも PLY/PCD/E57 があれば `pcv_convert::import::merge::convert_paths_to_copc_and_timings`（x, y, z, 色, 強度だけ。警告が `done` イベントの `warnings` に入る）を呼ぶ。1つだけなら `start_las_conversion` に委譲。`content://` は未対応 |
| `cancel_las_conversion` | `ConversionState` のキャンセルフラグを立てる(変換とツールで共通) |
| `supports_custom_temp_dir` | 一時フォルダの場所を設定できる環境か |

Android の一時ディレクトリの扱いは少し込み入っています。`copc-writer` の LOD
構築が使う一時ファイルは、渡した `spill_dir` に関わらず常に
`std::env::temp_dir()` を経由します。Rust 標準ライブラリは `TMPDIR` 環境変数を
最優先するため、`redirect_os_temp_dir` が起動時に `TMPDIR`（Unix系）/`TMP`・`TEMP`
（Windows）を書き換えることで、`copc-writer` 側の一時ファイルもまとめて
アプリのキャッシュディレクトリへ誘導しています。

## `tools.rs`: ツールのコマンド

開いている COPC を読み、結果を作る Tauri コマンドです。`conversion.rs` からは、変換と共通の `ConversionState`・`resolve_spill_dir`・`redirect_os_temp_dir`・`panic_message` だけを使います（逆向きの依存はありません）。

| コマンド | 内容 |
|---|---|
| `extract_copc` | 点の選択・断面(L2-C)。`pcv_convert::extract::extract_path` を呼び、結果の COPC のパスを返す |
| `merge_copcs` | 開いている複数レイヤーの結合(L2-C)。`merge_paths_and_timings` を呼ぶ |
| `thin_copc`・`filter_copc` | 間引き・外れ値のフィルタ。`pcv_convert::thin_filter` を呼ぶ |
| `dtm_copc` | 地表面(DTM)。`pcv_convert::dtm::dtm_path_desktop` を呼ぶ |
| `rasterize_copc` | GeoTIFF への書き出し。`pcv_convert::raster::rasterize_path` を呼ぶ |
| `raster_preview_open`・`raster_preview_render`・`raster_preview_close` | ラスタ化のプレビュー。粗い点を `RasterPreviewState` に持つ |
| `compute_section_line` | 断面線。`pcv_core::section_line` を呼ぶ |
| `save_tool_file`・`save_text_file` | 結果のファイル・文字列を、選んだ場所に保存する |
| `export_point_cloud` | 開いている点群の番号を受け取り、そのファイルを選んだ場所へ写す(`export.rs`)。パスは受け取らない |
| `list_converted_files`・`remove_converted_files` | アプリのキャッシュに残した変換結果の一覧を返し、選んだものを消す(`converted_files.rs`)。開いているファイルと開いている途中のファイルは消さない。リンクはたどらない |

点群を読むコマンドは `async` で、`run_tool` が `spawn_blocking` に出します。同時に動かすのは1つだけです。変換とツールは `ConversionState::begin` で同じ枠を取り、枠が埋まっていれば後から来た方を「別の変換またはツールの処理が進行中です」で断ります（F17。ツールの実行中に変換が要るファイルを開いた場合も断る）。枠は `RunningJob` が持ち、処理が終わるか panic して `RunningJob` が捨てられると空きます。
panic は `catch_unwind` で文字列のエラーにします(ADR-0015)。進捗はツール専用の `tool-progress` イベント(`EVENT_TOOL_PROGRESS`。中身は `ToolProgressEvent`)を使い、完了・失敗のイベントは出さず、結果は戻り値(`ToolOutput` など)で返します。
出力先は一時フォルダ配下の `pcv-tools/`(`tool_output_path`)です。流れは[点の選択・断面・結合](../flows/point-cloud-tools.md)の章を見てください。

## `app_update.rs`: アプリの更新

`download_update` が、新しい版の確認とダウンロードを行います。進み具合は引数の `Channel` で画面に送ります。`install_downloaded_update` が、ダウンロードしたインストーラーを実行してアプリを閉じます。
Windows ではインストーラーを起動したところでアプリが終わるので、成功したときは画面に戻りません。Android ではエラーを返します。
流れは[配布](../distribution.md)の章を見てください。

## `lib.rs`: プロトコルの振り分けとログ

`run()` が起動時に行う初期化を1箇所にまとめています。

- `init_logging()` — Android では `android_logger`（タグ `pcv`）、デスクトップでは
  `env_logger`（従来どおり stderr）。`tauri-plugin-log` ではなくこの最小構成を
  選んだ理由は [ADR-0013](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0013-crash-visibility.md) にあります
- `install_panic_hook()` — `std::panic::set_hook` で panic のメッセージを
  `log::error!` に流す。`catch_unwind` で囲んでいない場所の panic も、
  落ちる前に記録だけは残します
- `setup_android_temp_dir()` — Android でのみ、起動直後にキャッシュディレクトリへ
  `TMPDIR` を向け直します

`pcv://` の URL（1セグメント）をノードデータの要求（`/<generation>/<level>-<x>-<y>-<z>`）として解析する処理もここにあります。
`#[tauri::command]` でフロントから呼べる関数のうち、このファイルにあるのは `report_diagnostic`（フロントの診断メッセージを標準出力に出す）だけです。

## まず読むファイル

- [`src-tauri/src/copc_state.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/copc_state.rs) — 開いているファイルの表とノードの読み出し
- [`src-tauri/src/copc_pool.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/copc_pool.rs) — `CopcPool`
- [`src-tauri/src/conversion.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/conversion.rs) — 変換コマンドとイベント通知
- [`src-tauri/src/tools.rs`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/src-tauri/src/tools.rs) — ツールのコマンドと `run_tool`
- [`TaskSheets/ADR-0007-pcv-protocol-concurrency.md`](https://github.com/dOtOb9/point-cloud-viewer/blob/main/TaskSheets/ADR-0007-pcv-protocol-concurrency.md) — `CopcPool` が今の形になった経緯
