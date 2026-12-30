import fs from 'node:fs';
import path from 'node:path';
import { Api } from './api.js';
import { config, indexPath } from './config.js';
import { Store } from './store.js';
import { humanSize, normalizeUserPath, prettyPath } from './util.js';
import { sendLocalFile } from './upload.js';

const USAGE = `
📤 splus-send — فرستادن فایل از کامپیوتر به چتِ بات سروش‌پلاس

استفاده:
  splus-send <مسیر> [<مسیر> ...] [گزینه‌ها]

گزینه‌ها:
  --caption "متن"   کپشن برای فایل
  --file            همیشه به‌صورت فایل بفرست (حتی عکس/ویدیو)
  --chat <id>       آیدی چت مقصد (پیش‌فرض: مالک بات)
  --dry-run         فقط نشان بده چه چیزی فرستاده می‌شود
  -h, --help        همین راهنما

مثال‌ها:
  splus-send ~/Desktop/report.pdf
  splus-send ~/a.zip --caption "نسخه‌ی نهایی"
  splus-send a.jpg b.png c.pdf
`.trim();

function parseArgs(argv) {
  const options = { caption: '', forceFile: false, chatId: null, dryRun: false, files: [] };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '--file':
        options.forceFile = true;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--caption':
        options.caption = argv[++i] ?? '';
        break;
      case '--chat':
        options.chatId = argv[++i] ?? null;
        break;
      default:
        if (arg.startsWith('--caption=')) options.caption = arg.slice('--caption='.length);
        else if (arg.startsWith('--chat=')) options.chatId = arg.slice('--chat='.length);
        else if (arg.startsWith('-')) throw new Error(`گزینه‌ی ناشناخته: ${arg}`);
        else options.files.push(arg);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.help || (!options.files.length && !options.dryRun)) {
    console.log(USAGE);
    process.exit(options.help ? 0 : 1);
  }

  if (!config.token) {
    console.error('❌ توکن بات پیدا نشد. فایل .env را چک کن.');
    process.exit(1);
  }

  const store = new Store(indexPath, { warn: () => {}, info: () => {} });
  const chatId = options.chatId || store.owner?.id;

  if (!chatId && !options.dryRun) {
    console.error(
      [
        '',
        '❌ نمی‌دانم فایل را به کدام چت بفرستم.',
        '',
        'یک بار در سروش‌پلاس به بات پیام بده (مثلاً /start) تا چتت را بشناسم،',
        'یا با --chat <id> خودت مشخص کن.',
        '',
      ].join('\n'),
    );
    process.exit(1);
  }

  const api = new Api({ token: config.token, baseUrl: config.apiBaseUrl, logger: console });

  let failed = 0;

  for (const raw of options.files) {
    const absolute = path.resolve(normalizeUserPath(String(raw)));
    try {
      const stats = fs.statSync(absolute);
      if (!stats.isFile()) throw new Error('فایل نیست.');

      if (options.dryRun) {
        console.log(`📄 ${prettyPath(absolute)} (${humanSize(stats.size)})`);
        continue;
      }

      process.stdout.write(`📤 ${prettyPath(absolute)} … `);
      const { name, size, parts } = await sendLocalFile({
        api,
        chatId,
        filePath: absolute,
        caption: options.caption,
        forceFile: options.forceFile,
      });
      console.log(`✔️  ${name} (${humanSize(size)})${parts > 1 ? ` — در ${parts} قطعه` : ''}`);
    } catch (error) {
      failed += 1;
      console.log(`✖️  ${error.message}`);
    }
  }

  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(`❌ ${error.message}`);
  process.exit(1);
});
