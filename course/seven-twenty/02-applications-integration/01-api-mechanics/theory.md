# Механика Messages API

## Проблема

Кулинарный ассистент по запросу пользователя собирает карточку рецепта в JSON: название, порции,
список ингредиентов, шаги. Иногда карточка обрывается посреди списка ингредиентов, а приложение
сохраняет её как готовый рецепт. Пользователь открывает рецепт, в котором нет шагов.

Код выглядел так:

```python
response = client.messages.create(**request)
card_text = response.content[0].text
save_recipe(card_text)  # never looks at stop_reason
```

У ответа было `stop_reason: "max_tokens"`: генерация упёрлась в `max_tokens` запроса. Это не ошибка
HTTP, ответ пришёл со статусом 200, поэтому ни один `except` его не поймал. Код просто не прочитал
поле, которое говорит, почему модель остановилась.

Исправление: ветвиться по `stop_reason` до того, как использовать ответ.

```python
if response.stop_reason == "end_turn":
    save_recipe(response.content[0].text)
elif response.stop_reason in ("max_tokens", "model_context_window_exceeded"):
    mark_incomplete(response)  # raise max_tokens or continue the response
else:
    handle_other(response)  # refusal, pause_turn, tool_use and the rest
```

Урок служит навыку домена 2 по гайду: Messages API Mechanics. Дальше механика, нужная для пунктов
экзамена, в том же примере кулинарного ассистента.

## История разговора

Messages API по умолчанию stateless: каждый запрос несёт весь разговор. Чтобы продолжить, приложение
добавляет `content` ответа без изменений как сообщение `assistant` (вместе с блоками `thinking` и
`tool_use`) и затем новое сообщение `user`.

```json
{"messages": [
  {"role": "user", "content": "Suggest a dinner with chickpeas"},
  {"role": "assistant", "content": [{"type": "text", "text": "Chickpea curry: ..."}]},
  {"role": "user", "content": "Make it for 6 people"}
]}
```

Исключение: message threads (beta). Сервер хранит разговор недолго ("Plan for 5 minutes", не больше
часа), а источником правды документация всё равно называет приложение.

Роли:

- инструкции идут в поле `system`;
- на текущих моделях можно добавить сообщение `{"role": "system"}` посреди разговора. Оно не
  может быть первым элементом `messages`, идёт сразу после хода `user` (в том числе с результатами
  инструментов) и перед ходом `assistant` или в конце массива, иначе 400. Полный список правил
  размещения в разделе Limitations страницы Mid-conversation system messages;
- результаты инструментов (например, инструмента пересчёта единиц `convert_units`) едут в сообщении
  `user` как блоки `tool_result`, как в агентном цикле модуля 01.

## Thinking

На моделях 5.x adaptive thinking включён по умолчанию, `display` по умолчанию `"omitted"`. Токены
размышлений входят в `max_tokens` и оплачиваются как вывод, даже когда текст размышлений скрыт.

Правило для инструментов: в пределах хода с вызовом инструмента блоки `thinking` возвращаются в API
целиком и без изменений. Изменённый блок даёт 400. Между ходами документация рекомендует тоже
возвращать всё. На Opus 5.6 и Sonnet 5.6 изменение `system`, `tools` или ранних сообщений в
разговоре, куда возвращаются блоки thinking, по умолчанию даёт 400 (на 5.5: возможна 400).
`thinking: {"type": "disabled"}` на Opus 5.6, Sonnet 5.6, Opus 5.5 и Sonnet 5.5 даёт 400.

До Claude 4.7: режим `budget_tokens` (extended thinking) был единственным на 4.5 и ранее; на 4.7 и
новее он даёт 400 (исключение: Claude Mythos Preview); на 4.6 принимается, но deprecated. Глубину
размышлений (effort) разбирает модуль 04.

## Блоки разных форматов

| Что | Тип блока |
|---|---|
| PDF (`application/pdf`), простой текст (`text/plain`) | `document` |
| JPEG, PNG, GIF, WebP | `image` |

Фото готового блюда идёт в блоке `image`. Документация Vision: "Claude works best when images come
before text", поэтому изображение ставят перед вопросом.

## Структурированный вывод

Два механизма:

- **JSON outputs**: `output_config.format` с `type: "json_schema"`. Текст ответа Claude соответствует
  схеме.
- **Strict tool use**: `"strict": true` в определении инструмента. `input` вызова соответствует
  `input_schema`.

Для карточки рецепта это `output_config.format` со схемой карточки. Если ответ нужен как вход
инструмента, инструмент получает `strict: true`, а `tool_choice` остаётся `auto`.

Что сейчас даёт 400:

- принудительный `tool_choice` (`any` или `tool`) на Opus 5.6 и 5.5, Sonnet 5.6 и 5.5, Fable 5.2 и
  5.1, Mythos 5.2 и 5.1; документация предлагает `auto` вместе со strict tool use или JSON outputs;
- prefill (последнее сообщение `assistant`, которое модель продолжает) на Claude 4.6 и новее и на
  Claude Mythos Preview;
- citations вместе с `output_config.format` (подробнее в модуле 03).

Остальные модели (например Opus 5, Sonnet 5, Haiku 5.5, Fable 5, Mythos 5, 4.x) принимают
принудительный `tool_choice`, но не вместе с extended thinking.

Как было раньше:

- до выхода из beta параметр назывался `output_format`; сейчас без beta-заголовка
  `structured-outputs-2025-11-13` он даёт 400;
- до 4.6 prefill был обычным способом начать ответ с `{`.

С `strict: true` и `tool_choice: auto` гарантия касается `input` вызова, если модель инструмент
вызвала. Ответить без вызова она может, поэтому код проверяет `stop_reason: "tool_use"`.

## Кэш промпта

`cache_control` отмечает, где кончается кэшируемый префикс. Порядок префикса: `tools`, затем
`system`, затем `messages`. Поля `usage` показывают, что произошло: `cache_creation_input_tokens`
это запись в кэш, `cache_read_input_tokens` чтение из него. Попадание требует "100 percent identical
prompt segments".

Что сбрасывает кэш (таблица Prompt caching):

| Изменение | Что сбрасывается |
|---|---|
| определения инструментов | tools, system, messages |
| включение web search, citations, настройка speed | system, messages |
| `tool_choice`, изображения | messages |
| параметры thinking и effort | messages (tools и system зависят от модели) |

Изменение `output_config.format` тоже сбрасывает кэш для этого разговора (Structured outputs).
Чтобы менять набор инструментов без сброса, есть `tool_addition`/`tool_removal` (beta, заголовок
`inline-tools-2026-09-15` или `mid-conversation-tool-changes-2026-07-01`). Если платформа
принимает оба, шлют `inline-tools-2026-09-15`.

Где ставить точки кэша, сколько это стоит и минимальная длина: модуль 04.

## stop_reason

`stop_reason` это часть тела ответа 200. Ошибки приходят статусами 4xx и 5xx. Таблица из
Stop reasons and fallback:

| Значение | Когда | Что делать |
|---|---|---|
| `end_turn` | ответ закончен | использовать ответ |
| `max_tokens` | упёрлись в `max_tokens` | поднять `max_tokens` или продолжить ответ |
| `stop_sequence` | модель вывела одну из ваших `stop_sequences` | прочитать `stop_sequence` |
| `tool_use` | модель вызывает ваш инструмент | выполнить и вернуть результат |
| `pause_turn` | цикл серверного инструмента дошёл до лимита итераций | отправить `content` ответа обратно, с теми же `tools`, без нового сообщения `user` |
| `refusal` | модель отказалась отвечать (обычный ответ 200) | прочитать `stop_details`, повторить на запасной модели |
| `model_context_window_exceeded` | ответ заполнил окно контекста | считать ответ усечённым |
| `server_timeout` (beta) | запрос с Resumable Messages (заголовок `resumption-2026-10-08`) закончился на серверном таймауте | считать ответ усечённым; продолжить ход, если `stop_details.resumption.type` равен `available` |
| `schema_enforcement_failed` | ответ со structured outputs или strict tools не совпал со схемой (модели новее 5.5) | отбросить ответ, не выполнять его вызовы инструментов, повторить запрос из своего кода |

На 5.5 и ранее `schema_enforcement_failed` не приходит.

Ещё одно значение есть на страницах compaction: `compaction` (beta). Со структурированным выводом:
при `refusal` и `max_tokens` тело ответа может не соответствовать схеме.

## Message Batches

Batches принимают запросы асинхронно, результаты готовы, когда обработаны все запросы, или через
24 часа. Правила:

- каждый запрос несёт `custom_id` и `params`;
- результаты приходят в любом порядке, сопоставлять их надо по `custom_id`;
- типы результата: `succeeded`, `errored`, `canceled`, `expired`; запросы независимы друг от друга;
- в батче нельзя `stream: true`, `speed`, `fallbacks`;
- `params` проверяются асинхронно: ошибки валидации видны, когда весь батч закончил обработку,
  поэтому форму запроса сначала проверяют на обычном Messages API.

Выбор между realtime и batch: ждёт ли пользователь ответ. Ночная генерация меню для всех
пользователей ассистента это batch, ответ в чате это realtime. Экономика Batches: модуль 04.

## Частые ошибки

- Использовать ответ, не прочитав `stop_reason`.
- Хранить историю частично или редактировать `content` ответа перед отправкой обратно.
- Prefill на Claude 4.6 и новее (и на Mythos Preview) или принудительный `tool_choice` на Opus и Sonnet 5.5/5.6.
- Считать `refusal` исключением, которое поймает обработчик ошибок.
- Сопоставлять результаты батча по позиции.

## Что в квизе

Квиз `api-mechanics-quiz`: история, thinking, структурированный вывод, кэш, `stop_reason`, Batches
в пунктах экзамена.
