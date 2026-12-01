import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The proxy runs in its own container without the Docker socket or the service's configuration, so its code must
// not pull in dockerode or config loading. Reads the files on disk, so a file nobody imports yet is checked too.
const SRC = fileURLToPath(new URL("../../../src", import.meta.url));
const EGRESS = join(SRC, "egress");
const LOG_FIELDS = join(SRC, "log-fields.ts");

// The alternation of boundary.test.ts: `from "x"`, `import "x"`, `import("x")`, `require("x")`.
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']([^"']*)["']/g;
const CALL = /\b(?:import|require)\s*\(/g;
const CALL_WITH_LITERAL = /\b(?:import|require)\s*\(\s*["']/g;

function specifiers(source: string): string[] {
  return [...source.matchAll(SPECIFIER)].map((match) => match[1] ?? "");
}

function egressFiles(): string[] {
  return readdirSync(EGRESS)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".d.ts"))
    .map((name) => join(EGRESS, name));
}

function isAllowedEgressSpecifier(specifier: string): boolean {
  if (specifier.startsWith("node:")) return true;
  if (specifier === "../log-fields.js") return true;
  const sibling = /^\.\/([A-Za-z0-9_-]+)\.js$/.exec(specifier);
  return sibling?.[1] !== undefined && existsSync(join(EGRESS, `${sibling[1]}.ts`));
}

describe("U-egress-imports", () => {
  it("finds the egress sources", () => {
    expect(egressFiles().length).toBeGreaterThan(0);
  });

  it.each(egressFiles().map((path) => [path.slice(SRC.length + 1), path]))(
    "%s imports only node built-ins, ../log-fields.js and its egress siblings",
    (_name, path) => {
      const source = readFileSync(path, "utf8");

      const computed =
        (source.match(CALL) ?? []).length - (source.match(CALL_WITH_LITERAL) ?? []).length;
      const refused = specifiers(source).filter(
        (specifier) => !isAllowedEgressSpecifier(specifier),
      );

      expect(computed).toBe(0);
      expect(refused).toEqual([]);
    },
  );

  it("log-fields.ts imports nothing, so the egress allowance reaches no further", () => {
    const source = readFileSync(LOG_FIELDS, "utf8");

    expect(source.match(CALL) ?? []).toEqual([]);
    expect(specifiers(source)).toEqual([]);
  });
});
