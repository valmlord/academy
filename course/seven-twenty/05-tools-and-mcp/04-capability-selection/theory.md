# Встроенные инструменты, custom tools, Skills или MCP

## Проблема

В компании три приложения на Claude: бот поддержки на Messages API, внутренний агент аналитиков и
Claude Code у разработчиков. Каждой команде понадобился поиск задач в Jira, и каждая написала свой
custom tool `jira_lookup`. Через полгода Jira меняет API. Теперь три команды правят три копии, и
одна из них ещё и забыла, как в Jira принято оформлять баг.

Урок служит навыку домена 8 по гайду Developer: оценить встроенные инструменты, custom tools,
Skills и MCP-серверы для задачи по тому, "where the capability must live, who maintains it, and how
Claude discovers and invokes it".

## Четыре варианта

**Встроенные инструменты Anthropic.** Tool use overview делит их на два вида. Server tools
(`web_search`, `web_fetch`, `code_execution`, `tool_search`) выполняются на инфраструктуре
Anthropic, без кода обработчика у вас. Инструменты со схемой Anthropic (`bash`, `text_editor`)
модель знает по обучению: "Anthropic publishes the schema and trains Claude on it. Your application
still runs each call". Плюс: готово и поддерживается Anthropic. Минус: вашей внутренней системы
среди них нет. Поиск в вебе имеет цену сверх токенов: по странице Pricing, "$10 USD per 1,000
searches"; web fetch стоит только токены.

**Custom tool.** Ваш client tool: схема в запросе, обработчик в вашем приложении (урок 1). Живёт в
одном приложении, поддерживает команда этого приложения, Claude видит его в `tools` каждого
запроса. Хорош для логики, которая нужна одному приложению и связана с его данными.

**MCP-сервер.** Возможность вынесена в отдельный процесс или сервис со стандартным протоколом.
Extend Claude Code: "MCP connects Claude to external services". Один сервер Jira подключают и Claude
Code, и приложение на Messages API (через MCP connector, если сервер публичный и
нужны только инструменты, урок 3). Поддерживает команда, которой принадлежит интеграция. Claude
видит инструменты сервера; в Claude Code по умолчанию только имена, а полные схемы по запросу.

**Skill.** Папка с `SKILL.md`, инструкциями, скриптами и ресурсами. Это знание и процедура, а не
соединение: "Skills extend what Claude knows, including how to use those services effectively".
Claude находит Skill по описанию: "The `description` is what Claude matches your request against
when determining whether to trigger the Skill".

## Как Skills попадают в контекст

Agent Skills overview описывает три уровня загрузки:

| Уровень | Когда загружается | Сколько |
|---|---|---|
| 1. Метаданные (`name`, `description`) | всегда, при старте | около 100 токенов на Skill |
| 2. Тело `SKILL.md` | когда Skill сработал | меньше 5k токенов |
| 3. Файлы и скрипты | по мере надобности | скрипт выполняется через bash, в контекст попадает только его вывод |

Поэтому можно держать много Skills почти бесплатно. Для сравнения, страница Extend Claude Code
даёт стоимость в контексте так: Skills это "Descriptions at start, full content when used", MCP это
"Tool names; full schemas on demand".

Ограничения Skills, которые меняют выбор:

- На Messages API Skill работает через code execution tool, и там "No network access: Skills cannot
  make external API calls or access the internet", а пакеты во время выполнения ставить нельзя. В
  Claude Code у Skills полный доступ к сети.
- "Custom Skills do not sync across surfaces": Skill, загруженный в API, не появится в Claude Code
  сам собой. На API загруженный Skill доступен всему workspace; в Claude Code Skills лежат в
  `~/.claude/skills/` или `.claude/skills/` проекта.

Отсюда: Skill не заменяет соединение с Jira на API, потому что из песочницы нет сети.

## Сочетания

Варианты не исключают друг друга. Extend Claude Code описывает сочетание MCP и Skill прямо: "MCP
provides the connection; a skill teaches Claude how to use it well". Сервер Jira даёт инструменты
`search_issues` и `create_issue`; Skill объясняет, какие поля обязательны у бага в вашей компании,
как ставить метки и когда эскалировать.

Та же страница подсказывает сигнал для MCP: если вы постоянно копируете данные из вкладки браузера,
которую Claude не видит, подключите эту систему как MCP-сервер.

## Три вопроса для выбора

1. **Где должна жить возможность?** Нужна одному приложению: custom tool. Нужна нескольким
   приложениям и продуктам: MCP-сервер. Это не соединение, а знание или процедура: Skill. Нужна
   общая возможность вроде поиска в вебе: встроенный инструмент.
2. **Кто её поддерживает?** Anthropic (встроенный), команда приложения (custom tool), владелец
   интеграции (MCP-сервер, одна копия на всех), авторы процесса (Skill).
3. **Как Claude её находит и вызывает?** Custom tool и встроенный инструмент лежат в `tools`
   запроса. Инструменты MCP приходят от сервера через `tools/list` и вызываются через клиента MCP.
   Skill срабатывает, когда задача совпала с его описанием, и загружается по уровням.

Для истории с Jira ответ такой: один MCP-сервер Jira, который поддерживает команда интеграций;
три приложения подключают его вместо своих копий; правила оформления задач уходят в Skill или в
описания инструментов сервера.

## Ещё одно различие: просьба и принуждение

Skill и CLAUDE.md дают Claude инструкции, но не гарантии. Extend Claude Code: инструкция вроде
"never edit `.env`" в CLAUDE.md или Skill "is a request, not a guarantee. A `PreToolUse` hook that
blocks the edit is enforcement." Если требование должно выполняться всегда, это хук или проверка в
обработчике инструмента, а не текст.

## Частые ошибки

- Копия одного и того же custom tool в каждом приложении.
- Skill вместо соединения там, где Skill на API не имеет сети.
- MCP-сервер ради процедуры, которая не требует внешней системы, а нужна как инструкция.
- Ожидание, что Skill из API сам появится в Claude Code.
- Свой веб-поиск, когда подходит встроенный `web_search`, или наоборот: встроенный инструмент там,
  где нужен доступ к внутренней сети.
- Правило безопасности только в Skill.

## Что в квизе

Восемь сценариев: где должна жить возможность, кто её поддерживает и как Claude её находит, плюс
стоимость в контексте, ограничения Skills на API и сочетание Skill с MCP.
