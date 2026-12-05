// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { CHECK_RUN_LOCK_CLASS, checkRunLockKey } from "./lock";

const INT4_MIN = -(2 ** 31);
const INT4_MAX = 2 ** 31 - 1;

describe("checkRunLockKey", () => {
  it("U-lock-1 gives the check run class and an int4 hash, the same for the same ids", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.string(), (userId, courseId, lessonId) => {
        const key = { userId, courseId, lessonId };

        const [lockClass, hash] = checkRunLockKey(key);

        expect(lockClass).toBe(CHECK_RUN_LOCK_CLASS);
        expect(Number.isInteger(hash)).toBe(true);
        expect(hash).toBeGreaterThanOrEqual(INT4_MIN);
        expect(hash).toBeLessThanOrEqual(INT4_MAX);
        expect(checkRunLockKey({ ...key })).toEqual([lockClass, hash]);
      }),
    );
  });

  it("U-lock-2 keeps ids apart that only differ in where one ends and the next begins", () => {
    const first = checkRunLockKey({ userId: "ab", courseId: "c", lessonId: "lesson" });

    const second = checkRunLockKey({ userId: "a", courseId: "bc", lessonId: "lesson" });

    expect(first).not.toEqual(second);
  });
});
