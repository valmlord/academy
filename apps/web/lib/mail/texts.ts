// The two account mails, plain text, verbatim from #223 decision a. The email change reuses the confirm mail:
// Better Auth mails the new address through the same hook, with arguments that do not tell the two flows apart.

export type MailKind = "confirm-email" | "reset-password";

export interface MailText {
  subject: string;
  text: string;
}

/** The subject and body of one mail, with the link in its own line. */
export function mailText(kind: MailKind, url: string): MailText {
  if (kind === "confirm-email") {
    return {
      subject: "Подтвердите почту в Академии",
      text: `Чтобы подтвердить адрес, откройте ссылку:\n${url}\n\nСсылка действует 1 час. Если вы не регистрировались в Академии и не меняли в ней почту, просто удалите это письмо.`,
    };
  }
  return {
    subject: "Восстановление пароля в Академии",
    text: `Чтобы задать новый пароль, откройте ссылку:\n${url}\n\nСсылка действует 1 час. Если вы не просили восстановить пароль, просто удалите это письмо.`,
  };
}
