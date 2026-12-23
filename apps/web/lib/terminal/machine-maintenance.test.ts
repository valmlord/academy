// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Harness,
  harness,
  RUNNING,
  settle,
  T0,
  ticket,
  toRunning,
} from "@/test/terminal-machine";

// U-machine, restart and reset (#106 design 3.2): both leave a running environment through ST, drop the old
// connection before the server call, and only a reset that answered running shows the reset note.

const RENEW_IN_MS = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("restart and reset", () => {
  it("restarts from running through starting and never shows the stop of the old socket", async () => {
    const h = harness();
    const old = await toRunning(h);

    h.machine.restart();

    expect(h.status()).toMatchObject({ kind: "starting", copy: "starting" });
    expect(old.closeCalls).toBe(1);
    expect(h.restarts).toHaveLength(1);
    old.closedBy(4002);
    h.restarts[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    h.lastSocket().attached(false);
    expect(h.status()).toEqual({ kind: "running" });
    expect(h.statuses.map((status) => status.kind)).not.toContain("stopped");
  });

  it("resets with the creating copy and keeps the reset note until the status changes", async () => {
    const h = harness();
    await toRunning(h);

    h.machine.reset();

    expect(h.status()).toMatchObject({ kind: "starting", copy: "creating" });
    expect(h.resets).toHaveLength(1);
    h.resets[0]?.resolve(RUNNING);
    await settle();
    expect(h.status()).toEqual({ kind: "connecting", note: "workspace-reset" });
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    const socket = h.lastSocket();
    socket.attached(false);
    expect(h.status()).toEqual({ kind: "running", note: "workspace-reset" });
    socket.closedBy(1006);
    expect(h.status()).toEqual({ kind: "reconnecting" });
    vi.advanceTimersByTime(1000);
    h.lastOpen().resolve(ticket("t3"));
    await settle();
    h.lastSocket().attached(false);
    expect(h.status()).toEqual({ kind: "running" });
    expect(h.status()).not.toHaveProperty("note");
  });

  it("shows a failed reset as its failure and an unauthenticated one as an expired session", async () => {
    const failing = harness();
    await toRunning(failing);
    failing.machine.reset();
    failing.resets[0]?.resolve({ kind: "docker-down" });
    await settle();

    const expiring = harness();
    await toRunning(expiring);
    expiring.machine.reset();
    expiring.resets[0]?.resolve({ kind: "unauthenticated" });
    await settle();

    expect(failing.status()).toEqual({ kind: "failed", failure: { kind: "docker-down" } });
    expect(expiring.status()).toMatchObject({ kind: "session-expired" });
    expect(expiring.sessionExpired).toHaveBeenCalledTimes(1);
  });

  it("does nothing while the environment is stopped or still starting", async () => {
    const stopped = harness();
    const socket = await toRunning(stopped);
    socket.closedBy(4002);
    stopped.peeks[1]?.resolve({ kind: "stopped" });
    await settle();
    const starting = harness();
    starting.machine.mount();
    const stoppedBefore = stopped.status();
    const startingBefore = starting.status();

    for (const h of [stopped, starting]) {
      h.machine.restart();
      h.machine.reset();
    }

    expect(stopped.restarts).toEqual([]);
    expect(stopped.resets).toEqual([]);
    expect(stopped.status()).toEqual(stoppedBefore);
    expect(starting.restarts).toEqual([]);
    expect(starting.resets).toEqual([]);
    expect(starting.status()).toEqual(startingBefore);
  });

  it("drops a renewal in flight, so its late ticket opens no socket and its timer never fires", async () => {
    const h = harness();
    await toRunning(h, RENEW_IN_MS);
    vi.advanceTimersByTime(RENEW_IN_MS);
    const renewal = h.lastOpen();
    const socketsBefore = h.sockets.length;

    h.machine.restart();
    renewal.resolve(ticket("late", RENEW_IN_MS));
    await settle();
    const opensAfterRestart = h.opens.length;
    vi.advanceTimersByTime(10 * RENEW_IN_MS);

    expect(h.sockets).toHaveLength(socketsBefore);
    expect(h.opens).toHaveLength(opensAfterRestart);
  });

  it("shows a rejected restart as a failed start", async () => {
    const h = harness();
    await toRunning(h);

    h.machine.restart();
    h.restarts[0]?.reject(new Error("network"));
    await settle();

    expect(h.status()).toEqual({ kind: "failed", failure: { kind: "start-failed" } });
  });

  it("opens nothing when the restart answers after an unmount", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();
    const opensBefore = h.opens.length;

    h.machine.unmount();
    h.restarts[0]?.resolve(RUNNING);
    await settle();

    expect(h.opens).toHaveLength(opensBefore);
  });

  it("ignores restart and reset after an unmount even though the kept status reads running", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.unmount();
    const statusesBefore = h.statuses.length;

    h.machine.restart();
    h.machine.reset();

    expect(h.status()).toEqual({ kind: "running" });
    expect(h.restarts).toEqual([]);
    expect(h.resets).toEqual([]);
    expect(h.statuses).toHaveLength(statusesBefore);
  });

  it.each([
    {
      name: "restart",
      act: (h: Harness) => h.machine.restart(),
      calls: (h: Harness) => h.restarts,
    },
    { name: "reset", act: (h: Harness) => h.machine.reset(), calls: (h: Harness) => h.resets },
  ])(
    "M1 $name opens the terminal again, then names the run, when the server refuses because a check runs",
    async ({ act, calls }) => {
      const h = harness();
      await toRunning(h);
      const statusAtReport: string[] = [];
      h.checkRunning.mockImplementation(() => statusAtReport.push(h.status().kind));

      act(h);
      calls(h)[0]?.resolve({ kind: "check-running", runningAttemptId: "attempt-1" });
      await settle();
      const statusAfterRefusal = h.status();
      h.lastOpen().resolve(ticket("t2"));
      await settle();
      h.lastSocket().attached(false);

      expect(h.checkRunning.mock.calls).toEqual([["attempt-1"]]);
      expect(statusAtReport).toEqual(["connecting"]);
      expect(statusAfterRefusal).toEqual({ kind: "connecting" });
      expect(h.status()).toEqual({ kind: "running" });
      expect(h.statuses.map((status) => status.kind)).not.toContain("failed");
    },
  );
});

// ia.md R2 B37: a 401 on the restart's or reset's own request (the call, or the ticket after a call that answered
// running) marks the expired session, and the machine then refuses both until a reload.
describe("restart and reset answered unauthenticated", () => {
  /** Restart from running, the call answers running, the ticket after it answers unauthenticated. */
  async function toRestartTicketExpired(h: Harness): Promise<void> {
    await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();
  }

  it.each([
    {
      name: "restart",
      act: (h: Harness) => h.machine.restart(),
      calls: (h: Harness) => h.restarts,
    },
    { name: "reset", act: (h: Harness) => h.machine.reset(), calls: (h: Harness) => h.resets },
  ])(
    "marks the expired session as its own when the $name call answers unauthenticated (MM-1)",
    async ({ act, calls }) => {
      const h = harness();
      await toRunning(h);

      act(h);
      calls(h)[0]?.resolve({ kind: "unauthenticated" });
      await settle();

      expect(h.status()).toMatchObject({
        kind: "session-expired",
        shown: { kind: "starting" },
        isMaintenanceUnauthenticated: true,
      });
    },
  );

  it("marks it when the ticket after a restart that answered running answers unauthenticated (MM-2)", async () => {
    const h = harness();

    await toRestartTicketExpired(h);

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting" },
      isMaintenanceUnauthenticated: true,
    });
  });

  it("does not mark it when the ticket after a restart refused by a running check answers unauthenticated (MM-3)", async () => {
    const h = harness();
    await toRunning(h);
    h.machine.restart();
    h.restarts[0]?.resolve({ kind: "check-running", runningAttemptId: "attempt-1" });
    await settle();

    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();

    expect(h.status()).toEqual({ kind: "session-expired", shown: { kind: "connecting" } });
  });

  it("refuses restart and reset after the ticket of a successful restart answered unauthenticated (MM-4)", async () => {
    const h = harness();
    await toRestartTicketExpired(h);
    const before = h.status();

    h.machine.restart();
    h.machine.reset();

    expect(h.restarts).toHaveLength(1);
    expect(h.resets).toHaveLength(0);
    expect(h.status()).toEqual(before);
  });

  it("still restarts out of an expiry another request found (MM-5)", async () => {
    const h = harness();
    h.machine.mount();
    h.peeks[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();

    h.machine.restart();

    expect(h.restarts).toHaveLength(1);
  });

  it("keeps the mark when the agent key note is composed on (MM-6)", async () => {
    const h = harness();
    await toRestartTicketExpired(h);

    h.agentKeyReads.at(-1)?.resolve({ kind: "known", hasAgentApiKey: false });
    await settle();

    expect(h.status()).toEqual({
      kind: "session-expired",
      shown: { kind: "connecting", isAgentKeyMissing: true },
      isMaintenanceUnauthenticated: true,
    });
  });
});
