// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  agentApiKeyNote,
  environmentStartingStatus,
  volumeRecreatedNote,
  workspaceResetNote,
} from "@/lib/copy";
import type { TerminalStatus } from "@/lib/terminal/state";
import { isStatusLineShown, isStatusTextDelayed, statusView } from "./status-view";

// #106 design 2.5: the icon, the details code and the reset note per status
// (prototype.html F8.1 for the icons; D3 for the codes), and the agent API key note (#170).

const STOPPED: TerminalStatus = { kind: "stopped", isMemoryLimit: false };
const DOCKER_DOWN: TerminalStatus = { kind: "failed", failure: { kind: "docker-down" } };

describe("statusView icon and details", () => {
  it.each<{
    name: string;
    status: TerminalStatus;
    icon: string | null;
    code: string | null;
  }>([
    {
      name: "docker-down",
      status: DOCKER_DOWN,
      icon: "destructive",
      code: "docker-unavailable",
    },
    {
      name: "image-missing",
      status: {
        kind: "failed",
        failure: { kind: "image-missing", image: "academy-workspace:dev" },
      },
      icon: "destructive",
      code: "image-missing",
    },
    {
      name: "rejected",
      status: { kind: "failed", failure: { kind: "rejected" } },
      icon: "destructive",
      code: "workspace-identity-mismatch",
    },
    {
      name: "start-failed",
      status: { kind: "failed", failure: { kind: "start-failed" } },
      icon: "destructive",
      code: null,
    },
    {
      name: "reconnect-failed",
      status: { kind: "failed", failure: { kind: "reconnect-failed" } },
      icon: "destructive",
      code: null,
    },
    {
      name: "limits",
      status: { kind: "stopped", isMemoryLimit: true },
      icon: "destructive",
      code: "memory-limit",
    },
    { name: "stopped", status: STOPPED, icon: "muted", code: null },
    {
      name: "taken-over",
      status: { kind: "taken-over" },
      icon: "muted",
      code: null,
    },
    {
      name: "shell-exited",
      status: { kind: "shell-exited" },
      icon: "muted",
      code: null,
    },
    {
      name: "reconnecting",
      status: { kind: "reconnecting" },
      icon: "warning",
      code: null,
    },
    {
      name: "connecting",
      status: { kind: "connecting" },
      icon: "success",
      code: null,
    },
    { name: "running", status: { kind: "running" }, icon: "success", code: null },
    {
      name: "starting",
      status: { kind: "starting", copy: "starting", startedAt: 0, isSlow: false },
      icon: null,
      code: null,
    },
    {
      name: "session-expired over docker-down",
      status: { kind: "session-expired", shown: DOCKER_DOWN },
      icon: "destructive",
      code: "docker-unavailable",
    },
    {
      name: "session-expired over stopped",
      status: { kind: "session-expired", shown: STOPPED },
      icon: "muted",
      code: null,
    },
  ])("$name: icon $icon, details $code", ({ status, icon, code }) => {
    const view = statusView(status);

    expect(view.icon).toBe(icon);
    expect(view.detailsCode).toBe(code);
  });
});

describe("isStatusLineShown", () => {
  it.each<{ name: string; status: TerminalStatus; isShown: boolean }>([
    { name: "a running environment", status: { kind: "running" }, isShown: false },
    { name: "a connecting terminal", status: { kind: "connecting" }, isShown: false },
    {
      name: "a running environment with the reset note",
      status: { kind: "running", note: "workspace-reset" },
      isShown: true,
    },
    {
      name: "a running environment without the agent key",
      status: { kind: "running", isAgentKeyMissing: true },
      isShown: true,
    },
    { name: "a lost connection", status: { kind: "reconnecting" }, isShown: true },
    { name: "a stopped environment", status: STOPPED, isShown: true },
  ])("is $isShown for $name", ({ status, isShown }) => {
    expect(isStatusLineShown(statusView(status))).toBe(isShown);
  });
});

describe("statusView reset note", () => {
  it.each<TerminalStatus>([
    { kind: "running", note: "workspace-reset" },
    { kind: "connecting", note: "workspace-reset" },
  ])("shows the reset note while $kind carries it", (status) => {
    expect(statusView(status).note).toBe(workspaceResetNote);
  });

  it.each<TerminalStatus>([{ kind: "running" }, { kind: "connecting" }])(
    "shows no note while $kind carries none",
    (status) => {
      expect(statusView(status).note).toBeNull();
    },
  );
});

describe("statusView recreated folder note", () => {
  it.each<TerminalStatus>([
    { kind: "running", note: "volume-recreated" },
    { kind: "connecting", note: "volume-recreated" },
  ])("shows the recreated note while $kind carries it", (status) => {
    expect(statusView(status).note).toBe(volumeRecreatedNote);
  });

  it("keeps the recreated note of the status a session-expired status shows", () => {
    const status: TerminalStatus = {
      kind: "session-expired",
      shown: { kind: "running", note: "volume-recreated" },
    };

    expect(statusView(status).note).toBe(volumeRecreatedNote);
  });
});

describe("statusView agent API key note", () => {
  it.each<TerminalStatus>([
    { kind: "running", isAgentKeyMissing: true },
    { kind: "connecting", isAgentKeyMissing: true },
  ])("gives the key note with no action and no details code ($kind)", (status) => {
    const view = statusView(status);

    expect(view.agentKeyNote).toBe(agentApiKeyNote);
    expect(view.action).toBeNull();
    expect(view.detailsCode).toBeNull();
  });
});

describe("isStatusTextDelayed", () => {
  const STARTING: TerminalStatus = {
    kind: "starting",
    copy: "starting",
    startedAt: 0,
    isSlow: false,
  };
  const expired = (shown: TerminalStatus): TerminalStatus => ({ kind: "session-expired", shown });

  it.each<{ name: string; shown: TerminalStatus | null; next: TerminalStatus; isDelayed: boolean }>(
    [
      {
        name: "an expiry that shows stopped after starting",
        shown: STARTING,
        next: expired({ kind: "stopped", isMemoryLimit: false }),
        isDelayed: true,
      },
      {
        name: "an expiry that shows docker-down after connecting",
        shown: { kind: "connecting" },
        next: expired({ kind: "failed", failure: { kind: "docker-down" } }),
        isDelayed: true,
      },
      {
        name: "an expiry that keeps the same starting text",
        shown: STARTING,
        next: expired(STARTING),
        isDelayed: false,
      },
      {
        name: "an expiry that keeps the same connecting text",
        shown: { kind: "connecting" },
        next: expired({ kind: "connecting" }),
        isDelayed: false,
      },
      {
        name: "the key note composed on inside an expiry already shown",
        shown: expired({ kind: "connecting" }),
        next: expired({ kind: "connecting", isAgentKeyMissing: true }),
        isDelayed: false,
      },
      {
        name: "a failure that is no expiry",
        shown: STARTING,
        next: { kind: "failed", failure: { kind: "start-failed" } },
        isDelayed: false,
      },
      {
        name: "an expiry before any status showed",
        shown: null,
        next: expired(STARTING),
        isDelayed: false,
      },
    ],
  )("holds the bar back for $name: $isDelayed", ({ shown, next, isDelayed }) => {
    expect(isStatusTextDelayed(shown, next)).toBe(isDelayed);
  });
});

describe("statusView of a pending restart and of the kept expiry (#570)", () => {
  const STARTING = { kind: "starting", copy: "starting", startedAt: 0, isSlow: false } as const;

  it.each<{
    row: number;
    connection: TerminalStatus | undefined;
    isAwaitingAttach: boolean;
    isConnectionLost: boolean;
  }>([
    { row: 1, connection: { kind: "connecting" }, isAwaitingAttach: true, isConnectionLost: false },
    { row: 2, connection: { kind: "running" }, isAwaitingAttach: false, isConnectionLost: false },
    {
      row: 3,
      connection: { kind: "reconnecting" },
      isAwaitingAttach: false,
      isConnectionLost: true,
    },
    {
      row: 4,
      connection: { kind: "taken-over" },
      isAwaitingAttach: false,
      isConnectionLost: false,
    },
    { row: 5, connection: undefined, isAwaitingAttach: false, isConnectionLost: false },
  ])(
    "keeps the starting text and follows the kept connection's frame, row $row (SV-K1)",
    ({ connection, isAwaitingAttach, isConnectionLost }) => {
      const status: TerminalStatus =
        connection === undefined ? STARTING : { ...STARTING, connection };

      const view = statusView(status);

      expect(view).toMatchObject({
        text: environmentStartingStatus,
        action: null,
        startedAt: 0,
        isAwaitingAttach,
        isConnectionLost,
      });
    },
  );

  it.each<{ row: number; isConnectionKept: boolean; isAwaitingAttach: boolean }>([
    { row: 1, isConnectionKept: true, isAwaitingAttach: true },
    { row: 2, isConnectionKept: false, isAwaitingAttach: false },
  ])(
    "awaits the attach of a session-expired connection only when it is kept, row $row (SV-K2)",
    ({ isConnectionKept, isAwaitingAttach }) => {
      const status: TerminalStatus = isConnectionKept
        ? { kind: "session-expired", shown: { kind: "connecting" }, isConnectionKept: true }
        : { kind: "session-expired", shown: { kind: "connecting" } };

      expect(statusView(status).isAwaitingAttach).toBe(isAwaitingAttach);
    },
  );
});
