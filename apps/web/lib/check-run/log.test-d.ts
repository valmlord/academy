// Compiled by `pnpm --filter @academy/web typecheck`, never run (vitest collects only
// `*.test.ts`). An `@ts-expect-error` that meets no error is itself an error (TS2578), so each
// case below turns the typecheck red when the guard it names is removed.
import { type CheckRunLog, classifyFailure } from "./log";

export function refusedLogCalls(log: CheckRunLog, text: string, caught: Error): void {
  const lesson = { courseId: "c", lessonId: "l" } as const;
  const check = { ...lesson, checkId: "a" } as const;
  const shaped = { code: "23505", constraint: null, detail: text };
  const withDetail = {
    event: "result-lost",
    ...check,
    failure: "other",
    constraint: "none",
    detail: text,
  } as const;
  const driverWithCheck = {
    event: "driver-failed",
    ...check,
    failure: "other",
    constraint: "none",
  } as const;

  // Controls: the two forms the writers use compile, and so does one record of each event the run
  // driver (#383) and the transcript capture (#344) log, of three the run deadline (#382) logs, and
  // the mentor's failure (#37) with and without a cost.
  log({ event: "result-lost", ...check, failure: "other", constraint: "none" });
  log({ event: "start-failed", ...lesson, ...classifyFailure(caught) });
  log({ event: "service-fault", ...check, fault: "inactivity", hasStarted: true });
  log({ event: "service-refused", ...check, httpStatus: 404 });
  log({ event: "driver-failed", ...lesson, ...classifyFailure(caught) });
  log({ event: "deadline-attempt-unfinishable", ...lesson, reason: "unknown-stored-kind" });
  log({ event: "deadline-given-up", ...lesson });
  log({ event: "deadline-waiting", ...lesson });
  log({ event: "capture-fault", ...lesson, fault: "timeout" });
  log({ event: "capture-refused", ...lesson, httpStatus: 422 });
  log({ event: "capture-store-failed", ...lesson, ...classifyFailure(caught) });
  log({ event: "mentor-failed", ...check, reason: "budget-exceeded", costMicroUsd: 1 });
  log({ event: "mentor-failed", ...check, reason: "no-verdict" });

  // @ts-expect-error A (closed `failure` union): free text
  log({ event: "result-lost", ...check, failure: text, constraint: "none" });
  // @ts-expect-error B (closed `constraint` union): a name outside it
  log({ event: "result-lost", ...check, failure: "other", constraint: "users_pkey" });
  // @ts-expect-error C (`failure` is a string union): an Error
  log({ event: "listener-failed", failure: caught, constraint: "none" });
  // @ts-expect-error D (`failure` is a string union): a coded object as a fresh literal
  log({ event: "listener-failed", failure: { code: "x", constraint: null }, constraint: "none" });
  // @ts-expect-error E (`failure` is a string union): a non-fresh object with an extra field
  log({ event: "listener-failed", failure: shaped, constraint: "none" });
  // @ts-expect-error F (ExactLogRecord): a non-fresh record with an extra field
  log(withDetail);
  // @ts-expect-error G (the parameter is a record): a free line
  log(text);
  // @ts-expect-error H (closed `fault` union): free text
  log({ event: "service-fault", ...check, fault: text, hasStarted: false });
  // @ts-expect-error I (`hasStarted` is a boolean): a string
  log({ event: "service-fault", ...check, fault: "network", hasStarted: "true" });
  // @ts-expect-error J (`httpStatus` is a number): a string
  log({ event: "service-refused", ...check, httpStatus: "404" });
  // @ts-expect-error K (ExactLogRecord): a non-fresh driver-failed record with a checkId
  log(driverWithCheck);
  // @ts-expect-error L (closed reason union): free text
  log({ event: "deadline-attempt-unfinishable", ...lesson, reason: text });
  // @ts-expect-error M (reason is required): an unfinishable record without one
  log({ event: "deadline-attempt-unfinishable", ...lesson });
  // @ts-expect-error N (closed `fault` union): free text
  log({ event: "capture-fault", ...lesson, fault: text });
  // @ts-expect-error O (a capture's own `fault` union): a fault only the check stream has
  log({ event: "capture-fault", ...lesson, fault: "inactivity" });
  // @ts-expect-error P (closed mentor reason union): a reason of another event
  log({ event: "mentor-failed", ...check, reason: "unknown-stored-kind" });
  // @ts-expect-error Q (`costMicroUsd` is a number): the cost as the column's decimal string
  log({ event: "mentor-failed", ...check, reason: "api-error", costMicroUsd: "0.042100" });
}
