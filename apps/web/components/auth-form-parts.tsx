"use client";

import { CircleCheckIcon, CircleXIcon, InfoIcon, TriangleAlertIcon } from "lucide-react";
import {
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { AuthFieldError } from "@/lib/auth-outcome";
import {
  emptyEmailError,
  emptyPasswordError,
  malformedEmailError,
  passwordTooLongError,
  passwordTooShortError,
  retryLabel,
  sameEmailError,
  wrongCurrentPasswordError,
  wrongPasswordError,
} from "@/lib/copy";

// The pieces every account form shares (design/flows/accounts.md "Common to every form"): one message place per
// form that takes focus when its text is set (ia.md R2), field errors without role="alert", the busy submit of R1
// and the single request in flight.

// Better Auth's limits (lib/auth/options.ts); the client checks them before it sends anything.
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

const FIELD_ERROR_TEXT: Record<AuthFieldError, string> = {
  "malformed-email": malformedEmailError,
  "same-email": sameEmailError,
  "empty-password": emptyPasswordError,
  "password-too-short": passwordTooShortError,
  "password-too-long": passwordTooLongError,
  "wrong-current-password": wrongCurrentPasswordError,
  "wrong-password": wrongPasswordError,
};

export function fieldErrorText(error: AuthFieldError): string {
  return FIELD_ERROR_TEXT[error];
}

/** The empty-email error when empty, the malformed-email error when the browser rejects the address, else null. */
export function emailErrorOf(input: HTMLInputElement | null, value: string): string | null {
  if (value.trim() === "") return emptyEmailError;
  if (input?.validity.typeMismatch === true) return malformedEmailError;
  return null;
}

/** The error a new password gets before any request: empty, or outside Better Auth's 8-128. */
export function newPasswordError(password: string): string | null {
  if (password === "") return emptyPasswordError;
  if (password.length < MIN_PASSWORD_LENGTH) return passwordTooShortError;
  if (password.length > MAX_PASSWORD_LENGTH) return passwordTooLongError;
  return null;
}

/** The props that tie an input to its error text: set only while the error shows. */
export function invalidProps(
  errorId: string,
  error: string | null,
): { "aria-invalid"?: true; "aria-describedby"?: string } {
  return error === null ? {} : { "aria-invalid": true, "aria-describedby": errorId };
}

// Not shadcn's FieldError: it renders role="alert", and these pages have no live container for it (ia.md R2).
export function FieldErrorText({
  id,
  text,
}: {
  id: string;
  text: string | null;
}): ReactElement | null {
  if (text === null) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {text}
    </p>
  );
}

export type MessageTone = "success" | "info" | "destructive" | "warning";

const TONE_ICON = {
  success: CircleCheckIcon,
  info: InfoIcon,
  destructive: CircleXIcon,
  warning: TriangleAlertIcon,
} as const;

// The default Alert carries the status colour only in its icon (design/system "Alert"). Set on the Alert, not the
// icon: the Alert's `*:[svg]:text-current` (0,1,1) outranks a plain `text-success` (0,1,0) on the svg, and
// Tailwind emits the `*:[svg]:text-*` utilities in name order, so these come after `text-current`, as the
// destructive and warning variants' do.
const TONE_ALERT_CLASS: Record<MessageTone, string | undefined> = {
  success: "*:[svg]:text-success",
  info: "*:[svg]:text-info",
  destructive: undefined,
  warning: undefined,
};

export interface MessageAlertProps {
  idPrefix: string;
  tone: MessageTone;
  title: ReactNode;
  descriptions?: readonly ReactNode[];
  action?: ReactNode;
  boxRef?: Ref<HTMLDivElement>;
  /** False for an arrival notice, which is shown but never focused, so it needs no tab stop. */
  isFocusable?: boolean;
}

// A message place: a group named by its title (no role="alert", R2), described by its other lines.
export function MessageAlert({
  idPrefix,
  tone,
  title,
  descriptions = [],
  action,
  boxRef,
  isFocusable = true,
}: MessageAlertProps): ReactElement {
  const Icon = TONE_ICON[tone];
  const titleId = `${idPrefix}-title`;
  const descriptionIds = descriptions.map((_, index) => `${idPrefix}-description-${index}`);
  const variant = tone === "success" || tone === "info" ? "default" : tone;
  return (
    <Alert
      ref={boxRef}
      variant={variant}
      className={TONE_ALERT_CLASS[tone]}
      role={isFocusable ? "group" : undefined}
      tabIndex={isFocusable ? -1 : undefined}
      aria-labelledby={isFocusable ? titleId : undefined}
      aria-describedby={
        isFocusable && descriptionIds.length > 0 ? descriptionIds.join(" ") : undefined
      }
    >
      <Icon aria-hidden />
      <AlertTitle id={titleId}>{title}</AlertTitle>
      {descriptions.map((description, index) => (
        <AlertDescription key={descriptionIds[index]} id={descriptionIds[index]}>
          {description}
        </AlertDescription>
      ))}
      {action === undefined ? null : <div className="col-start-2 mt-2 flex gap-2">{action}</div>}
    </Alert>
  );
}

export function RetryAction({ onRetry }: { onRetry: () => void }): ReactElement {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
      {retryLabel}
    </Button>
  );
}

export interface BusyButtonProps {
  buttonRef?: Ref<HTMLButtonElement>;
  isBusy: boolean;
  label: string;
  busyLabel: string;
  variant?: "default" | "outline" | "destructive";
  className?: string;
}

// R1: the busy label is the reason, so the button stays focusable with aria-disabled, never `disabled`.
export function BusySubmitButton({
  buttonRef,
  isBusy,
  label,
  busyLabel,
  variant = "default",
  className,
}: BusyButtonProps): ReactElement {
  return (
    <Button
      ref={buttonRef}
      type="submit"
      variant={variant}
      className={className}
      aria-disabled={isBusy ? true : undefined}
      aria-busy={isBusy ? true : undefined}
    >
      {isBusy ? <Spinner role="presentation" aria-hidden aria-label={undefined} /> : null}
      {isBusy ? busyLabel : label}
    </Button>
  );
}

interface Shown<T> {
  value: T;
  shown: number;
  isFocused: boolean;
}

export interface MessagePlace<T> {
  message: T | null;
  /** Sets the message and focuses the place, also when the same message is shown again. */
  show: (value: T) => void;
  clear: () => void;
  boxRef: RefObject<HTMLDivElement | null>;
}

/** One form's message place. `initial` is shown without focus unless `isInitialFocused`. */
export function useMessagePlace<T>(
  initial: T | null = null,
  isInitialFocused = false,
): MessagePlace<T> {
  const [state, setState] = useState<Shown<T> | null>(
    initial === null ? null : { value: initial, shown: 1, isFocused: isInitialFocused },
  );
  const boxRef = useRef<HTMLDivElement>(null);

  // `shown` changes on every outcome, so the same message twice still takes focus.
  // A box that already has focus is left first, so a changed text is read again (sign-up "sent again", R2).
  useEffect(() => {
    const box = boxRef.current;
    if (state?.isFocused !== true || box === null) return;
    if (document.activeElement === box) box.blur();
    box.focus();
  }, [state]);

  const show = useCallback((value: T) => {
    setState((previous) => ({ value, shown: (previous?.shown ?? 0) + 1, isFocused: true }));
  }, []);
  const clear = useCallback(() => setState(null), []);
  return { message: state?.value ?? null, show, clear, boxRef };
}

/** What a request tells the single flight when it ends: "leaving" keeps the form busy while the page navigates. */
export type FlightEnd = "leaving" | undefined;

export interface SingleFlight {
  isBusy: boolean;
  /** Runs `request` unless one is already in flight. */
  run: (request: () => Promise<FlightEnd>) => void;
}

export function useSingleFlight(): SingleFlight {
  const [isBusy, setIsBusy] = useState(false);
  // A ref, not state: a second Enter in the same tick must already see the request in flight.
  const inFlight = useRef(false);
  const run = useCallback((request: () => Promise<FlightEnd>): void => {
    if (inFlight.current) return;
    inFlight.current = true;
    setIsBusy(true);
    void request().then((end) => {
      if (end === "leaving") return;
      inFlight.current = false;
      setIsBusy(false);
    });
  }, []);
  return { isBusy, run };
}
