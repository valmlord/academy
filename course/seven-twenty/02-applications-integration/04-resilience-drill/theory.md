# Ошибки API, повторы и приём файлов

## Проблема

Конвейер делает краткие пересказы расшифровок подкастов. За неделю две жалобы:

1. В базе лежат "пересказы", которые на деле отказ модели отвечать.
2. Дежурного будят как при аварии API на каждый ответ 529 `overloaded_error`.

Обёртка вокруг вызова была такой (клиент создан с `max_retries=0`):

```python
try:
    response = client.messages.create(**request)
    store_summary(response.content[0].text)
except anthropic.APIStatusError as err:
    page_oncall(f"Claude API outage: {err.status_code}")
```

Первая ошибка: `refusal` это не исключение. Stop reasons and fallback: "Safety classifiers return
this stop reason as a normal HTTP 200 response, not an error." Код не смотрел на `stop_reason` и
сохранил отказ как результат. Документированное действие: прочитать `stop_details` и повторить на запасной
модели.

Вторая ошибка: 529 значит "The API is temporarily overloaded", и это бывает при высокой нагрузке
на всех пользователей. Это повод подождать и повторить с backoff, а не авария.

Исправленный разбор:

```python
response = client.messages.create(**request)
if response.stop_reason == "end_turn":
    store_summary(response.content[0].text)
elif response.stop_reason == "refusal":
    retry_on_fallback_model(request, response.stop_details)
else:
    mark_incomplete(response)
```

А для ошибок с кодом причины, например исчерпанного месячного потолка расходов тарифа, решение
другое:

```python
error = error_object(err)  # the "error" object from the response body
if error.get("details", {}).get("error_code") == "enforced_spend_limit_reached":
    alert_ops("monthly tier spend cap reached")  # no retry: it keeps failing until access resumes
```

Урок служит навыку домена 2 по гайду: Integration Resilience. В квизе есть и смешанные пункты по
всему домену 2.

## Таблица ошибок

| Статус | `error.type` | Повторять? |
|---|---|---|
| 400 | `invalid_request_error` | нет, исправить запрос |
| 401 | `authentication_error` | нет |
| 402 | `billing_error` | нет |
| 403 | `permission_error` | нет |
| 404 | `not_found_error` | нет |
| 409 | `conflict_error` | SDK повторяет; документация: устранить конфликт и повторить |
| 413 | `request_too_large` | нет |
| 429 | `rate_limit_error` | да, с учётом `retry-after`; месячный потолок тарифа (`enforced_spend_limit_reached`) нет |
| 500 | `api_error` | да, если нет `x-should-retry: false` |
| 504 | `timeout_error` | да; для долгих запросов поток или Batches |
| 529 | `overloaded_error` | да, с backoff |

400 приходит и на неподдерживаемое в запросе: например, ключевое слово схемы, которого
structured outputs не поддерживает. Structured outputs schema rules: "These features return a 400
error with details:", и в списке "Numerical constraints (such as `minimum`, `maximum`,
`multipleOf`)". Повтор такого запроса даёт ту же ошибку. На 5.5 и ранее большинство ключевых слов
не из JSON Schema (например `nullable` из OpenAPI) принимается: "Don't rely on them, because later
models return an error."

## Повторы в SDK и лимиты

- По умолчанию SDK повторяет запрос до двух раз (всего три попытки). `max_retries=0` выключает
  повторы.
- Если в ответе есть заголовок `x-should-retry`, SDK следует ему. Иначе повторяет ошибки соединения,
  тайм-ауты и статусы 408, 409, 429 и 500+.
- Если есть `retry-after`, SDK ждёт столько, сколько в нём сказано, иначе backoff от 0.5 до 8 секунд.
- Без SDK то же делает ваш код: учитывает `x-should-retry` и `retry-after`, делает backoff и
  ограничивает число повторов.

Лимиты частоты (RPM, ITPM, OTPM) устроены как token bucket: ёмкость "is continuously replenished up
to your maximum limit, rather than being reset at fixed intervals". Правило для 429 со страницы Rate
limits: "When the response has a `retry-after` header, wait that many seconds before retrying."

## Коды причин и классы SDK

Внутри типа ошибки причину уточняет `error.details.error_code`:

- `enforced_spend_limit_reached`: 429 без `retry-after`; "Retrying, including the SDK's automatic
  retries, fails until access resumes". Нужен алерт, а не повтор.
- `ramp_limit_exceeded`: 429 после резкого роста нагрузки.
- `schema_compilation_rate_limit_exceeded`: 429, организация исчерпала свою долю времени на
  компиляцию JSON-схем вывода; "Retry later, or send fewer different schemas." На Amazon Bedrock и
  Google Cloud (Google managed) этот случай даёт 529.

Лимит расходов, который вы задали сами (организации или workspace), даёт не 429, а 400
`invalid_request_error` с сообщением "You have reached your specified API usage limits" (для
workspace "You have reached your specified workspace API usage limits"). 429 с
`enforced_spend_limit_reached` это месячный потолок расходов тарифа. Исключение: лимиты на
workspace Claude Code могут вернуть 429.

"If an error has no code or has a code that you don't recognize, handle it by its `type` or HTTP
status."

Классы Python SDK: 400 `BadRequestError`, 401 `AuthenticationError`, 403 `PermissionDeniedError`,
404 `NotFoundError`, 409 `ConflictError`, 413 `ContentTooLargeError`, 422 `UnprocessableEntityError`,
429 `RateLimitError`, 504 `GatewayTimeoutError`, 529 `OverloadedError`, любой 5xx
`InternalServerError`, тайм-аут клиента `APITimeoutError`, сбой соединения `APIConnectionError`.

Две ловушки:

- Классы вложены: `RateLimitError` ловит и `EnforcedSpendLimitReachedError`. Узкий класс
  перехватывают раньше широкого.
- "A 503 with `overloaded_error` counts as a 5xx, not as a 529." Класс выбирается по статусу, а
  перегрузку надёжнее узнавать по `error.type`. То же для ошибки внутри потока (урок 2): там статус
  200 или его нет.

## Тайм-ауты

В Python SDK по умолчанию запрос без потока прерывается через 10 минут, а начавшийся поток через
5 минут без данных. Он же бросает `ValueError` ещё до отправки, если запрос без потока, по его оценке,
займёт больше примерно 10 минут. Страница ошибок: "Consider using the streaming Messages API or
Message Batches API for long-running requests, especially those over 10 minutes."

## stop_reason это не ошибка

`max_tokens` и `model_context_window_exceeded` детерминированы: тот же запрос упрётся в тот же
предел. Документация: "Raise `max_tokens` or continue the response." `refusal` обрабатывают
повтором на запасной модели (Refusals and fallback). Ни одно из них не лечится backoff.

## Приём файлов

Files API вышел из beta и не требует заголовка. До 2026-08-19 нужен был заголовок
`files-api-2025-04-14`; запросы с ним продолжают работать.

| Тип | Блок |
|---|---|
| `application/pdf`, `text/plain` | `document` |
| `image/jpeg`, `image/png`, `image/gif`, `image/webp` | `image` |
| наборы данных и прочее | `container_upload` (code execution) |

- .docx и .xlsx: "convert the files to plain text"; "For .docx files containing images, convert
  them to PDF format first".
- .csv и .md: вставить текстом в запрос или загрузить "with an explicit `text/plain` content type".
- Ошибки Files API: 404 (файла нет или нет доступа), 400 "Invalid file type" (например, изображение в
  блоке `document`), 400 превышение окна контекста, 400 недопустимое имя файла, 413 файл больше
  500 MB, 400 при скачивании загруженного вами файла (скачать можно только файлы от skills и code
  execution), 400 при исчерпании хранилища организации (1 TB).

Где есть Files API: Claude API, Claude Platform on AWS, Claude Models on Google Cloud (Anthropic
managed), Microsoft Foundry (hosted on Anthropic). Где нет: Amazon Bedrock и Google Cloud (Google
managed); там изображения передают только в base64, а URL-источники не поддерживаются на Bedrock.

## Частые ошибки

- Повторять всё подряд одинаково, включая 400, свой лимит расходов и потолок тарифа.
- Считать `refusal` или `max_tokens` временным сбоем.
- Узнавать перегрузку по одному статусу.
- Повторять долгий запрос без потока вместо перехода на поток или Batches.
- Отправлять .docx или .csv как есть, а `file_id` на платформу без Files API.

## Что в квизе

Квиз `resilience-drill-quiz`: классы ошибок, повторы, тайм-ауты, коды причин, приём файлов и
смешанные пункты домена 2.
