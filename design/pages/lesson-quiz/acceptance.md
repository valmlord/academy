# Lesson quiz step: acceptance notes

From #525 (`design/flows/frame-and-steps.md` A525-6, A525-7, A525-17, F35; `design/flows/quiz.md` "Ordinary mode
(#525)" and the exam mode rules). The quiz step is its own page; the Квиз tab of `design/pages/lesson` is superseded
as a layout, and its quiz internals (sending lock, refusal, closing failure, exam result) stay normative there.

## Route

`/courses/<course>/lessons/<lesson>/quiz`, signed in only. `<title>` equals the h1 "Квиз: <lesson title>". The bare
lesson URL opens this step when the lesson is started and its quiz is open (frame-and-steps.md "Which step the bare URL
opens", row 4); a lesson not started opens theory (row 2).

## Prototype

`design/pages/lesson-quiz/prototype.html`. States by `#state-<name>`; the "Prototype states" bar is prototype chrome.

Sample data (real quizzes from `course/`):
- `question`, `failed`, `review`, `load-error`: `ai-for-developers` module 00 "Введение в разработку с ИИ", lesson 01
  "Модель, уровень ризонинга и локальные модели", the same lesson as lesson-theory `#state-default` and every
  lesson-practice state. The lesson has theory, quiz and practice, so the quiz step shows no "Задание" block (A525-17)
  and "Далее" opens the practice step. Quiz `models-effort-quiz` "Квиз: effort, поверхности и локальные модели": 6
  questions in Russian as in `quiz.yaml`, `passScore` 0.8, so "Нужно 5 из 6", 3 attempts. Module line "0 из 6 уроков"
  in every state: a pass of the quiz leaves the lesson "В процессе" until the practice check `model-routing` passes, so
  the result block has no lesson line. Lesson 01 reads "Не начат" in `question` and `load-error`, "В процессе" in
  `failed` and `review`.
- `exam`: `seven-twenty` lesson 09/01 "Пробный экзамен A: 35 пунктов всех доменов за 60 минут", a quiz-only lesson,
  35 questions (prompts and options in English, explanations in Russian without their source line), "Нужно 27 из 35",
  no clock (QV1: no declared limit). It is the only state that draws the open "Задание" block; on an ordinary quiz-only
  lesson the block is the same, above question 1's view of the ordinary question card (notes only).

Prototype limits:
- Answers live in memory; the app keeps them and the question shown in `sessionStorage` (quiz.md "Return").
- `failed` opens on question 6 with the attempt-1 answers (4 of 6 right); a complete send there opens `review`
  (5 of 6). A complete send in `question` opens `failed`. The exam's complete send stays on the summary: the exam
  result and review are drawn in `design/pages/lesson`.
- `?arrive=step` on a step link focuses the h1 on load, standing in for the client-side step change. A step link to
  the step already shown (the rail's and the Sheet's "Квиз" in every state; in `failed` also the lesson crumb and lesson
  01's row, since there lesson 01 is started with its quiz open and the quiz is the derived step, row 4 of
  frame-and-steps.md "Which step the bare URL opens") differs only by its `#state-`: proto.js then does the arrival in
  place (state, `<title>`, focus on the h1).
- Links of lesson 01 land on lesson 01: "Далее", the rail's and the Sheet's "Практика" open lesson-practice
  `#state-default`; "Теория" opens lesson-theory `#state-default`; in `question` and `load-error` the lesson crumb
  and lesson 01's row open lesson-theory `#state-default` (lesson 01 is "Не начат", row 2: theory); in `review` they
  open lesson-practice (the derived step once the quiz is passed, row 3). lesson-theory and lesson-practice draw the quiz as
  passed, so from `question`, `failed` and `load-error` they show the quiz mark the learner has not earned yet.
- Lessons 02 to 06 open lesson-theory (`#state-prerequisite` for 02). The exam's links (crumbs, "Далее" to exam B,
  rail) open lesson-theory and the catalog, which draw the other course.

## Flows

| Step | Element (`data-step`) |
|------|-----------------------|
| F35.1 | `.step-header` (`question`) |
| F35.2 | the ordinary `.question-card` |
| F35.3 | "Отправить ответы" (ordinary) |
| F35.4 | the failed result block |
| F35.5 | the passed result block |
| F35.6 | the rail's "Далее" in `review` (also in the step header and `.step-end-nav` below `RAIL_BREAKPOINT`) |
| F15.2 | the exam `.question-card` |
| F15.3 | the exam pre-send summary |
| F30.1, F30.3, F30.4, F30.5 | header, "Меню", "Главная", theme toggle |

## Status

Status: ready

## Purpose

Answer the lesson's quiz one question at a time, send, and see the score; after a pass, read the review and go on.

## Layout and breakpoints

- Frame and rail as `lesson-theory` (A525-8, A525-10): header, `main` in the reading column, the sticky rail from
  80rem with "Далее", "Уроки модуля" and the module list (no "Содержание"). Below 80rem "Далее" and "Уроки модуля"
  sit under the h1.
- Step end "Далее" (`.step-end-nav`, A525-10; `design/system/README.md` "Frame and step layout (#525)"): below 80rem
  a second "Далее", a copy of the header's in the same state and variant, is the last child of `main`, after the
  review list (`review`) or after the question card that shows the result block (`failed`, question Q's view). Not
  while a question with no result block is shown (`question`, `failed` after "Пройти заново", the exam screen): there
  "Следующий вопрос" or "Отправить ответы" ends the view and the header's "Далее" is a short scroll up. Not in
  `load-error`. Hidden from 80rem, where the sticky rail's "Далее" is in view.
- `main`, in order: breadcrumb, h1 "Квиз: <lesson title>", `.step-header-nav`; then `.quiz-step` (parts `space-8`
  apart):
  1. The "Задание" block (`.task-block`, A525-17) on a lesson with no practice step, open on arrival, above question
     1's view only. It sits after the step h1 and before the check-title h2. Its trigger is the h2 "Задание"; the body
     is `task.md` without its first heading ("# Задание: ...", so the name "Задание" shows once) and with `##`
     rendered as h3, one level under the block's h2.
  2. The quiz: h2 check title ("Квиз: effort, поверхности и локальные модели"), the quiz header ("Нужно K из Q",
     "Попытка A из M"), the quiz rules note (question 1's view of attempt 1 only), the result block when one applies,
     then the question card. The note is one `p.field-description` in `.quiz-intro`, right after `.quiz-header`
     (`quiz.md` "Quiz rules note"; no CSS of its own: the intro's `space-2` gap spaces it).
  3. Below 80rem, after the result or the review list, `.step-end-nav` "Далее".
- Ordinary mode (Q at most 12): `.question-card` with `.question-progress` (h3 "Вопрос I из Q" and the thin bar,
  `aria-hidden`), prompt, options, footer "Предыдущий вопрос" (secondary, not on question 1) and "Следующий вопрос",
  or "Отправить ответы" on question Q.
- Exam mode (Q above 12): the #517 exam screen in `.quiz-body`: sticky strip "Отвечено D из Q" at the window top, the
  question card with "Отметить вопрос", the pre-send summary, and the navigator `.quiz-nav` stacked under the question
  at every width (the rail takes the right column, A525-6).
- While a quiz is open the rail's "Далее" is the outline variant, visibly secondary to "Следующий вопрос" (one primary
  in view). After a pass or close it becomes the default variant.

## Components

Header, Sheets, Breadcrumb, Button, Collapsible (`.task-block`), Alert (result blocks, error summary, load error),
score bar, Progress (thin, strip), radio and checkbox `.choice`, Toggle ("Отметить вопрос"), Toggle group (review
filter), review options, quiz navigator. Markup from `design/system/README.md` "Ordinary mode of the quiz step
(#525)", "Exam screen" and `components.html`.

## States

| State | What shows | Data |
|---|---|---|
| `question` | lesson 01, ordinary mode, question 1 of 6 right under the check title (no "Задание" block: the lesson has practice); under the header the quiz rules note, row V4: "После неудачной попытки квиз покажет только число верных ответов. Верные ответы и пояснения квиз покажет после прохождения или после последней попытки. Если все попытки будут неудачными, квиз закроется и урок уже не будет пройден." (gone from question 2 on); "Далее" outline, to the practice step | attempt 1 of 3, no answers; lesson "Не начат", module "0 из 6 уроков" |
| `failed` | question 6 with the failed result block above the card: "Верно 4 из 6. Нужно 5.", the two lines and "Пройти заново" (default); "Отправить ответы" secondary; below 80rem `.step-end-nav` "Далее" (outline) after the card | attempt 2 of 3, the attempt-1 answers kept; lesson "В процессе" |
| `review` | "Квиз пройден", "Верно 5 из 6. Нужно 5.", "Ниже верные ответы и пояснения." (no lesson line: the lesson stays "В процессе"); the filter "Неверные: 1" / "Все вопросы: 6" and the review cards; "Далее" default, to the practice step, also after the review list below 80rem; rail "Квиз, пройден" | quiz passed, lesson "В процессе", module "0 из 6 уроков"; the quiz header hidden |
| `exam` | mock exam A (a quiz-only lesson) on the exam screen, question 1 under the open "Задание" block, strip, navigator stacked; under the header the quiz rules note, row V2: "Если квиз закроется, урок уже не будет пройден." (on question 1's view only, like the "Задание" block) | attempt 1 of 3, no answers |
| `load-error` | lesson 01: the check title and Alert "Не удалось загрузить квиз" with "Повторить" | quiz unreadable; header hidden |

Notes-only cases:
- "Задание" on an ordinary quiz-only lesson (A525-17): the open block above question 1's view of the ordinary card, as
  `exam` draws it above the exam screen; the same block stays in `load-error` of such a lesson, above the check title.
- Passed with the lesson passed (a quiz-only lesson, or the quiz as the last open check): the result block adds the
  line "Урок пройден" (quiz.md "Lesson outcome after a send").
- Blocked send (ordinary): on question Q the error summary "Ответьте на все вопросы: осталось U" with one entry per
  unanswered question sits above the options and takes focus; entries open their question and focus its first
  option; answering removes entries silently; focus never falls to `body` (drawn: send on question 8 with gaps).
- Exam blocked send: the error summary replaces "Без ответа" in the pre-send summary and takes focus, its top below
  the sticky strip (drawn).
- Sending: "Отправить ответы" busy, options and "Предыдущий вопрос" and "Пройти заново" `aria-disabled`, in the Tab
  order (quiz.md "Ordinary mode (#525)").
- Send error "Ответы не отправлены. Попробуйте снова."; refusal "Ответы не приняты: квиз изменился в другой
  вкладке." (result block with no "Пройти заново"); closing failure: review as in `review` with "не пройдено" (quiz.md
  F15.5); session expired: F2, answers restored. The closing failure's review ends with `.step-end-nav` as `review`.
- Quiz notice (third live container in "Уведомления") only while the user menu or a Sheet was focused at the answer.
- Idle warning and idle stop line with "Открыть практику" as on `lesson-theory` (only for a lesson with a practice
  step; set the text, then move focus if it was in the warning; the line goes when the environment runs again and a
  new warning replaces it).
- From ADR-0015 the gated "Далее" (A525-4): `role="link"`, `tabindex="0"`, `aria-disabled="true"`, reason "Практика
  откроется, когда квиз будет пройден или закрыт" under it; after a passing send it opens at once, focus staying on
  the result block. Its reason is ADR-0015 item 9's practice clause, so the quiz rules note never states it (`quiz.md`
  "Quiz rules note").
- Quiz rules note by lesson shape: `quiz.md` "Quiz rules note", rows V0-V6, the first row that matches. Drawn: V4
  (`question`) and V2 (`exam`); V0 is every state with no note (`failed`, `review`, `load-error`, any question but 1).
  Not drawn:
  - V1, limit unknown: with a practice step "После неудачной попытки квиз покажет только число верных ответов. Верные
    ответы и пояснения квиз покажет после прохождения."; with none, no note.
  - V3, no practice step and the lesson `completed` or its check state unreadable: no note.
  - V5, practice step and the lesson `completed`: N1, N2 and "Если все попытки будут неудачными, квиз закроется."
  - V6, practice step and the check state unreadable on this page: the same three sentences as V5.
  - V2 in ordinary mode (an ordinary quiz-only lesson): "Если квиз закроется, урок уже не будет пройден." under the
    header, below the open "Задание" block, as `exam` draws it.
- The "Задание" block folded; dark scheme; the Sheets open.

## Interactions and keyboard

- Arrival by a step change focuses the h1, also when the link opens the step already shown (the current "Квиз" in
  the rail and the Sheet; in `failed` also the lesson crumb and lesson 01's row). "Пройти квиз" in the practice
  step's Проверки and "Открыть квиз" of the gated practice step are step changes too.
- "Следующий вопрос" and "Предыдущий вопрос" show the next or previous question and move focus to its h3 "Вопрос I из
  Q". "Пройти заново" opens question 1 with the answers kept and focuses its h3. Enter never sends or moves.
- After a send the result block (`role="group"`, `tabindex="-1"`) takes focus.
- Exam: the navigator is one Tab stop with arrow-key roving; "К отправке" opens the summary and focuses "Перед
  отправкой"; a focused target is never left under the sticky strip (`scroll-margin-top` by the system,
  `--quiz-strip-clearance`). The "Задание" block sits above `.quiz-main`, so the strip never covers it.
- Review filter: a radio-style toggle group, one Tab stop, arrows move.
- "Повторить" (`load-error`) reloads and focuses the check-title h2.

## Copy

| Element | Text |
|---|---|
| h1 | Квиз: <lesson title> |
| block trigger | Задание |
| check title h2 | Квиз: effort, поверхности и локальные модели; Квиз: пробный экзамен A |
| header | Нужно 5 из 6; Нужно 27 из 35; Попытка 1 из 3; Попытка 2 из 3 |
| quiz rules note | После неудачной попытки квиз покажет только число верных ответов. (N1) / Верные ответы и пояснения квиз покажет после прохождения или после последней попытки. (N2) / Если все попытки будут неудачными, квиз закроется и урок уже не будет пройден. (N3) / Если квиз закроется, урок уже не будет пройден. (N4); notes only: Верные ответы и пояснения квиз покажет после прохождения. (N2u) / Если все попытки будут неудачными, квиз закроется. (N3c) |
| question heading | Вопрос 1 из 6 |
| multiple | Засчитывается только точный набор ответов; Выберите все верные. Выбрано 0 |
| footer | Предыдущий вопрос; Следующий вопрос; Отправить ответы |
| failed | Верно 4 из 6. Нужно 5. / Ответы остались выбранными. Какие из них неверны, квиз покажет после прохождения или после последней попытки. / Измените ответы перед новой отправкой: те же ответы потратят ещё одну попытку. |
| retry | Пройти заново |
| passed | Квиз пройден / Верно 5 из 6. Нужно 5. / Ниже верные ответы и пояснения.; lesson line (notes): Урок пройден |
| review filter | Неверные: 1; Все вопросы: 6 |
| review | Верно; Неверно; Ваш ответ; Верный ответ; Пояснение; Ответ и пояснение |
| error summary | Ответьте на все вопросы: осталось U; Вопрос N из Q: выберите ответ / выберите хотя бы один вариант |
| exam | Отвечено 0 из 35; Отметить вопрос; К отправке; Перед отправкой; Без ответа: N; Отмечены: N; Все вопросы отвечены.; Вопросы; Отвечен; Без ответа; Отмечен |
| load error | Не удалось загрузить квиз; Повторить |
| rail, step header, step end | Далее; Уроки модуля; 0 из 6 уроков; 0 из 2 уроков |

## Accessibility notes

- Headings: h1 step; h2 "Задание" (block trigger) then h2 check title; h3 per question, h3 inside the task body; no
  heading nests under the wrong h2.
- Prompts and options carry the quiz's language: the lesson 01 quiz is Russian (no `lang`), the mock exam's items
  `lang="en"`.
- The thin bar and the strip bar are `aria-hidden`: the text says the numbers.
- Reading order after a step change on question 1's view of attempt 1: h1, ("Задание"), h2 check title, the quiz
  header, the quiz rules note, "Вопрос 1 из Q". The note is static text read in order: not a live region and not in
  any `aria-describedby`, because it changes only with the view. It adds nothing focusable; "Следующий вопрос" hides
  it and moves focus to the new h3 as before.
- Choice groups: `radiogroup` or `group`, labelled by the question h3, described by prompt, note and pick line.
- Targets: options are full-width cards; navigator buttons and rail links at least 24 px.
- 2.4.11: only the exam strip is sticky; every focus move keeps the target's top below it.
- One primary per view: "Следующий вопрос" / "Отправить ответы" / "Пройти заново"; "Далее" default only after a pass.

## Acceptance checks

- AC1 On a lesson with no practice step the open "Задание" block sits between the h1 and the check-title h2, on
  question 1's view only, and the text "Задание" shows once (drawn in `exam`); on a lesson with practice there is no
  block (`question`).
- AC2 Ordinary mode shows one question; "Следующий вопрос" focuses the next h3; "Предыдущий вопрос" is absent on
  question 1.
- AC3 Sending with gaps shows the error summary above the options on question Q and focuses it.
- AC4 A failed send shows the result block on question Q with "Пройти заново" default and "Отправить ответы"
  secondary; "Пройти заново" opens question 1 with answers kept.
- AC5 A pass shows the review, "Неверные" selected, and the rail's "Далее" turns default; on a lesson with practice
  it opens the practice step of the same lesson.
- AC6 A quiz above 12 questions uses the exam screen with the navigator stacked under the question at every width.
- AC7 While the quiz is open the rail's "Далее" is outline.
- AC8 `load-error` keeps the check title (and the "Задание" block on a lesson with no practice step); "Повторить"
  focuses the check title.
- AC9 A step change to this page, including one to the step already shown, focuses the h1.
- AC10 Below 80rem a second "Далее", equal to the header's in href and variant, ends `main` after the result block or
  the review list; it is absent while a question with no result block is shown and from 80rem.
- AC11 On attempt 1 the quiz rules note shows on question 1's view only, right under the quiz header, with the
  sentences of the lesson's row in `quiz.md` "Quiz rules note" (V4 in `question`, V2 in `exam`). It is hidden on
  question 2 and later, in `failed` (also on question 1 after "Пройти заново"), `review` and `load-error`.

## Open questions

None.
