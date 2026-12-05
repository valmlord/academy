import { describe, expect, it } from "vitest";
import { type FixtureEntry, tarEntries, tarOf } from "../../support/tar-fixture.js";

const MTIME = new Date("2026-12-04T10:00:00Z");
const LEARNER = 1000;
const DIR = "projects/p";
const U1 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a51";
const U2 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a52";
const U3 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a53";
const U4 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a54";
const U5 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a55";
const U6 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a56";
const U7 = "0b6f8f5e-1c2d-4e3f-8a9b-0c1d2e3f4a57";

describe("tar fixture", () => {
  it("packs every entry type and a PAX path that tar-stream's extract reads back", async () => {
    const content = Buffer.from("x\n");
    const rows: FixtureEntry[] = [
      { name: `${DIR}/${U1}.jsonl`, type: "file", uid: LEARNER, mtime: MTIME, content },
      { name: `${DIR}/memory`, type: "directory", uid: LEARNER, mtime: MTIME },
      {
        name: `${DIR}/${U2}.jsonl`,
        type: "symlink",
        uid: LEARNER,
        mtime: MTIME,
        linkname: "/etc/hostname",
      },
      {
        name: `${DIR}/${U3}.jsonl`,
        type: "link",
        uid: LEARNER,
        mtime: MTIME,
        linkname: `${DIR}/${U1}.jsonl`,
      },
      { name: `${DIR}/${U4}.jsonl`, type: "fifo", uid: LEARNER, mtime: MTIME },
      { name: `${DIR}/${U5}.jsonl`, type: "contiguous-file", uid: LEARNER, mtime: MTIME },
      { name: `${DIR}/${U6}.jsonl`, type: "file", uid: 0, mtime: MTIME, content },
      {
        name: `${DIR}/${U7}.jsonl`,
        type: "file",
        uid: LEARNER,
        mtime: MTIME,
        content,
        pax: { path: `../../etc/${U7}.jsonl` },
      },
    ];

    const entries = await tarEntries(await tarOf(rows));

    const decoded = entries.map(({ header }) => [
      header.name,
      header.type,
      header.uid,
      header.linkname,
      header.size,
      header.mtime.getTime(),
    ]);
    const at = MTIME.getTime();
    expect(decoded).toEqual([
      [`${DIR}/${U1}.jsonl`, "file", LEARNER, null, 2, at],
      [`${DIR}/memory`, "directory", LEARNER, null, 0, at],
      [`${DIR}/${U2}.jsonl`, "symlink", LEARNER, "/etc/hostname", 0, at],
      [`${DIR}/${U3}.jsonl`, "link", LEARNER, `${DIR}/${U1}.jsonl`, 0, at],
      [`${DIR}/${U4}.jsonl`, "fifo", LEARNER, null, 0, at],
      [`${DIR}/${U5}.jsonl`, "contiguous-file", LEARNER, null, 0, at],
      [`${DIR}/${U6}.jsonl`, "file", 0, null, 2, at],
      [`../../etc/${U7}.jsonl`, "file", LEARNER, null, 2, at],
    ]);
  });
});
