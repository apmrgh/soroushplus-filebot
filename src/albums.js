/**
 * وقتی چند فایل با هم (آلبوم) می‌رسند، سرور آن‌ها را در پیام‌های جدا می‌فرستد.
 * این بافر کمی صبر می‌کند تا همه برسند، بعد یک پیام جمع‌شده می‌سازد.
 */
export class AlbumBuffer {
  constructor({ debounceMs, onFlush }) {
    this.debounceMs = debounceMs;
    this.onFlush = onFlush;
    this.groups = new Map();
  }

  add(groupId, chatId, item) {
    let entry = this.groups.get(groupId);
    if (!entry) {
      entry = { groupId, chatId, items: [], timer: null };
      this.groups.set(groupId, entry);
    }
    entry.items.push(item);

    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      this.flush(groupId);
    }, this.debounceMs);
    entry.timer.unref?.();
  }

  flush(groupId) {
    const entry = this.groups.get(groupId);
    if (!entry) return;
    this.groups.delete(groupId);
    if (entry.timer) clearTimeout(entry.timer);
    Promise.resolve(this.onFlush(entry)).catch(() => {});
  }

  async flushAll() {
    const ids = [...this.groups.keys()];
    for (const id of ids) this.flush(id);
  }
}
