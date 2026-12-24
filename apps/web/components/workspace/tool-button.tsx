"use client";

import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import { Toolbar } from "radix-ui";
import { type ComponentProps, type ReactElement, useId } from "react";
import { type TooltipSide, useTooltip } from "@/components/ui/tooltip";

// design/system/proto.css `.tool-button`: an icon button of a toolbar, named by `aria-label`, with its label and a
// second line in a tooltip. A button that does nothing now is `aria-disabled`, never `disabled`, so it keeps its place
// in the arrow keys and its reason can be read (R1, A764-7). The other props reach the button, so a Radix trigger can
// wrap it with `asChild`.

export interface ToolButtonProps extends Omit<ComponentProps<"button">, "aria-label" | "disabled"> {
  label: string;
  icon: LucideIcon;
  side: TooltipSide;
  /** The tooltip's second line, which is also the button's description: a reason or a state. */
  note?: string | null;
  isDisabled?: boolean;
  isPrimary?: boolean;
  /** `sm` is the 24px button of the file tree. */
  size?: "default" | "sm";
}

const BUTTON_CLASS_NAME =
  "inline-grid flex-none cursor-pointer place-content-center border border-transparent bg-transparent p-0 text-foreground hover:bg-accent aria-pressed:border-input aria-pressed:bg-background aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground max-lg:scroll-my-16 [&_svg]:size-4";

export function ToolButton({
  label,
  icon: Icon,
  side,
  note = null,
  isDisabled = false,
  isPrimary = false,
  size = "default",
  className,
  onClick,
  onPointerDown,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: ToolButtonProps): ReactElement {
  const noteId = useId();
  const { anchorProps, tipProps } = useTooltip(side);
  // An open menu or panel of the same button takes the tooltip's place.
  const isExpanded = props["aria-expanded"] === true || props["aria-expanded"] === "true";
  return (
    <div
      className="tool-anchor"
      onPointerEnter={anchorProps.onPointerEnter}
      onPointerLeave={anchorProps.onPointerLeave}
    >
      <Toolbar.Button
        {...props}
        aria-label={label}
        aria-disabled={isDisabled ? "true" : undefined}
        aria-describedby={note === null ? undefined : noteId}
        className={cn(
          BUTTON_CLASS_NAME,
          size === "sm" ? "size-6 rounded-sm" : "size-8 rounded-md",
          isPrimary && !isDisabled && "text-primary",
          className,
        )}
        onClick={(event) => {
          anchorProps.onClick(event);
          if (!isDisabled) onClick?.(event);
        }}
        onPointerDown={(event) => {
          anchorProps.onPointerDown(event);
          onPointerDown?.(event);
        }}
        onFocus={(event) => {
          anchorProps.onFocus(event);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          anchorProps.onBlur();
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          anchorProps.onKeyDown(event);
          onKeyDown?.(event);
        }}
      >
        <Icon aria-hidden />
      </Toolbar.Button>
      <span {...tipProps} hidden={tipProps.hidden || isExpanded}>
        {label}
        {note !== null && (
          <span id={noteId} className="block">
            {note}
          </span>
        )}
      </span>
    </div>
  );
}
