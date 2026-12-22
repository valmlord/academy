# Lesson theory step: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-1 to A525-18, F30, F34, F38). The theory step of a lesson is its
own page; the Теория tab of `design/pages/lesson` is superseded by it (A525-18).

## Route

`/courses/<course>/lessons/<lesson>/theory`, signed in only. `<title>` equals the h1 "Теория: <lesson title>".
The bare lesson URL `/courses/<course>/lessons/<lesson>` opens this step for a lesson that is finished or not
started ("Which step the bare URL opens").

## Prototype

`design/pages/lesson-theory/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype
chrome (English).

Sample data:
- `default`, `narrow`, `text-error`: `ai-for-developers` module 00, lesson 01 "Модель, уровень ризонинга и
  локальные модели" (40 min, theory, quiz and practice; started, quiz passed, no run). Theory text and sources as in
  `course/`.
- `prerequisite`: lesson 02 "Устройство агента: цикл, харнесс, инструменты, MCP" (60 min, prerequisite 01, not
  passed). The text is a shortened excerpt.
- `last-lesson`: invented sample, labelled as such. No theory-only lesson exists in the courses today, so module 05
  "Работа с legacy-кодом" gets an invented sixth lesson "Что дальше: агентная разработка в вашей команде" (theory
  only, 20 min). It is the course's last step, so "Далее" reads "Открыть курс".

Prototype limits:
- A step link carries `?arrive=step`: the page then focuses its shown h1 on load, standing in for the app's
  client-side step change ("Focus after a step change"). The app has no such query.
- `lesson-quiz` and `lesson-practice` draw lesson 01. Lesson 01's links land on it in the state its data implies:
  "Далее" and "Квиз, пройден" open lesson-quiz `#state-review` (the quiz is passed), "Практика", the lesson crumb and
  lesson 01's row open lesson-practice `#state-default`. Another lesson's theory link opens this page
  (`#state-prerequisite` for lesson 02); lesson 02's "Квиз" and "Далее" in `#state-prerequisite` open lesson-quiz's
  default, which draws lesson 01's quiz (lesson 02's quiz is not drawn).
- `#state-narrow` draws the form below `RAIL_BREAKPOINT` (80rem) at any width, with the Sheet "Уроки модуля" open;
  the system rules keyed on `html[data-active-state="narrow"]` in `design/system/proto.css` do that. The app has no
  such override. The current "Теория" in the rail and the Sheet keeps the state it is pressed in (`#state-text-error`
  in `text-error`); in `narrow` it lands on `default`, since the app arrives with the Sheet closed and `narrow` only
  stands in for a narrow window.
- The page sets `document.title` from the shown h1 on every state change.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1 | `header.topbar` |
| F30.3 | the header button "Меню" |
| F30.4 | "Главная" in the Sheet "Меню" |
| F30.5 | the toggle "Тёмное оформление" |
| F34.1 | `.step-header` (breadcrumb, h1, "около N мин", "Чему научитесь") |
| F34.2 | the theory `article.prose` |
| F34.3 | "Содержание" in the rail |
| F34.4 | the rail's "Далее" |
| F7.2 | the theory text container `#theory-text-01` |
| F7.3 | the in-text "Содержание" (below `RAIL_BREAKPOINT`) |
| F7.5 | "Копировать" of a code block |
| F37.2 | the h1 |
| F38.1 | `.step-header-nav` ("Далее" and "Уроки модуля" below the rail breakpoint) |
| F38.2 | "Далее" in the step header |
| F38.3 | "Открыть курс" in the rail (`last-lesson`) |
| F6.2 | the prerequisite Alert (`prerequisite`) |
| F6.3 | its lesson link |

## Status

Status: ready

## Purpose

Read the lesson's theory, then go on with one obvious action: "Далее" (A525-3, primary on this step).

## Layout and breakpoints

- Frame: the header (A525-8: "Академия", "Меню", "Тёмное оформление", user menu), then `.step-layout`: `main`
  in the reading column (`--step-column-max` 44rem) and, from `RAIL_BREAKPOINT` (80rem), the sticky rail
  (`--rail-width` 18rem, sticky at `space-8`). No sidebar at any width (A525-8). The header is not sticky.
- `main`, in order: breadcrumb (course, module, lesson), h1 "Теория: <lesson title>", `.step-header-nav` (below the
  rail breakpoint only: "Далее" and "Уроки модуля"), "около N мин", "Чему научитесь" (closed), the prerequisite Alert
  when one applies, then the theory text with "Содержание" at its top below the rail breakpoint, then "Источники",
  then, below the rail breakpoint only, `.step-end-nav` with a second "Далее" ("Открыть курс" on the last step).
- Rail, in order: "Далее" (full width, default variant), h2 "Уроки модуля", the module line ("C из N уроков" and bar,
  plus the caption about unchecked lessons when one applies), the module's lessons with status icons; the current
  lesson expanded into its steps ("Теория" current with `aria-current="page"`, "Квиз" with its mark, "Практика"); then
  h2 "Содержание" with the theory's h2 links.
- Below 80rem: the rail is hidden; "Далее" and "Уроки модуля" sit under the h1; "Уроки модуля" opens the right Sheet
  with the same module line and list; "Содержание" moves into the text (`proto.css` hides the in-text `.toc` from
  80rem, so the rail's copy is the only one).
- Step end "Далее" (`.step-end-nav`, A525-10; `design/system/README.md` "Frame and step layout (#525)"): below 80rem
  the last child of `main`, after "Источники" (after the text when a lesson has no sources), a copy of the header's
  first button in the same state: the same href and variant, "Открыть курс" with no icon on the course's last step.
  A learner at the end of a long text (lesson 01 at 375 px is about 8800 px tall) goes on without scrolling back.
  Hidden from 80rem (the sticky rail's "Далее" is in view); not in `text-error` (no text to end).
- 375 px: one column, `space-4` gutters, the header holds "Академия", "Меню", the theme toggle as an icon and the
  e-mail truncated; at 320 px the same, no horizontal scroll (checked in the shots at 375; 320 by the header rules of
  `design/system/README.md`).

## Components

Header, Sheet ("Меню", "Уроки модуля"), Breadcrumb, Button (default, outline), Collapsible ("Чему научитесь"),
nav-list with status icons, Progress, Alert (warning, destructive), prose, code block with "Копировать", toc. All
markup from `design/system/README.md` "Frame and step layout (#525)" and `components.html`.

## States

| State | What shows | Data |
|---|---|---|
| `default` | lesson 01 theory; rail "Далее" default to the quiz (its review: the quiz is passed); "Квиз" marked "пройден"; below 80rem `.step-end-nav` "Далее" after "Источники" | lesson 01, module 00 "0 из 6 уроков", lesson status "В процессе" |
| `last-lesson` | the course's last step: "Открыть курс" (no icon) in the rail, the step header and `.step-end-nav`, to the course page | invented lesson 06 of module 05; module "5 из 5 уроков" and the caption "Платформа пока не проверяет 1 урок, поэтому он не входит в прогресс модуля" |
| `prerequisite` | lesson 02 with the warning Alert "Сначала пройдите: <lesson 01 title>" under "Чему научитесь"; the text still shows (F6 never blocks) | lesson 02 not started, prerequisite 01 not passed |
| `narrow` | below the rail breakpoint, the Sheet "Уроки модуля" open; `.step-end-nav` at the end of the text | as `default` |
| `text-error` | `theory.md` cannot be read: destructive Alert "Не удалось загрузить текст урока" with "Повторить"; header, rail and "Далее" stay | as `default`, no text |

Notes-only cases:
- Session expired: F2 as everywhere; after sign-in the same step URL opens.
- Idle warning: while lesson 01's environment runs, the F10 warning with "Продолжить работу" shows in
  "Уведомления" (page-alert container) on this page too (F36 time limits).
- Idle stop line: the warning is replaced in the same container by "Окружение остановлено. Файлы в рабочей папке
  сохранены." and the link "Открыть практику" (secondary sm Button-styled `a`). Order: the text is set first, then,
  only if focus was in the warning, focus moves to "Открыть практику", so the line is announced once. The line goes
  when the environment runs again (another browser tab of the lesson started it) and a new idle warning replaces it
  in the same container; it leaves with the page (NV7).
- Lesson with no theory: this page is not reachable; the bare URL derives quiz or practice.
- A lesson with no sources: "Источники" is not rendered.
- Copy denied: "Не скопировано, выделите текст вручную" by the code block (F7.5).
- Dark scheme of every state; the Sheet "Меню" open.
- From ADR-0015 a gated "Далее" never shows here (the step after theory is open while the quiz is open).

## Interactions and keyboard

- Arrival by a step change (any link from a lesson step page to a lesson step page: "Далее", a rail step or lesson
  link, the lesson crumb, "Открыть практику") moves focus to the new page's h1, also when the link opens the step
  already shown (the lesson crumb or the current lesson's rail link when the bare URL derives this step). Every other
  arrival (a link from the dashboard or course page, a reload, Back) follows NV6 and moves nothing.
- "Далее" opens the next step: here the quiz step of the same lesson. "Открыть курс" opens the course page (not a
  step change; focus by NV6).
- "Уроки модуля" opens the Sheet; Esc or "Закрыть" returns focus to it; a link inside closes the Sheet and navigates.
- "Содержание" links focus their h2 (`tabindex="-1"`), scrolled clear of the page top (`scroll-margin-top`).
- "Повторить" (`text-error`) reloads the text and moves focus to the text container (`#theory-text-01`, the
  "reloaded tab panel" of the older text).
- F6 cycles header, "Уведомления", main, rail (`data-region`).

## Copy

| Element | Text |
|---|---|
| h1 | Теория: <lesson title> |
| meta | около 40 мин |
| disclosure | Чему научитесь |
| next | Далее |
| next on the last step | Открыть курс |
| Sheet button and rail heading | Уроки модуля |
| module line | 0 из 6 уроков |
| caption | Платформа пока не проверяет 1 урок, поэтому он не входит в прогресс модуля |
| rail heading | Содержание |
| step links | Теория, Квиз, Практика |
| hidden status | . Пройден / . В процессе / . Не начат; step mark ", пройден" |
| prerequisite | Сначала пройдите: <lesson title> |
| text error | Не удалось загрузить текст урока |
| retry | Повторить |
| sources heading | Источники |
| copy | Копировать |
| idle stop line (notes) | Окружение остановлено. Файлы в рабочей папке сохранены. |
| idle stop link (notes) | Открыть практику |

## Accessibility notes

- One h1; "Уроки модуля" and "Содержание" are h2 in the rail; prose h2 and h3 follow the h1.
- Landmarks: `header`, `main#main`, `nav` "Навигация по модулю" (rail), the breadcrumb `nav` "Навигация"; skip link
  "К содержимому".
- Targets: rail and Sheet links are at least 24 px tall (`.nav-link`), breadcrumb links are inline text in a sentence
  (2.5.8 inline exception), buttons 36 px.
- 2.4.11: the header is not sticky; the rail is sticky beside, never over, the text; h2 targets carry
  `scroll-margin-top`, so a focused heading is not hidden.
- Status icons are `aria-hidden`; the status word is in `.sr-only-inline`.
- The Sheet is a modal `dialog` with a title and "Закрыть"; `aria-expanded` on its button follows it.
- Contrast: tokens only; both themes checked by the validator.

## Acceptance checks

- AC1 h1 is "Теория: <lesson title>" and `<title>` equals it.
- AC2 From 80rem the rail shows "Далее" first, then "Уроки модуля" with the module line, then "Содержание"; below it
  "Далее" and "Уроки модуля" sit under the h1 and the rail is gone.
- AC3 "Далее" is the default (primary) Button and opens the quiz step with focus on its h1.
- AC4 On the course's last step the button reads "Открыть курс", has no icon and opens the course page.
- AC5 The lesson crumb and the current lesson's rail link, when they open this same step, move focus to the h1.
- AC6 The prerequisite Alert names the lesson as a link and the text is still shown.
- AC7 `text-error`: the Alert and "Повторить" show; after retry focus is on the text container.
- AC8 "Уроки модуля" opens the Sheet; Esc returns focus to the button.
- AC9 Idle stop: the line text is set before focus moves to "Открыть практику"; the line is replaced by a new warning
  when the environment runs again.
- AC10 No horizontal scroll at 320 px; rail links at least 24 px tall.
- AC11 Below 80rem a second "Далее" (or "Открыть курс"), equal to the header's in href and variant, ends `main` after
  "Источники"; it is absent from 80rem and in `text-error`.

## Open questions

None.
