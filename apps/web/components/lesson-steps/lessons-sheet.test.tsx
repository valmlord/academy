import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { closeLabel, moduleLessonsHeading } from "@/lib/copy";
import { LessonsSheet } from "./lessons-sheet";

// jsdom follows no link; the press itself is what closes the Sheet.
function renderSheet(): HTMLElement {
  render(
    <LessonsSheet>
      <p>module line</p>
      <ol>
        <li>
          <a href="#first">first lesson</a>
        </li>
        <li>
          <a href="#second">second lesson</a>
        </li>
      </ol>
    </LessonsSheet>,
  );
  return screen.getByRole("button", { name: moduleLessonsHeading });
}

async function open(trigger: HTMLElement): Promise<HTMLElement> {
  await act(async () => {
    fireEvent.click(trigger);
  });
  return screen.getByRole("dialog", { name: moduleLessonsHeading });
}

describe("LessonsSheet", () => {
  it("opens a dialog named like its button, with focus on the first link", async () => {
    const trigger = renderSheet();

    await open(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "first lesson" }));
  });

  it("closes at a link press and gives focus back to its button", async () => {
    const trigger = renderSheet();
    await open(trigger);

    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "second lesson" }));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    // Radix gives focus back on a timer after the content unmounts.
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("stays open at a press beside the links", async () => {
    const trigger = renderSheet();
    await open(trigger);

    await act(async () => {
      fireEvent.click(screen.getByText("module line"));
    });

    expect(screen.getByRole("dialog", { name: moduleLessonsHeading })).toBeInTheDocument();
  });

  it("ends the dialog with the shared Sheet's close button named by closeLabel, after the list (D8)", async () => {
    const dialog = await open(renderSheet());

    const focusable = dialog.querySelectorAll("a, button");
    expect(focusable[focusable.length - 1]).toBe(
      within(dialog).getByRole("button", { name: closeLabel }),
    );
  });
});
