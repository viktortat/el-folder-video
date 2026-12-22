```sh
bun install
bun run package && bun run start
bun run package && bun run make && start 'out/make/squirrel.windows/x64/folder-video-setup.exe'

bunx --no-install electron-forge make

start 'out\make\squirrel.windows\x64\folder-video-setup.exe'
bun run start

./clear.sh
# ./start.sh 
# ./stop.sh 
uv run scripts/release.py 
```

```sh
python scripts/set_youtube_source.py
# python scripts/set_youtube_source.py "D:\Videos" --dry-run
```

----

```sh
folder-video-transcribe '/k/_[Test Folder] - Python'
# Ключи добавляются в конце:
folder-video-transcribe . --recursive --summary

--recursive: включая вложенные папки;
--force: распознать заново уже готовые;
--summary: создать сводку ИИ (текст транскрипции уходит в DeepSeek);
--json: итоговый отчёт в JSON.
```