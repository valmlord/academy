# ADR-0016: Bug-hunt findings and answer key, with optional code evidence

- Status: Proposed
- Date: 2026-12-23
- Issue: #186

## Context
A `bug-hunt` check (ADR-0001 item 3) grades the learner's `findings.json` against the lesson's
answer key. The format of both was never recorded in an ADR. It lives in code: the workspace service
validates the key and reduces it to the grader's `key.json` (`services/workspace/src/course/answer-key.ts`,
whose header says the key format is not part of the lesson contract, lines 7-8), and
`services/workspace/grader/bug_hunt.py` checks and grades the findings. The lesson validator checks only
that the `answers` file exists under `checks/` (`packages/lesson-schema/src/validate.ts:616-633`). The
checks tar of a bug-hunt check holds the grader and `key.json` (ADR-0002 item 12 as amended by #75).

As built:
- A finding is an object with `file` (string), `line` (integer), `category` and `why` (strings);
  `why` is required and never graded (`bug_hunt.py:176-210`).
- A report fits a bug when `file` is the same string, `category` is equal and `line` lies in one of
  the bug's inclusive ranges; the matched count is a maximum bipartite matching (`bug_hunt.py:252-281`).
  A report in a decoy range of the same file is a decoy hit, whatever its category (`bug_hunt.py:240-249`).
  More reports than `maxReports` fails, more decoy hits than `maxDecoyHits` fails, otherwise
  `minFound` matched passes (`bug_hunt.py:284-290`).
- Format errors are decided from the learner's file before the key is opened (`bug_hunt.py:3-5`,
  `docs/check-exit-codes.md:17-20`).
- Extra fields in a finding are accepted and ignored (`bug_hunt.py:176-190`), and extra keys in the
  key file are dropped by a non-strict schema (`answer-key.ts:19`). A task text that asks for more than
  the grader reads passes review and goes ungraded without a sign.

In module 05 lesson 01 (`legacy-hunt`) every planted mistake is a claim that the starter code
contradicts, and the task says each ladder answer can be checked against the workspace files
(`task.md:21`), but the grader sees only transcript lines. PR #193 recorded: "L1: transcript tells. A
blind reader passed attempt 1 in 2 of 2 runs; attempts 2 and 3 fail. The structural fix, code evidence
per finding, is #186". Issue #186 adds that the blind reader matched 6 of 6 places with 1 decoy hit,
and that four of the six categories read as false by domain sense alone. Three anti-cue rewrites of
the transcript came before (`checks/bugs.yaml:9-25`). The check's weight was lowered to 1 to mark the
residual (`lesson.yaml:35`); no code reads `weight`.

The cap of 3 scored submissions (ADR-0001 item 8) rests on a private learner analysis (#15): a
guesser who knows the categories and picks, per category, one block uniformly among the bug's
accepted ranges and that category's decoys; score-only feedback; a bar below 1% per scored attempt.
For `legacy-hunt` the per-category odds are 1/6, 1/4, 2/9, 1/6, 1/4, 1/4 (`checks/bugs.yaml:4-6`) and a
pass needs 5 of 6. All six right has probability 2/20736; exactly five right is that times the sum of
(1 - p)/p over the six, 5 + 3 + 7/2 + 5 + 3 + 3 = 45/2, so 45/20736. Per attempt 47/20736 = 0.23%;
over 3 attempts 1 - (1 - 47/20736)^3 = 0.68%. The blind reader is outside that model: he does not guess
uniformly, he reads the transcript.

## Decision
1. **Scope and owner.** This ADR records the whole bug-hunt finding and key format: version 1 as
   built (Context, with the changes of item 6) and version 2 (items 3-5). The format stays owned by
   the workspace service: `answer-key.ts` validates and reduces the key, `bug_hunt.py` checks and
   grades the findings. The lesson schema and `lesson.yaml` do not change. The format is not the
   lesson format of ADR-0001 item 1 (it is the exception that item names), so a change of it is a
   change of this ADR, made in the PR that changes the code. Until the follow-up dev task has
   shipped, the code implements version 1 only and this text specifies version 2. Once it has
   shipped, where this text and the code seem to differ, the code and its tests decide:
   `services/workspace/test/unit/checks/bug-hunt-grader.test.ts`,
   `services/workspace/test/unit/course/answer-key.test.ts`,
   `services/workspace/test/unit/checks/bug-hunt-course.test.ts` and
   `services/workspace/test/unit/checks/bug-hunt-evidence.test.ts`. Changing either is a change of
   this ADR.
2. **Opt-in.** The key's `version` selects the format of its check. A lesson opts in by writing
   `version: 2` in its key; nothing else declares it. Lessons on version 1 need no change.
3. **Version 2.**
   - Every bug in the key carries `evidence`: a non-empty list of `{file, lines}`, where `file` is a
     path relative to the workspace root and `lines` a non-empty list of inclusive ranges, as for the
     transcript anchor. One bug's ranges may lie in several files and may overlap another bug's.
     Evidence never names its bug's anchor file or `findings.json`. Decoys carry no evidence.
   - Every finding carries `evidence`: an object `{file, line}`, one file and one line.
   - A report fits a bug when the version 1 rule holds and its evidence point lies in one of the
     bug's evidence ranges (same `file` string, `line` inside a range). The count stays a maximum
     bipartite matching over this relation, so overlapping evidence of two bugs needs no extra rule.
   - A decoy hit is decided as in version 1, by the transcript anchor alone, whatever the evidence,
     because a decoy marks an episode where the agent was right.
4. **Right anchor, wrong evidence.** A report whose anchor fits a bug but whose evidence does not
   (or whose evidence fits no bug) is unmatched: not a decoy hit, and it counts toward `maxReports`
   like every report. A decoy hit would fail, with `maxDecoyHits: 1`, a learner who found the episode,
   mistyped one line and reported one honest look-alike; the bound in item 8 needs no such penalty.
5. **Line numbers** in evidence refer to the starter files as shipped. The task text says so and
   asks the learner not to edit them. The grader never opens the files that evidence names.
6. **Format errors and the version.**
   - The checks tar of a bug-hunt check holds a third item beside `bug_hunt.py` and `key.json`:
     `key-version`, mode 0644 like the other two, whose content is exactly the key's version in
     ASCII followed by one line feed (`1\n` or `2\n`, two bytes), written by the service from the
     same validated parse that writes `key.json`. It lies in the slot's checks directory with the
     same owner, mode and cleanup as `key.json` (ADR-0002 item 12 as amended by #75 and #186). The
     version is public, because the task text publishes the format, so the item reveals nothing
     about the key.
   - The grader reads `key-version` first, before `findings.json`. Format errors (exit 3, not
     counted, ADR-0001 item 8) are decided from the learner's `findings.json` and that version
     alone, before `key.json` is opened. Reading the version item is not opening the key: it holds
     no bug, range, category or limit.
   - Added in every version: a finding field its version does not define is a format error, the
     learner's field name printed JSON-escaped and cut to 40 characters (e.g.
     `findings[2]."note": unknown field`).
   - Added in version 2: `evidence` missing, not an object, with a missing, mistyped or unknown
     field, or an `evidence.file` that is not a plain relative path (empty, a leading `/`, an empty,
     `.` or `..` segment, a backslash). Each is decided from the string alone.
   - A version item that is missing, unreadable, or whose bytes are anything but `1\n` or `2\n`,
     and a `key.json` whose `version` differs from it (compared after the format check and before
     any matching), end the grader with exit 9, nothing on stdout and one line on stderr. Exit 9 is
     a counted failure like every exit other than 0 and 3 (ADR-0007 D11,
     `docs/check-exit-codes.md:5-7`); web stores it as `failed` with no change of its own, and the
     service's end log line records `end=exit` with `exit=9`, which no other end of a bug-hunt
     grader produces. Exit 3 stays reserved for rejections the task text names, and only a service
     defect can cause exit 9.
   - The service refuses a key with an unknown field, a version 1 key with `evidence`, a version 2
     bug without it, and evidence naming its bug's anchor file or `findings.json`; as today, a
     refusal fails only that check's run, before the grader starts, uncounted.
7. **What the learner sees** does not change: the pass message, nothing on a fail, the format errors
   of item 6. No message says whether an evidence point matched.
8. **The cap.** The limit of 3 (ADR-0001 item 8) stays. Evidence only lowers the blind-guess rate.
   Let A be the most accepted evidence lines of any bug, L the lines of the starter files other than
   the anchor file and `findings.json`, and let evidence be guessed uniformly among those L lines,
   independently per report. When the anchor ranges of different bugs do not overlap, a report fits
   at most one bug, so even a reader who knows every anchor passes an attempt with probability at most
   C(maxReports, minFound) x (A/L)^minFound. For `legacy-hunt`: L = 646 and A must be at most 20 (the
   draft gives 19); C(7, 5) = 21, so 21 x (20/646)^5 = 6.0e-7 per attempt and at most 1.8e-6 over 3.
   A version 2 key records A, L and this bound in its header, beside the block odds keys record now,
   and the bound is under 1% per scored attempt.
9. **What the model does not cover.** A reader who greps the names the transcript uses can reach the
   contradicting lines without walking the category ladder. Version 2 makes the check measure that the
   learner located the code that contradicts each claim; it does not prove the ladder was followed.
   Evidence ranges hold the lines that show the contradiction, not a whole module, so naming a file is
   not enough. The lesson's student run is the gate: a reader who reads only `task.md` and the
   transcript, never the starter code, fails attempt 1.
10. **Adoption.** Only `legacy-hunt` (module 05 lesson 01) moves to version 2. The others stay on
   version 1: modules 00 lesson 04 and 01 lesson 06 grade session actions that no starter line
   contradicts (01/06 ships no code at all); module 02 lesson 05 already anchors 7 of its 9 bugs in
   snapshot files; module 03 lesson 06 anchors on a trace line, its `uncited-claim` mistakes are a
   missing citation, which has no code range, and its workspace holds the code after the change
   (`task.md:36-38`). A lesson may opt in later through a lesson design that names its evidence
   ranges.

## Alternatives considered
- **Keep version 1 and accept the residual.** The check passes a reader who never opened the code,
  after three anti-cue rounds. Rejected.
- **Replace the transcript anchor by a code anchor.** The anchor and category say which claim is
  wrong; one code range grounds two bugs (`labels.py` 42-53), decoys about the same functions would
  have no anchor, and every lesson would migrate. Rejected.
- **Evidence in every bug-hunt lesson.** Two lessons grade session actions that no code contradicts;
  one already anchors in code. Rejected.
- **The switch in `lesson.yaml`.** Changes the lesson contract for a flag only the key's reader
  needs, and the flag and the key could disagree. Rejected.
- **The grader reads the version from `key.json` before the format check.** Format errors would
  depend on the key file, against ADR-0001 item 8 and the tests that grade format errors with no key.
  Rejected.
- **The version as an argument of the run text (`--key-version N`).** The run text is stored per
  check at course read and is the same for every bug-hunt check; carrying the version there means
  the per-run checks reader returns a run text with its tar, which widens the reader port that every
  check kind uses, mentor runs included (`CheckRunnerOptions.readChecksTar` at
  `services/workspace/src/checks/runner.ts:66`, `checksTarReader` at :688-690), and makes the
  executed run text differ from the stored one. The version item keeps the change inside the
  bug-hunt items at the cost of one sentence of ADR-0002 (amended by #186). Rejected.
- **A missing or mismatched version read as version 1, or reported as exit 1.** Read as version 1,
  a service that dropped the item for a version 2 key would show every learner an `evidence` unknown
  field error. Exit 1 is also the code of an ordinary miss and of an uncaught exception, so the fault
  would leave no trace in the log. Rejected.
- **Wrong evidence counted as a decoy hit.** Item 4. Rejected.
- **Evidence file existence and length as format errors.** The grader would open paths the learner
  names (links, FIFOs, the checks directory; ADR-0002 rule L) for a hint `wc -l` gives. Rejected.
- **Another anti-cue rewrite.** Three are done; the blind reader passed after the last. Rejected.
- **A rubric that grades `why` for a code reference.** Not deterministic, spends tokens, and the
  rubric would need the key. Rejected.

## Consequences
- The bug-hunt format has a written owner and text; unknown fields can no longer pass unread.
- A finding or key field added later is a change of this ADR and of both readers in one PR.
- The bug-hunt checks tar holds three items. A run whose version item is lost or wrong spends the
  learner's attempt (exit 9, counted); the service log is where it shows, as `exit=9` on the check's
  end line. The service and the grader ship in one package and the service reads the grader per run,
  so they cannot run at different versions.
- Evidence ties `legacy-hunt` to its starter line numbers. A guard function
  (`services/workspace/test/support/bug-hunt-evidence.ts`) checks that each evidence file exists as a
  regular file in a starter directory and that each range ends within that file's line count; its own
  test sees it fail on a fixture key and starter, and `bug-hunt-course.test.ts` runs it on every
  version 2 key of the course and asserts that `legacy-hunt` is among them. It does not catch code
  that moves inside a file: the key then points at the wrong lines and the reference findings, moved
  with it, still pass. That residual stays; its mitigation is the content judge, who compares the
  evidence ranges with the starter in every PR that edits a 05/01 starter file.
- Rollout: the dev PR (service and grader) merges and deploys before the content PR (the 05/01 key).
  Revert the content PR before the dev PR, never the dev PR alone: the version 1 service refuses a
  version 2 key (`answer-key.ts:20`), so `legacy-hunt` could not run. After pulling the content PR
  locally, rebuild both web and the workspace service: web bakes `task.md` into its image, the
  service reads `./course` live.
- Stored progress: counted failures, closures and passes recorded under version 1 carry over. The
  check id `legacy-hunt` and kind `bug-hunt` must not change, because results and closures are keyed
  by both and a rename restarts the counter (ADR-0007 item 6). Carry-over keeps the bound of item 8:
  version 1 feedback reveals at most which anchors were right, and that bound already assumes every
  anchor known. A version 1 `findings.json` without evidence is an uncounted format error.
- Work that follows, each in its own issue: the service and grader support (items 2-7); the
  `legacy-hunt` migration with its student runs (items 8-10), after it. Not decided here: the key
  and explanation reveal that every bug-hunt `task.md` promises after a pass or the third failure,
  which no code implements yet.
