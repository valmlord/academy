# Структурированный вывод и защитный разбор

## Проблема

Сервис учёта расходов на Python SDK извлекает из чеков JSON: продавец, дата, сумма, позиции. В
модели Pydantic у поля продавца стоит ограничение длины 40 символов. Часть чеков падает: `parse()`
бросает ошибку валидации, и всегда на чеках, где название продавца длиннее 40 символов.

Что произошло. `maxLength` structured outputs не поддерживает. SDK преобразует схему перед
отправкой: убирает неподдерживаемое ограничение, дописывает его в описание поля для модели и
добавляет `additionalProperties: false`. Модель видит "не длиннее 40" как подсказку, но грамматика
этого не гарантирует. После ответа SDK проверяет результат "against your original schema and all
its constraints, if the helper validates responses". Длинное название проходит генерацию и падает
на этой проверке.

Исправление: решить, что делать с длинным названием, и сделать это веткой кода, а не падением.
Например, ловить ошибку валидации и отправлять такой чек на ручную проверку, или убрать ограничение
из схемы и обрезать название при записи в базу. Главное: ограничение, которого нет в грамматике,
держит код.

Урок служит навыку домена 6 по гайду: Structured Output and Defensive Parsing.

## Два механизма

- **JSON outputs**: `output_config.format` с `type: "json_schema"`; текст ответа соответствует
  схеме.
- **Strict tool use**: `"strict": true` в определении инструмента; "Tool `input` strictly follows
  the `input_schema`" и "Tool `name` is always valid". Без `strict` модель может прислать значение
  не того типа.

Грамматика JSON outputs применяется "only to Claude's direct output, not to tool use calls, tool
results, or thinking"; для входов инструментов нужен `strict`.

## Что схема поддерживает

Поддерживается: базовые типы, `enum` и `const`, `anyOf` и `allOf` (с исключениями), `$ref` и
`$defs`, `default`, `required`, `additionalProperties: false`, форматы строк (date-time, date,
email, uri, uuid и другие), `minItems` 0 или 1.

Не поддерживается: рекурсивные схемы, `oneOf`, `not`, числовые ограничения (`minimum`, `maximum`,
`multipleOf`), `minLength` и `maxLength`, внешние `$ref`. "If you use an unsupported feature, you'll
receive a 400 error", если схему отправить как есть.

Грамматика компилируется и кэшируется на 24 часа с последнего использования; изменение структуры
схемы требует новой компиляции.

## Хелперы SDK

| Хелпер | Преобразует схему | Проверяет ответ |
|---|---|---|
| Python `client.messages.parse()` с моделью Pydantic | да | да, по исходной схеме |
| TypeScript `zodOutputFormat()` | да | да, по исходной схеме |
| TypeScript `jsonSchemaOutputFormat()` | да, по умолчанию как `zodOutputFormat()` | нет: "doesn't validate the response" |

С `{ transform: false }` `jsonSchemaOutputFormat()` отправляет схему без изменений, и
неподдерживаемое ключевое слово даёт 400.

Python SDK v1.0 и новее: словарь в `output_format={...}` бросает `TypeError`; модель Pydantic,
переданная в `parse()`, работает. До выхода structured outputs из beta параметр назывался
`output_format`; теперь схему передают в `output_config.format`.

## Где схема всё равно ломается

- `stop_reason: "refusal"`: "The output might not match your schema".
- `stop_reason: "max_tokens"`: "The output might be incomplete and not match your schema."
- Регистр `enum`: "Structured outputs don't guarantee the capitalization of string `enum` and
  `const` values ... Compare enum values case-insensitively".
- Порядок свойств: "required properties appear first, followed by optional properties". Код не
  должен зависеть от порядка ключей.

Поэтому код сначала смотрит `stop_reason`, потом разбирает ответ.

## Проверка ввода со structured output

Harmlessness screen из урока 2 (небольшая модель со структурированным выводом перед основным
вызовом) тоже может вернуть `refusal`. Mitigate jailbreaks: `refusal` от проверки считается вредным
вердиктом, а не "проверка не ответила".

## Свободный текст: citations

Citations и `output_config.format` вместе дают 400: "The API returns a 400 error if citations are
enabled with `output_config.format`." Если нужны и цитаты, и поля для кода, ответ остаётся текстом.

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
- Сравнивать `enum` с учётом регистра.
- Разбирать JSON, не посмотрев `stop_reason`.
- Описывать тип поля инструмента словами вместо `strict: true`.

## Что в практике

Квиз `structured-output-quiz`: ограничения схемы, хелперы, `stop_reason`, регистр, strict tool use,
проверка ввода и разбор строк в пунктах экзамена.
