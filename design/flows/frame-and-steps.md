# Journey: the signed-in frame and the lesson steps

Issue #525, architect phase. Pages: dashboard, my-courses, catalog (the course page), lesson-theory,
lesson-quiz, lesson-practice; shared parts described once in `design/system/`: the frame (header, sidebar,
mobile Sheet) and the rail. Sources: #525 ("Why": one thing on the screen at a time, a persistent "next"
control, a signed-in frame with navigation, a light readable look; "do not invent a new platform
structure"; "Not in scope": lesson contract unchanged, no projects, leaderboard, ratings, challenges,
marketing pages); #225 and its decisions of 2026-12-05 (the lesson as steps by content); ADR-0001 item 8
(score-only quiz feedback until a pass or the closing failure); ADR-0015 (the quiz as a gate; from #764 no gate, reference-structure.md A764-17);
`.claude/learner/profile.md` (short and to the point, wants to finish the course); the #525 research
(`plans/525-research.md`, a working note kept like the #50 ones, cited as "research §n" and "Qn"). The
learner journal has no UI entry.

**"From #525"** in `design/` means: once the dev issue that builds the pages of this file ships. Until then
every earlier statement holds as written. Each earlier statement in `design/flows/` that this file replaces
carries a pointer here; the full list, with the `design/pages/` notes the author phase updates, is
"Superseded statements" at the end.

## Decisions (#525)

Stepan accepted the research recommendations Q1-Q18 on 2026-12-22 ("MVP, by recommendation"), with one
change to Q2 and the refinements below. Each decision has its reason.

- <a id="A525-1"></a>**A525-1. A lesson is up to three steps, by content.** Theory step = `theory.md`;
  quiz step = the lesson's quiz check with `quiz.yaml`; practice step = `task.md` with the `workspace`
  (terminal, check bar, Проверки). Order: theory, quiz, practice. A lesson shows only the steps it has
  (table in "Step sets"). Because the files already split this way (#225, 2026-12-05) and the contract is
  frozen in #525.
- <a id="A525-2"></a>**A525-2. One URL per step.** `/courses/[courseId]/lessons/[lessonId]/theory`, `/quiz`,
  `/practice`. A step the lesson does not have is the not-found page (way (4) of the `ia.md` page
  inventory, widened to "a step the lesson does not have"). Because each step has its own title and h1
  (Q1), and Back and Forward move between steps.
- <a id="A525-3"></a>**A525-3. The bare lesson URL redirects to the derived step** ("Which step the bare
  URL opens"). Dashboard, course page, the lesson links of the rail and of its "Уроки модуля" Sheet, the
  lesson crumb and every older link point at the bare URL, so one rule in one place decides where a learner
  resumes. Because the dashboard cannot know the last step visited (nothing stores
  it, research §1) but can derive the next one from data that exists.
- <a id="A525-4"></a>**A525-4. Practice is always reachable.** The `gated` state and the disabled "Далее"
  this item held for ADR-0015 are gone. From #764: see reference-structure.md A764-17.
- <a id="A525-5"></a>**A525-5. The environment starts on practice step entry**, not when any step opens.
  Replaces A10 (`lesson-environment.md` F8). Because the idle stop (`ENVIRONMENT_IDLE_STOP_MINUTES`, 30)
  would stop an environment started while the learner reads theory (Q12).
- <a id="A525-6"></a>**A525-6. Quiz: one question per screen, two modes by size.** (From #764,
  ordinary mode: see reference-structure.md A764-17.) Ordinary mode for a quiz
  of at most `QUIZ_EXAM_SCREEN_ABOVE` questions (12): one question per screen, the heading "Вопрос I
  из Q" with a thin bar (`aria-hidden="true"`: the heading carries both numbers), "Предыдущий вопрос" /
  "Следующий вопрос", "Отправить ответы" on the last question; no navigator, no отметка, no pre-send
  summary; its interaction rules: `quiz.md` "Ordinary mode (#525)". Exam mode above 12: the #517 exam
  screen unchanged except the renames of A525-7 and the navigator, which stacks under the question at every
  width (the #517 rail layout of a lesson with no environment goes), because the right column belongs to the
  step rail (A525-10). 12 is a heuristic, not contract data: ordinary quizzes have 5-10
  questions and the mock exams 35 (research §2); a `mode` field would need an ADR-0001 change, out of
  #525 (Q4). Revisit when a quiz of 11-20 questions appears (`ia.md` FU42).
- <a id="A525-7"></a>**A525-7. No per-question right or wrong.** (From #764: see
  reference-structure.md A764-17, also for the place of "Пройти заново".) Feedback stays score-only until a pass or
  the closing failure (ADR-0001, ADR-0015; the key never reaches the browser, learning-process). The quiz
  move buttons are renamed in both modes: "Назад" to "Предыдущий вопрос", "Далее" to "Следующий вопрос",
  because the rail's "Далее" now moves between steps and one label has one job (research §5). "К вопросу
  1" is renamed "Пройти заново" (same job: open question 1 with the answers kept after a failed attempt
  that does not close the quiz) and moves into the result block in both modes, with the line "Измените
  ответы перед новой отправкой: те же ответы потратят ещё одну попытку." Q9 put "Пройти заново" in the
  rail; it sits in the result block instead, because the result block takes focus after the send, the
  rail is folded on narrow screens (A525-10), and one control in one place serves both modes.
- <a id="A525-8"></a>**A525-8. The frame.** (From #764: see reference-structure.md A764-16 for the
  header, the sidebar's items and where "Меню" shows.) Every page with the header (all but sign-in, sign-up,
  reset-password; "header" is the bar earlier text calls the top bar): "Академия" (link to the dashboard),
  the button "Меню" (below), the theme toggle "Тёмное оформление", the user menu. Frame pages (dashboard,
  my-courses, catalog, account, not-found) add a sidebar `nav` "Меню" before `main`: "Главная", "Мои курсы"
  and, nested under it, one link per course by name; the item of the page shown has `aria-current="page"`,
  the header none. Below the sidebar breakpoint (a named value the ui-designer sets) the sidebar becomes a
  Sheet opened by "Меню" in the header. Lesson step pages, and the lesson course error the bare lesson URL
  shows (F37 error states), have no sidebar at any width; "Меню" in their header opens the same Sheet. The
  header is the same on every page except one difference by page type: "Меню" shows on every lesson step
  page (that course error included) and on frame pages only below the sidebar breakpoint.
  "Главная" leaves the header, because the sidebar and the Sheet hold it and "Академия" still links home.
  The header is part of the app shell and stays across every navigation; the sidebar is part of the frame
  pages' shell and stays across a navigation between two frame pages, and leaves with the page when a
  lesson step page opens ("Focus after a step change" for what that means for focus).
  No keyboard shortcut opens or collapses the sidebar, because shadcn's Ctrl+B belongs to the agent CLI in
  the terminal (`ia.md` A3's reason, kept). Reverses A3 "No sidebar anywhere" for frame pages, because
  the app now has six frame-level destinations and several courses (Q7, Q8).
- <a id="A525-9"></a>**A525-9. Light by default, two-state toggle, dark kept.** Light whatever the OS
  setting; the header toggle "Тёмное оформление" (`aria-pressed`) switches to dark and back; the choice is
  kept in the browser (`localStorage`) and applied before first paint. Terminal and environment frames
  stay dark in both. With JavaScript off: light. Because Stepan asked for light by default with dark kept,
  and a third "system" state adds nothing for one user (Q11). Not "тема": the glossary bans it for topics
  (`ia.md` Vocabulary).
- <a id="A525-10"></a>**A525-10. The rail.** (From #764: see reference-structure.md A764-2 to A764-4 for the
  rail's content and the list "Уроки модуля"; the landmark, the breakpoint and the step end stay.) On lesson step pages a `nav` landmark "Навигация по модулю"
  right after `main` in DOM order, outside it (no `aside` around it, because the `nav` is already a
  landmark and a wrapper would add a second one with no name): "Далее" (A525-11), "Уроки модуля" (the
  module's visible lessons with their lesson status, each a link to its bare lesson URL, which opens the
  derived step (A525-3); the current lesson expanded to its step links, the current step
  `aria-current="page"`), the module line ("Module and course lines" below: "N из M уроков"
  over the module's counted lessons, as `progress.md` F18.2 counts them, or the module row caption); the
  theory step adds "Содержание". No stars, no hint, no "Моё решение" (Scope). The rail and the step header
  (A525-16) are page content, rendered anew with each step page, never kept across a navigation. Below the
  rail breakpoint (a named value the ui-designer sets; on the practice step the rail folds before the two
  panes lose their minimum widths) the rail is not rendered: "Далее" and a button "Уроки модуля" (opens a
  Sheet with the list and the module line) sit in the step header, inside region "Урок", and "Содержание"
  goes back to the top of the theory text. Because the rail cannot sit beside a 375 px column (Q18).
  **Step end (decided in the #525 judge_ux round 1, X2).** Below the rail breakpoint a second "Далее" ends
  `main` on the theory and quiz steps (`.step-end-nav`): on theory after "Источники" (after the text when
  there are none), on quiz after the review list or after the result block (a failed attempt's result on
  question Q's view, a pass, a closing failure), never while a question with no result is shown. It is a
  copy of the step header's "Далее" in the same state: the same target and variant, "Открыть курс" on the course's last step. No step end on the
  practice step. Because the lesson 01 text is about 8800 px tall at 375 px and a review list as long, so
  the header's "Далее" is far above the learner who has just finished, while on the practice step the
  working surface is a box of the window's height whose header never scrolls away, and the end of a tab
  panel is not the end of the step. From the rail breakpoint it is not rendered (the sticky rail's "Далее"
  is in view).
- <a id="A525-11"></a>**A525-11. "Далее" walks steps, then lessons** ("Далее walk" below). After the last
  step of the last visible lesson of the course it reads "Открыть курс" and opens the course page, because a
  "Далее" with nothing next misleads (Q17). "Далее" never waits on lesson completion, because prerequisites
  are non-blocking (F6) and a lesson with no counted check never completes (ADR-0007 rule 4).
- <a id="A525-12"></a>**A525-12. Step marks only for the current lesson.** (From #764: see
  reference-structure.md A764-4; the suffixes stay.) In "Уроки модуля" other lessons
  show their lesson status only; the current lesson's step links carry marks from that lesson's check
  state: quiz ", пройден" (passed) or ", не пройден" (closed); practice ", пройдена" when every counted
  check other than the quiz is passed. Theory never has a mark. Because the bulk read for other lessons is
  new dev work (DN-2) and a theory-read flag would amend ADR-0007 (DN-3) (Q10).
- <a id="A525-13"></a>**A525-13. "Мои курсы" is a page; the account section goes.** `/courses`, h1 "Мои
  курсы", a table with the columns "Курс" (name, link to the course page) and "Прогресс" (the course line,
  "Module and course lines" below); from #536 a course that cannot be read keeps its row with no link (F31
  error states). No last-activity column (DN-4), no lesson modal. Two ways reach it: the
  sidebar or Sheet item, and the link "Мои курсы" on the dashboard (A525-14; from #764: see
  reference-structure.md A764-16). The account page loses its "Мои
  курсы" section, because one list in two places drifts (Q6).
- <a id="A525-14"></a>**A525-14. Dashboard: one course.** (From #764: see
  reference-structure.md A764-11, A764-12.) The "Следующий урок" Card of the Card course
  (`ia.md` A218-2), the course line of that course ("Module and course lines") followed by the link "Мои
  курсы" (the second way to my-courses, WCAG 2.4.5), then "Программа обучения": that course's modules as
  subheadings, each with its module line, each with its visible lessons as links (lesson status icon and
  label), the next lesson marked "Следующий урок". Other courses: the sidebar (from #764 the menu "Все курсы") and "Мои курсы". Course
  blocks (A218-1) leave the dashboard. Because the reference dashboard shows one program and the course
  blocks are the long list Stepan disliked (Q16, research §1); the link sits next to the course line because
  that line is the one course of many, and "Мои курсы" is where the others' lines are.
- <a id="A525-15"></a>**A525-15. Course page.** (From #764: see reference-structure.md A764-13.) Keeps slug `catalog` and route. Under the title and
  description the course line ("Module and course lines"). Modules as groups in course
  order with title and "Чему научитесь" collapsed; lessons as links with number, title, "около N мин" and
  lesson status (icon and label); the next lesson (ADR-0007 rule 8) marked "Следующий урок"; a module with
  no visible lesson reads "Уроки модуля готовятся". The module list with "Доступен" per line and "Другие
  курсы" (A218-14) go, because each module heading is in the page and every course is in the sidebar (from #764 in
  the menu "Все курсы").
- <a id="A525-16"></a>**A525-16. Step header.** (From #764: see reference-structure.md "Region maps";
  the h1 texts stay.) The top of `main` on every step page: the breadcrumb
  (course / module / lesson, A218-8), then the h1, which is also the `<title>`: "Теория: <lesson title>",
  "Квиз: <lesson title>", "Практика: <lesson title>"; below the rail breakpoint "Далее" and "Уроки модуля"
  after the h1 (A525-10). The lesson crumb is a link to the bare lesson URL with no `aria-current`, because
  it names the lesson, not the step page shown, and opens the derived step (A525-3). On the theory step the
  header adds "около N мин" and "Чему научитесь" as a closed disclosure (Q13). Among the step pages
  "около N мин" shows on the theory step only, because it times the reading; the course page lines and the
  dashboard Card keep it (A525-15, F32.1). The lesson type badge leaves the step pages, the dashboard Card
  and the course page, because the steps now show what the lesson holds.
- <a id="A525-17"></a>**A525-17. A lesson with no practice step shows its task text on the quiz step**, as
  the block "Задание" above question 1's view in both modes (the exam screen too), open on arrival and
  collapsible (a disclosure whose button reads "Задание", `aria-expanded="true"` on load); no other view
  repeats it (questions 2 to Q, the exam's pre-send summary), and when question 1 is
  shown again ("Предыдущий вопрос", "Пройти заново", the navigator) the block returns as the learner left it,
  open or folded, within the page view. The lesson has no check bar and no Проверки. Because
  `task.md` holds what the learner must read before the first answer: the pass threshold and
  what the lesson says of attempts (an ordinary quiz: "число попыток не ограничено"; a mock exam: its limit) in
  every such lesson, and in the mock exams 09/01 and 09/02 the timer, writing every answer down in the first attempt,
  marking guesses with a star and that only the first attempt signals readiness, and in the 03/04
  grounding drill which lessons to re-read first (#526 research, Stepan's decision of 2026-12-22, which replaces Q14's
  closed disclosure); closed, it would be skipped. Collapsible, because on a second attempt the learner has
  read it and the questions should come first. A lesson with a practice step keeps `task.md` on the
  practice step's Задание tab only.
- <a id="A525-18"></a>**A525-18. The practice step keeps the internals of `design/pages/lesson/`.**
  (From #764: see reference-structure.md A764-6 to A764-10 for the layout; the internals stay.) Left
  pane "Урок" with tabs "Задание" and "Проверки"; check bar; "Окружение". The environment status bar, check
  bar, Проверки, history (from #35), reset and restart, terminal and editor (from #40) are as the lesson
  prototype draws them. The tabs Теория and Квиз leave the lesson's left pane: they are steps now. The
  lesson page's layout (tabs, one page) is superseded by the three step pages (Q15).

## Step sets

| Steps | Lessons today (research §2) |
|---|---|
| theory, quiz, practice | ai-for-developers 00/01-03, 00/05-06, 01/01-04, 01/07, 02/01, 02/03-04, 03/01, 03/04-05, 05/01, 05/05; seven-twenty 01/02, 02/02, 05/02 |
| theory, practice | ai-for-developers 00/04, 01/05-06, 02/02, 02/05, 03/02-03, 03/06, 04/01-08, 05/02-04 |
| theory, quiz | every other seven-twenty lesson of modules 01-08; the mock exams 09/01, 09/02 (exam mode) |
| theory only | none today; kept because the contract allows it |

## Which step the bare URL opens

`/courses/[courseId]/lessons/[lessonId]` answers with a redirect (HTTP 307) to one step, the first row
that holds, from the lesson status (R5) and the lesson's check state (both read today):

| # | Lesson state | Step |
|---|---|---|
| 1 | finished ("Пройден" or "Не пройден") | theory |
| 2 | not started (R5) | theory |
| 3 | started, the lesson has a practice step whose checks are not all finished, and a run exists, or it has no quiz, or its quiz is passed (an exam quiz: or closed) | practice |
| 4 | started, the quiz is not passed (an exam quiz: nor closed) | quiz |
| 5 | started, otherwise (theory only) | theory |

Why: a finished lesson is revisited to re-read, and opening practice would start an environment for
nothing (A525-5); a started lesson resumes at its first unfinished step, the quiz before the
practice. A learner who skipped the quiz lands on the quiz, except between the first run and the last finished
check, when the practice is what they are doing. The query `?tab=` of an older link is mapped, not dropped: `theory` to theory; `task` to practice
(on a lesson with no practice step, quiz); `checks` to `/practice?tab=checks` with `attempt` kept; `quiz`
to quiz. A step the lesson lacks falls to the derived step of the table, not to not-found, because an old
link named a tab, not a step. The redirect keeps `next` working for F2 sign-in returns made before #525.

<a id="older-tab-text"></a>**Older tab text.** Text in `design/flows/` written for the one-page lesson
reads as follows from #525, wherever it has no "From #525" rule of its own:
- `?tab=<tab>` on a lesson URL (a link, a `next`, a history entry): on the bare URL it is mapped by the
  paragraph above. A tab selection writes `?tab=` only on the practice step, for its tabs "Задание" and
  "Проверки" (`ia.md` Navigation model, "Deep links"); `?tab=theory` and `?tab=quiz` are never written.
- "the Квиз tab", "the Квиз panel", "the Квиз tab panel": the quiz on the quiz step, always shown in `main`.
  A case that needs the panel "not shown", another tab selected, a press or an arrow key on the Квиз tab, or
  the one-pane switch has no instance on the quiz step; "away" there is only an open menu or modal dialog
  (F35 Error states). Reaching the quiz from another step is a step change ("Focus after a step change").
- "the panel heading" of the quiz: the quiz check `title` h2 (`quiz.md` "Quiz panel, in DOM order", item 1),
  kept on the quiz step under the step h1, so the load and retry focus rules that name it hold as written.
- "the Проверки panel heading": unchanged; the practice step keeps the Проверки tab (A525-18).
Because a pointer at each of about a hundred such mentions would bury the rules they sit in, and each
reading has one answer.

## "Далее" walk

| On | "Далее" opens |
|---|---|
| theory step, the lesson has a quiz | quiz step of the same lesson |
| theory step, no quiz, has practice | practice step |
| quiz step, the lesson has practice | practice step, whatever the state of the quiz |
| the lesson's last step | theory step of the next visible lesson in catalog order, across modules, whatever this lesson's status |
| the last step of the course's last visible lesson | reads "Открыть курс": the course page |

"Далее" sits in the rail from the rail breakpoint, and below it in the step header and, on the theory and quiz
steps, again at the end of `main` (A525-10, step end); every copy opens the target above.

Mock exams follow the same table: exam A's quiz step opens exam B's theory step; exam B's quiz step reads
"Открыть курс". "Далее" is always a plain link.

## Module and course lines

From #764: see reference-structure.md A764-2 for the rail and A764-11, A764-12 for the dashboard; the lines hold
on my-courses and the course page.

One string per figure, one empty-case rule per scope, on every page that shows it. The strings and the
bar semantics are the ones the dashboard ships; the one change is the module with no counted lesson.

- **Bars**, as the dashboard ships them. Every course bar is the shipped Progress: `role="progressbar"`,
  labelled by its course line (`aria-labelledby`), `aria-valuetext` "N из M" (`progress.md` F18 keyboard
  path). Every module bar, the rail's and its Sheet's included, is
  `aria-hidden="true"` as shipped (`progress.md` "Module row caption (#308)", Place and name),
  because its module line already says "N из M уроков". The thin bar of the
  ordinary quiz mode is `aria-hidden="true"` too (A525-6), because the heading "Вопрос I из Q" says both
  its numbers.
- **Module line** (the rail and its "Уроки модуля" Sheet, each module of the dashboard's "Программа
  обучения"): `progress.md` F18.2's count form, "N из M уроков" with its bar, N the module's lessons the
  server stores "Пройден", M its counted lessons, "0 из M уроков" before any pass; from #34 the module row
  caption after it when the module also has visible lessons with no counted check (`progress.md` "Module
  row caption (#308)"). A module with visible lessons and no counted lesson shows no count and no bar, only
  the module row caption over all its visible lessons, because from #525 the module status "Доступен" is
  shown nowhere and the caption says why there is no count; this replaces `progress.md`'s "not on a
  "Доступен" row" (pointer there, "Superseded statements"). A module with no visible lesson reads "Уроки
  модуля готовятся" (the program only: the rail always belongs to a module with a visible lesson).
  Progress cannot be read: no module line; the page's own progress error says so.
- **Course line** (the dashboard under the Card, each "Прогресс" cell of my-courses, the course page under
  its description): "Пройдено уроков: N из M" with its bar, over the course's counted lessons as
  `progress.md` F18.1 counts them; before any pass "Пока нет пройденных уроков" with the bar at 0
  (`aria-valuetext` "0 из M"), as the dashboard ships it (`progress.md` F18 Empty states). A
  course with visible lessons and no counted lesson reads "Платформа пока не проверяет ни один урок курса"
  with no bar; a course with no visible lesson reads "В курсе пока нет готовых уроков". Progress cannot be
  read: "Прогресс недоступен" in the line's place (my-courses per cell, subject to the precedence below; the dashboard and the course page
  as their flows say).
- **Precedence (#536).** The two forms with no count, "В курсе пока нет готовых уроков" and "Платформа пока
  не проверяет ни один урок курса", are content facts: they show in both cases, progress read or not. "Прогресс
  недоступен" replaces only the count forms ("Пройдено уроков: N из M", "Пока нет пройденных уроков"), so
  under a progress error it shows only for a course with a counted lesson; the module line has no such case,
  because under a progress error there is no module line at all. On every page that shows a course line
  (dashboard, each "Прогресс" cell of my-courses, the course page), as the app computes it
  (`apps/web/lib/course/view.ts` `toCourseLine`). A course that cannot be read has no course line at all
  (my-courses: F31 error states).

Because the earlier text gave the module two strings and the empty case three behaviours (round 1 of
#525's design review), and a second first-run string or a second bar semantics would make the dashboard,
which ships these, disagree with the pages built next to it (round 2). The precedence, because "В курсе
пока нет готовых уроков" stays true when progress cannot be read, and "Прогресс недоступен" there would
suggest there is progress to read in a course with nothing to take (#536 item 3).

## The two Sheets

From #764: see reference-structure.md A764-4 for "Уроки модуля"; "Меню" stays as written.

"Меню" (the frame Sheet, A525-8) and "Уроки модуля" (the rail Sheet, A525-10) follow one rule. Each is a
modal dialog named by its button's text ("Меню", "Уроки модуля"). On open, focus goes to its first link.
Focus is trapped inside; Esc closes it and returns focus to its button; the `F6` cycle is off while it is
open (`ia.md` R3). A press on any link inside it closes it at the press, before the navigation starts, and
focus returns to its button; where focus goes then is "Focus after a step change". Because one rule for
two look-alike overlays is one thing to learn, and closing at the press keeps the dialog from covering the
page that arrives.

## Focus after a step change

A step change is a link navigation from a lesson step page to another lesson step page, directly or
through the bare lesson URL's redirect. Its sources: "Далее"; a step or lesson link of the rail; a link of
the "Уроки модуля" Sheet; the lesson crumb; "Пройти квиз" in the quiz check row of Проверки (practice step
to quiz step; until #764, see reference-structure.md A764-8); "Открыть квиз" in "Вывод" (reference-structure.md, "Proposed" item 3b); "Открыть практику" in
the idle stop line on the theory and quiz steps (F36 time limits). Any other link from a lesson step page to a
lesson step page, of the same lesson or another, whether it names a step or the bare lesson URL, is a step change
too, including one that opens the step already shown (the lesson crumb or the current lesson's rail link when the
redirect derives that step). After it, once the new step page has arrived, focus moves to that
page's h1 (`tabindex="-1"`). Because the control that was
pressed is page content that does not survive the navigation (A525-10), so `ia.md` NV6 would leave focus
on `body` at the bottom of the old step, and the h1 names the new step before its content. This is a named
arrival move in `ia.md` NV6's sense. The route announcer also reads the `<title>`, which equals the h1:
accepted, the learner hears the step name twice on a step change only.

Every other arrival keeps NV6 as written, with no move: a "Меню" Sheet link (focus is back on "Меню" in
the header, which stays; on a frame page at or above the sidebar breakpoint, where "Меню" is not shown,
focus falls to `body` as for an element that leaves); a sidebar link to another frame page (the sidebar
stays, so focus stays on the pressed link, now the item with `aria-current`); a link from a frame page to
a lesson (dashboard, course page; the pressed link leaves with the page, so `body`); the last "Далее"
reading "Открыть курс"; the course crumb; Back and Forward. (The lesson crumb is a step change, above,
because it opens a step page of the same lesson.)

## F30: Move around the signed-in frame

**Goal:** reach any course, "Мои курсы" or "Главная" from any page, and read in a light theme by default.
Source: #525 "Why" (signed-in frame with navigation, light readable look); Stepan's 2026-12-22 decision
(light by default, dark kept).

**Entry:** any page with the header (every page but sign-in, sign-up, reset-password), from #525.

**Steps (5):**

From #764 ([A764-16](reference-structure.md#A764-16)):

1. F30.1 Learner sees the header with "Моё обучение" and the menu "Все курсы".
2. F30.2 On a frame page at full width, learner sees the sidebar "Моё обучение"; the item of the page shown has
   `aria-current="page"`.
3. F30.3 Learner opens "Все курсы", or on a narrow page "Меню" (a Sheet, focus on its first link, "The two
   Sheets").
4. F30.4 Learner follows an item; the menu or the Sheet closes at the press, focus returns to its button, and the
   page opens ("Focus after a step change" for focus on arrival).
5. F30.5 Learner presses "Тёмное оформление"; the page turns dark (pressed) or light (not pressed) at
   once, the terminal frame stays dark, the choice holds on every page and reload in this browser.

**Success:** the chosen page opens; the chosen scheme stays.

**Error states:** the course list cannot be read (root error): the menu "Все курсы" holds "Мои курсы"
only, because the page's own `main` already shows the root error where it applies; browser storage
refused (private mode): the toggle still works for the page view and the next load is light.

**Empty states:** one course: one course link. A course with no visible lesson: listed, its course page
says "В курсе пока нет готовых уроков".

**Exit:** any item, "Академия", the user menu (F3, F26).

**Keyboard path:** the sidebar is a `nav` named by its title, one Tab per link. "Все курсы" is a menu button:
arrow keys move, Esc closes it onto the button. The Sheet "Меню": "The two Sheets". No shortcut key. `F6`
stops on frame pages: "Верхняя панель" ("Академия"), "Уведомления" (when non-empty), "Моё обучение" (the
sidebar, when shown: "Главная"), `main`.

**Time limits:** session expiry as F2.

## F31: See every course on "Мои курсы"

**Goal:** see all my courses and how far I am in each, and open one. Source: #525 gap list ("my courses"),
research §1 (the reference's "my courses" table); Stepan asked for "Мои курсы" in #223 (`accounts.md` F26).

**Entry:** "Мои курсы" in the sidebar, the Sheet or, from #764, the menu "Все курсы" (F30.4).

**Steps (3):**

1. F31.1 Learner sees h1 "Мои курсы" and a table, one row per course in the root's order: "Курс" (the
   name, a link for a course that can be read) and "Прогресс" (the course line, "Module and course
   lines"; a course that cannot be read: error states).
2. F31.2 Learner compares the rows.
3. F31.3 Learner opens a course name; the course page opens (F33).

**Success:** the course page opens.

**Error states:** the root cannot be read: "Не удалось загрузить курсы" with "Повторить" in place of the
table (the root error, `ia.md` "Rules (#218)"); progress cannot be read: the table stays, each "Прогресс"
cell that would show a count (a course with a counted lesson) reads "Прогресс недоступен", and a course
with no visible or no counted lesson keeps its content line ("Module and course lines", precedence); from
#536 a course that cannot be read (`courses.md` Q2, only its own course): its row keeps its place, "Курс"
holds the name as plain text, no link ([A218-7](ia.md#A218-7), fallback [ES10](ia.md#ES10)), "Прогресс"
the muted line "Не удалось загрузить курс", no bar, no retry, whatever progress read (a reload retries;
the course's link in the sidebar or the Sheet, from #764 in the menu "Все курсы", opens its course page, whose
course error has "Повторить", F33). Because the string is the course error's one name on every page, the account section it replaces
shipped the same row (#223, `git show c66dd4d:apps/web/components/account/my-courses.tsx`), and the header menu "Все курсы" (until #764 the sidebar link) keeps the way to the retry, so the row
is no dead end.

**Empty states:** the course line's empty cases, in the "Прогресс" cell ("Module and course lines").

**Exit:** a course link; the sidebar.

**Keyboard path:** one Tab per course link (a course that cannot be read has no link and no Tab stop);
`F6` to `main` lands on its first focusable element, by state (`apps/web/app/(app)/(frame)/courses/page.tsx`
DOM order, `apps/web/components/region-cycle.tsx` `focusInto`; `ia.md` R3): the table with a link: the first
course link in row order (progress read or not; a row of a course that cannot be read is skipped); the table
with no link (every listed course cannot be read): `main` itself; the root cannot be read: "Повторить" (the
Alert title h2 has `tabindex="-1"` and is skipped). Table headers are `th scope="col"`. Because a tester's
`F6` run follows the built DOM, and the page has no loading state of its own (no Suspense boundary, no
`loading.tsx`).

**Time limits:** none.

## F32: Continue from the dashboard

**Goal:** know in one look what to study next and open it; see the whole program of my course. Source:
learning-process §6 item 1; profile "Known weak spots" (`dashboard.md` F4); #525, research §1 (continue card, overall bar, program).

**Entry:** after sign-in with no `next` (F1.4); "Главная" or "Академия".

**Steps (4):**

From #764 (`reference-structure.md` [A764-11](reference-structure.md#A764-11),
[A764-12](reference-structure.md#A764-12)):

1. F32.1 Learner sees Card 1 with the next lesson and, when the course has a project, Card 2 with it.
2. F32.2 Learner sees "Программа обучения": every course as a group, its modules with one dot each.
3. F32.3 Learner presses a card; or a module, and in its dialog a lesson.
4. F32.4 The bare lesson URL opens the derived step ("Which step the bare URL opens").

**Success:** a lesson step opens.

**Error states:** no listed course can be read: the place of the cards and the program shows "Не удалось
загрузить курс" with "Повторить" (`ia.md` [ES1](ia.md#ES1) for its focus rules); at least one can: the cards and
the program stay, and the broken course shows as in [A764-12](reference-structure.md#A764-12); the root cannot be read:
"Не удалось загрузить курсы" with "Повторить"; progress cannot be read: "Прогресс недоступен, показан
первый урок" in Card 1 in place of the outcome, Card 2 without its status, no bars, the program without dots,
no retry (a reload retries).

**Empty states:** first run: Card 1 holds the first counted lesson, Card 2 reads "Не начат", both bars are at 0,
every dot is empty; everything counted is finished: the end Card ("Все уроки, которые проверяет платформа,
пройдены" or "... завершены", A218-2), Card 2 and the program; no course has a visible lesson: "В курсе пока нет готовых
уроков" in the cards' place and no program; visible lessons and no counted lesson in any listed course: "Платформа
пока не проверяет ни один урок курса" in the cards' place and the program without dots.

**Exit:** the step page; the header; the sidebar.

**Keyboard path:** Tab: Card 1, Card 2 (each when it shows), the collapse button of the program, its module
buttons, then the "Замечания ментора" row links (`progress.md` F39 keyboard path). A module button opens the
module dialog ([A764-4](reference-structure.md#A764-4) for its focus). `F6` to `main` lands on its first focusable
element, by state (`ia.md` R3): a Card shows: Card 1's link ("Открыть курс" in the end Card); the root or
every listed course cannot be read: "Повторить"; no Card: the collapse button; no visible lesson, or loading: `main` itself
(`ia.md` LD4). Because a tester's `F6` run follows the built DOM, and a landing named for the
Card alone would fail on a correct app in every state with no Card.

**Time limits:** none.

## F33: Find a lesson on the course page

**Goal:** see what the course holds, where I am, and open a lesson. Source: #30 (`catalog.md` F5); #525
research §1 (course page).

**Entry:** a course link in the sidebar (from #764 the menu "Все курсы"), the Sheet or "Мои курсы"; the course
crumb (from #764 the module title above a step's h1); "Открыть курс" (last "Далее", not-found page).

**Steps (3):**

From #764 ([A764-13](reference-structure.md#A764-13), [A764-4](reference-structure.md#A764-4)):

1. F33.1 Learner sees the course title and description, the course line ("Module and course lines"),
   then the modules with one dot each.
2. F33.2 Learner opens a module; its dialog lists the lessons and marks the next one.
3. F33.3 Learner opens a lesson; the bare URL opens the derived step.

**Success:** a lesson step opens.

**Error states:** as `catalog.md` F5 (course error with "Повторить"; not-found ways; progress error
"Прогресс недоступен" with the modules and no dot; a course with no visible or no counted lesson keeps its
content line instead, "Module and course lines", precedence).

**Empty states:** no visible lesson: "В курсе пока нет готовых уроков"; a module with none: "Уроки модуля
готовятся".

**Exit:** a lesson; the sidebar.

**Keyboard path:** Tab: the collapse button, then one stop per module; the dialog:
[A764-4](reference-structure.md#A764-4).

**Time limits:** none.

## F34: Read the theory step

**Goal:** understand the problem before practising, one thing on the screen. Source: learning-process §1;
#525; `lesson-environment.md` F7.

**Entry:** the derived step (F32.4, F33.3, a lesson of the module dialog); "Далее" from the previous lesson;
"Открыть страницу теории" in the dialog "Теория" of the quiz and practice steps
([A764-5](reference-structure.md#A764-5)), for a lesson already started.

**Steps (4):**

From #764 (`reference-structure.md` "Region maps", [A764-2](reference-structure.md#A764-2)):

1. F34.1 Learner sees the module title, h1 "Теория: <lesson title>", the prerequisite alert when one is not
   passed (F6.2).
2. F34.2 Learner reads the text (code blocks with "Копировать", pictures with a text alternative, "Источники" at
   the end), as F7.2-F7.3.
3. F34.3 Learner opens "Содержание урока" in the rail and jumps to a section.
4. F34.4 Learner presses "Далее" (F38).

**Success:** the learner moves to the next step.

**Error states:** theory.md cannot be read: "Не удалось загрузить текст урока" with "Повторить" (F7 error
states), the rail still works; a picture that does not load shows its text alternative; course error and
not-found: F7 error states.

**Empty states:** no sources: no "Источники"; a text with no sections: no "Содержание урока".

**Exit:** "Далее"; a step or lesson of the module dialog; the module title above the h1.

**Keyboard path:** Tab through the text controls, then the rail ("Далее" first; the rail follows `main`).
`F6` stops: "Верхняя панель", "Уведомления", "Урок" (the module title), "Навигация по модулю"
("Далее"; not a stop below the rail breakpoint, where "Далее" is in "Урок"). Arriving by a step change,
focus is on the h1 ("Focus after a step change").

**Time limits:** while the lesson's environment runs (started on its practice step), the idle warning
and "Продолжить работу" show here as on the practice step, and the stop replaces it with the idle stop
line and "Открыть практику" (F36 time limits).

## F35: Take the quiz step

**Goal:** check understanding of the lesson's concepts. Source: learning-process §2; #525 and
research §1 (one question per screen); #764, Stepan's decisions of 2026-12-24 (reference-structure.md A764-17).

**Entry:** "Далее" from theory; the derived step; the "Квиз" dot of the module dialog; "Открыть квиз" in "Вывод".
Each is a step change: focus on the h1 ("Focus after a step change").

**Steps (6):**

From #764 the ordinary mode is `quiz.md` "Ordinary mode (#525)"; exam mode (Q above 12) stays the #517 exam
screen (quiz.md F15.2-F15.4) with the renames and the stacked navigator of A525-6.

1. F35.1 Learner sees the module title, h1 "Квиз: <lesson title>", on a lesson with no
   practice step the open "Задание" block (A525-17), and "Вопрос 1 из Q".
2. F35.2 Learner chooses an answer and presses "Проверить"; right or wrong shows at once.
3. F35.3 Learner presses "Следующий вопрос", and so on to question Q; there the button opens the result.
4. F35.4 Failed: the result says the score; learner may read "Теория" over the page and presses
   "Пройти заново" in the rail (exam mode: while attempts are left).
5. F35.5 Passed (exam mode: or closing failure): the result and the review (quiz.md F15.5, "Review list (#517)").
6. F35.6 Learner presses "Далее" (F38), which is open at any moment.

**Success:** the quiz is passed (exam mode: or closed) and the learner moves on.

**Error states:** load error "Не удалось загрузить квиз" with "Повторить"; ordinary mode: `quiz.md` "Ordinary
mode (#525)"; exam mode: send error "Ответы не
отправлены. Попробуйте снова."; refusal "Ответы не приняты: квиз изменился в другой вкладке."; session
expired: F2, answers restored (quiz.md "Error states"). The quiz notice (P9) shows only while an open menu
or modal dialog (the user menu, the Sheet "Меню" or the Sheet "Уроки модуля") was focused at the answer,
because the quiz is always shown on this page and it has no "Окружение".

**Empty states:** none: every quiz has 5-35 questions.

**Exit:** "Далее"; the module dialog; the module title above the h1.

**Keyboard path:** radio and checkbox groups as quiz.md "Keyboard path"; Enter in a group never sends or moves.
"Следующий вопрос" (exam mode also "Предыдущий вопрос") moves focus to the new question heading (quiz.md "Focus
on a view change"). `F6` as F34; arriving by a step change, focus is on the h1 ("Focus after a step change").

**Time limits:** no quiz timer (QV1: no quiz declares a limit). While the lesson's environment runs, the
idle warning shows here as on the practice step, and the stop replaces it with the idle stop line and
"Открыть практику" (F36 time limits).

## F36: Practise on the practice step

**Goal:** do the task in the environment and pass its checks. Source: learning-process §1-§2;
`lesson-environment.md` F8-F11, `checks.md` F13; #525.

**Entry:** "Далее" from the theory or quiz step; the derived step; "Практика" in "Уроки модуля";
`/practice?tab=checks&attempt=` (from #35).

**Steps (5):**

From #764 the page has the regions of `reference-structure.md` "Region maps":

1. F36.1 Learner sees the task in the tab "Задание" (the tab "Вывод" on `?tab=checks`) above the bottom panel.
2. F36.2 The environment starts on entry (A525-5): "Создаём окружение" or "Запускаем окружение", then
   "Окружение работает" (F8).
3. F36.3 Learner edits files (F12) and works in the terminal (F9), looks into "Теория" when needed
   ([A764-5](reference-structure.md#A764-5)), and leaves either surface with `F6` or Ctrl+Shift+. (клавиша Ю).
4. F36.4 Learner presses "Проверить" in the tool strip and reads the result in "Вывод" (F13).
5. F36.5 Learner presses "Далее" (F38).

**Success:** the lesson's checks pass ("Урок пройден"); with the quiz not passed yet: reference-structure.md,
"Proposed" item 3b.

**Error states:** every F8-F11 and F13-F14 error state, unchanged. The check state cannot be read, with or without
a quiz: the workspace opens and "Вывод" shows `checks.md` B28.

**Empty states:** no run yet: the empty text of "Вывод" (F13, F19).

**Exit:** "Далее"; the module dialog. Leaving the step does not stop the environment; the idle
stop does.

**Keyboard path:** the `F6` regions and their landings: [A764-10](reference-structure.md#A764-10); the tool
strip: [A764-6](reference-structure.md#A764-6). Ctrl+B is never bound. Arriving by a step change, focus is on
the visually hidden h1 ("Focus after a step change"), and the next Tab reaches the first control of `main`.

**Time limits:** environment idle stop `ENVIRONMENT_IDLE_STOP_MINUTES` (30) with the warning
`ENVIRONMENT_IDLE_WARNING_MINUTES` (5) before it, non-modal in "Уведомления" with "Продолжить работу"
(F10), shown on every step page of this lesson while its environment runs (theory, quiz, practice), because
the learner who reads the theory again or takes the quiz between runs must still get the WCAG 2.2.1
warning and its one-press extension (`lesson-environment.md` A108-8). Each step page watches the
environment; the warning leaves with the page left (`ia.md` NV7) and the next step page of the same lesson
shows it again while it still holds. On a page outside the lesson (dashboard, course page, another
lesson) the environment stops with no warning, files kept.

The stop, by step type. On the practice step: F10.3 as written (the status bar "Окружение остановлено. ..."
with "Запустить снова"; focus from the warning to "Запустить снова", or to the switch tab "Окружение" in
one-pane mode with "Урок" shown, `ia.md` R2 item 5; from #764 always to "Запустить снова", see
reference-structure.md A764-9). On the theory and quiz steps, which draw no status bar:
the warning's text in "Уведомления" is replaced, in the same container and announced once as the warning
was, by the idle stop line "Окружение остановлено. Файлы в рабочей папке сохранены." with the link
"Открыть практику" (the lesson's practice step). If focus was in the warning, it moves to that link (R2
item 5); otherwise nothing moves. The link starts nothing by itself: it opens the practice step, a step
change (focus on its h1, "Focus after a step change"), and entering practice starts the environment as
any entry does (A525-5; F10.4's "opens the lesson again"), so the learner lands on "Запускаем окружение"
with the files kept. On the page shown the line goes when the environment runs again (started from another
browser tab of the lesson), and a new idle warning replaces it in the same container, as the warning was
replaced. The line leaves with the page (`ia.md` NV7) and no other page shows it, because a
stopped environment has no warning left to replace and the practice step's status bar is where a stopped
environment is shown. Because the warning promised what the stop then does, and on a page with no status
bar a warning that only vanishes leaves the learner, and a focused keyboard user, with no state and no
place.

## F37: Open a lesson by its bare URL

**Goal:** resume a lesson where it stands without choosing a step. Source: #525 (persistent next control);
Q1.

**Entry:** the dashboard Card or program link, a course page lesson link, a lesson link of the rail or
of its "Уроки модуля" Sheet, a lesson crumb, an older link with or without `?tab=`.

**Steps (2):**

1. F37.1 The server reads the lesson status and check state and redirects ("Which step the bare URL
   opens").
2. F37.2 The step page opens; nothing moves focus (`ia.md` NV rules), except a step change: from a lesson
   step page (a rail or Sheet lesson link, the lesson crumb) focus moves to the new step's h1 ("Focus
   after a step change").

**Success:** the step opens.

**Error states:** the course cannot be read: the lesson course error (F7) at the bare URL, no redirect,
under the header of the lesson step pages ("Меню" shown, no sidebar, A525-8);
the check state cannot be read: theory, because it needs no check data; a not-found way: the not-found
page.

**Empty states:** none.

**Exit:** the step page.

**Keyboard path:** none beyond the link pressed.

**Time limits:** none.

## F38: Walk the course with "Далее"

**Goal:** always know the next thing to do and do it in one press. Source: #525 "Why" (a persistent
"next" control); research §1 (rail "Далее").

**Entry:** any lesson step page.

**Steps (3):**

1. F38.1 Learner reaches "Далее" (rail, or the step header below the rail breakpoint).
2. F38.2 Learner presses it; the target of "Далее" walk opens.
3. F38.3 On the last step of the course the control reads "Открыть курс" and opens the course page.

**Success:** the next step, lesson or the course page opens.

**Error states:** the next lesson's course read
fails after the press: that page's course error.

**Empty states:** none: every step page has "Далее" or "Открыть курс".

**Exit:** the opened page.

**Keyboard path:** a link, Enter opens it; on arrival focus is on the new step's h1 ("Focus after a step
change"), or not moved after "Открыть курс"; `F6` reaches the rail in one press from the terminal.

**Time limits:** none.

## Scope (#525)

Built in MVP (author phase, slugs): `dashboard` (redraw), `my-courses` (new), `catalog` (the course page,
redraw), `lesson-theory`, `lesson-quiz`, `lesson-practice` (new). Shared, drawn once in `design/system/`
(`components.html` and the inventory): header with "Меню" and "Тёмное оформление", sidebar, the two
Sheets, rail, step header, module and course lines, lesson status icons, "Следующий урок" marker, each under its
shadcn name in the inventory (or marked custom with its reason). `account` loses its "Мои
курсы" section; `account` and `not-found` take the frame (product designer edits their prototypes and
acceptance). Tokens: no value must change for light by default (research §4); `design/system/README.md`
"Dark-mode rules" changes from "follow `prefers-color-scheme`" to A525-9.

Not built: rating stars; "Подсказка" in the rail (the mentor UI is not shipped, R6); "Моё решение";
projects, leaderboard, challenges, marketing pages; last activity on "Мои курсы"; a lesson table modal;
step marks for other lessons; theory-read marks; file tree and editor beside the task (F12 stays #40);
instant per-question quiz feedback (built from #764); quiz attempt history on a lesson with no practice step (F19 lives in
Проверки of the practice step; a "Последние попытки" row of such a lesson links its quiz step with no
`attempt`, or the bare lesson URL when the lesson has no quiz step either, `ia.md` Navigation model "Attempt
deep link").

Dev data needs (none blocks the design):

| Need | What | Pages |
|---|---|---|
| DN-1 | lesson page reads stored progress (`getStoredProgress` exists; wiring) | lesson-theory, lesson-quiz, lesson-practice (rail statuses and the module line); catalog (the course line) |
| DN-2 | bulk step state per lesson of a module | none in MVP (step marks of other lessons not built) |
| DN-3 | theory-read flag | none (no theory mark) |
| DN-4 | last activity per course | none (no column) |
| DN-5 | exam or ordinary quiz | lesson-quiz: no data, the question count Q decides (A525-6) |
| DN-6 | theme preference | every page with the header: browser storage only |

Wiring with no new data: `NextLessonView` gains the first outcome (dashboard Card line); the course page
marks the next lesson (rule 8, computed today for the dashboard); the bare lesson URL reads lesson status
and check state (both exist); "Далее" reads the course tree.

### State budget per page

The rows of dashboard, catalog and the three lesson steps list the states drawn in #764.

At most five named states per page (#764 draws more, one per structure to compare); the author draws these, and every other case is one line in the
page's acceptance notes.

| Page | States |
|---|---|
| dashboard | `default`, `first-run`, `all-done`, `no-project`, `error`, `dialog` |
| my-courses | `default`, `first-run` ("Пока нет пройденных уроков" in every row, both drawn courses count lessons), `course-empty` (a course with no visible or no counted lesson), `progress-error`, `error` (root) |
| catalog | `default`, `error` (course error) |
| lesson-theory | `default`, `short-text`, `contents-open`, `last-lesson` ("Открыть курс"), `prerequisite`, `text-error` |
| lesson-quiz | `question`, `right`, `wrong`, `attempt-failed`, `passed`, `theory-open`; `exam` (question 1 under the open "Задание" block of a mock exam, A525-17), the only state with that block: the block on an ordinary quiz-only lesson is a notes line |
| lesson-practice | `default`, `file-open`, `result` ("Вывод" after a run), `starting`, `env-error`, `quiz-left` (the quiz still to pass), `theory-open`, `dialog` |

From #536, two frame-page cases stay notes-only, because both pages are at the cap: my-courses, a course
that cannot be read (F31 error states); dashboard, loading (`ia.md` "Rules (#218)" row "loading", seven
`aria-hidden` Skeletons: two cards and two rows).

Notes-only cases, for the acceptance notes (as of #525; from #764 each page's acceptance notes list its own): session expired (F2), idle warning (F10; on all three step
pages, F36 time limits), the idle stop line with "Открыть практику" (theory and quiz steps, F36 time
limits), quiz closing failure, blocked send (ordinary: error summary on question Q),
sending, refusal, quiz notice, closed check, check-state error, one-pane mode (practice below 1024 px),
dark scheme of every state, the Sheet "Меню" open, the Sheet "Уроки модуля" open; lesson-quiz also the "Задание" block folded, and the "Задание" block above the ordinary question card of a
quiz-only lesson (drawn above the exam screen in `exam`).

## Superseded statements

From #525 these earlier statements are replaced. Each one in `design/flows/` carries a pointer where it
stands; the rows under `design/pages/` get theirs from the product designer in the author phase.

| Where | Statement | Replaced by |
|---|---|---|
| `ia.md` Navigation model, top-bar bullet | A3 "No sidebar anywhere"; the bar "Академия", "Главная", "Курс", user menu | A525-8 |
| `ia.md` Sitemap | "The quiz and the mentor review live in the lesson page's left pane" | A525-1, A525-2 (mentor review stays in Проверки, practice step) |
| `ia.md` Navigation model | Deep links `?tab=theory\|task\|checks\|quiz` and their fallback to Теория | A525-2; `?tab=task\|checks` stays on the practice step only, a tab it does not show falls back to Задание; old links mapped ("Which step the bare URL opens") |
| `ia.md` Navigation model | Attempt deep link `?tab=checks&attempt=`; row 7's Теория fallback | `/practice?tab=checks&attempt=`, the same ten rows, row 7 showing the Задание tab; a lesson with no practice step: its row links the quiz step with no `attempt` (no row applies), or the bare lesson URL when it has no quiz step either (`ia.md` "Attempt deep link") |
| `ia.md` Navigation model, Breadcrumbs | the lesson crumb is the current page, `aria-current="page"`, not a link | A525-16: a link to the bare lesson URL, no `aria-current` |
| `ia.md` Navigation model | Primary action lesson page "Проверить" | the per-view list in the Navigation model (practice "Проверить", theory "Далее", quiz by view) |
| `ia.md` Closed status sets, row "lesson status" | "The lesson page never shows a lesson status" | A525-10: the rail's "Уроки модуля" shows lesson statuses; the step header never does |
| `ia.md` R3, region 1 | "Верхняя панель": "Академия", "Главная", "Курс", user menu | A525-8; R3 "From #525" |
| `ia.md` R6, "Top bar by release" | one bar on every page, never a variant of its own; `aria-current` on "Главная" | A525-8: one page-type difference ("Меню"); `aria-current` on the sidebar or Sheet item |
| `ia.md` A218-3 | the top bar "Академия", "Главная", user menu; `aria-current` only on "Главная" | A525-8 |
| `ia.md` A218-12, ES9, page inventory row "not-found" | "Главная" in the top bar is the way on | A525-8: "Академия" in the header, "Главная" in the sidebar or the Sheet |
| `ia.md` "Loading on arrival (#302)", the activation | a press of "Академия" or "Главная" in the top bar | A525-8: "Академия" in the header, "Главная" in the sidebar or the Sheet |
| `ia.md` NV6 | the elements that stay across a navigation: the skip link, the top bar, a notice; no arrival move for a step change | A525-8, A525-10, "Focus after a step change" |
| `ia.md` NV7 | the idle warning's environment is watched only by the lesson's panel | F36 time limits: every step page of the lesson watches it |
| `quiz.md` header, P1 | quiz as a tab of the lesson page | the quiz step (A525-2) |
| `quiz.md` header | "Every other rule of this file holds on the quiz step" | per mode: exam mode as written, ordinary mode `quiz.md` "Ordinary mode (#525)" |
| `quiz.md` "Views and navigation (#517)" | every quiz uses the exam screen; "Назад", "Далее", "К вопросу 1"; the rail layout of a lesson with no environment | A525-6, A525-7; the navigator stacks under the question |
| `quiz.md` "Sending", "Which view shows", "Error summary and per-question messages", "Focus targets" | a send is pressed in the summary; options and error summary never in one view; the focus rule for a removed summary link unreachable | exam mode only; ordinary mode: `quiz.md` "Ordinary mode (#525)" |
| `quiz.md` F15.6 | the next lesson by "Главная" in the top bar | "Далее" (F38) |
| `quiz.md` "Release scope", `checks.md` "A lesson with no counted check" | "Пройти квиз" in the check bar of a quiz-only lesson; the exam in the rail layout | no check bar on a lesson with no practice step (A525-17); navigator stacked (A525-6) |
| `catalog.md` F5 error states | "Главная" in the top bar is the way on from the not-found page | A525-8 |
| `courses.md` F22 Exit | the top bar ("Академия", "Главная") into F20 | "Академия", or "Меню" and its "Главная" (A525-8); F32 |
| `dashboard.md` F4 Entry | "Главная" or "Академия" in the top bar | A525-8 |
| `lesson-environment.md` F7 Exit | "Главная" / "Курс" in the top bar | A525-8 |
| `lesson-environment.md` F10 time limits, A108-8 | the idle warning only where the lesson's environment panel is shown | F36 time limits |
| `lesson-environment.md` F8 Entry, A10 | the environment starts when the lesson page opens | A525-5 |
| `lesson-environment.md` header, F7 | tabs Теория, Задание, Проверки, Квиз on one page | A525-18 |
| `dashboard.md` F4.3 | "Продолжить" opens Задание | the bare URL (A525-3) |
| `catalog.md` F5.1, F5.4 | module list with "Доступен"; the lesson opens on Теория | A525-15, A525-3 |
| `courses.md` F20, F21; `ia.md` "Several courses (#218)": A218-1, A218-4 to A218-6, A218-14, "Rules (#218)" rows "dashboard order", "course block", "Tab order in `main`, `F6`", "ways to a catalog" | course blocks on the dashboard; "Другие курсы"; the ways to a catalog | A525-14, A525-15, the sidebar, from #764 the menu "Все курсы" (pointer at the head of that section) |
| `accounts.md` F26.2-F26.3 | "Мои курсы" on the account page | A525-13 |
| `auth.md` F2.2, F2.4 | "current path with tab", back on the same tab | the step path with its query |
| `progress.md` F18.3 | row link `?tab=checks&attempt=`; a row of a lesson with no counted check opens Теория or Задание | the practice step link above; the Задание tab, or the quiz step, or the bare lesson URL (`ia.md` "Attempt deep link") |
| `progress.md` F18.2 on the dashboard | the module status "Доступен" for a module with no counted lesson | "Module and course lines" |
| `progress.md` "Module row caption (#308)", When it shows | the caption "not on a "Доступен" row (C is 0)" | "Module and course lines": the caption alone over the visible lessons of a module with no counted lesson |
| `quiz.md` "Pre-send summary", "Sending", "Which view shows" | the retry line and "К вопросу 1" in the exam's pre-send summary, "К вопросу 1" the primary Button there | A525-7: the line in the result block; "Пройти заново" from #764 in the rail (reference-structure.md A764-17); while the failed result shows "Отправить ответы" is secondary |
| `quiz.md` quiz check row ("Пройти квиз"), "Loading", "Answer while the learner is away", "Focus targets" rows "Пройти квиз" and "the first quiz load fails" | "Пройти квиз" selects the Квиз tab, sets `?tab=quiz` and focuses the panel heading `h2` | "Focus after a step change": it opens the quiz step, focus on its h1 |
| `lesson-environment.md` F10.3; `ia.md` R2 "Focus after a background change" item 5 and "Focus when a focused alert disappears" | the stop shown only by the status bar with "Запустить снова", focus from the warning to "Запустить снова" | F36 time limits, "The stop, by step type": on the theory and quiz steps the idle stop line with "Открыть практику", focus to that link |
| `design/pages/lesson/` | layout: tabs, one page | A525-18: normative for internals only; its acceptance notes get a header line saying so (product designer) |
| `design/pages/dashboard/`, `catalog/`, `not-found/`, `lesson/` acceptance notes | the top bar "Академия", "Главная" and `aria-current` on "Главная" | A525-8 (product designer, author phase) |