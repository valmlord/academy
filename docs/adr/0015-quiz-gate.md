# ADR-0015: The quiz as a gate between theory and practice

- Status: Accepted (2026-12-22)
- Date: 2026-12-05
- Issue: #224
- Amended: 2026-12-24, #782 (Context's rates and items 1, 2, 3, 5, 6, 7, 9 and 10: no gate; ordinary quizzes checked per question, no limit), accepted 2026-12-24

## Context
A lesson is to run in steps: theory first, then a quiz that must be finished to open the practice step with the
task, the workspace and the checks (#224; the page design is #225). Until now the quiz is one of the lesson's
checks on a tabbed page (`design/flows/quiz.md`, decision P1).

Rules in force that a gate touches:
- ADR-0001 item 8: a quiz check's limit is at most 3 at every status. In a `ready` lesson every quiz check
  declares limit. The check accepts at most `limit` counted failed results, and the result that reaches it closes
  the check as not passed.
- #36 built the quiz that `design/flows/quiz.md` specifies, as a counted check in its own tab, not yet a gate:
  before the first pass an attempt shows the score only (F15.4); the key and the explanations appear after the
  pass or the closing failure (F15.5).
- ADR-0007, as amended by #101 (Proposed): a quiz check is counted once its kind is in `SHIPPED_CHECK_KINDS`
  (rule 1, from #36); a closure is final and nothing reopens it (rule 6); a lesson never becomes `completed` while
  a counted check is closed, and it is `not-passed` when no counted check is open and at least one is closed
  (rule 4); a quiz send is not a run and creates its own attempt outside `composeRun` (rule 5 as amended by #36,
  Proposed).
- ADR-0001 item 6: the pass threshold is K of Q, K = `requiredCorrect(passScore, Q)`.

So a gate that opened only on a pass would lock a learner out of practice for good after the third failure.

What the gate defends against: the platform has one learner, who is also its operator (ADR-0008), and the course,
`task.md` and every quiz file with its key and explanations included, is in a public repository, which ADR-0009
already accepts for grader metadata. The gate and the rates below are about what the product lets a learner do,
not about reading the course files, which are public.

The cap of 3 rests on a private learner analysis (#15). Its model: a learner who knows nothing; 4 options per
question; a `single` key of 1 option and a `multiple` key of 2 or 3, so a guesser who knows that picks among 4 and
10 sets; exact-set scoring; a fixed question set and option order; score-only feedback between sends. Its bar: a
random-guess pass below 1% per scored send, with the rate over the cap recorded. The rates for the quiz shapes in
the ai-for-developers course, recomputed from that model (p per send = P(at least K of the questions guessed right)
for one random guess; over 3 independent guesses = 1 - (1 - p)^3, three random-guess sends that ignore the scores
shown):

| Questions (single + multiple), K | Quizzes | Per send | Over 3 independent guesses |
|---|---|---|---|
| 6 (4 + 2), 5 | 14 | 0.12% | 0.36% |
| 5 (3 + 2), 4 | 2 | 0.44% | 1.31% |
| 8 (6 + 2), 6 | 1 | 0.14% | 0.42% |
| 6 (5 + 1), 5 | 1 | 0.24% | 0.73% |

The first three rows are that analysis's figures; the last is new (module 05 lesson 01 has one multiple question).
A guesser who adapts each send to the score shown does somewhat better: a simulation in a private learner
analysis (#15) measured up to about 1.5% over 3 sends. The bar is per random-guess send, so it still holds.

The second course, seven-twenty, added after that analysis, has 34 quizzes in eight shapes, from 6 questions with
K 5 to 35 with K 27, all in the key format. The highest per-send random-guess rate among them is 0.14% (8
questions, 6 + 2, K 6), 0.42% over 3 independent guesses, so every one is under the bar.

Two quizzes of the first row (module 03 lessons 04 and 05) each had one `multiple` question whose key was a single
option, outside the model's format; #353 rewrote both to the format. Before that fix, a guesser who knew that the
key was one option had 1 chance in 4 on that question, as on a `single` question, so those two quizzes had the
last row's shape at worst: 0.24% per send, 0.73% over 3 independent guesses. Every quiz in both courses stays under
the per-send bar. Item 8 makes the format a rule; #354 adds its check to `pnpm content:validate`. Until it merges
nothing checks the format.

The same analysis shows why the feedback is score-only: if a failed send marked which questions are wrong, a
guesser who keeps the answers marked right and tries an untried option set on each wrong question would pass the
first row within 3 sends with probability 19.93%.

## Decision
1. **Steps.** A lesson shows up to three steps, in this order, derived from its content and never from its
   `type`: Theory always; Quiz when the lesson has a counted `quiz` check (ADR-0007 #101 rule 1); Practice when the
   lesson has a `workspace` or a check of any other kind. A lesson with a quiz and no practice ends with the quiz,
   which then gates nothing; a lesson with no quiz has no gate. The page layout, navigation between steps and when
   the environment starts are #225's.
2. **The gate.** When a lesson has both a Quiz and a Practice step, Practice is unlocked for a learner when any of
   these holds, and locked otherwise:
   (a) the quiz check has passed (its first counted passed result, ADR-0007 #101 rule 2);
   (b) the quiz check is closed (rule 6);
   (c) the learner's `lesson_progress.status` for the lesson is `completed`;
   (d) the learner has an attempt in the lesson whose `included_check_kinds` holds a kind other than `quiz`.
   Every path that writes an attempt including a check of another kind is a practice entry and is refused
   while Practice is locked (item 3); a quiz send writes only the quiz kind (item 3). So (d) cannot be reached
   from the locked side.
   The state is derived from these stored facts on every read and is never stored. For unchanged lesson content
   each of (a)-(d) only ever turns true, so a read that is slightly stale can refuse once more but never unlock
   wrongly. A change of content (a quiz check added, or its id renamed, which restarts its counter under rule 6)
   can lock Practice again for a learner without (c) or (d); that learner is at most the check's `limit` counted
   sends from unlocking it.
3. **Enforcement.** While Practice is locked the server refuses every entry into it, not only the page: the lesson
   page does not render `task.md` or the check controls; a check run start creates no attempt and is refused with
   the reason `practice-locked`, distinct from an empty run (ADR-0007 #101 rule 5); no terminal ticket is minted
   (ADR-0011 item 3); any other path that writes an attempt with a check other than the quiz (a submission path a
   later check kind may get) is refused the same way; the editor is neither started nor reached (ADR-0012 items 5
   and 6: its credential is neither minted nor renewed). Starting the lesson environment is allowed while locked
   (ADR-0010; #225 decides when), because a running container offers the learner nothing without a terminal or an
   editor.
   A quiz send is its own path, not the check run start: it is never refused as `practice-locked`, and the
   attempt it writes includes the quiz check alone, one record per answered send (`design/flows/quiz.md`
   "Requirements for #36" item 11). A practice run never includes the quiz check (`design/flows/checks.md` "Run
   composition"). ADR-0007 rule 5 as amended by #36 says so: a quiz send is not a run, and a quiz check is never
   in one.
4. **What passes the quiz** is unchanged: every question scored as an exact set, no partial credit, the pass at
   K of Q with K from `requiredCorrect` (ADR-0001 item 6). The gate uses this pass, not "every question correct".
5. **Attempts.** A quiz check's limit is at most 3 at every status. In a ready lesson every quiz check declares
   limit. The counter and what is never counted are ADR-0001 item 8's; closure is ADR-0007 rule 6's and is
   final. The closing failure unlocks Practice together with the review (item 6). No waiting time between sends;
   no send after a pass (`design/flows/quiz.md` P5) or after closure.
6. **Feedback.** Before the pass or the closure a send shows the total only (correct count C, Q and K): no
   per-question verdict, no key, no explanation, and the mentor does not say which question is wrong. After the
   pass or the closing failure the learner sees the verdict of every question, the key and the explanations
   (`design/flows/quiz.md` F15.4, F15.5).
7. **Counted check and lesson outcome.** The quiz stays a counted check. ADR-0007 #101 rules 1, 4 and 6 apply
   unchanged: a closed quiz keeps the lesson from ever becoming `completed`, and the lesson ends `not-passed` once
   no counted check is open, whatever the practice checks do. The gate adds no status, table or column. A path
   that lets a learner pass after a closure (a mentor re-assessment on unseen questions) is not decided here; it
   needs an ADR-0007 change (#37).
8. **One quiz per lesson, and the key format the rates assume.** A lesson has at most one `quiz` check, because
   the gate is defined over the lesson's quiz. In a `ready` lesson every question of the quiz file has 4 options,
   a `single` key of exactly 1 option and a `multiple` key of 2 or 3 options, because every rate in Context is
   computed for that format. `pnpm content:validate` checks the one-quiz rule in every lesson since #36 (ADR-0001
   item 6); #354 adds the key-format check and names it in ADR-0001 item 6, as ADR-0001 item 7 requires of a
   format change; until it merges nothing checks the format.
9. **What the learner is told.** Before the first send the Quiz step states, from the server's values: K of Q,
   the limit, that a failed send shows only the total, that the pass or the last failure opens the answers and the
   practice, and that a closed quiz leaves the lesson not passed. The `task.md` threshold and attempt sentences
   that ADR-0001 items 6 and 8 require stay as they are; a `theory.md` or `task.md` text that puts the quiz after
   the practice is rewritten (Consequences).
10. **Changing these rules.** A change of the limit, the feedback or the pass rule of the quiz is a change of
    this ADR and needs the rates above recomputed for the new inputs: options per question and the key format,
    Q and K, the feedback shown between sends, and the number of scored sends. Bug-hunt limits stay in ADR-0001
    item 8 and are not changed by this ADR.

## Alternatives considered
- **Unlimited sends, wrong questions marked after each, explanations after the pass.** A learner who knows
  nothing, keeps the answers marked right and tries an untried option set on each wrong question passes the
  6-question quiz (4 + 2) within 3 sends with probability 19.93%, and is certain to pass by send 10; the quiz
  then measures nothing. Rejected.
- **Unlimited sends, score only.** Changing one answer at a time and watching the total identifies every answer:
  in the same quiz a pass is certain within at most 32 sends with no knowledge. Rejected.
- **The limit of 3, and a mentor review unlocks Practice after closure.** Keeps the rates, but every closed quiz
  then waits on the mentor (#37, not built), and a mentor failure locks the learner out. The review stays offered
  after closure; it does not hold the step. Rejected.
- **A question pool, a fresh draw per send, unlimited sends.** Pure guessing still passes, after 826 sends on
  average in the 6-question quiz (4 + 2), and surely in the long run; a pool small enough to write repeats
  questions across draws, which the analysis does not cover; it needs two to three times the questions in every
  quiz, and the existing reserve questions are kept unseen for a re-assessment after closure. Rejected.
- **An advisory gate** (Practice opens anyway, with a notice). Not a gate. Rejected.
- **Every question correct to pass.** Lowers the per-send random-guess rate in the same quiz to 0.0039%, 1 in
  25600 (0.0117%, 1 in 8534, over 3 independent guesses), but the per-send rate at K is already under the 1% bar,
  and one slip then fails an honest learner, who reaches closure and a lesson that cannot be completed more
  often. It also changes K in every quiz lesson. Rejected.
- **A waiting time between sends.** Changes how fast, not how many sends; no rate changes. Rejected.
- **A gate that is not a counted check.** The lesson outcome would then mean "practice done", and the quiz result
  would show only in the attempt history. Rejected for a weaker measurement; it is the alternative if a lesson
  that cannot be completed after a closed quiz proves too harsh.
- **A stored gate state** (a column or a status). Duplicates what ADR-0007 rules 2 and 6 derive, needs a
  migration and can drift from the check. Rejected.

## Consequences
- Each rate in Context still holds as computed, for the guessing strategy it names: the gate changes none of the
  model's inputs. The per-send random-guess rate of every quiz in both courses, the two that had a question
  outside the key format until #353 included, stays under the bar (Context).
- No learner is locked out for good: Practice unlocks after at most `limit` counted sends, and the gate never
  depends on the mentor or on any service but the web server and its database.
- A learner can reach Practice by failing the quiz on purpose. It is never hidden: the quiz stays closed and the
  lesson ends `not-passed`. The same holds for an honest learner who fails three times and then passes the
  practice.
- A quiz added to a lesson, or a renamed quiz check id, can lock Practice again for a learner who has not run the
  practice yet. Content must not rename the quiz check of a `ready` lesson; nothing checks this, the content
  review does.
- Work that follows, each item in its own issue. Done: #353 (the two `multiple` keys rewritten to the format of
  item 8), #36 (the quiz counted, never in a run, at most one quiz check per lesson). Open: #354 (the key-format
  rule, named in ADR-0001 item 6, and a quiz limit rule separate from bug-hunt's, item 5); #225 (the steps and the
  Quiz step text of item 9); #528 (items 2, 3 and 9 on the server); #355 (the course's `theory.md` and `task.md`
  texts that place the quiz after the practice: the steps that say to take the quiz, the time budgets that list it
  after the practice, the theory lines).
- `design/flows/quiz.md` P1 (the quiz as a tab) is superseded by #225; P2, P3 and P5 stand.

## Amended by #782, 2026-12-24

Accepted by Stepan on 2026-12-24. Two product decisions: each answer is checked right after its question ("Да, сразу"); "Далее"
is always open and attempts are unlimited (asked "Менять правила квиза: Далее всегда открыта, попытки без ограничений?",
he answered "Да, как там"). The rest of this amendment was accepted the same day (asked "Принять поправки к ADR-0015, 0001, 0007, 0008, 0009 и 0012 для нового квиза?",
he answered "Принимаю"). The text above stays; where the two differ, the text here wins.

An "ordinary" quiz has at most 12 questions, an "exam" more (`apps/web/lib/quiz/mode.ts`). The server applies the mode.

- Item 1: "which then gates nothing; a lesson with no quiz has no gate" no longer applies: no lesson has a gate.
- Items 2 and 3 are withdrawn for both modes. Practice is open whatever the quiz state is; no page, check run start,
  terminal ticket or editor is refused because of a quiz. The reason `practice-locked` no longer exists. Still true from
  item 3: a quiz answer is not a run, and a practice run never includes the quiz check. "One record per answered send"
  holds for exams; an ordinary quiz writes one record per finished attempt (ADR-0007 as amended by #782).
- Item 4 stays for both modes.
- Item 5 holds for exams only, without "The closing failure unlocks Practice". An ordinary quiz takes any number of
  attempts, also after a pass, and never closes. A `check_closures` row of an ordinary quiz has no effect. Every quiz
  check in a `ready` lesson still declares `limit`, at most 3; for an ordinary quiz the value has no effect.
- Item 6 holds for exams only. In an ordinary quiz each question is checked on its own, in file order, and an answer is
  final for its attempt. After a right answer the learner sees the explanation. After a wrong answer the learner sees
  only that it is wrong, and in a question with several right options not which of the chosen ones is right; the key and
  the explanation come with a passed attempt. The score and K show after the last question. The key and explanation of an
  unchecked question are not sent to the browser.
- Item 7: "ADR-0007 #101 rules 1, 4 and 6 apply unchanged" holds with rule 6 as amended by #782. What it says of a
  closed quiz holds for exams only. "The gate adds no status, table or column" no longer applies: #782 adds
  `quiz_open_attempts` (ADR-0007). A lesson is still `completed` only when the quiz and every other counted check passed.
- Item 8 stays for both modes. Its reason "the gate is defined over the lesson's quiz" now reads "the quiz step shows
  the lesson's one quiz".
- Item 9 holds for exams only, without "and the practice". An ordinary quiz states no rules before its first question.
- Context and item 10: the rates of Context are computed for score-only feedback and 3 sends, so they hold for exams
  only, for the guessing strategy they name. For an ordinary quiz there is no bound. A learner who knows nothing passes a
  first attempt with at most the per-send rate of the first table and of the paragraph after it (0.44% for the worst
  shape there). A guesser who repeats the answers marked right and tries another option set on each wrong one has passed
  within 3 attempts with probability 19.93% (4 + 2 questions, K 5) to 38.62% (6 + 2, K 6), and has passed any quiz in the
  key format of item 8 by attempt 10, since a question has at most 10 possible answers. So a passed ordinary quiz shows
  persistence, not knowledge: it is self-check, and the practice checks measure skill. In a lesson with a quiz and no
  practice nothing else does.
- Alternatives: "Unlimited sends, wrong questions marked after each, explanations after the pass" is now the decision
  for ordinary quizzes, with explanations after a right answer added. It was rejected because "the quiz then measures
  nothing". That price remains; item 10 above states it.
- Consequences: the bullets on reaching Practice ("No learner is locked out for good", "A learner can reach Practice by
  failing", "A quiz added to a lesson ... can lock Practice again") no longer apply. Renaming the quiz check of a `ready`
  lesson still loses its pass, so content still must not do it. A quiz that grows from at most 12 questions to more
  needs a new check id, because its earlier failures would count against the exam's limit. "P2, P3 and P5 stand" holds
  for exams only.
- Residual: the `task.md` of every ordinary quiz lesson and nine `theory.md` files still state the old rules until
  #787 is merged.
