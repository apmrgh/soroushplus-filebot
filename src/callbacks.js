import { config } from './config.js';
import { openPath } from './platform.js';
import {
  albumKeyboard,
  emptyKeyboard,
  keyboardForItem,
  pendingKeyboard,
  pendingListKeyboard,
  savedKeyboard,
} from './keyboards.js';
import {
  absoluteFor,
  deleteLocal,
  explainDownloadError,
  itemExists,
  missingItems,
  pendingItems,
  persistItem,
  persistMany,
  restoreItem,
  restoreMany,
} from './library.js';
import { sendItemFile } from './actions.js';
import { albumMessage, dismissedMessage, itemInfoMessage, pendingListMessage, savedMessage, skippedMessage } from './text.js';
import { escapeHtml, fa, humanSize, iso, prettyPath, rtl } from './util.js';

function splitAction(data) {
  const index = String(data || '').indexOf(':');
  if (index < 0) return { action: String(data || ''), arg: '' };
  return { action: data.slice(0, index), arg: data.slice(index + 1) };
}

export async function handleCallbackQuery(ctx, query) {
  const { api, store } = ctx;
  const { action, arg } = splitAction(query.data);
  const chatId = query.message?.chat?.id ?? query.from?.id;
  const messageId = query.message?.message_id ?? null;

  const answer = (text, alert = false) =>
    api.answerCallbackQuery(query.id, text, alert).catch(() => {});
  const edit = (text, extra = {}) =>
    messageId ? api.editText(chatId, messageId, text, extra) : api.sendMessage(chatId, text, extra);

  /** بعد از هر عمل روی یک عضو آلبوم، پیام آلبوم را دوباره می‌سازیم */
  const refreshAlbum = async (item) => {
    if (!item?.albumSid) return false;
    const album = store.byAlbumSid(item.albumSid);
    if (!album) return false;
    const items = store.albumItems(album);
    const pending = items.filter((i) => i.status === 'pending');
    const header = pending.length ? undefined : '📚 <b>همه‌ی این فایل‌ها تصمیم‌گیری شدن</b>';
    await edit(albumMessage(items, { header }), { reply_markup: albumKeyboard(album, items) });
    return true;
  };

  try {
    switch (action) {
      // ------------------------------------------------------------ عمومی
      case 'open': {
        await openPath(config.downloadDir);
        await answer('پوشه باز شد 📂');
        return;
      }

      case 'pending': {
        const items = pendingItems(store);
        if (!items.length) {
          await edit('✨ هیچ فایلی منتظر تصمیم تو نیست.', { reply_markup: emptyKeyboard });
          await answer('لیست خالی شد');
          return;
        }
        await edit(pendingListMessage(items), { reply_markup: pendingListKeyboard(items) });
        await answer('');
        return;
      }

      // ------------------------------------------------------- تصمیم ذخیره
      case 'save': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        if (item.status === 'saved' && itemExists(item)) {
          await edit(savedMessage(item, { fullPath: absoluteFor(item) }), { reply_markup: savedKeyboard(item) });
          return answer('قبلاً ذخیره شده بود ✅');
        }

        try {
          const { bytes } = await persistItem({ api, store, item });
          if (await refreshAlbum(item)) {
            await answer(`ذخیره شد (${humanSize(bytes)}) ✅`);
          } else {
            await edit(savedMessage(item, { fullPath: absoluteFor(item) }), { reply_markup: savedKeyboard(item) });
            await answer(`ذخیره شد (${humanSize(bytes)}) ✅`);
          }
        } catch (error) {
          await edit(
            rtl(`⚠️ <b>ذخیره نشد</b>\n\n<b>${iso(escapeHtml(item.name))}</b>\n${explainDownloadError(error, item)}`),
            { reply_markup: pendingKeyboard(item) },
          );
          await answer('ذخیره نشد', true);
        }
        return;
      }

      case 'no': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        store.updateItem(item, { status: 'skipped' });
        store.save();
        if (await refreshAlbum(item)) {
          await answer('رد شد');
        } else {
          await edit(skippedMessage(item), { reply_markup: emptyKeyboard });
          await answer('باشه، ذخیره نکردم');
        }
        return;
      }

      case 'saveall': {
        if (arg === 'pending') {
          const items = pendingItems(store);
          const { ok, failed, bytes } = await persistMany({ api, store, items });
          await edit(
            `✅ <b>${fa(ok)} فایل ذخیره شد</b> (${humanSize(bytes)})${failed ? `\n⚠️ ${fa(failed)} مورد ذخیره نشد.` : ''}`,
            { reply_markup: emptyKeyboard },
          );
          return answer(`${fa(ok)} فایل ذخیره شد`);
        }

        const album = store.byAlbumSid(arg);
        if (!album) return answer('این آلبوم دیگر در فهرست نیست.', true);

        const items = store.albumItems(album);
        const { ok, failed } = await persistMany({ api, store, items, onlyPending: true });
        await edit(albumMessage(items, { header: `✅ <b>${fa(ok)} فایل ذخیره شد</b>` }), {
          reply_markup: failed ? albumKeyboard(album, items) : emptyKeyboard,
        });
        return answer(`${fa(ok)} فایل ذخیره شد ✅`);
      }

      case 'noall': {
        const album = store.byAlbumSid(arg);
        if (!album) return answer('این آلبوم دیگر در فهرست نیست.', true);

        const items = store.albumItems(album);
        for (const item of items) {
          if (item.status === 'pending') store.updateItem(item, { status: 'skipped' });
        }
        store.save();
        await edit(albumMessage(items, { header: '❌ <b>هیچ‌کدام ذخیره نشد</b>' }), { reply_markup: emptyKeyboard });
        return answer('باشه، ذخیره نکردم');
      }

      // ----------------------------------------------------------- بازیابی
      case 'restore': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        item.lastRestoreAt = 0;
        try {
          const { bytes } = await restoreItem({ api, store, item });
          await edit(savedMessage(item, { restored: true, fullPath: absoluteFor(item) }), { reply_markup: savedKeyboard(item) });
          await answer(`دوباره ذخیره شد (${humanSize(bytes)}) ♻️`);
        } catch (error) {
          await edit(rtl(`⚠️ <b>بازیابی ناموفق بود</b>\n\n<b>${iso(escapeHtml(item.name))}</b>\n${explainDownloadError(error, item)}`));
          await answer('بازیابی ناموفق بود', true);
        }
        return;
      }

      case 'dismiss': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        store.updateItem(item, { status: 'dismissed', dismissedAt: Date.now(), missingNotifiedAt: Date.now() });
        store.save();
        await edit(dismissedMessage(item), { reply_markup: emptyKeyboard });
        return answer('باشه');
      }

      case 'restoreall': {
        const items = missingItems(store).filter((i) => i.status !== 'dismissed');
        if (!items.length) return answer('چیزی برای بازیابی نیست');

        const { ok, failed, bytes } = await restoreMany({ api, store, items });
        await edit(
          `♻️ <b>${fa(ok)} فایل دوباره ذخیره شد</b> (${humanSize(bytes)})${failed ? `\n⚠️ ${fa(failed)} مورد ناموفق بود.` : ''}`,
          { reply_markup: emptyKeyboard },
        );
        return answer(`${fa(ok)} فایل بازیابی شد ♻️`);
      }

      case 'dismissall': {
        const items = missingItems(store);
        for (const item of items) {
          store.updateItem(item, { status: 'dismissed', dismissedAt: Date.now(), missingNotifiedAt: Date.now() });
        }
        store.save();
        await edit(`🚫 باشه، دیگه درباره‌ی ${fa(items.length)} فایل مزاحم نمی‌شم.`, { reply_markup: emptyKeyboard });
        return answer('باشه');
      }

      // ------------------------------------------------------------- بقیه
      case 'send': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        await sendItemFile({ api, store, chatId, item });
        await edit(savedMessage(item, { restored: true, fullPath: absoluteFor(item) }), { reply_markup: savedKeyboard(item) });
        return answer('هم به پوشه برگشت، هم در چت فرستادم ⬆️');
      }

      case 'rm': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);

        if (itemExists(item)) deleteLocal(item);
        store.updateItem(item, { status: 'dismissed', dismissedAt: Date.now(), missingNotifiedAt: Date.now() });
        store.save();
        await edit(
          rtl(
            `🗑 <b>${iso(escapeHtml(item.name))}</b> از دیسک پاک شد و دیگه پیگیری نمی‌شه.\n\n<i>اگه پشیمون شدی: <code>/restore ${item.sid}</code></i>\n📂 <code>${iso(escapeHtml(prettyPath(absoluteFor(item))))}</code>`,
          ),
          { reply_markup: emptyKeyboard },
        );
        return answer('حذف شد 🗑');
      }

      case 'info': {
        const item = store.bySid(arg);
        if (!item) return answer('این فایل دیگر در فهرست نیست.', true);
        await edit(itemInfoMessage(item, { exists: item.status === 'saved' && itemExists(item), fullPath: item.relPath ? absoluteFor(item) : undefined }), {
          reply_markup: keyboardForItem(item, itemExists(item)),
        });
        return answer('');
      }

      default:
        return answer('دستور ناشناخته');
    }
  } catch (error) {
    ctx.logger?.warn?.(`[callback] ${action}: ${error.message}`);
    await answer(`خطا: ${error.message}`.slice(0, 200), true).catch(() => {});
  }
}
