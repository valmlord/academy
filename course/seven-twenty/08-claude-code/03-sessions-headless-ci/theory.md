# Сессии, headless-режим и CI: каждый запуск оставляет запись

Каждую ночь магазин загружает новые цены. Сегодня импорт остановился, и в журнале `night.log` осталось
вот что:

```text
02:00:01 start nightly import
02:00:04 loaded 1200 products
02:00:09 ERROR price.csv line 482: "12,50" is not a number
02:00:09 import stopped, 0 products updated
```

После импорта запускается скрипт `nightly.sh`. Он просит Claude найти причину и записать её одним
предложением в `report.txt`:

```bash
#!/bin/bash
claude -p "Find why the import stopped and save the reason, one short sentence, to report.txt with the Write tool. If that is refused, do not try another way." < night.log && echo "job finished: OK"
```

С флагом `-p` Claude Code отвечает на один вопрос и завершается. Человек у экрана ему не нужен, это
называют headless-режимом.

`< night.log` отдаёт Claude журнал вместе с вопросом. Строку после `&&` увидим, только если запуск
закончился без сбоя.

Утром на экране такой вывод. Ответ Claude мы сократили:

```text
The import stopped because of a bad price value.

I could not save this to `report.txt`. The Write call was refused because permission to write to `shop/report.txt` hasn't been granted.

job finished: OK
```

Скрипт написал "OK", а файла `report.txt` нет.

## Почему скрипт поверил

Чтобы создать файл, Claude попросил инструмент `Write`. На запись нужно разрешение, а ночью дать его
некому, и Claude Code отказал. Claude честно рассказал об этом и закончил ответ.

Но скрипт смотрит только на код выхода, а тот равен 0: программа закончилась без сбоя. Сделана ли
работа, этот код не говорит.

## Запись, которую прочитает скрипт

Искать в ответе слова "could not" ненадёжно: текст пишет модель, и завтра она скажет иначе.

Добавим к той же команде `--output-format json`. Без этого флага Claude Code печатает просто текст
(`text`), а с ним отдаёт запись о запуске. В ней много полей, мы оставили четыре, а текст ответа и путь
сократили:

```json
{
  "is_error": false,
  "result": "I could not save it to `report.txt`.",
  "session_id": "44168ba5-a181-4f13-b10a-a790f2c031e5",
  "permission_denials": [
    { "tool_name": "Write", "tool_input": { "file_path": "shop/report.txt" } }
  ]
}
```

`is_error` равен `false`, потому что сам запуск прошёл без ошибки. В `result` лежит текст ответа.
`session_id` пригодится позже. А в `permission_denials` перечислены отклонённые вызовы, и там стоит наш
`Write`.

Пусть скрипт сохранит запись в `answer` и посчитает отказы, а поле из JSON достанет программа `jq`. Вот
эта проверка, весь скрипт будет ниже:

```bash
refused=$(echo "$answer" | jq '.permission_denials | length')
if [ "$refused" -gt 0 ]; then
  echo "job failed, refused tool calls: $refused"
  exit 1
fi
```

Последняя строка вывода теперь другая:

```text
job failed, refused tool calls: 1
```

А почему просто не проверить файл, `test -f report.txt`? Это тоже полезно. Но так вы не узнаете, почему
файла нет и что отклонили. А многие задачи файла и не оставляют. Запись есть у любой.

Она приходит в самом конце. Следить за работой, пока она идёт, помогает третий формат, `stream-json`
вместе с флагом `--verbose`. Он печатает по одному JSON на строку после каждого шага. Обычно последняя
строка - та же запись, её узнают по `"type": "result"`.

## Даём один инструмент

Чтобы отчёт появился, запись нужно разрешить заранее. Добавим в скрипт
`--allowedTools "Write" --max-turns 8`, про второй флаг расскажем в следующем разделе. Запускаем:

```text
job failed, refused tool calls: 1
```

На этот раз `report.txt` на месте. Что же отклонили? Claude объясняет это в ответе:

```text
I didn't open `price.csv` to confirm the bad line myself. My shell command was refused for containing shell operators, so I relied on the error message in the log.
```

Shell operators - это знаки вроде `|` и `&&`, которые соединяют команды. Claude хотел проверить больше,
чем смог, и отчёт опирается только на журнал. `--allowedTools` разрешает названный инструмент, но
остальные не убирает, и Claude может их просить.

Нам журнала достаточно, поэтому уберём лишнее. С `--tools "Write"` у Claude остаётся один встроенный
инструмент. Разрешения этот флаг не даёт, так что нужны оба. Слова в просьбе их не заменят: про `Write`
мы писали с самого начала.

Вот весь `nightly.sh` после этих правок:

```bash
#!/bin/bash
answer=$(claude -p "Find why the import stopped and save the reason, one short sentence, to report.txt with the Write tool. If that is refused, do not try another way." --tools "Write" --allowedTools "Write" --max-turns 8 --output-format json < night.log) || exit 1
echo "$answer" | jq -r '.result'
refused=$(echo "$answer" | jq '.permission_denials | length')
if [ "$refused" -gt 0 ]; then
  echo "job failed, refused tool calls: $refused"
  exit 1
fi
echo "job finished: OK"
```

Последняя строка вывода и содержимое `report.txt`:

```text
job finished: OK
```

```text
The nightly import stopped at price.csv line 482 because the value "12,50" is not a valid number (it uses a comma as the decimal separator).
```

Этот скрипт прошёл три раза из трёх.

Так же Claude запускают в CI, на сервере, который сам проверяет код. В GitHub Actions есть готовый шаг
`anthropics/claude-code-action@v1`. Задачу ему пишут в поле `prompt`, а флаги, например `--model` и
`--max-turns`, в `claude_args`.

## Чтобы не крутился до утра

Остался флаг `--max-turns 8`. Ход (turn) - это один ответ Claude, в котором он может попросить
инструмент. Получил результат, ответил ещё раз - это уже следующий ход.

Поставим лимит 1 и дадим работу на два хода: открыть журнал и пересказать его.

```bash
claude -p "Read night.log, then write a one-line summary." --max-turns 1 --output-format json
```

Единственный ход ушёл на просьбу прочитать файл, ответить Claude не успел. Два поля из записи:

```json
{
  "is_error": true,
  "errors": ["Reached maximum number of turns (1)"]
}
```

Поля `result` в ней нет, а код выхода равен 1. Лимит прервал работу, ответа не будет. В нашем скрипте
на этот случай стоит `|| exit 1`: до слова "OK" он не доходит.

## Утром вы спрашиваете ещё раз

Какая строка в `price.csv` неверная? Ночной разговор сохранился под тем `session_id`, который мы видели
в записи. Такой разговор называют сессией (session), и её можно продолжить:

```bash
claude -p "Which line of price.csv was wrong? Reply with the number only." --resume 44168ba5-a181-4f13-b10a-a790f2c031e5 --output-format json
```

В `result` пришло `482`, а `session_id` остался прежним. Журнал мы второй раз не передавали.

А без `--resume` начинается новый разговор. Мы спросили в нём, какую строку Claude имел в виду. Вот
начало ответа:

```text
I don't have a line number to give. Nothing earlier in this conversation refers to one.
```

Флаг `--continue` вместо `--resume` берёт последний разговор в этой папке, но это может быть уже
другой. Поэтому сохраняйте запись в файл: наш скрипт печатает из неё только текст, и id теряется.

Бывает нужен вопрос в сторону, который не попадёт в сам разговор. Тогда к команде с `--resume` добавьте
`--fork-session`. Для сравнения мы спросили то же самое: ответ снова `482`, но `session_id` новый,
`7008d722-23de-42ae-84fe-840850918ebc`. Это копия, ночной разговор остался как был.

Флаги инструментов, например `--tools`, при продолжении передавайте заново: они не сохраняются. А сам
разговор лежит на той машине, где шёл запуск: на чистом сервере CI `--resume` его не найдёт.

## Дальше в терминале

Причина известна, пора чинить. Команда `claude --resume <id>` без `-p` откроет ночной разговор в
терминале, и его можно продолжить. Дальше рассказываем по документации, без запусков.

Claude исправил цену в `price.csv`, а вы передумали: менять нужно сам импорт. `/rewind` вернёт разговор
к выбранному сообщению, а с ним и файл. Claude Code хранит копии файлов, которые Claude правит своими
инструментами. Если файл изменила только команда, копии нет и вернуть его нельзя. Перед такой командой
сделайте коммит.

К обеду задача та же, но разговор стал длинным. `/compact` заменит его коротким пересказом. Просьба,
которую вы написали только в чате, может туда не попасть. А `CLAUDE.md` из корня проекта, файл с
постоянными пожеланиями для Claude, будет прочитан заново.

Импорт заработал, и пришла новая задача. `/clear` начнёт пустой разговор, про строку 482 Claude в нём
не знает. Старый сохранён, к нему вернёт `/resume <id>`.

Такие команды называют встроенными (built-in commands): их выполняет сам Claude Code.

## Справка

- `--max-turns` работает только с `-p`, без него лимита нет. `--max-budget-usd` останавливает запуск по
  оценке расходов, поэтому потратить можно и больше.
- `--tools` не касается инструментов внешних серверов (MCP). Их закрывают отдельно:
  `--disallowedTools "mcp__*"`.
- Чтобы видеть текст по мере написания, к `stream-json` добавляют ещё `--include-partial-messages`.
- При продолжении разговора заново передают `--tools`, `--allowedTools`, `--disallowedTools`,
  `--settings`, `--mcp-config`, `--add-dir`. `--fork-session` их тоже не переносит.
- `claude --continue` без `-p` пропускает разговоры, созданные через `claude -p`. По id их открыть
  можно.
- Один разговор, открытый в двух терминалах, пишет в одну историю. Если нужны два, берите
  `--fork-session`.
- `claude -p` запускает хуки (команды, которые проект просит выполнять в определённые моменты) и
  MCP-серверы репозитория, даже если вы не доверяли папке. `--bare` их пропускает, но требует API-ключ.
- `--append-system-prompt` дополняет встроенную инструкцию для модели, `--system-prompt` заменяет её.
- Если Claude хоть раз правил файл своим инструментом, копия уже есть. Поэтому `/rewind` отменит и то,
  что потом сделала с этим файлом команда.
