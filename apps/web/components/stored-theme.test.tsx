import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { StoredTheme } from "./stored-theme";

const html = document.documentElement;

describe("StoredTheme", () => {
  // A client-rendered document's <html> starts with no attribute: React's mount removed them.
  beforeEach(() => {
    html.removeAttribute("class");
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    html.removeAttribute("class");
    window.localStorage.clear();
  });

  it("puts the dark class on <html> when dark is stored", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");

    render(<StoredTheme />);

    expect(html).toHaveClass("dark");
  });

  it("removes a stale dark class when light is stored", () => {
    html.classList.add("dark");
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");

    render(<StoredTheme />);

    expect(html).not.toHaveClass("dark");
  });

  it("leaves the page light when reading storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("storage blocked", "SecurityError");
    });

    render(<StoredTheme />);

    expect(html).not.toHaveClass("dark");
  });
});
