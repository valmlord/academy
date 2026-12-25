import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tableOfContentsHeading } from "@/lib/copy";
import { LessonContents } from "./toc";

const SECTIONS = [
  { id: "sec-1", text: "Part one" },
  { id: "sec-2", text: "Part two" },
];

describe("LessonContents", () => {
  const scrollIntoView = vi.fn();
  beforeEach(() => {
    // jsdom does not implement it.
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    scrollIntoView.mockClear();
  });

  function row(): HTMLElement {
    return screen.getByRole("button", { name: tableOfContentsHeading });
  }

  it("is closed at first and opens the list its row names in place", () => {
    render(<LessonContents sections={SECTIONS} />);
    const list = document.getElementById(row().getAttribute("aria-controls") ?? "");
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).toBeNull();

    fireEvent.click(row());

    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("list")).toBe(list);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Part one",
      "Part two",
    ]);
  });

  it("focuses the section's heading, adds no hash and stays open", () => {
    render(
      <>
        <LessonContents sections={SECTIONS} />
        <h2 id="sec-2" tabIndex={-1}>
          Part two
        </h2>
      </>,
    );
    fireEvent.click(row());

    // fireEvent answers false when the default action, here the jump to the hash, was prevented.
    const isFollowed = fireEvent.click(screen.getByRole("link", { name: "Part two" }));

    expect(isFollowed).toBe(false);
    const heading = screen.getByRole("heading", { name: "Part two" });
    expect(heading).toHaveFocus();
    expect(scrollIntoView.mock.contexts).toEqual([heading]);
    expect(row()).toHaveAttribute("aria-expanded", "true");
  });

  it("draws nothing for a text without sections", () => {
    const { container } = render(<LessonContents sections={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
