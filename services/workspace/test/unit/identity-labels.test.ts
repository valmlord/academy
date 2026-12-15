import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  captureHelperLabels,
  captureHelperName,
  isCaptureHelper,
  LABEL,
  networkLabels,
  networkLabelsMatch,
  parseWorkspaceLabels,
  type WorkspaceKey,
  workspaceId,
  workspaceLabels,
  workspaceNames,
} from "../../src/identity.js";

const KEY: WorkspaceKey = {
  userId: "user_1",
  courseId: "ai-for-developers",
  lessonId: "agent-loop",
};
const INSTANCE = "local";

const userIds = fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/);
const slugs = fc.stringMatching(/^[a-z0-9]{1,8}(?:-[a-z0-9]{1,8}){0,3}$/);
const instances = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,15}$/);
const roles = fc.constantFrom("container" as const, "volume" as const);

function labelsWith(changes: Record<string, string | undefined>): Record<string, string> {
  const labels: Record<string, string> = workspaceLabels(INSTANCE, KEY, "container");
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) delete labels[name];
    else labels[name] = value;
  }
  return labels;
}

describe("workspace labels", () => {
  it("are exactly the eight identity labels", () => {
    expect(workspaceLabels(INSTANCE, KEY, "volume")).toEqual({
      "academy.workspace.managed": "true",
      "academy.workspace.schema": "1",
      "academy.workspace.instance": "local",
      "academy.workspace.role": "volume",
      "academy.workspace.id": workspaceId(INSTANCE, KEY),
      "academy.workspace.user": "user_1",
      "academy.workspace.course": "ai-for-developers",
      "academy.workspace.lesson": "agent-loop",
    });
  });

  it("round-trip to the same key, id and role for any valid key", () => {
    fc.assert(
      fc.property(
        instances,
        userIds,
        slugs,
        slugs,
        roles,
        (instance, userId, courseId, lessonId, role) => {
          const key = { userId, courseId, lessonId };

          const parsed = parseWorkspaceLabels(workspaceLabels(instance, key, role), instance);

          expect(parsed).toEqual({ kind: "valid", key, id: workspaceId(instance, key), role });
        },
      ),
    );
  });

  it("parse as other-schema when a managed object of this instance has schema 2", () => {
    expect(parseWorkspaceLabels(labelsWith({ [LABEL.schema]: "2" }), INSTANCE)).toEqual({
      kind: "other-schema",
      schema: "2",
    });
  });

  it.each([
    ["the user label is missing", { [LABEL.user]: undefined }],
    ["the lesson label is not a slug", { [LABEL.lesson]: "Agent Loop" }],
    ["the schema label is missing", { [LABEL.schema]: undefined }],
    ["the schema label is malformed", { [LABEL.schema]: "v2" }],
    ["the schema label is empty", { [LABEL.schema]: "" }],
    ["the id label differs from the recomputed id", { [LABEL.id]: "0".repeat(20) }],
    ["the role is network", { [LABEL.role]: "network" }],
    ["the managed label is not true", { [LABEL.managed]: "false" }],
    ["the instance is another one", { [LABEL.instance]: "t31" }],
  ])("parse as invalid when %s", (_case, changes) => {
    expect(parseWorkspaceLabels(labelsWith(changes), INSTANCE)).toEqual({ kind: "invalid" });
  });

  it("never parse a network's labels as a workspace", () => {
    expect(parseWorkspaceLabels(networkLabels(INSTANCE), INSTANCE)).toEqual({ kind: "invalid" });
  });
});

describe("networkLabelsMatch", () => {
  it("is true for managed, this instance and role network, whatever the schema", () => {
    const labels = networkLabels(INSTANCE);

    expect(networkLabelsMatch(labels, INSTANCE)).toBe(true);
    expect(networkLabelsMatch({ ...labels, [LABEL.schema]: "2" }, INSTANCE)).toBe(true);
  });

  it.each([
    ["managed is not true", { [LABEL.managed]: "false" }],
    ["another instance", { [LABEL.instance]: "other" }],
    ["another role", { [LABEL.role]: "volume" }],
  ])("is false when %s", (_case, change) => {
    expect(networkLabelsMatch({ ...networkLabels(INSTANCE), ...change }, INSTANCE)).toBe(false);
  });

  it.each([LABEL.managed, LABEL.instance, LABEL.role])("is false when %s is missing", (missing) => {
    const labels: Record<string, string> = { ...networkLabels(INSTANCE) };
    delete labels[missing];

    expect(networkLabelsMatch(labels, INSTANCE)).toBe(false);
  });
});

describe("capture helper identity", () => {
  const id = workspaceId(INSTANCE, KEY);
  const containerName = workspaceNames(INSTANCE, id).container;
  const helperName = captureHelperName(containerName);
  const otherHelperName = captureHelperName(
    workspaceNames(INSTANCE, workspaceId(INSTANCE, { ...KEY, lessonId: "other" })).container,
  );

  function helperLabelsWith(changes: Record<string, string | undefined>): Record<string, string> {
    const labels: Record<string, string> = captureHelperLabels(INSTANCE, KEY);
    for (const [name, value] of Object.entries(changes)) {
      if (value === undefined) delete labels[name];
      else labels[name] = value;
    }
    return labels;
  }

  it("U-helper-names: names the helper after the workspace container with -capture", () => {
    expect(helperName).toBe(`${containerName}-capture`);
  });

  it("U-helper-names: recognises a helper by its derived name and its five labels", () => {
    expect(isCaptureHelper(helperName, captureHelperLabels(INSTANCE, KEY), INSTANCE)).toBe(true);
  });

  it.each([
    { row: "another instance", name: helperName, changes: { [LABEL.instance]: "t31" } },
    { row: "another schema", name: helperName, changes: { [LABEL.schema]: "2" } },
    { row: "role container", name: helperName, changes: { [LABEL.role]: "container" } },
    { row: "managed missing", name: helperName, changes: { [LABEL.managed]: undefined } },
    { row: "id missing", name: helperName, changes: { [LABEL.id]: undefined } },
    { row: "an id of 19 hex digits", name: helperName, changes: { [LABEL.id]: id.slice(1) } },
    {
      row: "an id with an upper-case digit",
      name: helperName,
      changes: { [LABEL.id]: `A${id.slice(1)}` },
    },
    {
      row: "an id with a non-hex character",
      name: helperName,
      changes: { [LABEL.id]: `g${id.slice(1)}` },
    },
    { row: "another workspace's helper name", name: otherHelperName, changes: {} },
    { row: "the workspace container's name", name: containerName, changes: {} },
  ])("U-helper-names: is not a helper with $row", ({ name, changes }) => {
    const labels = helperLabelsWith(changes);
    // The id rows also carry the name derived from their own id, so only the id rule can refuse them.
    const labelId = labels[LABEL.id];
    const derivedName =
      labelId !== undefined && name === helperName
        ? captureHelperName(workspaceNames(INSTANCE, labelId).container)
        : name;

    expect(isCaptureHelper(derivedName, labels, INSTANCE)).toBe(false);
  });
});
