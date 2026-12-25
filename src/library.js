import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ApiError } from './api.js';
import { MB_BYTES, config } from './config.js';
import { extFromPath, fa, humanSize, mimeToExt, prettyPath, sanitizeName, sleep } from './util.js';

// ---------------------------------------------------------------- مسیر و نام

/**
 * آیا بات می‌تواند پوشه‌های محافظت‌شده را بخواند؟
 * فقط macOS برای Documents/Desktop/Downloads از کاربر اجازه می‌گیرد؛ در
 * لینوکس و ویندوز چنین محدودیتی در این سطح وجود ندارد و همیشه آزاد است.
 */
export function blockedFolders() {
  if (process.platform !== 'darwin') return [];

  const targets = [
    config.downloadDir,
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop'),
  ];
  const blocked = [];
  for (const target of targets) {
    try {
      if (fs.existsSync(target)) fs.readdirSync(target);
    } catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES') blocked.push(target);
    }
  }
  return blocked;
}

export function absoluteFor(item) {
  return path.join(config.downloadDir, item.relPath || item.name);
}

export function itemExists(item) {
  try {
    return fs.statSync(absoluteFor(item)).isFile();
  } catch {
    return false;
  }
}

export function mediaFilename(media) {
  const ext = mimeToExt(media.mime) || extFromPath(media.filePath) || '';
  let base = media.name ? sanitizeName(media.name) : '';
  if (!base) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    base = `${media.kind}_${stamp}${ext}`;
  } else if (!path.extname(base) && ext) {
    base += ext;
  }
  return base;
}

export function uniqueName(dir, name) {
  if (!fs.existsSync(path.join(dir, name))) return name;
  const ext = path.extname(name);
  const stem = path.basename(name, ext);
  for (let i = 1; i < 5000; i += 1) {
    const candidate = `${stem} (${i})${ext}`;
    if (!fs.existsSync(path.join(dir, candidate))) return candidate;
  }
  return `${stem} (${Date.now()})${ext}`;
}

// ------------------------------------------------------------- فهرست‌ها

/** آیتم‌هایی که روی دیسک ذخیره شده‌اند ولی فایلشان دیگر نیست */
export function missingItems(store) {
  return store
    .itemsWithStatus('saved')
    .filter((item) => !itemExists(item))
    .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

export function pendingItems(store) {
  return store.itemsWithStatus('pending').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

// -------------------------------------------------- ذخیره کردن از سرور

function guardSize(item) {
  if (config.maxDownloadMb > 0 && Number(item.declaredSize) > config.maxDownloadMb * MB_BYTES) {
    throw new Error(
      `حجم فایل ${humanSize(item.declaredSize)} است و از سقف تنظیم‌شده (${fa(config.maxDownloadMb)} مگابایت) بیشتر است.`,
    );
  }
}

/** پیام خطای خوانا برای ناکامی در دانلود */
export function explainDownloadError(error, item) {
  const sizeLine = item?.declaredSize ? `\n📦 حجم فایل: ${humanSize(item.declaredSize)}` : '';
  const serverLine = `\n🔎 پاسخ سرور: <code>${String(error.message).slice(0, 200)}</code>`;

  if (error instanceof ApiError && error.isTooBig) {
    return `سروش‌پلاس اجازه‌ی دانلود این فایل را نداد چون حجمش زیاد است.${sizeLine}${serverLine}`;
  }
  if (error instanceof ApiError && error.errorCode === 400) {
    return `سرور این فایل را قبول نکرد (احتمالاً حجم زیاد است یا فایل دیگر روی سرور نیست).${sizeLine}${serverLine}`;
  }
  if (error?.httpStatus === 413 || error?.httpStatus === 400) {
    return `سرور در دانلود فایل خطا داد (احتمالاً حجم زیاد است).${sizeLine}${serverLine}`;
  }
  return `${error.message}${sizeLine}`;
}

/**
 * فایل را با چند بار تلاش از سرور می‌گیرد.
 *
 * چرا؟ چون گاهی سرور بلافاصله بعد از فرستادن فایل، آن را «خالی یا ناقص»
 * تحویل می‌دهد. در آن حالت چند ثانیه صبر می‌کنیم و دوباره امتحان می‌کنیم.
 */
async function downloadFromServer({ api, item, absolute, attempts = 4 }) {
  let lastError;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const file = await api.getFile(item.fileId);
      if (!file?.file_path) throw new Error('سرور آدرس فایل را برنگرداند.');

      const { bytes } = await api.downloadTo(file.file_path, absolute, {
        expectedSize: Number(item.declaredSize) || 0,
      });
      return { bytes, filePath: file.file_path };
    } catch (error) {
      lastError = error;
      const retryable =
        error?.isEmpty === true ||
        error?.isPartial === true ||
        /خالی|ناقص|not ready|empty/i.test(String(error?.message || ''));
      if (!retryable || attempt === attempts) break;

      api.logger?.warn?.(`[download] تلاش ${attempt} ناموفق بود (${error.message})؛ دوباره تلاش می‌کنم…`);
      await sleep(1500 * attempt);
    }
  }

  throw lastError;
}

/**
 * اولین بار: فایل را از سرور می‌گیرد و روی دیسک می‌نویسد.
 * وضعیت را به saved تغییر می‌دهد.
 */
export async function persistItem({ api, store, item }) {
  guardSize(item);
  fs.mkdirSync(config.downloadDir, { recursive: true });

  const name = uniqueName(config.downloadDir, mediaFilename(item));
  const absolute = path.join(config.downloadDir, name);
  const { bytes } = await downloadFromServer({ api, item, absolute });

  store.updateItem(item, {
    status: 'saved',
    name,
    relPath: path.relative(config.downloadDir, absolute),
    actualSize: bytes,
    savedAt: Date.now(),
    missingNotifiedAt: null,
    lastRestoreAt: Date.now(),
  });

  return { bytes, absolute, name };
}

/**
 * چند آیتم را پشت‌سرهم ذخیره می‌کند و روی خطای هرکدام متوقف نمی‌شود.
 * onlyPending = فقط آیتم‌های pending را ذخیره کن.
 */
export async function persistMany({ api, store, items, onlyPending = false }) {
  let ok = 0;
  let failed = 0;
  let bytes = 0;
  for (const item of items) {
    if (onlyPending && item.status !== 'pending') continue;
    try {
      const result = await persistItem({ api, store, item });
      ok += 1;
      bytes += result.bytes || 0;
    } catch {
      failed += 1;
    }
  }
  return { ok, failed, bytes };
}

/**
 * بازیابی: همان مسیر قبلی را دوباره از سرور پر می‌کند.
 */
export async function restoreItem({ api, store, item }) {
  if (Date.now() - (Number(item.lastRestoreAt) || 0) < config.restoreCooldownMs) {
    return { skipped: true, absolute: absoluteFor(item) };
  }

  if (!item.relPath) return persistItem({ api, store, item });

  guardSize(item);

  const absolute = absoluteFor(item);
  const { bytes } = await downloadFromServer({ api, item, absolute });

  store.updateItem(item, {
    status: 'saved',
    actualSize: bytes,
    restores: (Number(item.restores) || 0) + 1,
    lastRestoreAt: Date.now(),
    missingNotifiedAt: null,
    dismissedAt: null,
  });

  return { bytes, absolute };
}

/**
 * چند فایل گم‌شده را پشت‌سرهم بازیابی می‌کند.
 * بازهٔ ممنوعیت را صفر می‌کند تا هر بار واقعاً تلاش شود.
 */
export async function restoreMany({ api, store, items }) {
  let ok = 0;
  let failed = 0;
  let bytes = 0;
  for (const item of items) {
    item.lastRestoreAt = 0;
    try {
      const result = await restoreItem({ api, store, item });
      ok += 1;
      bytes += result.bytes || 0;
    } catch {
      failed += 1;
    }
  }
  return { ok, failed, bytes };
}

/** فایل را از دیسک پاک می‌کند (رکورد باقی می‌ماند) */
export function deleteLocal(item) {
  const absolute = absoluteFor(item);
  fs.rmSync(absolute, { force: true });
  return absolute;
}

// ----------------------------------------------------------- فهرست پوشه

export function listDirectory(relative = '') {
  const base = path.resolve(config.downloadDir);
  const target = path.resolve(base, String(relative || '').replace(/^[/\\]+/, ''));

  if (target !== base && !target.startsWith(`${base}${path.sep}`)) {
    throw new Error('این مسیر بیرون از کتابخانه است.');
  }
  if (!fs.existsSync(target)) throw new Error(`این مسیر وجود ندارد: ${prettyPath(target)}`);

  const entries = fs.readdirSync(target, { withFileTypes: true });
  const directories = [];
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      directories.push({ name: entry.name });
    } else {
      const stats = fs.statSync(full);
      files.push({ name: entry.name, size: stats.size, mtime: stats.mtimeMs });
    }
  }

  directories.sort((a, b) => a.name.localeCompare(b.name));
  files.sort((a, b) => b.mtime - a.mtime);
  return { target, directories, files };
}
