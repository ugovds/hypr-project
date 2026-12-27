#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SANDBOX_BIN="$PROJECT_DIR/node_modules/electron/dist/chrome-sandbox"

EXTRA_ARGS=()
# Ubuntu 24.04 restricts unprivileged userns; if chrome-sandbox is not setuid-root, Electron aborts with SIGTRAP.
if [ ! -e "$SANDBOX_BIN" ] || [ ! -u "$SANDBOX_BIN" ] || [ "$(stat -c '%u' "$SANDBOX_BIN" 2>/dev/null || echo 1)" -ne 0 ]; then
  EXTRA_ARGS+=("--no-sandbox")
fi

cd "$PROJECT_DIR"
exec "$PROJECT_DIR/node_modules/.bin/electron" \
  "${EXTRA_ARGS[@]}" \
  --ozone-platform-hint=auto \
  --enable-features=WaylandWindowDecorations \
  "$PROJECT_DIR/out/main/index.cjs" "$@"
