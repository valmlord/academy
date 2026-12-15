"use client";

import { type FormEvent, type ReactElement, useRef, useState } from "react";
import {
  BusySubmitButton,
  FieldErrorText,
  fieldErrorText,
  invalidProps,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  cancelLabel,
  deleteAccountLabel,
  deleteBusyLabel,
  deleteDialogDescription,
  deleteDialogTitle,
  deleteLabel,
  emptyPasswordError,
  passwordLabel,
  signOutLabel,
} from "@/lib/copy";
import { ACCOUNT_DELETED_PATH } from "@/lib/next-path";
import { AccountMessage, type AccountMessageValue, dispatchSessionExpired } from "./message";

// design/pages/account F29 and sign-out (F3.3): the buttons of the last section and the delete AlertDialog. The
// password is always asked; the server refuses a delete without one (#223 design 2). Its own submit, not
// AlertDialogAction, because that closes the dialog before the answer.

export interface DeleteAccountProps {
  /** The sign-out server action, as the user menu gets it. */
  signOut: () => Promise<never>;
  fetchImpl?: typeof fetch;
  navigate?: (path: string) => void;
}

export function DeleteAccount({
  signOut,
  fetchImpl = (input, init) => fetch(input, init),
  navigate = (path) => window.location.assign(path),
}: DeleteAccountProps): ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const messages = useMessagePlace<AccountMessageValue>();
  const flight = useSingleFlight();
  const openButton = useRef<HTMLButtonElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function onOpenChange(isNowOpen: boolean): void {
    // A delete in flight finishes in the dialog that sent it.
    if (!isNowOpen && flight.isBusy) return;
    setIsOpen(isNowOpen);
    setPassword("");
    setPasswordError(null);
    messages.clear();
  }

  function send(): void {
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/delete-user", { password });
      const outcome = outcomeFor("delete", answer);
      switch (outcome.kind) {
        case "done":
          navigate(ACCOUNT_DELETED_PATH);
          return "leaving";
        case "field-error":
          if (outcome.isCleared) setPassword("");
          setPasswordError(fieldErrorText(outcome.error));
          passwordInput.current?.focus();
          return undefined;
        case "session-expired":
          // F2.1's alert sits behind the modal, so the dialog closes to show it.
          setIsOpen(false);
          setPassword("");
          dispatchSessionExpired();
          return undefined;
        case "too-many":
          messages.show({ kind: "too-many" });
          return undefined;
        default:
          // USER_FILES_NOT_REMOVED (503) lands here on purpose: nothing was deleted, and the retry button sends again.
          messages.show({ kind: "server" });
          return undefined;
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const error = password === "" ? emptyPasswordError : null;
    setPasswordError(error);
    if (error !== null) {
      passwordInput.current?.focus();
      return;
    }
    send();
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void signOut()}>
          {signOutLabel}
        </Button>
        <Button
          ref={openButton}
          type="button"
          variant="destructive"
          onClick={() => onOpenChange(true)}
        >
          {deleteAccountLabel}
        </Button>
      </div>
      <AlertDialog open={isOpen} onOpenChange={onOpenChange}>
        <AlertDialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            passwordInput.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // Esc or Cancel returns focus to the delete-account button (accounts.md F29), also when the click did not
            // focus it (Safari).
            event.preventDefault();
            openButton.current?.focus();
          }}
        >
          <form method="post" noValidate onSubmit={onSubmit}>
            <AlertDialogTitle>{deleteDialogTitle}</AlertDialogTitle>
            <AlertDialogDescription>{deleteDialogDescription}</AlertDialogDescription>
            <Field className="mt-4">
              <FieldLabel htmlFor="delete-password">{passwordLabel}</FieldLabel>
              <Input
                ref={passwordInput}
                id="delete-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                {...invalidProps("delete-password-error", passwordError)}
              />
              <FieldErrorText id="delete-password-error" text={passwordError} />
            </Field>
            {messages.message === null ? null : (
              <div className="mt-4">
                <AccountMessage
                  idPrefix="delete-message"
                  message={messages.message}
                  boxRef={messages.boxRef}
                  onRetry={() => {
                    // The retry button removes itself; focus goes to the submit button (ia.md R2).
                    submitButton.current?.focus();
                    send();
                  }}
                />
              </div>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
              <BusySubmitButton
                buttonRef={submitButton}
                isBusy={flight.isBusy}
                label={deleteLabel}
                busyLabel={deleteBusyLabel}
                variant="destructive"
              />
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
