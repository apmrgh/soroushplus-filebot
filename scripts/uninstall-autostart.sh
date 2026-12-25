#!/bin/sh
# حذف اجرای خودکار بات (مک: launchd · لینوکس: systemd)
# روی ویندوز از scripts/uninstall-autostart.ps1 استفاده کن.
set -eu

OS="$(uname -s)"

if [ "$OS" = "Darwin" ]; then
  LABEL="com.soroushplus.filebot"
  PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  echo "🗑 اجرای خودکار (launchd) حذف شد."
  exit 0
fi

if [ "$OS" = "Linux" ]; then
  systemctl --user disable --now soroushplus-filebot.service 2>/dev/null || true
  rm -f "$HOME/.config/systemd/user/soroushplus-filebot.service"
  systemctl --user daemon-reload 2>/dev/null || true
  echo "🗑 اجرای خودکار (systemd) حذف شد."
  exit 0
fi

echo "ℹ️ روی ویندوز از scripts/uninstall-autostart.ps1 استفاده کن."
