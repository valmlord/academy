"use client";

import Link from "next/link";
import { type FormEvent, type ReactElement, useRef, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  accountTooManyAttemptsMessage,
  checkEmailTitle,
  emailLabel,
  emptyNameError,
  nameLabel,
  passwordLabel,
  resendLabel,
  resentMessage,
  serverUnreachableMessage,
  signUpBusyLabel,
  signUpLabel,
  signUpSentText,
  signUpTitle,
  toSignInLabel,
} from "@/lib/copy";
import { SIGN_IN_PATH, VERIFIED_CALLBACK_PATH } from "@/lib/next-path";

// design/pages/sign-up (accounts.md F23): the sign-in page's layout, message place, busy and focus rules. The sent
// state replaces the form; a taken address ends there too, because Better Auth answers it alike.

type Message =
  | { kind: "sent"; email: string; isResent: boolean }
  | { kind: "too-many" }
  | { kind: "server"; retry: "sign-up" | "resend" };

interface FieldErrors {
  name: string | null;
  email: string | null;
  password: string | null;
}

const NO_FIELD_ERRORS: FieldErrors = { name: null, email: null, password: null };

export interface SignUpFormProps {
  fetchImpl?: typeof fetch;
}

export function SignUpForm({
  fetchImpl = (input, init) => fetch(input, init),
}: SignUpFormProps): ReactElement {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The address the sent state names and the resend posts: the one sign-up accepted.
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
  const messages = useMessagePlace<Message>();
  const flight = useSingleFlight();
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function send(): void {
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/sign-up/email", {
        name: name.trim(),
        email,
        password,
        callbackURL: VERIFIED_CALLBACK_PATH,
      });
      const outcome = outcomeFor("sign-up", answer);
      if (outcome.kind === "done") {
        setSentEmail(email);
        messages.show({ kind: "sent", email, isResent: false });
      } else if (outcome.kind === "field-error") {
        const field = outcome.field === "email" ? "email" : "password";
        setFieldErrors({ ...NO_FIELD_ERRORS, [field]: fieldErrorText(outcome.error) });
        (field === "email" ? emailInput : passwordInput).current?.focus();
      } else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      else messages.show({ kind: "server", retry: "sign-up" });
      return undefined;
    });
  }

  function resend(address: string): void {
    flight.run(async () => {
      const answer = await postAuth(fetchImpl, "/send-verification-email", {
        email: address,
        callbackURL: VERIFIED_CALLBACK_PATH,
      });
      const outcome = outcomeFor("resend", answer);
      if (outcome.kind === "done") messages.show({ kind: "sent", email: address, isResent: true });
      else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      // A malformed-address answer cannot come here: sign-up already passed the same schema (#223 5.1).
      else messages.show({ kind: "server", retry: "resend" });
      return undefined;
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const errors: FieldErrors = {
      name: name.trim() === "" ? emptyNameError : null,
      email: emailErrorOf(emailInput.current, email),
      password: newPasswordError(password),
    };
    setFieldErrors(errors);
    const firstInvalid = [
      { error: errors.name, input: nameInput },
      { error: errors.email, input: emailInput },
      { error: errors.password, input: passwordInput },
    ].find((field) => field.error !== null);
    if (firstInvalid !== undefined) {
      firstInvalid.input.current?.focus();
      return;
    }
    send();
  }

  function retry(action: "sign-up" | "resend"): void {
    if (action === "resend" && sentEmail !== null) {
      resend(sentEmail);
      return;
    }
    // The retry button removes itself with the message; focus goes to the submit button (ia.md R2).
    submitButton.current?.focus();
    send();
  }

  const message = messages.message;
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <h1 className="text-lg leading-7 font-semibold">{signUpTitle}</h1>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {message === null ? null : message.kind === "sent" ? (
          <MessageAlert
            idPrefix="sign-up-sent"
            tone="success"
            title={message.isResent ? resentMessage : checkEmailTitle}
            descriptions={[signUpSentText(message.email)]}
            action={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => resend(message.email)}
              >
                {resendLabel}
              </Button>
            }
            boxRef={messages.boxRef}
          />
        ) : (
          <MessageAlert
            idPrefix="sign-up-message"
            tone="warning"
            title={
              message.kind === "too-many" ? accountTooManyAttemptsMessage : serverUnreachableMessage
            }
            action={
              message.kind === "server" ? (
                <RetryAction onRetry={() => retry(message.retry)} />
              ) : undefined
            }
            boxRef={messages.boxRef}
          />
        )}
        {sentEmail !== null ? null : (
          // POST keeps the password out of the URL if Enter submits before hydration (sign-in-form.tsx).
          <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <Field>
                <FieldLabel htmlFor="name">{nameLabel}</FieldLabel>
                <Input
                  ref={nameInput}
                  id="name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  {...invalidProps("name-error", fieldErrors.name)}
                />
                <FieldErrorText id="name-error" text={fieldErrors.name} />
              </Field>
              <Field>
                <FieldLabel htmlFor="email">{emailLabel}</FieldLabel>
                <Input
                  ref={emailInput}
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  {...invalidProps("email-error", fieldErrors.email)}
                />
                <FieldErrorText id="email-error" text={fieldErrors.email} />
              </Field>
              <Field>
                <FieldLabel htmlFor="password">{passwordLabel}</FieldLabel>
                <Input
                  ref={passwordInput}
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  {...invalidProps("password-error", fieldErrors.password)}
                />
                <FieldErrorText id="password-error" text={fieldErrors.password} />
              </Field>
            </div>
            <BusySubmitButton
              buttonRef={submitButton}
              isBusy={flight.isBusy}
              label={signUpLabel}
              busyLabel={signUpBusyLabel}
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
