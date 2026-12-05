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

  // Controls: the two forms the writer uses compile.
  log({ event: "result-lost", ...check, failure: "other", constraint: "none" });
  log({ event: "start-failed", ...lesson, ...classifyFailure(caught) });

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
}
