import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { darkSchemeLabel } from "@/lib/copy";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { ThemeToggle } from "./theme-toggle";

const html = document.documentElement;

function toggle(): HTMLElement {
  return screen.getByRole("button", { name: darkSchemeLabel });
}

// The pressed state follows the class through a MutationObserver, whose callback is a microtask: the act awaits
// it, as the browser runs it before the next paint.
async function press(): Promise<void> {
  await act(async () => {
    fireEvent.click(toggle());
  });
}

describe("ThemeToggle", () => {
  beforeEach(() => {
    html.removeAttribute("class");
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    html.removeAttribute("class");
    localStorage.clear();
  });

  it("is not pressed on a light page", () => {
    render(<ThemeToggle />);

    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("is pressed when the page is already dark at render", () => {
    html.classList.add("dark");

    render(<ThemeToggle />);

    expect(toggle()).toHaveAttribute("aria-pressed", "true");
  });

  it("follows a dark class another writer sets or removes after render", async () => {
    render(<ThemeToggle />);

    await act(async () => {
      html.classList.add("dark");
    });
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    await act(async () => {
      html.classList.remove("dark");
    });

    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("turns the page dark and stores dark on a press, then light on the next press", async () => {
    render(<ThemeToggle />);

    await press();
    expect(html).toHaveClass("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    await press();

    expect(html).not.toHaveClass("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
  });

  it("still turns the page dark when storage refuses the write", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota exceeded", "QuotaExceededError");
    });
    render(<ThemeToggle />);

    await press();

    expect(html).toHaveClass("dark");
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
  });
});
