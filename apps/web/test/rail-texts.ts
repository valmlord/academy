import { screen, within } from "@testing-library/react";
import { moduleNavigationLabel } from "@/lib/copy";

class NoRailControlsError extends Error {
  constructor(place: string) {
    super(`no rail controls in ${place}`);
    this.name = "NoRailControlsError";
  }
}

/** The text of the rail's controls in document order, in each of the two places a step page draws them. */
export function railTexts(): { header: string; rail: string } {
  const textIn = (place: HTMLElement, name: string): string => {
    const text = within(place).getByRole("button", { name: new RegExp(moduleNavigationLabel) })
      .parentElement?.textContent;
    if (text == null) throw new NoRailControlsError(name);
    return text;
  };
  return {
    header: textIn(screen.getByRole("main"), "main"),
    rail: textIn(screen.getByRole("navigation", { name: moduleNavigationLabel }), "the rail"),
  };
}
