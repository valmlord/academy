"use client";

import type * as React from "react";
import { type PointerEvent, type KeyboardEvent as ReactKeyboardEvent, useRef } from "react";
import {
  dragSplit,
  isClick,
  keyedSplit,
  nextPreset,
  type SplitAxis,
  type SplitRange,
  splitTravel,
} from "@/components/lesson/split";

// Mirrors design/system/proto.css `.workspace-split` and `.workspace-split-grip`, written in the app (D5; ADR-0003
// amendment #106): the separator on the line between two regions, with proto.js's pointer and key rules. globals.css
// draws and places it. No double-click handler: two presses on the handle cycle twice.

export interface ResizableHandleProps {
  /** The share the handle sets, in whole percent of the layout along `axis` (split.ts). */
  value: number;
  range: SplitRange;
  axis: SplitAxis;
  /** The values a click or Enter steps through. */
  presets: readonly number[];
  onValueChange(value: number): void;
  label: string;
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

export function ResizableHandle({
  value,
  range,
  axis,
  presets,
  onValueChange,
  label,
  layoutLength,
}: ResizableHandleProps): React.JSX.Element {
  const dragRef = useRef<Drag | null>(null);

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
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
      className="workspace-split"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
    >
      <span aria-hidden className="workspace-split-grip" />
    </div>
  );
}
