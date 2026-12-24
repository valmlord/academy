import { isHighSurrogate, isLowSurrogate } from "../check-run/message";

// The excerpt of a mentor remark on the dashboard (design/flows/progress.md F39.2, dashboard AC11) and the
// whitespace class the remarks read shares with it, so the database keeps exactly the messages whose excerpt is not
// empty.

/**
 * F39 Q5 / dashboard AC11: the excerpt holds at most this many characters before its "...". Counted in UTF-16 code
 * units, as FEEDBACK_MAX_CHARS and MESSAGE_MAX_UTF16_UNITS count.
 */
export const MENTOR_REMARK_EXCERPT_MAX_CHARS = 160;

/**
 * One character that is not whitespace, as a regular expression both Postgres (`~`) and JavaScript read the same
 * way. The class is the complement of ECMAScript's WhiteSpace and LineTerminator, the set `\s` and `trim` use, so a
 * message the SQL keeps always has an excerpt that is not empty. Written with string escapes, so the pattern holds
 * the literal characters and neither engine interprets a regex escape inside the brackets.
 */
export const NOT_ONLY_WHITESPACE_PATTERN =
  "[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]";

const WHITESPACE_RUN = /\s+/g;
// Step 4 of the rule: what a cut drops from the end of the kept text before its "...".
const TRAILING_PUNCTUATION_RUN = /[ .,;:-]+$/;
const CUT_MARK = "...";

/**
 * Collapses every whitespace run to one space and trims. A text of at most MENTOR_REMARK_EXCERPT_MAX_CHARS stays
 * whole; a longer one is cut at its last space among the first MENTOR_REMARK_EXCERPT_MAX_CHARS characters, or, with
 * no such space, after that many characters but never inside a surrogate pair; then the trailing run of spaces and
 * `.,;:-` is dropped and "..." appended.
 */
export function remarkExcerpt(message: string): string {
  const text = message.replace(WHITESPACE_RUN, " ").trim();
  if (text.length <= MENTOR_REMARK_EXCERPT_MAX_CHARS) return text;
  const lastSpace = text.lastIndexOf(" ", MENTOR_REMARK_EXCERPT_MAX_CHARS - 1);
  const kept = text.slice(0, lastSpace > 0 ? lastSpace : unbrokenCutEnd(text));
  return `${kept.replace(TRAILING_PUNCTUATION_RUN, "")}${CUT_MARK}`;
}

/** Where a text with no space to cut at ends: before a surrogate pair the limit would split. */
function unbrokenCutEnd(text: string): number {
  const end = MENTOR_REMARK_EXCERPT_MAX_CHARS;
  return isHighSurrogate(text.charCodeAt(end - 1)) && isLowSurrogate(text.charCodeAt(end))
    ? end - 1
    : end;
}
