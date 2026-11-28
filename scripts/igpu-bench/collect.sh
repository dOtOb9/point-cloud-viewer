#!/bin/sh
set -e
dest="${1:?使い方: PCV_BENCH_SSH_TARGET=<利用者名>@<ThinkBook の IP> sh scripts/igpu-bench/collect.sh <保存先ディレクトリ>}"
target="${PCV_BENCH_SSH_TARGET:?ThinkBook の接続先を PCV_BENCH_SSH_TARGET=<利用者名>@<IP> で指定してください}"
mkdir -p "$dest"
scp -r -i ~/.ssh/thinkbook_ed25519 "$target:C:/pcv-bench/out/." "$dest/"
echo "回収しました: $dest"
