#!/bin/sh
# نصب دستور ترمینال  splus-send  (مک و لینوکس)
# روی ویندوز این دستور را با «npm link» نصب کن (bin/splus-send.js).
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="$ROOT/bin/splus-send"

chmod +x "$SOURCE"

TARGET_DIR=""
for dir in /usr/local/bin "$HOME/.local/bin"; do
  if [ -d "$dir" ] && [ -w "$dir" ]; then
    TARGET_DIR="$dir"
    break
  fi
done

if [ -z "$TARGET_DIR" ]; then
  mkdir -p "$HOME/.local/bin"
  TARGET_DIR="$HOME/.local/bin"
  echo "ℹ️  /usr/local/bin قابل نوشتن نبود؛ در ~/.local/bin نصب می‌کنم."
  echo "   مطمئن شو این خط توی ~/.zshrc هست:"
  echo '     export PATH="$HOME/.local/bin:$PATH"'
fi

ln -sf "$SOURCE" "$TARGET_DIR/splus-send"

echo "✅ نصب شد: $TARGET_DIR/splus-send"
echo
echo "امتحان کن:"
echo "  splus-send --help"
echo "  splus-send ~/Desktop/some-file.pdf"
