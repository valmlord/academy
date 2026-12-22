import { render, screen } from "@testing-library/react";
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
});
