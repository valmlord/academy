// The grader message as the writer stores and streams it: one function for both, so the stored row and
// the event carry the same text.

/**
 * The workspace service keeps at most 64 KiB of a grader's stdout (CHECK_STDOUT_CAPTURE_BYTES in
 * services/workspace/src/docker/demux.ts) and decodes it as UTF-8 with replacement (ADR-0010), which
 * yields at most one UTF-16 unit per byte. So the cap never cuts what the service delivers; it bounds
 * any other caller.
 */
export const MESSAGE_MAX_UTF16_UNITS = 64 * 1024;

// Written over code units (no `u` flag), because String.prototype.toWellFormed is ES2024 and the web
// tsconfig's lib stops at ES2023.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff;
}

export function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/**
 * Removes every U+0000 (a Postgres text value cannot hold it), cuts to the cap, and replaces every
 * lone surrogate with U+FFFD. A cut that would split a surrogate pair cuts before the pair instead.
 */
export function normaliseGraderMessage(text: string): string {
  let result = text.replaceAll("\u0000", "");
  if (result.length > MESSAGE_MAX_UTF16_UNITS) {
    let end = MESSAGE_MAX_UTF16_UNITS;
    if (isHighSurrogate(result.charCodeAt(end - 1)) && isLowSurrogate(result.charCodeAt(end))) {
      end -= 1;
    }
    result = result.slice(0, end);
  }
  return result.replace(LONE_SURROGATE, "�");
}
