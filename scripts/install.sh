#!/usr/bin/env bash
# PiShooter installer for Raspberry Pi OS (Bookworm or newer, Desktop edition).
# Run as your normal user (not with sudo):   ./scripts/install.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="$(id -un)"
USER_HOME="$(getent passwd "$USER_NAME" | cut -d: -f6)"
PORT="${PISHOOTER_PORT:-8080}"

if [[ $EUID -eq 0 ]]; then
  echo "Run this as your normal user, not root. It will ask for sudo when needed." >&2
  exit 1
fi

echo "==> Installing PiShooter from $APP_DIR for user $USER_NAME"

echo "==> System packages"
sudo apt-get update
sudo apt-get install -y python3-venv python3-pip python3-gpiozero espeak-ng curl bluez ffmpeg
if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
  sudo apt-get install -y chromium || sudo apt-get install -y chromium-browser
fi

echo "==> Python environment"
# --system-site-packages lets the venv use the distro's gpiozero/lgpio for Pi GPIO buttons.
python3 -m venv --system-site-packages "$APP_DIR/.venv"
"$APP_DIR/.venv/bin/pip" install --upgrade pip
"$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/server/requirements.txt"
"$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/server/requirements-ble.txt" || echo "   (Bluetooth support not installed; USB boards still work)"

echo "==> Permissions for USB serial, GPIO and Bluetooth"
for g in dialout gpio bluetooth; do
  getent group "$g" >/dev/null && sudo usermod -aG "$g" "$USER_NAME" || true
done

echo "==> Server service (pishooter.service)"
if [[ -f /etc/systemd/system/dartpi.service ]]; then  # the project used to be called DartPi
  sudo systemctl disable --now dartpi.service || true
  sudo rm -f /etc/systemd/system/dartpi.service
fi
rm -f "$USER_HOME/.config/autostart/dartpi-kiosk.desktop"
sudo tee /etc/systemd/system/pishooter.service >/dev/null <<EOF
[Unit]
Description=PiShooter electronic dart machine
After=network.target bluetooth.target

[Service]
User=$USER_NAME
WorkingDirectory=$APP_DIR/server
ExecStart=$APP_DIR/.venv/bin/python -m pishooter --port $PORT
Restart=always
RestartSec=2
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable pishooter.service
sudo systemctl restart pishooter.service

echo "==> Kiosk autostart"
chmod +x "$APP_DIR/scripts/kiosk.sh"
mkdir -p "$USER_HOME/.config/autostart"
cat > "$USER_HOME/.config/autostart/pishooter-kiosk.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=PiShooter
Exec=env PISHOOTER_URL=http://localhost:$PORT $APP_DIR/scripts/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF

echo "==> Display: 1080p at 60 Hz"
# A Pi 4 can't animate the UI smoothly at 4K (and 4K over HDMI is often only 30 Hz), so ask the
# desktop (labwc + kanshi) for 1080p60. Left alone if a display layout has already been saved.
KANSHI="$USER_HOME/.config/kanshi/config"
if [[ ! -s "$KANSHI" ]]; then
  mkdir -p "$(dirname "$KANSHI")"
  cat > "$KANSHI" <<EOF
# PiShooter: run the TV/monitor at 1080p60. One profile per HDMI port.
profile hdmi1 {
	output HDMI-A-1 enable mode 1920x1080@60.000 position 0,0 scale 1.0
}
profile hdmi2 {
	output HDMI-A-2 enable mode 1920x1080@60.000 position 0,0 scale 1.0
}
EOF
fi

if command -v raspi-config >/dev/null 2>&1; then
  echo "==> Boot to desktop with auto-login, disable screen blanking"
  sudo raspi-config nonint do_boot_behaviour B4 || true
  sudo raspi-config nonint do_blanking 1 || true
fi

cat <<EOF

PiShooter installed.
  * Server:      sudo systemctl status pishooter     (logs: journalctl -u pishooter -f)
  * Open:        http://localhost:$PORT
  * Kiosk:       starts automatically after reboot (scripts/kiosk.sh)

Reboot now to start in kiosk mode:  sudo reboot
EOF
