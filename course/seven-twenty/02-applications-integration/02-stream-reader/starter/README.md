# Чтение потока событий Messages API

Файлы:

| Файл | Что это |
|---|---|
| `stream_reader.py` | `StreamResult` и заготовка `read_stream(events)`. Тело функции пишете вы. Docstring - контракт: формы событий и правила R1-R7. |
| `fake_streams.py` | Четыре записанных потока бота-гида музея: вызов инструмента, усечение по `max_tokens`, обрыв после `message_delta`, событие `error`. Ничего не проверяет. |
| `demo.py` | Ручной прогон: `python3 demo.py`. Печатает для каждого потока, какой `status` и `text` ожидается и что получено. |

## Контракт `read_stream`

```python
read_stream(events: Iterable[dict]) -> StreamResult
```

- `events` - уже разобранные события потока (словари с полем `type`), а не сырые строки SSE.
- `StreamResult`: `status` (`"complete"`, `"truncated"`, `"refused"`, `"incomplete"`, `"error"`),
  `stop_reason`, `stop_sequence`, `output_tokens`, `content` (список блоков по `index`), `text`, `error_type`.

Требования с номерами, таблица проверяемых полей и что считается незасчитанной попыткой - в `task.md`.

Только стандартная библиотека, Python 3.10+.
