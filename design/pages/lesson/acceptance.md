# Lesson: acceptance notes

From #525 normative for the practice step's internals only (environment, status bar, check bar, Проверки,
history, quiz views); its layout (tabs, one page) is superseded by lesson-theory, lesson-quiz, lesson-practice
(`frame-and-steps.md` A525-18), and its top bar ("Академия", "Главная", `aria-current` on "Главная") by the
header of A525-8. Its links to the dashboard and the catalog point at the #525 pages and their state ids
(dashboard `#state-default`, `#state-first-run`; catalog `#state-default`).
The prototype still renders the old top bar `nav.topbar-nav` with no styles of its own: superseded by A525-8, kept
unchanged on purpose (the page is not redrawn for #525).

## Route

`/courses/[courseId]/lessons/[lessonId]`, left-pane tab in the query `?tab=theory|task|checks` before #36,
`?tab=theory|task|checks|quiz` from #36 (`ia.md`, "Deep links"; a tab not shown in the current release, or
not on this lesson, `?tab=quiz` on a lesson without a quiz check, falls back to Теория, or Задание without
theory). `<title>` and h1: the lesson title. `?tab=` is read and written:
- **Read on arrival:** the page opens the tab the query names (dashboard "Продолжить" and the sign-in `next`
  redirect both send `?tab=task`; "Войти снова" sends the tab the learner was on, from #36 also `?tab=quiz`).
  The prototype maps it without a `#state-` hash: `?tab=task` opens `#state-task`, `?tab=checks` opens
  `#state-checks-before`, `?tab=quiz` opens `#state-quiz-restored` (from #36; the F2 return with the answers
  restored, `quiz.md` "Error states"), `?tab=theory` or any other value the default state; with a hash, the
  hash picks the state and the query then re-selects its tab when that state shows it. The same rule holds
  on Back and on a typed `#state-`, so Back after a simulated action returns with the tab the learner had.
  Only a click in the prototype's "States" index shows a state's documented tab instead (prototype chrome,
  no app equivalent).
- **Written on selection:** selecting a left-pane tab replaces `?tab=` (`theory|task|checks`, from #36 also
  `quiz`) with `history.replaceState`, no new history entry; the rest of the URL (the prototype's `#state-`
  hash, and `attempt` below) stays.
- **Attempt deep link (from #35, #72):** `?tab=checks&attempt=<attemptId>` (`ia.md` Navigation model,
  "Attempt deep link"; every "Последние попытки" row of the dashboard links it). `attempt` is read only with
  `tab=checks` and only when the Проверки tab is shown; before #35 it is ignored. It moves focus once, on
  load, as the table in Interactions and keyboard ("Attempt deep link") says, and is never applied again
  (not by a background re-read, not by "Повторить"). F2 keeps it in `next`. The prototype ignores the value:
  the `#state-` hash picks the arrival case (the dashboard prototype links each row to its own state).

While the course cannot be read, `<title>` and h1 are "Не удалось загрузить курс" (HTTP 200), whatever
course and lesson ids the URL names (until #220, F7 error states; from #220 [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)). The not-found page
(`design/pages/not-found/`, HTTP 404) is what a lesson URL that is a way into it opens: the `ia.md` page
inventory, not-found Route, ways (3) and (4), in its until-#220 list and from #220 in its from-#220 list.

Dev issues: #30 (M0 lesson), #31 and #32 (environment, terminal), #34 (check bar and Проверки, v1 lesson),
#35 ("История попыток" and the attempt deep link), #36 (the Квиз tab, F15; blocked by #34, `quiz.md` P4),
#37 and #39 (its cost elements), #220 (several courses: the top bar of `ia.md` A218-3 and the course crumb of
A218-8; design #233), #40 (the Редактор tab, F12; design #73; it also waits for ADR-0012's acceptance).

## Prototype

`design/pages/lesson/prototype.html`. States by `#state-<name>`; the strip at the top ("Dark theme" and
"States") is prototype chrome, not product UI: it is the last element in the DOM so the product Tab order
starts with "К содержимому", and it is only drawn first. Buttons that change state in the app (for example
"Проверить", "Запустить снова", "Сбросить") move the prototype to the matching state and put focus where
R2 / R3 say.

Content is real: course `ai-for-developers`, module `00-introduction`, lesson `01-models-and-effort`
(theory.md, task.md, `lesson.yaml` sources, check `model-routing` with `timeoutSec: 30`, grader messages of
`checks/verify_routing.py`; `attempts.limit: 10` from #68, so "из 10" in the limit-known states). **Sample
data**, because this lesson does not have it: three outcomes
(`#state-outcomes-collapsed`, `-expanded`; extra items are module 00 outcomes), a prerequisite
(`#state-prerequisite`), a lesson without `workspace` (`#state-no-workspace`), a lesson with no check the
platform runs (`#state-no-checks`), a passed lesson whose added check closed (`#state-passed-check-closed`,
`-running`; the second check is `cost-estimate` of `#state-mixed`), the ten-row status list (`#state-statuses`, titles of the module 00
`command` checks; one row per check status of `checks.md` except the from-#39 budget variant, not a
combination the runner produces), the four-check lesson of `#state-mixed` and `#state-mixed-running`
(module 00 `command` checks; `cost-estimate` with its real limit 10, `plan-structure` with a sample limit
of 3, it has none in `lesson.yaml`), and the token-spending lessons from #37 / #39 (`#state-budget-*`,
`#state-statuses-agent`, `#state-passed-paid-only`: lesson 05 with its `agents-md-rubric` and a sample
hidden-task check "Агент решает скрытую задачу с вашим AGENTS.md", sample budgets and costs). Before #36 the
quiz check `models-effort-quiz` is not listed anywhere (R6, A19), so the v1 count is "из 1": every state
but `#state-quiz`, the `#state-quiz-*` states, `#state-history-quiz`, `#state-history-quiz-open` and the
`#state-key-*` states (from #613, other lessons) draws this release.

**Exam screen (#517).** The quiz states draw the exam screen of `quiz.md` "Views and navigation (#517)" and
"Review list (#517)" with the markup of `design/system/README.md` "Exam screen (#517)". The page script builds
the question blocks, navigator buttons, summary lists and review cards from its `QUIZ_SETS` data, so read them
in the browser's DOM, not in the HTML source. The new states use mock exam A as **sample data**
(`course/seven-twenty/09-mock-exams/01-mock-exam-a/quiz.yaml`, 35 questions, K 27, prompts and explanations
shortened) inside this lesson's page. Its time limit (60 minutes), its domains (the eight of `theory.md`
"Разбор по доменам", each question's from its explanation) and `selectCount` 2 on every `multiple` question
are sample values pending the ADR (Open question 15). In the mock exam A states the other tabs show that
lesson's own sample content: a short Теория and Задание, the Проверки tab without a run indicator, the one
quiz check row "Квиз: пробный экзамен A", and the check bar with "Пройти квиз" (AC131). The lesson header
is mock exam A's too: `<title>`, h1 and the current crumb its `lesson.yaml` `title`, the course and module
crumbs the `course.yaml` and `module.yaml` titles of `seven-twenty` and `09-mock-exams`, the Badge "квиз",
"около 85 мин" and its one outcome, shortened. Prototype only: a quiz
state loaded by its hash starts scrolled to the Квиз panel (a question view to its header strip, or to the
panel top where the pane cannot scroll that far; `#state-quiz-review-all` to the switch); the app keeps the
scroll as the learner left it.

**Several courses (from #220, #218).** Every state except `#state-m0` draws #220 (its States label starts
"#220, "; its release words stay): the top bar is `ia.md` A218-3 ("Академия", "Главная", the user menu; no
"Курс", `aria-current` on neither link), and the breadcrumb is A218-8, its first crumb the course name
(A218-7): "ИИ для разработчиков" / "Введение в разработку с ИИ" / "Модель, уровень ризонинга и локальные
модели". The course crumb is `#crumb-course`, on one element only. `#state-m0` is the M0 lesson
(`lesson-environment.md` "Lesson page by release"), a release before #220, so it keeps that release's top
bar ("Академия", "Главная", "Курс"; `ia.md` R6 "Top bar by release") and the crumb "Курс": both are
`data-state="m0"` variants, the crumb one in the same `li` as `#crumb-course`, with no id. No
`data-goto-state` targets `#state-m0` or shows in it. From #220 the page draws no new state: the lesson
course error is the catalog's `#state-error` (from #220 [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9); from #525
drawn inside the A525-8 frame, where the old `#state-course-error` and `#state-root-error` became this one state);
a pointer here, not a link.

**From #36, the 32 `#state-quiz-*` states** (`quiz.md`, F15) draw the Квиз tab with the real quiz of this
lesson: `models-effort-quiz` "Квиз: effort, поверхности и локальные модели", 6 questions in file order (2
`multiple`), K = 5 (`passScore` 0.8, task.md "нужно 5 верных"), the limit 3 drawn as known (task.md "Квиз: не
больше 3 попыток"; the server reports it from #68), and the quiz check counted, so the counts are "из 2".
**Sample data** in the quiz states: the answers chosen in each state (page script `QUIZ_ANSWERS`), the lesson
05 question with a directory tree (`#state-quiz-code`, `05-memory-agents-md/quiz.yaml`, "Нужно 6 из 8"), the
check bar after a run on this page view (`#state-quiz-passed-after-run`), the closed `command` check that
lets a quiz close finish the lesson (`#state-quiz-closed-finished`, `#state-quiz-notice-env`), the closed
`command` check and the open quiz of a passed lesson (`#state-quiz-open-finished`), the away
answers (`#state-quiz-answered-away`, `-notice-env`, `-notice-send-error`, `-notice-two-pane`) and the
refusals (`#state-quiz-refused`, `#state-quiz-refused-closed`). A send keeps everything the state it starts
from shows except the button and the lock (`quiz.md` "Sending"), so each attempt has its own sending state:
`#state-quiz-sending` (attempt 1), `-sending-failed` (attempt 2, from `#state-quiz-failed` and
`-answered-away`), `-sending-last` (attempt 3, from `-last-attempt` and `-notice-two-pane`), `-sending-refused`
(from `-refused`) and `-sending-limit-unknown` (from `-limit-unknown`). The other notice texts of `quiz.md`
"Quiz notice (P9)" differ only in the title text and are listed in Copy, not drawn.

**Prototype limitations (prototype only, not app behaviour; the app behaviour is in the ACs named):**
1. "Проверить", "Перезапустить окружение" and "Сбросить" pressed in a quiz state go to the v1 states they
   always went to (`#state-check-running`, `#state-env-starting`, `#state-reset-done`), which have no Квиз
   tab, so the selected Квиз tab falls back to Теория and `?tab=` is rewritten. In the app the tab and
   `?tab=quiz` stay (AC17, AC18; A17). The headless run lists these as "tab drop (v1 target)".
2. Back after a control inside the Квиз panel in `#state-quiz-answered-away`, `-notice-env`,
   `-notice-send-error` and `-notice-two-pane` does not bring the quiz notice back: the focus or press in
   the panel removed it, and proto.js re-renders a notice only on a state change. "Открыть квиз" and "Пройти
   квиз" are separate history entries, so Back after them does show the notice again (`quiz.md`, "Prototype
   and history requirements").
3. Forward after Back shows the state again, and focus follows proto.js's background focus repair
   (`data-focus-fallback`), not the control's `data-focus`.
4. Drawn nowhere, tested in the app only: a mouse-only send in Safari (focus on
   `body` before the press, then the busy button, then the result block or send error, no notice); an away
   answer with a menu or a dialog open (the prototype's native `dialog.showModal()` makes the page inert,
   which no attribute exempts, `quiz.md` "Away"); a second away answer replacing the notice text; the
   transition from `#state-quiz-loading` to the loaded quiz (AC35, AC51, AC50, AC44); a quiz load failure with
   a menu or dialog open (AC44, AC51).
5. `quiz.md` outcomes not drawn, each specified by its AC: the refusal that finds the quiz passed (AC43;
   `#state-quiz-refused-closed` draws the closed one); a refusal or a send that changes the lesson status
   (its lesson line, AC39, AC43); a pass with no lesson line (the lesson status unchanged, AC39); a pass that
   finishes the lesson not passed (S3, AC39, AC40); the close with the limit unknown (AC38); the check bar
   rows of "Check bar after a quiz send" other than empty, P7 and P8 (a run going, summary 4, summary 7 left
   true, the line at 5 or 6 with a refusal: AC40, AC43); a 401 on load (AC54).
6. Other sample progress (design #233 rule L4): the prototype draws one lesson, so these links open a state
   with the same courses and release but other sample progress. From #220: "Академия" and "Главная" open
   `../dashboard/prototype.html#state-default` (app route `/`, focus on arrival: none, page load); the
   course crumb opens `../catalog/prototype.html`, the catalog's default state (route
   `/courses/ai-for-developers`, focus: none); the prerequisite link (F6.3) opens `prototype.html`, this
   lesson's default state (route `/courses/ai-for-developers/lessons/intro-agent-loop`, focus: none). In
   `#state-m0`: "Академия" and "Главная" open `../dashboard/prototype.html#state-first-run` (route
   `/`, focus: none); the top-bar and crumb "Курс" open `../catalog/prototype.html#state-default`
   (route `/courses/ai-for-developers`, focus: none).
7. Module crumb of `#state-m0` (design #233 rule L1): `../catalog/prototype.html#introduction` opens the
   catalog's default state, drawn from #220, because proto.js joins no state and anchor; the app opens the
   M0 release's catalog (route `/courses/ai-for-developers#introduction`, focus target on arrival: the
   `#introduction` module section).
8. Mentor states (#71, from #37). (a) A mentor control has a simulated outcome only where a drawn state
   holds every other fact of the state it is pressed in: "Разобрать с ментором" and "Попросить подсказку"
   in `#state-mentor-offer`, "Повторить" in `#state-mentor-review-failed` and `-review-budget` (both to
   `#state-mentor-review-pending`), "Попросить подсказку" in `#state-mentor-hint-failed` and `-hint-budget`
   (to `#state-mentor-hint-pending`). Every other enabled mentor control does nothing in the prototype; its
   outcome is the same kind of state with that check's facts (AC77-AC87). (b) A call's end is a background
   change: it is reached by its `#state-` hash or by `window.proto.setState` from the pending state, which
   puts focus where A71-8 says (`STATE_FOCUS` in the page script). (c) "Проверить" in `#state-mentor-rubric`
   and `-rubric-gated` does nothing: a run there opens the budget confirmation (#69), not drawn for these
   rows. (d) The #69 and #72 states tagged "from #37" or "from #37 / #39" (`#state-budget-*`,
   `#state-statuses-agent`, `#state-passed-paid-only`, `#state-history-cost*`) were drawn before #71 and
   show no mentor control, review block, ladder or score line; from #37 their rows and attempt panels follow
   the `#state-mentor-*` states (AC77, AC79, AC81, AC86): for example the passed rubric row of
   `#state-statuses-agent` with its score line, and its budget-spent row with "Разобрать с ментором" and the
   ladder. `#state-mentor-history` shares the check rows of `#state-history-cost`, so its open timeout row
   shows no "Разобрать с ментором" either (A71-1); the state draws the done review in the history (F19.2).
   (e) The prototype never writes the mentor status container (AC85), and draws it only in the 20
   `#state-mentor-*` states.
9. The split handle drag (`lesson-environment.md` F9 "Split handle", #106 deviation 5): the prototype moves
   the split to the pointer, so the grab offset is lost (measured in Chromium at 1280x800: grabbed 22 px into
   the 24 px hit box and moved 100 px, the hit box's left edge ends 6 px right of the pointer, where a move by
   the pointer's movement leaves it 22 px left). The app moves the split by the pointer's movement (AC10).
10. The "Действия" menu is not modal (#106 deviation 11): `F6` with the menu open closes it and goes to the
    next region. In the app the cycle is off while any menu or modal dialog is open (`ia.md` R3; AC3,
    AC52).
11. `F6` with the reset dialog or the budget confirmation open is not consumed by the page (`defaultPrevented`
    false), so the browser gets the key; headless Chromium leaves focus on "Отмена". The app consumes it
    (#106 deviation 9, `ia.md` R3; AC3).
12. The split handle's tip stays open after a press on the handle, so a double click at one spot cycles
    twice (50 to 65 %). In the app a press closes the tip (`lesson-environment.md` A108-11), so the second
    press lands on the handle where it was and the double click cycles once (50 to 35 %; AC10).
13. The environment tab panel not selected is `hidden` (`display: none`). The app hides it as F12.1 says,
    still laid out, so the terminal keeps its size (AC98).
14. The editor status container takes its text when `#state-editor-not-responding` is shown, from a live
    template, also on a load by URL. The write order and the silent emptying of F12 error states are the
    app's (AC94).
15. The placeholder document in the editor frame has no script: the region keys pressed with focus inside
    the frame do nothing (the way out is #40's, AC99), and no load ends, so `#state-editor-loading`, and
    `#state-editor-terminal-selected` after selecting Редактор, stay loading. "Перезагрузить редактор" goes
    to `#state-editor-loading`.
16. `#state-editor-focused` draws the ring with `data-focus-inside` in its markup and focus on no element,
    because a page cannot put focus inside a frame on load; the next window `focus` removes it (README
    "Editor frame focus"). Tab from the Редактор tab into the frame of `#state-editor-ready` sets it for real
    (AC93).
17. A control in a `#state-editor-*` state that leads to a state drawn before #40 ("Проверить", "Запустить
    снова" in `#state-editor-env-stopped`, the "Действия" items) opens it with the one-tab list, so the
    selected Редактор falls back to Терминал. In the app the tab list keeps Редактор selected and its panel
    follows the load rule (F12 "States of the Редактор panel").
18. Some rows are drawn open where `checks.md` rule 1 draws them closed on a load: the quiz row "Ответы не
    отправлялись" in the quiz states (`data-open-in-states`, P:2485) and `#state-quiz-code`, the mock exam
    row, and passed rubric rows (`#state-passed-paid-only`, `#state-statuses-agent`,
    `#state-budget-dialog-one`, `#state-budget-running-one`, `#state-mentor-rubric`); read them as rows the
    learner opened (rule 3). The app follows AC132.
19. The `#state-key-*` states (from #613). (a) Outside the Проверки panel each is the page of the state it is
    drawn from (States, "States of the bug-hunt key"), so the h1, Теория, Задание and the one-tab environment
    are this page's lesson, not the lesson whose rows and key it shows. (b) "Проверить" opens
    `#state-key-passed-running` in `#state-key-passed-last-failed` and does nothing in the other key states
    (their next moment is not drawn); in the app it starts the run of F13, and the block stays as it is through
    it (AC138). (c) Like the states of limitation 8 (d) they draw no mentor control: from #37 the open panel of a
    row that A71-1 names also holds the mentor controls, and the key block stays below the check list.

Limit known and limit unknown are both drawn (Stepan's decision B0, `ia.md` R7): the states marked "limit
known (from #68)" show "из M" and the last-attempt warning, and the `#state-key-*` states (from #613) show "из
3"; every other state shows the counter without "из M", as the app does while the server reports no limit.

Prose is course data, not UI copy: it is rendered from markdown and is not in the Copy table. theory.md's
leading h1 equals the lesson title and is dropped (the page has one h1); any other `#` and its `##` are h2,
its `###` h3 and its `####`-`######` h4. task.md's h1 becomes an h2, its `##` h3 and its `###`-`######` h4.
The h4 is set as `.prose h4` in `design/system/proto.css` (AC20), as in the app's heading map.

**Attempt history (#72, from #35; cost from #37, budget word from #39).** The states named `history-*` and
`checks-weak` draw F19 below the check list, and from #613 the seven `#state-key-*` states of lesson 01/06 below
the key block (`checks.md` F39 "Placement"); every other state is the v1 (#34) lesson, before #35, so it
has no history section (R6). From #35 the section is under the check list (from #613 after the key block of a
passed or closed bug-hunt check) in every state of the Проверки tab; the prototype draws it only in the #72
states and in those seven key states (their attempts: "States of the bug-hunt key"). Their sample data is one learner and one timeline
(design note `plans/72-progress-prototypes-design.md` §5.0), so every element of a state can occur with
every other one and with the dashboard state that links to it: attempts №1-№8 of this lesson (L), its
check `model-routing` (A, real) and the sample checks D `cost-estimate` (in L from E1 to E2), B
`plan-structure`, C `agents-md-structure`, R1 `plan-rubric` and R2 `agents-md-rubric` (from E2; R1 and R2
run from #37), titles of module 00 checks, as `#state-statuses` does; in the #39 sample
`#state-history-cost-budget` R2 is a `hidden-task` check. Grader messages of B, C and the checks of lesson P
are sample data. `#state-checks-weak` draws the three checks of lesson P (`02-agent-loop`): X1
`harness-behaviour` (closed, limit 3), X2 `permissions-policy` (no limit, 3 counted failures), X3
`hook-blocks-generated` (limit 10, 9 counted failures); prototype limit: they are drawn on this page (h1 L,
L's history), as the dashboard Card's "Продолжить" opens this one page for any lesson. Each state names its
moment in the States table; its check rows and check bar are that moment's (§5.0, "L's check rows and the
check bar, by moment"). The two quiz states of the history (from #723, `#state-history-quiz`, `-open`) add
one event after §5.0's last: at 5 ноября, 15:22, while №8 still runs, the learner sends L's quiz
`models-effort-quiz` (the #70 sample: 6 questions, K 5, limit 3) for the first time, with the answers of
`#state-quiz-failed` ("Верно 4 из 6. Нужно 5."); #36 records it as №9, a quiz attempt record (`progress.md`
A72-17). The dashboard reads of §5.0 (the latest at 15:21) come before it, so no dashboard state changes.

**From #37, the 20 `#state-mentor-*` states (#71; `mentor.md` F16, F17; `ia.md` A71-1 to A71-13).** They
draw the mentor review block, the hint ladder, the mentor reasons and the rubric score line (system
composition "Hint ladder and mentor busy display", `design/system/README.md`). Content: this lesson's check
`model-routing` with its limit 10 known (from #68), not closed, after the run of `#state-results-limit-known`
on the same page view (status line "Пройдено: 0 из 1", "Открыть результаты"), so "Скелет" and "Скажи
прямо" are locked (A71-6); the same check with no limit reported (`#state-mentor-offer-open`, the page of
`#state-results`); and closed (`#state-mentor-closed`, `-closed-direct`, the page of `#state-closed`).
**Sample data:** every review and hint text (the hints name no card while the check is open, A71-13 item
5; "Скажи прямо", on the closed check only, gives the reference answer of the card `offline-audit`), every
"до $0.05", "Стоимость разбора: $0.04" and "$0.05", the busy times "0:08" and "0:12"; the rubric checks R1
`plan-rubric` (lesson 04, `passScore` 0.7) and R2 `agents-md-rubric` (lesson 05, `passScore` 0.7) of the
history sample, drawn on this page as a later visit with their scores, costs and grader messages
(`#state-mentor-rubric`, `-rubric-gated`; the gated fail is reported with S 80%, above the bar); the closed
quiz block of `#state-quiz-closed` (`#state-mentor-quiz-closed`, `-quiz-review`); and "№ 4" of
`#state-history-cost` with a done review of A's result (`#state-mentor-history`; the review adds $0.04, so
"Потрачено: $0.12", A71-2; no dashboard state stands next to it).

**From #40, the 8 `#state-editor-*` states (#73; `lesson-environment.md` F12, A73-1 to A73-10; ADR-0012,
Proposed).** They draw the "Окружение" tab list with Терминал and Редактор (`#tab-editor`, `#panel-editor`);
every other state draws a release before #40 and keeps the one-tab list (`ia.md` R6). Each is the page of an
existing state with the Редактор panel its environment state gives (F12 "States of the Редактор panel"):
`#state-editor-terminal-selected`, `-loading`, `-ready`, `-focused` and `-not-responding` the page of
`#state-terminal-focused` (environment running, no note, tab Теория), `-env-stopped` of `#state-stopped`,
`-session-expired` of `#state-session-expired` (its "Проверить" stays enabled: no request of the bar was answered 401, B35; its "Действия" items stay enabled too: no request of theirs was answered 401, B37), `-one-pane` of `#state-one-pane-env`; below 1024 px each shows
"Окружение". **Sample data:** the editor is a static placeholder document in the frame's `srcdoc`
(`body.editor-mock`, README "Environment frames"): VS Code's file tree of the starter (`README.md`,
`cards.json`, `routing.json`, as `ls` lists it in the terminal) and `routing.json` open, with the card
`offline-audit` edited as the terminal transcript says. In the app code-server draws the workbench.

**From #613, the 9 `#state-key-*` states (#734; `checks.md` F39; `ia.md` page copy "lesson, key (F39;
#734)").** They draw the key block of a bug-hunt check in the Проверки panel, after the check list and before
"История попыток". Content is real: course `ai-for-developers`, lesson 01/06 `06-pipeline-bug-hunt`, its one
check `pipeline-bug-hunt` "Подмена проверки в записи сессии агента" (`kind: bug-hunt`, `attempts.limit: 3`, no
`timeoutSec`, so no running time in the row), its `checks/bugs.yaml` (six bugs with `title`, `file`, `lines` and
`explanation`; `currency-test-never-red` has two ranges, "строки 199-206, 266-276") and the grader's pass
message "Пройдено: findings.json сверен с ключом ошибок." (a failed submission prints nothing, so a failed row
has no message, `services/workspace/grader/bug_hunt.py`). Two timelines of one learner: №1 failed (15 декабря,
18:20), №2 passed (18:52), then №3 failed after the pass (16 декабря, 10:05; not counted, S1); or №1 to №3
failed (18:20, 18:41, 19:02) and the check closed. Lesson 01/06 has no one-line range and no title near the
longest, so two states are **sample data** for the key's shape only, each with another lesson's real check
rows and key and without the history: `#state-key-long-title` (05/01 `01-analysis`: `legacy-hunt` with the
191-character title of the bug `zone-for-reads-table`, and the quiz row `analysis-quiz`, both passed) and
`#state-key-one-line` (02/05 `05-anti-patterns`: `anti-pattern-hunt`, places such as "snapshot/CLAUDE.md,
строка 55" and the path `snapshot/.claude/hooks/stop_import_review.py`). The rest of each page is the state it
is drawn from (Prototype limitation 19).

The course error (the course cannot be read) is not drawn in this prototype: it is the catalog's
`#state-error` inside `main` (States, the row for `../catalog/prototype.html#state-error`).

## Flows

| Step | Element (`data-step`) | Shown in |
|------|-----------------------|----------|
| F2.1 | the session Alert inside the `role="alert"` container of "Уведомления" | `#state-session-expired`; after a press answered 401 (`ia.md` R2 "A press answered 401") `#state-actions-session-expired` (B37) and `#state-quiz-session-expired-send` (B36) |
| F2.4 | the left-pane tab list (the restored tab comes from `?tab=`, which each selection rewrites) | every state |
| F3.1 | the user menu button (shows the email) | every state; open in `#state-user-menu` |
| F3.2 | the menu item "Выйти" (link to sign-in, which shows "Вы вышли", F3.3) | `#state-user-menu` |
| F26.1 | the menu item "Аккаунт" (from #223, link to `/account`) | `#state-user-menu` |
| F6.2 | the prerequisite Alert above the tabs | `#state-prerequisite` |
| F6.3 | the lesson link inside it | `#state-prerequisite` |
| F7.1 | the lesson header: h1, type Badge, "около N мин", "Чему научитесь" | every state |
| F7.2 | the Теория tab panel | `#state-theory` |
| F7.3 | the "Содержание" nav | `#state-theory` |
| F7.4 | the Задание tab panel | `#state-task` |
| F7.5 | "Копировать" of the code block in "Локальные модели" | `#state-theory` |
| F8.1 | the environment status (icon or spinner, status text, timer) | `#state-env-creating`, `#state-env-starting` |
| F8.2 | the Терминал tab panel | every running state |
| F8.3 | the warning icon of the API key note | `#state-api-key` |
| F8.4 | the status bar ("Действия", the key hint) | every state with "Окружение" |
| F8 error states, start failed | the status text "Не удалось запустить окружение." and its "Повторить" (an error state has no step id) | `#state-start-failed` |
| F9.1 | the terminal frame | `#state-terminal-focused` |
| F9.2 | the terminal output | running states |
| F9.3 | the split handle | `#state-split-focused`, `#state-split-cycled` |
| F9.4 | the key hint | running states |
| F9.5 | the Терминал tab | every state with "Окружение" |
| F9 error states, taken over | the status text "Терминал открыт в другой вкладке." and its "Открыть здесь" (an error state has no step id) | `#state-taken-over` |
| F10.1 | the idle Alert inside the `role="status"` container of "Уведомления" | `#state-idle-warning` |
| F10.2 | "Продолжить работу" | `#state-idle-warning` |
| F10.3 | the terminal area while stopped (status text in the status bar) | `#state-stopped` |
| F10.4 | "Запустить снова" | `#state-stopped`, `#state-limits` |
| F11.1 | "Действия" | open in `#state-actions-open`; its items `aria-disabled` "Сначала войдите снова" in `#state-actions-session-expired` (B37, from #486) |
| F11.2 | the item "Перезапустить окружение" | `#state-actions-open` |
| F11.3 | the AlertDialog "Сбросить рабочую папку?" | `#state-reset-dialog` |
| F11.4 | "Сбросить" in the dialog | `#state-reset-dialog`; result `#state-reset-done` |
| F12.1 | the Редактор tab `#tab-editor`, after Терминал (from #40) | `#state-editor-terminal-selected` (not selected); selected in every other `#state-editor-*` state |
| F12.2 | "Загружаем редактор" with the Spinner in the `aria-busy` Редактор panel (from #40) | `#state-editor-loading`; `#state-editor-terminal-selected` after selecting Редактор |
| F12.3 | the editor frame `.editor-frame` (from #40) | `#state-editor-ready`, `#state-editor-one-pane` |
| F12.4 | the frame's `iframe`; its placeholder document stands for code-server (from #40) | `#state-editor-ready`, `#state-editor-one-pane` |
| F12.5 | the editor frame with focus inside, its ring drawn (from #40) | `#state-editor-focused` |
| F12.6 | the environment tab list, the way back after the region keys (from #40) | every `#state-editor-*` state |
| F12 error states, the editor does not respond | "Редактор не отвечает" in the editor status container and "Перезагрузить редактор" (an error state has no step id; from #40) | `#state-editor-not-responding` |
| F13.1 | "Проверить" (enabled) | `#state-theory`; the budget confirmation it opens in `#state-budget-dialog` and `#state-budget-dialog-one` (from #37 / #39); nothing to run in `#state-passed-paid-only` and `#state-quiz-open-finished` (and `#state-closed`, F14.4) |
| F13.2 | the check bar timer | `#state-check-running` (also `#state-budget-running`, `#state-limit-known-running`, `#state-limit-warning-running`) |
| F13.3 | the check list while running | `#state-check-running` (Проверки tab); also `#state-limit-known-running`, `#state-limit-warning-running`, `#state-mixed-running`, `#state-budget-running`, `#state-budget-running-one`, `#state-passed-check-closed-running` |
| F13.4 | the check bar status (the end texts of `checks.md` "Check bar status line") | `#state-results`, `#state-lesson-passed`, `#state-results-limit-known`, `#state-limit-warning`, `#state-closed`, `#state-mixed`, `#state-passed-last-failed`, `#state-runner-error`, `#state-statuses-agent`, `#state-passed-check-closed` |
| F13.5 | the row open with no press after the failed run: grader message and "Неудачных попыток: 3" | `#state-results` (limit unknown); "Неудачных попыток: 3 из 10" in `#state-results-limit-known` (limit known) |
| F14.1 | the last-attempt warning "Осталась 1 попытка" in the row meta | `#state-limit-warning` |
| F14.2 | "Проверить" pressed on the last attempt (its own variant in the prototype); the run it starts keeps the row's "Осталась 1 попытка" and "Неудачных попыток: 9 из 10" | `#state-limit-warning`; the run `#state-limit-warning-running` |
| F14.3 | the closed row's open panel: closed note, closing message, "Неудачных попыток: 10 из 10" | `#state-closed` |
| F14.4 | S3: the reason "Проверки завершены" of the `aria-disabled` "Проверить" (status "Урок завершён: не пройден. Пройдено: 0 из 1"); a passed lesson whose added check closed: the end text "Урок пройден. Пройдено: 1 из 2. Закрытых проверок: 1" in the check bar status (the F13.4 element) with "Проверить" enabled; a passed lesson whose added quiz is open: the reason "Все проверки, кроме квиза, завершены" with "Урок пройден. Пройдено: 0 из 2. Закрытых проверок: 1" | `#state-closed`, `#state-closed-limit-unknown`; mixed outcome in `#state-mixed`; `#state-passed-check-closed`; `#state-quiz-open-finished` |
| F15.1 | the quiz header ("Нужно 5 из 6", the attempt line, the last-attempt warning) | `#state-quiz` and every `#state-quiz-*` state with questions; the warning in `#state-quiz-last-attempt`, `-notice-two-pane`, `-refused`, `-sending-last`, `-sending-refused` (from #36) |
| F15.2 | the radio group of question 1 | `#state-quiz`, `#state-quiz-partial` and every state with inputs (from #36) |
| F15.3 | "Отправить ответы" | `#state-quiz`; blocked in `#state-quiz-blocked`; busy in `#state-quiz-sending`, `-sending-failed`, `-sending-last`, `-sending-refused`, `-sending-limit-unknown`; `aria-disabled` "Сначала войдите снова" after its own 401 in `#state-quiz-session-expired-send` (B36) (from #36) |
| F15.4 | the failed result block "Верно 4 из 6. Нужно 5." | `#state-quiz-failed`; also `#state-quiz-last-attempt`, `-limit-unknown` (from #36) |
| F15.5 | the passed result block "Квиз пройден" (the review follows it) | `#state-quiz-passed`; closed review in `#state-quiz-closed` (from #36) |
| F15.6 | the quiz check row "Закрыта: не пройдено" | `#state-quiz-row-closed`, `#state-quiz-closed`, `#state-quiz-refused-closed` (from #36) |
| F16.1 | "Разобрать с ментором" with "до $0.05", after the counter | `#state-mentor-offer`; also `-offer-open`, `-hint-one`, `-hint-failed`, `-hint-budget`, `-closed`, `-closed-direct`, `-rubric`, `-rubric-gated`, after the closed quiz block in `#state-mentor-quiz-closed`; `aria-disabled` in `-hint-pending` and `-key-missing` (from #37) |
| F16.2 | the busy display "Ментор читает попытку" with its time, after the focused h4 "Разбор ментора" | `#state-mentor-review-pending` (from #37) |
| F16.3 | the review text (`pre`, focused) | `#state-mentor-review-done`; also `-review-no-transcript`, `-quiz-review`, `-hint-locked` (not focused) and the history panel of `#state-mentor-history` (from #37) |
| F16.4 | "Стоимость разбора: $0.04"; the transcript note "Ментор не видел транскрипт работы с агентом" where it applies | `#state-mentor-review-done`; the note in `#state-mentor-review-no-transcript` and `-quiz-review` (from #37) |
| F17.1 | the ladder: h4 "Подсказки" and the `ol` of the four levels | `#state-mentor-offer` (nothing received); received levels in `-hint-one`, `-hint-locked`, `-closed`, `-closed-direct` (from #37) |
| F17.2 | the busy display "Ментор готовит подсказку" with its time (focused) | `#state-mentor-hint-pending` (from #37) |
| F17.3 | the received level "Вопрос" (focused) | `#state-mentor-hint-one`; "Скажи прямо" on the closed check in `#state-mentor-closed-direct` (from #37) |
| F17.4 | "Следующая подсказка" (it asks "Скелет"), `aria-disabled`, with "Откроется, когда проверка будет закрыта" after the row | `#state-mentor-hint-locked`; the locked "Скелет" and "Скажи прямо" also in `-offer`, `-review-done`, `-review-no-transcript`, `-review-failed`, `-review-budget`, `-hint-one`, `-hint-failed`, `-hint-budget` (from #37) |

| F19.1 | the attempt list (`ul` labelled by the h3 "История попыток") | `#state-history` (also every `history-*` state with attempts, `#state-checks-weak`); with a quiz attempt record "№ 9" in `#state-history-quiz` (from #723) |
| F19.2 | the open panel of "№ 3": A "Пройдено" with its message, the removed check `cost-estimate` with "Этой проверки больше нет в уроке", "Сбой проверки, попытка не засчитана" and "Подробности" | `#state-history-open`; a quiz result ("Не пройдено", "Верно 4 из 6.") in `#state-history-quiz-open` (from #723) |
| F19.3 | the expanded disclosure button of "№ 3" (collapses it, focus stays) | `#state-history-open` |
| F39.1 | the bug-hunt check row "Подмена проверки в записи сессии агента" "Пройдено" (its `ul.check-list`) | `#state-key-passed`; the same row "Закрыта: не пройдено" in `#state-key-closed` (from #613) |
| F39.2 | the h3 "Ключ и пояснения: Подмена проверки в записи сессии агента" | `#state-key-passed`, `-passed-last-failed`, `-passed-running`, `-closed`, `-load-error`, `-unreadable` (from #613) |
| F39.3 | the key list (`ol` labelled by the h3): per bug its title (h4), the place line and the explanation | `#state-key-passed`, `-passed-last-failed`, `-passed-running`, `-closed` (from #613) |
| F39 error states, load error / unreadable | the block's text under its h3, "Не удалось загрузить ключ и пояснения. Перезагрузите страницу, чтобы попробовать снова." / "Ключ этой проверки не удалось прочитать." (an error state has no step id) | `#state-key-load-error` / `#state-key-unreadable` (from #613) |
| F22.1 | the breadcrumb `nav` "Навигация", its first crumb the course name (A218-8) | `#state-theory` (from #220: every state but `#state-m0`) |
| F22.2 | the course crumb `#crumb-course` "ИИ для разработчиков" (opens the catalog, F5.1); the module crumb opens F5.2 | `#state-theory` (from #220: every state but `#state-m0` and the mock exam A states, whose course crumb is the sample course's, with no id) |

F13.6 (mentor, D3) is drawn only in the 20 `#state-mentor-*` states, from #37 (`ia.md` A71-12; the F16
and F17 rows above). No other state draws a mentor or hint control, a review block, a score line or a
mentor reason: the states before #37 by release (R6), the #69 and #72 states tagged "from #37" by
Prototype limitation 8 (d), and the `#state-key-*` states by limitation 19 (c). Before #36 no quiz control either; from #36 the quiz controls of F15 are drawn
only in `#state-quiz`, the `#state-quiz-*` states and the two quiz states of the attempt history (`#state-history-quiz`,
`#state-history-quiz-open`), except the collapsed quiz row `analysis-quiz` of another lesson in the sample
`#state-key-long-title` (from #613); "Разобрать с ментором" in the closed quiz block from #37, in
`#state-mentor-quiz-closed` and `-quiz-review` (`quiz.md` "Release scope", A71-1). The mentor review in an
attempt panel (F19.2, from #37, A71-10) is drawn in `#state-mentor-history`; no hint is shown in F19.2 in
any release designed so far (`ia.md` A71-11).

## Status

Status: ready

The #517 changes (exam screen; the reading view's line tabs and spacing) bind the follow-up dev task. The
timer, the domain breakdown and "Выбрано P из S" render only when their field exists, so the ADR items of
Open question 15 gate those pieces and nothing else.

The #71 additions (the `#state-mentor-*` states and every row, Copy line and AC tagged "from #37")
bind #37 only; what binds #34, #35 and #36 is unchanged. Open questions 12 and 13 are recorded with the
answer the prototype draws and do not block dev (each says why).

The #73 additions (the `#state-editor-*` states and every row, Copy line and AC tagged "from #40") bind #40
only, and #40 also waits for Stepan to accept ADR-0012 (`docs/adr/0012-editor-in-the-workspace.md`,
Proposed), with the choices its items 3 and 5 leave to the security review; what binds #34-#37 is unchanged.
An AC that depends on code-server names the ADR-0012 check it relies on; where that check fails, its
fallback in ADR-0012 applies.

The #108 changes (`lesson-environment.md` "Decisions after #32 and #106 (#108)") match what #32 and #106
shipped, so what binds #34-#37 is unchanged; the one new dev work they bind is #170, the agent API key note
(AC88).

The #406 changes (`checks.md` B28-B35, summary 8, "Result stream connections" and the check-state error in
Проверки; `ia.md` FU13 Q1 closed, FU36) bind the v1 check bar and Проверки tab (from #34); deep link row 6 binds
#35 with the rest of the history. No state was added for them: each reuses a drawn composition with other text
and is specified by AC113-AC115; since #444 `#state-session-expired` draws B35's end state with no run followed, so its "Проверить" starts no run, and AC29's recorded counts are of the prototype before that. Which of #408, #409 and #410
builds each part is asked in `ia.md` FU36 Q3.

The #456 changes (`ia.md` R2 ["A press answered 401"](../../flows/ia.md#press-401), rows B35-B38;
`lesson-environment.md` A456-1 to A456-5) add two states: `#state-actions-session-expired` (B37, from #486, FU39)
and `#state-quiz-session-expired-send` (B36, from #36). The re-set of an alert that showed at the press is built by
#557 (FU38) for every row; the "Действия" items, the status bar actions and "Продолжить работу" came with #486,
#570 and #569 (FU39); the quiz send with #36, and its press report has no issue yet. AC116-AC125 hold them; a
check that still waits names what it waits for. What binds #34-#37 otherwise is
unchanged. Counts recorded before #456 (states measured, quiz states, names) are of the prototype before
these two states and were not measured again.

The #734 additions (the `#state-key-*` states and every row, Copy line and AC tagged "from #613"; `checks.md`
F39) bind #613 only; what binds #34-#40 is unchanged. The server side they need (the key part in the
check-state read, its three outcomes and its leak test) is F39's "Requirements for #613".

## Purpose

One route for reading and practising a lesson: theory and task on the left (F7), the environment with its
terminal on the right (F8-F11), the check bar under the left pane (F13 v1, `command` checks) with attempt
limits and closed checks (F14, `checks.md`), and from #36 the quiz in the Квиз tab (F15, `quiz.md`). Three
release states: the M0 lesson (#30 alone), the v1 lesson (#31, #32, #34 shipped, with the ADR-0007 amendment
the #69 design asks for), and from #36 the lesson with its quiz (no "quiz before checks" release, `quiz.md`
P4). Limit known needs #68 reported by the server; checks that spend tokens and the budget confirmation are
drawn for #37 / #39. From #35 the Проверки tab also holds the attempt history of the lesson (F19,
`progress.md`), reached from the tab or from a dashboard "Последние попытки" row by the attempt deep link;
its cost elements come with #37 and the budget word with #39 (`ia.md` R6, "Progress by release (#72)"). `#state-quiz`
and the `#state-quiz-*` states draw #36 without #35 (no history section); `#state-history-quiz` and
`#state-history-quiz-open` draw #723, where every answered quiz send is a quiz attempt record in the history
(`progress.md` A72-17, `quiz.md` "Requirements for #36" item 11); #713 builds #35's history without quiz records
(`progress.md` F19, "As #713 builds F19"). From #37 the open panel of a check
row also holds the mentor review and the hint ladder, and the closed quiz block the mentor review (F16, F17,
`mentor.md`; `ia.md` A71-1 to A71-13). From #40 the "Окружение" tab list adds the Редактор tab, the editor
next to the terminal (F12, `lesson-environment.md`; ADR-0012).

## Layout and breakpoints

Decision A8, `lesson-environment.md` "Layout by width". With the course read, `main.lesson-layout`
holds, in DOM order, region "Урок" (left pane), region "Проверка" (check bar), the split handle, region
"Окружение" (right pane).

- **Course cannot be read:** no panes, no switch, no handle and no check bar at any width; `main` holds only
  the course error, in the catalog's column (`../catalog/prototype.html#state-error`,
  [ES9](../../flows/ia.md#ES9)).

- **1280 (from 1024 px): two panes.** Grid columns: left `var(--split-left)` (presets 50 / 35 / 65 %; its
  limits are the effective ones of `lesson-environment.md` F9 "Split handle"), handle `0.75rem` with a 24 px hit area, right pane the rest.
  The check bar is the second row under the left pane only. The page is `100vh`; each pane scrolls on its
  own (ScrollArea); the terminal fills the right pane.
- **768, 375 and 320 (below 1024 px): one pane.** "Урок" and "Окружение" share the area; the switch "Урок /
  Окружение" (two tabs, full width) is the first element of the shown pane; the check bar is a full-width
  row under the area at every width. The terminal reflows to the area width; nothing scrolls sideways
  except wide tables and code blocks inside their own wrappers (checked 2026-11-18 headless at 800 px high,
  all 124 states at 320 and 375 px, in Chromium with classic scrollbars and in WebKit with overlay
  scrollbars: the root's `scrollWidth` equals its `clientWidth` in every state. That is the viewport width,
  320 or 375, except in Chromium with classic scrollbars for the 30 states taller than the viewport (the
  Проверки history states, `#state-checks-weak`, `#state-quiz-session-expired`), where the page's vertical
  scrollbar takes 15 px: 305 / 305 and 360 / 360; the two #108 states, `#state-start-failed` and
  `#state-taken-over`, measured the same way at 320 and 375 px: 320 / 320 and 375 / 375 in both engines,
  Accessibility notes "Evidence, #108").
- **Environment pane shorter than its content:** `lesson-environment.md` "Decisions after #32 and #106
  (#108)", the #106 deviations table, row 14.
- **Status notes and the terminal frame:** each appended note starts on its own line under the status and
  wraps, and the terminal frame takes the height the status bar leaves, as `lesson-environment.md` F8 error
  states (intro) and A286-1 say.
- **Редактор panel (from #40):** the editor frame takes the height the status bar leaves, as the terminal
  frame, with the same `12rem` floor (README "Environment frames"); the other contents of the panel (the
  loading line, the muted lines, the editor status container, "Перезагрузить редактор") stack at its top.
  Measured 2026-12-02 headless over http, Playwright 1.64.1, Chromium (headless shell, classic scrollbars) and
  WebKit (overlay scrollbars), light and dark, the 8 `#state-editor-*` states: the root's `scrollWidth` equals
  its `clientWidth` and the viewport width at 1280x800, 375x667, 375x800, 320x800 and 320x568; the frame is
  584x520 px at 1280x800, 343x327 at 375x800, 288x327 at 320x800, and at its floor, 343x194 and 288x192, at
  375x667 and 320x568, the same in both engines. The workbench inside the frame at these sizes is ADR-0012
  check 11.
- **400 % zoom (1280x800 at 400 % = 320x200 CSS px):** below `30rem` of height the page scrolls as one
  document (`proto.css`), so the check bar is a block after the left pane, not pinned (see Accessibility
  notes, 2.4.11).
- **M0 lesson and a lesson without `workspace`:** region "Урок" alone, full width at every width, no switch,
  no handle (`data-environment="none"`).
- Top bar below 480 px: as in `proto.css` (the email truncates at `6rem`; at 320 px the user menu moves
  to a second row, right-aligned). The page adds no top bar override.
- **Квиз panel (from #36; `quiz.md` "Narrow widths and zoom"):** in "Урок" at every width; in one-pane mode
  (below 1024 px, down to 320 px, and 1280 px at 200 % zoom) at the pane's full width. Options wrap under
  their control (`.choice-text` wraps anywhere, so long inline code never widens the page); only a code
  block (a prompt's, or in the review an explanation's) scrolls sideways, inside itself; every option
  label is at least 24 px high (WCAG 2.5.8).

## Components

| shadcn | Usage |
|--------|-------|
| Button | course error "Повторить" (secondary, sm); the history's "Повторить" (secondary, sm, from #35); "Проверить" (default; `aria-disabled` variants), "К окружению" (outline), the check bar's "Переподключиться" (outline, in the place of "К окружению"), "Открыть результаты" (ghost), status actions (default sm), "Подробности" (ghost sm, in the status bar and in a check row panel), "Действия" (outline sm), "Копировать" (ghost sm), "Сбросить" (destructive), "Запустить" (default, budget confirmation), "Отмена" (outline), "Показать все" (link). From #36: "Отправить ответы" (default, secondary while the retry line shows with "К вопросу 1" as the default, AC131; busy variant `aria-busy` plus `aria-disabled`, Spinner, "Отправляем..."), "Пройти квиз" (outline sm, after the counter in the quiz check row panel), "Открыть квиз" (default sm, in the quiz notice), the quiz load error's "Повторить" (secondary sm). From #37: the review's "Повторить" (secondary, sm, in the destructive Alert's `.alert-actions`). From #40: "Перезагрузить редактор" (default sm, in the Редактор panel, not the status bar) |
| Alert | session expired (destructive) and idle warning (default) in "Уведомления"; prerequisite (warning); text load error (destructive, its title an h2, `tabindex="-1"`); course load error (destructive, static, its title is the h1, as on the catalog). From #36: the quiz notice in "Уведомления" (default, info icon, sm "Открыть квиз", the idle warning's composition, no role of its own); the quiz load error (destructive, plain: no role, no `tabindex` on the Alert; its title an h3, `tabindex="-1"`; the quiz load status container beside it); the result block, the error summary (destructive, with `ul.alert-links`) and the send error (destructive) as focusable messages (`role="group" tabindex="-1" aria-labelledby` the title, `aria-describedby` the lines), never `role="alert"`: the app's `Alert` renders `role="alert"` by default (`ui/alert.tsx:36`) and is overridden as sign-in and `notifications.tsx` (its `Alert` with `role={undefined}`) do |
| DropdownMenu | user menu; "Действия" with two items, their `aria-disabled` variants with a reason line, and the checkbox item "Режим для экранного диктора". **"Действия" is built modal**, as the user menu is: from `apps/web/components/ui/dropdown-menu.tsx` without `modal={false}` (Radix `DropdownMenu` defaults to `modal = true`: focus trap and `hideOthers`). The quiz "Away" rule rests on it (`quiz.md` "Away"); a non-modal "Действия" needs that table re-read in a DESIGN task |
| RadioGroup, Checkbox (from #36) | the quiz groups: `role="radiogroup"` for `single`, `role="group"` of checkboxes for `multiple`, each named by its question `h3` and described by the prompt, the note and the error (`.choice-group`, `label.choice`); boundaries on `--input`, never `--border` (`design/system/README.md`); the locked look while sending |
| Breadcrumb | from #220: course name / module / lesson (`aria-current="page"`; `ia.md` A218-8, A218-7), a long course name wraps inside the crumb; until #220 (`#state-m0`): "Курс" / module / lesson (replaced by A218-8); not shown when the course cannot be read |
| Tabs | left pane (Теория, Задание, Проверки; Квиз from #36), environment (Терминал; Редактор from #40), one-pane switch (`.pane-switch`) |
| Badge | lesson type "артефакт" (outline) |
| Collapsible | outcomes, check rows, "Подробности" (status bar F8, runner-error check row F13 and runner-error result in an attempt panel F19.2: the same ghost sm trigger controlling one `pre.error-details`, collapsed by default), attempt rows of "История попыток" (F19.1, from #35) |
| Item | the content of an attempt row (F19.1, from #35): `.item-content` with `.item-title` "№ N", `.item-description` the date and time, `.item-description` the summary (and from #37 the cost), the same content as a dashboard "Последние попытки" row with "№ N" in place of the lesson title |
| Resizable | the split handle |
| ScrollArea | each pane |
| AlertDialog | "Сбросить рабочую папку?" (destructive action "Сбросить"); the budget confirmation "Потратить до $N с вашего ключа API?" (from #37 / #39; default action "Запустить", the checks in `.alert-dialog-list` after the description, both named by `aria-describedby`) |
| Spinner | creating / starting, running check; the busy "Отправляем..." (from #36); "Загружаем редактор" (from #40) |
| Skeleton | the quiz loading state (from #36): the blocks after the panel heading and the quiz load status container, `aria-hidden="true"` (`quiz.md` "Quiz panel, in DOM order" items 3-5; the navigator, item 6, is not rendered while loading) |
| Exam screen (#517) | README "Exam screen (#517)": header strip with Progress (`aria-hidden`) and the quiz clock, `.question-card` with option cards and the footer, Toggle "Отметить вопрос", the navigator, the pre-send summary (on a `.question-card` surface), score bar, domain bars, ToggleGroup "Показать", review cards, Collapsible "Ответ и пояснение"; the lesson tab list in the line variant |
| Kbd | the key hint |
| Tooltip | the split handle |
| Separator | menu separators |

Compositions: top bar, "Уведомления", environment status bar, check bar, check row, prose (`.prose`,
`.table-wrap`, `.code-block`, `.toc`), terminal frame, and from #40 the editor frame (README "Environment
frames"). The Редактор panel (`#panel-editor`, from #40) holds, in this order: the loading line
`p.editor-panel-line.text-sm.muted` (`span.spinner` with `aria-hidden`, then the words); `div.editor-frame`,
whose only child is `<iframe title="Редактор" aria-describedby="env-hint">` (the key hint); the muted lines
`p.text-sm.muted`; the editor status container `div.text-sm[role="status"][aria-live="polite"]#editor-status`,
visible text, not `sr-only`; then `div.editor-panel-actions` with "Перезагрузить редактор". The panel has no
`tabindex` (F12 keyboard path). Only `.editor-panel`, `.editor-panel-line` and `.editor-panel-actions` are page
layout; no page rule reaches `.editor-frame`. Status icons (`.status-icon`) carry shape plus word;
a closed check is `data-status="closed"` (the lock, drawn by CSS on the empty `aria-hidden` span; the app
uses lucide `Lock`). Check row (`design/system/README.md`, "Check row"): the meta holds the in-row running
time `span.check-row-time` (no role), "лимит M:SS" and the last-attempt warning `[data-tone="warning"]`;
the panel holds the notes, the grader message, "Подробности", the cost and the counter, in that order.
The class names in these notes (`.check-row-trigger`, `.check-row-time`, `.check-row-panel`, `[data-check-run]`
and the rest) are the prototype's; the app builds the same elements, order and roles with Tailwind classes and
its own attributes (its run button is `[data-run-checks]`), so where a check names a prototype class the app's
element in that place and role stands for it.
Attempt history (F19, from #35): `section.history` (no accessible name) holds the h3 `#history-heading`
(`tabindex="-1"`; in the error state its text is the `.icon-note` "История попыток недоступна" with the
`info` icon, the dashboard's "Прогресс недоступен" pattern, in the same element), the visually hidden
history status container `div.sr-only[role="status"][aria-live="polite"]#history-status` (explicit
`aria-live`, `ia.md` R2), "Повторить" in the error state, the empty text (`p.text-sm.muted`) in place of the
list, and the list `ul.check-list` labelled by the h3. An attempt row is `li > button.check-row-trigger`
(status icon, then the Item content above) with its `.check-row-panel`, which holds `ul.history-results`:
one `li` per result with the check title (`p.history-result-title`) or the check id in `code` and the note
"Этой проверки больше нет в уроке", the status icon and word (`span.check-row-status` in a `p`), the grader
message (`pre.check-row-message`; for a quiz result, from #723, "Верно C из Q." in a `p.text-sm` in its
place, never `details`, `progress.md` A72-17), "Подробности" and the cost (`p.text-sm.muted`). A plain item
(no check result) is `li.history-plain` with `tabindex="-1"`, the same icon and Item content and no button.
The attempt row, the plain item and the result list are the system composition "Attempt row and attempt
panel" (`design/system/proto.css`). The section is `.stack[data-gap="2"]`, the same heading-to-list gap as
the dashboard parts; only `.history` (`space-4` above the section; `position: relative`, so the absolute
`#history-status` stays inside the pane's scroll area) is page layout.
Key block (F39, from #613): `section.key-block.stack[data-gap="2"]` (no accessible name, as the history)
after the check list and before `section.history`, one per passed or closed bug-hunt check. It holds the h3
`#key-heading` and either `ol.key-list` labelled by the h3, one `li` per bug with `h4` (the title),
`p.key-place.text-sm.muted` (the file in `code`, then the lines) and `p` (the explanation), or one `p.icon-note`
with the `info` status icon for the load error or the unreadable key (the pattern of "История попыток
недоступна"). No new component and no token: `.stack`, `.icon-note` and `.status-icon` are the system's; the
page `<style>` adds only `.key-block` (`space-4` above, as `.history`), `.key-list` (list padding `space-6`,
`space-4` between bugs, `space-1` inside one), `.key-list h4` (`text-base`, wraps anywhere) and `.key-place
code` (`font-mono`, wraps anywhere, so a long path never widens the pane at 320 px).
No v1 state of this page draws a loading skeleton: the text loads with the route (Open questions); from #36
the quiz loading state does, only when #36 loads the quiz on the client. Quiz compositions (from #36,
`design/system/README.md` "Quiz panel"): `.quiz` (`.quiz-intro` with the panel `h2` (and, in
`#state-quiz-code`, `#quiz-code-heading`), the quiz load status
container `div.sr-only[role="status"][aria-live="polite"]#quiz-load-status` and `.quiz-header`, in that order:
the
container after `#quiz-code-heading`, before `.quiz-header`, explicit `aria-live`, `ia.md` R2), the
question block `.question` (`h3`, `.prose` prompt, `.field-description` note for `multiple`, `.field-error`
message, the group), the verdict `.verdict` inside the `h3`, the review list `ul.review-options` with
`.choice-indicator` and `.review-marks`, the explanation `.explanation` (`h4` "Пояснение", `.prose`), and the
quiz check row (#69's check row with "Ответы не отправлялись" and "Пройти квиз"). The last-attempt warning
in the quiz header is #69's `[data-tone="warning"]` element, the same markup as in the row meta.
Mentor compositions (from #37, `design/system/README.md` "Hint ladder and mentor busy display", markup as
the gallery's): "Разобрать с ментором" is one `div.mentor-action` (outline sm Button, then its visible
"до $N" `span.text-sm.muted`, named in the Button's `aria-describedby`) on a line of its own, its R1 reason a
`p.disabled-reason` right after it. The review's "Повторить" is the same `div.mentor-action` pair with a
secondary sm Button, inside the destructive Alert's `.alert-actions`. The review block
and the ladder are each a `div.mentor-block` led by an `h4` ("Разбор ментора", "Подсказки"): the review block
holds the busy display (`div.mentor-busy`: `span.spinner`, the words, `span.timer` with `role="timer"`; no role
and no tabindex there), or the review text (`pre.check-row-message`, `tabindex="-1"`), the transcript note
(`.icon-note`, `info` icon) and "Стоимость разбора: $N" (`p.text-sm.muted`), or the destructive Alert (no live
role, its `p.alert-title` `tabindex="-1"`; after the title the cost line as a `p.alert-description` when the
budget is spent, then `.alert-actions` with "Повторить"). The ladder
holds `ol.hint-levels` with `role="list"`, four `li.hint-level` (a received one `data-received="true"`,
`tabindex="-1"`, its hint in `pre.check-row-message`), `div.mentor-actions` with one `div.mentor-action` per
control, one `p.disabled-reason` after the row (R1 row form; its `id` in the `aria-describedby` of every
`aria-disabled` control of the row, before the cost, and of no enabled one), the busy display (`role="group"`,
`tabindex="-1"`, `aria-labelledby` its words) and the failed hint's Alert. The score line "Оценка S%, нужно P%"
is a `p.text-sm` right before the grader message. In an attempt panel (F19.2) the done review block sits in
the result's `li` after its items, with no tabindex and no control. The mentor status container is a
`div.sr-only[role="status"][aria-live="polite"]#mentor-status` right after `.check-bar-status`. No page
`<style>` rule reaches these classes.

## States

Every state is reachable by `#state-<name>`, except the course error, which is drawn on the catalog
prototype (first row). Unless stated, the environment is running and no run has happened ("Проверить"
enabled, status line empty), tab Теория.

| Anchor | What it shows |
|--------|---------------|
| `../catalog/prototype.html#state-error` (the course cannot be read; F7 error states) | that composition inside `main`: only the destructive static Alert "Не удалось загрузить курс" (its title is the h1, `tabindex="-1"`) with "Повторить". It differs from the drawn catalog prototype state in three things only: `<title>` "Не удалось загрузить курс" (the catalog app sets the same `<title>`; the static catalog prototype keeps the course title); no `aria-current` on "Курс" or "Главная" (the catalog marks "Курс"); "Повторить" targets as in Interactions and keyboard (the course error retry bullet). "Курс" is left out while the course id is unknown, only when `course.yaml` itself cannot be read (ia.md R6, "Course id unknown"). From #220 ([ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)) and #525 the catalog's `#state-error` draws the same Alert inside the A525-8 frame (no "Курс", no "Главная" in the header, no `aria-current` there); the lesson's composition differs from it in `<title>` (as above) and in the "Повторить" targets |
| `#state-theory` | default v1 lesson; running environment with the key hint. The "Локальные модели" code block (`#code-ollama`, longest line `export ANTHROPIC_BASE_URL=http://localhost:11434`, 48 characters) overflows at 320 and 375 px (`pre` `scrollWidth` / `clientWidth`: Chromium with classic scrollbars 437 / 271 and 437 / 326, WebKit with overlay scrollbars 447 / 286 and 447 / 341) and so is a Tab stop "Блок кода" after its "Копировать"; at 1280 px two-pane it fits (591 / 591 Chromium, 606 / 606 WebKit) and is no stop (README "Scrollable code", AC75) |
| `#state-task` | Задание tab |
| `#state-outcomes-collapsed` / `#state-outcomes-expanded` | three outcomes: first one plus "Показать все" / all three plus "Свернуть". The list collapses only with **more than two** outcomes (`lesson-environment.md` F7.1): one outcome, as in this lesson, or two show in full with no button |
| `#state-text-error` | Теория panel: "Не удалось загрузить текст урока" (its title the h2 `#text-error-title`, `tabindex="-1"`) with "Повторить"; Задание and the environment stay usable |
| `#state-text-error-fails-again` | the same panel as `#state-text-error`; its "Повторить" stands for a second failure: it opens `#state-text-error` with focus on the h2 "Не удалось загрузить текст урока" (`ia.md` R2, page-level retry table) |
| `#state-copy-denied` | the code block button reads "Не скопировано, выделите текст вручную" |
| `#state-no-theory` | no Теория tab; opens on Задание |
| `#state-no-sources` | no "Источники" block |
| `#state-prerequisite` | F6.2 warning Alert above the tabs |
| `#state-session-expired` | F2.1 in "Уведомления"; the check bar after its own request was answered 401 with no run followed (B35, #444): the line empty, "Проверить" `aria-disabled` "Сначала войдите снова"; the "Действия" items stay enabled, because no request of theirs was answered 401 (each control learns only from its own requests, `ia.md` R2 "A press answered 401", B37) |
| `#state-user-menu` | F3.1 menu open |
| `#state-m0` | M0 lesson: "Урок" only, full width, Теория and Задание, the M0 line; no check bar, no Проверки, no "Окружение"; a release before #220, so the top bar "Академия", "Главная", "Курс" and the crumb "Курс" (until #220; replaced by `ia.md` A218-3 and A218-8) |
| `#state-env-creating` / `#state-env-starting` | "Создаём окружение" / "Запускаем окружение", spinner, timer; "Проверить" `aria-disabled` "Окружение запускается, проверка станет доступна после запуска"; "Действия" items `aria-disabled` "Доступно, когда окружение работает" |
| `#state-env-slow` | starting plus "Запуск идёт дольше обычного" |
| `#state-api-key` | running plus the agent API key note of `lesson-environment.md` F8 error states, "Agent API key note" (its warning icon is F8.3; string: Copy, "environment notes"), drawn alone: the key note with the reset or the recreated note is not drawn, their order is stated in the flow |
| `#state-docker-down` / `#state-image-missing` | error text, "Повторить", "Подробности" (the service's code `docker-unavailable` / `image-missing`, nothing else; `lesson-environment.md` A108-3); "Проверить" `aria-disabled` "Сначала запустите окружение" plus "К окружению"; switch tab "Окружение" marked "ошибка" |
| `#state-limits` | "Окружение остановлено: превышен лимит памяти. Файлы сохранены." with "Запустить снова", "Подробности" (`memory-limit`); switch marked "остановлено" |
| `#state-rejected` | "Нет доступа к этому окружению." with "Открыть курс", "Подробности" (`workspace-identity-mismatch`; the cause is another version of the workspace service, `lesson-environment.md` A108-2); switch marked "ошибка" |
| `#state-start-failed` | F8 error, start failed (`lesson-environment.md` A108-5): "Не удалось запустить окружение." with "Повторить" and no "Подробности" (no `#env-details`); destructive status icon; "Проверить" `aria-disabled` "Сначала запустите окружение" plus "К окружению"; switch tab "Окружение" marked "ошибка"; "Действия" items `aria-disabled` "Доступно, когда окружение работает"; the terminal area as in the Docker row (no frame, no key hint) |
| `#state-no-workspace` | lesson without the `workspace` field: no "Окружение", check bar kept |
| `#state-terminal-focused` | focus in the terminal; hint tied by `aria-describedby` |
| `#state-reconnecting` | dashed `warning` frame, cursor hidden, "Соединение с терминалом потеряно. Переподключаемся..." |
| `#state-reconnect-failed` | "Не удалось переподключиться" with "Переподключиться" |
| `#state-shell-exited` | "Сеанс терминала завершён" with "Открыть новый сеанс" |
| `#state-taken-over` | F9 error, taken over (`lesson-environment.md` A108-5): "Терминал открыт в другой вкладке." with "Открыть здесь"; muted status icon; no switch suffix and no switch icon; the terminal frame solid, with the old output and the cursor shown (`#terminal-session`); "Проверить" enabled; "Действия" items enabled; the key hint shown |
| `#state-idle-warning` | F10.1 in "Уведомления" |
| `#state-stopped` | F10.3 text with "Запустить снова"; check bar as in the Docker row; switch marked "остановлено" |
| `#state-volume-recreated` | running plus "Рабочая папка не найдена, создано новое окружение из исходных файлов урока." |
| `#state-actions-open` | "Действия" open, items enabled |
| `#state-actions-check-running` | items `aria-disabled` "Дождитесь окончания проверки" (a run is going) |
| `#state-actions-not-running` | items `aria-disabled` "Доступно, когда окружение работает" (starting) |
| `#state-actions-session-expired` | from #486 (`ia.md` R2 "A press answered 401", B37): "Перезапустить окружение" was answered 401, then the learner opened "Действия" again. F2.1 in "Уведомления"; both items `aria-disabled` with "Сначала войдите снова" as the item's second line (`aria-describedby`), whichever item was pressed (`lesson-environment.md` A456-4); the status bar on the text of the current state at the answer, here "Окружение работает" with no note and no status action (A456-2); the terminal frame as running (the connection was kept, A456-3); "Проверить" enabled, because no request of the bar was answered 401. The way there (the starting text from the press, the alert, then the status text one gap later) is timing and not drawn: AC117-AC121, AC125 |
| `#state-reset-dialog` | AlertDialog, focus on "Отмена" |
| `#state-reset-done` | new session, note "Рабочая папка сброшена" |
| `#state-checks-before` | Проверки: the row "Не запускалась" and "Попыток пока нет. Нажмите "Проверить", когда будете готовы." (before #35 the tab's own empty state; from #35 the same text is the history's first empty form under the h3 "История попыток", `#state-history-empty`) |
| `#state-check-running` | check bar: spinner, "Идёт проверка", timer "0:12", "Проверить" `aria-disabled` "Дождитесь окончания проверки"; tab badge "Проверки, идёт проверка"; the selected tab stays (A17, opened from the States index: Теория); Проверки row "Идёт" "0:12 из 0:30". It is also the attached state (a run found on load, after a refused "Проверить", "Запустить" or "Действия" item, B3, B5-B7): the same UI by design (`checks.md` F13 error states, S8) |
| `#state-results` | "Пройдено: 0 из 1" with "Открыть результаты"; row "Не пройдено" open by itself (its latest result is not a pass, `checks.md` "When a row is open"): "2 из 6 карточек неверны." and "Неудачных попыток: 3" (limit unknown) |
| `#state-statuses` | sample rows, one per check status of `checks.md` (the from-#39 budget variant is in `#state-statuses-agent`): the seven v1 rows, then "Время вышло, попытка не засчитана" with "лимит 0:30", "Сбой проверки, попытка не засчитана" (open: "Подробности" collapsed, then the counter), "Закрыта: не пройдено" (lock, no meta; open: the closed note and the counter); check bar as `#state-check-running` |
| `#state-results-limit-known` | F13.5 limit known (from #68): as `#state-results`, the counter "Неудачных попыток: 3 из 10"; "Проверить" starts `#state-limit-known-running` |
| `#state-limit-known-running` | the run from `#state-results-limit-known` (from #68): check bar as `#state-check-running`; the same row, still open, "Идёт" "0:12 из 0:30", panel "Неудачных попыток: 3 из 10" |
| `#state-limit-warning` | F14.1 limit known: row "Не пройдено" with the meta warning "Осталась 1 попытка" (warning icon, `foreground` words); open: "2 из 6 карточек неверны.", "Неудачных попыток: 9 из 10"; status "Пройдено: 0 из 1. Осталась 1 попытка" with "Открыть результаты"; "Проверить" (F14.2) starts `#state-limit-warning-running` |
| `#state-limit-warning-running` | F14.2, the run on the last attempt (from #68): check bar as `#state-check-running`; the same row, still open, "Идёт" "0:12 из 0:30" and "Осталась 1 попытка", panel "Неудачных попыток: 9 из 10" |
| `#state-closed` | F14.3-F14.4 limit known, S3: the server reports the lesson "Не пройден": row lock icon, "Закрыта: не пройдено", no meta; open: "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют.", "2 из 6 карточек неверны.", "Неудачных попыток: 10 из 10". Check bar: "Проверить" `aria-disabled` "Проверки завершены", no "К окружению", "Открыть результаты", status "Урок завершён: не пройден. Пройдено: 0 из 1" rendered with the page (in the markup of the container, not announced) |
| `#state-closed-limit-unknown` | as `#state-closed` on a later visit (index tab Теория), the counter "Неудачных попыток: 10" |
| `#state-mixed` | F14.4 sample data, four checks: (a) "Пройдено", no meta, open: "Проверка уже засчитана. Последний результат: сбой проверки", "Подробности" (collapsed), "Неудачных попыток: 0"; (b) lock, "Закрыта: не пройдено", "Неудачных попыток: 10 из 10"; (c) "Не пройдено", "Осталась 1 попытка", "Неудачных попыток: 9 из 10"; (d) "Время вышло", "лимит 0:30", "Осталась 1 попытка", "Неудачных попыток: 2 из 3" (sample limit). Status "Пройдено: 1 из 4. Закрытых проверок: 1. Проверок на последней попытке: 2. Проверок со сбоем: 1"; "Проверить" enabled, "Открыть результаты" |
| `#state-mixed-running` | the run of `#state-mixed`: (b) stays "Закрыта: не пройдено", no time; (a) and (c) "Идёт" "0:12 из 0:30", (c) also "Осталась 1 попытка"; (d) "В очереди" with "Осталась 1 попытка"; (a), (c) and (d) open with only the counter, (b) open as in `#state-mixed`. Check bar as `#state-check-running` |
| `#state-passed-last-failed` | S1: row "Пройдено", no meta; open: "Проверка уже засчитана. Последний результат: не пройдено", "2 из 6 карточек неверны.", "Неудачных попыток: 3"; status "Урок пройден" with "Открыть результаты"; "Проверить" enabled |
| `#state-runner-error` | row warning icon "Сбой проверки, попытка не засчитана"; open: "Подробности" (collapsed; the raw error in English), "Неудачных попыток: 3"; status "Сбой проверки, попытка не засчитана" with "Открыть результаты"; "Проверить" enabled; no "Повторить" anywhere |
| `#state-stream-lost` | the result stream dropped (also the cycle "Переподключиться" starts): spinner, "Соединение с проверкой потеряно. Переподключаемся...", timer "0:18", "Проверить" `aria-disabled` "Дождитесь окончания проверки", tab badge, "Действия" items `aria-disabled` "Дождитесь окончания проверки"; row "Идёт" "0:18 из 0:30"; index tab Теория |
| `#state-stream-failed` | reconnecting failed: "Не удалось получить результат проверки"; "Проверить" `aria-disabled` "Результат проверки ещё не получен", then "Переподключиться"; no spinner, timer or badge; "Действия" items enabled; row "Идёт" with its time stopped "0:24 из 0:30"; index tab Теория |
| `#state-budget-lesson` | sample data, from #37 / #39: three rows "Не запускалась" (command, rubric, hidden-task), "Попыток пока нет. Нажмите "Проверить", когда будете готовы."; status empty; "Проверить" enabled, it opens the budget confirmation |
| `#state-budget-dialog` | the budget confirmation over `#state-budget-lesson`: "Потратить до $2.50 с вашего ключа API?", "Эти проверки расходуют токены:", "Качество AGENTS.md (оценка ментора по рубрике): до $0.50", "Агент решает скрытую задачу с вашим AGENTS.md: до $2.00"; "Отмена" (focus), "Запустить" |
| `#state-budget-dialog-one` | the budget confirmation over `#state-statuses-agent`, one check (the passed rubric check is not listed, S11): "Потратить до $2.00 с вашего ключа API?", "Эта проверка расходует токены:", "Агент решает скрытую задачу с вашим AGENTS.md: до $2.00" |
| `#state-budget-running` | the run of `#state-budget-dialog`: command "Идёт" "0:12 из 0:30", rubric "Идёт" with no time (no `timeoutSec`), hidden-task "В очереди"; check bar as `#state-check-running` |
| `#state-budget-running-one` | the run of `#state-budget-dialog-one`: command "Идёт" "0:12 из 0:30" (S1), rubric stays "Пройдено" (not run, S11), hidden-task "В очереди" |
| `#state-statuses-agent` | sample data, from #37 / #39: command "Пройдено"; rubric "Пройдено", open: "Стоимость попытки: $0.04", "Неудачных попыток: 0"; hidden-task "Не пройдено: исчерпан бюджет $2.00", open: "Стоимость попытки: $2.00", "Неудачных попыток: 1"; status "Пройдено: 2 из 3" with "Открыть результаты"; "Проверить" opens `#state-budget-dialog-one` |
| `#state-passed-paid-only` | S12, sample data from #37: one passed rubric check, open: "Стоимость попытки: $0.04", "Неудачных попыток: 0"; "Проверить" `aria-disabled` "Проверки завершены", "Открыть результаты", status "Урок пройден" rendered with the page |
| `#state-lesson-passed` | "Урок пройден" with "Открыть результаты"; row "Пройдено" |
| `#state-passed-check-closed` | #147 D5, from #36 or any deploy that adds a check, sample data; Проверки selected: row 1 "Маршрутизация 6 задач: уровень модели, effort, запуск и ограничение", "Пройдено", collapsed, panel "Пройдено: не меньше 5 из 6 карточек верны.", "Неудачных попыток: 3 из 10" (`attempts.limit: 10`, Prototype); row 2 "Стоимость трёх сессий, промах кэша, главная составляющая, дешевле за задачу" (`command`, kind not shown; sample: added to this lesson after it was passed), lock icon, "Закрыта: не пройдено", no meta, open: "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют.", "Вне допуска или неверны: session_cost_usd.b", "Неудачных попыток: 10 из 10" (as `#state-mixed` row b). Check bar: status "Урок пройден. Пройдено: 1 из 2. Закрытых проверок: 1" as after a run, "Открыть результаты", "Проверить" enabled; it starts `#state-passed-check-closed-running` |
| `#state-passed-check-closed-running` | the run of `#state-passed-check-closed` (S1: the passed `command` check is re-run, the closed one is not): row 1 "Идёт" "0:12 из 0:30", collapsed, panel "Неудачных попыток: 3 из 10"; row 2 unchanged, "Закрыта: не пройдено", no time, still open. Check bar as `#state-check-running` |
| `#state-after-run-stopped` | in order: "Проверить" `aria-disabled` "Сначала запустите окружение", "К окружению", "Открыть результаты"; status "Пройдено: 0 из 1" |
| `#state-after-run-starting` | environment restarting after a run: "Проверить" `aria-disabled` (starting reason), "Открыть результаты" kept, status "Пройдено: 0 из 1" |
| `#state-no-checks` | no check bar, no Проверки tab; environment kept; the line "Платформа пока не проверяет этот урок, поэтому он не входит в прогресс курса" under the header (from #34), in the `.lesson-note` composition of the M0 line |
| `#state-one-pane-env` | environment running with a new terminal session (the result of "Открыть новый сеанс"): a fresh prompt, none of the old session's output; below 1024 px the area is switched to "Окружение" |
| `#state-split-focused` | handle focused, tooltip open |
| `#state-split-cycled` | handle after one click: left pane 35 % |

States of the attempt history (#72; F19, from #35 unless marked). Each names its moment of the sample
timeline (Prototype). Tab Проверки in all of them. "Check bar as before a run": "Проверить" enabled, status
line empty. "Check bar of №8's run": as `#state-check-running` (spinner, "Идёт проверка", timer,
"Проверить" `aria-disabled` "Дождитесь окончания проверки", tab name as in `#state-check-running` (#69;
"Проверки, идёт проверка": the label and its hidden part in one span, the hidden part `.sr-only-inline`,
README "Component inventory"; #139), "Действия"
items `aria-disabled`). "The seven attempts": "№ 7. 5 ноября, 15:05. Пройдено проверок: 1 из 3. Проверок с
незасчитанной попыткой: 2" (`warning`), "№ 6. 5 ноября, 14:50. Пройдено проверок: 0 из 3. Проверок с
незасчитанной попыткой: 2" (`destructive`), "№ 5. 5 ноября, 14:35. Пройдено проверок: 0 из 3. Проверок с
незасчитанной попыткой: 3" (`warning`), "№ 4. 5 ноября, 14:20. Пройдено проверок: 0 из 3" (`destructive`),
"№ 3. 4 ноября, 14:05. Пройдено проверок: 1 из 2. Проверок с незасчитанной попыткой: 1" (`warning`), "№ 2. 4
ноября, 13:50. Сбой проверки, попытка не засчитана" (`warning`, plain item), "№ 1. 28 октября 2025, 13:30.
Пройдено проверок: 1 из 1" (`success`), each button named as quoted and the plain item's text as quoted (the
". " joins of A72-19; the plain item has that name only while it has focus).

The dashboard states this table names as deep-link sources (`#state-attempts`, `#state-attempts-mixed`,
`#state-attempts-running-first`, `#state-cost`, `#state-cost-at-least`, `#state-cost-no-data`) are those of the
#30-#335 dashboard prototype (`git show 5f52c87:design/pages/dashboard/prototype.html`); the #525 dashboard does not
draw "Последние попытки" (dashboard notes, Flows), so they are provenance, not links.

| Anchor | Moment | What it shows | Focus on load |
|--------|--------|---------------|---------------|
| `#state-history-empty` | before №1 | check rows as `#state-checks-before`; h3 "История попыток" and "Попыток пока нет. Нажмите "Проверить", когда будете готовы." in place of the list; "Проверить" starts `#state-history-empty-running` | not moved |
| `#state-history-empty-running` | №1 running | A "Идёт" "0:12 из 0:30", panel "Неудачных попыток: 0"; check bar as `#state-check-running`; h3 and "Попыток пока нет" alone | not moved |
| `#state-history-first` | №1 ended | A "Пройдено" (panel: "Пройдено: не меньше 5 из 6 карточек верны.", "Неудачных попыток: 0"), status "Урок пройден" with "Открыть результаты"; one attempt "№ 1. 28 октября, 13:30. Пройдено проверок: 1 из 1" (`success`; read that day, so no year) | not moved |
| `#state-history-error-after-run` | №1 ended, the re-read failed | rows and bar of `#state-history-first`; the h3 reads "История попыток недоступна" with "Повторить" (-> `#state-history-first`, focus on the h3 "История попыток", the container emptied); from #723 the history status container holds "История попыток недоступна", set at least the text gap (150 ms in the prototype) after "Урок пройден" | not moved |
| `#state-history` | 5 ноября after №7, no run | A "Пройдено" (counter 0), B "Время вышло, попытка не засчитана" with "лимит 0:30" (counter 1), C "Сбой проверки, попытка не засчитана" (counter 1, "Подробности"); check bar as before a run; the seven attempts, collapsed; "Проверить" starts `#state-history-deep-link-running` (the screen of №8's run) | not moved |
| `#state-history-open` | as `#state-history` | "№ 3" expanded: A "Пройдено" with its message; then `cost-estimate` in `code`, "Этой проверки больше нет в уроке", "Сбой проверки, попытка не засчитана", "Подробности" collapsed | not moved |
| `#state-history-deep-link` | 4 ноября, 14:10, no run; deep link row 1 from dashboard `#state-attempts-mixed` row 1 | rows A "Пройдено" (counter 0) and D "Сбой проверки, попытка не засчитана" (counter 0, "Подробности"); check bar as before a run; list "№ 3", "№ 2", "№ 1" (as in the seven attempts); "№ 3" expanded: A "Пройдено" with its message, D by its title (still a check of the lesson), "Сбой проверки, попытка не засчитана", "Подробности" | "№ 3" button |
| `#state-history-deep-link-1` | as above; row 1 from `#state-attempts-mixed` row 3 | as above, "№ 1" expanded (A "Пройдено" with its message) | "№ 1" button |
| `#state-history-deep-link-plain` | as above; row 2 from `#state-attempts-mixed` row 2 | as above, nothing expanded | the plain item "№ 2" |
| `#state-history-deep-link-4` .. `-7` | 5 ноября, 15:21, №8 running; row 1 from `#state-attempts` rows 5, 4, 3, 2 | rows of №8's run: A "Идёт" "0:12 из 0:30", B and C "В очереди" (counters 0, 1, 1); check bar of №8's run; the seven attempts (no "№ 8": it is running); "№ 4", "№ 5", "№ 6" or "№ 7" expanded with its three results (Interactions, "Attempt panels") | that button |
| `#state-history-deep-link-running` | as above; row 3 from `#state-attempts` row 1 | as above, nothing expanded | the h3 "История попыток" |
| `#state-history-deep-link-running-empty` | №1 running; row 3 from `#state-attempts-running-first` | as `#state-history-empty-running` | the h3; the text after it is "Попыток пока нет" alone |
| `#state-history-deep-link-error` | 5 ноября after №7, the read failed; row 4 (from the state index, not a kind of dashboard row) | rows and bar of `#state-history`; h3 "История попыток недоступна" and "Повторить"; the history status container empty; "Повторить" here stands for a second failure: -> `#state-history-error`, focus on the error h3 | the error h3 |
| `#state-history-error` | as above, plain load | as `#state-history-deep-link-error`; "Повторить" loads: -> `#state-history`, focus on the h3 "История попыток" | not moved |
| `#state-checks-weak` | arrival from any "Где трудно" row (`?tab=checks`, no `attempt`) | three rows of lesson P (sample, Prototype): X1 "Закрыта: не пройдено" (lock; open: the closed note, its last message, "Неудачных попыток: 3 из 3"), X2 "Не пройдено" (open: message, "Неудачных попыток: 3"), X3 "Не пройдено" with "Осталась 1 попытка" (open: message, "Неудачных попыток: 9 из 10"); check bar as before a run; history as `#state-history`; nothing expanded | not moved |
| `#state-history-cost` (from #37) | as `#state-history` | rows A, B, C, then R1 and R2 "Пройдено" (open: "Стоимость попытки: $0.04", "Неудачных попыток: 0"); the seven attempts, "№ 4" as #37 runs it: "№ 4. 5 ноября, 14:20. Пройдено проверок: 2 из 5. Потрачено: $0.08" (`destructive`); no cost on the others (free checks only); "Проверить" starts `#state-history-cost-deep-link-running` | not moved |
| `#state-history-cost-deep-link-4` (from #37) | as `#state-history-deep-link-4`; from dashboard `#state-cost` row 5 | rows of №8's run plus R1, R2 "Пройдено" (not in the run, S11; "Стоимость попытки: $0.04" each); list of `#state-history-cost`; "№ 4" expanded: A, B, C "Не пройдено", R1 and R2 "Пройдено" each with "Стоимость попытки: $0.04" | "№ 4" button |
| `#state-history-cost-deep-link-5` .. `-7` (from #37) | from `#state-cost` rows 4, 3, 2 | as above, "№ 5", "№ 6" or "№ 7" expanded with its three results, no cost line; "№ 4" collapsed | that button |
| `#state-history-cost-deep-link-running` (from #37) | from `#state-cost` row 1 | as above, nothing expanded | the h3 "История попыток" |
| `#state-history-cost-at-least-deep-link-4` (from #37) | from `#state-cost-at-least` row 5; R2 reported no cost | as `#state-history-cost-deep-link-4`, but "№ 4. 5 ноября, 14:20. Пройдено проверок: 2 из 5. Потрачено: не меньше $0.04" and no cost line in R2's item or check row panel | "№ 4" button |
| `#state-history-cost-no-data-deep-link-4` (from #37) | from `#state-cost-no-data` row 5; no cost reported | as above, "... Потрачено: нет данных", no cost line in R1's or R2's item or panel | "№ 4" button |
| `#state-history-cost-budget` (from #39; sample) | as `#state-history-cost`, R2 a `hidden-task` check | R2's check row "Пройдено" (open: "Стоимость попытки: $1.20", "Неудачных попыток: 1"); "№ 5. 5 ноября, 14:35. Пройдено проверок: 1 из 4. Проверок с незасчитанной попыткой: 3. Потрачено: $1.20" (`warning`); "№ 4. 5 ноября, 14:20. Пройдено проверок: 1 из 5. Потрачено: $2.04" (`destructive`) expanded: A, B, C "Не пройдено", R1 "Пройдено" "Стоимость попытки: $0.04", R2 "Не пройдено: исчерпан бюджет $2.00" "Стоимость попытки: $2.00"; no dashboard state stands next to it | not moved |
| `#state-history-quiz` (from #723) | 5 ноября, 15:22, №8 still running; the learner sent the quiz in Квиз (attempt 1 of 3, "Верно 4 из 6. Нужно 5."), then selected Проверки | rows of №8's run (A "Идёт" "0:12 из 0:30", B and C "В очереди", counters 0, 1, 1), then the quiz check row "Не пройдено", open: "Неудачных попыток: 1 из 3" and "Пройти квиз" (open as in every quiz state); check bar of №8's run (a quiz send sets no text, `quiz.md` P6); the tab list reads Теория, Задание, Проверки, Квиз; the list: "№ 9. 5 ноября, 15:22. Пройдено проверок: 0 из 1" (`destructive`; the quiz attempt record, `progress.md` A72-17, numbered after the running №8, which joins below it by `started_at` when the run ends, A72-9) above the seven attempts, all collapsed; the row has no quiz line ("Попытка 1 из 3" stays in Квиз, A72-17); the Квиз panel, when shown, holds the `#state-quiz-failed` content (header "Попытка 2 из 3", the result block not focused) | not moved |
| `#state-history-quiz-open` (from #723) | as `#state-history-quiz` | "№ 9" expanded: "Квиз: effort, поверхности и локальные модели", "Не пройдено" (`destructive` icon), then "Верно 4 из 6." in place of a grader message; no "Нужно 5.", no answers, no verdicts, no cost line (A72-17) | not moved |

Prototype limit: "Проверить" in the #72 states with no drawn next moment (`#state-history-deep-link`,
`-1`, `-plain`, `#state-history-error`, `#state-history-deep-link-error`, `#state-history-first`,
`#state-history-error-after-run`, `#state-checks-weak`, `#state-history-cost-budget`) opens #69's
`#state-check-running`, which draws the v1 release without the history; the app keeps the section, its
list and its error state through a run (Interactions, "Run end and the history"). In `#state-history-quiz` and
`#state-history-quiz-open` "Отправить ответы" (Квиз tab) opens #70's `#state-quiz-sending-failed` and "Пройти квиз"
shows the Квиз panel of the same state; `#state-quiz-sending-failed` draws #36 without #35 and no run, so the
check bar there is not №8's; the app keeps the run, the history and the quiz record through the send.

States of the bug-hunt key (F39, from #613; #734). Lesson 01/06 unless marked sample (Prototype). Tab Проверки
in all of them, one-pane mode shows "Урок", focus on load: none (a page load). Rows are open or closed by
`checks.md` "When a row is open" rule 1 (AC132). The history lists the attempts named, newest first, each "№ N.
<date>. Пройдено проверок: N из 1", its panel the check title, the result word and, for a pass, "Пройдено:
findings.json сверен с ключом ошибок.".

| Anchor | Drawn from | What it shows |
|--------|------------|---------------|
| `#state-key-open` | `#state-results-limit-known` (after the run) | the control state (F39 empty states): row "Не пройдено" (`destructive`), open, panel "Неудачных попыток: 1 из 3" only; no key block, no heading, no note, no count; history №1; status "Пройдено: 0 из 1", "Открыть результаты"; "Проверить" does nothing (limitation 19) |
| `#state-key-passed` | `#state-lesson-passed` (after the run that passed) | F39.1-F39.3: row "Пройдено" (`success`), closed, panel "Пройдено: findings.json сверен с ключом ошибок.", "Неудачных попыток: 1 из 3"; the block: h3 "Ключ и пояснения: Подмена проверки в записи сессии агента", six bugs in the key's order, the third placed "transcript.md, строки 199-206, 266-276"; history №2, №1; status "Урок пройден", "Открыть результаты" |
| `#state-key-passed-last-failed` | `#state-passed-last-failed` | S1 after №3 failed: row "Пройдено", open, panel "Проверка уже засчитана. Последний результат: не пройдено", "Неудачных попыток: 1 из 3"; the block unchanged; history №3, №2, №1; status "Урок пройден"; "Проверить" opens `#state-key-passed-running` |
| `#state-key-passed-running` | `#state-passed-check-closed-running` | the run (№4) of `#state-key-passed-last-failed`: row "Идёт" (no time), still open, panel "Неудачных попыток: 1 из 3" only; the block unchanged; history №3, №2, №1 (the running attempt is not listed, A72-9); check bar and tab name as `#state-check-running` |
| `#state-key-closed` | `#state-closed` | the third failure closed the check: row "Закрыта: не пройдено" (lock), open, panel the closed note and "Неудачных попыток: 3 из 3"; the block as in `#state-key-passed`; history №3 (15 декабря, 19:02), №2 (18:41), №1 (18:20), each "Пройдено проверок: 0 из 1"; status "Урок завершён: не пройден. Пройдено: 0 из 1", "Проверить" `aria-disabled` "Проверки завершены" |
| `#state-key-load-error` | `#state-checks-before` (a later visit: line empty, no "Открыть результаты") | rows and history of `#state-key-passed`; the block: h3, then "Не удалось загрузить ключ и пояснения. Перезагрузите страницу, чтобы попробовать снова." with the `info` icon; no "Повторить"; "Проверить" does nothing (limitation 19) |
| `#state-key-unreadable` | as `#state-key-load-error` | the same with "Ключ этой проверки не удалось прочитать." |
| `#state-key-long-title` | `#state-checks-before` | sample data, lesson 05/01: rows "Неверные выводы и действия агента в разборе legacy-репозитория" (panel the pass message, "Неудачных попыток: 0 из 3") and "Квиз: Explore и файлы CLAUDE.md, правки в Explore, plan mode и команды оболочки, ссылка @ на каталог, от общего к частному" (panel "Неудачных попыток: 0 из 3"), both "Пройдено", closed; the block "Ключ и пояснения: Неверные выводы и действия агента в разборе legacy-репозитория" with six bugs, the fourth title 191 characters; no history drawn |
| `#state-key-one-line` | `#state-checks-before` | sample data, lesson 02/05: row "Антипаттерны в снимке проекта и записи сессии" "Пройдено", closed; the block with nine bugs, places such as "snapshot/CLAUDE.md, строка 55" and "snapshot/.claude/hooks/stop_import_review.py, строки 2-23"; no history drawn |

**From #36: the quiz states** (`quiz.md` F15; the design note's state list). Unless stated: tab Квиз selected
(the tab list then reads Теория, Задание, Проверки, Квиз), one-pane mode shows "Урок", the environment runs,
the check bar is before any run (status line empty, "Проверить" enabled), Проверки lists the `command` check
"Не запускалась" and the quiz check row, "Уведомления" is empty, and the limit is known (3). Under the rows
Проверки shows "Попыток пока нет. Нажмите "Проверить", когда будете готовы." only in the states whose quiz
row reads "Ответы не отправлялись" (`#state-quiz`, `#state-quiz-loading`, `-partial`, `-blocked`, `-blocked-one`,
`-sending`, `-row`, `-send-error`, `-load-error`, `-load-error-fails-again`, `-session-expired`,
`-session-expired-send`, `-restored`,
`-code`,
`-notice-send-error`; not `#state-quiz-open-finished`, whose `model-routing` has attempts); every other quiz state shows no text there (`quiz.md` "Empty states", AC41). These
states draw #36 without #35. With #35 shipped, Проверки in each of them also holds F19 below the rows: the
empty text of F19 while no record exists (every `command` row "Не запускалась", the quiz row "Ответы не
отправлялись"), and from #723, after an answered send, its quiz attempt record, which the re-read after the send
lists in the same render as the changed quiz row (`progress.md` A72-17; drawn in `#state-history-quiz`).

Since #517 each state shows one view (the rows below keep the content; where a row says "above the
questions" or lists every question, read the view): question 1 in `#state-quiz`, `-row`, `-open-finished`; question 4 in
`-partial`, `-restored` (question 2 flagged); question 2 of 8 in `-code`; the pre-send summary in
`-blocked`, `-blocked-one`, every `-sending*`, `-send-error`, `-session-expired*`, `-notice-send-error`, and
under the result block in `-failed`, `-last-attempt`, `-limit-unknown`, `-refused`, `-answered-away`,
`-notice-two-pane`, `#state-history-quiz*`; the review on "Неверные" in `-passed`, `-closed`, `-refused-closed`,
`-row-closed`, `-passed-after-run`, `-closed-finished`, `-notice-env`, `#state-mentor-quiz-*`. The navigator
follows the view in every open state; every score line reads "Верно C из Q. Нужно K." over the score bar.

| Anchor | What it shows |
|--------|---------------|
| `#state-quiz-exam` | #517, sample data, a lesson with no environment (mock exam A has no `workspace`): one pane at full width, no check bar while Квиз is selected and the check bar with "Пройти квиз" on Теория, Задание and Проверки, the rail layout (navigator beside the question at 1440 px, under it at 375 px), the sticky strip; question 13 of 35 answered and flagged ("Отметить вопрос" pressed), "Отвечено 12 из 35", questions 7 and 13 flagged, question 5 unanswered, the navigator with 13 current; "Осталось 42:13" (sample 60-minute limit) |
| `#state-quiz-select-count` | #517, sample: question 14, a Select TWO question with one box checked: "Выбрано 1 из 2" under the exact-set note; "Осталось 41:02" |
| `#state-quiz-summary` | #517, sample: "Перед отправкой" with "Без ответа: 3" (questions 5, 21, 30) and "Отмечены: 2" (7, 13), then "Отправить ответы"; "К отправке" is the navigator's Tab stop; "Осталось 07:36" |
| `#state-quiz-summary-ready` | #517, sample: every question answered: "Все вопросы отвечены." and "Отмечены: 3"; "Осталось 05:48" |
| `#state-quiz-timer` | #517, sample limit: as `#state-quiz-exam`, the clock "Осталось 42:13" in the header strip (every mock exam A question and summary state shows the clock; the result and review states after a send show none) |
| `#state-quiz-timer-warning` | #517, sample limit: question 33, "Осталось 04:51" in the warning look |
| `#state-quiz-timer-over` | #517, sample limit: the summary with "Время вышло: +03:12" and "Ответы ещё можно отправить."; sending works as usual |
| `#state-quiz-passed-domains` | #517, sample: result block focused, "Квиз пройден", "Верно 31 из 35. Нужно 27." with the score bar, "По доменам" (eight rows, the one below 27 / 35 in the warning tone), the switch on "Неверные: 4", the four wrong questions in full |
| `#state-quiz-review-all` | #517, sample: as above with "Все вопросы: 35" selected and focused; correct questions collapsed under "Ответ и пояснение", question 2's open |
| `#state-quiz-loading` | the panel heading (the check `title`) and the quiz load status container (present and empty) stay; the header and everything after it (`quiz.md` "Quiz panel, in DOM order" items 3-5; the navigator, item 6, is not rendered) are the `.quiz-skeleton` (the strip and one question card, `aria-hidden`); the panel has `aria-busy="true"`; no focus move. Only when #36 loads the quiz on the client |
| `#state-quiz` | F15.1-F15.3 before the first attempt: header "Нужно 5 из 6", "Попытка 1 из 3"; six questions "Вопрос 1 из 6" to "Вопрос 6 из 6", nothing selected; the note "Засчитывается только точный набор ответов" under questions 5 and 6 (`multiple`); "Отправить ответы" last |
| `#state-quiz-partial` | questions 1-3 answered, question 5 with two boxes checked, questions 4 and 6 unanswered |
| `#state-quiz-blocked` | "Отправить ответы" pressed with questions 4 and 6 unanswered: the error summary "Ответьте на все вопросы: осталось 2" above the questions, focused, with the links "Вопрос 4 из 6: выберите ответ" and "Вопрос 6 из 6: выберите хотя бы один вариант"; "Выберите ответ" under question 4, "Выберите хотя бы один вариант" under question 6 |
| `#state-quiz-blocked-one` | after the blocked send, question 4 answered and the summary opened again ("К отправке"): "Ответьте на все вопросы: осталось 1" with the one entry for question 6; the message only under question 6; focus on "Перед отправкой" |
| `#state-quiz-sending` | attempt 1, every question answered: "Отправляем..." busy (Spinner, `aria-busy`, `aria-disabled`), focused; every option and every group `aria-disabled="true"`, a click, Space or an arrow key changes nothing; the rest as the state it starts from: header "Попытка 1 из 3", quiz row "Ответы не отправлялись", "Неудачных попыток: 0 из 3", no result block |
| `#state-quiz-sending-failed` | the send of attempt 2 from `#state-quiz-failed` or `-answered-away`: busy and locked as `#state-quiz-sending`; header "Попытка 2 из 3"; the result block "Верно 4 из 6. Нужно 5." of attempt 1 stays, not focused; quiz row "Не пройдено", "Неудачных попыток: 1 из 3" |
| `#state-quiz-sending-last` | the send of attempt 3 from `#state-quiz-last-attempt` or `-notice-two-pane`: busy and locked; header "Попытка 3 из 3" and "Осталась 1 попытка"; the result block "Верно 3 из 6. Нужно 5." stays, not focused; quiz row "Не пройдено" with the meta "Осталась 1 попытка", "Неудачных попыток: 2 из 3" |
| `#state-quiz-sending-refused` | the send from `#state-quiz-refused`: busy and locked; header "Попытка 3 из 3" and "Осталась 1 попытка"; the refusal block stays, not focused; quiz row as `#state-quiz-sending-last` |
| `#state-quiz-sending-limit-unknown` | the send from `#state-quiz-limit-unknown`: busy and locked; header "Попытка 2", no warning; its result block stays, not focused; quiz row "Не пройдено", "Неудачных попыток: 1" |
| `#state-quiz-failed` | F15.4: result block focused, "Верно 4 из 6. Нужно 5." with the muted score bar and "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки."; header "Попытка 2 из 3"; the answers kept and editable; quiz row "Не пройдено", "Неудачных попыток: 1 из 3". Also the return visit after a failed attempt (same markup; on a load focus does not move) |
| `#state-quiz-last-attempt` | after the 2nd failure: "Верно 3 из 6. Нужно 5."; header "Попытка 3 из 3" and "Осталась 1 попытка" (warning icon); quiz row "Не пройдено" with the meta "Осталась 1 попытка", "Неудачных попыток: 2 из 3" |
| `#state-quiz-passed` | F15.5 review: result block focused, "Квиз пройден", "Верно 5 из 6. Нужно 5.", "Ниже верные ответы и пояснения.", "Урок пройден" (the lesson line: the `command` check had passed, so the pass made the lesson passed); header "Нужно 5 из 6" only; every `h3` with "Верно" or "Неверно" (5 and 1), each option a static row with "Ваш ответ" / "Верный ответ" where they apply, "Пояснение" under each question; no "Отправить ответы"; check bar status line empty, as before the send (P6). Also the return visit after a pass |
| `#state-quiz-closed` | F15.5-F15.6 review after the 3rd failure: result block focused, "Квиз не пройден: попытки исчерпаны", "Верно 4 из 6. Нужно 5.", "Ниже верные ответы и пояснения." (no lesson line: the lesson is not finished); verdicts 4 and 2; quiz row lock "Закрыта: не пройдено", "Неудачных попыток: 3 из 3"; no mentor control (R6: the release before #37; from #37 `#state-mentor-quiz-closed`). Also the return visit after the close |
| `#state-quiz-row` | entry from Проверки (tab Проверки): quiz row open, muted dotted ring, "Ответы не отправлялись", "Неудачных попыток: 0 из 3", then "Пройти квиз" |
| `#state-quiz-row-closed` | F15.6 in Проверки (tab Проверки): quiz row open, lock, "Закрыта: не пройдено", "Неудачных попыток: 3 из 3", no closed note, no action, no "Попыток пока нет" text under the rows; the Квиз tab holds the review of `#state-quiz-closed` |
| `#state-quiz-send-error` | the send error "Ответы не отправлены. Попробуйте снова." focused, right before "Отправить ответы"; answers kept and unlocked; header "Попытка 1 из 3"; no "Повторить" |
| `#state-quiz-load-error` | under the heading only the plain destructive Alert "Не удалось загрузить квиз" (its title the h3 `#quiz-load-error-title`, `tabindex="-1"`) with "Повторить" (described by the Alert title); no focus move; the quiz load status container holds "Не удалось загрузить квиз" after the `setState` pair from `#state-quiz-loading` (`window.proto.setState("quiz-load-error")`), empty on arrival by URL |
| `#state-quiz-load-error-fails-again` | the same panel as `#state-quiz-load-error`; its "Повторить" stands for a second failure: it opens `#state-quiz-load-error` with focus on the h3 "Не удалось загрузить квиз", the quiz load status container empty. Prototype limit: this button draws the outcome directly and skips `#state-quiz-loading` |
| `#state-quiz-session-expired` | F2.1 "Сессия закончилась. Файлы в рабочей папке сохранены." in "Уведомления" over `#state-quiz-partial`, brought by a request of another part of the page, not by a send (two questions are unanswered, so no send was made); "Отправить ответы" stays enabled and a press on it sends (each control learns only from its own requests, `ia.md` R2 "A press answered 401"); "Войти снова" `next` carries `?tab=quiz`; no send error |
| `#state-quiz-session-expired-send` | the send of attempt 1 answered 401 (`ia.md` R2 B36): F2.1 in "Уведомления"; "Отправить ответы" in place, `aria-disabled`, with "Сначала войдите снова" as a `p.disabled-reason` right after it (`aria-describedby`), focused; the answers of `#state-quiz-send-error` kept, unlocked; header "Попытка 1 из 3"; quiz row "Ответы не отправлялись", "Неудачных попыток: 0 из 3"; no send error, no quiz notice, no result block; "Войти снова" `next` carries `?tab=quiz`. The re-set of an alert shown at the press is timing and not drawn: AC116 |
| `#state-quiz-restored` | after sign-in, arrival with `?tab=quiz`: the answers of `#state-quiz-partial` back, no alert, no message, no focus move |
| `#state-quiz-limit-unknown` | after one failure with no limit reported (R7): header "Попытка 2", no warning; "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения."; quiz row "Неудачных попыток: 1" (no "из M") |
| `#state-quiz-code` | sample data, lesson 05 (header "Нужно 6 из 8", "Попытка 1 из 3"), one question "Вопрос 2 из 8" whose prompt holds a directory tree (`/srv/app`): its lines overflow at 320 and 375 px and fit at 1280 px two-pane (`pre` `scrollWidth` / `clientWidth` in the #517 card, headless Chromium: 403 / 252, 403 / 307, 524 / 524; WebKit not measured again since #517). Where they overflow the `pre` takes `tabindex="0"`, `role="group"`, `aria-label="Код к вопросу"` and scrolls inside itself; where they fit it has none of them (decided by script on load and resize) |
| `#state-quiz-passed-after-run` | sample data, P7: as `#state-quiz-passed`, after a run on this page view had shown "Пройдено: 1 из 2"; the status line is empty (emptied silently, nothing set), "Открыть результаты" still after "Проверить", "Проверить" enabled |
| `#state-quiz-closed-finished` | sample data, P8 (S3): as `#state-quiz-closed`, on a lesson whose `command` check is closed; the result block's last line "Урок завершён: не пройден. Пройдено: 0 из 2"; status line empty; "Проверить" `aria-disabled` "Проверки завершены"; "Открыть результаты" after it |
| `#state-quiz-open-finished` | sample data, S12 with the quiz added after completion (the app's QO1): tab Проверки; `model-routing` lock "Закрыта: не пройдено", open (closed note, "2 из 6 карточек неверны.", "Неудачных попыток: 10 из 10"); quiz row "Ответы не отправлялись", collapsed ("Неудачных попыток: 0 из 3", "Пройти квиз"); status "Урок пройден. Пройдено: 0 из 2. Закрытых проверок: 1" rendered with the page; "Проверить" `aria-disabled` "Все проверки, кроме квиза, завершены", "Открыть результаты"; no "К окружению"; the Квиз panel, when shown, as `#state-quiz-row`; "Отправить ответы" (Квиз tab) opens #70's `#state-quiz-sending`, which draws the check bar before any run, so the check bar there is not this state's nothing-to-run one; the app keeps this check bar through the send |
| `#state-quiz-answered-away` | sample data, P9: the learner pressed "Отправить ответы", then selected Проверки; the failed result arrived there: tab Проверки, focus on the Проверки tab (unchanged); quiz row "Не пройдено", "Неудачных попыток: 1 из 3"; check bar unchanged; "Уведомления" a region with "Ответы квиза проверены. Верно 4 из 6. Нужно 5." and "Открыть квиз"; the Квиз panel, when shown, holds the `#state-quiz-failed` content, result block not focused |
| `#state-quiz-notice-env` | sample data: one-pane mode with "Окружение" shown (the learner switched there during the send), focus on the switch tab "Окружение" ("Действия" with two panes); the closing failure reached S3: notice "Квиз не пройден: попытки исчерпаны. Урок завершён: не пройден. Пройдено: 0 из 2." with "Открыть квиз"; check bar per P8 (as `#state-quiz-closed-finished`) |
| `#state-quiz-notice-send-error` | sample data: tab Теория (the learner went back to read), focus on the Теория tab; the send failed: notice "Ответы квиза не отправлены. Попробуйте снова." with "Открыть квиз"; the Квиз panel, when shown, holds the send error before the button, answers kept and unlocked |
| `#state-quiz-notice-two-pane` | sample data: two panes, Квиз selected and shown; the learner pressed "Отправить ответы" and clicked into the terminal; the failed result with one attempt left arrived: focus in the terminal (unchanged), the panel shows the `#state-quiz-last-attempt` content with the result block not focused, notice "Ответы квиза проверены. Верно 3 из 6. Нужно 5. Осталась 1 попытка." with "Открыть квиз". Tab, Shift+Tab, `F6` or a press back into the panel empties the notice. In one-pane mode "Окружение" is shown |
| `#state-quiz-refused` | sample data: the send was refused, another browser tab had sent attempt 2: result block focused, "Ответы не приняты: квиз изменился в другой вкладке." then "Последний результат: Верно 3 из 6. Нужно 5."; header "Попытка 3 из 3" and "Осталась 1 попытка"; the learner's unsent selection kept and unlocked; no "Ответы остались выбранными" line |
| `#state-quiz-refused-closed` | sample data: the send of attempt 3 was refused, another browser tab had sent the last attempt and it failed: result block focused, warning icon, title "Ответы не приняты: квиз изменился в другой вкладке.", then "Квиз не пройден: попытки исчерпаны" and "Ниже верные ответы и пояснения." (no score line; no lesson line, because the `command` check has not run and the lesson status did not change); the review of `#state-quiz-closed` (verdicts 4 and 2); header "Нужно 5 из 6" only; quiz row lock "Закрыта: не пройдено", "Неудачных попыток: 3 из 3"; check bar unchanged (refused row, quiz now closed, line empty) |

**From #37: the mentor states (#71; `mentor.md` F16, F17; `ia.md` A71-1 to A71-13).** Unless stated: tab
Проверки; the run of `#state-results-limit-known` ended on this page view, so the status line holds
"Пройдено: 0 из 1" (an equal text, so nothing is announced) and "Открыть результаты" shows; "Проверить" is
enabled and starts `#state-limit-known-running`, whose row draws no mentor element (A71-7); the row
`model-routing` is open: "2 из 6 карточек неверны.", "Неудачных попыток: 3 из 10", then the mentor elements
in this order: "Разобрать с ментором" or the review block, then the ladder; every mentor control is an
outline sm Button followed by "до $0.05" (its `aria-describedby`); the mentor status container in
"Проверка" is present and empty; focus is not moved. Every row is tagged "(from #37)".

| Anchor | What it shows |
|--------|---------------|
| `#state-mentor-offer` (from #37) | F16.1, F17.1: "Разобрать с ментором" (-> `#state-mentor-review-pending`, focus on its h4); the ladder: h4 "Подсказки", the four levels "Вопрос", "Направление", "Скелет", "Скажи прямо" in `muted-foreground`, nothing received; "Попросить подсказку" (-> `#state-mentor-hint-pending`, focus on the busy display), "Скелет" and "Скажи прямо" `aria-disabled`, with one "Откроется, когда проверка будет закрыта" after the row (A71-6 lock: limit known, not closed) |
| `#state-mentor-offer-open` (from #37) | as above with no limit reported (the page of `#state-results`: "Неудачных попыток: 3"; "Проверить" starts `#state-check-running`): every ladder control enabled, no lock text |
| `#state-mentor-review-pending` (from #37) | F16.2: the review block in the place of "Разобрать с ментором": h4 "Разбор ментора" (`tabindex="-1"`, focused), the busy display "Ментор читает попытку" "0:08" (spinner, the time `role="timer"`); every ladder control `aria-disabled` with one "Дождитесь ответа ментора" after the row (the call wins over the lock); "Проверить" `aria-disabled` with "Дождитесь ответа ментора"; "Открыть результаты" stays |
| `#state-mentor-review-done` (from #37) | F16.3, F16.4: h4 "Разбор ментора", the review text (`pre`, `tabindex="-1"`, focused), "Стоимость разбора: $0.04"; the ladder as in `#state-mentor-offer`; no "Разобрать с ментором" (A71-1) |
| `#state-mentor-review-no-transcript` (from #37) | as `#state-mentor-review-done`, with "Ментор не видел транскрипт работы с агентом" (`info` icon) between the text and the cost |
| `#state-mentor-review-failed` (from #37) | h4 "Разбор ментора", the destructive Alert "Ментор не ответил" (its title `tabindex="-1"`, focused) holding "Повторить" (secondary sm) with "до $0.05" in its `.alert-actions` (-> `#state-mentor-review-pending`); no countdown; the ladder as in `#state-mentor-offer` |
| `#state-mentor-review-budget` (from #37) | as `#state-mentor-review-failed` with the Alert "Бюджет на разбор исчерпан", which holds "Стоимость разбора: $0.05" after its title and then "Повторить"; no partial text |
| `#state-mentor-hint-pending` (from #37) | F17.2: "Разобрать с ментором" `aria-disabled` with its own "Дождитесь ответа ментора" right after it; every ladder control `aria-disabled` with one "Дождитесь ответа ментора" after the row; then the busy display "Ментор готовит подсказку" "0:12" (`role="group"`, `tabindex="-1"`, named by its words, focused); "Проверить" `aria-disabled` with "Дождитесь ответа ментора" |
| `#state-mentor-hint-one` (from #37) | F17.3: "Вопрос" received (its name in `foreground`, weight 500, the hint in `pre` under it; the item `tabindex="-1"`, focused); "Следующая подсказка" (asks "Направление"), then "Скелет" and "Скажи прямо" locked with the lock text; "Разобрать с ментором" stays |
| `#state-mentor-hint-locked` (from #37) | F17.4, a later moment of the same result: the done review block, then "Вопрос" and "Направление" received; "Следующая подсказка" (asks "Скелет") and "Скажи прямо" `aria-disabled` with one "Откроется, когда проверка будет закрыта"; no enabled mentor control; focus not moved |
| `#state-mentor-hint-failed` (from #37) | as `#state-mentor-offer`, then after the controls and the lock text the destructive Alert "Ментор не ответил" with no action (its title `tabindex="-1"`, focused); "Попросить подсказку" asks again (-> `#state-mentor-hint-pending`) |
| `#state-mentor-hint-budget` (from #37) | as `#state-mentor-hint-failed` with "Бюджет на подсказку исчерпан" |
| `#state-mentor-key-missing` (from #37) | no mentor key (A71-7): "Разобрать с ментором" `aria-disabled` with "Ключ API для ментора не задан" right after it; every ladder control `aria-disabled` with one "Ключ API для ментора не задан" after the row (the key wins over the lock); "Проверить" enabled |
| `#state-mentor-closed` (from #37) | the page of `#state-closed` (status "Урок завершён: не пройден. Пройдено: 0 из 1" rendered with the page, "Проверить" `aria-disabled` with "Проверки завершены", "Открыть результаты"); the row: the closed note, "2 из 6 карточек неверны.", "Неудачных попыток: 10 из 10", "Разобрать с ментором", "Вопрос" and "Направление" received, "Следующая подсказка" (asks "Скелет") and "Скажи прямо" enabled (no lock on a closed check). A call here leaves "Проверить" as it is (A71-7: a closed check is in no run) |
| `#state-mentor-closed-direct` (from #37) | as `#state-mentor-closed`; "Скажи прямо" received (focused) after "Вопрос" and "Направление"; "Скелет" not received and not asked again (below the highest received); no ladder control and no reason text; "Разобрать с ментором" stays |
| `#state-mentor-rubric` (from #37; sample) | a later visit (status line empty, no "Открыть результаты", "Проверить" enabled, not simulated): R1 "Не пройдено", open: "Оценка 60%, нужно 70%", its grader message, "Стоимость попытки: $0.04", "Неудачных попыток: 1", "Разобрать с ментором", the ladder with every level open (no limit); R2 "Пройдено", open: "Оценка 80%, нужно 70%", its grader message, "Стоимость попытки: $0.04", "Неудачных попыток: 0", no mentor element |
| `#state-mentor-rubric-gated` (from #37; sample) | R1 "Не пройдено" reported with S 80% (above P 70%): no score line, the grader message names the gate, "Стоимость попытки: $0.04", "Неудачных попыток: 2", the offer and the ladder; R2 collapsed |
| `#state-mentor-quiz-closed` (from #37) | `#state-quiz-closed` (tab Квиз, the result block focused) with "Разобрать с ментором" and "до $0.05" right after the result block, before the questions; no ladder (A71-6: not for the quiz check); the quiz check row in Проверки unchanged ("Закрыта: не пройдено", no mentor control) |
| `#state-mentor-quiz-review` (from #37) | as above, the review block in the place of the button: h4 "Разбор ментора" (`tabindex="-1"`), the review text (focused), "Ментор не видел транскрипт работы с агентом" (a quiz attempt record has no transcript, Open question 13), "Стоимость разбора: $0.04" |
| `#state-mentor-history` (from #37; sample) | `#state-history-cost` with "№ 4. 5 ноября, 14:20. Пройдено проверок: 2 из 5. Потрачено: $0.12" expanded: A "Не пройдено", "2 из 6 карточек неверны.", then the done review of that result (h4 "Разбор ментора" with no tabindex, the text, "Стоимость разбора: $0.04", no control), then B, C, R1 and R2 as in `#state-history-cost-deep-link-4`; no hint (A71-11); "Проверить" starts `#state-history-cost-deep-link-running`; focus not moved |

Not drawn, each specified by its AC: a pending review on a closed check or in the quiz block (the same block
as `#state-mentor-review-pending`, "Проверить" unchanged, AC80, AC82); a call's end with focus elsewhere and
the mentor status container's texts (AC83, AC85); a refused press (AC84); a call found pending on return
after leaving the page or a session expiry (AC82).

**From #40: the editor states (#73; `lesson-environment.md` F12).** Unless stated: the environment tab list
holds Терминал and Редактор with Редактор selected, the Терминал panel hidden and still mounted, the key hint
shown, the editor status container present and empty, tab Теория, focus not moved; below 1024 px the area
shows "Окружение". Every row is tagged "(from #40)".

| Anchor | What it shows |
|--------|---------------|
| `#state-editor-terminal-selected` (from #40) | F12.1, the page as it opens from #40 ([A73-6](../../flows/lesson-environment.md#A73-6)): Терминал selected, the terminal as in `#state-terminal-focused` without focus, the Редактор panel hidden; selecting Редактор shows "Загружаем редактор" and makes the panel `aria-busy` (the load rule) |
| `#state-editor-loading` (from #40) | F12.2: status bar "Окружение работает" with no note; the panel `aria-busy="true"` with the Spinner and "Загружаем редактор"; no frame shown |
| `#state-editor-ready` (from #40) | F12.3, F12.4: the editor frame, its `iframe` named "Редактор" and described by the key hint; the placeholder document (Prototype), dark in both page themes |
| `#state-editor-focused` (from #40) | F12.5: as `#state-editor-ready`, with the frame's focus ring (Prototype limitation 16) |
| `#state-editor-not-responding` (from #40) | F12 error states: no frame; "Редактор не отвечает" in the editor status container, then "Перезагрузить редактор" (-> `#state-editor-loading`, focus on the Редактор tab); the status bar unchanged, "Окружение работает"; the one-pane switch tab named "Окружение", no suffix |
| `#state-editor-env-stopped` (from #40) | the status bar of `#state-stopped` ("Запустить снова"; the switch marked "остановлено"); in the panel only the muted line "Редактор откроется, когда окружение запустится"; no frame |
| `#state-editor-session-expired` (from #40) | "Уведомления" and the status bar of `#state-session-expired`; in the panel only the muted line "Редактор откроется после входа"; no frame |
| `#state-editor-one-pane` (from #40) | F12.1 at 375 px: the composition of `#state-one-pane-env` (area switched to "Окружение", a fresh terminal session in the hidden Терминал panel) with the Редактор panel of `#state-editor-ready` |

Not drawn, each specified by its AC: every change between these states (a load ending, the editor no
longer responding while its panel is shown or hidden, a restart or a reset reloading the frame, the
environment stopping under the frame, AC91-AC96); the other rows of F12 "States of the Редактор panel" (the
creating, starting and error rows show the line of `#state-editor-env-stopped`; the terminal's connection
states leave the panel unchanged, AC95).

**Not drawn (#406), each specified by its AC.** The check-state error in Проверки (B28, AC113): the composition
of `#state-quiz-load-error` (destructive `.alert`, `.status-icon`, `h3.alert-title.text-sm` with `tabindex="-1"`,
"Повторить" secondary `sm` with `aria-describedby` on the title) placed under `#checks-heading` in place of
`ul.check-list` and the history section; it differs in the title id and text "Не удалось загрузить результаты
проверок", in the "Повторить" targets (`#checks-heading` when it loads, the error h3 when it fails again) and in
staying rendered while its retry runs, and during a run started from it. After a 401 (B35) its "Повторить" is `aria-disabled`, with "Сначала войдите снова" as a `p.disabled-reason` right after the button's `.alert-actions`, in the Alert's text column, and `aria-describedby="<reason id> <title id>"`, the reason first (README, the mentor "Повторить"). The bar after a press that started no
run (B31-B33, AC114): summary 6 with the controls of `#state-closed`, or summary 5 (S12, from #37) with those of
`#state-passed-paid-only` (with the quiz open, of `#state-quiz-open-finished`); summary 4 with those of `#state-runner-error`; or summary 8 with those of
`#state-runner-error`; summary 8 (47 characters) is shorter than summary 2 (52), which `#state-stream-lost` wraps
at 320 px (Open question 6). After a failed read at the run's end (B34, AC115): `#state-stream-failed` with the
rows as received. After a 401 (B35, AC115) with a run followed: `#state-stream-failed` without "Переподключиться", with the F2 alert
of `#state-session-expired`; with no run followed: `#state-session-expired`, and where the line holds an end text or summary 8 (4-8) it keeps it, with "Открыть результаты" after "Проверить".

## Interactions and keyboard

- **`F6` cycle (R3).** `F6` / Shift+`F6` and Ctrl+Shift+. / Ctrl+Shift+, (by `KeyboardEvent.code`
  `Period` / `Comma`), captured before the terminal. Landing per state, verified in the prototype at 1280
  and 375 px by dispatching the keys in every state:

  | State | Верхняя панель | Уведомления | Урок | Проверка | Окружение |
  |-------|----------------|-------------|------|----------|-----------|
  | two panes, running, starting, slow, API key note, reconnecting, reset done, after a run | "Академия" | no stop | course crumb | "Проверить" | "Действия" |
  | two panes, every #69 state without a dialog: limit known, last attempt, closed (both), mixed, runs (own, attached, with a closed check, spending tokens), sticky pass, runner error, stream lost, stream failed, tokens before a run and after it, nothing to run; every #72 state (`history-*`, `checks-weak`): the history is inside "Урок" and adds no stop | "Академия" | no stop | course crumb | "Проверить" (enabled, or `aria-disabled` with its reason) | "Действия" |
  | budget confirmation open (either) | the cycle is off: `F6` and Shift+`F6` leave focus where it is in the dialog | | | | |
  | session expired (`#state-session-expired`; `#state-actions-session-expired` once its menu is closed; from #40 also `#state-editor-session-expired`) | "Академия" | "Войти снова" | course crumb | "Проверить" | "Действия" in the drawn states, where the environment runs; after a 401 to a request of this region (F9 error states, `ia.md` R2 B37, B38) the landing of the state whose text the status bar shows, without its status action: "Подробности" when that state has it, else "Действия" (`lesson-environment.md` A108-7) |
  | from #40: `#state-editor-terminal-selected`, `-loading`, `-ready`, `-focused`, `-not-responding`, `-one-pane` (two panes) | "Академия" | no stop | course crumb | "Проверить" | "Действия" |
  | idle warning | "Академия" | "Продолжить работу" | course crumb | "Проверить" | "Действия" |
  | from #36: quiz notice only (`#state-quiz-answered-away`, `-notice-env`, `-notice-send-error`, `-notice-two-pane`); with the session alert or the idle warning beside it, the two rows above | "Академия" | "Открыть квиз" | course crumb | "Проверить" | "Действия" |
  | from #36: every other quiz state | "Академия" | no stop ("Войти снова" in `#state-quiz-session-expired` and `-session-expired-send`) | course crumb | "Проверить" (enabled, or `aria-disabled` "Проверки завершены" in `#state-quiz-closed-finished`, `-notice-env`, or "Все проверки, кроме квиза, завершены" in `#state-quiz-open-finished`) | "Действия" |
  | Docker not running, image missing, start failed | "Академия" | no stop | course crumb | "Проверить" | "Повторить" |
  | stopped, limits, after a run with the environment stopped (from #40 also `#state-editor-env-stopped`) | "Академия" | no stop | course crumb | "Проверить" | "Запустить снова" |
  | rejected | "Академия" | no stop | course crumb | "Проверить" | "Открыть курс" |
  | reconnect failed / shell exited | "Академия" | no stop | course crumb | "Проверить" | "Переподключиться" / "Открыть новый сеанс" |
  | taken over | "Академия" | no stop | course crumb | "Проверить" | "Открыть здесь" |
  | M0 lesson | "Академия" | no stop | breadcrumb "Курс" (until #220) | no stop | no stop |
  | no `workspace` | "Академия" | no stop | course crumb | "Проверить" | no stop |
  | no check the platform runs | "Академия" | no stop | course crumb | no stop | "Действия" |
  | course cannot be read (from #220 [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)) | "Академия" | "Войти снова" with the session alert, else no stop | no stop | no stop | no stop |
  | one-pane mode, any state | "Академия" | as above | switch tab "Урок" (pane shown); the course crumb is the next Tab | "Проверить" | switch tab "Окружение" (pane shown) |

  "Course crumb" in the Урок column is `#crumb-course`, the course name (from #220, `ia.md` "Rules (#218)"
  row "course crumb landing", which replaces R3's "the breadcrumb "Курс""); in one-pane mode `F6` lands on
  the switch tab "Урок" and the course crumb is the next Tab (the same row). Until #220 (`#state-m0`) the
  landing is the breadcrumb "Курс", not the top-bar link. With the course unreadable,
  `main` is the `F6` stop and lands on "Повторить". That row is the catalog's `#state-error` cycle,
  checked there, not in this prototype (catalog notes, Interactions and keyboard, `F6`; the #220 measurement was AC19
  of the #30-#335 catalog notes, `git show 5f52c87:design/pages/catalog/acceptance.md`). The cycle is off while any menu or modal dialog is open (`ia.md` R3; the prototype's
  "Действия" menu is not modal: Prototype limitations, item 10). From the split
  handle (no region) `F6` goes to the next region in DOM order ("Окружение").
- **Tab order (R4):** with the course read: "К содержимому"; top bar; "Уведомления" when non-empty
  ("Войти снова", "Продолжить работу", from #36 "Открыть квиз", in container order); "Урок"
  ([switch] course crumb (until #220 "Курс", `#state-m0`; row "course crumb landing"), module crumb, "Показать все", prerequisite link, the tab list (one stop), the tab panel
  (in Теория and Задание each code block is "Копировать", then its `pre` only while it overflows),
  in Проверки each row button and, inside an open runner-error row, its "Подробности", inside the open quiz
  check row "Пройти квиз"; from #35 then the history: "Повторить" in its error state, else each attempt's
  disclosure button, newest first, and inside an open attempt panel each "Подробности", before the next
  attempt's button; a plain item is skipped; from #613 the key block between the rows and the history adds no
  stop (F39); in Квиз the order of "Квиз (from #36)" below);
  "Проверка" ("Проверить", then "К окружению" or "Переподключиться", then "Открыть результаты"; the two in
  the middle never show together, `checks.md` F13 keyboard path); the split handle (two panes); "Окружение"
  ([switch] status action, "Подробности", "Действия", the tab list (one stop: "Терминал", from #40 "Терминал"
  and "Редактор"), then the selected panel's content: the terminal, or from #40 what `ia.md` R3 lists for the
  Редактор panel). Course cannot be read:
  "К содержимому"; top bar; "Уведомления" when non-empty; "Повторить".
- **Course error "Повторить":** reloads the page (`ia.md` R2, page-level retry table): focus on the lesson
  h1 with `<title>` the lesson title on success; the error h1 with `<title>` "Не удалось загрузить курс" on
  a second failure; the not-found h1 with `<title>` "Страница не найдена" when the course loads but the URL
  is a way into the not-found page (`ia.md` page inventory, not-found Route). A pointer press on "Повторить"
  that did not focus it (Safari) puts focus on it before the retry ends, so a failure always moves focus from
  "Повторить" to the error heading (`ia.md` R2, "Focus when an activated control removes itself").
  The closing focus move happens only while focus is still on "Повторить", on `body` or inside `main`, and its
  target is shown; otherwise focus stays where the learner put it and nothing is announced, because the error
  is unchanged on screen and a load that succeeds is page content ([retry focus guard](../../flows/ia.md#retry-focus-guard), `ia.md` R2). The
  guard covers the lesson h1 and error h1 moves; the not-found move keeps its
  statement (#95). From #220 the guard is judged as [RG1](../../flows/ia.md#RG1) says ([ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9) render the error).
- **Tabs:** arrow keys, Home, End, automatic activation; the one-pane switch the same. The ring on the first
  mouse click on a tab is accepted (ia.md R4): Radix focuses the trigger on `mousedown`, so the global
  `:focus-visible` ring shows once; tab triggers get no special focus rule.
- **Only these choose the left-pane tab:** the learner selecting a tab, "Открыть результаты" (Проверки),
  and from #36 "Пройти квиз" and "Открыть квиз" (Квиз). Every other control keeps the selected tab and
  `?tab=`: "Проверить", status actions, "Продолжить работу", "Действия" and its items, the reset dialog,
  "Показать все", "Содержание", check rows, the one-pane switch, the split handle (A17), and from #36
  "Отправить ответы", the options, the summary links, the quiz "Повторить". The prototype marks the
  exceptions with `data-select-tab`.
- **Left-pane tab selection writes `?tab=`:** selecting Теория, Задание or Проверки (click, arrow key, Home,
  End, "Открыть результаты"), and from #36 Квиз (also "Пройти квиз", "Открыть квиз"), replaces `?tab=` with
  `theory`, `task`, `checks` or `quiz` through `history.replaceState`: no new history entry, Back leaves the
  lesson as before. A reload reopens that tab; "Войти снова" carries it in `next`. The one-pane switch "Урок /
  Окружение" does not touch the URL.
- **"Содержание":** Enter on a link moves focus to that h2 (`tabindex="-1"`) and scrolls it into view.
- **"Копировать":** copies the block's text; on denial the label changes (see Accessibility notes).
- **Code block:** a `pre` whose lines overflow is a Tab stop right after its "Копировать" (README "Scrollable
  code"); on it Left and Right scroll the code sideways, Tab and Shift+Tab leave it. A block that fits is no
  stop.
- **"Проверить":** starts a run over the checks of `checks.md` "Run composition" (S1, S2, S11); the rows of
  the run continue the rows it started from: the same checks, the same counter and limit form ("из M"),
  open rows stay open, "Осталась 1 попытка" stays under "Идёт" and "В очереди", a closed check keeps its
  word (`#state-limit-known-running`, `#state-limit-warning-running`, `#state-mixed-running`,
  `#state-budget-running`, `#state-budget-running-one`); focus stays
  on the same button, now `aria-disabled` (one element in the app; several in the prototype only because a
  static file swaps markup, each marked `data-check-run`). No tab switch (A17). When the run includes a
  check that spends tokens and is not passed (from #37 / #39), it opens the budget confirmation first, on
  every such run; otherwise it starts the run at once. With nothing to run (`#state-closed`,
  `#state-closed-limit-unknown`, `#state-passed-paid-only`) it is `aria-disabled` "Проверки завершены" on
  every visit and does nothing; "К окружению" is not offered with that reason, even with the environment
  stopped (R1 order). `#state-quiz-open-finished` is the same with "Все проверки, кроме квиза, завершены"
  (AC21).
- **Budget confirmation (F13.1, from #37 / #39):** focus starts on "Отмена"; Tab and Shift+Tab cycle inside
  the dialog; `F6` does nothing while it is open. Esc or "Отмена" close it, nothing runs, focus returns to
  "Проверить" (B24; the dialog's own `data-focus-fallback`, because a dialog opened by a state has no
  opener). "Запустить" closes it and starts the run, focus on the `aria-disabled` "Проверить" (B6). A change
  the learner did not make that alters its list, its sum or the state of "Проверить" closes it, nothing
  runs, focus on "Проверить" (B23). The title's sum equals the sum of the items; a passed token-spending
  check is never listed (S11); the description is "Эта проверка расходует токены:" with one item and "Эти
  проверки расходуют токены:" with two or more.
- **Check bar "Переподключиться" (F13 error states, B16, B17):** shown right after the `aria-disabled`
  "Проверить" ("Результат проверки ещё не получен") once reconnecting failed, after a 404 and after a failed read at the run's end (B15, B34); never after a 401 (B35). Pressing it starts a new
  reconnect cycle: the button goes, focus moves to "Проверить" (now "Дождитесь окончания проверки"), the
  status reads "Соединение с проверкой потеряно. Переподключаемся..." for the whole cycle, with the tab
  badge; its first try starts at once, the next ones 2 s apart, each holding or failing by `checks.md` "Result stream connections". The cycle ends with "Идёт проверка", the run's end text, or "Не удалось получить результат
  проверки" again with "Переподключиться" back after "Проверить"; focus stays on "Проверить". A dropped
  stream never turns a row into "Не пройдено".
- **"Подробности" in a check row:** inside the open panel of a runner-error row whose result carries a raw
  error (or a passed row whose latest result is such a runner error, sticky-pass note "...: сбой
  проверки"), a disclosure button, collapsed by default, controlling the raw error block; Enter or Space
  toggles it. A result of another attempt collapses it again. While the row shows "В очереди" or "Идёт"
  the button is gone (focus on it goes to the row's button) and the run's runner error with a raw error
  brings a new, collapsed one; a newer runner error with a raw error that a read shows with no "В очереди"
  or "Идёт" between keeps the button, collapsed, with focus on it; any other newer result, or the check
  closing, removes it (`checks.md` "Background changes and focus"). The runner error is retried with
  "Проверить" itself: no "Повторить" in the check bar or the rows (S7). The Проверки tab has two
  "Повторить", neither runs a check: from #34 the check-state error's (B28, #406), which re-reads the check
  state, and from #35 the history error state's, which re-reads the history only; they never show together,
  because no history section is rendered while the check state cannot be read.
- **"Открыть результаты":** one-pane: area to "Урок" first; selects Проверки; focus on its h2 "Проверки".
- **"К окружению":** one-pane: area to "Окружение" first; focus on the status action of the state
  ("Повторить" of Docker not running, image missing and start failed, "Запустить снова" or "Открыть курс").
- **Редактор (from #40; `lesson-environment.md` F12).** Selecting Терминал or Редактор: F12.1, the tab list
  as every tab list on the page (Tabs above). In, inside and out of the editor: F12 "Keyboard path"; the
  Редактор panel has no Tab stop of its own. "Перезагрузить редактор": F12 error states; focus moves to the
  Редактор tab (`ia.md` R2, "Focus when an activated control removes itself"). A change that removes the
  frame or "Перезагрузить редактор" while it holds focus: `ia.md` R2 "Focus after a background change", item 4.
- **Status actions (R2):** "Повторить", "Запустить снова", "Переподключиться", "Открыть здесь", "Открыть новый
  сеанс" remove themselves; focus moves to "Действия" (R3 for the new state). "Открыть здесь" takes the
  terminal session back into this tab with its output (`lesson-environment.md` F9 error states, taken over).
  "Открыть курс" navigates.
- **Check row:** a disclosure button; Enter / Space toggles the open panel (notes, message, "Подробности",
  cost, counter, in that order). A row whose latest result is not a pass is open by default and opens by
  itself when such a result reaches it, with no announcement and no focus move; a pass never closes it
  (`checks.md` "When a row is open"). A switch to the Задание tab and back closes no open panel and collapses
  no expanded "Подробности" (`checks.md` "Check row fields").
- **"Действия":** Enter opens, arrows, Home, End, Esc closes to the trigger; `aria-disabled` items stay
  focusable and do nothing. "Сбросить рабочую папку" opens the dialog; focus on "Отмена"; Tab stays in the
  dialog; Esc or "Отмена" closes with focus on "Действия"; "Сбросить" closes, recreates, focus on "Действия".
  A restart or a reset answered 401 restarts or resets nothing, leaves focus on "Действия" and makes both items
  `aria-disabled` "Сначала войдите снова" until the page is loaded again (`ia.md` R2 "A press answered 401", B37;
  `#state-actions-session-expired`; from #486, AC117).
  `F6` while the menu is open: `ia.md` R3 (Prototype limitations, item 10).
- **Split handle (F9.3), two panes only:** a press with less than 4 px of movement cycles 50 -> 35 -> 65 ->
  50 %; a longer press drags; Left / Right 5 %; Home / End and the drag as `lesson-environment.md` F9 "Split
  handle" says (Prototype limitations, item 9); Enter cycles like a click; no double-click reset. **After a free drag** the value matches no preset, so the next click or Enter goes to
  the first preset, 50 % (verified: drag to 47 %, click gives 50 %; Right to 55 %, Enter gives 50 %).
- **"Продолжить работу" (every release; `ia.md` R2, "Focus when a focused alert disappears"):** clears the
  warning; focus returns to the element that had it before focus entered "Уведомления". If there was none,
  focus goes to the R3 landing of the shown pane's region: the course crumb with two panes (from #220,
  `ia.md` "Rules (#218)" row "course crumb landing"; until #220 the breadcrumb "Курс"), the switch
  tab "Урок" in one-pane mode with "Урок" shown, the switch tab "Окружение" in one-pane mode with "Окружение"
  shown. The shown pane does not change. If the return target is gone or no longer focusable when the
  warning closes, focus goes where R2 "Focus after a background change" sends it for the place that element
  was in: in the Квиз panel the result block, or the send error after a failed send (from #36: an answer
  replaced the busy button or the options with the review); in an open check row panel that row's own
  button; in "Проверка" "Проверить" (P8 removed "К окружению" or "Переподключиться"); in "Окружение" its R3
  landing for the new state; anywhere else the R3 landing of the shown pane. Never `body`; an
  `aria-disabled` target keeps focus. The prototype always takes the "there was none" branch: the button
  carries `data-keep-pane` (the theory state it goes to keeps the pane the learner had) and focuses the
  switch tab of the shown pane, or the course crumb `#crumb-course` with two panes.
- **Text load "Повторить":** focus moves to the reloaded tab panel (R2); when the text fails again, focus
  moves to the h2 "Не удалось загрузить текст урока" (`#text-error-title`, `tabindex="-1"`, the Alert title),
  on every later failure too; `<title>` unchanged (`ia.md` R2, page-level retry table). A pointer press on
  "Повторить" that did not focus it (Safari) puts focus on it before the retry ends, so a failure always moves
  focus from "Повторить" to the error heading (`ia.md` R2, "Focus when an activated control removes itself").
  The closing focus move happens only while focus is still on "Повторить", on `body` or inside the tab panel,
  and its target is shown; otherwise focus stays where the learner put it and nothing is announced, because
  the error is unchanged on screen and a load that succeeds is page content ([retry focus guard](../../flows/ia.md#retry-focus-guard),
  `ia.md` R2). Two panes, a click into the terminal before the retry ends: focus stays there;
  a retry that ends with its tab panel hidden moves no focus. Prototype: `#state-text-error-fails-again`
  draws the second failure; proto.js draws neither the press focus nor the guard.
- **Status line text (R2, `checks.md` "Live regions").** The line changes, and so is announced, only when
  the page learns of a change in the lesson's run; everything else (rows, running times, reasons, the tab
  name, "К окружению" coming or going) is silent. Rules for the app, each shown in the prototype:
  - **Text gap.** Two consecutive texts, the empty one of an equal-string re-set included, are at least
    `CHECK_STATUS_TEXT_GAP_MS` apart (#34 sets it, 100-150 ms, at least one rendered frame; the prototype
    uses 150, `PROTO_STATUS_TEXT_GAP_MS`). A text due sooner waits for the gap; only the newest waiting text
    is set.
  - **Controls follow the state at once; only the status text waits for the gap** (usability n2): the
    check bar buttons, reasons, rows, spinner, timer and tab name of the new state are there immediately,
    the status text lands up to one gap later.
  - **A waiting text equal to the text already shown is dropped**, nothing is set (a11y n2, usability n1),
    with two exceptions: the B9 or B10 re-set, where a re-read finds a newer finished run whose end text equals the
    one shown, and a press of "Проверить" answered with the text shown (any text B31-B33 set: summary 4 or 8
    again, or summary 5 when B31's re-read finds S12 while the line holds the same form of "Урок пройден";
    #406); then the line is emptied and the same text set again one gap later, so it is announced.
  - **After a dialog closes** (B6 "Запустить", B23 a background change): the dialog closes and focus moves
    to "Проверить" first; the status text is set at least one gap after the close, never in the same task
    (a11y c3), because the page behind an open modal is inert.
  - **Baseline of a re-read (B9-B11):** the page keeps the id of the latest finished attempt record it has
    read (set on load, or after a load that could not read the check state by the first read that succeeds, B29, unless the page follows a run whose end it has not shown and that read does not find it going; replaced by every run whose end it shows); a re-read compares the server's
    `latestFinishedAttempt.attemptId` with it, never with the line. Every tab without a live result stream
    re-reads when it becomes visible (never attached, its run ended, or stuck in "Не удалось получить
    результат проверки"); a tab holding a stream does not, nor one whose bar got a 401 (B35).
  - **Rendered with the page:** only in the nothing-to-run states the line has text on load, as part of the
    page markup (not announced); everywhere else it is empty on load.
  - **A quiz send never sets a text in the line (from #36, `quiz.md` P6-P8, B26).** It empties the line
    silently when the send makes its text untrue (P7: a summary 7 whose count or note a pass or close
    changes; "Открыть результаты" stays) or leaves nothing to run (P8, S3: the line empty, "Проверить"
    `aria-disabled` "Проверки завершены", "Открыть результаты" shown, "К окружению" and "Переподключиться"
    removed); otherwise the line and the controls are unchanged. Nothing from the check bar is announced:
    the quiz result block or the quiz notice says the outcome. The re-read baseline is unchanged (no run
    ended). The notes "Осталась 1 попытка", "Проверок на последней попытке: N" and "Проверок со сбоем: N" of a
    later run never count the quiz; "Закрытых проверок: N" counts a closed quiz.
- **Background changes and focus (`checks.md` B1-B35, `ia.md` R2).** A change the learner did not activate
  on the focused control moves focus only when it removes that control or closes the dialog holding it:
  to "Проверить" in the check bar (never removed), to the row's own button inside an open row, to
  "Проверить" when the budget confirmation closes, to the Проверки heading `#checks-heading` when the check-state
  error Alert holding it goes (B29), and from #36 to the quiz result block or send error inside
  the Квиз panel and by the quiz notice's own rule in "Уведомления" (`ia.md` R2 "Focus after a background
  change", items 1-6; the quiz rows in "Квиз (from #36)" below). Focus never falls back to `body`. The prototype stands
  for a change with `window.proto.setState(<state>)`, which treats an equal text of another state as the B9
  re-set; a background change that keeps an equal text silent (B20, B22 after a run) is shown with a typed
  `#state-` hash instead, which repairs focus the same way and sets nothing. The check bar, every check row
  (`li`), and in the prototype also every `.check-row-panel`, carry `data-focus-fallback`; the app puts it on
  the `li` only, and a panel's focused element finds the same target through it, its nearest ancestor that
  carries one. The check-state error (B28) carries `data-focus-fallback="#checks-heading"`, so focus in a
  removed error goes to the Проверки heading (AC30). A row names its own check
  (`[data-check-row='<check id>']`), so a focused row button stays on that check's row button in the new
  state. "Подробности" in this table and in AC114 and AC115 goes by the row's data, as `checks.md`
  "Background changes and focus" says: when the row starts to show "В очереди" or "Идёт", when its latest
  result becomes another attempt's that is not a runner error with a raw error, or when the check closes; a
  newer runner error with a raw error shown with no "В очереди" or "Идёт" between keeps it, collapsed, with
  focus on it. B34 and B35 change no row. A row that opens by itself (`checks.md` "When a row is open")
  removes no control, so it changes no focus cell below. Each row, with the prototype pair that shows it:

  | # | Change | Status text | Focus when it removed the focused control | Prototype |
  |---|--------|-------------|-------------------------------------------|-----------|
  | B1 | load, no run | empty | page start | `#state-theory` |
  | B2 | load, nothing to run | summary 6 or 5 in the markup, not announced | page start | `#state-closed`, `#state-passed-paid-only`, `#state-quiz-open-finished` |
  | B3 | load, a run is going (attach) | "Идёт проверка" when the read returns | page start | `#state-check-running` |
  | B4 | "Проверить" starts the run | "Идёт проверка" | stays on "Проверить" | `#state-results-limit-known` -> "Проверить" |
  | B5 | "Проверить" refused (409), attach | "Идёт проверка" | stays on "Проверить" | as B4 (same UI, S8) |
  | B6 | "Запустить" (or its 409, attach) | "Идёт проверка", one gap after the dialog closed | "Проверить" (`aria-disabled`) | `#state-budget-dialog` -> "Запустить" |
  | B7 | a "Действия" item refused (409), attach | "Идёт проверка" | stays on "Действия" | `#state-actions-check-running` |
  | B8 | visible again, a run is going | "Идёт проверка" | "Проверить"; the row's button in an open row | `#state-results-limit-known`, `#state-stream-failed`, `#state-after-run-stopped`, `#state-runner-error` -> `setState("check-running")` |
  | B9 | visible again, a newer run ended | its end text (an equal one re-set after the gap) | "Проверить"; the row's button | `#state-stream-failed`, `#state-runner-error` -> `setState("results-limit-known")`; `#state-checks-before` -> `setState("results-limit-known")`; equal text `#state-results-limit-known` -> `setState("results")` |
  | B10 | as B9, nothing left to run | summary 6 or 5 (an equal 5 re-set after the gap, S12) | "Проверить" (`aria-disabled` "Проверки завершены"); the row's button | `#state-after-run-stopped`, `#state-runner-error` -> `setState("closed")` |
  | B11 | visible again, same attempt id | nothing set | - | `#state-checks-before` -> `setState("checks-before")` |
  | B12-B14 | stream drops (a connection ends without the run's end, or the first one fails other than by 401 or 404), a try holds, run ended meanwhile | summary 2, then 1 or the end text | the row's button in an open row (B14) | `#state-check-running` -> `setState("stream-lost")` -> `setState("check-running")` |
  | B15 | reconnecting failed, or a 404 (at once) | "Не удалось получить результат проверки" | - | `#state-stream-lost` -> `setState("stream-failed")` |
  | B16 | "Переподключиться" pressed | summary 2 for the cycle | "Проверить" | `#state-stream-failed` -> "Переподключиться" |
  | B17 | the manual cycle ends | summary 1, the end text or summary 3, at least one gap after summary 2 | stays on "Проверить"; the row's button in an open row whose result changed (a try delivered the end) | `#state-stream-lost` -> `setState("stream-failed")` |
  | B18 | a check's result arrives | unchanged | - | rows only |
  | B19 | the run ends | its end text | - ("Открыть результаты" added) | `#state-check-running` -> `setState("results")` |
  | B20 | the environment stops, no run | unchanged (the environment status announces it) | - ("К окружению" added) | `#state-results` -> typed `#state-after-run-stopped` |
  | B21 | the environment stops during a run | the end text with "Проверок со сбоем: N" or summary 4 | - | `#state-check-running` -> `setState("runner-error")` |
  | B22 | the environment starts | unchanged | "Проверить" (from "К окружению") | `#state-stopped` -> `setState("env-starting")`; `#state-after-run-stopped` -> typed `#state-after-run-starting` |
  | B23 | a change while the budget confirmation is open | as that change, one gap after the close | "Проверить" | `#state-budget-dialog`, `#state-budget-dialog-one` -> `setState("check-running")` |
  | B24 | "Отмена" or Esc in the budget confirmation | unchanged | "Проверить" | `#state-budget-dialog` -> "Отмена" |
  | B25 | "Открыть результаты" | unchanged | the Проверки heading | `#state-closed` -> "Открыть результаты" |
  | B26 | a quiz send is answered (from #36) | emptied silently by P7 or P8, otherwise unchanged; nothing set | "Проверить" (from "К окружению" or "Переподключиться", P8); the quiz row's own button (from "Пройти квиз" after a pass or close) | drawn as end states: `#state-quiz-passed-after-run` (P7), `#state-quiz-closed-finished`, `#state-quiz-notice-env` (P8); the transition is tested in the app (AC40) |
  | B28 | load, the check state cannot be read | empty | page start; the deep link: the error h3 | not drawn (AC113) |
  | B29 | after B28 a check-state read succeeds | as B8 (summary 1, nothing set when the line holds it), B10 (summary 6 or 5), or, in summary 3 for a followed run, B9 (that run's end text); else nothing set; a "Повторить" read while a start is pending or a run is followed with its stream, reconnect cycle or end read going: no status text set, nothing attached, the rows filled | the Проверки heading, from "Повторить" or the error h3; "Проверить" from a removed "Переподключиться" (as B8, B9, B10), "Открыть результаты" (as B8) or "К окружению" (as B8, B9, B10) | not drawn (AC113) |
  | B30 | a re-read fails (visibility, after a 409 or a held reconnect); a 401 is B35 | nothing set | - | not drawn (AC113) |
  | B31 | "Проверить" refused, nothing left to run; re-read | summary 6 or 5, or 1; else summary 4 (a 401: B35); announced also when equal to the line | stays on "Проверить"; the row's button in an open row whose result changed (nothing to run) or whose check the run includes (a run going, as B8); "Проверить" from a removed "Открыть результаты", "К окружению" or "Переподключиться" (a run going, as B8) | not drawn (AC114) |
  | B32 | "Проверить" answered: a restart or reset under way | "Проверка не началась: окружение перезапускается" | stays on "Проверить" | not drawn (AC114) |
  | B33 | "Проверить" cannot start otherwise (a 401: B35) | "Сбой проверки, попытка не засчитана" | stays on "Проверить" | not drawn (AC114) |
  | B34 | the run's end arrives, its read fails (a 401: B35) | "Не удалось получить результат проверки" | the row's button in an open row whose result changed | not drawn (AC115) |
  | B35 | any request of the bar is answered 401: a connection, a check-state read ("Повторить" included, and one overtaken by a press or a newer read), or the start answer | F2 alert in both, set again for a press as `ia.md` R2 ["A press answered 401"](../../flows/ia.md#press-401) says (row B35, with `checks.md` "The 401 rule" for the bar's data); a run followed (summary 1, 2 or 3): "Не удалось получить результат проверки" (already there: nothing set), no "Переподключиться"; no run followed: unchanged, "Проверить" `aria-disabled` "Сначала войдите снова" unless "Проверки завершены" or "Все проверки, кроме квиза, завершены" holds, no "К окружению" | "Проверить" (from a removed "Переподключиться" or "К окружению"); the row's button (from "Подробности" in an open row, as B34); otherwise not moved, also from a pressed "Проверить" or "Повторить" | no run followed: `#state-session-expired` (end state); else not drawn (AC115) |
  | B38 | a status bar action "Повторить" or "Запустить снова" is answered 401 at its start (`ia.md` R2 B38; from #486) | unchanged, nothing set (F2's alert answers the press) | - (nothing with focus is removed); "К окружению" comes back after "Проверить" when the environment does not run at the answer, not after a start that succeeded | not drawn (AC123) |

  B36-B38 are rows of `ia.md` R2 "A press answered 401"; B38 is in this table because it brings back a check-bar
  control.

- **Квиз (from #36; `quiz.md` F15).** Before #36 none of this exists (R6).
  - **Keyboard path in the panel:** the result block, the error summary and the send error are not Tab
    stops (they take focus only by script, `tabindex="-1"`, ring drawn inset); the summary's links; then per
    question the prompt's code block when it overflows, then the group: a radio group is one stop (focus on
    the checked radio, or the first; Space checks; arrow keys move focus and check, WAI-ARIA APG Radio Group,
    Radix RadioGroup), each checkbox is its own stop (Space toggles); "Отправить ответы" last. Enter on an
    option sends nothing (no implicit submission): only the button sends. In the review the questions hold
    no Tab stop except overflowing code blocks. `F6` and the region order are R3's: the quiz is inside
    "Урок".
  - **"Отправить ответы" with an unanswered question:** nothing is sent; the error summary "Ответьте на все
    вопросы: осталось U" appears in the pre-send summary in place of "Без ответа" and takes focus; each unanswered question shows "Выберите
    ответ" (`single`) or "Выберите хотя бы один вариант" (`multiple`) and its group's `aria-describedby` gains
    the message. Then, silently (the summary is no live container): answering removes the message and the
    link and lowers U; unchecking the last box of a `multiple` question adds them back in question order and
    raises U; with none left the summary goes and stays gone until the next blocked send; a new blocked send
    renders it afresh and focuses it. Every focus move in the Квиз panel (this summary, the send error, a
    result block, a view change, a restored or notice-returned focus) puts the target's top below the strip: a
    target not shown whole scrolls its top to just under the stuck strip, even when it is taller than the pane.
    A summary entry opens its question's view and focuses the first option,
    scrolled into view with the question heading, and selects nothing.
  - **"Отправить ответы" with every question answered: the send lock.** The summary and every message go;
    the button becomes busy: `aria-busy="true"`, `aria-disabled="true"`, Spinner, "Отправляем...", and holds
    focus (a key press leaves it there; a pointer press focuses it by script where the browser does not,
    Safari). Every option control and every group gets `aria-disabled="true"`, never
    `disabled`, so the options stay in the Tab order and keep their contrast; the change is cancelled: a
    click, Space and the arrow keys check or toggle nothing (the app's controlled groups ignore value changes
    while sending and cancel the arrow keys before Radix handles them; the prototype cancels the click in
    proto.js's R1 capture and Space and the arrow keys in its keydown capture). No reason is tied to the
    groups: the busy label on the focused button is the reason. Nothing else changes while sending: the
    header (attempt line, warning), the result block of the previous answer, the quiz check row and the
    check bar stay as the state the press was made in showed them (`quiz.md` "Sending" changes only the
    button and the options). When the server answers, the lock and the
    busy state end together, before focus moves. Leaving the panel is not locked (the tab list, the one-pane
    switch, `F6`, "К окружению" stay live).
  - **Views and navigation (#517; `quiz.md` "Views and navigation (#517)", "Review list (#517)").** Only what
    the prototype cannot show:
    - Focus after a view change: "Назад", "Далее", "К вопросу 1" and a navigator question button focus the
      shown question's h3 (`tabindex="-1"`, ring inset), scrolled into view; "К отправке" (footer or
      navigator) focuses "Перед отправкой"; an entry of "Без ответа", "Отмечены" or the error summary focuses
      the first option of its question. The review switch and "Ответ и пояснение" keep focus on the control.
      Before focusing, the pane scrolls the sticky strip into view (a no-op while it is stuck), so the strip
      and the clock stay on screen at 375 px (AC126).
    - Roving keys: the navigator group "Вопросы" is one Tab stop, entered on the shown question's button
      ("К отправке" in the summary); Left and Right move by one, Home goes to button 1, End to "К отправке",
      Enter or Space activates. The review switch "Показать" (ToggleGroup, single, `role="radio"` items) is one
      stop; the arrow keys move and select, Enter or Space selects. No other key moves between questions.
    - Lock while sending: "Назад" and "К вопросу 1" of the summary, every navigator button and every entry
      of the summary lists are `aria-disabled="true"`, do nothing, stay in the Tab order; leaving the panel
      stays unlocked.
    - View and flags in `sessionStorage`: the shown view (question I or the summary) and the flagged question
      numbers live in the entry that holds the unsent answers, with its drop and clear rules. A tab return,
      a restore after sign-in or a reload shows the stored view; an answered send clears view and flags.
      Flags are never sent.
    - Summary entries, error summary included, are `button`s in the link look (`data-variant="link"`), not
      fragment links, because the question they open is rendered only after the switch.
    - Pick line (`multiple` only): "Выбрано P из S" with `selectCount`, else "Выберите все верные. Выбрано
      P", in the group's `aria-describedby` after the exact-set note (prompt, note, pick line, message); it
      changes silently. More than S checked is allowed ("Выбрано 3 из 2").
    - Timer (only with a declared limit): plain text, not live. At 5 minutes left (limits above 5 minutes)
      the quiz load status container says "Осталось 5 минут" once per attempt, under its write rules (one
      frame after `aria-busy`, the text gap, the minimum age), only if the Квиз panel is shown then. At zero
      nothing is sent, locked or announced; the clock counts the overtime, which is not recorded or sent.
    - Review switch default: "Неверные: W" selected on arrival; not stored; not rendered when W is 0.
    - Bars: the progress bar, the score bar and the domain bars are `aria-hidden="true"`; their lines say
      every number.
  - **Focus targets (`quiz.md` "Focus targets"):**

    | Event | Focus moves to |
    |-------|----------------|
    | send blocked | the error summary |
    | a summary link | the first option of that question, not selected, scrolled into view with its heading |
    | answering removes the summary or the link that holds focus | the option just changed |
    | send with every question answered | the busy button (by script after a pointer press the browser did not focus) |
    | result (failed, passed, closed, refused), learner not away | the result block, scrolled into view (nearest edge, no `preventScroll`, WCAG 2.4.7) |
    | send failed, learner not away | the send error, scrolled into view; the next Tab reaches "Отправить ответы" |
    | the send is answered 401 (`ia.md` R2 B36) | none: focus stays on "Отправить ответы", now `aria-disabled` "Сначала войдите снова"; a learner away keeps focus where it is; F2's alert answers the press |
    | any answer to a send while the learner is away | none; the notice announces it, unless the answer removes the focused element (next row); a quiz load follows the load rows |
    | a background change removes the focused element or the "Продолжить работу" return target | `ia.md` R2 "Focus after a background change": in the Квиз panel the result block or send error; in an open check row panel that row's button; in "Проверка" "Проверить"; in "Окружение" its R3 landing; in "Уведомления" the idle stop's "Запустить снова" (or the switch tab "Окружение" in one-pane mode with "Урок" shown), the quiz notice by its own rule; else the R3 landing of the shown pane |
    | "Открыть квиз" | the result block, or the send error after a failed send |
    | the notice removed while focus is in it (read at `pointerdown`), by a press on a focusable element of the panel (an option, a summary link, "Отправить ответы", an overflowing code block, or a `tabindex="-1"` heading, result block, send error, summary) | that element, by script ("Отправить ответы": the busy button) |
    | the notice removed while focus is in it, any other trigger (the panel shown without a focus move, a press on text) | the result block or the send error ("Открыть квиз"'s target) |
    | focus enters the shown panel while the notice is shown | where the learner moved it; the notice goes |
    | "Пройти квиз" | the panel heading `h2` |
    | load error "Повторить" pressed | the panel heading `h2`, at once (the loading state replaced the error); the quiz load status container is emptied |
    | load error "Повторить" loads | stays on the panel heading `h2`, or where the learner moved it during the load (retry focus guard); nothing said |
    | load error "Повторить" fails again, the Квиз panel shown and focus still on the panel heading, elsewhere in the panel or on `body` | the h3 "Не удалось загрузить квиз" (`tabindex="-1"`, the Alert title); the quiz load status container stays empty |
    | load error "Повторить" fails again, the Квиз panel shown and focus elsewhere (the Квиз tab, the check bar, the top bar, "Уведомления", "Окружение", the split handle, an open menu or modal dialog) | none: focus stays; the quiz load status container says "Не удалось загрузить квиз" once |
    | the first quiz load fails, the Квиз panel shown (focus on the Квиз tab, on `body`, or on the panel heading after "Пройти квиз") | none: focus stays; the quiz load status container says "Не удалось загрузить квиз" once |
    | a quiz load or its "Повторить" fails, the Квиз panel not shown | none; nothing said |
    | page load, any state | none: the page start |

  - **Away (`quiz.md` "Away", Stepan's P10, P11; the one definition, word for word).** At the moment the
    server answers, the learner is away when: the Квиз panel is not shown, or focus is in the region
    "Окружение" (R3), in a menu or dialog opened from it, on the split handle, in the region "Уведомления", or
    in an open menu or modal dialog anywhere on the page. Everything else is "not away". Per place:

    | Place of focus | Квиз panel shown | Квиз panel not shown |
    |----------------|------------------|----------------------|
    | skip link, "Верхняя панель" with no menu open | not away | away |
    | the open user menu and "Выйти" | away (modal menu) | away |
    | "Уведомления" ("Войти снова", "Продолжить работу") | away | away |
    | "Урок" with Квиз selected (switch tab "Урок", breadcrumbs, lesson header, prerequisite links, the tab list, the panel) | not away | cannot occur |
    | "Урок" with Теория, Задание or Проверки selected | cannot occur | away |
    | "Проверка" ("Проверить", "К окружению", "Открыть результаты", "Переподключиться") | not away | away |
    | the budget confirmation (from #37 / #39) | away (modal dialog) | away |
    | the split handle | away | away |
    | "Окружение", two panes: status action, "Подробности", "Действия", the Терминал / Редактор tab list, terminal, the Редактор tab panel (from #40: the editor frame, focus inside it included, and "Перезагрузить редактор", `lesson-environment.md` F12) | away | away |
    | the "Действия" menu and its items, the reset dialog "Сбросить рабочую папку?" | away | away |
    | "Окружение" shown in one-pane mode | cannot occur | away |
    | `body` (a Safari mouse learner, a click on page background) | not away | away |

    An answer while away is applied in full (the quiz state takes the outcome, the quiz check row is
    re-read silently, the check bar follows P6-P8, the lock and busy state end); focus does not move, except
    when the answer removes the focused element ("К окружению" or "Переподключиться" in S3 to "Проверить";
    "Пройти квиз" after a pass or close to the quiz row's own button). The next showing of the panel (the Квиз
    tab, the switch back to "Урок", `?tab=quiz`, "Пройти квиз") shows the outcome as a return visit does and
    moves no focus beyond what that control does. A quiz load or its "Повторить" is not decided by away: it
    moves no focus while the learner is away; a failure with the Квиз panel shown is announced by the quiz
    load status container, one with the panel not shown by nothing. An outcome found on a later page load
    gets no notice.
  - **Quiz notice (P9).** Set once when the server answers a send (result, send error, or refusal) while the
    learner is away; never when not away, for a 401 (the F2.1 alert instead) or for a load. It is inserted
    into the third container of "Уведомления" (`role="status" aria-live="polite"`, after the F2.1 and F10.1
    containers, present and empty from load on a lesson with a quiz check): an Alert, default variant,
    leading info icon, the title is the notice text, "Открыть квиз" in its actions, **no role of its own**
    (the app passes `role={undefined}` to `Alert`). While it is shown the wrapper is a `region` landmark. Its
    text, by outcome (exact; no other text exists):

    | # | Outcome while away | Notice text |
    |---|--------------------|-------------|
    | 1 | failed, quiz open, more than one attempt left or limit unknown | Ответы квиза проверены. Верно C из Q. Нужно K. |
    | 2 | failed, quiz open, exactly one attempt left (limit known) | Ответы квиза проверены. Верно C из Q. Нужно K. Осталась 1 попытка. |
    | 3 | passed, lesson status unchanged | Квиз пройден. |
    | 4 | passed, the lesson becomes passed | Квиз пройден. Урок пройден. |
    | 5 | passed, the lesson becomes finished and not passed (S3) | Квиз пройден. Урок завершён: не пройден. Пройдено: N из M. |
    | 6 | failed, closing the quiz, lesson status unchanged | Квиз не пройден: попытки исчерпаны. |
    | 7 | failed, closing the quiz, the lesson becomes finished and not passed (S3) | Квиз не пройден: попытки исчерпаны. Урок завершён: не пройден. Пройдено: N из M. |
    | 8 | send failed (network, server, timeout) | Ответы квиза не отправлены. Попробуйте снова. |
    | 9 | refused, the quiz changed elsewhere and is still open | Ответы квиза не приняты: квиз изменился в другой вкладке. |
    | 10 | refused, the quiz is now passed | the text of row 3, 4 or 5, by the lesson status the page now reads (row 3 when unchanged since the page last read it) |
    | 11 | refused, the quiz is now closed | the text of row 6 or 7, by the same rule (row 6 when unchanged) |

    Drawn: row 1 (`#state-quiz-answered-away`), row 2 (`-notice-two-pane`), row 7 (`-notice-env`), row 8
    (`-notice-send-error`); the others differ only in the title text. **Removal**, silent (the container is
    emptied), by the first of: the Квиз panel becomes shown (the Квиз tab, the switch back to "Урок" with Квиз
    selected, `?tab=quiz`, "Пройти квиз", "Открыть квиз", a widening to two panes); focus or a pointer press
    moves into the shown panel (Tab, Shift+Tab, `F6`, a press on a control, a `tabindex="-1"` target or
    text); "Отправить ответы" starts a send; the learner leaves the page. Focus moving from "Окружение" to the
    check bar or the top bar keeps it. No close button. A second away answer while a notice is shown replaces
    only the title text in the same container, never a second notice; an equal text is emptied and set again
    at least one rendered frame later; focus on "Открыть квиз" stays. **"Открыть квиз"** shows "Урок" in
    one-pane mode, selects Квиз, sets `?tab=quiz`, removes the notice and focuses the result block or the
    send error. `F6` to "Уведомления" lands on "Войти снова", else "Продолжить работу", else "Открыть квиз".
  - **Quiz check row in Проверки:** status words "Ответы не отправлялись" (muted, dotted ring), "Не
    пройдено" (cross), "Пройдено" (check mark), "Закрыта: не пройдено" (lock); never "Не запускалась", "В
    очереди", "Идёт" or the timeout and error words (a quiz is never in a run). Meta: only "Осталась 1
    попытка" with the warning icon, with a known limit and exactly one attempt left. Open panel: the counter
    ("Неудачных попыток: N" or "Неудачных попыток: N из M"), then "Пройти квиз" while an attempt can be made;
    no closed note; no action after a pass or close; no kind word. "Пройти квиз" selects Квиз, sets
    `?tab=quiz` and focuses the panel heading; if a pass or close removes it while focused, focus moves to the
    quiz row's own button.
  - **Load error "Повторить":** removes itself; the loading state replaces the error and focus moves to the
    panel heading at once and stays there when the quiz loads; a second failure moves focus to the h3 "Не
    удалось загрузить квиз" while focus is still on the panel heading, in the panel or on `body`.
    The closing focus move happens only while focus is still on "Повторить", on `body` or inside the Квиз tab
    panel, and its target is shown; otherwise focus stays, and a failure with the Квиз panel shown is
    announced by the quiz load status container. A first load that fails with the panel shown moves no focus
    and the container says it, no
    sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` after the panel was shown; with the panel not shown nothing is
    said. "Повторить" keeps its description: it reads "Повторить, Не удалось загрузить квиз"
    (`aria-describedby` the Alert title). "Inside the block" for the quiz includes the Квиз tab panel element
    `#panel-quiz` itself, not only its descendants: it has `tabindex="0"` (Radix `TabsContent` likewise), so
    a Chrome click on the panel background focuses it; the guard and its tests use an inclusive
    `panel.contains(document.activeElement)`.
  - **Session expired while answering (F2):** a 401 on send or load shows the F2.1 alert, never the send
    error. A send answered 401 leaves "Отправить ответы" `aria-disabled` "Сначала войдите снова" until the page is
    loaded again, with focus on it, and sets the alert again when it already showed at the press (`ia.md` R2
    "A press answered 401", B36; `#state-quiz-session-expired-send`, AC116). Selected answers are kept in `sessionStorage` under the lesson id, the check id and the attempt
    number on every change, so the return through sign-in to `?tab=quiz` restores them with no message; they
    are dropped when the server's attempt number differs or the quiz is passed or closed, and cleared after
    a successful send. Leaving the Квиз tab and coming back keeps unsent answers.
  - **Refused send (the quiz changed in another browser tab):** counts nothing; the page shows the quiz as
    the server has it, focus on the result block (unless away: notice rows 9-11), titled "Ответы не приняты:
    квиз изменился в другой вкладке."; quiz open: "Последний результат: Верно C из Q. Нужно K.", the new
    attempt line, the unsent selection kept, no "Ответы остались выбранными" line; quiz now passed or closed:
    the review with "Квиз пройден" or "Квиз не пройден: попытки исчерпаны", the lesson line by the rule of
    AC39, and "Ниже верные ответы и пояснения.". The check bar follows P7 or P8 by that current state; with
    the line already at summary 5 or 6 it is unchanged and no lesson line is said anywhere.
- **Mentor review and hints (F16, F17, from #37; `ia.md` A71-1 to A71-9).** Before #37 none of this exists
  (A71-12).
  - **Tab order in an open row panel:** the panel's items as before (notes, message, "Подробности", cost,
    counter), then "Разобрать с ментором" (or, in its place, the review block, whose only Tab stop is
    "Повторить" in the failed and budget forms, inside the Alert), then the ladder's controls in DOM order, `aria-disabled`
    ones included (R1). The h4 "Разбор ментора" of a row panel or the closed quiz block, the review text, the received levels, the busy display and the
    Alert titles are `tabindex="-1"` targets, never Tab stops, and the `F6` landing is unchanged (R3). In
    the closed quiz block "Разобрать с ментором" (or the review block) comes after the result block and
    before the first question.
  - **Keys:** Enter or Space on an enabled mentor control asks (no dialog, A71-2); on an `aria-disabled` one
    nothing happens and focus stays (R1). No text field, no key of its own.
  - **Focus targets (A71-5, A71-6, A71-8):**

    | When | Focus moves to | Drawn in |
    |------|----------------|----------|
    | "Разобрать с ментором" or the review's "Повторить" pressed | the h4 "Разбор ментора" of the pending block (`tabindex="-1"`) | `#state-mentor-review-pending` |
    | a ladder control pressed | the busy display "Ментор готовит подсказку" (`role="group"`, `tabindex="-1"`) | `#state-mentor-hint-pending` |
    | a call ends, focus on `body` or inside that row panel or closed quiz block, and the outcome shown | a done review: its text; a failed or spent review: its Alert title; a done hint: its level item; a failed or spent hint: its Alert title (each `tabindex="-1"`); nothing is written | `#state-mentor-review-done`, `-review-no-transcript`, `-review-failed`, `-review-budget`, `-hint-one`, `-closed-direct`, `-hint-failed`, `-hint-budget`, `-quiz-review` |
    | a call ends otherwise (focus elsewhere, the row collapsed, its tab or pane not shown) | focus stays; the mentor status container says the outcome once | not drawn (AC85) |
    | a background change removes a focused mentor element (a run that includes the check found by a re-read, a refused press's re-read) | R2 "Focus after a background change": in a row panel (place 2) that row's disclosure button; in the closed quiz block (place 1) the quiz result block | `window.proto.setState("limit-known-running")` from a mentor state |

  - **"Проверить" during a call** on a check that is not closed: `aria-disabled` with "Дождитесь ответа
    ментора" (after "Результат проверки ещё не получен" and "Сначала войдите снова" in R1's order, winning over the environment
    reasons); the call's end drops it silently (R1). A call on a closed check or in the closed quiz block
    leaves "Проверить" as it is.
  - **During a run that includes the check** no mentor control, review block or ladder is rendered in its
    row, as its grader message is not (A71-7); they return with the run's result, the ladder empty for the
    new result (A71-6), and the button offered again for it (A71-1).
  - **Leaving the page:** the call goes on on the server, and on return (or after F2's sign-in) the row shows
    it pending with the time counted from the server's request time, in every browser tab; it needs no
    running environment and is not activity for the idle stop (F10).
- **Back in the prototype (prototype only, the app pushes no history entry per action):** Back after a
  simulated action returns to the previous state with the same tab and `?tab=`, and focuses the control
  that was activated while it is rendered, else the background fallback above. Into a state whose dialog
  opens with the state (`#state-reset-dialog`, `#state-budget-dialog`, `#state-budget-dialog-one`) focus
  starts on "Отмена" as on every opening (F11.3, F13.1), never on the button activated from that entry.
  From #36: Back after "Пройти квиз" and after "Открыть квиз" returns to the previous state as it was: the
  same tab and shown pane, the same panel content, the quiz notice shown again where that state showed it,
  focus on the activated control (a re-rendered "Открыть квиз" is found again by its `id`). A reload of any
  quiz state shows that state with its tab. Limits of this simulation: Prototype, "Prototype limitations".
  In the app Back after either control leaves the lesson page, as from any tab, and a notice removed by
  "Открыть квиз" is not restored (`quiz.md`, "Prototype and history requirements").
- **Key block (F39, from #613; `checks.md` F39).** It holds no control: Tab passes over it, heading navigation
  reaches its h3 and each h4, and with focus on the Проверки tab panel the arrow keys and Page Down scroll the
  lesson pane over it. It is drawn, replaced and kept by F39 "When it changes" (AC136-AC138), never removed by a
  read, and it never moves focus (AC139).
- **Attempt history (F19, from #35; `progress.md` F19, A72-5 to A72-19).**
  - **List (F19.1):** every finished attempt record of this lesson and user (runs and, from #723, quiz
    attempt records, `progress.md` A72-17), newest first by `started_at`, no paging; a running attempt is not
    listed (it is in the check rows). Each row is a disclosure button
    whose accessible name is its visible text in DOM order with the fields joined by ". " (A72-19): "№ N"
    (oldest = 1, every attempt numbered, runner errors and quiz attempt records included; until #723 a quiz attempt
    record is numbered but not listed, so the list may start above "№ 1" and skip numbers, `progress.md` F19 "As #713
    builds F19"), the date and time (`<time datetime>`
    with the ISO value, the learner's local time, "4 ноября, 14:05", the year only when it is not the
    current one: "28 октября 2025, 13:30"), the summary (set "attempt summary", first match: "Сбой
    проверки, попытка не засчитана" for no result or only runner errors, else "Пройдено проверок: N из M"
    with the note "Проверок с незасчитанной попыткой: N" when at least one result's word contains
    "попытка не засчитана"), and from #37 the cost ("Потрачено: $N", "Потрачено: не меньше $N",
    "Потрачено: нет данных") only on an attempt that holds anything that spends. The ". " is a visually
    hidden `.sr-only-inline` span where the layout shows no punctuation; after a field ending in ".", "!", "?",
    "…" or ":" only " ". The icon (`aria-hidden`) repeats the words (A72-8): "Сбой проверки, ..." `warning`;
    every result passed `success`; some result neither passed nor "... попытка не засчитана" `destructive`;
    every result that did not pass says "попытка не засчитана" `warning`.
  - **Plain item (A72-14):** an attempt with no check result is an `li` with `tabindex="-1"`, not a button
    and not in the Tab order, with the same fields, joins and order and the summary "Сбой проверки, попытка
    не засчитана" (`warning`); a screen reader reads its text when a deep link focuses it.
  - **Attempt panels (F19.2):** Enter or Space on the button expands and collapses it; focus stays on the
    button (F19.3). The panel lists that attempt's results, one per result, in `lesson.yaml` order, then
    the results of checks no longer in the lesson (A72-15); each: the check title, or the check id in
    `code` with "Этой проверки больше нет в уроке"; the status icon and the result's own word (set "check
    status", result words only: never the check row's sticky "Пройдено", so a failure after the check's
    first pass reads "Не пройдено", as A in "№ 6"); the grader message verbatim, when the result has one;
    "Подробности" with the raw error, for a runner error, collapsed whenever the panel is drawn (a switch to
    another tab and back included, unlike a check row's); from #37 / #39 "Стоимость попытки: $N" when the result
    spends. A quiz result (from #723, A72-17): the quiz check's title, "Пройдено" or "Не
    пройдено" (never "Закрыта: не пройдено"), and in place of the grader message "Верно C из Q." with C and Q
    of that send as #36 stored them; never `details` (the sent answers), verdicts or "Нужно K."; no cost
    line and no "Подробности"; the row has no quiz line ("Попытка A" stays in the Квиз header). Samples: "№ 7" A "Пройдено", B "Время вышло, попытка не засчитана", C "Сбой
    проверки, попытка не засчитана"; "№ 6" A "Не пройдено", B "Ошибка формата, попытка не засчитана", C
    "Время вышло, попытка не засчитана"; "№ 5" A and B "Ошибка формата, попытка не засчитана", C "Сбой
    проверки, попытка не засчитана"; "№ 4" A, B, C "Не пройдено" (from #37 also R1, R2 "Пройдено" with
    their cost); "№ 9" (from #723) the quiz "Не пройдено", "Верно 4 из 6.". The panel's list has no name of
    its own; before #37 no mentor review is drawn; from #37 a done review of a result follows that result's
    items, with no control (`#state-mentor-history`, A71-10); no hint in any release designed so far (A71-11).
  - **Empty forms:** "Попыток пока нет. Нажмите "Проверить", когда будете готовы." in place of the list
    while no finished attempt and no run is known; "Попыток пока нет" alone from the first run's first row
    in the check list (the result stream's first event after the start, `checks.md` B4-B7, or a read that
    finds the run going and gives its rows, B8, B13, B31, deep link row 3) until the history re-read after
    that run returns. From the press of "Проверить" until that row (the button `aria-disabled`; the start
    answer and a 409 attach clear the rows and fill none, `progress.md` F19 empty states), while "Проверить" is
    `aria-disabled` for an environment reason, and after a start the service refuses, the first form stays.
    Until #723, on a lesson whose quiz has a result, the empty history reads "Попыток пока нет" alone
    before the first run too (`progress.md` F19, "As #713 builds F19"). Neither change is
    announced and neither moves focus. On a lesson whose check bar shows "Пройти квиз" in place of
    "Проверить" (quiz only, from #36; drawn with mock exam A sample data in `#state-quiz-exam`) the first form is "Попыток пока нет" alone,
    because the long text names a button that is not there (A72-17).
  - **Error state and "Повторить" (R2, row "lesson attempt history"):** the history cannot be read while
    the check state was: the h3 reads "История попыток недоступна" (the same element, `tabindex="-1"`) and
    "Повторить" follows it; the check rows, the check bar and runs are unaffected. "Повторить" re-reads the
    history only: loads, focus on the h3 "История попыток"; fails again, focus on the h3 "История попыток
    недоступна". It never applies `attempt` again. In the error state a run's end does not re-read the
    history. A pointer press on "Повторить" that did not focus it (Safari) puts focus on it before the retry
    ends, so a failure always moves focus from "Повторить" to the error heading (`ia.md` R2, "Focus when an activated control removes itself"). The closing
    focus move happens only while focus is still on "Повторить", on `body` or inside the history section, and
    its target is shown; otherwise focus stays where the learner put it and nothing is announced, because the
    error is unchanged on screen and a load that succeeds is page content ([retry focus guard](../../flows/ia.md#retry-focus-guard),
    `ia.md` R2).
  - **Run end and the history (F19 loading, A72-9):** when the page learns that a run ended (#69 replaces
    its baseline: B19, B14, B17, B9, B10; not B11) the history is re-read in the background, outside the
    error state: a loaded re-read inserts the new attempt at the top silently, every shown row keeps its
    expanded state and focus stays; a failed re-read keeps the list as it was, unannounced; when the
    history was empty (the first run) a failed re-read shows the error state in the same h3 element (focus
    on it stays) and, from #723, writes the history status container once (Accessibility notes). From #723 a
    run that ends while a "Повторить" request is pending: that request, when it loads, is followed by one more
    background re-read; when it fails, the error state stays; until then that run's attempt shows at the next
    run's end or page load. From #723 the check-state re-read after an answered or
    refused quiz send, and every visibility re-read, carry the history in the same server read (`quiz.md`
    "Requirements for #36" item 11): a quiz attempt record appears at the top silently, in the same render
    as the changed quiz check row, by the same rules as a run's row; a quiz send never ends a run and never
    makes a re-read B8, B9 or B10. The check state cannot be read: no history section at
    all; the Проверки tab shows the check-state error and `attempt` only moves focus to its heading (`checks.md` B28, `ia.md` row 6; #406).
  - Prototype pairs (`window.proto.setState`, a change the learner did not make): `#state-history-empty-running`
    -> `setState("history-first")` (re-read loads, nothing announced by the history);
    `#state-history-empty-running` or `#state-history-deep-link-running-empty` (focus on the h3) ->
    `setState("history-error-after-run")` (re-read fails: the h3 text changes, focus stays, the container
    gets its text one gap after "Урок пройден"; once per page view).
- **Attempt deep link (`ia.md` Navigation model, rows 1-10; the order 10, 9, 8, 7, 6, 4 wins, then the
  disjoint 1, 2, 3, 5).** In one-pane mode the area shows "Урок" on load in rows 1-6.

  | # | `attempt` names, and the page's state | Shown | Focus on load | Prototype |
  |---|----------------------------------------|-------|---------------|-----------|
  | 1 | a finished attempt with a check result; history read | its disclosure expanded, scrolled into view | its button | `#state-history-deep-link`, `-1`, `-4` .. `-7`; from #37 `#state-history-cost-deep-link-4` .. `-7`, `-at-least-deep-link-4`, `-no-data-deep-link-4` |
  | 2 | a finished attempt with no check result | its plain item scrolled into view | the plain item (`tabindex="-1"`) | `#state-history-deep-link-plain` |
  | 3 | an attempt still running; history with earlier attempts or empty | nothing expanded; the run in the check rows and bar; an empty history reads "Попыток пока нет" alone | the h3 "История попыток" | `#state-history-deep-link-running`, `-running-empty`; from #37 `#state-history-cost-deep-link-running` |
  | 4 | any value; the history cannot be read | h3 "История попыток недоступна", "Повторить" | the error h3 | `#state-history-deep-link-error` |
  | 5 | an id the dashboard does not emit for this lesson (malformed, unknown, another user's, another lesson's), and until #723 a quiz attempt record's id; history read | nothing expanded | not moved | `#state-history` loaded with any `attempt` |
  | 6 | any value; the check state cannot be read | the check-state error: h3 "Не удалось загрузить результаты проверок", "Повторить", no check rows, no history section | the error h3 | not drawn (AC113) |
  | 7 | any value; the Проверки tab is not shown (before #35, or no check the platform runs) | the `tab` fallback: Теория, or Задание | not moved | `#state-no-checks`, `#state-m0` |
  | 8 | any value; the URL is not-found way (4), from #220 way (3) or (4) (`ia.md` page inventory) | the not-found page | not moved | `../not-found/prototype.html` |
  | 9 | any value; the course cannot be read (from #220 [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)) | the lesson course error (F7) | its rules | `../catalog/prototype.html#state-error` |
  | 10 | any value; the session expired | F2; `next` keeps `tab` and `attempt` | after sign-in, rows 1-9 | `#state-session-expired` |

  The focus move happens once, on load; a background re-read never moves focus. Arriving from a "Где
  трудно" row (`?tab=checks`, no `attempt`) selects Проверки and moves no focus (`#state-checks-weak`).
- **Cross-page destinations (design "Controls and their v1 destinations"):**

  | Control | App destination | Prototype link |
  |---------|-----------------|----------------|
  | "Войти снова" (F2.1) | `/sign-in?next=<current path with the current ?tab=, URL-encoded>` | `../sign-in/prototype.html?next=<encoded app path with the current ?tab=>#state-with-next`, rewritten on every tab selection |
  | "Аккаунт" (F26.1, from #223) | `/account` | `../account/prototype.html` |
  | "Выйти" (F3.2) | sign out, then `/sign-in`, which shows "Вы вышли" (F3.3) | `../sign-in/prototype.html#state-signed-out` |
  | course crumb `#crumb-course` (from #220, F22.2), "Открыть курс" (environment rejected) | `/courses/[courseId]`, the URL's course (`ia.md` "Rules (#218)" row "course of each control"); neither is rendered while the course cannot be read | `../catalog/prototype.html` (course crumb: Prototype limitations item 6) |
  | until #220 (`#state-m0`): breadcrumb "Курс", top bar "Курс" | `/courses/[courseId]`; top bar "Курс" not while the course id is unknown (ia.md R6, "Course id unknown"); replaced from #220 by the course crumb (A218-8) and no top-bar "Курс" (A218-3) | `../catalog/prototype.html#state-default` (item 6) |
  | breadcrumb module | `/courses/[courseId]#<moduleId>` (`ia.md`, A6; module 00 is `introduction`) | `../catalog/prototype.html#introduction` (`#state-m0`: item 7) |
  | "Академия", "Главная" | `/` | from #220 `../dashboard/prototype.html#state-default`; `#state-m0` `../dashboard/prototype.html#state-first-run` (item 6) |
  | prerequisite lesson link (F6.3) | `/courses/[courseId]/lessons/[lessonId]` of that lesson | `prototype.html` (item 6) |
  | source links | the source URL, same tab | the source URL |

## Copy

| Key | Russian text |
|-----|--------------|
| skip link | К содержимому |
| brand | Академия |
| nav | Главная |
| nav | Курс: until #220 only (`#state-m0`; not while the course id is unknown, ia.md R6 "Course id unknown"); from #220 no "Курс" (A218-3) |
| user menu item (from #223) | Аккаунт |
| user menu item | Выйти |
| notifications heading (hidden) | Уведомления |
| session alert | Сессия закончилась. Файлы в рабочей папке сохранены. |
| session action | Войти снова |
| idle alert (N from the service's `idle`, equal to `ENVIRONMENT_IDLE_WARNING_MINUTES`, `lesson-environment.md` F10.1; 5 in the prototype) | Окружение остановится через N мин без активности. Файлы сохранятся. |
| idle action | Продолжить работу |
| region headings (hidden) | Урок / Проверка / Окружение |
| one-pane switch label | Область |
| one-pane switch tabs | Урок / Окружение |
| switch suffix (hidden) | остановлено / ошибка |
| breadcrumb label | Навигация |
| breadcrumb | from #220: <course name> / <module title> / <lesson title>, the course name `course.yaml` `title` (A218-8, A218-7; sample "ИИ для разработчиков"); until #220 (`#state-m0`): Курс / <module title> / <lesson title> (not shown when the course cannot be read) |
| lesson type | артефакт (one of "теория", "квиз", "артефакт", "оценка агента", "поиск багов", "проект") |
| duration | около N мин |
| outcomes heading | Чему научитесь |
| outcomes toggle | Показать все / Свернуть |
| M0 line | Окружение и проверки появятся в следующей версии платформы |
| no counted check line (from #34) | Платформа пока не проверяет этот урок, поэтому он не входит в прогресс курса |
| prerequisite alert | Сначала пройдите: <lesson title> |
| left tab list label (the gallery uses the same name) | Разделы урока |
| left tabs | Теория / Задание / Проверки; Квиз (from #36, no state suffix) |
| running tab name (hidden part) | , идёт проверка |
| table of contents | Содержание |
| copy | Копировать |
| copy denied | Не скопировано, выделите текст вручную |
| code block name: Теория, Задание and quiz explanation, only when it overflows (#136) | Блок кода |
| sources heading | Источники |
| source date | проверено <date> |
| course error | Не удалось загрузить курс |
| text load error | Не удалось загрузить текст урока |
| retry | Повторить |
| checks heading | Проверки |
| check statuses | Не запускалась / В очереди / Идёт / Пройдено / Не пройдено / Время вышло / Ошибка формата, попытка не засчитана / Сбой проверки, попытка не засчитана / Закрыта: не пройдено; variants: Время вышло, попытка не засчитана / Не пройдено: исчерпан бюджет $N (from #39) |
| row meta | M:SS из M:SS (running time) / лимит M:SS / Осталась 1 попытка (limit known, from #68) |
| row notes (open panel, in this order) | Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют. / Проверка уже засчитана. Последний результат: не пройдено / Проверка уже засчитана. Последний результат: сбой проверки / Стоимость попытки: $N (from #37 / #39) / Неудачных попыток: N / Неудачных попыток: N из M (from #68) |
| row raw error | Подробности |
| checks empty (before #35 the tab's own empty state; from #35 the history's first empty form) | Попыток пока нет. Нажмите "Проверить", когда будете готовы. |
| history heading (from #35; also the name of its list) | История попыток |
| history error heading (from #35) | История попыток недоступна |
| history status container (hidden, from #723; one case only) | История попыток недоступна |
| history retry (from #35) | Повторить |
| history empty from the first run's first row in the check list (from #35) | Попыток пока нет |
| attempt number (from #35) | № N |
| attempt date and time (from #35; data, format fixed) | D месяца, ЧЧ:ММ ("4 ноября, 14:05") / D месяца ГГГГ, ЧЧ:ММ when not the current year ("28 октября 2025, 13:30") |
| attempt summary (from #35, first match) | Сбой проверки, попытка не засчитана / Пройдено проверок: N из M; note after "Пройдено проверок: N из M" only, joined with ". ": Проверок с незасчитанной попыткой: N |
| attempt cost (from #37, joined with ". ") | Потрачено: $N / Потрачено: не меньше $N / Потрачено: нет данных |
| field joint (hidden where no visible punctuation) | ". " |
| removed check (from #35) | Этой проверки больше нет в уроке |
| quiz result in an attempt panel (from #723, in place of a grader message) | Верно C из Q. |
| result words in an attempt panel (from #35; the budget variant from #39) | Пройдено / Не пройдено / Время вышло / Время вышло, попытка не засчитана / Ошибка формата, попытка не засчитана / Сбой проверки, попытка не засчитана / Не пройдено: исчерпан бюджет $N |
| key heading (from #613, F39; also the name of its list) | Ключ и пояснения: <check title> |
| key place line (from #613, F39) | <file>, строка <line> / <file>, строки <ranges> (`<ranges>`: each range "<start>-<end>", or "<line>" for a one-line range, joined by ", "; "строка" only for a bug with one range of one line) |
| key load error (from #613, F39) | Не удалось загрузить ключ и пояснения. Перезагрузите страницу, чтобы попробовать снова. |
| key unreadable (from #613, F39) | Ключ этой проверки не удалось прочитать. |
| check bar | Проверить / К окружению / Переподключиться / Открыть результаты / Пройти квиз (quiz-only lesson, #517) |
| check bar status (summaries) | Идёт проверка / Соединение с проверкой потеряно. Переподключаемся... / Не удалось получить результат проверки / Сбой проверки, попытка не засчитана / Урок пройден / Урок пройден. Пройдено: N из M / Урок завершён: не пройден. Пройдено: N из M / Пройдено: N из M / Проверка не началась: окружение перезапускается (summary 8, #406) |
| check bar status (notes after "Пройдено: N из M" (summary 7) and after "Урок пройден. Пройдено: N из M" (summary 5, second form), joined with ". ") | Закрытых проверок: N / Осталась 1 попытка / Проверок на последней попытке: N / Проверок со сбоем: N |
| disabled reasons | Окружение запускается, проверка станет доступна после запуска / Сначала запустите окружение / Дождитесь окончания проверки / Результат проверки ещё не получен / Проверки завершены / Все проверки, кроме квиза, завершены (#134, AC21; `#state-quiz-open-finished`) / Сначала войдите снова (#444: "Проверить"; #456: the "Действия" items, from #486, and "Отправить ответы", from #36) / Доступно, когда окружение работает |
| check-state error (Проверки; #406) | Не удалось загрузить результаты проверок / Повторить |
| budget confirmation (from #37 / #39) | Потратить до $N с вашего ключа API? / Эта проверка расходует токены: (one listed check) / Эти проверки расходуют токены: (two or more) / <check title>: до $N / Отмена / Запустить |
| split handle name | Граница панелей |
| split handle tooltip | Перетащите или щёлкните, чтобы сменить ширину |
| environment status | Создаём окружение / Запускаем окружение / Окружение работает / Окружение остановлено. Файлы в рабочей папке сохранены. Запущенные процессы завершены. |
| environment errors | Docker не запущен. Запустите Docker Desktop и нажмите "Повторить". / Нет образа окружения academy-workspace. Соберите его (см. README) и нажмите "Повторить". / Окружение остановлено: превышен лимит памяти. Файлы сохранены. / Нет доступа к этому окружению. / Не удалось запустить окружение. |
| environment notes | Запуск идёт дольше обычного / Рабочая папка сброшена / Рабочая папка не найдена, создано новое окружение из исходных файлов урока. / Ключ API для агента не задан: агент в терминале работает после входа командой /login, в каждом уроке отдельно. Чтобы не входить, добавьте ключ в .env и перезапустите платформу. (the agent API key note, from #170) |
| terminal connection | Соединение с терминалом потеряно. Переподключаемся... / Не удалось переподключиться / Терминал открыт в другой вкладке. / Сеанс терминала завершён |
| status actions | Повторить / Запустить снова / Открыть курс / Переподключиться / Открыть здесь / Открыть новый сеанс / Подробности |
| actions menu | Действия / Перезапустить окружение / Сбросить рабочую папку / Режим для экранного диктора |
| key hint | F6 или Ctrl+Shift+. (клавиша Ю): следующая область |
| key hint, macOS | F6 (Fn+F6) или Ctrl+Shift+. (клавиша Ю): следующая область |
| key hint, editor fallback (from #40, only in a browser where ADR-0012 check 1 fails) | F6 или Ctrl+Shift+. (клавиша Ю): следующая область; из редактора: Ctrl+M, затем Tab |
| key hint, editor fallback, macOS (from #40, as above) | F6 (Fn+F6) или Ctrl+Shift+. (клавиша Ю): следующая область; из редактора: Ctrl+Shift+M, затем Tab |
| environment tab list label | Окружение |
| environment tab | Терминал / Редактор (from #40) |
| terminal name | Терминал |
| editor frame name (from #40) | Редактор |
| editor panel (from #40) | Загружаем редактор / Редактор не отвечает / Редактор откроется, когда окружение запустится / Редактор откроется после входа |
| reload the editor (from #40) | Перезагрузить редактор |
| reset dialog | Сбросить рабочую папку? / Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не обнулятся. / Отмена / Сбросить |
| quiz panel heading (from #36) | <quiz check title> (data, `lesson.yaml`; begins with "Квиз:") |
| quiz header (from #36) | Нужно K из Q / Попытка A из M (limit known) / Попытка A (limit unknown) / Осталась 1 попытка (limit known, exactly one attempt left) |
| question heading, also the group's accessible name (from #36) | Вопрос I из Q |
| question note, `multiple` only (from #36) | Засчитывается только точный набор ответов |
| question code block name, only when it overflows (from #36) | Код к вопросу |
| per-question error (from #36) | Выберите ответ (`single`) / Выберите хотя бы один вариант (`multiple`) |
| error summary (from #36) | Ответьте на все вопросы: осталось U / Вопрос I из Q: выберите ответ / Вопрос I из Q: выберите хотя бы один вариант |
| send button (from #36) | Отправить ответы / Отправляем... (busy) |
| send error (from #36) | Ответы не отправлены. Попробуйте снова. |
| quiz load error (from #36) | Не удалось загрузить квиз / Повторить (the title is also the quiz load status container's text) |
| result block, failed (from #36) | Верно C из Q. Нужно K. / Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки. (limit known) / Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения. (limit unknown) |
| result block, passed or closed (from #36; #517: the score line always with "Нужно K.") | Квиз пройден / Квиз не пройден: попытки исчерпаны / Верно C из Q. Нужно K. / Ниже верные ответы и пояснения. |
| progress and timer (#517) | Отвечено D из Q / Осталось MM:SS / Время вышло: +MM:SS / Ответы ещё можно отправить. / Осталось 5 минут (announced only) |
| question view (#517) | Отметить вопрос / Назад / Далее / К отправке (on question Q) |
| pick line, `multiple` only (#517) | Выбрано P из S (with `selectCount`) / Выберите все верные. Выбрано P |
| navigator (#517) | Вопросы (group name) / I (visible number) / Вопрос I, отвечен / Вопрос I, без ответа / ..., отмечен (button names) / К отправке / Отвечен / Без ответа / Отмечен (legend) |
| pre-send summary (#517) | Перед отправкой / Назад / Измените ответы перед новой отправкой: те же ответы потратят ещё одну попытку. / К вопросу 1 / Без ответа: U / Отмечены: F / Вопрос I из Q (entries) / Все вопросы отвечены. |
| review (#517) | По доменам / <domain title>: верно X из Y / Показать (switch name) / Неверные: W / Все вопросы: Q / Ответ и пояснение |
| result block, refused (from #36) | Ответы не приняты: квиз изменился в другой вкладке. / Последний результат: Верно C из Q. Нужно K. (quiz still open) / Квиз пройден / Квиз не пройден: попытки исчерпаны / Ниже верные ответы и пояснения. (quiz now passed or closed) |
| result block, lesson line (from #36; the check bar's strings) | Урок пройден / Урок завершён: не пройден. Пройдено: N из M |
| review (from #36) | Верно / Неверно (verdict in the question heading) / Ваш ответ / Верный ответ (option marks) / Пояснение |
| quiz check row (from #36) | Ответы не отправлялись / Не пройдено / Пройдено / Закрыта: не пройдено; meta Осталась 1 попытка; Неудачных попыток: N / Неудачных попыток: N из M; Пройти квиз |
| quiz notice (from #36; "Уведомления") | Ответы квиза проверены. Верно C из Q. Нужно K. / Ответы квиза проверены. Верно C из Q. Нужно K. Осталась 1 попытка. / Квиз пройден. / Квиз пройден. Урок пройден. / Квиз пройден. Урок завершён: не пройден. Пройдено: N из M. / Квиз не пройден: попытки исчерпаны. / Квиз не пройден: попытки исчерпаны. Урок завершён: не пройден. Пройдено: N из M. / Ответы квиза не отправлены. Попробуйте снова. / Ответы квиза не приняты: квиз изменился в другой вкладке. |
| quiz notice action (from #36) | Открыть квиз |
| ask for a review (from #37) | Разобрать с ментором |
| mentor control description (from #37; every mentor control, N its per-call budget) | до $N |
| review block (from #37) | Разбор ментора (h4) / Ментор читает попытку (busy display) / Ментор не видел транскрипт работы с агентом / Стоимость разбора: $N / Ментор не ответил / Бюджет на разбор исчерпан / Повторить |
| hint ladder (from #37) | Подсказки (h4) / Вопрос / Направление / Скелет / Скажи прямо (level names) / Попросить подсказку / Следующая подсказка / Скелет / Скажи прямо (controls) / Ментор готовит подсказку (busy display) / Ментор не ответил / Бюджет на подсказку исчерпан |
| rubric score line (from #37; S and P whole percents) | Оценка S%, нужно P% |
| mentor reasons (from #37) | Ключ API для ментора не задан / Дождитесь ответа ментора (also on "Проверить") / Откроется, когда проверка будет закрыта |
| mentor status container (from #37; visually hidden, not drawn) | Разбор готов: <check title> / Подсказка готова: <check title> / Ментор не ответил: <check title> / Бюджет на разбор исчерпан: <check title> / Бюджет на подсказку исчерпан: <check title> |

"Подробности" in the environment status bar shows the workspace service's error code only
(`docker-unavailable`, `image-missing`, `memory-limit`, `workspace-identity-mismatch`; `lesson-environment.md`
A108-3); start failed has none. "Подробности" of a check row and of an attempt panel shows the raw error
from the runner or the server, shown as is (English in the prototype). Grader messages are shown verbatim ("2 из 6 карточек неверны."). Check titles in the rows and
in the budget list are `lesson.yaml` data. Amounts: "$" and two decimals with a dot, costs rounded up to the
cent (`checks.md` "Money"). "Осталась 1 попытка" is a fixed string, never built through plural rules.
Every string above is in the `ia.md` register (closed sets, page copy "lesson, accessible names (#69)",
"lesson, checks (#69)", "lesson, attempt history (F19; #72)" and from #613 "lesson, key (F39; #734)", action
labels); the quiz strings in the
closed sets "quiz (D2; designed in #70)", "check status", "check row meta", "check row note" and "page alert"
(the quiz notice), the page copy row "lesson, quiz (F15; #70, from #36)" and the action labels "take the
quiz" and "open the quiz outcome from the quiz notice". "Верно C из Q." in an open quiz attempt record
(F19.2, from #723) is the quiz set's, and its "Пройдено" / "Не пройдено" the check status set's (`ia.md`,
their Where columns). "Идёт проверка" of the set "attempt summary" is the dashboard's only: the history
lists finished attempts. The letters A, C, I, K, Q, U (and from #517 D, F, P, S, W, X, Y) have one meaning each (`quiz.md` "Placeholders"), and
every number comes from the server; the page never computes K. Check titles, check ids, grader messages,
raw errors and dates are data, and so are a bug's title, file, line numbers and explanation in the key block
(from #613; its category, id and decoys are never shown); prompts, options and explanations (including "Выберите все верные.") are
quiz content, data, not copy. The mentor strings (from #37) are the closed set "mentor (D3)", the three
mentor reasons of the set "disabled reason" and the action labels "ask for a review", "ask for a hint" and
"retry a failed load or start" (F16); review and hint texts, scores and amounts are data.

## Accessibility notes

- **R1, disabled controls.** "Проверить", the "Действия" items and, after its own 401, "Отправить ответы" (B36,
  from #36) use `aria-disabled="true"`, never
  `disabled`; they stay in the Tab order, do nothing, and carry their reason as visible `muted-foreground`
  text tied with `aria-describedby` (a second line inside the menu item, `aria-hidden="true"` so the reason is
  the item's description only and not repeated in its name). One reason at a time: during a run
  "Дождитесь окончания проверки" wins. "К окружению" follows a "Сначала запустите окружение" button; then
  "Открыть результаты" when a run ended on this page. Order of the check reasons: "Дождитесь окончания
  проверки", "Результат проверки ещё не получен", "Проверки завершены" or, with the quiz open,
  "Все проверки, кроме квиза, завершены" (#134), "Сначала войдите снова" (after a 401 of the control's own request: B35 for "Проверить",
  B37 for the "Действия" items), then the environment reasons; on the "Действия" items "Сначала войдите снова" also
  wins over "Доступно, когда окружение работает";
  "Переподключиться" follows "Результат проверки ещё не получен"; the two nothing-to-run reasons are offered
  with "Открыть результаты" only, never with "К окружению". Each of them is a reason that never
  acts later while the lesson's checks and the shipped kinds stay as they are (S3, S12, the third case); a
  quiz pass or close only replaces the quiz-open reason with "Проверки завершены"; a lesson with no
  counted check has no check bar. The control stays in place so the bar, `F6` and the Tab order are the same in
  every state.
- **R2, live containers, all present from load (the history and quiz load status containers from the render
  of their section or panel, `ia.md:216-217`):** in "Уведомления" one `role="alert"` (F2.1) and one
  `role="status"` (F10.1), and from #36, on a lesson with a quiz check, a second `role="status"` after them,
  the quiz notice container (F15, P9); the environment status text (`role="status"`, changes only on a
  status change, notes appended inside it); the check bar status line (`role="status"`). **Every live
  container carries an explicit `aria-live` matching its role** (`aria-live="assertive"` with
  `role="alert"`, `aria-live="polite"` with `role="status"`; the prototype: `page-alert`, `page-status`,
  `quiz-notice`, `check-status`, `env-status`, from #36 the id `quiz-load-status`, from #40 the id
  `editor-status`), because an open modal
  menu or dialog (Radix `hideOthers`,
  `aria-hidden` 1.2.6) sets `aria-hidden` on the rest of the page and spares only `[aria-live]` nodes and
  their ancestors; without it the quiz notice, the idle warning and the F2.1 alert set while "Действия", the
  user menu or the reset dialog is open would be announced nowhere (`quiz.md` "Away"; #106 gave the two
  "Уведомления" containers (`notifications.tsx`) and the environment status text their `aria-live`; FU11
  is left for the quiz notice container, with #36). **The container is the only live element:** nothing inside one carries
  `role="alert"` or `role="status"` (the F2.1, F10.1 and quiz notice Alerts render with no role; the app
  passes `role={undefined}` to `Alert`), so nothing is announced twice or with another politeness. The Квиз
  panel holds one live container, the quiz load status container (below); every message after a send takes
  focus unless the learner is away. The four v1 containers (five from #36 on a lesson with a quiz, and the
  quiz load status container, empty from the start of each load) are empty on load,
  except the check status line in the nothing-to-run states (`#state-closed`, `#state-closed-limit-unknown`,
  `#state-passed-paid-only`, `#state-quiz-open-finished`): there its text is part of the page markup, so it is not announced on load,
  and it is still never inserted together with the container. Standalone timers (check bar, environment
  status bar) are `role="timer"`, siblings of their status container and outside it; the running time
  inside a check row is `.check-row-time`, no role, part of the row button's name (a button's children are
  presentational). Nothing else is live: not the rows, not the terminal, not the copy button, not the
  reasons, not the tab name. For the checks a run includes, the status line is the only announcement of
  the last-attempt warning, a closed check and a runner error (summaries 4 and 6, the notes of summary 7),
  once, at the end of the run; the quiz says its own outcome by the result block taking focus or, while the
  learner is away, by the quiz notice (from #36, P6-P9). "Уведомления" is a `region` with its hidden h2
  only while a container has text. While the course cannot be read only the two "Уведомления" containers
  exist (no quiz notice container: the page cannot know of a quiz check). From #35 the page has one more
  live container, the history status container (below), never while the course cannot be read; from #36,
  on a lesson with a quiz check, the quiz load status container (below), never while the course cannot be
  read.
- **R2, the history status container (from #35; `ia.md` R2, `progress.md` F19 error states).** A visually
  hidden `role="status"` element with an explicit `aria-live="polite"` (R2, every live container), inside
  the history section, present and empty whenever the section is rendered, before any text is set; never
  inserted with its text. From #723 (until then nothing writes it, `ia.md` FU15) one case only writes it, once per
  page view, with "История попыток недоступна": a history re-read after a new record fails while the history was empty
  (a run's end, an answered quiz send or a visibility re-read that finds a record), and the Проверки tab panel
  is shown (one-pane: area "Урок"); otherwise nothing is written and the learner meets the error h3 on
  opening the tab. The text is set no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the check bar's end
  text is set, or after the quiz notice text when one was set (after that text when it still
  waits for its own gap), so the run's or the quiz's outcome is read first. The prototype draws the run
  case only (`#state-history-error-after-run`). "Повторить" loading the history empties it without a
  word. It stays empty on a load in the error state (`#state-history-error`, `#state-history-deep-link-error`): the error was there
  on load. Every other change in F19 is not announced.
- **R2, the quiz load status container (from #36; `ia.md` R2, `quiz.md` "The quiz load status container").**
  A visually hidden `role="status"` element with an explicit `aria-live="polite"` (R2, every live container),
  inside the Квиз tab panel right after its heading (`.quiz-intro`, after `#quiz-code-heading` in the
  prototype, before `.quiz-header`), outside the Skeletons and the load error, present and empty whenever
  the panel is rendered, from the start of each load, before any text is set; never inserted with its text;
  it holds no `[role="alert"]` or `[role="status"]` descendant. One case writes it, once per failed load,
  with "Не удалось загрузить квиз", the h3's own text: a quiz load (the first, or "Повторить") fails while
  the Квиз panel is shown (one-pane: area "Урок") and no focus move announces it (the first load always; a
  "Повторить" after which focus left the panel and is not on `body`). The text is set after the panel's
  `aria-busy` is removed, at least one rendered frame later; no sooner than `CHECK_STATUS_TEXT_GAP_MS`
  after the check bar status line's last text when that text is younger than the gap (after that text when
  it still waits for its own gap); and no sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms, React Aria's
  live announcer delay for Safari, `LiveAnnouncer.tsx:32-34`) after the container entered the
  accessibility tree, that is, after the Квиз panel was last shown and mounted (Radix may unmount an
  inactive panel, so opening the Квиз tab mounts the container as the first load starts). The write waits
  for the latest of the three. A "Повторить" is not affected in practice: its container has been in the
  tree since the panel was shown; the same measure still applies to it and to a load still running when the
  panel is shown again. It is emptied, silently, when a load starts, which also drops a write still waiting
  (`ia.md:268`, `quiz.md:325`), so every failure is announced again; a write still waiting is dropped too
  when the Квиз panel is hidden first ("never written with the panel not shown", `ia.md:267`), and the error
  then waits in the panel like any failure with the panel not shown. A "Повторить" whose failure moves
  focus to the h3 leaves it empty, so nothing is said twice. It never meets the history status container:
  each is written only while its own left-pane tab panel is shown. The prototype draws one pair only:
  `#state-quiz-loading` -> `window.proto.setState("quiz-load-error")` writes it (page script,
  `QUIZ_LOAD_STATUS_MIN_AGE_MS` counted from the later of `#panel-quiz` and its pane being shown, checked
  at the write: the panel shown and focus not on `#quiz-load-error-title`); every other state change empties
  it, and an arrival by URL at any state leaves it empty (page content). No check bar text changes in that
  pair, so the prototype does not draw the gap.
- **R2, the editor status container (from #40; `ia.md` R2, `lesson-environment.md` F12 error states).**
  `div#editor-status` with `role="status"` and an explicit `aria-live="polite"`, inside the Редактор tab
  panel, present and empty from page load on a lesson page with the "Окружение" region (both environment
  panels stay mounted), never inserted with its text, no live role inside it. Its one text, the visible
  "Редактор не отвечает", and when it is written and emptied: F12 error states. It is a container of the
  page, not of "Уведомления", so it adds no landmark and no `F6` stop.
- **F19 structure (from #35).** The history `section` has no accessible name (no `region` inside "Урок",
  R3); heading navigation reaches its h3. The attempt list is a `ul` labelled by the h3; an empty history
  renders its text in place of the `ul` (no empty named list). An attempt panel's list has no name; it
  follows the expanded button that names the attempt. The status icon of a row is `aria-hidden` and
  repeats the words. The `F6` cycle is unchanged: the history is inside "Урок".
- **Runtime checks for the testers of #35 / #37 (design note §9, not provable in a static prototype; each
  item from #35 unless tagged):**
  1. (#37) a money amount ("$0.08", "не меньше $0.04") is read as an amount by NVDA and VoiceOver;
  2. the plain item's text is read when a deep link focuses it on load; if not, the item is named with
     `aria-labelledby` on its own field spans (a design follow-up);
  3. (from #35; the "from #37" states of deep-link rows 1 and 3 by the #37 tester, as AC63) the inset
     `:focus-visible` ring shows on the programmatic focus on load for deep-link rows 1-4, also after a
     mouse click on the dashboard row;
  4. the dashboard's "Идёт проверка" ring does not move, with and without reduced motion (2.2.2);
  5. the failed re-read of an empty history is read once, "История попыток недоступна", by NVDA and
     VoiceOver, with focus on the h3 "История попыток" (row 3 arrival during the first run, then the run
     ends and the re-read fails) and with focus off it (on "Проверить", or in the terminal); it is not read
     when the Проверки tab panel is not shown at that moment, and opening the tab later announces nothing;
     the check bar's end text is still read in full, before the history text; "Повторить" then loading
     the history empties the container without speech (4.1.3).
- **F39 key block (from #613; `checks.md` F39).** Heading order in the Проверки panel: h2 "Проверки", the h3
  "Ключ и пояснения: <check title>", an h4 per bug, then the history's h3 "История попыток" (measured, Playwright
  1.64.1 Chromium, `ariaSnapshot()` of `#panel-checks` in `#state-key-passed`: level 2, level 3, six level 4,
  level 3). The `ol` is named by the h3 (`aria-labelledby`), so the list announcement carries the check title.
  The section has no accessible name (no `region` inside "Урок", R3); the `F6` cycle is unchanged. No element of
  the block is focusable or live, and the error forms are static `p.icon-note` text (icon `aria-hidden`), not
  alerts: the block appears, changes form and stays without an announcement, and the status line's end text is
  the one announcement of the run that brings it (R2; AC139). Tab passes over it (measured in `#state-key-passed`:
  Tab from the row button "Подмена проверки в записи сессии агента Пройдено" lands on `#attempt-pbh-2`). With
  focus on the tab panel (a Tab stop, `tabindex="0"`, reached by Tab from the selected tab) the keys scroll the
  pane over the block (Chromium 1440x900, `#state-key-closed`, the pane's `scrollTop`: 341, Page Down 983, Arrow
  Down 1023, End 1194, its maximum). At 320 px the h4 and the place line's `code` wrap anywhere: root
  `scrollWidth` 320 and no element of the panel wider than its box in all nine key states, both themes.
  Runtime check for the #613 tester: NVDA and VoiceOver read a place line's ranges as numbers ("199-206" not as a
  date or one number) and "строка 55" as written; a reader that does not goes to design as a finding.
- **R2, focus after a background change:** never `body`; the targets of the "Background changes and focus"
  table above. The budget confirmation closes before the status text is set (B6, B23).
- **R3, regions:** the `banner` (R3 calls it "Верхняя панель"; the `header` carries no `aria-label`, as in
  `design/system/components.html`), "Уведомления", and inside `main` the `region`s "Урок",
  "Проверка", "Окружение", each named by a visually hidden h2. The lesson h1 is the first visible heading.
  While the course cannot be read, `main` holds only the course error and none of the three regions exists.
  The h1 is then the Alert title "Не удалось загрузить курс".
- **R4:** one `main` (`tabindex="-1"`), skip link first.
- **Names of the top bar parts.** The nav carries no label (the only `navigation` landmark in the banner);
  the user menu is named by its trigger (`aria-labelledby="user-menu-trigger"`, the email); its email label
  is `p.dropdown-label` with `role="presentation"` and an `id` naming a `role="group"` around the
  separator, "Аккаунт" (from #223) and "Выйти", as in `design/system/components.html`.
- **Check row (F13.3, F14) without the kind.** Collapsed, in order: the status icon, the title, the status
  word, then the meta when `checks.md` "Row meta by status word" allows it: the running time "M:SS из M:SS"
  only with "Идёт" (and only for a check with `timeoutSec`; a rubric check shows none), "лимит M:SS" only
  with the two "Время вышло" words, "Осталась 1 попытка" with a warning icon only with a known limit and
  exactly one counted attempt left, never with "Пройдено" or "Закрыта: не пройдено". Open, in order, per
  "Open panel by status word": the closed note, the sticky-pass note, the latest result's grader message,
  "Подробности", the cost, the counter (always last of the notes; from #36 the quiz check row adds "Пройти
  квиз" after it while an attempt can be made). While a check is queued or running its panel shows only the
  counter. The kind is not shown (hidden in v1; labels registered in `ia.md` for later).
- **R5:** the page shows no lesson status; opening it, reading and the automatic start do not start the lesson.
  The check bar's "Урок пройден", "Урок пройден. Пройдено: N из M" and "Урок завершён: не пройден.
  Пройдено: N из M", and from #36 the same strings as the quiz result block's lesson line and in the quiz
  notice, come only from the lesson status the server reports (ADR-0007 rule 4, as amended by #101: FU7 is
  decided).
- **R6:** before #36, no Квиз tab, quiz row, "Пройти квиз", quiz notice container or other quiz control in
  any state, and the quiz check is not counted ("Пройдено: 0 из 1"); `?tab=quiz` falls back. From #36 they
  appear on a lesson with a quiz check, the quiz check is counted ("из 2" in this lesson), and only
  `#state-quiz`, the `#state-quiz-*` states and the two quiz states of the history (`#state-history-quiz`,
  `#state-history-quiz-open`) draw them (`quiz.md` "Release scope"), except the collapsed quiz row
  `analysis-quiz` of another lesson in the sample `#state-key-long-title` (from #613). The attempt history
  only from #35 (the `history-*` and `checks-weak` states, and from #613 the seven `#state-key-*` states of
  lesson 01/06, all but `-long-title` and `-one-line`; no #69 or #70 state draws it, and `attempt` is ignored
  before #35); a quiz attempt record in it only from #723. Before #613 no key block of a bug-hunt
  check; from #613 it is drawn only in the `#state-key-*` states (`checks.md` F39). Before #37: no mentor or hint control, review block,
  score line or mentor reason, and no "Разобрать с ментором" in the closed quiz block; from #37 all of them,
  drawn only in the `#state-mentor-*` states (A71-12, one boundary). Before #40 no Редактор tab, Редактор
  panel or editor status container; from #40 all of them, on a lesson with the "Окружение" region, drawn only
  in the `#state-editor-*` states (`ia.md` R6, `lesson-environment.md` "Lesson page by release"). No budget control in any v1 state: the
  budget confirmation and the token-spending checks appear only in the states marked "from #37 / #39". No
  cost element before #37: "Потрачено: ..." appears only in the `history-cost*` states, "Стоимость попытки:
  $N" only in states marked "from #37 / #39" or "from #37", and "Не пройдено: исчерпан бюджет $N" in a
  history panel only in `#state-history-cost-budget` (#39) (`ia.md` R6, "Progress by release (#72)").
- **Mentor review and hints (from #37; `ia.md` A71-2, A71-5 to A71-9, R1, R2).**
  - **Headings.** The flows fix an h4 for "Разбор ментора" and "Подсказки" (A71-5, A71-6), and this page
    keeps it. A check row has no heading: its title is the text of a disclosure button (`checks.md` "Check
    row fields", the #34 component), so in Проверки the h4 sits under the panel's h2 "Проверки" with no h3
    between them, one skipped level; in the Квиз panel the review block's h4 sits under the panel h2 and
    before the question h3s. In an attempt panel (F19.2) the review block's h4 sits under the h3 "История
    попыток", with no skip. The h4 is kept, because the visual weight (`text-sm`, 600) and the level then
    agree in every place the block appears, and a skipped level is not a WCAG 2.2 failure (1.3.1 asks that
    the structure is exposed, and it is: the h4 heads exactly the block it leads). Whether to remove the
    skip is Open question 12.
  - **R1.** Every mentor control uses `aria-disabled="true"`, never `disabled`, stays in the Tab order and
    does nothing; "Разобрать с ментором" has its reason right after it; the ladder's controls share one
    reason text after their row (R1 row form), whose `id` comes first in the `aria-describedby` of each
    `aria-disabled` control of the row and in that of no enabled one; the cost "до $N" comes after it. One
    reason at a time: the key, then the call, then the lock (A71-7). A pressed ladder control becomes
    `aria-disabled` and keeps its place; its new reason is read when it is next reached (R2).
  - **R2.** The busy display is never a live region; its time is `role="timer"`, a sibling of the words. In
    the ladder it takes focus and is `role="group"` named by its words (`aria-labelledby`), so the ticking
    time is not its name; in the review block the h4 holds focus and the display has no role. The failed
    review and hint Alerts have no live role; their titles are focus targets. The only mentor live element
    is the mentor status container (AC85).
  - **Focus is never pulled back.** A call's end moves focus only from `body` or from inside the row panel or
    closed quiz block that shows the outcome (A71-8), so a learner who went to the terminal or another tab
    keeps their place and hears the outcome once from the mentor status container.
  - **Colour is never alone:** a received level differs from one not received by its hint text, not only by
    `foreground` against `muted-foreground`; a locked control says so in its reason text.
- **Closed check (F14.3).** Lock icon in `destructive` plus the words "Закрыта: не пройдено"; the shape tells
  it from the failed cross (colour is shared). Nothing reopens it: no control in any state, and the reset
  dialog says "Счётчики попыток не обнулятся."
- **Budget confirmation:** `role="alertdialog"`, named by its title, described by the paragraph and the
  list; modal, so the page behind is inert and the idle warning in "Уведомления" is behind it (design note,
  residuals); the dialog does not count as activity.
- **Quiz (from #36).**
  - **WCAG 3.3.4 (Error Prevention: Legal, Financial, Data).** A send spends an attempt, so it is treated
    as a submission that must be checked and reversible before it is final. It meets 3.3.4 by "Checked": the
    page checks the answers for completeness before anything is sent (the blocked send, the error summary
    and the per-question messages), and by WCAG technique G98 (the learner can review and correct every
    answer before the send): every question and its answer stay on one page, editable until "Отправить
    ответы" is pressed, and only that button sends (Enter on an option does not). After a failed attempt the
    answers stay selected for the next one.
  - **Question block.** The group is `role="radiogroup"` or `role="group"`, named by `aria-labelledby` the
    `h3` "Вопрос I из Q" and described by `aria-describedby` the prompt, then the note, then the message when
    shown (only ids of elements that are shown). No `<fieldset>`: a `<legend>` cannot hold a prompt with a
    code block, and a prompt as the name would make a name of hundreds of characters. Each option is a label
    wrapping its control and text, the whole label the target, at least 24 px high. No letter prefixes.
  - **Review.** A static list, not inputs (`readonly` does not apply to radios and checkboxes, `disabled`
    drops them from the Tab order and the contrast requirement, `aria-readonly` still lets arrow keys change
    a native radio). The drawn indicator is `aria-hidden`; the words "Ваш ответ" and "Верный ответ" carry the
    facts, each with an icon of its own shape. The verdict "Верно" or "Неверно" is part of the `h3` (icon
    plus word), so heading navigation lists the verdicts. Colour is never alone (WCAG 1.4.1).
  - **Contrast (WCAG 1.4.11).** Radio and checkbox boundaries use `--input`, never `--border`; checked and
    focused states meet 3:1 with the ring; the locked state while sending keeps these contrasts and turns
    nothing translucent (`design/system/README.md` RadioGroup).
  - **Targets (WCAG 2.5.8).** Every error-summary link is at least 24 px tall (`.alert-links a`
    `min-height: var(--hit-min)` in `proto.css`), so no spacing exception is needed; every option label is at
    least 24 px tall.
  - **Reflow (WCAG 1.4.10).** Option text with long inline code wraps at 320 px (`.choice-text` wraps
    anywhere); only a code block (a prompt's, or in the review an explanation's) scrolls sideways, inside
    itself.
  - **Prompt code block (WCAG 2.1.1).** Only when its lines overflow does the `pre` take `tabindex="0"`,
    `role="group"` and `aria-label="Код к вопросу"`, with the focus ring inset on the `pre` (page-level
    bullet "Code blocks (WCAG 2.1.1)"); the rule, keep-until-blur included, is README "Scrollable code". A
    fenced block in an explanation (the review) is the same header-less `pre` under the same rule, named
    "Блок кода" (`quiz.md` "Question block").
  - **Focus visible (WCAG 2.4.7).** The result block and the send error are scrolled into view as they take
    focus (no `preventScroll`), because after a press on "Отправить ответы" far down the questions they are
    above the viewport.
  - **Status messages (WCAG 4.1.3).** Every quiz message after a send, and a failed "Повторить" with focus
    still on the panel heading, in the panel or on `body`, takes focus (a focus move needs no live region);
    the quiz's live containers are the quiz notice (a send answered while away), because a result block
    focused behind an open modal menu or dialog would be announced nowhere, and the quiz load status
    container (a load failure no focus move announces).
  - **Timing.** The quiz has no time limit; the idle warning (F10) and the session (F2) are unchanged, and
    answering is not terminal input.
- **Evidence (headless over http, kept out of the ACs because the counts change with every state).** These
  are the runs of #69 and #50 on their own branches, not re-run on the merge; the merge parity run below
  covers their states (all are states of both prototypes it compares). #69
  run (`plans/69-lesson-check.mjs`, 63 states): 38672 checks, 0 findings. 4461 control activations at 1280
  px and 3213 at 375 px (click and Enter, from each left-pane tab the state shows; 12 clicks skipped where an
  open menu lies over the control), 282 and 270 Backs (Back into a dialog state lands on "Отмена"), 0 tab or
  query changes outside "Открыть результаты"; 6750 UI strings matched against the `ia.md` register; 120
  `F6` cycles; 518 AC13 checks; 30 cross-page round trips; 24 status transitions; 56 background focus pairs
  (30 of them with focus on a row button); 24 rows checked for run continuity. Eleven guard breaks each turn
  it red: closed icon, "Переподключиться" removed, a status text changed, "лимит 0:30" under "Пройдено", no
  check bar fallback, `role="timer"` on a row time, a zero text gap, Back focus on the remembered dialog
  button, a non-wrapping check bar status at 320 px, no row fallback, and the last-attempt warning dropped
  from the run on the last attempt. The #50 run recorded 1748 activations at 1280 px and 2120 at 375 px (269
  Backs each) and "Войти снова" `next` matching the selected tab in all 33 / 42 checks.
- **Evidence, #72 (headless, `plans/72-lesson-check.mjs`, Playwright 1.64.1 Chromium; re-run on the merge
  with #70).** The scripts named here are local design scripts in the git-ignored `plans/` and are not in
  the repository; the dev testers of #35, #36, #37, #39 and #723 (the two quiz states of the history) do not
  run them and re-check the behaviour AC71 and AC72 list instead, each in the states of its release. The 29 #72 states
  (the two quiz states of the history added) loaded at 1280x800, 375x667 and 320x500 (87 loads): selected tab, Квиз
  tab shown only in the two quiz states, heading, empty text, list names and icons, plain item, expanded rows, open
  panel words, costs and the quiz line "Верно 4 из 6." (no `pre`), check rows and check bar of the moment, focus
  on load, history status container, `scrollWidth`; 1099 Cyrillic strings matched against the register;
  58 `F6` cycles; 29 AC13 checks at 375x667 with "Урок" shown; 4 history status transitions (written once,
  150 ms or more after "Урок пройден", focus kept on the h3, emptied by "Повторить", not written again in
  the same page view). Every control of every #72 state by click and by Enter: 2682 activations at 1280 px
  (from Проверки, Теория and Задание, and Квиз in the two quiz states) and 950 at 375 px, 92 and 40 Backs
  after each simulated action, 1606 cross-page links checked by `href`, 68 activations skipped because the
  control was covered; 0 tab or query changes outside a tab, "Открыть результаты" and "Пройти квиз",
  `attempt` kept in the URL. 19911 checks; 8 findings, all one script limit ("Пройти квиз" focuses the
  compound selector `#panel-quiz h2:not([hidden])`, which the script compared as an id); with the selector
  resolved, the two quiz states re-run: 1814 checks, 0 findings. The six guard breaks of the first pass (a
  deep-link focus target removed, a zero history text gap, a wrong row icon, the plain item without
  `tabindex="-1"`, "Повторить" focusing "Проверить", the container written twice) were not re-broken on
  the merge.
  Merge parity (a separate local script): in each of the 90 states of the #72 prototype (4bb4729) and the
  93 states of the #70 prototype (main), the merged page renders the same visible elements, texts, roles,
  states and focus (only the `aria-live` that R2 adds differs), every control clicked at 1280 px gives the
  same state, tab, `?tab=`, focus and Back (1415 and 1320 activations, 0 differences), and the accessible
  names of every state, each loaded fresh in a new browser context (CDP `Accessibility.getFullAXTree`, 122
  states, 7013 names), equal those of the side it comes from (183 states compared, 0 differences).
  Accessible names of the history rows (a local script, CDP `Accessibility.getFullAXTree`, every one of the
  122 states loaded fresh in a new browser context, light and dark by `prefers-color-scheme`): 23 states
  render history rows, 290 rows over both themes, 0 mismatches: 246 disclosure button names, each with the
  ". " joins, among them "№ 9. 5 ноября, 15:22. Пройдено проверок: 0 из 1" in `#state-history-quiz` and
  `#state-history-quiz-open`, and 44 plain items. The plain item `li` has no `aria-label` or
  `aria-labelledby`. Chromium computes its name from its contents only while it has focus: "№ 2. 4 ноября,
  13:50. Сбой проверки, попытка не засчитана", on the fresh load of `#state-history-deep-link-plain`, where
  the deep link focuses it (2 of the 44, one per theme); in the other 42 it is unfocused and has no name.
  Its markup breaks into separate blocks ("№ 2.", the date and ".", the summary), so whether a screen
  reader voices that name when the item takes focus stays runtime check 2; `aria-labelledby` is added only
  if that check fails. The same fresh-context run over the whole page found 7013 names in the 122 states.
- **Evidence for the quiz (#70, headless over http, Chromium and WebKit; #70's run on `main`, not re-run on
  the merge, whose parity run above covers its 93 states).** The quiz run: 35648 checks, 0
  failures over the 30 `#state-quiz-*` states (1052 to 1306 per state), 786 controls clicked at 1280 px and
  698 at 375 px per engine, each with Back and Forward; every transition between quiz states asserted to
  keep the header, the quiz row, the result block, the empty history text and the check bar, and each
  "Отправить ответы" its sending state (these assertions turn 14 checks red on the round 1 prototype, where
  every send went to the attempt 1 state); 96 "tab drop (v1 target)" lines, all "Проверить"
  into `#state-check-running` (the sweep clicks no item inside the closed "Действия" menu or the reset
  dialog, whose "Перезапустить окружение" and "Сбросить" drop the tab the same way: Prototype, "Prototype
  limitations" item 1). The
  "Продолжить работу" fallback: 96 checks, 0 failures (1280 and 375 px, click and Enter, from Теория and
  Задание, with "Урок" and with "Окружение" shown); removing `data-keep-pane` turns 16 of them red. The
  error-summary links measure at least 24 px tall at 1280, 375 and 320 px, and the result block is focused
  and inside the viewport after the send from the bottom of the panel (12 checks). 63 quiz UI strings of
  the prototype match the Copy rows, and every quiz Copy row is in the `ia.md` register.
- **Evidence, #108 (headless over http; Playwright 1.64.1 with Chromium 156.0.8078.4, `scrollWidth` also in
  WebKit 27.2; local scripts, not in the repository).** Seven states, each loaded fresh by its hash in a new
  browser context at 1280x800 and 375x667 (14 loads, focus on `body` after each load): the status text and
  its container (`.env-status-text`, `role="status"`, `aria-live="polite"` in all 14), the status icon's
  `data-status`, the status bar's accessibility tree (Playwright `ariaSnapshot`), the one-pane switch tab's
  accessible name (CDP `Accessibility.getFullAXTree`, 375 px), the status actions shown, focus after each
  status action (click and Enter, at both widths, a fresh context each: 24 activations), the `F6` landing in
  "Окружение" (six `F6` from `body` per load: 84 presses), and `F6` with "Действия" open (five presses per
  load: 70). 411 checks; every value matches its States row (compared by hand).

  | State | Status text | Icon | Switch tab name (375) | Status bar tree at 1280 | Focus after the status action | `F6` to "Окружение" (1280 / 375) | "Подробности" |
  |-------|-------------|------|-----------------------|-------------------------|-------------------------------|----------------------------------|---------------|
  | `#state-start-failed` | Не удалось запустить окружение. | destructive | Окружение ошибка | status, button "Повторить", button "Действия" | "Повторить": "Действия", in `#state-env-starting` | "Повторить" / switch tab | none |
  | `#state-taken-over` | Терминал открыт в другой вкладке. | muted | Окружение | status, button "Открыть здесь", button "Действия", key hint paragraph | "Открыть здесь": "Действия", in `#state-terminal-focused` ("Окружение работает") | "Открыть здесь" / switch tab | none |
  | `#state-api-key` | Окружение работает, then the key note | success; the note's icon warning | Окружение | status (both texts), button "Действия", key hint paragraph | no status action | "Действия" / switch tab | none |
  | `#state-rejected` | Нет доступа к этому окружению. | destructive | Окружение ошибка | status, link "Открыть курс", button "Подробности", button "Действия" | "Открыть курс": opens `../catalog/prototype.html` | "Открыть курс" / switch tab | `workspace-identity-mismatch` |
  | `#state-limits` | Окружение остановлено: превышен лимит памяти. Файлы сохранены. | destructive | Окружение остановлено | status, button "Запустить снова", button "Подробности", button "Действия" | "Запустить снова": "Действия", in `#state-env-starting` | "Запустить снова" / switch tab | `memory-limit` |
  | `#state-docker-down` | Docker не запущен. ... | destructive | Окружение ошибка | status, button "Повторить", button "Подробности", button "Действия" | "Повторить": "Действия", in `#state-env-starting` | "Повторить" / switch tab | `docker-unavailable` |
  | `#state-image-missing` | Нет образа окружения academy-workspace. ... | destructive | Окружение ошибка | as Docker | as Docker | as Docker | `image-missing` |

  In `#state-taken-over` the frame is `#terminal-session` with `border-top-style: solid`, the cursor rendered
  and the old output (8 lines); in `#state-start-failed` no frame, the stopped placeholder, no key hint, and
  the "Действия" items `aria-disabled` "Доступно, когда окружение работает". "Подробности" (four states)
  opens `#env-details` holding the code alone. "К окружению" at 375 px focuses the status action in the five
  states that show it. With "Действия" open, the first `F6` closes the menu and lands on "Академия" in all
  14 loads (Prototype limitations, item 10). `F6` with the reset dialog or the budget confirmation open:
  `defaultPrevented` false, focus stays on "Отмена" (3 presses each; item 11). A press on the split handle
  leaves its tip visible, and a double click at one spot goes 50 to 65 % (item 12). `scrollWidth` equals
  `clientWidth` (320 or 375) for the seven states at 320x800 and 375x800 in Chromium with classic scrollbars
  and in WebKit: 28 loads, 0 mismatches.
- **Evidence, #698 (headless, `plans/698-tab-order.mjs`, Playwright 1.64.1 Chromium, 2026-12-23).** The four
  runner-error rows among the 19 rows #698 opened add one Tab stop each, "Подробности" right after the row
  button, in the 10 states that draw them (`#state-history`, `-open`, `-error`, `-deep-link-error`,
  `-deep-link`, `-deep-link-1`, `-deep-link-plain`, `-cost`, `-cost-budget`, `#state-mentor-history`): 17 to 24
  stops before and 18 to 25 after at 1280x800, 14 to 21 before and 15 to 22 after at 375x667, one more per
  state. The other 6 states of the change (`#state-quiz-closed-finished` and `#state-quiz-notice-env` also with
  Проверки selected) keep their stops: 15 to 24 at 1280x800 and 12 to 21 at 375x667, before and after. In
  all 36 measurements every other stop is in the same order and the arrival focus is unchanged (the
  `STATE_FOCUS` target in B26's end states). `#state-quiz-open-finished`: 16 stops at 1280x800 and 13 at
  375x667, the `aria-disabled` "Проверить" among them, "Пройти квиз" in the collapsed quiz row not. The #69
  and #72 counts above predate #698 and are not re-run.
- **Handle hit area (2.5.8).** The visible handle is `0.75rem`, its hit box `min-width: var(--hit-min)`
  (24 px; measured 24 px wide at 1280, re-measured on the merge) across the full pane height.
- **Handle tooltip (1.4.13).** Opens on hover and on focus, stays while the pointer is over it until a
  press on the handle, which closes it (a user dismissal, `lesson-environment.md` A108-11; the prototype keeps
  it open: Prototype limitations, item 12), and Esc hides it without moving focus. The pointer can move from the handle onto the tip across the gap without closing
  it (a transparent bridge in `proto.css`; verified at 1024 px with a real pointer: handle, gap, tip, the tip
  stays). It reopens on the next hover or focus.
- **Copy button name change.** On denial the button's text, and so its accessible name, becomes "Не
  скопировано, выделите текст вручную"; focus stays on it. No live region is added (R2 lists the only live
  containers), so the echo relies on the screen reader announcing a name change of the focused element.
  The dev tester verifies it with VoiceOver (Safari) and NVDA (Chrome); if one of them stays silent, that is a
  DESIGN follow-up, not a dev fix (Open questions).
- **Code blocks (WCAG 2.1.1).** A Теория or Задание code block whose lines overflow is a Tab stop after its
  "Копировать", `role="group"` named "Блок кода" (a quiz explanation block the same, without "Копировать";
  the quiz prompt "Код к вопросу"). The rule is README "Scrollable code" and is not restated here. The focus
  ring is inset on the `pre`, square under the header; its contrast over a classic scrollbar, in both themes,
  is recorded there. `tabindex="0"` is there for Safari, which does not make a
  scroller a Tab stop by itself, and the role and name for every browser (`lesson-environment.md` "Code
  blocks that scroll"): do not drop them as redundant. Prototype: `#state-theory`, the "Локальные модели"
  block (AC75).
- **Check bar never obscures focus (2.4.11).** The check bar is a grid row, never `position: sticky` or
  `fixed`. Each pane scrolls inside its own area above it; the environment pane scrolls as a whole, so its
  terminal minimum height never paints over the check bar row. Below `30rem` of height (400 % zoom) the
  page becomes one scrolling document and the check bar is a block after the pane. Verified over http with
  `elementFromPoint` at the centre of every rendered "Проверить" after focusing it, in every state without a
  dialog, at 375x667, 320x500 and 320x200 with "Урок" and with "Окружение" shown, and at 1280x800 with both
  panes: 0 covered, 0 outside the viewport (the #69 run: 500 checks over the 61 states, not re-run on the
  merge; the #72 run on the merge adds 29 AC13 checks at 375x667, 0 covered). In #50, with the environment
  pane's overflow forced to `visible`, 27 of 83 were covered at 375x667, so the check can fail. 640x480 was
  not measured on the prototype, which is static; growth after the focus is tested in the app
  (`apps/web/e2e/lesson.spec.ts` `E-ac13-growth` at 320x200, `E-ac13-growth-top` at 640x480 and 900x480).
- **"Открыть результаты" while the environment restarts.** It stays from the end of a run until the next run
  starts or the learner leaves the page, through a restart (`#state-after-run-starting`) and a stop
  (`#state-after-run-stopped`). The status line keeps "Пройдено: N из M".
- **Colour is never alone:** every status has an icon shape and a word; the switch suffix is words in the
  accessible name plus an icon; a lost connection is a dashed frame plus text, never opacity.
- **Terminal:** dark in both themes; focus ring outside the frame (`ring` on `background` and on `terminal`
  measured in `design/system/README.md`); the hint is tied to xterm's helper textarea with
  `aria-describedby` (the prototype ties it to the frame); xterm `screenReaderMode` follows the checkbox item
  "Режим для экранного диктора" as `lesson-environment.md` F9 "Keyboard path" says.
- **Editor frame (from #40):** dark in both page themes ([A73-8](../../flows/lesson-environment.md#A73-8)); the
  `iframe` is named "Редактор" by its `title` and described by the key hint (`aria-describedby`); the ring is
  on the frame wrapper while focus is inside the editor, by README "Editor frame focus" (ADR-0012 check 6),
  the terminal frame's ring, so the same measured contrast; the `iframe` draws no ring of its own. Inside the
  frame VS Code's own screen reader support applies (F12 keyboard path; ADR-0012 check 5).
- **Source links** open in the same tab (no `target`): the copy sets have no "opens in a new tab" text, and
  the browser's own new-tab gesture still works.

## Acceptance checks

- AC1: At 1280 px the page shows two panes with the check bar under the left one; at 1023, 768, 375 and 320
  px one pane with the switch "Урок / Окружение" and the check bar under the area; `scrollWidth` equals the
  viewport width at 320 px in every state.
- AC2: In the M0 lesson there is no "Окружение", no switch, no handle, no check bar and no Проверки tab, and
  the line "Окружение и проверки появятся в следующей версии платформы" is under the header, at 1280 and
  375 px.
- AC3: `F6`, Shift+`F6`, Ctrl+Shift+. and Ctrl+Shift+, from inside the terminal land as in the landing table
  above in every state of the States table (two-pane and one-pane), including from the split handle.
- AC4: A lesson opened with `?tab=task` after sign-in (F2.4) shows Задание; `?tab=checks` opens Проверки;
  `?tab=checks` in the M0 lesson falls back to Теория. Before #36 `?tab=quiz` falls back to Теория; from #36
  it opens Квиз on a lesson with a quiz check (the restored state, never Теория, `?tab=quiz` kept) and falls
  back to Теория (Задание without theory) on a lesson without one. The tab "Войти снова" sends back is the
  one selected when the session expired (AC17).
- AC5: Every disabled control of R1 has `aria-disabled="true"`, no `disabled` attribute, is reachable by Tab,
  does nothing on Enter, Space or click, and its reason is read as its description.
- AC6: The four live containers (from #36 five on a lesson with a quiz check, the quiz notice container
  after the F10.1 one, and, inside the Квиз panel, the quiz load status container from the start of each
  load; the two "Уведомления" ones while the course cannot be read) exist on load;
  they are empty on load, except the check status line in the nothing-to-run state, whose text is part of
  the page and not announced; their text changes only in the cases R2 and `checks.md` "Live regions" list
  (announced exactly when the page learns of a change in the lesson's run, B1-B35); two consecutive status
  texts are at least `CHECK_STATUS_TEXT_GAP_MS` apart; the Проверки tab's accessible name is "Проверки,
  идёт проверка" only while a run is known to be going (summaries 1 and 2).
- AC7: A run does not switch the tab; after it the status line reads the end text of `checks.md` "Check bar
  status line" (summary, then its notes; summary 5 in its second form when a counted check of a passed lesson
  is not passed, `#state-passed-check-closed`) and
  "Открыть результаты" moves focus to the Проверки heading, switching the area first in one-pane mode; it
  stays through an environment restart and stop until the next run, and in the nothing-to-run state it is
  there from page load.
- AC8: "К окружению" switches the area in one-pane mode and focuses the status action of the state.
- AC9: An open row shows the latest result's grader message verbatim (never an older result's) and ends
  with the counter: "Неудачных попыток: N" when the server reports no limit for the check, "Неудачных
  попыток: N из M" when it reports one. "Осталась 1 попытка" shows only with a known limit and exactly one
  counted attempt left, never with "Пройдено" or "Закрыта: не пройдено"; "лимит M:SS" only with a "Время
  вышло" word; the running time only with "Идёт". Before #37 no mentor or hint control (from #37: AC77 to
  AC87). Before #36 quiz checks are
  neither listed nor counted; from #36 the quiz check is a row of its own (AC41) and is counted in "Пройдено:
  N из M". No row shows a check kind.
- AC10: The split handle has a hit box at least 24 px wide; a click cycles 50 / 35 / 65 %; arrows move 5 %;
  Home / End go to the effective limits and a drag moves the split by the pointer's movement, stopping at
  those limits (`lesson-environment.md` F9 "Split handle"); Enter cycles; a double click does not reset;
  after a free drag the next click goes to 50 %; its tooltip opens on hover and focus and closes with Esc and
  on a press on the handle (`lesson-environment.md` A108-11).
- AC11: "Сбросить рабочую папку" opens the dialog with focus on "Отмена"; Esc returns focus to "Действия";
  "Сбросить" ends with "Окружение работает" plus "Рабочая папка сброшена" and focus on "Действия"; counters
  unchanged.
- AC12: Each status action that removes itself moves focus to "Действия", never to `body`.
- AC13: At 375x667, 320x500, 320x200 (400 % zoom), 640x480 and 1280x800, in every state and with each pane
  shown in one-pane mode, a focused "Проверить" is the element at its own centre (`elementFromPoint`) and
  inside the viewport: no pane, the check bar or another element covers it. It stays so when content of the
  shown pane above it grows after the focus (#447).
- AC14: Copy denial changes the label to "Не скопировано, выделите текст вручную"; VoiceOver and NVDA
  announce the new name with focus on the button.
- AC15: Every status, note, reason, label and accessible name in the UI is from the `ia.md` register
  (closed sets, page copy, action labels), including every #69 string (check statuses, row meta, row notes,
  status line summaries and notes, disabled reasons, budget confirmation, "Переподключиться",
  "Подробности"); the Copy table equals the app strings.
- AC16: Both themes: tokens only (no raw colour), terminal dark in both, contrast as measured in the system
  README.
- AC17: Select Проверки: the URL reads `?tab=checks` and `history.length` is unchanged; "Войти снова" carries
  it in `next` (`next=` decodes to the lesson path with `?tab=checks`); a reload reopens Проверки. The same
  for Теория (`?tab=theory`) and Задание (`?tab=task`), and from #36 for Квиз (`?tab=quiz`, also after "Пройти
  квиз" and "Открыть квиз").
- AC18: From each of Теория, Задание and Проверки (from #36 also Квиз), every control of every state keeps
  the selected tab and `?tab=`, at 1280 and 375 px, and so does Back after it; the only exceptions are
  "Открыть результаты", which selects Проверки and writes `?tab=checks`, and from #36 "Пройти квиз" and
  "Открыть квиз", which select Квиз and write `?tab=quiz`. "Войти снова" `next` carries the selected tab.
  (Run counts: Accessibility notes, "Evidence"; the prototype's quiz-state exceptions: Prototype,
  "Prototype limitations" item 1.)
- AC19: When the course cannot be read, `main` holds only "Не удалось загрузить курс" (the h1, `tabindex="-1"`)
  and "Повторить"; `<title>` "Не удалось загрузить курс" (the app; the catalog prototype that draws this
  composition keeps the course title); HTTP 200; `F6` to `main` lands on "Повторить"; no
  `aria-current` on either top-bar link; until #220 "Курс" is left out while the course id is unknown (only
  when `course.yaml` itself cannot be read; from #220 the bar has no "Курс", `ia.md` A218-3, and the course
  error is [ES8](../../flows/ia.md#ES8), [ES9](../../flows/ia.md#ES9)). "Повторить"
  puts focus on the lesson h1 with `<title>` the lesson title on success; the error h1 with `<title>` "Не
  удалось загрузить курс" on a second failure; the not-found h1 with `<title>` "Страница не найдена" when
  the course loads but the URL is a way into the not-found page. A pointer press on "Повторить" that did not
  focus it (Safari) puts focus on it before the retry ends, so a failure always moves focus from "Повторить"
  to the error heading (`ia.md` R2, "Focus when an activated control removes itself"). The closing focus move happens only while focus is still on
  "Повторить", on `body` or inside `main`, and its target is shown; otherwise focus stays where the learner
  put it and nothing is announced, because the error is unchanged on screen and a load that succeeds is page
  content ([retry focus guard](../../flows/ia.md#retry-focus-guard), `ia.md` R2). The guard
  covers the lesson h1 and error h1 moves; the not-found move keeps its statement (#95). From #220 the guard is
  judged as [RG1](../../flows/ia.md#RG1) says; app test: a Shift+Tab to the top bar before the answer keeps focus there in both
  outcomes.
- AC20: task.md `###` renders as h4 at `text-lg`, weight 600, `space-6` above; theory.md `####` the same.
  No h4 is a "Содержание" target (no `tabindex`).
- AC21, nothing to run: when the server reports the lesson "Не пройден", no counted check open and at least
  one closed (S3), or for a passed lesson for which a run would include no check (S12), "Проверить" is `aria-disabled` with "Проверки
  завершены", there is no "К окружению" even with the environment stopped, "Открыть результаты" is there
  from page load, the status line holds "Урок завершён: не пройден. Пройдено: N из M" or "Урок пройден"
  from page load without an announcement, and `F6` to "Проверка" lands on "Проверить" (`#state-closed`,
  `#state-closed-limit-unknown`, `#state-passed-paid-only`); a load that could not read the check state shows none of it until a read succeeds (B28, B29, AC113).
  From #134: with the lesson's quiz neither passed nor closed and no check left for a run (the lesson "В
  процессе", the third case of `checks.md` "Nothing to run", or a "Пройден" lesson whose quiz was added after
  completion), the reason is "Все проверки, кроме квиза, завершены" and the status line holds "Пройдено: N из
  M" with its notes (third case) or "Урок пройден. Пройдено: N из M" with its notes from page load, the rest as
  above (`#state-quiz-open-finished`, the passed lesson; the third case is tested in the app,
  `apps/web/e2e/quiz-open-reason.spec.ts` QO2); AC113, AC114, AC115 and the acc rows B2, B10, B29, B31 and B35
  read the same way (summary 7 in the third case, the quiz-open reason in both); a quiz pass or close there
  replaces the reason with "Проверки завершены", silently (AC40).
- AC22, closed row: lock icon, "Закрыта: не пройдено" and no meta; the open panel starts with "Проверка
  закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют." and keeps the
  closing message; "Проверить" never runs it again: in `#state-mixed-running` and
  `#state-passed-check-closed-running` the closed row keeps its word
  and has no time; nothing reopens it (no control, not a reset, not a restart).
- AC23, budget confirmation: opens only for a run that includes a token-spending check that is not passed;
  the singular description with one item and the plural with two or more; focus on "Отмена"; Esc and
  "Отмена" return focus to "Проверить"; "Запустить" starts the run with focus on the `aria-disabled`
  "Проверить"; the title's sum equals the items' sum; a passed token-spending check is never listed; `F6`
  does nothing while it is open; a background change closes it with focus on "Проверить", and only then is
  the status text set, at least one text gap after the close.
- AC24, result stream: the lost and failed texts as in `checks.md`; "Переподключиться" right after the
  `aria-disabled` "Проверить" ("Результат проверки ещё не получен"); pressing it shows the reconnecting
  text with focus on "Проверить"; a cycle that fails at once still gives two texts at least the text gap
  apart, the failed text and the button back, focus still on "Проверить"; no row reads "Не пройдено"
  because of a drop. What holds or fails, 401, 404, 429, 503 and the try bound: AC115.
- AC25, runner error: the row word "Сбой проверки, попытка не засчитана" with the `warning` icon,
  "Подробности" collapsed by default with the raw error; after a run that shows the row "В очереди" or
  "Идёт" and then gives the check a new runner error, a new collapsed "Подробности" (the button went at
  "В очереди" or "Идёт", and focus on it went to the row's button); after a newer runner error of a run in
  another tab, shown by the re-read when this tab becomes visible (B9), the same button collapsed again with
  focus on it kept; still expanded after a switch to the Задание tab and back; the counter unchanged, the
  bar summary "Сбой
  проверки, попытка не засчитана" (every check errored) or the note "Проверок со сбоем: N"; "Проверить"
  enabled; no "Повторить" anywhere in the check bar or the rows.
- AC26, sticky pass: a passed row whose latest result is not a pass still reads "Пройдено", with no meta,
  and its panel starts with "Проверка уже засчитана. Последний результат: не пройдено" (or "...: сбой
  проверки"); its later failures do not change the counter.
- AC27, background changes: every row of the "Background changes and focus" table above moves focus to the
  named target, never to `body`, and sets the status text it names; a focused row button stays on the same
  check's row button in B8-B14 and B19; controls of the new state are there at
  once and only the status text waits for the gap; a waiting text equal to the one shown is dropped, except
  the B9 or B10 re-set and a press of "Проверить" answered with the text shown (B31-B33), each of which empties the
  line and sets the same text one gap later. B28-B35 are tested in the app (AC113-AC115), not drawn, except B35's end state with no run followed (`#state-session-expired`).
- AC28, row time: no `role="timer"` inside any check row button; every in-row running time ("0:42 из 2:00")
  is part of the row button's name (`.check-row-time` in the prototype, a `tabular-nums` span in the app); the
  check bar and environment timers are `role="timer"` siblings of their status containers.
- AC29, headless control run: `plans/69-lesson-check.mjs` (design note §7) passes with its expected counts:
  every state at 1280 and 375 px, every control by click and by Enter from each left-pane tab, Back after
  each, the cross-page round trips, the register closure, R1 to R3, AC1 and AC13, the status text per
  transition, B8-B23 including a focused row button, and the run continuity of every run transition (last
  run: 38672 checks, 0 findings); each guard break of §7 item 10 turns it red, and so do the four added
  since: Back focus into a dialog state on the remembered button instead of "Отмена", a check bar status
  that does not wrap at 320 px, the row fallback removed, and the warning dropped from the last-attempt
  run.
- AC30, "Продолжить работу" (every release): it clears the idle warning and returns focus to the element
  that had it before focus entered "Уведомления"; with none, to the course crumb with two panes (until
  #220 "Курс"; row "course crumb landing"), to the switch tab
  "Урок" in one-pane mode with "Урок" shown, to the switch tab "Окружение" in one-pane mode with "Окружение"
  shown, and the shown pane does not change; when the return target is gone (from #36: an answer replaced
  the busy button or the options with the review), focus goes to the R2 target of its place (the result
  block or send error; "Отправить ответы" after a failed attempt or a refusal that finds the quiz open,
  which also empties the notice container), never `body`.

From #36, the quiz (`quiz.md`; each AC names its source):

- AC31, release scope (`quiz.md` "Release scope", "Empty states"): before #36 no state shows the Квиз tab,
  the quiz check row, "Пройти квиз", the quiz notice container or "Открыть квиз", and the quiz check is not
  counted; from #36 a lesson with a quiz check shows the Квиз tab last in the tab list and the quiz check
  row in Проверки and counts the quiz; a lesson without one shows neither; "Разобрать с ментором" shows in
  no state until #37 (from #37 in the closed quiz block only, AC77).
- AC32, header (F15.1, "Limit known and limit unknown", "Quiz panel, in DOM order"): the panel heading
  `h2` (`tabindex="-1"`) is the check `title`; the header reads "Нужно K из Q", then "Попытка A из M" with a
  known limit or "Попытка A" without; "Осталась 1 попытка" with the warning icon follows only with a known
  limit and exactly one attempt left, with the markup of the row meta warning; Q, K, A and M come from the
  server (K equals task.md's "нужно K верных"); there is no separate question count.
- AC33, question block (F15.2, "Question block"): questions and options in file order on every attempt and
  in the review; each `h3` "Вопрос I из Q" names its group (`role="radiogroup"` for `single`, `role="group"`
  for `multiple`) through `aria-labelledby`; `aria-describedby` lists the prompt, then for `multiple` the
  note "Засчитывается только точный набор ответов", then the message, only while each is shown; nothing is
  preselected; no `<fieldset>`; no letter prefix; every option label is at least 24 px high and wraps at 320
  px (`scrollWidth` 320).
- AC34, blocked send (F15.3, "Error summary and per-question messages", "Focus targets" rows 1-3): with an
  unanswered question "Отправить ответы" sends nothing; the error summary "Ответьте на все вопросы: осталось
  U" in the pre-send summary, in place of "Без ответа", takes focus, with one entry per unanswered question in
  question order ("Вопрос I из Q: выберите ответ" or "...: выберите хотя бы один вариант"), each a `button` in
  the link look (not a fragment link) at least 24 px tall; each unanswered question shows "Выберите ответ" or
  "Выберите хотя бы один вариант" as plain text with no role; an entry opens its question's view and focuses
  its first option without selecting it, with the heading in view; answering
  removes the message and the link and lowers U, unchecking the last box of a `multiple` question adds them
  back and raises U; with none left the summary goes and does not come back before the next blocked send;
  when the summary or a link being removed held focus, focus moves to the option just changed (also after a
  mouse press in Safari with focus on an entry), never `body`.
- AC35, send lock (F15.3, "Sending: busy button and locked answers"): with every question answered the
  summary and messages go and "Отправить ответы" becomes "Отправляем..." with a Spinner, `aria-busy="true"`
  and `aria-disabled="true"`, focused after a key press and after a mouse press (in Safari too, by script);
  every option control and every group has `aria-disabled="true"` and no `disabled`;
  a click, Space and an arrow key on an option change no answer; every option stays in the Tab order; the
  lock and the busy state end together when the server answers, before focus moves; the tab list, the
  one-pane switch, `F6` and "К окружению" stay live during the send; the header (attempt line and warning),
  the result block of the previous answer, the quiz check row and the check bar keep what they showed before
  the press (a send of attempt 3 still reads "Попытка 3 из 3" and "Осталась 1 попытка").
- AC36, Enter and implicit submission (F15 "Keyboard path"; Requirements for #36, item 9): Enter on a radio or
  a checkbox sends nothing; a radio group is one Tab stop, each checkbox its own; arrow keys in a radio group
  move and check; in the review no question holds a Tab stop except an overflowing code block.
- AC37, failed attempt (F15.4, "Focus targets" row 5): with the learner not away the result block
  (`role="group" tabindex="-1"`, named by its title, described by its lines) takes focus and is inside the
  viewport after a press on "Отправить ответы" scrolled to the bottom; it reads "Верно C из Q. Нужно K." and
  the description of the limit form ("... после прохождения или после последней попытки." known, "... после
  прохождения." unknown); the answers stay selected and editable; the header shows the next attempt; nothing
  says which question is wrong and the response carries no `correct` or `explanation` (Requirements for #36,
  item 1); the result block has no `role="alert"`.
- AC38, review (F15.5, "Question block" review bullets): after a pass, or after the failure that closes the
  quiz (with a limit unknown only when the server reports the quiz closed), the questions become static
  lists (no input), each `h3` holds "Верно" or "Неверно" with its icon, each option shows "Ваш ответ" and
  "Верный ответ" where they apply, each with its own icon shape, and "Пояснение" (`h4`) with the explanation
  follows; the result block reads "Квиз пройден" with "Верно C из Q." or "Квиз не пройден: попытки исчерпаны"
  with "Верно C из Q. Нужно K.", then "Ниже верные ответы и пояснения."; "Отправить ответы", the attempt
  line, the summary and the send error are gone; a passed quiz takes no further attempt (P5); a `multiple`
  question answered with part of the set reads "Неверно".
- AC39, lesson line ("Lesson outcome after a send"): the result block adds "Урок пройден" or "Урок завершён:
  не пройден. Пройдено: N из M" as its last line only when the lesson status the server reports with the
  answer differs from the latest one this page view read (load, an earlier send, a run end, #69's re-read);
  when the check bar already shows summary 5 or 6 for it, no lesson line appears; a closing failure never
  reads "Урок пройден".
- AC40, check bar after a quiz send ("Check bar after a quiz send", P6-P8; `checks.md` B26): no quiz send
  sets a text in the check bar status line, in any row of that table; a pass or close after a summary 7 it
  makes untrue empties the line silently and keeps "Открыть результаты" (P7); a pass or close that reaches
  S3 leaves the line empty, gives "Проверить" `aria-disabled` "Проверки завершены", shows "Открыть
  результаты" and removes "К окружению" and "Переподключиться", with nothing announced from the check bar
  (P8); with focus on "К окружению" (Задание selected) such a send moves focus to "Проверить", never
  `body`; a failed attempt that does not close the quiz leaves the line and controls unchanged; the re-read
  baseline is unchanged.
- AC41, quiz check row ("Quiz check row in Проверки"): the status word is "Ответы не отправлялись" (muted,
  dotted ring), "Не пройдено", "Пройдено" or "Закрыта: не пройдено" (lock), never "Не запускалась", "В
  очереди", "Идёт" or a timeout or error word; the meta is only "Осталась 1 попытка" (limit known, one
  attempt left); the open panel holds the counter ("Неудачных попыток: N" or "... из M"), then "Пройти квиз"
  while an attempt can be made, no closed note and no action after a pass or close; "Пройти квиз" selects
  Квиз, writes `?tab=quiz` and focuses the panel heading; with Проверки selected, the row open and focus on
  "Пройти квиз", a pass removes it and focus moves to the quiz row's own button, never `body`. "Попыток пока
  нет. Нажмите "Проверить", когда будете готовы." shows under the rows only while every `command` check row
  reads "Не запускалась" and the quiz check row "Ответы не отправлялись" (`quiz.md` "Empty states"); after
  the first quiz send the server counts (failed, passed or closed) it is gone, so it never stands under
  "Неудачных попыток: N"; a send error, which counts nothing, leaves it as it was. From #35 that text is
  F19's first empty form under the h3 "История попыток" (AC62). From #723, after the first answered send
  the history lists its record in its place (AC72); until then the empty history reads "Попыток пока нет"
  alone once the quiz has a result (`progress.md` F19, "As #713 builds F19").
- AC42, send error ("Error states", first bullet; "Focus targets" row 6): a failed send (network, server,
  timeout) with the learner not away focuses "Ответы не отправлены. Попробуйте снова.", right before
  "Отправить ответы", scrolled into view; the answers stay selected and editable; there is no "Повторить";
  a retry after a timeout the server recorded returns that result and counts no second attempt (client
  attempt id, Requirements for #36, item 6).
- AC43, refused send ("Error states", second bullet; "Check bar after a quiz send" refused rows): a send with
  a stale attempt number counts nothing and focuses a result block titled "Ответы не приняты: квиз
  изменился в другой вкладке."; with the quiz still open it follows with "Последний результат: Верно C из Q.
  Нужно K.", the new attempt line and the unsent selection kept, with no "Ответы остались выбранными" line;
  with the quiz now passed or closed the block keeps the refusal title and its warning icon, then the lines
  "Квиз пройден" or "Квиз не пройден: попытки исчерпаны", "Ниже верные ответы и пояснения." and last the
  lesson line by AC39, with no score line, and the review follows (closed drawn in
  `#state-quiz-refused-closed`; passed not drawn: the same block with "Квиз пройден" and the review of
  `#state-quiz-passed`); the check bar follows P7 or P8 by the current state and keeps its text
  and controls when it already showed summary 5 or 6; away, notice row 9, 10 or 11 instead.
- AC44, loading and load error ("Loading", "The load error", "Focus targets" rows 14-19): while the quiz is
  read the heading and the quiz load status container (empty) stay, the rest is Skeleton (`aria-hidden`), the
  panel has `aria-busy="true"`, nothing is announced and focus does not move; the load error is a
  destructive Alert "Не удалось загрузить квиз" with no role and no `tabindex`, its title an h3,
  `tabindex="-1"`, its "Повторить" `aria-describedby` the title; "Повторить" moves focus to the panel
  heading at once, focus stays there when the quiz loads, and moves to the h3 "Не удалось загрузить квиз" on
  a second failure while focus is still on the panel heading, in the panel or on `body`, the container left
  empty; otherwise focus stays and the quiz load status container gets "Не удалось загрузить квиз" once; a
  first load that fails with the panel shown (focus on the Квиз tab by click and by arrow key, on `body`,
  on the h2 after "Пройти квиз") moves no focus, the arrow keys on the tab keep working, and the container
  gets the text once after `aria-busy` is gone and no sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` after the
  Квиз panel was shown (a first load that fails at once included); a failure with the panel not shown sets
  nothing; no notice is set for a load.
- AC45, prompt code block ("Question block", second bullet; design note N2, N8): a prompt `pre` has no
  "Копировать"; it has `tabindex="0"`, `role="group"` and `aria-label="Код к вопросу"` only while its lines
  overflow (at 320 and 375 px in `#state-quiz-code`, in Chromium with classic scrollbars and in WebKit with
  overlay scrollbars; none of them at 1280 px two-pane, where it fits in both), the focus ring inset on the `pre`; a
  resize that makes a focused block fit leaves focus on it until blur; the page never scrolls sideways.
- AC46, away ("Answer while the learner is away from the Квиз panel", the "Away" table): for each place of
  the Away table (another tab selected, one-pane "Окружение", the terminal, "Действия" after `F6`, the open
  "Действия" menu, the open user menu, "Продолжить работу", the open reset dialog, the split handle, the
  budget confirmation from #37 / #39, and with the panel not shown the check bar, the top bar and `body`) an
  answered send leaves focus where it was, applies the outcome (quiz state, quiz row, check bar), ends the
  lock, and the next showing of the panel shows the outcome (result block or send error, answers kept) with
  no further focus move; with the panel shown, a send answered while focus is in the panel, on the Квиз tab,
  a breadcrumb, the check bar, the top bar with no menu open or `body` focuses the outcome and sets no
  notice; for each outcome (failed, passed, closed, send error, refusal, the S3 corner).
- AC47, quiz notice (P9, "Quiz notice (P9)" "When", "Text, per outcome", "Markup and live region"): the
  container `role="status" aria-live="polite"` exists and is empty from load, after the F2.1 and F10.1
  containers; each away answer sets exactly one notice whose title equals one row of the notice table in
  Interactions; none for a not-away answer, a 401 or a load; the notice Alert has no role, and the
  container holds no `[role="alert"]` or `[role="status"]` descendant; while it is shown "Уведомления" is a
  `region` with its hidden heading; the check bar status line gets no text.
- AC48, notice removal ("Removal", "Removed while focused"; design note N10, N12): the notice is emptied
  silently when the Квиз panel becomes shown (the tab, the switch, `?tab=quiz`, "Пройти квиз", "Открыть
  квиз", a widening to two panes), when focus or a pointer press moves into the shown panel (Tab,
  Shift+Tab, `F6`, a press on a control, a `tabindex="-1"` target or text), and at the latest when
  "Отправить ответы" starts a send, so no notice stands beside a newer result; moving focus from the
  terminal to the check bar keeps it; with focus on "Открыть квиз", a mouse press on an option or on
  "Отправить ответы" moves focus to that control (the busy button), and a press on text or a widening moves
  it to the result block or send error, checked in Chromium (focuses clicked buttons) and in Safari (does
  not); never `body`.
- AC49, "Открыть квиз" and the notice keyboard path ("Открыть квиз", "Keyboard path" of the notice): it shows
  "Урок" in one-pane mode, selects Квиз, writes `?tab=quiz`, empties the container and focuses the result
  block, or the send error after a failed send; opening Квиз by its tab empties the container and moves no
  focus; Tab reaches "Открыть квиз" after "Войти снова" and "Продолжить работу"; `F6` to "Уведомления"
  lands on "Открыть квиз" when it is the region's only control.
- AC50, a second away answer ("Announced once, never twice"): it replaces the title text in the same
  container, never adds a second notice; an equal text is emptied and set again at least one rendered frame
  later; focus on "Открыть квиз" stays there.
- AC51, live containers and modals ("The notice stays audible while a menu or dialog is open", `ia.md` R2;
  design note N13): every live container of the page has an explicit `aria-live` matching its role; with
  the user menu open, and with "Сбросить рабочую папку?" open, when an away answer arrives, the quiz notice
  container and every ancestor carry no `aria-hidden` and a screen reader announces the notice; the F2.1 and
  F10.1 containers likewise keep no `aria-hidden`; the Квиз panel holds no live container but the quiz
  load status container; with the user menu open, and with "Сбросить рабочую папку?" open, a quiz load
  failure with the panel shown sets its text and it and every ancestor carry no `aria-hidden`.
- AC52, "Действия" modal ("Open menu or modal dialog"): "Действия" is built from `ui/dropdown-menu.tsx`
  without `modal={false}`; while it is open, Tab stays inside the menu and the rest of the page is
  `aria-hidden` except the live containers, as with the user menu.
- AC53, 3.3.4 (design note N5; F15.3): no send leaves the page while a question is unanswered; every answer
  can be reviewed and changed on the page until "Отправить ответы" is pressed; nothing but that button
  sends.
- AC54, session and restore ("Error states", session bullet; "Prototype and history requirements"): a 401
  on send or load shows the F2.1 alert and never the send error (a send answered 401: AC116); "Войти снова" `next` carries `?tab=quiz`;
  the return opens Квиз with the answers chosen before (`sessionStorage`, keyed by lesson id, check id and
  attempt number), no message, no focus move; they are dropped when the attempt number differs or the quiz
  is passed or closed, and cleared after a successful send; switching tabs keeps unsent answers.
- AC55, history and load ("Prototype and history requirements", "Focus targets" last row): selecting Квиз,
  "Пройти квиз" and "Открыть квиз" replace `?tab=` with no history entry, so Back leaves the lesson page; a
  page load in any quiz state (first visit, return after a failed attempt, a pass or a close, restore after
  sign-in) moves no focus and sets no notice (a client load that fails after page load is announced by
  the quiz load status container, AC44).
- AC56, headless quiz run (design note §4, author item W2): the #70 quiz run (Chromium and WebKit) passes:
  every `#state-quiz-*` state of its time (not `#state-quiz-open-finished`, added by #698 on 2026-12-23) at
  1280x800, 375x667 and 320x640 in both themes (tab, panel content, header,
  result, quiz row, check bar, notice, live container attributes (`#quiz-load-status` included), focus, no
  sideways scroll, option labels
  at least 24 px), every rendered control clicked at 1280 and 375 px with Back and Forward after it, reload,
  `?tab=quiz` arrival and the F2 round trip, the send lock under Space and the arrow keys, the notice removal
  and "Открыть квиз" with Back; its only listed exceptions are Prototype, "Prototype limitations" items 1
  (the tab drop of "Проверить", "Перезапустить окружение", "Сбросить"), 2 (no notice after Back from a
  control inside the panel in the four notice states: the sweep expects the notice empty there) and 3
  (focus after Forward is the `data-focus-fallback` repair: the sweep asserts state and tab only).
  Every quiz UI string of the prototype matches a Copy row, and every Copy row is in the `ia.md` register.

Attempt history (#72). Each check names its release; "from #35" holds in every later release too.

- AC57, release (`ia.md` R6, "Progress by release (#72)"): before #35 the Проверки tab has no "История
  попыток" section, no history status container and no history "Повторить", `attempt` in the URL is
  ignored, and "Попыток пока нет. Нажмите "Проверить", когда будете готовы." is the tab's own empty state
  (`#state-checks-before`). From #35 the section is below the check list in every state of the Проверки
  tab (from #613 after the key block of a passed or closed bug-hunt check, AC134), and no element of it shows a
  cost. From #37 the cost elements appear (AC67); from #39 the budget
  word (AC68).
- AC58, list (from #35, F19.1): the history lists every finished attempt of this lesson and user, newest
  first, no paging and no running attempt; `#state-history` shows exactly the seven attempts of the States
  table, in that order: the six disclosure buttons' accessible names ("№ 7" to "№ 3" and "№ 1", ". " joins,
  A72-19) and the plain item's text ("№ 2", AC60; unfocused it has no accessible name), with the
  icons `warning`, `destructive`, `warning`, `destructive`, `warning`, `warning`, `success`; the `ul` is
  labelled by the h3 "История попыток"; the `section` has no accessible name; the year shows only for a
  date of another year ("28 октября 2025, 13:30", but "28 октября, 13:30" in `#state-history-first`); each
  date is a `<time>` with the ISO value. From #723 the list holds quiz attempt records too (AC72); until then it lists
  runs only, numbered among every record, so on a lesson with a quiz the first run reads "№ 2" or higher.
- AC59, summary and icon (from #35, A72-6, A72-8): every row's summary counts its panel: M the results, N
  those reading "Пройдено", the note's N the results whose word contains "попытка не засчитана"; no
  result or only runner errors read "Сбой проверки, попытка не засчитана" (`warning`); all passed
  `success`; any result that neither passed nor says "попытка не засчитана" `destructive`; otherwise
  `warning`. Checked on "№ 1" to "№ 7" against their panels, and from #37 / #39 on the cost and budget
  forms of "№ 4" and "№ 5". "Проверок со сбоем: N" never appears on an attempt row.
- AC60, plain item (from #35, A72-14): "№ 2" is an `li` with `tabindex="-1"`, no button, not reached by Tab,
  its text "№ 2. 4 ноября, 13:50. Сбой проверки, попытка не засчитана" with the `warning` icon.
- AC61, panel (from #35, F19.2, F19.3): Enter, Space or a click toggles an attempt's panel and leaves focus
  on its button; the panel lists the results in `lesson.yaml` order, then removed checks by id in `code`
  with "Этой проверки больше нет в уроке" (`#state-history-open`: "№ 3", `cost-estimate`), each with its own
  word and #69's icon, its grader message verbatim, and for a runner error "Подробности" collapsed, also after a
  switch to Задание and back with the attempt still open; a
  failure after a pass shows its own word ("№ 6": A "Не пройдено" while A's check row reads "Пройдено");
  no hint; no mentor review before #37 (from #37: AC86); a quiz result (from #723) as AC72.
- AC62, empty forms (from #35): with no finished attempt the h3 is followed by "Попыток пока нет. Нажмите
  "Проверить", когда будете готовы." (`#state-history-empty`) and no `ul`; once the first run's first row is
  in the check list (the result stream's first event after the start, `checks.md` B4-B7, or a read that finds the
  run going and gives its rows, B8, B13, B31) by "Попыток пока нет" alone (`#state-history-empty-running`) until
  the re-read after that run returns; from the press of "Проверить" until that row, the start answer and a 409
  attach included, the first form stays next to the `aria-disabled` button; the
  first form stays while "Проверить" is disabled for an environment reason or after a refused start;
  neither change is announced or moves focus.
- AC63, attempt deep link (from #35): each row 1-10 of the "Attempt deep link" table in Interactions (a quiz attempt
  record's id is row 5 until #723) shows what it says and moves focus once, on load, to the target it names, at 1280
  and 375 px (one-pane: area "Урок" in rows 1-6), each prototype state by the tester of its release (the "from #37"
  states of rows 1 and 3 by the #37 tester, the others by the #35 tester); in rows 5-10 nothing is expanded; focus is
  not moved in rows 5, 7 and 8, moves once, on load, to the check-state error h3 in row 6 (AC113), and rows 9 and 10
  follow their own rules; a background re-read and "Повторить" never apply `attempt` again; `?tab=checks` with no `attempt`
  (a "Где трудно" row, `#state-checks-weak`) selects Проверки, expands nothing and moves no focus.
- AC64, error state (from #35, R2 row "lesson attempt history"): when the history cannot be read and the
  check state can, the h3 reads "История попыток недоступна" with "Повторить", the check rows and the check
  bar work as without it; "Повторить" that loads moves focus to the h3 "История попыток"
  (`#state-history-error` -> `#state-history`), one that fails again to the h3 "История попыток
  недоступна" (`#state-history-deep-link-error` -> `#state-history-error`); a run's end in the error state
  does not re-read the history; when the check state cannot be read there is no history section.
  A pointer press on "Повторить" that did not focus it (Safari) puts focus on it before the retry ends, so a
  failure always moves focus from "Повторить" to the error heading (`ia.md` R2, "Focus when an activated control removes itself"). The closing focus move
  happens only while focus is still on "Повторить", on `body` or inside the history section, and its target is
  shown; otherwise focus stays where the learner put it and nothing is announced, because the error is
  unchanged on screen and a load that succeeds is page content ([retry focus guard](../../flows/ia.md#retry-focus-guard), `ia.md` R2).
- AC65, history status container (from #35): present and empty in every state that renders the section,
  never inserted with its text, `role="status"` with an explicit `aria-live="polite"` (`ia.md` R2); from #723 (until
  then never written: the error h3 and "Повторить" show unannounced) written exactly once per page view, with "История
  попыток недоступна", only when a re-read after a new record
  (a run's end, an answered quiz send or a visibility re-read that finds a record) fails
  while the history was empty and the Проверки panel is shown, at least `CHECK_STATUS_TEXT_GAP_MS` after
  the check bar's end text (or after the quiz notice text, when one was set); focus on the h3 stays (the same
  element); "Повторить" that loads empties it silently; it stays empty on a load in the error state.
- AC66, run end (from #35): a run's end (B19, B14, B17, B9, B10) re-reads the history in the background
  outside the error state; the new attempt appears at the top, rows keep their expanded state, focus stays,
  nothing is announced by the history; a failed re-read of a list changes nothing; B11 does not re-read; from #723 a
  run that ends while "Повторить" is pending gets one more re-read after that request loads (until then its
  attempt shows at the next run's end or page load), and the same holds for the re-read after an answered quiz
  send (AC72).
- AC67, cost (from #37): an attempt row shows "Потрачено: $N" (or "не меньше $N", "нет данных", ADR-0007
  item 11) only when the attempt holds anything that spends; an attempt of free checks only shows no cost;
  a panel item shows "Стоимость попытки: $N" only for a result that spends and reports one
  (`#state-history-cost-deep-link-4`: "Потрачено: $0.08", R1 and R2 "$0.04" each;
  `#state-history-cost-at-least-deep-link-4`: "не меньше $0.04", no line on R2;
  `#state-history-cost-no-data-deep-link-4`: "нет данных", no line on either); amounts with two decimals and
  a dot, rounded up once per figure.
- AC68, budget (from #39): a budget-spent result reads "Не пройдено: исчерпан бюджет $N" (`destructive`)
  with "Стоимость попытки: $N" in its panel, and its attempt row counts it in M and not in the note
  (`#state-history-cost-budget`: "№ 4. ... Пройдено проверок: 1 из 5. Потрачено: $2.04").
- AC69, keyboard (from #35): Tab reaches, after the last check row (or its open panel), "Повторить" in the
  error state, else each attempt's button newest first and inside an open panel its "Подробности", before
  the next attempt; Shift+Tab goes back; the plain item is skipped; `F6` lands as in the landing table in
  every #72 state of the release under test (the untagged rows of "States of the attempt history" from #35,
  the rows tagged "(from #37)" from #37, the one tagged "(from #39)" from #39, the two tagged "(from #723)"
  from #723); the deep-link focus target shows the inset `:focus-visible` ring. The full Tab and `F6` sweep of
  every #35 state is still to be run in #723.
- AC70, history copy (from #35): every string of the section and its panels is from the `ia.md` row
  "lesson, attempt history (F19; #72)", the sets "attempt summary", "cost", "check status" and, for a quiz
  result from #723, "Верно C из Q." of the set "quiz", or data
  (titles, ids, grader messages, raw errors, dates); the Copy table rows of the release under test equal
  the app strings (a row tagged "from #37" or "from #39", or that part of a row, is checked from that
  release; before it the string does not appear).
- AC71, history behaviour across states (from #35; each state from the release its row is tagged with):
  the design scripts of Accessibility notes, "Evidence", are local and not in the repository; the dev
  tester of each release asserts the same behaviour in the app, at 1280, 375 and 320 px (#713 checked the list at
  320 px only; the full 320 px sweep is still to be run in #723), in the states of
  "States of the attempt history" that release ships: the #35 tester in the untagged rows
  (`history-empty` to `history-error` and `checks-weak`), the #37 tester also in the six rows tagged
  "(from #37)" (`history-cost`, `-cost-deep-link-4` .. `-7`, `-cost-deep-link-running`,
  `-cost-at-least-deep-link-4`, `-cost-no-data-deep-link-4`), the #39 tester also in
  `history-cost-budget`, the #723 tester also in the two rows tagged "(from #723)"
  (`history-quiz`, `history-quiz-open`). In each: the selected tab, the h3 text, the empty text, the
  buttons' names, the plain item's text and the icons (AC58, AC59, AC60), the expanded row and its panel,
  focus on load (deep-link table), the history status container (Accessibility notes, F19), the `F6` cycle
  and AC13 with "Урок" shown, no horizontal scroll, and that no control changes the tab or the query except
  a tab, "Открыть результаты" and from #36 "Пройти квиз", `attempt` kept. Each of these breaks fails the app test: a deep-link focus target removed,
  from #723 a zero history text gap, a wrong row icon, the plain item without `tabindex="-1"`, "Повторить" focusing
  "Проверить", and the container written twice.
- AC72, quiz attempt record (from #723; `progress.md` A72-17, `quiz.md` "Requirements for #36"
  item 11): every answered quiz send (failed, passed or closing) adds exactly one record to the history,
  numbered "№ N" among the lesson's records by `started_at` (a running run keeps its number, so the list may
  skip it until it ends); a refused send and a repeated client attempt id add none. Its row reads "№ N", the
  date and time and "Пройдено проверок: 1 из 1" (`success`) or "... 0 из 1" (`destructive`), with no quiz
  line, no "Попытка A" and no cost (`#state-history-quiz`: "№ 9. 5 ноября, 15:22. Пройдено проверок: 0 из
  1" above "№ 7", while №8 runs). Its open panel lists one result: the quiz check's title, "Пройдено" or
  "Не пройдено" (never "Закрыта: не пройдено"), then "Верно C из Q." with C and Q of that send, never the
  sent answers, a verdict, "Нужно K.", a cost line or "Подробности" (`#state-history-quiz-open`: "Не
  пройдено", "Верно 4 из 6."). The record appears in the same render as the changed quiz check row, after
  the re-read that follows the answer, and never sets a check bar text or a run's end.

Retry feedback (#99). Each check names its release: the text load retry is FU14's (`ia.md` "Open follow-ups", FU14), the
quiz load status container #36's (`quiz.md` "Requirements for #36", item 9).

- AC73, text load "Повторить" (FU14; R2 row "lesson text load error"): "Повторить" that loads focuses the
  reloaded tab panel; one that fails again moves focus to the h2 "Не удалось загрузить текст урока"
  (`tabindex="-1"`, the Alert title), on the second and on every later failure; `<title>` unchanged in both
  outcomes (`#state-text-error-fails-again` -> `#state-text-error`). A retry that ends with its tab panel
  hidden (another tab selected, or one-pane mode showing "Окружение"), or with focus moved out of it (two
  panes, a click into the terminal; a Shift+Tab to the tab list), moves no focus. A pointer press on
  "Повторить" that did not focus it (Safari) puts focus on it before the retry ends, so a failure always moves
  focus from "Повторить" to the error heading (`ia.md` R2, "Focus when an activated control removes itself").
  The closing focus move happens only while focus is still on "Повторить", on `body` or inside the tab panel,
  and its target is shown; otherwise focus stays where the learner put it and nothing is announced, because
  the error is unchanged on screen and a load that succeeds is page content ([retry focus guard](../../flows/ia.md#retry-focus-guard),
  `ia.md` R2).
- AC74, quiz load status container (from #36; `ia.md` R2, `quiz.md` "The quiz load status container"):
  present and empty in every state that renders the Квиз panel, from the start of each load, inside
  `.quiz-intro` after the panel heading and before `.quiz-header`, never inserted with its text,
  `role="status"` with an explicit `aria-live="polite"` (`ia.md` R2), no `[role="alert"]` or
  `[role="status"]` descendant; written once per failed load, with "Не удалось загрузить квиз", only when a
  load fails with the Квиз panel shown and no focus move announces it, after `aria-busy` is gone, at least
  `CHECK_STATUS_TEXT_GAP_MS` after a check bar text set less than the gap before, and no sooner than
  `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms) after the Квиз panel and the container were mounted; a first load
  that fails at once (a stubbed response that fails without delay), started by activating the Квиз tab from
  another tab, sets the text no sooner than that age after the mount, and exactly once; the test fails if
  the delay is removed. A write still waiting is dropped when "Повторить" starts a new load or the Квиз
  panel is hidden before it, so no text arrives then. A press on "Повторить" empties it silently; a
  "Повторить" whose failure moves focus to the h3 leaves it empty; no load sets the quiz notice. The
  guard treats focus on `#panel-quiz` itself as inside the panel (`panel.contains(document.activeElement)`).
  Prototype: `#state-quiz-loading`, then `window.proto.setState("quiz-load-error")` right after the panel
  was shown, sets the text about 100 ms after the showing (measured headless at 1280 and 375 px, both from
  the Квиз tab and from the one-pane switch); the Квиз panel hidden before the write leaves it empty, and an
  arrival by URL at `#state-quiz-load-error` leaves it empty.
- AC75, Теория and Задание code blocks (#136, app side FU17; README "Scrollable code", `lesson-environment.md`
  "Code blocks that scroll"): in `#state-theory` the "Локальные модели" `pre` has `tabindex="0"`,
  `role="group"` and `aria-label="Блок кода"` at 320 and 375 px, where its lines overflow, and none of the
  three at 1280 px two-pane, where they fit; Tab from its "Копировать" reaches the `pre` at 320 px and goes
  past it at 1280 px; ArrowRight on the focused `pre` changes its `scrollLeft` (the arrow key scrolls
  smoothly: `scrollLeft` read at once is still 0, so the check waits for the scroll to settle, in the
  prototype 40 after about 800 ms); Shift+Tab returns to "Копировать"; a resize to 1280 px with focus on
  the `pre` leaves focus and the attributes on it until Tab, then all three are gone; its focus ring is
  inset (`outline-offset` -2px), corners `0 0 7px 7px`; the page never scrolls sideways (`scrollWidth`
  equals the viewport width). A Задание block takes the same rule through the same renderer; the
  prototype's Задание has no code block, so the app test checks it. Prototype: measured headless in
  Chromium with classic scrollbars (Playwright's default `--hide-scrollbars` dropped and
  `--disable-features=OverlayScrollbar,OverlayScrollbars` on macOS) and in WebKit (overlay scrollbars) at 320, 375 and
  1280 px, numbers per engine in States (`#state-theory`); headless WebKit does not scroll a focused `pre`
  with arrow keys and leaves buttons out of the Tab order by default, so the `scrollLeft` and Shift+Tab
  checks are Chromium's.
- AC76, several courses (from #220; `ia.md` A218-3, A218-7, A218-8, "Rules (#218)" rows "course crumb landing"
  and "course of each control"; `courses.md` F22): the top bar is "Академия", "Главная" and the user menu, no
  "Курс", `aria-current` on neither link; the breadcrumb reads course name / module title / lesson title,
  the lesson crumb `aria-current="page"`; the course crumb opens `/courses/<courseId>` and the module crumb
  `/courses/<courseId>#<moduleId>`, both of the URL's course; `F6` to "Урок" lands on the course crumb in
  two panes and full width, and on the switch tab "Урок" in one-pane mode, with the course crumb the next
  Tab; a 120-character course name wraps inside the crumb and the root's `scrollWidth` equals its
  `clientWidth` at 320 px and at 1280 px with 200 % zoom. Prototype, measured 2026-11-24 headless in
  Chromium (Playwright 1.64.1, a fresh context per state): all 124 states, 123 with the A218-3 bar and
  `#crumb-course` "ИИ для разработчиков" (`a#crumb-course` the only element with that id in each state, no
  duplicate id in any state), `#state-m0` with "Курс" in the bar and the crumb; `F6` landings in
  `#state-theory` at 1280, 375 and 320 px, `#state-no-workspace` at 1280 and 375 px, `#state-one-pane-env`
  at 375 and 320 px; the long name in `#state-theory`, `#state-no-workspace` and `#state-one-pane-env`
  (Урок shown) at 320x800 and 640x400 at device scale 2, light and dark: 4 lines at 320 px, 2 at 640 px,
  `nav.breadcrumb` `scrollWidth` equal to its `clientWidth`. The two #108 states (`#state-start-failed`,
  `#state-taken-over`; 2026-12-01, the same engine) the same: the A218-3 bar, `#crumb-course` "ИИ для
  разработчиков", no `aria-current` in the bar, no duplicate id.

From #37, the mentor review and the hint ladder (#71; `mentor.md` F16, F17; `ia.md` A71-1 to A71-13; each AC
names its rule). The dev tester of #37 asserts them in the `#state-mentor-*` states and, from #37, in the
rows of the #69 and #72 states tagged "from #37" (Prototype limitation 8 (d)):

- AC77, offer (A71-1): "Разобрать с ментором" shows in the open panel of a check row whose check has a
  result, is not passed and whose latest result is not a runner error, from the first failure, as the last
  item after the counter, and after the closed quiz block's result block; never in the quiz check row, never
  on "Пройдено" (also not with the sticky-pass note), "Не запускалась", "В очереди", "Идёт" or a runner error;
  once the latest result has a review block it is gone for that result, and a newer result offers it again.
- AC78, consent and cost (A71-2): no mentor control opens a dialog; each shows "до $N" next to it, $N the
  per-call budget the server reports, and lists it in its `aria-describedby` (after its reason when it is
  `aria-disabled`); the budget confirmation still opens only for a run (#69, F13.1). A review's cost adds to
  its attempt's cost and the total ("№ 4 ... Потрачено: $0.12" in `#state-mentor-history`).
- AC79, score line (A71-4): in the open panel of a rubric check row, right before the grader message,
  "Оценка S%, нужно P%", S the latest result's `score` rounded down to a whole percent, P `passScore` in
  percent; only when the result passed with S >= P or failed with S < P (`#state-mentor-rubric`: 60 / 70
  failed, 80 / 70 passed); none for a fail with S >= P (`#state-mentor-rubric-gated`) or a pass with S < P;
  never in an attempt panel. A unit test with S 0.699 and P 0.7 shows "Оценка 69%, нужно 70%".
- AC80, review block (A71-5): after a press the block takes the button's place (or its own failed form's):
  h4 "Разбор ментора" (`tabindex="-1"`) and the busy display "Ментор читает попытку" with the time; done:
  the text verbatim in `pre`, "Ментор не видел транскрипт работы с агентом" only when the reviewed attempt has
  no transcript, "Стоимость разбора: $N" when a cost is reported (money as `checks.md` "Money"); failed or
  timed out: the destructive Alert "Ментор не ответил" with "Повторить" inside it; budget spent: the Alert "Бюджет на
  разбор исчерпан" with the cost line and "Повторить" inside it, no partial text; no reply field; only the latest result's
  review is shown in the row.
- AC81, ladder (A71-6): in a check row (not the quiz's) whose check is not passed and has a result, after the review block or its
  button, or after the counter when the panel has neither (A71-6; the last case is the
  runner-error row, where A71-1 offers no review; not drawn): h4 "Подсказки", the `ol` of the four levels in order, each received level with
  its hint verbatim; then "Попросить подсказку" (nothing received) or "Следующая подсказка" (asks one level
  above the highest received; gone once "Скажи прямо" is received), then "Скелет" and "Скажи прямо" each only
  while above the level the first control asks; no control asks a level below the highest received
  (`#state-mentor-closed-direct`: no control). On a check with a known limit that is not closed every
  control that asks "Скелет" or "Скажи прямо" is `aria-disabled` with one "Откроется, когда проверка будет
  закрыта" after the row (`#state-mentor-offer`, `-hint-locked`); with no limit reported or on a closed check
  none is locked. A failed call shows "Ментор не ответил" or "Бюджет на подсказку исчерпан" after the controls
  until the next press, the controls stay and a press asks again. A newer result starts an empty ladder.
- AC82, calls and runs (A71-7): during a run that includes the check none of its mentor controls, review
  block or ladder is rendered (`#state-limit-known-running` after a press of "Проверить" in a mentor state);
  while a call runs on a check that is not closed, "Проверить" is `aria-disabled` with "Дождитесь ответа
  ментора" (after "Результат проверки ещё не получен" and "Сначала войдите снова" in R1's order, over the environment reasons) and every
  mentor control of that check is `aria-disabled` with "Дождитесь ответа ментора" (`#state-mentor-review-pending`,
  `-hint-pending`); a call on a closed check or quiz leaves "Проверить" unchanged; with no mentor key every
  mentor control carries "Ключ API для ментора не задан" from page load (`#state-mentor-key-missing`); one
  reason at a time: the key, the call, the lock. The busy time counts from the server's request time, so two
  browser tabs and a reload show the same time; the call goes on when the page is left or the session expires
  and shows pending on return; it needs no running environment and does not reset the idle timer.
- AC83, focus (A71-5, A71-6, A71-8): a review press moves focus to the h4; a hint press to the busy display
  (`role="group"`, `tabindex="-1"`, named "Ментор готовит подсказку"); at a call's end with focus on `body`
  or inside that row panel or closed quiz block and the outcome shown, focus moves to the done review's text,
  the failed or spent review's Alert title, the done hint's level item or the failed hint's Alert title
  (each `tabindex="-1"`) and nothing is written; otherwise focus stays where it is (also with the row
  collapsed or its tab not shown). "Проверить" drops "Дождитесь ответа ментора" silently. Never to `body`.
  Prototype: the press transitions of Prototype limitation 8 (a) and the `#state-` arrivals of the call ends
  land on these targets at 1280 and 375 px, and `?tab=checks` stays (measured headless in Chromium).
- AC84, refused press (A71-8, A71-13 item 3): a mentor press or a run the server refuses with 409 re-reads
  the check states as a visibility re-read does (`checks.md` B8-B11); a focused control the re-read removes
  moves focus by R2 "Focus after a background change" (`ia.md`), as the Interactions focus table's last mentor
  row says; what
  each refusal says is #37's (`mentor.md` "Not designed in #71").
- AC85, mentor status container (A71-9): one `div[role="status"][aria-live="polite"]`, visually hidden,
  inside "Проверка" right after `.check-bar-status`, present and empty from page load in every state with the
  check bar (the prototype: the 20 `#state-mentor-*` states only, A71-12), never inserted with its text, no live role
  inside it; written only at a call's end that A71-8 leaves unannounced by focus, with "Разбор готов: <check
  title>", "Подсказка готова: <check title>", "Ментор не ответил: <check title>", "Бюджет на разбор исчерпан:
  <check title>" or "Бюджет на подсказку исчерпан: <check title>", no sooner than `CHECK_STATUS_TEXT_GAP_MS`
  after the status line's or its own last text; emptied silently when a call starts. "Уведомления" never
  holds a mentor text, so it gains no landmark and no `F6` stop. The test fails if the gap is removed.
- AC86, history (A71-10, A71-11): an open attempt panel shows a done review of a result after that result's
  items in the done form (h4, text, transcript note when it applies, cost), with no control and no
  `tabindex`; a pending or failed review is not shown there; no hint in any attempt panel.
- AC87, release and structure (A71-12, R6): before #37 no state shows a mentor control, review block,
  ladder, score line, mentor reason or mentor status container; from #37 all of them. The h4 "Разбор
  ментора" and "Подсказки" are the only mentor headings (Accessibility notes, "Headings"); `ol.hint-levels`
  keeps `role="list"`; at 320 px the control pairs wrap as whole pairs (a cost moves under its Button only
  when one pair does not fit) and the page never scrolls sideways. Prototype: at 1280 px the 124 states drawn
  before #71 render the same visible text and focus as before the #71 edit and show no mentor element; the 20 `#state-mentor-*` states have `scrollWidth` equal to the
  viewport at 320, 375 and 1280 px and no duplicate `id` (measured headless in Chromium).
- AC88, agent API key note (from #170; `lesson-environment.md` F8 error states, "Agent API key note",
  A108-4): the note is the string of Copy "environment notes" with the warning icon before it, inside the
  environment status text (the `role="status"` container, so it is announced with that text, R2). When it
  shows and hides, when `GET /v1/settings` is read, and its order beside the reset note or the recreated
  note are as that bullet list in the flow says, one test per case: shown with "Окружение работает" and
  `hasAgentApiKey` false only; hidden in every other status and while the value is unknown (no read has
  answered, or the latest read failed), a read in flight keeping the previous value; read on page load and
  on each attach answered `resumed: false`; with "Рабочая папка сброшена" or the recreated note both show,
  the key note last, and at the next status change the other note goes while the key note stays as long as
  its condition holds; when the height the status bar leaves changes while the terminal is attached, as when
  the key note appears or goes (also when the read answers after the attach of a reload), the terminal
  reflows and sends its size again (A286-1). It has no action and no "Подробности". Prototype: `#state-api-key` draws the note alone (States); on a fresh load (Chromium, 1280x800 and 375x667) the status bar's accessibility tree is the
  status "Окружение работает Ключ API для агента не задан: агент в терминале работает после входа командой
  /login, в каждом уроке отдельно. Чтобы не входить, добавьте ключ в .env и перезапустите платформу.", the
  button "Действия" and the key hint paragraph, and the one-pane switch tab is named "Окружение".
- AC89, start failed and taken over (#106 shipped; `lesson-environment.md` F8 and F9 error states, A108-5):
  start failed shows "Не удалось запустить окружение." with "Повторить" and no "Подробности", the destructive
  status icon, the one-pane switch tab named "Окружение ошибка", "Проверить" `aria-disabled` "Сначала
  запустите окружение" followed by "К окружению", and both "Действия" items `aria-disabled` "Доступно, когда
  окружение работает"; "Повторить" starts the environment again (F8.1) and moves focus to "Действия". Taken
  over shows "Терминал открыт в другой вкладке." with "Открыть здесь", the muted status icon, the switch tab
  named "Окружение" (no suffix), a solid terminal frame with the cursor shown and the old output, "Проверить"
  and the "Действия" items enabled and the key hint; "Открыть здесь" takes the session back with its output,
  the status becomes "Окружение работает" and focus moves to "Действия". `F6` lands as the landing table
  says (Interactions, rows "Docker not running, image missing, start failed" and "taken over"). Prototype:
  `#state-start-failed`, `#state-taken-over`, measured as Accessibility notes "Evidence, #108" says.
- AC90, Редактор tab by release (from #40; `ia.md` R6, `lesson-environment.md` "Lesson page by release",
  [A73-6](../../flows/lesson-environment.md#A73-6)): before #40 the environment tab list holds Терминал alone and
  no state has a Редактор tab, Редактор panel or editor status container; from #40, on a lesson with the
  "Окружение" region, the list is Терминал, Редактор, and every page load opens with Терминал selected and
  nothing loaded in the Редактор panel (`#state-editor-terminal-selected`). Prototype: at 1280x800 and 375x800
  the 148 states that are not editor states (no `editor-` state name) render the same visible text and focus as
  before the #73 edit and show no Редактор tab (Chromium, headless, 2026-12-04).
- AC91, loading (from #40; F12.2, the load rule of F12 "States of the Редактор panel"): a load starts exactly
  when the load rule says, and only then; while it runs the panel is `aria-busy="true"` and shows the Spinner
  and "Загружаем редактор", the frame is in the DOM but not shown and not focusable; `aria-busy` goes when the
  load ends in any of the three ways F12.2 names. A load needs the ready signal (ADR-0012 item 2, check 8).
  Prototype: `#state-editor-loading`; in `#state-editor-terminal-selected` selecting Редактор makes the panel
  busy and selecting Терминал again removes it.
- AC92, ready (from #40; F12.3, F12.4, [A73-8](../../flows/lesson-environment.md#A73-8)): the frame shows the
  working folder, its `iframe` has the accessible name "Редактор" and the key hint as its description, its
  surface is dark in both page themes, and Tab from the tab list with Редактор selected enters it (ADR-0012
  checks 4, 5, 7). Prototype: `#state-editor-ready`; on a fresh load at 1280x800 (Chromium, headless,
  2026-12-02, no element focused) the accessibility tree has the tab "Редактор" selected, the tabpanel
  "Редактор" and in it the Iframe "Редактор" described by the key hint.
- AC93, focus ring (from #40; F12.5): the ring of README "Environment frames" shows on the frame wrapper while
  focus is inside the editor and goes when it leaves, set as README "Editor frame focus" says (ADR-0012 check
  6). Prototype: `#state-editor-focused` draws it from markup; Tab from the Редактор tab into the frame of
  `#state-editor-ready` sets `data-focus-inside` and Shift+Tab back removes it (Chromium and WebKit, headless,
  1280 and 375 px, 2026-12-02).
- AC94, the editor does not respond (from #40; F12 error states, `ia.md` R2): no ready signal within
  `EDITOR_READY_TIMEOUT_SECONDS` of any load (ADR-0012 check 8) removes the frame and shows "Редактор не
  отвечает" and "Перезагрузить редактор"; the status bar text and the one-pane switch name do not change; no
  load starts by itself until a way out of F12 error states; the editor status container is
  written and emptied as F12 error states say, one test per case there (shown, hidden, every way out); focus
  in the frame moves to "Перезагрузить редактор"; a press on it starts a load (AC91) and moves focus to the
  Редактор tab. Prototype: `#state-editor-not-responding` (Prototype limitation 14).
- AC95, environment not running (from #40; F12 "States of the Редактор panel", rows one, six and seven;
  error states): in every status of the table's first row the panel holds only "Редактор откроется, когда окружение
  запустится" and no frame; in the terminal's connection states the panel is unchanged; a restart or a reset
  removes the frame and the next load follows the load rule, after a reset with the new starter files; focus
  in the removed frame moves as `ia.md` R2 item 4 says. Prototype: `#state-editor-env-stopped`.
- AC96, session expired (from #40; F12 "States of the Редактор panel", last row, [A73-7](../../flows/lesson-environment.md#A73-7)):
  the frame is removed and the panel holds only "Редактор откроется после входа"; focus in the frame moves as
  `ia.md` R2 item 4 says. Prototype: `#state-editor-session-expired`.
- AC97, one pane (from #40; F12.1, layout A8): below 1024 px, with "Окружение" shown, the Редактор panel takes
  the area width and the frame the height the status bar leaves, at least `12rem`; the page never scrolls
  sideways (Layout and breakpoints, "Редактор panel"); the workbench itself is ADR-0012 check 11. Prototype:
  `#state-editor-one-pane`.
- AC98, the tab switch keeps the terminal (from #40; F12.1): switching between Терминал and Редактор in either
  direction keeps the terminal's session, scrollback and size: no resize is sent, to 0 x 0 or any other size,
  and the shell keeps its rows (ADR-0012 check 12). The hidden panel is out of sight and out of the
  accessibility tree, and unreachable by pointer and keyboard (F12.1). Prototype: not shown (Prototype
  limitation 13).
- AC99, the region keys leave the editor (from #40; F12.5, F12 keyboard path,
  [A73-1](../../flows/lesson-environment.md#A73-1)): from focus anywhere inside the editor, its own menus and
  widgets included, `F6`, Shift+`F6`, Ctrl+Shift+. and Ctrl+Shift+, move focus to the next or previous region
  as from the terminal, and the editor keeps its open files and cursor; code-server gets none of the four
  keys (ADR-0012 checks 1, 2). In a browser where check 1 fails, the key hint is the editor fallback of Copy
  there and only there, and VS Code's own way out leaves the frame (check 3). Prototype: not shown (Prototype
  limitation 15).
- AC100, editor input and the idle stop (from #40; F12 time limits, `ia.md` R5,
  [A73-5](../../flows/lesson-environment.md#A73-5)): a key, a paste or a pointer press inside the frame moves the
  idle window, reported at the cadence F12 time limits names; an open editor nobody touches does not, and the
  environment stops on time; the first such input on a page starts the lesson (ADR-0012 check 9). Prototype:
  not shown.
- AC101, a check sees a saved file (from #40; F12.4, [A73-4](../../flows/lesson-environment.md#A73-4)): a check
  started more than the save delay after the last key grades the file as it is on screen, and so do the
  terminal and a reload; a check started within the save delay may grade the version before it, as F12.4
  says (ADR-0012 item 3). Prototype: not shown.
- AC102, a passed lesson whose added check closed (#147 D5; from #36, or any deploy that adds a check):
  `#state-passed-check-closed` and its run `#state-passed-check-closed-running` show what their States rows
  say: status "Урок пройден. Пройдено: 1 из 2. Закрытых проверок: 1", "Проверить" enabled; the run re-runs
  the passed `command` check (S1) and the closed row keeps "Закрыта: не пройдено" with no time.
- AC103, the line for a lesson with no counted check (#147 D4, from #34): "Платформа пока не проверяет этот
  урок, поэтому он не входит в прогресс курса" under the header (`#state-no-checks`) is not focusable and not
  live, is absent in the M0 lesson (which keeps its own line), and the page has no Проверки tab and no check
  bar.

Navigation checks (#335), AC104-AC112, for [Between a navigation and its response (#335)](../../flows/ia.md#nav-335):
FU34 adds their e2e (`ia.md` "Open follow-ups"). They run in the app (production build) in the `chromium` Playwright
project, the only one CI runs; NV6's Tab start in WebKit and Firefox is FU34's. Every press, the first included, comes
after the page shown has hydrated: a `Link` pressed before it is a document load, and [NV9](../../flows/ia.md#NV9) binds
only after it. A held read is the target page's read held 3 s after its request reaches the server. The sampler: an init
script records `document.activeElement` in every animation frame, with no input but the presses the check names, from
the start (a capture-phase `click` listener for a link navigation, a capture-phase `popstate` listener for a traversal)
until 2 s after the arrival frame, and the check fails on a focus change that no rule of [NV6](../../flows/ia.md#NV6)
names; the 2 s sample NV6's window, they do not bound it. Every control a check presses during an interval is rendered
by the page shown at that moment (during a held Back, the page left). The hold window: on a correct build the page left
stays shown from the start until the arrival frame ([NV2](../../flows/ia.md#NV2)), which the held read puts more than 3
s after the start; every press "during the hold" comes within 1 s after the start, inside that window. A check that
meets a [known defect](../../flows/ia.md#nav-335-defects) says so and is expected to fail until FU34. Back is
`page.goBack()` and Forward `page.goForward()`, called where the check's previous step left focus, never with focus
inside the terminal or editor (Alt+Left and Alt+Right are browser shortcuts Playwright cannot send to the page).

- AC104, arrivals at a lesson (#335, [NV1](../../flows/ia.md#NV1), [NV2](../../flows/ia.md#NV2),
  [NV6](../../flows/ia.md#NV6), [NV7](../../flows/ia.md#NV7)): link navigations to a lesson, each by click and by Enter:
  from `/` the Card and a next-lesson link, from the catalog a lesson row and a prerequisite link; and Back to a lesson
  from `/` and from the catalog (the lesson opened by the document load that opened the check, then its "Главная" link
  or its course crumb, Back to the lesson's entry). Each with the lesson read held and with none, 10 repetitions per
  case, sampled and passed as AC20 of the #30-#335 catalog notes (`git show 5f52c87:design/pages/catalog/acceptance.md`,
  the navigation checks the #525 catalog notes do not restate); the page makes no focus move in the sampler's window.
- AC105, a tab selection during a link navigation (#335, [NV2](../../flows/ia.md#NV2)): a lesson `?tab=task`, opened by
  the document load that opened the check, the course crumb with the catalog read held, "Теория" by click during the
  hold (the hold window); the same after the skip link. Before the arrival: the panel shown, `location.href` and
  `history.length`; then whether the catalog arrives; in the case without the skip link, after the arrival, Back from
  the course crumb's entry to the lesson's, and `location.href`. Passes when NV2 holds: "Теория" shown, `location.href`
  with `?tab=theory` and `history.length` unchanged by the tab selection before the arrival, the catalog arrives, and
  after the Back `location.href` is the lesson's with `?tab=theory` (the lesson's entry kept the `?tab=` written during
  the hold; the tab that Back shows is AC111's, known defect (iii)). The case presses on the lesson during the hold,
  which the lesson stays shown for because the catalog has no loading state (catalog acceptance, "No loading state
  (#336)").
- AC106, presses during a held Back (#335, [NV9](../../flows/ia.md#NV9)): a lesson opened by a lesson row of the catalog
  (the catalog opened by the document load that opened the check), on "Задание" (`?tab=task`), whose text load fails
  (`#state-text-error`, a fixture); Back to the catalog held, and during the hold (the hold window) a click on "Теория",
  then the text error's "Повторить", which the Теория panel holds. After each press: the panel shown, `location.href`,
  `history.length`, requests to the app, `document.activeElement` and the text of the page's live containers. Passes
  when NV9 holds over these samples. The case presses on the lesson during the hold, which the lesson stays shown for
  because the catalog has no loading state (catalog acceptance, "No loading state (#336)").
- AC107, an in-page traversal across `?tab=` (#335, [NV5](../../flows/ia.md#NV5)): a lesson on "Задание" (`?tab=task`),
  opened by the document load that opened the check, the skip link, "Теория" (which rewrites the skip link's entry),
  Back to the lesson's entry. From `popstate` until 2 s later: requests, the `main` element, the tab shown,
  `document.activeElement`, the announcer's text and `history.length`, and `location.href` in the frame after
  `popstate`. Passes when NV5 holds: the same `main`, "Теория" shown, focus on its tab button, `location.href` with
  `?tab=theory` and no fragment. Then "Задание" and Forward to the skip link's entry: "Задание" still shown and
  `location.href` with `?tab=task#main`.
- AC108, a tab selected during a held Back, then Forward (#335, [NV9](../../flows/ia.md#NV9),
  [NV5](../../flows/ia.md#NV5)): a lesson opened by a lesson row of the catalog (the catalog opened by the document load
  that opened the check), on "Задание" (`?tab=task`), Back to the catalog's entry held, "Теория" by click during the
  hold (the hold window), then Forward to the lesson row's entry, also in the hold window. Sampled as AC107, and the
  catalog has not shown 5 s after the hold ends. Passes when NV9 and NV5 hold: "Теория" shown, focus on its tab button,
  `location.href` the lesson's with `?tab=theory` by the frame after `popstate`; then a reload opens "Теория", and
  "Войти снова" (an ended session in the fixture) carries `?tab=theory` in `next`. The same with a second Back instead
  of the Forward (history: the lesson `?tab=task` opened by the document load that opened the check, its course crumb,
  its catalog row, "Задание", the held Back, "Теория", Back, both presses in the hold window). The case presses on the
  lesson during the hold, which the lesson stays shown for because the catalog has no loading state (catalog
  acceptance, "No loading state (#336)").
- AC109, Back to the skip link's entry during a held Back (#335, [NV5](../../flows/ia.md#NV5)): history (1) a lesson
  `?tab=task` opened by the document load that opened the check, (2) the skip link, (3) the course crumb, (4) the
  catalog row back to the same lesson, then "Теория"; Back from (4) to (3) with the catalog read held, and during the
  hold (the hold window) Back again, to (2). Sampled as AC107, and the catalog has not shown 5 s after the hold ends.
  Then, with no read held and each step after the previous one has arrived, the walk over every entry in this order:
  Back to (1), Forward to (2), Forward to (3), Forward to (4), Back to (3), Back to (2); after each step `location.href`
  and the page shown. Passes when NV5 holds over the second Back: the tab shown and focus unchanged, `location.href` the
  lesson's with the shown URL's query (`?tab=theory`) and `#main`; and every step of the walk shows its entry's page.
  The walk's last step, Back from the catalog to (2), walks known defects (i) (an entry the skip link added) and (ii)
  (that entry's query rewritten after the skip link) and is expected to fail until FU34. The second Back is pressed on
  the lesson during the hold, which the lesson stays shown for because the catalog has no loading state (catalog
  acceptance, "No loading state (#336)").
- AC110, Back to a lesson entry rewritten after the skip link (#335, [NV3](../../flows/ia.md#NV3)): a lesson by the Card
  from `/` (opened by the document load that opened the check), the skip link, "Задание", the course crumb at least 1 s
  later, Back from the course crumb's entry to the skip link's. A marker set on `window` before the Back, and the tab shown.
  Passes when NV3 holds: the marker survives (no reload of the document), "Задание" shown. Expected to fail until FU34
  (known defects (ii) and (iii)). On today's app the course crumb, pressed at least 1 s later, finds the skip link's
  entry already restored by the router, so the Back is a client restore with no reload (the marker survives) and shows
  "Теория" under `?tab=task#main`: the check fails on "Задание" shown (iii). Where the entry still forces a reload, it
  fails on the marker instead (ii).
- AC111, Back to a lesson after a tab selection (#335, [NV3](../../flows/ia.md#NV3)): a lesson opened by the document
  load that opened the check at its URL with `?tab=task`, "Теория", the course crumb, Back to the lesson's entry: the
  tab shown and `location.href`; and `/` opened by the document load that opened the check, the Card, the other tab,
  Back to `/`'s entry, Forward to the Card's entry: the same. Passes when the tab shown is the one `?tab=` names.
  Expected to fail until FU34 (known defect (iii)).
- AC112, the idle warning on a Back (#335, [NV6](../../flows/ia.md#NV6), [NV7](../../flows/ia.md#NV7)): a lesson opened
  by a lesson row of the catalog (the catalog opened by the document load that opened the check, with no fragment), the
  idle warning shown (a short warning time in the fixture), focus on "Продолжить работу", Back to the catalog's entry.
  The arrival is a Back to the catalog as in AC20 of the #30-#335 catalog notes (`5f52c87`), bound by NV1, NV2
  and NV7, with no fragment, so by their AC21 the catalog makes no focus move. Per frame: whether the warning is in "Уведомления", whether `main` is the lesson's,
  `document.activeElement` and the announcer's text. Passes when NV6 and NV7 hold over them; focus is never the target's
  `main`.
- AC113, the check state cannot be read (#406, `checks.md` B28-B30; from #34, row 6 from #35): with the page's
  check-state read failing on load (a fault injected in the read), the page renders the check bar with an empty
  status line, "Проверить" enabled with the environment running (R1 otherwise), no "Открыть результаты" and no
  timer; the Проверки panel holds under its h2 "Проверки" one destructive Alert (States, "Not drawn (#406)") with
  the h3 "Не удалось загрузить результаты проверок" and "Повторить", no check row and no history section;
  nothing is announced on load; at 320 px the title wraps inside the Alert with `scrollWidth` 320.
  "Повторить": loads -> the rows (from #35 with the history) and focus on `#checks-heading`; fails again ->
  focus on the error h3 (a 401 is AC115 (f)); each only under the retry focus guard (block: the Проверки panel); the Alert stays
  rendered while the retry runs, and a press while its read is pending sends no second read and only puts
  focus on "Повторить". A "Повторить" read answered while a start is pending or a run is followed (summary 1
  or 2) replaces the Alert by the rows, sets and announces no status text and attaches nothing (B29). A
  visibility re-read, or the read after a start answer or a run's end, that
  succeeds replaces the Alert the same way, sets summary 1 (a run going; nothing set or announced when the line
  already holds it, after a 409 attach or a held reconnect) or summary 6 or 5 with "Проверки завершены" and
  "Открыть результаты" (nothing to run), otherwise nothing, and moves focus to `#checks-heading` when focus
  was in the Alert, and to "Проверить" when focus was on a control the read removes: "Переподключиться" (as B8,
  B9, B10), "Открыть результаты" (as B8; shown after a press answered B32 or B33) or "К окружению" (as B8, B9,
  B10); otherwise focus is not moved. Any check-state re-read that fails (visibility, after a 409, after a held reconnect; a 401 is no failure: AC115 (f))
  changes nothing on screen and announces nothing; a tab in summary 3 stays in it; a failed read after a
  refused press sets summary 4 (AC114) and one after a run's end summary 3 (AC115), and a press answered
  `environment-maintenance` or otherwise failed reads nothing; in each the Alert stays. Walk through a run: from
  this state "Проверить" starts a run (B4); during it the Alert stays and no row is drawn; the stream then
  gives up (every try failing) or the read after the end fails: "Не удалось получить результат проверки",
  "Проверить" `aria-disabled` "Результат проверки ещё не получен", "Переподключиться" after it, the Alert still
  there; after the run has ended on the server, a visibility re-read that succeeds then announces that run's end text, replaces the Alert by the rows,
  removes "Переподключиться" (focus on it moves to "Проверить"), shows "Открыть результаты" and gives
  "Проверить" back (enabled, or `aria-disabled` "Проверки завершены" when nothing is left to run). From #35,
  `?tab=checks&attempt=<any value>` in this state moves focus to the error h3 once, on load.
- AC114, a press that starts no run (#406, B31-B33): with the start answering `refused` `no-check-in-next-run`
  the page re-reads; with S3 it announces "Урок завершён: не пройден. Пройдено: N из M", and with S12 (from
  #37) "Урок пройден"; in both "Проверить" becomes `aria-disabled` "Проверки завершены" with focus still on it;
  focus on "Подробности" in an open row whose result changed moves to that row's button; "Открыть
  результаты" shows and the rows are as read; with a run going "Идёт проверка" (attach, as B8: "Открыть
  результаты", "К окружению", "Переподключиться", whichever was shown, go, and "Подробности" in an open row whose
  check the run includes goes; focus on a removed "Открыть результаты", "К окружению" or "Переподключиться" moves
  to "Проверить", on that "Подробности" to that row's button); otherwise, or with the read failing (a 401: AC115 (f)), "Сбой проверки,
  попытка не засчитана" with "Открыть результаты", "Проверить" enabled. With `start-failed`
  `environment-maintenance`: "Проверка не началась: окружение перезапускается", "Открыть результаты" shown,
  "Проверить" enabled with focus on it, the rows unchanged. With `start-failed` without a reason, and with
  `failed`: "Сбой проверки, попытка не засчитана" as before. A second press answered with the text the line
  holds (summary 4 or 8 again) empties the line and sets the text again one gap later, focus still on
  "Проверить". With the line in "Урок пройден" from a run's end ("Проверить" enabled) and the server in S12
  (from #37, after a deploy), the refused press empties the line and sets "Урок пройден" again one gap later,
  focus on the now `aria-disabled` "Проверить". Summaries 4 and 8 leave the re-read baseline
  as it was. At 320 px summary 8 wraps inside `.check-bar-status` with `scrollWidth` 320.
- AC115, result stream connections (#406, `checks.md` "Result stream connections", B12-B17, B34, B35), with a
  stream server the test controls: (a) a try whose stream sends the saved state and closes at once (200, no
  `end`) is a failed try: summary 2 stays and "Идёт проверка" never shows between tries; after
  `CHECK_STREAM_RECONNECT_ATTEMPTS` such tries summary 3 with "Переподключиться"; (b) a try whose stream stays
  open sets "Идёт проверка" no sooner than 2 s after its answer; (c) a try that delivers `end` sets the end text
  after the check-state read, and with that read failing (a 401: (f)) summary 3 with "Переподключиться" (B34); in both, focus
  on "Подробности" in an open row whose result changed moves to that row's button; (d) 429 and
  503 count as failed tries, and a later try that holds succeeds; (e) a 404 on any connection gives summary 3
  with "Переподключиться" at once, with no further try; (f) any request of the bar answered 401 (B35) shows F2's alert, and the check bar then makes no new request (one made before the 401 may still go out; its answer changes nothing). With a run followed
  (a connection; the read after a start answer, a held reconnect or the run's end; a visibility re-read in summary 3, also one answered after "Переподключиться" was pressed): summary 3, nothing set when the line holds it, no "Переподключиться". With none (the load read; the re-read after Back or Forward; a visibility re-read; the read after a refused press; the start answer; a visibility re-read answered after "Проверить" was pressed): the line unchanged, and "Проверки завершены" or "Все проверки, кроме квиза, завершены" stays where it holds; otherwise "Проверить" is `aria-disabled` "Сначала войдите снова", also with the environment starting or stopped, with no "К окружению", and focus on a removed "К окружению" moves to "Проверить" (`ia.md` R2 ["A press answered 401"](../../flows/ia.md#press-401), row B35). With the alert already shown by another part of the page before the press (an idle read answered 401), a press of "Проверить" whose own request is answered 401 (the start answer or the read after a refusal, also when another request brought the 401 first) empties the alert's title and sets the same text again at least one rendered frame later, the Alert and "Войти снова" staying the same elements and focus on either control not moved (`ia.md` R2 "A press answered 401", row B35). An alert that first appears while the press is pending is set once, and a visibility re-read with no press leaves a shown alert untouched. Focus on a removed "Переподключиться" moves to "Проверить"; apart from that and "К окружению" above it is not moved, also from a pressed "Проверить". Once the check rows and the check-state error are drawn (#424, #425): focus on "Подробности" in an open row whose result changed moves to that row's button; "Повторить" answered 401 stays, `aria-disabled` "Сначала войдите снова", with focus on it and the error staying, and a press whose own request, its check-state read, is answered 401 sets a shown alert again as above unless the line gets summary 3 then. After signing in in another tab, coming back to this one makes the check bar make no request and leaves its line and controls as they were; "Войти снова" opens the lesson on the same tab with no form; a load whose check-state read is answered 401 shows under the Проверки h2 no check row, no empty text and no check-state error (`checks.md` "A load answered 401"); (g) the first connection after "Проверить" answered 503, or closing without `end` inside 2 s,
  gives summary 2 and the automatic cycle; (h) a try with no answer is a failed try 10 s after it started; (i)
  the automatic cycle's first try starts 2 s after the drop, the manual cycle's at once; every two consecutive
  texts are at least the text gap apart.
AC116-AC125 check `ia.md` R2 ["A press answered 401"](../../flows/ia.md#press-401) (#456, rows B36-B38, "Two live
texts from one 401"; `lesson-environment.md` A456-1 to A456-5). In each, the 401 is a fault injected into the request
the check names; every other request is answered as usual unless the check says so. "F2.1 shown at the press": before
the press, the notifications mount read at page load (`GET /api/auth/get-session`, `apps/web/components/notifications.tsx`;
a request no press sends, and one that disables no control) answered by the fixture with a `null` session, the one
answer for which it shows F2.1 (a 401 there shows nothing), has put F2.1 in "Уведомления". "F2.1 first shown at the 401": no request was answered 401 before
the press. "The re-set": the Alert title emptied and the same text set again at least one rendered frame later, the
Alert and "Войти снова" the same elements as before the press (references taken before it), focus not moved for it.
The announcer log is a `MutationObserver` with timestamps on the `role="alert"` container of "Уведомления" and on the
status bar's `role="status"` container: with the re-set it shows the alert's text set twice, with F2.1 first shown at
the 401 once. Each check with a 401 runs both F2.1 cases. FU38 (#557) built the re-set and sends its report
from the check bar; a re-set clause of another row is expected to fail until that row's press sends the report: B37,
B38 and "Продолжить работу" send it since #569 (FU39 item 4; their lock and pressed-state text came with #486,
the kept connection with #570); B36 has no issue yet; each check names what else it waits for.
- AC116, a quiz send answered 401 (B36, `quiz.md` "Sending", "Session expired while answering"; from #36): Квиз
  shown, every question answered, "Отправить ответы" pressed (click, then in a second run Enter), the send answered 401.
  The busy state and the lock end as at every answer; the button reads "Отправить ответы", `aria-disabled="true"`,
  and is the same element as the busy button before the 401 (one element in the app, a reference taken at the press;
  a swapped and refocused button fails), its description "Сначала войдите снова" (a visible `p.disabled-reason` tied by `aria-describedby`), focus on it; the
  options unlocked, the answers still selected; no send error, no quiz notice, no result block, the quiz row and the
  check bar unchanged. A further click, Enter or Space on it sends no request (the request log). With focus moved to
  the terminal during the send (away), focus stays there and the panel ends the same. F2.1 shows, or the re-set runs
  when it showed at the press. Prototype: `#state-quiz-session-expired-send`.
- AC117, a restart or a reset answered 401 (B37, F11 error states, A456-4; from #486): the environment running
  with an agent API key set, `sleep 600 &` started in the terminal and a file `marker.txt` created in the working folder. (a) "Действия",
  "Перезапустить окружение", the restart answered 401: the status bar shows "Запускаем окружение" from the press;
  then F2.1 shows (or the re-set); then, no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the alert's text was set (its
  first show, or the set after the emptied title), the status text "Окружение работает", with no status action; until
  that moment the bar keeps "Запускаем окружение". Nothing was restarted: `jobs` in the same shell still lists the
  `sleep`, and the request log shows no new terminal connection. Focus is on "Действия", where the menu returned it at
  the press, and the 401 does not move it. Opening "Действия" shows both items `aria-disabled`, each described by
  "Сначала войдите снова" (`#state-actions-session-expired`); Enter on either does nothing; after a page load both are
  enabled again once a session exists. "Проверить" is enabled (no request of the bar was answered 401). (b) The same
  with "Сбросить рабочую папку", "Сбросить" in the dialog: "Создаём окружение" from the press, then as (a); focus on
  "Действия", where the dialog returned it; `marker.txt` still there. (c) The restart answered as usual and the ticket
  that opens the new session answered 401: the environment was restarted, so the bar keeps the text it shows then
  (`lesson-environment.md` A108-7); F2.1 shows, or the re-set runs; both items are `aria-disabled` "Сначала войдите
  снова" as in (a).
- AC118, the notes after a restart or reset answered 401 (A456-2; from #486): (a) with an agent API key set, after a
  reset that succeeded, the bar shows "Окружение работает" with "Рабочая папка сброшена" (`#state-reset-done`); a second reset answered 401 ends
  on "Окружение работает" without "Рабочая папка сброшена". (b) With an agent API key set, after the recreated note
  ("Рабочая папка не найдена, создано новое окружение из исходных файлов урока.", `#state-volume-recreated`), a restart answered 401 ends on
  "Окружение работает" without it. (c) With no agent API key (the key note shown, `#state-api-key`), a restart
  answered 401 ends on "Окружение работает" with the key note. In none does "Запуск идёт дольше обычного" show.
- AC119, the Терминал panel while a restart or reset is pending (A456-3; from #486): the environment running and the
  terminal attached, the restart (then in a second run the reset) held 3 s by the fixture. Per frame from the press to
  the answer: the Терминал tab panel has no `aria-busy="true"` and the cursor is not hidden by the call; the status bar
  shows the press's starting text. `echo pending` typed during the call reaches the shell and its output shows. With
  the call answered 401, and in a third run answered 409 (a run going, F11 error states), the terminal's WebSocket
  object is the same before the press and after the answer, and no new terminal connection is made. With the call
  answered as usual: F8.2 (the panel `aria-busy`, the cursor hidden) until the new session attaches, and the shell where
  `echo pending` ran has ended (the accepted cost, A456-3). The 409 and reset runs have no e2e fixture yet; #717
  covers the restart answered 401.
- AC120, the current state at the answer (A456-2, A456-3; from #486): the restart held as in AC119. (a) During the
  call the fixture drops the terminal connection and holds its reconnect: the call answered 401 ends with the status
  bar on "Соединение с терминалом потеряно. Переподключаемся...", not on "Окружение работает", and "Проверить" as in
  `#state-reconnecting`. (b) During the call another browser tab opens the same terminal: the call answered 401 ends on
  "Терминал открыт в другой вкладке." without "Открыть здесь", "Проверить" as in `#state-taken-over`. (c) The restart
  pressed while reconnecting (`#state-reconnecting`), the connection attached during the call, no agent API key: the
  call answered 401 ends on "Окружение работает" with the key note. In each the status text comes no sooner than
  `CHECK_STATUS_TEXT_GAP_MS` after the alert's text.
- AC121, a restart or reset refused because a run is going (409, F11 error states; from #486): the environment running
  with an agent API key set and the terminal attached, this page idle (no run it started or follows, so both "Действия"
  items enabled). A run is started on the same lesson elsewhere (#34 lock, `lesson-environment.md` F11 error states "A
  run this page does not know of"): the fixture sends the check start request (`startLessonCheck`, the server action in
  `apps/web/app/(app)/courses/[courseId]/lessons/[lessonId]/actions.ts`) with the learner's session from outside the
  page. No other window or tab of the lesson is opened, so no terminal is opened elsewhere and this page's terminal
  stays attached (no "Taken over", `lesson-environment.md` F9). This page is not told of that run: it makes no
  check-state read before the press, because it holds no live result stream, stays visible, so no visibility re-read
  runs (`checks.md` "Which tabs re-read"), and is not left, so no re-read after Back or Forward; both "Действия" items
  stay enabled up to the press, which comes while that run is still going. Then "Перезапустить окружение" (in a second
  run "Сбросить рабочую папку", "Сбросить" in the dialog): the check bar attaches as B7 ("Идёт проверка", both items
  `aria-disabled` "Дождитесь окончания проверки"), focus on "Действия"; the terminal's WebSocket object is the same
  before the press and after the answer; the Терминал panel is never `aria-busy` from the press to the answer; the status
  bar shows the text of the current state at the answer, "Окружение работает" here, with no reset note and no
  recreated note.
- AC122, a restart or reset whose start fails (F8 error states; every release): the call answered with a start
  failure: "Не удалось запустить окружение." with "Повторить" and no "Подробности" (`#state-start-failed`), or the
  Docker or image text of `#state-docker-down` and `#state-image-missing` for those codes; focus as F8 error states say.
  No 401 and no F2.1 is involved; the check holds today (after #570).
- AC123, a status bar action answered 401 (B38, `checks.md` B38; from #486): each action from its state, its request
  answered 401: "Повторить" from `#state-start-failed` and from `#state-docker-down` (the start), "Запустить снова"
  from `#state-stopped` (the start), "Переподключиться" from `#state-reconnect-failed` (the ticket), "Открыть здесь"
  from `#state-taken-over` and "Открыть новый сеанс" from `#state-shell-exited` (the ticket). In each: the action stays
  removed (it went at the press); F2.1 shows, or the re-set runs; then, no sooner than `CHECK_STATUS_TEXT_GAP_MS`
  after the alert's text, the status bar shows the text of the state whose action was pressed, "Подробности" included
  where that state has it (`#state-docker-down`), without the action; focus stays where it went at the press (`ia.md`
  R2 "Focus when an activated control removes itself": "Действия" while starting or connecting), not moved by the 401;
  "Проверить" has that state's reason ("Сначала запустите окружение" for the start failures and the stopped
  environment; enabled, with no reason, after the other three). After "Повторить" and "Запустить снова", "К окружению" is back right after "Проверить" (B22 removed it
  at the press) and focus is not moved to or from it. The start answered as usual and the ticket after it answered
  401: F2.1 shows, or the re-set runs; the bar keeps "Окружение работает" and "К окружению" does not come back.
- AC124, "Продолжить работу" answered 401 (F10 error states; from #486): the idle warning shown (a short warning time
  in the fixture), "Продолжить работу" pressed (click, then Enter), the activity call answered 401, and in a second run
  the activity call answered as usual and the read after it answered 401. The warning goes at the press and focus moves
  as AC30 says; F2.1 shows, or the re-set runs; nothing else changes on the page and no further focus move is made.
- AC125, the two live texts in a screen reader (`ia.md` R2 "Two live texts from one 401"; from #486; manual, results
  recorded in #738): VoiceOver with Safari and NVDA with Firefox, each with the cases: the restart answered
  401 (B37) and "Повторить" from `#state-start-failed` answered 401 (B38, an action whose activation moved focus to
  "Действия"), each once with F2.1 shown at the press and once with F2.1 first shown at the 401. Passes when, in every
  run, the alert "Сессия закончилась. Файлы в рабочей папке сохранены." is heard in full and first, and the status
  text comes after it; the announcer log shows the status text set no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the
  alert's text. A status text not spoken is recorded and accepted (it stays readable in the status bar, `F6` to
  "Окружение"); an alert not spoken or cut off fails. Not yet run; the re-set came with #557 (FU38).
- AC126, views (#517, "Views and navigation (#517)"): one question per view; "Назад" not rendered on question 1,
  "Далее" reads "К отправке" on question Q; every view change moves focus as Interactions "Views and
  navigation (#517)" says; the navigator and the review switch take one Tab stop each and answer the keys
  listed there; while sending every navigation control there is `aria-disabled="true"` and does nothing.
  At 375 and 1440 px, after a real press of "Далее", "Назад" and a navigator question button with the pane
  scrolled down first, the strip ("Отвечено D из Q", the clock) is fully in view at the top of the scrolling
  pane and the focused heading is below it, not under it (`quiz.md` "Focus on a view change").
- AC127, state kept (#517, QV4): with question 13 shown and two questions flagged, a reload, a tab return and
  a restore after sign-in show question 13 with the same flags; after an answered send a reload shows
  question 1 unflagged; no request carries a flag.
- AC128, pick line and progress (#517, QV3): a `multiple` group's `aria-describedby` lists prompt, note, pick
  line (and message when shown) in that order; the pick line never derives S from `correct`; the progress,
  score and domain bars are `aria-hidden="true"`.
- AC129, timer (#517, QV1; only once the ADR adds the limit): no limit, no clock; at 5 minutes left the quiz
  load status container is written once with "Осталось 5 минут" while the panel is shown and never
  otherwise; at zero "Время вышло: +MM:SS" with "Ответы ещё можно отправить." and the send works unchanged.
- AC130, review (#517, QV2, QV5): "Неверные: W" selected on arrival, not stored; W 0 renders no switch and
  every question as under "Все вопросы"; a correct question under "Все вопросы" shows its heading with the
  verdict and its prompt, its options and explanation in a closed "Ответ и пояснение"; "По доменам" only when
  the quiz declares `domains`, never after a failure.
- AC131, quiz-only lesson and retry (#517, `quiz.md` #36 table and "Pre-send summary"): on a lesson with no
  `workspace` (mock exam A fixture) the page has no "Окружение" region and no "Урок / Окружение" switch at any
  width, and at 1440 px the navigator sits beside the question; on a quiz-only lesson no check bar is
  rendered while Квиз is selected, and "Пройти квиз" shows in it on every other tab. While "Измените ответы
  перед новой отправкой: ..." shows, "К вопросу 1" is the default Button, "Отправить ответы" (and "Отправляем...")
  the secondary one, and "Все вопросы отвечены." has no status icon.
- AC132, a row opens by itself (#609, `checks.md` "When a row is open"): on a page load, in the first
  rendered HTML, a row whose latest result is not a pass (failed, budget spent, either timeout, format error,
  runner error, the result that closed the check ("Закрыта: не пройдено"), and "Пройдено" with a latest result that is not a pass) is open, and a row with no
  result or a passing latest result is closed; the quiz check row is open on "Не пройдено" and "Закрыта: не
  пройдено". A run whose result for a check is not a pass opens that row when the result reaches it (stream
  or read), also when the learner closed it before the run and also while the Задание tab is selected (open
  on the return to Проверки); a passing result never closes an open row; a row the learner closed after a
  result stays closed through the run's end read of that same result, a tab switch, a re-read that brings
  nothing newer (B11) and a run's start, and opens again with the next result that is not a pass. Nothing is
  announced for an opened row and focus does not move: focus on "Проверить", on another row's button or
  inside another row's panel stays. "Открыть результаты" still focuses the Проверки heading. Break test: the
  app at 72be80d (`openCheckIds` starts empty and only `toggleRow` writes it) fails the load case.

Key and explanations of a bug-hunt check (from #613; `checks.md` F39, design #734).

- AC133, gate (from #613, F39 "The gate", requirement 1): for a bug-hunt check the server does not report
  passed (a passing result, S1) or closed (S2), the page holds nothing derived from the key: no key block, no
  h3 "Ключ и пояснения: ...", no placeholder, no count, and no note in Проверки that a key will open
  (`#state-key-open`); the check-state answer for it holds no field derived from the key (no empty list, no
  count). A leak test in the manner of `decide.leak.test.ts` covers an open, a passed, a passed whose latest
  result fails and a closed check; only the last three carry the key part, and per bug only `title`,
  `explanation`, `file` and `lines` (no `category`, `id` or decoy field, requirement 3).
- AC134, placement and list (from #613, F39 "Placement", "Block, in DOM order"): the block is a `section` with
  no accessible name in the Проверки tab panel, after the check list and before "История попыток", one per
  passed or closed bug-hunt check in `lesson.yaml` order; never inside a row's open panel or an attempt panel.
  It holds the h3 "Ключ и пояснения: <check title>" and an `ol` labelled by it, one `li` per bug in the key's
  order, each: an h4 with the bug's `title`, the place line, the bug's `explanation` (both as is). The place
  line is the `file` in `code`, then ", строка <line>" when the bug has one range of one line ("snapshot/CLAUDE.md,
  строка 55", `#state-key-one-line`), else ", строки " and its ranges joined by ", ", each "<start>-<end>" or
  "<line>" for a one-line range ("transcript.md, строки 199-206, 266-276", `#state-key-passed`); plain text, not
  a link. No category, bug id, decoy or own finding shows. At 320 px a 191-character title
  (`#state-key-long-title`) and the path `snapshot/.claude/hooks/stop_import_review.py` wrap inside the pane:
  root `scrollWidth` 320.
- AC135, error forms (from #613, F39 forms, requirement 2): when the server part that reads the key did not
  answer or failed, the block shows under its h3 "Не удалось загрузить ключ и пояснения. Перезагрузите
  страницу, чтобы попробовать снова." (`#state-key-load-error`); when the key file is missing, not valid or of a
  version the server does not read, "Ключ этой проверки не удалось прочитать." (`#state-key-unreadable`).
  Neither form has "Повторить" or any control. The key part never fails the check-state read: rows, status line
  and history render as they would without it. There is no loading form: the key part comes in the same read as
  the check state.
- AC136, change rule, drawn anew (from #613, F39 "When it changes", first case): when the rows are drawn anew
  (a page load, a step change that arrives on the practice step, the first successful read after the
  check-state error, B29), the block is drawn from that read in whichever form it gives (list, load error,
  unreadable), or not at all for an open check. Nothing is announced and focus does not move.
- AC137, change rule, other successful reads (from #613, F39 second case): every other check-state read that
  succeeds (the reads of `checks.md` "When a row is open" item 3 other than B29, and a re-read that finds
  nothing new, B11) changes the block only when its key part is a list: it adds the block (the read after the
  run that passed or closed the check: from `#state-key-open` to `#state-key-passed` or `#state-key-closed`), or
  replaces the load error form, the unreadable form or an earlier list with it. A key part that is a load error
  or unreadable changes nothing: no block appears, and the form shown stays. Each change is silent and moves no
  focus.
- AC138, change rule, nothing else (from #613, F39 third case): a stream event (B18), a run's start, the row
  words "В очереди" and "Идёт", a failed read (B30, B34), a 401 (B35) and a tab switch leave the block as it is:
  through the run of `#state-key-passed-running` and at the end of a later run that fails
  (`#state-key-passed-last-failed`) the block is the same list. No read removes a block. After the check-state
  error (B28) there is no block, as there are no rows, and after a load answered 401 neither rows nor block.
- AC139, not live, no stop (from #613, F39 "Live region and focus"): the block and its descendants have no live
  region role and no `aria-live`, no focusable element and no `tabindex`; the block adds no Tab stop and no `F6`
  stop: Tab from the last check row button (or the last control of its open panel) goes to the next focusable
  element after the block, from #35 the history's first attempt button (`#state-key-passed`: `#attempt-pbh-2`).
  Its appearance and every change are silent: the status line's end text is the one announcement of the run
  that brings it, and focus stays where it was (on "Проверить", on a row button or inside a row panel). With focus
  on the Проверки tab panel, Page Down and the arrow keys scroll the pane over the block.

## Open questions

1. **Check kind in the check row:** answered (#69): hidden in v1 by Stepan's decision; the label set
   "команда", "квиз", "оценка ментора", "скрытая задача", "поиск багов" is registered in `ia.md` for the
   release that lists a second kind, whose DESIGN task decides how the row shows it.
2. **Copy denial echo** (AC14) is unverified in a real screen reader; if it fails, the options are a
   change to R2 (one more live container) or moving focus to the code block. Design decision, not dev.
   The second option is FU19's (`ia.md` "Open follow-ups"), and it must also name a block that fits,
   which under README "Scrollable code" has no name.
3. **Accessible names "Навигация", "Область" and "Разделы урока":** closed (#69): registered in `ia.md`,
   page copy "lesson, accessible names (#69)".
4. **Loading state** of the lesson text (Skeleton) is not a flow step; if #30 loads tab text separately, a
   skeleton state should be added to F7.
5. **Back focus into a dialog state:** closed (#69). proto.js now focuses the dialog's `[autofocus]`
   "Отмена" on Back to `#state-reset-dialog`, `#state-budget-dialog` and `#state-budget-dialog-one`.
6. **Check bar status at 320 px:** closed (#69). `.check-bar-status` keeps its content width, so the status
   wraps onto its own line in `#state-stream-lost`; `scrollWidth` 320 in every state (AC1).
7. **Prototype notes, no action needed for dev:** `window.proto.setState` treats an equal status text of
   another state as the B9 re-set, so the silent equal-text changes B20 and B22 after a run are shown with
   a typed `#state-` hash; Back to `#state-idle-warning` cannot refocus "Продолжить работу", because the
   live container clones it anew, so focus stays where "Продолжить работу" had put it.
8. **System pieces the attempt history composes (#72):** closed. The attempt row, the plain item and the
   attempt panel's result list are system compositions (`proto.css` "Composition: attempt row and attempt
   panel"), and the field joint is `.sr-only-inline`, which adds no space to a name from content. The
   history status container's timing (one text gap after the check bar's end text) stays page script; it
   reads the gap from `window.proto.statusTextGapMs`. A quiz result's "Верно C из Q." is a `p.text-sm` in
   the result `li` (from #723), drawn with the composition's existing spacing.
9. **Questions handed to other tasks (`ia.md` FU13, numbered FU9 before the merge with #70), still open on
   `main`:** Q4 (#69, #39, the word of a budget-spent result reported not counted; until then it is left out
   of the summary note), Q5 (#69, the tab's own empty text during the first run before #35, open for a
   lesson without a quiz; #70 answered it for a lesson with one), Q6 (#36's tester, the accepted double
   announcement of a quiz send answered during a run). Q2 and Q3 were answered at the merge with #70
   (`progress.md` A72-17) and are drawn in `#state-history-quiz` and `#state-history-quiz-open`. Q1 was
   closed by #406 (`checks.md` B28, deep link row 6, AC113). The
   meantime rules of `progress.md` apply; none blocks this page.
10. **Quiz follow-ups (#70, `ia.md` "Open follow-ups"), none blocking these notes:** FU7 (decided by #101,
    ADR-0007 rule 4; the page shows what the server reports, AC39); FU11 (explicit `aria-live` on the quiz notice container and no live role inside
    it, with #36, AC51; `ia.md` FU11 as narrowed by #108).
11. **Code block follow-ups (#136, `ia.md` "Open follow-ups"), none blocking these notes:** FU17 (the app side
    of "Scrollable code", AC75 and AC45); FU18 (keyboard scrolling of wide prose tables, `.prose .table-wrap`);
    FU19 (the keyboard way to take the text after a copy denial, Open question 2).
12. **Mentor heading level (#71).** The flows fix h4 for "Разбор ментора" and "Подсказки" (A71-5, A71-6), and a
    check row has no heading, so in Проверки and in the Квиз panel one level is skipped (Accessibility notes,
    "Headings"). The prototype keeps the h4. Removing the skip needs a heading in the check row (an h3
    around its disclosure button, the WAI-ARIA accordion pattern), a change to the #34 check row of every
    release, or a level that differs by place (h3 in a row, h4 in an attempt panel), a change to A71-5 and
    A71-6; either is a flows and system decision, not dev's. Not blocking: #37 builds the h4 as drawn until
    such a change lands.
13. **Transcript note on a quiz review (#71).** A71-5 shows "Ментор не видел транскрипт работы с агентом"
    whenever the reviewed attempt has no transcript; a quiz attempt record never has one, so the note shows
    on every quiz review (`#state-mentor-quiz-review`). Whether the quiz review should drop it is a flows
    question for #37/#38. Not blocking: the rule as written is drawn and binds until the flows change.
14. **Check stream follow-ups (#406, `ia.md` FU36), none blocking these notes:** Q1 (#408, a connection that
    held and then goes silent), Q2 (#410, summaries 1, 2 and 3 on every return for a run the server will not
    finish), Q3 (#408, #409, #410, who builds B28-B35; since #456 B35 is a row of `ia.md` R2 "A press answered
    401", and its reason came with #458 and its re-set with #557, FU38), Q4 closed by #444 (`checks.md` B35). The other rows of that
    rule have their builders: B36 #36, B37 and B38 #486, #570 and #569 (FU39). B36's press report has no issue
    yet; #456 adds no other open question here.
15. **ADR items of #517 (contract change, Stepan approves), not blocking: each piece shows only when its
    field exists.** (1) `timeLimitMinutes` on the quiz check, a server attempt `startedAt`, when a new
    attempt's clock starts after a failed one, clock skew between server and browser; (2) quiz `domains[{id,
    title}]` and per-question `domain`, per-domain counts sent only once passed or closed; (3) per-question
    `selectCount` (`multiple` only, equal to `correct.length`; absent means "all that apply"); (4) these view
    fields to the browser (none is part of the key, ADR-0009 unaffected). The prototype's values for them are
    samples.
