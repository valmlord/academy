# Lesson quiz step: acceptance notes

From #764. Normative: `design/flows/reference-structure.md` (cited as A764-n), F35 and `design/flows/quiz.md` "Ordinary
mode (#525)". These notes add only what the page needs on top. Replaces the #525 notes of this page.

Ordinary mode follows Stepan's decision of 2026-12-24, "as on the reference": each answer is checked at once, attempts are
unlimited, "Далее" and "Пройти заново" always work, a passed quiz stays passed. After a wrong answer
only "Неверно" shows, and its key and explanation come with a pass (ADR-0015 item 6 as amended by #782). Exam mode
(more than 12 questions) is unchanged.

## Route

`/courses/<course>/lessons/<lesson>/quiz`, signed in only. `<title>` equals the h1 "Квиз: <lesson title>".

## Prototype

`design/pages/lesson-quiz/prototype.html`, states by `#state-<name>`. The questions can be answered, and the
result is counted from the answers given.

Sample data: `ai-for-developers` module 00, lesson 02 (theory, quiz, practice), its quiz of 5 questions without product
names, K = 4. `exam`: `seven-twenty` 09/01, mock exam A, 35 questions in English, K = 27, no practice step.

Prototype limits, besides `?arrive=step` as in `lesson-theory`:
- **The fake data holds the answers and explanations, also those of unchecked questions, because there is no server.
  The app must not have them in the browser**: not in the markup, the page data or a response, until that question is
  checked, and for a wrong answer until a pass (A764-17, "What the pages need from the API and data").
- The quiz mark of the module dialog changes with "Показать результат"; in the app when the last answer is checked.
- Answers are lost on reload; the app restores them (`quiz.md` "Return").
- The dialog "Теория" holds the first sections of the text; the app shows all of it. "Открыть страницу теории"
  opens lesson-theory, which draws lesson 02, also from `exam`.
- Lesson 02 counts as started in every ordinary state, so its title in the module dialog opens this page, after a pass
  the practice. The other titles: as in `lesson-theory`; mock exams A and B are not started, so theory.
- A complete exam send stays on the summary: the exam's result and review are drawn in `design/pages/lesson`.

## Flows

| Step | Element (`data-step`) |
|---|---|
| F35.1 | `.step-header` |
| F35.2, F35.3 | the question; its button "Проверить", later "Следующий вопрос" |
| F35.4 | the failed result; the action is "Пройти заново" in the rail |
| F35.5, F35.6 | the passed result; the rail's "Далее" |
| F15.2, F15.3 | the exam's question card; its summary before the send |
| F30.1, F30.3 to F30.5 | header, "Меню", "Главная" in the Sheet, theme toggle |

## Status

Status: ready

## Purpose

Answer one question at a time and learn at once whether it is right.

## Layout and breakpoints

- Regions of `main`, in order: the module title, h1, "Вопрос I из Q" with its bar, the hint line, the question,
  the options as plain rows, "Проверить" left under them, then "Пояснение" after a right answer.
  The question stands on the page, not in a card. A quiz-only lesson also has "Задание" before the question (A525-17).
- The next action never moves: "Проверить" becomes "Верно. Следующий вопрос" in the same place.
- Rail, in order (A764-2): "Далее", "Навигация по модулю" with "Квиз", "Завершено", "Пройти заново", "Теория".
- Frame, column, rail and breakpoints as `lesson-theory`. Below 80rem `.step-end-nav` repeats "Далее" after a result
  or the review, never under a question.

## Components

`design/system/components.html` "Composition: quiz step page (#764)", "Theory dialog (#764)", "Module dialog (#764)" and
"Composition: quiz review"; in `exam` the exam screen (`design/system/README.md`).

## States

| State | What shows |
|---|---|
| `question` | question 1 of 5, nothing chosen; "Проверить" disabled |
| `right` | the chosen option marked right, "Верно. Следующий вопрос", "Пояснение" |
| `wrong` | the chosen option marked wrong, "Неверно. Следующий вопрос"; no key, no explanation, no hint which is right. A question with several right options (2 and 4 here, reached by answering): no option marked |
| `attempt-failed` | a finished attempt below K: the score and K, nothing about single questions |
| `passed` | the result and the review, wrong questions first |
| `exam` | mock exam A on the exam screen under the open "Задание" |
| `theory-open` | the dialog "Теория" over question 1 |

In every ordinary state "Далее" is the open filled link to the practice, and "Пройти заново" is active.

Notes only: "Проверяем..."; answer not sent or refused; session expired; a return to an open attempt (all in `quiz.md`
"Ordinary mode (#525)"); quiz not loaded (F35, "Не удалось загрузить квиз" with "Повторить" in place of the question);
its title is an h2 under the h1, `class="alert-title text-sm"`, `tabindex="-1"`, and takes focus when "Повторить" fails
again; progress not read; the idle warning, also inside the theory dialog (A764-5); "Урок пройден" when the pass completes the
lesson; dark scheme.

Two failures `quiz.md` does not name, notes only as well. Each message is announced once and goes with the next press:
- "Пройти заново" failed: "Квиз не начат заново. Попробуйте снова." right under that button in the rail. The question
  with its choice, or the result, stays as it was; focus stays on the button; a second press tries again.
- An answer refused because the quiz itself changed (a new version of its questions, not a check in another tab): "Ответ
  не принят: квиз изменился." The page loads question 1 of the new version, nothing chosen; the message stands right
  above its "Проверить", focus is on that button. The old choice is not kept, because its question may be gone.

**`exam`.** Carried over from #525 with the new frame and rail. Its rules did not change: `quiz.md` F15.2 to F15.5,
"Views and navigation (#517)", "Review list (#517)", `frame-and-steps.md` A525-6 and A525-17, and AC1, AC6 and AC11 of
this page's notes at commit 7752f06c. New: "Пройти заново" is in the rail, disabled with its
reason until the answers are sent (A764-17).

## Interactions and keyboard

- Verdict, focus and announcement: `quiz.md` "Ordinary mode (#525)". Enter in a group sends nothing.
- "Пройти заново" shows question 1 with nothing chosen and focuses its heading, at any moment: before the first check,
  in the middle of an attempt, after a failed one and after a pass. No confirmation.
- The review switch "Показать" is one Tab stop: arrow keys move focus only, Enter or Space selects, and the list always
  shows the checked choice.
- "Теория" opens the dialog with focus on its heading; Tab reaches the link, then the text; Esc returns to the row
  (A764-5). The chosen answer and the question stay as they were.

## Copy

| Element | Text |
|---|---|
| h1 | Квиз: <lesson title> |
| question | Вопрос 1 из 5; Вопрос с одним верным ответом; Вопрос с несколькими верными ответами, засчитывается точный набор |
| button | Проверить; Проверяем...; Верно. Следующий вопрос; Неверно. Следующий вопрос; Верно. Показать результат; Неверно. Показать результат; after a right answer: Пояснение |
| failed | Верно 3 из 5. Нужно 4.; В новой попытке будут все вопросы. |
| passed | Квиз пройден. Верно 4 из 5. Нужно 4.; Ниже верные ответы и пояснения. |
| review | Неверные: 1; Все вопросы: 5; Верно; Неверно; Ваш ответ; Верный ответ; Ответ и пояснение; Пояснение |
| rail | Далее; Навигация по модулю; Квиз; Завершено; 1 / 6; Пройти заново; Теория; Освежить, если забылось |
| failures (notes only) | Квиз не начат заново. Попробуйте снова.; Ответ не принят: квиз изменился. |
| theory dialog | Теория: <lesson title>; Открыть страницу теории; Закрыть |
| exam | Доступно после отправки ответов; Задание; Нужно 27 из 35; Если квиз закроется, урок уже не будет пройден.; Отвечено 0 из 35; Отметить вопрос; Предыдущий вопрос; Следующий вопрос; К отправке; Перед отправкой; Отправить ответы; Ответьте на все вопросы: осталось 35; Без ответа: 35; Отмечены: 0; Все вопросы отвечены.; Вопросы; Отвечен; Без ответа; Отмечен |
| header, Sheet, module dialog | as `lesson-theory` |

## Accessibility notes

- h1, then h2 "Вопрос I из Q" or the result; "Пояснение" and the review's questions are h3.
- Right and wrong are never colour alone: an icon, hidden words ", верно" or ", неверно", and the button's own text. After a
  wrong answer to a question with several right options no option is marked; the button's text and the announcement say
  it.
- Option rows are at least 24 px tall and 26 px apart. The question's bar is hidden: the heading says both numbers.
- The exam's items carry `lang="en"`.

## Acceptance checks

- AC1 `main` holds, in this order: module title, h1, on a quiz-only lesson "Задание", "Вопрос I из Q" with its bar,
  hint line, question, options, "Проверить". The page adds no rules line of its own between the h1 and the question.
  The main action is right under the options.
- AC2 The rail's order is "Далее", "Навигация по модулю", "Завершено", "Пройти заново", "Теория".
- AC3 "Проверить" is `aria-disabled` until an option is chosen. A press shows right or wrong for that question at once,
  locks its options, keeps focus on the button and announces "Верно" or "Неверно" once. After a right answer every
  chosen option is marked right; after a wrong answer to a question with one right option the chosen one is marked
  wrong; after a wrong answer to a question with several right options no option has a mark, an icon or hidden words.
- AC4 After a wrong answer neither the page nor any response holds the key or the explanation, until the quiz is
  passed. Before a question is checked they are not in the browser either.
- AC5 "Следующий вопрос" is the same button in the same place; it focuses the next question's heading. There is no
  "Предыдущий вопрос" and no send of the whole quiz in a quiz of at most 12 questions.
- AC6 After question Q the result replaces the question and takes focus. The page itself names K only there.
  Allowed before it: on a quiz-only lesson the block "Задание" names K before the first answer, because `task.md` must
  state it (ADR-0001 item 6, `pnpm content:validate`). Below K the result shows the score only.
- AC7 "Пройти заново" is active in every ordinary state and opens question 1 with nothing chosen, its heading focused. After
  a pass the quiz stays passed, also when the new attempt fails.
- AC8 `passed` shows the review with the wrong questions first.
- AC9 "Далее" is an enabled filled link to the practice in every ordinary state, before any answer too, in the rail and in
  the step end. No text of an ordinary quiz counts or limits attempts.
- AC10 "Теория" opens the text over the page with no navigation; Esc returns focus to the row, the answer kept.
- AC11 A quiz above 12 questions keeps the exam screen and its rules ("`exam`" above).
- AC12 No horizontal scroll at 320, 375, 768, 1024, 1280 and 1440, in both themes.

## Open questions

For Stepan, in `reference-structure.md`: the row on "Теория" in "Deviations from the reference", where the two sources
disagree; it is drawn in place.
