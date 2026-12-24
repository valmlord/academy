import { beforeEach, describe, expect, it } from "vitest";
import { BOTTOM_TAB_CHOICE, readStoredChoice, writeStoredChoice } from "./stored-choice";

const blockedStorage = (): Storage => {
  throw new DOMException("storage is blocked", "SecurityError");
};

beforeEach(() => {
  localStorage.clear();
});

describe("readStoredChoice", () => {
  it("gives the fallback when nothing is stored", () => {
    expect(readStoredChoice(() => localStorage, BOTTOM_TAB_CHOICE)).toBe("guide");
  });

  it("gives back what was written", () => {
    const isSaved = writeStoredChoice(() => localStorage, BOTTOM_TAB_CHOICE, "terminal-1");

    expect(isSaved).toBe(true);
    expect(readStoredChoice(() => localStorage, BOTTOM_TAB_CHOICE)).toBe("terminal-1");
  });

  it.each(["", "terminal-3", "TASK", "toString"])("gives the fallback for a stored %j", (value) => {
    localStorage.setItem(BOTTOM_TAB_CHOICE.key, value);

    expect(readStoredChoice(() => localStorage, BOTTOM_TAB_CHOICE)).toBe("guide");
  });

  it("gives the fallback when the browser blocks storage", () => {
    expect(readStoredChoice(blockedStorage, BOTTOM_TAB_CHOICE)).toBe("guide");
  });
});

describe("writeStoredChoice", () => {
  it("answers not saved without throwing when the browser blocks storage", () => {
    expect(writeStoredChoice(blockedStorage, BOTTOM_TAB_CHOICE, "task")).toBe(false);
  });
});
