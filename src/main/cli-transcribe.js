'use strict';
// Транскрибация без окна: folder-video.exe --transcribe <файл или папка>... [--recursive] [--force] [--summary] [--json].
// Всё, что зависит от Electron и настроек, приходит из main.js через deps.
const path = require('node:path');

const FLAGS = { '--recursive': 'recursive', '--force': 'force', '--summary': 'summary', '--json': 'json' };
const SET_SUFFIXES = ['.srt', '.txt', '.ru.srt', '.ru.txt', '.json', '.summary.json', '.notes.md'];
const USAGE = 'Использование: folder-video.exe --transcribe <файл или папка>... [--recursive] [--force] [--summary] [--json]';
const STATUS_LABELS = { created: 'создан', updated: 'обновлён', renamed: 'переименован', existing: 'уже был' };

function normalizeTarget(value, platform) {
  // Windows PowerShell 5 превращает "папка\" в папка" — кавычка в пути недопустима, убираем её.
  const target = value.replace(/"+$/, '');
  // Git Bash не переводит /k/... в K:/..., если в пути есть скобки [ ].
  return platform === 'win32' ? target.replace(/^\/([a-z])(?=\/|$)/i, (_match, drive) => `${drive}:${target.length === 2 ? '/' : ''}`) : target;
}

function parseCliArgs(argv, platform = process.platform) {
  const start = argv.indexOf('--transcribe');
  if (start < 0) return null;
  const options = { targets: [], recursive: false, force: false, summary: false, json: false, error: '' };
  for (const argument of argv.slice(start + 1)) {
    if (Object.hasOwn(FLAGS, argument)) options[FLAGS[argument]] = true;
    else if (argument.startsWith('--')) options.error = `Неизвестный ключ: ${argument}`;
    else if (argument) options.targets.push(normalizeTarget(argument, platform));
  }
  if (!options.error && !options.targets.length) options.error = 'Не указан файл или папка.';
  return options;
}

async function collectVideos(options, deps) {
  const videos = [];
  const failures = [];
  const seen = new Set();
  const add = filePath => {
    const key = filePath.toLowerCase();
    if (!seen.has(key)) { seen.add(key); videos.push(filePath); }
  };
  for (const target of options.targets) {
    const resolved = path.resolve(target);
    let stat;
    try { stat = await deps.lstat(resolved); }
    catch (error) { failures.push({ video: resolved, error: error.code === 'ENOENT' ? 'Файл или папка не найдены' : error.message }); continue; }
    if (stat.isDirectory()) {
      const scan = await deps.scan(resolved, options.recursive);
      if (scan.skipped) deps.log(`Пропущено недоступных элементов и ссылок в ${resolved}: ${scan.skipped}`);
      if (!scan.files.length) deps.log(`В папке нет видеофайлов: ${resolved}`);
      scan.files.map(file => file.path).sort((a, b) => a.localeCompare(b, 'ru')).forEach(add);
    } else if (stat.isFile() && deps.isVideo(resolved)) add(resolved);
    else failures.push({ video: resolved, error: 'Не видеофайл' });
  }
  return { videos, failures };
}

// Файлы набора видео и что с ними произошло: before — имена в папке транскрипций до обработки.
async function describeSet(set, before, startedAt, deps) {
  const after = new Set(await deps.listNames());
  const files = [];
  for (const suffix of SET_SUFFIXES) {
    const name = `${set.stem}${suffix}`;
    if (!after.has(name)) continue;
    const filePath = path.join(set.directory, name);
    const file = { name, path: filePath, status: 'existing' };
    if (!before.has(name)) {
      // Старый набор (имя по пути или по содержимому) переименовывается при первом обращении к видео.
      const old = [...before].find(item => !after.has(item) && item.endsWith(suffix) && /^(file-[0-9a-f]{16}|.+__[0-9a-f]{12})$/i.test(item.slice(0, -suffix.length)));
      file.status = old ? 'renamed' : 'created';
      if (old) file.from = path.join(set.directory, old);
    } else {
      try { if ((await deps.lstat(filePath)).mtimeMs >= startedAt - 50) file.status = 'updated'; } catch { /* файл исчез */ }
    }
    files.push(file);
  }
  return files;
}

async function processVideo(video, options, deps, state) {
  const result = { video, status: 'failed', files: [] };
  const startedAt = deps.now();
  const before = new Set(await deps.listNames());
  try {
    const transcript = await deps.loadTranscript(video);
    if (transcript.available && !options.force) {
      result.status = 'skipped';
      deps.log('  Транскрипция актуальна, распознавание пропущено.');
    } else {
      if (transcript.error && !options.force) throw new Error(transcript.error);
      if (!state.environmentChecked) {
        const problem = await deps.checkEnvironment();
        if (problem) { state.fatal = problem; result.error = problem; return result; }
        state.environmentChecked = true;
      }
      let shown = -10;
      const done = await deps.transcribe(video, percent => {
        if (percent >= shown + 10) { shown = percent - percent % 10; deps.log(`  Распознавание: ${shown}%`); }
      });
      if (done.error || done.canceled) throw new Error(done.error || 'Транскрибация отменена');
      result.status = 'transcribed';
    }
    if (options.summary) {
      deps.log('  Сводка ИИ…');
      const summary = await deps.summarize(video, options.force);
      if (!summary.available) result.summaryError = summary.error || 'Сводку создать не удалось';
    }
  } catch (error) { result.error = error.message || String(error); }
  try { result.files = await describeSet(deps.paths(video), before, startedAt, deps); }
  catch (error) { result.error = result.error || error.message; }
  return result;
}

function printResult(result, deps) {
  if (result.error) deps.log(`  Ошибка: ${result.error}`);
  if (result.summaryError) deps.log(`  Ошибка сводки: ${result.summaryError}`);
  for (const file of result.files) {
    deps.log(`  [${STATUS_LABELS[file.status]}] ${file.name}`);
    deps.log(`      ${file.path}`);
    if (file.from) deps.log(`      прежнее имя: ${file.from}`);
  }
}

async function runCli(options, deps) {
  const report = { ok: false, exitCode: 2, transcriptDirectory: deps.transcriptDirectory, total: 0, transcribed: 0, skipped: 0, failed: 0, videos: [] };
  const finish = () => {
    if (options.json) deps.writeJson(report);
    return report.exitCode;
  };
  if (options.error) {
    report.error = options.error;
    deps.log(options.error);
    deps.log(USAGE);
    return finish();
  }
  const { videos, failures } = await collectVideos(options, deps);
  for (const failure of failures) {
    report.videos.push({ video: failure.video, status: 'failed', error: failure.error, files: [] });
    deps.log(`Ошибка: ${failure.video}: ${failure.error}`);
  }
  report.total = videos.length + failures.length;
  deps.log(`Папка транскрипций: ${deps.transcriptDirectory}`);
  deps.log(`Видео к обработке: ${videos.length}`);
  const state = { environmentChecked: false, fatal: '' };
  for (const [index, video] of videos.entries()) {
    deps.log(`[${index + 1}/${videos.length}] ${video}`);
    const result = await processVideo(video, options, deps, state);
    report.videos.push(result);
    printResult(result, deps);
    if (state.fatal) break;
  }
  for (const result of report.videos) {
    if (result.status === 'transcribed') report.transcribed++;
    if (result.status === 'skipped') report.skipped++;
    if (result.error || result.summaryError) report.failed++;
  }
  if (state.fatal) report.error = state.fatal;
  report.exitCode = state.fatal ? 2 : report.failed ? 1 : 0;
  report.ok = report.exitCode === 0;
  deps.log(`Итого: распознано ${report.transcribed}, пропущено ${report.skipped}, с ошибками ${report.failed} из ${report.total}.`);
  for (const result of report.videos.filter(item => item.error || item.summaryError)) deps.log(`  не удалось: ${result.video} — ${result.error || result.summaryError}`);
  return finish();
}

module.exports = { parseCliArgs, runCli, USAGE };
