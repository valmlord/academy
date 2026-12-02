import { describe, expect, it } from "vitest";
import {
  type CheckLogLevel,
  type EndLogFields,
  endLogLevel,
  setupExitReason,
} from "../../../src/checks/lines.js";
import { CHECK_SCRIPT } from "../../../src/docker/spec.js";

function fields(overrides: Partial<EndLogFields>): EndLogFields {
  return {
    end: "no-result",
    stage: null,
    exit: null,
    reason: null,
    cause: null,
    refusal: null,
    phase: "deciding",
    ...overrides,
  };
}

describe("setup exit reasons", () => {
  it.each([
    { status: 119, reason: "scratch-not-empty", exit: 119 },
    { status: 120, reason: "scratch-dir", exit: 120 },
    { status: 121, reason: "checks-dir", exit: 121 },
    { status: 122, reason: "tar", exit: 122 },
    { status: 123, reason: "work-dir", exit: 123 },
    { status: 124, reason: "home-dir", exit: 124 },
    { status: 125, reason: "tmp-dir", exit: 125 },
    { status: 7, reason: "setup-exit", exit: 7 },
    { status: "running", reason: "setup-exit", exit: null },
    { status: "gone", reason: "setup-exit", exit: null },
    { status: "rejected", reason: "setup-exit", exit: null },
  ] as const)("names every setup exit: $status", ({ status, reason, exit }) => {
    expect(setupExitReason(status)).toEqual({ reason, exit });
  });

  it.each([
    { code: 119, command: "ls -A" },
    { code: 120, command: "chmod" },
    { code: 121, command: 'mkdir -m 700 "$d"' },
    { code: 122, command: "tar -x" },
    { code: 123, command: "/workspace/home/work" },
    { code: 124, command: '"$s/home"' },
    { code: 125, command: '"$s/tmp"' },
  ])(
    "every named setup exit is the exit of the script line that runs its command: $code",
    ({ code, command }) => {
      const lines = CHECK_SCRIPT.split("\n").filter((line) => line.endsWith(`exit ${code}`));
      const named = setupExitReason(code).reason;

      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(command);
      expect(named).not.toBe("setup-exit");
    },
  );
});

describe("end log levels", () => {
  const rows: Array<{ row: string; fields: EndLogFields; level: CheckLogLevel }> = [
    {
      row: "E1 no free slot",
      fields: fields({
        end: "not-started",
        stage: "exec-create",
        reason: "no-free-slot",
        phase: "slot",
      }),
      level: "info",
    },
    {
      row: "E2 checks refused",
      fields: fields({ end: "not-started", stage: "checks-missing", reason: "checks-refused" }),
      level: "warn",
    },
    {
      row: "E2 checks read",
      fields: fields({ end: "not-started", stage: "checks-missing", reason: "checks-read" }),
      level: "warn",
    },
    {
      row: "E3 inspect",
      fields: fields({ end: "not-started", stage: "exec-create", reason: "inspect" }),
      level: "warn",
    },
    {
      row: "E3 container-stopped",
      fields: fields({
        end: "not-started",
        stage: "container-not-running",
        reason: "container-stopped",
      }),
      level: "info",
    },
    {
      row: "E4 internal",
      fields: fields({ end: "not-started", stage: "exec-start", reason: "internal" }),
      level: "error",
    },
    {
      row: "E5 119",
      fields: fields({
        end: "not-started",
        stage: "exec-start",
        exit: 119,
        reason: "scratch-not-empty",
      }),
      level: "warn",
    },
    {
      row: "E5 123",
      fields: fields({ end: "not-started", stage: "exec-start", exit: 123, reason: "work-dir" }),
      level: "info",
    },
    {
      row: "E5 rejected",
      fields: fields({ end: "not-started", stage: "exec-start", reason: "setup-exit" }),
      level: "warn",
    },
    { row: "E6 framing", fields: fields({ reason: "stream-framing" }), level: "warn" },
    { row: "E6 socket error", fields: fields({ reason: "stream-socket-error" }), level: "warn" },
    { row: "E7 exit", fields: fields({ end: "exit", exit: 0 }), level: "info" },
    {
      row: "E8 container ended",
      fields: fields({ end: "container-ended", exit: 137 }),
      level: "info",
    },
    {
      row: "E9 gone, container not running",
      fields: fields({ end: "container-ended", reason: "exec-gone" }),
      level: "info",
    },
    { row: "E10 gone, container running", fields: fields({ reason: "exec-gone" }), level: "warn" },
    {
      row: "E11 exit status error",
      fields: fields({ reason: "exit-status-error" }),
      level: "warn",
    },
    {
      row: "E12 container unknown",
      fields: fields({ end: "exit", exit: 0, reason: "container-unknown" }),
      level: "warn",
    },
    {
      row: "E13 gone, inspect rejected",
      fields: fields({ reason: "exec-gone", cause: "DockerApiError" }),
      level: "warn",
    },
    {
      row: "E14 start bound",
      fields: fields({ end: "not-started", stage: "exec-create", reason: "start-bound" }),
      level: "warn",
    },
    { row: "E15 timeout", fields: fields({ end: "timeout-kill" }), level: "info" },
    { row: "E16 decide cap", fields: fields({ reason: "decide-cap" }), level: "warn" },
    {
      row: "E17 caller close",
      fields: fields({ end: "aborted", reason: "caller-close" }),
      level: "info",
    },
    {
      row: "E18 internal",
      fields: fields({ reason: "internal", phase: "running" }),
      level: "error",
    },
    {
      row: "E19 workspace stop",
      fields: fields({ end: "service-stop", reason: "workspace-stop", phase: "running" }),
      level: "info",
    },
    {
      row: "E20 shutdown",
      fields: fields({ end: "service-stop", reason: "shutdown", phase: "slot" }),
      level: "info",
    },
  ];

  it.each(rows)("gives each end of the end table its level: $row", ({ fields: end, level }) => {
    expect(endLogLevel(end)).toBe(level);
  });
});
