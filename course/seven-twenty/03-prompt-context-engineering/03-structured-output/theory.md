# Структурированный вывод и защитный разбор

## Проблема

Сервис учёта расходов на Python SDK извлекает из чеков JSON: продавец, дата, сумма, позиции. В
модели Pydantic у поля продавца стоит ограничение длины 40 символов. Часть чеков падает: `parse()`
бросает ошибку валидации, и всегда на чеках, где название продавца длиннее 40 символов.

Что произошло. API принимает `maxLength`, но не обеспечивает его: схема, отправленная напрямую,
прошла бы без ошибки, и ограничение молча ни на что бы не влияло. Поэтому SDK преобразует схему
перед отправкой: убирает `maxLength` из схемы, которую отправляет, дописывает его в описание поля
для модели и добавляет `additionalProperties: false`. Модель видит "не длиннее 40" как подсказку,
но грамматика этого не гарантирует. После ответа SDK сам проверяет длину: он сверяет результат
"against your original schema and all its constraints, if the helper validates responses". Длинное
название проходит генерацию и падает на этой проверке.

Исправление: решить, что делать с длинным названием, и сделать это веткой кода, а не падением.
Например, ловить ошибку валидации и отправлять такой чек на ручную проверку, или убрать ограничение
из схемы и обрезать название при записи в базу. Главное: ограничение, которого нет в грамматике,
держит код.

Урок служит навыку домена 6 по гайду: Structured Output and Defensive Parsing.

## Два механизма

- **JSON outputs**: `output_config.format` с `type: "json_schema"`; текст ответа соответствует
  схеме.
- **Strict tool use**: `"strict": true` в определении инструмента. Когда `stop_reason` равен
  `tool_use`, "Tool `input` strictly follows the `input_schema`" и "Tool `name` is always valid".
  Без `strict` модель может прислать значение не того типа. На Opus 5.6 и Sonnet 5.6 вызов, не
  совпавший со схемой, может просто не попасть в ответ (вызовов меньше, чем ждали, без ошибки) или
  ответ останавливается с `schema_enforcement_failed`: "Discard such a response, and don't run its
  calls."

Схема JSON outputs "applies only to Claude's direct output, not to tool calls, tool results, or
thinking"; для входов инструментов нужен `strict`.

## Что схема поддерживает

Поддерживается: базовые типы, `enum` и `const`, `anyOf` и `allOf` (с исключениями), `$ref` и
`$defs`, `default`, `required`, `additionalProperties: false`, `pattern`, форматы строк
(date-time, date, email, uri, uuid и другие), `minItems` 0 или 1.

Дают 400, если схему отправить как есть: рекурсивные схемы, `oneOf`, `not`, числовые ограничения
(`minimum`, `maximum`, `multipleOf`), внешние `$ref` и другие пункты списка "These features return
a 400 error with details". На Opus 5.6 и Sonnet 5.6 400 дают и большинство ключевых слов не из
JSON Schema, например `nullable` из OpenAPI; модели 5.5 и ранее их принимают ("Don't rely on them,
because later models return an error").

`minLength` и `maxLength` отдельный случай: ошибки нет, но и гарантии нет. "The API accepts
`minLength` and `maxLength` but doesn't enforce them, so check string lengths in your own code."

Схему перед генерацией компилируют. На Opus 5.6 и Sonnet 5.6 компиляция "happens after any change
to the schema, including a `description`, and it can happen again with the same schema", и может
вернуть 529 `overloaded_error`. На любой модели она может дать 429 с кодом
`schema_compilation_rate_limit_exceeded`. На моделях 5.5 и ранее скомпилированная грамматика
кэшируется на 24 часа с последнего использования, а правка только `description` кэш не сбрасывает.

## Хелперы SDK

| Хелпер | Преобразует схему | Проверяет ответ |
|---|---|---|
| Python `client.messages.parse()` с моделью Pydantic | да | да, по исходной схеме |
| TypeScript `zodOutputFormat()` | да | да, по исходной схеме |
| TypeScript `jsonSchemaOutputFormat()` | да, по умолчанию как `zodOutputFormat()` | нет: "doesn't validate the response" |

С `{ transform: false }` `jsonSchemaOutputFormat()` отправляет схему без изменений, и
неподдерживаемое ограничение вроде `minimum` даёт 400.

Python SDK v1.0 и новее: словарь в `output_format={...}` бросает `TypeError`; модель Pydantic,
переданная в `parse()`, работает. До выхода structured outputs из beta параметр назывался
`output_format`; теперь схему передают в `output_config.format`.

## Где схема всё равно ломается

Правило со страницы Troubleshooting: "Parse JSON output only when `stop_reason` is `end_turn`, and
a strict tool's input only when it's `tool_use`. With any other stop reason, the output might not
match your schema." Чаще всего это такие случаи:

- `stop_reason: "refusal"`: "The output might not match your schema, because the refusal message
  takes precedence over schema constraints."
- `stop_reason: "max_tokens"`: "Its output might be short, empty, or incomplete, and not match your
  schema."
- `stop_reason: "schema_enforcement_failed"`, только на Opus 5.6 и Sonnet 5.6: ответ не совпал со
  схемой. "Discard the response. Don't run its tool calls, and leave it out of your conversation
  history." Такой ответ всё равно оплачивается, и SDK его не повторяет.

`stop_reason` смотрят до разбора: если JSON оборван, `client.messages.parse()` бросает ошибку
валидации, а "The error doesn't name the stop reason".

Ещё два места, где код не должен полагаться на форму ответа:

- Регистр `enum`, на моделях 5.5 и ранее (например Haiku 5.5, Fable 5.2, Sonnet 5.5): "Structured
  outputs don't guarantee the capitalization of string `enum` and `const` values ... Compare enum
  values case-insensitively". Ответ при этом завершается нормально, без особого `stop_reason`. На
  Opus 5.6 и Sonnet 5.6 значения совпадают со схемой точно ("which the output matches exactly").
- Порядок свойств: "Read values by key, not by position". На Opus 5.6 и Sonnet 5.6 обязательные
  свойства в JSON outputs идут в порядке схемы, необязательные в большинстве схем могут стоять где
  угодно, во входах strict-инструментов порядок любой. На моделях 5.5 и ранее "Claude writes
  properties in the order that your schema lists them, whether they're required or optional. It can
  skip an optional property, and it can't go back to that property after it writes a later one."
  Чтобы не терять значения ни на какой модели, документация советует "make each property required
  and to allow `null` for a value that your input might lack".

## Проверка ввода со structured output

Harmlessness screen из урока 2 (небольшая модель со структурированным выводом перед основным
вызовом) тоже может вернуть `refusal`. Mitigate jailbreaks: `refusal` от проверки считается вредным
вердиктом, а не "проверка не ответила".

## Свободный текст: citations

Citations и `output_config.format` вместе дают 400: "The API returns a 400 error if you enable
citations with `output_config.format`." Если нужны и цитаты, и поля для кода, ответ остаётся текстом.

Форма ответа с citations: несколько блоков `text`, у каждого свой список `citations`. Страница
Citations предупреждает: промпт, требующий "только JSON", даёт мало цитат или ни одной. Вместо JSON
просят строки "field: value" и разбирают их по документированной процедуре:

1. читать блоки `text` по порядку и привязывать цитаты к строкам;
2. "Skip lines that have no colon";
3. "Split each remaining line at its first colon";
4. "Skip lines whose name isn't one of your fields";
5. "Check that each field has a value and at least one citation. The API doesn't guarantee either."

## Частые ошибки

- Думать, что ограничение из схемы гарантировано, когда SDK перенёс его в описание.
- Брать хелпер, который не проверяет ответ, и не проверять сам.
- Сравнивать `enum` с учётом регистра на моделях 5.5 и ранее.
- Разбирать JSON при `stop_reason`, отличном от `end_turn`.
- Выполнять вызовы инструментов из ответа с `schema_enforcement_failed`.
- Описывать тип поля инструмента словами вместо `strict: true`.

## Что в квизе

Квиз `structured-output-quiz`: ограничения схемы, хелперы, `stop_reason`, регистр, strict tool use,
проверка ввода и разбор строк в пунктах экзамена.
