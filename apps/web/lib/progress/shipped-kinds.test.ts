// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "./shipped-kinds";

// Removing a kind from SHIPPED_CHECK_KINDS uncounts every check of that kind (ADR-0007 rule 1).
// P307-4, proposed in PR #360 for #307, rules that a kind once shipped is never removed; this list
// is every kind ever shipped, so the first test below fails when one is removed. A runner PR adds
// its kind here and to SHIPPED_CHECK_KINDS.
const EVER_SHIPPED_CHECK_KINDS: readonly CheckKind[] = [
  "command",
  "bug-hunt",
  "rubric",
  "quiz",
  "hidden-task",
];

describe("SHIPPED_CHECK_KINDS", () => {
  it("keeps every check kind that was ever shipped", () => {
    for (const kind of EVER_SHIPPED_CHECK_KINDS) {
      expect(
        SHIPPED_CHECK_KINDS.has(kind),
        `check kind "${kind}" is no longer in SHIPPED_CHECK_KINDS: removing it uncounts every check of that kind (ADR-0007 rule 1 as amended by #101); the only-grows rule is P307-4, proposed in PR #360 for #307`,
      ).toBe(true);
    }
  });

  it("lists every shipped kind in the ever-shipped baseline", () => {
    for (const kind of SHIPPED_CHECK_KINDS) {
      expect(
        EVER_SHIPPED_CHECK_KINDS.includes(kind),
        `check kind "${kind}" is shipped but missing from EVER_SHIPPED_CHECK_KINDS in shipped-kinds.test.ts: add it there in the same PR so its later removal is caught`,
      ).toBe(true);
    }
  });
});
