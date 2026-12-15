// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AuthAnswer } from "./auth-form";
import { type AuthFormName, type FormOutcome, outcomeFor } from "./auth-outcome";

// One row per row and rule of #223 design 5.1. The four VALIDATION_ERROR rows that expect the malformed-email
// error appear once each and nowhere else, so a wrong validation code turns exactly those four red (8.4).

const FORMS: readonly AuthFormName[] = [
  "sign-in",
  "resend",
  "sign-up",
  "reset-request",
  "reset-save",
  "name",
  "email",
  "password",
  "delete",
];
const ACCOUNT_FORMS: readonly AuthFormName[] = ["name", "email", "password", "delete"];

const SERVER: FormOutcome = { kind: "server" };

function refused(status: number, code: string | null): AuthAnswer {
  return { kind: "refused", status, code };
}

interface Row {
  name: string;
  form: AuthFormName;
  answer: AuthAnswer;
  expected: FormOutcome;
}

const malformedRows: Row[] = (["resend", "sign-up", "reset-request", "email"] as const).map(
  (form) => ({
    name: `${form}: 400 VALIDATION_ERROR shows the malformed-email error under the address field`,
    form,
    answer: refused(400, "VALIDATION_ERROR"),
    expected: { kind: "field-error", field: "email", error: "malformed-email", isCleared: false },
  }),
);

const tableRows: Row[] = [
  {
    name: "sign-in: 400 INVALID_EMAIL reads as wrong credentials",
    form: "sign-in",
    answer: refused(400, "INVALID_EMAIL"),
    expected: { kind: "wrong-credentials" },
  },
  {
    name: "sign-in: 400 without a code reads as wrong credentials",
    form: "sign-in",
    answer: refused(400, null),
    expected: { kind: "wrong-credentials" },
  },
  {
    name: "sign-in: 401 INVALID_EMAIL_OR_PASSWORD reads as wrong credentials",
    form: "sign-in",
    answer: refused(401, "INVALID_EMAIL_OR_PASSWORD"),
    expected: { kind: "wrong-credentials" },
  },
  {
    name: "sign-in: 403 EMAIL_NOT_VERIFIED shows the not-confirmed Alert",
    form: "sign-in",
    answer: refused(403, "EMAIL_NOT_VERIFIED"),
    expected: { kind: "not-confirmed" },
  },
  {
    name: "sign-up: 400 PASSWORD_TOO_SHORT shows the short-password error under the password field",
    form: "sign-up",
    answer: refused(400, "PASSWORD_TOO_SHORT"),
    expected: {
      kind: "field-error",
      field: "password",
      error: "password-too-short",
      isCleared: false,
    },
  },
  {
    name: "sign-up: 400 PASSWORD_TOO_LONG shows the long-password error under the password field",
    form: "sign-up",
    answer: refused(400, "PASSWORD_TOO_LONG"),
    expected: {
      kind: "field-error",
      field: "password",
      error: "password-too-long",
      isCleared: false,
    },
  },
  {
    name: "reset-save: 400 INVALID_TOKEN shows the link error",
    form: "reset-save",
    answer: refused(400, "INVALID_TOKEN"),
    expected: { kind: "link-invalid" },
  },
  {
    name: "reset-save: 400 USER_NOT_FOUND shows the link error",
    form: "reset-save",
    answer: refused(400, "USER_NOT_FOUND"),
    expected: { kind: "link-invalid" },
  },
  {
    name: "reset-save: 400 PASSWORD_TOO_SHORT shows the short-password error",
    form: "reset-save",
    answer: refused(400, "PASSWORD_TOO_SHORT"),
    expected: {
      kind: "field-error",
      field: "password",
      error: "password-too-short",
      isCleared: false,
    },
  },
  {
    name: "reset-save: 400 PASSWORD_TOO_LONG shows the long-password error",
    form: "reset-save",
    answer: refused(400, "PASSWORD_TOO_LONG"),
    expected: {
      kind: "field-error",
      field: "password",
      error: "password-too-long",
      isCleared: false,
    },
  },
  {
    name: "email: 400 without a code shows the same-address error under the new-email field",
    form: "email",
    answer: refused(400, null),
    expected: { kind: "field-error", field: "email", error: "same-email", isCleared: false },
  },
  {
    name: "password: 400 INVALID_PASSWORD shows the wrong-current error and clears that field",
    form: "password",
    answer: refused(400, "INVALID_PASSWORD"),
    expected: {
      kind: "field-error",
      field: "current-password",
      error: "wrong-current-password",
      isCleared: true,
    },
  },
  {
    name: "password: 400 PASSWORD_TOO_LONG is the current password's, shown as the wrong-current error",
    form: "password",
    answer: refused(400, "PASSWORD_TOO_LONG"),
    expected: {
      kind: "field-error",
      field: "current-password",
      error: "wrong-current-password",
      isCleared: true,
    },
  },
  {
    name: "password: 400 PASSWORD_TOO_SHORT shows the short-password error under the new-password field",
    form: "password",
    answer: refused(400, "PASSWORD_TOO_SHORT"),
    expected: {
      kind: "field-error",
      field: "new-password",
      error: "password-too-short",
      isCleared: false,
    },
  },
  {
    name: "delete: 400 INVALID_PASSWORD shows the wrong-password error and clears the field",
    form: "delete",
    answer: refused(400, "INVALID_PASSWORD"),
    expected: { kind: "field-error", field: "password", error: "wrong-password", isCleared: true },
  },
  {
    name: "delete: 400 PASSWORD_TOO_LONG shows the wrong-password error and clears the field",
    form: "delete",
    answer: refused(400, "PASSWORD_TOO_LONG"),
    expected: { kind: "field-error", field: "password", error: "wrong-password", isCleared: true },
  },
  {
    name: "delete: 400 PASSWORD_REQUIRED shows the empty-password error",
    form: "delete",
    answer: refused(400, "PASSWORD_REQUIRED"),
    expected: { kind: "field-error", field: "password", error: "empty-password", isCleared: false },
  },
  {
    name: "delete: 503 USER_FILES_NOT_REMOVED shows the server error, on purpose",
    form: "delete",
    answer: { kind: "unreachable" },
    expected: SERVER,
  },
];

const everyFormRows: Row[] = FORMS.flatMap((form) => [
  {
    name: `${form}: 2xx is the form's success`,
    form,
    answer: { kind: "ok" },
    expected: { kind: "done" },
  },
  {
    name: `${form}: 429 shows the too-many message`,
    form,
    answer: { kind: "too-many" },
    expected: { kind: "too-many" },
  },
  {
    name: `${form}: 403 INVALID_ORIGIN shows the server error`,
    form,
    answer: refused(403, "INVALID_ORIGIN"),
    expected: SERVER,
  },
  {
    name: `${form}: 403 without a code, which no row names, shows the server error`,
    form,
    answer: refused(403, null),
    expected: SERVER,
  },
  {
    name: `${form}: 422 shows the server error`,
    form,
    answer: refused(422, "FAILED_TO_CREATE_USER"),
    expected: SERVER,
  },
  {
    name: `${form}: 500 or no answer shows the server error`,
    form,
    answer: { kind: "unreachable" },
    expected: SERVER,
  },
]);

const sessionRows: Row[] = ACCOUNT_FORMS.map((form) => ({
  name: `${form}: 401 means the session expired`,
  form,
  answer: refused(401, null),
  expected: { kind: "session-expired" },
}));

describe("outcomeFor", () => {
  it.each([...malformedRows, ...tableRows, ...everyFormRows, ...sessionRows])(
    "$name",
    ({ form, answer, expected }) => {
      const outcome = outcomeFor(form, answer);

      expect(outcome).toEqual(expected);
    },
  );
});
