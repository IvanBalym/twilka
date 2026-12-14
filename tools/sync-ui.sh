#!/usr/bin/env bash
# Подтянуть свежий UI-кит из twilka-styles-ui в packages/ui
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
git clone --depth 1 "${UI_REPO:-https://github.com/IvanBalym/twilka-styles-ui}" "$TMP/ui"
rm -rf "$ROOT/packages/ui/src"
cp -r "$TMP/ui/src" "$ROOT/packages/ui/src"
rm -rf "$ROOT/packages/ui/src/preview"
rm -rf "$TMP"
echo "packages/ui обновлён"
