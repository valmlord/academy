// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { SmtpConfig } from "./env";
import { createMailSender, type MailMessage, type MailTransport } from "./sender";
import { mailText } from "./texts";

const SMTP: SmtpConfig = {
  host: "smtp.example.com",
  port: 587,
  user: "academy",
  password: "smtp-password",
  from: "academy@example.com",
};
const TO = "anna@example.com";
const URL_SENT =
  "http://127.0.0.1:3080/api/auth/reset-password/token-1?callbackURL=%2Freset-password";

function logLines(): { log: (line: string) => void; lines: string[] } {
  const lines: string[] = [];
  return { log: (line) => lines.push(line), lines };
}

/** Lets the transport's rejection handler run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("mail sender without SMTP", () => {
  it("writes exactly one line with the kind, the recipient and the link", async () => {
    const { log, lines } = logLines();
    const sender = createMailSender({ smtp: null, log });

    await sender.send("confirm-email", TO, URL_SENT);

    expect(lines).toEqual([
      `web: mail not sent (SMTP not configured): confirm-email to ${TO}: ${URL_SENT}`,
    ]);
    expect(lines[0]).not.toContain("⨯");
    expect(lines[0]).not.toContain("Error [");
  });
});

describe("mail sender with SMTP", () => {
  it("resolves while the transport's send never settles", async () => {
    const sendMail = vi.fn((_message: MailMessage) => new Promise<unknown>(() => {}));
    const { log } = logLines();
    const sender = createMailSender({ smtp: SMTP, transport: { sendMail }, log });

    await expect(sender.send("reset-password", TO, URL_SENT)).resolves.toBeUndefined();
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it.each(["confirm-email", "reset-password"] as const)(
    "sends the %s text from the configured address to the recipient",
    async (kind) => {
      const sendMail = vi.fn(async (_message: MailMessage) => ({}));
      const sender = createMailSender({ smtp: SMTP, transport: { sendMail }, log: () => {} });

      await sender.send(kind, TO, URL_SENT);

      const { subject, text } = mailText(kind, URL_SENT);
      expect(sendMail.mock.calls).toEqual([
        [{ from: { name: "Академия", address: SMTP.from }, to: TO, subject, text }],
      ]);
      expect(text).toContain(`\n${URL_SENT}\n`);
    },
  );

  it("logs a rejected send with its code only, never the address or the link", async () => {
    const failure = Object.assign(new Error(`550 mailbox ${TO} unavailable for ${URL_SENT}`), {
      code: "EAUTH",
    });
    const transport: MailTransport = { sendMail: async () => Promise.reject(failure) };
    const { log, lines } = logLines();
    const sender = createMailSender({ smtp: SMTP, transport, log });

    await sender.send("reset-password", TO, URL_SENT);
    await settle();

    expect(lines).toEqual(["web: mail send failed: reset-password: EAUTH"]);
  });

  it.each([
    { kind: "no code", error: new Error("boom") },
    {
      kind: "a code outside the charset",
      error: Object.assign(new Error("x"), { code: "e auth" }),
    },
    { kind: "a value that is not an Error", error: "anna@example.com" },
  ])("logs unknown for a rejection with $kind", async ({ error }) => {
    const transport: MailTransport = { sendMail: async () => Promise.reject(error) };
    const { log, lines } = logLines();
    const sender = createMailSender({ smtp: SMTP, transport, log });

    await sender.send("confirm-email", TO, URL_SENT);
    await settle();

    expect(lines).toEqual(["web: mail send failed: confirm-email: unknown"]);
  });

  it("catches a transport that throws synchronously and still resolves", async () => {
    const transport: MailTransport = {
      sendMail: () => {
        throw Object.assign(new Error(`bad recipient ${TO}`), { code: "EENVELOPE" });
      },
    };
    const { log, lines } = logLines();
    const sender = createMailSender({ smtp: SMTP, transport, log });

    await expect(sender.send("confirm-email", TO, URL_SENT)).resolves.toBeUndefined();

    expect(lines).toEqual(["web: mail send failed: confirm-email: EENVELOPE"]);
  });
});
