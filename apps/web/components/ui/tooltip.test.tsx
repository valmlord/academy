import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTooltip } from "./tooltip";

function Trigger({ isDisabled }: { isDisabled: boolean }): React.JSX.Element {
  const { anchorProps, tipProps } = useTooltip("left");
  return (
    <button type="button" aria-disabled={isDisabled} {...anchorProps}>
      tool
      <span {...tipProps}>reason</span>
    </button>
  );
}

function tip(): HTMLElement {
  return screen.getByRole("tooltip", { hidden: true });
}

/** The events a finger sends: the pointer leaves when it is lifted, before the click. */
function tap(button: HTMLElement): void {
  fireEvent.pointerEnter(button);
  fireEvent.pointerDown(button);
  fireEvent.pointerUp(button);
  fireEvent.pointerLeave(button);
  fireEvent.click(button);
}

describe("useTooltip", () => {
  it("shows the tip of a disabled trigger on a tap and closes it on Esc", () => {
    render(<Trigger isDisabled />);

    tap(screen.getByRole("button"));
    expect(tip()).toBeVisible();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(tip()).not.toBeVisible();
  });

  it("keeps the tip of a disabled trigger open over a mouse press", () => {
    render(<Trigger isDisabled />);
    const button = screen.getByRole("button");
    fireEvent.pointerEnter(button);

    fireEvent.pointerDown(button);

    expect(tip()).toBeVisible();
  });

  it("closes the tip of an enabled trigger on a press", () => {
    render(<Trigger isDisabled={false} />);
    const button = screen.getByRole("button");
    fireEvent.pointerEnter(button);
    expect(tip()).toBeVisible();

    fireEvent.pointerDown(button);
    fireEvent.click(button);

    expect(tip()).not.toBeVisible();
  });
});
