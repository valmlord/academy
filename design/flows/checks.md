# Journey: checks

Page: lesson. The check bar is the region "Проверка", drawn under the left pane and visible on every tab
and at every width: "Проверить", one status line and a timer. It is a sibling of the "Урок" region, not
inside it (rule R3 in `ia.md`). Disabled "Проверить" follows R1, live elements and focus R2, unshipped check
kinds R6, attempt limits R7. Per-check results and attempt counters live in the Проверки tab; the attempt
history is from #35 (`progress.md` F19, R6). Sources: `docs/learning-process.md` §1 (check results on the left) and §2 (the "Check"
button runs the checks from `lesson.yaml`; agent checks spend tokens, each has a budget); #34 (results
streamed over SSE, timeout marked as timeout, concurrent checks do not collide, saved as an attempt); #39
(hidden-task, timeout and budget from `lesson.yaml`); #37 (rubric checks, a budget per call, cost logging);
#68 (attempt limits and the mentor threshold per check; in the lesson contract as `attempts.limit` and
`attempts.mentorAfter`, `packages/lesson-schema`); ADR-0007 (attempt and
result statuses, completion; item 5 "Attempt scope": an attempt is one grading run over a non-empty subset
of the lesson's checks; item 5's "grading run" covers a run and, from #36, a quiz send, while "run" below is
only the vocabulary's run, "Words"); task.md "Как проверяется" and "Попытки и подсказки" in all six module 00 lessons;
`packages/lesson-schema` check fields; Stepan's decisions for #69 (B0: both "limit known" and "limit
unknown" are designed, the lesson contract is not changed; S1-S12 of 2026-11-03 and 2026-11-04, cited below
by id: S7 no "Повторить", S8 no other-tab reason, S9 the #34 requirements, S10 no outcomes polish, S11 a
passed check that spends tokens is not re-run, S12 a passed lesson for which a run would include no check
has nothing to run: each counted check is passed and spends tokens (S11) or is closed (S2); #147 widened it
from "whose counted checks all spend tokens", "Nothing to run" below).

Release words used below: **v1** is the lesson page once #34 ships on the ADR-0007 amendment the #69 design
note asked for, made by #101 (ADR-0007 "Amended by #101": closed checks, format errors, counting and the
lesson outcome);
**limit known** needs #68 as well; **from #37 / #39** marks checks that spend tokens (rubric, hidden-task).

Words (`ia.md` vocabulary, rows "run", "attempt record (of a run or of a quiz send)" and "attempt (one
check's result)"): a **run** is one press of "Проверить" (or "Запустить" in the budget confirmation); the
check bar calls it "проверка" ("Идёт проверка"), and ADR-0007 saves it as one **attempt** record. From #36
an answered quiz send is saved as an attempt record too, a **quiz attempt record**, which is never a run
(`progress.md` A72-17; widened at the merge of #72 with #70). In checks "attempt" /
"попытка" has two senses, and `ia.md` lists which words and strings belong to each (sign-in attempts,
"Слишком много попыток входа", and the reconnect tries counted by `CHECK_STREAM_RECONNECT_ATTEMPTS` are other
concepts with rows or names of their own):
- **the attempt record** (ADR-0007 item 5: the record of one run or, from #36, of one answered quiz send):
  in docs "attempt" alone, "attempt id", "attempt status", "attempt history" and the field `attemptId`; the
  fields `runningAttemptId` and `latestFinishedAttempt` name runs only, never a quiz attempt record
  ("Baseline of a re-read"); in UI copy only
  the history and review strings ("История попыток", "Попыток пока нет. Нажмите "Проверить", когда будете
  готовы.", "История попыток недоступна", "Ментор читает попытку").
- **one check's result in an attempt record** (an ADR-0007 `check_results` row; "in an attempt record", not
  "in a run", since the merge of #72 with #70), the unit the limit counts: in docs
  only next to a limit or counting word ("attempt limit", "last attempt", "attempts left" / "remain" /
  "leaves one attempt", "counted" / "failed attempt", "spends an attempt", "attempt counter") or as a quiz
  attempt (one sent quiz is one result of the quiz check, `quiz.md`), and the fields `attemptLimit`,
  `lastAttemptCount`; in UI copy every check-row, limit and quiz string: "Неудачных попыток: N" counts this
  check's counted failed results, "..., попытка не засчитана" says a result does not count (as the check
  bar's summary 4 it says that no result of the run counts toward a limit), "Стоимость попытки" is what
  this check's result cost. One run over two checks is one record and two results; one answered quiz send
  is one record and one result.

## Status of one check

A closed set (`ia.md` vocabulary). Colour is never the only signal: every status has an icon shape and a
word. The row shows exactly one status word, chosen in this order: during a run, "В очереди" or "Идёт" for
each check the run includes (see "Run composition"); otherwise "Закрыта: не пройдено" if the check is
closed; otherwise "Пройдено" if it ever passed (S1, sticky); otherwise the word of its latest result;
otherwise "Не запускалась". A check the run does not include (closed, S2; passed and spending tokens, S11)
keeps its word during the run. From #36 the quiz check row says "Ответы не отправлялись" in place of
"Не запускалась" and uses only "Пройдено", "Не пройдено" and "Закрыта: не пройдено" besides (`quiz.md`,
"Quiz check row in Проверки").

| Status | Russian label (exact) | Token, icon shape (prototype) | Counted as a failed attempt | Release | In the #69 prototype |
|--------|-----------------------|-------------------|-----------------------------|---------|----------------------|
| not run | "Не запускалась" | `muted`, dotted ring | - | v1 | yes |
| queued | "В очереди" | `info`, dashed ring | - | v1 | yes |
| running | "Идёт" | `info`, spinning ring | - | v1 | yes |
| passed (sticky, S1) | "Пройдено" | `success`, check mark | - | v1 | yes |
| failed | "Не пройдено" | `destructive`, cross | yes | v1 | yes |
| timeout, counted | "Время вышло" | `warning`, exclamation mark | yes | v1 | yes |
| timeout, not counted | "Время вышло, попытка не засчитана" | `warning`, exclamation mark | no | v1, when the server reports the timeout as not counted | yes |
| format error | "Ошибка формата, попытка не засчитана" | `warning`, exclamation mark | no | v1, only when the server tags the result as a format error | yes |
| runner error | "Сбой проверки, попытка не засчитана" | `warning`, exclamation mark | no | v1 | yes |
| closed | "Закрыта: не пройдено" | `destructive`, lock (new icon `closed`) | - (final) | v1, when the server reports the check closed | yes |
| failed, budget spent (variant of failed) | "Не пройдено: исчерпан бюджет $N" | `destructive`, cross | as the server reports | from #39 | yes, sample data |

**Token rule.** The icon says what kind of outcome the check reached, never whether it counts; counting
is carried by the words only ("..., попытка не засчитана"):
- `success` check mark: the grader's verdict is a pass (sticky, S1).
- `destructive` cross: the grader reached a verdict, and it is a fail on the work by the check's own
  criteria. The budget-spent variant is one: the server reports it as `failed` (ADR-0007
  result status), because the hidden-task's budget is one of its criteria (#39: "timeout and budget from
  `lesson.yaml`"; learning-process §2 "each has a budget").
- `warning` exclamation mark: the check did not reach a verdict on the work: it ran out of time (ADR-0007
  gives `timeout` its own result status, so the grader did not finish), it could not read the work
  (format error), or the platform failed (`error`, runner error). Counted or not, the shape is the same.
- `destructive` lock: closed, a final state (S2), not a result; the shape tells it from the cross.
- `info` shapes: in progress (queued, running). `muted` dotted ring: no result yet.

The shapes in this table and list are the prototype's (`proto.css` `.status-icon`); the app draws each status
with the lucide icon `design/system/README.md` "Custom pieces" maps to it, one shape per status there too
(`queued` a clock, `muted` a dashed ring, `warning` a triangle), so the token and the word stay as above.

Every row of the table above follows it: "Не пройдено" and its budget variant are verdicts (cross);
"Время вышло" in both variants, "Ошибка формата..." and "Сбой проверки..." have no verdict ("!"), although
the counted "Время вышло" counts like "Не пройдено" (ADR-0007 item 4 groups `timeout` with `failed` for the
attempt status, which is counting, not the icon). If #39 reports budget exhaustion as a guard rather than a
criterion (a result status other than `failed`), the variant moves to `warning` with a word of its own
(design note, residuals).

Why these choices:
- Runner error is `warning`, not `destructive` as in the #50 notes, by the token rule: the platform could
  not grade, so there is no verdict. Its label changes from "Не удалось запустить проверку" to "Сбой
  проверки, попытка не засчитана", because ADR-0007 puts a run that never started and a run that lost its
  runner into the same `error` status, and "запустить" is false for the second; the wording repeats the
  shape of the format error ("..., попытка не засчитана"), the other result that does not count.
- The timeout word follows the server's counting rule, because ADR-0007 does not state it and the learner
  must not read a counted attempt into an uncounted one: "Время вышло" alone is counted, like "Не
  пройдено"; the uncounted variant says so in the same words as the format error.
- The closed check gets its own icon shape, because "closed" and "failed" are both `destructive` and the
  shape is the second signal after the word.
- The format error label appears only when the server tags the result. Untagged, a format error reads "Не
  пройдено" and counts, which contradicts task.md (L1, L3, L4); that is a #34 requirement (design note,
  data requirements), not a design fallback.

## Check row fields

The row is a disclosure button (Collapsible); its accessible name is its visible text in DOM order. Every
field below is in the `ia.md` register.

Collapsed row, in order, each only when the meta table below says so:
1. status icon (`aria-hidden="true"`);
2. title (`lesson.yaml` `title`, as is);
3. status word (table above);
4. meta, in this order: the running time "M:SS из M:SS" (elapsed against `timeoutSec`), "лимит M:SS" (the
   check's `timeoutSec`), then "Осталась 1 попытка" with a warning icon (R7). The running time is not
   live: it sits inside the row's button, whose children are presentational, so it has no `role="timer"`
   there and is read as part of the button's name when the learner reaches the row. The kind is not shown
   (Stepan's #50 decision, kept for #69; label set for later in "Check kind" below).

**Row meta by status word.** Each meta item is tied to the status word shown, never to a result the word
does not describe ("лимит M:SS" never sits under "Пройдено" or "Закрыта: не пройдено").

| Status word shown | Running time "M:SS из M:SS" | "лимит M:SS" | "Осталась 1 попытка" (limit known, M - N = 1) |
|-------------------|-----------------------------|--------------|-----------------------------------------------|
| "Не запускалась" | - | - | yes (only a limit of 1 can leave one attempt before any run) |
| "В очереди" | - | - | yes |
| "Идёт" | yes, when the check has a `timeoutSec` (a rubric check has none: no time shown) | - | yes |
| "Пройдено" | - | - | never: a passed check spends no attempt (S1) |
| "Не пройдено", "Не пройдено: исчерпан бюджет $N" | - | - | yes |
| "Время вышло", "Время вышло, попытка не засчитана" | - | yes | yes |
| "Ошибка формата, попытка не засчитана" | - | - | yes |
| "Сбой проверки, попытка не засчитана" | - | - | yes |
| "Закрыта: не пройдено" | - | - | never: no attempt is left |

Open panel, in order, each only when the panel table below says so:
1. closed note: "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не
   откроют." (S2);
2. sticky-pass note, when the check passed earlier and its latest result is not a pass (S1): "Проверка уже
   засчитана. Последний результат: не пройдено" or "Проверка уже засчитана. Последний результат: сбой
   проверки". "не пройдено" is here a group word for every latest result that is a counted or uncounted
   miss without a runner error: failed, budget spent, timeout in both variants, format error; "сбой
   проверки" is the runner error (registered so in `ia.md`, check row note);
3. the grader message of the latest result, verbatim (`pre`), when that result has one; a message of only
   whitespace (spaces, tabs, line breaks) counts as none, because it would draw an empty box (#424); the UI
   adds no detail the grader did not give and never shows an older result's message, because the message must
   describe the status shown;
4. "Подробности" (the latest result is a runner error that carries a raw error, and the check is not
   closed): a Collapsible with the raw error as the server gives it, collapsed by default. A result of
   another attempt collapses it again, also when that result is a runner error again, because that is
   another error the learner has not read; the app keeps the expanded state per attempt
   (`apps/web/components/check-bar/check-rows-state.ts`). While the row shows "В очереди" or "Идёт" the
   panel is the counter only, so the button is gone, and the run's runner error with a raw error brings a
   new one. When the row goes from one result that shows the button straight to a newer one that shows it,
   with no "В очереди" or "Идёт" between (a read that shows the newer result: B9, B14, B17, B31, or a
   followed run's first read that finds the check already done), the button stays the same element,
   collapsed, and focus on it stays; a removed button sends its focus to the row's button (Background
   changes and focus);
5. cost: "Стоимость попытки: $N", the cost of this check's latest result (one check, not the run), when
   the server reports one (from #37 / #39);
6. counter: "Неудачных попыток: N" or "Неудачных попыток: N из M" (R7), in every row.

**Open panel by status word.**

| Status word shown | Closed note | Sticky-pass note | Grader message (latest result) | "Подробности" | Cost | Counter |
|-------------------|-------------|------------------|-------------------------------|---------------|------|---------|
| "Не запускалась" | - | - | - | - | - | yes |
| "В очереди", "Идёт" | - | - | - (the last result describes files now being graded again) | - | - | yes |
| "Пройдено", latest result a pass | - | - | if any | - | if any | yes |
| "Пройдено", latest result not a pass (S1; a command check only, S11) | - | yes | if any | if the latest is a runner error with a raw error | - (command checks spend nothing) | yes |
| "Не пройдено", budget variant | - | - | if any | - | if any | yes |
| "Время вышло", both variants | - | - | if any | - | if any | yes |
| "Ошибка формата, попытка не засчитана" | - | - | yes (index and field, task.md L1, L3, L4) | - | - | yes |
| "Сбой проверки, попытка не засчитана" | - | - | if any | when the result carries a raw error | if any | yes |
| "Закрыта: не пройдено" | yes | - | the closing result's, if any (a closed check is never run again, so its latest result is the one that closed it) | - | if any | yes |

A switch to the Задание tab and back closes no open row and collapses no expanded "Подробности", because the
page keeps both above the tab panels (Radix unmounts an inactive tab's panel) and a learner who checked the
task while reading an error expects it where it was; a newer result that arrives meanwhile collapses
"Подробности" as item 4 says and opens a row as "When a row is open" says.

**When a row is open (#609).** A row is open (its open panel shows under the row button) or closed. A
**newer result reaches a row** when the row's latest result becomes another attempt's; the same result
reached twice (a stream event, B18, then the read after the run's end, B19) is not newer. "В очереди" and
"Идёт" are not results: during a run a row's latest result is still the one before the run.
1. Default: a row is open when its check's latest result is not a pass (a counted or uncounted miss, a runner
   error, or the result that closed the check ("Закрыта: не пройдено", S2)), and closed when the check has no result or its latest
   result is a pass. "Пройдено" with a latest result that is not a pass (S1) is open, because its panel holds
   the sticky-pass note. From #36 the quiz check row follows the same rule: open on "Не пройдено" and
   "Закрыта: не пройдено", closed on "Ответы не отправлялись" and "Пройдено". Because the grader message and
   the counter, which only the open panel holds, are what a learner needs after a failed run and on coming
   back to a failed check (#609).
2. When the rows are drawn anew, every row takes its default: on a page load (B1-B3), from the page's own
   check-state read, so the first rendered page already shows them open or closed; on a step change that
   arrives on the practice step from another step; after the check-state error, at the first read that
   succeeds (B29). A load answered 401 draws no row. A step change that opens the practice step already shown
   draws none anew.
3. When a newer result reaches a row, by any path (the result stream during a run, B18; any check-state
   read that succeeds: after a start answer B4-B7, a re-read B8-B10 and B27, after a reconnect B13, B14, B17,
   after a run's end B19 and B21, after a refused press B31, after the check-state error B29; from #36 a quiz
   send's answer, B26), the row opens if that result is not a pass, also when the learner had closed it, and
   otherwise stays as it was: a pass never closes a row by itself, because the learner may be reading it.
4. A press of the row button opens or closes it. A row the learner closed stays closed until a newer result
   that is not a pass reaches it (3), the learner presses it again, or the rows are drawn anew (2). An open
   row stays open until the learner closes it or the rows are drawn anew (2). Nothing else opens or closes a
   row: not a run's start (B4-B8: an open row stays open, its panel drops to the counter), not a tab switch
   (above), not the one-pane switch, not a failed read (B30, B34), not a 401 (B35).
5. A row that opens by itself is not announced: the rows are not live ("Live regions"), and the status
   line's end text stays the one announcement of a run's end. It removes no control, so focus stays where it
   is ("Background changes and focus").

Not in the row: the kind (above), the attempt history (from #35, `progress.md` F19, R6), the key of a
bug-hunt check (from #613, F40: a block of its own below the check list). From #37 the
open panel also holds what `ia.md` A71-1 and A71-4 to A71-6 place there.

Counter: N is the number of counted failed results the server reports for this check: failed, budget
spent and timeouts the server counts; never a format error, a runner error, or any result after the
check's first pass (S1). M is the check's attempt limit, when the server reports one.

Money: "$" and the amount with two decimals and a dot ("$0.04", "$2.50"), as `mentor.md` writes it. Costs
are rounded up to the cent, because "$0.00" for a spend that was not zero would misinform; budgets are
shown as the server reports them.

## Run composition

A run includes (S1, S2, S11):
- every counted `command` or `bug-hunt` check (R6) that is not closed, passed ones included (S1: they are
  free, and the learner sees when their files break, through the sticky-pass note);
- every counted check that spends tokens (rubric from #37, hidden-task from #39) that is neither passed
  nor closed. A passed check that spends tokens is not run again (S11), because a re-run would spend the
  learner's money on a check that can only stay "Пройдено".

The server computes the included checks at the start and reports them with the run (design note, data
requirements), so the rows, the budget confirmation and the server never disagree. A quiz check is never in
a run: from #36 its row links to the quiz (F15).

**Nothing to run.** "Проверить" is `aria-disabled` (R1) in three cases, all on a lesson with at least one
counted check (`countedCount` >= 1):
- S3: the server reports the lesson finished and not passed ("Не пройден": no counted check open, at least
  one closed), by Stepan's decision S3 although its passed `command` checks could be re-run. Summary 6.
- S12, from #37 / #39: the server reports the lesson passed and a run would include no check (`hasNextRun`
  false): each counted check other than the quiz is closed, or passed and spends tokens (S11); a quiz never
  joins a run, passed or not. On a passed lesson a closed check or an open quiz can only be one
  added (or renamed) after completion (ADR-0007 rule 4). Summary 5, either form.
- The third case, from #36 (#134): the server reports the lesson "В процессе", no check is left
  for a run (each is closed, or passed and spends tokens, S11), and the quiz is the one open counted check.
  Summary 7, the quiz counted in M ("Пройдено: 0 из 2. Закрытых проверок: 1").

The reason is "Проверки завершены" while no counted check is open (S3; S12 with no quiz or a passed or closed
one), and "Все проверки, кроме квиза, завершены" while the quiz is open (the third case; S12 with a quiz added
after completion), because "Проверки завершены" next to an open quiz would contradict the quiz row
("Пройти квиз") and the status line's count, which holds the quiz as not passed. The quiz-open reason names
what is left without saying how the lesson ends; the quiz row's "Пройти квиз" in Проверки and the step "Квиз"
lead to it, and the check bar gets no control for it. A quiz pass or close leaves no counted check open, so
"Проверки завершены" then replaces the quiz-open reason, silently (`quiz.md` P7, P8). In every case the
status line holds its summary and "Открыть результаты" shows from page load (Live regions). Where this file
gives nothing to run summary 6 or 5, or the reason "Проверки завершены" (B2, B10, B29, B31, B35, "Live
regions", F13 error states and empty states), the third case reads summary 7 and both quiz-open cases the
quiz-open reason; the rest of each statement holds for them as written. After a run of F14.4 that closes
the last open counted check other than the quiz while the quiz is open, with every other counted check
closed or passed and spending tokens, "Проверить" takes the quiz-open reason ("Check bar status line",
"Проверить" after an end text). S3 is keyed on the stored
status, not on "every counted check passed or closed", because a passed lesson can meet that condition too
(state 4 of #147: a check added after completion closed) and stays "Пройден" (#101 D5, ADR-0007 rule 4); there
"Проверить" stays enabled and re-runs the passed `command` checks (S1), as after any "Урок пройден", and the
server agrees (`isInNextRun`, `apps/web/lib/progress/rules.ts`). A lesson with no counted check never shows
either reason: it has no check bar at all ("A lesson with no counted check" below), because "Проверки
завершены" would claim its checks are done while none has run.

## Attempt limits: limit known and limit unknown (R7)

R7 in `ia.md` is the rule; this table is every element it touches. "Limit known" means the server reports
a limit M for the check (from #68); "limit unknown" covers both a check whose limit the server does not
report and a check with no limit (task.md: "число попыток не ограничено"), because the learner is told the
same in both cases: no number to count against. Only a `command`, `rubric` or `hidden-task` check can have
no limit: in a visible lesson every `quiz` and `bug-hunt` check declares one (ADR-0001 item 8), and the
server reports every declared limit, so for those two kinds the right-hand column applies only to a server
that does not report it.

| Element | Limit known | Limit unknown or unlimited |
|---------|-------------|----------------------------|
| counter in the open row | "Неудачных попыток: N из M" | "Неудачных попыток: N" |
| last-attempt warning in the row meta | "Осталась 1 попытка", while M - N = 1 and the check is neither passed nor closed (row meta table) | never |
| last-attempt note in the check bar after a run | "Осталась 1 попытка" (exactly one such check) or "Проверок на последней попытке: N" (two or more) | never |
| closed state | when the server reports it; the warning showed from the run before | when the server reports it, with no warning before |
| quiz attempt line (D2, `quiz.md`) | "Попытка A из M" | "Попытка A" |

The warning shows only when exactly one counted attempt remains (S4), so the learner sees it before the
last attempt and not on every failure. It stays while that is true: a format error, a runner error or an
uncounted timeout on the last attempt leaves it in place.

Russian plurals. The one string whose words agree with a number is "Осталась 1 попытка", and S4 shows it
only for exactly one remaining attempt, so the app renders it as a fixed string, never through plural
rules. The three CLDR forms (one, few, many) are written out for any later change of S4 and are not
rendered by anything designed here: one (1, 21, 31, ..., not 11) "Осталась 1 попытка"; few (2-4, 22-24,
..., not 12-14) "Осталось 2 попытки"; many (0, 5-20, 25-30, ...) "Осталось 5 попыток". Every other number in
check copy follows a colon ("Неудачных попыток: N", "Закрытых проверок: N", "Проверок на последней попытке:
N", "Проверок со сбоем: N", "Пройдено: N из M"), a label form that needs no agreement; that is why the bar's
notes use it. The budget confirmation has no numeral next to a noun; its one count-dependent word pair is
chosen by the number of listed checks (F13.1, budget confirmation).

## Check bar status line

The status line holds one summary, the first that matches, and for summary 7 and the second form of
summary 5 only, notes joined with ". " in the order listed under summary 7. No final full stop, as in "Пройдено: 2 из 3". The run a summary describes is
the run this page started or attached to, or, after a background re-read, the latest finished run
(Background changes and focus). Summary 4 after a start that failed, and summary 8, describe the answer to a
press of "Проверить" that started no run (F13 error states, B31-B33); like every end text they stay until the
line changes, also once their cause has passed.

| # | When | Summary (exact) | Notes |
|---|------|-----------------|-------|
| 1 | a run of this lesson is going (started here, in another tab or before a reload) | "Идёт проверка" | - |
| 2 | the result stream dropped and the browser is reconnecting (automatically, or after "Переподключиться") | "Соединение с проверкой потеряно. Переподключаемся..." | - |
| 3 | the run's result could not be received: reconnecting failed `CHECK_STREAM_RECONNECT_ATTEMPTS` times or the stream was answered 404 (B15), a request of the bar was answered 401 while it followed the run (B35), or the check-state read after the run's end failed (B34) | "Не удалось получить результат проверки" | - |
| 4 | the run could not start (B33; B31 when its re-read cannot show why), or every check it included ended in a runner error | "Сбой проверки, попытка не засчитана" | - |
| 8 | "Проверить" was answered that a restart or reset of the environment is under way, started in another tab or window (B32); no run started; it describes that answer and stays after the restart ended, as summary 4 stays after its fault cleared | "Проверка не началась: окружение перезапускается" | - |
| 5 | the server reports the lesson passed: every counted check passed | "Урок пройден" | - |
| 5 | the server reports the lesson passed and at least one counted check is not passed (#101 D5: a check added, or a kind shipped, after completion; state 4 of #147) | "Урок пройден. Пройдено: N из M" | the notes of summary 7, each under its own condition |
| 6 | the server reports the lesson finished and not passed (S3) | "Урок завершён: не пройден. Пройдено: N из M" | - |
| 7 | otherwise, after a run | "Пройдено: N из M" | "Закрытых проверок: N" (one or more counted checks closed); "Осталась 1 попытка" or "Проверок на последней попытке: N" (R7, limit known); "Проверок со сбоем: N" (one or more checks of this run ended in a runner error) |

Summary 8 (#406) is numbered after 7 so that every reference to summaries 1-7 keeps its meaning, and is listed
after 4 because, like 4 after a start that failed, it answers a press that started no run. No run is going
when it is set: a restart or reset is refused while a run is going (`apps/web/lib/workspace/maintenance.ts:92`),
and while one holds the lesson no run starts (`apps/web/lib/check-run/start.ts:110-112`), so no other summary
describes the same moment. Its present tense is true when the press is answered; the line keeps it after the
restart ended, as summary 4 keeps "Сбой проверки" after a transient fault cleared, and "Проверить" stays enabled,
so the next press starts the run.

N and M in "Пройдено: N из M" are the passed and the counted checks (R6) as the server reports them
(`passedCount`, `countedCount`); M includes closed checks, which count as not passed. Summaries 5 and 6
come from the lesson status the server reports (`outcome`), never from the browser's own count, because the
bar and the dashboard must say the same; ADR-0007 counts counted checks only (rule 1, "Amended by #101"),
so the bar, the dashboard and the catalog use one count. Which form of summary 5: the first when
`passedCount` equals `countedCount`, the second otherwise; no other field is needed. "Урок пройден" can
show while a counted check is closed or open: a passed lesson stays passed (#101 D5, ADR-0007 rule 4: "a check
added later, or a newly shipped kind, never reopens it"), and the second form then says what that check
did, because summary 5 alone would hide "Пройдено: N из M", "Закрытых проверок: N" and "Осталась 1 попытка"
for a check the learner can still fail or has closed. What the server guarantees is the other direction: a
lesson never becomes "Пройден" while a counted check is closed (ADR-0007 rule 4), so the second form arises
only for a check that joined the lesson's counted checks after it was passed.

From #36 a quiz send also changes this line: which notes of summary 7 count the quiz, and the two
exceptions to this section after a quiz send ("Открыть результаты" shown with an empty line, P7 and P8;
in S3 an empty line in place of summary 6 until a reload, P8), are in `quiz.md` "Check bar after a quiz
send". The second form of summary 5 holds notes as summary 7 does, so a quiz send that makes it untrue (the
added quiz passes or closes) is P7's case too; `quiz.md` names only summary 7 there, a seam for #36 (`ia.md`
FU28).

Examples:

| Situation | Status line |
|-----------|-------------|
| L1, one counted check, failed, limit unknown | "Пройдено: 0 из 1" |
| L1, failed, 9 failed of 10 | "Пройдено: 0 из 1. Осталась 1 попытка" |
| L1, the check closed | "Урок завершён: не пройден. Пройдено: 0 из 1" |
| four checks: one passed (runner error on its re-run), one closed, two on their last attempt | "Пройдено: 1 из 4. Закрытых проверок: 1. Проверок на последней попытке: 2. Проверок со сбоем: 1" |
| three checks: two passed, one closed | "Урок завершён: не пройден. Пройдено: 2 из 3" |
| every counted check passed | "Урок пройден" |
| a passed lesson, its `command` check passed; a check added later, closed (state 4) | "Урок пройден. Пройдено: 1 из 2. Закрытых проверок: 1" |
| a passed lesson, its `command` check passed; a check added later, open, failed, one attempt left (limit known) | "Урок пройден. Пройдено: 1 из 2. Осталась 1 попытка" |
| the stream ended without a result (ADR-0007 `error`), one check | "Сбой проверки, попытка не засчитана" |

"Открыть результаты" is shown while the status line holds an end text (summaries 4-7) or summary 8: from the
end of a run, from a background re-read that finds a newer finished run, or from a press of "Проверить" that
started no run (B31-B33), until the next run starts or the learner
leaves the page; in the nothing-to-run state (S3, summary 6; S12, summary 5 in either form; the third case,
summary 7; Run composition) from page load: with no counted check open, because then "Проверить" is
permanently disabled and the results are the only next step; with the quiz open, because the results hold
the quiz row, whose "Пройти квиз" is the next step.

"Проверить" after an end text, and after summary 8: enabled, so after "Урок пройден" (either form) the learner can re-run the
passed `command` checks (S1; a passed check that spends tokens is not re-run, S11) and any open check added
after completion; `aria-disabled` when nothing is left to run (Run composition, "Nothing to run"): with
"Проверки завершены" while no counted check is open, in S3 by Stepan's decision S3 although the passed
`command` checks of that lesson could be re-run too, and with "Все проверки, кроме квиза, завершены" while
the quiz is open (the third case, also right after the run that closes the last open counted check other
than the quiz; S12 with a quiz added after completion); after a 401, B35's reason; the environment reasons of R1 otherwise; from #37 the
mentor call's reason (`ia.md` A71-7).

## Live regions

**One rule.** The check bar status line is the only live element of checks (R2; from #37 the region
"Проверка" also holds the mentor's, `ia.md` A71-9). Its text changes, and so
is announced, exactly when this page learns of a change in the lesson's run: a run started or found
(summary 1), the stream lost (2), the run's result could not be received (3), a run ended or could not start
(4-8; a press refused with nothing left to run: 5 or 6, B31), a run that ended while the tab was hidden found
on return (4-7), the lesson's state found by the first
check-state read that succeeds after a load that could not read it (1 unless the line holds it, 5 or 6, or the
end text 4-7 of a followed run the page gave up on; B29). Everything else is rendered silently: the text the
page loads with, the rows, every running time, the R1 reasons (read when the learner reaches "Проверить"),
the Проверки tab's name, and "К окружению" appearing or going (the environment status text announces the
environment change in its own container, R2). Every change the learner must notice is therefore a text
change of the status line. A change that yields the string the line already holds is re-set in two cases
only: B9 or B10 (a newer run ended elsewhere with the same end text as the run shown; B10 when it is
summary 5 again, S12) and a press of "Проверить"
answered with the text the line holds (any text B31-B33 set: summary 4 or 8 again, or summary 5 when B31's
re-read finds S12 while the line holds the same form of "Урок пройден" from a run's end), because every press
must be answered; then the page empties the container and sets the text again after the gap below, so it is
still announced. A press of "Проверить" answered 401 while no run is followed sets no text in this line: F2's alert answers it, its text set again when it already showed (B35, "The 401 rule"; `ia.md` R2 "A press answered 401"). A press never meets summary 1, 2, 3 or 6 on the line, because "Проверить" is `aria-disabled`
with each of them (R1; summary 6 is S3, "Проверки завершены"), so B31 cannot answer with summary 6 or 1 equal
to the line. In every other case a text equal to the one the line holds is not set again and nothing is announced (B29
finding a run going after a 409 attach or a held reconnect has set summary 1), and a re-read that finds
nothing new (B11) sets nothing.

**Text gap.** Between two consecutive texts of the status line, including the empty one of an equal-string
re-set, at least `CHECK_STATUS_TEXT_GAP_MS` passes (a parameter set by #34, about 100-150 ms, and never less
than one rendered frame). A text due sooner waits for the gap; only the newest waiting text is set. Because
browsers compare the accessibility tree once per rendered frame, "X", "", "X" inside one frame, or two texts
inside one frame, can reach a screen reader as no change or as the second text only; the gap makes each text
its own change. It also covers a reconnect cycle that fails at once (B16 then B17), whose duration has no
lower bound.

**Baseline of a re-read.** The page keeps one value: the id of the latest finished run it has read
(`latestFinishedAttempt.attemptId`, null when no run has ever finished). **Runs only:** the check-state
read (#34) serves in `latestFinishedAttempt` and `runningAttemptId` attempt records that are runs, never a
quiz attempt record (from #36, `progress.md` A72-17; a record whose result has `check_kind = 'quiz'`,
which a run never holds, "Run composition"), and #36 writes a quiz attempt record already finished, never
`running` (`quiz.md` "Requirements for #36", item 11). So a quiz send, in this page or another browser
tab, never changes this baseline, never makes a re-read B8, B9 or B10, never sets a run's end text and
never attaches a run; what a re-read does with a quiz attempt record it finds is B27. From #723 the attempt
history (#35) keeps a baseline of its own over every record kind (`progress.md` F19 Loading); until then it is
re-read when this baseline changes (`progress.md` F19, "As #713 builds F19"). This baseline is set on load from the
check-state read, and replaced by the id of every run whose end this page shows: its own or an attached
run's end (B19), a reconnect that finds the run ended (B14, B17), and a re-read that shows a newer run
(B9, B10). A press answered with no attempt record (B31-B33) leaves it as it is, except that B31's re-read sets
it as B10 does when it shows nothing to run. After a load that could not read the check state (B28) the page
has no baseline until a check-state read succeeds, and that read sets it (B29), unless the page follows a run whose
end it has not shown and that read does not find the run going: such a read may hold that end or a later one, so the
page keeps no baseline until a later read sets it or the page shows that end (B14, B17, B19; B29 in summary 3). A re-read
compares the server's `latestFinishedAttempt.attemptId` with this baseline, never with what the status line
holds, so:
- on a page loaded with an empty status line (B1) the baseline is the run that ended before the load; a
  re-read that finds the same id changes nothing (B11, the line stays empty), one that finds another id
  shows that run's end text (B9);
- after this page's own or attached run ended (B19) the baseline is that run; the same id is B11, another
  id (a later run elsewhere) is B9;
- on a tab that gave up its stream ("Не удалось получить результат проверки", summary 3) the baseline is
  still the run that ended before the one it followed, because this page never saw that one end; a re-read (none after a 401, B35)
  that finds it still going re-attaches (B8), one that finds it ended has another id and shows its end text
  (B9); B11 cannot occur there. After a load that could not read the check state (B28) there is no baseline
  (unless a read found that run going and set it, which is the case above), but the page knows the id of the run
  it followed: the first read that succeeds re-attaches if that run is
  still going and otherwise shows the end text of `latestFinishedAttempt` (B29), so B11 cannot occur there
  either.

**Which tabs re-read.** Every tab that holds no live result stream re-reads the check states when it becomes
visible (`visibilitychange` to visible, S9): a tab that never attached, a tab whose run ended, and a tab in
summary 3. A tab holding a stream (summary 1, or summary 2 while it reconnects) does not, because its stream
or its reconnect read (B13, B14, B17) already reports the run. Nor does a tab whose bar got a 401 (B35), also after the learner signed in again in another tab, because F2's alert stays until the page is loaded again and a bar that came back beside it would contradict it. The way back is "Войти снова" in that alert, one press with no form when the learner is signed in already (`apps/web/app/sign-in/page.tsx:21-22`), or a reload. The bar learns of an ended session only from its own requests: when another part of the page finds it first (the terminal, the idle warning's read), F2's alert shows, and the bar is in B35 only once a request of its own is answered 401.

**Containers and order.**
- The status line is an always-present `role="status"` container. On load it is empty, except in the
  nothing-to-run state (Run composition: S3 with summary 6, S12 with summary 5 in either form), where the page renders it with that text inside, so it is not announced on load (a live
  region's initial content is not announced); the `aria-disabled` "Проверить" carries the reason. Disabled
  reasons are never put in it (R1).
- Text changes and their order: `Background changes and focus` below lists every transition with its text.
  The pairs that must reach a screen reader as two announcements are always two different texts: a lost
  stream (2) is followed by 1, an end text or 3; a manual "Переподключиться" sets 2 for the whole
  reconnect cycle, then 1, an end text or 3 again; every two consecutive texts are at least the text gap
  apart.
- The last-attempt warning, a closed check and a runner error are announced only through the status line
  (summaries 4 and 6 and the notes of summary 7), once, at the end of the run; the rows are not live.
- The timer next to the status line ("0:42") is a separate element with `role="timer"` (not announced),
  outside the status element. It counts from the run's start time on the server, so every tab and a
  reload show the same time; it is removed in summaries 3-7.
- Check rows in Проверки are not live, and their running times are part of the row button's name, not
  live timers (Check row fields). Nor is the key block of a bug-hunt check (F40). A screen reader user hears
  the run start and end once, and reads the rows when they open the tab.
- The Проверки tab's running badge is not colour or a spinner alone: while a run is known to be going
  (summaries 1 and 2), the tab's accessible name is "Проверки, идёт проверка" (visually hidden text inside
  the tab), back to "Проверки" otherwise. The name change is not announced (silent, by the rule above).
- The budget confirmation is a modal AlertDialog, not a live region: focus moves into it.

## Background changes and focus

Every transition that adds, removes or replaces a check-bar control or a control inside an open check row,
whether the learner activated it or not. "Проверить" is never removed in a lesson with checks the
platform runs (R1 keeps it in place), and the row buttons are never removed (the rows are the lesson's
counted checks). The controls that can go are "К окружению", "Переподключиться", "Открыть результаты" and
"Подробности" in an open row, "Повторить" of the check-state error in Проверки (B29, #406), from #36 "Пройти квиз" in an open quiz check row (B26, B27), and from #37
the mentor controls (`ia.md` A71-7, A71-8). R2 states the focus rule once; this table is every case of it
but the mentor controls'. The prototype and the acceptance run test each row (design
note, author phase).

"Подробности" in an open row goes by the row's data, not its word (Check row fields, item 4): when the row
starts to show "В очереди" or "Идёт" (a followed run's read or stream event for the check, after B4-B8 or B31
with a run going), when its latest result becomes another attempt's that is not a runner error with a raw
error, or when the check is now closed. These are this table's "whose check the run includes" and "whose
result changed". A newer runner error with a raw error that reaches the row with no "В очереди" or "Идёт"
between keeps the button, collapsed, with focus on it. B34 and B35 change no row, so they remove no
"Подробности" (one a result brought during the run, B18, stays); B29 has none to remove, because no row is
drawn under the check-state error.

A row that opens by itself ("When a row is open", 2 and 3) adds the controls of its open panel and removes
none: "Подробности" (a runner error with a raw error, collapsed), from #36 "Пройти квиз" (the quiz row while
an attempt can be made), from #37 the mentor controls (`ia.md` A71-1, A71-6). Focus stays where it is, on
"Проверить", on another row's button or inside another row's panel, in every row of the table that brings a
newer result (B3-B10, B13, B14, B17-B19, B21, B26, B27, B29, B31); their focus column names removed controls
only, and an added one takes no focus.

| # | Transition (who triggers it) | Status line text (announced) | Controls removed or replaced | Focus, if a removed control had it |
|---|------------------------------|------------------------------|------------------------------|------------------------------------|
| B1 | Page load, no run going | empty (nothing to announce) | - | page start (no control had focus) |
| B2 | Page load in the nothing-to-run state (S3, or S12: a passed lesson for which a run would include no check) | summary 6 or 5 rendered with the page, not announced | - | page start |
| B3 | Page load, the server reports a running run (attach) | summary 1, announced when the read returns | - | page start |
| B4 | Learner presses "Проверить" and the run starts | summary 1 | "Открыть результаты" | focus is on "Проверить" (activated), stays |
| B5 | "Проверить" refused because a run is going (409), attach | summary 1 | "Открыть результаты" | stays on "Проверить" |
| B6 | "Запустить" in the budget confirmation: the run starts, or is refused (409) and the page attaches | summary 1, set after the dialog has closed and focus is on "Проверить" (a status change behind an open modal may not be announced) | the dialog closes; "Открыть результаты" | "Проверить" (`aria-disabled`, "Дождитесь окончания проверки") |
| B7 | A "Действия" item refused (409, F11), attach | summary 1 | "Открыть результаты" | focus is on "Действия" (F11 error states), stays |
| B8 | Tab without a live stream becomes visible (Which tabs re-read), the re-read finds a run going | summary 1 | "Открыть результаты", "К окружению", "Переподключиться", whichever was shown; "Подробности" in an open row whose check the run includes (its panel drops to the counter) | "Проверить" (check bar); that row's button (open row) |
| B9 | Tab without a live stream becomes visible, no run going, and the re-read's `latestFinishedAttempt.attemptId` differs from the page's baseline (Baseline of a re-read) | that run's end text (4-7); the baseline becomes its id | "Переподключиться"; "К окружению" if the environment now runs; "Открыть результаты" is shown (kept if it was there); "Подробности" in an open row whose result changed | "Проверить" (check bar); that row's button (open row) |
| B10 | As B9, and that run left nothing to run (S3; S12, a passed lesson for which a run would include no check) | summary 6 or 5; the baseline becomes its id | "К окружению", "Переподключиться"; "Подробности" in an open row (a closed check's panel has none; the latest result changed); "Открыть результаты" is shown | "Проверить" (now `aria-disabled`, "Проверки завершены"); that row's button (open row) |
| B11 | Tab without a live stream becomes visible, no run going, and the re-read's id equals the baseline, and the quiz check is as the page shows it (otherwise B27) | unchanged, nothing set, nothing announced (after a load with an empty line it stays empty) | - | - |
| B12 | The result stream drops: a connection to it ends without the run's end (one that held, or the first one after B3-B8), or the first connection fails ("Result stream connections": 429, 503, a close without the end inside 2 s, no outcome in 10 s); 401 is B35, 404 is B15 | summary 2, then the automatic cycle | - | - |
| B13 | A reconnect try holds ("Result stream connections": the server answered with the stream and it stayed open 2 s), run still going | summary 1, set when the try holds; the page then re-reads the check state (if that read fails: B30, summary 1 stays; a 401: B35) | - | - |
| B14 | A reconnect try delivers the run's end (it ended meanwhile), and the check-state read after it succeeds (otherwise B34; a 401: B35) | its end text (4-7); the baseline becomes its id | "Подробности" in an open row whose result changed | that row's button |
| B15 | The automatic cycle ends with `CHECK_STREAM_RECONNECT_ATTEMPTS` failed tries, or any connection is answered 404 (at once, the first one included, no further try) | summary 3 | - ("Переподключиться" is added after "Проверить") | - |
| B16 | Learner presses the check bar's "Переподключиться" | summary 2, for the whole new reconnect cycle, whose first try starts at once | "Переподключиться" (removed while the cycle runs) | "Проверить" |
| B17 | The manual cycle ends: a try holds with the run going / a try delivers the run's end and its read succeeds / every try failed, or a 404 | summary 1 / its end text (the baseline becomes its id) / summary 3 again, at least the text gap after summary 2 (a failed read after the end: B34; a 401: B35) | on failure "Переподключиться" comes back after "Проверить"; when a try delivers the run's end, "Подробности" in an open row whose result changed | focus is on "Проверить", stays; that row's button (open row) |
| B18 | A check's result arrives during a run | unchanged (rows are silent) | that row's panel is replaced (it showed only the counter while "В очереди" or "Идёт"); after B28: no rows (#406) | - |
| B19 | The run ends (own or attached) and the check-state read after it succeeds (otherwise B34; a 401: B35) | its end text (4-7); the baseline becomes its id | - ("Открыть результаты" is added) | - |
| B20 | The environment stops (idle stop, memory limit, a Docker restart), no run going | unchanged (the environment status announces it) | - ("К окружению" is added after "Проверить") | - |
| B21 | The environment stops during a run | the run ends with runner errors: its end text (4 or 7 with "Проверок со сбоем: N") | as B19, then B20 | - |
| B22 | The environment becomes creating, starting or running (its own action, auto-start, another tab) | unchanged (silent) | "К окружению" | "Проверить" |
| B23 | Budget confirmation open, and a change alters its list, its sum or the state of "Проверить" (B8-B10, B20, B22, any re-read) | as that change, set after the dialog has closed and focus is on "Проверить" | the dialog closes, nothing runs | "Проверить" |
| B24 | Budget confirmation: "Отмена" or Esc | unchanged | the dialog closes | "Проверить" |
| B25 | Learner presses "Открыть результаты" | unchanged | - | the Проверки panel heading (F13.4) |
| B26 | A quiz send is answered (from #36; `quiz.md` "Check bar after a quiz send") | emptied silently when the send makes its text untrue (P7) or leaves nothing to run (P8), nothing set, not announced (the quiz result block or the quiz notice says the outcome); otherwise unchanged | P8: "К окружению", "Переподключиться"; "Проверить" becomes `aria-disabled` "Проверки завершены", silently; "Открыть результаты" is shown (kept if it was there). A pass or close: "Пройти квиз" in an open quiz check row | "Проверить" (as B10); the quiz row's own disclosure button for "Пройти квиз" (as B8-B10, B14) |
| B27 | Tab without a live stream becomes visible, no run going, the re-read's id equals the baseline, and the quiz check differs from what the page shows (its state or its failed count: the server recorded a quiz send this page has not shown, sent in another browser tab or by this page's own send that timed out, `quiz.md` F15 Error states; from #36) | nothing set, nothing announced: the line follows `quiz.md` "Check bar after a quiz send", row "refused", by the quiz's current state (P7: an untrue summary 7 is emptied silently; P8: nothing to run, the line empty; otherwise unchanged), because a quiz attempt record is not a run and a quiz send never sets a text in the line (P6); the quiz check row changes silently; from #723 the history applies the same read (`progress.md` F19 Loading) | P8: "К окружению", "Переподключиться"; "Проверить" becomes `aria-disabled` "Проверки завершены", silently; "Открыть результаты" is shown (kept if it was there). A pass or close: "Пройти квиз" in an open quiz check row | "Проверить" (as B10); the quiz row's own disclosure button for "Пройти квиз" |
| B28 | Page load, the check state cannot be read (F13 error states, #406) | empty (nothing to announce) | - (the Проверки panel shows the check-state error in place of the check rows) | page start; with the attempt deep link (from #35) the error heading, once, on load (`ia.md` "Attempt deep link", row 6) |
| B29 | After B28, a check-state read succeeds ("Повторить", a visibility re-read, or the read after a start answer or after a run's end) | the baseline is set from this read, unless the page follows a run whose end it has not shown and this read does not find that run going (the run's stream, its reconnect cycle or its end read still owes that end, B34, B15): then the page keeps no baseline, so a later read in summary 3 shows that end, never B11. A "Повторить" read answered while a start is pending or while the page follows a run with its stream, its reconnect cycle or its end read going only fills the view (the rows, with the followed run's words when it finds that run going): it attaches nothing, follows no other run and sets no status text, because the start answer, the stream or the end read reports the run. Any other read: a run going: summary 1 (attach, as B8), unless the line already holds it (after B5-B7 or B13): nothing set, nothing announced; nothing to run: summary 6 or 5 (as B10); no run going and the line in summary 3 for a run this page followed and whose end it has not shown (B15, B34; the page knows that run's id): the end text (4-7) of `latestFinishedAttempt` (as B9); otherwise nothing set (as B11), unless the read follows the end of a run this page followed (B14, B17 and B19 set its end text) or answers a refused press (B31 sets the text) | the check-state error ("Повторить", its heading) is replaced by the rows, from #35 with the history (nothing announced by it; from #723 its own baseline set from this read, `progress.md` F19 Loading); a run going: as B8; nothing to run: as B10; the summary-3 case: as B9 ("Переподключиться" goes, "Открыть результаты" is shown, "Проверить" enabled) | the Проверки panel heading "Проверки" (`tabindex="-1"`, B25's target) when focus was in the check-state error; otherwise as B8, B9 or B10 |
| B30 | A check-state re-read fails: a visibility re-read, or the read after a 409 attach (B5-B7) or after a held reconnect (B13); the reads after a refused press and after a run's end are B31 and B34; a 401 is B35 | unchanged, nothing set, nothing announced (B5-B7 and B13 have set summary 1 from the answer's run id or the stream); a tab in summary 3 stays in it; the next visibility change reads again | - | - |
| B31 | "Проверить" is refused because nothing is left to run (`refused`, `no-check-in-next-run`); the page re-reads the check state | the read shows nothing to run: summary 6 or 5, the baseline becomes its id; the read shows a run going: summary 1 (attach, as B8); anything else, or the read fails (a 401: B35): summary 4; a text equal to the line is set again after the gap (Live regions: summary 4 again, or summary 5 in S12) | nothing to run: "Проверить" becomes `aria-disabled` "Проверки завершены", "Открыть результаты" is shown, "Подробности" in an open row whose result changed; a run going: as B8, "Открыть результаты", "К окружению", "Переподключиться", whichever was shown, and "Подробности" in an open row whose check the run includes; summary 4: "Открыть результаты" is shown (kept if it was there) | focus is on "Проверить" (activated), stays; that row's button (open row); a run going (as B8): "Проверить" from a removed "Открыть результаты", "К окружению" or "Переподключиться" |
| B32 | "Проверить" is answered that a restart or reset of the environment is under way (`start-failed`, `environment-maintenance`; started in another tab or window) | summary 8; the baseline unchanged | - ("Открыть результаты" is shown, kept if it was there) | focus is on "Проверить", stays |
| B33 | "Проверить" cannot start for another reason (`start-failed` with no reason, `failed`; a 401: B35) | summary 4; the baseline unchanged | - ("Открыть результаты" is shown, kept if it was there) | focus is on "Проверить", stays |
| B34 | The run's end arrives (B19, or a try that delivers it, B14, B17) and the check-state read after it fails (a 401: B35) | summary 3; the baseline unchanged, so a later check-state read that succeeds shows the end text (B9; after B28, with no baseline, B29) | the timer, the spinner and the tab badge go; "Проверить" `aria-disabled` "Результат проверки ещё не получен" ("Переподключиться" is added after it); "Подробности" in an open row whose result changed (the rows are as the stream left them; after B28 there are none) | that row's button (open row); otherwise focus stays |
| B35 | Any request of the check bar is answered 401 (the session ended): a connection to the result stream (the first one or a try), any check-state read ("Повторить" of the check-state error included), or the start answer to "Проверить"; also a read that a later press or a newer read has overtaken. Its scope, "follows a run" and the answer to a press: "The 401 rule" below the table | a run followed: summary 3 (the line already holds it: nothing set, nothing announced); no run followed: unchanged, nothing set. In both F2's alert shows (`auth.md` F2.1), announced by its own container. The baseline unchanged | in both, until the page is loaded again ("Which tabs re-read"): the bar makes no new request, later presses of "Проверить" and "Повторить" do nothing, and late answers change nothing; "Повторить" of the check-state error stays, `aria-disabled` "Сначала войдите снова". A run followed: "Проверить" `aria-disabled` "Результат проверки ещё не получен" with no "Переподключиться" (removed if shown); the timer, the spinner and the tab badge go; the rows as B34 leaves them. No run followed: "Проверить" `aria-disabled` "Сначала войдите снова", unless "Проверки завершены" or "Все проверки, кроме квиза, завершены" holds (R1 order), so "К окружению" goes; "Открыть результаты" stays if shown | "Проверить" (from "Переподключиться" or "К окружению"); that row's button (from "Подробности" in an open row, as B34); otherwise focus stays, also on a pressed "Проверить" or "Повторить" |
| B38 | A status bar action "Повторить" or "Запустить снова" (`lesson-environment.md` F8, F10) is answered 401 at its start (the session ended; `ia.md` R2 "A press answered 401", row B38) | unchanged, nothing set (F2's alert answers the press) | "К окружению" comes back after "Проверить" when the environment does not run at the answer (B22 removed it at the press; nothing was started); "Проверить" has the reason of the current state at the answer (`lesson-environment.md` A456-2). Not when the start succeeded and the ticket after it was answered 401: the environment runs | - (nothing with focus is removed) |

B36-B38 are rows of `ia.md` R2 "A press answered 401", which holds every press answered 401; B38 is repeated
above because it adds a check-bar control. The next free check-bar id is B39.

**The 401 rule (B35).** Every row and sentence of this file that says what happens when a connection, a check-state
read or a start fails, cannot be read or cannot start is about any outcome but a 401; a 401 to any of them is
B35. The page **follows a run** from the moment a start answer, a refusal or a check-state read names it (B3-B8, B31)
until the page shows its end text, so the line then holds summary 1, 2 or 3; a press of "Проверить" whose start is not
answered yet follows none. **A press answered 401:** the rule is `ia.md` R2 "A press answered 401" (row B35); this bar adds its data. The presses:
"Проверить" (from #37 / #39 also "Запустить" in the budget confirmation, B6) and "Повторить" of the check-state error,
whichever pending request of the press brings the 401 (the start answer, the read after a refusal, B31). The other live
text that answers such a press instead of the alert's re-set: a new text of the status line (summary 3, a run followed);
when the line gets no new text and the alert already showed at the press, R2 sets the alert again. A 401 that answers
no such press never sets it again. Because the reason "Сначала войдите снова" is not live (R1), it is not the answer to
a press. Both are in the app since `ia.md` FU38 (the reason #458, the re-set #557).

**A load answered 401** (#425): when the page's check-state read on load is answered 401, the Проверки tab shows
its heading "Проверки" only: no check row, no empty text and no check-state error, because the page has no state
to draw and F2's alert already says why and offers "Войти снова"; the check bar is B35 with no run followed. The
tab panel stays a Tab stop with nothing focusable inside. Only a new page load brings the rows (after signing in,
"Войти снова" opens the lesson again), because after the 401 the check bar makes no request (B35).

A change that removes nothing the learner has focus on never moves focus: the page moves focus only when the
focused element is removed or the dialog holding it closes.

## F13: Run the checks and read the result

**Goal:** find out whether the task is done, and what to fix if it is not. Source: learning-process §2;
#34; task.md "Как проверяется"; G1, G2.

**Entry:** "Проверить" in the check bar, from any left-pane tab and in one-pane mode from either pane.

**Steps (6):**

1. F13.1 Learner presses "Проверить". It starts one run over the checks of "Run composition": every
   counted `command` check that is not closed (S2), passed ones included (S1), and from #37 / #39 every
   token-spending check that is neither passed nor closed (S11). A quiz check is never run by it: from #36
   its row links to the quiz (F15). When the run includes a check that spends tokens, the budget
   confirmation opens first, on every such run (S5; below); once every token-spending check is passed or
   closed, no run includes one and the confirmation no longer opens. No module 00 lesson has such a check
   today.
2. F13.2 The check bar shows "Идёт проверка" and the timer "0:42"; the Проверки tab gets its running badge;
   the learner stays on the current tab (no automatic switch), because a run of 30-120 s, or up to an hour
   for hidden-task, must not pull the learner away from reading or the terminal.
3. F13.3 In the Проверки tab each check row shows the fields of "Check row fields": while running, its
   status and the elapsed time against `timeoutSec` ("0:42 из 2:00"). Rows update as results stream in, and a row whose new result is not a pass opens ("When a row is open"). A
   check the run does not include (closed; passed and spending tokens, S11) keeps its word and is not run.
   From the press until the start is answered the rows keep the words they had, unless a "Действия" item
   attaches a run first (B7), which then goes as a started one. A start that runs, or finds a run going (B4,
   B5), changes them at whichever comes first: a successful read after the answer (the run's rows, or its
   results when it has already ended) or the run's first stream event; while neither has come (the read
   failed, B30, and the stream is in its reconnect cycle, B12) they stay. A press refused because nothing is
   left to run shows the words of the read that answers it, and the run's when that read finds one going
   (B31); when that read fails (B31, summary 4) or is answered 401 (B35) the words stay as they were. A start
   refused for another reason or failed (practice locked, B32, B33; a 401, B35) leaves the words as they
   were (F13 error states). On a page load during a run (B3) a running row shows "Идёт" at once, from the
   page's own read; its time, the tab's running badge and the check bar's "Идёт проверка" follow when the
   page becomes interactive, because they need the browser's clock and the bar's attach to the run.
4. F13.4 When the run ends, the status line reads the end text of "Check bar status line" (for example
   "Пройдено: 2 из 3", or "Урок пройден" when the server reports every counted check passed) with "Открыть
   результаты", announced once. "Открыть результаты" shows the Проверки tab and moves focus to its heading;
   in one-pane mode it first switches the area to "Урок" (R3). The rows there are as "When a row is open"
   leaves them: each row whose latest result is not a pass is open, unless the learner closed it after that
   result reached it. If the environment stops after the run, the
   bar holds, in this order, "Проверить" (`aria-disabled`, "Сначала запустите окружение"), "К окружению",
   "Открыть результаты" (R1).
5. F13.5 Learner reads a check row's open panel ("Check row fields"), ending with the counter,
   "Неудачных попыток: 3" when the limit is unknown, "Неудачных попыток: 3 из 10" when it is known (R7). A
   row whose latest result is not a pass is open with no press ("When a row is open"), after the run and on a
   later visit; any other row opens on a press of its button.
6. F13.6 From #37 (not shown in v1, R6): the open row holds "Разобрать с ментором" where `ia.md` A71-1
   offers it (F16) and the hint ladder where `ia.md` A71-6 does (F17). In v1 the open row ends with the
   counter of F13.5, and the Задание tab's "Попытки и подсказки" text stays as written in task.md.

**Budget confirmation (F13.1, S5, S11; from #37 / #39).** An AlertDialog, the same component as F11.3.
- When: "Проверить" is pressed and the run would include at least one check that spends tokens (Run
  composition: never a passed one, S11); on every such run, never remembered, because each run spends real
  money from the learner's own key, runs are long and few, and a remembered consent hides a cost the
  learner may not expect a week later.
- Title: "Потратить до $N с вашего ключа API?" ($N: the sum of the items). The title names the decision
  (spending money), not who spends it, because the spender differs by kind: the mentor grades a rubric check
  ("оценка ментора"), an agent solves a hidden task, and "агент" alone would also read as the learner's own
  agent in the terminal (`ia.md` vocabulary, "агент").
- Description, tied by `aria-describedby` (the paragraph and the list): with one listed check "Эта
  проверка расходует токены:", with two or more "Эти проверки расходуют токены:", then a list with one item per
  check of this run that spends tokens, "<check title>: до $N". The form is chosen by the number of listed
  items (one, or more than one); no numeral stands next to the noun, so no other plural form exists. The
  check titles come from `lesson.yaml` and already say the kind ("(оценка ментора по рубрике)"). Checks
  that spend nothing are not listed, because they cost nothing. First real cases: L4 `plan-rubric` and L5
  `agents-md-rubric`, each the only token-spending check of its lesson, so one item and the singular form.
- Named: the maximum spend (hidden-task: `budgetUsd`; rubric: the per-call budget of #37, both reported
  by the server), whose money it is (the learner's API key, `learning-process.md` §1), which checks spend
  it. Not named: the actual cost, unknown before the run (the row shows "Стоимость попытки: $N" after it),
  and whether a run that exhausts the budget counts (#39 decides; the counter shows what the server
  reports).
- Buttons in DOM order: "Отмена" (outline, initial focus), "Запустить" (default variant, not destructive:
  spending is not destroying, and the filled destructive colour is reserved for "Сбросить",
  `design/system/README.md`).
- Focus: on open, "Отмена"; Tab cycles inside the dialog; Esc or "Отмена" closes it, nothing runs, focus
  returns to "Проверить" (B24); "Запустить" closes it and starts the run, focus stays on "Проверить", now
  `aria-disabled` with "Дождитесь окончания проверки", as after F13.1 without the dialog (B6). When a
  change the learner did not make alters the list, the sum or the state of "Проверить" while the dialog is
  open (a run found on return to the tab, a newer finished run, the environment stopping or starting), the
  dialog closes, nothing runs, and focus goes to "Проверить" (B23), because a confirmation must never
  approve a list the learner did not read; pressing "Проверить" again shows the current list. In B6 and
  B23 the order is: close the dialog, move focus to "Проверить", then set the status-line text, because
  while the modal is open the rest of the page is inert and a status change there may not be announced. The `F6`
  cycle is off while any menu or modal dialog is open, this dialog included (R3). The dialog does not count as activity for the idle stop
  (F10); while it is open the idle warning in "Уведомления" is behind the modal (design note, residuals).

**Success:** every counted check passed: the check bar reads "Урок пройден", the lesson status becomes
"Пройден" on the dashboard and in the catalog, and the dashboard's next lesson moves on (F4). It stays
"Пройден" when a check is added or a kind ships later (#101 D5, ADR-0007 rule 4); such a check then shows in the
second form of summary 5.

**Error states:**
- A check times out: its row reads "Время вышло" with "лимит 2:00"; when the server reports the timeout as
  not counted, "Время вышло, попытка не засчитана" with the same meta. The counter shows what the server
  reports.
- Format error, tagged by the server: "Ошибка формата, попытка не засчитана" plus the grader's message
  naming index and field; the counter does not change (task.md L1, L3, L4).
- Runner error (the container died, the checks directory is missing, the service stream ended without a
  final result, ADR-0007): the row reads "Сбой проверки, попытка не засчитана", its panel holds the latest
  result's grader message if it has one and "Подробности" with the raw error; the counter does not change.
  The status line reads summary 4 when every check of the run errored, else the note "Проверок со сбоем:
  N". The retry is "Проверить" itself (S7). There is no separate "Повторить", because it would do exactly
  what "Проверить" does (one label per action, `ia.md` Action labels) and would need every R1 reason of its
  own.
- The check state cannot be read on load (B28, #406: the server read fails after the page's own session and
  course reads passed, a database fault inside the request, `apps/web/lib/check-run/reads.ts:86-96`): the check
  bar is there (it comes from the course tree, "A lesson with no counted check") with an empty status line and
  "Проверить" as R1's environment reasons say, enabled while the environment runs, because a press needs no
  page read: the start reads the state itself under the lesson lock (`apps/web/lib/check-run/start.ts:107-127`)
  and every answer has an outcome here (B4, B5, B31-B33, B35). No "Открыть результаты", no timer, the tab named
  "Проверки". The Проверки tab panel shows under its heading "Проверки" the check-state error: a destructive
  Alert whose title is the h3 "Не удалось загрузить результаты проверок" (`tabindex="-1"`), with "Повторить";
  no check rows, from #35 no history section and from #613 no key block (F40), because without the read no row has a status word and "Не
  запускалась" on every row would be false. "Повторить" re-reads the check state (from #35 with the history,
  `progress.md` A72-9): `ia.md` R2, page-level retry table, row "lesson check state". The error stays until a
  check-state read succeeds, whichever starts it, and that read shows the lesson as B29 says. A re-read that
  fails (B30) changes nothing; the failed reads after a refused press and after a run's end set what B31
  (summary 4) and B34 (summary 3) say, and a failed "Повторить" moves focus to the error heading (R2); a 401 is none of these failures (B35); a press
  answered B32 or B33 reads nothing (summary 8 or 4); each leaves the error in place. A run started from this state (B4, B5) leaves the error in place: the check bar
  follows the run as usual (B12-B19, B34), but the stream fills no rows, because it carries only the checks
  the run includes (`apps/web/lib/check-run/stream.ts:34-36`) while a row also needs the counters and the word
  of the checks it does not include, which only the read gives. The read after the run's end, or a later one,
  that succeeds replaces the error and shows the run's end (B29), also when the page gave the run up with
  "Не удалось получить результат проверки" (B15, B34): the page knows the run it followed, so that end is
  news, and "Проверить" comes back. Arriving by the attempt deep link (from #35) moves focus to the error
  heading once, on load (`ia.md` "Attempt deep link", row 6). The environment is unaffected. On a lesson with a
  quiz and a practice step the practice step shows "Не удалось загрузить практику" instead (`frame-and-steps.md`
  F36 Error states, #555), so B28 there applies only to lessons without a quiz.
- The run cannot start (the service refuses for a reason other than a running run or, from #37, a mentor
  call, `ia.md` A71-8; or does not answer; a 401 is B35): no attempt exists, the rows keep their previous status unless a
  re-read changes them, "Открыть результаты" is shown, and each answer is announced, also when its text equals
  the one shown (Live regions), except `practice-locked`, answered by the re-render (focus on the h1). No detail is shown, because no attempt row holds a raw error (design note,
  residuals). By answer (#406):
  - Nothing is left to run (`refused`, `no-check-in-next-run`: this page's last read showed an open counted
    check, and another tab or window, or a deploy, has closed or removed it since): the page re-reads the check
    state and shows what the server holds (B31): nothing to run, summary 6 or 5 with "Проверить" `aria-disabled`
    "Проверки завершены"; a run going, summary 1; anything else, or a read that fails, summary 4 with
    "Проверить" enabled. Because the server refuses every later press too until a deploy changes the lesson
    (`apps/web/lib/check-run/start.ts:126-127`, `apps/web/lib/progress/rules.ts:411-419`), and the quiz's
    stale-page refusal also shows the server's current state (`quiz.md` F15 error states).
  - The practice step is gated (`refused`, `practice-locked`, #555: a content change locked the gate while this page
    was open, ADR-0015 item 3): no summary, no "Открыть результаты"; the page re-renders from the server, which
    shows `gated` (`frame-and-steps.md` F36 Error states). While that refresh is pending, further "Проверить"
    presses are ignored. Where the re-render leaves focus on `body`, on `main` or inside `main`, it moves to the
    step h1; elsewhere it stays (`lesson-practice` acceptance, "practice locked under an open page"). Because the
    server has just said the step is gated, and the honest page is the one a reload shows; a status line would
    hold a disabled reason (`ia.md` R1).
  - A restart or reset of the environment is under way (`start-failed`, `environment-maintenance`; started in
    another tab or window, since this tab disables "Проверить" while it shows "Запускаем окружение", R1):
    summary 8 "Проверка не началась: окружение перезапускается", "Проверить" stays enabled (B32). Because
    nothing failed and no record exists (`start.ts:110-112`, `:234-236`), the next step is to wait for the
    restart, then press again, which summary 4's "Сбой проверки" would misstate; this tab cannot know when the
    restart ends, so it does not disable "Проверить". "Перезапускается" covers the reset too, which also stops
    the environment and creates it again (`apps/web/lib/workspace/environment.ts:363-377`). Like summary 4,
    the text describes the press's answer: it stays after the restart ended, until the line changes.
  - Any other failure (`start-failed` with no reason: a database fault, the lesson lock busy for more than 2 s;
    `failed`: the session or the course could not be read): summary 4, "Проверить" stays enabled (B33).
    Because these faults are transient (`start.ts:209-225`, `apps/web/lib/check-run/lock.ts:24`) and the next
    step is the same, press again; "попытка не засчитана" is true, no result counts.
- The environment is being created or started (F8.1) when a command check needs it: "Проверить" is
  `aria-disabled` with the reason "Окружение запускается, проверка станет доступна после запуска" (R1),
  and no other button, because the start is already under way.
- The environment is stopped or failed to start (F8 error states, F10.3): "Проверить" is `aria-disabled`
  with "Сначала запустите окружение" (R1), followed by the button "К окружению", which switches the area to
  "Окружение" in one-pane mode and moves focus to the status bar's status action ("Запустить снова",
  "Повторить" or "Открыть курс", R3). If the environment starts by any other way while focus is on "К
  окружению", the button goes and focus moves to "Проверить" (B22).
- A run of this lesson is already going, started in this tab, in another tab or before a reload (#34
  lock). The page attaches to it: on load, when the server reports a running attempt (B3), and when
  "Проверить", "Запустить" in the budget confirmation or a "Действия" item (F11) is refused because of it
  (B5-B7), and from #37 a mentor press (`ia.md` A71-8). Then the status line reads "Идёт проверка", the timer counts from the run's start, the rows
  stream, and "Проверить" is `aria-disabled` with "Дождитесь окончания проверки" (R1). The UI does not say
  which tab started the run (S8), because it cannot tell its own reloaded run from another tab's without a
  tab id, and the learner's only action is the same in both cases: wait (#69 research Q5). Every attached
  tab shows the end text. Every tab without a live result stream (never attached, its run ended, or
  stuck in "Не удалось получить результат проверки"; not one whose bar got a 401, B35) re-reads the check states when it becomes visible
  again (`visibilitychange`, S9; Live regions, "Which tabs re-read"): it attaches to a running run (B8);
  or, when `latestFinishedAttempt.attemptId` differs from the page's baseline (the id of the latest finished
  run this page has read, on load or at the end of its own or an attached run), it shows that run's end text
  (B9, B10), because the rows it then shows changed during this page view and the status line is where a
  change is reported; or, with the same id, nothing is set (B11), so a page loaded with an empty status
  line stays empty; a quiz send this page has not shown (sent in another browser tab, or this page's own send that timed
  out and the server recorded) sets nothing either and only applies P7 or P8 of `quiz.md` silently (B27).
- The result stream (SSE) drops (B12): the status line reads "Соединение с проверкой потеряно.
  Переподключаемся..."; the timer keeps counting; "Проверить" keeps "Дождитесь окончания проверки". The page
  reconnects by itself ("Result stream connections" below); after a try that holds it re-reads the check
  state (ADR-0007 R34-10) and shows "Идёт проверка" or, if the run ended meanwhile, its end text (B13, B14; a 401: B35).
  The run continues on the server, and the UI never shows a check as failed because the stream dropped.
- **Result stream connections (#406).** The page opens the run's result stream once when it learns of the run
  (B3-B8) and once per reconnect try; each open is a connection. A connection **holds** when the server
  answered with the stream and the stream is still open 2 s after that answer, or when it delivered the run's
  end. Every other end is a **failed** connection: an answer other than the stream (429: the learner already
  holds the per-user bound of open result streams; 503: the server could not read; any other status), a
  stream that closes without the run's end, a 200 included, and a connection that has neither held nor failed
  10 s after it started. A failed first connection is a drop (B12); a connection that held and then closes
  without the run's end is a drop too. Two answers end at once instead of counting as tries: 404 (the lesson
  or the run is no longer readable for this learner) gives summary 3 with "Переподключиться" (B15), and 401
  (the session ended) gives summary 3 with F2's alert and no "Переподключиться" (B35). **The automatic cycle**
  starts at a drop: its first try 2 s after the drop, each next try 2 s after the previous one failed; a try
  that holds ends it (B13, or B14 when it delivered the end); `CHECK_STREAM_RECONNECT_ATTEMPTS` failed tries end
  it with summary 3 (B15). **The manual cycle** ("Переподключиться", B16, B17) is the same, except that its
  first try starts at once. Because:
  - holding, not opening, is the success: a run that is not live in this server process (after a web restart,
    or dropped by its run deadline) gets a stream that sends what is saved and closes in the same step
    (`apps/web/lib/check-run/stream.ts:184-193`, `:249-254`); counted as a success it would set "Идёт проверка"
    and the lost text again every 2 s, each announced, and never reach summary 3. 2 s is the server's own wait
    between reconnects (`STREAM_RETRY_MS`, `stream.ts:21`), so the cycle keeps its length; a real network
    blip in the first 2 s of a try costs one try (accepted);
  - 404 and 401 cannot change within the seconds of a cycle (`stream.ts:292`, `:300-315`), so repeating them
    only keeps a false "Переподключаемся..." on screen; 404 keeps "Переподключиться", because the course can
    become readable again (an edit of `course/` under way), while 401 drops it as the environment status bar
    drops its action during F2 (`lesson-environment.md` A108-7), because only "Войти снова" helps;
  - 429 and 503 can clear on their own: a slot frees when another stream of the learner ends
    (`stream.ts:15-19`), the database restarts by itself, so they are ordinary failed tries;
  - the 10 s bound keeps B17's promise that a cycle ends in one of three texts: without it a connection whose
    answer never comes would hold summary 2 for good. 10 s is chosen, not sourced: five times the try spacing,
    while the server sends its first data at once after three reads (`stream.ts:246-248`);
  - the manual cycle's first try starts at once, because the learner asked for it now; the automatic one
    waits 2 s, as the server's `retry:` asks.
  A connection that held and then goes silent without closing is not detected, and a run the server will not
  finish repeats summaries 1, 2 and 3 on each return to the tab; both are open questions (`ia.md` FU36 Q1, Q2).
- Reconnecting fails `CHECK_STREAM_RECONNECT_ATTEMPTS` times (a parameter set by #34, like
  `TERMINAL_RECONNECT_ATTEMPTS` of F9), or the stream is answered 404 (B15), or the check-state read after the
  run's end fails (B34): the status line reads "Не удалось получить результат проверки"; the
  timer, the spinner and the tab badge go; each row keeps the last status it received, so a running row
  keeps "Идёт" with its time stopped, possibly past its own limit (the status line says why; accepted, design
  note residuals). The rows change again when a re-read shows the run's end (B9, B10), when the page
  follows another run (B7, B8 with a newer id: the rows become that run's) or when it is loaded again; the
  stopped time runs again, from the run's real elapsed time, when the page follows the same run again
  ("Переподключиться", B16; B7 or B8 with the same id), and from there the rows go as in any followed run
  (a try after "Переподключиться" that delivers the end, B17). After a 401 (B35) none of these comes
  before a new page load.
  "Проверить" is `aria-disabled` with "Результат проверки ещё не получен", followed by
  "Переподключиться" (B15). After a 401 the same holds with no "Переподключиться", and F2's alert shows (B35). "Переподключиться" starts a new reconnect cycle, as the terminal's does (F9):
  the button goes, focus moves to "Проверить", and the status line reads "Соединение с проверкой потеряно.
  Переподключаемся..." with "Дождитесь окончания проверки" on "Проверить" and the tab's running badge for
  the whole cycle (B16), although the run may have ended while the page was disconnected (accepted for one
  cycle, design note residuals). A stopped row time runs again from the run's real elapsed time, so it jumps
  by the time the page was not following. The
  cycle ends with the run still going (summary 1), with its end text, or, the server still unreachable,
  with "Не удалось получить результат проверки" again and "Переподключиться" back after "Проверить"; focus
  stays on "Проверить" (B17). Each outcome is a text change, so it is announced. A run that ends while the
  page is disconnected is saved and shown on the next read (data requirement: the relay keeps consuming the
  service stream with no browser attached).
- The learner leaves the page during a run: the run continues on the server; its result is there on return
  (same data requirement).
- The budget runs out during a hidden-task (#39): the row reads "Не пройдено: исчерпан бюджет $N" ($N: the
  check's budget) with "Стоимость попытки: $N"; counted as the server reports.

**Empty states:**
- Before any run: the check bar shows "Проверить" and an empty status line (R2); the Проверки tab lists
  every check as "Не запускалась" and "Попыток пока нет. Нажмите "Проверить", когда будете готовы." (the
  text of F19's empty state; the history section itself is from #35, `progress.md` F19, R6). Re-read for
  #147: it still holds. A lesson with no counted check never reaches it (no tab, below); a passed lesson with
  a check added later is never "before any run" (its other checks passed in earlier runs), so the added
  row's "Не запускалась" sits next to "Пройдено" rows with no empty text.
  The text shows exactly while the page holds a successful read of the check state (none after a failed load,
  B28, or a load answered 401, "A load answered 401"), no row of a run, and that read holds no finished run
  and no result of a counted check. A row of a run is any the page holds: of the run it follows, of a run it
  stopped following (a give-up, B15, B34, or a 401, B35, keeps them), and, before the check bar attaches on a
  page load during a run (B3), those of the run going in the page's own read. So it can come back after a run
  has started: when the page gave up the lesson's first run (B15, B34) and a "Действия" item then attaches a
  newer run (B7), whose rows are empty until the page's read of that run (its rows, or its end) or its stream
  gives them; and when Back or Forward shows the page as first read, until its re-read finds a run or a result
  (B8, B9). A read that fails or is answered 401 (B30, B35) changes nothing, so with no stream event the text
  stays.
- Nothing to run (Run composition): "Проверить" `aria-disabled` with "Проверки завершены", the outcome in
  the status line and "Открыть результаты" from load. Re-read for #147: only on a lesson with a counted
  check; S3 is the stored "Не пройден", so a passed lesson whose added check closed is not in it. A load that
  could not read the check state shows none of this until a check-state read succeeds (B28, B29, B31; #406).
- **A lesson with no counted check** (state 3 of #147; `countedCount` 0 in the check-state read, ADR-0007
  rule 1): no check bar, no "Проверка" region, no Проверки tab (R6), and so no "Проверить", no "Проверки
  завершены" and no status line. This covers a lesson with no checks (not allowed by the schema today), the
  M0 lesson, and in v1 a lesson whose checks are all of unshipped kinds. Since #75 shipped `bug-hunt`, no
  lesson of today's course is in this state. From #34 (the release that
  runs any check), a lesson with a `workspace` and no counted check shows one static muted line under the
  lesson header, in the place and composition of the M0 line: "Платформа пока не проверяет этот урок,
  поэтому он не входит в прогресс курса". The M0 lesson (no `workspace`) keeps its own line, which already
  says the checks are not there yet, and never shows both. Because: the Задание tab describes a check
  ("Как проверяется", e.g. 01/06 `task.md`: `findings.json` compared with the key) that the learner looks for
  and cannot find, and the dashboard skips the lesson (#101 D6); without a line the page gives no reason for
  either. Why not a check bar with a disabled "Проверить": R1 needs a true reason, and "Проверки
  завершены" says the checks are done, which is false for checks none of which has run; R1's own sense of
  the reason, a control that "never acts later while the lesson's checks and the shipped kinds stay as they
  are", would also present as final a wait that ends exactly when the kind ships; a disabled control whose reason is "not yet built" is the dead end R6
  rules out (A15). Why before the tab list and not in Задание: the line must be read before the task, and the
  M0 line already sits there, so one place holds the page's "not on this platform yet" note. The line is
  page content, not live (nothing changes it while the page is open, ADR-0007 rule 7), not focusable, and
  adds no `F6` stop and no Tab stop (R3, R4 unchanged). Before #34 no lesson's check runs, so the line is not
  shown: on three lessons only it would imply that the others are checked. Data: from the course tree alone
  (`countedCheckCount`, `apps/web/lib/progress/rules.ts`), not the check-state read, so the line also shows
  when progress cannot be read; `LessonView` needs `hasCountedCheck` (`ia.md` FU27). From #36 (D2) a
  quiz-only lesson is counted and its check bar shows "Пройти квиз" instead of "Проверить", but is not
  rendered while the Квиз tab is selected, because its only action would open the tab already shown (the
  mock exams 09/01 and 09/02 are such lessons; with no `workspace` they have no environment and show the quiz
  in the rail layout at desktop widths, `quiz.md` "Views and navigation (#517)"; from #525 the navigator
  stacks under the question, `frame-and-steps.md` A525-6); 05/01, whose
  only counted check is then its quiz, becomes counted the same way and loses the line. From #525 a lesson
  with no practice step has no check bar at all (`frame-and-steps.md` A525-17), and its quiz step says the
  lesson outcome in the result block (`quiz.md` "Lesson outcome after a send"); the check bar, its placement
  under the left pane and every rule of this file hold on the practice step (A525-18).

**Exit:** F13.4 back to work (F9); F14 when a limit is reached; F16 and F17 from #37 (D3, R6); from #613
F40 when a run passes a bug-hunt check.

**Keyboard path:** `F6` to "Проверка" lands on "Проверить" in every state (R3), enabled or `aria-disabled`
with its reason read as its description (R1); Tab then reaches, when shown, "К окружению" or
"Переподключиться", then "Открыть результаты" (F13.4; the two never show together). Enter runs; in the
budget confirmation focus starts on "Отмена", Tab cycles inside, Esc cancels. "Открыть результаты" and "К
окружению" switch the one-pane area first (F13.4, error states). Each check row is a disclosure button
(Enter or Space opens or closes the panel; a row whose latest result is not a pass is open already, "When a
row is open"; opening one by itself moves no focus); inside an open runner-error panel Tab reaches "Подробности", another
disclosure button. When a change removes the focused control, focus goes where "Background changes and
focus" says, never to `body` (R2). In the check-state error (B28) Tab in the Проверки panel reaches "Повторить" (its heading takes focus only by script); Enter re-reads.

**Time limits:** per check `timeoutSec` (command up to 1800 s, hidden-task up to 3600 s, schema), shown
as elapsed against the limit; no warning before a check's timeout, because the learner cannot do anything
about a running check except wait. Reconnecting the result stream has no warning; a cycle is bounded by its
tries: at most `CHECK_STREAM_RECONNECT_ATTEMPTS` tries, each ending at the latest 10 s after it started, 2 s
apart, so at most about 60 s with the default 5 ("Result stream connections", #406). A run counts as activity for the environment's idle stop
(F10), so the idle warning does not fire during a run as long as #34 reports activity during it (design
note, dev notes). A run continues on the server if the learner leaves the page or the session expires (F2);
the result is there on return.

## F14: Reach the attempt limit of a check

**Goal:** know before running checks how many attempts remain, that a check is closed, why, and what comes
next. Source: issue #69; task.md "Попытки и подсказки" (L1 `model-routing` and L3 `cost-estimate`: at most
10 failed checks, then closed as "не пройдено"; L4 `context-bug-hunt`: 3 graded submissions; "скелет" and
"скажи прямо" open after a check is closed; "Сброс урока или рабочей папки счётчик не обнуляет"); Stepan's
decisions S1-S4.

**Entry:** limit known: a counted failed result that leaves one attempt (F13.4). Limit unknown: a run after
which the server reports the check closed (then F14 starts at F14.3).

**Steps (4):**

1. F14.1 After a counted failed result that leaves exactly one attempt (limit known, R7), the row's meta
   shows "Осталась 1 попытка" with the warning icon, and the run's end text carries the note "Осталась 1
   попытка" (one such check) or "Проверок на последней попытке: N", announced once with the end of the
   run (S4).
2. F14.2 Learner fixes the files and presses "Проверить" (after the budget confirmation, if the run spends
   tokens); the last counted attempt fails.
3. F14.3 The row reads "Закрыта: не пройдено" with the lock icon and no meta; its open panel shows the
   closed note "Проверка закрыта: попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не
   откроют.", the closing result's grader message and "Неудачных попыток: 10 из 10" ("Неудачных попыток:
   10" when the limit is unknown). The check is no longer run by "Проверить"; it stays listed and counted
   in "Пройдено: N из M" as not passed.
4. F14.4 The end text names the outcome: "Пройдено: N из M. Закрытых проверок: X" while another counted
   check is still open, or "Урок завершён: не пройден. Пройдено: N из M" when the server then reports the
   lesson "Не пройден" (S3: the server reports the lesson "Не пройден", no counted check open and at least
   one closed, "Nothing to run"). In S3 "Проверить" becomes `aria-disabled` with
   "Проверки завершены" (R1, nothing to run) and "Открыть результаты" stays, on this visit and on every
   later one. On a lesson already "Пройден", whose closed check was added after completion (state 4 of
   #147), the end text is "Урок пройден. Пройдено: N из M. Закрытых проверок: X" (summary 5, second form)
   and "Проверить" stays enabled for the passed `command` checks (Run composition); the lesson stays
   "Пройден" (#101 D5).

**Success:** the learner knows which check is closed, that it stays closed, and what comes next. From #37
the closed row holds what `ia.md` A71-1 and A71-6 give a closed check (F16, F17; not shown in v1, R6); in
v1 the Задание tab's "Попытки и подсказки" says the same in the course's words. From #613 a closed
bug-hunt check also shows its key block (F40). When no counted check is
open any more and the lesson was not "Пройден" before, the lesson status becomes "Не пройден" in the catalog and on
the dashboard, and the dashboard's next lesson moves on (assumption A9); a "Пройден" lesson stays "Пройден"
(#101 D5, ADR-0007 rule 4).

**Error states:**
- The limit is unknown (until #68, or not reported for this check): no F14.1, the counter has no "из M",
  and the closed state appears only when the server reports it (R7).
- The last attempt ends in a format error, a runner error or an uncounted timeout: nothing is counted, the
  check stays open and "Осталась 1 попытка" stays.
- The learner fixes the files of a closed check: "Проверить" no longer runs it, so no new message appears;
  the panel keeps the closing message, because a closed check is final (S2).
- The learner resets the working folder or restarts the environment (F11): the check stays closed and the
  counters stay (S2; the reset dialog says "Счётчики попыток не обнулятся."). No control anywhere reopens a
  closed check.
- A passed check never reaches F14: its later failures spend no attempt (S1).

**Empty states:** a check with no limit, or with an unknown limit that the server never reports closed,
never reaches F14; a lesson with no limited check never shows the warning.

**Exit:** F14.4 back to the lesson's other open checks (F13) or out of the lesson (F4); from #37 into F16
or F17; from #613 into F40 for a bug-hunt check.

**Keyboard path:** as F13. In S3 `F6` to "Проверка" lands on the `aria-disabled` "Проверить", whose
description reads "Проверки завершены"; Tab reaches "Открыть результаты". The row is not live: the status
line is the one announcement (R2).

**Time limits:** none. Nothing reopens a closed check: not a reset (F11), not a restart, not time.

## F40: Read the key and explanations of a bug-hunt check

**Goal:** after a bug-hunt check is passed, or closed by its attempt limit, learn which places were the real
errors and why. Source: issue #734; every bug-hunt task.md, "Попытки и подсказки" ("Ключ и пояснения
открываются после прохождения или после 3-й неудачи": 00/04 `task.md:116`, 01/06 `:93`, 02/05 `:102`, 03/06
`:184`, 05/01 `:88`); `docs/learning-process.md` :35. From #613 (R6); key version 1 (`answer-key.ts`).

**The gate (ADR-0001 item 8, ADR-0007 item 6).** The key block of a bug-hunt check exists only while the
server reports that check passed (it has a passing result, S1) or closed (S2). For any other check the page
holds nothing derived from the key: no block, no heading, no placeholder, no count, and the server sends
none of it (requirement 1 below). No note in Проверки says that a key will open: task.md "Попытки и
подсказки" says it in the Задание tab, the sibling tab of the same left pane, and one fact gets one wording
in one view (the argument of `quiz.md` "Quiz rules note"; the quiz has its note because ADR-0015 item 9 asks
for one on the quiz step, which shows no task.md).

**Placement.** In the Проверки tab panel, after the check list and before the history section (F19): one
block per bug-hunt check that is passed or closed, in `lesson.yaml` order (each bug-hunt lesson has one
today). Not in the row's open panel, because: a passed bug-hunt check joins every run (Run composition), and
the panel drops to the counter while the row shows "В очереди" or "Идёт", so the key would go and come back
with each run; a passed row starts closed and a closed one open ("When a row is open", item 1), two paths to
one text; and 6 to 9 errors with explanations of up to 310 characters (#734 research §2) would push the
counter and, from #37, the mentor controls far below the row. Not in the attempt panel, because the key
follows the check's state, not one attempt record. Not a view of its own: a text that a scroll reaches needs
no route or tab.

**Block, in DOM order** (copy: `ia.md` page copy, row "lesson, key (F40; #734)"):
1. h3 "Ключ и пояснения: <check title>", the words of task.md's promise; the check title tells two blocks
   apart. The block is a `section` with no accessible name, as the history (`progress.md` F19 keyboard path:
   no `region` landmark inside "Урок").
2. One of three forms:
   - **list**: an `ol` labelled by the h3, one item per bug of the key, in the key's order; each item, in
     order: h4 the bug's `title`; the place line; the bug's `explanation` (both data, as is). The place
     line is the bug's `file` in `code`, then ", строка <line>" when the bug has one range of one line, else
     ", строки " and its ranges joined by ", ", each "<start>-<end>", or "<line>" when it is one line
     ("transcript.md, строки 199-206, 266-276"). Plain text, not a link: no design opens a file at a line
     (#734 research §7, item 9). Not shown: the bug's `category` (a slug, not copy) and `id`; decoys and the
     learner's own findings (#734 design, "Not designed in #734").
   - **load error**: the server part that reads the key (requirement 2) did not answer or failed: "Не удалось
     загрузить ключ и пояснения. Перезагрузите страницу, чтобы попробовать снова."
   - **unreadable**: the key file is missing, is not valid, or has a version the server does not read:
     "Ключ этой проверки не удалось прочитать."
   No "Повторить" in either error form: the key is read again with every check-state read (requirement 2),
   so a return to the tab, the next run's end or a reload already retries, and a control that a background
   read removes would add a focus case to R2 for a fault that the next read handles; an unreadable key stays
   unreadable until the course files change.

**When it changes** (every way in and out):
- When the rows are drawn anew ("When a row is open", item 2: a page load, a step change that arrives on the
  practice step, B29), the block is drawn from that read, in whichever form it gives, or not at all for an
  open check.
- Every other check-state read that succeeds (the reads of "When a row is open", item 3, other than B29, and
  a re-read that finds nothing new, B11) changes it only when its key part is a list: it adds the block, or
  replaces the load error form, the unreadable form or an earlier list with it. A key part that is a load
  error or unreadable changes nothing: no block appears, and the form shown stays. Because an error that
  appears outside a drawing anew is a status message (WCAG 4.1.3) and would need a live container of its own
  (R2, as the history status container), while the block's first appearance in a page view, at the read
  after the run that passed or closed the check, needs the key to fail right after the same key graded that
  run; any later read tries again.
- Nothing else changes it: not a stream event (B18; the stream carries no key, so the block follows the pass
  or the closure at the read after the run's end, B19), not a run's start or a row word ("В очереди", "Идёт"),
  not a failed read (B30, B34), not a 401 (B35; after a load answered 401 there is no row and no block), not a
  tab switch. After B28 there is no block, as there are no rows (F13 error states). A pass is sticky (S1) and
  a closure final (S2), so no read removes a block; a later page load draws none only when the check has
  left the lesson, the check state cannot be read (B28) or the load is answered 401.

**Live region and focus.** The block is not live, holds no focusable element and adds no Tab stop and no
`F6` stop; its changes are silent and move no focus. The run's end that brings it is announced by the status
line's end text (Live regions). It removes no control, so "Background changes and focus" has no row for it.

**Entry:** a run that passes the bug-hunt check (F13.4) or closes it (F14.3), seen in Проверки, or "Открыть
результаты"; or any arrival on the practice step of a lesson whose bug-hunt check is already passed or
closed.

**Steps (3):**

1. F40.1 The bug-hunt check is passed or closed: its row reads "Пройдено" or "Закрыта: не пройдено", and the
   check bar has announced the run's end (F13.4, F14.4); on a later visit nothing is announced.
2. F40.2 Learner opens Проверки (or "Открыть результаты" moves focus to its heading) and goes past the rows
   to the h3 "Ключ и пояснения: <check title>".
3. F40.3 Learner reads each error: its title, the place line and the explanation, and compares them with the
   reports in `findings.json`, in the editor or the terminal, by file and line.

**Success:** the learner knows which places were errors and why. After a closure the mentor review that
task.md promises is F16's (not built by #37, `ia.md` FU45) on another, unseen fragment, so the key shown
here reveals nothing of it.

**Error states:** the load error and unreadable forms above; the check state cannot be read: no block (B28);
session expired: F2.

**Empty states:** an open check shows no block (the gate). A key has at least one bug (`answer-key.ts`), so
the list is never empty.

**Exit:** back to the Задание tab or the work (F9), "Далее" to the next lesson (F38), or out (F4).

**Keyboard path:** heading navigation reaches the h3 and each h4; Tab goes from the last check row (or its
open panel) past the block to the next focusable element (from #35 the history). With focus on the Проверки tab panel (a Tab stop, Radix
`TabsContent` `tabindex="0"`), the arrow keys and Page Down scroll the lesson pane over the block (a check
of the author phase).

**Time limits:** none.

**Residual: the key changed since the pass.** The block shows the key as it is now (requirement 2). If the
course's `bugs.yaml` changes after the learner's pass or closure, the block lists the new errors, which may
not be the ones graded, because results and closures store no key version (ADR-0007 item 6). Accepted: one
author, one learner; not a state of the block.

**Requirements for #613.**
1. The server decides passed (a passing result) or closed (ADR-0007 item 6) from its own data and sends the
   key part only then; for any other check the answer holds no field derived from the key (no empty list, no
   count). A leak test in the manner of the quiz's (`decide.leak.test.ts`) covers an open, a passed, a passed
   check whose latest result fails, and a closed check.
2. The key part is read on the server in the same read as the check state, the page's and every re-read
   (as the history, `progress.md` A72-9), so the block needs no loading state; its failure never fails the
   check-state read; its outcome is one of list, load error, unreadable. Which service reads `checks/` and
   by which route is #613's.
3. Per bug only `title`, `explanation`, `file` and `lines`; no `category`, `id` or decoy field leaves the
   server.

## Check kind (hidden in v1)

The row does not show the check kind (Stepan's #50 decision, kept for #69), because in v1 every listed row
is a `command` check and the word would repeat on every row. The label set is registered in `ia.md` (closed
set "check kind") for the release in which a lesson can list a second kind (#36 quiz or #37 rubric), when
the kind starts to tell the learner what a run costs and whether "Проверить" runs it. Showing it then is a
DESIGN task of its own (the row layout and the acceptance checks change). The labels reuse the course's
words: "команда" (task.md "(команда в рабочей папке)"), "квиз", "оценка ментора" (titles "(оценка ментора по
рубрике)"), "скрытая задача" (learning-process §2), "поиск багов" (the same word as the lesson type
`bug-hunt`, because a bug-hunt lesson and a bug-hunt check are one concept and one concept gets one word).
