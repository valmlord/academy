# Поток событий: как понять, что ответ дошёл целиком

Мы сделали приложение, которое на ночь рассказывает ребёнку сказку. Слова появляются на планшете одно за
другим, иногда между ними всплывает картинка, а в конце загорается слово "Конец".

Однажды вечером на экране осталось вот это:

```text
Жила-была лиса. Однажды ночью её фонарик
Конец
```

Что стало с фонариком, никто не узнал. Но приложение уверено, что сказка закончилась. Вот его программа:

```python
from tale import broken

for event in broken:
    if event["type"] == "content_block_delta":
        print(event["delta"]["text"], end="")
print("\nКонец")
```

`broken` - это запись того вечера, всё, что программа получила от модели. Файл `tale.py` с записями
целиком есть в конце страницы.

Почему в программе цикл? Модель пишет сказку не мгновенно, а ребёнок не станет ждать перед пустым экраном.
Поэтому в запросе (имя модели опущено) есть поле `stream`:

```json
{"max_tokens": 500, "stream": true,
 "messages": [{"role": "user", "content": "Расскажи сказку про лису"}]}
```

`"stream": true` значит "присылай ответ кусочками, пока пишешь". Это называют потоковой передачей
(streaming).

Кусочки кончились, и программа решила, что сказке конец. Посмотрим, как это бывает в удачный вечер.

## Что приходит в удачный вечер

Запись `good` - короткая сказка, которая дошла целиком. Функция `show_log` из того же файла печатает всё, что
пришло, построчно: номер, тип и остальные поля.

```python
from tale import good, show_log

show_log(good)
```

```text
 1 message_start        {"message": {"content": [], "stop_reason": null, "usage": {"output_tokens": 1}}}
 2 content_block_start  {"index": 0, "content_block": {"type": "text", "text": ""}}
 3 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Лиса зажгла фонарик. "}}
 4 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "И все уснули."}}
 5 content_block_stop   {"index": 0}
 6 message_delta        {"delta": {"stop_reason": "end_turn"}, "usage": {"output_tokens": 14}}
 7 message_stop
```

Каждую такую строку называют событием, а все вместе - потоком. Прочитаем их сверху вниз.

Строка 1: ответ начался. В нём пока нет ни одного блока, и `stop_reason` пустой, ведь модель ещё не
остановилась.

Строки 2-5: один блок с текстом. Он открылся пустым, получил два кусочка и закрылся. Слово `delta` значит
"добавка": то, что нужно дописать к уже полученному.

Строка 6: добавка ко всему ответу. Здесь появился знакомый `stop_reason`.

Строка 7: ответ закончен, больше ничего не придёт.

Наша программа из всего этого смотрит только на строки 3 и 4. Что же было в плохой вечер?

## Какой строки не хватает

```text
 1 message_start        {"message": {"content": [], "stop_reason": null, "usage": {"output_tokens": 1}}}
 2 content_block_start  {"index": 0, "content_block": {"type": "text", "text": ""}}
 3 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Жила-была лиса. "}}
 4 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Однажды ночью "}}
 5 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "её фонарик"}}
```

Начинается всё так же, а после "её фонарик" пусто. Связь пропала, и `message_stop` не пришёл.

Может, хватило бы дождаться `content_block_stop`? Посмотрите на удачный вечер: после этой строки пришли ещё
две. Она закрывает один блок, а блоков в ответе бывает несколько. Весь ответ закрывает только
`message_stop`. Такое событие называют терминальным (terminal event), то есть последним.

Пусть программа его запомнит:

```python
from tale import broken

finished = False
for event in broken:
    if event["type"] == "content_block_delta" and event["delta"]["type"] == "text_delta":
        print(event["delta"]["text"], end="")
    elif event["type"] == "message_stop":
        finished = True
print("\nКонец" if finished else "\nСказка оборвалась")
```

Заодно мы проверяем, что в кусочке именно текст: скоро встретится кусочек другого вида.

```text
Жила-была лиса. Однажды ночью её фонарик
Сказка оборвалась
```

В жизни обрыв выглядит по-разному. Библиотека Anthropic для Python бросит исключение, а где-то поток
просто кончится, как у нас. Правило подходит для обоих случаев: нет `message_stop`, значит, ответ не готов.

А если `message_stop` пришёл, можно зажигать "Конец"?

## Все строки на месте, а сказки нет

Возьмём ещё один вечер, `cut`. Пять первых строк в нём те же, но дальше есть и остальные:

```text
 6 content_block_stop   {"index": 0}
 7 message_delta        {"delta": {"stop_reason": "max_tokens"}, "usage": {"output_tokens": 20}}
 8 message_stop
```

Замените в программе `broken` на `cut` в двух местах, в `import` и в `for`. Она снова зажжёт "Конец" после
слов "её фонарик".

Поток на этот раз дошёл весь. Но в строке 7 стоит `max_tokens`: модель упёрлась в лимит и не дописала. Про
`message_stop` программа спросила, а про причину остановки нет.

Научим её помнить и причину. До цикла добавим `reason = None`, в цикл ещё одну ветку, а конец
перепишем:

```python
    elif event["type"] == "message_delta":
        reason = event["delta"]["stop_reason"]

if not finished:
    print("\nСказка оборвалась")
elif reason == "end_turn":
    print("\nКонец")
else:
    print(f"\nЕщё не конец: {reason}")
```

Для `cut` она напечатает:

```text
Жила-была лиса. Однажды ночью её фонарик
Ещё не конец: max_tokens
```

В строке 7 есть ещё число токенов, 20. Это счёт с начала ответа, а не за последний кусочек. Событий
`message_delta` бывает и несколько, тогда берите число из последнего и ничего не складывайте.

Теперь дадим программе вечер с картинкой, `picture`:

```text
Жила-была лиса. Вот она:
Ещё не конец: tool_use
```

И это верно: модель хочет показать лису и просит инструмент `show_picture`. Но какую картинку ей нужно, на
экране не видно. Поищем в записи.

## Просьба, разрезанная на куски

```text
 1 message_start        {"message": {"content": [], "stop_reason": null, "usage": {"output_tokens": 1}}}
 2 content_block_start  {"index": 0, "content_block": {"type": "text", "text": ""}}
 3 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Жила-была лиса. "}}
 4 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Вот она:"}}
 5 ping
 6 content_block_stop   {"index": 0}
 7 content_block_start  {"index": 1, "content_block": {"type": "tool_use", "id": "call_1", "name": "show_picture", "input": {}}}
 8 content_block_delta  {"index": 1, "delta": {"type": "input_json_delta", "partial_json": "{\"animal\": \"ли"}}
 9 stream_note          {"index": 1}
10 content_block_delta  {"index": 1, "delta": {"type": "input_json_delta", "partial_json": "са\"}"}}
11 content_block_stop   {"index": 1}
12 message_delta        {"delta": {"stop_reason": "tool_use"}, "usage": {"output_tokens": 31}}
13 message_stop
```

Просьба начинается в строке 7. Инструмент назван, а `input` пустой. Данные для него приходят позже, в
строках 8 и 10, и тоже кусочками. Только это уже не слова сказки, а куски JSON, поэтому они лежат в поле
`partial_json`, "часть JSON".

Разберём первый кусок сразу, `json.loads('{"animal": "ли')`:

```text
JSONDecodeError: Unterminated string starting at: line 1 column 12 (char 11)
```

Конечно: строка в нём не закрыта. Сначала куски нужно склеить, а разобрать их, когда закроется их блок, то
есть в строке 11.

А как понять, чей это кусок? По полю `index`, это номер блока в ответе. У текста сказки номер 0, у просьбы
номер 1. Заведём для кусков словарь, где ключ - этот номер:

```python
import json

from tale import picture

inputs = {}
for event in picture:
    if event["type"] == "content_block_delta" and event["delta"]["type"] == "input_json_delta":
        index = event["index"]
        inputs[index] = inputs.get(index, "") + event["delta"]["partial_json"]
    elif event["type"] == "content_block_stop" and event["index"] in inputs:
        print("show_picture", json.loads(inputs[event["index"]]))
```

```text
show_picture {'animal': 'лиса'}
```

Просьба собрана: нужна лиса. Инструмент у нас один, поэтому его имя мы просто вписали в `print`. Запускает
его и возвращает результат уже агентный цикл.

Две строки этой записи мы молча пропустили, 5 и 9. Не зря ли?

## Что можно пропустить, а что нет

`ping` ничего не добавляет к ответу. Таких событий в потоке может быть сколько угодно.

`stream_note` мы выдумали. Так выглядит для программы любое событие, которого она не знает: в API со
временем появляются новые типы. Знакомый `index` внутри ничего не меняет. Сначала смотрите на тип события,
и если он незнаком, идите дальше.

Но бывает редкое событие, мимо которого пройти нельзя. Вот запись `overloaded`, без двух первых строк:

```text
 3 content_block_delta  {"index": 0, "delta": {"type": "text_delta", "text": "Жила-была "}}
 4 error                {"error": {"type": "overloaded_error", "message": "Overloaded"}}
```

Сервер перегружен, и продолжения в этом потоке не будет. Увидеть это по HTTP-статусу нельзя: статус 200
пришёл раньше, чем начался текст. Причину называет `type` внутри `error`.

Если вы читаете поток через библиотеку Anthropic (SDK), вместо этого события вы получите исключение. Сама
она такой запрос не повторит, это решает ваш код.

А на экране уже горит "Жила-была". Что делать с этими словами?

## Половина сказки

Зажигать под ними "Конец" нельзя. Но и выбрасывать не обязательно: текст можно продолжить. Документация
советует повторить запрос и добавить в него сообщение `user`, где процитировано то, что дошло:

```python
{"role": "user", "content": "Твой ответ оборвался. Вот что дошло: "
                            "'Жила-была лиса. Однажды ночью её фонарик'. Продолжи с этого места."}
```

Вечер `cut` на экране такой же, но его продолжают как объявление из прошлого урока: `content` целиком в
реплике `assistant`, потом просьба продолжить. Там ответ пришёл весь, с причиной остановки, и его можно
вернуть как есть. После обрыва целого ответа нет, есть только собранные слова, и вы их цитируете.

Оборванную просьбу к инструменту не продолжить. От неё могло дойти `{"animal": "ли`, а это и лиса, и лисёнок.
Угадывать не нужно: выбросьте половину просьбы и спросите модель снова.

Соберём всё в одну программу. "Конец" она зажигает, только когда на оба вопроса ответ "да": пришёл ли
`message_stop` и равен ли `stop_reason` значению `end_turn`.

```python
import json

from tale import broken, cut, good, overloaded, picture


def tell(events):
    inputs = {}
    reason = None
    finished = False
    for event in events:
        kind = event["type"]
        if kind == "content_block_delta":
            index, delta = event["index"], event["delta"]
            if delta["type"] == "text_delta":
                print(delta["text"], end="")
            elif delta["type"] == "input_json_delta":
                inputs[index] = inputs.get(index, "") + delta["partial_json"]
        elif kind == "content_block_stop" and event["index"] in inputs:
            print("\nshow_picture", json.loads(inputs[event["index"]]), end="")
        elif kind == "message_delta":
            reason = event["delta"]["stop_reason"]
        elif kind == "message_stop":
            finished = True
        elif kind == "error":
            print("\nОшибка:", event["error"]["type"], end="")
            break

    if not finished:
        print("\nСказка оборвалась")
    elif reason == "end_turn":
        print("\nКонец")
    else:
        print(f"\nЕщё не конец: {reason}")


for evening in (good, broken, cut, picture, overloaded):
    tell(evening)
    print()
```

Вот все пять вечеров подряд:

```text
Лиса зажгла фонарик. И все уснули.
Конец

Жила-была лиса. Однажды ночью её фонарик
Сказка оборвалась

Жила-была лиса. Однажды ночью её фонарик
Ещё не конец: max_tokens

Жила-была лиса. Вот она:
show_picture {'animal': 'лиса'}
Ещё не конец: tool_use

Жила-была 
Ошибка: overloaded_error
Сказка оборвалась
```

"Конец" загорелся один раз, под сказкой, которую модель дописала и которая дошла до планшета целиком.

## Справка

**Блоки без кусочков.** Результат инструмента, который Anthropic запускает сама (например, веб-поиска),
приходит целиком уже в `content_block_start`.

**Ответ по схеме.** Если вы просили JSON по схеме или инструмент со `strict` (вход строго по схеме),
оборванный поток не продолжают, а отправляют запрос заново. Блок такого инструмента может остаться без
`content_block_stop`, поэтому запускайте инструмент, только когда `stop_reason` равен `tool_use`.

**Отказ.** `refusal` может прийти, когда часть текста уже на экране. Замените этот текст сообщением и
уберите из истории вопрос, на который модель отказалась отвечать, и начало её ответа. Иначе отказы будут
повторяться.

**SDK.** Библиотека умеет сама прочитать события и собрать ответ. Проверять `stop_reason` всё равно вам.

Чтобы запустить примеры, сохраните этот файл как `tale.py`, а программу положите рядом. Нужен только
Python, API-ключ и интернет не понадобятся.

```python
import json


def begin(index, block):
    return {"type": "content_block_start", "index": index, "content_block": block}


def piece(index, kind, field, value):
    return {"type": "content_block_delta", "index": index, "delta": {"type": kind, field: value}}


def text(*pieces):
    return [begin(0, {"type": "text", "text": ""})] + [piece(0, "text_delta", "text", p) for p in pieces]


def close(index):
    return {"type": "content_block_stop", "index": index}


def finish(reason, tokens):
    return [{"type": "message_delta", "delta": {"stop_reason": reason},
             "usage": {"output_tokens": tokens}},
            {"type": "message_stop"}]


START = {"type": "message_start",
         "message": {"content": [], "stop_reason": None, "usage": {"output_tokens": 1}}}

good = [START, *text("Лиса зажгла фонарик. ", "И все уснули."), close(0), *finish("end_turn", 14)]
broken = [START, *text("Жила-была лиса. ", "Однажды ночью ", "её фонарик")]
cut = [*broken, close(0), *finish("max_tokens", 20)]
picture = [
    START, *text("Жила-была лиса. ", "Вот она:"), {"type": "ping"}, close(0),
    begin(1, {"type": "tool_use", "id": "call_1", "name": "show_picture", "input": {}}),
    piece(1, "input_json_delta", "partial_json", '{"animal": "ли'),
    {"type": "stream_note", "index": 1},
    piece(1, "input_json_delta", "partial_json", 'са"}'),
    close(1), *finish("tool_use", 31)]
overloaded = [START, *text("Жила-была "),
              {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}]


def show_log(events):
    for number, event in enumerate(events, 1):
        fields = {key: value for key, value in event.items() if key != "type"}
        details = json.dumps(fields, ensure_ascii=False) if fields else ""
        print(f"{number:2} {event['type']:20} {details}".rstrip())
```
