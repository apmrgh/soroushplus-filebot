import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

/**
 * تقسیم یک فایل بزرگ به قطعات کوچک‌تر (بدون خواندن کل فایل در حافظه).
 *
 * چرا؟ چون Bot API سروش‌پلاس برای بات‌ها سقف ۵۰ مگابایتی دارد و به نوع اکانت
 * (عادی/پرو) هم ربطی ندارد. تنها راه فرستادن فایل بزرگ‌تر، تقسیم به قطعات است.
 *
 * @returns {{ dir: string, parts: string[], count: number, total: number, partBytes: number }}
 */
export async function splitFileIntoParts(filePath, partBytes) {
  const stats = await fs.promises.stat(filePath);
  const total = stats.size;
  const count = Math.max(1, Math.ceil(total / partBytes));
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'splus-split-'));
  const base = path.basename(filePath);
  const pad = String(count).length;
  const parts = [];

  try {
    for (let index = 0; index < count; index += 1) {
      const start = index * partBytes;
      const end = Math.min(total, start + partBytes) - 1;
      const label = String(index + 1).padStart(pad, '0');
      const partPath = path.join(dir, `${base}.part${label}of${String(count).padStart(pad, '0')}`);
      // قطعه‌ها باید به ترتیب و پشت سر هم نوشته شوند تا ترتیبشان به‌هم نخورد.
      await pipeline(fs.createReadStream(filePath, { start, end }), fs.createWriteStream(partPath));
      parts.push(partPath);
    }
  } catch (error) {
    await removeParts(dir);
    throw error;
  }

  return { dir, parts, count, total, partBytes };
}

/** پوشه‌ی موقت قطعات را پاک می‌کند */
export async function removeParts(dir) {
  if (!dir) return;
  await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/** دستور چسباندن قطعات، مخصوص هر سیستم‌عامل (برای فرستادن در چت) */
export function joinHint(parts, targetName, { maxExplicit = 5 } = {}) {
  const names = parts.map((p) => path.basename(p));
  const quote = (value) => (value.includes(' ') ? `"${value}"` : value);
  const explicit = names.length <= maxExplicit;
  // برای تعداد زیادِ قطعات، دستور را با الگو کوتاه می‌کنیم تا پیام خوانا بماند.
  const wildcard = `${targetName}.part*of${parts.length}`;
  const winParts = explicit ? names.map(quote).join(' + ') : wildcard;
  const unixParts = explicit ? names.map(quote).join(' ') : wildcard;

  return {
    windows: `copy /b ${winParts} "${targetName}"`,
    unix: `cat ${unixParts} > "${targetName}"`,
  };
}
