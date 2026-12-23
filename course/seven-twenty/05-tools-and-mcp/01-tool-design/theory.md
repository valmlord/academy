# Проектирование инструмента

## Проблема

Агент службы доставки получил инструмент `get_shipment(tracking_number)`. Пользователь пишет
"Где моя посылка из Казани?", и модель вызывает `get_shipment` с `"tracking_number": "Kazan"`.
Команда добавляет в system prompt строку "always use tracking numbers". Ошибка повторяется: номера
у пользователя нет, а инструмент так и не сказал, как выглядит номер и что делать без него.

Урок служит навыку домена 8 по гайду Developer: Tool Design and Response Shaping. Это схема,
описание, которое ведёт к правильному вызову, ответ с минимумом нужного, ошибки, сторона
исполнения, подтверждение человеком и сборка набора инструментов.

## Из чего состоит определение

Пользовательский инструмент в `tools` состоит из `name` (регулярное выражение
`^[a-zA-Z0-9_-]{1,128}$`), `description`, `input_schema` (JSON Schema) и необязательного
`input_examples`. Ещё бывают `strict`, `defer_loading` и `cache_control` (Define tools).

`input_examples` полезны для сложных входов и параметров с чувствительным форматом. Каждый пример
должен проходить по `input_schema`: на неверный пример API обычно отвечает 400. Пример стоит
входных токенов: около 100 для плоского и около 200 для вложенного.

## Описание решает больше всего

Define tools называет подробное описание "by far the most important factor in tool performance".
Описание объясняет, что делает инструмент, когда его вызывать и когда нет, что значит каждый
параметр и как он влияет на поведение, какие есть ограничения. Ориентир из той же страницы: не
меньше 3-4 предложений на инструмент, больше для сложного.

Для `get_shipment` хорошее описание выглядит так:

```text
Returns the delivery status of one parcel by its tracking number.
A tracking number is 2 letters, 9 digits and "RU", for example "RA123456789RU".
Use it only when the user has given a tracking number; a city, a name or an order date is not one.
If the user has no tracking number, ask for it instead of calling the tool.
```

Строка в system prompt тоже читается моделью, но она оторвана от инструмента. Формат, пример и
правило "спроси, если нет" должны жить там, где модель решает, вызывать ли инструмент и с чем.

Что модель сделает без нужного параметра, зависит от модели. По Tool use overview, Claude Opus
"much more likely to recognize that a parameter is missing and ask for it", а Claude Sonnet может
спросить, "But it might also infer a reasonable value". Поэтому правило "спроси" пишут явно.

## strict, tool_choice и фиксированная форма ответа

`strict: true` даёт гарантии с условием. Strict tool use: "Guarantees when the stop reason is
`tool_use`": `input` вызова строго следует `input_schema`, и `name` всегда валидно (из ваших
инструментов или server tools). Типы верные (`2`, а не `"2"`), обязательные поля на месте. Смысл
значения strict не проверяет: `"Kazan"` это валидная строка, и схема её пропустит.

Вызов, который не совпал со схемой, всё же бывает. На Opus 5.6 и Sonnet 5.6 ("models later than
Claude 5.5") такой вызов может просто пропасть из ответа: вызовов меньше, чем вы ждали, и ошибки
нет. Изредка ответ останавливается с `stop_reason: "schema_enforcement_failed"`. Такой ответ
выбрасывают и его вызовы не исполняют: "Discard such a response, and don't run its calls". При
стриминге исполняют вызовы, только если поток закончился `message_stop` со `stop_reason`
`tool_use`.

Пропавший вызов замечают только сами: сравните блоки `tool_use` в ответе с тем, что ожидали.

На 5.5 и раньше, а также на Claude Mythos Preview (это отдельная модель, не Mythos 5.2 и 5.1)
`schema_enforcement_failed` не бывает, а регистр букв в значениях `enum` и `const` не гарантирован
(Structured outputs on Claude 5.5 and earlier). Гарантии strict и там действуют, только когда
`stop_reason` равен `tool_use`.

`tool_choice` бывает четырёх видов: `auto` (по умолчанию при наличии `tools`, "Claude determines
whether to call a tool"); `any` требует вызвать какой-нибудь; `tool` требует вызвать названный;
`none` запрещает вызовы. Define tools: принудительные `any` и `tool` возвращают 400 "regardless of
thinking settings" на Claude Fable 5.2 и 5.1, Mythos 5.2 и 5.1, Opus 5.6 и 5.5, Sonnet 5.6 и 5.5.
Остальные модели их принимают: с adaptive thinking это работает, а с ручным extended thinking
(`thinking: {type: "enabled"}`) вернётся ошибка.

Вместо принудительного вызова Define tools советует оставить `auto`, "which works on every model",
и выбрать подход по цели: для входа по схеме "Tool inputs that match your schema: Use strict tool
use", для формы ответа "A response in a fixed JSON shape: Use structured outputs". Если нужен
вызов конкретного инструмента, его просят в сообщении `user` и проверяют, что в ответе есть блок
`tool_use`.

Разница важна. `auto` со strict проверяет вход, если вызов случился, но вызов не обязателен:
модель может ответить текстом. Structured outputs (`output_config.format`) задают форму самого
ответа. Оговорка со страницы Structured outputs: "In rare cases, a response might not match your
schema." Troubleshooting structured outputs добавляет правило: "Parse JSON output only when
`stop_reason` is `end_turn`, and a strict tool's input only when it's `tool_use`." Отказ
(`stop_reason: "refusal"`) или обрыв на лимите токенов дают ответ, который со схемой может не
совпасть.

Prefill тоже не выход: на Claude 4.6 и новее и на Mythos Preview запрос с заполненным последним
сообщением `assistant` возвращает 400 "This model does not support assistant message prefill"
(Claude API errors).

Ещё одна деталь из Define tools: смена `tool_choice` между запросами сбрасывает кэш блоков
сообщений; определения инструментов и system prompt остаются в кэше.

## Ответ инструмента: только то, что нужно

В следующем сообщении `user` идёт один `tool_result` на каждый `tool_use`, "even if the tool
failed", и блоки `tool_result` стоят в нём первыми (Handle tool calls). У асинхронных инструментов
(необязательное поле `status` в блоке `tool_result`) этот первый результат можно отправить до конца работы, а итог прислать позже
отдельным `tool_result`.

Содержимое ответа проектируют так же, как схему. Define tools: возвращать только "high-signal
information", семантические стабильные идентификаторы вместо внутренних ссылок, и только поля,
нужные Claude для следующего шага; "Bloated responses waste context". Для посылки это статус,
город, ожидаемая дата и номер. Полный JSON перевозчика с историей сканов и служебными кодами
занимает контекст и мешает модели найти главное.

Содержимое из чужих источников (веб-страницы, письма, внешние API) держите внутри `tool_result`,
а не в `system` или обычном текстовом блоке `user`: так советует Handle tool calls против
непрямых prompt injection.

## Ошибки, по которым модель может исправиться

Неудачный вызов возвращается как `tool_result` с `is_error: true`. Handle tool calls просит писать
инструктивные сообщения: вместо общего "failed" сказать, что пошло не так и что Claude стоит
попробовать дальше. Для посылки это, например: "No parcel with tracking number RA12345RU: a
tracking number has 9 digits, like RA123456789RU. Ask the user to check it." Claude может
повторить вызов, поэтому цикл ограничивает число повторов.

У server tools ошибок `is_error` от вас нет: API возвращает ошибку внутри блока результата самого
инструмента.

## Где исполняется инструмент

Tool use overview делит инструменты по тому, где выполняется код. Client tools, включая
пользовательские и инструменты со схемой Anthropic вроде `bash` и `text_editor`, выполняет ваше
приложение: Claude возвращает `tool_use`, вы исполняете и отвечаете `tool_result`. Server tools
(`web_search`, `web_fetch`, `code_execution`, `tool_search`) выполняются на инфраструктуре
Anthropic, без кода обработчика у вас.

Отсюда правило выбора: если инструменту нужен доступ к тому, что видит только ваш код (внутренняя
сеть, локальная база, секреты), это client tool.

## Подтверждение человеком

Для опасных действий (возврат денег, удаление, отправка письма) человек должен увидеть вызов до
исполнения. Спецификация MCP (о ней урок 2) формулирует это как SHOULD: "there SHOULD always be a
human in the loop with the ability to deny tool invocations", а клиенту следует "Show tool inputs
to the user before calling the server" и показывать запросы подтверждения.

На Messages API подтверждение строит ваш цикл: он не исполняет client tool, пока человек не
согласился (это следует из того, что client tool исполняет ваш код). В Claude Code страница Extend
Claude Code говорит прямо: строка вроде "never edit `.env`" в CLAUDE.md или skill "is a request,
not a guarantee. A `PreToolUse` hook that blocks the edit is enforcement."

## Набор инструментов

По Tool search tool, способность Claude выбрать нужный инструмент падает, когда доступных
инструментов больше 30-50, а определения типичной связки пяти сервисов занимают около 55k токенов.
Что делать:

- объединять родственные операции в один инструмент с параметром `action` и давать имена с
  префиксом сервиса (`github_list_prs`) (Define tools);
- при 10 и больше инструментах или определениях больше 10k токенов включить tool search и пометить
  редкие инструменты `defer_loading: true`; 3-5 самых частых оставить загруженными, и хотя бы один
  инструмент обязан остаться не отложенным, иначе 400.

## Частые ошибки

- Правило в system prompt вместо описания самого инструмента.
- `strict: true` как лекарство от семантически неверного значения.
- `tool_choice` `any` или `tool` на моделях, где это 400; `auto` там, где нужен гарантированный JSON.
- Полная запись из внешнего API в `tool_result`.
- "failed" без причины и подсказки; бесконечные повторы.
- Внутренний ресурс через server tool, который его не видит.
- Запрет опасного действия только словами в CLAUDE.md.
- Десятки инструментов, загруженных разом, без tool search.

## Что в квизе

Восемь пунктов в стиле экзамена: описание и схема, что даёт strict, что делать вместо
принудительного вызова, форма ответа, ошибки, сторона исполнения, подтверждение и сборка набора.
