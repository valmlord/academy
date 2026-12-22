import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { AgentKeyRedactor, REDACTION_MARKER } from "../../../src/transcripts/redact.js";

const KEY = "sk-ant-test-0123";
const M = REDACTION_MARKER;

interface Redacted {
  text: string;
  redactions: number;
}

/** A fresh redactor fed the chunks between the sorted unique cuts, then ended. */
function redactInChunks(key: string | null, text: Buffer, cuts: readonly number[]): Redacted {
  const redactor = new AgentKeyRedactor(key);
  const bounds = [...new Set([0, ...cuts, text.length])].sort((a, b) => a - b);
  const parts: Buffer[] = [];
  for (let index = 1; index < bounds.length; index += 1) {
    parts.push(redactor.push(text.subarray(bounds[index - 1], bounds[index])));
  }
  parts.push(redactor.end());
  return { text: Buffer.concat(parts).toString("latin1"), redactions: redactor.redactions };
}

function everyCut(length: number): number[][] {
  return [[], ...Array.from({ length: length + 1 }, (_, cut) => [cut])];
}

/** The rule itself, per byte: at each position try the JSON form, then the raw form. */
function oracle(key: string, text: Buffer): string {
  const json = Buffer.from(JSON.stringify(key).slice(1, -1));
  const raw = Buffer.from(key);
  const forms = json.equals(raw) ? [raw] : [json, raw];
  const parts: Buffer[] = [];
  let position = 0;
  while (position < text.length) {
    const form = forms.find((candidate) =>
      text.subarray(position, position + candidate.length).equals(candidate),
    );
    if (form === undefined) {
      parts.push(text.subarray(position, position + 1));
      position += 1;
    } else {
      parts.push(Buffer.from(M));
      position += form.length;
    }
  }
  return Buffer.concat(parts).toString("latin1");
}

/** A key holding `"` or `\` (so its JSON form differs) and no `[` or `]`. */
const keyArbitrary = fc
  .tuple(fc.stringMatching(/^[!-Z\\^-~]{0,63}$/), fc.constantFrom('"', "\\"), fc.nat())
  .map(([base, special, at]) => {
    const index = at % (base.length + 1);
    return `${base.slice(0, index)}${special}${base.slice(index)}`;
  });
/**
 * One-form keys (no `"` or `\`, so the JSON form is the key itself) of 1 to 64 characters; the
 * two-form keys come from keyArbitrary. Every key holding `[` or `]` is left out, because a key
 * that re-forms across a marker's edge needs one of them; that also drops bracket keys that would
 * not re-form. A substring of the marker is left out because it re-forms inside every marker.
 * Neither exclusion depends on the key's length.
 */
const oneFormKeyArbitrary = fc
  .stringMatching(/^[!#-Z^-~]{1,64}$/)
  .filter((key) => !REDACTION_MARKER.includes(key));

interface RedactCase {
  key: string;
  text: string;
  cuts: number[];
}

/** For a key: a text of its pieces (whole, JSON form, prefixes, suffixes, filler) and cuts. */
function caseOf(key: string): fc.Arbitrary<RedactCase> {
  const json = JSON.stringify(key).slice(1, -1);
  const piece = fc.oneof(
    fc.constant(key),
    fc.constant(json),
    fc.nat().map((n) => key.slice(0, n % (key.length + 1))),
    fc.nat().map((n) => key.slice(n % (key.length + 1))),
    fc.nat().map((n) => json.slice(0, n % (json.length + 1))),
    fc.nat().map((n) => json.slice(n % (json.length + 1))),
    fc.stringMatching(/^[!-~]{0,8}$/),
  );
  return fc.record({
    key: fc.constant(key),
    text: fc.array(piece, { maxLength: 12 }).map((pieces) => pieces.join("")),
    cuts: fc.array(fc.nat(), { maxLength: 10 }),
  });
}
const caseArbitrary = keyArbitrary.chain(caseOf);
// fc.oneof splits the draws about evenly, so twice fast-check's default of 100 runs still draws
// about as many two-form keys as the absence property drew before it also took one-form keys.
const ABSENCE_RUNS = 200;
const LINEAR_PAIRS = 32_768;
const LINEAR_BOUND_MS = 500;
const LINEAR_TIMEOUT_MS = 30_000;

describe("agent key redactor", () => {
  it("replaces a key cut at any byte between two chunks", () => {
    const text = Buffer.from(`a${KEY}b`);

    for (const cuts of everyCut(text.length)) {
      const result = redactInChunks(KEY, text, cuts);

      expect(result).toEqual({ text: `a${M}b`, redactions: 1 });
    }
  });

  it("replaces both the raw key and its JSON string form", () => {
    const key = 'k"e\\y';
    const json = JSON.stringify(key).slice(1, -1);

    const result = redactInChunks(key, Buffer.from(`${key} ${json}`), []);

    expect(json).toBe('k\\"e\\\\y');
    expect(result).toEqual({ text: `${M} ${M}`, redactions: 2 });
  });

  it.each([
    { key: "\\a\\", text: "\\a\\\\a\\\\", expected: `${M}${M}\\` },
    { key: 'x"x', text: 'x"x\\"x', expected: `${M}\\"x` },
    { key: "a\\", text: "a\\\\", expected: M },
  ])(
    "resumes after each replacement and prefers the JSON form on a tie, whole and split: key $key",
    ({ key, text, expected }) => {
      const bytes = Buffer.from(text);

      for (const cuts of everyCut(bytes.length)) {
        expect(redactInChunks(key, bytes, cuts).text).toBe(expected);
      }
    },
  );

  it.each([{ key: null }, { key: "" }])(
    "passes every byte unchanged when no key or an empty key is configured: $key",
    ({ key }) => {
      const binary = Buffer.from(Array.from({ length: 64 }, (_, index) => index * 4));
      const text = Buffer.concat([Buffer.from(`${M} {"k":"v"}`), binary]);

      const result = redactInChunks(key, text, [1, 7, 30]);

      expect(result).toEqual({ text: text.toString("latin1"), redactions: 0 });
    },
  );

  it("equals the whole-text oracle for any chunking", () => {
    fc.assert(
      fc.property(caseArbitrary, ({ key, text, cuts }) => {
        const bytes = Buffer.from(text);
        const bounded = cuts.map((cut) => cut % (bytes.length + 1));

        expect(redactInChunks(key, bytes, bounded).text).toBe(oracle(key, bytes));
      }),
    );
  });

  it("leaves no key form in the output for visible-ASCII keys free of [, ] and marker substrings", () => {
    fc.assert(
      fc.property(
        fc.oneof(keyArbitrary, oneFormKeyArbitrary).chain(caseOf),
        ({ key, text, cuts }) => {
          const bytes = Buffer.from(text);
          const bounded = cuts.map((cut) => cut % (bytes.length + 1));
          const output = Buffer.from(redactInChunks(key, bytes, bounded).text, "latin1");

          expect(output.indexOf(Buffer.from(key))).toBe(-1);
          expect(output.indexOf(Buffer.from(JSON.stringify(key).slice(1, -1)))).toBe(-1);
        },
      ),
      { numRuns: ABSENCE_RUNS },
    );
  });

  it("leaves a key that re-forms from a marker's edge, as ADR-0013 residual 1 lists", () => {
    const result = redactInChunks("]x", Buffer.from("]xx"), []);

    expect(result).toEqual({ text: `${M}x`, redactions: 1 });
  });

  it(
    "redacts a 64 KiB push of a two-form key in time linear in its bytes",
    () => {
      const redactor = new AgentKeyRedactor("\\");
      const text = Buffer.from("\\x".repeat(LINEAR_PAIRS));

      const started = performance.now();
      const output = Buffer.concat([redactor.push(text), redactor.end()]);
      const elapsedMs = performance.now() - started;

      expect(output.toString()).toBe(`${M}x`.repeat(LINEAR_PAIRS));
      expect(redactor.redactions).toBe(LINEAR_PAIRS);
      expect(elapsedMs).toBeLessThan(LINEAR_BOUND_MS);
    },
    LINEAR_TIMEOUT_MS,
  );
});
