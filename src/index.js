import fs from 'node:fs';
import path from 'node:path';
import { Api } from './api.js';
import { keepAwake } from './platform.js';
import { handleCallbackQuery } from './callbacks.js';
import { config, indexPath } from './config.js';
import { Router } from './router.js';
import { acquireSingleInstance } from './single-instance.js';
import { Store } from './store.js';
import { prettyPath, sleep } from './util.js';
import { Watcher } from './watcher.js';

const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

const logger = {
  info: (...args) => config.logLevel !== 'silent' && console.log(`[${stamp()}]`, ...args),
  warn: (...args) => console.warn(`[${stamp()}] ⚠️`, ...args),
  error: (...args) => console.error(`[${stamp()}] ❌`, ...args),
};

function guardToken() {
  if (config.token) return;
  console.error(
    [
      '',
      '❌ توکن بات تنظیم نشده است.',
      '',
      '۱) فایل .env را بساز:   cp .env.example .env',
      '۲) توکن را از @botfather (https://splus.ir/botfather) بگیر',
      '۳) داخل .env مقدار SPLUS_BOT_TOKEN را پر کن',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

/** آیا این کاربر مجاز است؟ */
function isAllowed(store, user) {
  const id = Number(user?.id);
  const username = String(user?.username || '').replace(/^@/, '').toLowerCase();
  const hasRules = config.ownerIds.length > 0 || config.ownerUsernames.length > 0;

  if (hasRules) {
    if (config.ownerIds.includes(id)) return true;
    if (username && config.ownerUsernames.includes(username)) return true;
    return false;
  }

  if (!store.owner) {
    store.owner = { id, username, at: Date.now() };
    logger.info(`🔐 مالک بات روی ${id} (@${username || '—'}) قفل شد.`);
    return true;
  }
  return Number(store.owner.id) === id;
}

async function processUpdate(ctx, update) {
  if (update.message) {
    const message = update.message;
    const user = message.from;
    if (!user || user.is_bot) return;

    if (!isAllowed(ctx.store, user)) {
      logger.warn(`⛔️ دسترسی رد شد برای ${user.id} (@${user.username || '—'})`);
      await ctx.api
        .sendMessage(message.chat?.id ?? user.id, `⛔️ این بات خصوصی است.\nآیدی عددی تو: <code>${user.id}</code>`)
        .catch(() => {});
      return;
    }

    await ctx.router.handleMessage(message);
    return;
  }

  // ویرایش پیام‌ها را نادیده می‌گیریم تا دوباره پردازش نشوند
  if (update.edited_message) return;

  if (update.callback_query) {
    const user = update.callback_query.from;
    if (!user || !isAllowed(ctx.store, user)) return;
    await handleCallbackQuery(ctx, update.callback_query);
  }
}

async function main() {
  guardToken();

  fs.mkdirSync(config.downloadDir, { recursive: true });
  fs.mkdirSync(config.dataDir, { recursive: true });

  const api = new Api({ token: config.token, baseUrl: config.apiBaseUrl, logger });
  const store = new Store(indexPath, logger);
  const watcher = new Watcher({ api, store, logger });
  const router = new Router({ api, store, watcher, config, logger });
  const ctx = { api, store, watcher, router, config, logger };

  store.pruneAlbums();

  let me;
  try {
    me = await api.getMe();
    logger.info(`🤖 بات: ${me.first_name || ''} @${me.username || '?'} (id: ${me.id})`);
  } catch (error) {
    logger.error(`اتصال به API ناموفق بود: ${error.message}`);
    process.exit(1);
  }

  logger.info(`📂 کتابخانه: ${prettyPath(config.downloadDir)}`);
  logger.info(`🗃 ایندکس: ${indexPath}`);

  if (process.argv.includes('--check')) {
    const stats = store.stats();
    logger.info(`✅ اتصال اوکی است — ${stats.total} فایل در فهرست، ${watcher.missingCount()} مورد قابل بازیابی.`);
    return;
  }

  // فقط یک نسخه از بات اجازه‌ی کار دارد؛ وگرنه پیام‌ها دوبار پردازش می‌شوند.
  const lock = acquireSingleInstance(path.join(config.dataDir, 'bot.lock'));
  if (!lock.ok) {
    logger.error(`یک نسخه‌ی دیگر از بات در حال اجراست (pid ${lock.pid ?? '?'})؛ این نسخه خارج می‌شود.`);
    process.exit(0);
  }

  watcher.start();

  const awake = keepAwake(logger);
  if (awake) logger.info(`☕️ روی برق، ${config.osName} را بیدار نگه می‌دارم تا همیشه در دسترس باشم.`);

  try {
    await api.call('setMyCommands', {
      commands: [
        { command: 'start', description: 'راهنما' },
        { command: 'ls', description: 'فایل‌های پوشه' },
        { command: 'stats', description: 'وضعیت' },
      ],
    });
  } catch (error) {
    logger.warn(`setMyCommands ناموفق بود: ${error.message}`);
  }

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info(`\n${signal} دریافت شد؛ در حال خروج…`);
    try {
      await router.stop();
      store.save();
    } catch (error) {
      logger.warn(`ذخیره‌ی نهایی ناموفق بود: ${error.message}`);
    }
    watcher.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  logger.info('🚀 شروع به دریافت پیام‌ها…');

  let offset = store.offset;
  let failures = 0;

  while (!stopping) {
    try {
      const updates = await api.getUpdates({
        offset,
        limit: 100,
        timeout: 30,
        allowed_updates: ['message', 'callback_query'],
      });

      failures = 0;

      for (const update of updates || []) {
        offset = Number(update.update_id) + 1;
        store.offset = offset;
        try {
          await processUpdate(ctx, update);
        } catch (error) {
          logger.warn(`پردازش آپدیت ${update.update_id} ناموفق بود: ${error.message}`);
        }
      }
    } catch (error) {
      failures += 1;
      const waitMs = Math.min(60_000, 2_000 * failures);
      logger.warn(`getUpdates خطا داد (${error.message})؛ ${Math.round(waitMs / 1000)} ثانیه صبر می‌کنم.`);
      await sleep(waitMs);
    }
  }
}

main().catch((error) => {
  console.error(`[${stamp()}] ❌ خطای کشنده:`, error);
  process.exit(1);
});
