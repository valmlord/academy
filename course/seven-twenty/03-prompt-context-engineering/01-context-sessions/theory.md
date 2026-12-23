# Контекст в долгой сессии и в агенте

## Проблема

Агент исследования клиентов читает 60 расшифровок интервью и пишет сводку: что болит, что просят,
что повторяется. Все расшифровки идут результатами инструментов в один контекст. Окно заполняется
сырым текстом, и в итоговой сводке нет фактов из первых интервью, хотя они были прочитаны.

Это context rot. Статья Effective context engineering for AI agents: "as the number of tokens in
the context window increases, the model's ability to accurately recall information from that
context decreases."

Исправление: разделить чтение между субагентами. Каждый субагент читает свою пачку расшифровок в
собственном контексте и возвращает только выжимку находок. Та же статья: субагент возвращает "only
a condensed, distilled summary of its work (often 1,000-2,000 tokens)", и "Multi-agent
architectures handle complex research and analysis where parallel exploration pays dividends".
Ведущий агент пишет сводку по выжимкам, а не по 60 сырым текстам.

Основы субагентов были в модуле 01 (урок 5). Здесь дальше: остальные техники и их параметры.

Урок служит навыку домена 6 по гайду: Context Management for Long-Running Sessions.

## Какая техника под какую задачу

Статья Effective context engineering сводит выбор к форме задачи:

- "Compaction maintains conversational flow for tasks requiring extensive back-and-forth";
- "Note-taking excels for iterative development with clear milestones";
- "Multi-agent architectures handle complex research and analysis where parallel exploration pays
  dividends".

Плюс два инструмента уровня API: очистка старых результатов инструментов (context editing) и
серверная compaction.

## Context editing (beta)

Стратегия `clear_tool_uses_20250919` (заголовок `context-management-2025-06-27`): "the API
automatically clears the oldest tool results in chronological order" и ставит на их место
текст-заглушку. Очистка идёт на сервере до того, как промпт дойдёт до модели; полную историю
по-прежнему хранит клиент.

| Параметр | По умолчанию | Что делает |
|---|---|---|
| `trigger` | 100,000 входных токенов, или число `tool_uses` | когда начинать очистку |
| `keep` | 3 вызова инструментов | сколько последних результатов оставить |
| `clear_at_least` | нет | минимум токенов, который должна освободить очистка; "helps determine whether context clearing is worth breaking your prompt cache" |
| `exclude_tools` | нет | результаты перечисленных инструментов никогда не очищаются |
| `clear_tool_inputs` | `false` | очищать ли также входы вызовов |

Очистка сбрасывает кэш промпта: "Invalidates cached prompt prefixes when content is cleared".
Поэтому `clear_at_least` и нужен.

Пример конфигурации:

```json
{
  "context_management": {
    "edits": [{
      "type": "clear_tool_uses_20250919",
      "trigger": {"type": "input_tokens", "value": 120000},
      "keep": {"type": "tool_uses", "value": 5},
      "clear_at_least": {"type": "input_tokens", "value": 20000}
    }]
  }
}
```

Вторая стратегия, `clear_thinking_20251015`, очищает блоки размышлений. Поведение по умолчанию
зависит от класса модели: Opus 4.5+, Sonnet 4.6+, Haiku 5.5+ и все Fable/Mythos хранят все прежние
размышления, более старые модели только текущего хода. Документация: "If your code runs across
multiple model classes, include this strategy and set `keep` explicitly".

С memory tool очистка работает вместе: модель записывает детали из старых результатов в файлы
памяти и читает их оттуда после очистки ("Claude can write those details to memory files, then
look them up after the results are cleared"). На Opus 5.6 и Sonnet 5.6 API не предупреждает
модель о близкой очистке: "the API doesn't send this warning, so test whether Claude saves what it
needs in time". На других моделях у порога приходит предупреждение сохранить важное ("the API also
warns Claude to save important information before it's cleared"). Если модель всё же теряет нужное из
результатов какого-то инструмента, этот инструмент вносят в `exclude_tools`: его результаты не
очищаются никогда, но и место в контексте занимают дальше.

## Compaction через API (beta)

"Compaction replaces the older turns of a conversation with a summary that Claude writes on the
server". Два режима:

- **По запросу** (`compact-2026-09-04`): `"compaction": {"type": "summarize"}` на верхнем уровне
  запроса. Ответ это блок `compaction` с `stop_reason: "compaction"`; в следующих запросах этот блок
  идёт первым вместо сжатых сообщений. Документация советует этот режим везде, где он доступен.
- **По порогу** (`compact-2026-01-12`): правка `compact_20260112` в `context_management.edits`.
  `trigger` по умолчанию 150,000 входных токенов, минимум 50,000. `instructions` заменяет
  стандартный промпт пересказа целиком. `pause_after_compaction: true` возвращает ответ со
  `stop_reason: "compaction"`, чтобы приложение могло что-то добавить перед продолжением.

`max_tokens` запроса ограничивает и сводку. По порогу: "If the limit is too low, the summary can be
cut off or missing, and the API returns no error". По запросу лимит покрывает весь вызов, и вызов,
упёршийся в него, сводки не возвращает. Opus 5.6 пишет длинные сводки, на нём документация просит
"at least 16,000".

Важная деталь: инструкции из сообщений `role: "system"` посреди разговора, попавшие в сжатый
диапазон, "stop applying once the block replaces them". Их повторяют: снова отправляют сообщением
`role: "system"` сразу после следующего хода пользователя.

## Claude Code: /compact и /clear

- `/compact [instructions]` сжимает разговор. Manage costs: "`/compact` reads the conversation it
  summarizes, so compacting a large context is itself a large request."
- `/clear` начинает разговор с пустым контекстом: "When you want a fresh start instead of
  continuity, `/clear` costs nothing."

## Когда начинать заново

Best practices for Claude Code называет три случая:

- новая задача, не связанная с прежней: "`/clear` between unrelated tasks";
- одно и то же уже исправляли дважды, а оно всё ещё неверно: "`/clear` plus one new prompt that
  folds in what you learned works better almost every time";
- написана спецификация: новая сессия строит по ней "with a clean context and a written definition
  of done".

Для агента на API Prompting best practices советует то же: "When a context window is cleared,
consider starting with a brand new context window rather than using compaction". Новое окно
находит состояние на диске, если агент его ведёт: структурированный JSON-файл статуса (например
`tests.json`), свободные заметки о ходе работы и git как журнал сделанного.

## Что уже было в модуле 01

Урок 5 модуля 01 оценивал: субагент против потока логов, resume или новая сессия после изменения
файлов, память между сессиями. Здесь эти случаи не оцениваются снова; квиз про параметры очистки,
критерии новой сессии, compaction и выбор техники по форме задачи.

## Частые ошибки

- Читать большой корпус одним агентом в одном контексте.
- Очищать результаты понемногу, ломая кэш на каждой очистке.
- Полагаться на значения по умолчанию, когда код работает с разными классами моделей.
- Ждать, что системные инструкции переживут compaction.
- Третья поправка вместо `/clear` и нового промпта.

## Что в квизе

Квиз `context-sessions-quiz`: техника под задачу, параметры очистки, compaction, память и новая
сессия в пунктах экзамена.
