#!/bin/bash
# NTSJA（新約聖書ギリシア語辞典）PDF の生成スクリプト
# 使い方:  bash make.sh            … 確定した密度（dense）で作る
#          DENSITY=spacious bash make.sh … 広い組版で作る
set -e
cd "$(dirname "$0")"
DENSITY="${DENSITY:-dense}"
CH="$HOME/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"
if [ "$DENSITY" = "dense" ]; then BOOK=book-dense.html; else BOOK=book.html; fi
echo "[1/5] 本文の生成 (build-edition.py)"
python3 build-edition.py
echo "[2/5] 本の組み立て・1回目 (build-book.py, DENSITY=$DENSITY)"
DENSITY=$DENSITY python3 build-book.py
echo "[3/5] 仮印刷 (book-pass1.pdf)"
"$CH" --headless --disable-gpu --no-sandbox --print-to-pdf=book-pass1.pdf --no-pdf-header-footer "file://$PWD/$BOOK"
echo "[4/5] ページ番号の測定 (scan-book.py)"
python3 scan-book.py book-pass1.pdf
echo "[5/5] 本の組み立て・2回目と本印刷 (NTSJA-2026.pdf)"
DENSITY=$DENSITY python3 build-book.py
"$CH" --headless --disable-gpu --no-sandbox --print-to-pdf=NTSJA-2026.pdf --no-pdf-header-footer "file://$PWD/$BOOK"
echo "--- 検証 ---"
pdfinfo NTSJA-2026.pdf | grep Pages
echo "語義マーカー数（7,062のはず）: $(pdftotext NTSJA-2026.pdf - | grep -c '〔G')"
ls -la NTSJA-2026.pdf
