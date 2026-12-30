import { config, deviceTitle } from './config.js';
import { joinHint } from './split.js';
import { kindLabel } from './media.js';
import { isMac, sampleFilePath } from './platform.js';
import { escapeHtml, fa, formatDate, humanSize, iso, prettyPath, rtl } from './util.js';

const NUM_EMOJI = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const numLabel = (index) => NUM_EMOJI[index] ?? `${fa(index + 1)}.`;
const esc = escapeHtml;

const STATUS_DOT = {
  pending: '⏳',
  saved: '✅',
  skipped: '❌',
  dismissed: '🚫',
};

export function helpText() {
  return [
    `🤖 <b>${esc(config.botName)}</b> — خوش آمدی! با این بات می‌توانی فایل‌هایت را بین «سروش‌پلاس» و «${esc(deviceTitle())}» جابه‌جا کنی.`,
    '',
    '📥 <b>ذخیره‌ی فایل روی کامپیوتر:</b> هر فایلی که بخواهی روی کامپیوتر داشته باشی را همین‌جا بفرست. تا دکمه‌ی «💾 ذخیره کن» را نزنی، چیزی روی دیسک نوشته نمی‌شود.',
    '',
    `📤 <b>دریافت فایل از کامپیوتر:</b> مسیر فایل را برایم بفرست؛ مثلاً: <code>${iso(sampleFilePath)}</code>`,
    '',
    `📂 <b>فایل‌ها کجا می‌روند؟</b> همه‌ی فایل‌های ارسالی این‌جا ذخیره می‌شوند: <code>${iso(esc(prettyPath(config.downloadDir)))}</code> (برای دیدن لیست: <code>/ls</code>)`,
    '',
    '🔴 <b>اگر فایلی از پوشه پاک شد:</b> سریع خبرت می‌کنم؛ خودسرانه چیزی بازیابی نمی‌شود.',
    '♻️ <b>بازیابی کن</b> — فایل را به پوشه برمی‌گرداند.',
    '⬆️ <b>بفرست به چت</b> — هم به پوشه برمی‌گرداند، هم در چت می‌فرستد.',
    '',
    '🗂 <b>دستورات سریع:</b>',
    '🔹 <code>/start</code> — همین راهنما',
    '🔹 <code>/ls</code> — لیست فایل‌های پوشه',
    '🔹 <code>/stats</code> — وضعیت بات و آمار فایل‌ها',
  ].join('\n');
}

export function pendingMessage(item) {
  const lines = [rtl(`${kindLabel(item.kind)} <b>${iso(esc(item.name))}</b>`), `📦 ${humanSize(item.declaredSize)}`];
  if (item.caption) lines.push(`💬 ${esc(item.caption.slice(0, 200))}`);
  lines.push('', 'ذخیره‌ش کنم؟');
  return lines.join('\n');
}

/** لیستِ «منتظر تصمیم» — مشترک بین دستور /pending و دکمه‌ی آن. */
export function pendingListMessage(items) {
  const lines = [`⏳ <b>${fa(items.length)} فایل منتظر تصمیم تو</b>`, ''];
  for (const item of items.slice(0, 30)) lines.push(itemLine(item, false));
  return lines.join('\n');
}

export function albumMessage(items, { header } = {}) {
  const lines = [header || `📚 <b>${fa(items.length)} فایل</b> دریافت شد`, ''];
  items.forEach((item, index) => {
    lines.push(
      rtl(
        `${numLabel(index)} ${STATUS_DOT[item.status] || ''} <b>${iso(esc(item.name))}</b> — ${humanSize(
          item.actualSize || item.declaredSize,
        )}`,
      ),
    );
  });
  lines.push('', 'با دکمه‌های پایین تصمیم بگیر 👇');
  return lines.join('\n');
}

export function savedMessage(item, { restored = false, fullPath } = {}) {
  const lines = [
    restored ? '♻️ <b>دوباره ذخیره شد</b>' : '✅ <b>ذخیره شد</b>',
    '',
    rtl(`${kindLabel(item.kind)} <b>${iso(esc(item.name))}</b>`),
    rtl(`📂 <code>${iso(esc(prettyPath(fullPath)))}</code>`),
    `📦 ${humanSize(item.actualSize || item.declaredSize)}`,
  ];
  return lines.join('\n');
}

export function skippedMessage(item) {
  return `❌ <b>${iso(esc(item.name))}</b> ذخیره نشد.\n\nاگه پشیمون شدی، <code>/pending</code> رو بزن.`;
}

export function dismissedMessage(item) {
  return `🚫 باشه، <b>${iso(esc(item.name))}</b> دیگه پیشنهاد بازیابی نمی‌شه.\n\n<i>رکوردش پاک نشده؛ با <code>/restore ${item.sid}</code> هر وقت خواستی برمی‌گرده.</i>`;
}

export function singleMissingMessage(item) {
  return [
    '❌ <b>فایل از پوشه پاک شد</b>',
    '',
    rtl(`${kindLabel(item.kind)} <b>${iso(esc(item.name))}</b>`),
    `📦 ${humanSize(item.actualSize || item.declaredSize)}`,
    '',
    'بازیابی‌ش کنم؟ تا وقتی «نمی‌خوامش» رو نزنی، این دکمه‌ها کار می‌کنن.',
  ].join('\n');
}

export function bulkMissingMessage(items) {
  const lines = [`❌ <b>${fa(items.length)} فایل از پوشه پاک شدن</b>`, ''];
  items.forEach((item, index) => {
    lines.push(
      rtl(`${numLabel(index)} <b>${iso(esc(item.name))}</b> — ${humanSize(item.actualSize || item.declaredSize)}`),
    );
  });
  lines.push('', 'هر وقت خواستی، از دکمه‌های پایین استفاده کن 👇');
  return lines.join('\n');
}

export function itemInfoMessage(item, { exists, fullPath } = {}) {
  return [
    rtl(`${kindLabel(item.kind)} <b>${iso(esc(item.name))}</b>`),
    '',
    `🔖 وضعیت: ${statusLabel(item, exists)}`,
    `📦 حجم: ${humanSize(item.actualSize || item.declaredSize)}`,
    fullPath ? rtl(`📂 مسیر: <code>${iso(esc(prettyPath(fullPath)))}</code>`) : null,
    `🗓 رسیده: ${formatDate(item.createdAt)}`,
    item.savedAt ? `💾 ذخیره: ${formatDate(item.savedAt)}` : null,
    `♻️ بازیابی‌ها: ${fa(item.restores || 0)}`,
    `🔑 شناسه: <code>${iso(item.sid)}</code>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function statusLabel(item, existsOnDisk) {
  switch (item.status) {
    case 'pending':
      return '⏳ منتظر تصمیم تو';
    case 'skipped':
      return '❌ ذخیره نشد';
    case 'dismissed':
      return '🚫 نمی‌خوایش';
    case 'saved':
      return existsOnDisk ? '✅ روی دیسک هست' : '🔴 از پوشه پاک شده (قابل بازیابی)';
    default:
      return '❔ نامشخص';
  }
}

export function fileLine(file) {
  return rtl(`• <code>${iso(esc(file.name))}</code> — ${humanSize(file.size)} — ${iso(formatDate(file.mtime))}`);
}

export function itemLine(item, exists) {
  return rtl(
    `${STATUS_DOT[item.status] || '•'} <code>${iso(esc(item.name))}</code> — ${humanSize(
      item.actualSize || item.declaredSize,
    )}${item.status === 'saved' && !exists ? ' 🔴' : ''}`,
  );
}

export function statsMessage({ store, watcher, accessBlocked = false }) {
  const stats = store.stats();
  const missing = watcher.missingCount();
  const lines = [
    '📊 <b>وضعیت بات</b>',
    '',
    rtl(`📂 کتابخانه: <code>${iso(esc(prettyPath(config.downloadDir)))}</code>`),
    `🗂 کل فایل‌های شناخته‌شده: ${fa(stats.total)}`,
    `✅ روی دیسک: ${fa(Math.max(0, stats.saved - missing))}`,
    `🔴 پاک‌شده و قابل بازیابی: ${fa(missing)}`,
    `⏳ منتظر تصمیم: ${fa(stats.pending)}`,
    `🚫 نمی‌خوامشون: ${fa(stats.dismissed)}`,
    `💾 مجموع حجم: ${humanSize(stats.totalBytes)}`,
    `♻️ مجموع بازیابی‌ها: ${fa(stats.restores)}`,
    '',
    `👀 خبر دادن پاک‌شدن: ${store.setting('watch', config.watch) === 'notify' ? 'روشن' : 'خاموش'}`,
    `💾 ذخیره‌ی خودکار: ${store.setting('autoSave', config.autoSave) ? 'روشن' : 'خاموش (می‌پرسم)'}`,
    `📤 حالت آپلود: ${store.setting('uploadMode', config.uploadMode) === 'smart' ? 'هوشمند' : 'همیشه فایل'}`,
  ];

  // پوشه‌های محافظت‌شده فقط روی مک معنا دارند؛ در لینوکس/ویندوز این خط را نشان نده.
  if (isMac) {
    lines.push(
      accessBlocked
        ? '🔐 دسترسی به پوشه‌های محافظت‌شده: ⛔️ نداری (روی مک «دسترسی کامل به دیسک» بده)'
        : '🔐 دسترسی به پوشه‌های محافظت‌شده: ✅ آزاد',
    );
  }

  return lines.join('\n');
}

/**
 * پیام پایانیِ «فایل به چند بخش تقسیم شد» — با راهنمای گام‌به‌گامِ بازسازی.
 * دستورِ سیستم‌عاملِ خودت اول و برجسته می‌آید؛ دستور سیستم‌عامل دیگر یک خط کوتاه ته پیام.
 */
export function splitSentMessage({ name, size, count, partMb, parts }) {
  const safeName = iso(esc(name));
  const hint = joinHint(parts, name);

  return [
    rtl(`🧩 <b>${safeName}</b> بزرگ بود؛ به <b>${fa(count)} بخش</b> تقسیم شد و هر ${fa(count)} بخش برایت ارسال شد.`),
    `📦 حجم اصلی: ${humanSize(size)} · هر بخش ${fa(partMb)} مگابایت (بخش آخر کوچک‌تر)`,
    '',
    '🔧 <b>بازسازی فایل اصلی:</b>',
    `۱. هر ${fa(count)} بخش را در یک پوشه بگذار (مثلاً دسکتاپ).`,
    '۲. بسته به سیستم‌عاملت، یکی از این دو دستور را در همان پوشه اجرا کن:',
    '',
    '🪟 ویندوز (Command Prompt):',
    `<code>${esc(hint.windows)}</code>`,
    '',
    '🐧 مک/لینوکس (Terminal):',
    `<code>${esc(hint.unix)}</code>`,
    '',
    rtl(`۳. فایل اصلی همان‌جا ساخته می‌شود؛ حجمش باید ${humanSize(size)} باشد.`),
    '',
    '💡 نام بخش‌ها را عوض نکن و به ترتیب بچین، وگرنه فایل خراب می‌شود.',
  ].join('\n');
}
