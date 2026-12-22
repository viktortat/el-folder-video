# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Пример: транскрибация всех видео папки через Folder-video без открытия окна.

    uv run scripts/transcribe_folder.py "k:\\_[Test Folder] - Python"
    uv run scripts/transcribe_folder.py "D:\\Videos" --recursive --force --summary

Ход работы идёт в консоль сразу, в конце — список всех файлов транскрипций.
Путь к приложению: --exe, переменная FOLDER_VIDEO_EXE, установленная версия, сборка из out\\.
"""

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

STATUS = {"created": "создан", "updated": "обновлён", "renamed": "переименован", "existing": "уже был"}


def supports_cli(exe: Path) -> bool:
    """Сборки без режима транскрибации вместо него открыли бы окно."""
    asar = exe.parent / "resources" / "app.asar"
    return exe.is_file() and asar.is_file() and b"cli-transcribe.js" in asar.read_bytes()


def version_key(directory: Path) -> tuple[int, ...]:
    return tuple(int(part) for part in directory.name.removeprefix("app-").split(".") if part.isdigit())


def find_exe(explicit: str | None) -> Path:
    if explicit:
        return Path(explicit)
    installed = Path(os.environ.get("LOCALAPPDATA", "")) / "folder_video"
    candidates = [d / "folder-video.exe" for d in sorted(installed.glob("app-*"), key=version_key, reverse=True)]
    candidates.append(Path(__file__).resolve().parent.parent / "out" / "folder-video-win32-x64" / "folder-video.exe")
    for candidate in candidates:
        if supports_cli(candidate):
            return candidate
    sys.exit("Не найден folder-video.exe с режимом транскрибации. Соберите (bun run package) или укажите --exe.")


def windows_path(value: str) -> Path:
    """Git Bash не переводит /k/... в K:/..., если в пути есть скобки [ ]."""
    return Path(re.sub(r"^/([A-Za-z])(?=/|$)", r"\1:", value) if os.name == "nt" else value)


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="Транскрибация папки с видео через Folder-video.")
    parser.add_argument("folder", type=windows_path, help="папка с видео (или один видеофайл)")
    parser.add_argument("--recursive", action="store_true", help="включая вложенные папки")
    parser.add_argument("--force", action="store_true", help="распознать заново")
    parser.add_argument("--summary", action="store_true", help="создать сводку ИИ (DeepSeek)")
    parser.add_argument("--exe", default=os.environ.get("FOLDER_VIDEO_EXE"), help="путь к folder-video.exe")
    args = parser.parse_args()

    command = [str(find_exe(args.exe)), "--transcribe", str(args.folder), "--json"]
    command += [f"--{name}" for name in ("recursive", "force", "summary") if getattr(args, name)]

    # stdout — итоговый JSON, stderr (ход работы) печатается в консоль напрямую.
    process = subprocess.run(command, stdout=subprocess.PIPE, encoding="utf-8")
    start = process.stdout.find("{\n")
    if start < 0:
        print(process.stdout, file=sys.stderr)
        return process.returncode or 2
    report = json.loads(process.stdout[start:])

    print(f"\nФайлы транскрипций ({report['transcriptDirectory']}):")
    for video in report["videos"]:
        print(f"\n{video['video']}")
        for file in video["files"]:
            print(f"  [{STATUS[file['status']]}] {file['path']}")
        for error in (video.get("error"), video.get("summaryError")):
            if error:
                print(f"  ОШИБКА: {error}")
    return process.returncode


if __name__ == "__main__":
    sys.exit(main())
