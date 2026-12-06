import { type CheckRunLog, checkRunLogLevel, formatCheckRunLogLine } from "./log";
import { CheckRunRegistry } from "./registry";

// The only file of lib/check-run exempt from noConsole and noRestrictedGlobals (biome.json), so it
// holds only the process's slots (each get... below) and the console sink.

// Kept on globalThis, because next dev re-evaluates an edited module, and the instrumentation bundle,
// route bundles and the custom server can hold separate module instances in one process: a
// module-scope registry would split the live state between them.
const REGISTRY_SLOT = Symbol.for("academy.web.check-runs");

// globalThis declares no slot for this symbol; the assertion adds exactly that one, optional.
const slots = globalThis as typeof globalThis & { [REGISTRY_SLOT]?: CheckRunRegistry };

/** The process's one registry, created on first use. */
export function getCheckRunRegistry(): CheckRunRegistry {
  slots[REGISTRY_SLOT] ??= new CheckRunRegistry(consoleCheckRunLog);
  return slots[REGISTRY_SLOT];
}

export const consoleCheckRunLog: CheckRunLog = (record) => {
  const line = formatCheckRunLogLine(record);
  if (checkRunLogLevel(record.event) === "warn") {
    console.warn(line);
  } else {
    console.error(line);
  }
};
