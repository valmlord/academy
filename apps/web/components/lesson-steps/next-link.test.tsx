import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openCourseLabel, stepNextLabel } from "@/lib/copy";
import { NextLink } from "./next-link";

describe("NextLink", () => {
  it("links the next step with the arrow after the word, in the variant asked for", () => {
    render(
      <NextLink
        target={{ kind: "step", lessonId: "l", step: "quiz", href: "/courses/c/lessons/l/quiz" }}
        variant="outline"
      />,
    );

    const link = screen.getByRole("link", { name: stepNextLabel });
    expect(link).toHaveAttribute("href", "/courses/c/lessons/l/quiz");
    expect(link).toHaveAttribute("data-variant", "outline");
    expect(link.lastElementChild?.tagName.toLowerCase()).toBe("svg");
  });

  it("reads the open-course label with no arrow on the course's last step", () => {
    render(<NextLink target={{ kind: "course", href: "/courses/c" }} variant="default" />);

    const link = screen.getByRole("link", { name: openCourseLabel });
    expect(link).toHaveAttribute("href", "/courses/c");
    expect(link.querySelector("svg")).toBeNull();
  });

  // fireEvent answers false when the default action, here the navigation, was prevented.
  it.each([
    ["does not follow the second click of a double click", { detail: 2 }, false],
    ["follows a single click", { detail: 1 }, true],
    ["follows a keyboard press", { detail: 0 }, true],
    ["leaves a repeated click with Command to the browser", { detail: 2, metaKey: true }, true],
    ["leaves a repeated click with Control to the browser", { detail: 2, ctrlKey: true }, true],
    ["leaves a repeated click with Shift to the browser", { detail: 2, shiftKey: true }, true],
    ["leaves a repeated click with Alt to the browser", { detail: 2, altKey: true }, true],
  ])("%s", (_label, init, isFollowed) => {
    render(<NextLink target={{ kind: "course", href: "#course" }} variant="default" />);

    expect(fireEvent.click(screen.getByRole("link"), init)).toBe(isFollowed);
  });
});
