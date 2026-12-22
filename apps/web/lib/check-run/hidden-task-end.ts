import { z } from "zod";
import type { CheckEnd, GradedEnd } from "./result";

// Maps the stdout of a hidden-task check's `exit` end, the service's object (ADR-0010 item 14 as
// amended by #39), to the end the writer stores (ADR-0007 as amended by #39). The line's exit code is
// not read: the object says whether verify ran and how it exited. A graded verify goes on as an
// `exit` end, so classifyResult reads verify's exit code and stdout exactly as a command check's.

const AgentToken = z.enum([
  "finished",
  "stopped",
  "budget-exhausted",
  "agent-error",
  "copy-failed",
]);

const EnvelopeSchema = z.strictObject({
  agent: AgentToken,
  verify: z
    .strictObject({ exitCode: z.number().int(), stdout: z.string(), truncated: z.boolean() })
    .nullable(),
});
type Envelope = z.infer<typeof EnvelopeSchema>;

function graded(
  status: "failed" | "error",
  rawError: string | null,
  isBudgetExhausted: boolean,
): GradedEnd {
  return {
    end: "graded",
    status,
    message: null,
    rawError,
    score: null,
    costUsd: null,
    isBudgetExhausted,
  };
}

/** An object web cannot read: uncounted, as the learner did not cause it. */
const NO_RESULT = graded("error", "hidden-task: no-result", false);

function parsedEnvelope(stdout: string): Envelope | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch (error: unknown) {
    // JSON.parse of a string throws only SyntaxError; anything else is not this mapping's to hide.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const parsed = EnvelopeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * `verify` must be present exactly when the token says verify ran (`finished`, `stopped`); any other
 * pairing is `hidden-task: no-result`, so a `stopped` with no verify is never read as passed. A budget
 * stop is a counted failure with `isBudgetExhausted` (ADR-0007 rule 2); a copy failure and an agent
 * error are uncounted errors labelled with their token.
 */
export function hiddenTaskEnd(stdout: string): CheckEnd {
  const envelope = parsedEnvelope(stdout);
  if (envelope === null) return NO_RESULT;
  const { agent, verify } = envelope;
  const isVerifyToken = agent === "finished" || agent === "stopped";
  if (verify === null) {
    if (isVerifyToken) return NO_RESULT;
    if (agent === "budget-exhausted") return graded("failed", null, true);
    return graded("error", `hidden-task: ${agent}`, false);
  }
  if (!isVerifyToken) return NO_RESULT;
  return { end: "exit", exitCode: verify.exitCode, stdout: verify.stdout };
}
