# Правка промпта по регрессионному eval

## Проблема

Ассистент справочного центра пишет черновики ответов клиентам. Промпт собран одним куском:
инструкции, выдержка из политики возвратов и письмо клиента идут подряд, без границ. В выдержке
есть пример: "Q: Can I return a gift without a receipt? A: ...".

Регрессионный eval показывает: часть черновиков отвечает на вопрос из примера в политике, а не на
вопрос клиента. Модель не видит, где кончается справочный текст и начинается письмо, которое надо
разобрать.

Исправление из Prompting best practices: разнести части по своим XML-тегам.

```text
<instructions>
Draft a reply to the customer email in <input>. Use the policy in <context> as the only
source of rules. Answer only the question the customer asks.
</instructions>
<context>
...policy excerpt...
</context>
<input>
...customer email...
</input>
```

После правки те же случаи eval проходят: у модели есть явные границы, и инструкция говорит, на
какой текст отвечать.

Урок служит навыку домена 6 по гайду: Prompt Revision. Гайд: "closing the gap and keeping it
closed", то есть закрыть расхождение и удержать его закрытым.

## Ясность и причина

- "Claude responds well to clear, explicit instructions". Тест из документации: покажите промпт
  коллеге без контекста; если он не поймёт, что делать, модель тоже может не понять.
- "Think of Claude as a brilliant but new employee who lacks context".
- Объясняйте причину правила. Пример документации: вывод пойдёт в синтез речи, поэтому без
  многоточий, потому что движок не умеет их произносить. "Claude can generalize from the
  explanation."
- "Tell Claude what to do instead of what not to do": описывайте нужный результат, а не только
  запрет.

## Где стоят инструкции

"Setting a role in the system prompt focuses Claude's behavior and tone." Роль и постоянные правила
живут в `system`. Пользовательские сообщения несут задачу и данные.

## Примеры

"Examples are one of the most reliable ways to steer Claude's output format, tone, and structure."

- примеры релевантные: похожи на реальные случаи;
- разнообразные: покрывают крайние случаи, а не повторяют один;
- в тегах `<example>` или `<examples>`, отдельно от инструкций;
- "Include 3-5 examples for best results."

## Ограничения вывода без prefill и temperature

С Claude 4.6 prefill (последнее сообщение `assistant`, которое модель продолжает) не
поддерживается и даёт 400. "Whether the API accepts a prefill depends on the model, not on the API
version". Что вместо него, по Using the Messages API (Alternatives to a prefill):

- JSON по схеме: structured outputs; `enum` в схеме ограничивает значение фиксированными
  вариантами;
- ответ без вступления: инструкция в системном промпте. "Unlike a prefill, a system prompt
  instruction doesn't guarantee how the response starts, so check the response's text in your
  code."

Ещё две замены даёт Prompting best practices (Migrating away from prefilled responses):

- классификация: инструмент с полем `enum`, где перечислены допустимые метки, или structured
  outputs;
- продолжение оборванного ответа: сообщение `user` с просьбой продолжить и с концом прерванного
  текста.

До 4.6 prefill работал и был обычным способом задать начало ответа.

В версии API `2026-10-21` убраны `temperature`, `top_p` и `top_k`: они дают 400 на любой модели. До
неё нестандартные значения принимали модели до 4.7 (например, Sonnet 4.6); на Claude 4.7+ и 5.x они
давали 400 и раньше. Страница миграции: запрос, который понижал `temperature` ради стабильности,
"loses that effect. No other setting replaces it." Выхода документация даёт два: "either stop
sending the parameter, or keep that request on `2023-06-01`". На `2026-10-21` стабильность держат
инструкции, примеры, structured outputs и измерение на eval.

## Проверка ввода

Mitigate jailbreaks:

- "Input validation: Filter user input for known injection patterns before it reaches Claude."
- Harmlessness screen: небольшая модель (например Haiku 5.5) со структурированным выводом проверяет
  ввод до основного вызова. `refusal` от такой проверки считается вредным вердиктом.

Подробнее о защите от инъекций: модуль 07.

## Техники под конкретную модель

На страницах по моделям есть приёмы, измеренные на конкретной модели. Prompting best practices:
"Treat a technique that names a model as measured on that model. Before you apply it to another
model, test it against your own evaluations."

## Как удержать исправление

Случаи, на которых промпт падал, входят в eval, и eval прогоняется при каждой правке промпта. Это
общая инженерная практика, не правило вендора. Как строить такой eval, говорит документация
(Define success and build evaluations):

- много случаев с автоматической оценкой лучше немногих ручных: "Prioritize volume over quality";
- сначала оценка кодом (самая быстрая), LLM-оценщик только после проверки его надёжности, ручная
  оценка по возможности нет.

## Частые ошибки

- Смешивать инструкции, справочный текст и ввод в одном блоке.
- Только запрещать, без причины и без описания нужного результата.
- Держать роль в первом сообщении пользователя.
- Чинить формат prefill или `temperature` на текущих моделях и версии API.
- Переносить приём с другой модели без своего eval.
- Проверять правку пятью ответами "на глаз".

## Что в квизе

Квиз `prompt-revision-quiz`: правка промпта и устройство eval в пунктах экзамена.
