'use strict';
// Команда folder-video-transcribe для установленного приложения (Windows, Squirrel):
// файлы-запускалки в <папка установки>\bin и эта папка в пользовательском PATH.
const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');

const COMMAND_NAME = 'folder-video-transcribe';

// null — приложение не установлено через Squirrel (portable, запуск из исходников).
function commandLocation(execPath) {
  const appDirectory = path.dirname(execPath);
  const root = path.dirname(appDirectory);
  const version = path.basename(appDirectory);
  if (!version.startsWith('app-') || !fs.existsSync(path.join(root, 'Update.exe'))) return null;
  return { bin: path.join(root, 'bin'), version, exe: path.basename(execPath) };
}

// Пути внутри файлов относительные: в них не попадает имя пользователя, которое cmd прочитал бы не в той кодировке.
function shimFiles({ version, exe }) {
  return {
    // Приложение пишет UTF-8, а консоль по умолчанию читает cp866: кодовая страница меняется на время работы.
    [`${COMMAND_NAME}.cmd`]: [
      '@echo off',
      'setlocal',
      'for /f "tokens=2 delims=:." %%a in (\'chcp\') do set "FV_CODEPAGE=%%a"',
      'chcp 65001 >nul',
      `"%~dp0..\\${version}\\${exe}" --transcribe %*`,
      'set "FV_EXIT=%errorlevel%"',
      'chcp %FV_CODEPAGE% >nul',
      'exit /b %FV_EXIT%',
      ''
    ].join('\r\n'),
    // Git Bash в окне консоли (Windows Terminal) тоже читает cp866; trap возвращает страницу и после Ctrl+C.
    [COMMAND_NAME]: [
      '#!/bin/sh',
      "codepage=$(chcp.com 2>/dev/null | tr -dc '0-9')",
      'if [ -n "$codepage" ]; then',
      '  trap \'chcp.com "$codepage" >/dev/null\' EXIT',
      "  trap 'exit 130' INT TERM",
      '  chcp.com 65001 >/dev/null',
      'fi',
      `"$(dirname -- "$0")/../${version}/${exe}" --transcribe "$@"`,
      ''
    ].join('\n')
  };
}

function writeShims(location) {
  fs.mkdirSync(location.bin, { recursive: true });
  for (const [name, content] of Object.entries(shimFiles(location))) {
    fs.writeFileSync(path.join(location.bin, name), content, 'utf8');
  }
}

// Реестр читается без раскрытия переменных и пишется тем же типом, чтобы %ПЕРЕМЕННЫЕ% в PATH уцелели.
function pathScript(add, key = 'Environment') {
  return [
    "$ErrorActionPreference = 'Stop'",
    `$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('${key}', $true)`,
    "$old = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
    "$parts = @($old -split ';' | Where-Object { $_ })",
    "$others = @($parts | Where-Object { $_.TrimEnd('\\') -ne $env:FV_BIN })",
    add ? 'if ($others.Count -ne $parts.Count) { exit 0 }' : 'if ($others.Count -eq $parts.Count) { exit 0 }',
    add ? '$others += $env:FV_BIN' : '',
    "$kind = if ($key.GetValueNames() -contains 'Path') { $key.GetValueKind('Path') } else { 'ExpandString' }",
    "$key.SetValue('Path', ($others -join ';'), $kind)",
    // Удаление несуществующей переменной рассылает WM_SETTINGCHANGE: новые окна увидят PATH без перезахода.
    "[Environment]::SetEnvironmentVariable('FV_PATH_REFRESH', $null, 'User')"
  ].filter(Boolean).join('\n');
}

function powershellArguments(script) {
  return ['-NoProfile', '-NonInteractive', '-Command', script];
}

function installCommand(execPath) {
  const location = commandLocation(execPath);
  if (!location) return;
  try { writeShims(location); }
  catch (error) { console.error('Не удалось создать команду:', error.message); return; }
  execFile('powershell.exe', powershellArguments(pathScript(true)), { env: { ...process.env, FV_BIN: location.bin }, windowsHide: true },
    error => { if (error) console.error('Не удалось добавить команду в PATH:', error.message); });
}

// Синхронно: при удалении приложение сразу завершается.
function uninstallCommand(execPath) {
  const location = commandLocation(execPath);
  if (!location) return;
  spawnSync('powershell.exe', powershellArguments(pathScript(false)), { env: { ...process.env, FV_BIN: location.bin }, windowsHide: true, timeout: 10000 });
  try { fs.rmSync(location.bin, { recursive: true, force: true }); } catch { /* папку установки удалит Squirrel */ }
}

module.exports = { commandLocation, shimFiles, writeShims, pathScript, installCommand, uninstallCommand };
