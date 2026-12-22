"use client";

import type { ReactElement, RefObject } from "react";
import { MessageAlert, type MessageTone, RetryAction } from "@/components/auth-form-parts";
import { accountTooManyAttemptsMessage, serverUnreachableMessage } from "@/lib/copy";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";

// The message place every account form has after its button (design/pages/account, R2).

export type AccountMessageValue =
  | { kind: "result"; tone: MessageTone; text: string }
  | { kind: "too-many" }
  | { kind: "server" };

export interface AccountMessageProps {
  idPrefix: string;
  message: AccountMessageValue | null;
  boxRef: RefObject<HTMLDivElement | null>;
  onRetry: () => void;
  /** False for the F27.5 arrival note, which is shown without focus. */
  isFocusable?: boolean;
}

export function AccountMessage({
  idPrefix,
  message,
  boxRef,
  onRetry,
  isFocusable = true,
}: AccountMessageProps): ReactElement | null {
  if (message === null) return null;
  if (message.kind === "result") {
    return (
      <MessageAlert
        idPrefix={idPrefix}
        tone={message.tone}
        title={message.text}
        boxRef={boxRef}
        isFocusable={isFocusable}
      />
    );
  }
  return (
    <MessageAlert
      idPrefix={idPrefix}
      tone="warning"
      title={message.kind === "too-many" ? accountTooManyAttemptsMessage : serverUnreachableMessage}
      action={message.kind === "server" ? <RetryAction onRetry={onRetry} /> : undefined}
      boxRef={boxRef}
    />
  );
}

/** Rule 4 of #223 design 5.1: a 401 on the account page shows F2.1's alert in the notifications region. */
export function dispatchSessionExpired(): void {
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}
