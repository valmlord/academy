import { type CheckRunLog, checkRunLogLevel, formatCheckRunLogLine } from "./log";
import { CheckRunRegistry } from "./registry";
import { OpenStreamCounter } from "./stream";

// The only file of lib/check-run exempt from noConsole and noRestrictedGlobals (biome.json), so it
// holds only the process's slots (each get... below) and the console sink.

// Kept on globalThis, because next dev re-evaluates an edited module, and the instrumentation bundle,
// route bundles and the custom server can hold separate module instances in one process: a
// module-scope registry would split the live state between them.
const REGISTRY_SLOT = Symbol.for("academy.web.check-runs");
const STREAM_COUNTER_SLOT = Symbol.for("academy.web.check-stream-counter");

// globalThis declares no slot for these symbols; the assertion adds exactly those, optional.
const slots = globalThis as typeof globalThis & {
  [REGISTRY_SLOT]?: CheckRunRegistry;
  [STREAM_COUNTER_SLOT]?: OpenStreamCounter;
};

/** The process's one registry, created on first use. */
export function getCheckRunRegistry(): CheckRunRegistry {
  slots[REGISTRY_SLOT] ??= new CheckRunRegistry(consoleCheckRunLog);
  return slots[REGISTRY_SLOT];
}

/** The process's open check streams per user, created on first use. */
export function getOpenStreamCounter(): OpenStreamCounter {
  slots[STREAM_COUNTER_SLOT] ??= new OpenStreamCounter();
  return slots[STREAM_COUNTER_SLOT];
}

export const consoleCheckRunLog: CheckRunLog = (record) => {
  const line = formatCheckRunLogLine(record);
  if (checkRunLogLevel(record.event) === "warn") {
    console.warn(line);
  } else {
    console.error(line);
  }
};
