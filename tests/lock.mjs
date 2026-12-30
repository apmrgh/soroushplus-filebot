/**
 * تست قفلِ «تک‌نسخه» (single instance).
 * اجرا:  node tests/lock.mjs
 *
 * چرا مهم است؟ چون اگر دو نسخه‌ی بات هم‌زمان اجرا شوند، هر دو از یک صف پیام می‌خوانند
 * و کاربر پیام تکراری یا پاسخ گم‌شده می‌بیند. این تست تضمین می‌کند قفل جلوی نسخه‌ی دوم را می‌گیرد.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'splus-lock-test-'));
const lockPath = path.join(TMP, 'bot.lock');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let passed = 0;
let failed = 0;

function check(name, condition, extra = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✅ ${name}`);
  } else {
    failed += 1;
    console.log(`  ❌ ${name}${extra ? ` → ${extra}` : ''}`);
  }
}

const { acquireSingleInstance } = await import('../src/single-instance.js');

console.log('\n🧪 قفل تک‌نسخه');

const first = acquireSingleInstance(lockPath);
check('اجرای اول قفل را می‌گیرد', first.ok === true);
check('فایل قفل ساخته شد', fs.existsSync(lockPath));
check('فایل قفل PID همین پروسه را دارد', fs.readFileSync(lockPath, 'utf8').trim() === String(process.pid));

// یک پروسه‌ی واقعی و زنده‌ی دیگر می‌سازیم تا نقش «نسخه‌ی دوم» را بازی کند.
const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
await sleep(700);

fs.writeFileSync(lockPath, String(other.pid), 'utf8');
const second = acquireSingleInstance(lockPath);
check('اجرای دوم (PID زنده‌ی دیگر) رد می‌شود', second.ok === false, JSON.stringify(second));
check('PID پروسه‌ی دارنده گزارش می‌شود', second.pid === other.pid, String(second.pid));
check('قفلِ نسخه‌ی زنده دست‌نخورده ماند', fs.readFileSync(lockPath, 'utf8').trim() === String(other.pid));

// حالا پروسه‌ی دیگر را می‌کشیم: قفل باید «جامانده» تشخیص داده و بازپس گرفته شود.
other.kill();
await sleep(700);
const third = acquireSingleInstance(lockPath);
check('قفل جامانده (PID مرده) بازپس گرفته می‌شود', third.ok === true, JSON.stringify(third));
check('PID جدید در فایل قفل نوشته شد', fs.readFileSync(lockPath, 'utf8').trim() === String(process.pid));

third.release();
check('release فایل قفل را پاک می‌کند', !fs.existsSync(lockPath));

first.release();
fs.rmSync(TMP, { recursive: true, force: true });

console.log('\n' + '─'.repeat(50));
console.log(`${failed === 0 ? '✅' : '❌'} موفق: ${passed}    ❌ ناموفق: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
