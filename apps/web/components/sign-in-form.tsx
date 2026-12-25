"use client";

import Link from "next/link";
import {
  type FormEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";
import {
  BusySubmitButton,
  emailErrorOf,
  FieldErrorText,
  fieldErrorText,
  invalidProps,
  MessageAlert,
  RetryAction,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  accountDeletedNotice,
  emailLabel,
  emptyEmailError,
  emptyPasswordError,
  forgotPasswordLabel,
  linkExpiredMessage,
  linkInvalidMessage,
  linkResendHint,
  notConfirmedMessage,
  passwordLabel,
  passwordResetNotice,
  resendLabel,
  resentMessage,
  serverUnreachableMessage,
  signedOutNote,
  signInBusyLabel,
  signInLabel,
  signInTitle,
  signUpLabel,
  tooManyAttemptsMessage,
  verifiedNotice,
  wrongCredentialsMessage,
} from "@/lib/copy";
import { RESET_PASSWORD_PATH, SIGN_UP_PATH, VERIFIED_CALLBACK_PATH } from "@/lib/next-path";

// design/pages/sign-in: one message place above the form, focus moved to it when its text is set
// (no role="alert": sign-in has no live container, ia.md R2). From #223 the place also holds the arrival
// notices (shown, never focused) and the not-confirmed and link errors with their resend.

export type SignInArrival = "verified" | "reset" | "deleted";
export type SignInLinkError = "expired" | "invalid";

type ResendableMessage =
  | { kind: "not-confirmed"; isResent: boolean }
  | { kind: "link-error"; link: SignInLinkError; isResent: boolean };

type Message =
  | ResendableMessage
  | { kind: "wrong-credentials" }
  | { kind: "too-many" }
  | {
      kind: "server";
      retry: { action: "sign-in" } | { action: "resend"; base: ResendableMessage };
    };

interface FieldErrors {
  email: string | null;
  password: string | null;
}

const NO_FIELD_ERRORS: FieldErrors = { email: null, password: null };

const ARRIVAL_NOTICE: Record<SignInArrival, string> = {
  verified: verifiedNotice,
  reset: passwordResetNotice,
  deleted: accountDeletedNotice,
};

export interface SignInFormProps {
  /** Already validated on the server (safeNextPath). */
  next: string;
  signedOut: boolean;
  /** The notice of `?verified=1`, `?reset=1` or `?deleted=1`; null when a link error is shown instead. */
  arrival: SignInArrival | null;
  /** The verify-email link's `?error=`, already reduced to the two drawn texts on the server. */
  linkError: SignInLinkError | null;
  /** False on a deploy with sign-up off: the link would only lead back here (ADR-0008 as amended by #805). */
  isSignUpOpen: boolean;
  fetchImpl?: typeof fetch;
  navigate?: (path: string) => void;
}

export function SignInForm({
  next,
  signedOut,
  arrival,
  linkError,
  isSignUpOpen,
  fetchImpl = (input, init) => fetch(input, init),
  navigate = (path) => window.location.assign(path),
}: SignInFormProps): ReactElement {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>(NO_FIELD_ERRORS);
  const [isNoticeShown, setIsNoticeShown] = useState(arrival !== null);
  const messages = useMessagePlace<Message>(
    linkError === null ? null : { kind: "link-error", link: linkError, isResent: false },
    true,
  );
  const signInFlight = useSingleFlight();
  const resendFlight = useSingleFlight();
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function send(): void {
    signInFlight.run(async () => {
      messages.clear();
      setIsNoticeShown(false);
      const answer = await postAuth(fetchImpl, "/sign-in/email", { email, password });
      const outcome = outcomeFor("sign-in", answer);
      switch (outcome.kind) {
        case "done":
          navigate(next);
          return "leaving";
        case "not-confirmed":
          setPassword("");
          messages.show({ kind: "not-confirmed", isResent: false });
          return undefined;
        case "wrong-credentials":
        case "too-many":
          setPassword("");
          messages.show({ kind: outcome.kind });
          return undefined;
        default:
          messages.show({ kind: "server", retry: { action: "sign-in" } });
          return undefined;
      }
    });
  }

  function resend(base: ResendableMessage): void {
    const emailError = emailErrorOf(emailInput.current, email);
    setFieldErrors((previous) => ({ ...previous, email: emailError }));
    if (emailError !== null) {
      emailInput.current?.focus();
      return;
    }
    resendFlight.run(async () => {
      const answer = await postAuth(fetchImpl, "/send-verification-email", {
        email,
        callbackURL: VERIFIED_CALLBACK_PATH,
      });
      const outcome = outcomeFor("resend", answer);
      if (outcome.kind === "done") messages.show({ ...base, isResent: true });
      else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      else if (outcome.kind === "field-error") {
        setFieldErrors((previous) => ({ ...previous, email: fieldErrorText(outcome.error) }));
        emailInput.current?.focus();
      } else messages.show({ kind: "server", retry: { action: "resend", base } });
      return undefined;
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (signInFlight.isBusy) return;
    const errors: FieldErrors = {
      email: email.trim() === "" ? emptyEmailError : null,
      password: password === "" ? emptyPasswordError : null,
    };
    setFieldErrors(errors);
    if (errors.email !== null) {
      emailInput.current?.focus();
      return;
    }
    if (errors.password !== null) {
      passwordInput.current?.focus();
      return;
    }
    send();
  }

  function retry(message: Extract<Message, { kind: "server" }>): void {
    if (message.retry.action === "resend") {
      resend(message.retry.base);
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
        <h1 className="text-lg leading-7 font-semibold">{signInTitle}</h1>
        {signedOut ? <CardDescription>{signedOutNote}</CardDescription> : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {message !== null ? (
          <SignInMessage
            message={message}
            boxRef={messages.boxRef}
            onRetry={retry}
            onResend={resend}
          />
        ) : arrival !== null && isNoticeShown ? (
          <MessageAlert
            idPrefix="sign-in-notice"
            tone="success"
            title={ARRIVAL_NOTICE[arrival]}
            isFocusable={false}
          />
        ) : null}
        {/* POST keeps the fields out of the URL if Enter submits the server-rendered form before
            hydration attaches onSubmit; a GET would put the password into history and Referer. */}
        <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
          <div className="flex flex-col gap-4">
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
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                {...invalidProps("password-error", fieldErrors.password)}
              />
              <FieldErrorText id="password-error" text={fieldErrors.password} />
            </Field>
          </div>
          <BusySubmitButton
            buttonRef={submitButton}
            isBusy={signInFlight.isBusy}
            label={signInLabel}
            busyLabel={signInBusyLabel}
            className="w-full"
          />
        </form>
        <p className="flex flex-wrap justify-between gap-2 text-sm">
          <Link href={RESET_PASSWORD_PATH} className={inlineLinkClassName}>
            {forgotPasswordLabel}
          </Link>
          {isSignUpOpen ? (
            <Link href={SIGN_UP_PATH} className={inlineLinkClassName}>
              {signUpLabel}
            </Link>
          ) : null}
        </p>
      </CardContent>
    </Card>
  );
}

interface SignInMessageProps {
  message: Message;
  boxRef: RefObject<HTMLDivElement | null>;
  onRetry: (message: Extract<Message, { kind: "server" }>) => void;
  onResend: (base: ResendableMessage) => void;
}

function SignInMessage({ message, boxRef, onRetry, onResend }: SignInMessageProps): ReactElement {
  const idPrefix = "sign-in-message";
  switch (message.kind) {
    case "wrong-credentials":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="destructive"
          title={wrongCredentialsMessage}
          boxRef={boxRef}
        />
      );
    case "too-many":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="warning"
          title={tooManyAttemptsMessage}
          boxRef={boxRef}
        />
      );
    case "server":
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="warning"
          title={serverUnreachableMessage}
          action={<RetryAction onRetry={() => onRetry(message)} />}
          boxRef={boxRef}
        />
      );
    default: {
      const isLinkError = message.kind === "link-error";
      const descriptions: ReactNode[] = isLinkError ? [linkResendHint] : [];
      if (message.isResent) descriptions.push(resentMessage);
      const title = !isLinkError
        ? notConfirmedMessage
        : message.link === "expired"
          ? linkExpiredMessage
          : linkInvalidMessage;
      return (
        <MessageAlert
          idPrefix={idPrefix}
          tone="destructive"
          title={title}
          descriptions={descriptions}
          action={
            <Button type="button" variant="secondary" size="sm" onClick={() => onResend(message)}>
              {resendLabel}
            </Button>
          }
          boxRef={boxRef}
        />
      );
    }
  }
}
