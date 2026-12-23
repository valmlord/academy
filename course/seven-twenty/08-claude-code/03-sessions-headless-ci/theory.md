# Сессии, headless-режим и CI

## Проблема

Ночная задача запускает `claude -p "fix the lint errors" --permission-mode default`. Режим задан
явно (Manual), на встроенный режим по умолчанию задача не полагается. Списка инструментов нет,
allow-правил, хуков и плагинов тоже. Запуск заканчивается без ошибки и печатает аккуратную сводку,
но ни один файл не изменился.

Причина в документации headless-режима: "In a Manual mode `claude -p` run, a call that needs approval
is denied unless something approves it, such as a `PermissionRequest` hook or a
`--permission-prompt-tool`". Хук `PermissionRequest` Claude Code запускает, когда собирается
спросить разрешение, и хук может ответить за человека (хуки в уроке 4); `--permission-prompt-tool`
называет MCP-инструмент, который отвечает на такие запросы в неинтерактивном режиме. В Manual правка
файла требует одобрения, одобрить было некому, поэтому каждая правка была отклонена, а Claude описал
их в тексте.

Скрипт читал только текстовый вывод и отказов не увидел. В структурированном выводе итоговое
сообщение `result` содержит список `permission_denials`; справочник Agent SDK называет его
"the authoritative record" отказов. Урок собирает исправление: перечислить инструменты, выбрать
режим под задачу, читать структурированный вывод.

Гайд относит это к навыку Claude Code Operation: управление сессиями, headless и потоковый режимы,
встроенные команды, поверхности.

## Сессии

- `claude -c` (`--continue`) открывает последнюю сессию в текущем каталоге. Сессии от `claude -p` и
  Agent SDK он пропускает, а `claude -p --continue` их включает.
- `claude -r` (`--resume`) открывает сессию по ID, по имени или через выбор из списка.
- `--fork-session` вместе с `--resume` или `--continue` создаёт новый ID сессии вместо старого;
  исходная сессия не меняется. Внутри сессии то же делает `/branch`.
- Если одну сессию одновременно открыть в двух терминалах или двух запусках `claude -p`, "both
  write to one transcript", и при следующем возобновлении часть сообщений может пропасть.
- При возобновлении не восстанавливаются `--tools`, `--allowedTools`, `--disallowedTools`,
  `--settings`, `--mcp-config`, `--add-dir` и некоторые другие флаги; их передают снова.

```bash
claude -n billing-cleanup          # name the session at start
claude --resume billing-cleanup    # return to it later
```

## Контекст внутри сессии

- `/clear`: "Start a new conversation with empty context ... To free up context while continuing
  the same conversation, use `/compact` instead."
- `/compact [instructions]`: "Free up context by summarizing the conversation so far", с
  необязательными указаниями, на чём сосредоточить сводку.
- `/context`: "Visualize current context usage". Команда показывает, места она не освобождает.
- `/rewind` возвращает разговор и/или код к прошлой точке или сжимает разговор от выбранного
  сообщения. Точку создаёт каждый промпт, который начинает ход. Про сжатие:
  "Summarize keeps you in the same session and compresses context, like a targeted `/compact`".

Чего `/rewind` не откатывает:

- "Once Claude has edited a file with its file editing tools in your conversation, `/rewind` undoes
  changes that Bash commands make to that file afterward."
- "A file that only Bash commands changed isn't tracked and stays as it is."
- Правки субагентов обычно не попадают в точки сессии: откатываются только файлы, которые Claude уже
  правил в этом разговоре.
- Точки "not a replacement for version control".

## Что переживает сжатие

| Механизм | После сжатия |
|---|---|
| CLAUDE.md в корне проекта и правила без `paths` | заново читаются с диска |
| правила с `paths` и CLAUDE.md подкаталогов | загружаются снова по требованию |
| тексты вызванных навыков | возвращаются в пределах лимита токенов, старые отбрасываются |
| контекст, добавленный хуками раньше | сжимается вместе с разговором |

Что было сказано только в чате, часть истории, и оно сжимается вместе с ней.

## Поверхности

Claude Code работает в терминале, в расширениях IDE, в десктопном приложении и в вебе. "Each surface
connects to the same underlying Claude Code engine, so your repo's CLAUDE.md files, settings, and MCP
servers work across all of them." Мобильное приложение Claude "is a client for Claude Code sessions":
с телефона открывают облачные сессии или сессию на своей машине через Remote Control. Remote Control
подключает приложение Claude к сессии Claude Code, запущенной на вашем компьютере: код и файлы
остаются на машине, а ведёте сессию с телефона. Меню `/config`
это часть терминального интерфейса. В десктопном приложении и на claude.ai/code `/config`
открывает не терминальное меню, а настройки приложения: Settings > Code (в десктопе также
Settings > Claude Code). В чате VS Code такого меню нет: настройки меняют в файле
настроек или в настройках самого VS Code. Облачная сессия читает только часть настроек (урок 1).

## `claude -p`: вывод

Код выхода 0 при успехе и ненулевой при неудаче. Формат задаёт `--output-format`:

- `text` (по умолчанию);
- `json`: результат, ID сессии и метаданные, в том числе стоимость;
- `stream-json`: события по одному JSON-объекту в строке.

"Use `--output-format stream-json` with `--verbose` and `--include-partial-messages` to receive
tokens as they're generated." "A successful `result` message holds any final response text, the
running cost total, and session metadata." Итоговое сообщение `result` и в `json`, и в `stream-json`
содержит поле `session_id`.

```bash
claude -p "Summarize this project" --output-format json | jq -r '.result'
```

С `--json-schema` ответ по схеме лежит в поле `structured_output`, но поля может не быть (например,
если Claude отказался); проверяйте его наличие.

## Инструменты

- `--allowedTools`: "Tools that execute without prompting for permission". Инструменты оно не
  убирает.
- `--tools "Bash,Read"` ограничивает встроенные инструменты этим списком. "The flag doesn't affect
  MCP tools; to deny those too, use `--disallowedTools "mcp__*"`."
- `--disallowedTools` задаёт deny-правила; голое имя инструмента убирает его из контекста.

## Режим и лимиты

- `--permission-mode` "Overrides `defaultMode` from settings files". `dontAsk` отклоняет всё, что
  спросило бы; headless-документация называет его подходящим "for locked-down CI runs".
- `--max-turns` ограничивает число ходов агента, только в print mode; по умолчанию лимита нет.
- `--max-budget-usd` останавливает запуск по оценке расходов, но "Spend can pass the cap".

## Системный промпт

`--append-system-prompt` добавляет текст к промпту по умолчанию. `--system-prompt` заменяет его
целиком, и тогда пропадают и инструкции по инструментам, и инструкции безопасности.

## Что `-p` загружает из непроверенного проекта

"If you omit `--bare`, `claude -p` runs the hooks in a project's `.claude/settings.json` and connects
the MCP servers in its `.mcp.json`, even in a folder you've never trusted." Правила
`permissions.allow` проекта при этом ждут доверия к папке (урок 1). Флаг `--bare` пропускает хуки,
навыки, субагентов, MCP-серверы, auto memory и CLAUDE.md, но читает настройки и правила разрешений;
ему нужен `ANTHROPIC_API_KEY` или `apiKeyHelper`, вход по подписке он не использует.

## GitHub Actions: claude-code-action@v1

- С входом `prompt` шаг работает в режиме автоматизации; без него ждёт упоминания `@claude`.
- `claude_args` принимает любые аргументы CLI, например `--max-turns` или `--allowedTools`.
- Вход `settings` принимает настройки JSON-строкой или путём к файлу.
- Секрет `ANTHROPIC_API_KEY` или `CLAUDE_CODE_OAUTH_TOKEN`.

Переход с beta по документации:

1. `@beta` заменить на `@v1`.
2. Убрать вход `mode`: режим определяется сам.
3. `direct_prompt` заменить на `prompt`.
4. Опции CLI вроде `max_turns` и `model` перенести в `claude_args`; `custom_instructions`
   становится `--append-system-prompt`.

## Ночная задача из начала

Правкам в том же Manual нужно одобрение, и его даёт `--allowedTools "Edit"`: перечисленные
инструменты "execute without prompting for permission". Скрипт запускает задачу с
`--output-format json` и считает её неудачной, если список `permission_denials` не пуст.

## Частые ошибки

- Открывать одну сессию в двух местах вместо `--fork-session`.
- Путать `/clear` и `/compact` или ждать, что `/context` освободит место.
- Ждать, что `/rewind` вернёт файлы, которые менял только Bash.
- Читать в CI только текст и не видеть `permission_denials`.
- Ограничивать инструменты через `--allowedTools`; забывать, что `--tools` не трогает MCP.
- Принимать бюджет за лимит ходов.
- Заменять системный промпт, когда нужно дополнить.
- Запускать `claude -p` в чужом репозитории без `--bare`, думая, что без доверия ничего не загрузится.

## Что в квизе

Квиз: выбрать команду или флаг для сессии, собрать вызов `claude -p` для скрипта и CI и шаг
claude-code-action@v1.
