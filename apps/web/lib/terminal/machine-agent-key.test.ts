// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentKeyResult } from "@/lib/workspace/environment";
import {
  type FakeSocket,
  type Harness,
  harness,
  RUNNING,
  settle,
  T0,
  ticket,
  toAttachPending,
  toRunning,
} from "@/test/terminal-machine";
import type { TerminalStatus } from "./state";

// U-machine, the agent API key note (#170): the machine reads the key status after the page-load peek and on each
// attach answered `resumed: false`, and flags connecting and running while the last applied answer says no key.

const RENEW_IN_MS = 60_000;
const NO_KEY: AgentKeyResult = { kind: "known", hasAgentApiKey: false };
const HAS_KEY: AgentKeyResult = { kind: "known", hasAgentApiKey: true };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Mount and peek `running`: the ticket and the first agent key read are pending (CO). */
async function peekRunning(h: Harness): Promise<void> {
  h.machine.mount();
  h.peeks[0]?.resolve(RUNNING);
  await settle();
}

/** As `peekRunning`, then the first agent key read answers `result`: CO with the ticket pending. */
async function mountKnowing(h: Harness, result: AgentKeyResult): Promise<void> {
  await peekRunning(h);
  h.agentKeyReads[0]?.resolve(result);
  await settle();
}

/** The pending ticket arrives and its socket attaches with `resumed: false` (RU). */
async function toRunningFrom(h: Harness): Promise<FakeSocket> {
  h.lastOpen().resolve(ticket("t1"));
  await settle();
  const socket = h.lastSocket();
  socket.attached(false);
  return socket;
}

/** Running on `old`, the renewal timer fired and the renewal ticket arrived: returns the renewal socket. */
async function withRenewalSocket(h: Harness): Promise<FakeSocket> {
  await toRunning(h, RENEW_IN_MS);
  vi.advanceTimersByTime(RENEW_IN_MS);
  h.lastOpen().resolve(ticket("t2", RENEW_IN_MS));
  await settle();
  return h.lastSocket();
}

function expectShown(h: Harness, status: TerminalStatus): void {
  expect(h.status()).toEqual(status);
  expect(h.statuses.at(-1)).toEqual(status);
}

describe("agent API key note: when it shows", () => {
  it("shows the key note on connecting and running once a read answered no key", async () => {
    const h = harness();

    await mountKnowing(h, NO_KEY);
    const connecting = h.status();
    const connectingEmitted = h.statuses.at(-1);
    await toRunningFrom(h);

    expect(connecting).toEqual({ kind: "connecting", isAgentKeyMissing: true });
    expect(connectingEmitted).toEqual({ kind: "connecting", isAgentKeyMissing: true });
    expectShown(h, { kind: "running", isAgentKeyMissing: true });
  });

  it("shows no key note when the read answered a key", async () => {
    const h = harness();

    await mountKnowing(h, HAS_KEY);
    const connecting = h.status();
    await toRunningFrom(h);

    expect(connecting).toEqual({ kind: "connecting" });
    expectShown(h, { kind: "running" });
  });

  it.each([
    {
      kind: "starting",
      arrange: async (): Promise<Harness> => {
        const h = harness();
        await mountKnowing(h, NO_KEY);
        await toRunningFrom(h);
        h.machine.restart();
        return h;
      },
    },
    {
      kind: "reconnecting",
      arrange: async (): Promise<Harness> => {
        const h = harness();
        await mountKnowing(h, NO_KEY);
        const socket = await toRunningFrom(h);
        socket.closedBy(1006);
        return h;
      },
    },
    ...[
      { kind: "taken-over", code: 4001 },
      { kind: "shell-exited", code: 4000 },
      { kind: "stopped", code: 4002 },
    ].map(({ kind, code }) => ({
      kind,
      arrange: async (): Promise<Harness> => {
        const h = harness();
        await mountKnowing(h, NO_KEY);
        const socket = await toRunningFrom(h);
        socket.closedBy(code);
        return h;
      },
    })),
    {
      kind: "failed start-failed",
      failure: "start-failed",
      arrange: async (): Promise<Harness> => {
        const h = harness();
        h.machine.mount();
        h.peeks[0]?.resolve({ kind: "absent" });
        await settle();
        h.agentKeyReads[0]?.resolve(NO_KEY);
        await settle();
        h.starts[0]?.reject(new Error("start rejected"));
        await settle();
        return h;
      },
    },
    {
      kind: "failed reconnect-failed",
      failure: "reconnect-failed",
      arrange: async (): Promise<Harness> => {
        const h = harness({ reconnectAttempts: 0 });
        await mountKnowing(h, NO_KEY);
        h.lastOpen().reject(new Error("open rejected"));
        await settle();
        return h;
      },
    },
  ])("hides the key note while the status is $kind", async ({ kind, failure, arrange }) => {
    const h = await arrange();

    const status = h.status();

    if (failure === undefined) expect(status.kind).toBe(kind);
    else expect(status).toEqual({ kind: "failed", failure: { kind: failure } });
    expect(status).not.toHaveProperty("isAgentKeyMissing");
    expect(h.statuses.at(-1)).not.toHaveProperty("isAgentKeyMissing");
  });

  it("shows no key note while no read has answered", async () => {
    const h = harness();

    await toRunning(h);

    expect(h.agentKeyReads.length).toBeGreaterThan(0);
    expectShown(h, { kind: "running" });
  });

  it.each([
    {
      name: "failed",
      answer: (read: Harness["agentKeyReads"][number]) => read.resolve({ kind: "failed" }),
    },
    {
      name: "unauthenticated",
      answer: (read: Harness["agentKeyReads"][number]) => read.resolve({ kind: "unauthenticated" }),
    },
    {
      name: "rejected",
      answer: (read: Harness["agentKeyReads"][number]) => read.reject(new Error("read rejected")),
    },
  ])("hides the key note when the latest read answers $name", async ({ answer }) => {
    const h = harness();
    await mountKnowing(h, NO_KEY);
    await toRunningFrom(h);
    const latest = h.agentKeyReads[1];
    if (latest === undefined) throw new Error("no second agent key read");

    answer(latest);
    await settle();

    expectShown(h, { kind: "running" });
    expect(h.sessionExpired).not.toHaveBeenCalled();
  });

  it("keeps the key note while a newer read is in flight", async () => {
    const h = harness();

    await mountKnowing(h, NO_KEY);
    await toRunningFrom(h);

    expect(h.agentKeyReads).toHaveLength(2);
    expectShown(h, { kind: "running", isAgentKeyMissing: true });
  });

  it("drops the reset note at the next status change and keeps the key note", async () => {
    const h = harness();
    await mountKnowing(h, NO_KEY);
    await toRunningFrom(h);

    h.machine.reset();
    h.resets[0]?.resolve(RUNNING);
    await settle();
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    h.lastSocket().attached(false);
    const afterReset = h.status();
    h.lastSocket().closedBy(1006);
    const reconnecting = h.status();
    vi.advanceTimersByTime(1000);
    h.lastOpen().resolve(ticket("t3"));
    await settle();
    h.lastSocket().attached(false);

    expect(afterReset).toEqual({
      kind: "running",
      note: "workspace-reset",
      isAgentKeyMissing: true,
    });
    expect(reconnecting).toEqual({ kind: "reconnecting" });
    expectShown(h, { kind: "running", isAgentKeyMissing: true });
  });

  it("shows the key note with the running text when a restart pressed while reconnecting answers 401 after the connection attached (KA-1)", async () => {
    const h = harness();
    await mountKnowing(h, NO_KEY);
    const old = await toRunningFrom(h);
    old.closedBy(1006);

    h.machine.restart();
    vi.advanceTimersByTime(1000);
    h.lastOpen().resolve(ticket("t2"));
    await settle();
    h.lastSocket().attached(false);
    h.restarts[0]?.resolve({ kind: "unauthenticated" });
    await settle();

    expectShown(h, {
      kind: "session-expired",
      shown: { kind: "running", isAgentKeyMissing: true },
      isMaintenanceUnauthenticated: true,
      isConnectionKept: true,
    });
  });
});

describe("agent API key note: when it is read", () => {
  it.each<{ outcome: string; settlePeek: (h: Harness) => void; issuedAfter: number }>([
    { outcome: "answers running", settlePeek: (h) => h.peeks[0]?.resolve(RUNNING), issuedAfter: 1 },
    ...(["absent", "stopped", "limits"] as const).map((kind) => ({
      outcome: `answers ${kind}`,
      settlePeek: (h: Harness) => h.peeks[0]?.resolve({ kind }),
      issuedAfter: 1,
    })),
    ...(["failed", "unauthenticated"] as const).map((kind) => ({
      outcome: `answers ${kind}`,
      settlePeek: (h: Harness) => h.peeks[0]?.resolve({ kind }),
      issuedAfter: 0,
    })),
    {
      outcome: "rejects",
      settlePeek: (h) => h.peeks[0]?.reject(new Error("peek rejected")),
      issuedAfter: 0,
    },
  ])(
    "reads the agent key status once the page-load peek $outcome",
    async ({ settlePeek, issuedAfter }) => {
      const h = harness();

      h.machine.mount();
      const readsAtMount = h.agentKeyReads.length;
      settlePeek(h);
      await settle();

      expect(readsAtMount).toBe(0);
      expect(h.agentKeyReads).toHaveLength(1);
      expect(h.agentKeyReadIssuedAfter).toEqual([issuedAfter]);
    },
  );

  it.each([
    { socket: "current", resumed: false, added: 1 },
    { socket: "current", resumed: true, added: 0 },
    { socket: "renewal", resumed: false, added: 1 },
    { socket: "renewal", resumed: true, added: 0 },
  ])(
    "reads again on an attach answered resumed $resumed on the $socket socket",
    async ({ socket, resumed, added }) => {
      const h = harness();
      const attaching =
        socket === "current" ? await toAttachPending(h) : await withRenewalSocket(h);
      const before = h.agentKeyReads.length;

      attaching.attached(resumed);

      expect(h.status().kind).toBe("running");
      expect(h.agentKeyReads).toHaveLength(before + added);
    },
  );
});

describe("agent API key note: answers in order", () => {
  it("drops an older read's answer once a newer answer was applied", async () => {
    const h = harness();
    await peekRunning(h);
    await toRunningFrom(h);

    h.agentKeyReads[1]?.resolve(NO_KEY);
    await settle();
    h.agentKeyReads[0]?.resolve(HAS_KEY);
    await settle();

    expectShown(h, { kind: "running", isAgentKeyMissing: true });
  });

  it("follows the live value inside a session-expired status", async () => {
    const h = harness();
    await peekRunning(h);
    h.lastOpen().resolve({ kind: "unauthenticated" });
    await settle();
    const expired = h.status();

    h.agentKeyReads[0]?.resolve(NO_KEY);
    await settle();

    expect(expired).toEqual({ kind: "session-expired", shown: { kind: "connecting" } });
    expectShown(h, {
      kind: "session-expired",
      shown: { kind: "connecting", isAgentKeyMissing: true },
    });
  });

  it("drops an answer that arrives after unmount", async () => {
    const h = harness();
    await peekRunning(h);
    h.machine.unmount();
    const emitted = h.statuses.length;

    h.agentKeyReads[0]?.resolve(NO_KEY);
    await settle();

    expect(h.statuses).toHaveLength(emitted);
  });

  it("applies an older read's answer while a newer read is pending", async () => {
    const h = harness();
    await peekRunning(h);
    await toRunningFrom(h);

    h.agentKeyReads[0]?.resolve(NO_KEY);
    await settle();

    expect(h.agentKeyReads).toHaveLength(2);
    expectShown(h, { kind: "running", isAgentKeyMissing: true });
  });
});
