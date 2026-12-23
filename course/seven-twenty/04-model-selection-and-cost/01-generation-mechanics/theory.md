# Механика генерации: токены, окно, сэмплирование, thinking и effort

## Проблема

Сервис кратких сводок по тикетам поддержки работает на Claude Sonnet 4.6. Год назад кто-то
поставил в запрос `temperature: 0` "для детерминизма", и модель это принимала. Команда обновила SDK, запросы пошли с
версией API `2026-10-21`, и каждый запрос стал падать с 400. Первая мысль: заменить ноль на
другое значение. Не поможет. В версии `2026-10-21` параметра больше нет, и ничто не делает
ответы одинаковыми.

Этот урок про навык 12 домена 5 (Generation Mechanics and Model Options): по наблюдаемому
поведению понять причину через токены, контекстное окно, сэмплирование и недетерминированность,
adaptive thinking и effort, и выбрать рычаг, который это поведение контролирует.

## Токены

Модель считает в токенах, не в символах. Цена, лимиты и окно тоже в токенах. Страница Pricing:
модели Claude 4.7 и новее используют новый токенизатор, который "produces approximately 30% more
tokens for the same text". Поэтому старые подсчёты на новую модель не переносятся. Считайте
endpoint'ом token counting с id нужной модели. Документация: "The token count is an estimate",
и он "free to use but subject to requests per minute rate limits".

## Контекстное окно

Окно включает всё: system prompt, все сообщения (результаты инструментов, картинки, документы),
определения инструментов и вывод модели вместе с thinking. Страница Context windows: "Most
Claude models have a 1M-token context window." Размер для своей модели она отправляет смотреть в
таблицу All models на странице Models overview. По этой таблице окно 1M у Fable 5.2, 5.1 и 5,
Mythos 5.2, 5.1 и 5, Opus 5.6, 5.5, 5, 4.8, 4.7 и 4.6, Sonnet 5.6, 5.5, 5 и 4.6 и Haiku 5.5. Окно
200K у Opus 4.5 и Haiku 4.5 (и у Opus 4.1, Opus 4, Sonnet 4.5 и Sonnet 4, которые выведены везде,
кроме отдельных облачных платформ).

Большое окно не значит "клади всё". Страница Context windows: "more context isn't automatically
better. As token count grows, accuracy and recall degrade, a phenomenon known as context rot". Там
же: "This makes curating what's in context just as important as how much space is available."
Лишняя история в контексте не бесплатна и для качества.

Два разных переполнения:

| Что произошло | Что вы видите |
|---|---|
| Вход сам по себе больше окна | 400 `invalid_request_error` ("prompt is too long") на любой модели |
| Вход плюс `max_tokens` больше окна (Claude 4.5 и новее) | Запрос принят; если генерация дошла до края окна, она останавливается с `stop_reason: "model_context_window_exceeded"` |

Prompt caching (урок 3 модуля) окно не освобождает: "Cached prompt prefixes still occupy the
context window: prompt caching changes what you pay for those tokens, not whether they count."

## Сэмплирование и недетерминированность

Из гайда по миграции на `2026-10-21`: запрос с `temperature`, `top_p` или `top_k` "returns a 400
error, even at the parameter's default value". Без них запрос сэмплирует со значениями по
умолчанию, "including a `temperature` of 1.0". Про модели вроде Sonnet 4.6, где ноль работал:
запрос, который снижал `temperature`, "loses that effect. No other setting replaces it."

Гайд называет и второй путь: "either stop sending the parameter, or keep that request on
`2023-06-01`". Старая версия помогает не везде. Таблица сэмплирования на странице Thinking
configuration для `2023-06-01`: у "Claude 4.7 and later models, Claude Mythos Preview"
`temperature` "Only 1", `top_p` "Only 0.99", `top_k` не принимается, и "Any other value returns a
400 error." Диапазон 0-1 для `temperature` там есть только у Opus 4.6, Sonnet 4.6, Opus 4.5 и
Haiku 4.5, и только без thinking; с включённым thinking у них, как и у 4.7+, только 1. Sonnet 4.6 без
поля `thinking` работает с выключенным thinking, поэтому сервис сводок может оставить этот запрос на
`2023-06-01` и сохранить `temperature: 0`. На Claude 4.7 и новее, то есть на любой модели 5.x,
этот путь не работает: там нестандартное значение даёт 400 в любой версии API.

Значит, ответы модели не одинаковы от запуска к запуску, и это нужно закладывать в дизайн:

- формат держит структура: [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
  или строгая схема инструмента (strict tool use); подробно это в модуле про Messages API;
- содержание держат ограничения в промпте: что включать, длина, формат;
- стабильность меряют eval'ом: один и тот же вход несколько раз, проверка, что ответы
  укладываются в критерии.

Для сервиса сводок исправление такое:

```json
{
  "model": "claude-sonnet-4-6",
  "max_tokens": 1024,
  "system": "Сводка тикета: 3 пункта, не больше 60 слов, только факты из тикета.",
  "messages": [{"role": "user", "content": "<текст тикета>"}]
}
```

`temperature` убран, требования к виду ответа перенесены в промпт, а одинаковость проверяет
eval на повторных прогонах. Закрепить `2023-06-01` тоже можно, но это лишь отсрочка: следующая
модель сервиса будет 4.7 или новее, а там `temperature` принимает только 1.

## Adaptive thinking

На моделях Claude 5 и новее thinking включён без настройки: в таблице типов thinking по моделям
(страница Thinking configuration) у каждой модели 5.x строка "No `thinking` field | Adaptive". Поле
`display` на Opus 5.6, Sonnet 5.6 и моделях 5.5 по умолчанию `"omitted"`: блок thinking приходит с
пустым текстом.

Оплата, страница Thinking pricing: "The tokens that Claude uses to think are billed as output
tokens, whether or not the response shows them." Thinking текущего запроса входит в его
`max_tokens` (таблица на странице Thinking context and caching). Скрытый текст счёт не снижает:
"The bill is the same for every `display` value." Само резюме при `display: "summarized"`
бесплатно: "Writing the summary of the thinking has no charge." Поэтому `output_tokens` в `usage`
больше видимого текста, и это не ошибка счётчика.

Выключить thinking можно не везде:

| Модель | `thinking: {"type": "disabled"}` | `"enabled"` + `budget_tokens` |
|---|---|---|
| Opus 5.6, Sonnet 5.6, Opus 5.5, Sonnet 5.5, Fable 5.2 | 400 | 400 |
| Haiku 5.5 | работает на effort `high` и ниже | 400 |

Есть ещё режим `thinking: {"type": "between_tools"}`, который "turns off up-front thinking at
`high` or lower". Принимает его только одна модель: "Only Claude Sonnet 5.5 accepts
`"between_tools"`". На Sonnet 5.6, как и на всех остальных, он даёт 400. Страница Turn off
thinking для перехода на Sonnet 5.6 с выключенного thinking советует: "To move to it from thinking off, start at
`low` effort."

Ручной режим `enabled` + `budget_tokens` по Models overview "deprecated on Claude Opus 4.6 and
Claude Sonnet 4.6 and not accepted on later models".

## Effort

Effort задаётся в `output_config.effort`, уровни `low`, `medium`, `high`, `xhigh`, `max`. По
умолчанию `medium` на Opus 5.6, Opus 5.5, Sonnet 5.6 и Haiku 5.5, `high` на остальных (в том числе
на Sonnet 5.5 и Fable 5.2). Код, который рассчитывал на `high` у Sonnet 5.5, на Sonnet 5.6 получает
`medium`: задайте уровень явно. Это главный рычаг стоимости и глубины, когда thinking выключить
нельзя.

Что важно знать:

- "Effort is a behavioral signal, not a strict token budget."
- Effort влияет на все токены ответа: текст, вызовы инструментов, thinking. "Lower effort also
  means fewer and terser tool calls."
- На длину видимого ответа он влияет слабо. Про Fable 5.2: "Effort barely changes how long the
  model's replies are, so use your prompt to change reply length and tone". Про Opus 5:
  "changing effort does not reliably shorten responses, so prompt for length instead".

## Жёсткий потолок и мягкие сигналы

| Рычаг | Что делает | Жёсткий? |
|---|---|---|
| `max_tokens` | предел вывода одного запроса, thinking включён; при достижении `stop_reason: "max_tokens"` | да: "`max_tokens` is a hard limit on thinking and text together" |
| effort | сколько работы модель вкладывает в ответ | нет: "Effort is a behavioral signal, not a strict token budget" |
| task budget (beta) | обратный отсчёт токенов на весь агентный цикл | нет: "a soft hint, not a hard cap" |

Task budget задаётся как `output_config.task_budget: {"type": "tokens", "total": <число>}` с
заголовком `task-budgets-2026-03-13`.
Минимум 20,000 токенов, меньше даёт 400. Он покрывает "one agentic turn, also called an agentic
loop: everything Claude does in response to one user message that carries no tool results. A
turn can span several requests." Если нужен потолок, который нельзя превысить, это только
`max_tokens`.

## Ещё два запрета (подробно в модуле 05)

- Принудительный вызов инструмента через `tool_choice` (`{"type": "any"}` или `{"type":
  "tool"}`) возвращает 400 при любых настройках thinking на Fable 5.2 и 5.1, Mythos 5.2 и 5.1,
  Opus 5.6 и 5.5, Sonnet 5.6 и 5.5. Там вместо него `auto` со strict tool use или structured
  outputs.
- Модели Claude 4.6 и новее и Mythos Preview отклоняют заполненный заранее последний ход
  assistant (prefill) с 400.

## Частые ошибки

- Чинить 400 на `temperature` другим значением `temperature` или переходом на `top_p`.
- Считать, что лишние `output_tokens` это сбой счётчика, а не thinking.
- Снижать effort, чтобы укоротить ответы, вместо требования длины в промпте.
- Использовать effort или task budget как жёсткий лимит расхода.
- Кэшировать длинную историю, чтобы "освободить" окно.
- Отправлять `thinking: {"type": "disabled"}` на Opus 5.6, Sonnet 5.6, Opus 5.5, Sonnet 5.5 или
  Fable 5.2.

## Что в квизе

Квиз: по симптому (400, обрыв, лишние токены, длинные ответы, лишние вызовы инструментов)
назвать причину и выбрать рычаг, который на неё действует.
