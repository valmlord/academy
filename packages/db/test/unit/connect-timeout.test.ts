import { createServer, type Server, type Socket } from "node:net";
import { sql } from "drizzle-orm";
import pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type DbHandle } from "../../src/client.js";
import { PoolConnectTimeoutError } from "../../src/errors.js";
import { inspected } from "../assertions.js";

// Far below vitest's default 5 s testTimeout (vitest.config.ts sets none), so a connect that the
// bound does not end fails the test on that timeout; with this bound the rejections came at
// 202-276 ms (measured for #393).
const CONNECT_TIMEOUT_TEST_MS = 200;
const CANARY_PASSWORD = "canary-u10";
// pg-pool 3.14.0's text for a connect it gave up on (index.js:276), the text withTimeoutCode in
// client.ts matches.
const PG_POOL_CONNECT_TIMEOUT_MESSAGE = "Connection terminated due to connection timeout";

let servers: Server[] = [];
let sockets: Socket[] = [];
let handles: DbHandle[] = [];

afterEach(async () => {
  // Destroyed first: a connect still waiting on one of them would keep handle.close() pending.
  for (const socket of sockets) {
    socket.destroy();
  }
  sockets = [];
  await Promise.all(handles.map((handle) => handle.close()));
  handles = [];
  await Promise.all(
    servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
  servers = [];
});

/** A TCP server on 127.0.0.1 that accepts every connection and never sends a byte. */
async function silentServerPort(): Promise<number> {
  const server = createServer((socket) => {
    sockets.push(socket);
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("the silent server has no TCP port");
  }
  return address.port;
}

async function silentHandle(): Promise<{ handle: DbHandle; pool: pg.Pool }> {
  const port = await silentServerPort();
  const handle = createDb(`postgres://u:${CANARY_PASSWORD}@127.0.0.1:${port}/x`, {
    connectionTimeoutMs: CONNECT_TIMEOUT_TEST_MS,
  });
  handles.push(handle);
  const pool: unknown = Reflect.get(handle.db, "$client");
  if (!(pool instanceof pg.Pool)) {
    throw new Error("db.$client is not a pg.Pool");
  }
  return { handle, pool };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("expected a rejection, but the promise resolved");
    },
    (error: unknown) => error,
  );
}

function causeOf(error: unknown): unknown {
  return typeof error === "object" && error !== null && "cause" in error ? error.cause : undefined;
}

function expectConnectTimeout(error: unknown): void {
  expect(error).toBeInstanceOf(PoolConnectTimeoutError);
  expect(error).toHaveProperty("code", "08001");
  expect(error).toHaveProperty("cause.message", PG_POOL_CONNECT_TIMEOUT_MESSAGE);
  expect(inspected(error)).not.toContain(CANARY_PASSWORD);
}

describe("U10 a new connection that does not open within connectionTimeoutMs", () => {
  it("rejects db.execute with PoolConnectTimeoutError (08001) under drizzle's error", async () => {
    const { handle, pool } = await silentHandle();

    const error = await rejection(handle.db.execute(sql`SELECT 1`));

    expect(error).not.toHaveProperty("code");
    expectConnectTimeout(causeOf(error));
    expect(inspected(error)).not.toContain(CANARY_PASSWORD);
    expect(pool.totalCount).toBe(0);
  });

  it("rejects db.transaction with PoolConnectTimeoutError (08001) without running the callback", async () => {
    const { handle, pool } = await silentHandle();
    let hasRun = false;

    const error = await rejection(
      handle.db.transaction(async () => {
        hasRun = true;
      }),
    );

    expectConnectTimeout(error);
    expect(hasRun).toBe(false);
    expect(pool.totalCount).toBe(0);
  });

  it("rejects the pool's own query with PoolConnectTimeoutError (08001)", async () => {
    const { pool } = await silentHandle();

    const error = await rejection(pool.query("SELECT 1"));

    expectConnectTimeout(error);
    expect(pool.totalCount).toBe(0);
  });
});
