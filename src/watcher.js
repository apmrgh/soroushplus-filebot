import fs from 'node:fs';
import { config } from './config.js';
import { missingKeyboard, missingBulkKeyboard } from './keyboards.js';
import { missingItems } from './library.js';
import { bulkMissingMessage, singleMissingMessage } from './text.js';

/**
 * پوشه را پایش می‌کند تا بفهمد کدام فایل‌های ذخیره‌شده پاک شده‌اند.
 *
 * ⚠️ این کلاس فقط «خبر می‌دهد». هیچ‌وقت خودش فایلی نمی‌سازد.
 * تصمیم بازیابی همیشه با کاربر است و دکمه‌ها تا وقتی «نمی‌خوامش» نزند معتبرند.
 */
export class Watcher {
  constructor({ api, store, logger = console }) {
    this.api = api;
    this.store = store;
    this.logger = logger;
    this.fsWatcher = null;
    this.interval = null;
    this.debounceTimer = null;
    this.busy = false;
    this.pending = false;
    this.stopped = false;
  }

  start() {
    fs.mkdirSync(config.downloadDir, { recursive: true });

    try {
      this.fsWatcher = fs.watch(config.downloadDir, { recursive: true }, () => this.schedule());
      this.fsWatcher.on('error', () => {
        /* بی‌خیال: بررسی دوره‌ای پایین جایش را می‌گیرد */
      });
    } catch {
      // روی بعضی سیستم‌عامل‌ها (مثلاً مک) پایش لحظه‌ای ممکن است اجازه نباشد (EPERM).
      // مشکلی نیست؛ بررسی دوره‌ای زیر همان کار را می‌کند.
      try {
        this.fsWatcher = fs.watch(config.downloadDir, () => this.schedule());
        this.fsWatcher.on('error', () => {});
      } catch {
        this.fsWatcher = null;
      }
      this.logger.info('[watch] پایش لحظه‌ای پوشه ممکن نشد؛ از بررسی دوره‌ای استفاده می‌کنم.');
    }

    // بررسی دوره‌ای؛ چون fs.watch روی همه‌ی فایل‌سیستم‌ها قابل اعتماد نیست.
    this.interval = setInterval(() => this.schedule(), config.missingScanIntervalMs);
    this.schedule();

    this.logger.info(
      `[watch] پایش «${config.downloadDir}» فعال شد (نوتیف: ${
        this.store.setting('watch', config.watch) === 'notify' ? 'روشن' : 'خاموش'
      }).`,
    );
  }

  schedule() {
    if (this.stopped) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.scan(), config.missingDebounceMs);
    this.debounceTimer.unref?.();
  }

  /** تعداد فایل‌هایی که ذخیره شده بودند ولی الان روی دیسک نیستند */
  missingCount() {
    return missingItems(this.store).length;
  }

  async scan() {
    if (this.stopped) return;
    if (this.busy) {
      this.pending = true;
      return;
    }

    this.busy = true;
    try {
      if (this.store.setting('watch', config.watch) !== 'notify') return;

      const fresh = missingItems(this.store).filter((item) => !item.missingNotifiedAt);
      if (!fresh.length) return;

      // فقط بعد از ارسالِ موفق علامت می‌زنیم؛ اگر ارسال نشد، دور بعد دوباره تلاش می‌شود.
      const handled = await this.notify(fresh);
      if (handled.length) {
        const now = Date.now();
        for (const item of handled) this.store.updateItem(item, { missingNotifiedAt: now });
        this.store.save();
      }
    } catch (error) {
      this.logger.warn?.(`[watch] بررسی پوشه ناموفق بود: ${error.message}`);
    } finally {
      this.busy = false;
      if (this.pending) {
        this.pending = false;
        this.schedule();
      }
    }
  }

  /** خبر پاک‌شدن را می‌دهد و آیتم‌هایی را برمی‌گرداند که «رسیدگی‌شده» هستند. */
  async notify(items) {
    const byChat = new Map();
    const handled = [];
    for (const item of items) {
      if (!item.chatId) {
        handled.push(item); // چتی برای اطلاع‌دادن نیست؛ دیگر تلاش نکن.
        continue;
      }
      if (!byChat.has(item.chatId)) byChat.set(item.chatId, []);
      byChat.get(item.chatId).push(item);
    }

    for (const [chatId, group] of byChat) {
      try {
        if (group.length === 1) {
          const item = group[0];
          await this.api.sendMessage(chatId, singleMissingMessage(item), { reply_markup: missingKeyboard(item) });
        } else {
          await this.api.sendMessage(chatId, bulkMissingMessage(group), { reply_markup: missingBulkKeyboard(group) });
        }
        handled.push(...group);
        this.logger.info(`[watch] 🔴 ${group.length} فایل پاک‌شده گزارش شد.`);
      } catch (error) {
        this.logger.warn?.(`[watch] اطلاع‌رسانی ناموفق بود: ${error.message}`);
      }
    }
    return handled;
  }

  stop() {
    this.stopped = true;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.interval) clearInterval(this.interval);
    this.fsWatcher?.close?.();
  }
}
