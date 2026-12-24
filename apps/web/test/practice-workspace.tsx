import { type ReactElement, useRef } from "react";
import type { CheckRun } from "@/components/check-bar/check-run-context";
import { CheckRunLine } from "@/components/check-bar/check-run-line";
import type { LessonLayoutContextValue } from "@/components/lesson/lesson-layout-context";
import { ToolStrip } from "@/components/workspace/tool-strip";
import type { CheckBarDisplay } from "@/lib/check-bar/status-line";

// Parts of the practice workspace for component tests that need the shared state or the run's controls without the
// whole page.

/** A layout whose environment runs, with every other call a no-op. */
export function lessonLayoutValue(
  overrides: Partial<LessonLayoutContextValue> = {},
): LessonLayoutContextValue {
  return {
    isFilesShown: true,
    chooseFilesShown: () => undefined,
    isBottomPanelShown: true,
    chooseBottomPanelShown: () => undefined,
    bottomTab: "guide",
    chooseBottomTab: () => undefined,
    openBottomPanel: () => undefined,
    environmentControls: null,
    setEnvironmentControls: () => undefined,
    checkEnvironment: "running",
    setCheckEnvironment: () => undefined,
    openCheckResults: () => undefined,
    setOpenCheckResults: () => undefined,
    checkView: null,
    setCheckView: () => undefined,
    attachCheckRun: () => undefined,
    setAttachCheckRun: () => undefined,
    retryCheckStateRead: () => undefined,
    setRetryCheckStateRead: () => undefined,
    ...overrides,
  };
}

/** A check run that waits for its first press; `display` and the rest as a test needs them. */
export function checkRunValue({
  display,
  ...overrides
}: Partial<Omit<CheckRun, "display">> & { display?: Partial<CheckBarDisplay> } = {}): CheckRun {
  return {
    display: {
      runChecksReason: null,
      isSpinnerShown: false,
      isTimerShown: false,
      isReconnectShown: false,
      ...display,
    },
    text: "",
    line: { summary: "empty", text: "" },
    quizLinkHref: null,
    runStartedAt: null,
    runChecks: () => undefined,
    reconnect: () => undefined,
    ...overrides,
  };
}

export interface StripProps {
  isNarrow?: boolean;
  hasEnvironment?: boolean;
}

/** The tool strip alone, in its place from 64rem up unless told otherwise. */
export function Strip({ isNarrow = false, hasEnvironment = true }: StripProps): ReactElement {
  const leftToolRef = useRef<string | null>(null);
  return (
    <ToolStrip isNarrow={isNarrow} hasEnvironment={hasEnvironment} leftToolRef={leftToolRef} />
  );
}

/** Both places that show a check run: the strip's button, then the output tab's line. */
export function CheckRunParts(): ReactElement {
  return (
    <>
      <Strip hasEnvironment={false} />
      <CheckRunLine />
    </>
  );
}
