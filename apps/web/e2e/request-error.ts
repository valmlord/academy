// A failed Playwright API call (`route.fetch`, `page.request.*`) throws an error whose text goes on after its first line
// with "\nCall log:\n" and one line per request header and per response header, never the body. So the call log holds
// the session cookie the request sent and any `set-cookie` the response returned, and the error text reaches the CI
// log, the JSON reports and error-context.md. Line 1 never held a header in any observed shape, so these helpers keep
// line 1 and drop the rest: an allow list, which a header under another name cannot pass.

/** Resolves a relative URL; its origin never reaches a message, only the path does. */
const URL_BASE = "http://e2e.invalid";

export function firstLineOf(error: unknown): string {
  return String(error).split("\n", 1)[0] ?? "";
}

/** The path only: a query or a hash can carry a token. */
function pathnameOf(url: string): string {
  return URL.canParse(url, URL_BASE) ? new URL(url, URL_BASE).pathname : "(unparsable url)";
}

export interface FailedRequest {
  method: string;
  url: string;
  /** What could not be done, such as "could not be passed on". */
  failure: string;
}

/**
 * A failed request named by method and path, with line 1 of the caught error. It keeps no `cause` and copies no
 * property of the caught error, because the full error carries the call log.
 */
export class RequestFailedError extends Error {
  constructor({ method, url, failure }: FailedRequest, error: unknown) {
    super(`${method} ${pathnameOf(url)} ${failure}: ${firstLineOf(error)}`);
    this.name = "RequestFailedError";
  }
}
