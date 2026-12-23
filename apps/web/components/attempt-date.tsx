"use client";

import { type ReactElement, useSyncExternalStore } from "react";
import { FieldJoint } from "@/components/field-joint";
import { formatAttemptDate } from "@/components/lesson/attempt-history-view";

// An attempt's start in the learner's local time (A72), shared by the attempt history and the dashboard's mentor
// remarks. The server's zone is not the learner's, so the date and the joint after it render only after hydration.

function subscribeToNothing(): () => void {
  return () => undefined;
}

/**
 * False in the server render and in hydration, true after, so a date in the browser's zone never
 * differs from the server's HTML.
 */
function useIsHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

export function AttemptDate({ startedAtIso }: { startedAtIso: string }): ReactElement {
  const isHydrated = useIsHydrated();
  return (
    <>
      <time dateTime={startedAtIso}>
        {isHydrated ? formatAttemptDate(new Date(startedAtIso), new Date()) : null}
      </time>
      {isHydrated ? <FieldJoint /> : null}
    </>
  );
}
