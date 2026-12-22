# Catalog (the course page): acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-8, A525-15, F30, F33; `catalog.md` F6 unchanged). These notes replace
the catalog notes of #30-#335, which describe the app that ships until the #525 dev issue does
(`git show 5f52c87:design/pages/catalog/acceptance.md`): the module list with "Доступен", the lesson type, "Другие
курсы" and the top bar with "Главная" or "Курс" leave the page. The header holds no "Главная" and no `aria-current`;
the sidebar's course item has `aria-current="page"` (A525-8, the last row of "Superseded statements").

## Route

`/courses/[courseId]`; a module at `/courses/[courseId]#[moduleId]` (the `module.yaml` `id`, e.g. `#introduction`).
`<title>` and h1: the course name ([A218-7](../../flows/ia.md#A218-7)). While the course cannot be read: `<title>` and
h1 "Не удалось загрузить курс" (HTTP 200). A catalog URL that is a way into the not-found page opens it (`ia.md` page
inventory, not-found Route, HTTP 404).

## Prototype

`design/pages/catalog/prototype.html`. States by `#state-<name>`; `prototype.html#<moduleId>` opens the default state
focused on that module heading (proto.js "In-page anchors"). The "Prototype states" bar is prototype chrome. Sample data:
the real `ai-for-developers` course (6 modules, 37 counted lessons, titles, minutes, outcomes and prerequisites from
`course/`). The description drops the sentence that names another school's course: it reads "Работа с ИИ-агентами в
реальной разработке: контекст и харнесс, Spec Driven Development, паттерны агентной разработки, оркестрация
субагентов, итоговый проект и работа с legacy." The app shows `course.yaml` `description`, so the same sentence leaves
`course/ai-for-developers/course.yaml` (a content change outside `design/`).

Prototype limits:
- A started lesson's line opens `../lesson-practice/prototype.html`, any other `../lesson-theory/prototype.html` (the
  bare lesson URL's redirect, rows 1-3); those prototypes draw one sample lesson.
- Both course links of the sidebar open this page with course 1.
- The page script sets `<title>` to "Не удалось загрузить курс" in `#state-error`, as the app's metadata does.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1-F30.5 | the header; the sidebar; "Меню"; "Главная" in the Sheet; "Тёмное оформление" |
| F3.1, F3.2, F26.1 | the user menu button; "Выйти"; "Аккаунт" |
| F33.1 | the course header: h1, description, course line |
| F33.2 | the lesson list of module 00 |
| F33.3 | the first lesson line (a link to the bare lesson URL) |
| F6.1 | the first "Сначала пройдите" note |

F6.2-F6.3 happen on the theory step (`lesson-theory`).

## Status

Status: ready

## Purpose

Show what the course holds and where the learner stands in it, and open any lesson in one press (F33). Prerequisites
warn and never lock (F6). On this page a note shows only where the order does not already say it (F6.1 "From #525").

## Layout and breakpoints

`.app[data-shell="frame"]`, then `main.page > .column`, `space-10` apart: the course header (h1, the description in
muted text, the course line at most 24rem wide), then one `section` per module, `space-10` apart: h2 "NN. Module title"
(`text-xl`), "Чему научитесь" (a closed disclosure, `.outcomes`), the lesson lines (`.item-group`).

- 1280 and 1440: sidebar at the left, the column (at most 48rem) beside it.
- 768 and 375: no sidebar, "Меню" opens the Sheet; below 30rem a lesson line puts "Следующий урок" and the status label
  under the title, and the note "Сначала пройдите" under them, starting at the title's edge.
- No horizontal scroll at 320.

## Components

| shadcn | Usage |
|--------|-------|
| Item | `a.item.lesson-line`: status icon, "NN. Title", "около N мин", `.item-actions` with Badge "Следующий урок" (next lesson only) and the status label; `.item-note` "Сначала пройдите: <links>" after the link in the same `li` |
| Badge | "Следующий урок" (default variant), once per page |
| Collapsible | "Чему научитесь" per module: a ghost sm Button inside the h3, `aria-expanded="false"` on load, the outcomes list `hidden`; built as a Button with the list `hidden`, not the Radix Collapsible (Radix drops `aria-controls` and the content while closed) |
| Progress | the course bar (`role="progressbar"`, `aria-labelledby` its line, `aria-valuetext` "N из M") |
| Alert | the course error (destructive), its title the page h1 (`tabindex="-1"`), "Повторить" (secondary sm) |
| Sheet, Toggle, DropdownMenu, sidebar `nav` | the frame (README "Header rules", "Frame and step layout") |

No module line on this page (A525-15 gives the course line only), no lesson type, no module status.

## States

| State | Anchor | What shows | Data |
|-------|--------|------------|------|
| default | `#state-default` | "Пройдено уроков: 1 из 37"; 00/01 "Пройден", 00/02 "В процессе" with "Следующий урок", the rest "Не начат"; a "Сначала пройдите" note only on the lessons with a missing prerequisite other than the line directly above: 00/04, 00/06, 04/01, 05/02, 05/03 | 00/01 passed, 00/02 started |
| first-run | `#state-first-run` | "Пока нет пройденных уроков" with the bar at 0; every line "Не начат"; 00/01 marked "Следующий урок" (no prerequisites, no note); notes on the same five lessons as `default` | no progress row |
| prerequisite | `#state-prerequisite` | 00/01 "Пройден", 00/02 "Не пройден", 00/03 "В процессе" with "Следующий урок" and "Сначала пройдите: Устройство агента: цикл, харнесс, инструменты, MCP" under it: the next lesson keeps its note although the missing lesson is directly above; the other notes as `default` | the next lesson's prerequisite is finished and not passed |
| no-lessons | `#state-no-lessons` | the course header with "В курсе пока нет готовых уроков" (no bar); each module: its h2, "Чему научитесь", "Уроки модуля готовятся" | no visible lesson |
| error | `#state-error` | only the Alert: h1 "Не удалось загрузить курс", "Повторить" | the URL's course cannot be read |

Notes-only cases (not drawn):
- Progress cannot be read: the course line reads "Прогресс недоступен" (a course with a counted lesson; otherwise its
  content line, Precedence) (`.icon-note`, no bar); lines show no status
  icon, no label, no "Следующий урок" and no "Сначала пройдите" note (F6 error states); lessons stay links.
- A course with visible lessons and no counted lesson: course line "Платформа пока не проверяет ни один урок курса", no
  bar, no "Следующий урок"; lines keep their status.
- A module with no visible lesson in a course that has others: that module alone reads "Уроки модуля готовятся".
- Root cannot be read: the same course error; the sidebar shows "Главная" and "Мои курсы" only.
- Session expired (F2.1), the user menu and the Sheet "Меню" open, the dark scheme of every state: as on every frame page.

## Interactions and keyboard

- Tab order: skip link, header, "Уведомления" (only with an alert), sidebar (from 64rem), then `main`: per module
  "Чему научитесь", then each lesson link followed by its note's links.
- `F6`: "Верхняя панель", "Уведомления" (when non-empty), "Меню" (the sidebar, landing on "Главная"; no stop below
  64rem), `main` (the first "Чему научитесь"; "Повторить" in `error`).
- A lesson line or a note link opens the bare lesson URL `/courses/<courseId>/lessons/<lessonId>`, which redirects to
  the derived step (A525-3). Focus on arrival: none (NV6).
- "Чему научитесь": Enter or Space toggles the list; `aria-expanded` follows; focus stays on the button.
- Arrival with `#<moduleId>` (the lesson module crumb): focus on that module's h2 (`tabindex="-1"`), scrolled to the top;
  the `section` carries the module id, its h2 `<moduleId>-heading` (`tabindex="-1"`).
- Sidebar: the course item of this page has `aria-current="page"`; "Главная" `/`, "Мои курсы" `/courses`, another course
  `/courses/<courseId>`.
- "Повторить" re-reads the course. Loads: the course page, focus on its h1 `#course-title`. Fails again: focus on the
  error h1. A way into the not-found page: its h1 (`ia.md` R2 page-level retry table).

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | the course name (data); Не удалось загрузить курс |
| course line | Пройдено уроков: N из M; Пока нет пройденных уроков; Платформа пока не проверяет ни один урок курса; В курсе пока нет готовых уроков; Прогресс недоступен |
| module disclosure | Чему научитесь |
| lesson line | NN. <lesson title>; около N мин; Следующий урок |
| lesson status | Не начат; В процессе; Пройден; Не пройден |
| prerequisite note | Сначала пройдите: <lesson title>, <lesson title> |
| empty module | Уроки модуля готовятся |
| retry | Повторить |
| frame | К содержимому; Академия; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data: the course name and description, module titles, outcomes, lesson titles. Every string is in the `ia.md` register
(rows "catalog (F33, from #525)", "frame (F30, from #525)").

## Accessibility notes

- Landmarks: banner, "Уведомления" (when non-empty), `nav` "Меню" (from 64rem), `main`. One h1; h2 per module; h3
  "Чему научитесь" holding its button.
- Each module is a `section` labelled by its h2; the lesson list is labelled by the same h2.
- Status: icon `aria-hidden` plus the visible label inside the link's name; the note is outside the link so its links
  are not nested.
- The prerequisite note's links come right after their lesson link in Tab order (F6 keyboard path).
- The course bar is the only exposed progressbar.

## Acceptance checks

- AC1: `<title>` and h1 are the course name; the sidebar item of this course has `aria-current="page"`; the header holds no
  "Главная", no "Курс", no `aria-current`.
- AC2: under the description, the course line follows "Module and course lines" (bar semantics as AC5 of the dashboard).
- AC3: modules appear in course order as `section`s with h2 "NN. Title" and a closed "Чему научитесь"; no module list at
  the top, no "Доступен", no lesson type, no "Другие курсы".
- AC4: each visible lesson is one link with number, title and "около N мин", and with its status icon and label while
  progress is read; when progress is read and the course has a next lesson (ADR-0007 rule 8), exactly one line, that
  lesson, carries "Следующий урок"; under a progress error, with every counted lesson finished, or with no counted
  lesson, none does.
- AC5: a lesson shows "Сначала пройдите:" (after its link, one link per prerequisite not passed) when it is the next
  lesson and a prerequisite is not passed, or when a prerequisite not passed is not the lesson directly above it in course
  order; a lesson whose only missing prerequisite is the lesson directly above shows none; none while progress cannot be
  read (F6.1).
- AC6: a lesson link opens the bare lesson URL; arrival with `#<moduleId>` focuses that module's h2.
- AC7: no visible lesson: "В курсе пока нет готовых уроков" and each module "Уроки модуля готовятся".
- AC8: course error: `<title>` and h1 "Не удалось загрузить курс". "Повторить" focuses the course h1 on success, the
  error h1 when it fails again, and the not-found h1 when the read shows a way into the not-found page (`ia.md` R2
  page-level retry table).
- AC9: below 1024px "Меню" opens the Sheet "Меню"; the sidebar is not rendered.
- AC10: no horizontal scroll at 320, 375, 768, 1280 and 1440, light and dark, in every state.

## Open questions

None.
