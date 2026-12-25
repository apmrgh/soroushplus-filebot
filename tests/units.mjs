/**
 * تست‌های واحدِ توابع خالص و رفتارهای حساس (بدون تماس با سرور واقعی).
 * اجرا:  node tests/units.mjs
 *
 * این فایل «قفلِ رفتار» است: اگر ریفکتوری رفتار قابل‌مشاهده را عوض کند،
 * این‌جا شکست می‌خورد.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---- محیط آزمایشی (باید قبل از بارگذاری config ست شود) ----
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'splus-units-'));
process.env.SPLUS_DOWNLOAD_DIR = path.join(TMP, 'library');
process.env.SPLUS_DATA_DIR = path.join(TMP, 'data');
process.env.SPLUS_BOT_TOKEN = 'test:token';
process.env.SPLUS_OWNER_USERNAMES = 'owner';

const {
  fa,
  humanSize,
  escapeHtml,
  sanitizeName,
  extFromPath,
  mimeToExt,
  looksLikePath,
  normalizeUserPath,
  prettyPath,
  formatDate,
  truncate,
  stripQuotes,
  iso,
  rtl,
  explainFsError,
} = await import('../src/util.js');
const { ApiError } = await import('../src/api.js');
const { config } = await import('../src/config.js');
const { Store } = await import('../src/store.js');
const { listDirectory, blockedFolders } = await import('../src/library.js');
const { helpText, fileLine, itemLine, pendingMessage, pendingListMessage } = await import('../src/text.js');
const { keyboardForItem } = await import('../src/keyboards.js');
const { parseSendArgs, parseCommand, isKnownCommand } = await import('../src/commands.js');
const { Watcher } = await import('../src/watcher.js');

fs.mkdirSync(config.downloadDir, { recursive: true });
fs.mkdirSync(config.dataDir, { recursive: true });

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

const eq = (name, actual, expected) =>
  check(name, Object.is(actual, expected), `گرفت=${JSON.stringify(actual)} انتظار=${JSON.stringify(expected)}`);

// ------------------------------------------------------------------ ۱) util
console.log('\n🧪 ۱) توابع کمکی (util)');

eq('fa ارقام را فارسی می‌کند', fa('0123456789'), '۰۱۲۳۴۵۶۷۸۹');
eq('humanSize صفر', humanSize(0), '۰ بایت');
eq('humanSize بایت', humanSize(1023), '۱۰۲۳ بایت');
eq('humanSize کیلوبایت', humanSize(1024), '۱ کیلوبایت');
eq('humanSize اعشاری', humanSize(1536), '۱.۵ کیلوبایت');
eq('humanSize مگابایت', humanSize(5614669), '۵.۴ مگابایت');
eq('humanSize نامعتبر', humanSize(NaN), 'نامشخص');
eq('humanSize منفی', humanSize(-5), 'نامشخص');

eq('escapeHtml', escapeHtml('<a>&"'), '&lt;a&gt;&amp;"');
eq('sanitizeName اسلش', sanitizeName('a/b\\c'), 'a_b_c');
eq('sanitizeName نقطه‌ی ابتدایی', sanitizeName('  .hidden'), 'hidden');
eq('sanitizeName خالی → fallback', sanitizeName(''), 'file');
eq('sanitizeName فقط نقطه → fallback', sanitizeName('..'), 'file');
eq('extFromPath کوچک‌سازی', extFromPath('a.PDF'), '.pdf');
eq('extFromPath آخرین پسوند', extFromPath('a.tar.gz'), '.gz');
eq('extFromPath بدون پسوند', extFromPath('noext'), '');
eq('mimeToExt', mimeToExt('application/pdf'), '.pdf');
eq('mimeToExt با charset', mimeToExt('image/jpeg; charset=x'), '.jpg');
eq('mimeToExt خالی', mimeToExt(''), '');

check('looksLikePath ~/', looksLikePath('~/x') === true);
check('looksLikePath /Users', looksLikePath('/Users/a/b') === true);
check('looksLikePath file://', looksLikePath('file:///x') === true);
check('looksLikePath متن ساده', looksLikePath('سلام') === false);
check('looksLikePath چندخطی', looksLikePath('a\nb') === false);
check('looksLikePath /etc بیرون از لیست', looksLikePath('/etc/passwd') === false);
eq('normalizeUserPath ~', normalizeUserPath('~/a'), path.join(os.homedir(), 'a'));
eq('prettyPath خانه را کوتاه می‌کند', prettyPath(path.join(os.homedir(), 'x')), '~/x');
eq('formatDate صفر', formatDate(0), '—');
eq('formatDate نامعتبر', formatDate(NaN), '—');
eq('truncate کوتاه', truncate('abc', 4), 'abc');
eq('truncate بلند', truncate('abcdef', 4), 'abc…');
eq('stripQuotes دوتایی', stripQuotes('"a"'), 'a');
eq('stripQuotes تک‌تایی', stripQuotes("'a'"), 'a');

eq('rtl با RLM شروع می‌شود', rtl('x'), '\u200Fx');
eq('iso جداکننده می‌گذارد', iso('x'), '\u2068x\u2069');

// -------------------------------------------------------------- ۲) ApiError
console.log('\n🧪 ۲) خطای API و ترجمهٔ خطای فایل‌سیستم');

check('isTooBig برای حجم', new ApiError('sendDocument', { description: 'File is too big' }).isTooBig === true);
check('isTooBig برای خطای معمولی', new ApiError('sendDocument', { description: 'chat not found' }).isTooBig === false);
check('explainFsError برای EPERM', explainFsError({ code: 'EPERM' }).includes('دسترسی کامل به دیسک'));
check('explainFsError برای ENOENT', explainFsError({ code: 'ENOENT' }).includes('پیدا نشد'));
check('explainFsError عمومی پیام را نگه می‌دارد', explainFsError({ message: 'boom' }).includes('boom'));
check(
  'explainFsError پیام HTML‌دار را دست‌نخورده می‌گذارد',
  explainFsError({ message: 'نشد\n<code>~/x</code>' }).includes('<code>~/x</code>'),
);
check(
  'explainFsError پیام HTML‌دار را دوباره escape نمی‌کند',
  !explainFsError({ message: 'نشد\n<code>~/x</code>' }).includes('&lt;code&gt;'),
);
check('blockedFolders آرایه برمی‌گرداند', Array.isArray(blockedFolders()));

// -------------------------------------------------------------- ۳) پارس‌ها
console.log('\n🧪 ۳) پارسِ دستور و آرگومان‌ها');

check('parseCommand ساده', parseCommand('/ls')?.name === 'ls' && parseCommand('/ls')?.args === '');
check('parseCommand با آرگومان', parseCommand('/send a b')?.args === 'a b');
check('parseCommand با @بات', parseCommand('/cmd@bot x')?.botUsername === 'bot');
check('parseCommand نامعتبر', parseCommand('hello') === null);
check('isKnownCommand مثبت', isKnownCommand('ls') === true);
check('isKnownCommand منفی', isKnownCommand('nope') === false);
check('parseSendArgs --file انتها', parseSendArgs('~/a.jpg --file').forceFile === true);
check('parseSendArgs --file ابتدا', parseSendArgs('--file ~/a').filePath === '~/a');
check('parseSendArgs کپشن', parseSendArgs('~/a.zip | سلام دنیا').caption === 'سلام دنیا');

// -------------------------------------------------------------- ۴) متن‌ها
console.log('\n🧪 ۴) متن‌ها و راست‌به‌چپ');

const help = helpText();
check('راهنما: ۱۶ خط', help.split('\n').length === 16, `خطوط=${help.split('\n').length}`);
check('راهنما: نام بات', help.includes(config.botName));
check('راهنما: خوش‌آمد', help.includes('خوش آمدی!'));
check('راهنما: «ذخیره نمی‌شود»', help.includes('چیزی روی دیسک نوشته نمی‌شود.'));
check('راهنما: «ارسالی»', help.includes('همه‌ی فایل‌های ارسالی این‌جا ذخیره می‌شوند:'));
check('راهنما: مسیر پوشه', help.includes(prettyPath(config.downloadDir)));
check('راهنما: بازیابی', help.includes('فایل را به پوشه برمی‌گرداند.'));
check('راهنما: بفرست به چت', help.includes('هم به پوشه برمی‌گرداند، هم در چت می‌فرستد.'));
check('راهنما: دستورها', help.includes('🔹 <code>/start</code> — همین راهنما'));
check('راهنما: /ls', help.includes('🔹 <code>/ls</code> — لیست فایل‌های پوشه'));
check('راهنما: /stats', help.includes('🔹 <code>/stats</code> — وضعیت بات و آمار فایل‌ها'));

const line = fileLine({ name: 'voice_1.ogg', size: 328000, mtime: Date.now() });
check('fileLine با RLM شروع می‌شود', line.startsWith('\u200F'), JSON.stringify(line.slice(0, 3)));
check('fileLine نام را جدا می‌کند', line.includes('\u2068voice_1.ogg\u2069'));
check('pendingMessage نام را دارد', pendingMessage({ kind: 'document', name: 'x.pdf', declaredSize: 10 }).includes('x.pdf'));
check('itemLine نشان وضعیت را دارد', itemLine({ status: 'saved', name: 'x.pdf', actualSize: 10 }, true).includes('✅'));

const plm = pendingListMessage([{ sid: 's1', status: 'pending', kind: 'document', name: 'a.pdf', declaredSize: 100 }]);
check('pendingListMessage سرتیتر', plm.startsWith('⏳ <b>۱ فایل منتظر تصمیم تو</b>'), JSON.stringify(plm.split('\n')[0]));
check('pendingListMessage از قالب itemLine استفاده می‌کند', plm.includes('<code>') && plm.includes('a.pdf'));

// -------------------------------------------------------------- ۵) کیبوردها
console.log('\n🧪 ۵) کیبوردها');

const flat = (kb) => kb.inline_keyboard.flat().map((b) => b.text).join('|');
check(
  'pending → ذخیره/نه',
  flat(keyboardForItem({ status: 'pending', sid: 's', name: 'a' }, false)) === '💾 ذخیره کن|❌ نه',
);
check('saved روی دیسک → حذف', flat(keyboardForItem({ status: 'saved', sid: 's', name: 'a' }, true)).includes('حذف'));
const missingKb = flat(keyboardForItem({ status: 'saved', sid: 's', name: 'a' }, false));
check('saved پاک‌شده → بازیابی/بفرست/نمی‌خوامش', missingKb === '♻️ بازیابی کن|⬆️ بفرست به چت|🚫 نمی‌خوامش');
check('dismissed → بدون دکمه', keyboardForItem({ status: 'dismissed', sid: 's', name: 'a' }, false).inline_keyboard.length === 0);

// -------------------------------------------------------------- ۶) Store
console.log('\n🧪 ۶) انباره (Store)');

const badFile = path.join(TMP, 'data', 'bad.json');
fs.writeFileSync(badFile, '{not json');
const recovered = new Store(badFile, { warn: () => {} });
check('فایل خراب → انبارهٔ خالی', recovered.allItems().length === 0);
check(
  'فایل خراب بکاپ گرفته شد',
  fs.readdirSync(path.dirname(badFile)).some((f) => f.startsWith('bad.json.corrupt-')),
);

const store2 = new Store(path.join(TMP, 'data', 'idx2.json'), { warn: () => {} });
const item = store2.createItem({
  uniqueId: 'u1',
  fileId: 'f1',
  kind: 'document',
  name: 'x.pdf',
  declaredSize: 10,
  chatId: 1,
  messageId: 2,
});
eq('createItem → pending', item.status, 'pending');
check('bySid', store2.bySid(item.sid) === item);
check('byUniqueId', store2.byUniqueId('u1') === item);
check('findItem با نام', store2.findItem('x.pdf') === item);
check('findItem با sid', store2.findItem(item.sid) === item);
store2.updateItem(item, { status: 'saved' });
eq('updateItem', item.status, 'saved');
eq('stats.saved', store2.stats().saved, 1);

// -------------------------------------------------------------- ۷) فهرست پوشه
console.log('\n🧪 ۷) فهرست پوشه و گاردِ مسیر');

fs.writeFileSync(path.join(config.downloadDir, 'f.txt'), 'hi');
const listing = listDirectory('');
check('listDirectory فایل را می‌بیند', listing.files.some((f) => f.name === 'f.txt'));
check('listDirectory فایل مخفی را رد می‌کند', !listing.files.some((f) => f.name.startsWith('.')));
let escaped = false;
try {
  listDirectory('../');
} catch {
  escaped = true;
}
check('listDirectory از پوشه بیرون نمی‌رود', escaped);

// -------------------------------------------------------------- ۸) پایشگر
console.log('\n🧪 ۸) پایشگر: تلاش مجدد پس از ارسالِ ناموفق');

let failSend = true;
let sends = 0;
const wApi = {
  logger: { warn: () => {}, info: () => {} },
  async sendMessage() {
    if (failSend) throw new Error('network');
    sends += 1;
    return { message_id: 1 };
  },
};
const wStore = new Store(path.join(TMP, 'data', 'watch.json'), { warn: () => {} });
const gone = wStore.createItem({
  uniqueId: 'w1',
  fileId: 'f1',
  kind: 'document',
  name: 'gone.pdf',
  declaredSize: 5,
  chatId: 77,
  messageId: 1,
});
wStore.updateItem(gone, { status: 'saved', relPath: 'gone.pdf', savedAt: Date.now() });
const wWatcher = new Watcher({ api: wApi, store: wStore, logger: { warn: () => {}, info: () => {} } });

await wWatcher.scan();
check('ارسال ناموفق → علامت زده نشد (دور بعد دوباره تلاش می‌شود)', !gone.missingNotifiedAt);
failSend = false;
await wWatcher.scan();
check('ارسال موفق → علامت زده شد', Boolean(gone.missingNotifiedAt));
await wWatcher.scan();
check('بعد از موفقیت فقط یک‌بار خبر می‌دهد', sends === 1, `sends=${sends}`);

// ------------------------------------------------------------------ پایان
console.log(`\n${'─'.repeat(50)}`);
console.log(`✅ موفق: ${passed}    ❌ ناموفق: ${failed}`);
console.log(`پوشه‌ی موقت: ${TMP}`);

if (!failed) fs.rmSync(TMP, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
