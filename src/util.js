import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMac } from './platform.js';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** تبدیل ارقام لاتین به فارسی برای نمایش */
export function fa(value) {
  return String(value).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

export function humanSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return 'نامشخص';
  const units = ['بایت', 'کیلوبایت', 'مگابایت', 'گیگابایت', 'ترابایت'];
  let value = n;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  const rounded = i === 0 ? Math.round(value) : value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return fa(`${rounded} ${units[i]}`);
}

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------- دوسویه (RTL)
// وقتی خط با یک نام فایل لاتین شروع شود، جهتِ پاراگراف چپ‌به‌راست می‌شود و
// متن فارسی به‌هم می‌ریزد. این نشان‌ها آن را درست می‌کنند.
export const RLM = '\u200F'; // نشان راست‌به‌چپ: جهت پاراگراف را RTL می‌کند
const FSI = '\u2068'; // جداسازِ «اولین کاراکتر قوی جهت را تعیین کن»
const PDI = '\u2069'; // پایان جداساز

/**
 * یک قطعه‌ی متن (مثل نام فایل یا مسیر) را جدا می‌کند تا ترتیبِ
 * بقیه‌ی خط را به‌هم نریزد. جهتِ خودِ آن هم از روی محتوایش انتخاب می‌شود.
 */
export function iso(text) {
  return `${FSI}${text}${PDI}`;
}

/** ابتدای خط یک نشان RLM می‌گذارد تا کل خط راست‌به‌چپ خوانده شود. */
export function rtl(text) {
  return `${RLM}${text}`;
}

export function shortId() {
  return crypto.randomBytes(6).toString('hex');
}

const MIME_EXT = {
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
  'application/x-rar-compressed': '.rar',
  'application/vnd.rar': '.rar',
  'application/x-7z-compressed': '.7z',
  'application/gzip': '.gz',
  'application/x-tar': '.tar',
  'application/json': '.json',
  'application/xml': '.xml',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'image/heic': '.heic',
  'image/svg+xml': '.svg',
  'image/tiff': '.tiff',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'video/webm': '.webm',
  'video/x-msvideo': '.avi',
  'video/3gpp': '.3gp',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/flac': '.flac',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/html': '.html',
};

export function mimeToExt(mime) {
  if (!mime) return '';
  return MIME_EXT[String(mime).toLowerCase().split(';')[0].trim()] || '';
}

export function extFromPath(filePath) {
  const ext = path.extname(String(filePath || ''));
  return /^\.[A-Za-z0-9]{1,10}$/.test(ext) ? ext.toLowerCase() : '';
}

/** اسم فایل را برای ذخیره روی دیسک (هر سه سیستمعامل) امن می‌کند */
export function sanitizeName(name, fallback = 'file') {
  let out = String(name || '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[/\\]/g, '_')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/^[.\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // ویندوز نام‌هایی که با نقطه یا فاصله تمام می‌شوند را قبول نمی‌کند.
  out = out.replace(/[. ]+$/, '');

  if (!out || out === '.' || out === '..') out = fallback;

  // نام‌های رزروشده‌ی ویندوز (CON، NUL، COM1، …) را با پیشوند خنثی می‌کنیم.
  const stem = path.basename(out, path.extname(out));
  if (WINDOWS_RESERVED.has(stem.toLowerCase())) out = `_${out}`;

  const ext = path.extname(out);
  if (out.length > 180) out = out.slice(0, Math.max(1, 180 - ext.length)) + ext;
  return out;
}

/** نام‌هایی که ویندوز برای دستگاه‌ها نگه داشته و نمی‌شود فایل با آن اسم ساخت */
const WINDOWS_RESERVED = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

/**
 * جای‌گزینی اتمیکِ یک فایل.
 * در ویندوز، rename روی فایلِ از قبل موجود ممکن است EPERM بدهد؛ این تابع
 * آن حالت را با حذف مقصد و تلاش دوباره مدیریت می‌کند.
 */
export function replaceFileSync(source, destination) {
  try {
    fs.renameSync(source, destination);
  } catch (error) {
    if (['EPERM', 'EEXIST', 'EACCES'].includes(error.code)) {
      fs.rmSync(destination, { force: true });
      fs.renameSync(source, destination);
    } else {
      throw error;
    }
  }
}

/** نسخه‌ی async همان replaceFileSync */
export async function replaceFile(source, destination) {
  try {
    await fs.promises.rename(source, destination);
  } catch (error) {
    if (['EPERM', 'EEXIST', 'EACCES'].includes(error.code)) {
      await fs.promises.rm(destination, { force: true });
      await fs.promises.rename(source, destination);
    } else {
      throw error;
    }
  }
}

export function prettyPath(fullPath) {
  const home = os.homedir();
  const str = String(fullPath);
  return str.startsWith(home) ? `~${str.slice(home.length)}` : str;
}

const FA_DATE = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' });

export function formatDate(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '—';
  try {
    return FA_DATE.format(new Date(n));
  } catch {
    return new Date(n).toISOString();
  }
}

/** الگوهای یک مسیر فایل معتبر در مک، لینوکس و ویندوز */
const PATH_PATTERNS = [
  /^~(?=$|[/\\])/, // ~/x
  /^file:\/\//i, // file:///x
  /^\/(Users|Volumes|private|tmp|var|opt|home|mnt|media|srv|root)(\/|$)/, // مسیرهای مک/لینوکس
  /^[A-Za-z]:[\\/]/, // ویندوز: C:\x یا C:/x
  /^\\\\[^\\]/, // ویندوز: \\server\share
];

/** آیا این متن شبیه مسیر یک فایل است؟ */
export function looksLikePath(text) {
  const t = String(text || '').trim();
  if (!t || t.includes('\n')) return false;
  return PATH_PATTERNS.some((re) => re.test(t));
}

export function normalizeUserPath(text) {
  let t = String(text || '').trim();
  if (t.startsWith('file://')) {
    try {
      t = decodeURIComponent(new URL(t).pathname);
      // ویندوز: file:///C:/x را به C:/x برمی‌گردانیم
      if (/^\/[A-Za-z]:\//.test(t)) t = t.slice(1);
    } catch {
      t = t.replace(/^file:\/\//, '');
    }
  }
  return t.replace(/^~(?=$|[/\\])/, os.homedir());
}

export const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic']);
export const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp']);

export function extOf(filePath) {
  return path.extname(String(filePath || '')).toLowerCase();
}

export function truncate(text, max = 200) {
  const str = String(text ?? '');
  return str.length <= max ? str : `${str.slice(0, max - 1)}…`;
}

export function stripQuotes(value) {
  return String(value || '').trim().replace(/^["']|["']$/g, '');
}

/**
 * خطاهای سیستمی را به زبان آدمیزاد ترجمه می‌کند.
 * مخصوصاً EPERM/EACCES که روی مک وقتی پیش می‌آید که macOS اجازه‌ی خواندن
 * پوشه‌های محافظت‌شده (مثل Downloads) را به برنامه‌ای که از launchd اجرا شده نمی‌دهد.
 */
export function explainFsError(error) {
  const code = error?.code || '';
  if (code === 'EPERM' || code === 'EACCES') {
    if (isMac) {
      return [
        '⚠️ <b>مک اجازه‌ی خواندن این مسیر را به بات نمی‌دهد.</b>',
        '',
        'این پوشه یکی از پوشه‌های محافظت‌شده‌ی مک است (مثل Documents یا Desktop).',
        'یک‌بار روی مک به بات «دسترسی کامل به دیسک» بده تا دیگر هیچ‌وقت اجازه نخواهد —',
        'آن‌وقت از گوشی هم هر مسیری کار می‌کند.',
        '',
        'جزئیات: <code>EPERM</code>',
      ].join('\n');
    }
    return [
      '⚠️ <b>سیستم اجازه‌ی خواندن این مسیر را به بات نمی‌دهد.</b>',
      '',
      'مطمئن شو کاربری که بات را اجرا می‌کند به این پوشه دسترسی خواندن دارد',
      'و مسیر را با او اجرا شده است.',
      '',
      `جزئیات: <code>${code}</code>`,
    ].join('\n');
  }
  if (code === 'ENOENT') return '⚠️ این مسیر پیدا نشد.';
  const raw = String(error?.message || error);
  // بعضی پیام‌ها از قبل HTML دارند (مثل <code>مسیر</code>)؛ دوباره escape نکن.
  if (/<[a-z][^>]*>/i.test(raw)) return `⚠️ ${raw}`;
  return `⚠️ خطا: <code>${escapeHtml(raw)}</code>`;
}
