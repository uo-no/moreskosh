#!/bin/sh
# Playwright の公式イメージの中で検証を実行する（キュー #782）。書体と Chromium がそろい、手元と CI で同じ描画になる。
#   sh tests/browser/run-in-docker.sh tests/browser/verify-visual.cjs [--update]
# 版は package.json・.github/workflows/screen-tests.yml と合わせる。docker が必要（このクラウド環境では dockerd を先に起動する）。
set -eu
VERSION=1.63.0
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# playwright の npm パッケージはイメージに入っていないので、手元のもの（無ければ入れる）を渡す
MODULES="$(node -e "console.log(require('path').dirname(require('path').dirname(require.resolve('playwright/package.json'))))" 2>/dev/null || true)"
[ -n "$MODULES" ] || MODULES="$(npm root -g)"
GOT="$(node -p "require('$MODULES/playwright/package.json').version")"
[ "$GOT" = "$VERSION" ] || { echo "playwright $VERSION が必要です（今は $GOT）：npm install --no-save playwright@$VERSION" >&2; exit 1; }
MODULES="$(cd "$MODULES" && pwd -P)"
exec docker run --rm --ipc=host --user "$(id -u):$(id -g)" \
  -v "$ROOT:/work" -v "$MODULES:/pw/node_modules:ro" -e NODE_PATH=/pw/node_modules -e ONLY="${ONLY:-}" -e HOME=/tmp \
  -w /work "mcr.microsoft.com/playwright:v$VERSION-noble" node "$@"
