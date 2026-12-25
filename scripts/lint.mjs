#!/usr/bin/env node
/**
 * گیتِ سبک و بدون‌وابستگی برای نگه‌داشتن کیفیت کد.
 * اجرا:  node scripts/lint.mjs
 *
 * چه چیزهایی را بررسی می‌کند؟
 *   ۱) خطای نگارشی (syntax) در همه‌ی فایل‌های src و tests
 *   ۲) import بی‌استفاده
 *   ۳) import تکراری از یک ماژول (یا نامِ تکراری)
 *   ۴) exportِ مرده (هیچ‌جا صداش نمی‌زنیم)
 *   ۵) الگوهای پرخطر: catch خالی، eslint-disable/ts-ignore، var
 *
 * چرا ESLint/Prettier نگذاشتم؟ چون کد از قبل تمیز و یک‌دست است و آن ابزارها
 * فقط «چرخِ ظاهری» می‌سازند؛ این اسکریپت همان سودِ واقعی را بی‌وابستگی می‌دهد.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const jsFiles = (dir, ext) =>
  fs
    .readdirSync(path.join(ROOT, dir))
    .filter((file) => file.endsWith(ext))
    .map((file) => path.join(dir, file));

const ALL_FILES = [...jsFiles('src', '.js'), ...jsFiles('tests', '.mjs')];
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const problems = [];
const report = (file, message) => problems.push(`${file}: ${message}`);

/** ۱) نگارش */
function checkSyntax(files) {
  for (const rel of files) {
    try {
      execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
    } catch (error) {
      const detail = String(error.stderr || error.message).trim().split('\n')[0];
      report(rel, `خطای نگارشی: ${detail}`);
    }
  }
}

/** ۲ و ۳) importهای بی‌استفاده و تکراری */
const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?/g;
function checkImports(files) {
  for (const rel of files) {
    const source = read(rel);
    const body = source.replace(IMPORT_RE, ''); // متن بدون خطوط import
    const seen = new Map(); // module → Set(names)

    IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = IMPORT_RE.exec(source))) {
      const module = match[2];
      const names = match[1]
        .split(',')
        .map((part) => part.trim().split(/\s+as\s+/).pop().trim())
        .filter(Boolean);

      const existing = seen.get(module) || new Set();
      for (const name of names) {
        if (existing.has(name)) report(rel, `importِ تکراری «${name}» از «${module}»`);
        existing.add(name);
        if (!new RegExp(`\\b${escapeRe(name)}\\b`).test(body)) {
          report(rel, `importِ بی‌استفاده «${name}» از «${module}»`);
        }
      }
      seen.set(module, existing);
    }
  }
}

/** ۴) exportهای مرده */
const EXPORT_DECL_RE = /export\s+(?:async\s+)?(?:function|class|const|let)\s+([A-Za-z0-9_$]+)/g;
const EXPORT_LIST_RE = /export\s*\{([^}]*)\}/g;

function exportNamesIn(source) {
  const names = new Set();
  let match;
  EXPORT_DECL_RE.lastIndex = 0;
  while ((match = EXPORT_DECL_RE.exec(source))) names.add(match[1]);
  EXPORT_LIST_RE.lastIndex = 0;
  while ((match = EXPORT_LIST_RE.exec(source))) {
    for (const part of match[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (name) names.add(name);
    }
  }
  return names;
}

/** خطوطِ تعریف/export را حذف می‌کند تا فقط «استفاده‌های واقعی» بمانند. */
function stripDeclarationLines(source, name) {
  const declLine = new RegExp(`^\\s*(export\\s+)?(async\\s+)?(function|class|const|let)\\s+${escapeRe(name)}\\b`);
  const exportLine = new RegExp(`^\\s*export\\s*\\{[^}]*\\b${escapeRe(name)}\\b`);
  return source
    .split('\n')
    .filter((line) => !declLine.test(line) && !exportLine.test(line))
    .join('\n');
}

function checkDeadExports(files) {
  const sources = files.map((rel) => [rel, read(rel)]);
  for (const [rel, source] of sources) {
    for (const name of exportNamesIn(source)) {
      const word = new RegExp(`\\b${escapeRe(name)}\\b`);
      const referenced = sources.some(([otherRel, otherSource]) =>
        word.test(otherRel === rel ? stripDeclarationLines(otherSource, name) : otherSource),
      );
      if (!referenced) report(rel, `exportِ مرده «${name}»`);
    }
  }
}

/** ۵) الگوهای پرخطر */
function checkSmells(files) {
  for (const rel of files) {
    const source = read(rel);
    if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(source)) report(rel, 'catchِ خالی بدون توضیح');
    if (/\beslint-disable\b|\bts-ignore\b/.test(source)) report(rel, 'eslint-disable/ts-ignore (نیازمند توجیه)');
    if (/^\s*var\s/m.test(source)) report(rel, 'استفاده از var');
  }
}

checkSyntax(ALL_FILES);
checkImports(ALL_FILES);
checkDeadExports(ALL_FILES);
checkSmells(ALL_FILES);

if (problems.length) {
  console.error('❌ ایرادها:');
  for (const problem of problems) console.error(`  • ${problem}`);
  process.exit(1);
}
console.log(`✅ کد پاک است (${ALL_FILES.length} فایل بررسی شد).`);
