// The SMTP settings of the account mails (ADR-0008 as amended by #223). All five empty: no mail is sent and the
// sender logs each link instead. Messages name the variable and the rule, never a value.

export interface SmtpEnv {
  SMTP_HOST: string | undefined;
  SMTP_PORT: string | undefined;
  SMTP_USER: string | undefined;
  SMTP_PASSWORD: string | undefined;
  SMTP_FROM: string | undefined;
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** null when the server takes mail without authentication. */
  user: string | null;
  password: string | null;
  from: string;
}

export class InvalidSmtpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSmtpConfigError";
  }
}

const MAX_TCP_PORT = 65_535;
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;
const ADDRESS_PATTERN = /^[^@\s]+@[^@\s]+$/;

function valueOf(value: string | undefined): string | null {
  return value === undefined || value === "" ? null : value;
}

function required(name: keyof SmtpEnv, value: string | null): string {
  if (value === null) {
    throw new InvalidSmtpConfigError(
      `${name} is missing; SMTP_HOST, SMTP_PORT and SMTP_FROM are required together`,
    );
  }
  return value;
}

/**
 * The validated SMTP settings, or null when all five variables are empty or unset; throws
 * `InvalidSmtpConfigError` for a partial or refused configuration.
 */
export function readSmtpConfig(env: SmtpEnv): SmtpConfig | null {
  const host = valueOf(env.SMTP_HOST);
  const port = valueOf(env.SMTP_PORT);
  const user = valueOf(env.SMTP_USER);
  const password = valueOf(env.SMTP_PASSWORD);
  const from = valueOf(env.SMTP_FROM);
  if ([host, port, user, password, from].every((value) => value === null)) return null;

  const hostText = required("SMTP_HOST", host);
  const portText = required("SMTP_PORT", port);
  if (!PORT_PATTERN.test(portText) || Number(portText) > MAX_TCP_PORT) {
    throw new InvalidSmtpConfigError(`SMTP_PORT must be an integer from 1 to ${MAX_TCP_PORT}`);
  }
  const fromText = required("SMTP_FROM", from);
  if (!ADDRESS_PATTERN.test(fromText)) {
    throw new InvalidSmtpConfigError("SMTP_FROM must be one address with one @ and no whitespace");
  }
  if ((user === null) !== (password === null)) {
    throw new InvalidSmtpConfigError("SMTP_USER and SMTP_PASSWORD must be both set or both empty");
  }
  return {
    host: hostText,
    port: Number(portText),
    user,
    password,
    from: fromText,
  };
}
