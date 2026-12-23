# Поверхности, граница приложения и конфигурация

## Проблема

Команда делает генератор release notes: бэкенд на API, задача Claude Code в CI, внутренний плагин.
Два странных эффекта:

1. В `CLAUDE.md` репозитория есть строка "never edit CHANGELOG.md by hand". Обычно Claude её
   соблюдает, но время от времени всё же правит `CHANGELOG.md` напрямую.
2. У одного разработчика результаты стабильно отличаются от результатов коллег, хотя у всех один и
   тот же закоммиченный `settings.json` с ключом `model`.

Первое объясняет страница How Claude remembers your project. `CLAUDE.md` и auto memory это контекст:
"They aren't enforced configuration. To block an action regardless of what Claude decides, use a
PreToolUse hook". Строка в `CLAUDE.md` повышает шанс, что правило соблюдут, но не гарантирует
этого. Запрет, который должен выполняться всегда, исполняет код: хук `PreToolUse`.

Второе объясняет страница Settings: переменные окружения не уровень в иерархии файлов, и
"`ANTHROPIC_MODEL` exported in your shell applies over the `model` key from any file". У этого
разработчика в профиле shell остался `export ANTHROPIC_MODEL=...` со старых экспериментов.
Порядок выбора модели в Claude Code: `/model`, затем `--model`, затем `ANTHROPIC_MODEL`, затем ключ
`model` из настроек, затем `ANTHROPIC_DEFAULT_MODEL`. Исправление: убрать переменную из shell,
чтобы работал закоммиченный ключ.

Урок служит двум навыкам домена 2 по гайду: Application Boundary and Surface Behavior и
Configuration and SDLC Integration.

## Поверхности

Claude доступен в claude.ai и приложениях, через API и в Claude Code. Поведение различается:

- **claude.ai и приложения** добавляют свой системный промпт в начало каждого разговора, и Anthropic
  его периодически обновляет. Страница System prompts release notes: "These updates do not apply to
  the Claude API." Системный промпт claude.ai и приложений в API не действует.
- **API** stateless: историю и системный промпт присылает ваше приложение (урок 1). Но и API
  добавляет системные промпты от себя, например для инструментов и structured outputs. Tool use
  overview: "When you use `tools`, the API also automatically includes a special system prompt for
  the model that enables tool use." Structured outputs: "When using structured outputs, Claude
  automatically receives an additional system prompt explaining the expected output format." Эти
  промпты оплачиваются входными токенами.
- **Claude Code** читает `CLAUDE.md`, файлы настроек и `.mcp.json` проекта.

## Что пересекает границу приложения

- **Вызов из браузера.** Для некоторых организаций запрос из браузера получает 401 "CORS requests
  are not allowed for this Organization". Документация: "send the request from your own back end".
- **Файлы.** "Files are not scoped to an end user, conversation, or session. Any API key with access
  to a workspace can access any files uploaded to that workspace". Значит, `file_id` от клиента не
  принимают; связь "клиент - файл" хранит ваш сервер, а для нескольких арендаторов документация
  советует workspace на арендатора.
- **Кэш промпта.** Изоляция всегда по организации; по workspace на Claude API, Claude Platform on
  AWS и Microsoft Foundry (страница называет эти три).
- **Чужой контент.** Документ, письмо или результат инструмента может нести инструкции против вас
  (косвенная инъекция). Защиту разбирает модуль 07.
- **Облачные платформы.** На Amazon Bedrock нет Files API, URL-источников, серверных инструментов,
  Skills, MCP connector, Message Batches, Models API и серверного fallback. Код, рассчитанный на
  Claude API, при переезде на Bedrock надо проверять по этому списку.

## Конфигурация Claude Code

Области настроек, от старшей к младшей:

1. managed settings;
2. `--settings` в командной строке;
3. локальный файл проекта `settings.local.json`;
4. общий файл проекта `settings.json` (коммитится);
5. пользовательский `settings.json` в домашней папке.

Ключи-списки, например `permissions.allow`, объединяются по всем файлам. Локальный файл проекта
не попадает в git, поэтому его видит только эта машина.

Где что работает:

- локальные сессии CLI, Desktop и расширений IDE читают одни и те же файлы настроек, `CLAUDE.md` и
  `.mcp.json`;
- облачная сессия и коллеги видят только то, что закоммичено;
- файлы `CLAUDE.md` (managed, пользовательский, проектный, `CLAUDE.local.md`) склеиваются в
  контекст, а не перекрывают друг друга.

## Запуск в CI

- `claude -p` без `--bare` запускает хуки проекта и серверы из `.mcp.json` "even in a folder you've
  never trusted".
- `--bare` пропускает "hooks, skills, custom commands, subagents, MCP servers, auto memory, and
  CLAUDE.md". Критерии ревью тогда надо передать другим путём, например в промпте.
- GitHub Action без `--model` в `claude_args`: "Without this argument, Claude Code uses the
  default model for your account type and for the version that the action installs. That version
  can be older than the latest release".

## Закрепление модели

- **API.** "Each Claude model ID identifies a pinned version of the model." С Claude 4.6 ID без
  даты (`claude-opus-5-5`), и они не "evergreen": веса и конфигурация существующего ID не
  меняются. Если поведение на прежнем ID всё же сдвинулось, вероятная причина в обновлении
  обслуживающей инфраструктуры.
- **До 4.6** ID были с датой (`claude-haiku-4-5-20251001`), а алиасы моделей 4.5 на Claude API
  указывали на последний снимок.
- **Claude Code.** Алиасы `opus`, `sonnet`, `haiku`, `fable` плавают. Model configuration:
  "Aliases update over time. To pin a model version, use its full name, such as `claude-opus-5-5`,
  or set the alias's environment variable, such as `ANTHROPIC_DEFAULT_OPUS_MODEL`." Это не
  `ANTHROPIC_DEFAULT_MODEL` из порядка выбора выше: та задаёт стартовую модель сессии, а
  `ANTHROPIC_DEFAULT_OPUS_MODEL` задаёт, во что раскрывается алиас `opus` (для остальных алиасов
  есть свои `ANTHROPIC_DEFAULT_SONNET_MODEL` и так далее). Сейчас `haiku` это Haiku 5.5 на
  Anthropic API и Haiku 4.5 на Bedrock и других облачных провайдерах. В CLI курса (2.1.311)
  расходится и `sonnet`: Sonnet 5.5 на Anthropic API, Sonnet 4.5 на Bedrock Invoke API. Для
  сторонних провайдеров версии моделей закрепляют до раскатки Claude Code.

## Зависимости плагинов

В `plugin.json` плагина есть массив `dependencies`. Запись это имя (любая версия) или объект с
semver-диапазоном (`~2.1.0`, `^2.0`, `>=1.4`, `=2.1.0`).

- "Without a version constraint, your plugin accepts any new release of a dependency."
- Диапазон разрешается в старший тег релиза, который ему удовлетворяет.
- Два плагина с непересекающимися диапазонами одной зависимости (`~2.1` и `~3.0`) дают ошибку "has
  conflicting version requirements".
- `=2.1.0` замораживает версию и отключает автообновление.

## Версии промпта и агента

Отдельной страницы про "prompt versioning" у Anthropic нет. Документированный механизм есть в
Managed Agents (beta, заголовок `managed-agents-2026-04-01`): агент это "a reusable, versioned
configuration" (модель, системный промпт, инструменты, MCP-серверы, skills).

- `version` начинается с 1 и растёт с каждым изменением агента.
- Сессия, созданная с ID агента строкой, получает последнюю версию.
- Чтобы закрепить сессию за версией, передают объект с ID и версией. Так продакшен остаётся на
  проверенной версии, а новая раскатывается отдельно.
- `version` в запросе на обновление агента это проверка конкурентного изменения (409 при
  несовпадении), а не закрепление. `version` необязателен; без него побеждает последняя запись.

Хранить промпты в git и прогонять регрессионный eval перед релизом это общая инженерная практика,
не правило вендора.

## Частые ошибки

- Считать строку в `CLAUDE.md` или auto memory гарантией.
- Держать общие правила в `settings.local.json`.
- Забыть про `ANTHROPIC_MODEL` в shell или про плавающий алиас в CI.
- Вызывать API прямо из браузера.
- Принимать `file_id` от клиента.

## Что в квизе

Квиз `surfaces-config-quiz`: поверхности, граница приложения, области настроек, CI, закрепление
модели, зависимости плагинов и версии агентов в пунктах экзамена.
