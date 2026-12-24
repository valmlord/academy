import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  environmentNotRunningReason,
  filesHeading,
  newFileLabel,
  refreshFilesLabel,
} from "@/lib/copy";
import { FilesRegion } from "./files-region";

describe("FilesRegion", () => {
  it("names its region and keeps every tool disabled with its reason as the description", () => {
    render(<FilesRegion />);

    const region = screen.getByRole("region", { name: filesHeading });
    const tools = within(within(region).getByRole("toolbar", { name: filesHeading })).getAllByRole(
      "button",
    );
    expect(tools).toHaveLength(5);
    for (const tool of tools) {
      expect(tool).toHaveAttribute("aria-disabled", "true");
      expect(tool).toHaveAccessibleDescription(environmentNotRunningReason);
    }
  });

  it("shows the reason of a disabled tool on a press", () => {
    render(<FilesRegion />);
    const tool = screen.getByRole("button", { name: refreshFilesLabel });

    fireEvent.click(tool);

    expect(screen.getByRole("tooltip")).toHaveTextContent(
      `${refreshFilesLabel}${environmentNotRunningReason}`,
    );
  });

  it("is one Tab stop that lands on the first tool", () => {
    render(<FilesRegion />);

    screen.getByRole("toolbar").focus();

    expect(screen.getByRole("button", { name: newFileLabel })).toHaveFocus();
  });
});
