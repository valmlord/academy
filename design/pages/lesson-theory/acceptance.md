# Lesson theory step: acceptance notes

From #764. Normative: `design/flows/reference-structure.md` (cited as A764-n), F34 and F38 in `frame-and-steps.md`,
F6 and F7. These notes add only what the page needs on top. Replaces the #525 notes of this page.

## Route

`/courses/<course>/lessons/<lesson>/theory`, signed in only. `<title>` equals the h1 "Теория: <lesson title>". When
the bare lesson URL opens this step: `frame-and-steps.md` "Which step the bare URL opens".

## Prototype

`design/pages/lesson-theory/prototype.html`, states by `#state-<name>`.

Sample data: `ai-for-developers` module 00 "Введение в разработку с ИИ", lesson 02 (theory, quiz, practice); lesson 01
passed, except in `prerequisite`. The text is the lesson's `theory.md` without product names and its practice section,
extended to about 1900 words. `last-lesson` is invented: no theory-only lesson exists, so module 05 gets a sixth one.

Prototype limits:
- `?arrive=step` stands in for the client-side step change; the app has no such query.
- A lesson title in the module dialog opens the step its bare URL would: the quiz for lesson 03 (quiz not passed, practice
  closed), theory for the others (finished or not started). Each step page draws lesson 02, this one also the invented
  lesson.
- The app cannot serve pictures from the course files yet. The picture here is an inline SVG, our own drawing.
- In the module dialog the marks of the other lessons are samples: lesson 03's practice check is closed,
  lesson 04 has no quiz.

## Flows

| Step | Element (`data-step`) |
|---|---|
| F34.1 | `.step-header` |
| F34.2 | the text in `#theory-text` |
| F34.3 | the rail row "Содержание урока" |
| F34.4, F38.3 | the rail's "Далее"; "Открыть курс" |
| F6.2, F6.3 | the prerequisite Alert and its link |
| F7.5 | "Копировать" of a code block |
| F30.1, F30.3 to F30.5 | header, "Меню", "Главная" in the Sheet, theme toggle |

## Status

Status: ready

## Purpose

Read the lesson's text, then go on with one obvious action, "Далее".

## Layout and breakpoints

- Regions of `main`, in order: the module title (link to the module on the course page), h1, the prerequisite Alert
  when it applies, the text with its pictures, "Источники". Nothing else, and nothing of the quiz or the practice.
  The text is `theory.md` as written, so its first line is usually its own h2 "Проблема".
- Rail, in order (A764-2): "Далее" (filled), "Навигация по модулю" with "Теория", "Завершено", "Содержание урока".
- From 80rem: a 50rem column centred in what the rail leaves, the rail 12.25rem wide at the window's right edge,
  right under the header, sticky. At 1280 the column starts at 134 px and the rail at 1076 px.
- Below 80rem the rail's controls stand at the top of `main` in the same order, and `.step-end-nav` repeats "Далее"
  after "Источники". From 64rem the header shows its links; below it, "Меню" (A764-16).
- A picture is at most as wide as the column and never wider than its own size; its caption stands under it.

## Components

Header, Sheet "Меню", rail, module dialog, Collapsible, Alert, `.prose` with `figure`, code block, `.sources`.
Markup: `design/system/components.html` "Composition: theory step page (#764)".

## States

| State | What shows |
|---|---|
| `default` | a text of about 1900 words with a picture; "Содержание урока" closed |
| `short-text` | a text of about 100 words with the same picture, two sections |
| `contents-open` | `default` with the list of sections open in the rail |
| `last-lesson` | the course's last step: "Открыть курс" with no icon; the module dialog's title has the check mark |
| `prerequisite` | the Alert under the h1; the text still shows (F6 never blocks) |
| `text-error` | the Alert "Не удалось загрузить текст урока" in place of the text; no "Содержание урока", no step end |

Notes only: progress not read, no "Завершено" (A764-2); lesson passed, the check icon and ", пройден" in the rail row;
no sources, no "Источники"; a text with no sections, no "Содержание урока"; a picture that does not load shows its text
alternative; idle warning and idle stop line in "Уведомления" (F34 "Time limits", F36); copy denied (F7.5); dark scheme.

## Interactions and keyboard

- Focus on arrival, `F6` order and Tab order: F34 "Keyboard path", `frame-and-steps.md` "Focus after a step change".
- "Содержание урока" opens in place, focus stays on it; a section moves focus to its heading and does not close the
  list. It is closed on every load.
- "Навигация по модулю" opens the module dialog; focus, Esc and links: A764-4.
- "Повторить" reloads the text and moves focus to `#theory-text`. When it fails again, focus goes to the Alert's heading
  "Не удалось загрузить текст урока" (h2, `tabindex="-1"`, `#text-error-title`); `<title>` does not change (`ia.md` R2,
  the retry table). Notes only: the prototype's retry always loads.

## Copy

| Element | Text |
|---|---|
| h1 | Теория: <lesson title> |
| next; on the course's last step | Далее; Открыть курс |
| rail | Навигация по модулю; Теория; Завершено; 1 / 6; Содержание урока |
| prerequisite | Сначала пройдите: <lesson title> |
| text error | Не удалось загрузить текст урока; Повторить |
| sources heading; code block | Источники; Копировать; Не скопировано, выделите текст вручную |
| module dialog | Уроки; #; Название; Квиз; Практика; Закрыть |
| hidden words of the dots | Квиз; Квиз, пройден; Практика; Практика, пройдена; Практика, не пройдена |
| header, Sheet | Академия; Меню; Моё обучение; Все курсы; Мои курсы; Главная; Аккаунт; Выйти; Тёмное оформление |

## Accessibility notes

- One h1; the text's own headings and "Источники" are h2 and below. Landmarks: header, `main`, `nav` "Навигация по
  модулю"; skip link "К содержимому".
- The picture is `role="img"` with a text alternative that says what it shows, not that it is a picture. Its words are
  about 10 px tall at 320 px. In the app the text alternative comes from the Markdown.
- A code block is a Tab stop only while it scrolls sideways (README "Scrollable code").
- The row's progress bar is named by its text and says "1 из 6".

## Acceptance checks

- AC1 `main` holds, in this order: module title, h1, (the prerequisite Alert), text, "Источники". Between the h1 and
  the text nothing else stands, and no quiz or practice element is on the page.
- AC2 "Далее" is the first control of the rail and the only filled button; it opens the next step of the "Далее" walk.
- AC3 The rail's order is "Далее", "Навигация по модулю", "Завершено", "Содержание урока" at 1440, 1280, 768 and 375.
- AC4 "Содержание урока" is closed on load; Enter opens the list in place; a section focuses its heading.
- AC5 The picture stands inside the text, never wider than the column, with a text alternative, in both themes.
- AC6 With about 100 words and with about 1900 the column, the rail and their places are the same.
- AC7 On the course's last step "Далее" reads "Открыть курс", has no icon and opens the course page.
- AC8 The prerequisite Alert names the lesson as a link and the text still shows.
- AC9 `text-error`: the rail works; after "Повторить" focus is on the text container, or on the error heading
  (h2 under the h1) when the load fails again.
- AC10 The module dialog opens with focus on this lesson's link; Esc returns focus to the row.
- AC11 A step change to this page focuses the h1; `<title>` equals it.
- AC12 No horizontal scroll at 320, 375, 768, 1024, 1280 and 1440. Below 80rem the step end's "Далее" has the same
  target as the first one; it is absent from 80rem and in `text-error`.

## Open questions

None of this page's own. Serving pictures from the course files is a dev follow-up ("What the pages need from the API
and data" in `reference-structure.md`).
