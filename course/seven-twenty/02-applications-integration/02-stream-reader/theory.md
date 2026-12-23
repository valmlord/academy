# Поток событий Messages API

## Проблема

Внутренняя панель показывает ответы модели, которые приходят потоком, и ставит рядом статус.
Пользователи жалуются: у ответа стоит "complete", а текст обрывается на полуслове.

Читатель потока был таким:

```python
text = ""
for event in events:
    if event["type"] == "content_block_delta":
        text += event["delta"]["text"]
status = "complete"  # the loop ended, so the answer must be done
```

Обрыв соединения посреди потока не присылает никакого события. Страница Handle errors: "The
connection drops in mid-stream: No error event arrives". Что при этом увидит код, зависит от SDK;
страница Claude API errors расписывает это в разделе SDK error types. В Python SDK обрыв поднимает транспортную
ошибку (`httpx2.TransportError`). В PHP SDK поток может просто закончиться: "If the server closes
the connection in mid-stream, the stream ends with no error. Check that a `message_stop` event
arrived." Тогда итератор кончается, цикл выходит, и код выше записывает "complete".

Правило курса: ответ готов только после `message_stop`. Поток, который кончился без него,
оборван, и его текст нельзя показывать как ответ. Так читатель не зависит от того, как его клиент
сообщает об обрыве.

Урок служит двум навыкам домена 2 по гайду: Messages API Mechanics (streaming, stop reasons) и
Integration Resilience (терминальные события).

## Порядок событий

Документация описывает поток так:

1. `message_start`: объект `Message` с пустым `content`; `stop_reason` здесь `null`.
2. Блоки контента. У каждого `content_block_start`, сколько угодно `content_block_delta` и
   `content_block_stop`. `index` блока совпадает с его позицией в итоговом массиве `content`.
3. Один или несколько `message_delta`: изменения верхнего уровня, в том числе `stop_reason`.
4. `message_stop`: конец сообщения.

Кроме того, в потоке могут быть `ping` в любом количестве. И ещё: "new event types may be added, and
your code should handle unknown event types gracefully". Неизвестный тип читатель пропускает и
читает дальше.

## Пример: бот погоды

Ответ с одним текстовым блоком и вызовом инструмента `get_forecast`, уже разобранный в словари:

```json
{"type": "message_start", "message": {"role": "assistant", "content": [], "stop_reason": null, "usage": {"input_tokens": 412, "output_tokens": 2}}}
{"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}
{"type": "ping"}
{"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Checking the forecast"}}
{"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": " for Lisbon."}}
{"type": "content_block_stop", "index": 0}
{"type": "content_block_start", "index": 1, "content_block": {"type": "tool_use", "id": "toolu_7", "name": "get_forecast", "input": {}}}
{"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "{\"city\": \"Lis"}}
{"type": "content_block_delta", "index": 1, "delta": {"type": "input_json_delta", "partial_json": "bon\", \"days\": 3}"}}
{"type": "content_block_stop", "index": 1}
{"type": "message_delta", "delta": {"stop_reason": "tool_use", "stop_sequence": null}, "usage": {"output_tokens": 48}}
{"type": "message_stop"}
```

Что из этого следует:

- **`content_block_stop` закрывает один блок**, а не сообщение. После первого `content_block_stop`
  здесь идёт ещё целый блок `tool_use`.
- **Текст собирается по `index`**: `text_delta` с `index: 0` дописывается в блок 0.
- **`input_json_delta` это куски строки**, а не JSON. Документация: "the deltas are *partial JSON
  strings*, whereas the final `tool_use.input` is always an *object*". Куски одного блока склеивают
  и разбирают, когда пришёл `content_block_stop` этого блока. `input: {}` в `content_block_start`
  это ещё не результат.
- **`stop_reason` только в `message_delta`**: "`null` in the initial `message_start` event; Provided
  in the `message_delta` event; Not provided in any other events."
- **`usage` в `message_delta` накопительный**: "The token counts shown in the `usage` field of the
  `message_delta` event are *cumulative*." Берут последнее значение, а не сумму. В `message_start`
  приходят начальные счётчики (`input_tokens` и поля кэша); итоговые значения в последнем
  `message_delta`. В примере с web search на той же странице `input_tokens` в `message_start`
  меньше, чем в итоговом `message_delta`.
- **`ping` ничего не меняет**: его пропускают.

Некоторые блоки приходят целиком, без delta: `redacted_thinking`, результаты серверных
инструментов (например `web_search_tool_result`). Их содержимое уже есть в `content_block_start`.

## Ошибка внутри потока

API может прислать ошибку прямо в потоке:

```json
{"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}
```

Обычно это соответствовало бы HTTP 529, но здесь статус ответа уже 200 (поток начался) или его нет
вовсе. Handle errors: "a branch for one status or for one code's class doesn't catch it. Instead,
check its `error.type`". Страница Claude API errors: "The SDK doesn't retry an error in a
stream." Повтор, если он нужен,
делает ваш код. При работе через SDK само событие вы не увидите: SDK закрывает поток, и код,
который его читает, получает исключение.

## Что делать с неполным ответом

- **Обрыв без `message_stop`**: ответ не готов. Текст не показывают как ответ.
- **Продолжение текста**: на Claude 4.6 и новее "instead of placing the partial response in an
  assistant message, add a user message that instructs the model to continue". До 4.6 частичный
  текст клали последним сообщением `assistant`; сейчас это prefill и 400. Принимает ли API prefill,
  зависит от модели, а не от версии API.
- **Блоки `tool_use` и `thinking` частично не восстанавливаются**: "You can resume streaming from the
  most recent text block."
- **Structured outputs и strict tools**: Streaming messages: "A stream with structured outputs or
  strict tools is the exception. If it's interrupted, don't continue from the partial output.
  Discard it and send the request again."
- **Resumable Messages (beta, заголовок `resumption-2026-10-08`)**: `content_block_stop` может
  прийти с `incomplete: true`. Такой блок не входит в итоговый `content`, его не разбирают. Потоки
  практики Resumable Messages не используют, и `read_stream` поле `incomplete: true` не обрабатывает
  (его собственный статус `"incomplete"` это другое).
- **`refusal` в потоке**: перед отказом может прийти часть текста. Streaming refusals: "The declined
  turn affects the rest of the conversation. While it stays in the history, later requests to the
  same model keep getting refusals." И дальше: "Check the stop reason when the stream ends. On a
  refusal, replace the partial text with a message and remove the declined turn from the history."
  Частичный текст не используют как ответ. Чтобы всё же получить ответ, продолжают на другой
  модели: серверный fallback повторяет запрос внутри API, клиентский в SDK, и оба добавляют события
  второй модели в уже открытый поток. На Claude Haiku 5.5 серверного fallback нет, а клиентский
  повторяет в потоке только часть отказов.

## Другие платформы

Bedrock `bedrock-runtime` отдаёт поток в кодировке AWS event-stream, а не обычным SSE. Google Cloud
(Google managed) стримит через отдельный endpoint `:streamRawPredict`. Сами события Messages API те
же.

## Частые ошибки

- Считать сообщение законченным на `content_block_stop`, на конце итератора или на непустом
  `stop_reason`.
- Брать `stop_reason` из `message_start`.
- Складывать `output_tokens` из нескольких `message_delta`.
- Падать на неизвестном типе события.
- Ветвиться по `delta.type`, не посмотрев на тип самого события.
- Разбирать каждый `partial_json` отдельно.
- Показывать текст усечённого, отклонённого или оборванного ответа как готовый.

## Что в практике

Сразу после теории будет квиз: он проверит правила чтения потока из этой теории в пунктах
экзамена. Практика откроется после него.

Вы пишете `read_stream`: функцию, которая читает уже разобранные события и возвращает
`StreamResult` со статусом, `stop_reason`, токенами, блоками и текстом. Семь требований и способ
проверки описаны в задании.
