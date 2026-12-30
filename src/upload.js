import fs from 'node:fs';
import path from 'node:path';
import { ApiError } from './api.js';
import { config, maxPhotoBytes, maxUploadBytes, splitPartBytes } from './config.js';
import { joinHint, removeParts, splitFileIntoParts } from './split.js';
import {
  IMAGE_EXTS,
  VIDEO_EXTS,
  escapeHtml,
  extOf,
  fa,
  humanSize,
  normalizeUserPath,
  prettyPath,
  rtl,
  stripQuotes,
} from './util.js';

/** سقف واقعی Bot API سروش‌پلاس برای آپلود فایل (مستقل از نوع اکانت) */
const BOT_API_FILE_LIMIT_MB = 50;
const DOCS_URL = 'https://soroushplus.com/p/documents/bot-platform';

/**
 * خطای «حجم زیاد» سرور را به یک پیام روشن و قابل‌فهم تبدیل می‌کند.
 * نکته‌ی مهم: سقف ۵۰ مگابایتی مربوط به Bot API است و اکانت پرو آن را بالا نمی‌برد
 * (سقف پرو مربوط به خودِ اپلیکیشن سروش‌پلاس است). این مورد با آزمایش واقعی تأیید شد.
 */
function explainUploadError(error, size) {
  if (error instanceof ApiError && error.isTooBig) {
    return new Error(
      `سروش‌پلاس این فایل را قبول نکرد: حجمش (${humanSize(size)}) از سقف آپلود Bot API بیشتر است.\n\n` +
        `📏 سقف Bot API برای بات‌ها: <b>${fa(BOT_API_FILE_LIMIT_MB)} مگابایت</b> برای فایل/ویدیو/صدا و ` +
        `${fa(10)} مگابایت برای عکس — <b>مستقل از نوع اکانت</b>.\n` +
        `سقف اکانت پرو (۵۰۰ مگابایت) برای خودِ اپلیکیشن سروش‌پلاس است، نه API بات.\n` +
        `🔗 ${DOCS_URL}`,
    );
  }
  return error;
}

/**
 * فرستادن یک فایل از دیسک به چت.
 * - smart : عکس → عکس بومی، ویدیو → ویدیو بومی، بقیه → فایل
 * - file  : همه‌چیز به‌صورت فایل
 * اگه ارسال بومی شکست بخورد، خودکار به فایل برمی‌گردد.
 */
export async function sendLocalFile({
  api,
  chatId,
  filePath,
  caption = '',
  forceFile = false,
  replyToMessageId = null,
}) {
  const absolute = path.resolve(normalizeUserPath(stripQuotes(filePath)));

  const stats = await fs.promises.stat(absolute).catch(() => null);
  if (!stats) throw new Error(`همچین فایلی پیدا نشد:\n<code>${prettyPath(absolute)}</code>`);
  if (!stats.isFile()) throw new Error('این مسیر یک فایل نیست.');
  if (stats.size === 0) throw new Error('این فایل خالی است (۰ بایت).');
  // سقف را هاردکد نمی‌کنیم، ولی پیش‌فرض همان سقف واقعی Bot API (۵۰ مگابایت) است تا
  // فایل‌های بزرگ‌تر بی‌دلیل کل مسیر شبکه را طی نکنند. با SPLUS_MAX_UPLOAD_MB قابل تغییر است.
  if (maxUploadBytes > 0 && stats.size > maxUploadBytes) {
    if (config.splitLarge) {
      return sendSplitFile({ api, chatId, absolute, name: path.basename(absolute), size: stats.size, caption, replyToMessageId });
    }
    throw new Error(
      `حجم فایل ${humanSize(stats.size)} است و از سقف آپلود (${fa(config.maxUploadMb)} مگابایت) بیشتر است.\n\n` +
        `📏 سقف Bot API سروش‌پلاس برای بات‌ها ${fa(BOT_API_FILE_LIMIT_MB)} مگابایت است و ` +
        `<b>مستقل از نوع اکانت</b>؛ سقف اکانت پرو (۵۰۰ مگابایت) مربوط به خودِ اپلیکیشن است، نه API بات.\n` +
        `💡 برای فرستادن فایل بزرگ‌تر، <code>SPLUS_SPLIT_LARGE=true</code> را در <code>.env</code> بگذار تا خودکار تقسیم شود.\n` +
        `🔗 ${DOCS_URL}`,
    );
  }

  const ext = extOf(absolute);
  const name = path.basename(absolute);
  const size = stats.size;
  const blob = await api.blobFor(absolute);
  const base = {
    chat_id: chatId,
    caption: caption || undefined,
    reply_to_message_id: replyToMessageId ?? undefined,
  };

  const mode = forceFile ? 'file' : config.uploadMode;

  /** فایل را می‌فرستد و اطلاعات فایل را هم برمی‌گرداند (تا پیام تأیید درست باشد). */
  const send = async (method, field) => {
    try {
      const message = await api.callUpload(method, base, { field, blob, name });
      return { name, size, message };
    } catch (error) {
      throw explainUploadError(error, size);
    }
  };

  if (mode === 'smart' && IMAGE_EXTS.has(ext) && (maxPhotoBytes === 0 || size <= maxPhotoBytes)) {
    try {
      return await send('sendPhoto', 'photo');
    } catch (error) {
      api.logger?.warn?.(`[upload] ارسال به‌صورت عکس نشد، به فایل برمی‌گردم: ${error.message}`);
    }
  }

  if (mode === 'smart' && VIDEO_EXTS.has(ext)) {
    try {
      return await send('sendVideo', 'video');
    } catch (error) {
      api.logger?.warn?.(`[upload] ارسال به‌صورت ویدیو نشد، به فایل برمی‌گردم: ${error.message}`);
    }
  }

  return send('sendDocument', 'document');
}

/**
 * فایل بزرگ‌تر از سقف Bot API را به قطعات تقسیم می‌کند، همه را می‌فرستد و
 * راهنمای چسباندن قطعات را هم در چت می‌گذارد. پوشه‌ی موقت در پایان پاک می‌شود.
 */
async function sendSplitFile({ api, chatId, absolute, name, size, caption, replyToMessageId }) {
  const { dir, parts, count } = await splitFileIntoParts(absolute, splitPartBytes);

  try {
    let lastMessage = null;

    for (let index = 0; index < parts.length; index += 1) {
      const partPath = parts[index];
      const partName = path.basename(partPath);
      const partSize = (await fs.promises.stat(partPath)).size;
      const label = `${fa(index + 1)}/${fa(count)}`;
      const text =
        index === 0 && caption
          ? `${caption}\n📦 قطعه ${label} — ${humanSize(partSize)}`
          : `📦 قطعه ${label} از «${name}» — ${humanSize(partSize)}`;

      const blob = await api.blobFor(partPath);
      // قطعه‌ها عمداً پشت سر هم فرستاده می‌شوند تا ترتیبشان به‌هم نخورد.
      lastMessage = await api.callUpload(
        'sendDocument',
        {
          chat_id: chatId,
          caption: text,
          reply_to_message_id: index === 0 ? replyToMessageId ?? undefined : undefined,
        },
        { field: 'document', blob, name: partName },
      );
    }

    const hint = joinHint(parts, name);
    await api.sendMessage(
      chatId,
      rtl(
        [
          `🧩 فایل بزرگ بود؛ به <b>${fa(count)} قطعه</b> تقسیم شد و همه فرستاده شدند.`,
          `برای برگرداندن فایل اصلی، همه‌ی قطعات را به ترتیب در یک پوشه بگذار و این را اجرا کن:`,
          '',
          '🪟 ویندوز (Command Prompt):',
          `<code>${escapeHtml(hint.windows)}</code>`,
          '',
          '🐧 مک/لینوکس:',
          `<code>${escapeHtml(hint.unix)}</code>`,
          '',
          `📦 حجم فایل اصلی: ${humanSize(size)}`,
        ].join('\n'),
      ),
    );

    return { name, size, parts: count, message: lastMessage };
  } finally {
    await removeParts(dir);
  }
}
