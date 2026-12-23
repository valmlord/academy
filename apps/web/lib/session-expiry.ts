import { SESSION_EXPIRED_EVENT } from "./terminal/state";

// ia.md R2 "A press answered 401". Every 401 on the lesson page shows the session alert through
// SESSION_EXPIRED_EVENT. A 401 that answers a press sends a report that also says whether the alert
// already showed at that press, read when the press was taken; only then does Notifications set the
// alert again. The plain event, which every other sender dispatches, never does.

// The container Notifications renders the session alert into (notifications.tsx); empty while none
// shows.
const SESSION_ALERT_SELECTOR = '[data-notifications] > [role="alert"]';

/** Notifications dispatches it each time the session alert's text is set: its first show and a re-set. */
export const SESSION_ALERT_SET_EVENT = "academy:session-alert-set";

/** The detail of a press report, a CustomEvent named SESSION_EXPIRED_EVENT. */
export interface PressExpiryReport {
  isAlertShownAtPress: boolean;
}

/** Read at a press: the session alert is in the page, its title emptied for a re-set included. */
export function isSessionAlertShown(): boolean {
  return (document.querySelector(SESSION_ALERT_SELECTOR)?.childElementCount ?? 0) > 0;
}

export function reportPressSessionExpired(report: PressExpiryReport): void {
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: report }));
}

/**
 * Whether a SESSION_EXPIRED_EVENT detail asks for the alert to be set again: only a report whose
 * `isAlertShownAtPress` is exactly true. The detail crosses a component boundary, so anything else,
 * the plain event's missing detail included, reads as no.
 */
export function asksAlertReset(detail: unknown): boolean {
  if (typeof detail !== "object" || detail === null) return false;
  return Reflect.get(detail, "isAlertShownAtPress") === true;
}
