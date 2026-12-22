"use client";

import { type ReactElement, type RefObject, useEffect, useId, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  actionsMenuLabel,
  cancelLabel,
  resetConfirmLabel,
  resetDialogDescription,
  resetDialogTitle,
  resetWorkspaceLabel,
  restartEnvironmentLabel,
  screenReaderModeLabel,
} from "@/lib/copy";

// The environment's actions menu and the reset confirmation (design/flows/lesson-environment.md F11,
// acceptance.md AC11). The menu stays modal: while it is open the rest of the page is hidden from assistive
// technology (acceptance.md AC52), which #36's quiz relies on.

export interface ActionsMenuProps {
  /** Why restart and reset are unavailable (ia.md R1), or null when they are available. */
  disabledReason: string | null;
  isScreenReaderMode: boolean;
  onRestart(): void;
  onReset(): void;
  onScreenReaderModeChange(isOn: boolean): void;
  /** The trigger, which the panel focuses after a status action (AC12). */
  triggerRef: RefObject<HTMLButtonElement | null>;
}

export function ActionsMenu({
  disabledReason,
  isScreenReaderMode,
  onRestart,
  onReset,
  onScreenReaderModeChange,
  triggerRef,
}: ActionsMenuProps): ReactElement {
  const [isResetOpen, setIsResetOpen] = useState(false);
  // Set by the reset item; the dialog opens once the menu has closed, so the two modal layers never overlap.
  const isDialogPendingRef = useRef(false);
  const isUnavailable = disabledReason !== null;
  // Radix calls the menu's close handler a tick after the select, from the last render's closure; a stop or a
  // check run in that tick must still keep the dialog shut, so the handler reads this ref.
  const isUnavailableRef = useRef(isUnavailable);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // A stop or a check run the page learns of while the dialog is open would leave a reset button that does nothing
  // or is refused: close it, and the dialog's close handler puts focus on the trigger (R2).
  useEffect(() => {
    isUnavailableRef.current = isUnavailable;
    if (isUnavailable) setIsResetOpen(false);
  }, [isUnavailable]);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} type="button" variant="outline" size="sm">
            {actionsMenuLabel}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={() => {
            if (!isDialogPendingRef.current) return;
            isDialogPendingRef.current = false;
            if (!isUnavailableRef.current) setIsResetOpen(true);
          }}
        >
          <ActionItem
            label={restartEnvironmentLabel}
            reason={disabledReason}
            onSelect={onRestart}
          />
          <ActionItem
            label={resetWorkspaceLabel}
            reason={disabledReason}
            onSelect={() => {
              isDialogPendingRef.current = true;
            }}
          />
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={isScreenReaderMode}
            onCheckedChange={(checked) => onScreenReaderModeChange(checked === true)}
          >
            {screenReaderModeLabel}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={isResetOpen} onOpenChange={setIsResetOpen}>
        <AlertDialogContent
          // Radix focuses Cancel with `preventScroll`; a dialog shorter than its content (320x200) must scroll
          // it into view, which a plain focus() does. Radix's handler is skipped after preventDefault.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelRef.current?.focus();
          }}
          // Esc, Cancel, Reset and a close by a stop or a check run all end on the trigger (AC11), whatever Radix
          // recorded.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <AlertDialogTitle>{resetDialogTitle}</AlertDialogTitle>
          <AlertDialogDescription>{resetDialogDescription}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel ref={cancelRef}>{cancelLabel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onReset}>
              {resetConfirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * A menu item that stays focusable while unavailable (R1): `aria-disabled` with its reason as the description,
 * never Radix's `disabled`, which roving focus skips. Selecting it then does nothing and keeps the menu open.
 */
function ActionItem({
  label,
  reason,
  onSelect,
}: {
  label: string;
  reason: string | null;
  onSelect(): void;
}): ReactElement {
  const reasonId = useId();
  if (reason === null) {
    return <DropdownMenuItem onSelect={onSelect}>{label}</DropdownMenuItem>;
  }
  return (
    <DropdownMenuItem
      aria-disabled="true"
      aria-describedby={reasonId}
      onSelect={(event) => event.preventDefault()}
    >
      <span className="flex flex-col">
        {label}
        <span id={reasonId} aria-hidden className="text-xs text-muted-foreground">
          {reason}
        </span>
      </span>
    </DropdownMenuItem>
  );
}
