# Dashboard: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-8, A525-14, F30, F32). These notes replace the dashboard notes of
#30-#335, which describe the app that ships until the #525 dev issue does (`git show 5f52c87:design/pages/dashboard/acceptance.md`);
their course blocks, "Последние попытки" layout and long state list are superseded here. The header no longer holds
"Главная" and nothing in it carries `aria-current`: "Главная" is the sidebar item with `aria-current="page"` (A525-8,
the last row of "Superseded statements").

## Route

`/`, signed in only. `<title>` and h1 "Главная".

## Prototype

`design/pages/dashboard/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype chrome
(English). Sample data: the real `ai-for-developers` course (6 modules, 37 counted lessons, titles and minutes from
`course/`) as the Card course, and the second course of the root in the sidebar.

Prototype limits:
- Every lesson link opens a step prototype: a started lesson `../lesson-practice/prototype.html`, any other lesson
  `../lesson-theory/prototype.html` (the bare lesson URL's redirect, "Which step the bare URL opens", rows 1-3). Those
  prototypes draw one sample lesson whatever lesson was pressed.
- Both course links of the sidebar open `../catalog/prototype.html`, which draws course 1.
- The end Card's h2 has its own id here (`next-lesson-heading-end`); the app keeps the one id `next-lesson-heading` for
  both Cards, as it ships.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F30.1 | the header |
| F30.2 | the sidebar `nav` "Меню" |
| F30.3 | "Меню" in the header (below the sidebar breakpoint) |
| F30.4 | "Главная" in the Sheet "Меню" |
| F30.5 | the toggle "Тёмное оформление" |
| F3.1, F3.2, F26.1 | the user menu button; "Выйти"; "Аккаунт" |
| F32.1 | the "Следующий урок" Card |
| F32.2 | the course line with the link "Мои курсы" (the program follows it) |
| F32.3 | "Продолжить" |
| F32.4 | the first lesson line of the program (a bare lesson URL) |

F31 starts from the link "Мои курсы". F18.3-F18.5 ("Последние попытки", "Где трудно", the cost total) are not drawn:
they ship with #35 and #37 and then follow the program (`progress.md` "From #525").

## Status

Status: ready

## Purpose

Say in one look what to study next and open it, show how far the learner is in the course, and show the whole program
of that course with each lesson's status (F32). Other courses are one click away in the sidebar and on "Мои курсы".

## Layout and breakpoints

`.app[data-shell="frame"]`: header, "Уведомления", `.frame` with the sidebar and `main.page > .column`
(README "Frame and step layout"). In `main`, `space-10` apart: h1 "Главная"; the Card (when one shows: not in the course or root error, the no-lessons
Empty, loading, or when no listed course counts a lesson); the course summary (the course
line, then "Мои курсы" at its end, wrapping under it when narrow); "Программа обучения" (h2) with one group per module,
`space-8` apart: h3 "NN. Module title", the module line (at most 20rem wide), the lesson lines.

- 1280 and 1440: the sidebar (16rem) at the left, the column (at most 48rem) starts beside it with `space-10` gutters.
- 768 and 375: no sidebar; "Меню" in the header opens the Sheet "Меню". The column takes the width less the gutters; a
  lesson line puts "Следующий урок" and its status label under the title below 30rem.
- No horizontal scroll at 320.

## Components

| shadcn | Usage |
|--------|-------|
| Card | "Следующий урок": h2 `card-title` (`tabindex="-1"`), the course name (`card-description`), the lesson title (`text-xl` 600), its first outcome (muted), "около N мин" (muted sm), footer with one Button; the end Card: title, course name, "Открыть курс" (outline) |
| Button | "Начать" / "Продолжить" (default, a link); "Открыть курс" (outline, a link); "Повторить" (secondary sm) |
| Progress | the course bar (`role="progressbar"`, `aria-labelledby` its line, `aria-valuetext` "N из M"); each module bar `aria-hidden="true"` ("Module and course lines") |
| Item | `.item-group` of `a.item.lesson-line` per module: status icon, "NN. Title", `.item-actions` with Badge "Следующий урок" on the next lesson and the status label. The dashboard program leaves out "около N мин" (an `.item-content` with the title only), so 37 lines stay one line each at full width |
| Badge | "Следующий урок" (default variant) |
| Alert | the course error (destructive), title h2 `tabindex="-1"`, "Повторить" in `.alert-actions` |
| Empty | no visible lesson: course name, "В курсе пока нет готовых уроков", the link "Мои курсы" |
| Skeleton | the loading state, notes-only: seven Skeletons, a Card of three and four lines below it, in one `aria-hidden` wrapper |
| Sheet, Toggle, DropdownMenu | the frame: "Меню", "Тёмное оформление", the user menu (README "Header rules") |
| custom sidebar `nav` | "Главная" (`aria-current="page"`), "Мои курсы", the course names under it |

## States

| State | Anchor | What shows | Data |
|-------|--------|------------|------|
| default | `#state-default` | Card with "Устройство агента: цикл, харнесс, инструменты, MCP", its first outcome, "около 60 мин", "Продолжить"; "Пройдено уроков: 1 из 37"; the program: 00/01 "Пройден", 00/02 "В процессе" with "Следующий урок", the rest "Не начат"; module lines "1 из 6 уроков", "0 из 7 уроков", ... | next lesson started (R5) |
| first-run | `#state-first-run` | Card with "Модель, уровень ризонинга и локальные модели", "Начать"; "Пока нет пройденных уроков" with the bar at 0 (`aria-valuetext` "0 из 37"); every module line "0 из M уроков"; 00/01 marked "Следующий урок" | no progress row |
| all-done | `#state-all-done` | the end Card "Все уроки, которые проверяет платформа, пройдены" with "Открыть курс"; "Пройдено уроков: 37 из 37"; every line "Пройден", no "Следующий урок" | every counted lesson passed |
| no-lessons | `#state-no-lessons` | no Card, no course line, no program: the Empty with the course name, "В курсе пока нет готовых уроков" and "Мои курсы" | no visible lesson in any course |
| error | `#state-error` | the course error in the place of the Card, the course line and the program; "Повторить" | the Card course cannot be read |

Notes-only cases (not drawn):
- Root cannot be read: the same Alert with the title "Не удалось загрузить курсы" (h2, `tabindex="-1"`); the sidebar
  shows "Главная" and "Мои курсы" only (F30 error states).
- Progress cannot be read: the Card reads "Начать" on the first counted lesson of the first listed course that counts
  one (no lesson reads as started without progress) with the line "Прогресс недоступен, показан первый урок" (an
  `.icon-note` in the Card); when no listed course counts a lesson, no Card. The course line becomes "Прогресс
  недоступен" (a course with a counted lesson; otherwise its content line, Precedence) (`.icon-note`, no bar); the program shows no module lines, no status icons, no labels and no "Следующий
  урок".
- Every counted lesson finished, one or more "Не пройден": the end Card reads "Все уроки, которые проверяет платформа,
  завершены".
- No listed course counts a lesson, and the shown course has visible lessons: no Card; the course line "Платформа пока
  не проверяет ни один урок курса", the program as drawn, each module line the module row caption alone ("Module and
  course lines"). `F6` to `main` lands on "Мои курсы"; Tab: "Мои курсы", then the lesson lines.
- Loading: the h1 "Главная" and the status container, then seven `aria-hidden` Skeletons, a Card of three and four
  lines below it, as #334 shipped them (`ia.md` "Rules (#218)" row "loading", LD1-LD5); nothing focusable, `F6` to
  `main` lands on `main`.
- A module with visible lessons and no counted lesson: its module line is the module row caption alone; a module with no
  visible lesson: its group holds "Уроки модуля готовятся" instead of lessons ("Module and course lines").
- Session expired (F2.1), the user menu open, the Sheet "Меню" open, the dark scheme of every state: as on every frame
  page (README "Header rules", "Frame and step layout").

## Interactions and keyboard

- Tab order: "К содержимому", "Академия", "Меню" (below 64rem), "Тёмное оформление", the user menu, "Уведомления"
  (only with an alert), the sidebar links (from 64rem), then `main`: the Card button (when a Card shows), "Мои курсы", the lesson
  lines in course order.
- `F6` (and Ctrl+Shift+. / Ctrl+Shift+,): "Верхняя панель" ("Академия"), "Уведомления" (when non-empty), "Меню" (the
  sidebar, landing on "Главная"; no stop below 64rem), `main` (the Card button; "Открыть курс"
  in `all-done`; "Повторить" in `error` and the root error; "Мои курсы" in `no-lessons` and when no listed course
  counts a lesson (no Card); `main` itself while loading) (`frame-and-steps.md` F32 keyboard path).
- "Начать", "Продолжить" and every lesson line open the bare lesson URL `/courses/<courseId>/lessons/<lessonId>`, which
  redirects to the derived step (A525-3). Focus on arrival: none (NV6, the pressed link leaves with the page).
- "Открыть курс" (end Card): `/courses/<courseId>`. "Мои курсы": `/courses` (F31).
- Sidebar: "Главная" `/`, "Мои курсы" `/courses`, each course name `/courses/<courseId>`. A press keeps the sidebar;
  focus stays on the pressed link ("Focus after a step change", other arrivals).
- "Меню" opens the Sheet "Меню": focus on "Главная", trapped, Esc or "Закрыть" closes it onto "Меню", a link press
  closes it at the press ("The two Sheets").
- "Тёмное оформление" (`aria-pressed`) switches the scheme at once and keeps the choice in the browser (A525-9).
- "Повторить" re-reads the page. Loads: focus on the Card heading `#next-lesson-heading` (or the end Card's heading, or
  `main` when no Card shows). Fails again: focus on the Alert title. The prototype simulates the load.

## Copy

| Key | Russian text |
|-----|--------------|
| title, h1 | Главная |
| Card heading | Следующий урок |
| Card buttons | Начать; Продолжить |
| duration | около N мин |
| end Card titles | Все уроки, которые проверяет платформа, пройдены; Все уроки, которые проверяет платформа, завершены |
| end Card button | Открыть курс |
| course line | Пройдено уроков: N из M; Пока нет пройденных уроков; Платформа пока не проверяет ни один урок курса; В курсе пока нет готовых уроков; Прогресс недоступен |
| link after the course line | Мои курсы |
| program heading | Программа обучения |
| module line | N из M уроков; the module row caption forms (`ia.md` row "dashboard (F4, F18, F20, F21)"); Уроки модуля готовятся |
| marker | Следующий урок |
| lesson status | Не начат; В процессе; Пройден; Не пройден |
| errors | Не удалось загрузить курс; Не удалось загрузить курсы; Прогресс недоступен, показан первый урок |
| retry | Повторить |
| frame | К содержимому; Академия; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data, not copy: course names, module and lesson titles, the first outcome, the email. Every string above is in the
`ia.md` register (rows "dashboard (F32, from #525)", "frame (F30, from #525)", the action labels).

## Accessibility notes

- Landmarks: banner, "Уведомления" (a region only while it holds an alert), `nav` "Меню" (the sidebar, from 64rem),
  `main`. One h1; h2 for the Card, the course error and "Программа обучения"; h3 per module.
- Each module group is a `section` labelled by its h3; its `ul` is labelled by the same h3.
- The lesson status is an `aria-hidden` icon plus the visible label in the line's name, never colour alone; "Следующий
  урок" is text in the name, not colour.
- The course bar is the only exposed progressbar; module bars are `aria-hidden` because their line says the numbers.
- The Card heading and the error title have `tabindex="-1"` for the retry focus only; they are no Tab stop.
- Light by default in the app whatever the OS (A525-9); the prototype follows the OS scheme until the toggle is used.

## Acceptance checks

- AC1: `<title>` and the one h1 read "Главная"; the header holds no "Главная" and no `aria-current`; the sidebar item
  "Главная" has `aria-current="page"`.
- AC2: with a next lesson, `main` shows in order: the Card, the course line with "Мои курсы", "Программа обучения".
- AC3: when a Card with a next lesson shows, it names the course, the lesson title, its first outcome and "около N
  мин"; its button reads "Начать" for a lesson not started (R5) and "Продолжить" otherwise, and opens the bare lesson
  URL.
- AC4: the program lists every module of the shown course (the Card's course; with no Card, the first listed course
  with a visible lesson) in course order, each with its h3. A module with no visible lesson holds "Уроки модуля
  готовятся" instead of lessons and no module line, whether progress is read or not; any other module shows its module
  line while progress is read and each visible lesson as one link, with its status icon and label while progress is
  read. When a Card with a next lesson shows and progress is read, exactly one line carries "Следующий урок", the
  Card's lesson; with the end Card, with no Card or under a progress error, none does.
- AC5: the course bar is `role="progressbar"` labelled by its line, `aria-valuetext` "N из M"; first run reads "Пока нет
  пройденных уроков" with the bar at 0; module bars are `aria-hidden`.
- AC6: with progress read and at least one counted lesson, every counted lesson of every listed course finished shows
  the end Card with "Открыть курс", the program stays.
- AC7: no visible lesson shows no Card and no program, only the course name, "В курсе пока нет готовых уроков" and "Мои
  курсы".
- AC8: the course error replaces the Card, the course line and the program; "Повторить" re-reads and focuses the Card
  heading on success (or `main` when no Card shows, as the "Повторить" line says), the error title on a second
  failure.
- AC9: below 1024px the sidebar is not rendered and "Меню" opens the Sheet with the same items; Esc returns focus to
  "Меню"; a link press closes it.
- AC10: `F6` stops as in Interactions and keyboard; Tab reaches the Card button (when a Card shows), "Мои курсы" and every
  lesson line.
- AC11: no horizontal scroll at 320, 375, 768, 1280 and 1440, light and dark, in every state.

## Open questions

None.
