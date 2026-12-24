// A `page.goto` that fails with a network error, such as a refused port or a DNS failure, can name the full URL on
// line 1 (`net::<code> at <url>`, Chromium's navigate; case 1 of test/navigation-error.test.ts checks it); a timeout, a
// download, a closed page or an invalid URL leaves it off line 1. A failure after Playwright starts the navigation also
// names the URL in its call log and in the error's own `log` property; a goto on a page that was already closed fails
// before that and names it nowhere. So, unlike request-error.ts, line 1 is not safe when the URL holds a secret. The
// helper keeps line 1 with every occurrence of the token replaced, and names the route by a fixed name the caller
// gives.
import type { Page } from "@playwright/test";
import { firstLineOf } from "./request-error";

/** What replaces the token in the text `withoutToken` returns. */
export const TOKEN_PLACEHOLDER = "<token>";

/**
 * Every occurrence, because a test URL may hold the token in path and query, and Playwright's interrupted-navigation
 * message names two URLs (its source, playwright-core 1.64.1 lib/coreBundle.js:24931; not reproduced).
 */
export function withoutToken(text: string, token: string): string {
  return text.replaceAll(token, TOKEN_PLACEHOLDER);
}

export interface TokenLink {
  url: string;
  /**
   * A fixed name with the placeholder where the token stands, such as `/api/auth/reset-password/<token>`; never
   * derived from `url`.
   */
  route: string;
  token: string;
}

/**
 * A failed navigation named by its fixed route, with line 1 of the caught error with the token replaced. It keeps no
 * `cause` and copies no property of the caught error, because its call log and `log` can hold the URL. The constructor
 * takes Omit<TokenLink, "url"> and destructures only route and token, so the constructor body has no binding for url;
 * the argument object may still carry the url at runtime, because gotoWithToken passes the whole link.
 */
export class NavigationFailedError extends Error {
  constructor({ route, token }: Omit<TokenLink, "url">, error: unknown) {
    super(`goto ${route} failed: ${withoutToken(firstLineOf(error), token)}`);
    this.name = "NavigationFailedError";
  }
}

export async function gotoWithToken(page: Page, link: TokenLink): Promise<void> {
  try {
    await page.goto(link.url);
  } catch (error: unknown) {
    throw new NavigationFailedError(link, error);
  }
}
