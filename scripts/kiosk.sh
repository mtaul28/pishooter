#!/usr/bin/env bash
# Launch the PiShooter UI full-screen in Chromium (started from desktop autostart).
URL="${PISHOOTER_URL:-http://localhost:8080}"

# Wait for the server (up to 60 s after boot).
for _ in $(seq 1 60); do
  curl -fs "$URL/api/state" >/dev/null 2>&1 && break
  sleep 1
done

BROWSER="$(command -v chromium || command -v chromium-browser)"
if [[ -z "$BROWSER" ]]; then
  echo "Chromium not found" >&2
  exit 1
fi

# Clear the "Chromium didn't shut down correctly" flag after power cuts.
PREFS="$HOME/.config/chromium/Default/Preferences"
if [[ -f "$PREFS" ]]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"Crashed"/"exit_type":"Normal"/' "$PREFS"
fi

# Raspberry Pi OS adds --force-renderer-accessibility (for screen readers) to every launch,
# which rebuilds an accessibility tree on each screen change; a kiosk doesn't need it.
exec "$BROWSER" \
  --kiosk "$URL" \
  --disable-renderer-accessibility \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --no-first-run \
  --autoplay-policy=no-user-gesture-required \
  --disable-features=Translate \
  --overscroll-history-navigation=0 \
  --disable-pinch \
  --check-for-update-interval=31536000 \
  --password-store=basic \
  --ozone-platform-hint=auto
