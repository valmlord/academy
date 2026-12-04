export type PublicOriginRule =
  | "parse"
  | "scheme"
  | "canonical"
  | "ip-literal"
  | "loopback-name"
  | "wildcard"
  | "labels";

// The order is part of the contract: a value failing several rules reports the first, and
// public-origin.cases.json pins that word for every refused row.
export const PUBLIC_ORIGIN_RULES: readonly PublicOriginRule[] = [
  "parse",
  "scheme",
  "canonical",
  "ip-literal",
  "loopback-name",
  "wildcard",
  "labels",
];

/** A value of ACADEMY_PUBLIC_ORIGIN that passed every rule. */
export interface PublicOrigin {
  /** Exactly the accepted value, e.g. `https://academy.example`. */
  readonly origin: string;
  /** `new URL(origin).host`: the lower-case host name, with `:<port>` when the value has one. */
  readonly host: string;
}

export interface PublicOriginEnv {
  ACADEMY_PUBLIC_ORIGIN?: string | undefined;
}

/**
 * The message names the first rule the value fails and never the value, so a log line that prints the
 * message quotes no configuration.
 */
export class InvalidPublicOriginError extends Error {
  readonly rule: PublicOriginRule;

  constructor(rule: PublicOriginRule) {
    super(`ACADEMY_PUBLIC_ORIGIN is invalid: ${rule}`);
    this.name = "InvalidPublicOriginError";
    this.rule = rule;
  }
}

const DOTTED_IPV4 = /^\d+\.\d+\.\d+\.\d+$/;
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Unset and empty both read as `null`, no public origin. Any other value is returned as the accepted
 * origin or throws `InvalidPublicOriginError` with the first rule it fails.
 */
export function readPublicOrigin(env: PublicOriginEnv): PublicOrigin | null {
  const value = env.ACADEMY_PUBLIC_ORIGIN;
  if (value === undefined || value === "") return null;
  const url = parsedOrigin(value);
  return { origin: value, host: url.host };
}

function parsedOrigin(value: string): URL {
  if (!URL.canParse(value)) throw new InvalidPublicOriginError("parse");
  const url = new URL(value);
  if (url.protocol !== "https:") throw new InvalidPublicOriginError("scheme");
  if (url.origin !== value) throw new InvalidPublicOriginError("canonical");
  const { hostname } = url;
  if (DOTTED_IPV4.test(hostname) || hostname.startsWith("[")) {
    throw new InvalidPublicOriginError("ip-literal");
  }
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new InvalidPublicOriginError("loopback-name");
  }
  if (hostname.includes("*")) throw new InvalidPublicOriginError("wildcard");
  const labels = hostname.split(".");
  if (labels.length < 2 || !labels.every((label) => DNS_LABEL.test(label))) {
    throw new InvalidPublicOriginError("labels");
  }
  return url;
}
