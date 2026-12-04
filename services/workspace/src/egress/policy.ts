// The egress allowlist is a reviewed code constant, not configuration: a wider list from an env file or a compose
// override would reach no test. Names match exactly, with no wildcard or suffix rule, so the list stays auditable.
export const ALLOWED_HOSTS: readonly string[] = [
  "api.anthropic.com",
  "registry.npmjs.org",
  "platform.claude.com",
];

export const ALLOWED_PORT = 443;

// Here, not in main.ts: main.ts starts the server on import, so any other module that needs the port imports it from
// this side-effect-free file.
export const EGRESS_PORT = 3128;

export interface ConnectTarget {
  host: string;
  port: number;
}

// Dot-separated labels and a port without a leading zero: a trailing dot, an IPv6 literal, userinfo, an
// escaped character or a missing port does not match, so it never reaches the exact-name comparison.
const CONNECT_TARGET = /^([a-z0-9-]+(\.[a-z0-9-]+)+):([1-9][0-9]{0,4})$/;

/** The host and port of a CONNECT request-target, lower-cased, or `null` when it is not `host:port`. */
export function parseConnectTarget(requestTarget: string): ConnectTarget | null {
  const match = CONNECT_TARGET.exec(requestTarget.toLowerCase());
  if (match === null) return null;
  const [, host, , port] = match;
  if (host === undefined || port === undefined) return null;
  return { host, port: Number(port) };
}

export function isAllowedTarget(target: ConnectTarget): boolean {
  return ALLOWED_HOSTS.includes(target.host) && target.port === ALLOWED_PORT;
}
