# Ответы с опорой на документы

## Проблема

HR-бот отвечает сотрудникам по внутренним политикам: несколько PDF с политиками и текстовый FAQ.
Команда хочет, чтобы каждый ответ ссылался на источник, и включает citations на PDF. FAQ оставляют
как есть: "там всё равно короткие ответы". API отклоняет такой запрос.

Причина на странице Citations: "A request can't mix documents that have citations enabled with
documents that don't." Citations включают на всех документах запроса или ни на одном.

Исправленный запрос: документы сверху, у каждого `citations`, вопрос в конце.

```json
{"role": "user", "content": [
  {"type": "document",
   "source": {"type": "base64", "media_type": "application/pdf", "data": "..."},
   "title": "Leave policy 2026", "citations": {"enabled": true}},
  {"type": "document",
   "source": {"type": "text", "media_type": "text/plain", "data": "..."},
   "title": "HR FAQ", "citations": {"enabled": true}},
  {"type": "text", "text": "How many weeks of parental leave do I get after one year?"}
]}
```

Урок служит навыку домена 6 по гайду: Grounding and Source Citation. В квизе есть и смешанные
пункты по домену 6.

## Citations

- Включаются полем `"citations": {"enabled": true}` на каждом документе.
- Типы документов и указатели:
  - простой текст: деление на предложения, `char_location` (символы с 0, конец не включается);
  - PDF: деление на предложения, `page_location` (страницы с 1, конец не включается);
  - custom content: без деления, `content_block_location`;
  - блоки search result: `search_result_location`.
- `title` и `context` документа модель видит, но цитировать их нельзя.
- Сканированный PDF без текстового слоя цитировать нельзя: "Claude can't cite images, so it can't
  cite a PDF that is a scan of a document and has no extractable text." Способ отправки (base64,
  URL или `file_id`) не важен: API в любом случае извлекает из PDF текст, а у скана его нет. Что
  делать с таким файлом, документация не называет. Вывод курса: распознать текст (OCR) и отправить
  его текстом или PDF с текстовым слоем.
- Цитаты дают блоки `document` и search result. У инструмента web search они включены всегда,
  указатель `web_search_result_location` (страница Web search tool). Картинки не цитируются:
  "Claude can cite text but not images."
- Ответ состоит из нескольких блоков `text`, у каждого свой список `citations`. `cited_text` "does
  not count toward output tokens" и не считается входом, когда его отправляют обратно.
- Главное отличие от цитат "по просьбе в промпте": "citations are guaranteed to contain valid
  pointers to the provided documents".
- Citations нельзя совместить с `output_config.format` (урок 3).

Версия API `2026-10-21` добавила два правила (страница миграции):

- блок `document` прямо в сообщении `assistant` даёт 400;
- блок `text` с непустым `citations` в сообщении `user` даёт 400.

Citations на блоках `text` сообщений `assistant`, отправленных обратно, принимаются.

## Ответ "не найдено"

Reduce hallucinations:

- "Allow Claude to say 'I don't know'": разрешите прямо ответить, что в документах этого нет.
- "External knowledge restriction": велите отвечать только по предоставленным документам.
- Для документов больше 20k токенов сначала извлечь дословные цитаты, относящиеся к вопросу. Если
  их нет: "No relevant quotes found."
- "Verify with citations": попросите подкреплять каждое утверждение цитатой и отзывать утверждение,
  для которого цитаты нет.

## Длинные документы

Prompting best practices:

- "Put long-form data at the top"; вопрос в конце. "Queries at the end can improve response
  quality by up to 30 percent in tests."
- Каждый документ в своём `<document>` с `<document_content>` и `<source>`.
- "Ground responses in quotes": попросить сначала выписать нужные цитаты, потом отвечать.

## Полный контекст или извлечение

Гайд называет три оси: размер корпуса, цена, свежесть.

- **Размер.** У всех текущих моделей (Fable 5.2, Opus 5.6, Sonnet 5.6, Haiku 5.5) окно 1M токенов,
  больше нет ни у одной. "1M tokens is roughly 555k words" (Models overview). Но и внутри окна
  действует context rot (урок 1): чем больше токенов, тем хуже модель вспоминает детали.
- **Цена.** По умолчанию API stateless: "By default, the Messages API is stateless, so you send
  the full conversation history with each request". Поэтому полный корпус отправляется и
  оплачивается в каждом запросе, где бы он ни стоял: системный промпт тоже входные токены. Message
  threads (beta, `message-threads-2026-08-12`) хранят разговор на сервере, и следующие ходы
  отправляют только новые сообщения, но тред живёт около 5 минут после последнего сохранённого
  ответа (не больше часа), и "Threads do not change pricing or rate limits". Кэширование снижает
  цену повторного чтения (цены и размещение: модуль 04).
- **Свежесть.** Данные, которые часто меняются, берут во время запроса: инструментом поиска или
  извлечением. Статья Effective context engineering описывает подход "just in time": агент держит
  лёгкие идентификаторы (пути, запросы, ссылки) и подгружает данные инструментами, когда они нужны.

HR-корпус в примере небольшой и меняется редко, поэтому весь корпус идёт в контекст. Статья
Contextual Retrieval (2024-09-19) называла порог около 200k токенов. Это старая цифра из одного
источника, написанная для моделей с окном 200k, а не правило; современная документация порога не
даёт.

Для извлечения нужны эмбеддинги: "Anthropic does not offer its own embedding model", документация
описывает Voyage AI.

## Что сохраняет сводка compaction

Сжатие разговора разобрано в уроке 1. Параметр `instructions` "Completely replaces the default
prompt when provided" (Compaction at a token threshold), поэтому именно в нём перечисляют всё, что
сводка обязана сохранить для следующих ходов, а не надеются на стандартный пересказ.

Ещё два условия у compaction по порогу:

- `max_tokens` запроса "also caps the summary. If the limit is too low, the summary can be cut off
  or missing, and the API returns no error". Opus 5.6 пишет длинные сводки, на нём лимит ставят не
  меньше 16,000.
- С собственными `instructions` все текущие модели строят сводку только по видимому разговору:
  детали, которые были лишь в прежних блоках размышлений, в неё не попадают ("If the summary needs
  those details, keep the default prompt"). Поэтому то, что сводка обязана сохранить, держат в
  видимом разговоре.

Compaction по запросу устроена иначе: сводка читает весь разговор, размышления тоже, с
`instructions` или без.

## Частые ошибки

- Включать citations только на части документов.
- Просить цитаты в промпте, когда нужны гарантированные указатели.
- Не разрешать ответ "не найдено".
- Ставить вопрос перед длинными документами.
- Отправлять обратно `citations` в сообщениях `user` или `document` в `assistant` на `2026-10-21`.
- Решать "полный контекст или извлечение" по одной цифре, без цены и свежести.

## Что в квизе

Квиз `grounding-drill-quiz`: citations, ответ "не найдено", порядок документов, полный контекст или
извлечение, смешанные пункты домена 6.
