// @vitest-environment node
import { expect, it } from "vitest";
import { settleCheckMarksRead } from "./check-marks";

it("returns failed and logs the error's name and code but not its message when the marks read throws", async () => {
  const error = Object.assign(new Error("secret-token in message"), { code: "57014" });
  const lines: string[] = [];

  const settled = await settleCheckMarksRead(
    async () => {
      throw error;
    },
    (line) => lines.push(line),
  );

  expect(settled).toEqual({ kind: "failed" });
  expect(lines).toEqual(["web: check marks read failed: Error (57014)"]);
});
