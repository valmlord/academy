import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readStoredDark, THEME_STORAGE_KEY, themeScript, writeStoredDark } from "./theme";

// The stored theme choice: only the exact "dark" is dark, and storage that is missing, blocked or full never
// throws out of the read, the write or the head script.

/** A storage whose reads or writes throw the DOMException a browser throws. */
class ThrowingStorage implements Storage {
  readonly length = 0;
  readonly #getError: DOMException | null;
  readonly #setError: DOMException | null;

  constructor(errors: { get?: DOMException; set?: DOMException }) {
    this.#getError = errors.get ?? null;
    this.#setError = errors.set ?? null;
  }

  clear(): void {}

  getItem(_key: string): string | null {
    if (this.#getError !== null) throw this.#getError;
    return null;
  }

  key(_index: number): string | null {
    return null;
  }

  removeItem(_key: string): void {}

  setItem(_key: string, _value: string): void {
    if (this.#setError !== null) throw this.#setError;
  }
}

const securityError = (): DOMException => new DOMException("storage is blocked", "SecurityError");
const blockedStorage = (): Storage => {
  throw securityError();
};
const html = document.documentElement;

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute("class");
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  html.removeAttribute("class");
});

describe("readStoredDark", () => {
  it("reads dark only from the exact stored dark", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");

    expect(readStoredDark(() => localStorage)).toBe(true);
  });

  it.each(["light", "Dark", "dark ", ""])("reads light from the stored value %j", (stored) => {
    localStorage.setItem(THEME_STORAGE_KEY, stored);

    expect(readStoredDark(() => localStorage)).toBe(false);
  });

  it("reads light from empty storage", () => {
    expect(readStoredDark(() => localStorage)).toBe(false);
  });

  it("reads light when the storage getter throws", () => {
    expect(readStoredDark(blockedStorage)).toBe(false);
  });

  it("reads light when getItem throws", () => {
    const storage = new ThrowingStorage({ get: securityError() });

    expect(readStoredDark(() => storage)).toBe(false);
  });
});

describe("writeStoredDark", () => {
  it("stores dark and then light, and reports both as saved", () => {
    expect(writeStoredDark(() => localStorage, true)).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    expect(writeStoredDark(() => localStorage, false)).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("reports not saved when setItem throws", () => {
    const storage = new ThrowingStorage({
      set: new DOMException("quota exceeded", "QuotaExceededError"),
    });

    expect(writeStoredDark(() => storage, true)).toBe(false);
  });

  it("reports not saved when the storage getter throws", () => {
    expect(writeStoredDark(blockedStorage, true)).toBe(false);
  });
});

describe("themeScript", () => {
  // The exported string is what the root layout inlines in <head>, so running it here runs the real script.
  const runThemeScript = (): void => {
    new Function(themeScript)();
  };

  it("adds the dark class when dark is stored", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "dark");

    runThemeScript();

    expect(html).toHaveClass("dark");
  });

  it("adds no class when light is stored", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "light");

    runThemeScript();

    expect(html).not.toHaveClass("dark");
  });

  it("adds no class and does not throw when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw securityError();
    });

    expect(runThemeScript).not.toThrow();
    expect(html).not.toHaveClass("dark");
  });

  it("never reads the system colour scheme", () => {
    expect(themeScript).not.toContain("matchMedia");
  });
});
