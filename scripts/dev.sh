#!/usr/bin/env bash
# Run PiShooter on a laptop for development (macOS / Linux). Open http://localhost:8080
# Without a board attached, tap the on-screen board or use the browser console: dart('T20')
# Bluetooth support is optional here: ./.venv/bin/pip install -r server/requirements-ble.txt
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="$APP_DIR/.venv/bin/python"
if [[ ! -x "$PY" ]]; then
  python3 -m venv "$APP_DIR/.venv"
fi
# Install (or repair a half-finished install) whenever the core packages are missing.
if ! "$PY" -c "import aiohttp, serial" >/dev/null 2>&1; then
  echo "Installing Python packages…"
  "$PY" -m pip install --upgrade pip
  "$PY" -m pip install -r "$APP_DIR/server/requirements.txt"
fi
cd "$APP_DIR/server"
# Media packs live outside the repo; share the Pi's default location.
exec "$PY" -m pishooter --data "${PISHOOTER_DATA:-$APP_DIR/.devdata}" --media "${PISHOOTER_MEDIA:-$HOME/.pishooter/media}" "$@"
