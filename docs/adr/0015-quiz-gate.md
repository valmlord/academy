# ADR-0015: The quiz as a gate between theory and practice

- Status: Proposed
- Date: 2026-12-05
- Issue: #224

## Context
A lesson is to run in steps: theory first, then a quiz that must be finished to open the practice step with the
task, the workspace and the checks (#224; the page design is #225). Until now the quiz is one of the lesson's
checks on a tabbed page (`design/flows/quiz.md`, decision P1).

Rules in force that a gate touches:
- ADR-0001 item 8: a quiz check's limit is at most 3 at every status. In a `ready` lesson every quiz check
  declares limit. The check accepts at most `limit` counted failed results, and the result that reaches it closes
  the check as not passed.
- `design/flows/quiz.md` specifies the quiz that #36 is to build (no quiz is shown today): before the first pass
  an attempt shows the score only (F15.4); the key and the explanations appear after the pass or the closing
  failure (F15.5).
- ADR-0007, as amended by #101 (Proposed): a quiz check is counted once its kind is in `SHIPPED_CHECK_KINDS`
  (rule 1, from #36); a closure is final and nothing reopens it (rule 6); a lesson never becomes `completed` while
  a counted check is closed, and it is `not-passed` when no counted check is open and at least one is closed
  (rule 4); a check run includes every counted check that is not closed, except a passed check that spends
  tokens (rule 5), so as written it would include a counted quiz.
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
the course, recomputed from that model (p per send = P(at least K of the questions guessed right) for one random
guess; over 3 independent guesses = 1 - (1 - p)^3, three random-guess sends that ignore the scores shown):

| Questions (single + multiple), K | Quizzes | Per send | Over 3 independent guesses |
|---|---|---|---|
| 6 (4 + 2), 5 | 14 | 0.12% | 0.36% |
| 5 (3 + 2), 4 | 2 | 0.44% | 1.31% |
| 8 (6 + 2), 6 | 1 | 0.14% | 0.42% |
| 6 (5 + 1), 5 | 1 | 0.24% | 0.73% |

The first three rows are that analysis's figures; the last is new (module 05 lesson 01 has one multiple question).
A guesser who adapts each send to the score shown does somewhat better: a simulation in a private learner
analysis (#15) measured up to about 1.5% over 3 sends. The bar is per random-guess send, so it still holds.

Two quizzes of the first row (module 03 lessons 04 and 05) each have one `multiple` question whose key is a single
option, outside the model's format. A guesser who goes by the format never picks that key, so for that guesser
these two quizzes are harder to pass than the row says. A guesser who knows that this question's key is one option
has 1 chance in 4 on it, as on a `single` question, so the quiz then has the last row's shape: 0.24% per send,
0.73% over 3 independent guesses. Either way every quiz in the course stays under the per-send bar. Item 8 makes
the format a rule; a follow-up issue adds its check to `pnpm content:validate`, after those two questions are
rewritten to follow it. Until then nothing checks the format.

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
   composition"). This needs ADR-0007 rule 5's composition to exclude the quiz check, which rule 5 as written
   does not: without that change a practice run would include a counted, not-closed quiz, and its missing quiz
   result would count as a failed one (ADR-0007 rule 2).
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
   computed for that format. A follow-up issue adds both checks to `pnpm content:validate` and amends ADR-0001
   item 6 to name them, as ADR-0001 item 7 requires of a format change; until it merges nothing checks them.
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
  model's inputs. The per-send random-guess rate of every quiz in the course, the two with a question outside the
  key format included, stays under the bar (Context).
- No learner is locked out for good: Practice unlocks after at most `limit` counted sends, and the gate never
  depends on the mentor or on any service but the web server and its database.
- A learner can reach Practice by failing the quiz on purpose. It is never hidden: the quiz stays closed and the
  lesson ends `not-passed`. The same holds for an honest learner who fails three times and then passes the
  practice.
- A quiz added to a lesson, or a renamed quiz check id, can lock Practice again for a learner who has not run the
  practice yet. Content must not rename the quiz check of a `ready` lesson; nothing checks this, the content
  review does.
- Work that follows (Proposed until Stepan accepts; each item lands in its own issue): the two `multiple`
  questions with a one-option key are rewritten to the format of item 8; then the lesson schema gets the one-quiz
  rule and the key-format rule (item 8) and a quiz limit rule separate from bug-hunt's (item 5), with the course
  already compliant, and ADR-0001 item 6 is amended to name the new checks, as ADR-0001 item 7 requires;
  ADR-0007 rule 5 is amended so that a check run never includes the quiz check (item 3); #36 implements items 2,
  3, 5 and 6 on the server; #225 designs the steps and the Quiz step text of item 9; the course's `theory.md`
  and `task.md` texts that place the quiz after the practice (the steps that say to take the quiz, the time
  budgets that list it after the practice, the theory lines) are rewritten.
- `design/flows/quiz.md` P1 (the quiz as a tab) is superseded by #225; P2, P3 and P5 stand.
