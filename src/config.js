import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { osName } from './platform.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** خواندن ساده‌ی فایل .env بدون نیاز به پکیج بیرونی */
function loadEnvFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnvFile(path.join(ROOT, '.env'));

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value).trim());
}

function expandPath(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  return path.resolve(trimmed.replace(/^~(?=$|[/\\])/, os.homedir()));
}

function list(value) {
  return String(value || '')
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function int(value, fallback) {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

function oneOf(value, allowed, fallback) {
  const v = String(value || '').trim().toLowerCase();
  return allowed.includes(v) ? v : fallback;
}

const MB = 1024 * 1024;

export const config = {
  /** توکن بات (الزامی) */
  token: (process.env.SPLUS_BOT_TOKEN || '').trim(),
  apiBaseUrl: (process.env.SPLUS_API_BASE || 'https://api.splus.ir').trim().replace(/\/+$/, ''),

  /** نام نمایشی بات که در متن راهنما دیده می‌شود */
  botName: (process.env.SPLUS_BOT_NAME || 'دستیار انتقال فایل').trim(),
  /** نام تو یا کامپیوترت؛ اگر خالی باشد فقط نام سیستمعامل نشان داده می‌شود */
  ownerName: (process.env.SPLUS_OWNER_NAME || '').trim(),
  /** نام سیستمعامل (خودکار: مک / لینوکس / ویندوز) */
  osName,

  /** پوشه‌ی کتابخانه روی دیسک (همه‌ی فایل‌ها این‌جا ذخیره می‌شوند) */
  downloadDir: expandPath(process.env.SPLUS_DOWNLOAD_DIR || '~/Downloads/SoroushPlusBot'),
  /** پوشه‌ی داده‌های بات */
  dataDir: expandPath(process.env.SPLUS_DATA_DIR || path.join(ROOT, 'data')),

  /** notify = وقتی فایلی پاک شد خبر بده | off = هیچی نگو. هیچ‌وقت خودکار بازیابی نمی‌کند. */
  watch: oneOf(process.env.SPLUS_WATCH, ['notify', 'off'], 'notify'),

  /** true = بدون پرسیدن ذخیره کن (پیش‌فرض: می‌پرسد) */
  autoSave: bool(process.env.SPLUS_AUTO_SAVE, false),

  /** ۰ = سقفی نگذار، بگذار سرور تصمیم بگیرد */
  maxDownloadMb: Math.max(0, int(process.env.SPLUS_MAX_DOWNLOAD_MB, 0)),

  /** smart = عکس/ویدیو بومی، بقیه فایل | file = همه‌چیز به‌صورت فایل */
  uploadMode: oneOf(process.env.SPLUS_UPLOAD_MODE, ['smart', 'file'], 'smart'),

  /** چقدر صبر کن تا بقیه‌ی اعضای یک آلبوم برسند */
  albumDebounceMs: Math.max(500, int(process.env.SPLUS_ALBUM_DEBOUNCE_MS, 2500)),
  /** چقدر صبر کن تا پاک‌شدن‌ها جمع شوند و یک پیام بفرستم */
  missingDebounceMs: Math.max(500, int(process.env.SPLUS_MISSING_DEBOUNCE_MS, 4000)),
  /** فاصله‌ی بررسی پوشه برای تشخیص پاک‌شدن */
  missingScanIntervalMs: Math.max(5_000, int(process.env.SPLUS_MISSING_SCAN_MS, 30_000)),
  /** حداقل فاصله بین دو بازیابی یک فایل */
  restoreCooldownMs: Math.max(1_000, int(process.env.SPLUS_RESTORE_COOLDOWN_MS, 5_000)),

  /**
   * سقف آپلود فایل. پیش‌فرض ۵۰ مگابایت است، چون **Bot API سروش‌پلاس** برای همه‌ی بات‌ها
   * (مستقل از نوع اکانت عادی/پرو) حداکثر ۵۰ مگابایت اجازه می‌دهد؛ سقف اکانت پرو مربوط به
   * خودِ اپلیکیشن است، نه API بات. با آزمایش واقعی هم تأیید شد: ۴۵ مگابایت قبول، ۵۱ مگابایت رد.
   * ۰ = بی‌سقف (خودت می‌دانی چه می‌کنی؛ سرور در هر حال رد می‌کند).
   */
  maxUploadMb: Math.max(0, int(process.env.SPLUS_MAX_UPLOAD_MB, 50)),
  /** سقف آپلود عکس (پیش‌فرض ۱۰ مگابایت — سقف Bot API). ۰ = سقفی نگذار */
  maxPhotoMb: Math.max(0, int(process.env.SPLUS_MAX_PHOTO_MB, 10)),

  /**
   * اگر فایل از سقف آپلود بزرگ‌تر بود، خودکار به قطعات کوچک تقسیم و فرستاده شود.
   * (چون Bot API سروش‌پلاس سقف ۵۰ مگابایتی دارد و با اکانت پرو هم بالا نمی‌رود.)
   */
  splitLarge: bool(process.env.SPLUS_SPLIT_LARGE, true),
  /** حجم هر قطعه (مگابایت). کمی کمتر از سقف تا سرباره‌ی multipart جا شود */
  splitPartMb: Math.max(1, int(process.env.SPLUS_SPLIT_PART_MB, 45)),

  ownerIds: list(process.env.SPLUS_OWNER_IDS).map(Number).filter(Number.isFinite),
  ownerUsernames: list(process.env.SPLUS_OWNER_USERNAMES).map((u) => u.replace(/^@/, '').toLowerCase()),

  logLevel: oneOf(process.env.SPLUS_LOG_LEVEL, ['silent', 'info', 'debug'], 'info'),
};

export const indexPath = path.join(config.dataDir, 'index.json');
export const MB_BYTES = MB;

/** سقف آپلود فایل بر حسب بایت (۰ = بی‌سقف؛ تصمیم با سرور) */
export const maxUploadBytes = config.maxUploadMb * MB;
/** سقف آپلود عکس بر حسب بایت (۰ = بی‌سقف؛ تصمیم با سرور) */
export const maxPhotoBytes = config.maxPhotoMb * MB;
/** حجم هر قطعه هنگام تقسیم فایل بزرگ، بر حسب بایت */
export const splitPartBytes = config.splitPartMb * MB;

/** عنوانی که در متن‌ها به کاربر نشان می‌دهیم: «نام تو (سیستم‌عامل)» */
export function deviceTitle() {
  return config.ownerName ? `${config.ownerName} (${config.osName})` : config.osName;
}
