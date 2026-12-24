# Course page (catalog): acceptance notes

From #764 (`design/flows/reference-structure.md`, cited as A764-n; this page: A764-13). These notes replace the #525
notes, which describe the app until the #764 dev issue ships (`git show 2486aa59:design/pages/catalog/acceptance.md`).
Lesson lines, "Чему научитесь", "около N мин" and "Сначала пройдите" leave the page.

## Route

`/courses/[courseId]`; a module at `#[moduleId]` (the `id` of `module.yaml`, e.g. `#introduction`). `<title>` and h1:
the course name; while the course cannot be read both read "Не удалось загрузить курс" (HTTP 200). An unknown course:
the not-found page.

## Prototype

`design/pages/catalog/prototype.html`, states by `#state-<name>`; `prototype.html#<moduleId>` opens `default` with
that module focused. Sample data: the real `ai-for-developers` course, 1 of 37 lessons passed, the same as the
dashboard's `default`.

Prototype limits:
- A lesson link opens the step the bare URL derives, a dot its step; those pages draw one sample lesson.
- Every course link opens this page with course 1. "Повторить" always loads; the second failure is not drawn.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1-F30.5, F3.1, F3.2, F26.1 | the frame, as on the dashboard |
| F33.1 | h1, description, course line |
| F33.2 | the button of the first module |
| F33.3 | the next lesson's link in its dialog |

F6.1 has no element here: the prerequisite shows only on the theory step (F6.2, `catalog.md`).

## Status

Status: ready

## Purpose

Show what one course holds and where the learner stands in it, and open any lesson from its module (F33).

## Layout and breakpoints

Frame page. `main`, in order, `space-8` apart: h1, the muted description and the course line (at most 24rem) in
`.course-header`; then `section.program`, the dashboard's block without a course heading.

- From 768 two columns of modules, down the first and then the second; below it (320, 375) one.
- From 1024 the sidebar; below it "Меню". The dialog as on the dashboard.

## Components

| shadcn | Usage |
|--------|-------|
| Progress | `.course-line`: the text labels the bar (`aria-labelledby`), `aria-valuetext` "N из M" |
| Collapsible, Dialog, Table; module row, dot | as on the [dashboard](../dashboard/acceptance.md) |
| Alert | the course error; its title is the page h1, `tabindex="-1"`, "Повторить" |

## States

| State | Anchor | What shows |
|-------|--------|------------|
| default | `#state-default` | "Пройдено уроков: 1 из 37" with its bar; the first module half, the rest empty, the project with its icon; each module opens its dialog |
| error | `#state-error` | only the Alert: h1 "Не удалось загрузить курс", "Повторить" |

Notes only (F33 error and empty states, `frame-and-steps.md` "Module and course lines"):
- First run: "Пока нет пройденных уроков", the bar at 0, every dot empty.
- Progress not read: "Прогресс недоступен" (`.icon-note`) in the line's place, no bar, no module dots.
- No visible lesson: "В курсе пока нет готовых уроков", every module plain text with "Уроки модуля готовятся". No
  counted lesson: "Платформа пока не проверяет ни один урок курса", no dots.
- One module with no visible lesson: plain text with "Уроки модуля готовятся", its title `tabindex="-1"`.
- Dark scheme: no change of structure.

## Interactions and keyboard

- Tab in `main`: the collapse button, then one stop per module. `F6` lands in `main` on the collapse button, in
  `error` on "Повторить".
- A module button opens the module dialog (A764-4); the arrow marks the next lesson of this course. Focus as on the
  dashboard.
- Arrival with `#<moduleId>` (the module title above a step's h1): the module scrolls into view and its button takes
  focus; a module with no button: its title. The dialog does not open.
- On this page the course's item in "Все курсы" and in the Sheet "Меню" has `aria-current="true"` and a check icon.
- "Повторить": loads, focus on the h1 `#course-title`; fails again, on the error h1; an unknown course, on the
  not-found h1.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | the course name (data); Не удалось загрузить курс |
| course line | Пройдено уроков: N из M; Пока нет пройденных уроков; Платформа пока не проверяет ни один урок курса; В курсе пока нет готовых уроков; Прогресс недоступен |
| program, dialog, step dots | the same rows as the dashboard's Copy table |
| retry | Повторить |
| frame | К содержимому; Академия; Моё обучение; Все курсы; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data, shown as written in `course/`: the course name and description, module and lesson titles.

## Accessibility notes

- One h1 in every state; h2 "Программа обучения"; the dialog title is an h2.
- Names of modules, dots and the table: as on the dashboard. The course bar is the only progressbar.

## Acceptance checks

- AC1: `main` holds in this order: h1 with the course name, the description, the course line with its bar, "Программа
  обучения"; no course heading inside the block.
- AC2: the main action is a module: one button per module in course order, one dot and the same state in its name.
- AC3: a module opens the dialog of AC6 and AC7 of the dashboard.
- AC4: `/courses/<courseId>#<moduleId>` focuses that module's button and scrolls to it, no dialog opens.
- AC5: no lesson line, "Чему научитесь", "около N мин" or "Сначала пройдите" on the page.
- AC6: "Все курсы" marks this course with `aria-current="true"` and a check icon; no sidebar item is current.
- AC7: `error`: `<title>` and h1 "Не удалось загрузить курс", nothing else in `main` but "Повторить", focus as in
  Interactions.
- AC8: no horizontal scroll of the page or a dialog at 320, 375, 768, 1024, 1280 and 1440, light and dark.

## Open questions

None.
