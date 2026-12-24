# Journey: catalog and module

Page: catalog (`/courses/[courseId]`), with one section per module (`#[moduleId]`). Sources: #30 (catalog
of modules and lessons, `ready` only; e2e "open a module, open a lesson, see the theory"),
`course/ai-for-developers/course.yaml` and `*/module.yaml`, ADR-0001 item 4, research §3.

Module sections, not module pages, because `ai-for-developers` has six modules of which five are
`planned` with no lessons (research §3): five module pages would be empty, and one page with six sections
shows the whole course at once (decision A6 in the #50 design notes). "Open a module" in #30's e2e means following the
module link to its section.

From #525 this page is the course page of `frame-and-steps.md` F33 (A525-15): modules as groups with no
module list and no "Доступен" per line, lesson lines with status icons and the "Следующий урок" marker,
no lesson type, no "Другие курсы"; a lesson link opens the bare lesson URL, which picks the step (A525-3),
not Теория (F5.4). F6 holds unchanged on every step page. From #764: see reference-structure.md A764-13 for
F5.1 and A764-4 for F5.2 to F5.4 and F6.1; the prerequisite shows only as F6.2's alert, on the theory step.

## F5: Find a lesson in the catalog

**Goal:** see what the course contains and open a chosen lesson. Source: #30; G1.

**Entry:** "Курс" in the top bar; "Открыть курс" on the dashboard or on the not-found page (the top-bar
"Курс" and the not-found "Открыть курс" only while the course id is known, `ia.md` R6 "Course id
unknown"); a dashboard module row (`progress.md` F18.2); on a lesson page the breadcrumb "Курс" or the
module crumb (the module crumb lands on that module's section); the lesson page's "Открыть курс"
(environment rejected, `lesson-environment.md` F8). From #220: the top-bar "Курс" by `ia.md` A218-3, the
breadcrumb "Курс" by A218-8, the not-found "Открыть курс" by A218-12, and also a dashboard block heading
(F20.4), the course crumb (F22.2) and a "Другие курсы" link (A218-14).

**Steps (4):**

1. F5.1 Learner sees the course title and description, and the module list in course order; each module
   shows its number and title, and a module status (`ia.md` set): "Доступен" (has `ready` lessons) or
   "Готовится" (`planned`, or no `ready` lesson yet). The status is about content only, counted or not: a
   module whose lessons the platform does not check yet is "Доступен" here and on the dashboard
   (`progress.md` F18.2, #147), because one module has one status on every page.
2. F5.2 Learner opens a module section (a link in the module list, or scrolling): summary, "Чему
   научитесь" (the module outcomes), and the lessons.
3. F5.3 Learner scans the lessons: number, title, type, estimated time, lesson status (`ia.md` set: "Не
   начат", "В процессе", "Пройден", "Не пройден"; all four by rule R5, "Не пройден" only once checks can
   close, D1; a lesson with no counted check "Не начат" or "В процессе", or "Пройден" when it was passed
   before a deploy left it with no counted check, because "Пройден" is sticky, ADR-0007 rules 4 and 8, `ia.md`
   R5), and a prerequisites note when one is not passed (F6; from #525 by the course-page rule in F6.1). Every visible lesson is listed, counted or not
   (#101 D6: the dashboard skips the lessons with no counted check, the catalog does not), with no mark of its own
   for a lesson with no counted check, because the row's fields are a fixed set and the lesson page says it
   (`checks.md`, "A lesson with no counted check").
4. F5.4 Learner opens a lesson and lands on the lesson page, tab Теория (Задание when the lesson has no
   theory).

**Success:** the lesson page opens (#30 e2e).

**Error states:**
- Course data cannot be read: alert "Не удалось загрузить курс" with "Повторить", whatever course id the
  URL names, because without the course the page cannot tell a wrong id from the right one (until #220;
  from #220 `ia.md` [ES7](ia.md#ES7), [ES8](ia.md#ES8)). The top bar
  keeps "Курс" unless `course.yaml` itself is unreadable (`ia.md` R6, "Course id unknown"). `<title>`
  "Не удалось загрузить курс". "Повторить" focuses the course h1 when the course loads (`<title>` the
  course title), the error h1 when it fails again, and the not-found h1 when the course loads but its id
  is not the URL's (`<title>` "Страница не найдена"; `ia.md` R2, page-level retry table). The course h1
  and error h1 moves happen only while focus is still on "Повторить", on `body` or in `main` (R2, retry
  focus guard; from #220 `ia.md` [RG1](ia.md#RG1), [RG2](ia.md#RG2)).
- A URL that is a way into the not-found page (`ia.md` page inventory, not-found Route): the not-found page
  (`design/pages/not-found/`, #83): h1 "Страница не найдена", the sentence "Возможно, в адресе опечатка
  или ссылка устарела." and "Открыть курс" (only while the course id is known, see below); no breadcrumb, no "404", no destructive colour, because the
  learner followed a stale link or mistyped, nothing failed (GOV.UK page-not-found pattern, #83 research
  §5). A non-`ready` lesson is never visible (#30 AC), so it is reported as not found rather than "not
  ready yet", because a "coming soon" page would show that it exists; the sentence holds for both causes
  and names neither. The not-found page has the "from #30" top bar (`ia.md` R6, "Before the catalog
  ships"), `aria-current` on neither link; its `F6` stop `main` lands on "Открыть курс". While the course
  id is unknown (`course.yaml` unreadable, so only an unmatched path can reach it) it has no "Открыть
  курс" and no "Курс": `main` holds the h1 and the sentence, `F6` lands on `main` itself, and the way on
  is "Главная" in the top bar, because every course page would show the course error. From #220: `ia.md`
  A218-3, A218-12. From #525 the way on is "Академия" in the header or "Главная" in the sidebar or the
  Sheet "Меню" (`frame-and-steps.md` A525-8).
- Progress cannot be read: lessons show no learner status and no prerequisite note (whether a
  prerequisite is passed is progress data, F6 error states), and a muted line "Прогресс недоступен" once
  at the top (from #525 the course line; from #536 a course with no visible or no counted lesson keeps that
  content line instead, `frame-and-steps.md` "Module and course lines", precedence); lessons stay openable.

**Empty states:**
- A `planned` module: its section shows summary and outcomes, then "Уроки модуля готовятся" instead of a
  lesson list. It is the common case today (five of the six modules of `ai-for-developers`, research §3).
- A module that is `ready` but has no `ready` lesson: the same text, module status "Готовится".

**Loading:** none: the catalog draws no loading state, of the page or of a part of it (#336);
a client navigation keeps the page left until the catalog's arrival frame ([NV2](ia.md#NV2)),
and "Повторить" in the course error stays rendered while its retry runs, with no busy sign drawn (`ia.md` R2,
page-level retry table; catalog acceptance draws none).

**Exit:** F5.4; or the dashboard via the top bar; from #220 also a "Другие курсы" link into F5 of that
course (`ia.md` A218-14).

**Keyboard path:** Tab through the module links (Enter moves focus to that module's section heading),
then through lesson links in order; each lesson row is one link, so one Tab per lesson. From #220 the
"Другие курсы" links: `ia.md` A218-14; in the course error: `ia.md` [ES12](ia.md#ES12).

**Time limits:** none.

## F6: Open a lesson whose prerequisites are not passed

**Goal:** know that a lesson builds on another one, and decide myself. Source: `prerequisites` in
`lesson.yaml` (e.g. `02-agent-loop` needs `intro-models-effort`), research §3 and open question 3.

**Entry:** a lesson row in the catalog (F5.3) or a lesson page whose `prerequisites` include a lesson that
is not passed.

**Steps (3):**

1. F6.1 Learner sees on the lesson row a muted note "Сначала пройдите: <lesson title>" (one link per
   missing lesson). From #525, on the course page only (`frame-and-steps.md` F33), the row shows the note
   when it is the next lesson (ADR-0007 rule 8) and a prerequisite is not passed, or when a prerequisite
   that is not passed is not the lesson directly above it in course order; a row whose only missing
   prerequisite is the lesson directly above shows none. When the note shows, it names every missing
   lesson. Because every course chains its lessons, so a note under each row would repeat what the order
   already says (orchestrator decision in #525, author phase); the next lesson keeps it, because that is
   the row the learner is about to open. The lesson page's alert (F6.2) is unchanged.
2. F6.2 Learner opens the lesson anyway; the lesson page shows the same note as a non-blocking alert above
   the theory, with links to the missing lessons.
3. F6.3 Learner either follows a link to the missing lesson or keeps reading.

**Success:** the learner knows the dependency and the lesson stays open. Prerequisites warn and never lock
(decision A5), because the only learner is a senior developer who may already know the topic, and a lock
needs reliable progress data that M0 does not have (#29 "progress empty for now").

**Error states:**
- A prerequisite id that is not a `ready` lesson: the note is not shown for it (the contract validator
  should already catch this; the UI does not surface a broken id).
- Progress cannot be read: no note in the catalog (F5 error states) and no alert on the lesson page,
  because the UI cannot tell whether the prerequisite is passed, and a warning shown for every
  prerequisite would be wrong for the passed ones. In the catalog the muted line "Прогресс недоступен"
  says why (in a course with a counted lesson; from #536 a course with none keeps its content line, which
  `frame-and-steps.md` "Module and course lines" gives precedence).

**Empty states:** no prerequisites, or all passed: no note. From #525 on the course page also: the only
missing prerequisite is the lesson directly above, and the row is not the next lesson (F6.1).

**Exit:** F6.3.

**Keyboard path:** in the catalog the note's links are in the Tab order right after the lesson's own
link. On the lesson page they come after the breadcrumbs and the lesson header ("Показать все") and before
the left-pane tab list (R4), so they are the first controls after the lesson header, not the first of
`main`.

**Time limits:** none.
