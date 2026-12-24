# Journey: quiz

Page: lesson, left pane, tab Квиз (shown only when the lesson has a check of kind `quiz`). The quiz lives
on the lesson page, not on a route of its own, because it is one of the lesson's checks, its result
belongs next to the other check results, and leaving the route would drop the terminal session view.
Sources: #36 (render quiz.yaml, server scoring; its "explanations after submission" is narrowed by the
course rule, see "Requirements for #36"), quiz.yaml format
(`questions[] {id, type: single | multiple, prompt, options[], correct[], explanation}`), the section
"Попытки" or "Попытки и подсказки" of `task.md` in all 52 quiz lessons ("число попыток не ограничено" in the 50
ordinary ones, "Попыток не больше 3." in the two mock exams), #70 and Stepan's
decisions for it (P1-P11 below). Prototype: new states of `design/pages/lesson/prototype.html` (P1).
Nothing of this flow is shown before #36 ships (rule R6 in `ia.md`; every member: "Release scope" below).
#517 (exam screen: one question per view, navigator, flag, pre-send summary, timer, review list) changes only
the rules its decisions QV1-QV6 name ("Decisions for #517", "Views and navigation (#517)"); P1-P11, R7,
attempts, the blocked send, the sending lock, the send error, the refusal, the 401 and restore, the
answer-key rule and "Enter never sends" stand as written.

**From #764** every statement about the ordinary mode in this file outside "Ordinary mode (#525)" is replaced by
that section, the references to its former bullets Sending and Blocked send included. A rule for both modes stays
where it does not say otherwise. The attempt limit and number, "Осталась 1 попытка", the closure, the quiz rules
note and "no retake after a pass" (P3, P5, R7) hold in exam mode only. In exam mode only "Пройти заново" changes
(reference-structure.md A764-17). The quiz check row in Проверки and its "Пройти квиз" go in both modes:
see reference-structure.md A764-8.

**From #525** (`frame-and-steps.md`, F35): the quiz is the lesson's quiz step, `/courses/[courseId]/lessons/[lessonId]/quiz`,
not a tab, and P1's placement is superseded (A525-2). A quiz of at most `QUIZ_EXAM_SCREEN_ABOVE` (12)
questions uses the ordinary mode (one question per screen, "Вопрос I из Q" with a thin bar that is
`aria-hidden="true"` because the heading carries both numbers, no navigator, no отметка, no pre-send
summary, "Отправить ответы" on the last question; its rules: "Ordinary mode (#525)" below); a longer quiz
uses the exam screen below (A525-6). In both modes "Назад" and "Далее" read "Предыдущий вопрос" and
"Следующий вопрос", and "К вопросу 1" becomes "Пройти заново", from #764 in the rail (A764-17). In exam mode
the result block of a failed attempt that does not close the quiz holds the line "Измените ответы перед новой
отправкой: ..." (A525-7); the exam summary no longer carries either. On the quiz step the navigator stacks under the question at every
width, because the step rail takes the right column (A525-6). "Away" (P10, P11) reduces to an open menu
or modal dialog on the page (the user menu, the Sheet "Меню", the Sheet "Уроки модуля"): the quiz is
always shown and the page has no "Окружение". A lesson with no practice step has no check bar and no
Проверки; its quiz step shows `task.md` as the block "Задание" above question 1's view in both modes, not
repeated on any other view, open on arrival and collapsible (A525-17). "Пройти квиз" in the quiz check row of Проверки (practice step) opens the quiz
step, a step change with focus on its h1 (`frame-and-steps.md` "Focus after a step change"). Every other rule of this file holds on the quiz step as written in exam mode; in ordinary mode the
rules that name the pre-send summary, the navigator or the отметка hold as "Ordinary mode (#525)" restates
them, and the others as written. Every mention below of the Квиз tab or panel, `?tab=quiz` or the panel
heading that has no "From #525" rule of its own reads by `frame-and-steps.md` "Older tab text".

## Ordinary mode (#525)

A quiz of at most 12 questions on the quiz step (`frame-and-steps.md` A525-6, F35). Rewritten by #764
(`reference-structure.md` [A764-17](reference-structure.md#A764-17)): each answer is checked on the server right
after its question. No send of the whole quiz, no "Предыдущий вопрос", no error summary, no quiz notice (P9), no
attempt number, no limit. An explanation shows at once after a right answer; after a wrong one it
comes, with the key, only with a pass, because otherwise the next attempt is copying (ADR-0015 item 6 as amended by
#782).

- **Under the h1** no line of rules. The check `title` h2 is not shown, because the h1 names the quiz; focus rules
  that name it use the h1.
- **Question**: "Вопрос I из Q" with its bar; the hint line "Вопрос с одним верным ответом" or "Вопрос с
  несколькими верными ответами, засчитывается точный набор"; the prompt; the options as plain rows. Nothing else
  of the exam screen.
- **Check.** "Проверить" is `aria-disabled` until an option is chosen, described by the hint line. A press shows
  "Проверяем..." and locks the options until the answer.
- **Verdict.** The options stay locked. After a right answer every chosen option is marked right; after a wrong answer
  to a question with one right option the chosen one is marked wrong; after a wrong answer to a question with
  several right options no option is marked, because a mark per option would give away the key. A mark is a colour
  and an icon, read as "верно" or "неверно". In every case the same button
  now reads "Верно. Следующий вопрос" or "Неверно. Следующий вопрос". Focus stays on it, and a status element that
  is always in the page announces "Верно" or "Неверно" once, because a changed label on a focused button is not
  read reliably. After "Верно" the explanation follows under "Пояснение"; after "Неверно" nothing about the right
  answer shows. The next press shows the next question, with focus on its heading.
- **Last question.** The button reads "Верно. Показать результат" or "Неверно. Показать результат", so the last
  verdict and explanation can be read first. The server has already counted the attempt.
- **Result.** It replaces the question and takes focus. Failed: "Верно C из Q. Нужно K." with "В новой попытке будут
  все вопросы." Passed: the result and the review as F15.5 shows a pass.
- **"Пройти заново"** (rail) is always active, also in the middle of an attempt and after a pass, with no
  confirmation. It starts a new attempt: question 1, nothing chosen, focus on its heading.
- **Return.** A reload, a sign-in or a way back shows the first unchecked question of the open attempt, or the
  result of a finished one. A choice not checked yet is restored from `sessionStorage`.
- **Errors**, a message right above the button, focus on it, the choice kept: "Ответ не отправлен. Попробуйте
  снова."; checked in another tab: "Ответ не принят: квиз изменился в другой вкладке.", with the current question
  below. A 401: `ia.md` R1 "Сначала войдите снова" on "Проверить" and F2.
- **Away.** An answer that arrives while a menu or modal dialog is open (the theory dialog too) is announced when
  it closes, because the page behind it is inert.

## Quiz rules note (ADR-0015 item 9, #555)

**From #764** in exam mode only, and with no gate: what this section says of the ordinary mode, of a practice that
opens and of a gated "Далее" is replaced by reference-structure.md A764-17. The two mock exams keep row V2 or V3.

ADR-0015 item 9: before the first send the quiz step states K of Q, the limit, that a failed send shows only the
total, that the pass or the last failure opens the answers and the practice, and that a closed quiz leaves the
lesson not passed. The quiz header already states K of Q and the limit ("Нужно K из Q", "Попытка A из M", F15.1,
from the server's values), so the quiz rules note carries no number: one fact gets one wording in one view, and
"5 из 6" or "3 попытки" in a sentence under the header that says them would be a second wording of the same
figures. The note is one `p.field-description` in `.quiz-intro`, right after the header ("Quiz panel, in DOM
order" item 3), holding the sentences of its row joined by one space.

Sentences (no placeholder: K, Q and M are in the header, so the placeholder table gets no row):

| Id | Sentence |
|----|----------|
| N1 | После неудачной попытки квиз покажет только число верных ответов. |
| N2 | Верные ответы и пояснения квиз покажет после прохождения или после последней попытки. |
| N2u | Верные ответы и пояснения квиз покажет после прохождения. |
| N3 | Если все попытки будут неудачными, квиз закроется и урок уже не будет пройден. |
| N3c | Если все попытки будут неудачными, квиз закроется. |
| N4 | Если квиз закроется, урок уже не будет пройден. |

Wording sources, so each fact keeps the wording it already has: N1 counts right answers, as the failed score line
"Верно C из Q. Нужно K." does; the conditions of N2 and N2u are the failed description's (limit known and limit
unknown, R7 table below), "верные ответы и пояснения" is the pass block's "Ниже верные ответы и пояснения."; N3 and
N3c say "все попытки", true for any limit (M = 1 included), and "закроется" is the closed check (`ia.md` glossary
"closed check"); "урок уже не будет пройден" is ADR-0015 item 7, never "не пройден" now, because while the quiz is
open the lesson is never `not-passed` (ADR-0007 rule 4).

Rows, the first that matches:

| # | Lesson shape | Note | Practice clause |
|---|--------------|------|-----------------|
| V0 | quiz passed or closed, attempt number above 1, quiz load error | none | - |
| V1 | limit unknown (`attemptLimit` null; R7; never in a visible lesson, ADR-0015 item 5) | with a practice step: N1 N2u. No practice step: none (task.md in "Задание" is the text) | as V2-V4 |
| V2 | no practice step (most seven-twenty lessons and both mock exams), lesson not `completed`, check state read | N4 | none: there is no practice |
| V3 | no practice step, lesson `completed` or check state unreadable (`failed`, `unauthenticated`) | none | none |
| V4 | practice step, lesson not `completed`, check state read; gate locked (first visit) or already open by ADR-0015 item 2 (d) | N1 N2 N3 | locked: the gated "Далее" reason; open by (d): none, because it is open |
| V5 | practice step, lesson `completed` (open by item 2 (c)) | N1 N2 N3c | none: open by (c) |
| V6 | practice step, check state unreadable on the quiz page (status and gate unknown; the page treats the gate as open) | N1 N2 N3c | none: no gated "Далее" is rendered, so nothing claims the practice is closed |

Exam mode (Q above 12) takes the row of its lesson's shape; the two mock exams are V2. V3 shows no note because
everything the note would say is either in the "Задание" block (task.md, rendered as written) or unknown.

- **The practice clause is not in the note.** Item 9's "the pass or the last failure opens ... the practice" is
  the gated "Далее" reason "Практика откроется, когда квиз будет пройден или закрыт" (`ia.md` R1,
  `frame-and-steps.md` A525-4), which the quiz step shows exactly while the gate is locked. Because then the
  clause shows in exactly the shapes where it is true (locked) and nowhere else (practice already open by (c) or
  (d), quiz-only lesson, gate unknown), with one wording, and the note needs no gate branch.
- **When.** Quiz open, attempt number 1 (no counted send yet), on question 1's view only, in both modes.
  Attempt 1 only, because from attempt 2 the failed result block states the score-only and answers rules in its
  own wording and the header's "Осталась 1 попытка" marks the last attempt: the note on later attempts would put
  the same facts in two wordings on question Q's view. Question 1's view only, the same rule as the "Задание"
  block (A525-17), because it is read before the first answer, and on every view it would repeat unchanged text Q
  times above the question; a learner returned to question 4 by `sessionStorage` has passed question 1 already.
  A refused send or one that failed to send leaves attempt 1, so the note shows again on question 1: still true.
- **A `completed` lesson gets no lesson clause.** `completed` is sticky (`apps/web/lib/progress/rules.ts`
  `nextStoredStatus` returns `completed` whatever the derived outcome; "a "Пройден" lesson whose added quiz closes
  is not S3", #147), so "урок уже не будет пройден" is false there today: V5 and V3. V6 drops the lesson clause too,
  because the page cannot know the lesson is not `completed`. If a closure is ever made to move `completed` to
  `not-passed` (its own issue, a change to rule 4), V5 merges into V4 and V6's lesson clause can return.
- **Reading and focus.** After a step change: h1, ("Задание"), h2 check title, header, note, "Вопрос 1 из Q".
  Static text read in order: not live, not in any `aria-describedby`, because it changes only with the view.
  Nothing focusable is added; hiding the note on "Следующий вопрос" changes nothing for focus (focus goes to the
  new heading).


## Decisions for #517

Taken by the orchestrator for #517 (sources: the issue, `plans/517-research.md`); not reopened here.

- **QV1 Timer only with a declared limit, never acting at zero.** The clock shows only when the quiz check
  declares a time limit; today the contract has none (open item for an ADR: `timeLimitMinutes` on the quiz
  check, a server-side attempt `startedAt`), so no quiz shows it yet. At zero nothing is sent, because an
  auto-send would break "nothing is sent while a question is unanswered" (F15.3) and "an accidental send
  spends an attempt" (Keyboard path): the clock reads "Время вышло: +MM:SS" and counts the overtime, and
  the learner sends as usual. Five minutes before zero the clock changes look and one polite announcement
  is made ("Timer" below).
- **QV2 Per-domain breakdown only in the review.** Shown after a pass or a close, never after a failure,
  because ADR-0001 item 8 found score-only feedback safe after a failure and a domain with one question
  would name a wrong answer. After a failure the result stays "Верно C из Q. Нужно K." Needs the contract
  fields `domains[{id, title}]` (quiz) and `domain` (question), an ADR open item; without them nothing is
  shown.
- **QV3 Pick count only when declared.** "Выбрано P из S" only when the question declares `selectCount`
  (ADR open item), never from `correct`, because that would leak the key and break "all that apply"
  questions. Without it a `multiple` question shows "Выберите все верные" and "Выбрано P".
- **QV4 View and flags kept in `sessionStorage`, not in the URL.** The shown view and the flags live in the
  same `sessionStorage` entry as the answers (Error states), because a URL index would need new deep-link
  rules and AC changes in `ia.md` for no learner goal the storage misses.
- **QV5 Review: wrong answers first.** The review opens on the wrong answers with their explanations, a
  switch shows every question, and correct answers are collapsed, because 35 expanded questions bury the
  few the learner must study.
- **QV6 Nothing beyond the target.** Flow behaviour the shipped app still lacks (summary links, restore,
  the quiz notice: research §2) stays as designed and is not part of #517.

## Stepan's decisions for #70

Quoted from Stepan (2026-11-04); the flow below follows them.

- **P1 Placement.** "Option D. Flows now; the prototype goes into `design/pages/lesson/prototype.html` +
  `acceptance.md` as new states, and the author phase starts only after #69 (check panel detail) merges to
  main, then this branch rebases. No proto.js state-inheritance attribute." From #525 superseded by the
  quiz step (`frame-and-steps.md` A525-2; prototype `design/pages/lesson-quiz/`).
- **P2 Pass threshold as a count.** "Pass threshold is shown as a count, not a percent: header "Нужно 5 из
  6", result like "Верно 4 из 6. Нужно 5." ... it must match task.md "нужно 5 верных". The count comes
  from the server ...: the page never computes it."
- **P3 Attempts.** "Draw "Попытка N из 3" and the closing after the 3rd failure (course rule from task.md),
  with the dependency on #68 stated: "из M", the last-attempt warning and the closed state are shown only
  when #68 provides the limit; without it the page shows "Попытка N" and explanations only after a pass.
  Both variants are specified in flows; the prototype draws the limit-known variant plus one limit-unknown
  state."
- **P4 Release order.** "#36 ships after #34 (I added blocked-by #34 to #36), so no "quiz before checks"
  release state is designed."
- **P5 No retake after a pass.** (From #764 exam mode only, Stepan's later decision: see
  reference-structure.md A764-17.) Asked whether a passed learner may retake the quiz for practice: "Нет,
  пересдачи нет". A passed quiz takes no further attempt (Success below). An unscored practice mode, if it is
  ever needed, is a task of its own.
- **P6 A quiz send never sets a text in the check bar status line.** Asked to confirm "a quiz send never changes
  the check bar status line; the lesson outcome is said in the quiz result block instead": "Да, так". He
  confirmed it as worded, before the corner cases were shown to him; P7 and P8 refine it for the two corners
  in which an unchanged check bar would be false or incomplete. A quiz send still never sets a text in the
  status line.
- **P7 A status line made untrue by a quiz send is cleared.** Asked what the line does when it holds an end
  text ("Пройдено: 1 из 2") that a quiz pass or close makes untrue, including a pass that makes the lesson
  passed: "Молча очистить строку". The status line is emptied silently (an emptied live region announces
  nothing); "Открыть результаты" stays.
- **P8 A quiz send that leaves nothing to run updates the buttons silently.** Asked what the check bar does
  when a quiz pass or close finishes the lesson as not passed (S3 of `checks.md`): "Молча обновить кнопки".
  "Проверить" silently gets the R1 reason "Проверки завершены", "Открыть результаты" appears, and the status
  line is empty. The outcome is announced once, in the quiz result block.
- **P9 A send answered while the learner is away from the Квиз panel is announced by a notice.** Asked how
  to announce the outcome when the learner left the panel before the server answered (options: a notice
  under the top bar, a text in the check bar status line, nothing): "Уведомление под верхней панелью". One
  short notice in region "Уведомления" announces the result, including the lesson outcome (for example
  "Квиз пройден. Урок пройден"), with the button "Открыть квиз"; it disappears when the learner opens Квиз;
  the check bar status line is untouched, so P6-P8 hold. Specified in "Quiz notice (P9)".
- **P10 "Away" is the hidden panel or the environment pane (refined by P11).** Approving round 5 ("Да, раунд 5"), Stepan chose
  the option "Ушёл" = Квиз скрыт или фокус в терминале/редакторе, together with a refusal line in the result
  block. Specified in "Answer while the learner is away from the Квиз panel" and in Error states.
- **P11 "Away" covers the whole region "Окружение".** Round 5's "terminal or editor" left the status bar, its
  menu and the reset dialog unclassified; Stepan chose "Весь регион Окружение, раунд 6": away is the Квиз panel
  not shown, or focus anywhere in the region "Окружение" (terminal, editor, their Терминал / Редактор tabs, the
  environment status bar with the status action, "Подробности" and "Действия", the "Действия" menu, and every
  dialog opened from the region, such as "Сбросить рабочую папку?"), wherever they render in the DOM. It
  refines P10. The one definition is "Away" below; every other place quotes it.
  Consequence of P11's own reason, "a modal must keep focus" (round 7; a refinement within P11, not a new
  decision of Stepan's): the reason holds for every open menu or modal dialog on the page, not only for those
  opened from "Окружение", so the definition says "in an open menu or modal dialog anywhere on the page" in
  place of round 6's "in another open modal dialog", and the open user menu, the same modal Radix
  DropdownMenu as "Действия", is away. The region "Уведомления" in the definition is the architect's addition
  of round 7, as the split handle and the budget confirmation were, with its reason in the "Away" table.

## Quiz data the page shows

Source: the `course/**/quiz.yaml` files and their `lesson.yaml` checks (#70 research §2; counts updated by
#517 research §0: 52 quizzes).
- One quiz check per lesson. Its `title` begins with "Квиз:" and is shown as data.
- 5 to 35 questions (the two mock exams of `course/seven-twenty/09-mock-exams/` have 35); each `single` or
  `multiple`, always 4 options.
- Optional, from the ADR of QV1-QV3 only (no quiz has them today): the time limit and the attempt start
  (QV1), `domains` and each question's `domain` (QV2), a question's `selectCount` (QV3). None is part of the
  answer key, so all may reach the browser before a pass; the per-domain correct counts only with the
  review (requirement 1 of "Requirements for #36"). Prompts are Markdown: inline code,
  paragraphs, and in one quiz a fenced code block of up to 10 lines (directory trees). Options hold inline
  code, some only code. Explanations are 2-5 lines of Markdown.
- Questions and options are shown in file order, on every attempt and in the review, because the learner
  compares the same list across attempts and the review must match what was answered.
- Every number comes from the server, never from the page: the question count Q, the required count K
  (`requiredCorrect`, P2), the correct count C after a send, the attempt number A, the limit M (from #68,
  R7), and the quiz state (open, passed, closed). K must equal the K of task.md's "Q вопросов-сценариев,
  нужно K верных".

**Placeholders.** In the quiz's own templates (the strings of the quiz set, of the quiz notice in the page
alert set, and of the page copy row "lesson, quiz" in `ia.md`) each letter has one meaning, because dev writes the copy templates from them:

| Letter | Meaning | Strings |
|--------|---------|---------|
| Q | the number of questions in the quiz; in the attempt history's "Верно C из Q." (`progress.md` F19.2, from #723) the number of questions of that quiz attempt record, as #36 stored it with the result (item 11 of "Requirements for #36"), because the quiz may change later | "Нужно K из Q", "Верно C из Q. Нужно K.", "Верно C из Q.", "Вопрос I из Q", "Вопрос I из Q: выберите ответ", "Вопрос I из Q: выберите хотя бы один вариант", "Последний результат: Верно C из Q. Нужно K.", notice rows 1-2 |
| I | the position of one question, 1 to Q | "Вопрос I из Q", the summary links |
| K | the required number of correct answers (`requiredCorrect`) | "Нужно K из Q", "Верно C из Q. Нужно K.", "Последний результат: Верно C из Q. Нужно K.", notice rows 1-2 |
| C | the number of correct answers of the attempt shown (after a refusal, the latest attempt of another browser tab; in the attempt history, F19.2, that quiz attempt record's, item 11) | "Верно C из Q. Нужно K.", "Верно C из Q.", "Последний результат: Верно C из Q. Нужно K.", notice rows 1-2 |
| A | the number of the attempt being answered | "Попытка A из M", "Попытка A" |
| M | the quiz check's attempt limit (from #68, R7): the same M as in the check row counter "Неудачных попыток: N из M" | "Попытка A из M" |
| U | the number of unanswered questions | "Ответьте на все вопросы: осталось U", "Без ответа: U" |
| D | the number of answered questions (#517) | "Отвечено D из Q" |
| F | the number of flagged questions (#517) | "Отмечены: F" |
| P | the number of options checked in the `multiple` question shown (#517) | "Выбрано P", "Выбрано P из S" |
| S | a question's declared pick count, `selectCount` (QV3) | "Выбрано P из S" |
| W | the number of wrong questions of the attempt reviewed (#517) | "Неверные: W" |
| X, Y | in the domain breakdown, the correct and the total questions of one domain (QV2) | "<domain title>: верно X из Y" |
| MM:SS | minutes and seconds of the timer (H:MM:SS from one hour on) (QV1) | "Осталось MM:SS", "Время вышло: +MM:SS" |

No quiz string uses N. Strings quoted from the check sets keep the letters `checks.md` gives them: in the
counter "Неудачных попыток: N из M" N is the quiz check's counted failed attempts; in the lesson line
"Урок завершён: не пройден. Пройдено: N из M" N and M are the passed and the counted checks of the lesson,
also where that line ends quiz notice rows 5 and 7 ("... Пройдено: N из M.") and rows 10-11 when they use them;
in the check bar notes ("Закрытых проверок: N" and the others) N is the count each note names. Stepan's
quotes (P2, P3) keep his own wording ("Попытка N из 3" is "Попытка A из M").

## Release scope (R6)

Every member of the class "quiz controls" that R6 hides until #36, and its scope:

| Member | Before #36 | From #36 |
|--------|------------|----------|
| the Квиз tab in the left-pane tab list | not rendered | rendered when the lesson has a quiz check |
| the quiz panel and everything in it (header, questions, "Отправить ответы", result, quiz review), except the mentor's (next to last row) | not rendered | rendered |
| the quiz check row in Проверки, with "Пройти квиз" in its open panel | not listed | listed (quiz check row below) |
| the quiz check in "Пройдено: N из M" and in the lesson status | not counted (A19) | counted |
| "Пройти квиз" in the check bar of a quiz-only lesson (`checks.md`) | not rendered | rendered while a tab other than Квиз is selected; not rendered while Квиз is selected, because its only action would open the tab already shown (the mock exams, 09/01 and 09/02, are such lessons) |
| the deep link `?tab=quiz` | falls back (Navigation model in `ia.md`) | opens the Квиз tab; on a lesson without a quiz check it falls back the same way |
| "Разобрать с ментором" and its mentor review block in the closed quiz block | not rendered | not rendered until #37 (`ia.md` A71-12) |
| the quiz notice container in "Уведомления" and its notice with "Открыть квиз" (P9) | not rendered | rendered on a lesson page with a quiz check; the notice only after a send answered while away |

No release state "quiz before checks" exists (P4): from #36 on, a lesson page with a quiz also has the check
bar and the Проверки tab of #34. From #525 a lesson with no practice step has no check bar and no
Проверки (`frame-and-steps.md` A525-17), so the row "Пройти квиз" in the check bar and this paragraph hold
only for a lesson with a practice step.

## F15: Take a quiz

**Goal:** check understanding of the lesson's concepts. Source: learning-process §2 (quiz: understanding
of concepts, scored on the server); the threshold sentence of task.md, for example "6 вопросов-сценариев, нужно 5
верных" (`ai-for-developers` 00/01); issue #70 ("see which answers were wrong": in exam mode after the quiz is
passed or closed, because task.md of the two mock exams says "Попыток не больше 3." and "После неудачной попытки
виден только балл."; in ordinary mode right after each question, "Ordinary mode (#525)").

**Entry:** the Квиз tab; "Пройти квиз" in the quiz check row's open panel (F13.5); "Пройти квиз" in the
check bar of a quiz-only lesson; the deep link `?tab=quiz`, also on the return from sign-in (F2).

**Steps (6):**

1. F15.1 Learner sees the quiz header under the panel heading (the check `title`): "Нужно 5 из 6" (P2:
   K and Q from the server), then the attempt line, "Попытка 1 из 3" when the server reports the limit and
   "Попытка 1" when it does not (R7, P3). On the last attempt with a known limit the line "Осталась 1
   попытка" with the warning icon follows it. On question 1's view of attempt 1 the quiz rules note follows the
   header ("Quiz rules note (ADR-0015 item 9, #555)").
2. F15.2 Learner answers each question, one question per view (#517): the heading "Вопрос 2 из 6", its
   prompt, and one group: a radio group for `single`, a checkbox group for `multiple`. A `multiple` question
   also shows the note "Засчитывается только точный набор ответов" (exact-set scoring, task.md) and the pick
   line (QV3). Nothing is preselected. "Назад" and "Далее" move one question, the question navigator jumps to
   any question, and "Отметить вопрос" sets the learner's отметка on the question shown ("Views and navigation (#517)").
3. F15.3 Learner opens the pre-send summary ("К отправке", on the last question or in the navigator),
   which lists the unanswered and the flagged questions, and presses "Отправить ответы" there. With
   unanswered questions nothing is sent: the error summary "Ответьте на все вопросы: осталось 2" with one link
   per unanswered question takes the place of the summary's unanswered list and takes focus, and each unanswered question shows its message ("Выберите ответ" or "Выберите хотя бы
   один вариант"); both then follow the learner's answers ("Error summary and per-question messages"
   below). With every question answered the button shows "Отправляем..." (busy) and the answers are locked
   until the server answers ("Sending" below).
4. F15.4 After a failed attempt the result block takes focus: "Верно 4 из 6. Нужно 5." and "Ответы остались
   выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки." The
   header reads "Попытка 2 из 3"; the answers stay selected; nothing says which question is wrong. The pre-send
   summary stays under the result block with the line "Измените ответы перед новой отправкой: те
   же ответы потратят ещё одну попытку." and "К вопросу 1" ("Views and navigation (#517)"). After
   the failure that leaves one attempt the header adds "Осталась 1 попытка".
5. F15.5 After a pass, or after the failure that closes the quiz, the questions become the review, one list
   (not one question per view), opening on the wrong questions (QV5, "Review list (#517)"): each
   question heading carries "Верно" or "Неверно", each option the marks "Ваш ответ" and "Верный ответ" where
   they apply, and the `explanation` follows under "Пояснение". The result block reads "Квиз пройден" with
   "Верно 5 из 6. Нужно 5." (#517: the pass shows the score against the pass mark too, also drawn as the score
   bar) or "Квиз не пройден: попытки исчерпаны" with "Верно 4 из 6. Нужно 5.", then "Ниже верные ответы и пояснения.", and the domain breakdown when
   the quiz declares domains (QV2). "Отправить ответы" and the attempt line are gone: no attempt follows.
6. F15.6 After the closing failure the quiz check row in Проверки reads "Закрыта: не пройдено". The
   learner's next action is the quiz review itself, right below the result block, then the lesson's other open
   checks (check bar) or the next lesson (top bar "Главная", F4; from #525 "Далее", `frame-and-steps.md`
   F38). From #37 the closed block also offers
   "Разобрать с ментором" and its mentor review (F16, `ia.md` A71-1, A71-5; A71-12).

**Limit known and limit unknown (R7, P3).** "Limit known" means the server reports the quiz check's limit M
(from #68). Without it the page never infers 3 from task.md, because a number the platform does not enforce
would misinform (R7). In a visible lesson the quiz check always declares a limit (ADR-0001 item 8) and the
server reports it, so the right-hand column below applies only to a server that does not report it.

| Element | Limit known (drawn) | Limit unknown (one state drawn) |
|---------|---------------------|---------------------------------|
| attempt line (F15.1, F15.4) | "Попытка A из M" | "Попытка A" |
| last-attempt warning (F15.1) | "Осталась 1 попытка", while exactly one attempt remains | never |
| quiz rules note (F15.1, "Quiz rules note") | N2, then N3, N3c or N4 by row | N2u (with N1, practice step only), no closure sentence |
| failed result description (F15.4) | "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки." | "Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения." |
| review (F15.5) | after a pass, or after the failure that closes the quiz | after a pass; after a failure only if the server reports the quiz closed |
| closed state (F15.6) | when the server reports it, after the warning | only when the server reports it, with no warning before |
| quiz check row counter | "Неудачных попыток: N из M" | "Неудачных попыток: N" |

**Lesson outcome after a send.** When the lesson status the server reports with the answer changed since the
page last read it (below), the result block adds the check bar's own outcome text as its last line: "Урок
пройден", or from #69 "Урок завершён: не пройден. Пройдено: N из M". **Changed since the page last read it**
(used here, by the refusal result block and by the quiz notice's lesson line): the status differs from the
latest lesson status this page view read before the answer, whichever came last of the page load, the answer
to an earlier send, a run end in the check bar (its end text is computed from the server's state then,
`checks.md` "Check bar status line"), and #69's re-read of the check states when the browser tab becomes
visible (`checks.md` B8-B11, and B27 for a quiz send from another browser tab, announced in that tab). After a page load that could not read the check state (`checks.md` B28, #406) the load read no lesson status, and no check-state read or run end counts until a check-state read succeeds (B29, B31); an answer in that time compares with the answer to the latest earlier send in this page view, if there is one, otherwise with none, so the first such answer carries the lesson line whenever it reports the lesson "Пройден" or "Не пройден", and a later one only when the status changed since that earlier answer, because in that time only the answers in this page view have said the outcome.
**Send window.** From the press of "Отправить ответы" until this send, or its retry after a failure, is
answered, the server may already have recorded the send and changed the lesson status, and the page cannot
tell; a B27 in this window may have found this page's own send, not another tab's. So in the window a read
counts only if it put summary 5 or 6 in the status line (a run end, or #69's B9 or B10 with that end text),
because only such a read has said the lesson outcome; any other read does not count: B8 (it attaches to a run
and shows summary 1), B11, B27 (they set nothing), a run end with summary 4 or 7 (4 wins over 5 and 6; 7 says
the lesson is not finished) and a run given up (summary 3, no end text: B15, B34, B35); from #406 B29 and B31 count only when they set summary 5 or 6 (as B9 and B10), and a read that fails (B30) reads nothing. The answer (or the retry's, same
client attempt id) compares the lesson status with the latest read before the press, or with the latest
counting read in the window, so its result block, or the quiz notice when the learner is away, carries the
lesson line once unless the status line has already said it; if the quiz changed in another tab, the send or
the retry is refused and the refusal result block or notice carries it, once in this page view. So an outcome the check bar already shows as summary 5 or 6 is not said again. Every "once" about the lesson outcome in this file holds except for a send answered during a run, which the run's end text repeats (accepted, "Check bar after a quiz send", row "1, 2 or 3"). A quiz send never sets a text in the check bar status line (P6), because it
reports runs of "Проверить" (`checks.md`, "Live regions"), a quiz send is not a run, and setting it while
focus moves to the result block would announce the outcome twice; it only empties the line when its text
became untrue (P7) and updates the controls silently when nothing is left to run (P8). After a send the
page re-reads the check states, so the quiz check row changes silently (rows are not live, `checks.md`).
What the check bar shows after a send, for every state of its status line: "Check bar after a quiz send"
below.

### Check bar after a quiz send

The status line's states are the summaries of `checks.md` "Check bar status line" (#69): empty, 1-3 (a run
going or its stream), 4 (run failed to start or every check errored), 5 "Урок пройден", 6 "Урок завершён:
не пройден. Пройдено: N из M", 7 "Пройдено: N из M" with its notes, 8 "Проверка не началась: окружение
перезапускается" (a press answered that a restart or reset was under way). The quiz check is a counted check
from #36 (R6), so it is in N and M of summaries 6 and 7 and in "Урок пройден", and the server's lesson status
includes it.

| Status line before the send | Send outcome | Check bar after the send | Same as after a reload? |
|-----------------------------|--------------|--------------------------|-------------------------|
| empty (no run ended on this page view) | any outcome that leaves a command check open to run | unchanged: empty; "Проверить" and its reason unchanged | yes: a reload shows an empty line (`checks.md` B1) |
| 1, 2 or 3 (a run going, its stream lost or given up) | any | unchanged; the run's end text, when it comes, is computed from the server's state at that time, so it already counts the quiz as it then stands. **Accepted double announcement:** a send answered during the run that changes the lesson status (a quiz pass that makes the lesson passed, possible because a run re-runs passed `command` checks, `checks.md` "Run composition"; or a pass or close, or a refusal finding one, that finishes the lesson) carries the lesson line in its result block or quiz notice, and the run's end text says it again as summary 5 or 6. Accepted, because the end text answers the learner's own "Проверить" press, and holding the result block's line back can lose the outcome: summary 4 wins over 5 and 6, and summary 3 sets no end text (`checks.md` "Check bar status line"). This is the one path where the lesson outcome is announced twice in a page view; #36's tester confirms it with a screen reader (`ia.md` FU13, Q6) | yes |
| 4 or 8 (the run could not start, every check errored, or a press was answered that a restart or reset was under way) | any outcome that leaves a command check open to run | unchanged: the text describes a run or a press and stays true | the reload shows an empty line; the text is about a run or a press, not false |
| 7, and the send leaves N, M and every note of it true (a failed attempt that does not close the quiz) | failed, not closing | unchanged and still true: the quiz was not passed and is still not passed | the reload shows an empty line, or summary 7 again in the third nothing-to-run case (`checks.md` "Nothing to run") |
| 7, and the send makes its count or a note untrue (a pass raises N; a close adds a closed check to "Закрытых проверок: N" or adds that note), including a pass that makes the lesson passed; not S3 (next row) | passed, or failed and closing | P7: the status line is emptied silently (nothing is set in its place, so nothing is announced and no text gap applies); "Открыть результаты" stays, because the rows it opens now show the quiz's new state; "Проверить" and its reason unchanged, except the quiz-open reason, which "Проверки завершены" replaces silently (an S12 lesson whose added quiz passes or closes, `checks.md` "Nothing to run"); no control is removed, so focus is on the result block when the learner is not away and stays where it was when away. The re-read baseline (`checks.md`, "Baseline of a re-read") is unchanged, because no run ended (it names runs only; a quiz attempt record never enters it, item 11 of "Requirements for #36"): a later re-read that finds the same run sets nothing, one that finds a newer run shows its end text | the reload shows an empty line without "Открыть результаты" (B1); neither state is false |
| any, no run going, and the send leaves nothing for "Проверить" to run with the lesson finished (S3: the server now reports the lesson "Не пройден", no counted check open and at least one closed, `checks.md` "Nothing to run"; the send is the quiz's pass or close; a "Пройден" lesson whose added quiz closes is not S3 and keeps "Проверить", #147) | passed, or failed and closing | P8: the status line is empty (emptied silently if it held a text); "Проверить" becomes `aria-disabled` with the R1 reason "Проверки завершены", silently (read when the learner reaches it); "Открыть результаты" is shown after it (kept if it was there); "К окружению" and "Переподключиться" go if shown, as in #69's B10. Focus: on the result block when the learner is not away; when away, it stays where it was, unless it was on "К окружению" or "Переподключиться" (the check bar is away while the Квиз panel is not shown), which P8 removes: then it moves to "Проверить", now `aria-disabled` "Проверки завершены" (`ia.md` R2, "Focus after a background change", as #69's B10). The outcome is announced once, by the result block's lesson line when the result block takes focus; when the learner is away, by the quiz notice instead (P9, "Quiz notice (P9)") | the reload renders summary 6 in the line, not announced on load (B2), with the same controls; only the unannounced text differs |
| any, and the send is refused because the quiz changed in another browser tab | refused; the page re-reads and shows the quiz's current state | by that current state, as if the change were this page's own, the first branch that holds: the line already at 5 or 6 and matching the current lesson status (next row): unchanged, text and controls as the run end or #69's B10 left them, and since the lesson status has not changed since the page last read it ("Lesson outcome after a send"), neither the refusal result block nor the notice carries a lesson line (the notice is row 3 or 6 text); the quiz still open: nothing changed for the bar (the rows of a failed attempt that does not close it: unchanged); the quiz now passed or closed and summary 7 untrue: P7 (line emptied silently, "Открыть результаты" stays); the quiz now passed or closed and the lesson in S3: P8 (empty line, "Проверить" `aria-disabled` "Проверки завершены", "Открыть результаты"; focus on a removed "К окружению" or "Переподключиться" moves to "Проверить", as in the P8 row). A lesson outcome that changed since the page last read it is announced once, by the refusal result block's lesson line or by notice rows 4, 5 or 7 when away; a refusal answered during a run is said again by the run's end text (row "1, 2 or 3", accepted) | as the matching row above; for the line at 5 or 6, as before the send |
| 5 in its first form ("Урок пройден") or 6, set by a run end on this page view or by #69's re-read when the browser tab became visible (`checks.md` B9, B10) while the quiz panel kept its earlier state (the panel does not re-read on its own, Error states); the second form "Урок пройден. Пройдено: N из M" is the P7 row (`ia.md` FU28) | refused only: the first form of summary 5 means every counted check is passed, so the quiz is passed, and summary 6 means the server reports the lesson "Не пройден", no counted check open and at least one closed (S3), so the quiz is passed or closed too; a send from a panel that still shows the quiz open is refused | the refused row above, branch "line already at 5 or 6": unchanged, no lesson line anywhere. The line always matches the current status, because a passed lesson stays passed (S1) and a closed check stays closed; the branch is stated so the app has one rule | as before the send: the send changes nothing in the bar |

Decided for the notes of summary 7, which a later run's end text carries:
- "Закрытых проверок: N" counts a closed quiz, because it counts the lesson's closed counted checks and the
  quiz is one, as M of "Пройдено: N из M" counts it.
- "Осталась 1 попытка" and "Проверок на последней попытке: N" count only the checks the run included, so
  never the quiz, because a run never includes the quiz (`checks.md` "Run composition") and the note is
  announced as the outcome of what "Проверить" just ran; a quiz on its last attempt says so in its own
  header and in the quiz check row meta.
- "Проверок со сбоем: N" counts the checks of the run, never the quiz (it is never in a run).

A lesson "В процессе" with no check left for a run while its quiz is open is the third case of `checks.md`
"Nothing to run" (#134): "Проверить" `aria-disabled`
"Все проверки, кроме квиза, завершены" and summary 7 from page load. A send that passes or closes the quiz there finishes the lesson, in
S3 (P8) or, by a pass with every other counted check passed, in S12 (next sentence); either way
"Проверки завершены" replaces the quiz-open reason, silently. A lesson that a
quiz pass makes passed while its other counted checks are passed and all spend tokens reaches "nothing to
run" too (S12, from #37 / #39: a passed lesson for which a run would include no check); P8's rule applies to it the same way (empty line, "Проверки завершены", "Открыть результаты"; a reload
renders summary 5), and it does not exist before #37.

### Views and navigation (#517)

While the quiz is open the panel shows one view under the header and the result block: the question view of
question I, or the pre-send summary. The review is one list ("Review list (#517)"). Everything here is the
learner's own action at the point of focus, so nothing in it is live (R2); the quiz load status container
gains one write, the timer warning (Timer below).

**Progress.** "Отвечено D из Q" with a bar of D of Q (`aria-hidden="true"`, as the score and domain
bars, because the line says every number). The answered count, not the position, because the question heading already says the position
("Вопрос 13 из 35") and the count says how far the learner is from sending.

**Question view.** The question block of question I, then "Отметить вопрос", "Назад" and "Далее".
"Назад" is not rendered on question 1 and "Далее" on question Q reads "К отправке" and opens the pre-send
summary: not rendered rather than disabled, because nothing ever lies before question 1, so R1's "a control
that will act again" does not apply, and focus never rests on either at the change (below).

**Flag.** "Отметить вопрос" is a toggle button (`aria-pressed`) that sets or clears the отметка (`ia.md`
Vocabulary) of the question shown; its pressed state, drawn with the flag icon, is the only feedback. Its label
does not change with the state, because a toggle whose name changes reads as two controls (WAI-ARIA APG
Button); where the state is said in words it reads "Отмечен" (navigator legend) or ", отмечен" (navigator
button name). Not "для проверки", because "проверка" is the check and the run (`ia.md` Vocabulary). Local
only: never sent, never in the attempt record, stored with the answers (Which view shows).

**Question navigator.** After the view, in both views: a group named "Вопросы" with one button per question
(its number) in question order, then "К отправке". A question button's name is "Вопрос I", then ", отвечен"
or ", без ответа", then ", отмечен" when flagged; the shown question's button has `aria-current="step"`. The look
carries the same facts by shape or icon, with a legend "Отвечен", "Без ответа", "Отмечен", never by colour
alone (WCAG 1.4.1). One Tab stop (roving focus): Left and Right move by one, Home and End to the first button
and to "К отправке", Enter or Space activates; Tab enters on the shown question's button ("К отправке" in the
summary), because 36 stops would stand between the question and the rest of the page. Inline at every width,
wrapping; no Sheet or Popover, because the grid fits 320 px and a modal sheet is "away" (P11) and traps focus
for a one-press jump. After a blocked send its buttons take no error look: the error summary names those
questions. From #525 the next two sentences are superseded: on the quiz step the navigator stacks under
the question at every width (`frame-and-steps.md` A525-6). On a lesson with no environment (no `workspace`, such as the mock exams) the quiz has the full
width, so at desktop widths it uses the rail layout: the navigator beside the question column, sticky with
the strip; in a narrower pane it stacks under the question as on other lessons. Because the full width
otherwise leaves the 35-question grid far below the question, and side by side the question, the
progress, the clock and the navigator are all in view together. DOM order stays question first.

**Pre-send summary.** (From #525 exam mode only; the ordinary mode has none, "Ordinary mode (#525)". From
#525 the summary no longer holds the retry line or "К вопросу 1": the line moves to the result block
(`frame-and-steps.md` A525-7) and "К вопросу 1" becomes "Пройти заново", from #764 a small outline button of the rail
(A764-17), where "Далее" is the filled button; "Назад" reads "Предыдущий вопрос". While the failed result shows,
"Отправить ответы" is secondary and "Все вопросы отвечены." has no success icon, for the reason given below for
"К вопросу 1", so `main` then has no filled button, and at most one in any other view.
The sentences below that place the line and "К вопросу 1" in the summary hold until #525.) Heading h3 "Перед отправкой" (`tabindex="-1"`), then "Назад" (to question Q), first,
so the send error stays right before "Отправить ответы"; then, only while the result block reports a failed
attempt (F15.4), the line "Измените ответы перед новой отправкой: те же ответы потратят ещё одну
попытку." and the button "К вопросу 1", which opens question 1 view (Focus on a view change), because
after a failure with every question answered and nothing flagged the lists below are empty and the next
press would re-send the same answers (not after a refusal, whose answers were never scored); then "Без
ответа: U" with one entry "Вопрос I из Q" per unanswered question (after a blocked send the error summary
takes this list's place until it is removed, "Error summary and per-question messages"), or "Все вопросы
отвечены." when U is 0; then "Отмечены: F" with one entry "Вопрос I из Q" per flagged question when F is
above 0; then the send error; then "Отправить ответы". The lists are computed from the current answers and
flags each time the summary view is shown. While the retry line shows, "К вопросу 1" is the primary
(default) Button and "Отправить ответы" secondary, and "Все вопросы отвечены." has no success icon, because
the designed next step there is changing answers, and a filled send button or a tick would read as "ready,
send" for answers that already failed. The entries of both lists and of the error summary (still
called "links" in this file) are buttons in the link look, not fragment links, because the question they open
is rendered only after the switch; each opens question I and focuses its first option (Focus targets).

**Focus on a view change.** "Назад", "Далее", "К вопросу 1" and a navigator question button show the question and move focus
to its heading h3 (`tabindex="-1"`, ring inset), scrolled into view; "К отправке" moves it to "Перед
отправкой". Because the pressed control may be gone or far below, and the heading names the new question
before its prompt. The header strip ("Отвечено D из Q", the clock) is sticky at the top of the scrolling
pane, and on a view change the pane first scrolls so the strip is in view, then the heading lands under it;
the focus target does not change. Because at 375 px a heading scrolled to the top otherwise pushes the
progress and the clock off screen on every question after the first. No key shortcut moves between questions: arrow keys belong to the radio group, where they
change the answer, and Enter never sends or moves (Keyboard path).

**Sending.** The lock ("Sending") also covers navigation: "Назад", "К вопросу 1" (from #764 "Пройти
заново" in the rail, A764-17), the navigator (its question
buttons and "К отправке") and the summary entries are `aria-disabled="true"`, do nothing and stay in the Tab order until the answer, for the reasons the options do,
and because a view change would take the learner off the view where the outcome and its focus target land.
Leaving the panel stays unlocked. "Далее" and "Отметить вопрос" are only in the question view, and the review
switch and "Ответ и пояснение" only in the review, so no send finds them rendered (a send is pressed in the
summary). This paragraph is the exam mode's; the ordinary mode's lock: "Ordinary mode (#525)", Sending.

**Which view shows.** The view (question I or the summary) and the flags are part of the quiz state held above
the tab panels and stored in the same `sessionStorage` entry as the answers (QV4), with the same drop and clear
rules ("Session expired while answering"). A tab return, a restore after sign-in or a reload in the same
browser tab shows the stored view; anything else shows question 1. A send is pressed in the summary and
navigation is locked, so every answer finds the summary shown; after a failed attempt or a refusal that leaves
the quiz open the summary stays under the result block, because the learner's next step is to change answers:
"К вопросу 1" after a failed attempt (Pre-send summary; from #764 "Пройти заново" in the rail,
A764-17), an entry of its lists or the navigator. A send answered with a result clears the stored entry, flags included (a new attempt starts
unflagged), so a reload after it shows question 1. In the ordinary mode, which has no summary view, the
failed result shows on question Q's view: "Ordinary mode (#525)", Result and Return.

**Pick line (QV3).** Under a `multiple` prompt, after the exact-set note: "Выбрано P из S" with `selectCount`,
else "Выберите все верные" and "Выбрано P". In the group's `aria-describedby` after the note; it follows the
checks silently. Checking more than S is not blocked (the line reads, for example, "Выбрано 3 из 2"), because
blocking needs a new lock rule and the exact-set note already says extra picks score nothing. "Выберите все
верные" repeats the prompt's own last sentence where it has one (the #50 reason against "Несколько вариантов"),
accepted by QV3.

**Timer (QV1).** In the header while the quiz is open, only with a declared limit: "Осталось MM:SS", from the
server's attempt start, so it runs while away, across reloads and in every browser tab; plain text, not live.
At 5 minutes left (`QUIZ_TIME_WARNING_MINUTES`, 5, QV1; only for a limit above 5 minutes) it takes the
warning look of "Осталась 1 попытка" (warning `.status-icon`, words not muted), and the quiz load status
container says "Осталось 5 минут" once, under that container's write rules ("Loading": one frame after
`aria-busy`, the text gap, the minimum age), only if the Квиз panel is shown then; otherwise the look waits for
the next showing and nothing is said. At zero it reads "Время вышло: +MM:SS" in the same look and counts the
overtime, followed by the line "Ответы ещё можно отправить.", plain text, not live, because
"Время вышло" alone reads as if a send no longer counts; nothing is announced, locked or sent (QV1), so no time limit
acts on the learner (WCAG 2.2.1). The overtime is only shown: it is not recorded and not sent with the
answers. In the
review there is no timer.

### Review list (#517)

After a pass or a close, under the result block (whose score line now always carries "Нужно K.", with a score
bar of C of Q marked at K, `aria-hidden="true"`, because the line says every number):
- The domain breakdown (QV2), only when the quiz declares `domains`: h3 "По доменам", one row per domain in
  `domains` order, "<domain title>: верно X из Y", each with a bar (`aria-hidden="true"`).
- The review switch: a single-choice toggle group named "Показать" with "Неверные: W" and "Все вопросы: Q",
  one Tab stop (arrow keys move, Enter or Space selects), "Неверные" selected on arrival; not rendered when W
  is 0, and then every question shows as under "Все вопросы". The choice lives above the tab panels and is not
  stored. A change moves no focus and announces nothing but the pressed state: the list below changes at the
  learner's request.
- The list, in file order under both choices. "Неверные": each wrong question as F15.5 draws it. "Все
  вопросы": wrong questions as F15.5; a correct one shows its heading with the verdict and its prompt, then a
  closed Collapsible "Ответ и пояснение" holding its options with marks and its explanation, so heading
  navigation still lists every verdict.

### Quiz panel, in DOM order

1. The panel heading, `h2`, `tabindex="-1"`: the quiz check `title` (data), because it says what the quiz
   covers and matches the quiz check row in Проверки.
2. The quiz load status container, visually hidden, empty except after a load failure that no focus move
   announces ("The quiz load status container" below) or the timer warning (#517, QV1); present in every state of the panel, because it
   must exist before a load can fail; outside the parts that loading replaces.
3. The header: "Нужно K из Q"; the attempt line; the last-attempt warning (limit known). No separate
   question count: "Нужно 5 из 6" names the total, and leaving out "6 вопросов" avoids a noun next to a
   numeral (no plural forms). The warning "Осталась 1 попытка" is the same element as #69's check row meta
   warning (`<span data-tone="warning">` with a leading warning `.status-icon`, words not muted), because one
   string has one look wherever it shows. While the quiz is open (#517), then the timer (QV1, only with a
   declared limit) and the progress line "Отвечено D из Q" with its bar ("Views and navigation (#517)").
   Then, on question 1's view while attempt 1 is open, the quiz rules note (`p.field-description`, "Quiz rules
   note"), still inside the intro, before the result block (item 4).
4. The result block, only after a send or on a return visit with a result: an Alert used as a focusable
   message (`design/system/README.md` Alert: `role="group" tabindex="-1" aria-labelledby` the title,
   `aria-describedby` the lines). Never `role="alert"`: the app's `Alert` renders `role="alert"` by default
   and must be overridden as sign-in does (`sign-in-form.tsx`), because R2 allows no live element here but the
   quiz load status container ("Loading").
5. The view (#517): the question view (one question block, below, then "Отметить вопрос", "Назад", "Далее"),
   or the pre-send summary; in the review, the domain breakdown, the review switch and the review list
   ("Review list (#517)"). The pre-send summary, in order:
   1. (5.1) The heading h3 "Перед отправкой".
   2. (5.2) "Назад" (to question Q).
   3. (5.3) Only while the result block reports a failed attempt: the line "Измените ответы перед
      новой отправкой: те же ответы потратят ещё одну попытку." and "К вопросу 1".
   4. (5.4) The list "Без ответа: U" (or "Все вопросы отвечены."), or in its place, only after a blocked send
      until it is removed, the error summary: the same focusable-message pattern, title "Ответьте на все
      вопросы: осталось U", then a list of entries, one per unanswered question in question order. Then the
      list "Отмечены: F" when F is above 0.
   5. (5.5) The send error, only after a failed send: the same focusable-message pattern, title "Ответы не
      отправлены. Попробуйте снова.", placed right before the button so the next Tab reaches it.
   6. (5.6) "Отправить ответы".
6. The question navigator (#517), while the quiz is open, in both views.

In the review (passed or closed) items 5.2-5.6 and 6 are not rendered (the review takes item 5's place).

**Loading.** While the quiz is being read (the first load: the Квиз tab opened for the first time in this
page view, a deep link or "Пройти квиз", from #525 any arrival on the quiz step, with focus on its h1 only
after a step change, `frame-and-steps.md` "Focus after a step change"; or "Повторить" after a load error), the heading (item 1) and the
quiz load status container (item 2) stay, items 3-5 are replaced by Skeleton blocks (`aria-hidden="true"`),
and the panel has `aria-busy="true"` until the content is in place. The navigator (item 6) is not rendered
while loading or with the load error, because its buttons need Q, which only the read quiz gives; it appears
with the quiz. Opening the Квиз tab again reads
nothing: the panel shows the quiz, the load error or the load still running that it already has, kept above
the tab panels with the unsent answers (Error states: Radix may unmount an inactive panel; the panel "does
not re-read on its own"). The start of
a load is not announced and focus does not move on its own, because loading is not news; the heading is
shown from the start because its text is the check `title`, which the page already has from `lesson.yaml`.
Only when #36 loads the quiz on the client; a server-rendered quiz has no loading state. "Повторить" is
removed when the loading state replaces the load error, so focus moves to the panel heading at once and
stays there when the quiz loads (R2 retry table). A load that succeeds is announced by nothing: the quiz
replaces the Skeletons as the panel's content, which the learner asked for by opening the panel or pressing
"Повторить", not a message about it (WCAG 4.1.3 covers results, waiting states, progress and errors). A load
that fails puts the error in the Skeletons' place, a visible change, so it is announced exactly once, in one
of two ways, and never by the quiz notice (P9 is for a send):
- a "Повторить" that fails again while the Квиз panel is shown and focus is still on the panel heading (where
  the loading state put it), elsewhere in the Квиз panel or on `body`: focus moves to the error heading "Не
  удалось загрузить квиз" (h3), R2's retry focus guard;
- every other failure while the Квиз panel is shown (the first load, whatever focus is on: the Квиз tab after
  activating it, `body` after a Safari click on the tab or after a deep link, the panel heading after "Пройти
  квиз"; and a "Повторить" after which focus left the panel: the Квиз tab, the check bar, the top bar,
  "Уведомления", "Окружение", the split handle, an open menu or modal dialog): focus stays where it is and
  the quiz load status container below says "Не удалось загрузить квиз", no sooner than
  `QUIZ_LOAD_STATUS_MIN_AGE_MS` after the container entered the accessibility tree (a first load from the
  Квиз tab mounts it as the load starts);
- a failure while the Квиз panel is not shown: nothing is announced and focus does not move, because nothing
  becomes visible; the error, with its h3 and "Повторить", waits in the panel for the next showing, as a
  send's outcome does.
So "away" (below) does not decide a load: every away place is outside the panel or hides it, so a load
never moves focus while the learner is away, and a load needs no notice.

**The load error** is a plain destructive Alert (`.alert` `data-variant="destructive"`, title "Не удалось
загрузить квиз", "Повторить" in its actions), the same markup as the lesson text load error
(`design/pages/lesson/prototype.html`, `#state-text-error`), with no `role` and no `tabindex` on the Alert
itself, because the Alert as a whole never takes focus. Its title is an h3 with `tabindex="-1"` under the
panel heading (h2, the check title), as the lesson text load error's title is an h2 in its tab panel (`ia.md`
R2, page-level retry table): a retry that fails again moves focus from the panel heading, which the loading
state focused, to this h3, a different element, so a screen reader reads "Не удалось загрузить квиз" and the
heading level on every such failure, the second and later ones included. A first load moves no focus, so a
focus on the Квиз tab keeps its arrow keys working. "Повторить" keeps `aria-describedby` the title's id
(#70), so a learner who Tabs to it reads "Повторить, Не удалось загрузить квиз"; after the focus move the
next Tab reads the same text once more as the button's description, which is accepted, because on load Tab
skips the h3 and the description is then the only way the button names its error.

**The quiz load status container.** A visually hidden (`.sr-only`) `role="status"` element with an explicit
`aria-live="polite"` (R2, every live container), inside the Квиз tab panel right after its heading (outside the Skeletons and the load error),
present and empty whenever the panel is rendered, from the moment a load starts, before any text is set;
never inserted together with its text. Two cases write it: the timer warning "Осталось 5 минут", once per
attempt ("Views and navigation (#517)", Timer; it never meets a load failure, because the timer shows only on
a loaded quiz), and, once per failed load: a load (the first, or a
"Повторить") fails while the Квиз panel is shown and no focus move announces the failure (the second bullet
above). The text is "Не удалось загрузить квиз", the h3's own text, because that is what the learner sees
appear; no new string. It is set after `aria-busy` is removed from the panel, at least one rendered frame
later, because a screen reader may hold back changes inside a busy subtree; and no sooner than
`CHECK_STATUS_TEXT_GAP_MS` after the check bar status line's last text when that text was set less than the
gap before (after that text when it still waits for its own gap; `checks.md` "Live regions", text gap), as
the history status container does (`progress.md` F19), because two polite updates in one rendered frame can
reach a screen reader as the second only, and the lost one could be a run's outcome. And it is set no
sooner than `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms) after the container entered the accessibility tree, that
is, after the Квиз panel was last shown and mounted (Radix may unmount an inactive panel, Error states, so
opening the Квиз tab mounts the container in the same moment the first load starts, and a local failure can
come back within milliseconds): React Aria's live announcer waits 100 ms after creating its regions,
because "less than 100ms were not consistent when announcing with Safari" (adobe/react-spectrum
`packages/react-aria/src/live-announcer/LiveAnnouncer.tsx:32-34`). The write waits for whichever of the
three is latest: one frame after `aria-busy` is gone, the text gap, the minimum age. A "Повторить" is not
affected in practice: its container has been in the tree since the panel was shown, so the age has passed;
the rule still applies to it, and to a load still running when the panel is shown again, by the same
measure. The history status
container never meets it: each is written only while its own left-pane tab panel is shown, and only one is
shown at a time. It is emptied, silently (an emptied live region announces nothing), when a load starts, which also drops a write still waiting (the error it would announce is gone), so
a second, third or later failure sets its text into an empty container and is announced again, and a
"Повторить" whose failure moves focus to the h3 leaves it empty, so nothing is said twice. Until the next
load a screen reader in browse mode meets the text twice (the container, then the h3), accepted, as for the
history status container, because emptying it on a timer could cut the announcement short. Because it has
`aria-live`, an open modal menu or dialog's `hideOthers` spares it ("The notice stays audible while a menu
or dialog is open" below): it is in the DOM before the menu opens, since a load starts only from the panel's
activation (a deep link at page load, the Квиз tab, "Пройти квиз") or "Повторить", and none of them can
happen while a modal holds focus. Not the quiz notice in
"Уведомления", because P9 is Stepan's channel for a send answered while away, and a load error there would
make "Уведомления" a landmark and an `F6` stop for a message that belongs to one tab panel (R2, as for the
history error); not the check bar status line, whose text is the run's outcome. Not a focus move on a first
load, because a move off the Квиз tab would break the arrow keys of its tab list.

### Error summary and per-question messages

After a blocked send the error summary and the per-question messages follow the learner's answers, silently
(the error summary is not a live container, R2), because a count or a message that no longer holds would
misinform, and the change is the learner's own action at the point of focus. This section is the exam
mode's (the ordinary mode puts the error summary in question Q's view: "Ordinary mode (#525)", Blocked
send). Since #517 the options and the error summary are never in one view in exam mode: a per-question message changes in the question view as the learner
answers, and the error summary, like both lists of the pre-send summary, is computed from the current answers
each time the summary view is shown:
- Answering an unanswered question removes its message at once, and the next showing of the summary view has
  no link for it and a lower U in the title ("осталось 2" becomes "осталось 1"). The group's `aria-describedby` drops the removed message.
- Un-answering a `multiple` question (unchecking its last box) while the error summary exists (from the
  blocked send until it is removed) adds its message at once, and the next showing of the summary view has its
  link, in question order, and a higher U, whether the question was unanswered at the blocked send
  (its link comes back) or was answered then and is emptied now (its link is added for the first time),
  because the error summary lists the questions unanswered now, not the ones unanswered at the send.
- When no unanswered question is left the error summary is removed, and the summary view shows its list "Без
  ответа: U" again in its place ("Все вопросы отвечены." while U is 0). Once removed the error summary does not
  come back until the next blocked send, because a message that appears without a send would report an error
  the learner did not ask about; un-answering a question then shows no per-question message, and the question
  appears only as an entry of "Без ответа: U", until "Отправить ответы" is pressed again.
- Focus when the removed element holds it (unreachable in exam mode since #517: the summary and the options
  are never in one view, so answering cannot remove a focused summary part; reachable in ordinary mode,
  "Ordinary mode (#525)"): if the error summary, its title or a link being removed has focus (a
  pointer user can answer while focus stays on a link, Safari does not focus a radio or checkbox on click),
  focus moves to the option the learner just changed (the radio now checked, or the checkbox just toggled),
  because that is where the action happened and the next answer or the send is reached from there. Focus
  never falls to `body` (R2).
- A new blocked send renders the error summary afresh from the current unanswered set and moves focus to it.
- A send with every question answered removes the error summary and every message before "Отправляем..."
  shows.

### Sending: busy button and locked answers

From the press of "Отправить ответы" until the server answers (result, send error, refusal with the current
state, or a 401):
- The button is busy (`aria-busy="true"`, `aria-disabled="true"`, Spinner, label "Отправляем...", the R1
  "Войти" pattern), and focus is on it: a keyboard press leaves focus there, and a pointer press focuses the
  button by script when the browser does not (Safari does not focus a clicked button,
  by design, MDN "Clicking and focus", WebKit bug 22261), because the busy label is the reason (R1) and must be where focus is, and the
  away rule below needs a defined starting point.
- Every radio and checkbox is locked: `aria-disabled="true"` on each option control and on each group, and
  the change is cancelled (a click, Space and the arrow keys check or toggle nothing; in the app the
  controlled groups ignore value changes while sending and cancel the arrow keys before Radix handles them).
  Not the native `disabled`, because R1 keeps a control that will act again focusable, `disabled` would drop
  every option from the Tab order for the length of the send, and an option that had focus would lose it.
  Why lock at all: an answer changed during the send would differ from the answers the server scores. No
  reason is tied to each group: the busy label on the focused button is the reason, and the lock lasts only
  the send.
- When the server answers the lock and the busy state end together, before focus moves to the result block
  or the send error; in the review the inputs are replaced by the static list. A 401 moves no focus: the
  button reads "Отправить ответы" again, `aria-disabled` with the R1 reason "Сначала войдите снова" until the
  page is loaded again, focus stays on it, and F2's alert answers the press (`ia.md` R2 "A press answered
  401", B36); the options and the navigation are unlocked, and the answers stay kept for the round trip (Error states).
- Leaving the panel is not locked: the left tab list, the one-pane switch, `F6` and "К окружению" stay live,
  because in one-pane mode `F6` and "К окружению" show the other pane (R3), so no lock could keep the panel
  shown, and the send may last until a network timeout. What happens when the answer arrives while the
  learner is away: next subsection.

### Answer while the learner is away from the Квиз panel

**Away** (Stepan's P10, P11; the one definition, quoted word for word wherever the rule appears). At the moment
the server answers, the learner is away when: the Квиз panel is not shown, or focus is in the region
"Окружение" (R3), in a menu or dialog opened from it, on the split handle, in the region "Уведомления", or in an
open menu or modal dialog anywhere on the page. Everything else is "not away".

**Open menu or modal dialog** is decided by what the component does while open, read from the app and its
library source, not by the region it sits in: a component that traps focus or puts `aria-hidden` on the rest of
the page counts. On the lesson page these are every DropdownMenu, the user menu in the top bar
(`apps/web/components/user-menu.tsx`) and "Действия": the app's `DropdownMenu` passes no `modal` prop to Radix
(`apps/web/components/ui/dropdown-menu.tsx`), Radix `DropdownMenu` defaults to `modal = true`
(`@radix-ui/react-dropdown-menu` 2.2.1), and its modal content calls `hideOthers` and traps focus
(`@radix-ui/react-menu` 2.2.1: `trapFocus: context.open`); and every AlertDialog (`role="alertdialog"`,
`design/system/README.md` AlertDialog): the reset dialog (F11.3) and the budget confirmation (from #37 / #39).
"Действия" is not in the app yet: it is modal when it is built, as the user menu is, from
`apps/web/components/ui/dropdown-menu.tsx` without `modal={false}`, and the lesson acceptance states that (a
non-modal "Действия" would need this table re-read). A focus move out of one cannot happen (the trap sends focus
back) and the rest of the page is hidden from a screen reader, so a result block focused behind it would be
announced nowhere (WCAG 4.1.3). The Tooltip of the split handle holds nothing focusable, and "Подробности" is a
disclosure in its row, not a dialog. The same class turns the `F6` cycle off (`ia.md` R3).

**The notice stays audible while a menu or dialog is open.** `hideOthers` (`aria-hidden` 1.2.6, used by the
Radix menu above, and by `@radix-ui/react-dialog` 1.3.1, which the app already has through the umbrella
`radix-ui` 1.8.1 (`apps/web/package.json:24`) and whose modal content calls `hideOthers(content)`
(`dist/index.mjs:165`); only the app's AlertDialog component is still missing) sets `aria-hidden` on every
node outside the open content except nodes matching
`[aria-live], script` and their ancestors, queried when the menu opens; a `role="status"` with no `aria-live`
attribute is not spared, so the quiz notice set while the menu is open would land in an `aria-hidden` subtree
and be announced nowhere. So every live container of R2 (`ia.md`) carries an explicit `aria-live` that matches
its role (`aria-live="polite"` with `role="status"`, `aria-live="assertive"` with `role="alert"`), present from
page load with the container; the quiz notice container is one of them, and the idle warning (F10.1) and the
F2.1 session alert share the fix (done in the app's `notifications.tsx` by #106; FU11 in `ia.md` keeps the
quiz notice container). The prototype draws no
away answer with a dialog open: its native `dialog.showModal()` makes the rest of the page inert, which no
attribute exempts, so the case is a test of the app (Requirements for #36, item 9).

**The panel axis wins.** "The Квиз panel is not shown" makes the learner away on its own, wherever focus is,
`body`, the top bar and "Проверка" included. So every place below has two branches, with the Квиз panel shown
and with it not shown; "-" marks a combination that cannot occur.

| Place | Квиз panel shown | Квиз panel not shown | Why |
|-------|------------------|----------------------|-----|
| the skip link, "Верхняя панель" (its links by release, `ia.md` R6 "Top bar by release"; the user menu button with its menu closed) | not away | away | shown: the panel is in front of the learner, a short visit; not shown: the panel axis |
| the open user menu and its items ("Аккаунт" from #223, "Выйти"), rendered in a portal | away ("an open menu or modal dialog anywhere on the page") | away | the menu is modal (above): focus cannot leave it and the panel is `aria-hidden` while it is open |
| "Уведомления" ("Войти снова", "Продолжить работу"; "Открыть квиз" cannot hold focus when an answer arrives, because the start of that send removed the notice, "Removal") | away ("in the region "Уведомления"") | away | the learner is answering a page alert: "Продолжить работу" answers the idle time limit (F10, WCAG 2.2.1), and a focus move off it could let the environment stop; "Войти снова" is the way back from an expired session; the quiz notice is announced in the same region, beside the focus. When "Продолжить работу" is then pressed and the outcome has replaced the element focus is to return to (the busy button or the options, now the review), focus goes to the result block or send error (`ia.md` R2, "Focus after a background change", item 1), which also removes the notice |
| "Урок" with Квиз selected: the one-pane switch tab "Урок", breadcrumbs, lesson header ("Показать все"), prerequisite alert links (F6.2), the left-pane tab list, the Квиз panel | not away | - (with Квиз selected the panel is hidden only together with the whole "Урок" pane, one-pane mode with "Окружение" shown, and a hidden pane holds no focus) | the panel is shown |
| "Урок" with another tab selected (Теория, Задание, Проверки) | - | away | the panel is not shown |
| "Проверка": "Проверить" and its reason, "К окружению", "Открыть результаты", "Переподключиться" (#69's check bar control, `ia.md` R3, region "Проверка") | not away | away (another left-pane tab selected, or one-pane mode with "Окружение" shown) | shown: the check bar sits under the panel and is pressed, not worked in; not shown: the panel axis |
| the budget confirmation (from #37 / #39), a modal opened from "Проверка" | away ("an open menu or modal dialog anywhere on the page") | away | a send answered while a modal dialog is open must never pull focus out of it |
| the split handle (belongs to no region, R3; two panes only) | away | away | it is operated by repeated arrow keys (F9.3); a focus move mid-adjust would send the next arrow key to the result block |
| "Окружение", two panes: the status action ("Повторить", "Запустить снова", "Переподключиться", "Открыть здесь", "Открыть новый сеанс", "Открыть курс"), "Подробности" and its content, "Действия", the Терминал / Редактор tab list, the terminal, the Редактор tab panel (from #40: the editor frame, focus inside it included, and "Перезагрузить редактор", `lesson-environment.md` F12) | away | away | the learner works there; this is where `F6` into "Окружение" lands ("Действия", R3) |
| the "Действия" menu and its items (including "Режим для экранного диктора"), and every dialog opened from the region ("Сбросить рабочую папку?", F11.3), wherever they render in the DOM | away ("a menu or dialog opened from it") | away | portalled out of the pane but opened from it; a modal must keep focus |
| "Окружение", one-pane mode with it shown | - | away | the panel is not shown |
| `body` (a mouse learner in Safari, whose clicks focus no button, radio or checkbox, MDN "Clicking and focus", WebKit bug 22261; or a click on non-focusable page background) | not away | away | shown: deciding by "focus in the panel" alone made every Safari mouse learner away; not shown: the panel axis (a Safari mouse learner who clicked another tab) |

Why this split: a hidden panel, "Окружение" (with what it opens), "Уведомления" and every open menu or modal
dialog are where moving focus to the result block would pull the learner out of work, out of a page alert or
out of a dialog, or cannot happen at all; with the panel shown, everywhere else it is in front of them.

Every send outcome above that moves focus into the panel (result block, send error, the refusal) does so
whenever the learner is not away; the second failure of "Повторить" moves focus to its h3 only by R2's retry
focus guard ("Loading": focus still on the panel heading, elsewhere in the panel or on `body`). The result block or send error is scrolled into view
as it takes focus (the browser's default, nearest edge), not with `preventScroll`, because after a press on
"Отправить ответы" at the end of a long pre-send summary the result block, above the view, is out of the viewport, and a focused element out of view
is lost to a sighted keyboard or mouse learner (WCAG 2.4.7: the focus indicator must be visible to be of use).
When the server answers while the learner is away:
- The answer is applied in full: the quiz state held above the tab panels (#36: answers, result, attempt
  line, review, send error) takes the new outcome, the quiz check row is re-read silently, and the check bar
  follows "Check bar after a quiz send" (P6-P8). The lock and the busy state end. Nothing waits for the
  learner to come back.
- Focus does not move. The learner is away: the Квиз panel is not shown, or focus is in the region
  "Окружение" (R3), in a menu or dialog opened from it, on the split handle, in the region "Уведомления", or in an
  open menu or modal dialog anywhere on the page. Focus stays where the learner put it: on the element in
  "Окружение", the menu or dialog, the split handle or "Уведомления", or, with the panel not shown, on the control
  that hid it (a tab, the one-pane switch, "К окружению"), on a place reached since (the check bar, the top bar),
  or on `body` (a Safari mouse learner who clicked another tab). The page moves nothing, so a menu or dialog
  keeps focus and the learner's work in the environment or reading elsewhere is not interrupted, with one
  exception: when the answer itself removes the element that holds focus, `ia.md` R2 "Focus after a background
  change" moves it, never to `body`. The answer removes "К окружению" and "Переподключиться" from the check bar
  in S3 (P8; focus to "Проверить") and "Пройти квиз" from the open quiz check row after a pass or close (focus to
  the quiz row's own disclosure button); with the panel not shown these places are away, so focus can be there.
- On the next showing of the Квиз panel (the Квиз tab, the switch back to "Урок", `?tab=quiz`, "Пройти
  квиз"), the panel shows the outcome as a return visit does: the result block after the header (or the
  review), or the send error right before "Отправить ответы", with the answers kept. Showing the panel moves
  no focus beyond what the control that showed it does ("Пройти квиз" focuses the heading, from #525 the
  quiz step's h1, `frame-and-steps.md` "Focus after a step change"; a tab keeps focus
  on itself, so arrow keys in the tab list keep working), and the result block, the first content after the
  header, is read next.
- The outcome is announced once by the quiz notice in "Уведомления" (P9, next subsection), because the result
  block cannot take focus without pulling the learner out of what they moved to, and the check bar status
  line gets no text (P6-P8). In the S3 corner the notice carries the lesson outcome, so P8's one
  announcement is the notice's instead of the result block's.
- A load or a "Повторить" of the load error is not a send, and "away" does not decide it ("Loading"): it
  moves no focus while the learner is away, because every away place is outside the Квиз panel or hides
  it; a failure with the Квиз panel shown is announced by the quiz load status container, one with the panel
  not shown by nothing (nothing becomes visible), and no notice is set for a load.
- A learner who leaves the page during a send finds the outcome on return (Requirements for #36, item 7), with
  no notice: an outcome found on load is page content.

### Quiz notice (P9)

**When.** The server answers a send (result, send error, or a refusal with the current state) while the learner
is away. No notice when the learner is not away (the result block or the send error takes focus), for a 401 (the
F2.1 session alert is shown instead, F2), or for a load.

**Text, per outcome.** Every legal notice text, word for word; no other text and no other combination
exists. Each ends with a full stop. The lesson line ("Урок пройден.", "Урок завершён: не пройден. Пройдено: N
из M.") appears only where a row lists it, and only when the lesson status the server reports changed since
the page last read it (by this send, or for rows 10-11 by another browser tab; "last read" includes a run end
and #69's re-read, as "Lesson outcome after a send" defines it, inside a send's window only a read that showed
summary 5 or 6, "Send window").

| # | Outcome while away | Notice text (exact) |
|---|--------------------|---------------------|
| 1 | failed, quiz still open, more than one attempt left or limit unknown | "Ответы квиза проверены. Верно C из Q. Нужно K." |
| 2 | failed, quiz still open, exactly one attempt left (limit known) | "Ответы квиза проверены. Верно C из Q. Нужно K. Осталась 1 попытка." |
| 3 | passed, lesson status unchanged | "Квиз пройден." |
| 4 | passed, the lesson becomes passed | "Квиз пройден. Урок пройден." |
| 5 | passed, the lesson becomes finished and not passed (S3: another counted check closed) | "Квиз пройден. Урок завершён: не пройден. Пройдено: N из M." |
| 6 | failed, closing the quiz, lesson status unchanged | "Квиз не пройден: попытки исчерпаны." |
| 7 | failed, closing the quiz, the lesson becomes finished and not passed (S3) | "Квиз не пройден: попытки исчерпаны. Урок завершён: не пройден. Пройдено: N из M." |
| 8 | send failed (network, server, timeout) | "Ответы квиза не отправлены. Попробуйте снова." |
| 9 | refused, the quiz changed elsewhere and is still open | "Ответы квиза не приняты: квиз изменился в другой вкладке." |
| 10 | refused, the quiz is now passed (by another browser tab) | the text of row 3, 4 or 5, by the lesson status the page now reads; row 3 when it has not changed since the page last read it |
| 11 | refused, the quiz is now closed (by another browser tab) | the text of row 6 or 7, by the lesson status the page now reads; row 6 when it has not changed since the page last read it |

Why: "Ответы квиза проверены" leads rows 1-2 because "Верно C из Q. Нужно K." alone does not say what was
counted, and "Квиз не пройден" alone would read as final while attempts remain. A closing failure never
passes the lesson, so "Квиз не пройден: попытки исчерпаны. Урок пройден." does not exist. Rows 9-11 never say
the answers were checked, because the refused send was not scored and counted nothing (Error states); row 9
names what happened instead, and rows 10-11 state the quiz as it now is, which is true whoever finished it.
For rows 10-11 the lesson line follows the lesson status the page reads with the refusal when it differs from
the one the page last read (another browser tab changed it), because the check bar then follows P7/P8 by the
same current state ("Check bar after a quiz send") and the outcome must be said once (twice only when the
refusal is answered during a run, whose end text repeats it, row "1, 2 or 3", accepted); when the check bar
already shows that status as summary 5 or 6 (a run end, or #69's re-read when the browser tab became
visible), it has not changed since the page last read it, so the text is row 3 or 6; row 9 carries none,
because a quiz that is still open finishes no lesson. Every text ends with a full stop
because each is one or more full sentences in an Alert title, as the other page alerts are; the result block
titles ("Квиз пройден" without a stop) are other strings.

**Markup and live region.** A new kind in R2: region "Уведомления" holds a third container, `role="status"
aria-live="polite"`, the quiz notice container, present and empty from page load, after the F2.1 `role="alert"`
container and the F10.1 `role="status"` container (each with its explicit `aria-live`, R2, so an open menu or
dialog does not hide it: "Away" above). A container of its own, because the idle warning and the notice can
be shown together, and replacing a shared container's content would announce the other message again. The
notice is an Alert (default variant, a leading info `.status-icon`, the same composition as the idle warning
F10.1): the title is the notice text, then "Открыть квиз" in its actions. The Alert has no role of its own:
the app's `Alert` renders `role="alert"` by default (`apps/web/components/ui/alert.tsx:36`) and takes
`role={undefined}` here, as `notifications.tsx` does for F2.1, because the container is the only live
element (R2); a `role="alert"` inside the polite container would interrupt the learner and could announce the
text twice. It is inserted into the existing empty container, so it is announced once; while it is shown the
wrapper is a `region` landmark (R2).

**Removal.** The notice is removed silently (the container is emptied; an emptied live region announces
nothing) by the first of these, because each ends one branch of "away" and after each the panel itself shows
the outcome:
- the Квиз panel becomes shown (the Квиз tab, the one-pane switch back to "Урок" with Квиз selected,
  `?tab=quiz`, "Пройти квиз", "Открыть квиз", the window widening to two panes): ends "not shown";
- focus or a pointer press moves into the shown Квиз panel, from anywhere: focus enters the panel (Tab,
  Shift+Tab, `F6` landing in "Урок" on an element of the panel) or a pointer press lands anywhere in it (on a
  control, on the `tabindex="-1"` heading or result block, or on text, focused by the browser or not): ends the
  second branch of away (focus is in the region "Окружение" (R3), in a menu or dialog opened from it, on the
  split handle, in the region "Уведомления", or in an open menu or modal dialog anywhere on the page), the case
  of the panel shown and the learner in the terminal, the status bar, "Уведомления" or an open menu. Focus
  moving from "Окружение" to the check bar or the top bar does not remove it, because the learner has not
  reached the outcome yet;
- "Отправить ответы" starts a send: a new outcome is coming, and the old notice would contradict it (the press
  is also a press in the panel; stated so no implementation keeps a notice across sends);
- the learner leaves the page.
The notice has no close button.

**Announced once, never twice.**
- The notice is set once per away-answer. Only one send can be pending (the button is busy until the answer),
  and every next send removes the notice when it starts (Removal), so a notice never stands next to a newer
  result in the panel.
- If a notice is still shown when another away-answer arrives (no flow above reaches this, because a new
  send needs a press in the panel, which removes the notice; stated so the app has one rule), the new text replaces the old in the same
  container, never a second notice: only the Alert title's text changes, and the Alert and its "Открыть квиз"
  stay, so focus on "Открыть квиз" stays there (`ia.md` R2, "Focus after a background change", item 5). When
  the new text equals the shown one, the title is emptied and its text set again at least one rendered frame
  later, so it is announced; otherwise the replacement is announced once by itself.
- Focus reaches the result block or the send error after the notice only by the learner's own action
  ("Открыть квиз", a press on it, focus moved into the panel) or by the R2 fallback when the element focus was
  on or was to return to is gone ("Removed while focused" below; `ia.md` R2 "Focus after a background
  change"). Each is a focus move to content the learner asked for or was left with, read once at that point;
  no live text is set again, so the outcome is not announced twice.

**"Открыть квиз".** Shows "Урок" in one-pane mode, selects the Квиз tab, sets `?tab=quiz`, removes the notice,
and moves focus to the element that holds the outcome: the result block (failed, passed, closed, refused), or
the send error (send failed), so the next Tab reaches "Отправить ответы", the retry. Why not the panel
heading as "Пройти квиз" did before #525 (from #525 "Пройти квиз" opens the quiz step and focuses its h1,
`frame-and-steps.md` "Focus after a step change"): this button exists for the outcome, and the result block and the send error
carry the detail the notice shortened (the description lines, the review below).

From #525 the notice shows only on the quiz step, where the quiz is always shown and there is no tab, no
`?tab=quiz` and no one-pane switch (F35 Error states: the only "away" left is an open menu or modal dialog).
There "Открыть квиз" is an in-page move, not a link and not a step change: it removes the notice and moves
focus to the element the quiz step's own rule gives a send's answer (Focus targets, rows "a result arrives"
and "the send fails"): the result block (failed, passed, closed, refused), or the send error (send failed).
That element is on the view shown, because the send was pressed there and the lock kept the view until the
answer: question Q's view in ordinary mode ("Ordinary mode (#525)", Result), the pre-send summary in exam
mode. "Открыть квиз" in "Вывод" of the practice step is another control, a link to the quiz step
(`frame-and-steps.md` "Focus after a step change").

**Removed while focused.** Any removal trigger can fire while focus is on "Открыть квиз", because a pointer
press in Safari moves no focus, and the window can widen without a focus move. One rule
for every case: if the trigger is a press on any focusable element in the Квиз panel, focus goes where that
element's own focus rule sends it (Focus targets), because the press is the learner's own target: a control
that changes the view ("Назад", "Далее", "К отправке", "К вопросу 1", a navigator question button) moves it to
the heading of the question now shown or to "Перед отправкой"; an entry of the summary lists or of the error
summary to that question's first option; every other element in the panel takes focus itself, by script
("Отметить вопрос", an option, the review switch, "Ответ и пояснение", "Отправить ответы", a code block with
`tabindex="0"`, or a `tabindex="-1"` target such as the panel heading, a question heading, "Перед отправкой", the
result block, the send error or the error summary); "Отправить ответы" is then the busy button, which also holds
the reason (Sending). Only a trigger that is not a press on a focusable element in the panel (the panel becoming
shown without a focus move, a press on text) moves focus to the element "Открыть квиз" would focus, the result
block or the send error, which is rendered then because no send is in flight. Never `body` (R2), and never an outcome element a new send is about
to replace. Whether focus was in the notice is read at `pointerdown`, before the browser blurs anything, because
by `click` a browser that does focus clicked controls has already moved focus out of the notice.

**Keyboard path.** Tab: skip link, top bar, then "Уведомления", where "Открыть квиз" follows the session
alert's "Войти снова" and the idle warning's "Продолжить работу" when they are shown (container order), then
`main`. `F6` to "Уведомления" lands on its first focusable element: "Войти снова", else "Продолжить работу",
else "Открыть квиз" (R3). Enter or Space activates.

### Question block

- Heading `h3` "Вопрос I из Q". In the review the heading also holds the verdict, a status icon plus the
  word "Верно" or "Неверно" (`.status-icon` success check mark or destructive cross), so heading navigation
  lists the verdicts. The verdict is a part of the heading of its own (a new composition for the
  ui-designer, design note §5), not `.icon-note`, which would make the heading muted body text.
- The prompt, rendered Markdown (`.prose`). A fenced block is a `pre` of the `.code-block` composition
  without its header (no "Копировать": copying a prompt helps nobody answer, and it would add a Tab stop
  per block). Its keyboard scroll follows "Scrollable code" in `design/system/README.md` (from #136, which
  moved the rule there from this bullet), with the name "Код к вопросу"; the reasons are in
  `lesson-environment.md`, "Code blocks that scroll".
  A fenced block in an explanation (the review, F15.5) is the same header-less `pre` under the same rule,
  named "Блок кода". Header-less, because the review then keeps one code composition in the quiz panel and
  no Tab stop except overflowing code blocks (Keyboard path), and an explanation of 2-5 lines explains an
  answer rather than hands over a command to run, which Теория and Задание do with their "Копировать".
  Named "Блок кода", the Теория name, because an explanation is not the question. Every fence in
  `course/**/quiz.yaml` today is in a prompt; #36 builds both (Requirements for #36, item 12).
- For `multiple` only: the note "Засчитывается только точный набор ответов" (`.field-description`: the muted
  description tied to its control by `aria-describedby`, as on sign-in; not `.icon-note`, whose leading
  status icon would mark a rule as a status). It replaces the note "Несколько вариантов" of #50: every `multiple` prompt already ends with "Выберите все
  верные." (26 of 26), so "Несколько вариантов" would be read twice, while the exact-set rule is in no
  prompt and decides the score.
- The per-question error, only after a blocked send while the question is unanswered: "Выберите ответ"
  (`single`) or "Выберите хотя бы один вариант" (`multiple`), styled `.field-error`, plain text. Not the
  app's `FieldError`, which renders `role="alert"` (R2; the same reason sign-in uses its own
  `FieldErrorText`).
- The group: `role="radiogroup"` (`single`) or `role="group"` (`multiple`), `aria-labelledby` the `h3`,
  `aria-describedby` the prompt, then the note, then the pick line (QV3), then the error when shown. Each
  option is a label wrapping its radio or checkbox and the option text (inline code allowed); the whole label
  is the target, drawn since #517 as a large card with a selected state (markup unchanged). No
  letter prefixes: no UI refers to an option by letter.
- Why no `<fieldset>`: a `<legend>` permits only phrasing content and headings (MDN, legend), so a prompt
  with a fenced block cannot be the legend, and a legend holding only "Вопрос I из Q" would repeat the
  heading. Why the name is the heading and not the prompt: a name is read on every entry into the group,
  and a prompt of up to 10 code lines makes a name of hundreds of characters; the prompt is the
  description. The app uses shadcn RadioGroup (Radix: `role="radiogroup"`) and Checkbox with the same name
  and description.
- Review (F15.5): a static list, not inputs. Each option shows a drawn selection indicator
  (`aria-hidden="true"`), its text, then its marks as text: "Ваш ответ" (the learner chose it) and "Верный
  ответ" (in `correct`), each with an icon of its own shape, never colour alone (WCAG 1.4.1). A chosen wrong
  option shows only "Ваш ответ"; a missed correct one only "Верный ответ". Then the explanation: `h4`
  "Пояснение" and the rendered Markdown. Why static: the HTML `readonly` attribute does not apply to radios
  and checkboxes (MDN, readonly); `disabled` removes them from the Tab order and from the contrast
  requirement, so the learner's own answer would be faint; `aria-readonly` on a radio group still lets
  arrow keys move focus and, on native radios, change the checked one, so script would have to cancel keys
  on a control that looks operable. A static list has nothing to operate, and the words carry every fact.
- Exact-set scoring is visible three ways: the note under every `multiple` prompt (before and after the
  send), the verdict "Неверно" on a `multiple` question answered with only part of the set, and the marks
  showing which option was missed or extra. The score never shows partial credit.

### Quiz check row in Проверки

The row follows `checks.md` "Check row fields" (status icon, title, status word, meta; open panel), with
these differences, because a quiz is answered, not run:
- Status words, each with the icon shape and token `checks.md` "Token rule" gives it (icon shape plus word,
  never colour alone):

  | Quiz state | Status word | Token, icon shape |
  |------------|-------------|-------------------|
  | no attempt sent | "Ответы не отправлялись" | `muted`, dotted ring (the token rule's "no result yet", as "Не запускалась") |
  | latest attempt failed, quiz open | "Не пройдено" | `destructive`, cross |
  | passed | "Пройдено" | `success`, check mark |
  | closed | "Закрыта: не пройдено" | `destructive`, lock (`closed`) |

  "Ответы не отправлялись" replaces "Не запускалась" (a quiz check is never run, so "not run" reads wrong;
  the words name what the learner does, "Отправить ответы"). "Не запускалась", "В очереди", "Идёт" and the
  timeout, format-error and runner-error words never apply: a quiz is not in a run (`checks.md`, "Run
  composition").
- Meta: "Осталась 1 попытка" with the warning icon while exactly one attempt remains (limit known), #69's
  `[data-tone="warning"]` element unchanged; never the timer or "лимит M:SS".
- Open panel, in order: the counter "Неудачных попыток: N" or "Неудачных попыток: N из M", then "Пройти
  квиз" while an attempt can be made (not passed, not closed). No closed note: #69's "Проверка закрыта:
  попытки исчерпаны. Сброс рабочей папки и перезапуск окружения её не откроют." speaks of the working folder
  and the environment, which a quiz does not use, and its first sentence repeats the status word, the lock
  and the counter "3 из 3"; the quiz panel's closed result block says the rest. After a pass or close the row
  has no action, because "Пройти" would be false and the Квиз tab, which shows the review, is in the same tab
  list. "Пройти квиз" is the first action inside a check row panel (#69's panel holds none but the
  "Подробности" disclosure): its Button variant and size are a gap for the ui-designer (design note §5).
- "Пройти квиз" selects the Квиз tab, sets `?tab=quiz` and moves focus to the panel heading, as "Открыть
  результаты" does for Проверки (F13.4). From #525 it is a link from the practice step to the quiz step, a
  step change: focus moves to the quiz step's h1 (`frame-and-steps.md` "Focus after a step change").
- If "Пройти квиз" holds focus when a pass or close removes it (the learner is away on Проверки while a send
  from the Квиз panel is answered, or another browser tab passed the quiz and a re-read shows it), focus moves to
  the quiz row's own disclosure button (`ia.md` R2, "Focus after a background change", item 2), never `body`.
- The kind word is not shown: every quiz title already begins with "Квиз:", and showing the kind column
  is the DESIGN task `checks.md` "Check kind" names.

### Focus targets

| Event | Focus moves to | Why |
|-------|----------------|-----|
| send blocked (unanswered) | the error summary | GOV.UK error summary: focus must move to it on submit; no live region needed |
| a summary link activated (the error summary, or a list of the pre-send summary, #517) | the first option of that question (its first radio or checkbox), its view shown first, scrolled into view with its heading; focusing does not select it | GOV.UK: links go to the first input of the group |
| "Назад", "Далее", "К вопросу 1" or a navigator question button (#517) | the heading h3 of the question now shown, scrolled into view | the heading names the new question before its prompt; the pressed control may be gone |
| "К отправке" ("Далее" on question Q, or the navigator) (#517) | the pre-send summary heading "Перед отправкой" | as above |
| the review switch or a "Ответ и пояснение" disclosure (#517) | stays on the pressed control | the change is the learner's own, below the control |
| answering removes the error summary or the link that holds focus (unreachable in exam mode since #517: options and error summary are never in one view; reachable in ordinary mode, "Ordinary mode (#525)") | the option just changed ("Error summary and per-question messages") | the place of the action; never `body` |
| "Отправить ответы" pressed, every question answered | the button (busy, `aria-busy` plus `aria-disabled`, label "Отправляем...", R1 "Войти" pattern): kept there after a key press, moved there by script after a pointer press the browser did not focus (Safari); answers locked ("Sending") | the busy label is the reason |
| a result arrives (failed, passed, closed, refused), the learner not away: everything the "Away" definition does not name, for example, with the Квиз panel shown, focus in the panel, in the left-pane tab list (the Квиз tab), on the breadcrumbs, the lesson header, the prerequisite alert links, the one-pane switch tab "Урок", in the check bar, in the top bar with no menu open, or on `body` | the result block, scrolled into view | a focus move needs no live region (WCAG 4.1.3 covers messages that do not take focus) |
| the send fails, the learner not away | the send error, scrolled into view | as above; the next Tab reaches "Отправить ответы", the retry |
| the send is answered 401 | none: focus stays on "Отправить ответы", now `aria-disabled` "Сначала войдите снова" (away: where it is) | F2's alert answers the press, set again when it already showed (`ia.md` R2 "A press answered 401", B36); the reason is read on the focused button, so no move is needed |
| any answer to a send while the learner is away (the Квиз panel is not shown, or focus is in the region "Окружение" (R3), in a menu or dialog opened from it, on the split handle, in the region "Уведомления", or in an open menu or modal dialog anywhere on the page) | none: focus stays where it is, unless the answer removes the focused element (next row); a send's outcome is announced by the quiz notice (P9) and waits in the panel for its next showing ("Answer while the learner is away from the Квиз panel"); a quiz load and its "Повторить" follow the load rows below, never the notice | never a jump out of the environment, a page alert, a menu or dialog, or another tab |
| any background change (an away answer, a run end, a re-read, an idle stop) removes, hides or makes unfocusable the element that holds focus or that "Продолжить работу" returns to: "К окружению" or "Переподключиться" in S3 (P8), "Пройти квиз" after a pass or close, the busy button or an option replaced by the review, the idle warning removed by an idle stop | the first that applies of `ia.md` R2 "Focus after a background change": in the Квиз panel the result block or send error; in an open check row panel that row's disclosure button; in "Проверка" "Проверить"; in "Окружение" its R3 landing; in "Уведомления" the idle warning's "Продолжить работу" to "Запустить снова" (or the switch tab "Окружение" in one-pane mode with "Урок" shown, F10.3; from #525 on the quiz step, which has no status bar, to "Открыть практику" of the idle stop line, `frame-and-steps.md` F36 time limits), the quiz notice by its own removal rule, and a replaced notice text keeps focus on "Открыть квиз"; else the R3 landing of the shown pane | one rule for the page, one target per place; never `body` |
| "Открыть квиз" in the quiz notice | the result block, or the send error after a failed send | the outcome the button names; next Tab reaches the retry |
| the quiz notice removed while focus is in it (read at `pointerdown`), by a press on any focusable element in the Квиз panel | that element's own row in this table: "Назад", "Далее", "К вопросу 1" or a navigator question button: the new question's heading; "К отправке": "Перед отправкой"; a summary or error-summary entry: that question's first option; any other element ("Отметить вопрос", an option, the review switch, "Ответ и пояснение", "Отправить ответы", a code block, or a `tabindex="-1"` heading, result block, send error or summary): that element, by script ("Отправить ответы": the busy button) | the learner's own target; a view change may remove the pressed control; never an outcome element a new send replaces |
| the quiz notice removed while focus is in it, by a trigger that is not a press on a focusable element in the panel (the panel shown without a focus move, a press on text in the panel) | the element "Открыть квиз" would focus | never `body` (R2) |
| focus enters the shown Квиз panel from elsewhere while the notice is shown | where the learner moved it; the notice goes silently | the panel now shows the outcome itself |
| "Пройти квиз" in the quiz check row | the panel heading `h2`; from #525 the quiz step's h1 (a step change, `frame-and-steps.md` "Focus after a step change") | as "Открыть результаты"; from #525 the new step page's h1 names it |
| quiz load error, "Повторить" pressed | the panel heading `h2`, at once, while the loading state replaces the error ("Loading") | "Повторить" is removed; the heading heads what replaced it |
| quiz load error, "Повторить" loads | stays on the panel heading `h2` (R2 retry table), or wherever the learner moved it during the load (R2 retry focus guard); nothing announced | the heading of what replaced the block; a loaded quiz is content |
| quiz load error, "Повторить" fails again, the Квиз panel shown and focus still on the panel heading, elsewhere in the panel or on `body` | the error heading "Не удалось загрузить квиз" (h3, `tabindex="-1"`, the Alert title; R2 retry table); the quiz load status container stays empty | a move from the panel heading to another element, so the failure is read each time; as the lesson text load error |
| quiz load error, "Повторить" fails again, the Квиз panel shown and focus elsewhere (the Квиз tab, the check bar, the top bar, "Уведомления", "Окружение", the split handle, an open menu or modal dialog) | none: focus stays (R2 retry focus guard); the quiz load status container says "Не удалось загрузить квиз" once ("Loading") | the learner moved on; the failure is visible, so it is a status message (WCAG 4.1.3) |
| the first quiz load fails, the Квиз panel shown (focus on the Квиз tab, on `body`, or on the panel heading after "Пройти квиз"; from #525 on the quiz step's h1 after a step change, `frame-and-steps.md` "Focus after a step change") | none: focus stays; the quiz load status container says "Не удалось загрузить квиз" once ("Loading") | a move off the Квиз tab would break its arrow keys |
| a quiz load or its "Повторить" fails, the Квиз panel not shown | none; nothing announced | nothing becomes visible; the error waits in the panel |
| page load, any state (first visit, return after a failed attempt, a pass or a close, restore after sign-in) | none: the page start, as every load | a result found on load is page content, not news |

A heading or message that takes focus has `tabindex="-1"` and draws the ring inset (`design/system/README.md`,
"Focus ring"). The quiz panel holds one live container (R2), the quiz load status container, written only for
a load failure that no focus move announces ("Loading") and for the timer warning (#517, QV1); every message after a send takes focus unless the
learner is away. A send's one live container is the quiz notice container in "Уведомления" (P9), used only
when the learner is away.

**Success:** "Квиз пройден" with "Верно C из Q. Нужно K." (#517), the review with explanations; the quiz check row reads
"Пройдено". A passed quiz takes no further attempt (Stepan's P5): its answers are open, so another attempt
would score nothing (course rule "answers open after a pass"); this also matches sticky pass S1 of
`checks.md`.

**Error states:**
- Sending fails (network, server, timeout): the send error "Ответы не отправлены. Попробуйте снова." takes
  focus; the answers stay selected and editable; the retry is "Отправить ответы" itself, with no
  "Повторить", because both would do the same (one label per action). The server counts an attempt at most
  once: the send carries a client attempt id, so a retry after a timeout that the server did record returns
  that recorded result instead of a second attempt (#36). The message does not say the attempt was not
  counted, because after a timeout the page cannot know. When the recorded send changed the lesson status
  (a pass or a close that finishes the lesson), the retry's result block (or the quiz notice) carries the lesson
  line after any read that did not show summary 5 or 6 since "Отправить ответы" was pressed (for example a
  visibility re-read that applied P7 or P8 silently, `checks.md` B27), because nothing else in this page view
  says it; a run end or a re-read (B9, B10) that showed summary 5 or 6 since the press has said it ("Lesson
  outcome after a send", "Send window").
- The quiz changed elsewhere (another browser tab sent an attempt, passed or closed the quiz): the send is
  refused and counts nothing; the page shows the quiz as the server now has it, with focus on the result
  block (unless the learner is away; then the notice, rows 9-11 of "Quiz notice (P9)"). The result block of a
  refusal starts with the line "Ответы не приняты: квиз изменился в другой вкладке." (its title, because it is
  the news), then the quiz's current state, never presented as this send's result:
  - quiz still open: the latest result of the other browser tab as "Последний результат: Верно C из Q. Нужно
    K.", the new attempt line in the header, and the learner's unsent selection kept, with no "Ответы
    остались выбранными. ..." line, because these answers were never scored;
  - quiz now passed or closed: the review, with "Квиз пройден" or "Квиз не пройден: попытки исчерпаны", the
    lesson line when the lesson status the page reads changed since the page last read it ("Урок пройден" or
    "Урок завершён: не пройден. Пройдено: N из M", as "Lesson outcome after a send" defines it; none when the
    check bar already shows summary 5 or 6 for it), and "Ниже верные ответы и пояснения." after the refusal
    line.
  The notice row 9 says the same fact ("Ответы квиза не приняты: квиз изменился в другой вкладке."), and rows
  10-11 the same current state with the same lesson line. The check bar follows P7/P8 by that current state
  (row "refused" of "Check bar after a quiz send"). The panel does not re-read on its own when the browser tab becomes
  visible, because the next send finds the change and nothing is lost before it (accepted).
- The quiz cannot be loaded: "Не удалось загрузить квиз" with "Повторить" replaces the panel content under
  the heading (the plain destructive Alert of "Loading" above); focus per the table above; a failure that no focus move
  announces, with the Квиз panel shown, is said by the quiz load status container ("Loading").
- Session expired while answering (F2): a 401 on send or load shows the F2.1 session alert in "Уведомления",
  never the send error. A 401 on send makes "Отправить ответы" `aria-disabled` "Сначала войдите снова" with
  focus on it, and sets the alert again when it already showed at the press (`ia.md` R2 "A press answered
  401", B36). A 401 on a load "Повторить" is answered by the same re-set; what the load error shows after it
  is that press's own row in R2, added when #36 builds the load. Selected answers are kept in `sessionStorage`, with the shown view and the flags (QV4), under the lesson id, the check id and the
  attempt number (from #220: `courses.md` "Requirements for #220" item 9) on every change, so the same-tab round trip through sign-in (F2.2-F2.4, back to
  `?tab=quiz`) restores them, with no message (the learner sees the answers where they left them, and a
  message would need focus or a live container). They are dropped when the server's attempt number differs
  or the quiz is passed or closed, and cleared after a successful send. A different browser tab or a closed
  browser starts from the server's state.
- Leaving the Квиз tab and coming back keeps unsent answers, the shown view and the flags (they live above
  the tab panels or in `sessionStorage`, #36, QV4), because Radix may unmount an inactive panel.

**Empty states:** no quiz check: no Квиз tab, no quiz check row. Before the first attempt: the quiz check row
reads "Ответы не отправлялись" and the panel shows question 1 view (or the stored view, QV4) with no result block. Проверки shows
"Попыток пока нет. Нажмите "Проверить", когда будете готовы." (`checks.md` "Empty states") only while no
counted check has an attempt, every `command` check row "Не запускалась" and the quiz check row "Ответы не
отправлялись", because the learner cannot tell the history's "попытка" from the quiz row's, so once a sent
quiz shows "Неудачных попыток: N" or "Пройдено" beside it the text would read as false. A lesson with two
quiz checks does not exist (52 quiz lessons, one each) and is not designed: the quiz.yaml validation (#36)
rejects it.

**Exit:** F15.5 or F15.6; any other tab (answers kept), also while a send is going (its outcome is announced
by the quiz notice and waits in the panel, "Answer while the learner is away from the Квиз panel"); the
check bar; the top bar.

**Keyboard path:** Tab order inside the panel: the result block, the error summary, the send error and the heading
"Перед отправкой" are not Tab stops (they take focus only by script). In the question view (#517): the timer and the progress line hold no stop; the
prompt's code block when it overflows, then the group: a radio group is one stop (focus lands on the checked radio, or the first when none is
checked; Space checks the focused radio; arrow keys move focus and also check the next or previous radio,
so arrowing through the options changes the answer, WAI-ARIA APG Radio Group and Radix RadioGroup), each
checkbox is its own stop (Space toggles); then "Отметить вопрос", "Назад", "Далее" ("К отправке" on question Q), and the navigator
(one stop, arrow keys inside). In the pre-send summary: "Назад", "К вопросу 1" (after a failed attempt), the
links of its lists (or of the error summary), "Отправить ответы", the navigator; the send error takes focus
only by script, so the next Tab after it reaches "Отправить ответы". Enter on an option does not send and does not move to another
question (no implicit form submission), because an accidental send spends an attempt; only the button sends.
In the review: the review switch (one stop), then per question its overflowing code blocks and, for a
collapsed correct question, "Ответ и пояснение". While sending, the options stay in
the Tab order, locked ("Sending"). The quiz needs no terminal: `F6` and the region
order are R3's, the quiz is inside "Урок".

**Narrow widths and zoom:** in one-pane mode (below 1024 px, down to 320 px, and a 1280 px screen at 200 %
zoom) the quiz is in the "Урок" pane at full width; options wrap under their control; only a code block (a
prompt's, or in the review an explanation's) scrolls horizontally, inside itself; the page never scrolls
sideways (WCAG 1.4.10); each option label is at least 24 px high (WCAG 2.5.8). The navigator wraps to as
many rows as it needs, each button at least 24 px (#517).

**Time limits:** only a declared quiz time limit (QV1, #517), informational: at zero nothing is sent or
locked, the clock counts the overtime, and its one warning is the 5-minute announcement ("Views and
navigation (#517)", Timer); no quiz declares one until the ADR adds the field. The environment idle stop (F10) and the session
(F2) are unchanged: a learner answering a quiz for a long time may see the idle warning in "Уведомления";
answering is not terminal input, and a stopped environment does not affect the quiz. In exam mode `correct` and
`explanation` reach the browser only once F15.5 holds (#36); in ordinary mode as item 1 below says.

## Requirements for #36

The quiz design depends on these; each comes from #70 research §9 and is a requirement of #36 (dev) or of
the issue named.

1. In exam mode explanations, correct options and per-question verdicts reach the browser only after a pass or the
   closing failure, never with a failed attempt's response (task.md; F15.4). "Explanations after
   submission" in #36 is read that way. In ordinary mode the verdict of a question comes with its check, the
   explanation with it only after a right answer, and the key and the other explanations only with a passed attempt
   (ADR-0015 item 6 as amended by #782).
2. Delivery against ADR-0009: the web image holds no `quiz.yaml` and the e2e leak scan forbids its text.
   #36 decides (ADR-0009 change with a server-side strip, or answers moved under `checks/`) and splits the
   leak guard: prompts, options and the check `title` allowed, `correct` and `explanation` forbidden until
   item 1 allows them, with e2e for both sides.
3. A validated quiz.yaml shape: unique question and option ids, `correct` within the option ids, exactly
   one correct for `single`, at most one quiz check per lesson.
4. Scoring: exact set for `multiple`; `requiredCorrect` (K) computed on the server as the smallest integer K
   with K / Q >= `passScore` by the server's own comparison, never `ceil(passScore * Q)` (in doubles
   0.7 x 10 = 7.000000000000001), sent with the quiz; the page never computes it (P2).
5. Attempt number A, limit M (from #68, R7) and the states open, passed, closed. Before #68 nothing closes the
   quiz unless the server reports it.
6. An idempotent send (client attempt id) and a refusal with the current state when the attempt number is
   stale (Error states).
7. The last submitted answers of the latest attempt are returned on load (stored server-side, for example
   in `check_results.details`, ADR-0007), so "answers stay selected" holds after a reload, and the review
   can mark "Ваш ответ".
8. A 401 on send or load leads to F2, never to the send error; a 401 on send leaves "Отправить ответы"
   `aria-disabled` "Сначала войдите снова" with focus on it, and sets F2's alert again when it showed at the
   press (`ia.md` R2 "A press answered 401", B36).
9. Tests the app must pass: following a summary link focuses without selecting; Enter on an option sends
   nothing; switching tabs keeps unsent answers; no `role="alert"` and no live container in the quiz panel
   other than the quiz load status container; while sending, a click, Space or an arrow key on an option changes nothing and the options stay
   in the Tab order; removing the error summary while a link in it has focus moves focus to the option just
   changed; a quiz send sets no text in the check bar status line; a quiz pass or close after a summary 7
   that it makes untrue empties the line and keeps "Открыть результаты" (P7); a quiz send that reaches S3
   leaves the line empty, gives "Проверить" "Проверки завершены" and shows "Открыть результаты", with
   nothing announced from the check bar (P8); a mouse-only send in Safari (focus on
   `body` before the press) puts focus on the busy button, then on the result block or send error scrolled into
   view, and sets no notice; with the Квиз panel shown, a send answered while focus is on the Квиз tab trigger
   (reached by Shift+Tab from "Отправить ответы" through the panel), on a breadcrumb, in the check bar or in the
   top bar with no menu open also focuses the outcome and sets no notice, and with the panel not shown (another
   tab selected, or one-pane mode with "Окружение" shown) a send answered while focus is in the check bar, the
   top bar or on `body` sets the notice and moves no focus; a send answered while the learner is away (the Квиз
   panel is not shown, or focus is in the region "Окружение" (R3), in a menu or dialog opened from it, on the
   split handle, in the region "Уведомления", or in an open menu or modal dialog anywhere on the page), tested
   for each place of the "Away" table (another tab, one-pane "Окружение", the terminal, "Действия" after `F6`,
   the open "Действия" menu, the open user menu, which keeps focus, "Продолжить работу" in the idle warning, the
   open "Сбросить рабочую папку?" dialog, which keeps focus, the split handle, the budget confirmation from #37 /
   #39), leaves focus there, applies the outcome, and
   shows it on the next showing of the Квиз panel (result block or send error, answers kept), for each
   outcome: failed, passed, closed, send error, stale-attempt refusal, and the S3 corner; a resize that makes a
   focused prompt code block fit leaves focus on it; for each of those outcomes answered while away, the quiz
   notice container (present and empty from load, `role="status" aria-live="polite"`) gets the notice text of
   "Quiz notice (P9)" exactly once; with the user menu open, and with the "Сбросить рабочую папку?" dialog open,
   when the answer arrives, the notice container and every ancestor of it carry no `aria-hidden` and the
   notice text is announced by a screen reader (the F2.1 and F10.1 containers likewise keep no `aria-hidden`);
   after the answer, with focus on "Продолжить работу" and the busy button as the element focus had before
   entering "Уведомления", pressing "Продолжить работу" after a pass, a close or a refusal that finds the quiz
   passed or closed (the button is gone, the options are the review) moves focus to the result block, never
   `body`, and empties the notice container, while after a failed attempt or a refusal that finds the quiz open
   it returns focus to "Отправить ответы", which also empties the notice container (focus moved into the shown
   panel); with Задание selected and focus on the check bar's "К окружению", a closing send that reaches S3
   removes "К окружению" and moves focus to "Проверить" (`aria-disabled`, "Проверки завершены"), never `body`, and
   sets the notice; with Проверки selected, the quiz check row open and focus on "Пройти квиз", a pass removes
   "Пройти квиз" and moves focus to the quiz row's own disclosure button, never `body`, and sets the notice; the
   quiz notice container and the F10.1 container hold no `[role="alert"]` or `[role="status"]` descendant (the
   notice Alert renders with no role); the check bar status line gets no text, and no second announcement follows: opening Квиз by
   its tab empties the container and moves no focus; "Открыть квиз" shows "Урок" in one-pane mode, selects
   Квиз, empties the container and focuses the result block or the send error; no notice is set for a 401 or a
   load; a send answered 401 leaves focus on "Отправить ответы", `aria-disabled` "Сначала войдите снова", and a
   press on it then sends nothing; with F2's alert shown before the press, that 401 empties the alert's title and
   sets the same text again at least one rendered frame later, "Войти снова" staying the same element; the quiz load status container (`role="status" aria-live="polite"`, visually hidden, inside the Квиз
   panel) is present and empty from the start of every load and holds no `[role="alert"]` or `[role="status"]`
   descendant; a quiz load "Повторить" that fails again with focus still on the panel heading (or on `body`)
   moves focus to the h3 "Не удалось загрузить квиз" (`tabindex="-1"`, the load error's title), never to
   "Повторить", leaves the container empty, and a second such failure ends there again; a first load that fails
   with focus on the Квиз tab (after activating it by click and by arrow key), on `body` (a WebKit click on the
   tab, a `?tab=quiz` deep link) and on the panel heading (after "Пройти квиз"; from #525 on the quiz step's
   h1 after that step change, `frame-and-steps.md` "Focus after a step change") moves no focus, sets the
   container's text "Не удалось загрузить квиз" once, after `aria-busy` is gone, and the arrow keys on the Квиз
   tab still move between the tabs; a first load that fails at once (a stubbed response that fails without delay), started by
   activating the Квиз tab from another tab, sets the container's text no sooner than
   `QUIZ_LOAD_STATUS_MIN_AGE_MS` (100 ms) after the Квиз panel and the container were mounted, and the text is
   then set exactly once; with two panes and Квиз selected, "Повторить" pressed and a click into the
   terminal before the load fails keeps focus in the terminal and sets the container's text once (likewise with
   focus moved to the Квиз tab, the check bar, the split handle, "Продолжить работу", and with the user menu
   open, the container and every ancestor keeping no `aria-hidden`); a press on "Повторить" empties it
   silently, and a second such failure sets it again and is announced again; a failure with a run's end text
   set in the check bar within `CHECK_STATUS_TEXT_GAP_MS` sets the container's text no sooner than that gap
   after it; the same failure with another tab selected, or in one-pane mode with "Окружение" shown, sets no
   text and moves no focus; no load sets the quiz notice; `F6` to "Уведомления" lands on "Открыть квиз" when it is the region's only control; with two panes
   and Квиз selected, a send followed by a click into the terminal sets the notice once while the panel stays
   shown, and the notice is emptied silently when focus comes back into the panel (Tab, Shift+Tab, `F6`) or a
   pointer press lands in it, and at the latest when "Отправить ответы" starts the next send, so no notice is
   ever shown next to a newer result; moving focus from the terminal to the check bar keeps the notice; with
   focus on "Открыть квиз", a mouse press (Safari) on an option or on "Отправить ответы"
   removes the notice and moves focus to that control (the busy button for the send), a mouse press on "Далее"
   or a navigator question button removes it and moves focus to the new question's heading (on "К отправке":
   to "Перед отправкой"), and a press on text
   in the panel or a widening to two panes removes it and moves focus to the result block or send error, never
   `body`; a second away-answer while a notice is shown replaces its title text in the one container (an equal text
   is re-set after an empty frame) and, with focus on "Открыть квиз", leaves focus there; each notice text equals one row of "Quiz notice (P9)" exactly; a refused
   send answered while the learner is not away focuses a result block titled "Ответы не приняты: квиз
   изменился в другой вкладке.", then "Последний результат: Верно C из Q. Нужно K." (quiz open, no "Ответы
   остались выбранными" line) or the review (passed, closed), and the same refusal while away shows notice
   row 9, 10 or 11; a refusal that finds the quiz passed or closed by another browser tab applies P7 to an
   untrue summary 7 (line emptied, "Открыть результаты" kept) and P8 in S3 ("Проверить" `aria-disabled`
   "Проверки завершены", "Открыть результаты", empty line), sets no text in the status line, and says the
   lesson outcome once (the refusal result block's lesson line, or notice row 4, 5 or 7 when away; during a run
   the run's end text repeats it, accepted, "Check bar after a quiz send" row "1, 2 or 3"); a refusal
   that finds the quiz still open leaves the check bar unchanged; with the check bar line at summary 5 or 6 set
   by a re-read when the browser tab became visible (`checks.md` B9, B10) after another browser tab passed or
   closed the quiz and then ran "Проверить" to the end (a quiz send alone is B27 there and sets no line
   text, item 11), while the Квиз panel still shows it open, a send is refused, the check bar keeps its text
   and controls, and neither the refusal result block nor the notice (row 3 or 6 text) carries a lesson line.
10. History and arrival (the app and the prototype, "Prototype and history requirements" below): arriving at
   the lesson with `?tab=quiz` (the F2 return through "Войти снова" `next`, a typed URL) opens the Квиз tab in
   the restored state, never Теория.
11. Quiz attempt records (added at the merge of #72 with #70, `progress.md` A72-17; for #36 unless another
   issue is named), because the attempt history (#35, `progress.md` F19) and the check bar (#34, `checks.md`)
   read the same `attempts` table:
   - One record per answered send. Each answered send (failed, passed or closing) writes exactly one
     `attempts` row holding exactly one `check_results` row, the quiz check's (`check_kind = 'quiz'`),
     inserted already finished (status `passed` or `failed`, `finished_at` set) in the transaction that
     evaluates completion (ADR-0007 item 5, "Atomic finish"), never `running`. A refused send (item 6, stale
     attempt number) writes none; a send repeated with the same client attempt id returns the recorded
     result and writes none, so one client attempt id has at most one record.
   - C and Q per result. C and Q of that send are stored with its result (for example as fields of
     `check_results.details` beside the answers of item 7, Q as the quiz stood at that send), and from #723 the
     history read serves a quiz result as its status and C and Q only: never `details`, the answers, the
     verdicts or `correct` (item 1).
   - Run-only fields (#34, which serves the check-state read). `latestFinishedAttempt` and
     `runningAttemptId` never name a quiz attempt record, and #34's lock on a running run never sees one, so a
     quiz send never changes the run baseline (`checks.md` "Baseline of a re-read"), never makes a re-read
     B8, B9 or B10, never sets a run's end text and never attaches; a visibility re-read that finds only a
     quiz change is `checks.md` B27 (P7 or P8, silent).
   - History read (#723; #713 builds #35's history without quiz records, `progress.md` F19, "As #713 builds
     F19"). The check-state read serves `latestAttemptRecordId`, the newest finished record of
     the lesson of either kind (`progress.md` F19 Loading, "History baseline"); the check-state re-read after
     an answered or refused send, and every visibility re-read, read the history in the same server read;
     the history lists quiz attempt records with the runs, numbered "№ N" (`progress.md` A72-10).
   - Cost. A quiz result spends nothing: its `cost_usd` is null, read as zero (ADR-0007 item 11).
   - Mentor review (#37). A mentor review asked for by "Разобрать с ментором" in the closed quiz block (F15.6) is
     stored with the quiz attempt record of the closing send as its `attempt_id` and the quiz check as its
     `check_id`, so the history shows it in that record's panel (`progress.md` F19.2).
   - Tests: two answered sends in one page view give two records and, from #723, two history rows; a refusal and a
     repeated client attempt id add none; after a send the next visibility re-read sets no text in the
     status line and shows no run's end (B11 or B27, never B9); a send in another browser tab followed by a
     visibility re-read sets no status line text, applies P7 or P8 silently, and from #723 shows the new
     history row in the same render as the changed quiz check row; from #723 the history response for a quiz
     result holds C and Q and no `details`.
12. Code blocks in the quiz (from #136): a fenced block in a prompt and in an explanation renders as a `pre`
   of the `.code-block` composition without its header, so neither has "Копировать" ("Question block");
   both use FU17's component (`ia.md` "Open follow-ups"), named "Код к вопросу" in a prompt and "Блок кода"
   in an explanation. Tests: a quiz with an overflowing fence in an explanation shows the review with that
   `pre` named "Блок кода" and no "Копировать" in the question.

## Prototype and history requirements

Behaviour the prototype (author phase) and the app must meet; how the prototype implements it is the author
phase's, built against main after #69 merges (Stepan's decision for round 4), not designed here.

- Arrival with `?tab=quiz` (the F2 return through the `next` of "Войти снова", a reload, a typed URL) opens
  the Квиз tab in the restored or loaded state, never Теория, and keeps `?tab=quiz` in the URL. A lesson
  without a quiz check falls back as the Navigation model says.
- The app: a tab change replaces the query with no history entry (`design/pages/lesson/acceptance.md:15-16`
  and AC17 at `:445`), so Back after "Пройти квиз"
  or "Открыть квиз" leaves the lesson page as Back from any tab does; the notice removed by "Открыть квиз" is
  not restored.
- The prototype: each simulated action is one history entry, and Back after "Пройти квиз" and after
  "Открыть квиз" returns to the previous state exactly as it was: the same selected tab and shown pane, the
  same panel content, the quiz notice shown again where the previous state showed it (and not shown beside
  the Квиз panel), and focus on the control that was activated, or, when that control lived in a notice that
  was re-rendered, on the re-rendered control. Forward after Back repeats the action's result. A reload of
  any state shows that state with its tab.

## Seams with `checks.md` (for the merge with #69)

Each item is a line the merge or the author phase's rebase must change; none is mechanical. "main" below
is main at e469b09 (#69 merged), before this branch's merge; the merge of e469b09 applied every item
except the third case of "Nothing to run", which #134 closed (below), and the author phase's.

- `checks.md` "Status of one check" picks "Не запускалась" when nothing else holds; for the quiz check row
  that word is "Ответы не отправлялись" (above). One sentence in `checks.md` pointing here is needed when
  #69 has merged.
- "Nothing to run" in `checks.md` covered S3 and S12. A lesson whose `command` checks are all closed while
  its quiz is open has nothing for "Проверить" to run and was neither case. Closed by #134: it
  is the third case of `checks.md` "Nothing to run", with its own reason
  "Все проверки, кроме квиза, завершены".
- The check bar after a quiz send ("Check bar after a quiz send" above) reads `checks.md` "Check bar status
  line", "Run composition" and the re-read rows B8-B11 of "Background changes and focus" of #69 (also used by
  "changed since the page last read it", "Lesson outcome after a send"), and departs from two of its statements: "Открыть результаты" is shown
  "while the status line holds an end text" (P7 and P8 show it with an empty line), and in S3 the line holds
  summary 6 (P8 leaves it empty until a reload). The merge adds to `checks.md` one sentence under the summary
  table (the notes' scope and these two exceptions, pointing here) and one row to "Background changes and
  focus" for a quiz send (status line emptied, not announced; the P8 control changes; focus moves only when a
  removed control had it: "К окружению" or "Переподключиться" to "Проверить", as B10, and "Пройти квиз" to the
  quiz row's disclosure button, as the open-row cases B8-B10, B14).
- `ia.md` R2, "Focus after a background change": #69 already states the same rule for the checks (main
  `ia.md:226-236`: R3 landing of the region as it now is, "Проверить" in the check bar, the row's own disclosure
  button in an open row panel, "Проверить" when the budget confirmation closes, B1-B25 as its cases), and every
  B row that moves focus on a background change (B8-B10, B14, B22, B23) matches this branch's order. This
  branch's bullet is wider: the Квиз panel (item 1), "Уведомления" (item 5: the idle stop's F10.3 target, F2.1,
  the quiz notice), the fallback to the shown pane's R3 landing in place of "the first focusable element of
  "Урок"" (item 6), the return target after "Продолжить работу", and `aria-disabled` keeping focus. The merge
  keeps one bullet, this branch's, folding in #69's B6 / B23 sentence (already quoted) and its pointer to `checks.md` B1-B25, and
  changes #69's "Продолжить работу" sentence (main `ia.md:200-202`) to this branch's.
- `ia.md`, the quiz set's Where: this branch cites "Осталась 1 попытка" in the check row note set, where it
  is on main. #69 moves it to a new "check row meta" set (main `ia.md:64`, row "check row meta"; the counters
  stay in "check row note"). The merge rewrites the citation: "the check row meta set ("Осталась 1 попытка",
  also in the quiz header) and the check row note set ("Неудачных попыток: N", "Неудачных попыток: N из
  M")".
- `ia.md`, the check status set's Where: this branch narrows "quiz check row (F15)" to the three words it
  uses. #69's row (main `ia.md:63`, row "check status") has the same "quiz check row (F15)"; the merge applies
  the same narrowing there.
- `ia.md`, the lesson status set's When: #69 adds "The lesson page never shows a lesson status; its check
  bar says "Урок пройден" or "Урок завершён: не пройден. Пройдено: N из M" from the same server status". From
  #36 the quiz result block says it too after a send that changes it; the merge appends "and so does the
  quiz result block after a send that changes it (`quiz.md`, "Lesson outcome after a send")".
- `ia.md` vocabulary, `ia.md` R7 and `checks.md` R7 table: #69 writes the quiz attempt line as "Попытка N из
  M" / "Попытка N" in three places (grep of main `design/`): main `ia.md:33` (row "attempt (one check's
  result)"), main `ia.md:433` (R7: "A quiz follows the same rule ("Попытка N из M" / "Попытка N", D2)") and main
  `checks.md:204` ("Attempt limits" row "quiz attempt line"). This branch's letters are "Попытка A из M" /
  "Попытка A" ("Placeholders" above); the merge rewrites all three. (main `ia.md:73`, the quiz set row, is
  replaced by this branch's row, and main `quiz.md:35-39` is dropped with #69's paragraph.)
- `ia.md`, the check bar status line set's Where: this branch adds "emptied silently by a quiz send that
  makes its text untrue or leaves nothing to run (P7, P8)". #69's row (main `ia.md:66`, row "check bar status
  line") rewrites that cell ("empty on load except in the nothing-to-run state"); the merge appends the same
  clause to #69's text.
- Strings that exist only in #69's register and arrive with its merge, before this branch's rebase:
  "Проверки завершены" (disabled reason), "Урок завершён: не пройден. Пройдено: N из M" (check bar summary 6,
  quoted as the result block's lesson line), and the summary 7 notes "Закрытых проверок: N", "Осталась 1
  попытка" (as a check bar note), "Проверок на последней попытке: N", "Проверок со сбоем: N". On this branch's
  `ia.md` they are not yet registered; the rebase on #69 closes the register, and the author phase starts
  only after it (P1).
- `ia.md`, the quiz notice (P9): this branch edits the page alert set (notice strings), Action labels ("open
  the quiz outcome from the quiz notice", "Открыть квиз"), R2 (a third container in "Уведомления"; the focus rule when the notice
  goes; the explicit `aria-live` on every live container and no live role inside one; "Focus after a background change",
  item above), R3 (the "Уведомления" landing rows) and the Navigation model's list of page-level alerts. The "Away"
  table also names #69's check bar "Переподключиться" in "Проверка" (main `ia.md:252`, R3), which this branch's
  R3 ("Проверка", ea9c8a1 `ia.md:253`) does not list yet; the merge brings it with #69's R3 text. #69 keeps
  each of these rows or bullets with its main text (main `ia.md:72` page alert row, Action labels `:95`,
  R2 `:174`, R3 `:239`, Navigation model `:469`); the merge applies the same additions to #69's text. #69's
  lesson prototype has the "Уведомления" wrapper with two containers (`page-alert`, `page-status`, main
  lesson `prototype.html:121-125`); the author phase adds the third.
- `ia.md` closed-set placeholder sentence: this branch extends it with the quiz letters; #69 has the same
  sentence unchanged, so the merge keeps this branch's.

## Not designed here

- The check kind column (`checks.md`, "Check kind").
- The mentor review of a closed quiz (#71, `mentor.md` F16) and hints for the quiz.
- The lesson status after a closed quiz against ADR-0007 sticky completion and A19 (follow-up in `ia.md`,
  FU7).
- A quiz-only lesson's check bar beyond the existing `checks.md` sentence and the Квиз tab rule in the
  #36 table above.
- A time limit that sends, locks or closes the quiz at zero (QV1); a per-domain or per-question result after
  a failure (QV2); key shortcuts between questions; a question index in the URL (QV4).
- Shuffled options, partial credit, retakes after a pass in exam mode (P5; an unscored practice mode would
  be a task of its own).