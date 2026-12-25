import { fa, truncate } from './util.js';

/**
 * داده‌ی دکمه‌ها (حداکثر ۶۴ بایت).
 * دکمه‌های ضروری: ذخیره/نه · بازیابی/بفرست به چت/نمی‌خوامش · حذف.
 */
export const CB = {
  save: (sid) => `save:${sid}`,
  no: (sid) => `no:${sid}`,
  saveAll: (sid) => `saveall:${sid}`,
  noAll: (sid) => `noall:${sid}`,
  restore: (sid) => `restore:${sid}`,
  dismiss: (sid) => `dismiss:${sid}`,
  restoreAll: 'restoreall',
  dismissAll: 'dismissall',
  remove: (sid) => `rm:${sid}`,
  send: (sid) => `send:${sid}`,
};

const btn = (text, callback_data) => ({ text, callback_data });

export const emptyKeyboard = { inline_keyboard: [] };

/** پیام «ذخیره‌ش کنم؟» برای یک فایل */
export function pendingKeyboard(item) {
  return {
    inline_keyboard: [[btn('💾 ذخیره کن', CB.save(item.sid)), btn('❌ نه', CB.no(item.sid))]],
  };
}

/** لیستِ «منتظر تصمیم»: «ذخیره‌ی همه» + دکمه‌های تک‌تک (حداکثر ۵ مورد) */
export function pendingListKeyboard(items) {
  return {
    inline_keyboard: [
      [{ text: `💾 ذخیره‌ی همه (${fa(items.length)})`, callback_data: CB.saveAll('pending') }],
      ...items.slice(0, 5).map((item) => [
        { text: `💾 ${item.name.slice(0, 28)}`, callback_data: CB.save(item.sid) },
        { text: '❌', callback_data: CB.no(item.sid) },
      ]),
    ],
  };
}

/** آلبوم: «ذخیره‌ی همه» + دکمه‌های تک‌تک */
export function albumKeyboard(album, items) {
  const pending = items.filter((item) => item.status === 'pending');
  if (!pending.length) return emptyKeyboard;

  const rows = [[btn('💾 ذخیره‌ی همه', CB.saveAll(album.sid)), btn('❌ نه', CB.noAll(album.sid))]];

  const perRow = 5;
  const position = new Map(items.map((item, index) => [item, index]));
  for (let i = 0; i < pending.length; i += perRow) {
    rows.push(pending.slice(i, i + perRow).map((item) => btn(fa((position.get(item) ?? 0) + 1), CB.save(item.sid))));
  }

  return { inline_keyboard: rows };
}

/** فایل ذخیره‌شده — فقط دکمه‌ی حذف */
export function savedKeyboard(item) {
  return {
    inline_keyboard: [[btn('🗑 حذف', CB.remove(item.sid))]],
  };
}

/**
 * فایل گم‌شده — تا وقتی «نمی‌خوامش» نزده معتبرند.
 * «بازیابی کن» فقط به پوشه برمی‌گرداند؛ «بفرست به چت» هم به پوشه و هم در چت می‌فرستد.
 */
export function missingKeyboard(item) {
  return {
    inline_keyboard: [
      [btn('♻️ بازیابی کن', CB.restore(item.sid)), btn('⬆️ بفرست به چت', CB.send(item.sid))],
      [btn('🚫 نمی‌خوامش', CB.dismiss(item.sid))],
    ],
  };
}

/** گم‌شدن جمعی */
export function missingBulkKeyboard(items) {
  const rows = [[btn('♻️ بازیابی همه', CB.restoreAll), btn('🚫 نمی‌خوامشون', CB.dismissAll)]];

  for (const item of items.slice(0, 5)) {
    rows.push([btn(`♻️ ${truncate(item.name, 28)}`, CB.restore(item.sid))]);
  }
  return { inline_keyboard: rows };
}

/**
 * دکمه‌های مناسبِ وضعیت یک فایل.
 * منتظر/ردشده → ذخیره/نه · ذخیره‌شده → حذف · گم‌شده → بازیابی/نمی‌خوامش · بقیه → بدون دکمه.
 */
export function keyboardForItem(item, existsOnDisk) {
  if (item.status === 'pending' || item.status === 'skipped') return pendingKeyboard(item);
  if (item.status === 'saved') return existsOnDisk ? savedKeyboard(item) : missingKeyboard(item);
  return emptyKeyboard;
}
