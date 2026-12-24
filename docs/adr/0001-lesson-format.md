# ADR-0001: Lesson format as the contract between the teams

- Status: Proposed
- Date: 2026-10-27
- Issue: (bootstrap)
- Amended: 2026-11-04, #68 (Decision 8: per-check attempt limits and mentor threshold; Decision 6:
  unknown check keys); 2026-11-21, #135 (Decision 6: the quiz threshold in task.md); 2026-11-24,
  #239 (Decision 2: several courses and the course id; Decision 6: id uniqueness per course);
  2026-12-01, #199 (Decision 9: command checks at run time, with a note on Decision 5; no format
  change); 2026-12-05, #224 (Decision 8: the quiz limit rule moves to ADR-0015, accepted 2026-12-22,
  with the same values; no format change); 2026-12-17, #36 (Decision 6: quiz file shape); 2026-12-22,
  #354 (Decision 6: the quiz key format in ready lessons; Decision 8: the bug-hunt cap holds at every
  status, wording only); 2026-12-24, #782 (Decision 8: for quizzes of at most 12 questions the limit
  has no effect and the verdict of one question shows before the first pass; no format change).
  Stepan accepted the #782 amendment on 2026-12-24. The ADR itself and its other open amendments stay
  Proposed until he accepts them.

## Context
The methodologists produce lessons; the platform displays and checks them. If the format is not
fixed, the teams will drift apart: the methodologists invent a new field and the platform does not
read it, or the other way round. Agents on both sides confidently "fill in" the format, so the
agreement must be checked by a machine, not by text.

## Decision
1. The single definition of the format: `packages/lesson-schema/src/schema.ts` (zod). The platform
   imports its types from the same place and defines no lesson types of its own.
2. Structure: `course/<course>/course.yaml` -> `<NN-module>/module.yaml` -> `<NN-lesson>/`
   with `lesson.yaml`, `theory.md`, `task.md`, `starter/`, `checks/`, `quiz.yaml`.
   The course root holds one or more courses; what a course is, and when one fails, are ADR-0009
   items 6 and 7. A course directory's name equals the `id` in its `course.yaml`, and a course id is
   permanent once a learner has progress in it (amended 2026-11-24, #239; a format change whose
   migration is empty, because the one course complies).
3. Check types: `quiz`, `command`, `rubric`, `hidden-task`, `bug-hunt`.
4. Statuses: `planned`, `draft`, `ready`. The learner sees only `ready`.
5. Everything for the grader lives in `checks/` and never gets into `starter/`, `theory.md`, `task.md`
   or the browser.
6. `pnpm content:validate` checks the schema, the presence of files, the order, id uniqueness (a
   lesson id is unique within its course; two courses may use the same lesson id), sources of
   `ready` lessons and leaks of `checks/`. It is a required CI check.
   In `ready` lessons it also reports any key of a check that the check's kind does not define, and
   any check whose keys it cannot compare (a missing kind or one no check member defines, a check
   that is not an object, or a `checks` value that is present but not a list); an absent `checks`
   is an empty list, as the schema's default makes it.
   In `ready` lessons it also compares the quiz threshold that `task.md` states with the quiz files
   and `passScore` (amended 2026-11-21, #135):
   - `task.md` states the threshold of each `quiz` check: how many questions the check has (Q) and
     how many correct answers it requires (K). An example from the course is
     `` **`memory-precedence-quiz`** (квиз): 8 вопросов, нужно 6 верных. ``
     (`ai-for-developers/00-introduction/05-memory-agents-md/task.md`).
   - Q is the number of items in the top-level `questions` list of the check's quiz file. K is the
     server's required count: the smallest integer K with K / Q >= `passScore`, computed by
     `requiredCorrect`, which `@academy/lesson-schema/schema` exports for the quiz server (#36). For
     example, passScore 0.8 with 6 questions gives K 5, and 0.75 with 8 gives K 6. A stated Q or K
     that differs from these is reported, and so is a quiz check whose own threshold sentence is
     missing from `task.md`.
   - A threshold statement that cannot be read is reported, not skipped, so the author rewords it.
   - A quiz file that does not parse, or has no non-empty top-level `questions` list, is reported
     on that file, and its check's threshold is not compared.
   - In ready lessons the quiz file must match QuizFile in @academy/lesson-schema/schema. In every
     lesson a quiz check's file is quiz.yaml and a lesson has at most one quiz check (#36). In ready
     lessons every question of the quiz file is in the key format of ADR-0015 item 8: 4 options, a
     `single` key of exactly 1 option and a `multiple` key of 2 or 3 options (amended 2026-12-22,
     #354).
   - What counts as a threshold statement and how it is read are defined by
     `packages/lesson-schema/src/task-threshold.ts` and the fixture table in
     `packages/lesson-schema/test/task-threshold.test.ts`. Where this text and the code seem to
     differ, the code and the table decide, and changing either of them is a change of this item.
   What it reports for the course root and for each course is defined by `validateCourses` in
   `packages/lesson-schema/src/validate.ts` and its tests in
   `packages/lesson-schema/test/validate.test.ts` (amended 2026-11-24, #239). Where this text and the
   code seem to differ, the code and the tests decide, and changing either of them is a change of
   this item.
7. Changing the format: a dev team task that updates this ADR and migrates all lessons
   in the same PR. Owner (CODEOWNERS): Stepan.
8. Attempt limits (amended 2026-11-04, #68). Any check may carry an optional `attempts` object holding
   two optional positive integers and no other keys:
   - `limit`: the check accepts at most this many counted failed results; the result that reaches it
     closes the check as not passed. Absent (no block, or a block without `limit`): no cap, on every
     kind.
   - `mentorAfter`: once the learner has this many counted failed results on the check and has not
     passed it, the platform suggests the mentor. Absent: no suggestion by count (the mentor stays
     available on request, and a closed check always gets a mentor review).
   The counter of a check is the number of this learner's counted results of that check that did not
   pass. Never counted: format errors, stage-0 rejections, platform errors, and any result after the
   check's first pass. A format error or stage-0 rejection is decided before any comparison with
   grader material (key, hidden tests), and before the check's first pass an uncounted result,
   platform errors included, shows the learner no score, count or message derived from that material;
   a check of that material that runs later is counted (as module 01 lesson 01 task.md says for its
   stage 0). Every other result is counted or not as ADR-0007 records it (this includes timeouts and
   exhausted hidden-task budgets). Nothing resets the counter (not a lesson or workspace
   reset, not a mentor review).
   Rules: `mentorAfter` is below `limit` when both are set. A `bug-hunt` check has a `limit` of at most
   3 at every status: score-only feedback was shown safe only within 3 scored submissions (module 00
   design, #15 section 2.5.6), so a higher value needs a new analysis and a change of this ADR.
   In a `ready` lesson every `bug-hunt` check declares `limit`.
   A `quiz` check's limit rules are ADR-0015's (item 5; amended 2026-12-05, #224; ADR-0015 accepted
   2026-12-22), with the same values as before. A `quiz` check's limit is at most 3 at every status.
   In a `ready` lesson every `quiz` check declares `limit`. A change of them is a change of ADR-0015,
   not of this item.
   Amended 2026-12-24, #782 (Accepted 2026-12-24): for a quiz of at most 12 questions `limit` is still required and checked but has
   no effect: such a quiz never closes (ADR-0015 as amended by #782). There "`limit`: the check accepts at most this many
   counted failed results" and "The values repeat what the learner reads in task.md" do not apply. In such a quiz the
   learner also sees before the check's first pass whether the answer to one question is right, and after a right answer its
   explanation. That verdict comes from the key and is not a stored result of its own; for it, "before the check's first
   pass an uncounted result ... shows the learner no score, count or message derived from that material" does not apply.
   All of this holds unchanged for longer quizzes and every other kind.
   A command check whose failure message reports something enumerable (an aggregate count over enum
   fields, as `model-routing` and `cost-estimate` in module 00) carries the `limit` its design computes;
   the schema cannot tell such a check from another, so review checks it.
   The values repeat what the learner reads in task.md (its section on attempts and hints): the two
   agree, and lesson.yaml never states a limit or threshold the task text does not.
9. Command checks at run time (amended 2026-12-01, #199; a note, no format change and no lesson to
   migrate). A `command` check's `run` is a shell command line: the workspace service passes it to
   `/bin/sh -c` in the lesson's container as the uid of a check slot, never the learner's, in the
   working directory `/workspace/home/work` (the learner's tree), with these variables:
   `ACADEMY_CHECKS_DIR`, a private copy of the lesson's `checks/` made for this run;
   `ACADEMY_GRADER_SCRATCH`, the run's private directory that holds it; `HOME` and `TMPDIR`, new
   empty directories in that one; and no agent key. A `run` names grader files through
   `"$ACADEMY_CHECKS_DIR"`, never by a path relative to the working directory, and a grader keeps
   every file it makes under `$ACADEMY_GRADER_SCRATCH` or `$TMPDIR` (ADR-0002 item 12, rule G). Exit
   codes are ADR-0007 rule 3's; stdout is the learner-facing message; stderr is never shown.
   Decision 5, note: "never gets into the browser" holds for `checks/` itself, which uid 1000 cannot
   read during a check, and fails only as ADR-0002 item 12's residuals (1), (2), (7) and (8) state.
   A check's stdout reaches the browser by design and carries no grader material (ADR-0007 item 5).

## Alternatives considered
- MDX with frontmatter in a single file: convenient to write, but checks and hidden files still
  need a folder structure; rejected.
- Storing lessons in the DB with an admin panel: cuts the agent methodologists off from git, review
  and CI; rejected.
- JSON Schema as the source of truth: no proper TS types without code generation; zod gives both
  validation and types. JSON Schema can be generated from zod if needed.
- Attempt limits as per-kind fields, or a mentor threshold per lesson: one counting rule serves every
  kind, and the course text states the threshold per check; rejected (#68).

## Consequences
- The format changes slowly and deliberately, which is what we want.
- The validator itself becomes code that has to be maintained and tested (it already has tests).
