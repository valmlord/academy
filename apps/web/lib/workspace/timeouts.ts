// The bounds web sets on its calls to the workspace service, kept free of the server-only marker so that code and
// tests outside Next can import them.

// GET W is a few Docker reads. PUT is at most 106 engine calls and up to 10 s of waiting on a name another process
// holds, each call bounded only by the service's 30 s inactivity timeout (ADR-0010 item 8 as amended by #181 and #92):
// 120 s covers a slow create without leaving the learner waiting forever.
export const GET_TIMEOUT_MS = 10_000;
export const ENSURE_TIMEOUT_MS = 120_000;
// Stop and delete queue on the workspace lock behind an ensure (ADR-0010 item 8), then wait out the container's
// 10 s stop grace (services/workspace/src/docker/spec.ts), so they get the ensure's bound.
export const STOP_TIMEOUT_MS = 120_000;
export const REMOVE_TIMEOUT_MS = 120_000;

// A capture reads up to 1 GiB from the Docker daemon and can wait behind the user's other captures,
// and the route sends no byte before its end, so only a bound on the whole try fits. 120 s is the
// value web uses for the service's other slow calls (ENSURE_TIMEOUT_MS).
export const CAPTURE_TIMEOUT_MS = 120_000;
