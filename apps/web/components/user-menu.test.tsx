import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signOutLabel } from "@/lib/copy";
import { quizDraftKey } from "./quiz/quiz-draft";
import { UserMenu } from "./user-menu";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const EMAIL = "learner@example.com";

afterEach(() => {
  window.sessionStorage.clear();
});

describe("UserMenu", () => {
  it("clears the quiz drafts of this tab on an explicit sign-out and keeps other session values", () => {
    const signOut = vi.fn(() => new Promise<never>(() => {}));
    window.sessionStorage.setItem(quizDraftKey("user", "course", "lesson"), "{}");
    window.sessionStorage.setItem("unrelated", "kept");
    render(<UserMenu email={EMAIL} signOut={signOut} />);
    fireEvent.keyDown(screen.getByRole("button", { name: EMAIL }), { key: "Enter" });

    fireEvent.click(screen.getByRole("menuitem", { name: signOutLabel }));

    expect(signOut).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(quizDraftKey("user", "course", "lesson"))).toBeNull();
    expect(window.sessionStorage.getItem("unrelated")).toBe("kept");
  });
});
