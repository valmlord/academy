import { createHash } from "node:crypto";

// Bumped by a change that must reach existing workspaces and that the digest does not cover (a label, an option of the network object; ADR-0002 item 5 as amended by #92).
export const SPEC_REVISION = "1";

export class SpecDigestValueError extends Error {
  readonly path: string;

  constructor(kind: string, path: readonly string[]) {
    const shownPath = path.length === 0 ? "(root)" : path.join(".");
    super(`spec digest cannot serialise ${kind} at ${shownPath}`);
    this.name = "SpecDigestValueError";
    this.path = path.join(".");
  }
}

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function kindOf(value: unknown): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") return "a non-finite number";
  if (typeof value === "object" && value !== null) {
    return `an object of ${value.constructor?.name ?? "no class"}`;
  }
  return `a ${typeof value}`;
}

function writeJson(value: unknown, path: readonly string[]): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    // Array.from reads a hole as undefined, which throws, where map would skip it and write invalid JSON.
    const items = Array.from(value, (item: unknown, index) =>
      writeJson(item, [...path, String(index)]),
    );
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object" && value !== null && isPlainObject(value)) {
    // Written as text, never through a sorted copy: assigning an own `__proto__` key to a copy would drop or
    // reparent it instead of keeping it as data.
    const keys = Object.keys(value).sort();
    const members = keys.map((key) => {
      const member: unknown = Reflect.get(value, key);
      return `${JSON.stringify(key)}:${writeJson(member, [...path, key])}`;
    });
    return `{${members.join(",")}}`;
  }
  throw new SpecDigestValueError(kindOf(value), path);
}

/** JSON with the keys of every plain object sorted. Throws `SpecDigestValueError` for any value JSON cannot carry. */
export function canonicalJson(value: unknown): string {
  return writeJson(value, []);
}

/** The digest becomes a container label, which anyone with access to the Docker daemon can read, so no secret may enter what it hashes. */
export function specDigest(revision: string, body: unknown): string {
  return createHash("sha256").update(canonicalJson({ revision, body })).digest("hex");
}
