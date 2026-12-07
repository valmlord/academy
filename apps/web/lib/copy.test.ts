// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  checksPassedStatus,
  closedChecksNote,
  type KeyHintPart,
  lastAttemptChecksNote,
  lessonNotPassedStatus,
  lessonPassedCountStatus,
  regionKeyHint,
  regionKeyHintMac,
  regionKeyHintMacParts,
  regionKeyHintParts,
  runnerErrorChecksNote,
} from "./copy";

// The key hint is rendered from its parts with nothing between them, so the hint's textContent is the joined
// parts; e2e/terminal.spec.ts compares that textContent with the string exactly.

function joined(parts: readonly KeyHintPart[]): string {
  return parts.map((part) => part.text).join("");
}

describe("key hint parts", () => {
  it("join to the key hint exactly", () => {
    expect(joined(regionKeyHintParts)).toBe(regionKeyHint);
  });

  it("join to the macOS key hint exactly", () => {
    expect(joined(regionKeyHintMacParts)).toBe(regionKeyHintMac);
  });
});

// The expected strings are the examples of design/flows/checks.md "Check bar status line".
describe("check bar status builders", () => {
  it.each([
    {
      id: "U-copy-1a",
      call: "checksPassedStatus(0, 1)",
      text: checksPassedStatus(0, 1),
      example: "Пройдено: 0 из 1",
    },
    {
      id: "U-copy-1b",
      call: "lessonPassedCountStatus(1, 2)",
      text: lessonPassedCountStatus(1, 2),
      example: "Урок пройден. Пройдено: 1 из 2",
    },
    {
      id: "U-copy-1c",
      call: "lessonNotPassedStatus(2, 3)",
      text: lessonNotPassedStatus(2, 3),
      example: "Урок завершён: не пройден. Пройдено: 2 из 3",
    },
    {
      id: "U-copy-1d",
      call: "closedChecksNote(1)",
      text: closedChecksNote(1),
      example: "Закрытых проверок: 1",
    },
    {
      id: "U-copy-1e",
      call: "lastAttemptChecksNote(2)",
      text: lastAttemptChecksNote(2),
      example: "Проверок на последней попытке: 2",
    },
    {
      id: "U-copy-1f",
      call: "runnerErrorChecksNote(1)",
      text: runnerErrorChecksNote(1),
      example: "Проверок со сбоем: 1",
    },
  ])("$id $call equals the checks.md example", ({ text, example }) => {
    expect(text).toBe(example);
  });
});
