# Command check exit codes
How a `command` check's grader script ends decides its result (ADR-0007 rule 3, ADR-0001 item 8):
- `0`: passed.
- `3`: a format error or a stage-0 rejection. Never counted toward `attempts.limit`.
- Any other end after the grader has started is a counted failure: any other exit code, a signal,
  the `timeoutSec` kill (stored as `timeout`), the container stopping, and a grader or platform
  fault (ADR-0007 decision D11).
- The exceptions are uncounted `error` results: any failure before the grader started, and a stop
  the platform issued and recorded (the workspace service's own stop, web's startup sweep).

A script exits 3 for every rejection the task text calls uncounted, and only for those (the
bug-hunt grader's cases are listed below). The rejection is decided before any comparison with the
key or hidden tests, and until the check's first pass the message must show nothing derived from
them. Graders run learner code as child processes and never pass a child's exit code through as
their own.

The platform `bug-hunt` grader (`services/workspace/grader/bug_hunt.py`, #75) uses the same codes:
0 passed, 1 not passed with no message, and 3 for a `findings.json` that is missing, unreadable,
not a regular file, not strict JSON, not an array of reports in the documented form, or an empty
array. It decides each of these from the learner's file before it opens the key.

## Hidden-task checks
A `hidden-task` run is two execs (`services/workspace/src/checks/hidden-task.ts`,
`services/workspace/src/checks/runner.ts`, ADR-0002, ADR-0010):
- Exec A copies the work dir as it is (`cp -a` into `<slot>.hidden/work`, uncommitted and
  untracked files included) and runs the agent in the copy with only the task file from `checks/`
  as its prompt. The agent share is `floor(timeoutSec / 3)`; at the share the agent is killed.
- Exec B runs `python3 -I "$ACADEMY_CHECKS_DIR"/<verify>` in the agent's copy, with the
  command-check environment, no agent key, and `checks/` without the task file.
- One timer, `timeoutSec` from `started`, covers both execs and the switch between them, so verify
  gets what the copy, the agent's actual time and the switch left.

Verify runs unless the agent end was a budget stop, a copy failure or an agent error; any other
non-success end (a turn limit, for example) counts as stopped and verify runs. Its end is read
exactly as a command check's (ADR-0007): 0 passed, 3 uncounted format error, anything else a
counted failure, the `timeoutSec` kill a counted `timeout`; its stdout is the message. The agent's
ends without verify:
- a budget stop: a counted failure with no message;
- a copy failure or an agent error: an uncounted `error` (`raw_error` `hidden-task: copy-failed` or
  `hidden-task: agent-error`).

Every other end, in either exec or between them, is mapped as a command check's under the rules
above: the `timeoutSec` kill at any point is a counted `timeout`; a signal, a container stop and a
failed cleanup between the execs (`no-result`, reason `between-cleanup`) are counted failures; ends
before the grader started and platform stops stay uncounted `error`.

A result web cannot read is an uncounted `error` with `raw_error` `hidden-task: no-result`. Exec B
exits 112 when it cannot enter the copy or its `work` resolves elsewhere; web reads it as verify
exit 112, a counted failure with an empty message.
