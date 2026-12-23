# CLAUDE.md, правила и settings.json: что загружается и что побеждает

## Проблема

В монорепозитории команда API записала в `packages/api/CLAUDE.md` правило "API handlers return
typed errors". Разработчик запускает Claude в корне репозитория и просит изменение, которое пока
затронуло только `packages/web/`. Этого правила в контексте нет. CLAUDE.md из каталогов выше и из
каталога запуска загружаются при старте, а CLAUDE.md из подкаталога загружается по требованию:
когда Claude читает, пишет или правит файл в этом подкаталоге.

Гайд относит это к навыку Claude Code Operation: иерархия CLAUDE.md и её приоритеты, settings.json,
работа на разных поверхностях. Урок про три вопроса: что попадает в контекст сессии, какое значение
настройки действует и в какой файл класть инструкцию или настройку.

## Где лежит CLAUDE.md

| Уровень | Файл | Кому |
|---|---|---|
| managed | системный путь, например `/etc/claude-code/CLAUDE.md` в Linux | всем в организации |
| user | `~/.claude/CLAUDE.md` | вам, во всех проектах |
| project | `./CLAUDE.md` или `./.claude/CLAUDE.md` | команде через git |
| local | `./CLAUDE.local.md` | вам, в этом проекте |

Про локальный файл документация пишет: "Add `CLAUDE.local.md` to your `.gitignore` so it isn't
committed".

## Файлы складываются, а не перекрывают друг друга

Документация: "All discovered files are concatenated into context rather than overriding each
other". Порядок такой: от самого верхнего каталога вниз к каталогу запуска, и в каждом каталоге
`CLAUDE.local.md` идёт после `CLAUDE.md`. Уровни читаются от широкого к узкому, поэтому проектная
инструкция стоит в контексте позже пользовательской. Позже не значит сильнее: если две инструкции
противоречат друг другу, "Claude may pick one arbitrarily". Формулировка "проектный CLAUDE.md
перекрывает пользовательский" неверна. Конфликт решается одним способом: убрать противоречие.

## Импорты

Строка `@path` в CLAUDE.md подставляет другой файл. Правила:

- путь считается от файла, в котором стоит импорт, а не от каталога запуска;
- импорты вложенные, максимум четыре перехода;
- внутри `` `...` `` и блоков кода импорт не разбирается: `` `@README.md` `` остаётся текстом.

```markdown
See @README.md for the project overview.
```

Импорт не экономит контекст: "[Imports] help you organize a long file but don't reduce its context
cost, because imported files load together with the CLAUDE.md that imports them".

## Правила в `.claude/rules/`

Каждый `.md` файл в `.claude/rules/` (и в подкаталогах) это правило.

- Без `paths` правило "loaded at launch with the same priority as `.claude/CLAUDE.md`".
- С `paths` правило загружается, когда Claude использует Read, Write или Edit на подходящем файле
  (или читает его через Bash, например `cat`).
- "`paths` is the only field Claude Code reads from a rule": других полей Claude Code не читает.
- Правила из `~/.claude/rules/` действуют во всех ваших проектах и загружаются до проектных.
  "Neither set overrides the other".

```markdown
---
paths:
  - "src/payments/**"
---
Amounts are integers in minor units, never floats.
```

## Контекст не запрещает

"Claude treats CLAUDE.md files and auto memory as context. They aren't enforced configuration."
Для организации документация разводит два случая: стиль и рекомендации идут в managed CLAUDE.md,
а запрет инструментов, команд и путей идёт в `permissions.deny` в managed settings. Запрет на
`terraform apply` это deny-правило, а не строка в CLAUDE.md. Подробнее в уроке 2.

## settings.json: уровни

| Уровень | Файл | Кому |
|---|---|---|
| user | `~/.claude/settings.json` | вам, во всех проектах на этой машине |
| shared project | `.claude/settings.json` | всем, кто клонирует репозиторий (файл коммитят) |
| project local | `.claude/settings.local.json` | вам, в этом проекте; созданный Claude Code файл не попадает в git, созданный вручную добавьте в `.gitignore` сами |
| managed | `managed-settings.json` и другие источники организации | всем, кому их разворачивают |

Пятый файл, `~/.claude.json`, Claude Code пишет сам: аккаунт, конфигурация MCP-серверов, решения о
доверии к папкам. MCP-серверы проекта лежат в `.mcp.json`, хуки задаются ключом `hooks` в
settings.json, плагины это устанавливаемые пакеты из навыков, хуков и другого; всё это урок 4.

Минимум про разрешения: в ключе `permissions` правило `allow` значит "выполнять без вопроса",
`deny` значит "запрещено". Синтаксис правил в уроке 2.

## Какое значение действует

Для обычного (скалярного) ключа побеждает самый высокий уровень, где он задан:

managed > `--settings` (командная строка) > project local > shared project > user.

"Nothing in your own settings files or `--settings` overrides a managed key." Переменные окружения
не уровень этого стека: какой из пары "переменная или ключ" действует, решается для каждой пары
отдельно. Для нескольких ключей безопасности более строгое значение с нижнего уровня действует
даже поверх managed: например, `disableClaudeAiConnectors: true` из любого файла остаётся в силе,
даже если managed задаёт `false`.

| Источник | ключ X | ключ Y |
|---|---|---|
| user | 1 | "a" |
| shared project | 2 | не задан |
| `--settings` | не задан | "b" |
| Итог | 2 | "b" |

## Списки объединяются, deny побеждает

Списки работают иначе: "When you set the same list key, such as `permissions.allow`, in more than
one file, Claude Code combines the lists". Исключения из этого правила составляют несколько ключей
со списками моделей, у них свои правила.

Для разрешений порядок уровней вообще не решает: "If a tool is denied at any level, no other level
can allow it." Пример из документации: deny в пользовательских настройках блокирует allow из
проектных, потому что deny-правила со всех уровней проверяются раньше allow.

## Доверие к папке

Часть закоммиченного ждёт, пока каждый участник доверится папке: правила `permissions.allow`,
`permissions.additionalDirectories`, `extraKnownMarketplaces` (дополнительные маркетплейсы, то есть
каталоги плагинов; они в уроке 4) и большинство значений `env`. А вот
"`deny` and `ask` rules apply right away".

## Облачные сессии

Терминал, расширения VS Code и JetBrains и десктопное приложение на одной машине читают одни и те
же файлы настроек. Облачная сессия работает на другой машине, на свежем клоне репозитория.
Облачную сессию можно запустить отдельно или внутри проекта (Projects, публичная бета: в Claude Code
на вебе и во вкладке Code десктопного приложения): проект
это один координирующий разговор, в котором Claude запускает на каждую задачу отдельную сессию,
тред проекта. Что читается в облаке:

- `~/.claude/settings.json` и `.claude/settings.local.json` там не читаются;
- `managed-settings.json` или MDM-профиль на вашем устройстве туда не доходят, server-managed
  settings организации доходят;
- закоммиченный `.claude/settings.json` "read if the session started with one repository and none
  was added since";
- даже из прочитанного файла в облачной сессии на инфраструктуре Anthropic (как на claude.ai/code)
  не действуют `allow` и `additionalDirectories`: "These need workspace trust, which the session
  starts without" (что такое доверие, в разделе "Доверие к папке" выше). Хуки, `deny` и `ask`
  действуют, кроме сессий, которые загружают файл не целиком, как треды проекта из следующего
  пункта;
- но "in a cloud thread in a project, none of a repository's `.claude/settings.json` permission
  rules, hooks, or `env` apply".

Пример: значение в `env` из `~/.claude/settings.json` в облачную сессию не попадёт. Его задают как
переменную окружения облачного окружения.

## Частые ошибки

- Считать, что проектный CLAUDE.md перекрывает пользовательский.
- Ждать инструкцию из CLAUDE.md подкаталога, пока Claude не трогал файлы в нём.
- Думать, что импорт откладывает загрузку файла.
- Добавлять в правило поля кроме `paths`.
- Писать запрет строкой в CLAUDE.md вместо deny-правила.
- Применять порядок скалярных ключей к спискам и к deny.
- Ждать, что облачная сессия прочитает `~/.claude/settings.json` с ноутбука.

## Что в квизе

Квиз: что окажется в контексте, какое значение настройки действует и в какой файл положить
инструкцию или настройку, включая облачную сессию.
