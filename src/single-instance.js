import fs from 'node:fs';

/** آیا این PID روی سیستم زنده است؟ (سیگنال ۰ فقط وجود را می‌سنجد) */
function isAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM یعنی پروسه وجود دارد ولی اجازه‌ی سیگنال دادن نداریم.
    return error.code === 'EPERM';
  }
}

/**
 * قفلِ «تک‌نسخه» روی فایل: تضمین می‌کند فقط یک بات هم‌زمان اجرا شود.
 *
 * چرا لازم است؟ چون اگر دو نسخه با هم اجرا شوند، هر دو از یک صف پیام می‌خوانند و
 * کاربر پیام‌های تکراری یا پاسخ‌های گم‌شده می‌بیند. این قفل حتی وقتی «نگهبان»
 * اشتباهاً دو بار اجرا شود، جلوی بات دوم را می‌گیرد.
 *
 * @returns {{ ok: true, release: () => void } | { ok: false, pid: number | null }}
 */
export function acquireSingleInstance(lockPath) {
  const writeLock = () => {
    // 'wx' اتمیک است: اگر فایل موجود باشد شکست می‌خورد.
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
  };

  try {
    writeLock();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;

    const raw = fs.readFileSync(lockPath, 'utf8').trim();
    const pid = Number.parseInt(raw, 10);

    if (isAlive(pid) && pid !== process.pid) {
      return { ok: false, pid };
    }

    // قفلِ جامانده از یک اجرای مرده؛ پاکش کن و دوباره بگیر.
    fs.rmSync(lockPath, { force: true });
    writeLock();
  }

  const release = () => {
    try {
      const pid = Number.parseInt(fs.readFileSync(lockPath, 'utf8').trim(), 10);
      if (pid === process.pid) fs.rmSync(lockPath, { force: true });
    } catch {
      /* قفل از قبل رفته؛ کاری لازم نیست */
    }
  };

  process.on('exit', release);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      release();
      process.exit(0);
    });
  }

  return { ok: true, release };
}
