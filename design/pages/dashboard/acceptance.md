# Dashboard: acceptance notes

From #764 (`design/flows/reference-structure.md`, cited here as A764-n). These notes replace the #525 notes, which
describe the app until the #764 dev issue ships (`git show 2486aa59:design/pages/dashboard/acceptance.md`; below: the
#525 notes). Card 1, Card 2 and "Программа обучения" take the place of the Card, the course line and the lesson list.

## Route

`/`, signed in only. `<title>` and h1 "Главная".

## Prototype

`design/pages/dashboard/prototype.html`, states by `#state-<name>`. Sample data: both courses of `course/` with their
real titles; `ai-for-developers` 1 of 37 lessons passed, `seven-twenty` 5 of 34.

Prototype limits:
- A lesson link opens the step the bare URL derives, a dot its step; those pages draw one sample lesson whatever was
  pressed. Every course link opens the course page of course 1 with the progress of its `default`.
- "Повторить" always loads; the second failure is not drawn.
- Remark rows open the `lesson` prototype, as in the #525 notes. The remarks show finished runs of lessons 4 and 5 of
  the first module; run counts are not in the dialog, so their dots stay empty, as for any open step.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1-F30.5, F3.1, F3.2, F26.1 | the frame: header, sidebar, "Меню", "Главная" in the Sheet, "Тёмное оформление", the user menu |
| F32.1 | the two cards |
| F32.2 | "Программа обучения" |
| F32.3 | the link of Card 1 |
| F32.4 | the next lesson's link in the dialog of the first module |
| F39.1-F39.3 | "Замечания ментора", its first row, that row's link |

## Status

Status: ready

## Purpose

Show the next lesson and the project, open either in one press, and show every module of every course with its
progress ([F32](../../flows/frame-and-steps.md)); then what the mentor said lately (F39).

## Layout and breakpoints

Frame page (README "Frame, steps and workspace (#764)"). `main`, in order, `space-8` apart: h1; `.lead-cards`;
`section.program`; `section#mentor-remarks`.

- From 768: the cards side by side, Card 1 wider (1.42 to 1), equal height, the bar under each; the modules in two
  columns, down the first and then the second, the dot at each column's right end.
- Below 768 (320, 375): the cards stack, each with its bar; one column of modules.
- From 1024 the sidebar "Моё обучение" stands at the left; below it "Меню" replaces the header links.

## Components

| shadcn | Usage |
|--------|-------|
| Card | `.lead-card` in `.lead`: small line, h2 with the link that covers the card, muted line, `chevron-right`. In the end Card the h2 is text and the link "Открыть курс" covers the card |
| Progress | under each card, `aria-label` "Прогресс курса" or "Прогресс проекта", `aria-valuetext` "N из M" |
| Collapsible | `.program-trigger` in the h2 "Программа обучения", `aria-expanded="true"` on every load |
| Dialog | `dialog.dialog`, one per module, with Table `.lesson-table` and `.dot-link` (A764-4) |
| none: module row, dot | `button.module-row` with `aria-haspopup="dialog"`; `.dot` empty, half or full; `square-terminal` before the project |
| Alert | the course error, h2 title `tabindex="-1"`, "Повторить" |
| Item, Empty, icon-note | "Замечания ментора", unchanged (the #525 notes, Components) |

## States

| State | Anchor | What shows |
|-------|--------|------------|
| default | `#state-default` | Card 1 "Урок: Устройство агента: цикл, харнесс, инструменты, MCP", 1 из 37; Card 2 "Итоговый проект: календарь звонков", "Не начат", 0 из 8; two course groups; first module half, the first module of the second course full; 5 remarks |
| first-run | `#state-first-run` | Card 1 with the first lesson, both bars at 0, every dot empty; the remarks' empty text |
| all-done | `#state-all-done` | the end Card, Card 2 "Пройден", both bars full, every dot full; the remarks' error text |
| no-project | `#state-no-project` | the newest activity is in the second course, which has no project module: Card 1 takes the row; the program as `default` |
| error | `#state-error` | no listed course can be read: the Alert in the place of the cards and the program; no remarks |
| dialog | `#state-dialog` | `default` with the dialog of the first module open: lesson 4 has no quiz (empty cell), lesson 3 a quiz not passed yet (empty dot) and a closed practice (crossed dot), the arrow on lesson 2 |

Notes only (texts and placement: F32 error and empty states, A764-12):
- Progress not read: "Прогресс недоступен, показан первый урок" in Card 1 in place of the outcome, Card 2 without its
  status line, no bars, no module dots and no words after the titles; step dots empty, no arrow.
- One course cannot be read: its name as h3 and "Не удалось загрузить курс" in its group; the rest as usual.
- Root cannot be read: the Alert with "Не удалось загрузить курсы"; the menu "Все курсы" holds "Мои курсы" only.
- No visible lesson in any course: "В курсе пока нет готовых уроков" in the cards' place, no program. Visible lessons
  and no counted one: "Платформа пока не проверяет ни один урок курса" there, the program without dots.
- A module with no visible lesson: plain text with "Уроки модуля готовятся", no button.
- Everything finished with a "Не пройден" lesson: the end Card reads "... завершены"; that module stays half.
- Loading: `ia.md` LD1-LD5 and "Rules (#218)" row "loading": always two cards, seven Skeletons (three lines in the first
  card, two in the second, two rows below), because the project is known only after the read. Dark scheme: no change of
  structure.

## Interactions and keyboard

- Tab in `main`: Card 1, Card 2, the collapse button, the module buttons in course order, the remark rows.
- `F6`: "Верхняя панель", "Уведомления" (when non-empty), "Моё обучение" (from 1024), `main`: Card 1's link ("Открыть
  курс" in the end Card), "Повторить" in the error.
- Card 1 opens `/courses/<courseId>/lessons/<lessonId>`; Card 2 the same URL form for the lesson of A764-11; "Открыть
  курс" `/courses/<courseId>`. No focus move on arrival (NV6).
- A module button opens its dialog: focus, trap, Esc and "Закрыть" by A764-4. The arrow marks the next lesson of the
  module's own course (`ia.md` A218-4), so a course other than Card 1's has its own. With no arrow in the module,
  focus goes to the first lesson link. A title opens the bare lesson URL, a dot `/quiz` or `/practice` of that lesson.
- "Повторить": loads, focus on the h2 of Card 1 or of the end Card (in the app both have the id `next-lesson-heading`; the
  prototype adds a suffix per state), on `main` when neither shows; fails again, focus on the Alert title.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Главная |
| Cards | Урок: <lesson title>; Проект; Не начат, В процессе, Пройден |
| end Card | Все уроки, которые проверяет платформа, пройдены; Все уроки, которые проверяет платформа, завершены; Открыть курс |
| bars (names) | Прогресс курса; Прогресс проекта; N из M |
| program | Программа обучения; Проект (hidden, before the project's title); ", не начат", ", в процессе", ", пройден" (hidden, after a title); Уроки модуля готовятся |
| dialog | Уроки; #; Название; Квиз; Практика; ". Следующий урок" (hidden); Закрыть; ", пройден" (hidden, after the title) |
| step dots (hidden) | Квиз; Квиз, пройден; Квиз, не пройден (exam mode only, not drawn); Практика; Практика, пройдена; Практика, не пройдена |
| errors, empty | Не удалось загрузить курс; Не удалось загрузить курсы; Прогресс недоступен, показан первый урок; Повторить; В курсе пока нет готовых уроков; Платформа пока не проверяет ни один урок курса |
| mentor remarks | Замечания ментора; Пройдено; Не пройдено; Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора.; Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз. |
| frame | К содержимому; Академия; Моё обучение; Все курсы; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data, shown as written in `course/`: course names, module and lesson titles, the first outcome (backticks included).

## Accessibility notes

- One h1; h2 per card, "Программа обучения", "Замечания ментора", the dialog title; h3 per course.
- A module button's name is its title and state ("Введение в разработку с ИИ, в процессе"; "Проект Итоговый проект:
  календарь звонков, не начат"). Dots and icons are `aria-hidden`; the words beside them say the same.
- The dialog is named by its title, the table by its caption; `th scope` on columns and lesson titles.
- The focus ring of a card is drawn around the whole card.

## Acceptance checks

- AC1: `main` holds in this order: h1 "Главная", the cards, "Программа обучения", "Замечания ментора".
- AC2: Card 1 is first and Card 2 beside it from 768; each has its bar under it; the main action is Card 1, one link
  that covers the card. With no project module there is no Card 2 and Card 1 has the full width, once
  the content is shown; the loading state always has two cards.
- AC3: Card 1 shows the module title, "Урок: <title>", the first outcome, and opens the next lesson of A218-2 (until
  valmlord/academy#810 the page takes list order in place of the newest learner activity); all counted lessons
  finished: the end Card with "Открыть курс", Card 2 stays.
- AC4: Card 2 shows the module found by A764-11, its status by the rule of the dot, and opens its first counted
  lesson that is not finished (none: its first visible lesson).
- AC5: the program is one block, open on load, with a group per course in list order; each module once, with one dot
  by A764-12 and the same state in its name; the project icon only on a project module.
- AC6: a module opens a dialog with the columns "#", "Название", "Квиз", "Практика"; a missing step is an empty cell;
  a closed practice a crossed dot, an ordinary quiz only an empty or a full one; at most one arrow, on the
  next lesson of that course.
- AC7: the dialog opens with focus on the arrow's lesson, else on the first; Esc and "Закрыть" return it to the
  module.
- AC8: `error` shows only the h1 and the Alert in `main`; "Повторить" as in Interactions.
- AC9: Tab order and `F6` landings as in Interactions, in every state.
- AC10: no horizontal scroll of the page or a dialog at 320, 375, 768, 1024, 1280 and 1440, light and dark.
- AC11: "Замечания ментора" is unchanged: AC12 of the #525 notes and F39 hold; it is not rendered in `error`, the root
  error, loading or with no visible lesson.

## Open questions

None on this page; item 4 of A764 "Proposed", the only one still open, does not change it.
