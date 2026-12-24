import type { PublicOrigin } from "../../server/public-origin.ts";

/**
 * Sign-up is off exactly on a deploy with a public origin (ADR-0008 as amended by #574). The workspace runtime is
 * accepted for one learner: every account's terminal holds the operator's agent key and the workspaces of one
 * instance share one network. A deploy that browsers on other devices use must set the origin, so it is the one
 * signal. The auth options, the sign-up page and the sign-in page (for its sign-up link) read this, so the API and
 * the pages cannot disagree. No server-only marker: the seed (run by tsx) and the tests import options.ts, which
 * imports this.
 */
export function isSignUpClosed(publicOrigin: PublicOrigin | null): boolean {
  return publicOrigin !== null;
}
