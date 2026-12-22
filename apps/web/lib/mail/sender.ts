import { createTransport } from "nodemailer";
import type { SmtpConfig } from "./env";
import { type MailKind, mailText } from "./texts";

// The account mails of ADR-0008 as amended by #223. `send` starts the mail and resolves at once: Better Auth awaits
// the hook on sign-up for a new address and skips it for a taken one, so an awaited send would tell them apart by
// time, and /send-verification-email calls the hook unwrapped, so a rejected send could answer 500 there. Failures
// are logged here with a code only, because Better Auth's own logger drops the error (lib/auth/logger.ts) and a
// server's reply can echo the recipient.

export interface MailSender {
  /** Never rejects and never waits for the mail. */
  send(kind: MailKind, to: string, url: string): Promise<void>;
}

export interface MailMessage {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
}

/** The part of a nodemailer transport the sender uses. */
export interface MailTransport {
  sendMail(message: MailMessage): Promise<unknown>;
}

export interface MailSenderDeps {
  smtp: SmtpConfig | null;
  /** Tests pass a fake; otherwise one SMTP transport is created for the sender's lifetime. */
  transport?: MailTransport;
  log: (line: string) => void;
}

const SENDER_NAME = "Академия";
// The nodemailer defaults (120 s connect, 30 s greeting, 600 s inactivity) would hold a dead send's socket for ten
// minutes; nothing waits on the send, so shorter bounds lose nothing.
const CONNECTION_TIMEOUT_MS = 10_000;
const GREETING_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 30_000;
// Port 465 is SMTP over TLS from the first byte; other ports upgrade with STARTTLS.
const IMPLICIT_TLS_PORT = 465;
const LOGGED_CODE = /^[A-Z_]{1,32}$/;

function smtpTransport(smtp: SmtpConfig): MailTransport {
  return createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === IMPLICIT_TLS_PORT,
    requireTLS: smtp.port !== IMPLICIT_TLS_PORT && smtp.user !== null,
    auth: smtp.user === null ? undefined : { user: smtp.user, pass: smtp.password ?? "" },
    connectionTimeout: CONNECTION_TIMEOUT_MS,
    greetingTimeout: GREETING_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
}

// Only a code from a closed charset: an error's message can carry the address or the server's reply.
function codeOf(error: unknown): string {
  const code: unknown = error instanceof Error ? Reflect.get(error, "code") : undefined;
  return typeof code === "string" && LOGGED_CODE.test(code) ? code : "unknown";
}

export function createMailSender(deps: MailSenderDeps): MailSender {
  const { smtp, log } = deps;
  if (smtp === null) {
    return {
      send: async (kind, to, url) => {
        log(`web: mail not sent (SMTP not configured): ${kind} to ${to}: ${url}`);
      },
    };
  }
  const transport = deps.transport ?? smtpTransport(smtp);
  return {
    send: async (kind, to, url) => {
      const failed = (error: unknown): void => {
        log(`web: mail send failed: ${kind}: ${codeOf(error)}`);
      };
      try {
        const { subject, text } = mailText(kind, url);
        void transport
          .sendMail({ from: { name: SENDER_NAME, address: smtp.from }, to, subject, text })
          .catch(failed);
      } catch (error: unknown) {
        failed(error);
      }
    },
  };
}
