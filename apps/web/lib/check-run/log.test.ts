// @vitest-environment node

import {
  PoolClientTimeoutError,
  PoolConnectTimeoutError,
  QueryTimeoutError,
  StatementConnectionLostError,
  TransactionConnectionLostError,
} from "@academy/db";
import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { StoredFactError } from "../progress/facts";
import { LessonProgressMissingError, OutcomeIsolationError } from "../progress/outcome-writer";
import { FinishedAttemptWithoutEndError } from "../progress/rules";
import type { StreamFault } from "../workspace/check-run-client";
import type { CaptureFault } from "../workspace/transcript-client";
import {
  type CheckRunLogRecord,
  checkRunLogLevel,
  classifyFailure,
  formatCheckRunLogLine,
} from "./log";
import { UnknownRunCheckError } from "./result";
import { DuplicateIncludedCheckError } from "./start";

// Upper case, so it can never pass the id pattern, and found nowhere else in the lines checked.
const MARKER = "LOG-MARKER-Q7X";
const ATTEMPT_ID = "6a1f0c2e-93b4-4d57-8e21-0f5d7c3a9b64";

/** A Drizzle-shaped query error over a pg-shaped cause; every text field carries the marker. */
function queryError(constraint: string): Error {
  const secret = `${MARKER} ${ATTEMPT_ID}`;
  const cause = Object.assign(new Error(`duplicate key ${secret}`), {
    code: "23505",
    constraint,
    detail: `Key (attempt_id, check_id)=(${secret})`,
    hint: secret,
    where: secret,
  });
  return Object.assign(
    new Error(`Failed query: insert into check_results\nparams: ${MARKER},${ATTEMPT_ID}`, {
      cause,
    }),
    { query: `insert into check_results ${secret}`, params: [MARKER, ATTEMPT_ID] },
  );
}

const secret = `${MARKER} ${ATTEMPT_ID}`;

/** The raw rejection of pool.connect() when the host name does not resolve; errno as measured. */
function resolveError(code: "ENOTFOUND" | "EAI_AGAIN", errno: number): Error {
  return Object.assign(new Error(`getaddrinfo ${code} ${secret}`), {
    code,
    errno,
    syscall: "getaddrinfo",
    hostname: secret,
  });
}

/** pg's DatabaseError shape; pg is not a dependency of web, so the class itself cannot be built. */
function pgError(code: string, severity: "FATAL" | "ERROR"): Error {
  return Object.assign(new Error(`server message ${secret}`), {
    code,
    severity,
    detail: secret,
    hint: secret,
    where: secret,
  });
}

/** A statement's rejection as Drizzle rethrows it, pg's error at depth 1. */
function failedQuery(cause: Error): DrizzleQueryError {
  return new DrizzleQueryError(`select ${secret}`, [MARKER, ATTEMPT_ID], cause);
}

/**
 * What Drizzle rethrows when the rollback after a lost connection rejects. No marker: the real error
 * carries no data, only the query "rollback", no params and pg's fixed message.
 */
function rollbackFailure(message: string): DrizzleQueryError {
  return new DrizzleQueryError("rollback", [], new Error(message));
}

/** pg-pool's code-less rejection of a call it gave up on in its queue. */
function poolQueueTimeout(): Error {
  return new Error("timeout exceeded when trying to connect");
}

/** pg-pool's code-less rejection of a new connection it gave up on, over pg's own error. */
function poolConnectTimeout(): Error {
  return new Error("Connection terminated due to connection timeout", {
    cause: new Error("Connection terminated unexpectedly"),
  });
}

describe("classifyFailure on database outages", () => {
  it.each([
    {
      code: "ENOTFOUND",
      meaning: "the database host name is gone",
      error: resolveError("ENOTFOUND", -3008),
    },
    {
      code: "EAI_AGAIN",
      meaning: "the resolver does not answer",
      error: resolveError("EAI_AGAIN", -3001),
    },
    {
      code: "57P03",
      meaning: "the server refuses sessions while it starts, stops or recovers",
      error: pgError("57P03", "FATAL"),
    },
    {
      code: "53300",
      meaning: "no connection slot is left",
      error: pgError("53300", "FATAL"),
    },
    {
      code: "57P01",
      meaning: "the server ended the session of a query outside a transaction",
      error: failedQuery(pgError("57P01", "FATAL")),
    },
  ])(
    "U-conn-1 logs $code, $meaning, as connection-failure with no text of the error",
    ({ error }) => {
      const failure = classifyFailure(error);
      const line = formatCheckRunLogLine({
        event: "start-failed",
        courseId: "c",
        lessonId: "l",
        ...failure,
      });

      expect(failure).toEqual({ failure: "connection-failure", constraint: "none" });
      expect(line).toBe("web: check run start-failed course=c lesson=l failure=connection-failure");
    },
  );

  it.each([
    {
      code: "57014",
      meaning: "a cancelled or timed-out statement",
      error: failedQuery(pgError("57014", "ERROR")),
    },
    {
      code: "53100",
      meaning: "a full disk failing one statement",
      error: failedQuery(pgError("53100", "ERROR")),
    },
    {
      code: "58030",
      meaning: "an I/O error failing one statement",
      error: failedQuery(pgError("58030", "ERROR")),
    },
  ])("U-conn-2 logs $code, $meaning, as other", ({ error }) => {
    const failure = classifyFailure(error);

    expect(failure).toEqual({ failure: "other", constraint: "none" });
  });

  it("U-conn-3 logs every writer bug as other, never as connection-failure", () => {
    const values = [
      new LessonProgressMissingError(MARKER, MARKER),
      new OutcomeIsolationError(MARKER),
      new FinishedAttemptWithoutEndError(ATTEMPT_ID),
      new StoredFactError(MARKER, MARKER, MARKER),
      new UnknownRunCheckError(MARKER),
      new DuplicateIncludedCheckError(MARKER),
    ];

    const failures = values.map(classifyFailure);

    expect(failures).toEqual(values.map(() => ({ failure: "other", constraint: "none" })));
  });

  it.each([
    { message: "Connection terminated unexpectedly" },
    { message: "Client has encountered a connection error and is not queryable" },
  ])(
    "U-conn-4 logs a connection lost inside a transaction as connection-failure, from the 08006 of TransactionConnectionLostError ($message)",
    ({ message }) => {
      const failure = classifyFailure(new TransactionConnectionLostError(rollbackFailure(message)));

      expect(failure).toEqual({ failure: "connection-failure", constraint: "none" });
    },
  );

  it.each([
    { message: "Connection terminated unexpectedly" },
    { message: "Client has encountered a connection error and is not queryable" },
  ])(
    "U-conn-5 reads no message: Drizzle's code-less rollback error on its own logs other ($message)",
    ({ message }) => {
      const failure = classifyFailure(rollbackFailure(message));

      expect(failure).toEqual({ failure: "other", constraint: "none" });
    },
  );

  it("U-conn-6 logs a connection lost under a statement outside a transaction as connection-failure, from the 08006 of StatementConnectionLostError", () => {
    const lost = new StatementConnectionLostError(new Error("Connection terminated unexpectedly"));

    const failure = classifyFailure(failedQuery(lost));
    const line = formatCheckRunLogLine({
      event: "start-failed",
      courseId: "c",
      lessonId: "l",
      ...failure,
    });

    expect(failure).toEqual({ failure: "connection-failure", constraint: "none" });
    expect(line).toBe("web: check run start-failed course=c lesson=l failure=connection-failure");
  });

  it.each([
    {
      path: "a transaction's checkout",
      error: new PoolConnectTimeoutError(5_000, poolConnectTimeout()),
    },
    {
      path: "a statement outside a transaction",
      error: failedQuery(new PoolConnectTimeoutError(5_000, poolConnectTimeout())),
    },
  ])(
    "U-conn-7 logs a new connection that did not open within the pool's timeout as connection-failure, from the 08001 of PoolConnectTimeoutError ($path)",
    ({ error }) => {
      const failure = classifyFailure(error);
      const line = formatCheckRunLogLine({
        event: "start-failed",
        courseId: "c",
        lessonId: "l",
        ...failure,
      });

      expect(failure).toEqual({ failure: "connection-failure", constraint: "none" });
      expect(line).toBe("web: check run start-failed course=c lesson=l failure=connection-failure");
    },
  );

  it.each([
    {
      path: "a transaction's checkout",
      error: new PoolClientTimeoutError(5_000, poolQueueTimeout()),
    },
    {
      path: "a statement outside a transaction",
      error: failedQuery(new PoolClientTimeoutError(5_000, poolQueueTimeout())),
    },
  ])(
    "U-pool-1 logs a call that got no pool client within the pool's timeout as pool-timeout ($path)",
    ({ error }) => {
      const failure = classifyFailure(error);
      const line = formatCheckRunLogLine({
        event: "start-failed",
        courseId: "c",
        lessonId: "l",
        ...failure,
      });

      expect(failure).toEqual({ failure: "pool-timeout", constraint: "none" });
      expect(line).toBe("web: check run start-failed course=c lesson=l failure=pool-timeout");
    },
  );

  it.each([
    { message: "timeout exceeded when trying to connect", error: failedQuery(poolQueueTimeout()) },
    { message: "Connection terminated due to connection timeout", error: poolConnectTimeout() },
  ])(
    "U-pool-2 reads no message: pg-pool's code-less timeout on its own logs other ($message)",
    ({ error }) => {
      const failure = classifyFailure(error);

      expect(failure).toEqual({ failure: "other", constraint: "none" });
    },
  );

  it.each([
    {
      path: "a statement outside a transaction",
      error: failedQuery(new QueryTimeoutError(20_000, new Error("Query read timeout"))),
    },
    {
      path: "a transaction",
      error: new QueryTimeoutError(20_000, rollbackFailure("Query read timeout")),
    },
  ])(
    "U-qt-1 logs a statement with no answer within the pool's query timeout as query-timeout ($path)",
    ({ error }) => {
      const failure = classifyFailure(error);
      const line = formatCheckRunLogLine({
        event: "start-failed",
        courseId: "c",
        lessonId: "l",
        ...failure,
      });

      expect(failure).toEqual({ failure: "query-timeout", constraint: "none" });
      expect(line).toBe("web: check run start-failed course=c lesson=l failure=query-timeout");
    },
  );

  it.each([
    {
      path: "a statement outside a transaction",
      error: failedQuery(new Error("Query read timeout")),
    },
    { path: "a transaction", error: rollbackFailure("Query read timeout") },
  ])(
    "U-qt-2 reads no message: pg's code-less query timeout on its own logs other ($path)",
    ({ error }) => {
      const failure = classifyFailure(error);

      expect(failure).toEqual({ failure: "other", constraint: "none" });
    },
  );
});

describe("classifyFailure and formatCheckRunLogLine", () => {
  it("U-log-1 keeps only the class and constraint of a DB error whose text fields carry the marker", () => {
    const error = queryError("check_results_pkey");

    const failure = classifyFailure(error);
    const line = formatCheckRunLogLine({
      event: "finish-failed",
      courseId: "c",
      lessonId: "l",
      ...failure,
    });

    expect(failure).toEqual({ failure: "unique-violation", constraint: "check_results_pkey" });
    expect(line).toBe(
      "web: check run finish-failed course=c lesson=l failure=unique-violation constraint=check_results_pkey",
    );
    expect(classifyFailure(queryError("users_pkey"))).toEqual({
      failure: "unique-violation",
      constraint: "other",
    });
  });

  it.each([
    "attempts_pkey",
    "quiz_open_attempts_check_id_check",
    "quiz_open_attempts_lesson_progress_fk",
    "quiz_open_attempts_pkey",
    "quiz_open_attempts_quiz_hash_check",
  ])("U-log-1 names %s, which a quiz writer can hit", (constraint) => {
    const failure = classifyFailure(queryError(constraint));
    const line = formatCheckRunLogLine({ event: "listener-failed", ...failure });

    expect(failure.constraint).toBe(constraint);
    expect(line).toBe(
      `web: check run listener-failed failure=unique-violation constraint=${constraint}`,
    );
  });

  it("U-log-2 classifies a value with no code as other with no constraint", () => {
    const values: unknown[] = [new Error(MARKER), MARKER, null];

    const failures = values.map(classifyFailure);
    const line = formatCheckRunLogLine({ event: "listener-failed", ...classifyFailure(MARKER) });

    expect(failures).toEqual(values.map(() => ({ failure: "other", constraint: "none" })));
    expect(line).toBe("web: check run listener-failed failure=other");
  });

  it("U-log-5 prints ? for every value of an any-typed record outside its set or shape", () => {
    const record = JSON.parse(
      JSON.stringify({
        event: ATTEMPT_ID,
        courseId: `Failed query: ${MARKER}`,
        lessonId: "l",
        checkId: MARKER,
        missingCount: -1,
        fault: ATTEMPT_ID,
        hasStarted: "true",
        httpStatus: 404.5,
        failure: ATTEMPT_ID,
        constraint: ATTEMPT_ID,
        reason: ATTEMPT_ID,
        detail: MARKER,
      }),
    );

    const line = formatCheckRunLogLine(record);

    expect(line).toBe(
      "web: check run ? course=? lesson=l check=? missing=? fault=? started=? status=? failure=? constraint=? reason=?",
    );
  });

  it("U-log-6 logs a gone attempt or a waiting deadline at warn and an unfinishable, failed or given-up deadline at error", () => {
    const lessonIds = { courseId: "c", lessonId: "l" };

    const lines = [
      formatCheckRunLogLine({ event: "deadline-attempt-gone", ...lessonIds }),
      formatCheckRunLogLine({
        event: "deadline-attempt-unfinishable",
        ...lessonIds,
        reason: "no-included-checks",
      }),
      formatCheckRunLogLine({
        event: "deadline-attempt-unfinishable",
        ...lessonIds,
        reason: "unknown-stored-kind",
      }),
      formatCheckRunLogLine({
        event: "deadline-failed",
        ...lessonIds,
        failure: "lock-timeout",
        constraint: "none",
      }),
      formatCheckRunLogLine({ event: "deadline-given-up", ...lessonIds }),
      formatCheckRunLogLine({ event: "deadline-waiting", ...lessonIds }),
    ];

    expect(checkRunLogLevel("deadline-attempt-gone")).toBe("warn");
    expect(checkRunLogLevel("deadline-attempt-unfinishable")).toBe("error");
    expect(checkRunLogLevel("deadline-failed")).toBe("error");
    expect(checkRunLogLevel("deadline-given-up")).toBe("error");
    expect(checkRunLogLevel("deadline-waiting")).toBe("warn");
    expect(lines).toEqual([
      "web: check run deadline-attempt-gone course=c lesson=l",
      "web: check run deadline-attempt-unfinishable course=c lesson=l reason=no-included-checks",
      "web: check run deadline-attempt-unfinishable course=c lesson=l reason=unknown-stored-kind",
      "web: check run deadline-failed course=c lesson=l failure=lock-timeout",
      "web: check run deadline-given-up course=c lesson=l",
      "web: check run deadline-waiting course=c lesson=l",
    ]);
  });

  it("U-log-7 logs a service fault, a refused check and a failed driver at error, with no error text", () => {
    const check = { courseId: "c", lessonId: "l", checkId: "a" };
    const failure = classifyFailure(new Error(MARKER));

    const lines = [
      formatCheckRunLogLine({
        event: "service-fault",
        ...check,
        fault: "inactivity",
        hasStarted: true,
      }),
      formatCheckRunLogLine({ event: "service-refused", ...check, httpStatus: 404 }),
      formatCheckRunLogLine({ event: "driver-failed", courseId: "c", lessonId: "l", ...failure }),
    ];

    expect(lines).toEqual([
      "web: check run service-fault course=c lesson=l check=a fault=inactivity started=true",
      "web: check run service-refused course=c lesson=l check=a status=404",
      "web: check run driver-failed course=c lesson=l failure=other",
    ]);
    expect(checkRunLogLevel("service-fault")).toBe("error");
    expect(checkRunLogLevel("service-refused")).toBe("error");
    expect(checkRunLogLevel("driver-failed")).toBe("error");
  });

  it.each<[unknown, string]>([
    [100, "100"],
    [599, "599"],
    [99, "?"],
    [600, "?"],
    [0, "?"],
    [404.5, "?"],
    ["404", "?"],
  ])("U-log-8 prints httpStatus %j as status=%s", (httpStatus, shown) => {
    const check = { courseId: "c", lessonId: "l", checkId: "a" };
    const record: CheckRunLogRecord = { event: "service-refused", ...check, httpStatus: 200 };
    Object.defineProperty(record, "httpStatus", { value: httpStatus });

    const line = formatCheckRunLogLine(record);

    expect(line).toBe(`web: check run service-refused course=c lesson=l check=a status=${shown}`);
  });

  it.each<StreamFault>([
    "unconfigured",
    "network",
    "stream-cut",
    "stream-error",
    "malformed-line",
    "oversize-line",
    "inactivity",
  ])("U-log-9 prints the stream fault %s by name", (fault) => {
    const check = { courseId: "c", lessonId: "l", checkId: "a" };

    const line = formatCheckRunLogLine({
      event: "service-fault",
      ...check,
      fault,
      hasStarted: false,
    });

    expect(line).toBe(
      `web: check run service-fault course=c lesson=l check=a fault=${fault} started=false`,
    );
  });

  it.each<CaptureFault>(["unconfigured", "network", "timeout", "invalid-answer"])(
    "U-log-10 prints the capture fault %s by name, at error",
    (fault) => {
      const line = formatCheckRunLogLine({
        event: "capture-fault",
        courseId: "c",
        lessonId: "l",
        fault,
      });

      expect(line).toBe(`web: check run capture-fault course=c lesson=l fault=${fault}`);
      expect(checkRunLogLevel("capture-fault")).toBe("error");
    },
  );

  it("U-log-10 logs a refused capture and a path that was not stored at error, with no error text", () => {
    const lesson = { courseId: "c", lessonId: "l" };
    const refusedPath = Object.assign(new Error(MARKER), {
      code: "23514",
      constraint: "attempts_transcript_path_check",
      detail: MARKER,
    });

    const lines = [
      formatCheckRunLogLine({ event: "capture-refused", ...lesson, httpStatus: 422 }),
      formatCheckRunLogLine({
        event: "capture-store-failed",
        ...lesson,
        ...classifyFailure(failedQuery(refusedPath)),
      }),
    ];

    expect(lines).toEqual([
      "web: check run capture-refused course=c lesson=l status=422",
      "web: check run capture-store-failed course=c lesson=l failure=check-violation constraint=other",
    ]);
    expect(checkRunLogLevel("capture-refused")).toBe("error");
    expect(checkRunLogLevel("capture-store-failed")).toBe("error");
  });

  it("L-del logs a capture skipped for an account deletion at warn and a failed deletion read at error, with no error text", () => {
    const lesson = { courseId: "c", lessonId: "l" };
    const refusedConnection = Object.assign(new Error(MARKER), {
      code: "ECONNREFUSED",
      detail: MARKER,
    });

    const lines = [
      formatCheckRunLogLine({ event: "capture-skipped-deletion", ...lesson }),
      formatCheckRunLogLine({
        event: "capture-deletion-read-failed",
        ...lesson,
        ...classifyFailure(failedQuery(refusedConnection)),
      }),
    ];

    expect(lines).toEqual([
      "web: check run capture-skipped-deletion course=c lesson=l",
      "web: check run capture-deletion-read-failed course=c lesson=l failure=connection-failure",
    ]);
    expect(checkRunLogLevel("capture-skipped-deletion")).toBe("warn");
    expect(checkRunLogLevel("capture-deletion-read-failed")).toBe("error");
  });
});

describe("the mentor-failed record", () => {
  it.each([
    {
      reason: "budget-exceeded",
      cost: { costMicroUsd: 1_021_300 },
      shown: " cost-micro-usd=1021300",
    },
    { reason: "api-error", cost: { costMicroUsd: 0 }, shown: " cost-micro-usd=0" },
    { reason: "no-verdict", cost: {}, shown: "" },
  ] as const)(
    "U-log-11 prints reason $reason and its cost when known, at warn",
    ({ reason, cost, shown }) => {
      const line = formatCheckRunLogLine({
        event: "mentor-failed",
        courseId: "c",
        lessonId: "l",
        checkId: "a",
        reason,
        ...cost,
      });

      expect(line).toBe(
        `web: check run mentor-failed course=c lesson=l check=a reason=${reason}${shown}`,
      );
      expect(checkRunLogLevel("mentor-failed")).toBe("warn");
    },
  );

  it("U-log-11 prints ? for a cost that is not a whole non-negative number", () => {
    const record: CheckRunLogRecord = {
      event: "mentor-failed",
      courseId: "c",
      lessonId: "l",
      checkId: "a",
      reason: "no-verdict",
    };
    Object.defineProperty(record, "costMicroUsd", { value: 0.5, enumerable: true });

    const line = formatCheckRunLogLine(record);

    expect(line).toBe(
      "web: check run mentor-failed course=c lesson=l check=a reason=no-verdict cost-micro-usd=?",
    );
  });
});
