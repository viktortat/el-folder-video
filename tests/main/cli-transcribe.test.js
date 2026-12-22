'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { parseCliArgs, runCli } = require('../../src/main/cli-transcribe');

const root = path.resolve('videos');
const store = path.resolve('store');

function fakeDeps({ names = [], transcripts = {}, environment = '', results = {} } = {}) {
  const lines = [];
  const present = new Set(names);
  const calls = [];
  let report = null;
  return {
    lines, calls, report: () => report,
    transcriptDirectory: store,
    log: line => lines.push(line),
    writeJson: value => { report = value; },
    now: () => 1000000,
    lstat: async file => file === root ? { isDirectory: () => true, isFile: () => false } : { isDirectory: () => false, isFile: () => true, mtimeMs: 0 },
    scan: async () => ({ files: [{ path: path.join(root, 'b.mp4') }, { path: path.join(root, 'a.mp4') }], skipped: 0 }),
    isVideo: file => file.endsWith('.mp4'),
    listNames: async () => [...present],
    paths: file => ({ directory: store, stem: `file-${path.parse(file).name}` }),
    loadTranscript: async file => transcripts[path.basename(file)] || { available: false },
    checkEnvironment: async () => environment,
    transcribe: async file => {
      const name = path.parse(file).name;
      calls.push(name);
      if (results[name]) return results[name];
      present.add(`file-${name}.srt`);
      return { success: true };
    },
    summarize: async () => ({ error: 'нет ключа' })
  };
}

test('parseCliArgs разбирает пути и ключи', () => {
  assert.strictEqual(parseCliArgs(['app.exe', 'video.mp4']), null);
  const options = parseCliArgs(['app.exe', '--transcribe', 'D:\\v"', '--recursive', '--json']);
  assert.deepStrictEqual(options.targets, ['D:\\v']);
  assert.ok(options.recursive && options.json && !options.force);
  assert.deepStrictEqual(parseCliArgs(['x', '--transcribe', '/k/_[a] b', '/c', '/home/x'], 'win32').targets, ['k:/_[a] b', 'c:/', '/home/x']);
  assert.ok(parseCliArgs(['app.exe', '--transcribe']).error);
  assert.ok(parseCliArgs(['app.exe', '--transcribe', 'a.mp4', '--forse']).error);
});

test('папка: по порядку, ошибка одного видео не останавливает остальные', async () => {
  const deps = fakeDeps({ results: { a: { error: 'занято' } } });
  const code = await runCli(parseCliArgs(['x', '--transcribe', root, '--json']), deps);
  assert.strictEqual(code, 1);
  assert.deepStrictEqual(deps.calls, ['a', 'b']);
  assert.strictEqual(deps.report().transcribed, 1);
  assert.strictEqual(deps.report().videos[1].files[0].status, 'created');
  assert.ok(deps.lines.some(line => line.includes(path.join(store, 'file-b.srt'))));
});

test('актуальная транскрипция пропускается без проверки окружения, --force распознаёт заново', async () => {
  const setup = { names: ['file-a.srt'], transcripts: { 'a.mp4': { available: true } }, environment: 'нет модели' };
  const skipped = fakeDeps(setup);
  assert.strictEqual(await runCli(parseCliArgs(['x', '--transcribe', path.join(root, 'a.mp4'), '--json']), skipped), 0);
  assert.strictEqual(skipped.report().videos[0].files[0].status, 'existing');
  assert.deepStrictEqual(skipped.calls, []);
  const forced = fakeDeps({ ...setup, environment: '' });
  await runCli(parseCliArgs(['x', '--transcribe', path.join(root, 'a.mp4'), '--force']), forced);
  assert.deepStrictEqual(forced.calls, ['a']);
});

test('нет окружения — остановка; ошибка сводки — код 1', async () => {
  const fatal = fakeDeps({ environment: 'нет модели' });
  assert.strictEqual(await runCli(parseCliArgs(['x', '--transcribe', root]), fatal), 2);
  assert.deepStrictEqual(fatal.calls, []);
  const summary = fakeDeps();
  assert.strictEqual(await runCli(parseCliArgs(['x', '--transcribe', path.join(root, 'a.mp4'), '--summary', '--json']), summary), 1);
  assert.strictEqual(summary.report().transcribed, 1);
  assert.strictEqual(summary.report().videos[0].summaryError, 'нет ключа');
});
