"use client";

import { type FormEvent, type ReactElement, useRef, useState } from "react";
import {
  BusySubmitButton,
  FieldErrorText,
  fieldErrorText,
  invalidProps,
  newPasswordError,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  changePasswordLabel,
  currentPasswordLabel,
  emptyPasswordError,
  newPasswordLabel,
  passwordChangedMessage,
  savingBusyLabel,
} from "@/lib/copy";
import { AccountMessage, type AccountMessageValue, dispatchSessionExpired } from "./message";

// design/pages/account F28: the password change. Other sessions always end (accounts.md F28 "Success").

interface FieldErrors {
  current: string | null;
  next: string | null;
}

const NO_FIELD_ERRORS: FieldErrors = { current: null, next: null };

export function PasswordForm({
  fetchImpl = (input, init) => fetch(input, init),
}: {
  fetchImpl?: typeof fetch;
}): ReactElement {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
  const messages = useMessagePlace<AccountMessageValue>();
  const flight = useSingleFlight();
  const currentInput = useRef<HTMLInputElement>(null);
  const newInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function clearPasswords(): void {
    setCurrentPassword("");
    setNewPassword("");
  }

  function send(): void {
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/change-password", {
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      const outcome = outcomeFor("password", answer);
      switch (outcome.kind) {
        case "done":
          clearPasswords();
          messages.show({ kind: "result", tone: "success", text: passwordChangedMessage });
          return undefined;
        case "field-error": {
          const isCurrent = outcome.field === "current-password";
          if (isCurrent && outcome.isCleared) setCurrentPassword("");
          const text = fieldErrorText(outcome.error);
          setFieldErrors(isCurrent ? { current: text, next: null } : { current: null, next: text });
          (isCurrent ? currentInput : newInput).current?.focus();
          return undefined;
        }
        case "session-expired":
          clearPasswords();
          dispatchSessionExpired();
          return undefined;
        case "too-many":
          messages.show({ kind: "too-many" });
          return undefined;
        default:
          messages.show({ kind: "server" });
          return undefined;
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const errors: FieldErrors = {
      current: currentPassword === "" ? emptyPasswordError : null,
      next: newPasswordError(newPassword),
    };
    setFieldErrors(errors);
    if (errors.current !== null) {
      currentInput.current?.focus();
      return;
    }
    if (errors.next !== null) {
      newInput.current?.focus();
      return;
    }
    send();
  }

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="current-password">{currentPasswordLabel}</FieldLabel>
        <Input
          ref={currentInput}
          id="current-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          {...invalidProps("current-password-error", fieldErrors.current)}
        />
        <FieldErrorText id="current-password-error" text={fieldErrors.current} />
      </Field>
      <Field>
        <FieldLabel htmlFor="new-password">{newPasswordLabel}</FieldLabel>
        <Input
          ref={newInput}
          id="new-password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          {...invalidProps("new-password-error", fieldErrors.next)}
        />
        <FieldErrorText id="new-password-error" text={fieldErrors.next} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <BusySubmitButton
          buttonRef={submitButton}
          isBusy={flight.isBusy}
          label={changePasswordLabel}
          busyLabel={savingBusyLabel}
        />
      </div>
      <AccountMessage
        idPrefix="password-message"
        message={messages.message}
        boxRef={messages.boxRef}
        onRetry={() => {
          // The retry button removes itself with the message; focus goes to the submit button (ia.md R2).
          submitButton.current?.focus();
          send();
        }}
      />
    </form>
  );
}
