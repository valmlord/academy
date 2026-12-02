import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildContainerSpec, type ContainerSpecInput } from "../../../src/docker/spec.js";
import {
  canonicalJson,
  SPEC_REVISION,
  SpecDigestValueError,
  specDigest,
} from "../../../src/docker/spec-digest.js";
import {
  SPEC_LABEL,
  type WorkspaceKey,
  workspaceId,
  workspaceNames,
} from "../../../src/identity.js";

const INSTANCE = "local";
const KEY: WorkspaceKey = {
  userId: "user-1",
  courseId: "sample-course",
  lessonId: "with-workspace",
};
const ID = workspaceId(INSTANCE, KEY);
const BASE_INPUT: ContainerSpecInput = {
  image: "academy-workspace:dev",
  instance: INSTANCE,
  key: KEY,
  names: workspaceNames(INSTANCE, ID),
  limits: { nanoCpus: 2_000_000_000, memoryBytes: 2 * 1024 ** 3, pidsLimit: 512 },
};
/** The leaves of U-spec's create body outside `Image` and `Labels`, counted by hand from its exact-value test. */
const BODY_LEAF_COUNT = 22;

const limitsArbitrary = fc.record({
  nanoCpus: fc.integer({ min: 1, max: 64_000_000_000 }),
  memoryBytes: fc.integer({ min: 6 * 1024 ** 2, max: 64 * 1024 ** 3 }),
  pidsLimit: fc.integer({ min: 1, max: 100_000 }),
});

class UnexpectedLeafError extends Error {
  constructor(path: string) {
    super(
      `body walker met a value that is not a plain object, array, string, finite number or boolean at ${path}`,
    );
    this.name = "UnexpectedLeafError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/** Object.fromEntries keeps an own `__proto__` key as data, which an assignment `out[key] = v` would not. */
function reverseKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeysDeep);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, member]) => [key, reverseKeysDeep(member)]),
    );
  }
  return value;
}

function changedLeaf(value: unknown, path: string): unknown {
  if (typeof value === "number" && Number.isFinite(value)) return value + 1;
  if (typeof value === "string") return `${value}x`;
  if (typeof value === "boolean") return !value;
  throw new UnexpectedLeafError(path);
}

interface BodyVariants {
  copies: unknown[];
  leaves: number;
}

/** One copy per leaf with that leaf changed, and one per array with an element appended. */
function bodyVariants(value: unknown, path: string): BodyVariants {
  if (Array.isArray(value)) {
    const copies: unknown[] = [[...value, "appended"]];
    let leaves = 0;
    value.forEach((item, index) => {
      const inner = bodyVariants(item, `${path}[${index}]`);
      leaves += inner.leaves;
      for (const copy of inner.copies)
        copies.push(value.map((other, at) => (at === index ? copy : other)));
    });
    return { copies, leaves };
  }
  if (isRecord(value)) {
    const copies: unknown[] = [];
    let leaves = 0;
    for (const [key, member] of Object.entries(value)) {
      const inner = bodyVariants(member, `${path}.${key}`);
      leaves += inner.leaves;
      for (const copy of inner.copies) copies.push({ ...value, [key]: copy });
    }
    return { copies, leaves };
  }
  return { copies: [changedLeaf(value, path)], leaves: 1 };
}

function bodyWithoutLabelsAndImage(input: ContainerSpecInput): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(buildContainerSpec(input)).filter(
      ([key]) => key !== "Labels" && key !== "Image",
    ),
  );
}

function thrownBy(action: () => unknown): unknown {
  try {
    action();
  } catch (error: unknown) {
    return error;
  }
  return undefined;
}

describe("canonicalJson and specDigest", () => {
  it("D1: serialises object keys sorted by UTF-16 code unit at every depth and keeps array order", () => {
    const value = { b: 1, a: [true, null, "x", { d: 2, c: 3 }] };

    const json = canonicalJson(value);

    expect(json).toBe('{"a":[true,null,"x",{"c":3,"d":2}],"b":1}');
  });

  it("D2: the digest does not depend on object key order", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const reordered = reverseKeysDeep(value);

        expect(specDigest("1", reordered)).toBe(specDigest("1", value));
      }),
    );
  });

  it("D3: every leaf of the create body outside Labels and Image changes the digest", () => {
    fc.assert(
      fc.property(limitsArbitrary, (limits) => {
        const input = { ...BASE_INPUT, limits };
        const body = bodyWithoutLabelsAndImage(input);
        const digest = specDigest(SPEC_REVISION, body);
        expect(buildContainerSpec(input).Labels[SPEC_LABEL]).toBe(digest);

        const variants = bodyVariants(body, "body");

        expect(variants.leaves).toBe(BODY_LEAF_COUNT);
        for (const copy of variants.copies)
          expect(specDigest(SPEC_REVISION, copy)).not.toBe(digest);
      }),
    );
  });

  it("D4: two different limit sets give two different spec labels", () => {
    fc.assert(
      fc.property(limitsArbitrary, limitsArbitrary, (first, second) => {
        fc.pre(
          first.nanoCpus !== second.nanoCpus ||
            first.memoryBytes !== second.memoryBytes ||
            first.pidsLimit !== second.pidsLimit,
        );

        const firstLabel = buildContainerSpec({ ...BASE_INPUT, limits: first }).Labels[SPEC_LABEL];
        const secondLabel = buildContainerSpec({ ...BASE_INPUT, limits: second }).Labels[
          SPEC_LABEL
        ];

        expect(firstLabel).not.toBe(secondLabel);
      }),
    );
  });

  it("D5: the image does not change the spec label", () => {
    const byTag = buildContainerSpec({ ...BASE_INPUT, image: "academy-workspace:dev" });
    const byId = buildContainerSpec({ ...BASE_INPUT, image: `sha256:${"0".repeat(64)}` });

    expect(byId.Labels[SPEC_LABEL]).toBe(byTag.Labels[SPEC_LABEL]);
  });

  it("D6: a new SPEC_REVISION changes the digest", () => {
    const body = bodyWithoutLabelsAndImage(BASE_INPUT);

    expect(specDigest("1", body)).not.toBe(specDigest("2", body));
  });

  it.each([
    ["undefined", { a: undefined }],
    ["NaN", { a: Number.NaN }],
    ["Infinity", { a: Number.POSITIVE_INFINITY }],
    ["a function", { a: () => 1 }],
    ["a Date", { a: new Date(0) }],
    ["a Map", { a: new Map() }],
  ])("D7: refuses %s naming the path", (_case, value) => {
    const thrown = thrownBy(() => canonicalJson(value));

    expect(thrown).toBeInstanceOf(SpecDigestValueError);
    expect(thrown).toMatchObject({ path: "a" });
  });
});
