// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  InvalidPublicOriginError,
  PUBLIC_ORIGIN_RULES,
  readPublicOrigin,
} from "./public-origin.ts";

// U-origin: every row of the case file goes through the real reader. The schema is the file's contract,
// because a second implementation reads the same rows; a row of another shape fails the whole file.

const caseRowSchema = z.discriminatedUnion("accepted", [
  z.strictObject({ input: z.string(), accepted: z.literal(true), host: z.string() }),
  z.strictObject({
    input: z.string(),
    accepted: z.literal(false),
    rule: z.enum(PUBLIC_ORIGIN_RULES),
  }),
]);

const rows = z
  .array(caseRowSchema)
  .parse(JSON.parse(readFileSync(new URL("./public-origin.cases.json", import.meta.url), "utf8")));
const acceptedRows = rows.flatMap((row) => (row.accepted ? [row] : []));
const refusedRows = rows.flatMap((row) => (row.accepted ? [] : [row]));

function thrownBy(read: () => unknown): unknown {
  try {
    read();
  } catch (error: unknown) {
    return error;
  }
  return undefined;
}

describe("readPublicOrigin (U-origin)", () => {
  it.each(acceptedRows)("accepts $input with host $host", ({ input, host }) => {
    const result = readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: input });

    expect(result).toEqual({ origin: input, host });
  });

  it.each(refusedRows)(
    "refuses $input by rule $rule without the value in the message",
    ({ input, rule }) => {
      const error = thrownBy(() => readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: input }));

      expect(error).toBeInstanceOf(InvalidPublicOriginError);
      if (!(error instanceof InvalidPublicOriginError)) return;
      expect(error.rule).toBe(rule);
      expect(error.name).toBe("InvalidPublicOriginError");
      expect(error.message).toBe(`ACADEMY_PUBLIC_ORIGIN is invalid: ${rule}`);
      expect(error.message).not.toContain(input);
    },
  );

  it.each([undefined, ""])("reads %s as no public origin", (value) => {
    const result = readPublicOrigin({ ACADEMY_PUBLIC_ORIGIN: value });

    expect(result).toBeNull();
  });

  it("names every rule word in at least one row", () => {
    const named = new Set(refusedRows.map((row) => row.rule));

    expect(named).toEqual(new Set(PUBLIC_ORIGIN_RULES));
  });
});
