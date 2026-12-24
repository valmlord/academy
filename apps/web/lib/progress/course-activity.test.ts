// @vitest-environment node
import { expect, it } from "vitest";
import { settleCourseActivityRead } from "./course-activity";

it("answers no activity and logs the error's name and code but not its message when the read throws", async () => {
  const error = Object.assign(new Error("secret-token in message"), { code: "57014" });
  const lines: string[] = [];

  const activity = await settleCourseActivityRead(
    async () => {
      throw error;
    },
    (line) => lines.push(line),
  );

  expect(activity).toEqual(new Map());
  expect(lines).toEqual(["web: course activity read failed: Error (57014)"]);
});
