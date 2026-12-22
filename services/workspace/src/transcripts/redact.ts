// The one redaction rule of ADR-0013 item 5, over the bytes of a session file.

export const REDACTION_MARKER = "[redacted:agent-api-key]";
const MARKER_BYTES = Buffer.from(REDACTION_MARKER);

interface Occurrence {
  start: number;
  length: number;
}

/** The key's bytes and, when it differs (a key with `"` or `\`), its form inside a JSON string; the longer first. */
function formsOf(key: string): Buffer[] {
  const raw = Buffer.from(key);
  const escaped = Buffer.from(JSON.stringify(key).slice(1, -1));
  return escaped.equals(raw) ? [raw] : [escaped, raw];
}

/** Replaces the key and its JSON string form by ADR-0013 item 5's rule (leftmost first, the longer form on a tie), also across chunks: a position is decided only once the longest form fits after it or the stream ended. */
export class AgentKeyRedactor {
  readonly #forms: readonly Buffer[];
  /** Bytes a position needs after it before it is decided; with no form nothing waits. */
  readonly #decisionLength: number;
  #carry: Buffer = Buffer.alloc(0);
  #redactions = 0;

  /** `null` is no configured key; an empty key would match at every position, so it replaces nothing either. */
  constructor(key: string | null) {
    this.#forms = key === null || key.length === 0 ? [] : formsOf(key);
    this.#decisionLength = this.#forms[0]?.length ?? 1;
  }

  get redactions(): number {
    return this.#redactions;
  }

  /** The bytes decided so far; an undecided tail shorter than the longest form waits for the next chunk. */
  push(chunk: Uint8Array): Buffer {
    return this.#scan(Buffer.concat([this.#carry, chunk]), false);
  }

  /** Decides the waiting tail; called once, after the last chunk. */
  end(): Buffer {
    return this.#scan(this.#carry, true);
  }

  #scan(data: Buffer, isFinal: boolean): Buffer {
    const frontier = isFinal ? data.length : Math.max(0, data.length - this.#decisionLength + 1);
    const starts = this.#forms.map((form) => data.indexOf(form));
    const parts: Buffer[] = [];
    let position = 0;
    for (;;) {
      const occurrence = this.#nextOccurrence(data, position, starts);
      if (occurrence === null || occurrence.start >= frontier) break;
      parts.push(data.subarray(position, occurrence.start), MARKER_BYTES);
      this.#redactions += 1;
      position = occurrence.start + occurrence.length;
    }
    const decidedEnd = Math.max(position, frontier);
    parts.push(data.subarray(position, decidedEnd));
    this.#carry = data.subarray(decidedEnd);
    return Buffer.concat(parts);
  }

  /**
   * The leftmost occurrence of any form at or after `from`; on a tie the earlier form of `#forms`, which is the longer.
   * `starts` holds each form's next start in `data` (-1 for none); a form is searched again only when its start fell
   * behind `from`, so each form's search only moves forward.
   */
  #nextOccurrence(data: Buffer, from: number, starts: number[]): Occurrence | null {
    let leftmost: Occurrence | null = null;
    for (const [index, form] of this.#forms.entries()) {
      let start = starts[index] ?? -1;
      if (start !== -1 && start < from) {
        start = data.indexOf(form, from);
        starts[index] = start;
      }
      if (start !== -1 && (leftmost === null || start < leftmost.start)) {
        leftmost = { start, length: form.length };
      }
    }
    return leftmost;
  }
}
