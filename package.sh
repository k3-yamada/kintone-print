#!/bin/sh
# PrintPack ストア提出用 zip を作成する (tests と開発用ファイルを除く)
set -e
cd "$(dirname "$0")"
OUT="printpack.zip"
rm -f "$OUT"
zip -r "$OUT" \
  manifest.json lib.js content.js background.js \
  popup.html popup.css popup.js \
  options.html options.css options.js \
  print.html print.css print.js icons \
  -x '*.DS_Store*'
echo "作成しました: $OUT"
unzip -l "$OUT"
