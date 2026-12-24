"use client";

import { cn } from "cn";
import { type ReactElement, useId } from "react";
import { useStepState } from "@/components/lesson-steps/step-state-context";
import { Button } from "@/components/ui/button";
import { quizRetryLabel } from "@/lib/copy";
import { isMultiClickRepeat, preventHeldEnter } from "./repeated-press";

// "Пройти заново" (design/pages/lesson-quiz, proto.css `.rail-reason`). The page draws it twice, in the
// rail and, where the rail is not drawn, in the step header, so every id is generated. The failure
// message is plain text: both copies hold it, and the step's status element announces it once.
export function RestartQuizRow({ className }: { className?: string }): ReactElement | null {
  const reasonId = useId();
  const restart = useStepState()?.restart ?? null;
  if (restart === null) return null;
  const { disabledReason, run, errorText } = restart;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-disabled={disabledReason !== null || undefined}
        aria-describedby={disabledReason === null ? undefined : reasonId}
        // Safari does not focus a clicked button, and a failed restart leaves focus where it is.
        onKeyDown={preventHeldEnter}
        onClick={(event) => {
          event.currentTarget.focus();
          if (disabledReason === null && !isMultiClickRepeat(event)) run?.();
        }}
      >
        {quizRetryLabel}
      </Button>
      {disabledReason === null ? null : (
        <p id={reasonId} className="text-xs text-muted-foreground">
          {disabledReason}
        </p>
      )}
      {errorText === null ? null : <p className="text-xs text-destructive">{errorText}</p>}
    </div>
  );
}
