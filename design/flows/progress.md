# Journey: progress

Pages: dashboard (F18, F39), lesson, tab Проверки (F19). Progress is not a page of its own (decision A7 in the
#50 design notes), because learning-process §4 puts "progress by module, attempt history, mentor remarks and
weak topics" on the dashboard, and the history of one lesson belongs where its next attempt happens.
Sources: learning-process §2 ("the cost of an attempt is shown on the dashboard") and §4; #35 (attempt
history per lesson, lesson and module status, course percentage, weak topics); #28 (attempts,
check_results, mentor_reviews tables, `packages/db/src/schema.ts:183-287`); research §1 G5; the #72
research (`plans/72-progress-prototypes-research.md`, a working note like the #50 ones) and Stepan's
decisions for #72 (O1 weak checks, O3 cost with #37, O4 cost rule in ADR-0007, O9 mentor remarks
deferred), cited as "Stepan, #72 architect brief". Decisions A72-n, each with its reason, are in
"Decisions (#72)" at the end of this file.

Built on #69 (the check panel, not yet on `main` when #72 was designed): the check status words ("Сбой
проверки, попытка не засчитана", "Время вышло, попытка не засчитана"), "Стоимость попытки: $N", the money
format, the token rule and S1 (a passed check stays "Пройдено") are #69's (`checks.md`, `ia.md` after #69
merges). Where `main` still has the #50 words, #69's replace them.

Words (`ia.md` vocabulary, the two rows "attempt" of #69, the first widened at the merge with #70): in
these flows **attempt** with no limit or counting word names an attempt record (ADR-0007 item 5, the
`attempts` row, `schema.ts:183-217`): the record of one run or, from #36, of one answered quiz send, a
**quiz attempt record**, which is never a run (A72-17); one check's result in it is a **check result**
(`check_results`, `schema.ts:219-255`). The Russian "попытка"
keeps both of #69's senses. The record: "Последние попытки", "История попыток", "Попыток пока нет", the
number "№ N". One check's result, in every string that counts or qualifies a check's results:
"Неудачных попыток: N" and "Неудачных попыток: N из M" (F18.4), "Стоимость попытки: $N" (F19.2), the
result words "..., попытка не засчитана" (F19.2) and the summary note "Проверок с незасчитанной попыткой:
N" (F19.1). On the dashboard the two senses sit in adjacent sections, "Последние попытки" (records) above
"Где трудно" (whose counter counts one check's results); this is accepted as #69 accepted the same pair on
the Проверки tab (#69 design note §6, residual 21), because each counter sits in a row that names its
check, so "Неудачных попыток: 3" reads as that check's, not as three of the records above. The check
bar's "Пройдено: N из M" counts the lesson's counted checks (`checks.md`, "Check bar status line"); an
attempt row's "Пройдено проверок: N из M" counts that attempt's own results (set "attempt summary" in
`ia.md`), so the two never read as the same number.

Release words: **#35** is the release that ships the recent attempts, "Где трудно" and the attempt history
(#713 builds the history and leaves the parts tagged "(from #723)" to #723, F19 "As #713 builds F19");
**#37** turns on every cost element (Stepan, #72 architect brief, O3: before #37 nothing spends money: no
`ready` lesson has a `hidden-task` check and rubric checks have no runner, research §0 item 4). The whole
class each release shows is listed once, in `ia.md` R6, "Progress by release (#72)".

## F18: See progress by module

**Goal:** see how far I am in each course, where I stumble and what my attempts cost. Source:
learning-process §4; #35; G5.

**Entry:** the dashboard, below the "Следующий урок" card (F4), from #30. Before #30 the dashboard shows no
progress section (`dashboard.md`, "Dashboard by release"; `ia.md` R6, "Before the catalog ships").

From #220: F18.1-F18.2 by `ia.md` "Rules (#218)" row "course block" and A218-6, F18.3-F18.5 by A218-13
and "Rules (#218)" row "dashboard order"; error and focus states: `ia.md` [Error and focus states (#222)](ia.md#errors-222).

From #525 (`frame-and-steps.md` A525-14, "Module and course lines"): F18.1 is the Card course's course
line under the Card, and F18.2's module rows become the module subheadings of "Программа обучения" with
the module line (count and caption kept; a module with visible lessons and no counted lesson shows the
module row caption instead of "Доступен"); F18.3-F18.5 follow the program when #35 and #37 ship, from
F39 after its section "Замечания ментора" (F39 "Not built in #102"). A
"Последние попытки" row links `.../practice?tab=checks&attempt=<attemptId>`, or the quiz step with no
`attempt` for a lesson with no practice step, or the bare lesson URL for a lesson with neither (`ia.md`
Navigation model, "Attempt deep link"); F19 lives in
Проверки of the practice step. Every other `?tab=` link and every mention of the Квиз tab in this file
reads by `frame-and-steps.md` "Older tab text" (a "Где трудно" row's `?tab=checks` opens the practice step's
Проверки, its `?tab=quiz` the quiz step).

**Steps (5):**

1. F18.1 Learner sees the course line: "Пройдено уроков: 2 из 6", a progress bar, over the counted
   lessons only (ADR-0007 "Amended by #101", rule 8; #101 D6): M is the visible lessons with at least one
   counted check (`dashboard.md`, "Rule for "next lesson""), N those the server stores as "Пройден"; a "Не
   пройден" lesson is in M and never in N, so the bar stays below full while one exists (state 5 of #147); a
   lesson with no counted check is in neither, because while it has none it cannot become finished and would
   hold the bar below full for ever (one stored "Пройден" before a deploy removed its counted checks stays
   "Пройден" and is in neither too, `ia.md` R5). By lessons, not by check `weight` (assumption A9). With today's course M is 34 of the 37
   visible lessons in v1 (only `command` shipped), 35 once #36 ships `quiz`.
2. F18.2 Learner sees one row per module in course order, by the first form that matches: a module with
   one or more counted lessons shows title, "2 из 6 уроков" over its counted lessons (N stored "Пройден", M
   all counted lessons) and a bar, and from #34, when the module also has visible lessons with no counted
   check, the module row caption after the bar ("Module row caption (#308)" below); so in v1 module 01 reads
   "N из 6 уроков" while its catalog section lists 7 lessons, and the caption says why the count is lower
   (#101 D6, kept by Stepan in #308: the row counts what can be finished); a module with visible lessons
   and no counted lesson (state 2 of #147, not reachable with today's course) shows its title and the status "Доступен" (`ia.md`
   module status set) with no count and no bar; a module with no visible lesson shows "Готовится" and no
   bar. Because: ADR-0007 gives a module with 0 counted lessons no status and no percentage, so "0 из 0
   уроков" or a bar is ruled out, while "Доступен" / "Готовится" are the content status the catalog shows for
   the same module (`catalog.md` F5.1), and one module must not read "Доступен" on one page and "Готовится" on
   the other. A module holding a "Не пройден" lesson never reads "M из M уроков" (state 5): the dashboard has
   no word for a module's progress status, so "in progress" is the count and the bar below full. Data: today
   `DashboardModuleView.isAvailable` counts counted lessons, so the app shows "Готовится" for state 2; the
   row needs availability over visible lessons, as the catalog's (`ia.md` FU27); the caption needs the
   number of the module's visible lessons with no counted check, which the view does not carry yet (#351,
   `ia.md` FU37; "Module row caption (#308)" below).
3. F18.3 From #35, learner sees section "Последние попытки": the `RECENT_ATTEMPTS_SHOWN` (5, A72-1) newest
   attempts (runs and, from #36, quiz attempt records, A72-17) over every `ready` lesson of the course, newest first by `attempts.started_at`
   (`schema.ts:193`). Each row is one link, its accessible name its visible text in DOM order with the
   fields joined by ". " (A72-19): a status icon (`aria-hidden`, A72-8), the lesson title (`course/`), the
   date and time (`attempts.started_at`, format in `ia.md` "Page copy", A72-7), the attempt summary (`ia.md`
   set "attempt summary", A72-6), and from #37 the attempt's cost "Потрачено: $N" (or its variants, A72-12)
   when the attempt holds anything that spends (ADR-0007 item 11). The link opens the lesson's Проверки tab with that attempt open (F19 entry,
   `ia.md` "Attempt deep link"). An attempt of a lesson that is not `ready` in the current tree is not
   listed (A72-3, ADR-0007 item 5 "Dashboard"). The set is the visible lessons, counted or not (#147): a
   lesson that lost its counted check in a deploy (a check removed) keeps its attempts, and they stay listed,
   because the runs happened and F18.5 sums them; the row then opens the lesson on Теория or Задание (`ia.md`
   "Attempt deep link" row 7, no Проверки tab; from #525 the practice step's Задание tab, or the quiz step
   with no `attempt` for a lesson with no practice step, or the bare lesson URL, which opens the derived
   step, for a lesson with neither a practice nor a quiz step). Unlike F18.1, F18.2 and F18.4, this step is not over counted
   lessons.
4. F18.4 From #35, learner sees section "Где трудно" (Stepan, #72 architect brief, O1: derived from
   checks, no word "темы"): up to `WEAK_CHECKS_SHOWN` (5) checks of `ready` lessons that the platform
   runs (R6), not passed, and either closed or with at least `WEAK_CHECK_MIN_FAILED_COUNT` (2) counted
   failed results (A72-2). The lesson's status is no criterion: a check added to a lesson after it was
   passed, or one whose kind shipped later, that closes or fails twice is listed although the lesson stays
   "Пройден" (#101 D5, ADR-0007 rule 4; state 4 of #147), because the row is about the check, and the learner did
   stumble there. A check of a lesson with no counted check is never listed: it is not counted, so it has no
   counted results (ADR-0007 rule 1). Order: by the latest counted failure, newest first (for a closed check, the failure
   that closed it), then by counted failed results, most first; closed checks get no precedence, so a check
   where the learner stumbles now pushes an older one out (A72-2). Each row is one link to the lesson's
   Проверки tab (`?tab=checks`), for a quiz check (from #36) to its Квиз tab (`?tab=quiz`, A72-2), its accessible name its visible text with the fields joined by ". "
   (A72-19): the check title (`lesson.yaml` `title`), the lesson title, and "Закрыта: не пройдено" for a
   closed check or the counter "Неудачных попыток: N" / "Неудачных попыток: N из M" (R7) otherwise (one
   check's results, "Words" above). Data: the per-check fields of the #69 check-state read
   (`failedCount`, `isClosed`, `hasPassed`, `isCounted`, `attemptLimit`, #69 design note §4), read for every
   `ready` lesson, plus the time of the check's latest counted failure (`lastCountedFailureAt`, a new
   field #35 computes from `check_results.created_at`, `schema.ts:233`).
5. F18.5 From #37, learner sees the total "Потрачено на проверки и разборы: $N" (or its variants, A72-12)
   and the note "Расход агента в терминале сюда не входит" (A72-11). The total is summed by ADR-0007 item 11
   (Proposed, #72): every attempt of the user, whatever its lesson's status, check results and mentor
   reviews, USD only, rounded up to the cent once.

**Success:** the learner knows where they are, where they stumble and where to go back.

**Error states:**
- Progress cannot be read (until #220; from #220 `ia.md` [ES3](ia.md#ES3), [ES4](ia.md#ES4),
  [RO6](ia.md#RO6), [RO7](ia.md#RO7)): the section shows "Прогресс недоступен" with "Повторить"; F4 still
  works (see its error state). F18.3-F18.5 come from the same read (A72-4), so none of them is rendered then: no
  second error text, no second "Повторить". The retry and its focus are unchanged (`ia.md` R2, row
  "dashboard progress section", and its retry focus guard: the move happens only while focus is still on
  "Повторить", on `body` or in the section); a retry that loads renders F18.1-F18.5 together.
- Session expired during the read: F2 (the page-level alert), not this error state.

**Empty states:**
- First run (#29 "empty for now"): "Пока нет пройденных уроков", module rows at "0 из N" (N counted lessons;
  from #34 with the module row caption where F18.2 shows it; a module with no counted lesson "Доступен" or
  "Готовится", F18.2; from #525 no module status: the module row caption alone, or "Уроки модуля готовятся"
  for a module with no visible lesson, `frame-and-steps.md` "Module and course lines"). Before #35 the
  F18.3-F18.5 sections are not rendered at all (R6): no heading, no placeholder, no "$0". From #35:
  section "Последние попытки" with the text "Попыток пока нет", section "Где трудно" with "Пока нет
  проверок, которые не удаются". From #37 also the total "Потрачено на проверки и разборы: $0.00" and its
  note, because from #37 the total is a true figure, not a placeholder (A72-13).
- Attempts exist, but none of a `ready` lesson (every attempted lesson left its course or is no longer
  `ready`): "Последние попытки" shows "Попыток пока нет"; the total (#37) still counts their cost (A72-3).
- No check qualifies for "Где трудно" (nothing failed twice, nothing closed, or every such check passed
  later): "Пока нет проверок, которые не удаются".
- No counted lesson (no visible lesson, or visible lessons and no counted lesson), course error, before
  #30: no progress section at all (`dashboard.md`); until #220 (from #220 the course's block has no course
  line and no module rows: `ia.md` "Rules (#218)" rows "course block", "dashboard order", "root error";
  [ES1](ia.md#ES1)), because a course line over 0 counted lessons would be "0 из 0" (ADR-0007 rule 8).
- Every counted lesson finished (from #35): the course line is unchanged ("Пройдено уроков: N из M",
  below full while a lesson is "Не пройден"); only the Card changes, to the end Card (`ia.md` A218-2).

**Loading** (until #220; from #220 `ia.md` "Rules (#218)" row "loading"): the Skeleton of the progress
section (the #30-#335 `dashboard/acceptance.md` at `5f52c87`, `#state-loading`) covers F18.3-F18.5 too (`aria-hidden`), because they come from the same read (A72-4).

**Exit:** a module row opens its catalog section (F5.2); from #35 a "Последние попытки" row opens F19 with
that attempt open, and a "Где трудно" row opens the lesson's Проверки tab, where the check rows of F13 show
the check's latest result (`checks.md` "Check row fields"), or for a quiz check the Квиз tab (A72-2).

**Keyboard path:** after the Card's button (and "Повторить" when shown) Tab reaches, in reading order, the
module rows, then from #35 the "Последние попытки" rows, then the "Где трудно" rows; each row is one link,
Enter opens it. A module row's name is its title, its count (or its status Badge) and, from #34 where F18.2
shows it, the module row caption ("Module row caption (#308)" below); the caption adds no Tab stop. The
total (F18.5) holds nothing focusable. `F6` to `main` still lands on the Card's button (R3, unchanged). Progress bars carry the text value ("2 из 6") for screen readers. Each list
section (F18.3, F18.4) is a `section` labelled by its h2; each list is a `ul` labelled by the same h2
(`aria-labelledby`), so a screen reader announces "Последние попытки, список, 5 элементов". The total
(F18.5) is a `section` with no accessible name, so it is no `region` landmark: its h2 is a figure
("Потрачено на проверки и разборы: $1.24"), and a landmark named by a figure is noise in the landmark
list, while heading navigation still reaches the h2 (as the F19 section). In an empty state the section
holds its empty text in place of the `ul` (no empty named list is rendered). Until #220 (from #220 `ia.md`
[RR1](ia.md#RR1), [AN1](ia.md#AN1), [FB3](ia.md#FB3), [FB4](ia.md#FB4)): nothing in F18 is live, and
nothing needs to be: F18.3-F18.5 render with the page and are never re-read in the background, so after
load they change only through the progress section's "Повторить", which moves focus to what it shows
(`ia.md` R2, row "dashboard progress section", under its retry focus guard). The rows show the state of the read; an attempt still
`running` reads "Идёт проверка" with the `running` ring held still until the next load (A72-8, A72-9).

**Module row caption (#308).** Source: #308 (from #147 D9, accepted there); Stepan's decision in #308:
the row keeps counting counted lessons only and gets a short caption that says why its count is lower than the number of
lessons the learner sees in the module's catalog section. Decisions #308 D1-D7 are stated here with their
reasons; the copy is the module row caption in `ia.md` page copy "dashboard (F4, F18, F20, F21)", which
holds its four forms (the noun by the CLDR plural category of the number, the pronoun and verb singular only
when the number is 1), drawn in the row "module row caption (#34, #308)" of the dashboard acceptance Copy
table. This flow does not quote it, so a change of the copy edits the register and the Copy row only.
- **What it says (#308 D2).** In the words of the lesson page line (`checks.md` "A lesson with no counted
  check", the vocabulary row "counted and uncounted check, counted and uncounted lesson"): how many of the
  module's lessons the platform does not check yet, and that they are therefore not in the module's
  progress. It names no page and no status, so no "каталог", no "готов", no "засчитан" (the vocabulary row),
  and it says nothing about whether those lessons are passed.
- **When it shows (#308 D1, D3, D5).** With V the module's visible lessons, C its counted lessons (the
  row's M) and D = V - C: shown exactly when the row is in the count form (C at least 1) and D is at least
  1, in a readable course block, from #34. Not shown when D is 0, because then the count and the catalog
  section agree (v1: modules 00, 03, 04; the #217 stub's module); not on a "Готовится" row (V is 0); not on
  a "Доступен" row (C is 0), because that row shows no number that could disagree with the catalog and its
  Badge is the catalog's own word; never in a block in the empty or error form or under the progress error
  ([ES1](ia.md#ES1), [ES3](ia.md#ES3)), which draw no module rows; never in the loading Skeleton, which
  stands for the Card and one block and draws nothing per row ("Rules (#218)" row "loading", unchanged);
  and not in the until-#220 form, which never meets #34 (#220 has shipped). From #525 "not on a "Доступен"
  row" is replaced: the status "Доступен" is shown nowhere, and a module with visible lessons and no
  counted lesson (C is 0) shows the caption alone, over all V of its lessons, with no count and no bar
  (`frame-and-steps.md` "Module and course lines"). With today's course: in v1
  modules 01, 02 and 05 with D = 1 each; from #36 (`quiz` shipped) module 05 counts 05/01 and loses it.
- **A lesson in D that is stored "Пройден"** (passed before a deploy left it with no counted check, ADR-0007
  rule 4, `ia.md` R5): it stays in D, in neither N nor M, and the caption stays true for it, because it
  says only that the platform does not check the lesson yet and that it is not in the module's progress.
- **Release (#308 D5).** From #34, the release that runs any check, the same release as the lesson page
  line. Before #34 no check runs, so a caption about some lessons would imply that the others are checked,
  which is the reason the lesson line waits for #34 (`checks.md`); and before #34 no lesson can be passed,
  so every row reads "0 из N уроков" and the full row the caption matters most for ("6 из 6 уроков" next
  to a section of 7 lessons) cannot appear before the caption does. The release is the gate: the app needs
  no runtime switch, because #351 (`ia.md` FU37) ships with or after #34.
- **Place and name (#308 D4).** Inside the row link, the last item of the row's content after the count
  and the bar, so the row stays one link and one Tab stop and the caption is part of the link's
  accessible name, read in this order: the title, the count, the join ". " (visually hidden, after the
  count), the caption. Because the caption qualifies the count, and a screen reader user moving by Tab
  hears only the link's name: a note after the link (`.item-note`) is skipped by Tab, and an
  `aria-describedby` description is read after a pause or not at all depending on the reader and its
  verbosity, so that learner could hear "6 из 6 уроков" without the reason. Inside the link the visible
  text and the name agree and start with the title (WCAG 2.5.3), and the caption is tied to its count
  by structure (WCAG 1.3.1). The module bar stays `aria-hidden`. The caption is page content: not live,
  not focusable, no focus move; the counted set changes only with a new web process (ADR-0007 rule 7), so
  it never changes while the page is open.
- **Data (#308 D6).** Per module the number D of visible lessons with no counted check, from the course tree
  (`countedCheckCount`, as the lesson line), so it does not depend on the progress read; the view model
  does not carry it yet (#351, `ia.md` FU37).
- **Not changed (#308 D7).** The course line keeps "Пройдено уроков: N из M" over counted lessons and gets
  no caption; the catalog lists every visible lesson with no mark (`catalog.md` F5.3); the Card's rule
  (`dashboard.md` "Rule for "next lesson"") and the loading rules ([LD1](ia.md#LD1)-[LD5](ia.md#LD5)).

**Time limits:** none.

## F19: Review the attempts of a lesson

**Goal:** see what I tried, what the checks said and what the mentor answered. Source: #35 ("attempt
history per lesson"); #38 (transcript attached to the attempt); G5; #69 (the check rows show only the
latest result, "the earlier message returns with the attempt history", #69 design note §6 residual 19).

**Entry:** from #35, the Проверки tab of a lesson, section "История попыток", below #69's check list
(`checks.md`); or a "Последние попытки" row on the dashboard (F18.3), or from the F39 dev issue a
"Замечания ментора" row (F39.3, its arrivals in F39 "Edge cases at the target"), which opens
`/courses/<courseId>/lessons/<lessonId>?tab=checks&attempt=<attemptId>` (`ia.md` "Attempt deep link"):
the Проверки tab is selected and, for a finished attempt with a check result, that attempt's disclosure is
expanded, scrolled into view and focused. Every other arrival (a finished attempt with no check result, a
running attempt, the history read failed, an id that is not an attempt of this lesson and this user, the
check state read failed, the tab not shown, a not-found URL, the course error, an expired session)
and its focus target are stated once, in the table of `ia.md` Navigation model, "Attempt deep link"
(A72-18); in one-pane mode the area shows "Урок" on load in that table's rows 1-6. An `attempt` value never leads to the
not-found page by itself, because the lesson exists. Before #35 the section is not shown (R6); the text
"Попыток пока нет. Нажмите "Проверить", когда будете готовы." is then the Проверки tab's own empty state
(F13, `checks.md` empty states).

**As #713 builds F19 (#724).** #713 builds F19 on the practice step and leaves four parts to #723. Each is
tagged "(from #723)" where it is stated below, as other parts carry the release that builds them; until then
the app does this:
- Quiz attempt records are not listed (A72-17 in F19, the quiz result of F19.2): the list holds finished runs
  only. "№ N" still counts every record (A72-10), quiz records included, so a shown number never changes
  when #723 lists them: the list may start above "№ 1" and skip the numbers of quiz sends. The practice step
  opens only after the quiz is passed or closed (ADR-0015), so on a lesson with a quiz those sends come
  before its first run and the missing numbers are the lowest ones. A quiz attempt record's id in `attempt` is
  row 5 of `ia.md` "Attempt deep link"; no page links to one. On a lesson whose quiz has a result, an empty
  history reads "Попыток пока нет" alone before the first run, because the app takes any counted result as a
  run made. The quiz's own result is on the quiz step and in the quiz check row.
- The history status container is present and empty and nothing writes it (Error states): a failed re-read of
  an empty history shows the error heading and "Повторить" without an announcement. `ia.md` FU15 comes with
  the write.
- A run that ends while "Повторить" is pending gets no extra re-read (Error states): the end is not
  remembered in the error state, so the attempt it made shows at the next run's end or the next page load, and
  an empty list loaded by that "Повторить" reads "Попыток пока нет" alone; its results are in the check rows.
- The history has no baseline of its own (`latestAttemptRecordId`, Loading): it is re-read when the run
  baseline changes (a run's end, B9, B10, B14, B17, B19), which also catches a run from another browser tab.
  Quiz records, the only records that baseline would add, are not listed yet.

**Steps (3):**

1. F19.1 Learner sees the attempts of this lesson newest first, every finished attempt, no paging (A72-5;
   quiz attempt records from #723).
   Each row is a disclosure button (Collapsible) whose accessible name is its visible text in DOM order with
   the fields joined by ". " (A72-19): a status icon (`aria-hidden`, A72-8), the number "№ N" (A72-10), the
   date and time (`attempts.started_at`, A72-7), the attempt summary (`ia.md` set "attempt summary", A72-6),
   and from #37 "Потрачено: $N" (or its variants, A72-12) when the attempt holds anything that spends
   (ADR-0007 item 11), for example "№ 3. 4 ноября, 14:05. Пройдено проверок: 1 из 2. Проверок с
   незасчитанной попыткой: 1".
   An attempt with no check result (ADR-0007 `error` with no result: Consequences, the service stream "ends
   without a final result", or the startup sweep) is a plain list item, not a disclosure, because it has
   nothing to open (A72-14): the same fields in the same order and with the same ". " joins in its text, its
   summary "Сбой проверки, попытка не засчитана" with the `warning` icon (A72-8), and `tabindex="-1"` so that
   a deep link can focus it; it is not in the Tab order, because it does nothing. The `li` has no
   accessible name while it is not focused; while it has focus Chromium computes one from its contents
   (A72-19), and whether a screen reader reads it then is a runtime check (lesson acceptance, runtime
   check 2).
2. F19.2 Learner opens an attempt. Its panel lists that attempt's check results, one item per result, in
   `lesson.yaml` order, then results whose check is no longer in the lesson (A72-15). Each item, in order:
   - the check title (`lesson.yaml` `title`), or for a check no longer in the lesson its id
     (`check_results.check_id`, `schema.ts:223`, in `code`) and the note "Этой проверки больше нет в
     уроке";
   - the status icon and word of that result, from `ia.md` "check status", only the result words:
     "Пройдено", "Не пройдено", "Не пройдено: исчерпан бюджет $N" (from #39), "Время вышло", "Время вышло,
     попытка не засчитана", "Ошибка формата, попытка не засчитана", "Сбой проверки, попытка не засчитана";
     the word is that result's own, never the sticky "Пройдено" of the check row (S1), because the history
     says what happened in that attempt; the icon follows #69's token rule (`checks.md` "Status of one
     check"). A result recorded after its check's first pass (a re-run of a passed `command` check, S1)
     also shows its own word, for example "Не пройдено", although it spent no attempt (`checks.md`
     "Check row fields", counter): no word of #69 says "not counted, because already passed", and the counting has no
     consequence there, because a passed check is never warned or closed (S1, S2, R7); the check row above
     says "Пройдено" and, while that result is the latest, "Проверка уже засчитана. ..." (`checks.md`
     "Open panel by status word");
   - the grader message of that result, verbatim (`pre`, `check_results.details`, `schema.ts:228-229`, no
     grader secrets, ADR-0007 item 5), when it has one; for a quiz result (from #723) "Верно C из Q." in
     its place, never `details` (A72-17);
   - "Подробности" (a Collapsible) with the raw error, when the result is a runner error and the server
     stored one; it is collapsed whenever the panel is drawn, a switch to another tab and back included,
     unlike the check row's (`checks.md` "Check row fields"): the open attempt is kept, so the raw error of
     an old result is one press away;
   - from #37 / #39, "Стоимость попытки: $N" (`ia.md` "check row note", #69), the cost of that result, when
     it spends (ADR-0007 item 11);
   - from #37, the mentor review of that check (`mentor_reviews.check_id`, `schema.ts:262-263`) as D3
     designs the review block (`mentor.md` F16); a whole-attempt review (`check_id` null) after the last
     result. For a quiz result the same rule: a review asked for by "Разобрать с ментором" in the closed
     quiz block (F15.6) belongs to the quiz attempt record of the closing send (a requirement on #37,
     A72-17), so it shows in that record's panel after "Верно C из Q.". Hints: A72-16.

   The words and "Подробности" of an old result need its flags and raw error stored with that result, not
   only with the latest one: #34 stores `isCounted`, `isFormatError`, `isBudgetExhausted` and the runner
   error's raw text on every `check_results` row (Stepan, #72 architect review). The panel's list has no
   accessible name of its own: it directly follows the expanded button that names the attempt.
3. F19.3 Learner collapses it with the same button (focus stays on the button) and goes on with the check
   rows above, which show the current state of each check (F13), or with "Проверить".

**Success:** the learner finds what each earlier attempt's checks said (from #35) and, from #37, the
mentor review of that attempt.

**Error states:**
- History cannot be read (the check state read succeeded): the section heading reads "История попыток
  недоступна" (h3, `tabindex="-1"`) with "Повторить"; the check rows, the check bar and the run (F13) are
  unaffected. "Повторить" re-reads the history only: loads -> focus to the heading "История попыток"; fails
  again -> focus to the heading "История попыток недоступна" (`ia.md` R2, row "lesson attempt history"),
  each only while focus is still on "Повторить", on `body` or in the history section (R2, retry focus guard).
  Arriving by a deep link in this state moves focus to that error heading once, on load, whatever the
  `attempt` value, because the page cannot show any attempt and the learner asked for one (`ia.md`
  "Attempt deep link").
- The check state cannot be read: the history is read only after the check state, in the same server
  read (A72-9), so F19 renders nothing (no heading, no error text of its own) and `attempt` expands nothing.
  The Проверки tab shows the check-state error in place of the check rows (`checks.md` B28, #406, which
  closes `ia.md` FU13 Q1), and the attempt deep link moves focus to its heading (`ia.md` "Attempt deep link",
  row 6). When a later check-state read succeeds (`checks.md` B29), the history renders from that read, its
  baseline set from it, and nothing is announced by it.
- A re-read that a new attempt record starts (a run's end; from #723 an answered quiz send or a visibility
  re-read that finds a record this page has not shown, sent in another browser tab or by this page's own
  send that timed out and the server recorded; Loading below) fails: the list stays as
  it was, so nothing changes on screen and nothing is announced, and the next page load or new record
  reads again (A72-9), because an error replacing a
  list the learner may be reading would be a background change that removes the focused row (`ia.md` R2),
  and the new attempt's results are already in the check rows above. When the history was empty (the first
  run; from #723 also the first answered quiz send or the first record found by a visibility re-read), it shows this error state instead, because an empty history has no row the learner could lose, and
  keeping "Попыток пока нет" would deny the attempt just made: the h3 element stays and its text becomes
  "История попыток недоступна", so focus on it (deep link row 3) stays there; "Повторить" follows it.
  This is the one change in F19 that is announced (from #723): the history status container (`role="status"`,
  visually hidden, inside the section, `ia.md` R2) receives "История попыток недоступна" at that moment,
  because an error that appears without a focus move is a status message (WCAG 4.1.3) and the text change
  of a heading, focused or not, is not reliably read. It is written only while the Проверки tab panel is
  shown (in one-pane mode, area "Урок"); otherwise nothing is written, and the learner meets the error
  heading on opening the tab. It happens at most once per page view, because every history read that starts
  after the page learned of a new record holds that record, so no later read finds the history empty (a "Повторить" read that
  started before it is followed by one more read, below). The check bar has announced the run's end in its
  own container (an answered quiz send is announced by the result block's focus or, when the answer
  arrived while the learner was away, by the quiz notice, `quiz.md` P9; a quiz sent in another browser
  tab is announced in that tab, B27, and this page's own timed-out send the server recorded is announced
  by the retry, whose recorded result carries the quiz outcome and, when that send changed the lesson status, the
  lesson line, unless a run end or re-read since "Отправить ответы" was pressed already showed it as summary 5 or 6,
  `quiz.md` "Lesson outcome after a send" ("Send window") and F15 Error states; a send answered during a run is said again by the run's end
  text, the accepted double of `quiz.md` "Check bar after a quiz send" row "1, 2 or 3"), so the containers say different things, once each; the history
  container's text is set no sooner than `CHECK_STATUS_TEXT_GAP_MS` after the check bar's end text is set,
  or after the quiz notice text when one was set (a learner who saw the result block and then opened
  Проверки before the re-read failed has no notice, and the gap then waits for nothing; `checks.md` "Live
  regions", text gap), and after that text when it still waits for its own gap, because two polite updates
  in one rendered frame can reach a screen reader as the second only, and the lost one would be the run's
  or the quiz's outcome. The container is emptied, silently, when "Повторить" loads the history; until then a screen reader in browse mode meets the text twice (container, then h3),
  accepted, because emptying it on a timer could cut the announcement short.
- In the error state (on load, after a failed "Повторить" or after the case above) a new record (a run's
  end, an answered quiz send, a visibility re-read that finds one) does not re-read the history, and the history part of a visibility
  re-read is ignored; "Повторить" is the way back, because a background load would remove "Повторить",
  possibly under the learner's focus, and the run's results are in the check rows above.
- From #723, a run ends (or a quiz send is answered, or a visibility re-read finds a new record) while a
  "Повторить" request is pending: when that request returns with the history, the history
  is re-read once more in the background (as Loading below), because the request may have read the history
  before the attempt was finished; when it fails, the error state stays (the rule above). That second read is
  "the history re-read after that run's end" of Empty states, so an empty list it replaces shows "Попыток
  пока нет" alone until it returns, never the first form; if it fails while the history is empty, the case
  above applies (error state, the history status container written once). So F19 never settles on "Попыток
  пока нет" while a finished attempt record exists that this page has learned of (its own run or send, an
  attached run, or a record a visibility re-read found). Focus: "Повторить" moves it to the h3 "История попыток" (R2, under its retry focus guard),
  and the second read keeps that element, as every re-read does.
- Session expired: F2 (the page-level alert, `?tab=checks&attempt=...` kept in `next`).
- The lesson page whose course cannot be read: no Проверки tab, no history (F7 error states).

**Empty states:**
- No finished attempt and no run of this lesson known to be going: the heading "История попыток" and
  "Попыток пока нет. Нажмите "Проверить", когда будете готовы." (#69's text, which #69 defines for "before
  any run"; it stays the same before and from #35, only its place under the heading is new).
- No finished attempt while the first run is going or its result is not yet received ("Проверить" is
  `aria-disabled` with "Дождитесь окончания проверки" or "Результат проверки ещё не получен", `ia.md` R1):
  the heading "История попыток" and "Попыток пока нет" alone, because the learner has already pressed
  "Проверить" and that attempt is in the check rows above, so "Нажмите "Проверить"" would ask for a press
  that has happened. The second form starts with the run's first row in the check list: the result
  stream's first event after the start (`checks.md` B4-B7), or a read that finds the run going and gives its rows
  (B8, B13, B31, deep link row 3), and stays until the history
  re-read after that run's end returns, not until "Проверить" is enabled again, so the first form never
  flashes between the run's end and the re-read. From the press until that first row the first form stays
  next to the `aria-disabled` "Проверить", with no announcement and no focus move, the start answer and a
  refusal that attaches included: they name the run but clear the rows and open its stream without filling
  them (`#follow(attemptId, null)`, `lib/check-bar/machine.ts:395`, `:398`), and the history takes
  "a run made" from the rows (`hasNoRunYet`, `check-rows.tsx`; `checks-tab.test.tsx` CW-5 and AH-E0 pin the
  long text after the start answer and its end at the first event). A switch at the press would need the
  check bar's disabled reason in the history (#713); the wait is the start request and the stream's first
  event. A re-read that returns replaces the text with the list holding that attempt; one that fails shows the error state (Error
  states above). Neither text change in this paragraph is announced, and focus stays where it is: the
  start of the run that shortens the text is announced by the check bar ("Идёт проверка"), and the
  shorter text adds nothing to it; a re-read that returns adds the attempt whose end the check bar has
  announced; the failure is announced as Error states say. While
  "Проверить" is `aria-disabled` for an environment reason ("Окружение запускается, проверка станет
  доступна после запуска", "Сначала запустите окружение", `ia.md` R1), the first form stays, because no
  run has been made: "когда будете готовы" points to a later press, and the reason under the button says
  what comes first. A start the service refuses (no attempt record, "Проверить" stays enabled, `checks.md`
  F13 error states) also keeps the first form. On a lesson whose check bar has no "Проверить" (a
  quiz-only lesson, from #36, such as the mock exams) the empty history always shows the second form, because the long text
  names a button that is not there (A72-17, Q3). From #723 a quiz send on a lesson with "Проверить" keeps the first form until its answer,
  because the long text still offers a press that has not happened, and the re-read after the answer
  replaces it with the list (A72-17). The second form is the text a deep link lands next to in
  row 3 of `ia.md` "Attempt deep link" when the history is empty. Before #35 the Проверки tab's own empty
  state during the first run is #69's (`ia.md` FU13, Q5).

**Loading:** none of its own: the history is read on the server together with the check state when the
page loads (A72-9), as the check rows are; the lesson page draws no loading skeleton
(`lesson/acceptance.md`). **History baseline.** The run baseline of `checks.md` ("Baseline of a re-read",
`latestFinishedAttempt.attemptId`) names runs only, so it cannot tell the history that a quiz attempt
record was added; the history keeps its own: the id of the newest finished attempt record of any kind this
page has read (`latestAttemptRecordId`, run or quiz attempt record, null when there is none; from #723), which the
check-state read serves from #723 (a requirement on #35 that #713 left to #723, A72-17), set on load and by every history read that
returns. When the page learns of a record it has not read, the history is re-read in the background (not in
the error state; once more after a "Повторить" that was pending then returns, Error states) and the new
record is inserted in its place by `attempts.started_at` (A72-10): at the top, except a run that ends after
a quiz attempt record sent while it was going, which goes below that record; the rows already shown keep
their expanded state and focus. "Learns of a record" is:
- a run ended: every case in which #69 replaces the run baseline: the end of its own or an attached run
  (B19), a reconnect that finds the run ended (B14, B17), and a visibility re-read that finds a newer
  finished run (B9, B10);
- from #723 an answered quiz send (failed, passed, closed, or refused, because a refusal means another
  browser tab sent one): the history is read in the same server read as the check states the send
  re-reads (A72-17); a send error re-reads nothing;
- from #723 a visibility re-read (B8-B11, B27) whose `latestAttemptRecordId` differs from the history
  baseline: a quiz send this page has not shown (B27: sent in another browser tab, or this page's own send
  that timed out and the server recorded) is such a record, which the run baseline does not see.
  Every visibility re-read reads the history in the same server read as the check states, so the quiz check
  row and the new history row change in one render, as after a send (A72-17); in the error state the
  history part of that read is ignored and "Повторить" stays (Error states).
A visibility re-read whose `latestAttemptRecordId` equals the history baseline leaves the history as it is,
because no record was added (from #723, with the baseline).

**Exit:** F19.3; "Проверить" (F13); another tab.

**Keyboard path:** the history is inside the Проверки tab panel of region "Урок"; the `F6` cycle is
unchanged (R3). From the last check row (or its open panel) Tab reaches the history's disclosure buttons in
order, newest first; Enter or Space expands and collapses one, focus stays on it; inside an open panel Tab
reaches each "Подробности" disclosure, then the next
attempt's button; Shift+Tab goes back. A plain item (no check result) is skipped by Tab. In the error
state Tab reaches "Повторить". A deep link moves focus once, on load, to the target its table row names
(`ia.md` "Attempt deep link"). The section is a `section` with no accessible name, so it is no `region`
landmark: inside region "Урок" a named landmark would be listed next to the `F6` stops without being one
(R3), and heading navigation reaches the h3. The attempt list is a `ul` labelled by the h3; in the empty
state the text stands in place of the `ul`, so no empty named list is rendered. F19 holds one live
container, the visually hidden history status container (`role="status"`, R2), present and empty whenever
the section is rendered and written in one case only, from #723 (Error states, a failed re-read of an empty
history).
Every other change in F19 is not announced: the end of a run is announced by the check bar alone
(`checks.md` "Live regions"), a new row records that same run, and the empty-text change follows the
run's start, which the check bar announces. From #723 a new quiz attempt record row, and an empty text the
row replaces, follow a quiz send whose outcome the result block's focus or the quiz notice has announced
(`quiz.md` P9), or a send this page has not shown (`checks.md` B27): one in another browser tab, announced
there, or this page's own timed-out send the server recorded, announced by the retry, whose recorded result
carries the quiz outcome and, when that send changed the lesson status, the lesson line, unless a run end or
re-read since "Отправить ответы" was pressed already showed it as summary 5 or 6 (`quiz.md` "Lesson outcome
after a send", "Send window", and F15 Error states).

**Time limits:** none.

## Not designed in #72

- **Mentor remarks on the dashboard** (learning-process §4 "mentor remarks"): not designed here (Stepan,
  #72 architect brief, O9); designed by #102 as F39 (below).
- The transcript of an attempt in the browser (#38): no flow shows it.
- A page listing all attempts across lessons: none (A7); the history of one lesson is F19.
- Showing the check kind in history rows: the same deferral as the check rows (`checks.md` "Check kind").
- Focusing the check row on arrival from a "Где трудно" row: that row opens `?tab=checks` (a quiz check's
  row `?tab=quiz`, A72-2) and moves no focus, as any load of the tab. A `?check=` parameter would need its own fallback set (unknown id,
  removed check, check not shown); left for the author phase to propose (`ia.md` FU13).
- Open questions handed to other tasks: Q1 for #69 (what the Проверки tab shows when the check state
  cannot be read; closed by #406, `checks.md` B28), Q4 for #69 and #39 (the word of a budget-spent result reported as not counted, A72-6),
  Q5 for #69 (the Проверки tab's own empty text during the first run before #35, answered by #70 for a
  lesson with a quiz check), `ia.md` FU13. Q2 and Q3, handed to #70, are decided in A72-17, because #70
  merged without them.

## Decisions (#72)

Each decision takes nothing away from what Stepan has today: the shipped dashboard renders constants and no
cost (`apps/web/app/(app)/page.tsx:19-21`), and the app has no Проверки tab yet
(`apps/web/components/lesson/lesson-panels.ts:21-23`).

- **A72-1. Five recent attempts, no "Все попытки".** `RECENT_ATTEMPTS_SHOWN = 5`, because the dashboard is
  read "in one look" (F4 goal) and `gh run list` shows 10 runs on a page that does only that (#72 research
  §5); every attempt of a lesson is one click away in F19. No "Все попытки" link, because it would need a
  progress page that A7 rules out.
- **A72-2. "Где трудно" lists checks, not topics.** Source: Stepan, #72 architect brief, O1. A check is
  listed when the platform runs it (R6), not passed, and closed or with `WEAK_CHECK_MIN_FAILED_COUNT = 2` counted
  failed results, because one failure is the ordinary first try and two mean the first fix did not work
  either; a check passed later drops out, because the section shows where the learner stumbles, and a
  passed check is no longer such a place. Up to `WEAK_CHECKS_SHOWN = 5`, as A72-1, newest struggle first:
  ordered by the latest counted failure (for a closed check, the failure that closed it), then by the
  number of counted failures. Closed checks get no precedence, because a closed check is final (S2):
  ranked first, five closed checks would fill the section for good and no new struggle could appear in it.
  With this order the end states are: while the learner keeps failing somewhere, the newest struggles push
  the older ones out, closed or not; once nothing new fails, the section keeps the last five places where
  the learner stumbled, which is still true; when more than five checks qualify, only the five newest show,
  with no "more" link, as A72-1. A closed row is kept (Stepan, O1: derived from failed and closed checks), because a
  limit spent is where the learner stumbled most; on arrival (`?tab=checks`) its check row reads
  "Закрыта: не пройдено" and its panel holds the closed note and the last grader message (`checks.md`
  "Open panel by status word"), which is what the learner can reread in #35; from #37 the same panel also
  holds what `ia.md` A71-1 and A71-6 give a closed check (F16, F17). From #36 a quiz check
  qualifies by the same rule, and its row links the Квиз tab (`?tab=quiz`), not Проверки, because there
  its Проверки row would show nothing the "Где трудно" row has not said: the panel holds the counter only,
  no closed note and no grader message (`quiz.md`, "Quiz check row in Проверки"), while the Квиз panel holds
  what the learner can do about that check: the questions with "Попытка A из M" while it is open, the
  quiz review with explanations once closed (F15.5), and from #37 "Разобрать с ментором" (F15.6). The arrival
  follows `ia.md` "Deep links" (`?tab=quiz`, no focus move on load; a quiz check gone from the lesson
  falls back to Теория). The link target is the one difference from the other rows; the row's name and
  fields are the same (A72-19). The heading "Где трудно" names the learner's experience and
  claims no topic; the empty text "Пока нет проверок, которые не удаются" is true on the first run too.
- **A72-3. Attempts of lessons that are not `ready`: not listed, but paid for.** "Последние попытки" lists
  only attempts of `ready` lessons in the current tree, because a row must open F19 and such a lesson has
  no route (it is not-found, `ia.md` inventory), and ADR-0007 item 5 "Dashboard" ignores such rows. The total
  (F18.5) still counts them (ADR-0007 item 11), because that money was spent.
- **A72-4. One dashboard read.** F18.1-F18.5 come from one read with one loading and one error state (from
  #220: `ia.md` [ES3](ia.md#ES3)),
  because they read the same tables and a second error text and "Повторить" in one section would make the
  learner retry twice.
- **A72-5. F19 shows every finished attempt, no paging.** Collapsed rows are one line each, the read is
  served by `attempts_lesson_started_idx` (`schema.ts:203`), and a lesson collects tens of attempts, not
  thousands; paging would add an action, its error state and a focus rule. Revisit if a lesson's history
  passes 100 attempts.
- **A72-6. The attempt summary counts that attempt's results.** "Пройдено проверок: N из M", not
  "Пройдено", because an attempt covers a subset of the checks (ADR-0007 item 5 "Attempt scope") and a bare
  "Пройдено" would read as the lesson passed; not the check bar's "Пройдено: N из M", which counts the
  lesson. A running attempt (dashboard only, A72-9) reads "Идёт проверка", #69's word for a run going
  (check bar summary 1), because a running attempt record is a run ("Words" above), not one check; a
  quiz attempt record is never running (A72-17). An attempt
  with no result, or whose every result is a runner error, reads as the check bar's summary 4, "Сбой
  проверки, попытка не засчитана". Otherwise the summary is "Пройдено проверок: N из M" with at most one
  note, "Проверок с незасчитанной попыткой: N" (its N is the count K below), shown when K is at least 1.
  **The summary says what the panel words say, and nothing else.** M counts the panel's items, N the items
  whose word is "Пройдено", and K exactly the items whose word contains "попытка не засчитана", which is
  #69's own set for those words ("..., попытка не засчитана says a result does not count", `checks.md`
  "Words"): "Время вышло, попытка не засчитана", "Ошибка формата, попытка не засчитана" and "Сбой проверки,
  попытка не засчитана". No other note is given, so #69's "Проверок со сбоем: N" is not used on an attempt
  row: a runner error is one of the K results, and its own panel word says which kind it was. A result
  whose word does not say "попытка не засчитана" is counted in M and not in N or K, whatever the server's
  counting flag, because the row must not say of a result something its panel word does not. Two kinds
  meet this rule while not counting toward a limit (a timeout after the check's first pass is not one of
  them: #69's counter never counts a result after the first pass, `checks.md` "Check row fields", counter,
  and gives "Время вышло" alone only to a counted timeout, `checks.md` "Status of one check", so its word is "Время
  вышло, попытка не засчитана" and it enters K):
  - a failure after the check's first pass (S1), which shows the word its kind gives (F19.2), for example
    "Не пройдено": its counting changes nothing for the learner, because a passed check is never warned or
    closed (S1, S2, R7), so the row does not need to tell it apart;
  - a budget-spent result the server reports as not counted (from #39): #69 gives it the word "Не пройдено:
    исчерпан бюджет $N" "as the server reports" and no wording of its own for "not counted" (`checks.md`
    "Status of one check", the paragraph after the token rule, and #69's design note residuals). Until #69
    or #39 names one (`ia.md` FU13, Q4) it is left out of K by this rule; if the word it gets contains
    "попытка не засчитана", it enters K with no change here.
  So the summary tells a result that did not pass and whose word says it did not count from one whose word
  does not, exactly as its panel does; whether a failure counted toward a limit is read where the limit is
  shown, in the check row's counter "Неудачных попыток: N" (#69, R7). The words "засчитана" and "попытка"
  are #69's ("..., попытка не засчитана", one check's result, "Words" above); "Проверок ... засчитано" is
  avoided, because #69's "Проверка уже засчитана" means a check counted as passed. The set: "attempt
  summary" in `ia.md`; the icon: A72-8. Every result kind #69 defines, and how it enters:

  | Result (panel word, #69) | #69 icon | Counts toward a limit (#69) | Enters | Row icon of a one-result attempt |
  |--------------------------|----------|-----------------------------|--------|----------------------------------|
  | passed, "Пройдено" | `success` | - (a pass) | M, N | `success` |
  | failed, "Не пройдено" | `destructive` | yes | M | `destructive` |
  | failed after the check's first pass (S1), "Не пройдено" | `destructive` | no (`checks.md` "Check row fields", counter) | M | `destructive` |
  | format error not tagged by the server, "Не пройдено" (a #34 requirement, not a design state) | `destructive` | yes | M | `destructive` |
  | timeout counted, "Время вышло" | `warning` | yes | M | `destructive` (the one difference, below) |
  | timeout not counted, "Время вышло, попытка не засчитана" | `warning` | no | M, K | `warning` |
  | timeout after the check's first pass (S1), "Время вышло, попытка не засчитана" (#69's counter never counts it) | `warning` | no | M, K | `warning` |
  | format error, "Ошибка формата, попытка не засчитана" | `warning` | no | M, K | `warning` |
  | runner error, "Сбой проверки, попытка не засчитана" | `warning` | no | M, K; all results of this kind: summary 4 | `warning` |
  | budget spent, counted, "Не пройдено: исчерпан бюджет $N" (from #39) | `destructive` | yes | M | `destructive` |
  | budget spent, reported not counted, the same word until Q4 (from #39) | `destructive` | no | M (K once its word says "попытка не засчитана") | `destructive` |
  | any of the above for a check no longer in the lesson (A72-15) | as its word | as its word | as its word | as its word |
  | a quiz result, passed, "Пройдено" (from #723, A72-17) | `success` | - (a pass) | M, N | `success` |
  | a quiz result, failed, "Не пройдено" (from #723, also the failure that closes the quiz; no failure after a pass, P5 of `quiz.md`) | `destructive` | yes | M | `destructive` |
  | "Не запускалась", "В очереди", "Идёт", "Закрыта: не пройдено" | - | - | never: check states, not results; a finished attempt holds results only (ADR-0007 item 5 "Attempt scope", one result per included check) and a closed check is never in a run (S2) | - |
  | no result at all (A72-14) | - | - | summary 4 | `warning` |
  | the attempt still running (dashboard only) | - | - | "Идёт проверка" | the motionless `running` ring (A72-8) |

  A budget-spent result after a pass does not occur, because a passed check that spends tokens is not run
  again (S11).
- **A72-7. Dates in the learner's local time.** Formatted in the browser's time zone, `<time datetime>`
  with the ISO value, because the web container sets no `TZ` (`docker-compose.yml`) and a UTC time would be
  hours off for the one learner; the year shows only when it is not the current one.
- **A72-8. The row icon repeats the row's words.** Each summary form maps to exactly one `.status-icon`
  `data-status` value, chosen from the words alone, so the icon (`aria-hidden`) never says something a
  screen reader user does not hear:
  - "Идёт проверка" (dashboard only) -> the **motionless form of `running`**: the same ring (`info`
    colour, 2px, open on one side) with no animation in any motion setting. #69 draws this word with that
    ring spinning: the Проверки tab's visually hidden ", идёт проверка" sits next to
    `.status-icon[data-status="running"]` (`design/pages/lesson/prototype.html`, inside `#tab-checks`,
    #69's "running badge", `checks.md` "Live regions"), and the check bar's "Идёт проверка" (the
    `template[data-live-source="check-status"]` of the running states, shown in
    `.check-bar-status [data-live-key="check-status"]`) next to `.check-bar-status .spinner` ("the
    spinner", `checks.md` F13 error states: a ring of the same shape, smaller and in the text colour); the
    per-check "Идёт" gets `running` as well (`checks.md` "Status of one check": "`info`, spinning ring"). There the ring is live and stops with the run. The dashboard row is a snapshot never
    updated until the next load (A72-9), so a spinning ring would spin after the run ended, with no pause
    control (WCAG 2.2.2); the dashboard keeps #69's ring for #69's run word and drops only the motion. Under
    reduced motion #69's live ring stops and keeps its open side (`proto.css` "Reduced motion", #448), so it
    looks like the motionless form, which never moves in any setting. Not `queued` (dashed
    ring) or `muted` (dotted ring), because they pair with "В очереди" and "Не запускалась". The value is
    declared for the author phase (design note §5: `proto.css`, `design/system/README.md` "Custom pieces",
    `components.html`; in the app lucide `LoaderCircle`, the `Loader2Icon` of
    `apps/web/components/ui/spinner.tsx`, without the spin class);
  - "Сбой проверки, попытка не засчитана" (no result, or every result a runner error) -> `warning`
    (exclamation mark), #69's icon for the same words on a check result;
  - "Пройдено проверок: M из M" (every result passed, M at least 1) -> `success` (check mark). An attempt
    with no result never reaches this form, so the check mark is never given to an empty attempt;
  - "Пройдено проверок: N из M", N below M, and K below M - N: at least one result did not pass and its
    word does not say "попытка не засчитана" -> `destructive` (cross);
  - "Пройдено проверок: N из M", N below M, and K equal to M - N: every result that did not pass says
    "попытка не засчитана" -> `warning` (exclamation mark).

  This is #69's token rule lifted to a record by the words: the cross is "some result did not pass, and
  its word does not say it went uncounted"; the exclamation mark "something did not pass, and every such
  word says "попытка не засчитана"". With K = M - N every panel item is a check mark or an exclamation
  mark, as on the row. With K below M - N the panel holds at least one item that is not a pass and not
  "..., попытка не засчитана": a cross ("Не пройдено", its budget variant) or a counted "Время вышло",
  which #69 draws with the exclamation mark. So the row and its panel differ in one case only: every such
  item is a counted "Время вышло" (exclamation marks in the panel, a cross on the row). The row follows its
  words there, because the words are those of a counted failure ("Пройдено проверок: 0 из 1", no note),
  and an icon hidden from screen readers must not tell a sighted reader anything the words beside it do
  not. The panel shows each result's own word and icon by #69's rule, so the kind is never lost.
- **A72-9. A running attempt is not in F19, and F19 is not a live view of the run.** The check rows above
  are the live view of a run (#69); a second live view of the same run would be announced twice. When the
  run ends the history is re-read silently and the new row appears in its place by `started_at` (F19
  Loading); a failed re-read keeps the
  list (an empty history shows the error state instead, announced once, from #723, by the history status container,
  because that error is news the check bar does not give; F19 error states). The dashboard
  shows "Идёт проверка" as of its read, with the motionless `running` ring (A72-8); its link carries the
  attempt id, so a click after the run ended opens that attempt, and a click while it still runs lands on
  the history heading (`ia.md` "Attempt deep link").
- **A72-10. "№ N" numbers every attempt.** Oldest = 1 per user and lesson by `started_at`, runner errors
  and quiz attempt records included, because each record is one action of the learner: a press of
  "Проверить" (or "Запустить"), or from #36 an answered quiz send (GitHub numbers every run, `run_number`,
  research §5); derived, so no schema change. A running run is counted too, so a shown number never
  changes: a quiz sent while a run is going gets the number after that run's, and the history shows the gap
  until the run ends and its row fills it (F19 Loading), because a number that changes under the learner
  would misname the attempt it was read for. "Попытка A" is not used, because it is the quiz's per-check
  string (`quiz.md`, "Попытка A из M" / "Попытка A"): a quiz attempt record has both numbers, and they
  differ (A72-17).
- **A72-11. The total names what it sums, and what it leaves out.** "Потрачено на проверки и разборы",
  with the note "Расход агента в терминале сюда не входит", because the terminal agent uses the same API
  key and the platform records none of it (learning-process §1, research §1.3), so an unlabelled figure would
  read as the Anthropic bill. USD only, no tokens (no token columns, `schema.ts:232, 266`).
- **A72-12. Unknown cost is said, not hidden.** "не меньше $N" when a spending term has no reported cost
  and the known part is above zero, "нет данных" when it is zero (ADR-0007 item 11), because treating
  unknown as $0 would understate spend. Each figure is the raw sum rounded up once; rounded row costs may
  add up to more than the rounded total, accepted because rounding the total from rounded rows would
  overstate it by up to a cent per attempt, and the dashboard shows only five rows next to it. An attempt
  of free checks only shows no cost at all, because "$0.00" on every `command` run is noise.
- **A72-13. From #37 the total shows "$0.00" before any spend.** Before #37 no cost element exists (O3);
  from #37 the feature works and "$0.00" is a true figure, not a placeholder (R6 "a control appears only
  when the feature behind it works").
- **A72-14. An attempt with no result is not a disclosure.** It reads "Сбой проверки, попытка не
  засчитана" with the `warning` icon as a plain list item, because a button that opens an empty panel does
  nothing (A15). It carries `tabindex="-1"` (not in the Tab order) only so that its deep link has a focus
  target (A72-18).
- **A72-15. Results of removed checks stay in the history.** Shown by their stored id with "Этой проверки
  больше нет в уроке", after the current checks, because `check_results` keeps what was graded
  (`schema.ts:224`) and the title is not stored; hiding them would lose part of what happened.
- **A72-16. Hints in F19.2.** Since #71: `ia.md` A71-11.
- **A72-17. Quiz attempt records are attempt records.** From #36 every answered quiz send is an attempt record with
  one check result, the quiz check's, because ADR-0007 has no other place for it: a `check_results` row
  needs its `attempt_id` (`schema.ts:222`, not null), #36 is one of item 5's writers, and #70 stores the
  sent answers in `check_results.details` (`quiz.md`, "Requirements for #36", item 7). A refused send
  (the quiz changed in another browser tab) writes no record, because it counts nothing (`quiz.md` Error
  states); a send whose answer is lost (the send error) may have been recorded, and its client attempt id
  keeps the retry to that one record (#36). So a
  quiz attempt record appears in F18.3 and F19 (from #723, F19 "As #713 builds F19") under the same rules, numbered "№ N" among the lesson's records
  (A72-10), its summary "Пройдено проверок: 1 из 1" or "Пройдено проверок: 0 из 1" (A72-6 table); before
  #36 there are none. It is a record, not a run: a run never includes the quiz (`checks.md` "Run
  composition"), and the vocabulary keeps the two apart (`ia.md`, row "attempt record (of a run or of a quiz
  send)" names both kinds, row "run" ties the run-only fields to runs). What #36, #34, #35 and #37 must do
  for it is item 11 of `quiz.md` "Requirements for #36", the list #36 is built against. Decided at the
  merge with #70, which left FU13's questions Q2 and Q3 open:
  - **Two numbers stay apart (Q2).** The history row shows "№ N" only and adds no quiz line, and the quiz
    header shows "Попытка A из M" only. They count different things (every record of the lesson; the
    quiz's own sends) and never stand in one panel: "№ N" is in Проверки, "Попытка A" in Квиз, the same
    reason #70 gives for its "Вопрос I из Q" next to the hint level "Вопрос" (`ia.md` vocabulary, "quiz
    question"). Showing both on one row would set two different numbers side by side for one attempt.
  - **What an open quiz result shows (F19.2, from #723).** The check title, its result word ("Пройдено" or "Не
    пройдено", never "Закрыта: не пройдено", a check state) and, in place of the grader message, "Верно C
    из Q." from the quiz set (`ia.md`), with C and Q of that attempt, which #36 stores with the result. Not
    `details` verbatim: it holds the selected answers, and from a failed attempt it must not lead to which
    answers were wrong before the quiz is passed or closed (`quiz.md`, "Requirements for #36", item 1); the
    quiz review with verdicts and explanations is the Квиз tab's (F15.5). Not "Нужно K.", because K is the
    quiz's current threshold and an old attempt's line must stay true if the quiz changes; the result word
    already says whether it passed. No "Стоимость попытки" (a quiz result spends nothing: its null
    `cost_usd` is zero, ADR-0007 item 11), so the record shows no "Потрачено: $N" either, unless from #37 a
    mentor review belongs to it (item 11, "Whether an attempt shows a cost at all"; F19.2, the closed
    quiz's "Разобрать с ментором", F15.6, whose review #37 stores with the record of the closing send); no
    "Подробности" (a quiz has no runner error).
  - **The empty text on a lesson without "Проверить" (Q3).** A lesson whose check bar shows "Пройти квиз"
    in place of "Проверить" (a quiz-only lesson, from #36, `checks.md` empty states; the mock exams are such lessons)
    shows "Попыток пока нет" alone in F19 (F19 empty states), because the long text names a button that
    is not there; no new string is needed.
  - **After a send the history changes with the quiz row (from #723).** The check-state re-read that follows an
    answered send (`quiz.md`, "Lesson outcome after a send") reads the history too, as the page load does
    (A72-9), so the quiz check row and the new history row change in one render and the history never says
    "Попыток пока нет" next to a quiz row "Неудачных попыток: 1" (the reason of `quiz.md` "Empty states").
    From #35 F19's empty states own the Проверки empty text, and they agree with `quiz.md` "Empty states":
    with no record, every `command` row reads "Не запускалась" (or a run is going, the short form) and the
    quiz row "Ответы не отправлялись".
  - **Run-only fields exclude it.** `latestFinishedAttempt` and `runningAttemptId` name runs only
    (`checks.md` "Baseline of a re-read"), and #36 writes a quiz attempt record already finished, never
    `running`. So a quiz send, here or in another browser tab, never sets a run's end text, never shows
    "Открыть результаты" through B9 or B10 and never attaches as a running run; the check bar follows P6-P8
    of `quiz.md` (B26, and B27 for a send this page has not shown: in another browser tab, or its own
    timed-out send the server recorded). The "Открыть результаты" that P8 shows is
    Stepan's decision for #70 and stays.
  - **The history sees it through its own baseline (from #723).** Because the run baseline does not, F19 keeps the
    history baseline over every record kind (`latestAttemptRecordId`, F19 Loading), and every visibility
    re-read carries the history, so a quiz send this page has not shown (another browser tab, or its own
    timed-out send the server recorded) reaches F19 in the same render as the
    quiz check row, and the history never says "Попыток пока нет" next to a quiz row that shows a send.
  - **Every other reader.** F18.3: listed like any record, its link is row 1 of `ia.md` "Attempt deep
    link" (never rows 2-3: it always holds its one result and is never running), icon `success` or
    `destructive` by A72-8 ("1 из 1", or "0 из 1" with K = 0); "Где трудно": the quiz check qualifies by
    A72-2 from its counted failed results (`failedCount`, `lastCountedFailureAt` from the quiz result's
    `created_at`) and links `?tab=quiz`; F18.5: adds nothing but the reviews #37 attaches to it; R5: a sent
    quiz already starts a lesson (`ia.md` R5, "a check run or a sent quiz").
- **A72-18. A deep link focuses what it asked for.** `?attempt=` moves focus once on load, as a module row
  focuses its catalog section heading (F5.2), because the learner asked for that attempt: to its
  disclosure button, or to its plain item (A72-14); while it still runs, to the heading "История попыток",
  where it will appear (in an empty history the text after it is then "Попыток пока нет" alone, F19 empty
  states, because the read that finds the run going gives its rows); while the history cannot be read, to the error
  heading. An id the dashboard did not emit for this lesson (malformed, unknown, another user's or another
  lesson's) moves no focus, as any load. Every case, and which case wins when two apply: `ia.md` "Attempt
  deep link".
- **A72-19. The fields of a row are joined by ". " in what a screen reader reads.** Between the fields of
  an attempt row (dashboard and history) and of a "Где трудно" row the accessible name of the link or
  button holds ". " (full stop and space); the plain item (A72-14) is an `li` with no `aria-label` or
  `aria-labelledby`; while it has focus, Chromium computes its name from its contents (name source `contents`,
  measured), so the same joins are in its text and in that name; unfocused it has no name. Whether a
  screen reader voices it when the item gets focus stays a runtime check (lesson acceptance, runtime
  check 2). The ". "
  is a visually hidden `.sr-only-inline` span where the layout shows no punctuation, because a number next to a
  date ("№ 3" and "4 ноября") read without a pause sounds like "№ 34 ноября", and ". " is already the joint
  of the summary and its notes. A data field that already ends in sentence punctuation (".", "!", "?", "…"
  or ":"; a title is data, and some `course/` titles are sentences) is followed by " " only, so no ". .",
  "…." or ":." appears. The plain item's reading on focus is a runtime check for the tester (NVDA and
  VoiceOver read its text when a deep link focuses it on load); if one does not, the author phase names
  the item with `aria-labelledby` on its own field spans.

## F39: Read the latest mentor remarks on the dashboard

Source: learning-process §4 ("The dashboard shows progress by module, attempt history, mentor remarks and
weak topics"); #102 (follow-up of #72, O9; `ia.md` FU12 and FU22, both answered here and removed); the #102
research (`plans/102-mentor-remarks-research.md`, a working note like the #72 one) and Stepan's decisions for
#102 (Q1-Q8), cited as "Stepan, #102 architect brief". Decisions are stated in place, each with its reason.

**Words.** A **mentor remark** ("замечание ментора", `ia.md` vocabulary row "mentor remark (#102)") is what
the mentor wrote about one attempt: today the grader message of a rubric check result, the same text the
check row and the history panel show (`checks.md` "Check row fields", F19.2). It is not a review
("разбор", F16): A71-3 keeps grading and review apart, and the action "Разобрать с ментором" stays the
review's. Once F16 ships, a done review joins this list as a second kind of remark (Release below).

**Why `check_results` and not `mentor_reviews`.** The issue names `mentor_reviews` as the data source. That
table exists (#28) but nothing writes it: #37 shipped the mentor as a `rubric` check whose verdict text is
`check_results.message` (ADR-0007 "Amended by #37"; research §0), and F16, the only writer of
`mentor_reviews`, is not built. A list over `mentor_reviews` would be empty in every deploy, and R6 would
hide it until F16 ships. So F39 reads the rubric grader messages, the only mentor text a learner has today
(Stepan, #102 architect brief, Q1).

**Goal:** see what the mentor said about my recent work without opening each lesson, and get back to the
attempt it was about. Source: learning-process §4; #102.

**Entry:** the dashboard (F32), section "Замечания ментора" after "Программа обучения", from the F39 dev
issue (Release below). Data: one new server read for the signed-in learner, over stored columns only, no
schema change (Data below).

**Steps (3):**

1. F39.1 Learner sees section "Замечания ментора" (h2) after the program: up to `MENTOR_REMARKS_SHOWN` (5)
   remarks, newest first, or its empty text, or its error text (States below). Five, as "Последние попытки"
   (A72-1), because the section answers "what did the mentor say lately", and the full text of every
   remark stays one click away in the lesson's history.
2. F39.2 Learner reads a row. Each row is one link (as F18.3, A72-19), its accessible name its visible text
   in DOM order with the fields joined by ". ": the result's status icon (`aria-hidden`, so not in the
   name), then the lesson title (`lesson.yaml` `title`); the course name (`course.yaml` `title`,
   A218-7); the date and time (`attempts.started_at`, the format of `ia.md` page copy row "dashboard,
   progress (#72)"); the outcome word; the excerpt. For example "Память агента и AGENTS.md. ИИ для
   разработчиков. 3 ноября, 18:40. Не пройдено. В AGENTS.md нет команд проверки: как агент узнает, что
   сборка прошла?". Field by field:
   - **Course name in every row** (Stepan, #102 architect brief, Q3; FU22): the list covers every course
     of the root, while the page above it shows one course's program (A525-14), so a remark of another
     course must say whose it is; it is shown at every course count, because a field that comes and goes
     with the number of courses is one more rule for one learner, and lesson titles can repeat across
     courses (A218-13).
   - **No check title.** Every lesson with a rubric check has exactly one (13 lessons of
     `ai-for-developers`, research §1; `seven-twenty` has none), so the lesson title names the check (a content change that gives a lesson a second rubric check reopens this
     field); the check title ("... (оценка ментора по рубрике)") is at the target.
   - **Date and time: the attempt's `started_at`**, not the result's `created_at`, because the target
     shows the attempt by that time ("№ N, <date and time>", F19.1), so the row and the attempt it opens
     carry the same time.
   - **Outcome word** (Q2): the result's word in the set "check status", by the same mapping as the history
     panel shows that result (`apps/web/components/check-bar/check-row-view.ts` `resultWordAndIcon`), and
     the icon by the same mapping. For a rubric result with a message that is "Пройдено" or "Не
     пройдено": the mentor writes on a pass too, and the word says which the text is about.
   - **Excerpt** (Q5): the message with every run of whitespace (spaces, tabs, line breaks) made one space
     and trimmed. When it is at most `MENTOR_REMARK_EXCERPT_MAX_CHARS` (160) characters it is shown whole;
     otherwise it is cut at the last space at or before character 160 (at character 160 when there is
     none, never inside a surrogate pair), trailing spaces and the punctuation `.`, `,`, `;`, `:`, `-` are
     dropped, and "..." (three full stops) is added. The cut is made on the server, not by a CSS line
     clamp, because a clamp hides text that the link's name still holds (up to 2000 characters,
     `mentor-end.ts` `FEEDBACK_MAX_CHARS`) and the visible text and the name must agree (WCAG 2.5.3). 160
     keeps a row a few lines long; the product-designer checks it at 375 and 1440 and may change the
     constant in the author phase, stating why. The excerpt is the last field, so no join follows it
     (A72-19's punctuation rule holds for the fields before it).
3. F39.3 Learner presses a row: the attempt deep link (`ia.md` Navigation model, "Attempt deep link",
   row 1), `/courses/<courseId>/lessons/<lessonId>/practice?tab=checks&attempt=<attemptId>`, opens the
   practice step's Проверки with that attempt expanded and focused (F19 entry), where the result's whole
   grader message is in the panel. The attempt link is the only stable target: a check row shows the
   latest result, which a newer run replaces, and no anchor narrows the history to one check (F19, "Not
   designed in #72").

**Which results are remarks** (Stepan, #102 architect brief, Q2; the one statement of the rule):
a `check_results` row with `check_kind = 'rubric'`, `status` `passed` or `failed`, and a `message` that is
not only whitespace (`checks.md` "Check row fields" item 3, #424), of an attempt with `attempts.user_id` the
session user (ADR-0007 item 8) and `attempts.status` not `running`, whose lesson is a visible lesson of a
course of the root read now and has a practice step with a Проверки tab (a `workspace` and at least one
counted check, R6). Why each condition:
- passed and failed both: the mentor's text matters on a pass too; an `error` result (`mentor:
  budget-exceeded | api-error | no-verdict`) has no message (`mentor-end.ts`) and never appears; a
  `timeout` result is excluded by name, so a future writer that gives one a message does not make it a
  remark unannounced;
- finished attempts only: the history lists finished runs only (A72-5, A72-9), so a result of a run still
  going would open deep-link row 3 (nothing expanded); it appears at the next dashboard load after the run
  ends;
- visible lesson with Проверки: a row exists to lead to its text, and only deep-link row 1 shows it. A
  lesson no longer visible would open not-found (row 8), one with no practice step or no counted check
  would open no history (row 7, or no step), so those remarks are dropped rather than given F18.3's
  quiz-step or bare-URL fallbacks, which show no remark;
- a check removed from a lesson that still has Проверки: the remark stays, because the history lists every
  result of a finished attempt, a removed check's too, under "Этой проверки больше нет в уроке" with its
  grader message (R6 "Progress by release (#72)", the row "section "История попыток""), so row 1 still lands on the text.
The cap applies after this filter: five rows means the five newest qualifying remarks.

**Order:** by `attempts.started_at`, newest first, then by attempt id, then by check id, so equal times
have one order on every load.

**Success:** the learner has read what the mentor said lately and, when they want the whole text, is on
the attempt it was about.

**States of the section** (its own content states, drawn inside the page states; the page keeps its five
named states, `frame-and-steps.md` "State budget per page", Stepan, #102 architect brief, Q4):
- **rows**: 1 to 5 rows, a `ul` labelled by the h2 (`aria-labelledby`), one `li` and one link per remark.
- **empty** (no qualifying remark): the text "Замечаний ментора пока нет. Они появятся после проверок с
  оценкой ментора." in place of the `ul` (no empty named list is rendered, as F18). This is also what a
  deploy with no `WORKSPACE_AGENT_API_KEY` shows, because there every rubric run ends as an `error` with
  no message (research §1).
- **error** (the remarks read failed; Stepan, #102 architect brief, Q7): the h2 stays, and under it the
  text "Не удалось загрузить замечания ментора. Обновите страницу, чтобы попробовать ещё раз." in the
  info form of the progress error (`.icon-note`, not a destructive Alert, because the rest of the page
  works). No "Повторить": the #525 dashboard has no section retry (its progress error has none either,
  F32 error states), and a reload re-reads. The rest of the dashboard is unaffected, and the remarks read
  never turns the page into the root or course error.
- **Which page states show the section** (dashboard acceptance "States"): the content form only, the one
  that renders "Программа обучения": `default`, `first-run` and `all-done`, and the notes-only cases
  "progress cannot be read" (the remarks read is separate, so the section shows its own state there),
  "every counted lesson finished, one or more "Не пройден"" and "no listed course counts a lesson". Not
  rendered: `no-lessons` (no visible lesson, so no remark can qualify, and the Empty is the page), `error`
  and the root error (the page shows the Alert alone; a remark's lesson cannot be checked against a course
  that cannot be read), and loading.

**Error states:** the remarks read fails: the section's error state above. Session expired during the
read: F2 (the page-level alert), as every dashboard read. The learner's own course or root read fails: the
page's error states (F32), with no section.

**Empty states:** no qualifying remark (a learner who has not run a rubric check yet, or whose remarks all
belong to lessons that no longer qualify): the section's empty state above.

**Loading:** none of its own. The remarks read runs inside the dashboard's one data read (the Suspense
boundary of `page.tsx`, next to `getEveryCourse` and `getStoredProgress`), so the existing loading state
covers it and LD1-LD5 (`ia.md` "Loading on arrival (#302)") are unchanged; its failure is caught there and
becomes the section's error state.

**Edge cases at the target** (every value F39 emits, times every state of the target, `ia.md` "Attempt
deep link"). F39 emits only ids of finished runs of a visible lesson of the session user that hold a
result, so on the load right after the dashboard's: row 1 when the history is read (focus on the attempt's
button, the remark in its panel, under "Этой проверки больше нет в уроке" when the check was removed);
row 4 when the history cannot be read (focus on its error heading, "Повторить" there); row 6 when the
check state cannot be read (focus on that error heading); row 9 when the course cannot be read now; row 10
when the session expired (F2, `next` keeps `tab` and `attempt`, then rows 1-9). Rows 2, 3 and 5 cannot be
reached from a fresh dashboard: the attempt holds a result, it has finished, and it is this learner's and
this lesson's. The dashboard is a snapshot (no background re-read), so a deploy between its load and the
press can still change the target: the lesson left (row 8, not-found), it lost its last counted check
(row 7), or its practice step (no step; the step URL is not-found, A525-2); the next dashboard load drops
the row. From ADR-0015 (`ia.md` FU41, not built) a `gated` practice step ignores `attempt` and shows its
`gated` state, focus not moved; F39 keeps the row then, because the gate is not built and how it treats a
learner who has run checks already is FU41's to decide, and the gated state says what to do.

**Exit:** a row opens F19 on the practice step (F39.3); every other control of the dashboard (F32).

**Keyboard path:** after the program's lesson links (F32 keyboard path), Tab reaches each row link in order;
Enter opens it. `F6` to `main` is unchanged in every state that renders the section, because each of them
puts a focusable element before it: the Card button, or "Мои курсы" when no Card shows (F32 keyboard path,
R3). The section is a `section` labelled by its h2, so a screen reader announces "Замечания ментора,
список, 5 элементов"; heading navigation reaches the h2 in the empty and error states. Nothing in F39 is
live and nothing moves focus: the section renders with the page and is never re-read in the background. A
re-read (`ia.md` [RR1](ia.md#RR1)) starts only from the course or root error, which render no section, so
every F39 form arrives as part of the content the retry loads, after its focus move ([RO1](ia.md#RO1)-
[RO7](ia.md#RO7)), like the course line and the program; it is not added to [AN1](ia.md#AN1), because it
takes away nothing the learner was shown before the re-read.

**Time limits:** none.

**Data (for the dev issue, `ia.md` FU46).** One read: `attempts` joined with `check_results` on
`attempt_id`, filtered by the rule above, ordered as above, the visible-lesson filter applied before the cap
(in SQL over the keys of the qualifying lessons, or in the app over a larger page; the dev issue chooses).
The prefix `user_id` of `attempts_lesson_started_idx` serves the join. Only these fields reach the browser,
copied by name as `attempt-history.ts` does: attempt id, course id, lesson id, `started_at`, the result
status and `is_format_error` (for the word and icon mapping) and the excerpt; never `score`, `cost_usd`,
`raw_error`, `details`, the transcript, the full message, or another user's row. The message is the
learner's own data and is never logged.

**Not built in #102:** a page of every remark, paging, a "show all" link, filters, read or unread marks,
counts or badges in the sidebar, notifications; the score line (A71-4) or any cost; a remark on
my-courses, the course page or a lesson line; an anchor to one check inside the attempt; the transcript;
reviews and hints from `mentor_reviews` (F16, F17 are not built; Release below). F18.3-F18.5 are not built
either: when a later task builds them on the #525 dashboard they follow this section (program, F39, then
F18.3, F18.4, F18.5), because F39 ships first and moving a shipped section changes a Tab order the learner
knows, and F18.5's note qualifies the page's last figure.

**Release:** one boundary for the whole class (section, h2, rows, empty text, error text, the row link):
before the F39 dev issue (`ia.md` FU46) ships, nothing of F39 is rendered; from it, all of it, in the page
states named above (R6: the feature works from that release, because `rubric` is a shipped kind,
`apps/web/lib/progress/shipped-kinds.ts`). A second boundary for reviews only: once F16 ships (a writer of
`mentor_reviews`), a `completed` review with a non-empty body joins the same list, under the same heading
and cap, newest first. Its row form (outcome word, which time orders it), and whether "Замечания ментора"
then needs a second empty text, are decided by the design task that builds F16; until then F39 reads no
`mentor_reviews` row. The stale #37 rows of `ia.md` (A71-12, R6 "Progress by release (#72)") are FU45's.
