// What the environment region shows for each state of the terminal machine (design 3.6 copy table, 3.6.1,
// Delta 2 section 2.2, and F8.3 for `isAgentKeyMissing`). The machine produces it; the region maps it to copy
// and actions.

/** The window event the machine's session-expired rows dispatch; `Notifications` shows the F2 alert on it. */
export const SESSION_EXPIRED_EVENT = "academy:session-expired";

/** Why the machine is in FA; each has its own copy and action (design 3.6). */
export type TerminalFailure =
  | { kind: "start-failed" }
  | { kind: "docker-down" }
  | { kind: "image-missing"; image: string }
  | { kind: "rejected" }
  | { kind: "reconnect-failed" };

/** A note shown after the status text: the workspace was just created again from the lesson's starter. */
export type EnvironmentNote = "workspace-reset" | "volume-recreated";

export type TerminalStatus =
  /** ST: `startedAt` is `performance.now()` at entry, for the `role="timer"`; `isSlow` after `startSlowSeconds`. */
  | {
      kind: "starting";
      copy: "creating" | "starting";
      startedAt: number;
      isSlow: boolean;
      /**
       * While a restart or reset call is pending (A456-3): the status of the terminal connection kept through it,
       * with no note and no key note. The bar keeps the starting text; only the frame and the busy state follow it
       * (status-view.ts). Absent at page open and after Start again or Retry.
       */
      connection?: TerminalStatus;
    }
  /**
   * CO and AP: the environment answered running; the copy says it runs. `note` only while one shows.
   * `isAgentKeyMissing`: the page knows the platform has no agent API key (F8.3).
   */
  | { kind: "connecting"; note?: EnvironmentNote; isAgentKeyMissing?: true }
  /** RU, and RN while `current` is open. `note` and `isAgentKeyMissing` as for connecting. */
  | { kind: "running"; note?: EnvironmentNote; isAgentKeyMissing?: true }
  /** RC, and RN while `current` is closed (row 29): the lost-connection frame, input dropped. */
  | { kind: "reconnecting" }
  | { kind: "taken-over" }
  | { kind: "shell-exited" }
  /** ES; `isMemoryLimit` once a peek answered `limits` (rows 3, 7, 15). */
  | { kind: "stopped"; isMemoryLimit: boolean }
  | { kind: "failed"; failure: TerminalFailure }
  /** SE: the region shows the text of `shown`, without its action. */
  | {
      kind: "session-expired";
      /**
       * The status at the answer; for a 401 inside a status action's press window (Retry, Start
       * again: the start; Reconnect: the ticket and the tries of its cycle; Open here, Open a new
       * session: the ticket), the state whose action was pressed (ia.md B38).
       */
      shown: TerminalStatus;
      /**
       * Set when the restart's or reset's own request (the call, or the ticket after a call that
       * answered running) was answered 401 (ia.md B37); the actions items stay locked until a reload.
       */
      isMaintenanceUnauthenticated?: true;
      /**
       * The restart's or reset's own call answered 401 and the connection open at the press is kept (B37,
       * A456-3): `shown` is that connection's live status, and the panel follows it until a later 401 of the
       * connection.
       */
      isConnectionKept?: true;
    };

/**
 * Whether the environment runs as far as restart, reset and the idle warning are concerned: from the moment it
 * answered running until something stopped or failed it. A lost connection, a takeover and an exited shell
 * leave the container running; a session-expired status counts as the status it keeps showing. A pending restart
 * or reset reads as starting whatever its kept connection, so a second press is refused, the idle watcher stops
 * and Check keeps the starting reason, as before #570.
 */
export function isEnvironmentRunning(status: TerminalStatus): boolean {
  switch (status.kind) {
    case "connecting":
    case "running":
    case "reconnecting":
    case "taken-over":
    case "shell-exited":
      return true;
    case "failed":
      return status.failure.kind === "reconnect-failed";
    case "session-expired":
      return isEnvironmentRunning(status.shown);
    case "starting":
    case "stopped":
      return false;
  }
}
