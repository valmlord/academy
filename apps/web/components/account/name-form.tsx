"use client";

import { type FormEvent, type ReactElement, useRef, useState } from "react";
import {
  BusySubmitButton,
  FieldErrorText,
  invalidProps,
  useMessagePlace,
  useSingleFlight,
} from "@/components/auth-form-parts";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { postAuth } from "@/lib/auth-form";
import { outcomeFor } from "@/lib/auth-outcome";
import {
  emptyNameError,
  nameLabel,
  nameSavedMessage,
  saveLabel,
  savingBusyLabel,
} from "@/lib/copy";
import { AccountMessage, type AccountMessageValue, dispatchSessionExpired } from "./message";

// design/pages/account F27.1-F27.2: the name, saved through Better Auth's /update-user.

export function NameForm({
  initialName,
  fetchImpl = (input, init) => fetch(input, init),
}: {
  initialName: string;
  fetchImpl?: typeof fetch;
}): ReactElement {
  const [name, setName] = useState(initialName);
  const [nameError, setNameError] = useState<string | null>(null);
  const messages = useMessagePlace<AccountMessageValue>();
  const flight = useSingleFlight();
  const nameInput = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);

  function send(): void {
    flight.run(async () => {
      messages.clear();
      const answer = await postAuth(fetchImpl, "/update-user", { name: name.trim() });
      const outcome = outcomeFor("name", answer);
      if (outcome.kind === "done")
        messages.show({ kind: "result", tone: "success", text: nameSavedMessage });
      else if (outcome.kind === "session-expired") dispatchSessionExpired();
      else if (outcome.kind === "too-many") messages.show({ kind: "too-many" });
      else messages.show({ kind: "server" });
      return undefined;
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (flight.isBusy) return;
    const error = name.trim() === "" ? emptyNameError : null;
    setNameError(error);
    if (error !== null) {
      nameInput.current?.focus();
      return;
    }
    send();
  }

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="name">{nameLabel}</FieldLabel>
        <Input
          ref={nameInput}
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          {...invalidProps("name-error", nameError)}
        />
        <FieldErrorText id="name-error" text={nameError} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <BusySubmitButton
          buttonRef={submitButton}
          isBusy={flight.isBusy}
          label={saveLabel}
          busyLabel={savingBusyLabel}
        />
      </div>
      <AccountMessage
        idPrefix="name-message"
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
