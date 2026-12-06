// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkRunLogLevel, classifyFailure, formatCheckRunLogLine } from "./log";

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
        event: MARKER,
        courseId: `Failed query: ${MARKER}`,
        lessonId: "l",
        checkId: MARKER,
        missingCount: -1,
        failure: `Failed query: ${MARKER}`,
        constraint: MARKER,
        detail: MARKER,
      }),
    );

    const line = formatCheckRunLogLine(record);

    expect(line).toBe(
      "web: check run ? course=? lesson=l check=? missing=? failure=? constraint=?",
    );
  });

  it("U-log-6 logs a gone attempt at warn and an unfinishable or failed deadline at error", () => {
    const lessonIds = { courseId: "c", lessonId: "l" };

    const lines = [
      formatCheckRunLogLine({ event: "deadline-attempt-gone", ...lessonIds }),
      formatCheckRunLogLine({ event: "deadline-attempt-unfinishable", ...lessonIds }),
      formatCheckRunLogLine({
        event: "deadline-failed",
        ...lessonIds,
        failure: "lock-timeout",
        constraint: "none",
      }),
    ];

    expect(checkRunLogLevel("deadline-attempt-gone")).toBe("warn");
    expect(checkRunLogLevel("deadline-attempt-unfinishable")).toBe("error");
    expect(checkRunLogLevel("deadline-failed")).toBe("error");
    expect(lines).toEqual([
      "web: check run deadline-attempt-gone course=c lesson=l",
      "web: check run deadline-attempt-unfinishable course=c lesson=l",
      "web: check run deadline-failed course=c lesson=l failure=lock-timeout",
    ]);
  });
});
