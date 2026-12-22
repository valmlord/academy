import { expect } from "vitest";
import {
  type CheckRunLog,
  type CheckRunLogRecord,
  formatCheckRunLogLine,
} from "@/lib/check-run/log";

// Defence in depth for the check run log: the record type and the formatter decide what a line can
// hold, and this asserts on the formatted lines that no secret of the test reached one.

// A shorter value can occur in a line by chance.
const MIN_SECRET_LENGTH = 8;

/**
 * Contained in every `exit` stdout an integration test commits, so the absence check can look for the
 * grader's output. Upper-case, so it can never pass the id slug pattern of the log formatter.
 */
export const STDOUT_MARKER = "STDOUT-MARKER-R8VZ";

export interface CollectingLog {
  log: CheckRunLog;
  records: CheckRunLogRecord[];
  /** Each record as the console sink would print it. */
  lines: string[];
}

export function collectingLog(): CollectingLog {
  const records: CheckRunLogRecord[] = [];
  const lines: string[] = [];
  const log: CheckRunLog = (record) => {
    records.push(record);
    lines.push(formatCheckRunLogLine(record));
  };
  return { log, records, lines };
}

export function expectNoSecretInLog(lines: readonly string[], secrets: readonly string[]): void {
  for (const secret of secrets) {
    expect(secret.length, `secret "${secret}" is too short to check`).toBeGreaterThanOrEqual(
      MIN_SECRET_LENGTH,
    );
    for (const line of lines) expect(line).not.toContain(secret);
  }
}
