import { describe, expect, it } from "vitest";
import type { ContainerStart } from "../../src/runtime.js";
import { StartRecords } from "../../src/start-records.js";

// U-sr: the start records of check slot trust, one per workspace, compared whole.

const WORKSPACE = "wks-a";
const START: ContainerStart = {
  containerId: "container-a",
  startedAt: "2026-12-04T09:11:48.576897969Z",
};
const OLDER_START: ContainerStart = { ...START, startedAt: "2026-12-04T08:00:00.123456789Z" };
const OTHER_ID_START: ContainerStart = { ...START, containerId: "container-b" };
const NEXT_START: ContainerStart = { ...START, startedAt: "2026-12-04T10:00:00.5Z" };

describe("StartRecords", () => {
  it("U-sr1: a record trusts exactly its start, another StartedAt or another Id of the workspace reads unrecorded", () => {
    const records = new StartRecords();

    records.record(WORKSPACE, START);

    expect(records.judge(WORKSPACE, START)).toBe("trusted");
    expect(records.judge(WORKSPACE, OLDER_START)).toBe("unrecorded");
    expect(records.judge(WORKSPACE, OTHER_ID_START)).toBe("unrecorded");
  });

  it("U-sr2: a mark of an older start of the same Id leaves the record trusted, a mark of the recorded start makes it untrusted until the next record", () => {
    const records = new StartRecords();
    records.record(WORKSPACE, START);

    records.markUntrusted(WORKSPACE, OLDER_START);
    const afterOlderMark = records.judge(WORKSPACE, START);
    records.markUntrusted(WORKSPACE, START);
    const afterMark = records.judge(WORKSPACE, START);
    records.record(WORKSPACE, NEXT_START);

    expect(afterOlderMark).toBe("trusted");
    expect(afterMark).toBe("untrusted");
    expect(records.judge(WORKSPACE, NEXT_START)).toBe("trusted");
  });

  it("U-sr3: drop makes the workspace unrecorded", () => {
    const records = new StartRecords();
    records.record(WORKSPACE, START);

    records.drop(WORKSPACE);

    expect(records.judge(WORKSPACE, START)).toBe("unrecorded");
  });
});
