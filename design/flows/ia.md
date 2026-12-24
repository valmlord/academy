# Information architecture: learner journey

Issue #50 (PR #67), architect phase. "research §n" cites the #50 research notes; "the #50 design notes"
(decisions An, Dn, Pn and sections §n) cites the #50 design. Both are working notes, kept on the author's
machine and not published.

Several courses (#218, built by #220): section "Several courses (#218)" below, which says which rules
of this file it replaces from #220. Error and focus states from #220: section
[Error and focus states (#222)](#errors-222), except `courses.md` "Requirements for #220" item 9.

The signed-in frame and the lesson steps (#525): `frame-and-steps.md`, decisions A525-1 to A525-18. "From
#525" means once the dev issue that builds those pages ships; that file's "Superseded statements" lists
every statement here and in the other flow files that it replaces, and each of them carries a pointer
where it stands. In #525 text "header" is the bar earlier text calls the top bar (A525-8).

Regions, header, sidebar, rail and overlays after the reference (#764): `reference-structure.md`. It replaces
the place of R1's reason on the practice step (A764-7), the regions of R3 and R4 on the practice step (A764-10)
and the header and sidebar of the Navigation model (A764-16).

Notation: `F6` in backticks is the keyboard key; F6 without backticks is the flow "Open a lesson whose
prerequisites are not passed". R1-R7 are the interaction rules below; flows refer to them by id instead
of restating them. "The #69 design note" (`plans/69-check-panel-detail-design.md`) and Stepan's decisions
for #69 (B0, S1-S12) are working notes of #69, kept like the #50 ones; the dev requirements they name are
filed as a dev issue. The departures they approve are cited where they are stated: S7 (no "Повторить" for a
check run, Action labels), S8 (no other-tab reason, R1), S9 (the #34 requirements), S10 (no outcomes
change), S11 (a passed check that spends tokens is not re-run, `checks.md` "Run composition"), S12 (a passed
lesson for which a run would include no check has nothing to run: each counted check is passed and spends
tokens, S11, or is closed, S2; widened by #147 from "whose counted checks all spend tokens", R1).

## Vocabulary

One term per concept, in docs and in UI copy. Sources: `course/`, `docs/learning-process.md`,
`packages/lesson-schema` (research §2).

| Concept | English (docs, ids) | Russian (UI) | Note |
|---------|---------------------|--------------|------|
| course | course | курс | from #220: [A218-7](#A218-7) |
| course block (#218) | course block | - | [A218-1](#A218-1); its readable and empty forms: "Rules (#218)"; its error form: [ES1](#ES1) |
| Card course (#218) | Card course | - | [A218-2](#A218-2) |
| Card heading (#222) | Card heading | "Следующий урок"; "Все уроки, которые проверяет платформа, пройдены", "Все уроки, которые проверяет платформа, завершены" (end Card, #147) | the h2 of the Card or of the end Card, `tabindex="-1"`; a focus target of R2, [RO3](#RO3), [RO6](#RO6) and [FB5](#FB5) |
| progress error (#222) | progress error | "Прогресс недоступен" | from #220: [ES3](#ES3) |
| dashboard status container (#222) | dashboard status container | no label of its own (visually hidden) | from #220: [ES6](#ES6), [AN1](#AN1) |
| handover (#302) | handover: from an activation to its end; activation, end, press left to the browser, previous page, the dashboard's `main`, content and loading state are all defined in [Loading on arrival (#302)](#loading-302); the e2e of AC68 of the #30-#335 dashboard notes (`5f52c87`) repeats a handover, and each repeat is a "repetition" | no word of its own | never "run" (row "run"). Other senses of "activation" in `design/` are not this concept: "automatic activation" of a tab list, "an activated control" (R2), the Квиз panel's activation in `quiz.md`, and the counts of control activations in test reports. The section's "content" is not content readiness (row "visible lesson") |
| navigation interval (#335) | navigation interval: from the start of a link navigation or a traversal to its end; path, shown URL, fragment link, link navigation, press of NV5, traversal, in-page traversal, NV4 traversal, document load, start, end, arrives, page left, target page and arrival frame are all defined in [Between a navigation and its response (#335)](#nav-335) | no word of its own | not a handover (row "handover (#302)"), which keeps its own end: a handover's navigation interval ends at its arrival frame, the handover at the content; a link navigation to `/` is a handover. "Page left" and the handover's "previous page" both name the page shown at the start, each inside its own section. "Document load" is the same concept in both sections. The #302 section's fourth end reads the tab's URL ("while the tab's URL is `/`"), the #335 terms read the shown URL; the two name different pages only from a traversal's start until a `main` other than the page left's appears (term "shown URL") |
| end Card | end Card | until #220 "Все доступные уроки пройдены"; from #220 "Все уроки, которые проверяет платформа, пройдены", "Все уроки, которые проверяет платформа, завершены" (#147) | [A218-2](#A218-2) |
| next-lesson link (#218) | next-lesson link | "Следующий урок: <lesson title>" | [A218-4](#A218-4) |
| root error (#218) | root error | "Не удалось загрузить курсы" | "Rules (#218)" |
| other-courses list (#218) | other-courses list | "Другие курсы" | [A218-14](#A218-14) |
| module | module | модуль | |
| lesson | lesson | урок | never "занятие", never "класс" |
| visible lesson (#147) | visible lesson: a lesson whose own status and whose module's status are both `ready` (ADR-0009 item 5); the set the catalog lists and every counted lesson belongs to. "`ready` lesson" (of the course, "in the current tree") in older text means the same set and is not a second concept: a `ready` lesson of a `planned` module is not visible and is called neither | no word of its own: the catalog lists these lessons; "готовых" in "В курсе пока нет готовых уроков" is content readiness, true exactly when no lesson is visible | a lesson that is not visible does not exist for the learner (its URL is not found, ADR-0009 item 5); new text says "visible lesson" |
| theory | theory | теория | |
| task | task | задание | |
| working folder (the files) | working folder | рабочая папка | the files from `starter/`, kept in a volume |
| environment (the running container) | environment | окружение | decision A1 in the #50 design notes. `workspace` appears only as the `lesson.yaml` field name (and in the image name `academy-workspace` it holds); docs never call the container a "workspace" |
| check | check | проверка | |
| run (one press of "Проверить", or "Запустить" in the budget confirmation, over the checks of `checks.md` "Run composition") | run; saved as one attempt record (next row); the fields `runningAttemptId` and `latestFinishedAttempt` name runs only (`checks.md` "Baseline of a re-read") | проверка, as in "Идёт проверка" | never "запуск" in check copy; the verb "Запустить" is the dialog button (#69). The check bar and the check rows call the run "проверка"; the history and review copy calls its record "попытка" (next row) |
| attempt record (of a run or of a quiz send) | attempt: ADR-0007's attempt record (item 5 "Attempt scope"; item 5's "grading run" covers both kinds below and is not the row "run" above; these other senses of "run" in `design/flows/` are not this concept either: "First run" for a product with no progress yet (`progress.md` F18 Empty states and A72-2, `dashboard.md` Empty states, "first-run failure" in `auth.md`) and the GitHub Actions runs of `gh run list` (`progress.md` A72-1)), the record of one run or, from #36, of one answered quiz send, a **quiz attempt record** (one record holding the quiz check's one result, `progress.md` A72-17), which is never a run. Docs use this sense for "attempt" with no limit or counting word next to it: "an attempt", "attempt id", "attempt status", "attempt history", "recent attempts", "the cost of an attempt" (dashboard, learning-process §2), the F16 and F19 titles, R5; field `attemptId`; the history baseline `latestAttemptRecordId` (any kind, from #723, `progress.md` F19 Loading); not `runningAttemptId` and `latestFinishedAttempt`, which name runs only (row above). "Quiz attempt record" names a quiz send's record; "a quiz attempt" alone is the per-check sense (next row) | попытка, only in history and review copy: "История попыток", "Попыток пока нет. Нажмите "Проверить", когда будете готовы." (shown in v1 in the Проверки tab), "История попыток недоступна" (from #35, F19), "Ментор читает попытку" (D3) | one run over two checks is one record holding two check results (next row); one answered quiz send is one record holding one. A run total cost has its own label: the row "cost of one attempt record (#72)" |
| attempt (one check's result) | attempt in per-check compounds only: "attempt limit", "last attempt" / "last-attempt warning", "attempts left" / "remain" / "leaves one attempt", "counted" / "uncounted" / "failed attempt", "spends an attempt", "attempt counter", a quiz attempt (one sent quiz as one result of the quiz check, `quiz.md`; its record is a "quiz attempt record", row above); fields `attemptLimit`, `lastAttemptCount`, `failedCount`. These count one check's results (ADR-0007 `check_results` rows), never runs: `failedCount >= attemptLimit` compares counted failed results of that check | попытка, in every check-row, limit and quiz string: "Неудачных попыток: N", "Неудачных попыток: N из M", "Осталась 1 попытка", "Проверок на последней попытке: N", "..., попытка не засчитана" (three check statuses and status-line summary 4, where it says no result of the run counts), "Проверок с незасчитанной попыткой: N" (attempt summary note, #72), "Стоимость попытки: $N", "Проверка закрыта: попытки исчерпаны. ...", "Счётчики попыток не обнулятся." (reset dialog), "Попытка A из M", "Попытка A" (quiz) | the unit an attempt limit counts. Not this concept and not the run: sign-in attempts ("Слишком много попыток входа...", `auth.md`) and the reconnect tries `CHECK_STREAM_RECONNECT_ATTEMPTS` / `TERMINAL_RECONNECT_ATTEMPTS` (parameter names, no UI text). Course quotes ("Попытки и подсказки", "Попыток не больше 3.") are task.md text, rendered as written |
| attempt limit | attempt limit (one check's results, row above) | no word of its own: "из M" in the counter and "Осталась 1 попытка" (R7) | from #68 |
| closed check | closed | "Закрыта: не пройдено", "Проверка закрыта" | final: nothing reopens it (S2) |
| sign-up off (#574, #712) | sign-up off / on: off exactly on a deploy whose `ACADEMY_PUBLIC_ORIGIN` is set and not empty (the ADR-0014 deploy), on everywhere else (ADR-0008 item 1 as amended by #574, Accepted in #721; the app's `isSignUpClosed`) | no word of its own: no copy names it; sign-in just shows no "Зарегистрироваться" (`auth.md` F1.1) | never "closed" or "закрыта", which are the closed check's (row above). The app's identifier `isSignUpClosed` is code, not this text's term |
| counted and uncounted check, counted and uncounted lesson (#147) | counted: a check whose kind is in `SHIPPED_CHECK_KINDS` (ADR-0007 "Amended by #101", rule 1; v1 `command`); a visible lesson with at least one counted check (rule 8). Uncounted: a check whose kind is not shipped yet; a visible lesson with no counted check (v1: 01/06, 02/05, 05/01). In this sense docs write "counted" / "uncounted" next to its noun ("counted check", "uncounted lesson", or "a lesson with no counted check") or as the predicate of a sentence whose subject is that check or lesson ("a lesson that is not counted", "every visible lesson, counted or not"), never as a noun of its own ("the uncounted ones", "being uncounted", "none counted"). The rule is about this sense only: "counted" / "uncounted" next to "attempt", "result", "timeout" or a status variant ("an uncounted timeout", "the uncounted variant", "it went uncounted") is the per-check sense below and stays as written. "Counted result" (rule 2) and the compounds "counted attempt" / "uncounted attempt" are the per-check sense of row "attempt (one check's result)" (whether one result counts toward the attempt limit, "попытка не засчитана") and are not this concept: an uncounted lesson has no result at all, an uncounted attempt is a result of a counted check | no word of its own; the copy says what the platform does: "Платформа пока не проверяет ни один урок курса", "Все уроки, которые проверяет платформа, пройдены", "Все уроки, которые проверяет платформа, завершены", "Платформа пока не проверяет этот урок, поэтому он не входит в прогресс курса", "Платформа пока не проверяет N уроков, поэтому они не входят в прогресс модуля" (the module row caption, from #34; one of its four forms by N, all four in page copy "dashboard (F4, F18, F20, F21)") | never "готов" / "готовится", which mean content readiness (`status: ready`, "Готовится", "В курсе пока нет готовых уроков", "Уроки модуля готовятся"); never "засчитан", which counts one check's results ("попытка не засчитана") or a check's pass ("Проверка уже засчитана"). "Проверяет" names the same act as the button "Проверить": running a lesson's checks |
| runner error (the platform could not grade) | runner error | "Сбой проверки" | ADR-0007 `error`; never "ошибка проверки", because "ошибка формата" is the learner's |
| cost of one check's result | cost | "Стоимость попытки" | per check row, from that check's latest result, never a run total; from #37 / #39. A run total has its own label: the row "cost of one attempt record (#72)" |
| tokens (what a rubric or hidden-task check spends from the learner's API key) | tokens | токены, as in "Эта проверка расходует токены:" | learning-process §2 "Agent checks ... spend tokens"; only in the budget confirmation (#69) |
| quiz | quiz | квиз | |
| step (#525) | step: one page of a lesson, by content (`frame-and-steps.md` A525-1): theory step, quiz step, practice step | "Теория", "Квиз", "Практика" (step links in "Уроки модуля"; h1 prefix "Теория: ", "Квиз: ", "Практика: ") | the word "шаг" is not UI copy. "Практика" is the step that holds the task, the environment and the checks; "задание" stays the task text (the practice step's tab "Задание", and on a lesson with no practice step the quiz step's block "Задание", open on arrival, A525-17). Never "тест" for the quiz step |
| next step control (#525) | "Далее" | "Далее"; on the course's last step "Открыть курс" | moves between steps and lessons only (A525-11); the quiz's own move buttons are "Предыдущий вопрос" / "Следующий вопрос" (A525-7) |
| rail (#525) | rail | `nav` "Навигация по модулю"; its list "Уроки модуля" | lesson step pages only (A525-10); from #764 the list is the module dialog |
| sidebar (#525) | sidebar | `nav` "Меню" (also the Sheet and the header button); from #764 "Моё обучение" ("Меню" stays the Sheet) | frame pages only (A525-8); never "каталог" |
| module dialog (#764) | module dialog | named by the module title | the lessons of one module ([A764-4](reference-structure.md#A764-4)) |
| module dot (#764) | module dot | "не начат", "в процессе", "пройден" (text of the dot) | [A764-12](reference-structure.md#A764-12); not the lesson status set |
| project (#764) | project | "Проект" | a module, not a new level ([A764-11](reference-structure.md#A764-11)) |
| tool strip (#764) | tool strip | "Инструменты" | practice step ([A764-6](reference-structure.md#A764-6)) |
| output (#764) | output tab | "Вывод" | replaces the tab name "Проверки" ([A764-8](reference-structure.md#A764-8)) |
| my courses (#525) | my-courses page | "Мои курсы" | one list of every course (A525-13); until #525 the account page's section of that name (F26.3), from #525 the page only |
| colour scheme (#525) | scheme (light, dark) | the toggle "Тёмное оформление" | never "тема" (row "checks where the learner struggles") |
| course page | catalog (slug and file names kept) | no word of its own; the course name is its h1 | new docs text may say "course page"; "catalog" in older text is the same page |
| отметка (#517) | flag: the learner's own marker on a quiz question, set and cleared with "Отметить вопрос", kept in the browser with the unsent answers (`sessionStorage`, `quiz.md` QV4) and never sent or recorded | отметка; the toggle "Отметить вопрос", the state "Отмечен" / ", отмечен", the list "Отмечены: F" | never "проверка" (row "check" and row "run"); a new attempt starts with none (`quiz.md` "Which view shows") |
| quiz question | question | вопрос, only as "Вопрос I из Q" and in the quiz strings | the hint level "Вопрос" (row "hint") is another concept with the same word: it is a level name in the hint ladder in Проверки (F17, D3) and never carries a number, while the quiz word always does and shows only in the Квиз tab, so the two never stand in one panel (#70) |
| mentor | mentor | ментор | also the grader of a rubric check ("оценка ментора"); never called "агент" |
| agent | agent | агент | Claude Code (or another coding agent) the learner runs in the terminal, as in the key note "Ключ API для агента не задан: агент в терминале работает после входа командой /login..." (`/login` is the agent CLI's own command, shown as is); also the agent a hidden-task check runs on the learner's files, named only in check titles (data). Never the rubric grader (that is the mentor). Lesson type "оценка агента" keeps this meaning. Check copy names no agent: the budget confirmation names the spend, not the spender (#69) |
| mentor review | mentor review | разбор | from task.md "разбор с ментором"; the action is always "Разобрать с ментором" |
| mentor remark (#102) | mentor remark: what the mentor wrote about one attempt; today the grader message (`check_results.message`) of a passed or failed rubric check result, from F16 also a done review (`progress.md` F39, Release) | "замечание ментора"; the dashboard section h2 "Замечания ментора" | the umbrella over two kinds: the grader message of a rubric result (A71-3: grading, shown in the check row and the history panel with no label of its own) and the review ("разбор", the row above), which keeps its own word and action; so "замечание" never names an action and never replaces "разбор" or "Разбор ментора" where one review is meant. learning-process §4 "mentor remarks". A remark is never called "отзыв", "комментарий" or "оценка" (the check kind "оценка ментора" is the grading, not its text) |
| quiz review (F15.5) | quiz review | no word of its own: the verdicts, marks and "Пояснение" (set "quiz") | the answers view of a passed or closed quiz. Bare "review" names it only next to the quiz (`quiz.md`, the `.review-*` classes and the quiz items of `design/system/` and `design/pages/`); every other bare "review" is the mentor review. A sentence that names both (the closed quiz block, F15.6, holds both) writes "quiz review" and "mentor review" (#71) |
| answer key (bug-hunt, #734) | key: a bug-hunt check's `checks/bugs.yaml`; its bugs are the errors the learner looks for (task.md "ошибка"), its decoys the look-alike correct episodes (task.md "эпизод-обманка"); "explanation" is a bug's `explanation` | "Ключ и пояснения" in the key block's strings (page copy, row "lesson, key (F40; #734)") | from #613 (`checks.md` F40). "Пояснение" is one concept with the quiz's (row "quiz review"): why a right answer is right. The UI names no bug and no decoy: a bug shows as its title (data), decoys are not shown |
| hint | hint | подсказка; levels "Вопрос", "Направление", "Скелет", "Скажи прямо" | learning-process §3 |
| outcomes | outcomes | "Чему научитесь" | the schema field `outcomes` |
| prerequisites | prerequisites | "Сначала пройдите" | |
| terminal | terminal | терминал | |
| editor | editor | редактор | code-server in the environment, shown in the Редактор tab from #40 (`lesson-environment.md` F12); never "IDE" or "VS Code" in UI copy |
| lost connection | connection | соединение | "Соединение с терминалом потеряно", "Соединение с проверкой потеряно"; never "связь" |
| page region | region | "Верхняя панель", "Уведомления", "Урок", "Проверка", "Окружение"; from #525 also "Меню" (sidebar) and "Навигация по модулю" (rail) | the stops of the `F6` cycle, see Navigation model and R3 |
| attempt number (#72) | attempt number | "№ N" | the place of an attempt record among this user's attempts of this lesson, oldest = 1, by `attempts.started_at`, every attempt record numbered (runner errors and, from #36, quiz attempt records included, a running run too, so a number never changes); derived, not stored (`progress.md` F19.1, A72-10). Not "Попытка A" or "Попытка A из M", which number one check's results in the quiz header (`quiz.md`, set "quiz"); the two numbers never stand in one panel (`progress.md` A72-17) |
| summary of one attempt record (#72) | attempt summary | the set "attempt summary" below | what one record's results add up to; never the check bar's lesson count "Пройдено: N из M" (`progress.md`, "Words") |
| cost of one attempt record (#72) | attempt cost | "Потрачено: $N" (set "cost" below) | the run total for which #69's row "cost of one check's result" asks a label of its own; this row is that label; never "Стоимость попытки", which is one check's result (#69). Summed by ADR-0007 item 11 |
| total cost (#72) | total cost | "Потрачено на проверки и разборы: $N" (set "cost" below) | names what it sums: checks and mentor reviews; the terminal agent's spend is not in it (ADR-0007 item 11) |
| checks where the learner struggles (#72) | weak checks | "Где трудно" | derived from failed and closed checks (Stepan, #72 architect brief, O1); never "слабые темы" or any "темы": no source tags a topic (#72 research §1.4). Replaces the #50 strings "Слабые темы", "Слабых тем пока нет" |

### Closed status sets

Every status the UI shows comes from exactly one of these sets. A set holds base labels plus named
variants; a variant is listed here verbatim (with `N`, `M`, `$N`, `<...>` as placeholders; the quiz set, the
quiz notice in the page alert set and the page copy row "lesson, quiz" also use `A`, `C`, `I`, `K`, `Q`, `U`,
one meaning each, `quiz.md` "Placeholders"; the mentor set also `S` and `P`, [A71-4](#A71-4)) or it does not exist. "When" says which release shows it: v1
(this PR's prototypes), or the deferred design that owns it (D1-D5 in the #50 design notes).

| Set | Labels (Russian, exact) | Where | When |
|-----|-------------------------|-------|------|
| lesson status (masculine, agrees with "урок") | "Не начат", "В процессе", "Пройден", "Не пройден" | catalog rows (F5.3), dashboard (F4, F18); from #525 catalog lesson lines (F33.2), the dashboard program (F32.2) and the rail's "Уроки модуля" (A525-10), each an icon with the label as its text alternative, one shape per status, never colour alone | v1; "Не пройден" only once the server reports a lesson finished and not passed (ADR-0007 "Amended by #101", rule 4; F14, R5, assumption A9); a lesson with no counted check "Не начат" or "В процессе" (rule 8), or "Пройден" when it was passed before a deploy left it with no counted check (rule 4, sticky; R5). Until #525 the lesson page never shows a lesson status (from #525 the step pages show it in the rail's "Уроки модуля" only, never in the step header, `frame-and-steps.md` A525-10); its check bar says "Урок пройден" (or its second form "Урок пройден. Пройдено: N из M", #147) or "Урок завершён: не пройден. Пройдено: N из M" from the same server status, and so does the quiz result block after a send that changes it (`quiz.md`, "Lesson outcome after a send") |
| module status (masculine, agrees with "модуль") | "Доступен", "Готовится" | catalog module list (F5.1), dashboard module rows (F18.2) | v1. "Доступен": has `ready` lessons; "Готовится": `planned`, or `ready` with no `ready` lesson. Content status only, counted or not, the same word on both pages (#147). On the dashboard a row with one or more counted lessons shows "N из M уроков" and no status, and from #34 ends with the module row caption when its module has visible lessons with no counted check (page copy "dashboard (F4, F18, F20, F21)", `progress.md` "Module row caption (#308)"); "Доступен" shows there only for a module with visible lessons and no counted lesson, with no count, no bar and no caption (`progress.md` F18.2). From #525 the set is shown nowhere: a module with visible lessons shows them, one with none reads "Уроки модуля готовятся" (page copy), on the course page and in the dashboard program (`frame-and-steps.md` A525-14, A525-15) |
| lesson type | "теория", "квиз", "артефакт", "оценка агента", "поиск багов", "проект" | lesson header (F7.1), dashboard card (F4.1), catalog rows (F5.3) | v1; the schema `type` values. From #525 shown nowhere (`frame-and-steps.md` A525-16) |
| check status (one check; neuter "пройдено" as in task.md) | base: "Не запускалась", "В очереди", "Идёт", "Пройдено", "Не пройдено", "Время вышло", "Ошибка формата, попытка не засчитана", "Сбой проверки, попытка не засчитана", "Закрыта: не пройдено"; variants: "Время вышло, попытка не засчитана", "Не пройдено: исчерпан бюджет $N" | check rows in Проверки (F13.3, F14.3), quiz check row (F15: only "Пройдено", "Не пройдено", "Закрыта: не пройдено"; `quiz.md`), attempt history panels (F19.2; a quiz result only "Пройдено" or "Не пройдено", `progress.md` A72-17), dashboard "Замечания ментора" rows (F39.2, from the F39 dev issue; only "Пройдено" or "Не пройдено", by the history panel's mapping), "Где трудно" rows (F18.4), "Закрыта: не пройдено" only | v1 (#34 with the ADR-0007 amendment); the budget variant from #39. The table in `checks.md` maps each to its token, icon, counting and release. "Не удалось запустить проверку" (#50) is replaced by "Сбой проверки, попытка не засчитана" (#69) |
| check row meta (collapsed row, after the status word) | running timer "M:SS из M:SS"; "лимит M:SS"; "Осталась 1 попытка" | collapsed check row (F13.3, F14.1) | v1 the timer and "лимит M:SS"; "Осталась 1 попытка" only with a known limit (R7, from #68). Each item only next to the status words of `checks.md` "Row meta by status word": the timer only with "Идёт", "лимит M:SS" only with the two "Время вышло" words, "Осталась 1 попытка" never with "Пройдено" or "Закрыта: не пройдено" |
| check row note (open row panel, in this order) | "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют.", "Проверка уже засчитана. Последний результат: не пройдено", "Проверка уже засчитана. Последний результат: сбой проверки", "Стоимость попытки: $N", "Неудачных попыток: N", "Неудачных попыток: N из M" | open check row (F13.5, F14.3), "Где трудно" rows (F18.4), "Неудачных попыток: N" and "Неудачных попыток: N из M" only | v1 except "Стоимость попытки: $N" (from #37 / #39) and "из M" (R7, from #68). Which note shows with which status word: `checks.md` "Open panel by status word". In the sticky-pass note "не пройдено" is a group word for every latest result that is not a pass and not a runner error (failed, budget spent, timeout counted or not, format error); "сбой проверки" is the runner error |
| check bar status line (summary, then notes joined with ". ") | summaries: "Идёт проверка", "Соединение с проверкой потеряно. Переподключаемся...", "Не удалось получить результат проверки", "Сбой проверки, попытка не засчитана", "Урок пройден", "Урок пройден. Пройдено: N из M" (a passed lesson with a counted check that is not passed, #147), "Урок завершён: не пройден. Пройдено: N из M", "Пройдено: N из M", "Проверка не началась: окружение перезапускается" (summary 8: a press of "Проверить" answered that a restart or reset of the environment is under way, #406); notes only after the summary "Пройдено: N из M" and after "Урок пройден. Пройдено: N из M", never after summary 6: "Закрытых проверок: N", "Осталась 1 попытка", "Проверок на последней попытке: N", "Проверок со сбоем: N" | check bar (F13, F14); only on a lesson with a counted check (`checks.md` "A lesson with no counted check"); empty on load except in the nothing-to-run state (S3, S12, or the third case, a lesson "В процессе" whose quiz is its one open counted check, which holds summary 7; `checks.md` "Nothing to run"), and emptied silently by a quiz send that makes its text untrue or leaves nothing to run (`quiz.md`, P7, P8) | v1; the two last-attempt notes only with a known limit (R7). Composition and order: `checks.md` "Check bar status line" |
| disabled reason (R1 description, never a status line) | "Окружение запускается, проверка станет доступна после запуска", "Сначала запустите окружение", "Дождитесь окончания проверки", "Результат проверки ещё не получен", "Проверки завершены", "Все проверки, кроме квиза, завершены", "Сначала войдите снова", "Доступно, когда окружение работает", "Откроется, когда проверка будет закрыта", "Ключ API для ментора не задан", "Дождитесь ответа ментора" | "Проверить" (F13, F14), "Повторить" of the check-state error (F13), "Действия" items (F11), "Отправить ответы" (F15, from #36; only "Сначала войдите снова", #456), mentor controls (F16, F17); the mentor reasons: [A71-6](#A71-6), [A71-7](#A71-7) | v1 except the last three (from #37); "Сначала войдите снова" (#444, #456) is in the app on "Проверить" (#560), "Повторить" of the check-state error (#499) and "Отправить ответы" (#36) and the "Действия" items (#486); "Все проверки, кроме квиза, завершены" (#134) is in the app on "Проверить" (#640). "Проверка уже идёт в другой вкладке" (#50) is dropped: the UI cannot tell another tab's run from its own after a reload (#69) |
| check kind (hidden in v1; registered for later) | "команда", "квиз", "оценка ментора", "скрытая задача", "поиск багов" (`command`, `quiz`, `rubric`, `hidden-task`, `bug-hunt`) | check row, after the title | not shown in any release designed so far; showing it is its own DESIGN task once a lesson lists a second kind (#36 or #37), `checks.md` "Check kind" |
| environment status (status bar) | base: "Создаём окружение", "Запускаем окружение", "Окружение работает", "Окружение остановлено. Файлы в рабочей папке сохранены. Запущенные процессы завершены."; variants: "Окружение остановлено: превышен лимит памяти. Файлы сохранены.", "Docker не запущен. Запустите Docker Desktop и нажмите "Повторить".", "Нет образа окружения academy-workspace. Соберите его (см. README) и нажмите "Повторить".", "Нет доступа к этому окружению.", "Не удалось запустить окружение."; appended notes: "Запуск идёт дольше обычного", "Рабочая папка сброшена", "Рабочая папка не найдена, создано новое окружение из исходных файлов урока.", "Ключ API для агента не задан: агент в терминале работает после входа командой /login, в каждом уроке отдельно. Чтобы не входить, добавьте ключ в .env и перезапустите платформу." (from #170, `lesson-environment.md` [A108-4](lesson-environment.md#A108-4)) | environment status bar (F8, F10, F11) | v1 |
| terminal connection (status bar) | "Соединение с терминалом потеряно. Переподключаемся...", "Не удалось переподключиться", "Терминал открыт в другой вкладке.", "Сеанс терминала завершён" | environment status bar (F9) | v1 |
| one-pane switch suffix | "остановлено", "ошибка" (appended to the accessible name of the tab "Окружение") | the switch "Урок / Окружение" (A8) | v1 |
| page alert (region "Уведомления") | "Сессия закончилась. Файлы в рабочей папке сохранены.", "Окружение остановится через N мин без активности. Файлы сохранятся."; from #525 the idle stop line "Окружение остановлено. Файлы в рабочей папке сохранены." with "Открыть практику" (theory and quiz steps only, in the idle warning's place after the stop, `frame-and-steps.md` F36 time limits); quiz notice (P9, from #36), exactly these and no other combination (`quiz.md`, "Quiz notice (P9)", rows 1-11): "Ответы квиза проверены. Верно C из Q. Нужно K.", "Ответы квиза проверены. Верно C из Q. Нужно K. Осталась 1 попытка.", "Квиз пройден.", "Квиз пройден. Урок пройден.", "Квиз пройден. Урок завершён: не пройден. Пройдено: N из M.", "Квиз не пройден: попытки исчерпаны.", "Квиз не пройден: попытки исчерпаны. Урок завершён: не пройден. Пройдено: N из M.", "Ответы квиза не отправлены. Попробуйте снова.", "Ответы квиза не приняты: квиз изменился в другой вкладке." | every page with the top bar (F2.1), lesson (F10.1; the quiz notice, F15) | v1; the quiz notice D2, after #36 |
| quiz (D2; designed in #70) | "Нужно K из Q", "Попытка A из M", "Попытка A" (limit unknown, R7), "Верно C из Q. Нужно K.", "Верно C из Q.", "Квиз пройден", "Квиз не пройден: попытки исчерпаны", "Ответы не отправлялись" (quiz check row, in place of "Не запускалась"), question verdicts "Верно" / "Неверно" and option marks "Ваш ответ" / "Верный ответ" (quiz review), "Ответьте на все вопросы: осталось U", "Ответы не отправлены. Попробуйте снова.", "Не удалось загрузить квиз" (the load error's title, an h3 under the panel heading, R2 page-level retry table; also the one text of the quiz load status container, R2), refusal result block (a send refused because the quiz changed in another browser tab): title "Ответы не приняты: квиз изменился в другой вкладке." and, while the quiz is open, "Последний результат: Верно C из Q. Нужно K." | Квиз tab (F15); from #723 "Верно C из Q." alone also in an open attempt of the history (F19.2, a quiz result, `progress.md` A72-17); the quiz check row in Проверки, which otherwise uses the check status set ("Пройдено", "Не пройдено", "Закрыта: не пройдено"), the check row meta set ("Осталась 1 попытка", also in the quiz header) and the check row note set ("Неудачных попыток: N", "Неудачных попыток: N из M") | D2, after #36; "из M" and "Осталась 1 попытка" only with a known limit (R7, from #68); from #764 the attempt number, "Осталась 1 попытка" and the closed words in exam mode only (reference-structure.md A764-17). Q, K, C, A and M come from the server (`quiz.md`, Stepan's decision P2); the letters: `quiz.md` "Placeholders". "Нужно N%", "Результат: N%. Нужно N%." and "Несколько вариантов" (#50) are replaced (#70) |
| mentor (D3) | mentor controls ([A71-2](#A71-2)): the button description "до $N"; busy display ([A71-7](#A71-7)): "Ментор читает попытку" (review), "Ментор готовит подсказку" (hint); review block: h4 "Разбор ментора", "Ментор не видел транскрипт работы с агентом", "Стоимость разбора: $N", "Ментор не ответил", "Бюджет на разбор исчерпан"; hint ladder: h4 "Подсказки", the level names (vocabulary, "hint"), "Ментор не ответил", "Бюджет на подсказку исчерпан"; score line "Оценка S%, нужно P%"; mentor status container: "Разбор готов: <check title>", "Подсказка готова: <check title>", "Ментор не ответил: <check title>", "Бюджет на разбор исчерпан: <check title>", "Бюджет на подсказку исчерпан: <check title>" | [A71-2](#A71-2), [A71-4](#A71-4) to [A71-10](#A71-10) (F16, F17) | from #37 ([A71-12](#A71-12)) |
| budget confirmation (AlertDialog) | title "Потратить до $N с вашего ключа API?"; description "Эта проверка расходует токены:" (one listed check) or "Эти проверки расходуют токены:" (two or more); list item "<check title>: до $N"; buttons "Отмена", "Запустить" | budget confirmation (F13.1) | from #37 / #39; lists only checks the run includes, never a passed one (S11). "Проверка с агентом потратит до $N" (#50) is replaced (#69) |
| editor (Редактор tab panel; designed in #73) | "Загружаем редактор", "Редактор не отвечает", "Редактор откроется, когда окружение запустится", "Редактор откроется после входа" | Редактор tab panel (F12, "States of the Редактор panel") | from #40 |
| attempt summary (one attempt record, #72) | summaries, the first that matches: "Идёт проверка" (status `running`; #69's run word, check bar summary 1), "Сбой проверки, попытка не засчитана" (the attempt has no check result, or every result is a runner error, as the check bar's summary 4 in `checks.md`, #69), "Пройдено проверок: N из M" (otherwise; M results in this attempt, N of them with the word "Пройдено"); one note after "Пройдено проверок: N из M" only, joined with ". ": "Проверок с незасчитанной попыткой: N" (N is the count K, at least 1: the results of this attempt whose own word, set "check status", contains "попытка не засчитана": "Время вышло, попытка не засчитана", "Ошибка формата, попытка не засчитана", "Сбой проверки, попытка не засчитана"; no other result, whatever its counting flag, so K always equals the number of such words in the attempt's panel). #69's "Проверок со сбоем: N" is not an attempt-row note (a runner error is one of the K). Each result kind and how it enters: `progress.md` A72-6; icon of each form: A72-8 | "Последние попытки" rows (F18.3), "История попыток" rows and plain items (F19.1) | from #35 (`progress.md`, A72-6). "Идёт проверка" shows only on the dashboard, with the `running` ring held still (the dashboard row is a snapshot): the history lists finished attempts (A72-9) |
| cost (#72) | attempt: "Потрачено: $N", "Потрачено: не меньше $N", "Потрачено: нет данных"; total: "Потрачено на проверки и разборы: $N", "Потрачено на проверки и разборы: не меньше $N", "Потрачено на проверки и разборы: нет данных" | attempt rows (F18.3, F19.1, only for an attempt that can spend), dashboard total (F18.5) | from #37 (Stepan, #72 architect brief, O3). Which variant: ADR-0007 item 11 ("Known or at least"); money format as `checks.md` "Money" (two decimals, a dot, rounded up) |

### Page copy

Messages, headings and notes that are not statuses, by page. The same closure holds: a flow quotes UI
text only from this list or from the two tables above and below. Quotes of course files (task.md, such as
"скелет" or "Сброс урока или рабочей папки счётчик не обнуляет") are sources, not UI text.

| Page | Copy (Russian, exact) |
|------|----------------------|
| sign-in (F1, F3) | "Вход" (`<title>` and h1), field labels "Почта" and "Пароль", "Входим..." (busy label of "Войти"), "Неверная почта или пароль", "Не удалось связаться с сервером. Проверьте, что платформа запущена (docker compose up), и попробуйте снова.", "Введите почту", "Введите пароль", "Слишком много попыток входа. Подождите и попробуйте снова.", "Пользователя создаёт скрипт seed, см. README" (until the accounts build, #223), "Вы вышли"; from #223 the links "Забыли пароль?", "Зарегистрироваться" (from #712 only while sign-up is on, vocabulary "sign-up off"; `auth.md` F1.1) and the sign-in strings of `accounts.md` F24, F25, F29 |
| sign-up, reset-password, account (F23-F29, #223) | every string `accounts.md` quotes; it is their list |
| dashboard (F4, F18, F20, F21) | "Следующий урок", "около N мин", "Не удалось загрузить курс" (the course error's title: until #220 an h2 in the Card's place, R2 page-level retry table; from #220 [ES1](#ES1)), "Прогресс недоступен, показан первый урок", "Все доступные уроки пройдены" and "Новые модули появятся в каталоге" (until #220), "В курсе пока нет готовых уроков" (no visible lesson), "Пройдено уроков: N из M", "N из M уроков", "N из M", "Пока нет пройденных уроков", "Прогресс недоступен" (until #220 the progress section's; from #220 [ES3](#ES3)); from #220 (#218): "Не удалось загрузить курсы", "Следующий урок: <lesson title>", the course name (data); from #220 (#218, #147) the end Card titles ([A218-2](#A218-2)) "Все уроки, которые проверяет платформа, пройдены" and "Все уроки, которые проверяет платформа, завершены", and "Платформа пока не проверяет ни один урок курса" (a block in the empty form whose course has visible lessons and no counted lesson, "Rules (#218)" row "course block"); from #34 (#308) the module row caption (a module row in the count form whose module has visible lessons with no counted check, `progress.md` "Module row caption (#308)"; the noun by the CLDR plural category of N, the pronoun and verb singular only for N = 1): "Платформа пока не проверяет 1 урок, поэтому он не входит в прогресс модуля" (N = 1), "Платформа пока не проверяет N урок, поэтому они не входят в прогресс модуля" (N in CLDR category one, N not 1: 21, 31, 101), "Платформа пока не проверяет N урока, поэтому они не входят в прогресс модуля" (category few), "Платформа пока не проверяет N уроков, поэтому они не входят в прогресс модуля" (category many); from #220 (#222) the dashboard status container texts ([AN1](#AN1)), among them "Не удалось загрузить курс: <course name>"; F18.3-F18.5: the row "dashboard, progress (#72)" |
| dashboard, progress (#72) | F18.3 (from #35): section h2 "Последние попытки" (also the name of its `ul`, `aria-labelledby`), the empty text "Попыток пока нет"; each row one link whose name is its fields joined by ". " (`progress.md` A72-19): lesson title (data), date and time (data, format below), the attempt summary (set "attempt summary"), from #37 the attempt cost (set "cost"), for example "Закрытый контур. 3 ноября, 18:40. Пройдено проверок: 1 из 1". F18.4 (from #35): section h2 "Где трудно" (also the name of its `ul`), the empty text "Пока нет проверок, которые не удаются"; each row one link whose name is its fields joined by ". ": check title (data), lesson title (data), and "Закрыта: не пройдено" (set "check status") or "Неудачных попыток: N" / "Неудачных попыток: N из M" (set "check row note", one check's results). An empty section holds its empty text in place of the `ul`. F18.5 (from #37): h2 the total (set "cost"), the note "Расход агента в терминале сюда не входит"; its `section` has no accessible name (`progress.md` F18 keyboard path). Date and time format (both pages): day, month name in the genitive, hours and minutes in the learner's local time, "4 ноября, 14:05"; the year after the month when it is not the current year, "4 ноября 2025, 14:05"; in `<time datetime="<ISO 8601>">`. The #50 strings "Слабые темы" and "Слабых тем пока нет" are dropped (vocabulary, "checks where the learner struggles") |
| lesson, attempt history (F19; #72) | from #35, below the check list of the Проверки tab: section h3 "История попыток" (also the name of its `ul`); in the error state the h3 reads "История попыток недоступна" with "Повторить", and when the re-read started by the first attempt record (the first run's end; from #723 also the first answered quiz send or a visibility re-read that finds a record this page has not shown: sent in another browser tab, or this page's own timed-out send the server recorded) fails, from #723 the same text is written once into the visually hidden history status container (R2, `progress.md` F19 error states); the empty text "Попыток пока нет. Нажмите "Проверить", когда будете готовы." (in place of the `ul`), and "Попыток пока нет" alone from the first row of the first run in the check list (the result stream's first event, or a read that finds the run going with its rows: `checks.md` B8, B13, B31, deep link row 3; from the press of "Проверить" until then, start answer included, the long text stays) until the history re-read after that run returns, and in place of the long text on a lesson whose check bar has no "Проверить" (a quiz-only lesson, from #36, not drawn) (`progress.md` F19 empty states); each attempt row a disclosure button whose name is its fields joined by ". " (`progress.md` A72-19): "№ N" (vocabulary, "attempt number"), date and time (format in the row above), the attempt summary, from #37 the attempt cost, for example "№ 3. 4 ноября, 14:05. Пройдено проверок: 1 из 2. Проверок с незасчитанной попыткой: 1"; an attempt with no check result a plain list item (`li`, `tabindex="-1"`, not a button) whose text holds the same fields, joins and order and the summary "Сбой проверки, попытка не засчитана", for example "№ 2. 4 ноября, 13:50. Сбой проверки, попытка не засчитана"; in an open panel per result: check title (data) or check id (data) with "Этой проверки больше нет в уроке", the result's status word (set "check status", result words only, `progress.md` F19.2), the grader message (data), for a quiz result (from #723) "Верно C из Q." (set "quiz") in its place, "Подробности" with the raw error (data), from #37 / #39 "Стоимость попытки: $N" (set "check row note", #69), from #37 the review block (set "mentor"). The panel's list has no name of its own; the section has none either (no `region` landmark inside "Урок", `progress.md` F19 keyboard path). The three strings "История попыток", "Попыток пока нет. ..." and "История попыток недоступна" are also in the row "lesson (F6-F13, F19)" below, marked "(from #35, F19)" there |
| catalog (F5, F6) | "Не удалось загрузить курс" (the course error's title, the page h1, R2 page-level retry table), "Прогресс недоступен", "Уроки модуля готовятся", "Сначала пройдите: <lesson title>"; from #220 (#218) "Другие курсы" and its links (data) |
| not-found (F5, F7) | "Страница не найдена" (`<title>` and h1), "Возможно, в адресе опечатка или ссылка устарела." (the one sentence under the h1, in every state), and the action "Открыть курс" (only while the course id is known, R6 "Course id unknown"; from #220 [A218-12](#A218-12)). No other text in `main`: no "404", no breadcrumb, no search |
| lesson tabs | left pane "Теория", "Задание", "Проверки", "Квиз" (D2); from #525 the practice step's left pane "Задание", "Проверки" only (`frame-and-steps.md` A525-18); environment "Терминал", "Редактор" (from #40, F12); one-pane switch "Урок", "Окружение" |
| frame (F30, from #525) | header button and sidebar or Sheet name "Меню"; toggle "Тёмное оформление"; sidebar items "Главная", "Мои курсы", course names (data; from #764 in the menu "Все курсы", not the sidebar) |
| my-courses (F31, from #525) | `<title>` and h1 "Мои курсы"; column headers "Курс", "Прогресс"; "Пройдено уроков: N из M"; "Пока нет пройденных уроков"; "Прогресс недоступен"; "В курсе пока нет готовых уроков"; "Платформа пока не проверяет ни один урок курса"; "Не удалось загрузить курсы"; from #536 "Не удалось загрузить курс" (the "Прогресс" cell of a course that cannot be read, `frame-and-steps.md` F31 error states) |
| dashboard (F32, from #525) | the row "dashboard (F4, F18, F20, F21)" minus the course block strings, plus h2 "Программа обучения", the marker "Следующий урок" (a lesson line), "Уроки модуля готовятся", the link "Мои курсы"; the course and module lines of `frame-and-steps.md` "Module and course lines"; the Card's first-outcome line is data |
| dashboard, mentor remarks (F39, #102) | from the F39 dev issue (`progress.md` F39): section h2 "Замечания ментора" (also the name of its `ul`, `aria-labelledby`); the empty text "Замечаний ментора пока нет. Они появятся после проверок с оценкой ментора."; the error text "Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз."; each row one link, no label of its own, whose name is its fields joined by ". " (`progress.md` A72-19): lesson title (data), course name (data), date and time (data, the format of the row "dashboard, progress (#72)"), the outcome word ("Пройдено" or "Не пройдено", set "check status"), the excerpt (data: the grader message cut to 160 characters, ending in "..." when cut, F39.2), for example "Память агента и AGENTS.md. ИИ для разработчиков. 3 ноября, 18:40. Не пройдено. В AGENTS.md нет команд проверки: как агент узнает, что сборка прошла?" |
| catalog (F33, from #525) | the row "catalog (F5, F6)" minus "Другие курсы", plus "Чему научитесь", "около N мин", the marker "Следующий урок", the course line "Пройдено уроков: N из M" or "Пока нет пройденных уроков", "Платформа пока не проверяет ни один урок курса", "В курсе пока нет готовых уроков" (`frame-and-steps.md` "Module and course lines") |
| lesson steps (F34-F38, from #525) | h1 and `<title>` "Теория: <lesson title>", "Квиз: <lesson title>", "Практика: <lesson title>"; rail `nav` "Навигация по модулю", its h2 "Уроки модуля", step links "Теория", "Квиз", "Практика" with the name suffixes ", пройден", ", не пройден" (quiz) and ", пройдена" (practice), the module line "N из M уроков" and the module row caption forms of the row "dashboard (F4, F18, F20, F21)" (`frame-and-steps.md` "Module and course lines"), "Содержание"; the button "Уроки модуля" (below the rail breakpoint; also the Sheet's name); the quiz step's block "Задание" (open on arrival, collapsible, A525-17); on the theory and quiz steps the idle stop line of the page alert set with "Открыть практику"; every other string as in the rows "lesson (F6-F13, F19)", "lesson, checks", "lesson, key (F40; #734)" and "lesson, quiz" (with A525-7's renames) |
| lesson (F6-F13, F19) | "Не удалось загрузить курс" (`<title>` and h1 when the course cannot be read, F7 error states), "около N мин", "Чему научитесь", "Содержание", "Источники", "проверено <date>", "Не удалось загрузить текст урока" (the text load error's title, an h2 in the tab panel, R2 page-level retry table), "Не скопировано, выделите текст вручную", "Блок кода" (accessible name of a Теория, Задание or quiz explanation code block that overflows and so takes Tab, #136; `lesson-environment.md` "Code blocks that scroll"), "Окружение и проверки появятся в следующей версии платформы" (M0 lesson only), "Платформа пока не проверяет этот урок, поэтому он не входит в прогресс курса" (from #34, a lesson with a `workspace` and no counted check, `checks.md` "A lesson with no counted check"; #147), the key hint "`F6` или Ctrl+Shift+. (клавиша Ю): следующая область" (macOS: "`F6` (Fn+`F6`) или Ctrl+Shift+. (клавиша Ю): следующая область"); from #40, only in a browser where the region keys cannot leave the editor, the hint ends with "; из редактора: Ctrl+M, затем Tab" (macOS: "; из редактора: Ctrl+Shift+M, затем Tab"; `lesson-environment.md` F12, keyboard path), the split handle's accessible name "Граница панелей" and its tooltip "Перетащите или щёлкните, чтобы сменить ширину" (F9.3), the reset dialog "Сбросить рабочую папку?" with "Файлы урока вернутся к исходным, ваши изменения пропадут. Счётчики попыток не обнулятся.", the tab name "Проверки, идёт проверка" (visually hidden part during a run), "История попыток", "Попыток пока нет. Нажмите "Проверить", когда будете готовы.", "История попыток недоступна" (from #35, F19). The Задание tab renders task.md's own headings ("Что в рабочей папке", "Что сделать", "Что значит "готово"", "Как проверяется", "Попытки и подсказки") as written |
| lesson, accessible names (#69) | "Навигация" (breadcrumb `nav` label), "Область" (one-pane switch tab list label), "Разделы урока" (left-pane tab list label), "Окружение" (environment tab list label), "Терминал" (terminal frame name), "Редактор" (editor frame name, from #40, F12), the visually hidden region headings "Урок", "Проверка", "Окружение", "Уведомления" (the page region row of the vocabulary). The user menu is named by its trigger, the email (data, not copy) |
| lesson, checks (F13, F14; #69) | the Проверки tab panel heading "Проверки"; the tab's visually hidden running part ", идёт проверка"; the check-state error title "Не удалось загрузить результаты проверок" (an h3 under the panel heading, with "Повторить", when the check state cannot be read, `checks.md` B28; R2 page-level retry table; #406); every check status, row meta, row note, status line text, disabled reason and the budget confirmation copy are in the closed sets above, and every button in Action labels. Grader messages and raw errors under "Подробности" are data, shown verbatim, not copy |
| lesson, key (F40; #734) | from #613 (`checks.md` F40): the h3 "Ключ и пояснения: <check title>"; the place line of a bug "<file>, строка <line>" or "<file>, строки <ranges>" (`<ranges>`: each range "<start>-<end>", or "<line>" for a one-line range, joined by ", "; `checks.md` F40 says which form); the load error "Не удалось загрузить ключ и пояснения. Перезагрузите страницу, чтобы попробовать снова."; the unreadable key "Ключ этой проверки не удалось прочитать.". The check title, the file and a bug's title and explanation are data |
| lesson, quiz (F15; #70, from #36) | the tab label "Квиз" with no state suffix (unlike "Проверки, идёт проверка", nothing in the quiz changes while the learner is on another tab); the panel heading is the quiz check `title` (data); the question heading "Вопрос I из Q", which is also the accessible name of its radio group or checkbox group (the prompt is the group's description); "Код к вопросу" (accessible name of a prompt's code block that overflows and so takes Tab); "Засчитывается только точный набор ответов" (note under every `multiple` prompt); per-question errors "Выберите ответ" (`single`) and "Выберите хотя бы один вариант" (`multiple`); error-summary links "Вопрос I из Q: выберите ответ" and "Вопрос I из Q: выберите хотя бы один вариант"; "Отправляем..." (busy label of "Отправить ответы"); result descriptions "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки." (limit known), "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения." (limit unknown), never after a refused send, and "Ниже верные ответы и пояснения." (pass, close, and a refusal that finds the quiz passed or closed); the explanation heading "Пояснение"; a fenced block in an explanation that overflows is named "Блок кода" (the row "lesson (F6-F13, F19)"; #136), not "Код к вопросу"; the result block's lesson line reuses the check bar's "Урок пройден" (from #69 also "Урок завершён: не пройден. Пройдено: N из M"). Prompts, options and explanations, including "Выберите все верные.", are quiz content (data), not copy. From #517 (`quiz.md` "Views and navigation (#517)", "Review list (#517)"): "Отвечено D из Q" (progress line); the navigator group name "Вопросы", its button names "Вопрос I" with ", отвечен" / ", без ответа" and ", отмечен", its legend "Отвечен", "Без ответа", "Отмечен"; the pre-send summary heading "Перед отправкой", its lists "Без ответа: U" and "Отмечены: F" with entries "Вопрос I из Q", and "Все вопросы отвечены."; after a failed attempt the summary's line "Измените ответы перед новой отправкой: те же ответы потратят ещё одну попытку." with "К вопросу 1" (from #525 the line in the result block, exam mode, `frame-and-steps.md` A525-7, and from #764 "Пройти заново" in the rail, both modes, `reference-structure.md` A764-17); the pick line "Выбрано P из S", or "Выберите все верные" (copy, QV3) with "Выбрано P"; the timer "Осталось MM:SS", "Время вышло: +MM:SS" with the line "Ответы ещё можно отправить." at zero (the overtime is only shown, never recorded or sent), and its one announcement "Осталось 5 минут" (QV1; the quiz timer's "Время вышло" is not the check status of the same words: it never shows in a check row and counts nothing); the review switch "Показать" with "Неверные: W" and "Все вопросы: Q"; the disclosure "Ответ и пояснение"; the domain breakdown heading "По доменам" and rows "<domain title>: верно X из Y" (domain titles are data, QV2). From ADR-0015 item 9, #555 (from #764 in exam mode only), the quiz rules note (`quiz.md` "Quiz rules note (ADR-0015 item 9, #555)", its rows say which sentences show): "После неудачной попытки квиз покажет только число верных ответов.", "Верные ответы и пояснения квиз покажет после прохождения или после последней попытки.", "Верные ответы и пояснения квиз покажет после прохождения." (limit unknown), "Если все попытки будут неудачными, квиз закроется и урок уже не будет пройден.", "Если все попытки будут неудачными, квиз закроется.", "Если квиз закроется, урок уже не будет пройден." |

From #764 every string that `reference-structure.md` and `quiz.md` "Ordinary mode (#525)" quote is registered there;
those two files are its list.

### Action labels

One Russian label per action. A button with the same job has the same label on every page. "v1" says
whether the control is shown in v1; a hidden control appears only when its issue ships (rule R6).

| Action | Label | Flows | v1 |
|--------|-------|-------|----|
| skip to the content | "К содержимому" | every page | yes |
| open the dashboard (top bar) | "Академия" (brand link), "Главная" (nav link) | F4; from #220 F20, F21, F22 | yes, every page with the top bar; from #525 "Главная" is in the sidebar and the Sheet, not the header (F30, `frame-and-steps.md` A525-8) |
| open the navigation Sheet (header) | "Меню" | F30 | from #525: lesson step pages always, frame pages below the sidebar breakpoint |
| switch the colour scheme | "Тёмное оформление" (a toggle, `aria-pressed`) | F30 | from #525, every page with the header |
| open the my-courses page | "Мои курсы" | F30, F31, F32 | from #525 (sidebar, Sheet, a link on the dashboard after the course line; from #764 the menu "Все курсы" in place of that link) |
| open a course page (sidebar, Sheet, my-courses row) | the course name (data) | F30, F31, F33; from #764 F22 | from #525; from #764 the menu "Все курсы", not the sidebar ([A764-16](reference-structure.md#A764-16)) |
| open the next step or lesson | "Далее"; "Открыть курс" on the course's last step | F34-F38 | from #525 |
| open the module's lesson list below the rail breakpoint | "Уроки модуля" (opens the Sheet of that name, `frame-and-steps.md` "The two Sheets") | F34-F36 | from #525 until #764 |
| start the quiz again from question 1 (exam mode: after a failed attempt that does not close it) | "Пройти заново" | F35 | from #525, replaces "К вопросу 1"; from #764 in the rail |
| open the dashboard (header link); choose a course (header menu) | "Моё обучение"; "Все курсы" | F30 | from #764 |
| open the module dialog | "Навигация по модулю" (rail); the module title (data) on the dashboard and the course page | F32-F36 | from #764 |
| open the list of sections | "Содержание урока" | F34 | from #764 |
| read the theory over the page; go to the theory step from there | "Теория"; "Открыть страницу теории" | F34 (entry), F35, F36 | from #764 |
| close a dialog | "Закрыть" | F32-F36 | from #764 |
| check one answer; go on after it | "Проверить"; "Верно. Следующий вопрос" or "Неверно. Следующий вопрос", on the last question "... Показать результат" | F35 | from #764, ordinary mode |
| show or hide a practice region; show the keys | "Дерево файлов", "Нижняя панель"; "Клавиши" | F36 | from #764 |
| create a file or folder; find files; read the tree again | "Новый файл", "Новая папка"; "Поиск файлов", "Поиск в файлах"; "Обновить" | F12 | from #764 |
| close a file tab; settle a file changed elsewhere | "Закрыть <file>"; "Загрузить новую версию", "Оставить мою" | F12 | from #764 |
| open the catalog (top bar, lesson breadcrumb) | "Курс" | F5 | yes, from #30 (R6, "Before the catalog ships"); not while the course id is unknown (R6, "Course id unknown"); until #220 |
| open a course's catalog (block heading, course crumb, "Другие курсы" link) | the course name (data) | F20, F22, F5 | from #220 (#218) |
| open a course's next lesson (course block) | "Следующий урок: <lesson title>" | F20 | from #220 ([A218-4](#A218-4)) |
| sign in | "Войти" | F1 | yes |
| sign in again after expiry | "Войти снова" | F2 | yes |
| sign out | "Выйти" | F3; account page F26 | yes |
| sign up (sign-in link, sign-up submit) | "Зарегистрироваться" | F23 | from #223; from #712 the sign-in link only while sign-up is on (vocabulary "sign-up off") |
| open the reset page | "Забыли пароль?" | F25 | from #223 |
| back to sign-in (sign-up, reset-password) | "Ко входу" | F23, F25 | from #223 |
| send the confirmation mail again | "Отправить письмо снова" | F23, F24 | from #223 |
| request a reset link | "Отправить ссылку" | F25 | from #223 |
| set the new password after a reset | "Сохранить пароль" | F25 | from #223 |
| open the account page (user menu) | "Аккаунт" | F26 | from #223 |
| save the name | "Сохранить" | F27 | from #223 |
| change the email | "Изменить почту" | F27 | from #223 |
| change the password | "Сменить пароль" | F28 | from #223 |
| delete the account | "Удалить аккаунт"; dialog buttons "Удалить" / "Отмена" | F29 | from #223 |
| open the next lesson | "Начать" (lesson not started, R5) / "Продолжить" (started) | F4; from #525 F32 | yes; from #525 both open the bare lesson URL, which redirects to the derived step (`frame-and-steps.md` A525-3); from #764 the card itself, named "Урок: <lesson title>" ([A764-11](reference-structure.md#A764-11)) |
| open its course's catalog | "Открыть курс" | F4, F5, F7, F8; from #220 F20, F22; from #525 F38 (the last "Далее") | yes, from #30 (R6, "Before the catalog ships"); on the not-found page not while the course id is unknown (R6, "Course id unknown"); from #220 [A218-12](#A218-12) |
| retry a failed load or start | "Повторить" | F1, F4, F5, F7, F8, F13, F15, F16, F18, F19, F21; from #223 F23-F29 (server unreachable, as F1) | yes where its flow is v1 (F1, F4, F5, F7, F8, F13, F18); F15 D2; F16 D3; F19 from #35; F21 from #220. A check run is retried with "Проверить", never "Повторить" (#69, S7, `checks.md` F13 error states); F13's "Повторить" re-reads the check state only (the check-state error, `checks.md` B28; #406) |
| expand / collapse the outcomes | "Показать все" / "Свернуть" | F7 | yes |
| copy a code block | "Копировать" | F7 | yes |
| start a stopped environment | "Запустить снова" | F8, F10 | yes |
| keep the environment alive | "Продолжить работу" | F10 | yes |
| open the practice step after an idle stop seen on the theory or quiz step | "Открыть практику" (a link; entering practice starts the environment, A525-5) | F34, F35 (shown), F36 (time limits, the rule; F10.3 stays the practice step's stop) | from #525 (`frame-and-steps.md` F36 time limits) |
| open the environment actions | "Действия" | F11 | yes |
| restart the environment | "Перезапустить окружение" | F11 | yes |
| reset the files | "Сбросить рабочую папку" (from #764 "Сбросить", in the rail); dialog buttons "Сбросить" / "Отмена" | F11 | yes |
| toggle the terminal screen reader mode | "Режим для экранного диктора" (a checkbox item in "Действия") | F9, F11 | yes |
| reconnect the terminal | "Переподключиться"; new shell "Открыть новый сеанс" | F9 | yes |
| take the terminal back into this tab | "Открыть здесь" | F9 | yes |
| reconnect to the check result stream | "Переподключиться" (the same label: the same job on another stream; like the terminal's, it starts a new reconnect cycle) | F13 | yes |
| show error details | "Подробности" | F8, F13, F19 | yes (F8: the service's error code only, `lesson-environment.md` [A108-3](lesson-environment.md#A108-3); F13: the raw error, inside an open runner-error row); F19 from #35, the raw error, inside an open attempt panel |
| run the checks | "Проверить" | F13 | yes |
| open the results | "Открыть результаты" | F13 | yes, until #764 |
| move focus to the environment | "К окружению" | F13 | yes, until #764 |
| confirm a run that spends tokens | "Запустить" / "Отмена" (budget confirmation) | F13 | no, from #37 / #39 |
| take the quiz | "Пройти квиз"; send "Отправить ответы" | F13, F15 | no, D2 (#36); from #525 "Пройти квиз" (Проверки quiz check row) opens the quiz step, a step change (`frame-and-steps.md` "Focus after a step change"), and the check bar of a lesson with no practice step does not exist; from #764 no "Пройти квиз" (reference-structure.md A764-8) |
| open the quiz outcome from the quiz notice; from #764 open the quiz step from "Вывод" | "Открыть квиз" | F15; F36 (reference-structure.md "Proposed" item 3b) | no, D2 (#36) |
| move between quiz questions | "Назад", "Далее"; open the pre-send summary "К отправке" | F15 | no, #517; from #525 "Предыдущий вопрос", "Следующий вопрос" in both modes (F35, `frame-and-steps.md` A525-7) |
| set or clear the отметка of a quiz question | "Отметить вопрос" (a toggle; its state in words: "Отмечен") | F15 | no, #517 |
| open question 1 from the pre-send summary after a failed attempt | "К вопросу 1" | F15 | no, #517; from #525 "Пройти заново" (row "open question 1 again after a failed attempt ...") |
| ask for a review | "Разобрать с ментором" | F13, F14, F15, F16 | no, from #37 ([A71-12](#A71-12)) |
| ask for a hint | "Попросить подсказку"; next level "Следующая подсказка"; a level by name "Скелет", "Скажи прямо" | F13, F14, F17 | no, from #37 ([A71-12](#A71-12)) |
| reload the editor | "Перезагрузить редактор" (in the Редактор tab panel, not the status bar) | F12 | no, from #40 |

## Interaction rules

Each rule is stated once here. A flow that has a case of it names the rule and adds only its own data
(which control, which reason).

### R1: disabled actions with a reason

A control that cannot act now but will act later stays in its place and stays focusable:
`aria-disabled="true"` (never the native `disabled` attribute, which removes it from the Tab order), and
activating it does nothing. Its reason is visible text next to it (`muted-foreground`), tied to it with
`aria-describedby`, so Tab reaches the control and a screen reader reads why. The reason is never put in a
status line or a live region: a status line reports what happened, not what is blocked. The reason texts
are the "disabled reason" set above. Every disabled control in v1:

| Control | When | Reason | Also offered |
|---------|------|--------|--------------|
| "Проверить" (F13) | the environment is being created or started (F8.1) | "Окружение запускается, проверка станет доступна после запуска" | - |
| "Проверить" (F13) | the environment is stopped or failed to start (F8 errors, F10.3) | "Сначала запустите окружение" | "К окружению", right after it in the Tab order; then "Открыть результаты" if a run ended on this page (F13.4) |
| "Проверить" (F13) | a run of this lesson is going, started in this tab, another tab or before a reload, or its result stream is reconnecting, automatically or after "Переподключиться" (F13.2, F13 error states) | "Дождитесь окончания проверки" | "Открыть результаты" only after the run |
| "Проверить" (F13) | the run's result could not be received: reconnecting the result stream failed, the stream was answered 404, the check-state read after the run's end failed, or a request of the bar was answered 401 while it followed the run (F13 error states; `checks.md` B15, B34, B35) | "Результат проверки ещё не получен" | "Переподключиться", right after it in the Tab order; none after a 401 (B35), where F2's "Войти снова" is the way on |
| "Проверить" (F13, F14) | nothing to run (`checks.md` "Run composition", "Nothing to run"), only on a lesson with a counted check, and no counted check open: the server reports the lesson "Не пройден", no counted check open and at least one closed (S3, F14.4; a "Пройден" lesson whose added check closed is not S3, #147); or, from #37 / #39, the lesson is passed and a run would include no check (S12, following from S11 and S2), its quiz, if any, passed or closed | "Проверки завершены" | "Открыть результаты", from page load |
| "Проверить" (F13, F14) | nothing to run while the quiz is open (#134; `checks.md` "Nothing to run"): no check is left for a run (each is closed, or passed and spends tokens, S11) and the lesson's quiz, which never joins a run, is neither passed nor closed; the lesson "В процессе" (the third case, from #36) or "Пройден" (S12, the quiz added after completion) | "Все проверки, кроме квиза, завершены" | "Открыть результаты", from page load |
| "Проверить" (F13) with no run followed; "Повторить" of the check-state error (F13, #406) | a request of the check bar was answered 401 (`checks.md` B35; FU38) | "Сначала войдите снова" | F2's "Войти снова" in "Уведомления"; after "Проверить", "Открыть результаты" if it was shown |
| "Отправить ответы" (F15, from #36) | its send was answered 401 (R2 "A press answered 401", [B36](#B36)) | "Сначала войдите снова" | F2's "Войти снова" in "Уведомления" |
| "Перезапустить окружение", "Сбросить рабочую папку" (F11) | the request of either item was answered 401 (R2 "A press answered 401", [B37](#B37); #486) | "Сначала войдите снова" | F2's "Войти снова" in "Уведомления" |
| "Перезапустить окружение", "Сбросить рабочую папку" (F11) | a run is going, once this page knows of it (its own run, or attached after a refusal, F11 error states) | "Дождитесь окончания проверки" | - |
| "Перезапустить окружение", "Сбросить рабочую папку" (F11) | the environment is not running (creating, starting, stopped, an F8 error) | "Доступно, когда окружение работает" | the status bar's own action ("Повторить", "Запустить снова") |
| "Войти" (F1.3) | the form is being sent | none: the busy label "Входим..." replaces the label and is the reason | - |

One reason at a time, in this order: "Дождитесь окончания проверки", "Результат проверки ещё не получен",
"Проверки завершены" or, with the quiz open, "Все проверки, кроме квиза, завершены" (the two never hold
together), "Сначала войдите снова", then the environment reasons. While a run is going, "Дождитесь окончания проверки"
wins over every environment reason, on "Проверить" and on the "Действия" items, because the run is the next
thing to end and the learner can do nothing until it does; when it ends (with a result, or a runner error
if the environment stopped under it), the next row that holds applies. Both nothing-to-run reasons win over "Сначала войдите снова" and the
environment reasons, and "К окружению" is not offered with either, because neither signing in nor starting the environment would enable "Проверить". "Сначала войдите снова" wins over the environment reasons, on "Проверить" (also without "К окружению") and on the "Действия" items, and from #37 over "Дождитесь ответа ментора", because nothing else would enable the control before the learner signs in.

Each of the two nothing-to-run reasons, "Проверки завершены" and from #134
"Все проверки, кроме квиза, завершены", is an R1 case that never acts later while the lesson's checks and the shipped
kinds stay as they are: a closed check never reopens (S2), a passed check that spends tokens is not re-run
(S11) and a quiz never joins a run. A quiz pass or close only replaces the second reason with the first
(`checks.md` "Nothing to run"). A new deploy can change
either (an added check, or a newly shipped kind that makes a check counted
and open, or the closed check removed from the lesson), and the server then moves a "Не пройден" lesson
back to "В процессе" (an open counted check) or to "Пройден" (the closed check left and every remaining
counted check is passed) (ADR-0007 rule 4), so the reason goes with the next page load; nothing changes while a page is open (rule 7). A lesson with no
counted check never shows either reason: it has no check bar (`checks.md` "A lesson with no counted check"). It stays an
`aria-disabled` control in its place, by Stepan's decision S3, so the check bar, the `F6` landing (R3) and
the Tab order are the same in every state, and its reason says why nothing runs. The reason "Проверка уже
идёт в другой вкладке" (#50) is dropped (S8).

Deferred cases follow the same rule: from #37 the mentor controls and the mentor reason of "Проверить",
with its place in the order above ([A71-7](#A71-7)). For a row of adjacent controls that share a reason,
one reason text right after the row, tied to each of them by `aria-describedby`, is the text next to each.
A menu item in "Действия" carries its reason as a second line inside the item, with the same
`aria-describedby`.

### R2: live regions

- Every live container exists in the DOM from page load (the history and quiz load status containers from
  the moment their section or tab panel is rendered, below); its text is inserted and replaced, never
  inserted together with the container, because a live region added with its content is not reliably
  announced; a container that enters the accessibility tree with its tab panel waits a minimum age before
  its first text (the quiz load status container, `QUIZ_LOAD_STATUS_MIN_AGE_MS`, below; the history status
  container, FU15; from #40 the editor status container, below). It is empty on load, with one exception: the check bar status line in the nothing-to-run
  state (S3, S12 or the third case, `checks.md` "Nothing to run") is rendered with its text as part of the page, so that text is
  not announced on load (next bullet); it is still never inserted together with the container. Two
  consecutive texts of the check status line, the empty one of an equal-string re-set included, are at
  least `CHECK_STATUS_TEXT_GAP_MS` apart (`checks.md` "Live regions", text gap), so each is announced.
  Each carries an explicit `aria-live` matching its role (`polite` with `role="status"`, `assertive`
  with `role="alert"`), because an open modal menu or dialog (Radix, `hideOthers` of `aria-hidden` 1.2.6) puts
  `aria-hidden` on the rest of the page and spares only `[aria-live]` nodes and their ancestors (`quiz.md`
  "Away"; FU11). The container is the only live element: a component inside it drops its own live role (the
  app's `Alert` renders `role="alert"` by default, `ui/alert.tsx:36`, and takes `role={undefined}` there, as
  `notifications.tsx` does for F2.1, its `Alert` with `role={undefined}`), so nothing is announced twice or with another politeness.
- Live containers on the lesson page whose course was read, and nothing else: the environment status text
  (`role="status"`), the check bar status line (`role="status"`, empty on load except in the nothing-to-run
  state; which changes are announced and which are rendered silently, by one rule: `checks.md` "Live
  regions"), and in region "Уведомления" one `role="alert"` container (F2.1) and one `role="status"`
  container (F10.1); from #36, on a lesson with a quiz check, a second `role="status"` container after
  them for the quiz notice (F15, `quiz.md` "Quiz notice (P9)"), used only for a send answered while the
  learner is away: the Квиз panel is not shown, or focus is in the region "Окружение" (R3), in a menu or
  dialog opened from it, on the split handle, in the region "Уведомления", or in an open menu or modal
  dialog anywhere on the page (`quiz.md` "Away" classifies every focusable place). From #35 (#72), on a
  lesson page that shows the Проверки tab, the attempt history's status container (`role="status"`,
  visually hidden, inside the F19 section), present and empty whenever the section is rendered, before any
  text is set. From #723 (until then nothing writes it, FU15) one case only writes it, once, with "История попыток недоступна": a history re-read that a
  new attempt record starts (a run's end, an answered quiz send, or a visibility re-read that finds a record
  this page has not read, `progress.md` F19 Loading) fails while the history was empty and the Проверки tab
  panel is shown (`progress.md` F19 error states), set no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the
  check bar's end text, or, after a quiz send, after the quiz notice text when one was set (the notice is
  set only when the answer arrived while the learner was away, `quiz.md` "Away"; a learner who saw the
  result block and then opened Проверки before the re-read failed has no notice, and the gap then waits for
  nothing); "Повторить" loading the history empties it.
  Not the "Уведомления" status container, because a history error there would make "Уведомления" a
  landmark and an `F6` stop for a message that belongs to one tab panel; not the check bar status line,
  because its text is the run's outcome (`checks.md` "Live regions") and the history error would replace
  it. From #36 (#99), on a lesson with a quiz check, the quiz load status container (`role="status"`,
  visually hidden, inside the Квиз tab panel right after its heading), present and empty whenever the panel
  is rendered, from the moment a load starts, before any text is set. It is written by the quiz timer's
  warning "Осталось 5 минут" (#517, `quiz.md` "Views and navigation (#517)", Timer), once per attempt, and,
  once per failed load, with "Не удалось загрузить квиз": a quiz load (the first, or "Повторить") fails while the
  Квиз panel is shown and no focus move announces it (the first load always; a "Повторить" when focus has
  left the panel and is not on `body`, the retry focus guard below), because the error then replaces the
  Skeletons in view, a status message (WCAG 4.1.3); set after the panel's `aria-busy` is removed and no
  sooner than `CHECK_STATUS_TEXT_GAP_MS` after the check bar status line's last text when that text is
  younger than the gap (after that text when it still waits for its own gap), as for the history status
  container, and no sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms, React Aria's live announcer delay for
  Safari, `quiz.md` "The quiz load status container") after the container entered the accessibility tree,
  because Radix may unmount the inactive Квиз panel, so a first load from the Квиз tab mounts the container
  as the load starts; the write waits for the latest of the three (for a "Повторить" the container has
  been in the tree since the panel was shown, so the age has normally passed); never written with the panel not shown (nothing becomes visible) or when the h3 takes focus
  (nothing said twice); emptied, silently, when a load starts, which also drops a write still waiting (the error it would announce is gone), so every failure is announced again
  (`quiz.md` "Loading"). It never meets the history status container, because each is written only while
  its own left-pane tab panel is shown. Not the quiz notice, for the reason given for the history error
  (a landmark and `F6` stop for a message of one tab panel) and because the notice is P9's channel for a
  send. From #37 the mentor status container ([A71-9](#A71-9)). From #40, on a lesson page with the
  "Окружение" region, the editor status container (`role="status"`, inside the Редактор tab panel), present
  and empty from page load, because both environment tab panels stay mounted (`lesson-environment.md`
  F12.1); its text is the visible "Редактор не отвечает", written in the quiz load status container's order
  (above) and emptied, silently, on every way out of that state, as F12 error states say. From #764 the
  environment status container is that of `reference-structure.md` A764-9, the file status container of A764-14
  joins the practice step, and the verdict container of `quiz.md` "Ordinary mode (#525)" the quiz step.
  Other pages with the top bar, and the lesson
  page whose course cannot be read (no "Проверка" or "Окружение" region exists then, R3): the
  "Уведомления" containers only; from #220 the dashboard also holds [ES6](#ES6).
  Sign-in has no live container: every error after "Войти" moves focus to its message, and a submit with
  an empty field moves focus to the first empty field (`auth.md` F1, keyboard path), so a screen reader
  reads the error at the focus point. From #223 the forms of sign-up, reset-password and the account page
  do the same with every error and result (`accounts.md`); the account page keeps the "Уведомления"
  containers for F2.
- Every elapsed-time display is outside every live container and is not announced: a standalone one
  (the check bar timer) is `role="timer"`; one inside a button (a check row's running time) is part of the
  button's name, because a button's children are presentational and a role there is dropped (`checks.md`
  "Check row fields").
- "Уведомления" is a wrapper that always holds all its containers. It becomes a `region` landmark with a
  visually hidden heading "Уведомления" only while a container holds text, and drops both when they are
  empty; the containers themselves are never removed. An empty wrapper is no landmark and no `F6` stop.
- <a id="press-401"></a>**A press answered 401** (#444, #456; the one rule, every flow points here). A press
  on the lesson page whose own request is answered 401 (the session ended, `auth.md` F2): the request the press
  sent, or a later request whose answer the press still waits for (the read after a refused start, `checks.md`
  B31). F2.1 is the answer. When F2.1 did not show at the press, it shows now, announced by its own `role="alert"`
  container, set once, also when another request brought it while the press was pending. When F2.1 already
  showed at the press (read at the press, not at the answer), its Alert title is emptied and its text set
  again at least one rendered frame later, so it is announced again; the Alert and "Войти снова" stay the
  same elements and focus does not move for it (as the quiz notice's equal text, `quiz.md` "Announced once,
  never twice"). A re-set asked for while an earlier one still waits for its frame is that same re-set. The
  one exception is row B35: a new text of the check bar status line (summary 3, a run followed) answers the
  press instead of the re-set. Every other row sets F2.1 again when it showed at the press, B37 and B38 too:
  their status bar change says nothing of the session ([A456-2](lesson-environment.md#A456-2)).
  <a id="press-401-order"></a>**Two live texts from one 401** (B37, B38, when the status bar changes from the
  press's starting or connecting text to the text of the current state at the answer): the alert first, the
  status bar second. The status text, the current state's text when it is set, is set no sooner than
  `CHECK_STATUS_TEXT_GAP_MS` after the alert's text was set (its first show at this 401, or the set one
  rendered frame after the emptied title), and until then the bar keeps the press's starting text. Because an
  assertive message set after a polite one can cut it (VoiceOver, JAWS), while a polite message set after an
  assertive one waits behind it, so in this order both are heard. The text that may still be lost is the
  status text, on a screen reader that drops a polite message queued behind assertive speech; that is
  accepted, because the alert is the answer to the press and the status text is the text of the current
  state, still readable in the status bar (`F6` to "Окружение"). The alert is never the text that
  may be lost. The acceptance notes carry this as a screen-reader check (VoiceOver with Safari, NVDA with
  Firefox): B37 and B38 with F2.1 already shown at the press, and with F2.1 first shown at that 401; both
  texts heard, the alert first (author phase). A 401 that answers no press never sets F2.1 again. Such a
  401 is named by what sent its request, not by the endpoint, because a press uses the same endpoints: the
  terminal's connect when the page opens or when the environment becomes running with no press on this page,
  the renewal timer's ticket, the tries of a reconnect cycle that a dropped connection started (F9; the cycle
  "Переподключиться" starts is that press's, B38), the idle watcher's scheduled read, and the check bar's
  stream connections and visibility re-reads. The notifications mount read is not in this list because it
  acts on no 401: it shows F2.1 only on a 200 with a `null` session (`apps/web/components/notifications.tsx`
  `readSessionIsGone`), which answers no press either and so never sets F2.1 again. The reason "Сначала
  войдите снова" is never the answer: R1 reasons are not live. Each control learns of the ended session only
  from its own requests: while F2.1 shows because another part of the page found it, a control acts as
  before and its press sends its request (`checks.md` "Which tabs re-read"); after its own 401 it stays as its
  row says until the page is loaded again, because F2.1 stays until then. The rows:

  | Row | Control | Its request | The control after the 401 | The rest of the page | Focus | In the app |
  |-----|---------|-------------|---------------------------|----------------------|-------|------------|
  | B35 | "Проверить", "Повторить" of the check-state error (F13); from #37 / #39 "Запустить" of the budget confirmation | the start, the read after a refused start, the check-state read | `checks.md` B35 and "The 401 rule" | `checks.md` B35; a new status line text (summary 3, a run followed) answers the press instead of the re-set | `checks.md` B35 | FU38 (#458, #557) |
  | <a id="B36"></a>B36 | "Отправить ответы" (F15) | the send | the busy state and the lock end as at every answer; the button is `aria-disabled` "Сначала войдите снова" (R1) | answers kept for the round trip (`quiz.md` F15 error states, "Session expired while answering"); no send error, no quiz notice | stays on the button; a learner away (`quiz.md` "Away") keeps focus where it is | from #36; the re-set has no issue: the send still sends the plain event (FU38) |
  | <a id="B37"></a>B37 | "Перезапустить окружение", "Сбросить" in the dialog of "Сбросить рабочую папку" (F11) | the restart or the reset; after a call that succeeded, the ticket that opens the new session | both "Действия" items `aria-disabled` "Сначала войдите снова" (R1), whichever was pressed | the call answered 401: nothing is restarted or reset; the status bar, which showed "Запускаем окружение" or "Создаём окружение" from the press (F11.2, F11.4), shows the text of the terminal connection's current state at the answer (not a copy taken at the press: the connection is kept through the call and may attach, drop, reconnect or be taken over meanwhile) without its status action, by the notes rule of [A456-2](lesson-environment.md#A456-2) (a note shown until the next status change does not come back), announced after the alert ("Two live texts from one 401" above); the Терминал panel was never made busy for the call and follows that connection ([A456-3](lesson-environment.md#A456-3)); "Проверить" has the reason of that current state. The ticket after a call that succeeded answered 401: the environment was restarted or reset, so the bar keeps the text it shows ([A108-7](lesson-environment.md#A108-7)). In both F2.1 is set again when it showed at the press | stays on "Действия", where the menu or the dialog returned it at the press | #486 (the lock), #570 (the kept connection), #569 (the report); the status text gap counted from the alert's set time: #718 |
  | <a id="B38"></a>B38 | the status bar actions "Повторить", "Запустить снова" (F8, F10), "Переподключиться", "Открыть здесь", "Открыть новый сеанс" (F9) | "Повторить", "Запустить снова": the start, and after a start that succeeded the ticket; "Переподключиться": the ticket and the tries of the reconnect cycle it starts; "Открыть здесь", "Открыть новый сеанс": the ticket | stays removed: it went at the press with the state it started, and A108-7 shows none in the session-expired state | the start, or the ticket of "Переподключиться", "Открыть здесь" or "Открыть новый сеанс", answered 401: the status bar shows the text of the current state at the answer, "Подробности" included, without its status action, by the notes rule of [A456-2](lesson-environment.md#A456-2), announced after the alert ("Two live texts from one 401" above); nothing was started or connected, so that is the state whose action was pressed (failed, stopped, reconnect-failed, taken-over, shell-exited), unless another request changed it while the press was pending; "Проверить" has the reason of that state; after "Повторить" or "Запустить снова" "К окружению" comes back after "Проверить" when the environment does not run at the answer, because B22 removed it at the press (`checks.md` "Background changes and focus", B38). The ticket after a start that succeeded answered 401: the environment runs, so the bar keeps "Окружение работает" ([A108-7](lesson-environment.md#A108-7)) and "К окружению" does not come back. In both F2.1 is set again when it showed at the press | where "Focus when an activated control removes itself" (below) put it at the press; not moved by the 401 | #486 (the text at the answer), #569 (the report); the status text gap counted from the alert's set time: #718 |

  Pointing here with no row yet: "Продолжить работу" (F10.2; the warning goes at the press, so the re-set is
  the whole answer, and #569 built it), the quiz load's "Повторить" (#36), the mentor controls (#37,
  [A71-7](#A71-7)) and "Повторить" of the attempt history (F19, #35): the re-set above binds each now; what
  the control shows after its 401 is its row, added when that flow is built.
- **Focus after a background change** (the one rule; every flow points here). When a change the learner did not
  make on the focused element (a quiz send's answer, a run's end or a check's result, a re-read when the
  browser tab becomes visible, attaching to a running run, a stream drop or reconnect, the environment
  stopping or starting, the S3 state found later, an idle stop, from #40 the editor not responding)
  removes the element that holds focus, hides it or makes it unfocusable, focus moves, never to `body`, to the
  first that applies for the place the element was in:
  1. the Квиз panel: the quiz result block, or the send error after a failed send (`quiz.md`); the focus move
     into the panel also removes the quiz notice;
  2. an open check row panel in Проверки ("Пройти квиз" after a pass or close, "Подробности"): that row's own
     disclosure button, which is never removed (the rows are the lesson's counted checks); the check-state
     error in Проверки ("Повторить" or its heading, replaced when a check-state read succeeds, `checks.md` B29;
     #406): the Проверки panel heading "Проверки" (`tabindex="-1"`), which is rendered with the panel in every
     state;
  3. "Проверка" ("К окружению", "Переподключиться", "Открыть результаты"): its R3 landing as it now is,
     "Проверить", which R1 never removes;
  4. "Окружение": the R3 table row for its new state; from #40, when the editor frame held focus and the
     Редактор panel now shows "Перезагрузить редактор" (the environment still runs, `lesson-environment.md`
     F12 error states), that button, because it is the one action that undoes the state and sits where focus
     was;
  5. "Уведомления": the idle warning removed by an idle stop with focus in it (F10.3): "Запустить снова" in
     the status bar, or the switch tab "Окружение" in one-pane mode with "Урок" shown (named here so the stop has
     one target, the control that undoes it); from #525 on the theory and quiz steps, which have no status
     bar, the link "Открыть практику" of the idle stop line that replaces the warning
     (`frame-and-steps.md` F36 time limits, "The stop, by step type"); the F2.1 alert is never removed by a background change (only
     leaving the page removes it); the quiz notice removed with focus in it: its own rule below (the
     "Открыть квиз" target), and a later away-answer only replaces its title text, keeping the Alert and
     "Открыть квиз", so focus stays (`quiz.md`, "Announced once, never twice");
  6. anywhere else: the R3 landing of the shown pane's region ("Урок", or "Окружение" in one-pane mode with
     it shown).
  An R1 `aria-disabled` control stays focusable, so focus stays on it and its new reason is read when it is
  next reached. A change that removes nothing focused moves no focus. When the budget confirmation closes
  because of such a change, focus moves to "Проверить" first and the status text is set after (#69's
  `checks.md` B6, B23), because the page behind an open modal is inert. Every such transition of the checks
  is listed with its focus target in `checks.md` "Background changes and focus" (B1-B35), from #37 the
  mentor controls' in [A71-7](#A71-7) and [A71-8](#A71-8). The same order
  resolves a return target that is gone (next bullet).
- Focus when a focused alert disappears: after "Продолжить работу" (F10.2) focus returns to the element
  that had it before focus entered "Уведомления", or, if there was none, to the R3 landing of the shown pane's
  region. If that element is gone or no longer focusable when the warning closes (an answer to a quiz send
  replaced the busy button or the options with the quiz review; P8 removed "К окружению"), focus goes where the
  rule above sends it for the place the element was in. The page's other focus returns (a menu closing to its
  trigger, the reset dialog to "Действия", the budget confirmation to "Проверить") go to controls that are
  always rendered while the menu or dialog is open ("Действия" and the user menu button in every state,
  "Проверить" by R1). When the environment stops (F10.3) while focus is in the idle warning, focus moves
  as item 5 of the rule above says: "Запустить снова", or the switch tab "Окружение" in one-pane mode with
  "Урок" shown (its name then ends in "остановлено"); from #525 on the theory and quiz steps "Открыть
  практику". Focus inside the warning's copy in the theory dialog: `reference-structure.md` A764-5. The F2.1 alert disappears only by leaving the page.
  The quiz notice disappears, silently, when the Квиз panel becomes shown, when focus or a pointer press
  moves into the shown panel, or when "Отправить ответы" starts a send; a later away-answer replaces it in
  the same container (only its title text, so focus on "Открыть квиз" stays). If focus is in it when it
  goes (read at `pointerdown`): a press on any focusable element in the panel keeps that element's own focus
  rule: a control that changes the view ("Назад", "Далее", "К отправке", "К вопросу 1", a navigator question
  button, a summary entry) moves focus where it always does (the new question's heading or first option, or
  "Перед отправкой"), and every other element ("Отметить вопрос", an option, the review switch, "Ответ и
  пояснение", "Отправить ответы", `tabindex="-1"` targets included) takes focus by script ("Отправить ответы":
  the busy button); only a trigger that is not such a press moves focus to the quiz result block or send error ("Открыть квиз"'s target, `quiz.md` "Quiz notice
  (P9)").
- Focus when an activated control removes itself (R1 and R2 share this rule; R1 keeps a blocked control in
  place, so this is only about a control the new state replaces): a status-bar action ("Повторить",
  "Запустить снова", "Переподключиться", "Открыть здесь", "Открыть новый сеанс") moves focus to what the R3 table names for
  the region's new state (for example "Действия" while starting); from #40 "Перезагрузить редактор" (F12),
  which is in the Редактор panel, not the status bar, moves focus to the Редактор tab, which is always
  rendered; the check bar's "Переподключиться" (F13)
  moves focus to "Проверить", the R3 landing of "Проверка". A page-level "Повторить" moves focus to
  what replaced the block (`tabindex="-1"`, its heading when it has one), or, when the load fails again, to
  the error's own heading, and the `<title>` is the one of the page now shown (from #220 on the dashboard
  also [FB1](#FB1)-[FB7](#FB7)). The target of each
  page-level retry, per outcome, under the retry focus guard below the table:

  | Retry | Loads | Fails again | Loads, but the URL is a way into the not-found page (page inventory, not-found Route) |
  |-------|-------|-------------|----------------------------------------------------------------|
  | dashboard course error (until #220) | the Card heading (vocabulary row "Card heading"); `<title>` "Главная" | the error heading "Не удалось загрузить курс" (h2, `tabindex="-1"`, the Alert title, in the Card's place); `<title>` "Главная" | - (the dashboard URL names no course) |
  | dashboard progress section (until #220) | the section heading (the course line) | the section heading "Прогресс недоступен" | - |
  | dashboard course block, root and progress errors (from #220) | [RO1](#RO1), [RO3](#RO3), [RO4](#RO4), [RO6](#RO6) | [RO2](#RO2), [RO5](#RO5), [RO7](#RO7) | - (the dashboard URL names no course) |
  | catalog course error | the course h1; `<title>` the course title | the error h1; `<title>` "Не удалось загрузить курс" | the not-found h1; `<title>` "Страница не найдена" |
  | lesson course error | the lesson h1; `<title>` the lesson title | the error h1; `<title>` "Не удалось загрузить курс" | the not-found h1; `<title>` "Страница не найдена" |
  | lesson text load error | the reloaded tab panel; `<title>` unchanged | the error heading "Не удалось загрузить текст урока" (h2, `tabindex="-1"`, the Alert title, in the tab panel); `<title>` unchanged | - (the course was read) |
  | lesson check state (Проверки tab, from #34; #406) | the Проверки panel heading "Проверки" (h2, `tabindex="-1"`, B25's target); `<title>` unchanged | the error heading "Не удалось загрузить результаты проверок" (h3, `tabindex="-1"`, the Alert title, under the panel heading); `<title>` unchanged; a 401 is not a failure here: `checks.md` B35 | - (the course was read) |
  | lesson attempt history (F19, from #35; #72) | the history heading "История попыток" (h3, `tabindex="-1"`); `<title>` unchanged | the error heading "История попыток недоступна" (h3, `tabindex="-1"`) | - (the course was read) |
  | quiz load error (from #36) | the quiz panel heading (the check title); `<title>` unchanged | the error heading "Не удалось загрузить квиз" (h3, `tabindex="-1"`, the Alert title, under the panel heading); when the guard keeps focus where it is and the Квиз panel is shown, the quiz load status container says "Не удалось загрузить квиз" (list above, `quiz.md` "Loading"); `<title>` unchanged | - (the course was read) |

  The not-found h1 (`tabindex="-1"`) is the target in the last column because it is the heading of what
  replaced the block and it is read before "Открыть курс" (from #220 where [A218-12](#A218-12) shows it); the not-found page reached any other way does not
  move focus. Every "Fails again" target is a heading with `tabindex="-1"` that names the error (in the
  course, practice gate-unknown, text, quiz load and check-state errors the Alert title itself, in the catalog `#state-error`
  composition, `.alert-title` sized `text-sm`; in the progress and history rows the section heading; from
  #220 the targets of [RO2](#RO2), [RO5](#RO5) and [RO7](#RO7)), and
  never "Повторить" itself, because focus on an element that already has it fires no focus event (HTML focusing steps), so a screen
  reader would say nothing. The retry starts on "Повторить" (or, for the quiz, on the panel heading its
  loading state focuses) and ends on the heading, a different element, so the focus move is real and the
  heading is read with its level, also on a second, third or later failure whose text equals the first one's.
  A "Fails again" move needs no live container and no text gap, because no text is set for it; the containers a
  retry writes are the quiz load status container, for a quiz failure that the guard keeps from moving focus
  (list above), and from #220 the dashboard status container ([AN1](#AN1)). Pressing a page-level "Повторить" that stays rendered while its retry runs (every row except the
  quiz load error, whose loading state removes it) puts focus on it when the press did not, because a
  pointer press may not focus the button (Safari, MDN "Clicking and focus"), and the retry then starts on
  "Повторить" in every browser, so the "Fails again" move always goes to a different element. A `tabindex="-1"` heading is skipped by the `F6`
  landing (R3) and by Tab, so no landing and no Tab order changes; the next Tab from the heading reaches
  "Повторить".
  <a id="retry-focus-guard"></a>**Retry focus guard.** A retry's closing focus move (its "Loads" or "Fails
  again" target) is made only when focus is still on "Повторить", on `body`, or inside the block the retry
  belongs to, and the target is shown; otherwise focus stays where the learner put it (from #220 on the
  dashboard: [FB1](#FB1)-[FB7](#FB7)).
  When it is judged:
  [RG1](#RG1). The block: until #220 the dashboard course error's Alert and the dashboard progress section;
  `main` for the catalog and lesson course errors (from #220 the dashboard and catalog blocks: [RG2](#RG2));
  the text load error's tab panel, the Проверки tab panel for the check-state error (#406), the F19 history section, and for the quiz the Квиз tab panel (its
  heading, which the loading state focuses, included). Because a learner who moved on before the answer must not be pulled back: two panes,
  "Повторить" pressed, then a click into the terminal; a Shift+Tab to the top bar or the Квиз tab, whose arrow
  keys then keep working; an open menu, whose focus trap (Radix `FocusScope`) would fight a script focus move
  or close the menu. A hidden target cannot take focus at all (HTML focusing steps), so a retry that ends
  with its tab panel or pane hidden makes no move either. Nothing new is owed when focus stays: in every row
  but the quiz the error stays rendered, unchanged, while its retry runs, so a failure changes nothing on
  screen, and in every row a load that succeeds is page content, not a message about it; the quiz load
  error's loading state replaces the error with Skeletons, so a failure there is visible again and the quiz
  load status container says it (list above); a dashboard re-read from #220: [AN1](#AN1). The guard covers the "Loads" and "Fails again" columns; the
  not-found column keeps its statement here and is #95's (FU1). Sign-in's "Повторить" sends the form, so focus moves to "Войти", which reads "Входим..." (R1
  row).
- Focus never falls back to `body` inside a page; across a navigation to another page: [NV6](#NV6).

### R3: the `F6` cycle and where focus lands

This is the only statement of the region order; every flow refers to it. Decision A2 in the #50 design notes.

Regions on the lesson page whose course was read, each a `region` landmark with a heading (except
"Верхняя панель", the `banner`), in `F6` order (while the course cannot be read only "Верхняя панель",
"Уведомления" and `main` exist: the course-error row of the table below):

1. **"Верхняя панель"** (`banner`): "Академия", "Главная", "Курс" (not while the course id is unknown,
   R6), user menu. From #525 the header of `frame-and-steps.md` A525-8 ("Академия", "Меню", "Тёмное
   оформление", user menu) and the bullet "From #525" below.
2. **"Уведомления"**: only while it holds an alert (R2); skipped otherwise.
3. **"Урок"** (the left pane): in one-pane mode the switch "Урок / Окружение"; breadcrumbs, lesson header,
   prerequisite alert (F6.2), tabs Теория, Задание, Проверки (Квиз from #36, rule R6).
4. **"Проверка"** (the check bar): "Проверить" and its reason, then "К окружению" or "Переподключиться",
   and "Открыть результаты", when shown (in that order, R1; `checks.md` F13 keyboard path), the status
   line, the timer. Drawn under the left pane but a sibling of "Урок" in the DOM, not inside it.
5. **"Окружение"** (the right pane): in one-pane mode the switch "Урок / Окружение"; the status bar
   (status, status action, "Подробности", "Действия", the key hint), tabs Терминал (Редактор from #40) and
   the selected tab's panel (the terminal, or from #40 the Редактор panel, F12).

After "Окружение" the cycle wraps to "Верхняя панель". A region that does not exist in a state (table
below) is no stop.

- `F6` moves focus to the next region, Shift+`F6` to the previous one, from anywhere on the page,
  including from inside the terminal and, from #40, the editor ([A73-1](lesson-environment.md#A73-1)). Fallback chord with the same effect: Ctrl+Shift+. (next) and
  Ctrl+Shift+, (previous), matched by `KeyboardEvent.code` (`Period`, `Comma`), so it works under the
  Russian layout, where these are the physical keys Ю and Б; Ctrl, not Cmd, on macOS too. Why this chord:
  `lesson-environment.md` F9, "Leave key decision".
- While any menu or modal dialog is open (for example the user menu, "Действия", the reset dialog or the
  budget confirmation; the class is `quiz.md` "Open menu or modal dialog"), the cycle is off: the page
  consumes `F6`, Shift+`F6` and the chord, and focus stays inside. Esc closes a menu onto its trigger, and
  `F6` works from there (#106 items 9 and 11), because a modal keeps focus until it closes.
- Focus lands on the region's first focusable element in DOM order. Every region in every state has one,
  because disabled actions stay focusable (R1):

| Region | State | `F6` lands on |
|--------|-------|---------------|
| Верхняя панель | every state | "Академия" |
| Уведомления | session expired (F2.1), alone or with the idle warning or the quiz notice | "Войти снова" (the alert container comes first in the wrapper) |
| Уведомления | idle warning (F10.1), alone or with the quiz notice | "Продолжить работу" |
| Уведомления | quiz notice only (F15, from #36) | "Открыть квиз" |
| Уведомления | empty | no stop |
| Урок | two panes (from 1024 px), or full width with no "Окружение" region (the M0 lesson, a lesson without the `workspace` field), every state in which the course was read | the breadcrumb "Курс" |
| Урок, Проверка, Окружение | the course cannot be read (F7 error states) | no stop: none of the three regions exists; `main` itself is the stop instead, as on the pages below, and lands on "Повторить" |
| Урок | one-pane mode (below 1024 px, only when "Окружение" exists), either pane shown | the switch tab "Урок" (`F6` shows the pane if it was hidden) |
| Проверка | every state of a lesson with checks the platform runs: before a run, running (own or attached), result stream reconnecting or failed, environment creating, starting, stopped or failed, after a run, nothing to run (S3; a passed lesson for which a run would include no check, S12; a lesson "В процессе" for which a run would include no check while its quiz is open, the third case, `checks.md` "Nothing to run") | "Проверить" (enabled, or `aria-disabled` with its reason, R1) |
| Проверка | the M0 lesson; a lesson with no check the platform runs (no counted check, R6; its line "Платформа пока не проверяет этот урок..." is in "Урок" and not focusable) | no stop: the region does not exist |
| Окружение | one-pane mode, either pane shown | the switch tab "Окружение" (`F6` shows the pane if it was hidden) |
| Окружение | two panes: creating, starting, slow start, running, reconnecting, API key note | "Действия" |
| Окружение | two panes: Docker not running, image missing, start failed | "Повторить" |
| Окружение | two panes: stopped (F10.3), limits hit | "Запустить снова" |
| Окружение | two panes: environment rejected (another service version) | "Открыть курс" |
| Окружение | two panes: taken over | "Открыть здесь" |
| Окружение | two panes: reconnect failed | "Переподключиться" |
| Окружение | two panes: shell exited | "Открыть новый сеанс" |
| Окружение | two panes: session expired (F2.1 after a 401 to a request of this region: F9 error states, R2 [B37](#B37), [B38](#B38)) | the landing of the state whose text the status bar keeps, without its status action: "Подробности" when that state has it, else "Действия" (`lesson-environment.md` [A108-7](lesson-environment.md#A108-7)) |
| Окружение | the M0 lesson; a lesson without the `workspace` field | no stop: the region does not exist |

  In the status bar the order is status action, "Подробности", "Действия", then the tab list Терминал /
  Редактор, then (one more Tab) the selected panel's content: the terminal, or from #40 with Редактор
  selected the editor frame when it is shown, "Перезагрузить редактор" when the editor does not respond,
  and nothing in the panel's other states (`lesson-environment.md` F12, keyboard path). In one-pane mode the
  switch comes before all of them.
- **One-pane mode** (below 1024 px, down to 320 px, decision A8): "Урок" and "Окружение" share one area
  and the same order holds. The switch "Урок / Окружение" (a tab list of two tabs) is drawn at the top of
  the area and belongs to the shown pane's region as its first focusable element; the hidden pane is out of
  sight and unreachable by pointer, keyboard and the accessibility tree, so exactly one switch is in that
  tree (the app keeps it laid out, so the terminal keeps its fitted size, #106). When the cycle reaches the hidden pane,
  `F6` shows that pane and focuses its switch tab, so the order does not depend on the width. Arrow keys in
  the switch change the pane (WAI-ARIA tabs). Every control that moves focus into the other pane switches
  the area first: "К окружению" to "Окружение", "Открыть результаты" to "Урок". The check bar stays visible
  under the area at every width.
- On pages other than the lesson page the cycle is "Верхняя панель", "Уведомления" (if non-empty), `main`;
  in `main` focus lands on its first focusable element (dashboard: the card's button or "Повторить", or
  "Открыть курс", until #220; from #220 the "Rules (#218)" row "Tab order in `main`, `F6`"; from #525 the
  landing per state of `frame-and-steps.md` F32 keyboard path, with "Мои курсы" when no Card shows (from #764 the
  program's collapse button) and `main` itself while loading, #536; catalog: the first module link or "Повторить"; not-found: "Открыть курс"); with nothing
  focusable in `main` ("В курсе пока нет готовых уроков"; not-found while the course id is unknown), on
  `main` itself (`tabindex="-1"`). The lesson page whose course cannot be read follows this bullet too:
  its `main` holds only the course error, so `main` is the stop and lands on "Повторить". Sign-in, sign-up and reset-password have no top bar and no
  cycle; `F6` keeps its browser meaning there. Tab order alone also reaches everything on these pages.
- **From #525** (`frame-and-steps.md`). Frame pages: "Верхняя панель" ("Академия"), "Уведомления" (if
  non-empty), "Меню" (the sidebar `nav`, landing on "Главная"; no stop while the sidebar is folded into the
  Sheet), `main` (as the bullet above). Lesson step pages: "Верхняя панель", "Уведомления", "Урок" (the
  step content; on the theory and quiz steps it lands on the breadcrumb's first link), on the practice step
  "Проверка" and "Окружение" as above, then "Навигация по модулю" (the rail, landing on "Далее"; no stop
  below the rail breakpoint, where "Далее" is inside "Урок"; the rail is a `nav` after `main`,
  `frame-and-steps.md` A525-10). Both Sheets, "Меню" and "Уроки модуля", are modal dialogs named by their
  buttons: focus on the first link on open, Esc closes onto the button, the cycle is off while one is open,
  as for the menus above, and a press of a link closes it at the press (`frame-and-steps.md` "The two
  Sheets"). "Проверка" and "Окружение" exist only on the practice step,
  with the landings of the table above; the left-pane tabs Теория and Квиз are steps there (A525-18).

### R4: landmarks, skip link and Tab order

- Every page has one `main` (in a handover of [Loading on arrival (#302)](#loading-302), [LD2](#LD2) bounds the
  frames with none, and in an NV4 traversal LD2 as [NV4](#NV4) reads it; in every other navigation interval of
  [Between a navigation and its response (#335)](#nav-335), [NV1](#NV1) bounds them; on a document load this
  bullet holds as written); "Верхняя панель" and "Уведомления" are outside it. On the lesson page `main`
  holds the regions "Урок", "Проверка" and "Окружение" (regions inside `main`), except when the course
  cannot be read: then `main` holds only the course error (F7 error states) and none of the three regions
  exists (R3).
- The skip link "К содержимому" is the first element in the Tab order of every page; it moves focus to
  `main` (`tabindex="-1"`), so the next Tab reaches `main`'s first focusable element in whatever state or
  pane is shown.
- Lesson page Tab order when the course cannot be read: skip link; top bar; "Уведомления" when non-empty;
  "Повторить" (the only control in `main`).
- Lesson page Tab order in every other state (DOM order, the order of R3): skip link; top bar;
  "Уведомления" (when non-empty); then inside `main`: "Урок" ([switch, in one-pane mode] breadcrumbs ("Курс", module), lesson header
  ("Показать все"), prerequisite alert links (F6.2), the left-pane tab list, the tab panel); "Проверка"
  ("Проверить", then "К окружению" or "Переподключиться", and "Открыть результаты", when shown); in
  two-pane mode the split
  handle (F9.3), which sits in the DOM after "Проверка" and before "Окружение" and belongs to no region
  (no `F6` stop); "Окружение" in the order of R3. The prerequisite links are therefore the first controls
  after the lesson header, not the first of `main`.
- Inside a Теория or Задание tab panel each code block is "Копировать", then its `pre` only while the `pre`
  overflows (from #136, `lesson-environment.md` "Code blocks that scroll"); a code block that fits is one
  stop. In the Квиз panel a code block has no "Копировать", so it is one stop while it overflows and none
  otherwise: a prompt's block ("Код к вопросу") and, in the quiz review, an explanation's block ("Блок кода")
  (`quiz.md`, "Question block").
- One-pane mode with "Окружение" shown: Tab goes from the top bar (or
  "Уведомления") to "Проверка" and then to the switch at the top of the area. This is deliberate: the
  check bar is a sibling between the two panes in the DOM so that the `F6` cycle and the Tab order are
  the same at every width (R3); the check bar is drawn at the bottom, but it is short and always visible,
  so the jump back up to the switch is one predictable step. With "Урок" shown the switch comes first.
- **From #525** (`frame-and-steps.md`): Tab order is DOM order and follows R3 "From #525": skip link,
  header ("Академия", "Меню" when shown, "Тёмное оформление", user menu), "Уведомления" (when non-empty),
  the sidebar on frame pages, then `main`. On lesson step pages `main` holds the step content (on the
  practice step "Урок", "Проверка", the split handle, "Окружение" as above), and the rail follows `main`,
  outside it (`frame-and-steps.md` A525-10); below the rail breakpoint "Далее" and "Уроки модуля" come right
  after the h1 inside "Урок", and on the theory and quiz steps a second "Далее" is the last stop of `main`, after
  the text or after the quiz's result or review (A525-10, step end). The rail and the sidebar are `nav` landmarks
  with the names of R3.
- **Focus ring after a mouse click on a tab (decided in #83, #30 test report F3): accepted.** Radix Tabs
  focuses a tab trigger on `mousedown`, so in the app the first mouse click on a tab after load matches
  `:focus-visible` and draws the ring; later clicks do not; the prototype (proto.js) never focuses on
  `mousedown`, so it shows no ring. The design accepts the app's behaviour and asks for no dev change,
  because: (1) WCAG 2.4.7 requires a visible indicator for keyboard focus and forbids none for pointer focus,
  and the ring is the same 2px `ring` outline as every other ring, so nothing fails; (2) after the click the
  tab really holds focus and arrow keys, Home and End now move between tabs (automatic activation,
  `design/pages/lesson/acceptance.md`, "Tabs"), so the ring shows where the next key goes; (3) the rule "rings follow `:focus-visible`"
  (`design/system/README.md`, "Focus ring") stays true: the browser decides `:focus-visible`, and the two
  ways to suppress it both break something: cancelling the trigger's `mousedown` focus leaves focus where it
  was, so arrow keys no longer move between tabs after a click, and a hand-written pointer-modality flag on
  one component overrides the browser's heuristic there only, so tabs would behave unlike every other
  control. Tab triggers keep the global `:focus-visible` ring; no `:focus-visible`-only special case is
  added for them. The tester does not report it again.

### R5: lesson started

A lesson is **started** when the server has an attempt for it (a check run or a sent quiz) or has
recorded terminal input in its environment (the activity signal of F10, owned by #31, kept as a durable
per-lesson flag, #50 design notes P2), or from #40 input in the editor (`lesson-environment.md` F12 time
limits, [A73-5](lesson-environment.md#A73-5)). Opening the page, reading, and the automatic environment start
(decision A10) do not start a lesson. One rule drives both places that need it:
- lesson status, as the server stores it (`lesson_progress.status` through `storedOutcome`, ADR-0007
  "Amended by #101", rules 4 and 8): "Не начат" = not started (no progress row); "В процессе" = started and
  not finished; "Пройден" once every counted check (R6) is passed, and from then on for good: a check added
  later, a newly shipped kind, or such a check closing never reopens it (#101 D5, rule 4); "Не пройден" when no
  counted check is open and at least one is closed, for a lesson that was not "Пройден" (F14.4), and it
  goes back to "В процессе" if a counted check is open again after a deploy, or becomes "Пройден" if its
  closed checks left the lesson and every remaining counted check is passed (rule 4). A lesson with no
  counted check (the M0 lesson; in v1 a lesson whose checks are all of unshipped kinds, today 01/06, 02/05
  and 05/01) never becomes "Пройден" or "Не пройден" while it has none, so it shows "Не начат" or "В
  процессе", unless it was "Пройден" before a deploy removed its counted checks: the writer keeps
  `completed` whatever the new facts (`nextStoredStatus` in `rules.ts`) and the startup recompute runs on
  `completed` rows too (rule 7), so it stays "Пройден". Either way it counts in no course or module figure
  and is never the next lesson (rule 8, #101 D6). ADR-0007 rule 8 says such a lesson shows its status "(not
  started or in progress)", which rule 4 contradicts for that case (FU29, for Stepan). The server computes
  this status and every page shows it as received (the dashboard, the catalog, and the check bar's "Урок пройден" in either form / "Урок
  завершён: не пройден"), because two places computing it would disagree; ADR-0007 counts counted checks
  only (rule 1), so the pages and the server share one count;
- the dashboard button (F4.1): "Продолжить" when the next lesson is started, "Начать" otherwise.

Until #31 or #34 ships (the M0 lesson, `lesson-environment.md`) no lesson can be started, so every lesson
is "Не начат" and the button is "Начать". Recorded for #147, not redesigned: the app now writes the
terminal-input flag (`apps/web/lib/progress/lesson-started.ts`, a progress row "В процессе", also for a lesson
with no counted check), but no page reads progress before #35, so the pages still show "Не начат" and
"Начать" until #35.

### R6: features that have not shipped

A control appears only when the feature behind it works; a control that does nothing is a dead end
(assumption A15). In v1 these are not shown: the Редактор tab (#40; designed in `lesson-environment.md`
F12), the Agent tab (D6), the Квиз tab and
every quiz control (#36), the mentor controls and blocks ([A71-12](#A71-12), #37), the
budget confirmation, "Стоимость попытки: $N" and "Не пройдено: исчерпан бюджет $N" (#37, #39), recent
attempts, weak topics and attempt history (#35; every member by release: "Progress by release (#72)" below), the key block of a bug-hunt check (#613, `checks.md` F40). A check whose kind has
no shipped runner is not listed, not run and not counted in "Пройдено: N из M" or in the lesson status
(assumption A19, now ADR-0007 "Amended by #101", rule 1: such a check is "reported as not counted, never run
and part of no count"; the check-state read lists it with `isCounted: false`, and the UI leaves it out): v1
runs `command` checks (#34) and `bug-hunt` checks (#75); `quiz` arrives with #36, `rubric` with #37,
`hidden-task` with #39. A lesson with no check the platform
runs (no counted check) renders as a lesson with no checks: no check bar, no Проверки tab; from #34 it shows
the line "Платформа пока не проверяет этот урок, поэтому он не входит в прогресс курса" under the header
(`checks.md` "A lesson with no counted check"). The dashboard skips it (#101 D6, `dashboard.md` "Rule for "next
lesson""), except that from #34, when its module's row is in the count form, that row's module row caption
includes it in the number of the module's lessons the platform does not check yet (`progress.md` "Module row
caption (#308)", "When it shows"); the catalog lists it like any lesson. Release states
of the lesson page (the M0 lesson, v1): `lesson-environment.md`, "Lesson page by release".

**Before the catalog ships (#30).** No control whose target is a `/courses/...` route is shown until #30
ships that route, because a link to a missing route is a dead end (A15) and a link has no disabled state:
R1 covers actions with a visible reason, and the one-row top bar has no room for one. These controls are
the top-bar link "Курс", "Открыть курс", the dashboard Card button ("Начать" / "Продолжить", it opens a
lesson route) and module rows, the breadcrumb "Курс" and the module crumb. The catalog, the lesson page and
the not-found page ship with #30, so before #30 the dashboard is the only page with the top bar (sign-in
has none) and it shows only its "no ready lessons" content (`dashboard.md`, "Dashboard by release").
Before #30 an unknown URL shows the framework's default 404 page (#29 ships no not-found page, so it has no
top bar and English text); it is reached only by typing a URL and browser Back leaves it, so no flow dead
ends there.

Top bar by release. One rule for every page with the top bar: the bar is the same on every page of a
release, and a page added later takes the bar of the release it ships in, never a variant of its own.
The one exception is a course state, not a page: "Course id unknown" below. From #525 the header has one
page-type difference besides: "Меню" shows on every lesson step page and on frame pages only below the
sidebar breakpoint (`frame-and-steps.md` A525-8).

| Release | Pages with the top bar | Top bar, in Tab order after "К содержимому" | `F6` regions (landing) |
|---------|------------------------|---------------------------------------------|------------------------|
| before #30 (as #29 shipped) | dashboard | "Академия", "Главная", user menu | "Верхняя панель" ("Академия"); "Уведомления" ("Войти снова", only with the alert); `main` (`main` itself, nothing focusable) |
| from #30 until #220 | dashboard, catalog, lesson, not-found | "Академия", "Главная", "Курс" (left out on all four while the course id is unknown), user menu | R3: lesson page regions; other pages "Верхняя панель" ("Академия"), "Уведомления", `main` |
| from #220 (#218) | dashboard, catalog, lesson, not-found | [A218-3](#A218-3) | as from #30 |
| from #223 | the above and account | [A218-3](#A218-3); the user menu also holds "Аккаунт" | as from #30; account `main` lands on the "Имя" field |
| from #525 | the above, my-courses and the three lesson step pages (the lesson page's route redirects) | "Академия", "Меню" (lesson step pages; frame pages below the sidebar breakpoint), "Тёмное оформление", user menu; "Главная" moves to the sidebar (`frame-and-steps.md` A525-8) | R3 "From #525" |

"Главная" carries `aria-current="page"` on the dashboard, "Курс" on the catalog; the lesson page and
not-found put `aria-current` on neither top-bar link (from #525 the header has no `aria-current`; the
sidebar or Sheet item of the page shown carries it, A525-8). `F6` lands on "Академия" in "Верхняя панель" in
every release, because it is the bar's first focusable element and is never hidden, so no landing table
changes when "Курс" arrives.

**Course id unknown (#83).** One exception to "the same bar on every page", and it is a course state, not a
page variant: when `course.yaml` itself cannot be read, the course id is unknown, and every page with the
top bar (dashboard, catalog, lesson, not-found) leaves out "Курс" in the same request; the not-found page also leaves
out "Открыть курс". Why: every catalog link is built from the course id; a link to a guessed id (the URL's,
or a configured default) opens the not-found page or the same course error, a dead end (A15), and a link has no
disabled state (see "Before the catalog ships"); pointing "Курс" at `/` instead would give two names to one
target. When `course.yaml` parsed and a later file failed, the id is known and "Курс" stays: it opens the
catalog's course error with "Повторить", the same failure with its own retry, not a dead end. The whole
class of controls built from the course id, and what the exception does to each:

| Control | Page | When the course id is unknown |
|---------|------|-------------------------------|
| top-bar "Курс" | dashboard, catalog, lesson, not-found | left out (this rule) |
| "Открыть курс" | not-found | left out (this rule); `main` then has nothing focusable (R3) |
| "Начать" / "Продолжить", "Открыть курс" (Card), module rows | dashboard | not rendered: the course error replaces the Card and the progress section (`dashboard.md` F4 error states; dashboard `#state-error`) |
| module links, lesson rows, prerequisite note links | catalog | not rendered: the course error is all of `main` (F5 error states) |
| breadcrumb "Курс", module crumb, prerequisite links, status action "Открыть курс" (environment rejected) | lesson | not rendered: the course error is all of `main` (F7 error states) |

Only the first two rows are new behaviour; the other three follow from the course error states, which
already hold whether or not the id is known. The `F6` landing on "Верхняя панель" stays "Академия". The
prototypes draw the bar with "Курс" in every course-error state (the id-known case) and without it once,
in not-found `#state-no-course`.

**Progress by release (#72).** The "recent attempts, weak topics and attempt history (#35)" above are
designed in #72 (`progress.md` F18.3-F18.5, F19) and split over two releases, because before #37 nothing
writes a cost (Stepan, #72 architect brief, O3): #35 renders no cost element at all, #37 turns every cost
element on. The whole class, and what each release renders:

| Member | Page | Step | Before #35 | From #35 | From #37 |
|--------|------|------|------------|----------|----------|
| section "Последние попытки": h2, `ul`, row links (status icon, lesson title, date and time, attempt summary), the empty text "Попыток пока нет" | dashboard | F18.3 | not rendered | rendered | rendered |
| the attempt cost in a "Последние попытки" row ("Потрачено: ..." variants) | dashboard | F18.3 | not rendered | not rendered | rendered for an attempt that can spend (ADR-0007 item 11) |
| the row link target `?tab=checks&attempt=<attemptId>` | dashboard -> lesson | F18.3, F19 entry | no link exists | rendered | rendered |
| section "Где трудно": h2, `ul`, row links (check title, lesson title, "Закрыта: не пройдено" or the counter), the empty text "Пока нет проверок, которые не удаются" | dashboard | F18.4 | not rendered | rendered | rendered |
| the total "Потрачено на проверки и разборы: ..." (h2, its variants) and the note "Расход агента в терминале сюда не входит" | dashboard | F18.5 | not rendered | not rendered | rendered, "$0.00" included |
| section "История попыток": h3, `ul`, attempt rows ("№ N", date and time, attempt summary), plain items (no check result) and the panels (check title or id with "Этой проверки больше нет в уроке", status word, grader message, "Подробности") | lesson, Проверки | F19.1-F19.3 | not rendered | rendered | rendered |
| the empty text "Попыток пока нет. Нажмите "Проверить", когда будете готовы." | lesson, Проверки | F19 empty | rendered alone, as the tab's own empty state (F13) | under the h3 "История попыток"; from the first row of the first run (the stream's first event or a read that finds the run going; not at the press or the start answer) until the history re-read after that run returns, "Попыток пока нет" alone (`progress.md` F19 empty states) | as #35 |
| the error state: h3 "История попыток недоступна", "Повторить"; the history status container (R2, empty except, from #723, after a failed re-read of an empty history) | lesson, Проверки | F19 error | not rendered | rendered | rendered |
| the attempt cost in a history row ("Потрачено: ..." variants) | lesson, Проверки | F19.1 | not rendered | not rendered | rendered for an attempt that can spend |
| "Стоимость попытки: $N" in a history panel | lesson, Проверки | F19.2 | not rendered | not rendered | rendered when the result spends (#37 rubric, #39 hidden-task) |
| "Не пройдено: исчерпан бюджет $N" in a history panel | lesson, Проверки | F19.2 | not rendered | not rendered | from #39 |
| the mentor review in a history panel | lesson, Проверки | F19.2 | not rendered | not rendered | rendered (D3 designs the block) |
| hints in a history panel | lesson, Проверки | F19.2 | not rendered | not rendered | not rendered ([A71-11](#A71-11)) |
| the query parameter `attempt` (Navigation model, "Attempt deep link") | lesson URL | F19 entry | ignored | read | read |
| "Слабые темы", "Слабых тем пока нет" (#50) | dashboard | - | dropped: no release renders them | - | - |

Every other F18 and F19 statement holds in every release from #30, except the parts `progress.md` F19 tags "(from #723)" ("As #713 builds F19"): quiz attempt records in the history, the history status container's write, the re-read after a pending "Повторить" and the history baseline. The `F6` landings (R3) do not change in
any of these releases: on the dashboard `main` lands on the Card's button (from #220 the "Rules (#218)"
row "Tab order in `main`, `F6`"; from #525 `frame-and-steps.md` F32 keyboard path, which names the landing
when no Card shows), and the history is inside the "Урок" region.

### R7: attempt limits, known and unknown

The UI shows an attempt limit only when the server reports one for the check (from #68), and never infers
it from task.md prose, because a number the platform does not enforce would misinform. With a known limit
M: the counter reads "Неудачных попыток: N из M", the last-attempt warning "Осталась 1 попытка" shows while
exactly one counted attempt remains, and the check bar's end text carries it once. With an unknown limit,
or none: the counter reads "Неудачных попыток: N", no warning shows, and a check is closed only when the
server reports it. A quiz follows the same rule ("Попытка A из M" / "Попытка A", D2),
from #764 in exam mode only (reference-structure.md A764-17). A passed check never
closes and its later failures are not counted (S1); a closed check is final (S2). Every element it touches:
`checks.md` "Attempt limits". The few and many plural forms written out there ("Осталось 2 попытки",
"Осталось 5 попыток") are a record for a later change of S4, not UI text: nothing renders them.

### Mentor review and hints (#71)

The one statement of how F16 and F17 (`mentor.md`) behave, from #37. Each decision answers a question of
the #71 research note (`plans/71-mentor-review-research.md` §5, Q1-Q14, a working note like the #50 ones);
Stepan confirms the decisions, and where they depart from the note's defaults, in the #71 PR. No rule here
depends on the course, so "Several courses (#218)" is unchanged.

- <a id="A71-1"></a>**A71-1. When a review is offered.** "Разобрать с ментором" is in the open panel of a
  check row, the quiz check row excepted, whose check has a result, is not passed, and whose latest result
  is not a runner error; and in the closed quiz block (F15.6). It reviews the check's latest result, only
  on a press; once that result has a review block (A71-5), the button does not return for it. Because
  task.md promises "после 5 неудачных интерфейс предложит ментора" and "разбор с ментором" after a close,
  and the threshold field `attempts.mentorAfter` is optional (no module 04 check has it), so an offer from
  the first failure on reaches every check; every review is paid, so it runs only on a press (Q1); a runner
  error graded nothing the learner did; and a quiz in exam mode says which answers are wrong only once
  passed or closed (F15.4, F15.5), so an earlier review would tell what the quiz withholds (an ordinary quiz never
  closes, reference-structure.md A764-17, so it has no closed block to offer a review in).
- <a id="A71-2"></a>**A71-2. Consent and cost.** "Разобрать с ментором", the review's "Повторить" and each
  hint control open no dialog: each is described by "до $N" (visible, `aria-describedby`), $N the per-call
  budget of #37. A review adds to its attempt's cost and to the total (ADR-0007 item 11). Because a
  dialog per rung would double the presses of a four-level ladder (Q2).
- <a id="A71-3"></a>**A71-3. Grading is not a review.** A rubric check's grading is a check result of the
  run, under the run's budget confirmation: status word, grader message and score line (A71-4). A review of
  it is offered by A71-1 like any other. Because ADR-0007 stores the two apart (`check_results`,
  `mentor_reviews`) and one text in two places would be read twice (Q3).
- <a id="A71-4"></a>**A71-4. The score line.** In the open panel of a rubric check row, right before the
  grader message: "Оценка S%, нужно P%", S the latest result's `score` rounded down to a whole percent, P
  the check's `passScore` in percent. Shown only when the result passed with S >= P or failed with S < P;
  otherwise (a gate, a criterion at zero, an inverted rule) the grader message alone says why. Not in history
  panels. Because course text says "нужно 70%" and the stored score is a fraction; rounding down never shows
  a miss as reaching the bar, and a bar line next to a gated fail would misinform (Q4).
- <a id="A71-5"></a>**A71-5. The review block.** After a press the block, pending, takes the place of
  "Разобрать с ментором" (after the counter, the last item of `checks.md` "Open panel"; in the quiz, where
  F15.6 offers the button) or of its own failed form, and focus moves to its h4 "Разбор ментора"
  (`tabindex="-1"`). States: pending, the busy display (A71-7); done,
  the review text (data, verbatim, `pre` as the grader message), "Ментор не видел транскрипт работы с
  агентом" when the reviewed attempt has no transcript (Q13), "Стоимость разбора: $N" when the server reports
  a cost (`checks.md` "Money"); failed or timed out, the Alert "Ментор не ответил" with "Повторить" (A71-2),
  no countdown before (Q14); budget spent, the Alert "Бюджет на разбор исчерпан" with the cost line and
  "Повторить" (A71-2), no partial text. It shows the review of the latest result only; an older result's
  review is in the history (A71-10). No reply field. Because nothing stores a reply and each would be
  another paid call (Q5); the SDK's budget error carries no text and a Socratic text cut mid-sentence
  misleads (Q9); a spent budget is retried like a failure, and like a
  hint's (A71-6), because on a closed check or quiz no newer result ever comes (S2), so without it the
  review task.md promises after a close would be lost.
- <a id="A71-6"></a>**A71-6. The hint ladder.** In the open panel of a check row, the quiz check row
  excepted (hints for the quiz are not designed in #71), whose check is not passed and has a result, after
  the review block or its button, or after the counter when the panel has neither: h4
  "Подсказки", an `ol` of "Вопрос", "Направление", "Скелет", "Скажи прямо", each received level holding its
  hint (data, verbatim); then "Попросить подсказку" (nothing received: asks "Вопрос") or "Следующая
  подсказка" (one level above the highest received; not rendered once "Скажи прямо" is received), then
  "Скелет" and "Скажи прямо", each only while above the level that "Попросить подсказку" or "Следующая
  подсказка" asks; a level below the highest received is not asked again. A press puts the busy display
  (A71-7, `tabindex="-1"`) after the controls and their reason text and moves focus to it. The ladder holds the latest result's
  hints; a newer result starts an empty one. Lock: on a check with a known attempt limit (R7) that is not
  closed, every control that asks "Скелет" or "Скажи прямо" is `aria-disabled` with "Откроется, когда
  проверка будет закрыта" (R1, one text after the row). A failed call shows "Ментор не ответил" or "Бюджет на
  подсказку исчерпан" after the controls until the next press; the controls stay, and a press asks again (as
  S7 for runs, and the review's retry, A71-5). Because
  learning-process §3 names "подсказка", "скелет" and "скажи прямо", a hint answers the files as they are
  now, task.md locks these levels where they "выдали бы ключ", a check that never closes would keep a
  false reason forever (Q6, Q7), and on the pressed control, now `aria-disabled`, the new reason is read
  only when it is next reached (R2).
- <a id="A71-7"></a>**A71-7. Mentor controls.** The mentor controls are "Разобрать с ментором", the review's
  "Повторить" and the ladder's controls. During a run that includes the check, none of its mentor controls,
  block or ladder is rendered, as its grader message is not (`checks.md` "Open panel by status word"); when
  one of them held focus: R2 "Focus after a background change". A call and a run never overlap: while a
  call runs on a check that is not closed, "Проверить" is `aria-disabled` with "Дождитесь ответа ментора" (after "Результат проверки ещё не получен" and "Сначала войдите снова" in R1's order,
  and winning over the environment reasons as "Дождитесь окончания проверки" does; it never meets that
  reason, "Проверки завершены" or "Все проверки, кроме квиза, завершены", which leave no such check), and the server refuses a run then, and such a
  call during a run (A71-13 item 3). So the result a call answers stays its check's latest until the call
  ends, in every tab and across a reload; a closed check or quiz is in no run (S2), so its call blocks
  nothing. One call per check: until it ends, every mentor control of that check is `aria-disabled`. The
  busy display, one form for both kinds: "Ментор читает попытку" for a review (it reads the attempt),
  "Ментор готовит подсказку" for a hint (it reads the files), with the elapsed time (`role="timer"`, R2)
  counted from the request time the server reports, so every tab and a reload show the same time. Reasons,
  each next to its control, the ladder's as one text after its row (R1): with no mentor key, reported
  before any call (FU16), "Ключ API для ментора не задан" (Q10); during a call, "Дождитесь ответа
  ментора". One reason at a time: the key, the call, the lock (A71-6). The call goes on on the server when the page is left or
  the session expires (F2) and shows on return (Q12); it needs no running environment and is not activity
  for the idle stop (F10). Because a learner who only lacks a key must still find the
  feature (R1), two paid calls on one check help nobody, and a run under a pending call would leave a paid
  answer with no result on screen to belong to.
- <a id="A71-8"></a>**A71-8. A call's end and a refused press.** By A71-7 a call ends on the result it
  answers, so its outcome stands in that check's row panel or closed quiz block, shown or not. At the end,
  when focus is on `body` or inside that row panel or closed quiz block and the outcome is shown, focus
  moves to it and nothing is written: a done review to its text (`tabindex="-1"`), a failed or spent review
  to its Alert title (`tabindex="-1"`), a done hint to its level's item (`tabindex="-1"`), a failed hint to
  its error text (`tabindex="-1"`). Otherwise focus stays where it is (also with the row collapsed or its
  tab not shown) and the mentor status container says the outcome (A71-9). "Проверить" drops "Дождитесь
  ответа ментора" silently (R1). A press the server refuses by A71-13 item 3 (a mentor press, or a run
  asked while a call runs; only a tab that has not re-read shows such a control enabled) re-reads
  the check states as a visibility re-read does (`checks.md` B8-B11); a focused control the re-read removes moves
  focus by R2 "Focus after a background change". Because a 30-60 s call sends the learner to the terminal
  or another tab (Q11), a learner who moved on must not be pulled back, the outcome is said once, and after
  a refusal the page shows what the server holds.
- <a id="A71-9"></a>**A71-9. The mentor status container.** On a lesson page with the region "Проверка",
  one `role="status"` container (`aria-live="polite"`, visually hidden) inside "Проверка" after the status
  line, present and empty from load (R2). Texts: "Разбор готов: <check title>", "Подсказка готова: <check
  title>", "Ментор не ответил: <check title>", "Бюджет на разбор исчерпан: <check title>", "Бюджет на
  подсказку исчерпан: <check title>"; each no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the status
  line's or its own last text; emptied silently when a call starts. Because "Проверка" is never unmounted
  (the Проверки panel may be, FU15), and in "Уведомления" the text would add a landmark and an `F6` stop, as
  for the history error (R2). This replaces Q11's notice in "Уведомления".
- <a id="A71-10"></a>**A71-10. Reviews in the history.** In an open history panel (F19.2) a done review of a
  result follows that result's items in A71-5's done form, with no control; a pending or failed review is not
  shown there. Because the history records what was said, and a call is asked and retried in the check row.
- <a id="A71-11"></a>**A71-11. Hints are not in the history.** F19.2 lists no hint, though #37 stores each
  with the result it answers (A71-13 item 2), until a later DESIGN task draws them there, because the
  ladder's form has controls that a history panel must not have.
- <a id="A71-12"></a>**A71-12. Release.** Before #37 none of these is rendered, from #37 all: "Разобрать с
  ментором" (A71-1), the score line (A71-4), the review block
  (A71-5), the hint ladder (A71-6), the busy display and the mentor reasons, "Проверить"'s included (A71-7), the mentor status container (A71-9), reviews in
  history panels (A71-10). One boundary for every member, so no class table (R6).
- <a id="A71-13"></a>**A71-13. Requirements for #37.** (1) The server reports each check's per-call budget
  (A71-2) and, with each rubric result, `score` and `passScore` (A71-4). (2) A review is a `mentor_reviews`
  row with the attempt id of the result it answers and the check id (A71-5, A71-10); a hint is stored with
  the same two ids and its level (A71-6, A71-11), its storage a schema change of #37 in ADR-0007. (3) At
  most one pending call per check, a second request refused; no run while a call runs on a check that is
  not closed, and no such call during a run; a call names the result it answers and is refused unless that
  is the check's latest result and it holds no done review (for a review) or no done hint of the asked
  level (for a hint); each refusal a 409, as #34's lock; the check-state read reports, per check, the
  latest result's review and hints and a pending call with its kind and request time (A71-7, A71-8). (4) A
  mentor-key signal before any call (A71-7, FU16). (5) On a check with a known limit that is not closed the server refuses "Скелет" and
  "Скажи прямо", and the mentor names no per-item verdict, because a UI lock cannot bind what the mentor
  writes (`00-introduction/01-models-and-effort/task.md`: "не говорит, какая карточка или какой вопрос
  неверны"). (6) No streamed text; the whole body at the end, none after a budget stop (A71-5). (7) A call's end reaches an open page (A71-8). (8) A
  review reads the transcript of its own attempt only (#38).

## Several courses (#218)

From #220 (FU20). The normal states with several courses and the root error; the error and focus states
and F21: [Error and focus states (#222)](#errors-222), except `courses.md` "Requirements for #220" item 9.
From #220 the decisions and rules below replace
what this file and the other flow files state for the one-course app about the top-bar and breadcrumb
"Курс" and R6 "Course id unknown", the dashboard's Tab order and `F6` landing, the not-found action, its
landing and its way on, where F18.1-F18.2 sit ("Rules (#218)" row "course block", A218-6), and the
courses F18.3-F18.5 cover and the F18.3 and F18.4 row names (A218-13); from #220 the rules of
[Error and focus states (#222)](#errors-222) replace what they name. `courses.md` holds F20, F22, "Questions for #219" (Q1-Q10) and
"Requirements for #220". "#218 research §n" cites `plans/218-research.md`, a working note like the #50
ones.

From #525 (`frame-and-steps.md`): the course blocks of A218-1, A218-4 to A218-6 and the "Rules (#218)"
rows "dashboard order", "course block" and "Tab order in `main`, `F6`" give way to the one-course
dashboard of A525-14; "Другие курсы" (A218-14) leaves the course page (A525-15); the ways to a course page
(row "ways to a catalog") become the sidebar (from #764 the menu "Все курсы") or the Sheet "Меню", the my-courses rows and the course crumb;
A218-3 and A218-12 carry their own pointers.

### Decisions

- <a id="A218-1"></a>**A218-1. The dashboard is the course list.** `/` shows one course block per course
  of the root; no other page or route lists courses, except "Другие курсы" ([A218-14](#A218-14)) and,
  from #223, "Мои курсы" on the account page (`accounts.md` F26.3), which Stepan asked for. Because
  for few courses the dashboard already answers "what next", as on Coursera and Open edX (#218 research
  §5).
- <a id="A218-2"></a>**A218-2. The Card course.** At most one "Следующий урок" Card: the next lesson of the
  course with the newest learner activity (`courses.md` Q5) among the courses with a next lesson, else of
  the first of them in list order. With no next lesson anywhere, the end Card of the course chosen the same
  way among the courses with a counted lesson (#147, `dashboard.md` "Rule for "next lesson""): "Все уроки,
  которые проверяет платформа, пройдены" when each of its counted lessons is "Пройден", else "Все уроки,
  которые проверяет платформа, завершены"; with no counted lesson anywhere, no Card. Because G1 asks for
  one next step, "пройдены" would misinform about a closed lesson, and "доступные" would claim the visible
  lessons with no counted check, which cannot be passed (`dashboard.md` Empty states). Progress error:
  [ES3](#ES3). Until valmlord/academy#810 the page takes list order in place of the newest learner activity.
- <a id="A218-3"></a>**A218-3. No course link in the top bar.** "Академия", "Главная", the user menu; no
  "Курс", no course switcher; `aria-current` only on "Главная" on the dashboard. Because with several
  courses "Курс" has no single target (GOV.UK, #218 research §5). From #525 the bar is the header of
  `frame-and-steps.md` A525-8: "Главная" moves to the sidebar and the Sheet, which carry `aria-current`;
  still no "Курс" and no course switcher.
- <a id="A218-4"></a>**A218-4. A block's next lesson.** The next-lesson link "Следующий урок: <lesson
  title>" opens F4's next lesson within the block's course; a course without one has no link. Because a
  block speaks for its own course.
- <a id="A218-5"></a>**A218-5. No next-lesson link in the Card course's block**, because the Card holds
  that lesson.
- <a id="A218-6"></a>**A218-6. Module rows in every readable block**, at every course count, because one
  course keeps one layout (FU21).
- <a id="A218-7"></a>**A218-7. The course name.** `course.yaml` `title`, as is, wherever one course is
  named: the Card, the block heading, the course crumb, the catalog h1 and `<title>`, the "Другие курсы"
  links, the "Мои курсы" lines (from #223; from #525 the "Курс" cell of each my-courses row, a link or, for a
  course that cannot be read, plain text, `frame-and-steps.md` F31), the rows of A218-13, the dashboard status container text ([AN1](#AN1)). Because "Курс" does not say which course. Name fallback:
  [ES10](#ES10).
- <a id="A218-8"></a>**A218-8. The course crumb.** The breadcrumb reads course name / module title / lesson
  title, with no "Главная" crumb, because the top bar already links home (NN/g, #218 research §5).
- **A218-9, A218-10, A218-11:** retired, not reused; what they held is
  [Error and focus states (#222)](#errors-222).
- <a id="A218-12"></a>**A218-12. The not-found action.** "Открыть курс" only in way (4), where `F6` to
  `main` lands on it; in ways (1)-(3) no action, `F6` to `main` lands on `main` itself, and the top bar
  ("Академия", "Главная") is the way on (from #525 "Академия" in the header and the sidebar or Sheet
  "Меню", A525-8). Because in ways (1)-(3) any course would be a guess.
- <a id="A218-13"></a>**A218-13. Cross-course rows.** F18.3 and F18.4 list every course's attempts and
  checks, F18.5 sums them; with two or more course blocks a row's name adds the course name after the
  lesson title: "<lesson title>. <course name>. <date and time>. <summary>" (F18.3, from #37 the cost
  after it), "<check title>. <lesson title>. <course name>. <status or counter>" (F18.4). Because lesson
  titles can repeat across courses. Error form: [ES1](#ES1).
- <a id="A218-14"></a>**A218-14. "Другие курсы".** With two or more courses, the catalog ends, after the
  module sections, with a `section` labelled by its h2 "Другие курсы" and a `ul` of links to
  `/courses/<courseId>`, one per other course in list order, named by the course name, with or without a
  `ready` lesson; one Tab per link, no `F6` landing change. Because A218-3 removed a second way to each
  catalog (WCAG 2.4.5). Course error and root error: [ES7](#ES7), [ES8](#ES8).

### Rules (#218)

| Rule | From #220 |
|------|-----------|
| dashboard order | h1 "Главная"; the Card ([A218-2](#A218-2)); the course blocks in list order (`courses.md` Q5); after the last block F18.3, F18.4 (#35) and F18.5 (#37), rendered exactly when a Card is, except in the progress error ([ES3](#ES3)); where the progress error and the dashboard status container sit: [ES3](#ES3), [ES6](#ES6) |
| course block | a `section` labelled by its h2. Readable form (a course with a counted lesson, #147): the heading (the course name as a link to its catalog), the next-lesson link ([A218-4](#A218-4), [A218-5](#A218-5)), the course line (a `p` that labels the Progress, F18.1) with the Progress, the module rows (F18.2). Empty form (no counted lesson): the heading (the same link) and "В курсе пока нет готовых уроков" when the course has no visible lesson (`courses.md` Q6), "Платформа пока не проверяет ни один урок курса" when it has visible lessons and no counted lesson (#147, `dashboard.md` Empty states). Error form: [ES1](#ES1); forms in the progress error: [ES3](#ES3) |
| root error | a root that cannot be read or holds no course (`courses.md` Q3): the Alert "Не удалось загрузить курсы" in the Card's place, no blocks, no F18.3-F18.5; its title: [ES2](#ES2); its retry: [RO3](#RO3), [RO4](#RO4), [RO5](#RO5) |
| loading | Skeletons for the Card and one block (`aria-hidden`; from #35 also F18.3-F18.5), because the number of courses is known only after the read; from #525 (no blocks, #536) one stack of seven `aria-hidden` Skeletons (`DashboardLoadingBody`), from #764 three lines in the first card, two in the second and two rows below the cards for "Программа обучения". Always two cards, because whether the course has a project is known only after the read; a course with no project then shows one (`reference-structure.md` A764-11). Notes-only in the dashboard acceptance (`frame-and-steps.md` "State budget per page"), because it holds nothing focusable, keeps the h1 and the status container, and its shape follows the order of the content. When it shows and what the page does during a handover: [LD1](#LD1)-[LD5](#LD5) |
| Tab order in `main`, `F6` | the Card's button ("Начать" / "Продолжить", or "Открыть курс" in the end Card); per block in list order (readable and empty forms) its heading link, next-lesson link, module rows; from #35 the "Последние попытки" rows, then the "Где трудно" rows; error states: [ES12](#ES12). `F6` to `main` lands on the first of these; a block is no `F6` stop |
| course of each control | dashboard: the Card's controls the Card course, a block's controls its course, an F18.3 or F18.4 row its lesson's course; catalog, lesson and not-found (the environment-rejected "Открыть курс" included): the URL's course, except the "Другие курсы" links |
| course crumb landing | the R3 table's "the breadcrumb "Курс"" is the course crumb ([A218-8](#A218-8)): `F6` to "Урок" lands on it in two panes or full width; in one-pane mode `F6` lands on the switch tab "Урок" and the course crumb is the next Tab. From #764: see reference-structure.md A764-16 |
| ways to a catalog (WCAG 2.4.5) | its block heading link, and the course crumb of its lessons or "Другие курсы" ([A218-14](#A218-14)); from #223 also its "Мои курсы" line; from #764: see reference-structure.md A764-16; one course with no `ready` lesson: the small-site note of Understanding 2.4.5; error form: [ES1](#ES1) |
| URLs | routes unchanged (`/courses/[courseId]`, `/courses/[courseId]/lessons/[lessonId]`); the course id is the directory name (`courses.md` Q1); no `/courses` route (not-found way (1), `courses.md` Q8); the not-found ways: page inventory |

### Loading on arrival (#302)

<a id="loading-302"></a>From #220. Each rule is stated only here; `dashboard.md` F4, R4, "Rules (#218)" row
"loading" and the #30-#335 dashboard acceptance (AC68, `git show 5f52c87:design/pages/dashboard/acceptance.md`) name it by id.
AC66, AC68 and AC73 in this file are always those notes'. Terms used by the rules (Vocabulary row
"handover (#302)"):

- The **activation** is a click on, or Enter from, "Академия" or "Главная" in the top bar (from #525 "Академия" in the
  header, or "Главная" in the sidebar or the Sheet "Меню", `frame-and-steps.md` A525-8) of a page other than `/` (the
  catalog, a lesson page, the not-found page; from #525 also my-courses and the step pages) whose navigation of this tab to `/` the router performs on the client:
  Next's `Link` handles the `click` and starts a client navigation. Both dispatch the link's `click` event, whose time
  is the activation's time. A press of these links that makes this tab load `/` as a new document (one before the link
  has hydrated, so `Link`'s `onClick` is not attached yet, or any other way) is no activation: it is a document load
  of `/` (below).
- A press **left to the browser** is a press on a link whose URL the browser opens in another tab or window, or
  downloads, while this tab keeps its page. For Next's `Link` it is a `click` for which Next 16.4.3
  `client/app-dir/link.js` `linkClicked` returns early: `isModifiedEvent` holds (Meta, Ctrl, Shift or Alt held, as in
  Cmd/Ctrl+click, Shift+click, Shift+Enter and Ctrl+Enter; the middle button; a `target` other than `_self`) or the
  link has `download`; on a plain anchor the browser decides by the same keys, button, `target` and `download`. Such a
  press is neither an activation nor an end: a handover under way goes on.
- The **previous page** is the page shown at the activation, known by its `main` element. The **dashboard's
  `main`** is the `main` the dashboard renders (in `(dashboard)/layout.tsx` since #309), whatever it holds.
- The **content** is what the dashboard read renders in the dashboard's `main`: a from-#220 state with a Card or
  course blocks (from #525 the Card, the course line and the program, `frame-and-steps.md` F32), or an error state of [Error and focus states (#222)](#errors-222).
- The **loading state** is "Rules (#218)" row "loading", in the dashboard's `main`.
- A **handover** lasts from the activation to its **end**. Every frame that shows the previous page's `main`, and
  every frame with no `main`, belongs to the handover and never ends it: [LD2](#LD2) and [LD3](#LD3) bound how
  long they may last. The end is the first of:
  - the first frame in which the dashboard's `main` shows the content;
  - the first frame whose `main` is neither the previous page's nor the dashboard's (a session that ended
    redirects to the sign-in page, `requireSession`);
  - the first frame of Next's own error page (an unexpected throw reaches it because no `error.tsx` exists under
    `(dashboard)`; not designed here). Next 16.4.3's default, `client/components/builtin/global-error.js`, renders
    `html#__next_error__` with no `main`; which of Next's pages a throw in a handover reaches is not measured, so
    the page is known by its own element, and a frame with no `main` never ends the handover by itself;
  - a press, before any of the above, that starts a navigation of this tab to another URL, not to a fragment of the
    current page (the skip link `#main`, the catalog's module links, the lesson's table of contents), or Back or
    Forward, or a press of "Академия" or "Главная" not left to the browser while the tab's URL is `/` (the FU31 case), at that press's time (a second activation starts a new handover). A press left to the browser, a fragment
    link and a learner's focus move (Tab, `F6`) navigate this tab to no other URL, so they never end it.

[LD1](#LD1)-[LD5](#LD5) bind handovers only. Outside them, each with its reason:

- A document load of `/` (after sign-in, a reload, an address typed or opened, or a press of "Академия" or "Главная"
  that makes this tab load `/` as a new document, such as one before the link has hydrated) has no client navigation:
  the browser replaces the whole document, so it is no handover. Its loading state stays bound, as before #302, by
  [ES6](#ES6) and AC73 (the h1
  "Главная" with the dashboard status container right after it in `main`, empty on a fresh load), AC66 (`F6` to
  `main` and the first Tab after the skip link land on `main` itself in `loading` and `attempts-loading`; R3:
  nothing focusable) and the document-load check of AC68: seven Skeletons (#270 E1, until #35; from #35 also for
  F18.3-F18.5, `loading` and `attempts-loading`), each under `aria-hidden`, until the content.
  The Skeletons are `DashboardLoadingBody` (`components/dashboard/loading-body.tsx`), the Suspense fallback in the
  dashboard page since #334, which removed `loading.tsx`; `dashboard-loading.test.tsx` checks the h1, the empty
  container, no Tab stop and the seven hidden Skeletons of that fallback. LD1-LD5 are not required there, each for
  its reason. LD1 asks for the loading state per activation, and the document load already streams it (the page's
  Suspense fallback; #270 E1 checks it). LD2, LD3 and LD5 bound what a client
  navigation does between two pages, so they have nothing to bound here. LD4's h1, status container, `aria-hidden`
  and nothing focusable are the rules just named, in force already; its `<title>` clause serves the route announcer,
  which speaks only at a router tree change and so never on a document load (the browser takes the new document's
  own title). Only the clause of LD4 that would be new there, one set of Skeletons that stays the same elements
  until the content with no other state between, was FU31's question, together with focus and announcement after a
  document load; #335 settled that clause as [NV8](#NV8), which FU35 checks on #334's build.
- Back or Forward to `/`: FU31, because the press is in the browser's own controls, so no page handler marks the
  activation's time and AC68 could not time a handover, and Next may answer it from its router cache (#302
  research, spike S9, unmeasured).
- "Академия" or "Главная" pressed while on `/`: FU31, because what Next does for a same-URL press is unmeasured
  (#302 research, spike S8), and whether that press should re-read the dashboard (a fresher status) or keep it (no
  Skeletons over the learner's own dashboard) is a choice that needs the measurement. "Повторить" is a refresh,
  not an activation.

FU30 (#334) built what AC68 checks, and names a handover outside it in which the app can still miss [LD3](#LD3).

| Id | Rule | Why |
|----|------|-----|
| <a id="LD1"></a>LD1 | The loading state shows in every handover until its end, unless the content renders first, whether or not the link's prefetch of `/` has ended before the activation. "Shows" means [LD2](#LD2)-[LD5](#LD5) hold for the handover. A change that only makes one kind of handover rarer (an earlier, longer or renewed prefetch) does not meet the rule, because the rule holds per activation | AC68's "while the dashboard loads" names no trigger, so it already covered every activation. The early case is an activation while the page prefetch of `/` (AC68 defines it) is in flight. #270 met the rule after the prefetch and, in #270's runs, showed a page with no `main` in the early case; from #309 until #334 that state was an empty `main` (#334 research, section 1, on the build #334 started from). #334's shipped shape showed the loading state in the early case (#334 research, section 3), with the known limit in FU30 "Settled by #334". Once the links to `/` send no page prefetch (FU30 "Decided by #495"), the early case does not arise from them; the rule stays, because it holds per activation, whatever a later build prefetches. #302 feared the early case was the usual keyboard path, because it read that a prefetch entry expires after 5 min, that focus does not renew it and that a "Повторить" drops it (#302 research, section 1). #334 measured that it is not: after an expiry, Tab to "Главная" sends no request and Enter sends only the navigation, and the loading state came at 22 to 26 ms (a #334 trial build with an in-page Suspense that kept `loading.tsx`, read not held); a "Повторить" starts a new page prefetch of `/` that ended 14 to 24 ms later, so only an activation inside that window is early. The early case comes with the first viewport entry after a load, a hover, or right after a refresh (#334 research, sections 2 and 5). Scoped to "after the prefetch ended", the rule would leave the early case with no loading state and no test |
| <a id="LD2"></a>LD2 | At most one `main` (R4) in every frame of a handover: the previous page's, or the dashboard's in the loading state or with the content. Frames with the top bar and no `main` total at most 100 ms per handover | without `main` the skip link has no target (R4), `F6` finds only "Верхняя панель" (R3), the dashboard status container is absent ([ES6](#ES6)), and the page is a frame-only skeleton, which NN/g advises against (#302 research, section 5). 100 ms is Nielsen's limit for a response felt as instantaneous (research, section 5): a shorter gap reads as the swap itself, too short to read or to act on by choice. A bound of zero would forbid even one frame of the router's swap, which nobody can see, and would make the rule untestable at a 16.7 ms frame |
| <a id="LD3"></a>LD3 | The first frame of the loading state or the content comes at most 1 s after the activation; until then the previous page's `main` may stay, and no later frame of the handover shows it | Nielsen's 1 s limit keeps the flow of thought, and under 1 s no loading indicator is needed (NN/g, research, section 5); past it, a page that does not change gives no sign that the press worked, because the top bar links give no pending feedback (not designed here, FU31). Once the dashboard has shown, the previous page coming back would read as the press undone |
| <a id="LD4"></a>LD4 | In a handover, the loading state's `main` holds the h1 "Главная", the dashboard status container ([ES6](#ES6)), empty, and the Skeletons (`aria-hidden`), nothing focusable, so the skip link and `F6` to `main` land on `main` itself (R3, AC66). The page `<title>` is "Главная" in every frame of a handover's loading state. Every frame of the handover with the dashboard's `main` shows the loading state or the content, and from the first frame of the loading state until the content the Skeletons are the same elements, in the same number and boxes: no Skeleton replaced, no other state between | [ES6](#ES6) puts the container in every state, so [AN1](#AN1) never writes into a container inserted with its text (R2); a swap from one set of Skeletons to another shows nothing new, restarts the pulse and reads as a flash. The title names the page shown (WCAG 2.4.2): the previous page's title would name a page that is gone, and the router announces the title only when it has changed at a router tree change ([LD5](#LD5)), so a title that changes only with the content may never be announced |
| <a id="LD5"></a>LD5 | Nothing on the page moves focus during a handover. Until the learner moves focus, `document.activeElement` stays the element the activation left it on, and becomes `body` only when that element leaves the document with the previous page's `main`. After Enter or a click in Chromium that element is the activated link; a mouse click in Safari or Firefox does not focus a link, so there it is whatever had focus before (R2's retry text, MDN "Clicking and focus"). After a learner's move (Tab, `F6`, the skip link) focus stays where the learner put it, or `body` once that element has left the document with the previous page's `main`, including on `main` across the swap from the loading state to the content (#309). The page adds no announcement: the Skeletons are hidden and the status container stays empty ([AN1](#AN1) writes it only after a re-read). In a handover that shows the loading state or the content, the router's route announcer says "Главная" once, at most 1 s plus one frame after the activation, and nothing else from the activation until the later of the handover's end and 1 s plus one frame after the activation, also when that announcement comes after the handover's end. This time bound, not [NV7](#NV7)'s bound of the frame after the arrival frame, binds the announcement in a handover and in an [NV4](#NV4) traversal | the top bar is shared by every page, so the link stays mounted, and the app moves focus on no client navigation (#302 research, section 2); a focus move on the dashboard alone would make it unlike every other page, and focus after a navigation on every page is FU31's question. A learner's own move is not the page's: the skip link and `F6` land on `main` itself in the loading state ([LD4](#LD4), AC66), and main's e2e "main keeps focus when the dashboard replaces the loading fallback of a held navigation to / (#309)" checks that `main` keeps that focus when the content replaces the loading state. With focus kept and nothing added, the announcer is the only sign without sight that the press worked (WCAG 4.1.3). Per Next 16.4.5 `client/components/app-router-announcer.js` it reads `document.title` in an effect on each router tree change and, when that title differs from the one it read at the last tree change, sets it as its text; setting the text it already holds changes nothing, so nothing is spoken. [LD4](#LD4)'s title therefore gives exactly one announcement when, at the activation, neither the title the announcer last read nor the text it holds is "Главная". This design cannot guarantee that. It holds when the previous page's title reached the announcer at a tree change, but Next 16.4.5 streams metadata on client navigations too (`server/base-server.js`, `shouldServeStreamingMetadata`, true for every user agent that is not an HTML-limited bot), and the catalog and lesson titles come from async `generateMetadata`, so after a client navigation from `/` (the dashboard, the Card, a lesson) that title may land after the tree change and the announcer may still hold "Главная". The requirement stays: AC68 reaches the previous page by a document load and by a client navigation from `/`, FU30 stops if no mechanism meets it there (stop item 2), and the cause, outside the dashboard, is FU33. The announcement is bounded by time only, not by [LD3](#LD3)'s first frame or by the handover's frames, because no number of frames is guaranteed: React runs the effect that reads the title in a task of its own after the commit of the tree change, and the render of the text it sets in another, and the browser can render a frame before each, so #400 recorded the text two frames after LD3's first frame and found nothing in React or Chromium that limits the count (#400 research, sections 2 and 3, on Next 16.4.5). The same reason holds against [NV7](#NV7)'s bound of the frame after the arrival frame, so in a handover and an [NV4](#NV4) traversal the announcement meets LD5's time bound instead. The bound is LD3's 1 s, because the announcement is the sign without sight that the press worked, which LD3 gives on screen within 1 s; #400 measured it at most 254 ms after the activation in 408 handovers, a 4x CPU throttle included. "Plus one frame" because the rule is checked on rendered frames, and a text set just before 1 s shows first in the frame after it. The content can come before the announcement, with or without a loading frame, so "nothing else" runs to the later of the handover's end and 1 s plus one frame |

### Between a navigation and its response (#335)

<a id="nav-335"></a>What every page with the top bar shows from a navigation until the target page has rendered,
and where focus and announcements go on every arrival. Each rule is stated only here; R2, R4, `dashboard.md` F4,
FU31 and the follow-up drafts name it by id. "Research §n" and the Next facts N1-N10 cite
`plans/335-nav-loading-research.md` (a working note like the #50 ones), read on Next 16.4.5, the version `main` pins
since #329. FU34 and FU35 build what the app does not meet yet. Terms (Vocabulary row "navigation interval (#335)"):

- The **path** of a URL is that URL with its query and its fragment removed. Two URLs name the same page when their
  paths are equal; the query and the fragment name a view or a place inside it (a lesson's tab, a heading).
- The **shown URL** is the URL of the page whose `main` is shown, with its fragment removed and its query kept
  ("Войти снова" and a reload need the lesson's tab), so its query always names the view shown. It is set in each
  frame in which a `main` other than the last one shown appears (a document load's first frame with a `main`, an
  arrival frame) to the tab's URL (`location.href`) in that frame, fragment removed; after that only the page shown
  changes it, by changing its own view: in v1 only a lesson tab selection (the only control of the app that writes
  the URL itself, research §2), which sets the shown URL's `tab` to the tab selected in the frame that shows its
  panel, whether or not [NV9](#NV9) binds, and writes that URL into the tab's URL only while NV9 does not bind. A
  fragment, a `popstate`, the start of a navigation and a "Повторить" never change it. The path of the tab's URL
  differs from the shown URL's path only from a traversal's start until a `main` other than the page left's appears,
  because the browser changes the tab's URL at `popstate` and the target page shows later, while a link navigation
  changes the tab's URL with the frame that shows the target (research N5). With equal paths, the tab's URL, fragment
  removed, differs from the shown URL only after an in-page traversal to an entry with another query (a tab selected
  while NV9 bound included), until the frame after its `popstate`, by which [NV5](#NV5) has the page write the shown
  URL's query onto that entry.
- A **fragment link** is a link whose `href` attribute is `#` and an id: in v1 the skip link (`app/layout.tsx`), the
  catalog's module links and the lesson's table of contents, all plain anchors. It names a place in the page shown.
  A press on it is no navigation: focus and scroll go where that page's rule sends them (R4 for the skip link,
  catalog AC4 for a module link, from #764 with the target of `reference-structure.md` A764-13, the table of
  contents its section heading). While [NV9](#NV9) does not bind, the
  URL and history change as the browser changes them: the skip link and a module link add an entry with the fragment
  (after the skip link on `/` the tab's URL is `/#main`); the table of contents adds none once hydrated. While NV9
  binds: [NV9](#NV9).
- A press, not left to the browser ([Loading on arrival (#302)](#loading-302)), on any link other than a fragment
  link and "Выйти" (below) is one of the following, by the path of the link's URL against the shown URL's path. A `Link` whose URL has the path of the page
  shown and a query or a fragment is not designed here: none in v1 points to the page it is on.

  | Path of the link's URL against the shown URL's path | a Next `Link` that has hydrated | a plain anchor, or a `Link` before it has hydrated |
  |---|---|---|
  | different | link navigation (a client navigation, research N1, N2) | the browser loads the URL as a new document: a document load when that page has the top bar ("Войти снова" loads sign-in) |
  | equal | press of [NV5](#NV5) | as in the row above |

  So "Академия" or "Главная" (`/`), once hydrated, pressed while the dashboard is shown (the tab's URL `/` or
  `/#main`) is a press of NV5, and pressed while any other page is shown a link navigation, also while the tab's URL
  is already `/` (a traversal to `/` that has not arrived); before hydration either press is a document load. The
  dashboard's module rows (`course-progress.tsx`) and the lesson's module crumb (`lessons/[lessonId]/page.tsx`) are
  `Link`s to `/courses/<id>#<moduleId>`, a catalog, pressed on another page: link navigations like any other, whose
  target page is the catalog and whose arrival frame is the first with the catalog's `main`; the shown URL after it
  is the catalog's URL without the fragment, and the module heading focus of catalog AC4 (from #764: see
  reference-structure.md A764-13) is its arrival move ([NV6](#NV6)). Every link the app renders in v1 falls in one category (grep of `apps/web` for `<Link`, `<a `
  and `href=`): fragment links (the skip link, the catalog's module list, the lesson's table of contents); `Link`s
  by the table ("Академия", "Главная"; the dashboard's block heading, next-lesson link, module rows and Card; the
  catalog's rows, prerequisite links and "Другие курсы"; the lesson's course and module crumbs, prerequisite alert
  and the environment panel's "Открыть курс" when the environment is rejected; the not-found page's "Открыть
  курс"), each to another page's path except "Академия" and "Главная" on the dashboard; plain anchors by the table's last column ("Войти снова", the lesson's sources and the
  links of lesson Markdown, which in v1 all leave the app: no lesson text in `course/` links to an app path or
  a fragment). "Выйти" is none of them: its handler cancels the default and a server action redirects to sign-in,
  which has no top bar and is not designed here. A link navigation's **start** is the link's `click` event time
  (Enter dispatches `click` too). In v1 the only links to `/` are "Академия" and "Главная" (research §2), so every
  link navigation to `/` is a handover.
- A **traversal** is a Back or Forward (the browser's buttons, Alt+Left, Cmd+[, a swipe) to an entry of the same
  document whose URL's path differs from the shown URL's path, whatever way the entry was made (a link navigation, a
  fragment link, a tab selection that rewrote it). Its **start** is the `popstate` event's time; [NV3](#NV3) requires it
  to show that entry's page. Every other Back or Forward is no traversal:
  - to an entry of the same document whose URL's path equals the shown URL's path: an **in-page traversal**, no
    navigation, bound by [NV5](#NV5). In v1: between `/#main` and `/` while the dashboard is shown; between two
    entries of one lesson that differ in `?tab=` (the skip link adds an entry, a tab selection then rewrites its
    `?tab=`); between two of a catalog's module entries; a second Back or a Forward during a traversal that has not
    arrived, to an entry of the page left (the Forward back to the entry the held Back left);
  - to an entry of another document: a document load when the browser loads it anew, or a restore from the
    browser's own back-forward cache (`pageshow` with `persisted`, research N5), which is not designed here beyond
    the calls [NV2](#NV2) holds back (FU34, stop 6).
- An **NV4 traversal** is a traversal to `/` from another page whose `popstate` comes after the app has hydrated.
  One whose `popstate` comes before hydration can show its target only after hydration, if at all (research N5);
  [NV4](#NV4) says what binds each.
- A **document load** is a page with the top bar appearing in a new document: sign-in's return to `next`, a reload,
  an address typed or opened, a press the press table gives to the browser, a Back or Forward to an entry of another
  document that the browser loads anew (not a restore from its back-forward cache). The browser replaces the whole
  document.
- A **navigation interval** lasts from the start of a link navigation or a traversal to its **end**. The **page
  left** is the page shown at the start, known by its `main` element; the **target page** is the page at the link's
  or the entry's URL. The **arrival frame** is the first frame after the start that has a `main` other than the page
  left's. Every page renders its own `main` (the dashboard's in its layout, research §1), so the target page's is a
  new element (FU34, stop 3). The interval ends at the first of: its arrival frame; the first frame of Next's own
  error page, known by its own element as in [Loading on arrival (#302)](#loading-302); the start of another link
  navigation or traversal of this tab; for a traversal, an in-page traversal that [NV5](#NV5) says ends it; the page
  left's `pagehide` event (a document load, or any other navigation of this tab to a new document). An interval
  **arrives** when it ends at its arrival frame; one that ends any other way has no arrival. A handover's interval
  and an NV4 traversal's arrive at the first frame with a `main` other than the previous page's, which is
  [LD3](#LD3)'s first frame of the loading state or the content when the dashboard's `main` comes first; the handover
  goes on to its own end, the content. A press left to the browser, a fragment link, a press of [NV5](#NV5), a lesson
  tab selection (a URL write that adds no history entry), the query write of [NV5](#NV5) after an in-page traversal,
  a "Повторить" (a re-read of the page shown) and the learner's own focus moves (Tab, `F6`) start no navigation and never end one; an
  in-page traversal starts none and ends only what NV5 says.

| Id | Rule | Why |
|----|------|-----|
| <a id="NV1"></a>NV1 | In every navigation interval other than a handover and an NV4 traversal: no frame has more than one `main`; frames with the top bar and no `main` total at most 100 ms; and from the arrival frame on, no frame shows the page left's `main` until the first of the start of this tab's next link navigation or traversal and the document's `pagehide` | the reasons of [LD2](#LD2) and [LD3](#LD3), which set the same bounds for a handover and do not depend on the target page: without `main` the skip link has no target (R4), `F6` finds only "Верхняя панель" (R3), and the page is a frame-only skeleton, which NN/g advises against (research §3); 100 ms is Nielsen's limit for a response felt as instantaneous, and a bound of zero would fail one frame of the router's swap that nobody can see; the page left coming back after the target has shown reads as the press undone |
| <a id="NV2"></a>NV2 | In a navigation interval whose target page is not `/`, the page left stays shown until the end, except the frames with no `main` that [NV1](#NV1) bounds, and keeps working as it does on its own, except what [NV9](#NV9) and the next sentence stop: nothing replaces or covers it because of the navigation, no loading state and no pending sign on the pressed link or anywhere else. From the start of a link navigation or a traversal to another path (a handover and an [NV4](#NV4) traversal included) until the page left's `main` leaves the document or an in-page traversal ends a traversal from it, leaving it shown ([NV5](#NV5)), the lesson's environment server calls are held back (not sent): on the practice step the nine calls of the environment panel, on the theory and quiz steps the idle read and the activity record of "Продолжить работу"; a Back or Forward that the router does not run as a client navigation holds nothing ([Known defects (#335)](#nav-335-defects)). They are dropped when that `main` leaves, run at once when such an in-page traversal comes first, and rejected on a restore from the browser's back-forward cache, where a held-back start, restart or reset shows "Не удалось запустить окружение." with "Повторить" and a held-back terminal open retries as a lost connection does (`lesson-environment.md` F9); after a held-back "Продолжить работу" the next idle read that reaches the service shows the warning again while it holds; calls already in flight, the terminal connection, the check bar, the quiz and the rest of the page work as before. The arrival frame shows whatever the target page renders first: its content, its error state, or a loading state of a part of that page (the lesson's quiz, terminal or editor panels); no target page of this rule has a page-level loading state (the catalog since #336, FU32). No time bound is set; a wait past 1 s returns to design by FU34 stop 2 | the old page, not a page-level loading state, because the lesson has none by design (lesson acceptance: "No v1 state of this page draws a loading skeleton: the text loads with the route"; the busy states of its quiz, terminal and editor panels, `quiz.md` "Loading", `lesson-environment.md` F8.2 and F12.2, are parts of the page and stay as their own rules draw them), the not-found page has none, and the catalog has none since #336 (catalog acceptance, "No loading state (#336)": its course read decides the 404 and must end before any fallback renders), so a rule that gave each target a page-level loading state would design three pages here; and Skeletons that flash on a navigation under 1 s are what NN/g says is not needed (research §3). Keeping the page left is what Next aims at, per the #335 research (N2): a link navigation runs in one React Transition, which keeps revealed content instead of hiding it (research §3); whether the app gets it is FU34 stop 1. No pending sign, because a sign of waiting is a status message (WCAG 4.1.3 names "the waiting state of an application", research §4), so a visual sign alone is not enough, and a non-visual one needs a live container that R2 does not give these pages (a text in "Уведомления" makes it a landmark and an `F6` stop); that cost pays only for waits past Nielsen's 1 s, which nobody has measured, so FU34 stop 2 brings it back with the measurement. No upper bound, because nothing but a frame-only page could replace the page left, which [NV1](#NV1) bounds to 100 ms. The environment calls are held back because Next 16.4.5 joins a server action sent while a navigation is under way to that navigation and shows the target page only when the action ends: with the navigation slowed 1.5 s and the page left's environment start held 4.8 s and sent after the click, the target page's h1 came at a median 5408.6 ms against 1591.9 ms with the slowdown alone (#451, 12 runs each); a handover is included because the same join would hold the dashboard past [LD3](#LD3)'s 1 s (read from the mechanism, not measured). Cost, accepted for #451: a press that makes one of these calls does not reach the service until the hold ends: 55 to 140 ms on an idle host for a link navigation (#451), longer when the server or the browser is slow (#488); in a handover up to [LD3](#LD3)'s 1 s, longer in FU30's known limit until the links to `/` send no page prefetch; in a held Back, a wait past 1 s in FU34's spike returns to design by its stop 2. "Keeps working as it does on its own" includes a lesson tab selection during a link navigation from that lesson: the navigation still arrives, and the lesson's entry gets the `?tab=` as it would with no navigation under way (FU34 builds it) |
| <a id="NV3"></a>NV3 | Every traversal shows its target page, whatever way its entry was made, by a client navigation (never a reload of the document), bound by the rules of a navigation interval ([NV1](#NV1), [NV2](#NV2), [NV6](#NV6), [NV7](#NV7), [NV9](#NV9); to `/`, [NV4](#NV4)). A target page with the top bar shows as a read made after the traversal's start renders it at the entry's URL (on a lesson, the tab its `?tab=` names), never a copy kept from an earlier visit (research N6) | the learner cannot see which entries a fragment link added, so a Back that changes the URL and shows nothing reads as a broken button, and leaves the page shown under a URL that names another page. A reload instead is a document load, which [NV6](#NV6) and [NV7](#NV7) bind otherwise (focus where the browser starts it, no route announcement), so that one Back would behave unlike every other. The entry's URL decides the view because the shown URL's query names the view shown, so a reload and "Войти снова" reopen what the learner saw. Today's app misses this rule in three cases: [Known defects (#335)](#nav-335-defects); the mechanism is dev's (ADR-0006). The copy is the page as last rendered: after the learner passes a check, Back to `/` shows a Card naming the lesson just passed, and the catalog a status the server no longer holds, against `dashboard.md` "Rule for "next lesson"" (the dashboard, the catalog and the check bar show one status); F4's loop (the Card, the lesson, a pass, Back) meets it every time, and after "Выйти" a Back may show a signed-in page with no request (research §5, unmeasured). A re-read after showing the copy would change content under the learner with no focus rule (R2's cover changes inside a page, [RR1](#RR1) a "Повторить") and no announcement rule ([AN1](#AN1) says errors only). Cost accepted: Back is no longer instant; the page left stays until the target renders ([NV2](#NV2)), or `/` shows its loading state ([NV4](#NV4)). The prior art on Back as "where I was" (research §5, the Navigation API restoring scroll on a revisit) is about the scroll position, which this rule does not set: FU34 stop 5 |
| <a id="NV4"></a>NV4 | An NV4 traversal meets [LD1](#LD1)-[LD5](#LD5) as a handover does, read with: the `popstate` event's time for the activation's time; the page left for the previous page; `document.activeElement` at `popstate` for the element the activation left focus on; LD1's prefetch clause and LD5's sentence on Enter and clicks name a link and do not apply. It ends as a handover ends ([Loading on arrival (#302)](#loading-302)), its content comes from a read after the start ([NV3](#NV3)), and [NV9](#NV9) binds the page left as it binds every page shown. A traversal to `/` from another page whose `popstate` comes before the app has hydrated is bound by [NV1](#NV1), [NV3](#NV3), [NV6](#NV6) and [NV7](#NV7), not by LD1-LD5 and not by NV9 | arriving at `/` by Back is the same arrival as by "Главная", so the learner meets one behaviour, and the sampler of AC68 of the #30-#335 dashboard notes (`5f52c87`) serves both once it starts at `popstate`, the first event a Back press gives the page (it has no page handler, research §5). A traversal whose `popstate` came before hydration can show its target only after hydration, which is the document load's time, not the navigation's, so LD3's 1 s from `popstate` would fail on correct behaviour; NV1's frames, NV3's read and the focus and announcement of NV6 and NV7 do not depend on that time. NV9 needs a script of the page left, and before hydration none has started |
| <a id="NV5"></a>NV5 | A press of NV5 (the press table in the terms) and an in-page traversal keep the page shown as it is: no request, no re-read, no history entry, no announcement, and no focus move beyond what the browser does to the pressed link ([NV6](#NV6)) or, after an in-page traversal, what the page shown's own rule for its new fragment does (catalog AC4 on a hash change). A press of NV5 leaves the tab's URL, its fragment included, and the scroll position as they are; an in-page traversal changes them as the browser does for its entry, and when that entry's query differs from the shown URL's (on a lesson: the skip link, a tab selection, Back), the page shown keeps the view it shows (a lesson keeps the tab shown) and writes the shown URL's query (the tab shown, one selected while [NV9](#NV9) bound included) onto that entry, its fragment kept and no entry added, by the frame after `popstate`, so that a later "Повторить" leaves that query in the tab's URL. An in-page traversal replaces no element of the page shown (not its `main`, not a lesson's tab buttons), so focus stays where it was, except catalog AC4's move on a hash change, and never falls to `body` because of it. An in-page traversal ends a traversal under way that has not arrived, which then has no arrival; neither ends anything else. Everything after either (frames, focus, announcements) is what the rules binding the page shown require had it not come: on its own, that page's rules; in a handover under way, or an [NV4](#NV4) traversal that has arrived, [LD1](#LD1)-[LD5](#LD5) as they bind it (an NV4 traversal as NV4 reads them) up to the end it would have had; in another link navigation under way, that interval's rules up to its arrival | the learner is already on the page the link names ("Главная" carries `aria-current="page"` there, [A218-3](#A218-3)), and `/#main` is that page too: the fragment names a place in it, and dropping it would be a history write that shows nothing. The dashboard is read anew on every arrival (handovers, [NV3](#NV3)), and nothing done on `/` itself changes progress. A re-read in place would replace the Card and the blocks under the learner's focus with no focus rule and needs a measurement first (research §5, S8); Skeletons over the learner's own dashboard were rejected by [Loading on arrival (#302)](#loading-302). An in-page traversal goes back or forward over a fragment, a query, or a traversal not yet shown, never to another page, so the same holds for it. On a lesson it keeps the tab shown because a tab selection adds no history entry and "Back leaves the lesson as before" (lesson acceptance, "Left-pane tab selection writes `?tab=`"): showing the entry's tab would make Back undo a tab choice, which Back never does, and a new `main` would drop focus to `body` with nothing announced, the title being the same ([NV7](#NV7)). Writing the shown query onto the entry keeps the tab's URL, fragment removed, equal to the shown URL, whose query names the tab shown, a tab selected during a held Back included (term "shown URL"), so a reload and "Войти снова" (lesson AC17) reopen the tab the learner chose, and a later tab selection writes `?tab=` as it does on its own. A later "Повторить" must keep that query because a re-read that put the old one back (research N5 shows how one can) would make the next reload reopen a tab the learner did not choose. It ends a traversal not arrived because one it left behind would, arriving later, show its page under the URL of the page shown, which [NV3](#NV3) exists to prevent, while a link navigation under way adds its own entry when it arrives, so the page then shown is the tab's entry's page. Not a dead end in R6's sense: R6 hides controls whose feature has not shipped, and this link's target is the page shown. Cost: no refresh but the browser's reload, as on every page the app does not re-read by itself. Second cost, accepted: while a link navigation or a traversal from `/` has not arrived, the dashboard is still shown ([NV2](#NV2)), so a press of "Главная" there does nothing and cancels nothing; the learner comes back by Back or Forward once the target has shown. A press that cancelled would make one link do two things by a wait the learner cannot see, for a wait that stays under 1 s unless FU34 stop 2 fires. The handover clause is needed because the #302 section's fourth end ends a handover at this press and at any Back or Forward, which would leave the rest of the dashboard's loading unbound. Today's app differs from this rule for in-page traversals in ways read from the source and not measured; the FU34 issue lists them and builds the rule whatever way the entry was made, and FU35 builds it for a press |
| <a id="NV6"></a>NV6 | From the first frame of a document load of a page with the top bar, and from the start of every navigation interval, until the first of the start of this tab's next link navigation or traversal and the document's `pagehide`, the page moves focus only by a rule of `design/` that names the move and its trigger: the arrival moves, the module heading for a catalog URL with `#<moduleId>` (catalog acceptance AC4; from #764: see reference-structure.md A764-13) and the lesson's attempt deep link (`progress.md` A72-18, Navigation model "Attempt deep link"), and from #525 the step change's move to the new step's h1 (`frame-and-steps.md` "Focus after a step change"); and the moves that R2, R3 and the page acceptance files make on the page shown on their own triggers (a learner's action, a change inside that page), except in a handover and an NV4 traversal up to the handover's end, where [LD5](#LD5) allows none. A move no rule names breaks it, such as an h1 or a `main` focused on arrival or after hydration. The removal of a notice that leaves with the page left ([NV7](#NV7)) is no change inside the page shown, so R2's moves after a background change do not apply to it. In an interval `document.activeElement` stays the element that held focus at the start, or, after a later move by the learner (Tab, `F6`, the skip link) or by a rule of the page left itself (R2), where that move put it. The element at the start: after Enter on a link, the link; after a mouse click on a link, the link in Chromium and in Firefox on Windows and Linux, and whatever held focus before in Safari and in Firefox on macOS, which do not focus a clicked link (MDN "Clicking and focus"); after a traversal, whatever held focus at `popstate`. Focus becomes `body` when its element leaves the document with the page left: from the page left's `main`, from a menu or dialog the page left opened, or from a notice of the page left in "Уведомления" (in v1 the idle warning and its "Продолжить работу"; from #525 also the idle stop line and its "Открыть практику" on the theory and quiz steps, [NV7](#NV7)). An element that stays across the navigation keeps focus: the skip link, the top bar, a notice that stays in "Уведомления" ([NV7](#NV7)); from #525 the header, and the sidebar across a navigation between two frame pages, while the rail, the step header and a closed Sheet's links never stay (`frame-and-steps.md` A525-8, A525-10, "The two Sheets"). The next Tab from that `body` focuses one of: the skip link; an element of the top bar; an element of "Уведомления"; the first focusable element of the target page's `main`, when that `main` exists and holds one. On a document load focus starts where the browser starts it. In a handover and an NV4 traversal [LD5](#LD5) states focus until the handover's end; where the element LD5 names leaves the document with the previous page outside its `main` (the idle warning, a menu), LD5 names no outcome and this rule's `body` applies; the arrival and Tab clauses here bind them too | one policy for every way of arriving: [LD5](#LD5) already makes the page move no focus in a handover, and a rule that focused the h1 on other arrivals would make `/` reached by Back ([NV4](#NV4)), or the catalog reached by a link, behave unlike `/` reached by "Главная". The two listed moves exist because the learner asked for a place inside the page. The window ends at an event that comes after the page's scripts have run, not at a frame, so a move made after hydration or in a late effect falls inside it; it ends where the next navigation's own window starts. The route announcer names the page instead ([NV7](#NV7)), which it does for every target only once #337 has shipped: that is this rule's premise, and FU34, which waits for #337, returns this rule to design by its stop 7 if a title is still not announced on its build. Prior art against it: Sutton's user testing found focus on a heading the best experience (research §6); accepted, because LD5 rules it out on the dashboard and two policies would be worse. The `body` fallback is the one place R2's "never `body`" does not hold: that sentence is about changes inside a page, and here the page that held focus is gone with no element of the target in its place. The removal of the idle warning is the page left's going, not a background change on a page that stays, so R2's move to the shown pane's landing would put focus inside the target page, a page move this rule rules out (read from the app's code, unmeasured: today that removal would focus the target's `main`; FU34 checks and builds it). The Tab clause bounds the cost of that `body`: the learner restarts at the top or at the target's first control, never past it. Where Tab goes from such a `body` differs by engine and is unmeasured: FU34 stop 4 |
| <a id="NV7"></a>NV7 | The page adds no announcement because of a navigation, and the navigation writes into no live container. "Уведомления" is rendered by the shell (`(app)/layout.tsx`) and stays mounted, with its two containers, across every navigation between pages with the top bar: the session alert stays, with its "Войти снова" ([NV9](#NV9) for its URL); every notice of the page left leaves with it, in v1 the idle warning (from #525 also the idle stop line of the theory and quiz steps, `frame-and-steps.md` F36 time limits), no later than the frame after the first frame without the page left's `main`, and its removal is not announced. The target page's own live containers (R2; the dashboard's [ES6](#ES6)) mount empty with it, except the check bar's nothing-to-run text, which R2 renders as part of the page; what a page writes after it has mounted follows that page's own rules (R2), as after a document load. In a navigation interval that arrives, the route announcer (N4) says the target page's `<title>` once, no later than the frame after the arrival frame, when that title differs from the one it last read; an interval that does not arrive adds nothing of its own (the next navigation's rules apply; Next's error page is not designed here, as in #302). On a document load the announcer says nothing (N4), and the browser's own reading of the new document stands. A handover and an [NV4](#NV4) traversal: [LD5](#LD5) | with focus not moved ([NV6](#NV6)) the announcer is the only sign without sight that the page changed (WCAG 4.1.3; the title names the page, WCAG 2.4.2); per the #335 research (N4) it reads the title when the page changes, which the arrival frame shows, and speaks it with the next render, hence the frame after the arrival frame. The session alert stays because an ended session ends on every page (F2.1; the dashboard notes' notes-only list, AC10 of the #30-#335 dashboard notes at `5f52c87`), so it belongs to the tab, not to a page; the idle warning leaves because it names the lesson's environment, which only the lesson's panel watches (R2; `environment-panel.tsx` stops the watcher when it unmounts; from #525 every step page of that lesson watches it, `frame-and-steps.md` F36 time limits, so the next step page of the same lesson shows the warning again while it holds), so on another page it would name an environment nothing shows; a removal from a live container is not spoken, and nothing new is owed for it, because the page it belonged to is gone. Residual, until #337 (FU33) ships: the announcement is not guaranteed on any link navigation or traversal whose target's title comes from async `generateMetadata` (the catalog and a lesson page), the first client navigation after a document load included (from `/` to a lesson by the Card or a next-lesson link, from `/` to a catalog by a block heading). Per the #335 research (N9) that title can arrive after the page has changed, so the announcer reads the page left's title and says nothing or names another page: nothing when it already holds that title from its last read (on a document load it takes the title without speaking it, N4), the page left's title when its last read is older because an earlier navigation was itself silent, while focus may be on `body` ([NV6](#NV6)). That is NV6's premise, so it has a stop: FU34 waits for #337 and, on its own build, returns NV6 and NV7 to design by its stop 7 (research §6, F3, focus on the target's h1) if any such title is still not announced, whether #337 closed with a change or without one. Two targets with one title (the catalog's and the lesson's "Не удалось загрузить курс") are said once only, by N4's comparison; accepted, because both pages say the same thing |
| <a id="NV8"></a>NV8 | On a document load of `/`, from the document's first frame until the first of the start of this tab's next link navigation or traversal and the document's `pagehide` (a test observes it until its own window ends): every frame whose `main` is the dashboard's shows the loading state ("Rules (#218)" row "loading") or the content (the term of [Loading on arrival (#302)](#loading-302)); every frame of the loading state before the first frame of the content holds the same Skeleton elements, in the same number, as the first frame of the loading state: none replaced, no other state between; and no frame after the first frame of the content shows the loading state. Their number and `aria-hidden`: the document-load check of AC68 of the #30-#335 dashboard notes (`5f52c87`) | [LD4](#LD4)'s reason for the same clause in a handover does not depend on how the dashboard was reached: a second set of Skeletons restarts the pulse and reads as a flash, and the document load is the arrival after every sign-in and reload. Without the clause a double swap passes AC68 of the #30-#335 dashboard notes (`5f52c87`), which counts the Skeletons. Boxes are not required as LD4 requires them in a handover, because a document load can still move a box as styles and fonts arrive with no Skeleton replaced. A new clause, so LD4 and AC68 of the #30-#335 dashboard notes (`5f52c87`) stay as they are; it may constrain #334 (FU30), whose in-page Suspense, tried first, can stream the route's loading state and then the page's own set: FU35 checks it on #334's build |
| <a id="NV9"></a>NV9 | While the page shown has hydrated and the path of the tab's URL differs from the shown URL's path (in the terms: from a traversal's start until a `main` other than the page left's appears, also after a link navigation pressed in that time has ended the traversal), the page shown and "Уведомления" act on the shown URL, never on the tab's URL, and nothing of theirs writes the tab's URL or history, so the tab's history keeps the entries and URLs it had at `popstate` until the target page shows. In v1 this means: a lesson tab selection shows its panel, sets the shown URL's `tab` (term "shown URL") and writes no `?tab=`; a fragment link moves focus and scroll on the page shown as its rule says (the skip link to that page's `main`, R4; a module link to its heading, catalog AC4; the table of contents to its section) and adds no history entry; "Войти снова" in "Уведомления" (built from the URL, lesson AC17) names the shown URL, a tab selected during the hold included; the catalog's module heading focus (catalog AC4) acts on its own page's arrival, never on a `hashchange` of the traversal; a "Повторить" of the page shown makes no request, moves no focus and empties no container ([AN1](#AN1)), and a retry pressed before `popstate` moves no focus after it. Everything else of the page shown keeps working ([NV2](#NV2)) | bound by the paths of the two URLs, not by a navigation interval, because a link pressed on the page left during a held Back (the lesson's course crumb during a Back to `/`) ends that traversal while the page left is still shown under the target's URL. During a traversal the page left stays for a whole server read ([NV3](#NV3)) under the target's URL, and the URL and the history entry are the target's. Code that reads `location` there acts on the wrong page: the lesson's tab list builds the URL it writes from the tab's URL, so today a tab click writes `?tab=` onto the catalog's or `/`'s entry; a fragment link resolves against the target's URL, so the skip link adds an entry with the target's URL and `#main` and drops the Forward entries; the retry flag records the target's path (`retry-button.tsx`, its comment on Back and Forward). The shown URL keeps what the learner sees and what the controls do on one page; "Войти снова" returns the learner to the page they saw when they pressed it. Not the page left made `inert`: an inert element loses focus at once, so focus would fall to `body` at `popstate`, against [LD5](#LD5) as [NV4](#NV4) reads it (focus stays until its element leaves with the previous page) and against [NV6](#NV6). The lost "Повторить" is accepted: its page is leaving within the wait (FU34 stop 2 bounds the wait at 1 s), and a re-read racing the traversal's own read would have no rule for which lands first. Checked against LD1-LD5 for an NV4 traversal: a tab panel switch changes only the inside of the previous page's `main`, which LD3 lets stay, and the skip link still puts focus on `main`, LD5's learner move, the page left's until it leaves, then `body`. A press of any fragment link (the skip link, a module link, the table of contents) is a learner's move in LD5's sense, like the skip link: the learner asked for that place, so the focus it gives is the learner's, not the page's, and stays until its element leaves with the page left. The tab selected during the hold goes into the shown URL, not the tab's URL, so that when the hold ends with the lesson still shown (Forward to its entry, or a second Back to another of its entries, [NV5](#NV5)) the query written names the tab the learner chose, not the one shown before the hold. When the hold arrives instead, that choice leaves with the lesson and the lesson's entry keeps the tab it had: accepted, a choice made on a page that is leaving, and a later Forward opens the lesson at the tab its entry names, as a reload of that entry would. Before hydration no script of the page has started, so the browser follows a fragment link as it does: accepted, the window is the hydration time (NV4) |

<a id="nav-335-defects"></a>**Known defects (#335), open, owned by FU34.** Read from the source of the app and of the
Next version `main` pins, not measured. Today the app does not meet [NV3](#NV3) in three cases: (i) a Back or Forward
to an entry a fragment link added (the skip link, a catalog module link) does not show that entry's page: the skip
link on `/`, the Card, Back leaves the lesson shown under `/#main`; (ii) a Back or Forward from another page to a
lesson's entry whose tab was changed after the skip link can reload the whole document instead of showing the lesson
by a client navigation; (iii) after a tab selection on a lesson (from "Задание" to "Теория"), leaving the lesson (by
the course crumb, for one) and coming back with Back, or with Forward to such an entry, can show "Задание" under
`?tab=theory`. FU34 builds NV3 for all three, and
its issue holds the walks that reach each case and the other places, each unmeasured, where today's app may differ
from NV1-NV9.

## Error and focus states (#222)

<a id="errors-222"></a>From #220, at every course count, one course included; "from #220" in the flow files
means this. Each rule below is stated only here, and the flows and the other sections of this file name it
by id. Assumptions: `courses.md` Q1-Q4, Q9.

### States

| Id | Page | Trigger | Renders | Why |
|----|------|---------|---------|-----|
| <a id="ES1"></a>ES1 | dashboard | a course cannot be read (an ADR-0009 item 7 failure of that course, `courses.md` Q2) | its block in the **error form**: a `section` labelled by its h2, which holds the course name ([A218-7](#A218-7)) as plain text, no link; then the Alert: title h3 "Не удалось загрузить курс" (`tabindex="-1"`) and "Повторить", described by the block's h2 (`aria-describedby`). For [A218-2](#A218-2) and [A218-13](#A218-13) it is a course with no `ready` lesson, so it gives no Card and no F18.3 or F18.4 row; F18.5 still sums its attempts (ADR-0007 item 11) | one broken course must not hide the others (#218 scope item 5); the h2 tells one "Повторить" from another (WCAG 2.4.6); which of its lessons are `ready` is unknown |
| <a id="ES2"></a>ES2 | dashboard | the root error ("Rules (#218)") | its Alert title is an h2 "Не удалось загрузить курсы" (`tabindex="-1"`) | the target of [RO5](#RO5) and [FB7](#FB7); an h2, because the h1 "Главная" is the only heading above it |
| <a id="ES3"></a>ES3 | dashboard | progress cannot be read and a Card is shown | the Card: F4's progress-unavailable Card (`dashboard.md` F4 error states) of the first course in list order that can be read and has a counted lesson (#147). Then the **progress error**: h2 "Прогресс недоступен" (`tabindex="-1"`) and "Повторить", between the Card and the first block. A block in the readable form shows its heading only; the empty and error forms are unchanged; no F18.3-F18.5 | no activity can be read to choose the Card course by; progress is one read for every course, so one error and one retry, not one per block; the rest of the readable form and F18.3-F18.5 are progress data (`progress.md` A72-4), the empty and error forms show none |
| <a id="ES4"></a>ES4 | dashboard | progress cannot be read and no Card is shown | no progress error; each block in its form | no block then shows progress data, so nothing is lost |
| <a id="ES5"></a>ES5 | dashboard | every state | `tabindex="-1"` on each block's h2 (every form) and from #35 on the F18.3 and F18.4 section h2s (their empty-text states included) | focus targets of [RO1](#RO1), [RO4](#RO4), [FB1](#FB1)-[FB3](#FB3) and [FB6](#FB6) |
| <a id="ES6"></a>ES6 | dashboard | every state | the **dashboard status container**: `role="status"`, `aria-live="polite"`, visually hidden, in `main` right after the h1 "Главная", under R2's first bullet; [AN1](#AN1) is the one rule that writes it | visually hidden and holding no control, so no Tab stop and no `F6` change; not the "Уведомления" status container, because a text there makes "Уведомления" a landmark and an `F6` stop for an error that stays in view in `main` (as R2 says of the history status container) |
| <a id="ES7"></a>ES7 | catalog | the URL's course cannot be read, the root was read | the page course error (F5) and, after the Alert, "Другие курсы" ([A218-14](#A218-14)) when the root holds another course | the root was read, so the list is known, and it keeps the way to the other catalogs |
| <a id="ES8"></a>ES8 | catalog, lesson | the root cannot be read or holds no course (`courses.md` Q3) | the page course error (F5, F7); no "Другие курсы" | no list is known, and an empty section is a dead end (R6) |
| <a id="ES9"></a>ES9 | lesson | the URL's course cannot be read | the page course error (F7); the lessons of the other courses are unchanged | as [ES1](#ES1); "Главная" in the top bar is the way to the other courses (from #525 "Меню" in the header and its course links, `frame-and-steps.md` A525-8) |
| <a id="ES10"></a>ES10 | every page | a course whose `course.yaml` `title` cannot be read | the course id (`courses.md` Q1) where that course is named: its block's h2, a "Другие курсы" link, the [AN1](#AN1) text; from #525 its sidebar (from #764 the menu "Все курсы") and Sheet link and its my-courses "Курс" cell (#536, `frame-and-steps.md` F31 error states) | the id is the only name the page has |
| <a id="ES11"></a>ES11 | dashboard, catalog, lesson | only if #219 drops Q1 (`courses.md` Q4): two course directories whose `course.yaml` give one id | neither course can be read: one block in the error form per directory, in list order by directory name; the catalog and lesson URLs of that id are [ES7](#ES7) and [ES9](#ES9); "Другие курсы" holds one link for that id, named by it. Each of the two blocks is named by its directory name in its h2 and in the [AN1](#AN1) text, and [AN1](#AN1) and [FB2](#FB2) key it by its directory name, not by the shared id. Not drawn | one URL cannot choose between two courses, and a guess would open the wrong one; the state ends when one `course.yaml` id is changed or one directory removed, and a block's "Повторить" then reads it |
| <a id="ES12"></a>ES12 | dashboard, catalog | Tab order in `main` in the error states | dashboard: the root error's "Повторить" in the Card's place; the progress error's "Повторить" after the Card's button; a block in the error form: its "Повторить" in the block's place. Catalog course error: "Повторить", then the "Другие курсы" links ([ES7](#ES7)) | each error's action stands where its content would |

### Re-read, guard and announcement

| Id | Rule | Why |
|----|------|-----|
| <a id="RR1"></a>RR1 | Every dashboard "Повторить" ([RO1](#RO1)-[RO7](#RO7)) re-reads the whole dashboard: every block, the Card, the progress error, the root error and F18.3-F18.5. Its focus follows [RG1](#RG1), the RO row and [FB1](#FB1)-[FB7](#FB7), not R2 "Focus after a background change" | ADR-0009 item 8 reads per request, and the Card course depends on every course, so reading one block alone would leave the Card stale; the learner started the re-read, so it is no background change |
| <a id="RG1"></a>RG1 | The retry focus guard (R2) is judged once, on `document.activeElement` read immediately before the retry's result renders, so an element the result removes counts as where it was, never as `body`. A focused element outside the retry's block that the result removes: on the dashboard [FB1](#FB1)-[FB7](#FB7) place focus; on every other page the move of the retry's row is made, as for `body` | judged after the render, a removed element would leave focus on `body` and the move would pull back a learner who had moved on; on every page but the dashboard both timings give the same result, so FU14's check after mount holds there |
| <a id="RG2"></a>RG2 | The guard's block (R2): for a block's "Повторить" its `section`; for the root error's its Alert; for the progress error's its h2 and "Повторить"; for the catalog course error's `main` without "Другие курсы" ([ES7](#ES7)) | a learner who moved on into the list or another block is not pulled back |
| <a id="AN1"></a>AN1 | An error is newly shown when a re-read ([RR1](#RR1)) renders it and the page did not show it immediately before: the root error, the progress error, or a block in the error form whose course id (`courses.md` Q1, so a renamed course counts) had no block in the error form before. After the re-read renders and after its focus move, the dashboard status container ([ES6](#ES6)) is set once to the titles of the newly shown errors whose title (the h3 of [ES1](#ES1), the h2 of [ES2](#ES2) or [ES3](#ES3)) no focus move of this re-read landed on, in DOM order, joined by ". ": "Не удалось загрузить курсы", "Прогресс недоступен", "Не удалось загрузить курс: <course name>" ([A218-7](#A218-7), [ES10](#ES10)); with none left it is not set. It is emptied, silently, when the next re-read starts. Every other change of a re-read renders with no announcement | the page cannot tell a database outage or a file the system cannot read (ADR-0009 item 7, `unreadable (<errno code>)`) from the learner's own edit of `course/`, and an error takes content or an action away (WCAG 4.1.3); every other change adds content, follows an edit only the learner makes, or comes with an error said here. A title focus landed on is read there, so it is not said twice; a block's title carries the course name because every block error has the same title |

### Retry outcomes

`<title>` "Главная" in every row. Each move: R2 [retry focus guard](#retry-focus-guard), [RG1](#RG1),
[RG2](#RG2); fallback: [FB1](#FB1)-[FB7](#FB7); every other newly shown error: [AN1](#AN1).

| Id | "Повторить" of | Outcome | Focus moves to | Announced by |
|----|----------------|---------|----------------|--------------|
| <a id="RO1"></a>RO1 | a block in the error form (F21) | the course loads | the block's h2 | the focused h2, the course name |
| <a id="RO2"></a>RO2 | a block in the error form (F21) | it fails again | its Alert title, the h3 "Не удалось загрузить курс" | the focused h3 |
| <a id="RO3"></a>RO3 | the root error | it loads, a Card is shown | the Card heading | the focused Card heading |
| <a id="RO4"></a>RO4 | the root error | it loads, no Card is shown | the first block's h2 | the focused h2, the course name |
| <a id="RO5"></a>RO5 | the root error | it fails again | its h2 "Не удалось загрузить курсы" ([ES2](#ES2)) | the focused h2 |
| <a id="RO6"></a>RO6 | the progress error | progress loads | the Card heading | the focused Card heading |
| <a id="RO7"></a>RO7 | the progress error | it fails again | its h2 "Прогресс недоступен" | the focused h2 |

From #525 (#536, as built): the dashboard has no course block, so a success of the root error's or the
course error's "Повторить" that shows no Card (RO4, the no-lessons Empty included) moves focus to `main`
itself, not to a block's h2 or the Card heading (`apps/web/app/(app)/(frame)/(dashboard)/page.tsx` `FocusOnMount` with
the `main` target; dashboard acceptance, "Повторить"). Because the heading the row names is not rendered,
and `main` keeps focus off `body` while the next Tab still reaches "Мои курсы" first (from #764 the
program's collapse button, when the program shows; `frame-and-steps.md` F32 keyboard path).

### Focus fallback

When a re-read ([RR1](#RR1)) removes the element that holds focus ([RG1](#RG1)), or the retry focus guard
(R2) lets the move of its RO row be made and that row's target is not rendered, focus moves to the target
of the first row below that holds for where that element, or that row's "Повторить", was. Never `body`.

| Id | Where the element was | Focus moves to |
|----|-----------------------|----------------|
| <a id="FB1"></a>FB1 | in a course block that remains | that block's h2 |
| <a id="FB2"></a>FB2 | in a course block that is gone (its course left the root: removed, or renamed, a new id by `courses.md` Q1) | the h2 of the block now at its position in list order (the n-th, when it was the n-th); with fewer than n blocks, the last block's h2; with none, [FB7](#FB7) |
| <a id="FB3"></a>FB3 | from #35, in an F18.3 or F18.4 row whose section remains | that section's h2 |
| <a id="FB4"></a>FB4 | from #35, in an F18.3 or F18.4 section that is gone, with the progress error shown | the progress error's h2 |
| <a id="FB5"></a>FB5 | in the Card or the progress error, with a Card shown | the Card heading |
| <a id="FB6"></a>FB6 | anywhere else in `main`, with a course block left | the first block's h2 |
| <a id="FB7"></a>FB7 | with no course block left | the root error's h2 ([ES2](#ES2)) |

Why: the nearest heading keeps the learner's place, and a heading is read with its text on focus. FB3
keeps a row's focus in its section, because a block retry that loads adds that course's attempts, so the
five newest rows can reshuffle while both sections stay.

## Sitemap

```mermaid
flowchart TD
  signin["/sign-in  Вход"] --> dash["/  Главная"]
  dash --> catalog["/courses/[courseId]  Курс"]
  dash --> lesson["/courses/[courseId]/lessons/[lessonId]  Урок"]
  catalog --> lesson
  lesson --> catalog
  lesson --> dash
  catalog --> dash
  signin --> signup["/sign-up  Регистрация"]
  signin --> reset["/reset-password  Восстановление пароля"]
  dash --> account["/account  Аккаунт"]
```

The sitemap is the one from #30; from #220 also [A218-14](#A218-14); from #223 sign-up, reset-password and
account (the account page is reached from the user menu on every page with the top bar, drawn from the
dashboard only). Before #30 only sign-in and the dashboard exist, and no link leads to a
`/courses/...` route (R6, "Before the catalog ships"). The edge from sign-in to sign-up holds only while
sign-up is on: with sign-up off `/sign-up` redirects to `/sign-in` (since #574) and from #712 sign-in
does not link it (vocabulary "sign-up off").

Module pages are sections of their course's catalog (`/courses/[courseId]#[moduleId]`), not routes
(decision A6).
Progress is a section of the dashboard plus an attempts list on the lesson page, not a page (decision A7).
The quiz and the mentor review live in the lesson page's left pane, not on routes of their own: both are
part of one lesson's checks, and leaving the route would leave the environment (decision in `quiz.md`
and `mentor.md`). From #525 the quiz is the quiz step, a route of its own, and the mentor review stays in
Проверки on the practice step (`frame-and-steps.md` A525-1, A525-2).

From #525:

```mermaid
flowchart TD
  signin["/sign-in  Вход"] --> dash["/  Главная"]
  dash --> my["/courses  Мои курсы"]
  dash --> course["/courses/[courseId]  course name"]
  my --> course
  course --> bare["/courses/[courseId]/lessons/[lessonId]  redirect"]
  dash --> bare
  bare --> theory[".../theory  Теория: lesson"]
  bare --> quiz[".../quiz  Квиз: lesson"]
  bare --> practice[".../practice  Практика: lesson"]
  theory -- Далее --> quiz
  quiz -- Далее --> practice
  practice -- Далее --> theory2["next lesson .../theory"]
  practice -- "Открыть курс (last lesson)" --> course
  dash --> account["/account  Аккаунт"]
```

Every frame page reaches "Главная", "Мои курсы" and every course page through the sidebar or the Sheet;
every lesson step page through "Меню" (from #764 both reach the course pages through the header menu: see
reference-structure.md A764-16). The arrows show the full step set; a lesson walks only the steps it
has (`frame-and-steps.md` "Далее" walk).

## Navigation model

- **Top bar on every page except sign-in, sign-up and reset-password** (the not-found page included): product name "Академия"
  (link to the dashboard), "Главная", "Курс" (from #30; the bar by release: R6, "Before the catalog
  ships"; not while the course id is unknown: R6, "Course id unknown"), and a user menu (shows the email)
  with "Аккаунт" (F26, from #223) and "Выйти" (F3). No
  sidebar anywhere, because the app has four pages, a sidebar costs the lesson page the width its two
  panes need, and shadcn's sidebar toggle Ctrl+B is the key Claude Code uses for background tasks inside
  the terminal (research §8; decision A3). From #525 the bar is the header of `frame-and-steps.md` A525-8:
  "Академия", "Меню" (lesson step pages; frame pages below the sidebar breakpoint), "Тёмное оформление" and
  the user menu; "Главная" moves to the sidebar and the Sheet "Меню". A3 is reversed for frame pages: a
  sidebar on the dashboard, my-courses, the course page, account and not-found; none on lesson step pages;
  no Ctrl+B anywhere.
- **Notifications region "Уведомления"** directly under the top bar on every page with the top bar, outside
  any pane and outside `main`. Page-level alerts live here and nowhere else: session expired (F2.1), idle
  warning (F10.1), from #525 the idle stop line on the theory and quiz steps (`frame-and-steps.md` F36 time
  limits), the quiz notice (F15, from #36). Its containers and landmark behaviour: R2. Being outside the panes, it is visible
  whichever pane is shown (one-pane mode included).
- **Breadcrumbs** on the lesson page: "Курс" / module title / lesson title. The module crumb links to
  the catalog anchor of that module; the lesson crumb is the current page (`aria-current="page"`, not a
  link). Not shown when the course cannot be read (F7 error states). No breadcrumb on the not-found page: it names
  no place in a course (GOV.UK page-not-found pattern, #83 research §5). From #525 on every lesson step page,
  the lesson crumb is a link to the bare lesson URL with no `aria-current`, because it names the lesson,
  not the step page shown (`frame-and-steps.md` A525-16). From #764 no breadcrumb: see
  reference-structure.md A764-13 (module) and A764-16 (course).
- **Primary action per page**: dashboard "Продолжить" / "Начать" (the next lesson, from #220
  [A218-2](#A218-2); from #30, before it the dashboard has no primary action, R6 "Before the
  catalog ships"); catalog: a lesson row; lesson page:
  "Проверить" (from #525 the practice step "Проверить", the theory step "Далее", and the quiz step by view:
  "Следующий вопрос" on questions 1 to Q-1, "Отправить ответы" on question Q or in the exam's pre-send
  summary, "Пройти заново" after a failed attempt that does not close the quiz, "Далее" after a pass or the
  closing failure; from #764 `reference-structure.md` "Region maps"); my-courses page (from #525): a course link; not-found page: "Открыть курс" (none while the course id is unknown, R6 "Course id
  unknown"). While the course cannot be read, the dashboard, catalog and lesson page show the course error
  instead and its "Повторить" is the only action in `main` (until #220; from #220 [ES1](#ES1),
  "Rules (#218)" row "root error", [ES7](#ES7), [ES8](#ES8), [ES9](#ES9), [ES12](#ES12)).
- **Skip link** "К содержимому": R4.
- **Return after sign-in**: any protected route redirects to `/sign-in?next=<path>`; after sign-in the
  learner lands on `next` (only same-origin paths) or on the dashboard.
- **Deep links**: the lesson page's left-pane tab is in the query (`?tab=theory|task|checks|quiz`), so
  F2 returns the learner to the same tab. A tab that is not shown in the current release (R6), or not on
  this lesson (`?tab=quiz` on a lesson without a quiz check), falls back to Теория, or to Задание when the
  lesson has no theory. From #525 the step is in the path (`/theory`, `/quiz`, `/practice`), `?tab=task|checks`
  is read only on the practice step (a `tab` it does not show falls back to Задание, the practice step having
no Теория tab), and an older `?tab=` on the bare lesson URL is mapped to a step
  (`frame-and-steps.md` A525-2, "Which step the bare URL opens"); F2's `next` keeps the step path and query.
  Every other mention of `?tab=`, the Квиз tab or panel, or the quiz panel heading in this file reads by
  `frame-and-steps.md` "Older tab text".
- **Attempt deep link (#72, from #35)**: `?tab=checks&attempt=<attemptId>` opens the Проверки tab of
  "История попыток" (`progress.md` F19 entry); every "Последние попытки" row links it (F18.3), whatever its
  summary. `attempt` is read only with `tab=checks` and only when the Проверки tab is shown; otherwise the
  `tab` fallback above applies and `attempt` is ignored. The id is a uuid, not personal data; F2 keeps it in
  `next`. Before #35 the parameter is ignored and nothing links it. Every arrival, its outcome and the
  single focus move on load (A72-18); in one-pane mode the area shows "Урок" on load in rows 1-6, as
  "Открыть результаты" switches it, so the target is never in a hidden pane. From #525 the link is
  `/courses/<courseId>/lessons/<lessonId>/practice?tab=checks&attempt=<attemptId>` and the rows below hold on
  the practice step, row 7 showing the Задание tab. A lesson with no practice step has no history: its row
  links its quiz step with no `attempt`, or, when the lesson has no quiz step either (its quiz check left it
  in a deploy, F18.3's case, so only theory is left), the bare lesson URL, which opens the derived step;
  either way no row of the table applies (the one version of this rule;
  `progress.md` F18 and `frame-and-steps.md` "Scope (#525)" point here):

  | # | `attempt` names, and the page's state | Shown | Focus on load |
  |---|----------------------------------------|-------|---------------|
  | 1 | a finished attempt of this lesson and user with at least one check result; history read | its disclosure expanded and scrolled into view | its disclosure button |
  | 2 | a finished attempt of this lesson and user with no check result (A72-14); history read | its plain item scrolled into view | the plain item (`tabindex="-1"`); the `li` has no `aria-label`; Chromium computes its name from its contents with the ". " joins, and whether a screen reader voices it on focus stays a runtime check (lesson acceptance, runtime check 2; `progress.md` A72-19) |
  | 3 | an attempt of this lesson and user still running (a dashboard row "Идёт проверка" clicked before the run ended); history read, holding earlier attempts or empty | nothing expanded; the run is in the check rows and the check bar (#69 attaches on load); an empty history reads "Попыток пока нет" alone, because "Проверить" is disabled by this run (`progress.md` F19 empty states) | the heading "История попыток" (h3, `tabindex="-1"`), where the attempt will appear |
  | 4 | any value; the history cannot be read (the check state was read) | h3 "История попыток недоступна" and "Повторить" | the error heading (h3, `tabindex="-1"`), because no attempt can be shown and the learner asked for one |
  | 5 | an id the dashboard does not emit for this lesson: malformed, unknown, another user's (ADR-0007 item 8 owner check), another lesson's; history read | nothing expanded | not moved, as any load (A72-18) |
  | 6 | any value; the check state cannot be read | the check-state error in Проверки: h3 "Не удалось загрузить результаты проверок" and "Повторить", no check rows, no history section (`checks.md` B28; `progress.md` F19 error states) | the error heading (h3, `tabindex="-1"`), because no attempt can be shown and the learner asked for one (as row 4) |
  | 7 | any value; the Проверки tab is not shown (before #35, or a lesson with no check the platform runs, R6) | the `tab` fallback (Теория, or Задание); from #525 on the practice step the Задание tab, its only tab then | not moved |
  | 8 | any value; the URL is not-found way (4), from #220 way (3) or (4) (page inventory) | the not-found page | the not-found rules (focus not moved on arrival) |
  | 9 | any value; the course cannot be read (from #220 [ES8](#ES8), [ES9](#ES9)) | the lesson course error (F7) | its rules (R2, R3) |
  | 10 | any value; the session expired | F2, `next` keeps `tab` and `attempt` | after sign-in, rows 1-9 apply |

  An id of a finished run of this lesson and user is always in the read history (F19.1 lists every finished
  run, A72-5), so "history empty" occurs only with rows 3 and 5. From #723 the same holds for every finished
  attempt record; until then a quiz attempt record is not listed (`progress.md` F19, "As #713 builds F19"), so
  its id is row 5, and no page emits such a link. A background re-read
  (F19 loading) never moves focus, and "Повторить" after row 4 follows R2 (row "lesson attempt history"), and after
  row 6 R2 (row "lesson check state"), without applying `attempt` again, because the one focus move on load has happened. When more than one
  row applies, the first in the order 10, 9, 8, 7, 6, 4 wins, because each of them describes a page state
  that hides or replaces what the rows after it need (the session, the course read, the URL's course and
  lesson, the tab, the check state, the history); if none of these applies, exactly one of rows 1, 2, 3 and 5 does, because they
  describe disjoint ids. So a malformed id while the history cannot be read is row 4. A quiz attempt
  record (from #723, `progress.md` A72-17; row 5 until then) is row 1 like any other: it opens in Проверки, where the history
  is, not in Квиз, whose panel shows the quiz's current state only. It is never row 2 or 3, because it
  always holds its one result and is written already finished (`quiz.md` "Requirements for #36", item 11).
- **The `F6` cycle**: R3.

## Page inventory

Flows column: every flow whose Entry line or steps happen on the page.

| Slug | Route | Russian title (`<title>` / h1) | Purpose | Flows | Prototype in #50 |
|------|-------|-------------------------------|---------|-------|------------------|
| sign-in | `/sign-in` | "Вход" | email and password; from #223 the links to sign-up (from #712 only while sign-up is on) and reset-password and the notices and link errors of F24, F25, F29 | F1, F2 (F2.2-F2.3), F3 (F3.3), F23 (entry, while sign-up is on), F24, F25 (entry, F25.6), F29 (F29.4) | yes |
| sign-up | `/sign-up`, public; with sign-up off it redirects to `/sign-in` before it renders (since #574) | "Регистрация" | a new account; states form and sent (F23.4) | F23 | no, #223 |
| reset-password | `/reset-password`, public; Better Auth's mail link returns here with `?token=` or `?error=INVALID_TOKEN` | "Восстановление пароля" | one page for the request (F25.1-F25.3) and, with a token, the new password (F25.4-F25.5) | F25 | no, #223 |
| account | `/account` | "Аккаунт" | name, email, password, "Мои курсы" (until #525), sign out, delete the account | F2, F3, F26-F29; from #525 F30 | no, #223 |
| my-courses | `/courses` (from #525) | "Мои курсы" | every course with its progress, a link to each course page that can be read (`frame-and-steps.md` A525-13, F31 error states) | F2, F3, F26 (F26.1), F30, F31 | no, #525 |
| dashboard | `/` | "Главная" | what to study next; course and module progress; from #35 recent attempts and "Где трудно", from #37 cost (R6, "Progress by release (#72)"); from #220 the course list ([A218-1](#A218-1)); from #525 the Card course's Card, course progress and "Программа обучения" (`frame-and-steps.md` A525-14), from #764 the lesson and project cards and every course's modules; from the F39 dev issue the latest mentor remarks of every course after the program (`progress.md` F39) | F1 (F1.4), F2, F3, F4, F5 (entries: `catalog.md` F5 Entry), F18, F19 (entry F18.3, from #35; entry F39.3, from the F39 dev issue), F20, F21, F26 (F26.1); from #525 F30, F31 (entry: the link "Мои курсы", from #764 the menu "Все курсы"), F32, F33 (entry), F37 (entry); F39 | yes: F4 and F18.1-F18.2 only; F18.3-F18.5 are drawn in #72's author phase; F39 in #102 |
| catalog | `/courses/[courseId]` | course title, e.g. "ИИ для разработчиков"; "Не удалось загрузить курс" while the course cannot be read | every module with summary, outcomes and its `ready` lessons; planned modules as such; from #220 "Другие курсы" ([A218-14](#A218-14)); from #525 the course page of A525-15, without "Другие курсы"; from #764 its modules with the module dialog | F2, F3, F5, F6, F20, F22, F26 (F26.1); from #525 F30, F33, F37 (entry), F38 (exit) | yes |
| lesson | `/courses/[courseId]/lessons/[lessonId]` | lesson title; "Не удалось загрузить курс" while the course cannot be read | theory, task, checks, quiz, mentor review on the left; the environment on the right | F1 (F1.4 with `next`), F2, F3, F4 (F4.3), F5 (entries: `catalog.md` F5 Entry), F6, F7-F17, F19, F20, F22, F26 (F26.1); from #613 F40 | yes: the states listed in the #50 design notes; F19 ("История попыток") is drawn in #72's author phase, on #69's Проверки panel. From #525 the route only redirects (F37), or shows the course error under the lesson step pages' header (F37 error states, `frame-and-steps.md` A525-8), and the prototype is the normative reference for the practice step's internals, not for the layout (A525-18) |
| lesson-theory | `/courses/[courseId]/lessons/[lessonId]/theory` (from #525) | "Теория: <lesson title>"; the course error as the lesson's | the theory text, the rail (`frame-and-steps.md` A525-10) | F2, F3, F6, F7 (F7.2-F7.3 and its error states), F10 (the idle warning, F36 time limits), F26 (F26.1), F30, F33 (entry), F34, F35 (entry), F36 (entry), F37, F38 | no, #525 |
| lesson-quiz | `.../quiz` (from #525; a lesson with no quiz: not-found) | "Квиз: <lesson title>" | the quiz in ordinary or exam mode, the rail (A525-6) | F2, F3, F6, F10 (the idle warning, F36 time limits), F15, F26 (F26.1), F30, F33 (entry), F34 (entry), F35, F36 (entry), F37, F38 | no, #525 |
| lesson-practice | `.../practice`, `?tab=task\|checks`, `attempt` (from #525; a lesson with no `workspace`: not-found) | "Практика: <lesson title>" | the task, the checks and the environment (A525-18), the rail; from #764 files, task and output, terminals, tool strip, rail; F12 for the files | F2, F3, F6, F7 (F7.4-F7.5), F8-F14, F16, F17, F19, F26 (F26.1), F30, F33 (entry), F34 (entry), F35 (entry), F36, F37, F38; from #613 F40 | no, #525 |
| not-found | the ways into the not-found page, each HTTP 404, stated only here: (1) a path no route matches; (2) a catalog URL whose course id is not the course's; (3) a lesson URL whose course id is not the course's; (4) a lesson URL whose lesson id names no `ready` lesson of the course (unknown, or not `ready`). (2)-(4) need the course read: while it cannot be read, those URLs show the course error (HTTP 200), so only (1) remains. From #220 (#218): (2) a catalog URL and (3) a lesson URL whose course id names no course of the root; (4) a lesson URL of a readable course whose lesson id names no `ready` lesson of it, and from #525 a step URL of a `ready` lesson that does not have that step (`frame-and-steps.md` A525-2); (2) and (3) need the root read and (4) also that course; while they cannot be read: [ES7](#ES7), [ES8](#ES8), [ES9](#ES9) (HTTP 200) | "Страница не найдена" | says in one sentence that the address leads nowhere; while the course id is known it links to the catalog ("Открыть курс"), while it is unknown it shows only the sentence and the top bar's "Главная" is the way on (R6, "Course id unknown"; from #525 "Академия" in the header and "Главная" in the sidebar or the Sheet "Меню", `frame-and-steps.md` A525-8); from #220 [A218-12](#A218-12) | F2, F3, F5, F7, F22, F26 (F26.1); from #525 F30, F33 (entry) | yes, in #83: `design/pages/not-found/`, states default, no-course, session-expired, user-menu |

Every page is reachable from a catalog: each catalog links to every `ready` lesson of its course and through the top bar to the dashboard; sign-in is the entry before any page and is reached by sign-out (F3) or an
expired session (F2); sign-up and reset-password are reached from sign-in, the account page from the user
menu (#223). Sign-up is reachable only while sign-up is on: with it off no page links it (#712), and its
route redirects to sign-in since #574, which #712 keeps on purpose, because no account can be created there. From #525 every catalog lesson link opens a step through the bare URL, every catalog reaches
the dashboard through "Академия" in the header and "Главная" in the sidebar, and every frame page reaches
my-courses and every catalog through the sidebar (or the Sheet "Меню" below its breakpoint); the dashboard
also links my-courses ("Мои курсы", A525-14); from #764 these ways: see
reference-structure.md A764-16. Release: sign-in and the dashboard from #29; catalog, lesson and not-found from #30.
Before #30 the dashboard is in its "before #30" state (R6, "Before the catalog ships").

## Flow registry

| Id | Journey file | Title | Steps |
|----|--------------|-------|-------|
| F1 | `auth.md` | Sign in | 4 |
| F2 | `auth.md` | Session expires during a lesson | 4 |
| F3 | `auth.md` | Sign out | 3 |
| F4 | `dashboard.md` | Pick the next lesson on the dashboard | 3 |
| F5 | `catalog.md` | Find a lesson in the catalog | 4 |
| F6 | `catalog.md` | Open a lesson whose prerequisites are not passed | 3 |
| F7 | `lesson-environment.md` | Read the theory and the task | 5 |
| F8 | `lesson-environment.md` | Start the environment | 4 |
| F9 | `lesson-environment.md` | Work in the terminal and leave it by keyboard | 5 |
| F10 | `lesson-environment.md` | Come back to a stopped environment | 4 |
| F11 | `lesson-environment.md` | Reset the working folder or restart the environment | 4 |
| F12 | `lesson-environment.md` | Edit files in the editor (M4) | 6 |
| F13 | `checks.md` | Run the checks and read the result | 6 |
| F14 | `checks.md` | Reach the attempt limit of a check | 4 |
| F15 | `quiz.md` | Take a quiz | 6 |
| F16 | `mentor.md` | Read the mentor review of an attempt | 4 |
| F17 | `mentor.md` | Ask the mentor for a hint | 4 |
| F18 | `progress.md` | See progress by module | 5 |
| F19 | `progress.md` | Review the attempts of a lesson | 3 |
| F20 | `courses.md` | Choose a course on the dashboard | 4 |
| F21 | `courses.md` | Retry a course that cannot be read | 3 |
| F22 | `courses.md` | Tell which course a lesson belongs to and go back to it | 2 |
| F23 | `accounts.md` | Sign up | 4 |
| F24 | `accounts.md` | Confirm the email | 3 |
| F25 | `accounts.md` | Reset a forgotten password | 6 |
| F26 | `accounts.md` | Open the account page | 3 |
| F27 | `accounts.md` | Change the name or the email | 5 |
| F28 | `accounts.md` | Change the password | 3 |
| F29 | `accounts.md` | Delete the account | 4 |
| F30 | `frame-and-steps.md` | Move around the signed-in frame | 5 |
| F31 | `frame-and-steps.md` | See every course on "Мои курсы" | 3 |
| F32 | `frame-and-steps.md` | Continue from the dashboard | 4 |
| F33 | `frame-and-steps.md` | Find a lesson on the course page | 3 |
| F34 | `frame-and-steps.md` | Read the theory step | 4 |
| F35 | `frame-and-steps.md` | Take the quiz step | 6 |
| F36 | `frame-and-steps.md` | Practise on the practice step | 5 |
| F37 | `frame-and-steps.md` | Open a lesson by its bare URL | 2 |
| F38 | `frame-and-steps.md` | Walk the course with "Далее" | 3 |
| F39 | `progress.md` | Read the latest mentor remarks on the dashboard | 3 |
| F40 | `checks.md` | Read the key and explanations of a bug-hunt check | 3 |

A new flow takes the next free number (F41). An existing flow keeps its id even if it moves to another
file.

## Open follow-ups

Work that a design task found and handed on, so it survives the task's PR. Each item is one issue to open
(title in bold), with its owner and the design statement it implements. Remove an item when its issue is
filed and linked here, or when it is done.

- **FU1. fix(web): not-found sentence, course-id-unknown case and focus after a retry** (dev, from #83).
  `apps/web/app/(app)/not-found.tsx` renders the sentence "Возможно, в адресе опечатка или ссылка
  устарела." (page copy above), its h1 gets `tabindex="-1"`, and a catalog or lesson "Повторить" that ends
  on the not-found page focuses that h1 (R2, page-level retry table; today focus falls to `body`). e2e:
  the sentence, the course-id-unknown case (no "Курс", no "Открыть курс", `F6` to `main` lands on `main`),
  the retry focus, and that an ordinary arrival does not move focus. If #220 lands first, the e2e tests
  [A218-12](#A218-12) in place of the course-id-unknown case.
- **FU2. test(web): e2e for the lesson page whose course cannot be read** (dev or tester, from #83). Only
  the Alert with "Не удалось загрузить курс" and "Повторить" in `main`, `<title>` "Не удалось загрузить
  курс", `F6` to `main` lands on "Повторить", and the three retry outcomes of R2 with their `<title>`.
- **FU3. chore(web): reword the prose-heading comment in globals.css** (dev, from #83). The comment above
  `.prose h4` in `apps/web/app/globals.css` says proto.css has no `.prose h4` and draws prose heading
  rings outside; both stop being true when #83 lands. Comment only.
- **FU7. docs(adr): lesson status when a quiz closes or a check kind ships after completion** (dev, ADR
  change approved by Stepan, from #70). ADR-0007 makes `completed` sticky and has no "finished, not
  passed" lesson; A19 counts a check only once its runner ships, so a module 00 lesson completed by its
  `command` check before #36 would count its quiz afterwards; a closed quiz (F15.6) needs a lesson outcome.
  Decide both before #36 ships; the quiz shows the lesson outcome the server reports (`quiz.md`, "Lesson
  outcome after a send"). **Decided by #101** (ADR-0007 "Amended by #101", rule 4: `completed` stays sticky
  when a kind ships or a check is added, and `not-passed` is the finished, not passed lesson a closed quiz
  reaches); the check bar's wording for a passed lesson with such a check is #147's (`checks.md`, summary 5,
  second form). Kept here only because `quiz.md` and the lesson acceptance still cite FU7; remove it when
  they stop.
- **FU9. test(content): task.md "нужно K верных" equals the server's K** (dev, with #36, from #70). The
  header shows K from the server (`quiz.md`, P2) and the Задание tab shows task.md's K; a content check
  that computes K from `passScore` and the question count, by the server's rule, keeps them equal.
- **FU11. fix(web): explicit `aria-live` on the quiz notice container** (dev, with #36; from the #70
  accessibility review, narrowed by #108). #106 gave `aria-live` to the two "Уведомления" containers and the
  environment status text, and dropped the inner `Alert`'s role (`notifications.tsx`). Left: the quiz notice
  container (R2) gets `aria-live="polite"` and holds no `[role="alert"]` or `[role="status"]` descendant;
  e2e: with the user menu open, it and its ancestors carry no `aria-hidden`.
- **FU13. design: questions #72 hands to #69, #39 and #36** (design; each answered in that task, or in #72's
  author phase if that task has merged; numbered FU9 before the merge with #70). Q1 (#69): what the
  Проверки tab shows, and where focus lands on load, when the check state cannot be read; closed by #406:
  the check-state error (`checks.md` B28), and the deep link's row 6 moves focus to its heading; F19 renders
  nothing then (`progress.md` F19 error states). Q4 (#69 and
  #39): the word of a budget-spent result the server reports as not counted; #69 gives it "Не пройдено:
  исчерпан бюджет $N" "as the server reports", which does not say "попытка не засчитана", so until it is
  named the attempt summary leaves it out of its note (`progress.md` A72-6) and the result reads like a
  counted one. Q5 (#69): before #35, the Проверки tab's own empty text "Попыток пока нет. Нажмите
  "Проверить", когда будете готовы." is defined for "before any run" only; during the first run
  "Проверить" is disabled, and from #35 F19 shows "Попыток пока нет" alone then (`progress.md` F19 empty
  states); #69 may take the same rule for its own state. On a lesson with a quiz check #70 has answered it
  for its states: the text shows only while every `command` check row reads "Не запускалась" and the quiz
  row "Ответы не отправлялись" (`quiz.md` "Empty states"), so none shows during the first run; Q5 stays
  open for a lesson without a quiz. Q2 and Q3 (#70) were answered at the merge with #70 (`progress.md`
  A72-17): "№ N" and the quiz's "Попытка A из M" stay apart, the history row adds no quiz line and an open
  quiz result shows "Верно C из Q."; a lesson whose check bar has no "Проверить" (quiz-only, from #36)
  shows "Попыток пока нет" alone. Q6 (#36's tester): with a screen reader (VoiceOver and NVDA), confirm the
  accepted double announcement of `quiz.md` "Check bar after a quiz send", row "1, 2 or 3": a quiz send
  answered during a run that finishes the lesson, or a refusal answered during a run that finds the lesson
  finished, is said by the result block (or the quiz notice) and again by the run's end text; report whether the second reading is heard as noise or lost, so #36 can keep or revise
  it. A proposal for the author phase: a "Где трудно" row could focus its check
  row on arrival (`?check=`), with its own fallback set (`progress.md` "Not designed in #72").
- **FU14. fix(web): a retry that fails again focuses the error heading** (dev, from #99). R2, page-level
  retry table, rows "dashboard course error" and "lesson text load error", the prose under the table and
  its retry focus guard.
  `apps/web/components/lesson/lesson-text.tsx` renders the title "Не удалось загрузить текст урока"
  as an `h2` with `tabIndex={-1}`, one id per tab (Теория, Задание), the error target in place of the
  button; `apps/web/components/retry-button.tsx` focuses itself on press when the press did not (a pointer
  press may not, Safari). Off the dashboard (there, from #220, `apps/web/components/dashboard/retry-focus.tsx`
  judges the guard before the result renders and moves focus by [RO1](#RO1)-[RO5](#RO5), [RG1](#RG1) and
  [FB1](#FB1), [FB2](#FB2), [FB5](#FB5)-[FB7](#FB7)), the guard: `retry-button.tsx` makes its error move, and
  `focus-on-mount.tsx` its
  success move, only when focus is then on the button, on `body` (where it falls when the success view
  removed the block it was in) or inside the retry's block, and the target is shown; otherwise neither moves
  focus. e2e: on each text load error, a "Повторить" that fails again leaves focus on that h2, and a second
  press that fails again ends there again; a mouse click on "Повторить" in WebKit while focus is on the
  heading moves focus to the button before the retry ends, here and on the catalog and lesson course error,
  which use the same button; with two panes and a text load error on Теория, "Повторить" pressed and then a
  click into the terminal before the retry ends leaves focus in the terminal, both when it fails again and
  when it loads. The quiz load error gets the same from #36 (`quiz.md` "Requirements for #36", item 9); the
  history retries get the press rule and the guard when #35 builds them on the same button.
  `retry-button.tsx` is also changed by #95 (FU1).
- **FU15. design: the history status container mounted with the Проверки panel** (design, from the #99
  accessibility review; with #723, which builds the container's write). #713 ships the container present and
  never written (`progress.md` F19, "As #713 builds F19"), so the question arises with the write; the
  recommended answer is the first option of "To decide" below (`QUIZ_LOAD_STATUS_MIN_AGE_MS`,
  counted from the section's mount). Radix may unmount an inactive tab panel
  (`apps/web/components/lesson/lesson-tabs.tsx` passes no `forceMount`), and the history status container
  is "present and empty whenever the section is rendered" (`progress.md` F19), so it enters the
  accessibility tree when the Проверки tab is shown. A history re-read that a run's end or a quiz send
  started while another tab was shown can fail right after the learner opens Проверки, and the one write
  would then follow the mount by milliseconds, which Safari with VoiceOver may miss (the reason for
  `QUIZ_LOAD_STATUS_MIN_AGE_MS`, `quiz.md` "The quiz load status container"). To decide: the same minimum
  age, counted from the section's mount, or a container kept outside the unmounted panel. Not designed in
  #99, whose scope is the retry feedback.
- **FU16. design: which key the mentor uses and what the learner sees without it** (design, for #37, from
  #172). What the mentor controls do without a key: [A71-7](#A71-7). ADR-0002 item 14 "Consumers" gives
  the agent API key of #115 to the terminal shell only and leaves the mentor (#37) to its own amendment. To
  decide in #37: which key the mentor uses and where it is set; the signal of [A71-13](#A71-13) item 4; what
  a rubric check shows without the key; the learner action and the final wording of the reason, in the
  disabled reason set. Two wording notes for the same decision: ADR-0007 item 11 "Unit"
  says the terminal agent "uses the same API key", written before #115 made that key terminal-only; and
  `checks.md` "Named" cites `learning-process.md` §1 for "the learner's API key", but §1 speaks of the
  terminal key only. Both are confirmed or re-pointed to #37's amendment once it names the key.
- **FU17. feat(web): lesson code blocks that overflow take Tab** (dev, from #136). The app side of
  `lesson-environment.md` "Code blocks that scroll" and `design/system/README.md` "Scrollable code", as
  requirements: (1) one client component around the `pre` of `apps/web/components/markdown/lesson-markdown.tsx`
  (Теория and Задание), taking the name as a prop ("Блок кода" here and for #36's explanation fences,
  "Код к вопросу" for #36's prompts, from the copy module), so the quiz reuses it; `LessonMarkdown` stays a
  server component; (2) the server HTML carries no `tabindex`, `role` or `aria-label` on the `pre`; the component decides after mount, because
  overflow is known only after layout and server markup that guessed would mismatch at hydration; (3) a
  `ResizeObserver` on the `pre` reruns the decision (pane split, one-pane switch, window width, zoom, text
  size, a tab panel shown again: a hidden panel's `pre` has width 0); overflowing is `scrollWidth >
  clientWidth`; (4) while it overflows the `pre` has `tabindex="0"`, `role="group"` and the name; otherwise
  none of them, except that a focused `pre` keeps them until `blur`; (5) the focus ring per README "Scrollable
  code" (inset, corners as drawn) in `apps/web/app/globals.css`, which today gives `.code-block pre` no radius,
  and not caught by the `[tabindex="-1"]` rule; (6) tests: jsdom has no layout (`apps/web/test/dom-stubs.ts`
  `RecordingResizeObserver` never calls back), so the overflow decision is tested only in Playwright: at a
  width where a known course line overflows the `pre` has the three attributes and Tab goes "Копировать" then
  the `pre`, an arrow key changes `scrollLeft`; at a width where it fits it has none; a resize that makes the
  focused `pre` fit keeps focus on it until Tab. The e2e runs only Chromium, which since 132 makes a scroller
  focusable by itself, so a test that checks only that Tab reaches the `pre` passes without the component:
  assert the attributes, and watch the test fail with the component removed.
- **FU18. design: wide prose tables cannot be scrolled by keyboard** (design, from #136). `.prose .table-wrap`
  scrolls sideways (`design/system/proto.css`, app `globals.css`) and has the WCAG 2.1.1 gap that #136
  closed for code blocks. Not designed in #136, because the scroll container is the wrapper `div`, not a
  `pre`, and a table already has a name source of its own (a caption or the section heading); decide whether
  "Scrollable code" extends to it or tables get a rule of their own.
- **FU19. design: the copy-denied fallback is a pointer task** (design, from #136). On denial the label says
  "Не скопировано, выделите текст вручную", but a focused `pre` scrolls and does not select with the keyboard
  (no caret outside caret browsing), and a block that fits is no Tab stop at all. Decide the keyboard way to
  take the text, together with lesson acceptance Open question 2: its option "moving focus to the code
  block" would focus a `pre` that, when it fits, has no name under "Scrollable code", so that option must
  set the name as well.
- **FU20. feat(web): several courses** (dev, #220, from #218). Builds `courses.md` "Requirements for #220"
  on the pages the #218 author phase marks `ready`; a #219 decision against a `courses.md` assumption
  (Q1-Q10) first goes to a follow-up DESIGN task.
- **FU21. design/dev: dashboard progress for several courses** (#35, from #218). Builds F18.3-F18.5 on the
  #220 dashboard ([A218-13](#A218-13), "Rules (#218)"), so #35 waits for #220 (Stepan's call), with
  [ES5](#ES5), [FB3](#FB3) and [FB4](#FB4). Revisit [A218-6](#A218-6) when the dashboard grows long.
- **FU24. content: per-course reference program folder** (#221, from #218). `docs/courses/<course-id>/`,
  the course id of `courses.md` Q1.
- **FU25. docs(adr): the questions of the ADR-0009 amendment** (#219, from #218). `courses.md` "Questions
  for #219", Q1-Q10.
- **FU26. design: a second way to every lesson page (WCAG 2.4.5)** (design, from the #218 accessibility
  review). Since #30 the one way every lesson page has is its catalog row; #218 does not change that.
  Candidate: previous and next lesson links on the
  lesson page (G125), a lesson-page DESIGN task. Not a blocker for #220. **Answered by #525** from its
  build: every lesson step page lists the module's lessons in "Уроки модуля" and has "Далее"
  (`frame-and-steps.md` A525-10, A525-11); remove this item when FU44 ships.
- **FU27. feat(web): uncounted lessons on the dashboard and the lesson page** (dev, from #147; the
  dashboard and catalog pages once their #147 author phase is `ready` on `main`, the lesson line with #34).
  The empty course block tells "no visible lesson" ("В курсе пока нет готовых уроков") from "visible lessons
  and no counted lesson" ("Платформа пока не проверяет ни один урок курса"; `CourseBlockView` form `empty` in
  `apps/web/lib/course/view.ts` `toDashboardPage`, chosen today by `next === null` alone);
  `DashboardModuleView.isAvailable` over visible lessons, as `CatalogModuleView.isAvailable`, with
  `lessonCount` still over counted lessons, so a module with visible lessons and no counted lesson reads "Доступен" with
  no count and no bar (`toDashboardView`, `components/dashboard/course-progress.tsx`); from #35 the end
  Card's choice of course and title over counted lessons ([A218-2](#A218-2)); `LessonView.hasCountedCheck`
  from `countedCheckCount` (course tree only, ADR-0009 item 3: a boolean, no checks), for the lesson line
  from #34. Copy into `apps/web/lib/copy.ts` from the page Copy tables. e2e with a fixture course with
  visible lessons and no counted lesson: its block's empty text; and a module row "Доступен" whose module
  reads "Доступен" in the catalog.
- **FU28. design: quiz send against summary 5's second form** (design, owner of `quiz.md`, for #36).
  `quiz.md` "Check bar after a quiz send" (P7) names summary 7 only; the second form "Урок пройден.
  Пройдено: N из M" holds the same notes, so a quiz send that passes or closes the added quiz makes it
  untrue as well. Extend P7 to it, and drop FU7 from `quiz.md` "Not designed here" (decided by #101).
  Already aligned by #147, the only `quiz.md` edits it made: the P8 row's S3 definition (the stored "Не
  пройден", not "every counted check passed or closed"), the refused row scoped to summary 5's first form
  (the second form points to P7), and the S12 sentence after the notes list ("a run would include no
  check"). No quiz behaviour changed.
- **FU29. docs(adr): ADR-0007 "Amended by #101" still reads "Proposed"** (Stepan, from #147). PR #149
  merged and the code implements rules 1, 4 and 8 (`rules.ts`, `view.ts`), but the heading and item 10 say
  Proposed until Stepan accepts it. The design cites the rules as the reference; the status is his call.
  With it, one wording for Stepan: rule 8 says a lesson with no counted check "shows its status (not
  started or in progress)", while rule 4 keeps `completed` sticky ("a check added later, or a newly shipped
  kind, never reopens it"; `nextStoredStatus` in `rules.ts` returns `completed` whatever the new outcome,
  and the startup recompute of rule 7 runs on `completed` rows), so a lesson passed before a deploy removed
  its counted checks shows "Пройден". The design follows rule 4 and the code (R5); rule 8's parenthesis
  would need "or completed, if it was before" to agree.
- **FU30. fix(web): dashboard loading state on a top bar navigation to /** (dev, from #302). Meets
  [LD1](#LD1)-[LD5](#LD5) and AC68 of the #30-#335 dashboard notes (`git show 5f52c87:design/pages/dashboard/acceptance.md`) on Next 16.4.3, starting with a spike on the production build.
  Candidates as #302 judged them: an in-page Suspense boundary in the dashboard page with the same Skeletons,
  `loading.tsx` kept, is tried first; `prefetch={true}` on the top bar links is rejected (a full dashboard render
  on every page view and after every refresh, and a client copy up to 5 min old, so the Card can name a lesson the
  learner has just passed, against `dashboard.md` "Rule for next lesson"); `prefetch={false}` is rejected (no
  client loading state at all, the old page for the whole read, against [LD1](#LD1) and [LD3](#LD3); #449 measured
  otherwise, "Decided by #495" below); a boundary
  in `app/(app)/` is rejected (the not-found 404s become 200 and the unsigned 307 becomes 200 plus a client
  redirect, measured by #259 and #270). Back to design, not a silent trade, when:
  1. no mechanism keeps [LD2](#LD2)'s 100 ms or [LD3](#LD3)'s 1 s in a handover whose activation comes before the
     link's prefetch of `/` has ended, on Next 16.4.3;
  2. no mechanism gives the loading state the `<title>` "Главная" of [LD4](#LD4) and the one announcement "Главная" of
     [LD5](#LD5), in every case of AC68, the previous page reached by a client navigation from `/` included (if only
     that case fails, because the announcer already holds "Главная" from the arrival at the previous page, report it
     with FU33);
  3. the mechanism that meets [LD1](#LD1)-[LD5](#LD5) breaks [ES6](#ES6) / AC73, AC66, the retry focus rules
     ([RG1](#RG1), [RO1](#RO1)-[RO7](#RO7), [FB1](#FB1)-[FB7](#FB7)), a 404 of a not-found way or the 307 of an
     unsigned request, or the document-load check of AC68: seven Skeletons (#270 E1, until #35; from #35 also for
     F18.3-F18.5, `loading` and `attempts-loading`), each under `aria-hidden`, until the content;
  4. the page moves focus during a handover: before any move of the learner's, to anything other than the element the
     activation left it on, or `body` once that element has left the document; after a learner's move (Tab, `F6`, the
     skip link), away from where the learner put it, or `body` once that element has left the document with the previous page's `main`, including `main` across the swap from the loading state to the
     content (#309) ([LD5](#LD5)).

  If the spike finds that current main already meets [LD1](#LD1)-[LD5](#LD5), the issue ships AC68's e2e only.
  The #270 design deviation stays open until this ships. Its e2e waits for the content by role, never for zero
  Skeletons (a page with no `main` has none) and never only for hydration of the top bar (#314), so neither a
  second boundary nor the frame-only page can make it pass before the content; #314 stays its own issue, and
  neither waits for the other.
  **Settled by #334:** an in-page Suspense boundary in the dashboard page, `loading.tsx` removed because two boundaries
  replace the Skeletons ([LD4](#LD4)). Stop 1 came back as #350, for a known limit that AC68 does not check: the page
  prefetch of `/` (AC68 defines it) is in flight at the activation of "Главная" or "Академия" and still in flight 1 s
  after it. Until it ends the previous page can stay, even after the dashboard has answered, with nothing announced. So
  [LD3](#LD3)'s 1 s, and with it [LD1](#LD1) and [LD5](#LD5)'s announcement bound, can be missed; none of the three is
  relaxed. Measured by #334: with the page prefetch released 1 s after the click, the first frame of the dashboard's
  `main` came at 1013 to 1060 ms, on the build before its change and on two trial builds; with it never released, on
  the build before its change only, the previous page stayed after the dashboard had answered. #449 measured the
  build that shipped and `prefetch={false}` under these holds: "Decided by #495" below.
  **Decided by #495:** the links to `/`, "Академия" in the header and "Главная" in the sidebar and the Sheet "Меню"
  (`frame-and-steps.md` A525-8), send no page prefetch (`prefetch={false}`). Once the dev task below ships, that
  closes the known limit above, because no other way of the app starts a page prefetch of `/` (grep of `apps/web`: no
  other link to `/`, no `prefetch` call). #449 measured it on the links before #537 ("Главная" and "Академия" in the
  top bar), Next 16.4.5, Chromium headless, the dashboard read held 3 s (#449, decision comment). The build that
  shipped waits as the known limit says: with the page prefetch released 1 s after the click the first dashboard frame
  came at 1015-1051 ms (18 of 18); never released, the previous page stayed and the announcer was empty for the 12 s
  sampled (6 of 6). With `prefetch={false}` no prefetch of `/` was sent after a document load, a hover, a touch or a
  "Повторить"; under the same holds the first dashboard frame came at 25-102 ms (18 of 18) and 50-60 ms (6 of 6), and
  the click to the first loading frame took 22-59 ms after a document load and 17-37 ms after a client navigation from
  `/`, against 18-77 and 23-142 ms on the build that shipped, no difference beyond the spread of the runs. AC68 of the
  #30-#335 dashboard notes (`5f52c87`) then reads with its "may send no page prefetch; its cases then run without one"
  extended to a previous page reached by a document load: its prefetch dimension drops, and with it "(a longer hold is
  not checked: `ia.md` FU30)", leaving 20 cases (2 links, 2 presses, 5 arrivals at a previous page), 10 repetitions
  each, under the same checks. Losing the warm-up of a hover or a touch is accepted on these figures. The dev task
  measures in Chromium with 4x CPU throttling (the rate #400 used, [LD5](#LD5)'s Why) and the dashboard read held 3 s,
  its own build and main before it, main with its page prefetch of `/` ended before the activation. For each of #449
  item 3's two arrivals at the previous page (a document load, a client navigation from `/`) it takes, per build, the
  median click to the first loading frame over AC68's cases of that arrival (on main, those with the prefetch ended),
  10 repetitions each. Back to design if, for either arrival, the median without the prefetch passes 100 ms (the limit
  [LD2](#LD2)'s Why cites) while main's median for that arrival stays under it, or any run without the prefetch has its
  first loading frame past [LD3](#LD3)'s 1 s or its announcement "Главная" not within [LD5](#LD5)'s "at most 1 s plus
  one frame after the activation" (if the only miss is a missing "Главная" after a client navigation from `/`, with the
  announcer holding "Главная" from the arrival at the previous page, and main misses it the same way in the same case,
  it is reported with FU33, as stop 2 says). The dev task (#646, filed by #488) changes the links,
  `handover.spec.ts`'s prefetch modes, `dashboard.spec.ts`'s #309 focus test and #426 walk from the catalog, and
  `design-shots.spec.ts`, and adds an e2e that no prefetch of `/` is sent on load, hover, touch and after "Повторить".
- **FU31. design: what every page shows between a navigation and its response** (design, from #302).
  [LD1](#LD1)-[LD5](#LD5) bind only the handovers of [Loading on arrival (#302)](#loading-302). The catalog and the
  lesson page have no page-level loading state that a client navigation shows (the lesson by design, the catalog drawn
  but not built, FU32, dropped by #336), and what they show between the click and the response (the old page kept, or
  the top bar over an empty page) is not measured (#302 research, spike S7). Decide one rule for every page with the top
  bar: the old page kept within a bound, or the target's loading state; whether a pending indicator on the activated
  link is needed (`useLinkStatus` in Next 16.4.3, with its live text under R2); what Back or Forward to `/` and a press
  of "Академия" or "Главная" while on `/` show, which [Loading on arrival (#302)](#loading-302) leaves out with its
  reasons; focus and announcement after a document load and after Back or Forward; and whether the document load's
  loading state must also hold [LD4](#LD4)'s one set of Skeletons that stays the same elements until the content with no
  other state between (the loading state's h1, status container, `aria-hidden` and nothing focusable already bind the
  document load through [ES6](#ES6) and AC73, AC66 and AC68 of the #30-#335 dashboard notes
  (`5f52c87`), as before #302). Measure S7, S8 and S9 first.
  **Settled by #335:** [Between a navigation and its response (#335)](#nav-335), [NV1](#NV1)-[NV9](#NV9). What needs
  a measurement or dev work went to FU34 (the link navigations, the traversals) and FU35 (the press on `/`, the
  document load's Skeletons); the same-URL press's measurement (S8) is not needed, because [NV5](#NV5) keeps the page as it is. A pending sign returns to design only by
  FU34 stop 2. #336 (FU32) and #337 (FU33) stay separate. Kept here because the #302 section (its document-load and
  Back / Forward bullets, [LD3](#LD3), [LD5](#LD5)) cites FU31.
- **FU32. design: the catalog's loading state is drawn but not built** (design, then dev, from #302). The
  #30-#335 catalog acceptance (`git show 5f52c87:design/pages/catalog/acceptance.md`) draws `#state-loading` with Skeletons, but the app has no loading boundary under
  `app/(app)/courses/`, and a route boundary there would turn the catalog's `notFound()` into a 200 (the
  #259 / #270 constraint), so only an in-page boundary could build it. Decide whether the state stays (and
  is built that way, with its own arrival rules after FU31) or leaves the acceptance.
  **Settled by #336:** the state leaves the catalog acceptance (its "No loading state (#336)"; [NV2](#NV2)). An in-page
  boundary cannot build it as drawn either, unless the not-found check moves before the response starts: the course read
  that decides the 404 must end before any fallback renders, so a fallback could cover only what follows that read, not
  the h1 that arrives with it. No dev issue, because the app never built the state (read from code: no `loading.tsx` or
  `Suspense` under `app/(app)/courses/`). A catalog arrival more than 1 s after the start returns the page to design by
  FU34 stop 2.
- **FU33. fix(web): the route announcer can miss a page title streamed after the tree change** (dev, from #302). Next
  16.4.3's route announcer reads `document.title` at each router tree change and speaks it only when it differs from
  the title it read last and from the text it holds (`client/components/app-router-announcer.js`). Next streams
  metadata on client navigations too (`server/base-server.js`, `shouldServeStreamingMetadata`), and the catalog and
  lesson titles come from async `generateMetadata`, so after a client navigation (from `/` to a lesson through the
  Card, for one) the new title may land after the tree change: that navigation may be announced with no title, and the
  announcer keeps the old one, so the next navigation back to it ("Главная", [LD5](#LD5)) may be silent. Measure first
  (FU30's spike records the announcer's text and `document.title` on arrival at the previous page); if confirmed, make
  every client navigation's title reach the announcer (candidates, unjudged: metadata not streamed for these routes
  through `htmlLimitedBots`, or titles that need no read) and say which navigations it changes. Until then
  [LD5](#LD5)'s one announcement is not guaranteed when the previous page was reached by a client navigation from `/`.
  Issue draft: `plans/302-followup-issue.md`, heading "FU33". From #335: [NV6](#NV6) rests on it, so FU34 waits for
  it and checks the announcement on FU34's own build (FU34 stop 7), whether this issue closes with a change or
  without one.
- **FU34. feat(web): client navigations between pages meet NV1-NV4, NV5 for an in-page traversal, NV6, NV7 and NV9**
  (dev, from #335; blocked by #334 and #337). Builds [NV3](#NV3) on every traversal, whatever way its entry was made
  ([Known defects (#335)](#nav-335-defects) (i)-(iii) included), [NV4](#NV4) on #334's loading state, [NV5](#NV5)
  for an in-page traversal whatever way its entry was made (the query write after one across a lesson's `?tab=`, a
  tab selected while NV9 bound included, kept by a later "Повторить"), [NV9](#NV9) (a tab selection that sets the
  shown URL and writes nothing; "Войти снова" from the shown URL), [NV2](#NV2) for a lesson tab selection during a
  link navigation from the lesson (the navigation still arrives), and whatever a spike on the production build shows
  that [NV1](#NV1), [NV2](#NV2), [NV6](#NV6) (the idle warning's removal included) and [NV7](#NV7) need, with the
  e2e of the acceptance checks #335's author phase adds. The spike, its cases and what the app does today (read from
  the source, unmeasured) live in the issue; draft: `plans/335-followup-issue.md`, heading "FU34". Back to design,
  not a silent trade, when:
  1. in a link navigation or a traversal to the catalog, a lesson page or the not-found page, frames with the top
     bar and no `main` total more than 100 ms ([NV1](#NV1)), and no change that adds no loading state to those pages
     meets [NV1](#NV1);
  2. in the spike's repetitions with no request held (with [NV3](#NV3)'s mechanism in place), 10 per link trigger and
     per Back or Forward case of the spike, on the production build with the real course, an arrival frame comes more
     than 1 s after the start in any repetition of any link navigation or traversal of the spike ([NV2](#NV2): a pending
     sign or a loading state is then needed);
  3. a `main` element survives a navigation to another page's path, so that the arrival frame never comes;
  4. in Chromium, WebKit or Firefox (Safari with its setting "Press Tab to highlight each item on a webpage" both on
     and off), the next Tab from `body` after a navigation interval in which focus fell to `body` focuses an element
     outside [NV6](#NV6)'s set (the spike records with it the DOM order of "Уведомления" and `main`);
  5. no mechanism gives [NV3](#NV3) on every traversal, or [NV5](#NV5) for an in-page traversal, without breaking
     [LD1](#LD1)-[LD5](#LD5), [NV4](#NV4), a 404 of a not-found way, the 307 of an unsigned request, or the scroll
     position that a traversal to the catalog restores on `origin/main` before the change (if it restores one);
  6. a Back or Forward in the spike fires `pageshow` with `persisted` true in any engine;
  7. on FU34's own build, which has whatever #337 changed (or nothing, if #337 closed without a change), a link
     navigation or traversal of the spike whose target title differs from the page left's gives no announcement of
     it by the frame after its arrival frame ([NV7](#NV7)): [NV6](#NV6) and [NV7](#NV7) return to design (research
     §6, F3: focus on the target's h1);
  8. no mechanism meets [NV9](#NV9) without moving focus at `popstate` ([NV6](#NV6), [LD5](#LD5) as [NV4](#NV4)
     reads it).
- **FU35. fix(web): dashboard same-URL press and document-load Skeletons** (dev, from #335; blocked by #334).
  Builds [NV5](#NV5) for a press of NV5 (FU34 builds it for an in-page traversal) and checks [NV8](#NV8) on #334's build, with the e2e of the acceptance checks #335's author
  phase adds; method: `plans/335-followup-issue.md`, heading "FU35". Back to design, not a silent trade, when:
  1. #334's build breaks [NV8](#NV8) and no change meets both [LD1](#LD1)-[LD5](#LD5) and [NV8](#NV8);
  2. no way to meet [NV5](#NV5) keeps a press left to the browser opening `/` in another tab or window, or keeps
     what NV5 requires after the press in a handover, an NV4 traversal or another navigation interval under way.
- **FU36. design/dev: questions #406 leaves open** (from #406; each a question, none blocks the lesson
  acceptance). Q1 (#408): a connection to the result stream that held and then goes silent without closing
  (packets dropped by a network change) is not detected, so "Идёт проверка" can stay after the run ended until
  a reload, since a tab holding a stream does not re-read on visibility (`checks.md` "Which tabs re-read"); the
  keepalive comment every 15 s (`apps/web/lib/check-run/stream.ts:22-26`) is the one sign a page could read.
  Should a silence longer than some bound count as a drop (B12), and with which bound? Q2 (#410): a run the
  server will not finish (its record stays `running`, for example dropped by its run deadline) gives summaries
  1, 2 and 3 on every return to the tab (B8, then B12 and B15), each announced. Should B8 set summary 1 only once
  the first connection holds ("Result stream connections")? Q3 (#408, #409, #410): which of them builds B28-B35,
  the check-state error and the connection rule. Q4 (#408), what the check bar shows when F2 starts from a
  trigger other than its own stream: closed by #444. A 401 to any of the bar's own requests is `checks.md` B35;
  an expiry that the terminal or another part of the page finds first changes nothing in the bar ("Which tabs re-read").
- **FU37. feat(web): module row caption for lessons the platform does not check yet** (dev, #351, from #308;
  blocked by #34). Builds `progress.md` "Module row caption (#308)" (#308 D1-D7) and AC100-AC104 of the #30-#335 dashboard notes (`5f52c87`):
  per module the number D of its visible lessons with no counted check, from the course tree
  (`countedCheckCount`, as the lesson line), in the dashboard view model; the caption inside the row link
  after the count and the bar, only on a row in the count form with D at least 1; copy from page copy
  "dashboard (F4, F18, F20, F21)" into `apps/web/lib/copy.ts`. Kept here with its number, as FU20 and FU21,
  until #351 is done, because `progress.md` F18.2 and "Module row caption (#308)" cite it.
- **FU38. fix(web): answer a press of "Проверить" after the session ended** (dev, #458 and #557, from #444; built).
  Builds R2 "A press answered 401" (row B35, with `checks.md` "The 401 rule" for the bar's data) for "Проверить"
  and "Повторить" of the check-state error: the R1 row "Сначала войдите снова" for both (#458), and F2's alert set
  again for a press answered 401 when it already showed at the press (#557). From #456 the re-set is R2 "A press
  answered 401", one rule for every press that rule lists, so the re-set in `apps/web/components/notifications.tsx`
  is not the check bar's alone: the expiry report (`apps/web/lib/session-expiry.ts`) says that the 401 answers a
  press and whether F2.1 showed at that press (read at the press), and only such a report sets F2.1 again; the plain
  session-expired event (a request no press sent or waits for, named by its trigger in R2: the terminal's connect at
  page open or when the environment runs with no press here, the renewal timer's ticket, the tries of a reconnect
  cycle a dropped connection started, the idle watcher's scheduled read, the check bar's stream connections and
  visibility re-reads) never does; the notifications mount read sends no report, because it acts only on a `null`
  session, never on a 401. #557 sends the report from the check bar (B35); #569 (FU39 item 4) sends it from the terminal machine
  (B37, B38) and the idle watcher ("Продолжить работу"); the quiz send (B36, its load "Повторить") still sends the
  plain event and has no owner since #36 closed; #37 and #35 send it from the mentor controls and the history
  "Повторить".
- **FU39. fix(web): answer a press of "Действия" or a status bar action after the session ended** (dev, #486,
  #570 and #569, from #456; the re-set itself came with FU38, #557; built). Builds R2 "A press answered 401"
  rows [B37](#B37) and [B38](#B38) and its press "Продолжить работу". Kept here, as FU38, because B37, B38 and
  `lesson-environment.md` cite it. Where each item lives (`apps/web/`, as #569 and #718 ship it):
  1. after a 401 to a restart, a reset or a status action the status bar shows the text of the current state
     at the answer, not a copy taken at the press (#486, #570): `#enterSessionExpired` and `#baseStatus()` with
     the overlay of an expiry that kept the connection (`lib/terminal/machine.ts:573-594`, `:319-339`), the
     status actions' press window (`act()`, `:445-493`; window sets `:176-193`), the check bar's environment
     read through that overlay (`checkBarEnvironment`, `lib/check-bar/status-line.ts:270-275`). A note shown
     until the next status change does not come back; the key note does while its condition holds
     ([A456-2](lesson-environment.md#A456-2)). After "Повторить" or "Запустить снова" the check bar shows
     "К окружению" again (B38). The change back is set no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the
     alert's text (R2 "Two live texts from one 401"): since #718 the app counts the gap from the alert's set
     time, its first show and the set after a re-set (`components/notifications.tsx:116-122`,
     `environment-panel.tsx:324-341`);
  2. restart and reset keep the terminal connection through the call (#570, rows KP0-KP9, KA1-KA5, KE1-KE4 and
     rule G8, `machine.ts:27-75`; the call `#maintain`, `:748-805`). The connection is released only when the
     call succeeds (`#maintenanceRan`, `:843-852`; `#releaseConnection`, `:903-909`); a 401 keeps it
     (`#maintenanceUnauthenticated`, `:859-869`), a 409 keeps it (`#maintenanceRefused`, `:876-888`), a start
     failure shows F8 error states (`#maintenanceFailed`, `:891-894`; the rejection `:800-802`). The Терминал
     panel ([A456-3](lesson-environment.md#A456-3)) gets no busy state for the call: the status bar shows the
     press's starting text (`components/environment/status-view.ts:81-94`) and the panel's `aria-busy`
     (`components/environment/environment-panel.tsx:420-439`, `aria-busy` `:424`) follows the kept
     connection. The 409 and reset runs of lesson AC119 have no e2e fixture yet; #717 covers the restart
     answered 401;
  3. both "Действия" items `aria-disabled` "Сначала войдите снова" after a 401 of either, until a reload (#486;
     `actionsDisabledReason`, `status-line.ts:300-310`, the sign-in reason `:308`; the state's fields
     `lib/terminal/state.ts:48-67`, `isEnvironmentRunning` `:76-92`);
  4. the terminal machine (restart, reset, the status actions) and the idle watcher ("Продолжить работу") send
     the expiry report of FU38 with the press and "F2.1 showed at the press" (#569): the machine's report
     `environment-panel.tsx:217-223` with the press `press()` `:359-364`; the idle watcher's `continue()`
     (`lib/environment/idle.ts:131-150`, the activity call's 401 `:144-147`), the read after it as a press
     request (`readAgain` `:141-143`, `#read(true)` `:172-183`, its 401 `:205-207`, `#expire` `:211-214`),
     reported by `environment-panel.tsx:299-312` and `components/lesson-steps/step-idle-watch.tsx:100-110`.
  Open after it: the report of the quiz send (B36), which has no issue.
- **FU40. docs(adr): instant per-question quiz feedback?** (Stepan, from #525). The reference platform
  checks each question on its own and shows right or wrong at once; ADR-0001 item 8 and ADR-0015 kept the
  quiz score-only until a pass or the closing failure, and #525 kept
  that (`frame-and-steps.md` A525-7). Answered by Stepan on 2026-12-24: yes, for the ordinary mode,
  `reference-structure.md` A764-17; valmlord/academy#782 amended the ADRs and built it.
- **FU41. docs(adr): accept ADR-0015, then build the practice gate** (Stepan, then dev, from #525; PR #356).
  Dropped by #764: there is no gate (`reference-structure.md` A764-17); valmlord/academy#782 removes the built one.
- **FU42. design: the exam-screen threshold** (design, from #525). `QUIZ_EXAM_SCREEN_ABOVE` (12) picks the
  exam screen by question count, a heuristic with no contract field (A525-6). Revisit when a quiz of 11-20
  questions appears, or decide a `mode` field in ADR-0001.
- **FU43. chore: close #225 as superseded by #525** (Stepan). #225's decisions of 2026-12-05 (steps by
  content) are A525-1; its other open points are A525-2 to A525-5.
- **FU44. feat(web): build the #525 pages** (dev, after the #525 author phase marks them `ready` on
  `main`). Requirements: `frame-and-steps.md` (routes, redirect, "Далее" walk, rail, frame, scheme,
  quiz modes), its "Scope (#525)" data needs DN-1, DN-5, DN-6 and the wiring list.
- **FU45. design: the #37 rows describe a mentor that did not ship** (design, from #102). [A71-12](#A71-12)
  ("Before #37 none of these is rendered, from #37 all") and the "From #37" column of R6 "Progress by release
  (#72)" (the mentor review in a history panel) describe F16 and F17 as shipped with #37. #37 shipped the
  mentor as a `rubric` check only (PR #505, ADR-0007 "Amended by #37"): nothing writes `mentor_reviews`, and
  "Разобрать с ментором", the score line, the review block and the hint ladder are not built, with no open dev
  issue (`progress.md` F39, "Why `check_results` and not `mentor_reviews`"). Rebind those rows to the issue that builds F16 and F17
  (and the score line, A71-4), and say what renders until then. Not fixed in #102, because #719/#724 edit
  the same part of this file in parallel.
- **FU46. feat(web): mentor remarks on the dashboard** (dev, M4 Comfort, blocked by #102; from #102). Builds
  `progress.md` F39: one new read over `attempts` and `check_results`, no schema change, and the section after
  the program on the #525 dashboard, as the dashboard acceptance notes draw it once #102 marks them `ready`.
  Requirements: `progress.md` F39, its "Data" paragraph included. Remove this item when the issue is filed
  and linked from F39's Release line.

Decided, no follow-up: the ring on the first mouse click on a tab (#30 test report F3) is accepted (R4,
"Focus ring after a mouse click on a tab").
