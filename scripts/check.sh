#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for pkg in . examples/booking; do
  shiki fmt --check "$pkg"
  shiki check "$pkg"
  shiki lint "$pkg"
  shiki test "$pkg"
done
npm test
