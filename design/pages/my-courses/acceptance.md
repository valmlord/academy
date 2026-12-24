# My courses: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-8, A525-13, F30, F31). New page; it replaces the account page's
section "Мои курсы" (F26.3).

## Route

`/courses`, signed in only. `<title>` and h1 "Мои курсы".

## Prototype

`design/pages/my-courses/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype chrome.
Sample data: the two courses of the repository, "ИИ для разработчиков" (37 counted lessons) and "Claude Certified
Developer - Foundations: подготовка к экзамену" (34), and in `course-empty` a third course "Пробный курс" with no ready
lesson. Prototype limit: every course link opens `../catalog/prototype.html` (course 1) in its
default state, "Пробный курс" too: the catalog prototype draws no course without a ready lesson.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1-F30.5 | the header (A764-16); the sidebar; "Меню"; "Главная" in the Sheet; "Тёмное оформление" |
| F3.1, F3.2, F26.1 | the user menu button; "Выйти"; "Аккаунт" |
| F31.1 | the table |
| F31.2 | the table body (the rows compared) |
| F31.3 | the first course link |

## Status

Status: ready

## Purpose

See every course and how far the learner is in each, and open one (F31). The dashboard shows one course; this page is
where the others are.

## Layout and breakpoints

`.app[data-shell="frame"]`, then `main.page > .column`: h1 "Мои курсы", `space-8`, then the Table (README "Frame and
step layout", "my-courses table"): `th scope="col"` "Курс" and "Прогресс"; each row the course name as a link and its
course line (at least 9rem wide; a course that cannot be read: the name as plain text and the muted "Не удалось
загрузить курс", F31 error states).

- 1280 and 1440: sidebar "Моё обучение" at the left; the table fills the column (at most 48rem).
- 768 and 375: no sidebar and no header links, "Меню" opens the Sheet; the course name wraps inside its cell, the course line keeps its
  9rem, so the table never scrolls sideways at 375 or 320.

## Components

| shadcn | Usage |
|--------|-------|
| Table | `.table-container > table.table`, two columns, rows with no hover |
| Progress | each course bar `role="progressbar"`, `aria-labelledby` its line, `aria-valuetext` "N из M" |
| Alert | the root error (destructive), title h2 `tabindex="-1"`, "Повторить" (secondary sm) |
| Sheet, Toggle, DropdownMenu, sidebar `nav` | the frame; the sidebar item "Мои курсы" has `aria-current="page"` |

## States

| State | Anchor | What shows | Data |
|-------|--------|------------|------|
| default | `#state-default` | two rows: "Пройдено уроков: 1 из 37", "Пройдено уроков: 5 из 34", each with its bar | progress read |
| first-run | `#state-first-run` | both rows "Пока нет пройденных уроков" with the bar at 0 | no progress row |
| course-empty | `#state-course-empty` | the two rows of default and a third, "Пробный курс", whose cell reads "В курсе пока нет готовых уроков" (no bar); the menu "Все курсы" lists three courses | a course with no visible lesson |
| progress-error | `#state-progress-error` | the table stays; every cell of a course with a counted lesson reads "Прогресс недоступен" (`.icon-note`, no bar); a course with no visible or no counted lesson keeps its line (Precedence) | progress cannot be read |
| error | `#state-error` | no table: the Alert "Не удалось загрузить курсы" with "Повторить"; the menu "Все курсы" and the Sheet hold no course, only "Мои курсы" | the root cannot be read |

Notes-only cases (not drawn):
- A course with visible lessons and no counted lesson: its cell reads "Платформа пока не проверяет ни один урок курса",
  no bar.
- A course that cannot be read (`courses.md` Q2): its row keeps its place; "Курс" the name as plain text (ES10
  fallback: the course id), no link; "Прогресс" the muted line "Не удалось загрузить курс" (`p`, `text-sm` muted, no
  icon, no bar), no retry, whatever progress read (a reload retries; its link in the menu "Все курсы" or the Sheet
  opens its course page, whose course error has "Повторить") (`frame-and-steps.md` F31 error states).
- One course: one row. Courses are in the root's order (`courses.md` Q1).
- Session expired (F2.1), the user menu and the Sheet "Меню" open, the dark scheme of every state: as on every frame page.
- No last-activity column and no lesson modal (A525-13, DN-4).

## Interactions and keyboard

- Tab order: skip link, header, "Уведомления" (only with an alert), sidebar (from 64rem), then one Tab per course link
  in row order (a row of a course that cannot be read has none).
- `F6`: "Верхняя панель", "Уведомления" (when non-empty), "Моё обучение" (the sidebar, landing on "Главная"; no stop below
  64rem), `main` (the first course link in row order; `main` itself when no row has a link, every listed course cannot be read;
  "Повторить" in `error`) (`frame-and-steps.md` F31 keyboard path).
- A course name opens `/courses/<courseId>` (F33). Focus on arrival: none (NV6).
- Reached from the sidebar item "Мои курсы", the last item of the menu "Все курсы" or the Sheet "Меню"; a sidebar press
  keeps focus on the pressed item.
- "Повторить" re-reads the root. Loads: focus on the h1 "Мои курсы" (`tabindex="-1"`). Fails again: focus on the Alert
  title. Progress errors have no retry; a reload retries.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Мои курсы |
| column headers | Курс; Прогресс |
| course line | Пройдено уроков: N из M; Пока нет пройденных уроков; Платформа пока не проверяет ни один урок курса; В курсе пока нет готовых уроков; Прогресс недоступен |
| course error | Не удалось загрузить курс |
| root error | Не удалось загрузить курсы |
| retry | Повторить |
| frame | К содержимому; Академия; Моё обучение; Все курсы; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data: course names. Every string is in the `ia.md` register (rows "my-courses (F31, from #525)", "frame (F30, from
#525)"); "Повторить" is an action label.

## Accessibility notes

- One h1; the table has `th scope="col"` headers, so each cell is read with its column name; no caption (the h1 names
  the table's page and the table is the page's only content).
- Each course bar is named by its own line; a cell with no bar holds one muted line.
- The h1 and the error title carry `tabindex="-1"` for the retry focus only.

## Acceptance checks

- AC1: `/courses` has `<title>` and h1 "Мои курсы"; the sidebar item "Мои курсы" has `aria-current="page"`; the header is
  that of A764-16 and no course in it is current.
- AC2: one row per course in the root's order, "Курс" a link to `/courses/<courseId>` for a course that can be read;
  for a course that can be read, "Прогресс" its course line of "Module and course lines" (Precedence under a progress
  error); a course that cannot be read: AC8.
- AC3: each course bar is `role="progressbar"` labelled by its line with `aria-valuetext` "N из M".
- AC4: progress error: the table stays; each cell of a course with a counted lesson reads "Прогресс недоступен"; a
  course with no visible or no counted lesson keeps its content line; a course that cannot be read keeps "Не удалось
  загрузить курс".
- AC5: root error: the table is replaced by "Не удалось загрузить курсы" with "Повторить"; success focuses the h1.
- AC6: the menu "Все курсы" and the sidebar item both open this page.
- AC7: no horizontal scroll at 320, 375, 768, 1280 and 1440, light and dark, in every state.
- AC8: a course that cannot be read keeps its row in the root's order: "Курс" the name as plain text (ES10 fallback:
  the course id), no link and no Tab stop; "Прогресс" the muted line "Не удалось загрузить курс", no bar, no retry.

## Open questions

None.
