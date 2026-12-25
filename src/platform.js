import { spawn } from 'node:child_process';

/**
 * لایه‌ی سیستمعامل: هر چیزی که بین مک، لینوکس و ویندوز فرق می‌کند
 * این‌جا جمع شده تا بقیه‌ی کد تمیز بماند.
 */

export const isMac = process.platform === 'darwin';
export const isWindows = process.platform === 'win32';
export const isLinux = process.platform === 'linux';

/** نام خوانای سیستمعامل برای متن‌های فارسی */
const OS_NAMES = { darwin: 'مک', win32: 'ویندوز', linux: 'لینوکس' };
export const osName = OS_NAMES[process.platform] || process.platform;

/** مسیر نمونه‌ی مخصوص هر سیستمعامل (برای مثال‌های داخل راهنما) */
export const sampleFilePath = isWindows ? 'C:\\Users\\me\\Desktop\\a.pdf' : '~/Desktop/a.pdf';

/**
 * باز کردن یک فایل یا پوشه با برنامه‌ی پیش‌فرض سیستمعامل.
 * مک: open · لینوکس: xdg-open · ویندوز: start
 */
export function openPath(target) {
  const { command, args } = openCommand(target);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`کد خروج ${code}`))));
  });
}

function openCommand(target) {
  if (isMac) return { command: '/usr/bin/open', args: [String(target)] };
  if (isWindows) return { command: 'cmd', args: ['/c', 'start', '', String(target)] };
  return { command: 'xdg-open', args: [String(target)] };
}

function sleepEnabled() {
  const raw = String(process.env.SPLUS_PREVENT_SLEEP ?? 'true').trim().toLowerCase();
  return !['false', '0', 'off', 'no'].includes(raw);
}

/**
 * جلوگیری از خوابِ سیستم تا وقتی بات زنده است.
 *
 * چرا خودِ بات و نه wrap کردنِ node با یک فرمان؟
 * چون در macOS دسترسی به پوشه‌های محافظت‌شده (مثل Downloads) به «فرایندِ اصلیِ»
 * برنامه داده می‌شود. اگر فرمانِ جلوگیری از خواب را دورِ node بپیچیم، فرایند
 * اصلی آن می‌شود و باید به آن دسترسی کامل داد (که امن نیست). پس node فرایند
 * اصلی می‌ماند و فرمان محافظ را به‌عنوان فرزندِ خودش اجرا می‌کند.
 *
 * مک    → caffeinate -s -w <pid>  (خودش با مرگِ ما تمام می‌شود)
 * لینوکس → systemd-inhibit --mode=block sleep infinity
 * ویندوز → یک اسکریپت PowerShell با SetThreadExecutionState
 *
 * در هر سه حالت، با خروجِ بات فرزند هم کشته می‌شود. اگر ابزارِ مربوطه نبود،
 * بات بی‌صدا (فقط یک هشدار در لاگ) ادامه می‌دهد؛ هیچ‌وقت کرش نمی‌کند.
 */
export function keepAwake(logger = console) {
  if (!sleepEnabled()) return null;

  let child;
  try {
    child = spawnKeeper();
  } catch (error) {
    logger.warn?.(`[awake] جلوگیری از خواب ممکن نشد: ${error.message}`);
    return null;
  }
  if (!child) return null;

  child.on('error', (error) => logger.warn?.(`[awake] جلوگیری از خواب ممکن نشد: ${error.message}`));
  child.unref?.();

  const killer = () => {
    try {
      child.kill();
    } catch {
      /* بی‌خیال */
    }
  };
  process.once('exit', killer);

  return child;
}

function spawnKeeper() {
  const options = { stdio: 'ignore', detached: false };

  if (isMac) {
    return spawn('/usr/bin/caffeinate', ['-s', '-w', String(process.pid)], options);
  }

  if (isLinux) {
    // systemd-inhibit تا وقتی این فرمان زنده است اجازه‌ی خواب نمی‌دهد؛
    // با مرگِ بات، فرزندش را می‌کشیم و محدودیت برداشته می‌شود.
    return spawn(
      'systemd-inhibit',
      ['--what=idle:sleep', '--why=SoroushPlus filebot', '--mode=block', 'sleep', 'infinity'],
      options,
    );
  }

  if (isWindows) {
    const script = [
      'Add-Type -Namespace Win32 -Name Power -MemberDefinition',
      "'[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint esFlags);' | Out-Null",
      'while ($true) { [Win32.Power]::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep -Seconds 30 }',
    ].join(' ');
    return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], options);
  }

  return null;
}
