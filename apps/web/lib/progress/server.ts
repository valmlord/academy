import "server-only";
import { cache } from "react";
import { getDb } from "../auth";
import { type ProgressRead, readStoredProgress, settleProgressRead } from "./stored-progress";

// Wiring only, as lib/course/server.ts: cache() reads once per request and keeps nothing across requests, so
// the retry button reads again. getDb() runs inside the thunk, so a missing DATABASE_URL is a failed read too.

export const getStoredProgress = cache(
  (userId: string): Promise<ProgressRead> =>
    settleProgressRead(
      () => readStoredProgress(getDb(), userId),
      (line) => console.error(line),
    ),
);
