# Dashboard: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-8, A525-14, F30, F32). These notes replace the dashboard notes of
#30-#335, which describe the app that ships until the #525 dev issue does (`git show 5f52c87:design/pages/dashboard/acceptance.md`);
their course blocks, "Последние попытки" layout and long state list are superseded here. The header no longer holds
"Главная" and nothing in it carries `aria-current`: "Главная" is the sidebar item with `aria-current="page"` (A525-8,
the last row of "Superseded statements"). From #102 (`design/flows/progress.md` F39) they also draw the section "Замечания
ментора" after the program, which ships with the F39 dev issue (`ia.md` FU46); before it, nothing of F39 renders.

## Route

`/`, signed in only. `<title>` and h1 "Главная".

## Prototype

`design/pages/dashboard/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype chrome
(English). Sample data: the real `ai-for-developers` course (6 modules, 37 counted lessons, titles and minutes from
`course/`) as the Card course, and the second course of the root in the sidebar. The mentor remarks of `default` are
rubric results of 00/04 "Контекст-инжиниринг. Планирование и исполнение" and 00/05 "Память агента и AGENTS.md", the
module 00 lessons with a rubric check (`seven-twenty` has none, so every row names "ИИ для разработчиков"); a run
starts a lesson (R5), so both read "В процессе" in `default`'s program and no other figure of `default` changes.

Prototype limits:
- Every lesson link opens a step prototype: a started lesson `../lesson-practice/prototype.html`, any other lesson
  `../lesson-theory/prototype.html` (the bare lesson URL's redirect, "Which step the bare URL opens", rows 1-3). Those
  prototypes draw one sample lesson whatever lesson was pressed.
- Both course links of the sidebar open `../catalog/prototype.html`, which draws course 1.
- The end Card's h2 has its own id here (`next-lesson-heading-end`); the app keeps the one id `next-lesson-heading` for
  both Cards, as it ships.
- Every "Замечания ментора" row opens `../lesson/prototype.html?tab=checks&attempt=<id>#state-history-cost-deep-link-4`:
  the lesson prototype, which stays normative for the practice step's history (lesson-practice acceptance, intro), in
  its deep-link row 1 state for the attempt №4 of lesson 00/01, which holds both rubric results ("Качество плана",
  "Качество AGENTS.md"), expanded and focused. lesson-practice draws no history. The app opens the row's own lesson
  and attempt (Interactions).
- `all-done` draws the remarks' error form and `first-run` its empty form; the error form can come with any content
  state (F39 "States of the section"). The catalog prototype draws its own progress: there 00/04 and 00/05 read "Не
  начат".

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
| F39.1 | `section#mentor-remarks` "Замечания ментора" (from the F39 dev issue) |
| F39.2 | the first remark row (`li`) |
| F39.3 | the first remark row's link (the attempt deep link) |

F31 starts from the link "Мои курсы". F18.3-F18.5 ("Последние попытки", "Где трудно", the cost total) are not drawn:
when a later task builds them they follow "Замечания ментора" (program, F39, then F18.3, F18.4, F18.5; `progress.md`
F39 "Not built in #102").

## Status

Status: ready

"Замечания ментора" (F39, #102) is covered by this status: dev builds it from these notes with the F39 dev issue.

## Purpose

Say in one look what to study next and open it, show how far the learner is in the course, and show the whole program
of that course with each lesson's status (F32). Other courses are one click away in the sidebar and on "Мои курсы".
From the F39 dev issue: show what the mentor said lately, in every course, and lead back to the attempt (F39).

## Layout and breakpoints

`.app[data-shell="frame"]`: header, "Уведомления", `.frame` with the sidebar and `main.page > .column`
(README "Frame and step layout"). In `main`, `space-10` apart: h1 "Главная"; the Card (when one shows: not in the course or root error, the no-lessons
Empty, loading, or when no listed course counts a lesson); the course summary (the course
line, then "Мои курсы" at its end, wrapping under it when narrow); "Программа обучения" (h2) with one group per module,
`space-8` apart: h3 "NN. Module title", the module line (at most 20rem wide), the lesson lines; from the F39 dev issue
"Замечания ментора" (h2) last, its rows, empty text or error text `space-2` below the h2 (`.stack[data-gap="2"]`).
- Remark rows: one Item link per remark, full column width, the status icon at the start, then one line per field:
  lesson title (`item-title`), course name, date and time, outcome word, excerpt (each `item-description`, muted
  text-sm); the excerpt wraps, nothing is clamped (the server cut keeps it at 163 characters at most). Measured
  heights of the longest sample row (row 5, its title on two lines at 375 and its excerpt 162 characters), in Playwright
  1.64.1 `chromium_headless_shell-1248` and WebKit 2370, default headless launch, no scrollbar taking width (`innerWidth -
  clientWidth` 0): 250px at 375x900 and 166px at 1440x900 (the other rows 166-226px at 375, 146-166px at 1440); the
  five rows together 1058px at 375 and 810px at 1440. 160 characters is kept: at 375 the longest excerpt is five
  lines and the whole row about a third of a 375x667 screen, which still shows the row's title and outcome with
  the text, while a shorter cut would end most real messages before their point.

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
| Item | `.item-group` of `a.item.lesson-line` per module: status icon, "NN. Title", `.item-actions` with Badge "Следующий урок" on the next lesson and the status label. The dashboard program leaves out "около N мин" (an `.item-content` with the title only), so 37 lines stay one line each at full width. "Замечания ментора" (F39): `.item-group` of `a.item` (the attempt row composition of F18.3, README "Attempt row"): `status-icon` (`success` for "Пройдено", `destructive` for "Не пройдено", the history panel's mapping), `.item-content` with `.item-title` (lesson title) and four `.item-description` lines (course name, `time`, outcome word, excerpt), the ". " joins in `.sr-only-inline` |
| Badge | "Следующий урок" (default variant) |
| Alert | the course error (destructive), title h2 `tabindex="-1"`, "Повторить" in `.alert-actions` |
| Empty | no visible lesson: course name, "В курсе пока нет готовых уроков", the link "Мои курсы"; the remarks' empty text (an `.empty` with one `.empty-description`, as F18.3's) |
| icon-note | the remarks' error text: `p.icon-note` with the `info` status icon, the info form of the progress error |
| Skeleton | the loading state, notes-only: seven Skeletons, a Card of three and four lines below it, in one `aria-hidden` wrapper |
| Sheet, Toggle, DropdownMenu | the frame: "Меню", "Тёмное оформление", the user menu (README "Header rules") |
| custom sidebar `nav` | "Главная" (`aria-current="page"`), "Мои курсы", the course names under it |

## States

| State | Anchor | What shows | Data |
|-------|--------|------------|------|
| default | `#state-default` | Card with "Устройство агента: цикл, харнесс, инструменты, MCP", its first outcome, "около 60 мин", "Продолжить"; "Пройдено уроков: 1 из 37"; the program: 00/01 "Пройден", 00/02 "В процессе" with "Следующий урок", 00/04 and 00/05 "В процессе", the rest "Не начат"; module lines "1 из 6 уроков", "0 из 7 уроков", ...; "Замечания ментора" with 5 rows (the cap), 00/05 and 00/04, newest first, "Пройдено" and "Не пройдено", rows 1 and 5 cut with "..." | next lesson started (R5); 5 or more qualifying remarks |
| first-run | `#state-first-run` | Card with "Модель, уровень ризонинга и локальные модели", "Начать"; "Пока нет пройденных уроков" with the bar at 0 (`aria-valuetext` "0 из 37"); every module line "0 из M уроков"; 00/01 marked "Следующий урок"; "Замечания ментора" with its empty text | no progress row; no remark |
| all-done | `#state-all-done` | the end Card "Все уроки, которые проверяет платформа, пройдены" with "Открыть курс"; "Пройдено уроков: 37 из 37"; every line "Пройден", no "Следующий урок"; "Замечания ментора" with its error text | every counted lesson passed; the remarks read failed |
| no-lessons | `#state-no-lessons` | no Card, no course line, no program: the Empty with the course name, "В курсе пока нет готовых уроков" and "Мои курсы"; no "Замечания ментора" | no visible lesson in any course |
| error | `#state-error` | the course error in the place of the Card, the course line and the program; "Повторить"; no "Замечания ментора" | the Card course cannot be read |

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
- "Замечания ментора" (from the F39 dev issue) renders in the states that render the program: `default`, `first-run`,
  `all-done` and the notes-only cases "Progress cannot be read", "Every counted lesson finished, one or more "Не
  пройден"" and "No listed course counts a lesson"; in each it shows its own state (rows, empty or error), whatever the
  rest of the page shows. It is not rendered in `no-lessons`, `error`, the root error or loading. Its read never turns
  the page into the course or root error. 1 to 4 rows: as `default` with fewer `li`.

## Interactions and keyboard

- Tab order: "К содержимому", "Академия", "Меню" (below 64rem), "Тёмное оформление", the user menu, "Уведомления"
  (only with an alert), the sidebar links (from 64rem), then `main`: the Card button (when a Card shows), "Мои курсы", the lesson
  lines in course order, then (from the F39 dev issue) each "Замечания ментора" row in list order. The section's empty
  and error texts hold nothing focusable. `F6` is unchanged: every state that renders the section has a focusable
  element before it.
- `F6` (and Ctrl+Shift+. / Ctrl+Shift+,): "Верхняя панель" ("Академия"), "Уведомления" (when non-empty), "Меню" (the
  sidebar, landing on "Главная"; no stop below 64rem), `main` (the Card button; "Открыть курс"
  in `all-done`; "Повторить" in `error` and the root error; "Мои курсы" in `no-lessons` and when no listed course
  counts a lesson (no Card); `main` itself while loading) (`frame-and-steps.md` F32 keyboard path).
- "Начать", "Продолжить" and every lesson line open the bare lesson URL `/courses/<courseId>/lessons/<lessonId>`, which
  redirects to the derived step (A525-3). Focus on arrival: none (NV6, the pressed link leaves with the page).
- "Открыть курс" (end Card): `/courses/<courseId>`. "Мои курсы": `/courses` (F31).
- A "Замечания ментора" row (F39.3): the attempt deep link (`ia.md` "Attempt deep link", row 1),
  `/courses/<courseId>/lessons/<lessonId>/practice?tab=checks&attempt=<attemptId>` of the remark's course, lesson and
  attempt: the practice step opens Проверки with that attempt expanded and focused (F19 entry). Focus on leaving: none
  (NV6). The section is never re-read in the background and nothing in it is live or moves focus.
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
| mentor remarks heading (F39) | Замечания ментора |
| mentor remarks empty text | Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора. |
| mentor remarks error text | Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз. |
| mentor remark row | no label of its own; its name is its fields joined by ". ": lesson title (data), course name (data), date and time (data, "3 ноября, 18:40"; the year after the month when not the current year), the outcome word "Пройдено" or "Не пройдено" (set "check status"), the excerpt (data). Example: "Память агента и AGENTS.md. ИИ для разработчиков. 3 ноября, 18:40. Не пройдено. В AGENTS.md нет команд проверки: как агент узнает, что сборка прошла?" |
| frame | К содержимому; Академия; Меню; Тёмное оформление; Главная; Мои курсы; Закрыть; Аккаунт; Выйти; Уведомления (hidden) |

Data, not copy: course names, module and lesson titles, the first outcome, the email, a remark's date and time and its
excerpt. Every string above is in the `ia.md` register (rows "dashboard (F32, from #525)", "frame (F30, from #525)",
"dashboard, mentor remarks (F39, #102)", the set "check status", the action labels).

## Accessibility notes

- Landmarks: banner, "Уведомления" (a region only while it holds an alert), `nav` "Меню" (the sidebar, from 64rem),
  `main`. One h1; h2 for the Card, the course error, "Программа обучения" and "Замечания ментора"; h3 per module.
- "Замечания ментора" is a `section` labelled by its h2 (a region), and its `ul` is labelled by the same h2, so a screen
  reader reads "Замечания ментора, список, 5 элементов". Each row's name is its visible text in DOM order (WCAG 2.5.3);
  the status icon is `aria-hidden` and the outcome word says the same in text; the joins ". " are `.sr-only-inline`
  inside the field spans; the excerpt is last. Measured in Chromium and WebKit (Playwright 1.64.1, fresh load of
  `#state-default`, nothing focused): the third row's name equals the Copy example. The section is not live.
- Each module group is a `section` labelled by its h3; its `ul` is labelled by the same h3.
- The lesson status is an `aria-hidden` icon plus the visible label in the line's name, never colour alone; "Следующий
  урок" is text in the name, not colour.
- The course bar is the only exposed progressbar; module bars are `aria-hidden` because their line says the numbers.
- The Card heading and the error title have `tabindex="-1"` for the retry focus only; they are no Tab stop.
- Light by default in the app whatever the OS (A525-9); the prototype follows the OS scheme until the toggle is used.

## Acceptance checks

- AC1: `<title>` and the one h1 read "Главная"; the header holds no "Главная" and no `aria-current`; the sidebar item
  "Главная" has `aria-current="page"`.
- AC2: with a next lesson, `main` shows in order: the Card, the course line with "Мои курсы", "Программа обучения", and
  from the F39 dev issue "Замечания ментора".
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
- AC10: `F6` stops as in Interactions and keyboard; Tab reaches the Card button (when a Card shows), "Мои курсы", every
  lesson line and then (from the F39 dev issue) every "Замечания ментора" row, in that order.
- AC11: no horizontal scroll at 320, 375, 768, 1280 and 1440, light and dark, in every state.
- AC12 (from the F39 dev issue): "Замечания ментора" is `section#mentor-remarks` labelled by `h2#mentor-remarks-heading`,
  after "Программа обучения", in exactly the states the States section names (not in `no-lessons`, `error`, the root
  error or loading). With qualifying remarks (`progress.md` F39 "Which results are remarks": rubric results `passed` or
  `failed` with a message that is not only whitespace, of the learner's finished attempts, of a visible lesson with
  Проверки, in every course of the root; never `error` or `timeout`) its `ul[aria-labelledby="mentor-remarks-heading"]`
  holds at most 5 rows (`MENTOR_REMARKS_SHOWN`), the newest by the attempt's `started_at`, then attempt id, then check
  id. Each row is one link whose name is lesson title, course name (in every row, at any course count), the attempt's
  `started_at` in the "dashboard, progress (#72)" format, "Пройдено" or "Не пройдено" (with the history panel's icon,
  `aria-hidden`), and the excerpt, joined by ". ". The excerpt is the message with whitespace runs made one space and
  trimmed, whole up to 160 characters (`MENTOR_REMARK_EXCERPT_MAX_CHARS`), otherwise cut on the server at the last
  space at or before character 160 (at 160 with none, never inside a surrogate pair), trailing spaces and `.,;:-`
  dropped, and "..." added; no CSS clamp. The link opens
  `/courses/<courseId>/lessons/<lessonId>/practice?tab=checks&attempt=<attemptId>` (deep-link row 1). With no
  qualifying remark the section shows the empty text and no `ul`; when the read fails, the h2 and the error text
  (`.icon-note`, no retry), and the rest of the page as without the failure. Only the fields F39 "Data" names reach
  the browser.

## Open questions

None.
