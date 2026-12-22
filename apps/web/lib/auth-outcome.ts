import type { AuthAnswer } from "./auth-form";

// What each account form shows for each answer of its endpoint (#223 design 5.1). Every form renders what
// outcomeFor returns and nothing else, so the whole status and code table lives here.

export type AuthFormName =
  | "sign-in"
  | "resend"
  | "sign-up"
  | "reset-request"
  | "reset-save"
  | "name"
  | "email"
  | "password"
  | "delete";

/**
 * The input an error belongs to. `email` is the form's only address field (on the account page the new
 * address); `password` the only password field of sign-up, the reset save and the delete dialog.
 */
export type AuthFormField = "email" | "password" | "current-password" | "new-password";

export type AuthFieldError =
  | "malformed-email"
  | "same-email"
  | "empty-password"
  | "password-too-short"
  | "password-too-long"
  | "wrong-current-password"
  | "wrong-password";

export type FormOutcome =
  | { kind: "done" }
  | { kind: "field-error"; field: AuthFormField; error: AuthFieldError; isCleared: boolean }
  | { kind: "not-confirmed" }
  | { kind: "link-invalid" }
  | { kind: "session-expired" }
  | { kind: "wrong-credentials" }
  | { kind: "too-many" }
  | { kind: "server" };

// Better Auth's body schemas declare z.email() on these endpoints, so better-call refuses a malformed address
// before the handler (#223 5.1).
const MALFORMED_EMAIL_CODE = "VALIDATION_ERROR";

const STATUS_BAD_REQUEST = 400;
const STATUS_UNAUTHORIZED = 401;
const STATUS_FORBIDDEN = 403;

const ACCOUNT_FORMS: ReadonlySet<AuthFormName> = new Set(["name", "email", "password", "delete"]);

type Refused = Extract<AuthAnswer, { kind: "refused" }>;

function fieldError(field: AuthFormField, error: AuthFieldError, isCleared = false): FormOutcome {
  return { kind: "field-error", field, error, isCleared };
}

function passwordLengthError(code: string | null, field: AuthFormField): FormOutcome | null {
  if (code === "PASSWORD_TOO_SHORT") return fieldError(field, "password-too-short");
  if (code === "PASSWORD_TOO_LONG") return fieldError(field, "password-too-long");
  return null;
}

/** Rule 3 of 5.1: the table row that names this form, status and code, or null when none does. */
function rowFor(form: AuthFormName, { status, code }: Refused): FormOutcome | null {
  if (form === "sign-in") {
    // The existing AC4 mapping: a malformed address or a missing field (400) reads as wrong credentials.
    if (status === STATUS_BAD_REQUEST || status === STATUS_UNAUTHORIZED) {
      return { kind: "wrong-credentials" };
    }
    if (status === STATUS_FORBIDDEN && code === "EMAIL_NOT_VERIFIED")
      return { kind: "not-confirmed" };
    return null;
  }
  if (status !== STATUS_BAD_REQUEST) return null;
  switch (form) {
    case "resend":
    case "reset-request":
      return code === MALFORMED_EMAIL_CODE ? fieldError("email", "malformed-email") : null;
    case "sign-up":
      if (code === MALFORMED_EMAIL_CODE) return fieldError("email", "malformed-email");
      return passwordLengthError(code, "password");
    case "reset-save":
      if (code === "INVALID_TOKEN" || code === "USER_NOT_FOUND") return { kind: "link-invalid" };
      return passwordLengthError(code, "password");
    case "name":
      return null;
    case "email":
      if (code === MALFORMED_EMAIL_CODE) return fieldError("email", "malformed-email");
      // Better Auth's "Email is the same" carries no code; the client compares first, so this is the race.
      return code === null ? fieldError("email", "same-email") : null;
    case "password":
      // PASSWORD_TOO_LONG is about the current password here: the client refuses a long new one first.
      if (code === "INVALID_PASSWORD" || code === "PASSWORD_TOO_LONG") {
        return fieldError("current-password", "wrong-current-password", true);
      }
      return code === "PASSWORD_TOO_SHORT"
        ? fieldError("new-password", "password-too-short")
        : null;
    case "delete":
      if (code === "INVALID_PASSWORD" || code === "PASSWORD_TOO_LONG") {
        return fieldError("password", "wrong-password", true);
      }
      return code === "PASSWORD_REQUIRED" ? fieldError("password", "empty-password") : null;
  }
}

/** The outcome a form shows for `answer`, by the five rules of #223 design 5.1, in order. */
export function outcomeFor(form: AuthFormName, answer: AuthAnswer): FormOutcome {
  if (answer.kind === "ok") return { kind: "done" };
  if (answer.kind === "too-many") return { kind: "too-many" };
  if (answer.kind === "refused") {
    const row = rowFor(form, answer);
    if (row !== null) return row;
    if (answer.status === STATUS_UNAUTHORIZED && ACCOUNT_FORMS.has(form)) {
      return { kind: "session-expired" };
    }
  }
  // Rule 5: an unnamed code, no code, a 5xx or a network failure all show the drawn server error.
  return { kind: "server" };
}
