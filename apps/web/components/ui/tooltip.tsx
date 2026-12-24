"use client";

import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useId,
  useState,
} from "react";

// design/system/README.md "Tooltip" and proto.css `.tooltip-anchor`, `.tooltip`, written in the app (D6) rather
// than taken from Radix: the description must be tied by a permanent `aria-describedby` (Radix adds it only while
// open), and the tip sits inside its anchor, so the pointer can cross the gap onto it without leaving the anchor.
// Opens on hover and on keyboard focus, stays while hovered, Esc closes it without moving focus (WCAG 1.4.13); a
// press on an enabled trigger closes it, so a click's focus never pins it open. A press on an `aria-disabled`
// trigger shows it instead: its tip holds the reason, and a finger has no hover (A764-7).

/** `left` stands below its trigger under 64rem, where the tool strip it serves is a row. */
export type TooltipSide = "right" | "left" | "bottom";

export interface TooltipAnchorProps {
  "aria-describedby": string;
  onPointerEnter(): void;
  onPointerLeave(event: { currentTarget: Element }): void;
  onPointerDown(event: PointerEvent<Element>): void;
  onClick(event: MouseEvent<Element>): void;
  onFocus(event: FocusEvent<Element>): void;
  onBlur(): void;
  onKeyDown(event: KeyboardEvent<Element>): void;
}

export interface TooltipTipProps {
  id: string;
  role: "tooltip";
  hidden: boolean;
  "data-side": TooltipSide;
  className: string;
}

export interface Tooltip {
  isOpen: boolean;
  anchorProps: TooltipAnchorProps;
  tipProps: TooltipTipProps;
}

const TIP_CLASS_NAME =
  "absolute z-60 w-max max-w-64 rounded-md bg-foreground px-3 py-1.5 text-xs text-background before:absolute before:content-['']";

// proto.css `.tooltip[data-side]` and its `::before` bridge over the space-2 gap to the anchor.
const SIDE_CLASS_NAME: Record<TooltipSide, string> = {
  right:
    "top-1/2 left-[calc(100%+0.5rem)] -translate-y-1/2 before:inset-y-0 before:right-full before:w-2",
  left: "max-lg:top-[calc(100%+0.5rem)] max-lg:left-0 max-lg:before:inset-x-0 max-lg:before:bottom-full max-lg:before:h-2 lg:top-1/2 lg:right-[calc(100%+0.5rem)] lg:-translate-y-1/2 lg:before:inset-y-0 lg:before:left-full lg:before:w-2",
  bottom:
    "top-[calc(100%+0.5rem)] left-1/2 -translate-x-1/2 before:inset-x-0 before:bottom-full before:h-2",
};

/** Only keyboard focus keeps the tip open once the pointer leaves (README "Tooltip"). */
function isKeyboardFocusWithin(anchor: Element): boolean {
  const focused = document.activeElement;
  return focused !== null && anchor.contains(focused) && focused.matches(":focus-visible");
}

function isPressDisabled(trigger: Element): boolean {
  return trigger.getAttribute("aria-disabled") === "true";
}

/** Props for the trigger and for the tip; the pointer props sit on the anchor, which may be the trigger itself. */
export function useTooltip(side: TooltipSide = "right"): Tooltip {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  // Esc closes an open tip wherever focus is, as proto.js's document listener does: a tip opened by hover while
  // focus sits elsewhere must be dismissable without moving the pointer or the focus (WCAG 1.4.13).
  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(event: globalThis.KeyboardEvent): void {
      if (event.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);
  return {
    isOpen,
    anchorProps: {
      "aria-describedby": id,
      onPointerEnter: () => setIsOpen(true),
      onPointerLeave: (event) => {
        if (!isKeyboardFocusWithin(event.currentTarget)) setIsOpen(false);
      },
      onPointerDown: (event) => {
        if (!isPressDisabled(event.currentTarget)) setIsOpen(false);
      },
      // The click, not the press down: lifting a finger sends a pointer leave in between, which closes the tip.
      onClick: (event) => {
        if (isPressDisabled(event.currentTarget)) setIsOpen(true);
      },
      onFocus: (event) => {
        if (event.currentTarget.matches(":focus-visible")) setIsOpen(true);
      },
      onBlur: () => setIsOpen(false),
      onKeyDown: (event) => {
        if (event.key === "Escape") setIsOpen(false);
      },
    },
    tipProps: {
      id,
      role: "tooltip",
      hidden: !isOpen,
      "data-side": side,
      className: `${TIP_CLASS_NAME} ${SIDE_CLASS_NAME[side]}`,
    },
  };
}
