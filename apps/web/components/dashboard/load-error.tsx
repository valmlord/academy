import { CircleXIcon } from "lucide-react";
import type { ReactElement } from "react";
import { RetryButton } from "@/components/retry-button";
import { Alert, AlertTitle } from "@/components/ui/alert";

export interface LoadErrorAlertProps {
  titleId: string;
  titleLevel: 2 | 3;
  title: string;
  /** The element whose text describes the retry button. */
  describedById?: string;
  /** The success target id the retry hands over in its flag; who moves focus: the header of retry-button.tsx. */
  successTargetId: string;
  /** The retry focus guard's block, passed through to RetryButton. */
  guardBlockSelector?: string;
}

// design/pages/dashboard ES1 and ES2: a destructive Alert with the read error's title as a heading and the retry
// button. The Alert's default role="alert" is removed, so the form is static. The retry's error target is this
// title; its success target and guard block come from the caller (RO1, RO3, RG2).
export function LoadErrorAlert({
  titleId,
  titleLevel,
  title,
  describedById,
  successTargetId,
  guardBlockSelector,
}: LoadErrorAlertProps): ReactElement {
  const headingClassName = "text-sm font-semibold";
  return (
    <Alert variant="destructive" role={undefined}>
      <CircleXIcon aria-hidden />
      <AlertTitle>
        {titleLevel === 2 ? (
          <h2 id={titleId} tabIndex={-1} className={headingClassName}>
            {title}
          </h2>
        ) : (
          <h3 id={titleId} tabIndex={-1} className={headingClassName}>
            {title}
          </h3>
        )}
      </AlertTitle>
      <div className="col-start-2 mt-2">
        <RetryButton
          successTargetId={successTargetId}
          errorTargetId={titleId}
          describedById={describedById}
          guardBlockSelector={guardBlockSelector}
        />
      </div>
    </Alert>
  );
}
