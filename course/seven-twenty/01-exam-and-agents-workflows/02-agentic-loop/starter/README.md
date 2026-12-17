# Агентный цикл на Messages API

Файлы:

| Файл | Что это |
|---|---|
| `harness.py` | `LoopResult` и заготовка `run_loop(...)`. Тело функции пишете вы. Docstring - контракт. |
| `fake_client.py` | Скриптовый клиент для ручного прогона (сценарий поддержки клиентов). Ничего не проверяет и не смотрит, что ему прислали. |
| `demo.py` | Ручной прогон: `python3 demo.py`. Гейт запрещает `process_refund` больше 500, один обработчик бросает исключение. |

## Контракт `run_loop`

```python
run_loop(client, messages, tools, handlers, pre_tool_use=None, max_iterations=10) -> LoopResult
```

- `client.create(messages=..., tools=...)` возвращает `{"stop_reason": "tool_use" | "end_turn", "content": [...]}`.
  Блоки: `{"type": "text", "text": ...}` и `{"type": "tool_use", "id": ..., "name": ..., "input": {...}}`.
- На `tool_use`: в `messages` добавляются ответ модели как `{"role": "assistant", "content": <content без изменений>}`
  и ровно одно `{"role": "user", "content": [...]}` только с блоками `tool_result`, по одному на каждый
  `tool_use`, в порядке блоков `tool_use`, с `tool_use_id`, равным `id` блока. `tools` на каждом вызове тот же.
- Успех: `{"type": "tool_result", "tool_use_id": id, "content": <строка обработчика без изменений>}`.
- Исключение обработчика: `content` равен `str(exc)`, `"is_error": true`, цикл идёт дальше.
- `pre_tool_use(name, input)`: `None` разрешает; строка - причина запрета: обработчик не вызывается,
  модель получает `content`, равный причине, и `"is_error": true`.
- `end_turn`: вернуть `LoopResult("end_turn", <text единственного текстового блока>)`.
- `max_iterations` считает вызовы модели. Если `max_iterations`-й вызов вернул `tool_use`, вернуть
  `LoopResult("max_iterations", "")`, не вызывая ни гейт, ни обработчики этого ответа.

Требования с номерами и что считается незасчитанной попыткой - в `task.md`.

Только стандартная библиотека, Python 3.10+.
