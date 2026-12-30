import { AlbumBuffer } from './albums.js';
import { handleCommand, isKnownCommand, parseCommand, parseSendArgs } from './commands.js';
import { config } from './config.js';
import { albumKeyboard, missingKeyboard, pendingKeyboard, savedKeyboard } from './keyboards.js';
import { absoluteFor, explainDownloadError, itemExists, mediaFilename, persistItem, persistMany } from './library.js';
import { albumGroupId, extractMedia } from './media.js';
import { sampleFilePath } from './platform.js';
import { albumMessage, pendingMessage, savedMessage } from './text.js';
import { sendLocalFile } from './upload.js';
import { escapeHtml, explainFsError, fa, humanSize, iso, looksLikePath, rtl } from './util.js';

/**
 * مسیریاب پیام‌های ورودی.
 *
 * قانون طلایی: هیچ فایلی بدون تأیید صریح کاربر روی دیسک نوشته نمی‌شود،
 * مگر اینکه خودکار‌ذخیره (autoSave) در تنظیمات روشن شده باشد.
 */
export class Router {
  constructor(ctx) {
    this.ctx = ctx;
    this.albums = new AlbumBuffer({
      debounceMs: config.albumDebounceMs,
      onFlush: (entry) => this.flushAlbum(entry),
    });
  }

  async handleMessage(message) {
    const { api } = this.ctx;
    const chatId = message.chat?.id ?? message.from?.id;
    const text = String(message.text || '').trim();

    // ۱) دستورها
    if (text.startsWith('/')) {
      const parsed = parseCommand(text);
      if (parsed && isKnownCommand(parsed.name)) {
        try {
          if (await handleCommand(this.ctx, message, text)) return;
        } catch (error) {
          this.ctx.logger?.warn?.(`[cmd] /${parsed.name}: ${error.message}`);
          await api.sendMessage(chatId, explainFsError(error)).catch(() => {});
          return;
        }
      }
    }

    // ۲) فایل ضمیمه
    const media = extractMedia(message);
    if (media) {
      try {
        await this.handleMedia(message, media);
      } catch (error) {
        this.ctx.logger?.warn?.(`[media] ${error.message}`);
        await api.sendMessage(chatId, explainFsError(error)).catch(() => {});
      }
      return;
    }

    // ۳) مسیری که کاربر در متن فرستاده
    if (text && looksLikePath(text)) {
      await this.handlePathUpload(message, text);
      return;
    }

    // ۴) متن نامفهوم
    if (text) {
      await api
        .sendMessage(
          chatId,
          [
            '🤔 متوجه نشدم.',
            '',
            '📤 برای فرستادن فایل از کامپیوتر، مسیرش رو بفرست:',
            `<code>${sampleFilePath}</code>`,
            '',
            'یا /help رو بزن.',
          ].join('\n'),
        )
        .catch(() => {});
    }
  }

  // ------------------------------------------------------------ فایل دریافتی

  async handleMedia(message, media) {
    const { api, store } = this.ctx;
    const chatId = message.chat?.id ?? message.from?.id;

    const existing = store.byUniqueId(media.uniqueId);

    if (existing) {
      store.updateItem(existing, {
        fileId: media.fileId,
        messageId: message.message_id ?? existing.messageId,
      });

      if (existing.status === 'saved' && itemExists(existing)) {
        await api.sendMessage(chatId, `ℹ️ این فایل قبلاً ذخیره شده:\n\n${savedMessage(existing, { fullPath: absoluteFor(existing) })}`, {
          reply_markup: savedKeyboard(existing),
        });
        return;
      }

      if (existing.status === 'saved') {
        await api.sendMessage(
          chatId,
          `🔴 این فایل رو قبلاً ذخیره کرده بودم ولی الان توی پوشه نیست:\n\n<b>${escapeHtml(existing.name)}</b>`,
          { reply_markup: missingKeyboard(existing) },
        );
        return;
      }

      // pending / skipped / dismissed → یک بار دیگر بپرس
      store.updateItem(existing, { status: 'pending' });
      store.save();
      const sent = await api.sendMessage(chatId, pendingMessage(existing), {
        reply_markup: pendingKeyboard(existing),
      });
      store.updateItem(existing, { promptMessageId: sent?.message_id ?? null });
      store.save();
      return;
    }

    const item = store.createItem({
      uniqueId: media.uniqueId,
      fileId: media.fileId,
      kind: media.kind,
      name: mediaFilename(media),
      mime: media.mime,
      declaredSize: media.size,
      caption: message.caption || '',
      chatId,
      messageId: message.message_id ?? null,
    });

    const autoSave = store.setting('autoSave', config.autoSave);
    const groupId = albumGroupId(message);

    // آلبوم: بافر می‌کنیم تا همه برسند، بعد یک پیام جمع‌شده می‌فرستیم
    if (groupId) {
      let album = store.albumByGroup(groupId);
      if (!album) album = store.createAlbum({ groupId, chatId });
      store.updateItem(item, { albumSid: album.sid });
      album.itemSids.push(item.sid);
      store.save();
      this.albums.add(groupId, chatId, item);
      return;
    }

    if (autoSave) {
      try {
        await persistItem({ api, store, item });
        await api.sendMessage(chatId, savedMessage(item, { fullPath: absoluteFor(item) }), {
          reply_markup: savedKeyboard(item),
        });
      } catch (error) {
        await api.sendMessage(chatId, `⚠️ ذخیره نشد:\n${explainDownloadError(error, item)}`, {
          reply_markup: pendingKeyboard(item),
        });
      }
      return;
    }

    const sent = await api.sendMessage(chatId, pendingMessage(item), { reply_markup: pendingKeyboard(item) });
    store.updateItem(item, { promptMessageId: sent?.message_id ?? null });
    store.save();
  }

  /** وقتی بافرِ آلبوم پر شد، پیام جمع‌شده را می‌فرستد */
  async flushAlbum(entry) {
    const { api, store } = this.ctx;
    try {
      const album = store.albumByGroup(entry.groupId);
      if (!album) return;

      const items = store.albumItems(album);
      if (!items.length) return;

      if (store.setting('autoSave', config.autoSave)) {
        const { ok } = await persistMany({ api, store, items });
        await api.sendMessage(entry.chatId, albumMessage(items, { header: `✅ <b>${ok} فایل ذخیره شد</b>` }), {
          reply_markup: { inline_keyboard: [] },
        });
        return;
      }

      const sent = await api.sendMessage(entry.chatId, albumMessage(items), {
        reply_markup: albumKeyboard(album, items),
      });
      album.promptMessageId = sent?.message_id ?? null;
      store.save();
    } catch (error) {
      this.ctx.logger?.warn?.(`[album] ${error.message}`);
    }
  }

  // ------------------------------------------------- آپلود از کامپیوتر

  async handlePathUpload(message, text) {
    const { api } = this.ctx;
    const chatId = message.chat?.id ?? message.from?.id;
    const { filePath, caption, forceFile } = parseSendArgs(text);

    try {
      const { name, size, parts } = await sendLocalFile({
        api,
        chatId,
        filePath,
        caption,
        forceFile,
        replyToMessageId: message.message_id,
      });
      const split = parts > 1 ? ` — به‌صورت ${fa(parts)} قطعه` : '';
      await api.sendMessage(
        chatId,
        rtl(`📤 فرستاده شد: <b>${iso(escapeHtml(name))}</b> — ${humanSize(size)}${split}`),
      );
    } catch (error) {
      await api.sendMessage(chatId, explainFsError(error));
    }
  }

  async stop() {
    await this.albums.flushAll();
  }
}
