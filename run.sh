#!/bin/sh
# اجراکننده‌ی بات فایل سروش‌پلاس (مک و لینوکس).  استفاده:  ./run.sh
# روی ویندوز از run.cmd استفاده کن.
set -eu

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "❌ Node.js پیدا نشد. از https://nodejs.org نسخه‌ی ۱۸ یا بالاتر را نصب کن." >&2
  exit 1
fi

if [ ! -f .env ]; then
  echo "❌ فایل .env وجود ندارد. اول این را اجرا کن:" >&2
  echo "     cp .env.example .env" >&2
  exit 1
fi

exec node src/index.js "$@"
