#!/usr/bin/env bash
set -euo pipefail
DEV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export HA_DEV_RUNTIME_DIR="${HA_DEV_RUNTIME_DIR:-$DEV_DIR/.runtime}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HA_DEV_RUNTIME_DIR/browsers}"
python3 "$DEV_DIR/onboard.py"
python3 -m unittest discover -s "$DEV_DIR/../tests/release" -v
node --test "$DEV_DIR/../tests/"*.test.mjs
node "$DEV_DIR/../tests/e2e/notifications.mjs"
node "$DEV_DIR/../tests/e2e/mediarr.mjs"
node "$DEV_DIR/../tests/e2e/library.mjs"
node "$DEV_DIR/../tests/e2e/metadata.mjs"
node "$DEV_DIR/../tests/e2e/catalog.mjs"
node "$DEV_DIR/../tests/e2e/full-library.mjs"
node "$DEV_DIR/../tests/e2e/provider-config.mjs"
node "$DEV_DIR/../tests/e2e/cinema.mjs"

node "$DEV_DIR/../tests/e2e/security.mjs"
