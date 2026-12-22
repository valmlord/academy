"use client";

import { type FormEvent, type ReactElement, useRef, useState } from "react";
import {
  BusySubmitButton,
  emailErrorOf,
  FieldErrorText,
  fieldErrorText,
  invalidProps,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  changeEmailLabel,
  emailChangedMessage,
  emailChangeSentMessage,
  emailLabel,
  emailLinkInvalidMessage,
  newEmailLabel,
  sameEmailError,
  sendingBusyLabel,
} from "@/lib/copy";
import { EMAIL_CHANGED_CALLBACK_PATH } from "@/lib/routes";
import { AccountMessage, type AccountMessageValue, dispatchSessionExpired } from "./message";

// design/pages/account F27.3-F27.5: the email change. The shown address changes only when the link to the new one is
// opened; the link returns with `?email=changed`, or with Better Auth's `?error=`.

/** What the email-change link's return shows in this form's message place, not focused. */
export type EmailArrival = "changed" | "link-error";

const ARRIVAL_MESSAGE: Record<EmailArrival, AccountMessageValue> = {
  changed: { kind: "result", tone: "success", text: emailChangedMessage },
  "link-error": { kind: "result", tone: "destructive", text: emailLinkInvalidMessage },
};

export function EmailForm({
  currentEmail,
  arrival,
  fetchImpl = (input, init) => fetch(input, init),
}: {
  currentEmail: string;
  arrival: EmailArrival | null;
  fetchImpl?: typeof fetch;
}): ReactElement {
  const [newEmail, setNewEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [isArrivalShown, setIsArrivalShown] = useState(arrival !== null);
  const messages = useMessagePlace<AccountMessageValue>();
  const flight = useSingleFlight();
  const emailInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function send(): void {
    flight.run(async () => {
      messages.clear();
      setIsArrivalShown(false);
      const answer = await postAuth(fetchImpl, "/change-email", {
        newEmail,
        callbackURL: EMAIL_CHANGED_CALLBACK_PATH,
      });
      const outcome = outcomeFor("email", answer);
      if (outcome.kind === "done") {
        messages.show({ kind: "result", tone: "info", text: emailChangeSentMessage(newEmail) });
      } else if (outcome.kind === "field-error") {
        setEmailError(fieldErrorText(outcome.error));
        emailInput.current?.focus();
      } else if (outcome.kind === "session-expired") dispatchSessionExpired();
      else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      else messages.show({ kind: "server" });
      return undefined;
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const isSame = newEmail.trim().toLowerCase() === currentEmail.toLowerCase();
    const error = emailErrorOf(emailInput.current, newEmail) ?? (isSame ? sameEmailError : null);
    setEmailError(error);
    if (error !== null) {
      emailInput.current?.focus();
      return;
    }
    send();
  }

  const isArrival = messages.message === null && arrival !== null && isArrivalShown;
  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{emailLabel}</p>
        <p className="break-words">{currentEmail}</p>
      </div>
      <Field>
        <FieldLabel htmlFor="new-email">{newEmailLabel}</FieldLabel>
        <Input
          ref={emailInput}
          id="new-email"
          name="newEmail"
          type="email"
          autoComplete="email"
          value={newEmail}
          onChange={(event) => setNewEmail(event.target.value)}
          {...invalidProps("new-email-error", emailError)}
        />
        <FieldErrorText id="new-email-error" text={emailError} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <BusySubmitButton
          buttonRef={submitButton}
          isBusy={flight.isBusy}
          label={changeEmailLabel}
          busyLabel={sendingBusyLabel}
          variant="outline"
        />
      </div>
      <AccountMessage
        idPrefix="email-message"
        message={isArrival ? ARRIVAL_MESSAGE[arrival] : messages.message}
        boxRef={messages.boxRef}
        isFocusable={!isArrival}
        onRetry={() => {
          // The retry button removes itself with the message; focus goes to the submit button (ia.md R2).
          submitButton.current?.focus();
          send();
        }}
      />
    </form>
  );
}
