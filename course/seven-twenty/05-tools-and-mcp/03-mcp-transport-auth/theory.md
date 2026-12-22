# Транспорт и аутентификация MCP

## Проблема

Команда документации написала MCP-сервер внутренней вики на stdio. Он работает на ноутбуке
автора: Claude Code запускает его как дочерний процесс, токен вики лежит в переменной окружения.
Теперь сервер нужен всей компании, а ещё агенту на Messages API, который отвечает сотрудникам в
чате. Скопировать конфигурацию на чужие ноутбуки не выйдет: нужен другой транспорт, другая
аутентификация и другая конфигурация у каждого клиента.

Урок закрывает вторую половину навыка домена 8 по гайду Developer, MCP Server Development and
Integration: выбор транспорта (stdio или HTTP), аутентификация, развёртывание и подключение.

## Два транспорта

**stdio.** Клиент запускает сервер локальным процессом и говорит с ним через stdin и stdout (урок
2). Сервер живёт на той же машине, что и клиент, и видит её файлы и переменные окружения.
Подходит для инструментов одного разработчика: локальный репозиторий, локальная база, CLI.

**Streamable HTTP.** Сервер работает как отдельный процесс и обслуживает многих клиентов через один
HTTP endpoint, который принимает POST. По спецификации 2026-07-28 каждое сообщение клиента идёт
новым HTTP POST, а ответ приходит JSON-объектом или потоком SSE; клиент перечисляет оба типа в
`Accept`. Подходит для общего сервиса: одна установка, много пользователей, свой цикл
развёртывания.

Старый транспорт HTTP+SSE (ревизия 2024-11-05) помечен deprecated. Claude Code тоже называет SSE
устаревшим: "The SSE (Server-Sent Events) transport is deprecated", а для удалённых серверов
рекомендует HTTP.

Требования безопасности к HTTP-серверу из той же спецификации:

- сервер "MUST validate the `Origin` header on all incoming connections to prevent DNS rebinding
  attacks";
- локальному серверу следует слушать только `127.0.0.1`, а не все интерфейсы `0.0.0.0`;
- серверу следует (SHOULD) реализовать аутентификацию.

## Аутентификация: зависит от транспорта

Спецификация Authorization начинает с разделения. Авторизация в MCP необязательна ("OPTIONAL").
Если она есть, то:

- реализациям на HTTP следует (SHOULD) соответствовать спецификации авторизации MCP;
- реализациям на stdio не следует (SHOULD NOT) ей следовать, они "instead retrieve credentials
  from the environment".

Для сервера вики на ноутбуке это значит: токен вики в переменной окружения процесса правильный
выбор, OAuth для stdio не нужен.

Для HTTP спецификация строит авторизацию на OAuth 2.1:

- MCP-сервер играет роль "OAuth 2.1 resource server": он принимает токены доступа, но не выдаёт их.
  Токены выдаёт отдельный authorization server (это может быть корпоративный провайдер входа).
- Сервер обязан реализовать OAuth 2.0 Protected Resource Metadata (RFC 9728), чтобы клиент узнал,
  какой authorization server выдаёт токены для него. Указать адрес метаданных можно одним из двух
  способов: в заголовке `WWW-Authenticate` ответа `401 Unauthorized` (параметр `resource_metadata`)
  или по well-known URI.
- Клиент получает токен по OAuth с PKCE и обязан передать параметр `resource` (RFC 8707) "in both
  authorization requests and token requests". Так токен привязан к конкретному MCP-серверу.
- Токен идёт в заголовке `Authorization: Bearer ...` в каждом HTTP-запросе; "Access tokens MUST NOT
  be included in the URI query string".

Две проверки на стороне сервера, о которых чаще всего спрашивают:

- "MCP servers MUST validate that access tokens were issued specifically for them as the intended
  audience". Токен, выданный для другого сервиса, сервер отклоняет.
- "MCP servers MUST NOT accept or transit any other tokens". Если сервер вики сам ходит в API вики,
  он получает для этого отдельный токен и не пересылает дальше токен клиента.

Невалидный или просроченный токен получает HTTP 401.

## Подключение к Claude Code

Claude Code поддерживает оба транспорта: stdio-серверы "run as local processes", HTTP-серверы
рекомендованы для удалённых. Где хранится конфигурация, решает область (scope):

| Область | Где хранится | Кто видит |
|---|---|---|
| local (по умолчанию) | `~/.claude.json`, под путём текущего проекта | вы, в этом проекте |
| project | `.mcp.json` в корне проекта | все, кто работает с репозиторием |
| user | `~/.claude.json` | вы, во всех проектах |

Сервер вики, нужный всей команде в одном репозитории, кладут в `.mcp.json` проекта: файл
коммитится, и коллеги получают тот же сервер. Свой экспериментальный сервер держат в local.
Секреты в `.mcp.json` не пишут; для stdio они приходят из окружения.

Детали, которые встречаются в вопросах (страница Claude Code MCP):

- инструменты MCP видны модели под именем вида `mcp__<server>__<tool>`;
- Claude Code "displays a warning when any MCP tool output exceeds a fixed 10,000 tokens", а
  потолок по умолчанию 25,000 токенов, меняется переменной `MAX_MCP_OUTPUT_TOKENS`;
- tool search включён по умолчанию: инструменты MCP откладываются и подгружаются по запросу.

Отсюда практичный вывод для урока 1: сервер вики, который возвращает страницу целиком, упрётся в
лимит. Лучше вернуть заголовок, ссылку и нужный фрагмент.

## Подключение к Messages API

MCP connector позволяет Messages API самому ходить в удалённый MCP-сервер, без клиента MCP в
вашем коде. Запрос несёт бета-заголовок `anthropic-beta: mcp-client-2025-11-20`, массив
`mcp_servers` с `type: "url"`, `url`, `name` и необязательным `authorization_token`, и
`mcp_toolset` в `tools`, чьё поле `mcp_server_name` совпадает с именем сервера из `mcp_servers`.

Ограничения со страницы MCP connector:

- "only tool calls are currently supported": prompts и resources через connector не идут;
- "The server must be publicly exposed through HTTP (supports both Streamable HTTP and SSE
  transports). Local STDIO servers cannot be connected directly";
- `url` должен начинаться с `https://`;
- OAuth делаете вы: "API consumers are expected to handle the OAuth flow and obtain the access
  token prior to making the API call, and to refresh the token as needed";
- "The MCP connector is not covered by ZDR arrangements."

Для агента в чате это значит: сервер вики развёрнут по HTTPS с публичным адресом, приложение само
получает и обновляет токен и передаёт его в `authorization_token`. Если сервер должен остаться во
внутренней сети, connector не подходит. Та же страница описывает другой путь: приложение само
держит соединение с сервером через MCP SDK, а клиентские помощники Anthropic SDK переводят типы
MCP в типы Claude API. Его советуют, когда нужны локальные серверы, prompts, resources или больше
контроля над соединением.

## Частые ошибки

- OAuth для stdio-сервера вместо учётных данных из окружения.
- Токен в query string или токен, принятый без проверки аудитории.
- Пересылка токена клиента в API за сервером.
- HTTP-сервер на `0.0.0.0` без проверки `Origin`.
- Командный сервер в local scope, а потом "у коллег не работает".
- MCP connector к stdio-серверу или к серверу во внутренней сети.
- Ожидание, что connector отдаст resources или prompts.
- Ожидание, что Anthropic сама пройдёт OAuth за вас.

## Что в квизе

Шесть пунктов: выбор транспорта, аутентификация для stdio и для HTTP, проверка аудитории токена,
область конфигурации в Claude Code и ограничения MCP connector.
