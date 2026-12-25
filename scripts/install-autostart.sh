#!/bin/sh
# نصب اجرای خودکار بات:
#   مک     → launchd (LaunchAgent)
#   لینوکس → systemd (سرویس کاربر)
# روی ویندوز از scripts/install-autostart.ps1 استفاده کن.
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [ ! -f "$ROOT/.env" ]; then
  echo "❌ اول فایل .env را بساز:  cp .env.example .env" >&2
  exit 1
fi

# پیدا کردن مسیر node
NODE=""
for candidate in /usr/local/bin/node /opt/homebrew/bin/node /usr/bin/node; do
  if [ -x "$candidate" ]; then NODE="$candidate"; break; fi
done
if [ -z "$NODE" ] && command -v node >/dev/null 2>&1; then
  NODE="$(command -v node)"
fi
if [ -z "$NODE" ]; then
  echo "❌ Node.js پیدا نشد." >&2
  exit 1
fi

OS="$(uname -s)"

# ------------------------------------------------------------------ مک
if [ "$OS" = "Darwin" ]; then
  LABEL="com.soroushplus.filebot"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  mkdir -p "$HOME/Library/LaunchAgents" "$ROOT/data"

  # نکته: فرایندِ اصلی همان node است (نه caffeinate) تا دسترسی‌های macOS
  # (Full Disk Access) به خودِ node داده شود؛ بات خودش caffeinate را فرزند می‌کند.
  cat > "$PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$ROOT/src/index.js</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$ROOT</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$ROOT/data/bot.log</string>
  <key>StandardErrorPath</key>
  <string>$ROOT/data/bot.err.log</string>
</dict>
</plist>
PLIST_EOF

  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$PLIST"
  launchctl enable "gui/$(id -u)/$LABEL"
  launchctl kickstart -k "gui/$(id -u)/$LABEL"

  echo "✅ نصب شد: $PLIST"
  echo "   لاگ‌ها: $ROOT/data/bot.log"
  echo "   برای حذف: ./scripts/uninstall-autostart.sh"
  exit 0
fi

# ---------------------------------------------------------------- لینوکس
if [ "$OS" = "Linux" ]; then
  UNIT_DIR="$HOME/.config/systemd/user"
  UNIT="$UNIT_DIR/soroushplus-filebot.service"
  mkdir -p "$UNIT_DIR" "$ROOT/data"

  cat > "$UNIT" <<UNIT_EOF
[Unit]
Description=SoroushPlus Filebot
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$ROOT
ExecStart=$NODE $ROOT/src/index.js
Restart=always
RestartSec=5
StandardOutput=append:$ROOT/data/bot.log
StandardError=append:$ROOT/data/bot.err.log

[Install]
WantedBy=default.target
UNIT_EOF

  systemctl --user daemon-reload
  systemctl --user enable --now soroushplus-filebot.service
  # تا وقتی لاگین نیستی هم بات اجرا بماند (اختیاری؛ اگر نشد بی‌خیال).
  loginctl enable-linger "$USER" 2>/dev/null || true

  echo "✅ نصب شد: $UNIT"
  echo "   وضعیت: systemctl --user status soroushplus-filebot"
  echo "   برای حذف: ./scripts/uninstall-autostart.sh"
  exit 0
fi

echo "❌ این سیستم‌عامل ($OS) پشتیبانی نمی‌شود. روی ویندوز از scripts/install-autostart.ps1 استفاده کن." >&2
exit 1
