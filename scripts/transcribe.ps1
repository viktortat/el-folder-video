<#
.SYNOPSIS
  Транскрибирует видеофайлы и папки через Folder-video без открытия окна.
.EXAMPLE
  .\scripts\transcribe.ps1 "D:\Videos\lesson.mp4"
.EXAMPLE
  .\scripts\transcribe.ps1 "D:\Videos" -Recursive -Summary
#>
param(
    [Parameter(Mandatory, Position = 0, ValueFromRemainingArguments)][string[]]$Path,
    [switch]$Recursive,
    [switch]$Force,
    [switch]$Summary,
    [switch]$Json,
    [string]$Exe = $env:FOLDER_VIDEO_EXE
)

$ErrorActionPreference = 'Stop'

# Сборки без режима транскрибации вместо него открыли бы окно, поэтому проверяем содержимое app.asar.
function Test-CliSupport([string]$Candidate) {
    $asar = Join-Path (Split-Path -Parent $Candidate) 'resources\app.asar'
    (Test-Path -LiteralPath $Candidate) -and (Test-Path -LiteralPath $asar) -and
        (Select-String -LiteralPath $asar -SimpleMatch 'cli-transcribe.js' -Quiet)
}

function Find-FolderVideo {
    $installed = Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'folder_video') -Directory -Filter 'app-*' -ErrorAction SilentlyContinue |
        Sort-Object { [version]($_.Name -replace '^app-', '') } -Descending |
        ForEach-Object { Join-Path $_.FullName 'folder-video.exe' }
    $portable = Join-Path $PSScriptRoot '..\out\folder-video-win32-x64\folder-video.exe'
    foreach ($candidate in @($installed) + $portable) {
        if ($candidate -and (Test-CliSupport $candidate)) { return (Resolve-Path -LiteralPath $candidate).Path }
    }
    throw 'Не найден folder-video.exe с режимом транскрибации. Соберите (bun run package) или установите новую версию, либо укажите -Exe / FOLDER_VIDEO_EXE.'
}

if (-not $Exe) { $Exe = Find-FolderVideo }

$arguments = @('--transcribe') + $Path
if ($Recursive) { $arguments += '--recursive' }
if ($Force) { $arguments += '--force' }
if ($Summary) { $arguments += '--summary' }
if ($Json) { $arguments += '--json' }

[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
# Конвейер заставляет PowerShell дождаться GUI-приложения и показать его вывод.
& $Exe @arguments | ForEach-Object { $_ }
exit $LASTEXITCODE
