"use client";

import type * as React from "react";
import { type PointerEvent, type KeyboardEvent as ReactKeyboardEvent, useRef } from "react";
import {
  dragSplit,
  isClick,
  keyedSplit,
  nextPreset,
  SPLIT_PRESETS,
  type SplitAxis,
  type SplitRange,
  splitTravel,
} from "@/components/lesson/split";
import { useTooltip } from "@/components/ui/tooltip";

// Mirrors design/system/proto.css `.resizable-handle` and `.resizable-handle-grip`, written in the app (D5; ADR-0003
// amendment #106): the separator between two regions, with proto.js's pointer and key rules. No `flex` or
// `hidden` in its classes: the lesson layout's unlayered CSS sets its `display` per width (#106 design 2.2.3), and
// a utility for the same property would compete with it. No double-click handler: two presses on the handle cycle
// twice.

export interface ResizableHandleProps {
  /** The share the handle sets, in whole percent of the layout along `axis` (split.ts). */
  value: number;
  range: SplitRange;
  axis?: SplitAxis;
  /** The values a click or Enter steps through. */
  presets?: readonly number[];
  onValueChange(value: number): void;
  label: string;
  /** The tooltip's text, which is also the handle's accessible description. */
  tooltip?: string;
  /** The layout's current length along `axis` in px, read when a drag moves. */
  layoutLength(): number;
}

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  startValue: number;
  isMoved: boolean;
}

// A primary-button press (PointerEvent.button 0); a right or middle press starts no drag.
const PRIMARY_BUTTON = 0;

const HANDLE_CLASS_NAME =
  "resizable-handle group relative z-[1] touch-none items-center justify-center bg-transparent before:absolute before:bg-border before:content-['']";
const AXIS_CLASS_NAME: Record<SplitAxis, { handle: string; grip: string }> = {
  x: {
    handle: "min-w-6 cursor-col-resize before:inset-y-0 before:left-1/2 before:w-px",
    grip: "h-6 w-3",
  },
  y: {
    handle: "min-h-6 cursor-row-resize before:inset-x-0 before:top-1/2 before:h-px",
    grip: "h-3 w-6",
  },
};

export function ResizableHandle({
  value,
  range,
  axis = "x",
  presets = SPLIT_PRESETS,
  onValueChange,
  label,
  tooltip,
  layoutLength,
}: ResizableHandleProps): React.JSX.Element {
  const dragRef = useRef<Drag | null>(null);
  const { anchorProps, tipProps } = useTooltip();

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    anchorProps.onPointerDown(event);
    if (event.button !== PRIMARY_BUTTON) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startValue: value,
      isMoved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const travel = splitTravel(event.clientX - drag.startX, event.clientY - drag.startY, axis);
    if (!drag.isMoved && isClick(travel)) return;
    drag.isMoved = true;
    onValueChange(dragSplit(drag.startValue, travel, layoutLength(), range));
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (!drag.isMoved) onValueChange(nextPreset(value, range, presets));
    // proto.js: the handle takes focus after a press, so the keys work next.
    event.currentTarget.focus();
  }

  function onPointerCancel(): void {
    dragRef.current = null;
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    anchorProps.onKeyDown(event);
    const next = keyedSplit(event.key, value, range, axis, presets);
    if (next === null) return;
    event.preventDefault();
    onValueChange(next);
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      // The orientation of the line, not of its movement.
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={value}
      aria-valuetext={`${value} %`}
      aria-describedby={tooltip === undefined ? undefined : anchorProps["aria-describedby"]}
      className={`${HANDLE_CLASS_NAME} ${AXIS_CLASS_NAME[axis].handle}`}
      onPointerEnter={anchorProps.onPointerEnter}
      onPointerLeave={anchorProps.onPointerLeave}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onFocus={anchorProps.onFocus}
      onBlur={anchorProps.onBlur}
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden
        className={`relative rounded-sm border border-input bg-background group-hover:border-ring group-focus-visible:border-ring ${AXIS_CLASS_NAME[axis].grip}`}
      />
      {tooltip !== undefined && <span {...tipProps}>{tooltip}</span>}
    </div>
  );
}
