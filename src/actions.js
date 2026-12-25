import { absoluteFor, itemExists, restoreItem } from './library.js';
import { sendLocalFile } from './upload.js';

/**
 * ترکیبِ «کتابخانه» و «آپلود» در یک‌جا، تا آن دو ماژول به هم وابسته نشوند.
 */

/**
 * فایلِ یک آیتم را در چت می‌فرستد؛ اگر روی دیسک نبود، اول بازیابی می‌کند.
 */
export async function sendItemFile({ api, store, chatId, item, caption, forceFile, replyToMessageId }) {
  if (!itemExists(item)) {
    item.lastRestoreAt = 0;
    await restoreItem({ api, store, item });
  }
  return sendLocalFile({ api, chatId, filePath: absoluteFor(item), caption, forceFile, replyToMessageId });
}
