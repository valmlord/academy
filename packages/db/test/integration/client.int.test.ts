import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { createDb, type DbHandle } from "../../src/client.js";
import { inspected } from "../assertions.js";
import {
  type FreshDatabase,
  freshDatabase,
  sqlState,
  terminateOtherSessions,
  testPassword,
  type UncaughtErrors,
  uncaughtErrors,
  waitForSleepingStatement,
} from "./helpers.js";

const POOL_ERROR_WAIT_MS = 5_000;
const POLL_MS = 50;

let databases: FreshDatabase[] = [];
let handles: DbHandle[] = [];
let collectors: UncaughtErrors[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const collector of collectors) {
    collector.restore();
  }
  collectors = [];
  await Promise.all(handles.map((handle) => handle.close()));
  await Promise.all(databases.map((created) => created.drop()));
  handles = [];
  databases = [];
});

async function database(): Promise<string> {
  const created = await freshDatabase();
  databases.push(created);
  return created.url;
}

/** A string as console prints it; anything else fully inspected, so a secret in an object shows. */
function loggedArgument(argument: unknown): string {
  return typeof argument === "string" ? argument : inspected(argument);
}

async function waitUntil(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + POOL_ERROR_WAIT_MS;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await sleep(POLL_MS);
  }
}

describe("createDb pool errors", () => {
  it("I8 survives a terminated idle connection and reports it to onPoolError", async () => {
    const url = await database();
    const poolErrors: Error[] = [];
    const handle = createDb(url, { onPoolError: (error) => poolErrors.push(error) });
    handles.push(handle);
    await handle.db.execute(sql`SELECT 1`);

    await terminateOtherSessions(url);
    await waitUntil(() => poolErrors.length > 0, "onPoolError");

    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });

  it("I8b logs one line with the code and no connection string by default", async () => {
    const url = await database();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const handle = createDb(url);
    handles.push(handle);
    await handle.db.execute(sql`SELECT 1`);

    await terminateOtherSessions(url);
    await waitUntil(() => consoleError.mock.calls.length > 0, "the default pool error log");

    expect(consoleError).toHaveBeenCalledTimes(1);
    const logged = consoleError.mock.calls.flat().map(loggedArgument).join(" ");
    expect(logged).toContain("@academy/db: idle pool client error");
    expect(logged).toContain("57P01");
    expect(logged).not.toContain(testPassword());
    expect(logged).not.toContain(url);
  });
});

interface CheckedOutArrangement {
  url: string;
  handle: DbHandle;
  consoleError: MockInstance<typeof console.error>;
  escaped: string[];
}

/** A pool with the default logger whose one client is idle after a warm-up query. */
async function checkedOutArrangement(): Promise<CheckedOutArrangement> {
  const url = await database();
  const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const collector = uncaughtErrors();
  collectors.push(collector);
  const handle = createDb(url);
  handles.push(handle);
  await handle.db.execute(sql`SELECT 1`);
  return { url, handle, consoleError, escaped: collector.escaped };
}

describe("createDb checked-out client errors", () => {
  it("survives a backend termination between two statements of a transaction and logs one line with the code", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();

    const transaction = handle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1`);
      await terminateOtherSessions(url);
      await waitUntil(
        () => consoleError.mock.calls.length > 0 || escaped.length > 0,
        "the checked-out client error",
      );
      await tx.execute(sql`SELECT 1`);
    });

    await expect(transaction).rejects.toThrow();
    expect(escaped).toEqual([]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    const call = consoleError.mock.calls[0] ?? [];
    expect(call).toHaveLength(1);
    const [line] = call;
    expect(line).toMatch(/^@academy\/db: checked-out pool client error \(57P01\): /);
    expect(line).not.toContain(testPassword());
    expect(line).not.toContain(url);
    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });

  it("survives a backend termination during an active statement of a transaction and logs one line", async () => {
    const { url, handle, consoleError, escaped } = await checkedOutArrangement();
    let statementCode: string | undefined;

    const transaction = handle.db.transaction(async (tx) => {
      const statement = tx.execute(sql`SELECT pg_sleep(30)`);
      const outcome = statement.then(
        () => undefined,
        (error: unknown) => error,
      );
      await waitForSleepingStatement(url);
      await terminateOtherSessions(url);
      const failure = await outcome;
      statementCode = sqlState(failure).code;
      throw failure;
    });
    const transactionOutcome = await transaction.then(
      () => "resolved",
      () => "rejected",
    );

    expect(statementCode).toBe("57P01");
    expect(transactionOutcome).toBe("rejected");
    expect(escaped).toEqual([]);
    await waitUntil(() => consoleError.mock.calls.length > 0, "the checked-out client error");
    expect(consoleError).toHaveBeenCalledTimes(1);
    const call = consoleError.mock.calls[0] ?? [];
    expect(call).toHaveLength(1);
    const [line] = call;
    expect(line).toMatch(/^@academy\/db: checked-out pool client error \(unknown\): /);
    expect(line).not.toContain(testPassword());
    expect(line).not.toContain(url);
    const result = await handle.db.execute(sql`SELECT 1 AS alive`);
    expect(result.rows).toEqual([{ alive: 1 }]);
  });
});
