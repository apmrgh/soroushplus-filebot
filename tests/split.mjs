/**
 * تست‌های واحدِ «تقسیم فایل بزرگ» (بدون تماس با سرور واقعی).
 * اجرا:  node tests/split.mjs
 *
 * چرا مهم است؟ چون Bot API سروش‌پلاس سقف ۵۰ مگابایتی دارد و تنها راه فرستادن
 * فایل بزرگ‌تر، تقسیم به قطعات است. این تست تضمین می‌کند قطعات دقیقاً بازسازی شوند.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'splus-split-test-'));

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

const { splitFileIntoParts, removeParts, joinHint } = await import('../src/split.js');

const sha = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

console.log('\n🧪 تقسیم فایل به قطعات');

// فایل نمونه: ۱۰ مگابایت + ۷ بایت تا قطعه‌ی آخر کوچک‌تر از بقیه شود
const source = path.join(TMP, 'big.bin');
const chunk = Buffer.alloc(1024 * 1024);
for (let i = 0; i < 10; i += 1) {
  chunk.fill(i + 1);
  fs.appendFileSync(source, chunk);
}
fs.appendFileSync(source, Buffer.alloc(7, 9));
const sourceSize = fs.statSync(source).size;

const partBytes = 3 * 1024 * 1024;
const { dir, parts, count, total } = await splitFileIntoParts(source, partBytes);

check('تعداد قطعات درست است', count === 4, `گرفت=${count} انتظار=4`);
check('حجم کل گزارش‌شده درست است', total === sourceSize, `گرفت=${total} انتظار=${sourceSize}`);
check('همه‌ی قطعات ساخته شدند', parts.length === 4 && parts.every((p) => fs.existsSync(p)));
check(
  'هر قطعه از سقف بزرگ‌تر نیست',
  parts.every((p) => fs.statSync(p).size <= partBytes),
  parts.map((p) => fs.statSync(p).size).join(','),
);
check(
  'قطعه‌ی آخر باقی‌مانده است',
  fs.statSync(parts[3]).size === sourceSize - 3 * partBytes,
  String(fs.statSync(parts[3]).size),
);
check('نام قطعات شماره‌دار است', path.basename(parts[0]).includes('part1of4'), path.basename(parts[0]));

// چسباندن قطعات باید بایت‌به‌بایت همان فایل اصلی را بدهد
const rebuilt = path.join(TMP, 'rebuilt.bin');
fs.writeFileSync(rebuilt, Buffer.concat(parts.map((p) => fs.readFileSync(p))));
check('فایل بازسازی‌شده دقیقاً مثل اصلی است (sha256)', sha(rebuilt) === sha(source));

// راهنمای چسباندن
const hint = joinHint(parts, 'big.bin');
check('راهنمای ویندوز نام قطعات را دارد', hint.windows.startsWith('copy /b ') && hint.windows.includes('part1of4'));
check('راهنمای مک/لینوکس درست است', hint.unix.startsWith('cat ') && hint.unix.includes('> "big.bin"'));

// پاک‌سازی
await removeParts(dir);
check('پوشه‌ی موقت پاک شد', !fs.existsSync(dir));

// فایل کوچک‌تر از یک قطعه
const small = path.join(TMP, 'small.bin');
fs.writeFileSync(small, Buffer.alloc(100, 7));
const one = await splitFileIntoParts(small, partBytes);
check('فایل کوچک فقط یک قطعه می‌شود', one.count === 1 && one.parts.length === 1);
await removeParts(one.dir);

fs.rmSync(TMP, { recursive: true, force: true });

console.log('\n' + '─'.repeat(50));
console.log(`${failed === 0 ? '✅' : '❌'} موفق: ${passed}    ❌ ناموفق: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
