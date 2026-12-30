import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { keyboardForItem, missingBulkKeyboard, pendingListKeyboard } from './keyboards.js';
import {
  absoluteFor,
  blockedFolders,
  deleteLocal,
  explainDownloadError,
  itemExists,
  listDirectory,
  missingItems,
  pendingItems,
  restoreItem,
  restoreMany,
} from './library.js';
import { sendItemFile } from './actions.js';
import { openPath, sampleFilePath } from './platform.js';
import {
  fileLine,
  helpText,
  itemInfoMessage,
  itemLine,
  pendingListMessage,
  statsMessage,
} from './text.js';
import { sendLocalFile } from './upload.js';
import {
  escapeHtml,
  explainFsError,
  fa,
  humanSize,
  iso,
  normalizeUserPath,
  prettyPath,
  rtl,
  stripQuotes,
} from './util.js';

export const COMMANDS = new Set([
  'start',
  'help',
  'pending',
  'missing',
  'ls',
  'find',
  'get',
  'info',
  'send',
  'up',
  'upload',
  'restore',
  'resync',
  'rm',
  'watch',
  'open',
  'stats',
  'status',
  'whoami',
  'id',
  'ping',
]);

export function parseCommand(text) {
  const match = /^\/([A-Za-z_][A-Za-z0-9_]{0,31})(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/.exec(
    String(text || '').trim(),
  );
  if (!match) return null;
  return { name: match[1].toLowerCase(), botUsername: match[2] || null, args: (match[3] || '').trim() };
}

export function isKnownCommand(name) {
  return COMMANDS.has(String(name || '').toLowerCase());
}

/** جدا کردن فلگ --file و کپشن از مسیر */
export function parseSendArgs(raw) {
  const [pathPart, ...captionParts] = String(raw || '').split('|');
  let rest = pathPart.trim();
  let forceFile = false;

  if (/\s--file\s*$/.test(rest)) {
    forceFile = true;
    rest = rest.replace(/\s--file\s*$/, '');
  } else if (rest.startsWith('--file ')) {
    forceFile = true;
    rest = rest.slice('--file '.length);
  }

  return { filePath: stripQuotes(rest), caption: captionParts.join('|').trim(), forceFile };
}

function todayStart() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export async function handleCommand(ctx, message, text) {
  const parsed = parseCommand(text);
  if (!parsed || !isKnownCommand(parsed.name)) return false;

  const { api, store, watcher } = ctx;
  const chatId = message.chat?.id ?? message.from?.id;
  const reply = (body, extra = {}) => api.sendMessage(chatId, body, extra);
  const args = parsed.args;
  const notFound = '\n\n⛔️ تو فهرست پیدا نشد. با /find یا /ls بگرد.';

  switch (parsed.name) {
    case 'start':
    case 'help':
      await reply(helpText());
      return true;

    case 'ping':
      await reply('🏓 پونگ! زنده‌ام.');
      return true;

    case 'whoami':
    case 'id':
      await reply(
        [
          '🆔 اطلاعات تو:',
          '',
          `آیدی عددی: <code>${message.from?.id ?? '؟'}</code>`,
          `یوزرنیم: <code>${message.from?.username ? `@${message.from.username}` : 'ندارد'}</code>`,
          `آیدی چت: <code>${chatId}</code>`,
        ].join('\n'),
      );
      return true;

    case 'stats':
    case 'status':
      await reply(statsMessage({ store, watcher, accessBlocked: blockedFolders().length > 0 }));
      return true;

    case 'watch': {
      const value = args.trim().toLowerCase();
      if (!['on', 'off'].includes(value)) {
        const current = store.setting('watch', config.watch);
        await reply(
          `👀 خبر دادن پاک‌شدن: <b>${current === 'notify' ? 'روشن' : 'خاموش'}</b>\n\n/watch on — روشن کن\n/watch off — خاموش کن`,
        );
        return true;
      }
      store.setSetting('watch', value === 'on' ? 'notify' : 'off');
      store.save();
      await reply(
        value === 'on'
          ? '✅ از این به بعد، هر فایلی که از پوشه پاک بشه خبرت می‌کنم (فقط خبر، بازیابی با خودت).'
          : '🔕 باشه، دیگه خبرِ پاک‌شدن نمی‌دم. با /missing هر وقت خواستی خودت ببین.',
      );
      return true;
    }

    case 'pending': {
      const items = pendingItems(store);
      if (!items.length) {
        await reply('✨ هیچ فایلی منتظر تصمیم تو نیست.');
        return true;
      }
      await reply(pendingListMessage(items), { reply_markup: pendingListKeyboard(items) });
      return true;
    }

    case 'missing': {
      const items = missingItems(store);
      if (!items.length) {
        await reply('✅ همه‌ی فایل‌های ذخیره‌شده سر جاشون هستن.');
        return true;
      }
      const lines = [`🔴 <b>${fa(items.length)} فایل از پوشه پاک شده</b>`, '', ...items.slice(0, 30).map((i) => itemLine(i, false))];
      await reply(lines.join('\n'), { reply_markup: missingBulkKeyboard(items) });
      return true;
    }

    case 'ls': {
      const listing = listDirectory(args);
      if (!listing.files.length && !listing.directories.length) {
        await reply(rtl(`📂 پوشه خالیه:\n<code>${iso(escapeHtml(prettyPath(listing.target)))}</code>`));
        return true;
      }
      const totalBytes = listing.files.reduce((sum, file) => sum + (file.size || 0), 0);
      const lines = [rtl(`📂 <code>${iso(escapeHtml(prettyPath(listing.target)))}</code>`), ''];
      if (listing.directories.length) {
        for (const dir of listing.directories.slice(0, 30)) lines.push(rtl(`📁 <code>${iso(escapeHtml(dir.name))}/</code>`));
        lines.push('');
      }
      lines.push(`🗂 ${fa(listing.files.length)} فایل — ${humanSize(totalBytes)}`);
      for (const file of listing.files.slice(0, 40)) lines.push(fileLine(file));
      if (listing.files.length > 40) lines.push(`… و ${fa(listing.files.length - 40)} فایل دیگر`);
      const missing = missingItems(store);
      if (missing.length) {
        lines.push('', `🔴 ${fa(missing.length)} فایل از پوشه پاک شده (برای دیدن: <code>/missing</code>)`);
      }
      await reply(lines.join('\n'));
      return true;
    }

    case 'find': {
      if (!args) {
        await reply('🔍 چی رو پیدا کنم؟ مثال: <code>/find گزارش</code>');
        return true;
      }
      const needle = args.toLowerCase();
      const matches = store
        .allItems()
        .filter((i) => i.name?.toLowerCase().includes(needle) || i.relPath?.toLowerCase().includes(needle));
      if (!matches.length) {
        await reply(`🔍 چیزی با «${escapeHtml(args)}» پیدا نشد.`);
        return true;
      }
      const lines = [`🔍 ${fa(matches.length)} نتیجه برای «${escapeHtml(args)}»`, ''];
      for (const item of matches.slice(0, 20)) lines.push(itemLine(item, itemExists(item)));
      await reply(lines.join('\n'), { reply_markup: keyboardForItem(matches[0], itemExists(matches[0])) });
      return true;
    }

    case 'info': {
      const item = store.findItem(args);
      if (!item) {
        await reply(`❓ چنین فایلی پیدا نشد.${notFound}`);
        return true;
      }
      await reply(itemInfoMessage(item, { exists: item.status === 'saved' && itemExists(item), fullPath: item.relPath ? absoluteFor(item) : undefined }), {
        reply_markup: keyboardForItem(item, itemExists(item)),
      });
      return true;
    }

    case 'rm': {
      const item = store.findItem(args);
      if (!item) {
        await reply(`❓ چنین فایلی پیدا نشد.${notFound}`);
        return true;
      }
      const absolute = itemExists(item) ? deleteLocal(item) : absoluteFor(item);
      store.updateItem(item, { status: 'dismissed', dismissedAt: Date.now(), missingNotifiedAt: Date.now() });
      store.save();
      await reply(
        rtl(
          `🗑 <b>${iso(escapeHtml(item.name))}</b> از دیسک پاک شد و دیگه پیگیری نمی‌شه.\n\n<i>اگه پشیمون شدی: <code>/restore ${item.sid}</code></i>\n📂 <code>${iso(escapeHtml(prettyPath(absolute)))}</code>`,
        ),
      );
      return true;
    }

    case 'restore': {
      const item = store.findItem(args);
      if (!item) {
        await reply(`❓ چنین فایلی پیدا نشد.${notFound}`);
        return true;
      }
      item.lastRestoreAt = 0;
      try {
        const { bytes } = await restoreItem({ api, store, item });
        await reply(
          [
            '♻️ دوباره ذخیره شد:',
            rtl(`<code>${iso(escapeHtml(prettyPath(absoluteFor(item))))}</code>`),
            `📦 ${humanSize(bytes)}`,
          ].join('\n'),
          { reply_markup: keyboardForItem(item, itemExists(item)) },
        );
      } catch (error) {
        await reply(`⚠️ بازیابی ناموفق بود:\n${explainDownloadError(error, item)}`);
      }
      return true;
    }

    case 'resync': {
      const items = missingItems(store).filter((i) => i.status !== 'dismissed');
      if (!items.length) {
        await reply('✅ فایلی برای بازیابی نیست.');
        return true;
      }
      await reply(`⏳ دارم ${fa(items.length)} فایل رو بازیابی می‌کنم…`);
      const { ok, failed, bytes } = await restoreMany({ api, store, items });
      await reply(
        `♻️ ${fa(ok)} فایل دوباره ذخیره شد (${humanSize(bytes)}).${failed ? `\n⚠️ ${fa(failed)} مورد ناموفق بود.` : ''}`,
      );
      return true;
    }

    case 'open': {
      const target = args ? path.resolve(normalizeUserPath(stripQuotes(args))) : config.downloadDir;
      if (!fs.existsSync(target)) {
        await reply('❓ این مسیر وجود ندارد.');
        return true;
      }
      try {
        await openPath(target);
        await reply(rtl(`📂 باز شد:\n<code>${iso(escapeHtml(prettyPath(target)))}</code>`));
      } catch (error) {
        await reply(`⚠️ نتونستم باز کنم: ${escapeHtml(error.message)}`);
      }
      return true;
    }

    case 'up':
    case 'upload':
    case 'send': {
      if (!args) {
        await reply(
          [
            '📤 <b>فرستادن فایل از کامپیوتر به چت</b>',
            '',
            `<code>/send ${sampleFilePath}</code>`,
            '<code>/send ~/Downloads/a.zip | کپشن دلخواه</code>',
            '<code>/send ~/Pictures/a.jpg --file</code>  ← همیشه به‌صورت فایل بفرست',
            '',
            'یا فقط مسیر فایل رو بنویس.',
          ].join('\n'),
        );
        return true;
      }
      const { filePath, caption, forceFile } = parseSendArgs(args);
      try {
        const { name, size, parts } = await sendLocalFile({ api, chatId, filePath, caption, forceFile });
        const split = parts > 1 ? ` — به‌صورت ${fa(parts)} قطعه` : '';
        await reply(`📤 فرستاده شد: <b>${iso(escapeHtml(name))}</b> — ${humanSize(size)}${split}`);
      } catch (error) {
        await reply(explainFsError(error));
      }
      return true;
    }

    case 'get': {
      const query = args.trim().toLowerCase();

      const sendItem = (item) => sendItemFile({ api, store, chatId, item });

      if (query === 'latest') {
        const item = store
          .itemsWithStatus('saved')
          .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))[0];
        if (!item) {
          await reply('📭 هنوز فایلی ذخیره نشده.');
          return true;
        }
        try {
          await sendItem(item);
        } catch (error) {
          await reply(explainFsError(error));
        }
        return true;
      }

      if (query === 'today') {
        const items = store
          .itemsWithStatus('saved')
          .filter((i) => (i.savedAt || 0) >= todayStart())
          .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        if (!items.length) {
          await reply('📭 امروز چیزی ذخیره نشده.');
          return true;
        }
        await reply(
          `📅 <b>${fa(items.length)} فایل امروز</b>\n\n${items.slice(0, 20).map((i) => itemLine(i, itemExists(i))).join('\n')}`,
        );
        return true;
      }

      const item = store.findItem(args);
      if (!item) {
        await reply(`❓ چنین فایلی پیدا نشد.${notFound}`);
        return true;
      }
      try {
        await sendItem(item);
      } catch (error) {
        await reply(explainFsError(error));
      }
      return true;
    }

    default:
      return false;
  }
}
