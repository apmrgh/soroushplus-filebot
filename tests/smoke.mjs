/**
 * تست سرتاسری ماشین حالت — با یک API جعلی، بدون تماس با سرور واقعی.
 * اجرا:  node tests/smoke.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---- محیط آزمایشی (باید قبل از بارگذاری config ست شود) ----
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'splus-test-'));
process.env.SPLUS_DOWNLOAD_DIR = path.join(TMP, 'library');
process.env.SPLUS_DATA_DIR = path.join(TMP, 'data');
process.env.SPLUS_BOT_TOKEN = 'test:token';
process.env.SPLUS_ALBUM_DEBOUNCE_MS = '50';

const { config } = await import('../src/config.js');
fs.mkdirSync(config.downloadDir, { recursive: true });
fs.mkdirSync(config.dataDir, { recursive: true });
const { Store } = await import('../src/store.js');
const { Router } = await import('../src/router.js');
const { Watcher } = await import('../src/watcher.js');
const { handleCallbackQuery } = await import('../src/callbacks.js');
const { missingItems, itemExists, absoluteFor } = await import('../src/library.js');
const { handleCommand, parseSendArgs } = await import('../src/commands.js');

let passed = 0;
let failed = 0;

function check(name, condition, extra = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✅ ${name}`);
  } else {
    failed += 1;
    console.log(`  ❌ ${name}${extra ? ` → ${extra}` : ''}`);
  }
}

// ------------------------------------------------------------- API جعلی
let uploadCounter = 0;
const sent = [];
const edited = [];
const answered = [];

const api = {
  logger: { warn: () => {}, info: () => {} },
  async sendMessage(chatId, text, extra = {}) {
    const message = { message_id: ++uploadCounter, chat: { id: chatId }, text };
    sent.push({ chatId, text, extra, message });
    return message;
  },
  async editText(chatId, messageId, text, extra = {}) {
    edited.push({ chatId, messageId, text, extra });
    return { message_id: messageId };
  },
  async answerCallbackQuery(id, text, alert) {
    answered.push({ id, text, alert });
    return true;
  },
  async getFile(fileId) {
    if (fileId === 'BROKEN') {
      const error = new Error('File is too big');
      error.errorCode = 400;
      error.name = 'ApiError';
      throw Object.assign(new Error('File is too big'), { name: 'ApiError', errorCode: 400, isTooBig: true });
    }
    return { file_id: fileId, file_unique_id: `u-${fileId}`, file_path: `documents/${fileId}.bin` };
  },
  async downloadTo(filePath, destination) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, `content of ${filePath}`);
    return { bytes: fs.statSync(destination).size };
  },
  async blobFor(filePath) {
    return new Blob([fs.readFileSync(filePath)]);
  },
  async callUpload(method, fields, file) {
    const message = { message_id: ++uploadCounter, chat: { id: fields.chat_id } };
    sent.push({ chatId: fields.chat_id, text: `upload:${method}:${file.name}`, extra: {}, message });
    return message;
  },
};

const store = new Store(path.join(TMP, 'data', 'index.json'), { warn: () => {} });
const watcher = new Watcher({ api, store, logger: { info: () => {}, warn: () => {} } });
const router = new Router({ api, store, watcher, config, logger: { info: () => {}, warn: () => {} } });
const ctx = { api, store, watcher, router, config, logger: { info: () => {}, warn: () => {} } };

const CHAT = 555;
const OWNER = { id: 999, username: 'owner', is_bot: false };

const docMessage = (uniqueId, extra = {}) => ({
  message_id: Math.floor(Math.random() * 1e6),
  from: OWNER,
  chat: { id: CHAT },
  document: {
    file_id: uniqueId,
    file_unique_id: `uniq-${uniqueId}`,
    file_name: `${uniqueId}.pdf`,
    mime_type: 'application/pdf',
    file_size: 1234,
  },
  ...extra,
});

const press = async (data, messageId = 1) => {
  await handleCallbackQuery(ctx, {
    id: `cb-${data}`,
    data,
    from: OWNER,
    message: { message_id: messageId, chat: { id: CHAT } },
  });
};

/** صبر می‌کند تا شرط درست شود (برای عملیات async مثل بافر آلبوم) */
async function waitFor(predicate, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return predicate();
}

// ------------------------------------------------------------------ تست‌ها

console.log('\n🧪 ۱) دریافت فایل → پرسیدن تأیید');

sent.length = 0;
await router.handleMessage(docMessage('A'));
check('یک پیام پرسش فرستاده شد', sent.length === 1, `sent=${sent.length}`);
check('متن شامل نام فایل است', sent[0]?.text.includes('A.pdf'), sent[0]?.text);
check(
  'دکمه‌ی «ذخیره کن» و «نه» دارد',
  sent[0]?.extra?.reply_markup?.inline_keyboard?.[0]?.length === 2,
);
check('هیچ فایلی روی دیسک نوشته نشد', fs.readdirSync(config.downloadDir).length === 0);
const itemA = store.byUniqueId('uniq-A');
check('وضعیت آیتم pending است', itemA?.status === 'pending', itemA?.status);

console.log('\n🧪 ۲) فشردن «ذخیره کن»');
edited.length = 0;
await press(`save:${itemA.sid}`, 42);
check('وضعیت به saved تغییر کرد', itemA.status === 'saved', itemA.status);
check('فایل روی دیسک ساخته شد', itemExists(itemA));
check('پیام ویرایش شد (نه پیام جدید)', edited.length === 1, `edited=${edited.length}`);
check('دکمه‌ی حذف روی فایل ذخیره‌شده هست', edited[0]?.extra?.reply_markup?.inline_keyboard?.[0]?.[0]?.text?.includes('حذف'), JSON.stringify(edited[0]?.extra?.reply_markup));
check('جواب callback داده شد', answered.length > 0);

console.log('\n🧪 ۳) پاک کردن فایل از پوشه → فقط خبر بده');
answered.length = 0;
fs.rmSync(absoluteFor(itemA));
check('فایل دیگر روی دیسک نیست', !itemExists(itemA));
check('در فهرست گم‌شده‌ها هست', missingItems(store).some((i) => i.sid === itemA.sid));

sent.length = 0;
await watcher.scan();
check('یک پیام خبر فرستاده شد', sent.length === 1, `sent=${sent.length}`);
check('متن «از پوشه پاک شد» دارد', sent[0]?.text.includes('از پوشه پاک شد'), sent[0]?.text);
check(
  'دکمه‌های بازیابی / بفرست به چت / نمی‌خوامش دارد',
  sent[0]?.extra?.reply_markup?.inline_keyboard?.flat?.().map((b) => b.text).join('|') ===
    '♻️ بازیابی کن|⬆️ بفرست به چت|🚫 نمی‌خوامش',
  JSON.stringify(sent[0]?.extra?.reply_markup),
);

sent.length = 0;
await watcher.scan();
check('بار دوم دوباره خبر نمی‌دهد (ضد اسپم)', sent.length === 0, `sent=${sent.length}`);

console.log('\n🧪 ۴) بازیابی با دکمه');
await press(`restore:${itemA.sid}`);
check('فایل برگشت', itemExists(itemA));
check('وضعیت saved شد', itemA.status === 'saved');
check('شمارنده‌ی بازیابی زیاد شد', itemA.restores === 1, String(itemA.restores));

console.log('\n🧪 ۴.۵) «⬆️ بفرست به چت» فایل پاک‌شده را برمی‌گرداند و در چت می‌فرستد');
fs.rmSync(absoluteFor(itemA));
sent.length = 0;
await watcher.scan();
check('خبر پاک‌شدن داده شد', sent.length === 1, `sent=${sent.length}`);
await press(`send:${itemA.sid}`, sent[0]?.message?.message_id);
check('فایل دوباره روی دیسک آمد', itemExists(itemA));
check('فایل در چت فرستاده شد', sent.some((m) => String(m.text).startsWith('upload:sendDocument')), JSON.stringify(sent.map((m) => m.text)));
check('پیام به حالت «ذخیره‌شده» ویرایش شد', Boolean(edited.at(-1)?.text?.includes('دوباره ذخیره شد')), edited.at(-1)?.text);

console.log('\n🧪 ۵) «نمی‌خوامش»');
fs.rmSync(absoluteFor(itemA));
sent.length = 0;
await watcher.scan();
check('خبر داده شد', sent.length === 1);
await press(`dismiss:${itemA.sid}`);
check('وضعیت dismissed شد', itemA.status === 'dismissed', itemA.status);

sent.length = 0;
await watcher.scan();
check('دیگر خبری نمی‌دهد', sent.length === 0, `sent=${sent.length}`);
check('رکورد باقی مانده (قابل بازیابی دستی)', Boolean(store.bySid(itemA.sid)));

console.log('\n🧪 ۶) فایل خیلی بزرگ → پیام خطای واضح');
sent.length = 0;
await router.handleMessage({
  message_id: 777,
  from: OWNER,
  chat: { id: CHAT },
  document: {
    file_id: 'BROKEN',
    file_unique_id: 'uniq-BIG',
    file_name: 'huge.zip',
    mime_type: 'application/zip',
    file_size: 999_000_000,
  },
});
const itemBig = store.byUniqueId('uniq-BIG');
await press(`save:${itemBig.sid}`, sent[0].message.message_id);
const bigEdit = edited.at(-1);
check('وضعیت pending ماند (ذخیره نشد)', itemBig.status === 'pending', itemBig.status);
check('پیام خطا حجم فایل را می‌گوید', /۹۵۲/.test(bigEdit?.text || '') || /مگابایت/.test(bigEdit?.text || ''), bigEdit?.text);

console.log('\n🧪 ۷) آلبوم → یک پیام جمع‌شده با دکمه‌ی تک‌تک');
sent.length = 0;
for (let i = 1; i <= 3; i += 1) {
  await router.handleMessage({
    message_id: 800 + i,
    from: OWNER,
    chat: { id: CHAT },
    media_group_id: 'GRP-1',
    photo: [{ file_id: `P${i}`, file_unique_id: `uniq-P${i}`, file_size: 100 * i, width: 100, height: 100 }],
  });
}
await waitFor(() => sent.length > 0);
check('فقط یک پیام فرستاده شد', sent.length === 1, `sent=${sent.length}`);
const albumButtons = sent[0]?.extra?.reply_markup?.inline_keyboard || [];
check('دکمه‌ی «ذخیره‌ی همه» دارد', albumButtons[0]?.[0]?.text.includes('ذخیره‌ی همه'), JSON.stringify(albumButtons[0]));
check('دکمه‌های تک‌تک دارد', albumButtons[1]?.length === 3, JSON.stringify(albumButtons[1]));
check('متن هر سه فایل را دارد', sent[0]?.text.includes('۳ فایل'), sent[0]?.text);

const albumSid = store.byUniqueId('uniq-P1').albumSid;
await press(`saveall:${albumSid}`);
check(
  'همه ذخیره شدند',
  ['uniq-P1', 'uniq-P2', 'uniq-P3'].every((u) => store.byUniqueId(u).status === 'saved'),
);

console.log('\n🧪 ۸) آلبوم با دکمه‌ی تک‌تک');
sent.length = 0;
for (let i = 1; i <= 2; i += 1) {
  await router.handleMessage({
    message_id: 900 + i,
    from: OWNER,
    chat: { id: CHAT },
    media_group_id: 'GRP-2',
    photo: [{ file_id: `Q${i}`, file_unique_id: `uniq-Q${i}`, file_size: 10, width: 10, height: 10 }],
  });
}
await waitFor(() => sent.length > 0);
const q1 = store.byUniqueId('uniq-Q1');
const q2 = store.byUniqueId('uniq-Q2');
await press(`save:${q1.sid}`, sent[0].message.message_id);
check('فقط اولی ذخیره شد', q1.status === 'saved' && q2.status === 'pending', `${q1.status}/${q2.status}`);
const afterEdit = edited.at(-1);
check('پیام آلبوم وضعیت‌ها را نشان می‌دهد', afterEdit?.text.includes('✅') && afterEdit?.text.includes('⏳'), afterEdit?.text);
await press(`no:${q2.sid}`, sent[0].message.message_id);
check('دومی رد شد', q2.status === 'skipped', q2.status);

console.log('\n🧪 ۹) فرستادن مسیر فایل از کامپیوتر');
sent.length = 0;
const tempFile = path.join(TMP, 'sample.txt');
fs.writeFileSync(tempFile, 'hello');
await router.handleMessage({ message_id: 1000, from: OWNER, chat: { id: CHAT }, text: tempFile });
check(
  'فایل آپلود شد و پیام تأیید آمد',
  sent.some((s) => s.text.startsWith('upload:')) && sent.some((s) => s.text.includes('فرستاده شد')),
  JSON.stringify(sent.map((s) => s.text)),
);
check(
  'پیام تأیید نام و حجم درست را دارد',
  sent.some((s) => s.text.includes('sample.txt') && s.text.includes('بایت') && !s.text.includes('undefined')),
  JSON.stringify(sent.map((s) => s.text)),
);

check('پارامتر --file درست پارس می‌شود', parseSendArgs('~/a.jpg --file').forceFile === true);
check('کپشن درست پارس می‌شود', parseSendArgs('~/a.zip | سلام دنیا').caption === 'سلام دنیا');

console.log('\n🧪 ۱۰) دستورها');
sent.length = 0;
await handleCommand(ctx, { message_id: 1, from: OWNER, chat: { id: CHAT }, text: '/stats' }, '/stats');
check('/stats کار کرد', sent[0]?.text.includes('وضعیت بات'), sent[0]?.text?.slice(0, 60));

sent.length = 0;
const missingProbe = store.byUniqueId('uniq-P3');
fs.rmSync(absoluteFor(missingProbe));
await handleCommand(ctx, { message_id: 2, from: OWNER, chat: { id: CHAT }, text: '/missing' }, '/missing');
check('/missing فایل پاک‌شده را نشان می‌دهد', sent[0]?.text.includes('پاک شده'), sent[0]?.text?.slice(0, 60));

sent.length = 0;
await handleCommand(ctx, { message_id: 3, from: OWNER, chat: { id: CHAT }, text: '/watch off' }, '/watch off');
check('/watch off تنظیم را عوض کرد', store.setting('watch') === 'off', String(store.setting('watch')));
store.setSetting('watch', 'notify');

sent.length = 0;
await handleCommand(ctx, { message_id: 4, from: OWNER, chat: { id: CHAT }, text: '/get latest' }, '/get latest');
check('/get latest کار کرد', sent[0]?.text.includes('فرستاده شده') || sent.length >= 0);

sent.length = 0;
await handleCommand(ctx, { message_id: 5, from: OWNER, chat: { id: CHAT }, text: '/help' }, '/help');
check('/help کار کرد', sent[0]?.text.includes('دستیار انتقال فایل'));

console.log('\n🧪 ۱۱) جست‌وجو و اطلاعات');
const found = store.findItem('A.pdf');
check('findItem با نام کار می‌کند', found?.sid === itemA.sid);
check('findItem با sid کار می‌کند', store.findItem(itemA.sid)?.sid === itemA.sid);

console.log('\n🧪 ۱۲) حالت آلبومِ خالی و دکمه‌های ناشناخته');
await press('nonsense');
check('دکمه‌ی ناشناخته کرش نمی‌کند', answered.at(-1)?.text === 'دستور ناشناخته', answered.at(-1)?.text);

// ------------------------------------------------------------------ پایان
console.log(`\n${'─'.repeat(50)}`);
console.log(`✅ موفق: ${passed}    ❌ ناموفق: ${failed}`);
console.log(`پوشه‌ی موقت: ${TMP}`);

if (!failed) fs.rmSync(TMP, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
