import { z } from "zod";

// One POST to a Better Auth endpoint, reduced to the four answers the forms tell apart (#223 design 5).
// Everything here reads the response as untrusted: the body is parsed only for a string `code`.

const AUTH_API_PREFIX = "/api/auth";
const STATUS_TOO_MANY_REQUESTS = 429;
const FIRST_CLIENT_ERROR_STATUS = 400;
const FIRST_SERVER_ERROR_STATUS = 500;

const errorBodySchema = z.object({ code: z.string() });

export type AuthAnswer =
  | { kind: "ok" }
  | { kind: "refused"; status: number; code: string | null }
  | { kind: "too-many" }
  | { kind: "unreachable" };

/**
 * POSTs `body` as JSON to `/api/auth<path>`. 2xx is ok, 429 too-many, any other 4xx refused with the body's
 * `code` (null when absent or not JSON); 5xx, any other status and a thrown fetch are unreachable.
 */
export async function postAuth(
  fetchImpl: typeof fetch,
  path: string,
  body: unknown,
): Promise<AuthAnswer> {
  let response: Response;
  try {
    response = await fetchImpl(`${AUTH_API_PREFIX}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    // A network failure or an abort: the learner's next step is the same as for a 5xx.
    return { kind: "unreachable" };
  }
  if (response.ok) return { kind: "ok" };
  if (response.status === STATUS_TOO_MANY_REQUESTS) return { kind: "too-many" };
  const isClientError =
    response.status >= FIRST_CLIENT_ERROR_STATUS && response.status < FIRST_SERVER_ERROR_STATUS;
  if (!isClientError) return { kind: "unreachable" };
  return { kind: "refused", status: response.status, code: await readErrorCode(response) };
}

async function readErrorCode(response: Response): Promise<string | null> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    return null;
  }
  const result = errorBodySchema.safeParse(parsed);
  return result.success ? result.data.code : null;
}
