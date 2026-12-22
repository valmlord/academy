import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { closeLabel, homeTitle, menuLabel } from "@/lib/copy";
import { FrameCoursesProvider } from "./frame-courses";
import { MenuSheet } from "./menu-sheet";

vi.mock("next/navigation", () => ({ usePathname: () => "/courses/x/lessons/y" }));

const COURSE = { id: "ai-for-developers", name: "AI for developers" };
const COURSES = [COURSE];

function renderSheet(): HTMLElement {
  render(
    <FrameCoursesProvider courses={COURSES}>
      <MenuSheet />
    </FrameCoursesProvider>,
  );
  return screen.getByRole("button", { name: menuLabel });
}

async function open(trigger: HTMLElement): Promise<HTMLElement> {
  await act(async () => {
    fireEvent.click(trigger);
  });
  return screen.getByRole("dialog", { name: menuLabel });
}

describe("MenuSheet", () => {
  it("is a dialog trigger, closed at first", () => {
    const trigger = renderSheet();

    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("data-frame-menu");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a dialog named by menuLabel, the list in a nav of that name, focus on the first link, close last", async () => {
    const trigger = renderSheet();

    const dialog = await open(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: menuLabel })).toBe(dialog.querySelector("nav"));
    expect(document.activeElement).toBe(screen.getByRole("link", { name: homeTitle }));
    const buttons = dialog.querySelectorAll("a, button");
    expect(buttons[buttons.length - 1]).toBe(screen.getByRole("button", { name: closeLabel }));
  });

  it("closes at a link press and gives focus back to the trigger", async () => {
    const trigger = renderSheet();
    await open(trigger);

    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: COURSE.name }));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    // Radix gives focus back on a timer after the content unmounts.
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("closes on Escape and gives focus back to the trigger", async () => {
    const trigger = renderSheet();
    const dialog = await open(trigger);

    await act(async () => {
      fireEvent.keyDown(dialog, { key: "Escape" });
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    // Radix gives focus back on a timer after the content unmounts.
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
