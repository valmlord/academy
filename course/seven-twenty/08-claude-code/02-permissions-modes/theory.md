# Режимы разрешений и правила permissions

## Проблема

В CLAUDE.md написано: "Never run `npm publish`; releases go through CI". В части сессий Claude
всё равно запускает публикацию. Это не сбой: CLAUDE.md это контекст, модель может решить иначе
(урок 1). Правила permissions работают по-другому: "Permission rules are enforced by Claude Code,
not by the model".

Гайд называет режимы разрешений в навыке Claude Code Operation. Урок про то, как Claude Code решает
судьбу вызова инструмента: правила, режимы, защищённые пути и где ставить запрет, который
исполняется.

## Как проверяются правила

- "Rules are evaluated in order: deny, then ask, then allow. The first match in that order
  determines the outcome, and rule specificity doesn't change the order."
- "An allow rule can't carve an exception out of a deny rule." Пример из документации: deny
  `Bash(aws *)` блокирует и `aws s3 ls`, хотя есть allow `Bash(aws s3 ls)`. Между ask и allow то же
  самое.
- Уровень файла не важен: deny и ask с любого уровня проверяются раньше любого allow (урок 1).
- Ответ "Yes, and don't ask again" на запрос разрешения записывает allow-правило в
  `.claude/settings.local.json`.
- В решении могут участвовать ещё хуки и установленные плагины (урок 4). В квизе, где это важно,
  сказано, что их нет.

## Синтаксис правил

**Bash.** Пробел перед `*` входит в правило. `Bash(git log *)` подходит к `git log` с аргументами и
без, `Bash(git log*)` подходит к любой команде, которая начинается с `git log`, например `git logx`.

**Составные команды.** Команду делят по `&&`, `||`, `;`, `|` и другим разделителям. Чтобы составная
команда прошла без вопроса, каждая часть должна быть разрешена: allow `Bash(make)` не одобряет
`make && make install`, потому что `make install` не совпадает с `make`. Deny и ask срабатывают, если
совпала любая часть.

**Обёртки.** Перед сравнением Claude Code снимает обёртки, например `timeout`, `time`, `nice`,
`nohup`, `stdbuf`, встроенные команды оболочки `command` и `builtin`, а также `noglob` из zsh:
`Bash(npm test *)` подходит и к `timeout 30 npm test`. Запускатели вроде `npx` и `docker exec` не
снимаются. Deny и ask не обращают внимания на любое присваивание `VAR=x` в начале команды:
"`Bash(rm *)` in deny still matches `FOO=bar rm -rf tmp/`". Allow смотрит мимо только "certain
known-safe variables": `Bash(npm test *)` подходит к `NODE_ENV=test npm test`, а с другой
переменной allow может не совпасть.

**Не граница безопасности.** Bash-правило сравнивается с текстом команды, как его написал Claude.
Deny `Bash(rm *)` остановит `rm -rf build/`, но не `/bin/rm -rf build/` и не
`bash -c 'rm -rf build/'`. Документация: такое правило
"isn't a security boundary around the program".

**Read и Edit.** Пути в синтаксисе gitignore: `Read(./.env)`, `Edit(src/**)`. "`Edit` rules apply
to all built-in tools that edit files." Предупреждение документации: "Read and Edit deny rules apply
to Claude's built-in file tools", а в Bash "some commands can still read or change a denied file".
Файл `.claudeignore` "has no effect".

**Прочее.** MCP: `mcp__github__*` (все инструменты сервера `github`). Веб: `WebFetch(domain:example.com)`.

## Режимы

| Mode | What runs without asking | Best for |
|---|---|---|
| `default` | File reads inside your working directories and actions such as starting a subagent | Sensitive work, unfamiliar code |
| `acceptEdits` | Reads, file edits, and the filesystem commands `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp` and `sed`, for paths inside the working directory or `additionalDirectories` | Iterating on code you're reviewing |
| `plan` | Reads, plus classifier-approved commands when auto mode is available | Exploring a codebase before changing it |
| `auto` | Everything, with background safety checks | Long tasks, reducing prompt fatigue |
| `dontAsk` | File reads inside your working directories and pre-approved tools; anything that would prompt is denied, though a mod you installed can still approve some of those calls | Locked-down CI and scripts |
| `bypassPermissions` | Everything, with a few exceptions | Isolated containers and VMs only |

Классификатор в строке `plan` и "background safety checks" в строке `auto` это один механизм
режима `auto`: отдельная модель-классификатор проверяет действие перед запуском и блокирует то, что
считает рискованным. Мод в строке `dontAsk` это плагин, чьи обработчики событий работают внутри
Claude Code и могут одобрить вызов (плагины в уроке 4).

`manual` это другое имя `default`, в интерфейсе режим подписан Manual. `claude --help` показывает
`manual` вместо `default`, и "both values work". Про `plan` не стоит думать,
что он ничего не меняет: "a shell command that runs during planning can change your files".

## Детали режимов

`acceptEdits` без вопроса выполняет:

- правки файлов;
- команды Bash `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp` и `sed`;
- и то и другое только для путей внутри рабочего каталога или `additionalDirectories`.

Остальные команды Bash, кроме набора команд только для чтения, без allow-правила спрашивают.

`dontAsk` никогда не попадает в цикл Shift+Tab, его включают через `--permission-mode dontAsk`. Всё,
что спросило бы, отклоняется; чтения и заранее разрешённые инструменты выполняются.

`bypassPermissions`: "Deny rules block in every mode, including `bypassPermissions`" и "Allow rules
have no effect in `bypassPermissions`". Администратор отключает режим ключом
`permissions.disableBypassPermissionsMode: "disable"`. В Linux и macOS под root или sudo режим не запускается.

## Стартовый режим

Сессия в терминале берёт режим из первого, что задано:

1. флаг `--permission-mode` (или `--dangerously-skip-permissions`);
2. `permissions.defaultMode` в файле настроек;
3. встроенный режим по умолчанию.

Встроенный режим менялся между версиями и зависит от поверхности; проверяйте его в разделе "Which
mode a session starts in" для своей версии.

У `defaultMode` есть ограничение по уровням: "`auto` and `bypassPermissions` don't take effect from
project or local settings, so set them in `~/.claude/settings.json` instead". Если команда закоммитит
`"defaultMode": "auto"` в `.claude/settings.json`, значение не подействует. Работают пользовательский
файл, managed settings или флаг `--permission-mode auto` на одну сессию.

## Защищённые пути

Часть путей хранит состояние репозитория и конфигурацию: `.git`, `.vscode`, `.idea`, `.husky`,
`.claude` (кроме нескольких исключений, например `.claude/worktrees/`), `.mcp.json`, `.gitconfig`,
файлы оболочки вроде `.bashrc` и `.zshrc` и другие. Запись в них по режимам:

| Режим | Запись в защищённый путь |
|---|---|
| `default`, `acceptEdits` | спрашивает |
| `auto` | решает классификатор |
| `dontAsk` | отклоняется |
| `bypassPermissions` | разрешена |

В `plan` правило сложнее, оно описано на странице режимов. Allow-правила тут не помогают:
"`permissions.allow` rules in settings files do not pre-approve protected-path writes". Например,
запись в `.git/hooks/pre-commit` в `dontAsk` будет отклонена, а в `bypassPermissions` пройдёт.

## Запрет, который исполняется

"Claude treats CLAUDE.md files as context, not enforced configuration". Страница permissions о
том же: инструкции в CLAUDE.md "shape what Claude tries to do, but they don't change
these rules". Исполняемый запрет ставят deny-правилом или хуком `PreToolUse` (хуки CLI в уроке 4).
Для `npm publish` из проблемы:

```json
{
  "permissions": {
    "deny": ["Bash(npm publish *)"]
  }
}
```

Правило подходит к `npm publish` с аргументами и без. Но это Bash-правило, и оно
не граница безопасности: оно сравнивается с текстом команды. `/usr/bin/npm publish` или
`npm run release`, если скрипт `release` сам вызывает публикацию, оно не остановит. Проверить
полный текст команды своей логикой можно хуком `PreToolUse`; ограничения файлов и сети, которые не
зависят от текста команды, даёт песочница.

## Частые ошибки

- Ждать, что узкое allow перевесит широкое deny или ask.
- Считать, что `bypassPermissions` отключает deny или что allow в нём что-то меняет.
- Коммитить `"defaultMode": "auto"` или `"bypassPermissions"` в проектный файл.
- Считать deny `Bash(rm *)` границей безопасности.
- Перечислять пути в `.claudeignore`.
- Ждать, что allow-правило снимет вопрос на защищённом пути.
- Считать, что `plan` ничего не меняет.
- Ставить запрет строкой в CLAUDE.md.

## Что в квизе

Квиз: подобрать режим по назначению, предсказать исход вызова по правилам, режиму и защищённым
путям и выбрать механизм, который запрет исполняет.
