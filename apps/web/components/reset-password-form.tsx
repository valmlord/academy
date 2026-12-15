"use client";

import Link from "next/link";
import { type FormEvent, type ReactElement, type RefObject, useRef, useState } from "react";
import {
  BusySubmitButton,
  emailErrorOf,
  FieldErrorText,
  fieldErrorText,
  invalidProps,
  MessageAlert,
  newPasswordError,
  RetryAction,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  accountTooManyAttemptsMessage,
  emailLabel,
  newPasswordLabel,
  resetLinkInvalidMessage,
  resetPasswordTitle,
  resetSentText,
  savePasswordLabel,
  savingBusyLabel,
  sendingBusyLabel,
  sendLinkLabel,
  serverUnreachableMessage,
  toSignInLabel,
} from "@/lib/copy";
import { PASSWORD_RESET_DONE_PATH, RESET_PASSWORD_PATH, SIGN_IN_PATH } from "@/lib/next-path";

// design/pages/reset-password (accounts.md F25): one page for the request and, with a token, the new password.
// The sign-in page's layout, message place, busy and focus rules. No hidden username field on the token path: the
// app does not know the address there (#223 design 5.2, a PR deviation).

type Message =
  | { kind: "sent"; email: string }
  | { kind: "link-invalid" }
  | { kind: "too-many" }
  | { kind: "server"; retry: "request" | "save" };

export interface ResetPasswordFormProps {
  /** The mail link's token; null shows the request form. */
  token: string | null;
  /** The mail link arrived with `?error=`: the request form under the link Alert, focused. */
  hasLinkError: boolean;
  fetchImpl?: typeof fetch;
  navigate?: (path: string) => void;
}

export function ResetPasswordForm({
  token,
  hasLinkError,
  fetchImpl = (input, init) => fetch(input, init),
  navigate = (path) => window.location.assign(path),
}: ResetPasswordFormProps): ReactElement {
  // A token Better Auth refuses on save sends the page back to the request form, as a bad link on arrival does.
  const [isTokenUsable, setIsTokenUsable] = useState(token !== null);
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const messages = useMessagePlace<Message>(hasLinkError ? { kind: "link-invalid" } : null, true);
  const flight = useSingleFlight();
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const message = messages.message;
  const isSent = message?.kind === "sent";

  function request(): void {
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/request-password-reset", {
        email,
        redirectTo: RESET_PASSWORD_PATH,
      });
      const outcome = outcomeFor("reset-request", answer);
      if (outcome.kind === "done") messages.show({ kind: "sent", email });
      else if (outcome.kind === "field-error") {
        setEmailError(fieldErrorText(outcome.error));
        emailInput.current?.focus();
      } else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      else messages.show({ kind: "server", retry: "request" });
      return undefined;
    });
  }

  function save(): void {
    if (token === null) return;
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/reset-password", { newPassword, token });
      const outcome = outcomeFor("reset-save", answer);
      switch (outcome.kind) {
        case "done":
          navigate(PASSWORD_RESET_DONE_PATH);
          return "leaving";
        case "link-invalid":
          setIsTokenUsable(false);
          messages.show({ kind: "link-invalid" });
          return undefined;
        case "field-error":
          setPasswordError(fieldErrorText(outcome.error));
          passwordInput.current?.focus();
          return undefined;
        case "too-many":
          messages.show({ kind: "too-many" });
          return undefined;
        default:
          messages.show({ kind: "server", retry: "save" });
          return undefined;
      }
    });
  }

  function onRequestSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const error = emailErrorOf(emailInput.current, email);
    setEmailError(error);
    if (error !== null) {
      emailInput.current?.focus();
      return;
    }
    request();
  }

  function onSaveSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const error = newPasswordError(newPassword);
    setPasswordError(error);
    if (error !== null) {
      passwordInput.current?.focus();
      return;
    }
    save();
  }

  function retry(action: "request" | "save"): void {
    // The retry button removes itself with the message; focus goes to the submit button (ia.md R2).
    submitButton.current?.focus();
    if (action === "request") request();
    else save();
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-lg leading-7 font-semibold">{resetPasswordTitle}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {message === null ? null : (
          <ResetMessage message={message} boxRef={messages.boxRef} onRetry={retry} />
        )}
        {isSent ? null : isTokenUsable ? (
          // POST keeps the password out of the URL if Enter submits before hydration (sign-in-form.tsx).
          <form method="post" noValidate onSubmit={onSaveSubmit} className="flex flex-col gap-6">
            <h2 className="text-base font-semibold">{newPasswordLabel}</h2>
            <Field>
              <FieldLabel htmlFor="new-password">{newPasswordLabel}</FieldLabel>
              <Input
                ref={passwordInput}
                id="new-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                autoFocus
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                {...invalidProps("new-password-error", passwordError)}
              />
              <FieldErrorText id="new-password-error" text={passwordError} />
            </Field>
            <BusySubmitButton
              buttonRef={submitButton}
              isBusy={flight.isBusy}
              label={savePasswordLabel}
              busyLabel={savingBusyLabel}
              className="w-full"
            />
          </form>
        ) : (
          <form method="post" noValidate onSubmit={onRequestSubmit} className="flex flex-col gap-6">
            <Field>
              <FieldLabel htmlFor="email">{emailLabel}</FieldLabel>
              <Input
                ref={emailInput}
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                autoFocus
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                {...invalidProps("email-error", emailError)}
              />
              <FieldErrorText id="email-error" text={emailError} />
            </Field>
            <BusySubmitButton
              buttonRef={submitButton}
              isBusy={flight.isBusy}
              label={sendLinkLabel}
              busyLabel={sendingBusyLabel}
              className="w-full"
            />
          </form>
        )}
        <p className="text-sm">
          <Link href={SIGN_IN_PATH} className={inlineLinkClassName}>
            {toSignInLabel}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

interface ResetMessageProps {
  message: Message;
  boxRef: RefObject<HTMLDivElement | null>;
  onRetry: (action: "request" | "save") => void;
}

function ResetMessage({ message, boxRef, onRetry }: ResetMessageProps): ReactElement {
  const idPrefix = "reset-message";
  switch (message.kind) {
    case "sent":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="success"
          title={resetSentText(message.email)}
          boxRef={boxRef}
        />
      );
    case "link-invalid":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="destructive"
          title={resetLinkInvalidMessage}
          boxRef={boxRef}
        />
      );
    case "too-many":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="warning"
          title={accountTooManyAttemptsMessage}
          boxRef={boxRef}
        />
      );
    case "server":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="warning"
          title={serverUnreachableMessage}
          action={<RetryAction onRetry={() => onRetry(message.retry)} />}
          boxRef={boxRef}
        />
      );
  }
}
