import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { IMAGE_EXTS, VIDEO_EXTS, extOf, humanSize, normalizeUserPath, prettyPath, stripQuotes } from './util.js';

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
  if (stats.size > config.maxUploadBytes) {
    throw new Error(
      `حجم فایل ${humanSize(stats.size)} است و از سقف آپلود سروش‌پلاس (۵۰ مگابایت) بیشتر است.`,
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
    const message = await api.callUpload(method, base, { field, blob, name });
    return { name, size, message };
  };

  if (mode === 'smart' && IMAGE_EXTS.has(ext) && size <= config.maxPhotoBytes) {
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
