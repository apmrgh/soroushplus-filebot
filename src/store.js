import fs from 'node:fs';
import path from 'node:path';
import { replaceFileSync, shortId } from './util.js';

const EMPTY = () => ({
  version: 2,
  offset: 0,
  owner: null,
  settings: {},
  items: {},
  albums: {},
});

/**
 * انباره‌ی JSON برای آیتم‌ها (ماشین حالت فایل‌ها) و تنظیمات.
 *
 * وضعیت آیتم‌ها:
 *   pending   → فایل رسیده، منتظر تصمیم کاربر (هنوز دانلود نشده)
 *   saved     → روی دیسک ذخیره شده
 *   skipped   → کاربر گفت ذخیره نکن
 *   dismissed → فایل پاک شد و کاربر گفت «نمی‌خوامش»
 *
 * «گم‌شده بودن» از روی دیسک محاسبه می‌شود، نه ذخیره؛ این‌طور همیشه دقیق است.
 */
export class Store {
  constructor(file, logger = console) {
    this.file = file;
    this.logger = logger;
    this.data = EMPTY();
    this._timer = null;
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return;
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = {
        ...EMPTY(),
        ...parsed,
        version: 2,
        settings: parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {},
        items: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
        albums: parsed.albums && typeof parsed.albums === 'object' ? parsed.albums : {},
      };
    } catch (error) {
      this.logger.warn?.(`[store] خواندن ${this.file} ناموفق بود: ${error.message}`);
      const backup = `${this.file}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(this.file, backup);
      } catch {
        /* بی‌خیال */
      }
      this.logger.warn?.(`[store] نسخه‌ی خراب به ${backup} منتقل شد.`);
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), 'utf8');
    replaceFileSync(temporary, this.file);
  }

  saveSoon() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      try {
        this.save();
      } catch (error) {
        this.logger.warn?.(`[store] ذخیره‌سازی ناموفق بود: ${error.message}`);
      }
    }, 400);
    this._timer.unref?.();
  }

  // ---------------------------------------------------------------- تنظیمات

  get offset() {
    return Number(this.data.offset) || 0;
  }

  set offset(value) {
    this.data.offset = Number(value) || 0;
    this.saveSoon();
  }

  get owner() {
    return this.data.owner;
  }

  set owner(value) {
    this.data.owner = value;
    this.save();
  }

  setting(key, fallback) {
    const value = this.data.settings?.[key];
    return value === undefined || value === null ? fallback : value;
  }

  setSetting(key, value) {
    this.data.settings = { ...(this.data.settings || {}), [key]: value };
    this.saveSoon();
  }

  // ------------------------------------------------------------------- آیتم‌ها

  allItems() {
    return Object.values(this.data.items);
  }

  itemsWithStatus(...statuses) {
    const wanted = new Set(statuses);
    return this.allItems().filter((item) => wanted.has(item.status));
  }

  byUniqueId(uniqueId) {
    return this.data.items[uniqueId];
  }

  bySid(sid) {
    if (!sid) return null;
    return this.allItems().find((item) => item.sid === sid) || null;
  }

  createItem(fields) {
    const item = {
      sid: shortId(),
      uniqueId: fields.uniqueId,
      fileId: fields.fileId,
      kind: fields.kind,
      name: fields.name,
      mime: fields.mime || null,
      declaredSize: Number(fields.declaredSize) || null,
      caption: fields.caption || '',
      chatId: fields.chatId,
      messageId: fields.messageId ?? null,
      promptMessageId: null,
      albumSid: fields.albumSid || null,
      status: 'pending',
      relPath: null,
      actualSize: null,
      createdAt: Date.now(),
      savedAt: null,
      missingNotifiedAt: null,
      dismissedAt: null,
      restores: 0,
      lastRestoreAt: 0,
    };
    this.data.items[item.uniqueId] = item;
    this.saveSoon();
    return item;
  }

  updateItem(itemOrSid, patch) {
    const item = typeof itemOrSid === 'string' ? this.bySid(itemOrSid) : itemOrSid;
    if (!item) return null;
    Object.assign(item, patch);
    this.saveSoon();
    return item;
  }

  /** جست‌وجو با sid، نام، یا بخشی از مسیر */
  findItem(query) {
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return null;
    const items = this.allItems();

    return (
      items.find((i) => i.sid === needle) ||
      items.find((i) => i.name?.toLowerCase() === needle) ||
      items.find((i) => i.relPath?.toLowerCase() === needle) ||
      items.find((i) => i.relPath?.toLowerCase().endsWith(`/${needle}`)) ||
      items.find((i) => i.name?.toLowerCase().includes(needle)) ||
      items.find((i) => i.relPath?.toLowerCase().includes(needle)) ||
      null
    );
  }

  // ------------------------------------------------------------------ آلبوم‌ها

  createAlbum(fields) {
    const album = {
      sid: shortId(),
      groupId: fields.groupId,
      chatId: fields.chatId,
      promptMessageId: null,
      itemSids: [],
      createdAt: Date.now(),
    };
    this.data.albums[album.sid] = album;
    this.saveSoon();
    return album;
  }

  byAlbumSid(sid) {
    return this.data.albums?.[sid] || null;
  }

  albumByGroup(groupId) {
    return Object.values(this.data.albums || {}).find((album) => album.groupId === groupId) || null;
  }

  /** آلبوم‌های قدیمی دیگر لازم نیستند */
  pruneAlbums(maxAgeMs = 24 * 60 * 60 * 1000) {
    const cutoff = Date.now() - maxAgeMs;
    let removed = 0;
    for (const [sid, album] of Object.entries(this.data.albums || {})) {
      if ((album.createdAt || 0) < cutoff) {
        delete this.data.albums[sid];
        removed += 1;
      }
    }
    if (removed) this.saveSoon();
    return removed;
  }

  albumItems(album) {
    if (!album) return [];
    return album.itemSids.map((sid) => this.bySid(sid)).filter(Boolean);
  }

  stats() {
    const items = this.allItems();
    const by = (status) => items.filter((i) => i.status === status).length;
    return {
      total: items.length,
      pending: by('pending'),
      saved: by('saved'),
      skipped: by('skipped'),
      dismissed: by('dismissed'),
      totalBytes: items.reduce((sum, i) => sum + (Number(i.actualSize) || 0), 0),
      restores: items.reduce((sum, i) => sum + (Number(i.restores) || 0), 0),
    };
  }
}
