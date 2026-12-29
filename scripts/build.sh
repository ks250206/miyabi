#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist/host
shiki build examples/booking/src/lib.shiki --target js -o dist/booking.mjs
cp host/*.mjs dist/host/
cp examples/booking/web/* dist/
