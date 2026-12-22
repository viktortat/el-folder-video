'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { commandLocation, writeShims } = require('../../src/main/cli-command');

test('команда ставится только для установки Squirrel и указывает на текущую версию', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-command-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const exe = path.join(root, 'app-1.2.3', 'folder-video.exe');
  assert.strictEqual(commandLocation(exe), null);
  fs.writeFileSync(path.join(root, 'Update.exe'), '');
  const location = commandLocation(exe);
  writeShims(location);
  assert.strictEqual(location.bin, path.join(root, 'bin'));
  assert.ok(fs.readFileSync(path.join(location.bin, 'folder-video-transcribe.cmd'), 'utf8').includes('"%~dp0..\\app-1.2.3\\folder-video.exe" --transcribe %*'));
  const shell = fs.readFileSync(path.join(location.bin, 'folder-video-transcribe'), 'utf8');
  assert.ok(shell.startsWith('#!/bin/sh\n') && !shell.includes('\r'));
});
