import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { replaceFile, sleep } from './util.js';

export class ApiError extends Error {
  constructor(method, payload) {
    const description = payload?.description || 'خطای نامشخص از سمت سرور';
    super(`${description}`);
    this.name = 'ApiError';
    this.method = method;
    this.errorCode = payload?.error_code;
    this.retryAfter = payload?.parameters?.retry_after;
    this.payload = payload;
  }

  /** آیا خطا به «حجم زیاد» مربوط است؟ */
  get isTooBig() {
    return /too big|too large|file is too big|حجم|413/i.test(String(this.message));
  }
}

export class Api {
  constructor({ token, baseUrl, logger = console }) {
    this.token = token;
    this.baseUrl = baseUrl;
    this.logger = logger;
  }

  methodUrl(name) {
    return `${this.baseUrl}/bot${this.token}/${name}`;
  }

  /** آدرس دانلود فایل بعد از getFile */
  fileUrl(filePath) {
    const encoded = String(filePath)
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return `${this.baseUrl}/file/bot${this.token}/${encoded}`;
  }

  /** فراخوانی معمولی متد (JSON) همراه با تلاش مجدد روی خطاهای گذرا */
  async call(name, params = {}, { retries = 3, timeoutMs = 65_000 } = {}) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await fetch(this.methodUrl(name), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(timeoutMs),
        });

        const payload = await response.json().catch(() => null);

        if (!payload) throw new ApiError(name, { description: `پاسخ نامعتبر (HTTP ${response.status})` });
        if (payload.ok) return payload.result;

        if (payload.parameters?.retry_after && attempt < retries) {
          await sleep((Number(payload.parameters.retry_after) + 1) * 1000);
          continue;
        }
        if (response.status >= 500 && attempt < retries) {
          await sleep(1000 * (attempt + 1));
          continue;
        }
        throw new ApiError(name, payload);
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (attempt < retries) {
          this.logger.warn?.(`[api] ${name} تلاش ${attempt + 1} شکست خورد: ${error.message}`);
          await sleep(1000 * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
  }

  /** آپلود فایل با multipart/form-data */
  async callUpload(name, fields = {}, file = null, { timeoutMs = 300_000 } = {}) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
    if (file) form.append(file.field, file.blob, file.name);

    const response = await fetch(this.methodUrl(name), {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const payload = await response.json().catch(() => null);
    if (!payload) throw new ApiError(name, { description: `پاسخ نامعتبر (HTTP ${response.status})` });
    if (!payload.ok) throw new ApiError(name, payload);
    return payload.result;
  }

  getMe() {
    return this.call('getMe');
  }

  getUpdates(params) {
    return this.call('getUpdates', params);
  }

  sendMessage(chatId, text, extra = {}) {
    return this.call('sendMessage', {
      chat_id: chatId,
      text: String(text).slice(0, 4096),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...extra,
    });
  }

  /** ویرایش متن یک پیام. اگر نشد، null برمی‌گرداند (خطا را بالا نمی‌دهد). */
  async editText(chatId, messageId, text, extra = {}) {
    try {
      return await this.call('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: String(text).slice(0, 4096),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...extra,
      });
    } catch (error) {
      this.logger.warn?.(`[api] ویرایش پیام ${messageId} ناموفق بود: ${error.message}`);
      return null;
    }
  }

  answerCallbackQuery(callbackQueryId, text, showAlert = false) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text: text ? String(text).slice(0, 200) : undefined,
      show_alert: showAlert || undefined,
    });
  }

  getFile(fileId) {
    return this.call('getFile', { file_id: fileId });
  }

  /**
   * دانلود محتوای یک فایل از سرور سروش‌پلاس روی دیسک.
   *
   * ⚠️ نکته‌ی مهم: اگر فایل تازه فرستاده شده باشد، سرور ممکن است موقتاً یک
   * پاسخ ۲۰۰ ولی «خالی یا ناقص» بدهد. این‌جا این حالت را تشخیص می‌دهیم و خطا
   * می‌دهیم تا لایه‌ی بالاتر دوباره تلاش کند (نه اینکه فایل ۰ بایتی ذخیره شود).
   */
  async downloadTo(filePath, destination, { expectedSize = 0 } = {}) {
    const response = await fetch(this.fileUrl(filePath), { signal: AbortSignal.timeout(30 * 60_000) });

    if (!response.ok || !response.body) {
      // سعی می‌کنیم دلیل واقعی سرور را از بدنه دربیاوریم
      let reason = '';
      try {
        reason = (await response.text()).slice(0, 300);
      } catch {
        /* بی‌خیال */
      }
      const error = new Error(`دانلود ناموفق بود (HTTP ${response.status})${reason ? `: ${reason}` : ''}`);
      error.httpStatus = response.status;
      throw error;
    }

    const declared = Number(response.headers.get('content-length')) || Number(expectedSize) || 0;
    const temporary = `${destination}.part`;
    await fs.promises.mkdir(path.dirname(destination), { recursive: true });

    try {
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(temporary));

      const written = (await fs.promises.stat(temporary)).size;
      if (written === 0) {
        const error = new Error('سرور فایل را خالی تحویل داد (احتمالاً هنوز کاملاً آماده نشده).');
        error.isEmpty = true;
        throw error;
      }
      if (declared > 0 && written < declared) {
        const error = new Error(`دانلود ناقص ماند (${written} از ${declared} بایت).`);
        error.isPartial = true;
        throw error;
      }

      await replaceFile(temporary, destination);
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => {});
      throw error;
    }

    const stats = await fs.promises.stat(destination);
    return { bytes: stats.size };
  }

  /** ساخت Blob برای آپلود (بدون خواندن کل فایل در حافظه در صورت امکان) */
  async blobFor(filePath) {
    if (typeof fs.openAsBlob === 'function') {
      try {
        return await fs.openAsBlob(filePath);
      } catch {
        /* روی بعضی فایل‌سیستم‌ها کار نمی‌کند؛ سراغ روش دوم می‌رویم */
      }
    }
    const buffer = await fs.promises.readFile(filePath);
    return new Blob([buffer]);
  }
}
